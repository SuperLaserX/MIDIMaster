// Zero-dependency static server for MIDIMaster.
// Web MIDI with SysEx needs a secure context; http://localhost qualifies.
// Usage: node serve.js [port]
// It also runs the link bridge (server/link/index.mjs) for instruments a page cannot reach by itself, such as
// Korg's USB link: requests under /link/, answered for this app's own pages only.
// And native MIDI (server/midi/socket.mjs): with the optional packages installed ("npm install") the pages use the
// computer's MIDI ports through this server; without them everything works as before, with the browser's Web MIDI.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLinkBridge } from './server/link/index.mjs';
import { createMidiSocket } from './server/midi/socket.mjs';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)));
const port = Number(process.argv[2] || process.env.PORT || 8020);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.md': 'text/markdown; charset=utf-8', '.wav': 'audio/wav', '.syx': 'application/octet-stream',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
};
const origins = [`http://localhost:${port}`, `http://127.0.0.1:${port}`];
const link = createLinkBridge({ origins });
const midi = createMidiSocket({ origins });

createServer(async (req, res) => {
  if (await link.node(req, res) || await midi.node(req, res)) return;
  try {
    const url = new URL(req.url, 'http://localhost');
    let path = normalize(join(root, decodeURIComponent(url.pathname)));
    if (!path.startsWith(root)) { res.writeHead(403).end('Forbidden'); return; }
    if ((await stat(path).catch(() => null))?.isDirectory()) path = join(path, 'index.html');
    const body = await readFile(path);
    res.writeHead(200, { 'Content-Type': types[extname(path).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
}).on('upgrade', midi.upgrade).listen(port, '127.0.0.1', () => {
  console.log(`MIDIMaster running at http://localhost:${port}/  (Ctrl+C to stop)`);
});
