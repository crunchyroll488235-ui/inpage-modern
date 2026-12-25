/** Reads the drafts in content/poetry. The format is plain text so that verse can be read and corrected without tools. */
import type { Batch, NewCouplet, Quran } from './types';

export function parseBatch(text: string, quran: Quran): Batch {
  const out: Batch = { batch: 0, revision: 0, sections: [], couplets: [] };
  const fail = (line: number, why: string): never => { throw new Error(`Line ${line + 1}: ${why}`); };
  let surah = 0, source = '';
  const seen = new Map<string, number>();
  let last: NewCouplet | null = null;
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^batch (\d+)$/))) out.batch = Number(m[1]);
    else if ((m = line.match(/^revision (\d+)$/))) out.revision = Number(m[1]);
    else if ((m = line.match(/^source (.+)$/))) source = m[1];
    else if ((m = line.match(/^surah (\d+)$/))) { surah = Number(m[1]); if (!quran.surahs[surah - 1]) fail(i, 'no such surah'); }
    else if ((m = line.match(/^section (\d+)-(\d+) (.+)$/))) {
      const first = Number(m[1]), end = Number(m[2]);
      if (first < 1 || end < first || end > quran.surahs[surah - 1].ayahs) fail(i, 'the section is outside the surah');
      out.sections.push({ surah, first, last: end, theme: m[3], label: '' });
    } else if (line.startsWith('?')) { if (!last) fail(i, 'a question must follow a couplet'); last!.note = line.slice(1).trim(); }
    else if ((m = line.match(/^(\d+)(?:-(\d+))? \| ([^|]+) \| ([^|]+)$/))) {
      const from = Number(m[1]), to = Number(m[2] ?? m[1]);
      if (!surah || from < 1 || to < from || to > quran.surahs[surah - 1].ayahs) fail(i, 'the ayah reference does not exist');
      const ref = `${surah}:${from}-${to}`, nth = (seen.get(ref) ?? 0) + 1;
      seen.set(ref, nth);
      const c = { surah, from, to, a: m[3].trim(), b: m[4].trim(), source, origin: 'draft' as const, key: `${ref}#${nth}` };
      out.couplets.push(c);
      last = c;
    } else fail(i, `not understood: ${line.slice(0, 40)}`);
  });
  return out;
}
