import { BrowserWindow, Menu, app, dialog, ipcMain, net, protocol, session as electronSession, shell } from 'electron';
import { readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, normalize, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DocModel } from '../engine';
import { readRecovery, recoveryFile, writeRecovery, writeSafely } from './files';
import type { Command, OpenedDocument, SaveRequest, SaveResult, Settings } from './ipc';
import { buildMenu } from './menu';
import { registerPoetry } from './poetry';
import { Session } from './session';

const ROOT = join(__dirname, '..'), UI = join(ROOT, 'renderer'), ASSETS = join(ROOT, 'assets');
if (process.env.INPAGE_MODERN_DATA) app.setPath('userData', process.env.INPAGE_MODERN_DATA);
const DATA = app.getPath('userData'), RECOVERY = join(DATA, 'recovery'), BACKUPS = join(DATA, 'backups'), SETTINGS = join(DATA, 'settings.json');

app.commandLine.appendSwitch('disable-component-update');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let settings: Settings = { recent: [], nastaliqFont: null, keyboard: 'urdu', zoom: 1, reviewer: '', poetrySize: 19, poetryFont: 'nastaliq', translation: 'ur', surah: 1 };
try { settings = { ...settings, ...JSON.parse(readFileSync(SETTINGS, 'utf8')) }; } catch { /* first run */ }
let settingsQueue: Promise<unknown> = Promise.resolve();
const saveSettings = (): Promise<unknown> => (settingsQueue = settingsQueue.then(() => writeSafely(SETTINGS, JSON.stringify(settings, null, 2))).catch(() => undefined));

const sessions = new Map<number, Session>();
const closing = new Set<number>();
const printJobs = new Map<number, string>();
let quitting = false;

const windowFor = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): BrowserWindow => BrowserWindow.fromWebContents(e.sender)!;
const sessionFor = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): Session => {
  const s = sessions.get(e.sender.id);
  if (!s) throw new Error('This window has no document.');
  return s;
};
const messageOf = (e: unknown): string => {
  const err = e as NodeJS.ErrnoException;
  if (err?.code === 'EACCES' || err?.code === 'EPERM') return 'Windows did not allow writing there. Choose another folder, or close the file in other programs.';
  if (err?.code === 'ENOSPC') return 'The disk is full.';
  if (err?.code === 'ENOENT') return 'The file or folder no longer exists.';
  return err?.message ?? String(e);
};

function setTitle(w: BrowserWindow, s: Session): void { w.setTitle(`${s.dirty ? '• ' : ''}${s.name} — InPage Modern`); w.setDocumentEdited(s.dirty); }
function remember(path: string): void {
  settings.recent = [path, ...settings.recent.filter(p => p !== path)].slice(0, 10);
  app.addRecentDocument(path);
  void saveSettings();
  refreshMenu();
}
const newDocument = (): void => { createWindow(Session.blank(new Uint8Array(readFileSync(join(ASSETS, 'blank.inp'))))); };
/** The document window that commands apply to: the focused one, or the last one used when a preview has the focus. */
let lastActive: BrowserWindow | null = null;
const activeWindow = (): BrowserWindow | null => {
  const f = BrowserWindow.getFocusedWindow();
  if (f && sessions.has(f.webContents.id)) return f;
  return lastActive && !lastActive.isDestroyed() ? lastActive : null;
};
const send = (c: Command): void => { activeWindow()?.webContents.send('command', c); };
function refreshMenu(): void {
  Menu.setApplicationMenu(buildMenu({
    newDoc: newDocument, poetry: () => poetry.open(),
    open: () => void openDialog(), openRecent: p => void openPath(p), close: () => BrowserWindow.getFocusedWindow()?.close(), command: send, recent: settings.recent,
    help: topic => {
      if (topic === 'backups') void shell.openPath(DATA);
      else if (topic === 'usage') void dialog.showMessageBox({ type: 'info', title: 'Using InPage Modern', message: 'Using InPage Modern', detail: readFileSync(join(ASSETS, 'USAGE.txt'), 'utf8') });
      else void dialog.showMessageBox({ type: 'info', title: 'About', message: `InPage Modern ${app.getVersion()}`, detail: 'Urdu and Punjabi desktop publishing with native .inp support.\n\nIndependent software, not made or endorsed by the makers of InPage.\nFonts: Noto Nastaliq Urdu and Noto Naskh Arabic (SIL Open Font License).' });
    },
  }));
}

