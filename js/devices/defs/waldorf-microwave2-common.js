// Waldorf Microwave II / XT / XTk: sounds, multis, user wavetables and settings. One OS for all models (2.33).
// Messages: waldorf-microwave2-codec.js; parameters: -params.js; docs/devices/waldorf-microwave2.md.
//
// The unit plays one sound (Sound mode) or a multi of eight instruments (Multi mode), each with a sound and an edit buffer.

import { byteName, changedAt, charRange } from '../generic/namefield.js';
import * as X from './waldorf-microwave2-codec.js';
import * as P from './waldorf-microwave2-params.js';
import { curve } from './waldorf-microwave-params.js';
import { soundToCommon, soundFromCommon, multiToCommon, multiFromCommon } from './waldorf-microwave2-translate.js';
import { microwave2Wavetables, TABLES, tableName } from './waldorf-microwave2-wavetable.js';
import { simulate } from './waldorf-microwave2-sim.js';

const { M, ID } = X;
const CHARS = charRange(32, 126);
const NAME_HELP = '16 characters: letters, digits and signs';
const SOUND_NAME = { ...byteName({ at: 240, length: 16 }), chars: CHARS, help: NAME_HELP };
const MULTI_NAME = { ...byteName({ at: 16, length: 16 }), chars: CHARS, help: NAME_HELP };
export const soundName = (d) => SOUND_NAME.get(d).trim();
export const multiName = (d) => MULTI_NAME.get(d).trim();
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

