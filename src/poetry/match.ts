/** Comparing Arabic typed in different spellings: InPage's Urdu letters, everyday spelling and the verified text. */
import type { Quran } from './types';

const MARKS = /[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640\u200c-\u200f]/g;
/** Consonants only, one form per letter. Vowel letters are dropped because spellings differ in them. */
export function skeleton(text: string): string {
  return text.normalize('NFD').replace(MARKS, '').replace(/[ٱ]/g, 'ا').replace(/[ہھةۃ]/g, 'ه').replace(/ک/g, 'ك').replace(/[^\u0621-\u064a]/g, '').replace(/[اويىءئؤأإآ]/g, '').replace(/ل+/g, 'ل');
}
const letters = (t: string): string => t.normalize('NFD').replace(MARKS, '').replace(/[\u0653-\u0655]/g, '').replace(/[ہھةۃ]/g, 'ه').replace(/[ک]/g, 'ك').replace(/[یى]/g, 'ي').replace(/[^\u0621-\u064a]/g, '');

export function findSurah(name: string, quran: Quran): number | null {
  const want = letters(name).replace(/^ال/, '');
  if (want.length < 1) return null;
  return quran.surahs.find(s => letters(s.ar).replace(/^ال/, '') === want)?.n ?? null;
}

/** How much of `part` appears, in order, within `whole` (0 to 1). */
export function contained(part: string, whole: string): number {
  if (!part.length) return 1;
  const n = part.length, m = whole.length, row = new Uint16Array(m + 1);
  for (let i = 1; i <= n; i++) {
    let diagonal = 0;
    for (let j = 1; j <= m; j++) { const up = row[j]; row[j] = part[i - 1] === whole[j - 1] ? diagonal + 1 : Math.max(row[j], row[j - 1]); diagonal = up; }
  }
  return row[m] / n;
}
