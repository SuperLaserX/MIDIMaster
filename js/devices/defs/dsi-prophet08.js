// Dave Smith Instruments Prophet '08 (2007; keyboard, desktop module, Special Edition): eight voices, programs of
// 384 bytes (layer A 0-199 with the name, layer B 200-383) in 2 banks of 128, a 4-track 16-step sequencer per
// layer. From the Operation Manual 1.3 (May 2010; re/sequential/prophet08/docs/v13: the Global menu and value texts
// of OS 2.x) and 1.0 (the MIDI chapter is the same). The OS update (Main 2.3, Voice 1.5) is encrypted; the Tetra's
// readable OS 1.5 imports Prophet '08 programs by reading each byte as the NRPN of that number, which puts Unison
// Mode at 95 and Key Mode at 96 (the manuals' table has the two swapped; the Mopho, made "for NRPN compatibility
// with the Prophet '08", also has Key Assign at 96). docs/devices/dsi-prophet08.md.
//
// SysEx (F0 01 23 ...; the Special Edition answers as 24): 05 bank program request, 06 edit buffer request, 0E
// global request; 02 bank program <439 packed bytes>, 03 <packed> the edit buffer, 0F <38 nibbles> the globals
// (sent on request only). Parameter changes: NRPN, program 0-199 (layer A) and 200-399 (B), globals 384-399.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import {
  DSI, packMS, unpackMS, nrpn, voiceCatalogue, programParams, SECTION_OF, stepGrid, globalParams, globalsFromNibbles, globalsToNibbles,
  MOD_DESTS_BASE, MOD_SOURCES_BASE, named, cents, nameAt, setNameAt, OFF_ON, TRANSPOSE, CHANNELS, PARAM_SEND, PARAM_RECEIVE,
  dsiIdentity, isIdentityRequest,
} from './dsi-common.js';
import { voiceToCommon, voiceFromCommon, setterFor } from './dsi-mopho.js';
import { programList } from '../generic/program-list.js';
import { dsiSysex, dsiParam } from './unit-setup-common.js';

export const ID = 0x23;
const progLabel = (b, i) => `${b + 1}-${String(i + 1).padStart(3, '0')}`;
const IDS = [0x23, 0x24];
export const PROGRAM_SIZE = 384;
const NAME_AT = 184;
export const MOD_DESTS = named(MOD_DESTS_BASE);
export const MOD_SOURCES = named(MOD_SOURCES_BASE);

/** Program byte = NRPN (the manual): layer A 0-101, the split point 118, keyboard mode 119, the sequencer 120-183,
 *  the name 184-199; 102-117 unused. */
export const MAP = [...Array.from({ length: 102 }, (_, i) => [i, i]), [118, 118], [119, 119], ...Array.from({ length: 64 }, (_, i) => [120 + i, 120 + i])];
const A_ONLY = [118, 119];
const CAT = voiceCatalogue({
  has: new Set(MAP.map(([, n]) => n)),
  dests: MOD_DESTS, sources: MOD_SOURCES, slew: 44,
  unisonModes: named(['1 Voice', 'All Voices', 'All Detune 1', 'All Detune 2', 'All Detune 3']),
});
const programWide = (g) => (g === 'Program' ? undefined : SECTION_OF(g));
const LAYER_A = programParams(MAP, CAT, { section: programWide });
const LAYER_B = programParams(MAP.filter(([b]) => !A_ONLY.includes(b)), CAT, {
  byteBase: 200, nrpnBase: 200, keySuffix: 'B', section: (g) => `b${SECTION_OF(g)}`, groupOf: (g) => (g === 'Sequencer Steps' ? 'Sequencer Steps (B)' : g),
});
export const PARAMS = [...LAYER_A, ...LAYER_B];
const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
const SECTIONS = [
  { key: 'voice', label: 'A Voice' }, { key: 'mod', label: 'A Modulation' }, { key: 'seq', label: 'A Sequencer' },
  { key: 'bvoice', label: 'B Voice' }, { key: 'bmod', label: 'B Modulation' }, { key: 'bseq', label: 'B Sequencer' },
];

