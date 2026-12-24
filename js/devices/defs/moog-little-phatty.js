// Moog Little Phatty (Stage, Stage II and Tribute Edition) and Slim Phatty: one format. Layouts and messages:
// moog-lp-format.js; where every byte comes from and what was checked: docs/devices/moog-little-phatty.md.
//
// SysEx F0 04 05 <type> ..., no device ID and no channel. Requests are type 06. Messages of the unit's own that are never
//   sent: its firmware (type 01 sub 01, F0 04 05 00, F0 04 54).
//   A preset message (type 05) is stored at once, the panel message (type 04) goes to the edit buffer only. The "current
//   preset" message (type 02) is stored too, over the preset selected now: never sent, only read.
// The settings message holds the number of the preset in use: with another number the unit loads that one.
// OS 3.12 has 52 settings, 3.21 has 53 in another order, and neither checks: settings go out in the layout of the unit they were
//   last read from (unitOf), whatever the page or a file holds; before any were read, a send asks.

import { PSIZE, GSIZE, FSIZE, TSIZE, PRESETS, TUNINGS, TYPE, M, G, CHARS, NAME_LEN, TNAME_LEN, two, kindOf, isTuning, decodePreset, decodeGlobal, decodeSets, decodeMany, decodeTuning, tuningMessage, tuningName, putTuningName, initTuning, presetName, putName,
  presetParams, globalParams, setParams, tuningParams, initPreset, initGlobal, initSets, controlOf, withControl, settingsFor, isNew, versionText } from './moog-lp-format.js';
import { writeParam } from '../../core/model/memmap.js';
import { toCommon, fromCommon } from './moog-lp-translate.js';

const range = (n) => Array.from({ length: n }, (_, i) => i);
const globalOf = (ctx) => (ctx?.data?.global && ctx.loaded?.has?.('global') ? ctx.data.global : null);
const UNIT = new WeakMap(); // a page's data -> the settings last read from its unit
const unitOf = (ctx) => (ctx?.data && UNIT.get(ctx.data)) || null;
/** Settings that came from the unit itself: its OS and model are known from here on. */
function fromUnit(raw, ctx) { const g = decodeGlobal(raw); if (ctx?.data) UNIT.set(ctx.data, Uint8Array.from(g)); return g; }
const forUnit = (d, ctx) => M.global(settingsFor(d, unitOf(ctx)));
/** Asked before settings go to a unit whose OS is not known, or which has the other one. */
function layoutQuestion(d, ctx) {
  const u = unitOf(ctx), os = isNew(d) ? '3.21' : '3.12';
  if (!u) return `The unit's settings have not been read, so its OS is not known. These are for OS ${os}: another version would mix them up. Send them?`;
  return isNew(u) === isNew(d) ? null : `These settings are for OS ${os}, this unit has OS ${isNew(u) ? '3.21' : '3.12'}: it would mix them up. Open them on the Settings page and send them from there.`;
}
/** The channel the unit listens on: from its settings once read, else the module's. */
export function channelOf(ctx) {
  const g = globalOf(ctx);
  const c = g ? g[4] : 0;
  return c >= 1 && c <= 16 ? c - 1 : ctx?.channel ?? 0;
}
/** Remember which preset the unit is on: the settings message carries the number. */
function onPreset(ctx, n) { const g = globalOf(ctx); if (g && n < PRESETS) g[0] = n; }
/** A program change from the unit (its own knob, or a performance set). */
function followed(raw, ctx) {
  if ((raw[0] & 0xf0) !== 0xc0) return false;
  const g = globalOf(ctx);
  if (g && g[5] >= 1 && g[5] <= 16 && (raw[0] & 15) !== g[5] - 1) return false;
  onPreset(ctx, raw[1]);
  return true;
}
const select = (i, ctx) => { onPreset(ctx, i); return [[0xc0 | channelOf(ctx), i]]; };
const slotName = (_bank, i) => two(i);

/** Settings after one of their own controllers (the LFO's clock, SYNC LOCK), or null. */
function settingControl(d, cc, v) {
  const p = globalParams.find((x) => x.cc === cc);
  if (!p || (cc === 87 && !isNew(d))) return null;
  const o = Uint8Array.from(d);
  writeParam(o, p, Math.min(p.options.length - 1, Math.floor(v / p.step)));
  return o;
}

