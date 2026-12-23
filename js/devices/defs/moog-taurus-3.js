// Moog Taurus 3 bass pedals. Words and messages: moog-t3-format.js; where each comes from and what was checked:
// docs/devices/moog-taurus-3.md.
//
// The unit has no edit buffer for SysEx: every preset message is stored. Edits go out as controllers (heard at once, not
// stored); the few values without one wait for Store. It answers two requests, all presets and the bulk dump, so one preset
// is picked out of the whole. Settings come and go with the bulk dump only: writing them reads the presets first and sends
// them back unchanged.

import { WORDS, PSIZE, GSIZE, PRESETS, TYPE, M, G, CHARS, NAME_LEN, slotName, kindOf, decodePreset, decodeMany, closed, presetName, putName, presetParams, globalParams, initPreset, initGlobal, isSettings, controlOf, withControl, asControls, u16, put16 } from './moog-t3-format.js';
import { toCommon, fromCommon } from './moog-t3-translate.js';

const range = (n) => Array.from({ length: n }, (_, i) => i);
const globalOf = (ctx) => (ctx?.data?.global && ctx.loaded?.has?.('global') ? ctx.data.global : null);
/** The channel the unit listens on: from its settings once read, else the module's. */
export function channelOf(ctx) {
  const g = globalOf(ctx), c = g ? u16(g, 5) : 0;
  return c >= 1 && c <= 16 ? c - 1 : ctx?.channel ?? 0;
}
const heardOn = (ctx) => { const g = globalOf(ctx), c = g ? u16(g, 6) : 0; return c >= 1 && c <= 16 ? c - 1 : ctx?.channel ?? 0; };
/** Remember which preset the unit is on. */
const onPreset = (ctx, n) => { const g = globalOf(ctx); if (g && n < PRESETS) put16(g, 4, n); };
const select = (i, ctx) => { onPreset(ctx, i); return [[0xc0 | channelOf(ctx), i]]; };
/** A program change from the unit's own knob. */
function followed(raw, ctx) {
  if ((raw[0] & 0xf0) !== 0xc0) return false;
  if ((raw[0] & 15) === heardOn(ctx)) onPreset(ctx, raw[1]);
  return true;
}

/** The whole memory. The two pages of a connect share one read; anything stored makes the next one read again. */
const reads = new WeakMap();
const forget = (ctx) => { if (ctx?.data) reads.delete(ctx.data); };
function readAll(api, fresh = false) {
  const at = api.ctx.data, was = reads.get(at);
  if (!fresh && was && Date.now() - was.time < 4000) return was.dump;
  const dump = api.g.client.request(Uint8Array.from(M.request('bulk')), { match: (_m, raw) => kindOf(raw) === TYPE.bulk, timeout: 20000 }).then((r) => decodeMany(r.raw ?? r));
  const entry = { time: Date.now(), dump };
  reads.set(at, entry);
  dump.then(() => { entry.time = Date.now(); }, () => { if (reads.get(at) === entry) reads.delete(at); });
  return dump;
}
const current = (x) => x.presets[Math.min(PRESETS - 1, u16(x.global, 4))];
/** The settings the page holds, written with the presets the unit holds at this moment. */
async function writeSettings(api) {
  if (!globalOf(api.ctx)) throw new Error('Read the settings first: Get from device');
  const { presets, global } = await readAll(api, true);
  if (!isSettings(global)) throw new Error('The unit\'s settings are not in the expected form: nothing was sent');
  const g = Uint8Array.from(api.data);
  for (const i of [0, 0x0e, 0x0f, 0x10, 0x18]) put16(g, i, u16(global, i)); // the unit's own marks
  api.send(M.bulk(g, presets));
  forget(api.ctx);
  api.toast('Settings sent');
}

