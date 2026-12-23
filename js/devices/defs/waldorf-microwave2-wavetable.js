// The Microwave II / XT's user wavetables <-> the shared wavetable tools (def.wavetables, core/wavetable/hook.js).
//
// 32 user tables (097-128) share 250 user waves (1000-1249). Waves and tables are those of the Microwave 1
// (waldorf-halfwaves.js), so tables go from one to the other unchanged.

import { splitSysex } from '../../core/ui/dom.js';
import { M, ID, parse, positionsFrom, waveBytes, numberAt, NO_WAVE, isWave, POSITIONS, USER_WAVE, USER_WAVES, USER_TABLE, USER_TABLES } from './waldorf-microwave2-codec.js';
import { FRAME, toUnit, fromUnit } from './waldorf-halfwaves.js';

export const TABLES = Array.from({ length: USER_TABLES }, (_, i) => USER_TABLE + i);
export const tableName = (t) => `${String(t + 1).padStart(3, '0')} User #${t - USER_TABLE + 1}`;

const devOf = (g) => g?.ctx?.deviceId ?? 0x7f;
const ask = async (g, bytes, ok) => {
  const r = await g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => ok(parse(raw ?? _m)), timeout: 3000 });
  return parse(r.raw ?? r);
};
export const readList = async (g, t) => positionsFrom((await ask(g, M.tableReq(devOf(g), t), (m) => m?.id === ID.table && m.data[1] === t)).data.slice(2));
const readWave = async (g, n) => waveBytes((await ask(g, M.waveReq(devOf(g), n), (m) => m?.id === ID.wave && numberAt(m.data) === n)).data.slice(2));

/** The user waves no other table uses, those of table t's own list first. all: Map table -> 61 numbers. */
export function freeWaves(all, t) {
  const used = new Set();
  for (const [k, list] of all) if (k !== t) for (const n of list) used.add(n);
  const own = new Set(all.get(t) || []);
  const free = Array.from({ length: USER_WAVES }, (_, i) => USER_WAVE + i).filter((n) => !used.has(n));
  return [...free.filter((n) => own.has(n)), ...free.filter((n) => !own.has(n))];
}
/** The messages that write a table: its waves, then its positions. */
export const tableMessages = (dev, t, { list, waves }, numbers) => [...waves.map((w, i) => M.wave(dev, numbers[i], w)), M.table(dev, t, list.map((k) => (k === NO_WAVE ? NO_WAVE : numbers[k])))];

/** Every table with its waves in the messages. */
export function tablesIn(msgs) {
  const waves = new Map();
  const lists = new Map();
  for (const raw of msgs) {
    const m = parse(raw);
    if (m?.id === ID.wave) waves.set(numberAt(m.data), waveBytes(m.data.slice(2)));
    else if (m?.id === ID.table) lists.set(m.data[1], positionsFrom(m.data.slice(2)));
  }
  return [...lists].map(([t, list]) => fromUnit(list, waves, tableName(t))).filter(Boolean);
}

export const microwave2Wavetables = () => ({
  page: 'Wavetable tools',
  frameLength: FRAME, frames: { min: 1, max: POSITIONS }, depth: 8, float: false, rate: null, names: null,
  note: 'The 32 user wavetables (097-128) share 250 user waves.',
  help: 'Frames are spread over the 61 positions; the unit fills the ones between. Positions 61-63 are always triangle, square and sawtooth. A wave is half a cycle: the unit plays it back upside down for the other half, so shapes that do not allow this keep their harmonics but look different. Send first reads which waves the other tables use and writes only free ones.',
  slots: TABLES.map((t) => ({ id: t, label: tableName(t) })),
  toDevice: (table) => toUnit(table),
  fromDevice: (d) => fromUnit(d.list, new Map(d.waves.map((w, i) => [i, w])), 'Microwave table'),
  async read(g, slot = USER_TABLE) {
    const t = Number(slot);
    const list = await readList(g, t);
    const waves = new Map();
    for (const n of new Set(list)) if (isWave(n)) waves.set(n, await readWave(g, n));
    return fromUnit(list, waves, tableName(t));
  },
  async send(g, table, slot = USER_TABLE) {
    const t = Number(slot);
    const out = toUnit(table);
    const all = new Map();
    for (const k of TABLES) all.set(k, await readList(g, k)); // nothing is written when one of these is not answered
    const free = freeWaves(all, t);
    if (out.waves.length > free.length) throw new Error(`This table has ${out.waves.length} different waves; ${free.length} are not used by the other tables. Use fewer frames, or replace another table with a smaller one first.`);
    const { sendOut } = await import('../generic/objects.js');
    sendOut(g, tableMessages(devOf(g), t, out, free));
    g.loadedKeys?.delete('setup'); // the Wave positions page reads the new list
  },
  files: [{
    ext: '.syx', label: 'Microwave II / XT wavetable (SysEx)',
    read(buf) {
      const list = tablesIn(splitSysex(buf instanceof Uint8Array ? buf : new Uint8Array(buf)));
      if (!list.length) throw new Error('No Microwave II / XT wavetable with its waves in this file.');
      return list;
    },
    // a file cannot know the other tables: its waves are numbered from the first
    write: (table, { slot = USER_TABLE } = {}) => { const u = toUnit(table); return Uint8Array.from(tableMessages(0x7f, Number(slot), u, u.waves.map((_, i) => USER_WAVE + i)).flat()); },
  }],
});