function simulator() {
  const NAMES = ['Phat Bass', 'Solo Lead', 'Sub Pulse', 'Taurus-ish', 'Wah Sync', 'Slow Sweep', 'Zap!', 'Arp Runner'];
  const make = (i) => {
    const d = initPreset();
    const set = (at, v) => { const w = 0xffff - (v << 4); d[at] = w >> 8; d[at + 1] = w & 0xff; };
    set(0x4b, 900 + ((i * 397) % 3100)); set(0x4d, (i * 211) % 3000); set(0x3d, (i * 733) % 4096); set(0x45, (i * 577) % 4096); set(0x5b, (i * 149) % 1500); set(0x35, 400 + ((i * 331) % 3000)); set(0x19, 500 + ((i * 619) % 3000));
    d[0x10] = i % 6; d[0x12] = i % 4; d[0x13] = (i >> 2) % 4;
    const o = putName(d, `${NAMES[i % 8]} ${1 + (i >> 3)}`);
    o[0] = i + 1;
    return o;
  };
  return () => {
    const st = { presets: range(101).map(make), edit: make(0), global: initGlobal(), sets: initSets(), tunings: range(TUNINGS).map(() => null) }; // a Stage with OS 3.21
    const load = (n) => { st.global[0] = n; st.edit = Uint8Array.from(st.presets[n]); };
    return {
      state: st,
      handle(m) {
        const s = m[0] & 0xf0;
        if (m[0] === 0xf0 && m[1] === 0x7e && m[3] === 6 && m[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 4, 0, 5, 0, 1, 0, 0, 0x33, 0x05, 0xf7]];
        if (isTuning(m)) { st.tunings[Math.min(TUNINGS - 1, m[6])] = decodeTuning(m); return []; }
        if (s !== 0xf0) {
          if ((m[0] & 15) + 1 !== st.global[4]) return [];
          if (s === 0xc0 && m[1] < PRESETS && st.global[0x0e] & 4) load(m[1]);
          else if (s === 0xb0 && settingControl(st.global, m[1], m[2])) st.global = settingControl(st.global, m[1], m[2]);
          else if (s === 0xb0) st.edit = withControl(st.edit, m[1], m[2]) ?? st.edit;
          return [];
        }
        const k = kindOf(m);
        if (k === null) return m[1] === 0x7e ? [] : null;
        if (k === TYPE.request) {
          return [[() => M.all(st.presets), () => M.current(st.presets[st.global[0]]), () => M.bulk(st.global, st.sets, st.presets), () => M.panel(st.edit), () => M.preset(m[5], st.presets[Math.min(100, m[5])]), () => M.global(st.global), () => M.sets(st.sets)][m[4]]()];
        }
        if (k === TYPE.panel) st.edit = decodePreset(m);
        else if (k === TYPE.preset && m[5] < PRESETS) { st.presets[m[5]] = decodePreset(m); st.presets[m[5]][0] = m[5] + 1; } else if (k === TYPE.current) { st.presets[st.global[0]] = decodePreset(m); load(st.global[0]); }
        else if (k === TYPE.global) { const was = st.global[0]; st.global = decodeGlobal(m); if (st.global[0] !== was) load(st.global[0]); } else if (k === TYPE.sets) st.sets = decodeSets(m);
        else if (k === TYPE.all || k === TYPE.bulk) {
          const x = decodeMany(m);
          if (x.global) { st.global = x.global; st.sets = x.sets; }
          x.presets.forEach((p, i) => { st.presets[i] = p; });
        }
        return [];
      },
    };
  };
}

const LABEL = { 1: 'All presets', 2: 'Current preset', 3: 'Bulk dump', 4: 'Panel', 7: 'Settings', 8: 'Performance sets' };
const labelOf = (raw) => (isTuning(raw) ? `Tuning scale ${raw[6]}` : kindOf(raw) === TYPE.preset ? `Preset ${two(raw[5])}` : LABEL[kindOf(raw)]);
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 4 && raw[6] === 0 && raw[7] === 5;
const presetItem = (key, label, data, msgs) => ({ key, label, name: presetName(data), object: 'preset', data, msgs });

