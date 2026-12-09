// Dave Smith Instruments Prophet 12 (2013; keyboard and desktop module): a 12-voice hybrid polysynth with two layers
// (A / B: Stack or Split), four oscillators per voice with wave morphing, a lowpass and a highpass filter, four
// envelopes, four LFOs, sixteen mod slots, four delays, unison, an arpeggiator with locked notes; programs of 1024
// bytes (layer A's 512 then layer B's) in 8 banks of 99. Everything comes from its own Main OS 1.4.2.3 (a readable
// PIC32 image: re/sequential/prophet12) through the generated dsi-prophet12-data.js (tools/sequential/p12_extract.mjs):
// each byte's NRPN, range, default and the text the Prophet 12 shows for each value; the Operation Manual 1.0 names
// the parameters (where it differs, e.g. the name's NRPNs, BPM, the destinations 0-104, the OS is followed).
// docs/devices/dsi-prophet12.md.
//
// SysEx (F0 01 2A ...): 05 bank program request, 06 edit buffer request, 0E globals request; 02 bank program <1171
// packed>, 03 <1171> the edit buffer, 0F <26 bytes> the globals (OS 1.4: globals 0-20 and 30-34 one byte each).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { DSI, packMS, unpackMS, nrpn, dsiIdentity, isIdentityRequest, named } from './dsi-common.js';
import { LISTS, PROGRAM, NAME_DEFAULT } from './dsi-prophet12-data.js';

export const ID = 0x2a;
export const PROGRAM_SIZE = 1024;
const NAME_AT = 402;
const NAME_LENGTH = 20;
const NAME_NRPN = 483;
const A_ONLY = [424, 425];
const BANKS = Array.from({ length: 8 }, (_, b) => [b, `Bank ${b + 1}`]);
const progLabel = (b, i) => `${b + 1}-${String(i + 1).padStart(2, '0')}`;
const ch = (ctx) => ctx?.channel ?? 0;

const valueSpec = (kind, a, b) => (kind === 'L' ? { options: LISTS[a].map((t, v) => [v, t.trim() || String(v)]) }
  : kind === 'o' ? { format: (v) => (v - a > 0 && b ? `+${v - a}` : String(v - a)) } : {});
const sectionOf = (group) => (/^(Oscillator|Character)/.test(group) ? 'osc'
  : /^(Lowpass|Highpass|Amplifier|Feedback|Filter Env|Amp Env|Envelope)/.test(group) ? 'filter'
    : /^(LFO|Mod |Panel)/.test(group) ? 'mod' : /^Delay/.test(group) ? 'fx' : group === 'Program' ? undefined : 'arp');
function layerParams(layer) {
  return PROGRAM.filter(([byte]) => !(layer && A_ONLY.includes(byte))).map(([byte, n, label, group, , max, kind, a, b]) => {
    const offset = 512 * layer + byte, sec = sectionOf(group);
    const spec = valueSpec(kind, a, b);
    const p = { key: `${layer ? 'b' : 'a'}${byte}`, label, group: group === 'Arp Lock Notes' && layer ? 'Arp Lock Notes (B)' : group, offset, size: 1, number: offset,
      nrpn: n == null ? null : n + 512 * layer, ...(sec ? { section: `${layer ? 'b' : 'a'}${sec}` } : {}), ...spec };
    if (!spec.options) Object.assign(p, { min: 0, max, control: 'knob' });
    return { ...p, get: (d) => d[offset], set: (d, v) => { d[offset] = v; } };
  });
}
export const PARAMS = [...layerParams(0), ...layerParams(1)];
const SECTIONS = ['a', 'b'].flatMap((l) => [['osc', 'Oscillators'], ['filter', 'Filters & Envelopes'], ['mod', 'Modulation'], ['fx', 'Delays'], ['arp', 'Unison & Arp']]
  .map(([k, label]) => ({ key: `${l}${k}`, label: `${l.toUpperCase()} ${label}` })));

