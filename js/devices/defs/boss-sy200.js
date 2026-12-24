// Boss SY-200 guitar synthesizer pedal, from its OS 1.03 (docs/devices/boss-sy200.md). Over MIDI it takes Program Change
// (its 128 memories) and Control Change (knobs, levels, switches, pedal; numbers chosen on the unit), and sends the same.
// Its settings cannot be read or written: the SysEx commands in the OS belong to the factory test mode.

import { programList } from '../generic/program-list.js';
import { fromBase64 } from '../../core/mainlib/format.js';
import { findBytes, firmwarePresets, updateParts, withFirmware } from './firmware-presets.js';
import { TYPES, KNOB2, MEMORY_NAMES, MEMORIES } from './boss-sy200-data.js';

// ------------------------------------------------------------------ values <-> controllers, as the OS turns them
/** 03049032: a value to the CC 0-127 the unit sends for it. */
export const toCc = (v, lo, hi) => Math.trunc(((v - lo) * 127 + Math.trunc((hi - lo) / 2)) / (hi - lo));
/** 01011D88: CC 0-127 to the value the unit sets. */
export const fromCc = (c, lo, hi) => (c <= 0 ? lo : c >= 127 ? hi : lo + Math.trunc((c * (hi - lo + 1)) / 128));
/** The CC that sets a value: the unit's own two sums do not undo each other (its CC for 1 would set 0). */
export const ccFor = (v, lo, hi) => { for (let c = toCc(v, lo, hi); c < 128; c++) if (fromCc(c, lo, hi) >= v) return c; return 127; };
/** The value the unit shows when it sends a CC. */
export const shownFor = (c, lo, hi) => { const v = lo + Math.round((c * (hi - lo)) / 127); return [v, v - 1, v + 1].find((x) => x >= lo && x <= hi && toCc(x, lo, hi) === c) ?? v; };
const TEMPO = [40, 250], LO14 = 0x80, HI14 = 0x3f7f; // the tempo goes as two controllers, n and n + 32
/** 03049050: a tempo to 14 bits. */
export const toCc14 = (v) => LO14 + Math.trunc(((v - 41) * (HI14 - LO14) + 104) / 208);
/** 01011E90: 14 bits to a tempo. */
export const fromCc14 = (c) => (c <= 0x7f ? TEMPO[0] : c >= 0x3f80 ? TEMPO[1] : 41 + Math.trunc(((c - LO14) * 209) / (HI14 - LO14 + 1)));

// ------------------------------------------------------------------ the page's bytes
const O = { memory: 0, type: 1, variation: 2, knob1: 3, knob2: 4, knob3: 5, direct: 6, effect: 7, on: 8, sw: 9, ctl1: 10, ctl2: 11, ctl3: 12, exp: 13 };
const SIZE = 14;
const kind2 = (d) => KNOB2[d[O.type]]?.[d[O.variation]] ?? 'r';
const KIND2 = {
  r: { label: 'RESONANCE', min: 0, max: 100, middle: 50 }, a: { label: 'RATE', min: 0, max: 100, middle: 50 },
  p: { label: 'PITCH', min: 0, max: 48, middle: 24, format: (v) => `${v > 24 ? '+' : ''}${v - 24}`, parse: (t) => { const n = parseInt(t, 10); return Number.isFinite(n) ? n + 24 : null; } },
  t: { label: 'TEMPO', min: 40, max: 250, middle: 120 },
};
// ------------------------------------------------------------------ what the memories hold as shipped: type, variation, tempo
/** The image Boss's update makes: MIDI files with SysEx F0 41 10 00 00 00 00 03 12 ... */
function updateImage(files) {
  const parts = updateParts(files, [0x41, 0x10, 0, 0, 0, 0, 3, 0x12]);
  return parts.length ? Uint8Array.from(parts.flatMap((p) => p[1])) : null;
}
const RECORD = 476; // a memory in the image: 119 values of 32 bits, name 0-15, tempo 16, type 17, the variation for each type 18-29
export const firmware = firmwarePresets({
  id: 'boss-sy200', unit: 'SY-200', what: 'factory memories', file: 'its system program (the .zip Boss offers)', size: RECORD * 128,
  shipped: () => fromBase64(MEMORIES),
  join: updateImage,
  find: (b) => {
    const name = Uint8Array.from({ length: 64 }, (_, i) => (i % 4 ? 0 : (MEMORY_NAMES[0].charCodeAt(i >> 2) || 32)));
    const at = findBytes(b, name);
    if (at < 0 || at + RECORD * 128 > b.length) return null;
    return b.slice(at, at + RECORD * 128);
  },
  needed: (w) => Uint8Array.from(Array.from({ length: 128 }, (_, n) => { const r = RECORD * n, type = w[r + 68]; return [type, w[r + 4 * (18 + type)], w[r + 64]]; }).flat()),
});
/** What a memory holds as shipped. */
export function factory(n) {
  const [type, variation, tempo] = firmware.tables().subarray(3 * n, 3 * n + 3), d = new Uint8Array(SIZE);
  d.set([n, type, variation, 50, 0, 50, 0, 50, 1]);
  d[O.knob2] = kind2(d) === 't' ? tempo : KIND2[kind2(d)].middle;
  return d;
}

