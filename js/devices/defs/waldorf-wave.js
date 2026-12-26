// Waldorf Wave: sounds, performances, wavetables, tables and settings, from its system software 1.700 (68000).
// Every message here was run through that program (tests/waldorf-wave-emu.test.js), not on a unit.
// Messages: waldorf-wave-codec.js; parameters: -params.js; docs/devices/waldorf-wave.md.
//
// The Wave always plays a performance: eight instruments, each with a sound (a001-b128), and eight external MIDI parts. A
// sound's changes stay in its own edit buffer until it is stored. The software answers few requests: of the sounds a001-a008,
// of the performances B120, no user wavetable; the rest comes from its SysEx Transfer page. Its receiver has its own limits
// (no store into sound bank B, a stored performance goes where the current one is), which the messages here go around.

import { toast } from '../../core/ui/dom.js';
import { byteName, changedAt, charRange } from '../generic/namefield.js';
import * as X from './waldorf-wave-codec.js';
import * as P from './waldorf-wave-params.js';
import { soundToCommon, soundFromCommon, perfToCommon, perfFromCommon } from './waldorf-wave-translate.js';
import { waveWavetables, firstWave } from './waldorf-wave-wavetable.js';
import { simulate } from './waldorf-wave-sim.js';

const { M } = X;
const dev = (ctx) => ctx?.deviceId ?? 0x7f;
const ASKED = 247; // B120, the only performance the unit sends when asked
/** What the pages edit, and what is known of the unit: the current performance and the sound of each instrument. */
const unit = { inst: 0, perf: null, sounds: [], tuning: 0, velocity: 0, table: X.FIRST_USER_TABLE, watched: new WeakSet() };

const NAMES = { chars: charRange(32, 122), help: '16 characters: letters, digits and signs; not { | } ~' };
const SOUND_NAME = { ...byteName({ at: 0xf0, length: 16 }), ...NAMES };
const PERF_NAME = { ...byteName({ at: 0x20, length: 16 }), ...NAMES };
const NAME_KEYS = Array.from({ length: 16 }, (_, i) => `name${i + 1}`);
export const soundName = (d) => SOUND_NAME.get(d).trim();
export const perfName = (d) => PERF_NAME.get(d).trim();

const is = (id, ok = () => true) => (raw) => { const m = X.parse(raw); return m?.id === id && ok(m); };
async function ask(api, bytes, match) {
  const t = api.g.transport;
  if (t?.on && !unit.watched.has(t)) { unit.watched.add(t); t.on('connection', () => { unit.perf = null; unit.sounds = []; }); }
  const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => match(raw), timeout: 3000 });
  return X.parse(Uint8Array.from(r.raw ?? r)).data;
}
const now = (ctx) => (ctx?.loaded?.has?.('multi') ? ctx.data?.multi : null); // the performance, when the page holds the unit's
const soundAt = (d, i) => (d[X.instAt(i) + 1] & 1) * 128 + (d[X.instAt(i)] & 127);
const learn = (d) => { unit.sounds = Array.from({ length: X.INSTRUMENTS }, (_, i) => soundAt(d, i)); };
/** Instrument i plays sound n from now on. */
function pick(ctx, i, n) {
  unit.sounds[i] = n;
  const d = now(ctx);
  if (d) { d[X.instAt(i)] = n & 127; d[X.instAt(i) + 1] = n >> 7; }
  return M.pickSound(dev(ctx), i, n);
}
let said = 0;
/** A change of a whole block goes out only when the page holds the unit's own values. */
const known = (key, what, build) => (p, v, d, ctx) => {
  if (!ctx?.loaded || ctx.loaded.has(key)) return build(d, ctx);
  if (Date.now() - said > 6000) { said = Date.now(); toast(`Not sent: ${what} go out all together, so read them first (Get from device).`, 'warn', 6000); }
  return null;
};

// ------------------------------------------------------------------ sound
const FROM_PANEL = 'on the Wave, SysEx Transfer, Sound; this page takes it';
/** The edit buffer of sound a001-a008. */
const readSound = async (api, n) => X.cleanSound((await ask(api, M.request(dev(api.ctx), 0x40, n), is(0x00, (m) => m.data[2] === n))).slice(3));
const soundsIn = (msgs) => msgs.map((r) => X.parse(r)).filter((m) => m?.id === 0x00).map((m) => X.cleanSound(m.data.slice(3)));
const STAGES = Array.from({ length: 8 }, (_, i) => i);
const key2 = (n) => `s${n.toString(16).padStart(2, '0')}`;

