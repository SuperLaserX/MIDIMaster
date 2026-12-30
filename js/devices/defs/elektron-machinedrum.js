// Elektron Machinedrum SPS-1 / SPS-1UW and their MKII versions (OS 1.63): drum machine with 16 tracks, a machine on each,
// 64 kits, 128 patterns with parameter locks, 32 songs, 8 global slots; the UW version plays and records samples.
// Everything is from the unit's own code, run in an emulator (tools/elektron); docs/devices/elektron-machinedrum.md.
//
// The unit works on a copy of the kit chosen last (the working kit): controllers and the short commands change that copy
// at once; a kit dump goes to a stored slot and is heard once the slot is loaded; a dump asked for is always the stored one.
import * as F from './elektron-md-format.js';
import * as P from './elektron-md-params.js';
import * as G from './elektron-md-groove.js';
import * as T from './elektron-md-translate.js';
import { simulate } from './elektron-md-sim.js';
import { choosePattern, keepOf, keepReads } from '../generic/groove/keep.js';

const { msg, STATUS, REQUEST } = F, { stateOf, TRACKS, NOTES } = P;
const pp = (n) => String(n + 1).padStart(2, '0');
const TIME = { kit: 3000, global: 2500, pattern: 9000, song: 6000 };
const isStatus = (what) => (_m, r) => F.isUnit(r) && r[6] === 0x72 && r[7] === what;
/** What the unit works with now: the number of its kit, pattern, song or global slot. */
export async function current(api, what) { const m = await api.g.client.request(msg(0x70, STATUS[what]), { match: isStatus(STATUS[what]), timeout: 2500 }); return (m.raw ?? m)[8]; }
/** A stored kit, pattern, song or global slot. */
export async function read(api, kind, slot) {
  const m = await api.g.client.request(msg(REQUEST[kind], slot), { match: (_m, r) => F.kindOf(r) === kind && r[9] === slot, timeout: TIME[kind] });
  const d = F.DECODE[kind](m.raw ?? m);
  if (!d) throw new Error(`The ${kind} came over damaged. Try again.`);
  return d;
}
/** Send a pattern or song and read it back; throws when the unit holds something else. */
async function write(api, kind, slot, d, same) {
  await api.g.client.send(F.ENCODE[kind](slot, d));
  if (!same(d, await read(api, kind, slot))) throw new Error('The Machinedrum holds something else now. Send it again.');
}

