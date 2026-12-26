// Akai S5000 and S6000 (1998): samplers with one OS and one protocol (akai-s5000-protocol.js). Programs of up to 99 keygroups with
// 4 zones each, multis of 32, 64 or 128 parts with the effects of the EB20 board, the settings of samples (the waves do not travel
// over MIDI). Checked by running their OS 2.14 (tools/akai/s5000_machine.py, check_s5000.mjs); docs/devices/akai-s5000.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, paramIO, clamp, tidy, adsr } from './translate-helpers.js';
import { wireMs } from './akai-sampler-common.js';
import * as X from './akai-s5000-protocol.js';
import * as L from './akai-s5000-lists.js';
import { paramCount, defaults } from './akai-s5000-fx.js';
import * as F from './akai-s5000-params.js';
import { simulator } from './akai-s5000-sim.js';
import { sampleFilesPage } from './akai-sample-files.js';

const { newProgram, newMulti, newKeygroup, g16, p16, g32, p32, gName, pName, message, parse, NONE, P, K, Z, T, word } = X;
const MODEL = 'S5000/S6000', SEC = { program: [0x0a, 0x2a], multi: [0x0c, 0x2c], sample: [0x0e, 0x2e] };
const same = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]), equal = (a, b) => a.toLowerCase() === b.toLowerCase();
const ERRORS = { 0: 'it does not know this', 1: 'the message was not understood', 2: 'a value is out of range', 3: 'it cannot do that now', 4: 'it is not there, or the name has a character it refuses', 5: 'the name is taken or the memory is full', 6: 'it could not delete it', 129: 'the checksum was wrong', 385: 'there is no such keygroup' };

export { newProgram, newMulti };
const joinKg = (d, kgs) => { const o = new Uint8Array(X.HEAD + X.KG * kgs.length); o.set(d.subarray(0, X.HEAD)); kgs.forEach((k, i) => o.set(k, X.kgAt(i))); return o; }, kgsOf = (d) => Array.from({ length: X.kgCount(d) }, (_, k) => d.slice(X.kgAt(k), X.kgAt(k + 1)));
export const okProgram = (d) => d?.length >= X.HEAD + X.KG && (d.length - X.HEAD) % X.KG === 0;

/** The programs and multis among messages, each from the message that makes it on. */
export function objectsOf(msgs) {
  const out = []; let at = null, size = null;
  for (const m of msgs) {
    const p = parse(m); if (!p || p.code !== null) { at = null; continue; }
    if (p.sec === 0x0a && p.item === 0x03) { const n = p.data[0]; if (n < 1 || n > X.MAX_KG) { at = null; continue; } const name = X.decode('t', p.data, 1).slice(0, X.NAME); out.push(at = { object: 'program', name, data: newProgram(n, name), msgs: [m] }); continue; }
    if (p.sec === 0x0c && p.item === 0x01) { size = { parts: X.PARTS[p.data[0]] ?? 32, m }; at = null; continue; }
    if (p.sec === 0x0c && p.item === 0x02) { const name = X.decode('t', p.data).slice(0, X.NAME), data = newMulti(size?.parts ?? 32, name); p16(data, X.BOARD_AT, 0); out.push(at = { object: 'multi', name, data, msgs: [...(size ? [size.m] : []), m] }); size = null; continue; }
    const u = X.unbatch(m); if (!u?.set) { at = null; continue; }
    if (at && (at.object === 'program' ? !['parts', 'multi', 'fx', 'sample'].includes(u.kind) && X.setProgram(at.data, u) : ['parts', 'multi', 'fx'].includes(u.kind) && X.setMulti(at.data, u))) at.msgs.push(m);
  }
  return out;
}

