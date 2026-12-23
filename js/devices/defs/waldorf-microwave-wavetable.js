// The Microwave's user wavetables <-> the shared wavetable tools (def.wavetables, core/wavetable/hook.js).
//
// A user table (I33-I44 in the unit, C45-C56 on the card) is a list of 61 positions, each with a wave number or "none"
// (worked out by the unit between its neighbours); the first and the last must have a wave. The 12 tables of a memory share
// its 61 user waves (246-306, on the card 307-367). A wave is 64 samples of 8 bits, 80h = 0: the first half of a cycle;
// the second half is the first one backwards and upside down (the unit's own sawtooth, position 63, falls from its top to
// the middle in those 64 samples), so a wave has sine harmonics only.

import { splitSysex } from '../../core/ui/dom.js';
import { M, parse, frame, word, POSITIONS, NO_WAVE, positionsFrom, waveBytes, waveNumber, wavesOf, splitAll } from './waldorf-microwave-codec.js';
import { FRAME, oddShare, toUnit, fromUnit } from './waldorf-halfwaves.js';

export { FRAME, cycleOf, halvesOf, spread, toUnit, fromUnit } from './waldorf-halfwaves.js';

/** The user tables: 32-43 and 44-55, with their waves. */
export const memoryOf = (t) => (t < 44 ? { name: 'unit', tables: 32, waves: 246 } : { name: 'card', tables: 44, waves: 307 });
export const USER_TABLES = Array.from({ length: 24 }, (_, i) => 32 + i);
export const userTableLabel = (t) => (t < 44 ? `User ${t - 31} (I${t + 1})` : `User ${t - 31} (C${t + 1}, card)`);

/** The waves of a memory the other tables do not use, those of table t's own list first. all: Map table -> 61 numbers. */
export function freeWaves(all, t) {
  const { waves: first } = memoryOf(t);
  const mine = Array.from({ length: 61 }, (_, i) => first + i);
  const used = new Set();
  for (const [k, list] of all) if (k !== t) for (const n of list) used.add(n);
  const own = new Set(all.get(t) || []);
  const free = mine.filter((n) => !used.has(n));
  return [...free.filter((n) => own.has(n)), ...free.filter((n) => !own.has(n))];
}
/** The messages that write a table: its waves, then its positions. */
export function tableMessages(dev, t, { list, waves }, numbers) {
  return [...waves.map((w, i) => M.wave(dev, numbers[i], w)), M.positions(dev, t, list.map((k) => (k === NO_WAVE ? NO_WAVE : numbers[k])))];
}

const devOf = (g) => g?.ctx?.deviceId ?? 0x7f;
const ask = async (g, bytes, ok) => {
  const r = await g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => ok(parse(raw ?? _m)), timeout: 3000 });
  return parse(r.raw ?? r);
};
// OS 1.25 has the same sizes but fewer values (sources, wavetables, glide) and takes no store, compare, recall or table
// change (63, 64, 70-75): it is not edited, rather than half
export const osState = { version: 0, client: null, watched: new WeakSet() };
/** The unit's OS as a number (200); an older one is refused. Asked once for a connection. */
export async function requireOs(g) {
  if (g.transport?.on && !osState.watched.has(g.transport)) { // another port: another unit, so ask again
    osState.watched.add(g.transport);
    g.transport.on('connection', () => { osState.version = 0; });
  }
  if (osState.client !== g.client || osState.version < 200) {
    osState.version = Number(String.fromCharCode(...(await ask(g, M.request(devOf(g), 0x00), (m) => m?.id === 0x40)).data.slice(0, 4)));
    osState.client = g.client;
  }
  oldOs();
}
export const isOld = () => osState.version > 0 && osState.version < 200;
export function oldOs() {
  const v = osState.version;
  if (isOld()) throw new Error(`This Microwave has OS ${(v / 100).toFixed(2)}. The editor needs OS 2.0: older ones do not store over MIDI and know fewer values.`);
}
const readList = async (g, t) => positionsFrom((await ask(g, M.request(devOf(g), 0x05, t), (m) => m?.id === 0x45 && m.data[0] === t)).data.slice(1));

