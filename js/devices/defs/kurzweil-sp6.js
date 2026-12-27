// Kurzweil SP6 (docs/devices/kurzweil-sp6.md): the Forte SE's code with its own sounds, eight knobs in place of sliders and four zones on its screen.
import { SP6 } from './kurzweil-sp6-names.js';
import { forteDef, changed, range, SE_TEXTS } from './kurzweil-forte-def.js';

/** The destinations this unit names otherwise than the Forte SE. */
const DESTINATIONS = [
  ...[[1, 'Vibrato Depth'], [12, 'Filter Freq'], [13, 'Filter Res'], [22, 'Attack'], [23, 'Release'], [28, 'Reverb Amount'], [29, 'Pad'], [71, 'Pad Volume'], [72, 'Pad Filter Freq']].map(([n, t]) => [n, `${t} (MIDI ${n})`]),
  ...[24, 25, 26, 27, 80, 81, 82, 86, 87, 89, 90].map((n) => [n, `MIDI ${n}`]),
];
const PEDALS = [['sw0', 'SW1a'], ['sw2', 'SW1b'], ['sw1', 'SW2a'], ['sw3', 'SW2b']];

export const unit = forteDef({
  UNIT: 'SP6', unitId: 'kurzweil-sp6', N: SP6, os: '1.52', model: [0x44, 3], identity: [3, 0, 0x34, 0x2e, 0x33, 0x36], zones: 8,
  algorithms: (a) => a < 149, gone: ['notes', 'more', 'name', 'gen', 'ctl', 'sw'], setupFamily: 'kurzweil-sp6-multi', /* its programs have other numbers than the Forte SE's */
  panel: {
    texts: { ...SE_TEXTS, 194: changed(194, DESTINATIONS, SE_TEXTS) },
    controls: {
      ctl: [['Pitch Wheel Up', 0], ['Pitch Wheel Down', 1], ['Mod Wheel', 2], ['Pressure', 3]],
      sliders: [['Filter 1', 14], ['Filter 2', 19], ['Attack', 20], ['Release', 21], ['FX 1', 15], ['FX 2', 16], ['Delay', 17], ['Reverb', 18], ...range(1, 4).map((n) => [`Knob V${n}`, 3 + n])],
      pedals: [['CC Pedal', 8]],
    },
    switches: {
      switches: [['Variation', 4], ['Arp', 3], ...range(1, 4).map((n) => [`Zone ${n}`, 7 + n])], pedals: [['SW1a', 5], ['SW1b', 17], ['SW2a', 6], ['SW2b', 7]], keys: range(0, 12).map((i) => [`Key ${i + 1}`, 18 + i]),
    },
    records: 5, exits: true, userType: false, sliders: 'Knobs',
    masterGone: /^(aux\dout|ingain|ingate|aux3\w*|display|select|lock|song|progtempo|cc1|press|multictl|pednoise)$/,
    globals(out, swap, own, count) {
      for (const key of ['trx', 'ttx']) swap(key, { options: count(['Off', 'System Real Time', 'MMC', 'All']) });
      for (const [key, label] of PEDALS) swap(key, { label: `${label} sends` });
      out.push(
        own('overrides', 'KB3', 'kb3trig', 0x573, 'KB3 Trigger', { choices: count(['Low', 'High']), help: 'Where a key of an organ program sounds: at the top of its way (High) or further down.' }),
        own('global', 'Panel', 'contrast', 0x74f, 'LCD Contrast', { n: 4, lo: -32, hi: 31 }),
      );
    },
  },
  unitSetup: [
    { name: 'Bank Mode', value: 'Ctl 0/32 or Ctl 32', where: 'Global, page 1', need: 'selecting programs above 127 from here.', required: true },
    { name: 'MIDI channel', value: 'the channel set here', where: 'the channel whose program you play', need: 'hearing edits at once.', required: true },
    { name: 'SysEx ID', value: 'the device ID set here', where: 'Global, page 1', need: 'everything this editor reads and sends.', more: 'Device ID 127 reaches the unit whatever its own is.' },
    { name: 'Multi mode', value: 'on', where: 'the Multi button', when: 'while you edit multis', need: 'hearing the multi edited here.' },
  ],
});
export default unit.def;