// ------------------------------------------------------------------ the controller numbers (MENU > MIDI)
// [bytes of the page, name on the unit, factory number]
export const CONTROLS = [
  ['knob1', 'PARAM1 CC', 20], ['knob2', 'PARAM2 CC', 21], ['knob3', 'PARAM3 CC', 22], ['direct', 'D.LEVEL CC', 18], ['effect', 'E.LEVEL CC', 19], ['sw', 'ON/OFF SW CC', 28],
  ['ctl1', 'CTL1 CC', 82], ['ctl2', 'CTL2 CC', 80], ['ctl3', 'CTL3 CC', 81], ['exp', 'EXP CC', 16], ['on', 'EFFECT CC', 27],
];
const NUMBERS = [[0, 'OFF'], ...[...Array(31).keys()].map((i) => [i + 1, `#${i + 1}`]), ...[...Array(32).keys()].map((i) => [i + 64, `#${i + 64}`])];
const VALID = new Set(NUMBERS.map(([n]) => n));
const STORE = 'midimaster:boss-sy200:cc';
const factoryNumbers = () => Uint8Array.from(CONTROLS, (c) => c[2]);
/** The numbers set on the page, kept in this browser: the unit cannot tell them. */
function numbers() {
  try { const a = JSON.parse(globalThis.localStorage?.getItem(STORE) ?? 'null'); if (a?.length === CONTROLS.length && a.every((n) => VALID.has(n))) return Uint8Array.from(a); } catch { /* none kept */ }
  return factoryNumbers();
}
const keep = (d) => { try { globalThis.localStorage?.setItem(STORE, JSON.stringify(Array.from(d))); } catch { /* not kept */ } };
const numberOf = (ctx, key) => (ctx?.data?.setup ?? numbers())[CONTROLS.findIndex((c) => c[0] === key)];

const chan = (ctx) => (ctx?.channel ?? 0) & 15;
const isSwitch = (key) => ['sw', 'ctl1', 'ctl2', 'ctl3', 'on'].includes(key);
/** The messages that set a control to its value on the page; none when its number is OFF. */
export function controlMsgs(key, d, ctx) {
  const n = numberOf(ctx, key), s = 0xb0 | chan(ctx), v = d[O[key]];
  if (!n) return [];
  if (isSwitch(key)) return [[s, n, v ? 127 : 0]];
  if (key === 'exp') return [[s, n, v & 0x7f]];
  if (key !== 'knob2') return [[s, n, ccFor(v, 0, 100)]];
  const k = kind2(d);
  if (k !== 't') return [[s, n, ccFor(v, KIND2[k].min, KIND2[k].max)]];
  const c = toCc14(v);
  return n < 32 ? [[s, n, c >> 7], [s, n + 32, c & 0x7f]] : [[s, n, Math.min(127, (c + 64) >> 7)]]; // no second half: the nearest
}
/** Follows what the SY-200 sends as it is played: the new page, or null. `st.msb` holds the first half of a tempo;
 * `value` turns a CC into a value (the simulator passes the unit's own way of taking one). */
export function follow(raw, data, ctx, st = {}, value = shownFor) {
  if (!raw || (raw[0] & 15) !== chan(ctx)) return null;
  if ((raw[0] & 0xf0) === 0xc0) return factory(raw[1] & 0x7f);
  if ((raw[0] & 0xf0) !== 0xb0) return null;
  const d = Uint8Array.from(data), [, n, v] = raw;
  let hit = false;
  for (const [key] of CONTROLS) {
    const own = numberOf(ctx, key), tempo = key === 'knob2' && kind2(d) === 't';
    if (!own) continue;
    if (own === n) {
      const k = KIND2[kind2(d)];
      if (tempo) { st.msb = v; d[O.knob2] = fromCc14(v << 7); }
      else d[O[key]] = isSwitch(key) ? Number(v >= 64) : key === 'exp' ? v : key === 'knob2' ? value(v, k.min, k.max) : value(v, 0, 100);
      hit = true;
    } else if (tempo && own < 32 && own + 32 === n && st.msb != null) { d[O.knob2] = fromCc14((st.msb << 7) | v); hit = true; }
  }
  return hit ? d : null;
}

