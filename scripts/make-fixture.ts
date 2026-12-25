/** Builds tests/fixtures/made.inp: neutral text in several styles over several pages. Usage: make-fixture <blank.inp> <out.inp> */
import { readFileSync, writeFileSync } from 'node:fs';
import { InpDocument, type ParaModel } from '../src/engine';
const [blank, out] = process.argv.slice(2);
const d = new InpDocument(new Uint8Array(readFileSync(blank))), m = structuredClone(d.model), like = m.paragraphs[0];
const para = (text: string, patch: Partial<ParaModel> = {}, run: Partial<ParaModel['end']> = {}): ParaModel => {
  const end = { ...like.end, ...run };
  return { ...structuredClone(like), src: null, pageBreak: false, fit: null, ...patch, end, runs: text ? [{ ...end, text }] : [] };
};
m.paragraphs = [];
for (let part = 1; part <= 6; part++) {
  m.paragraphs.push(para(`حصہ ${part} صفحے 1--7`, { align: 2, pageBreak: part === 4 }, { size: 24, color: 4 }));
  for (let i = 1; i <= 12; i++) {
    m.paragraphs.push(para(`سطر نمبر ${i} وچ لکھیا ہویا نمونہ متن`, { align: 4, right: 40, left: 40 }, { size: 15 }));
    m.paragraphs.push(para(`Latin ${i} اور اردو (${i})`, { align: 1 }, { size: 18, color: 8, bold: i % 3 === 0, italic: i % 4 === 0 }));
  }
}
const r = d.save(m);
writeFileSync(out, r.bytes);
const again = new InpDocument(r.bytes);
console.log('fixture', r.bytes.length, 'bytes', again.model.paragraphs.length, 'paragraphs', again.pageCount, 'pages', 'break at', again.model.paragraphs.findIndex(p => p.pageBreak));
