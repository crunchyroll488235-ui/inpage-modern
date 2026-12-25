/** Prints the open questions of the drafts for a scholar, as an A4 PDF.  Usage: node scripts/make-scholar-list.mjs out.pdf   (needs Playwright's Chromium) */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..'), read = p => readFileSync(join(root, p), 'utf8');
const { chromium } = createRequire(import.meta.url)('playwright');
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const quran = JSON.parse(read('assets/quran/quran.json')), surahs = quran.surahs ?? quran;
const span = r => { const [a, b = a] = r.split('-').map(Number); return [a, b]; };

const couplets = {}, notes = new Map();
for (const f of readdirSync(join(root, 'content/poetry')).filter(f => /^batch-\d+\.txt$/.test(f))) {
  let s = 0, last = '';
  for (const l of read(`content/poetry/${f}`).split('\n')) {
    let m;
    if ((m = /^surah (\d+)$/.exec(l))) s = +m[1];
    else if ((m = /^(\d+(?:-\d+)?) \| (.*) \| (.*)$/.exec(l))) (couplets[s] ??= []).push({ ref: (last = m[1]), a: m[2], b: m[3] });
    else if ((m = /^\s+\?\s*(.*)$/.exec(l))) notes.set(`${s}:${last}`, m[1]);
  }
}
const items = read('content/review/scholar-questions.txt').split('\n').filter(l => l && !l.startsWith('#')).map(l => {
  const [key, group, ranges, ayah, ur] = l.split(' | '); const s = +key.split(':')[0];
  if (!notes.has(key)) throw new Error(`No note at ${key}`);
  const spans = ranges.split(',').map(span), verse = couplets[s].filter(c => { const [a, b] = span(c.ref); return spans.some(([x, y]) => a <= y && b >= x); });
  return { key, s, group: +group, ranges, ayah: +ayah, ur, en: notes.get(key), verse };
});
const missing = [...notes.keys()].filter(k => !items.some(i => i.key === k));
if (missing.length) throw new Error(`No Urdu question for ${missing}`);

