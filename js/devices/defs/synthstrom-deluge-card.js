// Synthstrom Deluge: its SD card in the editor, in a card reader (or a copy of it) or in the unit, whose community firmware reads and writes card files
// over USB or MIDI (SysEx F0 00 21 7B 01 04 <number> {json} [00 data] F7, answers 05). Used here: folders, read, write. Never: delete, rename, format, update.
// A card is { label, unit (over MIDI), dir(path) -> [{ name, dir, size }], read(path), write(path, bytes), frames?(path) }. docs/devices/synthstrom-deluge.md.
import { wavFrames } from './1010music-card.js';

export const FOLDERS = { synth: 'SYNTHS', kit: 'KITS', song: 'SONGS' };
const HEAD = [0xf0, 0x00, 0x21, 0x7b, 0x01], ASK = 4, ANSWER = 5, enc = new TextEncoder(), dec = new TextDecoder();
const byName = (a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
export const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// ---------------------------------------------------------------- the messages
/** 8-bit data in 7-bit bytes: before every seven of them their high bits, the first in bit 0. */
export function pack(b) { const o = []; for (let i = 0; i < b.length; i += 7) { const p = b.subarray(i, i + 7); o.push(p.reduce((a, x, k) => a | ((x >> 7) << k), 0), ...p.map((x) => x & 127)); } return Uint8Array.from(o); }
export function unpack(b) { const o = []; for (let i = 0; i < b.length; i += 8) for (let k = 1; k < 8 && i + k < b.length; k++) o.push(b[i + k] | (((b[i] >> (k - 1)) & 1) << 7)); return Uint8Array.from(o); }
export const message = (kind, no, o, data = null) => Uint8Array.from([...HEAD, kind, no, ...enc.encode(JSON.stringify(o).replace(/[^ -~]/g, '?')), ...(data ? [0, ...pack(data)] : []), 0xf7]);
/** { kind, no, what, body, data } of a file message, else null. */
export function parse(raw) {
  if (raw.length < 9 || HEAD.some((x, i) => raw[i] !== x) || (raw[5] !== ASK && raw[5] !== ANSWER)) return null;
  const end = raw.at(-1) === 0xf7 ? raw.length - 1 : raw.length, zero = raw.indexOf(0, 7), cut = zero < 0 || zero > end ? end : zero;
  try { const o = JSON.parse(dec.decode(Uint8Array.from(raw.slice(7, cut)))), [what] = Object.keys(o); return { kind: raw[5], no: raw[6], what: what.replace(/^\^/, ''), body: o[what] ?? {}, data: cut < end ? unpack(Uint8Array.from(raw.slice(cut + 1, end))) : null }; } catch { return null; }
}
// Its MIDI sockets hold 1024 bytes of a message each way: a longer answer arrives without its start.
const WRITE = 512, READ = 512, LINES = 6;
const WHY = { 1: 'the card has an error', 3: 'there is no card in the unit', 4: 'no such file', 5: 'no such folder', 7: 'the card is full', 10: 'the card is write-protected' };
const check = (a, path) => { if (a.body.err) throw new Error(`${path}: ${WHY[a.body.err] ?? `the Deluge gives error ${a.body.err}`}.`); return a.body; };

/** The card in the unit. ask(bytes, match) sends and gives the answer's bytes. */
export function unitCard(ask, { onProgress = () => {}, stop = () => false } = {}) {
  let no = 0;
  const call = async (what, body, data) => {
    no = (no % 7) + 1; const mine = no;
    const raw = await ask(message(ASK, mine, { [what]: body }, data), (r) => { const m = parse(r); return !!m && m.kind === ANSWER && m.no === mine && m.what === what; });
    return parse(raw);
  };
  const top = (p) => { if (/[^ -~]/.test(p)) throw new Error(`${p}: the Deluge takes no names with these letters over MIDI. Use a card reader.`); return `/${p}`; };
  const halt = () => { if (stop()) { const e = new Error('Stopped'); e.cancelled = true; throw e; } };
  const card = {
    label: 'Card in the Deluge', unit: true, onProgress,
    async dir(path) {
      const out = []; let lines = LINES, at = 0, missed = 0;
      for (;;) {
        halt(); let r;
        try { r = (await call('dir', { path: top(path), offset: at, lines })).body; missed = 0; } catch (err) { // a very long name, or one with letters that MIDI cannot carry
          if (err?.cancelled) throw err; if (lines > 1) { lines = 1; continue; } if (++missed > 2) throw err; card.unread = true; at++; continue;
        }
        if (r.err === 5 || r.err === 4) return out; check({ body: r }, path);
        const l = r.list ?? []; out.push(...l.map((x) => ({ name: x.name, dir: !!(x.attr & 0x10), size: x.size }))); at += l.length;
        if (l.length < lines) return out;
      }
    },
    async read(path) {
      const o = check(await call('open', { path: top(path), write: 0 }), path), out = new Uint8Array(o.size);
      try {
        for (let at = 0; at < o.size;) {
          halt(); const r = await call('read', { fid: o.fid, addr: at, size: Math.min(READ, o.size - at) }); check(r, path);
          if (!r.data?.length) throw new Error(`${path}: the Deluge stopped reading. Try again.`);
          out.set(r.data.subarray(0, o.size - at), at); at += r.data.length; card.onProgress(path, at, o.size);
        }
      } finally { await call('close', { fid: o.fid }).catch(() => {}); }
      return out;
    },
    async write(path, bytes) { // (once begun it is not stopped: half a file is worse)
      const o = check(await call('open', { path: top(path), write: 1 }), path); let err = null;
      try { for (let at = 0; at < bytes.length; at += WRITE) { const p = bytes.subarray(at, at + WRITE), r = check(await call('write', { fid: o.fid, addr: at, size: p.length }, p), path); if (r.size !== undefined && r.size !== p.length) throw new Error(`${path}: the card did not take all of it.`); card.onProgress(path, at + p.length, bytes.length); } } catch (e) { err = e; }
      const c = await call('close', { fid: o.fid }).catch((e) => { throw err ?? e; }); if (err) throw err; check(c, path);
    },
  };
  return card;
}

/** The card in a folder the user chose. */
export function folderCard(root) {
  const at = async (path, create = false) => { let d = root; for (const p of path.split('/').filter(Boolean)) { let next = null; for await (const [n, x] of d.entries()) if (x.kind === 'directory' && n.toLowerCase() === p.toLowerCase()) next = x; if (!next) { if (!create) return null; next = await d.getDirectoryHandle(p, { create: true }); } d = next; } return d; };
  const cut = (path) => { const i = path.lastIndexOf('/'); return [path.slice(0, Math.max(0, i)), path.slice(i + 1)]; };
  const file = async (path) => { const [dir, name] = cut(path), d = await at(dir); if (d) for await (const [n, x] of d.entries()) if (x.kind === 'file' && n.toLowerCase() === name.toLowerCase()) return (await x.getFile()); throw new Error(`${path} is not on the card.`); };
  return {
    label: root.name, unit: false, folder: root,
    async dir(path) { const d = await at(path), out = []; if (d) for await (const [n, x] of d.entries()) out.push({ name: n, dir: x.kind === 'directory' }); return out; },
    read: async (path) => new Uint8Array(await (await file(path)).arrayBuffer()),
    async write(path, bytes) { const [dir, name] = cut(path), d = await at(dir, true); let real = name; for await (const [n, x] of d.entries()) if (x.kind === 'file' && n.toLowerCase() === name.toLowerCase()) real = n; const f = await d.getFileHandle(real, { create: true }), w = await f.createWritable(); await w.write(bytes); await w.close(); },
    frames: async (path) => wavFrames(await file(path)),
  };
}
/** A card in memory (demo mode, tests): { path: bytes }. frames: { path: length of a WAV file }. */
export function memoryCard(files, frames = {}, label = 'Demo card') {
  return {
    label, unit: false, files,
    async dir(path) { const pre = path ? `${path}/` : '', out = new Map(); for (const [f, b] of [...Object.entries(files), ...Object.keys(frames).map((f) => [f, null])]) if (f.startsWith(pre)) { const rest = f.slice(pre.length), i = rest.indexOf('/'); out.set(i < 0 ? rest : rest.slice(0, i), { name: i < 0 ? rest : rest.slice(0, i), dir: i >= 0, size: b?.length ?? 0 }); } return [...out.values()]; },
    async read(path) { if (!files[path]) throw new Error(`${path} is not on the card.`); return Uint8Array.from(files[path]); },
    async write(path, bytes) { files[path] = Uint8Array.from(bytes); },
    frames: async (path) => frames[path] ?? 0,
  };
}

// ---------------------------------------------------------------- what is on it
const hidden = (n) => n.startsWith('.') || n === 'System Volume Information';
/** Every file under a folder whose name fits, by path from the card's top. */
export async function walk(card, folder, fits, onFile = () => {}) {
  const out = [], todo = [folder];
  while (todo.length) { const d = todo.shift(); for (const x of (await card.dir(d)).sort((a, b) => byName(a.name, b.name))) { if (hidden(x.name)) continue; const p = d ? `${d}/${x.name}` : x.name; if (x.dir) todo.push(p); else if (fits(x.name)) { out.push(p); await onFile(p, out.length); } } }
  return out;
}
/** Lists the synths, kits and songs; WAV files at once from a folder, over MIDI only when asked for (it takes time). */
export async function index(card, { waves = !card.unit, onProgress = () => {} } = {}) {
  card.list ??= {}; const xml = (n) => /\.xml$/i.test(n);
  for (const [kind, folder] of Object.entries(FOLDERS)) card.list[kind] = await walk(card, folder, xml, (p, n) => onProgress(`${folder}: ${n}`));
  if (waves) await indexWaves(card, onProgress);
  card.waves ??= []; return card;
}
export async function indexWaves(card, onProgress = () => {}) {
  const found = await walk(card, 'SAMPLES', (n) => /\.(wav|aiff?)$/i.test(n), (p, n) => { if (n % 25 === 0) onProgress(`SAMPLES: ${n}`); });
  card.waves = []; for (const path of found) card.waves.push({ path, frames: card.frames ? await card.frames(path) : 0 });
  card.wavesKnown = true; return card.waves;
}
export const split = (path) => { const p = path.replace(/\.xml$/i, '').split('/'); return { name: p.pop(), folder: p.join('/') }; };
/** Folders a synth, kit or song can be saved into: the main one and those under it. */
export const foldersOf = (card, kind) => [...new Set([FOLDERS[kind], ...(card.list?.[kind] ?? []).map((p) => split(p).folder)])].sort(byName);

/** What a file name on the card can hold. */
export const NAME_CHARS = (c) => c >= 32 && c < 127 && !'"*/:<>?\\|&'.includes(String.fromCharCode(c));
export const cleanName = (t) => [...String(t)].filter((c) => NAME_CHARS(c.charCodeAt(0))).join('').trim().replace(/[. ]+$/, '').slice(0, 60);
/** Write a file and read it back. What it replaces is kept for Put back. gives { path, replaced } */
export async function save(card, kind, folder, name, bytes) {
  const list = card.list[kind], want = `${folder}/${name}.XML`, old = list.find((p) => p.toLowerCase() === want.toLowerCase()), path = old ?? want, before = old ? await card.read(old) : null;
  if (before) card.before = { path, bytes: before };
  await card.write(path, bytes);
  if (!same(await card.read(path), bytes)) throw new Error(`${path} read back from the card is not what was written. Save it again before you use the card.`);
  if (!old) { list.push(path); list.sort(byName); }
  return { path, replaced: !!old };
}
export async function putBack(card) {
  const b = card.before; if (!b) return null; await card.write(b.path, b.bytes);
  if (!same(await card.read(b.path), b.bytes)) throw new Error(`${b.path} read back from the card is not what was written.`);
  card.before = null; return b.path;
}

// ---------------------------------------------------------------- the unit's side, for demo mode and tests
/** Answers file messages from a card in memory, as the unit does. */
export function answerFiles(card, st = { open: new Map(), next: 1 }) {
  const NO_FILE = 4;
  return (raw) => {
    const m = parse(raw); if (!m || m.kind !== ASK) return null;
    const b = m.body, path = String(b.path ?? '').replace(/^\//, ''), say = (body, data) => [message(ANSWER, m.no, { [`^${m.what}`]: body }, data)], f = st.open.get(b.fid);
    if (m.what === 'dir') { const pre = path ? `${path}/` : '', seen = new Map(); for (const [k, v] of Object.entries(card.files)) if (k.startsWith(pre)) { const [n, ...more] = k.slice(pre.length).split('/'); seen.set(n, { name: n, size: more.length ? 0 : v.length, date: 0, time: 0, attr: more.length ? 0x10 : 0x20 }); } return say({ list: [...seen.values()].slice(b.offset ?? 0, (b.offset ?? 0) + Math.min(25, b.lines ?? 20)), err: 0 }); }
    if (m.what === 'open') { const have = card.files[path]; if (!b.write && !have) return say({ fid: 0, size: 0, err: NO_FILE }); const fid = st.next++; st.open.set(fid, { path, write: !!b.write, bytes: b.write ? [] : have }); return say({ fid, size: b.write ? 0 : have.length, err: 0 }); }
    if (m.what === 'read' && f) { const d = f.bytes.slice(b.addr, b.addr + Math.min(READ, b.size)); return say({ fid: b.fid, addr: b.addr, size: d.length, err: 0 }, Uint8Array.from(d)); }
    if (m.what === 'write' && f && raw.length <= 1024) { m.data.forEach((x, i) => { f.bytes[b.addr + i] = x; }); return say({ fid: b.fid, addr: b.addr, size: b.size, err: 0 }); }
    if (m.what === 'close' && f) { if (f.write) card.files[f.path] = Uint8Array.from(f.bytes); st.open.delete(b.fid); return say({ fid: b.fid, err: 0 }); }
    return say({ err: 9 });
  };
}
