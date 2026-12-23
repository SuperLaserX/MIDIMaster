// Demo mode: an NS5R in memory, answering as its own system does (tests/korg-ns5r-emu.test.js).

import { writeParam } from '../../core/model/memmap.js';
import * as X from './korg-ns5r-codec.js';
import * as P from './korg-ns5r-params.js';
import * as F from './korg-ai2-fx.js';
import * as I from './korg-ns5r-init.js';

const { M, FN, MODE, SIZE, MULTI, COUNT } = X;
const { list } = P;
const putName = (d, s, n = 10) => { for (let i = 0; i < n; i++) d[i] = s.charCodeAt(i) || 32; return d; };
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
  for (let t = 0; t < 3; t++) { const a = P.timbreAt(t); d.set([0, 0, (9 * n + 17 * t) % 128, 110 - 10 * t, 44 + 20 * t], a); d[a + 13] = 0x3f; }
  return d;
}
function demoKit(n) {
  const d = I.initKit();
  for (let k = P.KIT_KEYS[0]; k <= P.KIT_KEYS[1]; k++) { const s = (3 * (k - 12) + 7 * n) % 286; const a = P.drumAt(k); d[a] = s >> 8; d[a + 1] = s & 255; if (n < P.USER_KITS) for (const c of [2, 3, 7, 8, 9, 10]) d[a + c] = P.kitValue(n, k, c) & 255; }
  return d;
}
const demoEffect = (n, name) => putName(I.initEffect(), name || `Effect ${n + 1}`, 8);
const join = (a) => { const out = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let at = 0; for (const x of a) { out.set(x, at); at += x.length; } return out; };
const copy = (d) => Uint8Array.from(d);

