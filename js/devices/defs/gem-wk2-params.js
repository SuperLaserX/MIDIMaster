// Generalmusic WK2 HD / WK2000 HD / WK1: a performance as parameters. The first 512 bytes are the unit's own record, as its dump holds it (checked against
// the operating system by tests/gem-wk2-emu.test.js). The 128 bytes after it hold the tone settings, which the unit does not keep: per setting 16
// tracks, as the controller value (64: as the sound has it).

import { GM_DRUMS } from '../generic/groove/model.js';
import { noteName } from '../../core/music.js';
import { BANKS, EFFECTS, KITS, PARTS, REVERBS, ROTARY, effectLabel, effectSteps, effectValue, isKit, nearest, reverbSteps, soundName } from './gem-wk2-data.js';
import { PERFORMANCES, RECORD } from './gem-wk2-protocol.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), s8 = (v) => (v > 127 ? v - 256 : v), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
const signed = (v) => (v > 0 ? `+${v}` : String(v));
export const TRACKS = 16, TONES_AT = RECORD, SIZE = RECORD + 128;
export const NAME = 0x100, FX = 0x108, REVERB = 0x10e, FINE = 0x1d0, CHANNEL = 9;
export const TONES = [['cutoff', 'Cutoff', 0x20, 1], ['resonance', 'Resonance', 0x21, 1], ['attack', 'Attack', 0x63, 1], ['decay', 'Decay', 0x64, 4], ['release', 'Release', 0x66, 4], ['vibRate', 'Vibrato rate', 8, 2], ['vibDepth', 'Vibrato depth', 9, 4], ['vibDelay', 'Vibrato delay', 10, 2]];
export const trackAt = (t) => 16 * t;
export const toneAt = (k, t) => TONES_AT + 16 * k + t;
export const section = (t) => `t${t}`;

// ------------------------------------------------------------------ names and whole performances
export const nameOf = (d) => String.fromCharCode(...d.slice(NAME, NAME + 8)).replace(/[^ -~]/g, ' ').trimEnd();
export function putName(d, name) { const s = String(name ?? '').replace(/[^ -~]/g, ' ').slice(0, 8).padEnd(8); for (const i of upTo(8)) d[NAME + i] = s.charCodeAt(i); return d; }
export const channelOf = (d, t) => d[trackAt(t) + CHANNEL] & 31;
/** Our own start: a plain piano on the Upper 1 track, everything else at rest, each track on the channel the unit gives it. */
export function init() {
  const d = new Uint8Array(SIZE);
  for (const t of upTo(TRACKS)) d.set([t ? 9 : 0x9d, 100, 32, t ? 0 : 1, t ? 0 : 112, 0, 0x60, 4, 2, 0x80 | (t === 0 ? 9 : t === 9 ? 0 : t), 0, 0, 0, 255, 21, 108], trackAt(t));
  putName(d, 'Init'); d.set([0x88, 48, 2, 100, 8, 0], FX); d.set([0x80, 50, 10, 32, 2, 0], REVERB); d[0x12b] = 120; d[0x12c] = d[0x12d] = 16; d.fill(255, 0x130, 0x1d0); d.fill(64, TONES_AT);
  return d;
}
/** A performance of a dump, with the tone settings at rest. A cut one is filled up with zeros. */
export function fromRecord(bytes) { const d = new Uint8Array(SIZE); d.set(bytes.slice(0, RECORD)); d.fill(64, TONES_AT); return d; }
/** The performances in the data of a dump. One that this app saved is a single one, tone settings included. */
export function split(data) {
  if (data.length >= SIZE && data.length < SIZE + 7) return [Uint8Array.from(data.slice(0, SIZE))];
  return upTo(PERFORMANCES).map((i) => data.slice(i * RECORD, (i + 1) * RECORD)).filter((b) => b.length > 0x190).map(fromRecord);
}

