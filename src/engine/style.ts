/** InPage style records: `01 00 | u32 length | 80 00 00 00 00 00 | tag,value,…`. Unknown tags are carried through untouched. */
import { concat, i32, le16, le32, u16, u32 } from './bytes';

export const UNITS = 2000; // InPage units per point
/** Height of an automatic line, and depth of its baseline, relative to the font size (measured from saved documents). */
export const AUTO_LINE = 1.65232;
export const AUTO_BASE = 1.30077;
/** Baseline depth of a fixed-height line, as a share of that height. */
export const FIXED_BASE = 0.75;

const WIDE = new Set([0x00, 0x05, 0x06, 0x21, 0x48, 0x81, 0x82, 0x83, 0x8a, 0x8b, 0x8d, 0x8e, 0x8f]);
const inRange = (k: number, a: number, b: number): boolean => k >= a && k <= b;

export const TAG = {
  latinFont: 0x0201, urduFont: 0x0202, size: 0x7f00, weight: 0x7f02, italic: 0x7f03, tracking: 0x7f06, color: 0x7f07,
  align: 0x7f80, right: 0x7f81, left: 0x7f82, first: 0x7f83, lineHeight: 0x7f8a, before: 0x7f8e, after: 0x7f8f,
} as const;

export interface Tag { id: number; value: number; bytes: Uint8Array }

function widthOf(group: number, key: number): number | undefined {
  if (group === 0x02) return key <= 0x1b ? 2 : undefined;
  if (group !== 0x7f) return undefined;
  if (key === 0x93) return 10;
  if (inRange(key, 0x00, 0x0d) || inRange(key, 0x20, 0x25) || inRange(key, 0x42, 0x4a) || inRange(key, 0x80, 0x99)) return WIDE.has(key) ? 4 : 2;
  return undefined;
}

function parseKnown(b: Uint8Array, from: number): { tags: Tag[]; end: number } {
  const tags: Tag[] = [];
  let p = from;
  while (p + 4 <= b.length) {
    const w = widthOf(b[p + 1], b[p]);
    if (w === undefined || p + 2 + w > b.length) break;
    tags.push({ id: (b[p + 1] << 8) | b[p], value: w === 2 ? u16(b, p + 2) : i32(b, p + 2), bytes: b.subarray(p, p + 2 + w) });
    p += 2 + w;
  }
  return { tags, end: p };
}

/** Splits a tag list. Stretches that are not understood become a single tag with id -1 holding the original bytes. */
export function parseTags(b: Uint8Array): Tag[] {
  const out: Tag[] = [];
  let p = 0;
  while (p < b.length) {
    const { tags, end } = parseKnown(b, p);
    out.push(...tags);
    if (end >= b.length) break;
    let q = Math.min(end + 2, b.length);
    while (q < b.length && parseKnown(b, q).end !== b.length) q++;
    out.push({ id: -1, value: 0, bytes: b.subarray(end, q) });
    p = q;
  }
  return out;
}

const PREFIX = 12;
export const styleTags = (record: Uint8Array): Tag[] => parseTags(record.subarray(PREFIX));
export function styleRecord(tags: readonly Tag[]): Uint8Array {
  const body = concat([[0x80, 0, 0, 0, 0, 0], ...tags.map(t => t.bytes)]);
  return concat([[1, 0], le32(body.length), body]);
}

export function makeTag(id: number, value: number): Tag {
  const group = id >> 8, key = id & 255, w = widthOf(group, key)!;
  return { id, value, bytes: Uint8Array.from([key, group, ...(w === 4 ? le32(value) : le16(value))]) };
}
export function setTag(tags: readonly Tag[], id: number, value: number): Tag[] {
  const next = makeTag(id, value), out = tags.slice();
  const at = out.findIndex(t => t.id === id);
  if (at >= 0) { out[at] = next; return out; }
  const pos = out.findIndex(t => t.id > id);
  out.splice(pos < 0 ? out.length : pos, 0, next);
  return out;
}

