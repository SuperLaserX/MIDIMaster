// Yamaha RM50 (EPROM 1.06): voices, kits, MIDI channels, system settings and the program change table as editor data, and their messages
// (docs/devices/yamaha-rm50.md). The unit has no edit buffer: a setting goes straight into a memory, named in the message.
//   voice    6 bytes of settings of its own (level, pan, pitch, decay, filter, balance), then the voice: 66 bytes, two waves of 26 each
//   kit      217 bytes: name, bend range, six trigger notes, 49 keys of 3 bytes, a second voice for the lower 24 keys (2 bytes each)
//   multi    86 bytes: 6 unused ones, then 5 for each MIDI channel
//   system   690 bytes: triggers, click, MIDI, then the key macros;  programs   256 bytes: what each program number chooses
// A reference to a voice takes two bytes everywhere: 4 bits, then 1 bit of the bank, 7 bits of the number.
import { PRESET_VOICES, PRESET_KITS, WAVES, CUTOFFS } from './yamaha-rm50-data.js';

export const YAMAHA = 0x43;
export const SIZE = { voice: 72, kit: 217, multi: 86, system: 690, programs: 256 };
const seq = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), text = (s) => Array.from(s, (c) => c.charCodeAt(0));
const list = (names) => names.map((n, i) => [i, n]), numbers = (n, f = String, from = 0) => seq(n, (i) => [from + i, f(from + i)]);

// ------------------------------------------------------------------ the memories
export const BANKS = ['P-BD', 'P-SD', 'P-TM', 'P-CY', 'P-PC', 'P-SE', 'I-MX', 'I-BD', 'I-SD', 'I-TM', 'I-CY', 'I-PC', 'I-SE', 'C-MX', 'C-BD', 'C-SD', 'C-TM', 'C-CY', 'C-PC', 'C-SE', 'W-S1', 'W-S2', 'W-S3', 'OFF'];
export const COUNTS = [102, 108, 107, 65, 67, 51, 128, 102, 108, 107, 65, 67, 51, 128, 102, 108, 107, 65, 67, 51, 32, 32, 32, 1];
export const OFF = 23, INTERNAL = 6, WAVE_BANK = 20;
/** The banks whose voices can be changed whole, and those of which only the six settings can. */
export const isWhole = (bank) => bank === INTERNAL || (bank >= WAVE_BANK && bank < OFF), isPresetCopy = (bank) => bank > INTERNAL && bank < 13;
export const presetNames = (bank) => (bank < 6 ? PRESET_VOICES[bank] : isPresetCopy(bank) ? PRESET_VOICES[bank - 7] : null);
export const KIT_BANKS = [[0, 'Preset'], [1, 'Internal'], [2, 'Card']], KITS = 64;

