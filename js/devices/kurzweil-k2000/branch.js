// The K2000's Branch Library: the generic page (generic/views/librarian.js) every other editor has, so dumps are
// recorded, kept, sent back and added to the Head Library the same way (the user, 2026-12-07: "The branch library
// shows as 'Library' -- K2000 should function as all other editors"). The K2000 has no definition (it is its own
// module), so this is the part of one the page reads: the dump requests, a complete dump, how messages are named,
// and how a dump goes back (each WRITE waits for the K2000's DACK / DNAK).
//
// Its objects reach the Head Library through core/mainlib/importers.js (K2000 WRITE messages: each program with its
// keymaps and soundblocks, as from a .krz file; sample audio goes by Sample Dump, not SysEx).

import { build, parse, isK2, MSG, FORM } from './protocol.js';
import { T, typeName, banksOf, validId } from './model/types.js';
import { MASTER } from './model/fwmodel.js';
import { describeK2 } from './decode.js';

/** The RAM object types a complete dump reads, in the order the K2000 needs them back (samples before keymaps
 *  before programs, so a program finds what it uses). */
export const RAM_TYPES = [
  [T.SOUNDBLOCK, 'RAM samples (headers; audio by Sample Dump)'],
  [T.KEYMAP, 'RAM keymaps'],
  [T.PROGRAM, 'RAM programs'],
  [T.SETUP, 'RAM setups'],
  [T.EFFECT, 'RAM effects'],
  [T.QABANK, 'RAM Quick Access banks'],
  [T.SONG, 'RAM songs'],
  [T.VELMAP, 'RAM velocity maps'],
  [T.PRESSMAP, 'RAM pressure maps'],
  [T.INTONATION, 'RAM intonation tables'],
];

const isWrite = (m) => isK2(m) && m[4] === MSG.WRITE;
// a bank read ends with ENDOFBANK: the step ends at once (no quiet wait) without recording it, so an empty bank
// records nothing. (A recording made by hand keeps it: it is not listed, sent back or imported.)
const bankStep = (type, label, bank = 127) => ({
  label,
  bytes: (ctx) => build.readBank(ctx.deviceId, type, bank, FORM.BITSTREAM, true),
  accept: isWrite,
  end: (m) => isK2(m) && m[4] === MSG.ENDOFBANK,
  timeout: 8000, quiet: 8000, seconds: 3,
  group: 'RAM objects', separate: true, // each type an entry of its own
});
/** The IDs bank `bank` of a type holds ("100-119"). */
const bankIds = (type, bank) => {
  const ids = Array.from({ length: 100 }, (_, i) => bank * 100 + i).filter((id) => validId(type, id));
  return `${ids[0]}-${ids.at(-1)}`;
};
/** A type's RAM objects: all banks at once, or bank by bank for the types with 8-bit IDs (types.js shortIds: for
 *  bank 127 the K2000 leaves out their objects below ID 56), those steps kept together as one entry. */
const typeSteps = (type, label) => banksOf(type).map((bank) => (bank === 127
  ? bankStep(type, label)
  : { ...bankStep(type, `${label} (IDs ${bankIds(type, bank)})`, bank), entry: label, seconds: 1 }));

export const K2_BRANCH = {
  describe: describeK2,
  // the Head Library reads the K2000's objects (WRITE messages) as programs, keymaps and samples
  recognise: isWrite,
  // an entry's contents: one item per object, by type, number and name (the ENDOFBANK that ended a bank read is left out)
  libraryItems: (msgs) => msgs.map((m, i) => [m, i]).filter(([m]) => isWrite(m)).map(([m, i]) => {
    const p = parse(Uint8Array.from(m));
    return { key: String(i), label: p ? `${typeName(p.type)} ${p.id}` : `Message ${i + 1}`, name: p?.objName || '', msgs: [m] };
  }),
  isRequest: (m) => isK2(m) && [MSG.DUMP, MSG.DIR, MSG.READ, MSG.READBANK, MSG.DIRBANK].includes(m[4]),
  requests: [
    { label: 'All RAM objects', bytes: (ctx) => build.readBank(ctx.deviceId, 0, 127, FORM.BITSTREAM, true) },
    ...RAM_TYPES.flatMap(([type, label]) => typeSteps(type, label)),
    { label: 'Master table', bytes: (ctx) => build.read(ctx.deviceId, MASTER.type, MASTER.id, FORM.BITSTREAM), accept: isWrite, expect: 1, timeout: 5000, seconds: 1, separate: false },
  ],
  // a complete dump: each RAM object type, then the master table (not "All RAM objects": it would read everything twice)
  fullDump: [...RAM_TYPES.flatMap(([type, label]) => typeSteps(type, label).map((s) => s.label)), 'Master table'],
  // sending back: only the objects go (an ENDOFBANK recorded with an older dump is not sent), each to the K2000's
  // own SysEx ID, the next one after the K2000 has answered it
  skipOnSend: (bytes) => (isK2(bytes) && !isWrite(bytes) ? 'not an object (a K2000 reply that ended a bank read)' : null),
  rewriteOnSend: (bytes, ctx) => (isWrite(bytes) && bytes[2] !== ctx.deviceId ? [Uint8Array.from([...bytes.slice(0, 2), ctx.deviceId, ...bytes.slice(3)])] : null),
  awaitOnSend: (bytes) => {
    if (!isWrite(bytes)) return null;
    const m = parse(Uint8Array.from(bytes));
    return {
      answer: (raw) => isK2(raw) && (raw[4] === MSG.DACK || raw[4] === MSG.DNAK) && parse(Uint8Array.from(raw))?.type === m?.type,
      ok: (raw) => raw[4] === MSG.DACK,
      timeout: 1500 + Math.ceil(bytes.length / 2), // about 3 bytes/ms on DIN MIDI, with the K2000's time to store it
    };
  },
};
