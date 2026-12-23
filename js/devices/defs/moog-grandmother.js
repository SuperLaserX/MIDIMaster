// Moog Grandmother: a semi-modular synth without presets. Its settings, controller numbers and tuning scales are read and stored;
// its live values can be moved and followed, but the unit has no message that tells where they stand.
// Messages: moog-mother-format.js; every value and what was checked: docs/devices/moog-grandmother.md.

import { mother, setting, amountOf, live, inert, mirrored, numbered, swing, DIVISIONS } from './moog-mother-format.js';
import { around, ONOFF } from './moog-codebox.js';
import { CHARS, TSIZE, TUNINGS, TNAME_LEN, isTuning, decodeTuning, tuningMessage, tuningName, putTuningName, initTuning, tuningParams } from './moog-lp-format.js';

const range = (n) => Array.from({ length: n }, (_, i) => i);
const num = (t) => { const x = parseFloat(t); return Number.isFinite(x) ? x : null; };
const CH = numbered(1, 16), PORTS = ['None', 'DIN', 'USB', 'Both'], OCT = ["32'", "16'", "8'", "4'"], CV = ['-5 V to +5 V', '0 V to 10 V'];
const PPQN = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '24', '48'].map((n) => `${n} PPQN`);
const echo = (from) => ({ help: `Where notes and controllers from ${from} go out again` });

