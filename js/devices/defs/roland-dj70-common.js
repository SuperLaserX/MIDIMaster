// The Roland DJ-70 (1992, OS 1.04) and DJ-70 MkII (1996, OS 1.02): sampling workstations with one memory map (roland-dj70-data.js),
// one set of messages and one disk format (roland-dj70-disk.js). Read from their own programs, which were run in an emulator
// (tools/roland/dj70); no unit was connected. roland-dj70.js and roland-dj70mk2.js are made here; docs/devices/roland-dj70.md.
//
//   F0 41 dev 53 11 / 12 a a a a ...   RQ1 / DT1. The MkII knows 34 as well; the DJ-70 only 53, so 53 is used for both.
//   dev = Unit Number less 1 (10h as delivered: 17). Bytes go as two nibbles, so addresses and sizes are even: 2 x the place.
//
// Found in their programs, and allowed for here:
//   - there is no edit buffer: a DT1 changes the memory itself, at once;
//   - a DT1 opens a wait for the next one, and the DJ-70 loses a request that comes in it (up to 5.5 s; the MkII: 0.8 s);
//   - the DJ-70 stops for good (its panel too) when a request comes less than 40 ms after the end of its last answer, a DT1 less
//     than 10 ms after it, or a request in that wait: M.rest and M.settle, which a complete dump keeps to as well;
//   - one request may ask for a whole region, answered in messages of 128 bytes. Of the performances only the first message of an
//     answer is right (D.unfoldPerfs): they are asked for in pieces of 128 bytes, or all at once and put right;
//   - a sample record says where in wave memory its sample lies: that part is never taken from elsewhere;
//   - no answer to an identity request; nothing is sent when the panel changes a setting.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { rq1, dt1, intToAddr, addrToInt, checksum } from '../../core/midi/roland.js';
import { charRange } from '../generic/namefield.js';
import { hashBytes, paramIO, clamp, tidy } from './translate-helpers.js';
import { waveCard } from './akai-sampler-common.js';
import * as D from './roland-dj70-data.js';
import { sampleWav, simulateDumps } from './roland-dj70-wav.js';
import { diskSamples } from './roland-dj70-disk-page.js';

const { range, REGION, PERF, EXT, PERFS, PATCHES, PARTIALS, SAMPLES, PARTS, NAMELEN, EMPTY, nameOf, isEmpty, putName } = D;
export const MODEL = [0x53], DEV = 0x10, PACK = 64, FAMILY = 'roland-dj70';
export const same = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);
export const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); }), devOf = (ctx) => (ctx?.deviceId ?? DEV) & 31;
const states = new WeakMap();
export const stateOf = (x) => { const key = x?.loadedKeys ?? x?.loaded ?? x ?? states; if (!states.has(key)) states.set(key, { held: {}, told: 0, wrote: false }); return states.get(key); };

// ------------------------------------------------------------------ messages
export const nibbles = (d) => { const o = new Uint8Array(2 * d.length); for (let i = 0; i < d.length; i++) { o[2 * i] = d[i] >> 4; o[2 * i + 1] = d[i] & 15; } return o; };
export const askMsg = (dev, at, size, model = MODEL) => Uint8Array.from(rq1(model, dev, intToAddr(2 * at), 2 * size));
/** Memory from `at`: messages of 64 bytes, which end where the unit's own do. */
export function putMsgs(dev, at, data, model = MODEL) {
  const out = []; for (let i = 0; i < data.length;) { const n = Math.min(data.length - i, PACK - ((at + i) % PACK)); out.push(Uint8Array.from(dt1(model, dev, intToAddr(2 * (at + i)), Array.from(nibbles(data.subarray(i, i + n)))))); i += n; } return out;
}
const isUnit = (b) => b[0] === 0xf0 && b[1] === 0x41 && (b[3] === 0x53 || b[3] === 0x34) && [0x11, 0x12].includes(b[4]) && b.length > 12 && checksum(b.slice(5, -1)) === 0;
/** A DT1: { at, data } in the map, or null. */
export function dataOf(b) {
  if (!isUnit(b) || b[4] !== 0x12) return null; const a = addrToInt(Array.from(b.slice(5, 9))), n = b.slice(9, -2); if (a & 1 || n.length & 1 || !n.length || n.some((v) => v > 15)) return null;
  return { at: a / 2, data: Uint8Array.from({ length: n.length / 2 }, (_, i) => (n[2 * i] << 4) | n[2 * i + 1]) };
}
const placeOf = (at) => { for (const [key, r] of Object.entries(REGION)) if (at >= r.at && at < r.at + r.size * r.count) return { key, i: Math.floor((at - r.at) / r.size), off: (at - r.at) % r.size }; return null; };
/** Where byte `o` of object i of a page lies. A performance is in two regions. */
const mapAt = (key, i, o = 0) => (key === 'perf' && o >= EXT ? REGION.ext.at + i * EXT + o - EXT : REGION[key].at + i * REGION[key].size + o);
const piecesOf = (key, i, d) => (key === 'perf' ? [[mapAt(key, i), d.subarray(0, EXT)], [mapAt(key, i, EXT), d.subarray(EXT, PERF)]] : [[mapAt(key, i), d]]);
export const objectMsgs = (dev, key, i, d) => piecesOf(key, i, d).flatMap(([at, x]) => putMsgs(dev, at, x));

