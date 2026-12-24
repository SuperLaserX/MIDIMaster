// Waldorf M sounds and multis <-> the shared synth model (core/mainlib/common.js).
//
// The M plays the Microwave 1's sounds: its firmware converts them value by value (messages 42 and 50), and soundFromMicrowave1 does
// the same here, so a Microwave 1 sound of the Head Library arrives as the unit itself would take it. Other sounds go by the shared
// model. The first 64 wavetables are the Microwave 1's and II's and meet theirs by name. A sound comes back exactly from `extra`.

import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp } from './translate-helpers.js';
import { WAVETABLE_NAMES } from './waldorf-protein-data.js';
import * as W1 from './waldorf-microwave-codec.js';
import * as microwave from './waldorf-microwave-translate.js';
import * as X from './waldorf-m-codec.js';
import { WAVETABLES } from './waldorf-m-params.js';

export const FAMILY = 'waldorf-m';
const MICROWAVE1 = 'waldorf-microwave';
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const put = (d, i, v) => X.putWord(d, X.soundAt(i), v);
const get = X.val;
const { MVA, OSCMODE } = X;

// ------------------------------------------------------------------ a Microwave 1 sound (180 bytes) <-> the M
const MW1_SOURCES = [3, 4, 5, 6, 7, 9, 24, 25, 26, 27, 28, 2, 1, 10, 11, 12, 13, 20, 21, 22, 23, 30, 31, 29];
/** Bytes from `from` on go to the values from `to` on, one letter each: u as it is, s less 64, m a source. */
const RUNS = [
  [2, 2, 'suu'], [5, 6, 'mmsmsu'], [13, 16, 'suu'], [16, 20, 'mmsmsu'], [22, 29, 'u'], [24, 31, 'uusssmmsms'], [36, 44, 'uusssmmsms'], [47, 56, 'uuu'], [50, 60, 'u'], [51, 82, 'usssmmsms'],
  [60, 69, 'u'], [61, 71, 'usssmmsmsms'], [72, 94, 'uuuumsmsmsms'], [85, 108, 'uuuuumsmsmsmsms'], [101, 125, 'uuuuuuuuuuuuuuuumsms'], [121, 145, 'u'], [122, 147, 'u'], [123, 146, 'u'],
  [124, 161, 'uusumsmuuuu'], [135, 173, 'uusuu'], [141, 91, 'sms'], [144, 179, 'uuu'],
];
const OSC = [{ pitch: 0, mw: 0, wt: 30, level: 57, algo: 206 }, { pitch: 14, mw: 11, wt: 43, level: 58, algo: 210 }];
const HSYNC = 28; // the unit's conversion switches it off
/** As the unit converts message 42, but without its slips: it halves the semitones, puts the amounts of the wave envelope's two
 *  modulations over their sources, and takes the Microwave's last user wavetable for its first ROM table of the second group. */
