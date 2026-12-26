// Korg volca FM: its sequence of 16 steps, knobs and messages, from its own program (1.07; docs/devices/korg-volca-fm.md).
// Voices are those of the DX7 (yamaha-dx-voice.js). It has a MIDI IN only.
import { pack, unpack } from './korg-volca-nubass-pattern.js';
import { firmwarePresets } from './firmware-presets.js';
import { readSyro, syroImage } from './korg-syro.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const NAME = 'volca FM', SEQUENCE = 0x660, STEPS = 16, VOICES = 3, HALVES = 5, NONE = 128;
const u16 = (d, o) => d[o] | d[o + 1] << 8, put16 = (d, o, v) => { d[o] = v & 255; d[o + 1] = v >> 8 & 255; }, bit = (d, o, i) => u16(d, o) >> i & 1, setBit = (d, o, i, on) => put16(d, o, on ? u16(d, o) | 1 << i : u16(d, o) & ~(1 << i));
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;

// ------------------------------------------------------------------ the knobs (e3dc)
export const ARP_TYPES = ['Off', 'Rise 1', 'Rise 2', 'Rise 3', 'Fall 1', 'Fall 2', 'Fall 3', 'Random 1', 'Random 2', 'Random 3'], ARP_DIVS = ['1/12', '1/8', '1/4', '1/3', '1/2', '2/3', '1/1', '3/2', '2/1', '3/1', '4/1'];
const signed = (v) => (v > 0 ? `+${v}` : String(v));
/** What Transpose does: octaves, or semitones with Transpose Note on (179fc). */
export const transpose = (v, note) => (note ? (v > 60 ? (v < 68 ? 0 : Math.trunc((v - 68) * 36 / 60) + 1) : -1 - Math.trunc((59 - Math.max(0, v - 1)) * 36 / 60)) : v < 55 ? (Math.trunc(Math.max(0, v - 1) / 18) - 3) * 12 : v > 73 ? (Math.trunc((v - 74) / 18) + 1) * 12 : 0);
const range = (list, size) => list.map((_, i) => Math.ceil(i * 128 / size));
const amount = (v) => signed(Math.max(1, v) - 64), percent = (v) => String(v * 100 >> 7);
// key, label, control change, text of a value; in the order of the sequence's motion
export const KNOBS = [
  ['transpose', 'Transpose', 40, (v) => `${signed(transpose(v, false) / 12)} oct`], ['velocity', 'Velocity', 41, (v) => String(Math.max(1, v))], ['algorithm', 'Algorithm', 48, (v) => String((v >> 2) + 1)],
  ['mattack', 'Modulator Attack', 42, amount], ['mdecay', 'Modulator Decay', 43, amount], ['cattack', 'Carrier Attack', 44, amount], ['cdecay', 'Carrier Decay', 45, amount],
  ['lforate', 'LFO Rate', 46, percent], ['lfopitch', 'LFO Pitch Depth', 47, percent], ['arptype', 'Arp Type', 49, (v) => ARP_TYPES[v * 5 >> 6]], ['arpdiv', 'Arp Div', 50, (v) => ARP_DIVS[v * 11 >> 7]],
];
const STARTS = { algorithm: [range(upTo(32), 32), upTo(32).map((i) => String(i + 1))], arptype: [range(ARP_TYPES, 10), ARP_TYPES], arpdiv: [range(ARP_DIVS, 11), ARP_DIVS] };
const HELP = { algorithm: 'Only the algorithm: the operators keep their settings.', velocity: 'The velocity of the keyboard on the unit.', mattack: 'Moves the attack of the operators that modulate.', mdecay: 'Moves the decay of the operators that modulate.', cattack: 'Moves the attack of the operators you hear.', cdecay: 'Moves the decay of the operators you hear.' };
export const knobParams = () => KNOBS.map(([key, label, cc, text], i) => ({
  key, label, group: i > 8 ? 'Arpeggiator' : i > 6 ? 'LFO' : i > 2 ? 'Envelopes' : 'Voice', offset: i, size: 1, min: 0, max: 127, cc, help: HELP[key],
  ...(STARTS[key] ? { options: STARTS[key][0].map((v, n) => [v, STARTS[key][1][n]]), control: undefined, get: (d) => STARTS[key][0].findLast((v) => v <= d[i]) } : { format: text }),
}));
export const initKnobs = () => Uint8Array.from([64, 64, 0, 64, 64, 64, 64, 64, 0, 0, 0]);

