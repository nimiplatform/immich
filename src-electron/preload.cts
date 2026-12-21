import { installNimiElectronRuntimeBridge } from '@nimiplatform/kit/shell/electron/preload-cjs';
import { contextBridge, ipcRenderer } from 'electron';

installNimiElectronRuntimeBridge({ contextBridge, ipcRenderer });

contextBridge.exposeInMainWorld('immichNimiHost', {
  connect: (payload: { serverUrl: string; apiKey: string }) =>
    ipcRenderer.invoke('immich:connect', payload),
  disconnect: () => ipcRenderer.invoke('immich:disconnect'),
  getConnection: () => ipcRenderer.invoke('immich:get-connection'),
  getReconnectHint: () => ipcRenderer.invoke('immich:get-reconnect-hint'),
  testConnection: (payload: { serverUrl: string; apiKey: string }) =>
    ipcRenderer.invoke('immich:test-connection', payload),
});
