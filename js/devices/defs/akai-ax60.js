// Akai AX60 (1985): six voices of one VCO, noise or a sampler input, VCF, two envelopes and an LFO, a slider for every
// setting; 64 programs (11-88) and 8 split presets. Read from its OS (v1.2) and checked by running it
// (tools/akai/ax60_machine.mjs); docs/devices/akai-ax60.md.
//
// - SysEx: `F0 47 <bytes> F7` writes the bytes into the memory as they are, from program 11 on: 26 bytes a program, then the
//   splits, 6 bytes each. No channel, address, check or answer. Nothing makes the unit send its programs.
// - The sliders are stored as 0-255, and a SysEx byte carries 0-127 (the unit ends the message at a higher one). So MIDI
//   reaches the lower half of each slider, EG polarity + and no VCA GATE. A TAPE recording carries everything.
// - More than 1720 bytes would run into the unit's working memory: never sent from here.
// - A program is heard by writing program 11 and choosing it. The old one goes back behind it when it is known and fits MIDI.
// - MEMORY PROTECT is in the hardware: while on, nothing sent arrives.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { compatibleIds } from '../../core/mainlib/compatible.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { parseWav, writeWav, floatToInt16 } from '../../core/wav.js';
import { h, clear, toast, confirmDialog, formDialog, pickFiles, downloadBlob, shortNote, splitSysex } from '../../core/ui/dom.js';
import { paramIO, tidy, adsr, hashBytes, clamp } from './translate-helpers.js';
import { programList } from '../generic/program-list.js';
import { encodeTape, decodeTape } from './akai-ax73-tape.js';

export const SIZE = 26, COUNT = 64, SPLITS = 8, SPLIT = 6;
export const BANK = SIZE * COUNT, USED = BANK + SPLITS * SPLIT;
/** What the unit saves to tape: all of it (8 spare bytes at the end), or programs 11-48 or 51-88 ("I" and "II"). */
export const TAPE_ALL = 1720, TAPE_HALF = BANK / 2;
/** A program's number as on the unit: bank 1-8, number 1-8. */
export const label = (i) => `${(i >> 3) + 1}${(i & 7) + 1}`;

// ------------------------------------------------------------------ a program, 26 bytes
const list = (names) => names.map((n, i) => [i, n]);
const onOff = list(['Off', 'On']);
const G = { lfo: 'LFO', vco: 'VCO', vcf: 'VCF', vca: 'VCA envelope', env: 'VCF envelope', play: 'Chorus and panel' };
const bits = (group, key, name, offset, shift, options, extra = {}) => {
  const mask = options.length > 4 ? 7 : options.length > 2 ? 3 : 1;
  return { group, key, label: name, offset, size: 1, options, get: (d) => { const v = (d[offset] >> shift) & mask; return v < options.length ? v : 0; }, set: (d, v) => { d[offset] = (d[offset] & ~(mask << shift) & 255) | (v << shift); }, ...extra };
};
const slider = (group, key, name, offset, help) => ({ group, key, label: name, offset, size: 1, min: 0, max: 255, control: 'fader', help: [help, '0-255 is the slider from 0 to 10. MIDI reaches 0-127.'].filter(Boolean).join(' ') });
export const PARAMS = [
  bits(G.lfo, 'lfoDest', 'LFO Select', 1, 4, list(['Off', 'VCO', 'VCF', 'VCA'])),
  bits(G.lfo, 'lfoWave', 'Waveform', 1, 0, list(['Saw down', 'Saw up', 'Triangle', 'Square', 'Random'])),
  slider(G.lfo, 'lfoDepth', 'Depth', 11), slider(G.lfo, 'lfoRate', 'Speed', 12), slider(G.lfo, 'lfoDelay', 'Delay', 13),
  bits(G.vco, 'octave', 'Octave', 0, 0, list(["32'", "16'", "8'", "4'", "2'"])),
  bits(G.vco, 'wave', 'Waveform', 0, 3, list(['Sawtooth', 'Triangle', 'Pulse', 'Triangle + Saw'])),
  bits(G.vco, 'noise', 'Noise', 0, 5, onOff, { control: 'switch' }), bits(G.vco, 'sampler', 'Sampler', 0, 6, onOff, { control: 'switch', help: 'The SAMPLER jack as the second sound.' }),
  slider(G.vco, 'pw', 'Pulse Width', 3), slider(G.vco, 'pwm', 'PW Speed', 4, 'Speed of the pulse width modulation.'),
  slider(G.vco, 'pitchEnv', 'EG Depth', 5, 'The VCF envelope moves the pitch.'),
  slider(G.vco, 'balance', 'A-B Balance', 2, '0: B only (noise, sampler). 255: A only (the VCO).'),
  bits(G.vcf, 'polarity', 'EG Polarity', 0, 7, list(['+', '-']), { help: '-: the VCF envelope works downwards, on the filter and the pitch. Not reached over MIDI.' }),
  slider(G.vcf, 'cutoff', 'Cut Off Freq', 7), slider(G.vcf, 'reso', 'Reso', 8), slider(G.vcf, 'keyFollow', 'Key Follow', 9),
  slider(G.vcf, 'vcoMod', 'VCO Mod', 6, 'The VCO modulates the filter.'), slider(G.vcf, 'hpf', 'HPF', 10),
  bits(G.vca, 'gate', 'VCA Gate', 1, 7, onOff, { control: 'switch', help: 'The VCA opens and shuts with the key, without its envelope; Depth Level still counts. Not reached over MIDI.' }),
  slider(G.vca, 'a1', 'Attack', 14), slider(G.vca, 'd1', 'Decay', 15), slider(G.vca, 's1', 'Sustain', 16), slider(G.vca, 'r1', 'Release', 17), slider(G.vca, 'level', 'Depth Level', 18, 'The loudness of the program.'),
  slider(G.env, 'a2', 'Attack', 19), slider(G.env, 'd2', 'Decay', 20), slider(G.env, 's2', 'Sustain', 21), slider(G.env, 'r2', 'Release', 22), slider(G.env, 'vcfEnv', 'Depth Level', 23),
  bits(G.play, 'chorus', 'Chorus', 24, 0, list(['Off', '1', '2'])),
  bits(G.play, 'egPanel', 'EG sliders set', 1, 6, list(['VCA EG', 'VCF EG']), { generator: false, help: 'Which envelope the five EG sliders of the panel change (the VCA EG and VCF EG buttons). No effect on the sound.' }),
];
const LAYOUT = Object.values(G);

