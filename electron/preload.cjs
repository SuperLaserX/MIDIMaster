// What the desktop app's own pages get beside the web: the computer's MIDI ports (electron/midi.mjs), nothing else.
const { contextBridge, ipcRenderer } = require('electron');

if (location.protocol === 'app:' && location.host === 'midimaster') {
  // {value}, or {error, code} (an Error's own fields would not cross the bridge): js/core/midi/native.js reads both
  const call = (op, id) => ipcRenderer.invoke('midi:call', op, id);
  contextBridge.exposeInMainWorld('midimasterMidi', {
    status: () => call('status'),
    clock: () => call('clock'),
    list: () => call('list'),
    open: (id) => call('open', String(id)),
    close: (id) => call('close', String(id)),
    rescan: () => call('rescan'),
    send: (id, data, at) => ipcRenderer.send('midi:send', String(id), data, Number(at) || 0),
    onMessage: (fn) => { ipcRenderer.on('midi:event', (_ev, m) => fn(m)); },
  });
}
