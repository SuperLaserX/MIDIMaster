// Kawai SX-240 (1984): eight voices of two DCOs with a sub oscillator and noise, VCF, HPF, two envelopes, one LFO and an
// ensemble; an upper and a lower sound (DUAL, SPLIT); 48 patches of 70 bytes with names of 8 characters; 8 sequence memories.
// Kawai's own OS takes notes, program changes, bend and the damper pedal: it drops every SysEx message and every other
// controller. A replacement OS (a master and a slave EPROM) adds what is here: controllers for every setting of the two
// sounds, patch and sequence messages, and a dump from the panel. Checked by running both master programs and the slave
// program in an emulator (tools/kawai/sx240_machine.mjs, tools/kawai/check_sx240.mjs); docs/devices/kawai-sx240.md.
//
// - `F0 40 7E 06 pp <140 halves, low first> F7`, pp 0-47 (A-1 ... F-8): stores a patch, only with MEMORY PROTECT at
//   Release. Byte 45h is the sum of bytes 00h-44h: with a wrong sum the unit plays its own start sound instead.
// - `F0 40 7E 07 pp <1024 halves> F7`, pp 0-7: a sequence memory. `F0 40 7E 08 01 <480 halves> F7`: sequence settings.
// - Controllers on the unit's channel (A) change the upper sound, on the next channel (16 -> 1) the lower sound. In OMNI
//   every channel is channel A. Program changes 0-47 on channel A load the upper sound and the lower one it names.
// - No answer, no request: the unit sends from its panel only (TAPE ENABLE, then 4: patches; 3: sequences).
// - `F0 40 7E` is no Kawai channel message (those are F0 40 0n), so no other Kawai editor here takes it.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { programList } from '../generic/program-list.js';
import { paramIO, tidy, adsr, hashBytes, clamp } from './translate-helpers.js';

export const SIZE = 70, COUNT = 48, SEQS = 8, SEQ_SIZE = 512, EXTRA_SIZE = 240;
export const CC_PAUSE = 5, PC_PAUSE = 100; // ms the unit needs after a controller and after a program change
const SUM = 0x45, CURSOR = 0x29, CHORD = 0x2a, CHORD_NOTES = 7, LINK = 0x33;
/** Patches as the panel selects them: BANK A-F, then number 1-8. */
export const label = (n) => `${'ABCDEF'[n >> 3]}-${(n & 7) + 1}`;
const DUMP_PATCHES = 'press TAPE ENABLE, then 4: all 48 patches, one message each (about 5 s). The unit then starts again';
const DUMP_SEQS = 'when it shows the patch name again, press TAPE ENABLE, then 3: the 8 sequence memories and their settings (about 6 s)';

// ------------------------------------------------------------------ the name: 8 codes of the display, last character first
// 00h-32h as the display draws them; 33h-3Ch: the digits again (drawn in the other half of the cell); 3Dh-3Fh: the
// pictures of a falling sawtooth, a rising sawtooth and a pulse; 40h and every code above it: a space.
export const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ[]"$%&<>*+-,/=?';
const PICTURES = '\\^_';
const SPACE = 0x40;
const charOf = (c) => (c < CHARS.length ? CHARS[c] : c <= 0x3c ? CHARS[c - 0x33] : c <= 0x3f ? PICTURES[c - 0x3d] : ' ');
const codeOf = (ch) => { const i = CHARS.indexOf(ch); return i >= 0 ? i : PICTURES.includes(ch) ? 0x3d + PICTURES.indexOf(ch) : SPACE; };
export const nameOf = (d) => Array.from({ length: 8 }, (_, i) => charOf(d[7 - i] ?? SPACE)).join('').replace(/\s+$/, '');
export const setName = (d, text) => { const t = [...String(text ?? '').toUpperCase()]; for (let i = 0; i < 8; i++) d[7 - i] = i < t.length ? codeOf(t[i]) : SPACE; return d; };

