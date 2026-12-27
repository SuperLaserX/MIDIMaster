// Kurzweil Forte (docs/devices/kurzweil-forte.md): the PC4's pages but for its ribbon, knobs, pads and master effects, with the names that OS 4.12
// shows for its own sliders, switches and pedals.
import * as DATA from './kurzweil-pc4-data.js';
import { FORTE } from './kurzweil-forte-names.js';
import { forteDef, changed, range, START } from './kurzweil-forte-def.js';

const letters = [...'ABCDEFGHI'], CC = [[1, 'Mod Wheel'], [11, 'CC Pedal 1'], [12, 'Slider A'], [13, 'Slider B'], [22, 'Slider C'], [23, 'Slider D'], [24, 'Slider E'], [28, 'Slider I'], [29, 'Variation'], [64, 'Sw.Pedal 1'], [66, 'Sw.Pedal 2'], [67, 'Sw.Pedal 3'], [80, 'Zone 1 Switch'], [81, 'Zone 2 Switch'], [82, 'Zone 3 Switch'], [90, 'Switch 5']];
/** The names of MIDI controllers as sources of a function: [number, name]. */
const SOURCES = [...CC, [10, 'Pan'], [19, 'Ctl D'], [21, 'MIDI 21'], [41, 'Data+Press'], [69, 'Freeze'], [254, 'Slider I+Sw5'], [255, 'Sw.Pedal 3+ModWhl']];
const shorter = (k, n) => { const [lo, all] = DATA.TEXTS[k]; return [lo, all.split('|').slice(0, n).join('|')]; };
const GONE = /^(padmap|xposebtn|blink|digvol|stereo\d|inmono|proginfo|qadisplay|demo|export|fill|tmode|cc(stop|play|rec|start|back|fwd)|exp|hard|forcekb3|outpair\d+|sw3|mfx\.|eq\.|comp\.|oeq|ocomp)/;

/** The global settings as this unit starts with them: only bank 0 has a program for each category button. */
const starts = [
  ...START, [0x4f, 0, 240, 0], [0x7d, 1], ...range(1, 7).map((b) => [0x21b + 48 * b, ...Array(32).fill(0)]), ...range(0, 8).map((b) => [0x39b + 48 * b, ...Array(32).fill(0)]),
  [0x570, 1], [0x573, 1], [0x75c, 0], [0x77f, 0], [0x786, 0], [0x78a, 0], [0x78f, 5, 10, 0],
];

export const unit = forteDef({
  UNIT: 'Forte', unitId: 'kurzweil-forte', N: FORTE, os: '4.12', model: [0x41, 1], identity: [1, 0, 0x34, 0x2e, 0x34, 0x32], zones: 16,
  algorithms: (a) => a < 139 || a > 3000, gone: ['name'], start: starts, setupFamily: 'kurzweil-forte-multi' /* its programs have other numbers than the SE's */, kinds: ['ccseq', 'tuning'],
  panel: {
    texts: { ...DATA.TEXTS, 11: changed(11, SOURCES), 152: changed(152, SOURCES), 26: shorter(26, 45), 190: [0, 'List|Large|Favorites'], 199: shorter(199, 2) },
    controls: {
      ctl: [['Pitch Wheel Up', 0], ['Pitch Wheel Down', 1], ['Mod Wheel', 2], ['Pressure', 3]], sliders: letters.map((c, i) => [`Slider ${c}`, i < 4 ? 4 + i : 10 + i]), pedals: [['CC Pedal 1', 8], ['CC Pedal 2', 9]],
    },
    switches: {
      switches: [['Variation', 4], ...range(1, 4).map((n) => [`Zone ${n} Switch`, 7 + n]), ...range(1, 5).map((n) => [`Switch ${n}`, 11 + n])], pedals: range(1, 3).map((n) => [`Sw.Pedal ${n}`, 4 + n]), keys: range(0, 12).map((i) => [`Key ${i + 1}`, 18 + i]),
    },
    programGone: /^(pads\.|pad@)/, setupGone: /^(pads|ribbon|outpair|mfx\.|eq\.|comp\.)/, masterOnly: /./, masterGone: GONE, hidden: ['ribbon', 'knobs', 'pads', 'masterfx'], vel: true, records: 3, statuses: [1, 2], follows: true,
    unused: new Set([-2, 159, 164, 169, 179, ...range(184, 6)]),
    globals(out, swap, own, count) {
      swap('select', { options: [[1, 'Category Buttons'], [2, 'Enter Button']] });
      swap('zoneinfo', { label: 'Show Zone Info', options: count(['No', 'Yes']) });
      swap('showctls', { options: count(['No', 'Yes', 'Yes (incl. pedals)']) });
      swap('aux3mod', { label: 'Control', help: '', options: [[0, 'No real time control'], [1, 'Current channel']] });
      swap('ledmode', { label: 'LED Ladders' });
      for (const [i, key] of ['sw0', 'sw1', 'sw2'].entries()) swap(key, { label: `SW${i + 1} sends` });
      out.push(
        own('global', 'Outputs', 'stereo', 0x52, 'Audio Out S/M', { choices: [[0, 'Stereo'], [2, 'Auto']], after: (d, v) => { d.fill(v, 24 + 0x52, 24 + 0x56); } }),
        own('global', 'Keyboard', 'keyvelmap', 0x57a, 'Key Velocity Map', { choices: [[0, 'None'], [1, 'Flat']] }),
      );
    },
  },
  unitSetup: [
    { name: 'Bank Select', value: 'Ctl 0/32 or Ctl 32', where: 'Global, MIDI', need: 'selecting programs above 127 from here.', required: true },
    { name: 'MIDI channel', value: 'the channel set here', where: 'the channel whose program you play', need: 'hearing edits at once.', required: true },
    { name: 'SysEx ID', value: 'the device ID set here', where: 'Global, MIDI', need: 'everything this editor reads and sends.', more: 'Device ID 127 reaches the unit whatever its own is.' },
    { name: 'Multi mode', value: 'on', where: 'the Multi button', when: 'while you edit multis', need: 'hearing the multi edited here.' },
  ],
});
export default unit.def;
