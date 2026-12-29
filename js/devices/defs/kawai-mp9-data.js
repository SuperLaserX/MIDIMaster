// Kawai MP9000 (1998) and MP9500 (2001) stage pianos: the lists of the unit and the bytes of its dumps, from the MIDI Implementation in each owner's
// manual (MP9000 1.1, MP9500 1.0). Not checked on a unit: docs/devices/kawai-mp9000.md.

export const MAKER = 0x40, COUNT = 64, NAME_LENGTH = 8;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const EFFECTS = ['Chorus 1', 'Chorus 2', 'Chorus 3', 'Flanger 1', 'Flanger 2', 'Ensemble', 'Celeste', 'Delay 1', 'Delay 2', 'Auto Pan', 'Tremolo', 'Phaser 1', 'Phaser 2', 'Rotary 1', 'Rotary 2', 'Auto Wah', 'Exciter', 'Enhancer', 'Overdrive', 'Distortion', 'Symp. Resonance'];
export const REVERBS = ['Hall 1', 'Hall 2', 'Stage 1', 'Stage 2', 'Room 1', 'Room 2', 'Plate'], VOICINGS = ['Normal', 'Mellow', 'Dynamic', 'Bright'];
const TONES9000 = ['Concert Grand', 'Studio Grand', 'Mellow Grand', 'Modern Piano', 'Rock Piano', 'E.Piano 1', 'E.Piano 2', 'E.Piano 3', 'Organ 1', 'Organ 2', 'Clavi', 'Vibraphone', 'Strings', 'Choir', 'Bass 1', 'Bass 2'];
const TONES9500 = ['Concert Grand', 'Studio Grand', 'Mellow Grand', 'Modern Piano', 'Rock Piano', 'Jazz Grand', 'New Age Piano', 'Honky Tonk',
  'Classic EP', 'Modern EP', "60's EP", 'Modern EP 2', 'Modern EP 3', "60's EP 2", 'Legend EP', 'Electric Grand',
  'Classic EP 2', 'Classic EP 3', 'Crystal EP', 'Tremolo EP', 'Clavinet', 'Synth Clavinet', 'Vibraphone', 'Marimba',
  'Harpsichord', 'Harpsichord Oct', 'Church Organ', 'Reeds', 'Diapason', 'Mixer', 'Celeste', 'Flute Celeste',
  'Rock Organ', 'Be 3', 'Drawbar', 'Drawbar 2', 'Hi/Lo', "2 2/3' Perc", "4' Perc", 'Key Click',
  'String Pad', 'Slow Strings', 'String Ens', 'Synth String', 'Brass Section', 'Synth Brass', 'Synth Brass 2', 'Jump Brass',
  'Choir Aahs', 'Itopia', 'Synth Vocals', 'New Age Pad', 'Atmosphere', 'Bowed Pad', 'Halo Pad', 'Brightness',
  'Acc Bass', 'Acc Bass & Ride', 'Finger Bass', 'Finger Slap Bass', 'Pick Bass', 'Fretless Bass', 'Synth Bass', 'Synth Bass 2'];

