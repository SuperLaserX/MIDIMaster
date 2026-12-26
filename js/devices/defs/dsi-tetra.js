// Dave Smith Instruments Tetra (2009): four Mopho-type voices in a desktop box, multitimbral (Multi Mode) and as
// combos. Programs of 384 bytes (layer A 0-199 with the name, layer B 200-383), 4 banks of 128; 128 combos of 1024
// bytes (four parts of 256: each a layer-A program; part 1's name is the combo's); 20 globals. Everything here is
// traced in the Tetra's own Main OS 1.5 (PIC32, read in Ghidra: re/sequential/tetra), which corrects the 1.0 manual
// in places: its byte -> NRPN map (0x9D0196DC) and NRPN -> byte map (0x9D019934; NRPN 95 is Unison Mode, 96 Key
// Assign, as in its combo table, not its program table), the per-byte range table (0x9D019AC4: 15 arpeggiator modes,
// destinations 0-47 and the Seq Slew value 48 on tracks 2 and 4), the SysEx dispatcher (0x9D00C6F4: the program
// dump of 439 packed bytes, the combo of 1171, the globals reply of 20 values in 40 nibbles), the globals (words at
// 0xA000189C in the Global menu's order, the NRPN map 0x9D019560, the maxima 0x9D0195E8, the value texts of
// 0x9D0036B8), the combo buffer (0xA0000410: part p, byte b at 256 p + b; the NRPN 512 + 256 p + n path 0x9D011C78
// and the name editor 0x9D004748). tools/sequential/check_dsi_tables.mjs checks the editor against those tables.
// docs/devices/dsi-tetra.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import {
  DSI, packMS, unpackMS, nrpn, voiceCatalogue, programParams, SECTION_OF, stepGrid, globalParams, globalsFromNibbles, globalsToNibbles,
  MOD_DESTS_BASE, MOD_SOURCES_BASE, NOTES_C3, named, cents, nameAt, setNameAt, OFF_ON, TRANSPOSE, CHANNELS, PARAM_SEND, PARAM_RECEIVE,
  dsiIdentity, isIdentityRequest,
} from './dsi-common.js';
import { voiceToCommon, voiceFromCommon, setterFor, MAP as MOPHO_MAP, PROGRAM_SIZE as MOPHO_SIZE, isProgram as isMophoProgram, isEdit as isMophoEdit, decodeProgram as decodeMopho } from './dsi-mopho.js';
import { PROGRAM_SIZE as P08_SIZE, isProgram as isP08Program, isEdit as isP08Edit, decodeProgram as decodeP08 } from './dsi-prophet08.js';
import { dsiSysex, dsiParam } from './unit-setup-common.js';

export const ID = 0x26;
export const PROGRAM_SIZE = 384;
export const COMBO_SIZE = 1024;
const NAME_AT = 184;
export const MOD_DESTS = named([...MOD_DESTS_BASE, 'Feedback Volume', 'Sub Osc 1 Level', 'Sub Osc 2 Level', 'Feedback Gain']);
export const MOD_SOURCES = named(MOD_SOURCES_BASE);

/** Program byte -> NRPN: the OS's table at 0x9D0196DC (bytes 115, 116, 118, 119 have none; 117 the editor byte,
 *  reached by NRPN 117 through the reverse table). */
