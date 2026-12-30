// Hammond M-solo: drawbar keyboard with four organs, string ensemble and synthesizer. It takes no SysEx: every setting is a controller, and it
// sends the controllers of its own drawbars, buttons and knobs. What each value does comes from its own program (ARM), whose controller handler
// was run in an emulator; docs/devices/hammond-msolo.md.
import { openTable, fx, sw } from './cc-unknown.js';
import { steps, chan, CENTER } from './cc-live.js';
import { analogTranslator } from './cc-analog-translate.js';

const ID = 'hammond-msolo', upTo = (n) => Array.from({ length: n }, (_, i) => i);
const TYPES = ['B-3', 'Vx', 'Farf', 'Ace', 'Ens', 'Syn'], ENS = 4, SYN = 5, MODES = ['V-1', 'C-1', 'V-2', 'C-2', 'V-3', 'C-3'];
const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"], SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36];
const CHOIR = ["Male 16'", "Strings 16'", "Male 8'", "Female 8'", "Strings 8'", "Female 4'", "Strings 4'"];
const signed = (v) => (v > 0 ? `+${v}` : String(v)), level = (max, list) => steps(...upTo(max + 1).map((i) => [i, list?.[i] ?? String(i)]));
const FIXED = { generator: false }, bar = { max: 8, control: 'drawbar' };
const bars = (d) => upTo(9).map((i) => table.value(d, `d${i}`));

export const ROWS = [
  fx('type', 'play', 'Instrument', 'Instrument type', 72, { ...steps(...TYPES.map((t, i) => [i, t])), def: 0, help: 'As the button on the unit: it also sets vibrato, Leslie and chorus / overdrive, as the page then shows' }),
  fx('octave', 'play', 'Instrument', 'Octave', 70, { ...steps(...upTo(5).map((i) => [62 + i, signed(i - 2)])), def: 64, ...FIXED, help: 'The button of the unit goes from -1 to +1 only' }),
  fx('transpose', 'play', 'Instrument', 'Transpose', 71, { ...steps(...upTo(13).map((i) => [58 + i, signed(i - 6)])), def: 64, ...FIXED, help: 'In semitones' }),
  fx('expression', 'play', 'Instrument', 'Expression', 11, { def: 127, ...FIXED, help: 'As an expression pedal. A pedal on the unit works beside it' }),
  ...FEET.map((label, i) => fx(`d${i}`, 'organ', 'Drawbars', label, 12 + i, { ...bar, def: i < 3 ? 8 : 0 })),
  sw('p.on', 'organ', 'Percussion', 'On', 73, { def: 0, help: 'B-3 only' }), sw('p.soft', 'organ', 'Percussion', 'Soft', 74, { def: 0 }), sw('p.fast', 'organ', 'Percussion', 'Fast', 75, { def: 0 }),
  sw('p.third', 'organ', 'Percussion', 'Third', 76, { def: 0, help: 'Off: the second harmonic' }),
  sw('v.on', 'organ', 'Vibrato and chorus', 'On', 77, { def: 0 }), fx('v.mode', 'organ', 'Vibrato and chorus', 'Mode', 78, { ...steps(...MODES.map((t, i) => [i, t])), def: 5 }),
  ...CHOIR.map((label, i) => fx(`e${i}`, 'strings', 'Voices', label, 21 + i, { ...bar, control: 'fader', def: [0, 4, 0, 0, 8, 0, 4][i] })),
  fx('e.attack', 'strings', 'Envelope', 'Attack', 28, { def: 20 }), fx('e.release', 'strings', 'Envelope', 'Release', 29, { def: 50 }),
  fx('s.wave', 'synth', 'Oscillator', 'Waveform', 68, { ...steps([1, 'Triangle'], [2, 'Sawtooth'], [4, 'Square'], [8, 'Pulse']), def: 2 }), fx('s.pitch', 'synth', 'Oscillator', 'Osc 2 pitch', 88, { ...CENTER }),
  fx('s.cutoff', 'synth', 'Filter', 'Cutoff', 89, { def: 90 }), fx('s.reso', 'synth', 'Filter', 'Resonance', 90, { def: 0 }), fx('s.eg', 'synth', 'Filter', 'EG amount', 91, { def: 0 }),
  fx('s.fa', 'synth', 'Filter', 'Attack', 93, { def: 0 }), fx('s.fd', 'synth', 'Filter', 'Decay', 94, { def: 60, help: 'Also its release' }),
  fx('s.aa', 'synth', 'Amplifier', 'Attack', 95, { def: 0 }), fx('s.ad', 'synth', 'Amplifier', 'Decay', 30, { def: 127 }), fx('s.ar', 'synth', 'Amplifier', 'Release', 31, { def: 20 }),
  sw('l.bypass', 'effects', 'Leslie', 'Bypass', 79, { def: 0 }), sw('l.stop', 'effects', 'Leslie', 'Stop', 80, { def: 0 }), sw('l.fast', 'effects', 'Leslie', 'Fast', 92, { def: 0 }),
  sw('m.on', 'effects', 'Chorus / overdrive', 'On', 81, { def: 0, help: 'Overdrive for the organs, chorus for Ens and Syn' }), fx('m.level', 'effects', 'Chorus / overdrive', 'Level', 82, { def: 0 }),
  sw('r.on', 'effects', 'Delay / reverb', 'On', 83, { def: 0 }),
  fx('r.level', 'effects', 'Delay / reverb', 'Level', 84, { def: 80, format: (v) => (v < 64 ? `Delay ${64 - v}` : `Reverb ${v - 63}`), parse: (t) => { const m = /(\d+)/.exec(t), n = m && Number(m[1]); return m ? Math.max(0, Math.min(127, /^\s*d/i.test(t) ? 64 - n : /^\s*r/i.test(t) ? 63 + n : n)) : null; }, help: 'As the knob: from the middle to the left more delay, to the right more reverb' }),
  fx('k.click', 'setup', 'Setup', 'Key click', 85, { ...level(6, ['Off']), def: 3, ...FIXED }), fx('k.leakage', 'setup', 'Setup', 'Leakage', 86, { ...level(6, ['Off']), def: 3, ...FIXED, help: 'B-3 only' }),
  fx('k.vmc', 'setup', 'Setup', 'VMC depth', 87, { ...level(6, ['Off']), def: 3, ...FIXED, help: 'B-3 only. Off: all harmonics start together' }),
];
const table = openTable(ROWS);

