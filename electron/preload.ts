// Runs in an isolated, sandboxed context. Exposes the narrow API the renderer may use
// (type: src/app/desktop/desktop-api.ts). Nothing from Node/Electron leaks except this object.
import { contextBridge, ipcRenderer } from 'electron';
import type { BanduraDesktopApi, RecognizeProgress } from '../src/app/desktop/desktop-api';

const api: BanduraDesktopApi = {
  isDesktop: true,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  saveRecording: (fileName, wav) => ipcRenderer.invoke('recordings:save', fileName, wav),
  showRecordingsFolder: () => ipcRenderer.invoke('recordings:show-folder'),
  showRecordingFile: (path) => ipcRenderer.invoke('recordings:show-file', path),
  openAudioFile: (purpose) => ipcRenderer.invoke('audio:open', purpose),
  recognizeScan: () => ipcRenderer.invoke('recognize:scan'),
  cancelRecognize: () => ipcRenderer.invoke('recognize:cancel'),
  onRecognizeProgress: (listener) => {
    const handler = (_e: Electron.IpcRendererEvent, p: RecognizeProgress) => listener(p);
    ipcRenderer.on('recognize:progress', handler);
    return () => ipcRenderer.removeListener('recognize:progress', handler);
  },
};

contextBridge.exposeInMainWorld('banduraDesktop', api);
