/** Puts drafted verse into one .inp document for reading and printing, in surah order. Usage: make-reading-copy [--surahs=4-114] <batch.txt>... <out.inp> */
import { readFileSync, writeFileSync } from 'node:fs';
import { InpDocument } from '../src/engine';
import { parseBatch } from '../src/poetry/batch';
import { surahDocument } from '../src/poetry/exporter';
import { PoetryStore } from '../src/poetry/store';
import type { Quran } from '../src/poetry/types';
const args = process.argv.slice(2), files = args.filter(a => !a.startsWith('--')), out = files.pop()!;
const [from, to] = (args.find(a => a.startsWith('--surahs='))?.slice(9) ?? '1-114').split('-').map(Number);
const quran = JSON.parse(readFileSync('assets/quran/quran.json', 'utf8')) as Quran, batches = files.map(f => parseBatch(readFileSync(f, 'utf8'), quran));
const store = new PoetryStore(':memory:', quran), blank = new InpDocument(new Uint8Array(readFileSync('assets/blank.inp')));
for (const b of batches) store.applyBatch(b);
const paragraphs = [...new Set(batches.flatMap(b => b.couplets.map(c => c.surah)))].filter(n => n >= from && n <= to).sort((a, b) => a - b).flatMap((n, i) => surahDocument(n, store.surah(n), quran, blank.model).paragraphs.map((p, k) => (k === 0 && i > 0 ? { ...p, before: 24 } : p)));
const r = blank.save({ ...blank.model, paragraphs });
if (r.lost.length) throw new Error(`Lost: ${r.lost.join(' ')}`);
writeFileSync(out, r.bytes);
console.log(paragraphs.length, 'paragraphs', r.pagesAfter, 'pages');