/** What data messages hold together: read(at, size) -> bytes, or null when some did not come. */
export function gather(msgs) {
  const blocks = new Map(), put = (at, v) => { const k = at >> 8; if (!blocks.has(k)) blocks.set(k, new Int16Array(256).fill(-1)); blocks.get(k)[at & 255] = v; };
  for (const m of msgs) { const x = dataOf(m); if (x) x.data.forEach((v, i) => put(x.at + i, v)); }
  return (at, size) => { const o = new Uint8Array(size); for (let i = 0; i < size; i++) { const v = blocks.get((at + i) >> 8)?.[(at + i) & 255] ?? -1; if (v < 0) return null; o[i] = v; } return o; };
}
const SIZES = { perf: PERF, patch: D.PATCH, partial: D.PARTIAL, sample: D.SAMPLE, phrases: D.PHRASES }, COUNTS = { perf: PERFS, patch: PATCHES, partial: PARTIALS, sample: SAMPLES };
const WHAT = { perf: 'performance', patch: 'patch', partial: 'partial', sample: 'sample' }, PLURAL = { perf: 'Performances', patch: 'Patches', partial: 'Partials', sample: 'Samples' };
export const cap = (t) => t[0].toUpperCase() + t.slice(1);
function objectFrom(read, key, i) {
  if (key !== 'perf') return read(mapAt(key, i), SIZES[key]);
  const a = read(mapAt(key, i), EXT); if (!a) return null; const d = D.initPerf(); d.set(a); const b = read(mapAt(key, i, EXT), EXT); if (b) d.set(b, EXT); return D.tidyPerf(d); // (a file may hold the first part alone)
}

// ------------------------------------------------------------------ reading: with the wait the unit needs after a DT1
export function makeReader(M) {
  async function settle(api) { const { client } = api.g; await client?.drain?.(); const st = stateOf(api.g), now = performance.now(); if (api.g.demo) return; const pause = (st.heard ?? -1e9) + M.pause - now; if (st.wrote) { st.told = Math.max(st.told, client?.lastSend ?? 0); st.wrote = false; }
    const left = st.told + M.settle - now; if (st.told && left > 0) { if (left > 1500) api.g.setBusy?.(1, `Waiting ${Math.ceil(left / 1000)} seconds: the ${M.model} takes no request sooner`); await sleep(Math.max(left, pause)); } else if (pause > 0) await sleep(pause); }
  /** size bytes of its memory from `at`. progress(bytes so far). */
  async function read(api, at, size, progress = null) {
    for (let again = 0; ; again++) {
      await settle(api); const got = [];
      const answer = (_m, raw) => { const x = dataOf(raw); if (!x || x.at < at || x.at >= at + size) return false; got.push(raw); progress?.(Math.min(size, got.length * PACK)); return true; };
      try { await api.g.client.request(askMsg(devOf(api.ctx ?? api.g), at, size), { collect: answer, complete: () => { const x = dataOf(got.at(-1)); return x.at + x.data.length >= at + size; }, quiet: 1500, timeout: M.answer }); } catch (e) { if (e?.cancelled || (!got.length && again)) throw e?.cancelled ? e : new Error(`The ${M.model} does not answer. Set System Exclusive to On and Unit Number to ${devOf(api.ctx ?? api.g) + 1}, on its page MIDI Config.`); }
      stateOf(api.g).heard = performance.now(); const d = got.length && gather(got)(at, size); if (d) return d; if (again) throw new Error(`The answer of the ${M.model} was not complete. Read it again.`); stateOf(api.g).told = performance.now();
    }
  }
  const object = async (api, key, i) => {
    const o = new Uint8Array(SIZES[key]), l = key === 'perf' ? [[mapAt(key, i), 128, 0], [mapAt(key, i, 128), 128, 128], [mapAt(key, i, EXT), EXT, EXT]] : [[mapAt(key, i), o.length, 0]];
    for (const [at, n, to] of l) o.set(await read(api, at, n), to); return key === 'perf' ? D.tidyPerf(o) : o;
  };
  /** The first 256 bytes of all performances. */
  const perfs = async (api) => { const r = REGION.perf, whole = await read(api, r.at, r.size * r.count, (n) => api.g.setBusy?.(1, `Reading the performances: ${Math.round((100 * n) / (r.size * r.count))} %`)); return D.unfoldPerfs(whole, await read(api, r.at + 0x2000, 128)); };
  return { read, object, perfs, settle };
}