// ------------------------------------------------------------------ the settings, named as the display names them
const G = { dco1: 'DCO-1', dco2: 'DCO-2', dco: 'DCO', vcf: 'VCF', vcfEg: 'VCF EG', vca: 'VCA', vcaEg: 'VCA EG', lfo: 'LFO', key: 'Key assign', chord: 'CHORD memory', link: 'Lower sound', shown: 'Shown on the unit' };
const STORED = 'No controller: it goes to the unit with Store.';
const onOff = [[0, 'Off'], [1, 'On']];
const signed = (v) => (v === 49 ? '0' : v > 49 ? `+${v - 49}` : String(v - 49));
/** One byte 0-99. */
const val = (group, key, name, offset, cc, help, more = {}) => ({ group, key, label: name, offset, size: 1, min: 0, max: 99, cc, kind: 'value', ...(help ? { help } : {}), ...more });
/** One bit: a switch. */
const sw = (group, key, name, offset, bit, cc, help, more = {}) => ({ group, key, label: name, offset, size: 1, shift: bit, bits: 1, options: onOff, control: 'switch', cc, kind: 'switch', ...(help || cc == null ? { help: [help, cc == null ? STORED : ''].filter(Boolean).join(' ') } : {}), ...more });
/** One of three bits of a byte, the highest first: the choice the display shows. A byte with none of them reads as `none`. */
const pick = (group, key, name, offset, top, names, cc, help, none = 0) => ({
  group, key, label: name, offset, size: 1, options: names.map((n, i) => [i, n]), cc, kind: 'three', ...(help || cc == null ? { help: [help, cc == null ? STORED : ''].filter(Boolean).join(' ') } : {}),
  get: (d) => { for (let i = 0; i < 3; i++) if (d[offset] & (1 << (top - i))) return i; return none; },
  set: (d, v) => { d[offset] = (d[offset] & ~(7 << (top - 2))) | (1 << (top - clamp(v, 0, 2))); },
});
const LINKS = Array.from({ length: COUNT }, (_, n) => ((n >> 3) << 4) | (n & 7));
const CURSORS = ['CHORD', 'MONO / POLY', 'PORTA', 'SAW', 'PULS', 'PW/PWM', 'S-OSC', 'COARS', 'FINE', 'NOISE', 'BRASS', 'CUTOFF', 'RESONA', 'VCF-EG', 'F-KCV', 'F-LFO', 'F-BEND', 'A-LFO', 'VCA-EG', 'HPF', 'ENSEM',
  'SPLIT', 'BEAT', 'TEMPO', 'FEET', 'O-LFO', 'AUTBND', 'O-BEND', 'DCO-2', 'LFOSPD', 'DELAY', 'LFO', 'REVSE', 'F-ATAK', 'F-DCAY', 'F-SUST', 'F-RLS', 'L-TRG', 'A-ATAK', 'A-DCAY', 'A-SUST', 'A-RLS'];
