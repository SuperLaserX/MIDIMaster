// The definition of a Moog Sub Phatty or a unit built on it (the Subsequent 25): spDevice(format, texts). Words, parameters and
// settings: moog-sp-format.js; messages shared with the family: moog-codebox.js; what was checked: docs/devices/moog-sub-phatty.md,
// moog-subsequent-25.md.
//
// SysEx F0 04 <model> <type> ..., no device ID and no channel. A preset message (type 05) is stored at once, the panel message
//   (type 04) goes to the panel only. The unit sends its settings as one message (type 07) but does not take one back (its
//   receiver writes it to the wrong place): the editor sends each setting by itself.

import { u16, put16, TYPE, NAME_LEN, presetName, putName } from './moog-codebox.js';
import { CHARS, TSIZE, TUNINGS, TNAME_LEN, isTuning, decodeTuning, tuningMessage, tuningName, putTuningName, initTuning, tuningParams } from './moog-lp-format.js';
import { spTranslator } from './moog-sp-translate.js';

const range = (n) => Array.from({ length: n }, (_, i) => i);
const loaded = (ctx, key) => (ctx?.data?.[key] && ctx.loaded?.has?.(key) ? ctx.data[key] : null);
/**
 * F: the unit's spFormat(). T: its texts: `coverage`, `unitSetup`, `presets` (a line on the stored presets), `build`, the
 * firmware of the demo unit, and `keeps`: a store keeps a copy of what it replaces first.
 */
