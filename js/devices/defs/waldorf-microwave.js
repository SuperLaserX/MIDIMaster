// Waldorf Microwave (1): sounds, multis, tables, user wavetables and settings, from its OS 2.00 (68000, 7 March 1994).
// Every message here was run through that program (tests/waldorf-microwave-emu.test.js), not on a unit.
// Messages: waldorf-microwave-codec.js; parameters: -params.js; docs/devices/waldorf-microwave.md.
//
// The unit plays one sound (Sound mode) or a multi of up to eight instruments (Multi mode), each with its own sound and
// edit buffer. Message 42 (a sound) puts it in Sound mode, 43 (a multi) in Multi mode.

import { toast } from '../../core/ui/dom.js';
import { byteName, changedAt, charRange } from '../generic/namefield.js';
import * as X from './waldorf-microwave-codec.js';
import * as P from './waldorf-microwave-params.js';
import { soundToCommon, soundFromCommon, multiToCommon, multiFromCommon } from './waldorf-microwave-translate.js';
import { microwaveWavetables, USER_TABLES, userTableLabel, requireOs, oldOs, isOld } from './waldorf-microwave-wavetable.js';
import { simulate } from './waldorf-microwave-sim.js';

const { M } = X;
const dev = (ctx) => ctx?.deviceId ?? 0x7f;
const unit = { part: -1, tuning: 0, velocity: 0, table: 32 }; // what the pages edit; part -1: the sound of Sound mode
const inst = () => Math.max(0, unit.part);

const CHARS = charRange(32, 122);
const NAME_HELP = '16 characters: letters, digits and signs; not { | } ~';
const SOUND_NAME = { ...byteName({ at: 148, length: 16 }), chars: CHARS, help: NAME_HELP };
const MULTI_NAME = { ...byteName({ at: 10, length: 16 }), chars: CHARS, help: NAME_HELP };
export const soundName = (d) => SOUND_NAME.get(d).trim();
export const multiName = (d) => MULTI_NAME.get(d).trim();

const is = (id, ok = () => true) => (raw) => { const m = X.parse(raw); return m?.id === id && ok(m); };
async function ask(api, bytes, match, timeout = 3000) {
  await requireOs(api.g);
  const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => match(raw), timeout });
  return Uint8Array.from(r.raw ?? r);
}
const forget = (ctx, ...keys) => keys.forEach((k) => ctx?.loaded?.delete?.(k));

/** What a stored sound that is not one says: no card, or nothing on it. */
function whole(d, n) {
  if (d[X.SOUND - 1] !== X.VALID) throw new Error(n > 63 ? `No sound at ${X.slotName(n)}: is the card in?` : `The unit has no valid sound at ${X.slotName(n)}.`);
  return X.cleanSound(d);
}
/** Program change to sound n in Sound mode, once the unit's settings say it will follow. */
async function pickSound(api, n) {
  const g = X.parse(await ask(api, M.request(dev(api.ctx), 0x0a), is(0x4a))).data;
  if (!g[8]) throw new Error('Program change is off in the unit: switch it on (Global page, Receives).');
  if (g[16]) throw new Error('The program change maps are on in the unit: switch them off to open sounds by number (Global page).');
  api.send([0xc0 | (g[3] ? g[3] - 1 : api.ctx.channel ?? 0), n]);
}

const cycle = (label, id, title, own, reread) => ({ label, title, run: async (api) => { await requireOs(api.g); api.send(M.request(dev(api.ctx), id, ...own())); api.setData(await reread(api)); } });

// ------------------------------------------------------------------ sound
// an instrument the multi does not use is answered with the sound of instrument 1, and takes no change: say so instead
async function inUse(api) {
  if (unit.part < 1) return;
  const n = (await readMulti(api))[6] + 1;
  if (unit.part >= n) throw new Error(`The multi uses ${n} instrument${n > 1 ? 's' : ''}: raise Instruments (Multi page, Common) to edit instrument ${unit.part + 1}.`);
}
const readPart = async (api) => { await inUse(api); return X.cleanSound(X.parse(await ask(api, M.request(dev(api.ctx), 0x0b, inst()), is(0x4b, (m) => m.data[0] === inst()))).data.slice(1)); };
const soundMsg = (d, ctx) => (unit.part < 0 ? M.sound(dev(ctx), d) : M.instSound(dev(ctx), unit.part, d));
const WENV = Array.from({ length: 8 }, (_, i) => i);

