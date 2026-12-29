// A simulated Yamaha DTX900 (the demo and the tests): what its operating system does with the messages of the editor, as seen in the emulator
// (docs/devices/yamaha-dtx900.md). Its kits are plain ones of our own.
import { readValue } from './yamaha-motif-format.js';
import { F, init, keep, slotOf, startEffect, keysOf, keyAt, KITS, FIRST_NOTE } from './yamaha-dtx900-params.js';
import * as MAP from './yamaha-dtx900-map.js';

export const IDENTITY = [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x3a, 6, 0, 0, 0, 0x7f, 0xf7];
// Note of the kit -> the category of its voice (kick1 ... efct2).
const PLAYS = [[[35, 36], 0], [[37, 38, 39, 40], 2], [[41, 43, 45], 6], [[47, 48, 50], 5], [[42, 44, 46], 8], [[49, 51, 52, 53, 55, 57, 59], 7], [[54, 56, 60, 61, 62, 63, 64, 65, 66, 67, 68], 9]];
export function demoKit(n, name) {
  const d = F.setName('kit')(init('kit'), name);
  for (const [notes, cat] of PLAYS) notes.forEach((note, i) => { const at = keyAt(note - FIRST_NOTE), size = MAP.VOICES[`124.${cat}`].length; d[at] = 124; d[at + 1] = cat; d[at + 2] = 1 + (7 * n + 3 * i) % (size - 1); d[at + 3] = 100 + (n + i) % 28; d[at + 4] = 64 + [0, -12, 12, -24, 24][i % 5]; });
  return d;
}
export function simulate() {
  const kits = [0, 1].map((bank) => Array.from({ length: KITS }, (_, i) => demoKit(i + 11 * bank, `${bank ? 'Demo User' : 'Demo'} ${String(i + 1).padStart(2, '0')}`)));
  const edit = { kit: Uint8Array.from(kits[0][0]), trigger: init('trigger'), chain: init('chain'), click: init('click'), system: init('system') }, bank = [125, 0];
  const st = { edit, kits, notes: [], playing: [0, 0] };
  /** The voices of a set go to the keys that the input plays. */
  function putSet(input) {
    const at = F.blockAt('kit', '130000', input).at, d = edit.kit, name = MAP.VOICE_SETS[d[at]]?.[d[at + 1]];
    for (let c = 0; c < 13; c++) { const no = MAP.VOICES[`124.${c}`].indexOf(name); if (no > 0) { for (const k of keysOf(d, input)) d.set([124, c, no], keyAt(k)); return; } }
  }
  const blockOf = (a) => { for (const [key, k] of Object.entries(F.KIND)) { const b = k.by.get(a.join()); if (b) return [key, b]; } return null; };
  return {
    state: st,
    handle(raw) {
      const b = Array.from(raw), s = b[0] & 0xf0;
      if (s === 0x90 && b[2]) { st.notes.push(b[1]); return []; }
      if (s === 0xb0) { if (b[1] === 0) bank[0] = b[2]; if (b[1] === 32) bank[1] = b[2]; return []; }
      if (s === 0xc0) { if ((b[0] & 15) === 9 && bank[0] === 125 && kits[bank[1]]?.[b[1]]) { edit.kit = Uint8Array.from(kits[bank[1]][b[1]]); st.playing = [bank[1], b[1]]; } return []; }
      if (b[0] !== 0xf0) return [];
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [IDENTITY];
      if (b[1] !== 0x43 || b[3] !== 0x7f || b[4] !== 8) return [];
      const ctx = { deviceId: b[2] & 15 }, kind = b[2] & 0xf0, a = b.slice(5, 8);
      if (kind === 0x20) { const x = blockOf(a); return x ? [F.bulk(ctx, a, edit[x[0]].subarray(x[1].at, x[1].at + x[1].len))] : []; }
      const x = F.parseBulk(b);
      if (x) { const q = blockOf(x.addr); if (q && q[1].len === x.data.length) { edit[q[0]].set(x.data, q[1].at); keep(q[0], edit[q[0]]); } return []; }
      for (const key of Object.keys(F.KIND)) {
        const n = F.receive(key, b, edit[key]); if (!n) continue;
        const was = edit[key], q = F.KIND[key].blocks.find((y) => y.addr[0] === a[0] && y.addr[1] === a[1] && a[2] >= y.addr[2] && a[2] < y.addr[2] + y.len), off = a[2] - q.addr[2], slot = slotOf(q.base);
        edit[key] = n;
        if (slot && readValue(n, q.at, 6) !== readValue(was, q.at, 6)) startEffect(null, slot, n, q.at);
        keep(key, n);
        if (q.base === '130000' && off < 2) putSet(q.i);
        break;
      }
      return [];
    },
  };
}
