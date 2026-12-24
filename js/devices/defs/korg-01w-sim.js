// Demo mode: an 01/W family unit in memory, answering as its own program does (tests/korg-01w-emu.test.js).

import { X, FN, MODE, SIZE, COUNT, BANK, complete } from './korg-01w-codec.js';
import * as P from './korg-01w-params.js';
import * as I from './korg-01w-init.js';
import * as Q from './korg-01w-sequence.js';
import { MULTISOUNDS, DRUM_SOUNDS } from './korg-01w-data.js';
import { applyChange } from './korg-01w-objects.js';

const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const putName = (d, s, at = 0) => { for (let i = 0; i < 10; i++) d[at + i] = s.charCodeAt(i) || 32; return d; };
const join = (a) => Uint8Array.from(a.flatMap((x) => [...x]));

// name, multisounds, bytes of each oscillator, effects
const KINDS = [
  ['Piano', ['A.Piano'], { 50: 70, 53: 30, 68: 40, 72: 99, 73: 60, 74: 40, 75: 70, 76: 0, 77: 25 }, [28, 1]],
  ['Strings', ['StringEns.', 'AnaStrings'], { 50: 60, 71: 35, 77: 45 }, [19, 2]],
  ['Bass', ['E.Bass 1'], { 14: 255, 50: 45, 53: 50, 59: 40, 60: 20, 62: 10, 72: 99, 73: 60, 74: 60, 76: 30, 77: 15 }, [31, 4]],
  ['Shaped', ['Saw', 'Syn Sine 3'], { 50: 65, 45: 12, 77: 20, 82: 12, 83: 90, 84: 60, 85: 30 }, [34, 13]],
  ['Kit', null, {}, [28, 5]],
];
function demoProgram(n) {
  const [kind, waves, bytes, fx] = KINDS[n % KINDS.length];
  const d = putName(I.initProgram(), `${kind} ${Math.floor(n / KINDS.length) + 1}`);
  d[10] = !waves ? 2 : waves.length - 1;
  if (!waves) d[12] = n % 2;
  (waves || []).forEach((w, o) => {
    d[12 + 3 * o] = Math.max(0, MULTISOUNDS.indexOf(w));
    for (const [k, x] of Object.entries(bytes)) d[Number(k) === 14 ? 14 + 3 * o : Number(k) + P.OSC2 * o] = x;
  });
  if (waves?.length > 1) d[19] = 6;
  fx.forEach((t, e) => P.setType(d, P.PROGRAM_FX, e, t));
  return d;
}
function demoCombi(n) {
  const d = putName(I.initCombi(), `Combi ${n + 1}`);
  for (let t = 0; t < 3; t++) { const a = P.partAt(P.LAYOUT.combi, t); P.writeMode(d, a, 1); d[a] = (3 * n + 4 * t) % COUNT; d[a + 1] = 100; d[a + 4] = P.DEMO_PAN[t]; }
  P.setType(d, P.COMBI_FX, 0, 19); P.setType(d, P.COMBI_FX, 1, 1);
  return d;
}
function demoKits() {
  return join(list(4, (k) => { const d = I.initKit(); for (let i = 0; i < P.KIT_COUNT; i++) d[P.kitAt(i)] = 1 + ((3 * i + 40 * k) % DRUM_SOUNDS.length); return d; }));
}
/** Song 0: a bass, chords and a pattern of drums. */
function demoSongs() {
  const m = Q.emptyMemory(I.initSong);
  const s = m.songs[0].settings, beat = 0x13, bars = 8, note = (tick, key, length, velocity = 100) => ({ tick, kind: 'note', note: key, velocity, length });
  putName(s, 'Demo Song', 37);
  [2, 1, 4].forEach((v, t) => { s[P.partAt(P.LAYOUT.song, t)] = v; });
  P.setType(s, P.SONG_FX, 0, 19); P.setType(s, P.SONG_FX, 1, 1); s[P.SONG_FX + 8] = 15;
  const roots = [36, 33, 41, 43];
  m.songs[0].tracks[0] = Q.encodeList(list(bars * 8, (i) => note(48 * i, roots[(i >> 3) % 4] + (i % 4 === 3 ? 12 : 0), 40)), beat, bars, 96);
  m.songs[0].tracks[1] = Q.encodeList(list(bars, (b) => [24, 28, 31].map((k) => note(384 * b, roots[b % 4] + k, 380, 80))).flat(), beat, bars, 96);
  m.songs[0].tracks[2] = Q.encodeList(list(bars * 4, (i) => note(96 * i, i % 2 ? 38 : 36, 24)), beat, bars, 96);
  m.patterns[0] = { beat, bars: 1, events: Q.encodeList(list(8, (i) => note(48 * i, 42, 12, 70 + (i % 2) * 30)), beat, 1, 96) };
  return m;
}