const soundObj = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: X.SOUND, init: X.initSound, params: P.SOUND_PARAMS, sections: P.SECTIONS, cols: 2, autoLoad: true,
  layout: [...new Set(P.GROUPS.map((g) => g[1]))].map((group) => ({ group, ...(group === 'Wave envelope' ? { wide: true } : {}) })),
  groupInfo: {
    'Wave envelope': {
      envelope: (_ps, d) => ({ times: WENV.map((i) => `s${101 + 2 * i}`), levels: WENV.map((i) => `s${102 + 2 * i}`), start: 0, sustain: d[121] }),
      note: 'Eight stages. The release goes through the stages after the key off point.',
    },
    'LFO 1': { envelope: false }, 'Volume envelope modulation': { envelope: false }, 'Filter envelope modulation': { envelope: false },
  },
  target: {
    label: 'Edit', title: 'The sound of Sound mode, or of an instrument of the multi playing now',
    options: (ctx) => [[-1, 'Sound mode'], ...Array.from({ length: X.INSTRUMENTS }, (_, i) => [i, `Multi, instrument ${i + 1}${ctx?.loaded?.has?.('multi') && i > (ctx.data?.multi?.[6] ?? 7) ? ' (not in use)' : ''}`])],
    value: () => unit.part, set: (v) => { unit.part = Number(v); },
  },
  note: 'Select under Edit what the unit is playing: Sound mode, or an instrument of the multi. Changes play at once; Store keeps them.',
  name: soundName, setName: (d, n) => SOUND_NAME.set(d, n),
  nameField: { ...SOUND_NAME, keys: Array.from({ length: 16 }, (_, i) => `name${i + 1}`), send: (d, ctx, before) => changedAt(d, before, 148, 16).map((i) => M.soundParam(dev(ctx), inst(), 148 + i, d[148 + i])) },
  fetch: readPart,
  sendParam: (p, _v, d, ctx) => M.soundParam(dev(ctx), inst(), p.offset, d[p.offset]),
  sendAll: { label: 'Send to edit buffer', title: 'Send the whole sound; nothing is stored', build: (d, ctx) => soundMsg(d, ctx) },
  toSyx: (d, ctx) => M.sound(dev(ctx), d),
  fromSyx: (msgs) => {
    for (const r of msgs) {
      const m = X.parse(r);
      if (m?.id === 0x42) return X.cleanSound(m.data);
      if (m?.id === 0x4b) return X.cleanSound(m.data.slice(1));
      if (m?.id === 0x50) return X.soundsOf(r)[0];
      if (m?.id === 0x54) return X.soundsOf(X.splitAll(r)[0])[0];
      if (m?.id === 0x55) return X.multiSoundsOf(r).sounds[0];
    }
    return null;
  },
  receive: (raw, d) => {
    const m = X.parse(raw);
    if (m?.id === 0x42) return unit.part < 0 ? X.cleanSound(m.data) : null;
    if (m?.id === 0x4b) return unit.part < 0 || m.data[0] === unit.part ? X.cleanSound(m.data.slice(1)) : null;
    if (m?.id !== 0x60 || (unit.part >= 0 && m.data[0] !== unit.part)) return null;
    const at = (m.data[1] << 4) | m.data[2];
    if (at >= X.SOUND) return null;
    const out = Uint8Array.from(d); out[at] = m.data[3]; return out;
  },
  actions: [
    { label: 'Init', title: 'The unit\'s own starting sound', run: (api) => { const d = X.initSound(); api.setData(d); api.send(soundMsg(d, api.ctx)); } },
    cycle('Compare', 0x75, 'Switch between the edited and the stored sound', () => [inst()], readPart),
    cycle('Recall', 0x73, 'Back to the stored sound; the changes are lost', () => [inst()], readPart),
  ],
  slots: {
    label: 'Sounds', banks: [[0, 'Unit A01-B32'], [1, 'Card C01-D32']], count: 64, slotLabel: (b, i) => X.slotName(64 * b + i),
    autoNames: [0], scannable: (b) => !b, name: soundName, writable: () => true,
    note: (b) => (b ? 'The names on a card come one by one, with Edit.' : ''),
    scanBank: async (api, _b, onName) => { X.soundsOf(await ask(api, M.request(dev(api.ctx), 0x10), is(0x50), 9000)).forEach((d, i) => onName(i, soundName(d))); },
    recall: (b, i, ctx) => {
      const n = 64 * b + i;
      if (unit.part < 0) return [0xc0 | (ctx?.data?.global?.[3] ? ctx.data.global[3] - 1 : ctx?.channel ?? 0), n];
      forget(ctx, 'multi');
      return M.multiParam(dev(ctx), X.instAt(unit.part) + 2, n);
    },
    play: async (api, b, i) => { if (unit.part < 0) await pickSound(api, 64 * b + i); else { await inUse(api); api.send(soundObj.slots.recall(b, i, api.ctx)); } },
    fetch: async (api, b, i) => {
      const n = 64 * b + i;
      await soundObj.slots.play(api, b, i);
      return whole(X.parse(await ask(api, M.request(dev(api.ctx), 0x0b, inst()), is(0x4b, (m) => m.data[0] === inst()))).data.slice(1), n);
    },
    store: (b, i, ctx, d) => { oldOs(); if (unit.part >= 0) forget(ctx, 'multi'); return [soundMsg(d, ctx), M.storeSound(dev(ctx), inst(), 64 * b + i)]; },
  },
  toCommon: soundToCommon, fromCommon: soundFromCommon,
  generator: { exclude: ['Not used', 's147'] },
};