const GROUPS = { 1: ['احکام، سزائیں اور جنگ', 'یہ شعر عالم کی منظوری اور نوٹ کے بغیر نہ چھاپے جائیں۔'], 2: ['اللہ تعالیٰ اور انبیا کرام کے بارے میں الفاظ', 'یہاں ادب اور عقیدے کے لحاظ سے الفاظ کی جانچ درکار ہے۔'], 3: ['جہاں ایک سے زیادہ معنی کیے گئے ہیں', 'شعر نے ایک معنی لیا ہے یا بات کھلی رکھی ہے۔ کیا یہ مناسب ہے؟'], 4: ['ایک لفظ کا انتخاب', 'چھوٹی باتیں، جن کی صرف تصدیق چاہیے۔'] };
const font = n => `data:font/ttf;base64,${readFileSync(join(root, `src/renderer/assets/fonts/${n}.ttf`)).toString('base64')}`;
let n = 0;
const card = i => { const su = surahs[i.s - 1];
  return `<section class="q ${i.verse.length > 3 ? 'long' : ''}"><h3><b>${++n}</b> سورۃ ${esc(su.ar)} <span dir="ltr">${i.s}:${i.ranges.replace(/,/g, ', ')}</span></h3>
<p class="ar">${esc(su.ar_text[i.ayah - 1])} <span dir="ltr">(${i.ayah})</span></p>
<div class="v">${i.verse.map(c => `<p><i dir="ltr">${c.ref}</i><span>${esc(c.a)}</span><span>${esc(c.b)}</span></p>`).join('')}</div>
<div class="ask"><p class="ur">${esc(i.ur)}</p><p class="en" dir="ltr">${esc(i.en)}</p>
<p class="tick"><u></u> ٹھیک ہے <u></u> نوٹ چاہیے <u></u> الفاظ بدلیں <u></u> یہ شعر نہ رکھیں</p><hr>${i.group < 3 ? '<hr>' : ''}</div></section>`; };
const of = g => items.filter(i => i.group === g);
const html = `<!doctype html><html lang="ur" dir="rtl"><meta charset="utf-8"><title>عالمِ دین کے لیے سوالات</title><style>
@font-face{font-family:N;src:url(${font('NotoNastaliqUrdu')});font-weight:400 700}@font-face{font-family:K;src:url(${font('NotoNaskhArabic')});font-weight:400 700}
@page{size:A4;margin:12mm 12mm 15mm}*{box-sizing:border-box;margin:0;padding:0}body{font:11pt/2.15 N,serif;color:#111}
h1{font-size:23pt;line-height:2.1;text-align:center}h2{font-size:16pt;line-height:2.2;color:#8a1c1c;border-bottom:1.5pt solid #8a1c1c;break-after:avoid}h2+p{margin:1mm 0 4mm;break-after:avoid;color:#444}
.group{break-before:page}.q{border:.6pt solid #999;border-radius:2mm;padding:1.5mm 3.5mm 2.5mm;margin-bottom:3.5mm;break-inside:avoid}.q.long{break-inside:auto}
h3{font-size:12pt;line-height:2.1;font-weight:700;break-after:avoid}h3 b{display:inline-block;min-width:8mm;text-align:center;background:#8a1c1c;color:#fff;font:700 11pt/6.5mm K,sans-serif;border-radius:1.2mm;margin-inline-end:2mm}h3 span,i{font-family:K,sans-serif}
.ar{font:13.5pt/1.95 K,serif;color:#123a8c;margin:.5mm 0 1.5mm}.ar span{font-size:10pt}
.v p{display:grid;grid-template-columns:13mm 1fr 1fr;gap:2mm;font-size:10.3pt;line-height:2;break-inside:avoid}.v i{font-style:normal;font-size:8.5pt;color:#666;align-self:center;text-align:end}
.ask{break-inside:avoid;margin-top:1.5mm;border-top:.6pt dotted #999;padding-top:1mm}.ur{font-weight:600}.en{font:8.5pt/1.45 K,sans-serif;color:#555;margin:.5mm 0 1mm;text-align:left}
.tick{line-height:2.1}u{display:inline-block;width:3.6mm;height:3.6mm;border:.8pt solid #222;margin-inline:4mm 1.5mm;vertical-align:middle;text-decoration:none}u:first-child{margin-inline-start:0}hr{border:0;border-bottom:.5pt solid #aaa;height:7.5mm}
.intro{margin:5mm 0}.intro li{margin-inline-start:6mm}.warn{border:1.2pt solid #8a1c1c;border-radius:2mm;padding:2mm 4mm;margin:4mm 0}table{width:100%;border-collapse:collapse;margin:3mm 0}td{border-bottom:.5pt solid #bbb;padding:0 2mm}td:last-child{font-family:K;text-align:center;width:28mm}.sign{display:grid;grid-template-columns:1fr 1fr;gap:10mm;margin-top:6mm}.sign p{border-bottom:.6pt solid #444;height:13mm}
</style><h1>پنجابی شاعری، قرآن پاک کے مفہوم سے متاثر<br>عالمِ دین کے لیے ${items.length} سوالات</h1>
<div class="intro"><p>یہ پنجابی (شاہ مکھی) شاعری قرآن پاک کے مفہوم سے متاثر ہو کر لکھی گئی ہے۔ یہ نہ قرآن ہے، نہ ترجمہ، نہ تفسیر۔ مفہوم کے لیے فتح محمد جالندھری کا اردو ترجمہ اور پکتھال کا انگریزی ترجمہ سامنے رکھا گیا۔ سورۃ آل عمران شاعر کا اپنا کلام ہے اور یہاں شامل نہیں۔</p>
<p class="warn">یہ شعر مصنوعی ذہانت (کمپیوٹر) کی مدد سے لکھے گئے پہلے مسودے ہیں۔ ابھی کسی عالم نے ان کی جانچ نہیں کی۔ یہاں صرف وہ مقامات ہیں جہاں لکھتے وقت سوال پیدا ہوا۔ باقی شعروں میں بھی غلطی ہو سکتی ہے۔</p>
<table>${[1, 2, 3, 4].map(g => `<tr><td>حصہ ${g}: ${GROUPS[g][0]}</td><td>${of(g).length}</td></tr>`).join('')}</table>
<p><b>جواب کیسے دیں</b></p><ol><li>ہر سوال میں پہلے آیت ہے (نیلا رنگ)، پھر وہ شعر جن کے بارے میں سوال ہے، پھر سوال۔</li><li>ایک یا زیادہ خانوں پر نشان لگائیں، اور لکیروں پر نوٹ یا نئے الفاظ لکھ دیں۔</li><li>اگر وقت کم ہو تو پہلے حصہ 1 اور حصہ 2 دیکھ لیں۔</li><li>آیت کا متن یہاں صرف سہولت کے لیے ہے۔ اصل کے لیے مصحف دیکھیں۔</li></ol></div>
<div class="sign"><p>نام:</p><p>تاریخ اور دستخط:</p></div>
${[1, 2, 3, 4].map(g => `<div class="group"><h2>حصہ ${g}: ${GROUPS[g][0]}</h2><p>${GROUPS[g][1]}</p>${of(g).map(card).join('\n')}</div>`).join('')}</html>`;
const browser = await chromium.launch(), page = await browser.newPage();
await page.setViewportSize({ width: Math.round(186 / 25.4 * 96), height: 1000 }); await page.emulateMedia({ media: 'print' }); await page.setContent(html); await page.evaluate(() => document.fonts.ready);
const wide = await page.evaluate(() => [...document.querySelectorAll('.v span')].filter(e => e.offsetHeight > parseFloat(getComputedStyle(e).lineHeight) * 1.5).length);
await page.pdf({ path: process.argv[2], preferCSSPageSize: true, printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="width:100%;text-align:center;font:8pt sans-serif;color:#555"><span class="pageNumber"></span> / <span class="totalPages"></span></div>' });
await browser.close();
console.log(`${items.length} questions (${[1, 2, 3, 4].map(g => of(g).length).join(', ')}), ${items.reduce((t, i) => t + i.verse.length, 0)} couplets shown, ${wide} lines wrap`);
