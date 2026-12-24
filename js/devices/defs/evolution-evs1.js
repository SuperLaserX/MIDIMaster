// Evolution EVS-1 (1990): a digital synthesizer without a keyboard, 16 voices in 8 parts, 28 algorithms.
// Read from its own code (OS 1.4) and checked by running that code in an emulator (tools/evolution/evs1_board.mjs,
// tests/evolution-evs1-emu.test.js). See docs/devices/evolution-evs1.md. Messages: evolution-evs1-protocol.js.
//
// The unit has no edit buffer for sounds: a sound byte goes straight into user memory and is heard at the next note. So a
// sound is live only while the editor holds exactly what one user sound of the unit holds (state.sound below); any other
// (a preset, an import, Init) goes out with Store. Parts are different: the unit plays a copy of the group, edited live.

import { toast } from '../../core/ui/dom.js';
import { noteName, ccName } from '../../core/music.js';
import { charRange } from '../generic/namefield.js';
import { programList } from '../generic/program-list.js';
import { WAVES, PRESET_NAMES, ALGORITHMS, RATE_STEPS, TICK } from './evolution-evs1-data.js';
import * as X from './evolution-evs1-protocol.js';
import { algorithmGraph } from './evolution-evs1-graph.js';
import { evs1Translator } from './evolution-evs1-translate.js';

const MODEL = 'EVS-1';
const { D, U } = X;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const two = (n) => String(n).padStart(2, '0');
const s8 = (b) => (b & 0x80 ? b - 256 : b);
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const SIGNED = { signed: true, format: signed };
const ON_OFF = [[0, 'Off'], [1, 'On']];

// ------------------------------------------------------------------ what the unit is known to hold
const states = new WeakMap(); // by the open device's data
function stateOf(ctx) {
  const key = ctx?.data || states;
  if (!states.has(key)) states.set(key, { mem: new Map(), slot: null, group: null, sent: new Map() });
  return states.get(key);
}
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);
/** The user sound the editor's data is, as last read or stored: the one last chosen, else the only one like it. */
function liveSlot(st, d) {
  if (st.slot !== null && same(st.mem.get(st.slot), d)) return st.slot;
  const like = [...st.mem].filter(([, x]) => same(x, d));
  return like.length === 1 ? like[0][0] : null;
}
const known = (ctx) => (ctx?.loaded?.has?.('util') && ctx.data?.util?.length === X.UTILS ? ctx.data.util : null);
/** Memory protect off: the utilities as read, with that byte 0. Null when they were never read (never made up). */
function unprotect(ctx) {
  const u = known(ctx);
  if (!u) return null;
  u[U.protect] = 0;
  return X.dump(X.TYPE.util, X.tidyUtil(u), 0, ctx);
}
const NOT_READ = `The ${MODEL}'s utilities could not be read, so its memory protect cannot be switched off here. Check the connection, then Get from device on the Utilities page.`;

// ------------------------------------------------------------------ the sound
const alg = (d) => ALGORITHMS[Math.min(27, d[D + 0x6a])];
const DEST_FIXED = [[11, 'LFO 1 speed'], [12, 'LFO 1 depth'], [13, 'LFO 2 speed'], [14, 'LFO 2 depth'], [15, 'Envelope rates']];
const DESTINATIONS = [[0, 'Off'], ...upTo(10).map((i) => [i + 1, `Parameter ${i + 1}`]), ...DEST_FIXED];
const destination = (at) => ({
  options: DESTINATIONS,
  dynamic: (d) => {
    const { params } = alg(d);
    const own = d[D + at];
    return { options: [[0, 'Off'], ...params.map(([, l], i) => [i + 1, l]), ...(own > params.length && own < 11 ? [[own, `${own} (nothing here)`]] : []), ...DEST_FIXED] };
  },
});
const KEYS = upTo(128).map((n) => [n, noteName(n)]);
const LFO_WAVES = [[0, 'Sine'], [1, 'Triangle'], [2, 'Square'], [3, 'Saw up'], [4, 'Saw down'], [5, 'Pulse up'], [6, 'Pulse down'], [7, 'Random 1'], [8, 'Random 2']];
const LEVEL_HELP = 'For a pitch, 64 is no change; below it bends down, above it up';
const MOD_HELP = 'A pitch is moved up (+) or down (-). Anything else is only taken away from: + gives all of it at the top, - at the bottom';