export const MAP = [
  [0, 0], [1, 1], [2, 2], [3, 3], [4, 4], [5, 114], [6, 5], [7, 6], [8, 7], [9, 8], [10, 9], [11, 115], [12, 10], [13, 11], [14, 12], [15, 93],
  [16, 13], [17, 14], [18, 116], [19, 110], ...Array.from({ length: 13 }, (_, i) => [20 + i, 15 + i]), ...Array.from({ length: 7 }, (_, i) => [33 + i, 30 + i]),
  [40, 28], [41, 29], ...Array.from({ length: 28 }, (_, i) => [42 + i, 37 + i]), [70, 98], ...Array.from({ length: 12 }, (_, i) => [71 + i, 65 + i]),
  ...Array.from({ length: 10 }, (_, i) => [83 + i, 81 + i]), [93, 95], [94, 96], [95, 99], [96, 111], [97, 112], [98, 113], [99, 118], [100, 119],
  [101, 91], [102, 92], [103, 97], [104, 100], [105, 94], [106, 101], [107, 77], [108, 78], [109, 79], [110, 80], [111, 105], [112, 106], [113, 107], [114, 108],
  [117, 117], ...Array.from({ length: 64 }, (_, i) => [120 + i, 120 + i]),
];
/** Bytes of layer A only (the manual's "X" in layer B): split point, keyboard mode, the assignable knobs, the editor byte. */
const A_ONLY = [99, 100, 111, 112, 113, 114, 117];
const CAT = voiceCatalogue({
  has: new Set(MAP.map(([, n]) => n)),
  dests: MOD_DESTS, sources: MOD_SOURCES, slew: 48, pushModes: named(['Normal', 'Toggle']),
  unisonModes: named(['1 Voice', 'All Voices', 'All Detune 1', 'All Detune 2', 'All Detune 3']),
  // the OS's range table: the split point and the Push It note both reach C10 (120)
  over: { 118: { 3: NOTES_C3.slice(0, 121) } },
});
const programWide = (g) => (g === 'Program' ? undefined : SECTION_OF(g));
const LAYER_A = programParams(MAP, CAT, { section: programWide });
const LAYER_B = programParams(MAP.filter(([b]) => b < NAME_AT && !A_ONLY.includes(b)), CAT, {
  byteBase: 200, nrpnBase: 200, keySuffix: 'B', section: (g) => `b${SECTION_OF(g)}`, groupOf: (g) => (g === 'Sequencer Steps' ? 'Sequencer Steps (B)' : g),
});
// layer A's arpeggiator and gated sequencer exclude each other: switching one on switches the other off (the OS's
// program NRPN path, 0x9D012964; seen in tools/sequential/check_tetra.mjs); layer B has no such rule
for (const [k, other, what] of [['arp', 'seqGated', 'the gated sequencer'], ['seqGated', 'arp', 'the arpeggiator']]) {
  const p = LAYER_A.find((q) => q.key === k), q = LAYER_A.find((x) => x.key === other);
  p.after = (d, v) => (v && q.get(d) ? (q.set(d, 0), `The Tetra switches ${what} off.`) : null);
}
export const PARAMS = [...LAYER_A, ...LAYER_B];
const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
const PROGRAM_SECTIONS = [
  { key: 'voice', label: 'A Voice' }, { key: 'mod', label: 'A Modulation' }, { key: 'seq', label: 'A Sequencer' },
  { key: 'bvoice', label: 'B Voice' }, { key: 'bmod', label: 'B Modulation' }, { key: 'bseq', label: 'B Sequencer' },
];

// ------------------------------------------------------------------ combos: four parts of 256 bytes
/** Bytes only part 1 holds in a combo (the OS takes them from part 1: 0x9D011D10), or no combo uses (split, keyboard mode). */
const PART1_ONLY = [93, 95, 103, 104, 111, 112, 113, 114, 117];
const NOT_IN_COMBO = [99, 100];
export const COMBO_PARAMS = [0, 1, 2, 3].flatMap((p) => programParams(
  MAP.filter(([b]) => b < NAME_AT && !NOT_IN_COMBO.includes(b) && (p === 0 || !PART1_ONLY.includes(b))), CAT, {
    byteBase: 256 * p, nrpnBase: 512 + 256 * p, keySuffix: `P${p + 1}`, section: (g) => `p${p + 1}${SECTION_OF(g)}`,
    // the combo ignores Unison Mode as an NRPN (0x9D011CFC): it travels with the whole combo
    noNrpn: [95], groupOf: (g) => (g === 'Sequencer Steps' ? `Sequencer Steps (Part ${p + 1})` : g),
  }));