// ---------------------------------------------------------------- kits
// The kits read from a unit: slot -> image, for the names of the pattern's rows and locks
const kitsRead = (g) => (keepOf(g).data.kits ??= new Map());
const keepKit = (g, slot, d) => { kitsRead(g).set(slot, Uint8Array.from(d)); g.setSlotName?.('kit', 0, slot, P.nameOf(d)); return d; };
export const kitAt = (g, slot) => kitsRead(g).get(slot) ?? null;
export async function kitFor(api, slot) { return kitAt(api.g, slot) ?? (api.g.connected === false ? null : keepKit(api.g, slot, await read(api, 'kit', slot))); }
let shownKit = null; // the kit image of the pattern shown last (def.groove.motion gets no api)
/** The kit shown is the one the unit plays: changes go out as they are made. */
const live = (ctx) => { const st = stateOf(ctx); return st.shown === undefined || st.shown === st.kit; };
const KIT_PARAMS = P.KIT_PARAMS.map((p) => ({ ...p, send: (v, ctx, d) => (live(ctx) ? p.send(v, ctx, d) : null) }));
const kitSection = (t) => ({ key: `t${t}`, label: TRACKS[t] });
const cell = new Map(KIT_PARAMS.map((p) => [p.key, p]));
const COLUMNS = [['machine', 'Machine'], ['level', 'Level'], ['p17', 'VOL'], ['p18', 'PAN'], ['p19', 'DEL', 'Send to the Rhythm Echo'], ['p20', 'REV', 'Send to the Gate Box'], ['trig', 'TRIG POS', 'A track that is played whenever this one is'], ['mute', 'MUTE POS', 'A track that is cut off whenever this one plays']];
async function useKit(api, slot) {
  const st = stateOf(api.g), d = await read(api, 'kit', slot);
  st.shown = slot; keepKit(api.g, slot, d);
  return d;
}
async function openGlobal(api) {
  const st = stateOf(api.g);
  st.global = await current(api, 'global') & 7;
  const d = await read(api, 'global', st.global);
  P.useGlobal(api.g, d); st.tempo = (d[F.GLOBAL.tempo] * 128 + d[F.GLOBAL.tempo + 1]) / 24;
  return d;
}
const needGlobal = async (api) => { if (stateOf(api.g).base === undefined) await openGlobal(api); };
const kit = {
  key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: F.KIT.size, autoLoad: true, init: P.newKit, params: KIT_PARAMS, cols: 4, mainlib: true,
  name: P.nameOf, nameField: P.nameField((d, ctx) => (live(ctx) ? msg(0x55, ...Array.from(d.slice(0, 16), (v) => v & 127)) : null)),
  sections: [{ key: 'tracks', label: 'All tracks' }, ...TRACKS.map((_, t) => kitSection(t)), { key: 'fx', label: 'Master effects' }],
  groupInfo: { 'Rhythm Echo': { envelope: false }, 'Gate Box': { envelope: false }, Dynamix: { envelope: false }, Synthesis: { envelope: false } },
  kit: {
    label: 'Tracks', keepOrder: true, section: 'tracks',
    maps: () => [{ key: 'kit', label: 'Tracks', kit: { label: '', notes: TRACKS.map((label, t) => ({ note: NOTES[t], label })) } }],
    columns: COLUMNS.map(([key, label, help]) => ({ key, label, help })),
    param: (_k, col, note) => cell.get(`t${NOTES.indexOf(note)}.${col}`) ?? null,
    channel: (_k, g) => { const st = stateOf(g); return st.map && st.map.every((n, t) => n === NOTES[t]) ? st.base ?? null : null; },
    playTitle: 'Play a track when its name is clicked (with the unit\'s default key map)',
  },
  badge: (g) => (!g.connected ? null : live(g) ? (stateOf(g).base === null ? { text: 'Knobs not sent', kind: 'warn', title: 'The unit\'s BASE CHANNEL is off: select one on the Global page, so it takes controllers' } : { text: 'Live', kind: 'live', title: 'Changes are heard at once. Store keeps them.' })
    : { text: 'Not live', kind: 'warn', title: `The unit plays kit ${pp(stateOf(g).kit ?? 0)}. Play in the list loads this one there.` }),
  note: 'Changes are heard at once and kept only by Store. Get reads the kit as it is stored on the unit.',
  fetch: async (api) => { await needGlobal(api); const st = stateOf(api.g); st.kit = await current(api, 'kit') & 63; return useKit(api, st.kit); },
  sendAll: {
    label: 'Send', title: 'Store this kit in its slot on the unit and load it',
    build: (d, ctx) => { const st = stateOf(ctx), n = st.shown ?? st.kit ?? 0; st.kit = n; st.shown = n; return [Array.from(F.kitDump(n, d)), msg(0x58, n)]; },
    question: (d, ctx) => { const st = stateOf(ctx), n = st.shown ?? st.kit ?? 0, name = ctx?.names?.kit?.get(`0:${n}`); return `Store "${P.nameOf(d)}" over kit ${pp(n)}${name ? ` "${name}"` : ''} and load it?`; },
  },
  actions: [
    { label: 'Get edited kit', title: 'For a kit changed on the unit\'s panel and not saved there: the unit saves it in its slot, then it is read', run: async (api) => {
      const n = await current(api, 'kit') & 63;
      if (!(await api.confirm('Get edited kit', `The unit first saves the kit it plays over kit ${pp(n)}. A dump holds stored kits only.`, 'Save and read'))) return;
      api.send(msg(0x59, n)); stateOf(api.g).kit = n;
      api.setData(await useKit(api, n)); api.refresh();
    } },
  ],
  slots: {
    label: 'Kits', banks: [[0, 'Kits 1-64']], count: () => 64, slotLabel: (_b, i) => pp(i), name: P.nameOf, namesOnOpen: true,
    fetchName: async (api, _b, i) => { const d = await read(api, 'kit', i); kitsRead(api.g).set(i, d); return P.nameOf(d); },
    fetch: (api, _b, i) => useKit(api, i),
    recall: (_b, i, ctx) => { stateOf(ctx).kit = i; return msg(0x58, i); },
    play: async (api, _b, i) => { api.send(msg(0x58, i)); stateOf(api.g).kit = i; api.g.emit?.('badge', 'kit'); },
    store: (_b, i, ctx, d) => { const st = stateOf(ctx); st.kit = i; st.shown = i; return [Array.from(F.kitDump(i, d)), msg(0x58, i)]; },
    stored: async (api, _b, i, d) => { const now = await read(api, 'kit', i); keepKit(api.g, i, now); return now.every((v, k) => v === d[k]); },
    storeQuestion: (_b, i, ctx, d) => { const name = ctx?.names?.kit?.get(`0:${i}`); return `Store "${P.nameOf(d)}" over kit ${pp(i)}${name ? ` "${name}"` : ''}?`; },
    note: () => 'Play loads a kit on the unit. In EXTENDED mode the pattern there then uses it too.',
  },
  receive: (raw, d, ctx) => {
    const { base } = stateOf(ctx), t0 = (raw[0] & 15) - base;
    if ((raw[0] & 0xf0) !== 0xb0 || base === undefined || base === null || t0 < 0 || t0 > 3 || !live(ctx)) return null;
    const out = Uint8Array.from(d), c = raw[1];
    if (c >= 8 && c < 12) { out[F.KIT.level + 4 * t0 + c - 8] = raw[2]; return out; }
    const k = [16, 40, 72, 96].findLastIndex((x) => c >= x && c < x + 24);
    if (k < 0) return null;
    out[F.KIT.params + 24 * (4 * t0 + k) + c - [16, 40, 72, 96][k]] = raw[2];
    return out;
  },
  toSyx: (d, ctx) => F.kitDump(stateOf(ctx).shown ?? 0, d), fromSyx: (msgs) => { const m = msgs.find((r) => F.kindOf(r) === 'kit'); return m ? F.kitData(m) : null; },
  category: () => 'none', patchKinds: ['rhythm'], toCommon: T.kitToCommon, fromCommon: T.kitFromCommon,
};