export function simulate({ member, os, pages }) {
  const { M } = X;
  const st = {
    channel: 0, mode: MODE.program, protect: { program: false, combi: false, song: false }, high: 0, bank: 0, steps: member === 1 || member === 2 ? 7320 : 48000, bug: true,
    programs: list(COUNT, demoProgram), combis: list(COUNT, demoCombi), kits: demoKits(), global: I.initGlobal(), sequence: Q.joinMemory(demoSongs()),
  };
  st.program = Uint8Array.from(st.programs[0]); st.combi = Uint8Array.from(st.combis[0]);
  const KIND = { [MODE.programEdit]: 'program', [MODE.combiEdit]: 'combi' };
  const PARAMS = { program: pages.PROGRAM_PARAMS, combi: pages.COMBI_PARAMS };

  function handle(raw) {
    const ch = st.channel;
    if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, ch, 6, 2, 0x42, X.FAMILY_ID, 0, member, 0, os, 0, os > 58 ? 3 : os > 39 ? 2 : 1, 0, 0xf7]];
    if (raw[0] === (0xb0 | ch)) { if (raw[1] === 32) st.bank = raw[2] & 1; return null; }
    if (raw[0] === (0xc0 | ch)) {
      const n = (BANK * st.bank + raw[1]) % COUNT;
      if (st.mode === MODE.program) st.program = Uint8Array.from(st.programs[n]);
      if (st.mode === MODE.combi) st.combi = Uint8Array.from(st.combis[n]);
      return null;
    }
    const m = X.parse(raw);
    if (!m || m.ch !== ch) return null;
    const say = (fn) => [X.frame(ch, fn)];
    const need = (...modes) => modes.includes(st.mode);
    /** The program's or combination's first value is lost when it comes in the edit mode. */
    const edit = (kind, at) => {
      if (!complete(m)) return say(FN.format);
      st[kind] = Uint8Array.from(m.data.slice(0, SIZE[kind]));
      if (st.bug && KIND[st.mode] === kind) { if (kind === 'program') { st.program[at] = 0; if (m.data[at] === 2) st.program[12] = 0; } else P.writeMode(st.combi, P.partAt(P.LAYOUT.combi, 0), 0); }
      return say(FN.ok);
    };
    const bank = (kind, size, put) => (st.protect[kind] ? say(FN.error) : !complete(m) ? say(FN.format) : (put(X.slices(m.data, size).slice(0, COUNT).map((d) => Uint8Array.from(d))), say(FN.ok)));
    const songs = (d) => { if (st.protect.song || (d.length - Q.CONTROL) / 4 > st.steps) return false; st.sequence = Uint8Array.from(d); return true; };
    switch (m.fn) {
      case FN.modeReq: return [X.frame(ch, FN.mode, st.mode, 0, 0, 4)];
      case FN.setMode:
        if (!Object.values(MODE).includes(m.mode)) return say(FN.format);
        if (m.mode === st.mode) return null;
        st.mode = m.mode;
        return say(FN.ok);
      case FN.programReq: return need(2, 3) ? [M.program(ch, st.program)] : say(FN.error);
      case FN.combiReq: return need(0, 1) ? [M.combi(ch, st.combi)] : say(FN.error);
      case FN.globalReq: return [M.global(ch, st.global)];
      case FN.kitsReq: return [M.kits(ch, st.kits)];
      case FN.programsReq: return [M.programs(ch, join(st.programs))];
      case FN.combisReq: return [M.combis(ch, join(st.combis))];
      case FN.sequenceReq: return [M.sequence(ch, st.sequence)];
      case FN.allReq: return [M.all(ch, st)];
      case FN.program: return need(2, 3) ? edit('program', 10) : say(FN.error);
      case FN.combi: return need(0, 1) ? edit('combi') : say(FN.error);
      case FN.global: case FN.kits: { const k = m.fn === FN.kits ? 'kits' : 'global'; if (!complete(m)) return say(FN.format); st[k] = Uint8Array.from(m.data.slice(0, SIZE[k])); return say(FN.ok); }
      case FN.programs: return bank('program', SIZE.program, (l) => { st.programs = l; });
      case FN.combis: return bank('combi', SIZE.combi, (l) => { st.combis = l; });
      case FN.sequence: return !complete(m) ? say(FN.format) : say(songs(m.data) ? FN.ok : FN.error);
      case FN.all: {
        if (!complete(m)) return say(FN.format);
        const a = X.splitAll(m.data);
        if (Object.values(st.protect).some(Boolean) || !songs(a.sequence)) return say(FN.error);
        Object.assign(st, { global: a.global, kits: Uint8Array.from(a.kits), combis: a.combis, programs: a.programs });
        return say(FN.ok);
      }
      case FN.programWrite: if (!need(2, 3) || st.protect.program || m.bank > 1 || m.n >= BANK) return say(FN.writeError); st.programs[BANK * m.bank + m.n] = Uint8Array.from(st.program); return say(FN.written);
      case FN.combiWrite: if (!need(0, 1) || st.protect.combi || m.bank > 1 || m.n >= BANK) return say(FN.writeError); st.combis[BANK * m.bank + m.n] = Uint8Array.from(st.combi); return say(FN.written);
      case FN.param: { const kind = KIND[st.mode]; return say(kind && applyChange(PARAMS[kind], st[kind], m) ? FN.ok : FN.error); }
      default: return null;
    }
  }
  return { state: st, handle };
}