const COMBO_BY_KEY = new Map(COMBO_PARAMS.map((p) => [p.key, p]));
// the editor byte (byte 117; program NRPN 117, combo part 1 NRPN 629): range 0-127 in the OS's range table, written by
// its NRPN, kept and dumped, but on no screen (no display text) and no Parameter Send (the byte -> NRPN map has none):
// a raw byte for editor software, typed as a number on both pages (queue row 75)
for (const p of [...PARAMS, ...COMBO_PARAMS]) {
  if (!/^editorByte(P1)?$/.test(p.key)) continue;
  delete p.control;
  Object.assign(p, { input: 'number', help: 'Kept for editor software; the Tetra never shows or uses it.' });
}
const COMBO_SECTIONS = [1, 2, 3, 4].flatMap((n) => [
  { key: `p${n}voice`, label: `Part ${n}` }, { key: `p${n}mod`, label: `Part ${n} Modulation` }, { key: `p${n}seq`, label: `Part ${n} Sequencer` },
]);

// ------------------------------------------------------------------ globals: the OS's 20 (0xA000189C)
const BALANCE = [0, 28, (v) => (v === 14 ? '0' : v > 14 ? `+${v - 14}` : String(v - 14))];
const GLOBAL_ROWS = [
  [0, 384, 'transpose', 'Master Transpose', 'Global', TRANSPOSE], [1, 385, 'fine', 'Master Fine Tune', 'Global', [0, 100, cents]],
  [2, 386, 'channel', 'MIDI Channel', 'MIDI', CHANNELS, 'In Multi Mode voice 1 plays on this channel, voices 2-4 on the next three.'],
  [3, 388, 'clock', 'Clock', 'MIDI', named(['Internal', 'V1 Master', 'MIDI Out', 'MIDI In', 'MIDI In / Out'])],
  [4, 390, 'paramSend', 'Parameter Send', 'MIDI', PARAM_SEND],
  [5, 391, 'paramRecv', 'Parameter Receive', 'MIDI', PARAM_RECEIVE, 'Set on the Tetra only: it ignores this NRPN, so it cannot be locked out.'],
  [6, 394, 'ctrl', 'MIDI Controllers', 'MIDI', OFF_ON], [7, 395, 'sysex', 'MIDI SysEx', 'MIDI', OFF_ON],
  [8, 406, 'midiOut', 'MIDI Out Select', 'MIDI', named(['Out', 'Thru'])],
  [9, 387, 'polyChain', 'Poly Chain', 'MIDI', named(['Off', 'Out 1', 'Out 4', 'Out 8', 'Out 12', 'In End', 'In / Out 4', 'In / Out 8'])],
  [10, 407, 'multi', 'Multi Mode', 'Global', OFF_ON, 'Each voice on its own MIDI channel.'],
  [11, 389, 'local', 'Local Control', 'Global', OFF_ON],
  [12, null, 'modeLock', 'Mode Lock', 'Global', named(['Off', 'Program', 'Combo']), 'Set on the Tetra (no NRPN).'],
  [13, 400, 'audioOut', 'Audio Out', 'Global', named(['Stereo', 'Mono', 'Quad', 'Quad LR34'])],
  [14, 404, 'potMode', 'Pot Mode', 'Global', named(['Relative', 'Passthru', 'Jump'])],
  [15, 403, 'balance1', 'Balance Voice 1', 'Balance', BALANCE], [16, 408, 'balance2', 'Balance Voice 2', 'Balance', BALANCE],
  [17, 409, 'balance3', 'Balance Voice 3', 'Balance', BALANCE], [18, 410, 'balance4', 'Balance Voice 4', 'Balance', BALANCE],
  [19, 411, 'midiProg', 'MIDI Program Change', 'MIDI', named(['Enable', 'Disable'])],
];
export const GLOBALS = globalParams(GLOBAL_ROWS);
const GLOBAL_COUNT = 20;

const IDENT = dsiIdentity([ID], 'Tetra');