const CHORD_OPTIONS = [[0, 'Off'], ...Array.from({ length: 61 }, (_, i) => [0x40 + i, i ? `+${i}` : '0'])];
/** Glissando and portamento are bits 6 and 5 of one byte: the unit clears both, then sets the one switched on. */
const glide = (key, name, bit, cc, help) => ({
  group: G.key, key, label: name, offset: 0x3b, size: 1, options: onOff, control: 'switch', cc, kind: 'switch', only: 'upper', help,
  get: (d) => (d[0x3b] >> bit) & 1, set: (d, v) => { d[0x3b] = (d[0x3b] & 0x9f) | (v ? 1 << bit : 0); },
});
export const PARAMS = [
  sw(G.dco1, 'saw', 'SAW', 0x3c, 4, 14, 'Sawtooth wave.'),
  pick(G.dco1, 'pulse', 'PULS', 0x3c, 7, ['PULS-OFF', 'PULS-PW', 'PULS-PWM'], 15, 'Pulse wave: off, a set width, or a width that moves.'),
  val(G.dco1, 'pw', 'PW/PWM', 0x0c, 16, 'For PULS-PW and PULS-PWM.'),
  sw(G.dco1, 'sub', 'S-OSC', 0x40, 1, 17, 'Sub oscillator.'),
  sw(G.dco2, 'dco2', 'DCO-2', 0x3f, 6, 21, 'The second oscillator.'),
  val(G.dco2, 'coarse', 'COARS', 0x22, 18, 'Pitch of DCO-2 against DCO-1, in large steps.', { format: signed }),
  val(G.dco2, 'fine', 'FINE', 0x23, 19, 'Pitch of DCO-2 against DCO-1, in small steps.', { format: signed }),
  sw(G.dco2, 'brass', 'BRASS', 0x40, 0, 22),
  val(G.dco2, 'noise', 'NOISE', 0x0f, 23, 'Noise level.'),
  pick(G.dco, 'feet', 'FEET', 0x3c, 3, ['16 FEET', '8 FEET', '4 FEET'], 20, 'The octave of the oscillators.', 1),
  val(G.dco, 'oLfo', 'O-LFO', 0x0b, 77, 'LFO depth on the pitch.'),
  val(G.dco, 'autoBend', 'AUTBND', 0x0a, 41, 'Automatic pitch bend at the start of a note.'),
  val(G.dco, 'oBend', 'O-BEND', 0x08, 3, 'How far the bender moves the pitch.'),
  val(G.vcf, 'cutoff', 'CUTOFF', 0x10, 74, 'Cutoff frequency.'),
  val(G.vcf, 'reso', 'RESONA', 0x11, 71, 'Resonance.'),
  val(G.vcf, 'vcfEg', 'VCF-EG', 0x14, 24, 'Envelope depth on the cutoff.'),
  val(G.vcf, 'fKcv', 'F-KCV', 0x12, 25, 'How much the cutoff follows the keyboard.'),
  val(G.vcf, 'fLfo', 'F-LFO', 0x13, 26, 'LFO depth on the cutoff.'),
  val(G.vcf, 'fBend', 'F-BEND', 0x21, 27, 'How far the bender moves the cutoff.'),
  val(G.vcf, 'hpf', 'HPF', 0x17, 42, 'High-pass filter.'),
  val(G.vcfEg, 'fAttack', 'F-ATAK', 0x18, 28, 'Attack time.'),
  val(G.vcfEg, 'fDecay', 'F-DCAY', 0x19, 29, 'Decay time.'),
  val(G.vcfEg, 'fSustain', 'F-SUST', 0x1a, 30, 'Sustain level.'),
  val(G.vcfEg, 'fRelease', 'F-RLS', 0x1b, 31, 'Release time.'),
  val(G.vca, 'vcaEg', 'VCA-EG', 0x15, 32, 'Envelope depth on the level.'),
  val(G.vca, 'aLfo', 'A-LFO', 0x16, 92, 'LFO depth on the level.'),
  sw(G.vca, 'ensemble', 'ENSEM', 0x3f, 5, 43, 'Ensemble effect.'),
  val(G.vcaEg, 'aAttack', 'A-ATAK', 0x1c, 73, 'Attack time.'),
  val(G.vcaEg, 'aDecay', 'A-DCAY', 0x1d, 33, 'Decay time.'),
  val(G.vcaEg, 'aSustain', 'A-SUST', 0x1e, 34, 'Sustain level.'),
  val(G.vcaEg, 'aRelease', 'A-RLS', 0x1f, 72, 'Release time.'),
  val(G.lfo, 'lfoSpeed', 'LFOSPD', 0x0e, 35, 'LFO speed.'),
  val(G.lfo, 'lfoDelay', 'DELAY', 0x0d, 36, 'Time before the LFO starts.'),
  pick(G.lfo, 'lfoWave', 'LFO', 0x3f, 2, ['Pulse', 'TRI', 'Sawtooth'], 37, 'LFO waveform. The display shows a picture for pulse and sawtooth.', 1),
  sw(G.lfo, 'reverse', 'REVSE', 0x3f, 3, 38, 'Turns the LFO waveform upside down.'),
  sw(G.lfo, 'trigger', 'L-TRG', 0x3f, 4, 39, 'Each key starts the LFO again.'),
  sw(G.lfo, 'lfoOff', 'LFO DISABLE', 0x3c, 0, 40, 'On: no LFO for this sound.', { inverted: true }),
  pick(G.key, 'assign', 'MONO / POLY', 0x3b, 3, ['MONO', 'POLY-4', 'POLY-8'], null, '', 2),
  glide('glissando', 'GLISSANDO', 6, 44, 'Upper sound only. Switches PORTAMENTO off.'),
  glide('portamento', 'PORTAMENTO', 5, 65, 'Upper sound only. Switches GLISSANDO off.'),
  val(G.key, 'porta', 'PORTA', 0x09, 5, 'Speed of PORTAMENTO and GLISSANDO.'),
  sw(G.key, 'hold', 'HOLD', 0x40, 2, null, 'Notes sound on when the keys are released. The next key played ends them.'),
  sw(G.key, 'octave', 'OCTAVE UP', 0x3e, 3, null, 'Lower sound only: one octave higher.', { only: 'lower' }),
  ...Array.from({ length: CHORD_NOTES }, (_, i) => ({ group: G.chord, key: `chord${i + 1}`, label: `Note ${i + 1}`, offset: CHORD + i, size: 1, options: CHORD_OPTIONS, control: 'list', kind: 'stored', help: `Semitones above the key played. The list ends at the first Off. ${STORED}` })),
  { group: G.link, key: 'link', label: 'Lower patch', offset: LINK, size: 1, kind: 'stored', only: 'upper', help: `The patch the unit loads as the lower sound when it selects this patch. ${STORED}`,
    ...programList({ object: 'patch', values: LINKS, label: (v) => label(((v >> 4) << 3) | (v & 7)), slot: (v) => [(v >> 4) << 3, v & 7] }) },
  { group: G.shown, key: 'cursor', label: 'Parameter', offset: CURSOR, size: 1, options: CURSORS.map((n, i) => [i, n]), control: 'list', kind: 'stored', help: `The parameter the display shows when the patch is selected. No effect on the sound. ${STORED}` },
];
const byKey = new Map(PARAMS.map((p) => [p.key, p]));
const byCc = new Map(PARAMS.filter((p) => p.cc != null).map((p) => [p.cc, p]));
const LAYOUT = [G.dco1, G.dco2, G.dco, G.vcf, G.vcfEg, G.vca, G.vcaEg, G.lfo, G.key, G.chord, G.link, G.shown];
const paramsFor = (which) => PARAMS.filter((p) => !p.only || p.only === which).map((p) => ({ ...p }));

/** The checksum the unit wants in byte 45h. */
export const sumOf = (d) => { let s = 0; for (let i = 0; i < SUM; i++) s += d[i]; return s & 0xff; };
/** The patch with its checksum written. */
export const withSum = (d) => { const o = new Uint8Array(SIZE); o.set(Uint8Array.from(d).subarray(0, SIZE)); o[SUM] = sumOf(o); return o; };
/** A patch every value of which the unit's panel can show: numbers to 99, one choice of each three, a chord list without holes. */
export function tidyPatch(d) {
  const o = withSum(d);
  for (const p of PARAMS) if (p.kind === 'value' && o[p.offset] > 99) o[p.offset] = 99;
  for (const p of PARAMS) if (p.kind === 'three') p.set(o, p.get(o));
  if (o[CURSOR] >= CURSORS.length) o[CURSOR] = 3;
  if (!LINKS.includes(o[LINK])) o[LINK] = 0x11;
  const notes = []; for (let i = 0; i < CHORD_NOTES; i++) { const v = o[CHORD + i]; if (v < 0x40 || v > 0x7c) break; notes.push(v); }
  for (let i = 0; i <= CHORD_NOTES; i++) o[CHORD + i] = notes[i] ?? 0;
  return withSum(o);
}
const START = { saw: 1, pulse: 0, pw: 50, coarse: 49, fine: 49, feet: 1, oBend: 20, cutoff: 70, reso: 10, vcfEg: 30, fKcv: 50, fDecay: 50, fSustain: 50, fRelease: 30, vcaEg: 99, aDecay: 50, aSustain: 99, aRelease: 30, lfoSpeed: 60, lfoWave: 1, lfoOff: 0, assign: 2, cursor: 11 };
export function initPatch() {
  const d = new Uint8Array(SIZE); d[0x3b] = 0x01; setName(d, 'INIT');
  for (const [k, v] of Object.entries(START)) { const p = byKey.get(k); if (p.set) p.set(d, v); else if (p.bits) d[p.offset] = (d[p.offset] & ~(1 << p.shift)) | (v << p.shift); else d[p.offset] = v; }
  return withSum(d);
}