// ------------------------------------------------------------------ globals: the 19 of the dump (manual 1.3)
const GLOBAL_ROWS = [
  [0, null, 'program', 'Program', 'Current', [0, 127, (v) => String(v + 1)], 'The program playing (shown, not set here).'],
  [1, null, 'bank', 'Bank', 'Current', named(['1', '2']), 'The bank playing (shown, not set here).'],
  [2, 384, 'transpose', 'Master Transpose', 'Global', TRANSPOSE], [3, 385, 'fine', 'Master Fine Tune', 'Global', [0, 100, cents]],
  [4, 386, 'channel', 'MIDI Channel', 'MIDI', CHANNELS],
  [5, 387, 'polyChain', 'Poly Chain', 'MIDI', named(['Off', 'Out 4', 'Out 8', 'In'])],
  [6, 388, 'clock', 'Clock', 'MIDI', named(['Internal', 'MIDI Out', 'MIDI In', 'MIDI In / Out'])],
  [7, 389, 'local', 'Local Control', 'Global', OFF_ON],
  [8, 390, 'paramSend', 'Parameter Send', 'MIDI', PARAM_SEND], [9, 391, 'paramRecv', 'Parameter Receive', 'MIDI', PARAM_RECEIVE],
  [10, 392, 'midiProg', 'MIDI Program', 'MIDI', OFF_ON], [11, 393, 'midiPress', 'MIDI Pressure', 'MIDI', OFF_ON],
  [12, 394, 'ctrl', 'MIDI Controllers', 'MIDI', OFF_ON], [13, 395, 'sysex', 'MIDI SysEx', 'MIDI', OFF_ON],
  [14, 396, 'pedal', 'Pedal', 'Global', named(['Foot Control', 'Breath', 'Expression', 'Volume', 'Filter Frequency', 'Filter Frequency / 2'])],
  [15, 397, 'sustain', 'Sustain', 'Global', named(['Norm +', 'Norm -', 'Arp +', 'Arp -']), 'The footswitch: sustain or arpeggiator latch, normally open (+) or closed (-).'],
  [16, 398, 'velCurve', 'Velocity Curve', 'Global', [0, 3, (v) => String(v + 1)]], [17, 399, 'pressCurve', 'Pressure Curve', 'Global', [0, 3, (v) => String(v + 1)]],
  [18, null, 'contrast', 'LCD Contrast', 'Global', [0, 127], 'Set on the Prophet \'08 (no NRPN).'],
];
export const GLOBALS = globalParams(GLOBAL_ROWS).map((p) => (p.key === 'program'
  ? (({ min, max, control, format, ...q }) => ({ ...q, ...programList({ object: 'program', count: 128, label: (v) => progLabel(0, v).slice(2), bankOf: (d) => d[1] }) }))(p) : p));
const GLOBAL_COUNT = 19;

const IDENT = dsiIdentity(IDS, (id) => (id === 0x24 ? 'Prophet \'08 Special Edition' : 'Prophet \'08'));

// ------------------------------------------------------------------ messages
const first = (d) => (d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE));
export const requestProgram = (bank, prog, id = ID) => [0xf0, DSI, id, 0x05, bank & 3, prog & 0x7f, 0xf7];
export const requestEdit = (id = ID) => [0xf0, DSI, id, 0x06, 0xf7];
export const requestGlobals = (id = ID) => [0xf0, DSI, id, 0x0e, 0xf7];
export const programFrame = (d, bank, prog, id = ID) => [0xf0, DSI, id, 0x02, bank & 3, prog & 0x7f, ...packMS(first(d)), 0xf7];
export const editFrame = (d, id = ID) => [0xf0, DSI, id, 0x03, ...packMS(first(d)), 0xf7];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && IDS.includes(raw[2]) && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 6 + 439 + 1;
export const isEdit = (raw) => ours(raw) && raw[3] === 0x03 && raw.length === 4 + 439 + 1;
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && raw.length >= 4 + 2 * GLOBAL_COUNT + 1;
export function decodeProgram(raw) {
  if (isProgram(raw)) return { bank: raw[4], prog: raw[5], data: unpackMS(raw.slice(6, -1), PROGRAM_SIZE) };
  if (isEdit(raw)) return { data: unpackMS(raw.slice(4, -1), PROGRAM_SIZE) };
  throw new Error('Not a Prophet \'08 program message.');
}
export const decodeGlobals = (raw) => globalsFromNibbles(raw, GLOBAL_COUNT);
export const nameOf = (d) => nameAt(d, NAME_AT);
export const setName = (d, t) => setNameAt(d, NAME_AT, t);

