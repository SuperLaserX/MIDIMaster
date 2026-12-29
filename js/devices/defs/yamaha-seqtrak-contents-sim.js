// The contents mode of the simulated SEQTRAK (yamaha-seqtrak-sim.js): whole projects and recordings, sent and taken in
// pieces as the operating system of the unit does it. The patterns and the recording are our own.

import * as C from './yamaha-seqtrak-common.js';
import * as K from './yamaha-seqtrak-contents.js';
import * as G from './yamaha-seqtrak-tracks.js';

const at14 = (n) => [n >> 7, n & 127], join = (l) => { const out = new Uint8Array(l.reduce((a, x) => a + x.length, 0)); let o = 0; for (const x of l) { out.set(x, o); o += x.length; } return out; };
const HITS = [[0, 4, 8, 12], [4, 12], [12], [2, 6, 10, 14], [7, 15], [3], [11]];
/** A project with a pattern and a song of our own. */
function demo(n) {
  const empty = G.newProject(`Demo ${n + 1}`), hits = HITS.flatMap((l, t) => l.map((s) => ({ part: `t${t}`, tick: s * G.STEP, note: 60, vel: s % 8 ? 90 : 110, gate: 60 })));
  const notes = [[7, 0, 48], [7, 720, 51], [7, 1440, 55], [8, 0, 60], [8, 960, 58], [10, 0, 60]].map(([t, tick, note]) => ({ part: `t${t}`, tick, note, vel: 96, gate: 360 }));
  const lock = { part: 't3', tick: 6 * G.STEP, ctl: G.ctlOf(3, 2), value: 90 };
  let p = G.putModel(empty, 0, { ...G.toModel(empty, 0), events: [...hits, ...notes, lock] }).project;
  p = G.putModel(p, 1, { ...G.toModel(p, 1), length: 32 * G.STEP, events: hits.filter((e) => e.part !== 't0') }).project;
  return G.putSong(p, { loop: 0, steps: [{ pattern: 0 }, { pattern: 0, t0: 'm' }, { pattern: 1, solo: 0, steps: 16 }] });
}
export function contentsSimulator(count) {
  const projects = Array.from({ length: C.PROJECTS }, (_, n) => (n < count ? n : null)), recordings = new Map();
  const tone = Int16Array.from({ length: 4410 }, (_, i) => Math.round(12000 * Math.sin(i / 16) * (1 - i / 4410)));
  const take = (parts) => { let n = C.FIRST_SAMPLE + C.FACTORY_SAMPLES; while (recordings.has(n)) n++; recordings.set(n, parts); return n; };
  take(K.fromAudio({ name: 'Demo tone', rate: 44100, channels: [tone] }, new Uint8Array(16)));
  const dataOf = (n) => { if (typeof projects[n] === 'number') projects[n] = G.closeProject(demo(n)); return projects[n]; };
  let on = false, out = [], put = null;
  const next = () => (out.length ? [out.shift()] : []);
  const start = (parts) => { out = parts.flatMap((p) => { const n = Math.ceil(p.data.length / K.PIECE); return Array.from({ length: n }, (_, i) => C.bulk(p.at, [...at14(n), ...at14(i), ...p.data.subarray(i * K.PIECE, (i + 1) * K.PIECE)], {})); }); return next(); };
  const listOf = (at) => {
    const own = [...recordings].filter(([, p]) => p.at(-1).data[123] === at[1]), page = join(own.map(([n, p]) => Uint8Array.from([...at14(n), ...p.at(-1).data.slice(0, 126)])));
    return [C.bulk(at, own.length ? [0, 1, 0, 0, ...page] : [0, 0, 0, 0], {})];
  };
  function piece(m) {
    const say = (status, number = 0) => [C.bulk([1, 0x21, 0], [status, ...m.at, m.data[2], m.data[3], ...at14(number)], {})], total = m.data[0] * 128 + m.data[1], i = m.data[2] * 128 + m.data[3], kind = m.at[0];
    if (!on) return say(9);
    if (i === 0) { if (kind === K.PROJECT || kind === K.RECORDING) put = []; if (!put) return say(7); put.push({ at: [...m.at], list: [] }); }
    const p = put?.at(-1);
    if (!p || p.list.length !== i) return say(7);
    p.list.push(Uint8Array.from(m.data.slice(4)));
    if (i < total - 1) return say(0);
    p.data = join(p.list);
    const single = put[0].at[0] === K.RECORDING;
    if (kind === 9) return say(0, take(put.slice(single ? 0 : -1).map((x) => ({ at: x.at, data: x.data }))));
    if (kind === K.PART.project) { projects[m.at[2]] = p.data; put = null; }
    return say(0, 0);
  }
  return {
    projects, recordings,
    /** The answers to a message of the contents mode, or null: another message. */
    handle(m) {
      if (m.kind === 'change' && m.at[0] === 1 && m.at[1] === 0x10 && m.at[2] === 1) { on = !!m.data[0]; out = []; put = null; return [C.change(m.at, [on ? 1 : 0], {})]; }
      if (m.kind === 'change' && m.at[0] === 1 && m.at[1] === 0x30) return [];
      if (m.kind === 'bulkRequest' && m.at[0] === 0x0e) return listOf(m.at);
      if (m.kind === 'bulkRequest' && m.at[0] === K.PROJECT) { const d = on && dataOf(m.at[2]); return d ? start(K.aloneParts(m.at[2], d)) : [C.bulk(m.at, [0, 0, 0, 0], {})]; }
      if (m.kind === 'bulkRequest' && m.at[0] === K.RECORDING) { const p = on && recordings.get(m.at[1] * 128 + m.at[2]); return p ? start(p.map((x) => ({ ...x, at: [x.at[0], m.at[1], m.at[2]] }))) : [C.bulk(m.at, [0, 0, 0, 0], {})]; }
      if (m.kind === 'bulk' && m.at[0] === 1 && m.at[1] === 0x21) return next();
      if (m.kind === 'bulk' && m.at[0] >= K.PROJECT && m.at[0] <= K.PART.audio) return piece(m);
      return null;
    },
  };
}