// ------------------------------------------------------------------ messages
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
/** One setting: group (1 channels, 2 kits, 3 voices, 4 system, 5 programs), bank, number, part, setting, value. */
export const change = (ctx, group, bank, no, part, setting, value) => [0xf0, YAMAHA, 0x10 | dev(ctx), 0x30, group, bank, no, part, setting, (value >> 7) & 127, value & 127, 0xf7];
export function parseChange(b) {
  if (b?.length !== 12 || b[0] !== 0xf0 || b[1] !== YAMAHA || (b[2] & 0xf0) !== 0x10 || b[3] !== 0x30) return null;
  return { group: b[4], bank: b[5], no: b[6], part: b[7], setting: b[8], value: (b[9] << 7) | b[10] };
}
// The dumps: [kind, the unit's name for it, one (7Ah: with a number) or all, blocks, items in a block, bytes of an item, the length it states]
const KINDS = [
  ['voice', '0087VC', true, 1, 1, 72, 0xaa], ['kit', '0087KT', true, 1, 1, 217, 0x1cc], ['voices', '0087VI', false, 4, 32, 72, 0xe1a], ['waves', '0087VW', false, 4, 24, 72, 0xd8a],
  ['presets', '0087EP', false, 2, 1, 1500, 0xbc2], ['kits', '0087KI', false, 8, 8, 217, 0xd9a], ['multi', '0087ML', false, 1, 1, 86, 0xb6], ['system', '0087SY', false, 1, 1, 690, 0x56e], ['programs', '0087PC', false, 1, 1, 256, 0x20a],
].map(([kind, id, one, blocks, items, size, stated]) => ({ kind, id: `LM  ${id}`, one, blocks, items, size, stated }));
const kindOf = (kind) => KINDS.find((k) => k.kind === kind);
const HEX = '0123456789ABCDEF', hex = (d) => Array.from(d, (b) => [HEX.charCodeAt(b >> 4), HEX.charCodeAt(b & 15)]).flat();
const digit = (c) => (c >= 48 && c < 58 ? c - 48 : c > 64 && c < 71 ? c - 55 : -1), check = (b) => -b.reduce((x, y) => x + y, 0) & 127;
const head = (k) => (k.one ? 26 : 10);
/** Asks for a dump; for one voice or kit from any bank. The answer names `no` as the place it belongs to. */
export function askDump(ctx, kind, bank = 0, no = 0) {
  const k = kindOf(kind);
  return [0xf0, YAMAHA, 0x20 | dev(ctx), k.one ? 0x7a : 0x7e, ...text(k.id), ...(k.one ? [...new Array(12).fill(0), bank << 1, no & 127, 0, no & 127] : []), 0xf7];
}
export function parseAsk(b) {
  if (b?.[0] !== 0xf0 || b[1] !== YAMAHA || (b[2] & 0xf0) !== 0x20 || (b[3] !== 0x7a && b[3] !== 0x7e)) return null;
  const id = String.fromCharCode(...b.slice(4, 14)), k = KINDS.find((x) => x.id === id && x.one === (b[3] === 0x7a));
  return !k || b.length !== (k.one ? 31 : 15) ? null : k.one ? { kind: k.kind, bank: b[26] >> 1, no: b[27], place: b[29] } : { kind: k.kind, place: 0 };
}
/** A dump: `d` all its bytes one after another; one voice goes into I-MX, one kit into Internal. */
export function dumpMsg(ctx, kind, no, d) {
  const k = kindOf(kind), out = [0xf0, YAMAHA, dev(ctx), k.one ? 0x7a : 0x7e], n = k.items * k.size;
  for (let b = 0; b < k.blocks; b++) {
    const body = [...text(k.id), ...(k.one ? [...new Array(14).fill(0), 0, no & 127] : []), ...hex(d.subarray(b * n, (b + 1) * n))];
    out.push(k.stated >> 7, k.stated & 127, ...body, check(body));
  }
  return [...out, 0xf7];
}
/** A dump taken apart: { kind, no, data }; null: another message, or a damaged one. */
export function parseDump(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== YAMAHA || raw[2] & 0xf0 || (raw[3] !== 0x7a && raw[3] !== 0x7e) || raw.at(-1) !== 0xf7) return null;
  const id = String.fromCharCode(...raw.slice(6, 16)), k = KINDS.find((x) => x.id === id && x.one === (raw[3] === 0x7a));
  if (!k) return null;
  const n = k.items * k.size, step = 2 + head(k) + 2 * n + 1;
  if (raw.length !== 4 + k.blocks * step + 1) return null;
  const data = new Uint8Array(k.blocks * n);
  for (let b = 0; b < k.blocks; b++) {
    const at = 4 + b * step, body = raw.slice(at + 2, at + step);
    if (String.fromCharCode(...body.slice(0, 10)) !== k.id || body.some((x) => x > 127) || body.reduce((x, y) => x + y, 0) & 127) return null;
    for (let i = 0; i < n; i++) {
      const h = digit(body[head(k) + 2 * i]), l = digit(body[head(k) + 2 * i + 1]);
      if (h < 0 || l < 0) return null;
      data[b * n + i] = (h << 4) | l;
    }
  }
  return { kind: k.kind, ...(k.one ? { no: raw[31] } : {}), data };
}
/** The voices or kits of a dump of all: { bank, no, data }. */
export function itemsOf(x) {
  const size = x.kind === 'kits' ? SIZE.kit : SIZE.voice;
  return seq(x.data.length / size, (i) => ({ bank: x.kind === 'kits' ? 1 : x.kind === 'waves' ? WAVE_BANK + (i >> 5) : INTERNAL, no: x.kind === 'waves' ? i & 31 : i, data: x.data.slice(i * size, (i + 1) * size) }));
}
/** Its real pauses are not known (that part of its program is missing): half as much again as a TG500 needs. */
export function gapAfter(b) {
  if (b[0] !== 0xf0 || b[1] !== YAMAHA) return 0;
  const wire = Math.ceil(b.length * 0.32), kind = b[2] & 0xf0;
  return kind === 0x20 ? 180 : kind === 0x10 ? wire + 5 : wire + 60;
}

// ------------------------------------------------------------------ names
const nameAt = (kind) => (kind === 'voice' ? [9, 8] : [0, 10]);
export const nameOf = (kind) => (d) => { const [at, n] = nameAt(kind); return String.fromCharCode(...d.subarray(at, at + n)).replace(/[^\x20-\x7e]/g, ' ').trimEnd(); };
export const setName = (kind) => (d, s) => { const [at, n] = nameAt(kind); d.set(text(String(s ?? '').replace(/[^\x20-\x7e]/g, ' ').slice(0, n).padEnd(n)), at); return d; };
/** The letters that differ, as settings. */
export const nameChanges = (ctx, kind, bank, no, d, before) => { const [at, n] = nameAt(kind); return seq(n).filter((i) => !before || d[at + i] !== before[at + i]).map((i) => change(ctx, kind === 'voice' ? 3 : 2, bank, no, kind === 'voice' ? 1 : 0, i, Math.max(32, d[at + i] & 127))); };

// ------------------------------------------------------------------ settings
// `m`: where the setting lies in a message, [part, setting]; `v(d)`: its value there (default: as stored); `covers`: its bytes
const p = (key, label, group, offset, m, more = {}) => ({ key, label, group, offset, size: 1, m, ...more });
const bits = (i, n, w) => ({ get: (d) => (d[i] >> n) & ((1 << w) - 1), set: (d, v) => { const k = ((1 << w) - 1) << n; d[i] = (d[i] & ~k) | ((v << n) & k); } });
const SWITCH = { options: list(['off', 'on']), control: 'switch' }, sign = (v) => (v < 0 ? String(v) : `+${v}`);
const offset = (i, mid) => ({ min: -mid, max: mid, format: sign, get: (d) => d[i] - mid, set: (d, v) => { d[i] = v + mid; } });
const plain = (max, min = 0) => ({ min, max });
const nibble = (i, n) => ({ min: -7, max: 7, format: sign, get: (d) => { const v = (d[i] >> n) & 15; return v & 8 ? -(v & 7) || 0 : v; }, set: (d, v) => { d[i] = (d[i] & ~(15 << n)) | ((v < 0 ? 8 | -v : v) << n); }, v: (d) => { const v = (d[i] >> n) & 15; return v === 8 ? 0 : v; } });

