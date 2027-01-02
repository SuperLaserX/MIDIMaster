// Remote pages of the Headrush guitar effects units: Pedalboard, Gigboard, MX5, Prime, Core, Flex Prime and Looperboard (docs/devices/headrush.md); the page for
// rig files is headrush-rigs.js. They take a program change and a fixed list of controllers, no SysEx, and send only the number of the rig that they load.
// Pedalboard, Gigboard, MX5 (2.7) and Prime (5.2.0) follow the list in the unit's own program, the others the user guides.
import { h, clear, shortNote } from '../../core/ui/dom.js';
import { rigPage } from './headrush-rigs.js';

const chan = (ctx) => (ctx?.channel ?? 0) & 15, cc = (ctx, n, v) => [0xb0 | chan(ctx), n, v & 127], range = (n) => Array.from({ length: n }, (_, i) => i);
/** Buttons in groups: [name, [[label, controller, help?], ...]]. A row holds what all units have that know its controllers. */
const LOOPER = [['Record', 70], ['Start / stop', 69], ['Insert', 71], ['Peel', 72, 'Takes the last layer away'], ['Unpeel', 123], ['Mute', 73], ['Reverse', 74], ['1/2 speed', 65], ['2x speed', 66], ['1/2 loop', 67], ['2x loop', 68], ['Open / close', 91, 'The looper on the display']];
const GROUPS = {
  rigs: ['Rigs', [['Previous rig', 16], ['Next rig', 17], ['Previous bank', 18], ['Next bank', 19]]],
  scenes: ['Scenes', range(10).map((i) => [`Scene ${i + 1}`, 21 + i])],
  blocks: ['Blocks, on or off', range(14).map((i) => [`Block ${i + 1}`, 75 + i])],
  looper: ['Looper', LOOPER],
  drums: ['Drum machine', [['Play / stop', 42], ['Fill', 43], ['Next / bridge', 44], ['Outro', 45], ['Mute', 46], ['Accent', 47], ['Previous kit', 32], ['Next kit', 33], ['Previous style', 34], ['Next style', 35], ['Previous variation', 36], ['Next variation', 37], ['Volume -', 38], ['Volume +', 39], ['Intensity -', 40], ['Intensity +', 41], ['Open / close', 31, 'The drum machine on the display']]],
  practice: ['Practice tool', [['Play / pause', 103], ['Stop', 104], ['Previous', 113], ['Next', 114], ['Rewind', 115], ['Forward', 116], ['Loop in', 107], ['Loop out', 108], ['Loop on / off', 117], ['Speed -', 109], ['Speed +', 110], ['Pitch -', 111], ['Pitch +', 112], ['Volume -', 105], ['Volume +', 106], ['Open / close', 102, 'The practice tool on the display']]],
  tempo: ['Tempo and metronome', [['Tap tempo', 64, 'Press it in time: each press is one tap'], ['Tempo -', 12], ['Tempo +', 13], ['Metronome', 118, 'On or off'], ['Metronome volume -', 119], ['Metronome volume +', 120]]],
  modes: ['Footswitch modes and display', [['Stomp', 94], ['Hybrid', 95], ['Setlist', 96], ['Rig', 97], ['5 rigs', 98], ['Song', 99], ['Footswitch bank A / B', 20], ['Pedal switch A / B', 14, 'The other pedal of the expression pedal'], ['External pedal switch C / D', 15], ['Dry microphone', 89, 'On or off'], ['Hands-free', 90, 'Open or close'], ['Tuner', 92, 'Open or close'], ['Lock screen', 93, 'Open or close'], ['Screenshot', 48, 'Keeps a picture of the display on the unit. Not in the user guide']]],
};
const span = (a, b) => range(b - a + 1).map((i) => a + i), OLD = span(64, 85), NEW = [12, 13, 14, 16, 17, 18, 19, ...span(31, 47), ...span(64, 88), ...span(90, 97), ...span(102, 112)];
const PEDALS = [['Expression pedal', 1], ['External expression pedal', 2]], PEDAL = PEDALS.slice(0, 1), KNOBS = [['Top parameter knob', 61], ['Middle parameter knob', 62], ['Bottom parameter knob', 63]];
/** The Looperboard: controller 3 with the number of an action, and faders. Clear (49-52) erases a track and is left out. */
const tracks = (name, first) => range(4).map((i) => [`Track ${i + 1} ${name}`, first + i]);
const LOOPERBOARD = [
  ['All tracks', [['Start / stop all', 0], ['Tap tempo', 6, 'Press it in time: each press is one tap'], ['Half length', 15], ['Double length', 16], ['Half speed', 17], ['Double speed', 18], ['Reverse', 29], ['Fade', 34], ['Half step up', 43], ['Half step down', 44], ['Previous loop', 65, 'Loads it. Save your loop first'], ['Next loop', 66, 'Loads it. Save your loop first']]],
  ['Record, overdub, play', tracks('rec / play', 11)], ['Stop', tracks('stop', 7)], ['Undo, redo', tracks('undo / redo', 45)], ['Peel', tracks('peel', 53)], ['Reverse', tracks('reverse', 25)], ['Fade', tracks('fade', 30)], ['Pitch', [...tracks('up', 35), ...tracks('down', 39)]],
  ['Effects', range(4).map((i) => [`FX ${i + 1}`, 1 + i, 'On or off'])], ['Backing track', [['Play / pause', 59], ['Stop', 58], ['Rewind', 57], ['Forward', 60], ['Previous track', 63], ['Next track', 64]]],
];
const four = (group, name, first, more) => range(4).map((i) => [`${name} ${i + 1}`, first + i, group, more]), CENTER = { rest: 64 }, FULL = { rest: 100 };
const FADERS = [['Main level', 7, 'Levels', FULL], ['Phones level', 9, 'Levels', FULL], ['Backing track', 26, 'Levels', FULL], ['Click track', 28, 'Levels', FULL], ...[[14, 1], [15, 2], [20, 3], [21, 4]].map(([n, t]) => [`Track ${t}`, n, 'Track volumes', FULL]), ...four('Track pans', 'Track', 22, CENTER), ['Backing track', 27, 'Track pans', CENTER], ['Click track', 29, 'Track pans', CENTER], ...four('Track feedback', 'Track', 95, { max: 99, rest: 99, help: 'How much of the loop stays in each round' }), ...four('Output volumes', 'Output', 85, FULL), ...four('Input pans', 'Input', 89, CENTER), ['Expression pedal', 93, 'Pedal', {}], ['Fade rate', 94, 'Pedal', { max: 99 }]];

