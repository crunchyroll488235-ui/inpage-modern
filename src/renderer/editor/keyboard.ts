/** Urdu phonetic layout, applied to an English keyboard. Windows Urdu keyboards pass straight through. */
export const PHONETIC: Record<string, string> = {
  a: 'ا', b: 'ب', c: 'چ', d: 'د', e: 'ع', f: 'ف', g: 'گ', h: 'ح', i: 'ی', j: 'ج', k: 'ک', l: 'ل', m: 'م', n: 'ن', o: 'ہ', p: 'پ', q: 'ق', r: 'ر',
  s: 'س', t: 'ت', u: 'ئ', v: 'ط', w: 'و', x: 'ش', y: 'ے', z: 'ز',
  A: 'آ', B: '\u0651', C: 'ث', D: 'ڈ', E: '\u0670', F: '\u0656', G: 'غ', H: 'ھ', I: '\u0670', J: 'ض', K: 'خ', L: '\u0654', M: '\u064c', N: 'ں', O: 'ۃ', P: '\u064f', Q: '\u0652', R: 'ڑ',
  S: 'ص', T: 'ٹ', U: 'ء', V: 'ظ', W: 'ؤ', X: 'ژ', Y: '\u064d', Z: 'ذ',
  '<': '\u0650', '>': '\u064e', '~': '\u064b', '`': '\u0657', '.': '۔', ',': '،', ';': '؛', '?': '؟', '^': 'ﷺ', '_': 'ـ', '*': '٭',
};
/** Lets the search boxes use the same typing mode as the document. Returns the new value when a key was translated. */
export function typeUrduInto(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; preventDefault(): void; currentTarget: HTMLInputElement }): string | null {
  const ch = e.ctrlKey || e.metaKey || e.altKey ? undefined : PHONETIC[e.key], box = e.currentTarget;
  if (!ch) return null;
  e.preventDefault();
  box.setRangeText(ch, box.selectionStart ?? box.value.length, box.selectionEnd ?? box.value.length, 'end');
  return box.value;
}
export const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '<>~`.,;?^_*'];
