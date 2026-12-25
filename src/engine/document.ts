/** Opens an .inp file as an editable model, and writes an edited model back while leaving untouched text byte-for-byte. */
import { InpError, equalBytes, u16, i32, concat, le16, le32 } from './bytes';
import { Cfb } from './cfb';
import { decodeTokens, encodeText, tokenLength, tokenWidth, tokenize, tokensToBytes, type Token } from './codec';
import { buildStream, canAddPages, clonePageGroup, makeFrame, parseStream, type RawFrame, type RawLine, type RawSpan, type Stream, type TextItem } from './inpage100';
import type { DocModel, LineBreaks, ParaModel, RunModel } from './model';
import { AUTO_BASE, AUTO_LINE, FIXED_BASE, UNITS, resolvePara, resolveRun, restyle, styleRecord, styleTags, type ParaStyle, type RunStyle } from './style';

interface Segment { count: number; span: number }
interface BodyPara { bytes: Uint8Array; tokens: Token[]; segments: Segment[]; lines: RawLine[]; item: number; model: ParaModel }

export interface SaveReport {
  bytes: Uint8Array;
  changed: number; added: number; removed: number;
  pagesBefore: number; pagesAfter: number;
  /** Characters InPage has no code for; they are left out of the file. */
  lost: string[];
}

export class InpDocument {
  readonly model: DocModel;
  /** Why the file cannot be saved back as .inp, or null when it can. */
  readonly readOnlyReason: string | null;
  private readonly cfb: Cfb;
  private readonly name: string;
  private readonly s: Stream;
  private readonly body: BodyPara[] = [];
  private readonly bodyStory: number;
  private readonly bodyFrames: { first: number; count: number };
  private readonly bodyLines: { first: number; count: number };

  constructor(readonly file: Uint8Array) {
    this.cfb = new Cfb(file);
    const name = ['InPage100', 'InPage200'].find(n => this.cfb.find(n));
    if (!name) {
      if (this.cfb.entries.some(e => /^InPage\d+$/.test(e.name)))
        throw new InpError('This document was saved by a newer InPage version (Unicode format). That format is not supported yet.', 'newer-version');
      throw new InpError('This file does not contain an InPage document.', 'not-inpage');
    }
    this.name = name;
    this.s = parseStream(this.cfb.read(name));
    const s = this.s;

    // The body is the longest text shown on ordinary pages. Page 1 is the master page: its text is headers and page numbers.
    const size: number[] = [], onPages = new Set<number>();
    for (const i of s.text) if (i.kind === 'para') size[i.para.story] = (size[i.para.story] ?? 0) + i.para.bytes.length;
    let shown = 0;
    for (const f of s.frames) { if (f.id === 0) shown++; else if (f.page >= 2) onPages.add(shown); }
    const candidates = size.map((_, i) => i).filter(i => onPages.has(i));
    this.bodyStory = (candidates.length ? candidates : size.map((_, i) => i)).reduce((best, i) => (size[i] > size[best] ? i : best));

    let reason: string | null = null;
    let span = 0, spanAt = 0, line = 0, firstLine = -1, lineCount = 0;
    s.text.forEach((item, index) => {
      if (item.kind === 'mark') return;
      const { bytes, story } = item.para, segments: Segment[] = [], lines: RawLine[] = [];
      for (let left = bytes.length; left > 0;) {
        const take = Math.min(left, s.spans[span].count - spanAt);
        segments.push({ count: take, span });
        left -= take; spanAt += take;
        if (spanAt === s.spans[span].count) { span++; spanAt = 0; }
      }
      let left = bytes.length;
      while (left > 0 && line < s.lines.length) { left -= s.lines[line].count; lines.push(s.lines[line++]); }
      if (left !== 0) reason = 'Lines in this document run across paragraphs in a way that is not supported yet.';
      if (story !== this.bodyStory) return;
      if (firstLine < 0) firstLine = line - lines.length;
      lineCount += lines.length;
      const tokens = tokenize(bytes);
      this.body.push({ bytes, tokens, segments, lines, item: index, model: this.toModel(tokens, segments, lines, this.body.length) });
    });
    this.bodyLines = { first: firstLine, count: lineCount };

    let group = 0, first = -1, count = 0;
    s.frames.forEach((f, i) => {
      if (f.id === 0) group++;
      else if (group === this.bodyStory) { if (first < 0) first = i; count++; }
    });
    this.bodyFrames = { first, count };

    if (s.text.some(i => i.kind === 'mark' && i.value === 1)) reason = 'This document contains tables or inline boxes, which this version can show but not save back to .inp.';
    else if (!reason && (first < 0 || !this.pagesOf(this.body.flatMap(b => b.lines)))) reason = 'The page layout of this document is not fully understood yet.';
    const perPage = first < 0 ? null : this.pagesOf(this.body.flatMap(b => b.lines));
    if (perPage) {
      const startsAt = new Map<number, ParaModel>();
      let at = 0;
      for (const b of this.body) { startsAt.set(at, b.model); at += b.lines.length; }
      at = 0;
      perPage.forEach((n, k) => {
        at += n;
        const next = startsAt.get(at);
        if (s.frames[first + k].broke && next) next.pageBreak = true;
      });
    }
    this.readOnlyReason = reason;
    this.model = {
      page: s.page, fonts: s.fonts, colors: s.colors, paragraphs: this.body.map(b => b.model), pageNumbers: this.pageNumbers(),
    };
  }