// ------------------------------------------------------------------ messages
const first = (d, n) => (d.subarray ? d.subarray(0, n) : d.slice(0, n));
export const requestProgram = (bank, prog) => [0xf0, DSI, ID, 0x05, bank & 3, prog & 0x7f, 0xf7];
export const requestEdit = () => [0xf0, DSI, ID, 0x06, 0xf7];
export const requestGlobals = () => [0xf0, DSI, ID, 0x0e, 0xf7];
export const requestCombo = (n) => [0xf0, DSI, ID, 0x21, n & 0x7f, 0xf7];
/** The combo edit buffer request carries a byte the OS does not read (the manual: a combo number). */
export const requestComboEdit = () => [0xf0, DSI, ID, 0x38, 0, 0xf7];
export const programFrame = (d, bank, prog) => [0xf0, DSI, ID, 0x02, bank & 3, prog & 0x7f, ...packMS(first(d, PROGRAM_SIZE)), 0xf7];
export const editFrame = (d) => [0xf0, DSI, ID, 0x03, ...packMS(first(d, PROGRAM_SIZE)), 0xf7];
export const comboFrame = (d, n) => [0xf0, DSI, ID, 0x22, n & 0x7f, ...packMS(first(d, COMBO_SIZE)), 0xf7];
export const comboEditFrame = (d) => [0xf0, DSI, ID, 0x37, ...packMS(first(d, COMBO_SIZE)), 0xf7];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 6 + 439 + 1;
export const isEdit = (raw) => ours(raw) && raw[3] === 0x03 && raw.length === 4 + 439 + 1;
export const isCombo = (raw) => ours(raw) && raw[3] === 0x22 && raw.length === 5 + 1171 + 1;
export const isComboEdit = (raw) => ours(raw) && raw[3] === 0x37 && raw.length === 4 + 1171 + 1;
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && raw.length >= 4 + 2 * GLOBAL_COUNT + 1;
export function decodeProgram(raw) {
  if (isProgram(raw)) return { bank: raw[4], prog: raw[5], data: unpackMS(raw.slice(6, -1), PROGRAM_SIZE) };
  if (isEdit(raw)) return { data: unpackMS(raw.slice(4, -1), PROGRAM_SIZE) };
  throw new Error('Not a Tetra program message.');
}
export function decodeCombo(raw) {
  if (isCombo(raw)) return { combo: raw[4], data: unpackMS(raw.slice(5, -1), COMBO_SIZE) };
  if (isComboEdit(raw)) return { data: unpackMS(raw.slice(4, -1), COMBO_SIZE) };
  throw new Error('Not a Tetra combo message.');
}
export const decodeGlobals = (raw) => globalsFromNibbles(raw, GLOBAL_COUNT);

export const nameOf = (d) => nameAt(d, NAME_AT);
export const setName = (d, t) => setNameAt(d, NAME_AT, t);
export const comboNameOf = (d) => nameAt(d, NAME_AT);
export const partNameOf = (d, p) => nameAt(d, 256 * p + NAME_AT);

/** A layer of the Basic Program (an open sawtooth with the amp envelope held) at byte `at`. */
function basicLayer(d, get) {
  for (const [k, v] of [['osc1Freq', 24], ['osc1Fine', 50], ['osc1Shape', 1], ['osc1Key', 1], ['osc2Freq', 24], ['osc2Fine', 50], ['osc2Shape', 1], ['osc2Key', 1],
    ['oscMix', 64], ['cutoff', 164], ['filtEnvAmt', 127], ['env3Amt', 127], ['ampEnvAmt', 127], ['ampSus', 127], ['volume', 120], ['bendRange', 2], ['spread', 127],
    ['bpm', 120], ['clockDiv', 6], ['pushNote', 60], ['pushVel', 100], ...[1, 2, 3, 4].flatMap((n) => [[`lfo${n}Freq`, 80], [`mod${n}Amt`, 127]]),
    ['wheelAmt', 127], ['pressAmt', 127], ['breathAmt', 127], ['velAmt', 127], ['footAmt', 127]]) get(k)?.set(d, v);
}
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  basicLayer(d, (k) => BY_KEY.get(k)); basicLayer(d, (k) => BY_KEY.get(`${k}B`));
  BY_KEY.get('split').set(d, 60);
  setName(d, 'Basic Program');
  return d;
}
export function initCombo() {
  const d = new Uint8Array(COMBO_SIZE);
  for (let p = 0; p < 4; p++) { basicLayer(d, (k) => COMBO_BY_KEY.get(`${k}P${p + 1}`)); setNameAt(d, 256 * p + NAME_AT, p ? `Part ${p + 1}` : 'Basic Combo'); }
  return d;
}

