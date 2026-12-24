// Monomachine demo unit, an SFX-60 MKII: answers as its OS 1.32B does (tools/elektron/check_mnm.mjs runs the same
// messages through that OS). Its kit, pattern and song were made for the demo; nothing is from the unit's memory.
// state.receiving: the unit's SYSEX RECV page is open and waits (dumps are taken only then).
import { COUNT, ID, KIT, GLOBAL, PATTERN, REQUEST, STATUS, dump, isUnit, msg, parse } from './elektron-mnm-format.js';
import { at, ccParam, followChannels, isEmpty, isFx, machineOf, newGlobal, newKit, putName, setInput, setMachine } from './elektron-mnm-params.js';
import { STEP, VEL, CMD, emptyPattern, emptySong, songBytes, toImage, toModel } from './elektron-mnm-groove.js';
import { isWave, parseWave, waveDump, waveWords } from './elektron-mnm-waves.js';

export function demoKit() {
  const d = newKit();
  putName(d, 'DEMO KIT');
  [4, 5, 8, 14, 1, 13].forEach((id, t) => setMachine(d, t, id));
  d.set([0, 0, 40, 60], at(0, 1, 0)); d[at(0, 2, 1)] = 60; d[at(0, 2, 3)] = 50; d[at(0, 2, 7)] = 90; // a bass with a filter sweep
  d.set([0, 0, 30, 40], at(1, 1, 0)); d.set([0, 0, 70, 80], at(2, 1, 0)); d[at(2, 3, 4)] = 90; d[at(2, 3, 5)] = 60;
  d.set([50, 40, 90, 90], at(3, 1, 0)); d.set([29, 0, 0, 0, 40, 50, 0, 30], at(3, 4, 0)); // a pad, its filter moved by LFO 1
  d.set([101, 125, 74], at(3, 0, 0)); setInput(d, 5, 4);
  return d;
}
export function demoPattern(slot = 0) {
  const p = toModel(emptyPattern(0), slot), note = (part, s, n, more) => p.events.push({ part, tick: s * STEP, note: n, vel: VEL, gate: STEP, ...more });
  [[0, 36], [3, 36], [6, 48], [8, 36], [11, 39], [14, 41]].forEach(([s, n]) => note('T1', s, n));
  [[2, 60], [5, 63], [10, 67], [13, 70]].forEach(([s, n]) => note('T2', s, n));
  [60, 63, 67].forEach((n, o) => note('T4', 0, n, { o }));
  [[0, 60], [8, 58]].forEach(([s, n]) => note('M1', s, n));
  [[0, 40], [3, 70], [6, 100], [11, 55]].forEach(([s, v]) => p.events.push({ part: 'T1', tick: s * STEP, ctl: 'p2.1', value: v }));
  p.events.push({ part: 'T4', tick: 12 * STEP, ctl: 'off', value: 1 }, { part: 'T1', tick: 14 * STEP, ctl: 'slide', value: 1 });
  return toImage(p).data;
}