const soundObj = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: X.SOUND, init: X.initSound, params: P.SOUND_PARAMS, sections: P.SECTIONS, cols: 2, fetchOnOpen: false,
  layout: [...new Set(P.GROUPS.map((g) => g[1]))].map((group) => ({ group, ...(group === 'Wave envelope' ? { wide: true } : {}) })),
  groupInfo: {
    'Wave envelope': { envelope: (_ps, d) => ({ times: STAGES.map((i) => key2(0x87 + 2 * i)), levels: STAGES.map((i) => key2(0x88 + 2 * i)), start: 0, sustain: d[0x9b] }) },
    'Free envelope': { envelope: { times: ['s9f', 'sa1', 'sa3', 'sa5'], levels: ['sa0', 'sa2', 'sa4', 'sa6'], start: 0, sustain: 2 } },
    'Amplifier envelope modulation': { envelope: false }, 'Filter envelope modulation': { envelope: false }, 'Control delay': { envelope: false },
    'Highpass (Dual)': { note: 'Plays with filter type Dual.' },
    'Control shaper': { draw: ({ data }) => P.curve(Array.from(data.slice(0xd4, 0xdd)), { label: 'Input (across) and output (up)' }) },
  },
  target: {
    label: 'Edit', title: 'The instrument of the performance playing now',
    options: () => Array.from({ length: X.INSTRUMENTS }, (_, i) => [i, `Instrument ${i + 1}${unit.sounds[i] === undefined ? '' : ` (${X.soundSlot(unit.sounds[i])})`}`]),
    value: () => unit.inst, set: (v) => { unit.inst = Number(v); },
  },
  note: `Changes play at once and stay with the sound until it is stored. The Wave sends only a001-a008 when asked; for others: ${FROM_PANEL}.`,
  name: soundName, setName: (d, n) => SOUND_NAME.set(d, n),
  nameField: { ...SOUND_NAME, keys: NAME_KEYS, send: (d, ctx, before) => changedAt(d, before, 0xf0, 16).map((i) => M.soundParam(dev(ctx), unit.inst, 0xf0 + i, d[0xf0 + i])) },
  fetch: async (api) => {
    const n = unit.sounds[unit.inst];
    if (n === undefined) throw new Error(`Which sound instrument ${unit.inst + 1} plays is not known yet: open one from the list. Or ${FROM_PANEL}.`);
    if (n > 7) throw new Error(`The Wave does not send ${X.soundSlot(n)} when asked. Instead: ${FROM_PANEL}.`);
    api.send(pick(api.ctx, unit.inst, n)); // the panel may have changed it; the sound's changes stay
    return readSound(api, n);
  },
  sendParam: (p, _v, d, ctx) => M.soundParam(dev(ctx), unit.inst, p.offset, d[p.offset]),
  sendAll: { label: 'Send to edit buffer', title: 'Send the whole sound to the instrument; nothing is stored', build: (d, ctx) => M.editSound(dev(ctx), unit.inst, d) },
  toSyx: (d, ctx) => M.editSound(dev(ctx), 0, d),
  fromSyx: (msgs) => soundsIn(msgs)[0] ?? null,
  receive: (raw, d) => {
    const m = X.parse(raw);
    if (m?.id === 0x00) { if (m.data[0] < 8) unit.sounds[m.data[0]] = (m.data[1] & 1) * 128 + m.data[2]; return m.data[0] === unit.inst ? X.cleanSound(m.data.slice(3)) : null; }
    if (m?.id !== 0x09 || m.data[0] !== unit.inst) return null;
    const out = Uint8Array.from(d); out[((m.data[1] << 4) | m.data[2]) & 255] = m.data[3]; return out;
  },
  actions: [{ label: 'Init', title: 'The unit\'s own starting sound', run: (api) => { const d = X.initSound(); api.setData(d); api.send(M.editSound(dev(api.ctx), unit.inst, d)); } }],
  slots: {
    label: 'Sounds', banks: [[0, 'Bank a (a001-a128)'], [1, 'Bank b (b001-b128)']], count: 128, slotLabel: (b, i) => X.soundSlot(128 * b + i),
    scannable: (b) => !b, name: soundName, writable: (b) => !b, namesOnOpen: false,
    note: (b) => (b ? 'Bank b: Play only. The Wave does not send these when asked, and over MIDI it stores into bank a only.' : 'The Wave sends the names and data of a001-a008 only. Store writes any sound of bank a.'),
    scanBank: async (api, _b, onName) => { for (let i = 0; i < 8; i++) onName(i, soundName(await readSound(api, i))); },
    recall: (b, i, ctx) => pick(ctx, unit.inst, 128 * b + i),
    play: (api, b, i) => api.send(pick(api.ctx, unit.inst, 128 * b + i)),
    fetch: async (api, b, i) => {
      const n = 128 * b + i;
      api.send(pick(api.ctx, unit.inst, n));
      if (n > 7) throw new Error(`${X.soundSlot(n)} is now on instrument ${unit.inst + 1}, but the Wave does not send it when asked. Instead: ${FROM_PANEL}.`);
      return readSound(api, n);
    },
    store: (b, i, ctx, d) => M.storeSound(dev(ctx), 128 * b + i, d),
  },
  toCommon: soundToCommon, fromCommon: soundFromCommon,
  generator: { exclude: ['Not used'] },
};