function soundParams() {
  const S = (key, section, group, label, at, extra) => ({ key, section, group, label, offset: D + at, ...extra });
  const out = [
    S('alg', 'sound', 'Algorithm', 'Algorithm', 0x6a, { options: ALGORITHMS.map((a, i) => [i, `${i + 1} ${a.name}`]), relayout: true, generator: false }),
    S('transpose', 'sound', 'Algorithm', 'Transpose', 0x6b, { ...SIGNED, help: 'Semitones, for the whole sound' }),
  ];
  for (const i of upTo(10)) {
    const at = 0x6c + 2 * i;
    const kind = (d) => alg(d).params[i]?.[0];
    const name = (d) => alg(d).params[i]?.[1] ?? '';
    const pitch = (d) => 'PW'.includes(kind(d) ?? '-');
    const fixed = (d) => !!(d[D + at + 1] & 0x80);
    const show = (test, more) => (d) => (test(d) ? more(d) : { hidden: true });
    const wide = (d) => (kind(d) === 'W' ? ' The width is set like a pitch: the higher it is, the narrower the wave' : '');
    out.push(
      S(`p${i + 1}keys`, 'sound', 'Pitches', `Pitch ${i + 1} keys`, at + 1, { shift: 7, bits: 1, options: [[0, 'Follows'], [1, 'Fixed']], relayout: true, generator: false,
        dynamic: show(pitch, (d) => ({ label: `${name(d)}: keys`, help: 'Follows the keys, or one fixed note for all of them' })) }),
      S(`p${i + 1}coarse`, 'sound', 'Pitches', `Pitch ${i + 1}`, at + 1, { bits: 7, bias: 64, min: -64, max: 63, format: signed,
        dynamic: show((d) => pitch(d) && !fixed(d), (d) => ({ label: name(d), help: `Semitones from the key.${wide(d)}` })) }),
      S(`p${i + 1}note`, 'sound', 'Pitches', `Pitch ${i + 1} note`, at + 1, { bits: 7, options: KEYS, generator: false,
        dynamic: show((d) => pitch(d) && fixed(d), (d) => ({ label: `${name(d)}: note`, help: `The note every key plays.${wide(d)}` })) }),
      S(`p${i + 1}fine`, 'sound', 'Pitches', `Pitch ${i + 1} fine`, at, { ...SIGNED,
        dynamic: show(pitch, (d) => ({ label: `${name(d)}: fine`, help: '1/256 of a semitone each' })) }),
      S(`p${i + 1}wave`, 'sound', 'Waves', `Wave ${i + 1}`, at, { min: 0, max: 31, options: WAVES.map((w, n) => [n, `${n + 1} ${w}`]),
        dynamic: show((d) => kind(d) === 'V', (d) => ({ label: name(d) })) }),
    );
  }
  for (const e of upTo(4)) {
    const at = 16 * e, sec = `env${e + 1}`;
    const end = (d) => { const i = upTo(6).find((k) => d[D + at + 2 * k + 1] & 0x80); return i ?? 5; };
    for (const i of upTo(6)) {
      const dynamic = (d) => (i > end(d) ? { hidden: true } : {});
      out.push(
        S(`e${e + 1}r${i + 1}`, sec, 'Envelope', `Rate ${i + 1}`, at + 2 * i, { bits: 7, dynamic, help: 'How fast it moves to the level beside it: 0 slowest (8 minutes from end to end), 127 at once' }),
        S(`e${e + 1}l${i + 1}`, sec, 'Envelope', `Level ${i + 1}`, at + 2 * i + 1, { bits: 7, dynamic, help: LEVEL_HELP }),
      );
    }
    const E = (key, group, label, o, extra) => S(`e${e + 1}${key}`, sec, group, label, at + o, extra);
    out.push(
      E('sus', 'Envelope', 'Holds at', 0, { relayout: true, generator: false, options: [[0, 'Nothing'], ...upTo(6).map((i) => [i + 1, `Level ${i + 1}`])],
        dynamic: (d) => ({ options: [[0, 'Nothing'], ...upTo(end(d) + 1).map((i) => [i + 1, `Level ${i + 1}`])] }),
        help: 'Where it waits while the key is down; what follows is the release',
        get: (d) => { const i = upTo(end(d) + 1).find((k) => d[D + at + 2 * k] & 0x80); return i === undefined ? 0 : i + 1; },
        set: (d, v) => { for (const k of upTo(end(d) + 1)) d[D + at + 2 * k] = (d[D + at + 2 * k] & 0x7f) | (k === v - 1 ? 0x80 : 0); },
        bytes: upTo(6).map((k) => D + at + 2 * k) }),
      E('end', 'Envelope', 'Ends at', 1, { relayout: true, generator: false, options: upTo(6).map((i) => [i + 1, `Level ${i + 1}`]), help: 'The last step. A note stops when all four envelopes have ended',
        get: (d) => end(d) + 1,
        set: (d, v) => {
          const held = upTo(end(d) + 1).find((k) => d[D + at + 2 * k] & 0x80);
          const was = end(d);
          for (const k of upTo(6)) {
            const unused = (d[D + at + 2 * k] & d[D + at + 2 * k + 1] & 0x7f) === 0x7f; // what the unit's own sounds have after the end
            if (k > was && k < v && unused) { d[D + at + 2 * k] = 0x7f; d[D + at + 2 * k + 1] = 0; }
            d[D + at + 2 * k + 1] = (d[D + at + 2 * k + 1] & 0x7f) | (k === v - 1 ? 0x80 : 0);
            if (k < v) d[D + at + 2 * k] = (d[D + at + 2 * k] & 0x7f) | (k === held ? 0x80 : 0);
          }
        },
        bytes: upTo(12).map((k) => D + at + k) }),
      E('d1', 'Goes to', 'Destination 1', 12, destination(at + 12)),
      E('a1', 'Goes to', 'Depth 1', 13, SIGNED),
      E('d2', 'Goes to', 'Destination 2', 14, destination(at + 14)),
      E('a2', 'Goes to', 'Depth 2', 15, SIGNED),
    );
  }
  for (const l of upTo(2)) {
    const at = 0x40 + 7 * l;
    const Lp = (key, label, o, extra) => S(`l${l + 1}${key}`, 'lfo', `LFO ${l + 1}`, label, at + o, extra);
    out.push(
      Lp('wave', 'Wave', 0, { options: LFO_WAVES }),
      Lp('delay', 'Delay', 1, { min: 0, max: 127, help: 'About 29 ms each, up to 3.6 seconds' }),
      Lp('speed', 'Speed', 2, { min: 0, max: 127, help: 'From 0.3 to 17 cycles a second; it changes at every second number' }),
      Lp('d1', 'Destination 1', 3, destination(at + 3)), Lp('a1', 'Depth 1', 4, SIGNED),
      Lp('d2', 'Destination 2', 5, destination(at + 5)), Lp('a2', 'Depth 2', 6, SIGNED),
    );
  }
  for (const k of upTo(4)) {
    const M = (key, label, at, extra) => S(`m${k + 1}${key}`, 'mod', `Modulation ${k + 1}`, label, at + k, extra);
    const brk = (d) => s8(d[D + 0x52 + k]);
    out.push(
      M('dest', 'Destination', 0x4e, destination(0x4e + k)),
      M('vel', 'Velocity', 0x5a, { ...SIGNED, help: MOD_HELP }),
      M('at', 'Aftertouch', 0x5e, { ...SIGNED, help: MOD_HELP }),
      M('ctl', 'Controller', 0x62, { ...SIGNED, help: `The controller selected on the Utilities page. ${MOD_HELP}` }),
      M('wheel', 'Mod wheel', 0x66, { ...SIGNED, help: MOD_HELP }),
      M('key', 'Key scaling', 0x56, { ...SIGNED, help: 'How much the keys beyond the break key change it' }),
      M('brk', 'Break key', 0x52, { options: KEYS, get: (d) => Math.min(127, Math.abs(brk(d))), set: (d, v) => { d[D + 0x52 + k] = (brk(d) < 0 ? -v : v) & 0xff; } }),
      M('side', 'Keys', 0x52, { options: [[0, 'Above it'], [1, 'Below it']], help: 'The keys that are scaled. Below needs a break key over the lowest one',
        get: (d) => (brk(d) < 0 ? 1 : 0), set: (d, v) => { const n = Math.min(127, Math.abs(brk(d))) || (v ? 1 : 0); d[D + 0x52 + k] = (v ? -n : n) & 0xff; } }),
    );
  }
  return out;
}

