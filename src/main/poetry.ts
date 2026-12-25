/** The Punjabi Poetry window. It has its own storage and works whether or not a document is open. */
import { BrowserWindow, app, dialog, ipcMain, shell } from 'electron';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { InpDocument } from '../engine';
import { parseBatch } from '../poetry/batch';
import { surahDocument, surahText } from '../poetry/exporter';
import { importPoetry } from '../poetry/importer';
import { PoetryStore } from '../poetry/store';
import { folderName, type CoupletPatch, type Quran, type Status } from '../poetry/types';
import { backup, writeSafely } from './files';
import type { ImportSummary, PoetryCommand } from './ipc';
import { buildPoetryMenu } from './menu';
import { unpackDocument } from './native';
import { Session } from './session';

interface Host { root: string; assets: string; data: string; backups: string; showDocument(s: Session): void }
let win: BrowserWindow | null = null, store: PoetryStore | null = null, quran: Quran | null = null;

export function registerPoetry(host: Host): { open(): void } {
  const text = (): Quran => (quran ??= JSON.parse(readFileSync(join(host.assets, 'quran', 'quran.json'), 'utf8')) as Quran);
  const template = (): Uint8Array => new Uint8Array(readFileSync(join(host.assets, 'blank.inp')));
  const db = (): PoetryStore => {
    if (store) return store;
    mkdirSync(host.data, { recursive: true });
    store = new PoetryStore(join(host.data, 'poetry.sqlite'), text());
    const folder = join(host.assets, 'poetry');
    for (const f of readdirSync(folder).filter(x => x.endsWith('.txt')).sort()) store.applyBatch(parseBatch(readFileSync(join(folder, f), 'utf8'), text()));
    return store;
  };
  const stamp = (): string => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const send = (c: PoetryCommand): void => win?.webContents.send('poetry-command', c);

  const handle = <A extends unknown[], R>(name: string, f: (...a: A) => R): void => { ipcMain.handle(`poetry-${name}`, (e, ...a) => { if (e.sender !== win?.webContents) throw new Error('Not available here.'); return f(...(a as A)); }); };
  handle('quran', () => text());
  handle('progress', () => db().progress());
  handle('surah', (n: number) => db().surah(n));
  handle('add', (surah: number, ayah: number) => db().add(surah, ayah));
  handle('edit', (id: number, p: CoupletPatch) => db().edit(id, p));
  ipcMain.on('poetry-edit-now', (e, id: number, p: CoupletPatch) => { if (e.sender === win?.webContents) try { db().edit(id, p); } catch { /* the couplet was removed meanwhile */ } });
  handle('status', (ids: number[], status: Status, reviewer: string) => db().setStatus(ids, status, reviewer));
  handle('versions', (id: number) => db().versions(id));
  handle('theme', (section: number, theme: string) => db().setTheme(section, theme));
  handle('remove', async (id: number) => {
    const { response } = await dialog.showMessageBox(win!, { type: 'warning', message: 'Delete this couplet?', detail: 'Its earlier wordings are deleted too.', buttons: ['Delete', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true });
    if (response !== 0) return false;
    db().remove(id);
    return true;
  });

  handle('import', async (): Promise<ImportSummary | null> => {
    const pick = await dialog.showOpenDialog(win!, { title: 'Import verse from an InPage file', properties: ['openFile'], filters: [{ name: 'InPage documents', extensions: ['inp', 'ipm'] }] });
    const path = pick.filePaths[0];
    if (!path) return null;
    const data = await readFile(path), file = basename(path);
    const model = extname(path).toLowerCase() === '.ipm' ? unpackDocument(data.toString('utf8')).model : new InpDocument(new Uint8Array(data)).model;
    const found = importPoetry(model, text(), file), out: ImportSummary = { surahs: [], skipped: [], warnings: [], file };
    if (!found.length) throw new Error('No verse was found. The document needs headings with the surah’s name (سورۃ … آیات …), the ayahs in Arabic, and a couplet under each.');
    const has = new Map(db().progress().map(p => [p.n, p.couplets]));
    for (const r of found) {
      const s = text().surahs[r.surah - 1];
      let replaced = false;
      if (has.get(r.surah)) {
        const { response } = await dialog.showMessageBox(win!, { type: 'question', message: `Replace the verse for ${s.name}?`, detail: `The collection holds ${has.get(r.surah)} couplets for this surah. “${file}” has ${r.couplets.length}.\n\nA backup of the whole collection is made first.`, buttons: ['Replace', 'Keep What Is There'], defaultId: 1, cancelId: 1, noLink: true });
        if (response !== 0) { out.skipped.push(r.surah); continue; }
        await mkdir(host.backups, { recursive: true });
        db().backupTo(join(host.backups, `poetry-${stamp()}.sqlite`));
        replaced = true;
      }
      const themes = JSON.parse(readFileSync(join(host.assets, 'poetry', 'themes.json'), 'utf8')) as Record<string, string>;
      db().importSurah(r.surah, r.sections.map(x => ({ ...x, theme: themes[`${r.surah}:${x.first}-${x.last}`] ?? '' })), r.couplets, replaced);
      out.surahs.push({ n: r.surah, couplets: r.couplets.length, replaced });
      out.warnings.push(...r.warnings);
    }
    return out;
  });

  handle('export', async (surahs: number[]) => {
    const wanted = (surahs.length ? surahs : text().surahs.map(s => s.n)).filter(n => db().surah(n).couplets.some(c => c.a && c.b));
    if (!wanted.length) throw new Error('There is no verse to export yet.');
    const pick = await dialog.showOpenDialog(win!, { title: 'Choose where to put the “Punjabi Poetry” folder', defaultPath: app.getPath('documents'), properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Export Here' });
    if (!pick.filePaths[0]) return null;
    const folder = join(pick.filePaths[0], 'Punjabi Poetry'), blank = new InpDocument(template());
    let files = 0;
    for (const s of text().surahs) await mkdir(join(folder, folderName(s)), { recursive: true });
    for (const n of wanted) {
      const s = text().surahs[n - 1], base = join(folder, folderName(s), folderName(s)), content = db().surah(n);
      for (const [path, data] of [[`${base}.inp`, blank.save(surahDocument(n, content, text(), blank.model)).bytes], [`${base}.txt`, `\ufeff${surahText(n, content, text())}`]] as const) {
        await backup(path, host.backups);
        await writeSafely(path, data);
        files++;
      }
    }
    void shell.openPath(wanted.length === 1 ? join(folder, folderName(text().surahs[wanted[0] - 1])) : folder);
    return { folder, files };
  });
  handle('editor', (n: number) => {
    const t = template(), content = db().surah(n);
    if (!content.couplets.some(c => c.a && c.b)) throw new Error('This surah has no verse yet.');
    host.showDocument(Session.made(t, folderName(text().surahs[n - 1]), surahDocument(n, content, text(), new InpDocument(t).model)));
  });
  handle('backup', async () => {
    const pick = await dialog.showSaveDialog(win!, { title: 'Back up the collection', defaultPath: join(app.getPath('documents'), `Punjabi Poetry backup ${stamp()}.sqlite`), filters: [{ name: 'Poetry collection', extensions: ['sqlite'] }] });
    if (!pick.filePath) return null;
    if (await backup(pick.filePath, host.backups)) throw new Error('A file with that name already exists. Choose another name.');
    db().backupTo(pick.filePath);
    return basename(pick.filePath);
  });

  app.on('will-quit', () => { store?.close(); store = null; });
  return {
    open: () => {
      if (win) { if (win.isMinimized()) win.restore(); win.focus(); return; }
      win = new BrowserWindow({
        width: 1280, height: 860, minWidth: 940, minHeight: 560, show: false, backgroundColor: '#ffffff', title: 'Punjabi Poetry — InPage Modern',
        webPreferences: { preload: join(host.root, 'preload', 'poetry.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
      });
      win.on('page-title-updated', e => e.preventDefault());
      win.setMenu(buildPoetryMenu(send, () => win?.close()));
      win.once('ready-to-show', () => win?.show());
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.on('will-navigate', e => e.preventDefault());
      win.on('closed', () => { win = null; });
      void win.loadURL('app://ui/poetry.html');
    },
  };
}
