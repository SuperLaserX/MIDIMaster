// Behringer DeepMind 12, 6 and 12D (2016-2018): an analog poly of 12 (6) voices with two DCOs a voice, a 2 / 4 pole
// low-pass and a high-pass filter, three envelopes, two LFOs, an eight-row modulation matrix, a 32-step control
// sequencer, an arpeggiator with step patterns and four digital effects; 1024 programs (banks A-H). One firmware and one
// message set for the three.
//
// Built from the maker's documents, never from the firmware (its update file is encrypted): the DeepMind 12 User Manual's
// chapters 17-19 (NRPN table, global commands, SysEx) and the parameter tables of the maker's own application 1.0.7,
// read as data. Where the two differ the application is followed, as the newer one (docs/devices/behringer-deepmind12.md
// lists each). Not checked on a unit.
//
// SysEx F0 00 20 32 20 <device ID 0-15> <command> ... F7, data packed as the DSI units do (seven bytes in eight, the
// bit 7s first): 01 bank program / 02 version bank program <280> a program; 03 / 04 version <280> the edit buffer;
// 05 / 06 version <64> the globals; 07 n / 08 version n <80> a user arpeggio pattern; 0E / 0F version <80> the pattern
// being edited; 0A bank / 0B the 128 names of a bank. Live changes: NRPN, number = the program byte 0-241; the globals
// 300-354 and the edited pattern 891-955 (the application's numbers; the manual names no NRPN for them).

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { packMS, unpackMS, nrpn, isIdentityRequest } from './dsi-common.js';
import { FX, L, DEFAULT_PROGRAM, GLOBAL_MAX, GLOBAL_INIT, fxText } from './behringer-deepmind-data.js';

export const PROGRAM_SIZE = 242;
export const PATTERN_SIZE = 65;
export const GLOBAL_SIZE = 55;
const RAW_PROGRAM = 245; // three unused bytes fill the last group of seven
const VERSION = 7; // the protocol version units answer with (the manual's 6 has the same program)
const HEAD = [0xf0, 0x00, 0x20, 0x32, 0x20];
const NAME_AT = 223;
const NAME_LENGTH = 16;
const GLOBAL_NRPN = 300;
const PATTERN_NRPN = 891;
const STEPS = 32;
const SEQ_AT = 123;
export const FX_AT = [166, 179, 192, 205];
const BANKS = Array.from('ABCDEFGH', (c, b) => [b, `Bank ${c}`]);
const progLabel = (b, i) => `${'ABCDEFGH'[b] ?? '?'}${String(i + 1).padStart(3, '0')}`;
const ch = (ctx) => ctx?.channel ?? 0;
const id = (ctx) => (ctx?.deviceId ?? 0) & 15;
const list = (a) => a.map((t, v) => [v, t]);

// ------------------------------------------------------------------ program parameters
const signed = (v) => (v > 128 ? `+${v - 128}` : String(v - 128));
/** Bend range: a signed byte in the program, semitones + 24 in the parameter change. */
const bend = (at) => ({ min: -24, max: 24, get: (d) => (d[at] << 24) >> 24, set: (d, v) => { d[at] = v & 0xff; }, send: (v, ctx) => nrpn(ch(ctx), at, v + 24) });
const mono = (v) => (v === 0 ? 'Poly' : v === 1 ? 'Mono' : `Spread ${v - 1}`);
const PATTERNS = [[0, 'None'], ...Array.from({ length: 32 }, (_, i) => [i + 1, `Preset ${i + 1}`]), ...Array.from({ length: 32 }, (_, i) => [i + 33, `User ${i + 1}`])];

export const PARAMS = [];
const GROUPS = {}; // section -> groups in order
const add = (at, label, group, section, more = {}) => {
  const p = { key: `p${at}`, label, group, section, offset: at, size: 1, number: at, ...more };
  if (Array.isArray(more.options) && typeof more.options[0] === 'string') p.options = list(more.options);
  if (p.options === undefined && p.max === undefined) Object.assign(p, { min: 0, max: 255 });
  if (p.max !== undefined) p.control ??= 'knob';
  if (more.options === L.offOn) p.control = 'switch';
  p.get ??= (d) => d[at];
  p.set ??= (d, v) => { d[at] = v; };
  PARAMS.push(p);
  (GROUPS[section] ??= new Set()).add(group);
  return p;
};
const on = { options: L.offOn };
const bip = { format: signed };