/** Our own starting sound: a sine with a little of a second one on it. */
export function initSound() {
  const d = new Uint8Array(X.SOUND);
  X.setName(d, 0, 'Init');
  const env = (e, points, to = []) => { d.fill(0xff, D + 16 * e, D + 16 * e + 12); d.set(points, D + 16 * e); d.set(to, D + 16 * e + 12); };
  env(0, [120, 127, 0x80 | 60, 100, 70, 0x80], [5, 127]); // osc 1 level
  env(1, [127, 127, 0x80 | 55, 60, 70, 0x80], [6, 80]); // osc 2 level: how bright
  env(2, [127, 0x80]);
  env(3, [127, 0x80]);
  d[D + 0x42] = 70; d[D + 0x49] = 70;
  for (let k = 0; k < 4; k++) d[D + 0x52 + k] = 24;
  for (let i = 0; i < 10; i++) d[D + 0x6d + 2 * i] = 0x40;
  return d;
}

const levelsNote = 'Levels, feedback and the filter have no setting of their own: an envelope or an LFO opens them. Without one they are shut.';
const envelopeGraph = (ps, data) => {
  const e = ps[0].key[1], at = D + 16 * (Number(e) - 1);
  const n = (upTo(6).find((k) => data[at + 2 * k + 1] & 0x80) ?? 5) + 1;
  const held = upTo(n).find((k) => data[at + 2 * k] & 0x80);
  return {
    type: 'rates-levels', rates: upTo(n).map((i) => `e${e}r${i + 1}`), levels: upTo(n).map((i) => `e${e}l${i + 1}`), start: 0, sustain: held ?? -1,
    time: (v, _key, stage) => { const way = Math.abs((stage?.to ?? 127) - (stage?.from ?? 0)); return way ? Math.max(TICK, (way * 256 / RATE_STEPS[v]) * TICK) : 0; },
  };
};

// ------------------------------------------------------------------ the group: eight parts
const soundNumber = (v) => (v > 97 ? `${v} Drum kit ${v - 97}` : v >= 20 ? `${v} ${PRESET_NAMES[v - 20]}` : two(v));
const SOUND_LIST = programList({ object: 'sound', count: 100, label: soundNumber, slot: (v) => (v < 20 ? [0, v] : null) });
const MOD_BITS = [['Velocity', 'V'], ['Mod wheel', 'M'], ['Controller', 'C'], ['Aftertouch', 'A'], ['Pitch bend', 'B'], ['LFO', 'L']];

