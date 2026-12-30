// Elektron Monomachine SFX-60, SFX-6 and their MKII versions (OS 1.32B): six synth tracks with a machine on each and six
// MIDI tracks, 128 kits, 128 patterns with parameter locks and arpeggiators, 24 songs, 8 global slots; the MKII plays 64
// waveforms of the user. Everything is from the unit's own code, run in an emulator (tools/elektron);
// docs/devices/elektron-monomachine.md.
//
// The unit works on a copy of the kit chosen last (the working kit): controllers and the short commands change that copy
// at once. Dumps go to stored slots, and the unit takes them only while its SYSEX RECV page waits; it answers requests
// and takes the short commands at any time.
import * as F from './elektron-mnm-format.js';
import * as P from './elektron-mnm-params.js';
import * as G from './elektron-mnm-groove.js';
import * as T from './elektron-mnm-translate.js';
import { wavetables, isWave, parseWave, slotText as waveText } from './elektron-mnm-waves.js';
import { simulate } from './elektron-mnm-sim.js';
import { choosePattern, keepOf, keepReads } from '../generic/groove/keep.js';

const { msg, STATUS, REQUEST } = F, { stateOf, TRACKS } = P;
const pp = (n) => String(n + 1).padStart(2, '0'), ppp = (n) => String(n + 1).padStart(3, '0');
const TIME = { kit: 3000, global: 2500, pattern: 9000, song: 9000 };
const NAME = { kit: 'kit', global: 'global slot', pattern: 'pattern', song: 'song' };
const slotText = (kind, n) => (kind === 'pattern' ? P.patternText(n) : kind === 'global' ? String(n + 1) : kind === 'kit' ? ppp(n) : pp(n));
const RECEIVE = 'GLOBAL > FILE > SYSEX RECV, mode ORIG, ENTER';
/** Why the unit did not take a dump, and what to do. */
export const notTaken = (what) => new Error(`The Monomachine did not take the ${what}. It takes dumps only while its receive page waits: on the unit open ${RECEIVE}, until it shows WAITING. Then send again.`);