[[0, 'LFO 1'], [7, 'LFO 2']].forEach(([a, g]) => {
  add(a + 2, 'Shape', g, 'lfo', { options: L.lfoShape });
  add(a, 'Rate', g, 'lfo', { help: '0.041 Hz to 65.4 Hz; with Arp Sync on, a clock division.' });
  add(a + 1, 'Delay / Fade', g, 'lfo', { help: '0 to 6.59 seconds.' });
  add(a + 6, 'Slew Rate', g, 'lfo');
  add(a + 5, 'Phase', g, 'lfo', { min: 0, max: 255, format: mono, help: 'Poly: one LFO a voice. Mono: one for all. Spread: the voices\' LFOs that many degrees apart.' });
  add(a + 3, 'Key Sync', g, 'lfo', on);
  add(a + 4, 'Arp Sync', g, 'lfo', on);
});
{
  const o = 'osc';
  add(14, 'Range', 'Oscillator 1', o, { options: L.range });
  add(19, 'Sawtooth', 'Oscillator 1', o, on);
  add(18, 'Pulse', 'Oscillator 1', o, on);
  add(16, 'PWM Source', 'Oscillator 1', o, { options: L.pwmSource });
  add(25, 'PWM Depth', 'Oscillator 1', o, { help: 'Pulse width 50 to 99 %.' });
  add(22, 'Pitch Mod Source', 'Oscillator 1', o, { options: L.pitchSource });
  add(21, 'Pitch Mod Depth', 'Oscillator 1', o, { help: 'Up to 36 semitones.' });
  add(23, 'Aftertouch > Pitch Mod', 'Oscillator 1', o);
  add(24, 'Mod Wheel > Pitch Mod', 'Oscillator 1', o);
  add(38, 'Pitch Mod To', 'Oscillator 1', o, { options: L.pitchTo });
  add(15, 'Range', 'Oscillator 2', o, { options: L.range });
  add(26, 'Level', 'Oscillator 2', o, { help: '0 = off; -48 to 0 dB.' });
  add(27, 'Pitch', 'Oscillator 2', o, { format: (v) => (v === 0 ? '-12 st' : v === 255 ? '+12 st' : v === 128 ? '0' : String(v)), help: '0 = -12 semitones, 128 = the pitch of oscillator 1, 255 = +12 semitones; finer near the middle.' });
  add(17, 'Tone Mod Source', 'Oscillator 2', o, { options: L.pwmSource });
  add(28, 'Tone Mod Depth', 'Oscillator 2', o);
  add(32, 'Pitch Mod Source', 'Oscillator 2', o, { options: L.pitchSource });
  add(29, 'Pitch Mod Depth', 'Oscillator 2', o, { help: 'Up to 36 semitones.' });
  add(30, 'Aftertouch > Pitch Mod', 'Oscillator 2', o);
  add(31, 'Mod Wheel > Pitch Mod', 'Oscillator 2', o);
  add(20, 'Oscillator Sync', 'Mixer', o, on);
  add(33, 'Noise Level', 'Mixer', o, { help: '0 = off; -48 to 0 dB.' });
  const f = 'filter';
  add(39, 'Frequency', 'VCF', f, { help: '50 Hz to 20 kHz.' });
  add(41, 'Resonance', 'VCF', f);
  add(51, 'Slope', 'VCF', f, { options: L.poles });
  add(42, 'Envelope Depth', 'VCF', f);
  add(50, 'Envelope Polarity', 'VCF', f, { options: L.polarity });
  add(43, 'Envelope Velocity', 'VCF', f);
  add(49, 'Keyboard Tracking', 'VCF', f);
  add(44, 'Pitch Bend > Frequency', 'VCF', f);
  add(46, 'LFO', 'VCF LFO', f, { options: L.lfo });
  add(45, 'LFO Depth', 'VCF LFO', f);
  add(47, 'Aftertouch > LFO', 'VCF LFO', f);
  add(48, 'Mod Wheel > LFO', 'VCF LFO', f);
  add(40, 'High-pass Frequency', 'High-pass', f, { help: '20 Hz to 2 kHz.' });
  add(52, 'Bass Boost', 'High-pass', f, on);
  add(80, 'Level', 'VCA', f, { help: '-12 to +6 dB.' });
  add(81, 'Envelope Depth', 'VCA', f);
  add(82, 'Envelope Velocity', 'VCA', f);
  add(83, 'Pan Spread', 'VCA', f, bip);
}
const ENVS = [['VCA Envelope', 53], ['VCF Envelope', 62], ['Mod Envelope', 71]];
for (const [g, a] of ENVS) {
  ['Attack', 'Decay', 'Sustain', 'Release'].forEach((s, i) => add(a + i, s, g, 'env'));
  add(a + 4, 'Trigger', g, 'env', { options: L.envTrigger });
  ['Attack Curve', 'Decay Curve', 'Sustain Curve', 'Release Curve'].forEach((s, i) => add(a + 5 + i, s, g, 'env'));
}
{
  const v = 'voice';
  add(85, 'Polyphony', 'Voices', v, { options: L.polyphony });
  add(87, 'Unison Detune', 'Voices', v, { help: '0 to 50 cents.' });
  add(84, 'Note Priority', 'Voices', v, { options: L.priority });
  add(86, 'Envelope Trigger', 'Voices', v, { options: L.trigger });
  add(92, 'Osc Key Down Reset', 'Voices', v, on);
  add(35, 'Mode', 'Portamento', v, { options: L.porta });
  add(34, 'Time', 'Portamento', v, { help: '0 to 10 seconds.' });
  add(91, 'Oscillator Balance', 'Portamento', v, bip);
  add(36, 'Bend Up', 'Pitch', v, { ...bend(36), help: 'Semitones.' });
  add(37, 'Bend Down', 'Pitch', v, { ...bend(37), help: 'Semitones.' });
  add(241, 'Transpose', 'Pitch', v, { min: 80, max: 176, format: signed, help: 'Semitones.' });
  add(88, 'Oscillator Drift', 'Drift', v);
  add(89, 'Parameter Drift', 'Drift', v);
  add(90, 'Drift Rate', 'Drift', v);
  add(240, 'Category', 'Program', v, { options: L.category });
}
/** The matrix destinations with the names of the effects' parameters in the program's own slots. */
const destCache = new Map();
export function modDestinations(d) {
  const types = FX_AT.map((a) => d[a]);
  const key = types.join();
  if (!destCache.has(key)) {
    if (destCache.size > 40) destCache.clear();
    destCache.set(key, L.modDest.map((t, v) => {
      const i = v - 78; // 78-125: 4 x 12 effect parameters
      const p = i >= 0 && i < 48 ? FX[types[Math.floor(i / 12)]]?.params[i % 12] : null;
      return [v, p ? `${t} (${p[0]})` : t];
    }));
  }
  return destCache.get(key);
}
for (let i = 0; i < 8; i++) {
  const a = 93 + 3 * i;
  add(a, `Mod ${i + 1} Source`, 'Modulation Matrix', 'mod', { options: L.modSource });
  add(a + 1, `Mod ${i + 1} Destination`, 'Modulation Matrix', 'mod', { options: list(L.modDest), dynamic: (d) => ({ options: modDestinations(d) }) });
  add(a + 2, `Mod ${i + 1} Depth`, 'Modulation Matrix', 'mod', bip);
}
{
  const s = 'seq';
  add(117, 'Sequencer', 'Control Sequencer', s, on);
  add(118, 'Clock Divider', 'Control Sequencer', s, { options: L.seqClock });
  add(119, 'Length', 'Control Sequencer', s, { min: 0, max: 30, format: (v) => `${v + 2} steps` });
  add(120, 'Swing', 'Control Sequencer', s, { min: 0, max: 25, format: (v) => `${50 + v}%` });
  add(121, 'Key Sync & Loop', 'Control Sequencer', s, { options: L.seqLoop });
  add(122, 'Slew Rate', 'Control Sequencer', s);
  for (let i = 0; i < STEPS; i++) add(SEQ_AT + i, `Step ${i + 1}`, 'Control Sequence', s, { min: 0, max: 255, format: (v) => (v ? signed(v) : 'Skip'), help: 'Skip: the step is left out.' });
  const r = 'arp';
  add(155, 'Arpeggiator', 'Arpeggiator', r, on);
  add(161, 'Hold', 'Arpeggiator', r, on);
  add(159, 'Key Sync', 'Arpeggiator', r, on);
  add(156, 'Mode', 'Arpeggiator', r, { options: L.arpMode });
  add(164, 'Octaves', 'Arpeggiator', r, { options: [1, 2, 3, 4, 5, 6].map((n, v) => [v, String(n)]) });
  add(157, 'Rate', 'Arpeggiator', r, { min: 0, max: 255, format: (v) => `${v + 20} BPM` });
  add(158, 'Clock Divider', 'Arpeggiator', r, { options: L.arpClock });
  add(160, 'Gate Time', 'Arpeggiator', r);
  add(163, 'Swing', 'Arpeggiator', r, { min: 0, max: 25, format: (v) => `${50 + v}%` });
  add(162, 'Pattern', 'Arpeggiator', r, { options: PATTERNS });
}
add(165, 'Routing', 'Effects', 'fx', { options: L.routing });
add(222, 'Mode', 'Effects', 'fx', { options: L.fxMode, help: 'Insert: the synth runs through the effects. Send: they are added to it.' });
const FX_TYPES = FX.map((f, v) => [v, f.name]);
FX_AT.forEach((a, s) => {
  const g = `Effect ${s + 1}`;
  add(a, 'Type', g, 'fx', {
    options: FX_TYPES, relayout: true, help: 'A new type starts with its own start values.',
    set: (d, v) => { if (d[a] === v) return; d[a] = v; loadFx(d, s); },
    send: (v, ctx, d) => Array.from({ length: 13 }, (_, k) => nrpn(ch(ctx), a + k, d[a + k])).flat(),
  });
  for (let k = 0; k < 12; k++) {
    add(a + 1 + k, `Parameter ${k + 1}`, g, 'fx', {
      min: 0, max: 255,
      dynamic: (d) => {
        const p = FX[d[a]]?.params[k];
        if (!p) return { hidden: true };
        const max = Math.abs(p[3]) - 1;
        const help = p[7] ? `Modulation destination: Effect ${s + 1} parameter ${k + 1}.` : undefined;
        return p[8] ? { label: p[0], options: list(p[8]), control: 'select', help } : { label: p[0], max, format: (v) => fxText(p, v), help };
      },
    });
  }
  add(218 + s, 'Output Gain', g, 'fx', { min: 0, max: 150, dynamic: (d) => (d[a] ? {} : { hidden: true }) });
});
/** Slot s's twelve parameters at the start values of its type. */
function loadFx(d, s) {
  const a = FX_AT[s];
  const ps = FX[d[a]]?.params || [];
  for (let k = 0; k < 12; k++) d[a + 1 + k] = ps[k] ? Math.min(ps[k][6], Math.abs(ps[k][3]) - 1) : 0; // two start values of the application lie past the last step
}

