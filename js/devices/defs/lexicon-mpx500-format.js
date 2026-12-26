// Lexicon MPX 500 (OS 1.04, 2.02) and MPX 100 (OS 1.12): messages, dumps and value texts. No UI here.
// F0 06 <14h MPX 500 | 0Eh MPX 100> <device ID: the MIDI channel - 1, or 7F> <class> <bytes as two nibbles, the low one first> F7
// Classes: 01 value at a path of the parameter tree, 06 request, 0D settings, 0E user programs, 0F current program.
// Read from the OS images and checked by running them (tools/lexicon/mpx500). Notes: docs/devices/lexicon-mpx500.md.
import { PARAMS, ALGS, MAPS, PRESETS500, PRESETS104, PRESETS100, DECAY, TEXTS } from './lexicon-mpx500-data.js';

export { PARAMS, ALGS, MAPS, PRESETS500, PRESETS104, PRESETS100 };
export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const w16 = (v) => [v & 255, (v >> 8) & 255];
const sumOf = (a) => a.reduce((s, v) => s + v, 0) & 255;
const text = (a) => { const z = a.indexOf(0); return String.fromCharCode(...(z < 0 ? a : a.slice(0, z))); };

// ------------------------------------------------------------------ messages
export const CLS = { value: 1, text: 2, request: 6, memory: 0x10, system: 0x0d, bank: 0x0e, current: 0x0f, draft: 0x7d };
export const message = (P, dev, cls, bytes) => [0xf0, 0x06, P, dev & 0x7f, cls, ...bytes.flatMap((v) => [v & 15, (v >> 4) & 15]), 0xf7];
const pathBytes = (p) => [...w16(p.length), ...p.flatMap(w16)];
export const setValue = (P, dev, path, v, size = 1) => message(P, dev, CLS.value, [...w16(size), ...w16(v).slice(0, size), ...pathBytes(path)]);
export const askValue = (P, dev, path) => message(P, dev, CLS.request, [CLS.value, ...pathBytes(path)]);
export const askDump = (P, dev, cls) => message(P, dev, CLS.request, [cls, 0, 0]);
/** {dev, cls, bytes} of a message of this product, else null. */
export function parse(P, raw) {
  if (!raw || raw.length < 6 || raw[0] !== 0xf0 || raw[1] !== 6 || raw[2] !== P || raw[raw.length - 1] !== 0xf7) return null;
  const bytes = [];
  for (let i = 5; i + 1 < raw.length - 1; i += 2) { if (raw[i] > 15 || raw[i + 1] > 15) return null; bytes.push(raw[i] | (raw[i + 1] << 4)); }
  if ((raw.length - 6) & 1) return null;
  return { dev: raw[3], cls: raw[4], bytes };
}
/** {path, size, value} of the bytes of a value message, or null. */
export function valueOf(b) {
  const size = b[0] | (b[1] << 8), n = b[2 + size] | (b[3 + size] << 8);
  if (size < 1 || size > 2 || n > 6 || b.length !== 4 + size + 2 * n) return null;
  return { size, value: b[2] | (size > 1 ? b[3] << 8 : 0), path: range(n).map((i) => b[4 + size + 2 * i] | (b[5 + size + 2 * i] << 8)) };
}

