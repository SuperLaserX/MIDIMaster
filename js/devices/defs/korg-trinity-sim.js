// Demo mode: a TR-Rack or a Trinity (OS 3.11, flash and MOSS options) in memory, answering as their own programs do
// (tests/korg-trrack-emu.test.js, tests/korg-trinity-emu.test.js).

import * as X from './korg-trinity-codec.js';
import * as F from './korg-trinity-fx.js';
import * as P from './korg-trinity-params.js';
import * as I from './korg-trinity-init.js';
import * as S from './korg-trinity-song.js';
import { VOICES } from './korg-trinity-voice.js';
import { applyChange, kitParam, listsOf, EDIT_MODE } from './korg-trinity-edit.js';
import { writeParam } from '../../core/model/memmap.js';
import { MULTISAMPLES, DRUM_SAMPLES } from './korg-trinity-data.js';

const { M, FN, MODE } = X;
// name, category, multisamples, bytes of oscillator 1 (and 2)
const KINDS = [
  ['Grand', 0, ['A.Piano'], { 149: 25, 145: 60, 146: 60, 147: 90, 148: 0, 138: 40 }],
  ['Air Pad', 1, ['Syn-Air Pad', 'Analog Strings 1'], { 143: 60, 149: 70, 103: 70, 107: 20 }],
  ['Finger Bass', 2, ['Finger Bass 1'], { 38: 0xc0, 103: 55, 107: 40, 72: 40, 149: 10 }],
  ['Saw Stack', 3, ['Saw', 'Detuned-Saw'], { 103: 60, 105: 14, 107: 45, 70: 40, 71: 30, 149: 30 }],
  ['Kit', 4, null, {}],
];
function demoProgram(n) {
  const [name, category, waves, bytes] = KINDS[n % KINDS.length];
  const d = I.initProgram();
  X.putText(d, 0, 16, `${name} ${Math.floor(n / KINDS.length) + 1}`);
  d[16] = category | (category << 4);
  d[17] = (d[17] & ~3) | (waves ? waves.length - 1 : 2);
  (waves || []).forEach((w, o) => {
    const at = 31 + P.OSC2 * o;
    const i = Math.max(0, MULTISAMPLES.indexOf(w));
    d[at + 1] = d[at + 3] = i & 255; d[at] = d[at + 2] = i >> 8;
    for (const [b, v] of Object.entries(bytes)) d[Number(b) + P.OSC2 * o] = v;
  });
  if (!waves) d[34] = Math.floor(n / KINDS.length) % X.KITS;
  F.setSize(d, P.PROGRAM_FX, 1 + (n % 2)); F.setType(d, P.PROGRAM_FX, 12 + (n % 5));
  return d;
}
function demoCombi(n) {
  const d = I.initCombi();
  X.putText(d, 0, 16, `Demo Combi ${n + 1}`);
  for (let t = 0; t < 3; t++) { const a = P.partAt(P.LAYOUT.combi, t); d[a] = (n * 3 + 4 * t) & 127; d[a + 1] = t % 4; d[a + 2] = 16; }
  return d;
}
function demoKit(n) {
  const d = I.initKit();
  X.putText(d, 0, 16, `Demo Kit ${n + 1}`);
  for (let k = 0; k < P.KIT_KEYS; k++) { const v = P.drumWord(1 + ((k * 5 + n * 11) % DRUM_SAMPLES.length)); const a = 18 + 16 * k; d[a] = v >> 8; d[a + 1] = v & 255; }
  return d;
}

const VOICE_NAMES = { solo: 'Lead', moss: 'Bass' };
function demoVoice(kind, n) {
  const d = VOICES[kind].init();
  X.putText(d, 0, 16, `${VOICE_NAMES[kind]} ${n + 1}`);
  VOICES[kind].put(d, kind === 'solo' ? 0x23 : 0x41, kind === 'solo' ? 3 : 4, 20 + ((n * 7) % 75));
  return d;
}
function demoSongs() {
  return ['Demo Song', 'Ballad', 'Night Drive'].map((name, n) => {
    const data = S.newSong();
    X.putText(data, 0, 16, name); data[541] = 96 + 12 * n;
    for (let t = 0; t < 4; t++) { const a = P.partAt(P.LAYOUT.song, t); d8(data, a, 4 * t + n, t % 4); }
    return { n, data };
  });
}
const d8 = (d, a, program, bank) => { d[a] = program; d[a + 1] = bank; };