  get pageCount(): number { return this.bodyFrames.count; }

  /**
   * Number of lines on each page according to the saved frame heights, or null if they do not add up.
   * Lines left over are accepted only when the last page is full: InPage keeps text that no longer fits.
   */
  private pagesOf(lines: readonly RawLine[]): number[] | null {
    const out: number[] = [];
    let i = 0, room = 0;
    for (let k = 0; k < this.bodyFrames.count; k++) {
      const f = this.s.frames[this.bodyFrames.first + k];
      let y = 0, n = 0;
      while (i < lines.length && y + lines[i].height <= f.used + 2) { y += lines[i].height; i++; n++; }
      if (Math.abs(y - f.used) > 2) return null;
      out.push(n);
      room = f.height - y;
    }
    return i === lines.length || lines[i].height > room ? out : null;
  }

  private pageNumbers(): DocModel['pageNumbers'] {
    const box = this.s.groups.find(g => g.page === 1)?.objects.find(o => o.kind === 3 && o.id === 6);
    const para = this.s.text.find(i => i.kind === 'para' && i.para.bytes.length === 2 && i.para.bytes[0] === 2);
    if (!box || !para) return null;
    const v: Record<number, number> = {};
    for (let i = 6; i + 6 <= box.payload.length; i++) if (box.payload[i + 1] === 0x7e && box.payload[i] <= 3 && v[box.payload[i]] === undefined) v[box.payload[i]] = i32(box.payload, i + 2) / UNITS;
    if (v[0] === undefined || v[1] === undefined || !v[2]) return null;
    return { x: v[0], y: v[1], width: v[2], size: this.s.defaults.run.size };
  }

  private styles = new Map<number, { run: RunStyle; para: ParaStyle }>();
  private style(span: number): { run: RunStyle; para: ParaStyle } {
    let v = this.styles.get(span);
    if (!v) {
      const tags = styleTags(this.s.spans[span].record);
      v = { run: resolveRun(tags, this.s.defaults.run), para: resolvePara(tags, this.s.defaults.para) };
      this.styles.set(span, v);
    }
    return v;
  }

  private toModel(tokens: Token[], segments: Segment[], lines: RawLine[], src: number): ParaModel {
    const shown = decodeTokens(tokens), runs: RunModel[] = [];
    let t = 0;
    for (const seg of segments) {
      let left = seg.count, text = '';
      while (left > 0 && t < tokens.length) {
        left -= tokenLength(tokens[t]);
        if (!(t === tokens.length - 1 && tokens[t][1] === 13)) text += shown[t];
        t++;
      }
      if (!text) continue;
      const last = runs[runs.length - 1];
      if (last && last.src === seg.span) last.text += text;
      else runs.push({ text, src: seg.span, ...this.style(seg.span).run });
    }
    const end = segments[segments.length - 1].span, para = this.style(end).para;
    let fit: number | null = null;
    if (lines.length === 1 && runs.length) {
      const r = lines[0].record;
      let min = Infinity, max = -Infinity;
      for (let i = 0; i < u16(r, 4); i++) {
        if (u16(r, 16 + 30 * i) === 0x7f03) continue;
        min = Math.min(min, i32(r, 24 + 30 * i)); max = Math.max(max, i32(r, 28 + 30 * i));
      }
      if (max > min) fit = (max - min) / UNITS;
    }
    return { src, ...para, end: { src: end, ...this.style(end).run }, runs, pageBreak: false, fit };
  }