// ------------------------------------------------------------------ on the wire a drawbar of 0-8 is 0, 16, 32 ... 112, 127
const isBar = (cc) => cc >= 12 && cc <= 27, isCc = (m) => (m[0] & 0xf0) === 0xb0;
const toWire = (m) => (isCc(m) && isBar(m[1]) ? [m[0], m[1], m[2] > 7 ? 127 : m[2] * 16] : m);
const fromWire = (m) => (isCc(m) && isBar(m[1]) ? [m[0], m[1], m[2] === 127 ? 8 : m[2] >> 4] : m);
const wires = (list) => list && list.map(toWire);
/** What the unit sets itself when the instrument type changes (from its own program). */
export function typeSet(d, was) {
  const t = table.value(d, 'type'), put = (k, v) => table.set(d, k, v);
  put('m.on', 0); if (t < ENS) for (const k of ['l.stop', 'l.fast']) put(k, 0);
  put('l.bypass', t ? 127 : 0); put('v.mode', [5, 1, 1, 1, 1, 2][t]);
  if (!t) for (const k of ['p.on', 'p.third', 'p.fast', 'p.soft']) put(k, 0);
  if (t >= ENS) put('m.level', 0); else if (was >= ENS) table.forget(d, 'm.level'); // the overdrive has a level of its own, the chorus starts at 0
  if (t === SYN) table.forget(d, 's.wave');
  return d;
}
const receive = (() => { const take = table.receiver(); return (raw, d, ctx) => { const was = table.value(d, 'type'), o = take(fromWire(raw), d, ctx); return o && isCc(raw) && raw[1] === 72 ? typeSet(o, was) : o; }; })();
for (const p of table.params) {
  const { send, set } = p; p.send = (v, ctx, d) => wires(send(v, ctx, d));
  if (p.key === 'type') p.set = (d, v) => { const was = table.value(d, 'type'), o = set(d, v) ?? d; return table.value(o, 'type') === was ? o : typeSet(o, was); };
}