/** pages: the unit's (P.series); trinity: with songs and `option`, the kind of its fifth program bank. */
export function simulate({ pages = P.TR, trinity = false, option = 'moss' } = {}) {
  const list = (n, make) => Array.from({ length: n }, (_, i) => make(i));
  const st = { channel: 0, mode: MODE.program, protect: 0, programs: list(512, demoProgram), combis: list(512, demoCombi), kits: list(X.KITS, demoKit), multi: I.initMulti(), global: I.initGlobal() };
  const lists = listsOf(pages);
  Object.assign(st, { kind: 'program', option, bankChange: true, select: 0, voice: VOICES[option].init(), voices: trinity ? list(X.COUNT, (i) => demoVoice(option, i)) : [], songs: trinity ? S.writeMemory(demoSongs()) : null });
  const banks = () => (!trinity ? 1 : st.option === 'solo' ? 3 : 5);
  st.program = Uint8Array.from(st.programs[0]); st.combi = Uint8Array.from(st.combis[0]);
  for (let t = 0; t < 4; t++) st.multi[P.partAt(P.LAYOUT.multi, t)] = t;
  const cut = (a, [from, n]) => { const parts = a.slice(from, from + n); const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0)); let at = 0; for (const x of parts) { out.set(x, at); at += x.length; } return out; };
  const span = (m) => (m.kind === 0 ? [0, 512] : m.kind === 1 ? [128 * m.bank, 128] : [128 * m.bank + m.n, 1]);

  const buffer = () => (st.kind === 'program' ? 'program' : 'voice');

  function handle(raw) {
    const ch = st.channel;
    if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, ch, 6, 2, 0x42, X.FAMILY_ID, 0, ...(trinity ? [0, 0, st.option === 'solo' ? 0x5e : 5, 0, st.option === 'solo' ? 0x18 : 0x1f] : [0x20, 0, 4, 0, 1]), 0, 0xf7]];
    if ((raw[0] & 0xf0) === 0xb0) { if (raw[1] === 32 && st.bankChange) st.select = raw[2]; return null; }
    if ((raw[0] & 0xf0) === 0xc0 && st.mode === MODE.program) {
      if (trinity && st.select === X.OPTION_BANK) { st.voice = Uint8Array.from(st.voices[raw[1]]); st.kind = st.option; } else { st.program = Uint8Array.from(st.programs[128 * (st.select & 3) + raw[1]]); st.kind = 'program'; }
      return trinity ? [X.frame(st.channel, FN.ok)] : null;
    }
    const m = X.parse(raw);
    if (!m || m.ch !== ch) return null;
    const ok = [X.frame(ch, FN.ok)];
    const no = (code) => [X.frame(ch, FN.error, code)];
    const store = (which, size, bit) => {
      if (st.protect & bit) return no(0);
      if (m.bank > 3) {
        if (!trinity || which !== 'programs' || m.bank !== X.OPTION_BANK) return no(1);
        for (const r of X.records(m, X.SIZE.solo)) st.voices[r.n] = Uint8Array.from(r.data);
        return ok;
      }
      const recs = X.records(m, size);
      if (!recs.length) return no(1);
      for (const r of recs) st[which][128 * r.bank + r.n] = Uint8Array.from(r.data);
      return ok;
    };
    switch (m.fn) {
      case FN.modeReq: return [X.frame(ch, FN.mode, st.mode, 0, 2, st.protect)];
      case FN.setMode: if (m.mode > 5) return no(1); st.mode = m.mode; return ok;
      case FN.programReq: return [M[st.kind](ch, st[buffer()])];
      case FN.combiReq: return [M.combi(ch, st.combi)];
      case FN.multiReq: return [M.multi(ch, trinity ? st.songs : st.multi)];
      case FN.globalReq: return [M.global(ch, st.global)];
      case FN.programsReq:
        if (m.kind && m.bank > 3) return trinity && m.bank === X.OPTION_BANK ? [X.frame(ch, FN.programs, banks(), m.body[0], m.n, 0, X.pack(cut(st.voices, m.kind === 1 ? [0, X.COUNT] : [m.n, 1])))] : no(1);
        return [X.frame(ch, FN.programs, 1, m.body[0], m.n, 0, X.pack(cut(st.programs, span(m))))];
      case FN.combisReq: return [X.frame(ch, FN.combis, 1, m.body[0], m.n, 0, X.pack(cut(st.combis, span(m))))];
      case FN.kitReq: return [X.frame(ch, FN.kit, 1, m.body[0], 0, X.pack(cut(st.kits, m.kind ? [m.n, 1] : [0, X.KITS])))];
      case FN.allReq:
        if (trinity) return [M.allTrinity(ch, banks(), st.songs.length, cut([st.global, ...st.kits, ...st.combis, ...st.programs, ...st.voices, st.songs], [0, 1200]))];
        return [X.frame(ch, FN.all, 1, 0, X.pack(cut([st.global, ...st.kits, ...st.combis, ...st.programs, st.multi], [0, 1050])))];
      case FN.program:
        if (m.type && !(trinity && st.option === 'solo')) return no(1);
        st[m.type ? 'voice' : 'program'] = m.data; return ok; // which kind plays is chosen by selecting a program only
      case FN.moss: if (!trinity || st.option !== 'moss') return [X.frame(ch, FN.format, 1)]; st.voice = m.data; return ok;
      case FN.combi: st.combi = m.data; return ok;
      case FN.multi: if (trinity) { if (st.protect & 4) return no(0); st.songs = m.data; } else st.multi = m.data; return ok;
      case FN.global: st.global = m.data; return ok;
      case FN.programs: return store('programs', X.SIZE.program, 1);
      case FN.combis: return store('combis', X.SIZE.combi, 2);
      case FN.kit: return store('kits', X.SIZE.kit, 0);
      case FN.programWrite: if ((st.mode | 1) !== 3) return [X.frame(ch, FN.writeError, 2)]; st.programs[128 * m.bank + m.n] = Uint8Array.from(st.program); return [X.frame(ch, FN.written)];
      case FN.combiWrite: if (st.mode > 1) return [X.frame(ch, FN.writeError, 2)]; st.combis[128 * m.bank + m.n] = Uint8Array.from(st.combi); return [X.frame(ch, FN.written)];
      case FN.param: {
        const kind = st.mode === EDIT_MODE.program ? st.kind : st.mode === EDIT_MODE.combi ? 'combi' : null;
        if (!kind || m.mode !== st.mode) return no(2);
        return applyChange(kind, st[kind === 'combi' ? 'combi' : buffer()], m, lists) ? ok : no(1);
      }
      case FN.kitParam: {
        if (st.mode !== MODE.global) return no(2);
        const p = kitParam(m.key, m.item);
        if (!p || m.kit >= X.KITS) return no(1);
        writeParam(st.kits[m.kit], p, m.value);
        return ok;
      }
      default: return null;
    }
  }
  return { state: st, handle };
}
