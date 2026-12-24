// Wavetables (.wtrs) and sample maps (.map) of the Quantum and Iridium: the files, and the same data inside a patch.
//
// Wavetable: name 16, u32 waves, u32 samples a wave, flags, float, 0, u32 all samples, u32 place of the data, then 32-bit floats. The
// unit takes any length from 4 samples a wave; all together at most 1,800,000 (OS 4.0.6).
// Map: text, a line a zone: "path", then after tabs root, lowest key, highest key, gain, lowest and highest velocity, pan, start, end,
// loop mode, loop start, loop end, direction, crossfade, pitch follows the keys. At most 128 lines.

import { createTable } from '../../core/wavetable/table.js';
import { latin, bytesOf } from './waldorf-quantum-file.js';

export const MOST_SAMPLES = 1800000;
const NAME = 16;
const [IN_PATCH, IN_FILE] = [0x58, 0x60];
const viewOf = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const u8 = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));

export function readWavetable(buf, name = '') {
  const b = u8(buf);
  const bad = () => new Error('This is not a Quantum or Iridium wavetable.');
  if (b.length < IN_PATCH) throw bad();
  const v = viewOf(b);
  const [waves, length, all, at] = [0x10, 0x14, 0x24, 0x28].map((o) => v.getUint32(o, true));
  if (!waves || length < 4 || all !== waves * length || at < 44 || at + 4 * all > b.length) throw bad();
  const frames = Array.from({ length: waves }, (_, n) => Float32Array.from({ length }, (_x, i) => v.getFloat32(at + 4 * (n * length + i), true)));
  return { ...createTable({ name: latin(b, 0, NAME).trim() || name || 'Wavetable', frameLength: length, frames: 1 }), frames, frameLength: length };
}
/** inFile: a .wtrs of its own, else the form a patch holds. */
export function writeWavetable(table, inFile = false) {
  const [waves, length] = [table.frames.length, table.frameLength];
  if (waves * length > MOST_SAMPLES) throw new Error('The unit takes at most 1,800,000 samples a wavetable.');
  const at = inFile ? IN_FILE : IN_PATCH;
  const b = new Uint8Array(at + 4 * waves * length);
  const v = viewOf(b);
  b.set(bytesOf(table.name || 'Wavetable', NAME));
  [[0x10, waves], [0x14, length], [0x24, waves * length], [0x28, at]].forEach(([o, x]) => v.setUint32(o, x, true));
  table.frames.forEach((f, n) => f.forEach((x, i) => v.setFloat32(at + 4 * (n * length + i), x, true)));
  return b;
}

// ------------------------------------------------------------------ sample maps
export const ZONE = ['root', 'low', 'high', 'gain', 'lowVel', 'highVel', 'pan', 'start', 'end', 'loop', 'loopStart', 'loopEnd', 'direction', 'crossfade', 'track'];
const WHOLE = new Set(['low', 'high', 'lowVel', 'highVel', 'loop', 'direction', 'track']);
const FIRST = { root: 60, low: 0, high: 127, gain: 1, lowVel: 0, highVel: 127, pan: 0.5, start: 0, end: 1, loop: 0, loopStart: 0, loopEnd: 1, direction: 0, crossfade: 0, track: 1 };
export const newZone = (path) => ({ path, ...FIRST });
export const MOST_ZONES = 128;
/** Where a path starts: the unit's own memory, its SD card, a USB stick, or as the map stands. */
export function parseMap(data) {
  const text = typeof data === 'string' ? data : latin(u8(data), 0, u8(data).length);
  const zones = [];
  for (const line of text.split('\0')[0].split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = /^"([^"]*)"\s+(.+)$/.exec(line);
    const n = m?.[2].trim().split(/\s+/).map(Number);
    if (!m || n.some(Number.isNaN)) throw new Error('This is not a Quantum or Iridium sample map.');
    zones.push({ path: m[1], ...FIRST, ...Object.fromEntries(n.slice(0, ZONE.length).map((x, i) => [ZONE[i], x])), columns: n.length });
  }
  if (!zones.length) throw new Error('The sample map has no zones.');
  return zones;
}
export const mapText = (zones) => zones.slice(0, MOST_ZONES).map((z) => `${[`"${z.path.replace(/"/g, '')}"`, ...ZONE.slice(0, z.columns ?? ZONE.length).map((k) => (WHOLE.has(k) ? String(Math.round(z[k])) : Number(z[k]).toFixed(8)))].join('\t')}\n`).join('');
/** inFile: a .map of its own, else the form a patch holds (with a 0 at its end). */
export const writeMap = (zones, inFile = false) => Uint8Array.from([...mapText(zones)].map((c) => c.charCodeAt(0) & 0xff).concat(inFile ? [] : [0]));

// ------------------------------------------------------------------ the shared wavetable tools
/** slots: the six oscillators of the patch on the page; patch: { read(slot), send(table, slot) }. */
export const quantumWavetables = ({ slots, read, send }) => ({
  page: 'Wavetable tools', frameLength: 1024, frames: { min: 1, max: 256 }, depth: 32, float: true, names: { length: NAME - 1, chars: /[ -~]/ },
  note: 'Put in the patch on the Patch page, a table travels with its .qpat file. A .wtrs file goes to the unit on an SD card or USB stick.',
  help: 'MIDI carries no wavetables. In a patch the oscillator plays its own table when Wavetable is the last entry of the list, which "Send" selects.',
  slots, read, send,
  files: [{ ext: '.wtrs', label: 'Quantum / Iridium wavetable', read: (buf, name) => [readWavetable(buf, String(name || '').replace(/\.wtrs$/i, ''))], write: (table) => writeWavetable(table, true) }],
});
