// Sequential Prophet Rev2 (2017; 8 or 16 voices, keyboard and desktop module): the Prophet '08's successor, two DCOs,
// a sub and noise per voice, the Curtis low-pass filter (2 / 4 pole), three envelopes, four LFOs, eight mod slots and
// five fixed mods, a digital effect, unison with chord memory, an arpeggiator, a 4-track gated sequencer and a 64-step
// poly sequencer of up to six notes a step; two layers (A / B: Stack A+B or Split A|B); 8 banks of 128 programs (U1-U4,
// F1-F4) of 2048 bytes (layer A's 1024 parameters, then layer B's). Everything comes from its own Main OS 1.2.5 (a
// readable PIC32MZ image: re/sequential/rev2) through the generated dsi-rev2-data.js (tools/sequential/rev2_extract.mjs):
// each parameter's NRPN, range, default, name and the text the Rev2 shows for each value. What the OS does with what it
// receives (the receive clamp, the format upgrade, the setter's limits, the dumps' last bytes, the requests) was run in
// an emulator of the OS (tools/sequential/rev2_emu.py, check_rev2.mjs). docs/devices/dsi-rev2.md.
//
// SysEx (F0 01 2F ...): 05 bank program request, 06 edit buffer request, 0E globals request; 02 bank program <2339
// packed: bytes 0-2045>, 03 <2339> the edit buffer, 0F <34 bytes> the globals (one byte each). Identity reply F0 7E ch 06
// 02 01 2F 01 00 00 01 02 05 F7 (1.2.5 as three bytes), then NRPN 4191 = 0 (8 voices) / 1 (16 voices).
// F0 7E .. 08 01: a user tuning (taken, never sent; not in the manual: dsi-mts-tuning.js).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { DSI, packMS, unpackMS, nrpn, dsiIdentity, isIdentityRequest, pitchOf } from './dsi-common.js';
import { LISTS, PROGRAM, NAME_DEFAULT, DESCRIPTOR, POLY, DEPENDENT, GLOBALS as GLOBAL_ROWS, KEPT } from './dsi-rev2-data.js';
import { dsiCable, dsiParam } from './unit-setup-common.js';
import { dsiTunings } from './dsi-mts-tuning.js';
import { dsiLayers } from './dsi-layers.js';
import { programToRev2, foreignProgram } from './dsi-import.js';

export const ID = 0x2f;
export const LAYER = 1024;
/** The edit buffer: layer A's 1024 parameters, then layer B's (0x8000236C). */
export const PROGRAM_SIZE = 2048;
/** What a dump carries: words 0-2045 (the packer / unpacker 0x9D0B6A14 / 0x9D0B6BD0). */
export const DUMP_SIZE = 2046;
export const NAME_AT = 235;
const NAME_LENGTH = 20;
const NAME_NRPN = 256; // the OS sends name character i as NRPN 256 + i (127 + i is taken too)
const FORMAT_AT = 233, FORMAT = 3, BPM_AT = 130, TIME_SIG_AT = 131, FX_TYPE_AT = 115, UNISON_AT = 123;
const LFO_FREQ_AT = 53, LFO_SYNC_AT = 69;
const SEQ_DEST_AT = 111, GATED_AT = 140, POLY_AT = 256, STEPS = 64, LANES = 6, BIT7 = 0x80;
/** Program-level settings: the OS reads layer A's only (A/B Mode, Split Point; the edit layer the program load restores). */
const A_ONLY = [230, 231, 232];
const BANKS = [[0, 'U1'], [1, 'U2'], [2, 'U3'], [3, 'U4'], [4, 'F1'], [5, 'F2'], [6, 'F3'], [7, 'F4']];
/** Panel controls (not in the manual; the play state 0x9D0ABCC4; nothing is stored): the edit layer 0 A, 1 B, 2 both,
 *  and the note that transposes the poly sequence (60: as written). */
export const EDIT_LAYER_NRPN = 4190, TRANSPOSE_NRPN = 4189;
const progLabel = (b, i) => `${BANKS[b]?.[1] ?? b + 1} P${String(i).padStart(3, '0')}`;
const ch = (ctx) => ctx?.channel ?? 0;

// ------------------------------------------------------------------ what the OS does to a program it takes
/** The receive clamp (0x9D0CAEB0): each of the 1024 parameters of both layers over its maximum -> its default; BPM
 *  under 30 -> 120. */
