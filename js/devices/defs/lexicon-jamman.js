// Lexicon JamMan (1994, software V3 "JamManEnhanced", Z80): looper, sampler and echo. A remote control: the unit has no memories, takes no SysEx and
// sends no settings. The program changes 1-20 are the guide's. The controllers 0-11 are not: the guide says "not recognized", but V3 has them.
// Read from the V3 EPROM and checked by running it (tools/lexicon/emu/jamman.mjs, tests/lexicon-jamman-emu.test.js). Notes: docs/devices/lexicon-jamman.md.
import { h } from '../../core/ui/dom.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
export const MODES = ['Loop', 'Echo', 'Sample'], RATE = 31250;
/** What the program changes 1-20 do in each mode: [button, tooltip]; null: nothing. The echo mode's 18-20 and the sample mode's 17-18 are not in the guide. */
const CUE = range(8).map((i) => [`Loop ${i + 1}`, `Play loop ${i + 1} next`]);
export const PROGRAMS = [
  [['Tap', 'As the TAP button: start and end a loop, or switch the function'], ['Reset', 'Clear all loops at once'], ['Reset at loop end', 'Clear all loops when the loop ends'], ['Replace', 'Record over the loop at once. Press again to stop.'], ['Replace at loop end', 'Record over the loop from its next start'],
    ['Layer', 'Record on top of the loop'], ['Mute', 'Mute the loop at once'], ['Mute at loop end', 'Mute the loop when it ends'], ['Fade: short', 'Lower the loop a little on each repeat, short fade'], ['Fade: medium', 'Lower the loop a little on each repeat, medium fade'], ['Fade: long', 'Lower the loop a little on each repeat, long fade'],
    ...CUE, ['Stop / restart', 'Mute the loop and send MIDI Stop. Press again to restart it from its start.']],
  [['Tap', 'Tap twice to set the echo time'], ['Bypass', 'Echo off or on. The echoes stop at once.'], null, ['Time ÷ 2', 'Echo time divided by 2, or back'], null, ['Time ÷ 3', 'Echo time divided by 3, or back'], ['Time ÷ 4', 'Echo time divided by 4, or back'], null,
    ...range(9).map(() => null), ['Hold', 'Repeat the echoes without end, input off. Press again to stop.'], ['Endless', 'Repeat the echoes without end, input on. Press again to stop.'], ['Input off / on', 'Stop new sound from entering the echo. The echoes fade out.']],
  [['Tap', 'Start and stop the recording, or play the sample'], ['Reset', 'Clear the sample'], null, ['Forward / reverse', 'Change the direction of the sample'], null, null, null, null, ...range(8).map(() => null), ['Stop', 'Stop the sample and its repeat'], ['Repeat off / on', 'Play the sample again and again'], null, null],
];
const DEFAULT_WORDS = 2500; // 80 ms

