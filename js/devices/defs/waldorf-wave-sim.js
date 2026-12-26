// Demo mode: a Wave (1.700) in memory, answering as the unit's own program does, its limits included
// (tests/waldorf-wave-emu.test.js runs that program).

import * as X from './waldorf-wave-codec.js';
import { WAVETABLE_NAMES, setPosition, positionData } from './waldorf-wave-params.js';

const rename = (d, at, text) => { for (let i = 0; i < 16; i++) d[at + i] = text.charCodeAt(i) || 32; return d; };
function demoSound(n) {
  const d = X.initSound();
  rename(d, 0xf0, `${WAVETABLE_NAMES[n % 64]} ${n > 127 ? 'b' : 'a'}${Math.floor((n & 127) / 64) + 1}`);
  d[0x19] = n % 64; d[0x1a] = (7 * n) % 61; d[0x2a] = (11 * n) % 61; d[0x4f] = 50 + (n % 7) * 11; d[0x50] = (5 * n) % 60; d[0x6a] = n % 4 ? 0 : 60; d[0x6d] = 20 + (n % 80); d[0x4e] = n % 4;
  return d;
}
function demoPerf(n) {
  const d = rename(X.initPerf(), 0x20, `Demo ${X.perfSlot(n)}`);
  for (let i = 0; i < 4; i++) { const a = X.instAt(i); d[a] = i ? (n + 9 * i) & 127 : n & 7; d[a + 1] = i > 2 ? 1 : 0; d[a + 2] = i + 1; d[a + 3] = i ? 2 : 3; d[a + 5] = 34 + 20 * i; }
  return d;
}

