// Blast Beats: its microSD card (in a card reader, or a ZIP copy of it) in the editor. Songs, kits, delays, the chain and the recorded
// movements are files there; MIDI does not carry them. A store writes the files at once, reads them back and keeps the old ones.
import { h, clear, toast, confirmDialog, formDialog, shortNote, pickFiles, downloadBlob, safeFileName } from '../../core/ui/dom.js';
import { readZip, isZip } from '../../core/disk/zip.js';
import { BytesSource } from '../../core/disk/source.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import * as D from './twisted-electrons-blast-beats-data.js';
import { demoFiles } from './twisted-electrons-blast-beats-sim.js';

const { upTo } = D, BANKS = 10, SONGS = 16;
export const KIND = 'blastbeats-song', songName = (b, s) => `Bank ${b + 1}, song ${s + 1}`, songDir = (b, s) => `SONGS/BANK${b + 1}/SONG${s + 1}`;
const NAME = /^(PAT[DS]([1-9]|1[0-6])|NUDG([1-9]|1[0-6])|AUTO|CHAIN)\.BB$/i, KIT_NAME = /^(DRUM|SYNT)([1-9]|10)\.BB$/i;

// ------------------------------------------------------------------ the two kinds of card: { label, names(dir) -> [name] or null, read(path) -> bytes or null, write(path, bytes) }
/** A card in memory: a ZIP copy, the demo, the tests. files: Map path -> bytes. */
export const memoryCard = (files, label = 'Copy of a card') => {
  const key = (p) => [...files.keys()].find((k) => k.toLowerCase() === p.toLowerCase()) ?? p;
  return { label, files, memory: true, async names(dir) { const at = `${dir}/`.toLowerCase(), out = new Set(); for (const k of files.keys()) if (k.toLowerCase().startsWith(at)) out.add(k.slice(at.length).split('/')[0]); return out.size ? [...out] : null; }, async read(p) { const b = files.get(key(p)); return b ? Uint8Array.from(b) : null; }, async write(p, b) { files.set(key(p), Uint8Array.from(b)); } };
};
export function folderCard(root) {
  const entry = async (dir, name) => { for await (const [n, x] of dir.entries()) if (n.toLowerCase() === name.toLowerCase()) return x; return null; };
  const walk = async (path, create = false) => { let dir = root; for (const part of path.split('/').filter(Boolean)) { const x = await entry(dir, part); if (x?.kind === 'directory') dir = x; else if (create && !x) dir = await dir.getDirectoryHandle(part, { create: true }); else return null; } return dir; };
  const cut = (p) => [p.slice(0, p.lastIndexOf('/')), p.slice(p.lastIndexOf('/') + 1)];
  return {
    label: root.name || 'SD card', async names(path) { const dir = await walk(path); if (!dir) return null; const out = []; for await (const [n] of dir.entries()) out.push(n); return out; },
    async read(path) { const [d, n] = cut(path), dir = await walk(d), x = dir && await entry(dir, n); return x?.kind === 'file' ? new Uint8Array(await (await x.getFile()).arrayBuffer()) : null; },
    async write(path, bytes) { const [d, n] = cut(path), dir = await walk(d, true), x = await entry(dir, n), f = x ?? await dir.getFileHandle(n, { create: true }), w = await f.createWritable(); await w.write(bytes); await w.close(); },
  };
}

