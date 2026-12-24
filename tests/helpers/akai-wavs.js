// WAV files as people have them, for the checks of the Akai Sample files page (tests/akai-sample-files*.test.js, tools/akai/check_wav_disk.mjs).
import { probe, wavBytes } from '../../js/core/sample/file.js';
import { convertFile } from '../../js/core/sample/convert.js';
import { carry } from '../../js/core/sample/loops.js';

const chunk = (id, b) => { const o = new Uint8Array(8 + b.length + (b.length & 1)); for (let i = 0; i < 4; i++) o[i] = id.charCodeAt(i); new DataView(o.buffer).setUint32(4, b.length, true); o.set(b, 8); return o; };
const join = (list) => { const o = new Uint8Array(list.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of list) { o.set(x, p); p += x.length; } return o; };
const riff = (chunks) => { const body = join(chunks); const o = new Uint8Array(12 + body.length); o.set(Buffer.from('RIFF')); new DataView(o.buffer).setUint32(4, 4 + body.length, true); o.set(Buffer.from('WAVE'), 8); o.set(body, 12); return o; };
export const chunksOf = (b) => { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); const out = {}; for (let p = 12; p + 8 <= b.length;) { const n = v.getUint32(p + 4, true); out[String.fromCharCode(...b.subarray(p, p + 4))] = b.slice(p + 8, p + 8 + n); p += 8 + n + (n & 1); } return out; };
const u32 = (...v) => { const o = new Uint8Array(4 * v.length); const d = new DataView(o.buffer); v.forEach((x, i) => d.setUint32(4 * i, x, true)); return o; };
const smpl = (note, loops) => chunk('smpl', u32(0, 0, 0, note, 0, 0, 0, loops.length, 0, ...loops.flatMap(([type, a, z], i) => [i, type, a, z, 0, 0])));
/** Sources as people have them. */
export function sources() {
  const sound = (n, ch, rate, bits, float = false) => wavBytes({ channels: Array.from({ length: ch }, (_, c) => Float32Array.from({ length: n }, (_x, i) => 0.6 * Math.sin(i / (9 + c)))), rate, bits, float });
  const parts = (b) => { const c = chunksOf(b); return [chunk('fmt ', c['fmt ']), chunk('data', c.data)]; };
  const ext = (b) => { const c = chunksOf(b); const f = new Uint8Array(40); f.set(c['fmt ']); f.set([0xfe, 0xff]); f[16] = 22; f[18] = f[14]; f[24] = 1; f.set([0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0xaa, 0, 0x38, 0x9b, 0x71], 26); return riff([chunk('fmt ', f), chunk('data', c.data)]); };
  const eight = (b) => { const c = chunksOf(b); const f = c['fmt '].slice(); const d = new DataView(f.buffer); d.setUint16(12, 1, true); d.setUint16(14, 8, true); d.setUint32(8, d.getUint32(4, true), true); return riff([chunk('fmt ', f), chunk('data', Uint8Array.from({ length: c.data.length / 2 }, (_, i) => c.data[2 * i + 1] ^ 0x80))]); };
  return {
    PLAIN: sound(3000, 1, 44100, 16), STEREO24: sound(3000, 2, 44100, 24), FLOAT96: sound(6000, 2, 96000, 32, true), EXT: ext(sound(3000, 1, 48000, 16)), EIGHT: eight(sound(3000, 1, 22050, 16)),
    ODD: riff([chunk('JUNK', new Uint8Array(27)), ...parts(sound(3000, 1, 44100, 16))]), LOOP: riff([...parts(sound(3000, 1, 44100, 16)), smpl(64, [[0, 1000, 2499]])]),
    TOEND: riff([...parts(sound(3000, 1, 44100, 16)), smpl(60, [[0, 1000, 2999]])]), PING: riff([smpl(57, [[1, 512, 2900]]), ...parts(sound(3000, 2, 32000, 16))]), LOOP192: riff([...parts(sound(12000, 1, 192000, 24)), smpl(48, [[0, 4000, 7999]])]),
  };
}
/** What the page makes of a source for this unit. */
export async function made(bytes, use) { const info = await probe(new Blob([bytes])); const { bytes: b, target: t } = await convertFile(bytes, info, use, {}); return t.same ? b : carry(b, bytes); }