function basicLayer(d, get) {
  for (const [k, v] of [['osc1Freq', 24], ['osc1Fine', 50], ['osc1Shape', 1], ['osc1Key', 1], ['osc2Freq', 24], ['osc2Fine', 50], ['osc2Shape', 1], ['osc2Key', 1],
    ['oscMix', 64], ['cutoff', 164], ['filtEnvAmt', 127], ['env3Amt', 127], ['ampEnvAmt', 127], ['ampSus', 127], ['volume', 120], ['bendRange', 2], ['spread', 127],
    ['bpm', 120], ['clockDiv', 6], ...[1, 2, 3, 4].flatMap((n) => [[`lfo${n}Freq`, 80], [`mod${n}Amt`, 127]]),
    ['wheelAmt', 127], ['pressAmt', 127], ['breathAmt', 127], ['velAmt', 127], ['footAmt', 127]]) get(k)?.set(d, v);
}
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  basicLayer(d, (k) => BY_KEY.get(k)); basicLayer(d, (k) => BY_KEY.get(`${k}B`));
  BY_KEY.get('split').set(d, 60);
  setName(d, 'Basic Program');
  return d;
}

// ------------------------------------------------------------------ translator (family "dsi-prophet08")
const FAMILY = 'dsi-prophet08';
function toCommon(d) {
  const g = (k) => BY_KEY.get(k).get(d);
  const c = voiceToCommon(g, nameOf(d), { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) }, g('unison') ? 'mono' : 'poly');
  if (g('kbdMode')) c.extra.layers = g('kbdMode') === 1 ? 'stack' : 'split';
  return c;
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  if (c.name) setName(d, c.name);
  voiceFromCommon(c, setterFor(BY_KEY, d, r), r, 8);
  BY_KEY.get('kbdMode').set(d, 0);
  if (c.voice?.mode === 'mono') { BY_KEY.get('unison').set(d, 1); r.mapped.push('mono (unison)'); }
  if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('effects (none on the Prophet \'08)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
const INIT_GLOBALS = () => Uint8Array.of(0, 0, 12, 50, 0, 0, 0, 1, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 50);
function simulate() {
  const st = { edit: initProgram(), slots: new Map(), globals: INIT_GLOBALS() };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || (() => { const d = initProgram(); setName(d, `Program ${b + 1}-${p + 1}`); return d; })();
  return {
    state: st,
    handle(b) {
      if (isIdentityRequest(b)) return [IDENT.reply(0x7f, ID, 2, 3)];
      if (!ours(b)) return null;
      if (b[3] === 0x05) return [programFrame(slot(b[4], b[5]), b[4], b[5], b[2])];
      if (b[3] === 0x06) return [editFrame(st.edit, b[2])];
      if (b[3] === 0x0e) return [[0xf0, DSI, b[2], 0x0f, ...globalsToNibbles(st.globals), 0xf7]];
      if (isProgram(b)) { const { bank, prog, data } = decodeProgram(b); st.slots.set(`${bank}:${prog}`, data); }
      if (isEdit(b)) st.edit = decodeProgram(b).data;
      return null;
    },
  };
}

const BANKS = [[0, 'Bank 1'], [1, 'Bank 2']];
const VOICE_LAYOUT = ['Oscillator 1', 'Oscillator 2', 'Oscillators', 'Mixer', 'Filter', 'Filter Envelope', 'Amplifier', 'Amplifier Envelope', 'Unison',
  'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4', 'Envelope 3', 'Mod 1', 'Mod 2', 'Mod 3', 'Mod 4', 'Controllers', 'Clock', 'Arpeggiator', 'Sequencer'];
const LAYOUT = ['Program', ...VOICE_LAYOUT].map((group) => ({ group })).concat(['Sequencer Steps', 'Sequencer Steps (B)'].map((group) => ({ group, wide: true })));
const ch = (ctx) => (ctx?.channel ?? 0);

export default {
  simulate,
  unitSetup: [dsiSysex('GLOBAL, page 6'), dsiParam('MIDI Parameter Receive', 'All or NRPN', 'GLOBAL, page 4 (MParam Rec)')],
  coverage: 'Edits the Prophet \'08 programs (both layers: every parameter with its value lists, the 4 x 16-step sequencers as step grids, the name), live by NRPN; reads and stores the 256 programs and the globals; keeps them in the Branch Library. From the manuals 1.0 / 1.3 and the Tetra OS\'s reading of the format (the Prophet \'08 OS is encrypted).',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity: IDENT.identity,
  describeIdentity: IDENT.describeIdentity,
  minGap: 15,
  recognise: (raw) => isProgram(raw) || isEdit(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && IDS.includes(raw[2]),
  isRequest: (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && IDS.includes(raw[2]) && [0x05, 0x06, 0x0e].includes(raw[3]),
  describe: (raw) => {
    if (!raw || raw[0] !== 0xf0 || raw[1] !== DSI || !IDS.includes(raw[2])) return null;
    if (isProgram(raw)) return `Prophet '08 program ${progLabel(raw[4], raw[5])} ${nameOf(decodeProgram(raw).data)}`;
    if (isEdit(raw)) return `Prophet '08 edit buffer ${nameOf(decodeProgram(raw).data)}`;
    return { 0x05: 'Prophet \'08 program request', 0x06: 'Prophet \'08 edit buffer request', 0x0e: 'Prophet \'08 globals request', 0x0f: 'Prophet \'08 globals' }[raw[3]] ?? null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT, sections: SECTIONS,
      name: nameOf,
      nameField: { length: 16, help: '16 characters, ASCII 32-126', get: nameOf, set: (d, t) => setName(Uint8Array.from(d), t), send: (d, ctx) => Array.from({ length: 16 }, (_, i) => nrpn(ch(ctx), NAME_AT + i, d[NAME_AT + i])).flat() },
      request: () => requestEdit(), match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => (p.nrpn != null ? nrpn(ch(ctx), p.nrpn, v) : null),
      sendAll: { label: 'Send to the edit buffer', build: (data) => editFrame(data) },
      toSyx: (data) => editFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m) || isEdit(m)) return decodeProgram(m).data; return null; },
      groupInfo: { 'Sequencer Steps': stepGrid(), 'Sequencer Steps (B)': stepGrid('B'), Program: { note: 'Layer B plays in Stack and Split.' } },
      slots: {
        label: 'Programs', banks: BANKS, count: 128, slotLabel: progLabel, needs: 'reply',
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
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: INIT_GLOBALS, params: GLOBALS, cols: 2, namesFrom: ['program'],
      name: () => '',
      request: () => requestGlobals(), match: isGlobals, decode: decodeGlobals,
      sendParam: (p, v, data, ctx) => (p.nrpn != null ? nrpn(ch(ctx), p.nrpn, v) : null),
      warning: () => 'The Prophet \'08 sends its globals on request and takes them as NRPN changes: each change here is sent as one.',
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

export const _test = { MAP, CAT, BY_KEY, A_ONLY, GLOBAL_ROWS, simulate, toCommon, fromCommon };