// ------------------------------------------------------------------ performance
const PERF_PANEL = 'on the Wave, SysEx Transfer, Perf.; this page takes it';
const readGlobal = async (api) => X.cleanGlobal(await ask(api, M.request(dev(api.ctx), 0x46), is(0x06)));
/** Bank select and program change that open performance n. */
const perfChange = (g, n, ctx) => M.openPerf(g ?? { 0x0d: (ctx?.channel ?? 0) + 1 }, n);
/** The unit's global settings once they were read (at connecting), else null: a performance is stored through a program change. */
const settings = (ctx) => (!ctx?.loaded ? X.initGlobal() : ctx.loaded.has('global') ? ctx.data?.global ?? null : null);
function perfOf(m) {
  unit.perf = (m.data[0] & 1) * 128 + m.data[1];
  const d = X.cleanPerf(m.data.slice(2));
  learn(d);
  return d;
}
const perfNumber = () => unit.perf ?? 0;
async function readPerf(api) {
  const d = perfOf({ data: await ask(api, M.request(dev(api.ctx), 0x41), is(0x01)) });
  api.send(M.perf(dev(api.ctx), ASKED, d)); // so the changes made here reach the one shown
  return d;
}
const perfObj = {
  key: 'multi', page: 'Performance', icon: '▤', label: 'Performance', size: X.PERF, init: X.initPerf, params: P.PERF_PARAMS, sections: P.PERF_SECTIONS, cols: 3, fetchOnOpen: false,
  namesFrom: ['sound'],
  multi: {
    tab: 'parts', label: 'Instruments and external parts', count: X.INSTRUMENTS + X.EXTERNALS, section: (i) => (i < 8 ? `inst${i}` : `ext${i - 8}`), partLabel: (i) => (i < 8 ? `Inst ${i + 1}` : `Ext ${i - 7}`),
    on: (i, d) => (i < 8 ? d[X.instAt(i) + 3] > 0 && !d[X.instAt(i) + 0x0d] : d[X.extAt(i - 8) + 0x13] > 0 && !d[X.extAt(i - 8) + 0x0a]),
    channels: Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)]),
    columns: [
      { label: 'Plays from', params: ['Source', 'Keys'], role: 'on' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Sound / program', params: ['Sound', 'Bank', 'Program'], role: 'patch' },
      { label: 'Volume', params: ['Volume'] }, { label: 'Panning', params: ['Panning'] }, { label: 'Output', params: ['Output', 'MIDI output'] },
    ],
    note: 'External parts play other instruments over the Wave\'s MIDI outputs.',
  },
  note: `Changes play at once. Get from device opens performance B120, the only one the Wave sends when asked; for others: ${PERF_PANEL}.`,
  name: perfName, setName: (d, n) => PERF_NAME.set(d, n),
  nameField: { ...PERF_NAME, keys: NAME_KEYS, send: (d, ctx, before) => changedAt(d, before, 0x20, 16).map((i) => M.perfParam(dev(ctx), 0x20 + i, d[0x20 + i])) },
  fetch: readPerf,
  sendParam: (p, _v, d, ctx) => {
    if (p.picks) return pick(ctx, p.part, soundAt(d, p.part));
    if (p.offset < 0x40) return M.perfParam(dev(ctx), p.offset, d[p.offset]);
    const [part, first] = p.offset < 0x140 ? [(p.offset - 0x40) >> 5, 0x40] : [8 + Math.floor((p.offset - 0x140) / 0x18), 0x140];
    return M.partParam(dev(ctx), part, p.offset - (part < 8 ? first + 0x20 * part : first + 0x18 * (part - 8)), d[p.offset]);
  },
  sendAll: { label: 'Send to edit buffer', title: 'Send the whole performance to the unit and play it; nothing is stored', build: (d, ctx) => { learn(d); return editPerf(dev(ctx), perfNumber(), d); } },
  toSyx: (d, ctx) => editPerf(dev(ctx), perfNumber(), d),
  fromSyx: (msgs) => { const m = msgs.map((r) => X.parse(r)).find((x) => x?.id === 0x01); return m ? X.cleanPerf(m.data.slice(2)) : null; },
  receive: (raw, d) => {
    const m = X.parse(raw);
    if (m?.id === 0x01) return perfOf(m);
    const at = m?.id === 0x0a ? m.data[0] : m?.id === 0x0b && m.data[0] < 16 ? (m.data[0] < 8 ? X.instAt(m.data[0]) : X.extAt(m.data[0] - 8)) + m.data[1] : -1;
    if (at < 0 || (m.id === 0x0a && at > 0x3f) || (m.id === 0x0b && m.data[1] >= (m.data[0] < 8 ? 0x20 : 0x18))) return null;
    const out = Uint8Array.from(d); out[at] = m.data.at(-1);
    if (m.id === 0x0b && m.data[0] < 8 && m.data[1] < 2 && unit.sounds[m.data[0]] !== undefined) {
      const was = unit.sounds[m.data[0]];
      unit.sounds[m.data[0]] = m.data[1] ? (was & 127) | (m.data[2] << 7) : (was & 128) | m.data[2];
    }
    return out;
  },
  actions: [{ label: 'Init', title: 'The unit\'s own starting performance', run: (api) => { const d = X.initPerf(); api.setData(d); api.send(perfObj.sendAll.build(d, api.ctx)); } }],
  slots: {
    label: 'Performances', banks: [[0, 'Bank A (A001-A128)'], [1, 'Bank B (B001-B128)']], count: 128, slotLabel: (b, i) => X.perfSlot(128 * b + i),
    scannable: () => false, name: perfName, writable: () => true,
    note: 'Store writes into any performance and opens it. The Wave sends the data of B120 only.',
    recall: (b, i, ctx) => { unit.perf = 128 * b + i; unit.sounds = []; return perfChange(ctx?.loaded?.has?.('global') ? ctx.data.global : null, unit.perf, ctx); },
    play: async (api, b, i) => {
      const g = await readGlobal(api);
      if (g[0x24] === 1) throw new Error('The unit uses program changes for sounds only: set Program changes to performances or both (Global page).');
      if (g[0x06]) throw new Error('The performance program map is on in the unit: switch it off to open performances by number (Global page).');
      unit.perf = 128 * b + i; unit.sounds = []; api.g.loadedKeys?.delete('multi');
      api.send(perfChange(g, unit.perf, api.ctx));
    },
    fetch: async (api, b, i) => {
      const n = 128 * b + i;
      if (n === ASKED) return readPerf(api);
      await perfObj.slots.play(api, b, i);
      throw new Error(`${X.perfSlot(n)} is open on the unit, but the Wave does not send it when asked. Instead: ${PERF_PANEL}.`);
    },
    store: (b, i, ctx, d) => {
      const g = settings(ctx);
      if (!g) throw new Error('Read the Global page first: storing a performance depends on its program change settings.');
      unit.perf = 128 * b + i; learn(d);
      return M.storePerfs(dev(ctx), g, [[unit.perf, d]]);
    },
  },
  toCommon: perfToCommon, fromCommon: perfFromCommon,
};
// A performance for the edit buffer carries a mark in a byte no page shows, so a send from a library is not taken for a
// dump to be put back into its slot (tidySend); the mark is taken out again.
const editPerf = (n, slot, d) => { const x = X.cleanPerf(d); x[X.PERF_MARK] = X.VALID; return [X.frame(n, 0x01, [slot >> 7, slot & 127, ...x]), M.perfParam(n, X.PERF_MARK, 0)]; };