// ------------------------------------------------------------------ Head Library
/** T: the tables of a unit with these records: { PATCH_PARAMS, PARTIAL_PARAMS, initPatch, initPartial, initPerf }; perfSize: the bytes of a performance. */
export function translators(id, FAMILY, T, perfSize) {
  const io = { patch: paramIO(T.PATCH_PARAMS), partial: paramIO(T.PARTIAL_PARAMS) }, g = (d, k) => io.partial.get(d, k), u = (d, k) => g(d, k) / 127, s = (d, k) => g(d, k) / 63, S = { perf: perfSize, patch: 256, partial: 128 }, WAVE = `sample:${FAMILY}`;
  const exact = (key, d) => ({ family: `${FAMILY}-${key}`, model: id, data: toBase64(d), match: hashBytes(d.subarray(NAMELEN)) });
  const back = (key, c, r, what) => { const x = c?.extra; if (x?.family !== `${FAMILY}-${key}` || !x.data) return null; const d = fromBase64(x.data); if (d.length !== S[key]) return null; r.mapped.push(`the whole ${WHAT[key]}`); if (what) r.approximated.push(what); return { data: d, report: r }; };
  const LFO = ['sine', 'triangle', 'saw', 'saw', 'square', 'sample-hold', 'saw', 'saw'], TYPES = { 255: 'lpf', 0: 'lpf', 1: 'bpf', 2: 'hpf' };
  const partial = {
    toCommon: (d) => {
      const on = range(4).filter((i) => g(d, `sample${i + 1}`) !== 0xffff), osc = (on.length ? on : [0]).slice(0, 4).map((i) => ({ wave: WAVE, coarse: g(d, `sCoarse${i + 1}`) + g(d, 'coarse'), fine: clamp(g(d, `sFine${i + 1}`) + g(d, 'fine'), -100, 100) })), open = g(d, 'fMode') === 255;
      return { model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: 'poly' }, osc, mix: { balance: -1 }, pitch: { lfo1: s(d, 'lfoPitch'), envDepth: s(d, 'fPitch') },
        filter: { type: TYPES[g(d, 'fMode')] ?? 'lpf', cutoff: open ? 1 : u(d, 'cutoff'), resonance: open ? 0 : u(d, 'resonance'), keyTrack: s(d, 'fFollow'), envDepth: open ? 0 : s(d, 'fDepth'), lfo1: open ? 0 : s(d, 'lfoTvf'), env: { attack: u(d, 'fT1'), decay: Math.max(u(d, 'fT2'), u(d, 'fT3')), sustain: u(d, 'fL3'), release: u(d, 'fT4') } },
        amp: { level: u(d, 'level'), lfo1: s(d, 'lfoTva'), env: { attack: u(d, 'aT1'), decay: Math.max(u(d, 'aT2'), u(d, 'aT3')), sustain: u(d, 'aL3'), release: u(d, 'aT4') } }, lfo: [{ wave: LFO[g(d, 'wave')] ?? 'sine', rate: u(d, 'rate'), fade: u(d, 'delay') }], velocity: { on: true, depths: { filter: s(d, 'fVel') } }, extra: exact('partial', d) };
    },
    fromCommon: (c, base) => {
      const r = emptyReport(), x = back('partial', c, r, 'its samples by number: they have to be the ones it was made with'); if (x) return x;
      const d = Uint8Array.from(base?.length === 128 && !isEmpty(base) ? base : T.initPartial()), { set } = paramIO(T.PARTIAL_PARAMS, r), v = (k, n, what, m = 127, lo = 0) => { if (Number.isFinite(n)) set(d, k, clamp(n * m, lo, m), what); }, f = c.filter || {}, e = c.amp?.env, o = (c.osc || []).find(Boolean) || {}, l = (c.lfo || [])[0] || {};
      if (c.name) { putName(d, c.name); r.mapped.push('name'); } v('level', c.amp?.level, 'level'); if (Number.isFinite(o.coarse)) set(d, 'coarse', clamp(o.coarse + 12 * (c.voice?.octave || 0), -48, 48), 'coarse tuning'); if (Number.isFinite(o.fine)) set(d, 'fine', clamp(o.fine, -50, 50), 'fine tuning');
      if (f.type || Number.isFinite(f.cutoff)) { const plain = (f.cutoff ?? 1) >= 1 && !f.resonance && !f.envDepth; set(d, 'fMode', plain && (f.type ?? 'lpf') === 'lpf' ? 255 : ({ bpf: 1, hpf: 2 }[f.type] ?? 0), 'filter type'); if (!['lpf', 'bpf', 'hpf', undefined].includes(f.type)) r.approximated.push(`filter type ${f.type} as low-pass`); }
      v('cutoff', f.cutoff, 'cutoff'); v('resonance', f.resonance, 'resonance'); v('fDepth', f.envDepth, 'filter envelope depth', 63, -63); v('fFollow', f.keyTrack, 'filter key follow', 63, -63); v('lfoTvf', f.lfo1, 'LFO to filter', 63, -63); v('lfoPitch', c.pitch?.lfo1, 'LFO to pitch', 63, -63); v('lfoTva', c.amp?.lfo1, 'LFO to level', 63, -63); v('fVel', c.velocity?.on === false ? 0 : c.velocity?.depths?.filter, 'velocity to filter', 63, -63);
      for (const [p, env, what] of [['a', e, 'amp'], ['f', f.env, 'filter']]) if (env) { v(`${p}T1`, env.attack ?? 0, `${what} attack`); v(`${p}T2`, env.decay ?? 0, `${what} decay`); set(d, `${p}T3`, 0); v(`${p}L2`, env.sustain ?? 1, `${what} sustain`); v(`${p}L3`, env.sustain ?? 1, `${what} sustain`); v(`${p}T4`, env.release ?? 0, `${what} release`); set(d, `${p}L1`, 127); }
      if (l.wave) set(d, 'wave', { sine: 0, triangle: 1, saw: 2, square: 4, 'sample-hold': 5 }[l.wave] ?? 0, 'LFO waveform'); v('rate', l.rate, 'LFO rate'); v('delay', l.fade, 'LFO delay');
      r.dropped.push('the waves: it plays the samples selected in it'); if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono (set in a patch, for each key)'); if (c.effects?.modulation?.level || c.effects?.delay?.level) r.dropped.push('effects (it has none)'); return { data: d, report: tidy(r) };
    },
  };
  const patch = {
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: d[0x80] === 1 ? 'mono' : 'poly', octave: io.patch.get(d, 'octave'), bendUp: d[0xe0], bendDown: d[0xe1] }, osc: [{ wave: WAVE, coarse: io.patch.get(d, 'coarse'), fine: io.patch.get(d, 'fine') }], amp: { level: d[0x13] / 127 }, extra: exact('patch', d) }),
    fromCommon: (c, base) => {
      const r = emptyReport(), x = back('patch', c, r, 'its partials by number: they have to be the ones it was made with'); if (x) return x;
      const d = Uint8Array.from(base?.length === 256 && !isEmpty(base) ? base : T.initPatch()), { set } = paramIO(T.PATCH_PARAMS, r), o = (c.osc || []).find(Boolean) || {}, y = c.voice || {}; if (c.name) { putName(d, c.name); r.mapped.push('name'); }
      if (Number.isFinite(c.amp?.level)) set(d, 'level', clamp(c.amp.level * 127, 0, 127), 'level'); if (Number.isFinite(y.octave)) set(d, 'octave', clamp(y.octave, -2, 2), 'octave'); if (Number.isFinite(o.coarse)) set(d, 'coarse', clamp(o.coarse, -48, 48), 'coarse tuning'); if (Number.isFinite(o.fine)) set(d, 'fine', clamp(o.fine, -50, 50), 'fine tuning');
      if (Number.isFinite(y.bendUp)) set(d, 'bendUp', clamp(y.bendUp, 0, 48), 'bend range'); if (Number.isFinite(y.bendDown)) set(d, 'bendDown', clamp(Math.abs(y.bendDown), 0, 48), 'bend range'); if (y.mode) { d.fill(y.mode === 'poly' ? 0 : 1, 0x80, 0xd8); r.mapped.push('mono or poly'); }
      r.dropped.push('the sound itself: filter, envelopes and samples are in a partial (use the Partial page)'); return { data: d, report: tidy(r) };
    },
  };
  const perf = { toCommon: (d) => ({ model: COMMON_MODEL, kind: 'performance', name: nameOf(d), extra: exact('perf', d) }), fromCommon: (c, base) => { const r = emptyReport(), x = back('perf', c, r, 'its patches by number: they have to be the ones it was made with'); if (x) return x; r.dropped.push('performances of another model (they do not translate)'); return { data: Uint8Array.from(base?.length === perfSize ? base : T.initPerf()), report: r }; } };
  return { partial, patch, perf };
}

