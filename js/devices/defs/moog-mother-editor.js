// The pages of Moog's semi-modular synths without presets (Grandmother, Matriarch): settings, live values, controller numbers and
// tuning scales. The bytes: moog-mother-format.js; the tables: each unit's own file.

import { CHARS, TSIZE, TUNINGS, TNAME_LEN, isTuning, decodeTuning, tuningMessage, tuningName, putTuningName, initTuning, tuningParams } from './moog-lp-format.js';

const range = (n) => Array.from({ length: n }, (_, i) => i);
const heard = new WeakMap(), none = {};
const layoutOf = (params) => [...new Set(params.map((p) => p.group))].map((group) => ({ group }));
const scales = tuningParams.filter((p) => p.key !== 'root');

const loaded = (ctx, key) => (ctx?.data?.[key] && ctx.loaded?.has?.(key) ? ctx.data[key] : null);
const settingIn = (F, ctx, id) => { const d = loaded(ctx, 'global'); return d ? F.bySetting.get(id).get(d) : null; };
/** The channel the unit listens on: from its settings once read, else the module's. */
export function channelIn(F, ctx) { const c = settingIn(F, ctx, 10); return c === null || c > 15 ? ctx?.channel ?? 0 : c; }

/** The definition of one unit. F: its tables (mother()); USB: its port's name; firmware: the demo unit's, three numbers; answer: the
 *  type of its controller answer; scaleAt: the number a scale has in its message, less the one it has in the unit; panelNote: what the Panel page says about the knobs MIDI does not reach. */