// ------------------------------------------------------------------ multi
const readMulti = async (api) => X.cleanMulti(X.parse(await ask(api, M.request(dev(api.ctx), 0x03), is(0x43))).data);
const multiObj = {
  key: 'multi', page: 'Multi', icon: '▤', label: 'Multi', size: X.MULTI, init: X.initMulti, params: P.MULTI_PARAMS, cols: 3, autoLoad: true,
  sections: [{ key: 'parts', label: 'MIDI channels' }, { key: 'common', label: 'Common' }, ...Array.from({ length: X.INSTRUMENTS }, (_, i) => ({ key: `inst${i}`, label: `Inst ${i + 1}` }))],
  namesFrom: ['sound'],
  multi: {
    tab: 'parts', label: 'Instruments', count: X.INSTRUMENTS, section: (i) => `inst${i}`, partLabel: (i) => `Inst ${i + 1}`,
    on: (i, d) => i <= d[6] && d[X.instAt(i)] > 0,
    columns: [
      { label: 'Mode', params: ['Mode'], role: 'on' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Sound', params: ['Sound'], role: 'patch' },
      { label: 'Volume', params: ['Volume'] }, { label: 'Panning', params: ['Panning'] }, { label: 'Output', params: ['Output'] },
    ],
    note: 'Eight voices for all instruments. Only the first ones play: Instruments (Common) says how many.',
  },
  note: 'Changes play when the unit is in Multi mode. Send to edit buffer puts it there.',
  name: multiName, setName: (d, n) => MULTI_NAME.set(d, n),
  nameField: { ...MULTI_NAME, keys: Array.from({ length: 16 }, (_, i) => `name${i + 1}`), send: (d, ctx, before) => changedAt(d, before, 10, 16).map((i) => M.multiParam(dev(ctx), 10 + i, d[10 + i])) },
  fetch: readMulti,
  sendParam: (p, _v, d, ctx) => { if ((p.picks && p.key === `i${unit.part}_2`) || (p.key === 'm6' && unit.part > 0)) forget(ctx, 'sound'); return M.multiParam(dev(ctx), p.offset, d[p.offset]); },
  sendAll: { label: 'Send to edit buffer', title: 'Switch to Multi mode and send the whole multi; nothing is stored', build: (d, ctx) => { forget(ctx, 'sound'); return M.multi(dev(ctx), d); } },
  toSyx: (d, ctx) => M.multi(dev(ctx), d),
  fromSyx: (msgs) => {
    for (const r of msgs) {
      const m = X.parse(r);
      if (m?.id === 0x43) return X.cleanMulti(m.data);
      if (m?.id === 0x51) return X.multisOf(r)[0];
      if (m?.id === 0x54) return X.multisOf(X.splitAll(r)[1])[0];
      if (m?.id === 0x55) return X.multiSoundsOf(r).multi;
    }
    return null;
  },
  receive: (raw, d) => {
    const m = X.parse(raw);
    if (m?.id === 0x43) return X.cleanMulti(m.data);
    if (m?.id !== 0x61) return null;
    const at = (m.data[0] << 4) | m.data[1];
    if (at >= X.MULTI) return null;
    const out = Uint8Array.from(d); out[at] = m.data[2]; return out;
  },
  actions: [
    { label: 'Init', title: 'The unit\'s own starting multi', run: (api) => { const d = X.initMulti(); api.setData(d); api.send(multiObj.sendAll.build(d, api.ctx)); } },
    cycle('Compare', 0x74, 'Switch between the edited and the stored multi', () => [], readMulti),
    cycle('Recall', 0x72, 'Back to the stored multi; the changes are lost', () => [], readMulti),
  ],
  slots: {
    label: 'Multis', banks: [[0, 'Unit A01-B32'], [1, 'Card C01-D32']], count: 64, slotLabel: (b, i) => X.slotName(64 * b + i),
    scannable: (b) => !b, name: multiName, writable: () => true,
    note: (b) => (b ? 'Multis on a card can be stored here, not opened: pick one on the unit, then Get from device.' : 'Edit and Play read all 64 (5 s) and send the selected one to the edit buffer.'),
    scanBank: async (api, _b, onName) => { X.multisOf(await ask(api, M.request(dev(api.ctx), 0x11), is(0x51), 10000)).forEach((d, i) => onName(i, multiName(d))); },
    recall: () => null,
    play: async (api, b, i) => { await multiObj.slots.fetch(api, b, i); },
    fetch: async (api, b, i) => {
      if (b) throw new Error('The unit does not send the multis of a card one by one. Pick it on the unit, then Get from device.');
      const d = X.multisOf(await ask(api, M.request(dev(api.ctx), 0x11), is(0x51), 10000))[i];
      api.send(multiObj.sendAll.build(d, api.ctx));
      return d;
    },
    store: (b, i, ctx, d) => { oldOs(); return [multiObj.sendAll.build(d, ctx), M.storeMulti(dev(ctx), 64 * b + i)]; },
  },
  toCommon: multiToCommon, fromCommon: multiFromCommon,
};

// ------------------------------------------------------------------ settings
const globalObj = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: 22, init: X.initGlobal, params: P.GLOBAL_PARAMS, cols: 3, autoLoad: true,
  note: 'Changes are kept in the unit at once.',
  fetch: async (api) => {
    const g = X.parse(await ask(api, M.request(dev(api.ctx), 0x0a), is(0x4a))).data;
    const u = X.parse(await ask(api, M.request(dev(api.ctx), 0x01), is(0x41))).data;
    return Uint8Array.from([...g, ...u, 0].slice(0, 22));
  },
  sendParam: (p, _v, d, ctx) => (p.offset < 18 ? M.globalParam(dev(ctx), p.offset, d[p.offset]) : M.device(dev(ctx), d.slice(18))),
  sendAll: { label: 'Send to unit', title: 'Replace the unit\'s settings, its device number too', build: (d, ctx) => globalObj.toSyx(d, ctx) },
  toSyx: (d, ctx) => [M.global(dev(ctx), d), M.device(dev(ctx), d.slice(18))],
  fromSyx: (msgs) => {
    let d = null;
    const add = (r) => { const m = X.parse(r); if (m?.id === 0x4a) (d ??= X.initGlobal()).set(m.data, 0); else if (m?.id === 0x41) (d ??= X.initGlobal()).set(m.data, 18); else if (m?.id === 0x54) X.splitAll(r).forEach(add); };
    msgs.forEach(add);
    return d;
  },
  receive: (raw, d) => {
    const m = X.parse(raw);
    const out = Uint8Array.from(d);
    if (m?.id === 0x62 && m.data[0] < 18) out[m.data[0]] = m.data[1]; else if (m?.id === 0x4a) out.set(m.data, 0); else if (m?.id === 0x41) out.set(m.data, 18); else return null;
    return out;
  },
};

