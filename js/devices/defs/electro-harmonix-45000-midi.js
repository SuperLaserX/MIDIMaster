// Electro-Harmonix 45000: its MIDI. It takes controllers and program changes for its faders and buttons, and sends its buttons and clock; it never tells its settings.
import { h } from '../../core/ui/dom.js';
import { liveObject, UNKNOWN } from './live-rows.js';
import { pad, faderTempo } from './electro-harmonix-45000-files.js';

const chOf = (ctx) => (ctx?.channel ?? 0) & 15, cc = (n, v, ctx) => [0xb0 | chOf(ctx), n, v], pc = (n, ctx) => [0xc0 | chOf(ctx), n];
export const bpm = (v) => `${faderTempo(v).toFixed(1)} BPM`;
const pan = (v) => (v === 64 ? 'Center' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
const PAN = { format: pan, parse: (t) => { const m = /^\s*(?:(c)[a-z]*|([lr])[a-z]*\s*(\d+)|([+-]?\d+))\s*$/i.exec(t); return !m ? null : m[1] ? 64 : m[2] ? 64 + (/l/i.test(m[2]) ? -1 : 1) * Number(m[3]) : 64 + Number(m[4]); } };
const TEMPO = { format: bpm, parse: (t) => { const x = Number.parseFloat(t); if (!Number.isFinite(x)) return null; let best = 0; for (let v = 1; v < 128; v++) if (Math.abs(faderTempo(v) - x) < Math.abs(faderTempo(best) - x)) best = v; return best; } };
const TR = [1, 2, 3, 4];
export const ROWS = [
  { key: 'loop', group: 'Loop', label: 'Loop', options: Array.from({ length: 100 }, (_, k) => [k, pad(k)]), help: 'While a loop plays, the change comes at its end.' },
  { key: 'tempo', cc: 26, group: 'Loop', label: 'Tempo', def: 64, ...TEMPO, help: 'Playing speed: the pitch changes too.' },
  { key: 'omni', group: 'Loop', label: 'MIDI channels (omni)', options: [[0, 'Its own only'], [1, 'All channels']], help: 'Until you switch the unit off.' },
  { key: 'dry', cc: 20, group: 'Levels', label: 'Dry out', def: 100, bar: true }, ...TR.map((n) => ({ key: `level${n}`, cc: 20 + n, group: 'Levels', label: `Track ${n}`, def: 100, bar: true })),
  { key: 'mix', cc: 25, group: 'Levels', label: 'Mix down', def: 100, bar: true }, { key: 'click', cc: 9, group: 'Levels', label: 'Click', def: 64, bar: true },
  { key: 'panDry', cc: 27, group: 'Pan', label: 'Dry out', def: 64, ...PAN }, ...TR.map((n) => ({ key: `pan${n}`, cc: 27 + n, group: 'Pan', label: `Track ${n}`, def: 64, ...PAN })),
];
const messages = (r, v, ctx) => (r.key === 'loop' ? [pc(v, ctx)] : r.key === 'omni' ? [cc(v ? 125 : 124, 0, ctx)] : [cc(r.cc, v, ctx)]);

/** The buttons of the unit: [controller, name, what it does]. */
export const BUTTONS = [
  [104, 'Play', 'Starts or stops the loop'], [102, 'Record', 'Starts or stops recording on the selected track'], [103, 'New Loop', 'The next recording makes a new loop. It replaces the loop of this number.'], [113, 'Loop down', 'The loop number before'], [114, 'Loop up', 'The next loop number'],
  [109, 'Reverse', 'Plays the loop backwards, or forwards again'], [110, 'Octave', 'Half speed, one octave lower, or back'], [112, 'Quantize', 'Quantize for recording, on or off'], [111, 'Punch In', 'Punch in for recording, on or off'], [108, 'Stereo', 'Records on two tracks as a pair'],
  [105, 'Track Select', 'The next track'], [107, 'Mix Down', 'Selects the mix down track'], [106, 'Ext Clock', 'Its own clock, or one of the two kinds of outside clock'],
];
/** Program changes above the loops: [program from 0, name, what it does]. 112 to 120 do what the controllers 102 to 112 do. */
export const SELECT = TR.map((n) => [105 + n, `Track ${n}`, `Selects track ${n}`]);
export const MUTES = [...TR.map((n) => [100 + n, `Track ${n}`, `Mutes track ${n}, or brings it back`]), [123, 'Mix down', 'Mutes the mix down, or brings it back'], [124, 'Dry out', 'Mutes the direct sound, or brings it back'], [125, 'Click', 'Mutes the click, or brings it back'], [126, 'All tracks', 'Mutes the tracks and the mix down, or brings them back']];
const row = (...c) => h('div.row', { style: { flexWrap: 'wrap', gap: '6px', marginBottom: '10px' } }, ...c);
const button = (g, bytes, name, title) => h('button.btn', { type: 'button', title, onclick: () => g.client.send(Uint8Array.from(bytes)) }, name);
const draw = (...make) => ({ ctx, g }) => h('div', ...make.map((f) => row(...f(g, ctx))));
const byPc = (list, text) => (g, ctx) => [h('span.muted.small', { style: { width: '4em' } }, text), ...list.map(([n, name, t]) => button(g, pc(n, ctx), name, `${t} (program change ${n + 1})`))];

export const remote = {
  ...liveObject({
    key: 'remote', page: 'Remote', icon: '▷', label: 'Remote control', unit: 'the 45000', rows: ROWS, messages, read: () => null, cols: 4,
    layout: [{ group: 'Loop', wide: true }, { group: 'Levels', wide: true }, { group: 'Pan', wide: true }],
    groupInfo: {
      Loop: { envelope: false, draw: draw((g, ctx) => BUTTONS.map(([n, name, t]) => button(g, cc(n, 127, ctx), name, `${t} (control change ${n})`)), byPc(SELECT, 'Select'), byPc(MUTES, 'Mute')), note: 'The buttons work as those on the unit. Its lights show the result.' },
      Levels: { envelope: false, note: 'A fader you move on the unit takes over again.' }, Pan: { envelope: false },
    },
  }),
  note: 'The 45000 does not send its settings: a "?" becomes a value when you change it here.',
};

// ---------------------------------------------------------------- messages by name, demo mode
const CC = new Map([...ROWS.filter((r) => r.cc).map((r) => [r.cc, (v) => `${r.group === 'Pan' ? 'pan' : r.group === 'Levels' ? 'level' : 'fader'} ${r.label.toLowerCase()}: ${r.format ? r.format(v) : v}`]), ...BUTTONS.map(([n, name]) => [n, () => name]), [115, (v) => `loop ${pad(v)}`], [124, () => 'omni off'], [125, () => 'omni on'], [95, (v) => (v ? 'start' : 'stop')]]);
const PC = new Map([...SELECT.map(([n, name]) => [n, `select ${name.toLowerCase()}`]), ...MUTES.map(([n, name]) => [n, `mute ${name.toLowerCase()}`])]);
export function describe(raw) {
  const k = (raw?.[0] ?? 0) & 0xf0;
  if (k === 0xc0) return raw[1] < 100 ? `45000 loop ${pad(raw[1])}` : PC.has(raw[1]) ? `45000 ${PC.get(raw[1])}` : null;
  return k === 0xb0 && CC.has(raw[1]) ? `45000 ${CC.get(raw[1])(raw[2])}` : null;
}
/** The unit in demo mode: it takes the messages and answers nothing. */
export function simulate({ channel = 0 } = {}) {
  const st = { channel, omni: false, loop: 0, faders: {}, pressed: [] };
  return { state: st, handle(b) {
    const k = b[0] & 0xf0, mine = (b[0] & 15) === st.channel; if (!mine && !st.omni) return [];
    if (k === 0xc0) { if (b[1] < 100) st.loop = b[1]; else if (b[1] < 127) st.pressed.push(-b[1]); }
    if (k !== 0xb0) return [];
    const [, n, v] = b; if (mine && v === 0 && (n === 124 || n === 125)) st.omni = n === 125; if (n === 115 && v < 100) st.loop = v; if (n === 9 || (n >= 20 && n <= 31)) st.faders[n] = v;
    if (v === 127 && n === 113) st.loop = (st.loop + 99) % 100; if (v === 127 && n === 114) st.loop = (st.loop + 1) % 100; if (v === 127 && n >= 102 && n <= 112) st.pressed.push(n);
    return [];
  } };
}
export const _test = { PAN, TEMPO, UNKNOWN };
