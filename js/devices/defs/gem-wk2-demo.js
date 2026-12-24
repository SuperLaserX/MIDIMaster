// A Generalmusic WK2 HD (or WK2000 HD, WK1) for demo mode and the tests: takes the messages of gem-wk2-protocol.js and sends its tracks when a
// performance is chosen, as the unit does. The performances are our own.

import * as X from './gem-wk2-protocol.js';
import * as P from './gem-wk2-params.js';
import { EFFECTS, KITS, REVERBS, effectValue, kitSelect, reverbTime } from './gem-wk2-data.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export function demoBank() {
  const make = (name, change) => { const d = P.init(); P.putName(d, name); change(d); return d; };
  const track = (d, t, bank, program, volume = 100, pan = 32) => { d.set([volume, pan, bank, program], P.trackAt(t) + 1); };
  const list = [
    make('Demo Pno', (d) => { track(d, 7, 0, 0); track(d, 1, 0, 32); }),
    make('Demo Str', (d) => { track(d, 7, 0, 48, 110); track(d, 6, 1, 89, 70, 20); d[P.trackAt(6) + 10] = 12; d[P.REVERB] = 0x91; d[P.REVERB + 2] = 17; }),
    make('Demo Lam', (d) => { track(d, 7, 2, 17); track(d, 5, 0, 16, 80, 44); d[P.FX] = 0x80 | 21; d.set(EFFECTS[21].start, P.FX + 2); }),
  ];
  return upTo(X.PERFORMANCES).map((i) => list[i] ?? make(`Perf${i + 1}`, () => {}));
}
export function demoUnit(model = { kitShift: 0 }) {
  const bank = demoBank(); let now = Uint8Array.from(bank[0]); const st = { bank: 0, numbers: upTo(16).map(() => ({ bank: 0 })), effect: 0, seen: [] };
  /** What the unit sends for its tracks. */
  const tracks = () => upTo(P.TRACKS).flatMap((t) => {
    const at = P.trackAt(t), c = P.channelOf(now, t); if (c > 15) return [];
    return [X.cc(c, 7, now[at + 1]), X.cc(c, 10, 2 * now[at + 2]), X.cc(c, 0, now[at + 3]), X.cc(c, 32, 0), [0xc0 | c, now[at + 4]], X.cc(c, 93, (now[at + 7] >> 4) << 3), X.cc(c, 91, (now[at + 7] & 15) << 3), ...X.rpn(c, 0, now[at + 8] & 15), ...X.rpn(c, 2, (now[at + 10] + 64) & 127), ...X.rpn(c, 1, 64)];
  });
  const set = (key, v) => { P.PARAMS.find((p) => p.key === key)?.set(now, v); };
  return { st, now: () => now, bank, dump: () => X.buildDump(bank.flatMap((d) => [...d.slice(0, X.RECORD)]).slice(0, 32669)), handle(raw) {
    const m = Array.from(raw), c = m[0] & 15, type = m[0] & 0xf0, s = st.numbers[c]; st.seen.push(m);
    if (m[0] === 0xf0) {
      if (!X.isLive(m)) { if (String(m) === String(X.ENSEMBLE_1)) set('effectType', 10); return []; }
      const [, , , , , , , what, pp, vv] = m; if (what !== 0x13) return [];
      if (pp === X.FX.reverbType && vv < REVERBS.length) set('reverbType', vv); if (pp === X.FX.type) set('effectType', vv < 21 && vv !== 10 ? vv : 0);
      if (pp === X.FX.reverbTime) now[P.REVERB + 2] = reverbTime(P.reverbType(now), vv >> 3); if (pp === X.FX.first || pp === X.FX.second) now[P.FX + 2 + pp - X.FX.first] = effectValue(P.fxType(now), pp - X.FX.first, vv >> 3) ?? 0;
      return [];
    }
    if (type === 0xc0) {
      if (s.bank === 48 && m[1] < 63) { const own = upTo(P.TRACKS).map((t) => now[P.trackAt(t) + P.CHANNEL]); now = Uint8Array.from(bank[m[1]]); own.forEach((x, t) => { now[P.trackAt(t) + P.CHANNEL] = x; }); return tracks(); }
      if (s.bank > 6) return tracks();
      for (const t of upTo(P.TRACKS)) if (P.channelOf(now, t) === c) { const at = P.trackAt(t), kit = t ? null : KITS.find(([k]) => String(kitSelect(k, model.kitShift)) === `${s.bank},${m[1]}`)?.[0] ?? 240; now[at + 3] = t ? s.bank : kit >> 7; now[at + 4] = t ? m[1] : kit & 127; }
      return [];
    }
    if (type !== 0xb0) return m[0] >= 0xf8 ? [] : null;
    const [, n, v] = m;
    if (n === 0) s.bank = v; else if (n === 16) st.effect = v; else if (n === 48) { const list = st.effect >= 64 ? EFFECTS : REVERBS, i = list.findIndex((x) => x.cc === v); if (i >= 0) set(list === EFFECTS ? 'effectType' : 'reverbType', i); }
    else if (n === 100 || n === 98) s.number = [n === 100 ? 0 : 1, v]; else if (n === 99) s.msb = v;
    for (const t of upTo(P.TRACKS)) {
      if (P.channelOf(now, t) !== c) continue; const at = P.trackAt(t);
      if (n === 7) now[at + 1] = v; else if (n === 10) now[at + 2] = Math.max(1, v >> 1); else if (n === 91) now[at + 7] = (now[at + 7] & 0xf0) | (v >> 3); else if (n === 93) now[at + 7] = (now[at + 7] & 15) | ((v >> 3) << 4);
      else if (n === 6 && s.number) { const [kind, k] = s.number; if (!kind) { if (k === 0) now[at + 8] = (now[at + 8] & 0xf0) | Math.min(12, v); else if (k === 1) now[P.FINE + t] = (v - 64) & 255; else if (k === 2) now[at + 10] = Math.max(-25, Math.min(24, v - 64)) & 255; } else if (s.msb === 1) { const i = P.TONES.findIndex((x) => x[2] === k); if (i >= 0) now[P.toneAt(i, t)] = v; } }
    }
    return [];
  } };
}
