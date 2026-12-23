// The link bridge: the app's local Node side for instruments that are reached over something a page cannot open
// by itself. A page has no TCP sockets; the two hosts of the app (serve.js and electron/main.mjs) call this module,
// and the page uses fetch('/link/...') in both. A static web host has no bridge: /link/status is missing there and
// the page shows the link functions as unavailable.
//
//   const bridge = createLinkBridge({ origins: ['http://localhost:8020', 'http://127.0.0.1:8020'] });
//   bridge.handle(request)   -> Response, or null when the request is not for /link/ (Electron's protocol.handle)
//   bridge.node(req, res)    -> true when it answered (a node:http server; false: serve the file as before)
//   bridge.close()           closes every connection
//
// This file holds what every link shares: who may ask (below), /link/status and the routing. The links themselves:
//   korg.mjs   Korg's instruments on their USB network function (opsix first). docs/devices/korg-opsix-link.md
//
// Who may ask. The bridge is for the app's own pages only, so that no other page open in the browser can use it:
//   - the request must be addressed to the app's own origin (the Host header: a name that merely resolves to this
//     computer is refused);
//   - an Origin header, when the browser sends one, must be the app's own, and Sec-Fetch-Site must be same-origin;
//   - every request carries the header X-MIDIMaster: 1, which a page of another origin cannot send without asking
//     first (a preflight), and the bridge never grants that: it sends no Access-Control-Allow-* header at all;
//   - only GET and POST; a POST body is JSON (Content-Type: application/json) of at most 1 MB.
import { createKorgBridge } from './korg.mjs';

export const HEADER = 'x-midimaster';
export const MAX_BODY = 1 << 20;

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
/** A JSON answer. */
export const json = (status, body) => new Response(JSON.stringify(body), { status, headers: HEADERS });
export const refused = (why) => json(403, { ok: false, error: 'refused', why });
export const badRequest = (why) => json(400, { ok: false, error: 'bad-request', why });

const originOf = (url) => `${url.protocol}//${url.host}`.toLowerCase();   // URL.origin is "null" for app://

/** (request, url) => why this request is not from one of the app's own pages, or '' when it is. */
export function createGuard(origins) {
  const allowed = new Set(origins.map((o) => String(o).toLowerCase().replace(/\/+$/, '')));
  return (request, url) => {
    if (!allowed.has(originOf(url))) return 'this address is not the app\'s own';
    const origin = request.headers.get('origin');
    if (origin !== null && !allowed.has(origin.toLowerCase())) return 'requests from another origin are not served';
    const site = request.headers.get('sec-fetch-site');
    if (site !== null && site.toLowerCase() !== 'same-origin') return 'requests from another site are not served';
    if (request.headers.get(HEADER) !== '1') return 'the X-MIDIMaster header is missing';
    if (request.method !== 'GET' && request.method !== 'POST') return 'only GET and POST';
    if (request.method === 'POST' && !/^application\/json\s*(;|$)/i.test(request.headers.get('content-type') || '')) return 'a POST needs Content-Type: application/json';
    return '';
  };
}

/**
 * origins: the app's own origins, e.g. ['http://localhost:8020'] or ['app://midimaster'].
 * links: the links to serve (default: all); tests pass their own.
 */
export function createLinkBridge({ origins = [], links } = {}) {
  const notOurs = createGuard(origins);
  const list = links || [createKorgBridge()];
  const byId = new Map(list.map((l) => [l.id, l]));

  async function handle(request) {
    let url;
    try { url = new URL(request.url); } catch { return null; }
    if (url.pathname !== '/link' && !url.pathname.startsWith('/link/')) return null;
    try {
      const why = notOurs(request, url);
      if (why) return refused(why);
      const parts = url.pathname.split('/').filter(Boolean);            // ['link', <link id>, <action>]
      if (parts.length === 2 && parts[1] === 'status' && request.method === 'GET') {
        const status = { ok: true, bridge: 1, devices: list.map((l) => l.id) };
        for (const l of list) if (l.describe) status[l.id] = l.describe();
        return json(200, status);
      }
      const link = parts.length === 3 ? byId.get(parts[1]) : null;
      if (!link) return json(404, { ok: false, error: 'not-found' });
      let body = null;
      if (request.method === 'POST') {
        if (Number(request.headers.get('content-length') || 0) > MAX_BODY) return badRequest('the request is too large');
        const text = await request.text();
        if (text.length > MAX_BODY) return badRequest('the request is too large');
        try { body = JSON.parse(text); } catch { return badRequest('the request is not JSON'); }
        if (body === null || typeof body !== 'object' || Array.isArray(body)) return badRequest('the request must be a JSON object');
      }
      const answer = await link.handle({ action: parts[2], method: request.method, url, body });   // {status, body}, or a Response (a stream)
      if (!answer) return json(404, { ok: false, error: 'not-found' });
      return answer instanceof Response ? answer : json(answer.status, answer.body);
    } catch (e) {
      return json(500, { ok: false, error: 'bridge', why: String(e?.message || e) });
    }
  }

  /** For a node:http server. Answers /link/ requests (true); anything else is left to the caller (false). */
  async function node(req, res) {
    if (!/^\/link(\/|\?|$)/.test(req.url || '')) return false;
    let response;
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'missing.invalid'}`);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
      let body;
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const chunks = [];
        let size = 0;
        for await (const c of req) { size += c.length; if (size > MAX_BODY) break; chunks.push(c); }
        if (size > MAX_BODY) { response = badRequest('the request is too large'); req.destroy(); }
        else { body = Buffer.concat(chunks); headers.delete('content-length'); }
      }
      response ||= await handle(new Request(url, { method: req.method, headers, body }));
    } catch {
      response = badRequest('the request could not be read');
    }
    response ||= json(404, { ok: false, error: 'not-found' });
    try {
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (!response.body) { res.end(); return true; }
      res.flushHeaders();
      const reader = response.body.getReader();
      res.on('close', () => { reader.cancel().catch(() => {}); });          // the page left: stop the stream
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(value);
      }
      res.end();
    } catch { try { res.destroy(); } catch { /* gone */ } }
    return true;
  }

  return { handle, node, close: () => { for (const l of list) l.close?.(); } };
}