// ------------------------------------------------------------------ settings
const CH = Array.from({ length: 29 }, (_, i) => i);
const globalObj = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: X.GLOBAL, init: X.initGlobal, params: P.GLOBAL_PARAMS, sections: P.GLOBAL_SECTIONS, cols: 3, autoLoad: true,
  note: 'Changes are kept in the unit at once. The names of channels B 14-16 can only be set on the unit.',
  // the unit takes 352 of the 384 bytes: channel B 13 gets eight characters, the last three none
  nameField: CH.map((c) => ({ ...byteName({ at: 0x40 + 10 * c, length: c === 28 ? 8 : 9 }), chars: NAMES.chars, help: 'The name shown for this MIDI channel', label: `${c < 16 ? 'A' : 'B'} ${(c & 15) + 1}`, section: 'names', card: 'MIDI channel names', send: (d, ctx) => globalObj.sendParam(null, 0, d, ctx) })),
  fetch: readGlobal,
  sendParam: known('global', 'the settings', (d, ctx) => M.global(dev(ctx), d)),
  sendAll: { label: 'Send to unit', title: 'Replace all settings of the unit, its device number too', build: (d, ctx) => M.global(dev(ctx), X.cleanGlobal(d)) },
  toSyx: (d, ctx) => M.global(dev(ctx), X.cleanGlobal(d)),
  fromSyx: (msgs) => { const m = msgs.map((r) => X.parse(r)).find((x) => x?.id === 0x06); return m ? X.cleanGlobal(m.data) : null; },
  receive: (raw) => { const m = X.parse(raw); return m?.id === 0x06 ? X.cleanGlobal(m.data) : null; },
};