function simulator() {
  const NAMES = ['Taurus III', 'Pedal One', 'Tuba Floor', 'Growler', 'Slow Foot', 'Octave Drop', 'Rezz Step', 'Arp Heel'];
  const make = (i) => {
    const d = initPreset(), knob = (w, v) => put16(d, w, v << 4);
    knob(0x26, 500 + ((i * 397) % 3300)); knob(0x27, (i * 211) % 3000); knob(0x1c, (i * 733) % 4000); knob(0x18, 400 + ((i * 331) % 3400)); knob(0x21, 1700 + ((i * 97) % 700)); knob(0x2a, 1000 + ((i * 619) % 2900)); knob(0x23, 1000 + ((i * 271) % 2000));
    put16(d, 0x1f, i % 3); put16(d, 0x2c, [6, 5, 3, 2][i % 4]);
    return closed(putName(d, `${NAMES[i % 8]}${i > 7 ? ` ${1 + (i >> 3)}` : ''}`), i);
  };
  return () => {
    const st = { presets: range(PRESETS).map(make), edit: make(0), global: initGlobal() };
    const load = (n) => { put16(st.global, 4, n); st.edit = Uint8Array.from(st.presets[n]); };
    return {
      state: st,
      handle(m) {
        const s = m[0] & 0xf0;
        if (m[0] === 0xf0 && m[1] === 0x7e && m[3] === 6 && m[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 4, 0, 7, 0, 1, 0, 0, 0x3f, 4, 0xf7]];
        if (s !== 0xf0) {
          if ((m[0] & 15) + 1 !== u16(st.global, 5)) return [];
          if (s === 0xc0 && m[1] < PRESETS && u16(st.global, 0x11) & 1) load(m[1]);
          else if (s === 0xb0) st.edit = withControl(st.edit, m[1], m[2]) ?? st.edit;
          return [];
        }
        const k = kindOf(m);
        if (k === null) return m[1] === 0x7e ? [] : null;
        if (k === TYPE.request) return m[4] === 0 ? [M.all(st.presets)] : m[4] === 2 ? [M.bulk(st.global, st.presets)] : [];
        if (k === TYPE.preset) { const d = decodePreset(m), n = u16(d, 0); if (n < PRESETS) { st.presets[n] = d; load(n); } } else if (k === TYPE.panel || k === TYPE.current) { const n = u16(st.global, 4); st.presets[n] = closed(decodePreset(m), n); load(n); } else if (k === TYPE.all || k === TYPE.bulk) {
          const x = decodeMany(m);
          st.presets = x.presets;
          if (x.global) st.global = x.global;
          load(u16(st.global, 4));
        }
        return [];
      },
    };
  };
}

const LABEL = { [TYPE.all]: 'All presets', [TYPE.bulk]: 'Bulk dump', [TYPE.factory]: 'Factory presets' };
const single = (k) => k === TYPE.preset || k === TYPE.panel || k === TYPE.current;
/** Saved messages as presets the unit stores one by one; older formats and wrong checksums put right. */
function items(msgs) {
  return msgs.flatMap((m, i) => {
    const k = kindOf(m);
    if (single(k)) { const data = decodePreset(m), n = u16(data, 0); return [{ key: String(i), label: k === TYPE.preset && n < PRESETS ? `Preset ${slotName(n)}` : 'Preset', name: presetName(data), object: 'preset', data, msgs: k === TYPE.preset ? [M.preset(n, data)] : [] }]; }
    if (!LABEL[k]) return [];
    const x = decodeMany(m);
    return [
      ...x.presets.map((data, n) => ({ key: `${i}.${n}`, label: `Preset ${slotName(n)}`, name: presetName(data), object: 'preset', data, msgs: [M.preset(n, data)] })),
      ...(x.global ? [{ key: `${i}.g`, label: 'Settings', name: '', object: 'global', data: x.global, msgs: [] }] : []),
    ];
  });
}
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 4 && raw[6] === 0 && raw[7] === 7;
const layoutOf = (params) => [...new Set(params.map((p) => p.group))].map((group) => ({ group }));
const press = (cc, v) => (api) => api.send([[0xb0 | channelOf(api.ctx), cc, v]]);
const fits = (d) => (u16(d, 0) < PRESETS ? u16(d, 0) : 0);

