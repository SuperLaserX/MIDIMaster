// A simulated QY100 (the demo and the tests): the shared XG simulator with the QY100's identity and its bulk mode. What is inside
// its songs and styles is not known: the simulated ones hold filler.

import * as B from './yamaha-qy100-bulk.js';
import * as X from './yamaha-qy100-xg.js';
import { xgSimulator } from './yamaha-xg-sim.js';

const filler = (kind, no, track, size) => B.blockMessage(kind, no, track, Uint8Array.from({ length: size }, (_, i) => (i * 5 + no + track) & 127));
function sequencer() {
  const s = { on: false, ready: true, places: new Map() };
  const put = (m, first) => { const p = B.parseBlock(m), key = `${p.kind}/${p.no}`; if (first) s.places.delete(key); s.places.set(key, [...(s.places.get(key) ?? []), m]); };
  for (const [kind, no, tracks] of [['song', 0, [0, 1, 0x7f]], ['style', 0, [0, 0x7f]]]) for (const t of tracks) put(filler(kind, no, t, 147));
  put(filler('settings', 0, 0, 32));
  for (let i = 0; i < B.EFFECTS; i++) put(filler('effect', i, 0, 144));
  let last = null; // the place that is coming in: its first block empties it
  return { s, handle(raw) {
    const d = Array.from(raw), kind = d[2] & 0xf0;
    if (B.statusOf(d) !== null) { s.on = d[7] === 1 && s.ready; last = null; return []; }
    if (kind === 0x30) return d[4] === 0x10 ? [[0xf0, 0x43, 0x10, B.SEQ, 0x10, 0, 0, s.on ? 1 : 0, 0xf7]] : [];
    if (!s.on) return [];
    if (kind === 0x20) { const k = Object.keys(B.KIND).find((x) => B.KIND[x] === d[4]); return (s.places.get(`${k}/${d[5]}`) ?? []).map((m) => Array.from(m)); }
    const b = kind ? null : B.parseBlock(Uint8Array.from(d));
    if (b && !b.qy70 && b.kind !== 'list') { const key = `${b.kind}/${b.no}`; put(Uint8Array.from(d), key !== last); last = key; }
    return [];
  } };
}

const xg = xgSimulator({ X, name: 'QY100', identity: [0x04, 0x34, 0x00, 0x00, 0x00, 0x01], firstKit: [127, 0, 0], firstDrumMode: 3, sharedKits: true });
export function qy100Simulator() {
  const sim = xg(), seq = sequencer(), handle = sim.handle.bind(sim);
  sim.seq = seq.s;
  sim.handle = (raw) => (B.isSeq(raw) ? seq.handle(raw) : handle(raw));
  return sim;
}
