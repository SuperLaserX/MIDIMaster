// Moog Minitaur. Words, parameters and settings: moog-mini-format.js; messages shared with its family: moog-codebox.js; where
// every value comes from and what was checked: docs/devices/moog-minitaur.md.
//
// SysEx F0 04 08 <type> ..., no device ID and no channel. A preset message (type 05) is stored at once, the panel message
//   (type 04) goes to the panel only; the unit takes both back exactly as it sends them. It sends its settings as one message
//   (type 07) but does not take one back: the editor sends each setting by itself.
// Never sent: 11 (erase), 06 07 (stores the panel over a preset).

import { M, TYPE, box, kindOf, decodePreset, decodeGlobal, decodeMany, PRESETS, PSIZE, GSIZE, MSIZE, CV, NAME_LEN, presetName, putName, G, presetParams, globalParams, mapParams, usable,
  initPreset, initGlobal, initMap, withMap, mapPairs, mapOne, mapAll, controlOf, withControl, settingOf, settingsOf, useTuning, fitted, upgraded, versionText } from './moog-mini-format.js';
import { u16, put16 } from './moog-codebox.js';
import { CHARS, TSIZE, TUNINGS, TNAME_LEN, isTuning, decodeTuning, tuningMessage, tuningName, putTuningName, initTuning, tuningParams } from './moog-lp-format.js';
import { toCommon, fromCommon } from './moog-mini-translate.js';

const range = (n) => Array.from({ length: n }, (_, i) => i);
const loaded = (ctx, key) => (ctx?.data?.[key] && ctx.loaded?.has?.(key) ? ctx.data[key] : null);
/** The channel the unit listens on: from its settings once read, else the module's. */
export function channelOf(ctx) { const g = loaded(ctx, 'global'); return g ? u16(g, 5) & 15 : ctx?.channel ?? 0; }
const outChannel = (ctx) => { const g = loaded(ctx, 'global'); return g ? u16(g, 6) & 15 : ctx?.channel ?? 0; };
/** Controllers do not arrive with the controller filter on or an input switched off: the whole panel does. */
const deaf = (ctx) => { const g = loaded(ctx, 'global'); return !!g && (u16(g, 9) === 1 || u16(g, 19) !== 3); };
const slotName = (_bank, i) => String(i + 1);
const select = (i, ctx) => [[0xc0 | channelOf(ctx), i]];
const USB = /minitaur/i;
const isMap = (raw) => [TYPE.map, TYPE.inputs].includes(kindOf(raw));