// ------------------------------------------------------------------ settings, by Moog's names and numbers
const S = { midi: 'MIDI', filters: 'MIDI out filters', local: 'Local control', keys: 'Keyboard', glide: 'Glide', osc: 'Oscillators', env: 'Envelopes', seq: 'Arpeggiator and sequencer', clock: 'Clock', panel: 'Panel and jacks' };
const SETTINGS = [
  setting(10, S.midi, 'MIDI Channel IN', [...CH, 'All']), setting(11, S.midi, 'MIDI Channel OUT', CH),
  setting(6, S.midi, 'MIDI Input Ports', PORTS, { help: 'SysEx is always taken; without the port, notes and controllers are not' }), setting(7, S.midi, 'MIDI Output Ports', PORTS),
  setting(8, S.midi, 'MIDI Echo USB In', ['Off', 'DIN', 'USB', 'Both'], echo('USB')), setting(9, S.midi, 'MIDI Echo DIN In', ['Off', 'DIN', 'USB', 'Both'], echo('MIDI IN')),
  setting(4, S.midi, 'Transmit Program Change', ONOFF), setting(5, S.midi, 'Receive Program Change', ONOFF),
  setting(15, S.midi, 'Output 14-bit MIDI CCs', ONOFF, { help: 'Knobs also send a fine value on the controller 32 higher' }), setting(0, S.midi, 'Unit ID', numbered(0, 16), { help: 'Tells several units apart in SysEx. This editor reaches every ID' }),
  setting(12, S.filters, 'Keys', ONOFF), setting(13, S.filters, 'Wheels', ONOFF), setting(14, S.filters, 'Panel', ONOFF, { help: 'Off: knobs turned on the unit are not seen here' }),
  setting(16, S.local, 'Keys', ONOFF), setting(17, S.local, 'Wheels', ONOFF), setting(18, S.local, 'Panel', ONOFF),
  setting(28, S.local, 'Arp MIDI Control Mode', ['Sends its notes', 'Played by MIDI notes'], { help: 'With local control off: the arpeggiator sends its notes and ignores those that arrive, or the reverse' }),
  setting(3, S.keys, 'Note Priority', ['Low', 'High', 'Last note']), setting(34, S.keys, 'Pitch Bend Range', numbered(0, 13), { help: 'Semitones' }), setting(35, S.keys, 'Keyboard Octave Transpose', numbered(-2, 5, true)),
  setting(36, S.keys, 'Transpose Immediately', ONOFF, { help: 'Off: the octave buttons work from the next note' }), setting(1, S.keys, 'Tuning Scale', range(32).map((i) => (i ? String(i) : '0: equal temperament')), { help: 'Scales are sent on the Tuning scales page' }),
  amountOf(43, S.keys, 'Pitch Variance', 0, 400, { format: (v) => (v ? `${(v / 10).toFixed(1)} ct` : 'Off'), parse: (t) => { const x = /off/i.test(t) ? 0 : num(t); return x === null ? null : Math.max(0, Math.min(400, Math.round(x * 10))); }, help: 'Each note is out of tune by up to this much, up to 40 cents' }),
  setting(37, S.glide, 'Glide Type', ['LCR', 'LCT', 'EXP'], { help: 'Linear constant rate, linear constant time, exponential' }), setting(38, S.glide, 'Gated Glide', ONOFF, { help: 'The glide stops when the key is let go' }), setting(39, S.glide, 'Legato Glide', ONOFF, { help: 'Only between overlapping notes' }),
  setting(40, S.osc, 'Osc 2 Freq Knob Range', numbered(0, 25), { help: 'Semitones' }), setting(41, S.osc, 'Osc 2 Hard Sync', ONOFF),
  setting(42, S.env, 'Multi Trig', ONOFF, { help: 'Every new note starts the envelopes again' }), amountOf(47, S.env, 'Multi Trig Reset Speed', 4, 50, { format: (v) => `${v} ms`, parse: num, help: 'How long the gate drops before a new start. The unit\'s own menu knows 4 (Fast) and 20 (Slow)' }),
  setting(21, S.seq, 'Arp FW/BW Repeats', ['End notes once', 'End notes twice']), amountOf(22, S.seq, 'Arp/Seq Swing', 819, 15565, { ...swing, control: 'knob', help: '50 %: no swing' }),
  setting(19, S.seq, 'Sequence Transpose Mode', ['From its first note', 'From middle C']), setting(20, S.seq, 'Arp/Seq Keyed Timing Reset', ONOFF), setting(23, S.seq, 'Sequence Keyboard Control', ONOFF, { help: 'Keys transpose a sequence that plays' }),
  setting(24, S.seq, 'Delay Sequence Change', ONOFF, { help: 'Another sequence starts when the one that plays has ended' }), setting(25, S.seq, 'Sequence Latch Restart', ONOFF),
  setting(30, S.clock, 'MIDI Sync In', ['Clock and Start/Stop', 'Clock only', 'Off']), setting(29, S.clock, 'MIDI Sync Out', ['Clock and Start/Stop', 'Clock only', 'Off']), setting(31, S.clock, 'Follow Song Position Pointer', ONOFF),
  setting(26, S.clock, 'Clock Input Mode', ['Clock', 'Step-advance trigger'], { help: 'What a pulse at CLOCK IN does' }), setting(27, S.clock, 'Clock Output', ['Always', 'Only when playing']),
  setting(32, S.clock, 'Clock Input PPQN', PPQN, { help: 'Pulses per quarter note at CLOCK IN' }), setting(33, S.clock, 'Clock Output PPQN', PPQN, { help: 'Pulses per quarter note at CLOCK OUT' }),
  setting(44, S.clock, 'Tap-Tempo Clock Division Persistence', ONOFF, { help: 'Off: the clock division goes back when tap tempo ends' }),
  setting(2, S.panel, 'Knob Mode', ['Snap', 'Pass-Thru', 'Relative'], { help: 'What a knob does when it stands elsewhere than the value in use' }), setting(45, S.panel, 'KB CV OUT Range', CV), setting(46, S.panel, 'KB VEL OUT Range', CV),
];

