// The Disk samples page of the DSM-1: the multisounds of a disk image as WAV files, and a disk image from them again
// (korg-dsm1-disk.js). All on the computer: nothing here goes over MIDI (samples over MIDI: korg-dsm1-wav.js).
import { h, clear, toast, downloadBlob, pickFiles, shortNote, safeFileName } from '../../core/ui/dom.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { PICK, khz } from '../../core/sample/keep.js';
import { writeWav } from '../../core/wav.js';
import { toHfe, badText } from '../../core/disk/hfe.js';
import { openDisk, toFiles, fromFiles, WORK, SIDECAR, DISK, LAYOUT } from './korg-dsm1-disk.js';

const LIMIT = 64 * 1024 * 1024, count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`, bare = (t) => t.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
/** What is open: { name, d (openDisk), own (the demo's), changed, made, ignored }. Kept while the unit's pages are open. */
const open = new WeakMap();
/** The demo's disk: two tones of our own. */
async function demoDisk() {
  const wav = (name, period, n) => ({ name, bytes: new Uint8Array(writeWav([Int16Array.from({ length: n }, (_, i) => Math.round(12000 * Math.sin((2 * Math.PI * i) / period)))], 32000, { start: 0, end: n - 1 })) });
  return openDisk((await fromFiles([wav('DEMO LO.wav', 160, 16000), wav('DEMO HI.wav', 40, 16000)])).bytes);
}

function view(root, g) {
  const now = () => open.get(g) ?? null, content = h('div.col'), buttons = h('div.row'); let busy = false;
  const run = (what, f) => async () => { if (busy) return; busy = true; draw(); try { await f(); } catch (e) { toast(`${what}: ${e.message}`, 'bad', 12000); } finally { busy = false; draw(); } };
  const read = async (f) => { if (f.size > LIMIT) throw new Error(`${f.name} is larger than 64 MB.`); return { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }; };

  const openImage = run('Open disk image', async () => { const [f] = await pickFiles('.img,.ima,.dsk,.bin,.hfe'); if (!f) return; const x = await read(f); open.set(g, { name: bare(f.name), d: openDisk(x.bytes) }); });
  const saveWav = run('Save samples as WAV', async () => {
    const x = now(), files = await toFiles(x.d, x.name), n = x.d.bad.length ? files.length : files.length - 1; if (!n) { toast('The disk has no multisounds.', 'warn', 6000); return; }
    downloadBlob(zipBytes(files), `${safeFileName(x.name)}-samples.zip`, 'application/zip'); toast(`Saved ${count(n, 'sound')} as WAV in one ZIP file. ${x.d.bad.length ? 'They do not make the same disk again: some of its sectors cannot be read.' : `Keep ${SIDECAR} with the WAV files: it makes the same disk again.`}`, 'good', 9000);
  });
  const make = run('Make disk from WAV files', async () => {
    const picked = []; for (const f of await pickFiles(PICK, true)) picked.push(await read(f)); if (!picked.length) return;
    const r = await fromFiles(picked); open.set(g, { ...r, d: openDisk(r.bytes) });
    toast(r.made.length ? `Made a new disk with ${count(r.made.length, 'multisound')}. Save the disk image to keep it.` : r.changed.length ? `Made "${r.name}" with ${count(r.changed.length, 'changed sound')}. Save the disk image to keep it.` : `Made "${r.name}". It is the same as before.`, 'good', 8000);
  });
  const saveImage = run('Save disk image', async () => { const x = now(); downloadBlob(x.d.b, `${safeFileName(x.name)}.img`); });
  const saveHfe = run('Save HFE file', async () => { const x = now(); downloadBlob(toHfe(x.d.b, LAYOUT), `${safeFileName(x.name)}.hfe`); });
  const button = (label, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: off || busy, onclick: f }, label);

  const row = (s) => h('tr', h('td', String(s.i + 1)), h('td', `${s.size.toLocaleString('en')} words`), h('td', `${(s.size / s.rate).toFixed(2)} s`), h('td', khz(s.rate)), h('td', s.loop ? `${s.loop.start.toLocaleString('en')} to ${s.loop.end.toLocaleString('en')}` : '-'));
  function multisound(set) {
    const title = `${set.id ? '' : `B${set.bank + 1}-MS${set.slot + 1}: `}${set.name || '-'}`;
    if (!set.sounds) return h('div', `${title}: `, h('span.muted', set.unread ? 'some of its sectors cannot be read.' : 'its settings do not agree with its length. It stays as it is.'));
    return h('details', h('summary', `${title}: ${count(set.sounds.length, 'sound')}, ${set.words.toLocaleString('en')} words`),
      h('div.table-wrap', h('table.table', h('thead', h('tr', ...['Sound', 'Size', 'Length', 'Rate', 'Loop'].map((t) => h('th', t)))), h('tbody', set.sounds.map(row)))));
  }
  const list = (title, items) => h('details', { open: items.length < 9 }, h('summary', title), h('ul', items.map((t) => h('li', t))));
  function draw() {
    const x = now(), own = 'Not in the demo: the demo disk is made up', part = x?.d.bad.length ? 'Not possible: some sectors of this disk cannot be read' : null;
    clear(buttons).append(
      button('Open disk image', 'Open the raw image or the HFE file of a 1.6 MB disk of the DSM-1', openImage),
      button('Save samples as WAV', x?.own ? own : 'One WAV file for each sound, in a ZIP file', saveWav, !x?.d.sets.some((s) => s.sounds) || x.own),
      button('Make disk from WAV files', `Select the ZIP file of "Save samples as WAV" to make its disk again. Other WAV files make a new WORK disk, with a multisound for each file.`, make),
      button('Save disk image', x?.own ? own : part ?? 'Save the open disk as a raw image', saveImage, !x || x.own || !!part),
      button('Save HFE file', x?.own ? own : part ?? 'Save the open disk for a floppy emulator', saveHfe, !x || x.own || !!part));
    clear(content); if (!x) { content.append(h('p.muted', 'No disk image is open.')); return; }
    const { d } = x; content.append(h('div.card-title', h('h2', x.name)), h('div', `${d.kind === WORK ? `WORK disk, ${d.free.toLocaleString('en')} KB free` : 'PERFORM disk'}. ${d.empty ? 'No SYSTEM is saved on it.' : `${count(d.sets.length, 'multisound')}.`}`));
    if (x.changed?.length) content.append(list(`Changed: ${count(x.changed.length, 'sound')}`, x.changed)); if (x.made?.length) content.append(list(`New: ${count(x.made.length, 'multisound')}`, x.made));
    if (d.bad.length) content.append(h('div', `${count(d.bad.length, 'sector')} of this disk cannot be read. Multisounds in these sectors are not saved.`), list('Sectors that cannot be read', badText(d.bad)));
    if (x.ignored?.length) content.append(h('div.small.muted', `Not used: ${x.ignored.slice(0, 6).join(', ')}${x.ignored.length > 6 ? ' ...' : ''}.`));
    content.append(...d.sets.map(multisound)); if (d.others.length) content.append(h('div.small.muted', `Other files on the disk: ${d.others.slice(0, 12).join(', ')}${d.others.length > 12 ? ` and ${d.others.length - 12} more` : ''}. They stay as they are.`));
  }
  root.append(
    h('div.card.col', h('div.card-title', h('h2', 'Disk image')), buttons,
      shortNote(`This page works with files on the computer. It sends nothing to the unit. Edit the WAV files in any sample editor and keep their names. Unchanged files make the same disk again, byte for byte. The loop comes from the WAV file. All other settings stay as they are on the disk, in ${SIDECAR}.`),
      shortNote(`An image has ${DISK.toLocaleString('en')} bytes. A PC cannot read these floppy disks in a USB drive. Use a flux reader or a floppy emulator. This page opens raw images and HFE files of version 1. Copy a disk before you replace it. Load multisounds from a WORK disk with EDIT SYSTEM, page F5. Page F01 of MAKE/REMAKE M.SND clears the bank first.`)),
    h('div.card.col', content));
  draw(); if (g.demo && !now()) demoDisk().then((d) => { if (!now()) { open.set(g, { name: 'Demo disk', d, own: true }); draw(); } });
}
export const diskSamples = { key: 'disksamples', label: 'Disk samples', icon: '⇪', view };