// ------------------------------------------------------------------ the sequence
export const O = { on: 6, voice: 9, active: 0x0c, count: 0x0f, knob: 0x10, masks: 0x26, flags: 0x3c, flags2: 0x3d, arpType: 0x3e, arpDiv: 0x3f };
const at = (s, o) => 0x40 + 0x60 * s + o, P = { note: 0, velocity: 9, gate: 12, motion: 0x1b };
export const isSequence = (d) => d?.length === SEQUENCE && [0x50, 0x54, 0x53, 0x54, 0xb8, 0x33].every((x, i) => d[i] === x) && [0x50, 0x54, 0x45, 0x44].every((x, i) => d[0x65c + i] === x);
export function initSequence() {
  const d = new Uint8Array(SEQUENCE); d.set([0x50, 0x54, 0x53, 0x54, 0xb8, 0x33]); d[8] = 255; put16(d, O.active, 0xffff); d[O.count] = 16; d.set([0x50, 0x54, 0x45, 0x44], 0x65c); return d;
}
const flag = (o, b, n = 1) => ({ get: (d) => d[o] >> b & n, set: (d, v) => { d[o] = d[o] & ~(n << b) | v << b; } }), OFF_ON = [[0, 'Off'], [1, 'On']], list = (l) => l.map((x, i) => [i, x]);
export const motionKey = (k, h) => `m${k}h${h}`;
function putMotion(d, k, s, h, v) {
  if (v === NONE) setBit(d, O.masks + 2 * k, s, 0);
  else { if (!bit(d, O.masks + 2 * k, s)) d.fill(v, at(s, P.motion + 5 * k), at(s, P.motion + 5 * k + 5)); setBit(d, O.masks + 2 * k, s, 1); d[at(s, P.motion + 5 * k + h)] = v; }
  d[O.knob + 2 * k] = d[O.knob + 2 * k] & 254 | (u16(d, O.masks + 2 * k) ? 1 : 0);
}
export function sequenceParams() {
  const ps = [], add = (key, label, group, offset, o) => ps.push({ key, label, group, section: 'sequence', offset, size: 1, ...o });
  add('voice', 'Program', 'Sequence', O.voice, { options: upTo(32).map((n) => [n, `Program ${n + 1}`]), help: 'The program the sequence plays.' });
  add('mode', 'Voice Mode', 'Sequence', O.flags, { options: list(['Poly', 'Mono', 'Unison']), ...flag(O.flags, 5, 3) });
  add('tempo', 'Tempo Divider', 'Sequence', O.flags, { options: list(['1/1', '1/2', '1/4']), ...flag(O.flags, 3, 3) });
  for (const [key, label, o, b, help] of [['chorus', 'Chorus', O.flags, 7], ['arp', 'Arpeggiator', O.flags2, 0], ['transposenote', 'Transpose Note', O.flags2, 1, 'Transpose goes in semitones, not in octaves.'], ['warp', 'Warp Active Step', O.flags, 2, 'Active steps share the time of all 16.'], ['motion', 'Motion', O.flags, 0, 'Plays the motion steps.'], ['smooth', 'Smooth', O.flags, 1, 'Motion slides from value to value.']]) add(key, label, 'Sequence', o, { options: OFF_ON, control: 'switch', ...flag(o, b), help });
  add('arptype', 'Arp Type', 'Sequence', O.arpType, { options: list(ARP_TYPES) }); add('arpdiv', 'Arp Div', 'Sequence', O.arpDiv, { options: list(ARP_DIVS) });
  for (const s of upTo(STEPS)) {
    const S = `Step ${s + 1}`, sw = (key, label, o, help, more) => add(`s${s}${key}`, label, 'Steps', o, { options: OFF_ON, control: 'switch', get: (d) => bit(d, o, s), set: (d, v) => { setBit(d, o, s, v); more?.(d); }, help });
    sw('on', S, O.on, 'The notes of this step are heard.'); sw('act', `${S} Active`, O.active, 'Off: the sequence jumps over this step.', (d) => { d[O.count] = upTo(16).filter((i) => bit(d, O.active, i)).length; });
    for (const v of upTo(VOICES)) {
      const V = `${S} Note ${v + 1}`, k = `s${s}v${v}`, gate = at(s, P.gate + v);
      add(`${k}note`, V, 'Steps', at(s, P.note + 2 * v), { min: 0, max: 127, format: noteText });
      add(`${k}trig`, `${V} Trigger`, 'Steps', gate, { options: OFF_ON, control: 'switch', ...flag(gate, 7), help: 'Off: the note before goes on.' });
      add(`${k}gate`, `${V} Gate`, 'Steps', gate, { min: 0, max: 127, ...flag(gate, 0, 127), help: 'How long it sounds. Tie: into the next step.', format: (x) => (x === 127 ? 'Tie' : x ? String(x) : 'No note') });
      add(`${k}vel`, `${V} Velocity`, 'Steps', at(s, P.velocity + v), { min: 0, max: 127 });
    }
  }
  KNOBS.forEach(([, label, , text], k) => { for (const s of upTo(STEPS)) for (const h of upTo(HALVES)) add(motionKey(k, s * 5 + h), `${label} ${s + 1}.${h + 1}`, 'Motion', at(s, P.motion + 5 * k + h), { min: 0, max: NONE, get: (d) => (bit(d, O.masks + 2 * k, s) ? Math.min(127, d[at(s, P.motion + 5 * k + h)]) : NONE), set: (d, v) => putMotion(d, k, s, h, v), format: (v) => (v === NONE ? 'None' : text(v)) }); });
  return ps;
}
const laneOf = (by, keys, label, o) => ({ label, kind: 'bar', zero: 0, steps: keys.map((k) => by.get(k)), ...o });
export const stepsGrid = ({ params }) => {
  const by = new Map(params.map((p) => [p.key, p])), l = (sub, label, o = {}) => laneOf(by, upTo(STEPS).map((s) => `s${s}${sub}`), label, { min: 0, max: 1, height: 24, names: ['Off', 'On'], ...o });
  return { length: STEPS, lanes: [l('on', 'Step'), l('act', 'Active'), ...upTo(VOICES).flatMap((v) => [l(`v${v}note`, `Note ${v + 1}`, { max: 127, height: 60, names: undefined }), l(`v${v}trig`, 'Trigger'), l(`v${v}gate`, 'Gate', { max: 127, height: 40, names: undefined }), l(`v${v}vel`, 'Velocity', { max: 127, height: 40, names: undefined })])] };
};
export const motionGrid = ({ params, data }) => {
  const by = new Map(params.map((p) => [p.key, p]));
  return { length: STEPS * HALVES, stepLabel: (h) => (h % 5 ? '·' : String(h / 5 + 1)), groups: KNOBS.map(([key, label], k) => ({ key, label, title: label, folded: !data || !u16(data, O.masks + 2 * k) })), lanes: KNOBS.map(([key, label], k) => laneOf(by, upTo(STEPS * HALVES).map((h) => motionKey(k, h)), label, { min: 0, max: NONE, height: 60, group: key })) };
};