/** Saved messages as single ones the unit stores: a whole dump becomes a message for each preset. */
function items(msgs, ctx) {
  return msgs.flatMap((m, i) => {
    if (isTuning(m)) { const data = decodeTuning(m); return [{ key: String(i), label: labelOf(m), name: tuningName(data), object: 'tuning', data, msgs: [m] }]; }
    const k = kindOf(m);
    if (k === TYPE.preset || k === TYPE.panel || k === TYPE.current) { const data = decodePreset(m); return [presetItem(String(i), labelOf(m), data, [k === TYPE.current ? M.panel(data) : m])]; }
    if (k === TYPE.global) return [{ key: String(i), label: 'Settings', name: '', object: 'global', data: decodeGlobal(m), msgs: [unitOf(ctx) ? forUnit(decodeGlobal(m), ctx) : m] }];
    if (k === TYPE.sets) return [{ key: String(i), label: 'Performance sets', name: '', object: 'sets', data: decodeSets(m), msgs: [m] }];
    if (k !== TYPE.all && k !== TYPE.bulk) return [];
    const x = decodeMany(m);
    return [
      ...x.presets.map((d, n) => presetItem(`${i}.${n}`, `Preset ${two(n)}`, d, [M.preset(n, d)])),
      ...(x.sets ? [{ key: `${i}.s`, label: 'Performance sets', name: '', object: 'sets', data: x.sets, msgs: [M.sets(x.sets)] }, { key: `${i}.g`, label: 'Settings', name: '', object: 'global', data: x.global, msgs: [forUnit(x.global, ctx)] }] : []),
    ];
  });
}

const press = (cc, v) => (api) => api.send([[0xb0 | channelOf(api.ctx), cc, v]]);
const layoutOf = (params) => [...new Set(params.map((p) => p.group))].map((group) => ({ group }));

