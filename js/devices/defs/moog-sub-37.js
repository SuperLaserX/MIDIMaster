// Moog Sub 37 and Subsequent 37: Moog gives both the same firmware file, so this one editor serves both. Words, parameters and
// settings: moog-s37-format.js; where every value comes from and what was checked: docs/devices/moog-sub-37.md.
//
// SysEx F0 04 0C <type> ..., no device ID and no channel. A preset message (type 05) is stored at once, the panel message
//   (type 04) goes to the panel only. The unit sends its settings as one message (type 07) but does not take one back: the
//   editor sends each setting by itself. Single values travel as NRPN 400 + parameter, all 14 bits.
// Never sent: 11 (erase), 02 (stores over the current preset), 06 06, 09 (factory presets).

import { M, TYPE, kindOf, numberOf, decodePreset, decodeGlobal, decodeMany, PRESETS, PSIZE, GSIZE, MSIZE, NAME_LEN, presetName, putName, G, presetParams, globalParams, mapParams, stepGrid,
  initPreset, initGlobal, initMap, decodeMap, mapPairs, mapOne, mapAll, editOf, withControl, settingOf, settingsOf, useTuning, closed } from './moog-s37-format.js';
import { u16, put16 } from './moog-codebox.js';
import { CHARS, TSIZE, TUNINGS, TNAME_LEN, isTuning, decodeTuning, tuningMessage, tuningName, putTuningName, initTuning, tuningParams } from './moog-lp-format.js';
import { toCommon, fromCommon } from './moog-s37-translate.js';

const range = (n) => Array.from({ length: n }, (_, i) => i);
const loaded = (ctx, key) => (ctx?.data?.[key] && ctx.loaded?.has?.(key) ? ctx.data[key] : null);
const ALL = 16;
/** The channel the unit listens on: from its settings once read, else the module's. */
export function channelOf(ctx) { const g = loaded(ctx, 'global'), c = g ? u16(g, 0x1e) : ALL; return c < ALL ? c : ctx?.channel ?? 0; }
const outChannel = (ctx) => { const g = loaded(ctx, 'global'); return g ? u16(g, 0x1f) & 15 : ctx?.channel ?? 0; };
/** Controllers do not arrive with an input switched off: the whole panel does. */
const deaf = (ctx) => { const g = loaded(ctx, 'global'); return !!g && u16(g, 0x1a) !== 3; };
/** The panel takes a whole preset but for RLEAS ON, which every preset loaded switches on: that goes after it. */
const release = presetParams.find((p) => p.key === 'p99');
const panelOf = (d, ctx) => (release.get(d) || deaf(ctx) ? M.panel(d) : [M.panel(d), ...editOf(release, d, channelOf(ctx))]);
const BANK = 16;
const numberIn = (bank, i) => bank * BANK + i, nameSlot = (n) => `${1 + Math.floor(n / BANK)}.${1 + (n % BANK)}`;
const select = (n, ctx) => { const c = channelOf(ctx); return [[0xb0 | c, 0, 0], [0xb0 | c, 32, n >> 7], [0xc0 | c, n & 127]]; };
const USB = /sub(sequent)?\s*37/i;
/** The controllers heard so far: a parameter's number and value come in up to four messages. */
const heard = new WeakMap(), none = {};
const stateOf = (ctx) => { const k = ctx?.data ?? none; if (!heard.has(k)) heard.set(k, {}); return heard.get(k); };