// ------------------------------------------------------------------ the shared synth model
const FAMILY = 'akai-s5000', WAVES = ['sine', 'triangle', 'square', 'square', 'square', 'saw', 'saw', 'saw', 'sample-hold'];
const poles = (t) => Number(/^(\d)-POLE/.exec(L.FILTERS[t][1])?.[1] ?? 0), kindOf = (t) => (/HP/.test(L.FILTERS[t][1]) ? 'hpf' : /BP/.test(L.FILTERS[t][1]) ? 'bpf' : 'lpf');
function translator(params) {
  const { get } = paramIO(params.filter((p) => p.section === 'common' || p.section === 'kg1')), u = (d, k) => get(d, k) / 100;
  const from = (d, item, amounts, src) => { for (const [i, k] of amounts.entries()) if (g16(d, P.at(item, i + 1)) === src) return u(d, k); return 0; }, pitch = ['pitch1_1', 'pitch2_1'], filt = ['fMod1_1', 'fMod2_1', 'fMod3_1'];
  /** Give source src amount v at one of the inputs: the one that has it, or one whose amount is 0 in every keygroup. */
  const connect = (d, item, setItem, inputs, src, v) => {
    const all = Array.from({ length: inputs }, (_, i) => i + 1), free = (n) => Array.from({ length: X.kgCount(d) }, (_, k) => g16(d, X.kgAt(k) + K.at(setItem, n))).every((x) => !x);
    const n = all.find((i) => g16(d, P.at(item, i)) === src) ?? (v ? all.find(free) : undefined); if (!n) return !v; p16(d, P.at(item, n), src); for (let k = 0; k < X.kgCount(d); k++) p16(d, X.kgAt(k) + K.at(setItem, n), clamp(v * 100, -100, 100)); return true;
  };
  return {
    toCommon: (d) => {
      const t = get(d, 'fMode_1');
      return {
        model: COMMON_MODEL, kind: 'patch', name: gName(d), voice: { mode: get(d, 'legato') ? 'legato' : 'poly', portamento: { on: !!get(d, 'porta'), time: get(d, 'portaTime') / 100 }, bendUp: get(d, 'bendUp'), bendDown: get(d, 'bendDown') },
        osc: [{ wave: `sample:${FAMILY}`, coarse: get(d, 'semi') + get(d, 'kSemi_1') + get(d, 'z1Semi_1'), fine: get(d, 'fine') + get(d, 'kFine_1') + get(d, 'z1Fine_1') }], mix: { balance: -1 },
        pitch: { lfo1: from(d, 0x70, pitch, L.SRC.lfo1), env: from(d, 0x70, pitch, L.SRC.auxEnv) },
        filter: { type: kindOf(t), ...(poles(t) ? { slope: 6 * poles(t) } : {}), cutoff: u(d, 'cutoff_1'), resonance: get(d, 'reso_1') / 15, keyFollow: clamp((get(d, 'track_1') / 12) * 100, -100, 100) / 100, envDepth: u(d, 'fDepth_1'), env: adsr(u(d, 'fAttack_1'), u(d, 'fDecay_1'), u(d, 'fSustain_1'), u(d, 'fRelease_1')) },
        amp: { level: u(d, 'loudness'), env: adsr(u(d, 'aAttack_1'), u(d, 'aDecay_1'), u(d, 'aSustain_1'), u(d, 'aRelease_1')) },
        lfo: ['1', '2'].map((n) => ({ wave: WAVES[get(d, `lfo${n}Wave`)] ?? 'triangle', rate: u(d, `lfo${n}Rate`), fade: u(d, `lfo${n}Delay`) })), velocity: { on: true, depths: { amp: u(d, 'velSens'), filter: from(d, 0x72, filt, L.SRC.velocity) } },
        extra: { family: FAMILY, model: 'akai-s5000', program: toBase64(d), match: hashBytes(d.slice(X.NAME)) },
      };
    },
    fromCommon(c, start) {
      const r = emptyReport(), x = c.extra;
      if (x?.family === FAMILY && x.program) { const d = fromBase64(x.program); if (okProgram(d)) { r.mapped.push('the whole program with its keygroups'); r.approximated.push('its samples by name: load them too'); return { data: d, report: r }; } }
      const d = okProgram(start) ? Uint8Array.from(start) : newProgram(), o = (c.osc || []).find(Boolean) || {}, e = c.amp?.env || {}, f = c.filter || {}, vel = c.velocity?.on === false ? {} : c.velocity?.depths || {}; if (c.name) pName(d, X.clean(c.name) || 'PROGRAM');
      const put = (set, k, v, what, m = 100, lo = 0) => { if (Number.isFinite(v)) set(d, k, clamp(v * m, lo, m), what); }, common = paramIO(params.filter((p) => p.section === 'common'), r).set;
      put(common, 'loudness', c.amp?.level, 'level'); put(common, 'velSens', vel.amp, 'velocity to amplitude', 100, -100);
      if (Number.isFinite(o.coarse) || Number.isFinite(o.fine)) { common(d, 'semi', clamp((Number(o.coarse) || 0) + 12 * (c.voice?.octave || 0), -36, 36), 'tuning'); common(d, 'fine', clamp(Number(o.fine) || 0, -50, 50)); }
      if (c.voice?.mode) common(d, 'legato', c.voice.mode === 'poly' ? 0 : 1, c.voice.mode === 'poly' ? 'voices' : 'mono, as Mono Legato');
      if (c.voice?.portamento) { common(d, 'porta', c.voice.portamento.on ? 1 : 0, 'portamento'); put(common, 'portaTime', c.voice.portamento.time); }
      if (Number.isFinite(c.voice?.bendUp)) common(d, 'bendUp', clamp(Math.abs(c.voice.bendUp), 0, 24), 'pitch bend'); if (Number.isFinite(c.voice?.bendDown)) common(d, 'bendDown', clamp(Math.abs(c.voice.bendDown), 0, 24));
      for (const [i, l] of (c.lfo || []).slice(0, 2).entries()) if (l) { put(common, `lfo${i + 1}Rate`, l.rate, `LFO ${i + 1} rate`); put(common, `lfo${i + 1}Delay`, l.fade, `LFO ${i + 1} delay`); const w = { sine: 0, triangle: 1, square: 2, saw: 7, 'sample-hold': 8 }[l.wave]; if (w !== undefined) common(d, `lfo${i + 1}Wave`, w, `LFO ${i + 1} wave`); }
      const type = { lpf: f.slope >= 24 || !f.slope ? 1 : 0, bpf: f.slope >= 24 ? 4 : 3, hpf: f.slope <= 6 ? 6 : 7 }[f.type] ?? 1;
      for (let k = 1; k <= X.kgCount(d); k++) {
        const { set } = paramIO(params.filter((p) => p.section === `kg${k}`), k === 1 ? r : emptyReport()), v = (key, ...a) => put(set, `${key}_${k}`, ...a);
        v('aAttack', e.attack, 'amp attack'); v('aDecay', e.decay, 'amp decay'); v('aSustain', e.sustain, 'amp sustain'); v('aRelease', e.release, 'amp release');
        if (Number.isFinite(f.cutoff)) { set(d, `fMode_${k}`, type, 'filter type'); v('cutoff', f.cutoff, 'filter cutoff'); v('reso', f.resonance, 'resonance', 15); }
        if (Number.isFinite(f.keyFollow ?? f.keyTrack)) set(d, `track_${k}`, clamp((f.keyFollow ?? f.keyTrack) * 12, -36, 36), 'filter key follow'); v('fDepth', f.envDepth, 'filter envelope amount', 100, -100);
        if (f.env) { v('fAttack', f.env.attack, 'filter attack'); v('fDecay', f.env.decay, 'filter decay'); v('fSustain', f.env.sustain, 'filter sustain'); v('fRelease', f.env.release, 'filter release'); }
      }
      for (const [item, to, inputs, s, v, what] of [[0x70, 0x13, 2, L.SRC.lfo1, c.pitch?.lfo1, 'vibrato'], [0x70, 0x13, 2, L.SRC.auxEnv, c.pitch?.env, 'envelope to pitch'], [0x72, 0x24, 3, L.SRC.velocity, vel.filter, 'velocity to filter']]) if (Number.isFinite(v)) { if (connect(d, item, to, inputs, s, v)) r.mapped.push(what); else r.dropped.push(`${what}: no input is free`); }
      if (Number.isFinite(c.pitch?.lfo1) && c.pitch.lfo1) common(d, 'lfo1Depth', 100);
      r.dropped.push('the waves: it plays the samples of the program it starts from'); if (c.effects?.modulation?.level || c.effects?.delay?.level) r.dropped.push('effects: they belong to a multi'); return { data: d, report: tidy(r) };
    },
  };
}

// ------------------------------------------------------------------ talking to it
const timing = { ms: 2500, ahead: 3, bytes: 240 }; // its buffer holds 256 bytes, and about four messages wait behind the one at work: more is lost, often without a word
let refs = 0; const nextRef = () => { refs = (refs + 1) & 0x3fff; return refs; };
const states = new WeakMap(), stateOf = (x) => { const key = x?.loadedKeys ?? x?.loaded ?? x ?? states; if (!states.has(key)) states.set(key, { program: null, multi: null, sample: null }); return states.get(key); };
async function busy(api, f) { try { return await f(); } finally { api.g.setBusy?.(0); } }
const errorOf = (r) => ((r.data[0] ?? 0) << 7) | (r.data[1] ?? 0), says = (r) => (r?.code === 0x45 ? ERRORS[errorOf(r)] ?? `error ${errorOf(r)}` : r?.code === 0x52 ? 'its answer was not whole' : 'no answer');
/** What a unit needs after a message, in ms (nothing where its answer is waited for; questions of a dump come in a row). Measured with its
 *  OS in the emulator: 3 ms for a setting of a program, 80 for one of an effect, 160 for 99 new keygroups; and at any time up to 165 in
 *  which it draws its screen and reads nothing. What comes in the meantime must fit its buffer, see timing: hence 50 and 0.8 a byte. */
