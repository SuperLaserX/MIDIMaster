// Native MIDI for the browser version: the local server (serve.js) gives its own pages the computer's MIDI ports.
//   GET /midi/status   {native: true} or {native: false, why}: without the MIDI module the page uses Web MIDI
//   WebSocket /midi    the page's client of hub.mjs. Text frames: requests {op, n, ...} answered with {re: n, ...}, and
//                      the hub's events; binary frames: MIDI messages both ways (js/core/midi/native-wire.js)
//
// Who may connect: only pages this server itself sent out. The server listens on this computer alone (127.0.0.1), the
// Host header must be its own address (a name that merely resolves to this computer is refused), and the Origin header,
// which a browser always sends with a WebSocket and a page cannot change, must be there and be the app's own.
import { createGuard, json, refused } from '../link/index.mjs';
import { MAX_MESSAGE, decodeMidi, encodeMidi } from '../../js/core/midi/native-wire.js';
import { createMidiHub, hostNow } from './hub.mjs';

const MAX_CLIENTS = 64;

/** Why a WebSocket request is refused, or ''. */
export function socketRefusal(req, origins) {
  const allowed = origins.map((o) => o.toLowerCase());
  const { host, origin } = req.headers;
  if (!host || !allowed.includes(`http://${host}`.toLowerCase())) return 'this address is not the app\'s own';
  if (!origin || !allowed.includes(origin.toLowerCase())) return 'another origin is not served';
  const site = req.headers['sec-fetch-site'];
  if (site && site.toLowerCase() !== 'same-origin') return 'another site is not served';
  return '';
}

export function createMidiSocket({ origins, hub = createMidiHub(), loadWs = () => import('ws') }) {
  const guard = createGuard(origins);
  let wss = null;
  const state = (async () => {
    try { const { WebSocketServer } = await loadWs(); wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE + 4096, perMessageDeflate: false }); } catch { return { native: false, why: 'its packages are not installed (npm install)' }; }
    return null;
  })();
  const status = async () => (await state) || hub.status();

  /** For a node:http server: true when it answered. */
  async function node(req, res) {
    if (!/^\/midi\/status(\?|$)/.test(req.url || '')) return false;
    let response;
    try {
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
      const url = new URL(req.url, `http://${req.headers.host || 'missing.invalid'}`);
      const why = guard({ method: req.method, headers }, url);
      response = why ? refused(why) : json(200, await status());
    } catch { response = refused('the request could not be read'); }
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(await response.text());
    return true;
  }

  /** For the server's 'upgrade' event. */
  async function upgrade(req, socket, head) {
    const no = (code, text) => { socket.end(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); };
    socket.on('error', () => {});
    if (!/^\/midi(\?|$)/.test(req.url || '')) { no(404, 'Not Found'); return; }
    if (socketRefusal(req, origins)) { no(403, 'Forbidden'); return; }
    if (!(await status()).native) { no(503, 'Service Unavailable'); return; }
    if (wss.clients.size >= MAX_CLIENTS) { no(503, 'Service Unavailable'); return; }
    wss.handleUpgrade(req, socket, head, (ws) => serve(ws, hub));
  }
  return { node, upgrade, close: () => { for (const c of wss?.clients || []) c.terminate(); hub.stop(); } };
}

/** One page's WebSocket. */
function serve(ws, hub) {
  const text = (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
  const client = hub.connect((m) => {
    if (m.ev !== 'message') text(m);
    else if (ws.readyState === 1) ws.send(encodeMidi(m.id, m.time, m.data));
  });
  ws.on('close', () => client.end());
  ws.on('error', () => client.end());
  ws.on('message', async (raw, binary) => {
    if (binary) {
      const m = decodeMidi(new Uint8Array(raw)); // a copy: raw is part of a larger buffer
      if (!m) return;
      try { client.send(m.id, m.data, m.time); } catch (e) { text({ ev: 'senderror', id: m.id, why: String(e?.message || e) }); }
      return;
    }
    let m;
    try { m = JSON.parse(raw.toString()); } catch { return; }
    if (!m || typeof m !== 'object') return;
    const re = Number(m.n) || 0;
    try {
      switch (m.op) {
        case 'clock': text({ re, time: hostNow() }); break;
        case 'list': text({ re, ports: await client.list() }); break;
        case 'rescan': text({ re, ports: await client.rescan() }); break;
        case 'open': await client.open(m.id); text({ re }); break;
        case 'close': client.close(m.id); text({ re }); break;
        default: throw Object.assign(new Error('unknown request'), { code: 'refused' });
      }
    } catch (e) { text({ re, error: String(e?.message || e), code: e?.code || 'failed' }); }
  });
}
