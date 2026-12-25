/** Lays verse out as a document in the poet's own arrangement: red heading, ayah in blue, couplet in two columns. */
import { encodeChar } from '../engine/codec';
import type { DocModel, ParaModel } from '../engine/model';
import { urduName, type Couplet, type Quran, type Section, type SurahContent } from './types';

const STOPS = /[\u06d6-\u06ed]/g; // recitation signs, which InPage cannot store
const GAP = ' '.repeat(9);
export const statusLine = (list: readonly Couplet[]): string => {
  const n = list.filter(c => c.status !== 'reviewed').length;
  return n ? `${n} شعراں دی نظر ثانی باقی اے` : 'نظر ثانی مکمل';
};

export function surahDocument(n: number, content: SurahContent, quran: Quran, blank: DocModel): DocModel {
  const s = quran.surahs[n - 1], like = blank.paragraphs[0], out: ParaModel[] = [];
  const arabicFont = Math.max(0, blank.fonts.indexOf('Trad Arabic')), color = (name: string): number => Math.max(0, blank.colors.findIndex(c => c.name === name));
  const para = (text: string, p: Partial<ParaModel>, r: Partial<ParaModel['end']>): void => {
    const end = { ...like.end, src: null, ...r };
    out.push({ ...like, src: null, fit: null, pageBreak: false, align: 1, right: 0, left: 0, first: 0, lineHeight: 0, before: 0, after: 0, ...p, end, runs: text ? [{ ...end, text }] : [] });
  };
  const arabic = (text: string, p: Partial<ParaModel> = {}): void => para(text.replace(STOPS, '').replace(/\s+/g, ' ').trim(), { right: 30, left: 30, ...p }, { size: 18, urdu: arabicFont, color: color('Blue') });
  const verse = (c: Couplet): void => para(`${c.a}${GAP}${c.b}`, { align: 4, right: 30, left: 30 }, { size: 15 });
  const live = content.couplets.filter(c => c.a.trim() && c.b.trim());

  para(`سورۃ ${urduName(s)}`, { align: 2 }, { size: 24, color: color('Red') });
  if (n !== 1 && n !== 9) arabic('بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ', { align: 2 });
  live.filter(c => c.from === 0).forEach(verse);
  const sections: Section[] = content.sections.length ? content.sections : [{ id: 0, surah: n, first: 1, last: s.ayahs, theme: '', label: '' }];
  for (const x of sections) {
    const list = live.filter(c => c.from >= x.first && c.from <= x.last);
    if (!list.length) continue;
    para(`آیات ${x.first}--${x.last}${x.theme ? `   ${x.theme}` : ''}`, { align: 2, before: 6 }, { size: 18, color: color('Red') });
    let shown = x.first - 1;
    for (const c of list) {
      if (c.to > shown) {
        const from = Math.max(shown + 1, c.from);
        arabic(`٭ ${Array.from({ length: c.to - from + 1 }, (_, i) => `${s.ar_text[from - 1 + i]} (${from + i})`).join(' ')}`);
        shown = c.to;
      }
      verse(c);
    }
  }
  para(statusLine(live), { align: 2, before: 10 }, { size: 12, color: color('Gray') });
  para('ایہہ پنجابی شاعری قرآن پاک دے مفہوم توں متاثر اے، ترجمہ یاں تفسیر ناہیں', { align: 2 }, { size: 12, color: color('Gray') });
  return { ...blank, paragraphs: out };
}

export function surahText(n: number, content: SurahContent, quran: Quran): string {
  const s = quran.surahs[n - 1], out = [`سورۃ ${urduName(s)}`, ''];
  for (const x of content.sections) {
    const list = content.couplets.filter(c => c.from >= x.first && c.from <= x.last && c.a && c.b);
    if (!list.length) continue;
    out.push(`آیات ${x.first}-${x.last}${x.theme ? `  ${x.theme}` : ''}`, '');
    for (const c of list) out.push(`(${c.from}${c.to > c.from ? `-${c.to}` : ''})`, c.a, c.b, '');
  }
  out.push(statusLine(content.couplets), 'ایہہ پنجابی شاعری قرآن پاک دے مفہوم توں متاثر اے، ترجمہ یاں تفسیر ناہیں');
  return out.join('\r\n');
}
export const encodable = (text: string): string[] => [...new Set([...text].filter(c => encodeChar(c, false) === null && !/[\u200c\u200d]/.test(c)))];