const isStatus = (what) => (_m, r) => F.isUnit(r) && r[6] === 0x72 && r[7] === what;
/** What the unit works with now: the number of its kit, pattern, song or global slot. */
export async function current(api, what) { const m = await api.g.client.request(msg(0x70, STATUS[what]), { match: isStatus(STATUS[what]), timeout: 2500 }); return (m.raw ?? m)[8]; }
/** A stored kit, pattern, song or global slot. */
export async function read(api, kind, slot) {
  const m = await api.g.client.request(msg(REQUEST[kind], slot), { match: (_m, r) => F.kindOf(r) === kind && r[9] === slot, timeout: TIME[kind] });
  const d = F.dataOf(kind, m.raw ?? m);
  if (!d) throw new Error(`The ${NAME[kind]} came over damaged. Try again.`);
  return d;
}
/** Send a dump and read it back; throws when the unit holds something else. */
async function write(api, kind, slot, d, same) {
  await api.g.client.send(F.dump(kind, slot, d));
  if (!same(d, await read(api, kind, slot))) throw notTaken(`${NAME[kind]}`);
}
const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ---------------------------------------------------------------- kits
// The kits read from a unit: slot -> image, for the names of the pattern's parts and locks
const kitsRead = (g) => (keepOf(g).data.kits ??= new Map());
const kitName = (d) => (P.isEmpty(d) ? '(empty)' : P.nameOf(d));
const keepKit = (g, slot, d) => { kitsRead(g).set(slot, Uint8Array.from(d)); g.setSlotName?.('multi', 0, slot, kitName(d)); return d; };
export const kitAt = (g, slot) => kitsRead(g).get(slot) ?? null;
export async function kitFor(api, slot) { return kitAt(api.g, slot) ?? (api.g.connected === false ? null : keepKit(api.g, slot, await read(api, 'kit', slot))); }
let shownKit = null; // the kit image of the pattern shown last (def.groove.motion gets no api)
/** The kit shown is the one the unit plays: changes go out as they are made. */
const live = (ctx) => { const st = stateOf(ctx); return st.shown === undefined || st.shown === st.kit; };
const KIT_PARAMS = P.KIT_PARAMS.map((p) => ({ ...p, send: (v, ctx, d) => (live(ctx) ? p.send(v, ctx, d) : null) }));
async function useKit(api, slot) {
  const st = stateOf(api.g), d = await read(api, 'kit', slot);
  st.shown = slot; keepKit(api.g, slot, d);
  return P.isEmpty(d) ? P.newKit() : d;
}
async function openGlobal(api) {
  const st = stateOf(api.g);
  st.global = await current(api, 'global') & 7;
  const d = await read(api, 'global', st.global);
  P.useGlobal(api.g, d);
  return d;
}
const needGlobal = async (api) => { if (stateOf(api.g).base === undefined) await openGlobal(api); };
/** What reaches the unit only with Store. */
export const storedOnly = (a, b) => { const x = Uint8Array.from(a); for (let t = 0; t < 6; t++) x.set(b.slice(P.at(t, 7, 0), P.at(t, 9, 0)), P.at(t, 7, 0)); x.set(b.slice(F.KIT.mirrorX), F.KIT.mirrorX); x[F.KIT.spare] = b[F.KIT.spare]; return equal(x, b); };
let told = 0;
const tell = (api, text) => { if (Date.now() - told > 5000) { told = Date.now(); api.toast?.(text, 'warn', 12000); } };
const STORED = 'Changes here reach the unit with Store only: no message carries them one by one.';
const across = (keys) => TRACKS.flatMap((_, t) => keys.map((k) => `t${t}.${k}`));
const envelope = (stages) => (ps) => { const keys = Object.fromEntries(stages.map(([stage, i]) => [stage, ps[i]?.key])); return Object.values(keys).every(Boolean) ? { keys } : false; };
const kit = {
  key: 'multi', page: 'Kit', icon: '▦', label: 'Kit', size: F.KIT.size, autoLoad: true, init: P.newKit, params: KIT_PARAMS, cols: 3, mainlib: true,
  name: kitName, setName: P.putName, nameField: { ...P.nameField(), send: (d, ctx) => (live(ctx) ? msg(0x55, ...Array.from(d.slice(0, 11), (v) => v & 127)) : null) },
  sections: [{ key: 'tracks', label: 'All tracks' }, ...TRACKS.map((label, t) => ({ key: `t${t}`, label })), { key: 'env', label: 'Multi environment' }],
  multi: {
    page: 'All tracks', tab: 'tracks', label: 'Tracks', count: 6, section: (t) => `t${t}`, partLabel: (t) => TRACKS[t],
    columns: [{ label: 'Machine', params: ['Machine'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['PAN'] }, { label: 'Outputs AB, CD, EF', params: ['Out AB', 'Out CD', 'Out EF'] }],
    on: (t, d) => P.machineOf(d, t) !== 0,
    note: (ctx) => { const { base, span } = stateOf(ctx); return base === null ? 'The unit\'s base channel is off, so it takes no controllers. Set it on the Global page.' : base === undefined ? 'The tracks receive on the base channel and the ones after it. It is on the Global page.' : `The tracks receive on MIDI channels ${base + 1} to ${base + span}, set on the Global page.`; },
  },
  layout: [
    ...['Machine', 'Synthesis', 'Amplifier', 'Filter', 'Effects', 'LFO 1', 'LFO 2', 'LFO 3', 'MIDI', 'Trig and keys'].map((group) => ({ group })),
    { group: 'Joystick and keys', wide: true, rows: [{ label: 'Mirror', keys: across(['mirrorX', 'mirrorY']) }, ...['Joystick right', 'Joystick left', 'Joystick up', 'Joystick down', 'Key velocity', 'Key played'].flatMap((label, k) => [0, 1].map((n) => ({ label: `${label} ${n + 1}`, keys: across(['p', 'd', 'a'].map((x) => `a${k}${n}${x}`)) })))] },
    { group: 'Multi environment', wide: true },
  ],
  groupInfo: {
    Synthesis: { envelope: false }, Effects: { envelope: false },
    Amplifier: { envelope: envelope([['attack', 0], ['hold', 1], ['decay', 2], ['release', 3]]) }, Filter: { envelope: envelope([['attack', 4], ['decay', 5]]) },
    MIDI: { note: `The MIDI track of the same number, played by the pattern's MIDI notes. ${STORED}` }, 'Trig and keys': { note: STORED, envelope: false },
    'Joystick and keys': { note: `Each source moves two parameters. ${STORED}`, envelope: false }, 'Multi environment': { note: `What the keys do on the MULTI TRIG channel. ${STORED}` },
  },
  badge: (g) => (!g.connected ? null : live(g) ? (stateOf(g).base === null ? { text: 'Knobs not sent', kind: 'warn', title: 'The unit\'s BASE CHANNEL is off: select one on the Global page, so it takes controllers' } : { text: 'Live', kind: 'live', title: 'Changes are heard at once, except the cards that say Store. Store keeps them.' })
    : { text: 'Not live', kind: 'warn', title: `The unit plays kit ${ppp(stateOf(g).kit ?? 0)}. Play in the list loads this one there.` }),
  note: 'Changes are heard at once and kept only by Store. Get reads the kit as it is stored on the unit.',
  fetch: async (api) => { await needGlobal(api); const st = stateOf(api.g); st.kit = await current(api, 'kit') & 127; return useKit(api, st.kit); },
  sendAll: {
    label: 'Send', title: 'Play this kit on the unit. Nothing is stored. The MIDI, trig, joystick and multi settings go with Store only',
    build: (d, ctx) => { const st = stateOf(ctx); st.shown = st.kit ?? st.shown; return P.kitMessages(d, ctx); },
  },
  actions: [
    { label: 'Get edited kit', title: 'For a kit changed on the unit\'s panel and not saved there: the unit saves it in its slot, then it is read', run: async (api) => {
      const n = await current(api, 'kit') & 127;
      if (!(await api.confirm('Get edited kit', `The unit first saves the kit it plays over kit ${ppp(n)}. A dump holds stored kits only.`, 'Save and read'))) return;
      api.send(msg(0x59, n)); stateOf(api.g).kit = n;
      api.setData(await useKit(api, n)); api.refresh();
    } },
    { label: 'New kit', title: 'The unit\'s own new kit, here in the editor', run: async (api) => {
      if (await api.confirm('New kit', 'Replace the kit shown here with a new one? The unit keeps its own.', 'Replace')) { api.setData(P.newKit()); api.refresh(); }
    } },
  ],
  slots: {
    label: 'Kits', banks: [[0, 'Kits 1-128']], count: () => 128, slotLabel: (_b, i) => ppp(i), name: kitName, namesOnOpen: true,
    fetchName: async (api, _b, i) => { const d = await read(api, 'kit', i); kitsRead(api.g).set(i, d); return kitName(d); },
    fetch: (api, _b, i) => useKit(api, i),
    recall: (_b, i, ctx) => { stateOf(ctx).kit = i; return msg(0x58, i); },
    play: async (api, _b, i) => { api.send(msg(0x58, i)); stateOf(api.g).kit = i; api.g.emit?.('badge', 'multi'); },
    // the live messages and "save" first: they need no open page on the unit; then the dump, which holds the rest
    store: (_b, i, ctx, d) => { const st = stateOf(ctx); st.kit = i; st.shown = i; return [msg(0x58, i), ...P.kitMessages(d, ctx), msg(0x59, i), Array.from(F.dump('kit', i, d)), msg(0x58, i)]; },
    stored: async (api, _b, i, d) => {
      const now = await read(api, 'kit', i);
      keepKit(api.g, i, now);
      if (equal(now, d)) return true;
      if (storedOnly(now, d)) tell(api, `Kit ${ppp(i)} is stored without its MIDI, trig, joystick and multi settings. For those, open ${RECEIVE} on the unit, then Store again.`);
      else tell(api, notTaken('kit').message);
      return false;
    },
    storeQuestion: (_b, i, ctx, d) => { const name = ctx?.names?.multi?.get(`0:${i}`); return `Store "${P.nameOf(d)}" over kit ${ppp(i)}${name && name !== '(empty)' ? ` "${name}"` : ''}?`; },
    note: () => `Play loads a kit on the unit, and the unit then keeps it as the kit of its current pattern. For a complete Store the unit waits at ${RECEIVE}.`,
  },
  receive: (raw, d, ctx) => {
    const { base, span } = stateOf(ctx), t = (raw[0] & 15) - base, p = P.ccParam(raw[1]);
    if ((raw[0] & 0xf0) !== 0xb0 || base === undefined || base === null || t < 0 || t >= span || !p || !live(ctx)) return null;
    const out = Uint8Array.from(d);
    out[p[0] < 0 ? F.KIT.level + t : P.at(t, p[0], p[1])] = raw[2];
    return out;
  },
  toSyx: (d, ctx) => F.dump('kit', stateOf(ctx).shown ?? 0, d), fromSyx: (msgs) => { const m = msgs.find((r) => F.kindOf(r) === 'kit'); return m ? F.dataOf('kit', m) : null; },
  category: () => 'none', patchKinds: ['multi', 'patch'], toCommon: T.kitToCommon, fromCommon: T.kitFromCommon,
};

// ---------------------------------------------------------------- global slots
const SETTINGS = ['Unit', 'Channels', 'Control in', 'Control out'];
const sameGlobal = (a, b) => equal(a, b);
const global = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: F.GLOBAL.size, autoLoad: true, init: P.newGlobal, params: P.GLOBAL_PARAMS, cols: 4, mainlib: false, notLive: true,
  sections: [{ key: 'settings', label: 'Settings' }, { key: 'map', label: 'Multi map' }, ...TRACKS.map((_, t) => ({ key: `m${t}`, label: `MIDI track ${t + 1}` }))],
  layout: [...SETTINGS, ...Array.from({ length: 32 }, (_, z) => `Zone ${z + 1}`), ...TRACKS.map((_, t) => `MIDI track ${t + 1}`)].map((group) => ({ group })),
  multi: {
    page: 'MIDI channels', label: 'MIDI tracks', count: 6, section: (t) => `m${t}`, partLabel: (t) => `MIDI track ${t + 1}`,
    columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'CC 1 to CC 4: controllers sent', params: ['CC 1', 'CC 2', 'CC 3', 'CC 4'] }],
    note: (ctx) => { const { base, span } = stateOf(ctx); return `The channels the MIDI tracks send on. ${base === undefined || base === null ? 'The synth tracks receive on the base channel and the ones after it' : `The synth tracks receive on channels ${base + 1} to ${base + span}`} (Global page). Send there puts the changes on the unit.`; },
  },
  groupInfo: { Channels: { note: 'AUTO TRACK, MULTI TRIG and MULTI MAP take the channels right after the tracks. You only turn them on or off.' } },
  name: () => '',
  note: (ctx) => `Global slot ${(stateOf(ctx).global ?? 0) + 1}. Send writes it. The unit must wait at ${RECEIVE}.`,
  fetch: openGlobal,
  actions: [
    { label: 'Send', title: 'Write this global slot on the unit and use it', run: async (api) => {
      const st = stateOf(api.g), d = Uint8Array.from(api.data);
      await write(api, 'global', st.global, d, sameGlobal);
      api.send(msg(0x56, st.global)); P.useGlobal(api.g, d); api.toast(`Global slot ${st.global + 1} sent`, 'good', 1500); api.g.emit?.('badge', 'multi');
    } },
    { label: 'Default settings', title: 'The unit\'s own global settings, here in the editor', run: async (api) => {
      if (await api.confirm('Default settings', 'Replace the settings shown here with the unit\'s defaults? Send writes them.', 'Replace')) { api.setData(P.newGlobal()); api.refresh(); }
    } },
  ],
  slots: {
    label: 'Global slots', banks: [[0, 'Slots 1-8']], count: () => 8, slotLabel: (_b, i) => String(i + 1), name: () => '', namesOnOpen: false, scannable: () => false,
    fetch: async (api, _b, i) => { const st = stateOf(api.g), d = await read(api, 'global', i); st.global = i; api.send(msg(0x56, i)); P.useGlobal(api.g, d); return d; },
    store: (_b, i, _ctx, d) => [Array.from(F.dump('global', i, d))],
    stored: async (api, _b, i, d) => { if (sameGlobal(d, await read(api, 'global', i))) { if (i === stateOf(api.g).global) { api.send(msg(0x56, i)); P.useGlobal(api.g, d); } return true; } tell(api, notTaken('global slot').message); return false; },
    note: () => 'Edit opens a slot and makes it the one the unit uses.',
  },
  toSyx: (d, ctx) => F.dump('global', stateOf(ctx).global, d), fromSyx: (msgs) => { const m = msgs.find((r) => F.kindOf(r) === 'global'); return m ? F.dataOf('global', m) : null; },
};

