// Akai Z4, Z8 (2002) and MPC4000 (2002): samplers of one family, with one protocol (akai-z48-protocol.js). Programs of up to
// 128 keygroups with 4 zones each, multis of up to 128 parts, 4 effects, samples (their settings; the waves do not travel
// over MIDI). Checked by running their OSes, Z8 1.45 and MPC4000 1.71 (tools/akai/z48_machine.py, check_z48.mjs);
// docs/devices/akai-mpc4000.md. akai-z4.js (both Z models) and akai-mpc4000.js are made here.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, paramIO, clamp, tidy, adsr } from './translate-helpers.js';
import { wireMs } from './akai-sampler-common.js';
import * as X from './akai-z48-protocol.js';
import * as L from './akai-z48-lists.js';
import { programParams, programLayout, multiParams, sampleParams, setupTable, setupParams, maskParams, fxParams, MAX_KG, MAX_PARTS } from './akai-z48-params.js';
import { simulator } from './akai-z48-sim.js';
import { sampleFilesPage } from './akai-sample-files.js';

const { newKeygroup, g16, p16, P, K, Z, M, T, H, gName, pName, message, parse, NONE } = X;
const SEC = { programs: 0x14, multis: 0x18, samples: 0x1c }, ONE = { programs: 'program', multis: 'multi', samples: 'sample' };
const same = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);
const ERRORS = { 0: 'it does not know this', 2: 'the name is taken or empty', 3: 'the message was not understood', 4: 'a value is out of range', 256: 'the name is taken', 257: 'it is not there', 258: 'the program is of another type' };
const EMPTY_FX = 0; // NO EFFECT

// ------------------------------------------------------------------ new ones, as the units make them
export function newProgram(kgs = 1, name = 'PROGRAM', drum = false, mpc = false) {
  const n = drum ? MAX_KG : kgs, d = new Uint8Array(X.HEAD + X.KG * n); pName(d, name);
  const set = (item, v, i = null) => p16(d, P.at(item, i), v); set(3, drum ? 1 : 0); set(0x0a, drum ? 0 : 1); set(0x0c, -60); set(0x10, 64); set(0x11, 1); set(0x40, 2); set(0x41, 2); set(0x46, 1);
  for (let i = 0; i < 96; i++) set(0x18, mpc ? MPC_PADS[i] : i, i); PINS0.forEach(([s, t], p) => { set(0x21, s, p); set(0x22, t, p); });
  for (let k = 0; k < n; k++) d.set(newKeygroup(drum ? k : null, mpc), X.kgAt(k)); return d;
}
const PINS0 = [[6, 1], [12, 14], [9, 3], [1, 5], [4, 5], [13, 3], [5, 31]];
const MPC_PADS = [37, 36, 42, 82, 40, 38, 46, 44, 48, 47, 45, 43, 49, 55, 51, 53, 54, 69, 81, 80, 65, 66, 76, 77, 56, 62, 63, 64, 73, 74, 71, 39, 52, 57, 58, 59, 60, 61, 67, 68, 70, 72, 75, 78, 79, 35, 41, 50, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114];
export function newMulti(parts = 8, name = 'MULTI') {
  const d = new Uint8Array(X.MHEAD + X.PART_SIZE * parts), m = (item, v, i = null) => p16(d, M.at(item, i), v); pName(d, name); m(0x32, 100); m(0x34, 1000); m(0x36, 7000);
  for (let q = 0; q < 8; q++) { m(0x53, 1, q); m(0x54, -100, q); m(0x55, 100, q); } for (let c = 0; c < X.FX; c++) { p16(d, X.fxAt(c, 1), c); p16(d, X.fxAt(c, 2), 1); }
  for (let i = 0; i < parts; i++) d.set(newPart(i), X.partAt(i)); return d;
}
function newPart(i) { const d = new Uint8Array(X.PART_SIZE), t = (item, v) => p16(d, T.at(item, 0), v); t(0x10, i % 32); t(0x15, 50); t(0x17, -400); t(0x1b, 127); t(0x1c, 1); return d; }
const joinKg = (d, kgs) => { const o = new Uint8Array(X.HEAD + X.KG * kgs.length); o.set(d.subarray(0, X.HEAD)); kgs.forEach((k, i) => o.set(k, X.kgAt(i))); return o; }, kgsOf = (d) => Array.from({ length: X.kgCount(d) }, (_, k) => d.slice(X.kgAt(k), X.kgAt(k + 1)));
const joinParts = (d, l) => { const o = new Uint8Array(X.MHEAD + X.PART_SIZE * l.length); o.set(d.subarray(0, X.MHEAD)); l.forEach((p, i) => o.set(p, X.partAt(i))); return o; }, partsOf = (d) => Array.from({ length: X.partCount(d) }, (_, i) => d.slice(X.partAt(i), X.partAt(i + 1)));
export const okProgram = (d) => d?.length >= X.HEAD + X.KG && (d.length - X.HEAD) % X.KG === 0, okMulti = (d) => d?.length >= X.MHEAD + X.PART_SIZE && (d.length - X.MHEAD) % X.PART_SIZE === 0;

/** The programs, multis and sample settings among messages, each from the message that makes it on. */
export function objectsOf(msgs) {
  const out = []; let at = null;
  for (const m of msgs) {
    const p = parse(m); if (!p || p.code !== null) { at = null; continue; }
    if ((p.sec === 0x14 || p.sec === 0x18) && p.item === 0x40) {
      const n = X.decode('w', p.data)[0], name = X.decode('s', p.data, 2)[0], multi = p.sec === 0x18; if (n < 1 || n > 128) { at = null; continue; }
      const data = multi ? newMulti(n, name) : newProgram(n, name);       out.push(at = { object: multi ? 'multi' : 'program', name, data, msgs: [m] }); continue;
    }
    const u = X.unbatch(m); if (!u?.set) { at = null; continue; }
    if (u.kind === 'sample') { const name = null; if (at?.object !== 'sample' || same(u.entries[0]?.slice(0, 1), [0x01])) out.push(at = { object: 'sample', name, data: new Uint8Array(X.SAMPLE_SIZE), msgs: [] }); if (X.setSample(at.data, u)) at.msgs.push(m); continue; }
    if (at?.object === 'program' && u.kind === 'program' && u.entries[0][0] === X.TYPE) { if (u.entries[0][1] === 1 && !X.isDrum(at.data)) { const d = newProgram(1, at.name, true); d.set(at.data.subarray(0, X.HEAD)); p16(d, P.at(3), 1); at.data = d; } at.msgs.push(m); continue; }
    if (at && (at.object === 'program' ? X.setProgram(at.data, u) : at.object === 'multi' && X.setMulti(at.data, u))) at.msgs.push(m);
  }
  return out;
}