// ------------------------------------------------------------------ translators (family "dsi-tetra")
const FAMILY = 'dsi-tetra';
// A Mopho or Prophet '08 program as the Tetra takes it (not in the manual): the OS's own converters (0x9D00E190 and
// 0x9D00DE90), run in an emulator of the OS (tools/sequential/check_tetra.mjs), but for the Slew destination. A value over the parameter's range becomes 0;
// the bytes with no parameter stay as they are in `base`.
const MAX = new Map(PARAMS.map((p) => [p.offset, p.options ? Math.max(...p.options.map(([v]) => v)) : p.max]));
const BPM_AT = 101;
const limited = (b, v) => { const x = v > MAX.get(b) ? 0 : v; return b === BPM_AT && x < 30 ? 120 : x; };
const takeName = (d, s) => { for (let i = 0; i < 16; i++) d[NAME_AT + i] = s[NAME_AT + i] > 127 ? 0 : s[NAME_AT + i]; };
/** Slew (sequencer tracks 2 and 4) has another number in each unit. The OS copies the number, which makes it a feedback
 *  destination here; the editor keeps it Slew. */
const SLEW = 48, SLEW_BYTES = [BY_KEY.get('seq2Dest').offset, BY_KEY.get('seq4Dest').offset];
const keepSlew = (d, from, layer = 0) => { for (const b of SLEW_BYTES) if (d[layer + b] === from) d[layer + b] = SLEW; };
/** Mopho: each value to the byte with its NRPN; the audio input level becomes the feedback volume; layer B is a copy. */
export function mophoToTetra(s, base = initProgram()) {
  const d = Uint8Array.from(base);
  const byteOf = new Map(MAP.map(([b, n]) => [n, b]));
  const to = new Map(MOPHO_MAP.map(([b, n]) => [b, byteOf.get(n)]));
  for (const [m, b] of to) d[b] = limited(b, s[m]);
  for (const b of [19, 40, 93, 95, 100]) d[b] = 0; // feedback gain, pan spread, unison mode, unison, keyboard mode
  d[99] = 60;
  keepSlew(d, 47);
  for (let b = 0; b < NAME_AT; b++) d[200 + b] = d[b];
  for (const b of [111, 112, 113, 114]) d[b] = to.get(d[b]) ?? 0; // the assignable knobs name a program byte (an unused one: 0 here, FFFF in the OS)
  takeName(d, s);
  return d;
}
/** Prophet '08: each value to the byte with its NRPN, both layers; no sub-oscillators or feedback; Push It and the
 *  assignable knobs get fixed values. */
export function p08ToTetra(s, base = initProgram()) {
  const d = Uint8Array.from(base);
  for (const [b, n] of MAP) {
    d[b] = limited(b, s[n]);
    d[200 + b] = limited(b, s[200 + n]);
  }
  for (const o of [0, 200]) { for (const b of [5, 11, 18, 19, 98]) d[o + b] = 0; d[o + 96] = 60; d[o + 97] = 100; keepSlew(d, 44, o); }
  [5, 11, 18, 23].forEach((v, k) => { d[111 + k] = v; });
  takeName(d, s);
  return d;
}
const TAKEN = { 'dsi-mopho': [MOPHO_SIZE, mophoToTetra], 'dsi-prophet08': [P08_SIZE, p08ToTetra] };
function foreignProgram(raw) {
  if (isMophoProgram(raw) || isMophoEdit(raw)) return mophoToTetra(decodeMopho(raw).data);
  if (isP08Program(raw) || isP08Edit(raw)) return p08ToTetra(decodeP08(raw).data);
  return null;
}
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
  const taken = c.extra?.program && Object.hasOwn(TAKEN, c.extra.family) ? TAKEN[c.extra.family] : null;
  if (taken) {
    const s = fromBase64(c.extra.program);
    if (s.length === taken[0]) { r.mapped.push('the whole program'); return { data: taken[1](s), report: r }; }
  }
  if (c.name) setName(d, c.name);
  voiceFromCommon(c, setterFor(BY_KEY, d, r), r, 4);
  BY_KEY.get('kbdMode').set(d, 0);
  if (c.voice?.mode === 'mono') { BY_KEY.get('unison').set(d, 1); r.mapped.push('mono (unison)'); }
  if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('effects (none on the Tetra)');
  return { data: d, report: tidy(r) };
}
function comboToCommon(d) {
  const g = (k) => COMBO_BY_KEY.get(`${k}P1`).get(d);
  const c = voiceToCommon(g, comboNameOf(d), { family: FAMILY, model: FAMILY, combo: toBase64(d), match: hashBytes(d) }, 'poly');
  c.kind = 'performance';
  c.parts = [0, 1, 2, 3].map((p) => ({ part: p + 1, name: partNameOf(d, p) || `Part ${p + 1}`, channelOffset: p }));
  return c;
}
function comboFromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.combo) { d.set(fromBase64(c.extra.combo).subarray(0, COMBO_SIZE)); r.mapped.push('the whole combo (same family)'); return { data: d, report: r }; }
  if (c.name) setNameAt(d, NAME_AT, c.name);
  for (let p = 0; p < 4; p++) voiceFromCommon(c, setterFor(COMBO_BY_KEY, d, p ? emptyReport() : r, `P${p + 1}`), p ? emptyReport() : r, 4);
  r.approximated.push('the sound on all four parts');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