// ------------------------------------------------------------------ messages
const PACKED = pack(new Uint8Array(SEQUENCE)).length;
export const msg = {
  /** The sequence being played (40): not stored. (4C with a number is taken the same way and stores nothing.) */
  sequence: (d, channel = 0) => Uint8Array.from([0xf0, 0x42, 0x30 | channel, 0, 1, 0x2f, 0x40, ...pack(d), 0xf7]),
  /** One voice into the edit buffer. The unit reads the byte after the voice, elsewhere a checksum, as its operator switches: bit 0 is OP1.
      It is never the checksum (bit 6 is free), so a voice from elsewhere can be told by it. */
  voice: (vced, on = 0x3f) => { const v = vced.subarray(0, 155), sum = (128 - v.reduce((a, b) => a + b, 0) % 128) % 128; return Uint8Array.from([0xf0, 0x43, 0, 0, 1, 0x1b, ...v, (on & 0x3f) === sum ? sum | 64 : on & 0x3f, 0xf7]); },
  knob: (k, v, channel = 0) => [0xb0 | channel, KNOBS[k][2], v & 127],
};
/** The switches as the DX7 has them (bit 5: OP1) and as the volca FM reads them (bit 0: OP1). */
export const turnSwitches = (v) => upTo(6).reduce((n, i) => n | (v >> i & 1) << 5 - i, 0);
export const isOwn = (r) => r?.[0] === 0xf0 && r[1] === 0x42 && (r[2] & 0xf0) === 0x30 && !r[3] && r[4] === 1 && r[5] === 0x2f;
export function parse(r) {
  if (!isOwn(r) || r.at(-1) !== 0xf7) return null; const from = r[6] === 0x40 ? 7 : r[6] === 0x4c ? 8 : 0; if (!from || r.length !== from + PACKED + 1) return null;
  const data = unpack(r.slice(from, -1)); return isSequence(data) ? { data, n: from === 8 ? r[7] : null } : null;
}