const SECTIONS = [['osc', 'Oscillators'], ['filter', 'Filter & VCA'], ['env', 'Envelopes'], ['lfo', 'LFOs'], ['mod', 'Mod Matrix'], ['fx', 'Effects'], ['arp', 'Arpeggiator'], ['seq', 'Control Sequencer'], ['voice', 'Voices & Pitch']]
  .map(([key, label]) => ({ key, label }));
const LAYOUT = SECTIONS.flatMap(({ key }) => [...GROUPS[key]].map((group) => {
  if (group === 'Control Sequence') return { group, wide: true };
  if (group === 'Modulation Matrix') return { group, wide: true, rows: Array.from({ length: 8 }, (_, i) => ({ label: String(i + 1), keys: [0, 1, 2].map((k) => `p${93 + 3 * i + k}`) })) };
  return { group };
}));
const envelope = (a) => ({ envelope: { keys: { attack: `p${a}`, decay: `p${a + 1}`, sustain: `p${a + 2}`, release: `p${a + 3}` } } });
const seqLane = {
  wide: true, note: 'Steps after Length are dimmed. Use it as the source Control sequencer in the Mod Matrix.',
  pattern: ({ data, params }) => ({
    length: STEPS, end: Math.min(STEPS, data[119] + 2), stepLabel: (i) => String(i + 1),
    lanes: [{ label: 'Value', kind: 'bar', min: 0, max: 255, zero: 128, names: { 0: 'Skip' }, steps: Array.from({ length: STEPS }, (_, i) => params.find((p) => p.key === `p${SEQ_AT + i}`)) }],
  }),
};
const GROUP_INFO = { ...Object.fromEntries(ENVS.map(([g, a]) => [g, envelope(a)])), 'Control Sequence': seqLane, ...Object.fromEntries(FX_AT.map((a, s) => [`Effect ${s + 1}`, { envelope: false }])) };
const GENERATOR = {
  parts: [
    ['osc', 'Oscillators', ['Oscillator 1', 'Oscillator 2', 'Mixer']], ['filter', 'Filters', ['VCF', 'VCF LFO', 'High-pass']], ['amp', 'VCA', ['VCA', 'VCA Envelope']],
    ['fenv', 'VCF Envelope', ['VCF Envelope']], ['menv', 'Mod Envelope', ['Mod Envelope']], ['lfo', 'LFOs', ['LFO 1', 'LFO 2']], ['mod', 'Mod Matrix', ['Modulation Matrix']],
    ['fx', 'Effects', ['Effects', 'Effect 1', 'Effect 2', 'Effect 3', 'Effect 4']], ['arp', 'Arpeggiator', ['Arpeggiator']], ['seq', 'Control Sequencer', ['Control Sequencer', 'Control Sequence']],
    ['voice', 'Voices & Pitch', ['Voices', 'Portamento', 'Pitch', 'Drift']],
  ].map(([key, label, groups]) => ({ key, label, groups })),
  exclude: ['p240', 'p155', 'p161'],
  shorter: true,
};