// ------------------------------------------------------------------ demo mode: answers as their programs do
export function simulator(M, dev = DEV) {
  const mem = new Map(Object.entries(REGION).map(([k, r]) => [k, new Uint8Array(r.size * r.count)])), at = (key, i, d) => mem.get(key).set(d, i * REGION[key].size);
  for (let i = 0; i < PERFS; i++) { const d = D.initPerf(null); at('perf', i, d.subarray(0, EXT)); at('ext', i, d.subarray(EXT)); } for (let i = 0; i < PATCHES; i++) at('patch', i, D.initPatch(null, M.sens)); for (let i = 0; i < PARTIALS; i++) at('partial', i, D.initPartial(null));
  for (let i = 0; i < SAMPLES; i++) { const d = D.initSample(null); d.fill(0, 0x2a, 0x2c); at('sample', i, d); } at('phrases', 0, D.initPhrases(M.blocks)); mem.get('volume').set(putName(new Uint8Array(NAMELEN), 'DEMO VOLUME'));
  const tones = ['DEMO BASS', 'DEMO BELL', 'DEMO NOISE'].map((n, i) => ({ d: D.initSample(n, [12000, 9000, 6000][i], { seg: [0, 3, 5][i], loop: i < 2 ? { start: [8000, 6000][i], end: [11199, 8399][i] } : null }), values: Uint16Array.from({ length: 13824 }, (_, k) => (k < [12000, 9000, 6000][i] ? 32768 + Math.round((i === 2 ? 9000 : 14000) * Math.exp(-k / [20000, 4000, 1500][i]) * [Math.sin((2 * Math.PI * k) / 400) + 0.4 * Math.sin((4 * Math.PI * k) / 400), Math.sin((2 * Math.PI * k) / 100) * 0.8, Math.sin(k * k * 12.9898)][i]) : 32768)) }));
  tones.forEach((t, i) => at('sample', i, t.d));
  tones.forEach((t, i) => { const d = D.initPartial(nameOf(t.d)); d[0x10] = i; d[0x11] = 0; d[0x4b] = i ? 255 : 0; d[0x4c] = i ? 127 : 70; at('partial', i, d); const p = D.initPatch(nameOf(t.d), M.sens); p.fill(i, 0x20, 0x78); p[0x10] = i; at('patch', i, p); });
  const perf = D.initPerf('DEMO'); for (let i = 0; i < 3; i++) { perf[0x10 + i] = i; perf[EXT + 0xe0 + i] = 0xc0 | i; } at('perf', 0, perf.subarray(0, EXT)); at('ext', 0, perf.subarray(EXT));
  const read = (a) => { const p = placeOf(a); return p ? mem.get(p.key)[p.i * REGION[p.key].size + p.off] : null; }, write = (a, v) => { const p = placeOf(a); if (p) mem.get(p.key)[p.i * REGION[p.key].size + p.off] = v; };
  const records = { get: (i) => mem.get('sample').slice(48 * i, 48 * i + 48), set: (i, d) => at('sample', i, d) }, dumps = simulateDumps(records, tones.map((t) => t.values), { dev, segments: M.segments ?? 453 });
  return {
    mem, records, sound: dumps.sound,
    handle(b) {
      if (b[0] === 0xf0 && b[1] === 0x7e) return dumps.handle(b); if (!isUnit(b) || b[2] !== dev || (!M.two && b[3] !== 0x53)) return [];
      const a = addrToInt(Array.from(b.slice(5, 9)));
      if (b[4] === 0x12) { const x = dataOf(b); x?.data.forEach((v, i) => write(x.at + i, v)); return []; }
      const n = addrToInt(Array.from(b.slice(9, 13))), p = a & 1 || n & 1 ? null : placeOf(a / 2); if (!p) return []; const out = [], at0 = a / 2, all = n / 2;
      for (let i = 0; i < all; i += 128) { // (as the units: of the performances only the first message is right, D.unfoldPerfs)
        const from = i && p.key === 'perf' ? REGION.perf.at + ((at0 + i - REGION.perf.at) ^ 0x2000) : at0 + i, l = range(Math.min(128, all - i), (k) => read(from + k)); if (l.includes(null)) break; out.push(Uint8Array.from(dt1(MODEL, dev, intToAddr(2 * (at0 + i)), Array.from(nibbles(Uint8Array.from(l))))));
      } return out;
    },
  };
}

/** The memory map of a DJ-70: what memoryPages() needs to know of it. The SP-700 has its own. */
const OWN_MAP = { REGION, SIZES, COUNTS, WHAT, PLURAL, mapAt, placeOf, dataOf, objectMsgs, put: putMsgs, tidyPerf: D.tidyPerf, nameOf, partOf: D.partOf, putPart: D.putPart };
/**
 * The pages of numbered objects, whose changes go into the memory of the unit at once. cur: the number each page shows; R: the reader;
 * INIT: new records; tr: translators; items(messages): the objects in them. -> { keep, live, changed, nameField, whole, stored, label }
 */