// ------------------------------------------------------------------ tables: written straight into the unit's memory
const four = (what) => [0, 1, 2, 3].map((i) => [i, `${what} T${i + 1}${i > 1 ? ' (card)' : ''}`]);
/** One of the unit's tables, chosen by `target`: message `id` holds [number, data]. */
const tableObj = (o, { id, target, options, msg, decode = (d) => Uint8Array.from(d.slice(1)), tables }) => ({
  label: o.page, fetch: async (api) => decode(X.parse(await ask(api, M.request(dev(api.ctx), id - 0x40, unit[target]), is(id, (m) => m.data[0] === unit[target]))).data),
  target: { label: 'Table', options: () => options, value: () => unit[target], set: (v) => { unit[target] = Number(v); } },
  sendAll: { label: 'Send to unit', title: 'Replace the selected table in the unit', build: (d, ctx) => msg(dev(ctx), unit[target], d) },
  toSyx: (d, ctx) => msg(dev(ctx), unit[target], d),
  fromSyx: (msgs) => {
    for (const r of msgs) {
      const m = X.parse(r);
      if (m?.id === id) return decode(m.data);
      for (const part of m?.id === 0x54 ? X.splitAll(r) : [r]) { const d = tables(part); if (d) return d; }
    }
    return null;
  },
  receive: (raw) => { const m = X.parse(raw); return m?.id === id && m.data[0] === unit[target] ? decode(m.data) : null; },
  ...o,
});
const WRITES = 'Changes are written into the unit\'s memory at once.';

