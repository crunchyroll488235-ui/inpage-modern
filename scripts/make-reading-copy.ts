/** Puts drafted verse into one .inp document for reading and printing, in surah order. Usage: make-reading-copy <batch.txt>... <out.inp> */
import { readFileSync, writeFileSync } from 'node:fs';
import { InpDocument } from '../src/engine';
import { parseBatch } from '../src/poetry/batch';
import { surahDocument } from '../src/poetry/exporter';
import { PoetryStore } from '../src/poetry/store';
import type { Quran } from '../src/poetry/types';
const files = process.argv.slice(2), out = files.pop()!;
const quran = JSON.parse(readFileSync('assets/quran/quran.json', 'utf8')) as Quran, batches = files.map(f => parseBatch(readFileSync(f, 'utf8'), quran));
const store = new PoetryStore(':memory:', quran), blank = new InpDocument(new Uint8Array(readFileSync('assets/blank.inp')));
for (const b of batches) store.applyBatch(b);
const paragraphs = [...new Set(batches.flatMap(b => b.couplets.map(c => c.surah)))].sort((a, b) => a - b).flatMap((n, i) => surahDocument(n, store.surah(n), quran, blank.model).paragraphs.map((p, k) => (k === 0 && i > 0 ? { ...p, before: 24 } : p)));
const r = blank.save({ ...blank.model, paragraphs });
if (r.lost.length) throw new Error(`Lost: ${r.lost.join(' ')}`);
writeFileSync(out, r.bytes);
console.log(paragraphs.length, 'paragraphs', r.pagesAfter, 'pages');
