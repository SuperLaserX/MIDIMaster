// User wavetables of the Waldorf Blofeld and the shared wavetable tools: 39 tables (80 to 118) of 64 waves of 128 samples, 21 bits, with
// a name of 14 characters. One message a wave, in order; the unit keeps the table after the last one. It cannot send one back.

import { createTable, toWords, fromWords } from '../../core/wavetable/table.js';
import { M, ID, parse } from './waldorf-blofeld-codec.js';
import { USER_SHAPE, USER_TABLE, USER_TABLES } from './waldorf-blofeld-params.js';

const [SAMPLES, WAVES, BITS, NAME] = [128, 64, 21, 14];
const FIRST = 0x50; // the slot byte of wavetable 80
const NAME_AT = 1 + 3 * SAMPLES;
const TABLES = Array.from({ length: USER_TABLES }, (_, i) => i);
const label = (i) => `Wavetable ${USER_TABLE + i}`;

/** Table number i (0-38) as the 64 messages that store it. */
export function tableMessages(dev, i, table) {
  const name = String(table.name ?? '').padEnd(NAME).slice(0, NAME);
  return table.frames.map((frame, n) => M.wave(dev, FIRST + i, n, [
    0, ...[...toWords(frame, BITS)].flatMap((v) => [(v >> 14) & 127, (v >> 7) & 127, v & 127]), ...Array.from(name, (c) => { const x = c.charCodeAt(0); return x > 31 && x < 127 ? x : 32; }), 0, 0,
  ]));
}
/** The complete tables in SysEx messages. */
export function tablesIn(messages) {
  const sets = new Map();
  for (const raw of messages) {
    const m = parse(raw);
    if (m?.id !== ID.wave || m.at[1] >= WAVES) continue;
    if (!sets.has(m.at[0])) sets.set(m.at[0], []);
    sets.get(m.at[0])[m.at[1]] = m.data;
  }
  return [...sets].filter(([, w]) => w.length === WAVES && w.filter(Boolean).length === WAVES).map(([slot, waves]) => ({
    ...createTable({ name: String.fromCharCode(...waves[0].slice(NAME_AT, NAME_AT + NAME)).trim() || label(slot - FIRST), frameLength: SAMPLES, frames: WAVES }),
    frames: waves.map((d) => fromWords(Array.from({ length: SAMPLES }, (_, k) => { const v = (d[1 + 3 * k] << 14) | (d[2 + 3 * k] << 7) | d[3 + 3 * k]; return v >= 1 << (BITS - 1) ? v - (1 << BITS) : v; }), BITS)),
  }));
}
const split = (bytes) => { const out = []; let from = -1; bytes.forEach((b, i) => { if (b === 0xf0) from = i; else if (b === 0xf7 && from >= 0) { out.push(bytes.slice(from, i + 1)); from = -1; } }); return out; };

export const blofeldWavetables = () => ({
  page: 'Wavetable tools', frameLength: SAMPLES, frames: WAVES, depth: BITS, names: { length: NAME, chars: /[ -~]/ },
  note: `39 user wavetables (${USER_TABLE}-${USER_TABLE + USER_TABLES - 1}). The unit cannot send them back: keep a copy as a file.`,
  help: `Select the table as the Shape of oscillator 1 or 2 ("${label(0)} (user)" is shape ${USER_SHAPE}). The unit is silent while it takes a table.`,
  slots: TABLES.map((i) => ({ id: i, label: label(i) })),
  toDevice: (table, { slot = 0 } = {}) => tableMessages(0x7f, Number(slot), table),
  fromDevice: (messages) => tablesIn(messages),
  async send(g, table, slot = 0) {
    const { sendOut } = await import('../generic/objects.js');
    sendOut(g, tableMessages(g?.ctx?.deviceId ?? 0x7f, Number(slot), table));
  },
  files: [{
    ext: '.syx', label: 'Blofeld wavetable (SysEx)',
    read(buf) {
      const list = tablesIn(split(buf instanceof Uint8Array ? buf : new Uint8Array(buf)));
      if (!list.length) throw new Error('No complete Blofeld wavetable in this file.');
      return list;
    },
    write: (table, { slot = 0 } = {}) => Uint8Array.from(tableMessages(0x7f, Number(slot), table).flat()),
  }],
});
