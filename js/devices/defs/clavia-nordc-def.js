// Clavia Nord C1 (2007, OS 1.12) and Nord C2 (2009, OS 2.00): their 126 programs. Fields, controllers and messages:
// clavia-nordc-data.js; controls: clavia-nordc-params.js; the editor around them: clavia-nord-def.js; evidence and hand-over:
// docs/devices/clavia-nordc.md.
import * as D from './clavia-nordc-data.js';
import { organ } from './clavia-nordc-params.js';
import { translator } from './clavia-nordc-translate.js';
import { simulator } from './clavia-nordc-sim.js';
import { nordDef } from './clavia-nord-def.js';

export function nordC(k) {
  const two = k === 'c2', name = two ? 'Nord C2' : 'Nord C1', os = two ? 200 : 112, code = two ? D.C2 : D.C1, data = two ? D.DATA2 : D.DATA1;
  const { F, params, layout, sections } = organ(k), [UP, LOW, BASS] = two ? ['Swell', 'Great', 'Pedal'] : ['Upper', 'Lower', 'Bass'];
  const menu = `SHIFT + ${two ? 'LIVE 1' : 'LIVE1'} (MIDI)`, change = 'change it with SHIFT + {up} or {down}';
  const speed = (label, v) => ({ label: `Rotary ${label}`, title: `Sets the rotary speaker to ${label.toLowerCase()} now. The unit does not store the speed`, run: (api) => api.send([0xb0 | ((api.ctx?.channel ?? 0) & 15), 82, v]) });
  return nordDef({
    name, os, code, count: D.COUNT, format: D.FORMAT, placeOf: (n) => String(n + 1), channels: 3, data, sendMemory: false,
    ...(two ? {} : { wire: D.WIRE1, nameField: false, actions: [speed('Slow', 0), speed('Stop', 64), speed('Fast', 127)] }),
    ccOf: (d, id) => D.ccOf(F, d, id), toCc: (id, v) => (id === 'tempo' ? v : D.toCc(F[id], v)), ...(two ? { ccsOf: (id, v) => (id === 'rotary' ? D.speedCcs(v) : null) } : {}),
    applyController: (d, cc, v, ch) => D.applyController(F, d, cc, v, ch),
    params, sections, layout, translate: translator(k, F, data), simulate: simulator(k, F, data, code, os),
    unitSetup: [
      { name: `MIDI menu 1, ${UP} Channel`, value: 'as on this page', where: `${menu}, ${change}`, need: 'live edits and Play.' },
      { name: `MIDI menu 2 and 3, ${LOW} and ${BASS} Channel`, value: 'the next two channels', where: `${menu}, then {up} UP`, need: `live edits of the ${LOW.toLowerCase()} manual and the ${BASS.toLowerCase()} sound.`, more: 'As the unit has them at first: 1, 2 and 3.' },
      { name: `MIDI menu 5, ${two ? 'Control Change' : 'Continuous Controller mode'}`, value: 'Sr or r', where: `${menu}, then {up} UP four times`, need: 'live edits.' },
      { name: 'MIDI menu 6, Program Change', value: 'Sr or r', where: `${menu}, then {up} UP five times`, need: 'Play.' },
      { name: 'System menu 1, Memory Protect', value: 'Off', where: `SHIFT + PROG (SYSTEM), ${change}`, need: 'storing.', more: 'The display shows Pro when a program was refused.' },
    ],
    usage: 'Use the MIDI sockets.',
    coverage: `Edits every value of a ${name} program live, for OS ${(os / 100).toFixed(2)}. Reads and stores all 126 programs. ${two ? '' : 'Programs have no names: the lists show the organ and its drawbars. '}Not covered: Live 1 and 2 are not stored from here; the System, MIDI and Sound menus. Checked with its own OS in an emulator, not on hardware.`,
  });
}
