// Dave Smith Instruments Mopho (2008; the Mopho Keyboard, SE and x4 share the format): one analog voice of the
// Prophet '08 with sub-oscillators and an audio input, 3 banks of 128 programs, a 4-track 16-step sequencer. From the
// Mopho Operation Manual 1.2's MIDI implementation and the 1.4 addendum (re/sequential/mopho/docs). The Mopho's OS
// update (Main 1.4) is encrypted; the Tetra's readable OS 1.5 imports Mopho programs through a Mopho byte -> Tetra
// byte table, which agrees with every byte of the map below (tools/sequential/check_dsi_tables.mjs).
// docs/devices/dsi-mopho.md.
//
// SysEx (F0 01 25 ...): 05 bank program request, 06 edit buffer request, 0E global request; 02 bank program <256
// bytes packed> a program (stored where it says), 03 <packed> the edit buffer, 0F <nibbles> the globals (sent on
// request only; globals change by NRPN). Parameter changes: NRPN (99, 98, 6, 38), program 0-199 and global 384-406.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import {
  DSI, packMS, unpackMS, nrpn, voiceCatalogue, programParams, SECTION_OF, stepGrid, globalParams, globalsFromNibbles, globalsToNibbles,
  MOD_DESTS_BASE, MOD_SOURCES_BASE, SEQ_TRIGGERS, named, cents, nameAt, setNameAt, OFF_ON, TRANSPOSE, CHANNELS, PARAM_SEND, PARAM_RECEIVE,
  dsiIdentity, isIdentityRequest,
} from './dsi-common.js';
import { dsiSysex, dsiParam } from './unit-setup-common.js';

export const ID = 0x25;
export const PROGRAM_SIZE = 256;
const NAME_AT = 184;
export const MOD_DESTS = named([...MOD_DESTS_BASE, 'Audio In Level', 'Sub Osc 1 Level', 'Sub Osc 2 Level']);
export const MOD_SOURCES = named([...MOD_SOURCES_BASE, 'Audio In Envelope Follower', 'Audio In Peak Hold']);

/** Program byte -> NRPN (the manual's Program Parameter Data; byte 117 the editor byte as the Tetra reads it). */
export const MAP = [
  [0, 0], [1, 1], [2, 2], [3, 3], [4, 4], [5, 114], [6, 5], [7, 6], [8, 7], [9, 8], [10, 9], [11, 115], [12, 10], [13, 11], [14, 12], [15, 93], [16, 96],
  [17, 13], [18, 14], [19, 116], ...Array.from({ length: 13 }, (_, i) => [20 + i, 15 + i]), ...Array.from({ length: 7 }, (_, i) => [33 + i, 30 + i]), [40, 29],
  ...Array.from({ length: 28 }, (_, i) => [41 + i, 37 + i]), [69, 98], ...Array.from({ length: 12 }, (_, i) => [70 + i, 65 + i]),
  ...Array.from({ length: 10 }, (_, i) => [82 + i, 81 + i]), [92, 111], [93, 112], [94, 113], [95, 91], [96, 92], [97, 97], [98, 100], [99, 94], [100, 101],
  [101, 77], [102, 78], [103, 79], [104, 80], [105, 105], [106, 106], [107, 107], [108, 108], [117, 117],
  ...Array.from({ length: 64 }, (_, i) => [120 + i, 120 + i]),
];
const CAT = voiceCatalogue({
  has: new Set(MAP.map(([, n]) => n)),
  dests: MOD_DESTS, sources: MOD_SOURCES, slew: 47, seqTriggers: [...SEQ_TRIGGERS, [5, 'Audio In']], pushModes: named(['Normal', 'Toggle', 'Audio In']),
  nrpn116: ['extIn', 'Audio In Level', 'Mixer', [0, 127], 'The external audio input in the mixer.'],
  over: { 96: { 2: 'Oscillators' } },
});
export const PARAMS = programParams(MAP, CAT, { section: SECTION_OF });
const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
export const SECTIONS = [{ key: 'voice', label: 'Voice' }, { key: 'mod', label: 'Modulation' }, { key: 'seq', label: 'Sequencer' }];

