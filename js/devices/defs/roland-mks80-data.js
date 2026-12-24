// Roland MKS-80 Super Jupiter: settings, SysEx messages, memory records and the translator. From the unit's own operating
// system (4.0 and 5.0), run in an emulator (tools/roland/mks80/board.mjs); docs/devices/roland-mks80.md.
//
// A tone here is the 48 values of its message, a patch 27: mode, split point and balance, then twelve for UPPER and twelve
// for LOWER (the unit sends and takes it as one message for each group, both with the first three).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy as tidyReport, adsr, hashBytes, clamp } from './translate-helpers.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const TONE = 48, PATCH = 27, PLACES = 64, PAGES = 16;
export const number = (i) => `${(i >> 3 & 7) + 1}${(i & 7) + 1}`;
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const list = (...words) => words.map((w, v) => [v, w]);

// ------------------------------------------------------------------ the settings of a tone, in the order of their numbers
export const G = { lfo: 'LFO-1', mod: 'VCO modulation', pwm: 'Pulse width', xmod: 'Cross modulation', vco1: 'VCO-1', vco2: 'VCO-2', mixer: 'Mixer and HPF', vcf: 'VCF', vca: 'VCA', dyn: 'Dynamics', eg1: 'ENV-1', eg2: 'ENV-2' };
const SIGN = list('INV', 'NRM'), SIGN_OFF = list('INV', 'OFF', 'NRM'), OFF_ON = list('OFF', 'ON');
const FEET = ["32'", "16'", "8'", "4'", "2'"];
const RANGE = upTo(49).map((i) => [36 + i, `${FEET[Math.floor(i / 12)]} ${NOTE[i % 12]}`]);
export const LOW = 0, HIGH = 100;
/** [key, label (as the unit writes it), group, options | null (0-100), help] */
const ROWS = [
  ['lfoRate', 'LFO RATE', G.lfo], ['lfoDelay', 'LFO DLY', G.lfo], ['lfoWave', 'LFO WF', G.lfo, list('Random (RND)', 'Square', 'Sawtooth', 'Triangle')],
  ['vcoLfo', 'VCO LFO', G.mod], ['vcoEnv', 'VCO ENV', G.mod, null, 'ENV-1 to the pitch.'],
  ['pw', 'PW', G.pwm], ['pwm', 'PWM', G.pwm], ['pwmSource', 'PWM SEL', G.pwm, list('KBD', 'LFO', 'ENV')], ['pwmPolarity', 'PWM POL', G.pwm, SIGN],
  ['vcoKybd', 'VCO KYBD', G.mod], ['vcoKybdTo', 'VCO SEL', G.mod, list('2', 'OFF', '1'), 'Which VCO the key follow (VCO KYBD) acts on.'],
  ['xmod', 'XMOD MAN', G.xmod], ['xmodEnv', 'XMOD ENV', G.xmod], ['xmodPolarity', 'XMOD POL', G.xmod, SIGN],
  ['vco1Mod', 'VCO1 MOD', G.mod, SIGN_OFF, 'How the modulation reaches VCO-1.'], ['range1', 'VCO1 RNG', G.vco1, RANGE], ['wave1', 'VCO1 WF', G.vco1, list('Square', 'Pulse', 'Sawtooth', 'Triangle')],
  ['sync', 'VCO SYNC', G.vco2, list('1 \u2190 2', 'OFF', '1 \u2192 2'), '1 \u2192 2: each cycle of VCO-1 starts VCO-2 again.'],
  ['vco2Mod', 'VCO2 MOD', G.mod, SIGN_OFF, 'How the modulation reaches VCO-2.'], ['range2', 'VCO2 RNG', G.vco2, [[LOW, 'LOW'], ...RANGE, [HIGH, 'HI']]],
  ['tune', 'VCO2 TUN', G.vco2, null, 'Fine tune, 50 in the middle: 50 cents either way.'], ['wave2', 'VCO2 WF', G.vco2, list('Noise (NIS)', 'Pulse', 'Sawtooth', 'Triangle')],
  ['mixer', 'MIXER', G.mixer, null, '0: VCO-1 only. 100: VCO-2 only.'], ['hpf', 'HPF FREQ', G.mixer],
  ['cutoff', 'VCF FREQ', G.vcf], ['reso', 'VCF RESO', G.vcf], ['vcfEnvFrom', 'VCF ENV SEL', G.vcf, list('EG2', 'EG1')], ['vcfPolarity', 'VCF ENV POL', G.vcf, SIGN],
  ['vcfEnv', 'VCF ENV', G.vcf], ['vcfLfo', 'VCF LFO', G.vcf], ['vcfKybd', 'VCF KYBD', G.vcf], ['level', 'VCA LEVL', G.vca], ['vcaLfo', 'VCA LFO', G.vca],
  ['dynTime', 'DYN TIME', G.dyn, null, 'How much a harder key shortens the attack.'], ['dynLevel', 'DYN LEVL', G.dyn, null, 'How much a harder key raises the level.'],
  ['egReset', 'EG RESET', G.dyn, OFF_ON, 'ON: each new key starts the envelopes from their beginning.'],
  ['eg1Dyn', 'EG1 DYN', G.eg1, OFF_ON], ['a1', 'EG1 A', G.eg1], ['d1', 'EG1 D', G.eg1], ['s1', 'EG1 S', G.eg1], ['r1', 'EG1 R', G.eg1], ['k1', 'EG1 KYBD', G.eg1],
  ['eg2Dyn', 'EG2 DYN', G.eg2, OFF_ON], ['a2', 'EG2 A', G.eg2], ['d2', 'EG2 D', G.eg2], ['s2', 'EG2 S', G.eg2], ['r2', 'EG2 R', G.eg2], ['k2', 'EG2 KYBD', G.eg2],
];
const param = ([key, label, group, options, help], n, offset = n) => ({ number: n, key, label, group, offset, size: 1, ...(options ? { options, control: 'list' } : { control: 'fader', min: 0, max: 100 }), ...(help ? { help } : {}) });
export const PARAMS = ROWS.map((r, n) => param(r, n));
const at = Object.fromEntries(PARAMS.map((p) => [p.key, p.offset]));

