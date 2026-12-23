// Waldorf RackAttack in memory, for demo mode and the tests: it answers the messages of waldorf-rackattack-codec.js as the
// unit does. Its programs are made here; the unit's own are not part of the editor.

import { M, parse, applyTo, placeOf, initProgram, initSettings, cleanProgram, soundAt, EDIT, BUFFER, PROGRAMS, STORE, OPEN, DUMP, INIT, PADS, FX_AT } from './waldorf-rackattack-codec.js';
import { LABELS } from './waldorf-rackattack-data.js';
import { fxStart } from './waldorf-rackattack-params.js';

// [label, {byte: value}, the pattern's steps]
const KIT = [
  ['BassDrum 1', { 1: 1, 2: 70, 5: 100, 53: 120, 70: 50, 64: 20 }, '3...3...3...3...'], ['Snare 1', { 1: 0, 2: 88, 16: 5, 27: 100, 26: 60, 70: 38 }, '....3.......3..1'], ['Rim shot', { 1: 2, 2: 104, 70: 12 }, '..........2.....'],
  ['Hand Clap', { 1: 5, 29: 100, 26: 0, 36: 60, 37: 3, 38: 2, 39: 90, 70: 40 }, '............2...'], ['Tom Low', { 1: 1, 2: 76, 5: 80, 70: 60 }], ['Tom Mid', { 1: 1, 2: 79, 5: 80, 70: 55 }], ['Hihat Cls', { 1: 6, 70: 24, 94: 1, 53: 80 }, '2.1.2.1.2.1.2.1.'],
  ['Tom High', { 1: 1, 2: 82, 5: 80, 70: 50 }], ['Hihat Open', { 1: 7, 70: 60, 94: 1, 53: 80 }, '......2.......2.'], ['Crash 1', { 1: 8, 70: 90 }], ['Cowbell', { 1: 2, 2: 96, 16: 2, 17: 98, 18: 50, 27: 90, 70: 36 }], ['Shaker', { 1: 5, 38: 3, 39: 100, 70: 18 }],
  ['Bass', { 1: 3, 2: 72, 39: 50, 40: 60, 43: 90, 72: 10, 71: 90 }], ['Lead Saw', { 1: 3, 16: 3, 18: 12, 27: 90, 39: 90, 71: 100, 72: 20 }],
];
const NAMES = ['Demo Kit', 'Tight Kit', 'Low Kit', 'Bright Kit', 'Dry Kit', 'Room Kit', 'Techno Kit', 'House Kit'];
function make(n) {
  const d = initProgram();
  d.set(Array.from((NAMES[n] ?? `Kit ${n + 1}`).padEnd(16), (c) => c.charCodeAt(0)), 1);
  KIT.forEach(([label, set, steps], i) => {
    const at = soundAt(i);
    d[at] = LABELS.indexOf(label);
    for (const [b, v] of Object.entries(set)) d[at + Number(b)] = v;
    d[at + 70] = Math.min(127, d[at + 70] + (n % 8) * 3);
    if (steps) { d[at + 108] = 3; Array.from(steps, (x, k) => { d[at + 123 + k] = Number(x) || 0; return 0; }); }
  });
  for (let i = KIT.length; i < PADS; i++) d[soundAt(i)] = LABELS.indexOf('ini sound');
  [[0, 5], [1, 7], [2, 1]].forEach(([f, t]) => { d[FX_AT + 18 * f] = t; d[FX_AT + 18 * f + 1] = 1; fxStart(d, f); });
  return cleanProgram(d);
}

export function simulate() {
  const st = { mem: Array.from({ length: PROGRAMS }, (_, i) => make(i)), edit: make(0), buffer: make(0), place: 0, settings: initSettings() };
  const of = (loc) => (loc === EDIT ? st.edit : st.buffer);
  function command({ what, loc, n: asked }) {
    const n = Math.min(asked, PROGRAMS - 1);
    if (what === STORE) st.mem[n] = Uint8Array.from(of(loc));
    if (what === OPEN) { if (loc === EDIT) { st.edit = Uint8Array.from(st.mem[n]); st.place = n; } else { st.buffer = Uint8Array.from(st.mem[n]); } }
    if (what === DUMP && loc === BUFFER) st.buffer = Uint8Array.from(st.mem[n]);
    if (what === INIT) { if (loc === EDIT) st.edit = initProgram(); else st.buffer = initProgram(); }
    return what === DUMP ? M.program({ deviceId: st.settings[8] }, loc, loc === EDIT ? 0 : n, of(loc)).slice(0, 53) : [];
  }
  return {
    state: st,
    handle(m) {
      const ctx = { deviceId: st.settings[8] };
      if (m[0] < 0xf0) {
        const ch = st.settings[7];
        if ((m[0] & 0xf0) === 0xc0 && st.settings[20] && (!ch || ch - 1 === (m[0] & 15)) && m[1] < PROGRAMS) command({ what: OPEN, loc: EDIT, n: m[1] });
        return [];
      }
      if (m[1] === 0x7e && m[3] === 6 && m[4] === 1) return [[0xf0, 0x7e, ctx.deviceId, 6, 2, 0x3e, 0x11, 0, 0, 0, 0x31, 0x2e, 0x30, 0x33, 0xf7]];
      if (m[1] === 0x3e && m[2] === 0x11 && m[3] !== 0x7f && m[3] !== ctx.deviceId) return [];
      const p = parse(m);
      if (!p) return m[1] === 0x3e && m[2] === 0x11 ? [] : null;
      const n = Math.min(p.n ?? 0, p.type % 16 === 5 ? 3 : PADS - 1);
      switch (p.type) {
        case 0x00: return [M.sound(ctx, p.loc, n, of(p.loc).slice(soundAt(n)))];
        case 0x01: return [M.header(ctx, p.loc, p.n, of(p.loc))];
        case 0x03: return [M.pattern(ctx, p.loc, n, of(p.loc).slice(soundAt(n)))];
        case 0x05: return [M.fx(ctx, p.loc, n, of(p.loc).slice(FX_AT + 18 * n))];
        case 0x04: return [M.settings(ctx, st.settings)];
        case 0x07: return command(p);
        case 0x14: st.settings = Uint8Array.from(p.data); return [];
        case 0x24: { const at = p.data[0] << 7 | p.data[1]; if (at < 25) st.settings[at] = p.data[2]; return []; }
        default:
          if (p.type < 0x20) of(p.loc).set(p.type === 0x13 ? p.data.slice(0, -1) : p.data, placeOf({ type: p.type, n })); // step 128 is left out, as the unit does
          else applyTo(st.edit, { ...p, n });
          return [];
      }
    },
  };
}
