/** Builds assets/blank.inp: the structure of a real InPage document with one empty page and no content. Usage: make-blank <source.inp> <out.inp> */
import { readFileSync, writeFileSync } from 'node:fs';
import { InpDocument } from '../src/engine';
import { concat, le32, putU32, u32 } from '../src/engine/bytes';
import { Cfb } from '../src/engine/cfb';
import { buildStream, makeFrame, parseStream, type Stream } from '../src/engine/inpage100';
import { AUTO_LINE, UNITS, makeTag, styleRecord, TAG } from '../src/engine/style';

const [src, out] = process.argv.slice(2);
const cfb = new Cfb(new Uint8Array(readFileSync(src))), s = parseStream(cfb.read('InPage100'));
const last = s.groups.find(g => g.page === 2)!, end = s.groups.at(-1)!.end, cut = end - last.end;
const head = concat([s.head.subarray(0, last.end), s.head.subarray(end)]);
const paras = s.text.filter(t => t.kind === 'para');
const textAt = (story: number): Uint8Array => paras.find(p => p.para.story === story)!.para.bytes;
const small = [textAt(0), textAt(1)], size = 18, height = Math.round(size * AUTO_LINE * UNITS);
const mark = (b: Uint8Array, story: number) => ({ kind: 'para' as const, para: { bytes: b, story } });
const template = s.lines[1];
const lineRecord = template.record.slice();
const body: Stream = {
  ...s, head, totalBytes: 4,
  text: [mark(small[0], 0), { kind: 'mark', value: 0 }, mark(small[1], 1), { kind: 'mark', value: 0 }, mark(Uint8Array.from([13]), 2), { kind: 'mark', value: 0 }],
  spans: [{ count: 2, record: s.spans[0].record }, { count: 1, record: s.spans[1].record }, { count: 1, record: styleRecord([makeTag(TAG.size, size * UNITS)]) }],
  frames: [...s.frames.slice(0, 4), makeFrame(s.frames[4], 2, height), s.frames.at(-1)!],
  lines: [s.lines[0], s.lines[1], { count: 1, height, flag: 1, record: lineRecord }],
};
const stream = buildStream({ ...body, source: s.source });
// buildStream shifts section offsets by the change in the page list; verify that the text section still lines up.
const section = u32(stream, 0x12 + 18);
if (section !== u32(s.source, 0x12 + 18)) { /* already shifted */ } else for (let i = 0; i < 4; i++) putU32(stream, 0x12 + 6 * i, u32(s.source, 0x12 + 6 * i) - cut);
void le32;
const file = cfb.replace('InPage100', stream), doc = new InpDocument(file);
if (doc.readOnlyReason || doc.pageCount !== 1 || doc.model.paragraphs.length !== 1) throw new Error(`Blank document check failed: ${doc.readOnlyReason}`);
writeFileSync(out, file);
console.log('blank document', file.length, 'bytes; stream', stream.length);
