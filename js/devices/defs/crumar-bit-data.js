// The memory of the Crumar Bit 99 and Bit 01: programs 1-75 (37 bytes), splits and doubles 76-99 (7 bytes), the messages
// that carry them, and the translator. The same bytes, ranges and shown values in both units (each unit's own OS, all 256
// raw values of every setting, in an emulator); docs/devices/crumar-bit99.md.
//
//   F0 25 <model | channel> 07 <n> <bytes, two nibbles each, low first> F7   stores program n (0-98) at once
//   F0 25 <model | channel> 09 <who> <n> F7                                  Bit 99 only: asks for it; the answer is the above
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { programList } from '../generic/program-list.js';
import { paramIO, tidy, adsr, hashBytes, clamp } from './translate-helpers.js';

export const PROGRAM = 37, COMBO = 7, PROGRAMS = 75, COMBOS = 24, ALL = PROGRAMS + COMBOS;
export const MODEL = { bit99: 0x20, bit01: 0x10 };
export const sizeOf = (n) => (n < PROGRAMS ? PROGRAM : COMBO);
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);

// ------------------------------------------------------------------ messages
/** One program only: the units do not check the length, and more bytes would run into the next program. */
export function storeMsg(dev, n, d) {
  if (!(n >= 0 && n < ALL) || d.length !== sizeOf(n)) throw new Error('not one whole program');
  return [0xf0, 0x25, dev, 7, n, ...Array.from(d).flatMap((x) => [x & 15, x >> 4]), 0xf7];
}
export const askMsg = (dev, n) => [0xf0, 0x25, dev, 9, dev, n, 0xf7];
/** F0 25 03 on a Bit One: every byte up to F7 selects its upper program. One past the 63 programs can overwrite a program there. */
export const breaksBitOne = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x25 && raw[2] === 3 && Array.from(raw).slice(3).some((v) => v > 62 && v < 0x80);
export const isBit = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x25 && [0x10, 0x20].includes(raw[2] & 0xf0) && raw[raw.length - 1] === 0xf7;
/** { dev, n, data } of a whole program message of either unit, or null. */
export function programOf(raw) {
  if (!isBit(raw) || raw[3] !== 7 || !(raw[4] < ALL) || raw.length !== 6 + 2 * sizeOf(raw[4])) return null;
  const data = new Uint8Array(sizeOf(raw[4]));
  for (let i = 0; i < data.length; i++) { const lo = raw[5 + 2 * i], hi = raw[6 + 2 * i]; if (lo > 15 || hi > 15) return null; data[i] = lo | hi << 4; }
  return { dev: raw[2], n: raw[4], data };
}