  /** Builds a new .inp file. The file this document was opened from is never touched. `reflow` lays out every page afresh. */
  save(edited: DocModel, breaks: LineBreaks | null = null, reflow = false): SaveReport {
    if (this.readOnlyReason) throw new InpError(this.readOnlyReason, 'read-only');
    if (!edited.paragraphs.length) throw new InpError('A document needs at least one paragraph.');
    const s = this.s, lost: string[] = [], used = new Set<number>();
    const spans: RawSpan[] = [], text: TextItem[] = [], lines: RawLine[] = [];
    let changed = 0, added = 0, lastSpan = -1, lastRecord: Uint8Array | null = null;

    const pushSpan = (count: number, span: number, record: Uint8Array): void => {
      const top = spans[spans.length - 1];
      if (top && ((span >= 0 && span === lastSpan) || (span < 0 && lastRecord && equalBytes(lastRecord, record)))) top.count += count;
      else spans.push({ count, record });
      lastSpan = span; lastRecord = record;
    };

    const bodyLines: RawLine[] = [], forced = new Set<number>();
    let untouchedLines = 0, prefix = true;
    const emitBody = (): void => {
      edited.paragraphs.forEach((p, index) => {
        const from = p.src === null ? undefined : this.body[p.src];
        if (p.pageBreak && index > 0) forced.add(bodyLines.length);
        if (p.pageBreak !== (from?.model.pageBreak ?? false)) prefix = false;
        if (from && sameParagraph(p, from.model)) {
          used.add(p.src!);
          text.push({ kind: 'para', para: { bytes: from.bytes, story: this.bodyStory } });
          for (const g of from.segments) pushSpan(g.count, g.span, s.spans[g.span].record);
          bodyLines.push(...from.lines);
          if (prefix && p.src === index) untouchedLines = bodyLines.length; else prefix = false;
          return;
        }
        prefix = false;
        if (from && !used.has(p.src!)) { used.add(p.src!); changed++; } else added++;
        const made = this.encodeParagraph(p, from, breaks ? breaks[index] ?? [] : this.estimateBreaks(p), lost);
        text.push({ kind: 'para', para: { bytes: made.bytes, story: this.bodyStory } });
        for (const x of made.spans) pushSpan(x.count, -1, x.record);
        bodyLines.push(...made.lines);
      });
    };

    let bodyDone = false, span = 0, spanAt = 0;
    for (const item of s.text) {
      if (item.kind === 'mark') { text.push(item); continue; }
      if (item.para.story === this.bodyStory) {
        if (!bodyDone) { emitBody(); bodyDone = true; }
      } else text.push(item);
      for (let left = item.para.bytes.length; left > 0;) {
        const take = Math.min(left, s.spans[span].count - spanAt);
        if (item.para.story !== this.bodyStory) pushSpan(take, span, s.spans[span].record);
        left -= take; spanAt += take;
        if (spanAt === s.spans[span].count) { span++; spanAt = 0; }
      }
    }
    const lastOld = s.lines[this.bodyLines.first + this.bodyLines.count - 1];
    if (untouchedLines < bodyLines.length) {
      const end = bodyLines.length - 1;
      bodyLines.forEach((l, i) => {
        if (i === end ? l.flag !== lastOld.flag : l === lastOld && l.flag !== 0) bodyLines[i] = { ...l, flag: i === end ? lastOld.flag : 0 };
      });
    }
    lines.push(...s.lines.slice(0, this.bodyLines.first), ...bodyLines, ...s.lines.slice(this.bodyLines.first + this.bodyLines.count));

    const placed = this.paginate(bodyLines, reflow ? 0 : untouchedLines, forced);
    const f = this.bodyFrames;
    const frames = [...s.frames.slice(0, f.first), ...placed.frames, ...s.frames.slice(f.first + f.count)];
    const stream = buildStream({ ...s, text, spans, frames, lines }, placed.added);
    // The result must read back as a complete document before anyone is offered it.
    const check = parseStream(stream);
    const wanted = lines.length;
    if (check.lines.length !== wanted || check.frames.length !== frames.length) throw new InpError('The saved document failed its own check, so nothing was written.');
    const bytes = this.cfb.replace(this.name, stream);
    if (!equalBytes(new Cfb(bytes).read(this.name), stream)) throw new InpError('The saved container failed its own check, so nothing was written.');
    return {
      bytes, changed, added, removed: this.body.length - used.size, pagesBefore: f.count,
      pagesAfter: Math.max(f.count, placed.frames.length), lost: [...new Set(lost)],
    };
  }

