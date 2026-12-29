// Korg volca fm2: its program (140 bytes, a DX7 voice and more), its sequence of 16 steps with six notes, its knobs and messages.
// From Korg's MIDI Implementation 1.00 (2022-11-17) alone; its program was not read (docs/devices/korg-volca-fm2.md).
import { pack, unpack } from './korg-volca-nubass-pattern.js';
import { upTo, noteText, transpose, motionKey, ARP_TYPES, ARP_DIVS } from './korg-volca-fm-data.js';
import { vcedToVmem, vmemToVced, OPON, VOICE_SIZE } from './yamaha-dx-voice.js';

export { upTo, ARP_TYPES, ARP_DIVS, motionKey };
export const NAME = 'volca fm2', PROGRAMS = 64, SEQUENCES = 16, STEPS = 16, VOICES = 6, HALVES = 5, NONE = 128;
const u16 = (d, o) => d[o] | d[o + 1] << 8, put16 = (d, o, v) => { d[o] = v & 255; d[o + 1] = v >> 8 & 255; }, bit = (d, o, i) => u16(d, o) >> i & 1, setBit = (d, o, i, on) => put16(d, o, on ? u16(d, o) | 1 << i : u16(d, o) & ~(1 << i));
const signed = (v) => (v > 0 ? `+${v}` : String(v)), lim = (v, a, b) => Math.max(a, Math.min(b, v)), OFF_ON = [[0, 'Off'], [1, 'On']], list = (l) => l.map((x, i) => [i, x]);

// ------------------------------------------------------------------ the knobs (control changes; the unit sends them too)
const OCTAVES = [19, 37, 55, 74, 90, 110], octaves = (v) => OCTAVES.filter((x) => x <= v).length - 3;
const amount = (v) => signed(Math.max(1, v) - 64), percent = (v) => String(v * 100 >> 7);
/** The middle of the values that give entry i of n: Korg's table for the arpeggio types has slips at its borders, the middles are safe. */
const middles = (n) => upTo(n).map((i) => Math.floor((Math.ceil(i * 128 / n) + Math.ceil((i + 1) * 128 / n) - 1) / 2));
// key, label, control change, text of a value; in the order of the sequence's motion
export const KNOBS = [
  ['transpose', 'Transpose', 40, (v) => `${signed(octaves(v))} oct`], ['velocity', 'Velocity', 41, (v) => String(Math.max(1, v))], ['algorithm', 'Algorithm', 48, (v) => String(v * 33 >> 7)],
  ['mattack', 'Modulator Attack', 42, amount], ['mdecay', 'Modulator Decay', 43, amount], ['cattack', 'Carrier Attack', 44, amount], ['cdecay', 'Carrier Decay', 45, amount],
  ['lforate', 'LFO Rate', 46, percent], ['lfopitch', 'LFO Pitch Depth', 47, percent], ['arptype', 'Arp Type', 49, (v) => ARP_TYPES[v * 10 >> 7]], ['arpdiv', 'Arp Div', 50, (v) => ARP_DIVS[v * 11 >> 7]],
  ['chorus', 'Chorus Depth', 93, String], ['reverb', 'Reverb Depth', 91, String],
];
export const semitones = (v) => transpose(v, true);
const CHOICES = { algorithm: upTo(33).map(String), arptype: ARP_TYPES, arpdiv: ARP_DIVS };
const HELP = {
  transpose: 'In octaves, or in semitones (-36 to +36) when TRANSPOSE NOTE is on.', algorithm: 'Only the algorithm: the operators keep their settings. The numbers are those of Korg\'s table, 0 to 32.', velocity: 'The velocity of the notes that the unit plays itself.',
  mattack: 'Moves the attack of the operators that modulate.', mdecay: 'Moves the decay of the operators that modulate.', cattack: 'Moves the attack of the operators you hear.', cdecay: 'Moves the decay of the operators you hear.',
  chorus: 'On the unit: FUNC and ARP TYPE.', reverb: 'On the unit: FUNC and ARP DIV.',
};
const groupOf = (key) => (/^arp/.test(key) ? 'Arpeggiator' : /^lfo/.test(key) ? 'LFO' : /attack|decay/.test(key) ? 'Envelopes' : /chorus|reverb/.test(key) ? 'Effects' : 'Voice');
export const knobParams = () => KNOBS.map(([key, label, cc, text], i) => {
  const names = CHOICES[key], at = names && middles(names.length);
  return { key, label, group: groupOf(key), offset: i, size: 1, min: 0, max: 127, cc, help: HELP[key], ...(names ? { options: at.map((v, n) => [v, names[n]]), get: (d) => at[d[i] * names.length >> 7] } : { format: text }) };
});
export const initKnobs = () => Uint8Array.from(KNOBS, ([key]) => (/^arp|chorus|reverb|lfopitch/.test(key) ? 0 : 64));

