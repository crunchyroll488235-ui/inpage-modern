import { Schema, type Node as PMNode } from 'prosemirror-model';
import type { DocModel, ParaModel, RunModel } from '../../engine/model';
import { AUTO_LINE } from '../../engine/style';

export type RunAttrs = Omit<RunModel, 'text'>;
export type ParaAttrs = Omit<ParaModel, 'runs'>;

const readJson = <T>(dom: HTMLElement | string, key: string): T | null => {
  if (typeof dom === 'string') return null;
  try { return JSON.parse(dom.getAttribute(key) ?? 'null') as T | null; } catch { return null; }
};

export const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: {
      content: 'text*', marks: '_',
      attrs: { src: { default: null }, align: { default: 1 }, right: { default: 0 }, left: { default: 0 }, first: { default: 0 }, lineHeight: { default: 0 }, before: { default: 0 }, after: { default: 0 }, end: { default: null }, pageBreak: { default: false }, fit: { default: null } },
      parseDOM: [{ tag: 'p', getAttrs: d => { const a = readJson<ParaAttrs>(d, 'data-para'); return a && typeof a.align === 'number' ? { ...a, src: null, fit: null, pageBreak: false } : null; } }, { tag: 'div' }, { tag: 'li' }, { tag: 'h1,h2,h3,h4,h5,h6' }, { tag: 'tr' }],
      toDOM: n => ['p', { 'data-para': JSON.stringify({ ...n.attrs, src: null, fit: null, pageBreak: false }) }, 0],
    },
    text: {},
  },
  marks: {
    run: {
      attrs: { src: { default: null }, urdu: { default: 0 }, latin: { default: 0 }, size: { default: 18 }, bold: { default: false }, italic: { default: false }, color: { default: 2 }, tracking: { default: 0 } },
      parseDOM: [{ tag: 'span[data-run]', getAttrs: d => { const a = readJson<RunAttrs>(d, 'data-run'); return a && typeof a.size === 'number' ? { ...a } : false; } }],
      toDOM: m => ['span', { 'data-run': JSON.stringify(m.attrs), style: runStyle(m.attrs as RunAttrs) }, 0],
    },
  },
});

let palette: string[] = [];
export const setPalette = (p: string[]): void => { palette = p; };
export const runStyle = (r: RunAttrs): string =>
  `font-family:u${r.urdu},${LATIN_FACE(r.latin)};font-size:calc(var(--shrink,1)*${r.size}pt);color:${palette[r.color] ?? '#000000'}${r.bold ? ';font-weight:700' : ''}${r.italic ? ';font-style:italic' : ''}`;
const LATIN_FACE = (i: number): string => `l${i},Arial,"Liberation Sans",sans-serif`;

export const lineMetrics = (n: PMNode): { size: number; height: number } => {
  let size = 0;
  n.forEach(c => { const m = c.marks[0]; if (m) size = Math.max(size, m.attrs.size as number); });
  if (!size) size = (n.attrs.end as RunAttrs | null)?.size ?? 18;
  const fixed = n.attrs.lineHeight as number;
  return { size, height: fixed || size * AUTO_LINE };
};

/** Paragraph styling. Invisible "strut" fonts, sized to the line, put the baseline exactly where InPage puts it. */
export interface Spacing { word: number; letter: number; oneLine: boolean; /** Below 1 when a line kept whole would otherwise run off the page. */ shrink?: number }
export function paraStyle(n: PMNode, spacing: Spacing): string {
  const a = n.attrs as ParaAttrs, m = lineMetrics(n);
  const align = ['left', 'right', 'center', 'justify', 'justify'][a.align], last = a.align === 4 ? 'justify' : a.align === 3 ? 'right' : align;
  return `text-align:${align};text-align-last:${last};line-height:${m.height}pt;font-size:${m.height}pt;font-family:${a.lineHeight ? 'strut-fixed' : 'strut-auto'};`
    + `padding:${a.before}pt ${a.right}pt ${a.after}pt ${a.left}pt;text-indent:${a.first}pt;word-spacing:${spacing.word.toFixed(3)}pt${spacing.letter ? `;letter-spacing:${spacing.letter.toFixed(3)}pt` : ''}${spacing.oneLine ? ';white-space:pre' : ''}${spacing.shrink && spacing.shrink < 1 ? `;--shrink:${spacing.shrink.toFixed(4)}` : ''}`;
}

export function toDoc(m: DocModel): PMNode {
  return schema.node('doc', null, m.paragraphs.map(({ runs, ...attrs }) => schema.node('paragraph', attrs, runs.filter(r => r.text).map(({ text, ...r }) => schema.text(text, [schema.mark('run', r)])))));
}
export function toModel(doc: PMNode, base: DocModel): DocModel {
  const paragraphs: ParaModel[] = [];
  doc.forEach(p => {
    const runs: RunModel[] = [];
    p.forEach(t => runs.push({ text: t.text!, ...(t.marks[0]?.attrs ?? p.attrs.end) as RunAttrs }));
    paragraphs.push({ ...(p.attrs as ParaAttrs), runs });
  });
  return { ...base, paragraphs };
}
