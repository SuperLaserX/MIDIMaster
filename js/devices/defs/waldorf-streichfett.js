// Waldorf Streichfett, OS 1.14 (STM32F3), from its update and the MIDI pages of its manual, checked against the OS run in
// an emulator (tools/waldorf/sf_emu.py). See docs/devices/waldorf-streichfett.md.
//
// SysEx F0 3E 19 <device ID, 7F = all> <function> <number> ... <checksum> F7, over DIN and USB alike:
//   00 n request a sound (0-11, 7E = all, 7F = the one playing)   10 n a sound (24 bytes)
//   01 0 request the settings                                     11 0 the settings (8 bytes)
//   60 0 request the serial number                                70, 75, 77: serial number and OS update, never sent
// The checksum is the sum from 3E on, 7 bits (7F is always taken). An identity request is answered. No acknowledge.

import { named } from '../../core/model/memmap.js';
import { toCommon, fromCommon } from './waldorf-streichfett-translate.js';
import { demoSounds } from './demo-sounds.js';

export const SIZE = 24;
const USED = 18; // the last six bytes of a sound are never read by the OS
const HDR = [0xf0, 0x3e, 0x19];
const NAME = 'Streichfett';
export const WHEEL = 17;

// ------------------------------------------------------------------ the parameters
// the knobs' printed names, at even steps of their way; the sound changes smoothly between them
const REGISTRATION = ['Violin', 'Viola', 'Cello', 'Brass', 'Organ', 'Choir'];
export const TONES = ['Bass', 'E-Piano', 'Clavi', 'Synth', 'Pluto'];
const near = (names) => (v) => `${v} ${names[Math.round((v / 127) * (names.length - 1))]}`;
const typed = (text) => { const n = parseInt(text, 10); return Number.isNaN(n) ? undefined : Math.max(0, Math.min(127, n)); };
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`;
const knob = { min: 0, max: 127 };
const [S, B, O, F, M] = ['Strings', 'Balance', 'Solo', 'Effects', 'Modulation wheel'];

// [key, controller, group, label, spec, help]: the place in the list is the byte. Ranges, defaults and controllers: OS table 0800DAB0
const ROWS = [
  ['registration', 70, S, 'Registration', { ...knob, format: near(REGISTRATION), parse: typed }, 'Violin, viola, cello, brass, organ and choir, with every mix between neighbours'],
  ['octave', 71, S, 'Octaves', { options: named(['Base', 'Both', '8va']) }, '8va: an octave higher'],
  ['ensembleType', 74, S, 'Ensemble type', { options: named(['String', 'String + Chorus', 'Chorus']) }],
  ['ensemble', 75, S, 'Ensemble', { options: named(['Off', 'On']), control: 'switch' }],
  ['crescendo', 73, S, 'Crescendo', knob, 'Attack time of the strings'],
  ['release', 72, S, 'Release', knob],
  ['tone', 76, O, 'Tone', { ...knob, format: near(TONES), parse: typed }, 'Changes smoothly between the names. Up to 16 the sound is an octave lower'],
  ['tremolo', 77, O, 'Tremolo', knob, 'Depth and speed of the stereo tremolo'],
  ['split', 78, O, 'Split', { options: named(['Low', 'Layer', 'High']) }, 'Low: Solo below the split key. High: from the split key up. Layer: on all keys'],
  ['splitKey', 83, O, 'Split key', { min: 12, max: 120, control: 'list', format: noteName, dynamic: (d) => ({ hidden: d[8] === 1 }) }, 'The lowest key of the upper side'],
  ['sustain', 79, O, 'Envelope', { options: named(['Decay', 'Sustain']) }, 'Decay: the sound dies away while the key is held'],
  ['attack', 80, O, 'Attack', knob, '0-32: a click at the start of each note, loudest at 0. From 33 on the attack gets slower'],
  ['decay', 81, O, 'Decay / Release', knob],
  ['balance', 82, B, 'Balance', { ...knob, format: (v) => (v === 0 ? 'Strings only' : v === 127 ? 'Solo only' : v === 64 ? '64 Both full' : String(v)), parse: typed }, 'Left: strings. Right: Solo. In the middle both are at full level'],
  ['animate', 92, F, 'Animate', knob, 'Moves the registration of the strings; more is deeper and faster'],
  ['phaser', 93, F, 'Phaser', knob],
  ['reverb', 94, F, 'Reverb', knob],
  ['wheel', 1, M, 'Vibrato', { ...knob, generator: false }, 'The modulation wheel. Its position is stored with the sound'],
];
export const PARAMS = ROWS.map(([key, cc, group, label, spec, help], offset) => ({ key, cc, offset, group, label, ...spec, ...(help ? { help } : {}) }));
const byCc = new Map(PARAMS.map((p) => [p.cc, p]));
const LOW = PARAMS.map((p) => p.min ?? 0);
const HIGH = PARAMS.map((p) => p.max ?? p.options.length - 1);

// Settings (OS table 0800DAA0). A unit whose settings were never stored answers with the highest value of each byte, channel 32,
// while it works with the factory ones
export const FACTORY_SETTINGS = Uint8Array.of(16, 64, 64, 2, 0, 0, 0, 0);
const channelText = (v) => (v < 16 ? String(v + 1) : `Omni, sends on ${v - 15}`);
// tuning: 1/64 semitone a step (measured in the emulator: -98.5 to +98.3 cents)
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const SETTINGS = [
  { key: 'channel', group: 'MIDI', label: 'Channel', control: 'list', offset: 0, options: Array.from({ length: 32 }, (_, i) => [i, channelText(i)]), help: 'Omni: takes every channel' },
  { key: 'solo', group: 'MIDI', label: 'Solo alone on', offset: 0, readOnly: true, control: 'list', set: () => {}, options: Array.from({ length: 32 }, (_, i) => [i, i < 15 ? `Channel ${i + 2}` : 'Not available']),
    help: 'Notes on the next channel play only the Solo section, whatever the split. Not with Omni or channel 16' },
  { key: 'bend', group: 'MIDI', label: 'Pitch bend range', offset: 3, options: Array.from({ length: 11 }, (_, i) => [i + 2, `${i + 2} st`]) },
  { key: 'deviceId', group: 'MIDI', label: 'Device ID', offset: 4, min: 0, max: 126, input: 'number', help: 'Tells several units apart. The editor\'s own ID is on the Connect page: 127 reaches every unit' },
  { key: 'tuning', group: 'Tuning', label: 'Master tuning', offset: 1, min: 1, max: 127, format: (v) => `${signed(Math.round(((v - 64) * 100) / 64))} ct` },
  { key: 'transpose', group: 'Tuning', label: 'Transpose', offset: 2, min: 52, max: 76, format: (v) => `${signed(v - 64)} st` },
];

// ------------------------------------------------------------------ messages
export const sum7 = (bytes) => bytes.reduce((a, b) => a + b, 0) & 0x7f;
export const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x3e && raw[2] === 0x19 && raw[raw.length - 1] === 0xf7;
const LEN = { 0x10: 32, 0x11: 16 };
/** 10 (a sound) or 11 (the settings) for a whole message with a good checksum, else null. */
export function kindOf(raw) {
  if (!isOurs(raw) || LEN[raw[4]] !== raw.length) return null;
  const ck = raw[raw.length - 2];
  return ck === 0x7f || sum7(Array.from(raw.slice(1, -2))) === ck ? raw[4] : null;
}
const EDIT = 0x7f;
const dev = (ctx) => ctx?.deviceId ?? 0x7f;
const dump = (func, id, n, data) => { const x = [0x3e, 0x19, id, func, n, ...data]; return [0xf0, ...x, sum7(x), 0xf7]; };
export const msg = {
  request: (func, ctx, n = 0) => [...HDR, dev(ctx), func, n, 0xf7],
  sound: (n, d, ctx) => dump(0x10, dev(ctx), n, clean(d)),
  settings: (d, ctx) => dump(0x11, dev(ctx), 0, [...d.slice(0, 5), 0, 0, 0]),
};
/** The 24 bytes of a sound, each in its range (the OS puts a factory value for one above it), the unused ones 0. */
function clean(d) {
  const o = new Uint8Array(SIZE);
  for (let i = 0; i < USED; i++) o[i] = Math.max(LOW[i], Math.min(HIGH[i], d[i]));
  return o;
}
export const decodeSound = (raw) => clean(raw.slice(6, 6 + SIZE));
export function decodeSettings(raw) {
  if (raw[6] > 31) return Uint8Array.from(FACTORY_SETTINGS); // never stored
  const d = Uint8Array.from(raw.slice(6, 14));
  if (d[1] < 1) d[1] = 64;
  if (d[2] < 52) d[2] = 64;
  if (d[3] < 2) d[3] = 2;
  return d;
}
/** A saved message as it can be sent back: the settings of a unit that never stored any would make it deaf (channel 32). */
export const sendable = (raw) => (kindOf(raw) === 0x11 ? msg.settings(decodeSettings(raw), { deviceId: raw[3] }) : Array.from(raw));

/** The channel the unit listens on: its own once read (Omni: the one it sends on), else null. */
export function rxChannel(ctx) {
  const g = ctx?.data?.global;
  return g && ctx.loaded?.has?.('global') ? g[0] & 15 : null;
}

/** Strings alone with the ensemble on: the OS defaults, both sections kept apart by the balance. */
export function initSound() {
  const d = new Uint8Array(SIZE);
  d.set([0, 0, 0, 1, 32, 64, 0, 0, 1, 60, 1, 0, 64, 0, 0, 0, 0, 0]);
  return d;
}

// ------------------------------------------------------------------ demo mode: a Streichfett in memory
export function simulate() {
  const mem = demoSounds(12, (p) => fromCommon(p, initSound()).data);
  const st = { mem, edit: Uint8Array.from(mem[0]), global: Uint8Array.from(FACTORY_SETTINGS) };
  const hears = (ch) => st.global[0] > 15 || st.global[0] === ch;
  return {
    state: st,
    handle(m) {
      if (m[0] < 0xf0) {
        if (!hears(m[0] & 15)) return [];
        if ((m[0] & 0xf0) === 0xc0 && m[1] < 12) st.edit = Uint8Array.from(st.mem[m[1]]);
        if ((m[0] & 0xf0) === 0xb0) { const p = byCc.get(m[1]); if (p && m[2] <= HIGH[p.offset]) st.edit[p.offset] = p.key === 'splitKey' && m[2] < 12 ? 60 : m[2]; }
        return [];
      }
      if (m[1] === 0x7e && m[3] === 6 && m[4] === 1) return [[0xf0, 0x7e, st.global[4], 6, 2, 0x3e, 0x19, 0, 1, 0, 1, 14, 0xf7]];
      if (!isOurs(m)) return m[0] === 0xf0 && m[1] !== 0x7e ? null : [];
      const id = st.global[4];
      if (m[3] !== 0x7f && m[3] !== id) return [];
      const c = { deviceId: id };
      const n = m[5];
      if (m[4] === 0x00) return n === EDIT ? [msg.sound(EDIT, st.edit, c)] : n === 0x7e ? st.mem.map((d, i) => msg.sound(i, d, c)) : n < 12 ? [msg.sound(n, st.mem[n], c)] : [];
      if (m[4] === 0x01) return [msg.settings(st.global, c)];
      const k = kindOf(m);
      if (k === 0x10 && n === EDIT) st.edit = decodeSound(m);
      if (k === 0x10 && n < 12) st.mem[n] = decodeSound(m);
      if (k === 0x11) st.global = decodeSettings(m);
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition
const slotName = (bank, i) => `${'ABC'[bank]}${i + 1}`;
const place = (n) => slotName(n >> 2, n & 3);
const UPDATE = new Set([0x70, 0x75, 0x76, 0x77]);
const neverSend = (raw) => (isOurs(raw) && UPDATE.has(raw[4]) ? 'an OS update or serial number message for the Streichfett' : null);
const labelOf = (raw) => {
  const k = kindOf(raw);
  if (k === 0x11) return 'Settings';
  if (k === 0x10) return raw[5] < 12 ? `Sound ${place(raw[5])}` : raw[5] === EDIT ? 'Edit buffer' : `Sound ${raw[5]} (no such place)`;
  return null;
};

export default {
  coverage: 'Edits every value of a Streichfett sound and the settings, for OS 1.14. Reads and stores the 12 sounds. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x3e], model: 0x19, deviceIdDefault: 0x7f },
  identity: (raw) => raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x3e && raw[6] === 0x19,
  minGap: 20,
  // a sound or the settings into memory: the OS stands still while it writes its flash, and what comes in on DIN meanwhile is lost
  gapAfter: (m) => (isOurs(m) && (m[4] === 0x11 || (m[4] === 0x10 && m[5] < 12)) ? 120 : 0),
  recognise: (raw) => kindOf(raw) !== null,
  neverSend,
  skipOnSend: neverSend,
  describe: (raw) => {
    if (!isOurs(raw)) return null;
    const [f, n] = [raw[4], raw[5]];
    if (f === 0x00) return `${NAME} request: ${n === EDIT ? 'edit buffer' : n === 0x7e ? 'all sounds' : `sound ${n < 12 ? place(n) : n}`}`;
    if (f === 0x01) return `${NAME} request: settings`;
    if (f === 0x60) return `${NAME} request: serial number`;
    if (UPDATE.has(f)) return `${NAME} OS update or serial number`;
    return `${NAME} ${labelOf(raw) || 'message (damaged)'}`;
  },
  simulate,
  libraryItems: (msgs) => msgs.filter(isOurs).map((m, i) => {
    const k = kindOf(m);
    const item = { key: String(i), label: labelOf(m) || `Message ${i + 1} (${UPDATE.has(m[4]) ? 'OS update' : 'damaged'})`, name: '', msgs: [k === null ? m : sendable(m)] };
    if (k === 0x10) return { ...item, object: 'sound', data: decodeSound(m) };
    return k === 0x11 ? { ...item, object: 'global' } : item;
  }),
  objects: [
    {
      key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: SIZE, autoLoad: true,
      init: initSound, params: PARAMS, cols: 3, name: () => '',
      request: (ctx) => msg.request(0x00, ctx, EDIT), match: (raw) => kindOf(raw) === 0x10 && raw[5] === EDIT, decode: decodeSound,
      layout: [{ group: S }, { group: O }, { group: B }, { group: F }, { group: M }],
      groupInfo: {
        [S]: { envelope: { keys: { attack: 'crescendo', release: 'release' } } },
        // the switch decides whether the last knob is a decay or a release
        [O]: { envelope: (_ps, d) => ({ keys: { attack: 'attack', [d?.[10] ? 'release' : 'decay']: 'decay' } }) },
      },
      note: 'Changes are heard at once and are not stored: use Store on A1-C4 to keep them. Sounds have no names.',
      // each value has its controller, taken on the unit's own channel; until the settings are read the whole sound goes
      sendParam: (p, v, d, ctx) => { const ch = rxChannel(ctx); return ch === null ? msg.sound(EDIT, d, ctx) : [0xb0 | ch, p.cc, d[p.offset]]; },
      sendAll: { label: 'Send to the Streichfett', title: 'Send the whole sound to the edit buffer (heard at once, not stored)', build: (d, ctx) => msg.sound(EDIT, d, ctx) },
      toSyx: (d, ctx) => msg.sound(EDIT, d, ctx),
      fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === 0x10); return m ? decodeSound(m) : null; },
      // the unit's knobs and switches send their controllers
      receive: (raw, d, ctx) => {
        if (kindOf(raw) === 0x10 && raw[5] === EDIT) return decodeSound(raw);
        if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== (rxChannel(ctx) ?? ctx?.channel ?? 0)) return null;
        const p = byCc.get(raw[1]);
        if (!p || raw[2] > HIGH[p.offset]) return null;
        const o = Uint8Array.from(d);
        o[p.offset] = Math.max(LOW[p.offset], raw[2]);
        return o;
      },
      actions: [{ label: 'Init', title: 'Start from plain strings (not sent until you change something or press Send)', run: (api) => api.setData(initSound()) }],
      slots: {
        label: 'Sounds', banks: [[0, 'Bank A'], [1, 'Bank B'], [2, 'Bank C']], count: () => 4, slotLabel: slotName, names: () => [],
        note: () => 'Store replaces the sound at that place.',
        recall: (bank, i, ctx) => [0xc0 | (rxChannel(ctx) ?? ctx?.channel ?? 0), bank * 4 + i],
        // read, then given to the edit buffer, so that the unit plays what the editor shows
        fetch: async (api, bank, i) => {
          const n = bank * 4 + i;
          const d = await api.request(msg.request(0x00, api.ctx, n), (raw) => kindOf(raw) === 0x10 && raw[5] === n, decodeSound);
          api.send(msg.sound(EDIT, d, api.ctx));
          return d;
        },
        store: (bank, i, ctx, d) => msg.sound(bank * 4 + i, d, ctx),
      },
      generator: true,
      toCommon, fromCommon,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Settings', size: 8, autoLoad: true, cols: 2,
      init: () => Uint8Array.from(FACTORY_SETTINGS), params: SETTINGS,
      request: (ctx) => msg.request(0x01, ctx), match: (raw) => kindOf(raw) === 0x11, decode: decodeSettings,
      note: 'Every change is stored by the unit at once.',
      sendParam: (_p, _v, d, ctx) => msg.settings(d, ctx),
      toSyx: (d, ctx) => msg.settings(d, ctx),
      fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === 0x11); return m ? decodeSettings(m) : null; },
      receive: (raw) => (kindOf(raw) === 0x11 ? decodeSettings(raw) : null),
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: (ctx) => msg.request(0x00, ctx, EDIT) },
    { label: 'Settings', bytes: (ctx) => msg.request(0x01, ctx) },
    { label: 'Serial number', bytes: (ctx) => msg.request(0x60, ctx) },
  ],
  fullDump: [
    ...Array.from({ length: 12 }, (_, n) => ({
      label: `Sound ${place(n)}`, entry: 'Sounds A1-C4', group: 'Sounds A1-C4', bytes: (ctx) => msg.request(0x00, ctx, n), expect: 1, timeout: 3000, seconds: 0.05,
      accept: (raw) => kindOf(raw) === 0x10 && raw[5] === n,
    })),
    { request: 'Settings', expect: 1, accept: (raw) => kindOf(raw) === 0x11 },
  ],
  // saved as it can be sent back (see sendable)
  afterFullDump: async ({ results }) => { for (const r of results) r.messages = (r.messages || []).map((m) => Uint8Array.from(sendable(m))); },
};

export const _test = { ROWS, SETTINGS, HIGH, LOW, clean };
