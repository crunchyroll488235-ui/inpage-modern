import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { InpDocument } from '../../src/engine';
import { parseBatch } from '../../src/poetry/batch';
import { encodable, surahDocument } from '../../src/poetry/exporter';
import { importPoetry, splitCouplet } from '../../src/poetry/importer';
import { skeleton } from '../../src/poetry/match';
import { PoetryStore } from '../../src/poetry/store';
import type { Quran } from '../../src/poetry/types';

const file = (p: string): string => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const quran = JSON.parse(readFileSync(file('assets/quran/quran.json'), 'utf8')) as Quran;
const batch = parseBatch(readFileSync(file('content/poetry/batch-01.txt'), 'utf8'), quran);
const batches = readdirSync(file('content/poetry')).filter(f => f.endsWith('.txt')).sort().map(f => parseBatch(readFileSync(file(`content/poetry/${f}`), 'utf8'), quran));
const drafted = { sections: batches.flatMap(b => b.sections), couplets: batches.flatMap(b => b.couplets) };
const blank = new InpDocument(new Uint8Array(readFileSync(file('assets/blank.inp'))));
const SAMPLE = file('tests/fixtures/private/surah-3.inp');

describe('Quran reference data', () => {
  it('has 114 surahs, 6,236 ayahs, 30 juz and every translation', () => {
    expect(quran.surahs.map(s => s.n)).toEqual(Array.from({ length: 114 }, (_, i) => i + 1));
    expect(quran.surahs.reduce((n, s) => n + s.ayahs, 0)).toBe(6236);
    expect(quran.juz).toHaveLength(30);
    for (const s of quran.surahs) {
      expect([s.ar_text.length, s.ur.length, s.en.length], s.name).toEqual([s.ayahs, s.ayahs, s.ayahs]);
      expect(s.ar_text.every(t => skeleton(t).length > 0 || /[\u0621-\u064a]/.test(t)), s.name).toBe(true);
    }
    expect([1, 2, 3, 9, 114].map(n => quran.surahs[n - 1].ayahs)).toEqual([7, 286, 200, 129, 6]);
  });
  it('keeps the Basmala out of the first ayah, except in Al-Fatihah where it is the first ayah', () => {
    const b = skeleton('بسم الله الرحمن الرحيم');
    expect(quran.surahs.filter(s => skeleton(s.ar_text[0]).startsWith(b)).map(s => s.n)).toEqual([1]);
  });
});

describe('drafted verse', () => {
  const surahs = [...new Set(drafted.couplets.map(c => c.surah))];
  it('covers every ayah of each surah it contains, in order, and no surah twice', () => {
    expect(batches.map(b => b.batch)).toEqual(batches.map((_, i) => i + 1));
    expect(batches.flatMap(b => [...new Set(b.couplets.map(c => c.surah))]).length).toBe(surahs.length);
    expect(surahs).not.toContain(3); // the poet's own work
    for (const n of surahs) {
      const list = drafted.couplets.filter(c => c.surah === n), s = quran.surahs[n - 1];
      const covered = new Set(list.flatMap(c => Array.from({ length: c.to - c.from + 1 }, (_, k) => c.from + k)));
      expect(covered.size, s.name).toBe(s.ayahs);
      list.forEach((c, i) => i && expect(c.from).toBeGreaterThanOrEqual(list[i - 1].from));
      const parts = drafted.sections.filter(x => x.surah === n);
      expect(parts[0].first).toBe(1); expect(parts.at(-1)!.last).toBe(s.ayahs);
      parts.forEach((x, i) => { expect(x.theme.length).toBeGreaterThan(5); if (i) expect(x.first).toBe(parts[i - 1].last + 1); });
    }
  });
  it('keeps the form: two halves, one pause in each, a rhyme between them, and a source', () => {
    const bad: string[] = [];
    // Rhyme is judged by sound: ڑ with ر, a closing ہ with ا, aspirated letters with plain ones.
    const sound = (word: string): string => word.replace(/یٰ$/, 'ا').replace(/آ/g, 'ا').replace(/[^\u0621-\u06d3]/g, '').replace(/ہ$/, 'ا').replace(/ڑ/g, 'ر').replace(/[ھء]/g, '').slice(-1);
    const words = (t: string): string[] => t.split(/[ ۔]+/).filter(Boolean);
    const homographs = ['105:5-5#1']; // تُوڑی "chaff" and توڑی "broke"
    for (const c of drafted.couplets) {
      if ([c.a, c.b].some(h => (h.match(/۔/g) ?? []).length !== 1)) bad.push(`pause ${c.key}`);
      const x = words(c.a), y = words(c.b);
      // A repeated closing word (radif) is good form when the words before it rhyme (qafia).
      const back = x.at(-1) === y.at(-1) && !homographs.includes(c.key) ? -2 : -1;
      if (sound(x.at(back)!) !== sound(y.at(back)!)) bad.push(`rhyme ${c.key}: ${c.a} / ${c.b}`);
      if (!c.source) bad.push(`source ${c.key}`);
      const n = x.length + y.length;
      if (n < 12 || n > 26) bad.push(`length ${c.key} ${n}`);
    }
    expect(bad).toEqual([]);
  });
  it('does not repeat a line', () => {
    const halves = drafted.couplets.flatMap(c => [c.a, c.b]);
    expect(halves.filter((h, i) => halves.indexOf(h) !== i)).toEqual([]);
  });
  it('uses only characters InPage can store', () => expect(encodable(drafted.couplets.map(c => c.a + c.b).join('') + drafted.sections.map(s => s.theme).join(''))).toEqual([]));
});

