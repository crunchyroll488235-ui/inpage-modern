/** Types shared by the main process, the preload bridge and the editor window. */
import type { DocModel, LineBreaks } from '../engine/model';

export interface OpenedDocument {
  model: DocModel;
  name: string;
  /** Set when the document came from an .inp file: that file is protected from being overwritten. */
  fromInp: boolean;
  readOnlyReason: string | null;
  recovered: boolean;
}
export interface SaveRequest { model: DocModel; breaks: LineBreaks; saveAs: boolean }
export interface SaveResult { ok: boolean; cancelled?: boolean; error?: string; name?: string; message?: string; caution?: string }
export interface Settings { recent: string[]; nastaliqFont: string | null; keyboard: 'urdu' | 'english'; zoom: number }
export type Command =
  | 'save' | 'save-as' | 'print' | 'pdf' | 'preview' | 'undo' | 'redo' | 'select-all' | 'find' | 'replace' | 'bold' | 'italic'
  | 'align-0' | 'align-1' | 'align-2' | 'align-3' | 'align-4' | 'zoom-in' | 'zoom-out' | 'zoom-100' | 'zoom-width' | 'toggle-ruler' | 'toggle-marks'
  | 'page-first' | 'page-prev' | 'page-next' | 'page-last' | 'goto-page' | 'page-break' | 'keyboard' | 'keyboard-map' | 'display-font' | 'paragraph' | 'size-up' | 'size-down';

export interface Bridge {
  open(): Promise<OpenedDocument>;
  save(r: SaveRequest): Promise<SaveResult>;
  autosave(model: DocModel): Promise<void>;
  setDirty(dirty: boolean): void;
  output(kind: 'print' | 'pdf' | 'preview', html: string, page: { width: number; height: number }): Promise<{ ok: boolean; message?: string }>;
  settings(): Promise<Settings>;
  setSettings(patch: Partial<Settings>): Promise<void>;
  app(action: 'new' | 'open'): void;
  closeReady(): void;
  onCommand(f: (c: Command) => void): void;
  onSaveAndClose(f: () => void): void;
}