export function initProgram() {
  const d = new Uint8Array(SIZE), { set } = paramIO(PARAMS);
  const v = { octave: 2, lfoWave: 2, lfoRate: 60, pw: 60, balance: 127, cutoff: 90, keyFollow: 60, d1: 60, s1: 127, r1: 20, level: 110, d2: 60, s2: 60, r2: 20, vcfEnv: 30 };
  for (const [k, x] of Object.entries(v)) set(d, k, x);
  return d;
}
/** The lists' unused values as the unit takes them. */
export function tidyProgram(d) {
  const o = Uint8Array.from({ length: SIZE }, (_, i) => d[i] ?? 0);
  if ((o[0] & 7) > 4) o[0] &= 0xf8;
  if ((o[1] & 15) > 4) o[1] &= 0xf0;
  o[24] = (o[24] & 3) > 2 ? 0 : o[24] & 3;
  o[25] = 0; // not a setting: WRITE on the unit leaves a remainder of its working memory here
  return o;
}
/** Whether a SysEx message can carry the bytes. */
export const fits = (d) => d.every((v) => v < 128);
/** The nearest sound MIDI can carry: sliders at 127 at most, EG polarity +, an open envelope for VCA GATE. */
export function forMidi(d) {
  const o = tidyProgram(d);
  if (o[1] & 0x80) { o[14] = 0; o[16] = 127; o[17] = 0; }
  o[0] &= 127; o[1] &= 127;
  return o.map((v) => Math.min(v, 127));
}
const changed = (d) => { const a = tidyProgram(d), { get } = paramIO(PARAMS); return PARAMS.filter((p) => p.options ? (p.key === 'polarity' || p.key === 'gate') && get(a, p.key) : a[p.offset] > 127); };

// ------------------------------------------------------------------ a split preset, 6 bytes
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const LOWEST = 12, HIGHEST = 72; // the 61 keys, MIDI notes 36-96
const keyName = (v) => `${KEYS[v % 12]}${Math.floor(v / 12)}`;
const programs = programList({ values: Array.from({ length: COUNT }, (_, i) => i), label, slot: () => null });
const flag = (section, key, name, bit, help) => ({ section, group: section === 'upper' ? 'Upper' : 'Lower', key, label: name, offset: 2, size: 1, options: onOff, control: 'switch', help, get: (d) => (d[2] >> bit) & 1, set: (d, v) => { d[2] = (d[2] & ~(1 << bit)) | (v << bit); } });
const channels = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
export const SPLIT_PARAMS = [
  { section: 'common', group: 'Keyboard', key: 'split', label: 'Split', offset: 3, size: 1, options: onOff, control: 'switch', relayout: true, get: (d) => d[3] & 1, set: (d, v) => { d[3] = (d[3] & ~1) | v; }, help: 'Off: the Upper program on the whole keyboard.' },
  { section: 'common', group: 'Keyboard', key: 'mode', label: 'Split Mode', offset: 3, size: 1, options: list(['0-6', '2-4', '4-2', '6-0']), get: (d) => (d[3] >> 1) & 3, set: (d, v) => { d[3] = (d[3] & ~6) | (v << 1); }, help: 'Voices of the Lower and the Upper program.' },
  { section: 'common', group: 'Keyboard', key: 'point', label: 'Split point', offset: 5, size: 1, options: Array.from({ length: HIGHEST - LOWEST + 2 }, (_, i) => [LOWEST + i, i > HIGHEST - LOWEST ? 'above the top key' : keyName(LOWEST + i)]), help: 'The lowest key of the Upper program. C1 is the bottom key (MIDI note 36).' },
  { section: 'upper', group: 'Upper', key: 'upper', label: 'Program', offset: 0, size: 1, ...programs, get: (d) => d[0] & 63, set: (d, v) => { d[0] = v; } },
  { section: 'upper', group: 'Upper', key: 'channel', label: 'Channel', offset: 4, size: 1, options: channels, get: (d) => d[4] & 15, set: (d, v) => { d[4] = v; }, help: 'Also the channel of the whole keyboard without a split.' },
  flag('upper', 'unisonU', 'Unison', 4), flag('upper', 'wheelU', 'Wheel', 2, 'The modulation wheel works on it.'),
  { section: 'lower', group: 'Lower', key: 'lower', label: 'Program', offset: 1, size: 1, ...programs, get: (d) => d[1] & 63, set: (d, v) => { d[1] = v; } },
  { section: 'lower', group: 'Lower', key: 'channelL', label: 'Channel', offset: 4, size: 1, options: channels, readOnly: true, get: (d) => (d[4] + 1) & 15, set: () => {}, help: 'Always the one after the Upper channel.' },
  flag('lower', 'unisonL', 'Unison', 5), flag('lower', 'wheelL', 'Wheel', 3, 'The modulation wheel works on it.'),
];
export const initSplit = () => Uint8Array.of(0, 1, 0x0c, 3, 0, 36);
export const tidySplit = (d) => Uint8Array.of(d[0] & 63, d[1] & 63, d[2] & 0x3c, d[3] & 7, d[4] & 15, d[5] & 127);