// ---------------------------------------------------------------- patterns and songs
const BANKS = [...'ABCDEFGH'].map((c, i) => [i, `Bank ${c}`]);
const songNames = new Map();
/** Read the pattern's kit, so its parts and locks have names; no kit is no error. */
export async function patternKit(api, p) { try { shownKit = await kitFor(api, p.image[F.PATTERN.kit] & 127); } catch (err) { if (err?.cancelled) throw err; shownKit = null; } return shownKit; }
/** The kit the unit plays has changes here that were not stored. */
const kitEdited = ({ g }) => { const st = stateOf(g), was = kitAt(g, st.kit), d = g.loadedKeys?.has('multi') && st.shown === st.kit ? g.objectData?.multi : null; if (!was || !d) return false; const ref = P.isEmpty(was) ? P.newKit() : was; return d.some((v, i) => v !== ref[i]); };
/** The unit goes to a pattern: its kit is loaded with it. */
const playPattern = choosePattern({
  slot: (b, i) => 16 * b + i, here: (api) => current(api, 'pattern'), edited: kitEdited,
  text: (n) => `The unit goes to ${P.patternText(n)} as it is stored there, with its kit. Changes to a kit that were not stored are lost.`,
  select: (api, n) => {
    const st = stateOf(api.g), p = keepOf(api.g).get(`pattern${n >> 4}:${n & 15}`);
    if (kitEdited(api)) api.g.loadedKeys.delete('multi'); // (the unit drops them)
    api.send(msg(0x57, n)); st.pattern = n; if (p) st.kit = p.image[F.PATTERN.kit] & 127;
    api.g.emit?.('badge', 'multi');
  },
});
export const groove = {
  pages: ['pattern', 'song'], ppq: G.PPQ, parts: G.PARTS.map(({ key, label, t, midi }) => ({ key, label, kind: 'melodic', channel: midi ? 9 + t : t, vel: G.VEL })),
  patterns: keepReads({
    label: 'Pattern', play: playPattern, current: async (api) => { const n = await current(api, 'pattern'); return { bank: n >> 4, index: n & 15 }; }, banks: BANKS, count: 16, slotLabel: (b, i) => P.patternText(16 * b + i),
    empty: (b, i) => G.toModel(G.emptyPattern(), 16 * b + i),
    read: async (api, b, i) => { await needGlobal(api); const p = G.toModel(await read(api, 'pattern', 16 * b + i), 16 * b + i, api.g); return G.withKit(p, await patternKit(api, p)); },
    writable: () => true,
    write: async (api, b, i, p) => { const { data, report } = G.toImage(p); await write(api, 'pattern', 16 * b + i, data, G.samePattern); return report; },
    toSyx: (p, b, i) => F.dump('pattern', 16 * b + i, G.toImage(p).data),
    grids: [[G.STEP, '1/16']], lengthTicks: true, lengths: () => Array.from({ length: 63 }, (_, i) => [(i + 2) * G.STEP, `${i + 2} steps`]),
    limits: { grid: G.STEP, length: G.STEPS * G.STEP, velocity: [1, 127], maxGate: G.STEP },
    note: () => `A step is a sixteenth note. A step holds notes, no velocity and no length: those are the kit's. Trig types, locks, arpeggiators and scales: Steps page. For Send the unit waits at ${RECEIVE}.`,
  }, { key: (b, i) => `pattern${b}:${i}`, opened: (api, p) => { shownKit = kitAt(api.g, p.image[F.PATTERN.kit] & 127); } }),
  songs: keepReads({
    label: 'Song', count: 24, slotLabel: (i) => `${pp(i)} ${songNames.get(i) ?? ''}`.trim(),
    read: async (api, i) => { const s = G.songModel(await read(api, 'song', i)); songNames.set(i, s.name); return s; },
    write: async (api, i, s) => {
      const d = G.songBytes(s);
      await write(api, 'song', i, d, G.sameSong);
      songNames.set(i, P.nameOf(d));
      if (await current(api, 'song') === i) api.send(msg(0x6c, i)); // the unit plays a copy: load it again
    },
    patternChoices: () => [...Array.from({ length: 128 }, (_, n) => [n, P.patternText(n)]), [G.CMD, 'LOOP / JUMP / HALT']],
    pattern: (api, n, { held = false } = {}) => (n < 128 ? groove.patterns.open(api, n >> 4, n & 15) ?? (held ? null : groove.patterns.read(api, n >> 4, n & 15)) : null),
    stepPattern: (step, p) => G.rowPattern(step, p),
    repeats: [1, 64], maxSteps: G.MAX_ROWS,
    columns: [
      { key: 'start', label: 'Start', min: 0, max: 62 }, { key: 'len', label: 'Steps', min: 2, max: 64, initial: 16 }, { key: 'transpose', label: 'Transpose', min: -48, max: 48 },
      { key: 'bpm', label: 'BPM', options: [[0, '---'], ...Array.from({ length: 481 }, (_, i) => [i + 20, String(i + 20)])] },
      { key: 'to', label: 'To row', min: 1, max: 200 }, { key: 'loops', label: 'Loops', min: 0, max: 63 },
    ],
    slotNote: (_api, _i, s) => ({ text: s.steps.some((x) => x.pattern >= 128) ? '"To row" back is a loop (0 loops: endless), forward a jump, its own row a halt.' : 'BPM "---": the tempo goes on.', title: 'Start, Steps, Transpose and BPM belong to pattern rows; To row and Loops to LOOP / JUMP / HALT rows. The song\'s name, mutes and the transposes of each track are on the Song tracks page.' }),
    note: 'The song\'s name, and the mutes and transposes of each track, are on the Song tracks page.',
  }, { key: (i) => `song${i}` }),
  transport: {
    tempo: { min: 30, max: 300, step: 1 }, start: () => [0xfa], cont: () => [0xfb], stop: () => [0xfc],
    unitNote: 'Play on the Pattern page selects the pattern shown, as stored in the unit. Select a song on the Song tracks page. It follows this clock with TEMPO SYNC on EXT MIDI CLK and TRANSPORT IN on ACCEPT (Global page).',
  },
  motion: { perStep: true, controls: (p, part) => G.lanes(p, part, shownKit) },
  ctlLabel: (ctl, e) => G.laneOf(ctl, e?.part, shownKit)?.label ?? String(ctl),
  ctlRange: (ctl) => { const l = G.laneOf(ctl); return l ? { min: l.min, max: l.max } : { min: 0, max: 127 }; },
  audition: (part, note, vel, ctx) => {
    const st = stateOf(ctx), key = part?.key ?? part, t = Number(String(key).slice(1)) - 1;
    if (String(key)[0] !== 'T' || st.base === null || t >= st.span) return []; // a MIDI track plays another instrument
    const ch = ((st.base ?? 0) + t) & 15;
    return [[0x90 | ch, note, vel], [0x80 | ch, note, 0]];
  },
  fileName: (b, i) => `Monomachine ${P.patternText(16 * b + i)}`,
};