// ------------------------------------------------------------------ the echo time: 31.25 kHz words, from the controllers
/** Words that the unit makes of CC 9 (tempo - 60), CC 10 (clocks) and CC 11 (count). Its tempo is for 32.768 kHz, so an echo is 4.9 % longer than the tempo says. */
export const tempoWords = (v, clocks, count) => Math.floor(81920 / (v + 60)) * clocks * count;
/** Words of CC 7 (fine) and CC 8 (coarse, 0-7). */
export const stepWords = (fine, coarse) => (coarse << 13) | (fine << 6) | 63;
let PRODUCTS = null;
/** The controllers for an echo of so many words: [[cc, value]...], the nearest the unit can make. */
export function timeControllers(words) {
  const u = Math.round((words - 63) / 64), step = clamp(u, 0, 1023), best = { err: Math.abs(stepWords(step & 127, step >> 7) - words), list: [[7, step & 127], [8, step >> 7]] };
  PRODUCTS ??= (() => { const m = new Map(); for (let k = 1; k < 128; k++) for (let c = 2; c < 128; c++) { const p = c * k, o = m.get(p); if (!o || Math.abs(c - 24) < Math.abs(o[0] - 24)) m.set(p, [c, k]); } return [...m].sort((a, b) => a[0] - b[0]); })();
  if (best.err) for (const [p, [c, k]] of PRODUCTS) {
    const q = words / p; if (q > 1366 || q < 437) continue;
    for (const v of new Set([Math.floor(81920 / q) - 60, Math.ceil(81920 / (q + 1)) - 60, Math.ceil(81920 / q) - 60, Math.floor(81920 / (q + 1)) - 60])) {
      if (v < 0 || v > 127) continue; const e = Math.abs(tempoWords(v, c, k) - words); if (e < best.err) { best.err = e; best.list = [[11, k], [10, c], [9, v]]; }
    }
    if (!best.err) break;
  }
  return best.list;
}
/** The words that controllers like these give. */
export const wordsOf = (list) => { const m = new Map(list); return m.has(9) ? tempoWords(m.get(9), m.get(10), m.get(11)) : stepWords(m.get(7), m.get(8)); };
export const NOTES = [['1/16 triplet', 1 / 6], ['1/16', 1 / 4], ['1/8 triplet', 1 / 3], ['1/16 dotted', 3 / 8], ['1/8', 1 / 2], ['1/4 triplet', 2 / 3], ['1/8 dotted', 3 / 4], ['1/4', 1], ['1/4 dotted', 1.5], ['1/2', 2], ['1/2 dotted', 3], ['1 bar (4/4)', 4], ['2 bars (4/4)', 8]];