// ------------------------------------------------------------------ one byte per setting, in the order of the manual
const KNOBS = ['A', 'B', 'C', 'D'].flatMap((k) => [`send${k}`, `cc${k}`, `value${k}`]), TONE = ['cutoff', 'attack', 'decay', 'release'], PEDALS = ['damper', 'footSwitch', 'expression', 'modulation', 'bender'];
const KEYS = ['low', 'high', 'velType', 'velValue', 'velSense', 'transpose', 'on'], SENDS = ['fine', 'reverbDepth', 'effectDepth', 'bendRange', ...TONE], NAME = upTo(NAME_LENGTH).map((i) => `name${i}`), FX = ['effectType', 'effectRate', 'reverbType', 'reverbTime'], EQ = ['eq0', 'eq1', 'eq2', 'eq3'];
const ZONES = [1, 2, 3, 4], SOUND9000 = [...TONE, 'effectType', 'effectRate', 'effectLower', 'depthLower', 'effectUpper', 'depthUpper', 'reverbType', 'reverbTime', 'reverbLower', 'sendLower', 'reverbUpper', 'sendUpper', 'voicing'];
const SOUND9500 = [...TONE, 'switches', 'effectType', 'effectRate', 'effectDepth', 'reverbType', 'reverbTime', 'reverbDepth', 'voicing'];
/** id: the model byte of its dumps. int / ext: the settings of an internal and of a MIDI OUT section. sound: those of one sound. */
export const MODEL = {
  mp9000: {
    id: 0x0b, name: 'MP9000', tones: TONES9000, what: 'setup', common: ['selected', 'transposeOn', 'transpose', 'splitOn', 'split', 'knobs', ...EQ, ...FX, ...NAME],
    int: ['tone', ...KEYS, 'effectOn', 'reverbOn', ...PEDALS, 'level', 'pan', 'coarse', ...SENDS, 'voicing'],
    ext: [...KEYS, ...PEDALS, 'channel', 'sendProgram', 'program', 'level', 'sendBank', 'lsb', 'msb', ...KNOBS, 'pan', 'coarse', ...SENDS, 'solo', 'soloMode', 'sendPan', 'sendCoarse', 'sendFine', 'sendBend', 'sendCutoff', 'sendAttack', 'sendDecay', 'sendRelease'],
    zones: 2, sound: SOUND9000,
  },
  mp9500: {
    id: 0x0c, name: 'MP9500', tones: TONES9500, what: 'multi', common: ['selected', ...ZONES.map((z) => `shows${z}`), 'transposeOn', 'transpose', ...ZONES.map((z) => `mode${z}`), ...ZONES.map((z) => `zone${z}`), 'knobs', ...EQ, ...FX, ...NAME],
    int: ['tone', ...KEYS, 'effectOn', 'reverbOn', ...PEDALS, 'levelOn', 'level', 'pan', 'dummy', ...SENDS, 'voicing'],
    ext: [...KEYS, ...PEDALS, 'channel', 'sendProgram', 'program', 'sendBank', 'lsb', 'msb', 'levelEnable', 'sendLevel', 'level', ...KNOBS, 'pan', 'dummy', ...SENDS, 'solo', 'soloMode', 'sendPan', 'dummy2', 'sendFine', 'sendBend', 'sendCutoff', 'sendAttack', 'sendDecay', 'sendRelease'],
    zones: 4, sound: SOUND9500,
  },
};
/** Where the sections start. MP9000: section 0 lower, 1 upper. MP9500: zones 1 to 4. */
export const INT = (kind, z) => MODEL[kind].common.length + z * MODEL[kind].int.length;
export const EXT = (kind, z) => INT(kind, MODEL[kind].zones) + z * MODEL[kind].ext.length;
export const SOUNDS = (kind) => EXT(kind, MODEL[kind].zones), sizeOf = (kind) => SOUNDS(kind) + MODEL[kind].tones.length * MODEL[kind].sound.length;
/** The byte of setting `i` of sound `n`: the MP9000 keeps one setting of all sounds together, the MP9500 one sound together. */
const soundByte = (kind, n, i) => SOUNDS(kind) + (kind === 'mp9000' ? i * 16 + n : n * 12 + i);
/** A sound of the editor: its settings, then its number. */
export const soundSize = (kind) => MODEL[kind].sound.length + 1;
export const soundOf = (kind, d, n) => Uint8Array.from([...MODEL[kind].sound.map((_, i) => d[soundByte(kind, n, i)]), n]);
export function putSound(kind, d, n, s) { const out = Uint8Array.from(d); MODEL[kind].sound.forEach((_, i) => { out[soundByte(kind, n, i)] = s[i]; }); return out; }

