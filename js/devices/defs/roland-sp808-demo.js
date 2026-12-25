// A small disk of the SP-808 made up for the demo and the tests: our own sounds, our own patches (roland-sp808-disk.js reads it).
import { openDisk } from './roland-sp808-disk.js';
import { patchModel } from './roland-sp808-patch.js';

const BPS = 512, SPC = 64, BLOCK = BPS * SPC, ROOT = 512;
const text = (b, at, s) => { for (let i = 0; i < s.length; i++) b[at + i] = s.charCodeAt(i); };
const le = (b, at, v, n) => { for (let i = 0; i < n; i++) b[at + i] = Math.floor(v / 256 ** i) & 255; };

/** An empty disk of `clusters` blocks. ex: with the second effect file. partition: behind a partition table, as on a Zip disk. */
export function emptyDisk({ clusters = 80, ex = false, rate = 44100, partition = true, patches = [] } = {}) {
  const fatSectors = Math.ceil((clusters + 2) * 1.5 / BPS), front = partition ? 32 * BPS : 0, data = front + (1 + 2 * fatSectors) * BPS + ROOT * 32, img = new Uint8Array(data + clusters * BLOCK), total = (img.length - front) / BPS;
  if (partition) { img.set([0x80, 1, 1, 0, 6, 63, 32, 95], 446); le(img, 454, 32, 4); le(img, 458, total, 4); img[510] = 0x55; img[511] = 0xaa; }
  img.set([0xeb, 0x3c, 0x90], front); text(img, front + 3, 'MIDIMSTR'); le(img, front + 11, BPS, 2); img[front + 13] = SPC; le(img, front + 14, 1, 2); img[front + 16] = 2; le(img, front + 17, ROOT, 2); le(img, front + 19, total, 2); img[front + 21] = 0xf8; le(img, front + 22, fatSectors, 2); img[front + 38] = 0x29; text(img, front + 43, 'DEMO       FAT12   '); img[front + 510] = 0x55; img[front + 511] = 0xaa;
  const at = (c) => data + (c - 2) * BLOCK, fat = new Uint16Array(clusters + 2); fat[0] = 0xff8; fat[1] = 0xfff; let next = 2;
  const store = (bytes) => { const c = next, n = Math.ceil(bytes.length / BLOCK); img.set(bytes, at(c)); for (let k = 0; k < n; k++) fat[next++] = k === n - 1 ? 0xfff : next; return c; };
  const entry = (pos, name, c, size, dir) => { text(img, pos, name.padEnd(11)); img[pos + 11] = dir ? 0x10 : 0x20; le(img, pos + 24, 0x2c21, 2); le(img, pos + 26, c, 2); le(img, pos + 28, size, 4); };
  const songs = new Uint8Array(0x142).fill(32); songs[0] = 0; songs[1] = 1; for (let i = 0; i < 16; i++) { const r = 2 + 20 * i; songs.set([0, 2, i ? 0 : 2, i ? 0 : 4, 255, 255], r); songs[r + 18] = rate === 32000 ? 2 : 1; songs[r + 19] = 1; }
  const root = front + (1 + 2 * fatSectors) * BPS, dir = store(new Uint8Array(BLOCK)); entry(root, 'SONGLISTVS2', store(songs), songs.length); entry(root + 32, 'SONG0000VS2', dir, 0, true); entry(at(dir), '.', dir, 0, true); entry(at(dir) + 32, '..', 0, 0, true);
  const samples = new Uint8Array(32768); for (let i = 0; i < 1024; i++) { samples.fill(255, 32 * i, 32 * i + 24); samples.set([0, 100], 32 * i + 14); samples.set([60, 2, 4, 128], 32 * i + 24); }
  const banks = new Uint8Array(1024); for (let i = 0; i < 64; i++) { text(banks, 16 * i, 'Blank     '); banks[16 * i + 11] = 1; }
  const waves = new Uint8Array(2 + 8 * 2048); for (let i = 0; i < 2048; i++) waves.fill(255, 4 + 8 * i, 8 + 8 * i);
  const model = patchModel(ex ? 'sp-808ex' : 'sp-808'), effects = new Uint8Array(25600), second = new Uint8Array(25600); for (let i = 0; i < 100; i++) { effects.set(patches[i] ?? model.init(0, i ? `INIT ${i}` : 'SYSPATCH00'), 256 * i); second.set(model.init(0, `INIT D${i + 1}`), 256 * i); }
  [['SAMPLE__VS2', samples], ['PADBANK_VS2', banks], ['WAVELISTVS2', waves], ['EFFECT__VS2', effects], ...(ex ? [['EFFECT1_VS2', second]] : [])].forEach(([name, bytes], i) => entry(at(dir) + 64 + 32 * i, name, store(bytes), bytes.length));
  for (const f of [0, 1]) for (let c = 0; c < next; c++) { const o = front + (1 + f * fatSectors) * BPS + c + (c >> 1); if (c & 1) { img[o] |= (fat[c] << 4) & 0xf0; img[o + 1] = fat[c] >> 4; } else { img[o] = fat[c]; img[o + 1] = (img[o + 1] & 0xf0) | (fat[c] >> 8); } }
  return new Blob([img]);
}

/** Two pads with tones of our own. */
export async function demoDisk() {
  const d = await openDisk(emptyDisk(), 'Demo disk'), s = d.sets[0], tone = (hz, n, a = 0.4) => Float32Array.from({ length: n }, (_, i) => a * Math.sin((2 * Math.PI * hz * i) / 44100) * Math.min(1, (n - i) / 4000));
  await d.setBankName(s, 0, 'Demo');
  await d.putSound(s, 0, { channels: [tone(110, 22048)], rate: 44100, loop: null }); await d.putSound(s, 1, { channels: [tone(220, 44096), tone(331, 44096)], rate: 44100, loop: { start: 16000, end: 44095 } });
  return d;
}