function simulator() {
  const NAMES = ['Solid Bass', 'Duo Lead', 'Slow Sweep', 'Sub Growl', 'Square Two', 'Pulse Line', 'Long Glide', 'Noise Hit'];
  const byKey = new Map(presetParams.map((p) => [p.key, p]));
  const make = (n) => {
    const d = initPreset();
    const set = (k, v) => byKey.get(k).set(d, v);
    set('p63', 3000 + ((n * 1583) % 11000)); set('p64', (n * 887) % 10000); set('p50', (n * 2741) % 16384); set('p54', (n * 1933) % 16384); set('p5e', n % 3 ? 1 : 0); set('p5d', 9000); set('p57', 8192 + (n % 4 ? 30 : 0));
    set('p5b', n % 2); set('p5c', 6000); set('p67', 8192 + ((n * 1777) % 8000)); set('p69', 0); set('p6a', 3000 + ((n * 1201) % 9000)); set('p6b', (n * 701) % 12000); set('p7f', (n % 5) * 900); set('p80', 8000); set('p82', 1500 + ((n * 577) % 6000));
    set('p16', n % 4 ? 0 : 1); set('p11', 4000); set('cat', [5, 6, 15, 5, 6, 6, 6, 9][n % 8]); set('p30', 6000 + ((n * 313) % 6000)); set('p47', 8192 + ((n * 271) % 3000)); set('p56', n % 8 === 1 ? 1 : 0);
    for (let i = 0; i < 16; i++) { set(`s${i}n`, [36, 36, 48, 36, 39, 36, 43, 46][(i * 3 + n) % 8]); set(`s${i}v`, 30 + ((i * 13 + n) % 34)); set(`s${i}r`, (i + n) % 5 === 4 ? 1 : 0); }
    set('send', 15);
    return closed(putName(d, `${NAMES[n % 8]} ${1 + (n >> 3)}`));
  };
  return () => {
    const st = { presets: range(PRESETS).map(make), edit: null, now: 0, global: initGlobal(), map: initMap(), tunings: range(TUNINGS).map(() => null), nrpn: {}, bank: [0, 0] };
    const load = (n) => { st.now = n; st.edit = Uint8Array.from(st.presets[n]); };
    put16(st.global, 0x19, 1); load(0);
    return {
      state: st,
      handle(m) {
        const s = m[0] & 0xf0;
        if (m[0] === 0xf0 && m[1] === 0x7e && m[3] === 6 && m[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 4, 0, 0x0c, 0, 0, 0, 1, 2, 0, 0xf7]];
        if (isTuning(m)) { st.tunings[m[6] & 31] = decodeTuning(m); put16(st.global, 3, m[6] & 31); return []; }
        if (s !== 0xf0) {
          const ch = u16(st.global, 0x1e);
          if (ch < ALL && (m[0] & 15) !== ch) return [];
          if (s === 0xc0 && u16(st.global, 0x19)) load((st.bank.some(Boolean) ? 128 : 0) + m[1]);
          else if (s === 0xb0 && (m[1] === 0 || m[1] === 32)) st.bank[m[1] ? 1 : 0] = m[2];
          else if (s === 0xb0) st.edit = withControl(st.edit, st.nrpn, st.map, m[1], m[2]) ?? st.edit;
          return [];
        }
        const k = kindOf(m);
        if (k === null) return m[1] === 0x7e ? [] : null;
        if (k === TYPE.request && m[3] === TYPE.map) return [M.map(mapPairs(st.map))];
        if (k === TYPE.request) return m[4] === 0 ? [M.panel(st.edit)] : m[4] === 1 && numberOf(m) < PRESETS ? [M.preset(numberOf(m), st.presets[numberOf(m)])] : m[4] === 4 ? [M.global(st.global)] : [];
        if (k === TYPE.set) { const p = globalParams.find((q) => q.id === m[4] && !q.readOnly), v = (m[5] << 7) | m[6]; if (p && v <= p.max) p.set(st.global, v); }
        else if (k === TYPE.panel) st.edit = decodePreset(m);
        else if (k === TYPE.preset && numberOf(m) < PRESETS) st.presets[numberOf(m)] = decodePreset(m);
        else if (k === TYPE.map) decodeMap(m).forEach((id, cc) => { if (pairsIn(m).has(cc)) { if (id) st.map = st.map.map((x) => (x === id ? 0 : x)); st.map[cc] = id; } });
        return [];
      },
    };
  };
}
const pairsIn = (m) => new Set(range(m[5]).map((i) => m[16 + 3 * i]));

