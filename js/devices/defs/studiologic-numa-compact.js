// Studiologic Numa Compact (OS 1.05), the first model: its messages and values come from its own program, run in an emulator
// (tools/studiologic/numa1_emu.mjs); docs/devices/studiologic-numa-compact.md.
//
// The unit has ten sounds and 50 presets. It takes controllers on channels 1, 2 and 16 and a SysEx message for its unit settings,
// and it never sends its values: a preset is stored on the unit only.
import { emptyReport, COMMON_MODEL } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy, clamp, nearestName } from './translate-helpers.js';

const NAME = 'Numa Compact', FAMILY = 'studiologic-numa-compact', seq = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
const opts = (l) => l.map((t, i) => [i, t]), plus = (mid) => (v) => `${v > mid ? '+' : ''}${v - mid}`;
/** The sounds in the order of the unit: [name, program change]. With two sounds the first in this order (Clav after E Piano 3) comes first. */
export const SOUNDS = [['Grand Piano', 0], ['Bright Piano', 1], ['E Piano 1', 4], ['E Piano 2', 2], ['E Piano 3', 5], ['Pad 1', 50], ['Pad 2', 48], ['Organ 1', 17], ['Organ 2', 18], ['Clav', 7]];
const RANK = [9, 8, 7, 6, 5, 3, 2, 1, 0, 4];
const COMMON_CH = 15, PRESETS = 50;
const cc = (ch, c, v) => [0xb0 | ch, c, v & 127];
/** Sets one of the unit settings: the number of the SysEx message, not of the setting inside the unit. */
export const setting = (n, v) => [0xf0, 0x00, 0x20, 0x1a, 0x00, 0x0a, 0x01, 0x00, 0x00, n, v & 127, 0xf7];
const HEAD = setting(0, 0).slice(0, 9);
const readSetting = (raw) => (raw?.length === 12 && HEAD.every((b, i) => raw[i] === b) ? [raw[9], raw[10]] : null);

// ---------------------------------------------------------------- sound page: what a preset of the unit holds
const S = { sound1: 0, on2: 1, sound2: 2, volume1: 3, volume2: 4, reverb1: 5, reverb2: 6, effect1: 7, effect2: 8, volume: 9, balance: 10, wheel: 11, reverb: 12, effect: 13 }, SIZE = 14;
const PART_CC = { volume: 7, reverb: 91, effect: 93 }, ALL_CC = { volume: 7, balance: 8, wheel: 1, reverb: 91, effect: 93 };
/** The unit puts two sounds in its own order: the channel (0, 1) of sound 1 and 2. */
const channelOf = (d, i) => (d[S.on2] && RANK[d[S.sound2]] > RANK[d[S.sound1]] ? 1 - i : i);
const partMsgs = (d, i) => Object.entries(PART_CC).map(([k, c]) => cc(channelOf(d, i), c, d[S[`${k}${i + 1}`]]));
function sendAll(d) {
  const pc = (ch, s) => [0xc0 | ch, SOUNDS[s]?.[1] ?? 0];
  return [
    pc(0, d[S.sound1]), ...(d[S.on2] ? [pc(1, d[S.sound2])] : []), // (channel 1 ends a layer, channel 2 adds the second sound)
    ...Object.entries(ALL_CC).map(([k, c]) => cc(COMMON_CH, c, d[S[k]])), ...partMsgs(d, 0), ...(d[S.on2] ? partMsgs(d, 1) : []),
  ];
}
const init = () => Uint8Array.from([0, 0, 5, 127, 127, 64, 64, 64, 64, 127, 64, 64, 64, 64]);
const second = (x = {}) => ({ dynamic: (d) => ({ hidden: !d[S.on2] }), ...x });
const soundPart = (i, x = {}) => {
  const k = i + 1, label = `Sound ${k}`, p = (key, text, more) => ({ key: `${key}${k}`, label: text, group: label, offset: S[`${key}${k}`], max: 127, part: i, cc: PART_CC[key], ...x, ...more });
  return [
    p('sound', 'Sound', { options: opts(SOUNDS.map(([n]) => n)), whole: true, keyRange: false }), p('volume', 'Volume'),
    p('reverb', 'Reverb send'), p('effect', 'Effect send'),
  ];
};
const all = (key, label, group, x = {}) => ({ key, label, group, offset: S[key], max: 127, cc: ALL_CC[key], ...x });
const soundParams = [
  ...soundPart(0), { key: 'on2', label: 'On', group: 'Sound 2', offset: S.on2, max: 1, options: opts(['Off', 'On']), control: 'switch', whole: true, relayout: true, help: 'Plays a second sound together with the first (LAYER).' }, ...soundPart(1, second()),
  all('volume', 'Volume', 'Preset'), all('balance', 'Balance', 'Preset', second({ format: (v) => (v === 64 ? 'Center' : v < 64 ? `Sound 2 +${64 - v}` : `Sound 1 +${v - 64}`), help: 'The level of the two sounds against each other.' })),
  all('wheel', 'Free wheel', 'Effects', { help: 'The wheel of the unit: chorus depth, phaser depth and feedback, rotary speed or tremolo speed.' }),
  all('effect', 'Modulation level', 'Effects', { help: 'The level of the effect selected on the unit. Each sound brings its own effect.' }), all('reverb', 'Reverb mix', 'Effects', { help: 'The level of the reverb selected on the unit.' }),
];
function sendSound(p, _v, d) {
  if (p.whole) return sendAll(d); // (the unit starts a new sound with its own wheel value)
  return [cc(p.part === undefined ? COMMON_CH : channelOf(d, p.part), p.cc, d[p.offset])];
}

