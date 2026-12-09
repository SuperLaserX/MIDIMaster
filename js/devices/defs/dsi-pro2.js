// Dave Smith Instruments Pro 2 (2014): a mono / paraphonic synth with four oscillators, two filters, five
// envelopes, four LFOs, sixteen mod slots, four delays and a 16-track sequencer; programs of 1024 bytes in 8 banks of
// 99. Everything here comes from its own Main OS 1.4.0.1 (a readable PIC32 image: re/sequential/pro2) through the
// generated dsi-pro2-data.js (tools/sequential/pro2_extract.mjs): each byte's NRPN, range, default and the text the
// Pro 2 shows for every value (its display routine run in unicorn); the Operation Manual 1.2 names the parameters.
// Where the manual and the OS differ (destinations 0-184 and Track 1's 0-185, the globals reply, Param Send /
// Receive's order) the OS is followed. docs/devices/dsi-pro2.md.
//
// SysEx (F0 01 2C ...): 05 bank program request, 06 edit buffer request, 0E globals request; 02 bank program <1171
// packed> a program, 03 <1171> the edit buffer, 0F <172 bytes> the globals (OS 1.4: globals 0-171 one byte each;
// sent only). Parameter changes: NRPN, program 0-1023, globals 1024-1176.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { programList } from '../generic/program-list.js';
import { DSI, packMS, unpackMS, nrpn, nameAt, setNameAt, dsiIdentity, isIdentityRequest, named } from './dsi-common.js';
import { LISTS, PROGRAM, STEP, NAME_DEFAULT } from './dsi-pro2-data.js';

export const ID = 0x2c;
export const PROGRAM_SIZE = 1024;
const NAME_AT = 378;
const NAME_LENGTH = 20;
const BANKS = Array.from({ length: 8 }, (_, b) => [b, `Bank ${b + 1}`]);
const progLabel = (b, i) => `${b + 1}-${String(i + 1).padStart(2, '0')}`;
const ch = (ctx) => ctx?.channel ?? 0;

// ------------------------------------------------------------------ parameters from the OS's tables
const valueSpec = (kind, a, b) => (kind === 'L' ? { options: LISTS[a].map((t, v) => [v, t.trim() || String(v)]) }
  : kind === 'o' ? { format: (v) => (v - a > 0 && b ? `+${v - a}` : String(v - a)) } : {});
const sectionOf = (group) => (/^(Oscillator|External|Character)/.test(group) ? 'osc'
  : /^(Filter|Amplifier|Feedback|Amp Env|Envelope)/.test(group) ? 'filter'
    : /^(LFO|Mod |Panel)/.test(group) ? 'mod' : /^Delay/.test(group) ? 'fx' : 'seq');
export const MAIN_PARAMS = PROGRAM.map(([byte, n, label, group, def, max, kind, a, b]) => {
  const spec = valueSpec(kind, a, b);
  const p = { key: `p${byte}`, label, group, offset: byte, size: 1, number: byte, nrpn: n, section: sectionOf(group), ...spec };
  if (!spec.options) Object.assign(p, { min: 0, max, control: 'knob' });
  return { ...p, get: (d) => d[byte], set: (d, v) => { d[byte] = v; } };
});