export function gapAfter(b) {
  const p = parse(b); if (!p || p.code !== null) return 0; if (p.ref !== null) return def.isRequest(b) ? Math.max(12, (p.sec === 0x2c && p.item >= 0x46 ? 28 : 0), 0.2 * b.length) : 0;
  const u = X.unbatch(b); if (!u) return p.sec === 0x0a && p.item === 0x03 ? 50 + 3 * p.data[0] : 50; if (!u.set) return 50;
  return Math.round(Math.max(50, 0.8 * b.length, u.kind === 'fx' ? 125 : ['parts', 'multi', 'sample'].includes(u.kind) ? 0 : u.entries[0][0] === 0x33 ? 60 : 6 * u.entries.length + 20));
}
/** Send bodies one after another, a few ahead of their answers, and gather those. */
function exchange(api, list, { ms = timing.ms, title = null } = {}) {
  const tr = api.g.transport; if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.')); if (!list.length) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const out = new Array(list.length).fill(null), at = new Map(); let room = null, ahead = 0, left = list.length, timer = null, sent = false, shown = 0; const { ahead: AHEAD, bytes: BYTES } = timing;
    const end = (e) => { clearTimeout(timer); off?.(); if (e) reject(e); else resolve(out); }, arm = () => { clearTimeout(timer); if (sent) timer = setTimeout(() => end(), ms); }, fits = (b) => !at.size || (at.size < AHEAD && ahead + b.length + 7 <= BYTES);
    const off = tr.on('sysex', (raw) => {
      const p = parse(raw); if (!p || p.code === null || !at.has(p.ref)) return; arm(); if (p.code === 0x4f) return;
      const i = at.get(p.ref); at.delete(p.ref); out[i] = p; left--; ahead -= list[i].length + 7; room?.(); if (title && performance.now() - shown > 300) { shown = performance.now(); api.g.setBusy?.(1, `${title}: ${Math.round((100 * (list.length - left)) / list.length)}%`); } if (!left) end();
    });
    (async () => {
      let last = null; const t0 = performance.now();
      for (const [i, b] of list.entries()) {
        if (api.g.stoppedSince?.(t0)) throw new Error('Stopped.');
        while (!fits(b)) { let t; const late = await Promise.race([new Promise((k) => { room = () => k(false); }), new Promise((k) => { t = setTimeout(k, ms, true); })]); clearTimeout(t); room = null; if (late) { at.clear(); ahead = 0; } } // (lost answers must not hold up the rest)
        ahead += b.length + 7; const r = nextRef(); at.set(r, i); last = await api.g.client.send(message(b, r));
      }
      sent = true; setTimeout(() => { if (left) arm(); }, Math.max(0, (last?.at ?? 0) - performance.now()) + wireMs(list.at(-1).length + 7));
    })().catch(end);
  });
}

const cur = { g: null, cat: null, program: 0, multi: 0, sample: 0, pending: new Map() }, pParams = F.programParams(cur), mParams = F.multiParams(cur), lists = { program: 'programs', multi: 'multis', sample: 'samples' };
const forget = (...l) => { for (const k of l) cur.g?.loadedKeys?.delete(k); }, silent = () => new Error(`The ${MODEL} does not answer. Connect its MIDI IN and MIDI OUT, both A or both B.`);
async function must(api, list, what, o) { const r = await exchange(api, list, o), bad = r.findIndex((x) => !x || x.code === 0x45); if (bad >= 0) throw new Error(`The ${MODEL} did not take ${what}: ${says(r[bad])}.`); return r; }
/** The names it holds, in its own order, with the number of keygroups and parts. */
async function catalog(api) {
  cur.g = api.g; const r = await exchange(api, [[0x0a, 0x19], [0x0c, 0x51], [0x0c, 0x52], [0x0e, 0x12]]); if (!r[0]) throw silent();
  const names = (x) => (x?.code === 0x52 ? X.texts(x.data) : []), p = names(r[0]), m = names(r[1]), was = cur.cat, n = await exchange(api, p.map((_, i) => [0x2a, ...word(i), 0x14]));
  cur.cat = { programs: p.map((name, i) => ({ name, n: n[i]?.code === 0x52 ? n[i].data[0] : 0 })), multis: m.map((name, i) => ({ name, n: (r[2]?.data[i] ?? 31) + 1 })), samples: names(r[3]).map((name) => ({ name })) };
  for (const [k, l] of Object.entries(lists)) { const name = was?.[l][cur[k]]?.name, i = name === undefined ? -1 : cur.cat[l].findIndex((x) => x.name === name); cur[k] = i >= 0 ? i : clamp(cur[k], 0, Math.max(0, cur.cat[l].length - 1)); } return cur.cat;
}
const safe = (a, d, p) => { try { return p?.code === 0x52 && a.take(d, p.data); } catch { return false; } };
async function gather(api, asks, d, what, title) { const r = await exchange(api, asks.map((a) => a.body), { title }); asks.forEach((a, i) => { if (!safe(a, d, r[i])) throw new Error(`The ${MODEL} did not send ${what}: ${says(r[i])}.`); }); return d; }
async function readProgram(api, i) { const e = cur.cat.programs[i]; if (!e.n) throw new Error(`The ${MODEL} did not send program "${e.name}".`); return gather(api, X.programAsks(i, e.n), pName(new Uint8Array(X.HEAD + X.KG * e.n), e.name), `program "${e.name}"`, e.n > 4 ? `Reading "${e.name}"` : null); }
async function readMulti(api, i) {
  const e = cur.cat.multis[i], d = pName(new Uint8Array(X.MHEAD + T.size * e.n), e.name), what = `multi "${e.name}"`, title = `Reading "${e.name}"`; await gather(api, [X.boardAsk(), ...X.partsAsks(i, e.n)], d, what, title);
  if (g16(d, X.BOARD_AT)) { await gather(api, X.fxAsks(i), d, what, title); await gather(api, X.fxAsks2(i, d), d, what, title); } return d;
}
const readSample = (api, i) => gather(api, X.sampleAsks(i), pName(new Uint8Array(X.SAMPLE_SIZE), cur.cat.samples[i].name), `sample "${cur.cat.samples[i].name}"`);