// ------------------------------------------------------------------ messages
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const chFor = (ctx, which) => (which === 'lower' ? (chOf(ctx) + 1) & 15 : chOf(ctx));
const pc = (ctx, n) => [0xc0 | chOf(ctx), n];
const own = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x40 && raw[2] === 0x7e && raw[raw.length - 1] === 0xf7;
const halves = (d) => { const o = []; for (const b of d) o.push(b & 15, b >> 4); return o; };
const whole = (raw, n) => Uint8Array.from({ length: n }, (_, i) => (raw[5 + 2 * i] & 15) | ((raw[6 + 2 * i] & 15) << 4));
export const patchMsg = (n, d) => { if (!(n >= 0 && n < COUNT)) throw new Error('patches A-1 to F-8 only'); return [0xf0, 0x40, 0x7e, 0x06, n, ...halves(withSum(d)), 0xf7]; };
export const isPatch = (raw) => own(raw) && raw.length === 2 * SIZE + 6 && raw[3] === 0x06 && raw[4] < COUNT;
export const decodePatch = (raw) => ({ n: raw[4], data: whole(raw, SIZE) });
export const isSequence = (raw) => own(raw) && raw.length === 2 * SEQ_SIZE + 6 && raw[3] === 0x07 && raw[4] < SEQS;
export const isSeqSettings = (raw) => own(raw) && raw.length === 2 * EXTRA_SIZE + 6 && raw[3] === 0x08 && raw[4] === 0x01;
export const sequenceMsg = (n, d) => [0xf0, 0x40, 0x7e, 0x07, n, ...halves(Uint8Array.from({ length: SEQ_SIZE }, (_, i) => d[i] ?? 0)), 0xf7];
export const seqSettingsMsg = (d) => [0xf0, 0x40, 0x7e, 0x08, 0x01, ...halves(Uint8Array.from({ length: EXTRA_SIZE }, (_, i) => d[i] ?? 0)), 0xf7];
const isAny = (raw) => isPatch(raw) || isSequence(raw) || isSeqSettings(raw);

/** The controller value that sets parameter p to v: the unit reads 0-49 / 50 up as off / on, 0-33 / 34-67 / 68 up as the three choices. */
export const ccValue = (p, v) => (p.kind === 'switch' ? ((p.inverted ? !v : v) ? 127 : 0) : p.kind === 'three' ? [0, 50, 127][v] : Math.min(99, v));
export const settingMsg = (p, v, ctx, which = 'upper') => (p.cc == null || (p.only && p.only !== which) ? null : [0xb0 | chFor(ctx, which), p.cc, ccValue(p, v)]);
/** What a controller does to a sound, as the unit does it. False: the unit has no such controller. */
export function applyCc(d, cc, value, which = 'upper') {
  const p = byCc.get(cc); if (!p || cc > 92) return false;
  const v = Math.min(99, value);
  // glissando and portamento work on the upper sound from both channels
  if (p.kind === 'value') d[p.offset] = v;
  else if (p.kind === 'three') p.set(d, v < 34 ? 0 : v < 68 ? 1 : 2);
  else { const on = (v >= 50) !== !!p.inverted; if (p.set) p.set(d, on ? 1 : 0); else d[p.offset] = (d[p.offset] & ~(1 << p.shift)) | (on ? 1 << p.shift : 0); }
  return which !== 'lower' || p.only !== 'upper';
}
/** Every setting that has a controller, for the upper or the lower sound. */
export const allSettings = (d, ctx, which = 'upper') => PARAMS.flatMap((p) => { const m = settingMsg(p, p.get ? p.get(d) : p.bits ? (d[p.offset] >> p.shift) & 1 : d[p.offset], ctx, which); return m ? [m] : []; });