// ------------------------------------------------------------------ algorithms and parameters
export const ALG_NAMES = ['Plate', 'Chamber', 'Inverse', 'Ambience', 'Delay and chorus / flange / detune', 'Delay and pitch / rotary / tremolo', 'Chorus and reverb', 'Pitch and reverb', 'Reverb and delay / flange / detune'];
/** Per algorithm of two effects: the first of the pair, and the choices for the other. */
export const PAIRS = { 4: ['Delay', ['Chorus', 'Flange', 'Detune']], 5: ['Delay', ['Pitch', 'Rotary', 'Tremolo']], 6: ['Chorus', ['Reverb']], 7: ['Pitch', ['Reverb']], 8: ['Reverb', ['Delay', 'Flange', 'Detune']] };
export const ROUTES = ['One after the other', 'Side by side', 'Left / right, mono', 'Left / right, stereo'];
const run = ([a, b]) => range(b - a + 1, a);
/** The numbers of the parameters of an algorithm, in the order of the dump. */
export const idsOf = (alg, fx) => (alg < 4 ? run(ALGS[alg][0]) : [...run(ALGS[alg][0]), ...run(ALGS[alg][1]), ...run(ALGS[alg][2 + clamp(fx >> 1, 0, ALGS[alg].length - 3)])]);
/** Where a parameter sits: {alg, part (0 common, 1 first effect, 2 other), kind, at (its place in the dump), path}. */
export const PLACE = [null];
ALGS.forEach((parts, alg) => parts.forEach((r, part) => run(r).forEach((id, i) => {
  const second = part >= 2, before = alg < 4 ? 0 : part ? ALGS[alg][0][1] - ALGS[alg][0][0] + 1 + (second ? ALGS[alg][1][1] - ALGS[alg][1][0] + 1 : 0) : 0;
  PLACE[id] = { alg, part, kind: second ? part - 2 : null, at: before + i, path: alg < 4 ? [4, alg, i] : !second ? [4, alg, part, i] : alg === 6 || alg === 7 ? [4, alg, 2, i] : [4, alg, 2, part - 2, i] };
})));
const SIZE_OF = Object.fromEntries(PARAMS.flatMap((p, id) => (p && p[1] === 'Size' ? [[`${PLACE[id].alg}`, id]] : [])));
const MONO_IDS = PARAMS.flatMap((p, id) => (p && p[1] === 'Mono Path' ? [id] : []));
/** Parameters that are not in PARAMS: the front of the unit and the compressor. */
export const EXTRA = { 330: ['Adjust', 127], 331: ['Level / balance', 100], 332: ['Mix', 100], 479: ['Compressor ratio', 5], 480: ['Compressor threshold', 32], 481: ['Compressor attack', 5], 482: ['Compressor release', 6] };
export const RATIO = ['1:1 (off)', '2:1', '3:1', '4:1', '5:1', '10:1'], CTIME = ['4 ms', '8 ms', '16 ms', '30 ms', '60 ms', '125 ms', '250 ms'];
export const infoOf = (id, h100) => { const p = PARAMS[id]; if (!p) return null; const own = h100 && p[5]; return { label: p[0], name: p[1], type: own ? own[0] : p[2], max: own ? own[1] : p[3], beat: !!p[4] }; };
/** The highest value the unit is sent: its own programs hold more than the range in the values it does not use. */
export const capOf = (id, h100) => (/^Spare/.test(PARAMS[id][0]) ? 5500 : infoOf(id, h100).max);
const secs = (ms, n = 2) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(Math.floor(ms / 1000 * 10 ** n + 1e-6) / 10 ** n).toFixed(n)} s`); // (the unit cuts, it does not round)
/** The text of a value; size is what sizeOf gives: the Size of the same algorithm (it scales the reverb time), + MONO when its delay is mono (its taps then count in steps of 2 ms). */
export const MONO = 0x1000;
export function show(id, v, h100, size = 0) {
  if (EXTRA[id]) return id === 330 ? String(v) : id === 331 ? (h100 ? String(v) : `${v} %`) : id === 332 ? (v <= 0 ? 'Dry' : v >= 100 ? 'Wet' : `${v} %`) : id === 479 ? RATIO[v] ?? String(v) : id === 480 ? `${v - 32} dB` : CTIME[v] ?? String(v);
  const { type } = infoOf(id, h100), list = TEXTS[type];
  if (list) return list[v] ?? String(v);
  switch (type) {
    case '35': return `${(4 + v / 2).toFixed(1)} m`;
    case '39': return secs((DECAY[v] ?? 0) * (((size & 255) >> 4) + 1) / 10 * (PLACE[id].alg === 3 ? 10 : 1));
    case '4d': return secs(2 * v, 3);
    case '48': return secs(size & MONO ? 2 * v : v, 3);
    case '3b': return `${v} ms`;
    case '40': return `${140 + 5 * v} ms`;
    case '3e': return `${v > 16 ? '+' : ''}${v - 16}`;
    case '4c': return `${v > 100 ? '+' : ''}${v - 100} %`;
    case '15': return `${Math.trunc((v - 15) * 100 / 15)} %`;
    case '03': return `${v} %`;
    case '13': return `${(v / 100).toFixed(2)} Hz`;
    case '50': return `${v > 2400 ? '+' : ''}${v - 2400} cents`;
    case '04': return v ? 'On' : 'Off';
    default: return String(v);
  }
}
const number = (t) => { const m = /([+-]?[\d.]+)\s*(k?hz|ms|s|sec|m|%|db|x|cents)?/i.exec(String(t)); if (!m) return null; const n = parseFloat(m[1]), u = (m[2] ?? '').toLowerCase(); return Number.isFinite(n) ? { n: u === 'khz' || u === 's' || u === 'sec' ? n * 1000 : n, u } : null; };
/** The value whose text is nearest to a typed one, or null. */
export function read(id, t, h100, size = 0) {
  const top = EXTRA[id]?.[1] ?? infoOf(id, h100).max, s = String(t).trim().toLowerCase(), want = number(t); let best = null;
  for (let v = 0; v <= top; v++) {
    const x = show(id, v, h100, size); if (x.toLowerCase() === s) return v;
    const y = want && number(x); if (!y) continue;
    // a number without a unit counts in the unit shown there
    const k = want.u ? y.n : y.n / (y.u === 'khz' || y.u === 's' ? 1000 : 1), e = Math.abs(k - want.n); if (!best || e < best.e) best = { e, v };
  }
  return best && best.v;
}
/** Values of our own for an algorithm that the editor starts. */
const START = [[/^Bass multiply/, 4], [/^Decay$/, 40], [/^Bass crossover/, 14], [/^Decay high cut/, 36], [/^Pre-delay/, 5], [/^Reflection level|^Tap level/, 0], [/^Echo feedback/, 15], [/^Size/, 60], [/^Diffusion/, 70], [/^Spin/, 20], [/^Wander/, 60], [/^Attack|^Shape|^Spread/, 40], [/high cut$|^High cut/, 60], [/^Reverb level/, 25], [/^Decay level/, 20],
  [/^Duration/, 24], [/slope$/, 16], [/^Balance/, 50], [/feedback|^Feedback|^Resonance|resonance$/i, 100], [/^Master level|^Sustain level/, 16], [/^Master/, 100], [/^Threshold/, 127], [/^Tap time/, 0], [/^Input L to L|^Input R to R/, 100], [/^Input level|^Dry level/, 25], [/^Speed/, 60], [/^Sweep/, 12], [/^Depth/, 100], [/^Pitch/, 2400], [/^Interval/, 24], [/^Tune/, 12], [/^Optimize/, 20], [/^Rate/, 300], [/rate$/, 100], [/^(Drum|Horn) (accel|decel)/, 60], [/^(Drum|Horn) depth|^Width/, 80]];
const RATES = { 170: 90, 171: 110, 172: 0 };
export const startValue = (id, h100) => { const p = infoOf(id, h100); return Math.min(p.max, RATES[id] ?? (/^Tap level Left 1|^Tap level Right 1/.test(p.label) ? 25 : p.label === 'Balance' && PLACE[id].part ? 100 : START.find(([re]) => re.test(p.label))?.[1] ?? 0)); };

// ------------------------------------------------------------------ the current program: every setting of the sound (class 0F)
export const S = { name: 0, comp: 14, cfg: 18, map: 19, alg: 20, val: 22, adj: 126, tempo: 174, bpm: 192, adjust: 194, level: 195, mix: 196, preset: 197, input: 198, last: 199 }, SOUND = 200;
export const NAME = 12, SLOTS = 52, ADJ = 4, TPO = 6;
export const rd = (d, o) => d[o] | (d[o + 1] << 8), wr = (d, o, v) => { d[o] = v & 255; d[o + 1] = (v >> 8) & 255; };
export const getName = (d) => { let s = ''; for (let i = 0; i < NAME && d[i]; i++) s += String.fromCharCode(d[i]); return s.trimEnd(); };
export const setName = (d, t) => { for (let i = 0; i <= NAME; i++) d[i] = i < NAME && t[i] ? clamp(t.charCodeAt(i), 32, 126) : 0; return d; };
export const algOf = (d) => clamp(d[S.alg], 0, 8);
export const fxOf = (d) => (algOf(d) > 3 ? rd(d, S.val + 2) : 0);
export const idsIn = (d) => idsOf(algOf(d), fxOf(d));
export const uses = (d, id) => { const p = PLACE[id]; return p.alg === algOf(d) && (p.kind === null || p.kind === clamp(fxOf(d) >> 1, 0, ALGS[p.alg].length - 3)); };
export const valAt = (id) => S.val + 2 * PLACE[id].at;
export const monoOf = (d) => MONO_IDS.some((id) => uses(d, id) && rd(d, valAt(id)));
export const sizeOf = (d) => { const id = SIZE_OF[algOf(d)]; return (id && uses(d, id) ? rd(d, valAt(id)) & 255 : 0) | (monoOf(d) ? MONO : 0); };
/** Bank and knob map that the MPX 500 uses with an algorithm (as its own programs have it). */
const MAP_OF = {}; for (const [, alg, fx, route, cfg, map] of PRESETS500) { MAP_OF[`${alg}.${fx}.${route}`] ??= [cfg, map]; MAP_OF[`${alg}.${fx >> 1}`] ??= [cfg, map]; MAP_OF[alg] ??= [cfg, map]; }
export const fitMap = (d) => { const a = algOf(d), f = fxOf(d), r = a > 3 ? rd(d, S.val) : 0; [d[S.cfg], d[S.map]] = MAP_OF[`${a}.${f}.${r}`] ?? MAP_OF[`${a}.${f >> 1}`] ?? MAP_OF[a]; return d; };
/** Starts an algorithm with values of our own; the patches go. */
export function startAlgorithm(d, alg, fx = alg > 5 && alg < 8 ? 0 : 1, h100 = false) {
  d.fill(0, S.val, S.bpm); d[S.alg] = alg; d[S.input] ||= 12;
  for (const id of idsOf(alg, fx)) wr(d, valAt(id), startValue(id, h100));
  if (alg > 3) { wr(d, S.val, 1); wr(d, S.val + 2, fx); }
  return fitMap(d);
}
export function startSound(alg = 0, name = 'Init', h100 = false) {
  const d = new Uint8Array(SOUND); setName(d, name); wr(d, S.bpm, 1835); d[S.adjust] = 64; d[S.level] = 100; if (h100) d[S.level] = 127; d[S.mix] = 100; d.set([0, 20, 2, 3], S.comp); d[S.last] = 4;
  startAlgorithm(d, alg, undefined, h100); if (h100) { d.fill(0, 0, S.alg); d[S.mix] = d[S.last] = 0; } return d; // (the MPX 100 has no name, compressor, knob map and Mix)
}
/** The bytes of a current program -> an object, or null. os (500 only): 2 or 1, set in the result. */
export function soundFrom(b, h100) {
  const tryOne = (v2) => {
    let p = h100 ? 12 : b.indexOf(0) + 1; if (p < 1 || p > 40) return null;
    const d = new Uint8Array(SOUND); if (!h100) setName(d, text(b));
    if (v2) { d.set(b.slice(p, p + 4), S.comp); p += 4; }
    if (!h100) { d[S.cfg] = b[p++]; d[S.map] = b[p++]; }
    const alg = b[p++], n = b[p++]; if (!(alg < 9) || n > SLOTS) return null; d[S.alg] = alg;
    for (let i = 0; i < n; i++) { let v = b[p++]; if (v & 0x80) v = (v & 127) | (b[p++] << 7); wr(d, S.val + 2 * i, v); }
    if (idsIn(d).length !== n) return null;
    const na = b[p++]; if (!(na <= ADJ)) return null;
    for (let i = 0; i < na; i++) { // (the MPX 500 sends the last point before the two middle ones)
      const o = S.adj + 12 * i;
      if (h100) { d.set(b.slice(p, p + 3), o); d[o + 3] = 127; range(4).forEach((k) => { d[o + 4 + 2 * k] = b[p + 3 + k]; }); p += 7; }
      else { d.set([b[p], b[p + 2], b[p + 3], b[p + 1]], o); range(4).forEach((k) => { d[o + 4 + 2 * k] = b[p + 5 + 2 * k]; d[o + 5 + 2 * k] = b[p + 4 + 2 * k]; }); p += 12; }
    }
    const nt = h100 ? 2 : b[p++]; if (!(nt <= TPO)) return null;
    for (let i = 0; i < nt; i++, p += 3) d.set(b.slice(p, p + 3), S.tempo + 3 * i);
    d[S.bpm] = b[p++]; d[S.bpm + 1] = b[p++]; d[S.adjust] = b[p++]; d[S.level] = b[p++]; if (!h100) d[S.mix] = b[p++]; d[S.preset] = b[p++]; d[S.input] = b[p++]; if (!h100) d[S.last] = b[p++];
    if (!h100 && sumOf(b.slice(0, p)) !== b[p++]) return null;
    return p === b.length ? { data: d, os: h100 ? 1 : v2 ? 2 : 1 } : null;
  };
  return h100 ? tryOne(false) : tryOne(true) ?? tryOne(false);
}
/** An object -> the bytes of a current program for that OS. */
export function soundBytes(d, h100, os = 2) {
  const b = h100 ? [...'Program Name'].map((c) => c.charCodeAt(0)) : [...d.slice(0, NAME).filter((v) => v), 0], ids = idsIn(d);
  if (!h100 && os === 2) b.push(...d.slice(S.comp, S.comp + 4));
  if (!h100) b.push(d[S.cfg], d[S.map]);
  b.push(algOf(d), ids.length);
  for (const id of ids) { const v = Math.min(rd(d, valAt(id)), capOf(id, h100)); b.push(...(v < 128 ? [v] : [(v & 127) | 128, v >> 7])); }
  let na = ADJ; while (na && !d[S.adj + 12 * (na - 1)]) na--;
  b.push(na);
  for (let i = 0; i < na; i++) { const o = S.adj + 12 * i, v = range(4).map((k) => rd(d, o + 4 + 2 * k)); b.push(...(h100 ? [...d.slice(o, o + 3), ...v.map((x) => Math.min(x, 255))] : [d[o], d[o + 3], d[o + 1], d[o + 2], ...v.flatMap((x) => [x >> 8, x & 255])])); }
  let nt = TPO; while (nt && !d[S.tempo + 3 * (nt - 1)]) nt--;
  if (h100) nt = 2; else b.push(nt);
  b.push(...d.slice(S.tempo, S.tempo + 3 * nt), d[S.bpm], d[S.bpm + 1], d[S.adjust], d[S.level], ...(h100 ? [] : [d[S.mix]]), !h100 && os === 1 ? Math.min(d[S.preset], 239) : d[S.preset], d[S.input], ...(h100 ? [] : [d[S.last]]));
  if (!h100) b.push(sumOf(b));
  return b;
}
/** Every value within its range, so that nothing reaches the unit that its OS does not check. */
export function tidySound(d, h100) {
  const o = Uint8Array.from(d); o[S.alg] = clamp(o[S.alg], 0, 8);
  const alg = o[S.alg]; if (alg > 3) { wr(o, S.val, Math.min(rd(o, S.val), 3)); wr(o, S.val + 2, Math.min(rd(o, S.val + 2), alg === 6 || alg === 7 ? 1 : 5)); }
  const ids = idsIn(o);
  for (const id of ids) wr(o, valAt(id), Math.min(rd(o, valAt(id)), capOf(id, h100)));
  for (let i = 0; i < ADJ; i++) { const p = S.adj + 12 * i; if (o[p] > 100) o.fill(0, p, p + 12); const id = ids[o[p] - 1]; if (!o[p]) continue; const top = h100 ? 255 : id ? capOf(id, h100) : 5500; for (let k = 0; k < 4; k++) wr(o, p + 4 + 2 * k, Math.min(rd(o, p + 4 + 2 * k), top)); for (let k = 1; k < 4; k++) o[p + k] &= 127; }
  for (let i = 0; i < TPO; i++) { const p = S.tempo + 3 * i; if (o[p] > 100 || (ids[o[p] - 1] && !infoOf(ids[o[p] - 1], h100).beat) || (h100 && i > 1)) o.fill(0, p, p + 3); if (o[p]) { o[p + 1] = clamp(o[p + 1], 1, 24); o[p + 2] = clamp(o[p + 2], 1, 24); } }
  wr(o, S.bpm, clamp(rd(o, S.bpm), ...PERIOD)); o[S.adjust] &= 127; o[S.level] = Math.min(o[S.level], h100 ? 127 : 100); o[S.mix] = Math.min(o[S.mix], 100); o[S.input] = Math.min(o[S.input], 16);
  if (h100) { o.fill(0, 0, S.alg); if (o[S.preset] >= 128 && o[S.preset] < 144) o[S.preset] = 0; } else { o[S.preset] = Math.min(o[S.preset], 254); o[S.comp] = Math.min(o[S.comp], 5); o[S.comp + 1] = Math.min(o[S.comp + 1], 32); o[S.comp + 2] = Math.min(o[S.comp + 2], 5); o[S.comp + 3] = Math.min(o[S.comp + 3], 6); if (o[S.map] > 37 || o[S.cfg] > 42) fitMap(o); }
  return packPatches(o);
}

// ------------------------------------------------------------------ tempo: stored as a time; 0 would stop the unit
export const BEAT = 220200, PERIOD = [550, 5505];
export const bpmOf = (w) => clamp(Math.round(BEAT / Math.max(1, w)), 40, 400);
export const periodOf = (bpm) => clamp(Math.floor(BEAT / clamp(bpm, 40, 400)), ...PERIOD);

// ------------------------------------------------------------------ user programs: the program they come from, the knobs, the tempo
// The MPX 500's have a name and 20 knobs (OS 1.04: 16), the MPX 100's Adjust and Level.
export const R = { name: 0, src: 13, knob: 14, bpm: 54 }, RECORD = 56, KNOBS = 20;
export const USER = { 1: 30, 2: 64, h: 16 };
export const presetsOf = (h100, os = 2) => (h100 ? PRESETS100 : os === 2 ? PRESETS500 : PRESETS500.slice(0, 240).map((p, i) => PRESETS104.find(([n]) => n === i)?.[1] ?? p));
/** The entry of the preset with that number (the MPX 100 numbers 0-127 and 144-255), or undefined. */
export const presetNo = (n, h100, os = 2) => presetsOf(h100, os)[h100 && n > 143 ? n - 16 : h100 && n > 127 ? -1 : n];
export const knobIds = (rec, os = 2) => { const p = presetNo(rec[R.src], false, os); return p ? (os === 2 ? MAPS[p[5]].slice(0, KNOBS) : MAPS[p[5]].slice(0, 16).map((id) => (id > 478 ? 0 : id))) : []; }; // (OS 1.04 has no compressor)
export const knobTop = (id) => (!id ? 0 : EXTRA[id]?.[1] ?? infoOf(id, false).max);
/** The user program that the current sound would be stored as. */
export function recordOf(d, h100, os = 2) {
  const r = new Uint8Array(RECORD); r[R.src] = d[S.preset]; r[R.bpm] = d[S.bpm]; r[R.bpm + 1] = d[S.bpm + 1];
  if (h100) { wr(r, R.knob, d[S.adjust]); wr(r, R.knob + 2, d[S.level]); return r; }
  r.set(d.slice(0, 13), 0);
  const front = { 330: d[S.adjust], 331: d[S.level], 332: d[S.mix], 479: d[S.comp], 480: d[S.comp + 1], 481: d[S.comp + 2], 482: d[S.comp + 3] };
  knobIds(r, os).forEach((id, k) => wr(r, R.knob + 2 * k, front[id] ?? (id && uses(d, id) ? rd(d, valAt(id)) : 0)));
  return r;
}
export function tidyRecord(rec, h100, os = 2) {
  const r = Uint8Array.from(rec); wr(r, R.bpm, clamp(rd(r, R.bpm), ...PERIOD));
  if (h100) { r.fill(0, 0, 13); if (r[R.src] > 127 && r[R.src] < 144) r[R.src] = 0; wr(r, R.knob, Math.min(rd(r, R.knob), 127)); wr(r, R.knob + 2, Math.min(rd(r, R.knob + 2), 127)); r.fill(0, R.knob + 4, R.bpm); return r; }
  r[R.src] = Math.min(r[R.src], os === 2 ? 254 : 239); const ids = knobIds(r, os); range(KNOBS).forEach((k) => wr(r, R.knob + 2 * k, Math.min(rd(r, R.knob + 2 * k), knobTop(ids[k])))); return r;
}
/** The bytes of a user bank -> {os, group, list: [record or null]}, or null. */
export function bankFrom(b, h100) {
  if (h100) {
    if (b.length !== 92) return null;
    return { os: 1, group: 0, list: range(16).map((i) => { const [src, lvl, adj, lo, hi] = b.slice(12 + 5 * i, 17 + 5 * i), r = new Uint8Array(RECORD); r[R.src] = src; wr(r, R.knob, adj); wr(r, R.knob + 2, lvl); r[R.bpm] = lo; r[R.bpm + 1] = hi; return r; }) };
  }
  const v2 = b.length === 900; if (!v2 && b.length !== 1445) return null;
  if (sumOf(b.slice(0, -1)) !== b[b.length - 1]) return null;
  const n = v2 ? 16 : 30, len = v2 ? 56 : 48, head = v2 ? 2 : 4;
  return { os: v2 ? 2 : 1, group: v2 ? b[898] & 3 : 0, list: range(n).map((i) => { if (!((b[i >> 3] >> (i & 7)) & 1)) return null; const x = b.slice(head + len * i, head + len * (i + 1)), r = new Uint8Array(RECORD); r.set(x.slice(0, 14)); r.set(x.slice(14, len - 2), R.knob); r.set(x.slice(len - 2), R.bpm); return r; }) };
}
export function bankBytes({ os, group, list }, h100) {
  if (h100) return [...[...'Program Name'].map((c) => c.charCodeAt(0)), ...list.flatMap((r) => (r ? [r[R.src], rd(r, R.knob + 2), rd(r, R.knob), r[R.bpm], r[R.bpm + 1]] : [0, 127, 64, 43, 7]))];
  const v2 = os === 2, len = v2 ? 56 : 48, b = Array(v2 ? 2 : 4).fill(0); list.forEach((r, i) => { if (r) b[i >> 3] |= 1 << (i & 7); });
  for (const r of list) b.push(...(r ? [...r.slice(0, 14), ...r.slice(R.knob, R.knob + len - 16), r[R.bpm], r[R.bpm + 1]] : Array(len).fill(0)));
  if (v2) b.push(group); b.push(sumOf(b)); return b;
}

// ------------------------------------------------------------------ the settings (class 0D)
// [key, path, place in the dump of OS 2.02, of OS 1.04 (null: not there), highest value]
const knobRows = range(20).flatMap((k) => [[`k${k}`, [3, 5, k], 17 + k, k < 16 ? 16 + k : null, 121], [`kl${k}`, [3, 7, k], 39 + k, k < 16 ? 34 + k : null, 127], [`kh${k}`, [3, 6, k], 61 + k, k < 16 ? 52 + k : null, 127]]);
export const SYS500 = [
  ['out', [0, 0], 0, 0, 21], ['input', [0, 1], 1, 1, 3], ['clock', [0, 2], 2, 2, 2], ['digital', [0, 3], 3, 3, 1], ['mix', [0, 4], 4, 4, 1], ['bypass', [0, 5], 5, 5, 2], ['load', [0, 6], 6, 6, 1], ['tempo', [0, 7], 7, 7, 1], ['comp', [0, 14], 8, null, 1],
  ['patches', [0, 8], 9, 8, 1], ['channel', [0, 9], 10, 9, 17], ['pc', [0, 10], 11, 10, 2], ['sync', [0, 11], 12, 11, 1], ['thru', [0, 12], 13, 12, 1], ['mode', [0, 15], 14, 13, 2, [0, 13]], ['protect', [0, 13], 15, 14, 1, [0, 14]], ['auto', [2, 28], 16, 15, 1, [0, 15]],
  ...knobRows, ['tap', [3, 8, 0], 37, 32, 121], ['tapl', [3, 8, 1], 59, 50, 127], ['taph', [3, 8, 2], 81, 68, 127], ['byp', [3, 9, 0], 38, 33, 121], ['bypl', [3, 9, 1], 60, 51, 127], ['byph', [3, 9, 2], 82, 69, 127], ['bypc', [3, 10, 0], 83, 70, 127], ['tapc', [3, 10, 1], 84, 71, 127],
];
const learned = [['adj', 6, 20], ['mixk', 7, 24], ['lvl', 8, 28], ['tap', 9, 32], ['byp', 10, 36]];
export const SYS100 = [
  ['bypass', [0, 0], null, 12, 1], ['patches', [0, 1], null, 13, 1], ['load', [0, 2], null, 14, 1], ['digital', [0, 3], null, 15, 1], ['thru', [0, 4], null, 16, 1], ['pc', [0, 5], null, 17, 1], ['sync', [0, 6], null, 18, 1], ['tempo', [0, 7], null, 19, 1],
  ...learned.flatMap(([k, n, o]) => [[`${k}n`, [3, n, 0], null, o, 16], [k, [3, n, 1], null, o + 1, 119], [`${k}l`, [3, n, 2], null, o + 2, 127], [`${k}h`, [3, n, 3], null, o + 3, 127]]),
  ['channel', [3, 11, 0], null, 40, 16], ['bypc', [3, 11, 2], null, 42, 127], ['tapc', [3, 11, 3], null, 43, 127],
];
export const sysRows = (h100) => (h100 ? SYS100 : SYS500);
export const sysPath = (row, os) => (os === 1 && row[5] ? row[5] : row[1]);
export const sysThere = (row, os) => (os === 2 ? row[2] : row[3]) != null && !!sysPath(row, os);
/** The bytes of a settings dump -> {os, data (one byte per row)}, or null. */
export function systemFrom(b, h100) {
  const v2 = b.length === 86; if (h100 ? b.length !== 45 : !v2 && b.length !== 73) return null;
  if (!h100 && sumOf(b.slice(0, -1)) !== b[b.length - 1]) return null;
  return { os: v2 ? 2 : 1, data: Uint8Array.from(sysRows(h100), (r) => { const o = v2 ? r[2] : r[3]; return o == null ? 0 : b[o]; }) };
}
export function systemBytes(d, h100, os) {
  const rows = sysRows(h100), b = Array(h100 ? 45 : os === 2 ? 85 : 72).fill(0); if (h100) [...'Program Name'].forEach((c, i) => { b[i] = c.charCodeAt(0); });
  rows.forEach((r, i) => { const o = os === 2 ? r[2] : r[3]; if (o != null) b[o] = d[i]; });
  if (!h100) b.push(sumOf(b)); return b;
}
/** The settings as the unit starts after its Factory Init. */
export function startSystem(h100) {
  const val = h100 ? { thru: 1, adjh: 127, mixkh: 127, lvlh: 127, taph: 127, byph: 127 } : { out: 21, tempo: 1, comp: 1, channel: 1, thru: 1, protect: 1, auto: 1, tap: 17, byp: 18, taph: 127, byph: 127 };
  if (!h100) range(20).forEach((k) => { val[`k${k}`] = k < 16 ? k + 1 : k + 3; val[`kh${k}`] = 127; });
  return Uint8Array.from(sysRows(h100), (r) => val[r[0]] ?? 0);
}

// ------------------------------------------------------------------ messages that harm the unit
/** Bytes a value has at a path, and the highest the OS takes, or null: not a value we know. */
export function ruleOf(path, h100, os = 2) {
  const [a, b, c] = path, row = sysRows(h100).find((r) => sysPath(r, os)?.join() === path.join());
  if (row) return [1, row[4]];
  if (a === 4) { const id = PLACE.findIndex((p) => p?.path.join() === path.join()); return id > 0 ? [2, capOf(id, h100)] : null; }
  if (h100) {
    if (a === 0) return { 8: [2, PERIOD[1], PERIOD[0]], 9: [1, 9], 10: [2, 255], 11: [1, 127], 12: [1, 127] }[b] ?? null;
    if (a === 1) return b === 3 ? [1, 15] : b < 3 ? [1, 1] : null;
    if (a === 2) return b === 0 ? [1, 16] : b < 7 ? [1, 255] : null;
    if (a === 3) return b < 4 ? (c === 0 ? [2, 100] : c < 7 ? [1, 255] : null) : b < 6 ? (c === 0 ? [2, 100] : [1, 24]) : b === 11 ? [1, 15] : null;
    return null;
  }
  if (a === 0) return { 16: [2, 400, 40], 17: [1, 9], 18: [1, 27], 19: [2, os === 2 ? 254 : 239], 20: [1, 127], 21: [1, 127], ...(os === 2 ? { 22: [1, 42], 23: [1, 37], 24: [1, 5], 25: [1, 32], 26: [1, 5], 27: [1, 6] } : {}) }[b] ?? null;
  if (a === 1) return b === 0 ? [1, 3] : b < 3 ? [1, 1] : b === 5 ? [1, os === 2 ? 63 : 29] : null;
  if (a === 2) return b < (os === 2 ? 20 : 16) ? [2, 5500] : b < 29 ? [1, 255] : null;
  if (a === 3) return b < 4 ? (c < 4 ? [1, 127] : c < 8 ? [2, 5500] : null) : b === 4 ? [1, 100] : b === 10 ? [1, 99] : null;
  return null;
}
/** Why a message must not go to the unit, or null. */
export function harmful(P, raw, h100, os) {
  if (!raw || raw[0] !== 0xf0 || raw[1] !== 6 || raw[2] !== P) return null;
  const m = parse(P, raw); if (!m) return 'A damaged message: the unit does not check these.';
  const b = m.bytes;
  if (m.cls === CLS.draft) return 'The program was not put into the bank of the unit first.';
  if (m.cls === CLS.memory) return 'It writes into the memory of the unit.';
  if (m.cls === CLS.request) return b[0] === CLS.text || b[0] === 4 ? 'A request for a text can stop the unit until it is switched off.' : b[0] === CLS.memory ? 'It reads the memory of the unit.' : null;
  if (m.cls === CLS.value) {
    const v = valueOf(b); if (!v) return 'A value message of a wrong length can stop the unit until it is switched off.';
    if (v.path[0] === 1 && v.path[1] === (h100 ? 4 : 3)) return h100 ? 'It resets the unit to the factory settings.' : 'It erases all user programs.';
    if (v.path[0] === 1 && v.path[1] === 4) return 'It resets the unit to the factory settings.';
    const r = ruleOf(v.path, h100, os); if (!r) return 'The unit has no such value.';
    if (r[0] !== v.size) return 'A value of a wrong size can stop the unit until it is switched off.';
    if (v.value > r[1] || v.value < (r[2] ?? 0)) return 'The value is out of its range: that can stop the unit until it is switched off.';
    return null;
  }
  if (m.cls === CLS.current) { const s = soundFrom(b, h100); if (!s) return 'A damaged program.'; const t = tidySound(s.data, h100); return rd(t, S.bpm) !== rd(s.data, S.bpm) && !rd(s.data, S.bpm) ? 'A program without a tempo can stop the unit.' : null; }
  if (m.cls === CLS.bank) return bankFrom(b, h100) ? null : 'A damaged bank.';
  if (m.cls === CLS.system) return systemFrom(b, h100) ? null : 'Damaged settings.';
  return null;
}

// ------------------------------------------------------------------ what the unit does with its patches (measured on the three OSs)
/** The Adjust knob was moved: each destination gets its value on the line between the four points. The MPX 500 scales the knob to
 *  its number of steps; it rounds the slope, so its value can be a few steps from this one. */
export function applyAdjust(d, h100) {
  const ids = idsIn(d);
  for (let i = 0; i < ADJ; i++) {
    const o = S.adj + 12 * i, id = ids[d[o] - 1]; if (!d[o] || !id) continue;
    const a = Math.trunc(d[S.adjust] * d[o + 3] / 127), x = [0, d[o + 1], d[o + 2], d[o + 3]], top = infoOf(id, h100).max, y = range(4).map((k) => rd(d, o + 4 + 2 * k)); let v = y[3];
    for (let k = 0; k < 3; k++) if (a <= x[k + 1] && x[k + 1] !== x[k]) { v = a === x[k + 1] ? y[k + 1] : y[k] + (y[k + 1] - y[k]) * (a - x[k]) / (x[k + 1] - x[k]); break; }
    wr(d, valAt(id), clamp(h100 ? (v === 255 && (a === 0 || a === 127) ? top : Math.ceil(v * top / 256 - 0.5)) : Math.floor(v), 0, capOf(id, h100)));
  }
  return d;
}
/** The unit keeps its patches without gaps: the ones after an empty place move up. Tempo patches must be in the order of their settings: it does not find one after a later setting. */
export function packPatches(d) {
  for (const [at, n, size] of [[S.adj, ADJ, 12], [S.tempo, TPO, 3]]) { const l = range(n).map((i) => d.slice(at + size * i, at + size * (i + 1))).filter((x) => x[0]); if (at === S.tempo) l.sort((a, b) => a[0] - b[0]); d.fill(0, at, at + n * size); l.forEach((x, i) => d.set(x, at + size * i)); }
  return d;
}
/** Rates that follow the tempo: value = K * echoes / (beats * tempo time). */
const rateK = (id) => (PARAMS[id][1] === 'Speed' ? 4110400 : PARAMS[id][1] === 'Rate' ? 360900 : 425720);
/** The tempo or a tempo patch changed: a time gets its part of the beats, halved until it fits; a rate the same way. */
export function applyTempo(d, h100) {
  const ids = idsIn(d), w = rd(d, S.bpm);
  for (let i = 0; i < (h100 ? 2 : TPO); i++) {
    const o = S.tempo + 3 * i, id = ids[d[o] - 1]; if (!d[o] || !id) continue; const p = infoOf(id, h100), n = Math.max(1, d[o + 1]), beats = Math.max(1, d[o + 2]);
    let v = p.type === '01' || p.type === '13' ? rateK(id) * n / (beats * w) : w / 3.67 * beats / n / (p.type === '4d' || monoOf(d) ? 2 : 1);
    while (v > p.max) v /= 2; wr(d, valAt(id), Math.floor(v));
  }
  return d;
}
