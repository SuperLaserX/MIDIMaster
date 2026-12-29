// Demo mode: an N1, N1R, N5 or N5EX in memory. It answers as Korg's MIDI document says; it was not compared with a unit.

import { writeParam } from '../../core/model/memmap.js';
import * as X from './korg-n5-codec.js';
import * as P from './korg-n5-params.js';
import * as F from './korg-ai2-fx.js';
import * as I from './korg-n5-init.js';

const { M, FN, MODE, SIZE, PERF, COUNT } = X;
const { list } = P;
const copy = (d) => Uint8Array.from(d);
const putName = (d, s, n = 10) => { for (let i = 0; i < n; i++) d[i] = s.charCodeAt(i) || 32; return d; };
const join = (a) => { const out = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let at = 0; for (const x of a) { out.set(x, at); at += x.length; } return out; };
// name, multisounds, bytes of each oscillator (places after its first)
const KINDS = [
  ['Piano', [0], { 43: 90, 45: 60, 46: 0, 47: 40, 64: 90, 66: 50, 67: 0, 68: 30 }], ['Strings', [246, 250], { 29: 80, 62: 45, 68: 60 }], ['Bass', [120], { 29: 60, 35: 40, 37: 60, 43: 50, 46: 10 }], ['Saw Lead', [371, 371], { 14: 12, 29: 85, 68: 20 }],
];
function demoProgram(n, name) {
  const [kind, waves, bytes] = KINDS[n % KINDS.length];
  const d = putName(I.initProgram(), name || `${kind} ${Math.floor(n / KINDS.length) + 1}`);
  d[10] = waves.length - 1;
  waves.forEach((w, o) => { const a = P.OSC + P.OSC2 * o; d[a] = w >> 8; d[a + 1] = w & 255; for (const [k, v] of Object.entries(bytes)) d[a + Number(k)] = v; });
  if (waves.length > 1) d[P.OSC + P.OSC2 + 5] = 8;
  return d;
}
function demoCombi(n, name) {
  const d = putName(I.initCombi(), name || `Combi ${n + 1}`);
  for (let t = 0; t < 3; t++) { const a = P.timbreAt(t); d.set([80, 0, (9 * n + 17 * t) % 100, 110 - 10 * t, 44 + 20 * t], a); d[a + 13] = 0x3f; }
  return d;
}
function demoKit(n) {
  const d = I.initKit();
  for (let k = P.KIT_KEYS[0]; k <= P.KIT_KEYS[1]; k++) { const s = (3 * (k - 12) + 7 * n) % 286; const a = P.drumAt(k); d[a] = s >> 8; d[a + 1] = s & 255; }
  return d;
}
const demoEffect = (n, bank = 'u') => putName(I.initEffect(), `Fx ${bank}${n}`, 8);