// ------------------------------------------------------------------ translator
const FAMILY = 'kawai-sx240';
const LFO_COMMON = ['square', 'triangle', 'saw'];
function toCommon(d) {
  const { get } = paramIO(PARAMS), u = (k) => get(d, k) / 99;
  const oct = 12 * (get(d, 'feet') - 1), pulse = get(d, 'pulse'), osc = [];
  const waves = (more) => { if (get(d, 'saw')) osc.push({ wave: 'saw', ...more }); if (pulse) osc.push({ wave: 'square', pulseWidth: pulse === 1 ? u('pw') : 0.5, ...(pulse === 2 ? { pwmDepth: u('pw') } : {}), ...more }); };
  waves({ coarse: oct, fine: 0, level: 1 });
  if (get(d, 'dco2')) waves({ coarse: oct + get(d, 'coarse') - 49, fine: get(d, 'fine') - 49, level: 1 });
  if (get(d, 'sub')) osc.push({ wave: 'square', coarse: oct - 12, fine: 0, level: 1 });
  if (get(d, 'noise')) osc.push({ wave: 'noise', level: u('noise') });
  const glide = get(d, 'portamento') || get(d, 'glissando');
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: get(d, 'assign') === 0 ? 'mono' : 'poly', portamento: { on: !!glide, time: u('porta') } },
    osc: osc.length ? osc : [{ wave: 'saw', coarse: oct, fine: 0, level: 0 }],
    pitch: { lfo1: get(d, 'lfoOff') ? 0 : u('oLfo') },
    filter: { type: 'lpf', slope: 24, cutoff: u('cutoff'), resonance: u('reso'), keyTrack: u('fKcv'), envDepth: u('vcfEg'), lfo1: get(d, 'lfoOff') ? 0 : u('fLfo'), env: adsr(u('fAttack'), u('fDecay'), u('fSustain'), u('fRelease')) },
    amp: { level: u('vcaEg'), lfo1: get(d, 'lfoOff') ? 0 : u('aLfo'), env: adsr(u('aAttack'), u('aDecay'), u('aSustain'), u('aRelease')) },
    lfo: [{ wave: LFO_COMMON[get(d, 'lfoWave')], rate: u('lfoSpeed'), fade: u('lfoDelay') }],
    effects: get(d, 'ensemble') ? { modulation: { type: 'chorus', level: 1 } } : {},
    extra: { family: FAMILY, model: FAMILY, patch: toBase64(withSum(d)), match: hashBytes(Uint8Array.from(d).subarray(8, SUM)) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.patch) { d.set(withSum(fromBase64(c.extra.patch))); r.mapped.push('the whole patch (same model)'); return { data: d, report: r }; }
  const { set } = paramIO(PARAMS, r);
  const u = (k, v, what) => { if (Number.isFinite(v)) set(d, k, clamp(Math.round(99 * v), 0, 99), what); };
  const eg = (n, e, what) => { if (!e) return; u(`${n}Attack`, e.attack, what); u(`${n}Decay`, e.decay); u(`${n}Sustain`, e.sustain); u(`${n}Release`, e.release); };
  if (c.name) { setName(d, c.name); r.mapped.push('name'); if ([...String(c.name).toUpperCase()].some((ch) => ch !== ' ' && !CHARS.includes(ch)) || String(c.name).length > 8) r.approximated.push('name: 8 characters of the unit\'s display'); }
  const all = (c.osc || []).filter((o) => o && o.wave), noise = all.find((o) => o.wave === 'noise');
  const oscs = all.filter((o) => o.wave !== 'noise' && o.level !== 0);
  const wide = { 'wide-': -24, 'wide+': 24 };
  const pitchOf = (o) => (wide[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0) + (Number(o.fine) || 0) / 100;
  const isPulse = (o) => /square|pulse/.test(o.wave);
  // both DCOs play the same waves: the lowest pitch that stands on an octave is DCO-1, another pitch is DCO-2
  const pitches = [...new Set(oscs.map((o) => Math.round(pitchOf(o) * 100) / 100))].sort((a, b) => a - b);
  const subAt = pitches.length > 1 && oscs.filter((o) => Math.abs(pitchOf(o) - pitches[0]) < 0.01).every(isPulse) && pitches.includes(pitches[0] + 12) ? pitches.shift() : null;
  const one = pitches.find((p) => Math.abs(p / 12 - Math.round(p / 12)) < 0.01) ?? pitches[0] ?? 0, two = pitches.find((p) => p !== one);
  const feet = clamp(1 + Math.round(one / 12), 0, 2);
  set(d, 'feet', feet, oscs.length ? 'oscillator pitch' : null);
  if (oscs.length && Math.abs(one - 12 * (feet - 1)) > 0.01) r.approximated.push('oscillator pitch: 16, 8 or 4 feet');
  set(d, 'saw', oscs.some((o) => !isPulse(o)) || !oscs.length ? 1 : 0, oscs.length ? 'oscillator waveforms' : null);
  const pulse = oscs.find(isPulse);
  set(d, 'pulse', pulse ? (pulse.pwmDepth ? 2 : 1) : 0); if (pulse) u('pw', pulse.pwmDepth || (pulse.pulseWidth ?? 0.5), 'pulse width');
  if (oscs.some((o) => !/^(saw|square|pulse)$/.test(o.wave))) r.approximated.push(`waveforms: ${[...new Set(oscs.map((o) => o.wave).filter((w) => !/^(saw|square|pulse)$/.test(w)))].join(', ')} as a sawtooth`);
  set(d, 'sub', subAt === null ? 0 : 1, subAt === null ? null : 'sub oscillator');
  if (two === undefined) set(d, 'dco2', 0);
  else {
    const off = two - 12 * (feet - 1), semis = clamp(Math.round(off), -49, 50);
    set(d, 'dco2', 1, 'second oscillator'); set(d, 'coarse', 49 + semis); set(d, 'fine', clamp(49 + Math.round((off - semis) * 100), 0, 99));
    r.approximated.push('second oscillator: the same waveforms as the first; its tuning steps are the unit\'s own');
  }
  if (pitches.length > 2) r.dropped.push(`${pitches.length - 2} more oscillator pitch${pitches.length > 3 ? 'es' : ''}`);
  u('noise', noise ? noise.level ?? 1 : 0, noise ? 'noise' : null);
  if (oscs.some((o) => o.sync)) r.dropped.push('oscillator sync');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation');
  const f = c.filter;
  if (f) {
    u('cutoff', f.cutoff, 'filter cutoff'); u('reso', f.resonance, 'resonance'); u('fKcv', f.keyTrack, 'filter key follow'); u('vcfEg', Math.abs(Number(f.envDepth) || 0), 'filter envelope depth');
    if (f.envDepth < 0) r.approximated.push('filter envelope: no negative depth');
    if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
    eg('f', f.env, 'filter envelope');
  }
  eg('a', c.amp?.env, 'amplifier envelope'); u('vcaEg', c.amp?.level, 'level');
  const l = c.lfo?.[0], depth = (src) => Math.max(Math.abs(Number(src?.lfo1) || 0), Math.abs(Number(src?.lfo2) || 0));
  u('oLfo', depth(c.pitch), 'pitch LFO depth'); u('fLfo', depth(f), 'filter LFO depth'); u('aLfo', depth(c.amp), 'tremolo');
  if (l) { const w = { square: 0, triangle: 1, sine: 1, saw: 2 }[l.wave]; if (w != null) set(d, 'lfoWave', w, 'LFO waveform'); u('lfoSpeed', l.rate, 'LFO speed'); u('lfoDelay', l.fade ?? 0); if (l.wave === 'sample-hold') r.approximated.push('LFO: no random waveform'); }
  if ([c.pitch, f, c.amp].some((s) => s?.lfo1 && s?.lfo2) || (c.lfo?.length > 1 && [c.pitch, f, c.amp].some((s) => s?.lfo2))) r.approximated.push('one LFO for every destination');
  set(d, 'lfoOff', 0);
  if (c.pitch?.envDepth) r.dropped.push('pitch envelope (set AUTBND by ear)');
  if (c.voice?.mode) set(d, 'assign', /mono|legato|unison/.test(c.voice.mode) ? 0 : 2, 'key assign');
  if (c.voice?.mode === 'unison') r.approximated.push('unison as MONO');
  if (c.voice?.portamento) { set(d, 'portamento', c.voice.portamento.on ? 1 : 0, 'portamento'); u('porta', c.voice.portamento.time); }
  let chorus = false;
  for (const [k, e] of Object.entries(c.effects || {})) { if (!e?.level) continue; if (/chorus|ensemble/i.test(`${e.type || ''}`) || (k === 'modulation' && !e.type)) chorus = true; else r.dropped.push(e.type ? `${k}: ${e.type}` : k); }
  set(d, 'ensemble', chorus ? 1 : 0, chorus ? 'ensemble' : null);
  if (c.velocity?.on && Object.values(c.velocity.depths || {}).some(Boolean)) r.dropped.push('velocity (the unit has none)');
  return { data: withSum(d), report: tidy(r) };
}

