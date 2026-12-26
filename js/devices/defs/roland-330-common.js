// The Roland SRV-330, SDE-330 and SDX-330 (1993): one editor for three units with the same system program. Everything here
// comes from their ROMs and was checked with their own code in an emulator (docs/devices/roland-srv330.md). Each
// definition gives its model, its data (roland-<id>-data.js) and the cards of its page.
//
// Messages: F0 41 <channel - 1> <model> 11 / 12 <address, 3 bytes> <size or data> <sum> F7. The address counts nibbles.
//   system 0, program change map 80h, program n (from 1) at 400h x n, the SRV-330's tables at 38000h and 39000h,
//   3FFFFh ends a write (the unit checks what came and loads its program again), 80000h changes a value of the program that plays.
// A program in the unit: name 17, 0, algorithm (2), then up to `slots` times a number and a value (2), FF. The order is the
// order on the display. The image here: name 17 | algorithm | a value (2 bytes) for every parameter | the order.

import { emptyReport } from '../../core/mainlib/common.js';
import { readParam, formatParam } from '../../core/model/memmap.js';
import { eqGraph } from '../../core/ui/eqgraph.js';
import { programList } from '../generic/program-list.js';
import { hashBytes, tidy, clamp } from './translate-helpers.js';

export const NAME = 17;
const ALG = 17, VALUES = 18, MAP = 0x80, END = 0x3ffff, LIVE = 0x80000;
const range = (n) => Array.from({ length: n }, (_, i) => i);
const U8 = (x) => Uint8Array.from(x);
const sum = (b) => (128 - (b.reduce((x, y) => x + y, 0) & 127)) & 127;
const b7 = (a) => [a >> 14 & 127, a >> 7 & 127, a & 127];
const low = (b) => b.flatMap((x) => [x & 15, x >> 4]); // two nibbles for a byte, the low one first
const word = (v) => [v & 255, v >> 8 & 255];
const two = (list) => list.map((t, i) => [i, t]);
const pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
/** '1-3,7' as numbers. */
export const ids = (text) => String(text).split(',').filter(Boolean).flatMap((x) => { const [a, b = a] = x.split('-').map(Number); return range(b - a + 1).map((i) => a + i); });

// ------------------------------------------------------------------ values as the display shows them
const hz = (v) => (v < 1000 ? `${v} Hz` : `${(v / 1000).toPrecision(3)} kHz`);
const sign = (v, text) => (v > 0 ? '+' : '') + text;
const turn = (step) => (v) => (v ? `${v < 0 ? 'L' : 'R'} ${Math.abs(v) * step}°` : '0°');
const pair = (a, b) => `${a}:${b}`;
const SOURCES = [[-1, 'Off'], [0, 'Expression pedal'], [1, 'Control switch'], [2, 'Pitch bend'], [3, 'Aftertouch'], [4, 'Note number'], [5, 'Velocity'], ...range(122).map((n) => [n + 6, `CC ${n}`])];
const WAVES = ['Triangle', 'Sine', 'Synchronized', 'Inverted'];
/** Options or a text for each display format of the units. `unit` is what the second line of the display gives. */
const FORMATS = {
  FREQ: { format: hz }, RTIME: { format: (v) => `${(v / 100).toFixed(v < 1000 ? 2 : 1)} s` }, GTIME: { format: (v) => (v < 1000 ? `${v} ms` : `${(v / 1000).toFixed(2)} s`) },
  AZIMUTH: { format: turn(1) }, Azmt: { format: turn(1) }, Dely: { format: (v) => `${(v / 10).toFixed(1)} ms` },
  TYPE: { options: two(['Rises (1→2)', 'Normal', 'Falls (1←2)']) }, Type: { options: two(['Falls (1←2)', 'Normal', 'Rises (1→2)']) },
  GATE: { options: two(['Thru', 'Gate', 'Duck']) }, SW: { options: two(['Normal', 'Toggle']) }, Input: { options: two(['Mono', 'Stereo']) },
  BYPASS: { options: two(['Off', 'On']), control: 'switch' }, 'ON/OFF': { options: two(['Off', 'On']), control: 'switch' }, Dirct: { options: two(['Off', 'On']), control: 'switch' },
  Src: { options: SOURCES, control: 'list' }, 'D-Mod': { options: two(['Normal', 'Inverted']) }, FbMod: { options: two(['Normal', 'Inverted']) }, Pol: { options: [[6, 'Normal'], [7, 'Inverted']] },
  DFMix: { format: (v) => pair(100 - v, v) }, Pan: { format: (v) => `L ${50 - v} : R ${50 + v}` }, Bal: { format: (v) => pair(100 - v, v) },
  Note: { options: [[1, '1/16'], [2, '1/8 triplet'], [3, 'Dotted 1/16'], [4, '1/8'], [5, '1/4 triplet'], [6, 'Dotted 1/8'], [7, '1/4']] }, PMd: { options: two(['High speed', 'High quality']) },
  RateL: { format: (v) => `${(v / 100).toFixed(2)} Hz` }, RateR: { format: (v) => `${(v / 100).toFixed(2)} Hz` }, Tmpo: { format: (v) => `${v} BPM` },
  Thshd: { format: (v) => (v <= -405 ? 'Off (-INF)' : `${sign(v, (v / 10).toFixed(1))} dB`) }, TSrc: { options: two(['Off', 'Tempo setting', 'MIDI clock', 'Control switch']) },
  FWAVE: { options: two(['Triangle', 'Sine', 'Exponential', 'Flanger wave 1', 'Flanger wave 2']) }, Elev: { format: (v) => `${sign(v, v * 6)}°` }, Start: { format: turn(12) },
  Dir: { options: two(['Clockwise', 'Counterclockwise']) }, RMODE: { options: two(['Off mic', 'On mic']) }, ModeS: { options: [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '1 + 4'], [6, '2 + 4'], [7, '3 + 4']] },
  Speed: { options: two(['Slow', 'Fast']) }, OD: {}, FType: { options: two(['Off', 'Low-pass', 'High-pass']) },
};
const UNIT = { ms: 'ms', Hz: 'Hz', dB: 'dB', '%': '%', deg: '°', Semitone: 'semitones', sec: 's' };
function shown(D, row) {
  const [, long, line, f, dec, min, max] = row, unit = /^Elevation/.test(long) ? '°' : UNIT[/\[(.*?)\]/.exec(line)?.[1]] || '';
  if (f === 'Q') return { format: (v) => (min === 2 && v === 2 ? 'Shelf' : (v / 10).toFixed(1)) };
  if (f === 'WAVE') return { options: two((max > 3 ? ['Triangle', 'Sine', 'Exponential', 'Chorus wave 1', 'Chorus wave 2', 'Chorus wave 3'] : WAVES).slice(0, max + 1)) };
  if (/^(4XOvr|ChFrq|AmFrq)$/.test(f)) return { options: range(max - min + 1).map((i) => { const t = D.frequencies[min + i]; return [min + i, f === 'ChFrq' && !(min + i) ? 'Off' : /k$/.test(t) ? `${t.slice(0, -1)} kHz` : `${t} Hz`]; }), control: 'list' };
  if (f === 'Azmt' && max === 30) return { format: turn(6) };
  if (FORMATS[f]) return FORMATS[f];
  const u = f.endsWith('%') ? '%' : unit, plus = f.includes('+');
  return { format: (v) => `${plus ? sign(v, '') : ''}${(v / 10 ** dec).toFixed(dec)}${u ? (u === '°' ? u : ` ${u}`) : ''}` };
}
const FIX = [[/Envlope/g, 'Envelope'], [/Dump\b/g, 'Damp'], [/\bFrq\.|\bFreq\./g, 'Frequency'], [/<Freq>/g, 'frequency'], [/<Gain>/g, 'gain'], [/\bSW\b/g, ''], [/\bDiff\./g, 'diffusion'], [/\bDens\./g, 'density'], [/\bBrill\./g, 'brilliance'], [/\bBal\./g, 'balance'], [/\bRev\b/g, 'Reverb'], [/\bFB\b/g, 'Feedback'], [/\bHi\b/g, 'High'], [/D\.Time/g, 'Time'], [/FB\.Time/g, 'Time'], [/Lch|Rch/g, ''], [/\bNo\./g, 'number'], [/\bEQ\b/g, ''], [/\bCtrl Asgn\d|\bControl \d/g, ''], [/ on\/off| ON\/OFF/g, '']];
const label = (text) => { let t = text; for (const [a, b] of FIX) t = t.replace(a, b); t = t.replace(/\s+/g, ' ').trim().replace(/^Pre delay/i, 'Pre-delay'); return t.split(' ').map((w, i) => (i && /^[A-Z][a-z]/.test(w) ? w.toLowerCase() : w)).join(' '); };

