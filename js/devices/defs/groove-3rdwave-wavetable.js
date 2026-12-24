// User wavetables of the 3rd Wave and 8M over MIDI: U tables of 64 waves of 1024 samples and P tables of 64 waves of 128, as 32-bit
// numbers. A table can go to a slot in use or to the next free one of its kind.

import { resizeLength } from '../../core/wavetable/table.js';
import * as X from './groove-3rdwave-codec.js';
import { countOf } from './groove-3rdwave-params.js';

const FRAME = 1024;
const slotId = (t, i) => `${t}:${i}`;
/** Which byte of a number the unit sends first: known once a table was read. */
const order = { little: null };

export function readWtFile(buf, name) {
  const lines = new TextDecoder('latin1').decode(buf).split(/\r?\n/);
  const user = /^UNAME\s*$/.test(lines[0] || '');
  if (!user && !/^PNAME\s*$/.test(lines[0] || '')) throw new Error('This is not a 3rd Wave wavetable (.wt).');
  const values = lines.slice(2).filter((l) => l.trim() && !/^\s*\/\//.test(l)).map(Number.parseFloat);
  const [len, step] = user ? [1024, 1] : [128, 2]; // in a P table each sample is followed by the step to the next
  if (values.length < 64 * len * step || values.some(Number.isNaN)) throw new Error('This 3rd Wave wavetable is cut short.');
  const table = { name: (lines[1] || '').trim() || String(name || '').replace(/\.wt$/i, ''), frameLength: len, frames: Array.from({ length: 64 }, (_, f) => Float32Array.from({ length: len }, (_x, i) => values[(f * len + i) * step])) };
  return [user ? table : resizeLength(table, FRAME)];
}

export function waveTools({ msgs, ask, refresh, rate }) {
  const at = (id) => String(id).split(':').map(Number);
  async function readTable(g, type, n) {
    const m = await ask(g, msgs.waveReq(type, n), (x) => x.id === X.C.wave && x.type === type && x.n === n, 8000 + rate(g, type === X.U ? 300000 : 38000));
    const { frames, little } = X.framesFrom(m.bytes, type);
    order.little = little;
    return { name: m.text, frameLength: X.frameLength(type), frames };
  }
  return {
    page: 'Wavetable tools', frameLength: FRAME, frames: X.FRAMES, depth: 32, float: true, names: { length: X.NAME }, needs: ['sysex', 'reply'],
    note: 'U slots hold 1024 samples a wave, P slots 128. A new table goes to the next free slot of its kind.',
    help: 'A U table is about 300 KB: some seconds over USB, a minute and a half over MIDI cables. Keep the unit from playing meanwhile.',
    slots: () => [X.U, X.P].flatMap((t) => Array.from({ length: Math.min(X.LIMITS[t], countOf(t) + 1) }, (_, i) => ({ id: slotId(t, i), label: `${X.waveLabel(t, i)}${i === countOf(t) ? ' (new)' : ''}` }))),
    async read(g, slot) { const t = await readTable(g, ...at(slot.id)); return t.frameLength === FRAME ? t : resizeLength(t, FRAME); },
    async send(g, table, slot) {
      const [type, n] = at(slot.id);
      if (order.little === null) await readTable(g, X.P, 0); // the byte order, from a table the unit made
      const t = type === X.P ? resizeLength(table, 128) : table;
      const bytes = X.framesTo(t.frames, order.little);
      await ask(g, msgs.wave(type, n, table.name || X.waveLabel(type, n), bytes), (x) => x.id === X.C.waveDone && x.type === type && x.n === n, 20000 + rate(g, bytes.length * 8 / 7));
      await refresh(g, type, n, table.name);
    },
    files: [{ ext: '.wt', label: '3rd Wave wavetable', read: readWtFile }],
  };
}
