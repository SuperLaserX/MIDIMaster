// Native MIDI in the desktop app: the MIDI ports belong to the main process (server/midi/), and the app's own pages use
// them through electron/preload.cjs. Every call is checked here: it must come from the main frame of an app:// page, and
// hub.mjs checks what it holds. Without the MIDI module the pages use Web MIDI.
import { ipcMain } from 'electron';
import { createMidiHub, hostNow } from '../server/midi/hub.mjs';

const OPS = new Set(['status', 'clock', 'list', 'open', 'close', 'rescan']);

export function serveMidi({ ours, hub = createMidiHub() }) {
  const clients = new Map(); // webContents id -> the page's client of the hub

  const allowed = (ev) => !!ev.senderFrame && ev.senderFrame === ev.sender.mainFrame && ours(ev.senderFrame.url);

  function clientOf(wc) {
    let c = clients.get(wc.id);
    if (c) return c;
    c = hub.connect((m) => { if (!wc.isDestroyed()) wc.send('midi:event', m); });
    clients.set(wc.id, c);
    if (!wc.midiWatched) {
      wc.midiWatched = true;
      const id = wc.id;
      const end = () => { clients.get(id)?.end(); clients.delete(id); };
      wc.on('destroyed', end);
      wc.on('render-process-gone', end);
      // a reload, or another page: the ports of the page that leaves are closed
      wc.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) end(); });
    }
    return c;
  }

  ipcMain.handle('midi:call', async (ev, op, id) => {
    if (!allowed(ev) || !OPS.has(op)) return { error: 'refused', code: 'refused' };
    try {
      if (op === 'status') return { value: await hub.status() };
      if (op === 'clock') return { value: hostNow() };
      const c = clientOf(ev.sender);
      return { value: await c[op](id) };
    } catch (e) { return { error: String(e?.message || e), code: e?.code || 'failed' }; }
  });
  ipcMain.on('midi:send', (ev, id, data, at) => {
    if (!allowed(ev)) return;
    try { clientOf(ev.sender).send(id, data, at); } catch (e) { ev.sender.send('midi:event', { ev: 'senderror', id: String(id).slice(0, 200), why: String(e?.message || e) }); }
  });
}