function groupParams() {
  const out = [];
  for (const p of upTo(8)) {
    const G = (key, group, label, row, extra) => ({ key: `g${p + 1}${key}`, section: `part${p + 1}`, group, label, offset: row * 8 + p, ...extra });
    out.push(
      G('sound', 'Part', 'Sound', 0, { ...SOUND_LIST, help: '0 to 19 are the user sounds, 20 to 97 the presets, 98 and 99 the drum kits' }),
      G('ch', 'Part', 'Channel', 1, { options: [[0, 'Off'], ...upTo(16).map((c) => [c + 1, String(c + 1)])] }),
      G('vol', 'Part', 'Volume', 2, { min: 0, max: 99 }),
      G('pan', 'Part', 'Pan', 3, { ...SIGNED, min: -7, max: 7 }),
      G('trans', 'Tuning', 'Transpose', 5, { ...SIGNED, min: -12, max: 12, help: 'Semitones' }),
      G('tune', 'Tuning', 'Detune', 6, { ...SIGNED, min: -19, max: 19 }),
      G('lo', 'Keys', 'Lowest key', 7, { min: 24, max: 102, control: 'list', format: noteName, get: (d) => d[56 + p], set: (d, v) => { d[56 + p] = v; d[64 + p] = Math.max(v, d[64 + p]); }, help: 'Moves the highest key along when it passes it' }),
      G('hi', 'Keys', 'Highest key', 8, { min: 24, max: 102, control: 'list', format: noteName, get: (d) => d[64 + p], set: (d, v) => { d[64 + p] = v; d[56 + p] = Math.min(v, d[56 + p]); }, help: 'Moves the lowest key along when it passes it' }),
      ...MOD_BITS.map(([label, letter], b) => G(`m${letter}`, 'Takes', label, 4, { shift: b, bits: 1, options: ON_OFF, control: 'switch', help: `${letter} on the ${MODEL}'s display` })),
    );
  }
  return out;
}
export function initGroup() {
  const d = new Uint8Array(X.GROUP);
  for (const p of upTo(8)) { d[p] = p; d[8 + p] = p + 1; d[16 + p] = 99; d[32 + p] = 0x3f; d[56 + p] = 24; d[64 + p] = 102; }
  return X.setName(d, 72, 'Init');
}
/** One byte of the group being played. */
const groupByte = (i, v, ctx) => (i < 72 ? X.poke(40 + (i & 7), i >> 3, v, ctx) : X.poke(48, i - 72, v, ctx));
/** The bytes that bring the group being played to `d`, `own` in any case; all of them when it is not known. */
function groupChanges(d, ctx, own = -1) {
  const st = stateOf(ctx), to = X.tidyGroup(d);
  const out = upTo(X.GROUP).filter((i) => !st.group || i === own || st.group[i] !== to[i]).map((i) => groupByte(i, to[i], ctx));
  st.group = to;
  return out;
}

// ------------------------------------------------------------------ the utilities and the program change table
const KEY_MODES = [[0, 'Ln1'], [1, 'Ln2'], [2, 'Fn1'], [3, 'Fn2'], [4, 'CAS']];
const utilParams = [
  { key: 'controller', group: 'MIDI', label: 'Controller', offset: U.controller, control: 'list', min: 0, max: 121, format: (v) => `${v} ${ccName(v)}`, help: 'What the sounds take as their Controller' },
  { key: 'bend', group: 'MIDI', label: 'Pitch bend range', offset: U.bend, min: 0, max: 12, help: 'Semitones' },
  { key: 'channel', group: 'MIDI', label: 'SysEx channel', offset: U.channel, options: [[0, 'All'], ...upTo(16).map((c) => [c + 1, String(c + 1)])], help: 'The device ID on the Connect page must match: ID 0 is channel 1. All answers to any' },
  { key: 'tune', group: 'Sound', label: 'Master tune', offset: U.tune, ...SIGNED, min: -19, max: 19 },
  { key: 'mode', group: 'Sound', label: 'Key mode', offset: U.mode, options: KEY_MODES, help: 'What happens past sixteen notes. Ln: the oldest note stops. Fn: the newest one. 1: of the same part first, 2: of any part. CAS: the extra notes go to MIDI OUT, for a second unit' },
  { key: 'protect', group: 'Sound', label: 'Memory protect', offset: U.protect, options: [[0, 'OFF'], [255, 'On']], help: `The ${MODEL} switches it on at every power-up. Store switches it off` },
  ...[['Velocity', 'V'], ['Program change', 'P'], ['Controllers', 'C'], ['Aftertouch', 'A'], ['Pitch bend', 'B']].map(([label, letter], b) => ({ key: `f${letter}`, group: 'MIDI filter', label, offset: U.filter, shift: b, bits: 1, options: ON_OFF, control: 'switch', help: `${letter} on the display. Off: every part ignores it` })),
  { key: 'fS', group: 'MIDI filter', label: 'SysEx', offset: U.filter, shift: 5, bits: 1, options: ON_OFF, readOnly: true, help: 'Off would cut this editor off, so it is set on the unit only' },
];
export const initUtil = () => Uint8Array.from([6, 0, 0, 0x3f, 0, 1, 0]);

const TABLE_VALUES = [...upTo(100), ...upTo(20).map((g) => 0x80 | g)];
const TABLE_LIST = {
  values: TABLE_VALUES, label: (v) => (v & 0x80 ? `Group ${two(v & 0x7f)}` : `Sound ${soundNumber(v)}`),
};
function tableChoices(ctx) {
  const names = ctx?.names;
  return TABLE_VALUES.map((v) => {
    const name = v & 0x80 ? names?.group?.get?.(`0:${v & 0x7f}`) : v < 20 ? names?.sound?.get?.(`0:${v}`) : '';
    return [v, `${TABLE_LIST.label(v)}${name ? ` ${name}` : ''}`];
  });
}
const tableParams = upTo(X.TABLE).map((i) => ({
  key: `pc${i}`, section: `t${i >> 5}`, group: `Program changes ${i & 0x60} to ${(i & 0x60) + 31}`, label: `Program ${i}`, offset: i,
  options: tableChoices(null), dynamic: (_d, ctx) => ({ options: tableChoices(ctx) }), generator: false,
}));

// ------------------------------------------------------------------ slots
const ask = (api, type, slot) => api.request(X.request(type, slot, api.ctx),
  (raw) => { const m = X.decode(raw); return m?.type === type && m.items[0].slot === slot; }, (raw) => X.decode(raw));
const place = (bank, i) => (bank ? 20 + i : i);
/** Sound n by program change, on the channel played: the parts on it change, here too. */
function played(n, ctx) {
  const ch = (ctx?.channel ?? 0) & 15, held = stateOf(ctx).group;
  for (const d of [held, held && ctx?.data?.group]) if (d) for (const p of upTo(8)) if (d[8 + p] === ch + 1) d[p] = n;
  return [0xc0 | ch, n];
}

