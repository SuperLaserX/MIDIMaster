// User wavetables of the Waldorf M and the shared wavetable tools. MIDI does not carry them: the unit reads files from its SD card,
// wtslot00.wav to wtslot31.wav, 64 waves of 256 samples of 16 bits one after the other. Its program skips the first 44 bytes without a
// look at them, so the file has a plain header and nothing before the samples (core/wavetable/files.js writes a chunk of its own there).
// The same without .wav holds 8-bit samples and no header.

import { createTable, toWords, fromWords } from '../../core/wavetable/table.js';

const [SAMPLES, WAVES, HEAD, RATE] = [256, 64, 44, 44100];
const COUNT = SAMPLES * WAVES;

export function wavFile(table) {
  const out = new Uint8Array(HEAD + 2 * COUNT);
  const v = new DataView(out.buffer);
  const text = (at, s) => [...s].forEach((c, i) => { out[at + i] = c.charCodeAt(0); });
  text(0, 'RIFF'); v.setUint32(4, out.length - 8, true); text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true); v.setUint32(28, 2 * RATE, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  text(36, 'data'); v.setUint32(40, 2 * COUNT, true);
  table.frames.forEach((f, n) => [...toWords(f, 16)].forEach((x, i) => v.setInt16(HEAD + 2 * (SAMPLES * n + i), x, true)));
  return out;
}
/** The 8-bit file: 128 is the middle. */
export const rawFile = (table) => Uint8Array.from(table.frames.flatMap((f) => [...toWords(f, 8)].map((x) => x + 128)));
const tableOf = (name, sample) => ({ ...createTable({ name, frameLength: SAMPLES, frames: WAVES }), frames: Array.from({ length: WAVES }, (_, n) => Float32Array.from({ length: SAMPLES }, (_x, i) => sample(SAMPLES * n + i))) });
const bytesOf = (buf) => (buf instanceof Uint8Array ? buf : new Uint8Array(buf));
const label = (name) => String(name || 'User WT').replace(/\.(wav|raw)$/i, '');

/** A file of the SD card, read as the unit reads it. */
export function readWav(buf, name) {
  const b = bytesOf(buf);
  if (b.length < HEAD + 2 * COUNT) throw new Error('This file is too short for a Waldorf M wavetable: 64 waves of 256 samples, 16 bits.');
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  return [tableOf(label(name), (i) => fromWords([v.getInt16(HEAD + 2 * i, true)], 16)[0])];
}
export function readRaw8(buf, name) {
  const b = bytesOf(buf);
  if (b.length !== COUNT) throw new Error('An 8-bit Waldorf M wavetable has 16384 bytes.');
  return [tableOf(label(name), (i) => (b[i] - 128) / 128)];
}

export const mWavetables = () => ({
  page: 'Wavetable tools', frameLength: SAMPLES, frames: WAVES, depth: 16, names: null,
  note: 'User WT00-31 come from the SD card, not over MIDI: save the file as wtslot00.wav to wtslot31.wav in the card\'s main folder.',
  help: 'On the M: System > settings > User WTs/Trans. selects the slot (User WT Load Slot; Load Skip 1), then System > operations > Import 16bit User WT (from SD). The table is then wavetable 97-128 of the WAV pages.',
  slots: [],
  files: [
    { ext: '.wav', label: 'M wavetable for the SD card (16-bit)', read: readWav, write: (table) => wavFile(table) },
    { ext: '.raw', label: 'M wavetable, 8-bit (name it wtslot00, without .raw)', read: readRaw8, write: (table) => rawFile(table) },
  ],
});