const equal = () => Uint8Array.from({ length: 256 }, (_, i) => (i & 1 ? 64 : i >> 1));
const tuningObj = tableObj({
  key: 'system', page: 'Tuning tables', icon: '♮', size: 256, init: equal, params: P.TUNING_PARAMS, sections: P.TUNING_SECTIONS, layout: P.TUNING_LAYOUT,
  note: `The key each key plays and its detune. A sound or instrument uses a table through Temperament. ${WRITES}`,
  sendParam: (p, _v, d, ctx) => M.tuningParam(dev(ctx), unit.tuning, p.offset, d[p.offset]),
  actions: [{ label: 'Equal tuning', title: 'Every key plays itself', run: (api) => { const d = equal(); api.setData(d); api.send(M.tuning(dev(api.ctx), unit.tuning, d)); } }],
}, { id: 0x46, target: 'tuning', options: four('Tuning'), msg: (n, t, d) => M.tuning(n, t, d), tables: (r) => (is(0x52)(r) ? X.tablesOf(r).tuning[0] : null) });

const linear = () => Uint8Array.from({ length: 128 }, (_, i) => Math.max(1, i));
const velocityObj = tableObj({
  key: 'utility', page: 'Velocity tables', icon: '⌁', size: 128, init: linear, params: P.VELOCITY_PARAMS, sections: P.VELOCITY_SECTIONS, cols: 1,
  note: `The velocity each velocity becomes. An instrument of a multi uses a table through Velocity curve. ${WRITES}`,
  groupInfo: Object.fromEntries(P.VELOCITY_SECTIONS.map((s) => [`Velocity ${s.label}`, { wide: true, draw: ({ data }) => P.curve(Array.from(data.slice(1)), { label: 'Velocity played (across) and velocity heard (up), the whole table' }) }])),
  sendParam: (p, _v, d, ctx) => M.velocityParam(dev(ctx), unit.velocity, p.offset, d[p.offset]),
  actions: [{ label: 'Linear', title: 'Every velocity as played', run: (api) => { const d = linear(); api.setData(d); api.send(M.velocity(dev(api.ctx), unit.velocity, d)); } }],
}, { id: 0x47, target: 'velocity', options: four('Velocity'), msg: (n, t, d) => M.velocity(n, t, d), tables: (r) => (is(0x52)(r) ? X.tablesOf(r).velocity[0] : null) });

const straight = () => Uint8Array.from({ length: 256 }, (_, i) => i & 127);
const mapsObj = {
  key: 'master', page: 'Program maps', icon: '⇄', label: 'Program maps', size: 256, init: straight, params: P.MAP_PARAMS, sections: P.MAP_SECTIONS, namesFrom: ['sound', 'multi'], cols: 1,
  note: `The sound or multi each program change picks, when Program change maps is on (Global page). ${WRITES}`,
  fetch: async (api) => Uint8Array.from([...X.parse(await ask(api, M.request(dev(api.ctx), 0x08), is(0x48))).data, ...X.parse(await ask(api, M.request(dev(api.ctx), 0x09), is(0x49))).data]),
  sendParam: (p, _v, d, ctx) => (p.offset < 128 ? M.soundMap(dev(ctx), d.slice(0, 128)) : M.multiMap(dev(ctx), d.slice(128))),
  sendAll: { label: 'Send to unit', title: 'Replace both maps in the unit', build: (d, ctx) => mapsObj.toSyx(d, ctx) },
  toSyx: (d, ctx) => [M.soundMap(dev(ctx), d.slice(0, 128)), M.multiMap(dev(ctx), d.slice(128))],
  fromSyx: (msgs) => {
    let d = null;
    const add = (r) => {
      const m = X.parse(r);
      if (m?.id === 0x48) (d ??= straight()).set(m.data, 0); else if (m?.id === 0x49) (d ??= straight()).set(m.data, 128); else if (m?.id === 0x54) X.splitAll(r).forEach(add);
      else if (m?.id === 0x52) { const t = X.tablesOf(r); d ??= straight(); d.set(t.soundMap, 0); d.set(t.multiMap, 128); }
    };
    msgs.forEach(add);
    return d;
  },
  receive: (raw, d) => { const m = X.parse(raw); if (m?.id !== 0x48 && m?.id !== 0x49) return null; const out = Uint8Array.from(d); out.set(m.data, m.id === 0x48 ? 0 : 128); return out; },
  actions: [{ label: 'Straight', title: 'Program change 0 picks A01, 1 picks A02...', run: (api) => { const d = straight(); api.setData(d); api.send(mapsObj.toSyx(d, api.ctx)); } }],
};

