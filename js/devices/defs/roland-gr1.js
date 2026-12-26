// Roland GR-1 guitar synthesizer (docs/devices/roland-gr1.md): its 64 patches, its system and the song of its recorder. Read from the control
// program (v1.04) and checked by running it (tests/roland-gr1-emu.test.js), not on hardware.
//
// The unit answers no request: its panel starts each dump. It takes messages only while its display shows RECV (BLK DUMP page) and keeps them at
// once, so every send writes its memory. A patch stored to the place that plays is heard at once; Send and Live use patch 284 for that.
// The program does not check what it gets (some patch bytes out of range stop it), so every send goes through the ranges of -params.js.

import { toast } from '../../core/ui/dom.js';
import * as P from './roland-gr1-params.js';
import * as T from './roland-gr1-translate.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), LAST = P.PATCHES - 1, LAST_NAME = P.placeLabel(LAST);
const chan = (ctx) => (ctx?.channel ?? 0) & 15, dev = (ctx) => (ctx?.deviceId ?? P.DEVICE) & 31;
const PAGE = 'EDIT [SYSTEM], PARAMETER [NEXT] three times to BLK DUMP, [ENTER/YES]';
const RECV = `${PAGE}, PARAMETER [PREVIOUS] to RECV`;
const DUMP = { patches: `${PAGE}, PARAMETER [NEXT] to PATCHALL, [ENTER/YES] twice`, song: `${PAGE}, [ENTER/YES] twice at SONG` };
const states = new WeakMap(), none = {};
/** What is known for this session: the patches read or stored (place -> bytes), and whether each change is sent. */
function stateOf(ctx) { const key = ctx?.data ?? none; if (!states.has(key)) states.set(key, { bank: new Map(), live: false }); return states.get(key); }
const storeAt = (d, n, ctx) => { stateOf(ctx).bank.set(n, P.legalPatch(d)); return P.patchMessages(d, n, dev(ctx)); };
const asksRecv = `The unit must show RECV (${RECV}).`;

// ------------------------------------------------------------------ the dumps that the panel starts
const heard = { g: null, off: null };
/** Keeps the patches of a dump when one comes. Called from def.status, as that runs when a connection opens. */
function follow(g) {
  if (heard.g === g) return; heard.off?.(); Object.assign(heard, { g, off: null }); if (!g?.transport?.on) return; let timer = null; const c = new P.Collector();
  const off = g.transport.on('sysex', (raw) => {
    if (c.add(raw) !== 'patch') return; for (const [n, d] of c.patches) stateOf(g.ctx).bank.set(n, d); c.patches.clear();
    timer ??= setTimeout(() => { timer = null; g.emit?.('object', 'patch'); g.emit?.('names', 'patch'); }, 300);
  });
  heard.off = () => { off?.(); clearTimeout(timer); };
}
/** Waits for a dump: what came, once `ready` says so or nothing came for a while. */
function listen(g, { first, start, ready, has }) {
  return new Promise((resolve, reject) => {
    const c = new P.Collector(); let timer, off;
    const end = (done) => { clearTimeout(timer); off?.(); done(); };
    const wait = (ms) => { clearTimeout(timer); timer = setTimeout(() => end(() => (has(c) ? resolve(c) : reject(new Error(c.count ? 'The dump did not hold this part, or it was not complete.' : 'No data came. Start the dump on the unit.')))), ms); };
    off = g.transport.on('sysex', (raw) => { if (!c.add(raw)) return; if (ready(c)) end(() => resolve(c)); else wait(3000); });
    wait(first); start?.();
  });
}
async function dumped(api, kind, ready, has) {
  const { g } = api, sim = g.transport.sim, steps = DUMP[kind]; if (!sim) api.toast?.(`On the unit: ${steps}.`, '', 20000);
  const c = await listen(g, { first: sim ? 3000 : 90000, ready, has, start: sim ? () => { for (const m of kind === 'song' ? sim.songDump() : sim.dump()) setTimeout(() => g.transport.emit('sysex', Uint8Array.from(m)), 1); } : null });
  if (c.patches.size) { const { bank } = stateOf(api.ctx); for (const [n, d] of c.patches) bank.set(n, d); g.emit?.('names', 'patch'); } return c;
}

