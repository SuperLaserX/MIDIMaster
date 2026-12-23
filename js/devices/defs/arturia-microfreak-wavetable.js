// The MicroFreak's 16 user wavetables <-> the shared wavetable tools (def.wavetables, core/wavetable/hook.js): 32 cycles of 256
// samples, 16 bits. The unit plays its own copy of a table until one is written there.

import { splitSysex } from '../../core/ui/dom.js';
import { M, WAVE_BYTES, PART_BYTES, waveNameOf, readBlocks, writeAcked, wavesIn } from './arturia-microfreak-codec.js';
import { ALNUM } from '../generic/namefield.js';

const CYCLES = 32;
const SAMPLES = 256;
export const NAME_CHARS = `${ALNUM}._-`;

export function toUnit(table) {
  const out = new Uint8Array(WAVE_BYTES);
  const dv = new DataView(out.buffer);
  for (let c = 0; c < CYCLES; c++) for (let i = 0; i < SAMPLES; i++) dv.setInt16(2 * (c * SAMPLES + i), Math.max(-32768, Math.min(32767, Math.round((table.frames[c]?.[i] ?? 0) * 32768))), true);
  return { bytes: out, name: table.name };
}
export function fromUnit({ bytes, name }) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { name: name || 'MicroFreak table', frameLength: SAMPLES, frames: Array.from({ length: CYCLES }, (_, c) => Float32Array.from({ length: SAMPLES }, (__, i) => dv.getInt16(2 * (c * SAMPLES + i), true) / 32768)) };
}

/** Its name: the first two blocks of its header. */
export const readTableName = async (g, t) => waveNameOf(await readBlocks(g, M.waveName(t), 2));
export async function readTable(g, t) {
  const bytes = new Uint8Array(WAVE_BYTES);
  for (let p = 0; p < 4; p++) bytes.set((await readBlocks(g, M.waveOpen(t, p))).subarray(0, PART_BYTES), p * PART_BYTES);
  return { bytes, name: await readTableName(g, t) };
}

export const microfreakWavetables = () => ({
  page: 'Wavetables', frameLength: SAMPLES, frames: CYCLES, depth: 16, float: false, rate: null,
  names: { length: 15, chars: NAME_CHARS },
  note: 'The 16 user wavetables of the WaveUser oscillator.', needs: 'reply',
  slots: (g) => Array.from({ length: 16 }, (_, t) => { const n = g?.slotNames?.waveuser?.get(`0:${t}`); return { id: t, label: n ? `${t + 1} ${n}` : String(t + 1) }; }),
  toDevice: toUnit, fromDevice: fromUnit,
  async read(g, slot = 0) { const r = await readTable(g, Number(slot)); g.setSlotName?.('waveuser', 0, Number(slot), r.name); return fromUnit(r); },
  async send(g, table, slot = 0) {
    const u = toUnit(table);
    const msgs = M.waveStore(Number(slot), u.bytes, u.name);
    const starts = msgs.flatMap((m, i) => (m[8] === 0x54 || m[8] === 0x56 ? [i] : []));
    for (const [k, i] of starts.entries()) await writeAcked(g, msgs.slice(i, starts[k + 1])); // the four parts, then the name
    g.setSlotName?.('waveuser', 0, Number(slot), u.name);
  },
  files: [{
    ext: '.syx', label: 'MicroFreak wavetable (SysEx)',
    read(buf) {
      const list = wavesIn(splitSysex(buf instanceof Uint8Array ? buf : new Uint8Array(buf))).map(fromUnit);
      if (!list.length) throw new Error('No MicroFreak wavetable in this file.');
      return list;
    },
    write: (table, { slot = 0 } = {}) => { const u = toUnit(table); return Uint8Array.from(M.waveStore(Number(slot) || 0, u.bytes, u.name).flat()); },
  }],
});