// ------------------------------------------------------------------ writing
const countOf = { program: X.kgCount, multi: X.partCount }, setsOf = { program: X.programSets, multi: X.multiSets };
const createOf = (kind, d, name) => (kind === 'program' ? [X.createProgram(X.kgCount(d), name)] : X.createMulti(X.partCount(d), name));
const others = (l, i) => (cur.cat?.[l] || []).filter((_, k) => k !== i).map((x) => x.name), unique = (name, taken) => { let s = X.clean(name) || 'NEW'; for (let n = 2; taken.some((t) => equal(t, s)); n++) s = `${(X.clean(name) || 'NEW').slice(0, X.NAME - 1 - String(n).length).trimEnd()} ${n}`; return s; };
const took = (kind, d, ctx, i) => { stateOf(ctx)[kind] = { name: gName(d), n: countOf[kind](d) }; cur[kind] = i; }, own = (kind, d, ctx) => { const s = stateOf(ctx)[kind]; return !!s && s.name === gName(d) && s.n === countOf[kind](d); };
/** The one at i made anew, empty: it stands last then. Only what a new one lacks is sent after it. */
function afresh(kind, i, d, name) { const l = cur.cat[lists[kind]]; l.splice(i, 1); l.push({ name, n: countOf[kind](d) }); return { at: l.length - 1, list: [[SEC[kind][1], ...word(i), 0x08], ...createOf(kind, d, name)] }; }
/** Over the one chosen. */
function overBodies(kind, d, ctx) {
  const l = lists[kind], e = cur.cat?.[l][cur[kind]]; if (!e) throw new Error(`Read a ${kind} from the ${MODEL} first, or use Add as new.`);
  const name = unique(gName(d), others(l, cur[kind])), rename = name === e.name ? [] : [[SEC[kind][1], ...word(cur[kind]), kind === 'program' ? 0x09 : 0x30, ...X.encode('t', name)]]; pName(d, name); e.name = name;
  const { at, list } = afresh(kind, cur[kind], d, name); took(kind, d, ctx, at); return [...rename, ...list, ...setsOf[kind](d, at)];
}
const sendOver = (kind, d, ctx) => { const o = Uint8Array.from(d), l = overBodies(kind, o, ctx); if (cur.g?.objectData) cur.g.objectData[kind] = o; return l.map((b) => message(b)); };
async function addNew(kind, api, given) {
  const l = lists[kind], c = await catalog(api), d = Uint8Array.from(given), name = unique(gName(d), c[l].map((x) => x.name)); pName(d, name); await must(api, createOf(kind, d, name), 'it'); await catalog(api);
  const i = cur.cat[l].findIndex((x) => x.name === name); if (i < 0) throw new Error(`The ${MODEL} did not make it.`); const bad = (await exchange(api, setsOf[kind](d, i), { title: `Sending "${name}"` })).filter((x) => !x || x.code === 0x45);
  took(kind, d, api.g, i); if (kind === 'program') forget('multi'); api.setData?.(d); api.refresh?.();
  if (bad.length) api.toast(`"${name}" added, but ${bad.length} of its messages were refused (${says(bad[0])})${kind === 'multi' ? ': its programs must be in the unit first' : ''}.`, 'warn', 9000); else api.toast(`"${name}" added.`, 'good', 4000);
}
const reload = async (kind, api) => { const d = await { program: readProgram, multi: readMulti }[kind](api, cur[kind]); took(kind, d, api.g, cur[kind]); api.setData?.(d); api.refresh?.(); return d; };
const needOwn = (kind, api) => { if (cur.cat && own(kind, api.data, api.g)) return true; api.toast(`This ${kind} is not in the ${MODEL} yet: use Send or Add as new first.`, 'warn', 6000); return false; };
/** The one chosen, by name again just before it is deleted: the places may have moved on the unit. */
async function remove(kind, api, say) {
  const l = lists[kind], name = cur.cat?.[l][cur[kind]]?.name, c = await catalog(api), e = c[l][cur[kind]]; if (!e || (name !== undefined && e.name !== name)) throw new Error(`The ${MODEL} no longer holds ${name ? `"${name}"` : `a ${kind}`}.`);
  if (!(await api.confirm(`Delete ${kind}`, `Deletes ${kind} "${e.name}" from the ${MODEL}'s memory. ${say} The disk is not touched.`, 'Delete'))) return;
  await busy(api, async () => { const at = cur[kind]; if ((await catalog(api))[l][at]?.name !== e.name) throw new Error('Its memory changed meanwhile. Try again.'); await must(api, [[SEC[kind][1], ...word(at), 0x08]], 'that'); await catalog(api); forget('multi', 'program', 'sample'); stateOf(api.g)[kind] = null;
    if (cur.cat[l].length) { if (kind === 'sample') { const d = await readSample(api, cur.sample); stateOf(api.g).sample = gName(d); api.setData?.(d); } else await reload(kind, api); } api.refresh?.(); api.toast(`"${e.name}" deleted.`, 'good', 4000); });
}
const kgOptions = (d) => Array.from({ length: X.kgCount(d) }, (_, k) => ({ value: String(k), label: `Keygroup ${k + 1}: ${L.noteName(g16(d, X.kgAt(k) + K.at(4)))} to ${L.noteName(g16(d, X.kgAt(k) + K.at(5)))}, ${gName(d, X.zoneAt(k, 1)) || 'no sample'}` }));
async function addKeygroup(api) {
  if (!needOwn('program', api)) return; const d = Uint8Array.from(api.data), n = X.kgCount(d); if (n >= X.MAX_KG) { api.toast(`A program has at most ${X.MAX_KG} keygroups.`, 'warn', 5000); return; }
  const r = await api.form('Add keygroup', [{ key: 'from', label: 'Copy of', type: 'select', value: String(n - 1), options: [...kgOptions(d), { value: 'new', label: 'None: a plain one' }] }], 'Add'); if (!r) return;
  const o = joinKg(d, [...kgsOf(d), r.from === 'new' ? newKeygroup() : kgsOf(d)[Number(r.from)]]); await busy(api, async () => { const at = cur.program; await must(api, [[0x2a, ...word(at), 0x0b, 1], ...X.programSets(o, at).filter((b) => (b[0] === 0x3a || b[0] === 0x38) && b[3] === n + 1)], 'the keygroup'); await catalog(api); took('program', o, api.g, cur.program); api.setData?.(o); api.refresh?.(); api.toast(`Keygroup ${n + 1} added.`, 'good', 4000); });
}
async function deleteKeygroup(api) {
  if (!needOwn('program', api)) return; const d = Uint8Array.from(api.data), n = X.kgCount(d); if (n < 2) { api.toast('A program has at least one keygroup.', 'warn', 5000); return; }
  const r = await api.form('Delete keygroup', [{ key: 'n', label: 'Keygroup', type: 'select', value: String(n - 1), options: kgOptions(d) }], 'Delete'); if (!r) return;
  await busy(api, async () => { await must(api, [[0x2a, ...word(cur.program), 0x0c, Number(r.n)]], 'that'); await catalog(api); await reload('program', api); api.toast(`Keygroup ${Number(r.n) + 1} deleted.`, 'good', 4000); });
}
async function addMulti(api) {
  const r = await api.form('New multi', [{ key: 'name', label: 'Name', type: 'text', value: 'NEW MULTI' }, { key: 'n', label: 'Parts', type: 'select', value: '32', options: X.PARTS.map((n) => ({ value: String(n), label: String(n) })) }], 'Add'); if (!r) return; await busy(api, () => addNew('multi', api, newMulti(Number(r.n), X.clean(r.name) || 'NEW MULTI')));
}