const positionsObj = tableObj({
  key: 'setup', page: 'Wave positions', icon: '∿', size: 2 * X.POSITIONS, init: () => P.positionData(Array.from({ length: X.POSITIONS }, (_, i) => (i ? (i === 60 ? 247 : X.NO_WAVE) : 246))), params: P.POSITION_PARAMS, cols: 1,
  note: `The wave at each position of a user wavetable; -1 leaves it to the unit, which blends the waves on both sides. ${WRITES}`,
  groupInfo: { Waves: { wide: true, note: 'Waves: 0-245 and 368-505 in the unit, 246-306 user, 307-367 card. Positions 0 and 60 need one. Drawing and importing: Wavetable tools.', draw: ({ data }) => P.curve(P.positionList(data).map((n) => (n >= 0 ? 1 : 0)), { bars: true, label: 'Positions with a wave of their own' }) } },
  sendParam: (_p, _v, d, ctx) => M.positions(dev(ctx), unit.table, P.positionList(d)),
}, {
  id: 0x45, target: 'table', options: USER_TABLES.map((t) => [t, userTableLabel(t)]), msg: (n, t, d) => M.positions(n, t, P.positionList(d)),
  decode: (d) => P.positionData(X.positionsFrom(d.slice(1))), tables: (r) => (is(0x53)(r) ? P.positionData(X.wavesOf(r).positions[0]) : null),
});