// ------------------------------------------------------------------ the sequencer steps (16 tracks x 16 steps in 16x16; tracks 9-16 are steps 17-32 of 1-8 in 32x8)
const stepAt = (t, s) => { const t8 = (t - 1) % 8, half = t > 8 ? 1 : 0; return { t8, i: 16 * half + (s - 1), value: 512 + 128 * half + 16 * t8 + (s - 1) }; };
const listOf = ([kind, a]) => (kind === 'L' ? LISTS[a] : null);
const NOTE_TEXTS = listOf(STEP.note), SLEW1_TEXTS = listOf(STEP.slew1);
export const STEP_PARAMS = [];
for (let t = 1; t <= 16; t++) {
  for (let s = 1; s <= 16; s++) {
    const { t8, i, value } = stepAt(t, s);
    const k = `t${t}s${s}`, g = 'Steps';
    STEP_PARAMS.push({ key: `${k}v`, label: `Track ${t} Step ${s}`, group: 'Step Values', offset: value, size: 1, number: value, nrpn: value, section: 'steps',
      ...(t8 === 0 ? { options: NOTE_TEXTS.map((x, v) => [v, x]) } : { min: 0, max: 254, control: 'knob', format: (v) => (v > 127 ? `+${v - 127}` : String(v - 127)) }),
      get: (d) => d[value], set: (d, v) => { d[value] = v; } });
    const slewByte = t8 === 0 ? 430 + i : value + 256;
    STEP_PARAMS.push({ key: `${k}slew`, label: `Track ${t} Step ${s} Slew`, group: 'Step Slews', offset: slewByte, size: 1, number: slewByte, nrpn: t8 === 0 ? 372 + i : slewByte, section: 'steps',
      min: 0, max: 127, control: 'knob', ...(t8 === 0 ? { format: (v) => SLEW1_TEXTS[v] ?? String(v) } : {}),
      get: (d) => d[slewByte] & 0x7f, set: (d, v) => { d[slewByte] = (d[slewByte] & 0x80) | (v & 0x7f); } });
    const tieByte = value + 256;
    STEP_PARAMS.push({ key: `${k}tie`, label: `Track ${t} Step ${s} Tie`, group: 'Step Ties', offset: tieByte, size: 1, number: tieByte, nrpn: tieByte, bitByte: tieByte, section: 'steps',
      options: [[0, 'Off'], [1, 'Tie']], get: (d) => (d[tieByte] >> 7) & 1, set: (d, v) => { d[tieByte] = (d[tieByte] & 0x7f) | (v ? 0x80 : 0); } });
    const onByte = 478 + t8 + 8 * Math.floor(i / 8), bit = i % 8;
    STEP_PARAMS.push({ key: `${k}on`, label: `Track ${t} Step ${s} On`, group: 'Step On / Rest', offset: onByte, size: 1, number: onByte, nrpn: onByte - 74, bitByte: onByte, section: 'steps',
      options: [[0, 'Rest'], [1, 'On']], get: (d) => (d[onByte] >> bit) & 1, set: (d, v) => { d[onByte] = v ? d[onByte] | (1 << bit) : d[onByte] & ~(1 << bit); } });
  }
}
export const PARAMS = [...MAIN_PARAMS, ...STEP_PARAMS];
const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filters & Envelopes' }, { key: 'mod', label: 'Modulation' }, { key: 'fx', label: 'Delays' },
  { key: 'seq', label: 'Keys, Arp & Sequencer' }, { key: 'steps', label: 'Steps' }];

