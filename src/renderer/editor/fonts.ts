import { AUTO_BASE, AUTO_LINE, FIXED_BASE } from '../../engine/style';

/**
 * InPage's own fonts are commercial and are not bundled. Documents keep their InPage font names; on screen and in
 * print each one is drawn with an open font of the same style, scaled to InPage's proportions.
 */
const ARABIC = 'U+0600-06FF,U+0750-077F,U+08A0-08FF,U+200C-200F,U+FB50-FDFF,U+FE70-FEFF';
const LATIN = new Set(['arial', 'times new roman', 'versnumbers', 'wingdings', 'webdings', 'symbol', 'courier new', 'tahoma', 'verdana', 'calibri']);
export const isLatinFont = (name: string): boolean => LATIN.has(name.toLowerCase());
export const isNastaliq = (name: string): boolean => /noori|nasta|faiz/i.test(name);
const safe = (s: string): string => s.replace(/["\\\n\r<>]/g, '');

export function fontCss(fonts: readonly string[], nastaliq: string | null): string {
  const strut = (name: string, base: number): string => `@font-face{font-family:${name};src:url(app://ui/fonts/NotoNaskhArabic.ttf);ascent-override:${(base * 100).toFixed(3)}%;descent-override:${((1 - base) * 100).toFixed(3)}%;line-gap-override:0%}`;
  const css = [strut('strut-auto', AUTO_BASE / AUTO_LINE), strut('strut-fixed', FIXED_BASE)];
  fonts.forEach((name, i) => {
    if (isNastaliq(name)) css.push(nastaliq
      ? `@font-face{font-family:u${i};src:local("${safe(nastaliq)}"),url(app://ui/fonts/NotoNastaliqUrdu.ttf);font-weight:400 700;unicode-range:${ARABIC}}`
      : `@font-face{font-family:u${i};src:url(app://ui/fonts/NotoNastaliqUrdu.ttf);font-weight:400 700;size-adjust:68%;unicode-range:${ARABIC}}`);
    else css.push(`@font-face{font-family:u${i};src:url(app://ui/fonts/NotoNaskhArabic.ttf);font-weight:400 700;size-adjust:76%;unicode-range:${ARABIC}}`);
    if (name && isLatinFont(name)) css.push(`@font-face{font-family:l${i};src:local("${safe(name)}")}`);
  });
  return css.join('\n');
}
export async function loadFonts(): Promise<void> {
  await Promise.all([...document.fonts].map(f => f.load().catch(() => undefined)));
  await document.fonts.ready;
}