export function microwave2Definition({ id, xt }) {
  const dev = (ctx) => ctx?.deviceId ?? 0x7f;
  // what the Sound page edits: -1 the sound of Sound mode, 0-7 an instrument; chosen: by the user, so the unit follows
  const unit = { part: -1, chosen: false, table: X.USER_TABLE };
  const inst = () => Math.max(0, unit.part);
  const forget = (ctx, ...keys) => keys.forEach((k) => ctx?.loaded?.delete?.(k));

  async function ask(api, bytes, ok, timeout = 3000) {
    const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => ok(X.parse(raw)), timeout });
    return X.parse(Uint8Array.from(r.raw ?? r)).data;
  }
  const at = (d, [b, n]) => d[0] === b && d[1] === n;
  const readSound = async (api, place) => X.cleanSound((await ask(api, M.soundReq(dev(api.ctx), place), (m) => m?.id === ID.sound && at(m.data, place))).slice(2));
  const readMulti = async (api, place) => X.cleanMulti((await ask(api, M.multiReq(dev(api.ctx), place), (m) => m?.id === ID.multi && at(m.data, place))).slice(2));
  const readMode = async (api) => (await ask(api, M.modeReq(dev(api.ctx)), (m) => m?.id === ID.mode))[0];
  const readGlobal = async (api) => ask(api, M.globalReq(dev(api.ctx)), (m) => m?.id === ID.global);

  /** The unit in the mode the Sound page edits: it follows a choice made here, else the page follows the unit. */
  async function agree(api) {
    const multi = !!(await readMode(api));
    if (multi === unit.part >= 0) return;
    if (unit.chosen) api.send(M.mode(dev(api.ctx), !multi)); else unit.part = multi ? 0 : -1;
  }
  const place = () => (unit.part < 0 ? X.EDIT : X.partBuffer(unit.part));
  const soundMsgs = (d, ctx) => [...(unit.part < 0 ? [M.mode(dev(ctx), false)] : []), M.sound(dev(ctx), place(), d)];
  const readPart = async (api) => { await agree(api); return readSound(api, place()); };

  /** Bank select and program change to sound n, on the unit's own channel. */
  async function pick(api, n) {
    const g = await readGlobal(api);
    const ch = g[4] > 1 ? g[4] - 2 : api.ctx.channel ?? 0;
    api.send([[0xb0 | ch, 32, n >> 7], [0xc0 | ch, n & 127]]);
  }

  // ---------------------------------------------------------------- sound
  const soundObj = {
    key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: X.SOUND, init: X.initSound, params: P.SOUND_PARAMS, sections: P.SECTIONS, layout: P.LAYOUT, cols: 2, autoLoad: true, namesFrom: [],
    groupInfo: {
      'Wave envelope': {
        envelope: (_ps, d) => ({ times: Array.from({ length: 8 }, (_, i) => `s${125 + 2 * i}`), levels: Array.from({ length: 8 }, (_, i) => `s${126 + 2 * i}`), start: 0, sustain: d[144] }),
        note: 'Eight stages. The key on loop ends at the last stage before the key is released.',
      },
      'User pattern': { note: 'The arpeggiator\'s own rhythm: a step that is on plays, one that is off is a rest.', steps: { lanes: { '': 'Play' }, end: 'User pattern length' } },
      'Free envelope': { envelope: false }, 'Modulations': { envelope: false }, 'LFO 1': { envelope: false }, 'LFO 2': { envelope: false }, 'Control delay': { envelope: false }, 'Modifier 1': { envelope: false }, 'Modifier 2': { envelope: false }, 'Modifier 3': { envelope: false }, 'Modifier 4': { envelope: false },
      Effect: { note: xt ? '' : 'The delays need the XT\'s main board.' },
    },
    target: {
      label: 'Edit', title: 'The sound of Sound mode, or of an instrument of the multi playing now',
      options: () => [[-1, 'Sound mode'], ...Array.from({ length: X.INSTRUMENTS }, (_, i) => [i, `Multi, instrument ${i + 1}`])],
      value: () => unit.part, set: (v) => { unit.part = Number(v); unit.chosen = true; },
    },
    note: 'Select under Edit what the unit plays: Sound mode, or an instrument of the multi. Changes play at once; Store keeps them.',
    name: soundName, setName: (d, n) => SOUND_NAME.set(d, n),
    nameField: { ...SOUND_NAME, keys: Array.from({ length: 16 }, (_, i) => `name${i + 1}`), send: (d, ctx, before) => changedAt(d, before, 240, 16).map((i) => M.soundParam(dev(ctx), inst(), 240 + i, d[240 + i])) },
    fetch: readPart,
    sendParam: (p, _v, d, ctx) => M.soundParam(dev(ctx), inst(), p.offset, d[p.offset]),
    sendAll: { label: 'Send to edit buffer', title: 'Send the whole sound; nothing is stored', build: (d, ctx) => soundMsgs(d, ctx) },
    toSyx: (d, ctx) => M.sound(dev(ctx), X.EDIT, d),
    fromSyx: (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m?.id === ID.sound) return X.cleanSound(X.partsOf(m)[0][1]); } return null; },
    receive: (raw, d) => {
      const m = X.parse(raw);
      if (m?.id === ID.sound) return at(m.data, place()) ? X.cleanSound(m.data.slice(2)) : null;
      if (m?.id !== ID.soundParam || m.data[0] !== inst()) return null;
      const out = Uint8Array.from(d); out[(m.data[1] << 7) | m.data[2]] = m.data[3]; return out;
    },
    actions: [{ label: 'Init', title: 'The unit\'s own starting sound', run: (api) => { const d = X.initSound(); api.setData(d); api.send(soundMsgs(d, api.ctx)); } }],
    slots: {
      label: 'Sounds', banks: [[0, 'Bank A'], [1, 'Bank B']], count: 128, slotLabel: (b, i) => X.slotName(128 * b + i), name: soundName, writable: () => true, autoNames: [0],
      recall: () => null,
      fetchName: async (api, b, i) => soundName(await readSound(api, [b, i])),
      // the unit goes to that sound; when it did not follow, its edit buffer gets the data
      play: async (api, b, i) => { await soundObj.slots.fetch(api, b, i); },
      fetch: async (api, b, i) => {
        const d = await readSound(api, [b, i]);
        await agree(api);
        if (unit.part < 0) await pick(api, 128 * b + i);
        else { forget(api.ctx, 'multi'); api.send([M.instParam(dev(api.ctx), unit.part, 0, b), M.instParam(dev(api.ctx), unit.part, 1, i)]); }
        if (!same(await readSound(api, place()), d)) api.send(M.sound(dev(api.ctx), place(), d));
        return d;
      },
      store: (b, i, ctx, d) => M.sound(dev(ctx), [b, i], d),
    },
    toCommon: soundToCommon, fromCommon: soundFromCommon,
    generator: { exclude: ['Not used', 'Play access'] },
  };

  // ---------------------------------------------------------------- multi
  const multiMsgs = (d, ctx) => { forget(ctx, 'sound'); return [M.mode(dev(ctx), true), M.multi(dev(ctx), X.EDIT, d)]; };
  const multiObj = {
    key: 'multi', page: 'Multi', icon: '▤', label: 'Multi', size: X.MULTI, init: X.initMulti, params: P.MULTI_PARAMS, cols: 3, autoLoad: true,
    sections: [{ key: 'parts', label: 'MIDI channels' }, { key: 'common', label: 'Common' }, ...Array.from({ length: X.INSTRUMENTS }, (_, i) => ({ key: `inst${i}`, label: `Inst ${i + 1}` }))],
    namesFrom: ['sound'],
    multi: {
      tab: 'parts', label: 'Instruments', count: X.INSTRUMENTS, section: (i) => `inst${i}`, partLabel: (i) => `Inst ${i + 1}`, on: (i, d) => d[X.instAt(i) + 7] > 0,
      columns: [
        { label: 'Status', params: ['Status'], role: 'on' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Sound', params: ['Sound'], role: 'patch' },
        { label: 'Volume', params: ['Volume'] }, { label: 'Panning', params: ['Panning'] }, { label: 'Output', params: ['Output'] },
      ],
      note: 'Only instruments 1-3 use the effect of their sound.',
    },
    note: 'Changes play when the unit is in Multi mode. Send to edit buffer puts it there.',
    name: multiName, setName: (d, n) => MULTI_NAME.set(d, n),
    nameField: { ...MULTI_NAME, keys: Array.from({ length: 16 }, (_, i) => `name${i + 1}`), send: (d, ctx, before) => changedAt(d, before, 16, 16).map((i) => M.multiParam(dev(ctx), 16 + i, d[16 + i])) },
    fetch: (api) => readMulti(api, X.EDIT),
    sendParam: (p, _v, d, ctx) => {
      if (p.offset < 32) return M.multiParam(dev(ctx), p.offset, d[p.offset]);
      const i = Math.floor((p.offset - 32) / 28);
      const o = p.offset - X.instAt(i);
      if (p.picks) { if (i === unit.part) forget(ctx, 'sound'); return [M.instParam(dev(ctx), i, 0, d[p.offset]), M.instParam(dev(ctx), i, 1, d[p.offset + 1])]; }
      return M.instParam(dev(ctx), i, o, d[p.offset]);
    },
    sendAll: { label: 'Send to edit buffer', title: 'Switch to Multi mode and send the whole multi; nothing is stored', build: multiMsgs },
    toSyx: (d, ctx) => M.multi(dev(ctx), X.EDIT, d),
    fromSyx: (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m?.id === ID.multi) return X.cleanMulti(X.partsOf(m)[0][1]); } return null; },
    receive: (raw, d) => {
      const m = X.parse(raw);
      if (m?.id === ID.multi) return at(m.data, X.EDIT) ? X.cleanMulti(m.data.slice(2)) : null;
      if (m?.id !== ID.multiParam) return null;
      const [l, p, v] = m.data;
      if (l === 0x20 ? p > 31 : l > 7 || p > 27) return null;
      const out = Uint8Array.from(d); out[l === 0x20 ? p : X.instAt(l) + p] = v; return out;
    },
    actions: [{ label: 'Init', title: 'The unit\'s own starting multi', run: (api) => { const d = X.initMulti(); api.setData(d); api.send(multiMsgs(d, api.ctx)); } }],
    slots: {
      label: 'Multis', banks: [[0, 'Multis']], count: 128, slotLabel: (_b, i) => X.multiSlot(i), name: multiName, writable: () => true,
      recall: () => null,
      fetchName: async (api, b, i) => multiName(await readMulti(api, [b, i])),
      play: async (api, b, i) => { await multiObj.slots.fetch(api, b, i); },
      fetch: async (api, b, i) => { const d = await readMulti(api, [b, i]); api.send(multiMsgs(d, api.ctx)); return d; },
      store: (b, i, ctx, d) => M.multi(dev(ctx), [b, i], d),
    },
    toCommon: multiToCommon, fromCommon: multiFromCommon,
  };

  // ---------------------------------------------------------------- user wavetables: positions
  const positionsObj = {
    key: 'setup', page: 'Wave positions', icon: '∿', label: 'Wave positions', size: 2 * X.POSITIONS, params: P.POSITION_PARAMS, cols: 1,
    init: () => P.positionData(Array.from({ length: X.POSITIONS }, (_, i) => (i ? (i === 60 ? 1 : X.NO_WAVE) : 0))),
    note: 'The wave at each position of a user wavetable; -1 leaves it to the unit, which blends the waves on both sides. Changes are written into the unit\'s memory at once.',
    groupInfo: { Waves: { wide: true, note: 'Waves: 0-299 in the unit, 1000-1249 user. Position 0 needs one. Drawing and importing: Wavetable tools.', draw: ({ data }) => curve(P.positionList(data).map((n) => (n >= 0 ? 1 : 0)), { bars: true, label: 'Positions with a wave of their own' }) } },
    target: { label: 'Table', options: () => TABLES.map((t) => [t, tableName(t)]), value: () => unit.table, set: (v) => { unit.table = Number(v); } },
    fetch: async (api) => P.positionData(X.positionsFrom((await ask(api, M.tableReq(dev(api.ctx), unit.table), (m) => m?.id === ID.table && m.data[1] === unit.table)).slice(2))),
    sendParam: (_p, _v, d, ctx) => M.table(dev(ctx), unit.table, P.positionList(d)),
    sendAll: { label: 'Send to unit', title: 'Replace the selected table in the unit', build: (d, ctx) => M.table(dev(ctx), unit.table, P.positionList(d)) },
    toSyx: (d, ctx) => M.table(dev(ctx), unit.table, P.positionList(d)),
    fromSyx: (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m?.id === ID.table) return P.positionData(X.positionsFrom(m.data.slice(2))); } return null; },
    receive: (raw) => { const m = X.parse(raw); return m?.id === ID.table && m.data[1] === unit.table ? P.positionData(X.positionsFrom(m.data.slice(2))) : null; },
  };

  // ---------------------------------------------------------------- settings
  const globalObj = {
    key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: X.GLOBAL, init: X.initGlobal, params: P.GLOBAL_PARAMS, cols: 3, autoLoad: true, namesFrom: ['sound', 'multi'],
    note: 'The unit stores these when it is switched off with its button.',
    fetch: async (api) => X.cleanGlobal(await readGlobal(api)),
    sendParam: (p, _v, d, ctx) => M.globalParam(dev(ctx), p.offset, d[p.offset]),
    sendAll: { label: 'Send to unit', title: 'Replace the unit\'s settings, its device ID too', build: (d, ctx) => M.global(dev(ctx), d) },
    toSyx: (d, ctx) => M.global(dev(ctx), d),
    fromSyx: (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m?.id === ID.global) return X.cleanGlobal(m.data); } return null; },
    receive: (raw, d) => {
      const m = X.parse(raw);
      if (m?.id === ID.global) return X.cleanGlobal(m.data);
      if (m?.id !== ID.globalParam || m.data[0] >= X.GLOBAL) return null;
      const out = Uint8Array.from(d); out[m.data[0]] = m.data[1]; return out;
    },
  };

  // ---------------------------------------------------------------- files and dumps
  function libraryItems(msgs) {
    const out = [];
    const waves = new Map(); // the user waves in the file, for the tables that use them
    const list = msgs.map((r) => [r, X.parse(r)]);
    for (const [r, m] of list) if (m?.id === ID.wave) waves.set(X.numberAt(m.data), r);
    const used = new Set();
    list.forEach(([r, m], k) => {
      const d = m?.data;
      if (m?.id === ID.sound || m?.id === ID.multi) {
        const s = m.id === ID.sound;
        X.partsOf(m).forEach(([n, raw], i) => {
          const data = s ? X.cleanSound(raw) : X.cleanMulti(raw);
          const name = s ? soundName(data) : multiName(data);
          const where = n === null ? (s && d[0] === 0x30 ? ` of instrument ${d[1] + 1}` : '') : ` ${s ? X.slotName(n) : X.multiSlot(n)}`;
          const to = n === null ? X.EDIT : s ? X.soundAt(n) : [0, n];
          out.push({ key: `${k}:${i}`, label: `${s ? 'Sound' : 'Multi'}${where}`, name, object: s ? 'sound' : 'multi', data, msgs: [s ? M.sound(0x7f, to, data) : M.multi(0x7f, to, data)] });
        });
      } else if (m?.id === ID.table) {
        const positions = X.positionsFrom(d.slice(2));
        const need = [...new Set(positions)].filter((n) => waves.has(n));
        need.forEach((n) => used.add(n));
        const name = d[1] >= X.USER_TABLE ? tableName(d[1]) : P.tableLabel(d[1]);
        out.push({ key: `${k}`, label: `Wavetable ${name}`, name, object: 'setup', data: P.positionData(positions), msgs: [...need.map((n) => waves.get(n)), r] });
      } else if (m?.id === ID.global) out.push({ key: `${k}`, label: 'Global settings', name: 'Global settings', object: 'global', data: X.cleanGlobal(d), msgs: [r] });
      else if (m?.id !== ID.wave) out.push({ key: `${k}`, label: `Message ${k + 1}`, name: '', msgs: [r] });
    });
    for (const [n, r] of waves) if (!used.has(n)) out.push({ key: `w${n}`, label: `Wave ${n}`, name: '', msgs: [r] });
    return out;
  }

  const placeText = ([b, n], s) => (b === 0x10 ? 'all' : b === 0x20 ? 'edit buffer' : b === 0x30 ? `instrument ${n + 1}` : s ? X.slotName((b << 7) | n) : X.multiSlot(n));
  const partText = (l) => (l === 0x20 ? '' : ` of instrument ${l + 1}`);
  const TEXT = {
    [ID.soundReq]: (d) => `request sound ${placeText(d, true)}`, [ID.multiReq]: (d) => `request multi ${placeText(d)}`, [ID.waveReq]: (d) => `request wave ${X.numberAt(d)}`, [ID.tableReq]: (d) => `request wavetable ${d[1] + 1}`,
    [ID.globalReq]: () => 'request settings', [ID.displayReq]: () => 'request display', [ID.modeReq]: () => 'request mode',
    [ID.sound]: (d) => `sound ${placeText(d, true)} "${soundName(d.slice(2))}"`, [ID.multi]: (d) => `multi ${placeText(d)} "${multiName(d.slice(2))}"`, [ID.wave]: (d) => `wave ${X.numberAt(d)}`, [ID.table]: (d) => `wavetable ${d[1] + 1}`,
    [ID.global]: () => 'settings', [ID.display]: () => 'display', [ID.mode]: (d) => (d[0] ? 'Multi mode' : 'Sound mode'),
    [ID.soundParam]: (d) => `sound parameter ${(d[1] << 7) | d[2]} = ${d[3]} (instrument ${d[0] + 1})`, [ID.multiParam]: (d) => `multi parameter ${d[1]}${partText(d[0])} = ${d[2]}`, [ID.globalParam]: (d) => `global parameter ${d[0]} = ${d[1]}`,
    [ID.displayParam]: () => 'display character', [ID.remote]: () => 'panel control', [ID.displayRecall]: () => 'display recall',
  };
  // Measured in OS 2.33. Loading a sound with its wavetable takes the unit 0.23 s, a multi with its eight sounds 1.5 to 1.9 s,
  // and changes sent meanwhile get lost. Stored dumps go into a flash memory that the OS tidies now and then for 8 s
  // ("Reorganising Memory"): its MIDI buffer holds 8 KB, so stored dumps go out at a rate that fits even if it takes 12 s.
  const pause = (b) => {
    if ((b[0] & 0xf0) === 0xc0) return 350;
    const m = X.parse(b); const d = m?.data;
    const edit = d?.[0] >= 0x20;
    switch (m?.id) {
      case ID.mode: return 700;
      case ID.multi: return edit ? 2200 : 320;
      case ID.sound: return edit ? 350 : 320;
      case ID.table: return 320;
      case ID.wave: return 160;
      case ID.soundParam: return d[1] === 0 && d[2] === 25 ? 350 : 0;
      case ID.multiParam: return d[0] < 8 && d[1] < 2 ? 350 : 0;
      default: return 0;
    }
  };
  const DUMPS = new Set([ID.sound, ID.multi, ID.wave, ID.table, ID.global]);
  const isDump = (raw) => DUMPS.has(X.parse(raw)?.id);
  const step = (entry, label, bytes, accept) => ({ entry, label, group: entry, bytes, accept: (raw) => { const m = X.parse(raw); return !!m && accept(m); }, expect: 1, timeout: 1500, seconds: 0.12 });
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));

  return {
    gapAfter: pause,
    simulate: () => simulate({ xt }),
    unitSetup: [{ name: 'Parameter Control, Receive', value: 'on', where: 'Global, MIDI 2', need: 'changes made here to be heard at once.', more: 'The Global page here can switch it on too.' }],
    coverage: 'Edits every sound, multi and setting. Reads and stores the 256 sounds and 128 multis. Draws, reads and sends the 32 user wavetables and their 250 waves. Checked with its own OS in an emulator, not on hardware.',
    sysex: { manufacturer: [0x3e], deviceIdDefault: 0x7f },
    describe: (raw) => { const m = X.parse(raw); return m ? `Microwave II / XT ${TEXT[m.id]?.(m.data) ?? 'message'}` : null; },
    recognise: isDump, isOwn: isDump, isRequest: (raw) => { const m = X.parse(raw); return !!m && m.id < 0x10; },
    deviceIds: ['waldorf-microwave2', 'waldorf-microwavext'],
    identity: (raw) => !!X.identity(raw),
    libraryItems,
    objects: [soundObj, multiObj, positionsObj, globalObj],
    wavetables: microwave2Wavetables(),
    requests: [
      { label: 'Current sound', bytes: (ctx) => M.soundReq(dev(ctx), X.EDIT) }, { label: 'Current multi', bytes: (ctx) => M.multiReq(dev(ctx), X.EDIT) },
      { label: 'Global settings', bytes: (ctx) => M.globalReq(dev(ctx)) }, { label: 'Mode', bytes: (ctx) => M.modeReq(dev(ctx)) }, { label: 'Display', bytes: (ctx) => M.displayReq(dev(ctx)) },
    ],
    fullDump: [
      ...many(X.USER_WAVES, (i) => step('User wavetables', `User wave ${X.USER_WAVE + i}`, (ctx) => M.waveReq(dev(ctx), X.USER_WAVE + i), (m) => m.id === ID.wave && X.numberAt(m.data) === X.USER_WAVE + i)),
      ...TABLES.map((t) => step('User wavetables', `Wavetable ${tableName(t)}`, (ctx) => M.tableReq(dev(ctx), t), (m) => m.id === ID.table && m.data[1] === t)),
      ...many(256, (n) => step(`Sounds ${'AB'[n >> 7]}`, `Sound ${X.slotName(n)}`, (ctx) => M.soundReq(dev(ctx), X.soundAt(n)), (m) => m.id === ID.sound && at(m.data, X.soundAt(n)))),
      ...many(128, (n) => step('Multis', `Multi ${X.multiSlot(n)}`, (ctx) => M.multiReq(dev(ctx), [0, n]), (m) => m.id === ID.multi && at(m.data, [0, n]))),
      step('Global settings', 'Global settings', (ctx) => M.globalReq(dev(ctx)), (m) => m.id === ID.global),
    ],
    _id: id, _unit: unit,
  };
}