// ------------------------------------------------------------------ tables
const WRITES = 'Changes are written into the unit\'s memory at once.';
const four = (what) => [0, 1, 2, 3].map((i) => [i, `${what} ${i + 1}`]);
const tableObj = (o, { id, target, what, msg }) => ({
  label: o.page,
  fetch: async (api) => Uint8Array.from((await ask(api, M.request(dev(api.ctx), id + 0x40, unit[target]), is(id, (m) => m.data[0] === unit[target]))).slice(1)),
  target: { label: 'Table', options: () => four(what), value: () => unit[target], set: (v) => { unit[target] = Number(v); } },
  sendParam: known(o.key, 'the values of a table', (d, ctx) => msg(dev(ctx), unit[target], d)),
  sendAll: { label: 'Send to unit', title: 'Replace the selected table in the unit', build: (d, ctx) => msg(dev(ctx), unit[target], d) },
  toSyx: (d, ctx) => msg(dev(ctx), unit[target], d),
  fromSyx: (msgs) => { const m = msgs.map((r) => X.parse(r)).find((x) => x?.id === id); return m ? Uint8Array.from(m.data.slice(1)) : null; },
  receive: (raw) => { const m = X.parse(raw); return m?.id === id && m.data[0] === unit[target] ? Uint8Array.from(m.data.slice(1)) : null; },
  ...o,
});
const equal = () => Uint8Array.from({ length: 256 }, (_, i) => (i & 1 ? 64 : i >> 1));
const tuningObj = tableObj({
  key: 'system', page: 'Tuning tables', icon: '♮', size: 256, init: equal, params: P.TUNING_PARAMS, sections: P.TUNING_SECTIONS, layout: P.TUNING_LAYOUT,
  note: `The key each key plays and its detune in cents. An instrument uses a table through Tuning table, User 1-4. ${WRITES}`,
  actions: [{ label: 'Equal tuning', title: 'Every key plays itself', run: (api) => { const d = equal(); api.setData(d); api.send(M.tuning(dev(api.ctx), unit.tuning, d)); } },
    {
      label: 'Send as MIDI Tune', needs: 'reply', title: 'Send this page\'s values to the extra table MIDI Tune. User 1-4 stay as they are. Choose MIDI Tune as the Tuning table of an instrument to hear it',
      run: async (api) => {
        const r = await api.g.client.request(Uint8Array.from(M.request(dev(api.ctx), 0x45, unit.tuning)), { match: (_m, raw) => is(0x05)(raw), timeout: 3000 }); // its answer carries the unit's device number
        api.send(M.midiTune(X.parse(Uint8Array.from(r.raw ?? r)).dev, api.data));
        api.toast?.('Sent to the table MIDI Tune');
      },
    }],
}, { id: 0x05, target: 'tuning', what: 'Tuning table', msg: M.tuning });

const linear = () => Uint8Array.from({ length: 128 }, (_, i) => i);
const velocityObj = tableObj({
  key: 'utility', page: 'Velocity curves', icon: '⌁', size: 128, init: linear, params: P.VELOCITY_PARAMS, sections: P.VELOCITY_SECTIONS, cols: 1,
  note: `The velocity each velocity becomes. An instrument uses a curve through Velocity curve, User 1-4. ${WRITES}`,
  groupInfo: Object.fromEntries(P.VELOCITY_SECTIONS.map((s) => [`Velocity ${s.label}`, { wide: true, draw: ({ data }) => P.curve(Array.from(data.slice(1)), { label: 'Velocity played (across) and velocity heard (up), the whole curve' }) }])),
  actions: [{ label: 'Linear', title: 'Every velocity as played', run: (api) => { const d = linear(); api.setData(d); api.send(M.velocity(dev(api.ctx), unit.velocity, d)); } }],
}, { id: 0x04, target: 'velocity', what: 'Velocity curve', msg: M.velocity });

const straight = () => Uint8Array.from({ length: 256 }, (_, i) => i & 127);
const mapsObj = {
  key: 'master', page: 'Program maps', icon: '⇄', label: 'Program maps', size: 256, notLive: true, init: straight, params: P.MAP_PARAMS, sections: P.MAP_SECTIONS, namesFrom: ['sound', 'multi'], cols: 1,
  note: 'The performance or sound each program change opens, when its map is on (Global page). The Wave cannot send its maps, so this page starts straight; Send to unit replaces both. Its software mixes up the sound map: leave Sound program map off.',
  sendAll: { label: 'Send to unit', title: 'Replace both maps in the unit', build: (d) => mapsObj.toSyx(d), question: () => 'This replaces both program maps in the Wave. What they hold now cannot be read first.' },
  toSyx: (d) => [M.perfMap(X.mapWords(d.slice(0, 128))), M.soundMap(X.mapWords(d.slice(128)))],
  fromSyx: (msgs) => {
    let d = null;
    for (const r of msgs) { const m = X.parse(r); const map = X.wholeMap(m); if (map) (d ??= straight()).set(map, m.id === 0x08 ? 0 : 128); }
    return d;
  },
  actions: [{ label: 'Straight', title: 'Program change 0 opens the first, 1 the second...', run: (api) => api.setData(straight()) }],
};