// ------------------------------------------------------------------ the patch page
const patch = {
  key: 'patch', page: 'Patch', icon: '♪', label: 'Patch', size: P.PATCH_SIZE, init: P.initPatch, params: P.PATCH_PARAMS, cols: 3, layout: P.PATCH_LAYOUT.map((group) => ({ group })),
  fetchOnOpen: false, readNeedsButton: 'start the dump on the unit', name: P.nameOf, setName: P.putName,
  nameField: { length: P.NAME_LENGTH, chars: P.CHARS, upper: true, get: P.nameOf, set: P.putName, help: 'Up to 8 characters: capitals, digits, punctuation' },
  warning: () => `The unit takes data only while it shows RECV. Changes go out after Send, or with Live on.`,
  note: `Send and Live write patch ${LAST_NAME}. Select it on the unit to hear them.`,
  fetch: async (api) => { const c = await dumped(api, 'patches', (x) => x.patches.size === P.PATCHES && !!x.system, (x) => x.patches.size > 0); return Uint8Array.from(c.patches.get(0) ?? [...c.patches.values()][0]); },
  sendParam: (_p, _v, d, ctx) => (stateOf(ctx).live ? storeAt(d, LAST, ctx) : []),
  sendAll: { label: `Send (writes patch ${LAST_NAME})`, memory: true, build: (d, ctx) => storeAt(d, LAST, ctx) },
  badge: (g) => (stateOf(g.ctx).live ? { text: 'Live', kind: 'live', title: `Each change is written to patch ${LAST_NAME}` } : null),
  actions: [
    { label: 'Live', title: `On or off: write each change to patch ${LAST_NAME}`, sends: true, run: async (api) => {
      const st = stateOf(api.ctx);
      if (!st.live && !(await api.confirm('Live', `Each change then replaces patch ${LAST_NAME} on the unit. Select ${LAST_NAME} there first. ${asksRecv}`, 'Turn on'))) return false;
      st.live = !st.live; api.g.emit?.('badge', 'patch'); if (!st.live) return false; await api.send(storeAt(api.data, LAST, api.ctx)); return true;
    } },
    { label: 'Init', title: 'A piano and strings, with the piano on every string', run: async (api) => api.setData(P.initPatch()) },
  ],
  toSyx: (d, ctx) => P.patchMessages(d, LAST, dev(ctx)), fromSyx: (msgs) => [...P.collect(msgs).patches.values()][0] ?? null,
  slots: {
    label: 'Patches', banks: [[0, 'Internal'], [1, 'Card']], count: P.PATCHES, slotLabel: (_b, i) => P.placeLabel(i), name: P.nameOf, writable: (b) => b === 0, scannable: () => false,
    names: (b, ctx) => { const { bank } = stateOf(ctx); return b === 0 && bank.size ? upTo(P.PATCHES).map((i) => (bank.has(i) ? P.nameOf(bank.get(i)) : null)) : null; },
    recall: (b, i, ctx) => [0xc0 | chan(ctx), (b ? 64 : 0) + i],
    fetch: async (api, b, i) => {
      if (b) throw new Error('The unit does not send card patches. Copy the patch to the internal memory on the unit first.');
      const d = stateOf(api.ctx).bank.get(i); if (!d) throw new Error('Click Get from device and start the dump on the unit first.'); return Uint8Array.from(d);
    },
    store: (_b, i, ctx, d) => storeAt(d, i, ctx),
    storeQuestion: (_b, i, ctx) => { const was = stateOf(ctx).bank.get(i); return `Replace patch ${P.placeLabel(i)}${was ? ` (${P.nameOf(was)})` : ''} on the unit? ${asksRecv}`; },
    note: (b) => (b ? 'Patches of a memory card: they can only be selected.' : 'Get from device reads all 64 once you start the dump on the unit.'),
  },
  toCommon: T.toCommon, fromCommon: T.fromCommon,
};

