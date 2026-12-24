// The Wave's user wavetables <-> the shared wavetable tools (def.wavetables, core/wavetable/hook.js).
//
// A user table (064-127) has a name of nine characters and 61 positions, each with a wave number or "none" (worked out by
// the unit between its neighbours). Waves are half cycles as on the Microwave 1 (waldorf-halfwaves.js): the 246 waves both
// have are the same bytes. 0-299 are fixed, 300-1299 are the user's, shared by all tables.
//
// The Wave does not send its user tables or most waves when asked (request 43 knows tables 0-7 only), so nobody can see from here
// which waves are in use. Each table therefore gets a block of 61 waves of its own: tables 064-079 use blocks 1-16, and
// 080-095, 096-111 and 112-127 the same blocks again. The slot's label names them.

import { splitSysex } from '../../core/ui/dom.js';
import { M, parse, POSITIONS, NO_WAVE, ROM_WAVES, FIRST_USER_TABLE, NAME_LENGTH, tableOf, waveBytes, waveNumber } from './waldorf-wave-codec.js';
import { USER_TABLES } from './waldorf-wave-params.js';
import { FRAME, toUnit, fromUnit } from './waldorf-halfwaves.js';

const BLOCKS = 16;
/** The first of the 61 waves table t is sent with. */
export const firstWave = (t) => ROM_WAVES + POSITIONS * ((t - FIRST_USER_TABLE) % BLOCKS);
export const tableSlot = (t) => `${String(t).padStart(3, '0')} (waves ${firstWave(t)}-${firstWave(t) + POSITIONS - 1})`;

/** The messages that write a table: its waves, then its name and positions. */
export function tableMessages(dev, t, name, { list, waves }) {
  const first = firstWave(t);
  return [...waves.map((w, i) => M.wave(dev, first + i, w)), M.table(dev, t, name, list.map((k) => (k === NO_WAVE ? NO_WAVE : first + k)))];
}

/** Every table in the messages whose waves are with it: {tables, without: how many lacked waves}. */
export function tablesIn(msgs) {
  const waves = new Map();
  const lists = [];
  for (const raw of msgs) {
    const m = parse(raw);
    if (m?.id === 0x02) waves.set(waveNumber(m.data), waveBytes(m.data));
    else if (m?.id === 0x03) lists.push(tableOf(m.data));
  }
  const tables = lists.map((t) => fromUnit(t.list, waves, t.name || `Wave ${t.table}`));
  return { tables: tables.filter(Boolean), without: tables.filter((t) => !t).length };
}

export function waveWavetables() {
  return {
    page: 'Wavetable tools',
    frameLength: FRAME, frames: { min: 1, max: POSITIONS }, depth: 8, float: false, rate: null,
    names: { length: NAME_LENGTH, chars: /[ -z]/ },
    note: 'User wavetables 064-127. Sending one replaces the table and the waves named with it. The Wave does not send tables when asked.',
    help: 'Tables 16 apart share the same 61 waves: sending 080 changes 064 too, if 064 was sent from here. To keep what is in the unit, dump it first: on the Wave, SysEx Transfer, Tables, Wavetable. Frames are spread over the 61 positions; the unit fills the ones between. Positions 61-63 are always triangle, square and sawtooth. A wave is half a cycle: the unit plays it back upside down for the other half, so shapes that do not allow this keep their harmonics but look different.',
    slots: USER_TABLES.map((t) => ({ id: t, label: tableSlot(t) })),
    toDevice: (table) => toUnit(table),
    fromDevice: (d) => fromUnit(d.list, new Map(d.waves.map((w, i) => [i, w])), 'Wave table'),
    async send(g, table, slot = FIRST_USER_TABLE) {
      const { sendOut } = await import('../generic/objects.js');
      sendOut(g, tableMessages(g?.ctx?.deviceId ?? 0x7f, Number(slot), table.name || 'User', toUnit(table)));
    },
    files: [{
      ext: '.syx', label: 'Wave wavetable (SysEx)',
      read(buf) {
        const { tables, without } = tablesIn(splitSysex(buf instanceof Uint8Array ? buf : new Uint8Array(buf)));
        if (!tables.length) throw new Error(without ? 'The wavetable in this file uses waves of the unit that are not in the file.' : 'No Wave wavetable in this file.');
        return tables;
      },
      write: (table, { slot = FIRST_USER_TABLE } = {}) => Uint8Array.from(tableMessages(0x7f, Number(slot), table.name || 'User', toUnit(table)).flat()),
    }],
  };
}