// ---------------------------------------------------------------- unit page
const KINDS = ['As set on the unit', 'Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Plate', 'Delay', 'Pan delay'];
const BANDS = ['low', 'low mid', 'high mid', 'high'];
const unitParams = [];
const unitP = (key, label, group, n, x = {}) => unitParams.push({ key, label, group, offset: unitParams.length, setting: n, start: 64, max: 127, ...x });
unitP('transpose', 'Transpose', 'Tuning', 1, { min: 58, max: 69, format: plus(64), help: 'Half tones, for the keys of the unit.' });
unitP('tune', 'Master tune', 'Tuning', 4, { start: 99, max: 127, format: (v) => `${plus(99)(v)} cents`, help: 'The unit goes to +99 cents. MIDI reaches +28.' });
BANDS.forEach((b, i) => {
  const n = [10, 12, 15, 18][i], q = i === 1 || i === 2;
  unitP(`gain${i}`, 'Gain', `Equaliser: ${b}`, n, { format: plus(64) }); unitP(`freq${i}`, 'Frequency', `Equaliser: ${b}`, n + 1); if (q) unitP(`q${i}`, 'Q', `Equaliser: ${b}`, n + 2);
});
unitP('kind', 'Type', 'Reverb', 20, { start: 0, max: 8, options: opts(KINDS), relayout: true, help: 'More types than the panel has. A reverb or preset selected on the unit takes its place. Only the names Room 3, Hall 2 and Delay are proven for this unit; the others follow the usual order of such sound chips.' });
unitP('time', 'Time', 'Reverb', 23, { dynamic: (d) => ({ hidden: !d[KIND] }) });
const KIND = unitParams.find((p) => p.key === 'kind').offset, TIME = KIND + 1;
const initUnit = () => Uint8Array.from(unitParams.map((p) => p.start));
const unitMsgs = (d, list) => list.flatMap((p) => (p.offset === KIND ? (d[KIND] ? [setting(p.setting, d[KIND] - 1), setting(23, d[TIME])] : []) : p.offset === TIME && !d[KIND] ? [] : p.offset === TIME ? [setting(p.setting, d[TIME])] : [setting(p.setting, d[p.offset])]));
for (const p of [...soundParams, ...unitParams]) { p.min ??= 0; if (p.options) p.max = p.options.length - 1; }

