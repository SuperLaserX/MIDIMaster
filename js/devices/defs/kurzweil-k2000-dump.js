// What the K2000 is asked for as a whole: its RAM objects by type, and the Master table. One entry a type: a dump goes back type by
// type, in the order the unit needs them (samples before keymaps before programs).

import { build, isK2, MSG, FORM } from './kurzweil-k2000-protocol.js';
import { T, MASTER, banksOf, validId } from './kurzweil-k2000-types.js';

/** The RAM object types, in the order they go back. */
export const RAM_TYPES = [
  [T.SOUNDBLOCK, 'RAM samples (headers; audio by Sample Dump)'], [T.KEYMAP, 'RAM keymaps'], [T.PROGRAM, 'RAM programs'], [T.SETUP, 'RAM setups'], [T.EFFECT, 'RAM effects'],
  [T.QABANK, 'RAM Quick Access banks'], [T.SONG, 'RAM songs'], [T.VELMAP, 'RAM velocity maps'], [T.PRESSMAP, 'RAM pressure maps'], [T.INTONATION, 'RAM intonation tables'],
];
const isWrite = (m) => isK2(m) && m[4] === MSG.WRITE, dev = (ctx) => (ctx?.deviceId ?? 0) & 127;
// a bank ends with ENDOFBANK: the step ends there and does not record it, so an empty bank records nothing
const bankStep = (type, label, bank = 127) => ({
  label, entry: label, bytes: (ctx) => build.readBank(dev(ctx), type, bank, FORM.BITSTREAM, true), accept: isWrite, end: (m) => isK2(m) && m[4] === MSG.ENDOFBANK, silentOk: true,
  timeout: 8000, quiet: 8000, seconds: 3, group: 'RAM objects', separate: true,
});
const bankIds = (type, bank) => { const ids = Array.from({ length: 100 }, (_, i) => bank * 100 + i).filter((id) => validId(type, id)); return `${ids[0]}-${ids.at(-1)}`; };
/** All banks at once, or bank by bank for the types with 8-bit IDs: asked for all banks, the unit leaves out those below 8-bit ID 56. */
const typeSteps = (type, label) => banksOf(type).map((bank) => (bank === 127 ? bankStep(type, label) : { ...bankStep(type, `${label} (IDs ${bankIds(type, bank)})`, bank), entry: label, seconds: 1 }));
const TYPES = RAM_TYPES.flatMap(([type, label]) => typeSteps(type, label));
const master = { label: 'Master table', bytes: (ctx) => build.read(dev(ctx), MASTER.type, MASTER.id, FORM.BITSTREAM), accept: isWrite, expect: 1, timeout: 5000, seconds: 1, separate: false };

export const requests = [{ label: 'All RAM objects', bytes: (ctx) => build.readBank(dev(ctx), 0, 127, FORM.BITSTREAM, true) }, ...TYPES, master];
export const fullDump = [...TYPES, master].map((s) => s.label);