/** The voice two bytes name. */
export const refBank = (d, i) => ((d[i] & 15) << 1) | (d[i + 1] >> 7), refNo = (d, i) => d[i + 1] & 127;
export function setRef(d, i, bank, no) { d[i] = (d[i] & 0xf0) | (bank >> 1); d[i + 1] = ((bank & 1) << 7) | Math.min(no, COUNTS[bank] - 1); }
/** The voices of a bank as the unit lists them, with the names known. */
export function voiceChoices(ctx, bank) {
  const known = presetNames(bank);
  return numbers(COUNTS[bank], (i) => { const name = known?.[i] ?? ctx?.names?.voice?.get?.(`${bank}:${i}`); return name ? `${i + 1} ${String(name).trim()}` : String(i + 1); });
}
export const kitChoices = (ctx, bank) => numbers(KITS, (i) => { const name = bank === 0 ? PRESET_KITS[i] : bank === 1 ? ctx?.names?.kit?.get?.(`1:${i}`) : null; return name ? `${i + 1} ${String(name).trim()}` : String(i + 1); });
const NOTHING = (v) => ({ hidden: true, readOnly: true, options: [[v, '-']] }); // nothing to choose: tables show it as a dash
const BANK_LIST = list(BANKS), NO_OFF = BANK_LIST.slice(0, OFF);
/** The two parameters of a reference: bank and voice. */
const reference = (key, label, group, i, m, more = {}) => {
  const v = (d) => (refBank(d, i) << 7) | refNo(d, i), covers = [i, i + 1], hide = more.hide ?? (() => false);
  return [
    p(`${key}bank`, more.bankLabel ?? 'Bank', group, i, m, { options: BANK_LIST, relayout: true, v, covers, get: (d) => Math.min(OFF, refBank(d, i)), set: (d, b) => setRef(d, i, b, b === OFF ? 0 : refNo(d, i)), dynamic: (d) => (hide(d) ? { hidden: true } : {}) }),
    p(`${key}voice`, label, group, i + 1, m, { options: voiceChoices(null, 0), control: 'list', v, covers, get: (d) => refNo(d, i), set: (d, n) => setRef(d, i, refBank(d, i), n), dynamic: (d, ctx) => (hide(d) || refBank(d, i) >= OFF ? NOTHING(refNo(d, i)) : { options: voiceChoices(ctx, refBank(d, i)) }) }),
  ];
};

