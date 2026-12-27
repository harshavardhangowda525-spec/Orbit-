'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('orbit', { on: (fn) => ipcRenderer.on('ui', (_e, s) => fn(s)), do: (what) => ipcRenderer.send('ui:do', what), size: (h) => ipcRenderer.send('ui:size', h), hello: () => ipcRenderer.send('ui:hello') });
