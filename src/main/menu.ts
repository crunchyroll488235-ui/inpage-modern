import { Menu, type MenuItemConstructorOptions } from 'electron';
import { basename } from 'node:path';
import type { Command, PoetryCommand } from './ipc';

export interface MenuActions { poetry(): void; newDoc(): void; open(): void; openRecent(p: string): void; close(): void; command(c: Command): void; help(topic: 'usage' | 'about' | 'backups'): void; recent: string[] }

export function buildMenu(a: MenuActions): Menu {
  const c = (label: string, command: Command, accelerator?: string, id?: string): MenuItemConstructorOptions => ({ label, accelerator, id: id ?? command, click: () => a.command(command) });
  const line: MenuItemConstructorOptions = { type: 'separator' };
  const recent: MenuItemConstructorOptions[] = a.recent.length ? a.recent.map(p => ({ label: basename(p), toolTip: p, click: () => a.openRecent(p) })) : [{ label: 'No recent documents', enabled: false }];
  return Menu.buildFromTemplate([
    { label: '&File', submenu: [
      { label: '&New', accelerator: 'CmdOrCtrl+N', id: 'new', click: a.newDoc }, { label: '&Open…', accelerator: 'CmdOrCtrl+O', id: 'open', click: a.open }, { label: 'Open &Recent', submenu: recent }, line,
      c('&Save', 'save', 'CmdOrCtrl+S'), c('Save &As…', 'save-as', 'CmdOrCtrl+Shift+S'), line,
      c('Export as P&DF…', 'pdf'), c('Print Pre&view', 'preview'), c('&Print…', 'print', 'CmdOrCtrl+P'), line,
      { label: '&Close', accelerator: 'CmdOrCtrl+W', click: a.close }, { label: 'E&xit', role: 'quit' }] },
    { label: '&Edit', submenu: [
      c('&Undo', 'undo', 'CmdOrCtrl+Z'), c('&Redo', 'redo', 'CmdOrCtrl+Y'), line, { label: 'Cu&t', role: 'cut' }, { label: '&Copy', role: 'copy' }, { label: '&Paste', role: 'paste' },
      { label: 'Paste as Plain Te&xt', role: 'pasteAndMatchStyle' }, line, c('Select &All', 'select-all', 'CmdOrCtrl+A'), line, c('&Find…', 'find', 'CmdOrCtrl+F'), c('R&eplace…', 'replace', 'CmdOrCtrl+H')] },
    { label: '&View', submenu: [
      c('Zoom &In', 'zoom-in', 'CmdOrCtrl+='), c('Zoom &Out', 'zoom-out', 'CmdOrCtrl+-'), c('&Actual Size', 'zoom-100', 'CmdOrCtrl+0'), c('Fit Page &Width', 'zoom-width', 'CmdOrCtrl+9'), line,
      c('&Ruler', 'toggle-ruler'), c('Show &Spaces and Paragraph Marks', 'toggle-marks'), line, c('&Nastaliq Display Font…', 'display-font')] },
    { label: 'F&ormat', submenu: [
      c('&Bold', 'bold', 'CmdOrCtrl+B'), c('&Italic', 'italic', 'CmdOrCtrl+I'), c('&Larger Text', 'size-up', 'CmdOrCtrl+]'), c('&Smaller Text', 'size-down', 'CmdOrCtrl+['), line,
      c('Align &Right', 'align-1', 'CmdOrCtrl+R'), c('&Centre', 'align-2', 'CmdOrCtrl+E'), c('Align &Left', 'align-0', 'CmdOrCtrl+L'), c('&Justify', 'align-3', 'CmdOrCtrl+J'), c('Justify &Fully (Verse)', 'align-4', 'CmdOrCtrl+Shift+J'), line, c('&Paragraph…', 'paragraph')] },
    { label: '&Page', submenu: [
      c('&First Page', 'page-first'), c('&Previous Page', 'page-prev', 'Alt+PageUp'), c('&Next Page', 'page-next', 'Alt+PageDown'), c('&Last Page', 'page-last'), line, c('&Go to Page…', 'goto-page', 'CmdOrCtrl+G'), line, c('Insert Page &Break\tCtrl+Enter', 'page-break')] },
    { label: '&Language', submenu: [c('Switch &Urdu / English Typing', 'keyboard', 'CmdOrCtrl+Space'), c('Show &Keyboard Layout', 'keyboard-map')] },
    { label: 'P&oetry', submenu: [{ label: 'Punjabi &Poetry Collection', accelerator: 'CmdOrCtrl+Shift+P', id: 'poetry', click: a.poetry }] },
    { label: '&Window', submenu: [{ role: 'minimize' }, { label: 'Full Screen', role: 'togglefullscreen' }] },
    { label: '&Help', submenu: [{ label: '&Using InPage Modern', id: 'usage', click: () => a.help('usage') }, { label: 'Open &Backup Folder', click: () => a.help('backups') }, line, { label: '&About', click: () => a.help('about') }] },
  ]);
}

/** The poetry window has its own menu, so editing keys there never reach a document window. */
export function buildPoetryMenu(send: (c: PoetryCommand) => void, close: () => void): Menu {
  const c = (label: string, command: PoetryCommand): MenuItemConstructorOptions => ({ label, id: command, click: () => send(command) });
  const line: MenuItemConstructorOptions = { type: 'separator' };
  return Menu.buildFromTemplate([
    { label: '&File', submenu: [c('&Import Verse from an InPage File…', 'import'), line, c('Open this Surah in the &Editor', 'edit-in-editor'), c('&Export this Surah…', 'export'), c('Export &All Surahs with Verse…', 'export-all'), line, c('&Back Up the Collection…', 'backup'), line, { label: '&Close', accelerator: 'CmdOrCtrl+W', click: close }] },
    { label: '&Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, line, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: '&View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }] },
  ]);
}