// ------------------------------------------------------------------ the system and the song
const system = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, size: P.SYSTEM_SIZE, init: P.initSystem, params: P.SYSTEM_PARAMS, cols: 3, layout: P.SYSTEM_LAYOUT.map((group) => ({ group })),
  fetchOnOpen: false, readNeedsButton: 'start the dump on the unit', note: 'Get from device uses the dump of all patches: the system comes with it.',
  fetch: async (api) => (await dumped(api, 'patches', (c) => !!c.system, (c) => !!c.system)).system,
  sendParam: () => [], sendAll: { label: 'Send (writes the system)', memory: true, question: () => `Replace the system settings on the unit? ${asksRecv}`, build: (d, ctx) => P.systemMessages(d, dev(ctx)) },
  toSyx: (d, ctx) => P.systemMessages(d, dev(ctx)), fromSyx: (msgs) => P.collect(msgs).system,
};
const song = {
  key: 'song', page: 'Recorder', icon: '●', label: 'Song', mainlib: false, size: P.SONG_SIZE, init: P.initSong, params: P.SONG_PARAMS, cols: 3, layout: P.SONG_LAYOUT.map((group) => ({ group })),
  fetchOnOpen: false, readNeedsButton: 'start the song dump on the unit', note: 'The settings of the song. Its recorded notes stay as they are and go back with it.',
  fetch: async (api) => (await dumped(api, 'song', (c) => !!c.song, (c) => !!c.song)).song,
  sendParam: () => [],
  sendAll: { label: 'Send (writes the whole song)', memory: true, question: () => `Replace the song on the unit, its recorded notes too? This takes about 15 s. A send that stops early clears the song. ${asksRecv}`, build: (d, ctx) => P.songMessages(P.isSong(d) ? d : P.initSong(), dev(ctx)) },
  actions: [{ label: 'Init', title: 'An empty song, without notes', run: async (api) => { if (await api.confirm('Init', 'Clear the notes and settings on this page? The unit keeps its song until you send this one.', 'Clear')) api.setData(P.initSong()); } }],
  toSyx: (d, ctx) => P.songMessages(d, dev(ctx)), fromSyx: (msgs) => P.collect(msgs).song,
};

// ------------------------------------------------------------------ demo unit
function simulate() {
  const make = (name, values) => { const d = P.putName(P.initPatch(), name); for (const [k, v] of Object.entries(values)) { const p = P.PATCH_PARAMS.find((x) => x.key === k); if (p.set) p.set(d, v); else d[p.offset] = v; } return d; };
  const own = [make('DEMO PNO', {}), make('DEMO LYR', { mode1: 0, mode2: 0, tone1: 23, tone2: 59, reverbType: 3, reverbLevel: 70 }), make('DEMO BAS', { tone1: 41, chorusOn: 0, chromatic: 1 })];
  const bank = upTo(P.PATCHES).map((i) => own[i] ?? make(`DEMO ${P.placeLabel(i)}`, { tone1: i })); let now = 0;
  const unit = { bank, system: P.initSystem(), song: P.initSong(), now: () => bank[now], dump: () => [...bank.flatMap((d, i) => P.patchMessages(d, i)), ...P.systemMessages(unit.system)], songDump: () => P.songMessages(unit.song), handle: null };
  const c = new P.Collector();
  unit.handle = (raw) => {
    const m = Array.from(raw); if ((m[0] & 0xf0) === 0xc0) { if (m[1] < P.PATCHES) now = m[1]; return []; }
    const r = c.add(m); if (!r) return null; for (const [n, d] of c.patches) bank[n] = d; c.patches.clear(); if (r === 'system') unit.system = c.system; if (r === 'song') unit.song = c.song; return [];
  };
  return unit;
}

