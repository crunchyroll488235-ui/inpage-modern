/** Puts a batch of drafted verse into one .inp document for reading and printing. Usage: make-reading-copy <batch.txt> <out.inp> */
import { readFileSync, writeFileSync } from 'node:fs';
import { InpDocument } from '../src/engine';
import { parseBatch } from '../src/poetry/batch';
import { surahDocument } from '../src/poetry/exporter';
import { PoetryStore } from '../src/poetry/store';
import type { Quran } from '../src/poetry/types';
const [src, out] = process.argv.slice(2);
const quran = JSON.parse(readFileSync('assets/quran/quran.json', 'utf8')) as Quran, batch = parseBatch(readFileSync(src, 'utf8'), quran);
const store = new PoetryStore(':memory:', quran), blank = new InpDocument(new Uint8Array(readFileSync('assets/blank.inp')));
store.applyBatch(batch);
const paragraphs = [...new Set(batch.couplets.map(c => c.surah))].flatMap((n, i) => surahDocument(n, store.surah(n), quran, blank.model).paragraphs.map((p, k) => (k === 0 && i > 0 ? { ...p, before: 24 } : p)));
const r = blank.save({ ...blank.model, paragraphs });
if (r.lost.length) throw new Error(`Lost: ${r.lost.join(' ')}`);
writeFileSync(out, r.bytes);
console.log(paragraphs.length, 'paragraphs', r.pagesAfter, 'pages');
