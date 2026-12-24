// Roland V-Synth GT, OS 2.00: address map, blocks and values, from the unit's own OS (the update file's application,
// an SH-4A program at 88080000; tools/roland/vsynthgt/, docs/devices/roland-vsynth-gt.md). Roland SysEx, model 00 00 21,
// 4-byte addresses, RQ1 11h / DT1 12h.
//
//   03 00 00 00  setup (0Eh): the patch being played, transpose, palette
//   04 00 00 00  system (1Eh: up to the system EQ)      04 00 40 00  controllers (1Dh)
//   30 00 00 00  temporary patch   40 00 00 00 + n x 00 01 00 00  user patch n (512)
//     patch: +00 00 common (21h)  +02 00 chorus (33h)  +04 00 reverb (62h)  +06 00 beam, pad, arpeggio (0Dh)
//            +08 00 Upper part (38h)  +0A 00 Lower part (38h)  +0C 00 + n x 01 00 arpeggio step pattern n (42h)
//   10 0n 00 00  temporary tone n (0 = Upper, 1 = Lower)   20 00 00 00 + n x 00 01 00 00  user tone n (896)
//     tone: the V-Synth's patch blocks (roland-vsynthxt.js), and +01 00 structure switches (13h)
//           +0B 00 AP-Synthesis (AFh)  +0D 00 Vocal Designer (5Bh)
// A patch holds no sounds: its two parts name tones by bank (87, 0-6) and number. The tables' ids are the OS's own; the
// blocks the V-Synth has too hold the same ids less 103h, so its page builders serve here (roland-vsynthxt-ui.js).