// ------------------------------------------------------------------ globals (NRPN 384-406; the dump 0F, read only)
const GLOBAL_ROWS = [
  [0, 384, 'transpose', 'Master Transpose', 'Global', TRANSPOSE], [1, 385, 'fine', 'Master Fine Tune', 'Global', [0, 100, cents]],
  [2, 386, 'channel', 'MIDI Channel', 'MIDI', CHANNELS],
  [3, 388, 'clock', 'MIDI Clock', 'MIDI', named(['Internal', 'Internal, MIDI clock out', 'MIDI clock in', 'MIDI clock in and out'])],
  [4, 390, 'paramSend', 'Parameter Send', 'MIDI', PARAM_SEND], [5, 391, 'paramRecv', 'Parameter Receive', 'MIDI', PARAM_RECEIVE],
  [6, 394, 'ctrl', 'MIDI Controllers', 'MIDI', OFF_ON], [7, 395, 'sysex', 'MIDI SysEx', 'MIDI', OFF_ON],
  [8, 405, 'audioOut', 'Audio Out', 'Global', named(['Stereo', 'Mono'])], [9, 406, 'midiOut', 'MIDI Out Select', 'MIDI', named(['MIDI Out', 'MIDI Thru'])],
];
export const GLOBALS = globalParams(GLOBAL_ROWS);
const GLOBAL_COUNT = 10;

const IDENT = dsiIdentity([ID], 'Mopho');

// ------------------------------------------------------------------ messages
const slice = (d) => (d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE));
export const requestProgram = (bank, prog) => [0xf0, DSI, ID, 0x05, bank & 3, prog & 0x7f, 0xf7];
export const requestEdit = () => [0xf0, DSI, ID, 0x06, 0xf7];
export const requestGlobals = () => [0xf0, DSI, ID, 0x0e, 0xf7];
export const programFrame = (d, bank, prog) => [0xf0, DSI, ID, 0x02, bank & 3, prog & 0x7f, ...packMS(slice(d)), 0xf7];
export const editFrame = (d) => [0xf0, DSI, ID, 0x03, ...packMS(slice(d)), 0xf7];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 6 + 293 + 1;
export const isEdit = (raw) => ours(raw) && raw[3] === 0x03 && raw.length === 4 + 293 + 1;
/** The globals: 20 nibbles in the 1.2 manual; a longer dump (OS 1.4's added globals) keeps its first 10. */
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && raw.length >= 4 + 20 + 1;
export function decodeProgram(raw) {
  if (isProgram(raw)) return { bank: raw[4], prog: raw[5], data: unpackMS(raw.slice(6, -1), PROGRAM_SIZE) };
  if (isEdit(raw)) return { data: unpackMS(raw.slice(4, -1), PROGRAM_SIZE) };
  throw new Error('Not a Mopho program message.');
}
export const decodeGlobals = (raw) => globalsFromNibbles(raw, GLOBAL_COUNT);

export const nameOf = (d) => nameAt(d, NAME_AT);
export const setName = (d, t) => setNameAt(d, NAME_AT, t);

/** The Mopho's Basic Program (an open sawtooth with the amp envelope held), named "Basic Program". */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const [k, v] of [['osc1Freq', 24], ['osc1Fine', 50], ['osc1Shape', 1], ['osc1Key', 1], ['osc2Freq', 24], ['osc2Fine', 50], ['osc2Shape', 1], ['osc2Key', 1],
    ['oscMix', 64], ['cutoff', 164], ['filtEnvAmt', 127], ['env3Amt', 127], ['vcaLevel', 0], ['ampEnvAmt', 127], ['ampSus', 127], ['volume', 120], ['bendRange', 2],
    ['bpm', 120], ['clockDiv', 6], ['pushNote', 60], ['pushVel', 100], ...[1, 2, 3, 4].flatMap((n) => [[`lfo${n}Freq`, 80], [`mod${n}Amt`, 127]]),
    ['wheelAmt', 127], ['pressAmt', 127], ['breathAmt', 127], ['velAmt', 127], ['footAmt', 127]]) BY_KEY.get(k).set(d, v);
  setName(d, 'Basic Program');
  return d;
}