async function readSound(api, n) {
  const { data } = (await ask(api, X.TYPE.sound, n)).items[0];
  if (n < X.SOUNDS) stateOf(api.ctx).mem.set(n, Uint8Array.from(data));
  return data;
}
/** After a store that needed memory protect off and could not have it. */
function refuse() { toast(NOT_READ, 'warn', 9000); return []; }

const soundSlots = {
  label: 'Sounds', banks: [[0, 'User'], [1, 'Presets']], count: (b) => (b ? X.PRESETS : X.SOUNDS), slotLabel: (b, i) => two(place(b, i)),
  name: (d) => X.nameOf(d, 0), names: (b) => (b ? PRESET_NAMES : null), writable: (b) => !b, autoNames: [0],
  scanBank: async (api, _bank, onName) => {
    const st = stateOf(api.ctx);
    for (const x of (await ask(api, X.TYPE.sounds, 0)).items) { st.mem.set(x.slot, Uint8Array.from(x.data)); onName(x.slot, X.nameOf(x.data, 0)); }
  },
  fetch: async (api, b, i) => {
    const n = place(b, i), d = await readSound(api, n);
    stateOf(api.ctx).slot = b ? null : i;
    api.send([played(n, api.ctx)]);
    return d;
  },
  recall: (b, i, ctx) => played(place(b, i), ctx),
  store: (_b, i, ctx, data) => {
    const d = X.tidySound(data), st = stateOf(ctx), off = unprotect(ctx);
    st.mem.set(i, d);
    st.slot = i;
    // memory protect does not stop single bytes: the way in when the utilities were not read
    const put = off ? [off, X.dump(X.TYPE.sound, d, i, ctx)] : [...upTo(10).map((k) => X.poke(i, k, d[k], ctx)), ...upTo(128).map((k) => X.poke(20 + i, k, d[D + k], ctx))];
    return [...put, played(i, ctx)];
  },
  stored: async (api, _b, i, data) => same((await ask(api, X.TYPE.sound, i)).items[0].data, X.tidySound(data)),
  storeQuestion: (_b, i, ctx) => { const name = ctx?.names?.sound?.get?.(`0:${i}`); return `Store this sound into user sound ${two(i)}${name ? ` (${name.trim()})` : ''}? This replaces what is there.`; },
  note: (b) => (b ? 'Edit reads a preset. To change it, Store it into a user sound.' : `Edit reads the sound and plays it on the ${MODEL}. From then on every change is written into that user sound at once.`),
};

const groupSlots = {
  label: 'Groups', banks: [[0, 'Groups']], count: X.GROUPS, slotLabel: (_b, i) => two(i), name: (d) => X.nameOf(d, 72), autoNames: [0],
  scanBank: async (api, _bank, onName) => { for (const x of (await ask(api, X.TYPE.groups, 0)).items) onName(x.slot, X.nameOf(x.data, 72)); },
  fetch: async (api, _b, i) => {
    const { data } = (await ask(api, X.TYPE.group, i)).items[0];
    api.send([X.selectGroup(i, api.ctx)]);
    stateOf(api.ctx).group = Uint8Array.from(data);
    return data;
  },
  recall: (_b, i, ctx) => { stateOf(ctx).group = null; return X.selectGroup(i, ctx); },
  store: (_b, i, ctx, data) => {
    const off = unprotect(ctx);
    if (!off) return refuse();
    const d = X.tidyGroup(data);
    stateOf(ctx).group = d;
    return [off, X.dump(X.TYPE.group, d, i, ctx), X.selectGroup(i, ctx)];
  },
  stored: async (api, _b, i, data) => same((await ask(api, X.TYPE.group, i)).items[0].data, X.tidyGroup(data)),
  note: `Edit reads the group and selects it on the ${MODEL}. What was changed in the group before is lost unless stored.`,
};

// ------------------------------------------------------------------ dumps
const LABEL = { sound: (x) => `Sound ${two(x.slot)}`, group: (x) => `Group ${two(x.slot)}`, table: () => 'Program change table', util: () => 'Utilities', current: () => 'Group being played' };
const itemName = (x) => (x.object === 'sound' ? X.nameOf(x.data, 0) : x.object === 'group' || x.object === 'current' ? X.nameOf(x.data, 72) : '');
const SINGLE = { sound: X.TYPE.sound, group: X.TYPE.group, table: X.TYPE.table, util: X.TYPE.util };
const itemsIn = (msgs) => msgs.flatMap((m) => X.decode(m)?.items || []);

/**
 * What goes out for a dump from the library: memory protect off first, then sound by sound and group by group (a whole
 * bank in one message outruns the unit's input buffer while it plays), each asked for again to see that it arrived.
 */