// ------------------------------------------------------------------ what the unit sent from its panel
/** The last patches, kept 10 minutes and changed with every store: {at, patches: Map(n -> data)}. */
const unit = { at: 0, patches: null };
const kept = () => (unit.patches && Date.now() - unit.at < 600000 ? unit.patches : null);
function listenDump(api, { first = 60000, quiet = 1500 } = {}) {
  const tr = api.g?.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open to receive the patches.'));
  api.toast?.(`On the SX-240 ${DUMP_PATCHES.replace(/:[^]*/, '')}.`, 'info');
  return new Promise((resolve, reject) => {
    const got = new Map(); let off = null;
    let timer = setTimeout(() => { off?.(); reject(new Error('Nothing arrived: on the SX-240 press TAPE ENABLE, then 4. The unit sends patches only with the replacement OS.')); }, first);
    off = tr.on('sysex', (raw) => {
      if (!isPatch(raw)) return;
      const { n, data } = decodePatch(raw); got.set(n, data); clearTimeout(timer);
      const done = () => { off(); Object.assign(unit, { at: Date.now(), patches: got }); resolve(got); };
      if (got.size === COUNT) done(); else timer = setTimeout(done, quiet);
    });
    // demo mode: as if the switches were pressed
    if (tr.sim?.dump && typeof tr._reply === 'function') tr.sim.dump().forEach((m, i) => tr._reply(m, 200 + 50 * i));
  });
}