// ---------------------------------------------------------------- monitor text, library
const COMMANDS = { 0x55: 'kit name', 0x56: 'load global slot', 0x57: 'choose pattern', 0x58: 'load kit', 0x59: 'save kit', 0x5b: 'machine', 0x5c: 'outputs and input', 0x5d: 'waveform', 0x5e: 'waveform request', 0x61: 'tempo', 0x6c: 'load song', 0x6d: 'save song', 0x70: 'status request', 0x71: 'set status', 0x72: 'status' };
function describe(raw) {
  if (!F.isUnit(raw)) return null;
  const kind = F.kindOf(raw), asked = Object.keys(REQUEST).find((k) => REQUEST[k] === raw[6]);
  if (asked) return `Monomachine request: ${NAME[asked]} ${slotText(asked, raw[7])}`;
  if (isWave(raw)) { const w = parseWave(raw); return w ? `Monomachine waveform ${waveText(w.slot)} ${w.name}` : 'Monomachine waveform (damaged)'; }
  if (!kind) return `Monomachine: ${COMMANDS[raw[6]] ?? `message ${raw[6].toString(16)}h`}`;
  const p = F.parse(raw);
  if (!p) return `Monomachine ${NAME[kind]} (damaged)`;
  return `Monomachine ${NAME[kind]} ${slotText(kind, p.slot)}${kind === 'kit' || kind === 'song' ? ` ${kitName(p.data)}` : ''}`.trimEnd();
}
function libraryItems(msgs) {
  return msgs.filter(F.isUnit).map((m, i) => {
    const p = F.parse(m), w = p ? null : parseWave(m);
    if (w) return { key: `wave${w.slot}`, label: `Waveform ${waveText(w.slot)}`, name: w.name, object: null, msgs: [m] };
    if (!p) return { key: `x${i}`, label: describe(m), name: '', object: null, msgs: [m] };
    const { kind, slot, data } = p, named = kind === 'kit' || kind === 'song';
    if (kind === 'kit' && P.isEmpty(data)) return { key: `kit${slot}`, label: `Kit ${slotText(kind, slot)} (empty)`, name: '', object: null, msgs: [m] };
    return { key: `${kind}${slot}`, label: `${NAME[kind][0].toUpperCase()}${NAME[kind].slice(1)} ${slotText(kind, slot)}`, name: named && !P.isEmpty(data) ? P.nameOf(data) : '', object: { kit: 'multi', global: 'global' }[kind] ?? null, data, msgs: [m] };
  });
}