function clampWords(w) {
  for (const o of [0, LAYER]) {
    for (let p = 0; p < LAYER; p++) if (w[o + p] > DESCRIPTOR.max[p]) w[o + p] = DESCRIPTOR.def[p];
    if (w[o + BPM_AT] < 30) w[o + BPM_AT] = 120;
  }
  return w;
}
// The format upgrade (0x9D0C3B2C (format, layer), run with layer A's format at every program load and received edit
// buffer). Formats 0-2: a synced LFO's frequency moves to the new sync steps. Layer A by its Time Sig and the step the
// frequency falls in (frequency / 9, 15 at most). Layer B by the step its Time Sig falls in (an OS slip: the code takes
// layer A's switch through the step function): step 0 (Time Sig 0-8) by the raw frequency, steps 2-4 / 6-8 by the
// frequency's step, step 10 by layer A's frequency's step; Time Sig 9-12 (step 1) none. Formats 0-1: FX Type 2 and up
// + 1 (DDL Stereo came in at 2). Run in unicorn on 250 random programs (check_rev2.mjs).
const UP0 = { 1: 0, 2: 9, 4: 18, 5: 27, 6: 36, 7: 45, 8: 54, 9: 63, 10: 72, 11: 81, 12: 90, 13: 99, 14: 108, 15: 126 };
const UP2 = { 0: 9, 1: 18, 2: 36, 3: 45, 4: 54, 5: 63, 6: 72, 7: 81, 8: 90, 9: 99, 10: 108, 11: 117, 12: 126, 14: 135 };
const UP6 = { 0: 18, 1: 36, 2: 54, 3: 63, 4: 72, 5: 81, 6: 90, 7: 99, 8: 108, 9: 117, 10: 126, 12: 135 };
const UP10 = { 0: 36, 1: 54, 2: 72, 3: 81, 4: 90, 5: 99, 6: 108, 7: 117, 8: 126, 10: 135 };
const UP_A = { 0: UP0, 2: UP2, 3: UP2, 4: UP2, 6: UP6, 7: UP6, 8: UP6, 10: UP10 };
export function upgradeWords(w, format = w[FORMAT_AT]) {
  w[FORMAT_AT] = FORMAT;
  if (format < 3) {
    for (let k = 0; k < 4; k++) {
      const t = UP_A[w[TIME_SIG_AT]];
      if (!w[LFO_SYNC_AT + k] || !t) continue;
      const n = t[Math.min(15, Math.floor(w[LFO_FREQ_AT + k] / 9))];
      if (n !== undefined) w[LFO_FREQ_AT + k] = n;
    }
  }
  if (format < 2 && w[FX_TYPE_AT] > 1) w[FX_TYPE_AT] += 1;
  w[LAYER + FORMAT_AT] = FORMAT;
  if (format < 3) {
    const step = (v) => Math.min(15, Math.floor(v / 9));
    for (let k = 0; k < 4; k++) {
      if (!w[LAYER + LFO_SYNC_AT + k]) continue;
      const g = step(w[LAYER + TIME_SIG_AT]), f = w[LAYER + LFO_FREQ_AT + k];
      const n = g === 0 ? UP0[f] : g >= 2 && g <= 4 ? UP2[step(f)] : g >= 6 && g <= 8 ? UP6[step(f)] : g === 10 ? UP10[step(w[LFO_FREQ_AT + k])] : undefined;
      if (n !== undefined) w[LAYER + LFO_FREQ_AT + k] = n;
    }
  }
  if (format < 2 && w[LAYER + FX_TYPE_AT] > 1) w[LAYER + FX_TYPE_AT] += 1;
  return w;
}
/** After a load or a received edit buffer: a tie on step 1 (lane 1's note bit 7) is cleared, in both layers (0x9D0D8EC8). */
function clearFirstTie(w) { for (const o of [0, LAYER]) w[o + POLY_AT] &= 0x7f; return w; }
const viaWords = (fn) => (d) => { const w = Uint16Array.from(d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE)); fn(w); for (let i = 0; i < PROGRAM_SIZE; i++) d[i] = w[i] & 0xff; return d; };
export const clampProgram = viaWords(clampWords);
export const upgradeProgram = viaWords((w) => upgradeWords(w, w[FORMAT_AT]));

const loadWords = (w) => { upgradeWords(w, w[FORMAT_AT]); clearFirstTie(w); clampWords(w); };
/** A stored program as the Rev2 loads it (a program change, 0x9D0C4B00: read 0x9D0C47DC, upgraded with layer A's format,
 *  step 1's tie cleared, then clamped 0x9D0E3E20). */
export const loadProgram = viaWords(loadWords);
/** A program as the Rev2 stores it (02: clamped, stored 0x9D0C519C); takeStored also loads it back, as the edit buffer
 *  then holds it. */
export const storeProgram = viaWords(clampWords);
export const takeStored = viaWords((w) => { clampWords(w); loadWords(w); });
/** An edit buffer as the Rev2 takes it (03, 0x9D0DC320): clamped, upgraded with layer A's format, step 1's tie cleared,
 *  clamped again (0x9D0E3E20), as a stored program is. */
export const takeProgram = viaWords((w) => { clampWords(w); loadWords(w); });

// ------------------------------------------------------------------ parameters from the OS's tables
const NOTE_TEXTS = LISTS[POLY.note];
const valueSpec = (kind, a, b) => (kind === 'L' ? { options: LISTS[a].map((t, v) => [v, t.trim() || String(v)]) }
  : kind === 'o' ? { format: (v) => (v - a > 0 && b ? `+${v - a}` : String(v - a)) } : {});
const sectionOf = (group) => (/^(Oscillator|Mixer|Low-Pass|Filter Env|Amp Env|Glide)/.test(group) ? 'osc'
  : /^(Aux|LFO|Mod |Mod Wheel|Pressure|Breath|Velocity|MIDI Foot)/.test(group) ? 'mod'
    : /^(Effects|Unison|Misc|Program)/.test(group) ? 'fx' : /^(Arpeggiator|Sequencer|Gated)/.test(group) ? 'arp' : 'fx');
const HELP = {
  2: 'The panel stops at +50 (100); the Rev2 takes 101 by NRPN and shows it as 51.',
  3: 'The panel stops at +50 (100); the Rev2 takes 101 by NRPN and shows it as 51.',
  [BPM_AT]: '30-250: the Rev2 makes a lower value 30 (and a program read with less than 30, 120).',
  [FORMAT_AT]: 'The program format. The Rev2 brings older programs (below 3) up to date when it loads them; the editor does the same.',
  230: 'The layer the panel edits. A change here changes the panel (not in the manual). A program keeps it only with the global Save Edit B on. A + B needs A/B Mode on Stack or Split.',
  231: 'One setting for the whole program (layer A\'s).',
  232: 'One split point for the whole program (layer A\'s).',
  118: 'Its name and texts follow FX Type (Delay Time, Chorus Rate, Reverb Time...). With FX Sync on, a delay shows the FX Sync Rate here.',
  119: 'Its name follows FX Type (Delay Feedback, Chorus Depth, Reverb Tone...). For Ring Mod: Off at 0, On above.',
  126: 'Chord memory: the notes Unison Mode Chord plays (127 = no note).',
};
const fxType = (d, o) => d[o + FX_TYPE_AT];
function dynamicFor(p, o) {
  if (p >= LFO_FREQ_AT && p < LFO_FREQ_AT + 4) {
    const synced = LISTS[DEPENDENT.lfoSync].map((t, v) => [v, t]);
    return (d) => (d[o + p + 16] ? { options: synced } : {});
  }
  if (p >= GATED_AT && p < GATED_AT + 64) {
    const t = Math.floor((p - GATED_AT) / 16);
    const pitch = LISTS[DEPENDENT.seqPitch[t]].map((x, v) => [v, x]);
    const plain = LISTS[PROGRAM.find((r) => r[0] === p)[7]].map((x, v) => [v, x]);
    return (d) => ({ options: d[o + SEQ_DEST_AT + t] >= 1 && d[o + SEQ_DEST_AT + t] <= 3 ? pitch : plain });
  }
  if (p === 118) return (d) => ({ label: d[o + 120] && fxType(d, o) >= 1 && fxType(d, o) <= 3 ? DEPENDENT.fxParam1Sync : DEPENDENT.fxParam1[fxType(d, o)] ?? 'FX Param 1' });
  if (p === 119) return (d) => (fxType(d, o) === 11 ? { label: DEPENDENT.fxParam2[11], format: (v) => (v ? 'On' : 'Off') } : { label: DEPENDENT.fxParam2[fxType(d, o)] ?? 'FX Param 2' });
  return null;
}
const LAYER_GROUP = (g, layer) => (layer && g === 'Gated Sequencer' ? 'Gated Sequencer (B)' : g);
function layerParams(layer) {
  const o = LAYER * layer, l = layer ? 'b' : 'a';
  const out = [];
  for (const [p, n, label, group, , max, kind, a, b] of PROGRAM) {
    if (layer && A_ONLY.includes(p)) continue;
    const offset = o + p;
    const base = { group: LAYER_GROUP(group, layer), offset, size: 1, number: offset, nrpn: n == null ? null : n + 2048 * layer, section: `${l}${p >= GATED_AT && p < GATED_AT + 64 ? 'gseq' : sectionOf(group)}` };
    const spec = valueSpec(kind, a, b);
    const q = { ...base, key: `${l}${p}`, label, ...spec };
    if (!spec.options) Object.assign(q, { min: p === BPM_AT ? 30 : 0, max, control: 'knob' });
    else if (spec.options.length === 2 && /On\/Off|Key Sync|Sync|Repeat|Note Reset|Relatch|Poles/.test(label) && spec.options[1][1] === 'On') q.control = 'switch';
    if (HELP[p]) q.help = HELP[p];
    if (p >= 127 && p <= 129) q.help = HELP[126];
    if (p === FORMAT_AT) q.readOnly = true;
    if (p === 230) q.send = (v, ctx) => nrpn(ch(ctx), EDIT_LAYER_NRPN, v);
    const dyn = dynamicFor(p, o);
    if (dyn) q.dynamic = dyn;
    out.push({ ...q, get: (d) => d[offset], set: (d, v) => { d[offset] = v; } });
  }
  return out;
}