const DEFAULT = { transpose: 64, split: 60, eq0: 64, eq1: 64, eq2: 64, eq3: 64, effectRate: 40, reverbTime: 40, low: 0, high: 127, velValue: 64, velSense: 64, coarse: 64, dummy: 64, fine: 64, pan: 64, level: 127, cutoff: 64, attack: 64, decay: 64, release: 64, bendRange: 2, damper: 1, footSwitch: 1, expression: 1, modulation: 1, bender: 1, reverbOn: 1, reverbLower: 1, reverbUpper: 1, reverbDepth: 40, sendLower: 40, sendUpper: 40, effectDepth: 40, depthLower: 40, depthUpper: 40, switches: 1, levelOn: 1, levelEnable: 1, sendLevel: 1, ccA: 10, ccB: 11, ccC: 16, ccD: 17, valueA: 64, valueB: 127 };
const fill = (keys) => keys.map((k) => DEFAULT[k] ?? 0);
export const initSound = (kind, n = 0) => Uint8Array.from([...fill(MODEL[kind].sound), n]);
/** A piano in one section, the others off. MP9000: the 88 keys (its table prints 15 to 108, "a0~c8": 15 is 21 in hexadecimal). */
export function initSetup(kind) {
  const m = MODEL[kind], nine = kind === 'mp9000', d = new Uint8Array(sizeOf(kind)), first = nine ? 1 : 0; d.set(fill(m.common)); let out = d;
  for (const z of upTo(m.zones)) { d.set(fill(m.int), INT(kind, z)); d.set(fill(m.ext), EXT(kind, z)); d[EXT(kind, z) + m.ext.indexOf('channel')] = z; if (nine) for (const a of [INT(kind, z) + 1, EXT(kind, z)]) d.set([21, 108], a); }
  d[INT(kind, first) + m.int.indexOf('on')] = 1; if (nine) d[0] = 1; else { d[m.common.indexOf('zone1')] = 1; for (const z of ZONES) { d[m.common.indexOf(`mode${z}`)] = 1; d[m.common.indexOf(`shows${z}`)] = 1; } }
  for (const n of m.tones.keys()) out = putSound(kind, out, n, initSound(kind, n)); return putName(kind, out, 'New');
}
const nameAt = (kind) => MODEL[kind].common.indexOf('name0'), text = (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : ' ');
export const nameOf = (kind, d) => Array.from(d.slice(nameAt(kind), nameAt(kind) + NAME_LENGTH), text).join('').trimEnd();
export function putName(kind, d, name) { const s = String(name ?? '').replace(/[^\x20-\x7e]/g, ' ').padEnd(NAME_LENGTH).slice(0, NAME_LENGTH); for (const i of upTo(NAME_LENGTH)) d[nameAt(kind) + i] = s.charCodeAt(i); return d; }

// ------------------------------------------------------------------ the dumps
const head = (kind, ch, fn, ...more) => [0xf0, MAKER, ch & 15, fn, 0, MODEL[kind].id, ...more];
export const buildSetup = (kind, d, ch = 0) => [...head(kind, ch, 0x20), ...d, 0xf7];
/** Chooses a stored place: MP9000 0-63 a setup, 64 the sounds. MP9500 0-63 a single, 64-127 a multi. */
export const buildChoose = (kind, no, ch = 0) => [...head(kind, ch, 0x30), no, 0xf7];
/** MP9000: 64 setups and the sounds. MP9500: 32 multis, block 0 or 1. */
export const buildAll = (kind, list, ch = 0, block = 0) => [...head(kind, ch, 0x21, ...(kind === 'mp9500' ? [0x40 + block] : [])), ...list.flatMap((d) => Array.from(d)), 0xf7];
export const isOwn = (kind, m) => m[0] === 0xf0 && m[1] === MAKER && m[4] === 0 && m[5] === MODEL[kind].id && [0x20, 0x21, 0x30].includes(m[3]);
/** What a message holds: { what: 'setup' | 'all' | 'choose', list, from, sounds, no }; null when it is not whole. */
export function parse(kind, raw) {
  const m = Array.from(raw), size = sizeOf(kind), cut = (at, n) => upTo(n).map((i) => Uint8Array.from(m.slice(at + i * size, at + (i + 1) * size))); if (!isOwn(kind, m) || m.at(-1) !== 0xf7) return null; const data = m.length - 7;
  if (m[3] === 0x30) return data === 1 ? { what: 'choose', no: m[6] } : null; if (m[3] === 0x20) return data === size ? { what: 'setup', list: cut(6, 1) } : null;
  if (kind === 'mp9000') { if (data !== 65 * size) return null; const all = cut(6, 65); return { what: 'all', from: 0, list: all.slice(0, 64), sounds: all[64] }; }
  return data === 1 + 32 * size && (m[6] === 0x40 || m[6] === 0x41) ? { what: 'all', from: (m[6] & 1) * 32, list: cut(7, 32) } : null;
}
export const placeOf = (i) => `${(i >> 3) + 1}-${(i & 7) + 1}`;
export const toneLabel = (kind, n) => (kind === 'mp9000' ? `${n + 1} ${MODEL[kind].tones[n] ?? '?'}` : `${placeOf(n)} ${MODEL[kind].tones[n] ?? '?'}`);
