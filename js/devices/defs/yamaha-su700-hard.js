// Yamaha SU700: volumes on its SCSI hard disks. The file system is the one of the A series (yamaha-sfs.js) with clusters of 4096 bytes; a volume holds the same
// files as a floppy: SONGCONT.DAT, songs in the folder SUSQ, samples in SUSP. Proved with its own OS 1.03 in the emulator (docs/devices/yamaha-su700.md). No screens here.
import { openDisk, newDisk } from './yamaha-sfs.js';
import * as F from './yamaha-su700-files.js';
import * as W from './yamaha-su700-work.js';

const CLUSTER = 4096, SONGS = 'SUSQ', SAMPLES = 'SUSP', FOLDERS = [SONGS, SAMPLES], NEW = 'VOLUME00';
/** The sizes offered for a new hard disk, in MB. */
export const SIZES = [100, 250, 500, 1000];
export const volumeName = (s) => String(s ?? '').replace(/[^\x20-\x7e]/g, '').slice(0, 16).trim() || NEW;
const short = (name) => { const [, b, e] = /^(.*?)(\.[^.]*)?$/.exec(name); return b.trimEnd() + (e ?? '').trimEnd(); };
const place = (f) => { const [, base, ext] = /^(.*?)(\.[^.]*)?$/.exec(f.name), folder = ext === '.SSQ' ? SONGS : ext === '.SSP' ? SAMPLES : ''; return { folder, name: folder ? base.padEnd(8) + ext : f.name, bytes: f.bytes, stream: folder === SAMPLES }; };

/** The hard disk in an image, or null: { partitions, ... } of yamaha-sfs.js. */
export const open = (blob, name = blob.name) => openDisk(blob, name);
/** The volumes to choose from: [{ value, label }]. */
export async function choices(hd) {
  if (!hd.partitions.length) throw new Error(hd.bad.map(([n, w]) => `${n}: ${w}`).join(' ') || 'This hard disk has no partitions.');
  const o = []; for (const [i, p] of hd.partitions.entries()) for (const v of await p.volumes()) if ((await p.list(v.node)).some((e) => FOLDERS.includes(e.name) || e.name === F.LIST)) o.push({ value: `${i}:${v.node}`, label: hd.partitions.length > 1 ? `${v.name} (partition ${i + 1})` : v.name });
  if (!o.length) throw new Error('This hard disk has no volume of an SU700.'); return o;
}
/** One volume: { files (as on a floppy), bad: [text], hard: where it came from }. */
export async function read(hd, value, blob) {
  const [part, node] = value.split(':').map(Number), p = hd.partitions[part], { files, bad } = await p.files(node, true), volume = (await p.volumes()).find((v) => v.node === node).name;
  return { files: files.map((f) => ({ name: short(f.name), bytes: f.bytes })), bad: bad.map(([n, w]) => `${n}: ${w}`), hard: { blob, part, volume, free: p.free, writable: hd.writable, name: hd.name } };
}
/** Does the hard disk that is open hold a volume of this name? */
export const has = async (hard, name) => (await (await openDisk(hard.blob)).partitions[hard.part].volumes()).some((v) => v.name === name);
/** All songs as a volume, on the hard disk that is open (hard) or on a new one of so many MB. -> { blob, hard }. The opened image stays as it is. */
export async function save(ws, name, { hard = null, size = 0, file = `${name}.hda` } = {}) {
  const hd = await openDisk(hard ? hard.blob : newDisk(size * 1048576, ['SU700 HD'], { cluster: CLUSTER })), part = hard?.part ?? 0, p = hd.partitions[part];
  if (p.cluster !== CLUSTER) throw new Error('The SU700 does not take this hard disk: another unit has formatted it.');
  await p.putVolume(name, W.volumeFiles(ws).map(place), FOLDERS); await p.flush(); const blob = hd.source.toBlob();
  return { blob, hard: { blob, part, volume: name, free: p.free, writable: true, name: hard?.name ?? file } };
}
