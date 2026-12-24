// Machinedrum demo unit, an SPS-1UW MKII: answers as its OS 1.63 does (tools/elektron/check_md.mjs runs the same messages through that OS).
// The kits, patterns and song in it were made for the demo; nothing is from the unit's factory memory.
import { COUNT, DECODE, ENCODE, ID, KIT, REQUEST, STATUS, GLOBAL, PATTERN, SHORT, LONG, msg, isUnit, kindOf, parse } from './elektron-md-format.js';
import { DEFAULT_MAP, NOTES, newGlobal, newKit, putName, setMachine } from './elektron-md-params.js';
import { STEP, emptyPattern, emptySong, songBytes, toImage, toModel } from './elektron-md-groove.js';
import { isSdsHeader, isSdsPacket, parseSdsHeader, packetWords, handshake } from './seq-prophet3000-sds.js';

const CC = [16, 40, 72, 96];
export function demoKit() {
  const d = newKit();
  putName(d, 'DEMO KIT');
  [16, 17, 18, 18, 18, 19, 20, 21, 22, 23, 57, 24, 25, 26, 0, 0].forEach((id, t) => { if (id) setMachine(d, t, id, 2); });
  d[KIT.params + 24 * 2] = 90; d[KIT.params + 24 * 3] = 70; d[KIT.params + 24 * 4] = 45;
  d[KIT.params + 24 * 5 + 20] = 40; d[KIT.params + 24 * 7 + 19] = 50; d[KIT.trig + 9] = 0xff; d[KIT.mute + 8] = 9;
  return d;
}
export function demoPattern(slot = 0) {
  const p = toModel(emptyPattern(32, 0), slot), on = (t, ...steps) => { for (const s of steps) p.events.push({ part: 'D', tick: s * STEP, note: NOTES[t], vel: s % 8 ? 100 : 127, gate: STEP / 2 }); };
  on(0, 0, 4, 8, 12); on(1, 4, 12); on(8, 0, 2, 4, 6, 8, 10, 12, 14); on(5, 12); on(7, 3, 11);
  [[0, 40], [2, 60], [4, 30], [6, 90], [10, 70]].forEach(([s, v]) => p.events.push({ part: 'D', tick: s * STEP, ctl: 't8.1', value: v }));
  return toImage(p).data;
}

/** A 32-step pattern in a unit of 64 steps. */
const widen = (d) => { const x = emptyPattern(64); x.set(d.slice(0, SHORT)); return x; };

