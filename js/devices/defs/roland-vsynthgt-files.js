// V-Synth GT sound files: user tones (.p00, 5560 bytes) and user patches (.d00, 714 bytes), as the unit keeps them in
// Internal.prj\Tone and Internal.prj\Patch ("001 Piano.p00") and in a project saved to USB memory.
//
// Both are a 32-byte header ("SVD0", one chunk: PATa / PRFa, KATE, 20h, the payload's length) and the OS's own packed
// object: each value sits at the [byte, bits, bit from the MSB] that the OS's parameter table gives for its id (PACK),
// counted from the start of its block. A tone file is laid out as the V-Synth's patch file with three blocks more; in the
// OS's memory the structure blocks hold their last 4 bytes themselves (stride 82), so the file is not a copy of it.
//
//   tone:  common 0, T-FX 84, chorus 152, reverb 180, structure 230 + 78z (its bytes 78-81: 5228 + 4z), envelopes
//          1478 + 112z, LFOs 3270 + 20z, COSM 1 3590 + 34z, COSM 2 4134 + 34z, beam/pad/arpeggio 4678, patterns
//          4684 + 34n, step sequencer 5292, zone knob sets 5362, switches 5370, AP-Synthesis 5386, Vocal Designer 5478
//   patch: common 0, chorus 22, reverb 50, beam/pad/arpeggio 100, parts 106 + 16i, patterns 138 + 34n   (682 bytes)

import { TONE, PATCH } from './roland-vsynthgt-fw.js';
import { pOf, toneBuilt, patchBuilt, toneDefaults, patchDefaults } from './roland-vsynthgt-core.js';

const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
const header = (chunk, n) => Uint8Array.from([0x00, 0x1e, ...ascii('SVD0'), ...Array(10).fill(0), ...ascii(chunk), ...ascii('KATE'), 0, 0, 0, 0x20, 0, 0, n >> 8, n & 255]);

export const TONE_FILE = {
  ext: '.p00', built: toneBuilt, T: TONE, defaults: toneDefaults, payload: 5528, header: header('PATa', 5528),
  at: { c: [0], m: [84], ch: [152], rv: [180], t: [230, 78], e: [1478, 112], l: [3270, 20], ca: [3590, 34], cb: [4134, 34], ar: [4678], st: [4684, 34], sq: [5292], zk: [5362], sw: [5370], ap: [5386], vd: [5478] },
};
export const PATCH_FILE = {
  ext: '.d00', built: patchBuilt, T: PATCH, defaults: patchDefaults, payload: 682, header: header('PRFa', 682),
  at: { c: [0], ch: [22], rv: [50], ar: [100], p: [106, 16], st: [138, 34] },
};

// An older 4-bit copy of two effect types, beside the types' own fields: the OS writes 0 for a type past its end.
TONE_FILE.copies = Array.from({ length: 16 }, (_, z) => [[pOf(toneBuilt, `ca${z}`, 'COSM Type'), 3590 + 34 * z, 1, 16], [pOf(toneBuilt, `cb${z}`, 'COSM Type'), 4134 + 34 * z, 1, 16]]).flat();
PATCH_FILE.copies = [[pOf(patchBuilt, 'rv', 'Reverb Type'), 50, 0, 14]];

function getBits(buf, pos, bp, w) {
  let v = 0;
  for (let j = 0; j < w; j++) { const bit = pos * 8 + bp + j; v = v * 2 + ((buf[bit >> 3] >> (7 - (bit & 7))) & 1); }
  return v;
}
function setBits(buf, pos, bp, w, v) {
  for (let j = w - 1; j >= 0; j--) {
    const bit = pos * 8 + bp + j, mask = 1 << (7 - (bit & 7));
    buf[bit >> 3] = v % 2 ? buf[bit >> 3] | mask : buf[bit >> 3] & ~mask;
    v = Math.floor(v / 2);
  }
}

/** Every value with its place: [offset in the editor's data, nibbles, payload byte, bit, bits, shift, signed]. */
export function fieldsOf(F) {
  if (F.fields) return F.fields;
  F.fields = [];
  for (const p of F.built.params) {
    const pk = F.T.PACK[p.fwId], f = F.T.P[p.fwId];
    if (!pk || !f || p.fwId === undefined) continue;
    const [, name, n] = /^([a-z]+)(\d*)_/.exec(p.key);
    const tail = name === 't' && pk[0] >= 78;
    const [base, stride = 0] = tail ? [5228 - 78, 4] : F.at[name];
    const shift = f[7] || 0;
    F.fields.push([p.offset, f[1], base + stride * Number(n || 0) + pk[0], pk[2], pk[1], shift, f[2] - shift < 0]);
  }
  return F.fields;
}
export const isFile = (F, bytes) => bytes?.length >= 32 + F.payload && F.header.every((x, i) => bytes[i] === x);

/** The editor's data (SysEx layout) of a file, or null. */
export function readFile(F, bytes) {
  if (!isFile(F, bytes)) return null;
  const pay = bytes.subarray(32, 32 + F.payload), d = F.defaults();
  for (const [off, nib, pos, bp, w, shift, signed] of fieldsOf(F)) {
    let v = getBits(pay, pos, bp, w);
    if (nib > 1) { for (let j = nib - 1; j >= 0; j--) { d[off + j] = v & 15; v = Math.floor(v / 16); } continue; }
    if (signed && v >= 2 ** (w - 1)) v -= 2 ** w;
    d[off] = Math.max(0, Math.min(127, v + shift));
  }
  return d;
}
/** The file of the editor's data. */
export function writeFile(F, d) {
  const out = new Uint8Array(32 + F.payload);
  out.set(F.header);
  const pay = out.subarray(32);
  for (const [off, nib, pos, bp, w, shift] of fieldsOf(F)) {
    let v = 0;
    if (nib > 1) for (let j = 0; j < nib; j++) v = v * 16 + (d[off + j] & 15);
    else v = d[off] - shift;
    setBits(pay, pos, bp, w, ((v % 2 ** w) + 2 ** w) % 2 ** w);
  }
  for (const [p, pos, bit, end] of F.copies) { const v = d[p.offset]; setBits(pay, pos, bit, 4, v < end ? v : 0); }
  return out;
}
/** The unit's own file name for sound n (from 1). */
export const fileName = (F, n, name) => `${String(n).padStart(3, '0')} ${String(name).trimEnd().replace(/[\\/:*?"<>|]/g, '_')}${F.ext}`;