import { readText, readParam } from '../../core/model/memmap.js';
import { dt1, dt1Chunks, parseDt1, readBlock, rq1, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { A, ZONES, build, defaults as tableDefaults, fxSlot } from './roland-vsynthxt.js';
import { TONE, PATCH } from './roland-vsynthgt-fw.js';

export { A, ZONES };
export const MODEL = [0x00, 0x00, 0x21];
export const SETUP = A('03 00 00 00'), SYSTEM = A('04 00 00 00');
export const TEMP_PATCH = A('30 00 00 00'), TEMP_TONE = A('10 00 00 00'), SPAN = A('00 01 00 00');
export const PATCHES = 512, TONES = 896;
export const userPatch = (n) => A('40 00 00 00') + n * SPAN;
export const userTone = (n) => A('20 00 00 00') + n * SPAN;
export const tempTone = (part) => TEMP_TONE + part * SPAN;
export const nameOf = (d) => readText(d, 0, 12);

const zoneBlocks = (z) => [
  { key: `t${z}`, id: 0x190, size: 0x80, at: A('00 10 00') + z * A('00 01 00'), section: `z${z}` },
  { key: `e${z}`, id: 0x211, size: 0xa9, at: A('00 20 00') + z * A('00 02 00'), section: `z${z}` },
  { key: `l${z}`, id: 0x2bb, size: 0x28, at: A('00 40 00') + z * A('00 01 00'), section: `z${z}` },
  { key: `ca${z}`, id: 0x2e4, size: 0x42, at: A('00 50 00') + z * A('00 01 00'), section: `z${z}`, prefix: 'COSM 1 ', group: 'COSM 1', fx: 'cosm', typeAt: 1 },
  { key: `cb${z}`, id: 0x2e4, size: 0x42, at: A('00 60 00') + z * A('00 01 00'), section: `z${z}`, prefix: 'COSM 2 ', group: 'COSM 2', fx: 'cosm', typeAt: 1 },
];
const patternBlocks = (id, at) => Array.from({ length: 16 }, (_, n) => ({ key: `st${n}`, id, size: 0x42, at: at + n * A('00 01 00'), section: 'steps', group: `Step pattern ${n + 1}` }));

export const toneBuilt = build([
  { key: 'c', id: 0, size: 0x72, at: 0, section: 'common' },
  { key: 'sw', id: 0x45d, size: 0x13, at: A('00 01 00'), section: 'common', defaultGroup: 'Structure' },
  { key: 'm', id: 0x74, size: 0x84, at: A('00 02 00'), section: 'fx', group: 'T-FX', fx: 'mfx', typeAt: 0 },
  { key: 'ch', id: 0xf9, size: 0x33, at: A('00 04 00'), section: 'fx', group: 'Chorus', fx: 'chorus', typeAt: 0 },
  { key: 'rv', id: 0x12d, size: 0x62, at: A('00 06 00'), section: 'fx', group: 'Reverb', fx: 'reverb', typeAt: 0 },
  { key: 'ar', id: 0x328, size: 0x0d, at: A('00 08 00'), section: 'arp' },
  { key: 'zk', id: 0x336, size: 0x10, at: A('00 09 00'), section: 'common' },
  { key: 'sq', id: 0x38a, size: 0x62, at: A('00 0a 00'), section: 'seq' },
  { key: 'ap', id: 0x471, size: 0xaf, at: A('00 0b 00'), section: 'aps', defaultGroup: 'AP-Synthesis', fx: 'aps' },
  { key: 'vd', id: 0x521, size: 0x5b, at: A('00 0d 00'), section: 'vocal', group: 'Vocal Designer', fx: 'vocoder', typeAt: 0 },
  ...Array.from({ length: ZONES }, (_, z) => zoneBlocks(z)).flat(),
  ...patternBlocks(0x347, A('00 70 00')),
], TONE);

export const PART_KEYS = ['upper', 'lower'];
export const patchBuilt = build([
  { key: 'c', id: 0x87, size: 0x21, at: 0, section: 'common' },
  { key: 'ch', id: 0xaa, size: 0x33, at: A('00 02 00'), section: 'fx', group: 'Chorus', fx: 'chorus', typeAt: 0 },
  { key: 'rv', id: 0xde, size: 0x62, at: A('00 04 00'), section: 'fx', group: 'Reverb', fx: 'reverb', typeAt: 0 },
  { key: 'ar', id: 0x142, size: 0x0d, at: A('00 06 00'), section: 'arp' },
  ...PART_KEYS.map((k, i) => ({ key: `p${i}`, id: 0x150, size: 0x38, at: A('00 08 00') + i * A('00 02 00'), section: k, defaultGroup: 'Part' })),
  ...patternBlocks(0x189, A('00 0c 00')),
], PATCH);
export const setupBuilt = build([{ key: 's0', id: 0, size: 0x0e, at: SETUP, section: 'setup', defaultGroup: 'Setup' }], PATCH);
export const sysBuilt = build([
  { key: 's0', id: 0, size: 0x0e, at: SETUP, section: 'setup', defaultGroup: 'Setup' },
  { key: 's1', id: 0x0f, size: 0x1e, at: SYSTEM, section: 'system', defaultGroup: 'System' },
  { key: 's2', id: 0x46, size: 0x1d, at: A('04 00 40 00'), section: 'controllers', defaultGroup: 'Controllers' },
], PATCH);

/** The parameter of block `key` with the OS's name. */
const byName = new WeakMap();
export function pOf(built, key, name) {
  let m = byName.get(built);
  if (!m) { m = new Map(); for (const p of built.params) { const k = `${p.key.split('_')[0]}|${p.name}`; if (!m.has(k)) m.set(k, p); } byName.set(built, m); }
  return m.get(`${key}|${name}`);
}

// ------------------------------------------------------------------ values the OS does not use
// "(reserved)", "Reserved n", "!(dummy)" and the AP-Synthesis assigns 12-16, for which no phrase model has a target.
const UNUSED = /^(!?\((reserved|dummy)\)|Reserved \d+|Tone Tempo \(not used\)|Control Assign Dest 1[2-6] .*)$/;
for (const b of [toneBuilt, patchBuilt, sysBuilt]) for (const p of b.params) if (UNUSED.test(p.name)) { p.hidden = true; p.unused = true; }

/** What effect slot n of block kind is for type t, with the OS's unused slots hidden. */
export function slotOf(T, kind, n, t) {
  const s = fxSlot(kind, n, t, T);
  const label = s.label.replace(/^[^:]*: /, ''); // the type is shown beside it
  return /^!?\((reserved|dummy)\)$/.test(label) ? { ...s, label, hidden: true } : { ...s, label };
}

// ------------------------------------------------------------------ AP-Synthesis: source waveform and phrase model
// "AP-S Phrase Model" is one number for a pair the unit shows as two lists: a source waveform (1-38) and the phrase model
// that plays it. AP_NUMBER[waveform][model - 1] is the OS's table at 883288F0 (0: the waveform has no such pair),
// AP_DEFAULT its default model per waveform (88328A78), AP_WAVES its names (88328654).
export const AP_MODELS = ['Sax', 'Erhu', 'Flute', 'Violin', 'Multifade'];
export const AP_WAVES = [
  'OFF', 'Soprano Sax', 'Tenor Sax 1', 'Tenor Sax 2', 'Flute', 'Shakuhachi 1', 'Shakuhachi 2', 'Quena Pipe',
  'Pan Pipes', 'Shino Pipe', 'Ryuteki Pipe', 'Qudi Pipe', 'Uilleann Pipes', 'Oboe 1', 'Oboe 2', 'Wood Winds',
  'Harmonica', 'Trumpet', 'Flugelhorn', 'Violin', 'Erhu 1', 'Erhu 2', 'MG Saw', 'Saw Wave 1', 'Saw Wave 2',
  'Square Wave', 'Pulse Wave', 'Ramp Wave', 'Triangle Wave', 'Sine Wave', 'Super Saw', 'Detune Wave 1', 'Detune Wave 2',
  'Detune Wave 3', 'Detune Wave 4', 'Detune Wave 5', 'Synth Strings', 'Robot Voice', 'Noise',
];
export const AP_NUMBER = [
  [0,0,0,0,0], [3,66,0,0,0], [2,65,0,0,0], [10,72,0,0,0], [69,39,6,0,0], [78,80,79,0,18], [81,0,82,0,19], [77,0,17,0,0],
  [0,33,93,0,0], [75,0,15,0,0], [76,0,16,0,0], [0,38,95,0,0], [85,100,0,54,0], [96,0,0,0,42], [97,0,0,0,43],
  [0,0,0,0,35], [83,84,0,119,20], [0,92,0,0,32], [91,30,0,0,0], [70,71,0,7,0], [67,4,0,0,0], [68,5,0,0,0],
  [0,24,25,0,0], [118,87,0,22,0], [88,89,0,0,23], [115,109,114,108,0], [117,111,116,110,0], [0,122,0,120,0],
  [0,123,0,121,0], [0,125,0,124,0], [0,99,0,53,0], [104,61,0,0,0], [105,62,0,0,0], [106,63,0,0,0], [112,113,0,0,0],
  [103,0,60,0,0], [0,0,0,0,52], [101,90,0,55,27], [0,0,0,0,28],
];
export const AP_DEFAULT = [1,1,1,1,3,5,5,3,2,3,3,2,4,5,5,5,5,5,2,4,2,2,2,4,5,4,4,4,4,4,4,2,2,2,1,3,5,4,5];
const AP_OF = new Map(); // number -> [waveform, model 1-5]
AP_NUMBER.forEach((row, w) => row.forEach((n, m) => { if (n && !AP_OF.has(n)) AP_OF.set(n, [w, m + 1]); }));
/** [waveform, phrase model 1-5] of an "AP-S Phrase Model" number; [0, 0] for a number the OS's table does not have. */
export const apOf = (n) => AP_OF.get(n) || [0, 0];
/** The number of a waveform with a phrase model, or with its default one when it has no such pair. */
export const apNumber = (w, model) => AP_NUMBER[w]?.[model - 1] || AP_NUMBER[w]?.[(AP_DEFAULT[w] || 1) - 1] || 0;
export const apParam = pOf(toneBuilt, 'ap', 'AP-S Phrase Model');

// ------------------------------------------------------------------ effect slots by type
const TYPE_NAME = { mfx: 'T-FX Type', chorus: 'Chorus Type', reverb: 'Reverb Type', cosm: 'COSM Type', vocoder: 'Vocoder Type' };
/** The blocks with effect slots: {key, kind, type(data), typeParam, slots: params by slot number}. */
export function slotBlocks(built, T, kinds) {
  const out = [];
  for (const part of built.parts) {
    const slots = built.params.filter((p) => p.fxSlot && p.key.startsWith(`${part.key}_`));
    if (!slots.length) continue;
    const kind = kinds[part.key.replace(/\d+$/, '')];
    const typeParam = kind === 'aps' ? apParam : pOf(built, part.key, TYPE_NAME[kind]);
    const typeOf = kind === 'aps' ? (v) => apOf(v)[1] : (v) => v;
    for (const p of slots) {
      p.slotKind = kind;
      p.dynamic = (data) => slotOf(T, kind, p.fxSlot, typeOf(data ? readParam(data, typeParam) : typeParam.default));
    }
    out.push({ key: part.key, part, kind, typeParam, typeOf, slots });
  }
  return out;
}
export const TONE_SLOTS = slotBlocks(toneBuilt, TONE, { m: 'mfx', ch: 'chorus', rv: 'reverb', ca: 'cosm', cb: 'cosm', ap: 'aps', vd: 'vocoder' });
export const PATCH_SLOTS = slotBlocks(patchBuilt, PATCH, { ch: 'chorus', rv: 'reverb' });

/** Write the default values of the block's current type into its slots (0 where the type has no such slot). */
export function slotDefaults(d, b, T) {
  const t = b.typeOf(readParam(d, b.typeParam));
  for (const p of b.slots) {
    const s = fxSlot(b.kind, p.fxSlot, t, T);
    let v = (s.default ?? 0) + p.bias;
    for (let i = p.nibbles - 1; i >= 0; i--) { d[p.offset + i] = v & 15; v >>>= 4; }
  }
}
const defaultsOf = (built, blocks, T) => () => { const d = tableDefaults(built); for (const b of blocks) slotDefaults(d, b, T); return d; };
export const toneDefaults = defaultsOf(toneBuilt, TONE_SLOTS, TONE);
export const patchDefaults = defaultsOf(patchBuilt, PATCH_SLOTS, PATCH);
export const sysDefaults = () => tableDefaults(sysBuilt);

// ------------------------------------------------------------------ messages
export const rq = (dev, addr, size) => rq1(MODEL, dev, intToAddr(addr), size);
export const writeAt = (dev, addr, bytes) => dt1(MODEL, dev, intToAddr(addr), Array.from(bytes));

/** One DT1 a block, as the OS sends them (the longest is 175 bytes): a value cut between two messages is lost. */
export const LONGEST = 0x100;
export function writeParts(built, data, dev, base) {
  const msgs = [];
  for (const part of built.parts) msgs.push(...dt1Chunks(MODEL, dev, intToAddr(base + part.at), data.slice(part.offset, part.offset + part.size), LONGEST));
  return msgs;
}
export const readAt = (api, addr, size) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(addr), size);