// ------------------------------------------------------------------ messages
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const pc = (ctx, n) => [0xc0 | chOf(ctx), n];
/** The memory from program 11 on: whole programs, and after all 64 whole splits. Refused when a byte does not fit. */
export function memoryMsg(bytes) {
  const n = bytes.length;
  if (!n || (n <= BANK ? n % SIZE : n > USED || (n - BANK) % SPLIT)) throw new Error('whole programs and splits only');
  if (!fits(bytes)) throw new Error('a value over 127 does not fit a MIDI message');
  return [0xf0, 0x47, ...bytes, 0xf7];
}
/** A message of whole programs (and splits) with every byte in its range: {programs, splits} or null. */
export function memoryOf(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x47 || raw[raw.length - 1] !== 0xf7) return null;
  const n = raw.length - 3;
  if (n < SIZE || n > USED || (n <= BANK ? n % SIZE : (n - BANK) % SPLIT)) return null;
  const d = Uint8Array.from(raw).subarray(2, 2 + n);
  if (!fits(d)) return null;
  const same = (a, b) => a.every((v, i) => v === b[i]);
  for (let i = 0; i + SIZE <= Math.min(n, BANK); i += SIZE) if (!same(d.subarray(i, i + SIZE), tidyProgram(d.subarray(i, i + SIZE)))) return null;
  for (let i = BANK; i < n; i += SPLIT) if (!same(d.subarray(i, i + SPLIT), tidySplit(d.subarray(i, i + SPLIT)))) return null;
  return { programs: d.slice(0, BANK), splits: d.slice(BANK) };
}

// ------------------------------------------------------------------ translator
const FAMILY = 'akai-ax60';
const VCO_WAVES = ['saw', 'triangle', 'square', 'saw'], LFO_WAVES = ['saw', 'saw', 'triangle', 'square', 'sample-hold'];
function toCommon(d) {
  const { get } = paramIO(PARAMS), u = (k) => get(d, k) / 255;
  const env = (n) => adsr(u(`a${n}`), u(`d${n}`), u(`s${n}`), u(`r${n}`));
  const dest = get(d, 'lfoDest'), dp = u('lfoDepth'), sign = get(d, 'polarity') ? -1 : 1, wave = get(d, 'wave'), noise = get(d, 'noise');
  return {
    model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: 'poly' },
    osc: [{ wave: VCO_WAVES[wave], coarse: 12 * (get(d, 'octave') - 2), fine: 0, ...(wave === 2 ? { pulseWidth: u('pw') } : {}) }, ...(noise ? [{ wave: 'noise' }] : [])],
    mix: { balance: noise || get(d, 'sampler') ? 1 - 2 * u('balance') : -1 },
    pitch: { envDepth: sign * u('pitchEnv'), env: { attack: u('a2'), decay: u('d2') }, lfo1: dest === 1 ? dp : 0 },
    filter: { type: 'lpf', slope: 24, cutoff: u('cutoff'), resonance: u('reso'), keyTrack: u('keyFollow'), envDepth: sign * u('vcfEnv'), lfo1: dest === 2 ? dp : 0, env: env(2) },
    amp: { level: u('level'), lfo1: dest === 3 ? dp : 0, env: get(d, 'gate') ? adsr(0, 0, 1, 0) : env(1) },
    lfo: [{ wave: LFO_WAVES[get(d, 'lfoWave')], rate: u('lfoRate'), fade: u('lfoDelay') }],
    ...(get(d, 'chorus') ? { effects: { modulation: { type: 'chorus', level: 0.5 } } } : {}),
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, SIZE)); r.mapped.push('the whole program (same model)'); return { data: d, report: r }; }
  const { set } = paramIO(PARAMS, r);
  const u = (k, v, what) => { if (Number.isFinite(v)) set(d, k, clamp(Math.round(255 * v), 0, 255), what); };
  const env = (n, e, what) => { if (!e) return; u(`a${n}`, e.attack, what); u(`d${n}`, e.decay); u(`s${n}`, e.sustain); u(`r${n}`, e.release); };
  const oscs = (c.osc || []).filter(Boolean), main = oscs.find((o) => o.wave && o.wave !== 'noise') || {}, noise = oscs.some((o) => o.wave === 'noise');
  const w = String(main.wave || 'saw'), wave = /tri|sine/.test(w) ? 1 : /square|pulse/.test(w) ? 2 : 0;
  set(d, 'wave', wave, 'oscillator waveform');
  if (!/^(saw|triangle|square|pulse)$/.test(w)) r.approximated.push(`waveform ${w} as ${['a sawtooth', 'a triangle', 'a pulse'][wave]}`);
  if (wave === 2) { u('pw', main.pulseWidth ?? 0.5, 'pulse width'); u('pwm', 0); }
  set(d, 'octave', clamp(2 + Math.round((Number(main.coarse) || 0) / 12) + (c.voice?.octave || 0), 0, 4), 'octave');
  set(d, 'noise', noise ? 1 : 0); set(d, 'sampler', 0);
  u('balance', noise ? 0.5 - 0.5 * (c.mix?.balance ?? 0) : 1, noise ? 'noise level' : undefined);
  if (oscs.filter((o) => o.wave !== 'noise').length > 1) r.dropped.push('the second oscillator (the unit has one)');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation');
  const f = c.filter;
  if (f) {
    u('cutoff', f.cutoff, 'filter cutoff'); u('reso', f.resonance, 'resonance'); u('keyFollow', f.keyTrack, 'filter key follow');
    if (Number.isFinite(f.envDepth)) { u('vcfEnv', Math.abs(f.envDepth), 'filter envelope depth'); set(d, 'polarity', f.envDepth < 0 ? 1 : 0); }
    if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
    env(2, f.env, 'filter envelope');
  }
  set(d, 'gate', 0); env(1, c.amp?.env, 'amplifier envelope'); u('level', c.amp?.level, 'level');
  if (Number.isFinite(c.pitch?.envDepth)) { u('pitchEnv', Math.abs(c.pitch.envDepth), 'pitch envelope depth'); if (c.pitch.envDepth) r.approximated.push('pitch envelope: the filter\'s envelope moves the pitch'); }
  const to = [0, c.pitch?.lfo1, f?.lfo1, c.amp?.lfo1].map((x) => Math.abs(Number(x) || 0)), most = to.indexOf(Math.max(...to.slice(1))), on = to[most] > 0 ? most : 0;
  set(d, 'lfoDest', on); u('lfoDepth', on ? to[on] : 0, on ? 'LFO depth' : undefined);
  if (to.filter(Boolean).length > 1) r.dropped.push('the LFO\'s other destinations (one at a time)');
  const lfo = c.lfo?.[0];
  if (lfo) { const at = { triangle: 2, sine: 2, saw: 1, square: 3, 'sample-hold': 4 }[lfo.wave]; if (at != null) set(d, 'lfoWave', at, 'LFO waveform'); u('lfoRate', lfo.rate, 'LFO speed'); u('lfoDelay', lfo.fade, 'LFO delay'); }
  const m = c.effects?.modulation;
  if (m) { const chorus = /chorus|ensemble/i.test(m.type || ''); set(d, 'chorus', chorus && m.level > 0 ? 1 : 0, chorus ? 'chorus' : undefined); if (!chorus) r.dropped.push(`${m.type || 'modulation effect'}`); }
  if (c.effects?.delay?.level) r.dropped.push('delay');
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono or unison (the unit keeps UNISON with its splits)');
  if (c.voice?.portamento?.on) r.dropped.push('portamento');
  if (c.name) r.dropped.push('the name (programs have numbers only)');
  if (c.velocity && c.velocity.on !== false && Object.values(c.velocity.depths || {}).some(Boolean)) r.dropped.push('velocity');
  return { data: d, report: tidy(r) };
}

