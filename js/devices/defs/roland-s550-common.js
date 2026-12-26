// The Roland S-550 (1987, System 1.13): a sampler with 32 patches, 64 tones and 12-bit samples, eight parts and 16 voices. Read from its
// own program, run in an emulator (tools/roland/s550); no unit was connected. Its records: roland-s550-data.js; docs/devices/roland-s550.md.
// The S-50 has the same messages and tones (roland-s50.js): D below is the data module of the model, M its texts, pages and samples.
//
//   F0 41 dev 1E 11 / 12 a a a a ...   RQ1 / DT1. dev = Device ID less 1. Bytes go as two nibbles: addresses and sizes are 2 x the place.
//   40 WSD, 41 RQD, 42 DAT, 43 ACK, 45 EOD, 4E ERR, 4F RJC: the same places with an answer to each message; the sound goes in with them.
//
// Found in its program, and allowed for here:
//   - there is no edit buffer: a DT1 changes the memory itself, at once, and the page on its screen is drawn again;
//   - that takes up to 40 ms after a DT1, and what comes in the meantime is lost on some pages: GAP;
//   - the engine keeps a copy of the patch of a part. A DT1 to the part or to the key mode of the patch does not reach it; a program
//     change does. syncPart() gives the part a free channel for the time of one;
//   - it does not answer on its page Sampling, nor to an identity request, and sends nothing when its panel changes a setting (but it
//     sends the keys of its panel, and takes them: the Panel page);
//   - its free memory is worked out from the tones, so a tone and its words over MIDI are a new sample;
//   - a DT1 to 7F 7F 7F 7F opens its ROM monitor, and places from 10000 to FFFFF are its program: never sent.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { addrToInt, checksum } from '../../core/midi/roland.js';
import { charRange } from '../generic/namefield.js';
import { hashBytes, paramIO, clamp, tidy } from './translate-helpers.js';
import { waveCard, sleep } from './akai-sampler-common.js';
import * as S550 from './roland-s550-data.js';
import { addrBytes } from './roland-s550-wav.js';

const { range } = S550;
export const DEV = 0, PACK = 64;
export const same = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);
export const devOf = (ctx) => (ctx?.deviceId ?? DEV) & 31;
const states = new WeakMap(), none = {};
export const stateOf = (x) => { const key = x?.loadedKeys ?? x?.loaded ?? x ?? none; if (!states.has(key)) states.set(key, { held: {} }); return states.get(key); };

// ------------------------------------------------------------------ messages
export function protocol(D) {
const { REGION, MIDI, X, MODEL, ADDR, KEYPAD } = D, BODY = 5 + ADDR;
const frame = (dev, cmd, at, body) => { const b = [...addrBytes(2 * at, ADDR), ...body]; return Uint8Array.from([0xf0, 0x41, dev, MODEL[0], cmd, ...b, checksum(b), 0xf7]); };
const nibbles = (d) => { const o = new Uint8Array(2 * d.length); d.forEach((v, i) => { o[2 * i] = v >> 4; o[2 * i + 1] = v & 15; }); return o; };
const askMsg = (dev, at, size) => frame(dev, 0x11, at, addrBytes(2 * size, ADDR));
/** Memory from `at`, 64 bytes a message. */
function putMsgs(dev, at, data) { const out = []; for (let i = 0; i < data.length; i += PACK) out.push(frame(dev, 0x12, at + i, nibbles(data.subarray(i, i + PACK)))); return out; }
const isUnit = (b) => b[0] === 0xf0 && b[1] === 0x41 && b[3] === MODEL[0] && (b[4] === 0x43 || b[4] === 0x45 || b[4] >= 0x4e || (b.length > 10 && checksum(b.slice(5, -1)) === 0));
const addrOf = (b) => addrToInt(Array.from(b.slice(5, BODY)));
/** A DT1 of settings: { at, data }, or null. */
function dataOf(b) {
  if (!isUnit(b) || b[4] !== 0x12) return null; const a = addrOf(b), n = b.slice(BODY, -2); if (a & 1 || a >= 2 * D.WAVE || n.length & 1 || !n.length || n.some((v) => v > 15)) return null;
  return { at: a / 2, data: Uint8Array.from({ length: n.length / 2 }, (_, i) => (n[2 * i] << 4) | n[2 * i + 1]) };
}
const placeOf = (at) => { for (const [key, r] of Object.entries(REGION)) if (at >= r.at && at < r.at + r.size * r.count) return { key, i: Math.floor((at - r.at) / r.size), off: (at - r.at) % r.size }; return null; };
const mapAt = (key, i, o = 0) => REGION[key].at + i * REGION[key].size + o;
/** The play settings without the two of its SysEx (Exclusive, Device ID): a message that turned them would be the last one it takes. */
const objectMsgs = (dev, key, i, d) => (key === 'play' ? [...putMsgs(dev, mapAt('play', 0), d.subarray(0, MIDI + X.on)), ...putMsgs(dev, mapAt('play', 0, MIDI + X.device + 1), d.subarray(MIDI + X.device + 1))] : putMsgs(dev, mapAt(key, i), d));
/** What data messages hold together: read(at, size) -> bytes, or null when some did not come. holes: bytes that may be missing, and get this value. */
function gather(msgs) {
  const mem = new Map(); for (const m of msgs) { const x = dataOf(m); if (x) x.data.forEach((v, i) => mem.set(x.at + i, v)); }
  return (at, size, holes = null) => { const o = new Uint8Array(size); for (let i = 0; i < size; i++) { const v = mem.get(at + i) ?? holes?.(i); if (v === undefined) return null; o[i] = v; } return o; };
}
const objectFrom = (read, key, i) => read(mapAt(key, i), REGION[key].size, key === 'play' ? (o) => (o === MIDI + X.on ? 1 : o === MIDI + X.device ? 0 : undefined) : null);

/** busy: the page of the unit on which it does not take messages. */
function makeReader({ model, where, busy }) {
  const silent = (api) => new Error(`The ${model} does not answer. Set Exclusive to On and Device ID to ${devOf(api.ctx ?? api.g) + 1} on its page ${where}. If it shows the page ${busy}, press PLAY on it.`);
  async function read(api, at, size, progress = null) {
    for (let again = 0; ; again++) {
      await api.g.client?.drain?.(); const got = [];
      const answer = (_m, raw) => { const x = dataOf(raw); if (!x || x.at < at || x.at >= at + size) return false; got.push(raw); progress?.(Math.min(size, got.length * PACK)); return true; };
      try { await api.g.client.request(askMsg(devOf(api.ctx ?? api.g), at, size), { collect: answer, complete: () => { const x = dataOf(got.at(-1)); return x.at + x.data.length >= at + size; }, quiet: 1500, timeout: 3000 }); } catch (e) { if (e?.cancelled) throw e; if (!got.length && again) throw silent(api); }
      const d = got.length && gather(got)(at, size); if (d) return d; if (again) throw new Error(`The answer of the ${model} was not complete. Read it again.`);
    }
  }
  return { read, silent, object: (api, key, i) => read(api, mapAt(key, i), REGION[key].size) };
}
return { askMsg, putMsgs, isUnit, addrOf, dataOf, placeOf, mapAt, objectMsgs, gather, objectFrom, makeReader };
}
export const { askMsg, putMsgs, dataOf, objectMsgs } = protocol(S550);
const cap = (t) => t[0].toUpperCase() + t.slice(1);