export function soundFromMicrowave1(b, base = X.initSound()) {
  const d = Uint8Array.from(base);
  for (const [from, to, how] of RUNS) [...how].forEach((k, i) => put(d, to + i, k === 'u' ? b[from + i] : k === 's' ? b[from + i] - 64 : MW1_SOURCES[b[from + i]] ?? 0));
  for (const { pitch, mw, wt } of OSC) {
    put(d, pitch, (b[mw] >> 4) - 2); put(d, pitch + 1, b[mw + 1] >> 3);
    put(d, wt, b[23] < 32 ? b[23] : b[23] < 56 ? b[23] + 72 : b[23] - 24);
  }
  put(d, HSYNC, 0); put(d, OSCMODE, X.CLASSIC);
  d.fill(32, 0, X.NAME); d.set(b.slice(148, 164));
  return X.cleanSound(d);
}
const toMw1Table = (t) => (t < 32 ? t : t < 64 ? t + 24 : t >= 104 ? t - 72 : -1);
/** The other way: {data: the 180 bytes, lost: what the Microwave has not}. */
export function soundToMicrowave1(d) {
  const b = W1.initSound();
  const lost = [];
  for (const [from, to, how] of RUNS) [...how].forEach((k, i) => {
    const v = get(d, to + i);
    if (k === 'm') { const src = MW1_SOURCES.indexOf(v); b[from + i] = Math.max(0, src); if (src < 0 && v && how[i + 1] === 's' && get(d, to + i + 1)) { b[from + i + 1] = 64; lost.push('A modulation the Microwave does not have'); } return; }
    if (k === 's' && i && how[i - 1] === 'm' && !MW1_SOURCES.includes(get(d, to + i - 1))) return;
    b[from + i] = k === 's' ? v + 64 : v;
  });
  for (const at of [48, 49, 50]) b[at] = Math.min(112, 16 * Math.round(b[at] / 16));
  for (const at of [3, 14]) if (b[at] > 12) { b[at] = 12; lost.push('Bend range over 12 semitones'); }
  const [t1, t2] = OSC.map(({ wt }) => toMw1Table(get(d, wt)));
  OSC.forEach(({ pitch, mw }) => {
    const semi = clamp(12 * get(d, pitch) + get(d, pitch + 1), -24, 36);
    const oct = clamp(Math.floor(semi / 12), -2, 2);
    b[mw] = 16 * (oct + 2); b[mw + 1] = 8 * (semi - 12 * oct);
  });
  b[23] = Math.max(0, t1);
  if (t1 < 0 || t1 !== t2) lost.push(t1 < 0 ? `Wavetable ${WAVETABLES[get(d, 30)]}` : 'A second wavetable');
  const mode = get(d, OSCMODE);
  if (mode === MVA) lost.push('The virtual analog oscillators');
  if (get(d, HSYNC)) lost.push('Oscillator sync');
  if (get(d, 59)) lost.push('Ring modulation');
  if (get(d, 70)) lost.push('Digital filter');
  if (get(d, 216)) lost.push('FM');
  if (get(d, 229)) lost.push('Transition');
  if (get(d, 184)) lost.push('Arpeggiator');
  b.fill(32, 148, 164); b.set(d.slice(0, 16), 148);
  return { data: W1.cleanSound(b), lost };
}

// ------------------------------------------------------------------ the shared model
const tidyName = (t) => t.replace(/\s+/g, ' ').trim();
/** The first 64 tables under the names the other wavetable synthesizers give them, the others under their own. */
const TABLES = WAVETABLES.map((n, i) => (i < 64 ? tidyName(WAVETABLE_NAMES[i < 32 ? i : i + 24]) : n));
const tableNamed = (name) => { const n = String(name).trim().toLowerCase(); const same = (x) => x.toLowerCase() === n; return n.startsWith('user') && !/^user wt/.test(n) ? -1 : Math.max(TABLES.findIndex(same), WAVETABLES.findIndex(same)); };
const [VARYWAVE, , , TRIPLE_SAW, FOLD, , , NOISE] = [0, 1, 2, 3, 4, 5, 6, 7];
const ALGO_WAVES = ['saw', 'saw', 'saw', 'supersaw', 'sine', 'rom:FM 2 OPs', 'rom:FM Fback', 'noise'];
/** What an MVA oscillator plays: the wave position goes from one shape to another. */
function analogWave(d, { wt, algo }) {
  const [a, w, meta] = [get(d, algo), get(d, wt + 1), get(d, algo + 1)];
  if (a === VARYWAVE && w > 15 && w < 48) return { wave: 'pulse', pulseWidth: unit(Math.min(meta, 127 - meta), 63) };
  return { wave: a !== TRIPLE_SAW && a !== NOISE && a !== 1 && w > 47 && !ALGO_WAVES[a].startsWith('rom:') ? 'triangle' : ALGO_WAVES[a], ...(a === TRIPLE_SAW ? { control1: unit(meta) } : {}) };
}
// the digital filter's types with a word in the shared model
const DIGITAL = { 0: ['lpf', 12], 1: ['bpf', 12], 2: ['hpf', 12], 4: ['lpf', 24], 5: ['bpf', 24], 6: ['hpf', 24] };
const VCF_TO_DIGITAL = [[69, 12], [71, 13], [72, 220], [73, 221], [74, 222], [75, 223], [76, 224], [77, 225], [78, 42], [79, 55]];
const MODES = ['poly', 'mono', 'legato'];