// ---------------------------------------------------------------- global slots
const global = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: F.GLOBAL.size, autoLoad: true, init: P.newGlobal, params: P.GLOBAL_PARAMS, cols: 4, mainlib: false,
  sections: [{ key: 'settings', label: 'Settings' }, { key: 'map', label: 'Key map' }],
  layout: ['Control', 'Sync', 'Outputs', 'Trig in A', 'Trig in B', 'Key map', 'Keys'].map((group) => ({ group })),
  kit: {
    label: 'Key map', keepOrder: true, section: 'map', maps: () => [{ key: 'map', label: 'Key map', kit: { label: '', notes: Array.from({ length: 128 }, (_, note) => ({ note, label: '' })) } }],
    columns: [{ key: 'to', label: 'Plays', help: 'A track, a pattern, or start and stop. A track has one key: a second one takes it over.' }],
    param: (_k, _c, note) => P.GLOBAL_PARAMS.find((p) => p.key === `key${note}`), channel: () => null,
  },
  name: () => '',
  note: (ctx) => `Global slot ${(stateOf(ctx).global ?? 0) + 1}: changes go to it at once.`,
  fetch: openGlobal,
  sendParam: (_p, _v, d, ctx) => { P.useGlobal(ctx, d); return P.sendGlobal(d, ctx); },
  actions: [{ label: 'Default key map', title: 'The unit\'s own key map: tracks from key 36, patterns A01-A16 from key 64 on the white keys', run: async (api) => {
    if (!(await api.confirm('Default key map', 'Replace the key map of this global slot?', 'Replace'))) return;
    const d = Uint8Array.from(api.data); d.set(P.DEFAULT_MAP, F.GLOBAL.map); api.setData(d); P.useGlobal(api.g, d); api.send(P.sendGlobal(d, api.g)); api.refresh();
  } }],
  slots: {
    label: 'Global slots', banks: [[0, 'Slots 1-8']], count: () => 8, slotLabel: (_b, i) => String(i + 1), name: () => '', namesOnOpen: false, scannable: () => false,
    fetch: async (api, _b, i) => { const st = stateOf(api.g), d = await read(api, 'global', i); st.global = i; api.send(msg(0x56, i)); P.useGlobal(api.g, d); return d; },
    store: (_b, i, _ctx, d) => Array.from(F.globalDump(i, d)),
    note: () => 'Edit opens a slot and makes it the one the unit uses.',
  },
  toSyx: (d, ctx) => F.globalDump(stateOf(ctx).global, d), fromSyx: (msgs) => { const m = msgs.find((r) => F.kindOf(r) === 'global'); return m ? F.globalData(m) : null; },
};