// ------------------------------------------------------------------ the shared synth model
const FAMILY = 'akai-z48', FTYPE = (t) => { const n = L.FILTERS[t][1]; return /HP/.test(n) ? 'hpf' : /BP/.test(n) ? 'bpf' : 'lpf'; }, SLOPE = (t) => Number(/^(\d)-POLE/.exec(L.FILTERS[t][1])?.[1] ?? 0) * 6;
const WAVES = ['triangle', 'sine', 'square', 'saw', 'saw', 'sample-hold'];
function translator(id, params) {
  const own = params.filter((p) => p.section === 'common' || p.section === 'kg1'), { get } = paramIO(own), u = (d, k) => get(d, k) / 100;
  const level = (d, s, t) => { for (let p = 0; p < X.PINS; p++) if (g16(d, P.at(0x21, p)) === s && g16(d, P.at(0x22, p)) === t) return X.s8(d[X.levelAt(0, p)]) / 100; return 0; };
  /** Connect source s to destination t at level v (-1..1) in every keygroup: the connection there is, or a free one. */
  const connect = (d, s, t, v) => { if (s === L.S.filtEnv && v < 0) return false;  const l = Array.from({ length: X.PINS }, (_, p) => p), p = l.find((q) => g16(d, P.at(0x21, q)) === s && g16(d, P.at(0x22, q)) === t) ?? (v ? l.find((q) => !g16(d, P.at(0x21, q)) && !g16(d, P.at(0x22, q))) : undefined); if (p === undefined) return !v; p16(d, P.at(0x21, p), s); p16(d, P.at(0x22, p), t); for (let k = 0; k < X.kgCount(d); k++) d[X.levelAt(k, p)] = clamp(v * 100, -100, 100) & 255; return true; };
  return {
    toCommon: (d) => {
      const t = get(d, 'fType_1');
      return {
        model: COMMON_MODEL, kind: 'patch', name: gName(d), voice: { mode: get(d, 'poly') > 1 ? 'poly' : 'mono', portamento: { on: !!get(d, 'porta'), time: get(d, 'portaRate') / 100 }, bendUp: get(d, 'bendUp'), bendDown: get(d, 'bendDown') },
        osc: [{ wave: `sample:${FAMILY}`, coarse: get(d, 'transpose') + Math.round((get(d, 'tune') + get(d, 'kTune_1') + get(d, 'z1Tune_1')) / 100), fine: ((v) => v - 100 * Math.round(v / 100))(get(d, 'tune') + get(d, 'kTune_1') + get(d, 'z1Tune_1')) }], mix: { balance: -1 },
        pitch: { lfo1: level(d, L.S.lfo1, L.D.pitch), env: level(d, L.S.auxEnv, L.D.pitch) },
        filter: { type: FTYPE(t), ...(SLOPE(t) ? { slope: SLOPE(t) } : {}), cutoff: t ? u(d, 'cutoff_1') : 1, resonance: get(d, 'reso_1') / 64, keyFollow: level(d, L.S.key, L.D.cutoff), envDepth: level(d, L.S.filtEnv, L.D.cutoff), env: adsr(u(d, 'fR1_1'), u(d, 'fR3_1'), u(d, 'fL3_1'), u(d, 'fR4_1')) },
        amp: { level: (get(d, 'level') + 600) / 660, env: adsr(u(d, 'aAttack_1'), u(d, 'aDecay_1'), u(d, 'aSustain_1'), u(d, 'aRelease_1')) },
        lfo: ['1', '2'].map((n) => ({ wave: WAVES[get(d, `lfo${n}Wave_1`)] ?? 'triangle', rate: u(d, `lfo${n}Rate_1`), fade: u(d, `lfo${n}Delay_1`) })), velocity: { on: true, depths: { amp: level(d, L.S.velocity, L.D.amp) || level(d, 6, L.D.amp), filter: level(d, L.S.velocity, L.D.cutoff) } },
        extra: { family: FAMILY, model: id, program: toBase64(d), match: hashBytes(d.slice(X.NAME)) },
      };
    },
    fromCommon(c, from) {
      const r = emptyReport(), x = c.extra;
      if (x?.family === FAMILY && x.program) { const d = fromBase64(x.program); if (okProgram(d)) { r.mapped.push('the whole program with its keygroups'); r.approximated.push('its samples by name: load them too'); return { data: d, report: r }; } }
      const d = okProgram(from) ? Uint8Array.from(from) : newProgram(1, 'PROGRAM', false, id === 'akai-mpc4000'), o = (c.osc || []).find(Boolean) || {}, e = c.amp?.env || {}, f = c.filter || {}, z = c.velocity?.on === false ? {} : c.velocity?.depths || {}; if (c.name) pName(d, X.clean(c.name) || 'PROGRAM');
      const put = (set, k, v, what, m = 100, lo = 0) => { if (Number.isFinite(v)) set(d, k, clamp(v * m, lo, m), what); }, common = paramIO(params.filter((p) => p.section === 'common'), r).set;
      if (Number.isFinite(c.amp?.level)) common(d, 'level', clamp(c.amp.level * 660 - 600, -600, 60), 'level');
      if (Number.isFinite(o.coarse) || Number.isFinite(o.fine)) { const st = (Number(o.coarse) || 0) + 12 * (c.voice?.octave || 0); common(d, 'transpose', clamp(st, -36, 36), 'tuning'); common(d, 'tune', clamp(Number(o.fine) || 0, -100, 100)); }
      if (c.voice?.mode === 'mono' || c.voice?.mode === 'legato') { common(d, 'poly', 1, 'mono, as a polyphony of 1'); common(d, 'legato', c.voice.mode === 'legato' ? 1 : 0); } else if (c.voice?.mode === 'poly' && get(d, 'poly') < 2) common(d, 'poly', 64);
      if (c.voice?.portamento) { common(d, 'porta', c.voice.portamento.on ? 1 : 0, 'portamento'); put(common, 'portaRate', c.voice.portamento.time); }
      if (Number.isFinite(c.voice?.bendUp)) common(d, 'bendUp', clamp(Math.abs(c.voice.bendUp), 0, 24), 'pitch bend'); if (Number.isFinite(c.voice?.bendDown)) common(d, 'bendDown', clamp(Math.abs(c.voice.bendDown), 0, 24));
      const type = L.FILTERS.find(([, t]) => t === `${{ 6: 1, 12: 2, 24: 4, 36: 6 }[f.slope] ?? (f.type === 'hpf' ? 2 : 4)}-POLE ${{ hpf: 'HP', bpf: 'BP' }[f.type] ?? 'LP'}`)?.[0] ?? (f.type === 'bpf' ? 8 : f.type === 'hpf' ? 13 : 3);
      for (let k = 1; k <= X.kgCount(d); k++) {
        const { set } = paramIO(params.filter((p) => p.section === `kg${k}`), k === 1 ? r : emptyReport()), v = (key, ...a) => put(set, `${key}_${k}`, ...a);
        v('aAttack', e.attack, 'amp attack'); v('aDecay', e.decay, 'amp decay'); v('aSustain', e.sustain, 'amp sustain'); v('aRelease', e.release, 'amp release');
        if (Number.isFinite(f.cutoff)) { set(d, `fType_${k}`, type, 'filter type'); v('cutoff', f.cutoff, 'filter cutoff'); v('reso', f.resonance, 'resonance', 64); }
        if (f.env) { v('fR1', f.env.attack, 'filter attack'); set(d, `fL1_${k}`, 100); set(d, `fL2_${k}`, 100); set(d, `fR2_${k}`, 0); v('fR3', f.env.decay, 'filter decay'); v('fL3', f.env.sustain, 'filter sustain'); v('fR4', f.env.release, 'filter release'); set(d, `fL4_${k}`, 0); }
        for (const [i, l] of (c.lfo || []).slice(0, 2).entries()) if (l) { v(`lfo${i + 1}Rate`, l.rate, `LFO ${i + 1} rate`); v(`lfo${i + 1}Delay`, l.fade, `LFO ${i + 1} delay`); const w = { triangle: 0, sine: 1, square: 2, saw: 3, 'sample-hold': 5 }[l.wave]; if (w !== undefined) set(d, `lfo${i + 1}Wave_${k}`, w, `LFO ${i + 1} wave`); }
      }
      for (const [s, t, v, what] of [[L.S.lfo1, L.D.pitch, c.pitch?.lfo1, 'vibrato'], [L.S.auxEnv, L.D.pitch, c.pitch?.env, 'envelope to pitch'], [L.S.key, L.D.cutoff, f.keyFollow ?? f.keyTrack, 'filter key follow'], [L.S.filtEnv, L.D.cutoff, f.envDepth, 'filter envelope amount'], [L.S.velocity, L.D.amp, z.amp, 'velocity to amplitude'], [L.S.velocity, L.D.cutoff, z.filter, 'velocity to filter']]) if (Number.isFinite(v)) { if (connect(d, s, t, v)) r.mapped.push(what); else r.dropped.push(v < 0 && s === L.S.filtEnv ? `${what}: it cannot be negative` : `${what}: no connection is free`); }
      r.dropped.push('the waves: it plays the samples of the program it starts from'); if (c.effects?.modulation?.level || c.effects?.delay?.level) r.dropped.push('effects'); return { data: d, report: tidy(r) };
    },
  };
}