const INIT_GLOBALS = () => Uint8Array.of(12, 50, 0, 0, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0, 0, 14, 14, 14, 14, 0);
function simulate() {
  const st = { edit: initProgram(), comboEdit: initCombo(), slots: new Map(), combos: new Map(), globals: INIT_GLOBALS() };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || (() => { const d = initProgram(); setName(d, `Program ${b + 1}-${p + 1}`); return d; })();
  const combo = (n) => st.combos.get(n) || (() => { const d = initCombo(); setNameAt(d, NAME_AT, `Combo ${n + 1}`); return d; })();
  return {
    state: st,
    handle(b) {
      if (isIdentityRequest(b)) return [IDENT.reply(0x7f, ID, 1, 5, 1)];
      if (!ours(b)) return null;
      if (b[3] === 0x05) return [programFrame(slot(b[4], b[5]), b[4], b[5])];
      if (b[3] === 0x06) return [editFrame(st.edit)];
      if (b[3] === 0x21) return [comboFrame(combo(b[4]), b[4])];
      if (b[3] === 0x38) return [comboEditFrame(st.comboEdit)];
      if (b[3] === 0x0e) return [[0xf0, DSI, ID, 0x0f, ...globalsToNibbles(st.globals), 0xf7]];
      if (isProgram(b)) { const { bank, prog, data } = decodeProgram(b); st.slots.set(`${bank}:${prog}`, data); }
      if (isEdit(b)) st.edit = decodeProgram(b).data;
      if (isCombo(b)) { const { combo: n, data } = decodeCombo(b); st.combos.set(n, data); }
      if (isComboEdit(b)) st.comboEdit = decodeCombo(b).data;
      return null;
    },
  };
}

const BANKS = [[0, 'Bank 1'], [1, 'Bank 2'], [2, 'Bank 3'], [3, 'Bank 4']];
const progLabel = (b, i) => `${b + 1}-${String(i + 1).padStart(3, '0')}`;
const comboLabel = (b, i) => `C${String(i + 1).padStart(3, '0')}`;
const VOICE_LAYOUT = ['Oscillator 1', 'Oscillator 2', 'Oscillators', 'Mixer', 'Feedback', 'Filter', 'Filter Envelope', 'Amplifier', 'Amplifier Envelope', 'Unison',
  'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4', 'Envelope 3', 'Mod 1', 'Mod 2', 'Mod 3', 'Mod 4', 'Controllers', 'Clock', 'Arpeggiator', 'Sequencer', 'Push It', 'Assignable Parameters'];
