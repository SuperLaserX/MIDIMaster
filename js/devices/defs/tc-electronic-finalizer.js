// TC Electronic Finalizer (Finalizer, Plus, 96K): the 95 controllers of its manual (p. 46), both ways. fromDocs. See docs/devices/tc-electronic-finalizer.md.
import { openTable, fx } from './cc-unknown.js';
import { effectUnit, effectTranslator } from './cc-effect-unit.js';

const SECTIONS = [{ key: 'insert', label: 'Inserts' }, { key: 'eq', label: 'Equalizer' }, { key: 'exp', label: 'Expander' }, { key: 'comp', label: 'Compressor' }, { key: 'lim', label: 'Limiter' }, { key: 'dyn', label: 'All dynamics' }, { key: 'io', label: 'In and out' }];
const BANDS = ['Low', 'Mid', 'High'], U = { def: null }, own = { def: null, generator: false }, inserts = 'None, Digital Radiance, Stereo Adjust, Dynamic EQ, Parametric EQ, External Insert, MS Encoding / Decoding, Spectral Stereo Image (96K)';
/** The manual gives the numbers of the controllers, but not what a value from 0 to 127 means: the help tells the range that the unit shows. */
const row = (section, group, label, cc, help, more = U) => fx(`c${cc}`, section, group, label, cc, { ...more, help });
const list = (what) => `The manual gives no number for each choice. Try values and read the display: ${what}`;
/** The controllers of a dynamics block: one after the other for each band, the bands 13 apart. */
const bands = (section, first, settings) => BANDS.flatMap((b, i) => settings.map(([label, step, help]) => row(section, `${b} band`, label, first + step + 13 * i, help)));