/** One value as the unit takes it: a choice past the last is the last, a number past 100 is 100. */
const fit = (p, v) => (!p.options ? Math.min(100, v) : p.key === 'range2' ? (v < 36 ? LOW : v > 84 ? HIGH : v) : clamp(v, p.options[0][0], p.options.at(-1)[0]));
const tidyBy = (params) => (d) => Uint8Array.from(params, (p) => fit(p, (d?.[p.offset] ?? 0) & 127));
export const tidyTone = tidyBy(PARAMS);
export const makeTone = (o = {}) => {
  const base = { lfoRate: 60, lfoWave: 3, pwmPolarity: 1, vcoKybd: 100, vcoKybdTo: 1, xmodPolarity: 1, vco1Mod: 2, range1: 60, wave1: 2, sync: 1, vco2Mod: 2, range2: 60, tune: 55, wave2: 2, mixer: 50, cutoff: 75, vcfEnvFrom: 1, vcfPolarity: 1, vcfKybd: 50, level: 80, d1: 50, s1: 60, r1: 20, s2: 100, r2: 20, ...o };
  return Uint8Array.from(PARAMS, (p) => base[p.key] ?? 0);
};
export const initTone = () => makeTone();

// ------------------------------------------------------------------ the settings of a patch
export const PG = { keys: 'Keyboard', upper: 'Upper', lower: 'Lower' };
const COMMON = [
  ['mode', 'MODE', PG.keys, list('DUAL', 'SPL1 (split)', 'SPL2 (two channels)', 'WHOL (whole)'), 'DUAL: Upper and Lower together. SPL1: Lower left and Upper right of the split point. SPL2: Upper on the MIDI channel, Lower on the next one. WHOL: Upper with all 8 voices.'],
  ['split', 'SPLIT-P', PG.keys, upTo(88).map((i) => [21 + i, `${NOTE[(21 + i) % 12]}${Math.floor((21 + i) / 12) - 1}`]), 'The lowest key of Upper in SPL1.'],
  ['balance', 'BALANCE', PG.keys, null, '0: Lower only. 100: Upper only.'],
];
const WIDTH = list('OFF', 'NORM', 'WIDE');
const GROUP = [
  ['tone', 'TONE', upTo(64).map((i) => [i, number(i)])], ['octave', 'OCTAVE', list('-2', '-1', 'NORM', '+1', '+2')], ['assign', 'ASSIGN', list('SOLO', 'UNI1', 'UNI2', 'PLY1', 'PLY2'), 'SOLO: one voice. UNI: several voices to a key. PLY1: for long releases. PLY2: for glide.'],
  ['detune', 'DETUNE'], ['hold', 'HOLD', list('OFF', 'ON', 'MIDI'), 'MIDI: the hold pedal decides.'], ['glide', 'GLIDE'], ['bender', 'BENDER'],
  ['bend1', 'VCO-1', WIDTH, 'What the bender does to VCO-1.'], ['bend2', 'VCO-2', WIDTH, 'What the bender does to VCO-2.'],
  ['touch', 'TOUCH', null, 'Aftertouch.'], ['touchTo', 'SELECT', list('VCF', 'VCO'), 'What aftertouch moves: the filter, or the pitch by LFO-2.'], ['rate', 'RATE', null, 'LFO-2, for aftertouch on the VCO.'],
];
const patchList = [...COMMON.map((r, n) => param(r, n)), ...[['u', PG.upper, 3], ['l', PG.lower, 15]].flatMap(([k, group, from]) => GROUP.map(([key, label, options, help], i) => ({ ...param([`${k}_${key}`, label, group, options, help], 3 + i, from + i), lower: k === 'l' })))];
export const PATCH_PARAMS = patchList;
/** group 1 = UPPER, 2 = LOWER */
export const groupOf = (p) => (p.lower ? 2 : 1);
export const tidyPatch = (d) => tidyBy(patchList)(d);
export const initPatch = () => Uint8Array.from([3, 60, 50, ...[0, 0].flatMap((t) => [t, 2, 3, 0, 2, 0, 50, 1, 1, 0, 0, 50])]);
const half = (d, g) => (g === 2 ? [...d.slice(0, 3), ...d.slice(15, 27)] : [...d.slice(0, 15)]);
/** The patch with one group's 15 values put in. */
export const withHalf = (d, g, v) => { const out = Uint8Array.from(d); out.set(v.slice(0, 3)); out.set(v.slice(3, 15), g === 2 ? 15 : 3); return tidyPatch(out); };
export const patchWord = (d) => (d[0] === 3 ? `WHOL ${number(d[3])}` : `${['DUAL', 'SPL1', 'SPL2'][d[0]]} ${number(d[3])} / ${number(d[15])}`);

