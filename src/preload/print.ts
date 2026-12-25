import { contextBridge, ipcRenderer } from 'electron';
contextBridge.exposeInMainWorld('printJob', { content: () => ipcRenderer.invoke('print-content') as Promise<string>, ready: () => ipcRenderer.send('print-ready') });