const LAYOUT = ['Program', ...VOICE_LAYOUT].map((group) => ({ group })).concat(['Sequencer Steps', 'Sequencer Steps (B)'].map((group) => ({ group, wide: true })));
// 'Program' last: in a combo it holds only part 1's editor byte (the combo has no split point or keyboard mode)
const COMBO_LAYOUT = [...VOICE_LAYOUT, 'Program'].map((group) => ({ group })).concat([1, 2, 3, 4].map((n) => ({ group: `Sequencer Steps (Part ${n})`, wide: true })));
const ch = (ctx) => (ctx?.channel ?? 0);
const nameBox = (label, at, nrpnAt) => ({
  label, length: 16, help: '16 characters, ASCII 32-126', get: (d) => nameAt(d, at), set: (d, t) => setNameAt(Uint8Array.from(d), at, t),
  ...(nrpnAt != null ? { send: (d, ctx) => Array.from({ length: 16 }, (_, i) => nrpn(ch(ctx), nrpnAt + i, d[at + i])).flat() } : {}),
});

export default {
  simulate,
  unitSetup: [dsiSysex('Hold MODE for the Global menu'), dsiParam('MIDI Parameter Receive', 'All or NRPN', 'Hold MODE for the Global menu')],
  coverage: 'Edits the Tetra programs (both layers, the 4 x 16-step sequencers as step grids, the name) and combos, live. Reads and stores the 512 programs and 128 combos. Also the 20 globals and a MIDI channels page for Multi Mode. Checked with its own OS 1.5 in an emulator, not on hardware.',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity: IDENT.identity,
  describeIdentity: IDENT.describeIdentity,
  minGap: 15,
  recognise: (raw) => isProgram(raw) || isEdit(raw) || isCombo(raw) || isComboEdit(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID,
  isRequest: (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && [0x05, 0x06, 0x0e, 0x21, 0x38].includes(raw[3]),
  describe: (raw) => {
    if (!raw || raw[0] !== 0xf0 || raw[1] !== DSI || raw[2] !== ID) return null;
    if (isProgram(raw)) return `Tetra program ${progLabel(raw[4], raw[5])} ${nameOf(decodeProgram(raw).data)}`;
    if (isEdit(raw)) return `Tetra edit buffer ${nameOf(decodeProgram(raw).data)}`;
    if (isCombo(raw)) return `Tetra combo ${raw[4] + 1} ${comboNameOf(decodeCombo(raw).data)}`;
    if (isComboEdit(raw)) return `Tetra combo edit buffer ${comboNameOf(decodeCombo(raw).data)}`;
    return { 0x05: 'Tetra program request', 0x06: 'Tetra edit buffer request', 0x0e: 'Tetra globals request', 0x0f: 'Tetra globals', 0x21: 'Tetra combo request', 0x38: 'Tetra combo edit buffer request' }[raw[3]] ?? null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    if (isCombo(m) || isComboEdit(m)) { const r = decodeCombo(m); return [{ key: String(i), label: r.combo != null ? `Combo ${r.combo + 1}` : 'Combo edit buffer', name: comboNameOf(r.data), object: 'combo', data: r.data, msgs: [m] }]; }
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT, sections: PROGRAM_SECTIONS,
      name: nameOf,
      nameField: nameBox('Name', NAME_AT, NAME_AT),
      request: () => requestEdit(), match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => (p.nrpn != null ? nrpn(ch(ctx), p.nrpn, v) : null),
      sendAll: { label: 'Send to the edit buffer', build: (data) => editFrame(data) },
      toSyx: (data) => editFrame(data),
      // (also a Mopho or Prophet '08 program)
      fromSyx: (msgs) => { for (const m of msgs) { const d = isProgram(m) || isEdit(m) ? decodeProgram(m).data : foreignProgram(m); if (d) return d; } return null; },
      groupInfo: {
        'Sequencer Steps': stepGrid(), 'Sequencer Steps (B)': stepGrid('B'),
        Program: { note: 'Layer B plays in Stack and Split; in combos and Multi Mode only layer A.' },
        'Assignable Parameters': { note: 'The program parameters the four assignable knobs edit.' },
      },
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
      key: 'combo', page: 'Combo', icon: '▦', label: 'Combo', size: COMBO_SIZE, init: initCombo, params: COMBO_PARAMS, cols: 3, layout: COMBO_LAYOUT, sections: COMBO_SECTIONS,
      name: comboNameOf,
      nameField: [nameBox('Combo name', NAME_AT, 512 + NAME_AT), nameBox('Part 2', 256 + NAME_AT), nameBox('Part 3', 512 + NAME_AT), nameBox('Part 4', 768 + NAME_AT)],
      request: () => requestComboEdit(), match: isComboEdit, decode: (raw) => decodeCombo(raw).data,
      sendParam: (p, v, data, ctx) => (p.nrpn != null ? nrpn(ch(ctx), p.nrpn, v) : null),
      sendAll: { label: 'Send to the combo edit buffer', build: (data) => comboEditFrame(data) },
      toSyx: (data) => comboEditFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isCombo(m) || isComboEdit(m)) return decodeCombo(m).data; return null; },
      groupInfo: Object.fromEntries([1, 2, 3, 4].map((n) => [`Sequencer Steps (Part ${n})`, stepGrid(`P${n}`)])),
      warning: () => 'Live edits reach the combo while the Tetra is in Combo mode; part names travel with the whole combo (Send).',
      multi: {
        page: 'MIDI channels', label: 'Parts', count: 4, section: (i) => `p${i + 1}voice`, partLabel: (i) => `Part ${i + 1}`,
        columns: [{ label: 'Volume', params: ['Voice Volume'] }, { label: 'Pan Spread', params: ['Pan Spread'] }, { label: 'Key Assign', params: ['Key Assign'] }],
        note: 'With Multi Mode on (Global), part 1 plays on the Tetra\'s MIDI channel and parts 2-4 on the next three.',
      },
      slots: {
        label: 'Combos', banks: [[0, 'Combos']], count: 128, slotLabel: comboLabel, needs: 'reply',
        fetch: (api, b, i) => api.request(requestCombo(i), (raw) => isCombo(raw) && raw[4] === i, (raw) => decodeCombo(raw).data),
        fetchName: (api, b, i) => api.request(requestCombo(i), (raw) => isCombo(raw) && raw[4] === i, (raw) => comboNameOf(decodeCombo(raw).data)),
        store: (b, i, ctx, data) => comboFrame(data, i),
        writable: () => true,
        note: () => 'Edit reads a combo; Store writes the editor\'s combo into the slot.',
      },
      toCommon: comboToCommon, fromCommon: comboFromCommon,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: INIT_GLOBALS, params: GLOBALS, cols: 2,
      name: () => '',
      request: () => requestGlobals(), match: isGlobals, decode: decodeGlobals,
      sendParam: (p, v, data, ctx) => (p.nrpn != null ? nrpn(ch(ctx), p.nrpn, v) : null),
      warning: () => 'The Tetra sends its globals on request and takes them as NRPN changes: each change here is sent as one.',
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: () => requestEdit(), needs: 'reply' },
    { label: 'Combo edit buffer', bytes: () => requestComboEdit(), needs: 'reply' },
    { label: 'Globals', bytes: () => requestGlobals(), needs: 'reply' },
  ],
  fullDump: [
    ...BANKS.flatMap(([b, label]) => Array.from({ length: 128 }, (_, i) => ({ label: `Program ${progLabel(b, i)}`, bytes: () => requestProgram(b, i), expect: 1, timeout: 3000, seconds: 0.1,
      accept: (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, entry: label }))),
    ...Array.from({ length: 128 }, (_, i) => ({ label: `Combo ${i + 1}`, bytes: () => requestCombo(i), expect: 1, timeout: 3000, seconds: 0.2,
      accept: (raw) => isCombo(raw) && raw[4] === i, entry: 'Combos' })),
    { label: 'Globals', bytes: () => requestGlobals(), expect: 1, timeout: 3000, seconds: 0.1, accept: isGlobals },
  ],
};

export const _test = { MAP, CAT, BY_KEY, COMBO_BY_KEY, A_ONLY, PART1_ONLY, NOT_IN_COMBO, GLOBAL_ROWS, simulate, toCommon, fromCommon, comboToCommon, comboFromCommon };