export function simulate() {
  const mem = { kit: Array.from({ length: COUNT.kit }, (_, i) => (i ? putName(newKit(), `KIT ${i + 1}`) : demoKit())), global: Array.from({ length: COUNT.global }, newGlobal), pattern: Array.from({ length: COUNT.pattern }, (_, i) => (i ? emptyPattern(64) : widen(demoPattern()))), song: Array.from({ length: COUNT.song }, emptySong) };
  mem.song[0] = songBytes({ name: 'DEMO SONG', steps: [{ pattern: 0, repeats: 4, start: 0, len: 16, bpm: 0, mutes: 2 }, { pattern: 0, repeats: 4, start: 0, len: 16, bpm: 124, mutes: 0 }, { pattern: 0xfe, to: 1, loops: 0 }] });
  const st = { mem, cur: { kit: 0, global: 0, pattern: 0, song: 0 }, work: Uint8Array.from(mem.kit[0]), songMode: 0, names: [], samples: [], sds: null, playing: false };
  const reply = (kind, slot) => (slot < COUNT[kind] ? [ENCODE[kind](slot, mem[kind][slot])] : []);
  const glob = () => mem.global[st.cur.global];
  const load = (n) => { st.cur.kit = n; st.work = Uint8Array.from(mem.kit[n]); };
  function command(b) {
    const [id, a, v, x, y] = b.slice(6, -1), w = st.work;
    const kind = Object.keys(REQUEST).find((k) => REQUEST[k] === id);
    if (kind) return reply(kind, a);
    if (Object.values(ID).includes(id)) {
      const k = kindOf(b), p = parse(b), d = p && DECODE[k](b);
      if (!d) return [];
      mem[k][p.slot] = k === 'pattern' && d.length < LONG ? Uint8Array.from({ length: LONG }, (_, i) => d[i] ?? 0) : d; // the unit zeroes steps 33-64
      if (k === 'pattern' && p.slot === st.cur.pattern) load(d[PATTERN.kit] & 63); // the pattern that plays brings its kit
      return [];
    }
    switch (id) {
      case 0x55: for (let i = 0; i < 16; i++) w[i] = b[7 + i] ?? 0; break;
      case 0x56: if (a < 8) st.cur.global = a; break;
      case 0x57: st.cur.pattern = a; load(mem.pattern[a][PATTERN.kit] & 63); break;
      case 0x58: if (a < 64) { load(a); if (glob()[GLOBAL.extended]) mem.pattern[st.cur.pattern][PATTERN.kit] = a; } break;
      case 0x59: if (a < 64) { mem.kit[a] = Uint8Array.from(w); st.cur.kit = a; } break;
      case 0x5a: if (v < 16) for (let k = 0; k < 128; k++) if (glob()[GLOBAL.map + k] === v) glob()[GLOBAL.map + k] = 0xff; glob()[GLOBAL.map + a] = v; break;
      case 0x5b: if (a < 16) setMachine(w, a, v + (x === 1 ? 128 : 0), y ?? 2); break;
      case 0x5c: if (a < 16 && v < 7) glob()[a] = v; break;
      case 0x5d: case 0x5e: case 0x5f: case 0x60: if (a < 8) w[KIT.fx + 8 * [1, 0, 2, 3][id - 0x5d] + a] = v; break;
      case 0x61: glob()[GLOBAL.tempo] = a; glob()[GLOBAL.tempo + 1] = v; break;
      case 0x62: { const t = a >> 3, f = a & 7; if (f < 5) w[KIT.lfo + 36 * t + f] = v; else w[KIT.params + 24 * t + 16 + f] = v; break; }
      case 0x64: glob().set(DEFAULT_MAP, GLOBAL.map); break;
      case 0x65: case 0x66: w[(id === 0x65 ? KIT.trig : KIT.mute) + a] = v > 15 ? 0xff : v; break;
      case 0x6c: if (a < 32) st.cur.song = a; break;
      case 0x6d: if (a < 32 && a !== st.cur.song) mem.song[a] = Uint8Array.from(mem.song[st.cur.song]); break;
      case 0x70: { const k = Object.keys(STATUS).find((n) => STATUS[n] === a); return k ? [msg(0x72, a, k === 'songMode' ? st.songMode : k === 'extended' ? glob()[GLOBAL.extended] : st.cur[k])] : []; }
      case 0x71: if (a === STATUS.songMode) st.songMode = v & 1; else if (a < 16) return command(msg({ 1: 0x56, 2: 0x58, 4: 0x57, 8: 0x6c }[a], v)); break;
      case 0x73: st.names[a] = String.fromCharCode(...b.slice(8, 12)); break;
      default:
    }
    return [];
  }
  return {
    state: st,
    handle(b) {
      const type = b[0] & 0xf0;
      if (type === 0xb0) {
        const g = glob()[GLOBAL.base], ch = (b[0] & 15) - g;
        if (g > 12 || ch < 0 || ch > 3) return [];
        const k = CC.findLastIndex((c) => b[1] >= c && b[1] < c + 24), t = 4 * ch + (k < 0 ? b[1] - 8 : k);
        if (k >= 0) st.work[KIT.params + 24 * t + b[1] - CC[k]] = b[2]; else if (b[1] >= 8 && b[1] < 12) st.work[KIT.level + t] = b[2];
        return [];
      }
      if (b[0] === 0xfa || b[0] === 0xfb) { st.playing = true; return []; }
      if (b[0] === 0xfc) { st.playing = false; return []; }
      if (b[0] !== 0xf0) return null;
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [[0xf0, 0x7e, 0, 6, 2, 0, 0x20, 0x3c, 2, 0, 8, 0, 0x31, 0x36, 0x33, 0x20, 0xf7]];
      if (isSdsHeader(b)) { const x = parseSdsHeader(b); st.sds = x.number < 48 ? { ...x, words: [] } : null; return st.sds ? [handshake('ack')] : [handshake('cancel')]; }
      if (isSdsPacket(b)) { if (!st.sds) return [handshake('cancel', b[4])]; st.sds.words.push(...packetWords(b, st.sds.bits)); if (st.sds.words.length >= st.sds.length) { st.samples[st.sds.number] = { ...st.sds, words: st.sds.words.slice(0, st.sds.length) }; st.sds = null; } return [handshake('ack', b[4])]; }
      return isUnit(b) ? command(Array.from(b)) : [];
    },
  };
}
