// Waldorf STVC, OS 1.30 (STM32F4), from its update and manual, checked against the OS run in an emulator
// (tools/waldorf/stvc_emu.py). See docs/devices/waldorf-stvc.md.
//
// SysEx F0 3E 1E <device ID, 7F = all> <function> ... <checksum> F7:
//   10 n a sound (64 bytes; 0-125 stores it, 7F = the one playing)   11 the settings (17 bytes, no number)
//   30 a block of the Freezer recording                              70, 76, 77: OS update, never sent
// The checksum makes everything from 3E on add up to 0, 7 bits. There are no requests: the unit sends its dumps from its
// System menu, over USB only, and answers an identity request over USB only.

import { named } from '../../core/model/memmap.js';
import { byteName } from '../generic/namefield.js';
import { toCommon, fromCommon } from './waldorf-stvc-translate.js';
import { demoSounds } from './demo-sounds.js';

export const SIZE = 64;
export const COUNT = 126;
const NAME_AT = 48;
const NAME = 'STVC';
const EDIT = 0x7f;
const HDR = [0xf0, 0x3e, 0x1e];
export const BALANCE_CC = 82; // counts the other way round than the stored byte

// ------------------------------------------------------------------ the parameters
const typed = (text) => { const n = parseInt(text, 10); return Number.isNaN(n) ? undefined : Math.max(0, Math.min(127, n)); };
const near = (names) => ({ format: (v) => `${v} ${names[Math.round((v / 127) * (names.length - 1))]}`, parse: typed });
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`;
const REGISTRATION = near(['Violin', 'Viola', 'Cello', 'Brass', 'Organ', 'Choir']);
const VOICE = near(['F-', 'N', 'Squarish', 'J', 'F+']);
// where each tone starts: below 16 an octave lower, above 96 monophonic, from 112 on blending into Full (OS 08024D50)
const TONE_FROM = [[0, 'Bass'], [12, 'E-Piano'], [35, 'Clavi'], [58, 'Synth'], [81, 'Pluto'], [97, 'Mono'], [120, 'Full']];
const toneName = (v) => TONE_FROM.findLast(([from]) => v >= from)[1];
const knob = { min: 0, max: 127 };
const [S, B, O, F, V, M] = ['Strings', 'Balance', 'Solo', 'Effects', 'Vocoder', 'Modulation wheel'];
const vocoder = (d) => d?.[22] === 1;

// [byte, key, controller, group, label, spec, help]. Ranges, defaults and controllers: OS table 0802D49C
const ROWS = [
  [0, 'registration', 70, S, 'Registration', { ...knob, ...REGISTRATION, dynamic: (d) => (vocoder(d) ? { ...VOICE, help: 'With the vocoder on. F-: lower formants. N: neutral. Squarish: another carrier. J: jitter, a hoarse voice. F+: higher formants' } : {}) },
    'Violin, viola, cello, brass, organ and choir, with every mix between neighbours'],
  [1, 'octave', 71, S, 'Octaves', { options: named(['Base', 'Both', '8va']) }, '8va: an octave higher'],
  [2, 'ensembleType', 74, S, 'Ensemble type', { options: named(['String', 'String + Chorus', 'Chorus']) }],
  [3, 'ensemble', 75, S, 'Ensemble', { options: named(['Off', 'On']), control: 'switch' }],
  [4, 'crescendo', 73, S, 'Crescendo', knob, 'Attack time of the strings'],
  [5, 'release', 72, S, 'Release', knob],
  [6, 'tone', 76, O, 'Tone', { ...knob, format: (v) => `${v} ${toneName(v)}`, parse: typed }, 'Changes smoothly between the names. Below 16 an octave lower, above 96 monophonic'],
  [7, 'tremolo', 77, O, 'Tremolo', knob, 'Depth and speed of the stereo tremolo'],
  [8, 'split', 78, O, 'Split', { options: named(['Low', 'Layer', 'High']) }, 'Low: Solo below the split key. High: from the split key up. Layer: on all keys'],
  [9, 'splitKey', 83, O, 'Split key', { min: 12, max: 120, control: 'list', format: noteName, dynamic: (d) => ({ hidden: d[8] === 1 }) }, 'The lowest key of the upper side'],
  [10, 'sustain', 79, O, 'Envelope', { options: named(['Decay', 'Sustain']) }, 'Decay: the sound dies away while the key is held'],
  [11, 'attack', 80, O, 'Attack', knob, '0-32: a click at the start of each note, loudest at 0. From 33 on the attack gets slower'],
  [12, 'decay', 81, O, 'Decay / Release', knob],
  [13, 'balance', BALANCE_CC, B, 'Balance', { ...knob, format: (v) => (v === 0 ? 'Solo only' : v === 127 ? 'Strings only' : v === 64 ? '64 Both full' : String(v)), parse: typed }, 'Left: Solo. Right: strings. In the middle both are at full level'],
  [14, 'animateDepth', 92, F, 'Animate depth', knob, 'Moves the registration of the strings'],
  [15, 'animateRate', 102, F, 'Animate rate', knob],
  [16, 'phaserDepth', 93, F, 'Phaser depth', knob],
  [17, 'phaserRate', 103, F, 'Phaser rate', knob],
  [18, 'reverbMix', 94, F, 'Reverb mix', knob],
  [19, 'reverbSize', 104, F, 'Reverb size', knob],
  [22, 'vocoder', 85, V, 'Vocoder', { options: named(['Off', 'On']), control: 'switch' }, 'Speak into the microphone and hold a key to hear it'],
  [24, 'freeze', 87, V, 'Freeze', { options: named(['Off', 'On', 'On (2)']), readOnly: true, control: 'list' }, 'Stored with the sound. The Freezer itself starts only with the Freeze button on the unit'],
  [20, 'wheel', 1, M, 'Vibrato', { ...knob, generator: false }, 'The modulation wheel. Its position is stored with the sound'],
];
/** Tweak sources and destinations: [the unit's text, meaning]. */
const SOURCES = [['OFF', ''], ['SET', 'replaces the value'], ['ADD', 'constant'], ['SUB', 'constant'], ['TOUCH+', 'aftertouch'], ['TOUCH-', 'aftertouch'], ['MODW+', 'modulation wheel'], ['MODW-', 'modulation wheel'],
  ['BEND+', 'pitch bend'], ['BEND-', 'pitch bend'], ['EXPR+', 'expression pedal'], ['EXPR-', 'expression pedal'], ['VELC+', 'velocity'], ['VELC-', 'velocity'], ['CTRX+', 'Control X'], ['CTRX-', 'Control X'],
  ['LFO-V', 'vibrato'], ['LFO-T', 'tremolo'], ['LFO-C', 'chorus'], ['LFO-S', 'ensemble, slow'], ['LFO-2', 'ensemble, fast'], ['LFO-A', 'Animate'], ['LFO-P', 'phaser'], ['RAND1', 'random'], ['RAND2', 'random per note']];
const DESTS = [['VIBRATO', 'depth'], ['VIB.RATE', ''], ['REGISTR.', 'registration'], ['REG.EQ', 'string EQ'], ['REG.SHAPE', 'string wave'], ['CRESCENDO', ''], ['RELEASE', ''], ['BALANCE', ''], ['VOLUME', ''], ['PITCH', 'both sections'],
  ['PT.STRING', 'pitch, strings'], ['PT. SOLO', 'pitch, Solo'], ['TONE', ''], ['CUTOFF', 'Solo filter'], ['EMPHASIS', 'Solo filter'], ['ATTACK', 'Solo'], ['DECAY/REL', 'Solo'], ['TREMOLO', 'rate and depth'], ['TRM.DEPTH', 'tremolo'], ['TRM. RATE', 'tremolo'],
  ['MON.GLIDE', 'Mono and Full tones'], ['REV. SIZE', 'reverb'], ['REV. MIX', 'reverb'], ['PHS. RATE', 'phaser'], ['PHS.DEPTH', 'phaser'], ['ANM. RATE', 'Animate'], ['ANM.DEPTH', 'Animate'], ['CHR. RATE', 'chorus'], ['CHR.DEPTH', 'chorus'],
  ['STR. RATE', 'ensemble, slow'], ['STR.DEPTH', 'ensemble, slow'], ['ST2. RATE', 'ensemble, fast'], ['ST2.DEPTH', 'ensemble, fast'], ['V.FORMANT', 'vocoder'], ['V. JITTER', 'vocoder carrier'], ['V. SPEED', 'vocoder'], ['V.IN LEAK', 'voice in the output'],
  ['FRZ.SPEED', 'Freezer'], ['FRZ. POS', 'Freezer position'], ['TWEAK #5', 'amount of tweak 5'], ['BOTTOM', 'low end']];
const texts = (list) => list.map(([t, more], i) => [i, more ? `${t} · ${more}` : t]);
const TWEAK_CC = [20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 33, 34, 35];
const tweak = (k) => `Tweak ${k + 1}`;
const TWEAKS = Array.from({ length: 5 }, (_, k) => {
  const at = 27 + 3 * k; const off = (d) => (d[at] === 0 ? { hidden: true } : {});
  return [
    [at, `tweak${k + 1}Source`, TWEAK_CC[3 * k], tweak(k), 'Source', { options: texts(SOURCES), relayout: true }],
    [at + 1, `tweak${k + 1}Amount`, TWEAK_CC[3 * k + 1], tweak(k), 'Amount', { ...knob, dynamic: off }, k === 4 ? 'Can be moved by another tweak: destination TWEAK #5' : undefined],
    [at + 2, `tweak${k + 1}Dest`, TWEAK_CC[3 * k + 2], tweak(k), 'Destination', { options: texts(DESTS), dynamic: off }],
  ];
}).flat();
export const PARAMS = [...ROWS, ...TWEAKS].map(([offset, key, cc, group, label, spec, help]) => ({ key, cc, offset, group, label, ...spec, ...(help ? { help } : {}) }));
const byCc = new Map(PARAMS.map((p) => [p.cc, p]));
const inRange = (p, v) => v >= (p.min ?? 0) && v <= (p.max ?? p.options.length - 1);
/** The controller for a parameter's value, and back. */
export const ccOf = (p, d) => [p.cc, p.cc === BALANCE_CC ? 127 - d[p.offset] : d[p.offset]];

const nameField = {
  ...byteName({ at: NAME_AT, length: 16 }), allow: (c) => c >= 32 && c <= 0x7a,
  help: 'Letters, digits, spaces and most punctuation. The unit\'s own naming has capitals only', send: (d, ctx) => editMsgs(d, ctx),
};

// Settings (OS table 0802D458, menu texts 080289D0)
export const FACTORY_SETTINGS = Uint8Array.of(16, 64, 64, 2, 2, 1, 1, 1, 1, 1, 0, 0, 6, 0, 1, 2, 0);
const G_LOW = [0, 1, 52, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const G_HIGH = [16, 127, 76, 12, 120, 1, 1, 1, 1, 1, 126, 2, 10, 3, 1, 10, 0];
/** Tenths of a hertz as the unit shows them (its own rounding, 080163B8). */
const hertz = (v) => { const x = v - 64; return ((0x1130 + ((0x3f916 * x + 0x76 * x * x) >> 16)) / 10).toFixed(1); };
const sw = { options: named(['Off', 'On']), control: 'switch' };
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const channelText = (v) => (v < 16 ? String(v + 1) : 'Omni, sends on 1');
const SETTINGS = [
  [0, 'channel', 'MIDI', 'MIDI Channel', { control: 'list', options: Array.from({ length: 17 }, (_, i) => [i, channelText(i)]) }, 'Omni: takes every channel'],
  [0, 'solo', 'MIDI', 'Solo alone on', { readOnly: true, control: 'list', set: () => {}, options: Array.from({ length: 17 }, (_, i) => [i, i < 15 ? `Channel ${i + 2}` : 'Not available']) },
    'Notes on the next channel play only the Solo section, whatever the split. Not with Omni or channel 16'],
  [10, 'deviceId', 'MIDI', 'Device ID', { min: 0, max: 126, input: 'number' }, 'Tells several units apart. The editor\'s own ID is on the Connect page: 127 reaches every unit'],
  [3, 'bend', 'MIDI', 'Pitch Bend Range', { options: Array.from({ length: 13 }, (_, i) => [i, `${i} st`]) }],
  [4, 'controlX', 'MIDI', 'Control X', { min: 0, max: 120, control: 'list', format: (v) => `CC ${v}` }, 'The controller behind the tweak sources CTRX+ and CTRX-'],
  [5, 'txEdits', 'Sending', 'TX Edits', sw, 'Knobs and switches send controllers. The editor follows them'],
  [6, 'txProgram', 'Sending', 'TX Program Change', sw],
  [7, 'txTouch', 'Sending', 'TX Aftertouch', sw],
  [8, 'txKeys', 'Sending', 'TX Keys/Controls', sw, 'Notes, pitch bend and modulation wheel'],
  [9, 'local', 'Sending', 'Local Control', sw, 'Off: the keys do not play the unit itself. On again after every power-on'],
  [11, 'lineIn', 'Inputs', 'Line In', { options: named(['Off (pedal)', 'Speech', 'Carrier']) }, 'What the Pedal/Line input feeds in the vocoder. Off: expression pedal'],
  [15, 'freezeThreshold', 'Inputs', 'Freeze Threshold', { min: 0, max: 10 }],
  [12, 'inputGain', 'Inputs', 'Input Gain', { options: Array.from({ length: 11 }, (_, i) => [i, `+${i * 3} dB`]) }],
  [13, 'lowCut', 'Inputs', 'Input Low-Cut', { options: named(['Off', '10 Hz', '100 Hz', '200 Hz']) }],
  [14, 'micPower', 'Inputs', 'Mic Power', sw, '2.4 V for the supplied gooseneck. Off for a dynamic microphone'],
  [1, 'tuning', 'Tuning', 'Master Tuning', { min: 1, max: 127, format: (v) => `${hertz(v)} Hz` }],
  [2, 'transpose', 'Tuning', 'Transpose', { min: 52, max: 76, format: (v) => `${signed(v - 64)} st` }],
].map(([offset, key, group, label, spec, help]) => ({ key, offset, group, label, ...spec, ...(help ? { help } : {}) }));

// ------------------------------------------------------------------ messages
/** The last byte: everything from 3E on adds up to 0. */
export const check = (bytes) => -bytes.reduce((a, b) => a + b, 0) & 0x7f;
export const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x3e && raw[2] === 0x1e && raw[raw.length - 1] === 0xf7;
/** 10 (a sound), 11 (the settings) or 30 (a Freezer block) for a whole message with a good checksum, else null. */
export function kindOf(raw) {
  if (!isOurs(raw) || check(Array.from(raw.slice(1, -1))) !== 0) return null;
  const k = raw[4];
  if (k === 0x10) return raw.length === 72 && (raw[5] < COUNT || raw[5] === EDIT) ? k : null;
  if (k === 0x11) return raw.length >= 24 ? k : null; // the unit adds 15 zeros
  return k === 0x30 && raw.length >= 10 ? k : null;
}
const dev = (ctx) => ctx?.deviceId ?? EDIT;
const wrap = (id, ...data) => { const x = [0x3e, 0x1e, id, ...data]; return [0xf0, ...x, check(x), 0xf7]; };
export const msg = {
  sound: (n, d, ctx) => wrap(dev(ctx), 0x10, n, ...clean(d)),
  settings: (d, ctx) => wrap(dev(ctx), 0x11, ...d.slice(0, 16), 0),
};
/** The 64 bytes of a sound, each in its range. Byte 21 marks today's numbering of the tweak destinations: always 1. */
export function clean(d) {
  const o = Uint8Array.from(d, (v) => v & 0x7f);
  for (const p of PARAMS) o[p.offset] = Math.max(p.min ?? 0, Math.min(p.max ?? p.options.length - 1, o[p.offset]));
  o[21] = 1;
  for (let i = NAME_AT; i < SIZE; i++) if (o[i] < 32 || o[i] > 0x7a) o[i] = 32;
  return o;
}
export const decodeSound = (raw) => clean(raw.slice(6, 6 + SIZE));
export const decodeSettings = (raw) => Uint8Array.from(FACTORY_SETTINGS, (def, i) => { const v = raw[5 + i]; return i === 16 ? 0 : v < G_LOW[i] || v > G_HIGH[i] ? def : v; });

/** The channel the unit listens on: its own once read (Omni: the one it sends on), else null. */
export function rxChannel(ctx) {
  const g = ctx?.data?.global;
  return g && ctx.loaded?.has?.('global') ? g[0] & 15 : null;
}
const channel = (ctx) => rxChannel(ctx) ?? ctx?.channel ?? 0;
const at = (key) => PARAMS.find((p) => p.key === key);
const REFRESH = [at('tone'), at('attack')];
/** The whole sound for the one playing. OS 1.30 takes a dump without working out Tone, Tremolo, Attack and Decay again:
 *  one controller of each pair makes it do so. */
export const editMsgs = (d, ctx) => { const c = clean(d); return [msg.sound(EDIT, c, ctx), ...REFRESH.map((p) => [0xb0 | channel(ctx), ...ccOf(p, c)])]; };

/** Strings alone with the ensemble on. */
export function initSound() {
  const d = new Uint8Array(SIZE); d[21] = 1; for (const [k, v] of Object.entries({ ensemble: 1, crescendo: 32, release: 64, split: 1, splitKey: 60, sustain: 1, attack: 20, decay: 64 })) d[at(k).offset] = v;
  return nameField.set(d, 'Init');
}
const soundName = (d) => nameField.get(d);

// ------------------------------------------------------------------ what the unit sends from its System menu
const OPEN = 'On the unit hold Tweak and press A, go to Action... with the + button';
const stepsFor = (what) => `${OPEN}, turn the dial to "${what}" and press Yes (+).`;
const STEPS = { all: stepsFor('Dump all sounds?'), sound: stepsFor('Dump soundbuffer?'), global: stepsFor('Dump Globals?') };

/** Wait for what the user starts there. take(raw): undefined to go on waiting. */
function waitFor(api, what, take, stop) {
  const tr = api.g?.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open to receive from the STVC.'));
  api.toast?.(`${STEPS[what]} Waiting for it...`, 'info', 20000);
  return new Promise((resolve, reject) => {
    let off = null, tick = null;
    const end = (f, v) => { clearInterval(tick); off?.(); f(v); };
    let until = Date.now() + 60000;
    tick = setInterval(() => { if (stop?.()) end(resolve, null); else if (Date.now() > until) end(reject, new Error(`Nothing arrived over USB. ${STEPS[what]}`)); }, 250);
    off = tr.on('sysex', (raw) => { if (kindOf(raw) === null) return; until = Date.now() + 60000; const v = take(raw); if (v !== undefined) end(resolve, v); });
    if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel(what).forEach((m) => tr._reply(m, 200)); // the demo's panel
  });
}
/** The unit's sounds from its last whole dump, kept 10 minutes and changed with every store. */
const unit = { at: 0, sounds: null, of: null };
const kept = (api) => (unit.sounds && unit.of === api.g?.transport && Date.now() - unit.at < 600000 ? unit.sounds : null);
async function readAll(api, onSound, stop) {
  const got = new Map();
  await waitFor(api, 'all', (raw) => {
    if (kindOf(raw) !== 0x10 || raw[5] === EDIT) return undefined;
    const d = decodeSound(raw); got.set(raw[5], d); onSound?.(raw[5], d);
    return got.size === COUNT ? true : undefined;
  }, stop);
  if (got.size === COUNT) Object.assign(unit, { at: Date.now(), sounds: got, of: api.g?.transport });
  return got;
}

// ------------------------------------------------------------------ demo mode: an STVC in memory
export function simulate() {
  const blank = initSound, vocoder = (d, i) => { d[at('vocoder').offset] = 1; return nameField.set(d, `Demo Vocoder ${i + 1}`); };
  const mem = [...demoSounds(COUNT / 3, (p) => fromCommon(p, blank()).data), ...demoSounds(8, (p) => fromCommon(p, blank()).data).map(vocoder)];
  const st = { mem: Array.from({ length: COUNT }, (_, i) => mem[i] ?? blank()), edit: Uint8Array.from(mem[0]), global: Uint8Array.from(FACTORY_SETTINGS) };
  return {
    state: st, blank,
    /** What the unit sends for a line of its Action menu. */
    panel: (what) => (what === 'all' ? st.mem.map((d, i) => msg.sound(i, d)) : [what === 'global' ? msg.settings(st.global) : msg.sound(EDIT, st.edit)]),
    handle(m) {
      if (m[0] < 0xf0) {
        if (st.global[0] < 16 && st.global[0] !== (m[0] & 15)) return [];
        if ((m[0] & 0xf0) === 0xc0 && m[1] < COUNT) st.edit = Uint8Array.from(st.mem[m[1]]);
        if ((m[0] & 0xf0) === 0xb0) { const p = byCc.get(m[1]); if (p) st.edit[p.offset] = m[1] === BALANCE_CC ? 127 - m[2] : m[2]; }
        return [];
      }
      if (m[1] === 0x7e && m[3] === 6 && m[4] === 1) return [[0xf0, 0x7e, st.global[10], 6, 2, 0x3e, 0, 0x1e, 0, 0, 0x31, 0x2e, 0x33, 0x30, 0xf7]];
      if (!isOurs(m)) return m[0] === 0xf0 && m[1] !== 0x7e ? null : [];
      if (m[3] !== EDIT && m[3] !== st.global[10]) return [];
      const k = kindOf(m);
      if (k === 0x10 && m[5] === EDIT) st.edit = decodeSound(m);
      else if (k === 0x10) st.mem[m[5]] = decodeSound(m);
      else if (k === 0x11) st.global = decodeSettings(m);
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition
const PER_BANK = 42;
const slotName = (bank, i) => `${'ABC'[bank]}${i + 1}`;
const place = (n) => slotName(Math.floor(n / PER_BANK), n % PER_BANK);
const UPDATE = new Set([0x70, 0x75, 0x76, 0x77]);
const neverSend = (raw) => (isOurs(raw) && UPDATE.has(raw[4]) ? 'an OS update message for the STVC' : null);
const skipOnSend = (raw) => neverSend(raw) || (isOurs(raw) && raw[4] === 0x30 ? 'a Freezer recording: OS 1.30 sends only a quarter of it' : null);
const labelOf = (raw) => {
  const k = kindOf(raw);
  if (k === 0x11) return 'Settings';
  if (k === 0x30) return `Freezer block ${raw[6] * 128 + raw[7] + 1} (incomplete)`;
  return k === 0x10 ? (raw[5] === EDIT ? 'Edit buffer' : `Sound ${place(raw[5])}`) : null;
};
const isUsb = (s) => /stvc/i.test(s || '');

export default {
  coverage: 'Edits every value of an STVC sound (strings, Solo, balance, effects, vocoder, the five tweaks, name) and the System settings, and stores the 126 sounds, for OS 1.30. The unit has no dump requests: it sends its sounds and settings from its own System menu, over USB, and the editor says how.',
  sysex: { manufacturer: [0x3e], model: 0x1e, deviceIdDefault: 0x7f },
  identity: (raw) => raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x3e && raw[6] === 0 && raw[7] === 0x1e,
  minGap: 20,
  // a sound into memory. DIN bytes are lost while the OS writes its flash: 2 ms, but about every 240 sounds it also
  // erases a sector and copies all sounds (0.7 s at the data sheet's longest times). USB waits by itself.
  gapAfter: (m, ctx) => (isOurs(m) && m[4] === 0x10 && m[5] < COUNT ? (ctx?.link?.key === 'usb' ? 20 : 900) : 0),
  link: ({ output, input } = {}) => (isUsb(output)
    ? { key: 'usb', label: 'USB (STVC)', short: 'USB', can: isUsb(input) ? ['sysex', 'cc', 'pc', 'notes', 'reply'] : ['sysex', 'cc', 'pc', 'notes'], note: 'USB: everything, both ways.' }
    : { key: 'din', label: `MIDI ("${output || ''}")`, short: 'DIN', can: isUsb(input) ? ['sysex', 'cc', 'pc', 'notes', 'reply'] : ['sysex', 'cc', 'pc', 'notes'], note: 'The STVC sends its dumps over USB only. Storing is slower over the MIDI sockets.' }),
  linkNeeds: { reply: 'the STVC\'s USB port as the input' },
  unitSetup: [
    { name: 'MIDI CHANNEL', value: 'omni, or the channel chosen here', where: 'Hold Tweak and press A', need: 'live edits and Play.' },
  ],
  panelDump: { text: 'hold Tweak and press A, go to Action... with the + button, turn the dial to "Dump all sounds?" and press Yes (+). When it is done (20 s) do the same with "Dump Globals?"', quiet: 30000, expect: COUNT + 1 },
  recognise: (raw) => kindOf(raw) !== null,
  isOwn: isOurs,
  isRequest: () => false,
  neverSend, skipOnSend,
  describe: (raw) => (!isOurs(raw) ? null : UPDATE.has(raw[4]) ? `${NAME} OS update` : `${NAME} ${labelOf(raw) || 'message (damaged)'}`),
  simulate,
  libraryItems: (msgs) => msgs.filter(isOurs).map((m, i) => {
    const k = kindOf(m);
    const item = { key: String(i), label: labelOf(m) || `Message ${i + 1} (${UPDATE.has(m[4]) ? 'OS update' : 'damaged'})`, name: '', msgs: [m] };
    if (k === 0x10) { const data = decodeSound(m); return { ...item, name: soundName(data), object: 'sound', data }; }
    return k === 0x11 ? { ...item, object: 'global', msgs: [msg.settings(decodeSettings(m), { deviceId: m[3] })] } : item;
  }),
  sendQuestion: (msgs) => {
    const n = new Set(msgs.filter((m) => kindOf(m) === 0x10 && m[5] < COUNT).map((m) => m[5]));
    return n.size ? { title: 'Store', ok: 'Send', text: `This replaces ${n.size === COUNT ? 'all 126 sounds' : n.size === 1 ? `sound ${place([...n][0])}` : `${n.size} sounds`} in the unit's memory.`, more: 'Save the unit\'s own sounds first: Complete dump.' } : null;
  },
  objects: [
    {
      key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: SIZE, autoLoad: false, fetchOnOpen: false,
      init: initSound, params: PARAMS, cols: 3, name: soundName, nameField,
      fetch: (api) => { if (api.g?.can && !api.g.can('reply')) throw new Error(api.g.cannot('reply')); return waitFor(api, 'sound', (raw) => (kindOf(raw) === 0x10 && raw[5] === EDIT ? decodeSound(raw) : undefined)); },
      match: (raw) => kindOf(raw) === 0x10 && raw[5] === EDIT, decode: decodeSound,
      layout: [{ group: S }, { group: O }, { group: B }, { group: F }, { group: V }, { group: M }, ...Array.from({ length: 5 }, (_, k) => ({ group: tweak(k) }))],
      groupInfo: {
        [S]: { envelope: { keys: { attack: 'crescendo', release: 'release' } } },
        // the switch decides whether the last knob is a decay or a release
        [O]: { envelope: (_ps, d) => ({ keys: { attack: 'attack', [d?.[10] ? 'release' : 'decay']: 'decay' } }) },
      },
      note: 'Get from device waits until you send the sound from the unit\'s System menu (Action..., Dump soundbuffer?). Changes are heard at once; use Store to keep them.',
      // each value has its controller; until the unit's channel is known the whole sound goes, taken on any channel
      sendParam: (p, _v, d, ctx) => { const ch = rxChannel(ctx); return ch === null ? editMsgs(d, ctx) : [0xb0 | ch, ...ccOf(p, d)]; },
      sendAll: { label: 'Send to the STVC', title: 'Send the whole sound to the edit buffer (heard at once, not stored)', build: editMsgs },
      toSyx: (d, ctx) => msg.sound(EDIT, d, ctx),
      fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === 0x10); return m ? decodeSound(m) : null; },
      // the unit's knobs and switches send their controllers (TX Edits)
      receive: (raw, d, ctx) => {
        if (kindOf(raw) === 0x10 && raw[5] === EDIT) return decodeSound(raw);
        if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== channel(ctx)) return null;
        const p = byCc.get(raw[1]);
        if (!p) return null;
        const v = raw[1] === BALANCE_CC ? 127 - raw[2] : raw[2];
        if (!inRange(p, v)) return null;
        const o = Uint8Array.from(d); o[p.offset] = v;
        return o;
      },
      actions: [{ label: 'Init', title: 'Start from plain strings (not sent until you change something or press Send)', run: (api) => api.setData(initSound()) }],
      slots: {
        label: 'Sounds', banks: [[0, 'Bank A'], [1, 'Bank B'], [2, 'Bank C']], count: () => PER_BANK, slotLabel: slotName, name: soundName, needs: 'reply', storeNeeds: 'sysex',
        note: () => 'Edit and Read names wait for the unit\'s Dump all sounds and keep it for 10 minutes. Store replaces the sound at that place.',
        recall: (bank, i, ctx) => [0xc0 | channel(ctx), bank * PER_BANK + i],
        fetch: async (api, bank, i) => {
          const n = bank * PER_BANK + i;
          const d = (kept(api) || await readAll(api)).get(n);
          if (!d) throw new Error(`Sound ${place(n)} did not arrive.`);
          api.send([0xc0 | channel(api.ctx), n]); // so that the unit plays what the editor shows
          return Uint8Array.from(d);
        },
        scanBank: async (api, bank, onName, shouldStop) => {
          const tell = (n, d) => { if (Math.floor(n / PER_BANK) === bank) onName(n % PER_BANK, soundName(d)); };
          const old = kept(api);
          if (old) old.forEach((d, n) => tell(n, d)); else await readAll(api, tell, shouldStop);
        },
        scanNote: () => (unit.sounds && Date.now() - unit.at < 600000 ? null : `The unit sends its sounds from its own menu. Press Read names, then: ${STEPS.all}`),
        store: (bank, i, ctx, d) => { const n = bank * PER_BANK + i; unit.sounds?.set(n, clean(d)); return msg.sound(n, d, ctx); },
      },
      generator: true,
      toCommon, fromCommon,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Settings', size: 17, autoLoad: false, fetchOnOpen: false, cols: 2,
      init: () => Uint8Array.from(FACTORY_SETTINGS), params: SETTINGS,
      fetch: (api) => { if (api.g?.can && !api.g.can('reply')) throw new Error(api.g.cannot('reply')); return waitFor(api, 'global', (raw) => (kindOf(raw) === 0x11 ? decodeSettings(raw) : undefined)); },
      match: (raw) => kindOf(raw) === 0x11, decode: decodeSettings,
      note: 'The unit forgets settings sent from here at power-off: change any setting in its System menu afterwards and it stores them all. Every change sends all settings, so use Get from device first.',
      groupInfo: {
        Tuning: { note: 'OS 1.30 shows these when sent from here, but plays them only after you change Master Tuning or Transpose on the unit itself.' },
        Inputs: { note: 'Gain, low-cut and mic power work after you change one of the input settings on the unit.' },
      },
      sendParam: (_p, _v, d, ctx) => msg.settings(d, ctx),
      sendAll: { label: 'Send to the STVC', title: 'Send all settings (not stored by the unit)', build: (d, ctx) => msg.settings(d, ctx) },
      toSyx: (d, ctx) => msg.settings(d, ctx),
      fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === 0x11); return m ? decodeSettings(m) : null; },
      receive: (raw) => (kindOf(raw) === 0x11 ? decodeSettings(raw) : null),
    },
  ],
  requests: [],
};

export const _test = { ROWS, SETTINGS, SOURCES, DESTS, unit, hertz, waitFor, readAll };