  private paginate(lines: readonly RawLine[], untouched: number, forced: ReadonlySet<number>): { frames: RawFrame[]; added: Uint8Array[] } {
    // Lines that overflowed the last page in InPage are left as they were unless something changed.
    const { first, count } = this.bodyFrames, original = this.s.frames.slice(first, first + count);
    if (untouched === lines.length && untouched === this.bodyLines.count) return { frames: original, added: [] };
    const perPage = this.pagesOf(this.body.flatMap(b => b.lines))!;
    const frames: RawFrame[] = [], added: Uint8Array[] = [];
    let i = 0, k = 0;
    // Pages before the first change stay exactly as InPage laid them out.
    while (k < count && i + perPage[k] <= untouched && !(i + perPage[k] === untouched && untouched < lines.length)) { frames.push(original[k]); i += perPage[k]; k++; }
    for (; k < count || i < lines.length; k++) {
      let like = original[k];
      if (!like) {
        if (!canAddPages(this.s)) throw new InpError('This edit needs more pages, and this document’s pages are too complex to add to. Save in the InPage Modern format instead.', 'pages');
        like = makeFrame(original[count - 1], original[count - 1].page + (k - count) + 1, 0);
        added.push(clonePageGroup(this.s, k - count));
      }
      let y = 0;
      const start = i;
      while (i < lines.length && (i === start || (!forced.has(i) && y + lines[i].height <= like.height + 2))) y += lines[i++].height;
      const broke = i < lines.length && forced.has(i);
      frames.push(y === like.used && broke === like.broke ? like : makeFrame(like, like.page, y, broke));
    }
    return { frames, added };
  }

  /** Where lines would break by the measured letter widths, for text that no screen has laid out. */
  private estimateBreaks(p: ParaModel): number[] {
    const room = this.s.frames[this.bodyFrames.first].width - Math.round((p.right + p.left) * UNITS), out: number[] = [];
    let char = 0, width = Math.round(p.first * UNITS), space = 0, sinceSpace = 0;
    for (const r of p.runs) {
      const { tokens } = encodeText(r.text);
      for (let i = 0; i < r.text.length; i++, char++) {
        const w = tokens[i].reduce((n, t) => n + tokenWidth(t), 0) * r.size * UNITS;
        width += w;
        if (r.text[i] === ' ') { if (width - w <= room) { space = char + 1; sinceSpace = 0; } else sinceSpace += w; } else sinceSpace += w;
        if (width > room && r.text[i] !== ' ' && space > (out[out.length - 1] ?? 0)) { out.push(space); width = sinceSpace; }
      }
    }
    return out;
  }

  private encodeParagraph(p: ParaModel, from: BodyPara | undefined, breaks: number[], lost: string[]): { bytes: Uint8Array; spans: RawSpan[]; lines: RawLine[] } {
    const s = this.s, full = p.runs.map(r => r.text).join('');
    const enc = encodeText(full, from?.tokens);
    lost.push(...enc.lost);
    const para: ParaStyle = { align: p.align, right: p.right, left: p.left, first: p.first, lineHeight: p.lineHeight, before: p.before, after: p.after };
    const record = (r: RunStyle & { src: number | null }): Uint8Array => {
      const known = r.src !== null && r.src >= 0 && r.src < s.spans.length;
      const base = known ? s.spans[r.src!].record : null, tags = base ? styleTags(base) : [];
      const next = restyle(tags, s.defaults.run, s.defaults.para, r, para);
      return base && next.length === tags.length && next.every((t, i) => t === tags[i]) ? base : styleRecord(next);
    };
    const spans: RawSpan[] = [], tokens: Token[] = [];
    interface Piece { from: number; to: number; ems: number; latin: boolean; size: number; spaces: number; mark: boolean; line: number }
    const pieces: Piece[] = [];
    let char = 0, at = 0;
    const lineOf = (c: number): number => { let n = 0; while (n < breaks.length && c >= breaks[n]) n++; return n; };
    p.runs.forEach((r, ri) => {
      let bytes = 0;
      const stop = char + r.text.length, own = enc.tokens.slice(char, stop).flatMap((list, i) => list.map(t => ({ t, line: lineOf(char + i) })));
      char = stop;
      for (const { t, line } of own) {
        const len = tokenLength(t), latin = t[0] === 0, top = pieces[pieces.length - 1];
        const spaces = t[1] === 0x20 ? 1 : 0;
        if (top && top.latin === latin && top.line === line && bytes > 0) { top.to += len; top.ems += tokenWidth(t); top.spaces += spaces; }
        else pieces.push({ from: at, to: at + len, ems: tokenWidth(t), latin, size: r.size, spaces, mark: false, line });
        tokens.push(t); at += len; bytes += len;
      }
      if (bytes) spans.push({ count: bytes, record: record(p.runs[ri]) });
    });
    pieces.push({ from: at, to: at + 1, ems: 0.3485, latin: false, size: p.end.size, spaces: 0, mark: true, line: pieces.length ? pieces[pieces.length - 1].line : 0 });
    tokens.push([0, 13]);
    spans.push({ count: 1, record: record(p.end) });
    return { bytes: tokensToBytes(tokens), spans, lines: this.layLines(pieces, p) };
  }

