/**
 * Structure of an `InPage100` / `InPage200` content stream.
 *
 *   0x012  section table        [u32 offset, u16 id] × 7
 *   0x10E  page setup           six [tag u16, u32] entries
 *   0x348  colours              46-byte records
 *   0x510  page groups          [u16 objects, u32 handle] then object records; page 0 = document, 1 = master
 *   sect4  style sheet, fonts   54-byte font records
 *          text table           [u32 length, bytes … 0D]; a zero length ends a story
 *          style runs           [u32 bytes, u32 length, record], covering exactly the text bytes
 *          frames               62-byte records: which page shows which story, and how full it is
 *          saved lines          [u32 bytes, u32 height, u32 flag, u32 length, record]
 *
 * Every byte that is not understood is kept, and `buildStream(parseStream(d))` must reproduce `d` exactly.
 */
import { InpError, cString, concat, equalBytes, i32, le16, le32, putU16, putU32, u16, u32 } from './bytes';
import { DEFAULT_PARA, DEFAULT_RUN, UNITS, parseTags, resolvePara, resolveRun, type ParaStyle, type RunStyle } from './style';
import type { ColorDef, PageSetup } from './model';

export interface RawPara { bytes: Uint8Array; story: number }
export type TextItem = { kind: 'para'; para: RawPara } | { kind: 'mark'; value: number };
export interface RawSpan { count: number; record: Uint8Array }
/** `broke` is set when a manual page break ended the page. */
export interface RawFrame { id: number; page: number; used: number; broke: boolean; height: number; width: number; record: Uint8Array }
export interface RawLine { count: number; height: number; flag: number; record: Uint8Array }
export interface PageObject { kind: number; id: number; payload: Uint8Array }
export interface PageGroup { start: number; end: number; page: number; handle: number; objects: PageObject[] }

export interface Stream {
  source: Uint8Array;
  page: PageSetup;
  colors: ColorDef[];
  fonts: string[];
  defaults: { run: RunStyle; para: ParaStyle };
  groups: PageGroup[];
  head: Uint8Array;
  text: TextItem[];
  spans: RawSpan[];
  afterSpans: Uint8Array;
  frames: RawFrame[];
  beforeLines: Uint8Array;
  lines: RawLine[];
  tail: Uint8Array;
  totalBytes: number;
}

const FRAME = 62, FONT = 54, COLOR_AT = 0x348, COLOR = 46, GROUPS_AT = 0x510;
const SECTION_AT = 0x12, SECTIONS = 7;
const LINES_MARK = [255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0];

function readPage(d: Uint8Array): PageSetup {
  const v: number[] = [];
  for (let i = 0; i < 6; i++) {
    const at = 0x10e + 6 * i;
    if (d[at] !== 6 + i || d[at + 1] !== 1) throw new InpError('The page setup could not be read.');
    v.push(i32(d, at + 2) / UNITS);
  }
  const [width, height, left, top, right, bottom] = v;
  if (width < 20 || height < 20 || width > 10000 || height > 10000) throw new InpError('The page size is not valid.');
  return { width, height, left, top, right, bottom };
}

function readColors(d: Uint8Array): ColorDef[] {
  const out: ColorDef[] = [];
  for (let o = COLOR_AT; out.length < 64; o += COLOR) {
    const name = cString(d.subarray(o, o + 32));
    if (!/^[\x20-\x7e]{2,31}$/.test(name)) break;
    const hex = (n: number): string => n.toString(16).padStart(2, '0');
    out.push({ name, rgb: `#${hex(d[o + 32])}${hex(d[o + 33])}${hex(d[o + 34])}` });
  }
  if (out[2]?.name !== 'Black') throw new InpError('The colour list could not be read.');
  return out;
}

function readGroups(d: Uint8Array, end: number): PageGroup[] {
  const object = (o: number, page: number): number => {
    if (o + 14 > end) return -1;
    const kind = u16(d, o), len = u32(d, o + 8);
    return kind >= 1 && kind <= 64 && u32(d, o + 4) === page && d[o + 12] === 0x80 && d[o + 13] === 0 && o + 12 + len <= end ? len : -1;
  };
  const out: PageGroup[] = [];
  let o = GROUPS_AT;
  while (o + 18 < end) {
    const count = u16(d, o), page = u32(d, o + 10);
    if (!count || object(o + 6, page) < 0) break;
    const g: PageGroup = { start: o, end: 0, page, handle: u32(d, o + 2), objects: [] };
    let q = o + 6;
    while (g.objects.length < count) {
      const len = object(q, page);
      if (len >= 0) {
        g.objects.push({ kind: u16(d, q), id: u16(d, q + 2), payload: d.subarray(q + 12, q + 12 + len) });
        q += 12 + len;
        continue;
      }
      // Some objects carry a short list after their record; step over it to the next object of this page.
      const limit = Math.min(end, q + 4096);
      let z = q + 1;
      while (z < limit && object(z, page) < 0) z++;
      if (z >= limit) return out;
      q = z;
    }
    g.end = q;
    out.push(g);
    o = q;
  }
  return out;
}