// voices: `d` is 72 bytes as in a dump
export const waveAt = (n) => 20 + 26 * n, sourceOf = (d, n) => (d[waveAt(n)] === 255 ? 3 : d[waveAt(n) + 1] >> 6);
const SOURCES = [[0, 'Preset'], [2, 'Internal'], [1, 'Card'], [3, 'off']], LFO_WAVES = list(['triangle', 'saw down', 'saw up', 'square', 'sine', 'S/H']);
const CURVES = list(['Linear', 'Constant1', 'Constant2', 'Offset1', 'Offset2', 'Hard1', 'Hard2', 'Easy1', 'Easy2', 'Crossfade1', 'Crossfade2', 'Crossfade3']), OUTPUTS = list(['stereo', 'ind1', 'ind2', 'ind3', 'ind4', 'ind5', 'ind6']);
const pitchText = (c) => `${c < 0 ? '-' : '+'}${String(Math.floor(Math.abs(c) / 100)).padStart(2, '0')}.${String(Math.abs(c) % 100).padStart(2, '0')}`;
export const VOICE_PARAMS = [
  p('level', 'Volume', 'Settings', 0, [0, 0], plain(127)), p('balance', 'Balance', 'Settings', 5, [0, 5], { ...offset(5, 64), v: (d) => d[5], help: 'Between wave 1 and wave 2.' }), p('pan', 'Pan', 'Settings', 1, [0, 1], { ...offset(1, 32), v: (d) => d[1] }),
  p('pitch', 'Pitch', 'Settings', 2, [0, 2], { ...offset(2, 64), v: (d) => d[2] }), p('decay', 'Decay', 'Settings', 3, [0, 3], { ...offset(3, 64), v: (d) => d[3] }), p('filter', 'Filter', 'Settings', 4, [0, 4], { ...offset(4, 64), v: (d) => d[4] }),
  p('assign', 'Assign', 'Assign', 8, [1, 10], { options: list(['mono', 'poly', 'mono/alt', 'poly/alt']), help: 'poly/alt needs version 1.06.', ...bits(8, 6, 2) }), p('alt', 'Alternate Group', 'Assign', 7, [1, 8], { options: numbers(8, (v) => (v ? String(v) : 'off')), ...bits(7, 4, 3), help: 'Voices of one group cut each other off.' }),
  p('out', 'Output', 'Assign', 7, [1, 9], { options: OUTPUTS, ...bits(7, 0, 4) }), p('ind', 'Individual Level', 'Assign', 8, [1, 11], { ...plain(63), ...bits(8, 0, 6) }),
].map((x) => ({ ...x, section: 'common' })).concat([0, 1].flatMap((n) => {
  const a = waveAt(n), part = 2 + n, q = (key, label, group, o, i, more) => p(`w${n + 1}${key}`, label, group, a + o, [part, i], { section: `wave${n + 1}`, ...more }), half = (o, s, w) => bits(a + o, s, w);
  const cents = (d) => 100 * d[a + 3] + d[a + 4] - 3600;
  return [
    q('source', 'Wave Memory', 'Wave', 1, 0, { options: SOURCES, relayout: true, covers: [a, a + 1], whole: (d) => sourceOf(d, n) !== 0 || d[a] > 132, v: (d) => d[a], get: (d) => sourceOf(d, n), set: (d, v) => { if (v === 3 || d[a] === 255) d[a] = v === 3 ? 255 : 0; d[a + 1] = (d[a + 1] & 63) | ((v % 3) << 6); }, dynamic: (d) => ({ options: SOURCES.filter(([v]) => v !== 1 || sourceOf(d, n) === 1) }), help: 'Internal: a sample in the RM50\'s own wave memory.' }),
    q('wave', 'Wave', 'Wave', 0, 0, { options: list(WAVES).slice(0, 133), whole: (d) => sourceOf(d, n) !== 0 || d[a] > 132, dynamic: (d) => { const from = sourceOf(d, n); return from === 3 ? { hidden: true } : from ? { options: numbers(255, (v) => String(v + 1)) } : { options: numbers(d[a] > 132 ? d[a] + 1 : 133, (v) => `${v + 1} ${WAVES[v] ?? ''}`.trim()) }; } }),
    q('dir', 'Direction', 'Wave', 5, 7, { options: list(['forward', 'reverse']), ...half(5, 6, 1) }), q('level', 'Level', 'Wave', 1, 3, { ...plain(63), ...half(1, 0, 6) }),
    q('pan', 'Pan', 'Wave', 2, 4, { min: 0, max: 32, help: '0 is left, 16 the middle, 32 right.' }), q('curve', 'Velocity Curve', 'Wave', 25, 0x21, { options: CURVES }),
    q('pitch', 'Pitch', 'Pitch', 3, 5, { min: -3600, max: 3600, format: pitchText, help: 'Semitones and cents.', covers: [a + 3, a + 4], get: cents, set: (d, v) => { d[a + 3] = Math.floor((v + 3600) / 100); d[a + 4] = (v + 3600) % 100; }, also: (d) => [[[part, 6], 0], [[part, 5], d[a + 3]], ...(d[a + 4] ? [[[part, 6], d[a + 4]]] : [])] }),
    q('peglevel', 'EG Level', 'Pitch', 20, 1, { ...offset(a + 20, 72), v: (d) => d[a + 20] }), q('pegrate', 'EG Rate', 'Pitch', 21, 0x1c, plain(63)),
    q('attack', 'Attack', 'Envelope', 5, 8, { ...plain(63), ...half(5, 0, 6) }), q('decay', 'Decay', 'Envelope', 6, 9, plain(63)), q('release', 'Release', 'Envelope', 7, 10, plain(63)), q('punch', 'Punch', 'Envelope', 8, 11, { ...plain(7), ...half(8, 3, 3) }),
    q('ftype', 'Type', 'Filter', 8, 12, { options: list(['THRU', 'LPF12', 'LPF24', 'HPF12', 'HPF24']), relayout: true, ...half(8, 0, 3) }), q('cutoff', 'Cutoff', 'Filter', 9, 13, { min: 0, max: 127, format: (v) => CUTOFFS[v] ?? String(v), dynamic: (d) => (d[a + 8] & 7 ? {} : { hidden: true }) }),
    q('reso', 'Resonance', 'Filter', 10, 14, plain(99)), q('fegrate', 'EG Rate', 'Filter', 12, 16, plain(63)), q('feglevel', 'EG Level', 'Filter', 11, 15, { ...offset(a + 11, 63), v: (d) => d[a + 11] }),
    q('dest', 'Destination', 'LFO', 18, 0x19, { options: list(['off', 'amplitude', 'pitch', 'filter']), ...half(18, 6, 2) }), q('lwave', 'Wave', 'LFO', 15, 0x15, { options: LFO_WAVES, ...half(15, 4, 3) }), q('speed', 'Speed', 'LFO', 16, 0x17, plain(99)),
    q('ldelay', 'Delay', 'LFO', 17, 0x18, plain(99)), q('phase', 'Phase', 'LFO', 18, 0x1a, { ...plain(63), ...half(18, 0, 6) }), q('depth', 'Depth', 'LFO', 19, 0x1b, plain(127)),
    q('slvl', 'Level', 'Velocity', 13, 0x11, nibble(a + 13, 4)), q('spch', 'Pitch', 'Velocity', 13, 0x12, nibble(a + 13, 0)), q('seg', 'EG', 'Velocity', 14, 0x13, nibble(a + 14, 4)), q('sfil', 'Filter', 'Velocity', 14, 0x14, nibble(a + 14, 0)), q('smod', 'Modulation', 'Velocity', 15, 0x16, { ...plain(7), ...half(15, 0, 3), help: 'How far the modulation controller reaches.' }),
    q('reps', 'Repeats', 'Delay', 23, 0x1f, { options: numbers(8, (v) => (v ? String(v) : 'off')), ...half(23, 5, 3) }), q('first', 'First Note', 'Delay', 22, 0x1d, { ...SWITCH, ...half(22, 7, 1) }), q('time', 'Time', 'Delay', 22, 0x1e, { min: 1, max: 128, get: (d) => (d[a + 22] & 127) + 1, set: (d, v) => { d[a + 22] = (d[a + 22] & 128) | (v - 1); }, v: (d) => d[a + 22] & 127 }),
    q('dlevel', 'Level', 'Delay', 23, 0x20, { min: -15, max: 15, format: sign, get: (d) => { const v = d[a + 23] & 31; return v > 15 ? v - 32 : v; }, set: (d, v) => { d[a + 23] = (d[a + 23] & 0xe0) | (v & 31); }, v: (d) => { const v = d[a + 23] & 31; return v > 16 ? 0xe0 | v : v === 16 ? 0xf1 : v; } }),
    q('dpitch', 'Pitch', 'Delay', 24, 2, { min: -120, max: 120, format: (v) => `${v < 0 ? '-' : '+'}${(Math.abs(v) / 10).toFixed(1)}`, help: 'Semitones from one repeat to the next.', get: (d) => (d[a + 24] > 127 ? d[a + 24] - 256 : d[a + 24]), set: (d, v) => { d[a + 24] = v & 255; }, v: (d) => d[a + 24] }),
  ];
}));
export const VOICE_SECTIONS = [{ key: 'common', label: 'Voice' }, { key: 'wave1', label: 'Wave 1' }, { key: 'wave2', label: 'Wave 2' }];