// ------------------------------------------------------------------ globals: the ones the application names
const CH_RX = [[0, 'All'], ...Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)])];
const CH_TX = [[0, 'As receive (RxCh)'], ...CH_RX.slice(1)];
const PROG = ['Receive (RX)', 'Transmit (TX)', 'Both (RX-TX)', 'None'];
const CTRL = ['Off', 'CC', 'NRPN'];
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTES = Array.from({ length: 128 }, (_, v) => [v, `${NOTE_NAMES[v % 12]}${Math.floor(v / 12) - 1} (${v})`]);
const port = (group, at, a, b) => [
  [at, 'Receive Channel', group, { options: CH_RX }], [at + 1, 'Transmit Channel', group, { options: CH_TX }], [at + 2, 'Program Change', group, { options: PROG }],
  [at + 3, 'Control', group, { options: CTRL, help: 'What the knobs send. NRPN: this editor follows them.' }], [at + 4, a, group, on], [at + 5, b, group, on]];
export const GLOBALS = [
  [2, 'Device ID', 'Connection', { options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), help: 'The number this editor addresses the DeepMind with (Connect page).' }],
  ...port('MIDI', 4, 'Soft Thru', 'MIDI > USB Thru'), [10, 'MIDI > Wi-Fi Thru', 'MIDI', on],
  ...port('USB', 12, 'USB > MIDI Thru', 'USB > Wi-Fi Thru'),
  ...port('Wi-Fi', 19, 'Wi-Fi > MIDI Thru', 'Wi-Fi > USB Thru'),
  [31, 'Global Tune', 'Tuning', { min: 0, max: 255, format: (v) => `${signed(v)} cents` }],
  [53, 'Transpose', 'Tuning', { min: 0, max: 96, format: (v) => (v > 48 ? `+${v - 48}` : String(v - 48)), help: 'Semitones, over all programs.' }],
  [54, 'Pitch Bend Mode', 'Tuning', { options: ['All notes', 'Held notes'] }],
  [47, 'VCA Mode', 'Tuning', { options: ['Transparent', 'Ballsy'] }],
  [0, 'Clock', 'Arpeggiator & Clock', { options: ['Internal', 'MIDI (auto)', 'USB (auto)'] }], [45, 'Transmit Clock', 'Arpeggiator & Clock', on], [1, 'Arp to MIDI', 'Arpeggiator & Clock', on],
  [38, 'Arp Parameters', 'Arpeggiator & Clock', { options: ['Program', 'Global'] }],
  [32, 'Pedal', 'Pedals', { options: ['Foot control', 'Mod wheel', 'Breath', 'Volume', 'Expression', 'Portamento time', 'Aftertouch'] }],
  [33, 'Sustain Input', 'Pedals', { options: ['Normally open', 'Normally closed', 'Tap, normally open', 'Tap, normally closed', 'Arp + gate', 'Arp - gate', 'Seq + gate', 'Seq - gate', 'Arp & seq + gate', 'Arp & seq - gate'] }],
  [46, 'Mode', 'Pedals', { options: ['Sustain', 'Sostenuto'] }],
  [48, 'Poly Chain', 'Poly Chain', on], [49, 'Program Link', 'Poly Chain', on], [50, 'Key Range', 'Poly Chain', on], [51, 'Range Lower', 'Poly Chain', { options: NOTES }], [52, 'Range Upper', 'Poly Chain', { options: NOTES }],
].map(([at, label, group, more]) => {
  const p = { key: `g${at}`, label, group, offset: at, size: 1, number: at, nrpn: GLOBAL_NRPN + at, ...more, get: (d) => d[at], set: (d, v) => { d[at] = v; } };
  if (typeof more.options?.[0] === 'string') p.options = list(more.options);
  if (more.options === L.offOn) p.control = 'switch';
  if (p.max !== undefined) p.control = 'knob';
  return p;
});

// ------------------------------------------------------------------ user arpeggio patterns: length, 32 velocities, 32 gates
export const PATTERN_PARAMS = [{ key: 'length', label: 'Length', group: 'Pattern', offset: 0, size: 1, number: 0, min: 0, max: 31, control: 'knob', relayout: true, format: (v) => `${v + 1} steps`, get: (d) => d[0], set: (d, v) => { d[0] = v; } }];
for (const [k, label, at] of [['v', 'Velocity', 1], ['g', 'Gate', 33]]) {
  for (let i = 0; i < STEPS; i++) {
    PATTERN_PARAMS.push({ key: `${k}${i + 1}`, label: `Step ${i + 1} ${label}`, group: 'Steps', offset: at + i, size: 1, number: at + i, min: 0, max: k === 'v' ? 127 : 255, control: 'knob', get: (d) => d[at + i], set: (d, v) => { d[at + i] = v; } });
  }
}
const patternSteps = {
  wide: true,
  pattern: ({ data, params }) => {
    const lane = (k) => Array.from({ length: STEPS }, (_, i) => params.find((p) => p.key === `${k}${i + 1}`));
    return { length: STEPS, end: Math.min(STEPS, data[0] + 1), stepLabel: (i) => String(i + 1),
      lanes: [{ label: 'Velocity', kind: 'bar', min: 0, max: 127, zero: 0, steps: lane('v') }, { label: 'Gate', kind: 'bar', min: 0, max: 255, zero: 0, steps: lane('g') }] };
  },
};
const initPattern = () => Uint8Array.from([15, ...Array(32).fill(100), ...Array(32).fill(128)]);

