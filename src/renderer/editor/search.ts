import type { Node as PMNode } from 'prosemirror-model';
export interface Match { from: number; to: number }
const SAME: Record<string, string> = { 'ي': 'ی', 'ى': 'ی', 'ك': 'ک', 'ه': 'ہ', 'ة': 'ۃ' };
const MARK = /[\u0610-\u061a\u064b-\u065f\u0670\u0640]/;

function fold(text: string, ignoreMarks: boolean): { text: string; at: number[] } {
  let out = '';
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\u200c' || (ignoreMarks && MARK.test(c))) continue;
    out += SAME[c] ?? c.toLowerCase()[0]; at.push(i);
  }
  at.push(text.length);
  return { text: out, at };
}
export function findAll(doc: PMNode, query: string, ignoreMarks: boolean): Match[] {
  const q = fold(query, ignoreMarks).text, out: Match[] = [];
  if (!q) return out;
  doc.forEach((p, pos) => {
    const { text, at } = fold(p.textContent, ignoreMarks);
    for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + q.length)) {
      // Include marks that belong to the last matched letter.
      const end = at[i + q.length - 1] + 1, stop = ignoreMarks ? at[i + q.length] : end;
      out.push({ from: pos + 1 + at[i], to: pos + 1 + Math.max(end, stop) });
    }
  });
  return out;
}
