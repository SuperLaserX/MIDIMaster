// A simulated QY70 (the demo and the tests): the shared XG simulator with the QY70's name, identity and couplings, and its bulk
// mode for songs, styles and settings (docs/devices/yamaha-qy70.md). Its songs and styles are the editor's own.

import * as X from './yamaha-qy70-xg.js';
import * as Q from './yamaha-qy70-format.js';
import { demoSong, demoStyle } from './yamaha-qy70-demo.js';
import { xgSimulator } from './yamaha-xg-sim.js';

const fixed = (key, at) => {
  if (key === 'system') return at === 5;
  if (key !== 'parts') return false;
  const a = at % X.PART_SIZE;
  return (a > 0x28 && a < 0x4d) || (a > 0x52 && a < 0x67) || a > 0x6c;
};
// channels: 0-31 are kept (16 and up receive nothing), the rest is Off
const couple = (key, at, data, mem) => {
  if (key !== 'parts' || at % X.PART_SIZE !== 4 || data.length !== 1) return false;
  mem.parts[at] = data[0] > 31 ? 127 : data[0];
  return true;
};

/** The bulk mode over its own store: { songs: Map, styles: Map, settings }. */
function sequencer() {
  const s = { on: false, ready: true, songs: new Map([[0, demoSong(0)]]), styles: new Map([[0, demoStyle(0)]]), settings: Uint8Array.from([1, 2, 1, 4, 0, 4, 0, 1, 0, 0, 2, 1, 255, 255, 0, 1, 24, 127, 255, 0, ...Array(12).fill(0)]), current: 0, coming: null };
  const store = (kind) => (kind === 1 ? s.songs : s.styles);
  function block(raw) {
    const m = Q.parseBulk(raw);
    if (!m) return;
    const [kind, no, t] = m.addr;
    if (kind === 3) { s.settings = Q.unpack(m.data).slice(0, Q.SETTINGS); return; }
    if (kind !== 1 && kind !== 2) return;
    const key = `${kind}/${no}`;
    if (s.coming?.key !== key) { s.coming = { key, msgs: [] }; store(kind).delete(no); } // the first block empties the place
    s.coming.msgs.push(raw);
    if (t !== 0x7f || !Q.complete(kind === 1 ? 'songs' : 'styles', s.coming.msgs)) return;
    const x = Q.readMessages(s.coming.msgs)[kind === 1 ? 'songs' : 'styles'][0];
    s.coming = null;
    if (x) store(kind).set(no, x);
  }
  function answer(d) {
    const [kind, a, b] = d.slice(4, 7), all = (map, n) => Array.from({ length: n }, (_, i) => map.get(i)).filter(Boolean);
    const songs = () => all(s.songs, Q.SONGS).flatMap(Q.songMessages), styles = () => all(s.styles, Q.STYLES).flatMap(Q.styleMessages);
    if (kind === 1) return a < Q.SONGS ? (s.songs.has(a) ? Q.songMessages(s.songs.get(a)) : []) : songs();
    if (kind === 2) return a === Q.CURRENT ? (s.styles.has(s.current) ? Q.styleMessages({ ...s.styles.get(s.current), no: Q.CURRENT }) : []) : a < Q.STYLES ? (s.styles.has(a) ? Q.styleMessages(s.styles.get(a)) : []) : styles();
    if (kind === 3) return [Q.settingsMessage(s.settings)];
    if (kind === 4) return [Q.settingsMessage(s.settings), ...songs(), ...styles()];
    if (kind === 5) return [Q.listMessage(a === 1, b, Array.from({ length: 64 }, (_, i) => (a === 1 ? s.styles : s.songs).get(i)))];
    return [];
  }
  return { s, handle(d) {
    if (d[2] & 15) return []; // device number 1 only
    const kind = d[2] & 0xf0;
    if (kind === 0x10 && !d[4] && d.length === 9) { s.on = d[7] === 1 && s.ready; return []; }
    if (kind === 0x30) return [[0xf0, 0x43, 0x10, Q.SEQ, 0, 0, 0, s.on ? 1 : 0, 0xf7]];
    if (!s.on) return [];
    if (kind === 0x20) return answer(d);
    if (!kind) block(d);
    return []; // "clear" messages: this simulator does not play them, the editor never sends them
  } };
}

const xg = xgSimulator({ X, name: 'QY70', identity: [0x02, 0x55, 0x00, 0x00, 0x00, 0x01], fixed, firstKit: [127, 0, 0], firstDrumMode: 3, sharedKits: true, couple });
export function qy70Simulator() {
  const sim = xg(), seq = sequencer(), handle = sim.handle.bind(sim);
  sim.seq = seq.s;
  sim.handle = (raw) => { const d = Array.from(raw); return Q.isSeq(d) ? seq.handle(d) : handle(d); };
  return sim;
}
