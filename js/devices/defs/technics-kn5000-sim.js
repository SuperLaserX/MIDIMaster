// Demo mode of the KN5000: what it answers, as its own program does (docs/devices/technics-kn5000.md).
import * as D from './technics-kn5000-data.js';
import { initPanel, initStore } from './technics-kn5000-init.js';
import * as T from './technics-kn5000-tracks.js';
import { initBank, soundAt, drumAt, sealBank, DRUM_NAME } from './technics-kn5000-sound.js';
import { readParam, writeParam } from '../../core/model/memmap.js';

const NAMES = ['Demo Piano', 'Demo Strings', 'Demo Ballad', 'Demo Swing', 'Demo Organ', 'Demo Latin', 'Demo Brass', 'Demo Waltz'];
const { CMD } = D;
/** The value of a setting as its message has it, and back. */
export const single = {
  bytes: (p, v) => (p.bytes ? p.bytes(v) : [v & 255]),
  value: (p, b) => (p.take ? p.take(b[0]) : (p.size === 2 ? b[0] * 256 + b[1] : p.signed && b[0] > 127 ? b[0] - 256 : b[0])),
};
function demoBanks() {
  const sounds = initBank(); for (let n = 0; n < 40; n++) D.putName(sounds, `Demo Sound ${n + 1}`, soundAt(n)); for (let n = 0; n < 128; n++) D.putName(sounds, `Demo Drum ${n}`, drumAt(n), DRUM_NAME);
  const scale = (kind, n, more = {}) => ({ bytes: T.buildTrack(Array.from({ length: 2 * n }, (_, i) => T.fromItem(kind, { tick: i * 48, note: 48 + [0, 4, 7, 12][i % 4], vel: 100, gate: 40, ...more })), n), end: kind === 'sequencer' ? 0x82 : 0x83 });
  return { sounds: sealBank(sounds), sequencer: T.songNamed(T.withTracks(T.initSequencer(), (n, t) => (n === 0 && t < 2 ? scale('sequencer', 16) : undefined)), 0, 'Demo Song'), composer: T.withPattern(T.initComposer(), 0, 1, scale('composer', 16, { minor: 17 })), msp: T.withPad(T.initMsp(), 0, scale('msp', 4)) };
}
export function simulate(params) {
  const st = { panel: initPanel(), store: initStore(), page: true, banks: demoBanks() }, own = new Map(params.filter((p) => p.single !== undefined).map((p) => [p.single, p]));
  D.putName(st.panel, 'Demo Panel', D.NAME_AT);
  for (let n = 0; n < D.MEMORIES; n++) { const o = D.memoryAt(n), at = o - 32; D.putName(st.store, `${NAMES[n % 8]} ${(n >> 3) + 1}`, o + 2); st.store[at + D.place(0, 0)] = D.SOUNDS[(n * 7) % 200][0] >> 8; st.store[at + D.place(0, 1)] = D.SOUNDS[(n * 7) % 200][0] & 255; st.store[at + D.place(0x48, 8)] = 80 + n; }
  let came = [];
  return {
    state: st,
    handle(b) {
      if (b[0] !== 0xf0 || b[1] !== 0x50) return null;
      if (b[2] === CMD.hello) { came = []; return [D.READY]; }
      if (b[2] === CMD.bulk || b[2] === CMD.more) { came.push(Uint8Array.from(b)); return null; }
      if (D.isEnd(b)) { const got = D.blocksOf(came), p = got.find((x) => x.addr === D.AT.panel), m = got.find((x) => x.addr === D.AT.memories); for (const k of Object.keys(st.banks)) st.banks[k] = T.bankOf(k, got) ?? st.banks[k]; if (p && m) { st.panel.set(p.data); st.store.set(m.data); } came = []; return null; }
      const m = D.parse(b); if (!m) return null;
      const p = own.get(m.addr), bank = m.cmd === CMD.ask && Object.keys(st.banks).find((k) => D.AT[k] === m.addr); if (bank) return D.bulkMessages(T.bankBlocks(bank, st.banks[bank]));
      if (m.cmd === CMD.ask) return m.addr === D.AT.panel ? D.bulkMessages([{ addr: D.AT.panel, data: st.panel }, { addr: D.AT.memories, data: st.store }]) : p && p.take !== null ? [D.write(m.addr, single.bytes(p, readParam(st.panel, p)))] : null;
      if (m.cmd !== CMD.write || !p) return null;
      writeParam(st.panel, p, single.value(p, m.data));
      if (p.key === 'pmem' && m.data[0]) { st.panel.set(D.memoryToPanel(st.store.subarray(D.memoryAt(m.data[0] - 1)), st.panel)); return [Uint8Array.of(0xf0, 0x50, CMD.news, 8, 7, 0xf7)]; }
      return p.key === 'msa' ? [Uint8Array.of(0xf0, 0x50, CMD.news, 8, 7, 0xf7)] : null;
    },
  };
}