// ------------------------------------------------------------------ parameters
const G = { sound: 'Sound', mix: 'Mixer', tune: 'Tuning', tone: 'Tone', reverb: 'Reverb', effect: 'Effect' };
export const GROUPS = { common: [G.reverb, G.effect], track: [G.sound, G.mix, G.tune, G.tone] };
const side = (v) => (v === 32 ? 'Centre' : v < 32 ? `L${32 - v}` : `R${v - 32}`);
const number = (p, name) => `${String(p + 1).padStart(3, '0')} ${name}`;
const kitOptions = KITS.map(([v, name]) => [v, name]);
export const bankOf = (d, t) => { const b = d[trackAt(t) + 3] & 15; return BANKS.has(b) ? b : 0; };
const nibble = (d, at, high) => (high ? d[at] >> 4 : d[at] & 15);
const setNibble = (d, at, high, v) => { d[at] = high ? (d[at] & 15) | (v << 4) : (d[at] & 0xf0) | v; };
function trackParams(t) {
  const at = trackAt(t), of = (key, label, group, x) => ({ key: `t${t}.${key}`, label, group, section: section(t), ...x });
  const setBank = (d, b) => { d[at + 3] = (d[at + 3] & 0xf0) | b; };
  const sound = t === 0
    ? [of('kit', 'Kit', G.sound, { offset: at + 4, options: kitOptions, get: (d) => bankOf(d, 0) * 128 + d[at + 4], set: (d, v) => { setBank(d, v >> 7); d[at + 4] = v & 127; } })]
    : [of('bank', 'Bank', G.sound, { offset: at + 3, options: [...BANKS].map(([b, x]) => [b, x.label]), get: (d) => bankOf(d, t), set: (d, v) => { setBank(d, v); if (!soundName(v, d[at + 4])) d[at + 4] = 0; } }),
      of('sound', 'Sound', G.sound, { offset: at + 4, options: [...BANKS.get(0).names].map(([p, n]) => [p, number(p, n)]), dynamic: (d) => ({ options: [...BANKS.get(bankOf(d, t)).names].map(([p, n]) => [p, number(p, n)]) }) })];
  return [
    ...sound,
    of('channel', 'Channel', G.sound, { offset: at + CHANNEL, options: [...upTo(16).map((c) => [c, String(c + 1)]), [16, 'Off']], get: (d) => d[at + CHANNEL] & 31, set: (d, v) => { d[at + CHANNEL] = (d[at + CHANNEL] & 0xe0) | v; }, help: 'The channel the editor sends on. Set it as on the unit: it cannot be changed by MIDI' }),
    of('volume', 'Volume', G.mix, { offset: at + 1, min: 0, max: 127, control: 'fader' }),
    of('pan', 'Pan', G.mix, { offset: at + 2, min: 1, max: 63, format: side }),
    of('reverb', 'Reverb send', G.mix, { offset: at + 7, min: 0, max: 15, get: (d) => nibble(d, at + 7), set: (d, v) => setNibble(d, at + 7, false, v) }),
    of('effect', 'Effect send', G.mix, { offset: at + 7, min: 0, max: 15, get: (d) => nibble(d, at + 7, true), set: (d, v) => setNibble(d, at + 7, true, v) }),
    of('coarse', 'Transpose', G.tune, { offset: at + 10, signed: true, min: -25, max: 24, format: signed, help: 'Semitones' }),
    of('fine', 'Fine tuning', G.tune, { offset: FINE + t, signed: true, min: -64, max: 63, format: signed }),
    of('bend', 'Bend range', G.tune, { offset: at + 8, min: 0, max: 12, get: (d) => Math.min(12, d[at + 8] & 15), set: (d, v) => setNibble(d, at + 8, false, v), help: 'Semitones' }),
    ...TONES.map(([key, label, , step], k) => of(key, label, G.tone, { offset: toneAt(k, t), min: -Math.floor(64 / step), max: Math.ceil(64 / step) - 1, format: signed, get: (d) => Math.trunc((d[toneAt(k, t)] - 64) / step), set: (d, v) => { d[toneAt(k, t)] = 64 + v * step; } })),
  ];
}
const fxType = (d) => { const v = d[FX] & 127; return v < EFFECTS.length ? v : 0; };
const reverbType = (d) => { const v = d[REVERB] & 127; return v < REVERBS.length ? v : 0; };
const stepped = (key, label, group, offset, steps, dynamic = () => ({})) => ({
  key, label, group, section: 'common', offset, min: 0, max: 15,
  get: (d) => nearest(steps(d), d[offset]), set: (d, v) => { const l = steps(d); d[offset] = l[clamp(v, 0, l.length - 1)].value; },
  dynamic: (d) => { const l = steps(d); return { max: l.length - 1, format: (v) => String(l[clamp(v, 0, l.length - 1)].value), ...dynamic(d) }; },
});
export const COMMON = [
  { key: 'reverbType', label: 'Type', group: G.reverb, section: 'common', offset: REVERB, options: REVERBS.map((x, i) => [i, x.name]), get: reverbType, set: (d, v) => { d[REVERB] = 0x80 | v; d[REVERB + 2] = REVERBS[v].time; }, relayout: true },
  stepped('reverbTime', 'Time', G.reverb, REVERB + 2, (d) => reverbSteps(reverbType(d)), (d) => ({ label: reverbType(d) > 19 ? 'Room size' : 'Time' })),
  { key: 'effectType', label: 'Type', group: G.effect, section: 'common', offset: FX, options: EFFECTS.map((x, i) => [i, x.name]), get: fxType, set: (d, v) => { d[FX] = 0x80 | v; d.set(EFFECTS[v].start, FX + 2); }, relayout: true, help: 'Rotary needs the Common channel' },
  ...[0, 1].map((w) => stepped(w ? 'effectB' : 'effectA', w ? 'Depth' : 'Speed', G.effect, FX + 2 + w, (d) => effectSteps(fxType(d) === ROTARY ? 0 : fxType(d), w), (d) => (fxType(d) === ROTARY ? { hidden: true } : { label: effectLabel(fxType(d), w) }))),
];
export const PARAMS = [...COMMON, ...upTo(TRACKS).flatMap(trackParams)];
/** The message step (0-15) behind the value a stepped setting holds. */
export const stepOf = { reverbTime: (d) => { const l = reverbSteps(reverbType(d)); return l[nearest(l, d[REVERB + 2])].step; }, effect: (d, w) => { const l = effectSteps(fxType(d), w); return l[nearest(l, d[FX + 2 + w])].step; } };
export { effectValue, fxType, reverbType };
export const soundLabel = (d, t) => soundName(bankOf(d, t), d[trackAt(t) + 4]) ?? '';
export const playsKit = (d, t) => t === 0 || isKit(bankOf(d, t), d[trackAt(t) + 4]);