export default {
  coverage: 'Edits every value of a Taurus 3 preset and its settings, reads and stores the 52 presets, for firmware 2.0.2. Checked against the unit\'s own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x04], model: 0x07 },
  deviceId: false,
  identity: ours,
  describeIdentity: (raw) => (ours(raw) ? `Taurus 3 (build ${raw[12] | (raw[13] << 7)})` : null),
  unitSetup: [
    { name: 'MIDI CH IN', value: '1-16', where: 'MASTER > MIDI CH IN/OUT', need: 'knob changes and Play.', more: 'Read from the unit when it connects. Dumps work on any channel.' },
    { name: 'PROGRAM CHANGE', value: 'SND: ON RCV: ON', where: 'MASTER > PROGRAM CHANGE', need: 'Play, and to follow the preset chosen on the unit.' },
    { name: 'MIDI IN and MIDI OUT', value: 'DIN/USB', where: 'MASTER > MIDI SETUP', need: 'every connection.', more: 'Each must name the port in use.' },
  ],
  speedTest: { only: true }, // what is read back is the stored preset, not the live edit
  minGap: 5,
  gapAfter: (m) => ({ [TYPE.preset]: 250, [TYPE.all]: 2500, [TYPE.bulk]: 2500 }[kindOf(m)] ?? 0),
  recognise: (raw) => { const k = kindOf(raw); return k !== null && k !== TYPE.request; },
  isRequest: (raw) => kindOf(raw) === TYPE.request,
  describe: (raw) => {
    const k = kindOf(raw);
    if (k === null) return null;
    if (k === TYPE.request) return `Taurus 3 request: ${['all presets', 'one preset', 'bulk dump', 'panel', 'one preset'][raw[4]]}`;
    if (LABEL[k]) return `Taurus 3 ${LABEL[k].toLowerCase()}`;
    const d = decodePreset(raw);
    return `Taurus 3 ${k === TYPE.preset ? `preset ${slotName(fits(d))}` : 'current preset'} ${presetName(d)}`;
  },
  neverSend: (raw) => (raw[0] === 0xf0 && raw[1] === 4 && raw[2] === 7 && [0, 7, 9].includes(raw[3]) ? 'This message writes over the unit\'s firmware, settings or factory presets' : null),
  // sums and old formats put right; the factory bank as an ordinary one; a "current preset" is played, not stored
  rewriteOnSend: (raw, ctx) => {
    const k = kindOf(raw);
    if (k === TYPE.all || k === TYPE.factory) return [M.all(decodeMany(raw).presets)];
    if (k === TYPE.bulk) { const x = decodeMany(raw); return [isSettings(x.global) ? M.bulk(x.global, x.presets) : M.all(x.presets)]; }
    if (k === TYPE.preset) { const d = decodePreset(raw); return [M.preset(fits(d), d)]; }
    if (single(k)) return asControls(decodePreset(raw), channelOf(ctx));
    return null;
  },
  simulate: simulator(),
  libraryItems: items,
  objects: [
    {
      key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: PSIZE, autoLoad: true, init: initPreset, params: presetParams, cols: 3, name: presetName,
      nameField: { length: NAME_LEN, chars: CHARS, get: presetName, set: putName, help: 'Letters, digits, space and !#$%&()*?@. Kept with Store' },
      sections: [{ key: 'sound', label: 'Oscillators and filter' }, { key: 'mod', label: 'LFO and pedals' }, { key: 'arp', label: 'Arpeggiator and panel' }],
      layout: layoutOf(presetParams),
      groupInfo: { [G.panel]: { note: 'The value on the display when the preset is chosen, moved by the CONTROL footwheel.' } },
      note: 'Changes are heard at once and are not stored: use Store to keep them. The name, square and triangle LFO, LFO clock division, MIDI out transpose and active parameter have no controller: they work after Store.',
      fetch: async (api) => current(await readAll(api)),
      match: (raw) => kindOf(raw) === TYPE.bulk, decode: (raw) => current(decodeMany(raw)),
      sendParam: (p, _v, d, ctx) => (p.readOnly || p.stored ? null : controlOf(p, d, channelOf(ctx))),
      sendAll: { label: 'Send to the unit', title: 'Send every value that has a controller (heard at once, not stored). The rest needs Store', build: (d, ctx) => asControls(d, channelOf(ctx)) },
      toSyx: (d) => M.preset(fits(d), d),
      fromSyx: (msgs) => { for (const m of msgs) { const k = kindOf(m); if (single(k)) return decodePreset(m); if (k === TYPE.bulk) return current(decodeMany(m)); if (LABEL[k]) return decodeMany(m).presets[0]; } return null; },
      receive: (raw, d, ctx) => {
        const k = raw[0] === 0xf0 ? kindOf(raw) : null;
        if (k === TYPE.panel || k === TYPE.current) return decodePreset(raw); // SEND CUR PRESET on the unit
        if (followed(raw, ctx) || (raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== heardOn(ctx)) return null;
        return withControl(d, raw[1], raw[2]);
      },
      actions: [
        { label: 'Init', title: 'Start from a plain sound (not sent until you press Send or Store)', run: (api) => api.setData(initPreset()) },
        { label: 'Notes off', title: 'Stop every note, also latched ones', run: press(123, 0) },
      ],
      slots: {
        label: 'Presets', banks: [[0, 'Presets (A1-M4)']], count: () => PRESETS, slotLabel: (_bank, i) => slotName(i), name: presetName, autoNames: [0],
        note: () => 'The unit sends its presets all together only: Edit and Read names take about 4 seconds. Store also selects the preset (Program change receive on).',
        recall: (_bank, i, ctx) => select(i, ctx),
        fetch: async (api, _bank, i) => { const x = await readAll(api); api.send(select(i, api.ctx)); return x.presets[i]; },
        scanBank: async (api, _bank, onName) => { (await readAll(api)).presets.forEach((d, i) => onName(i, presetName(d))); },
        store: (_bank, i, ctx, d) => { forget(ctx); return [M.preset(i, d), ...select(i, ctx)]; },
      },
      generator: true, toCommon, fromCommon,
    },
    {
      key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: GSIZE, autoLoad: true, notLive: true, init: initGlobal, params: globalParams, cols: 3, namesFrom: ['preset'], mainlib: false,
      layout: layoutOf(globalParams), note: 'Write settings sends them all. The unit takes them with its 52 presets only: these are read first and go back unchanged, about 10 seconds.',
      fetch: async (api) => (await readAll(api)).global,
      match: (raw) => kindOf(raw) === TYPE.bulk, decode: (raw) => decodeMany(raw).global,
      sendParam: () => null,
      fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === TYPE.bulk); return m ? decodeMany(m).global : null; },
      receive: (raw, d, ctx) => {
        if (raw[0] === 0xf0) return kindOf(raw) === TYPE.bulk ? decodeMany(raw).global : null;
        return followed(raw, ctx) ? Uint8Array.from(d) : null;
      },
      actions: [{
        label: 'Write settings', title: 'Read the presets, then store the settings with them',
        run: async (api) => { if (await api.confirm('Write settings', 'The unit stores these settings and its 52 presets again. Leave it switched on until it is done.', 'Write settings')) await writeSettings(api); },
      }],
    },
  ],
  requests: [{ label: 'All presets', bytes: () => M.request('all') }, { label: 'Bulk dump', bytes: () => M.request('bulk') }],
  fullDump: [{ request: 'Bulk dump', entry: 'Presets and settings', expect: 1, timeout: 20000, seconds: 4, accept: (raw) => kindOf(raw) === TYPE.bulk }],
};

export const _test = { writeSettings, WORDS };