export function tidySend(msgs, ctx) {
  const st = stateOf(ctx);
  st.sent.clear();
  const rest = msgs.filter((m) => !X.decode(m));
  const items = itemsIn(msgs);
  if (!items.length) return rest;
  const util = items.find((x) => x.object === 'util');
  const out = [];
  if (util) {
    const u = X.tidyUtil(util.data);
    u[U.protect] = 0;
    if (known(ctx)) u[U.channel] = known(ctx)[U.channel]; // the channel this editor reaches it on
    out.push(X.dump(X.TYPE.util, u, 0, ctx));
  } else {
    const off = unprotect(ctx);
    if (!off) return refuse();
    out.push(off);
  }
  let groups = false;
  for (const x of items) {
    if (x.object === 'util' || (x.object === 'sound' && x.slot >= X.SOUNDS) || (x.object === 'group' && x.slot >= X.GROUPS)) continue;
    const d = X.TIDY[x.object](x.data);
    if (x.object === 'current') { out.push(...upTo(X.GROUP).map((i) => groupByte(i, d[i], ctx))); st.group = d; continue; }
    const type = SINGLE[x.object];
    if (x.object === 'sound') st.mem.set(x.slot, d);
    if (x.object === 'group') groups = true;
    st.sent.set(`${type}:${x.slot}`, d);
    out.push(X.dump(type, d, x.slot, ctx), X.request(type, x.slot, ctx));
  }
  if (groups) st.group = st.group || null;
  return [...rest, ...out];
}
/** The read-back after each dump of tidySend. */
function awaitOnSend(raw, ctx) {
  const r = X.requested(raw);
  const want = r && stateOf(ctx).sent.get(`${r.type}:${r.slot}`);
  if (!want) return null;
  const read = (a) => { const m = X.decode(a); return m?.type === r.type && m.items[0].slot === r.slot ? m.items[0].data : null; };
  return { answer: (a) => !!read(a), ok: (a) => same(read(a), want), timeout: 3000 };
}

const receive = (raw) => {
  const s = X.statusOf(raw);
  if (s !== null) toast(s ? `The ${MODEL} got only part of the data. Send it again.` : `The ${MODEL} refused the data: its memory is protected, or it did not arrive whole.`, 'warn', 7000);
  return null;
};

// ------------------------------------------------------------------ demo mode: sounds of our own
function demoUnit() {
  const make = (name, a, waves, change) => { const d = initSound(); X.setName(d, 0, name); d[D + 0x6a] = a; const first = ALGORITHMS[a].params.findIndex(([k]) => k === 'V'); waves.forEach((w, i) => { d[D + 0x6c + 2 * (first + i)] = w; }); change?.(d); return d; };
  const env = (d, e, bytes) => d.set(bytes, D + 16 * e);
  const own = [
    make('Two Sines', 0, []),
    make('Glass Bell', 2, [], (d) => { d[D + 0x6f] = 0x40 + 19; env(d, 0, [127, 127, 45, 0x80]); env(d, 1, [127, 127, 50, 0x80]); }),
    make('Saw Trio', 12, [5, 5, 31], (d) => { d[D + 0x6c] = 20; d[D + 0x6e] = 0xec; env(d, 0, [110, 127, 0x80 | 60, 110, 60, 0x80]); d.set([4, 100, 5, 100], D + 12); d.set([0, 0, 0, 0], D + 28); }),
    make('Church', 12, [18, 18, 1], (d) => { d[D + 0x6f] = 0x40 + 12; d.set([4, 110, 5, 90], D + 12); d.set([0, 0, 0, 0], D + 28); }),
    make('Slow Choir', 14, [10, 11, 22], (d) => { env(d, 0, [70, 127, 0x80 | 60, 110, 55, 0x80]); }),
  ];
  const preset = (n) => { const d = Uint8Array.from(own[n % own.length]); return X.setName(d, 0, PRESET_NAMES[n]); };
  const group = (n) => X.setName(initGroup(), 72, n ? `Group ${n}` : 'Eight Ways');
  return X.simulator({ sounds: upTo(20).map((i) => own[i] || initSound()), presets: upTo(X.PRESETS).map(preset), groups: upTo(20).map(group) });
}

// ------------------------------------------------------------------ the definition
const soundPs = soundParams();
const groupPs = groupParams();
const T = evs1Translator({ soundParams: soundPs, groupParams: groupPs, initSound, initGroup });
const step = (entry, label, type, seconds) => ({
  label, entry, bytes: (ctx) => X.request(type, 0, ctx), accept: (raw) => X.decode(raw)?.type === type, expect: 1, gap: 100, timeout: 6000, seconds,
});
const whole = (type) => ({ request: (ctx) => X.request(type, 0, ctx), match: (raw) => X.decode(raw)?.type === type, decode: (raw) => X.decode(raw).items[0].data });
const file = (object, type, slot) => ({
  toSyx: (d, ctx) => X.dump(type, X.TIDY[object](d), slot, ctx),
  fromSyx: (msgs) => { const x = itemsIn(msgs).find((i) => i.object === object || (object === 'group' && i.object === 'current')); return x ? X.TIDY[object](x.data) : null; },
});
const NAME = { length: 10, chars: charRange(32, 126), help: `Ten characters. The ${MODEL} keeps the name but has no display for it` };