// ------------------------------------------------------------------ live values: numbers 1-38
const P = { seq: 'Arpeggiator and sequencer', mod: 'Modulation', osc: 'Oscillators', glide: 'Glide', keys: 'Keyboard', transpose: 'Transposing a sequence' };
/** The unit makes whole beats a minute of it: 20 to 279. */
const tempo = { format: (v) => `${20 + Math.floor((v * 260) / 16384)} BPM`, parse: (t) => { const x = num(t); return x === null ? null : Math.max(0, Math.min(16383, Math.ceil(((x - 20) * 16384) / 260))); } };
const PANEL = [
  live(9, P.seq, 'Mode', ['ARP', 'SEQ', 'REC']), live(11, P.seq, 'Play', ONOFF), live(12, P.seq, 'Hold', ONOFF), live(3, P.seq, 'Rate', null, { ...tempo, help: 'Without a clock from outside' }),
  live(10, P.seq, 'Direction', ['ORDR', 'FWD/BKWD', 'RNDM']), live(5, P.seq, 'Octaves / sequence', ['1', '2', '3'], { help: 'The octaves of the arpeggiator, or the sequence that plays' }), live(14, P.seq, 'Clock division', DIVISIONS, { help: 'The length of a step' }),
  live(13, P.seq, 'Gate length'), live(16, P.seq, 'Swing', null, { ...swing, help: '50 %: no swing. Kept until the unit is switched off; the Settings page stores it' }), live(4, P.seq, 'Sync', ONOFF, { help: 'Follows MIDI clock at the clock division' }),
  live(6, P.seq, 'Back / forth', ONOFF), live(8, P.seq, 'Invert', ONOFF),
  live(24, P.mod, 'Rate'), live(25, P.mod, 'Rate, fine', null, { ...around(100, '%', 1), help: 'A small step around the rate' }), live(2, P.mod, 'Mod wheel'),
  live(26, P.osc, 'Osc 1 octave', OCT), live(28, P.osc, 'Osc 2 octave', OCT), live(31, P.osc, 'Osc 2 frequency', null, { ...around(100, '%', 1), help: 'As far as Osc 2 Freq Knob Range goes (Settings)' }),
  live(23, P.glide, 'Glide', ONOFF), live(18, P.glide, 'Time'), live(19, P.glide, 'Oscillators', ['Both', 'Osc 1', 'Osc 2']),
  live(34, P.keys, 'Bend up', numbered(0, 25), { help: 'Semitones' }), live(35, P.keys, 'Bend down', numbered(0, 25), { help: 'Semitones' }),
  live(30, P.transpose, 'Two keys', ONOFF, { help: 'With two keys held, the next choice says which one transposes the sequence' }), live(29, P.transpose, 'Key', ['Note priority', 'Highest', 'Lowest'], { help: 'Used with Two keys on' }),
  mirrored(7, 1, 'Arp FW/BW Repeats', 21), mirrored(20, 2, 'Glide Type', 37), mirrored(21, 1, 'Gated Glide', 38), mirrored(22, 1, 'Legato Glide', 39), mirrored(27, 1, 'Osc 2 Hard Sync', 41), mirrored(32, 4, 'Keyboard Octave Transpose', 35), mirrored(38, 1, 'Multi Trig', 42),
  inert(1, 16383, 'Pitch wheel'), inert(15, 2, 'Value 15'), inert(17, 1, 'Step 1 reset'), inert(33, 3, 'Value 33'), inert(36, 3, 'Bend destination'), inert(37, 24, 'Transpose'),
];
/** Controllers as the unit comes: [controller, number]. */
const DELIVERED = { 1: 2, 3: 24, 5: 18, 8: 3, 12: 31, 14: 16, 65: 23, 69: 12, 73: 11, 74: 26, 75: 28, 77: 27, 85: 20, 89: 32, 90: 14, 91: 9, 92: 10, 93: 5, 94: 22, 95: 38, 102: 19, 103: 21, 106: 13, 107: 34, 108: 35, 109: 36, 110: 30, 111: 29, 119: 37 };
const START = {
  settings: [1, 0, 0, 2, 0, 0, 3, 3, 0, 0, 0, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 8192, 0, 0, 1, 0, 0, 0, 2, 0, 1, 3, 3, 2, 2, 0, 0, 1, 0, 7, 0, 0, 0, 0, 0, 0, 4],
  panel: { 1: 8192, 7: 1, 13: 8192, 14: 19, 16: 8192, 21: 1, 23: 1, 25: 8192, 31: 8192, 32: 2, 34: 2, 35: 2 },
};
export const F = mother({ model: 0x16, settings: SETTINGS, panel: PANEL, delivered: DELIVERED, start: START });
const { M } = F;