// kits
export const KEYS = 49, FIRST_KEY = 35, SECOND = 24, keyAt = (k) => 0x16 + 3 * k, secondAt = (k) => 0xa9 + 2 * k;
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (n) => `${NAMES[n % 12]}${Math.floor(n / 12) - 2}`;
export const keyName = (k) => (k ? `${noteText(FIRST_KEY + k)} (${FIRST_KEY + k})` : 'B0 / C5');
const FLAGS = [['koff', 'Key Off', 7, 2], ['pb', 'Pitch Bend', 6, 3], ['vol', 'Volume', 5, 4], ['dcy', 'Decay', 4, 5], ['kpan', 'Pan', 3, 6], ['fil', 'Filter', 2, 7], ['bal', 'Balance', 1, 8], ['mod', 'Modulation', 0, 9]];
export const KIT_PARAMS = [
  p('range', 'Pitch Bend Range', 'Kit', 10, [0, 10], plain(12)), ...seq(6, (i) => p(`trig${i + 1}`, `Trigger ${i + 1}`, 'Trigger notes', 11 + i, [0, 11 + i], { options: numbers(KEYS, keyName) })),
].map((x) => ({ ...x, section: 'common' })).concat(seq(KEYS, (k) => {
  const a = keyAt(k), b = secondAt(k), g = keyName(k), at = (i) => [k + 1, i], q = (x) => ({ ...x, section: 'keys' });
  return [...reference(`v1_${k}_`, 'Voice 1', g, a + 1, at(0), { bankLabel: 'Bank 1' }), p(`att1_${k}`, 'Attenuation 1', g, a + 1, at(1), { ...plain(15), ...bits(a + 1, 4, 4) }),
    ...(k < SECOND ? [...reference(`v2_${k}_`, 'Voice 2', g, b, at(10), { bankLabel: 'Bank 2' }), p(`att2_${k}`, 'Attenuation 2', g, b, at(11), { ...plain(15), ...bits(b, 4, 4) })] : []),
    ...FLAGS.map(([key, label, n, i]) => p(`${key}_${k}`, label, g, a, at(i), { ...SWITCH, ...bits(a, n, 1) }))].map(q);
}).flat());
export const KIT_SECTIONS = [{ key: 'keys', label: 'Keys' }, { key: 'common', label: 'Kit' }];
const refText = (d, i) => { const b = refBank(d, i); return b >= OFF ? 'off' : presetNames(b)?.[refNo(d, i)] ?? `${BANKS[b]} ${refNo(d, i) + 1}`; };
const COLUMN = { bank1: (k) => `v1_${k}_bank`, voice1: (k) => `v1_${k}_voice`, att1: (k) => `att1_${k}`, bank2: (k) => `v2_${k}_bank`, voice2: (k) => `v2_${k}_voice`, att2: (k) => `att2_${k}`, ...Object.fromEntries(FLAGS.map(([key]) => [key, (k) => `${key}_${k}`])) };
export const DRUM_KIT = {
  section: 'keys', label: 'Keys B0 - B4', octave: -2,
  maps: (d) => [{ key: 'kit', label: nameOf('kit')(d), kit: { label: nameOf('kit')(d), notes: seq(KEYS, (k) => ({ note: FIRST_KEY + k, label: refText(d, keyAt(k) + 1), ...(k ? {} : { title: 'The RM50 names this key B 0/C 5.' }) })) } }],
  columns: [['bank1', 'Bank 1'], ['voice1', 'Voice 1'], ['att1', 'Att. 1', 'Attenuation'], ['bank2', 'Bank 2', 'A second voice: keys B0 to A#2'], ['voice2', 'Voice 2'], ['att2', 'Att. 2', 'Attenuation'], ['koff', 'Key Off', 'on: the key takes key off messages'], ['pb', 'Bend'], ['vol', 'Vol'], ['dcy', 'Decay'], ['kpan', 'Pan'], ['fil', 'Filter'], ['bal', 'Bal'], ['mod', 'Mod']].map(([key, label, help]) => ({ key, label, ...(help ? { help } : {}) })),
  param: (() => { const by = new Map(KIT_PARAMS.map((x) => [x.key, x])); return (_m, c, note) => by.get(COLUMN[c](note - FIRST_KEY)); })(),
  note: 'The switches say which controllers reach the key. Its first key is the unit\'s "B 0/C 5".',
};