const LABEL = { [TYPE.bank]: 'Presets', [TYPE.both]: 'Everything', [TYPE.panel]: 'Panel', [TYPE.global]: 'Settings', [TYPE.map]: 'Controller numbers', [TYPE.set]: 'One setting' };
const labelOf = (raw) => (isTuning(raw) ? `Tuning scale ${raw[6]}` : kindOf(raw) === TYPE.preset ? `Preset ${nameSlot(numberOf(raw))}` : LABEL[kindOf(raw)]);
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 4 && raw[6] === 0 && raw[7] === 0x0c;
const presetItem = (key, label, data, msgs) => ({ key, label, name: presetName(data), object: 'preset', data, msgs });
const settingsItem = (key, data) => ({ key, label: 'Settings', name: '', object: 'global', data, msgs: settingsOf(data) });

/** Saved messages as single ones the unit stores: many presets become a message for each, the settings go one by one. */
function items(msgs) {
  return msgs.flatMap((m, i) => {
    const key = String(i), k = kindOf(m);
    if (isTuning(m)) { const data = decodeTuning(m); return [{ key, label: labelOf(m), name: tuningName(data), object: 'tuning', data, msgs: [m] }]; }
    if (k === TYPE.preset || k === TYPE.panel) { const data = decodePreset(m); return [presetItem(key, labelOf(m), data, [k === TYPE.preset ? M.preset(numberOf(m), data) : M.panel(data)])]; }
    if (k === TYPE.global) return [settingsItem(key, decodeGlobal(m))];
    if (k === TYPE.map) { const data = decodeMap(m); return [{ key, label: 'Controller numbers', name: '', object: 'map', data, msgs: [mapAll(data)] }]; }
    if (k !== TYPE.bank && k !== TYPE.both) return [];
    return decodeMany(m).slice(0, PRESETS).map((d, n) => presetItem(`${key}.${n}`, `Preset ${nameSlot(n)}`, d, [M.preset(n, d)]));
  });
}

const layoutOf = (params) => [...new Set(params.map((p) => p.group))].map((group) => ({ group }));
const isSlot = (n) => (raw) => kindOf(raw) === TYPE.preset && numberOf(raw) === n;
const scales = tuningParams.filter((p) => p.key !== 'root');
const readPreset = (api, n) => api.request(M.request(1, n), isSlot(n), decodePreset);