describe('poetry store', () => {
  const open = (): PoetryStore => new PoetryStore(':memory:', quran, 0);
  it('starts with all 114 surahs divided into sections that cover every ayah', () => {
    const s = open(); let sections = 0;
    for (const q of quran.surahs) {
      const x = s.surah(q.n).sections; sections += x.length;
      expect(x[0].first).toBe(1); expect(x.at(-1)!.last).toBe(q.ayahs);
      x.forEach((y, i) => i && expect(y.first).toBe(x[i - 1].last + 1));
    }
    expect(sections).toBe(556);
    expect(s.progress().every(p => p.covered === 0 && p.reviewed === 0)).toBe(true);
  });
  it('adds a batch once, then respects what people changed, approved or deleted', () => {
    const s = open();
    expect(s.applyBatch(batch).added).toBe(121);
    expect(s.applyBatch(batch)).toEqual({ added: 0, updated: 0 });
    const [first, second, third] = s.surah(112).couplets;
    s.edit(first.id, { a: 'میرا مصرع ۔ اپنا' }); s.remove(third.id);
    const newer = { ...batch, revision: 2, couplets: batch.couplets.map(c => ({ ...c, a: `${c.a} نواں` })) };
    expect(s.applyBatch(newer)).toEqual({ added: 0, updated: 119 });
    const after = s.surah(112).couplets;
    expect(after).toHaveLength(3);
    expect(after[0].a).toBe('میرا مصرع ۔ اپنا');
    expect(after.find(c => c.id === second.id)!.a).toMatch(/نواں$/);
  });
  it('gives an existing collection the next batch without touching earlier work', () => {
    const s = open(); s.applyBatch(batches[0]);
    const c = s.surah(114).couplets[0];
    s.edit(c.id, { a: 'میرا مصرع ۔ اپنا' }); s.setStatus([c.id], 'reviewed', 'Reader');
    const added = batches.slice(1).map(b => s.applyBatch(b).added);
    expect(added).toEqual(batches.slice(1).map(b => b.couplets.length));
    expect(s.surah(114).couplets[0]).toMatchObject({ a: 'میرا مصرع ۔ اپنا', status: 'reviewed', reviewer: 'Reader' });
    expect(s.progress().reduce((n, p) => n + p.covered, 0)).toBe([...new Set(drafted.couplets.map(x => x.surah))].reduce((n, k) => n + quran.surahs[k - 1].ayahs, 0));
  });
  it('keeps every earlier wording and takes approval back when words change', () => {
    const s = open(); s.applyBatch(batch);
    const c = s.surah(1).couplets[1];
    expect(() => s.setStatus([c.id], 'reviewed', ' ')).toThrow(/name/);
    s.setStatus([c.id], 'reviewed', 'Reader');
    expect(s.surah(1).couplets[1]).toMatchObject({ status: 'reviewed', reviewer: 'Reader' });
    expect(s.edit(c.id, { note: 'x' }).status).toBe('reviewed');
    expect(s.edit(c.id, { b: 'نواں ۔ مصرع' })).toMatchObject({ status: 'draft', reviewer: '' });
    s.edit(c.id, { b: 'تیجا ۔ مصرع' });
    expect(s.versions(c.id).map(v => v.b)).toEqual(['نواں ۔ مصرع', c.b]);
  });
  it('counts a surah as reviewed only when every couplet is', () => {
    const s = open(); s.applyBatch(batch);
    const list = s.surah(98).couplets, at = () => s.progress()[97];
    expect(at()).toMatchObject({ covered: 8, reviewed: 0, couplets: list.length });
    s.setStatus(list.slice(0, -1).map(c => c.id), 'reviewed', 'Reader');
    expect(at().reviewed).toBe(7);
    s.setStatus([list.at(-1)!.id], 'reviewed', 'Reader');
    expect(at().reviewed).toBe(8);
  });
  it('refuses ayahs that do not exist', () => {
    const s = open(); s.applyBatch(batch);
    expect(() => s.edit(s.surah(112).couplets[0].id, { to: 5 })).toThrow(/does not exist/);
    expect(() => s.add(112, 9)).toThrow(/does not exist/);
  });
});

