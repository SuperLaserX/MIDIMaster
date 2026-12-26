// Black Corporation Kijimi (OS 2.0.0): programs, live changes, microtuning. Messages and pages: black-corporation-kx.js; the controls:
// -kijimi-params.js; docs/devices/black-corporation-kijimi.md.

import { messages, definition, simulator, ask } from './black-corporation-kx.js';
import * as P from './black-corporation-kijimi-params.js';
import { toCommon, fromCommon, FAMILY } from './black-corporation-kijimi-translate.js';

const M = messages(2);
/** [number in a message, name, may be written, controller 0's number]. The unit numbers its banks in this order, not as its display counts them. */
const BANKS = [[0, 'Bank 1', true, 1], [3, 'Bank 2', true, 3], [4, 'Bank 3', true, 4], [5, 'Bank 4', true, 5], [6, 'Bank 5', true, 6], [7, 'Bank 6', true, 7], [8, 'Bank 7', true, 8], [9, 'Bank 8', true, 9], [1, 'Factory ps', false, 2], [2, 'Factory mj', false, 0], [10, 'Factory rd', false, 10]];
const OWN = new Set(BANKS.filter((b) => b[2]).map((b) => b[0]));

/** A made-up sound for a place, different everywhere. */
export function demoProgram(bank, number) {
  const d = P.initProgram();
  const r = (k, lo, hi) => lo + ((number * (13 + 2 * k) + bank * 37 + k * 71) % (hi - lo + 1));
  d[24] = r(1, 0, 110); d[27] = r(2, 0, 110); d[28] = r(3, 40, 127); d[29] = r(4, 58, 70); d[30] = r(5, 50, 120); d[34] = r(6, 0, 70); d[33] = r(7, 63, 110); d[25] = number % 3 ? 0 : 80;
  d[42] = r(8, 0, 40); d[43] = r(9, 40, 100); d[44] = r(10, 40, 127); d[45] = r(11, 30, 90); d[39] = r(12, 40, 100);
  d[17] = r(13, 40, 90); d[0] = r(14, 5, 60); d[48] = number % 6; d[98 + (number % 8)] = 2; d[1] = r(15, 0, 60); d[106 + ((number + 3) % 8)] = [2, 0, 3][number % 3];
  return P.stamped(d);
}

const editor = definition({
  id: 2, name: 'Kijimi', usb: /kijimi/i, family: FAMILY, M, banks: BANKS,
  params: P.PARAMS, sections: P.SECTIONS, layout: P.LAYOUT, groups: P.GROUPS, init: P.initProgram,
  live: P.sendParam, all: P.allControllers, place: P.stamped, playing: true, answersBoth: true,
  taken: (p) => (p.playing ? P.stamped(p.data) : P.modern(p.data, OWN.has(p.bank) ? 'user' : 'factory')),
  follow: (d, n, v) => P.controller(d, 0, n, v), channelOf: (ctx) => ctx?.channel ?? 0,
  toCommon, fromCommon, exclude: (p) => p.section === 'settings' || p.section === 'own',
  note: 'Changes play at once. Get from device reads the sound playing.',
  unitSetup: [
    { name: 'cc receive', value: 'on', where: 'SETTINGS > MIDI', need: 'live changes.', more: 'Reading, storing and Play work without it.' },
    { name: 'cc', value: 'instant', where: 'SETTINGS > MIDI', need: 'live changes that play at once.', more: 'With pick up, a change waits until it passes the value in the unit.' },
  ],
  coverage: 'Edits every knob, button and setting of a program, the LFOs of the Individual mode and the microtuning. Reads the sound playing and all eleven banks and stores the eight user banks. Checked with its own OS in an emulator, not on hardware.',
  simulate: simulator({ M, banks: BANKS, demo: demoProgram, version: [2, 0, 0], playing: true, storesInSelected: true, controller: P.controller }),
});

/** OS 1.x keeps its knobs in another form: this editor's programs would be wrong there. */
async function checkVersion(api) {
  const v = await ask(api.g, M.hello(), (raw) => { const m = M.parse(raw); return m?.command === 0x15 && m.data.length === 3 ? Array.from(m.data) : null; }, 1000);
  if (v[0] < 2) api.toast?.(`This Kijimi has OS ${v.join('.')}. Programs from this editor need OS 2.0.0.`, 'warn', 12000);
  return v;
}
export default { ...editor, connectTasks: [{ label: 'Reading the version', needs: 'reply', run: checkVersion }] };
export const _test = { ...editor._test, BANKS, M, checkVersion };