// ------------------------------------------------------------------ the factory's, from the user's copy of the update (two sounds)
const VOICE_BANK = 32 * 128, WHOLE = VOICE_BANK + 16 * SEQUENCE;
const isBank = (b) => b.length === VOICE_BANK && upTo(32).every((n) => { const v = b.subarray(n * 128, n * 128 + 128); return v[110] < 32 && v[126] < 127 && v.subarray(118).every((c) => c >= 32 && c < 127) && upTo(6).every((o) => v.subarray(17 * o, 17 * o + 8).every((x) => x < 100)); });
/** One sound of the update: its number and its data. */
function part(wav) { const h = readSyro(wav)?.[0]?.header; return h ? { part: h[20], data: syroImage(wav) } : null; }
function presetsOf(parts) {
  let bank = null; const sequences = [];
  for (const b of parts) for (let i = 0; i + SEQUENCE <= b.length; i++) {
    if (!bank && b[i + 110] < 32 && b[i + 118] >= 32 && b[i] < 100 && isBank(b.subarray(i, i + VOICE_BANK))) { bank = b.slice(i, i + VOICE_BANK); i += VOICE_BANK - 1; continue; }
    if (b[i] === 0x50 && isSequence(b.subarray(i, i + SEQUENCE))) { sequences.push(b.slice(i, i + SEQUENCE)); i += SEQUENCE - 1; }
  }
  if (!bank || sequences.length !== 16) return null;
  const out = new Uint8Array(WHOLE); out.set(bank); sequences.forEach((s, n) => out.set(s, VOICE_BANK + n * SEQUENCE)); return out;
}
export const firmware = firmwarePresets({
  id: 'korg-volca-fm', unit: NAME, what: 'factory programs and sequences', file: 'both sounds of its system update together (the two .wav files, or the .zip Korg offers)', size: WHOLE, accept: '.wav,.zip',
  shipped: () => null, find: (b) => (b.length === WHOLE && isBank(b.subarray(0, VOICE_BANK)) ? b : null),
  join: (files) => presetsOf(files.map((f) => part(f.bytes)).filter(Boolean).sort((a, b) => a.part - b.part).map((x) => x.data)),
});
export const factoryBank = () => firmware.tables()?.slice(0, VOICE_BANK) ?? null, factorySequence = (n) => firmware.tables()?.slice(VOICE_BANK + n * SEQUENCE, VOICE_BANK + (n + 1) * SEQUENCE) ?? null;