/** Every table in the messages (45 with 44, 53, 54), named by its place. */
function tablesIn(msgs) {
  const waves = new Map();
  const lists = new Map();
  const add = (raw) => {
    const m = parse(raw);
    if (m?.id === 0x44) waves.set(waveNumber(m.data), waveBytes(m.data.slice(4)));
    else if (m?.id === 0x45) lists.set(m.data[0], positionsFrom(m.data.slice(1)));
    else if (m?.id === 0x53) { const u = wavesOf(raw); u.positions.forEach((l, i) => lists.set(32 + i, l)); u.waves.forEach((w, i) => waves.set(246 + i, w)); }
    else if (m?.id === 0x54) splitAll(raw).forEach(add);
  };
  msgs.forEach(add);
  return [...lists].map(([t, list]) => fromUnit(list, waves, userTableLabel(t))).filter(Boolean);
}

export function microwaveWavetables() {
  return {
    page: 'Wavetable tools',
    frameLength: FRAME, frames: { min: 1, max: POSITIONS }, depth: 8, float: false, rate: null, names: null,
    note: 'User wavetables 1-12 in the unit (I33-I44) share 61 waves; 13-24 (C45-C56) are on the card, with 61 more.',
    help: 'Frames are spread over the 61 positions; the unit fills the ones between. Positions 61-63 are always triangle, square and sawtooth. A wave is half a cycle: the unit plays it back upside down for the other half, so shapes that do not allow this keep their harmonics but look different. Send first reads which waves the other tables use and writes only free ones.',
    slots: USER_TABLES.map((t) => ({ id: t, label: userTableLabel(t) })),
    toDevice: (table) => toUnit(table),
    fromDevice: (d) => fromUnit(d.list, new Map(d.waves.map((w, i) => [i, w])), 'Microwave table'),
    async read(g, slot = 32) {
      await requireOs(g);
      const t = Number(slot);
      const list = await readList(g, t);
      const waves = new Map();
      for (const n of new Set(list)) if (n !== NO_WAVE) waves.set(n, waveBytes((await ask(g, M.request(devOf(g), 0x04, ...word(n)), (m) => m?.id === 0x44 && waveNumber(m.data) === n)).data.slice(4)));
      return fromUnit(list, waves, userTableLabel(t));
    },
    async send(g, table, slot = 32) {
      await requireOs(g);
      const t = Number(slot);
      const out = toUnit(table);
      const all = new Map();
      for (const k of USER_TABLES) all.set(k, await readList(g, k)); // nothing is written when one of these is not answered
      const free = freeWaves(all, t);
      if (out.waves.length > free.length) {
        throw new Error(`This table has ${out.waves.length} different waves; the ${memoryOf(t).name} has ${free.length} the other tables do not use. Use fewer frames, or replace another table with a smaller one first.`);
      }
      const { sendOut } = await import('../generic/objects.js');
      sendOut(g, tableMessages(devOf(g), t, out, free));
      g.loadedKeys?.delete('setup'); // the Wave positions page reads the new list
    },
    files: [{
      ext: '.syx', label: 'Microwave wavetable (SysEx)',
      read(buf) {
        const list = tablesIn(splitSysex(buf instanceof Uint8Array ? buf : new Uint8Array(buf)));
        if (!list.length) throw new Error('No Microwave wavetable with its waves in this file.');
        return list;
      },
      // a file cannot know the other tables: its waves are numbered from the memory's first
      write: (table, { slot = 32 } = {}) => { const t = Number(slot); const { waves: first } = memoryOf(t); const u = toUnit(table); return Uint8Array.from(tableMessages(0x7f, t, u, u.waves.map((_, i) => first + i)).flat()); },
    }],
  };
}
export const _test = { tablesIn, oddShare, frame };
