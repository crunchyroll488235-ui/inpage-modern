/**
 * Reads verse from an InPage document laid out like the poet's own: a heading per part, then each ayah (or part of an
 * ayah) in Arabic followed by its couplet. Ayah numbers come from the "(n)" marks and are checked against the Quran text.
 */
import type { DocModel } from '../engine/model';
import { contained, findSurah, skeleton } from './match';
import type { NewCouplet, NewSection, Quran } from './types';

export interface ImportResult { surah: number; sections: NewSection[]; couplets: NewCouplet[]; warnings: string[] }

const VOWEL = /[\u064b-\u0652]/g;
const isArabic = (t: string): boolean => t.startsWith('٭') || (t.match(VOWEL)?.length ?? 0) > t.length * 0.12;
const isRule = (t: string): boolean => /^[۔.\-_*٭ـ\s]+$/.test(t) && t.length > 8;

export function splitCouplet(line: string): [string, string] | null {
  const tidy = (s: string): string => s.replace(/\s+/g, ' ').replace(/ ?۔ ?/g, ' ۔ ').replace(/^ ?۔? ?| ?۔? ?$/g, '').trim();
  const wide = line.trim().split(/\s{5,}/).filter(x => x.trim());
  if (wide.length === 2) return [tidy(wide[0]), tidy(wide[1])];
  if (wide.length > 2) {
    // Extra gaps inside a half: divide where the halves come closest in length.
    let best = 1, gap = Infinity;
    for (let i = 1; i < wide.length; i++) { const d = Math.abs(wide.slice(0, i).join(' ').length - wide.slice(i).join(' ').length); if (d < gap) { gap = d; best = i; } }
    return [tidy(wide.slice(0, best).join(' ')), tidy(wide.slice(best).join(' '))];
  }
  const parts = line.split('۔').map(x => x.trim()).filter(Boolean);
  if (parts.length >= 4) return [tidy(parts.slice(0, 2).join(' ۔ ')), tidy(parts.slice(2).join(' ۔ '))];
  // Narrower gaps, as when only a few spaces separate the halves.
  const gaps = [...line.trim().matchAll(/\s{2,}/g)].sort((x, y) => y[0].length - x[0].length || Math.abs(x.index - line.length / 2) - Math.abs(y.index - line.length / 2));
  return gaps.length ? [tidy(line.trim().slice(0, gaps[0].index)), tidy(line.trim().slice(gaps[0].index))] : null;
}

export function importPoetry(model: DocModel, quran: Quran, fileName: string): ImportResult[] {
  const results: ImportResult[] = [];
  let now: ImportResult | null = null, open = 1, quote: string[] = [], started = false;
  const source = `Imported from ${fileName}. The document does not name the source of its interpretation.`;
  const lines = model.paragraphs.map(p => p.runs.map(r => r.text).join(''));

  for (const raw of lines) {
    const t = raw.trim();
    if (!t || isRule(t)) continue;
    const heading = /سورۃ\s+(.+?)\s+آیات?\b/.exec(t) ?? /سورۃ\s+(.+?)\s+آیات/.exec(t);
    if (heading) {
      const n = findSurah(heading[1], quran), part = /پارٹ\s+(\d+)/.exec(t)?.[1];
      if (n === null) { now?.warnings.push(`A heading names a surah that was not recognised: ${heading[1].trim()}`); continue; }
      if (!now || now.surah !== n) {
        now = results.find(r => r.surah === n) ?? null;
        if (!now) { now = { surah: n, sections: [], couplets: [], warnings: [] }; results.push(now); open = 1; }
      }
      const first = Math.min(open, quran.surahs[n - 1].ayahs), typed = t.match(/\d+/g)?.slice(part ? 1 : 0).map(Number).sort((a, b) => a - b) ?? [];
      now.sections.push({ surah: n, first, last: first, theme: '', label: part ? `Part ${part}` : '' });
      if (typed.length === 2) now.sections[now.sections.length - 1].theme = `\u0000${typed[0]}-${typed[1]}`;
      quote = [];
      continue;
    }
    if (!now) continue;
    if (isArabic(t)) { quote.push(t); continue; }
    const halves = splitCouplet(raw);
    if (!halves) { now.warnings.push(`A line could not be divided into two halves: ${t.slice(0, 40)}`); continue; }
    const s = quran.surahs[now.surah - 1], arabic = quote.join(' ').replace(/٭/g, ' ');
    let from = open, to = open;
    if (!arabic && now.couplets.length) { from = now.couplets[now.couplets.length - 1].from; to = now.couplets[now.couplets.length - 1].to; }
    else if (!started && !/\(\d+\)/.test(arabic) && contained(skeleton(arabic), skeleton('بسم الله الرحمن الرحيم')) > 0.9 && now.surah !== 1) { from = 0; to = 0; }
    else {
      const pieces = arabic.split(/\((\d+)\)/);
      let current = open;
      if (!pieces[0].trim() && pieces.length > 1) from = Number(pieces[1]);
      for (let i = 1; i < pieces.length; i += 2) {
        const n = Number(pieces[i]);
        if (n >= 1 && n <= s.ayahs) current = n + 1; else now.warnings.push(`Ayah number ${n} does not exist in this surah.`);
        to = n;
      }
      const rest = pieces[pieces.length - 1].trim();
      if (pieces.length === 1 || (rest && skeleton(rest))) to = Math.min(current, s.ayahs);
      to = Math.max(from, Math.min(to, s.ayahs));
      from = Math.min(from, to);
      const text = s.ar_text.slice(from - 1, to).join(' ');
      if (contained(skeleton(arabic.replace(/\(\d+\)/g, '')), skeleton(text)) < 0.85) now.warnings.push(`The Arabic beside ${now.surah}:${from}${to > from ? `-${to}` : ''} differs from the verified text. Please look at it.`);
      open = Math.min(current, s.ayahs);
      started = true;
    }
    now.couplets.push({ surah: now.surah, from, to, a: halves[0], b: halves[1], source, origin: 'imported' });
    const section = now.sections[now.sections.length - 1];
    if (section) section.last = Math.max(section.last, to);
    quote = [];
  }

  for (const r of results) {
    const s = quran.surahs[r.surah - 1];
    r.sections.forEach((x, i) => {
      // A part that begins mid-ayah shares that ayah; list it with the part where the ayah starts.
      if (i > 0) x.first = Math.max(x.first, r.sections[i - 1].last + 1);
      const typed = /^\u0000(\d+)-(\d+)$/.exec(x.theme);
      x.theme = '';
      if (typed && (Number(typed[1]) !== x.first || Number(typed[2]) !== x.last)) r.warnings.push(`${x.label || 'A part'} is headed ${typed[1]}–${typed[2]} in the document but contains ayahs ${x.first}–${x.last}.`);
    });
    const have = new Set(r.couplets.flatMap(c => Array.from({ length: c.to - c.from + 1 }, (_, k) => c.from + k)));
    const missing = Array.from({ length: s.ayahs }, (_, k) => k + 1).filter(v => !have.has(v));
    if (missing.length) r.warnings.push(`No verse found for ayah ${missing.slice(0, 12).join(', ')}${missing.length > 12 ? ` and ${missing.length - 12} more` : ''}.`);
  }
  return results.filter(r => r.couplets.length);
}