// ------------------------------------------------------------------ parameters
const NAMES = new Map(MEMORY_NAMES.map((name, i) => [`0:${i}`, name]));
const three = (v) => String(v + 1).padStart(3, '0');
/** A control goes grey when its number is OFF. */
const wired = (key, more) => (d, ctx) => ({ ...more?.(d), ...(numberOf(ctx, key) ? {} : { readOnly: true, help: 'Its controller number is OFF on the CC numbers page.' }) });
const byte = (key, label, group, max, help, extra = {}) => ({
  key, label, group, offset: O[key], size: 1, min: 0, max, help, send: (v, ctx, d) => controlMsgs(key, d, ctx), dynamic: wired(key), ...extra,
});
const press = (key, label, help) => byte(key, label, 'Switches and pedal', 1, help, { options: [[0, 'Released'], [1, 'Pressed']], control: 'switch' });
const nothing = () => null;

export const PARAMS = [
  {
    key: 'memory', label: 'Memory', group: 'Memory', offset: O.memory, size: 1, min: 0, max: 127, help: 'Selects the memory on the SY-200 (Program Change). Names are the factory ones.',
    ...programList({ object: 'utility', count: 128, label: three, names: NAMES }),
    send: (v, ctx) => [[0xc0 | chan(ctx), v & 0x7f]], after: (d) => { d.set(factory(d[O.memory])); }, relayout: true,
  },
  { key: 'type', label: 'Type', group: 'Memory', offset: O.type, size: 1, min: 0, max: 11, options: TYPES.map((t, i) => [i, t]), help: 'Only for the knob names here: set it to match the TYPE knob.', send: nothing, after: (d) => { d[O.variation] = 0; d[O.knob2] = KIND2[kind2(d)].middle; }, relayout: true },
  {
    key: 'variation', label: 'Variation', group: 'Memory', offset: O.variation, size: 1, min: 0, max: 29, help: 'Only for the knob names here: set it to match the VARIATION knob.', send: nothing,
    dynamic: (d) => ({ max: KNOB2[d[O.type]].length - 1, options: [...KNOB2[d[O.type]]].map((_, i) => [i, String(i + 1)]) }), after: (d) => { const k = KIND2[kind2(d)]; if (d[O.knob2] < k.min || d[O.knob2] > k.max) d[O.knob2] = k.middle; }, relayout: true,
  },
  byte('on', 'Effect', 'Memory', 1, 'The synth sound on or off.', { options: [[0, 'Off'], [1, 'On']], control: 'switch' }),
  byte('knob1', 'TONE', 'Knobs', 100, 'Knob [1].'),
  byte('knob2', 'RESONANCE', 'Knobs', 250, 'Knob [2]: resonance, rate, pitch or tempo, by the type and variation.', { dynamic: wired('knob2', (d) => { const { middle, ...k } = KIND2[kind2(d)]; return k; }) }),
  byte('knob3', 'DEPTH', 'Knobs', 100, 'Knob [3].'),
  byte('direct', 'D.LEVEL', 'Knobs', 100, 'Level of the guitar itself.'),
  byte('effect', 'E.LEVEL', 'Knobs', 100, 'Level of the synth sound.'),
  press('sw', 'ON/OFF switch', 'Acts as the [ON/OFF] switch, with the function set on the unit.'),
  press('ctl1', 'CTL 1', 'Acts as the [MEMORY/CTL 1] switch.'),
  press('ctl2', 'CTL 2', 'Acts as a footswitch on the CTL 2 jack.'),
  press('ctl3', 'CTL 3', 'Acts as a footswitch on the CTL 3 jack.'),
  byte('exp', 'EXP pedal', 'Switches and pedal', 127, 'Acts as the expression pedal, with the function set on the unit.'),
];
const SETUP_PARAMS = CONTROLS.map(([key, label, n], i) => ({ key: `cc_${key}`, label, group: 'Controller numbers', offset: i, size: 1, min: 0, max: 95, options: NUMBERS, control: 'list', help: `#${n} from the factory.`, send: nothing, after: keep }));