export function memoryPages({ M, cur, R, INIT, tr, items, map = OWN_MAP }) {
  const { model } = M, { REGION, SIZES, COUNTS, WHAT, PLURAL, mapAt, placeOf, dataOf, objectMsgs, put, tidyPerf, nameOf } = map, names = map;
  const nameIn = (ctx, key, i) => ctx?.names?.[key]?.get?.(`0:${i}`), label = (ctx, key, i) => { const n = nameIn(ctx, key, i); return `${i + 1}${n ? ` "${n}"` : n === '' ? ' (empty)' : ''}`; };
  /** The messages for bytes that changed: only while the page shows what the unit holds. A sample keeps its place in wave memory. */
  function live(ctx, key, d, at, n, i = cur[key] ?? 0) {
    const h = stateOf(ctx).held[key]; if (!h || h.i !== i) return []; const next = Uint8Array.from(h.d); next.set(d.subarray(at, at + n), at); if (!same(next, d)) return []; h.d = next; return put(devOf(ctx), mapAt(key, i, at), d.subarray(at, at + n));
  }
  const keep = (x, key, i, d) => { stateOf(x).held[key] = { i, d: Uint8Array.from(d) }; return d; };
  const changed = (key) => (p, _v, d, ctx) => { const [at, n] = p.bytes ?? [p.offset, p.size ?? 1]; return live(ctx, key, d, at, n); };
  const nameField = (key) => [['name', 12, 'Name', 'Letters, digits and signs'], ['group', 3, 'Group', 'Goes before the name, as in "BAS:Slap". The unit shows it only where a name is typed']].map(([k, length, label, help]) => ({ length, label, chars: charRange(32, 126), help, get: (d) => names.partOf(d, k), set: (d, t) => names.putPart(Uint8Array.from(d), k, t), send: (d, ctx) => { const h = stateOf(ctx).held[key], m = live(ctx, key, d, 0, NAMELEN); if (m.length && h) ctx.names?.[key]?.set?.(`0:${h.i}`, nameOf(d)); return m.length ? m : null; } }));
  const whole = (ctx, key, i, d) => { keep(ctx, key, i, d); return objectMsgs(devOf(ctx), key, i, d); };
  /** One page of numbered objects: which one it shows, reading, sending, the list. */
  function stored(key, more = {}) {
    const count = COUNTS[key], what = WHAT[key], step = M.chunk[key], bytes = SIZES[key];
    return {
      key, size: bytes, init: INIT[key], cols: 3, name: nameOf, nameField: nameField(key), sendParam: changed(key),
      target: { label: cap(what), title: `The ${what} edited here. Changes are stored in it at once`, options: (ctx) => D.numbered(ctx, key, count, null).options, value: () => cur[key], set: (v) => { cur[key] = Number(v); } },
      fetch: async (api) => { const i = cur[key]; return keep(api.g, key, i, await R.object(api, key, i)); },
      warning: (ctx) => { const h = stateOf(ctx).held[key], d = ctx?.data?.[key]; return !h || h.i !== cur[key] ? `This ${what} was not read yet, so changes stay in the editor.` : d && !same(d, h.d) ? `This is not what ${what} ${cur[key] + 1} holds, so changes stay in the editor. Send stores it there.` : null; },
      receive: (raw, d) => { const x = dataOf(raw), h = x && placeOf(x.at); if (!h || (h.key === 'ext' ? 'perf' : h.key) !== key || h.i !== cur[key]) return null; const at = h.off + (h.key === 'ext' ? EXT : 0), o = Uint8Array.from(d); if (at + x.data.length > o.length) return null; o.set(x.data, at); return o; },
      sendAll: { label: 'Send', title: `Store this in the ${what} selected`, question: (_d, ctx) => `This replaces ${what} ${label(ctx, key, cur[key])} in the ${model}.`, build: (d, ctx) => whole(ctx, key, cur[key], d) },
      slots: {
        label: PLURAL[key], banks: [[0, 'Memory']], count, slotLabel: (_b, i) => String(i + 1), name: nameOf, namesOnOpen: true, note: `The ${model} forgets its memory when it is switched off. Save to disk on the unit, or a complete dump here.`,
        bySlot: () => M.names, fetchName: async (api, _b, i) => nameOf(await R.read(api, mapAt(key, i), NAMELEN)),
        scanBank: async (api, _b, onName, stop) => { if (key === 'perf') { const d = await R.perfs(api); for (let i = 0; i < count; i++) onName(i, nameOf(d.subarray(EXT * i))); return; } for (let i = 0; i < count && !stop?.(); i += step) { const n = Math.min(step, count - i), r = REGION[key], d = await R.read(api, mapAt(key, i), n * r.size); for (let k = 0; k < n; k++) onName(i + k, nameOf(d.subarray(k * r.size))); } },
        fetch: async (api, _b, i) => { const d = await R.object(api, key, i); cur[key] = i; return keep(api.g, key, i, d); },
        store: (_b, i, ctx, d) => { cur[key] = i; return whole(ctx, key, i, d); }, stored: async (api, _b, i, d) => same(await R.object(api, key, i), key === 'perf' ? tidyPerf(Uint8Array.from(d)) : d),
        storeQuestion: (_b, i, ctx) => `Store in ${what} ${label(ctx, key, i)}? This replaces what is there.`,
      },
      toSyx: (d, ctx) => objectMsgs(devOf(ctx), key, cur[key], d), fromSyx: (msgs) => items(msgs).find((x) => x.object === key)?.data ?? null,
      ...tr[key], ...more,
    };
  }
  return { keep, live, changed, nameField, whole, stored, label };
}