/** Read an object with one RQ1 over its span; the OS answers block by block. A block that did not arrive is read alone. */
export async function readSpan(api, built, base, defaults, onProgress) {
  const out = defaults();
  const have = new Set();
  const total = built.parts.length;
  const byAt = new Map(built.parts.map((p) => [base + p.at, p]));
  const take = (raw) => {
    const p = parseDt1(raw, MODEL);
    const part = p?.ok ? byAt.get(addrToInt(p.addr)) : null;
    if (!part) return false;
    out.set(p.data.subarray(0, part.size), part.offset);
    have.add(part.key);
    onProgress?.(have.size, total);
    return true;
  };
  try {
    await api.g.client.request(Uint8Array.from(rq(api.ctx.deviceId, base, SPAN)), {
      collect: (m, r) => take(r ?? m.raw), complete: () => have.size === total, quiet: 1500, resolveOnQuiet: true, timeout: 4000,
    });
  } catch { /* read block by block below */ }
  for (const part of built.parts) {
    if (have.has(part.key)) continue;
    out.set(await readAt(api, base + part.at, part.size), part.offset);
    have.add(part.key);
    onProgress?.(have.size, total);
  }
  return out;
}
export async function readParts(api, built, base) {
  const out = tableDefaults(built);
  for (const part of built.parts) out.set(await readAt(api, base + part.at, part.size), part.offset);
  return out;
}