// ------------------------------------------------------------------ the poly sequencer: 64 steps of up to 6 notes
// Note lane k: parameter 256 + 128k + step; its velocity 64 further (NRPN = parameter + 20). As the OS's sequencer reads
// them (0x9D0D9470): a note byte's low 7 bits are the note, a velocity byte's low 7 bits the velocity (0 = no note in that
// lane; the screen shows lane 1's 0 as "Rest"). Lane 1's note bit 7 is a tie (the step starts nothing and holds the
// notes before; the screen shows a lane's note with bit 7 as "Tie" and its velocity as "---"); lane 1's velocity bit 7
// marks a step in use: the sequence ends at the first step without it (0x9D0D8C1C). The recorder sets bit 7 on each
// tied lane's note and writes 128 + velocity (0x9D0D8EC8 / 0x9D0D9044); the bits 7 of lanes 2-6 are not played.
// Unison plays lane 1 only. A program load clears a tie on step 1 (0x9D0D8EC8).
export const noteAt = (layer, k, s) => LAYER * layer + POLY_AT + 128 * k + s;
export const velocityAt = (layer, k, s) => LAYER * layer + POLY_AT + 128 * k + 64 + s;
/** Steps in use: up to lane 1's first velocity without bit 7 (0x9D0D8C1C). */
export const sequenceLength = (d, layer = 0) => { for (let s = 0; s < STEPS; s++) if (!(d[velocityAt(layer, 0, s)] & BIT7)) return s; return STEPS; };
export function setSequenceLength(d, length, layer = 0) {
  for (let s = 0; s < STEPS; s++) { const a = velocityAt(layer, 0, s); d[a] = s < length ? d[a] | BIT7 : d[a] & ~BIT7; }
  return d;
}
/** The sequence as the OS plays it: [{used, tie, notes: [[note, velocity]]}] up to the length (notes untransposed). */
export function readSequence(d, layer = 0) {
  const length = sequenceLength(d, layer), lanes = d[LAYER * layer + UNISON_AT] ? 1 : LANES;
  return Array.from({ length }, (_, s) => {
    const tie = s > 0 && !!(d[noteAt(layer, 0, s)] & BIT7), notes = [];
    if (!tie) for (let k = 0; k < lanes; k++) { const v = d[velocityAt(layer, k, s)] & 0x7f; if (v) notes.push([d[noteAt(layer, k, s)] & 0x7f, v]); }
    return { used: true, tie, notes };
  });
}
const noteName = (v) => NOTE_TEXTS[v] ?? String(v);
function polyParams(layer) {
  const l = layer ? 'b' : 'a', suffix = layer ? ' (B)' : '', out = [];
  for (let s = 0; s < STEPS; s++) {
    const tb = noteAt(layer, 0, s);
    out.push({ key: `${l}s${s + 1}tie`, label: `Step ${s + 1} Tie`, group: `Poly Seq Notes${suffix}`, offset: tb, size: 1, number: tb, nrpn: 2048 * layer + (tb - LAYER * layer) + 20, section: `${l}pseq`,
      options: [[0, '-'], [1, POLY.tie]], help: 'Holds the notes of the step before: this step starts nothing (lane 1\'s note bit 7; set on all six lanes, as the Rev2 records a tied chord).',
      bitByte: tb, get: (d) => d[tb] >> 7,
      set: (d, v) => { for (let k = 0; k < LANES; k++) { const a = noteAt(layer, k, s); d[a] = (d[a] & 0x7f) | (v ? BIT7 : 0); } },
      send: (v, ctx, d) => Array.from({ length: LANES }, (_, k) => nrpn(ch(ctx), 2048 * layer + POLY_AT + 128 * k + s + 20, d[noteAt(layer, k, s)])).flat() });
    for (let k = 0; k < LANES; k++) {
      const nb = noteAt(layer, k, s), vb = velocityAt(layer, k, s), nn = 2048 * layer + (nb - LAYER * layer) + 20, vn = 2048 * layer + (vb - LAYER * layer) + 20;
      out.push({ key: `${l}s${s + 1}n${k + 1}`, label: `Step ${s + 1} Note ${k + 1}`, group: `Poly Seq Notes${suffix}`, offset: nb, size: 1, number: nb, nrpn: nn, section: `${l}pseq`,
        options: NOTE_TEXTS.slice(0, 128).map((t, v) => [v, t]), bitByte: nb,
        get: (d) => d[nb] & 0x7f, set: (d, v) => { d[nb] = (d[nb] & BIT7) | (v & 0x7f); } });
      out.push({ key: `${l}s${s + 1}v${k + 1}`, label: `Step ${s + 1} Velocity ${k + 1}`, group: `Poly Seq Velocities${suffix}`, offset: vb, size: 1, number: vb, nrpn: vn, section: `${l}pseq`,
        min: 0, max: 127, control: 'knob', format: (v) => (v ? String(v) : k === 0 ? 'Rest' : 'Off'), bitByte: vb,
        help: k === 0 ? 'Rest: the step plays nothing. Length sets where the sequence ends.' : 'Off: no note in this lane.',
        get: (d) => d[vb] & 0x7f,
        set: k === 0 ? (d, v) => { d[vb] = (d[vb] & BIT7) | (v & 0x7f); } : (d, v) => { d[vb] = v ? BIT7 | (v & 0x7f) : 0; } });
    }
  }
  const len = velocityAt(layer, 0, 0);
  out.push({ key: `${l}seqLength`, label: 'Poly Seq Length', group: layer ? 'Sequencer' : 'Sequencer', offset: len, size: 1, number: len, section: `${l}arp`, min: 0, max: STEPS, control: 'knob', relayout: true,
    help: 'Steps in use (lane 1\'s velocity bit 7 on each step before the end).',
    get: (d) => sequenceLength(d, layer), set: (d, v) => { setSequenceLength(d, v, layer); },
    send: (v, ctx, d) => Array.from({ length: STEPS }, (_, s) => nrpn(ch(ctx), 2048 * layer + POLY_AT + 64 + s + 20, d[velocityAt(layer, 0, s)])).flat() });
  return out;
}
export const PARAMS = [...layerParams(0), ...polyParams(0), ...layerParams(1), ...polyParams(1)];
// the Generator page (generic/generator.js): parts as the Program page's cards, for each layer (a parameter's section
// starts with its layer's letter), and A/B Mode with the split point; the edit layer (the panel's, not the sound) and
// a tie on step 1 (the Rev2 clears it when it takes a program) are left alone; the unison notes (the chord memory: no
// NRPN) are generated as lists, so the morpher sends the whole program once, half way, not at every step
const GEN_MODS = Array.from({ length: 8 }, (_, i) => `Mod ${i + 1}`);
const genLayerParts = (rows) => ['a', 'b'].flatMap((l) => rows.map(([key, label, groups]) => {
  const set = new Set(groups);
  return { key: `${l}${key}`, label: `${l.toUpperCase()} ${label}`, test: (p) => p.section?.[0] === l && set.has(p.group) };
}));
export const GENERATOR = {
  parts: [
    ...genLayerParts([
      ['osc', 'Oscillators & Glide', ['Oscillator 1', 'Oscillator 2', 'Glide']], ['mixer', 'Mixer', ['Mixer']], ['filter', 'Filter', ['Low-Pass Filter']],
      ['env', 'Envelopes', ['Filter Envelope', 'Amp Envelope', 'Aux Envelope']], ['lfo', 'LFOs', ['LFO 1', 'LFO 2', 'LFO 3', 'LFO 4']],
      ['mod', 'Mod Matrix', [...GEN_MODS, 'Mod Wheel', 'Pressure', 'Breath', 'Velocity', 'MIDI Foot']], ['fx', 'Effects', ['Effects']],
      ['unison', 'Unison & Misc', ['Unison', 'Misc Parameters']], ['arp', 'Arpeggiator', ['Arpeggiator']],
      ['seq', 'Sequencer', ['Sequencer', 'Gated Sequencer', 'Gated Sequencer (B)', 'Poly Seq Notes', 'Poly Seq Notes (B)', 'Poly Seq Velocities', 'Poly Seq Velocities (B)']],
    ]),
    { key: 'layers', label: 'A/B Mode & Split', groups: ['Program'] },
  ],
  exclude: ['a230', 'as1tie', 'bs1tie'],
  discrete: (p) => !p.send && p.nrpn == null,
  shorter: true,
};
const SECTIONS = ['a', 'b'].flatMap((l) => [['osc', 'Oscillators & Filter'], ['mod', 'Modulation'], ['fx', 'Effects & Misc'], ['arp', 'Arp & Sequencer'], ['gseq', 'Gated Seq'], ['pseq', 'Poly Seq']]
  .map(([k, label]) => ({ key: `${l}${k}`, label: `${l.toUpperCase()} ${label}` })));