const TABLE_NAME = { ...byteName({ at: 2 * X.POSITIONS, length: 9 }), chars: NAMES.chars, help: '9 characters: letters, digits and signs; not { | } ~' };
const tableData = (t) => P.positionData(t.list, t.name);
const tableMsg = (d, n, t) => M.table(n, t, TABLE_NAME.get(d), P.positionList(d));
const positionsObj = {
  key: 'setup', page: 'Wave positions', icon: '∿', label: 'Wave positions', size: P.TABLE_SIZE, notLive: true, init: () => P.positionData([0, ...Array(59).fill(X.NO_WAVE), 1]), params: P.POSITION_PARAMS, cols: 1,
  note: 'The wave at each position of a user wavetable; -1 leaves it to the unit, which blends the waves on both sides. The Wave does not send its tables when asked: on the Wave, SysEx Transfer, Tables, Wavetable. Send to unit replaces the selected one.',
  groupInfo: { Waves: { wide: true, note: 'Waves: 0-299 fixed, 300-1299 user. Positions 0 and 60 need one. Drawing and importing: Wavetable tools.', draw: ({ data }) => P.curve(P.positionList(data).map((n) => (n >= 0 ? 1 : 0)), { bars: true, label: 'Positions with a wave of their own' }) } },
  target: { label: 'Table', options: () => P.USER_TABLES.map((t) => [t, P.tableLabel(t)]), value: () => unit.table, set: (v) => { unit.table = Number(v); } },
  name: (d) => TABLE_NAME.get(d), setName: (d, n) => TABLE_NAME.set(d, n), nameField: TABLE_NAME,
  sendAll: { label: 'Send to unit', title: 'Replace the selected wavetable in the unit', build: (d, ctx) => tableMsg(d, dev(ctx), unit.table), question: () => `This replaces wavetable ${unit.table} in the Wave. What it holds now cannot be read first.` },
  toSyx: (d, ctx) => tableMsg(d, dev(ctx), unit.table),
  fromSyx: (msgs) => { const m = msgs.map((r) => X.parse(r)).find((x) => x?.id === 0x03); return m ? tableData(X.tableOf(m.data)) : null; },
  receive: (raw) => { const m = X.parse(raw); if (m?.id !== 0x03 || m.data[0] < X.FIRST_USER_TABLE) return null; unit.table = m.data[0]; return tableData(X.tableOf(m.data)); },
};

// ------------------------------------------------------------------ files and dumps
const ALL = 0x7f;
const isMark = (m) => (m.id === 0x09 ? ((m.data[1] << 4) | m.data[2]) === X.EDIT_MARK : m.data[0] === X.PERF_MARK);
/** The parts of a file's messages for the Head and Branch Library. */
function libraryItems(msgs) {
  const out = [];
  const list = msgs.map((raw, k) => ({ raw, k, m: X.parse(raw) }));
  const waves = new Map(list.filter(({ m }) => m?.id === 0x02).map(({ raw, m }) => [X.waveNumber(m.data), raw]));
  const used = new Set();
  const item = (key, label, name, object, data, m) => out.push({ key, label, name, object, data, msgs: Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m] });
  const maps = list.filter(({ m }) => X.wholeMap(m)).map(({ raw }) => raw);
  for (const { raw, k, m } of list) {
    const d = m?.data;
    switch (m?.id) {
      case 0x00: { const x = X.cleanSound(d.slice(3)); const n = (d[1] & 1) * 128 + d[2]; item(`${k}`, `Sound ${X.soundSlot(n)}`, soundName(x), 'sound', x, M.editSound(ALL, 0, x)); break; }
      case 0x01: { const x = X.cleanPerf(d.slice(2)); const n = (d[0] & 1) * 128 + d[1]; item(`${k}`, `Performance ${X.perfSlot(n)}`, perfName(x), 'multi', x, editPerf(ALL, n, x)); break; }
      case 0x03: {
        const t = X.tableOf(d);
        const need = [...new Set(t.list)].filter((n) => waves.has(n));
        need.forEach((n) => used.add(n));
        item(`${k}`, `Wavetable ${t.table}`, t.name, 'setup', tableData(t), [...need.map((n) => waves.get(n)), raw]);
        break;
      }
      case 0x04: item(`${k}`, `Velocity curve ${d[0] + 1}`, `Velocity curve ${d[0] + 1}`, 'utility', Uint8Array.from(d.slice(1)), raw); break;
      case 0x05: item(`${k}`, `Tuning table ${d[0] + 1}`, `Tuning table ${d[0] + 1}`, 'system', Uint8Array.from(d.slice(1)), raw); break;
      case 0x06: item(`${k}`, 'Global settings', 'Global settings', 'global', X.cleanGlobal(d), raw); break;
      case 0x02: case 0x07: case 0x08: case 0x0f: break;
      case 0x09: case 0x0a: if (isMark(m)) break; // falls through
      default: out.push({ key: `${k}`, label: `Message ${k + 1}`, name: '', msgs: [raw] });
    }
  }
  if (maps.length) item('maps', 'Program maps', 'Program maps', 'master', mapsObj.fromSyx(maps), maps);
  for (const [n, raw] of waves) if (!used.has(n)) out.push({ key: `w${n}`, label: `Wave ${n}`, name: '', msgs: [raw] });
  return out;
}