export function simulate() {
  const empty = () => { const d = newKit(); d[0] = 0xff; return d; };
  const mem = { kit: Array.from({ length: COUNT.kit }, (_, i) => (i ? empty() : demoKit())), global: Array.from({ length: COUNT.global }, newGlobal), pattern: Array.from({ length: COUNT.pattern }, (_, i) => (i ? emptyPattern() : demoPattern())), song: Array.from({ length: COUNT.song }, () => { const d = emptySong(); d[0] = 0xff; return d; }) };
  mem.song[0] = songBytes({ name: 'DEMO SONG', steps: [{ pattern: 0, repeats: 4, start: 0, len: 16, bpm: 0, mutes: 8 }, { pattern: 0, repeats: 2, start: 0, len: 16, bpm: 124, mutes: 0, transpose: 5 }, { pattern: CMD, to: 1, loops: 0 }] });
  const st = { mem, cur: { kit: 0, global: 0, pattern: 0, song: 0 }, work: Uint8Array.from(mem.kit[0]), mode: { songMode: 0, polyMode: 0, midiMode: 0, track: 0, midiTrack: 0 }, tempo: 120, receiving: true, waves: new Map(), playing: false };
  st.waves.set(0, { slot: 0, name: 'DEMO', words: waveWords(Float32Array.from({ length: 1024 }, (_, i) => Math.sin((2 * Math.PI * i) / 1024) * 0.6 + Math.sin((6 * Math.PI * i) / 1024) * 0.3)) });
  const load = (n) => { st.cur.kit = n; st.work = isEmpty(mem.kit[n]) ? newKit() : Uint8Array.from(mem.kit[n]); };
  function command(b) {
    const [id, a, v, x] = b.slice(6, -1), n = b.length - 8, w = st.work;
    const kind = Object.keys(REQUEST).find((k) => REQUEST[k] === id);
    if (kind) return a < COUNT[kind] ? [dump(kind, a, mem[kind][a])] : [];
    if (Object.values(ID).includes(id)) { const p = st.receiving && parse(b); if (p) mem[p.kind][p.slot] = p.data; return []; }
    if (isWave(b)) { const p = st.receiving && parseWave(b); if (p) st.waves.set(p.slot, p); return []; }
    switch (id) {
      case 0x55: for (let i = 0; i < 10; i++) w[i] = b[7 + i] < 0x80 && i < n ? b[7 + i] : 0; w[10] = 0; break;
      case 0x56: if (a < 8) { st.cur.global = a; followChannels(mem.global[a]); } break;
      case 0x57: st.cur.pattern = a; load(mem.pattern[a][PATTERN.kit] & 127); break;
      case 0x58: load(a); mem.pattern[st.cur.pattern][PATTERN.kit] = a; break;
      case 0x59: mem.kit[a] = Uint8Array.from(w); st.cur.kit = a; mem.pattern[st.cur.pattern][PATTERN.kit] = a; break;
      case 0x5b: if (a < 6) setMachine(w, a, v, n < 3 || x === 1); break;
      case 0x5c: if (a < 6) { w[KIT.route + a] = (w[KIT.route + a] & ~7) | (v & 7); if (isFx(machineOf(w, a)) && n > 2 && x < 7) setInput(w, a, x); } break;
      case 0x5e: { const p = st.waves.get(a); return p ? [waveDump(a, p.name, p.words)] : []; }
      case 0x61: st.tempo = (a * 128 + v) / 24; break;
      case 0x6c: if (a < 24) st.cur.song = a; break;
      case 0x6d: if (a < 24) mem.song[a] = Uint8Array.from(mem.song[st.cur.song]); break;
      case 0x70: { const k = Object.keys(STATUS).find((s) => STATUS[s] === a); return k ? [msg(0x72, a, st.cur[k] ?? st.mode[k])] : []; }
      case 0x71: { const k = Object.keys(STATUS).find((s) => STATUS[s] === a); if (a < 16) return command(msg({ 1: 0x56, 2: 0x58, 4: 0x57, 8: 0x6c }[a], v)); if (['songMode', 'polyMode', 'midiMode'].includes(k)) st.mode[k] = v & 1; break; }
      default:
    }
    return [];
  }
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xb0) {
        const g = mem.global[st.cur.global], t = (b[0] & 15) - g[GLOBAL.base], p = ccParam(b[1]);
        if (p && t >= 0 && t < Math.min(6, g[GLOBAL.span])) st.work[p[0] < 0 ? KIT.level + t : at(t, p[0], p[1])] = b[2];
        return [];
      }
      if (b[0] === 0xfa || b[0] === 0xfb) { st.playing = true; return []; }
      if (b[0] === 0xfc) { st.playing = false; return []; }
      if (b[0] !== 0xf0) return null;
      return isUnit(b) ? command(Array.from(b)) : [];
    },
  };
}