// ------------------------------------------------------------------ globals: the 0E reply's 34 bytes
const G_GROUP = (g) => ([0, 1, 16].includes(g) ? 'Tuning' : [2, 3, 4, 5, 6, 7, 8, 9, 11, 21, 22, 26, 25].includes(g) ? 'MIDI' : [13, 15, 23, 24].includes(g) ? 'Pedals' : [17, 18].includes(g) ? 'Keyboard' : g === 10 || g >= 28 ? 'Not used' : 'Global');
const G_HELP = {
  2: 'With Multi Mode on, layer B plays on the next channel.',
  16: '1 is equal temperament, 2-17 the 16 alternative tunings (the Rev2 shows the scale\'s name).',
  21: 'Layer A on the MIDI channel, layer B on the next one.',
  27: 'Programs remember which layer the panel was editing (Edit Layer).',
};
const UNUSED = 'In the globals reply, but the Rev2 shows it in no menu and never reads it.';
export const GLOBALS = GLOBAL_ROWS.map(([g, n, menu, , , max, texts]) => {
  const label = menu || (g === 10 ? 'Out / Thru' : `Global ${g}`);
  const p = { key: `g${g}`, label, group: G_GROUP(g), offset: g, size: 1, number: g, nrpn: n, section: 'settings' };
  const plain = texts.every((t, v) => t === String(v));
  const q = plain && max > 1 ? { ...p, min: 0, max, control: 'knob' } : { ...p, options: texts.map((t, v) => [v, g === 16 ? `${v + 1}.` : t.trim()]) };
  if (g === 10 || g >= 28) Object.assign(q, { readOnly: true, help: g >= 30 ? `${UNUSED} NRPN ${n} sets it.` : UNUSED });
  else if (G_HELP[g]) q.help = G_HELP[g];
  if (q.options?.length === 2 && q.options[1][1] === 'On') q.control = 'switch';
  return { ...q, get: (d) => d[g], set: (d, v) => { d[g] = v; } };
});
export const GLOBAL_COUNT = 34;
export const initGlobals = () => Uint8Array.from(GLOBAL_ROWS.map((r) => r[4]));