interface TextTable { fontsAt: number; textAt: number; end: number; items: TextItem[]; total: number }
function readTextTable(d: Uint8Array, at: number): Omit<TextTable, 'fontsAt'> | null {
  const items: TextItem[] = [];
  let o = at, total = 0, story = 0;
  while (o + 4 <= d.length) {
    const n = u32(d, o);
    if (n === 0xffffffff) return items.some(i => i.kind === 'para') ? { textAt: at, end: o, items, total } : null;
    if (n === 0) {
      if (o + 5 > d.length || d[o + 4] > 1) return null;
      items.push({ kind: 'mark', value: d[o + 4] });
      if (d[o + 4] === 0) story++;
      o += 5;
      continue;
    }
    if (o + 4 + n > d.length || d[o + 3 + n] !== 13) return null;
    items.push({ kind: 'para', para: { bytes: d.subarray(o + 4, o + 4 + n), story } });
    total += n;
    o += 4 + n;
  }
  return null;
}

function locateText(d: Uint8Array): TextTable {
  const section = u32(d, SECTION_AT + 6 * 3), fontCount = u16(d, section + 20);
  if (fontCount > 0 && fontCount < 2000) {
    const size = fontCount * FONT;
    for (let o = section; o < Math.min(section + 200_000, d.length - size - 8); o++) {
      if (u32(d, o) !== size) continue;
      const t = readTextTable(d, o + 4 + size);
      if (t) return { fontsAt: o + 4, ...t };
    }
  }
  throw new InpError('The text of this document could not be located. It may come from a version that is not supported yet.', 'unsupported');
}

function readDefaults(d: Uint8Array, from: number, to: number): Stream['defaults'] {
  for (let p = from; p + 240 < to; p++) {
    if (d[p] === 0 && d[p + 1] === 2 && d[p + 4] === 1 && d[p + 5] === 2 && d[p + 8] === 2 && d[p + 9] === 2) {
      const tags = parseTags(d.subarray(p, p + 240));
      return { run: resolveRun(tags, DEFAULT_RUN), para: resolvePara(tags, DEFAULT_PARA) };
    }
  }
  return { run: DEFAULT_RUN, para: DEFAULT_PARA };
}

function readFrame(d: Uint8Array, o: number): RawFrame {
  return { id: u16(d, o + 28), page: u16(d, o + 30), used: i32(d, o + 4), broke: u16(d, o + 10) === 1, height: i32(d, o + 12), width: i32(d, o + 16), record: d.subarray(o, o + FRAME) };
}

export function parseStream(d: Uint8Array): Stream {
  if (d.length < 0x600) throw new InpError('The document data is too short.', 'damaged');
  const page = readPage(d), colors = readColors(d);
  const t = locateText(d);
  const fonts: string[] = [];
  for (let o = t.fontsAt; o < t.textAt; o += FONT) fonts.push(cString(d.subarray(o, o + 32)).replace(/[^\x20-\x7e]/g, ''));

  let p = t.end + 4, covered = 0;
  const spans: RawSpan[] = [];
  while (covered < t.total) {
    const count = u32(d, p), len = u32(d, p + 4);
    if (!count || count > t.total - covered || len < 12 || len > 100_000 || p + 8 + len > d.length || u16(d, p + 8) !== 1 || u32(d, p + 10) !== len - 6)
      throw new InpError('The formatting of this document could not be read.', 'unsupported');
    spans.push({ count, record: d.subarray(p + 8, p + 8 + len) });
    covered += count;
    p += 8 + len;
  }

  const frames: RawFrame[] = [];
  const spansEnd = p;
  p += 10;
  while (p + FRAME <= d.length && u32(d, p) === 50) { frames.push(readFrame(d, p)); p += FRAME; }
  const framesEnd = p;
  if (!LINES_MARK.every((v, i) => d[p + i] === v)) throw new InpError('The page layout of this document could not be read.', 'unsupported');
  p += LINES_MARK.length;
  const linesAt = p;
  const lines: RawLine[] = [];
  covered = 0;
  while (covered < t.total) {
    const count = u32(d, p), len = u32(d, p + 12);
    if (!count || count > t.total - covered || len < 16 || p + 16 + len > d.length || len !== 16 + 30 * u16(d, p + 20))
      throw new InpError('The line layout of this document could not be read.', 'unsupported');
    lines.push({ count, height: u32(d, p + 4), flag: u32(d, p + 8), record: d.subarray(p + 16, p + 16 + len) });
    covered += count;
    p += 16 + len;
  }

  const s: Stream = {
    source: d, page, colors, fonts, defaults: readDefaults(d, u32(d, SECTION_AT + 18), t.fontsAt), groups: readGroups(d, u32(d, SECTION_AT)),
    head: d.subarray(0, t.textAt), text: t.items, spans, afterSpans: d.subarray(spansEnd, spansEnd + 10), frames,
    beforeLines: d.subarray(framesEnd, linesAt), lines, tail: d.subarray(p), totalBytes: t.total,
  };
  if (!equalBytes(buildStream(s), d)) throw new InpError('This document has a structure that is not supported yet.', 'unsupported');
  return s;
}