// ---------------------------------------------------------------- library
const FILE = [0xf0, 0x7d, ...[...'NUMA1'].map((c) => c.charCodeAt(0))]; // the editor's own file of one sound page: no unit reads it
const toFile = (d) => [...FILE, ...d, 0xf7];
const fromFile = (raw) => (raw?.length === FILE.length + SIZE + 1 && FILE.every((b, i) => raw[i] === b) ? check(Uint8Array.from(raw.slice(FILE.length, -1))) : null);
const check = (d) => { for (const p of soundParams) d[p.offset] = clamp(d[p.offset], p.min, p.max); return d; };
const nameOf = (d) => [SOUNDS[d[S.sound1]]?.[0], d[S.on2] ? SOUNDS[d[S.sound2]]?.[0] : null].filter(Boolean).join(' + ');
function toCommon(d) {
  const parts = seq(2, (i) => { const [name, number] = SOUNDS[d[i ? S.sound2 : S.sound1]]; return { label: `Sound ${i + 1}`, on: i ? !!d[S.on2] : true, channel: channelOf(d, i), name, program: { bank: 0, number }, level: d[i ? S.volume2 : S.volume1] / 127 }; });
  return { model: COMMON_MODEL, kind: 'performance', name: nameOf(d), keyMode: 'layer', parts, extra: { family: FAMILY, model: FAMILY, data: toBase64(d), match: hashBytes(d) } };
}
function fromCommon(c, base) {
  const r = emptyReport(), d = Uint8Array.from(base?.length === SIZE ? base : init());
  if (c?.extra?.family === FAMILY && c.extra.data) { const raw = fromBase64(c.extra.data); if (raw.length === SIZE) { r.mapped.push('every setting'); return { data: check(Uint8Array.from(raw)), report: r }; } }
  const parts = (c?.parts ?? []).filter((p) => p?.on !== false), names = SOUNDS.map(([n]) => n);
  d[S.on2] = 0;
  parts.forEach((p, i) => {
    if (i > 1) { r.dropped.push(`part ${i + 1}: the ${NAME} plays two sounds`); return; }
    const k = p?.name ? nearestName(p.name, names) : -1;
    if (i) d[S.on2] = 1;
    if (k >= 0) { d[i ? S.sound2 : S.sound1] = k; r.approximated.push(`sound ${i + 1}: ${names[k]} for ${p.name}`); } else r.dropped.push(`sound ${i + 1}: ${p?.name ?? 'no name'}`);
    if (Number.isFinite(p?.level)) { d[i ? S.volume2 : S.volume1] = clamp(p.level * 127, 0, 127); r.mapped.push(`sound ${i + 1}: volume`); }
  });
  return { data: d, report: tidy(r) };
}

// ---------------------------------------------------------------- demo mode: the unit's side, as its program does it
function simulate() {
  const part = (sound, on) => ({ sound, on, volume: 127, reverb: 64, effect: 64 });
  const fresh = (i) => ({ parts: [part(i % 10, true), part(0, false)], volume: 127, balance: 127, wheel: 64, reverb: 64, effect: 64 });
  const st = { ...fresh(0), preset: 0, settings: {} };
  return {
    state: st,
    handle(raw) {
      const b = Array.from(raw), ch = b[0] & 15, k = b[0] & 0xf0, x = readSetting(b);
      if (x) { st.settings[x[0]] = x[1]; return []; }
      if (k === 0xc0 && ch === COMMON_CH && b[1] < PRESETS) { Object.assign(st, fresh(b[1]), { preset: b[1] }); return []; }
      const s = SOUNDS.findIndex(([, n]) => n === b[1]), [p, q] = st.parts;
      if (k === 0xc0 && ch === 0 && s >= 0) { Object.assign(p, { sound: s, on: true }); q.on = false; st.wheel = 64; }
      if (k === 0xc0 && ch === 1 && s >= 0) { const was = p.sound; if (RANK[s] > RANK[was]) { p.sound = s; q.sound = was; } else q.sound = s; p.on = q.on = true; st.wheel = 64; }
      if (k === 0xb0) {
        const key = Object.entries(ch === COMMON_CH ? ALL_CC : PART_CC).find(([, c]) => c === b[1])?.[0];
        if (key && ch === COMMON_CH) st[key] = b[2]; else if (key && ch < 2) st.parts[ch][key] = b[2];
      }
      return [];
    },
  };
}