/** The unit's side of the messages, as the replacement OS takes them (os: 'kawai' for Kawai's own). */
export function simulate({ os = 'replacement' } = {}) {
  const WORDS = ['BRASS', 'STRINGS', 'ORGAN', 'BASS', 'LEAD', 'PAD', 'BELL', 'SWEEP'];
  const vary = (i) => {
    const d = initPatch(); setName(d, `${WORDS[i & 7]} ${1 + (i >> 3)}`);
    d[0x10] = 30 + ((i * 11) % 65); d[0x11] = (i * 7) % 60; d[0x14] = (i * 13) % 80; d[0x1c] = (i * 5) % 40; d[0x1f] = 10 + ((i * 3) % 50);
    byKey.get('pulse').set(d, i % 3); byKey.get('feet').set(d, (i >> 1) % 3); d[LINK] = LINKS[(i + 8) % COUNT];
    return withSum(d);
  };
  const st = { os, ch: 0, omni: false, protect: false, patches: Array.from({ length: COUNT }, (_, i) => vary(i)), sequences: Array.from({ length: SEQS }, () => new Uint8Array(SEQ_SIZE)), settings: new Uint8Array(EXTRA_SIZE), at: 0, upper: null, lower: null };
  const load = (n) => { st.at = n; st.upper = st.patches[n].slice(); const l = st.upper[LINK]; st.lower = st.patches[l >= 0x58 ? 9 : ((l >> 4) << 3) | (l & 7)].slice(); };
  load(0);
  return {
    state: st,
    dump: () => st.patches.map((d, n) => patchMsg(n, d)),
    dumpSequences: () => [...st.sequences.map((d, n) => sequenceMsg(n, d)), seqSettingsMsg(st.settings)],
    handle(b) {
      if (!b.length) return null;
      const s = b[0] & 0xf0, ch = b[0] & 15;
      if (b[0] < 0xf0) {
        const a = st.omni || ch === st.ch, lower = !st.omni && ch === ((st.ch + 1) & 15);
        if (s === 0xc0 && a && b[1] < COUNT) load(b[1]);
        if (s === 0xb0 && os !== 'kawai' && (a || lower)) { const p = byCc.get(b[1]); applyCc(lower && p?.only !== 'upper' ? st.lower : st.upper, b[1], b[2]); }
        return null;
      }
      if (os === 'kawai' || st.protect) return null;
      if (isPatch(b)) st.patches[b[4]] = whole(b, SIZE);
      else if (isSequence(b)) st.sequences[b[4]] = whole(b, SEQ_SIZE);
      else if (isSeqSettings(b)) st.settings = whole(b, EXTRA_SIZE);
      return null;
    },
  };
}

// ------------------------------------------------------------------ the editor
const BANKS = Array.from('ABCDEF', (b, i) => [8 * i, `BANK ${b}`]);
const NOTE = {
  upper: 'Editing and Store need the Tauntek replacement OS: with Kawai\'s own OS only Select works. Changes go to the upper sound as controllers on the channel selected here, and Store keeps them. Settings marked "No controller", and the name, go to the unit with Store only. Store sends the patch into the memory, then selects it. Kawai\'s own OS drops every SysEx message and every controller but the damper pedal. The unit sends its patches only from its panel.',
  lower: 'Needs the Tauntek replacement OS, and a MIDI channel that is not OMNI. Changes go to the lower sound as controllers on the channel after the one selected here (after 16: channel 1). In OMNI every channel changes the upper sound. The unit loads the lower sound together with the upper patch that names it (Lower patch on the Upper page): no message selects it alone. GLISSANDO, PORTAMENTO and Lower patch belong to the upper sound.',
};
const sound = (which) => ({
  key: which === 'upper' ? 'patch' : 'lower', page: which === 'upper' ? 'Upper' : 'Lower', icon: which === 'upper' ? '◆' : '◇', label: which === 'upper' ? 'Patch' : 'Lower patch',
  size: SIZE, init: initPatch, params: paramsFor(which), cols: 4, name: nameOf, namesFrom: ['patch'],
  nameField: { length: 8, get: nameOf, set: setName, chars: `${CHARS} ${PICTURES}`, upper: true, help: 'The characters of the unit\'s display. \\ ^ _ are its pictures of a falling sawtooth, a rising sawtooth and a pulse. No controller: Store sends the name' },
  layout: LAYOUT.filter((group) => PARAMS.some((p) => p.group === group && (!p.only || p.only === which))).map((group) => ({ group })),
  groupInfo: {
    [G.vcfEg]: { envelope: { keys: { attack: 'fAttack', decay: 'fDecay', sustain: 'fSustain', release: 'fRelease' } } },
    [G.vcaEg]: { envelope: { keys: { attack: 'aAttack', decay: 'aDecay', sustain: 'aSustain', release: 'aRelease' } } },
    [G.chord]: { note: 'The notes that one key plays with CHORD on.' },
  },
  note: NOTE[which],
  sendParam: (p, v, _d, ctx) => settingMsg(p, v, ctx, which),
  sendAll: { label: which === 'upper' ? 'Send to the upper sound' : 'Send to the lower sound', build: (d, ctx) => allSettings(d, ctx, which) },
  toSyx: (d) => patchMsg(COUNT - 1, d),
  fromSyx: (msgs) => { for (const m of msgs) if (isPatch(m)) return decodePatch(m).data; return null; },
  // Only settings that a controller carries: the others would change on the page and not in the sound.
  generator: { send: 'all', exclude: ['cursor', 'link', 'assign', 'hold', 'octave', G.chord], fix: tidyPatch },
  slots: {
    label: 'Patches', banks: BANKS, count: () => 8, slotLabel: (b, i) => label(b + i), needs: 'reply', name: nameOf,
    fetch: async (api, b, i) => {
      const d = (kept() || await listenDump(api)).get(b + i);
      if (!d) throw new Error(`Patch ${label(b + i)} did not arrive.`);
      return Uint8Array.from(d);
    },
    scanBank: async (api, b, onName) => { const all = kept() || await listenDump(api); for (let i = 0; i < 8; i++) { const d = all.get(b + i); if (d) onName(i, nameOf(d)); } },
    scanNote: () => `The unit sends its patches only from its panel: ${DUMP_PATCHES.replace(/:[^]*/, '')}.`,
    store: (b, i, ctx, d) => { unit.patches?.set(b + i, withSum(d)); return which === 'upper' ? [patchMsg(b + i, d), pc(ctx, b + i)] : [patchMsg(b + i, d)]; },
    storeQuestion: (b, i) => `Store the sound into patch ${label(b + i)}? This replaces what is there. MEMORY PROTECT must be at Release.`,
    ...(which === 'upper' ? { recall: (b, i, ctx) => pc(ctx, b + i), recallNeeds: 'pc' } : {}),
    note: () => `Edit waits until the unit sends its patches (${DUMP_PATCHES.replace(/:[^]*/, '')}) and keeps them for 10 minutes.${which === 'lower' ? ' Store writes the memory only: the lower sound changes when the unit loads it again.' : ''}`,
  },
  toCommon, fromCommon,
});