// ------------------------------------------------------------------ the program: the editor holds a DX7 voice with its operator switches, then these five
export const PROGRAM = 140, E = { mattack: VOICE_SIZE, mdecay: VOICE_SIZE + 1, cattack: VOICE_SIZE + 2, cdecay: VOICE_SIZE + 3, octave: VOICE_SIZE + 4 }, SOUND = VOICE_SIZE + 5;
export const soundOf = (voice, extra = [64, 64, 64, 64, 4]) => { const d = new Uint8Array(SOUND); d.set(voice.subarray(0, VOICE_SIZE)); d.set(extra, VOICE_SIZE); return d; };
/** The 140 bytes of a program as the unit has them. The one place that is reserved keeps 0. */
export function programBytes(d) {
  const b = new Uint8Array(PROGRAM); b.set(vcedToVmem(d.subarray(0, VOICE_SIZE)));
  for (const i of upTo(4)) b[128 + i] = lim(d[VOICE_SIZE + i], 1, 127); b[132] = lim(d[E.octave], 2, 6); for (const i of upTo(6)) b[133 + i] = d[OPON] >> i & 1; // (133: operator 6 ... 138: operator 1)
  return b;
}
export function soundFrom(b) {
  const v = new Uint8Array(VOICE_SIZE); v.set(vmemToVced(b.subarray(0, 128))); v[OPON] = upTo(6).reduce((n, i) => n | (b[133 + i] & 1) << i, 0);
  return soundOf(v, [...upTo(4).map((i) => lim(b[128 + i], 1, 127)), lim(b[132], 2, 6)]);
}
export const programParams = () => [
  ...['mattack', 'mdecay', 'cattack', 'cdecay'].map((key) => ({ key, label: KNOBS.find((k) => k[0] === key)[1], group: 'Envelopes', section: 'voice', offset: E[key], size: 1, min: 1, max: 127, format: amount, help: HELP[key] })),
  { key: 'octave', label: 'Octave', group: 'Voice', section: 'voice', offset: E.octave, size: 1, min: 2, max: 6, options: upTo(5).map((i) => [i + 2, signed(i - 2)]), help: 'Moves the whole program by octaves.' },
];