// ------------------------------------------------------------------ messages
const IDENT = dsiIdentity([ID], 'Prophet Rev2');
/** The identity reply of OS 1.2.5 (0x9D0DC320): F0 7E ch 06 02 01 2F 01 00 00 01 02 05 F7 (ch 7F with MIDI channel All). */
export const identityReply = (chn) => [0xf0, 0x7e, chn & 0x7f, 0x06, 0x02, DSI, ID, 0x01, 0x00, 0x00, 0x01, 0x02, 0x05, 0xf7];
const describeIdentity = (raw) => (IDENT.identity(raw) ? `Prophet Rev2 (main OS ${raw[10]}.${raw[11]}.${raw[12]})` : null);
/** The dump's packed bytes as the packer 0x9D0B6A14 sends them: all 2048 bytes packed, the last group's header (whose
 *  bits 2-3 are bit 7 of words 2046-2047) and its first two bytes only: 2339 MIDI bytes. */
const packDump = (d) => packMS(Array.from(d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE))).slice(0, 2339);
export const requestProgram = (bank, prog) => [0xf0, DSI, ID, 0x05, bank & 7, prog & 0x7f, 0xf7];
export const requestEdit = () => [0xf0, DSI, ID, 0x06, 0xf7];
export const requestGlobals = () => [0xf0, DSI, ID, 0x0e, 0xf7];
export const programFrame = (d, bank, prog) => [0xf0, DSI, ID, 0x02, bank & 7, prog & 0x7f, ...packDump(d), 0xf7];
export const editFrame = (d) => [0xf0, DSI, ID, 0x03, ...packDump(d), 0xf7];
/** Layer B's lane-6 velocities of steps 61-64 (words 2044-2047): an edit buffer dump does not set them (the receiver
 *  counts 2337 of the 2339 packed bytes and reads the last two from its buffer, at 2337-2338, before they arrive: only
 *  their bit 7 is the dump's; words 2046-2047 are not in a dump), so each goes by its NRPN after the dump (3088-3091). */
export const TAIL = [2044, 2045, 2046, 2047];
export const tailNrpns = (d, ctx) => TAIL.flatMap((w) => nrpn(ch(ctx), 2048 + (w - LAYER) + 20, d[w]));
/** For a program dump (02), whose receiver reads words 2044-2045 from its SysEx buffer before those bytes arrive (the
 *  buffer starts over after the command byte: bank, program, 2336 packed bytes, the last header at 2338, then 2339-2340
 *  are read; bit 7 comes from the header): a SysEx the Rev2 ignores (F0 7D, the non-commercial ID: collected, never acted
 *  on) that leaves their low 7 bits at 2339-2340. Words 2046-2047 the receiver keeps from the edit buffer: their NRPNs go
 *  first. Checked in the emulator (check_rev2.mjs): the stored program matches in all 2048 bytes. */
export const storePrimer = (d) => { const m = new Array(2342).fill(0); m[0] = 0xf0; m[1] = 0x7d; m[2340] = d[2044] & 0x7f; m[2341] = d[2045] & 0x7f; return [...m, 0xf7]; };
export const storeMessages = (d, bank, prog, ctx) => [...TAIL.slice(2).flatMap((w) => nrpn(ch(ctx), 2048 + (w - LAYER) + 20, d[w])), storePrimer(d), programFrame(d, bank, prog)];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[raw.length - 1] === 0xf7;
const PACKED = 2339;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 6 + PACKED + 1;
export const isEdit = (raw) => ours(raw) && raw[3] === 0x03 && raw.length === 4 + PACKED + 1;
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && raw.length >= 4 + GLOBAL_COUNT + 1;
/** A program message as the Rev2 sends it: words 0-2045, and bit 7 of words 2046-2047 from the last header (their low
 *  bits kept from `base`). */
