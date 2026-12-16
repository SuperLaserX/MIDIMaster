// The Pro 3's user wavetables 33-64 <-> the shared wavetable tools (core/wavetable, row 72): def.wavetables for the
// Pro 3. A Pro 3 wavetable (seq-pro3.js, the 6A message) is 16 waves, each 3072 16-bit big-endian samples:
//   [0, 1024)     the wave
//   [1024, 1536)  the wave at 512 samples (in Sequential's files: exactly every 2nd sample)
//   [1536, 2048)  a 256-sample cycle, twice
//   [2048, 3072)  a 128-sample cycle, eight times (in most files)
// The copies are for higher notes. Sequential's Wavetable Generator (convertWav.wasm, not run) fills them with a filter
// of its own: in its 32 add-on tables the 256 and 128 copies do not match a band-limited copy of the wave, nor a plain
// decimation, so that filter is not known. Here the copies are band-limited (FFT) in the same layout; a wave opened
// from a file and left unchanged keeps the copies it came with, so an unchanged table goes back byte for byte.
// Untested on a Pro 3 (it sends no wavetable back; listen to the high notes after a send).
// seq-pro3.js passes its message functions in (this file does not import the def: no import cycle).
import { toWords } from '../../core/wavetable/table.js';
import { bins, fromBins } from '../../core/wavetable/fft.js';
import { splitSysex } from '../../core/ui/dom.js';

export const WAVES = 16, WAVE = 1024, PER_WAVE = 3072, FIRST_SLOT = 32, NAME_LENGTH = 8;
const DATA = WAVES * PER_WAVE * 2; // 0x18000 bytes

/** A band-limited copy of a cycle at `len` samples (harmonics below len / 2). */
const levelCopy = (f, len) => fromBins(bins(f, len / 2), len);

/** One wave's 3072 samples (16-bit words) from its 1024-sample cycle (-1..1). */
export function waveLevels(frame) {
  const out = new Int16Array(PER_WAVE);
  out.set(toWords(frame, 16), 0);
  out.set(toWords(levelCopy(frame, 512), 16), 1024);
  const l2 = toWords(levelCopy(frame, 256), 16), l3 = toWords(levelCopy(frame, 128), 16);
  for (let r = 0; r < 2; r++) out.set(l2, 1536 + 256 * r);
  for (let r = 0; r < 8; r++) out.set(l3, 2048 + 128 * r);
  return out;
}

const wordAt = (d, i) => ((d[9 + 2 * i] << 8) | d[10 + 2 * i]) << 16 >> 16;
const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(1, 1 + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();

/** A wavetable's data (seq-pro3.js: slot, 8 name bytes, the samples as sent) as a table: the 16 waves at 1024. */
export function dataToTable(d) {
  const frames = Array.from({ length: WAVES }, (_, k) => Float32Array.from({ length: WAVE }, (_, i) => wordAt(d, k * PER_WAVE + i) / 32768));
  return { name: nameOf(d), frameLength: WAVE, frames, device: { kind: 'pro3', data: Uint8Array.from(d) } };
}

/**
 * A (fitted: 16 x 1024, 16-bit) table as wavetable data for `slot` (32-63). Waves equal to those it was read with keep
 * their copies; the others get band-limited copies. The name: 8 characters, ASCII.
 */
export function tableToData(table, slot = table.device?.data?.[0] ?? FIRST_SLOT) {
  if (table.frames.length !== WAVES || table.frames.some((f) => f.length !== WAVE)) throw new Error(`A Pro 3 wavetable is ${WAVES} waves of ${WAVE} samples: fit the table first.`);
  const old = table.device?.kind === 'pro3' ? table.device.data : null;
  const d = new Uint8Array(9 + DATA);
  d[0] = slot & 0x3f;
  if (old && nameOf(old) === String(table.name ?? '').trimEnd()) d.set(old.subarray(1, 9), 1);
  else { const t = String(table.name ?? '').padEnd(NAME_LENGTH).slice(0, NAME_LENGTH); for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[1 + i] = c >= 32 && c < 127 ? c : 32; } }
  table.frames.forEach((f, k) => {
    const words = toWords(f, 16);
    const keep = old && words.every((w, i) => w === wordAt(old, k * PER_WAVE + i));
    const base = 9 + k * PER_WAVE * 2;
    if (keep) { d.set(old.subarray(base, base + PER_WAVE * 2), base); return; }
    waveLevels(f).forEach((w, i) => { d[base + 2 * i] = (w >> 8) & 0xff; d[base + 2 * i + 1] = w & 0xff; });
  });
  return d;
}

/** def.wavetables for the Pro 3; msg: {wavetableFrame, decodeWavetables} from seq-pro3.js. */
export function pro3Wavetables({ wavetableFrame, decodeWavetables }) {
  return {
    page: 'Wavetable tools',
    frameLength: WAVE,
    frames: WAVES,
    depth: 16, float: false, rate: null,
    names: { length: NAME_LENGTH, chars: /[ -~]/ },
    note: 'User wavetables 33-64: 16 waves of 1024 samples, 16 bits; names of 8 characters. Send only.',
    help: 'Osc 3 Shape Mod picks one of the 16 waves. The copies for higher notes are made here (band-limited), not by Sequential\'s generator: listen to the high notes after a send. The Pro 3 cannot send its wavetables back.',
    slots: Array.from({ length: 32 }, (_, k) => ({ id: FIRST_SLOT + k, label: `Wavetable ${FIRST_SLOT + k + 1}` })),
    toDevice: (table, { slot } = {}) => wavetableFrame(tableToData(table, slot)),
    fromDevice: (raw) => (decodeWavetables(raw) || []).map(dataToTable),
    read: null,
    async send(g, table, slot = FIRST_SLOT) {
      const { sendOut } = await import('../generic/objects.js');
      sendOut(g, [wavetableFrame(tableToData(table, slot))]);
    },
    files: [{
      ext: '.syx', label: 'Pro 3 wavetable (SysEx, as Sequential\'s generator writes)',
      read(buf) {
        const tables = splitSysex(buf).flatMap((m) => decodeWavetables(Array.from(m)) || []).map(dataToTable);
        if (!tables.length) throw new Error('No Pro 3 wavetable in this file (or its checksum is wrong).');
        return tables;
      },
      write: (table, { slot } = {}) => Uint8Array.from(wavetableFrame(tableToData(table, slot))),
    }],
  };
}