// MIDI channels
export const CHANNELS = 16, channelAt = (c) => 6 + 5 * c, modeOf = (d, c) => d[channelAt(c) + 3] >> 6;
export const MULTI_PARAMS = seq(CHANNELS, (c) => {
  const a = channelAt(c), g = `Channel ${c + 1}`, s = { section: `c${c + 1}` }, kit = (d) => modeOf(d, c) === 0, voice = (d) => modeOf(d, c) === 1, when = (f) => ({ dynamic: (d) => (f(d) ? {} : { hidden: true, readOnly: true }) });
  const m = (d) => (kit(d) ? [c, 1] : [c, 2]), v = (d) => (kit(d) ? ((d[a + 4] >> 6) << 7) | (d[a + 4] & 63) : (refBank(d, a + 1) << 7) | refNo(d, a + 1)), covers = [a + 1, a + 2, a + 4];
  return [
    p(`mode${c + 1}`, 'Plays', g, a + 3, [c, 0], { options: [[2, 'off'], [0, 'rhythm kit'], [1, 'pitched voice']], relayout: true, ...bits(a + 3, 6, 2) }),
    p(`bank${c + 1}`, 'Bank', g, a + 1, m, { options: NO_OFF, relayout: true, v, covers, get: (d) => (kit(d) ? d[a + 4] >> 6 : refBank(d, a + 1)), set: (d, b) => { if (kit(d)) d[a + 4] = (Math.min(b, 2) << 6) | (d[a + 4] & 63); else setRef(d, a + 1, b, refNo(d, a + 1)); }, dynamic: (d) => (kit(d) ? { options: KIT_BANKS } : voice(d) ? { options: BANK_LIST } : NOTHING(refBank(d, a + 1))) }),
    p(`sound${c + 1}`, 'Sound', g, a + 2, m, { options: kitChoices(null, 1), control: 'list', v, covers, get: (d) => (kit(d) ? d[a + 4] & 63 : refNo(d, a + 1)), set: (d, n) => { if (kit(d)) d[a + 4] = (d[a + 4] & 0xc0) | (n & 63); else setRef(d, a + 1, refBank(d, a + 1), n); }, dynamic: (d, ctx) => (kit(d) ? { options: kitChoices(ctx, d[a + 4] >> 6) } : voice(d) && refBank(d, a + 1) < OFF ? { options: voiceChoices(ctx, refBank(d, a + 1)) } : NOTHING(refNo(d, a + 1))) }),
    p(`att${c + 1}`, 'Attenuation', g, a + 1, [c, 3], { ...plain(15), ...bits(a + 1, 4, 4), ...when(voice) }), p(`range${c + 1}`, 'Bend Range', g, a + 3, [c, 12], { ...plain(12), ...bits(a + 3, 0, 6), ...when(voice) }),
    ...FLAGS.map(([key, label, n], i) => p(`${key}${c + 1}`, label, g, a, [c, 4 + i], { ...SWITCH, ...bits(a, n, 1), ...when(voice) })),
  ].map((x) => ({ ...x, ...s }));
}).flat();
export const MULTI_SECTIONS = seq(CHANNELS, (c) => ({ key: `c${c + 1}`, label: `Channel ${c + 1}` }));