/** A split preset as a performance: the Upper side, and the Lower one while a split is on. MIDI note = stored key + 24. */
function splitToCommon(d) {
  const on = d[3] & 1, first = Math.min(127, d[5] + 24);
  const side = (n, name, channel, unison, low, high) => ({ on: true, name, channel, program: { number: n }, voice: { mode: unison ? 'unison' : 'poly' }, low, high });
  const upper = side(d[0] & 63, 'Upper', d[4] & 15, d[2] & 0x10, on ? first : 0, 127);
  return { model: COMMON_MODEL, kind: 'performance', name: '', keyMode: on ? 'split' : 'single', parts: on ? [upper, side(d[1] & 63, 'Lower', (d[4] + 1) & 15, d[2] & 0x20, 0, first - 1)] : [upper], extra: { family: FAMILY, model: FAMILY, split: toBase64(d), match: hashBytes(d) } };
}
function splitFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.split) { d.set(tidySplit(fromBase64(c.extra.split))); r.mapped.push('the whole split (same model)'); return { data: d, report: r }; }
  const parts = (c.parts || []).filter((p) => p && p.on !== false && !p.rhythm);
  const byKey = parts.slice(0, 2).sort((a, b) => (b.low ?? 0) - (a.low ?? 0));
  const isSplit = byKey.length > 1 && (byKey[0].low ?? 0) > (byKey[1].low ?? 0);
  const [upper, lower] = isSplit ? byKey : parts;
  d[3] = isSplit ? 5 : 0; d[2] = 0x0c;
  if (isSplit) { d[5] = clamp(byKey[0].low - 24, LOWEST, HIGHEST + 1); r.mapped.push('split point'); }
  if (Number.isInteger(upper?.channel)) { d[4] = upper.channel & 15; r.mapped.push('channel'); if (isSplit && lower.channel !== ((d[4] + 1) & 15)) r.approximated.push('the Lower channel: always the one after the Upper channel'); }
  [upper, isSplit ? lower : null].forEach((p, i) => { if (p?.voice?.mode && p.voice.mode !== 'poly') d[2] |= 0x10 << i; });
  if (parts.length > (isSplit ? 2 : 1)) r.dropped.push('further parts (two sides, side by side only)');
  if (parts.length) r.approximated.push('Programs left to choose (another model\'s numbers do not apply here)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the editor's copy of the memory
/** The unit cannot send its programs: this copy stands in for them. known: read from the unit's own recording, or sent from
 *  here. waiting: what was changed in the copy and has not reached the unit ('p5', 's2'). live: changes go to the unit. */
const unit = { mem: null, known: false, waiting: new Set(), live: false, g: null };
const programAt = (i) => unit.mem.slice(i * SIZE, (i + 1) * SIZE);
const splitAt = (i) => unit.mem.slice(BANK + i * SPLIT, BANK + (i + 1) * SPLIT);
const same = (key) => unit.known && !unit.waiting.has(key);
function keep() {
  unit.g?.host?.device?.update?.({ ax60Memory: unit.mem ? toBase64(unit.mem) : null, ax60Known: unit.known, ax60Waiting: [...unit.waiting] });
  unit.g?.emit?.('names', 'program'); unit.g?.emit?.('names', 'split');
}
function blank() {
  const m = new Uint8Array(USED);
  for (let i = 0; i < COUNT; i++) m.set(initProgram(), i * SIZE);
  for (let i = 0; i < SPLITS; i++) m.set(initSplit(), BANK + i * SPLIT);
  return m;
}
function setCopy(bytes, known) {
  const m = blank();
  for (let i = 0; i < COUNT; i++) m.set(tidyProgram(bytes.subarray(i * SIZE, (i + 1) * SIZE)), i * SIZE);
  for (let i = 0; i < SPLITS && bytes.length >= USED; i++) m.set(tidySplit(bytes.subarray(BANK + i * SPLIT)), BANK + i * SPLIT);
  Object.assign(unit, { mem: m, known, waiting: new Set() });
  keep();
}
/** Bytes 0 to n of the memory can be sent: every one of them fits MIDI. */
const reaches = (n) => n === 0 || (!!unit.mem && unit.known && fits(unit.mem.subarray(0, n)));
/** Puts the bytes at `at` into the copy, and what goes to the unit for it: everything up to there, or nothing. */
function put(key, at, bytes) {
  const go = fits(bytes) && reaches(at);
  if (unit.mem) { unit.mem.set(bytes, at); unit.waiting.add(key); }
  if (go) for (const k of [...unit.waiting]) { const i = Number(k.slice(1)); if ((k[0] === 'p' ? i * SIZE : BANK + i * SPLIT) <= at) unit.waiting.delete(k); }
  keep();
  if (!go) return [];
  const out = new Uint8Array(at + bytes.length);
  if (at) out.set(unit.mem.subarray(0, at));
  out.set(bytes, at);
  return [memoryMsg(out)];
}
const putBack = () => same('p0') && fits(programAt(0));
/** Program 11 with the sound (as near as MIDI comes), chosen, and what was there back behind it when that is possible. */
function play(d, ctx) {
  const back = putBack();
  if (!back && unit.known && !unit.waiting.has('p0')) { unit.waiting.add('p0'); keep(); } // the unit's program 11 is no longer the copy's
  return [memoryMsg(forMidi(d)), pc(ctx, 0), ...(back ? [memoryMsg(programAt(0))] : [])];
}
const noCopy = 'The AX60 cannot send its programs. Open a recording of its TAPE OUT, or a file, on the Memory page.';
const tapeOnly = (what) => `Put it into the editor's copy as ${what}? Nothing is sent: ${unit.known ? 'MIDI cannot carry it, or something before it in the memory' : 'the copy comes from a file, and the AX60 has its own programs'}. Then save a tape recording on the Memory page and load it into the unit.`;

const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, init: initProgram, params: PARAMS, cols: 3, name: () => '',
  layout: LAYOUT.map((group) => ({ group })),
  groupInfo: { [G.vca]: { note: 'With VCA Gate only Depth Level counts.' }, [G.env]: { note: 'Moves the filter, and the pitch by the VCO\'s EG Depth.' } },
  target: { label: 'Changes go to', title: 'The unit has no way in but its memory: program 11 is written and selected', options: () => [['off', 'Nowhere'], ['on', putBack() ? 'Program 11, then put back' : 'Program 11 (overwritten)']], value: () => (unit.live ? 'on' : 'off'), set: (v) => { unit.live = v === 'on'; unit.g?.emit?.('badge', 'program'); } },
  badge: () => (unit.live ? { text: 'Live', kind: 'live', title: 'Each change is written to program 11 and selected; notes held end' } : { text: 'Not sent', kind: '', title: 'Select "Changes go to" to hear changes on the unit' }),
  warning: (ctx) => {
    const d = ctx?.data?.program, over = d ? changed(d) : [];
    const half = over.length ? `MIDI cannot carry ${over.length > 3 ? `${over.length} settings` : over.map((p) => `${p.group} ${p.label}`).join(', ')} as set here, so the unit plays the nearest sound (sliders up to 127). A tape recording carries it exactly.` : '';
    return [unit.live ? '' : 'Changes are not sent yet: set "Changes go to" to hear them.', half].filter(Boolean).join(' ') || null;
  },
  note: 'Each change ends the notes held. The unit cannot send its programs: the Memory page reads a recording of its TAPE OUT. The WRITE button on the unit keeps the sound you hear under any number; record the tape again afterwards.',
  // Depth Level of the VCA has a controller, which leaves the notes and the memory alone
  sendParam: (p, v, d, ctx) => (!unit.live ? null : p.key === 'level' && v < 128 ? [0xb0 | chOf(ctx), 7, v] : p.key === 'egPanel' ? null : play(d, ctx)),
  sendAll: { label: 'Send', title: 'Write program 11 and select it', build: play, question: () => (putBack() ? null : 'This overwrites program 11 of the AX60. Go on?') },
  fromSyx: (msgs) => { for (const m of msgs) { const p = memoryOf(m); if (p) return p.programs.slice(0, SIZE); } return null; },
  generator: { send: 'all', parts: [{ key: 'osc', label: 'VCO', groups: [G.vco] }, { key: 'vcf', label: 'Filter', groups: [G.vcf] }, { key: 'env', label: 'Envelopes', groups: [G.vca, G.env] }, { key: 'lfo', label: 'LFO', groups: [G.lfo] }, { key: 'play', label: 'Chorus', groups: [G.play] }], exclude: ['sampler'] },
  slots: {
    label: 'Programs',
    banks: () => (unit.mem ? [[0, 'Programs']] : [[0, 'Program 11'], [1, 'Programs 12-88']]),
    count: (b) => (unit.mem ? COUNT : b ? COUNT - 1 : 1),
    slotLabel: (b, i) => label(b + i),
    names: (b) => Array.from({ length: unit.mem ? COUNT : b ? COUNT - 1 : 1 }, () => ''),
    fetch: async (api, b, i) => { if (!unit.mem) throw new Error(noCopy); return programAt(b + i); },
    recall: (b, i, ctx) => pc(ctx, b + i),
    writable: (b) => b === 0,
    store: (b, i, ctx, d) => { const m = put(`p${b + i}`, (b + i) * SIZE, tidyProgram(d)); return m.length ? [...m, pc(ctx, b + i)] : []; },
    storeQuestion: (b, i, ctx, d) => {
      const n = b + i, t = tidyProgram(d);
      if (!fits(t) || !reaches(n * SIZE)) return unit.mem ? tapeOnly(`program ${label(n)}`) : 'MIDI cannot carry this sound, and there is no copy of the programs to keep it in: open a recording on the Memory page first. Go on without storing it?';
      return n ? `Store the sound into program ${label(n)}? The programs before it are sent again from the editor's copy: what was changed on the AX60 itself since then is lost.` : 'Store the sound into program 11? This replaces what is there.';
    },
    note: () => (unit.mem ? 'Edit and Store work on the editor\'s copy of the memory. A program reaches the unit over MIDI when it and all before it have no value over 127; the rest go by tape recording (Memory page).' : 'Play works. Edit, and Store past 11, need a copy of the programs (Memory page).'),
  },
  toCommon, fromCommon,
};