// ------------------------------------------------------------------ the notes of the drum kit: five settings a note, as controller values
export const NOTES = upTo(61).map((i) => 27 + i);
export const DRUM_COLUMNS = [['pitch', 'Pitch', 0x18, 64], ['level', 'Level', 0x1a, 100], ['pan', 'Pan', 0x1c, 64], ['reverb', 'Reverb send', 0x1d, 64], ['effect', 'Effect send', 0x1e, 0]];
export const DRUMS_SIZE = NOTES.length * DRUM_COLUMNS.length;
export const initDrums = () => Uint8Array.from(NOTES.flatMap(() => DRUM_COLUMNS.map((c) => c[3])));
export const noteLabel = (n) => GM_DRUMS[n] ?? noteName(n);
export const drumParams = () => NOTES.flatMap((n, i) => DRUM_COLUMNS.map(([key, label], k) => {
  const at = i * DRUM_COLUMNS.length + k, coarse = key === 'reverb' || key === 'effect', half = key === 'pan';
  return {
    key: `n${n}.${key}`, label, group: `${n} ${noteLabel(n)}`, section: `o${Math.floor(n / 12)}`, offset: at,
    ...(coarse ? { min: 0, max: 7, get: (d) => d[at] >> 4, set: (d, v) => { d[at] = v << 4; } } : half ? { min: 1, max: 63, format: side, get: (d) => Math.max(1, d[at] >> 1), set: (d, v) => { d[at] = 2 * v; } } : key === 'pitch' ? { min: 0, max: 127, format: (v) => signed(v - 64) } : { min: 0, max: 127 }),
  };
}));
