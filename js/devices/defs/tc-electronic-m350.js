// TC Electronic M350: the 15 controllers of its manual (p. 31), both ways. fromDocs. See docs/devices/tc-electronic-m350.md.
import { openTable, fx, sw } from './cc-unknown.js';
import { effectUnit, effectTranslator, press } from './cc-effect-unit.js';

const EFFECTS = 'Dynamic, Studio, Triplets, Soft, Ping Pong and SlapBack Delay, Smooth and Vintage Phaser, Tremolo, Instrument Flanger, Lush and Smooth Chorus, De-Esser, Hard Comp, Comp, Off';
const REVERBS = 'TC Classic Hall, Cathedral, Vocal, Live Vocal, Hall Acoustic, Drum Ambience, Drum Room, Ambience, Living Room, Nearfield, Damped Room, Silver Plate, Gold Plate, Spring Vintage, Live Stage, Off';
const type = (what) => ({ def: null, generator: false, help: `The manual gives no value for each type. Try values and read the knob's list: ${what}` });
const way = { def: null, generator: false, help: 'The manual does not say which way it switches: try both' }, MIDDLE = { def: 64 };
export const ROWS = [
  fx('fx.type', 'all', 'Delay / Effects', 'Type', 50, type(EFFECTS)), sw('fx.off', 'all', 'Delay / Effects', 'Delay/Effects Off', 82, way),
  fx('timing', 'all', 'Delay / Effects', 'Timing', 16, { ...MIDDLE, help: 'Delays: 0.5 to 2 times the tapped tempo. De-Esser: amount. Comp: drive. Others: speed' }), fx('feedback', 'all', 'Delay / Effects', 'Feedback / depth', 17, { ...MIDDLE, help: 'Delays: feedback. De-Esser: frequency. Comp: ratio. Others: depth' }),
  fx('rev.type', 'all', 'Reverb', 'Type', 51, type(REVERBS)), sw('rev.off', 'all', 'Reverb', 'Reverb Off', 83, way),
  ...[['predelay', 'Pre delay', 18], ['decay', 'Decay', 19], ['color', 'Color', 20]].map(([k, l, c]) => fx(k, 'all', 'Reverb', l, c, { ...MIDDLE, help: 'The middle is the normal setting of the type' })),
  fx('in', 'all', 'Levels', 'In level', 12, { def: null, generator: false }), fx('mix', 'all', 'Levels', 'Mix', 13, MIDDLE), fx('balance', 'all', 'Levels', 'Effects balance', 14, { ...MIDDLE, help: 'The middle gives both engines in full. At each end only one of them is heard' }),
  sw('digital', 'all', 'Levels', 'Digital input', 15, { def: null, generator: false }), sw('bypass', 'all', 'Levels', 'Bypass', 81, { generator: false, help: 'With Dual Input routing it mutes the outputs' }),
];
const table = openTable(ROWS);
const DELAYS = /delay|echo/i, tr = effectTranslator({ id: 'tc-electronic-m350', table,
  out: (v) => ({ delay: { type: 'Delay / Effects', time: v('timing'), feedback: v('feedback'), level: v('mix') ?? 0.5 }, reverb: { type: 'Reverb', decay: v('decay'), level: v('mix') ?? 0.5 } }),
  take: (set, e) => { const done = []; if (e.delay && DELAYS.test(e.delay.type || 'delay')) { set('feedback', e.delay.feedback); set('mix', e.delay.level); done.push('delay'); } if (e.reverb) { set('decay', e.reverb.decay); set('mix', e.reverb.level); done.push('reverb'); } return done; } });

export default effectUnit({
  name: 'M350', table, follows: true, coverage: 'Every controller of the M350, live, and its 99 presets by number.',
  channel: { where: 'Hold PRESET ON/OFF for 2.5 seconds, then UP / DOWN' },
  object: { note: 'The Type settings are plain numbers: the manual does not say which value is which type.', choose: { count: 99, pad: 2, word: 'preset', text: 'The unit must be in Preset On mode.' }, ...tr },
  actions: [press(table, 'Tap tempo', 'Press it in time: each press is one tap', 80, [127])],
  midiNotes: ['MIDI clock sets the delay tempo.', 'To save all presets: hold PRESET ON/OFF for 2.5 seconds, then press LOAD, and record the dump in the SysEx Console.'],
  _test: { table },
});