/** What each unit knows: footswitches [first controller, number], the controllers of its list, its input; own: the version of its own program that was read;
 * from1: MIDI Prog numbers start at 1; ab: note 15 on channel 1 changes between the pedals A and B. */
export const UNITS = {
  pedalboard: { model: 'Pedalboard', guide: '2.1.2', page: 31, switches: [49, 12], list: OLD, moves: [...PEDALS, ...KNOBS], own: '2.7', input: 'MIDI IN' },
  gigboard: { model: 'Gigboard', guide: '2.1.2', page: 28, switches: [50, 4], list: OLD, moves: PEDAL, own: '2.7', ab: true, input: 'MIDI IN' },
  mx5: { model: 'MX5', guide: '1.5', page: 28, switches: [50, 3], list: OLD, moves: PEDAL, own: '2.7', ab: true, input: 'MIDI IN', plug: 'The input is a 3.5 mm socket: use the adapter of the unit. ' },
  prime: { model: 'Prime', guide: '5.2.0', page: 76, switches: [49, 12], list: [...NEW, 15, ...span(21, 28), 48, 89, 99, ...span(113, 120), 123], moves: [...PEDALS, ...KNOBS], own: '5.2.0', from1: true, input: 'MIDI IN' },
  core: { model: 'Core', guide: '5.2.0', page: 71, switches: [49, 5], list: [...NEW, ...span(20, 30), 89, 98], moves: [['External expression pedal', 1]], from1: true, input: 'MIDI IN', external: true },
  flex: { model: 'Flex Prime', guide: '5.2.0', page: 66, switches: [49, 3], list: [...NEW, ...span(20, 26), ...span(113, 117)], moves: PEDALS, from1: true, input: 'MIDI IN', plug: 'The input is a 3.5 mm socket: use a type A adapter. ' },
  looperboard: { model: 'Looperboard', guide: '2.0.0', page: 37, looperboard: true, input: 'MIDI IN' },
};