export function simulate() {
  const st = {
    channel: 0, mode: MODE.multi, part: 0, global: I.initGlobal(), multi: I.initMulti(), program: null, combi: null, kit: null,
    programs: list(COUNT.program, (n) => demoProgram(n)), combis: list(COUNT.combi, (n) => demoCombi(n)), kits: [demoKit(37), demoKit(38)], effects: list(COUNT.effect, (n) => demoEffect(n)), multis: list(COUNT.multi, () => I.initMulti()),
  };
  const lists = { program: st.programs, combi: st.combis, kit: st.kits, effect: st.effects, multi: st.multis };
  const kits = list(P.USER_KITS, demoKit);
  const PARAMS = { program: P.PROGRAM_PARAMS, combi: P.COMBI_PARAMS, kit: P.KIT_PARAMS, effect: P.EFFECT_PARAMS };
  const byAddress = new Map(P.MULTI_PARAMS.filter((p) => p.at).map((p) => [p.at.join(), p]));
  const effect = () => st.multi.subarray(MULTI.effect, MULTI.kits);
  const kitAt = (d) => { const k = P.KIT_PLACES.findIndex((x) => x[0] === d[0] && x[2] === d[2]); return k >= P.USER_KITS ? st.kits[k - P.USER_KITS] : kits[Math.max(0, k)]; };
  const partOf = (n) => st.multi.subarray(P.partAt(n), P.partAt(n + 1));
  const started = list(MULTI.kitCount, () => kits[0]); // the kits that the modify kits started from
  const modifyKit = (n) => { const p = partOf(n); if (p[7] > 1) { started[p[7] - 2] = copy(kitAt(p)); st.multi.set(kitAt(p), MULTI.kits + SIZE.kit * (p[7] - 2)); } };
  const restart = () => started.forEach((_k, m) => { const n = list(MULTI.parts, (i) => i).find((i) => partOf(i)[7] === m + 2); started[m] = n === undefined ? kits[0] : copy(kitAt(partOf(n))); });
  const bufferOf = { program: () => st.program, combi: () => st.combi, kit: () => st.kit, effect, multi: () => st.multi };
  const kindOfMode = { [MODE.program]: 'program', [MODE.combi]: 'combi', [MODE.kit]: 'kit', [MODE.effect]: 'effect', [MODE.multi]: 'multi' };
  const guard = { program: 0, combi: 1, kit: 2, effect: 3 };
  const locked = (kind) => kind in guard && !!((st.global[3] >> guard[kind]) & 1);

  /** A mode with the sound that its part plays; false: the part plays none of that kind. */
  function toMode(m) {
    const kind = kindOfMode[m];
    const p = partOf(st.part);
    const bank = P.bankOf(p[0], p[1]);
    if (locked(kind)) return false;
    const names = P.BANKS[bank].names?.[p[2]];
    if (kind === 'program') { if (P.isCombiBank(bank)) return false; st.program = copy(P.BANKS[bank].label === 'PrgU' ? st.programs[p[2]] : demoProgram(p[2], names)); if (p[7]) { st.program[10] = 2; st.program[14] = 0; st.program[15] = Math.max(0, P.KIT_PLACES.findIndex((x) => x[0] === p[0] && x[2] === p[2])); } }
    if (kind === 'combi') { if (!P.isCombiBank(bank)) return false; st.combi = copy(P.BANKS[bank].label === 'CmbU' ? st.combis[p[2]] : demoCombi(p[2], names)); }
    if (kind === 'kit') { if (p[7] !== 1) return false; st.kit = copy(kitAt(p)); }
    st.mode = m;
    return true;
  }
  function address(m) {
    const [a, b, c] = m.at;
    if (st.mode !== MODE.multi) return;
    const v = m.values;
    if (a === 1 && b < 32 && [0, 1, 2, 10].includes(c)) {
      const p = partOf(b);
      if (c !== 10 && P.rxOff(st.multi, b, P.RX_PROGRAM)) return;
      if (c === 10) { const kit = P.playsKit(p[0], p[1], p[2]); if (v[0] && !kit) p.set(P.GM_KIT); if (!v[0] && kit) p.set([0, 0, 0]); p[7] = Math.min(5, v[0]); } else { p[c] = v[0]; if (c === 2) P.putSound(st.multi, P.partAt(b), copy(p.subarray(0, 3))); }
      if (c === 2) modifyKit(b);
      return;
    }
    if (a === 0 && !b && c === 7) {
      if (v.length < 3) return;
      st.multi.set(v.slice(0, 3), MULTI.common + 5);
      const bank = P.fxBankOf(v[0]);
      effect().set(bank === 7 ? st.effects[v[2]] : demoEffect(v[2], P.EFFECT_NAMES[bank][v[2]]));
      return;
    }
    const p = byAddress.get(m.at.join());
    if (!p || P.gateShut(p, st.multi)) return;
    if (p.key === 'tune') writeParam(st.multi, p, v.reduce((s, x) => s * 16 + x, 0) - 1024);
    else if (p.two) { const w = (v[0] << 4) | (v[1] ?? 0); writeParam(st.multi, p, list(101, (i) => i - 50).find((x) => P.fineWire(x) >= w) ?? 50); } else if (p.relative !== undefined) writeParam(st.multi, p, P.s8(started[p.map][P.drumAt(p.note) + p.relative]) + v[0] - 64); else writeParam(st.multi, p, p.unwire ? p.unwire(v[0]) : v[0]);
  }
  function change(m) {
    const kind = kindOfMode[st.mode];
    if (st.mode === MODE.multi) { if (m.no[0]) return; if (!m.no[1]) st.part = m.value & 31; if (m.no[1] === 1) { st.multi = copy(st.multis[m.value & 3]); restart(); } return; }
    const d = bufferOf[kind]?.();
    if (!d) return;
    const p = PARAMS[kind].find((x) => { const no = x.no?.(d); return no && no[0] === m.no[0] && no[1] === m.no[1] && !x.dynamic?.(d, null)?.hidden; });
    if (!p) return;
    const e = m.no[0] - 1;
    const wave = kind === 'effect' && e >= 0 && F.ROWS[d[F.place(P.FX, e).type]]?.some((r) => r.bit && r.at === m.no[1] + 5);
    if (wave) d[F.place(P.FX, e).rows + m.no[1] + 5] = m.value; // a wave comes as its whole byte
    else writeParam(d, p, p.received ? p.received(m.value, d) : m.value);
  }

  function handle(raw) {
    const c = st.channel;
    if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, c, 6, 2, 0x42, X.FAMILY_ID, 0, 4, 0, 0x15, 0, 1, 0, 0xf7]];
    const m = X.parse(raw);
    if (!m || m.ch !== c) return null;
    const say = (code, of = m.fn) => [X.frame(c, FN.reply, code, of)];
    if (m.fn === FN.mode) {
      if (m.mode > 5) return say(3);
      if (m.mode < 2) { st.mode = m.mode; return say(0); }
      return say(toMode(m.mode) ? 0 : 2);
    }
    if (m.fn === FN.modeReq) return [M.setMode(c, st.mode)];
    if (m.fn === FN.address) { address(m); return []; }
    if (m.fn === FN.param) { change(m); return []; }
    if (m.store) {
      const limit = COUNT[m.store];
      if (kindOfMode[st.mode] !== m.store || locked(m.store) || m.n >= limit) return say(2);
      lists[m.store][m.n] = copy(bufferOf[m.store]());
      return say(0);
    }
    const asked = m.fn + 0x10;
    const kind = Object.keys(bufferOf).find((k) => FN[k] === asked || FN[k] === m.fn);
    const many = X.bankKind(asked) ?? X.bankKind(m.fn);
    if (m.fn >= 0x20 && m.fn <= 0x2c) {
      if (asked === FN.global) return [M.dump(c, asked, st.global)];
      if (many) return asked === FN.multis && st.mode !== MODE.multi ? say(2) : [M.dump(c, asked, join(lists[many]))];
      if (asked === FN.common || asked === FN.parts) return st.mode !== MODE.multi ? say(2) : [M.dump(c, asked, asked === FN.common ? st.multi.slice(MULTI.common, MULTI.effect) : st.multi.slice(0, MULTI.common))];
      return kindOfMode[st.mode] === kind ? [M.dump(c, asked, bufferOf[kind]())] : say(2);
    }
    if (!m.data) return null;
    const d = X.dataOf(m, m.fn);
    if (!d) return say(m.sum ? 2 : 1);
    if (m.fn === FN.global) { if (st.mode === MODE.effect) return say(2); st.global = d; return say(0); }
    if (many) { if (locked(many)) return say(2); X.slices(d, SIZE[many]).forEach((x, n) => { lists[many][n] = x; }); return say(0); }
    if (m.fn === FN.common || m.fn === FN.parts) { if (st.mode !== MODE.multi) return say(2, FN.multi); st.multi.set(d, m.fn === FN.common ? MULTI.common : 0); return say(0, FN.multi); }
    if (kindOfMode[st.mode] !== kind) return say(2);
    bufferOf[kind]().set(d);
    if (kind === 'multi') restart();
    return say(0);
  }
  return { state: st, handle };
}