export const ROWS = [
  row('insert', 'Insert types', 'Insert 1', 29, list(inserts), own), row('insert', 'Insert types', 'Insert 2', 26, list(inserts), own),
  row('insert', 'Digital Radiance', 'Drive', 95, 'Second harmonic distortion: 0 to 10 on the display'), row('insert', 'Digital Radiance', 'Curve', 96, 'Changes the colour of the added harmonics. Plus and minus differ on speech and percussion'),
  row('insert', 'Stereo Adjust', 'Width', 97, 'Mono to wide. On the unit the middle is normal'), row('insert', 'Stereo Adjust', 'Left / right', 98, 'Balance of the two sides'),
  row('insert', 'Dynamic EQ', 'Threshold', 99, 'Above this level the band is turned down'), row('insert', 'Dynamic EQ', 'Ratio', 100, 'How much it is turned down'), row('insert', 'Dynamic EQ', 'Attack', 101, 'How fast it starts'), row('insert', 'Dynamic EQ', 'Release', 102, 'How fast it ends'), row('insert', 'Dynamic EQ', 'Frequency', 103, 'Where it works'), row('insert', 'Dynamic EQ', 'Curve', 104, list('bell or shelf')),
  ...[['Low shelf', 32], ['Band 1', 35], ['Band 2', 38], ['Band 3', 41], ['High shelf', 44]].flatMap(([group, cc], i) => { const shelf = i === 0 || i === 4; return [row('eq', group, 'Frequency', cc, i === 0 ? '20 Hz to 5 kHz on the display' : i === 4 ? '500 Hz to 20 kHz on the display' : '20 Hz to 20 kHz on the display'), row('eq', group, shelf ? 'Slope' : 'Bandwidth', cc + 1, shelf ? list('3, 6, 9 or 12 dB per octave') : '0.1 to 4 octaves on the display'), row('eq', group, 'Gain', cc + 2, '-12 to +12 dB on the display')]; }),
  row('eq', 'All bands', 'Gain', 47, '-12 to +12 dB on the display'),
  ...bands('exp', 57, [['Threshold', 0, 'Below this level the band gets quieter'], ['Ratio', 1, 'How much quieter'], ['Attack', 2, 'How fast the sound comes back'], ['Release', 3, 'How fast it gets quieter']]), row('exp', 'All bands', 'Range', 94, 'The most that the expander takes away'),
  ...bands('comp', 48, [['Threshold', 0, 'Above this level the band is compressed'], ['Ratio', 1, 'How much it is compressed'], ['Attack', 2, 'How fast it starts'], ['Release', 3, 'How fast it ends'], ['Level', 4, 'Level of the band after the compressor']]), row('comp', 'All bands', 'Crest', 90, 'Low: follows peaks. High: follows the average level'), row('comp', 'All bands', 'Out level', 91, 'Level after compressor and limiter'),
  ...bands('lim', 53, [['Threshold', 0, 'The band does not get louder than this'], ['Ratio', 1, 'The manual lists it, but the display has no such setting'], ['Attack', 2, 'How fast it starts'], ['Release', 3, 'How fast it ends']]), row('lim', 'All bands', 'Soft clip', 89, 'Higher: softer clipping of what still goes over'), row('lim', 'All bands', 'Ceiling', 92, 'The highest digital level at the output, in steps of 0.01 dB'),
  row('dyn', 'Crossover', 'Low to mid', 87, 'For expander, compressor and limiter. Keep it below the other one'), row('dyn', 'Crossover', 'Mid to high', 88, 'For expander, compressor and limiter. Keep it above the other one'), row('dyn', 'Look ahead', 'Delay', 93, 'Delays the sound so that the dynamics react in time'),
  row('dyn', 'Normalizer', 'Gain', 30, 'Up to +18 dB on the display. Loud: turn your speakers down first', own), row('dyn', 'Normalizer', 'Clip', 31, list('soft or hard clipping')),
  row('io', 'Input', 'Left', 10, 'Input level: -6 to +26 dB on the display', own), row('io', 'Input', 'Right', 11, 'Input level: -6 to +26 dB on the display', own), row('io', 'Input', 'Balance', 16, 'Fine balance: up to 3 dB less on one side', own), row('io', 'Input', 'Low cut', 22, 'Takes away the lowest frequencies'),
  row('io', 'Input', 'Source', 14, list('analog or one of the digital inputs. A source without a signal mutes the unit'), own), row('io', 'Input', 'Clock', 15, list('internal rates or an external clock. A wrong clock mutes the unit'), own),
  row('io', 'Output', 'Analog gain', 18, 'Down to -26 dB on the display', own), row('io', 'Output', 'Dither', 17, list('8 to 24 bits'), own), row('io', 'Output', 'Digital format', 23, list('professional, consumer or as received'), own), row('io', 'Output', 'Digital copy', 24, list('no copies, one copy or any number'), own), row('io', 'Output', 'Bypass', 21, list('off or on'), own),
  row('io', 'External insert', 'In', 12, 'Level that comes back from the external unit', own), row('io', 'External insert', 'Out', 13, 'Level to the external unit', own),
  row('io', 'Fade', 'Level', 27, 'Fades the output by hand', own), row('io', 'Fade', 'Start', 28, list('fade up or down. It starts at once'), own), row('io', 'Fade', 'Curve', 19, list('the shape of the fade'), own), row('io', 'Fade', 'Time', 20, 'Up to 60 seconds on the display', own),
  row('io', 'Blocks', 'On / off', 25, 'Switches blocks on and off. The manual does not say how the value counts them', own),
];
const table = openTable(ROWS);
/** Only what has a plain meaning on a 0-127 scale: ratio, attack and release of the mid band, the drive of the Digital Radiance. */
const tr = effectTranslator({ id: 'tc-electronic-finalizer', table, plain: table.init,
  out: (v) => ({ ...(v('c62') === undefined ? {} : { dynamics: { type: 'compressor', level: 1, stages: [{ type: 'compressor', amount: v('c62'), attack: v('c63'), release: v('c64') }] } }), ...(v('c95') === undefined ? {} : { distortion: { type: 'Digital Radiance', drive: v('c95'), level: 1 } }) }),
  take: (set, e) => {
    const done = [], dyn = e.dynamics ?? e.compressor, s = dyn && ((dyn.stages ?? [dyn]).find((x) => /comp|limit/i.test(x?.type ?? 'compressor')));
    if (s) { for (const cc of [49, 62, 75]) set(`c${cc}`, s.amount ?? s.ratio); for (const cc of [50, 63, 76]) set(`c${cc}`, s.attack); for (const cc of [51, 64, 77]) set(`c${cc}`, s.release); done.push(e.dynamics ? 'dynamics' : 'compressor'); }
    if (e.distortion && /radiance|tape|tube|satur|warm/i.test(e.distortion.type ?? '')) { set('c95', e.distortion.drive); done.push('distortion'); } return done;
  } });

export default effectUnit({
  name: 'Finalizer', table, follows: true, keyboard: false, coverage: 'Every controller of the Finalizer, Finalizer Plus and Finalizer 96K, live, and its presets by number. The manual does not say what a value from 0 to 127 means, so the numbers are plain and the help tells what the display shows.',
  channel: { where: 'UTILITY > MIDI In > Channel' },
  setup: [{ name: 'MIDI In, Controllers', value: 'On', where: 'UTILITY > MIDI In', need: 'everything.', required: true }, { name: 'MIDI Out, Controllers', value: 'On, on the same channel', where: 'UTILITY > MIDI Out', need: 'a page that follows the unit.' }, { name: 'MIDI In, Prg. Offset', value: '0', where: 'UTILITY > MIDI In', need: 'the right preset numbers.' }],
  object: { sections: SECTIONS, plainAction: false, note: 'The numbers from 0 to 127 are not dB or ms: read the display of the unit.', choose: { count: 128, word: 'preset', text: 'Program Bank on the unit (UTILITY > MIDI In) gives the bank: RAM is yours, ROM is the factory.' }, ...tr },
  midiNotes: ['Controllers 10 to 104, received and sent on the MIDI channel. Program changes recall the 128 RAM presets, or the ROM presets.', 'To save all RAM presets: UTILITY > Mem > MIDI, then OK, and record the dump in the SysEx Console.', 'To load them again: UTILITY > MIDI > Mem, then OK, and send the dump. This replaces all RAM presets.'],
  _test: { table },
});