// ------------------------------------------------------------------ globals: the reply holds 0-171; the user's 26 shown
const G = (texts) => named(texts);
const GLOBAL_ROWS = [
  [0, 'transpose', 'Master Transpose', 'Tuning', [0, 24, (v) => (v === 12 ? '0' : v > 12 ? `+${v - 12}` : String(v - 12))]],
  [1, 'fine', 'Master Fine Tune', 'Tuning', [0, 100, (v) => (v === 50 ? '0' : v > 50 ? `+${v - 50}` : String(v - 50))]],
  [2, 'channel', 'MIDI Channel', 'MIDI', [[0, 'All'], ...Array.from({ length: 16 }, (_, c) => [c + 1, String(c + 1)])]],
  [3, 'clock', 'MIDI Clock', 'MIDI', G(['Off', 'Master', 'Slave', 'Slave Thru', 'Slave No S/S'])],
  [4, 'clockCable', 'MIDI Clock Cable', 'MIDI', G(['MIDI Port', 'USB', 'MIDI Port 2', 'MIDI Port 1+2'])],
  [5, 'paramSend', 'MIDI Param Send', 'MIDI', G(['Off', 'CC', 'NRPN'])], [6, 'paramRecv', 'MIDI Param Receive', 'MIDI', G(['Off', 'CC', 'NRPN'])],
  [7, 'ctrl', 'MIDI Control Enable', 'MIDI', G(['Off', 'On'])], [8, 'sysex', 'MIDI SysEx Enable', 'MIDI', G(['Off', 'On'])],
  [9, 'sysexCable', 'MIDI SysEx Cable', 'MIDI', G(['None', 'MIDI Port', 'USB'])], [10, 'midiOut', 'MIDI Out Select', 'MIDI', G(['Off', 'MIDI', 'USB', 'MIDI+USB'])],
  [11, 'port2', 'MIDI Port 2 Thru / Out', 'MIDI', G(['Out', 'Thru'])], [12, 'local', 'Local Control', 'Global', G(['Off', 'On'])],
  [13, 'mono', 'Mono / Stereo', 'Global', G(['Stereo', 'Mono'])], [14, 'potMode', 'Pot Mode', 'Global', G(['Relative', 'Passthru', 'Jump'])],
  [15, 'sustainPol', 'Sustain Footswitch Polarity', 'Pedals', G(['Normal', 'Reversed'])], [16, 'sustainFn', 'Sustain Footswitch', 'Pedals', G(['Sustain', 'Arp Hold On/Off', 'Seq Start/Stop'])],
  [17, 'pedal', 'Pedal Function', 'Pedals', G(['Breath Control; MIDI CC#2', 'Foot Controller; MIDI CC#4', 'Expression; MIDI CC#11', 'Master Volume', 'Filter 1+2: Full Range', 'Filter 1+2: Half Range'])],
  [18, 'pedalPol', 'Pedal Polarity', 'Pedals', G(['Normal', 'Reversed'])], [19, 'at', 'Aftertouch Enable', 'Keyboard', G(['Off', 'On'])],
  [20, 'atCurve', 'Aftertouch Curve', 'Keyboard', G(['Curve 1', 'Curve 2', 'Curve 3', 'Curve 4'])], [21, 'velCurve', 'Velocity Curve', 'Keyboard', G(['Curve 1', 'Curve 2', 'Curve 3', 'Curve 4'])],
  [39, 'screenSaver', 'Screen Saver', 'Global', G(['Off', 'On'])], [40, 'arpNotes', 'MIDI Arp Notes', 'MIDI', G(['Off', 'On'])], [41, 'progSend', 'MIDI Program Send', 'MIDI', G(['Off', 'On'])],
  [42, 'scale', 'Alt. Tuning Scale', 'Tuning', Array.from({ length: 17 }, (_, v) => [v, `${v + 1}.`]), 'Set on the Pro 2 (no NRPN).'],
];
const GLOBAL_NRPN = (i) => (i <= 21 ? 1024 + i : i >= 39 && i <= 41 ? 1135 + i : null);
export const GLOBALS = GLOBAL_ROWS.map(([i, key, label, group, spec, help]) => {
  const p = { key, label, group, offset: i, size: 1, number: i, nrpn: GLOBAL_NRPN(i), ...(help ? { help } : {}), ...(GLOBAL_NRPN(i) == null ? { readOnly: true } : {}) };
  const q = Array.isArray(spec[0]) ? { ...p, options: spec } : { ...p, min: spec[0], max: spec[1], control: 'knob', format: spec[2] };
  return { ...q, get: (d) => d[i], set: (d, v) => { d[i] = v; } };
});
const GLOBAL_COUNT = 172;