/** The buttons of a unit: [name, [[label, controller, value, help, hold?, note?], ...]]. With hold the button goes down (127) and up (0). */
export function buttonsOf(u) {
  if (u.looperboard) return LOOPERBOARD.map(([name, l]) => [name, l.map(([label, n, help]) => [label, 3, n, help])]); const know = new Set(u.list), [first, n] = u.switches;
  return [['Footswitches', range(n).map((i) => [String(i + 1), first + i, 127, 'As on the unit. Hold it for the second function', true])], ...Object.values(GROUPS).map(([name, l]) => [name, l.filter(([, c]) => know.has(c)).map(([label, c, help]) => [u.external && c === 14 ? 'External pedal switch A / B' : label, c, 127, help, true])]).filter(([, l]) => l.length), ...(u.ab ? [['Pedal', [['Pedal switch A / B', 15, 127, 'The other pedal of the expression pedal. Always on channel 1', true, true]]]] : [])];
}

function buttonPage(u) {
  return (root, g) => {
    const send = (n, v, note) => { if (g.connected) Promise.resolve(g.client.send(Uint8Array.from(note ? [0x90, n, v] : cc(g.ctx, n, v)))).catch((e) => g.error(e, 'Sending')); };
    /** A button goes down and up, as on the unit: it knows a long press of a footswitch, and for most other controllers the 2.7 programs act only when the 0 comes. */
    const hold = (n, note) => { let down = false; const press = () => { if (!down) { down = true; send(n, 127, note); } }, up = () => { if (down) { down = false; send(n, 0, note); } }, key = (e) => e.key === 'Enter' || e.key === ' '; return { onpointerdown: press, onpointerup: up, onpointerleave: up, onpointercancel: up, onblur: up, onkeydown: (e) => { if (key(e)) { e.preventDefault(); press(); } }, onkeyup: (e) => { if (key(e)) up(); } }; };
    const render = () => { clear(root); root.append(h('div.card', shortNote(`These buttons press what the ${u.model} has. It does not tell what is on or off, so the page cannot show it.`)), ...buttonsOf(u).map(([name, l]) => h('div.card', h('h3', name), h('div.row', ...l.map(([label, n, v, help, held, note]) => h('button.btn', { disabled: !g.connected, title: `${help ? `${help}. ` : ''}${note ? `Note ${n}` : `CC ${n}`}${u.looperboard ? `, value ${v}` : ''}`, 'aria-label': name === 'Footswitches' ? `Footswitch ${label}` : null, ...(held ? hold(n, note) : { onclick: () => send(n, v) }) }, label)))))); };
    render(); return { refresh: render, destroy() {} };
  };
}

function simulate(u) {
  const s = { rig: null, cc: {}, presses: [] }; const known = new Set(u.looperboard ? [3, ...FADERS.map((f) => f[1])] : [...u.list, ...range(u.switches[1]).map((i) => u.switches[0] + i), ...(u.moves ?? []).map((m) => m[1])]);
  return { state: s, handle(b) { const k = b[0] & 0xf0; if (k === 0xc0 && !u.looperboard) s.rig = b[1]; if (u.ab && b[0] === 0x90 && b[1] === 15) s.presses.push(['note', 15, b[2]]); if (k === 0xb0 && known.has(b[1])) { s.cc[b[1]] = b[2]; s.presses.push([b[1], b[2]]); } return []; } };
}