// ---------------------------------------------------------------- patterns and songs
const BANKS = [...'ABCDEFGH'].map((c, i) => [i, `Bank ${c}`]);
const songNames = new Map();
const lockNote = 'A step is a sixteenth note. Trigs at full velocity are accents. Parameter locks, slides, the kit and the speed: Steps page. A MIDI file holds the trigs only.';
/** Read the pattern's kit, so its rows and locks have names; no kit is no error. */
export async function patternKit(api, p) { try { shownKit = await kitFor(api, p.image[F.PATTERN.kit] & 63); } catch (err) { if (err?.cancelled) throw err; shownKit = null; } return shownKit; }
/** The kit the unit plays has changes here that were not stored. */
const kitEdited = ({ g }) => { const st = stateOf(g), was = kitAt(g, st.kit), d = g.loadedKeys?.has('kit') && st.shown === st.kit ? g.objectData?.kit : null; if (!was || !d) return false; const ref = was; return d.some((v, i) => v !== ref[i]); };
/** The unit goes to a pattern: its kit is loaded with it. */
const playPattern = choosePattern({
  slot: (b, i) => 16 * b + i, here: (api) => current(api, 'pattern'), edited: kitEdited,
  text: (n) => `The unit goes to ${P.patternText(n)} as it is stored there, with its kit. Changes to a kit that were not stored are lost.`,
  select: (api, n) => {
    const st = stateOf(api.g), p = keepOf(api.g).get(`pattern${n >> 4}:${n & 15}`);
    if (kitEdited(api)) api.g.loadedKeys.delete('kit'); // (the unit drops them)
    api.send(msg(0x57, n)); st.pattern = n; if (p) st.kit = p.image[F.PATTERN.kit] & 63;
    api.g.emit?.('badge', 'kit');
  },
});
export const groove = {
  pages: ['pattern', 'song'], ppq: G.PPQ, parts: [{ key: 'D', label: 'Tracks', kind: 'drum', channel: 0, kit: '0', vel: G.PLAIN }],
  kits: async (key, api) => { let d = kitAt(api.g, Number(key)); if (!d && api.g.connected) { try { d = await kitFor(api, Number(key)); } catch (err) { if (err?.cancelled) throw err; d = null; } } shownKit = d; return G.kitRows(key ?? 0, d); },
  patterns: keepReads({
    label: 'Pattern', play: playPattern, current: async (api) => { const n = await current(api, 'pattern'); return { bank: n >> 4, index: n & 15 }; }, banks: BANKS, count: 16, slotLabel: (b, i) => P.patternText(16 * b + i),
    empty: (b, i) => G.toModel(G.emptyPattern(), 16 * b + i),
    read: async (api, b, i) => { await needGlobal(api); const p = G.toModel(await read(api, 'pattern', 16 * b + i), 16 * b + i, api.g); await patternKit(api, p); return p; },
    writable: () => true,
    write: async (api, b, i, p) => {
      const slot = 16 * b + i, st = stateOf(api.g);
      if (!st.steps) st.steps = G.stepsOf(await read(api, 'pattern', slot));
      const { data, report } = G.toImage(p, st.steps);
      await write(api, 'pattern', slot, data, G.samePattern);
      return report;
    },
    toSyx: (p, b, i) => F.patternDump(16 * b + i, G.toImage(p).data),
    grids: [[G.STEP, '1/16']], lengthTicks: true,
    lengths: (p) => Array.from({ length: (p?.image ? G.stepsOf(p.image) : 32) - 1 }, (_, i) => [(i + 2) * G.STEP, `${i + 2} steps`]),
    limits: { grid: G.STEP, length: 64 * G.STEP, velocity: [1, 127], maxGate: G.STEP },
    note: () => lockNote,
  }, { key: (b, i) => `pattern${b}:${i}`, opened: (api, p) => { shownKit = kitAt(api.g, p.image[F.PATTERN.kit] & 63); } }),
  songs: keepReads({
    label: 'Song', count: 32, slotLabel: (i) => `${pp(i)} ${songNames.get(i) ?? ''}`.trim(),
    read: async (api, i) => { const s = G.songModel(await read(api, 'song', i)); songNames.set(i, s.name); return s; },
    write: async (api, i, s) => {
      const d = G.songBytes(s);
      await write(api, 'song', i, d, (a, b) => JSON.stringify(G.songModel(a).steps.map((x) => ({ ...x, row: 0 }))) === JSON.stringify(G.songModel(b).steps.map((x) => ({ ...x, row: 0 }))));
      songNames.set(i, P.nameOf(d));
      if (await current(api, 'song') === i) api.send(msg(0x6c, i)); // the unit plays a copy: load it again
    },
    patternChoices: () => [...Array.from({ length: 128 }, (_, n) => [n, P.patternText(n)]), [G.CMD, 'LOOP / JUMP / HALT'], [G.REM, 'REM']],
    pattern: (api, n, { held = false } = {}) => (n < 128 ? groove.patterns.open(api, n >> 4, n & 15) ?? (held ? null : groove.patterns.read(api, n >> 4, n & 15)) : null),
    stepPattern: (step, p) => G.rowPattern(step, p),
    repeats: [1, 64], maxSteps: 255,
    columns: [
      { key: 'start', label: 'Start (OF)', min: 0, max: 62 }, { key: 'len', label: 'Steps (LN)', min: 2, max: 64, initial: 16 },
      { key: 'bpm', label: 'BPM', options: [[0, '-'], ...Array.from({ length: 271 }, (_, i) => [i + 30, String(i + 30)])] },
      { key: 'to', label: 'To row', min: 1, max: 255 }, { key: 'loops', label: 'Loops', min: 0, max: 63 },
    ],
    slotNote: (_api, _i, s) => ({ text: s.steps.some((x) => x.pattern >= 128) ? '"To row" back is a loop (0 loops: endless), forward a jump, its own row a halt.' : 'BPM "-": the tempo goes on.', title: 'Start, Steps and BPM belong to pattern rows; To row and Loops to LOOP / JUMP / HALT rows. The song\'s name and the muted tracks are on the Song mutes page.' }),
    note: 'The song\'s name and the tracks muted in each row are on the Song mutes page.',
  }, { key: (i) => `song${i}` }),
  transport: {
    tempo: { min: 30, max: 300, step: 1 }, start: () => [0xfa], cont: () => [0xfb], stop: () => [0xfc],
    unitNote: 'Play on the Pattern page selects the pattern shown, as stored in the unit. Select a song on the Song mutes page. It follows this clock with TEMPO IN on EXTERNAL (Global page).',
  },
  motion: { perStep: true, controls: (p) => G.lanes(p, shownKit) },
  ctlLabel: (ctl) => G.laneOf(ctl, shownKit)?.label ?? String(ctl),
  ctlRange: (ctl) => { const l = G.laneOf(ctl, shownKit); return l ? { min: l.min, max: l.max } : { min: 0, max: 127 }; },
  audition: (_part, note, vel, ctx) => { const st = stateOf(ctx), key = st.map?.[NOTES.indexOf(note)]; return key == null || st.base == null ? [] : [[0x90 | st.base, key, vel], [0x80 | st.base, key, 0]]; },
  fileName: (b, i) => `Machinedrum ${P.patternText(16 * b + i)}`,
};