// ------------------------------------------------------------------ what the page holds (nothing of it can be read from the unit)
const O = { mode: 0, knobs: 1, out: 2, sync: 3, beats: 4, reverse: 5, divide: 6, feedback: 7, level: 8, note: 9, bpm: 10, words: 12, memory: 16, modeKnob: 17, selectKnob: 18 }, SIZE = 19;
const u16 = (d) => d[O.bpm] | (d[O.bpm + 1] << 8), wordsIn = (d) => d[O.words] | (d[O.words + 1] << 8) | (d[O.words + 2] << 16), putWords = (d, w) => { d[O.words] = w & 255; d[O.words + 1] = (w >> 8) & 255; d[O.words + 2] = (w >> 16) & 255; };
/** The state after power-on. */
export function powerOn() { const d = new Uint8Array(SIZE); d[O.mode] = 1; d[O.knobs] = 1; d[O.sync] = 1; d[O.beats] = 4; d[O.divide] = 1; d[O.note] = 7; d[O.bpm] = 120; putWords(d, DEFAULT_WORDS); d[O.modeKnob] = d[O.selectKnob] = 255; return d; }
const maxWords = (d) => (d[O.memory] ? 1048575 : 262143), msOf = (w) => Math.round(w * 1000 / RATE), noteWords = (d) => Math.round(60 / u16(d) * NOTES[d[O.note]][1] * RATE);
const cc = (n, v, ctx) => [0xb0 | chOf(ctx), n, v & 127], pc = (n, ctx) => [0xc0 | chOf(ctx), n - 1];
const timeMessages = (d, ctx) => timeControllers(wordsIn(d)).map(([n, v]) => cc(n, v, ctx));
const inMode = (m) => (d) => ({ hidden: d[O.mode] !== m });
const KNOB = [...['24', '16', '12', '8', '6', '4', '3'].map((n) => `Punch-in loop, ${n}`), 'Echo', ...['3', '4', '6', '8', '12', '16', '24'].map((n) => `Phrased loop, ${n}`)], modeKnob = (v) => (v > 15 ? 'Not moved yet' : v === 0 ? 'Sample' : KNOB[v - 1]);
const LEVELS = [[0, '1 (none)'], [1, '3'], [2, '5'], [3, '7'], [4, '9'], [5, '11'], [6, '13'], [7, '15'], [8, '16 (endless)']], TRIGGER = [[0, '1 (TAP only)'], ...range(7).map((i) => [i + 1, `${2 * i + 3}`])];
export const params = [
  { key: 'mode', label: 'Mode', group: 'Mode', offset: O.mode, size: 1, options: MODES.map((n, i) => [i, n]), relayout: true, control: 'list', help: 'A new mode clears the loops and the sample.', send: (v, _d, ctx) => cc(1, v, ctx),
    after: (d, v) => { d[O.reverse] = 0; d[O.divide] = 1; d[O.feedback] = 0; d[O.level] = 0; if (v === 1) putWords(d, DEFAULT_WORDS); } },
  { key: 'beats', label: 'Loop size (quarter notes)', group: 'Loop', offset: O.beats, size: 1, min: 1, max: 127, input: 'number', dynamic: inMode(0), help: 'For a loop that follows MIDI clock. The Mode knob gives only 3, 4, 6, 8, 12, 16 or 24.', send: (v, _d, ctx) => cc(0, v, ctx) },
  { key: 'sync', label: 'Follow MIDI clock', group: 'Loop', offset: O.sync, size: 1, options: [[0, 'Off'], [1, 'On']], dynamic: inMode(0), help: 'Off: incoming MIDI clock does not set the loop size.', send: (v, _d, ctx) => cc(2, v, ctx) },
  { key: 'time', label: 'Echo time (ms)', group: 'Echo', offset: O.words, size: 3, min: 2, max: 33554, input: 'number', dynamic: (d) => ({ hidden: d[O.mode] !== 1, max: msOf(maxWords(d)) }), help: 'Up to 8388 ms, or 33554 ms with the 32 s memory.', get: (d) => msOf(wordsIn(d)),
    set: (d, v) => putWords(d, clamp(Math.round(v * RATE / 1000), 63, maxWords(d))), send: (_v, d, ctx) => timeMessages(d, ctx), after: (d) => { d[O.divide] = 1; } },
  { key: 'bpm', label: 'Tempo (BPM)', group: 'Echo', offset: O.bpm, size: 2, min: 20, max: 300, input: 'number', dynamic: inMode(1), help: 'Sets the echo time to the note at this tempo.', get: u16, set: (d, v) => { d[O.bpm] = v & 255; d[O.bpm + 1] = v >> 8; putWords(d, Math.min(noteWords(d), maxWords(d))); }, send: (_v, d, ctx) => timeMessages(d, ctx), after: (d) => { d[O.divide] = 1; } },
  { key: 'note', label: 'Note', group: 'Echo', offset: O.note, size: 1, options: NOTES.map(([n], i) => [i, n]), dynamic: inMode(1), help: 'Sets the echo time to this note at the tempo.', get: (d) => d[O.note], set: (d, v) => { d[O.note] = v; putWords(d, Math.min(noteWords(d), maxWords(d))); }, send: (_v, d, ctx) => timeMessages(d, ctx), after: (d) => { d[O.divide] = 1; } },
  { key: 'divide', label: 'Divide by', group: 'Echo', offset: O.divide, size: 1, min: 1, max: 127, input: 'number', dynamic: inMode(1), help: 'The echo time becomes a part of the time set above.', send: (v, _d, ctx) => cc(6, v, ctx) },
  { key: 'feedback', label: 'Feedback', group: 'Echo', offset: O.feedback, size: 1, options: LEVELS, control: 'list', dynamic: inMode(1), help: 'The numbers of the display. MIDI does not reach the even ones: use the SELECT knob.', send: (v, _d, ctx) => pc(9 + v, ctx) },
  { key: 'level', label: 'Audio trigger', group: 'Sample', offset: O.level, size: 1, options: TRIGGER, control: 'list', dynamic: inMode(2), help: 'The input level that starts the sample. A higher number needs less level.', send: (v, _d, ctx) => pc(9 + v, ctx) },
  { key: 'reverse', label: 'Direction', group: 'Sample', offset: O.reverse, size: 1, options: [[0, 'Forward'], [1, 'Reverse']], dynamic: inMode(2), help: 'Undocumented controller 3', send: (v, _d, ctx) => cc(3, v, ctx) },
  { key: 'knobs', label: 'Knobs on the unit', group: 'Unit', offset: O.knobs, size: 1, options: [[0, 'Mode and SELECT on'], [1, 'Mode knob off'], [2, 'SELECT knob off'], [3, 'Both off']], control: 'list', help: 'V3 starts with the Mode knob off, in echo mode.', send: (v, _d, ctx) => cc(4, v, ctx) },
  { key: 'out', label: 'Send knob moves', group: 'Unit', offset: O.out, size: 1, options: [[0, 'Off'], [1, 'On']], help: 'To MIDI OUT: the Mode knob as controller 2, SELECT as controller 3, on channel 1', send: (v, _d, ctx) => cc(5, v, ctx) },
  { key: 'memory', label: 'Memory', group: 'Unit', offset: O.memory, size: 1, options: [[0, '8 s'], [1, '32 s (expanded)']], relayout: true, help: 'Which memory your unit has. The editor uses it as the limit of the echo time.', send: () => null },
  { key: 'modeKnob', label: 'Mode knob', group: 'Unit', offset: O.modeKnob, size: 1, readOnly: true, input: 'number', format: modeKnob, dynamic: (d) => ({ hidden: !d[O.out] }), help: 'Its last move, as the unit sent it' },
  { key: 'selectKnob', label: 'SELECT knob', group: 'Unit', offset: O.selectKnob, size: 1, readOnly: true, input: 'number', format: (v) => (v > 15 ? 'Not moved yet' : `${v + 1}`), dynamic: (d) => ({ hidden: !d[O.out] }), help: 'Its last move, as the unit sent it' },
];
/** A knob move of the unit (controller 5 on), or null. */
function receive(raw, d) { if (raw?.[0] !== 0xb0 || raw[2] > 15 || (raw[1] !== 2 && raw[1] !== 3)) return null; const o = Uint8Array.from(d); o[raw[1] === 2 ? O.modeKnob : O.selectKnob] = raw[2]; if (raw[1] === 2 && !(d[O.knobs] & 1)) o[O.mode] = raw[2] === 0 ? 2 : raw[2] === 8 ? 1 : 0; return o; }
/** Everything the page holds, the mode first. */
export const sendAll = (d, ctx) => [cc(1, d[O.mode], ctx), ...(d[O.mode] === 0 ? [cc(0, d[O.beats], ctx), cc(2, d[O.sync], ctx)] : d[O.mode] === 1 ? [...timeMessages(d, ctx), cc(6, d[O.divide], ctx), pc(9 + d[O.feedback], ctx)] : [pc(9 + d[O.level], ctx), cc(3, d[O.reverse], ctx)]), cc(4, d[O.knobs], ctx), cc(5, d[O.out], ctx)];