// system
const CONTROLLERS = { 1: 'Modulation', 2: 'Breath', 4: 'Foot Cntrl', 5: 'PortaTime', 6: 'Data Entry', 7: 'MainVolume', 8: 'Balance', 10: 'Pan', 11: 'Expression', 64: 'Sustain Sw', 65: 'Porta Sw', 66: 'Sostenuto', 67: 'Soft Pedal', 69: 'Hold 2', 92: 'Tremol Dep', 93: 'Chorus Dep', 94: 'CelesteDep', 95: 'Phaser Dep', 96: 'Inc Sw', 97: 'Dec Sw', 98: 'Non-Reg L', 99: 'Non-Reg M', 100: 'Non-Reg L', 101: 'Non-Reg M', 121: 'Pitch Bend', 122: 'AfterTouch' };
const CONTROL = numbers(123, (v) => `${v > 120 ? '' : `${String(v).padStart(3, '0')} `}${CONTROLLERS[v] ?? 'Not Assign'}`).filter(([v]) => v && v !== 32);
export const SYS = { click: 0x24, mode: 0x2a, control: 0x3a, assign: 0x3b, remote: 0x42, channel: 0x4e, device: 0x4f, velocity: 0x50, card: 0x52, macros: 0x53 };
const S = (key, label, group, section, at, m, more) => p(key, label, group, at, m, { section, ...more }), NOTES = numbers(128, (v) => `${noteText(v)} (${v})`), METERS = seq(57).map((v) => [v, v < 8 ? `${v + 1}/4` : v < 24 ? `${v - 7}/8` : `${v - 23}/16`]).slice(0, 56);
export const SYSTEM_PARAMS = [
  ...seq(CHANNELS, (c) => S(`pc${c + 1}`, `Channel ${c + 1}`, 'Program changes', 'midi', SYS.mode + c, [7, c], { options: list(['off', 'normal', 'table']) })),
  S('ctlsw', 'Controllers', 'Controllers', 'midi', SYS.control, [7, 16], SWITCH), ...['Pitch', 'Decay', 'Pan', 'Filter', 'Balance', 'Modulation', 'Volume'].map((n, i) => S(`ctl${i}`, n, 'Controllers', 'midi', SYS.assign + i, [7, 17 + i], { options: CONTROL })),
  S('device', 'Device Number', 'Unit', 'midi', SYS.device, [7, 0x25], { options: numbers(18, (v) => (v ? (v === 17 ? 'all' : String(v)) : 'off')), readOnly: true, help: 'Set it on the RM50. With another number, or off, it would not hear this editor.' }),
  S('soundvel', 'Sound Key Velocity', 'Unit', 'midi', SYS.velocity, [6, 5], { min: 1, max: 127, get: (d) => d[SYS.velocity] + 1, set: (d, v) => { d[SYS.velocity] = v - 1; }, v: (d) => d[SYS.velocity] }),
  ...seq(6, (i) => { const a = 6 * i, g = `Trigger ${i + 1}`, q = (key, label, o, n, more) => S(`t${i + 1}${key}`, label, g, 'triggers', a + o, [i, n], more); return [
    q('gain', 'Gain', 0, 0, { ...plain(99), ...bits(a, 0, 7) }), q('att', 'Attenuator', 0, 8, { ...SWITCH, ...bits(a, 7, 1) }), q('scan', 'Scan', 1, 9, { options: list(['fast', 'slow']), ...bits(a + 1, 7, 1) }), q('self', 'Self Rejection', 1, 1, { min: 1, max: 99, get: (d) => (d[a + 1] & 127) + 1, set: (d, v) => { d[a + 1] = (d[a + 1] & 128) | (v - 1); }, v: (d) => d[a + 1] & 127 }),
    q('noise', 'Noise Rejection', 2, 2, { ...plain(9), ...bits(a + 2, 4, 4) }), q('cross', 'Cross Rejection', 2, 3, { ...plain(9), ...bits(a + 2, 0, 4) }), q('chan', 'Channel', 3, 5, { options: numbers(16, (v) => String(v + 1)), ...bits(a + 3, 0, 4) }), q('note', 'Note', 4, 6, { options: NOTES }), q('gate', 'Gate Time', 5, 7, { min: 1, max: 99 }), q('curve', 'Velocity Curve', 3, 4, { options: list(['Linear', 'Hard1', 'Hard2', 'Soft1', 'Soft2']), ...bits(a + 3, 4, 4) }),
  ]; }).flat(),
  S('click', 'Click', 'Click', 'click', SYS.click + 4, [6, 3], { options: list(['off', 'on', 'midi']) }),
  S('cbank', 'Bank', 'Click', 'click', SYS.click, [6, 0], { options: NO_OFF, relayout: true, covers: [SYS.click, SYS.click + 1], get: (d) => Math.min(OFF - 1, d[SYS.click]), set: (d, b) => { d[SYS.click] = b; d[SYS.click + 1] = Math.min(d[SYS.click + 1], COUNTS[b] - 1); }, v: (d) => (d[SYS.click] << 7) | d[SYS.click + 1] }),
  S('cvoice', 'Voice', 'Click', 'click', SYS.click + 1, [6, 0], { options: voiceChoices(null, 1), control: 'list', covers: [SYS.click, SYS.click + 1], v: (d) => (d[SYS.click] << 7) | d[SYS.click + 1], dynamic: (d, ctx) => ({ options: voiceChoices(ctx, Math.min(OFF - 1, d[SYS.click])) }) }),
  S('clevel', 'Level', 'Click', 'click', SYS.click + 2, [6, 1], plain(127)), S('tempo', 'Tempo', 'Click', 'click', SYS.click + 3, [6, 2], { min: 40, max: 250, get: (d) => d[SYS.click + 3] + 40, set: (d, v) => { d[SYS.click + 3] = v - 40; }, v: (d) => d[SYS.click + 3] }), S('meter', 'Time Signature', 'Click', 'click', SYS.click + 5, [6, 4], { options: METERS }),
  S('rchan', 'Channel', 'Remote switches', 'remote', SYS.channel, [7, 0x24], { options: numbers(16, (v) => String(v + 1)), help: 'Notes on this channel press the RM50\'s keys.' }),
  ...['PLAY', 'EDIT', 'UTILITY', 'MACRO', 'PAGE-', 'PAGE+', '-1/NO', '+1/YES', 'SHIFT', 'CURSOR', 'EXIT', 'SOUND'].map((n, i) => S(`r${i}`, n, 'Remote switches', 'remote', SYS.remote + i, [7, 0x18 + i], { options: NOTES })),
];
export const SYSTEM_SECTIONS = [{ key: 'midi', label: 'MIDI' }, { key: 'triggers', label: 'Triggers' }, { key: 'click', label: 'Click' }, { key: 'remote', label: 'Remote switches' }];