// ------------------------------------------------------------------ the memory: a place on the wire is 62 bytes, tone 39 and patch 23
const PLAIN = [0, 1, 3, 4, 5, 6, 9, 11, 12, 15, 19, 20, 22, 23, 24, 25, 28, 29, 30, 31, 32, 33, 34, 37, 38, 39, 40, 41, 43, 44, 45, 46, 47];
/** Three bytes of small settings: [number, lowest bit]. */
const SMALL = [[[2, 0], [7, 2], [8, 4], [13, 5], [10, 6]], [[14, 0], [18, 2], [26, 4], [27, 5], [36, 6], [42, 7]], [[16, 0], [21, 2], [17, 4], [35, 6]]];
const widthOf = (n) => (PARAMS[n].options.length > 2 ? 3 : 1);
const nibbles = (b) => [b & 15, b >> 4 & 15];
export const TONE_WIRE = 39, PATCH_WIRE = 23, PLACE_WIRE = TONE_WIRE + PATCH_WIRE;
export function packTone(d) {
  const range = (n) => (n === 15 ? d[15] - 36 : n === 19 ? (d[19] < 36 ? 0 : d[19] > 84 ? 50 : d[19] - 35) : d[n]);
  return [...PLAIN.map(range), ...SMALL.flatMap((l) => nibbles(l.reduce((s, [n, b]) => s | d[n] << b, 0)))];
}
export function unpackTone(w) {
  const d = new Uint8Array(TONE);
  PLAIN.forEach((n, i) => { const v = w[i]; d[n] = n === 15 ? v + 36 : n === 19 ? (v === 0 ? LOW : v > 49 ? HIGH : v + 35) : v; });
  SMALL.forEach((l, k) => { const b = w[33 + 2 * k] | w[34 + 2 * k] << 4; for (const [n, s] of l) d[n] = b >> s & widthOf(n); });
  return tidyTone(d);
}
export function packPatch(d) {
  const one = (o) => [d[o], ...nibbles(d[o + 2] | d[o + 4] << 4), ...nibbles(d[o + 7] | d[o + 8] << 2 | d[o + 10] << 4 | d[o + 1] << 5), d[o + 3], d[o + 5], d[o + 6], d[o + 9], d[o + 11]];
  return [d[0], d[1], d[2], ...one(3), ...one(15)];
}
export function unpackPatch(w) {
  const d = new Uint8Array(PATCH);
  d[0] = w[0] & 3; d[1] = w[1]; d[2] = w[2];
  for (const [o, i] of [[3, 3], [15, 13]]) {
    const a = w[i + 1] | w[i + 2] << 4, b = w[i + 3] | w[i + 4] << 4;
    d.set([w[i], b >> 5 & 7, a & 7, w[i + 5], a >> 4 & 3, w[i + 6], w[i + 7], b & 3, b >> 2 & 3, w[i + 8], b >> 4 & 1, w[i + 9]], o);
  }
  return tidyPatch(d);
}