// ------------------------------------------------------------------ the buttons of the mode
const buttons = (mode) => ({ data, ctx, g }) => h('div.row', { style: { flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }, hidden: data[O.mode] !== mode || undefined }, PROGRAMS[mode].map((p, i) => p && h('button.btn', { type: 'button', title: `${p[1]} (program change ${i + 1})`, onclick: () => g.client.send(Uint8Array.from(pc(i + 1, ctx))) }, p[0])).filter(Boolean));

// ------------------------------------------------------------------ messages shown by name, demo mode
const CCS = ['loop size, quarter notes', 'mode', 'follow MIDI clock', 'reverse', 'knobs off', 'send knob moves', 'divide the echo time', 'echo time, fine', 'echo time, coarse', 'echo tempo', 'echo MIDI clocks', 'echo count'];
export function describe(raw) {
  if (!raw?.length) return null; const k = raw[0] & 0xf0;
  if (k === 0xc0 && raw[1] < 20) { const names = PROGRAMS.map((p, m) => (p[raw[1]] ? `${MODES[m]}: ${p[raw[1]][0]}` : null)).filter(Boolean); return `JamMan program ${raw[1] + 1}${names.length ? ` (${names.join(', ')})` : ''}`; }
  return k === 0xb0 && raw[1] < 12 ? `JamMan ${CCS[raw[1]]} ${raw[2]}` : null;
}
export function simulate(o = {}) {
  const st = { channel: o.channel ?? 0, mode: 1, cc: new Array(12).fill(null), words: DEFAULT_WORDS, base: DEFAULT_WORDS, programs: [], v: 60, clocks: 24, count: 1 };
  return { state: st, handle(b) {
    if ((b[0] & 15) !== st.channel) return null; const k = b[0] & 0xf0;
    if (k === 0xc0 && b[1] < 20) st.programs.push(b[1] + 1);
    if (k === 0xb0 && b[1] < 12) {
      const [, n, v] = b; st.cc[n] = v; if (n === 1 && v < 3) { st.mode = v; if (v === 1) st.words = st.base = DEFAULT_WORDS; }
      if (n === 7) st.words = st.base = (st.base & 0xfe000) | (v << 6) | 63; if (n === 8) st.words = st.base = (st.base & 0x1fc0) | ((v & 7) << 13) | 63; if (n === 6 && v) st.words = Math.floor(st.base / v);
      if (n > 8) { if (n === 9) st.v = v; if (n === 10 && v > 1) st.clocks = v; if (n === 11) st.count = v; st.words = st.base = tempoWords(st.v, st.clocks, st.count) & 0xfffff; }
    }
    return null;
  } };
}

