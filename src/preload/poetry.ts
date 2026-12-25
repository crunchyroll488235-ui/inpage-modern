import { contextBridge, ipcRenderer } from 'electron';
import type { PoetryBridge } from '../main/ipc';

const call = (name: string) => (...a: unknown[]): Promise<never> => ipcRenderer.invoke(`poetry-${name}`, ...a) as Promise<never>;
const bridge: PoetryBridge = {
  quran: call('quran'), progress: call('progress'), surah: call('surah'), add: call('add'), edit: call('edit'),
  editNow: (id, p) => ipcRenderer.send('poetry-edit-now', id, p),
  setStatus: call('status'), remove: call('remove'), versions: call('versions'), setTheme: call('theme'),
  importFile: call('import'), exportSurahs: call('export'), openInEditor: call('editor'), backup: call('backup'),
  settings: () => ipcRenderer.invoke('settings'), setSettings: p => ipcRenderer.invoke('set-settings', p),
  onCommand: f => { ipcRenderer.on('poetry-command', (_e, c) => f(c)); },
};
contextBridge.exposeInMainWorld('poetry', bridge);