// ------------------------------------------------------------------ the definition
const partsOf = (msgs) => P.collect(msgs), many = (n) => (n.length === 1 ? `patch ${P.placeLabel(n[0])}` : `${n.length} patches`);
const inWords = (c) => [c.patches.size ? many([...c.patches.keys()]) : null, c.system ? 'the system settings' : null, c.song ? 'the song' : null].filter(Boolean);
export default {
  coverage: 'Edits, stores and selects the 64 patches; edits the system and the settings of the recorder song. The unit sends data only when you start a dump on its panel, and takes data only while it shows RECV. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], deviceIdDefault: P.DEVICE }, identity: false, controllers: false, minGap: 20,
  gapAfter: (b) => (P.isLast(b) ? 1500 : b[0] === 0xf0 ? 25 : 0),
  unitSetup: [
    { name: 'BLK DUMP', value: 'RECV', where: 'EDIT [SYSTEM], PARAMETER [NEXT] x 3, [ENTER/YES], PARAMETER [PREVIOUS].', need: 'each send and store.', required: true, more: 'On this page the unit does not follow Program Change. Press [EXIT/NO] to play.' },
    { name: 'DEVICE', value: '17 (SysEx device ID 16 here)', where: 'EDIT [SYSTEM], BLK DUMP page.', need: 'each send and store.', required: true },
    { name: 'BASIC', value: 'The MIDI channel selected here', where: 'EDIT [SYSTEM], MIDI page.', need: 'patch selection and notes.', required: true, more: 'The factory setting is 11.' },
  ],
  status: (g) => { follow(g); return []; },
  isOwn: P.isOwn, isRequest: () => false, recognise: (raw) => !!P.parse(raw),
  panelDump: { text: `${DUMP.patches}. For the song: ${DUMP.song}`, quiet: 4000 },
  describe: (raw) => {
    const m = P.parse(raw); if (!m) return P.isOwn(raw) ? 'Damaged message' : null; const { at, data } = m;
    if (at >= 0x4000) return `Song, part ${1 + ((at - 0x4000) >> 6)}`; if (at < 0x2000) return 'System settings';
    return `Patch ${P.placeLabel((at - 0x2000) >> 7)}: ${at & 64 ? 'tones' : P.nameOf(data)}`;
  },
  libraryItems: (msgs) => {
    const c = partsOf(msgs);
    return [...[...c.patches].map(([n, data]) => ({ key: `patch${n}`, label: `Patch ${P.placeLabel(n)}`, name: P.nameOf(data), object: 'patch', data, msgs: P.patchMessages(data, n) })),
      ...(c.system ? [{ key: 'system', label: 'System', name: 'System', object: 'system', data: c.system, msgs: P.systemMessages(c.system) }] : []), ...(c.song ? [{ key: 'song', label: 'Song', name: 'Song', object: 'song', data: c.song, msgs: P.songMessages(c.song) }] : [])];
  },
  sendQuestion: (msgs) => { const l = inWords(partsOf(msgs)); return l.length ? `This replaces ${l.join(' and ')} on the unit. ${asksRecv}` : null; },
  /** Only whole parts go, each value in its range, for the Device ID in use: a song that is not complete would clear the one in the unit. */
  tidySend: (msgs, ctx) => {
    const own = msgs.filter((m) => P.isOwn(m)); if (!own.length) return msgs;
    const c = partsOf(own), id = dev(ctx), out = [...[...c.patches].flatMap(([n, d]) => storeAt(d, n, ctx)), ...(c.system ? P.systemMessages(c.system, id) : []), ...(c.song ? P.songMessages(c.song, id) : [])];
    if (out.length < own.length) toast(`${own.length - out.length} message(s) left out: not a whole patch, system or song.`, 'warn', 8000);
    return [...msgs.filter((m) => !P.isOwn(m)), ...out];
  },
  simulate, objects: [patch, system, song],
};
export const _test = { stateOf, follow, RECV, DUMP };
