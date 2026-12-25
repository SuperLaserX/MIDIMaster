// The Disk samples page of the Mirage: the wavesamples of a disk image as WAV files, and a disk image from them again
// (ensoniq-mirage-disk.js). All on the computer: nothing here goes over MIDI, and OS 3 has no messages for samples.
import { h, clear, toast, downloadBlob, pickFiles, shortNote, safeFileName } from '../../core/ui/dom.js';
import { noteName } from '../../core/music.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { PICK, khz } from '../../core/sample/keep.js';
import { writeWav } from '../../core/wav.js';
import { toHfe, badText } from '../../core/disk/hfe.js';
import { openDisk, toFiles, fromFiles, memoryOf, samplesOf, groups, numbers, SIDECAR, DISK, LAYOUT, FIRST_KEY } from './ensoniq-mirage-disk.js';

const LIMIT = 64 * 1024 * 1024, count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`, bare = (t) => t.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
const hex = (n) => n.toString(16).toUpperCase().padStart(2, '0'), num = (n) => n.toLocaleString('en');
/** What is open: { name, d (openDisk), own (the demo's), changed, made, ignored }. Kept while the unit's pages are open. */
const open = new WeakMap();
/** The demo's disk: two tones of our own. */
async function demoDisk() {
  const wav = (name, period) => ({ name, bytes: new Uint8Array(writeWav([Int16Array.from({ length: 12800 }, (_, i) => Math.round(12000 * Math.sin((2 * Math.PI * i) / period)))], 29412, { start: 2560, end: 10239 })) });
  return openDisk((await fromFiles([wav('Low tone.wav', 128), wav('Middle tone.wav', 64)])).bytes);
}

function view(root, g) {
  const now = () => open.get(g) ?? null, content = h('div.col'), buttons = h('div.row'); let busy = false;
  const run = (what, f) => async () => { if (busy) return; busy = true; draw(); try { await f(); } catch (e) { toast(`${what}: ${e.message}`, 'bad', 12000); } finally { busy = false; draw(); } };
  const read = async (f) => { if (f.size > LIMIT) throw new Error(`${f.name} is larger than 64 MB.`); return { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }; };

  const openImage = run('Open disk image', async () => { const [f] = await pickFiles('.img,.ima,.dsk,.bin,.hfe'); if (!f) return; const x = await read(f); open.set(g, { name: bare(f.name), d: openDisk(x.bytes) }); });
  const saveWav = run('Save samples as WAV', async () => {
    const x = now(), files = await toFiles(x.d, x.name), n = x.d.bad.length ? files.length : files.length - 1;
    downloadBlob(zipBytes(files), `${safeFileName(x.name)}-samples.zip`, 'application/zip'); toast(`Saved ${count(n, 'WAV file')} in one ZIP file. ${x.d.bad.length ? 'They do not make the same disk again: some of its sectors cannot be read.' : `Keep ${SIDECAR} with the WAV files: it makes the same disk again.`}`, 'good', 9000);
  });
  const make = run('Make disk from WAV files', async () => {
    const picked = []; for (const f of await pickFiles(PICK, true)) picked.push(await read(f)); if (!picked.length) return;
    const r = await fromFiles(picked); open.set(g, { ...r, d: openDisk(r.bytes) });
    toast(r.made.length ? `Made a new disk with ${count(r.made.length, 'file')}. Save the disk image to keep it.` : r.changed.length ? `Made "${r.name}" with ${count(r.changed.length, 'changed file')}. Save the disk image to keep it.` : `Made "${r.name}". It is the same as before.`, 'good', 8000);
  });
  const saveImage = run('Save disk image', async () => { const x = now(); downloadBlob(x.d.b, `${safeFileName(x.name)}.img`); });
  const saveHfe = run('Save HFE file', async () => { const x = now(); downloadBlob(toHfe(x.d.b, LAYOUT), `${safeFileName(x.name)}.hfe`); });
  const button = (label, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: off || busy, onclick: f }, label);

  const row = (m) => (same) => {
    const [x] = same, { v, loop } = samplesOf(m, x), top = [...new Set(same.map((y) => y.top))].map((n) => noteName(FIRST_KEY + n));
    return h('tr', h('td', numbers(same)), h('td', `${hex(x.start)}-${hex(x.end)}`), h('td', `${num(v.length)} bytes`), h('td', `${(v.length / x.rate).toFixed(2)} s`), h('td', `${khz(x.rate)} at ${noteName(x.note)}`), h('td', loop ? `${num(loop.start)} to ${num(loop.end)}` : '-'), h('td', top.join(', ')));
  };
  function sound(s, d) {
    if (!s.ok) return h('div', `${s.name}: `, h('span.muted', s.unread ? 'some of its sectors cannot be read.' : s.there ? 'its settings do not make sense. It stays as it is.' : 'not on this disk.'));
    const m = memoryOf(d.b, s.s), all = groups(s);
    return h('details', h('summary', `${s.name}: ${count(all.length, 'sample')}`),
      h('div.table-wrap', h('table.table', h('thead', h('tr', ...['Wavesample', 'Pages', 'Size', 'Length', 'Rate', 'Loop', 'Top key'].map((t) => h('th', t)))), h('tbody', all.map(row(m))))));
  }
  const list = (title, items) => h('details', { open: items.length < 9 }, h('summary', title), h('ul', items.map((t) => h('li', t))));
  function draw() {
    const x = now(), own = 'Not in the demo: the demo disk is made up', part = x?.d.bad.length ? 'Not possible: some sectors of this disk cannot be read' : null;
    clear(buttons).append(
      button('Open disk image', 'Open the raw image or the HFE file of a Mirage disk', openImage),
      button('Save samples as WAV', x?.own ? own : 'One WAV file for each wavesample, in a ZIP file. Wavesamples with the same pages and loop have one file.', saveWav, !x?.d.sounds.some((s) => s.ok) || x.own),
      button('Make disk from WAV files', 'Select the ZIP file of "Save samples as WAV" to make its disk again. Other WAV files make a new sound disk.', make),
      button('Save disk image', x?.own ? own : part ?? 'Save the open disk as a raw image', saveImage, !x || x.own || !!part),
      button('Save HFE file', x?.own ? own : part ?? 'Save the open disk for a floppy emulator', saveHfe, !x || x.own || !!part));
    clear(content); if (!x) { content.append(h('p.muted', 'No disk image is open.')); return; }
    const { d } = x; content.append(h('div.card-title', h('h2', x.name)), h('div', d.bad.some((y) => !y.at) ? 'The first sector cannot be read. It says what the Mirage starts from this disk.' : d.os ? `The Mirage starts from this disk with ${d.os}.` : 'A sound disk: the Mirage cannot start from it.'));
    if (x.changed?.length) content.append(list(`Changed: ${count(x.changed.length, 'file')}`, x.changed)); if (x.made?.length) content.append(list(`New: ${count(x.made.length, 'file')}`, x.made));
    if (d.bad.length) content.append(h('div', `${count(d.bad.length, 'sector')} of this disk cannot be read. Sounds in these sectors are not saved.${d.noList ? ' The list of the sounds is one of them. All sounds with settings that make sense are shown.' : ''}`), list('Sectors that cannot be read', badText(d.bad)));
    if (x.ignored?.length) content.append(h('div.small.muted', `Not used: ${x.ignored.slice(0, 6).join(', ')}${x.ignored.length > 6 ? ' ...' : ''}.`));
    content.append(...d.sounds.map((s) => sound(s, d)));
  }
  root.append(
    h('div.card.col', h('div.card-title', h('h2', 'Disk image')), buttons,
      shortNote(`This page works with files on the computer. It sends nothing to the unit. Edit the WAV files in any sample editor. Keep their names and folders. Unchanged files make the same disk again, byte for byte. A changed sound stays in the memory of its wavesample: a sound that is too long gets a lower sample rate. The loop comes from the WAV file and starts on a page of 256 samples, so a loop can move to a later place that sounds the same. All other settings are in ${SIDECAR}.`),
      shortNote('New disks: up to 3 WAV files are sounds 1 to 3, each over the whole keyboard. 4 to 48 files are placed side by side on the keys, 16 in a sound. With a different base note in each file, the notes set the key areas.'),
      shortNote(`An image has ${num(DISK)} bytes. A PC cannot read these floppy disks in a USB drive. Use a flux reader or a floppy emulator. This page opens raw images and HFE files of version 1. Copy a disk before you replace it. A new disk has no operating system: start the Mirage from another disk, change the disk, then click Load sound on the Sounds page.`)),
    h('div.card.col', content));
  draw(); if (g.demo && !now()) demoDisk().then((d) => { if (!now()) { open.set(g, { name: 'Demo disk', d, own: true }); draw(); } });
}
export const diskSamples = { key: 'disksamples', label: 'Disk samples', icon: '⇪', view };