// ------------------------------------------------------------------ changes as they are made
/** Ask for the rest of what a change moves; the answer lands in obj.receive. */
const follow = (key, asks) => asks.map((a) => { const r = nextRef(); cur.pending.set(r, { key, take: a.take, later: [] }); if (cur.pending.size > 200) cur.pending.delete(cur.pending.keys().next().value); return message(a.body, r); });
const receive = (key) => (raw, d) => { const p = parse(raw), f = p?.ref !== null && p?.code === 0x52 ? cur.pending.get(p.ref) : null; if (f?.key !== key) return null; cur.pending.delete(p.ref); const o = Uint8Array.from(d); if (!safe(f, o, p)) return null; for (const [q, v] of f.later) q.set(o, v); return o; };
/** What is changed while an answer is on its way stands. */
const noted = (key, f) => (p, v, d, ctx) => { for (const x of cur.pending.values()) if (x.key === key && p.set) x.later.push([p, v]); return f(p, v, d, ctx); };
function programParam(p, v, d, ctx) {
  const u = p.io, at = cur.program; if (!u || !own('program', d, ctx)) return []; const data = u.name !== undefined ? X.encode('t', gName(d, u.name)) : u.type === 'u' ? Array.from({ length: 12 }, (_, i) => X.encode('s', g16(d, P.at(0x33, i)))).flat() : X.encode(u.type, v);
  const e = [u.item, ...(u.n === null || u.type === 'u' ? [] : [u.n]), ...data], m = X.bodies(u.kind === 'program' ? 'programOne' : u.kind, at, (u.kg ?? 0) + 1, [e]).map((x) => message(x.body));
  // a low key or velocity above the high one is cut by the unit
  return [...m, ...(u.kind === 'keygroup' && u.item < 6 ? follow('program', X.keyAsk(at, u.kg)) : u.kind === 'zone' && (u.item === 0x0b || u.item === 0x0c) ? follow('program', X.velAsk(at, u.kg, u.n)) : u.kind === 'zone' && (u.item === 0x0d || u.item === 0x0e) ? follow('program', X.zoneMuteAsk(at, u.kg)) : [])];
}
function multiParam(p, v, d, ctx) {
  const u = p.io, at = cur.multi; if (!u || !own('multi', d, ctx)) return []; const send = (...e) => message([u.c !== undefined ? 0x32 : 0x2c, ...word(at), ...e]);
  if (u.c !== undefined) {
    if (u.item === 0x20) return send(0x20, u.c, v); if (u.item === 0x40) return send(0x40, u.c, u.s, v); if (u.item === 0x50) return send(0x50, u.c, u.s, u.param, ...X.encode('h', v));
    const first = defaults(v); for (let i = 0; i < X.FX_PARAMS; i++) p16(d, X.fxAt(u.c, u.s, 2 + i), first[i] ?? 0); return [send(0x30, u.c, u.s, v), ...follow('multi', X.slotAsks(at, u.c, u.s, paramCount(v)))];
  }
  if (u.item === 0x31) return send(0x31, ...X.encode('n', v)); if (u.name !== undefined) { const n = gName(d, u.name); return n ? send(0x33, u.part, ...X.encode('t', n)) : send(0x34, u.part); }
  const m = send(u.item, u.part, v); return u.item === 0x11 || u.item === 0x12 ? [m, ...follow('multi', [X.muteAsk(at, X.partCount(d))])] : m;
}
function sampleParam(p, v, d, ctx) { if (!p.io || !cur.cat?.samples[cur.sample] || stateOf(ctx).sample !== gName(d)) return []; const m = message(X.sampleSet(cur.sample, p.io.key, v)); return /start|end/i.test(p.io.key) ? [m, ...follow('sample', X.sampleAsks(cur.sample).slice(0, 1))] : m; }

// ------------------------------------------------------------------ pages
const listOf = (l) => () => (cur.cat?.[l].length ? cur.cat[l].map((x, i) => [i, `${i + 1} ${x.name}`]) : [[0, '1']]);
const target = (kind, label) => ({ label, title: `The ${kind} of the ${MODEL} edited here`, options: listOf(lists[kind]), value: () => cur[kind], set: (v) => { cur[kind] = Number(v); } });
const nameField = (kind) => ({ length: X.NAME, chars: X.CHARS, help: 'Up to 20 characters. Not " * / : < > ? \\ |', get: (d) => gName(d), set: (d, t) => pName(Uint8Array.from(d), unique(t, others(lists[kind], cur[kind]))),
  send: (d, ctx, before) => { const e = cur.cat?.[lists[kind]][cur[kind]], mine = kind === 'sample' ? stateOf(ctx).sample === gName(before) : own(kind, before, ctx); if (!e || !mine) return null; e.name = gName(d); if (kind === 'sample') { stateOf(ctx).sample = e.name; forget('program'); } else { took(kind, d, ctx, cur[kind]); if (kind === 'program') forget('multi'); } return message([SEC[kind][1], ...word(cur[kind]), kind === 'multi' ? 0x30 : 0x09, ...X.encode('t', e.name)]); } });
const warning = (kind) => () => { const d = cur.g?.objectData?.[kind], there = cur.g?.loadedKeys?.has(kind); return d && there && !own(kind, d, cur.g) ? `This ${kind} is not in the ${MODEL}: Send puts it over the one selected, Add as new keeps both.` : !there ? `No ${kind} was read from the ${MODEL} yet: changes are not sent.` : null; };
const forgets = 'It forgets everything when it is switched off: save to its disk or in the Branch Library.';
const sendAll = (kind) => ({ memory: true, label: 'Send', title: `Send this ${kind} to the ${MODEL}, over the one selected`, question: () => { const e = cur.cat?.[lists[kind]][cur[kind]]; return e ? `Replaces ${kind} "${e.name}" in the ${MODEL}.` : ''; }, build: (d, ctx) => sendOver(kind, d, ctx) });
const fetcher = (kind, f) => (api) => busy(api, async () => { const c = await catalog(api); if (!c[lists[kind]].length) throw new Error(`The ${MODEL} holds no ${kind}. ${kind === 'sample' ? 'Load or record one on it' : 'Use Add as new to put this one there'}.`); const d = await f(api, cur[kind]); if (kind === 'sample') stateOf(api.g).sample = gName(d); else took(kind, d, api.g, cur[kind]); return d; });
const add = (kind) => ({ label: 'Add as new', title: `Send this ${kind} to the ${MODEL} beside the others`, run: (api) => busy(api, () => addNew(kind, api, api.data)) });