export default {
  coverage: 'Edits every value of a Sub 37 or Subsequent 37 preset with its 64 sequencer steps, the settings and controller numbers, sends tuning scales, reads and stores the 256 presets, for firmware 1.2. Checked against the unit\'s own firmware in an emulator, not on hardware.',
  sysex: { manufacturer: [0x04], model: 0x0c },
  deviceId: false,
  identity: ours,
  describeIdentity: (raw) => (ours(raw) ? (raw[11] ? `Sub 37 / Subsequent 37, firmware ${raw[11]}.${raw[12]}.${raw[13]}` : 'Sub 37, firmware older than 1.2: update it') : null),
  ports: { input: USB, output: USB },
  link: ({ input, output }) => ({ key: USB.test(output ?? '') && USB.test(input ?? '') ? 'usb' : 'din', label: USB.test(output ?? '') && USB.test(input ?? '') ? 'USB' : 'MIDI IN and OUT', can: ['sysex', 'cc', 'pc', 'notes', 'reply'], note: 'Everything works over USB and over MIDI cables both ways.' }),
  requestNeeds: ['sysex', 'reply'],
  unitSetup: [
    { name: 'Firmware', value: '1.2', where: 'This page names it when the unit answers', need: 'everything here: older ones store presets in another form.', more: 'The Sub 37 and the Subsequent 37 use the same update from Moog.' },
    { name: 'IN PORTS and OUT PORTS', value: 'BOTH', where: 'MIDI MENU, page 2', need: 'single changes and Play.', more: 'With IN PORTS on one port only, the editor sends whole presets for each change.' },
    { name: 'RCV PGM CHG', value: 'ON', where: 'MIDI MENU, page 1', need: 'Play.', more: 'It can also be switched on the Settings page. Presets are read and stored without it.' },
    { name: 'KNB NRPN/CC', value: 'NRPN', where: 'MIDI OUTPUT menu', need: 'following the unit\'s knobs exactly.', more: 'With CC the editor follows the knobs that have a controller number.' },
  ],
  minGap: 2,
  gapAfter: (m) => ({ [TYPE.preset]: 150, [TYPE.panel]: 60, [TYPE.map]: 400, [TYPE.set]: 30 }[kindOf(m)] ?? (isTuning(m) ? 60 : 0)),
  recognise: (raw) => { const k = kindOf(raw); return k !== null && k !== TYPE.request && k !== TYPE.set; },
  isRequest: (raw) => kindOf(raw) === TYPE.request,
  describe: (raw) => {
    const k = kindOf(raw);
    if (k === null) return null;
    if (k === TYPE.request) return `Sub 37 request: ${raw[3] === TYPE.map ? 'controllers' : { 0: 'panel', 1: `preset ${nameSlot(numberOf(raw))}`, 3: 'all presets', 4: 'settings', 5: 'everything' }[raw[4]] ?? 'other'}`;
    return `Sub 37 ${labelOf(raw).toLowerCase()}${[TYPE.panel, TYPE.preset].includes(k) ? ` ${presetName(decodePreset(raw))}` : ''}`;
  },
  simulate: simulator(),
  libraryItems: items,
  sendItems: true, // a dump goes back as its items: the settings one by one
  objects: [
    {
      key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: PSIZE, autoLoad: true, needs: 'reply', init: initPreset, params: presetParams, cols: 4, name: presetName,
      nameField: { length: NAME_LEN, get: presetName, set: putName, send: (d, ctx) => panelOf(d, ctx), help: 'Letters, digits, space and signs.' },
      sections: [{ key: 'sound', label: 'Oscillators' }, { key: 'mod', label: 'Modulation' }, { key: 'filter', label: 'Filter' }, { key: 'amp', label: 'Amplifier' }, { key: 'seq', label: 'Arp and sequencer' }, { key: 'steps', label: 'Steps' }],
      layout: layoutOf(presetParams), groupInfo: { [G.steps]: stepGrid },
      note: 'Changes are heard at once and are not stored: use Store to keep them.',
      request: () => M.request(0), match: (raw) => kindOf(raw) === TYPE.panel, decode: decodePreset,
      sendParam: (p, _v, d, ctx) => (p.readOnly ? null : (deaf(ctx) ? null : editOf(p, d, channelOf(ctx))) ?? panelOf(d, ctx)),
      sendAll: { label: 'Send to the unit', title: 'Send the whole preset to the panel (heard at once, not stored)', needs: 'sysex', build: (d, ctx) => panelOf(d, ctx) },
      toSyx: (d) => M.panel(d),
      fromSyx: (msgs) => { const m = msgs.find((r) => [TYPE.panel, TYPE.preset].includes(kindOf(r))); return m ? decodePreset(m) : null; },
      receive: (raw, d, ctx) => {
        if (kindOf(raw) === TYPE.panel) return decodePreset(raw);
        return (raw[0] & 0xf0) === 0xb0 && (raw[0] & 15) === outChannel(ctx) ? withControl(d, stateOf(ctx), loaded(ctx, 'map') ?? initMap(), raw[1], raw[2]) : null;
      },
      actions: [
        { label: 'Init', title: 'Start from the unit\'s own plain preset (not sent until you change something or press Send)', run: (api) => api.setData(initPreset()) },
        { label: 'All notes off', title: 'Stop a note that hangs (controller 123)', run: (api) => api.send([[0xb0 | channelOf(api.ctx), 123, 0]]) },
      ],
      slots: {
        label: 'Presets', banks: range(PRESETS / BANK).map((b) => [b, `Bank ${b + 1}`]), count: () => BANK, slotLabel: (bank, i) => nameSlot(numberIn(bank, i)), name: presetName, autoNames: [0], note: () => 'Play needs RCV PGM CHG on (Settings page).',
        needs: 'reply', recallNeeds: 'pc', storeNeeds: 'sysex',
        recall: (bank, i, ctx) => select(numberIn(bank, i), ctx),
        fetch: async (api, bank, i) => { api.send(select(numberIn(bank, i), api.ctx)); return readPreset(api, numberIn(bank, i)); },
        fetchName: (api, bank, i) => readPreset(api, numberIn(bank, i)).then(presetName),
        store: (bank, i, _ctx, d) => M.preset(numberIn(bank, i), d),
      },
      generator: true, toCommon, fromCommon,
    },
    {
      key: 'tuning', page: 'Tuning scales', icon: '♪', label: 'Tuning scale', size: TSIZE, autoLoad: false, init: initTuning, params: scales, cols: 4, name: tuningName, mainlib: false,
      nameField: { length: TNAME_LEN, chars: CHARS, get: tuningName, set: putTuningName, help: 'Letters, digits, space and !#$%&()*?@-' },
      layout: layoutOf(scales), note: 'The unit cannot be asked for its scales. Store sends this one and uses it at once; Play uses a stored one.',
      sendParam: () => null, toSyx: (d) => tuningMessage(1, d),
      fromSyx: (msgs) => { const m = msgs.find(isTuning); return m ? decodeTuning(m) : null; },
      actions: [
        { label: 'Init', title: 'Equal temperament', run: (api) => api.setData(initTuning()) },
        { label: 'Equal temperament on the unit', title: 'Back to the normal tuning (scale 0)', run: (api) => api.send(useTuning(0)) },
      ],
      slots: {
        label: 'Tuning scales', banks: [[0, 'Scales (1-31)']], count: () => TUNINGS - 1, slotLabel: (_b, i) => String(i + 1), name: tuningName, note: () => 'Scale 0 is equal temperament.',
        recall: (_bank, i) => useTuning(i + 1), recallNeeds: 'sysex', storeNeeds: 'sysex',
        store: (_bank, i, _ctx, d) => tuningMessage(i + 1, d),
      },
    },
    {
      key: 'map', page: 'Controller numbers', icon: '⇄', label: 'Controller numbers', size: MSIZE, autoLoad: true, needs: 'reply', init: initMap, params: mapParams, cols: 4, mainlib: false,
      layout: layoutOf(mapParams), note: 'What each controller moves; changes are stored at once. Below 32 a knob takes fine steps with the controller 32 higher. The editor itself does not use these numbers.',
      request: () => M.mapRequest(), match: (raw) => kindOf(raw) === TYPE.map, decode: decodeMap,
      sendParam: (p, _v, d) => (p.readOnly ? null : mapOne(d, p.offset)),
      sendAll: { label: 'Send to the unit', title: 'Store all controller numbers', needs: 'sysex', build: mapAll }, toSyx: mapAll,
      fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === TYPE.map); return m ? decodeMap(m) : null; },
      actions: [{ label: 'Moog\'s numbers', title: 'Back to the numbers the unit came with (press Send to store them)', run: (api) => api.setData(initMap()) }],
    },
    {
      key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: GSIZE, autoLoad: true, needs: 'reply', init: initGlobal, params: globalParams, cols: 3, mainlib: false,
      layout: layoutOf(globalParams), note: 'Changes work at once and are stored.',
      request: () => M.request(4), match: (raw) => kindOf(raw) === TYPE.global, decode: decodeGlobal,
      sendParam: (p, _v, d) => settingOf(p, d),
      sendAll: { label: 'Send to the unit', title: 'Store all settings', needs: 'sysex', build: (d) => settingsOf(d) }, toSyx: (d) => M.global(d),
      fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === TYPE.global); return m ? decodeGlobal(m) : null; },
      receive: (raw) => (kindOf(raw) === TYPE.global ? decodeGlobal(raw) : null),
    },
  ],
  requests: [{ label: 'Panel', bytes: () => M.request(0), needs: 'reply' }, { label: 'Settings', bytes: () => M.request(4), needs: 'reply' }, { label: 'Controller numbers', bytes: () => M.mapRequest(), needs: 'reply' }],
  fullDump: [
    ...range(PRESETS).map((n) => ({ label: `Preset ${nameSlot(n)}`, entry: `Bank ${1 + Math.floor(n / BANK)}`, group: 'Presets', bytes: () => M.request(1, n), expect: 1, timeout: 2000, seconds: 0.3, accept: isSlot(n) })),
    { request: 'Settings', expect: 1, accept: (raw) => kindOf(raw) === TYPE.global }, { request: 'Controller numbers', expect: 1, accept: (raw) => kindOf(raw) === TYPE.map },
  ],
};
export { G };
