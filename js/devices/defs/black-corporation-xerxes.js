// Black Corporation Xerxes (OS 1.1.1): programs, live changes, microtuning. Messages and pages: black-corporation-kx.js; the controls:
// -xerxes-params.js; docs/devices/black-corporation-xerxes.md.

import { messages, definition, simulator } from './black-corporation-kx.js';
import * as P from './black-corporation-xerxes-params.js';
import { toCommon, fromCommon, FAMILY } from './black-corporation-xerxes-translate.js';

const M = messages(3);
/** [number in a message, name, may be written, controller 0's number]. The Vintage bank has no number in a message: only the panel and controller 0 reach it. */
const BANKS = [[0, 'Bank 1', true, 1], [1, 'Bank 2', true, 2], ...[3, 4, 5, 6, 7, 8, 9].map((n) => [n, `Bank ${n}`, true, n]), [2, 'Factory', false, 0]];

/** A made-up sound for a place, different everywhere. */
export function demoProgram(bank, number) {
  const d = P.initProgram(); const r = (k, lo, hi) => lo + ((number * (13 + 2 * k) + bank * 37 + k * 71) % (hi - lo + 1));
  d[24] = r(1, 40, 120); d[27] = r(2, 0, 80); d[11] = r(3, 64, 110); d[16] = r(4, 58, 72); d[28] = r(5, 60, 127); d[9] = r(6, 40, 127); d[22] = r(7, 30, 100); d[19] = r(8, 30, 100);
  d[12] = r(9, 0, 50); d[15] = r(10, 40, 110); d[25] = r(11, 40, 127); d[29] = r(12, 20, 90); d[6] = r(13, 30, 100); d[0] = r(14, 50, 110); d[17] = r(15, 0, 60);
  d[46] = number % 4; d[50] = (number + 1) % 4; d[45] = 1 + (number % 3); d[49] = 1 + ((number + 1) % 2); d[78] = (number + bank) % 4; d[79] = number % 5 ? 0 : 1 + (number % 3); d[82] = number % 6; d[83 + (number % 3)] = 1;
  return P.stored(d);
}

const editor = definition({
  id: 3, name: 'Xerxes', usb: /xerxes/i, family: FAMILY, M, banks: BANKS,
  params: P.PARAMS, sections: P.SECTIONS, layout: P.LAYOUT, groups: P.GROUPS, init: P.initProgram,
  live: P.sendParam, all: P.allControllers, place: P.stored, playing: false, answersBoth: false,
  taken: (p) => P.stored(p.data), follow: (d, n, v) => P.fromPanel(d, n, v), channelOf: P.channelOf,
  toCommon, fromCommon, exclude: (p) => p.section === 'settings' || p.section === 'own' || p.key === 'hold' || p.key === 'lfoShown',
  note: 'Changes play at once. The unit does not send the sound playing: open one from Programs, or start here.',
  unitSetup: [
    { name: 'cc receive', value: 'on', where: 'SETTINGS > MIDI', need: 'live changes.', more: 'Reading, storing and Play work without it.' },
    { name: 'channel', value: 'all', where: 'SETTINGS > MIDI', need: 'live changes of buttons.', more: 'The unit takes its buttons on channel 2, and only with channel at all.' },
    { name: 'cc', value: 'instant', where: 'SETTINGS > MIDI', need: 'live changes that play at once.', more: 'With pick up, a change waits until it passes the value in the unit.' },
  ],
  coverage: 'Edits every knob, button and setting of a program, the depths of the Individual mode and the microtuning. Reads the factory bank and the nine user banks over USB and stores the user banks. The Vintage bank cannot be read: the unit has no message for it. Checked with its own OS in an emulator, not on hardware.',
  simulate: simulator({ M, banks: BANKS, demo: demoProgram, version: [1, 1, 1], playing: false, controller: P.controller }),
});
export default editor;
export const _test = { ...editor._test, BANKS, M };