  /** Line records for new or changed text. InPage re-measures these; widths here are close estimates. */
  private layLines(pieces: { from: number; to: number; ems: number; latin: boolean; size: number; spaces: number; mark: boolean; line: number }[], p: ParaModel): RawLine[] {
    const frame = this.s.frames[this.bodyFrames.first], width = frame.width, right = width - Math.round(p.right * UNITS), left = Math.round(p.left * UNITS);
    const out: RawLine[] = [];
    const lineIds = [...new Set(pieces.map(x => x.line))];
    lineIds.forEach((id, n) => {
      const row = pieces.filter(x => x.line === id), base = row[0].from, isLast = n === lineIds.length - 1;
      const natural = row.map(x => x.ems * x.size * UNITS);
      const total = natural.reduce((a, b) => a + b, 0), room = right - left;
      const full = p.align === 4 || (p.align === 3 && !isLast);
      const scale = total > 0 && (total > room || full) ? room / total : 1;
      let x = p.align === 2 ? right - (room - total * scale) / 2 : p.align === 0 ? left + total * scale : right;
      const runs = row.map((r, i) => {
        const x1 = Math.round(x), x0 = Math.round(x - natural[i] * scale);
        x = x0;
        const kind = r.mark ? 0x7f03 : r.latin ? 0x7f80 : 0x7f85, flag = (i === 0 ? 2 : 0) | (i === row.length - 1 ? 1 : 0);
        return concat([le16(kind), le16(flag), le16(r.from - base), le16(r.to - base), le32(x0), le32(x1), le16(r.spaces), le32(0), le32(0), le32(r.mark ? 0 : 2610)]);
      }).reverse();
      // As InPage does: the largest text size sets the height, and the paragraph mark counts only when it is alone.
      const sized = row.filter(r => !r.mark), size = Math.max(...(sized.length ? sized : row).map(r => r.size));
      const own = Math.round((p.lineHeight || size * AUTO_LINE) * UNITS);
      const before = n === 0 ? Math.round(p.before * UNITS) : 0, after = isLast ? Math.round(p.after * UNITS) : 0;
      const record = concat([le32(Math.round((p.lineHeight ? p.lineHeight * FIXED_BASE : size * AUTO_BASE) * UNITS) + before), le16(runs.length), le16(1), le32(0), le32(width), ...runs]);
      out.push({ count: row[row.length - 1].to - base, height: own + before + after, flag: 0, record });
    });
    return out;
  }
}

function sameParagraph(a: ParaModel, b: ParaModel): boolean {
  const para = (p: ParaModel): (number | null)[] => [p.align, p.right, p.left, p.first, p.lineHeight, p.before, p.after];
  const run = (r: RunStyle & { src: number | null }): unknown[] => [r.src, r.urdu, r.latin, r.size, r.bold, r.italic, r.color, r.tracking];
  if (para(a).some((v, i) => v !== para(b)[i]) || a.runs.length !== b.runs.length) return false;
  if (run(a.end).some((v, i) => v !== run(b.end)[i])) return false;
  return a.runs.every((r, i) => r.text === b.runs[i].text && run(r).every((v, k) => v === run(b.runs[i])[k]));
}