// ------------------------------------------------------------------ messages
const IDENT = dsiIdentity([ID], 'Pro 2');
const first = (d) => (d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE));
export const requestProgram = (bank, prog) => [0xf0, DSI, ID, 0x05, bank & 7, prog & 0x7f, 0xf7];
export const requestEdit = () => [0xf0, DSI, ID, 0x06, 0xf7];
export const requestGlobals = () => [0xf0, DSI, ID, 0x0e, 0xf7];
export const programFrame = (d, bank, prog) => [0xf0, DSI, ID, 0x02, bank & 7, prog & 0x7f, ...packMS(first(d)), 0xf7];
export const editFrame = (d) => [0xf0, DSI, ID, 0x03, ...packMS(first(d)), 0xf7];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 6 + 1171 + 1;
export const isEdit = (raw) => ours(raw) && raw[3] === 0x03 && raw.length === 4 + 1171 + 1;
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && raw.length >= 4 + 43 + 1;
export function decodeProgram(raw) {
  if (isProgram(raw)) return { bank: raw[4], prog: raw[5], data: unpackMS(raw.slice(6, -1), PROGRAM_SIZE) };
  if (isEdit(raw)) return { data: unpackMS(raw.slice(4, -1), PROGRAM_SIZE) };
  throw new Error('Not a Pro 2 program message.');
}
export const decodeGlobals = (raw) => { const d = new Uint8Array(GLOBAL_COUNT); d.set(raw.slice(4, Math.min(raw.length - 1, 4 + GLOBAL_COUNT))); return d; };
export const nameOf = (d) => nameAt(d, NAME_AT).padEnd(16).slice(0, NAME_LENGTH).trimEnd() + String.fromCharCode(...Array.from(d.subarray(NAME_AT + 16, NAME_AT + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setName(d, text) {
  const t = String(text).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[NAME_AT + i] = c >= 32 && c < 127 ? c : 32; }
  return d;
}
const fullName = (d) => String.fromCharCode(...Array.from(d.subarray(NAME_AT, NAME_AT + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();

/** The OS's Basic Program: every byte's default from its descriptor table. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const [byte, , , , def] of PROGRAM) d[byte] = def;
  d.set(STEP.defaults, 430);
  setName(d, NAME_DEFAULT);
  return d;
}

// ------------------------------------------------------------------ translator (family "dsi-pro2")
const FAMILY = 'dsi-pro2';
const BY = (label, group) => MAIN_PARAMS.find((p) => p.label === label && p.group === group);
const u = (n, max) => Math.round((n / max) * 1000) / 1000;
function toCommon(d) {
  const v = (label, group) => BY(label, group)?.get(d) ?? 0;
  const osc = [1, 2, 3, 4].map((n) => ({ n, shape: v('Shape', `Oscillator ${n}`), level: v('Level', `Oscillator ${n}`) })).filter((o) => o.shape && o.level)
    .map((o) => ({ wave: [null, 'saw', 'saw', 'pulse', 'triangle', 'sine'][o.shape] || (o.shape >= 30 ? 'noise' : 'wavetable'), level: u(o.level, 127),
      semitone: v('Pitch', `Oscillator ${o.n}`) - 24, cents: v('Fine Tune', `Oscillator ${o.n}`) - 50 }));
  const env = (g) => ({ attack: u(v('Attack', g), 127), decay: u(v('Decay', g), 127), sustain: u(v('Sustain', g), 127), release: u(v('Release', g), 127) });
  return {
    model: COMMON_MODEL, kind: 'patch', name: fullName(d),
    voice: { mode: v('Key Assign', 'Keyboard') === 3 ? 'poly' : 'mono' }, osc,
    filter: { type: 'lpf', cutoff: u(v('Frequency', 'Filter 1'), 164), resonance: u(v('Resonance', 'Filter 1'), 127), envDepth: (v('Amount', 'Filter 1 Envelope') - 127) / 127, env: env('Filter 1 Envelope') },
    amp: { level: u(v('Program Volume', 'Amplifier'), 127), env: env('Amp Envelope') },
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (label, group, x, what) => { const p = BY(label, group); if (!p || !Number.isFinite(x)) return; const max = p.options ? p.options.length - 1 : p.max; p.set(d, Math.max(0, Math.min(max, Math.round(x)))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  const oscs = (c.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise').slice(0, 4);
  [1, 2, 3, 4].forEach((n, i) => {
    const o = oscs[i];
    if (!o) { set('Level', `Oscillator ${n}`, 0); return; }
    set('Shape', `Oscillator ${n}`, { saw: 1, pulse: 3, square: 3, triangle: 4, sine: 5 }[o.wave] ?? 1, `oscillator ${n}`);
    set('Level', `Oscillator ${n}`, (o.level ?? 1) * 127);
    if (o.semitone != null) set('Pitch', `Oscillator ${n}`, 24 + o.semitone);
    if (o.cents != null) set('Fine Tune', `Oscillator ${n}`, 50 + o.cents);
  });
  const f = c.filter || {};
  set('Frequency', 'Filter 1', (f.cutoff ?? 1) * 164, 'cutoff'); set('Resonance', 'Filter 1', (f.resonance ?? 0) * 127, 'resonance');
  if (f.envDepth != null) set('Amount', 'Filter 1 Envelope', 127 + f.envDepth * 127, 'filter envelope depth');
  for (const [g, e, w] of [['Filter 1 Envelope', f.env, 'filter'], ['Amp Envelope', c.amp?.env, 'amp']]) if (e) for (const s of ['Attack', 'Decay', 'Sustain', 'Release']) if (e[s.toLowerCase()] != null) set(s, g, e[s.toLowerCase()] * 127, `${w} ${s.toLowerCase()}`);
  if (c.amp?.level != null) set('Program Volume', 'Amplifier', c.amp.level * 127, 'level');
  if (c.voice?.mode === 'poly') { set('Key Assign', 'Keyboard', 3); r.approximated.push('poly -> paraphonic'); }
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { edit: initProgram(), slots: new Map(), globals: new Uint8Array(GLOBAL_COUNT) };
  for (const [i, , , , spec] of GLOBAL_ROWS) st.globals[i] = Array.isArray(spec[0]) ? spec[0][0] : Math.round(((spec[0] + spec[1]) / 2));
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || (() => { const d = initProgram(); setName(d, `Program ${progLabel(b, p)}`); return d; })();
  return {
    state: st,
    handle(b) {
      if (isIdentityRequest(b)) return [IDENT.reply(0x7f, ID, 1, 4, 1)];
      if (!ours(b)) return null;
      if (b[3] === 0x05) return [programFrame(slot(b[4], b[5]), b[4], b[5])];
      if (b[3] === 0x06) return [editFrame(st.edit)];
      if (b[3] === 0x0e) return [[0xf0, DSI, ID, 0x0f, ...Array.from(st.globals, (x) => x & 0x7f), 0xf7]];
      if (isProgram(b)) { const { bank, prog, data } = decodeProgram(b); st.slots.set(`${bank}:${prog}`, data); }
      if (isEdit(b)) st.edit = decodeProgram(b).data;
      return null;
    },
  };
}

const LAYOUT = ['Oscillator 1', 'Oscillator 2', 'Oscillator 3', 'Oscillator 4', 'Oscillators', 'External Input', 'Character', 'Filters', 'Filter 1', 'Filter 2',
  'Amplifier', 'Feedback', 'Filter 1 Envelope', 'Filter 2 Envelope', 'Amp Envelope', 'Envelope 4', 'Envelope 5', 'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4',
  ...Array.from({ length: 16 }, (_, k) => `Mod ${k + 1}`), 'Panel Modulation', 'Delay 1', 'Delay 2', 'Delay 3', 'Delay 4', 'Delays', 'Keyboard', 'Arpeggiator', 'Clock',
  'Sequencer', 'Sequencer Tracks'].map((group) => ({ group })).concat(['Step Values', 'Step On / Rest', 'Step Ties', 'Step Slews'].map((group) => ({ group, wide: true })));
const lanes = (kind) => ({
  wide: true,
  pattern: ({ params }) => ({
    length: 16, stepLabel: (i) => String(i + 1),
    lanes: Array.from({ length: 16 }, (_, k) => {
      const t = k + 1, ps = Array.from({ length: 16 }, (__, s) => params.find((p) => p.key === `t${t}s${s + 1}${kind}`));
      return kind === 'v' ? { label: `Track ${t}`, kind: 'bar', min: 0, max: (t - 1) % 8 ? 254 : 255, zero: (t - 1) % 8 ? 127 : 0, steps: ps }
        : kind === 'slew' ? { label: `Track ${t}`, kind: 'bar', min: 0, max: 127, zero: 0, steps: ps }
          : { label: `Track ${t}`, kind: 'bar', min: 0, max: 1, zero: 0, names: kind === 'on' ? { 0: 'Rest', 1: 'On' } : { 0: '-', 1: 'Tie' }, steps: ps };
    }),
  }),
});

export default {
  simulate,
  coverage: 'Edits the Pro 2 programs: every named byte of the 1024 with the values, ranges and texts of its own OS 1.4 (oscillators, filters, envelopes, LFOs, the 16 mod slots, delays, keyboard, arpeggiator, the 16-track sequencer with its values, rests, ties and slews as step grids, the 20-character name), live by NRPN; reads and stores the 792 programs; the user globals; keeps them in the Branch Library.',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity: IDENT.identity,
  describeIdentity: IDENT.describeIdentity,
  minGap: 15,
  recognise: (raw) => isProgram(raw) || isEdit(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID,
  isRequest: (raw) => ours(raw) && [0x05, 0x06, 0x0e].includes(raw[3]),
  describe: (raw) => {
    if (!ours(raw)) return null;
    if (isProgram(raw)) return `Pro 2 program ${progLabel(raw[4], raw[5])} ${fullName(decodeProgram(raw).data)}`;
    if (isEdit(raw)) return `Pro 2 edit buffer ${fullName(decodeProgram(raw).data)}`;
    return { 0x05: 'Pro 2 program request', 0x06: 'Pro 2 edit buffer request', 0x0e: 'Pro 2 globals request', 0x0f: 'Pro 2 globals' }[raw[3]] ?? null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: fullName(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT, sections: SECTIONS,
      name: fullName,
      nameField: { length: NAME_LENGTH, help: '20 characters, ASCII 32-126', get: fullName, set: (d, t) => setName(Uint8Array.from(d), t),
        send: (d, ctx) => Array.from({ length: NAME_LENGTH }, (_, i) => nrpn(ch(ctx), 480 + i, d[NAME_AT + i])).flat() },
      request: () => requestEdit(), match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => (p.nrpn == null ? null : nrpn(ch(ctx), p.nrpn, p.bitByte != null ? data[p.bitByte] : p.group === 'Step Slews' ? data[p.offset] : v)),
      sendAll: { label: 'Send to the edit buffer', build: (data) => editFrame(data) },
      toSyx: (data) => editFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m) || isEdit(m)) return decodeProgram(m).data; return null; },
      groupInfo: { 'Step Values': lanes('v'), 'Step On / Rest': lanes('on'), 'Step Ties': lanes('tie'), 'Step Slews': lanes('slew'),
        'Sequencer Tracks': { note: 'In 32x8 (Length), tracks 9-16 are steps 17-32 of tracks 1-8.' } },
      slots: {
        label: 'Programs', banks: BANKS, count: 99, slotLabel: progLabel, needs: 'reply',
        fetch: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => decodeProgram(raw).data),
        fetchName: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => fullName(decodeProgram(raw).data)),
        store: (b, i, ctx, data) => programFrame(data, b, i),
        recall: (b, i, ctx) => [[0xb0 | (ch(ctx) & 15), 0x20, b], [0xc0 | (ch(ctx) & 15), i]],
        writable: () => true,
        note: () => 'Edit reads a program; Store writes the editor\'s program into the slot; Play selects it (bank select CC 32, then the program change). Banks 1-4 are user, 5-8 factory on the unit.',
      },
      toCommon, fromCommon,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: () => simulate().state.globals, params: GLOBALS, cols: 2,
      name: () => '',
      request: () => requestGlobals(), match: isGlobals, decode: decodeGlobals,
      sendParam: (p, v, data, ctx) => (p.nrpn != null ? nrpn(ch(ctx), p.nrpn, v) : null),
      warning: () => 'The Pro 2 sends its globals on request and takes them as NRPN changes: each change here is sent as one.',
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: () => requestEdit(), needs: 'reply' },
    { label: 'Globals', bytes: () => requestGlobals(), needs: 'reply' },
  ],
  fullDump: [
    ...BANKS.flatMap(([b, label]) => Array.from({ length: 99 }, (_, i) => ({ label: `Program ${progLabel(b, i)}`, bytes: () => requestProgram(b, i), expect: 1, timeout: 3000, seconds: 0.2,
      accept: (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, ...(i === 0 ? { entry: label } : {}) }))),
    { label: 'Globals', bytes: () => requestGlobals(), expect: 1, timeout: 3000, seconds: 0.1, accept: isGlobals },
  ],
};

export const _test = { PROGRAM, STEP, stepAt, simulate, toCommon, fromCommon, GLOBAL_ROWS };