// ------------------------------------------------------------------ messages
const msg = (dev, cmd, ...rest) => [...HEAD, dev & 15, cmd, ...rest, 0xf7];
const packed = (d, size) => packMS(Uint8Array.from({ length: size }, (_, i) => d[i] ?? 0));
export const requestProgram = (dev, b, p) => msg(dev, 0x01, b & 7, p & 0x7f);
export const requestEdit = (dev) => msg(dev, 0x03);
export const requestGlobals = (dev) => msg(dev, 0x05);
export const requestPattern = (dev, n) => msg(dev, 0x07, n & 31);
export const requestEditPattern = (dev) => msg(dev, 0x0e);
export const programFrame = (d, dev, b, p, v = VERSION) => msg(dev, 0x02, v, b & 7, p & 0x7f, ...packed(d.subarray(0, PROGRAM_SIZE), RAW_PROGRAM));
export const editFrame = (d, dev, v = VERSION) => msg(dev, 0x04, v, ...packed(d.subarray(0, PROGRAM_SIZE), RAW_PROGRAM));
const padded = (d, n) => { const x = packMS(d); while (x.length < n) x.push(0); return x; };
export const patternFrame = (d, dev, n, v = VERSION) => msg(dev, 0x08, v, n & 31, ...padded(d, 80));
export const globalsFrame = (d, dev, v = VERSION) => msg(dev, 0x06, v, ...padded(d, 64));