// ------------------------------------------------------------------ talking to it
let refs = 0;
const nextRef = () => { refs = (refs + 1) & 0x3fff; return refs; };
const states = new WeakMap(), stateOf = (x) => { const key = x?.loadedKeys ?? x?.loaded ?? x ?? states; if (!states.has(key)) states.set(key, { program: null, multi: null, sample: null }); return states.get(key); };
async function busy(api, f) { try { return await f(); } finally { api.g.setBusy?.(0); } }
const says = (r) => (r?.code === 0x45 ? ERRORS[X.decode('w', r.data)[0]] ?? `error ${X.decode('w', r.data)[0]}` : r?.code === 0x52 ? 'its answer was not whole' : 'no answer');

/** What a unit needs after a message before the next one, in ms. Sent without a pause, messages pile up: past about 95 the Z8 loses
 *  some, past 20 long ones the MPC4000 stops answering at all (both checked). About twice what the emulated units need. */
export function gapAfter(b, mpc) {
  const p = parse(b); if (!p || p.code !== null) return 0; const u = X.unbatch(b), wire = b.length * 0.32;
  if (!u) return p.item === 0x40 && p.sec !== 0x33 ? 300 : 20; if (!u.set) { const back = 24 + u.entries.reduce((a, [i]) => a + (u.kind === 'sample' ? 10 : u.kind === 'program' && i === 0x20 ? 9 : (u.kind === 'zone' && i === 1) || (u.kind === 'multi' && i === 0x0a) ? 22 : 4), 0); return Math.max(8, back * 0.4 - wire + 20, u.entries.length * (mpc ? 1.5 : 1)); }
  const [i] = u.entries[0]; if (u.kind === 'program' && (i === X.TYPE || i === 0x09)) return 400; if (u.kind === 'multi' && i === 0x0f) return 300; if (p.ref !== null) return 0; // (exchange waits for the answers)
  return Math.max(8, u.entries.length * (u.kind === 'fx' && i === 0x31 ? 40 : mpc ? 7 : 4) + 10 - wire);
}
/** Send bodies one after another, a few ahead of their answers, and gather those. */
function exchange(api, bodies, { ms = 2500, title = null } = {}) {
  const tr = api.g.transport; if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.')); if (!bodies.length) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const out = new Array(bodies.length).fill(null), at = new Map(); let room = null, ahead = 0; let left = bodies.length, timer = null, sent = false, shown = 0;
    const end = (e) => { clearTimeout(timer); off?.(); if (e) reject(e); else resolve(out); }, arm = () => { clearTimeout(timer); if (sent) timer = setTimeout(() => end(), ms); };
    const off = tr.on('sysex', (raw) => {
      const p = parse(raw); if (!p || p.code === null || !at.has(p.ref)) return; arm(); if (p.code === 0x4f) return;
      const i = at.get(p.ref); at.delete(p.ref); out[i] = p; left--; ahead -= bodies[i].length + 7; room?.(); if (title && performance.now() - shown > 300) { shown = performance.now(); api.g.setBusy?.(1, `${title}: ${Math.round((100 * (bodies.length - left)) / bodies.length)}%`); } if (!left) end();
    });
    (async () => { let last = null; const t0 = performance.now(); for (const [i, b] of bodies.entries()) { if (api.g.stoppedSince?.(t0)) throw new Error('Stopped.'); if (at.size && (at.size >= 6 || ahead + b.length > 700)) { let t; await Promise.race([new Promise((k) => { room = () => { if (at.size < 6 && ahead + b.length <= 700) k(); }; }), new Promise((k) => { t = setTimeout(k, ms, 1); })]).then((late) => { if (late) throw late; }).catch(() => { at.clear(); ahead = 0; }); clearTimeout(t); room = null; } ahead += b.length + 7; const r = nextRef(); at.set(r, i); last = await api.g.client.send(message(b, r)); } sent = true; const wait = Math.max(0, (last?.at ?? 0) - performance.now()) + wireMs(bodies.at(-1).length + 7); setTimeout(() => { if (left) arm(); }, wait); })().catch(end);
  });
}