describe('writing documents', () => {
  it('exports a surah to .inp in the poet’s layout and reads it back', () => {
    const s = new PoetryStore(':memory:', quran, 0); s.applyBatch(batch);
    for (const n of [1, 96, 114]) {
      const content = s.surah(n), report = blank.save(surahDocument(n, content, quran, blank.model)), again = new InpDocument(report.bytes);
      expect(report.lost, `lost in ${n}`).toEqual([]);
      const text = again.model.paragraphs.map(p => p.runs.map(r => r.text).join(''));
      for (const c of content.couplets) expect(text.some(t => t.includes(c.a) && t.includes(c.b)), c.a).toBe(true);
    }
  });
  it('gives a long ayah as many lines as it needs', () => {
    const s = new PoetryStore(':memory:', quran, 0);
    for (const b of batches) s.applyBatch(b);
    const again = new InpDocument(blank.save(surahDocument(48, s.surah(48), quran, blank.model)).bytes) as unknown as { body: { lines: unknown[]; model: { runs: { text: string }[] } }[] };
    const lines = again.body.map(b => [b.model.runs.map(r => r.text).join('').length, b.lines.length]);
    expect(Math.max(...lines.map(([, n]) => n))).toBeGreaterThan(3);
    for (const [length, n] of lines) expect(length / n, `${length} characters on ${n} lines`).toBeLessThan(190);
  });
  it('every ayah of the Quran can be written in InPage’s characters without loss', () => {
    const all = quran.surahs.flatMap(s => s.ar_text).join(' ').replace(/[\u06d6-\u06ed]/g, '');
    expect(encodable(all)).toEqual([]);
  });
  it('divides lines into halves', () => {
    expect(splitCouplet('  الف ۔ ب          ج ۔ د ')).toEqual(['الف ۔ ب', 'ج ۔ د']);
    expect(splitCouplet('الف ۔ ب ۔ ج ۔ د')).toEqual(['الف ۔ ب', 'ج ۔ د']);
  });
});

describe.skipIf(!existsSync(SAMPLE))('importing the poet’s own document', () => {
  const model = existsSync(SAMPLE) ? new InpDocument(new Uint8Array(readFileSync(SAMPLE))).model : null;
  it('links every couplet to its ayah and reports the slips in the headings', () => {
    const [r, ...more] = importPoetry(model!, quran, 'surah-3.inp');
    expect(more).toEqual([]);
    console.log(r.surah, r.couplets.length, 'couplets', r.sections.length, 'parts\n' + r.warnings.join('\n'));
    expect(r.surah).toBe(3);
    expect(r.sections).toHaveLength(29);
    expect(new Set(r.couplets.flatMap(c => Array.from({ length: c.to - c.from + 1 }, (_, k) => c.from + k)).filter(Boolean)).size).toBe(200);
    expect(r.warnings.filter(w => /headed/.test(w)).length).toBe(2);
    const s = new PoetryStore(':memory:', quran, 0);
    s.importSurah(3, r.sections, r.couplets, false);
    expect(s.progress()[2].covered).toBe(200);
    expect(() => s.importSurah(3, r.sections, r.couplets, false)).toThrow(/already/);
  });
});