/** Why a message must not go to the unit as it is. */
function skip(raw, ctx) {
  const m = X.parse(raw);
  const d = m?.data;
  if (m?.id === 0x00 && d[1] & 1 && d[3 + X.EDIT_MARK] !== X.VALID) return 'of sound bank b (the Wave would store them in bank a)';
  if (m?.id === 0x00 && !X.isSound(d.slice(3))) return 'not a whole sound';
  if (m?.id === 0x01 && !X.isPerf(d.slice(2))) return 'not a whole performance';
  if (m?.id === 0x01 && !isEdit(m) && !settings(ctx)) return 'performance (read the Global page first)';
  if (m?.id === 0x02 && (X.waveNumber(d) < X.ROM_WAVES || X.waveNumber(d) > X.LAST_WAVE)) return 'a wave that cannot be changed';
  if (m?.id === 0x03 && d[0] < X.FIRST_USER_TABLE) return 'a wavetable that cannot be changed';
  if ((m?.id === 0x07 || m?.id === 0x08) && !X.wholeMap(m)) return 'a program map the Wave did not send whole';
  return null;
}
const isEdit = (m) => (m.id === 0x00 ? m.data[3 + X.EDIT_MARK] : m.data[2 + X.PERF_MARK]) === X.VALID;
/** Dumps sent back: sounds are stored at their number, performances with the sequence the software needs. */
function tidySend(msgs, ctx) {
  const out = [];
  let bulk = false;
  let g = settings(ctx) ?? X.initGlobal();
  let perfs = []; // the performances in a row, stored together
  let edit = false; // the last one was for the edit buffer: its mark goes out next
  const storeAll = () => { if (perfs.length) out.push(...M.storePerfs(id, g, perfs).map((x) => Uint8Array.from(x))); perfs = []; };
  const set = (on, id) => { if (bulk !== on) { bulk = on; out.push(Uint8Array.from(M.bulk(id, on))); } };
  let id = ALL;
  for (const raw of msgs) {
    const m = X.parse(raw);
    if (m?.id === 0x0f || (raw[0] & 0xf0) === 0xc0 || ((raw[0] & 0xf0) === 0xb0 && raw[1] === 0)) continue; // steps of a store: made new
    if (m?.id === 0x0a && isMark(m) && !edit) continue;
    edit = m?.id === 0x01 && isEdit(m);
    if (m?.id === 0x01 && !edit) {
      set(false, id);
      const n = (m.data[0] & 1) * 128 + m.data[1];
      if (perfs.at(-1)?.[0] === n) perfs.pop();
      id = m.dev; perfs.push([n, m.data.slice(2)]);
      continue;
    }
    storeAll();
    if (m?.id === 0x00 && !isEdit(m)) { id = m.dev; set(true, id); out.push(Uint8Array.from(M.sound(id, m.data[2], X.cleanSound(m.data.slice(3))))); continue; }
    set(false, id);
    if (m?.id === 0x06) g = X.cleanGlobal(m.data);
    out.push(raw);
  }
  storeAll();
  set(false, id);
  return out;
}
function sendQuestion(msgs) {
  const n = msgs.filter((r) => { const m = X.parse(r); return m?.id === 0x00 && !isEdit(m); }).length;
  const p = new Set(msgs.map((r) => X.parse(r)).filter((m) => m?.id === 0x01 && !isEdit(m)).map((m) => m.data[0] * 128 + m.data[1])).size;
  const what = [n && `${n} sound${n > 1 ? 's' : ''} of bank a`, p && `${p} performance${p > 1 ? 's' : ''}`].filter(Boolean).join(' and ');
  return what ? `This replaces ${what} in the Wave, each at its own number.` : null;
}