export function headrush(id) {
  const u = UNITS[id], name = `Headrush ${u.model}`, rigs = !u.looperboard;
  const moves = u.looperboard ? FADERS : (u.moves ?? []).map(([label, n]) => [label, n, 'Pedals and knobs', { help: n > 60 ? 'Turns the knob beside the display' : 'As if you move the pedal' }]);
  const params = [...(rigs ? [{ key: 'rig', label: 'Rig with number', group: 'Rig', min: 0, max: 127, options: range(128).map((n) => [n, `MIDI Prog ${u.from1 ? n + 1 : n}`]), control: 'list', noRandom: true, help: 'Loads the rig that has this MIDI Prog number. You give a rig its number on the unit' }] : []), ...moves.map(([label, n, group, m]) => ({ key: `cc${n}`, label, group, min: 0, max: m.max ?? 127, cc: n, rest: m.rest ?? 0, help: m.help }))].map((p, offset) => ({ section: 'all', size: 1, offset, ...p }));
  const page = {
    key: 'remote', page: u.looperboard ? 'Mixer' : 'Rig', icon: '◆', label: name, size: params.length, cols: 4, params, init: () => Uint8Array.from(params, (p) => p.rest ?? 0), name: () => '', mainlib: false, generator: false,
    note: rigs ? `The ${u.model} sends only the number of a rig that it loads, with Prog Change Send on. Everything else shows what you last sent.` : `The ${u.model} sends nothing back: the page shows what you last sent.`,
    // the unit sends on its own channel, and on channel 1 when it listens to all
    ...(rigs ? { receive: (raw, d, ctx) => { if ((raw[0] & 0xf0) !== 0xc0 || ![0, chan(ctx)].includes(raw[0] & 15) || raw[1] > 127) return null; const x = Uint8Array.from(d ?? page.init()); x[0] = raw[1]; return x; } } : {}), sendParam: (p, v, d, ctx) => [p.key === 'rig' ? [0xc0 | chan(ctx), d[p.offset]] : cc(ctx, p.cc, d[p.offset])],
  };
  const where = rigs ? 'Global Settings, MIDI' : 'Global Settings';
  return {
    fromDocs: true, deviceId: false, identity: false, noSysex: true, sds: false, keyboard: false, controllers: false, /* on the Prime 120 and 123 are actions, so no panic */ panic: false, minGap: 2, describe: () => null, simulate: () => simulate(u), objects: [page], pages: [{ key: 'buttons', label: 'Buttons', icon: '▦', view: buttonPage(u) }, ...(rigs ? [{ key: 'rigs', label: 'Rig files', icon: '▤', view: rigPage(u) }] : [])],
    coverage: `Remote page: the ${u.model} takes no SysEx and never sends its ${rigs ? 'rigs' : 'loops'}. ${rigs ? 'It loads rigs, and presses the footswitches, blocks and looper' : 'It moves the mixer and presses the actions of the footswitches'}. ${rigs ? 'The Rig files page changes the rig, block and setlist files that the unit exports to a computer. ' : ''}${u.own ? `Every controller is from the list in its own program ${u.own}${id === 'prime' ? '; the page for rig files knows the modules of the older units only' : ', which also took changed rig files in an emulator'}` : `From the user guide ${u.guide}${rigs ? ' and the program 2.7 of the MX5' : ''}`}. Not checked on hardware.`,
    unitSetup: [
      { name: 'MIDI cable', value: `From the computer to ${u.input}`, where: 'On the back', need: 'everything on this page.', required: true, more: `${u.plug ?? ''}For the USB port to the computer the guide names only audio.` },
      { name: rigs ? 'MIDI Channel' : 'External MIDI Channel', value: 'The channel on this page, or Omni', where, need: 'everything on this page.', required: true },
      ...(rigs ? [{ name: 'Prog Change', value: 'Recv and Send on', where, need: 'Rig with number, both ways.' }] : [{ name: 'External MIDI Control', value: 'On', where, need: 'everything on this page.', required: true }]),
    ],
    midiNotes: [...(rigs ? ['Program change 0 to 127: loads the rig with that MIDI Prog number.', `Controllers of the user guide ${u.guide}, page ${u.page}. A button sends 127 when it goes down and 0 when it goes up. A footswitch held down is a long press.`, ...(u.own ? [`Read in its own program ${u.own}: ${u.ab ? 'CC 1 and note 15 (channel 1)' : id === 'pedalboard' ? 'CC 1, 2 and 61 to 63' : 'CC 48'} are not in the user guide.`] : [])] : [`CC 3 with the number of an action, and faders: user guide ${u.guide}, pages ${u.page} and ${u.page + 1}. The page leaves out the actions 49 to 52, which clear a track.`]), rigs ? 'It sends one thing: a program change with the MIDI Prog number of the rig that it loads.' : 'It sends nothing about its loops or settings over MIDI.'],
    _test: { page, unit: u },
  };
}
