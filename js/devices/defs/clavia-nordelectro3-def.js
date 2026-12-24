// Clavia Nord Electro 3 (2009, OS 3.14; 61 and 73 keys), Electro 3 HP (2010, OS 3.16) and Electro 4 (2012, OS 1.22; D, SW73 and
// HP, `hp` is 'e4'): their 128 programs. Bytes:
// clavia-nordelectro3-data.js; controls: clavia-nordelectro3-params.js; the messages and the editor around them:
// clavia-nord-sysex.js, clavia-nord-def.js; evidence and hand-over: docs/devices/clavia-nordelectro3.md,
// docs/devices/clavia-nordelectro4.md.
import * as D from './clavia-nordelectro3-data.js';
import { paramsOf, LAYOUT, SECTIONS } from './clavia-nordelectro3-params.js';
import { translator } from './clavia-nordelectro3-translate.js';
import { simulator } from './clavia-nordelectro3-sim.js';
import { nordDef } from './clavia-nord-def.js';

export function electro3({ name, hp, os }) {
  const F = D.fieldsOf(hp), e4 = hp === 'e4', code = e4 ? D.MODEL.e4 : hp ? D.MODEL.hp : D.MODEL.e3, n = e4 ? 1 : 0;
  const [SYSTEM, MIDI] = hp ? ['PROGRAM 1 (SYSTEM)', 'PROGRAM 2 (MIDI)'] : ['PROG A (SYSTEM)', 'PROG B (MIDI)'];
  const change = 'then change it with SHIFT + {up} UP / {down} DOWN';
  return nordDef({
    name, os, code, count: D.COUNT, format: D.formatOf(code), bank: hp ? 4 : 2,
    placeOf: (n) => (hp ? `${(n >> 2) + 1}.${(n & 3) + 1}` : `${(n >> 1) + 1}.${'AB'[n & 1]}`),
    nameField: { length: 31 },
    data: { SIZE: D.SIZE, CHARS: D.CHARS, init: (n) => D.init(F, n), nameOf: D.nameOf, withName: D.withName, decode: D.decode, encodeEdit: D.encodeEdit, encodeStored: D.encodeStored },
    ccOf: (d, id) => (e4 && D.wholeProgram(id) ? null : D.ccOf(F, d, id)), toCc: (id, v) => D.toCc(F[id], v), applyController: (d, cc, v) => D.applyController(F, d, cc, v),
    params: paramsOf(F, hp), sections: SECTIONS, layout: LAYOUT, translate: translator(F, hp, e4 ? 'clavia-nordelectro4' : undefined), simulate: simulator(F, code, os),
    unitSetup: [
      ...(e4 ? [{ name: 'MIDI menu 2, MIDI Interface', value: 'U for USB, P for the MIDI sockets', where: `SHIFT + ${MIDI}, {up} UP, ${change}`, need: 'everything: the unit listens to one of the two.' }] : []),
      { name: `MIDI menu ${e4 ? 3 : 1}, Channel`, value: 'as on this page', where: `SHIFT + ${MIDI}, ${e4 ? '{up} UP twice, ' : ''}${change}`, need: 'live edits and Play.' },
      { name: `MIDI menu ${4 + n}, Control Change`, value: 'Sr or r', where: `SHIFT + ${MIDI}, then {up} UP ${e4 ? 'four' : 'three'} times`, need: 'live edits.' },
      { name: `MIDI menu ${5 + n}, Program Change`, value: 'Sr or r', where: `SHIFT + ${MIDI}, then {up} UP ${e4 ? 'five' : 'four'} times`, need: 'Play.' },
      { name: 'System menu 1, Memory Protect', value: 'OF', where: `SHIFT + ${SYSTEM}, ${change}`, need: 'storing.', more: 'The display shows Pro when a program was refused.' },
    ],
    usage: e4 ? 'USB or the MIDI sockets, as set in MIDI menu 2.' : 'Use the MIDI sockets: the USB port only loads pianos, samples and backups.',
    coverage: `Edits every value of a ${name} program live, for OS ${(os / 100).toFixed(2)}. Reads and stores all 128 programs. Pianos and samples are selected by type and number: the unit does not send their names. Not covered: the Live program${hp ? 's' : ''}; the ${e4 ? 'System, MIDI, B3 and Rotary' : 'System, MIDI and Sound'} menus. Checked with its own OS in an emulator, not on hardware.`,
  });
}
