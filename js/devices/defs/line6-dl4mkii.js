// Line 6 DL4 MkII: controllers and program changes only, from its own program 1.10 (docs/devices/line6-dl4mkii.md).
// The unit answers "who are you?" but sends no controllers and no settings.
import { openTable, fx } from './cc-unknown.js';
import { effectTranslator, press } from './cc-effect-unit.js';

const list = (a) => a.map((x, i) => [i, x]);
export const DELAYS = list(['Vintage Digital', 'Crisscross', 'Euclidean', 'Dual Delay', 'Pitch Echo', 'ADT', 'Ducked', 'Harmony', 'Heliosphere', 'Transistor', 'Cosmos', 'Multi Pass', 'Adriatic', 'Elephant Man', 'Glitch',
  'Digital', 'Digital W/Mod', 'Echo Platter', 'Stereo', 'Ping Pong', 'Reverse', 'Dynamic', 'Auto-Vol', 'Tube Echo', 'Tape Echo', 'Multi-Head', 'Sweep Echo', 'Analog Echo', 'Analog W/Mod', 'Lo Res']);
export const REVERBS = list(['Room', 'Searchlights', 'Particle', 'Double Tank', 'Octo', 'Tile', 'Ducking', 'Plateaux', 'Cave', 'Plate', 'Ganymede', 'Chamber', 'Hot Springs', 'Hall', 'Glitz', 'Off']);
const ROUTING = list(['Reverb into delay', 'Parallel', 'Delay into reverb']);
const D = 'Delay', R = 'Reverb', MODE = 'The unit ignores this in looper mode', pick = (options, help) => ({ options, def: 0, help });

export const ROWS = [
  fx('d.type', 'all', D, 'Model', 1, { ...pick(DELAYS, `Models 1 to 15 are the MkII delays, 16 to 30 the DL4 delays. ${MODE}`), def: 15 }),
  fx('d.time', 'all', D, 'Time', 11, { def: 64, help: 'Sets a free time. MIDI clock takes its place while it runs' }),
  fx('d.note', 'all', D, 'Note value', 12, { options: Array.from({ length: 9 }, (_, i) => [i, `Step ${i + 1}`]), def: null, generator: false, help: 'Sets the time by the tempo, in nine steps of the TIME knob. Listen to find the note that you want' }),
  fx('d.repeats', 'all', D, 'Repeats', 13, { def: 40 }),
  fx('d.tweak', 'all', D, 'Tweak', 14, { def: 64, help: 'What it does depends on the delay' }), fx('d.tweez', 'all', D, 'Tweez', 15, { def: 64, help: 'What it does depends on the delay' }),
  fx('d.mix', 'all', D, 'Mix', 16, { def: 64 }),
  fx('r.type', 'all', R, 'Model', 2, { ...pick(REVERBS, MODE), def: 15 }), fx('r.decay', 'all', R, 'Decay', 17, { def: 64 }), fx('r.tweak', 'all', R, 'Tweak', 18, { def: 64, help: 'What it does depends on the reverb' }),
  fx('r.mix', 'all', R, 'Mix', 20, { def: 40 }), fx('r.route', 'all', R, 'Routing', 19, { ...pick(ROUTING), def: 2 }),
  fx('on', 'all', 'Play', 'Effect', 4, { options: [[0, 'Bypass'], [127, 'On']], onoff: true, control: 'switch', def: 127, generator: false }),
  fx('pedal', 'all', 'Play', 'Expression pedal', 3, { def: null, generator: false, help: 'Moves the settings that the preset gives to the pedal' }),
];
const table = openTable(ROWS);
const tr = effectTranslator({ id: 'line6-dl4mkii', table,
  out: (v, d) => { const name = (k, o) => o.find(([x]) => x === table.value(d, k))?.[1]; const r = name('r.type', REVERBS);
    return { delay: { type: name('d.type', DELAYS) || 'Delay', time: v('d.time'), feedback: v('d.repeats'), level: v('d.mix') ?? 0.5 }, ...(r && r !== 'Off' ? { reverb: { type: r, decay: v('r.decay'), level: v('r.mix') ?? 0.5 } } : {}) }; },
  take: (set, e, d) => { const done = [], type = (k, o, name, other) => table.set(d, k, (o.find(([, n]) => n.toLowerCase() === String(name || '').toLowerCase()) || o.find(([, n]) => n === other))[0]);
    if (e.delay) { type('d.type', DELAYS, e.delay.type, 'Digital'); set('d.time', e.delay.time); set('d.repeats', e.delay.feedback); set('d.mix', e.delay.level); done.push('delay'); }
    if (e.reverb) { type('r.type', REVERBS, e.reverb.type, 'Room'); set('r.decay', e.reverb.decay); set('r.mix', e.reverb.level); done.push('reverb'); }
    return done; } });

const looper = [['Record / overdub', 60, [127]], ['Stop recording', 60, [0]], ['Play', 61, [127]], ['Stop', 61, [0]], ['Play once', 62, [127]], ['Undo / redo', 63, [127]], ['Forward', 65, [0]], ['Reverse', 65, [127]], ['Full speed', 66, [0]], ['Half speed', 66, [127]]];
const page = table.page({
  key: 'program', page: 'Program', icon: '◆', label: 'Program', unit: 'DL4 MkII', follows: false,
  choose: { count: 128, word: 'preset' }, ...tr,
  actions: [press(table, 'Tap tempo', 'Press it in time: each press is one tap', 64, [127]), press(table, 'Looper mode on', 'The unit goes to its looper', 9, [127]), press(table, 'Looper mode off', 'The unit goes back to its delays', 9, [0]),
    ...looper.map(([l, cc, v]) => press(table, `Looper: ${l}`, 'For the looper mode. Nothing happens where the unit cannot do it', cc, v))],
});

// The unit has one time: a free time or a step of note values. The last one that is set counts.
for (const [k, other] of [['d.time', 'd.note'], ['d.note', 'd.time']]) {
  const p = page.params.find((x) => x.key === k), set = p.set;
  p.set = (d, v) => { const o = set(d, v) ?? d; return table.known(o, k) ? table.forget(o, other) : o; };
}

const sim = () => { const s = table.simulate(); return { state: s.state, handle: (m) => (m[0] === 0xf0 && m[1] === 0x7e && m[3] === 6 && m[4] === 1 ? [[0xf0, 0x7e, 0, 6, 2, 0, 1, 0x0c, 0x25, 0, 0, 0, 0, 0, 1, 10, 0xf7]] : s.handle(m)) }; };
export default {
  coverage: 'Every setting that the DL4 MkII takes over MIDI: delay, reverb, expression pedal, looper buttons, tap tempo, and presets by number. It cannot be read: a setting is unknown ("?") until you set it here.',
  deviceId: false, minGap: 20, identity: { family: [0x25, 0], model: [0, 0] },
  unitSetup: [{ name: 'MIDI channel', value: 'the channel on this page', need: 'everything.', required: true }],
  recognise: () => false, isOwn: () => false, requests: [], simulate: sim, objects: [page],
  midiNotes: ['Your changes are not stored. Store a preset on the unit itself.', 'This page is for firmware 1.10 or later. By the release notes, the Effect switch works the other way round before 1.10.'],
  _test: { table },
};
