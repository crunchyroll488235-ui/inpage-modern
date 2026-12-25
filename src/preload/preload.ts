import { contextBridge, ipcRenderer } from 'electron';
import type { Bridge } from '../main/ipc';

const bridge: Bridge = {
  open: () => ipcRenderer.invoke('document'),
  save: r => ipcRenderer.invoke('save', r),
  autosave: m => ipcRenderer.invoke('autosave', m),
  setDirty: d => ipcRenderer.send('dirty', d),
  output: (kind, html, page) => ipcRenderer.invoke('output', kind, html, page),
  settings: () => ipcRenderer.invoke('settings'),
  setSettings: p => ipcRenderer.invoke('set-settings', p),
  app: a => ipcRenderer.send('app', a),
  closeReady: () => ipcRenderer.send('close-ready'),
  onCommand: f => { ipcRenderer.on('command', (_e, c) => f(c)); },
  onSaveAndClose: f => { ipcRenderer.on('save-and-close', () => f()); },
};
contextBridge.exposeInMainWorld('inpage', bridge);