const split = {
  key: 'split', page: 'Splits', icon: '◫', label: 'Split preset', size: SPLIT, init: initSplit, params: SPLIT_PARAMS, cols: 3, name: (d) => `${d[3] & 1 ? `${label(d[1] & 63)} | ` : ''}${label(d[0] & 63)}`,
  sections: [{ key: 'common', label: 'Keyboard' }, { key: 'upper', label: 'Upper' }, { key: 'lower', label: 'Lower' }],
  multi: { page: 'MIDI channels', label: 'Sides', count: 2, section: (i) => ['upper', 'lower'][i], partLabel: (i) => ['Upper', 'Lower'][i], columns: [{ label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Unison', params: ['Unison'] }, { label: 'Wheel', params: ['Wheel'] }], on: (i, d) => i === 0 || !!(d[3] & 1), note: 'The Lower channel is always the one after the Upper one. Store the split to use it.' },
  note: 'A split preset has no message that plays it: store it here, then press SET and its number (1-8) on the unit, and SET again.',
  slots: {
    label: 'Split presets', banks: [[0, 'Split presets']], count: SPLITS, slotLabel: (b, i) => String(i + 1),
    names: () => Array.from({ length: SPLITS }, (_, i) => (unit.mem ? split.name(splitAt(i)) : null)),
    fetch: async (api, b, i) => { if (!unit.mem) throw new Error(noCopy); return splitAt(i); },
    writable: () => !!unit.mem,
    store: (b, i, ctx, d) => put(`s${i}`, BANK + i * SPLIT, tidySplit(d)),
    storeQuestion: (b, i) => (reaches(BANK) ? `Store split preset ${i + 1}? All programs and the splits before it are sent again from the editor's copy.` : tapeOnly(`split preset ${i + 1}`)),
    note: () => (unit.mem ? 'From the editor\'s copy. The splits stand behind the 64 programs: they reach the unit over MIDI only when no program has a value over 127.' : 'Needs a copy of the memory first (Memory page).'),
  },
  toCommon: splitToCommon, fromCommon: splitFromCommon,
};

// ------------------------------------------------------------------ the whole memory: files and tape
const wavOf = (bytes) => writeWav([floatToInt16(encodeTape(bytes))], 44100);
const score = (l) => l.reduce((s, r) => s + r.data.length - 20 * r.bad, 0);
/** The best recording in a .wav: {data, bad} or null. A stereo file may hold the signal on one side only. */
function recordingIn(buf) {
  const w = parseWav(buf);
  const all = w.channels.map((c) => decodeTape(c, w.sampleRate, [TAPE_ALL, TAPE_HALF])).sort((a, b) => score(b) - score(a))[0] || [];
  return all.find((x) => x.data.length === TAPE_ALL) || all[0] || null;
}
async function openFile() {
  const [f] = await pickFiles('.wav,.syx');
  if (!f) return false;
  const buf = await f.arrayBuffer();
  if (/\.wav$/i.test(f.name)) {
    const r = recordingIn(buf);
    if (!r) throw new Error('No complete AX60 recording found in this file. Record all of it, uncompressed, without clipping.');
    if (r.bad && !(await confirmDialog('Recording damaged', `${r.bad} of ${r.data.length} bytes could not be read. Use the rest?`, 'Use it', true))) return false;
    if (r.data.length === TAPE_ALL) { setCopy(r.data, !r.bad); return `64 programs and 8 splits read from the recording${r.bad ? ', some damaged' : ''}`; }
    const pick = await formDialog('Half of the programs', [{ key: 'b', label: 'Saved as', type: 'select', value: '0', options: [{ value: '0', label: 'I (11-48)' }, { value: '1', label: 'II (51-88)' }] }], 'Open', 'The recording does not say which half it is.');
    if (!pick) return false;
    takeHalf(r.data, Number(pick.b), !r.bad);
    return `Programs ${pick.b === '1' ? '51-88' : '11-48'} read from the recording`;
  }
  const found = splitSysex(buf).map(memoryOf).filter(Boolean).sort((a, b) => b.programs.length - a.programs.length)[0];
  if (!found) throw new Error('No AX60 programs in this file.');
  const whole = unit.mem?.slice() ?? blank();
  whole.set(found.programs); whole.set(found.splits, BANK);
  setCopy(whole, false);
  return `${found.programs.length / SIZE} programs opened. The AX60 still has its own.`;
}
/** Half a recording into the copy; it is all known only when the rest was. */
function takeHalf(data, half, sound = true) {
  const whole = unit.mem?.slice() ?? blank(), rest = [...unit.waiting].filter((k) => k[0] === 's' || (Number(k.slice(1)) >> 5) !== half), known = unit.known && sound;
  whole.set(data, half * TAPE_HALF);
  setCopy(whole, known);
  if (known) { unit.waiting = new Set(rest); keep(); }
}
const waitingText = () => { const p = [...unit.waiting].filter((k) => k[0] === 'p').map((k) => Number(k.slice(1))).sort((a, b) => a - b).map(label), s = [...unit.waiting].filter((k) => k[0] === 's').map((k) => Number(k.slice(1)) + 1).sort(); return [p.length ? `programs ${p.join(', ')}` : '', s.length ? `splits ${s.join(', ')}` : ''].filter(Boolean).join('; '); };

function memoryPage(root, g) {
  const run = (what, f) => async () => { try { const said = await f(); if (said) toast(said, 'good'); } catch (err) { g.error(err, what); } render(); };
  async function sendAll() {
    if (!(await confirmDialog('Send all', 'This replaces all 64 programs and 8 splits of the AX60. They cannot be read back first: record its TAPE OUT if you want to keep them.', 'Send', true))) return null;
    await g.client.send(Uint8Array.from(memoryMsg(unit.mem)));
    g.client.sendNow?.(Uint8Array.from(pc(g.ctx, 0)));
    unit.known = true; unit.waiting.clear(); keep();
    return 'All programs and splits sent';
  }
  async function saveWav() {
    const pick = await formDialog('Save a tape recording', [{ key: 'b', label: 'Contents', type: 'select', value: 'all', options: [{ value: 'all', label: 'ALL: 64 programs and 8 splits' }, { value: '0', label: 'I: programs 11-48' }, { value: '1', label: 'II: programs 51-88' }] }], 'Save');
    if (!pick) return null;
    downloadBlob(wavOf(tapeOf(pick.b)), `AX60-${pick.b === 'all' ? 'ALL' : pick.b === '0' ? 'I' : 'II'}.wav`, 'audio/wav');
    return null;
  }
  async function loaded() {
    if (!(await confirmDialog('Loaded on the unit', 'Did the AX60 load the ALL recording saved from this copy?', 'Yes'))) return null;
    unit.known = true; unit.waiting.clear(); keep();
    return null;
  }
  function render() {
    clear(root);
    const has = !!unit.mem, ok = has && fits(unit.mem);
    root.append(h('div.card', h('h3', 'Memory'),
      h('p', !has ? 'No copy of the programs yet.' : !unit.known ? 'The editor\'s copy comes from a file: the AX60 still has its own programs.' : unit.waiting.size ? `Not on the unit as they are in this copy: ${waitingText()}.` : 'The editor\'s copy is what the AX60 held when it was read or sent.'),
      h('div.row', h('button.btn', { onclick: run('Opening the file', openFile), title: 'A recording (.wav) of the unit\'s TAPE OUT, or a .syx file' }, 'Open file…'),
        h('button.btn', { disabled: !has, onclick: run('Saving', saveWav), title: 'A .wav to play into the unit\'s TAPE IN' }, 'Save tape recording…'),
        has && (!unit.known || unit.waiting.size) ? h('button.btn', { onclick: run('Memory', loaded), title: 'Tell the editor that the unit holds this copy now' }, 'Loaded on the unit…') : null,
        h('button.btn', { disabled: !ok || !g.connected, onclick: run('Sending', sendAll), title: ok || !has ? 'Replace the unit\'s programs and splits over MIDI' : 'Some programs have values over 127, which MIDI cannot carry: use a tape recording' }, 'Send all…'),
        h('button.btn', { disabled: !ok, onclick: () => downloadBlob(Uint8Array.from(memoryMsg(unit.mem)), 'AX60-memory.syx'), title: ok || !has ? 'The same as one MIDI message' : 'Some programs have values over 127, which MIDI cannot carry' }, 'Save .syx'),
        h('button.btn', { disabled: !g.connected, onclick: run('Tuning', async () => { await g.client.send(Uint8Array.of(0xf6)); return 'Auto Tune started'; }), title: 'As the unit\'s AUTO TUNE button. Its sound stops meanwhile' }, 'Auto Tune')),
      shortNote('To read the AX60: record its TAPE OUT on the computer as an uncompressed .wav, press TAPE, then number buttons 6 (SAVE) and 3 (ALL), and open the file here. To load a recording: MEMORY PROTECT off, press TAPE, then 8 (LOAD) and 3 (ALL), and play the file into TAPE IN. Keep SysEx for other Akai units off this cable: the AX60 would write it into its programs.')));
    if (has) {
      const grid = h('div.grid', { style: { display: 'grid', gridTemplateColumns: 'repeat(8, minmax(3rem, 1fr))', gap: '4px' } });
      for (let i = 0; i < COUNT; i++) { const midi = fits(programAt(i)); grid.append(h('button.btn.small', { title: midi ? 'Open on the Program page' : 'Open on the Program page. Has values over 127: by tape only', onclick: () => { g.setObjectData('program', programAt(i)); g.nav('program'); } }, `${label(i)}${midi ? '' : ' *'}`)); }
      root.append(h('div.card', h('h3', 'Programs'), grid, fits(unit.mem.subarray(0, BANK)) ? null : h('p.muted', '* has values over 127: by tape only')));
    }
  }
  render();
  return { destroy() {} };
}
const tapeOf = (what) => { if (what !== 'all') return unit.mem.slice(Number(what) * TAPE_HALF, (Number(what) + 1) * TAPE_HALF); const b = new Uint8Array(TAPE_ALL); b.set(unit.mem); return b; };

// ------------------------------------------------------------------ demo mode
function simulate() {
  const mem = blank(), { set } = paramIO(PARAMS);
  for (let i = 0; i < COUNT; i++) {
    const d = mem.subarray(i * SIZE, (i + 1) * SIZE);
    set(d, 'wave', i % 4); set(d, 'cutoff', 60 + ((i * 7) % (i < 8 ? 60 : 180))); set(d, 'reso', (i * 5) % 90); set(d, 'a1', i % 5 ? 0 : 70); set(d, 'chorus', i % 3); set(d, 'octave', 1 + (i % 3));
    if (i > 8 && i % 9 === 0) set(d, 'polarity', 1);
  }
  for (let i = 0; i < SPLITS; i++) mem.set([i, 8 + i, 0x0c, 3 + 2 * (i % 2), 0, 36], BANK + i * SPLIT);
  const st = { mem, channel: 0, number: 0, edit: mem.slice(0, SIZE) };
  Object.assign(unit, { g: null, live: true, mem: mem.slice(), known: true, waiting: new Set() });
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0 && b[1] === 0x47) { for (let i = 2; i < b.length - 1 && b[i] < 128 && i - 2 < USED; i++) st.mem[i - 2] = b[i]; return null; }
      if (b[0] === (0xc0 | st.channel)) { st.number = Math.min(63, b[1]); st.edit = tidyProgram(st.mem.subarray(st.number * SIZE, (st.number + 1) * SIZE)); }
      if (b[0] === (0xb0 | st.channel) && b[1] === 7) st.edit[18] = b[2];
      return null;
    },
  };
}