export function spDevice(F, T) {
  const { U, box, M, kindOf, decodePreset, decodeGlobal, decodeMap, decodeMany, PSIZE, GSIZE, MSIZE, presetParams, globalParams, mapParams, initPreset, initGlobal, initMap, mapFrom, mapPairs, mapFree, mapAll, controlOf, withControl, settingOf, settingsOf, buildOf, versionText } = F;
  const PRESETS = U.presets;
  const { toCommon, fromCommon } = spTranslator(F);
  /** The channel the unit listens on: from its settings once read, else the module's. */
  function channelOf(ctx) { const g = loaded(ctx, 'global'); return g ? u16(g, 5) & 15 : ctx?.channel ?? 0; }
  const outChannel = (ctx) => { const g = loaded(ctx, 'global'); return g ? u16(g, 6) & 15 : ctx?.channel ?? 0; };
  const slotName = (_bank, i) => String(i + 1);
  const select = (i, ctx) => [[0xc0 | channelOf(ctx), i]];
  const BANKS = [[0, `Presets (1-${PRESETS})`]];

  function simulator() {
    const NAMES = ['Phat Bass', 'Solo Lead', 'Sub Pulse', 'Growler', 'Sync Scream', 'Slow Sweep', 'Zap!', 'Drone One'];
    const byKey = new Map(presetParams.map((p) => [p.key, p]));
    const make = (i) => {
      const d = initPreset();
      const set = (k, v) => byKey.get(k).set(d, v);
      set('p13', 4000 + ((i * 1583) % 12000)); set('p14', (i * 887) % 11000); set('p0d', (i * 2917) % 16384); set('p0e', (i * 2309) % 16384); set('p09', 16383); set('p0a', (i * 3001) % 16384); set('p0c', i % 3 ? 0 : 9000);
      set('p1d', i % 6); set('p1e', 2000 + ((i * 1319) % 12000)); set('p49', i % 3); set('p4a', (i >> 1) % 4); set('p06', 3000 + ((i * 1201) % 9000)); set('p15', 8192 + ((i * 1777) % 8000)); set('p03', 16383); set('p46', 0); set('p0f', 8192);
      return box.closed(putName(d, `${NAMES[i % 8]} ${1 + (i >> 3)}`), i);
    };
    return () => {
      const st = { presets: range(PRESETS).map(make), edit: null, now: 0, global: initGlobal(), map: initMap(), build: T.build, tunings: range(TUNINGS).map(() => null) };
      const load = (n) => { st.now = n; st.edit = Uint8Array.from(st.presets[n]); put16(st.global, 4, n); };
      load(0);
      // parameter 7 by NRPN is the output level, on a unit that has it so
      const out = byKey.get('p3e');
      let open = -1;
      const nrpn = (cc, v) => { if (cc === 98) open = v; else if (cc > 98 && cc < 102) open = cc === 99 ? open : -1; return [6, 38].includes(cc) && open === out.nrpn; };
      const level = (cc, v) => { const was = out.get(st.edit); out.set(st.edit, cc === 6 ? v << 7 : (was & ~127) | v); };
      return {
        state: st,
        handle(m) {
          const s = m[0] & 0xf0;
          if (m[0] === 0xf0 && m[1] === 0x7e && m[3] === 6 && m[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 4, 0, U.model, 0, 0, 0, 0, st.build & 127, st.build >> 7, 0xf7]];
          if (isTuning(m)) { st.tunings[m[6] & 31] = decodeTuning(m); put16(st.global, 160, m[6] & 31); return []; }
          if (s !== 0xf0) {
            if ((m[0] & 15) !== u16(st.global, 5)) return [];
            if (s === 0xc0) { if (u16(st.global, 17) & 1 && m[1] < PRESETS) load(m[1]); }
            else if (s === 0xb0 && nrpn(m[1], m[2])) level(m[1], m[2]);
            else if (s === 0xb0) st.edit = withControl(st.edit, st.map, m[1], m[2]) ?? st.edit;
            return [];
          }
          const k = kindOf(m);
          if (k === null) return m[1] === 0x7e ? [] : null;
          if (m[3] === TYPE.map && m[4] === 1) return [M.map(mapPairs(st.map))];
          if (k === TYPE.request) return m[4] === 0 ? [M.panel(st.edit)] : m[4] === 1 && m[5] < PRESETS ? [M.preset(m[5], st.presets[m[5]])] : m[4] === 4 ? [M.global(st.global)] : [];
          if (m[3] === TYPE.width) put16(st.global, 18, m[4]);
          else if (k === TYPE.set) { const p = globalParams.find((q) => q.id === m[4]); if (p) p.set(st.global, Math.min(p.max, m[6])); } else if (k === TYPE.panel) st.edit = decodePreset(m);
          else if (k === TYPE.preset && m[5] < PRESETS) { st.presets[m[5]] = decodePreset(m); if (m[5] === st.now) load(st.now); } else if (k === TYPE.map) { const d = Uint8Array.from(st.map); for (const [cc, id] of decodeMap(m)) { if (id) mapParams.find((p) => p.id === id)?.set(d, cc); else if (d.includes(cc)) d[d.indexOf(cc)] = 0xff; } st.map = d; }
          return [];
        },
      };
    };
  }

  const LABEL = { [TYPE.bank]: 'Bank of presets', [TYPE.current]: 'Current preset', [TYPE.both]: 'Everything', [TYPE.panel]: 'Panel', [TYPE.global]: 'Settings', [TYPE.map]: 'Controller numbers', [TYPE.set]: 'One setting' };
  const labelOf = (raw) => (isTuning(raw) ? `Tuning scale ${raw[6]}` : kindOf(raw) === TYPE.preset ? `Preset ${raw[5] + 1}` : LABEL[kindOf(raw)]);
  const ASK = [0xf0, 0x7e, 0x7f, 6, 1, 0xf7];
  const buildIn = (raw) => raw[12] | (raw[13] << 7);
  const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 4 && raw[6] === 0 && raw[7] === U.model;
  const presetItem = (key, label, data, msgs) => ({ key, label, name: presetName(data), object: 'preset', data, msgs });
  const settingsItem = (key, data) => ({ key, label: 'Settings', name: '', object: 'global', data, msgs: settingsOf(data, u16(data, 5) & 15) });

  /** Saved messages as single ones the unit stores: a bank becomes a message for each preset, the settings go one by one. */
  function items(msgs) {
    return msgs.flatMap((m, i) => {
      const key = String(i);
      if (isTuning(m)) { const data = decodeTuning(m); return [{ key, label: labelOf(m), name: tuningName(data), object: 'tuning', data, msgs: [m] }]; }
      const k = kindOf(m);
      if (k === TYPE.preset || k === TYPE.panel || k === TYPE.current) { const data = decodePreset(m); return [presetItem(key, labelOf(m), data, [k === TYPE.preset ? M.preset(m[5], data) : M.panel(data)])]; }
      if (k === TYPE.global) return [settingsItem(key, decodeGlobal(m))];
      if (k === TYPE.map) { const data = mapFrom(decodeMap(m)); return [{ key, label: 'Controller numbers', name: '', object: 'map', data, msgs: [mapAll(data)] }]; }
      if (k !== TYPE.bank && k !== TYPE.both) return [];
      const x = decodeMany(m);
      return [...x.presets.map(([n, d]) => presetItem(`${key}.${n}`, `Preset ${n + 1}`, d, [M.preset(n, d)])), ...(x.global ? [settingsItem(`${key}.g`, x.global)] : [])];
    });
  }

  const legato = (v) => (api) => api.send([[0xb0 | channelOf(api.ctx), loaded(api.ctx, 'map')?.[0x4f] ?? 68, v]]);
  const layoutOf = (params) => [...new Set(params.map((p) => p.group))].map((group) => ({ group }));
  const isSlot = (i) => (raw) => kindOf(raw) === TYPE.preset && raw[5] === i;

  // ------------------------------------------------------------------ storing: a copy first (T.keeps)
  /** What a whole send does to the unit's memory, for a unit that says so. */
  const memory = (keeps) => (T.keeps ? { memory: keeps } : {});
  const kept = { saved: new Set(), last: null };
  /** The presets that these messages replace go into the Branch Library first. */
  async function beforeWrite(api, msgs, { dumpAsked } = {}) {
    const at = [...new Set(msgs.filter((m) => kindOf(m) === TYPE.preset).map((m) => m[5]))], old = [];
    if (!at.length) return true;
    try { for (const n of at) old.push([n, await api.request(M.request(1, n), isSlot(n), decodePreset)]); } catch (err) {
      if (err?.cancelled) throw err;
      if (!(await api.confirm('Store without a copy?', `The editor could not read what this replaces: ${err?.message || err} What is there will be lost.`, 'Store without a copy', true))) return false;
    }
    // a place that was never written reads as all ones: nothing to keep
    const full = old.filter(([, d]) => u16(d, 0) < PRESETS), fresh = dumpAsked ? [] : full.filter(([n]) => !kept.saved.has(n));
    kept.last = full.length ? full.map(([n, d]) => M.preset(n, d)) : null;
    if (fresh.length && api.g?.host?.library?.put) {
      try {
        await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${fresh.length > 1 ? `${fresh.length} presets` : `preset ${fresh[0][0] + 1}`} before a store`, bytes: Uint8Array.from(fresh.flatMap(([n, d]) => M.preset(n, d))), kind: 'sysex', notes: `${U.name}, ${new Date().toLocaleString()}` });
        for (const [n] of fresh) kept.saved.add(n);
        api.g.emit?.('library');
      } catch (err) { api.g.error?.(err, 'Keeping a copy in the Branch Library'); }
    }
    return true;
  }
  const putBack = {
    label: 'Put back', title: 'Stores again what the last store replaced', sends: true, available: () => !!kept.last,
    run: async (api) => {
      const back = kept.last;
      if (!back || !(await api.confirm('Put back', `Store again what the last store replaced (${back.length === 1 ? 'one preset' : `${back.length} presets`})?`, 'Put back'))) return false;
      for (const m of back) await api.g.client.send(m);
      kept.last = null;
      api.toast('What was there before the last store is back.', 'good');
      api.g.emit?.('refresh');
      return true;
    },
  };

  const def = {
    coverage: T.coverage,
    sysex: { manufacturer: [0x04], model: U.model },
    deviceId: false,
    identity: ours,
    describeIdentity: (raw) => (ours(raw) ? `${U.name} (firmware ${versionText(buildIn(raw))})` : null),
    unitSetup: T.unitSetup,
    minGap: 5,
    gapAfter: (m) => ({ [TYPE.preset]: 100, [TYPE.panel]: 30, [TYPE.global]: 150, [TYPE.map]: 400, [TYPE.set]: 30 }[kindOf(m)] ?? (isTuning(m) ? 60 : 0)),
    recognise: (raw) => { const k = kindOf(raw); return k !== null && k !== TYPE.request && k !== TYPE.set; },
    isRequest: (raw) => kindOf(raw) === TYPE.request,
    describe: (raw) => {
      const k = kindOf(raw);
      if (k === null) return null;
      if (k === TYPE.request) return `${U.name} request: ${raw[3] === TYPE.map ? 'controllers' : ['panel', `preset ${raw[5] + 1}`, 'bank of 16 presets', 'all presets', 'settings', 'everything'][raw[4]] ?? 'other'}`;
      return `${U.name} ${labelOf(raw).toLowerCase()}${[2, 4, 5].includes(k) ? ` ${presetName(decodePreset(raw))}` : ''}`;
    },
    simulate: simulator(),
    libraryItems: items,
    ...(T.keeps ? { beforeWrite } : {}),
    sendItems: true, // a dump goes back as its items: the settings one by one
    objects: [
      {
        key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: PSIZE, autoLoad: true, init: () => initPreset(), params: presetParams, cols: 4, name: presetName,
        nameField: { length: NAME_LEN, get: presetName, set: putName, send: (d) => M.panel(d), help: 'Letters, digits, space and signs. The unit has no display: names show here only.' },
        sections: [{ key: 'sound', label: 'Oscillators' }, { key: 'mod', label: 'Modulation' }, { key: 'filter', label: 'Filter' }, { key: 'amp', label: 'Amplifier' }],
        layout: layoutOf(presetParams),
        note: 'Changes are heard at once and are not stored: use Store to keep them.',
        request: () => M.request(0), match: (raw) => kindOf(raw) === TYPE.panel, decode: decodePreset,
        sendParam: (p, _v, d, ctx) => (p.readOnly ? null : controlOf(p, d, loaded(ctx, 'map'), channelOf(ctx), ctx) ?? M.panel(d)),
        sendAll: { label: 'Send to the unit', title: 'Send the whole preset to the panel (heard at once, not stored)', ...memory(false), build: (d) => M.panel(d) },
        toSyx: (d) => M.panel(d),
        fromSyx: (msgs) => { const m = msgs.find((r) => [TYPE.panel, TYPE.preset, TYPE.current].includes(kindOf(r))); return m ? decodePreset(m) : null; },
        receive: (raw, d, ctx) => {
          if (kindOf(raw) === TYPE.panel) return decodePreset(raw);
          return (raw[0] & 0xf0) === 0xb0 && (raw[0] & 15) === outChannel(ctx) ? withControl(d, loaded(ctx, 'map'), raw[1], raw[2]) : null;
        },
        actions: [
          { label: 'Init', title: `Start from ${U.duo ? 'a' : 'the unit\'s own'} plain preset (not sent until you change something or press Send)`, run: (api) => api.setData(initPreset(buildOf(api.ctx))) },
          ...(U.duo ? [] : [
            { label: 'Activate panel', title: 'Hear the knobs as they stand (controller 95)', run: (api) => api.send([[0xb0 | channelOf(api.ctx), 95, 127]]) },
            { label: 'Panel off', title: 'Back to the preset (controller 95)', run: (api) => api.send([[0xb0 | channelOf(api.ctx), 95, 0]]) },
          ]),
          { label: 'Legato on', title: 'Overlapping notes do not start the envelopes again (controller 68)', run: legato(127) }, { label: 'Legato off', title: 'Back to the envelopes\' trigger mode (controller 68)', run: legato(0) },
          ...(T.keeps ? [putBack] : []),
        ],
        slots: {
          label: 'Presets', banks: BANKS, count: () => PRESETS, slotLabel: slotName, name: presetName, autoNames: [0], note: () => T.presets,
          recall: (_bank, i, ctx) => select(i, ctx),
          fetch: async (api, _bank, i) => { api.send(select(i, api.ctx)); return api.request(M.request(1, i), isSlot(i), decodePreset); },
          fetchName: (api, _bank, i) => api.request(M.request(1, i), isSlot(i), (raw) => presetName(decodePreset(raw))),
          store: (_bank, i, _ctx, d) => M.preset(i, d),
        },
        generator: true, toCommon, fromCommon,
      },
      {
        key: 'tuning', page: 'Tuning scales', icon: '♪', label: 'Tuning scale', size: TSIZE, autoLoad: false, init: initTuning, params: tuningParams.filter((p) => p.key !== 'root'), cols: 4, name: tuningName, mainlib: false,
        nameField: { length: TNAME_LEN, chars: CHARS, get: tuningName, set: putTuningName, help: 'Letters, digits, space and !#$%&()*?@-' },
        layout: layoutOf(tuningParams.filter((p) => p.key !== 'root')), note: 'The unit cannot be asked for its scales. Store sends this one, and the unit uses it at once.',
        sendParam: () => null, toSyx: (d) => tuningMessage(1, d),
        fromSyx: (msgs) => { const m = msgs.find(isTuning); return m ? decodeTuning(m) : null; },
        actions: [{ label: 'Init', title: 'Equal temperament', run: (api) => api.setData(initTuning()) }],
        slots: {
          label: 'Tuning scales', banks: [[0, 'Scales (1-31)']], count: () => TUNINGS - 1, slotLabel: (_b, i) => String(i + 1), name: tuningName, note: () => 'Scale 0 is equal temperament. The unit\'s own keys select 0-24, the Settings page all.',
          store: (_bank, i, _ctx, d) => tuningMessage(i + 1, d),
        },
      },
      {
        key: 'map', page: 'Controller numbers', icon: '⇄', label: 'Controller numbers', size: MSIZE, autoLoad: true, init: () => initMap(), params: mapParams, cols: 4, mainlib: false,
        layout: layoutOf(mapParams), note: 'The controller number of each parameter, in and out. Numbers below 32 give knobs their full resolution. Changes are stored at once.',
        request: () => M.mapRequest(), match: (raw) => kindOf(raw) === TYPE.map, decode: (raw) => mapFrom(decodeMap(raw)),
        sendParam: (p, v, d) => (p.readOnly ? null : v === 0xff ? M.map(mapFree(d)) : M.map([[d[p.id], p.id]])),
        sendAll: { label: 'Send to the unit', title: 'Store all controller numbers', ...memory(true), build: mapAll }, toSyx: mapAll,
        fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === TYPE.map); return m ? mapFrom(decodeMap(m)) : null; },
        receive: (raw) => (kindOf(raw) === TYPE.map ? mapFrom(decodeMap(raw)) : null),
        actions: [{ label: 'Moog\'s numbers', title: 'Back to the numbers the unit came with (press Send to store them)', run: (api) => api.setData(initMap(api.ctx)) }],
      },
      {
        key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: GSIZE, autoLoad: true, init: () => initGlobal(), params: globalParams, cols: 3, mainlib: false,
        layout: layoutOf(globalParams), note: 'Changes work at once and are stored.',
        fetch: async (api) => {
          const raw = await api.request(M.request(4), (r) => kindOf(r) === TYPE.global, (r) => r);
          let build = 0;
          try { build = await api.request(ASK, ours, buildIn); } catch { /* shown as not read */ }
          return decodeGlobal(raw, build);
        },
        sendParam: (p, _v, d, ctx) => (p.readOnly ? null : settingOf(p, d, channelOf(ctx))),
        sendAll: { label: 'Send to the unit', title: 'Store all settings', ...memory(true), build: (d, ctx) => settingsOf(d, channelOf(ctx)) }, toSyx: (d) => M.global(d),
        fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === TYPE.global); return m ? decodeGlobal(m) : null; },
        receive: (raw, d) => (kindOf(raw) === TYPE.global ? decodeGlobal(raw, u16(d, (GSIZE >> 1) - 1)) : null),
      },
    ],
    requests: [
      { label: 'Panel', bytes: () => M.request(0) }, { label: 'Settings', bytes: () => M.request(4) }, { label: 'Controller numbers', bytes: () => M.mapRequest() },
    ],
    fullDump: [
      ...range(PRESETS).map((i) => ({ label: `Preset ${i + 1}`, entry: 'Presets', group: 'Presets', bytes: () => M.request(1, i), expect: 1, timeout: 2000, seconds: 0.2, accept: isSlot(i) })),
      { request: 'Settings', expect: 1, accept: (raw) => kindOf(raw) === TYPE.global }, { request: 'Controller numbers', expect: 1, accept: (raw) => kindOf(raw) === TYPE.map },
    ],
  };
  return { def, channelOf };
}