// ------------------------------------------------------------------ one unit
/**
 * u: { id, model, code, data: { PARAMS, ALGORITHMS, PRESETS, FREQUENCIES }, programs, slots, gap, sections, cards: [[section, card, ids, { labels, info }]],
 *      control: { first, each, trg, prm, bypass }, limit(id, alg), starts, common: { read, write }, algorithmText, coverage, extra(kit),
 *      spanStored: Minimum and Maximum change with a write only; also(id, d, tools, target): what to send after a live change (target: the setting is a control's Target);
 *      slow: { id: ms } live changes that take longer than 70 ms;
 *      after(d, id, tools): what else the unit changes with a setting; loaded(d, tools): what it changes when it loads a program; dynamic(id, v, d, tools) }
 */
export function make330(u) {
  const { PARAMS, ALGORITHMS, PRESETS } = u.data, N = PARAMS.length, ORDER = VALUES + 2 * N, SIZE = ORDER + u.slots, BYTES = 20 + 3 * u.slots, D = { frequencies: u.data.FREQUENCIES };
  const LISTS = ALGORITHMS.map((a) => ids(a.at(-1))), HAS = LISTS.map((l) => new Set(l)), ALGS = ALGORITHMS.length;
  const algOf = (d) => (d[ALG] < ALGS ? d[ALG] : 0), has = (d, id) => HAS[algOf(d)].has(id);
  const val = (d, id) => (d[VALUES + 2 * id] | d[VALUES + 2 * id + 1] << 8) << 16 >> 16;
  const put = (d, id, v) => { d[VALUES + 2 * id] = v & 255; d[VALUES + 2 * id + 1] = v >> 8 & 255; return d; };
  const orderOf = (d) => { const l = LISTS[algOf(d)], ok = HAS[algOf(d)], seen = new Set(); for (const id of d.subarray(ORDER, SIZE)) if (ok.has(id)) seen.add(id); for (const id of l) seen.add(id); return [...seen]; };
  const putOrder = (d, list) => { d.fill(255, ORDER, SIZE); d.set(list.slice(0, u.slots), ORDER); return d; };
  const algText = (a) => u.algorithmText(ALGORITHMS[a]);
  const limits = (id, alg) => { const [, , , , , min, max] = PARAMS[id], own = u.limit?.(id, alg); return Array.isArray(own) ? own : [min, own ?? max]; };
  /** What a pedal or a controller can move: the settings of the algorithm and Bypass. */
  const C = u.control, isControl = (id) => id > C.first && id <= C.first + C.count * C.each, partOf = (id) => (isControl(id) ? (id - C.trg + C.each) % C.each : -1); // 0 target, 1 Min, 2 Max
  const TARGETS = LISTS.map((l) => [...l.filter((id) => id < C.first).sort((a, b) => a - b), C.bypass]);
  const wholeName = new Map(); // parameter -> 'Card: label'
  const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(0, NAME), (c) => (c === 0xa5 ? 0xb7 : c > 31 && c < 127 ? c : 32))).trimEnd();
  const writeName = (d, t) => { const s = String(t).padEnd(NAME).slice(0, NAME); for (let i = 0; i < NAME; i++) { const c = s.charCodeAt(i); d[i] = c === 0xb7 ? 0xa5 : c > 31 && c < 127 ? c : 32; } return d; };
  function blank(alg = 0, name = 'Init') {
    const d = writeName(new Uint8Array(SIZE), name); d[ALG] = alg; PARAMS.forEach((p, id) => put(d, id, Math.max(p[5], Math.min(p[6], p[7])))); // a few defaults in the ROM are out of range
    for (let k = 0; k < C.count; k++) spanFit(d, k);
    return putOrder(d, LISTS[alg]);
  }
  const tools = { val, put, has, blank, clamp, PARAMS, limits, algOf };
  const minOf = (k) => C.trg + k * C.each + 1, targetOf = (d, k) => val(d, C.trg + k * C.each);
  /** Min and Max of a control stay in the range of its target. */
  function spanFit(d, k, full = false) {
    const t = targetOf(d, k); if (!PARAMS[t]) return d; const [lo, hi] = limits(t, algOf(d)), at = minOf(k);
    put(d, at, full ? lo : Math.max(lo, Math.min(hi, val(d, at)))); put(d, at + 1, full ? hi : Math.max(lo, Math.min(hi, val(d, at + 1)))); return d;
  }
  /** A program as the unit accepts it: each value in its range, each target one of the algorithm. */
  function legal(x) {
    const d = Uint8Array.from(x), alg = d[ALG] = algOf(d); putOrder(d, orderOf(d));
    for (const id of LISTS[alg]) { if (partOf(id) >= 0 && partOf(id) < 3 || id === C.prm) continue; const [lo, hi] = limits(id, alg); put(d, id, Math.max(lo, Math.min(hi, val(d, id)))); }
    for (let k = 0; k < C.count; k++) { if (!TARGETS[alg].includes(targetOf(d, k))) { put(d, C.trg + k * C.each, TARGETS[alg].includes(C.level) ? C.level : TARGETS[alg][0]); } spanFit(d, k); }
    if (!has(d, val(d, C.prm)) || val(d, C.prm) > PARAMS[C.prm][6]) put(d, C.prm, has(d, C.level) ? C.level : TARGETS[alg][0]);
    return d;
  }
  const pack = (x) => { const d = legal(x), o = new Uint8Array(BYTES).fill(255); o.set(d.subarray(0, NAME)); o[17] = 0; o[18] = d[ALG]; o[19] = 0; orderOf(d).slice(0, u.slots).forEach((id, i) => { o[20 + 3 * i] = id; o[21 + 3 * i] = d[VALUES + 2 * id]; o[22 + 3 * i] = d[VALUES + 2 * id + 1]; }); for (let i = orderOf(d).length; i < u.slots; i++) o.set([255, 0, 0], 20 + 3 * i); return o; };
  function unpack(o) {
    if (o.length < BYTES || o[18] >= ALGS || o[19]) return null; const d = blank(o[18], ''), list = []; d.set(o.subarray ? o.subarray(0, NAME) : o.slice(0, NAME));
    for (let i = 0; i < u.slots; i++) { const id = o[20 + 3 * i]; if (id === 255) break; if (id < N) { list.push(id); d[VALUES + 2 * id] = o[21 + 3 * i]; d[VALUES + 2 * id + 1] = o[22 + 3 * i]; } }
    putOrder(d, list); return putOrder(d, orderOf(d));
  }

  // ---------------------------------------------------------------- messages
  const dev = (ctx) => (ctx?.deviceId ?? 0) & 31, chan = (ctx) => (ctx?.channel ?? 0) & 15;
  const dt1 = (addr, data, ctx) => { const p = [...b7(addr), ...data]; return [0xf0, 0x41, dev(ctx), u.code, 0x12, ...p, sum(p), 0xf7]; };
  const rq1 = (addr, size, ctx) => { const p = [...b7(addr), ...b7(size)]; return [0xf0, 0x41, dev(ctx), u.code, 0x11, ...p, sum(p), 0xf7]; };
  function parse(raw) {
    if (!raw || raw.length < 11 || raw[0] !== 0xf0 || raw[1] !== 0x41 || raw[3] !== u.code || raw.at(-1) !== 0xf7 || (raw[4] !== 0x11 && raw[4] !== 0x12)) return null;
    const p = Array.from(raw.slice(5, -1)); if (sum(p)) return null; return { dev: raw[2], ask: raw[4] === 0x11, addr: p[0] << 14 | p[1] << 7 | p[2], data: p.slice(3, -1) };
  }
  const split = (addr, nibbles, ctx) => range(Math.ceil(nibbles.length / 128)).map((i) => dt1(addr + 128 * i, nibbles.slice(128 * i, 128 * i + 128), ctx));
  const done = (ctx) => dt1(END, [0], ctx);
  const place = (n) => 0x400 * (n + 1); // program n, from 0
  const storeMsgs = (n, d, ctx) => [...split(place(n), low([...pack(d)]), ctx), done(ctx)];
  const liveMsg = (id, v, ctx) => dt1(LIVE, low([id, ...word(v)]), ctx);
  /** Everything in some messages: programs by number, system bytes, tables. */
  class Collector {
    constructor() { this.n = new Map(); }
    add(raw) { const m = parse(raw); if (!m || m.ask || m.addr >= 0x40000) return false; m.data.forEach((v, i) => this.n.set(m.addr + i, v)); return true; }
    bytes(addr, count) { const o = new Uint8Array(count); for (let i = 0; i < count; i++) { const a = this.n.get(addr + 2 * i), b = this.n.get(addr + 2 * i + 1); if (a === undefined || b === undefined) return null; o[i] = a & 15 | (b & 15) << 4; } return o; }
    program(n) { const b = this.bytes(place(n), BYTES); return b && unpack(b); }
    get programs() { return range(u.programs).filter((n) => this.n.has(place(n))).map((n) => [n, this.program(n)]).filter(([, d]) => d); }
    get system() { return systemFrom(this.n); }
  }
  const collect = (msgs) => { const c = new Collector(); for (const m of msgs) c.add(m); return c; };

  // ---------------------------------------------------------------- the state of the connection
  const states = new WeakMap(), noCtx = {};
  const stateOf = (ctx) => { const k = ctx && typeof ctx === 'object' ? ctx : noCtx; if (!states.has(k)) states.set(k, { at: 0, live: -1, map: null, edit: { er: 0, amb: 0 } }); return states.get(k); };
  /** The program change that leads to program n (from 0; presets follow the own ones), or -1. */
  const changeFor = (n, ctx) => { const m = stateOf(ctx).map; return m ? m.indexOf(n) : n < 128 ? n : -1; };

  // ---------------------------------------------------------------- the parameters of the page
  const params = [{ key: 'algorithm', label: 'Algorithm', section: 'main', group: 'Algorithm', offset: ALG, size: 1, options: range(ALGS).map((a) => [a, algText(a)]), control: 'list', help: 'Send puts a new algorithm into the unit. Settings that both algorithms have keep their values.',
    get: algOf, set: (d, v) => { d[ALG] = v; putOrder(d, LISTS[v]); d.set(legal(d)); return d; } }];
  const layout = [{ group: 'Algorithm' }];
  function add(id, section, group, text, x = {}) {
    const row = PARAMS[id], f = shown(D, row), t = text || label(row[1]); wholeName.set(id, `${group}: ${t}`);
    params.push({ key: `p${id}`, label: t, section, group, offset: VALUES + 2 * id, size: 2, min: row[5], max: row[6], ...f, id, get: (d) => val(d, id), set: (d, v) => { put(d, id, v); u.after?.(d, id, tools); return d; }, help: u.help?.[id] || `${row[0]} on the display.`, dynamic: (d) => ({ hidden: !has(d, id), ...(u.limit && !f.options ? { min: limits(id, algOf(d))[0], max: limits(id, algOf(d))[1] } : {}), ...u.dynamic?.(id, val(d, id), d, tools) }), ...x });
  }
  for (const [section, group, list, x = {}] of u.cards) {
    layout.push({ group, ...(x.wide ? { wide: true } : {}) });
    ids(list).forEach((id, i) => add(id, section, group, x.labels?.[i]));
  }
  const optionName = (id) => (id === C.bypass ? 'Bypass' : wholeName.get(id) || label(PARAMS[id][1]));
  const listFor = (d, now) => { const l = TARGETS[algOf(d)]; return (l.includes(now) || !PARAMS[now] ? l : [...l, now]).map((id) => [id, optionName(id)]); };
  add(C.first, 'control', 'Control switch', 'Mode');
  layout.push({ group: 'Control switch' });
  for (let k = 0; k < C.count; k++) {
    const g = `Control ${k + 1}`, trg = C.trg + k * C.each, at = minOf(k); layout.push({ group: g });
    add(trg - (C.each === 5 ? 2 : 1), 'control', g, 'Source'); if (C.each === 5) add(trg - 1, 'control', g, 'Mode');
    add(trg, 'control', g, 'Target', { control: 'list', min: undefined, max: undefined, options: [[C.bypass, 'Bypass']], set: (d, v) => { put(d, trg, v); return spanFit(d, k, true); }, dynamic: (d) => ({ hidden: !has(d, trg), options: listFor(d, val(d, trg)) }) });
    for (const [i, t] of [[0, 'Minimum'], [1, 'Maximum']]) {
      add(at + i, 'control', g, t, { dynamic: (d) => { const id = targetOf(d, k), row = PARAMS[id]; if (!row) return { hidden: !has(d, at) }; const f = shown(D, row), [min, max] = limits(id, algOf(d)); return { hidden: !has(d, at), min, max, options: f.options, control: f.options && f.options.length > 12 ? 'list' : undefined, format: f.format }; } });
    }
  }
  add(C.bypass, 'main', 'Program', 'Bypass');
  add(C.prm, 'main', 'Program', 'Value on the display', { control: 'list', min: undefined, max: undefined, options: [[C.level, 'Level']], help: 'The setting that the unit shows below the name of the program.', dynamic: (d) => ({ hidden: !has(d, C.prm), options: listFor(d, val(d, C.prm)).filter(([id]) => id !== C.bypass || PARAMS[C.prm][6] >= id) }) });
  layout.push({ group: 'Program' });
  const byKey = new Map(params.map((p) => [p.key, p]));

  function drawEq(first) {
    return ({ data, prev, set }) => {
      if (!has(data, first)) return null;
      const get = (key) => { const p = byKey.get(key), v = readParam(data, p); return { v, text: formatParam(p, v), min: p.min, max: p.max }; };
      const band = (i, text, shelf) => ({ type: shelf && val(data, first + i + 2) === 2 ? shelf : 'peak', freq: `p${first + i}`, gain: `p${first + i + 1}`, q: `p${first + i + 2}`, label: text });
      return eqGraph({ spec: { bands: [band(0, 'Low', 'lowshelf'), band(3, 'Mid'), band(6, 'High', 'highshelf')], range: 12 }, get, set, prev });
    };
  }

  // ---------------------------------------------------------------- reading and choosing
  async function read(api, addr, size, whole, what) {
    const c = new Collector(); let any = 0;
    try { await api.g.client.request(U8(rq1(addr, size, api.ctx)), { collect: (m, r) => { if (!c.add(r ?? m.raw)) return false; any++; return true; }, complete: () => whole(c) && (!u.tail || c.n.has(u.tail) || addr < 0x400), quiet: 700, resolveOnQuiet: true, timeout: 3000 }); } catch (err) {
      if (!any && /time|answer|respon|reply/i.test(err?.message ?? '')) throw new Error(`No answer. The device ID here must be the ${u.model}'s RX MIDI channel less one (see the Connect page).`); throw err;
    }
    if (!whole(c)) throw new Error(`The ${u.model} did not send ${what} completely. Read again.`); return c;
  }
  const readProgram = async (api, n) => (await read(api, place(n), BYTES * 2, (c) => c.program(n), 'the program')).program(n);
  const readSystem = async (api) => { const d = (await read(api, 0, 8, (c) => c.system, 'its settings')).system; stateOf(api.ctx).map = mapOf(d); return d; };
  const send = async (api, msgs) => { for (const m of msgs) await api.g.client.send(U8(m)); };
  /** Plays a program on the unit. False when no program change leads to it. */
  async function choose(api, n) {
    const st = stateOf(api.ctx); if (!st.map) await readSystem(api);
    const pc = changeFor(n, api.ctx); if (pc < 0) return false;
    await send(api, [[0xc0 | chan(api.ctx), pc]]); await pause(api.g.demo ? 5 : 60); return true;
  }
  const noWay = (n) => `No program change leads to program ${n + 1}. Give it one on the System page.`;
  async function openSlot(api, bank, i) {
    const st = stateOf(api.ctx);
    if (bank) throw new Error(`The ${u.model} does not send its presets. Copy the preset to a user program on the unit first.`);
    const ok = await choose(api, i), d = await readProgram(api, i); u.loaded?.(d, tools); st.at = i; st.live = ok ? algOf(d) : -1;
    if (!ok) api.toast?.(`${noWay(i)} Until then the unit does not play what you change here.`, 'warn', 8000);
    return d;
  }
  const same = (a, b) => { const x = pack(a), y = pack(b); return x.every((v, i) => v === y[i]); };

  const program = {
    key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, cols: 3, fetchOnOpen: false, readNeedsButton: 'open a program in the list', generator: true, patchKinds: ['effect'],
    init: () => { const d = blank(u.starts?.[0]?.[1] ?? 0); u.loaded?.(d, tools); return d; }, params, layout, name: nameOf, category: () => 'none',
    sections: u.sections, emptySection: () => 'This algorithm has no settings here.',
    groupInfo: { ...Object.fromEntries(u.cards.filter(([, , , x]) => x?.info).map(([, g, , x]) => [g, x.info])), ...Object.fromEntries((u.eqs || []).map(([g, first]) => [g, { draw: drawEq(first), wide: true }])),
      ...Object.fromEntries(range(C.count).map((k) => [`Control ${k + 1}`, { envelope: false, ...(k ? {} : { note: `A pedal or a MIDI controller moves the target between Minimum and Maximum.${u.spanStored ? ' These two go out with Send.' : ''}` }) }])), ...u.info },
    nameField: { length: NAME, get: nameOf, set: writeName, chars: String.fromCharCode(...range(95).map((i) => i + 32)) + '\u00b7', label: 'Name', help: 'Up to 17 characters' },
    note: 'Open a program in the list: you then hear changes at once. A new algorithm or name goes out with Send.',
    fetch: (api) => openSlot(api, 0, stateOf(api.ctx).at),
    sendParam: (p, v, d, ctx) => {
      if (p.id === undefined || stateOf(ctx).live !== algOf(d) || !has(d, p.id) || partOf(p.id) < 0 && p.max !== undefined && val(d, p.id) > PARAMS[p.id][6]) return [];
      const target = partOf(p.id) === 0, extra = [...(target && !u.spanStored ? [p.id + 1, p.id + 2] : []), ...(u.also?.(p.id, d, tools, target) || [])]; if (u.spanStored && [1, 2].includes(partOf(p.id))) return []; return [p.id, ...extra].map((id) => liveMsg(id, val(d, id), ctx));
    },
    sendAll: { label: 'Send', title: 'Write the program into the unit, where it was opened', memory: true,
      question: (d, ctx) => { const n = stateOf(ctx).at, was = ctx?.names?.program?.get?.(`0:${n}`); return `Replace program ${n + 1}${was ? ` ("${was}")` : ''} on the ${u.model}? Memory Protect must be off.`; },
      build: (d, ctx) => { const st = stateOf(ctx), pc = changeFor(st.at, ctx); st.live = pc < 0 ? -1 : algOf(d); return [...storeMsgs(st.at, d, ctx), ...(pc < 0 ? [] : [[0xc0 | chan(ctx), pc]])]; } },
    actions: [{ label: 'New…', title: 'Start from an algorithm with its own basic settings', sends: false, run: async (api) => {
      const list = u.starts || range(ALGS).map((a) => [algText(a), a]);
      const pick = await api.form('New program', [{ key: 'n', label: 'Start from', type: 'select', value: '0', options: list.map(([t], i) => ({ value: String(i), label: t })) }], 'Load');
      if (!pick) return false; const [t, alg, set] = list[Number(pick.n)], d = blank(alg, t.slice(0, NAME)); for (const [id, v] of Object.entries(set || {})) put(d, Number(id), v); u.loaded?.(d, tools); api.setData(legal(d)); return false;
    } }],
    toSyx: (d, ctx) => storeMsgs(stateOf(ctx).at, d, ctx).flat(), fromSyx: (msgs) => collect(msgs).programs[0]?.[1] ?? null,
    slots: {
      label: 'Programs', banks: [[0, `User 1-${u.programs}`], [1, `Presets ${u.programs + 1}-${u.programs + PRESETS.length}`]], count: (b) => (b ? PRESETS.length : u.programs), slotLabel: (b, i) => String((b ? u.programs : 0) + i + 1), name: nameOf, writable: (b) => b === 0,
      readable: (b) => b === 0, names: (b) => (b ? PRESETS : null),
      note: (b) => (b ? 'Play selects a preset. The unit does not send presets: copy one to a user program on the unit to edit it.' : 'Edit opens a program and plays it. Store needs Memory Protect off.'),
      fetch: openSlot, fetchName: async (api, b, i) => (b ? PRESETS[i] : nameOf(await readProgram(api, i))),
      play: async (api, b, i) => { const n = (b ? u.programs : 0) + i, st = stateOf(api.ctx); if (!(await choose(api, n))) { api.toast?.(noWay(n), 'warn', 8000); return; } st.live = -1; },
      store: (_b, i, ctx, d) => { const st = stateOf(ctx); if (st.at !== i) st.live = -1; return storeMsgs(i, d, ctx); },
      stored: async (api, _b, i, d) => { await pause(api.g.demo ? 5 : 900); if (same(await readProgram(api, i), d)) return true; api.toast?.(`Not stored: switch Memory Protect of the ${u.model} off.`, 'warn', 8000); return false; },
    },
    toCommon, fromCommon,
  };

  // ---------------------------------------------------------------- translation
  const FAMILY = u.id;
  const eqIds = u.control.eq;
  function toCommon(d) {
    const fx = u.common.read(d, tools);
    if (has(d, eqIds)) {
      const bands = [[0, 'LOW', 'lowshelf'], [3, 'MID', 'peak'], [6, 'HI', 'highshelf']].map(([i, name, kind]) => ({ name, kind: val(d, eqIds + i + 2) === 2 ? kind : 'peak', hz: val(d, eqIds + i), gain: val(d, eqIds + i + 1) / 10, q: val(d, eqIds + i + 2) / 10 }));
      if (bands.some((b) => b.gain)) fx.eq = { type: '3-band EQ', bands };
    }
    const data = legal(d);
    return { model: 1, kind: 'effect', name: nameOf(d), effects: fx, extra: { family: FAMILY, model: u.model, data: Array.from(data), match: hashBytes(data.slice(NAME)) } };
  }
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra;
    if (x?.family === FAMILY && x.data?.length === SIZE) { r.mapped.push(`Program (exact, ${u.model})`); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
    const fx = c?.effects || {}, used = new Set(), alg = u.common.algorithm(fx), d = blank(alg ?? (base?.length === SIZE ? algOf(base) : 0));
    if (c?.name) writeName(d, String(c.name).replace(/[^\x20-\x7e]/g, ' ').slice(0, NAME));
    u.common.write(d, fx, r, used, tools);
    const bands = (fx.eq?.bands || []).filter((b) => b?.hz > 0 && Number.isFinite(b.gain));
    if (bands.length) {
      for (const [i, name, at, lo, hi] of [[0, 'LOW', 250, 20, 2000], [3, 'MID', 1000, 200, 8000], [6, 'HI', 4000, 1500, 20000]]) {
        const b = bands.find((y) => String(y.name || '').toUpperCase() === name) || bands.reduce((a, y) => (Math.abs(Math.log(y.hz / at)) < Math.abs(Math.log(a.hz / at)) ? y : a));
        put(d, eqIds + i, clamp(b.hz, lo, hi)); put(d, eqIds + i + 1, clamp(b.gain * 10, -120, 120));
        put(d, eqIds + i + 2, i !== 3 && b.kind && b.kind !== 'peak' ? 2 : Number.isFinite(b.q) ? clamp(b.q * 10, 3, 100) : 10);
      }
      used.add('eq'); r.approximated.push('EQ: each band from the source band of its name, else the nearest by frequency');
    }
    for (const k of Object.keys(fx)) if (!used.has(k) && fx[k] && (fx[k].level ?? 1) > 0) r.dropped.push(`Effect ${k}`);
    u.loaded?.(d, tools); return { data: legal(d), report: tidy(r) };
  }

  // ---------------------------------------------------------------- the system settings and the program change map
  const SYS = 5 + (u.direct ? 1 : 0), LAST = u.programs + PRESETS.length, SYSTEM = SYS + 256;
  const mapOf = (d) => range(128).map((i) => d[SYS + 2 * i] | d[SYS + 2 * i + 1] << 8);
  function systemFrom(n) {
    const d = new Uint8Array(SYSTEM); for (let i = 0; i < SYS; i++) { if (!n.has(i)) return null; d[i] = n.get(i); }
    for (let i = 0; i < 128; i++) { let v = 0; for (let k = 0; k < 4; k++) { const x = n.get(MAP + 4 * i + k); if (x === undefined) return null; v = v << 4 | x & 15; } d[SYS + 2 * i] = v & 255; d[SYS + 2 * i + 1] = v >> 8; }
    return d;
  }
  const nibbles = (v) => [v >> 12 & 15, v >> 8 & 15, v >> 4 & 15, v & 15]; // the map has the high nibble first
  const initSystem = () => { const d = new Uint8Array(SYSTEM); d.set([1, 1, 127, 0, 50, 2].slice(0, SYS)); for (let i = 0; i < 128; i++) d[SYS + 2 * i] = i; return d; };
  const systemMsgs = (d, ctx) => [dt1(0, Array.from(d.subarray(0, SYS)), ctx), ...split(MAP, mapOf(d).flatMap((v) => nibbles(v < LAST ? v : 0)), ctx)];
  /** The places that a program change can lead to: user programs with the names read so far, then the presets. */
  const PLACES = programList({ object: 'program', values: range(LAST), slot: (v) => (v < u.programs ? [0, v] : null), label: (v) => (v < u.programs ? `User ${v + 1}` : `${v + 1} ${PRESETS[v - u.programs]}`) });
  const sys = (key, text, offset, x) => ({ key, label: text, offset, group: 'System', ...x });
  const system = {
    key: 'system', page: 'System', icon: '⚙', label: 'System', namesFrom: ['program'], size: SYSTEM, cols: 4, mainlib: false, init: initSystem, fetch: readSystem,
    params: [
      sys('omni', 'Omni', 0, { options: two(['Off', 'On']), control: 'switch', help: 'Program changes and controllers on every channel. SysEx still needs the channel of the unit.' }),
      sys('rxpc', 'Receive program change', 1, { options: two(['Off', 'On']), control: 'switch' }),
      sys('pedal', 'Expression pedal sends', 2, { control: 'list', options: [[127, 'Off'], ...[...range(32), ...range(32).map((i) => i + 64)].map((v) => [v, `CC ${v}`])] }),
      sys('bypass', 'Bypass button', 3, { options: two(['Bypass', 'Mute']), help: 'Bypass leaves the direct sound on. Mute stops all sound.' }),
      ...(u.direct ? [sys('direct', 'Direct sound', 5, { options: two(['Off', 'On', 'As the program says']) })] : []),
      sys('contrast', 'Display contrast', 4, { min: 0, max: 100 }),
      ...range(128).map((i) => ({ key: `pc${i + 1}`, label: `Program ${i + 1}`, offset: SYS + 2 * i, size: 2, group: `Program change ${i - i % 16 + 1}-${i - i % 16 + 16}`, control: 'list', ...PLACES, get: (d) => d[SYS + 2 * i] | d[SYS + 2 * i + 1] << 8, set: (d, v) => { d[SYS + 2 * i] = v & 255; d[SYS + 2 * i + 1] = v >> 8; }, map: i, help: 'What the unit plays for this program change.' })),
    ],
    note: 'Changes go to the unit at once and stay there. MIDI channels, MIDI Thru and Memory Protect are set on the unit only.',
    sendParam: (p, v, d, ctx) => { if (p.map === undefined) return dt1(p.offset, [d[p.offset]], ctx); const st = stateOf(ctx); if (st.map) st.map[p.map] = v; return dt1(MAP + 4 * p.map, nibbles(v), ctx); },
    sendAll: { label: 'Send', memory: true, question: () => `Replace the system settings and the program change map of the ${u.model}? Memory Protect must be off.`, build: (d, ctx) => { stateOf(ctx).map = mapOf(d); return systemMsgs(d, ctx); } },
    toSyx: (d, ctx) => systemMsgs(d, ctx).flat(), fromSyx: (msgs) => collect(msgs).system,
  };

  const kit = { ...u, SIZE, BYTES, dt1, rq1, parse, split, done, collect, Collector, stateOf, read, range, low, pause, two, hz, turn, sign };
  const more = u.extra ? u.extra(kit) : { objects: [] };

  // ---------------------------------------------------------------- demo mode: the unit as its program answers
  function simulate({ protect = false } = {}) {
    const mem = new Map(), st = { protect, mem, change: 0, live: [] }; const ctx = { deviceId: 0 };
    const take = (msgs) => { for (const m of msgs) { const p = parse(m); p.data.forEach((v, i) => mem.set(p.addr + i, v)); } };
    const list = u.starts || range(ALGS).map((a) => [algText(a), a]);
    for (let n = 0; n < u.programs; n++) { const [t, alg, set] = list[n % list.length], d = blank(alg, n < list.length ? t : `${t.slice(0, 13)} ${n + 1}`); for (const [id, v] of Object.entries(set || {})) put(d, Number(id), v); u.loaded?.(d, tools); take(split(place(n), low([...pack(d)]), ctx)); }
    take(systemMsgs(initSystem(), ctx)); more.demo?.(take);
    const out = (from, to) => { const o = []; for (let a = from; a < to; a += 128) { const x = []; for (let i = a; i < Math.min(to, a + 128); i++) x.push(mem.get(i) ?? 0); o.push(U8(dt1(a, x, ctx))); } return o; };
    return { state: st, handle(raw) {
      if ((raw[0] & 0xf0) === 0xc0) { st.change = raw[1]; return []; }
      const m = parse(raw); if (!m || m.dev !== 0) return [];
      if (!m.ask) { if (m.addr >= LIVE) { st.live.push(m.data); return []; } if (!st.protect) m.data.forEach((v, i) => mem.set(m.addr + i, v)); return []; }
      const size = Math.max(1, m.data[0] << 14 | m.data[1] << 7 | m.data[2]); if (m.addr >= 0x40000) return [];
      if (m.addr < 0x400) return [U8(dt1(0, range(SYS).map((i) => mem.get(i)), ctx)), ...out(MAP, MAP + 512)];
      const o = []; for (let n = (m.addr >> 10) - 1; n < u.programs && place(n) < m.addr + size; n++) o.push(...out(place(n), place(n) + 2 * BYTES)); return [...o, ...(more.answer?.(out) || [])];
    } };
  }

  // ---------------------------------------------------------------- the definition
  const PART = 25, wait = { timeout: 4000, quiet: 900 };
  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === u.code;
  const what = (m) => {
    if (m.addr >= LIVE) return m.addr === LIVE && m.data.length === 6 ? `change of ${optionName(m.data[0] | m.data[1] << 4)}` : 'panel message';
    if (m.addr === END) return 'end of a write'; if (m.addr < MAP) return 'system settings'; if (m.addr < 0x400) return 'program change map';
    if (more.what?.(m.addr)) return more.what(m.addr); const n = (m.addr >> 10) - 1; return n < u.programs ? `program ${n + 1}` : 'data';
  };
  const words = (c) => { const p = c.programs, o = []; if (p.length) o.push(p.length === 1 ? `program ${p[0][0] + 1}` : `${p.length} programs`); if (c.system) o.push('the system settings'); o.push(...(more.words?.(c) || [])); return o; };
  const def = {
    coverage: u.coverage, sysex: { manufacturer: [0x41], model: [u.code], deviceIdDefault: 0 }, identity: false, keyboard: false, minGap: u.gap,
    // measured in the emulator: after a write the unit shows "Receiving ...." and "Checking ....", and takes no program change
    // (0.6 s, up to 1 s for programs on the SRV-330); a live change too soon after a program change or another one is lost
    gapAfter: (raw) => { if ((raw[0] & 0xf0) === 0xc0) return 300; const m = raw[0] === 0xf0 ? parse(raw) : null; return !m || m.ask ? 0 : m.addr === END ? u.busy || 1000 : m.addr === LIVE ? u.slow?.[m.data[0] | m.data[1] << 4] || 70 : m.addr < 0x400 ? 800 : 0; },
    unitSetup: [
      { name: '9:Memory Protect', value: 'OFF', where: 'Press SYSTEM, then select page 9.', need: 'stores and system changes.', required: true },
      { name: '2:RX MIDI Ch.', value: '1 (device ID 0 here)', where: 'Press SYSTEM, then select page 2.', need: 'every message.', required: true, more: 'The device ID of the unit is this channel less one. For another channel, set the MIDI channel and the device ID on this page.' },
      { name: '3:TX MIDI Ch.', value: 'As 2:RX MIDI Ch.', where: 'Press SYSTEM, then select page 3.', need: 'reading.', required: true },
      { name: '4:RX Prg Change', value: 'ON', where: 'Press SYSTEM, then select page 4.', need: 'opening programs.' },
    ],
    isOwn, isRequest: (raw) => isOwn(raw) && raw[4] === 0x11, recognise: (raw) => { const m = parse(raw); return !!m && !m.ask; },
    describe: (raw) => { if (!isOwn(raw)) return null; const m = parse(raw); return m ? `${u.model} ${m.ask ? 'request for ' : ''}${what(m)}` : `${u.model} message with a wrong checksum`; },
    libraryItems: (msgs) => { const c = collect(msgs), of = (from, to) => msgs.filter((m) => { const p = parse(m); return p && !p.ask && p.addr >= from && p.addr < to; });
      return [...c.programs.map(([n, d]) => ({ key: `p${n}`, label: `Program ${n + 1}`, name: nameOf(d), object: 'program', data: d, msgs: [...of(place(n), place(n + 1)), done()] })), ...(c.system ? [{ key: 'system', label: 'System', name: 'System', object: 'system', data: c.system, msgs: of(0, 0x400) }] : []), ...(more.items?.(c, of) || [])]; },
    sendQuestion: (msgs) => { const c = collect(msgs), l = words(c); return l.length && (c.programs.length > 1 || c.system || more.words?.(c).length) ? `This replaces ${l.join(' and ')} on the ${u.model}. Memory Protect must be off.` : null; },
    fullDump: [{ label: 'System settings and map', entry: 'System settings', bytes: (ctx) => rq1(0, 8, ctx), accept: (raw) => { const m = parse(raw); return !!m && !m.ask && m.addr < 0x400; }, expect: (got) => !!collect(got).system, seconds: 1, ...wait },
      ...range(Math.ceil(u.programs / PART)).map((k) => ({ label: `Programs ${k * PART + 1}-${(k + 1) * PART}`, entry: `Programs 1-${u.programs}`, bytes: (ctx) => rq1(place(k * PART), 0x400 * PART, ctx), accept: (raw) => { const m = parse(raw); return !!m && !m.ask && m.addr >= 0x400 && m.addr < 0x38000; }, expect: (got) => { const c = collect(got); return range(PART).every((i) => c.bytes(place(k * PART + i), BYTES)); }, seconds: Math.ceil(PART * BYTES * 2 * 1.08 / 3125) + (u.tail ? 2 : 0), ...wait, ...(u.tail ? { quiet: 2500 } : {}) })), ...(more.dump?.(wait) || [])],
    requests: [{ label: 'System settings', bytes: (ctx) => rq1(0, 8, ctx) }, { label: 'Program 1', bytes: (ctx) => rq1(place(0), BYTES * 2, ctx) }, ...(more.requests || [])],
    simulate: (o) => simulate(o), objects: [program, ...more.objects, system],
    midiNotes: [
      `F0 41 <RX channel - 1> ${u.code.toString(16).toUpperCase()} <11 request, 12 data> <address, 3 bytes> <size or data> <sum> F7. Data are nibbles, the low one first; the program change map has the high one first.`,
      `00 00 00 system, 00 01 00 program change map, 00 08 00 program 1, 00 10 00 program 2 and so on. 0F 7F 7F ends a write: the unit then checks the programs and loads the one that plays again.`,
      '20 00 00 changes one value of the program that plays: its number (2 nibbles) and the value (4 nibbles). The unit does not send the program that plays, nor its presets.',
    ],
  };
  return { def, _test: { u, PARAMS, ALGORITHMS, LISTS, TARGETS, params, program, system, blank, legal, pack, unpack, val, put, has, orderOf, putOrder, tools, collect, parse, dt1, rq1, storeMsgs, liveMsg, place, toCommon, fromCommon, simulate, limits, shown: (id) => shown(D, PARAMS[id]), stateOf, mapOf, systemMsgs, SIZE, BYTES, more, minOf, openSlot, choose } };
}