export function motherEditor({ F, name, USB, firmware, answer, scaleAt = 0, coverage, unitSetup, panelNote }) {
  const { M } = F;
  /** A controller's number and value come in up to four messages: what came before, for each unit and page. */
  const stateOf = (ctx, page) => { const k = ctx?.data ?? none; if (!heard.has(k)) heard.set(k, {}); return (heard.get(k)[page] ??= {}); };
  /** What a controller from the unit moves: {id, value} or null. */
  function fromUnit(raw, ctx, page, was) {
    if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== (settingIn(F, ctx, 11) ?? ctx?.channel ?? 0)) return null;
    return F.control(stateOf(ctx, page), loaded(ctx, 'map') ?? F.initMap(), raw[1], raw[2], was);
  }
  const useScale = (n) => [M.set(1, n)];
  const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 4 && raw[6] === 0 && raw[7] === F.model;
  const answers = (id) => (raw) => F.kindOf(raw) === 'setting' && raw[4] === id;
  const byNumber = [...F.settings].sort((a, b) => a.id - b.id);

  function simulator() {
    return () => {
      const st = { settings: F.initSettings(), panel: F.initPanel(), map: F.initMap(), tunings: range(TUNINGS).map(() => null), nrpn: {} };
      const get = (id) => F.bySetting.get(id).get(st.settings);
      const reply = (id) => { const m = M.set(id, get(id)); m[14] = 1; m.splice(15, 1); return m; };
      const move = (id, v) => {
        const p = F.byLive.get(id);
        if (!p || v > p.max) return;
        p.set(st.panel, v);
        if (p.setting !== undefined) F.bySetting.get(p.setting).set(st.settings, v);
      };
      return {
        state: st,
        handle(m) {
          if (m[0] === 0xf0 && m[1] === 0x7e && m[3] === 6 && m[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 4, 0, F.model, 0, 0, 0, ...firmware, 0xf7]];
          if (isTuning(m)) { const n = m[6] - scaleAt; if (n > 0 && n < TUNINGS) { st.tunings[n] = decodeTuning(m); if (scaleAt) F.bySetting.get(1).set(st.settings, n); } return []; }
          if ((m[0] & 0xf0) === 0xb0) {
            if (get(10) > 15 || (m[0] & 15) === get(10)) { const c = F.control(st.nrpn, st.map, m[1], m[2], (id) => F.byLive.get(id).get(st.panel)); if (c) move(c.id, c.value); }
            return [];
          }
          if (m[0] !== 0xf0) return [];
          const k = F.kindOf(m);
          if (k === null) return m[1] === 0x7e ? [] : null;
          if (k === 'ask') return m[3] === 0x3e ? (F.bySetting.has(m[4]) ? [reply(m[4])] : []) : [mapReply(st.map)];
          if (k === 'setting' && !m[14]) { const p = F.bySetting.get(m[4]), v = F.valueOf(m); if (p.options ? v < p.options.length : v >= p.min && v <= p.max) p.set(st.settings, v); }
          else if (k === 'live') move(((m[5] << 7) | m[6]) - F.first, (m[7] << 7) | m[8]);
          else if (k === 'map') for (let i = 16; i + 2 < m.length - 1; i += 3) { const id = (m[i + 1] << 7) | m[i + 2]; if (id) st.map = st.map.map((x) => (x === id ? 0 : x)); st.map[m[i]] = id; }
          return [];
        },
      };
    };
  }
  const mapReply = (d) => { const m = M.map(F.mapPairs(d)); m[3] = answer; return m; };

  /** Saved messages: the settings together, each as a message the unit takes; its controller answer as the one that writes. */
  function items(msgs) {
    const out = [], some = msgs.filter((m) => F.kindOf(m) === 'setting');
    if (some.length) {
      const data = some.reduce(F.withSetting, F.initSettings()), ids = new Set(some.map((m) => m[4]));
      out.push({ key: 'settings', label: 'Settings', name: '', object: 'global', data, msgs: F.allSettings(data).filter((m) => ids.has(m[4])) });
    }
    msgs.forEach((m, i) => {
      if (isTuning(m)) { const data = decodeTuning(m); out.push({ key: String(i), label: `Tuning scale ${m[6] - scaleAt}`, name: tuningName(data), object: 'tuning', data, msgs: [m] }); }
      if (F.kindOf(m) === 'map') { const data = F.decodeMap(m); out.push({ key: String(i), label: 'Controller numbers', name: '', object: 'map', data, msgs: [F.mapAll(data)] }); }
    });
    return out;
  }

  return {
    coverage,
    sysex: { manufacturer: [0x04], model: F.model },
    deviceId: false,
    identity: ours,
    describeIdentity: (raw) => (ours(raw) ? `${name}, firmware ${raw[11]}.${raw[12]}.${raw[13]}` : null),
    ports: { input: USB, output: USB },
    link: ({ input, output }) => { const usb = USB.test(output ?? '') && USB.test(input ?? ''); return { key: usb ? 'usb' : 'din', label: usb ? 'USB' : 'MIDI IN and OUT', can: ['sysex', 'cc', 'pc', 'notes', 'reply'], note: 'Everything works over USB and over MIDI IN and OUT.' }; },
    requestNeeds: ['sysex', 'reply'],
    unitSetup,
    minGap: 2,
    gapAfter: (m) => ({ setting: 30, map: 400 }[F.kindOf(m)] ?? (isTuning(m) ? 60 : 0)),
    recognise: (raw) => ['setting', 'map'].includes(F.kindOf(raw)),
    isRequest: (raw) => F.kindOf(raw) === 'ask',
    describe: (raw) => {
      const k = F.kindOf(raw);
      if (k === null) return null;
      if (k === 'setting' || (k === 'ask' && raw[3] === 0x3e)) return `${name} ${k === 'ask' ? 'request: ' : ''}setting ${raw[4]}, ${F.bySetting.get(raw[4])?.label ?? 'unknown'}`;
      return k === 'live' ? `${name} live value ${((raw[5] << 7) | raw[6]) - F.first}` : `${name} ${k === 'ask' ? 'request: ' : ''}controller numbers`;
    },
    simulate: simulator(),
    libraryItems: items,
    sendItems: true, // a dump goes back as its items: an answer itself is ignored by the unit
    objects: [
      {
        key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: F.SSIZE, autoLoad: true, needs: 'reply', init: F.initSettings, params: F.settings, cols: 3, mainlib: false,
        layout: layoutOf(F.settings), note: 'Changes work at once. The unit stores them about a second later: leave it on that long.',
        fetch: async (api) => {
          let d = F.initSettings();
          for (const p of byNumber) d = F.withSetting(d, await api.request(M.ask(p.id), answers(p.id), (raw) => raw));
          return d;
        },
        sendParam: (p, v) => M.set(p.id, v),
        sendAll: { label: 'Send to the unit', title: 'Store all settings', needs: 'sysex', build: (d) => F.allSettings(d) }, toSyx: (d) => F.allSettings(d),
        fromSyx: (msgs) => { const m = msgs.filter((r) => F.kindOf(r) === 'setting'); return m.length ? m.reduce(F.withSetting, F.initSettings()) : null; },
        receive: (raw, d, ctx) => {
          if (F.kindOf(raw) === 'setting') return F.withSetting(d, raw);
          const c = fromUnit(raw, ctx, 'global', () => 0), id = c && F.byLive.get(c.id).setting;
          return c && id !== undefined ? F.withSetting(d, M.set(id, c.value)) : null;
        },
      },
      {
        key: 'panel', page: 'Panel', icon: '◆', label: 'Panel', size: F.PSIZE, autoLoad: false, init: F.initPanel, params: F.panel, cols: 4, mainlib: false,
        layout: layoutOf(F.panel.filter((p) => !p.hidden)),
        note: `The unit cannot tell where these stand: a value is right once you move it, here or on the unit. Changes work at once. ${panelNote}`,
        sendParam: (p, v) => (p.readOnly ? null : M.live(p.id, v)),
        receive: (raw, d, ctx) => {
          const c = fromUnit(raw, ctx, 'panel', (id) => F.byLive.get(id).get(d));
          if (!c) return null;
          const o = Uint8Array.from(d); F.byLive.get(c.id).set(o, c.value); return o;
        },
        actions: [{ label: 'All notes off', title: 'Stop a note that hangs (controller 123)', run: (api) => api.send([[0xb0 | channelIn(F, api.ctx), 123, 0]]) }],
      },
      {
        key: 'map', page: 'Controller numbers', icon: '⇄', label: 'Controller numbers', size: F.MSIZE, autoLoad: true, needs: 'reply', init: F.initMap, params: F.map, cols: 4, mainlib: false,
        layout: layoutOf(F.map), note: 'What each controller moves; changes are stored at once. Below 32 a knob takes fine steps with the controller 32 higher. The editor itself does not use these numbers.',
        request: () => M.mapRequest(), match: (raw) => F.kindOf(raw) === 'map', decode: F.decodeMap,
        sendParam: (p, _v, d) => (p.readOnly ? null : F.mapOne(d, p.offset)),
        sendAll: { label: 'Send to the unit', title: 'Store all controller numbers', needs: 'sysex', build: F.mapAll }, toSyx: F.mapAll,
        fromSyx: (msgs) => { const m = msgs.find((r) => F.kindOf(r) === 'map'); return m ? F.decodeMap(m) : null; },
        actions: [{ label: 'Moog\'s numbers', title: 'Back to the numbers the unit came with (press Send to store them)', run: (api) => api.setData(F.initMap()) }],
      },
      {
        key: 'tuning', page: 'Tuning scales', icon: '♪', label: 'Tuning scale', size: TSIZE, autoLoad: false, init: initTuning, params: scales, cols: 4, name: tuningName, mainlib: false,
        nameField: { length: TNAME_LEN, chars: CHARS, get: tuningName, set: putTuningName, help: 'Letters, digits, space and !#$%&()*?@-' },
        layout: layoutOf(scales), note: `The unit cannot be asked for its scales. Store sends this one${scaleAt ? ', and the unit uses it at once' : ''}; Play uses a stored one.`,
        sendParam: () => null, toSyx: (d) => tuningMessage(1 + scaleAt, d),
        fromSyx: (msgs) => { const m = msgs.find(isTuning); return m ? decodeTuning(m) : null; },
        actions: [
          { label: 'Init', title: 'Equal temperament', run: (api) => api.setData(initTuning()) },
          { label: 'Equal temperament on the unit', title: 'Back to the normal tuning (scale 0)', run: (api) => api.send(useScale(0)) },
        ],
        slots: {
          label: 'Tuning scales', banks: [[0, 'Scales (1-31)']], count: () => TUNINGS - 1, slotLabel: (_b, i) => String(i + 1), name: tuningName, note: () => 'Scale 0 is equal temperament.',
          recall: (_bank, i) => useScale(i + 1), recallNeeds: 'sysex', storeNeeds: 'sysex',
          store: (_bank, i, _ctx, d) => tuningMessage(i + 1 + scaleAt, d),
        },
      },
    ],
    requests: [{ label: 'Controller numbers', bytes: () => M.mapRequest(), needs: 'reply' }, { label: 'Setting 10 (MIDI Channel IN)', bytes: () => M.ask(10), needs: 'reply' }],
    fullDump: [
      ...byNumber.map((p) => ({ label: p.label, entry: 'Settings', group: 'Settings', bytes: () => M.ask(p.id), expect: 1, timeout: 1000, seconds: 0.03, accept: answers(p.id) })),
      { request: 'Controller numbers', expect: 1, accept: (raw) => F.kindOf(raw) === 'map' },
    ],
  };
}