/** The page of a sample: its settings, its sound as a WAV file. pages: what memoryPages() gave; kit: sampleKit(); params: its settings. */
export function samplePage({ M, R, cur, pages, kit = D, params, objectMsgs: msgsOf = objectMsgs }) {
  const { model } = M, { stored, whole, changed, keep } = pages;
  /** Only onto a sample as long: its place in wave memory, length and rate are the unit's. */
  const fitted = (ctx, i, d) => { const h = stateOf(ctx).held.sample; if (!h || h.i !== i || isEmpty(h.d)) throw new Error(`Read this sample from the ${model} first.`); if (D.segsOf(h.d) !== D.segsOf(d)) throw new Error('These settings are for a sample of another length. Nothing was sent.'); return kit.moveSample(d, h.d); };
  const sampleBase = stored('sample');
  const sample = {
    ...sampleBase, page: 'Sample', icon: '♪', label: 'Sample', mainlib: false, params, generator: false,
    note: `Points count in words from the start of the sample. New samples get the first free number. The ${model} keeps samples only on disk: save there, or as WAV here.`,
    sendAll: { ...sampleBase.sendAll, title: 'Send these settings to the sample selected; its sound stays', build: (d, ctx) => { const o = fitted(ctx, cur.sample, d); d.set(o); return whole(ctx, 'sample', cur.sample, o); } },
    slots: { ...sampleBase.slots, writable: () => false, store: undefined, stored: undefined, storeQuestion: undefined },
    sendParam: (p, v, d, ctx) => (isEmpty(stateOf(ctx).held.sample?.d ?? d) ? [] : changed('sample')(p, v, d, ctx)),
    groupInfo: { Points: { wide: true, envelope: false, draw: ({ data, g }) => {
      const w = stateOf(g).wave; if (w && w.i === cur.sample && w.name === nameOf(data) && w.view.length === 2 * w.words) return waveCard(w.view, w.words, [['start', 'Start'], ['loop', 'Loop'], ['end', 'Loop end'], ['loop2', 'Release loop'], ['end2', 'End']].map(([k, t]) => [kit.pointOf(data, k), t]));
      const e = document.createElement('p'); e.className = 'muted'; e.textContent = 'Save the sample as WAV, or import one, to see it here.'; return e;
    } } },
  };
  sample.actions = sampleWav({ M: { ...M, kit }, R, cur, keep, stateOf, devOf, objectMsgs: msgsOf, names: (api) => (api.g.slotNames?.sample ?? new Map()) });
  return sample;
}
/** Set keys of a patch page: one partial and assign type for a range of keys. */
export function setKeysOf({ cur, live }) {
  return async function setKeys(api) {
    const notes = range(D.KEYS, (i) => ({ value: String(i), label: D.keyName(D.LOWKEY + i) })), names = D.numbered(api.ctx, 'partial', PARTIALS).options;
    const f = await api.form('Set keys', [{ key: 'partial', label: 'Partial', type: 'select', value: String(api.data[0x20 + 39]), options: names.map(([v, t]) => ({ value: String(v), label: t })) }, { key: 'assign', label: 'Assign type', type: 'select', value: String(api.data[0x80 + 39]), options: D.ASSIGN.map((t, i) => ({ value: String(i), label: t })) }, { key: 'from', label: 'From key', type: 'select', value: '0', options: notes }, { key: 'to', label: 'To key', type: 'select', value: '87', options: notes }], 'Set'); if (!f) return;
    const a = Math.min(Number(f.from), Number(f.to)), b = Math.max(Number(f.from), Number(f.to)) + 1, before = stateOf(api.g).held.patch, isLive = before && before.i === cur.patch && same(before.d, api.data), d = Uint8Array.from(api.data); d.fill(Number(f.partial), 0x20 + a, 0x20 + b); d.fill(Number(f.assign), 0x80 + a, 0x80 + b);
    const m = []; if (isLive) for (const at of [0x20, 0x80]) { const now = Uint8Array.from(stateOf(api.g).held.patch.d); now.set(d.subarray(at + a, at + b), at + a); m.push(...live(api.g, 'patch', now, at + a, b - a)); }
    api.setData(d); if (m.length) await api.send(m); api.refresh?.();
  };
}