// ---------------------------------------------------------------- monitor text, library
const NAME = { kit: 'kit', global: 'global slot', pattern: 'pattern', song: 'song' };
const slotText = (kind, n) => (kind === 'pattern' ? P.patternText(n) : kind === 'global' ? String(n + 1) : pp(n));
const COMMANDS = { 0x55: 'kit name', 0x56: 'load global slot', 0x57: 'choose pattern', 0x58: 'load kit', 0x59: 'save kit', 0x5a: 'key map', 0x5b: 'machine', 0x5c: 'output', 0x5d: 'Rhythm Echo', 0x5e: 'Gate Box', 0x5f: 'EQ', 0x60: 'Dynamix', 0x61: 'tempo', 0x62: 'LFO', 0x64: 'default key map', 0x65: 'trig position', 0x66: 'mute position', 0x6b: 'receive position', 0x6c: 'load song', 0x6d: 'save song', 0x70: 'status request', 0x71: 'set status', 0x72: 'status', 0x73: 'sample name' };
function describe(raw) {
  if (!F.isUnit(raw)) return null;
  const kind = F.kindOf(raw), asked = Object.keys(REQUEST).find((k) => REQUEST[k] === raw[6]);
  if (asked) return `Machinedrum request: ${NAME[asked]} ${slotText(asked, raw[7])}`;
  if (!kind) return `Machinedrum: ${COMMANDS[raw[6]] ?? `message ${raw[6].toString(16)}h`}`;
  if (!F.parse(raw)) return `Machinedrum ${NAME[kind]} (damaged)`;
  return `Machinedrum ${NAME[kind]} ${slotText(kind, raw[9])}${kind === 'kit' || kind === 'song' ? ` ${P.nameOf(raw.slice(10, 26))}` : ''}`.trimEnd();
}
function libraryItems(msgs) {
  return msgs.filter(F.isUnit).map((m, i) => {
    const kind = F.kindOf(m), d = kind && F.DECODE[kind](m);
    if (!d) return { key: `x${i}`, label: describe(m), name: '', object: null, msgs: [m] };
    return { key: `${kind}${m[9]}`, label: `${NAME[kind][0].toUpperCase()}${NAME[kind].slice(1)} ${slotText(kind, m[9])}`, name: kind === 'kit' || kind === 'song' ? P.nameOf(d) : '', object: { kit: 'kit', global: 'global' }[kind] ?? null, data: d, msgs: [m] };
  });
}