// ------------------------------------------------------------------ the 63 settings of a program, by their numbers on the panel
export const G = { lfo1: 'LFO 1', lfo2: 'LFO 2', dco1: 'DCO 1', dco2: 'DCO 2', vcf: 'VCF', vcfEnv: 'VCF envelope', vca: 'VCA', vcaEnv: 'VCA envelope' };
const p = (number, key, group, label, offset, more) => ({ number, key, group, label, offset, size: 1, ...more, help: `${more.help ? `${more.help} ` : ''}Panel: ${number}.` });
/** 0-63 in the upper six bits, written as the panel does (its last step is 255). */
const six = (number, key, group, label, offset, help) => p(number, key, group, label, offset, { min: 0, max: 63, get: (d) => d[offset] >> 2, set: (d, v) => { d[offset] = v > 62 ? 255 : v * 4; }, help });
const low = (number, key, group, label, offset, help) => p(number, key, group, label, offset, { min: 0, max: 63, get: (d) => d[offset] & 63, set: (d, v) => { d[offset] = v; }, help });
const flag = (number, key, group, label, offset, bit, help) => p(number, key, group, label, offset, { shift: bit, bits: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch', help });
const FEET = [[0, "32'"], [1, "16'"], [2, "8'"], [3, "4'"]];
const pitch = (d, at) => Math.min(47, d[at]);
const VEL = 'Velocity: more on hard notes.';
const lfo = (n, g, at) => [
  p(n === 1 ? '1-3' : '53-55', `wave${n}`, g, 'Waveform', 35, { shift: at.wave, bits: 2, options: [[0, 'Off'], [1, 'Triangle'], [2, n === 1 ? 'Sawtooth up' : 'Sawtooth down'], [3, 'Square']] }),
  low(n === 1 ? 9 : 61, `rate${n}`, g, 'Rate', at.rate), six(n === 1 ? 10 : 62, `rateDyn${n}`, g, 'Dynamic Rate', at.rateDyn, 'Velocity: faster on hard notes.'),
  low(n === 1 ? 8 : 60, `delay${n}`, g, 'Delay', at.delay), six(n === 1 ? 11 : 63, `depth${n}`, g, 'Depth', at.depth),
  ...['DCO 1', 'DCO 2', 'VCF', 'VCA'].map((to, i) => flag((n === 1 ? 4 : 56) + i, `to${n}${i}`, g, `To ${to}`, 34, at.dest + i)),
];
const dco = (n, g, at) => [
  p(n === 1 ? '24-27' : '35-38', `oct${n}`, g, 'Octave', at.pitch, { options: FEET, get: (d) => Math.floor(pitch(d, at.pitch) / 12), set: (d, v) => { d[at.pitch] = v * 12 + pitch(d, at.pitch) % 12; } }),
  p(n === 1 ? 31 : 42, `freq${n}`, g, 'Frequency', at.pitch, { min: 0, max: 11, get: (d) => pitch(d, at.pitch) % 12, set: (d, v) => { d[at.pitch] = Math.floor(pitch(d, at.pitch) / 12) * 12 + v; }, help: 'Semitones up.' }),
  flag(n === 1 ? 28 : 39, `tri${n}`, g, 'Triangle', 36, 3 + n), flag(n === 1 ? 29 : 40, `saw${n}`, g, 'Sawtooth', 36, 1 + n),
  flag(n === 1 ? 30 : 41, `pulse${n}`, g, 'Pulse', 36, n - 1),
  p(n === 1 ? 32 : 43, `pw${n}`, g, 'Pulse Width', at.pw, { min: 0, max: 30, get: (d) => Math.max(0, Math.min(30, (d[at.pw] - 1) >> 3)), set: (d, v) => { d[at.pw] = 8 * (v + 1); }, help: '0 is 3%, 16 a square, 30 97%.' }),
  six(n === 1 ? 33 : 44, `pwDyn${n}`, g, 'Dynamic Pulse Width', at.pwDyn, 'Velocity: soft notes move away from Pulse Width.'),
];
export const PARAMS = [
  ...lfo(1, G.lfo1, { wave: 0, rate: 32, rateDyn: 2, delay: 30, depth: 1, dest: 0 }),
  six(12, 'wheel', G.lfo1, 'Wheel Amount', 0, 'How far the wheel brings both LFOs in.'),
  ...lfo(2, G.lfo2, { wave: 2, rate: 33, rateDyn: 4, delay: 31, depth: 3, dest: 4 }),
  ...dco(1, G.dco1, { pitch: 10, pw: 12, pwDyn: 8 }), six(34, 'noise', G.dco1, 'Noise', 7),
  ...dco(2, G.dco2, { pitch: 11, pw: 13, pwDyn: 9 }),
  // the panel marks "no detune" in the byte of the waves too: the unit switches its tuning circuit by it
  p(45, 'detune', G.dco2, 'Detune', 5, { min: 0, max: 63, get: (d) => (d[5] < 128 ? 0 : (d[5] - 128) >> 1), set: (d, v) => { d[5] = 128 + 2 * v; d[36] = (d[36] & 0x7f) | (v ? 0 : 0x80); }, help: 'DCO 2 against DCO 1.' }),
  six(19, 'cutoff', G.vcf, 'Cutoff', 14), six(20, 'reso', G.vcf, 'Resonance', 15), six(18, 'track', G.vcf, 'Tracking', 18, 'Follows the keyboard.'),
  six(21, 'envAmt', G.vcf, 'Envelope', 17, 'Envelope amount.'), six(22, 'envDyn', G.vcf, 'Dynamic Envelope', 20, VEL), flag(23, 'invert', G.vcf, 'Invert', 35, 7, 'Turns the envelope over.'),
  low(13, 'fA', G.vcfEnv, 'Attack', 24), low(14, 'fD', G.vcfEnv, 'Decay', 25), six(15, 'fS', G.vcfEnv, 'Sustain', 16), low(16, 'fR', G.vcfEnv, 'Release', 26), six(17, 'fADyn', G.vcfEnv, 'Dynamic Attack', 19, 'Velocity: shorter on hard notes.'),
  six(48, 'volume', G.vca, 'Program Volume', 6), six(47, 'volDyn', G.vca, 'Dynamic Amount', 23, VEL),
  low(49, 'aA', G.vcaEnv, 'Attack', 27), low(50, 'aD', G.vcaEnv, 'Decay', 28), six(51, 'aS', G.vcaEnv, 'Sustain', 21), low(52, 'aR', G.vcaEnv, 'Release', 29), six(46, 'aADyn', G.vcaEnv, 'Dynamic Attack', 22, 'Velocity: shorter on hard notes.'),
];
const io = paramIO(PARAMS);
export const make = (values) => { const d = new Uint8Array(PROGRAM); d[36] = 0x40; for (const k of ['pw1', 'pw2']) io.set(d, k, 16); io.set(d, 'detune', 0); for (const [k, v] of Object.entries(values)) io.set(d, k, v); return d; };
export const initProgram = () => make({ oct1: 2, oct2: 2, saw1: 1, cutoff: 45, track: 32, volume: 63, aS: 63, fS: 63, aR: 8, fR: 8, wave1: 1, rate1: 40, to10: 1, to11: 1, wave2: 1, rate2: 30 });
/** What a sound is, in a few words: the units have no names. */
export function programWord(d) {
  const waves = [1, 2].map((n) => [['saw', 'Saw'], ['pulse', 'Pulse'], ['tri', 'Tri']].filter(([k]) => io.get(d, `${k}${n}`)).map(([, t]) => t).join('+')).filter(Boolean);
  if (!waves.length) waves.push(io.get(d, 'noise') ? 'Noise' : 'Silent');
  return `${waves.join(' / ')}, cutoff ${io.get(d, 'cutoff')}`;
}

// ------------------------------------------------------------------ splits and doubles, programs 76-99
const within = (v, a, b) => Math.max(a, Math.min(b, v));
export const COMBO_PARAMS = [
  { number: '', key: 'mode', label: 'Mode', group: 'Keyboard', offset: 2, size: 1, options: [[1, 'Split'], [2, 'Double']], get: (d) => (d[2] === 2 ? 2 : 1), set: (d, v) => { d[2] = v; }, relayout: true, help: 'Panel: SPLIT or DOUBLE.' },
  ...[['lower', 'Lower Program', 0, 'LOWER'], ['upper', 'Upper Program', 1, 'UPPER']].map(([key, label, at, button]) => ({
    number: '', key, label, group: 'Programs', offset: at, size: 1, get: (d) => within(d[at], 1, PROGRAMS), set: (d, v) => { d[at] = v; }, help: `Panel: ${button}.`,
    ...programList({ object: 'program', values: upTo(PROGRAMS).map((i) => i + 1), label: (v) => String(v), slot: (v) => [0, v - 1] }),
  })),
  ...[['split', 'Split Point', 3, 64, 'Keys from the left.'], ['trans', 'Upper Transpose', 4, 65, 'The key the upper half starts from.']].map(([key, label, at, n, help]) => p(n, key, 'Keyboard', label, at, { min: 1, max: 61, get: (d) => within(d[at], 0, 60) + 1, set: (d, v) => { d[at] = v - 1; }, help, dynamic: (d) => ({ hidden: d[2] === 2 }) })),
  six(66, 'volL', 'Programs', 'Lower Volume', 5), six(67, 'volU', 'Programs', 'Upper Volume', 6),
];
export const initCombo = () => Uint8Array.from([1, 2, 2, 24, 24, 255, 255]);
export const comboWord = (d) => `${d[2] === 2 ? 'Double' : 'Split'} ${within(d[0], 1, PROGRAMS)} + ${within(d[1], 1, PROGRAMS)}`;

// ------------------------------------------------------------------ translator
const FAMILY = 'crumar-bit', LFOS = [null, 'triangle', 'saw', 'square'];
export function toCommon(d) {
  const u = (k, m = 63) => io.get(d, k) / m, on = (k) => !!io.get(d, k);
  const waves = [1, 2].map((n) => [['saw', 'saw'], ['pulse', 'square'], ['tri', 'triangle']].filter(([k]) => on(`${k}${n}`)).map(([k, wave]) => ({
    wave, coarse: 12 * (io.get(d, `oct${n}`) - 2) + io.get(d, `freq${n}`), fine: n === 2 ? Math.round(u('detune') * 500) / 10 : 0, level: 1,
    ...(k === 'pulse' ? { pulseWidth: io.get(d, `pw${n}`) / 32 } : {}),
  })));
  // one wave of each DCO first: most instruments take two oscillators
  const osc = [...waves.map((w) => w[0]), ...waves.flatMap((w) => w.slice(1))].filter(Boolean);
  if (on('noise')) osc.push({ wave: 'noise', level: u('noise') });
  const to = (n, i) => (on(`wave${n}`) && on(`to${n}${i}`) ? u(`depth${n}`) : 0), eg = (x) => adsr(u(`${x}A`), u(`${x}D`), u(`${x}S`), u(`${x}R`));
  return {
    model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: 'poly' }, osc,
    pitch: { lfo1: Math.max(to(1, 0), to(1, 1)), lfo2: Math.max(to(2, 0), to(2, 1)) },
    filter: { type: 'lpf', slope: 24, cutoff: u('cutoff'), resonance: u('reso'), keyTrack: u('track'), envDepth: (on('invert') ? -1 : 1) * u('envAmt'), lfo1: to(1, 2), lfo2: to(2, 2), env: eg('f') },
    amp: { level: u('volume'), lfo1: to(1, 3), lfo2: to(2, 3), env: eg('a') },
    lfo: [1, 2].map((n) => ({ wave: LFOS[io.get(d, `wave${n}`)] ?? 'triangle', rate: u(`rate${n}`), fade: u(`delay${n}`) })),
    velocity: { on: on('volDyn') || on('envDyn'), depths: { 'amp level': u('volDyn'), 'filter envelope': u('envDyn') } },
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}
export function fromCommon(c, base) {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (mine?.length === PROGRAM) { r.mapped.push('the whole program (the same sounds in the Bit 99 and Bit 01)'); return { data: Uint8Array.from(mine), report: r }; }
  const d = Uint8Array.from(base?.length === PROGRAM ? base : initProgram()), { set } = paramIO(PARAMS, r), num = (v) => Number.isFinite(v);
  const u = (k, v, what) => { if (num(v)) set(d, k, clamp(63 * v, 0, 63), what); };
  const eg = (x, e, what) => { if (!e) return; u(`${x}A`, e.attack, what); u(`${x}D`, e.decay); u(`${x}S`, e.sustain); u(`${x}R`, e.release); set(d, `${x}ADyn`, 0); };
  // each DCO plays its three waves together, at one pitch: oscillators at the same pitch share one
  const oscs = (c.osc || []).filter((o) => o?.wave && o.level !== 0), noise = oscs.find((o) => o.wave === 'noise'), wide = { 'wide-': -24, 'wide+': 24 };
  const at = (o) => (wide[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0) + (Number(o.fine) || 0) / 100;
  const kind = (o) => (/square|pulse/.test(o.wave) ? 'pulse' : /^(triangle|sine)/.test(o.wave) ? 'tri' : 'saw');
  const dcos = [];
  for (const o of oscs.filter((x) => x.wave !== 'noise')) {
    const k = kind(o), same = dcos.length > 1 && dcos.find((q) => Math.abs(q.at - at(o)) < 0.005 && !q.waves.has(k));
    if (!/^(square|pulse|triangle|saw)$/.test(o.wave)) r.approximated.push(`waveform ${o.wave} as a ${{ pulse: 'pulse', tri: 'triangle', saw: 'sawtooth' }[k]}`);
    if (dcos.length < 2) dcos.push({ at: at(o), waves: new Map([[k, o]]) });
    else if (same) same.waves.set(k, o);
    else r.dropped.push('oscillators past the second');
  }
  const flip = dcos.length > 1 && dcos[1].at % 1 !== dcos[0].at % 1 && dcos[1].at - Math.round(dcos[1].at) < dcos[0].at - Math.round(dcos[0].at);
  if (flip) dcos.reverse(); // Detune only goes up, on DCO 2
  if (dcos.length || noise) for (const n of [1, 2]) {
    const q = dcos[n - 1];
    for (const k of ['saw', 'pulse', 'tri']) set(d, `${k}${n}`, q?.waves.has(k) ? 1 : 0, q && 'oscillator waveforms');
    if (!q) continue;
    let semi = Math.round(q.at) + 24;
    if (semi < 0 || semi > 47) { r.approximated.push('oscillator pitch beyond the range'); semi = semi < 0 ? ((semi % 12) + 12) % 12 : 36 + semi % 12; }
    set(d, `oct${n}`, Math.floor(semi / 12), 'oscillator pitch'); set(d, `freq${n}`, semi % 12);
    const pulse = q.waves.get('pulse');
    if (pulse) { const w = pulse.pulseWidth ?? 0.5; set(d, `pw${n}`, clamp(32 * w, 0, 30), 'pulse width'); set(d, `pwDyn${n}`, 0); if (pulse.pwmDepth) r.dropped.push('pulse width modulation (velocity only)'); }
  }
  if (dcos.length) { const cents = dcos.length > 1 ? 100 * ((dcos[1].at - Math.round(dcos[1].at)) - (dcos[0].at - Math.round(dcos[0].at))) : 0; set(d, 'detune', clamp(63 * cents / 50, 0, 63), cents && 'detune'); }
  if (dcos.length > 1 && oscs.some((o) => o.level != null && o.level !== oscs[0].level && o.wave !== 'noise')) r.dropped.push('oscillator levels (both DCOs are equally loud)');
  if (oscs.some((o) => o.sync)) r.dropped.push('oscillator sync');
  u('noise', noise ? noise.level ?? 0.5 : 0, noise && 'noise');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation');
  if (c.pitch?.envDepth) r.dropped.push('pitch envelope');
  const f = c.filter;
  if (f) {
    u('cutoff', f.cutoff, 'filter cutoff'); u('reso', f.resonance, 'resonance'); u('track', f.keyTrack, 'filter key follow'); eg('f', f.env, 'filter envelope');
    if (num(f.envDepth)) { u('envAmt', Math.abs(f.envDepth), 'filter envelope depth'); set(d, 'invert', f.envDepth < 0 ? 1 : 0); }
    if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
  }
  eg('a', c.amp?.env, 'amplifier envelope'); u('volume', c.amp?.level, 'level');
  for (const n of [1, 2]) {
    const l = c.lfo?.[n - 1], depths = [c.pitch, c.pitch, f, c.amp].map((x) => Math.abs(Number(x?.[`lfo${n}`]) || 0)), top = Math.max(...depths);
    depths.forEach((x, i) => set(d, `to${n}${i}`, x ? 1 : 0)); u(`depth${n}`, top, top ? 'LFO depth' : undefined);
    if (depths.some((x) => x && Math.abs(x - top) > 0.02)) r.approximated.push('LFO: one depth for all it moves');
    if (!l) { set(d, `wave${n}`, 0); continue; }
    const w = { triangle: 1, sine: 1, saw: 2, square: 3 }[l.wave];
    set(d, `wave${n}`, w ?? 1, 'LFO waveform'); if (w == null || l.wave === 'sine') r.approximated.push(`LFO: ${l.wave ?? 'its wave'} as a triangle`);
    u(`rate${n}`, l.rate, 'LFO speed'); u(`delay${n}`, l.fade ?? 0); set(d, `rateDyn${n}`, 0);
  }
  if (c.velocity) {
    const v = c.velocity.on === false ? {} : c.velocity.depths || {}, find = (re) => Object.entries(v).find(([k]) => re.test(k))?.[1];
    u('volDyn', Math.abs(Number(find(/amp|level|volume/i)) || 0), 'velocity'); u('envDyn', Math.abs(Number(find(/filter|cutoff/i)) || 0));
  }
  for (const [k, e] of Object.entries(c.effects || {})) if (e?.level) r.dropped.push(e.type ? `${k}: ${e.type}` : k);
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono or unison');
  if (c.voice?.portamento?.on) r.dropped.push('portamento');
  if (c.name) r.dropped.push('the name (programs have numbers only)');
  return { data: d, report: tidy(r) };
}
/** Splits and doubles only go back into a Bit. */
export const nativeCombo = {
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'performance', name: '', extra: { family: `${FAMILY}-combo`, model: FAMILY, combo: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-combo` && c.extra.combo ? fromBase64(c.extra.combo) : null;
    if (d?.length === COMBO) { r.mapped.push('all of it (its programs are numbers: they play what the unit has there)'); return { data: d, report: r }; }
    r.dropped.push('performances of another model: move their sounds one by one');
    return { data: Uint8Array.from(base?.length === COMBO ? base : initCombo()), report: r };
  },
};
