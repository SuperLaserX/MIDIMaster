// Boss GT-001 guitar effects processor (desktop unit): the GT-100's patches and settings from its OS 1.10, with a microphone input
// and without the GT-100's own pedals, phrase loop, send/return and amp control (docs/devices/boss-gt001.md).

import * as GT100 from './boss-gt100-data.js';
import { gt100Params } from './boss-gt100-params.js';
import { gt100Translator } from './boss-gt100-translate.js';
import { gt100Editor } from './boss-gt100-kit.js';

const TOP = 128 ** 3, USERS = 200, PRESETS = 200, SYSTEM_SIZE = 0x1a4;
export const patchName = (v) => `${v < USERS ? 'U' : 'P'}${String((v % USERS) + 1).padStart(3, '0')}`;
const system = [{ address: 0, size: SYSTEM_SIZE, offset: 0 }, { address: 2 * 128 * 128, size: 0x480, offset: SYSTEM_SIZE }];

// the GT-100's tables with the differences of the GT-001's own: SUB CTL1 and 2 are its only pedal switches, called CTL1 and CTL2
const D = JSON.parse(JSON.stringify(GT100).replace(/SUB CTL([12])/g, 'CTL$1'));
D.REFUSED = [43, 44, 74, 75, 574, 575, 576, 577, 578, 625, 626, 627, 628, 629, 640, 641];
D.SYSTEM = D.SYSTEM.map(([k, t, rows]) => [k, t, rows.filter((r) => r[0] < SYSTEM_SIZE)]);
D.MIDI = D.MIDI.map(([k, t, rows]) => [k, t, rows.filter((r) => r[0] !== 14)]);
const text = (...names) => D.LISTS.push(names.join('|')) - 1, set = (list, key, defaults) => { for (const [at, v] of defaults) list.find(([k]) => k === key)[2].find((r) => r[0] === at)[4] = v; };
set(D.BLOCKS, 'out', [[0x10, 7]]); set(D.BLOCKS, 'sc1', [[0x3f0, 6]]); set(D.BLOCKS, 'sc2', [[0x400, 9]]); set(D.BLOCKS, 'cho', [[0x301, 1]]);
const returns = D.BLOCKS.find(([k]) => k === 'sr'); returns[2] = returns[2].filter((r) => r[0] !== 0x359); returns[2][0][3] = 0;
for (const [label, to, by] of [['Source', 72, 5], ['Internal pedal trigger', 72, 8]]) { const r = D.ASSIGN.find((x) => x[5] === label); r[3] = to; r[4] = by; }
set(D.SYSTEM, 'tun', [[0x21, 1]]); set(D.SYSTEM, 'io', [[0x70, 7]]); set(D.SYSTEM, 'sc1', [[0x168, 6]]); set(D.SYSTEM, 'sc2', [[0x16c, 9]]); set(D.SYSTEM, 'knob', [[0x150, 58], [0x152, 10], [0x154, 19], [0x156, 55]]);
D.SYSTEM.push(['mic', 'Input', [[0x7d, 1, 0, 1, 0, 'Input', text('GUITAR', 'MIC')], [0x7a, 1, 0, 21, 1, 'Mic level', text('MUTE', '0dB', '{+1~20}dB')], [0x7b, 1, 0, 2, 0, 'Mic gain', text('0dB', '+12dB', '+24dB')], [0x7c, 1, 0, 1, 0, 'Phantom power', text('OFF', 'ON')]]]);

const PEDALS = [2, 3, 4, 5, 20, 21, 23, 34, 35, 36]; // functions that the GT-001 replaces by another: phrase loop, send/return, amp control, manual mode, banks
export const P = gt100Params(D, {
  model: [0, 0, 0, 6], live: 0x60 * TOP, size: 0x83c, system, users: USERS, presets: PRESETS, patchName, chainAt: 0x3a0, nameSize: 16,
  chainShown: GT100.CHAIN.map((_l, i) => i).filter((i) => GT100.CHAIN[i] !== 'SEND/RETURN'),
  spare: [[0x321, 24], [0x813, 50], [0x822, 50]], systemSpare: [],
  hide: /^(sr|amp|man|ctl|esw|sex)_|^asc_(phrase_loop|accel)/, hideSystem: /^(loop|ctl|esw|sex)_|^play_(current|pedal)|^pref_(accel|exp_switch|sub_exp)|^send_(phrase|accel|exp_pedal_switch|sub_exp)|^midi_midi_in|^knob_knob_[5-8]/,
  refused: [[/^(sc[12]|ctl|esw)_function$/, PEDALS], [/^as\d_source$/, [1, 2, 3, 4]], [/^as\d_internal_pedal_trigger$/, [4, 5, 6, 7]], [/^knob_/, [59, 60]]],
});
P.SYSTEM_SECTIONS.find((s) => s.key === 'tuner').label = 'Tuner, metronome'; // no phrase loop
export const T = gt100Translator(P, D, { family: 'boss-gt100', model: 'GT-001' });
const { def, _test } = gt100Editor({
  id: 'gt001', name: 'GT-001', D, P, T, users: USERS, presets: PRESETS, patchName, live: 0x60 * TOP, userAt: 0x10 * TOP, presetAt: 0x20 * TOP, system, identity: { family: [6, 3], model: [0, 0] },
  demo: [
    ['INIT PATCH', () => {}], ['CLEAN CHORUS', (put, on) => { on('comp', 'cho', 'rev'); put('pre_a_type', 8); }], ['BIG LEAD', (put, on) => { on('od', 'dly', 'rev'); put('pre_a_type', 16); }],
    ['TWO AMPS', (put, on) => { on('rev'); put('div_mode', 1); put('pre_a_type', 13); put('pre_b_type', 20); put('mix_mode', 1); }], ['PHASE IT', (put, on) => { on('fx1'); put('fx1_type', 19); }], ['HARMONY', (put, on) => { on('fx2', 'od'); put('fx2_type', 16); }], ['TERA PAD', (put, on) => { on('fx2', 'rev'); put('fx2_type', 33); }],
  ],
  more: {
    keyboard: false,
    unitSetup: [{ name: 'USB', value: 'The GT-001 on the computer with its driver', where: 'USB port', need: 'every message of this editor: the unit has no MIDI sockets.', required: true }],
    coverage: 'Edits every setting the GT-001 (OS 1.10) uses: patches with the preamps, all effects and their chain, pedals, assigns and setting names, the system settings with the microphone input, system preamps and the program map. Reads the presets. Checked with its own OS in an emulator, not on hardware.',
  },
});
export default def;
export { _test, D };
