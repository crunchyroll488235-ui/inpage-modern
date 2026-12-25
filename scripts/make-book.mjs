/** The whole collection as one PDF, Surah 1 to 114: cover, contents with links, one run of page numbers.
 *  Usage: node scripts/make-book.mjs <the poet's surah-3.inp> <out.pdf>   (build the app first; needs Playwright and Python's pypdf) */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launch, menu, ready, workspace } from '../tests/e2e/lib.mjs';

const root = resolve(import.meta.dirname, '..'), [poet, out] = process.argv.slice(2).map(p => resolve(p)), dir = mkdtempSync(join(tmpdir(), 'book-'));
const { chromium } = createRequire(import.meta.url)('playwright');
const { surahs } = JSON.parse(readFileSync(join(root, 'assets/quran/quran.json'), 'utf8'));
const FRONT = 3; // cover and two pages of contents

const maker = join(dir, 'copy.cjs'), batches = readdirSync(join(root, 'content/poetry')).filter(f => /^batch-\d+\.txt$/.test(f)).map(f => join(root, 'content/poetry', f));
execFileSync('npx', ['esbuild', 'scripts/make-reading-copy.ts', '--bundle', '--platform=node', '--format=cjs', `--outfile=${maker}`, '--log-level=warning'], { cwd: root, shell: process.platform === 'win32' });
const copy = range => { const file = join(dir, `${range}.inp`); execFileSync('node', ['--no-warnings', maker, `--surahs=${range}`, ...batches, file], { cwd: root }); return file; };
const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const parts = [{ file: copy('1-2'), surahs: span(1, 2) }, { file: poet, surahs: [3], whole: true }, { file: copy('4-35'), surahs: span(4, 35) }, { file: copy('36-114'), surahs: span(36, 114) }];

await Promise.all(parts.map(async (p, i) => {
  Object.assign(p, await launch(workspace(), [p.file], `book${i}`)); await ready(p.page); await p.page.waitForTimeout(800);
  // A heading must not stand alone at the foot of a page: it moves to the next one, with whatever leads into it.
  if (!p.whole) p.moved = await p.page.evaluate(() => {
    const e = window.pageEditor, title = k => /^(سورۃ |آیات |بِسْمِ)/.test(e.view.state.doc.child(k).textContent);
    for (let from = 1, moved = 0; ; moved++) {
      const pages = e.pager.layout.pages; let k = 0;
      for (; from < pages.length; from++) { k = pages[from].para; if (!pages[from].skip && title(k - 1)) break; }
      if (from >= pages.length) return moved;
      while (title(k - 1)) k--;
      let pos = 0; for (let i = 0; i < k; i++) pos += e.view.state.doc.child(i).nodeSize;
      e.view.dispatch(e.view.state.tr.setNodeAttribute(pos, 'pageBreak', true));
      if (moved > 200) throw new Error('Headings do not settle');
    }
  });
  Object.assign(p, await p.page.evaluate(whole => {
    const { view, pager } = window.pageEditor, pages = pager.layout.pages, starts = [];
    view.state.doc.forEach((n, _, k) => { if (whole ? k === 0 : n.textContent.startsWith('سورۃ ')) starts.push(pages.findLastIndex(s => s.para < k || (s.para === k && !s.skip))); });
    return { count: pages.length, starts };
  }, !!p.whole));
  if (p.starts.length !== p.surahs.length) throw new Error(`${p.file}: ${p.starts.length} headings for ${p.surahs.length} surahs`);
}));
console.log('headings moved:', parts.map(p => p.moved ?? 0).join(', '), ' pages:', parts.map(p => p.count).join(', '));
let at = FRONT; const where = {};
for (const p of parts) { p.offset = at; p.surahs.forEach((n, i) => (where[n] = at + p.starts[i] + 1)); at += p.count; }
await Promise.all(parts.map(async (p, i) => {
  p.pdf = join(dir, `part${i}.pdf`);
  await p.page.evaluate(offset => { const e = window.pageEditor, number = e.pageNumberHtml.bind(e); e.pageNumberHtml = k => number(k + offset); }, p.offset);
  await p.app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, p.pdf);
  await menu(p.app, 'pdf'); await p.page.waitForSelector('.notice.good', { timeout: 100000 });
  if (p.errors.length) throw new Error(p.errors.join('\n'));
  await p.app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}));