const ours = (raw) => raw?.[0] === 0xf0 && HEAD.every((x, i) => raw[i] === x) && raw[raw.length - 1] === 0xf7;
const cmd = (raw) => (ours(raw) ? raw[6] : -1);
const PACKED_PROGRAM = 278; // the manual's count; units send 280
export const isProgram = (raw) => cmd(raw) === 0x02 && raw.length >= 11 + PACKED_PROGRAM - 1 && raw[8] < 8 && raw[9] < 128;
export const isEdit = (raw) => cmd(raw) === 0x04 && raw.length >= 9 + PACKED_PROGRAM - 1;
export const isPattern = (raw) => cmd(raw) === 0x08 && raw.length >= 85;
/** The edited pattern comes back as 0F (the application) or as an 08 without a number (the manual). */
export const isEditPattern = (raw) => (cmd(raw) === 0x0f || (cmd(raw) === 0x08 && raw.length < 90)) && raw.length >= 84;
export const isGlobals = (raw) => cmd(raw) === 0x06;
export function decodeProgram(raw) {
  if (isProgram(raw)) return { bank: raw[8], prog: raw[9], data: unpackMS(raw.slice(10, -1), PROGRAM_SIZE) };
  if (isEdit(raw)) return { data: unpackMS(raw.slice(8, -1), PROGRAM_SIZE) };
  throw new Error('Not a DeepMind program message.');
}
const numbered = (raw) => raw.length >= 90;
export const decodePattern = (raw) => unpackMS(raw.slice(cmd(raw) === 0x08 && numbered(raw) ? 9 : 8, -1), PATTERN_SIZE);
export function decodeGlobals(raw) {
  if (raw.length < 8 + 63 + 1) throw new Error('The globals of an older firmware (before 1.1): this page reads those of 1.1 and later.');
  return unpackMS(raw.slice(8, -1), GLOBAL_SIZE);
}
const chars = (d) => { const e = d.indexOf(0); return String.fromCharCode(...Array.from(e < 0 ? d : d.subarray(0, e), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd(); };
export const nameOf = (d) => chars(d.subarray(NAME_AT, NAME_AT + NAME_LENGTH));
export function setName(d, text) {
  const t = String(text).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[NAME_AT + i] = c >= 32 && c < 127 ? c : 32; }
  d[NAME_AT + NAME_LENGTH] = 0;
  return d;
}
export const initProgram = () => Uint8Array.from(DEFAULT_PROGRAM);

// identity: F0 7E id 06 02 00 20 32 20 00 01 00 <minor * 16 + major> 00 <voice major> <voice minor> F7
const isIdentity = (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[5] === 0x00 && raw[6] === 0x20 && raw[7] === 0x32 && raw[8] === 0x20 && raw[9] === 0x00;
const identityReply = (dev) => [0xf0, 0x7e, dev & 15, 0x06, 0x02, 0x00, 0x20, 0x32, 0x20, 0x00, 0x01, 0x00, 0x11, 0x00, 1, 1, 0xf7];

// ------------------------------------------------------------------ translator
const FAMILY = 'behringer-deepmind';
const u = (v, max = 255) => Math.round((v / max) * 1000) / 1000;
const RANGE_OCT = [-12, 0, 12];
const LFO_WAVE = ['sine', 'triangle', 'square', 'saw', 'saw-down', 'sample-hold', 'sample-hold'];
const FX_KIND = { chorus: 10, flanger: 11, phaser: 9, delay: 13, reverb: 1 };
const MONO_MODES = new Set([6, 7, 8, 9, 10]);
const UNISON = new Set([1, 2, 3, 4, 5]);
function toCommon(d) {
  const env = (a) => ({ attack: u(d[a]), decay: u(d[a + 1]), sustain: u(d[a + 2]), release: u(d[a + 3]) });
  const osc = [];
  const one = { coarse: RANGE_OCT[d[14]] ?? 0, fine: 0 };
  if (d[19]) osc.push({ wave: 'saw', level: 1, ...one });
  if (d[18]) osc.push({ wave: 'square', level: 1, pulseWidth: d[16] === 0 ? u(d[25]) : 0, ...one });
  if (d[26]) { const st = ((d[27] - 128) / 127) * 12; osc.push({ wave: 'square', level: u(d[26]), coarse: (RANGE_OCT[d[15]] ?? 0) + Math.round(st), fine: Math.round((st - Math.round(st)) * 100), sync: !!d[20] }); }
  if (d[33]) osc.push({ wave: 'noise', level: u(d[33]) });
  const effect = (kinds) => FX_AT.map((a) => d[a]).find((t) => kinds.includes(t));
  const effects = {};
  const m = effect([9, 10, 11, 17]);
  if (m) effects.modulation = { type: { 9: 'phaser', 10: 'chorus', 11: 'flanger', 17: 'chorus' }[m] };
  if (effect([12, 13, 14, 15, 21, 25, 34])) effects.delay = { type: 'delay' };
  if (effect([1, 2, 3, 4, 5, 6, 22, 23, 24, 25, 26, 27, 28])) effects.reverb = { type: 'reverb' };
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d),
    voice: { mode: MONO_MODES.has(d[85]) ? 'mono' : UNISON.has(d[85]) ? 'unison' : 'poly', portamento: { on: d[34] > 0, time: u(d[34]) }, bendUp: (d[36] << 24) >> 24, bendDown: (d[37] << 24) >> 24, unisonDetune: Math.round((d[87] / 255) * 50) },
    osc,
    filter: { type: 'lpf', slope: d[51] ? 12 : 24, cutoff: u(d[39]), resonance: u(d[41]), keyTrack: u(d[49]), envDepth: (d[50] ? 1 : -1) * u(d[42]), lfo1: d[46] ? 0 : u(d[45]), lfo2: d[46] ? u(d[45]) : 0, env: env(62) },
    amp: { level: u(d[80]), env: env(53) },
    lfo: [0, 7].map((a) => ({ wave: LFO_WAVE[d[a + 2]] ?? 'triangle', rate: u(d[a]), fade: u(d[a + 1]) })),
    ...(Object.keys(effects).length ? { effects } : {}),
    extra: { family: FAMILY, model: 'behringer-deepmind-12', program: toBase64(d.slice(0, PROGRAM_SIZE)), match: hashBytes(d.slice(0, PROGRAM_SIZE)) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (at, x, what, max = 255) => { if (!Number.isFinite(x)) return; d[at] = Math.max(0, Math.min(max, Math.round(x))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  const oscs = (c.osc || []).filter((o) => o && o.on !== false);
  const tuned = oscs.filter((o) => o.wave !== 'noise');
  // oscillator 1 plays its sawtooth and its pulse together: a saw and a pulse at one pitch are both its
  const pitch = (o) => (o.coarse ?? o.semitone ?? 0) * 100 + (o.fine ?? o.cents ?? 0);
  const isPulse = (o) => o.wave === 'square' || o.wave === 'pulse';
  const both = tuned.length > 1 && pitch(tuned[0]) === pitch(tuned[1]) && ((tuned[0].wave === 'saw' && isPulse(tuned[1])) || (tuned[1].wave === 'saw' && isPulse(tuned[0])));
  if (both) { const p = tuned.find(isPulse); tuned.splice(0, 2, { ...p, both: true }); }
  const noise = oscs.find((o) => o.wave === 'noise');
  set(33, noise ? (noise.level ?? 0.5) * 255 : 0, noise ? 'noise' : null);
  const place = (coarse) => { // the range that leaves the smallest pitch
    const x = Number.isFinite(coarse) ? coarse : 0;
    const k = x <= -12 ? 0 : x >= 12 ? 2 : 1;
    return [k, x - RANGE_OCT[k]];
  };
  if (tuned[0]) {
    const o = tuned[0];
    const pulse = ['square', 'pulse', 'triangle', 'sine'].includes(o.wave);
    d[18] = pulse ? 1 : 0; d[19] = pulse && !o.both ? 0 : 1;
    const [k, rest] = place(o.coarse ?? o.semitone);
    d[14] = k;
    if (rest) r.approximated.push('oscillator 1: pitch to the nearest octave');
    if (o.pulseWidth != null) { d[16] = 0; set(25, o.pulseWidth * 255); }
    r.mapped.push('oscillator 1');
    if (!['saw', 'square', 'pulse'].includes(o.wave)) r.approximated.push(`oscillator 1: ${o.wave} -> ${pulse ? 'pulse' : 'sawtooth'}`);
  } else { d[18] = 0; d[19] = 0; }
  const second = tuned[1];
  if (second) {
    const [k, rest] = place(second.coarse ?? second.semitone);
    d[15] = k;
    set(27, 128 + ((rest + (second.fine ?? second.cents ?? 0) / 100) / 12) * 127);
    set(26, (second.level ?? 1) * 255, 'oscillator 2');
    d[20] = second.sync ? 1 : 0;
    if (second.wave !== 'square') r.approximated.push('oscillator 2: its one wave is a square');
  } else d[26] = 0;
  if (tuned.length > 2) r.dropped.push('more than two oscillators');
  const f = c.filter || {};
  set(39, (f.cutoff ?? 1) * 255, 'cutoff'); set(41, (f.resonance ?? 0) * 255, 'resonance');
  if (f.slope) d[51] = f.slope <= 12 ? 1 : 0;
  if (f.keyTrack != null) set(49, Math.abs(f.keyTrack) * 255);
  if (f.envDepth != null) { d[50] = f.envDepth < 0 ? 0 : 1; set(42, Math.abs(f.envDepth) * 255, 'filter envelope depth'); }
  if (f.lfo1 || f.lfo2) { d[46] = Math.abs(f.lfo2 || 0) > Math.abs(f.lfo1 || 0) ? 1 : 0; set(45, Math.abs(d[46] ? f.lfo2 : f.lfo1) * 255, 'filter LFO'); }
  if (f.type && f.type !== 'lpf') r.approximated.push(`filter ${f.type} -> low-pass`);
  for (const [a, e, w] of [[62, f.env, 'filter'], [53, c.amp?.env, 'amp']]) if (e) ['attack', 'decay', 'sustain', 'release'].forEach((s, i) => { if (e[s] != null) set(a + i, e[s] * 255, `${w} ${s}`); });
  if (c.amp?.level != null) set(80, c.amp.level * 255, 'level');
  const v = c.voice || {};
  if (v.mode) d[85] = v.mode === 'poly' ? 0 : v.mode === 'unison' ? 1 : 6;
  if (v.portamento) set(34, v.portamento.on === false ? 0 : (v.portamento.time ?? 0) * 255, 'portamento');
  if (v.unisonDetune != null) set(87, (Math.abs(v.unisonDetune) / 50) * 255);
  for (const [at, x] of [[36, v.bendUp], [37, v.bendDown]]) if (Number.isFinite(x)) d[at] = Math.max(-24, Math.min(24, Math.round(Math.abs(x)))) & 0xff;
  (Array.isArray(c.lfo) ? c.lfo : c.lfo ? [c.lfo] : []).slice(0, 2).forEach((l, i) => {
    if (!l) return;
    const a = 7 * i;
    if (l.rate != null) set(a, l.rate * 255, `LFO ${i + 1} rate`);
    if (l.fade != null) set(a + 1, l.fade * 255);
    const w = LFO_WAVE.indexOf(l.wave === 'random' ? 'sample-hold' : l.wave);
    if (w >= 0) d[a + 2] = w;
  });
  const want = [c.effects?.modulation && (Object.keys(FX_KIND).find((k) => String(c.effects.modulation.type).toLowerCase().includes(k)) || 'chorus'), c.effects?.delay && 'delay', c.effects?.reverb && 'reverb'].filter(Boolean);
  want.forEach((k, i) => { d[FX_AT[i]] = FX_KIND[k]; loadFx(d, i); r.approximated.push(`effect ${i + 1}: ${k} at its start values`); });
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { id: 0, edit: initProgram(), programs: new Map(), patterns: new Map(), globals: Uint8Array.from(GLOBAL_INIT), editPattern: initPattern(), nrpn: [0, 0, 0] };
  const program = (b, p) => st.programs.get(`${b}:${p}`) || setName(initProgram(), `Program ${progLabel(b, p)}`);
  return {
    state: st,
    handle(b) {
      if (isIdentityRequest(b)) return [identityReply(st.id)];
      if ((b[0] & 0xf0) === 0xb0) {
        if (b[1] === 99) st.nrpn[0] = b[2]; if (b[1] === 98) st.nrpn[1] = b[2]; if (b[1] === 6) st.nrpn[2] = b[2];
        if (b[1] === 38) {
          const n = st.nrpn[0] * 128 + st.nrpn[1];
          const v = (st.nrpn[2] * 128 + b[2]) & 0xff;
          if (n < PROGRAM_SIZE) st.edit[n] = n === 36 || n === 37 ? (v - 24) & 0xff : v;
          else if (n >= GLOBAL_NRPN && n < GLOBAL_NRPN + GLOBAL_SIZE) st.globals[n - GLOBAL_NRPN] = v;
          else if (n >= PATTERN_NRPN && n < PATTERN_NRPN + PATTERN_SIZE) st.editPattern[n - PATTERN_NRPN] = v;
        }
        return null;
      }
      if (!ours(b) || b[5] !== st.id) return null;
      const c = b[6];
      if (c === 0x01) return [programFrame(program(b[7], b[8]), st.id, b[7], b[8])];
      if (c === 0x03) return [editFrame(st.edit, st.id)];
      if (c === 0x05) return [globalsFrame(st.globals, st.id)];
      if (c === 0x07) return [patternFrame(st.patterns.get(b[7]) || initPattern(), st.id, b[7])];
      if (c === 0x0e) return [msg(st.id, 0x0f, VERSION, ...padded(st.editPattern, 80))];
      if (isProgram(b)) { const { bank, prog, data } = decodeProgram(b); st.programs.set(`${bank}:${prog}`, data); }
      else if (isEdit(b)) st.edit = decodeProgram(b).data;
      else if (isPattern(b)) st.patterns.set(b[8], decodePattern(b));
      return null;
    },
  };
}

const describe = (raw) => {
  if (!ours(raw)) return null;
  if (isProgram(raw)) return `DeepMind program ${progLabel(raw[8], raw[9])} ${nameOf(decodeProgram(raw).data)}`;
  if (isEdit(raw)) return `DeepMind edit buffer ${nameOf(decodeProgram(raw).data)}`;
  if (isPattern(raw) && numbered(raw)) return `DeepMind user pattern ${raw[8] + 1}`;
  return { 0x01: 'DeepMind program request', 0x03: 'DeepMind edit buffer request', 0x05: 'DeepMind globals request', 0x06: 'DeepMind globals', 0x07: 'DeepMind pattern request', 0x0e: 'DeepMind edit pattern request', 0x0f: 'DeepMind edit pattern' }[raw[6]] ?? null;
};
const CONNECTIVITY = 'GLOBAL > CONNECTIVITY';
const anId = (raw, ctx) => { const x = Uint8Array.from(raw); x[5] = id(ctx); return x; };

export default {
  simulate,
  unitSetup: [
    { name: 'DEVICE ID', value: 'the ID set on the Connect page here', where: CONNECTIVITY, need: 'every read and store.', required: true },
    { name: 'RX-CHANNEL', value: 'the MIDI channel set here', where: `${CONNECTIVITY} > MIDI SETTINGS or USB SETTINGS`, need: 'live changes.' },
    { name: 'MIDI-CTRL', value: 'NRPN', where: `${CONNECTIVITY} > MIDI SETTINGS or USB SETTINGS`, need: 'following the unit\'s own knobs here.' },
  ],
  coverage: 'Edits DeepMind 12, 6 and 12D programs: every one of the 242 program parameters with the maker\'s ranges and names, the four effects with the real values of all 35 types, the modulation matrix, the control sequencer, the 32 user arpeggio patterns and the global settings the maker\'s application shows. Built from the maker\'s manual and application, not yet checked on a unit.',
  sysex: { manufacturer: [0x00, 0x20, 0x32], deviceIdDefault: 0 },
  identity: isIdentity,
  describeIdentity: (raw) => (isIdentity(raw) ? `DeepMind (firmware ${raw[12] & 15}.${raw[12] >> 4})` : null),
  minGap: 20,
  recognise: (raw) => isProgram(raw) || isEdit(raw) || isPattern(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && HEAD.every((x, i) => raw[i] === x),
  isRequest: (raw) => [0x00, 0x01, 0x03, 0x05, 0x07, 0x09, 0x0a, 0x0c, 0x0e].includes(cmd(raw)) && raw.length < 14,
  describe,
  rewriteOnSend: (raw, ctx) => (cmd(raw) >= 0 && raw[5] !== id(ctx) ? [Array.from(anId(raw, ctx))] : null),
  skipOnSend: (raw) => (isGlobals(raw) ? 'global settings (change them on the Global page)' : null),
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    if (isPattern(m) && numbered(m)) return [{ key: String(i), label: `User pattern ${m[8] + 1}`, name: `User pattern ${m[8] + 1}`, object: 'pattern', data: decodePattern(m), msgs: [m] }];
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT, sections: SECTIONS, groupInfo: GROUP_INFO,
      name: nameOf,
      nameField: { length: NAME_LENGTH, help: '16 characters', get: nameOf, set: (d, t) => setName(Uint8Array.from(d), t),
        send: (d, ctx) => Array.from({ length: NAME_LENGTH + 1 }, (_, i) => nrpn(ch(ctx), NAME_AT + i, d[NAME_AT + i])).flat() },
      request: (ctx) => requestEdit(id(ctx)), match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => nrpn(ch(ctx), p.number, data[p.offset]),
      sendAll: { label: 'Send to the edit buffer', build: (data, ctx) => editFrame(data, id(ctx)) },
      toSyx: (data, ctx) => editFrame(data, id(ctx)),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m) || isEdit(m)) return decodeProgram(m).data; return null; },
      slots: {
        label: 'Programs', banks: BANKS, count: 128, slotLabel: progLabel, needs: 'reply',
        fetch: (api, b, i) => api.request(requestProgram(id(api.ctx), b, i), (raw) => isProgram(raw) && raw[8] === b && raw[9] === i, (raw) => decodeProgram(raw).data),
        fetchName: (api, b, i) => api.request(requestProgram(id(api.ctx), b, i), (raw) => isProgram(raw) && raw[8] === b && raw[9] === i, (raw) => nameOf(decodeProgram(raw).data)),
        store: (b, i, ctx, data) => programFrame(data, id(ctx), b, i),
        recall: (b, i, ctx) => [[0xb0 | ch(ctx), 0x00, 0], [0xb0 | ch(ctx), 0x20, b], [0xc0 | ch(ctx), i]],
        writable: () => true,
        note: () => 'Edit reads a program; Store writes the editor\'s program into the slot; Play selects it.',
      },
      toCommon, fromCommon, generator: GENERATOR,
    },
    {
      key: 'pattern', page: 'Arp Patterns', icon: '▦', label: 'User pattern', size: PATTERN_SIZE, init: initPattern, params: PATTERN_PARAMS, cols: 1, mainlib: false,
      layout: [{ group: 'Pattern' }, { group: 'Steps', wide: true }], groupInfo: { Steps: patternSteps, Pattern: { note: 'A program plays it when its Arpeggiator Pattern is User 1-32.' } },
      name: () => '',
      request: (ctx) => requestEditPattern(id(ctx)), match: isEditPattern, decode: decodePattern,
      sendParam: (p, v, data, ctx) => nrpn(ch(ctx), PATTERN_NRPN + p.offset, v),
      toSyx: (data, ctx) => patternFrame(data, id(ctx), 0),
      fromSyx: (msgs) => { const m = msgs.find((x) => isPattern(x) || isEditPattern(x)); return m ? decodePattern(m) : null; },
      slots: {
        label: 'User patterns', banks: [[0, 'User patterns']], count: 32, slotLabel: (b, i) => `User ${i + 1}`, needs: 'reply',
        fetch: (api, b, i) => api.request(requestPattern(id(api.ctx), i), (raw) => isPattern(raw) && numbered(raw) && raw[8] === i, decodePattern),
        store: (b, i, ctx, data) => patternFrame(data, id(ctx), i),
        writable: () => true,
        note: () => 'Edit reads a pattern; Store writes the editor\'s pattern into the slot.',
      },
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_SIZE, init: () => Uint8Array.from(GLOBAL_INIT), params: GLOBALS, cols: 2, mainlib: false,
      layout: ['Connection', 'MIDI', 'USB', 'Wi-Fi', 'Tuning', 'Arpeggiator & Clock', 'Pedals', 'Poly Chain'].map((group) => ({ group })),
      groupInfo: { Connection: { note: 'After a new ID or channel, set the same here on the Connect page.' } },
      name: () => '',
      request: (ctx) => requestGlobals(id(ctx)), match: isGlobals, decode: decodeGlobals,
      sendParam: (p, v, data, ctx) => nrpn(ch(ctx), p.nrpn, v),
      warning: () => 'Read the settings first. Keyboard, panel and display settings are not here: set them on the DeepMind.',
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: (ctx) => requestEdit(id(ctx)), needs: 'reply' },
    { label: 'Globals', bytes: (ctx) => requestGlobals(id(ctx)), needs: 'reply' },
  ],
  fullDump: [
    ...BANKS.flatMap(([b, label]) => Array.from({ length: 128 }, (_, i) => ({ label: `Program ${progLabel(b, i)}`, bytes: (ctx) => requestProgram(id(ctx), b, i), expect: 1, timeout: 3000, seconds: 0.15,
      accept: (raw) => isProgram(raw) && raw[8] === b && raw[9] === i, entry: label }))),
    ...Array.from({ length: 32 }, (_, i) => ({ label: `User pattern ${i + 1}`, bytes: (ctx) => requestPattern(id(ctx), i), expect: 1, timeout: 3000, seconds: 0.1, accept: (raw) => isPattern(raw) && raw[8] === i, entry: 'User patterns' })),
    { label: 'Globals', bytes: (ctx) => requestGlobals(id(ctx)), expect: 1, timeout: 3000, seconds: 0.1, accept: isGlobals, entry: 'Globals' },
  ],
};

export const _test = { simulate, toCommon, fromCommon, identityReply, initPattern, loadFx, GLOBAL_MAX };