function simulator() {
  const NAMES = ['Taurus Bass', 'Round Sub', 'Growl', 'Pedal Tone', 'Square Two', 'Slow Sweep', 'Pluck', 'Octaves'];
  const byKey = new Map(presetParams.map((p) => [p.key, p]));
  const make = (i) => {
    const d = initPreset();
    const set = (k, v) => byKey.get(k).set(d, v);
    set('p11', 3000 + ((i * 1583) % 11000)); set('p12', (i * 887) % 10000); set('p0b', i % 2); set('p0c', (i >> 1) % 2); set('p09', 16383); set('p0a', (i * 3001) % 16384); set('p0d', 8192 + (i % 3 ? 0 : 30)); set('p1b', 2000 + ((i * 1319) % 12000));
    set('p06', 3000 + ((i * 1201) % 9000)); set('p13', 8192 + ((i * 1777) % 8000)); set('p02', 6000); set('p04', 1500 + ((i * 577) % 6000)); set('p26', i % 4 ? 0 : 1); set('p28', 4000); set('p1d', 0); set('p41', 0); set('p22', 4000);
    return box.closed(putName(d, `${NAMES[i % 8]} ${1 + (i >> 3)}`), i);
  };
  return () => {
    const st = { presets: range(PRESETS).map(make), edit: null, now: 0, global: initGlobal(), map: initMap(), build: 221, tunings: range(TUNINGS).map(() => null), scale: 0 };
    const load = (n) => { st.now = n; st.edit = Uint8Array.from(st.presets[n]); };
    load(0);
    return {
      state: st,
      handle(m) {
        const s = m[0] & 0xf0;
        if (m[0] === 0xf0 && m[1] === 0x7e && m[3] === 6 && m[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 4, 0, 8, 0, 0, st.build & 127, st.build >> 7, 0xf7]];
        if (isTuning(m)) { st.tunings[m[6] & 31] = decodeTuning(m); st.scale = m[6] & 31; put16(st.global, 28, st.scale); return []; }
        if (s !== 0xf0) {
          if ((m[0] & 15) !== u16(st.global, 5)) return [];
          if (s === 0xc0 && u16(st.global, 10)) load(m[1]);
          else if (s === 0xb0 && !(u16(st.global, 9) && m[1] !== 1)) {
            const own = m[1] >= 32 && m[1] < 64 ? m[1] - 32 : m[1], p = presetParams.find((q) => q.id === st.map[own]);
            if (p?.via === 'velocity' && usable(p, own)) { st.edit = Uint8Array.from(st.edit); p.set(st.edit, m[2] && m[2] * 128 - 1); } else st.edit = withControl(st.edit, st.map, m[1], m[2]) ?? st.edit;
          }
          return [];
        }
        const k = kindOf(m);
        if (k === null) return m[1] === 0x7e ? [] : null;
        if (k === TYPE.request && m[3] === TYPE.map) return [M.map(mapPairs(st.map))];
        if (k === TYPE.request && m[3] === TYPE.inputs) return [mapAll(st.map)[1]];
        if (k === TYPE.request) return m[4] === 3 ? [M.panel(st.edit)] : m[4] === 4 && m[5] < PRESETS ? [M.preset(m[5], st.presets[m[5]])] : m[4] === 5 ? [M.global(st.global)] : [];
        if (k === TYPE.set) { const p = globalParams.find((q) => q.id === m[4] && !q.readOnly); if (p) p.set(st.global, Math.min(p.max, m[6])); }
        else if (k === TYPE.panel) st.edit = decodePreset(m);
        else if (k === TYPE.preset && m[5] < PRESETS) { st.presets[m[5]] = decodePreset(m); if (m[5] === st.now) load(st.now); }
        else if (isMap(m)) for (const [cc, id] of box.decodeMap(m)) if (cc < MSIZE) st.map[cc] = id;
        return [];
      },
    };
  };
}

const LABEL = { [TYPE.bank]: 'Presets', [TYPE.current]: 'Current preset', [TYPE.both]: 'Everything', [TYPE.panel]: 'Panel', [TYPE.global]: 'Settings', [TYPE.map]: 'Controller numbers', [TYPE.inputs]: 'CV inputs', [TYPE.set]: 'One setting' };
const labelOf = (raw) => (isTuning(raw) ? `Tuning scale ${raw[6]}` : kindOf(raw) === TYPE.preset ? `Preset ${raw[5] + 1}` : LABEL[kindOf(raw)]);
const ASK = [0xf0, 0x7e, 0x7f, 6, 1, 0xf7];
const buildIn = (raw) => raw[10] | (raw[11] << 7);
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 4 && raw[6] === 0 && raw[7] === 8;
const presetItem = (key, label, data, msgs) => ({ key, label, name: presetName(data), object: 'preset', data, msgs });
const settingsItem = (key, data) => ({ key, label: 'Settings', name: '', object: 'global', data, msgs: settingsOf(data) });

/** Saved messages as single ones the unit stores: many presets become a message for each, the settings go one by one. */
function items(msgs) {
  const maps = msgs.filter(isMap);
  return msgs.flatMap((m, i) => {
    const key = String(i);
    if (isTuning(m)) { const data = decodeTuning(m); return [{ key, label: labelOf(m), name: tuningName(data), object: 'tuning', data, msgs: [m] }]; }
    const k = kindOf(m);
    if (k === TYPE.preset || k === TYPE.panel || k === TYPE.current) { const data = decodePreset(m); return [presetItem(key, labelOf(m), data, [k === TYPE.preset ? M.preset(m[5], data) : M.panel(data)])]; }
    if (k === TYPE.global) return [settingsItem(key, decodeGlobal(m))];
    if (m === maps[0]) { const data = maps.reduce(withMap, initMap()); return [{ key, label: 'Controller numbers', name: '', object: 'map', data, msgs: mapAll(data) }]; }
    if (k !== TYPE.bank && k !== TYPE.both) return [];
    const x = decodeMany(m);
    return [...x.presets.map(([n, d]) => presetItem(`${key}.${n}`, `Preset ${n + 1}`, d, [M.preset(n, d)])), ...(x.global ? [settingsItem(`${key}.g`, x.global)] : [])];
  });
}