const sound = {
  key: 'sound', page: 'Sound', icon: '♪', label: 'Sound', size: SIZE, cols: 3, init, params: soundParams, autoLoad: false,
  sendParam: sendSound, name: nameOf,
  note: `The ${NAME} cannot send its values. Send all sets it to this page. To keep the sound, hold FUNCTION on the unit and store it as a preset.`,
  sendAll: { label: 'Send all', title: `All values of this page to the ${NAME}. Nothing is stored`, memory: false, build: sendAll },
  toSyx: (d) => [toFile(d)], fromSyx: (msgs) => { for (const m of msgs) { const d = fromFile(m); if (d) return d; } return null; },
  slots: {
    label: 'Presets of the unit', banks: [['p', 'Presets']], count: PRESETS, slotLabel: (_b, i) => `P${String(i + 1).padStart(2, '0')}`, writable: () => false,
    recall: (_b, i) => [0xc0 | COMMON_CH, i], note: 'Selects a preset on the unit. This page keeps its own values, because the unit does not send the preset.',
  },
  generator: { exclude: (p) => p.key === 'volume' || p.key === 'on2' },
  toCommon, fromCommon,
};
const unit = {
  key: 'unit', page: 'Unit', icon: '⚙', label: 'Unit settings', size: unitParams.length, cols: 4, init: initUnit, params: unitParams, mainlib: false, autoLoad: false, name: () => '',
  sendParam: (p, _v, d) => { const m = unitMsgs(d, [p]); return m.length ? m : null; },
  note: `These settings go to the ${NAME} at once and last until you switch it off. The unit does not send them.`,
  sendAll: { label: 'Send all', title: `All values of this page to the ${NAME}. Nothing is stored`, memory: false, build: (d) => unitMsgs(d, unitParams.filter((p) => p.offset !== TIME)) },
};

const TEXT = { 1: 'transpose', 4: 'master tune', 20: 'reverb type', 23: 'reverb time' };
export default {
  sysex: { manufacturer: [0x00, 0x20, 0x1a] }, deviceId: false, identity: false, sds: false, defaultChannel: COMMON_CH, // (channel 16 plays both sounds)
  coverage: 'Edits both sounds with their levels and sends, the balance, the effect and reverb levels, transpose, tuning, a 4-band equaliser and 8 reverb types, all heard at once. The 50 presets are selected here and stored on the unit. The effect type is chosen on the unit.',
  unitSetup: [{ name: 'Output', value: 'USB or MIDI IN', need: 'editing.', more: `The ${NAME} listens on channels 1, 2 and 16 at both inputs. Nothing has to be set.` }],
  simulate,
  recognise: (raw) => !!fromFile(raw), isOwn: (raw) => !!fromFile(raw) || !!readSetting(raw),
  describe: (raw) => { const d = fromFile(raw), x = readSetting(raw); return d ? `${NAME} sound page "${nameOf(d)}"` : x ? `${NAME} setting: ${TEXT[x[0]] ?? (x[0] >= 10 && x[0] < 20 ? 'equaliser' : `number ${x[0]}`)} ${x[1]}` : null; },
  libraryItems: (msgs) => msgs.map((m) => fromFile(m)).filter(Boolean).map((d, k) => ({ key: `s${k}`, label: 'Sound', name: nameOf(d), object: 'sound', data: d, msgs: [toFile(d)] })),
  skipOnSend: (raw) => (fromFile(raw) ? 'a sound page: open it on the Sound page and select Send all' : null),
  // messages 7Fh belong to a lock of the unit: they never go out
  neverSend: (raw) => (raw?.[0] === 0xf0 && raw[1] === 0 && raw[2] === 0x20 && raw[3] === 0x1a && !(readSetting(raw) && unitParams.some((p) => p.setting === raw[9])) ? `a message that the editor does not use on the ${NAME}` : null),
  objects: [sound, unit],
  midiNotes: [
    'Channel 1: program change selects the sound and ends a layer. Channel 2: program change adds the second sound. The unit puts the two in its own order.',
    'Channel 16: program change 1 to 50 selects a preset; controllers 1 (free wheel), 7, 8 (balance), 91 and 93 set the preset.',
    'Unit settings: F0 00 20 1A 00 0A 01 00 00, number, value, F7.',
  ],
  _test: { S, channelOf, sendAll, unitParams, soundParams, init, initUnit, unitMsgs, toFile, fromFile, RANK, readSetting },
};
