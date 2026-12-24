// The Multi-Trak's stacks and splits (F0 01 09 78: 120 bytes at 0x4C6C, ten records of 12 bytes), as the 2.2 OS reads
// them (the selector 0x1265-0x12AB, stack 0x1847, split 0x1974 / 0x19A5 / 0x19CA, the writer 0x1B40):
//   per voice 1-6 [volume (low nibble, 0: the voice is not in it), program 0-99]
//   a split: voice 1's high nibble = the voices below the split key (voices 1 to n; the others play from the key up),
//   voices 2 and 3's high nibbles = the split key (its low and high nibbles; key = MIDI note - 35)
//   a record whose first byte is below 0x10 (no lower voices) is a stack: one key plays its voices (repeated over the
//   six as far as they go). Checked in the emulated OS: a stack's programs and volumes on the voices, a split's key
//   and voice mask (tools/sequential/check_multitrak_seq.mjs).

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';

export const STACK_BYTES = 120;
const FAMILY = 'sequential-multi-trak-stacks';
const RECORDS = 10;
const noteName = (n) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12) - 2}`;
const PROGRAMS = Array.from({ length: 100 }, (_, i) => [i, String(i).padStart(2, '0')]);
const VOLUMES = Array.from({ length: 16 }, (_, i) => [i, i ? String(i) : 'Off']);

function recordParams(r) {
  const at = 12 * r, group = `Stack / split ${r}`;
  const ps = [];
  for (let v = 0; v < 6; v++) {
    const a = at + 2 * v;
    ps.push({ key: `s${r}v${v}vol`, label: `Voice ${v + 1} volume`, group, number: a, offset: a, size: 1, options: VOLUMES,
      help: 'The voice\'s volume in this stack or split (Off: the voice is not in it).',
      get: (d) => d[a] & 15, set: (d, x) => { d[a] = (d[a] & 0xf0) | (x & 15); } });
    ps.push({ key: `s${r}v${v}prog`, label: `Voice ${v + 1} program`, group, number: a + 1, offset: a + 1, size: 1, options: PROGRAMS,
      get: (d) => Math.min(99, d[a + 1]), set: (d, x) => { d[a + 1] = x; } });
  }
  ps.push({ key: `s${r}lower`, label: 'Voices below the split', group, number: at, offset: at, size: 1,
    options: [[0, 'None (a stack)'], ...[1, 2, 3, 4, 5].map((n) => [n, n === 1 ? 'Voice 1' : `Voices 1-${n}`])],
    help: 'A split plays these voices below the split key and the others from it up; none makes the record a stack (one key plays all its voices).',
    get: (d) => Math.min(5, d[at] >> 4), set: (d, x) => { d[at] = (d[at] & 15) | ((x & 15) << 4); } });
  ps.push({ key: `s${r}key`, label: 'Split key', group, number: at + 2, offset: at + 2, size: 3,
    options: Array.from({ length: 64 }, (_, k) => [k, noteName(k + 35)]),
    help: 'The lowest key of the upper part (stored as the note - 35 in the high nibbles of voices 2 and 3).',
    get: (d) => Math.min(63, (d[at + 2] >> 4) | (d[at + 4] & 0xf0)), set: (d, k) => { d[at + 2] = (d[at + 2] & 15) | ((k & 15) << 4); d[at + 4] = (d[at + 4] & 15) | (k & 0xf0); } });
  return ps;
}
export const STACK_PARAMS = Array.from({ length: RECORDS }, (_, r) => recordParams(r)).flat();

// ------------------------------------------------------------------ translator
// The first record in use as a performance: a stack's voices layered on every key, a split's lower voices up to the
// key below the split and the others from it; each voice's program and volume (level = volume / 15). The ten
// records travel whole in `extra` (exact within the family); from another device record 0 takes the parts.
function firstUsed(d) {
  for (let r = 0; r < RECORDS; r++) if ([0, 1, 2, 3, 4, 5].some((v) => d[12 * r + 2 * v] & 15)) return r;
  return 0;
}
export function stacksToCommon(d) {
  const r = firstUsed(d), at = 12 * r;
  const lower = Math.min(5, d[at] >> 4), key = Math.min(63, (d[at + 2] >> 4) | (d[at + 4] & 0xf0)) + 35;
  const parts = [];
  for (let v = 0; v < 6; v++) {
    const vol = d[at + 2 * v] & 15;
    if (!vol) continue;
    parts.push({ on: true, channel: 0, program: Math.min(99, d[at + 2 * v + 1]), level: vol / 15, ...(lower ? (v < lower ? { low: 0, high: key - 1 } : { low: key, high: 127 }) : {}) });
  }
  return { model: COMMON_MODEL, kind: 'performance', keyMode: lower ? 'split' : 'layer', parts, extra: { family: FAMILY, model: FAMILY, record: r, stacks: toBase64(d), match: hashBytes(d) } };
}
export function stacksFromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.stacks) {
    d.set(fromBase64(c.extra.stacks).subarray(0, STACK_BYTES));
    r.mapped.push('the ten stacks and splits (same family)');
    return { data: d, report: r };
  }
  const parts = (c.parts || []).filter((p) => p.on !== false).slice(0, 6);
  d.fill(0, 0, 12);
  parts.forEach((p, v) => {
    d[2 * v] = Math.max(1, Math.min(15, Math.round((p.level ?? 1) * 15)));
    d[2 * v + 1] = Math.max(0, Math.min(99, p.program ?? 0));
  });
  if (parts.length) r.mapped.push('record 0: each part as a voice (program, volume)');
  if ((c.parts || []).length > 6) r.dropped.push(`parts 7-${c.parts.length} (six voices)`);
  const lows = parts.map((p) => p.low ?? 0);
  if (c.keyMode === 'split' && parts.length > 1 && lows.some((x) => x > 0)) {
    // the parts that start lowest become the lower voices (the OS takes voices 1-n below the key)
    const split = Math.max(...lows);
    const lower = parts.filter((p) => (p.low ?? 0) < split).length;
    if (lower >= 1 && lower <= 5 && parts.slice(0, lower).every((p) => (p.low ?? 0) < split)) {
      const k = Math.max(0, Math.min(63, split - 35));
      d[0] = (d[0] & 15) | (lower << 4); d[2] = (d[2] & 15) | ((k & 15) << 4); d[4] = (d[4] & 15) | (k & 0xf0);
      r.mapped.push(`a split at note ${k + 35}, voices 1-${lower} below`);
    } else r.approximated.push('the key ranges: kept as a stack (a split needs its lower parts first)');
  }
  return { data: d, report: tidy(r) };
}

/** The Stacks object of the Multi-Trak definition (the frame helpers come from sequential-multi-trak.js). */
export function stacksObject({ requestFrame, dataFrame, isBlock, decodeData }) {
  const frame = (d) => dataFrame(0x78, d.subarray ? d.subarray(0, STACK_BYTES) : d.slice(0, STACK_BYTES));
  return {
    key: 'stacks', page: 'Stacks', icon: '◫', label: 'Stacks and splits', size: STACK_BYTES, init: () => new Uint8Array(STACK_BYTES), params: STACK_PARAMS, cols: 2,
    name: () => '',
    request: () => requestFrame(0x78), match: (raw) => isBlock(raw, 0x78), decode: (raw) => decodeData(raw),
    // the whole block goes with each change (245 bytes: the unit takes no single record)
    sendParam: (_p, _v, data) => frame(data),
    sendAll: { memory: true, label: 'Send the stacks', build: (data) => frame(data) },
    toSyx: (data) => frame(data),
    fromSyx: (msgs) => { for (const m of msgs) if (isBlock(m, 0x78)) return decodeData(m); return null; },
    layout: Array.from({ length: RECORDS }, (_, r) => ({
      group: `Stack / split ${r}`,
      rows: [{ label: 'Volume', keys: [0, 1, 2, 3, 4, 5].map((v) => `s${r}v${v}vol`) }, { label: 'Program', keys: [0, 1, 2, 3, 4, 5].map((v) => `s${r}v${v}prog`) }, { label: 'Split', keys: [`s${r}lower`, `s${r}key`] }],
    })),
    toCommon: stacksToCommon, fromCommon: stacksFromCommon,
    warning: () => 'Ten stack / split memories, selected on the panel (STACK or SPLIT, then 0-9). Each change sends all ten.',
  };
}