// ------------------------------------------------------------------ the shared model
const S = analogTranslator({ id: ID, label: 'M-solo', table, map: {
  osc: [{ wave: { key: 's.wave', list: [[1, 'triangle'], [2, 'saw'], [4, 'square'], [8, 'pulse']] } }], mode: 'poly',
  filter: { cutoff: 's.cutoff', resonance: 's.reso', amount: 's.eg', env: ['s.fa', 's.fd'] }, amp: { env: ['s.aa', 's.ad', null, 's.ar'] },
} });
const effects = (d) => {
  const on = (k) => table.value(d, k) === 127, r = table.value(d, 'r.level') ?? 0, m = (table.value(d, 'm.level') ?? 0) / 127;
  return { ...(on('m.on') ? (table.value(d, 'type') >= ENS ? { modulation: { type: 'chorus', rate: 0.5, level: m } } : { distortion: { type: 'overdrive', level: m } }) : {}),
    ...(table.value(d, 'l.bypass') === 0 ? { rotary: { type: 'rotary', level: 1, rate: on('l.fast') ? 1 : 0.2 } } : {}),
    ...(on('r.on') ? (r < 64 ? { delay: { type: 'Delay', level: (64 - r) / 64 } } : { reverb: { type: 'Hall', level: (r - 63) / 64 } }) : {}) };
};
const toCommon = (d) => {
  const c = S.toCommon(d), t = table.value(d, 'type') ?? 0; c.effects = effects(d);
  if (t === SYN) return c;
  delete c.filter; c.name = `M-solo ${TYPES[t]}`;
  if (t === ENS) return { ...c, osc: upTo(7).filter((i) => table.value(d, `e${i}`)).map((i) => ({ on: true, wave: `rom:${CHOIR[i].startsWith('Str') ? 'Strings' : 'Choir'}`, coarse: /16/.test(CHOIR[i]) ? -12 : /4/.test(CHOIR[i]) ? 12 : 0, level: table.value(d, `e${i}`) / 8 })), amp: { level: 1, pan: 'off', env: { attack: (table.value(d, 'e.attack') ?? 0) / 127, decay: 0, sustain: 1, release: (table.value(d, 'e.release') ?? 0) / 127 } } };
  return { ...c, osc: bars(d).map((v, i) => ({ on: !!v, wave: 'sine', coarse: SEMIS[i], fine: 0, level: (v ?? 0) / 8 })), amp: { level: 1, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } } };
};
function fromCommon(c, base) {
  if (c.extra?.model === ID) return S.fromCommon(c, base);
  const osc = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), word = (re) => osc.some((o) => /^(rom|sample):/.test(o.wave || '') && re.test(o.wave));
  const organ = word(/organ|drawb|b-?3/i) || (osc.length && osc.every((o) => o.wave === 'sine')), choir = !organ && word(/string|choir|voice|vocal|ens|male/i);
  const { data: d, report: r } = S.fromCommon(organ || choir ? { ...c, osc: undefined, filter: undefined, amp: undefined } : c, base), put = (k, v) => table.set(d, k, v), clamp = (v) => Math.max(0, Math.min(127, Math.round(v * 127)));
  put('type', organ ? 0 : choir ? ENS : SYN);
  if (organ) {
    const sines = osc.filter((o) => o.wave === 'sine'); let far = !sines.length;
    const got = Array(9).fill(0); for (const o of sines) { const [off, n] = SEMIS.map((s, i) => [Math.abs(s - (o.coarse || 0)), i]).sort((a, b) => a[0] - b[0])[0]; if (off) far = true; got[n] = Math.max(got[n], Math.round(8 * Math.min(1, o.level ?? 1))); }
    if (!sines.length) got.fill(8, 0, 3);
    got.forEach((v, i) => put(`d${i}`, v)); (far ? r.approximated : r.mapped).push('Drawbars');
    if (c.filter) r.dropped.push('Filter (none for the organ)');
  } else if (choir) {
    for (let i = 0; i < 7; i++) put(`e${i}`, 0);
    for (const o of osc) { const s = /string|ens/i.test(o.wave), n = o.coarse || 0; put(`e${s ? (n < -5 ? 1 : n > 5 ? 6 : 4) : n < -5 ? 0 : n > 5 ? 5 : 3}`, Math.max(1, Math.round(8 * Math.min(1, o.level ?? 1)))); }
    if (c.amp?.env) { put('e.attack', clamp(c.amp.env.attack ?? 0)); put('e.release', clamp(c.amp.env.release ?? 0)); }
    r.approximated.push('Sampled strings and voices → string ensemble'); if (c.filter) r.dropped.push('Filter (none for the ensemble)');
  }
  for (const k of ['p.on', 'v.on', 'm.on', 'r.on', 'l.stop', 'l.fast']) put(k, 0); put('l.bypass', 127);
  for (const [k, e] of Object.entries(c.effects || {})) {
    if (!e || !((e.level ?? 0) > 0)) continue;
    const t = `${k} ${e.type || ''}`.toLowerCase(), done = (what) => { r.dropped = r.dropped.filter((x) => x !== `Effect ${e.type || k}`); r.approximated.push(what); };
    if (/rotary|leslie/.test(t)) { put('l.bypass', 0); put('l.fast', e.rate > 0.5 ? 127 : 0); done('Leslie'); }
    else if (/reverb|hall|room|plate|spring/.test(t)) { put('r.on', 127); put('r.level', 63 + Math.max(1, Math.round(64 * Math.min(1, e.level)))); done('Reverb'); }
    else if (/delay|echo/.test(t) && table.value(d, 'r.on') === 0) { put('r.on', 127); put('r.level', 64 - Math.max(1, Math.round(64 * Math.min(1, e.level)))); done('Delay'); }
    else if (organ ? /dist|drive|fuzz/.test(t) : /chor|ensemble/.test(t)) { put('m.on', 127); put('m.level', clamp(Math.min(1, e.level))); done(organ ? 'Overdrive' : 'Chorus'); }
  }
  return { data: d, report: r };
}