// ------------------------------------------------------------------ following the unit
const following = new WeakMap();
function startFollowing(api) {
  const { g } = api;
  following.get(g)?.();
  const st = {};
  const off = g.transport?.on?.('midi', (raw) => {
    const next = follow(raw, g.objectData.utility ?? factory(0), g.ctx, st);
    if (next) { g.objectData.utility = next; g.emit?.('object', 'utility'); }
  });
  if (typeof off === 'function') following.set(g, off);
}

// ------------------------------------------------------------------ demo mode
export function simulate() {
  const st = { page: factory(0), half: {} };
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0) return b[1] === 0x7e && b[3] === 6 && b[4] === 1 ? [Uint8Array.from([0xf0, 0x7e, 0, 6, 2, 0x41, 3, 4, 0, 0, 0, 0, 0, 0, 0xf7])] : [];
      const next = follow(b, st.page, { channel: 0, data: { setup: factoryNumbers() } }, st.half, fromCc);
      if (next) st.page = next;
      return [];
    },
  };
}

const KNOBS = ['knob1', 'knob2', 'knob3', 'direct', 'effect'];
const def = {
  simulate,
  keyboard: false, // it takes only Program Change and Control Change (OS 1.03)
  unitSetup: [
    { name: 'CC IN', value: 'ON', where: 'MENU > MIDI > CC IN', need: 'every knob and switch of this editor.', required: true, more: 'OFF from the factory.' },
    { name: 'CC OUT', value: 'ON', where: 'MENU > MIDI > CC OUT', need: 'the editor to follow the unit\'s knobs.', more: 'OFF from the factory.' },
    { name: 'RX CH', value: '1', where: 'MENU > MIDI > RX CH', need: 'everything this editor sends.', required: true, more: '1 from the factory. For another channel set the MIDI channel here to match. TX CH stays at Rx.' },
  ],
  coverage: 'Sets everything the SY-200 (OS 1.03) takes over MIDI: its 128 memories, the five knobs, the effect switch, the footswitches and the expression pedal, both ways. Not covered: the settings inside a memory (no message). Checked with its own OS in an emulator, not on hardware.',
  identity: { family: [0x03, 0x04], model: [0x00, 0x00] },
  minGap: 5,
  link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI ("${output}")`, short: 'MIDI', can: ['cc', 'pc', 'reply'], note: 'The USB port is only for updates: use the MIDI jacks (TRS).' }),
  linkNeeds: { sysex: 'SysEx, which the SY-200 does not take', notes: 'notes, which the SY-200 does not take' },
  describe(raw) {
    if ((raw?.[0] & 0xf0) !== 0xb0) return null;
    const i = numbers().indexOf(raw[1]);
    return raw[1] && i >= 0 ? `SY-200 ${CONTROLS[i][1].replace(/ CC$/, '')} ${raw[2]}` : null;
  },
  connectTasks: [{ label: 'Following the SY-200', run: async (api) => startFollowing(api) }],
  objects: [
    {
      key: 'utility', mainlib: false, page: 'Play', icon: '◆', label: 'Play', size: SIZE, cols: 3, needs: 'cc',
      init: () => factory(0), params: PARAMS, name: (d) => MEMORY_NAMES[d[O.memory]],
      layout: [{ group: 'Memory' }, { group: 'Knobs' }, { group: 'Switches and pedal' }],
      groupInfo: { Memory: { note: 'The SY-200 cannot tell what a memory holds: this shows it as shipped.' } },
      note: 'Plays the SY-200 and follows its knobs. To keep a change, WRITE it on the unit.',
      sendAll: { label: 'Send the knobs', title: 'Sets the five knobs of the SY-200 to the values shown', build: (d, ctx) => KNOBS.flatMap((k) => controlMsgs(k, d, ctx)) },
    },
    {
      key: 'setup', mainlib: false, page: 'CC numbers', icon: '⚙', label: 'CC numbers', size: CONTROLS.length, notLive: true, cols: 3,
      init: numbers, params: SETUP_PARAMS, name: () => '',
      note: 'Set these as they are under MENU > MIDI on the SY-200. They are kept in this browser; nothing is sent.',
      actions: [{ label: 'Factory numbers', title: 'The numbers the SY-200 ships with', run: (api) => { const d = factoryNumbers(); keep(d); api.setData(d); } }],
    },
  ],
};

export default withFirmware(def, firmware, ['utility']);

export const _test = { O, KIND2, factoryNumbers, startFollowing, STORE };