// ---------------------------------------------------------------- pages of its own, dump, definition
const page = (key, label, icon, open) => ({ key, label, icon, view: (root, g) => {
  let v = null, gone = false;
  open().then((show) => { if (!gone) v = show(root, g, def); }).catch((err) => g.error?.(err, label));
  return { destroy: () => { gone = true; v?.destroy?.(); } };
} });
const pages = [
  page('md-steps', 'Steps', '▤', () => import('./elektron-md-steps.js').then((m) => m.stepsPage)),
  page('md-songs', 'Song mutes', '◫', () => import('./elektron-md-steps.js').then((m) => m.songPage)),
  page('md-samples', 'Samples', '∿', () => import('./elektron-md-samples.js').then((m) => m.samplesPage)),
];
const steps = (kind, entry, from, n, seconds) => Array.from({ length: n }, (_, k) => ({ label: `${NAME[kind]} ${slotText(kind, from + k)}`, entry, group: { kit: 'Kits', pattern: 'Patterns', song: 'Songs', global: 'Global slots' }[kind], bytes: () => msg(REQUEST[kind], from + k), accept: (raw) => F.kindOf(raw) === kind && raw[9] === from + k, expect: 1, timeout: TIME[kind], retry: 1, seconds }));

/** The identity reply's version byte, as the OS sets it from the sample memory and the board it finds. */
const VERSIONS = { 1: 'SPS-1', 2: 'SPS-1UW', 4: 'SPS-1 MKII', 8: 'SPS-1UW MKII' };
const isIdentity = (raw) => raw?.length === 17 && [0xf0, 0x7e, raw[2], 6, 2, 0, 0x20, 0x3c, 2, 0, raw[10], 0].every((v, i) => raw[i] === v) && raw[10] in VERSIONS;