// ------------------------------------------------------------------ messages
export const OP = { pgr: 0x34, apr: 0x35, ipr: 0x36, wsf: 0x40, rqf: 0x41, dat: 0x42, ack: 0x43, eof: 0x45, err: 0x4e, rjc: 0x4f };
export const LEVEL = { tone: 0x20, patch: 0x30 };
const msg = (op, ch, ...d) => [0xf0, 0x41, op, ch & 15, 0x20, ...d, 0xf7];
const FILE = [...'MKS-80'].map((c) => c.charCodeAt(0));
export const iprMsg = (ch, kind, group, n, v) => msg(OP.ipr, ch, LEVEL[kind], group, n, v & 127);
export const toneMsg = (ch, group, d) => msg(OP.apr, ch, LEVEL.tone, group, ...tidyTone(d));
export const patchMsgs = (ch, d) => [1, 2].map((g) => msg(OP.apr, ch, LEVEL.patch, g, ...half(tidyPatch(d), g)));
export const wsfMsg = (ch) => msg(OP.wsf, ch, ...FILE, 0);
export const rqfMsg = (ch) => msg(OP.rqf, ch, ...FILE, 0);
export const ackMsg = (ch) => msg(OP.ack, ch);
export const eofMsg = (ch) => msg(OP.eof, ch);
export const datMsg = (ch, body) => msg(OP.dat, ch, ...body, -body.reduce((s, b) => s + b, 0) & 127);
export const isOwn = (m) => m?.[0] === 0xf0 && m[1] === 0x41 && m[4] === 0x20 && m[m.length - 1] === 0xf7 && Object.values(OP).includes(m[2]);
export const opOf = (m) => (isOwn(m) ? m[2] : null);
/** A page of the memory: {body: its 248 bytes}, or null (damaged). */
export function parseDat(m) {
  if (opOf(m) !== OP.dat || m.length !== 255) return null;
  const all = Array.from(m.slice(5, -1));
  return all.some((b) => b > 127) || all.reduce((s, b) => s + b, 0) & 127 ? null : { body: all.slice(0, -1) };
}
/** {op: 'choice', kind, group, n} | {op: 'ipr', kind, group, changes} | {op: 'apr', kind, group, data}, else null. */
export function parse(m) {
  const op = opOf(m), body = op ? Array.from(m.slice(5, -1)) : [], [level, group] = body, v = body.slice(2);
  if (!op || op > OP.ipr || body.some((b) => b > 127)) return null;
  const kind = level === LEVEL.tone ? 'tone' : level === LEVEL.patch ? 'patch' : null;
  if (!kind || group > 2) return null;
  if (op === OP.pgr) return v.length === 3 ? { op: 'choice', kind: group ? 'tone' : 'patch', group, n: v[1] & 63 } : null;
  if (op === OP.ipr) return v.length && v.length % 2 === 0 ? { op: 'ipr', kind, group, changes: upTo(v.length / 2).map((i) => [v[2 * i], v[2 * i + 1]]) } : null;
  return v.length === (kind === 'tone' ? TONE : 15) ? { op: 'apr', kind, group, data: v } : null;
}
/** The whole memory as its 16 pages (248 bytes each), and back. */
export const pagesOf = (mem) => upTo(PAGES).map((p) => upTo(4).flatMap((i) => [...packTone(mem.tone[4 * p + i]), ...packPatch(mem.patch[4 * p + i])]));
export function memoryOf(pages) {
  const places = pages.flatMap((b) => upTo(4).map((i) => b.slice(i * PLACE_WIRE, (i + 1) * PLACE_WIRE)));
  return { tone: places.map((w) => unpackTone(w)), patch: places.map((w) => unpackPatch(w.slice(TONE_WIRE))) };
}
/** Put one tone or patch into the pages; the page it is in. */
export function putInto(pages, kind, i, d) { const w = kind === 'tone' ? packTone(tidyTone(d)) : packPatch(tidyPatch(d)); pages[i >> 2].splice((i & 3) * PLACE_WIRE + (kind === 'tone' ? 0 : TONE_WIRE), w.length, ...w); return i >> 2; }

