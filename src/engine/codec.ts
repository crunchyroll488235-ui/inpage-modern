/**
 * InPage 1.x/2.x ("InPage100" / "InPage200") character encoding.
 *
 * A letter is `04 xx`; Latin text is plain ASCII. The table was cross-checked against the Quranic text of a real
 * document, which corrected three entries that published tables have wrong or missing (C8 آ, CA إ, B6 ؤ).
 *
 * InPage authors type ے, ء and ں where Unicode needs ی, ئ and a non-joiner. `decodeTokens` returns proper Unicode
 * for display, while the original codes stay in the tokens so that untouched text is saved exactly as it was.
 */
export type Token = readonly [prefix: number, code: number];

const MAP: Record<number, string> = {
  0x81: 'ا', 0x82: 'ب', 0x83: 'پ', 0x84: 'ت', 0x85: 'ٹ', 0x86: 'ث', 0x87: 'ج', 0x88: 'چ', 0x89: 'ح', 0x8a: 'خ', 0x8b: 'د',
  0x8c: 'ڈ', 0x8d: 'ذ', 0x8e: 'ر', 0x8f: 'ڑ', 0x90: 'ز', 0x91: 'ژ', 0x92: 'س', 0x93: 'ش', 0x94: 'ص', 0x95: 'ض', 0x96: 'ط',
  0x97: 'ظ', 0x98: 'ع', 0x99: 'غ', 0x9a: 'ف', 0x9b: 'ق', 0x9c: 'ک', 0x9d: 'گ', 0x9e: 'ل', 0x9f: 'م', 0xa0: 'ن', 0xa1: 'ں',
  0xa2: 'و', 0xa3: 'ء', 0xa4: 'ی', 0xa5: 'ے', 0xa6: 'ہ', 0xa7: 'ھ', 0xb9: 'ۃ', 0xc8: 'آ', 0xc9: 'أ', 0xca: 'إ',
  0xb6: 'ؤ', 0xb7: 'ئ', 0xb8: 'ي',
  0xaa: '\u0650', 0xab: '\u064e', 0xac: '\u064f', 0xad: '\u0651', 0xa8: '\u064d', 0xb0: '\u0656', 0xb1: '\u0652',
  0xb3: '\u0653', 0xb5: '\u064c', 0xbd: '\u0670', 0xbe: '\u0657', 0xbf: '\u0654', 0xc7: '\u064b', 0xc1: '\u0657',
  0xc2: '\u0654', 0xc3: '\u0655', 0xc6: '\u0651', 0xcc: '\u0614', 0xcd: '،', 0xcf: '\u0614', 0xae: '\u0611',
  0xe6: '\u0613', 0xe7: '\u0612', 0xf8: '\u0610',
  0xd0: '۰', 0xd1: '۱', 0xd2: '۲', 0xd3: '۳', 0xd4: '۴', 0xd5: '۵', 0xd6: '۶', 0xd7: '۷', 0xd8: '۸', 0xd9: '۹',
  0x20: ' ', 0xa9: 'ـ', 0xda: '!', 0xdb: '﴾', 0xdc: '﴿', 0xdf: '/', 0xe1: ')', 0xe2: '(', 0xe4: '+', 0xe8: '٭', 0xe9: ':',
  0xea: '؛', 0xeb: '×', 0xec: '=', 0xed: '،', 0xee: '؟', 0xef: '÷', 0xf1: '/', 0xf2: '؎', 0xf3: '۔', 0xf5: '-', 0xf6: 'ﷺ',
  0xf7: '\u0601', 0xf9: ',', 0xfa: ']', 0xfb: '[', 0xfc: '.', 0xfd: '‘', 0xfe: '’',
};

const REVERSE = new Map<string, number>();
for (const [code, ch] of Object.entries(MAP)) if (!REVERSE.has(ch)) REVERSE.set(ch, Number(code));
// Where several codes share a character, use the one InPage documents normally contain.
for (const [ch, code] of [['\u0651', 0xad], ['\u0654', 0xbf], ['\u0656', 0xb0], ['\u0657', 0xbe], ['\u0614', 0xcf], ['،', 0xed], ['/', 0xf1]] as const)
  REVERSE.set(ch, code);