const PATCHES = [[0, 'Patch 1'], [1, 'Patch 2'], [2, 'Patch 3'], [127, 'Manual: the settings of the panel']];
const choose = { label: 'Select a patch...', title: 'Selects one of the three patches of the unit, or its panel. All settings are "?" then', run: async (api) => {
  const f = await api.form('Select a patch', [{ key: 'n', label: 'Patch', type: 'select', value: '0', options: PATCHES.map(([v, label]) => ({ value: String(v), label })) }], 'Select', 'Changes that you have not recorded on the unit are lost.');
  const n = f && PATCHES.find(([v]) => v === Number(f.n)); if (!n) return;
  api.send([0xc0 | chan(api.ctx), n[0]]); api.setData(table.init());
} };
const own = table.page({
  key: 'sound', page: 'Sound', icon: '♫', label: 'Sound', unit: 'M-solo', cols: 3, sections: [['play', 'Instrument'], ['organ', 'Organ'], ['strings', 'Strings'], ['synth', 'Synthesizer'], ['effects', 'Effects'], ['setup', 'Setup']].map(([key, label]) => ({ key, label })),
  layout: [...new Set(ROWS.map((r) => r.group))].map((group) => ({ group, ...(group === 'Drawbars' || group === 'Voices' ? { wide: true } : {}) })),
  note: 'RECORD on the unit keeps a sound in one of its three patches.',
  groupInfo: { Drawbars: { note: 'For B-3, Vx, Farf and Ace.' }, Voices: { note: 'For the instrument type Ens.' }, Oscillator: { note: 'For the instrument type Syn.' }, Setup: { note: 'The SYSTEM button on the unit keeps these.' } },
  actions: [choose], toCommon, fromCommon,
});
const page = { ...own, receive, sendAll: { ...own.sendAll, build: (d, ctx) => wires(own.sendAll.build(d, ctx)) } };

/** A demo unit: it takes what the page sends, as the real one. */
function simulate(ctx = { channel: 0 }) {
  const state = { data: table.init() };
  return { state, handle(m) { state.data = receive(m, state.data, ctx) ?? state.data; return m[0] === 0xf0 && m[1] !== 0x7e && m[1] !== 0x7f ? null : []; } };
}

export default {
  coverage: 'Every setting the M-solo takes over MIDI, live in both directions: instrument type, drawbars, percussion, vibrato, Leslie, effects, string ensemble, synthesizer, key click, leakage and contact depth, and the choice of its patches. Every value checked with the controller handler of its own program in an emulator, not on hardware. The unit cannot be read: a setting is "?" until it is set or moved. Not over MIDI: master tune, MIDI channels, local control and recording a patch.',
  deviceId: false, identity: false, noSysex: true, minGap: 3,
  unitSetup: [
    { name: 'MIDI receive channel', value: 'the channel on this page, 1 to 6', where: 'Setup, button PERCUSSION ON', need: 'everything.', required: true, more: 'It is 1 when the unit leaves the factory.' },
    { name: 'MIDI transmit channel', value: 'the same channel', where: 'Setup, button PERCUSSION SOFT', need: 'seeing drawbars and buttons of the unit here.' },
    { name: 'Generic control', value: '0', where: 'Setup, button PERCUSSION THIRD', need: 'seeing drawbars and buttons of the unit here.' },
  ],
  recognise: () => false, isOwn: () => false, requests: [], simulate: () => simulate(),
  objects: [page],
  midiNotes: ['Channels 1 to 6 only.', 'Program Change 0 to 2: patches 1 to 3; 127: the settings of the panel.', 'The sustain pedal (controller 64) holds the notes.', 'Controllers 120, 121 and 123 stop the sound or reset the expression.'],
  _test: { table, ROWS, toWire, fromWire, typeSet, TYPES },
};
