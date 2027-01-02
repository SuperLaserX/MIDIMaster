// The Disk samples page of the DJ-70 and DJ-70 MkII: the samples of disk images as WAV files, and disk images from them again
// (roland-dj70-disk.js). All on the computer: nothing here goes over MIDI.
import { h, clear, toast, downloadBlob, pickFiles, shortNote, safeFileName } from '../../core/ui/dom.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { PICK, khz } from '../../core/sample/keep.js';
import { writeWav } from '../../core/wav.js';
import { toHfe } from '../../core/disk/hfe.js';
import * as DJ70_DISK from './roland-dj70-disk.js';
import * as DJ70 from './roland-dj70-data.js';

const LIMIT = 64 * 1024 * 1024, count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`, bare = (t) => t.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
const { SIDECAR, HD, DD, LAYOUTS } = DJ70_DISK;
/** The page of a unit. disk: diskKit of roland-dj70-disk.js, D: its records, load: where the unit loads a disk. */
export function diskPage({ disk = DJ70_DISK, D = DJ70, load = 'Disk, Load AB' } = {}) {
const { openDisks, toFiles, fromFiles } = disk, { nameOf, rateOf, loopOf, wordsOf, pointOf } = D;
/** What is open: { name, d (openDisks), own (the demo's), changed, made, ignored }. Kept while the unit's pages are open. */
const open = new WeakMap();
async function demoDisk() {
  const wav = (name, period, n) => ({ name, bytes: new Uint8Array(writeWav([Int16Array.from({ length: n }, (_, i) => Math.round(12000 * Math.sin((2 * Math.PI * i) / period)))], 44100, { start: 0, end: n - 1 })) });
  return openDisks((await fromFiles([wav('DEMO LO.wav', 200, 20000), wav('DEMO HI.wav', 50, 20000)])).disks);
}

function view(root, g) {
  const now = () => open.get(g) ?? null, content = h('div.col'), buttons = h('div.row'); let busy = false;
  const run = (what, f) => async () => { if (busy) return; busy = true; draw(); try { await f(); } catch (e) { toast(`${what}: ${e.message}`, 'bad', 12000); } finally { busy = false; draw(); } };
  const read = async (f) => { if (f.size > LIMIT) throw new Error(`${f.name} is larger than 64 MB.`); return { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }; }, many = async (pick) => { const l = []; for (const f of await pickFiles(pick, true)) l.push(await read(f)); return l; };

  const openImage = run('Open disk images', async () => { const l = await many('.img,.ima,.dsk,.bin,.hfe'); if (l.length) open.set(g, { name: bare(l[0].name), d: openDisks(l.map((x) => x.bytes)) }); });
  const saveWav = run('Save samples as WAV', async () => { const x = now(), files = await toFiles(x.d, x.name); downloadBlob(zipBytes(files), `${safeFileName(x.name)}-samples.zip`, 'application/zip'); toast(`Saved ${count(files.length - 1, 'sample')} as WAV in one ZIP file. Keep ${SIDECAR} with the WAV files: it makes the same disk again.`, 'good', 9000); });
  const make = (size) => run('Make disk from WAV files', async () => {
    const picked = await many(PICK); if (!picked.length) return; const r = await fromFiles(picked, { size }); open.set(g, { ...r, d: openDisks(r.disks) });
    toast(r.made.length ? `Made a new volume with ${count(r.made.length, 'sample')} on ${count(r.disks.length, 'disk')}. Save the disk image to keep it.` : r.changed.length ? `Made "${r.name}" with ${count(r.changed.length, 'changed sound')}. Save the disk image to keep it.` : `Made "${r.name}". It is the same as before.`, 'good', 8000);
  });
  const files = (x, ext, f) => { const l = x.d.disks.map((b, i) => ({ name: `${safeFileName(x.name)}${x.d.disks.length > 1 ? ` disk ${i + 1}` : ''}.${ext}`, bytes: f(b) })); if (l.length === 1) downloadBlob(l[0].bytes, l[0].name); else downloadBlob(zipBytes(l), `${safeFileName(x.name)}-disks.zip`, 'application/zip'); };
  const saveImage = run('Save disk image', async () => files(now(), 'img', (b) => b)), saveHfe = run('Save HFE file', async () => files(now(), 'hfe', (b) => toHfe(b, LAYOUTS[b.length])));
  const button = (label, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: off || busy, onclick: f }, label);

  const row = (s) => { const l = loopOf(s.d); return h('tr', h('td', String(s.i + 1)), h('td', nameOf(s.d)), h('td', `${wordsOf(s.d).toLocaleString('en')} words`), h('td', `${(pointOf(s.d, 'end') / rateOf(s.d)).toFixed(2)} s`), h('td', khz(rateOf(s.d))), h('td', l ? `${l.start.toLocaleString('en')} to ${l.end.toLocaleString('en')}` : '-')); };
  const list = (title, items) => h('details', { open: items.length < 9 }, h('summary', title), h('ul', items.map((t) => h('li', t))));
  function draw() {
    const x = now(), own = 'Not in the demo: the demo disk is made up';
    clear(buttons).append(
      button('Open disk images', 'Open the raw image or the HFE file of a disk. Select all disks of a volume together', openImage), button('Save samples as WAV', x?.own ? own : 'One WAV file for each sample, in a ZIP file', saveWav, !x?.d.samples.some((s) => s.there) || x.own),
      button('Make disk from WAV files', 'Select the ZIP file of "Save samples as WAV" to make its disk again. Other WAV files make a new volume, with a patch for each file', make(HD)), button('Make 720 KB disk', 'The same for 2DD disks', make(DD)),
      button('Save disk image', x?.own ? own : 'Save the open disks as raw images', saveImage, !x || x.own), button('Save HFE file', x?.own ? own : 'Save the open disks for a floppy emulator', saveHfe, !x || x.own));
    clear(content); if (!x) { content.append(h('p.muted', 'No disk image is open.')); return; }
    const { d } = x; content.append(h('div.card-title', h('h2', x.name)), h('div', `Volume "${d.name}" on ${count(d.disks.length, 'disk')}: ${count(d.perfs.length, 'performance')}, ${count(d.patches.length, 'patch', 'patches')}, ${count(d.partials.length, 'partial')}, ${count(d.samples.length, 'sample')}${d.song === null ? '' : ', and the phrases of a MkII'}.`));
    if (x.changed?.length) content.append(list(`Changed: ${count(x.changed.length, 'sound')}`, x.changed)); if (x.made?.length) content.append(list(`New: ${count(x.made.length, 'sample')}`, x.made)); if (x.ignored?.length) content.append(h('div.small.muted', `Not used: ${x.ignored.slice(0, 6).join(', ')}${x.ignored.length > 6 ? ' ...' : ''}.`));
    if (d.samples.length) content.append(h('div.table-wrap', h('table.table', h('thead', h('tr', ...['No.', 'Sample', 'Size', 'Length', 'Rate', 'Loop'].map((t) => h('th', t)))), h('tbody', d.samples.map(row)))));
  }
  root.append(
    h('div.card.col', h('div.card-title', h('h2', 'Disk image')), buttons,
      shortNote(`This page works with files on the computer. It sends nothing to the unit. Edit the WAV files in any sample editor and keep their names. Unchanged files make the same disk again, byte for byte. All other settings stay as they are, in ${SIDECAR}.`),
      shortNote(`The disks are PC disks: a USB floppy drive can read and write them with a program for raw images. A new volume has a patch for each sound; performance 1 plays the first 16 on MIDI channels 1 to 16. Load it with ${load}.`)),
    h('div.card.col', content));
  draw(); if (g.demo && !now()) demoDisk().then((d) => { if (!now()) { open.set(g, { name: 'Demo disk', d, own: true }); draw(); } });
}
return { key: 'disksamples', label: 'Disk samples', icon: '⇪', view };
}
export const diskSamples = diskPage();