export function simulate() {
  const lazy = (make) => { const m = new Map(); return { get: (n) => { if (!m.has(n)) m.set(n, make(n)); return m.get(n); }, set: (n, d) => m.set(n, d) }; };
  const st = {
    sounds: lazy(demoSound), perfs: lazy(demoPerf), // the memory
    edits: new Map(), perfEdit: null, // an edit buffer for each sound changed, one [number, data] for the last performance changed
    playing: X.initPerf(),
    perf: 0, bulk: false, bank: 0,
    global: X.initGlobal(),
    tuning: Array.from({ length: 4 }, () => Uint8Array.from({ length: 256 }, (_, i) => (i & 1 ? 64 : i >> 1))),
    velocity: Array.from({ length: 4 }, () => Uint8Array.from({ length: 128 }, (_, i) => i)),
    soundMap: Uint8Array.from({ length: 128 }, (_, i) => i), perfMap: Uint8Array.from({ length: 128 }, (_, i) => i),
    tables: Array.from({ length: 64 }, () => { const d = positionData([], 'INIT WTBL'); setPosition(d, 0, 0); setPosition(d, 60, 1); return d; }),
    waves: new Map(),
  };
  st.global[0x23] = 1; // a unit set up as the Connect page asks
  st.sound = (n) => st.edits.get(n) ?? st.sounds.get(n);
  st.editSound = (n) => { if (!st.edits.has(n)) st.edits.set(n, Uint8Array.from(st.sounds.get(n))); return st.edits.get(n); };
  st.current = () => { if (st.perfEdit?.[0] !== st.perf) st.perfEdit = [st.perf, Uint8Array.from(st.perfs.get(st.perf))]; return st.perfEdit[1]; };
  st.perfNow = (n) => (st.perfEdit?.[0] === n ? st.perfEdit[1] : st.perfs.get(n));
  st.soundOf = (i) => { const d = st.perfNow(st.perf); return (d[X.instAt(i) + 1] & 1) * 128 + d[X.instAt(i)]; };

  function handle(raw) {
    const s = raw[0] & 0xf0;
    if (s === 0xb0) { if (raw[1] === 0) st.bank = raw[2] ? 1 : 0; return null; }
    if (s === 0xc0) {
      const g = st.global; const base = g[0x0d];
      if (g[0x24] !== 1 && (!base || base - 1 === (raw[0] & 15))) { st.perf = g[6] ? st.perfMap[raw[1]] : st.bank * 128 + raw[1]; st.playing = Uint8Array.from(st.perfNow(st.perf)); }
      return null;
    }
    if (raw[1] === 0x7e && raw[3] === 0x08 && raw[4] === 0x01 && raw[5] === 0 && raw.length === 408 && (st.global[0x0f] === 0x7f || raw[2] === st.global[0x0f])) {
      st.midiTune = Uint8Array.from({ length: 128 }, (_, k) => k).reduce((d, k) => {
        const at = 22 + 3 * k, c = Math.floor((((raw[at + 1] << 7) | raw[at + 2]) * 100) / 16384), up = c > 50;
        if (up && raw[at] === 127) d.set([127, 0x72], 2 * k); else d.set([raw[at] + (up ? 1 : 0), 64 + c - (up ? 100 : 0)], 2 * k);
        return d;
      }, new Uint8Array(256));
      return null;
    }
    const m = X.parse(raw);
    if (!m || (m.dev !== 0x7f && m.dev !== st.global[0x0f])) return null;
    const d = m.data;
    const own = st.global[0x0f];
    const out = (id, data) => (st.global[0x23] ? [X.frame(own, id, Array.from(data))] : null);
    switch (m.id) {
      case 0x00: {
        const x = Uint8Array.from(d.slice(3));
        if (st.bulk) { const n = d[2] | (d[1] & 1); st.sounds.set(n, x); st.edits.delete(n); } // the bank is lost
        else if (x[X.EDIT_MARK] === X.VALID) st.edits.set(st.soundOf(d[0] & 7), x);
        return null;
      }
      case 0x01: {
        const x = Uint8Array.from(d.slice(2));
        if (st.bulk) { // whatever its number says; leftovers instead, if an external part of the stored one starts to play
          const old = st.perfs.get(st.perf);
          const loud = [0, 1, 2, 3, 4, 5, 6, 7].map(X.extAt).some((e) => old[e + 9] && [0, 1, 2].some((i) => old[e + i] !== st.playing[e + i]));
          st.perfs.set(st.perf, loud ? new Uint8Array(X.PERF) : x); st.perfEdit = null; st.playing = Uint8Array.from(old);
        } else { st.perf = (d[0] & 1) * 128 + d[1]; st.perfEdit = [st.perf, x]; st.playing = Uint8Array.from(x); }
        return null;
      }
      case 0x02: { const n = X.waveNumber(d); if (n >= X.ROM_WAVES && n <= X.LAST_WAVE) st.waves.set(n, X.waveBytes(d)); return null; }
      case 0x03: if (d[0] >= 64) { const t = X.tableOf(d); st.tables[d[0] - 64] = positionData(t.list, t.name); } return null;
      case 0x04: st.velocity[d[0] & 3] = Uint8Array.from(d.slice(1)); return null;
      case 0x05: st.tuning[d[0] & 3] = Uint8Array.from(d.slice(1)); return null;
      case 0x06: st.global.set(d.slice(0, 352)); return null;
      case 0x07: case 0x08: { const x = X.mapOf(d); if (x) st[m.id === 0x07 ? 'soundMap' : 'perfMap'] = x; return null; }
      case 0x09: st.editSound(st.soundOf(d[0] & 7))[((d[1] << 4) | d[2]) & 255] = d[3]; return null;
      case 0x0a: st.current()[d[0]] = d[1]; return null;
      case 0x0b: st.current()[(d[0] < 8 ? X.instAt(d[0]) : X.extAt((d[0] - 8) & 7)) + d[1]] = d[2]; return null;
      case 0x0f: st.bulk = !!d[0]; return null;
      case 0x40: return out(0x00, [0, 0, d[0] & 7, ...st.sound(d[0] & 7)]);
      case 0x41: return out(0x01, [1, 0x77, ...(st.perfNow(247))]);
      case 0x44: return out(0x04, [d[0] & 3, ...st.velocity[d[0] & 3]]);
      case 0x45: return out(0x05, [d[0] & 3, ...st.tuning[d[0] & 3]]);
      case 0x46: return out(0x06, st.global);
      default: return null; // 42, 43, 47 and 48 are not answered usefully; nothing here asks them
    }
  }
  return { state: st, handle };
}