// ------------------------------------------------------------------ the sequence
export const SEQUENCE = 1920;
export const O = { on: 6, program: 9, active: 12, count: 15, knob: 16, masks: 42, flags: 68, flags2: 69, arpType: 70, arpDiv: 71, chorus: 72, reverb: 73, func: 1872 };
export const at = (s, o) => 80 + 112 * s + o, P = { note: 0, velocity: 18, gate: 24, motion: 43 };
const HEAD = [0x50, 0x54, 0x53, 0x54, 0xe8, 0x4e], END = [0x50, 0x54, 0x45, 0x44];
export const isSequence = (d) => d?.length === SEQUENCE && HEAD.every((x, i) => d[i] === x) && END.every((x, i) => d[1916 + i] === x);
export function initSequence() {
  const d = new Uint8Array(SEQUENCE); d.set(HEAD); put16(d, O.active, 0xffff); d[O.count] = 16; d.set(END, 1916); return d;
}
const flag = (o, b, n = 1) => ({ get: (d) => d[o] >> b & n, set: (d, v) => { d[o] = d[o] & ~(n << b) | v << b; } });
function putMotion(d, k, s, h, v) {
  if (v === NONE) setBit(d, O.masks + 2 * k, s, 0);
  else { if (!bit(d, O.masks + 2 * k, s)) d.fill(v, at(s, P.motion + 5 * k), at(s, P.motion + 5 * k + 5)); setBit(d, O.masks + 2 * k, s, 1); d[at(s, P.motion + 5 * k + h)] = v; }
  d[O.knob + 2 * k] = d[O.knob + 2 * k] & 254 | (u16(d, O.masks + 2 * k) ? 1 : 0);
}
const countActive = (d) => { d[O.count] = upTo(16).filter((i) => bit(d, O.active, i)).length; };
export function sequenceParams() {
  const ps = [], add = (key, label, group, offset, o) => ps.push({ key, label, group, section: 'sequence', offset, size: 1, ...o });
  add('voice', 'Program', 'Sequence', O.program, { options: upTo(PROGRAMS).map((n) => [n, `Program ${n + 1}`]), help: 'The program the sequence plays.' });
  add('mode', 'Voice Mode', 'Sequence', O.flags, { options: list(['Poly', 'Mono', 'Unison']), ...flag(O.flags, 5, 3) });
  add('tempo', 'Tempo Divider', 'Sequence', O.flags, { options: list(['1/1', '1/2', '1/4']), ...flag(O.flags, 3, 3) });
  for (const [key, label, o, b, help] of [['arp', 'Arpeggiator', O.flags2, 0], ['transposenote', 'Transpose Note', O.flags2, 1, 'Transpose goes in semitones, not in octaves.'], ['warp', 'Warp Active Step', O.flags, 2, 'Active steps share the time of all 16.'], ['motion', 'Motion', O.flags, 0, 'Plays the motion steps.'], ['smooth', 'Smooth', O.flags, 1, 'Motion slides from value to value.']]) add(key, label, 'Sequence', o, { options: OFF_ON, control: 'switch', ...flag(o, b), help });
  add('arptype', 'Arp Type', 'Sequence', O.arpType, { options: list(ARP_TYPES) }); add('arpdiv', 'Arp Div', 'Sequence', O.arpDiv, { options: list(ARP_DIVS) });
  add('chorus', 'Chorus', 'Effects', O.flags, { options: OFF_ON, control: 'switch', ...flag(O.flags, 7) }); add('chorusdepth', 'Chorus Depth', 'Effects', O.chorus, { min: 0, max: 127 });
  add('reverb', 'Reverb', 'Effects', O.flags2, { options: OFF_ON, control: 'switch', ...flag(O.flags2, 2) }); add('reverbdepth', 'Reverb Depth', 'Effects', O.reverb, { min: 0, max: 127 });
  for (const s of upTo(STEPS)) {
    const S = `Step ${s + 1}`, sw = (key, label, o, help, more) => add(`s${s}${key}`, label, 'Steps', o, { options: OFF_ON, control: 'switch', get: (d) => bit(d, o, s), set: (d, v) => { setBit(d, o, s, v); more?.(d); }, help });
    sw('on', S, O.on, 'The notes of this step are heard.'); sw('act', `${S} Active`, O.active, 'Off: the sequence jumps over this step.', countActive);
    for (const v of upTo(VOICES)) {
      const V = `${S} Note ${v + 1}`, k = `s${s}v${v}`, gate = at(s, P.gate + v);
      add(`${k}note`, V, 'Steps', at(s, P.note + 2 * v), { min: 0, max: 127, format: noteText });
      add(`${k}trig`, `${V} Trigger`, 'Steps', gate, { options: OFF_ON, control: 'switch', ...flag(gate, 7), help: 'Off: the note before goes on.' });
      add(`${k}gate`, `${V} Gate`, 'Steps', gate, { min: 0, max: 127, ...flag(gate, 0, 127), help: 'How long it sounds. 72 and more: the whole step. Tie: into the next step.', format: (x) => (x === 127 ? 'Tie' : x > 71 ? '100 %' : `${Math.round(x * 100 / 72)} %`) });
      add(`${k}vel`, `${V} Velocity`, 'Steps', at(s, P.velocity + v), { min: 0, max: 127, format: (x) => (x ? String(x) : 'No note') });
    }
  }
  KNOBS.forEach(([, label, , text], k) => { for (const s of upTo(STEPS)) for (const h of upTo(HALVES)) add(motionKey(k, s * 5 + h), `${label} ${s + 1}.${h + 1}`, 'Motion', at(s, P.motion + 5 * k + h), { min: 0, max: NONE, get: (d) => (bit(d, O.masks + 2 * k, s) ? Math.min(127, d[at(s, P.motion + 5 * k + h)]) : NONE), set: (d, v) => putMotion(d, k, s, h, v), format: (v) => (v === NONE ? 'None' : text(v)) }); });
  return ps;
}
const laneOf = (by, keys, label, o) => ({ label, kind: 'bar', zero: 0, steps: keys.map((k) => by.get(k)), ...o });
export const stepsGrid = ({ params, data }) => {
  const by = new Map(params.map((p) => [p.key, p])), l = (sub, label, o = {}) => laneOf(by, upTo(STEPS).map((s) => `s${s}${sub}`), label, { min: 0, max: 1, height: 24, names: ['Off', 'On'], ...o }), num = (h) => ({ max: 127, height: h, names: undefined });
  const used = (v) => !data || upTo(STEPS).some((s) => data[at(s, P.velocity + v)]);
  return { length: STEPS, groups: [{ key: 'steps', label: 'Steps', title: 'Steps' }, ...upTo(VOICES).map((v) => ({ key: `v${v}`, label: `Note ${v + 1}`, title: `Note ${v + 1}`, folded: v > 0 && !used(v) }))],
    lanes: [l('on', 'Step', { group: 'steps' }), l('act', 'Active', { group: 'steps' }), ...upTo(VOICES).flatMap((v) => [l(`v${v}note`, `Note ${v + 1}`, num(60)), l(`v${v}vel`, 'Velocity', num(40)), l(`v${v}gate`, 'Gate', num(40)), l(`v${v}trig`, 'Trigger')].map((x) => ({ ...x, group: `v${v}` })))] };
};
export const motionGrid = ({ params, data }) => {
  const by = new Map(params.map((p) => [p.key, p]));
  return { length: STEPS * HALVES, stepLabel: (h) => (h % 5 ? '·' : String(h / 5 + 1)), groups: KNOBS.map(([key, label], k) => ({ key, label, title: label, folded: !data || !u16(data, O.masks + 2 * k) })), lanes: KNOBS.map(([key, label], k) => laneOf(by, upTo(STEPS * HALVES).map((h) => motionKey(k, h)), label, { min: 0, max: NONE, height: 60, group: key })) };
};
/** A sequence of the first volca FM (0x660 bytes, three notes, eleven knobs) as one of the fm2. */
export function fromFirst(o) {
  const d = initSequence(), a = (s, x) => 0x40 + 0x60 * s + x;
  d.set(o.subarray(6, 8), O.on); d[O.program] = o[9]; d.set(o.subarray(12, 14), O.active); countActive(d); d.set(o.subarray(0x10, 0x26), O.knob); d.set(o.subarray(0x26, 0x3c), O.masks); d.set(o.subarray(0x3c, 0x40), O.flags); d[O.flags2] &= 3;
  for (const s of upTo(STEPS)) { d.set(o.subarray(a(s, 0), a(s, 6)), at(s, P.note)); d.set(o.subarray(a(s, 9), a(s, 12)), at(s, P.velocity)); d.set(o.subarray(a(s, 12), a(s, 15)), at(s, P.gate)); d.set(o.subarray(a(s, 0x1b), a(s, 0x1b + 55)), at(s, P.motion)); }
  return d;
}