// program change table
export const PROGRAM_PARAMS = seq(128, (n) => {
  const a = 2 * n, g = `Program ${n + 1}`, type = (d) => (d[a + 1] & 128 ? 2 : d[a] >> 7), kit = (d) => type(d) === 0, m = (d) => [n, kit(d) ? 2 : 3], bank = (d) => (kit(d) ? (d[a] >> 5) & 3 : d[a] & 31), v = (d) => (bank(d) << 7) | (d[a + 1] & 127), max = (d) => (kit(d) ? KITS : COUNTS[Math.min(OFF - 1, bank(d))]) - 1, both = { covers: [a, a + 1], section: `p${n >> 4}` };
  const settle = (d) => { if (kit(d) ? bank(d) > 2 : bank(d) >= OFF) d[a] = kit(d) ? (d[a] & 0x9f) | 0x20 : (d[a] & 0xe0) | INTERNAL; d[a + 1] = (d[a + 1] & 128) | Math.min(d[a + 1] & 127, max(d)); };
  return [
    p(`type${n}`, 'Chooses', g, a, [n, 0], { ...both, options: [[2, 'off'], [0, 'kit'], [1, 'voice']], relayout: true, get: type, set: (d, t) => { if (t === 2) { d[a + 1] |= 128; return; } d[a + 1] &= 127; d[a] = (d[a] & 127) | (t << 7); settle(d); }, also: (d) => (type(d) === 2 ? [[[n, 1], 1]] : [[[n, 1], 0], [[n, 0], d[a] >> 7], [m(d), v(d)]]) }),
    p(`bank${n}`, 'Bank', g, a, m, { ...both, options: NO_OFF, relayout: true, v, get: bank, set: (d, b) => { d[a] = kit(d) ? (d[a] & 0x9f) | (Math.min(b, 2) << 5) : (d[a] & 0xe0) | b; settle(d); }, dynamic: (d) => (type(d) === 2 ? { hidden: true } : { options: kit(d) ? KIT_BANKS : NO_OFF }) }),
    p(`sound${n}`, 'Sound', g, a + 1, m, { ...both, options: kitChoices(null, 1), control: 'list', v, get: (d) => d[a + 1] & 127, set: (d, x) => { d[a + 1] = (d[a + 1] & 128) | x; }, dynamic: (d, ctx) => (type(d) === 2 ? { hidden: true } : { options: kit(d) ? kitChoices(ctx, bank(d)) : voiceChoices(ctx, Math.min(OFF - 1, bank(d))) }) }),
  ];
}).flat();
export const PROGRAM_SECTIONS = seq(8, (i) => ({ key: `p${i}`, label: `${16 * i + 1} - ${16 * i + 16}` }));

/** The messages of one setting. `where`: [group, bank, number] of a kit (2) or voice (3); the other groups take their part from the setting. */
export function settingMsgs(ctx, x, d, group, bank = 0, no = 0) {
  const one = ([part, i], value) => change(ctx, group, bank, no, part, i, value);
  if (x.also) return x.also(d).map(([m, v]) => one(m, v));
  return [one(typeof x.m === 'function' ? x.m(d) : x.m, x.v ? x.v(d) : x.get ? x.get(d) : d[x.offset])];
}
export const coversOf = (x) => x.covers ?? [x.offset];
/** Everything of a voice as settings: the only way into one voice of W-S1 to W-S3. A wave of another memory, and off, cannot be told this way (wavesFit). */
export const wavesFit = (d) => [0, 1].every((n) => sourceOf(d, n) === 0 && d[waveAt(n)] < 133);
export function voiceAsSettings(ctx, bank, no, d) {
  return [...VOICE_PARAMS.filter((x) => !/source$/.test(x.key) && !x.whole?.(d)).flatMap((x) => settingMsgs(ctx, x, d, 3, bank, no)), ...nameChanges(ctx, 'voice', bank, no, d)];
}

// ------------------------------------------------------------------ plain ones of our own
const wave = (n, wv, level) => [wv, level, 16, 36, 0, 0, 40, 30, 0, 127, 0, 63, 0, 0x40, 0, 0, 40, 0, 0, 0, 72, 0, 0, 0, 0, 0];
export const INIT = {
  voice: () => setName('voice')(Uint8Array.from([127, 32, 64, 64, 64, 64, 0x3f, 0, 0x7f, ...new Array(8).fill(32), 255, 255, 255, ...wave(0, 1, 63), ...wave(1, 255, 63)]), 'Init'),
  kit: () => { const d = new Uint8Array(SIZE.kit); d[10] = 2; [1, 3, 15, 12, 8, 6].forEach((k, i) => { d[11 + i] = k; }); for (let k = 0; k < KEYS; k++) { d[keyAt(k)] = 0x20; setRef(d, keyAt(k) + 1, OFF, 0); } for (let k = 0; k < SECOND; k++) setRef(d, secondAt(k), OFF, 0); return setName('kit')(d, 'Init'); },
  multi: () => { const d = new Uint8Array(SIZE.multi); d.set([255, 255, 255, 255, 0xf0, 0]); for (let c = 0; c < CHANNELS; c++) { const a = channelAt(c); d[a] = 0xff; setRef(d, a + 1, INTERNAL, 0); d[a + 3] = c === 9 ? 2 : 0x82; d[a + 4] = 0x40; } return d; },
  system: () => { const d = new Uint8Array(SIZE.system).fill(255); d.fill(0, 0x50, 0x59); d.fill(32, 0x59, 0xbd); for (let i = 0; i < 6; i++) d.set([50, 24, 0x11, 9, 60 + i, 25], 6 * i); d.set([1, 107, 100, 80, 0, 3], SYS.click); d.fill(1, SYS.mode, SYS.control + 1); d.set([121, 17, 10, 16, 8, 1, 7], SYS.assign); for (let i = 0; i < 12; i++) d[SYS.remote + i] = i; d[SYS.channel] = 15; d[SYS.device] = 1; d[SYS.velocity] = 99; return d; },
  programs: () => Uint8Array.from(seq(128, (n) => (n < 64 ? [0x20, n] : [0x86, n - 64])).flat()),
};