// ------------------------------------------------------------------ globals: the reply holds 0-20 and 30-34
const G = (t) => named(t);
const PEDAL = G(['Breath Control; MIDI CC#2', 'Foot Controller; MIDI CC#4', 'Expression; MIDI CC#11', 'Master Volume', 'Lowpass Filter: Full Range', 'Lowpass Filter: Half Range']);
const GLOBAL_ROWS = [
  [0, 'transpose', 'Master Transpose', 'Tuning', [0, 24, (v) => (v === 12 ? '0' : v > 12 ? `+${v - 12}` : String(v - 12))]],
  [1, 'fine', 'Master Fine Tune', 'Tuning', [0, 100, (v) => (v === 50 ? '0' : v > 50 ? `+${v - 50}` : String(v - 50))]],
  [2, 'channel', 'MIDI Channel', 'MIDI', [[0, 'All'], ...Array.from({ length: 16 }, (_, c) => [c + 1, String(c + 1)])]],
  [3, 'clock', 'MIDI Clock', 'MIDI', G(['Off', 'Master', 'Slave', 'Slave Thru'])], [4, 'clockCable', 'MIDI Clock Cable', 'MIDI', G(['MIDI Port', 'USB'])],
  [5, 'paramSend', 'MIDI Param Send', 'MIDI', G(['Off', 'CC', 'NRPN'])], [6, 'paramRecv', 'MIDI Param Receive', 'MIDI', G(['Off', 'CC', 'NRPN'])],
  [7, 'ctrl', 'MIDI Control Enable', 'MIDI', G(['Off', 'On'])], [8, 'sysex', 'MIDI SysEx Enable', 'MIDI', G(['Off', 'On'])],
  [9, 'sysexCable', 'MIDI SysEx Cable', 'MIDI', G(['None', 'MIDI Port', 'USB'])], [10, 'midiOut', 'MIDI Out Select', 'MIDI', G(['Off', 'MIDI', 'USB', 'MIDI+USB'])],
  [11, 'local', 'Local Control', 'Global', G(['Off', 'On'])], [12, 'mono', 'Mono / Stereo', 'Global', G(['Stereo', 'Mono'])],
  [13, 'potMode', 'Pot Mode', 'Global', G(['Relative', 'Passthru', 'Jump'])], [14, 'sustainPol', 'Sustain Footswitch', 'Pedals', G(['Normally Open', 'Normally Closed'])],
  [15, 'sustainFn', 'Sustain Function', 'Pedals', G(['Sustain', 'Arp Hold On/Off'])], [16, 'pedal1', 'Pedal 1 Function', 'Pedals', PEDAL], [17, 'pedal2', 'Pedal 2 Function', 'Pedals', PEDAL],
  [18, 'at', 'Aftertouch Enable', 'Keyboard', G(['Off', 'On'])], [19, 'atCurve', 'Aftertouch Curve', 'Keyboard', G(['Curve 1', 'Curve 2', 'Curve 3', 'Curve 4'])],
  [20, 'velCurve', 'Velocity Curve', 'Keyboard', G(['Curve 1', 'Curve 2', 'Curve 3', 'Curve 4'])],
  [21, 'multi', 'MIDI Multi Mode', 'MIDI', G(['Off', 'On'])], [22, 'screenSaver', 'Screen Saver', 'Global', G(['Off', 'On'])],
  [23, 'arpNotes', 'MIDI Arp Notes', 'MIDI', G(['Off', 'On'])], [24, 'progSend', 'MIDI Program Send', 'MIDI', G(['Off', 'On'])],
  [25, 'scale', 'Alt. Tuning Scale', 'Tuning', Array.from({ length: 17 }, (_, v) => [v, `${v + 1}.`])],
];
/** Reply position -> the OS's global: 0-20, then 30-34 (NRPN 1024-1044, 1045-1049). */
export const GLOBALS = GLOBAL_ROWS.map(([i, key, label, group, spec]) => {
  const p = { key, label, group, offset: i, size: 1, number: i, nrpn: 1024 + i };
  const q = Array.isArray(spec[0]) ? { ...p, options: spec } : { ...p, min: spec[0], max: spec[1], control: 'knob', format: spec[2] };
  return { ...q, get: (d) => d[i], set: (d, v) => { d[i] = v; } };
});
const GLOBAL_COUNT = 26;