export function simulate(model, PARAMS) {
  const st = {
    channel: 0, mode: MODE.performance, global: I.initGlobal(), performance: I.initPerformance(), program: null, combi: null, kit: null,
    programs: list(100, (n) => demoProgram(n)), combis: list(100, (n) => demoCombi(n)), kits: [demoKit(37), demoKit(38)], effects: list(200, (n) => demoEffect(n % 100, n < 100 ? 'u' : 'U')), performances: list(32, (n) => { const d = I.initPerformance(); d.set([80, 0, n], 0); d[PERF.common + 18] = 100 + n; return d; }),
  };
  const lists = { program: st.programs, combi: st.combis, kit: st.kits, effect: st.effects, performance: st.performances };
  const byAddress = new Map(PARAMS.performance.filter((p) => p.at).map((p) => [p.at.join(), p]));
  const effect = () => st.performance.subarray(PERF.effect);
  const partOf = (n) => st.performance.subarray(P.partAt(n), P.partAt(n + 1));
  const upper = () => partOf(st.performance[PERF.common + 2] & 15);
  const bufferOf = { program: () => st.program, combi: () => st.combi, kit: () => st.kit, effect, performance: () => st.performance };
  const kindOfMode = { [MODE.program]: 'program', [MODE.combi]: 'combi', [MODE.kit]: 'kit', [MODE.effect]: 'effect', [MODE.performance]: 'performance', [MODE.performanceEdit]: 'performance', [MODE.multi]: 'performance' };
  const guard = { program: 0, combi: 1, kit: 2, effect: 3 };
  const locked = (kind) => kind in guard && !!((st.global[3] >> guard[kind]) & 1);
  const nameOf = (bank, n) => { const { label, names } = P.BANKS[bank]; return names?.[n] ?? (label === 'PrgU' ? X.text(st.programs[n]) : label === 'CmbU' ? X.text(st.combis[n]) : ''); };

  /** A mode with the sound of the Upper part; false: it plays none of that kind. */
  function toMode(m) {
    const kind = kindOfMode[m];
    const p = upper();
    const bank = P.bankOf(p[0], p[1]);
    if (kind === 'program') { if (P.isCombiBank(bank)) return false; st.program = copy(P.BANKS[bank].label === 'PrgU' ? st.programs[p[2]] : demoProgram(p[2], nameOf(bank, p[2]))); if (p[7]) { st.program[10] = 2; st.program[P.OSC] = 0; st.program[P.OSC + 1] = Math.max(0, P.KIT_PLACES.findIndex((x) => x && x[0] === p[0] && x[2] === p[2])); } }
    if (kind === 'combi') { if (!P.isCombiBank(bank)) return false; st.combi = copy(P.BANKS[bank].label === 'CmbU' ? st.combis[p[2]] : demoCombi(p[2], nameOf(bank, p[2]))); }
    if (kind === 'kit') { if (!p[7]) return false; const k = P.KIT_PLACES.findIndex((x) => x && x[0] === p[0] && x[2] === p[2]); st.kit = copy(k >= P.USER_KITS ? st.kits[k - P.USER_KITS] : demoKit(Math.max(0, k))); }
    st.mode = m;
    return true;
  }
  function address(m) {
    const [a, b, c] = m.at;
    const v = m.values;
    if (a === 1 && b < 16 && [0, 1, 2, 10].includes(c)) {
      const p = partOf(b);
      if (c === 10) p[7] = v[0]; else { p[c] = v[0]; if (c === 2) P.putSound(st.performance, P.partAt(b), copy(p.subarray(0, 3))); }
      return;
    }
    if (a === 0 && !b && c === 7) {
      if (v.length < 3) return;
      const own = { 80: 0, 88: 100 }[v[0]];
      effect().set(own === undefined ? demoEffect(v[2], P.FX_BANKS.find((x) => x.msb === v[0])?.label ?? 'G') : st.effects[own + v[2]]);
      return;
    }
    const p = byAddress.get(m.at.join());
    if (!p) return;
    if (p.two) { const w = v[1] ? 128 : v[0]; writeParam(st.performance, p, w); } else writeParam(st.performance, p, p.unwire ? p.unwire(v[0]) : v[0]);
  }
  function change(m) {
    if (st.mode === MODE.multi || st.mode === MODE.performance) {
      if (m.no[0]) return;
      if (!m.no[1]) { st.performance = copy(st.performances[m.value & 31]); return; }
      const p = st.mode === MODE.performance && PARAMS.performance.find((x) => x.play === m.no[1]);
      if (p) writeParam(st.performance, p, m.value);
      return;
    }
    const kind = kindOfMode[st.mode];
    const d = bufferOf[kind]?.();
    if (!d || kind === 'performance') return;
    const p = PARAMS[kind].find((x) => { const no = x.no?.(d); return no && no[0] === m.no[0] && no[1] === m.no[1] && !x.dynamic?.(d, null)?.hidden; });
    if (!p) return;
    const e = m.no[0] - 1;
    const wave = kind === 'effect' && e >= 0 && m.no[1] > 3 && P.rowsOf(d[F.place(P.FX, e).type]).some((r) => r.bit && r.at === m.no[1] + 5);
    if (wave) d[F.place(P.FX, e).rows + m.no[1] + 5] = m.value; // a wave comes as its whole byte
    else writeParam(d, p, p.received ? p.received(m.value, d) : m.value);
  }
  const namesOfBank = (b) => {
    if (b > 7) { const x = P.FX_BANKS.find((y) => y.names === b); return x && list(100, (n) => (x.label === 'u' ? X.text(st.effects[n], 0, 8) : x.label === 'U' ? X.text(st.effects[100 + n], 0, 8) : `Fx ${x.label}${n}`)); }
    return list(100, (n) => nameOf(P.bankAt(['CmbU', 'CmbA', 'CmbB', 'CmbC', 'PrgU', 'PrgA', 'PrgB', 'PrgC'][b]), n));
  };

  function handle(raw) {
    const c = st.channel;
    if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, c, 6, 2, 0x42, X.FAMILY_ID, 0, model.member, 0, 0, 0, 1, 0, 0xf7]];
    const m = X.parse(raw);
    if (!m || m.ch !== c) return null;
    const say = (code, of = m.fn) => [X.frame(c, FN.reply, code, of)];
    if (m.fn === FN.mode) {
      if (m.mode > 8) return say(3);
      if (m.mode < 5) { st.mode = m.mode; return say(0); }
      return say(toMode(m.mode) ? 0 : 2);
    }
    if (m.fn === FN.modeReq) return [M.setMode(c, st.mode)];
    if (m.fn === FN.address) { address(m); return []; }
    if (m.fn === FN.param) { change(m); return []; }
    if (m.fn === FN.namesReq) { const l = namesOfBank(m.body[0]); return l ? [M.dump(c, FN.names, join(l.map((t) => putName(new Uint8Array(X.nameLength(m.body[0])), t, X.nameLength(m.body[0])))))] : say(3); }
    const inPerf = [MODE.multi, MODE.performance, MODE.performanceEdit].includes(st.mode);
    if (m.store) {
      if (kindOfMode[st.mode] !== m.store || (m.store === 'performance' && st.mode === MODE.multi) || locked(m.store) || m.n >= COUNT[m.store]) return say(2);
      lists[m.store][m.n] = copy(bufferOf[m.store]());
      return say(0);
    }
    if (m.fn >= 0x20 && m.fn <= 0x2a) {
      const asked = m.fn + 0x10;
      if (asked === FN.global) return [M.dump(c, asked, st.global)];
      const many = X.bankKind(asked);
      if (many) return many === 'performance' && !inPerf && !model.rack ? say(2) : [M.dump(c, asked, join(lists[many]))];
      const kind = X.oneKind(asked);
      return kindOfMode[st.mode] === kind || (model.rack && /effect|performance/.test(kind)) ? [M.dump(c, asked, bufferOf[kind]())] : say(2);
    }
    if (!m.data || m.fn === FN.names) return null;
    const d = X.dataOf(m, m.fn);
    if (!d) return say(m.sum ? 2 : 1);
    if (m.fn === FN.global) { st.global = d; return say(0); }
    const many = X.bankKind(m.fn);
    if (many) { if (locked(many)) return say(2); X.slices(d, SIZE[many]).forEach((x, n) => { lists[many][n] = x; }); return say(0); }
    const kind = X.oneKind(m.fn);
    if (kindOfMode[st.mode] !== kind) return say(2);
    bufferOf[kind]().set(d);
    return say(0);
  }
  return { state: st, handle };
}