// Arabic keyboard letters that InPage stores with its Urdu forms.
for (const [ch, as] of [['ك', 'ک'], ['ى', 'ی'], ['ه', 'ہ'], ['ة', 'ۃ'], ['\u00a0', ' '], ['۴', '۴'], ['٠', '۰'], ['١', '۱'], ['٢', '۲'], ['٣', '۳'],
  ['٤', '۴'], ['٥', '۵'], ['٦', '۶'], ['٧', '۷'], ['٨', '۸'], ['٩', '۹'], ['ٱ', 'ا'], ['“', '‘'], ['”', '’']] as const)
  REVERSE.set(ch, REVERSE.get(as)!);

const LETTERS = 'ابپتٹثجچحخدڈذرڑزژسشصضطظعغفقکگلمنںوہھیےۃئؤآأإي';
export const isJoiningLetter = (ch: string | undefined): boolean => ch !== undefined && LETTERS.includes(ch);
const isMark = (ch: string): boolean => (ch >= '\u064b' && ch <= '\u0657') || ch === '\u0670' || (ch >= '\u0610' && ch <= '\u0614');
export const ZWNJ = '\u200c';

/** Codes with no known character are shown as private-use characters so they survive editing and saving. */
const PUA = 0xe000;
const opaque = ([p, c]: Token): string => String.fromCharCode(PUA + ((p & 0x0f) << 8) + c);

export function tokenize(bytes: Uint8Array): Token[] {
  const out: Token[] = [];
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if ((b === 4 || b === 5 || b === 7) && i + 1 < bytes.length) out.push([b, bytes[++i]]);
    else out.push([0, b]);
  }
  return out;
}
const MARK_CODES = new Set([0xaa, 0xab, 0xac, 0xad, 0xa8, 0xae, 0xb0, 0xb1, 0xb3, 0xb5, 0xbd, 0xbe, 0xbf, 0xc1, 0xc2, 0xc3, 0xc6, 0xc7, 0xcc, 0xcf, 0xe6, 0xe7, 0xf8]);
/** Approximate width of one code in ems, measured from saved InPage lines. Vowel marks take no width. */
export const tokenWidth = ([p, c]: Token): number => (p === 0 ? (c === 0x20 ? 0.28 : 0.5) : c === 0x20 ? 0.17 : MARK_CODES.has(c) ? 0 : 0.303);
export const tokenLength = (t: Token): number => (t[0] === 0 ? 1 : 2);
export function tokensToBytes(tokens: readonly Token[]): Uint8Array {
  const out: number[] = [];
  for (const [p, c] of tokens) p === 0 ? out.push(c) : out.push(p, c);
  return Uint8Array.from(out);
}

function plain(t: Token): string {
  if (t[0] === 4) return MAP[t[1]] ?? opaque(t);
  if (t[0] === 0) return (t[1] >= 32 && t[1] < 127) || t[1] === 9 || t[1] === 10 ? String.fromCharCode(t[1]) : opaque(t);
  return opaque(t);
}

/** Letter + mark pairs that Unicode writes as one character. */
const PAIRS: Record<string, string> = { 'ا\u0653': 'آ', 'ا\u0654': 'أ', 'و\u0654': 'ؤ' };

/** One display string per token: one character, or empty for a mark joined to the letter before it. ں before a letter gains a non-joiner. */
export function decodeTokens(tokens: readonly Token[]): string[] {
  const raw = tokens.map(plain);
  for (let i = 1; i < raw.length; i++) {
    const joined = PAIRS[raw[i - 1] + raw[i]];
    if (joined) { raw[i - 1] = joined; raw[i] = ''; }
  }
  return raw.map((ch, i) => {
    if (ch !== 'ے' && ch !== 'ء' && ch !== 'ں') return ch;
    let j = i + 1;
    if (ch === 'ے') while (j < raw.length && isMark(raw[j])) j++;
    if (!isJoiningLetter(raw[j])) return ch;
    return ch === 'ے' ? 'ی' : ch === 'ء' ? (tokens[i + 1]?.[0] === 4 ? 'ئ' : ch) : ch + ZWNJ;
  });
}

export function encodeChar(ch: string, latinContext: boolean): Token | null {
  if (ch === ZWNJ || ch === '\u200d' || ch === '\u200e' || ch === '\u200f') return null;
  const c = ch.charCodeAt(0);
  if (c >= PUA && c < PUA + 0x1000) return [(c - PUA) >> 8, c & 255];
  if (ch === ' ') return latinContext ? [0, 0x20] : [4, 0x20];
  if (c === 9 || c === 10 || (c > 32 && c < 127)) return [0, c];
  const code = REVERSE.get(ch);
  return code === undefined ? null : [4, code];
}
export const canEncode = (ch: string): boolean =>
  ch === ZWNJ || ch === '\u200d' || ch === '\u200e' || ch === '\u200f' || encodeChar(ch, false) !== null;