// ------------------------------------------------------------------ what is open
const states = new WeakMap(); // editor -> { card, bank, song, songs, own, kept, before }
export const stateOf = (g) => { let s = states.get(g); if (!s) { s = { card: null, bank: 0, song: 0, songs: [], own: false, kept: new Set(), before: null }; states.set(g, s); if (g.demo) { s.card = memoryCard(demoFiles(), 'Demo card'); s.songs = ['0:0']; } } return s; };
const need = (g) => { const s = stateOf(g); if (!s.card) throw new Error('Open the card first (Card page).'); return s; };
const changed = (g) => g.emit?.('blastbeats-card');
export async function setCard(g, card) {
  const s = stateOf(g), songs = []; for (const b of upTo(BANKS)) for (const n of (await card.names(`SONGS/BANK${b + 1}`)) ?? []) { const m = /^SONG([1-9]|1[0-6])$/i.exec(n); if (m) songs.push(`${b}:${m[1] - 1}`); }
  if (!songs.length && !(await card.names('KITS'))) throw new Error('No SONGS or KITS folder in there. Select the card of the Blast Beats itself, or a copy of the whole card.');
  Object.assign(s, { card, songs, kept: new Set(), before: null }); const first = songs[0]?.split(':').map(Number) ?? [0, 0]; await openSong(g, ...first); return s;
}
export async function openSong(g, bank, song) { const s = need(g); Object.assign(s, { bank, song }); s.own = !!(await s.card.names(`${songDir(bank, song)}/KITS`)); changed(g); return s; }
/** Song kits come first; the unit takes a kit that is missing there from the KITS folder of the card. */
const kitPath = (s, own, v, name) => `${own ? `${songDir(s.bank, s.song)}/` : ''}KITS/BANK${v + 1}/${name}`;
const kitFile = (kind, k) => `${kind}${k + 1}.BB`;
export async function readKit(g, kind, v, k) {
  const s = need(g), name = kitFile(kind, k), b = (s.own && await s.card.read(kitPath(s, true, v, name))) || await s.card.read(kitPath(s, false, v, name));
  if (!b) throw new Error(`${name} of variation ${v + 1} is not on the card.`); if (b.length !== D.sizeOf(name)) throw new Error(`${name} has another length than the unit writes.`); return D.nibbles(b);
}
const songFiles = async (s) => { const out = {}; for (const n of ['AUTO.BB', 'CHAIN.BB']) out[n] = await s.card.read(`${songDir(s.bank, s.song)}/${n}`); return out; };
export async function readPattern(g, n) {
  const s = need(g), [patd, pats, nudg] = await Promise.all(D.PATTERN_FILES(n).map((x) => s.card.read(`${songDir(s.bank, s.song)}/${x}`))), f = await songFiles(s);
  if (!patd && !pats) throw new Error(`${D.PATTERN_NAMES[n]} of ${songName(s.bank, s.song).toLowerCase()} is not on the card.`); return D.readPattern({ patd, pats, nudg, auto: f['AUTO.BB'] }, n);
}
export async function readSong(g) { const s = need(g), f = await songFiles(s); if (!f['AUTO.BB'] && !f['CHAIN.BB']) throw new Error(`${songName(s.bank, s.song)} is not on the card.`); return D.readSong(f['AUTO.BB'], f['CHAIN.BB']); }

// ------------------------------------------------------------------ writing
/** Every file of the open song, with its own kits, as a list; global: with the kits of the card too. */
export async function songList(g, global = true) {
  const s = need(g), out = [], take = async (dir, test) => { for (const n of (await s.card.names(dir)) ?? []) if (test.test(n)) { const b = await s.card.read(`${dir}/${n}`); if (b) out.push({ name: `${dir}/${n}`, bytes: b }); } };
  await take(songDir(s.bank, s.song), NAME); for (const v of upTo(D.VARIATIONS)) { if (s.own) await take(`${songDir(s.bank, s.song)}/KITS/BANK${v + 1}`, KIT_NAME); if (global) await take(`KITS/BANK${v + 1}`, KIT_NAME); } return out;
}
async function keepSong(g, s) {
  const key = `${s.bank}:${s.song}`; if (s.kept.has(key)) return; const list = await songList(g);
  if (list.length) await g.host.library.put({ device: g.entry.id, name: `${songName(s.bank, s.song)} before changes, ${new Date().toLocaleString()}`, bytes: zipBytes(list), kind: KIND, notes: `${list.length} files of the card` }); s.kept.add(key);
}
/** Writes files, reads each back and keeps what they replace for Put back. files: [path, bytes]. */
export async function writeFiles(g, files) {
  const s = need(g); await keepSong(g, s); const before = [];
  for (const [path, bytes] of files) {
    const old = await s.card.read(path); if (old && D.equal(old, bytes)) continue; before.push([path, old]); s.before = before; await s.card.write(path, bytes); const is = await s.card.read(path);
    if (!is || !D.equal(is, bytes)) { changed(g); throw new Error(`${path} on the card is not what was written. Write it again, or use Put back, before you take the card out.`); }
  } const key = `${s.bank}:${s.song}`; if (!s.songs.includes(key) && files.some(([p]) => p.startsWith('SONGS/'))) s.songs.push(key); changed(g); return before.length;
}
export async function storeKit(g, kind, v, k, bytes) { const s = need(g), name = kitFile(kind, k); return writeFiles(g, [[kitPath(s, s.own, v, name), D.nibbles(bytes)]]); }
export async function storePattern(g, n, d) { const s = need(g), f = await songFiles(s), w = D.writePattern(d, n, f['AUTO.BB'] ?? undefined), dir = songDir(s.bank, s.song), [a, b, c] = D.PATTERN_FILES(n); return writeFiles(g, [[`${dir}/${a}`, w.patd], [`${dir}/${b}`, w.pats], [`${dir}/${c}`, w.nudg], [`${dir}/AUTO.BB`, w.auto]]); }
export async function storeSong(g, d) { const s = need(g), f = await songFiles(s), w = D.writeSong(d, f['AUTO.BB'] ?? undefined), dir = songDir(s.bank, s.song); return writeFiles(g, [[`${dir}/AUTO.BB`, w.auto], [`${dir}/CHAIN.BB`, w.chain]]); }
export async function putBack(g) {
  const s = need(g), list = s.before ?? []; let n = 0; for (const [path, old] of list) if (old) { await s.card.write(path, old); const is = await s.card.read(path); if (!is || !D.equal(is, old)) throw new Error(`${path} on the card is not what was written.`); n++; } s.before = null; changed(g); return n;
}

