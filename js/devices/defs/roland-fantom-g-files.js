// The sound file of a Fantom-G project, SND/fangsnd.svd: all its user memories. docs/devices/roland-fantom-g.md, "Files"
//
//   EE 00 "SVD4", from byte 16 an entry for each kind of sound: 4 letters, "FANG", offset and size (32 bits, low byte first)
//   at that offset: how many, bytes of each, 16, 0 (32 bits each), then the sounds as the unit packs them: the values of a block one after the other,
//   each in as many bits as it needs (PACKED in roland-fantom-g-fw.js), the high bit first; every block starts on a byte

import { ROWS, PACKED } from './roland-fantom-g-fw.js';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const at = (hex) => hex.split(' ').reduce((a, b) => a * 128 + parseInt(b, 16), 0);
const list = (n, block, from, step, byte, bytes) => range(n, (i) => [block, at(from) + i * at(step), byte + i * bytes]);
const EXTERNAL = (ctl, byte) => [...list(16, 'arx', '30 00', '01 00', byte, 36), ...list(16, 'arx', '40 00', '01 00', byte + 576, 36), ...list(16, 'ext', '50 00', '01 00', byte + 1152, 17), [ctl, at('60 00'), byte + 1424]];
/** Letters of the entry: object, then its blocks: [block, distance from the start of the object, first byte in the packed sound]. */
export const KINDS = {
  PATa: ['patch', [['patch', 0, 0], ['pMfx', at('02 00'), 56], ['pChorus', at('04 00'), 134], ['pReverb', at('06 00'), 176], ['tmt', at('10 00'), 218], ...list(4, 'tone', '20 00', '02 00', 250, 99), ['patch2', at('30 00'), 670], ...list(4, 'tone2', '40 00', '02 00', 734, 82)]],
  RHYa: ['rhythm', [['rhythm', 0, 0], ['pMfx', at('02 00'), 14], ['pChorus', at('04 00'), 92], ['kReverb', at('06 00'), 134], ...list(88, 'key', '10 00', '02 00', 176, 122), ['rhythm2', at('02 00 00'), 10936], ...list(88, 'key2', '02 10 00', '02 00', 10994, 11)]],
  SPSa: ['sset', [['sset', 0, 0], ['pMfx', at('02 00'), 60], ['pChorus', at('04 00'), 138], ['pReverb', at('06 00'), 180], ...list(16, 'pad', '10 00', '02 00', 222, 22)]],
  LIVa: ['live', [['live', 0, 0], ['pChorus', at('06 00'), 78], ['pReverb', at('0A 00'), 120], ...list(16, 'midi', '10 00', '01 00', 162, 2), ...list(8, 'part', '20 00', '01 00', 194, 46), ...list(2, 'levelLive', '01 00', '00 40', 562, 13), ...EXTERNAL('setCtl', 588)]],
  PRFa: ['studio', [['studio', 0, 0], ...list(2, 'sMfx', '02 00', '02 00', 78, 78), ['pChorus', at('06 00'), 234], ['pReverb', at('0A 00'), 276], ['mastering', at('0E 00'), 318], ['sExtInput', at('0F 00'), 338], ...list(16, 'midi', '10 00', '01 00', 390, 2),
    ...list(16, 'sPart', '20 00', '01 00', 422, 46), ...list(2, 'levelStudio', '01 00', '00 40', 1158, 13), ...EXTERNAL('sSetCtl', 1184)]],
  ARPa: ['arp', [['arp', 0, 0]]], CHDa: ['chord', [['chord', 0, 0]]], ASTa: ['arpSet', [['arpSet', 0, 0]]], CSTa: ['chordSet', [['chordSet', 0, 0]]],
  MLSa: ['multi', [['multi', 0, 0], ...list(128, 'multiKey', '10 00', '01 00', 11, 8)]],
};
const widths = {};
const widthOf = (block) => (widths[block] ??= PACKED[block].split(' ').map((s) => { const [, bits, more] = /^(\d+)([+-]\d+)?$/.exec(s); return [Number(bits), -Number(more ?? 0)]; }));

/** The bytes of a block as they travel over MIDI, from a packed sound. */
export function unpackBlock(block, sound, first) {
  const out = [];
  let bit = first * 8;
  widthOf(block).forEach(([bits, more], i) => {
    let v = 0;
    for (let k = 0; k < bits; k++, bit++) v = v * 2 + ((sound[bit >> 3] >> (7 - (bit & 7))) & 1);
    v += more;
    const [, n, min, max, def, kind] = ROWS[block][i];
    if (kind !== 'x' && (v < min || v > max)) v = def; // three sounds of the factory file hold a transpose outside its range
    for (let k = n - 1; k >= 0; k--) out.push(n === 1 ? v : Math.floor(v / 16 ** k) % 16);
  });
  return out;
}
export const isSvd = (b) => b?.length > 32 && b[0] === 0xee && String.fromCharCode(...b.subarray(2, 6)) === 'SVD4' && String.fromCharCode(...b.subarray(20, 24)) === 'FANG';
/** Every sound of the file: [{kind, number, sound}]. */
export function* soundsOf(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  for (let e = 16; e + 16 <= bytes.length && bytes[e]; e += 16) {
    const kind = KINDS[String.fromCharCode(...bytes.subarray(e, e + 4))], from = v.getUint32(e + 8, true);
    if (!kind || from + 16 > bytes.length) continue;
    const [n, size] = [v.getUint32(from, true), v.getUint32(from + 4, true)];
    for (let i = 0; i < n && from + 16 + (i + 1) * size <= bytes.length; i++) yield { kind: kind[0], blocks: kind[1], number: i, sound: bytes.subarray(from + 16 + i * size, from + 16 + (i + 1) * size) };
  }
}
/** The Head Library's items of a file, null when it is not one. Memories nobody used (INIT ...) and settings that are no sounds stay out. */
export function readSvd(bytes, { BUILT, defaults, start, nameOf, LABEL }) {
  if (!isSvd(bytes)) return null;
  const items = [];
  let empty = 0;
  for (const { kind, blocks, number, sound } of soundsOf(bytes)) {
    if (!['patch', 'rhythm', 'live', 'studio'].includes(kind)) continue;
    const built = BUILT[kind], data = defaults(kind);
    for (const [block, to, first] of blocks) {
      const a = start(built) + to, got = unpackBlock(block, sound, first);
      for (const part of built.parts) { const k = part.address - a; for (let i = 0; i < part.size; i++) if (k + i >= 0 && k + i < got.length) data[part.offset + i] = got[k + i]; }
    }
    if (/^INIT /i.test(nameOf(kind)(data)) || !nameOf(kind)(data).trim()) { empty++; continue; }
    items.push({ object: kind, data, label: `User ${LABEL[kind].toLowerCase()} ${String(number + 1).padStart(3, '0')}` });
  }
  if (empty) items.note = `${empty} memories without a sound of their own (INIT) are left out.`;
  return items;
}