// ---------------------------------------------------------------- pages of its own, dump, definition
const page = (key, label, icon, open) => ({ key, label, icon, view: (root, g) => {
  let v = null, gone = false;
  open().then((show) => { if (!gone) v = show(root, g, def); }).catch((err) => g.error?.(err, label));
  return { destroy: () => { gone = true; v?.destroy?.(); } };
} });
const pages = [
  page('mnm-steps', 'Steps', '▤', () => import('./elektron-mnm-steps.js').then((m) => m.stepsPage)),
  page('mnm-songs', 'Song tracks', '◫', () => import('./elektron-mnm-steps.js').then((m) => m.songPage)),
];
const steps = (kind, entry, from, n, seconds) => Array.from({ length: n }, (_, k) => ({ label: `${NAME[kind]} ${slotText(kind, from + k)}`, entry, group: { kit: 'Kits', pattern: 'Patterns', song: 'Songs', global: 'Global slots' }[kind], bytes: () => msg(REQUEST[kind], from + k), accept: (raw) => F.kindOf(raw) === kind && raw[9] === from + k, expect: 1, timeout: TIME[kind], retry: 1, seconds }));

const def = {
  deviceIds: ['elektron-monomachine'],
  coverage: 'Edits the Monomachine\'s 128 kits, 128 patterns (with parameter locks), 24 songs and 8 global slots. Also the MKII\'s 64 user waveforms. For OS 1.32B, SFX-60 and SFX-6, both generations. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x20, 0x3c] },
  deviceId: false,
  identity: false, // the OS answers no identity request
  describeIdentity: () => null,
  speedTest: { read: true },
  minGap: 20,
  gapAfter: (bytes) => (bytes?.[0] !== 0xf0 ? 0 : Math.ceil(bytes.length * 0.32) + (bytes.length > 100 ? 60 : 5)),
  link: ({ input, output }) => ({ key: 'din', label: `MIDI ("${output || input || ''}")`, short: 'DIN', can: ['sysex', 'notes', 'cc', 'pc', 'reply'], note: 'MIDI IN and OUT: everything both ways. A kit takes 0.2 seconds, a pattern up to 0.7, a waveform 2.3.' }),
  unitSetup: [
    { name: 'SYSEX RECV', value: 'WAITING...', where: 'GLOBAL > FILE > SYSEX RECV, MODE ORIG, {enter} ENTER', need: 'sending patterns, songs and global slots, and a complete Store of kits.', more: 'The unit takes dumps only while this page waits. Reading, playing and live changes work at any time.' },
    { name: 'DIGIPRO MGR', value: 'WAITING...', where: 'GLOBAL > FILE > DIGIPRO MGR > RECEIVE, POS ORG, {enter} ENTER', need: 'sending waveforms.', when: 'MKII', more: 'Leave the page with EXIT afterwards: the unit then writes the waveforms.' },
  ],
  describe, libraryItems, simulate, pages, groove, wavetables,
  recognise: (raw) => F.kindOf(raw) !== null && F.isUnit(raw),
  isOwn: F.isUnit,
  isRequest: (raw) => F.isUnit(raw) && (Object.values(REQUEST).includes(raw[6]) || raw[6] === 0x70 || raw[6] === 0x5e),
  objects: [global, kit],
  requests: [
    ...['kit', 'pattern', 'song', 'global'].map((k) => ({ label: `${NAME[k][0].toUpperCase()}${NAME[k].slice(1)} ${slotText(k, 0)}`, bytes: () => msg(REQUEST[k], 0), needs: 'reply' })),
    { label: 'Kit in use', bytes: () => msg(0x70, STATUS.kit), needs: 'reply' },
  ],
  fullDump: [
    ...steps('global', 'Global slots', 0, 8, 0.1), ...steps('kit', 'Kits', 0, 128, 0.4),
    ...BANKS.flatMap(([b]) => steps('pattern', `Patterns, bank ${'ABCDEFGH'[b]}`, 16 * b, 16, 0.8)), ...steps('song', 'Songs', 0, 24, 1),
  ],
  midiNotes: [
    'Each track plays on its own channel, from the base channel up (channels 1 to 6 as delivered). The AUTO TRACK channel plays the track selected on the unit.',
    'Controllers of a track: 7 is its level, 10 its pan. 48-55 are synthesis, 56-63 amplifier, 72-79 filter, 80-87 effects, 88-95 LFO 1, 104-111 LFO 2 and 112-119 LFO 3.',
    'Pitch bend, the modulation wheel and controller 2 are the joystick.',
    'A program change on the base channel selects a pattern, with PRG CHANGE IN on BASE.',
  ],
};
export default def;
export const _test = { kit, global, KIT_PARAMS, describe, libraryItems, live, openGlobal };