const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: X.SOUND, init: initSound, params: soundPs, cols: 3, receive,
  name: (d) => X.nameOf(d, 0), setName: (d, n) => X.setName(d, 0, n), ...file('sound', X.TYPE.sound, 0),
  sections: [{ key: 'sound', label: 'Sound' }, ...upTo(4).map((e) => ({ key: `env${e + 1}`, label: `Envelope ${e + 1}` })), { key: 'lfo', label: 'LFOs' }, { key: 'mod', label: 'Modulation' }],
  groupInfo: {
    Algorithm: { note: levelsNote, draw: ({ data }) => algorithmGraph(Math.min(27, data[D + 0x6a])) },
    Envelope: { wide: true, envelope: envelopeGraph },
  },
  layout: [{ group: 'Algorithm' }, { group: 'Pitches' }, { group: 'Waves' }, { group: 'Envelope', wide: true }, { group: 'Goes to' }, { group: 'LFO 1' }, { group: 'LFO 2' }, ...upTo(4).map((k) => ({ group: `Modulation ${k + 1}` }))],
  galleries: [{ key: 'algorithms', page: 'Algorithms', icon: '⌗', param: 'alg', after: 'sound', label: (v) => `${v + 1} ${ALGORITHMS[v].name}`, draw: ({ value }) => algorithmGraph(value),
    note: 'What is modulated by what: FM moves the frequency, PM the phase, RM multiplies. The marked ones are heard.' }],
  warning: (ctx) => (ctx?.data?.sound && liveSlot(stateOf(ctx), ctx.data.sound) !== null ? null : 'Not sent yet: Store this sound into a user sound to hear it, or select one with Edit below.'),
  badge: (g) => {
    const d = g.objectData?.sound;
    const slot = d ? liveSlot(stateOf(g.ctx), d) : null;
    return slot === null ? null : { text: `User sound ${two(slot)}`, kind: 'live', title: `Every change is written into user sound ${two(slot)} at once and heard at the next note` };
  },
  sendParam: (p, _v, d, ctx) => {
    const st = stateOf(ctx), own = p.bytes || [p.offset];
    const rest = Uint8Array.from(d);
    // the sound before this change: is it one the unit holds?
    for (const [n, held] of st.slot !== null && st.mem.has(st.slot) ? [[st.slot, st.mem.get(st.slot)], ...st.mem] : st.mem) {
      for (const i of own) rest[i] = held[i];
      if (!same(rest, held)) continue;
      const to = X.tidySound(d), out = own.filter((i) => held[i] !== to[i]).map((i) => X.poke(20 + n, i - D, to[i], ctx));
      st.slot = n;
      st.mem.set(n, to);
      return out;
    }
    return [];
  },
  nameField: { ...NAME, get: (d) => X.nameOf(d, 0), set: (d, t) => X.setName(d, 0, t),
    send: (d, ctx, before) => {
      const st = stateOf(ctx), n = before ? liveSlot(st, before) : null;
      if (n === null) return null;
      st.mem.set(n, Uint8Array.from(d));
      st.slot = n;
      return upTo(10).filter((i) => before[i] !== d[i]).map((i) => X.poke(n, i, d[i], ctx));
    } },
  note: `The ${MODEL} has no edit buffer: changes to a user sound opened with Edit are written into its memory at once.`,
  actions: [{ label: 'Init', title: 'A plain two sine sound to start from. Nothing is sent until you store it', run: async (api) => { stateOf(api.ctx).slot = null; api.setData(initSound()); } }],
  slots: soundSlots, toCommon: T.soundToCommon, fromCommon: T.soundFromCommon,
};

