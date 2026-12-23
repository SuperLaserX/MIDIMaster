// Demo mode: an X5 family unit in memory, answering as its own program does (tests/korg-x5dr-emu.test.js).

import { FN, MODE } from './korg-ai2-codec.js';
import * as F from './korg-ai2-fx.js';
import { applyChange } from './korg-ai2-edit.js';

const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const putName = (d, s) => { for (let i = 0; i < 10; i++) d[i] = s.charCodeAt(i) || 32; return d; };

// name, multisounds, bytes of each oscillator, effects
const KINDS = [
  ['Piano', ['A.Piano 1'], { 50: 70, 53: 30, 68: 40, 72: 99, 73: 60, 74: 40, 75: 70, 76: 0, 77: 25 }, [28, 1]],
  ['Strings', ['StringEns.', 'AnaStrings'], { 50: 60, 71: 35, 77: 45 }, [19, 2]],
  ['Bass', ['E.Bass 1'], { 14: 255, 50: 45, 53: 50, 59: 40, 60: 20, 62: 10, 72: 99, 73: 60, 74: 60, 76: 30, 77: 15 }, [31, 4]],
  ['Saw Lead', ['Saw', 'Saw'], { 50: 65, 45: 12, 77: 20 }, [34, 13]],
  ['Kit', null, {}, [28, 5]],
];

/** parts: the unit's messages, parameters, starting data and names. */
function demoData({ P, I, X, names: { MULTISOUNDS, DRUM_SOUNDS } }) {
  function demoProgram(n, name) {
    const [kind, waves, bytes, fx] = KINDS[n % KINDS.length];
    const d = putName(I.initProgram(), name ?? `${kind} ${Math.floor(n / KINDS.length) + 1}`);
    d[10] = !waves ? 2 : waves.length - 1;
    if (!waves) d[12] = n % 2;
    (waves || []).forEach((w, o) => {
      const v = Math.max(0, MULTISOUNDS.indexOf(w));
      d[12 + 3 * o] = v & 255; d[13 + 3 * o] = v >> 8;
      for (const [at, x] of Object.entries(bytes)) d[Number(at) === 14 ? 14 + 3 * o : Number(at) + P.OSC2 * o] = x;
    });
    if (waves?.length > 1) d[19] = 6;
    fx.forEach((t, e) => F.setType(d, P.PROGRAM_FX, e, t));
    return d;
  }
  function demoCombi(n) {
    const d = putName(I.initCombi(), `Combi ${n + 1}`);
    for (let t = 0; t < 3; t++) { const a = P.partAt(P.LAYOUT.combi, t); P.writeProgram(d, a, 1 + ((3 * n + 4 * t) % P.PROGRAMS)); d[a + 1] = 100; d[a + 4] = P.DEMO_PAN[t]; }
    F.setType(d, P.COMBI_FX, 0, 19); F.setType(d, P.COMBI_FX, 1, 1);
    return d;
  }
  function demoMulti() {
    const d = I.initMulti();
    [1, 3, 2, 101].forEach((v, t) => { const a = P.partAt(P.LAYOUT.multi, t); P.writeProgram(d, a, v); d[a + 1] = 110; d[a + 4] = 15; });
    P.writeProgram(d, P.partAt(P.LAYOUT.multi, 9), 229); d[P.partAt(P.LAYOUT.multi, 9) + 1] = 110;
    F.setType(d, 0, 0, 19); F.setType(d, 0, 1, 1);
    return d;
  }
  function demoKits(drums) {
    const d = new Uint8Array(X.SIZE.kits);
    for (const k of [0, 1]) { const one = I.initKit(); for (let i = 0; i < P.KIT_COUNT; i++) one[P.kitAt(i)] = 1 + ((3 * i + 40 * k) % Math.min(drums, DRUM_SOUNDS.length)); d.set(one, 420 * k); }
    return d;
  }
  return { demoProgram, demoCombi, demoMulti, demoKits };
}

