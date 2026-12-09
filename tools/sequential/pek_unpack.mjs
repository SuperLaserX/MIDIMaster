// The Poly Evolver Keyboard Main OS 2.2 (Poly_Evolver_Key_Main_2.2.syx: one F0 01 20 01 68 ... F7 message, from
// sequential.com's Poly_Evolver_Key_OS_2.2_2.2_3.5.zip) -> its dsPIC30F program image. The body after the command
// byte is 132 blocks of 1024 bytes, each "packed MS bit" alone (1171 MIDI bytes a block; 2 trailing bytes); the
// image is 3-byte instruction words (low, high, upper), 45 056 words. Writes:
//   <out>.bin  the image as 3-byte words (program address = 2 x word index);
//   <out>4.bin the same with a phantom zero byte a word, as Ghidra's dsPIC30F rom space loads it (base 0);
//   <out>.psv  the PSV view (the low 2 bytes of each word: the strings and tables the code reads at 0x8000 + address).
// usage: node tools/sequential/pek_unpack.mjs <Poly_Evolver_Key_Main_2.2.syx> <out prefix>
import fs from 'node:fs';

export function unpackPek(syx) {
  if (syx[0] !== 0xf0 || syx[1] !== 0x01 || syx[2] !== 0x20 || syx[3] !== 0x01 || syx[4] !== 0x68) throw new Error('not a Poly Evolver Main OS update');
  const body = syx.subarray(5, syx.length - 1);
  const out = [];
  for (let i = 0; i + 1171 <= body.length; i += 1171) {
    const blk = body.subarray(i, i + 1171);
    for (let g = 0; g < 1171; g += 8) for (let k = 0; k < 7 && g + 1 + k < 1171; k++) out.push(blk[g + 1 + k] | (((blk[g] >> k) & 1) << 7));
  }
  return Buffer.from(out);
}
export const psvOf = (img) => { const p = []; for (let i = 0; i + 2 < img.length; i += 3) p.push(img[i], img[i + 1]); return Buffer.from(p); };

if (process.argv[1] && process.argv[1].endsWith('pek_unpack.mjs')) {
  const [, , inp, prefix] = process.argv;
  const img = unpackPek(fs.readFileSync(inp));
  const four = Buffer.alloc((img.length / 3) * 4);
  for (let w = 0; w < img.length / 3; w++) img.copy(four, 4 * w, 3 * w, 3 * w + 3);
  fs.writeFileSync(`${prefix}.bin`, img);
  fs.writeFileSync(`${prefix}4.bin`, four);
  fs.writeFileSync(`${prefix}.psv`, psvOf(img));
  console.log(`${img.length / 3} words; reset GOTO 0x${((img.readUInt16LE(0) & 0xfffe) | ((img[3] & 0x7f) << 16)).toString(16)}`);
}