export function makeDef({ id, model, mpc, os, setup, extra = {} }) {
  const cur = { g: null, cat: null, program: 0, multi: 0, sample: 0, kg: 0, ch: 0, pending: new Map() }, S = setupTable(mpc), LINKS = mpc ? 6 : 8;
  const pParams = programParams(cur, mpc), mParams = multiParams(cur, mpc, LINKS), tr = translator(id, pParams);
  const forget = (...l) => { for (const k of l) cur.g?.loadedKeys?.delete(k); }, silent = () => new Error(`The ${model} does not answer. Connect its MIDI IN and MIDI OUT${mpc ? ', and set MIDI in Destination to SAMPLER A (Connect page)' : ''}.`);
  const one = async (api, body, o) => (await exchange(api, [body], o))[0];
  async function must(api, bodies, what, o) { const r = await exchange(api, bodies, o), bad = r.findIndex((x) => !x || x.code === 0x45); if (bad >= 0) throw new Error(`The ${model} did not take ${what}: ${says(r[bad])}.`); return r; }
  /** The names it holds, with their handles. */
  async function catalog(api) {
    cur.g = api.g; const r = await exchange(api, [[0x14, 2, 2], [0x18, 2, 2], [0x1c, 2, 2]]); if (!r[0]) throw silent();
    const l = r.map((x) => { const v = x?.code === 0x52 ? handles(x.data) : []; return v; }); const was = cur.cat; cur.cat = { programs: l[0], multis: l[1], samples: l[2] };
    // the lists are sorted by name: the one chosen may have moved
    for (const k of ['program', 'multi', 'sample']) { const n = `${k}s`, h = was?.[n][cur[k]]?.h, i = h ? cur.cat[n].findIndex((x) => same(x.h, h)) : -1; cur[k] = i >= 0 ? i : clamp(cur[k], 0, Math.max(0, cur.cat[n].length - 1)); } return cur.cat;
  }
  /** {handle 4 bytes, name} of a list. */
  function handles(b) { const out = []; for (let i = b[0] === 0x20 ? 1 : 0; i + 5 < b.length;) { if (b[i] !== 4) break; const h = [...b.slice(i + 1, i + 5)], [name, n] = X.decode('s', b, i + 6); out.push({ h, name }); i += 6 + n; } return out; }
  const none = (what) => new Error(`The ${model} holds no ${what}.`), vals = (r) => (r?.code === 0x52 ? X.values(r.data) : null);
  async function gather(api, asks, d, what, title) { const r = await exchange(api, asks.map((a) => a.body), { title }); asks.forEach((a, i) => { if (!a.take(d, vals(r[i]))) throw new Error(`The ${model} did not send ${what}: ${says(r[i])}.`); }); return d; }
  /** How many keygroups a program has and which connections it uses. */
  async function shape(api, h) {
    const [a, b, c] = await exchange(api, [...X.batches('program', false, h, 0, [[0x09]]), ...[0x21, 0x22].flatMap((i) => X.batches('program', false, h, 0, Array.from({ length: X.PINS }, (_, p) => [i, p])))].map((x) => x.body)), n = vals(a)?.[0], s = vals(b), t = vals(c);
    if (!n || !s || !t) throw new Error(`The ${model} did not send the program: ${says([a, b, c].find((x) => x?.code !== 0x52))}.`); return { n, pins: s.map((v, p) => (v && t[p] ? p : -1)).filter((p) => p >= 0) };
  }
  async function readProgram(api, i) { const e = cur.cat.programs[i], s = await shape(api, e.h), d = new Uint8Array(X.HEAD + X.KG * s.n); pName(d, e.name); return gather(api, X.programAsks(e.h, s.n, s.pins), d, `program "${e.name}"`, s.n > 4 ? `Reading "${e.name}"` : null); }
  async function partsIn(api, h) { const n = vals(await one(api, X.batches('multi', false, h, 0, [[0x0f]])[0].body))?.[0]; if (!n) throw new Error(`The ${model} did not send the multi.`); return n; }
  async function readMulti(api, i) { const e = cur.cat.multis[i], d = new Uint8Array(X.MHEAD + X.PART_SIZE * await partsIn(api, e.h)); pName(d, e.name); await gather(api, X.multiAsks(e.h, X.partCount(d)), d, `multi "${e.name}"`, `Reading "${e.name}"`); return gather(api, X.multiAsks2(e.h, d, fxParams), d, `multi "${e.name}"`, `Reading "${e.name}"`); }
  async function readSample(api, i) { const e = cur.cat.samples[i], d = pName(new Uint8Array(X.SAMPLE_SIZE), e.name); await gather(api, X.sampleAsks(e.h), d, `sample "${e.name}"`); return gather(api, X.sampleAsks2(e.h, d), d, `sample "${e.name}"`); }

  // ---------------------------------------------------------------- writing
  const progOver = (d, h) => [...X.programReset(h, X.isDrum(d) ? 1 : X.kgCount(d)), ...(X.isDrum(d) ? [X.typeBody(h, 1)] : []), ...X.programSets(d, h)], multiOver = (d, h) => [...X.multiReset(h, X.partCount(d)), ...X.multiSets(d, h, fxParams)];
  const what = { program: { list: 'programs', sec: 0x14, over: progOver, count: (d) => (X.isDrum(d) ? 1 : X.kgCount(d)), key: X.kgCount }, multi: { list: 'multis', sec: 0x18, over: multiOver, count: X.partCount, key: X.partCount } };
  const others = (list, i) => (cur.cat?.[list] || []).filter((_, k) => k !== i).map((x) => x.name);
  const unique = (name, taken) => { let s = X.clean(name) || 'NEW'; for (let n = 2; taken.some((t) => t.toLowerCase() === s.toLowerCase()); n++) s = `${(X.clean(name) || 'NEW').slice(0, X.NAME - 1 - String(n).length).trimEnd()} ${n}`; return s; };
  const took = (kind, d, ctx, i) => { stateOf(ctx)[kind] = { name: gName(d), n: what[kind].key(d) }; cur[kind] = i; };
  const own = (kind, d, ctx) => { const s = stateOf(ctx)[kind]; return !!s && s.name === gName(d) && s.n === what[kind].key(d); };
  const handleNow = (kind) => cur.cat?.[what[kind].list][cur[kind]]?.h;
  /** Over the one chosen. */
  function sendOver(kind, d, ctx) {
    const w = what[kind], e = cur.cat?.[w.list][cur[kind]]; if (!e) throw new Error(`Read a ${kind} from the ${model} first, or use Add as new.`);
    const o = Uint8Array.from(d), name = unique(gName(d), others(w.list, cur[kind])); pName(o, name); const rename = name === e.name ? [] : [[w.sec, 0x0d, ...e.h, ...X.encode('s', name)]]; e.name = name; took(kind, o, ctx, cur[kind]); if (cur.g?.objectData) cur.g.objectData[kind] = o; return [...rename, ...w.over(o, e.h)].map((b) => message(b));
  }
  async function addNew(kind, api, given) {
    const w = what[kind], c = await catalog(api), d = Uint8Array.from(given); pName(d, unique(gName(d), c[w.list].map((x) => x.name)));
    const r = await one(api, X.createBody(kind, w.count(d), gName(d))), h = r?.code === 0x52 ? [...r.data.slice(1, 5)] : null; if (!h) throw new Error(`The ${model} did not make it: ${says(r)}.`);
    const sets = kind === 'program' ? [X.typeBody(h, X.isDrum(d) ? 1 : 0), ...X.programSets(d, h)] : X.multiSets(d, h, fxParams), a = await exchange(api, sets, { title: `Sending "${gName(d)}"` }), bad = a.filter((x) => !x || x.code === 0x45);
    await catalog(api); const i = c && cur.cat[w.list].findIndex((x) => same(x.h, h)); took(kind, d, api.g, Math.max(0, i)); if (kind === 'program') forget('multi'); api.setData?.(d); api.refresh?.();
    if (bad.length) api.toast(`"${gName(d)}" added, but ${bad.length} of its messages were refused (${says(bad[0])})${kind === 'multi' ? ': its programs must be in the unit first' : ''}.`, 'warn', 9000); else api.toast(`"${gName(d)}" added.`, 'good', 4000);
  }
  const reload = async (kind, api) => { const d = kind === 'program' ? await readProgram(api, cur.program) : await readMulti(api, cur.multi); took(kind, d, api.g, cur[kind]); api.setData?.(d); api.refresh?.(); return d; };
  const needOwn = (kind, api) => { if (cur.cat && own(kind, api.data, api.g)) return true; api.toast(`This ${kind} is not in the ${model} yet: use Send or Add as new first.`, 'warn', 6000); return false; };
  async function remove(kind, api) {
    const w = what[kind], c = await catalog(api), i = cur[kind], e = c[w.list][i]; if (!e) throw none(kind);
    if (!(await api.confirm(`Delete ${kind}`, `Deletes ${kind} "${e.name}" from the ${model}'s memory. ${kind === 'program' ? 'Its samples stay; parts of multis that play it fall silent' : 'Its programs stay'}. The disk is not touched.`, 'Delete'))) return;
    await busy(api, async () => { await must(api, [[w.sec, 0x0b, ...e.h]], 'that'); await catalog(api); forget('multi', 'program'); stateOf(api.g)[kind] = null; if (cur.cat[w.list].length) await reload(kind, api); else api.refresh?.(); api.toast(`"${e.name}" deleted.`, 'good', 4000); });
  }
  const kgText = (d, k) => { const b = X.kgAt(k); return `${k + 1}: ${L.noteName(g16(d, b + K.at(4)))} to ${L.noteName(g16(d, b + K.at(5)))}, ${gName(d, b + Z.at(1, 1)) || 'no sample'}`; }, kgOptions = (d) => Array.from({ length: X.kgCount(d) }, (_, k) => ({ value: String(k), label: `Keygroup ${kgText(d, k)}` }));
  async function addKeygroup(api) {
    if (!needOwn('program', api)) return; const d = Uint8Array.from(api.data), n = X.kgCount(d); if (X.isDrum(d) || n >= MAX_KG) { api.toast(X.isDrum(d) ? 'A DRUM program has a keygroup for every note.' : `A program has at most ${MAX_KG} keygroups.`, 'warn', 5000); return; }
    const r = await api.form('Add keygroup', [{ key: 'from', label: 'Copy of', type: 'select', value: String(n - 1), options: [...kgOptions(d), { value: 'new', label: 'None: a plain one' }] }], 'Add'); if (!r) return;
    const o = joinKg(d, [...kgsOf(d), r.from === 'new' ? newKeygroup(null, mpc) : kgsOf(d)[Number(r.from)]]); await busy(api, async () => { await must(api, progOver(o, handleNow('program')), 'the keygroup', { title: 'Adding' }); took('program', o, api.g, cur.program); api.setData?.(o); api.refresh?.(); api.toast(`Keygroup ${n + 1} added.`, 'good', 4000); });
  }
  async function deleteKeygroup(api) {
    if (!needOwn('program', api)) return; const d = Uint8Array.from(api.data), n = X.kgCount(d); if (X.isDrum(d) || n < 2) { api.toast(X.isDrum(d) ? 'A DRUM program has a keygroup for every note.' : 'A program has at least one keygroup.', 'warn', 5000); return; }
    const r = await api.form('Delete keygroup', [{ key: 'n', label: 'Keygroup', type: 'select', value: String(n - 1), options: kgOptions(d) }], 'Delete'); if (!r) return;
    await busy(api, async () => { await must(api, [[0x14, 3, ...handleNow('program')], [0x14, 0x42, Number(r.n)]], 'that'); await reload('program', api); api.toast(`Keygroup ${Number(r.n) + 1} deleted.`, 'good', 4000); });
  }
  async function changeType(api) {
    if (!needOwn('program', api)) return; const drum = !X.isDrum(api.data); if (!(await api.confirm('Change type', drum ? 'Makes it a DRUM program: 128 keygroups, one for each note, the first ones as they are now.' : 'Makes it a KEYGROUP program with the 128 keygroups it has now. Delete those not needed.', 'Change'))) return;
    await busy(api, async () => { await must(api, [X.typeBody(handleNow('program'), drum ? 1 : 0)], 'that'); await reload('program', api); });
  }
  async function setParts(api) {
    if (!needOwn('multi', api)) return; const d = Uint8Array.from(api.data), n = X.partCount(d), r = await api.form('Number of parts', [{ key: 'n', label: 'Parts', type: 'select', value: String(n), options: Array.from({ length: MAX_PARTS }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })) }], 'Set', 'Parts past this number are lost.'); if (!r) return;
    await busy(api, async () => { await must(api, [X.partsBody(handleNow('multi'), Number(r.n))], 'that'); await reload('multi', api); });
  }

  // ---------------------------------------------------------------- changes as they are made
  const send = (kind, h, kg, entry) => message(X.batches(kind, true, h, kg, [entry])[0].body), entry = (u, v) => [u.item, ...(u.index === null || u.index === undefined ? [] : [u.index]), ...X.encode(u.type, v)];
  /** Ask for the rest of what a change moves; the answer lands in obj.receive. */
  const follow = (key, asks) => asks.map((a) => { const r = nextRef(); cur.pending.set(r, { key, take: a.take, later: [] }); if (cur.pending.size > 200) cur.pending.delete(cur.pending.keys().next().value); return message(a.body, r); });
  const receive = (key) => (raw, d) => { const p = parse(raw), f = p?.ref !== null && p?.code === 0x52 ? cur.pending.get(p.ref) : null; if (f?.key !== key) return null; cur.pending.delete(p.ref); const o = Uint8Array.from(d); if (!f.take(o, vals(p))) return null; for (const [q, v] of f.later) q.set(o, v); return o; };
  /** What is changed while an answer is on its way stands. */
  const noted = (key, f) => (p, v, d, ctx) => { for (const x of cur.pending.values()) if (x.key === key && p.set) x.later.push([p, v]); return f(p, v, d, ctx); };
  function programParam(p, v, d, ctx) {
    const u = p.io, h = handleNow('program'); if (!u || !h || !own('program', d, ctx)) return [];
    if (u.level !== undefined) return send('program', h, 0, [0x23, u.level, ...X.encode('w', Math.min(cur.kg, X.kgCount(d))), ...X.encode('sb', X.s8(d[X.levelAt(Math.max(0, cur.kg - 1), u.level)]))]);
    const m = send(u.kind, h, u.kg ?? 0, entry(u, u.name !== undefined ? gName(d, u.name) : v)); if (u.kind === 'program' && u.item === 0x21) return [m, ...follow('program', X.pinAsks(h, X.kgCount(d), u.index))]; return u.kind === 'program' && u.item === 0x31 ? [m, ...follow('program', X.scaleAsks(h))] : m; // (the user scale starts from the one chosen)
  }
  function multiParam(p, v, d, ctx) {
    const u = p.io, h = handleNow('multi'); if (!u || !h || !own('multi', d, ctx)) return [];
    if (u.fx === undefined) { const m = send('multi', h, 0, entry(u, u.name !== undefined ? gName(d, u.name) : v)); const items = { 0x11: [0x11, 0x12], 0x12: [0x11, 0x12], 0x10: [0x40], 0x40: [0x40] }[p.section?.startsWith('part') ? u.item : -1]; if (!items) return m; const l = follow('multi', X.partAsks(h, X.partCount(d), items));
      // a channel whose filter is now on, or that a part moved to: what it ignores was not read before
      if (u.item === 0x40 ? v : u.item === 0x10) l.push(...follow('multi', X.multiAsks2(h, d, () => 0, [u.item === 0x10 ? v : g16(d, X.partAt(u.index) + T.at(0x10, 0))]))); return [m, ...l]; }
    const c = u.fx; if (u.item === 0x50) return send('fx', h, 0, [0x50, c, 0, u.param, ...X.encode('sd', v)]); if (u.item !== 0x31) return send('fx', h, 0, [u.item, c, ...(u.item === 0x40 ? [0] : []), v]);
    const one = X.multiAsks2(h, (() => { const x = newMulti(1); for (let i = 0; i < X.FX; i++) p16(x, X.fxAt(i, 3), i === c ? v : EMPTY_FX); return x; })(), (e) => (e === v ? fxParams(e) : 0)); return [send('fx', h, 0, [0x31, c, 0, ...X.encode('w', v)]), ...follow('multi', one)];
  }
  function sampleParam(p, v, d, ctx) { const u = p.io, e = cur.cat?.samples[cur.sample]; if (!u || !e || stateOf(ctx).sample !== gName(d)) return []; return [send('sample', e.h, 0, entry(u, v)), ...([0x20, 0x21, 0x26].includes(u.item) || (u.item >= 0x30 && u.item < 0x43) ? follow('sample', [...X.sampleAsks(e.h), ...X.sampleAsks2(e.h, d)]) : [])]; }

  // ---------------------------------------------------------------- pages
  const listOf = (l) => () => (cur.cat?.[l].length ? cur.cat[l].map((x, i) => [i, `${i + 1} ${x.name}`]) : [[0, '1']]);
  const target = (kind, label) => ({ label, title: `The ${kind} of the ${model} edited here`, options: listOf(`${kind}s`), value: () => cur[kind], set: (v) => { cur[kind] = Number(v); if (kind === 'multi') forget('mask'); } });
  const nameField = (kind) => ({ length: X.NAME, chars: X.CHARS, help: 'Up to 20 characters. Not " * / : < > ? \\ |', get: (d) => gName(d), set: (d, t) => pName(Uint8Array.from(d), unique(t, others(`${kind}s`, cur[kind]))),
    send: (d, ctx, before) => { const e = cur.cat?.[`${kind}s`][cur[kind]], mine = kind === 'sample' ? stateOf(ctx).sample === gName(before) : own(kind, before, ctx); if (!e || !mine) return null; e.name = gName(d); if (kind === 'sample') { stateOf(ctx).sample = e.name; forget('program'); } else { took(kind, d, ctx, cur[kind]); if (kind === 'program') forget('multi'); } return message([SEC[`${kind}s`], 0x0d, ...e.h, ...X.encode('s', e.name)]); } });
  const warning = (kind) => () => { const d = cur.g?.objectData?.[kind], there = cur.g?.loadedKeys?.has(kind); return d && there && !own(kind, d, cur.g) ? `This ${kind} is not in the ${model}: Send puts it over the one selected, Add as new keeps both.` : !there ? `No ${kind} was read from the ${model} yet: changes are not sent.` : null; };
  const forgets = `The ${model} forgets everything when it is switched off: save to its disk or in the Branch Library.`;
  const sendAll = (kind) => ({ memory: true, label: 'Send', title: `Send this ${kind} to the ${model}, over the one selected`, question: () => { const e = cur.cat?.[`${kind}s`][cur[kind]]; return e ? `Replaces ${kind} "${e.name}" in the ${model}.` : ''; }, build: (d, ctx) => sendOver(kind, d, ctx) });
  const fetcher = (kind, f) => (api) => busy(api, async () => { const c = await catalog(api); if (!c[`${kind}s`].length) throw new Error(`The ${model} holds no ${kind}. ${kind === 'sample' ? 'Load or record one on it' : 'Use Add as new to put this one there'}.`); const d = await f(api, cur[kind]); if (kind === 'sample') stateOf(api.g).sample = gName(d); else took(kind, d, api.g, cur[kind]); return d; });
  const env = (x) => ({ envelope: (ps) => { const k = (t) => ps.find((p) => p.key.startsWith(`${x}${t}_`))?.key; return k('R1') ? { times: [1, 2, 3, 4].map((n) => k(`R${n}`)), levels: [1, 2, 3, 4].map((n) => k(`L${n}`)), sustain: 2 } : false; } });

  const kitCols = [['z1Sample', 'Sample'], ['kLevel', 'Level'], ['z1Pan', 'Pan'], ['kTune', 'Tune'], ['aAttack', 'Attack'], ['aDecay', 'Decay'], ['aRelease', 'Release'], ['fType', 'Filter'], ['cutoff', 'Cutoff freq'], ['mute', 'Mute Group'], ['z1Out', 'Output'], ['trigger', 'Play Trigger']];
  const byKey = new Map(pParams.map((p) => [p.key, p]));
  const program = {
    key: 'program', page: 'Program', icon: '▤', label: 'Program', autoLoad: true, init: () => newProgram(1, 'PROGRAM', false, mpc), params: pParams, layout: programLayout, cols: 3, target: target('program', 'Program'),
    sections: [{ key: 'common', label: 'Program' }, { key: 'drum', label: 'Drum table' }, { key: 'mod', label: 'Modulation' }, { key: 'pads', label: 'MPC pads' }, ...Array.from({ length: MAX_KG }, (_, i) => ({ key: `kg${i + 1}`, label: `Keygroup ${i + 1}` }))],
    name: (d) => gName(d), nameField: nameField('program'), fetch: fetcher('program', readProgram), warning: warning('program'), note: `${forgets} A long program takes a while: about 0.4 s a keygroup.`, sendParam: noted('program', programParam), receive: receive('program'), sendAll: sendAll('program'),
    groupInfo: { 'Filter envelope': env('f'), 'Aux envelope': env('x') },
    kit: { section: 'drum', label: 'Drum table', octave: -2, keepOrder: false,
      maps: (d) => (X.isDrum(d) ? [{ key: 'kit', label: 'Drum', kit: { label: gName(d), notes: Array.from({ length: MAX_KG }, (_, n) => n).filter((n) => gName(d, X.kgAt(n) + Z.at(1, 1)) || L.PADS.slice(0, 16).some((_, i) => g16(d, P.at(0x18, i)) === n)).map((n) => ({ note: n, label: L.PADS.filter((_, i) => g16(d, P.at(0x18, i)) === n).slice(0, 2).join(', ') || L.noteName(n), title: `Keygroup ${n + 1}` })) } }] : []),
      columns: kitCols.map(([key, label]) => ({ key, label })), param: (_m, col, note) => byKey.get(`${col}_${note + 1}`), channel: () => null, note: 'The rows are named by the MPC pads that play them. All settings of a pad: its keygroup, the note number + 1.' },
    actions: [{ label: 'Add as new', title: `Send this program to the ${model} beside the others`, run: (api) => busy(api, () => addNew('program', api, api.data)) }, { label: 'Add keygroup', title: 'One more keygroup, a copy or a plain one', run: addKeygroup }, { label: 'Delete keygroup', title: 'Take a keygroup out of the program', run: deleteKeygroup },
      { label: 'Change type', title: 'KEYGROUP or DRUM', run: changeType }, { label: 'Delete program', title: `Delete the program selected from the ${model}'s memory`, run: (api) => remove('program', api) }],
    toSyx: (d) => X.programFile(d), fromSyx: (l) => objectsOf(l).find((x) => x.object === 'program')?.data ?? null,
    generator: { send: 'params', parts: [{ key: 'env', label: 'Amp envelope', groups: ['Amp envelope'] }, { key: 'fenv', label: 'Filter envelope', groups: ['Filter envelope'] }, { key: 'aux', label: 'Aux envelope', groups: ['Aux envelope'] }, { key: 'filter', label: 'Filter', groups: ['Filter', 'Filter 2', 'Filter 3', 'Filter 4'] }, { key: 'lfo', label: 'LFOs', groups: ['LFO 1', 'LFO 2'] }, { key: 'out', label: 'Level and tuning', groups: ['Level', 'Pitch', 'Aftertouch', 'Portamento', 'Output'] }, { key: 'zones', label: 'Zones: level, pan, tune, filter', groups: ['Zone 1', 'Zone 2', 'Zone 3', 'Zone 4'] }] },
    ...tr,
  };
  const multi = {
    key: 'multi', page: 'Multi', icon: '⇶', label: 'Multi', mainlib: false, init: () => newMulti(), params: mParams, cols: 3, target: target('multi', 'Multi'),
    sections: [{ key: 'parts', label: 'Parts' }, { key: 'common', label: 'Multi' }, { key: 'fx', label: 'Effects' }, { key: 'qlink', label: 'Q-Link' }, ...Array.from({ length: MAX_PARTS }, (_, i) => ({ key: `part${i + 1}`, label: `Part ${i + 1}` }))],
    name: (d) => gName(d), nameField: nameField('multi'), fetch: fetcher('multi', readMulti), warning: warning('multi'), note: `${forgets} Effects need the effects board; without it they are kept but do nothing.`, sendParam: noted('multi', multiParam), receive: receive('multi'), sendAll: sendAll('multi'),
    multi: { tab: 'parts', label: 'Parts', count: (d) => X.partCount(d), section: (i) => `part${i + 1}`, partLabel: (i) => `Part ${i + 1}`, channels: L.CH32, columns: [{ label: 'Program', params: ['Program'], role: 'patch' }, { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Output', params: ['Output'] }, { label: 'FX', params: ['FX', 'Send'] }, { label: 'Mute', params: ['Mute'] }, { label: 'Solo', params: ['Solo'] }], note: 'Channels 1A to 16A are on MIDI IN A, 1B to 16B on MIDI IN B.' },
    actions: [{ label: 'Add as new', title: `Send this multi to the ${model} beside the others`, run: (api) => busy(api, () => addNew('multi', api, api.data)) }, { label: 'Number of parts', title: 'How many parts the multi has, 1 to 128', run: setParts }, { label: 'Delete multi', title: `Delete the multi selected from the ${model}'s memory`, run: (api) => remove('multi', api) }],
    toSyx: (d) => X.multiFile(d, fxParams), fromSyx: (l) => objectsOf(l).find((x) => x.object === 'multi')?.data ?? null,
  };
  const readMask = async (api) => { const h = (await catalog(api)).multis[cur.multi]?.h; if (!h) throw none('multi'); const d = new Uint8Array(X.TYPES_N), l = Array.from({ length: X.TYPES_N }, (_, t) => t), a = X.batches('multi', false, h, 0, l.map((t) => [0x42, cur.ch, t])); let i = 0; await gather(api, a.map((b) => { const from = i; i += b.entries.length; return { body: b.body, take: (x, v) => { if (v?.length !== b.entries.length) return false; x.set(v, from); return true; } }; }), d, 'the MIDI filter'); return d; };
  const mask = {
    key: 'mask', page: 'MIDI filter', icon: '⊘', label: 'MIDI filter', mainlib: false, generator: false, init: () => new Uint8Array(X.TYPES_N), size: X.TYPES_N, params: maskParams(), cols: 2, name: () => '', fetch: (api) => busy(api, () => readMask(api)),
    target: { label: 'MIDI channel', title: 'The channel whose messages are selected here', options: () => L.CH32, value: () => cur.ch, set: (v) => { cur.ch = Number(v); forget('mask'); } },
    note: () => `What multi "${cur.cat?.multis[cur.multi]?.name ?? ''}" ignores on this channel. It counts once MIDI filter is ON in a part on the channel (Multi page). Sysex switches all 16 channels of the port.`,
    sendParam: (p, v) => { const h = handleNow('multi'), d = cur.g?.objectData?.multi; if (!h) return []; if (d) { if (p.offset === 4) for (let c = cur.ch & 16, n = 0; n < 16; n++) X.setMask(d, c + n, 4, v); else X.setMask(d, cur.ch, p.offset, v); } return send('multi', h, 0, [0x42, cur.ch, p.offset, v]); },
  };
  const sample = {
    key: 'sample', page: 'Sample', icon: '♪', label: 'Sample settings', size: X.SAMPLE_SIZE, mainlib: false, generator: false, init: () => pName(new Uint8Array(X.SAMPLE_SIZE), 'SAMPLE'), params: sampleParams(), cols: 3, target: target('sample', 'Sample'), name: (d) => gName(d), nameField: nameField('sample'),
    fetch: fetcher('sample', readSample), sendParam: noted('sample', sampleParam), receive: receive('sample'), note: `${forgets} The wave itself does not travel over MIDI. Programs follow a sample that is renamed.`,
    warning: () => (cur.g?.loadedKeys?.has('sample') ? null : `No sample was read from the ${model} yet: changes are not sent.`),
    actions: [{ label: 'Play', title: 'Hear it on the unit', run: async (api) => { const e = cur.cat?.samples[cur.sample]; if (e) await exchange(api, [[0x1c, 3, ...e.h], [0x1c, 0x40, 100, 0]]); } }, { label: 'Stop', title: 'Stop playing', run: (api) => exchange(api, [[0x1c, 0x41]]) },
      { label: 'Delete sample', title: `Delete the sample selected from the ${model}'s memory`, run: async (api) => { const e = (await catalog(api)).samples[cur.sample]; if (!e) throw none('sample'); if (!(await api.confirm('Delete sample', `Deletes sample "${e.name}" from the ${model}'s memory. Programs that play it fall silent. The disk is not touched.`, 'Delete'))) return; await busy(api, async () => { await must(api, [[0x1c, 0x0b, ...e.h]], 'that'); await catalog(api); forget('program'); if (cur.cat.samples.length) { const d = await readSample(api, cur.sample); stateOf(api.g).sample = gName(d); api.setData?.(d); } api.refresh?.(); api.toast(`"${e.name}" deleted.`, 'good', 4000); }); } }],
  };
  // the unit's own settings: one item a message, sections 07 / 06 and 33 / 32
  const setupBody = (s, set, d) => [set ? s.sec : s.sec + 1, s.item, ...(s.index === null ? [] : [s.index]), ...(set ? X.encode(s.type, g16(d, s.at)) : [])], nameBody = (d) => [0x06, 0x01, ...X.encode('s', gName(d) || model)];
  const READ_ONLY = new Set(['clock', 'panelLock', 'playMode', 'padStart']); // not part of what is sent back as a whole
  const setupSets = (d) => [nameBody(d), ...S.items.filter((s) => !READ_ONLY.has(s.key)).map((s) => setupBody(s, true, d))];
  const setupAsks = () => [{ body: [0x07, 0x01], take: (d, v) => typeof v?.[0] === 'string' && !!pName(d, v[0].slice(0, X.NAME)) }, ...S.items.map((s) => ({ body: setupBody(s, false), take: (d, v) => { if (!Number.isFinite(v?.[0])) return false; p16(d, s.at, v[0]); return true; } }))];
  const initSetup = () => { const d = pName(new Uint8Array(S.size), model), D0 = { masterLevel: 7, progChange: 1, qlinkLocal: 1, noteDisplay: 1, waveFill: 1, defaults: 1, autoload: 1, scsi: 6, midiFile: 1, cdSpeed: 1, recNote: 60, recMon: 1, recThr: -48, contrast: 10, playNote: 60, playVel: 127, padCh: 9, padStart: 32, progMonitor: 1, sampMonitor: 2 }; for (const s of S.items) p16(d, s.at, /^padNote/.test(s.key) ? MPC_PADS[s.index] : D0[s.key] ?? 0); return d; };
  const setupOf = (msgs) => { const d = initSetup(); let n = 0; for (const m of msgs) { const p = parse(m); if (!p || p.code !== null) continue; if (p.sec === 6 && p.item === 1) { pName(d, X.decode('s', p.data)[0]); n++; continue; } const s = S.items.find((x) => x.sec === p.sec && x.item === p.item && (x.index === null || x.index === p.data[0])); if (s) { p16(d, s.at, X.decode(s.type, p.data, s.index === null ? 0 : 1)[0]); n++; } } return n ? d : null; };
  const isSetup = (b) => { const p = parse(b); return !!p && p.code === null && ((p.sec === 6 && p.item < 0x55) || p.sec === 0x32); };
  const setup_ = {
    key: 'setup', page: 'Setup', icon: '⚙', label: 'Settings of the unit', size: S.size, mainlib: false, generator: false, init: initSetup, params: setupParams(S).map((p) => (p.key === 'playMode' ? { ...p, options: p.options.slice(0, 3), dynamic: (d) => (p.get(d) === 3 ? { options: p.options } : {}) } : p)), cols: 3,
    sections: [{ key: 'unit', label: 'Unit' }, { key: 'record', label: 'Recording' }, ...(mpc ? [{ key: 'pads', label: 'Pads' }] : [])], name: (d) => gName(d), nameField: { label: 'Name of the unit', length: X.NAME, chars: X.CHARS, help: 'Up to 20 characters', get: (d) => gName(d), set: (d, t) => pName(Uint8Array.from(d), X.clean(t) || model), send: (d) => message(nameBody(d)) },
    fetch: (api) => busy(api, async () => { cur.g = api.g; const d = initSetup(), a = setupAsks(), r = await exchange(api, a.map((x) => x.body)); if (!r[0]) throw silent(); a.forEach((x, i) => x.take(d, vals(r[i]))); return d; }), receive: receive('setup'),
    sendParam: noted('setup', (p, v, d) => { const m = message(setupBody(p.item, true, d)); return p.key === 'recTime' ? [m, ...follow('setup', [{ body: setupBody(p.item, false), take: (o, x) => { if (!Number.isFinite(x?.[0])) return false; p16(o, p.item.at, x[0]); return true; } }])] : m; }),
    sendAll: { label: 'Send', title: 'Send these settings; the clock, the panel lock and the play mode are left as they are', build: (d) => setupSets(d).map((b) => message(b)) },
    actions: [{ label: 'Set the clock', title: 'Set its date and time from this computer', run: async (api) => { const t = new Date(); await must(api, [[0x20, (t.getFullYear() - 2000) & 127], [0x21, t.getMonth() + 1], [0x22, t.getDate()], [0x23, t.getDay()], [0x24, t.getHours()], [0x25, t.getMinutes()]].filter(([i]) => mpc ? i !== 0x20 : i !== 0x20).map((x) => [0x06, ...x]), 'the time'); api.toast('Date and time set. Set the year on the unit.', 'good', 4000); } }],
    toSyx: (d) => setupSets(d).map((b) => message(b)), fromSyx: setupOf,
  };

  // ---------------------------------------------------------------- files, dumps
  function libraryItems(msgs) {
    const out = objectsOf(msgs).map((x, i) => ({ key: `o${i}`, label: { program: 'Program', multi: 'Multi', sample: 'Settings of a sample' }[x.object], name: x.name ?? '', object: x.object, data: x.data, msgs: x.msgs })).filter((x) => x.object !== 'sample'), s = setupOf(msgs);
    if (s) out.push({ key: 'setup', label: 'Settings of the unit', name: gName(s), object: 'setup', data: s, msgs: msgs.filter(isSetup) }); return out;
  }
  const NAMES = { 0x44: 'done', 0x4f: 'received' };
  function describe(b) {
    const p = parse(b); if (!p) return null; if (p.code === 0x45) return `${model}: refused (${says(p)})`; if (NAMES[p.code]) return `${model}: ${NAMES[p.code]}`; const a = p.code === 0x52 ? 'answer, ' : '';
    if ((p.sec === 0x14 || p.sec === 0x18) && p.item === 0x40) return `${model}: ${a}new ${p.sec === 0x14 ? 'program' : 'multi'}${a ? '' : ` "${X.decode('s', p.data, 2)[0]}"`}`;
    const u = a ? null : X.unbatch(b); if (u) return `${model}: ${u.set ? 'set' : 'ask for'} ${{ sample: 'settings of a sample', zone: `zones of keygroup ${u.kg + 1}`, keygroup: `keygroup ${u.kg + 1}`, program: 'settings of a program', multi: 'settings of a multi', fx: 'effects of a multi' }[u.kind]}`;
    return `${model}: ${a}${{ 0x04: 'system', 0x06: 'set the unit', 0x07: 'settings of the unit', 0x14: 'programs', 0x18: 'multis', 0x1c: 'samples', 0x32: 'set recording', 0x33: 'recording', 0x60: 'sample', 0x61: 'keygroup', 0x62: 'program', 0x63: 'multi', 0x64: 'effects' }[p.sec] ?? `section ${p.sec.toString(16)}`}`;
  }
  const safe = (a, d, p) => { try { return a.take(d, vals(p)); } catch { return false; } };
  /** Requests with a number of their own, and what turns their answers into messages that can be sent back. */
  function step(label, extra, plan) {
    let asks = [], base = 0; const mine = (b) => { const p = parse(b); return p && p.ref !== null && p.ref >= base && p.ref < base + asks.length ? p : null; };
    return { label, quiet: 2500, timeout: 4000, silentOk: true, ...extra, bytes: () => { const l = plan().asks; asks = l; if (refs + l.length + 1 > 0x3fff) refs = 0; base = refs + 1; refs += l.length; return l.map((a, i) => message(a.body, base + i)); },
      accept: (b) => { const p = mine(b); return !!p && p.code !== 0x4f; }, expect: (got) => got.length >= asks.length,
      /** The answers as messages to send back; what is missing or was cut is asked for again. */
      rebuild: async (got, g) => { const pl = plan(), d = pl.blank(), by = new Map(got.map((m) => { const p = parse(m); return [p.ref - base, p]; })), bad = asks.filter((a, i) => !safe(a, d, by.get(i))); let whole = !bad.length; if (!whole && g) { const r = await exchange({ g }, bad.map((a) => a.body)); whole = bad.every((a, i) => safe(a, d, r[i])); } return whole || pl.partly ? pl.file(d) : null; } };
  }
  function dumpSteps() {
    const c = cur.cat ?? { programs: [], multis: [], samples: [] }, sh = cur.shapes ?? { programs: [], multis: [] };
    return [
      step('Settings of the unit', { seconds: mpc ? 4 : 2 }, () => ({ asks: setupAsks(), blank: initSetup, partly: true, file: (d) => setupSets(d).map((b) => message(b)) })),
      ...c.programs.map((e, i) => { const s = sh.programs[i] ?? { n: 1, pins: null }; return step(`Program ${i + 1} ${e.name}`, { entry: 'Programs', group: 'Programs', seconds: 0.6 + s.n * (0.3 + 0.012 * (s.pins?.length ?? X.PINS)) }, () => ({ asks: X.programAsks(e.h, s.n, s.pins), blank: () => pName(new Uint8Array(X.HEAD + X.KG * s.n), e.name), file: (d) => X.programFile(d) })); }),
      ...c.multis.map((e, i) => { const s = sh.multis[i]; return step(`Multi ${i + 1} ${e.name}`, { entry: 'Multis', group: 'Multis', separate: true, seconds: 1 + 0.06 * (s ? X.partCount(s) : 8) }, () => ({ asks: s ? [...X.multiAsks(e.h, X.partCount(s)), ...X.multiAsks2(e.h, s, fxParams)] : [], blank: () => pName(new Uint8Array(s?.length ?? X.MHEAD + X.PART_SIZE), e.name), file: (d) => X.multiFile(d, fxParams) })); }),
    ];
  }
  /** The names, how many keygroups each program has, and which effects and filters the multis use: the list of requests follows from them. */
  async function survey(g) {
    const api = { g }; await catalog(api); cur.shapes = { programs: [], multis: [] }; g.setBusy?.(1, 'Reading the names');
    try { for (const e of cur.cat.programs) cur.shapes.programs.push(await shape(api, e.h)); for (const e of cur.cat.multis) { const d = new Uint8Array(X.MHEAD + X.PART_SIZE * await partsIn(api, e.h)); cur.shapes.multis.push(await gather(api, X.multiAsks(e.h, X.partCount(d)), d, `multi "${e.name}"`)); } } finally { g.setBusy?.(0); }
  }
  // a program or multi from a file: into the one of its name, else new; the messages that follow go to the same one
  const sending = { h: null };
  const def = {
    coverage: `Edits what the ${model} sends over MIDI: programs (keygroups, zones, modulation), multis, effects, Q-Link, MIDI filter, sample and unit settings. Reads, sends, adds and deletes programs and multis. Samples as WAV files on its disks. No sound goes over its MIDI. Checked with its own OS ${os} in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x47] }, sds: false, minGap: 1, gapAfter: (b) => gapAfter(b, mpc), deviceId: false, identity: false, unitSetup: setup,
    recognise: (b) => { const p = parse(b); return !!p && p.code === null && (((p.sec === 0x14 || p.sec === 0x18) && p.item === 0x40) || !!X.unbatch(b)?.set || isSetup(b)); }, isOwn: X.isUnit,
    isRequest: (b) => { const p = parse(b); return !!p && p.code === null && (p.sec === 7 || p.sec === 0x33 || X.unbatch(b)?.set === false || ([0x14, 0x18, 0x1c].includes(p.sec) && p.item < 9 && p.item !== 3 && p.item !== 4)); },
    describe, simulate: () => simulator({ mpc, model, setup: S, initSetup, newProgram, newMulti, newPart, newKeygroup: (k) => newKeygroup(k, mpc), joinKg, kgsOf, joinParts, partsOf, readSetup: setupBody, fxParams }), libraryItems,
    skipOnSend: (b) => { const p = parse(b), u = X.unbatch(b); if (!p) return null; if (p.code !== null) return 'answer(s) that hold no settings'; if (u?.kind === 'sample') return 'settings of samples: open them on the Sample page'; return !cur.cat && (u || p.item === 0x40) && p.sec !== 6 && p.sec !== 0x32 ? 'part(s) of programs or multis: open the Program page first, so that they find their place' : null; },
    rewriteOnSend: (b) => {
      const p = parse(b); if (!p || p.code !== null || !cur.cat) return null; const u = X.unbatch(b);
      if ((p.sec === 0x14 || p.sec === 0x18) && p.item === 0x40) {
        const list = p.sec === 0x14 ? 'programs' : 'multis', n = X.decode('w', p.data)[0], name = X.decode('s', p.data, 2)[0], e = cur.cat[list].find((x) => x.name === name); forget('program', 'multi', 'mask'); sending.h = e?.h ?? NONE; sending.fresh = !e;
        if (!e) return null; return (list === 'programs' ? X.programReset(e.h, n) : X.multiReset(e.h, n)).map((x) => message(x));
      }
      if (u?.set && u.kind !== 'sample' && same(u.handle, NONE)) { const o = Uint8Array.from(b); o.set(sending.h ?? NONE, 6); return [o]; } return null;
    },
    awaitOnSend: (b) => {
      const p = parse(b); if (!p || p.code !== null || b[3]) return null; const made = (p.sec === 0x14 || p.sec === 0x18) && p.item === 0x40;
      if (p.sec >= 0x60 && same([...b.slice(6, 10)], NONE) && sending.made) b.set(sending.made, 6); // the handle the unit gave the one just made
      return { timeout: 3000, answer: (r) => { const a = parse(r); return !!a && a.code !== null && a.code !== 0x4f && a.sec === p.sec; }, ok: (r) => { const a = parse(r); if (made && a?.code === 0x52) { sending.made = [...a.data.slice(1, 5)]; cur.cat[p.sec === 0x14 ? 'programs' : 'multis'].push({ h: sending.made, name: X.decode('s', p.data, 2)[0] }); } return a?.code === 0x44 || a?.code === 0x52; } };
    },
    sendQuestion: (l) => { const n = l.filter((m) => { const u = X.unbatch(m); return (parse(m)?.item === 0x40 && [0x14, 0x18].includes(parse(m).sec)) || (u?.kind === 'program' && u.entries[0][0] === X.TYPE && u.entries[0][1] === 0 && !same(u.handle, NONE)); }).length; return n ? `Programs and multis of the same name in the ${model} are replaced, the others are added.` : null; },
    completeDump: async (g, { standard }) => { await survey(g); return standard(); }, beforeMissing: survey, completeDumpTitle: `Read every program, every multi and the settings of the ${model} and save them in the Branch Library`,
    get fullDump() { return dumpSteps(); },
    afterFullDump: async ({ g, results }) => { for (const r of results) if (r.step?.rebuild && r.count) { const l = await r.step.rebuild(r.messages, g); r.messages = l ?? []; r.count = r.messages.length; } },
    objects: [program, multi, mask, sample, setup_], pages: [sampleFilesPage(mpc ? 'mpc' : 'z48')],
    midiNotes: ['Notes, velocity, release velocity, pitch bend, aftertouch (channel and poly), controllers and program changes, on two MIDI inputs (channels 1A to 16A and 1B to 16B).'], ...extra,
  };
  def._test = { cur, S, exchange, catalog, readProgram, readMulti, readSample, survey, dumpSteps, addNew, sendOver, progOver, multiOver, stateOf, own, setupAsks, took }; return def;
}