export interface RunStyle {
  /** Indexes into the document's font list. */
  urdu: number; latin: number;
  /** Points. */
  size: number;
  bold: boolean; italic: boolean;
  /** Index into the document's colour list. */
  color: number;
  /** Letter spacing in thousandths of the font size. */
  tracking: number;
}
export type Align = 0 | 1 | 2 | 3 | 4; // left, right, centre, justify, justify including the last line
export interface ParaStyle {
  align: Align;
  /** Points, measured from the right and left text edges. */
  right: number; left: number; first: number;
  /** Fixed line height in points; 0 means automatic. */
  lineHeight: number;
  before: number; after: number;
}

export const DEFAULT_RUN: RunStyle = { urdu: 0, latin: 3, size: 12, bold: false, italic: false, color: 2, tracking: 0 };
export const DEFAULT_PARA: ParaStyle = { align: 1, right: 0, left: 0, first: 0, lineHeight: 0, before: 0, after: 0 };

const EM_FLAG = 0x3fff;
function readTracking(v: number, size: number): number {
  if (((v >>> 16) & 0xffff) === EM_FLAG) return (v << 16) >> 16;
  return size > 0 ? Math.round((v / UNITS / size) * 1000) : 0;
}

export function resolveRun(tags: readonly Tag[], base: RunStyle): RunStyle {
  const s = { ...base };
  let tracking: number | undefined;
  for (const { id, value } of tags) {
    if (id === TAG.latinFont) s.latin = value;
    else if (id === TAG.urduFont) s.urdu = value;
    else if (id === TAG.size && value > 0 && value <= 2_000_000) s.size = value / UNITS;
    else if (id === TAG.weight) s.bold = value >= 600;
    else if (id === TAG.italic) s.italic = value === 1;
    else if (id === TAG.color) s.color = value;
    else if (id === TAG.tracking) tracking = value;
  }
  if (tracking !== undefined) s.tracking = readTracking(tracking, s.size);
  return s;
}
export function resolvePara(tags: readonly Tag[], base: ParaStyle): ParaStyle {
  const s = { ...base };
  for (const { id, value } of tags) {
    if (id === TAG.align && value <= 4) s.align = value as Align;
    else if (id === TAG.right) s.right = value / UNITS;
    else if (id === TAG.left) s.left = value / UNITS;
    else if (id === TAG.first) s.first = value / UNITS;
    else if (id === TAG.lineHeight) s.lineHeight = value > 0 ? value / UNITS : 0;
    else if (id === TAG.before) s.before = Math.max(0, value / UNITS);
    else if (id === TAG.after) s.after = Math.max(0, value / UNITS);
  }
  return s;
}

/** Applies only the properties that differ, so an unchanged property keeps its original bytes (or stays absent). */
export function restyle(tags: readonly Tag[], baseRun: RunStyle, basePara: ParaStyle, run: RunStyle, para: ParaStyle): Tag[] {
  let out = tags.slice();
  const r = resolveRun(tags, baseRun), p = resolvePara(tags, basePara);
  const set = (id: number, v: number): void => { out = setTag(out, id, v); };
  const pt = (v: number): number => Math.round(v * UNITS);
  if (run.latin !== r.latin) set(TAG.latinFont, run.latin);
  if (run.urdu !== r.urdu) set(TAG.urduFont, run.urdu);
  if (pt(run.size) !== pt(r.size)) set(TAG.size, pt(run.size));
  if (run.bold !== r.bold) set(TAG.weight, run.bold ? 700 : 400);
  if (run.italic !== r.italic) set(TAG.italic, run.italic ? 1 : 0);
  if (run.color !== r.color) set(TAG.color, run.color);
  if (Math.round(run.tracking) !== r.tracking) set(TAG.tracking, (EM_FLAG << 16) | (Math.round(run.tracking) & 0xffff));
  if (para.align !== p.align) set(TAG.align, para.align);
  if (pt(para.right) !== pt(p.right)) set(TAG.right, pt(para.right));
  if (pt(para.left) !== pt(p.left)) set(TAG.left, pt(para.left));
  if (pt(para.first) !== pt(p.first)) set(TAG.first, pt(para.first));
  if (pt(para.lineHeight) !== pt(p.lineHeight)) set(TAG.lineHeight, pt(para.lineHeight));
  if (pt(para.before) !== pt(p.before)) set(TAG.before, pt(para.before));
  if (pt(para.after) !== pt(p.after)) set(TAG.after, pt(para.after));
  return out;
}

export const recordLength = (b: Uint8Array): number => u32(b, 2);