// ------------------------------------------------------------------ messages
const IDENT = dsiIdentity([ID], 'Prophet 12');
const first = (d) => (d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE));
export const requestProgram = (bank, prog) => [0xf0, DSI, ID, 0x05, bank & 7, prog & 0x7f, 0xf7];
export const requestEdit = () => [0xf0, DSI, ID, 0x06, 0xf7];
export const requestGlobals = () => [0xf0, DSI, ID, 0x0e, 0xf7];
export const programFrame = (d, bank, prog) => [0xf0, DSI, ID, 0x02, bank & 7, prog & 0x7f, ...packMS(first(d)), 0xf7];
export const editFrame = (d) => [0xf0, DSI, ID, 0x03, ...packMS(first(d)), 0xf7];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 6 + 1171 + 1;
export const isEdit = (raw) => ours(raw) && raw[3] === 0x03 && raw.length === 4 + 1171 + 1;
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && raw.length >= 4 + GLOBAL_COUNT + 1;
export function decodeProgram(raw) {
  if (isProgram(raw)) return { bank: raw[4], prog: raw[5], data: unpackMS(raw.slice(6, -1), PROGRAM_SIZE) };
  if (isEdit(raw)) return { data: unpackMS(raw.slice(4, -1), PROGRAM_SIZE) };
  throw new Error('Not a Prophet 12 program message.');
}
export const decodeGlobals = (raw) => Uint8Array.from(raw.slice(4, 4 + GLOBAL_COUNT));
const nameIn = (d, layer) => String.fromCharCode(...Array.from(d.subarray(512 * layer + NAME_AT, 512 * layer + NAME_AT + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setName(d, text, layer = 0) {
  const t = String(text).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[512 * layer + NAME_AT + i] = c >= 32 && c < 127 ? c : 32; }
  return d;
}
export const nameOf = (d) => nameIn(d, 0);

/** The OS's Basic Program: each byte's default from its descriptor table, in both layers. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const layer of [0, 1]) for (const [byte, , , , def] of PROGRAM) d[512 * layer + byte] = def;
  setName(d, NAME_DEFAULT, 0); setName(d, NAME_DEFAULT, 1);
  return d;
}

// ------------------------------------------------------------------ translator (family "dsi-prophet12"): layer A
const FAMILY = 'dsi-prophet12';
const BY = (label, group) => PARAMS.find((p) => p.label === label && p.group === group && p.offset < 512);
const u = (n, max) => Math.round((n / max) * 1000) / 1000;
function toCommon(d) {
  const v = (label, group) => BY(label, group)?.get(d) ?? 0;
  const osc = [1, 2, 3, 4].map((n) => ({ n, shape: v('Shape', `Oscillator ${n}`), level: v('Level', `Oscillator ${n}`) })).filter((o) => o.shape && o.level)
    .map((o) => ({ wave: [null, 'saw', 'pulse', 'triangle', 'sine'][o.shape] || (o.shape >= 17 ? 'noise' : 'wavetable'), level: u(o.level, 127),
      semitone: v('Pitch', `Oscillator ${o.n}`) - 24, cents: v('Fine Tune', `Oscillator ${o.n}`) - 50 }));
  const env = (g) => ({ attack: u(v('Attack', g), 127), decay: u(v('Decay', g), 127), sustain: u(v('Sustain', g), 127), release: u(v('Release', g), 127) });
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: v('Unison', 'Unison') ? 'mono' : 'poly' }, osc,
    filter: { type: 'lpf', slope: v('Poles', 'Lowpass Filter') ? 24 : 12, cutoff: u(v('Frequency', 'Lowpass Filter'), 164), resonance: u(v('Resonance', 'Lowpass Filter'), 127),
      envDepth: (v('Amount', 'Filter Envelope') - 127) / 127, env: env('Filter Envelope') },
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
    set('Shape', `Oscillator ${n}`, { saw: 1, pulse: 2, square: 2, triangle: 3, sine: 4 }[o.wave] ?? 1, `oscillator ${n}`);
    set('Level', `Oscillator ${n}`, (o.level ?? 1) * 127);
    if (o.semitone != null) set('Pitch', `Oscillator ${n}`, 24 + o.semitone);
    if (o.cents != null) set('Fine Tune', `Oscillator ${n}`, 50 + o.cents);
  });
  const f = c.filter || {};
  set('Frequency', 'Lowpass Filter', (f.cutoff ?? 1) * 164, 'cutoff'); set('Resonance', 'Lowpass Filter', (f.resonance ?? 0) * 127, 'resonance');
  if (f.slope) set('Poles', 'Lowpass Filter', f.slope >= 24 ? 1 : 0);
  if (f.envDepth != null) set('Amount', 'Filter Envelope', 127 + f.envDepth * 127, 'filter envelope depth');
  for (const [g, e, w] of [['Filter Envelope', f.env, 'filter'], ['Amp Envelope', c.amp?.env, 'amp']]) if (e) for (const s of ['Attack', 'Decay', 'Sustain', 'Release']) if (e[s.toLowerCase()] != null) set(s, g, e[s.toLowerCase()] * 127, `${w} ${s.toLowerCase()}`);
  if (c.amp?.level != null) set('Program Volume', 'Amplifier', c.amp.level * 127, 'level');
  if (c.voice?.mode === 'mono') { set('Unison', 'Unison', 1); r.mapped.push('mono (unison)'); }
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { edit: initProgram(), slots: new Map(), globals: Uint8Array.from(GLOBAL_ROWS, ([, , , , spec]) => (Array.isArray(spec[0]) ? spec[0][0] : Math.round((spec[0] + spec[1]) / 2))) };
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

const GROUPS = ['Program', 'Oscillator 1', 'Oscillator 2', 'Oscillator 3', 'Oscillator 4', 'Oscillators', 'Character', 'Lowpass Filter', 'Highpass Filter', 'Amplifier', 'Feedback',
  'Filter Envelope', 'Amp Envelope', 'Envelope 3', 'Envelope 4', 'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4', ...Array.from({ length: 16 }, (_, k) => `Mod ${k + 1}`), 'Panel Modulation',
  'Delay 1', 'Delay 2', 'Delay 3', 'Delay 4', 'Unison', 'Arpeggiator'];
const lockNotes = (suffix) => ({
  wide: true,
  pattern: ({ params }) => ({
    length: 32, stepLabel: (i) => String(i + 1),
    lanes: [['Note', 'Note', 255], ['Velocity', 'Velocity', 127]].map(([label, kind, max]) => ({
      label, kind: 'bar', min: 0, max, zero: 0,
      steps: Array.from({ length: 32 }, (_, s) => params.find((p) => p.group === `Arp Lock Notes${suffix}` && p.label === `${kind} ${s + 1}`)),
    })),
  }),
});
const nameBox = (label, layer) => ({
  label, length: NAME_LENGTH, help: '20 characters, ASCII 32-126', get: (d) => nameIn(d, layer), set: (d, t) => setName(Uint8Array.from(d), t, layer),
  send: (d, ctx) => Array.from({ length: NAME_LENGTH }, (_, i) => nrpn(ch(ctx), NAME_NRPN + 512 * layer + i, d[512 * layer + NAME_AT + i])).flat(),
});

export default {
  simulate,
  coverage: 'Edits the Prophet 12 programs: both layers, every named byte of the 1024 with the values, ranges and texts of its own OS 1.4.2.3 (oscillators, filters, four envelopes, LFOs, the 16 mod slots, delays, unison, arpeggiator and its locked notes as a step grid, the names), live by NRPN; reads and stores the 792 programs; the globals; keeps them in the Branch Library.',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity: IDENT.identity,
  describeIdentity: IDENT.describeIdentity,
  minGap: 15,
  recognise: (raw) => isProgram(raw) || isEdit(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID,
  isRequest: (raw) => ours(raw) && [0x05, 0x06, 0x0e].includes(raw[3]),
  describe: (raw) => {
    if (!ours(raw)) return null;
    if (isProgram(raw)) return `Prophet 12 program ${progLabel(raw[4], raw[5])} ${nameOf(decodeProgram(raw).data)}`;
    if (isEdit(raw)) return `Prophet 12 edit buffer ${nameOf(decodeProgram(raw).data)}`;
    return { 0x05: 'Prophet 12 program request', 0x06: 'Prophet 12 edit buffer request', 0x0e: 'Prophet 12 globals request', 0x0f: 'Prophet 12 globals' }[raw[3]] ?? null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, sections: SECTIONS,
      layout: GROUPS.map((group) => ({ group })).concat(['Arp Lock Notes', 'Arp Lock Notes (B)'].map((group) => ({ group, wide: true }))),
      name: nameOf,
      nameField: [nameBox('Name', 0), nameBox('Layer B name', 1)],
      request: () => requestEdit(), match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => (p.nrpn == null ? null : nrpn(ch(ctx), p.nrpn, v)),
      sendAll: { label: 'Send to the edit buffer', build: (data) => editFrame(data) },
      toSyx: (data) => editFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m) || isEdit(m)) return decodeProgram(m).data; return null; },
      groupInfo: { 'Arp Lock Notes': lockNotes(''), 'Arp Lock Notes (B)': lockNotes(' (B)'), Program: { note: 'Layer B plays in Stack and Split (A / B Mode).' } },
      slots: {
        label: 'Programs', banks: BANKS, count: 99, slotLabel: progLabel, needs: 'reply',
        fetch: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => decodeProgram(raw).data),
        fetchName: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => nameOf(decodeProgram(raw).data)),
        store: (b, i, ctx, data) => programFrame(data, b, i),
        recall: (b, i, ctx) => [[0xb0 | (ch(ctx) & 15), 0x20, b], [0xc0 | (ch(ctx) & 15), i]],
        writable: () => true,
        note: () => 'Edit reads a program; Store writes the editor\'s program into the slot; Play selects it (bank select CC 32, then the program change).',
      },
      toCommon, fromCommon,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: () => simulate().state.globals, params: GLOBALS, cols: 2,
      name: () => '',
      request: () => requestGlobals(), match: isGlobals, decode: decodeGlobals,
      sendParam: (p, v, data, ctx) => nrpn(ch(ctx), p.nrpn, v),
      warning: () => 'The Prophet 12 sends its globals on request and takes them as NRPN changes: each change here is sent as one.',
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

export const _test = { A_ONLY, GLOBAL_ROWS, simulate, toCommon, fromCommon };