const program = {
  key: 'program', page: 'Program', icon: '▤', label: 'Program', autoLoad: true, init: () => newProgram(), params: pParams, cols: 3, target: target('program', 'Program'), sections: [{ key: 'common', label: 'Program' }, ...Array.from({ length: X.MAX_KG }, (_, i) => ({ key: `kg${i + 1}`, label: `Keygroup ${i + 1}` }))],
  name: (d) => gName(d), nameField: nameField('program'), fetch: fetcher('program', readProgram), warning: warning('program'), note: forgets, sendParam: noted('program', programParam), receive: receive('program'), sendAll: sendAll('program'),
  groupInfo: { 'Aux envelope': { envelope: (ps) => { const k = (t) => ps.find((p) => p.key.startsWith(`x${t}_`))?.key; return k('R1') ? { times: [1, 2, 3, 4].map((n) => k(`R${n}`)), levels: [1, 2, 3, 4].map((n) => k(`L${n}`)), sustain: 2 } : false; } } },
  actions: [add('program'), { label: 'Add keygroup', title: 'One more keygroup, a copy or a plain one', run: addKeygroup }, { label: 'Delete keygroup', title: 'Take a keygroup out of the program', run: deleteKeygroup }, { label: 'Delete program', title: `Delete the program selected from the ${MODEL}'s memory`, run: (api) => remove('program', api, 'Its samples stay; parts of multis that play it fall silent.') }],
  toSyx: (d) => X.programFile(d), fromSyx: (l) => objectsOf(l).find((x) => x.object === 'program')?.data ?? null,
  generator: { send: 'params', parts: [{ key: 'env', label: 'Amp envelope', groups: ['Amp envelope'] }, { key: 'fenv', label: 'Filter envelope', groups: ['Filter envelope'] }, { key: 'aux', label: 'Aux envelope', groups: ['Aux envelope'] }, { key: 'filter', label: 'Filter', groups: ['Filter'] }, { key: 'lfo', label: 'LFOs', groups: ['LFO 1', 'LFO 2'] }, { key: 'out', label: 'Level and tuning', groups: ['Output', 'Tune', 'Pitch / Amp'] }, { key: 'zones', label: 'Zones: level, pan, tune, filter', groups: ['Zone 1', 'Zone 2', 'Zone 3', 'Zone 4'] }] },
  ...translator(pParams),
};
const multi = {
  key: 'multi', page: 'Multi', icon: '⇶', label: 'Multi', mainlib: false, init: () => newMulti(), params: mParams, cols: 3, target: target('multi', 'Multi'), sections: [{ key: 'parts', label: 'Parts' }, { key: 'common', label: 'Multi' }, { key: 'fx0', label: 'MULTIFX 1' }, { key: 'fx1', label: 'MULTIFX 2' }, { key: 'fx2', label: 'REVERB 3' }, { key: 'fx3', label: 'REVERB 4' }, ...Array.from({ length: 128 }, (_, i) => ({ key: `part${i + 1}`, label: `Part ${i + 1}` }))],
  name: (d) => gName(d), nameField: nameField('multi'), fetch: fetcher('multi', readMulti), warning: warning('multi'), note: `${forgets} The effects are part of the multi; they need the effects board.`, sendParam: noted('multi', multiParam), receive: receive('multi'), sendAll: sendAll('multi'), emptySection: (s) => (String(s).startsWith('fx') ? `This ${MODEL} has no effects board.` : null),
  multi: { tab: 'parts', label: 'Parts', count: (d) => X.partCount(d), section: (i) => `part${i + 1}`, partLabel: (i) => `Part ${i + 1}`, channels: L.CH32, columns: [{ label: 'Program', params: ['Program'], role: 'patch' }, { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Out', params: ['Out'] }, { label: 'FX', params: ['FX', 'Send'] }, { label: 'Mute', params: ['Mute'] }, { label: 'Solo', params: ['Solo'] }], note: 'Channels 1A to 16A are on MIDI IN A, 1B to 16B on MIDI IN B.' },
  actions: [add('multi'), { label: 'New multi', title: 'An empty multi of 32, 64 or 128 parts', run: addMulti }, { label: 'Delete multi', title: `Delete the multi selected from the ${MODEL}'s memory`, run: (api) => remove('multi', api, 'Its programs stay.') }],
  toSyx: X.multiFile, fromSyx: (l) => objectsOf(l).find((x) => x.object === 'multi')?.data ?? null,
};
const sample = {
  key: 'sample', page: 'Sample', icon: '♪', label: 'Sample settings', size: X.SAMPLE_SIZE, mainlib: false, generator: false, init: () => { const d = pName(new Uint8Array(X.SAMPLE_SIZE), 'SAMPLE'); p32(d, X.sAt('pitch'), 60); p32(d, X.sAt('channels'), 1); p32(d, X.sAt('rate'), 44100); return d; }, params: F.sampleParams(), cols: 3, target: target('sample', 'Sample'), name: (d) => gName(d), nameField: nameField('sample'),
  fetch: fetcher('sample', readSample), sendParam: noted('sample', sampleParam), receive: receive('sample'), note: `Save samples to its disk: they do not travel over MIDI, and it forgets them when it is switched off. Programs follow a sample that is renamed.`, warning: () => (cur.g?.loadedKeys?.has('sample') ? null : `No sample was read from the ${MODEL} yet: changes are not sent.`),
  actions: [{ label: 'Play', title: 'Hear it on the unit', run: (api) => { if (cur.cat?.samples[cur.sample]) return exchange(api, [[0x2e, ...word(cur.sample), 0x0a]]); return null; } }, { label: 'Stop', title: 'Stop playing', run: (api) => (cur.cat?.samples[cur.sample] ? exchange(api, [[0x2e, ...word(cur.sample), 0x0b]]) : null) }, { label: 'Delete sample', title: `Delete the sample selected from the ${MODEL}'s memory`, run: (api) => remove('sample', api, 'Programs that play it fall silent.') }],
};
// the unit's own settings: section 02 can be read, section 04 only set
const initSetup = () => { const d = pName(new Uint8Array(F.SETUP_SIZE), 'AKAI S6000'); p16(d, F.modeAt, F.UNKNOWN); for (let i = 0; i < 5; i++) p16(d, F.midiAt(i), F.UNKNOWN); for (let t = 0; t < 4; t++) for (let c = 0; c < 32; c++) p16(d, F.filterAt(t, c), F.UNKNOWN); return d; };
const setupAsks = () => { const n = (item, put) => ({ body: [0x02, item], take: (d, b) => !!b?.length && put(d, b) !== false }), fact = (item, k, type = 'b') => n(item, (d, b) => p32(d, F.factAt(k), X.decode(type, b))); return [n(0x00, (d, b) => p32(d, F.factAt('version'), (b[0] << 7) | b[1])), fact(0x01, 'sub'), n(0x03, (d, b) => { pName(d, X.decode('t', b).slice(0, X.NAME)); }), fact(0x04, 'model'), n(0x20, (d, b) => p16(d, F.modeAt, b[0] > 2 ? F.UNKNOWN : b[0])), n(0x21, (d, b) => p16(d, F.lockAt, b[0])), fact(0x30, 'wave'), fact(0x31, 'cpu'), fact(0x33, 'total', 'l'), fact(0x34, 'free', 'l')]; };
const nameBody = (d) => [0x02, 0x02, ...X.encode('t', gName(d) || 'AKAI')], midiBody = (u, v) => (u.filter !== undefined ? [0x04, v ? 0x07 : 0x06, u.filter, u.ch] : [u.sec, u.item, v]), setupPs = F.setupParams(), settable = setupPs.filter((p) => p.io && p.io.sec !== 2);
const setupSets = (d) => [nameBody(d), ...settable.filter((p) => p.get(d) !== F.UNKNOWN).map((p) => midiBody(p.io, p.get(d)))];
const isSetup = (b) => { const p = parse(b); return !!p && p.code === null && ((p.sec === 0x02 && p.item === 0x02) || (p.sec === 0x04 && p.item > 0 && p.item < 8)); };
const setupOf = (msgs) => { const d = initSetup(); let n = 0; for (const m of msgs) { if (!isSetup(m)) continue; const p = parse(m); n++; if (p.sec === 0x02) pName(d, X.decode('t', p.data).slice(0, X.NAME)); else if (p.item > 5) p16(d, F.filterAt(p.data[0], p.data[1]), p.item - 6); else p16(d, F.midiAt(p.item - 1), p.data[0]); } return n ? d : null; };
const setup = {
  key: 'setup', page: 'Setup', icon: '⚙', label: 'Settings of the unit', size: F.SETUP_SIZE, mainlib: false, generator: false, init: initSetup, params: setupPs, layout: F.setupLayout, cols: 3, sections: [{ key: 'unit', label: 'Unit' }, { key: 'filter', label: 'MIDI filter' }], name: (d) => gName(d),
  nameField: { label: 'Name of the unit', length: X.NAME, chars: X.CHARS, help: 'Up to 20 characters', get: (d) => gName(d), set: (d, t) => pName(Uint8Array.from(d), X.clean(t) || 'AKAI'), send: (d) => message(nameBody(d)) }, note: 'It takes the MIDI setup and the MIDI filter but does not tell them: they stand as "Not known" until you select.',
  // what was chosen here before stays: the unit cannot say it
  fetch: (api) => busy(api, async () => { cur.g = api.g; const old = api.g.objectData?.setup, d = old?.length === F.SETUP_SIZE ? Uint8Array.from(old) : initSetup(), a = setupAsks(), r = await exchange(api, a.map((x) => x.body)); if (!r[0]) throw silent(); a.forEach((x, i) => { if (!safe(x, d, r[i]) && x.body[1] === 0x20) p16(d, F.modeAt, F.UNKNOWN); }); return d; }),
  sendParam: (p, v) => (p.io && v !== F.UNKNOWN ? message(midiBody(p.io, v)) : []), sendAll: { label: 'Send', title: 'Send the name and what is known of the MIDI setup and filter', build: (d) => setupSets(d).map((b) => message(b)) },
  actions: [{ label: 'Set the clock', title: 'Set its date and time from this computer', run: async (api) => { const t = new Date(); await must(api, [[0x02, 0x06, ...word(t.getFullYear()), t.getMonth() + 1, t.getDate(), t.getDay() + 1, t.getHours(), t.getMinutes(), t.getSeconds()]], 'the time'); api.toast('Date and time set.', 'good', 4000); } }],
  toSyx: (d) => setupSets(d).map((b) => message(b)), fromSyx: setupOf,
};

// ------------------------------------------------------------------ files, dumps
function libraryItems(msgs) {
  const out = objectsOf(msgs).map((x, i) => ({ key: `o${i}`, label: x.object === 'program' ? 'Program' : 'Multi', name: x.name, object: x.object, data: x.data, msgs: x.msgs })), s = setupOf(msgs); if (s) out.push({ key: 'setup', label: 'Settings of the unit', name: gName(s), object: 'setup', data: s, msgs: msgs.filter(isSetup) }); return out;
}
const WHAT = { 0x00: 'SysEx setup', 0x02: 'system', 0x04: 'MIDI setup', 0x06: 'zones', 0x08: 'keygroups', 0x0a: 'programs', 0x0c: 'multis', 0x0e: 'samples', 0x10: 'disk', 0x12: 'effects', 0x14: 'scenes', 0x16: 'MIDI songs', 0x20: 'panel', 0x2a: 'program', 0x2c: 'multi', 0x2e: 'sample', 0x32: 'effects of a multi', 0x38: 'zones', 0x3a: 'keygroup', 0x3c: 'program', 0x3e: 'parts of a multi' };
function describe(b) {
  const p = parse(b); if (!p) return null; if (p.code === 0x45) return `${MODEL}: refused (${says(p)})`; if (p.code === 0x44 || p.code === 0x4f) return `${MODEL}: ${p.code === 0x44 ? 'done' : 'received'}`; const what = WHAT[p.sec] ?? `section ${p.sec.toString(16)}`; if (p.code === 0x52) return `${MODEL}: answer, ${what}`;
  if (p.sec === 0x0a && p.item === 0x03) return `${MODEL}: new program "${X.decode('t', p.data, 1)}"`; if (p.sec === 0x0c && p.item === 0x02) return `${MODEL}: new multi "${X.decode('t', p.data)}"`; const u = X.unbatch(b); return `${MODEL}: ${u ? (u.set ? 'set ' : 'ask for ') : ''}${what}${u?.kg ? ` ${u.kg}` : ''}`;
}
/** Requests with a number of their own, and what turns their answers into messages that can be sent back. */
function step(label, extra, plan) {
  let asks = [], base = 0; const mine = (b) => { const p = parse(b); return p && p.ref !== null && p.ref >= base && p.ref < base + asks.length ? p : null; };
  return { label, quiet: 2500, timeout: 4000, silentOk: true, ...extra, bytes: () => { asks = plan().asks; if (refs + asks.length + 1 > 0x3fff) refs = 0; base = refs + 1; refs += asks.length; return asks.map((a, i) => message(a.body, base + i)); }, accept: (b) => { const p = mine(b); return !!p && p.code !== 0x4f; }, expect: (got) => got.length >= asks.length,
    /** The answers as messages to send back; what is missing or was cut is asked for again. */
    rebuild: async (got, g) => { const pl = plan(), d = pl.blank(), by = new Map(got.map((m) => { const p = parse(m); return [p.ref - base, p]; })), bad = asks.filter((a, i) => !safe(a, d, by.get(i))); let whole = !bad.length; if (!whole && g) { const r = await exchange({ g }, bad.map((a) => a.body)); whole = bad.every((a, i) => safe(a, d, r[i])); } return whole ? pl.file(d) : null; } };
}
function dumpSteps() {
  const c = cur.cat ?? { programs: [], multis: [], samples: [] };
  return [...c.programs.map((e, i) => step(`Program ${i + 1} ${e.name}`, { entry: 'Programs', group: 'Programs', seconds: 0.4 + 0.35 * e.n }, () => ({ asks: X.programAsks(i, e.n), blank: () => pName(new Uint8Array(X.HEAD + X.KG * e.n), e.name), file: X.programFile }))),
    ...c.multis.map((e, i) => { const s = cur.shapes?.[i] ?? newMulti(e.n, e.name); return step(`Multi ${i + 1} ${e.name}`, { entry: 'Multis', group: 'Multis', separate: true, seconds: 1.2 + 0.015 * e.n }, () => ({ asks: [X.boardAsk(), ...X.partsAsks(i, e.n), ...(g16(s, X.BOARD_AT) ? [...X.fxAsks(i), ...X.fxAsks2(i, s)] : [])], blank: () => pName(new Uint8Array(X.MHEAD + T.size * e.n), e.name), file: X.multiFile })); })];
}
/** The names, how many keygroups and parts there are, and which effects the multis use: the requests follow from them. */
async function survey(g) {
  const api = { g }; await catalog(api); cur.shapes = []; g.setBusy?.(1, 'Reading the names');
  try { for (const [i, e] of cur.cat.multis.entries()) { const d = new Uint8Array(X.MHEAD + T.size * e.n); await gather(api, [X.boardAsk()], d, `multi "${e.name}"`); if (g16(d, X.BOARD_AT)) await gather(api, X.fxAsks(i), d, `multi "${e.name}"`); cur.shapes.push(d); } } finally { g.setBusy?.(0); }
}
// programs and multis of a file: into those of their names, else new; the messages that follow go to the same one
const sending = { at: null, parts: 32 };
const def = {
  id: 'akai-s5000', brand: 'Akai', model: MODEL,
  coverage: `Edits what the ${MODEL} sends over MIDI: programs (up to 99 keygroups of 4 zones), multis with their parts and effects, sample and unit settings. Reads, sends, adds and deletes programs and multis. Samples as WAV files on its disks. No sound goes over its MIDI. Checked with its own OS 2.14 in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x47] }, sds: false, minGap: 1, gapAfter, deviceId: false, identity: false,
  recognise: (b) => { const p = parse(b); return !!p && p.code === null && ((p.sec === 0x0a && p.item === 0x03) || (p.sec === 0x0c && p.item < 3) || !!X.unbatch(b)?.set || isSetup(b)); }, isOwn: X.isUnit,
  isRequest: (b) => { const p = parse(b); if (!p || p.code !== null) return false; const u = X.unbatch(b); return u ? !u.set : ({ 0x02: p.item < 2 || (p.item > 2 && p.item < 6) || p.item >= 0x20, 0x0a: p.item >= 0x10 && p.item < 0x1a, 0x0c: p.item >= 0x40, 0x0e: p.item >= 0x10 && p.item < 0x15, 0x12: !!(p.item & 1) || p.item < 0x20 }[p.sec] ?? false); },
  describe, simulate: () => simulator({ newProgram, newMulti, newKeygroup, joinKg, kgsOf, initSetup, setupPs }), libraryItems,
  skipOnSend: (b) => { const p = parse(b); if (!p) return null; if (p.code !== null) return 'answer(s) that hold no settings'; const u = X.unbatch(b); if (u?.kind === 'sample') return 'settings of samples: open them on the Sample page'; return !cur.cat && (u || p.sec === 0x0a || p.sec === 0x0c) ? 'part(s) of programs or multis: open the Program page first, so that they find their place' : null; },
  rewriteOnSend: (b) => {
    const p = parse(b); if (!p || p.code !== null || !cur.cat) return null;
    if (p.sec === 0x0c && p.item === 0x01) { sending.parts = X.PARTS[p.data[0]] ?? 32; return null; }
    const kind = p.sec === 0x0a && p.item === 0x03 ? 'program' : p.sec === 0x0c && p.item === 0x02 ? 'multi' : null;
    if (kind) {
      const l = cur.cat[lists[kind]], n = kind === 'program' ? p.data[0] : sending.parts, name = X.decode('t', p.data, kind === 'program' ? 1 : 0), i = l.findIndex((x) => equal(x.name, name)); forget('program', 'multi');
      if (i < 0) { sending.at = l.length; l.push({ name, n }); return null; } l.splice(i, 1); l.push({ name, n }); sending.at = l.length - 1; return [message([SEC[kind][1], ...word(i), 0x08]), ...(kind === 'multi' ? [message([0x0c, 0x01, X.PARTS.indexOf(n)])] : []), b]; // (deleted, then made anew; parts find a program by its name)
    }
    const u = X.unbatch(b); if (u?.set && u.kind !== 'sample' && u.at === NONE && sending.at !== null) { const o = Uint8Array.from(b), from = (b[3] >> 5) + 6; o.set(word(sending.at), from); return [o]; } return null;
  },
  awaitOnSend: (b) => { const p = parse(b); if (!p || p.code !== null || p.ref !== null) return null; return { timeout: 3000, answer: (r) => { const a = parse(r); return !!a && a.code !== null && a.code !== 0x4f && a.sec === p.sec; }, ok: (r) => { const a = parse(r); return a?.code === 0x44 || a?.code === 0x52; } }; },
  sendQuestion: (l) => (l.some((m) => { const p = parse(m); return p?.code === null && ((p.sec === 0x0a && p.item === 0x03) || (p.sec === 0x0c && p.item === 0x02)); }) ? `Programs and multis of the same name in the ${MODEL} are replaced, the others are added.` : null),
  completeDump: async (g, { standard }) => { await survey(g); return standard(); }, beforeMissing: survey, completeDumpTitle: `Read every program and every multi of the ${MODEL} and save them in the Branch Library`, get fullDump() { return dumpSteps(); },
  afterFullDump: async ({ g, results }) => { for (const r of results) if (r.step?.rebuild && r.count) { const l = await r.step.rebuild(r.messages, g); r.messages = l ?? []; r.count = r.messages.length; } },
  objects: [program, multi, sample, setup], pages: [sampleFilesPage('s5000')],
  midiNotes: ['Notes, velocity, release velocity, pitch bend, aftertouch, controllers and program changes, on two MIDI inputs (channels 1A to 16A and 1B to 16B).'],
};
def._test = { timing, cur, exchange, catalog, readProgram, readMulti, readSample, survey, dumpSteps, addNew, sendOver, stateOf, own, setupAsks, took, errorOf, same, g32, NONE };
export default def;