export function soundToCommon(d) {
  // the digital filter alone, with the analog one open, stands for the filter
  const digital = get(d, 70) && get(d, 69) === 127 ? DIGITAL[get(d, 27)] : null;
  const s = Uint8Array.from(d);
  if (digital) for (const [vcf, dvcf] of VCF_TO_DIGITAL) put(s, vcf, get(d, dvcf));
  const { data: mw, lost } = soundToMicrowave1(s);
  const c = microwave.soundToCommon(mw);
  OSC.forEach((o, i) => {
    const x = c.osc[i];
    x.level = get(d, o.level) / 112; x.on = x.level > 0;
    if (get(d, OSCMODE) === MVA) Object.assign(x, analogWave(d, o));
    else if (x.wave.startsWith('rom:')) x.wave = `rom:${TABLES[get(d, o.wt)]}`;
  });
  if (get(d, HSYNC)) c.osc[1].sync = true;
  const [l1, l2] = OSC.map(({ level }) => get(d, level) / 112);
  c.mix = { balance: l1 + l2 ? (l2 - l1) / (l1 + l2) : 0, ...(get(d, 59) ? { ring: get(d, 59) / 112 } : {}) };
  Object.assign(c.voice, { mode: MODES[get(d, 201)], bendUp: get(d, 3), bendDown: get(d, 3) });
  if (digital) Object.assign(c.filter, { type: digital[0], slope: digital[1] });
  const same = lost.length ? {} : { microwave1: toBase64(mw) };
  return { ...c, model: COMMON_MODEL, extra: { family: FAMILY, model: FAMILY, sound: toBase64(Uint8Array.from(d)), ...same, match: hashBytes(d.slice(X.NAME)) } };
}

/** The saw, pulse, triangle... of an oscillator as an MVA algorithm: [algorithm, wave, meta]. */
function analog(o) {
  const wave = String(o.wave || 'saw');
  if (wave === 'supersaw') return [TRIPLE_SAW, 32, fromUnit(o.control1 ?? 0.4)];
  if (wave === 'sine') return [FOLD, 0, 0];
  if (/^triangle/.test(wave)) return [VARYWAVE, 63, 64];
  if (/^(square|pulse)/.test(wave)) return [VARYWAVE, 32, Math.round(64 * (wave === 'square' && !num(o.pulseWidth) ? 1 : o.pulseWidth ?? 0.5))];
  return [VARYWAVE, 0, 64];
}