/**
 * Encode edited text. `original` holds the tokens the text came from: characters that survive the edit keep their
 * original code (so ے typed mid-word, or a Latin space, is preserved); only genuinely new characters are encoded.
 * Returns the tokens for each character of `text`: none for joiners, two for a letter with a joined mark.
 */
export function encodeText(text: string, original: readonly Token[] = []): { tokens: Token[][]; lost: string[] } {
  const src = original.length && original[original.length - 1][1] === 13 && original[original.length - 1][0] === 0 ? original.slice(0, -1) : original;
  const shown: string[] = [], units: Token[][] = [];
  decodeTokens(src).forEach((s, i) => {
    if (s) { shown.push(s[0]); units.push([src[i]]); } else units[units.length - 1].push(src[i]);
  });
  const chars = text.split('');
  const keep = matchPositions(shown, chars);
  const lost: string[] = [];
  const strong = (i: number, step: number): boolean | undefined => {
    for (let j = i; j >= 0 && j < chars.length; j += step) {
      const c = chars[j];
      if (/[A-Za-z0-9]/.test(c)) return true;
      if (c.charCodeAt(0) >= 0x600) return false;
    }
    return undefined;
  };
  const tokens = chars.map((ch, i): Token[] => {
    const from = keep[i];
    if (from >= 0) return units[from];
    if (ch === ZWNJ || ch === '\u200d' || ch === '\u200e' || ch === '\u200f') return [];
    if (ch === 'آ') return [[4, 0x81], [4, 0xb3]];
    const latin = ch === ' ' && strong(i, -1) === true && strong(i, 1) === true;
    const t = encodeChar(ch, latin);
    if (!t) lost.push(ch);
    return t ? [t] : [];
  });
  // A kept code can look different beside new neighbours (ے is drawn as ی only inside a word). Where it would no longer
  // look like the text on screen, use the code that always does.
  const flat = tokens.flatMap((list, i) => list.map(t => ({ t, i })));
  decodeTokens(flat.map(x => x.t)).forEach((s, k) => {
    const { i } = flat[k], ch = chars[i];
    if (!s || k > 0 && flat[k - 1].i === i || s[0] === (SAME_SHAPE[ch] ?? ch) || s[0] === ch) return;
    const fresh = encodeChar(ch, false);
    if (keep[i] >= 0 && fresh) tokens[i] = [fresh];
  });
  return { tokens, lost };
}

const SAME_SHAPE: Record<string, string> = { 'ے': 'ی', 'ء': 'ئ' };

/** Rewrites letters the way InPage draws them in context: ے and ء join when a letter follows, ں does not. */
export function shapeText(text: string): { at: number; remove: number; insert: string }[] {
  const out: { at: number; remove: number; insert: string }[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === 'ے') { let j = i + 1; while (j < text.length && isMark(text[j])) j++; if (isJoiningLetter(text[j])) out.push({ at: i, remove: 1, insert: 'ی' }); }
    else if (c === 'ء' && isJoiningLetter(text[i + 1])) out.push({ at: i, remove: 1, insert: 'ئ' });
    else if (c === 'ں' && isJoiningLetter(text[i + 1])) out.push({ at: i + 1, remove: 0, insert: ZWNJ });
  }
  return out;
}

/** For each new character, the index of the original character it corresponds to, or -1. */
function matchPositions(a: readonly string[], b: readonly string[]): number[] {
  const out = new Array<number>(b.length).fill(-1);
  let s = 0;
  const idx: number[] = [];
  b.forEach((c, i) => { if (c !== ZWNJ) idx.push(i); });
  let ea = a.length, eb = idx.length;
  while (s < ea && s < eb && a[s] === b[idx[s]]) { out[idx[s]] = s; s++; }
  while (ea > s && eb > s && a[ea - 1] === b[idx[eb - 1]]) { ea--; eb--; out[idx[eb]] = ea; }
  const n = ea - s, m = eb - s;
  if (!n || !m || n * m > 4_000_000) return out;
  const w = m + 1, table = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    table[i * w + j] = a[s + i] === b[idx[s + j]] ? table[(i + 1) * w + j + 1] + 1 : Math.max(table[(i + 1) * w + j], table[i * w + j + 1]);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[s + i] === b[idx[s + j]]) { out[idx[s + j]] = s + i; i++; j++; }
    else if (table[(i + 1) * w + j] >= table[i * w + j + 1]) i++;
    else j++;
  }
  return out;
}