// ------------------------------------------------------------------ files and dumps
const ALL = 0x7f;
/** The parts of a file's messages for the Head and Branch Library. */
function libraryItems(msgs) {
  const out = [];
  const waves = new Map(); // the user waves in the file, for the tables that use them
  const list = msgs.flatMap((r) => (X.parse(r)?.id === 0x54 ? X.splitAll(r) : [r]));
  for (const r of list) { const m = X.parse(r); if (m?.id === 0x44) waves.set(X.waveNumber(m.data), X.waveBytes(m.data.slice(4))); else if (m?.id === 0x53) X.wavesOf(r).waves.forEach((w, i) => waves.set(246 + i, w)); }
  const used = new Set();
  const item = (key, label, name, object, data, m) => out.push({ key, label, name, object, data, msgs: Array.isArray(m[0]) ? m : [m] });
  const table = (key, t, positions) => {
    const need = [...new Set(positions)].filter((n) => waves.has(n));
    need.forEach((n) => used.add(n));
    item(key, `Wavetable ${userTableLabel(t)}`, userTableLabel(t), 'setup', P.positionData(positions), [...need.map((n) => M.wave(ALL, n, waves.get(n))), M.positions(ALL, t, positions)]);
  };
  const sound = (key, label, d) => item(key, label, soundName(d), 'sound', d, M.sound(ALL, d));
  const multi = (key, label, d) => item(key, label, multiName(d), 'multi', d, M.multi(ALL, d));
  const globals = {};
  list.forEach((r, k) => {
    const m = X.parse(r);
    const d = m?.data;
    switch (m?.id) {
      case 0x42: sound(`${k}`, 'Sound', X.cleanSound(d)); break;
      case 0x4b: sound(`${k}`, `Sound of instrument ${d[0] + 1}`, X.cleanSound(d.slice(1))); break;
      case 0x43: multi(`${k}`, 'Multi', X.cleanMulti(d)); break;
      case 0x50: X.soundsOf(r).forEach((x, i) => sound(`${k}:${i}`, `Sound ${X.slotName(i)}`, x)); break;
      case 0x51: X.multisOf(r).forEach((x, i) => multi(`${k}:${i}`, `Multi ${X.slotName(i)}`, x)); break;
      case 0x55: { const u = X.multiSoundsOf(r); multi(`${k}:m`, 'Multi', u.multi); u.sounds.forEach((x, i) => sound(`${k}:${i}`, `Sound of instrument ${i + 1}`, x)); break; }
      case 0x52: {
        const t = X.tablesOf(r);
        t.tuning.forEach((x, i) => item(`${k}:t${i}`, `Tuning T${i + 1}`, `Tuning T${i + 1}`, 'system', x, M.tuning(ALL, i, x)));
        t.velocity.forEach((x, i) => item(`${k}:v${i}`, `Velocity T${i + 1}`, `Velocity T${i + 1}`, 'utility', x, M.velocity(ALL, i, x)));
        const maps = Uint8Array.from([...t.soundMap, ...t.multiMap]);
        item(`${k}:p`, 'Program maps', 'Program maps', 'master', maps, mapsObj.toSyx(maps, { deviceId: ALL }));
        break;
      }
      case 0x46: item(`${k}`, `Tuning T${d[0] + 1}`, `Tuning T${d[0] + 1}`, 'system', Uint8Array.from(d.slice(1)), M.tuning(ALL, d[0], d.slice(1))); break;
      case 0x47: item(`${k}`, `Velocity T${d[0] + 1}`, `Velocity T${d[0] + 1}`, 'utility', Uint8Array.from(d.slice(1)), M.velocity(ALL, d[0], d.slice(1))); break;
      case 0x48: case 0x49: (globals.maps ??= []).push(r); break;
      case 0x4a: case 0x41: (globals.global ??= []).push(r); break;
      case 0x45: table(`${k}`, d[0], X.positionsFrom(d.slice(1))); break;
      case 0x53: X.wavesOf(r).positions.forEach((p, i) => table(`${k}:${i}`, 32 + i, p)); break;
      case 0x44: break;
      default: out.push({ key: `${k}`, label: `Message ${k + 1}`, name: '', msgs: [r] });
    }
  });
  if (globals.maps) out.push({ key: 'maps', label: 'Program maps', name: 'Program maps', object: 'master', data: mapsObj.fromSyx(globals.maps), msgs: globals.maps });
  if (globals.global) out.push({ key: 'global', label: 'Global settings', name: 'Global settings', object: 'global', data: globalObj.fromSyx(globals.global), msgs: globals.global });
  for (const r of list) { const m = X.parse(r); if (m?.id === 0x44 && !used.has(X.waveNumber(m.data))) out.push({ key: `w${X.waveNumber(m.data)}`, label: `Wave ${X.waveNumber(m.data)}`, name: '', msgs: [r] }); }
  return out;
}

const TEXT = {
  0x40: (d) => `version ${String.fromCharCode(...d).replace(/[^ -~]/g, '')}`, 0x41: () => 'device settings', 0x42: (d) => `sound "${soundName(d)}"`, 0x43: (d) => `multi "${multiName(d)}"`,
  0x44: (d) => `wave ${X.waveNumber(d)}`, 0x45: (d) => `wavetable ${userTableLabel(d[0])}`, 0x46: (d) => `tuning table T${d[0] + 1}`, 0x47: (d) => `velocity table T${d[0] + 1}`,
  0x48: () => 'program map of sounds', 0x49: () => 'program map of multis', 0x4a: () => 'global settings', 0x4b: (d) => `sound of instrument ${d[0] + 1} "${soundName(d.slice(1))}"`,
  0x50: () => '64 sounds', 0x51: () => '64 multis', 0x52: () => 'tables', 0x53: () => '12 user wavetables', 0x54: () => 'whole memory', 0x55: (d) => `multi "${multiName(d)}" with its sounds`,
  0x60: (d) => `sound parameter ${(d[1] << 4) | d[2]} = ${d[3]} (instrument ${d[0] + 1})`, 0x61: (d) => `multi parameter ${(d[0] << 4) | d[1]} = ${d[2]}`, 0x62: (d) => `global parameter ${d[0]} = ${d[1]}`,
  0x63: (d) => `tuning T${d[0] + 1} byte ${(d[1] << 4) | d[2]} = ${d[3]}`, 0x64: (d) => `velocity T${d[0] + 1}: ${d[1]} = ${d[2]}`,
  0x70: (d) => `store multi ${X.slotName(d[0])}`, 0x71: (d) => `store sound ${X.slotName(d[1])}`, 0x72: () => 'recall multi', 0x73: () => 'recall sound', 0x74: () => 'compare multi', 0x75: () => 'compare sound',
};
const isDump = (raw) => { const id = X.parse(raw)?.id; return id > 0x40 && id <= 0x55; };