// ------------------------------------------------------------------ the definition of either model
export function makeDef(M) {
  const { id, model } = M, cur = { perf: 0, patch: 0, partial: 0, sample: 0 }, R = makeReader(M), tr = translators(id, FAMILY, D, PERF), INIT = { perf: () => D.initPerf(), patch: () => D.initPatch('INIT PATCH', M.sens), partial: () => D.initPartial(), sample: () => D.initSample() };
  const pages = memoryPages({ M, cur, R, INIT, tr, items: (msgs) => itemsOf(msgs) }), { keep, live, changed, nameField, whole, stored } = pages;

  const parts = range(PARTS, (i) => ({ key: `p${i + 1}`, label: `Part ${i + 1}` }));
  const perf = stored('perf', {
    page: 'Performance', icon: '▤', label: 'Performance', params: D.PERF_PARAMS, namesFrom: ['patch'], autoLoad: true, sections: [{ key: 'parts', label: 'Parts' }, { key: 'filters', label: 'MIDI filters' }, ...parts],
    multi: {
      tab: 'parts', label: 'Parts', count: PARTS, section: (i) => `p${i + 1}`, partLabel: (i) => `Part ${i + 1}`, channels: [...range(16, (c) => [c + 1, String(c + 1)])], on: (i, d) => d[0x10 + i] !== 255 && !!(d[EXT + 0xe0 + i] & 0x80),
      columns: [{ label: 'Patch', params: ['Patch'], role: 'patch' }, { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Pad', params: ['Pad'] }, { label: 'Play mode', params: ['Play mode'] }, { label: 'Lowest key', params: ['Lowest key'] }, { label: 'Highest key', params: ['Highest key'] }],
      note: 'A program change on the channel of a part selects its patch. Bs is the Basic Channel of the unit.',
    },
    layout: [{ group: 'Part' }, { group: 'MIDI keys' }, { group: 'Own keyboard' }, { group: 'MIDI filter', wide: true, rows: range(16, (c) => ({ label: `Channel ${c + 1}`, keys: [...['e0', 'e2', 'e4', 'e6'].map((f) => `f${f}_${c + 1}`), `at_${c + 1}`, `fea_${c + 1}`, `fe8_${c + 1}`, `curve_${c + 1}`] })) }],
    note: `Changes are stored at once: the ${model} has no edit buffer. Play needs Program change Rx/Tx set to On and Basic Channel 1.`,
  });
  perf.slots.recall = (_b, i) => [0xc0, i];
  const patch = stored('patch', {
    page: 'Patch', icon: '◆', label: 'Patch', params: D.PATCH_PARAMS, namesFrom: ['partial'], sections: [{ key: 'common', label: 'Common' }, { key: 'keys', label: 'Keys' }, { key: 'ctrl', label: 'Controllers' }],
    note: 'A patch plays a partial on each key. Changes are stored at once.', actions: [{ label: 'Set keys…', title: 'One partial and assign type for a range of keys, as Split on the unit does', run: (api) => setKeys(api) }],
    generator: { exclude: (p) => p.section === 'keys' || p.key === 'program', parts: [{ key: 'pitch', label: 'Patch and pitch', groups: ['Patch', 'Pitch', 'Offsets for all partials'] }, { key: 'pads', label: 'Pads and scratch wheel', groups: ['Pads and scratch wheel'] }, { key: 'ctrl', label: 'Controllers', sections: ['ctrl'] }] },
  });
  const env = (p, sustain) => ({ envelope: { times: range(4, (i) => `${p}T${i + 1}`), levels: [`${p}L1`, `${p}L2`, `${p}L3`, sustain], sustain: 2 } });
  const partial = stored('partial', {
    page: 'Partial', icon: '◇', label: 'Partial', params: D.PARTIAL_PARAMS, namesFrom: ['sample'], sections: [{ key: 'smt', label: 'Samples' }, { key: 'tvf', label: 'Filter' }, { key: 'tva', label: 'Amplifier' }, { key: 'lfo', label: 'LFO' }], groupInfo: { 'Filter envelope': env('f', 'fL4'), 'Amplifier envelope': env('a', 0) },
    note: 'Up to four samples, chosen by velocity or a controller, with filter, envelopes and LFO. Changes are heard with the next note.',
    generator: { exclude: (p) => /^sample\d$/.test(p.key), parts: [{ key: 'smt', label: 'Samples: level, pitch, velocity', sections: ['smt'] }, { key: 'filter', label: 'Filter', sections: ['tvf'] }, { key: 'amp', label: 'Amplifier', sections: ['tva'] }, { key: 'lfo', label: 'LFO', sections: ['lfo'] }] },
  });
  const sample = samplePage({ M, R, cur, pages, params: D.SAMPLE_PARAMS[M.bpm] }), setKeys = setKeysOf({ cur, live });

  // ------------------------------------------------ phrases and the volume name
  const phrases = {
    key: 'phrases', page: 'Phrases', icon: '≡', label: 'Phrase memory', size: D.PHRASES, init: () => D.initPhrases(M.blocks), params: D.PHRASE_PARAMS[M.bpm], cols: 3, name: () => '', namesFrom: ['perf'], mainlib: false, fetchOnOpen: false,
    fetch: async (api) => { const d = await R.read(api, REGION.phrases.at, D.PHRASES, (n) => api.g.setBusy?.(1, `Reading the phrase memory: ${Math.round((100 * n) / D.PHRASES)} %`)); if (D.beyond(d)) api.toast?.(`The phrases are longer than SysEx can reach in the ${model}. Save them to disk on the unit.`, 'warn', 12000); return keep(api.g, 'phrases', 0, d); },
    warning: (ctx) => { const h = stateOf(ctx).held.phrases, d = ctx?.data?.phrases; return !h ? `Not read yet, so changes stay in the editor. Get from device takes about ${Math.round(D.PHRASES * M.perByte + 1)} seconds.` : D.beyond(h.d) ? 'The recorded phrases are longer than SysEx can reach. Only the settings are complete here.' : d && !same(d, h.d) ? 'This is not what the unit holds, so changes stay in the editor. Send stores it there.' : null; },
    note: 'The pads of the phrase sequencer. The recorded phrases are kept with these settings as they are; record them on the unit.', sendParam: changed('phrases'),
    sendAll: { label: 'Send', title: 'Replace the phrases and pad settings of the unit', question: () => `This replaces all recorded phrases in the ${model}. Stop its phrase sequencer first.`, build: (d, ctx) => { checkPhrases(d); return whole(ctx, 'phrases', 0, d); } },
    toSyx: (d, ctx) => objectMsgs(devOf(ctx), 'phrases', 0, d), fromSyx: (msgs) => itemsOf(msgs).find((x) => x.object === 'phrases')?.data ?? null,
  };
  function checkPhrases(d) { if (D.blocksOf(d) !== M.blocks) throw new Error(`These phrases are from the other DJ-70 model. The ${model} cannot take them. Nothing was sent.`); if (D.beyond(d)) throw new Error('These phrases are not complete, because SysEx did not reach all of them. Nothing was sent.'); }
  const volume = {
    key: 'volume', page: 'Volume', icon: '⚙', label: 'Volume', size: NAMELEN, init: () => putName(new Uint8Array(NAMELEN), 'NEW VOLUME'), params: [], cols: 1, name: nameOf, nameField: nameField('volume'), mainlib: false, sendParam: changed('volume'),
    warning: (ctx) => { const h = stateOf(ctx).held.volume, d = ctx?.data?.volume; return !h ? 'Not read yet, so changes stay in the editor.' : d && !same(d, h.d) ? 'This is not what the unit holds, so changes stay in the editor. Send stores it there.' : null; }, fetch: async (api) => keep(api.g, 'volume', 0, await R.read(api, 0, NAMELEN)),
    sendAll: { label: 'Send', title: 'Send the name', memory: true, build: (d, ctx) => whole(ctx, 'volume', 0, d) }, toSyx: (d, ctx) => objectMsgs(devOf(ctx), 'volume', 0, d), fromSyx: (msgs) => gather(msgs)(0, NAMELEN), note: 'The volume is everything in memory. Disks are saved under this name.',
  };

  // ------------------------------------------------ lists of messages: the library, dumps
  function itemsOf(msgs, ctx) {
    const seen = new Map(); for (const m of msgs) { const x = dataOf(m); if (x) for (let a = x.at; a < x.at + x.data.length; a += 16) { const p = placeOf(a); if (p && p.key !== 'ext' && p.key !== 'volume') seen.set(`${p.key}:${p.i}`, p); } }
    if (!seen.size) return []; const read = gather(msgs), out = [];
    for (const p of seen.values()) { const d = objectFrom(read, p.key, p.i); if (!d || (p.key !== 'phrases' && isEmpty(d))) continue; out.push(p.key === 'phrases' ? { key: 'phrases', label: 'Phrase memory', name: '', object: 'phrases', data: d, msgs: objectMsgs(devOf(ctx), 'phrases', 0, d) } : { key: `${p.key}${p.i}`, label: `${p.key === 'sample' ? 'Settings of sample' : cap(WHAT[p.key])} ${p.i + 1}`, name: nameOf(d), object: p.key, data: d, msgs: objectMsgs(devOf(ctx), p.key, p.i, d) }); }
    return out;
  }
  const step = (key, entry, i, n, name = entry, size = n * REGION[key].size) => { const r = REGION[key], at = r.at + i * r.size, end = at + size; let wait = M.pause; return {
    label: n === r.count ? name : n === 1 ? `${name} ${i + 1} again` : `${name} ${i + 1} to ${i + n}`, entry, group: entry, index: i, bytes: (ctx) => { const { told } = stateOf(ctx); wait = Math.max(M.pause, told ? told + 1500 + M.settle - performance.now() : 0); return askMsg(devOf(ctx), at, size); }, // (after an edit: the wait above, and the 1.5 s that messages may go out late)
    accept: (b) => { const x = dataOf(b); return !!x && x.at >= at && x.at < end; }, expect: (got) => { const x = got.length ? dataOf(got.at(-1)) : null; return !!x && x.at + x.data.length >= end; }, timeout: M.answer, quiet: 1500, retry: 2, get gap() { return wait; }, seconds: size * M.perByte + M.lag }; };
  const steps = (key, entry, per, name) => range(Math.ceil(REGION[key].count / per), (k) => step(key, entry, k * per, Math.min(per, REGION[key].count - k * per), name));
  /** The performances of a complete dump put right (D.unfoldPerfs), or left out when it was stopped before. */
  function afterFullDump({ ctx, results }) {
    const [a, b] = ['Performances', 'Performance 33 again'].map((l) => results.find((r) => r.label === l)); if (!a?.count) return; const r = REGION.perf, whole = gather(a.messages)(r.at, r.size * r.count), one = b?.count ? gather(b.messages)(r.at + 0x2000, 128) : null;
    for (const [x, msgs] of [[a, whole && one ? putMsgs(devOf(ctx), r.at, D.unfoldPerfs(whole, one)) : []], [b, []]]) if (x) { x.messages = msgs; x.count = msgs.length; x.bytes = msgs.reduce((n, m) => n + m.length, 0); }
  }
  const describe = (b) => { if (!isUnit(b)) return null; const a = addrToInt(Array.from(b.slice(5, 9))) / 2, p = placeOf(a); if (!p) return `${model}: unknown address`; const t = { volume: 'volume name', phrases: 'phrase memory', ext: `performance ${p.i + 1}, part settings` }[p.key] ?? `${WHAT[p.key]} ${p.i + 1}`; return `${model}: ${b[4] === 0x11 ? 'ask for ' : ''}${t}`; };
  const def = {
    coverage: M.coverage, sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: DEV }, identity: false, sds: false, minGap: M.rest, gapAfter: (b, ctx) => { if (b[0] === 0xf0 && b[1] === 0x41 && b[4] === 0x12) { const st = stateOf(ctx); st.wrote = true; st.told = performance.now(); } return 0; },
    unitSetup: [
      { name: 'System Exclusive', value: 'On', required: true, need: 'everything this editor reads and sends.', where: M.config }, { name: 'Unit Number', value: '17', required: true, need: 'everything this editor reads and sends.', where: M.config, more: 'The number less 1 is the SysEx device ID on this page: 16 for 17.' },
      { name: 'Program change Rx/Tx', value: 'On', need: 'Play on the Performance page.', where: M.config, more: 'Program changes on Basic Channel 1 then select performances, in the order of its page Performance MIDI Map.' },
    ],
    recognise: (b) => { const x = dataOf(b); return !!x && b[3] === 0x53 && !!placeOf(x.at); }, isOwn: isUnit, isRequest: (b) => isUnit(b) && b[4] === 0x11, describe, simulate: () => simulator(M), libraryItems: itemsOf,
    sendQuestion: (msgs) => { const l = msgs.map(dataOf).filter(Boolean).map((x) => placeOf(x.at)?.key); return l.includes('sample') ? 'These messages hold the settings of samples, with their places in memory. They fit only the samples they were read with. Send them anyway?' : l.includes('phrases') ? `This replaces the phrases in the ${model}. Stop its phrase sequencer first. Send them?` : null; },
    fullDump: [step('volume', 'Volume name', 0, 1), step('perf', 'Performances', 0, PERFS), step('perf', 'Performances', 32, 1, 'Performance', 128), ...steps('ext', 'Performances', 32, 'Performances, part settings'), ...steps('patch', 'Patches', 32), ...steps('partial', 'Partials', 51), ...steps('sample', 'Sample settings', 128), step('phrases', 'Phrase memory', 0, 1)],
    afterFullDump, objects: [perf, patch, partial, sample, phrases, volume], pages: [diskSamples],
    midiNotes: ['Notes, velocity, pitch bend, modulation, hold, volume, aftertouch and one more controller, on the channels of the parts.', 'Program changes on the channel of a part select its patch; on the Basic Channel they select a performance.', 'Samples go in and out as MIDI sample dumps, 16 bits.', 'Set on the unit only: the pages MIDI Config, System and SCSI, the sampling settings, and the program numbers of performances.'],
  };
  def._test = { cur, R, stateOf, M, setKeys, itemsOf };
  return def;
}
