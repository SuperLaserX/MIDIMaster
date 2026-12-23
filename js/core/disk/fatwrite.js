// Writes a new FAT12 floppy image (3.5 inch, 720 KB or 1.44 MB), the plain PC layout that 1990s instruments format
// (the Yamaha QY700's own FORMAT writes the same parameters: its v1.10 ROM, 0A0E1F7C and 0A0E1F9C). fat.js reads it back.
//
// Always a whole new image: nothing here changes an image that was opened. Copying files over from an opened disk is
// reading them (FatVolume) and building another image with them.

export const FLOPPY_FORMATS = {
  720: { key: '720', label: '720 KB (2DD)', sectors: 1440, perCluster: 2, rootEntries: 112, fatSectors: 3, perTrack: 9, media: 0xf9 },
  1440: { key: '1440', label: '1.44 MB (2HD)', sectors: 2880, perCluster: 1, rootEntries: 224, fatSectors: 9, perTrack: 18, media: 0xf0 },
};
const SECTOR = 512;
const BAD = /[\x00-\x20"*+,./:;<=>?[\\\]|\x7f-\uffff]/;

/** 'NAME.EXT' in DOS 8.3 form (upper case), or an Error that says what is wrong. */
export function dosName(name) {
  const up = String(name).toUpperCase();
  const dot = up.lastIndexOf('.');
  const base = dot < 0 ? up : up.slice(0, dot);
  const ext = dot < 0 ? '' : up.slice(dot + 1);
  if (!base) throw new Error('The file needs a name.');
  if (base.length > 8 || ext.length > 3) throw new Error(`${up}: a disk file name is at most 8 characters and a 3 character extension.`);
  if (BAD.test(base) || BAD.test(ext)) throw new Error(`${up}: use letters, numbers and - _ ! # $ % & ' ( ) @ ^ { } ~ only.`);
  return { base, ext, name: ext ? `${base}.${ext}` : base, raw: base.padEnd(8) + ext.padEnd(3) };
}

const layout = (f) => {
  const rootStart = 1 + 2 * f.fatSectors;
  const dataStart = rootStart + (f.rootEntries * 32) / SECTOR;
  return { rootStart, dataStart, clusters: Math.floor((f.sectors - dataStart) / f.perCluster), clusterBytes: f.perCluster * SECTOR };
};

/** Room on an empty disk: { files, bytes, clusterBytes }. A file takes whole clusters. */
export function floppyRoom(format) {
  const f = FLOPPY_FORMATS[format];
  if (!f) throw new Error(`Unknown floppy format ${format}`);
  const l = layout(f);
  return { files: f.rootEntries, bytes: l.clusters * l.clusterBytes, clusterBytes: l.clusterBytes };
}

/** Bytes the files take on a disk of this format. */
export function floppyUse(files, format) {
  const { clusterBytes } = floppyRoom(format);
  return files.reduce((n, file) => n + Math.ceil(file.bytes.length / clusterBytes) * clusterBytes, 0);
}

/** files: [{ name, bytes: Uint8Array, date? }] -> the whole image as a Uint8Array. Throws when they do not fit or two
 *  have the same name. */
export function buildFloppy(files, format = '1440', { oem = 'MIDIMSTR' } = {}) {
  const f = FLOPPY_FORMATS[format];
  const room = floppyRoom(format);
  const l = layout(f);
  const names = files.map((x) => dosName(x.name));
  const twice = names.find((n, i) => names.findIndex((m) => m.name === n.name) !== i);
  if (twice) throw new Error(`Two files are named ${twice.name}.`);
  if (files.length > room.files) throw new Error(`A ${f.label} disk holds at most ${room.files} files.`);
  const use = floppyUse(files, format);
  if (use > room.bytes) throw new Error(`The files need ${use} bytes; a ${f.label} disk has room for ${room.bytes}.`);

  const img = new Uint8Array(f.sectors * SECTOR);
  const dv = new DataView(img.buffer);
  img.set([0xeb, 0x1c, 0x90]);
  for (let i = 0; i < 8; i++) img[3 + i] = (oem.charCodeAt(i) || 32) & 0x7f;
  dv.setUint16(11, SECTOR, true); img[13] = f.perCluster; dv.setUint16(14, 1, true); img[16] = 2;
  dv.setUint16(17, f.rootEntries, true); dv.setUint16(19, f.sectors, true); img[21] = f.media;
  dv.setUint16(22, f.fatSectors, true); dv.setUint16(24, f.perTrack, true); dv.setUint16(26, 2, true);
  img[510] = 0x55; img[511] = 0xaa;

  const fat = new Uint8Array(f.fatSectors * SECTOR);
  const link = (n, v) => {
    const o = (n * 3) >> 1;
    if (n & 1) { fat[o] = (fat[o] & 0x0f) | ((v & 0x0f) << 4); fat[o + 1] = v >> 4; } else { fat[o] = v & 0xff; fat[o + 1] = (fat[o + 1] & 0xf0) | (v >> 8); }
  };
  link(0, 0xf00 | f.media); link(1, 0xfff);
  let next = 2;
  files.forEach((file, i) => {
    const at = l.rootStart * SECTOR + i * 32;
    for (let k = 0; k < 11; k++) img[at + k] = names[i].raw.charCodeAt(k);
    img[at + 11] = 0x20;
    const d = file.date || new Date();
    const year = Math.min(Math.max(d.getFullYear(), 1980), 2107);
    dv.setUint16(at + 22, (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), true);
    dv.setUint16(at + 24, ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(), true);
    const count = Math.ceil(file.bytes.length / l.clusterBytes);
    dv.setUint16(at + 26, count ? next : 0, true);
    dv.setUint32(at + 28, file.bytes.length, true);
    img.set(file.bytes, (l.dataStart + (next - 2) * f.perCluster) * SECTOR);
    for (let k = 0; k < count; k++) link(next + k, k === count - 1 ? 0xfff : next + k + 1);
    next += count;
  });
  img.set(fat, SECTOR); img.set(fat, (1 + f.fatSectors) * SECTOR);
  return img;
}