const describe = (raw) => {
  if (isPatch(raw)) return `SX-240 patch ${label(raw[4])} "${nameOf(whole(raw, 8))}"`;
  if (isSequence(raw)) return `SX-240 sequence memory ${raw[4] + 1}`;
  if (isSeqSettings(raw)) return 'SX-240 sequence settings';
  return null;
};
export default {
  simulate,
  credits: 'Works with the SX-240 replacement firmware by R. (Bob) Grieb (Tauntek). Thanks to its maker.',
  coverage: 'With the Tauntek replacement OS: edits every setting of the upper and the lower sound, stores the 48 patches with their names, reads them when the unit sends them from its panel, and keeps the sequence memories as a backup. With Kawai\'s own OS only the selection of patches works: it has no patch data over MIDI.',
  sysex: { manufacturer: [0x40], deviceIdDefault: 0 },
  deviceId: false, identity: false, // the messages carry no channel, and nothing is answered
  minGap: 1,
  // the unit holds one controller at a time (it has it at most 2.3 ms after its last byte) and is away from MIDI for 59 ms
  // while a program change sends both sounds to its second processor; patch messages need no pause (emulator, check `pace`)
  gapAfter: (b) => ((b[0] & 0xf0) === 0xb0 ? CC_PAUSE : (b[0] & 0xf0) === 0xc0 ? PC_PAUSE : 0),
  deviceIds: ['kawai-sx240'],
  unitSetup: [
    { name: 'Operating system', value: 'Tauntek replacement OS (2 EPROMs)', where: 'The EPROMs inside the unit', need: 'everything except Select.', more: 'Kawai\'s own OS drops every SysEx message and every sound controller. It takes program changes, notes, bend and the damper pedal.', required: true },
    { name: 'MEMORY PROTECT', value: 'Release', where: 'MEMORY PROTECT switch', need: 'storing patches and sequences.', more: 'The display stops while the unit receives them.' },
    { name: 'MIDI channel', value: 'The channel selected here, not OMNI', where: 'Hold a number switch 1-8 and set the power to on. BANK A with it: 9-16. BANK B: OMNI.', need: 'program changes and controllers.', more: 'The display shows the channel when the power comes on. The lower sound uses the next channel (after 16: channel 1). In OMNI it has none.' },
  ],
  recognise: isAny,
  isOwn: own,
  isRequest: () => false,
  panelDump: { text: `${DUMP_PATCHES}; ${DUMP_SEQS}`, quiet: 20000, expect: COUNT + SEQS + 1 },
  describe,
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isPatch(m)) { const { n, data } = decodePatch(m); return [{ key: String(i), label: `Patch ${label(n)}`, name: nameOf(data), object: 'patch', data, msgs: [m] }]; }
    if (isSequence(m)) return [{ key: String(i), label: `Sequence memory ${m[4] + 1}`, name: '', object: null, msgs: [m] }];
    if (isSeqSettings(m)) return [{ key: String(i), label: 'Sequence settings', name: '', object: null, msgs: [m] }];
    return [];
  }),
  sendQuestion: (msgs) => {
    const p = msgs.filter(isPatch).map((m) => label(m[4])), s = msgs.filter((m) => isSequence(m) || isSeqSettings(m)).length;
    const what = [p.length ? (p.length > 3 ? `${p.length} patches (${p[0]} to ${p.at(-1)})` : `patch ${p.join(', ')}`) : '', s ? 'the sequence memories' : ''].filter(Boolean).join(' and ');
    return what ? `This replaces ${what} of the SX-240. MEMORY PROTECT must be at Release. Go on?` : null;
  },
  objects: [sound('upper'), sound('lower')],
};
export const _test = { unit, listenDump, LAYOUT, byKey, byCc, CURSORS, LINKS };
