// The Alesis effects units booted in the 8031 emulator (board.mjs, units.mjs): each unit's own firmware from reset with
// its RAM empty (the firmware initialises it as after a factory reset), run to its main loop and saved, so every check
// starts from the same unit. exchange() (board.mjs) plays MIDI bytes into the serial port at MIDI speed and returns
// what the unit sends back.
import { Board } from './board.mjs';
import { UNITS, image, present } from './units.mjs';

export { UNITS, present };
export { exchange, messages } from './board.mjs';

const snapshots = new Map();

function save(b) {
  const c = b.cpu;
  return {
    iram: c.iram.slice(), sfr: c.sfr.slice(), pc: c.pc, cycles: c.cycles, levels: c.levels.slice(),
    xram: b.xram.slice(), unit: structuredClone(b.unit.save ? b.unit.save(b) : {}),
  };
}
function restore(b, s) {
  const c = b.cpu;
  c.iram.set(s.iram); c.sfr.set(s.sfr); c.pc = s.pc; c.cycles = s.cycles; c.levels = s.levels.slice();
  c.rxQueue = []; c.tx = []; c.txDue = -1; c.rxNext = 0; c.skipIrq = false;
  b.xram.set(s.xram);
  b.unit.load?.(b, structuredClone(s.unit));
}

/** A fresh unit of `key` at its main loop, as a cold start (RAM initialised by the firmware) leaves it. */
export function unit(key) {
  const u = UNITS[key];
  const b = new Board(image(key), u);
  if (!snapshots.has(key)) {
    if (!b.run(u.bootCycles ?? 40e6, (c) => c.pc === u.mainLoop)) throw new Error(`${u.name}: the main loop ${u.mainLoop.toString(16)} was not reached`);
    b.run(u.settle ?? 2e6);
    if (u.setup) { u.setup(b); b.run(u.settle ?? 2e6); }
    snapshots.set(key, save(b));
  }
  restore(b, snapshots.get(key));
  b.key = key;
  return b;
}