/** Copy the bytes of a DT1 at address a that fall in the object at `base`; true when one did. */
function overlay(built, base, a, bytes, d) {
  let hit = false;
  for (const part of built.parts) {
    const pa = base + part.at;
    if (a >= pa + part.size || a + bytes.length <= pa) continue;
    for (let i = Math.max(0, pa - a); i < bytes.length && a + i < pa + part.size; i++) d[part.offset + a + i - pa] = bytes[i];
    hit = true;
  }
  return hit;
}
/** Apply a DT1 from the unit (its Transmit Edit Data) to the edited object. */
export const receiver = (built, base) => (raw, data) => {
  const p = parseDt1(raw, MODEL);
  if (!p?.ok) return null;
  const d = Uint8Array.from(data);
  return overlay(built, base, addrToInt(p.addr), p.data, d) ? d : null;
};
/** An object from messages: `baseOf(address)` gives the object base an address belongs to, or null. */
export const fromSyxInto = (built, defaults, baseOf) => (msgs) => {
  const d = defaults();
  let hit = false;
  for (const m of msgs) {
    const p = parseDt1(m, MODEL);
    if (!p?.ok) continue;
    const a = addrToInt(p.addr);
    const base = baseOf(a);
    if (base !== null && overlay(built, base, a, p.data, d)) hit = true;
  }
  return hit ? d : null;
};
/** Where an address is: {kind: 'system'|'patch'|'tone', n (user number) or part, temp, base}, or null. */
export function placeOf(a) {
  if (a >= SETUP && a < A('05 00 00 00')) return { kind: 'system', base: 0 };
  const base = a - (a % SPAN);
  if (a >= TEMP_PATCH && a < TEMP_PATCH + SPAN) return { kind: 'patch', temp: true, base };
  if (a >= TEMP_TONE && a < TEMP_TONE + 16 * SPAN) return { kind: 'tone', temp: true, n: (base - TEMP_TONE) / SPAN, base };
  if (a >= userTone(0) && a < userTone(TONES)) return { kind: 'tone', n: (base - userTone(0)) / SPAN, base };
  if (a >= userPatch(0) && a < userPatch(PATCHES)) return { kind: 'patch', n: (base - userPatch(0)) / SPAN, base };
  return null;
}
export const baseFor = (kind) => (a) => { const w = placeOf(a); return w?.kind === kind ? w.base : null; };
