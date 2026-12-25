/** Writes the .inp files that have to be opened in InPage 2009 by hand. Usage: make-checks <sample.inp> <blank.inp> <out folder> */
import { readFileSync, writeFileSync } from 'node:fs';
import { InpDocument, type DocModel, type ParaModel } from '../src/engine';
const [sample, blank, out] = process.argv.slice(2);
const open = (p: string): InpDocument => new InpDocument(new Uint8Array(readFileSync(p)));
const para = (like: ParaModel, text: string, patch: Partial<ParaModel> = {}, run: Partial<ParaModel['end']> = {}): ParaModel => {
  const end = { ...like.end, ...run };
  return { ...structuredClone(like), src: null, pageBreak: false, fit: null, ...patch, end, runs: text ? [{ ...end, text }] : [] };
};
const write = (name: string, d: InpDocument, m: DocModel): void => {
  const r = d.save(m);
  const again = new InpDocument(r.bytes);
  if (again.model.paragraphs.length !== m.paragraphs.length) throw new Error('check failed');
  writeFileSync(`${out}/${name}`, r.bytes);
  console.log(name, r.pagesBefore, '->', r.pagesAfter, 'pages', r.bytes.length, 'bytes');
};
{
  const d = open(sample), m = structuredClone(d.model), like = m.paragraphs[2];
  m.paragraphs.push(para(like, 'ٹیسٹ تن ۔ ایہہ سطر نویں صفحے تے ہونی چاہیدی اے', { pageBreak: true }, { size: 18, color: 4 }));
  for (let i = 1; i <= 40; i++) m.paragraphs.push(para(like, `سطر نمبر ${i}`, {}, { size: 15, color: 2 }));
  write('CHECK-3-added-pages.inp', d, m);
}
{
  const d = open(blank), m = structuredClone(d.model), like = m.paragraphs[0];
  m.paragraphs = [para(like, 'نویں دستاویز', { align: 2 }, { size: 24, color: 8 }), para(like, 'ایہہ دستاویز نویں سافٹ ویر وچ شروع توں بنائی گئی اے', { align: 1 }), para(like, 'سجے پاسے', { align: 1 }), para(like, 'وچکار', { align: 2 }), para(like, 'کھبے پاسے', { align: 0 }),
    para(like, 'پوری سطر برابر پھیلی ہوئی', { align: 4 }), para(like, 'موٹی لکھائی', {}, { bold: true }), para(like, 'English 123 اردو', {}, { color: 4 }), ...Array.from({ length: 40 }, (_, i) => para(like, `سطر نمبر ${i + 1}`))];
  write('CHECK-4-new-document.inp', d, m);
}