// ------------------------------------------------------------------ copies: a ZIP with the names of the card
/** The files of a ZIP that this app wrote (not compressed), at once: { path: bytes }, or null. */
export function unzip(b) {
  if (!isZip(b)) return null; const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = new Map(); let p = 0;
  while (p + 30 <= b.length && v.getUint32(p, true) === 0x04034b50) { const n = v.getUint32(p + 18, true), at = p + 30 + v.getUint16(p + 26, true) + v.getUint16(p + 28, true); if (v.getUint16(p + 8, true) || v.getUint16(p + 6, true) & 8 || at + n > b.length) return null; out.set(new TextDecoder().decode(b.subarray(p + 30, p + 30 + v.getUint16(p + 26, true))), b.slice(at, at + n)); p = at + n; } return out;
}
/** Only what belongs to the unit, under its SONGS and KITS folders, wherever they are in the archive. */
const ofCard = (list) => { const out = new Map(); for (const [name, bytes] of list) { const m = /(?:^|\/)((?:SONGS\/BANK\d+\/SONG\d+\/(?:KITS\/BANK[1-4]\/)?|KITS\/BANK[1-4]\/)([^/]+))$/i.exec(name); if (m && (NAME.test(m[2]) || KIT_NAME.test(m[2]))) out.set(m[1], bytes); } return out; };
export async function openCopy(bytes) { let files = unzip(bytes); if (!files) { files = new Map(); const z = await readZip(new BytesSource(bytes)); for (const e of z.entries) if (!e.dir && /\.BB$/i.test(e.name) && e.size <= D.AUTO) files.set(e.name, await z.read(e)); } const out = ofCard(files); if (!out.size) throw new Error('No files of a Blast Beats card in this ZIP.'); return out; }
const songsIn = (files) => [...new Set([...files.keys()].map((p) => /^SONGS\/BANK(\d+)\/SONG(\d+)\//i.exec(p)).filter(Boolean).map((m) => `${m[1] - 1}:${m[2] - 1}`))];
export async function writeCopy(g, bytes, { form = formDialog } = {}) {
  const s = need(g), files = await openCopy(bytes), from = songsIn(files); if (!from.length) throw new Error('No song in this copy.');
  const kits = [...files.keys()].some((p) => /^KITS\//i.test(p)), named = (k) => songName(...k.split(':').map(Number));
  const r = await form('Write the song to the card', [{ key: 'from', label: 'Song of the copy', type: 'select', value: from[0], options: from.map((k) => ({ value: k, label: named(k) })) }, { key: 'to', label: 'Place on the card', type: 'select', value: from[0], options: upTo(BANKS).flatMap((b) => upTo(SONGS).map((n) => ({ value: `${b}:${n}`, label: `${songName(b, n)}${s.songs.includes(`${b}:${n}`) ? ' (replace)' : ''}` }))) }, { key: 'kits', label: 'Kits', type: 'select', value: 'song', options: [{ value: 'song', label: 'Kits of this song only' }, ...(kits ? [{ value: 'all', label: 'Also the shared kits of the card' }] : [])] }]);
  if (!r) return null; const [fb, fs] = r.from.split(':').map(Number), [tb, ts] = r.to.split(':').map(Number), dir = `${songDir(fb, fs)}/`.toLowerCase(), list = []; await openSong(g, tb, ts);
  for (const [p, b] of files) if (p.toLowerCase().startsWith(dir)) list.push([`${songDir(tb, ts)}/${p.slice(dir.length)}`, b]); else if (r.kits === 'all' && /^KITS\//i.test(p)) list.push([p, b]);
  const n = await writeFiles(g, list); await openSong(g, tb, ts); return n;
}
export async function completeDump(g) {
  const s = stateOf(g); if (!s.card) { toast('Open the card first (Card page). The unit does not send its songs and kits over MIDI.', 'warn', 6000); return null; }
  const list = await songList(g); if (!list.length) { toast('Nothing on the card at this song.', 'warn'); return null; }
  await g.host.library.put({ device: g.entry.id, name: `${songName(s.bank, s.song)}, ${new Date().toLocaleString()}`, bytes: zipBytes(list), kind: KIND, notes: `${list.length} files: the song and its kits` }); toast(`${songName(s.bank, s.song)} and its kits are in the Branch Library.`, 'good', 3000); return list.length;
}
const kitPatches = (files) => [...files].flatMap(([p, b]) => { const m = /(?:^|\/)KITS\/BANK(\d)\/(DRUM|SYNT)(\d+)\.BB$/i.exec(p); return m ? kitParts(m[2], b, `Kit ${m[3]}.${m[1]}`) : []; });
function kitParts(kind, b, name) { if (b.length !== D.sizeOf(`${kind}1.BB`)) return []; const d = D.nibbles(b); return /^DRUM$/i.test(kind) ? [{ object: 'drums', name, data: d }] : upTo(4).map((s) => ({ object: 'synth', name: `${name} Synth ${s + 1}`, data: D.sound(d.subarray(D.SYNTH * s), s) })); }

export const FILES = [{
  kind: KIND, label: 'Blast Beats songs', accept: '.zip', ext: '.zip', identify: (b, file) => { const x = unzip(b), files = x && ofCard(x); if (x ? !files.size : !isZip(b)) return null; return { name: String(file ?? '').replace(/\.zip$/i, ''), notes: files ? `${files.size} files of the card` : 'A ZIP copy of a card' }; },
  patches: async (b) => kitPatches(await openCopy(b)),
  actions: [
    { label: 'Open', title: 'As a copy of a card, on the Card page. Nothing is written', run: async (api, e) => { await setCard(api.g, memoryCard(await openCopy(Uint8Array.from(e.bytes)), e.name || 'Copy of a card')); toast('The copy is open on the Card page.', 'good', 3000); } },
    { label: 'Write to the card...', title: 'Into the card that is open on the Card page, after a choice of the place', run: async (api, e) => { const n = await writeCopy(api.g, Uint8Array.from(e.bytes)); if (n !== null) toast(`${n} files written and read back.`, 'good', 4000); } },
  ],
}, {
  kind: 'blastbeats-kit', label: 'Blast Beats kit files', accept: '.bb', ext: '.BB', identify: (b, file) => { const kind = b.length === D.DRUM_FILE ? 'Drums' : b.length === D.SYNTH_FILE ? 'Synths' : null; return kind && b.every((v) => v < 16) ? { name: String(file ?? '').replace(/\.bb$/i, ''), notes: kind === 'Drums' ? 'The drums of a kit' : 'The four synths of a kit' } : null; },
  patches: (b, e) => kitParts(b.length === D.DRUM_FILE ? 'DRUM' : 'SYNT', b, e?.name || 'Kit'),
  actions: [{ label: 'Open', title: 'On the Drums or the Synths page. Nothing is sent', run: (api, e) => { const [x] = kitParts(e.bytes.length === D.DRUM_FILE ? 'DRUM' : 'SYNT', Uint8Array.from(e.bytes), ''); api.g.setObjectData(x.object, x.data, { unsent: true }); toast(x.object === 'drums' ? 'The kit is on the Drums page.' : 'Synth 1 of the file is on the Synths page.', 'good', 3000); } }],
}];

// ------------------------------------------------------------------ the page
export function cardPage(root, g) {
  const box = h('div.card.col'), run = (what, fn) => async () => { try { g.setBusy?.(1, what); await fn(); } catch (err) { if (err?.name !== 'AbortError') g.error(err, what); } finally { g.setBusy?.(0); draw(); } };
  const choose = async () => { if (!window.showDirectoryPicker) throw new Error('This browser cannot open folders. Use Chrome, Edge or the desktop app, or open a ZIP copy of the card.'); await setCard(g, folderCard(await window.showDirectoryPicker({ mode: 'readwrite', id: 'blastbeats' }))); };
  const copy = async () => { const [f] = await pickFiles('.zip', false); if (f) await setCard(g, memoryCard(await openCopy(new Uint8Array(await f.arrayBuffer())), f.name)); };
  const show = async () => { g.setObjectData('cardPattern', await readPattern(g, g.objectData.cardPattern?.[D.P.place] ?? 0), { unsent: true }); g.setObjectData('cardSong', await readSong(g), { unsent: true }); toast('On the pages Card pattern and Card song.', 'good', 3000); };
  const save = async () => { const s = stateOf(g), list = s.card.memory ? [...s.card.files].map(([name, bytes]) => ({ name, bytes })) : await songList(g); downloadBlob(zipBytes(list), `${safeFileName(s.card.memory ? s.card.label.replace(/\.zip$/i, '') : songName(s.bank, s.song))}.zip`, 'application/zip'); };
  function draw() {
    const s = stateOf(g), off = !s.card, has = (b, n) => s.songs.includes(`${b}:${n}`), select = (label, options, value, set) => { const e = h('select', { disabled: off, onchange: () => set(Number(e.value)) }, options.map(([v, l]) => h('option', { value: String(v) }, l))); e.value = String(value); return h('label.row', label, e); };
    clear(box).append(
      h('div.row.wrap', h('button.btn.primary', { title: 'The microSD card in a card reader, or a folder with a copy of it', onclick: run('Reading the card', choose) }, off ? 'Open the card…' : 'Open another card…'), h('button.btn', { title: 'A ZIP file with the SONGS and KITS folders', onclick: run('Reading the copy', copy) }, 'Open a ZIP copy…')),
      h('div', h('strong', off ? 'No card is open' : s.card.label), off ? null : h('span.muted', `  ${s.songs.length} ${s.songs.length === 1 ? 'song' : 'songs'}. ${s.own ? 'This song has kits of its own.' : 'This song uses the shared kits of the card.'}`)),
      h('div.row.wrap', select('Bank', upTo(BANKS).map((b) => [b, `Bank ${b + 1}`]), s.bank, (b) => run('Open the song', () => openSong(g, b, s.song))()), select('Song', upTo(SONGS).map((n) => [n, `Song ${n + 1}${off || has(s.bank, n) ? '' : ' (empty)'}`]), s.song, (n) => run('Open the song', () => openSong(g, s.bank, n))()),
        h('button.btn', { disabled: off || !has(s.bank, s.song), title: 'Its pattern and its song data', onclick: run('Reading the song', show) }, 'Show on the pages')),
      h('div.row.wrap', h('button.btn', { disabled: off, title: 'The song with its kits, into the Branch Library', onclick: run('Reading the song', () => completeDump(g)) }, 'Save to Branch Library'), h('button.btn', { disabled: off, title: s.card?.memory ? 'The whole copy with your changes. Unpack it onto the card' : 'The song with its kits', onclick: run('Save the copy', save) }, 'Save as ZIP'),
        h('button.btn', { disabled: !s.before?.some(([, b]) => b), title: 'The files that the last store replaced', onclick: run('Put back', async () => { if (await confirmDialog('Put back', 'Write the files back that the last store replaced?', 'Put back')) toast(`${await putBack(g)} files are as they were.`, 'good', 3000); }) }, 'Put back')));
  }
  clear(root).append(h('div.row.obj-head', h('h1.grow', 'Card')), h('p', 'Songs and kits are files on the microSD card of the unit. Open the card here to edit them on the pages Card pattern, Card song, Drums and Synths.'),
    shortNote('Switch the unit off before you take the card out. Store on a page writes the files at once and reads them back. Before the first change of a song, a copy of it goes into the Branch Library. With a ZIP copy, the changes stay in the copy: save it and unpack it onto the card. Tested with the program of the unit in an emulator, not yet with a real unit.'), box);
  draw(); const offs = [g.on?.('blastbeats-card', draw)]; return { destroy: () => offs.forEach((x) => x?.()) };
}