export function soundFromCommon(c, base) {
  const r = emptyReport();
  const { family, sound } = c?.extra ?? {};
  if (family === FAMILY && sound) { r.mapped.push('the whole sound (the same instrument)'); return { data: X.cleanSound(fromBase64(sound)), report: r }; }
  const start = base?.length === X.SOUND ? base : X.initSound();
  if (family === MICROWAVE1 && sound) {
    r.mapped.push('the sound (a Microwave\'s, value by value)');
    if (fromBase64(sound)[147]) r.dropped.push('Temperament');
    return { data: soundFromMicrowave1(fromBase64(sound)), report: r };
  }
  // through the Microwave's translator, which knows the same oscillators, envelopes, LFOs and modulations; then what the M has beyond it
  const m0 = soundToMicrowave1(start).data;
  const oscs = (c?.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise').slice(0, 2);
  const own = oscs.map((o) => (String(o.wave).startsWith('rom:') ? tableNamed(o.wave.slice(4)) : -1));
  const plain = oscs.length > 0 && oscs.every((o) => !String(o.wave || 'saw').startsWith('rom:'));
  const mva = plain && oscs.some((o) => /^(supersaw|sine|triangle-mod|pulse)$/.test(o.wave) || (num(o.pulseWidth) && o.wave === 'square' && o.pulseWidth !== 1));
  const osc = (c?.osc || []).map((o) => { const k = oscs.indexOf(o); return k < 0 || !(mva || own[k] >= 0) ? o : { ...o, wave: 'saw', pulseWidth: undefined }; });
  const { data: m, report } = microwave.soundFromCommon({ ...c, ...(c?.osc ? { osc } : {}), extra: undefined }, m0);
  const [before, after] = [m0, m].map((b) => soundFromMicrowave1(b, start));
  const d = Uint8Array.from(start);
  for (let i = 0; i < X.VALUES; i++) if (get(after, i) !== get(before, i)) put(d, i, get(after, i));
  Object.assign(r, report);
  const drop = (test) => { for (const k of ['approximated', 'dropped', 'mapped']) r[k] = r[k].filter((t) => !test.test(t)); };

  if (oscs.length) {
    put(d, OSCMODE, mva ? MVA : X.CLASSIC);
    put(d, 229, 0); put(d, 216, 0); put(d, 59, 0); put(d, HSYNC, oscs[1]?.sync ? 1 : 0);
    if (oscs[1]?.sync) { drop(/sync$/); r.mapped.push('Oscillator 2 sync'); }
    oscs.forEach((o, i) => {
      const { wt, algo } = OSC[i];
      const name = `Oscillator ${i + 1}`;
      if (num(o.level)) put(d, OSC[i].level, clamp(o.level * 112, 0, 112));
      if (own[i] >= 0) {
        put(d, wt, own[i]); put(d, wt + 1, clamp((o.control1 ?? 0) * 63, 0, 63));
        drop(new RegExp(`^${name} saw$`)); r.mapped.push(`${name} wavetable ${WAVETABLES[own[i]]}`);
      } else if (mva) {
        const [a, wave, meta] = analog(o);
        put(d, algo, a); put(d, wt + 1, wave); put(d, algo + 1, meta);
        drop(new RegExp(`^${name} (saw|pulse width)$`)); r.mapped.push(`${name} ${o.wave || 'saw'} (MVA mode)`);
      }
    });
    if (c.mix?.ring) { put(d, 59, clamp((num(c.mix.ring) ? c.mix.ring : 0.5) * 112, 0, 112)); if (!c.mix.crossMod) drop(/^Cross modulation \/ ring$/); r.mapped.push('Ring modulation'); }
  }
  const v = c?.voice || {};
  if (v.mode) {
    drop(/→ polyphonic/);
    put(d, 201, v.mode === 'legato' ? 2 : v.mode === 'poly' ? 0 : 1);
    (MODES.includes(v.mode) ? r.mapped : r.approximated).push(MODES.includes(v.mode) ? 'Play mode' : `${v.mode} → mono`);
  }
  if (v.portamento) put(d, 179, v.portamento.on === false || !((v.portamento.time ?? 0) > 0) ? 0 : 1);
  if (num(v.bendUp)) { for (const at of [3, 17]) put(d, at, clamp(Math.abs(v.bendUp), 0, 48)); if (Math.abs(v.bendUp) <= 48 && (!num(v.bendDown) || Math.abs(v.bendDown) === Math.abs(v.bendUp))) { drop(/^Bend range/); r.mapped.push('Bend range'); } }
  const f = c?.filter;
  if (f?.type || f?.slope) {
    const slope = f.slope && f.slope <= 12 ? 12 : 24;
    const type = Object.keys(DIGITAL).find((k) => DIGITAL[k][0] === (f.type ?? 'lpf') && DIGITAL[k][1] === slope);
    put(d, 70, 0);
    if (type !== undefined && type !== '4') { // not the analog 24 dB low pass: the digital filter instead, and the analog one open
      for (const [vcf, dvcf] of VCF_TO_DIGITAL) put(d, dvcf, get(d, vcf));
      for (const [at, x] of [[70, 1], [27, Number(type)], [69, 127], [71, 0], [72, 0], [73, 0], [74, 0], [77, 0], [79, 0]]) put(d, at, x);
      drop(/→ low pass$|dB slope →/);
      r.mapped.push(`Filter ${f.type ?? 'lpf'} ${slope} dB (the digital filter)`);
    }
  }
  return { data: X.cleanSound(d), report: tidy(r) };
}

// ------------------------------------------------------------------ multi: the words of a part
const [ON, CHANNEL, BANK, SOUND, LOW, HIGH, VLOW, VHIGH, , TRANSPOSE, DETUNE, , LEVEL, PAN] = Array.from({ length: 14 }, (_, k) => k);
export function multiToCommon(d) {
  const parts = Array.from({ length: X.PARTS }, (_, p) => {
    const w = (k) => X.wordAt(d, X.partAt(p, k));
    return {
      on: !!w(ON), channel: w(CHANNEL) - 1, bank: X.bankLabel(w(BANK)), program: w(SOUND) - 1, low: w(LOW), high: w(HIGH) === 108 ? 127 : w(HIGH), velLow: w(VLOW), velHigh: w(VHIGH),
      transpose: w(TRANSPOSE), fine: w(DETUNE), level: w(LEVEL) / 127, pan: w(PAN) / 64,
    };
  });
  return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, extra: { family: FAMILY, model: FAMILY, multi: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(X.NAME)) } };
}
export function multiFromCommon(c, base) {
  const r = emptyReport();
  const { family, multi } = c?.extra ?? {};
  if (family === FAMILY && multi) { r.mapped.push('the whole multi (the same instrument)'); return { data: X.cleanMulti(fromBase64(multi)), report: r }; }
  const d = Uint8Array.from(base?.length === X.MULTI ? base : X.initMulti());
  const parts = (c?.parts || []).filter((p) => p && p.on !== false);
  if (parts.length > X.PARTS) r.dropped.push(`${parts.length - X.PARTS} part(s) beyond the four`);
  if (parts.length) for (let i = 0; i < X.PARTS; i++) X.putWord(d, X.partAt(i, ON), i < parts.length ? 1 : 0);
  parts.slice(0, X.PARTS).forEach((p, i) => {
    const w = (k, v, lo, hi) => X.putWord(d, X.partAt(i, k), clamp(v, lo, hi));
    if (Number.isInteger(p.channel)) w(CHANNEL, p.channel + 1, 1, 16);
    w(LOW, p.low ?? 1, 1, 108); w(HIGH, p.high ?? 108, 1, 108); w(VLOW, p.velLow ?? 1, 1, 127); w(VHIGH, p.velHigh ?? 127, 1, 127);
    if (num(p.transpose)) { w(TRANSPOSE, p.transpose, -24, 24); if (Math.abs(p.transpose) > 24) r.approximated.push(`Part ${i + 1} transpose → 24 semitones`); }
    if (num(p.fine)) w(DETUNE, p.fine, -64, 63);
    if (num(p.level)) w(LEVEL, p.level * 127, 0, 127);
    if (num(p.pan)) w(PAN, p.pan * 64, -64, 63);
  });
  if (parts.length) { r.mapped.push('Parts: channel, key and velocity range, transpose, detune, volume, pan'); r.approximated.push('Sounds left to choose (another instrument\'s program numbers do not apply)'); }
  if (c?.effects && Object.keys(c.effects).length) r.dropped.push('Effects (the M has none)');
  return { data: X.cleanMulti(d), report: tidy(r) };
}