// ------------------------------------------------------------------ nothing goes to a unit known to be older than OS 2.0
let said = 0;
function refuse() {
  try { oldOs(); } catch (e) {
    if (Date.now() - said > 6000) { said = Date.now(); toast(`Not sent: ${e.message}`, 'warn', 6000); }
    return e;
  }
  return null;
}
/** A change made on a page: left out, and said once in a while. */
const live = (f) => (...a) => (isOld() ? (refuse(), null) : f(...a));
/** A whole object: the send stops with the reason. */
const entire = (f) => (...a) => { if (isOld()) throw refuse(); return f(...a); };
function guard(o) {
  if (o.sendParam) o.sendParam = live(o.sendParam);
  if (o.nameField) o.nameField.send = live(o.nameField.send);
  if (o.sendAll) o.sendAll.build = entire(o.sendAll.build);
  if (o.slots) { o.slots.recall = live(o.slots.recall); o.slots.store = entire(o.slots.store); }
  // Init and its like still fill the page
  for (const a of o.actions || []) { const { run } = a; a.run = (api) => run(isOld() ? Object.create(api, { send: { value: () => refuse() } }) : api); }
  return o;
}

// ms the OS needs after a message before the next one (from the emulator, with room to spare)
const GAP = { 0x42: 40, 0x43: 40, 0x4b: 40, 0x70: 100, 0x71: 100, 0x72: 100, 0x73: 100, 0x74: 100, 0x75: 100, 0x52: 800, 0x54: 4000 };

const request = (label, id, timeout) => ({ label, bytes: (ctx) => { if (id) oldOs(); return M.request(dev(ctx), id); }, ...(timeout ? { timeout } : {}) });
const def = {
  simulate,
  unitSetup: [
    { name: 'OS', value: '2.0', where: 'The display at power-on: MicroWave V2.0', need: 'everything: older versions are refused.', required: true, more: 'OS 1.25 does not store over MIDI and has fewer sources and wavetables.' },
    { name: 'Prog Change', value: 'on', where: 'Global, MIDI parameters', need: 'opening sounds by number in Sound mode.', more: 'The Global page here can switch it on too.' },
    { name: 'PC Maps', value: 'off', where: 'Global, MIDI parameters', need: 'opening sounds by number in Sound mode.' },
  ],
  coverage: 'Edits every sound, multi and global setting, the tuning and velocity tables, the program maps and the user wavetables. Reads and stores the 64 sounds and 64 multis of the unit, and sounds on a card. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x3e], deviceIdDefault: 0x7f },
  gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 60 : X.isMicrowave(b) ? GAP[b[4]] ?? 0 : 0),
  describe: (raw) => { const m = X.parse(raw); return m ? `Microwave ${TEXT[m.id]?.(m.data) ?? (m.id < 0x16 ? `request ${X.KIND[m.id + 0x40]}` : 'message')}` : null; },
  recognise: isDump, isOwn: isDump, isRequest: (raw) => { const m = X.parse(raw); return !!m && m.id < 0x16; },
  deviceIds: ['waldorf-microwave'],
  libraryItems,
  objects: [soundObj, multiObj, positionsObj, tuningObj, velocityObj, mapsObj, globalObj].map(guard),
  skipOnSend: (raw) => (isOld() && X.isMicrowave(raw) ? 'for OS 2.0 (this unit has an older one)' : null),
  wavetables: microwaveWavetables(),
  requests: [
    request('Sounds A01-B32', 0x10, 9000), request('Multis A01-B32', 0x11, 10000), request('Tuning, velocity and program map tables', 0x12), request('User wavetables', 0x13, 9000),
    request('Global settings', 0x0a), request('Device settings', 0x01), request('Current sound', 0x02), request('Current multi', 0x03), request('Current multi with its sounds', 0x15, 4000), request('OS version', 0x00),
  ],
  fullDump: [
    { request: 'User wavetables', accept: is(0x53), seconds: 4 }, { request: 'Tuning, velocity and program map tables', accept: is(0x52) },
    { request: 'Sounds A01-B32', accept: is(0x50), seconds: 4 }, { request: 'Multis A01-B32', accept: is(0x51), seconds: 5 },
    { request: 'Global settings', accept: is(0x4a) }, { request: 'Device settings', accept: is(0x41) },
  ].map((s) => ({ expect: 1, entry: s.request, ...s })),
};
export default def;
export const _test = { unit };