// ------------------------------------------------------------------ translator (family "dsi-mopho")
const FAMILY = 'dsi-mopho';
const u = (n, max) => Math.round((n / max) * 1000) / 1000;
/** One DSI voice (a Mopho program, or one layer of a Tetra / Prophet '08 program) to the common model; `g(key)`. */
export function voiceToCommon(g, name, extra, mode = 'mono') {
  const wave = (s) => (s === 1 || s === 3 ? 'saw' : s === 2 ? 'triangle' : s >= 4 ? 'pulse' : null);
  const osc = [];
  for (const n of [1, 2]) {
    const s = g(`osc${n}Shape`);
    if (s) osc.push({ wave: wave(s), level: u(n === 1 ? 127 - g('oscMix') : g('oscMix'), 127), semitone: g(`osc${n}Freq`) - 48, cents: g(`osc${n}Fine`) - 50, ...(s >= 4 ? { pulseWidth: u(s - 4, 99) } : {}) });
  }
  if (g('noise')) osc.push({ wave: 'noise', level: u(g('noise'), 127) });
  const env = (p) => ({ attack: u(g(`${p}Att`), 127), decay: u(g(`${p}Dec`), 127), sustain: u(g(`${p}Sus`), 127), release: u(g(`${p}Rel`), 127) });
  return {
    model: COMMON_MODEL, kind: 'patch', name,
    voice: { mode, portamento: { on: g('osc1Glide') > 0, time: u(g('osc1Glide'), 127) } },
    osc, ...(g('sync') ? { pitch: { sync: true } } : {}),
    filter: { type: 'lpf', slope: g('poles') ? 24 : 12, cutoff: u(g('cutoff'), 164), resonance: u(g('resonance'), 127), keyTrack: u(g('filtKey'), 127), envDepth: (g('filtEnvAmt') - 127) / 127, env: env('filt') },
    amp: { level: u(g('volume'), 127), env: env('amp') },
    lfo: [{ wave: ['triangle', 'saw', 'saw', 'square', 'random'][g('lfo1Shape')] || 'triangle', rate: u(Math.min(150, g('lfo1Freq')), 150) }],
    extra,
  };
}
/** The common model into one DSI voice through `set(key, value, what)` (the report `r` is the caller's). */
export function voiceFromCommon(c, set, r, voices = 1) {
  const oscs = (c.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise').slice(0, 2);
  [1, 2].forEach((n, i) => {
    const o = oscs[i];
    if (!o) { set(`osc${n}Shape`, 0); return; }
    set(`osc${n}Shape`, o.wave === 'pulse' || o.wave === 'square' ? 4 + Math.round((o.pulseWidth ?? 0.5) * 99) : o.wave === 'triangle' || o.wave === 'sine' ? 2 : 1, `oscillator ${n}`);
    if (o.semitone != null) set(`osc${n}Freq`, 48 + o.semitone);
    if (o.cents != null) set(`osc${n}Fine`, 50 + o.cents);
  });
  if ((c.osc || []).filter((o) => o?.wave !== 'noise').length > 2) r.dropped.push('oscillators beyond two');
  const noise = (c.osc || []).find((o) => o?.wave === 'noise');
  set('noise', noise ? (noise.level ?? 1) * 127 : 0, noise ? 'noise' : null);
  const f = c.filter || {};
  if (f.type && f.type !== 'lpf') r.approximated.push(`${f.type} filter -> the low-pass`);
  set('cutoff', (f.cutoff ?? 1) * 164, 'cutoff'); set('resonance', (f.resonance ?? 0) * 127, 'resonance');
  if (f.slope) set('poles', f.slope >= 24 ? 1 : 0);
  if (f.keyTrack != null) set('filtKey', f.keyTrack * 127, 'key tracking');
  if (f.envDepth != null) set('filtEnvAmt', 127 + f.envDepth * 127, 'filter envelope depth');
  for (const [p, e] of [['filt', f.env], ['amp', c.amp?.env]]) if (e) for (const s of ['attack', 'decay', 'sustain', 'release']) if (e[s] != null) set(`${p}${{ attack: 'Att', decay: 'Dec', sustain: 'Sus', release: 'Rel' }[s]}`, e[s] * 127, `${p === 'filt' ? 'filter' : 'amp'} ${s}`);
  if (c.amp?.level != null) set('volume', c.amp.level * 127, 'level');
  if (voices === 1 && c.voice?.mode && c.voice.mode !== 'mono') r.approximated.push(`${c.voice.mode} -> mono (one voice)`);
  if (c.voice?.portamento) { const t = c.voice.portamento.on === false ? 0 : (c.voice.portamento.time ?? 0) * 127; set('osc1Glide', t, 'glide'); set('osc2Glide', t); }
  const [l] = c.lfo || [];
  if (l) { set('lfo1Freq', (l.rate ?? 0) * 150, 'LFO rate'); if (l.wave) set('lfo1Shape', { triangle: 0, sine: 0, saw: 2, square: 3, pulse: 3, random: 4 }[l.wave] ?? 0); }
}
/** A setter over parameters by key that clamps and records what it mapped. */
export const setterFor = (byKey, d, r, suffix = '') => (k, v, what) => {
  if (!Number.isFinite(v)) return;
  const p = byKey.get(k + suffix);
  if (!p) return;
  const max = p.options ? Math.max(...p.options.map(([x]) => x)) : p.max;
  const min = p.options ? Math.min(...p.options.map(([x]) => x)) : p.min ?? 0;
  p.set(d, Math.max(min, Math.min(max, Math.round(v))));
  if (what) r.mapped.push(what);
};
function toCommon(d) {
  return voiceToCommon((k) => BY_KEY.get(k).get(d), nameOf(d), { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) });
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  if (c.name) setName(d, c.name);
  voiceFromCommon(c, setterFor(BY_KEY, d, r), r);
  if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('effects (none on the Mopho)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
const INIT_GLOBALS = () => Uint8Array.of(12, 50, 0, 0, 0, 0, 1, 1, 0, 0);
function simulate() {
  const st = { edit: initProgram(), slots: new Map(), globals: INIT_GLOBALS() };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || (() => { const d = initProgram(); setName(d, `Program ${b + 1}-${p + 1}`); return d; })();
  return {
    state: st,
    handle(b) {
      if (isIdentityRequest(b)) return [IDENT.reply(0x7f, ID, 1, 4)];
      if (!ours(b)) return null;
      if (b[3] === 0x05) return [programFrame(slot(b[4], b[5]), b[4], b[5])];
      if (b[3] === 0x06) return [editFrame(st.edit)];
      if (b[3] === 0x0e) return [[0xf0, DSI, ID, 0x0f, ...globalsToNibbles(st.globals), 0xf7]];
      if (isProgram(b)) { const { bank, prog, data } = decodeProgram(b); st.slots.set(`${bank}:${prog}`, data); }
      if (isEdit(b)) st.edit = decodeProgram(b).data;
      return null;
    },
  };
}

const BANKS = [[0, 'Bank 1'], [1, 'Bank 2'], [2, 'Bank 3']];
const progLabel = (b, i) => `${b + 1}-${String(i + 1).padStart(3, '0')}`;
const LAYOUT = ['Oscillator 1', 'Oscillator 2', 'Oscillators', 'Mixer', 'Filter', 'Filter Envelope', 'Amplifier', 'Amplifier Envelope', 'Program',
  'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4', 'Envelope 3', 'Mod 1', 'Mod 2', 'Mod 3', 'Mod 4', 'Controllers',
  'Clock', 'Arpeggiator', 'Sequencer', 'Push It', 'Assignable Parameters'].map((group) => ({ group })).concat([{ group: 'Sequencer Steps', wide: true }]);

export default {
  simulate,
  unitSetup: [dsiSysex('Hold PROGRAM MODE for the Global menu'), dsiParam('MIDI Parameter Receive', 'All or NRPN', 'Hold PROGRAM MODE for the Global menu')],
  coverage: 'Edits the Mopho programs (every parameter of the 256-byte program with its value lists, the 4 x 16-step sequencer as a step grid, the name), live by NRPN; reads and stores the 384 programs and the globals; keeps them in the Branch Library. From the Mopho manual 1.2 and its 1.4 addendum; the layout agrees with the Mopho import table in the Tetra\'s OS (the Mopho OS is encrypted).',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity: IDENT.identity,
  describeIdentity: IDENT.describeIdentity,
  minGap: 15,
  recognise: (raw) => isProgram(raw) || isEdit(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID,
  isRequest: (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && [0x05, 0x06, 0x0e].includes(raw[3]),
  describe: (raw) => {
    if (!raw || raw[0] !== 0xf0 || raw[1] !== DSI || raw[2] !== ID) return null;
    if (isProgram(raw)) return `Mopho program ${progLabel(raw[4], raw[5])} ${nameOf(decodeProgram(raw).data)}`;
    if (isEdit(raw)) return `Mopho edit buffer ${nameOf(decodeProgram(raw).data)}`;
    return { 0x05: 'Mopho program request', 0x06: 'Mopho edit buffer request', 0x0e: 'Mopho globals request', 0x0f: 'Mopho globals' }[raw[3]] ?? null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT, sections: SECTIONS,
      name: nameOf,
      nameField: { length: 16, help: '16 characters, ASCII 32-126', get: nameOf, set: (d, t) => setName(Uint8Array.from(d), t), send: (d, ctx) => Array.from({ length: 16 }, (_, i) => nrpn(ctx?.channel ?? 0, NAME_AT + i, d[NAME_AT + i])).flat() },
      request: () => requestEdit(), match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => (p.nrpn != null ? nrpn(ctx?.channel ?? 0, p.nrpn, v) : null),
      sendAll: { label: 'Send to the edit buffer', build: (data) => editFrame(data) },
      toSyx: (data) => editFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m) || isEdit(m)) return decodeProgram(m).data; return null; },
      groupInfo: { 'Sequencer Steps': stepGrid(), 'Assignable Parameters': { note: 'The program parameters the four assignable knobs edit.' } },
      slots: {
        label: 'Programs', banks: BANKS, count: 128, slotLabel: progLabel, needs: 'reply',
        fetch: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => decodeProgram(raw).data),
        fetchName: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => nameOf(decodeProgram(raw).data)),
        store: (b, i, ctx, data) => programFrame(data, b, i),
        recall: (b, i, ctx) => [[0xb0 | ((ctx?.channel ?? 0) & 15), 0x20, b], [0xc0 | ((ctx?.channel ?? 0) & 15), i]],
        writable: () => true,
        note: () => 'Edit reads a program; Store writes the editor\'s program into the slot; Play selects it (bank select CC 32, then the program change).',
      },
      toCommon, fromCommon,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: INIT_GLOBALS, params: GLOBALS, cols: 2,
      name: () => '',
      request: () => requestGlobals(), match: isGlobals, decode: decodeGlobals,
      sendParam: (p, v, data, ctx) => nrpn(ctx?.channel ?? 0, p.nrpn, v),
      warning: () => 'The Mopho sends its globals on request and takes them as NRPN changes: each change here is sent as one.',
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: () => requestEdit(), needs: 'reply' },
    { label: 'Globals', bytes: () => requestGlobals(), needs: 'reply' },
  ],
  fullDump: [
    ...BANKS.flatMap(([b, label]) => Array.from({ length: 128 }, (_, i) => ({ label: `Program ${progLabel(b, i)}`, bytes: () => requestProgram(b, i), expect: 1, timeout: 3000, seconds: 0.1,
      accept: (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, entry: label }))),
    { label: 'Globals', bytes: () => requestGlobals(), expect: 1, timeout: 3000, seconds: 0.1, accept: isGlobals },
  ],
};

export const _test = { MAP, CAT, BY_KEY, simulate, toCommon, fromCommon };