export function decodeProgram(raw, base) {
  const d = base ? Uint8Array.from(base.subarray ? base.subarray(0, PROGRAM_SIZE) : base.slice(0, PROGRAM_SIZE)) : initProgram();
  const at = isProgram(raw) ? 6 : isEdit(raw) ? 4 : -1;
  if (at < 0) throw new Error('Not a Prophet Rev2 program message.');
  const body = raw.slice(at, -1);
  d.set(unpackMS(body, DUMP_SIZE));
  const last = body[body.length - 3];
  for (const k of [2, 3]) d[2044 + k] = (d[2044 + k] & 0x7f) | (((last >> k) & 1) << 7);
  return isProgram(raw) ? { bank: raw[4], prog: raw[5], data: d } : { data: d };
}
export const decodeGlobals = (raw) => { const d = initGlobals(); d.set(raw.slice(4, 4 + GLOBAL_COUNT)); return d; };
const nameIn = (d, layer) => String.fromCharCode(...Array.from(d.subarray(LAYER * layer + NAME_AT, LAYER * layer + NAME_AT + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setName(d, text, layer = 0) {
  const t = String(text).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[LAYER * layer + NAME_AT + i] = c >= 32 && c < 127 ? c : 32; }
  return d;
}
export const nameOf = (d) => nameIn(d, 0);

/** The OS's Basic Program (0x9D0CA9C0): every parameter's default in both layers; layer B's name ends in B. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const layer of [0, 1]) for (let p = 0; p < LAYER; p++) d[LAYER * layer + p] = DESCRIPTOR.def[p] & 0xff;
  d[LAYER + NAME_AT + 14] = 0x42;
  return d;
}

// ------------------------------------------------------------------ translator (family "dsi-rev2"): layer A
const FAMILY = 'dsi-rev2';
const PA = (p) => PARAMS.find((q) => q.offset === p);
const u = (n, max) => Math.round((n / max) * 1000) / 1000;
const WAVES = [null, 'saw', 'saw', 'triangle', 'pulse'];
const TAKE = { init: initProgram, take: takeProgram, max: DESCRIPTOR.max };
function toCommon(d) {
  const v = (p) => d[p];
  const osc = [0, 1].filter((k) => v(4 + k)).map((k) => ({ wave: WAVES[v(4 + k)], level: k === 0 ? u(127 - v(14), 127) : u(v(14), 127), coarse: v(k) - 24, fine: v(2 + k) - 50 }));
  if (v(15)) osc.push({ wave: 'square', level: u(v(15), 127), coarse: -12, fine: 0 });
  if (v(16)) osc.push({ wave: 'noise', level: u(v(16), 127) });
  const env = (o) => ({ attack: u(v(41 + o), 127), decay: u(v(44 + o), 127), sustain: u(v(47 + o), 127), release: u(v(50 + o), 127) });
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: v(UNISON_AT) ? 'mono' : 'poly' }, osc,
    filter: { type: 'lpf', slope: v(26) ? 24 : 12, cutoff: u(v(22), 164), resonance: u(v(23), 127), envDepth: (v(32) - 127) / 127, env: env(0) },
    amp: { level: u(v(28), 127), env: env(1) },
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const whole = c.extra?.program ? programToRev2(c.extra.family, fromBase64(c.extra.program), TAKE) : null; // Prophet '08, Mopho, Tetra
  if (whole) { for (const k of ['mapped', 'approximated', 'dropped']) r[k].push(...whole[k]); return { data: whole.data, report: tidy(r) }; }
  const set = (p, x, what) => { const q = PA(p); if (!q || !Number.isFinite(x)) return; const max = q.options ? q.options.length - 1 : q.max; q.set(d, Math.max(q.min ?? 0, Math.min(max, Math.round(x)))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  const oscs = (c.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise').slice(0, 2);
  [0, 1].forEach((k) => {
    const o = oscs[k];
    if (!o) { set(4 + k, 0); return; }
    set(4 + k, { saw: 1, triangle: 3, pulse: 4, square: 4 }[o.wave] ?? 1, `oscillator ${k + 1}`);
    const p = pitchOf(o);
    if (p.coarse != null) set(k, 24 + p.coarse);
    if (p.fine != null) set(2 + k, 50 + p.fine);
  });
  if (oscs.length === 2) set(14, 64, 'oscillator mix'); else if (oscs.length === 1) set(14, 0);
  const noise = (c.osc || []).find((o) => o?.wave === 'noise');
  if (noise) set(16, (noise.level ?? 1) * 127, 'noise');
  const f = c.filter || {};
  set(22, (f.cutoff ?? 1) * 164, 'cutoff'); set(23, (f.resonance ?? 0) * 127, 'resonance');
  if (f.slope) set(26, f.slope >= 24 ? 1 : 0);
  if (f.envDepth != null) set(32, 127 + f.envDepth * 127, 'filter envelope depth');
  for (const [o, e, w] of [[0, f.env, 'filter'], [1, c.amp?.env, 'amp']]) if (e) for (const [s, at] of [['attack', 41], ['decay', 44], ['sustain', 47], ['release', 50]]) if (e[s] != null) set(at + o, e[s] * 127, `${w} ${s}`);
  if (c.amp?.level != null) set(28, c.amp.level * 127, 'level');
  if (c.voice?.mode === 'mono') { set(UNISON_AT, 1); r.mapped.push('mono (unison)'); }
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { edit: initProgram(), slots: new Map(), globals: initGlobals() };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || (() => { const d = initProgram(); setName(d, `Program ${progLabel(b, p)}`); return d; })();
  return {
    state: st,
    handle(b) {
      if (TUNINGS.isTuning(b)) { TUNINGS.take(st, b, (v) => { st.globals[16] = v; }); return null; }
      if (isIdentityRequest(b)) return [identityReply(0x7f)];
      if (!ours(b)) return null;
      if (b[3] === 0x05) return [programFrame(slot(b[4], b[5]), b[4], b[5])];
      if (b[3] === 0x06) return [editFrame(st.edit)];
      if (b[3] === 0x0e) return [[0xf0, DSI, ID, 0x0f, ...Array.from(st.globals, (x) => x & 0x7f), 0xf7]];
      if (isProgram(b)) { const d = decodeProgram(b, st.edit).data; storeProgram(d); st.slots.set(`${b[4]}:${b[5]}`, d); st.edit = takeStored(Uint8Array.from(d)); }
      if (isEdit(b)) st.edit = takeProgram(decodeProgram(b, st.edit).data);
      return null;
    },
  };
}

// ------------------------------------------------------------------ the page
const GROUPS = ['Program', 'Oscillator 1', 'Oscillator 2', 'Mixer', 'Low-Pass Filter', 'Filter Envelope', 'Amp Envelope', 'Glide', 'Aux Envelope', 'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4',
  ...Array.from({ length: 8 }, (_, k) => `Mod ${k + 1}`), 'Mod Wheel', 'Pressure', 'Breath', 'Velocity', 'MIDI Foot', 'Effects', 'Unison', 'Misc Parameters', 'Arpeggiator', 'Sequencer'];
const gatedGrid = (suffix, layer) => ({
  wide: true,
  note: 'Four tracks of 16 steps. Reset (126) starts the track over at that step; track 1 also has Rest (127). A track whose destination is an oscillator pitch shows notes (half steps).',
  pattern: ({ params }) => ({
    length: 16, stepLabel: (i) => String(i + 1),
    lanes: [0, 1, 2, 3].map((t) => ({ label: `Track ${t + 1}`, kind: 'bar', min: 0, max: t ? 126 : 127, zero: 0, names: t ? { 126: 'Reset' } : { 126: 'Reset', 127: 'Rest' },
      steps: Array.from({ length: 16 }, (_, s) => params.find((p) => p.offset === LAYER * layer + GATED_AT + 16 * t + s)) })),
  }),
});
const polyGrid = (kind, suffix, layer) => ({
  wide: true,
  note: kind === 'n' ? 'Up to six notes a step (Unison plays Note 1 only). Tie holds the notes of the step before. Steps after the length are dimmed.' : 'Off: no note in that lane; Velocity 1 Rest: the step plays nothing.',
  pattern: ({ data, params }) => {
    const byKey = new Map(params.map((p) => [p.key, p]));
    const l = layer ? 'b' : 'a';
    const lane = (kd, k) => Array.from({ length: STEPS }, (_, s) => byKey.get(`${l}s${s + 1}${kd}${k}`));
    const lanes = Array.from({ length: LANES }, (_, k) => (kind === 'n'
      ? { label: `Note ${k + 1}`, kind: 'bar', min: 0, max: 127, zero: 0, names: NOTE_TEXTS.slice(0, 128), steps: lane('n', k + 1) }
      : { label: `Velocity ${k + 1}`, kind: 'bar', min: 0, max: 127, zero: 0, ...(k === 0 ? { names: { 0: 'Rest' } } : {}), steps: lane('v', k + 1) }));
    if (kind === 'n') lanes.unshift({ label: 'Tie', kind: 'bar', min: 0, max: 1, zero: 0, names: { 1: POLY.tie }, steps: lane('tie', '') });
    return { length: STEPS, end: data ? sequenceLength(data, layer) : STEPS, stepLabel: (i) => String(i + 1), lanes };
  },
});
const nameBox = (label, layer) => ({
  label, length: NAME_LENGTH, help: '20 characters, ASCII 32-126', get: (d) => nameIn(d, layer), set: (d, t) => setName(Uint8Array.from(d), t, layer),
  send: (d, ctx, before) => {
    const at = (i) => LAYER * layer + NAME_AT + i;
    return Array.from({ length: NAME_LENGTH }, (_, i) => i).filter((i) => !before || before[at(i)] !== d[at(i)]).flatMap((i) => nrpn(ch(ctx), 2048 * layer + NAME_NRPN + i, d[at(i)]));
  },
});
const KEPT_NOTE = KEPT.map(([p]) => p);

const TUNINGS = dsiTunings({ unit: 'Prophet Rev2', family: 'dsi-rev2-tuning',
  select: 'To play in equal temperament again, set Alt. Tunings to 1 on the Global page.',
  restore: 'The maker offers a file with the 16 original tunings.' });

/** The layers' words, as the OS copies them (0x9D0CBF70: all but the program's own settings 230-234). */
const ARP_AT = 136, SEQ_TYPE_AT = 139, MODE_AT = 231;
// The sequence only, as the panel does it (0x9D0CC0BC copy, 0x9D0CC268 swap): BPM and Time Sig, Seq Type, and what belongs to the
// type: 0 the gated sequencer (its destinations, mode and steps), 1 the poly sequence. A swap with a gated sequencer takes
// the poly sequences along. The panel does not swap two different types; here both kinds change places then.
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const SEQ_CLOCK = [130, 131, SEQ_TYPE_AT], SEQ_GATED = [...range(111, 114), 138, ...range(140, 203)], SEQ_POLY = range(256, 1023);
const seqWords = (...types) => [...SEQ_CLOCK, ...(types.includes(0) ? SEQ_GATED : []), ...(types.some((t) => t !== 0) ? SEQ_POLY : [])];
const layerSequence = {
  copy(d, from) {
    const next = Uint8Array.from(d);
    for (const w of seqWords(d[LAYER * from + SEQ_TYPE_AT])) next[LAYER * (1 - from) + w] = d[LAYER * from + w];
    return next;
  },
  swap(d) {
    const next = Uint8Array.from(d);
    for (const w of seqWords(1, d[SEQ_TYPE_AT], d[LAYER + SEQ_TYPE_AT])) [next[w], next[LAYER + w]] = [d[LAYER + w], d[w]];
    return next;
  },
};
export const LAYERS = dsiLayers({ size: LAYER, sequence: layerSequence, keep: (w) => w >= 230 && w <= 234, unit: 'Prophet Rev2', banks: BANKS, count: 128, place: progLabel });
/** The layers that sound: both in Stack and Split, else the panel's. */
const heard = (d) => (d[MODE_AT] ? [0, 1] : [d[230] === 1 ? 1 : 0]);
/** Start or stop the poly sequence of the layers that sound: NRPN 164, layer B 2212 (nothing is stored). A layer on Gated
 *  has none: the Rev2 leaves its message out. */
export const seqPlay = (on, d, ctx) => heard(d).filter((l) => d[LAYER * l + SEQ_TYPE_AT] === 1).flatMap((l) => nrpn(ch(ctx), 2048 * l + 164, on ? 1 : 0));
const SEQ_ACTIONS = [
  { label: 'Play sequence', title: 'Starts the poly sequence (Seq Type must be Poly). The Rev2 turns its arpeggiator off',
    run(api) {
      const d = Uint8Array.from(api.data), out = seqPlay(true, d, api.ctx);
      if (!out.length) { api.toast('Set Seq Type to Poly first.', 'warn'); return; }
      api.send(out);
      const arp = heard(d).filter((l) => d[LAYER * l + SEQ_TYPE_AT] === 1 && d[LAYER * l + ARP_AT]);
      if (arp.length) { for (const l of arp) d[LAYER * l + ARP_AT] = 0; api.setData(d); } // (as the OS: 0x9D0A7778)
    } },
  { label: 'Stop sequence', title: 'Stops the poly sequence', run: (api) => api.send(seqPlay(false, api.data, api.ctx)) },
  { label: 'Transpose sequence', title: 'Shifts the poly sequence while it plays. Nothing is stored',
    async run(api) {
      const r = await api.form('Transpose sequence', [{ key: 'by', label: 'Half steps', type: 'select', value: '0',
        options: Array.from({ length: 49 }, (_, i) => 24 - i).map((v) => ({ value: String(v), label: v > 0 ? `+${v}` : v ? String(v) : '0 (as written)' })) }], 'Send', 'Not in the manual: found in the OS. A key can change it again.');
      if (r) api.send(nrpn(ch(api.ctx), TRANSPOSE_NRPN, 60 + Number(r.by)));
    } },
];

export default {
  simulate,
  unitSetup: [dsiCable('MIDI Sysex Cable', 'MIDI or USB, the port in use', 'GLOBAL'), dsiParam('MIDI Param Rcv', 'NRPN', 'GLOBAL')],
  coverage: 'Edits the Prophet Rev2 programs live: both layers, every named parameter. Reads and stores the 1024 programs and the globals. Writes the 16 user tunings. Checked with its own OS 1.2.5 in an emulator, not on hardware.',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity: IDENT.identity,
  describeIdentity,
  minGap: 15,
  recognise: (raw) => isProgram(raw) || isEdit(raw) || TUNINGS.isTuning(raw),
  isOwn: (raw) => (raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID) || TUNINGS.isTuning(raw),
  skipOnSend: (raw) => TUNINGS.skip(raw),
  sendQuestion: (msgs) => TUNINGS.sendQuestion(msgs),
  isRequest: (raw) => ours(raw) && [0x05, 0x06, 0x0e].includes(raw[3]),
  describe: (raw) => {
    if (TUNINGS.isTuning(raw)) return TUNINGS.describe(raw);
    if (!ours(raw)) return null;
    if (isProgram(raw)) return `Prophet Rev2 program ${progLabel(raw[4], raw[5])} ${nameOf(decodeProgram(raw).data)}`;
    if (isEdit(raw)) return `Prophet Rev2 edit buffer ${nameOf(decodeProgram(raw).data)}`;
    return { 0x05: 'Prophet Rev2 program request', 0x06: 'Prophet Rev2 edit buffer request', 0x0e: 'Prophet Rev2 globals request', 0x0f: 'Prophet Rev2 globals' }[raw[3]] ?? null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    if (TUNINGS.isTuning(m)) return [TUNINGS.item(msgs, i)];
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, sections: SECTIONS,
      layout: GROUPS.map((group) => ({ group })).concat(['Gated Sequencer', 'Gated Sequencer (B)', 'Poly Seq Notes', 'Poly Seq Velocities', 'Poly Seq Notes (B)', 'Poly Seq Velocities (B)'].map((group) => ({ group, wide: true }))),
      name: nameOf,
      nameField: [nameBox('Name', 0), nameBox('Layer B name', 1)],
      request: () => requestEdit(), match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => (p.nrpn == null || p.readOnly ? null : nrpn(ch(ctx), p.nrpn, p.bitByte != null ? data[p.bitByte] : v)),
      sendAll: { label: 'Send to the edit buffer', build: (data, ctx) => [editFrame(data), ...tailNrpns(data, ctx)] },
      actions: [...SEQ_ACTIONS, ...LAYERS.actions],
      toSyx: (data) => editFrame(data),
      // (also a Prophet '08, Mopho or Tetra program)
      fromSyx: (msgs) => {
        for (const m of msgs) {
          if (isProgram(m) || isEdit(m)) return decodeProgram(m).data;
          const f = foreignProgram(m);
          if (f) return programToRev2(f.family, f.data, TAKE).data;
        }
        return null;
      },
      groupInfo: {
        'Gated Sequencer': gatedGrid('', 0), 'Gated Sequencer (B)': gatedGrid(' (B)', 1),
        'Poly Seq Notes': polyGrid('n', '', 0), 'Poly Seq Velocities': polyGrid('v', '', 0),
        'Poly Seq Notes (B)': polyGrid('n', ' (B)', 1), 'Poly Seq Velocities (B)': polyGrid('v', ' (B)', 1),
        Program: { note: 'Layer B plays with A/B Mode on Stack A+B or Split A|B. These settings belong to the whole program.' },
        Unison: { note: 'Unison Note 1-4: the chord memory (127 = no note).' },
      },
      multi: {
        page: 'MIDI channels', label: 'Layers', count: 2, section: (i) => `${i ? 'b' : 'a'}fx`, partLabel: (i) => `Layer ${i ? 'B' : 'A'}`,
        columns: [{ label: 'Volume', params: ['Program Volume'] }, { label: 'Pan Spread', params: ['Pan Spread'] }, { label: 'Key Mode', params: ['Key Mode'] }, { label: 'Unison', params: ['Unison On/Off'] }],
        note: 'With Multi Mode on (Global), layer A plays on the Rev2\'s MIDI channel and layer B on the next one.',
      },
      slots: {
        label: 'Programs', banks: BANKS, count: 128, slotLabel: progLabel, needs: 'reply',
        fetch: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => decodeProgram(raw).data),
        fetchName: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => nameOf(decodeProgram(raw).data)),
        // layer B's lane-6 velocities of steps 61-64 (words 2044-2047): see storeMessages
        store: (b, i, ctx, data) => storeMessages(data, b, i, ctx),
        recall: (b, i, ctx) => [[0xb0 | (ch(ctx) & 15), 0x20, b], [0xc0 | (ch(ctx) & 15), i]],
        writable: () => true,
        note: () => 'Edit reads a program; Store writes the editor\'s program into the slot; Play selects it (bank select CC 32: U1-U4 0-3, F1-F4 4-7; then the program change).',
      },
      toCommon, fromCommon,
      generator: GENERATOR,
    },
    TUNINGS.object,
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: initGlobals, params: GLOBALS, cols: 2,
      sections: [{ key: 'settings', label: 'Settings' }],
      layout: ['Tuning', 'MIDI', 'Global', 'Pedals', 'Keyboard', 'Not used'].map((group) => ({ group })),
      name: () => '',
      request: () => requestGlobals(), match: isGlobals, decode: decodeGlobals,
      // value LSB (CC 38) before MSB (CC 6): the Rev2 takes a value at CC 6 with the last LSB it had (0x9D0D16C4), and a
      // stale MIDI channel there would make it ignore the CC 38 that follows on the old channel
      sendParam: (p, v, data, ctx) => { if (p.nrpn == null || p.readOnly) return null; const m = nrpn(ch(ctx), p.nrpn, v); return [m[0], m[1], m[3], m[2]]; },
      warning: () => 'The Prophet Rev2 sends its globals on request and takes them as NRPN changes: each change here is sent as one.',
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: () => requestEdit(), needs: 'reply' },
    { label: 'Globals', bytes: () => requestGlobals(), needs: 'reply' },
  ],
  fullDump: [
    ...BANKS.flatMap(([b, label]) => Array.from({ length: 128 }, (_, i) => ({ label: `Program ${progLabel(b, i)}`, bytes: () => requestProgram(b, i), expect: 1, timeout: 3000, seconds: 0.3,
      accept: (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, entry: label }))),
    { label: 'Globals', bytes: () => requestGlobals(), expect: 1, timeout: 3000, seconds: 0.1, accept: isGlobals },
  ],
};

export const _test = { A_ONLY, KEPT_NOTE, simulate, toCommon, fromCommon, UP_A, UP0 };
