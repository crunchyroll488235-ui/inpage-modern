/** The editable document exchanged between the engine, the file service and the editor. Plain JSON. */
import type { ParaStyle, RunStyle } from './style';

export interface RunModel extends RunStyle {
  text: string;
  /** Index of the style record this run came from, if any. */
  src: number | null;
}
export interface ParaModel extends ParaStyle {
  /** Index of the original paragraph this one came from, or null for new text. */
  src: number | null;
  /** Style of the paragraph mark; also used when the paragraph is empty. */
  end: Omit<RunModel, 'text'>;
  runs: RunModel[];
  /** A manual page break comes before this paragraph. */
  pageBreak: boolean;
  /** Width in points that InPage gave a single-line paragraph; the editor spaces words to match it. */
  fit: number | null;
}
export interface PageSetup { width: number; height: number; left: number; top: number; right: number; bottom: number }
export interface ColorDef { name: string; rgb: string }
export interface DocModel {
  page: PageSetup;
  fonts: string[];
  colors: ColorDef[];
  paragraphs: ParaModel[];
  /** The master page prints a page number in the footer. */
  pageNumbers: { x: number; y: number; width: number; size: number } | null;
}

/** Where the editor wrapped a paragraph: character offsets at which lines after the first begin. */
export type LineBreaks = Record<number, number[]>;