export function buildStream(s: Stream, addedPages: readonly Uint8Array[] = []): Uint8Array {
  let head: Uint8Array = s.head;
  if (addedPages.length) {
    const at = s.groups[s.groups.length - 1].end;
    head = concat([s.head.subarray(0, at), ...addedPages, s.head.subarray(at)]);
  }
  const parts: (Uint8Array | number[])[] = [head];
  for (const item of s.text) {
    if (item.kind === 'mark') parts.push([0, 0, 0, 0, item.value]);
    else parts.push(le32(item.para.bytes.length), item.para.bytes);
  }
  parts.push([255, 255, 255, 255]);
  for (const x of s.spans) parts.push(le32(x.count), le32(x.record.length), x.record);
  parts.push(s.afterSpans);
  for (const f of s.frames) parts.push(f.record);
  parts.push(s.beforeLines);
  for (const l of s.lines) parts.push(le32(l.count), le32(l.height), le32(l.flag), le32(l.record.length), l.record);
  parts.push(s.tail);
  const out = concat(parts);
  const growth = head.length - s.head.length, total = out.length - s.source.length;
  if (total !== 0 || growth !== 0) {
    const textSection = u32(s.source, SECTION_AT + 6 * 3);
    for (let i = 0; i < SECTIONS; i++) {
      const at = SECTION_AT + 6 * i, v = u32(s.source, at);
      putU32(out, at, v > textSection ? v + total : v + growth);
    }
  }
  return out;
}

export function makeFrame(like: RawFrame, page: number, used: number, broke = false): RawFrame {
  const record = like.record.slice();
  putU32(record, 4, used);
  putU16(record, 10, broke ? 1 : 0);
  putU16(record, 30, page);
  return { ...like, page, used, broke, record };
}

/** A copy of the last page's objects for a new page, with fresh serial numbers and handles. */
export function clonePageGroup(s: Stream, nth: number): Uint8Array {
  const last = s.groups[s.groups.length - 1];
  const max = (f: (g: PageGroup, o: PageObject) => number): number => Math.max(...s.groups.flatMap(g => g.objects.map(o => f(g, o))));
  const at = (o: PageObject, id: number): number => { for (let i = 6; i + 6 <= o.payload.length; i++) if (o.payload[i] === (id & 255) && o.payload[i + 1] === id >> 8) return i + 2; return -1; };
  const serial = (o: PageObject): number => (o.payload[6] === 0x82 && o.payload[7] === 0 ? u16(o.payload, 8) : 0);
  const story = (o: PageObject): number => { const i = o.kind === 3 ? at(o, 0x0308) : -1; return i < 0 ? 0 : u32(o.payload, i); };
  const nextSerial = max((_, o) => serial(o)) + 1 + 5 * nth, nextStory = max((_, o) => story(o)) + 1 + nth;
  const pageMark = max((_, o) => (o.kind === 1 && at(o, 0x7c07) > 0 ? u16(o.payload, at(o, 0x7c07) + 2) : 0)) + 1 + nth;
  const handle = Math.max(...s.groups.map(g => g.handle)) + 9 * (nth + 1), page = last.page + 1 + nth;
  let k = 0;
  const parts: (Uint8Array | number[])[] = [[...le16(last.objects.length), ...le32(handle)]];
  for (const o of last.objects) {
    const payload = o.payload.slice();
    if (serial(o)) putU16(payload, 8, nextSerial + k++);
    if (o.kind === 1) putU16(payload, at(o, 0x7c07) + 2, pageMark);
    if (o.kind === 3 && o.id === 5) putU32(payload, at(o, 0x0308), nextStory);
    parts.push(le16(o.kind), le16(o.id), le32(page), le32(payload.length), payload);
  }
  return concat(parts);
}

/** True when pages are the plain kind (one page object, four guides, text frame, page number) that can be repeated. */
export function canAddPages(s: Stream): boolean {
  const plain = (g: PageGroup): boolean => g.objects.map(o => `${o.kind}:${o.id}:${o.payload.length}`).join() === '1:0:66,6:1:44,6:2:44,6:3:44,6:4:44,3:5:20,3:6:20';
  const body = s.groups.filter(g => g.page >= 2);
  return body.length > 0 && plain(body[body.length - 1]) && s.groups[s.groups.length - 1] === body[body.length - 1];
}