const font = n => `data:font/ttf;base64,${readFileSync(join(root, `src/renderer/assets/fonts/${n}.ttf`)).toString('base64')}`;
const row = s => `<a data-n="${s.n}"><b>${s.n}</b><span>سورۃ ${s.ar}</span><i></i><b>${where[s.n]}</b></a>`;
const html = `<!doctype html><html lang="pa" dir="rtl"><meta charset="utf-8"><style>
@font-face{font-family:N;src:url(${font('NotoNastaliqUrdu')});font-weight:400 700}@font-face{font-family:K;src:url(${font('NotoNaskhArabic')});font-weight:400 700}
@page{size:595.2755pt 841.8895pt;margin:0}*{box-sizing:border-box;margin:0}body{font-family:N;color:#111}section{width:595.2755pt;height:841.8895pt;padding:42pt;break-after:page;overflow:hidden}section:last-child{break-after:auto}
.cover{text-align:center;display:flex;flex-direction:column;border:0}.cover>div{flex:1;border:2.5pt double #8a1c1c;border-width:5pt;padding:60pt 40pt 34pt;display:flex;flex-direction:column;align-items:center}
h1{font-size:44pt;line-height:2.1;color:#8a1c1c}h2{font-size:23pt;line-height:2.3;font-weight:600}.from{font-size:17pt;line-height:2.3;color:#123a8c}.gap{flex:1}
.note{font-size:12.5pt;line-height:2.25;border-top:.8pt solid #8a1c1c;padding-top:10pt}
h3{font-size:20pt;line-height:2;color:#8a1c1c;text-align:center;height:46pt}.list{columns:2;column-gap:30pt;column-fill:auto;height:711pt}
a{display:flex;align-items:center;height:24.5pt;font-size:12.5pt;line-height:24.5pt;break-inside:avoid;color:#111}b{font:600 10.5pt/24.5pt K}a b:first-child{width:27pt;color:#8a1c1c}i{flex:1;border-bottom:1pt dotted #999;margin:7pt 7pt 0}
</style>
<section class="cover"><div><h1>پنجابی شاعری</h1><h2>قرآن پاک دے مفہوم توں متاثر</h2><p class="from">سورۃ الفاتحہ توں سورۃ الناس تیکر</p><p class="gap"></p>
<div class="note"><p><b style="font:inherit;font-weight:700">ایہہ نہ قرآن اے، نہ ترجمہ، نہ تفسیر۔</b></p><p>سورۃ آل عمران شاعر دا اپنا کلام اے۔ باقی 113 سورتاں دے شعر پہلے مسودے نیں، جہڑے مصنوعی ذہانت دی مدد نال لکھے گئے۔ اجے کسے عالم نے اوہناں دی جانچ نہیں کیتی، ایس لئی جانچ توں پہلوں ایہہ کتاب نہ چھاپی جائے۔</p></div></div></section>
${[surahs.slice(0, 58), surahs.slice(58)].map((l, i) => `<section><h3>${i ? 'فہرست (جاری)' : 'فہرست'}</h3><div class="list">${l.map(row).join('')}</div></section>`).join('')}</html>`;
const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 794, height: 1123 } });
await page.emulateMedia({ media: 'print' }); await page.setContent(html); await page.evaluate(() => document.fonts.ready);
const links = await page.evaluate(() => [...document.querySelectorAll('section')].flatMap((s, k) => { const o = s.getBoundingClientRect(); return [...s.querySelectorAll('a')].map(a => { const r = a.getBoundingClientRect(), f = 72 / 96; return { n: +a.dataset.n, page: k, box: [(r.left - o.left) * f, (r.top - o.top) * f, (r.right - o.left) * f, (r.bottom - o.top) * f] }; }); }));
await page.pdf({ path: join(dir, 'front.pdf'), preferCSSPageSize: true, printBackground: true }); await browser.close();

writeFileSync(join(dir, 'book.json'), JSON.stringify({ files: [join(dir, 'front.pdf'), ...parts.map(p => p.pdf)], front: FRONT, pages: at, links, marks: surahs.map(s => ({ title: `${s.n}. ${s.ar} (${s.name})`, page: where[s.n] })), where, out }));
execFileSync('python3', [join(root, 'scripts/merge-book.py'), join(dir, 'book.json')], { stdio: 'inherit' });