// ------------------------------------------------------------------ translator
const FAMILY = 'roland-mks80';
const LFO_WAVE = ['sample-hold', 'square', 'saw', 'triangle'], WAVE1 = ['square', 'pulse', 'saw', 'triangle'], WAVE2 = ['noise', 'pulse', 'saw', 'triangle'];
export function toCommon(d) {
  const v = (k) => d[at[k]], u = (k) => v(k) / 100, sign = (k) => (v(k) ? 1 : -1), mod = (k) => v(k) - 1, m = u('mixer');
  const env = (n) => adsr(u(`a${n}`), u(`d${n}`), u(`s${n}`), u(`r${n}`));
  const wave = (w) => (w === 'pulse' ? { wave: 'square', pulseWidth: 0.5 - 0.45 * u('pw'), pwmDepth: u('pwm') } : { wave: w });
  const osc = [];
  if (m < 1) osc.push({ ...wave(WAVE1[v('wave1')]), coarse: v('range1') - 60, level: Math.min(1, 2 - 2 * m), sync: v('sync') === 0 });
  if (m > 0) osc.push({ ...wave(WAVE2[v('wave2')]), coarse: v('range2') === LOW ? 'wide-' : v('range2') === HIGH ? 'wide+' : v('range2') - 60, fine: v('tune') - 50, level: Math.min(1, 2 * m), sync: v('sync') === 2 });
  const to = mod('vco1Mod') && mod('vco2Mod') ? 'osc1+2' : mod('vco2Mod') ? 'osc2' : 'osc1+2', way = mod('vco1Mod') || mod('vco2Mod');
  return {
    model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: 'poly' }, osc,
    mix: { balance: 2 * m - 1, crossMod: Math.max(u('xmod'), u('xmodEnv')) },
    pitch: { lfo1: way ? u('vcoLfo') : 0, envDepth: way * u('vcoEnv'), env: { attack: u('a1'), decay: u('d1') }, target: to },
    filter: { type: 'lpf', slope: 24, cutoff: u('cutoff'), resonance: u('reso'), keyTrack: u('vcfKybd'), envDepth: sign('vcfPolarity') * u('vcfEnv'), lfo1: u('vcfLfo'), env: env(v('vcfEnvFrom') ? 1 : 2) },
    amp: { level: u('level'), lfo1: u('vcaLfo'), env: env(2) },
    lfo: [{ wave: LFO_WAVE[v('lfoWave')], rate: u('lfoRate'), fade: u('lfoDelay') }],
    velocity: { on: !!v('dynLevel'), depths: { 'amp level': v('eg2Dyn') ? u('dynLevel') : 0, 'filter envelope': v(v('vcfEnvFrom') ? 'eg1Dyn' : 'eg2Dyn') ? u('dynLevel') : 0 } },
    extra: { family: FAMILY, model: FAMILY, tone: toBase64(d), match: hashBytes(d) },
  };
}
export function fromCommon(c, base) {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.tone ? fromBase64(c.extra.tone) : null;
  if (mine?.length === TONE) { r.mapped.push('the whole tone'); return { data: tidyTone(mine), report: r }; }
  const d = base?.length === TONE ? tidyTone(base) : initTone(), num = (v) => Number.isFinite(v);
  const { set } = paramIO(PARAMS, r), u = (k, v, what) => { if (num(v)) set(d, k, clamp(100 * v, 0, 100), what); };
  const oscs = (c.osc || []).filter((o) => o?.wave && o.level !== 0), up = 12 * (c.voice?.octave || 0);
  if (oscs.length) {
    // only VCO-2 makes noise: a noise goes there
    const noise = oscs.find((o) => o.wave === 'noise'), tones = oscs.filter((o) => o !== noise), two = noise ? [tones[0], noise] : [tones[0], tones[1]];
    if (tones.length > (noise ? 1 : 2)) r.dropped.push(`${tones.length + (noise ? 1 : 0) - 2} more oscillator${tones.length + (noise ? 1 : 0) > 3 ? 's' : ''}`);
    const width = two.find((o) => o && (num(o.pulseWidth) || o.pwmDepth));
    two.forEach((o, i) => {
      if (!o) return;
      const n = i + 1, WAVES = i ? WAVE2 : WAVE1, pulsing = o === width && (Math.abs(0.5 - (o.pulseWidth ?? 0.5)) > 0.03 || o.pwmDepth);
      let w = o.wave === 'square' ? (pulsing || i ? 'pulse' : 'square') : WAVES.includes(o.wave) ? o.wave : null;
      if (!w) { w = /sine|triangle/.test(o.wave) ? 'triangle' : 'saw'; r.approximated.push(`waveform ${o.wave} as a ${w === 'saw' ? 'sawtooth' : 'triangle'}`); }
      set(d, `wave${n}`, WAVES.indexOf(w), `VCO-${n} waveform`);
      if (o.wave === 'noise') return;
      const wide = { 'wide-': LOW, 'wide+': HIGH }[o.coarse], semis = (Number(o.coarse) || 0) + up, note = clamp(60 + semis, 36, 84);
      if (wide !== undefined && i) set(d, 'range2', wide, 'VCO-2 range');
      else { set(d, `range${n}`, wide === LOW ? 36 : wide === HIGH ? 84 : note, `VCO-${n} range`); if (wide !== undefined || note !== 60 + semis) r.approximated.push(`VCO-${n} pitch to the nearest it has`); }
      if (i) { if (num(o.fine)) set(d, 'tune', clamp(50 + o.fine, 0, 100), 'fine tune'); } else if (o.fine && !two[1]) r.dropped.push('fine tune of VCO-1');
    });
    if (two[0]?.fine && two[1] && !noise) { const f = (two[1].fine || 0) - two[0].fine; set(d, 'tune', clamp(50 + f, 0, 100)); }
    if (width) { u('pw', Math.abs(0.5 - (width.pulseWidth ?? 0.5)) / 0.45, 'pulse width'); u('pwm', Math.abs(width.pwmDepth || 0), width.pwmDepth && 'pulse width modulation'); if (width.pwmDepth) set(d, 'pwmSource', 1); } else { set(d, 'pw', 0); set(d, 'pwm', 0); }
    set(d, 'sync', two[1]?.sync ? 2 : two[0]?.sync ? 0 : 1, (two[1]?.sync || two[0]?.sync) && 'oscillator sync');
    const a = two[0] ? two[0].level ?? 1 : 0, b = two[1] ? two[1].level ?? 1 : 0;
    set(d, 'mixer', num(c.mix?.balance) && a && b && !noise ? clamp(50 + 50 * c.mix.balance, 0, 100) : a + b ? clamp((a >= b ? b / a : 2 - a / b) * 50, 0, 100) : 50, 'mixer');
  }
  if (c.mix) { u('xmod', c.mix.crossMod || 0, c.mix.crossMod && 'cross modulation'); set(d, 'xmodEnv', 0); if (c.mix.ring) r.dropped.push('ring modulation'); }
  const p = c.pitch;
  if (p) {
    u('vcoLfo', Math.abs(p.lfo1 || 0), p.lfo1 && 'LFO to the pitch'); u('vcoEnv', Math.abs(p.envDepth || 0), p.envDepth && 'envelope to the pitch');
    const way = p.envDepth < 0 ? 0 : 2; set(d, 'vco1Mod', p.target === 'osc2' ? 1 : way); set(d, 'vco2Mod', way);
  }
  const env = (n, e, what) => { if (e) { u(`a${n}`, e.attack, what); u(`d${n}`, e.decay); u(`s${n}`, e.sustain); u(`r${n}`, e.release); } }, f = c.filter;
  if (f) {
    u('cutoff', f.cutoff, 'filter cutoff'); u('reso', f.resonance, 'resonance'); u('vcfKybd', f.keyTrack, 'filter key follow'); u('vcfLfo', Math.abs(f.lfo1 || 0), f.lfo1 && 'LFO to the filter');
    if (num(f.envDepth)) { u('vcfEnv', Math.abs(f.envDepth), 'filter envelope depth'); set(d, 'vcfPolarity', f.envDepth < 0 ? 0 : 1); }
    if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
    env(1, f.env, 'filter envelope (ENV-1)'); if (f.env) set(d, 'vcfEnvFrom', 1);
  }
  if (c.amp) { u('level', c.amp.level, 'level'); u('vcaLfo', Math.abs(c.amp.lfo1 || 0), c.amp.lfo1 && 'LFO to the level'); env(2, c.amp.env, 'amplifier envelope (ENV-2)'); }
  const l = c.lfo?.[0];
  if (l) { u('lfoRate', l.rate, 'LFO speed'); u('lfoDelay', l.fade); if (l.wave) { const w = LFO_WAVE.indexOf(l.wave === 'sine' ? 'triangle' : l.wave); set(d, 'lfoWave', w < 0 ? 3 : w, 'LFO wave'); if (w < 0 || l.wave === 'sine') r.approximated.push(`LFO ${l.wave} as a triangle`); } }
  if (c.lfo?.[1] && [p, f, c.amp].some((x) => x?.lfo2)) r.dropped.push('the second LFO');
  if (c.velocity) {
    const depths = c.velocity.on === false ? {} : c.velocity.depths || {}, of = (re) => Math.max(0, ...Object.entries(depths).filter(([k]) => re.test(k)).map(([, x]) => Math.abs(x)));
    const amp = of(/amp|level|volume/i), vcf = of(/filter|cutoff/i);
    u('dynLevel', Math.max(amp, vcf), 'velocity'); set(d, 'eg2Dyn', amp ? 1 : 0); set(d, 'eg1Dyn', vcf ? 1 : 0);
  }
  for (const [k, x] of Object.entries(c.effects || {})) if (x?.level) r.dropped.push(x.type ? `${k}: ${x.type}` : k);
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono or unison (ASSIGN of the patch)');
  if (c.voice?.portamento?.on) r.dropped.push('portamento (GLIDE of the patch)');
  return { data: tidyTone(d), report: tidyReport(r) };
}
/** Patches only go back into an MKS-80: they name their tones by number. */
export const patchTranslator = {
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'performance', name: '', extra: { family: `${FAMILY}-patch`, model: FAMILY, data: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-patch` && c.extra.data ? fromBase64(c.extra.data) : null;
    if (d?.length === PATCH) { r.mapped.push('the whole patch (its tones are numbers: it plays what the MKS-80 has there)'); return { data: tidyPatch(d), report: r }; }
    r.dropped.push('performances of another model: move their sounds one by one');
    return { data: base?.length === PATCH ? tidyPatch(base) : initPatch(), report: r };
  },
};