const def = {
  deviceIds: ['elektron-machinedrum'],
  coverage: 'Edits the Machinedrum\'s 64 kits, 128 patterns (with parameter locks), 32 songs and 8 global slots. Sends samples to the UW version. For OS 1.63, SPS-1 and SPS-1UW, both generations. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x20, 0x3c] },
  deviceId: false,
  identity: isIdentity,
  describeIdentity: (raw) => {
    if (!isIdentity(raw)) return null; // another unit's reply
    const v = String.fromCharCode(...raw.slice(12, 15));
    return `Machinedrum ${VERSIONS[raw[10]]}${/^\d{3}$/.test(v) ? ` (OS ${v[0]}.${v.slice(1)})` : ''}`;
  },
  speedTest: { read: true },
  minGap: 20,
  gapAfter: (bytes) => (bytes?.[0] !== 0xf0 ? 0 : Math.ceil(bytes.length * 0.32) + (bytes.length > 100 ? 60 : 5)),
  link: ({ input, output }) => ({ key: 'din', label: `MIDI ("${output || input || ''}")`, short: 'DIN', can: ['sysex', 'notes', 'cc', 'pc', 'reply'], note: 'MIDI IN and OUT: everything both ways. A pattern takes 1.7 seconds, a kit 0.4.' }),
  describe, libraryItems, simulate, pages, groove,
  recognise: (raw) => F.kindOf(raw) !== null,
  isOwn: F.isUnit,
  isRequest: (raw) => F.isUnit(raw) && (Object.values(REQUEST).includes(raw[6]) || raw[6] === 0x70),
  objects: [global, kit],
  requests: [
    ...['kit', 'pattern', 'song', 'global'].map((k) => ({ label: `${NAME[k][0].toUpperCase()}${NAME[k].slice(1)} ${slotText(k, 0)}`, bytes: () => msg(REQUEST[k], 0), needs: 'reply' })),
    { label: 'Kit in use', bytes: () => msg(0x70, STATUS.kit), needs: 'reply' },
  ],
  fullDump: [
    ...steps('global', 'Global slots', 0, 8, 0.2), ...steps('kit', 'Kits', 0, 64, 0.5),
    ...BANKS.flatMap(([b, label]) => steps('pattern', `Patterns, ${label.toLowerCase()}`.replace(/bank (.)$/, (_, c) => `bank ${c.toUpperCase()}`), 16 * b, 16, 1.8)), ...steps('song', 'Songs', 0, 32, 0.2),
  ],
  midiNotes: [
    'Notes on the base channel play the tracks by the key map (keys 36 to 62 as delivered) and select patterns.',
    'Tracks 1-4 take controllers on the base channel, 5-8 on the next, and so on: 16-39, 40-63, 72-95 and 96-119 are the 24 parameters of the four tracks, 8-11 their levels.',
    'A program change selects a pattern with PRG CHANGE IN on.',
    'Start, Stop and Continue work with CTRL IN on; MIDI clock with TEMPO IN on EXTERNAL.',
  ],
};
export default def;
export const _test = { kit, global, KIT_PARAMS, describe, libraryItems, live, openGlobal };