/** member, version, os: the unit's numbers in its identity; pages: its parameters (P.series). */
export function simulate({ member, version, os, pages, parts }) {
  const { X, P, I, G_PROGRAMS } = parts;
  const { M } = X;
  const { demoProgram, demoCombi, demoMulti, demoKits } = demoData(parts);
  const st = { channel: 0, mode: MODE.program, protect: false, bankSelect: true, bank: 0, selected: [0, 0], programs: list(X.COUNT, (n) => demoProgram(n)), fixed: G_PROGRAMS.map((name, n) => demoProgram(n >= 128 ? 4 : n % 4, name)), combis: list(X.COUNT, demoCombi), multi: demoMulti(), kits: demoKits(pages.V.drums), global: I.initGlobal() };
  if (!pages.tracks) st.multi.set(I.powerOnMulti().slice(X.SIZE.multiFx), X.SIZE.multiFx);
  st.program = Uint8Array.from(st.programs[0]); st.combi = Uint8Array.from(st.combis[0]);
  const join = (a) => { const out = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let at = 0; for (const x of a) { out.set(x, at); at += x.length; } return out; };
  /** The records of a bank: A, or a half of the program card. */
  const records = (what, bank) => (bank > 1 ? st.card[bank - 2][what] : st[what]);
  /** Stored; a bank D that the card does not have takes nothing, though the unit says "stored". */
  const put1 = (what, m, d) => { if (m.bank < 2 || st.card[m.bank - 2]) records(what, m.bank)[m.n] = Uint8Array.from(d); };
  let waiting = false; // a program selected in program mode is loaded when its edit page opens

  function handle(raw) {
    const ch = st.channel;
    if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, ch, 6, 2, 0x42, X.FAMILY_ID, 0, member, 0, os, 0, version, 0, 0xf7]];
    if (raw[0] === (0xb0 | ch)) { if (st.bankSelect) { if (raw[1] === 0) st.high = raw[2]; if (raw[1] === 32) { st.bank = st.high ?? 0; st.low = raw[2]; } } return null; }
    if (raw[0] === (0xc0 | ch)) {
      if (st.mode === MODE.program) { st.selected = X.picked ? X.picked(st.bank, st.low ?? 0, raw[1], !!st.card?.[(st.low ?? 0) - 2]) : st.bank ? [1, X.selected(st.bank, raw[1])] : [0, raw[1] % X.COUNT]; waiting = true; }
      if (st.mode === MODE.combi) st.combi = Uint8Array.from(records('combis', X.picked?.(st.bank, st.low ?? 0, raw[1], !!st.card?.[(st.low ?? 0) - 2])[0] ?? 0)[raw[1] % X.COUNT]);
      return [X.frame(ch, FN.ok)];
    }
    const m = X.parse(raw);
    if (!m || m.ch !== ch) return null;
    const say = (fn) => [X.frame(ch, fn)];
    const need = (...modes) => modes.includes(st.mode);
    const put = (at, data, size) => { if (m.data.length < size) return say(FN.format); at.set(m.data.slice(0, size)); return say(FN.ok); };
    switch (m.fn) {
      case FN.modeReq: return [X.frame(ch, FN.mode, st.mode, 0, !st.card ? 0 : st.card[1] ? 0x23 : 0x21, 4)];
      case FN.setMode:
        if (m.mode > 5 || (X.modeTwice && m.mode === st.mode)) return say(FN.format);
        if (m.mode === MODE.programEdit && waiting) { const [b, n] = st.selected; st.program = Uint8Array.from((b === 1 ? st.fixed : records('programs', b))[n]); waiting = false; }
        st.mode = m.mode;
        return say(FN.ok);
      case FN.programReq: return need(2, 3) ? [M.program(ch, st.program)] : say(FN.error);
      case FN.combiReq: return need(0, 1) ? [M.combi(ch, st.combi)] : say(FN.error);
      case FN.multiFxReq: return [M.multiFx(ch, st.multi)];
      case FN.multiPartsReq: return pages.tracks ? [M.multiParts(ch, st.multi)] : null;
      case FN.globalReq: return [M.global(ch, st.global)];
      case FN.kitsReq: return [M.kits(ch, st.kits)];
      case FN.programsReq: return [M.programs(ch, join(st.programs))];
      case FN.combisReq: return [M.combis(ch, join(st.combis))];
      case FN.allReq: return [X.frame(ch, FN.all, 0, X.pack(join([st.global, st.kits, ...st.combis, ...st.programs, st.multi.slice(0, X.SIZE.multiFx)])))];
      case FN.program: if (X.modal && !need(2, 3)) return say(FN.error); return put(st.program, m.data, X.SIZE.program);
      case FN.combi: if (X.modal && !need(0, 1)) return say(FN.error); return put(st.combi, m.data, X.SIZE.combi);
      case FN.multiFx: return put(st.multi.subarray(0, X.SIZE.multiFx), m.data, X.SIZE.multiFx);
      case FN.multiParts: return !pages.tracks ? null : put(st.multi.subarray(X.SIZE.multiFx), m.data, X.SIZE.multiParts);
      case FN.global: return put(st.global, m.data, X.SIZE.global);
      case FN.kits: { const r = put(st.kits, m.data, X.SIZE.kits); for (let i = 0; i < X.SIZE.kits; i += 7) while (!X.drumFirst && st.kits[i] > pages.V.drums) st.kits[i] -= pages.V.drums; return r; }
      case FN.programs: case FN.combis: {
        const [to, size] = m.fn === FN.programs ? ['programs', X.SIZE.program] : ['combis', X.SIZE.combi];
        if (st.protect) return say(FN.error);
        if (m.data.length < X.COUNT * size) return say(FN.format);
        st[to] = X.slices(m.data, size).slice(0, X.COUNT).map((x) => Uint8Array.from(x));
        return say(FN.ok);
      }
      case FN.all: {
        if (st.protect) return say(FN.error);
        if (m.data.length < X.ALL_SIZE) return say(FN.format);
        const a = X.splitAll(m.data);
        Object.assign(st, { global: a.global, kits: a.kits, combis: a.combis, programs: a.programs }); st.multi.set(a.multiFx);
        return say(FN.ok);
      }
      case FN.programWrite: if (!need(2, 3) || st.protect || m.n >= X.COUNT || (m.bank && !(m.bank > 1 && st.card))) return say(FN.writeError); put1('programs', m, st.program); return say(FN.written);
      case FN.combiWrite: if (!need(0, 1) || st.protect || m.n >= X.COUNT || (m.bank && !(m.bank > 1 && st.card))) return say(FN.writeError); put1('combis', m, st.combi); return say(FN.written);
      case FN.param: {
        const kind = { [MODE.programEdit]: 'program', [MODE.combiEdit]: 'combi', [MODE.multi]: 'multi' }[st.mode];
        if (!kind) return say(FN.error);
        return say(applyChange(kind, pages[`${kind.toUpperCase()}_PARAMS`], st[kind], m) ? FN.ok : FN.error);
      }
      case FN.kitParam: {
        if (st.mode !== MODE.global) return say(FN.error);
        const k = Math.floor(m.index / P.KIT_COUNT);
        if (X.drumFirst) { if (m.item === X.drumFirst) { st.drum = m.value; return say(FN.ok); } m.index = P.KIT_COUNT * k + (st.drum ?? 0); }
        return say(k < 2 && applyChange('kit', pages.KIT_PARAMS, st.kits.subarray(420 * k, 420 * (k + 1)), m, k) ? FN.ok : FN.error);
      }
      default: return null;
    }
  }
  return { state: st, handle };
}
