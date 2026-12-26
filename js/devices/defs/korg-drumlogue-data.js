// Korg drumlogue: what its control changes set, from Korg's published MIDI implementation chart (owner's manual) and list of control changes
// (docs/devices/korg-drumlogue.md). Its system program is encrypted: where the documents do not say how a value is shown, the text here is assumed.
//   GLOBAL SETTINGS, MIDI ROUTING, CH: 1 to 16: everything on that channel; "1-12", "2-13"...: one channel for each part, 12 in a row.
//   The second way has more settings, and level, pan and sends of each part with the usual numbers (7, 10, 91, 92).
// One byte a setting here: its value, or its place in the list.

export const NAME = 'drumlogue', PROGRAMS = 128, KITS = 128, SAMPLES = 128, ONE = 0, EACH = 1;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
/** The parts in the order of their channels, with the note that plays each on one channel. */
export const PARTS = [
  ['bd', 'Bass Drum', 36], ['sd', 'Snare Drum', 40], ['lt', 'Low Tom', 45], ['ht', 'High Tom', 50], ['ch', 'Closed Hi-hat', 42], ['oh', 'Open Hi-hat', 46], ['rs', 'Rimshot', 37], ['cp', 'Clap', 39], ['sp1', 'Sample 1', 52], ['sp2', 'Sample 2', 53], ['multi', 'Multi Engine', 55],
].map(([key, label, note], n) => ({ key, label, note, n }));
export const MASTER = 11, COUNT = 12;
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`;

// ---------------------------------------------------------------- how a value is shown
/** Around 64: the lowest value, 0 and the highest. */
const around = (v, most) => (v < 64 ? ((v - 64) / 64) * most : ((v - 64) / 63) * most), num = (t) => Number.parseFloat(String(t).replace(',', '.'));
const nearest = (f) => (t) => { const want = num(t); if (!Number.isFinite(want)) return null; return upTo(128).reduce((a, v) => (Math.abs(f(v) - want) < Math.abs(f(a) - want) ? v : a), 64); };
const sign = (x, n) => `${x > 0 ? '+' : ''}${x.toFixed(n)}`;
const tune = (v) => around(v, 24), percent = (v) => around(v, 100), side = (v) => Math.round(around(v, 100));
const KIND = {
  n: { min: 0, max: 127, control: 'knob' }, // 0 to 127
  l: { min: 0, max: 127, control: 'knob' }, // a level; with one channel for each part 7 and 39
  t: { min: 0, max: 127, control: 'knob', format: (v) => `${sign(tune(v), 1)} st`, parse: nearest(tune) },
  b: { min: 0, max: 127, control: 'knob', format: (v) => `${sign(percent(v), 0)}%`, parse: nearest(percent) },
  p: { min: 0, max: 127, control: 'knob', format: (v) => { const x = side(v); return x ? `${x < 0 ? 'L' : 'R'}${Math.abs(x)}` : 'Center'; } },
  k: { min: 0, max: 127, control: 'list', options: upTo(128).map((n) => [n, `${noteName(n)} (${n})`]), whole: true },
};
const list = (...l) => ({ options: l.map((x, i) => [i, x]) });
const DRIVE = list('OFF', 'LOW', 'HIGH'), RETURN = list('PRE', 'POST'), HOLD = list('0', '1', '2', '3'), RATIO = list('1/4', '1/2', '3/4', ...upTo(16).map((i) => `${i + 1}x`)), ENV = list('AR', 'ASR', 'GATE');

// ---------------------------------------------------------------- the settings
// [key, label, kind, control change on one channel, control change with a channel for each part]; null: none there
const LEVEL = (cc) => ['level', 'Level', 'l', cc, 7], MIX = [['pan', 'Pan', 'p', null, 10], ['rev', 'Reverb Send', 'n', null, 91], ['dly', 'Delay Send', 'n', null, 92]];
const START = (a, b) => [['start', 'Sample Start', 'n', null, a], ['end', 'Sample End', 'n', null, b]];
const tom = (a, b) => [['tune', 'Tune', 'n', a, a], ['detune', 'Detune', 'n', a + 1, a + 1], ['decay', 'Decay', 'n', a + 2, a + 2], ['sweep', 'Sweep', 'n', null, b], ['attack', 'Attack', 'n', null, b + 1], ['drive', 'Drive', DRIVE, null, b + 2]];
const OF = {
  bd: [LEVEL(24), ['tune', 'Tune', 'n', 20, 20], ['drive', 'Drive', 'n', 21, 21], ['attack', 'Attack', 'n', 22, 22], ['decay', 'Decay', 'n', 23, 23], ['sweep', 'Sweep', 'n', null, 24], ['sweeptime', 'Sweep Time', 'n', null, 25], ['hold', 'Hold', HOLD, null, 26]],
  sd: [LEVEL(29), ['tune', 'Tune', 'n', 25, 25], ['snappy', 'Snappy Level', 'n', 26, 26], ['snappydecay', 'Snappy Decay', 'n', 27, 27], ['decay', 'Decay', 'n', 28, 28], ['tone', 'Tone', 'n', null, 29]],
  lt: [LEVEL(49), ...tom(46, 49)], ht: [LEVEL(53), ...tom(50, 53)],
  ch: [LEVEL(63), ['tune', 'Tune', 't', 61, 61], ['attack', 'Attack', 'n', null, 63], ['decay', 'Decay', 'n', 62, 62], ...START(80, 81)],
  oh: [LEVEL(82), ['tune', 'Tune', 't', 80, 80], ['attack', 'Attack', 'n', null, 82], ['decay', 'Decay', 'n', 81, 81], ...START(83, 85)],
  rs: [LEVEL(57), ['tune', 'Tune', 't', 55, 55], ['decay', 'Decay', 'n', 56, 56], ...START(57, 58)],
  cp: [LEVEL(60), ['tune', 'Tune', 't', 58, 58], ['attack', 'Attack', 'n', null, 60], ['decay', 'Decay', 'n', 59, 59], ...START(61, 62)],
  sp1: [LEVEL(105), ['tune', 'Tune', 't', 102, 102], ['attack', 'Attack', 'n', 103, 103], ['decay', 'Decay', 'n', 104, 104], ...START(105, 106)],
  sp2: [LEVEL(109), ['tune', 'Tune', 't', 106, 106], ['attack', 'Attack', 'n', 107, 107], ['decay', 'Decay', 'n', 108, 108], ...START(109, 110)],
  multi: [LEVEL(54)],
};
const row = (part, section, group, [key, label, kind, one, each], id = `${part.key ?? part}_${key}`) => {
  const k = typeof kind === 'string' ? KIND[kind] : kind; return { key: id, label, group, section, part: part.n ?? MASTER, one, each, level: kind === 'l', ...k };
};
const G = { vpm: 'VPM', noise: 'Noise', user: 'User Synth', delay: 'Delay', reverb: 'Reverb', fx: 'Master Effect' };
const multi = PARTS[10], master = { key: 'master', n: MASTER };
const rows = [
  ...PARTS.flatMap((p) => [...OF[p.key], ...MIX].map((x) => row(p, p.key, p.label, x))),
  ...[['note', 'Note', 'k', 110, 110], ['index', 'Index', 'n', 111, 111], ['ratio', 'Ratio', RATIO, 112, 112], ['indexmod', 'Index Mod', 'b', null, 109], ['noise', 'Noise', 'n', null, 108], ['env', 'EG Type', ENV, 113, 113], ['attack', 'Attack', 'n', 114, 114], ['release', 'Release', 'n', 115, 115]].map((x) => row(multi, 'multi', G.vpm, x, `vpm_${x[0]}`)),
  ...[['color', 'Color', 'n', 116, 116], ['attack', 'Attack', 'n', 117, 117], ['release', 'Release', 'n', 118, 118], ['peak', 'Peak', 'n', 119, 119]].map((x) => row(multi, 'multi', G.noise, x, `noise_${x[0]}`)),
  ...upTo(16).map((i) => ({ ...row(multi, 'multi', G.user, [`p${i}`, `Param ${i + 1}`, 'n', i < 4 ? 16 + i : null, 16 + i], `synth_p${i}`), unitOf: 'synth', place: i })),
  row(master, 'master', 'Master', ['volume', 'Master Volume', 'l', 7, 7]),
  row(master, 'master', G.delay, ['level', 'Level', 'n', 92, 92], 'delay_level'), row(master, 'master', G.delay, ['return', 'Return', RETURN, 44, 44], 'delay_return'), row(master, 'master', G.delay, ['rev', 'Reverb Send', 'n', 45, 45], 'delay_rev'),
  ...upTo(16).map((i) => ({ ...row(master, 'master', G.delay, [`p${i}`, `Param ${i + 1}`, 'n', i < 3 ? 12 + i : null, 12 + i], `delay_p${i}`), unitOf: 'delay', place: i })),
  row(master, 'master', G.reverb, ['level', 'Level', 'n', 91, 91], 'reverb_level'), row(master, 'master', G.reverb, ['return', 'Return', RETURN, 83, 83], 'reverb_return'),
  ...upTo(16).map((i) => { const cc = [85, 86, 87, 89, 90][i] ?? 97 + i; return { ...row(master, 'master', G.reverb, [`p${i}`, `Param ${i + 1}`, 'n', i < 4 ? cc : null, cc], `reverb_p${i}`), unitOf: 'reverb', place: i }; }),
  ...upTo(16).map((i) => ({ ...row(master, 'master', G.fx, [`p${i}`, `Param ${i + 1}`, 'n', null, 46 + i], `fx_p${i}`), unitOf: 'master', place: i })),
];

// ---------------------------------------------------------------- what the editor keeps for itself: the channels, and which user units play
export const UNIT_KINDS = { synth: 'User Synth', delay: 'Delay', reverb: 'Reverb', master: 'Master Effect' };
export const unitsSeen = (ctx) => ctx?.settings?.drumlogueUnits ?? {};
const own = [
  { key: 'mode', label: 'Channels', group: 'MIDI', section: 'master', options: [[ONE, 'One channel'], [EACH, 'One for each part']], relayout: true, help: 'As MIDI ROUTING, CH says on the unit: a single number, or two (1-12). With two there are more settings here.' },
  ...Object.entries(UNIT_KINDS).map(([kind, group]) => ({
    key: `${kind}_unit`, label: 'Unit', group, section: kind === 'synth' ? 'multi' : 'master', min: 0, max: 127, control: 'list', relayout: true, options: [[0, 'Not named here']], kindOf: kind,
    dynamic: (d, ctx) => { const l = unitsSeen(ctx)[kind] ?? [], v = d[AT[`${kind}_unit`]]; return { options: [[0, 'Not named here'], ...l.map((u, i) => [i + 1, u.name]), ...(v > l.length ? [[v, `Unit ${v}`]] : [])] }; },
    help: 'Choose the unit that plays on the drumlogue, to see the names of its settings here. This sends nothing. Open the drive on the page Drive first.',
  })),
].map((p) => ({ ...p, local: true, generator: false }));

const DYNAMIC = (p) => (d, ctx) => {
  const each = d[AT.mode] === EACH; if ((each ? p.each : p.one) === null) return { hidden: true }; if (!p.unitOf) return {};
  const n = d[AT[`${p.unitOf}_unit`]], u = n ? unitsSeen(ctx)[p.unitOf]?.[n - 1] : null; if (!u) return {};
  const s = u.params[p.place]; if (!s?.name) return { hidden: true };
  return { label: s.name, help: `${s.low} to ${s.high}. The value is shown from 0 to 127.` };
};
export const PARAMS = [...own, ...rows].map((p, offset) => ({ ...p, offset, size: 1, ...(p.local ? {} : { dynamic: DYNAMIC(p) }) }));
export const SIZE = PARAMS.length, AT = Object.fromEntries(PARAMS.map((p) => [p.key, p.offset])), BY_KEY = new Map(PARAMS.map((p) => [p.key, p])), SENT = PARAMS.filter((p) => !p.local);
const START_AT = { vpm_note: 60, vpm_ratio: 3, delay_level: 90, reverb_level: 90, master_volume: 100 };
export function initSound() {
  const d = new Uint8Array(SIZE); for (const p of SENT) d[p.offset] = START_AT[p.key] ?? (p.options ? 0 : /_end$/.test(p.key) ? 127 : p.level ? 100 : p.format || /tune$/.test(p.key) ? 64 : /decay$|release$|index$|_p\d+$/.test(p.key) ? 64 : 0); return d;
}
export const isSound = (d) => d?.length === SIZE && PARAMS.every((p) => d[p.offset] <= (p.options && !p.kindOf ? p.options.length - 1 : 127));

// ---------------------------------------------------------------- the messages
const listed = (p) => p.options && !p.whole;
/** The value of a control change: a list goes as the middle of its band, all bands alike (assumed). */
export const toCC = (p, v) => (listed(p) ? Math.floor(((2 * v + 1) * 64) / p.options.length) : v & 127);
export const fromCC = (p, v) => (listed(p) ? Math.floor((v * p.options.length) / 128) : v);
/** The messages for one setting; none where it has no control change. */
export function messagesFor(p, d, channel) {
  if (p.local) return []; const each = d[AT.mode] === EACH, cc = each ? p.each : p.one; if (cc === null) return [];
  const s = 0xb0 | (each ? channel + p.part : channel) & 15, v = toCC(p, d[p.offset]); return cc === 7 ? [[s, 7, v], [s, 39, v]] : [[s, cc, v]];
}
export const allMessages = (d, channel) => SENT.flatMap((p) => messagesFor(p, d, channel));
/** The setting that a control change on `on` reaches; null for others. */
export function find(d, channel, on, cc) {
  const each = d[AT.mode] === EACH; if (!each && on !== channel) return null; const part = (on - channel) & 15;
  return SENT.find((p) => (each ? p.part === part && p.each === cc : p.one === cc)) ?? null;
}
/** A program: a bank of 16 is a letter. */
export const programLabel = (n) => `${'ABCDEFGH'[n >> 4]}${(n & 15) + 1}`;