// ------------------------------------------------------------------ the editor
const loaded = (ctx, key) => (ctx?.data?.[key] && ctx.loaded?.has?.(key) ? ctx.data[key] : null);
const settingIn = (ctx, id) => { const d = loaded(ctx, 'global'); return d ? F.bySetting.get(id).get(d) : null; };
/** The channel the unit listens on: from its settings once read, else the module's. */
export function channelOf(ctx) { const c = settingIn(ctx, 10); return c === null || c > 15 ? ctx?.channel ?? 0 : c; }
const USB = /grandmother/i;
/** A controller's number and value come in up to four messages: what came before, for each unit and page. */
const heard = new WeakMap(), none = {};
const stateOf = (ctx, page) => { const k = ctx?.data ?? none; if (!heard.has(k)) heard.set(k, {}); return (heard.get(k)[page] ??= {}); };
/** What a controller from the unit moves: {id, value} or null. */
function fromUnit(raw, ctx, page, was) {
  if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== (settingIn(ctx, 11) ?? ctx?.channel ?? 0)) return null;
  return F.control(stateOf(ctx, page), loaded(ctx, 'map') ?? F.initMap(), raw[1], raw[2], was);
}
const useScale = (n) => [M.set(1, n)];
const layoutOf = (params) => [...new Set(params.map((p) => p.group))].map((group) => ({ group }));
const scales = tuningParams.filter((p) => p.key !== 'root');
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 4 && raw[6] === 0 && raw[7] === 0x16;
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
        if (m[0] === 0xf0 && m[1] === 0x7e && m[3] === 6 && m[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 4, 0, 0x16, 0, 0, 0, 1, 1, 3, 0xf7]];
        if (isTuning(m)) { st.tunings[m[6] & 31] = decodeTuning(m); return []; }
        if ((m[0] & 0xf0) === 0xb0) {
          if (get(10) > 15 || (m[0] & 15) === get(10)) { const c = F.control(st.nrpn, st.map, m[1], m[2], (id) => F.byLive.get(id).get(st.panel)); if (c) move(c.id, c.value); }
          return [];
        }
        if (m[0] !== 0xf0) return [];
        const k = F.kindOf(m);
        if (k === null) return m[1] === 0x7e ? [] : null;
        if (k === 'ask') return m[3] === 0x3e ? (F.bySetting.has(m[4]) ? [reply(m[4])] : []) : [mapReply(st.map)];
        if (k === 'setting' && !m[14]) { const p = F.bySetting.get(m[4]), v = F.valueOf(m); if (p.options ? v < p.options.length : v >= p.min && v <= p.max) p.set(st.settings, v); }
        else if (k === 'live') move(((m[5] << 7) | m[6]) - 400, (m[7] << 7) | m[8]);
        else if (k === 'map') for (let i = 16; i + 2 < m.length - 1; i += 3) { const id = (m[i + 1] << 7) | m[i + 2]; if (id) st.map = st.map.map((x) => (x === id ? 0 : x)); st.map[m[i]] = id; }
        return [];
      },
    };
  };
}
const mapReply = (d) => { const m = M.map(F.mapPairs(d)); m[3] = 0; return m; };

/** Saved messages: the settings together, each as a message the unit takes; its controller answer as the one that writes. */
function items(msgs) {
  const out = [], some = msgs.filter((m) => F.kindOf(m) === 'setting');
  if (some.length) {
    const data = some.reduce(F.withSetting, F.initSettings()), ids = new Set(some.map((m) => m[4]));
    out.push({ key: 'settings', label: 'Settings', name: '', object: 'global', data, msgs: F.allSettings(data).filter((m) => ids.has(m[4])) });
  }
  msgs.forEach((m, i) => {
    if (isTuning(m)) { const data = decodeTuning(m); out.push({ key: String(i), label: `Tuning scale ${m[6]}`, name: tuningName(data), object: 'tuning', data, msgs: [m] }); }
    if (F.kindOf(m) === 'map') { const data = F.decodeMap(m); out.push({ key: String(i), label: 'Controller numbers', name: '', object: 'map', data, msgs: [F.mapAll(data)] }); }
  });
  return out;
}