// ------------------------------------------------------------------ messages: F0 42 3g 00 01 2F fn ... F7
export const FN = { sequence: 0x40, program: 0x42, storeSequence: 0x4c, storeProgram: 0x4e, askSequence: 0x10, askProgram: 0x12, askStoredSequence: 0x1c, askStoredProgram: 0x1e, done: 0x23, failed: 0x24, format: 0x26 };
const own = (channel, fn, ...rest) => Uint8Array.from([0xf0, 0x42, 0x30 | channel & 15, 0, 1, 0x2f, fn, ...rest, 0xf7]);
export const msg = {
  program: (d, ch = 0) => own(ch, FN.program, ...pack(programBytes(d))), storeProgram: (n, d, ch = 0) => own(ch, FN.storeProgram, n, ...pack(programBytes(d))),
  sequence: (d, ch = 0) => own(ch, FN.sequence, ...pack(d)), storeSequence: (n, d, ch = 0) => own(ch, FN.storeSequence, n, ...pack(d)),
  askProgram: (ch = 0) => own(ch, FN.askProgram), askStoredProgram: (n, ch = 0) => own(ch, FN.askStoredProgram, n), askSequence: (ch = 0) => own(ch, FN.askSequence), askStoredSequence: (n, ch = 0) => own(ch, FN.askStoredSequence, n),
  status: (fn, ch = 0) => own(ch, fn), knob: (k, v, channel = 0) => [0xb0 | channel, KNOBS[k][2], v & 127],
};
export const isOwn = (r) => r?.[0] === 0xf0 && r[1] === 0x42 && (r[2] & 0xf0) === 0x30 && !r[3] && r[4] === 1 && r[5] === 0x2f;
export const fnOf = (r) => (isOwn(r) && r.at(-1) === 0xf7 ? r[6] : null);
const SIZE = { [FN.sequence]: [0, 2195, SEQUENCES], [FN.storeSequence]: [1, 2195, SEQUENCES], [FN.program]: [0, 160, PROGRAMS], [FN.storeProgram]: [1, 160, PROGRAMS] };
/** {fn, n (the place, null: the one being played), kind, data} of a program or a sequence, else null. */
export function parse(r) {
  const fn = fnOf(r), s = SIZE[fn]; if (!s || r.length !== 8 + s[0] + s[1] || (s[0] && r[7] >= s[2])) return null;
  const b = unpack(r.slice(7 + s[0], -1)), kind = s[1] === 160 ? 'voice' : 'sequence', n = s[0] ? r[7] : null;
  if (kind === 'voice') return b.length === PROGRAM ? { fn, n, kind, data: soundFrom(b) } : null; return isSequence(b) ? { fn, n, kind, data: b } : null;
}