// ------------------------------------------------------------------ definition
const def = {
  coverage: 'Remote control for the loop, echo and sample modes, with the controllers that the guide does not list. The JamMan has no memories and cannot send its settings. Checked with its own V3 software in an emulator, not on hardware.',
  unitSetup: [
    { name: 'MIDI channel', value: '1, as at power-on', where: 'The unit always starts on channel 1', need: 'everything this editor sends.', required: true, more: 'To change it until power-off: hold RESET/BYPASS and FUNCTION, switch on. Mode knob to 15, RESET/BYPASS, SELECT to the channel. RESET/BYPASS, Mode knob to 9, RESET/BYPASS.' },
    { name: 'Software', value: 'V3 (JamManEnhanced)', where: 'On the EPROM in the unit', need: 'the mode, the echo time, the loop size and the other settings.', more: 'The buttons use program changes, which every JamMan takes.' },
  ],
  minGap: 20,
  /** The OS needs up to 125 ms to work out a time and 190 ms for a mode. */
  gapAfter: (raw) => ((raw?.[0] & 0xf0) !== 0xb0 ? 20 : raw[1] === 1 ? 250 : raw[1] > 8 && raw[1] < 12 ? 150 : 25),
  describe, simulate,
  objects: [{
    key: 'remote', page: 'Remote', icon: '▷', label: 'Remote control', size: SIZE, init: powerOn, params, cols: 4, mainlib: false, generator: false, receive, name: () => '',
    layout: [{ group: 'Mode' }, { group: 'Loop', wide: true }, { group: 'Echo', wide: true }, { group: 'Sample', wide: true }, { group: 'Unit' }],
    groupInfo: {
      Loop: { draw: buttons(0), note: 'The buttons send program changes. Without a loop, the unit takes only Tap and Reset.' }, Echo: { draw: buttons(1), envelope: false, note: 'Hold, Endless and Input off / on are not in the guide.' },
      Sample: { draw: buttons(2), note: 'Stop and Repeat off / on are not in the guide.' }, Unit: { note: 'The unit forgets these settings when you switch it off.' },
    },
    note: 'The lists, numbers and switches need software V3. The buttons work on every JamMan. The unit does not send its settings: the page starts with the state after power-on and shows what the editor sent last.',
    sendAll: { label: 'Send', title: 'Set the mode and send all settings', question: (d) => (d[O.mode] === 1 ? null : 'This sets the mode again, which clears the loops and the sample. Continue?'), build: sendAll },
  }],
  midiNotes: [
    'Program changes 1-20 work as the guide says. The controllers 0-11 are not in the guide: V3 takes them.',
    'The unit ignores SysEx, notes and other channels.',
    'The echo time comes from controllers 7 and 8 (steps of 2 ms) or 9 to 11 (tempo 60-187, MIDI clocks, count). The editor sends the nearest.',
    'In loop mode the unit sends MIDI Start, Stop and clock.',
  ],
};
export default def;
export const _test = { O, receive, timeMessages, noteWords, msOf };