export default {
  simulate,
  coverage: 'Edits a program and the split presets. Plays a program through program 11, within what MIDI carries (sliders 0-127 of 255). Reads and writes the unit\'s tape recordings, which carry everything. The unit has no message that sends a program back. Checked with its own OS in an emulator, not on hardware.',
  // no def.sysex: the messages have no device ID
  minGap: 5,
  gapAfter: (b) => (b[0] === 0xf0 || (b[0] & 0xf0) === 0xc0 ? 10 : 0),
  deviceIds: compatibleIds('akai-ax60'),
  unitSetup: [
    { name: 'MEMORY PROTECT', value: 'Off', where: 'Switch on the rear panel', need: 'hearing what is sent and loading a tape.', required: true, more: 'The switch locks the memory itself, and everything sent goes through the memory.' },
    { name: 'SPLIT', value: 'Off (its lights are out)', where: 'SPLIT button', need: 'hearing the program on the whole keyboard.', more: 'With a split on, the program selected here plays on the Upper side only.' },
    { name: 'MIDI channel', value: 'The channel selected here', where: 'MIDI button, a blue button for 1-8 or a white one for 9-16, then MIDI again', need: 'hearing what is sent and selecting programs.', required: true },
  ],
  recognise: (raw) => !!memoryOf(raw),
  isOwn: (raw) => !!memoryOf(raw),
  describe: (raw) => { const p = memoryOf(raw); return p ? `AX60 program${p.programs.length > SIZE ? `s 11-${label(p.programs.length / SIZE - 1)}` : ' 11'}${p.splits.length ? ` and ${p.splits.length / SPLIT} splits` : ''}` : null; },
  libraryItems: (msgs) => msgs.flatMap((m, k) => {
    const p = memoryOf(m);
    if (!p) return [];
    return [
      ...Array.from({ length: p.programs.length / SIZE }, (_, i) => { const data = p.programs.slice(i * SIZE, (i + 1) * SIZE); return { key: `${k}:${i}`, label: `Program ${label(i)}`, name: '', object: 'program', data, msgs: [Uint8Array.from(memoryMsg(data))] }; }),
      ...Array.from({ length: p.splits.length / SPLIT }, (_, i) => { const data = p.splits.slice(i * SPLIT, (i + 1) * SPLIT); return { key: `${k}:s${i}`, label: `Split preset ${i + 1}`, name: split.name(data), object: 'split', data, msgs: [Uint8Array.from(m)] }; }),
    ];
  }),
  sendQuestion: (msgs) => { const all = msgs.map(memoryOf).filter(Boolean), n = Math.max(0, ...all.map((p) => p.programs.length / SIZE)); return n ? `This overwrites program${n > 1 ? `s 11-${label(n - 1)}` : ' 11'}${all.some((p) => p.splits.length) ? ' and the splits' : ''} of the AX60, which cannot be read back first.` : null; },
  restore: async (g) => {
    const s = g.host.device.value;
    Object.assign(unit, { g, live: false, mem: null, known: false, waiting: new Set() });
    if (s.ax60Memory) { const b = fromBase64(s.ax60Memory); if (b.length === USED) Object.assign(unit, { mem: b, known: !!s.ax60Known, waiting: new Set(s.ax60Waiting || []) }); }
  },
  objects: [program, split],
  pages: [{ key: 'memory', label: 'Memory', icon: '▦', view: memoryPage }],
  _unit: unit, _test: { play, put, setCopy, blank, wavOf, tapeOf, recordingIn, takeHalf, programAt, splitAt },
};