const group = {
  key: 'group', page: 'Group', icon: '▤', label: 'Group', size: X.GROUP, init: initGroup, params: groupPs, cols: 3, receive, autoLoad: true, namesFrom: ['sound'],
  name: (d) => X.nameOf(d, 72), setName: (d, n) => X.setName(d, 72, n), ...file('group', X.TYPE.group, 0),
  fetch: async (api) => { const { data } = (await ask(api, X.TYPE.current, 0)).items[0]; stateOf(api.ctx).group = Uint8Array.from(data); return data; },
  sections: upTo(8).map((p) => ({ key: `part${p + 1}`, label: `Part ${p + 1}` })),
  sendParam: (p, _v, d, ctx) => groupChanges(d, ctx, p.offset),
  sendAll: { label: `Send to ${MODEL}`, title: 'Plays it. Store keeps it', build: (d, ctx) => { stateOf(ctx).group = null; return groupChanges(d, ctx); } },
  nameField: { ...NAME, get: (d) => X.nameOf(d, 72), set: (d, t) => X.setName(d, 72, t), send: (d, ctx) => groupChanges(d, ctx) },
  multi: {
    page: 'MIDI channels', label: 'Parts', count: 8, section: (n) => `part${n + 1}`, partLabel: (n) => `Part ${n + 1}`, on: (n, d) => d[8 + n] > 0,
    channels: upTo(16).map((c) => [c + 1, String(c + 1)]),
    columns: [
      { label: 'Sound', params: ['Sound'], role: 'patch' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Volume', params: ['Volume'] },
      { label: 'Pan', params: ['Pan'] }, { label: 'Transpose', params: ['Transpose'] }, { label: 'Detune', params: ['Detune'] }, { label: 'Keys', params: ['Lowest key', 'Highest key'] },
    ],
    note: 'Eight parts share sixteen notes. Parts on one channel sound together; Store on the Group page keeps the changes.',
  },
  note: 'The group being played: changes are heard at once, Store keeps them.',
  actions: [{ label: 'Init', title: 'Eight parts on channels 1 to 8, into the editor and the group being played', run: async (api) => { const d = initGroup(); api.setData(d); stateOf(api.ctx).group = null; api.send(groupChanges(d, api.ctx)); } }],
  slots: groupSlots, toCommon: T.groupToCommon, fromCommon: T.groupFromCommon,
};

const table = {
  key: 'table', page: 'Program changes', icon: '≡', label: 'Program change table', size: X.TABLE, init: () => Uint8Array.from({ length: X.TABLE }, (_, i) => i % 100), params: tableParams,
  mainlib: false, cols: 4, receive, namesFrom: ['sound', 'group'], ...whole(X.TYPE.table), ...file('table', X.TYPE.table, 0),
  sections: upTo(4).map((i) => ({ key: `t${i}`, label: `${32 * i} to ${32 * i + 31}` })),
  sendParam: (_p, _v, d, ctx) => { if (!ctx.loaded?.has?.('table')) return []; const off = unprotect(ctx); return off ? [off, X.dump(X.TYPE.table, X.tidyTable(d), 0, ctx)] : refuse(); },
  note: `Which sound or group a program change calls up, once the table is switched on at the ${MODEL}. Off, program changes 0 to 99 are sounds 0 to 99. Many keyboards count them from 1.`,
};

const util = {
  key: 'util', page: 'Utilities', icon: '⚙', label: 'Utilities', size: X.UTILS, init: initUtil, params: utilParams, mainlib: false, cols: 3, receive, autoLoad: true,
  ...whole(X.TYPE.util), ...file('util', X.TYPE.util, 0),
  // the seven travel together: nothing goes before they were read
  sendParam: (_p, _v, d, ctx) => (known(ctx) ? X.dump(X.TYPE.util, X.tidyUtil(d), 0, ctx) : []),
};

const S = (n) => `Utilities: the item that shows ${n}`;
export default {
  coverage: `Edits the ${MODEL}'s 20 user sounds, its 20 groups of eight parts, the program change table and the utilities. The unit shows only numbers: the names here say what its OS does with each value. Checked with its own OS 1.4 in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x00, 0x20, 0x08], deviceIdDefault: 0 },
  identity: false,
  unitSetup: [
    { name: 'MIDI filter S', value: '1', where: S('V, P, C, A, B or S and 1 or 0'), need: 'everything this editor reads and sends.', required: true, more: 'S is SysEx: 1 lets it in, 0 keeps it out. It is on when the memory is new.' },
    { name: 'SysEx channel', value: '0, or the device ID set here plus 1', where: S('S and a number from 0 to 16'), need: 'everything this editor reads and sends.', required: true, more: '0 takes every channel. Device ID 0 is channel 1.' },
    { name: 'Program change table', value: 'on', where: S('OFF, or a program number'), need: 'the Program changes page to have an effect.' },
  ],
  minGap: 5, gapAfter: X.gapAfter,
  isOwn: X.isOwn, isRequest: (raw) => X.opOf(raw) === 2, recognise: (raw) => X.decode(raw) !== null,
  simulate: demoUnit,
  describe: (raw) => {
    if (!X.isOwn(raw)) return null;
    const m = X.decode(raw);
    if (m) return m.items.length > 1 ? `${MODEL} ${m.items.length} ${m.items[0].object}s` : `${MODEL} ${LABEL[m.items[0].object](m.items[0]).toLowerCase()}${itemName(m.items[0]) ? ` "${itemName(m.items[0])}"` : ''}`;
    const s = X.statusOf(raw);
    if (s !== null) return `${MODEL}: ${s ? 'data cut off' : 'data refused'}`;
    return `${MODEL} ${{ 0: 'change', 1: 'dump, not whole', 2: 'request', 3: 'panel key' }[X.opOf(raw)] || 'message'}`;
  },
  libraryItems: (msgs, ctx) => msgs.flatMap((m, i) => {
    const got = X.decode(m);
    if (!got) return [{ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] }];
    return got.items.map((x, k) => ({ key: `${i}:${k}`, label: LABEL[x.object](x), name: itemName(x), object: x.object === 'current' ? 'group' : x.object, data: x.data,
      msgs: [x.object === 'current' ? m : X.dump(SINGLE[x.object], x.data, x.slot, ctx)] }));
  }),
  // the panel keys are not for a library: key 0 restarts the unit
  skipOnSend: (raw) => (X.opOf(raw) === 3 ? 'panel key' : X.opOf(raw) === 1 && !X.decode(raw) ? `dump the ${MODEL} would refuse` : null),
  tidySend, awaitOnSend,
  sendQuestion: (msgs) => {
    const items = itemsIn(msgs);
    if (!items.length) return null;
    const n = (o) => items.filter((x) => x.object === o);
    const some = (o, word) => { const l = n(o); return !l.length ? null : l.length > 4 ? `${l.length} ${word}s` : l.map((x) => LABEL[o](x).toLowerCase()).join(', '); };
    const all = [some('sound', 'sound'), some('group', 'group'), n('table').length ? 'the program change table' : null, n('util').some((x) => x.data[U.protect] === 0) && items.length === n('util').length ? 'the utilities' : null].filter(Boolean);
    return all.length ? { title: `Overwrite the ${MODEL}'s memory`, text: `This replaces ${all.join(', ')} in the ${MODEL}. Stop playing first: it reads slowly while notes sound.`, more: 'Memory protect is switched off, and each one is read back to see that it arrived.', ok: 'Replace' } : null;
  },
  fullDump: [step('User sounds', '20 user sounds', X.TYPE.sounds, 2), step('Groups', '20 groups', X.TYPE.groups, 1.3), step('Program change table', 'Program change table', X.TYPE.table, 0.2), step('Utilities', 'Utilities', X.TYPE.util, 0.1)],
  requests: [
    { label: '20 user sounds', bytes: (ctx) => X.request(X.TYPE.sounds, 0, ctx) }, { label: '20 groups', bytes: (ctx) => X.request(X.TYPE.groups, 0, ctx) },
    { label: 'Group being played', bytes: (ctx) => X.request(X.TYPE.current, 0, ctx) }, { label: 'Program change table', bytes: (ctx) => X.request(X.TYPE.table, 0, ctx) },
    { label: 'Utilities', bytes: (ctx) => X.request(X.TYPE.util, 0, ctx) },
  ],
  objects: [sound, group, table, util],
};
