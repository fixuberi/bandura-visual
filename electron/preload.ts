// Runs in an isolated, sandboxed context. Exposes the narrow API the renderer may use
// (type: src/app/desktop/desktop-api.ts). Nothing from Node/Electron leaks except this object.
import { contextBridge, ipcRenderer } from 'electron';
import type { BanduraDesktopApi } from '../src/app/desktop/desktop-api';

const api: BanduraDesktopApi = {
  isDesktop: true,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  saveRecording: (fileName, wav) => ipcRenderer.invoke('recordings:save', fileName, wav),
  showRecordingsFolder: () => ipcRenderer.invoke('recordings:show-folder'),
};

contextBridge.exposeInMainWorld('banduraDesktop', api);