const TEXT = {
  0x00: (d) => `sound ${X.soundSlot((d[1] & 1) * 128 + d[2])} "${soundName(d.slice(3))}"`, 0x01: (d) => `performance ${X.perfSlot((d[0] & 1) * 128 + d[1])} "${perfName(d.slice(2))}"`,
  0x02: (d) => `wave ${X.waveNumber(d)}`, 0x03: (d) => { const t = X.tableOf(d); return `wavetable ${t.table} "${t.name}"`; }, 0x04: (d) => `velocity curve ${d[0] + 1}`, 0x05: (d) => `tuning table ${d[0] + 1}`,
  0x06: () => 'global settings', 0x07: () => 'program map of sounds', 0x08: () => 'program map of performances', 0x0f: (d) => `bulk dump ${d[0] ? 'begins' : 'ends'}`,
  0x09: (d) => `sound byte ${(d[1] << 4) | d[2]} = ${d[3]} (instrument ${d[0] + 1})`, 0x0a: (d) => `performance byte ${d[0]} = ${d[1]}`,
  0x0b: (d) => `${d[0] < 8 ? 'instrument' : 'external part'} ${(d[0] & 7) + 1} byte ${d[1]} = ${d[2]}`,
};
const isDump = (raw) => { const id = X.parse(raw)?.id; return id >= 0 && (id <= 0x08 || id === 0x0f); };
const request = (label, id, n = 0) => ({ label, bytes: (ctx) => M.request(dev(ctx), id, n) });
const FIRST = Array.from({ length: 8 }, (_, i) => i);

const def = {
  simulate,
  unitSetup: [
    { name: 'Sys Ex MIDI Port', value: 'out A', where: 'Miscellaneous Global Parameters', need: 'everything this editor reads.', required: true, more: 'The Wave starts with this off and then answers nothing. Connect its MIDI In A: the other input does not receive.' },
    { name: 'Panel transmit', value: 'Sys-Ex', where: 'MIDI Parameters', need: 'following what you change on the panel.', more: 'The Global page here can switch it on too.' },
    { name: 'PrgChange Mode', value: 'multi or combined', where: 'Miscellaneous Global Parameters', need: 'opening performances from here.', more: 'The Global page here can set it too.' },
  ],
  coverage: 'Edits sounds, performances, global settings, tuning tables, velocity curves, program maps and user wavetables. Stores sounds into bank a and all 256 performances. When asked, the Wave sends only sounds a001-a008 and performance B120: the rest comes from its SysEx Transfer page. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x3e], deviceIdDefault: ALL },
  /** Performances, program changes and settings are worked off later than the next message comes in: a store needs them in turn. */
  gapAfter: (b) => {
    if ((b[0] & 0xf0) === 0xc0) return 100;
    const m = X.parse(b);
    return m?.id === 0x01 || m?.id === 0x06 ? 100 : m?.id === 0x0f || (m?.id === 0x0a && isMark(m)) ? 30 : 0;
  },
  describe: (raw) => { const m = X.parse(raw); return m ? `Wave ${TEXT[m.id]?.(m.data) ?? `request ${X.KIND[m.id - 0x40] ?? m.id}`}` : null; },
  describeIdentity: (r) => (r[5] === 0x3e && r[8] === 0x03 ? 'Waldorf Wave' : null),
  recognise: isDump, isOwn: isDump, isRequest: (raw) => { const m = X.parse(raw); return !!m && m.id >= 0x40; },
  deviceIds: ['waldorf-wave'],
  libraryItems, skipOnSend: skip, tidySend, sendQuestion,
  objects: [soundObj, perfObj, positionsObj, tuningObj, velocityObj, mapsObj, globalObj],
  wavetables: waveWavetables(),
  requests: [
    ...FIRST.map((i) => request(`Sound ${X.soundSlot(i)}`, 0x40, i)), request('Performance B120', 0x41),
    ...[0, 1, 2, 3].map((i) => request(`Tuning table ${i + 1}`, 0x45, i)), ...[0, 1, 2, 3].map((i) => request(`Velocity curve ${i + 1}`, 0x44, i)), request('Global settings', 0x46),
  ],
  fullDump: [
    { request: 'Global settings', accept: is(0x06), entry: 'Global settings' },
    ...[0, 1, 2, 3].map((i) => ({ request: `Tuning table ${i + 1}`, accept: is(0x05, (m) => m.data[0] === i), entry: 'Tuning tables' })),
    ...[0, 1, 2, 3].map((i) => ({ request: `Velocity curve ${i + 1}`, accept: is(0x04, (m) => m.data[0] === i), entry: 'Velocity curves' })),
    ...FIRST.map((i) => ({ request: `Sound ${X.soundSlot(i)}`, accept: is(0x00, (m) => m.data[2] === i), entry: 'Sounds a001-a008' })),
    { request: 'Performance B120', accept: is(0x01), entry: 'Performance B120' },
  ].map((s) => ({ expect: 1, ...s })),
  fullDumpPace: 'The Wave answers for these only. For whole banks: record here and press SoundBank or Perf.Bank on its SysEx Transfer page.',
};
export default def;
export const _test = { unit, firstWave };