const layoutOf = (params) => [...new Set(params.map((p) => p.group))].map((group) => ({ group }));
const isSlot = (i) => (raw) => kindOf(raw) === TYPE.preset && raw[5] === i;
const scales = tuningParams.filter((p) => p.key !== 'root');

export default {
  coverage: 'Edits every value of a Minitaur preset, with the ones its panel does not have, the settings, controller numbers and CV inputs, sends tuning scales, reads and stores the 128 presets, for firmware 2.1 and 2.2. Checked against the unit\'s own firmware in an emulator, not on hardware.',
  sysex: { manufacturer: [0x04], model: 0x08 },
  deviceId: false,
  identity: ours,
  describeIdentity: (raw) => (ours(raw) ? `Minitaur (firmware ${versionText(buildIn(raw))})` : null),
  ports: { input: USB, output: USB },
  link: ({ input, output }) => (USB.test(output) && USB.test(input)
    ? { key: 'usb', label: 'USB', can: ['sysex', 'cc', 'pc', 'notes', 'reply'], note: 'Everything works over USB.' }
    : { key: 'din', label: 'MIDI IN', can: ['sysex', 'cc', 'pc', 'notes'], note: 'Changes, Play and Store work. The unit answers over USB only, so nothing can be read.' }),
  linkNeeds: { reply: 'the USB connection' },
  requestNeeds: ['sysex', 'reply'],
  unitSetup: [
    { name: 'USB', value: 'connected', where: 'Back of the unit', need: 'reading presets, names and settings.', more: 'The round MIDI plug is an input only: over it the editor can change and store sounds, not read them.' },
    { name: 'MIDI channel', value: '1', where: 'As delivered', need: 'knob changes and Play.', more: 'Read from the unit when it connects over USB. It can be changed on the Settings page. Presets are read and stored on any channel.' },
  ],
  minGap: 5,
  gapAfter: (m) => ({ [TYPE.preset]: 100, [TYPE.panel]: 30, [TYPE.map]: 400, [TYPE.inputs]: 60, [TYPE.set]: 30 }[kindOf(m)] ?? (isTuning(m) ? 60 : 0)),
  recognise: (raw) => { const k = kindOf(raw); return k !== null && k !== TYPE.request && k !== TYPE.set; },
  isRequest: (raw) => kindOf(raw) === TYPE.request,
  describe: (raw) => {
    const k = kindOf(raw);
    if (k === null) return null;
    if (k === TYPE.request) return `Minitaur request: ${raw[3] === TYPE.map ? 'controllers' : raw[3] === TYPE.inputs ? 'CV inputs' : { 0: 'all presets', 3: 'panel', 4: `preset ${raw[5] + 1}`, 5: 'settings' }[raw[4]] ?? 'other'}`;
    return `Minitaur ${k === TYPE.inputs ? 'CV inputs' : labelOf(raw).toLowerCase()}${[2, 4, 5].includes(k) ? ` ${presetName(decodePreset(raw))}` : ''}`;
  },
  simulate: simulator(),
  libraryItems: items,
  sendItems: true, // a dump goes back as its items: the settings one by one
  objects: [
    {
      key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: PSIZE, autoLoad: true, needs: 'reply', init: initPreset, params: presetParams, cols: 4, name: presetName,
      nameField: { length: NAME_LEN, get: presetName, set: putName, send: (d) => M.panel(d), help: 'Letters, digits, space and signs. The unit has no display: names show here only.' },
      sections: [{ key: 'sound', label: 'Oscillators' }, { key: 'mod', label: 'Modulation' }, { key: 'filter', label: 'Filter' }, { key: 'amp', label: 'Amplifier' }],
      layout: layoutOf(presetParams),
      note: 'Changes are heard at once and are not stored: use Store to keep them.',
      request: () => M.request(3), match: (raw) => kindOf(raw) === TYPE.panel, decode: decodePreset,
      sendParam: (p, _v, d, ctx) => (p.readOnly ? null : (deaf(ctx) ? null : controlOf(p, d, loaded(ctx, 'map'), channelOf(ctx), ctx)) ?? M.panel(fitted(d, ctx))),
      sendAll: { label: 'Send to the unit', title: 'Send the whole preset to the panel (heard at once, not stored)', needs: 'sysex', build: (d, ctx) => M.panel(fitted(d, ctx)) },
      toSyx: (d) => M.panel(d),
      fromSyx: (msgs) => { const m = msgs.find((r) => [TYPE.panel, TYPE.preset, TYPE.current].includes(kindOf(r))); return m ? decodePreset(m) : null; },
      receive: (raw, d, ctx) => {
        if (kindOf(raw) === TYPE.panel) return decodePreset(raw);
        return (raw[0] & 0xf0) === 0xb0 && (raw[0] & 15) === outChannel(ctx) ? withControl(d, loaded(ctx, 'map'), raw[1], raw[2], ctx) : null;
      },
      actions: [
        { label: 'Init', title: 'Start from the unit\'s own plain preset (not sent until you change something or press Send)', run: (api) => api.setData(initPreset()) },
        { label: 'From firmware 2.1', title: 'For a preset made before 2.2: its velocity amounts and filter delay in the steps of 2.2, where they do almost nothing as they are (not sent until you press Send)', run: (api) => api.setData(upgraded(api.data)) },
        { label: 'All notes off', title: 'Stop a note that hangs (controller 123)', run: (api) => api.send([[0xb0 | channelOf(api.ctx), 123, 0]]) },
      ],
      slots: {
        label: 'Presets', banks: [[0, 'Presets (1-128)']], count: () => PRESETS, slotLabel: slotName, name: presetName, autoNames: [0], note: () => 'On the unit: hold Glide and press a VCO wave switch for the next or previous preset. Preset 1 plays the knobs as they stand while its setting is on (Settings page).',
        needs: 'reply', recallNeeds: 'pc', storeNeeds: 'sysex',
        recall: (_bank, i, ctx) => select(i, ctx),
        fetch: async (api, _bank, i) => { api.send(select(i, api.ctx)); return api.request(M.request(4, i), isSlot(i), decodePreset); },
        fetchName: (api, _bank, i) => api.request(M.request(4, i), isSlot(i), (raw) => presetName(decodePreset(raw))),
        store: (_bank, i, ctx, d) => M.preset(i, fitted(d, ctx)),
      },
      generator: true, toCommon, fromCommon,
    },
    {
      key: 'tuning', page: 'Tuning scales', icon: '♪', label: 'Tuning scale', size: TSIZE, autoLoad: false, init: initTuning, params: scales, cols: 4, name: tuningName, mainlib: false,
      nameField: { length: TNAME_LEN, chars: CHARS, get: tuningName, set: putTuningName, help: 'Letters, digits, space and !#$%&()*?@-' },
      layout: layoutOf(scales), note: 'The unit cannot be asked for its scales, and starts in equal temperament. Store sends this one and uses it at once; Play uses a stored one.',
      sendParam: () => null, toSyx: (d) => tuningMessage(1, d),
      fromSyx: (msgs) => { const m = msgs.find(isTuning); return m ? decodeTuning(m) : null; },
      actions: [
        { label: 'Init', title: 'Equal temperament', run: (api) => api.setData(initTuning()) },
        { label: 'Equal temperament on the unit', title: 'Back to the normal tuning (scale 0)', run: (api) => api.send(useTuning(0, channelOf(api.ctx))) },
      ],
      slots: {
        label: 'Tuning scales', banks: [[0, 'Scales (1-31)']], count: () => TUNINGS - 1, slotLabel: (_b, i) => String(i + 1), name: tuningName, note: () => 'Scale 0 is equal temperament.',
        recall: (_bank, i, ctx) => useTuning(i + 1, channelOf(ctx)), recallNeeds: 'cc', storeNeeds: 'sysex',
        store: (_bank, i, _ctx, d) => tuningMessage(i + 1, d),
      },
    },
    {
      key: 'map', page: 'Controller numbers', icon: '⇄', label: 'Controller numbers', size: MSIZE, autoLoad: true, needs: 'reply', init: initMap, params: mapParams, cols: 4, mainlib: false,
      layout: layoutOf(mapParams), note: 'What each controller and CV input moves; changes are stored at once. Knobs work below 32, switches and lists above 64. The delay and hold times come on 103-106, where the unit takes less than 1 ms of them: give them a number below 32 to move them from a sequencer.',
      fetch: async (api) => { const a = await api.request(M.mapRequest(), (raw) => kindOf(raw) === TYPE.map, (raw) => raw); const b = await api.request(M.inputsRequest(), (raw) => kindOf(raw) === TYPE.inputs, (raw) => raw); return withMap(withMap(new Uint8Array(MSIZE), a), b); },
      sendParam: (p, _v, d) => (p.readOnly ? null : mapOne(d, p.offset)),
      sendAll: { label: 'Send to the unit', title: 'Store all controller numbers and CV inputs', needs: 'sysex', build: mapAll }, toSyx: mapAll,
      fromSyx: (msgs) => { const m = msgs.filter(isMap); return m.length ? m.reduce(withMap, initMap()) : null; },
      receive: (raw, d) => (isMap(raw) ? withMap(d, raw) : null),
      actions: [{ label: 'Moog\'s numbers', title: 'Back to the numbers the unit came with (press Send to store them)', run: (api) => api.setData(initMap(api.ctx)) }],
    },
    {
      key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: GSIZE, autoLoad: true, needs: 'reply', init: initGlobal, params: globalParams, cols: 3, mainlib: false,
      layout: layoutOf(globalParams), note: 'Changes work at once and are stored.',
      fetch: async (api) => {
        const raw = await api.request(M.request(5), (r) => kindOf(r) === TYPE.global, (r) => r);
        let build = 0;
        try { build = await api.request(ASK, ours, buildIn); } catch { /* shown as not read */ }
        return decodeGlobal(raw, build);
      },
      sendParam: (p, _v, d) => settingOf(p, d),
      sendAll: { label: 'Send to the unit', title: 'Store all settings', needs: 'sysex', build: (d) => settingsOf(d) }, toSyx: (d) => M.global(d),
      fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === TYPE.global); return m ? decodeGlobal(m) : null; },
      receive: (raw, d) => (kindOf(raw) === TYPE.global ? decodeGlobal(raw, u16(d, (GSIZE >> 1) - 1)) : null),
    },
  ],
  requests: [
    { label: 'Panel', bytes: () => M.request(3), needs: 'reply' }, { label: 'Settings', bytes: () => M.request(5), needs: 'reply' },
    { label: 'Controller numbers', bytes: () => M.mapRequest(), needs: 'reply' }, { label: 'CV inputs', bytes: () => M.inputsRequest(), needs: 'reply' },
  ],
  fullDump: [
    ...range(PRESETS).map((i) => ({ label: `Preset ${i + 1}`, entry: 'Presets', group: 'Presets', bytes: () => M.request(4, i), expect: 1, timeout: 2000, seconds: 0.2, accept: isSlot(i) })),
    { request: 'Settings', expect: 1, accept: (raw) => kindOf(raw) === TYPE.global }, { request: 'Controller numbers', expect: 1, accept: (raw) => kindOf(raw) === TYPE.map },
    { request: 'CV inputs', expect: 1, accept: (raw) => kindOf(raw) === TYPE.inputs },
  ],
};
export { G, CV };