export default {
  coverage: 'Reads and stores all 48 settings and the controller numbers, sends tuning scales, and moves or follows everything the unit does over MIDI, for firmware 1.1.3. The unit keeps no presets and cannot say where its knobs stand. Checked against the unit\'s own firmware in an emulator; not yet with a unit.',
  sysex: { manufacturer: [0x04], model: 0x16 },
  deviceId: false,
  identity: ours,
  describeIdentity: (raw) => (ours(raw) ? `Grandmother, firmware ${raw[11]}.${raw[12]}.${raw[13]}` : null),
  ports: { input: USB, output: USB },
  link: ({ input, output }) => { const usb = USB.test(output ?? '') && USB.test(input ?? ''); return { key: usb ? 'usb' : 'din', label: usb ? 'USB' : 'MIDI IN and OUT', can: ['sysex', 'cc', 'pc', 'notes', 'reply'], note: 'Everything works over USB and over MIDI IN and OUT.' }; },
  requestNeeds: ['sysex', 'reply'],
  unitSetup: [
    { name: 'Firmware', value: '1.1.3', where: 'This page names it when the unit answers', need: 'every setting and the tuning scales.', more: 'Settings travel over MIDI since the 1.1 versions; Multi Trig Reset Speed and tuning scales came later.' },
    { name: 'MIDI OUT Filter - Panel Knobs', value: 'ON', where: 'Hold HOLD and SYNC until SYNC blinks, then G#2 + G#0, G0', need: 'following the unit\'s knobs.', more: 'It can also be switched on the Settings page. SYNC ends the unit\'s settings mode.' },
  ],
  minGap: 2,
  gapAfter: (m) => ({ setting: 30, map: 400 }[F.kindOf(m)] ?? (isTuning(m) ? 60 : 0)),
  recognise: (raw) => ['setting', 'map'].includes(F.kindOf(raw)),
  isRequest: (raw) => F.kindOf(raw) === 'ask',
  describe: (raw) => {
    const k = F.kindOf(raw);
    if (k === null) return null;
    if (k === 'setting' || (k === 'ask' && raw[3] === 0x3e)) return `Grandmother ${k === 'ask' ? 'request: ' : ''}setting ${raw[4]}, ${F.bySetting.get(raw[4])?.label ?? 'unknown'}`;
    return k === 'live' ? `Grandmother live value ${((raw[5] << 7) | raw[6]) - 400}` : `Grandmother ${k === 'ask' ? 'request: ' : ''}controller numbers`;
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
      note: 'The unit cannot tell where these stand: a value is right once you move it, here or on the unit. Changes work at once. The filter, mixer and envelope knobs do not use MIDI.',
      sendParam: (p, v) => (p.readOnly ? null : M.live(p.id, v)),
      receive: (raw, d, ctx) => {
        const c = fromUnit(raw, ctx, 'panel', (id) => F.byLive.get(id).get(d));
        if (!c) return null;
        const o = Uint8Array.from(d); F.byLive.get(c.id).set(o, c.value); return o;
      },
      actions: [{ label: 'All notes off', title: 'Stop a note that hangs (controller 123)', run: (api) => api.send([[0xb0 | channelOf(api.ctx), 123, 0]]) }],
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
      layout: layoutOf(scales), note: 'The unit cannot be asked for its scales. Store sends this one; Play uses a stored one.',
      sendParam: () => null, toSyx: (d) => tuningMessage(1, d),
      fromSyx: (msgs) => { const m = msgs.find(isTuning); return m ? decodeTuning(m) : null; },
      actions: [
        { label: 'Init', title: 'Equal temperament', run: (api) => api.setData(initTuning()) },
        { label: 'Equal temperament on the unit', title: 'Back to the normal tuning (scale 0)', run: (api) => api.send(useScale(0)) },
      ],
      slots: {
        label: 'Tuning scales', banks: [[0, 'Scales (1-31)']], count: () => TUNINGS - 1, slotLabel: (_b, i) => String(i + 1), name: tuningName, note: () => 'Scale 0 is equal temperament.',
        recall: (_bank, i) => useScale(i + 1), recallNeeds: 'sysex', storeNeeds: 'sysex',
        store: (_bank, i, _ctx, d) => tuningMessage(i + 1, d),
      },
    },
  ],
  requests: [{ label: 'Controller numbers', bytes: () => M.mapRequest(), needs: 'reply' }, { label: 'Setting 10 (MIDI Channel IN)', bytes: () => M.ask(10), needs: 'reply' }],
  fullDump: [
    ...byNumber.map((p) => ({ label: p.label, entry: 'Settings', group: 'Settings', bytes: () => M.ask(p.id), expect: 1, timeout: 1000, seconds: 0.03, accept: answers(p.id) })),
    { request: 'Controller numbers', expect: 1, accept: (raw) => F.kindOf(raw) === 'map' },
  ],
};