// ------------------------------------------------------------------ Head Library
export function translators(id, D = S550) {
  const { FAMILY, PATCH, TONE, nameOf } = D, tvf = D.TONE_PARAMS.some((p) => p.key === 'tvfOn'), top = D.TONE_PARAMS.find((p) => p.key === 'aSustain').options.length - 1;
  const io = { patch: paramIO(D.PATCH_PARAMS), tone: paramIO(D.TONE_PARAMS) }, u = (d, k) => io.tone.get(d, k) / 127, s = (d, k) => io.tone.get(d, k) / 64, WAVE = `sample:${FAMILY}`, SIZE = { patch: PATCH, tone: TONE };
  const exact = (key, d) => ({ family: `${FAMILY}-${key}`, model: id, data: toBase64(d), match: hashBytes(d.subarray(D.NAMELEN[key])) });
  const back = (key, c, r, what) => { const x = c?.extra; if (x?.family !== `${FAMILY}-${key}` || !x.data) return null; const d = fromBase64(x.data); if (d.length !== SIZE[key]) return null; r.mapped.push(`the whole ${key}`); r.approximated.push(what); return { data: d, report: r }; };
  /** An envelope of eight points as attack, decay, sustain, release: the top, the way to the sustain point, its level, the way after it. */
  const env = (d, p) => {
    const sus = io.tone.get(d, `${p}Sustain`), end = io.tone.get(d, `${p}End`), L = range(8, (i) => (i >= end ? 0 : io.tone.get(d, `${p}L${i + 1}`))), t = (i) => 1 - io.tone.get(d, `${p}R${i + 1}`) / 127; let top = 0; for (let i = 1; i <= sus; i++) if (L[i] > L[top]) top = i;
    const most = (a, b) => Math.max(0, ...range(Math.max(0, b - a + 1), (i) => t(a + i))); return { attack: most(0, top), decay: most(top + 1, sus), sustain: L[top] ? L[sus] / L[top] : 1, release: most(sus + 1, end) };
  };
  function putEnv(d, p, e, set, r, what) {
    const rate = (t) => clamp(127 * (1 - (t ?? 0)), 1, 127); set(d, `${p}Sustain`, 1); set(d, `${p}End`, 2); set(d, `${p}L1`, 127); set(d, `${p}L2`, clamp((e.sustain ?? 1) * 127, 0, 127)); set(d, `${p}L3`, 0); [e.attack, e.decay, e.release].forEach((t, i) => set(d, `${p}R${i + 1}`, rate(t))); r.mapped.push(`${what} envelope`);
  }
  const tone = {
    toCommon: (d) => {
      const g = (k) => io.tone.get(d, k); if (!tvf) return { model: COMMON_MODEL, kind: 'patch', name: nameOf('tone', d), voice: { mode: 'poly' }, osc: [{ wave: WAVE, fine: clamp((g('fine') * 50) / 64, -50, 50) }], mix: { balance: -1 }, pitch: { lfo1: u(d, 'lfoPitch') }, amp: { level: u(d, 'level'), env: env(d, 'a') }, lfo: [{ wave: 'sine', rate: u(d, 'rate'), fade: u(d, 'delay') }], extra: exact('tone', d) };
      const on = g('tvfOn') === 1, dir = g('fPolarity') ? -1 : 1;
      return { model: COMMON_MODEL, kind: 'patch', name: nameOf('tone', d), voice: { mode: 'poly' }, osc: [{ wave: WAVE, coarse: g('shift'), fine: clamp((g('fine') * 50) / 64, -50, 50) }], mix: { balance: -1 }, pitch: { lfo1: u(d, 'lfoPitch') },
        filter: { type: 'lpf', cutoff: on ? u(d, 'cutoff') : 1, resonance: on ? u(d, 'resonance') : 0, keyTrack: s(d, 'fFollow'), envDepth: on ? dir * u(d, 'fDepth') : 0, lfo1: on ? u(d, 'lfoTvf') : 0, env: env(d, 'f') }, amp: { level: u(d, 'level'), lfo1: u(d, 'lfoTva'), env: env(d, 'a') },
        lfo: [{ wave: g('wave') ? 'sample-hold' : 'sine', rate: u(d, 'rate'), fade: u(d, 'delay') }], extra: exact('tone', d) };
    },
    fromCommon: (c, base) => {
      const r = emptyReport(), x = back('tone', c, r, 'its sample: the tone plays the one that is in its place'); if (x) return x;
      const d = Uint8Array.from(base?.length === TONE ? base : D.initTone()), { set } = paramIO(D.TONE_PARAMS, r), v = (k, n, what) => { if (Number.isFinite(n)) set(d, k, clamp(Math.abs(n) * 127, 0, 127), what); }, f = c.filter || {}, o = (c.osc || []).find(Boolean) || {}, l = (c.lfo || [])[0] || {};
      if (c.name) { D.putName('tone', d, c.name); r.mapped.push('name'); if (c.name.trim().length > 8) r.approximated.push('name: 8 characters'); }
      if (!tvf) {
        if (Number.isFinite(o.fine)) set(d, 'fine', clamp((o.fine * 64) / 50, -64, 63), 'fine tuning'); v('level', c.amp?.level, 'level'); v('lfoPitch', c.pitch?.lfo1, 'LFO to pitch'); if (c.amp?.env) putEnv(d, 'a', c.amp.env, set, r, 'amp'); v('rate', l.rate, 'LFO rate'); v('delay', l.fade, 'LFO delay');
        if (l.wave && l.wave !== 'sine') r.approximated.push(`LFO waveform ${l.wave} as its only one`); if (o.coarse || c.voice?.octave) r.dropped.push('coarse tuning (change Original key)'); if ((f.cutoff ?? 1) < 1 || f.resonance || f.envDepth) r.dropped.push('filter (it has none)'); r.dropped.push('the waves: the tone plays the sample that is in its place'); if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono'); if (c.effects?.modulation?.level || c.effects?.delay?.level) r.dropped.push('effects (it has none)'); return { data: d, report: tidy(r) };
      }
      if (Number.isFinite(o.coarse)) set(d, 'shift', clamp(o.coarse + 12 * (c.voice?.octave || 0), -24, 24), 'pitch shift'); if (Number.isFinite(o.fine)) set(d, 'fine', clamp((o.fine * 64) / 50, -64, 63), 'fine tuning'); v('level', c.amp?.level, 'level');
      if (f.type || Number.isFinite(f.cutoff)) { set(d, 'tvfOn', (f.cutoff ?? 1) >= 1 && !f.resonance && !f.envDepth ? 0 : 1, 'filter'); if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`); }
      v('cutoff', f.cutoff, 'cutoff'); v('resonance', f.resonance, 'resonance'); v('fDepth', f.envDepth, 'filter envelope depth'); if (Number.isFinite(f.envDepth)) set(d, 'fPolarity', f.envDepth < 0 ? 1 : 0); if (Number.isFinite(f.keyTrack)) set(d, 'fFollow', clamp(f.keyTrack * 64, -64, 63), 'filter key follow');
      v('lfoTvf', f.lfo1, 'LFO to filter'); v('lfoTva', c.amp?.lfo1, 'LFO to level'); v('lfoPitch', c.pitch?.lfo1, 'LFO to pitch'); if (c.amp?.env) putEnv(d, 'a', c.amp.env, set, r, 'amp'); if (f.env) putEnv(d, 'f', f.env, set, r, 'filter');
      if (l.wave) { const held = l.wave === 'sample-hold'; set(d, 'wave', held ? 1 : 0, 'LFO waveform'); if (!held && l.wave !== 'sine') r.approximated.push(`LFO waveform ${l.wave} as sine`); } v('rate', l.rate, 'LFO rate'); v('delay', l.fade, 'LFO delay');
      r.dropped.push('the waves: the tone plays the sample that is in its place'); if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono'); if (c.effects?.modulation?.level || c.effects?.delay?.level) r.dropped.push('effects (it has none)'); return { data: d, report: tidy(r) };
    },
  };
  const patch = {
    toCommon: (d) => { const g = (k) => io.patch.get(d, k); return { model: COMMON_MODEL, kind: 'patch', name: nameOf('patch', d), voice: { mode: g('keyMode') === 4 ? 'unison' : 'poly', octave: g('octave'), bendUp: g('bend'), bendDown: g('bend') }, osc: [{ wave: WAVE }], amp: { level: g('level') / 127 }, extra: exact('patch', d) }; },
    fromCommon: (c, base) => {
      const r = emptyReport(), x = back('patch', c, r, 'its tones by number: they have to be the ones it was made with'); if (x) return x;
      const d = Uint8Array.from(base?.length === PATCH ? base : D.initPatch()), { set } = paramIO(D.PATCH_PARAMS, r), y = c.voice || {}; if (c.name) { D.putName('patch', d, c.name); r.mapped.push('name'); if (c.name.trim().length > 12) r.approximated.push('name: 12 characters'); }
      if (Number.isFinite(c.amp?.level)) set(d, 'level', clamp(c.amp.level * 127, 0, 127), 'level'); if (Number.isFinite(y.octave)) set(d, 'octave', clamp(y.octave, -2, 2), 'octave'); if (Number.isFinite(y.bendUp)) set(d, 'bend', clamp(y.bendUp, 0, 12), 'bend range'); if (y.mode === 'unison') set(d, 'keyMode', 4, 'unison'); else if (y.mode && y.mode !== 'poly') r.dropped.push('mono');
      r.dropped.push('the sound itself: filter, envelopes and samples are in a tone (use the Tone page)'); return { data: d, report: tidy(r) };
    },
  };
  return { patch, tone };
}

// ------------------------------------------------------------------ demo mode: answers as its program does
export function simulator(dev = DEV, D = S550) {
  const { REGION, PATCHES, TONES, PARTS, PATCH, TONE, F, X, MIDI, MODEL, ADDR, KEYPAD, PROGRAMS } = D, { isUnit, addrOf, placeOf } = protocol(D), intToAddr = (v) => addrBytes(v, ADDR), BODY = 5 + ADDR;
  const mem = new Uint8Array(KEYPAD + 4), wave = new Uint16Array(2 * D.BLOCKS.length * D.BANK), msg = (cmd, a, d) => { const b = [...a, ...d]; return Uint8Array.from([0xf0, 0x41, dev, MODEL[0], cmd, ...b, ...(b.length ? [checksum(b)] : []), 0xf7]); }; let into = null, last = -1;
  for (let i = 0; i < PATCHES; i++) mem.set(D.initPatch('', D.blockOf('patch', i)), REGION.patch.at + i * PATCH); for (let i = 0; i < TONES; i++) mem.set(D.initTone('', i), REGION.tone.at + i * TONE); const play = D.initPlay(); play[MIDI + X.on] = 1; D.putText(play, F.label, Math.min(12, D.LABEL), 'DEMO SOUNDS'); mem.set(play, REGION.play.at);
  [['LO TONE', 300, 20000], ['HI TONE', 75, 9000], ['NOISE', 0, 6000]].forEach(([n, period, words], i) => {
    const top = i ? i + 1 : 0, loop = period ? { start: words - 10 * period, end: words - 1 } : null, d = D.toneFor(n, i, { bank: 0, top, words, loop }); let r = 1; mem.set(d, REGION.tone.at + i * TONE);
    for (let k = 0; k < words; k++) { r = (r * 1103515245 + 12345) & 0x7fffffff; wave[top * D.SEGMENT + k] = Math.round((period ? 1300 * (Math.sin((2 * Math.PI * k) / period) + 0.4 * Math.sin((4 * Math.PI * k) / period)) : ((r >> 12) % 3000) - 1500) * (period ? 0.6 + 0.4 * Math.exp(-k / 3000) : Math.exp(-k / 1200))) & 0xfff; }
    const p = D.initPatch(`DEMO ${n}`); p.fill(i, D.FIRST, D.FIRST + D.KEYS); mem.set(p, REGION.patch.at + i * PATCH);
  });
  const ok = (a, n) => !(a & 1 || n & 1) && (a >= 2 * D.WAVE ? a / 2 + n / 2 <= D.WAVE + wave.length : !!placeOf(a / 2) && a / 2 + n / 2 <= KEYPAD), get = (a) => { if (a >= 2 * D.WAVE) { const w = wave[(a >> 1) - D.WAVE]; return a & 1 ? (w & 31) << 2 : w >> 5; } const v = mem[a >> 1]; return a & 1 ? v & 15 : v >> 4; };
  const put = (a, l) => { l.forEach((v, i) => { const q = a + i; if (q >= 2 * D.WAVE) { const p = (q >> 1) - D.WAVE; wave[p] = q & 1 ? (wave[p] & 0xfe0) | (v >> 2) : (wave[p] & 31) | (v << 5); } else mem[q >> 1] = q & 1 ? (mem[q >> 1] & 0xf0) | v : (mem[q >> 1] & 15) | (v << 4); }); };
  return { mem, wave, get last() { return last; }, handle(b) {
    if ((b[0] & 0xf0) === 0xc0) { const at = REGION.play.at, ch = b[0] & 15, p = range(PATCHES, (i) => i).find((i) => mem[at + PROGRAMS + i] === b[1]); if (p !== undefined) for (let i = 0; i < PARTS; i++) if (mem[at + F.channel + i] === ch && mem[at + MIDI + X.program + i]) mem[at + F.patch + i] = p; return []; }
    if (!isUnit(b) || b[2] !== dev) return isUnit(b) || b[3] !== MODEL[0] ? [] : [msg(0x4f, [], [])]; const cmd = b[4];
    if (cmd === 0x43 || cmd >= 0x4e) return []; if (cmd === 0x45) { into = null; return [msg(0x43, [], [])]; }
    const a = addrOf(b), body = Array.from(b.slice(BODY, -2));
    if (a >> 1 >= KEYPAD && a >> 1 < KEYPAD + 4) { if (D.LIVE) { if (cmd === 0x12) last = [(a >> 1) - KEYPAD, (body[0] << 4) | body[1]]; return []; } if (cmd === 0x12) { last = (body[0] << 4) | body[1]; if (last >= 0x88 && last <= 0x8d) mem[KEYPAD + 2] = last - 0x88; return []; } return [msg(0x12, b.slice(5, BODY), [0, mem[KEYPAD + 2]])]; }
    if (cmd === 0x12) { if (ok(a, body.length)) put(a, body); return []; } if (cmd === 0x42) { if (!into) return [msg(0x4f, [], [])]; put(a, body); return [msg(0x43, [], [])]; }
    const n = addrToInt(body); if (!ok(a, n)) return [msg(0x4f, [], [])]; if (cmd === 0x40) { into = [a, n]; return [msg(0x43, [], [])]; } if (cmd !== 0x11) return [];
    return range(Math.ceil(n / 128), (k) => msg(0x12, intToAddr(a + 128 * k), range(Math.min(128, n - 128 * k), (i) => get(a + 128 * k + i))));
  } };
}

// ------------------------------------------------------------------ the definition
export function makeDef(M) {
  const { D, id, model } = M, { REGION, PATCHES, TONES, PARTS, PLAY, F, X, MIDI, MODEL, GAP, KEYPAD, BLOCKS, LETTERS, LIVE, PROGRAMS, nameOf, isEmpty, numberOf, slotOf } = D, { askMsg, putMsgs, isUnit, addrOf, dataOf, placeOf, mapAt, objectMsgs, gather, objectFrom, makeReader } = protocol(D), COUNTS = { patch: PATCHES, tone: TONES };
  const cur = { play: 0, patch: 0, tone: 0 }, R = makeReader(M), tr = translators(id, D), INIT = { patch: () => D.initPatch('INIT PATCH', D.blockOf('patch', cur.patch)), tone: () => D.initTone('INIT', cur.tone) };
  const keep = (x, key, i, d) => { stateOf(x).held[key] = { i, d: Uint8Array.from(d) }; return d; }, heldPlay = (ctx) => stateOf(ctx).held.play?.d ?? null, one = (ctx, at, ...v) => putMsgs(devOf(ctx), REGION.play.at + at, Uint8Array.from(v));
  const placesOf = (p) => p.places ?? [[p.offset, 1]];
  /** The messages for bytes that changed: only while the page shows what the unit holds. at: [[place, length]]. */
  function live(ctx, key, d, at, i = cur[key]) {
    const h = stateOf(ctx).held[key]; if (!h || h.i !== i) return []; const next = Uint8Array.from(h.d); for (const [o, n] of at) next.set(d.subarray(o, o + n), o); if (!same(next, d)) return []; h.d = next; return at.flatMap(([o, n]) => putMsgs(devOf(ctx), mapAt(key, i, o), d.subarray(o, o + n)));
  }
  /**
   * Part i plays patch p, for the engine too (see the top): on a channel that no part uses, with Program change on, a program change; then
   * all as it was. The S-50 reads its settings as it plays (LIVE): there the number is enough. A part without voices (voice allocation) takes no program change: it gets the number alone, and again when it has voices. p's number must be the first of its value in the list of programs: else it gets an unused one for the time.
   */
  function syncPart(ctx, i, p) {
    const d = heldPlay(ctx); if (!d) return []; if (LIVE) { d[F.patch + i] = p; if (ctx?.data?.play) ctx.data.play[F.patch + i] = p; return one(ctx, F.patch + i, p); } const used = new Set(d.subarray(F.channel, F.channel + PARTS)), free = range(16).find((c) => !used.has(c)), map = d.subarray(PROGRAMS, PROGRAMS + PATCHES), own = map.indexOf(map[p]) === p, n = own ? map[p] : range(128).find((v) => !map.includes(v)), on = d[MIDI + X.program + i], shown = ctx?.data?.play; d[F.patch + i] = p; if (shown) shown[F.patch + i] = p; if (i >= D.partsOf(d)) return one(ctx, F.patch + i, p);
    return [...(own ? [] : one(ctx, PROGRAMS + p, n)), ...(on ? [] : one(ctx, MIDI + X.program + i, 1)), ...one(ctx, F.channel + i, free), Uint8Array.of(0xc0 | free, n), ...one(ctx, F.channel + i, d[F.channel + i]), ...(on ? [] : one(ctx, MIDI + X.program + i, 0)), ...(own ? [] : one(ctx, PROGRAMS + p, map[p]))];
  }
  const allSent = (l) => Object.assign(l, { sendKey: null });
  /** The parts that play patch p take it again. */
  const again = (ctx, p) => { const d = LIVE ? null : heldPlay(ctx); return d ? range(PARTS).filter((i) => i < D.partsOf(d) && d[F.patch + i] === p).flatMap((i) => syncPart(ctx, i, p)) : []; };
  const whole = (ctx, key, i, d) => {
    const before = stateOf(ctx).held[key], was = before?.i === i ? before.d : null; if (key === 'play' && was) { d.set(was.subarray(MIDI + X.on, MIDI + X.device + 1), MIDI + X.on); }
    keep(ctx, key, i, d); const l = objectMsgs(devOf(ctx), key, i, d); if (LIVE) return l; if (key === 'play') return allSent([...l, ...range(PARTS).filter((k) => !was || was[F.patch + k] !== d[F.patch + k] || was[F.voices] !== d[F.voices]).flatMap((k) => syncPart(ctx, k, d[F.patch + k] & 31))]); return key === 'patch' ? allSent([...l, ...again(ctx, i)]) : l;
  };
  const label = (ctx, key, i) => { const n = ctx?.names?.[key]?.get?.(slotOf(key, i).join(':')); return `${numberOf(key, i)}${n ? ` "${n}"` : ''}`; };
  const waiting = (key) => (ctx) => { const h = stateOf(ctx).held[key], d = ctx?.data?.[key]; return !h || h.i !== cur[key] ? `${key === 'play' ? 'These settings were' : `This ${key} was`} not read yet, so changes stay in the editor.` : d && !same(d, h.d) ? `This is not what the ${model} holds, so changes stay in the editor. Send stores it there.` : null; };
  const nameField = (key) => ({ length: D.NAMELEN[key], label: 'Name', chars: charRange(32, 126), help: 'Letters, digits and signs', get: (d) => nameOf(key, d), set: (d, t) => D.putName(key, Uint8Array.from(d), t), send: (d, ctx) => { const h = stateOf(ctx).held[key], m = live(ctx, key, d, [[0, D.NAMELEN[key]]]); if (m.length && h) ctx.names?.[key]?.set?.(slotOf(key, h.i).join(':'), nameOf(key, d)); return m.length ? m : null; } });
  const readPlay = async (api) => { const d = await R.object(api, 'play', 0); stateOf(api.g).held.play ??= { i: 0, d: Uint8Array.from(d) }; return d; };

  function stored(key, more = {}) {
    const count = COUNTS[key], per = count / BLOCKS.length, r = REGION[key], at = (b, i) => b * per + i;
    return {
      key, size: r.size, init: INIT[key], cols: 3, name: (d) => nameOf(key, d), nameField: nameField(key),
      target: { label: cap(key), title: `The ${key} edited here. Changes are stored in it at once`, options: (ctx) => D.numbered(ctx, key).options, value: () => cur[key], set: (v) => { cur[key] = Number(v); } },
      fetch: async (api) => { const i = cur[key]; if (key === 'patch' && !heldPlay(api.g)) await readPlay(api); return keep(api.g, key, i, await R.object(api, key, i)); }, warning: waiting(key),
      receive: (raw, d) => { const x = dataOf(raw), h = x && placeOf(x.at); if (!h || h.key !== key || h.i !== cur[key] || h.off + x.data.length > d.length) return null; const o = Uint8Array.from(d); o.set(x.data, h.off); return o; },
      slots: {
        label: key === 'patch' ? 'Patches' : 'Tones', banks: BLOCKS.map((t, b) => [b, t]), count: per, slotLabel: (b, i) => numberOf(key, at(b, i)), name: (d) => nameOf(key, d), namesOnOpen: true, note: `The ${model} forgets its memory when it is switched off. Save to disk on the unit, or here on the page Disk samples.`,
        bySlot: () => model, fetchName: async (api, b, i) => nameOf(key, await R.read(api, mapAt(key, at(b, i)), 16)),
        scanBank: async (api, b, onName, stop) => { const n = key === 'patch' ? 4 : 8; for (let i = 0; i < per && !stop?.(); i += n) { const d = await R.read(api, mapAt(key, at(b, i)), n * r.size); for (let k = 0; k < n; k++) onName(i + k, nameOf(key, d.subarray(k * r.size))); } },
        fetch: async (api, b, i) => { const d = await R.object(api, key, at(b, i)); cur[key] = at(b, i); return keep(api.g, key, cur[key], d); }, store: (b, i, ctx, d) => { cur[key] = at(b, i); return whole(ctx, key, cur[key], d); }, stored: async (api, b, i, d) => same(await R.object(api, key, at(b, i)), d),
        storeQuestion: (b, i, ctx) => `Store in ${key} ${label(ctx, key, at(b, i))}? This replaces what is there.`,
      },
      toSyx: (d, ctx) => objectMsgs(devOf(ctx), key, cur[key], d), fromSyx: (msgs) => itemsOf(msgs).find((x) => x.object === key)?.data ?? null, ...tr[key], ...more,
    };
  }

  // ------------------------------------------------ patches
  const patch = stored('patch', {
    page: 'Patch', icon: '◆', label: 'Patch', params: D.PATCH_PARAMS, namesFrom: ['tone'], autoLoad: true, sections: [{ key: 'common', label: 'Common' }, { key: 'keys', label: 'Keys' }],
    note: 'A patch plays one or two tones on each key. Changes are stored at once.',
    sendParam: (p, _v, d, ctx) => { const m = live(ctx, 'patch', d, placesOf(p)); return m.length && p.key === 'keyMode' ? allSent([...m, ...again(ctx, cur.patch)]) : m; },
    sendAll: { label: 'Send', title: 'Store this in the patch selected', question: (_d, ctx) => `This replaces patch ${label(ctx, 'patch', cur.patch)} in the ${model}.`, build: (d, ctx) => whole(ctx, 'patch', cur.patch, d) },
    actions: [{ label: 'Set keys…', title: 'One tone for a range of keys', run: (api) => setKeys(api) }, { label: 'Play on part A', title: 'Part A of the unit takes this patch', run: (api) => playOnA(api) }],
    generator: { exclude: (p) => p.section === 'keys' || p.key === 'output', parts: [{ key: 'level', label: 'Level and pitch', groups: ['Patch'] }, { key: 'mode', label: 'Key mode', groups: ['Key mode'] }, { key: 'after', label: 'Aftertouch', groups: ['Aftertouch'] }] },
  });
  patch.slots.play = (api, b, i) => playOnA(api, (b * PATCHES) / BLOCKS.length + i);
  async function playOnA(api, p = cur.patch) { if (!heldPlay(api.g)) await readPlay(api); await api.send(syncPart(api.ctx ?? api.g.ctx, 0, p)); api.toast(`Part A plays patch ${numberOf('patch', p)}.`, 'good'); }
  async function setKeys(api) {
    const notes = range(D.KEYS, (i) => ({ value: String(i), label: D.keyName(D.LOWKEY + i) })), names = D.numbered(api.ctx, 'tone', true).options.map(([v, t]) => ({ value: String(v), label: t })), io = paramIO(D.PATCH_PARAMS);
    const f = await api.form('Set keys', [{ key: 'which', label: 'Set', type: 'select', value: 'a', options: [{ value: 'a', label: '1st tone' }, { value: 'b', label: '2nd tone' }] }, { key: 'tone', label: 'Tone', type: 'select', value: String(io.get(api.data, 'a60')), options: names }, { key: 'from', label: 'From key', type: 'select', value: '0', options: notes }, { key: 'to', label: 'To key', type: 'select', value: String(D.KEYS - 1), options: notes }], 'Set'); if (!f) return;
    const a = Math.min(Number(f.from), Number(f.to)), b = Math.max(Number(f.from), Number(f.to)), d = Uint8Array.from(api.data); for (let k = a; k <= b; k++) io.set(d, `${f.which}${D.LOWKEY + k}`, Number(f.tone));
    const m = live(api.g, 'patch', d, [[(f.which === 'b' ? D.SECOND : D.FIRST) + a, b - a + 1]]); api.setData(d); if (m.length) await api.send(m); api.refresh?.();
  }

  // ------------------------------------------------ tones
  const env = (p, sustain, end) => ({ envelope: (_ps, d) => { const n = Math.max(1, Math.min(7, d[end])); return { rates: range(n + 1, (i) => `${p}R${i + 1}`), levels: [...range(n, (i) => `${p}L${i + 1}`), 0], start: 0, sustain: Math.min(d[sustain], n - 1) }; }, note: 'Points after the end point are not played.' });
  const fitted = (ctx, d) => { const h = stateOf(ctx).held.tone; if (!h || h.i !== cur.tone) throw new Error(`Read this tone from the ${model} first.`); if (isEmpty(h.d)) throw new Error('This tone has no sample. Import a WAV file, or make a sub tone, first.'); return D.keepSample(d, h.d); };
  const toneBase = stored('tone');
  const tone = {
    ...toneBase, page: 'Tone', icon: '◇', label: 'Tone', params: D.TONE_PARAMS, namesFrom: ['tone'], sections: D.TONE_SECTIONS.map(([k, t]) => ({ key: k, label: t })),
    note: M.toneNote, sendParam: (p, _v, d, ctx) => (isEmpty(stateOf(ctx).held.tone?.d ?? d) ? [] : live(ctx, 'tone', d, placesOf(p))),
    sendAll: { label: 'Send', title: 'Store these settings in the tone selected; its sample stays', question: (_d, ctx) => `This replaces the settings of tone ${label(ctx, 'tone', cur.tone)} in the ${model}. Its sample stays.`, build: (d, ctx) => { const o = fitted(ctx, d); d.set(o); return whole(ctx, 'tone', cur.tone, o); } },
    slots: { ...toneBase.slots, writable: () => false, store: undefined, stored: undefined, storeQuestion: undefined }, groupInfo: {
      'Filter envelope': env('f', 0x6b, 0x6c), 'Amplifier envelope': env('a', 0x33, 0x34),
      Points: { wide: true, envelope: false, draw: ({ data, g }) => {
        const w = stateOf(g).wave, src = D.isSub(data) ? D.sourceOf(data) : cur.tone; if (w && w.i === src && w.at === D.waveAt(data)) return waveCard(w.view, w.words, [['start', 'Start'], ['loop', 'Loop'], ['end', 'End']].map(([k, t]) => [D.w24(data, D.POINTS[k]), t]));
        const e = document.createElement('p'); e.className = 'muted'; e.textContent = 'Save the sample as WAV, or import one, to see it here.'; return e;
      } } },
    generator: { exclude: (p) => ['output', 'key', 'start', 'end', 'loop', 'mode', 'loopTune'].includes(p.key), parts: [{ key: 'tone', label: 'Level and pitch', sections: ['common'] }, { key: 'filter', label: 'Filter', sections: ['tvf'] }, { key: 'amp', label: 'Amplifier', sections: ['tva'] }, { key: 'lfo', label: 'LFO', sections: ['lfo'] }].filter((q) => D.TONE_SECTIONS.some(([k]) => k === q.sections[0])) },
  };
  const U = { model, id, cur, R, keep, stateOf, devOf, objectMsgs, putMsgs, label, same, D, isUnit, adopt: M.adopt }; tone.actions = M.sampleActions(U);

  // ------------------------------------------------ play: the parts and the MIDI settings
  const parts = range(PARTS, (i) => ({ key: `p${i}`, label: `Part ${LETTERS[i]}` })), text = ({ at, places, ...x }) => ({ section: 'all', chars: charRange(32, 126), ...x, get: (d) => String.fromCharCode(...range(x.length, (i) => d[at(i)])).trimEnd(), set: (d, t) => { const o = Uint8Array.from(d); D.putText(new Uint8Array(x.length), 0, x.length, t).forEach((v, i) => { o[at(i)] = v; }); return o; }, send: (d, ctx) => { const m = live(ctx, 'play', d, places); return m.length ? m : null; } });
  const play = {
    key: 'play', page: 'Play', icon: '▤', label: 'Play settings', size: PLAY, init: D.initPlay, params: D.PLAY_PARAMS, cols: 3, name: () => '', nameField: D.TEXTS.map(text), namesFrom: ['patch'], autoLoad: true, mainlib: false, sections: [{ key: 'parts', label: 'Parts' }, { key: 'all', label: 'All parts' }, ...parts, ...D.PLAY_SECTIONS.map(([k, t]) => ({ key: k, label: t }))],
    multi: { tab: 'parts', label: 'Parts', count: PARTS, section: (i) => `p${i}`, partLabel: (i) => `Part ${LETTERS[i]}`, channels: range(16, (c) => [c, String(c + 1)]), on: (i, d) => D.partOn(d, i), columns: [{ label: 'Patch', params: ['Patch'], role: 'patch' }, { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Level', params: ['Level'] }, ...D.PART_COLUMNS], note: 'Two parts on one channel play together.' },
    groupInfo: { 'Patches of block I': { note: 'The program change that selects each patch.' }, 'Patches of block II': { note: 'The program change that selects each patch.' } }, note: `What the parts A to ${LETTERS.at(-1)} play. Changes are stored at once.`, warning: waiting('play'),
    fetch: async (api) => keep(api.g, 'play', 0, await R.object(api, 'play', 0)), receive: (raw, d) => { const x = dataOf(raw), h = x && placeOf(x.at); if (h?.key !== 'play' || h.off + x.data.length > d.length) return null; const o = Uint8Array.from(d); o.set(x.data, h.off); return o; },
    sendParam: (p, v, d, ctx) => { const part = /^patch([A-H])$/.exec(p.key), m = live(ctx, 'play', d, placesOf(p)); if (LIVE) return m; return part && m.length ? allSent(syncPart(ctx, LETTERS.indexOf(part[1]), v)) : p.key === 'voices' && m.length ? allSent([...m, ...range(PARTS).flatMap((i) => syncPart(ctx, i, d[F.patch + i]))]) : m; },
    sendAll: { label: 'Send', title: 'Store the play and MIDI settings', memory: true, question: () => `This replaces the play and MIDI settings of the ${model}. Exclusive and Device ID stay as they are.`, build: (d, ctx) => whole(ctx, 'play', 0, d) },
    toSyx: (d, ctx) => objectMsgs(devOf(ctx), 'play', 0, d), fromSyx: (msgs) => itemsOf(msgs).find((x) => x.object === 'play')?.data ?? null,
  };

  // ------------------------------------------------ lists of messages: the library, dumps
  function itemsOf(msgs, ctx) {
    const seen = new Map(); for (const m of msgs) { const x = dataOf(m); if (x) for (let a = x.at; a < x.at + x.data.length; a++) { const p = placeOf(a); if (p) seen.set(`${p.key}:${p.i}`, p); } } if (!seen.size) return []; const read = gather(msgs), out = [];
    for (const { key, i } of seen.values()) {
      const d = objectFrom(read, key, i); if (!d || (key === 'tone' && isEmpty(d)) || (key === 'patch' && !nameOf('patch', d) && same(d, D.initPatch('', D.blockOf('patch', i))))) continue;
      out.push(key === 'play' ? { key, label: 'Play settings', name: '', object: key, data: d, msgs: objectMsgs(devOf(ctx), key, 0, d) } : { key: `${key}${i}`, label: `${key === 'tone' ? 'Settings of tone' : 'Patch'} ${numberOf(key, i)}`, name: nameOf(key, d), object: key, data: d, msgs: objectMsgs(devOf(ctx), key, i, d) });
    } return out;
  }
  const step = (key, entry, i, n) => { const r = REGION[key], at = r.at + i * r.size, size = n * r.size, end = at + size; return { label: entry, entry, group: entry, index: i, bytes: (ctx) => askMsg(devOf(ctx), at, size), accept: (b) => { const x = dataOf(b); return !!x && x.at >= at && x.at < end; }, expect: (got) => { const x = got.length ? dataOf(got.at(-1)) : null; return !!x && x.at + x.data.length >= end; }, timeout: 3000, quiet: 1500, retry: 2, gap: GAP, seconds: size * 0.00108 + 0.2 }; };
  const COMMANDS = { 0x40: 'start of data', 0x41: 'ask for data', 0x42: 'data', 0x43: 'received', 0x45: 'end of data', 0x4e: 'error', 0x4f: 'refused' };
  const describe = (b) => {
    if (!isUnit(b)) return null; const c = b[4]; if (c === 0x43 || c === 0x45 || c >= 0x4e) return `${model}: ${COMMANDS[c] ?? 'unknown message'}`; const a = addrOf(b), what = c === 0x11 ? 'ask for ' : COMMANDS[c] ? `${COMMANDS[c]}, ` : '', p = placeOf(a / 2);
    if (a >= 2 * D.WAVE) return `${model}: ${what}sound, word ${(a / 2 - D.WAVE).toLocaleString('en')}`; if (a >> 1 >= KEYPAD && a >> 1 < KEYPAD + 4) return `${model}: ${what}panel`; return `${model}: ${what}${p ? (p.key === 'play' ? 'play settings' : `${p.key} ${numberOf(p.key, p.i)}`) : 'unknown address'}`;
  };
  const def = {
    coverage: M.coverage, sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: DEV }, identity: false, sds: false, minGap: 3, gapAfter: (b) => ((b[0] === 0xf0 && b[1] === 0x41 && b[4] === 0x12) || (b[0] & 0xf0) === 0xc0 ? GAP : 0),
    unitSetup: [{ name: 'Exclusive', value: 'On', required: true, need: 'everything this editor reads and sends.', where: M.setupAt, more: M.setupMore ?? `The ${model} starts with Exclusive Off. Its settings are saved with a sound disk.` }, { name: 'Device ID', value: '1', required: true, need: 'everything this editor reads and sends.', where: M.setupAt, more: 'The number less 1 is the SysEx device ID on this page: 0 for 1.' }],
    recognise: (b) => { const x = dataOf(b); return !!x && !!placeOf(x.at); }, isOwn: isUnit, isRequest: (b) => isUnit(b) && [0x11, 0x41].includes(b[4]), describe, simulate: () => simulator(DEV, D), libraryItems: itemsOf,
    refusal: (b) => (isUnit(b) && b[4] === 0x4f ? `The ${model} refused the request.` : null),
    sendQuestion: (msgs) => { const l = msgs.map(dataOf).filter(Boolean).map((x) => placeOf(x.at)?.key); return l.includes('tone') ? 'These messages hold the settings of tones, with the places of their samples in memory. They fit only the samples they were read with. Send them anyway?' : l.includes('play') ? `This replaces the play and MIDI settings of the ${model}. Send them?` : null; },
    fullDump: [step('play', 'Play settings', 0, 1), ...[['patch', 'Patches'], ['tone', 'Tones']].flatMap(([key, t]) => BLOCKS.map((b, i) => step(key, BLOCKS.length > 1 ? `${t} of ${b[0].toLowerCase()}${b.slice(1)}` : t, (i * COUNTS[key]) / BLOCKS.length, COUNTS[key] / BLOCKS.length)))],
    objects: [play, patch, tone], pages: M.pages(U),
    midiNotes: M.midiNotes,
  };
  def._test = { cur, R, stateOf, M, setKeys, itemsOf, syncPart, playOnA, U }; return def;
}