function createWindow(s: Session): BrowserWindow {
  const w = new BrowserWindow({
    width: 1280, height: 860, minWidth: 900, minHeight: 560, show: false, backgroundColor: '#ffffff', title: 'InPage Modern',
    webPreferences: { preload: join(ROOT, 'preload', 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  const id = w.webContents.id;
  sessions.set(id, s);
  setTitle(w, s);
  w.on('page-title-updated', e => e.preventDefault());
  w.on('focus', () => { lastActive = w; });
  lastActive = w;
  w.once('ready-to-show', () => w.show());
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', e => e.preventDefault());
  w.on('close', e => {
    if (closing.has(id) || !s.dirty) return;
    e.preventDefault();
    void (async () => {
      const { response } = await dialog.showMessageBox(w, { type: 'warning', message: `Save changes to “${s.name}”?`, detail: 'Your changes will be lost if you do not save them.', buttons: ['Save', "Don't Save", 'Cancel'], defaultId: 0, cancelId: 2, noLink: true });
      if (response === 0) w.webContents.send('save-and-close');
      else if (response === 1) { closing.add(id); w.close(); } else quitting = false;
    })();
  });
  w.on('closed', () => {
    sessions.delete(id); closing.delete(id);
    void rm(recoveryFile(RECOVERY, s.id), { force: true });
    if (quitting && BrowserWindow.getAllWindows().length) app.quit();
  });
  void w.loadURL('app://ui/index.html');
  return w;
}

const poetry = registerPoetry({ root: ROOT, assets: ASSETS, data: DATA, backups: BACKUPS, showDocument: s => { createWindow(s); } });

async function openDialog(): Promise<void> {
  const w = activeWindow();
  const o: Electron.OpenDialogOptions = { title: 'Open', properties: ['openFile', 'multiSelections'], filters: [{ name: 'InPage documents', extensions: ['inp', 'ipm'] }, { name: 'All files', extensions: ['*'] }] };
  const r = await (w ? dialog.showOpenDialog(w, o) : dialog.showOpenDialog(o));
  for (const p of r.filePaths) await openPath(p);
}
async function openPath(path: string): Promise<void> {
  try {
    const s = await Session.open(path);
    const idle = [...sessions].find(([, x]) => x.path === null && !x.dirty && !x.recovered);
    createWindow(s);
    remember(path);
    if (idle) BrowserWindow.getAllWindows().find(w => w.webContents.id === idle[0])?.close();
  } catch (e) {
    settings.recent = settings.recent.filter(p => p !== path);
    refreshMenu();
    await dialog.showMessageBox({ type: 'error', message: `“${basename(path)}” could not be opened.`, detail: `${messageOf(e)}\n\nThe file has not been changed.` });
  }
}

ipcMain.handle('document', (e): OpenedDocument => {
  const s = sessionFor(e);
  return { model: s.model, name: s.name, fromInp: s.original !== null, readOnlyReason: s.source.readOnlyReason, recovered: s.recovered, made: s.made };
});
ipcMain.on('app', (_e, action: string) => {
  if (action === 'new') newDocument(); else if (action === 'poetry') poetry.open(); else if (action === 'open') void openDialog();
});
ipcMain.handle('settings', () => settings);
ipcMain.handle('set-settings', async (_e, patch: Partial<Settings>) => {
  if (patch.nastaliqFont !== undefined && (patch.nastaliqFont === null || typeof patch.nastaliqFont === 'string')) settings.nastaliqFont = patch.nastaliqFont;
  if (patch.keyboard === 'urdu' || patch.keyboard === 'english') settings.keyboard = patch.keyboard;
  if (typeof patch.zoom === 'number' && patch.zoom >= 0.25 && patch.zoom <= 4) settings.zoom = patch.zoom;
  if (typeof patch.reviewer === 'string') settings.reviewer = patch.reviewer.slice(0, 80);
  if (typeof patch.poetrySize === 'number' && patch.poetrySize >= 12 && patch.poetrySize <= 40) settings.poetrySize = patch.poetrySize;
  if (patch.poetryFont === 'nastaliq' || patch.poetryFont === 'naskh') settings.poetryFont = patch.poetryFont;
  if (patch.translation === 'ur' || patch.translation === 'en' || patch.translation === 'none') settings.translation = patch.translation;
  if (Number.isInteger(patch.surah) && patch.surah! >= 1 && patch.surah! <= 114) settings.surah = patch.surah!;
  await saveSettings();
});
ipcMain.on('dirty', (e, dirty: boolean) => { const s = sessionFor(e); s.dirty = dirty; setTitle(windowFor(e), s); });
ipcMain.handle('autosave', async (e, model: DocModel) => { const s = sessionFor(e); if (s.dirty) await writeRecovery(RECOVERY, s.recovery(model)); });
ipcMain.on('close-ready', e => { closing.add(e.sender.id); windowFor(e).close(); });
ipcMain.handle('save', async (e, r: SaveRequest): Promise<SaveResult> => {
  const s = sessionFor(e), w = windowFor(e);
  let path = s.path;
  try {
    while (r.saveAs || !path || s.isProtected(path)) {
      const inp = { name: 'InPage document (.inp)', extensions: ['inp'] }, ipm = { name: 'InPage Modern document (.ipm)', extensions: ['ipm'] };
      const suggested = join(s.path ? dirname(s.path) : app.getPath('documents'), s.suggestedName);
      const pick = await dialog.showSaveDialog(w, { title: 'Save As', defaultPath: suggested, filters: s.source.readOnlyReason ? [ipm] : [inp, ipm] });
      if (pick.canceled || !pick.filePath) return { ok: false, cancelled: true };
      path = ['.inp', '.ipm'].includes(extname(pick.filePath).toLowerCase()) ? pick.filePath : `${pick.filePath}.${s.source.readOnlyReason ? 'ipm' : 'inp'}`;
      if (!s.isProtected(path)) break;
      await dialog.showMessageBox(w, { type: 'info', message: 'The original InPage file is protected.', detail: 'Choose another name. The original stays exactly as it was.' });
    }
    const done = await s.write(path, r.model, r.breaks, BACKUPS);
    await rm(recoveryFile(RECOVERY, s.id), { force: true });
    remember(path);
    setTitle(w, s);
    return { ok: true, name: s.name, ...done };
  } catch (err) {
    return { ok: false, error: messageOf(err) };
  }
});

ipcMain.handle('print-content', e => printJobs.get(e.sender.id) ?? '');
ipcMain.handle('output', async (e, kind: 'print' | 'pdf' | 'preview', html: string, page: { width: number; height: number }) => {
  const s = sessionFor(e), w = windowFor(e);
  let target = join(tmpdir(), `inpage-modern-preview-${s.id}.pdf`);
  if (kind === 'pdf') {
    const pick = await dialog.showSaveDialog(w, { title: 'Export as PDF', defaultPath: join(s.path ? dirname(s.path) : app.getPath('documents'), `${basename(s.name, extname(s.name))}.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (pick.canceled || !pick.filePath) return { ok: false };
    target = pick.filePath;
  }
  const p = new BrowserWindow({ show: false, parent: w, webPreferences: { preload: join(ROOT, 'preload', 'print.cjs'), contextIsolation: true, sandbox: true } });
  const id = p.webContents.id;
  printJobs.set(id, html);
  try {
    const ready = new Promise<void>((ok, fail) => {
      const timer = setTimeout(() => fail(new Error('The pages took too long to prepare.')), 60_000);
      p.webContents.ipc.once('print-ready', () => { clearTimeout(timer); ok(); });
    });
    await p.loadURL('app://ui/print.html');
    await ready;
    const size = { width: page.width / 72, height: page.height / 72 };
    if (kind === 'print') {
      const result = await new Promise<{ ok: boolean; message?: string }>(done => p.webContents.print({ printBackground: true, margins: { marginType: 'none' }, pageSize: { width: Math.round(size.width * 25400), height: Math.round(size.height * 25400) } },
        (ok, why) => done(ok ? { ok: true, message: 'Sent to the printer.' } : { ok: false, message: /cancel/i.test(why) ? undefined : `Printing failed: ${why}` })));
      return result;
    }
    const pdf = await p.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 }, pageSize: size });
    await writeSafely(target, pdf);
    if (kind === 'preview') {
      const v = new BrowserWindow({ width: 900, height: 900, title: `Print Preview — ${s.name}`, webPreferences: { plugins: true, sandbox: true, contextIsolation: true } });
      v.on('page-title-updated', x => x.preventDefault());
      v.setMenu(null);
      v.on('closed', () => void rm(target, { force: true }));
      await v.loadURL(pathToFileURL(target).toString());
      return { ok: true };
    }
    return { ok: true, message: `Exported: ${basename(target)}` };
  } catch (err) {
    return { ok: false, message: messageOf(err) };
  } finally {
    printJobs.delete(id);
    if (!p.isDestroyed()) p.destroy();
  }
});

async function offerRecovery(): Promise<boolean> {
  const found = await readRecovery(RECOVERY);
  if (!found.length) return false;
  const { response } = await dialog.showMessageBox({ type: 'question', message: found.length === 1 ? `Recover unsaved work in “${found[0].name}”?` : `Recover unsaved work in ${found.length} documents?`, detail: 'InPage Modern closed before this work was saved.', buttons: ['Recover', 'Discard'], defaultId: 0, cancelId: 0, noLink: true });
  let opened = false;
  for (const r of found) {
    if (response === 0) {
      try {
        const s = Session.recover(r);
        await writeRecovery(RECOVERY, s.recovery(s.model));
        createWindow(s); opened = true;
      } catch (e) { await dialog.showMessageBox({ type: 'error', message: `“${r.name}” could not be recovered.`, detail: messageOf(e) }); continue; }
    }
    await rm(recoveryFile(RECOVERY, r.id), { force: true });
  }
  return opened;
}

const documentArgs = (argv: string[]): string[] => argv.slice(1).filter(a => /\.(inp|ipm)$/i.test(a));
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    const files = documentArgs(argv);
    for (const f of files) void openPath(f);
    if (!files.length) { const w = BrowserWindow.getAllWindows()[0]; if (w?.isMinimized()) w.restore(); w?.focus(); }
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(async () => {
    protocol.handle('app', request => {
      const path = normalize(join(UI, decodeURIComponent(new URL(request.url).pathname)));
      if (!path.startsWith(UI + sep)) return new Response('Not found', { status: 404 });
      return net.fetch(pathToFileURL(path).toString());
    });
    // The app works offline: without this, Chromium downloads spelling dictionaries in the background.
    electronSession.defaultSession.setSpellCheckerDictionaryDownloadURL('app://ui/none/');
    electronSession.defaultSession.setSpellCheckerLanguages([]);
    electronSession.defaultSession.setSpellCheckerEnabled(false);
    electronSession.defaultSession.setPermissionRequestHandler((_w, permission, done) => done((permission as string) === 'local-fonts'));
    electronSession.defaultSession.setPermissionCheckHandler((_w, permission) => (permission as string) === 'local-fonts' || permission === 'clipboard-sanitized-write');
    refreshMenu();
    const recovered = await offerRecovery();
    const files = documentArgs(process.argv);
    for (const f of files) await openPath(f);
    if (!recovered && !BrowserWindow.getAllWindows().length) newDocument();
  });
}