export default {
  coverage: 'Edits every value of a Little Phatty preset, the settings and the performance sets, sends tuning scales, reads and stores the 100 presets, for OS 3.12 and 3.21. Checked against the units\' own OS in an emulator (Stage and Slim with both, Tribute with 3.12), not on hardware.',
  sysex: { manufacturer: [0x04], model: 0x05 },
  deviceId: false,
  identity: ours,
  describeIdentity: (raw) => (ours(raw) ? `${raw[8] === 0 && raw[9] === 0 ? 'Little Phatty Tribute Edition' : raw[8] === 0 && raw[9] === 1 ? 'Little Phatty Stage' : raw[8] === 0 && raw[9] === 2 ? 'Slim Phatty' : 'Phatty'} (${versionText(raw[12] | (raw[13] << 7))})` : null),
  unitSetup: [
    { name: 'MIDI CH IN', value: '1-16', where: 'MASTER > MIDI CH IN', need: 'knob changes and Play.', more: 'Read from the unit when it connects. Dumps work on any channel, also when it is OFF.' },
    { name: 'PROGRAM CHANGE', value: 'SND: ON RCV: ON', where: 'MASTER > PROGRAM CHANGE', need: 'Play, and to follow the preset chosen on the unit.' },
    { name: 'MIDI MERGE', value: 'OFF', where: 'MASTER > MIDI SETUP', need: 'reading from the unit.' },
  ],
  minGap: 10,
  gapAfter: (m) => ({ [TYPE.preset]: 60, [TYPE.global]: 40, [TYPE.sets]: 40, [TYPE.all]: 2000, [TYPE.bulk]: 2000 }[kindOf(m)] ?? (isTuning(m) ? 60 : 0)),
  sendQuestion: (msgs, ctx) => {
    const m = msgs.find((r) => [TYPE.global, TYPE.bulk].includes(kindOf(r)));
    const text = m ? layoutQuestion(kindOf(m) === TYPE.bulk ? decodeMany(m).global : decodeGlobal(m), ctx) : null;
    return text ? { title: 'Settings of another OS', text, ok: 'Send anyway' } : null;
  },
  // a tuning message is everybody's: read in the library when it stands beside this unit's own
  recognise: (raw) => { const k = kindOf(raw); return k !== null && k !== TYPE.request; },
  isRequest: (raw) => kindOf(raw) === TYPE.request,
  describe: (raw) => {
    const k = kindOf(raw);
    if (k === null) return null;
    if (k === TYPE.request) return `Little Phatty request: ${['all presets', 'current preset', 'bulk dump', 'panel', `preset ${two(raw[5])}`, 'settings', 'performance sets'][raw[4]]}`;
    return `Little Phatty ${labelOf(raw).toLowerCase()}${[2, 4, 5].includes(k) ? ` ${presetName(decodePreset(raw))}` : ''}`;
  },
  simulate: simulator(),
  libraryItems: items,
  objects: [
    {
      key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: PSIZE, autoLoad: true, init: initPreset, params: presetParams, cols: 3, name: presetName,
      nameField: { length: NAME_LEN, chars: CHARS, get: presetName, set: putName, send: (d) => M.panel(d), help: 'Letters, digits, space and !#$%&()*?@-' },
      sections: [{ key: 'sound', label: 'LFO and oscillators' }, { key: 'filter', label: 'Filter and envelopes' }, { key: 'arp', label: 'Keyboard and arpeggiator' }, { key: 'panel', label: 'Panel' }],
      layout: layoutOf(presetParams),
      groupInfo: { [G.knobs]: { note: 'What each section\'s one knob points at.' }, [G.map]: { note: 'A controller for each section\'s knob. With OS 3.12 "Goes to" and "knob value" work after Store and Play.' } },
      note: 'Changes are heard at once and are not stored: use Store to keep them.',
      request: () => M.request('panel'), match: (raw) => kindOf(raw) === TYPE.panel, decode: decodePreset,
      sendParam: (p, _v, d, ctx) => (p.readOnly || (p.stored && !(unitOf(ctx) && isNew(unitOf(ctx)))) ? null : controlOf(p, d, channelOf(ctx)) ?? M.panel(d)),
      sendAll: { label: 'Send to the unit', title: 'Send the whole preset to the edit buffer (heard at once, not stored)', build: (d) => M.panel(d) },
      toSyx: (d) => M.panel(d),
      fromSyx: (msgs) => { const m = msgs.find((r) => [TYPE.panel, TYPE.preset, TYPE.current].includes(kindOf(r))); return m ? decodePreset(m) : null; },
      receive: (raw, d, ctx) => {
        if ([TYPE.panel, TYPE.current].includes(kindOf(raw))) return decodePreset(raw);
        if (followed(raw, ctx) || (raw[0] & 0xf0) !== 0xb0) return null;
        const g = globalOf(ctx);
        if ((raw[0] & 15) !== (g && g[5] ? g[5] - 1 : ctx?.channel ?? 0)) return null;
        return withControl(d, raw[1], raw[2]);
      },
      actions: [
        { label: 'Init', title: 'Start from a plain sound (not sent until you change something or press Send)', run: (api) => api.setData(initPreset()) },
        { label: 'Arp on', title: 'Start the arpeggiator', run: press(90, 127) }, { label: 'Arp off', title: 'Stop the arpeggiator', run: press(90, 0) },
        { label: 'Latch on', title: 'The arpeggiator holds its notes', run: press(91, 127) }, { label: 'Latch off', title: 'The arpeggiator follows the keys', run: press(91, 0) },
      ],
      slots: {
        label: 'Presets', banks: [[0, 'Presets (00-99)']], count: () => PRESETS, slotLabel: slotName, name: presetName, autoNames: [0],
        recall: (_bank, i, ctx) => select(i, ctx),
        fetch: async (api, _bank, i) => { api.send(select(i, api.ctx)); return api.request(M.request('preset', i), (raw) => kindOf(raw) === TYPE.preset && raw[5] === i, decodePreset); },
        fetchName: (api, _bank, i) => api.request(M.request('preset', i), (raw) => kindOf(raw) === TYPE.preset && raw[5] === i, (raw) => presetName(decodePreset(raw))),
        store: (_bank, i, _ctx, d) => M.preset(i, d),
      },
      generator: true, toCommon, fromCommon,
    },
    {
      key: 'sets', page: 'Performance sets', icon: '▦', label: 'Performance sets', size: FSIZE, autoLoad: false, init: initSets, params: setParams, cols: 4, namesFrom: ['preset'], mainlib: false,
      layout: layoutOf(setParams), note: 'Eight presets for each of the four sets on the unit\'s PERFORM SET page. Changes are stored at once.',
      request: () => M.request('sets'), match: (raw) => kindOf(raw) === TYPE.sets, decode: decodeSets,
      sendParam: (_p, _v, d) => M.sets(d),
      sendAll: { label: 'Send to the unit', title: 'Store all four sets', build: (d) => M.sets(d) }, toSyx: (d) => M.sets(d),
      fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === TYPE.sets); return m ? decodeSets(m) : null; },
      receive: (raw, _d, ctx) => { followed(raw, ctx); return kindOf(raw) === TYPE.sets ? decodeSets(raw) : null; },
    },
    {
      key: 'tuning', page: 'Tuning scales', icon: '♪', label: 'Tuning scale', size: TSIZE, autoLoad: false, init: initTuning, params: tuningParams, cols: 4, name: tuningName, mainlib: false,
      nameField: { length: TNAME_LEN, chars: CHARS, get: tuningName, set: putTuningName, help: 'Letters, digits, space and !#$%&()*?@-' },
      layout: layoutOf(tuningParams), note: 'The unit cannot be asked for its scales. Store sends this one; choose it on the Settings page or in a preset.',
      sendParam: () => null, toSyx: (d) => tuningMessage(1, d),
      fromSyx: (msgs) => { const m = msgs.find(isTuning); return m ? decodeTuning(m) : null; },
      receive: (raw, _d, ctx) => { followed(raw, ctx); return null; },
      actions: [{ label: 'Init', title: 'Equal temperament', run: (api) => api.setData(initTuning()) }],
      slots: {
        label: 'Tuning scales', banks: [[0, 'Scales (1-31)']], count: () => TUNINGS - 1, slotLabel: (_b, i) => String(i + 1), name: tuningName, note: () => 'Scale 0 is the unit\'s own, Equal Temp.',
        store: (_bank, i, _ctx, d) => tuningMessage(i + 1, d),
      },
    },
    {
      key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: GSIZE, autoLoad: true, init: initGlobal, params: globalParams, cols: 3, namesFrom: ['preset'],
      layout: layoutOf(globalParams), note: 'Changes work at once and are stored. Leave Program change send on: the editor then knows which preset the unit is on, which a settings change selects again.',
      fetch: (api) => api.request(M.request('global'), (raw) => kindOf(raw) === TYPE.global, (raw) => fromUnit(raw, api.ctx)),
      sendParam: (p, _v, d, ctx) => {
        if (p.readOnly) return null;
        if (p.key === 'g0') return select(d[0], ctx);
        return p.cc ? controlOf(p, d, channelOf(ctx)) : forUnit(d, ctx);
      },
      sendAll: { label: 'Send to the unit', title: 'Store all settings', question: (d, ctx) => (unitOf(ctx) ? null : layoutQuestion(d, ctx)), build: (d, ctx) => forUnit(d, ctx) }, toSyx: (d) => M.global(d),
      fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === TYPE.global); return m ? decodeGlobal(m) : null; },
      receive: (raw, d, ctx) => {
        if (kindOf(raw) === TYPE.global) return fromUnit(raw, ctx);
        if (followed(raw, ctx)) return Uint8Array.from(d);
        return (raw[0] & 0xf0) === 0xb0 && (raw[0] & 15) === (d[5] ? d[5] - 1 : ctx?.channel ?? 0) ? settingControl(d, raw[1], raw[2]) : null;
      },
    },
  ],
  requests: [
    { label: 'Panel', bytes: () => M.request('panel') }, { label: 'Settings', bytes: () => M.request('global') }, { label: 'Performance sets', bytes: () => M.request('sets') },
    { label: 'All presets', bytes: () => M.request('all') }, { label: 'Bulk dump', bytes: () => M.request('bulk') },
  ],
  fullDump: [
    ...range(PRESETS).map((i) => ({ label: `Preset ${two(i)}`, entry: 'Presets', group: 'Presets', bytes: () => M.request('preset', i), expect: 1, timeout: 2000, seconds: 0.1, accept: (raw) => kindOf(raw) === TYPE.preset && raw[5] === i })),
    { request: 'Settings', expect: 1, accept: (raw) => kindOf(raw) === TYPE.global }, { request: 'Performance sets', expect: 1, accept: (raw) => kindOf(raw) === TYPE.sets },
  ],
};
