// The Disk samples page of the EPS, EPS-M, EPS-16 PLUS and ASR-10: the wavesamples of a disk image as WAV files, and a disk image from
// them again (ensoniq-samples.js). All on the computer: nothing here goes over MIDI. docs/devices/samples-as-wav.md.
import { h, clear, toast, downloadBlob, pickFiles, shortNote, safeFileName } from '../../core/ui/dom.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { emptyDisk, kindText, KIND } from '../../core/disk/ensoniq.js';
import { PICK, khz } from '../../core/sample/keep.js';
import { openDisk, toFiles, fromFiles, makeInstrument, rateOf, SIDECAR } from './ensoniq-samples.js';

export const LIMIT = 64 * 1024 * 1024;
const IMAGES = '.img,.ede,.eda,.efe,.efa,.hda,.iso,.bin', HIGH = 3200; // blocks of a 1.6 MB floppy
const count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const LOOP = { 2: 'forward', 3: 'both ways', 4: 'and release' };
const bare = (t) => t.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');

/** The demo's disk: one instrument with two sounds of our own. */
function demoDisk({ P, T }) {
  const d = emptyDisk(), wave = (name, f, root) => {
    const n = 4000, x = T.initWave(name), spots = { end: n - 1, loopStart: 1000, loopEnd: 3000 }; P.setSpot(x, 'start', 0); for (const k of Object.keys(spots)) P.setSpot(x, k, spots[k]); x[0xe4] = 2; x[0x106] = 21; x[0xa0] = root;
    return { block: x, samples: Int16Array.from({ length: n }, (_, i) => Math.round(12000 * Math.sin(2 * Math.PI * f * i))) };
  };
  d.add(KIND.INSTRUMENT, 'DEMO TONES', makeInstrument(T.initInstrument('DEMO TONES'), [P.setMap(T.initLayer('LAYER 1'), [[43, 1], [87, 2]])], [wave('TONE LOW', 1 / 100, 48), wave('TONE HIGH', 1 / 50, 72)])); return d.b;
}
/** What is open: { name, d (openDisk), own (the demo's), made (changes, for a disk made here) }. Kept while the unit's pages are open. */
const open = new WeakMap();

export function diskSamples({ name, P, T, floppy = 1600 }) {
  function view(root, g) {
    const now = () => open.get(g) ?? null, content = h('div.col'), buttons = h('div.row'); let busy = false;
    if (g.demo && !now()) open.set(g, { name: 'Demo disk', d: openDisk(demoDisk({ P, T })), own: true });
    const run = (what, f) => async () => { if (busy) return; busy = true; draw(); try { await f(); } catch (e) { toast(`${what}: ${e.message}`, 'bad', 12000); } finally { busy = false; draw(); } };
    const read = async (f) => { if (f.size > LIMIT) throw new Error(`${f.name} is larger than 64 MB.`); return { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }; };
    const show = (x) => { open.set(g, x); };

    const openImage = run('Open disk image', async () => {
      const [f] = await pickFiles(IMAGES); if (!f) return; const x = await read(f), d = openDisk(x.bytes); show({ name: bare(f.name), d, raw: d.disk ? null : x.bytes });
    });
    const saveWav = run('Save samples as WAV', async () => {
      const x = now(), files = await toFiles(x.d, x.name), n = files.length - 1; if (!n) { toast('The disk has no instruments with samples.', 'warn', 6000); return; }
      downloadBlob(zipBytes(files), `${safeFileName(x.name)}-samples.zip`, 'application/zip'); toast(`Saved ${count(n, 'sample')} as WAV in one ZIP file. Keep ${SIDECAR} with the WAV files: it makes the same disk again.`, 'good', 9000);
    });
    const make = run('Make disk from WAV files', async () => {
      const files = await pickFiles(PICK, true); if (!files.length) return; const picked = []; for (const f of files) picked.push(await read(f));
      const r = await fromFiles(picked); if (!r) return; show({ name: r.name, d: openDisk(r.bytes), raw: r.kind === 'file' ? r.bytes : null, made: r.changed, ignored: r.ignored });
      toast(r.changed.length ? `Made "${r.name}" with ${count(r.changed.length, 'changed sample')}. Save the disk image to keep it.` : `Made "${r.name}". It is the same as before.`, 'good', 8000);
    });
    const saveImage = run('Save disk image', async () => {
      const x = now(); if (x.d.disk) downloadBlob(x.d.disk.b, `${safeFileName(x.name)}.img`); else downloadBlob(x.raw, `${safeFileName(x.name)}.${x.raw[2] === 0x41 ? 'efa' : 'efe'}`);
    });
    const button = (label, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: off || busy, onclick: f }, label);

    function waveRow(w, all) {
      const from = w.source ? all.find((x) => x.n === w.source) : null, n = w.frames || from?.frames || 0, rate = rateOf(w.rate);
      return h('tr', h('td', String(w.n)), h('td', w.name || '-'), h('td', from ? `plays wavesample ${w.source}` : `${n.toLocaleString('en')} samples`), h('td', n ? `${(n / rate).toFixed(2)} s` : '-'), h('td', khz(rate)), h('td', P.keyName(w.root)), h('td', LOOP[w.mode] ?? '-'));
    }
    function instrument(f) {
      const place = [...f.folders, f.name].join(' / '); if (!f.waves) return h('div', `${place}: `, h('span.muted', 'not a complete instrument. Its other part is on another disk.'));
      return h('details', h('summary', `${place}: ${count(f.waves.filter((w) => w.own).length, 'sample')}, ${count(f.waves.length, 'wavesample')}, ${Math.round(f.blocks / 2)} KB`),
        h('div.table-wrap', h('table.table', h('thead', h('tr', ...['Number', 'Wavesample', 'Sound', 'Length', 'Rate', 'Root key', 'Loop'].map((t) => h('th', t)))), h('tbody', f.waves.map((w) => waveRow(w, f.waves))))));
    }
    function draw() {
      const x = now(), inst = x?.d.files.filter((f) => f.kind === KIND.INSTRUMENT) ?? [], rest = x?.d.files.filter((f) => ![KIND.INSTRUMENT, KIND.FOLDER, KIND.PARENT].includes(f.kind)) ?? [], sounds = inst.some((f) => f.waves?.some((w) => w.frames));
      const own = 'Not in the demo: the demo disk is made up';
      clear(buttons).append(
        button('Open disk image', 'Open a disk image or a single instrument file: .img, .ede, .eda, .efe or .efa', openImage),
        button('Save samples as WAV', x?.own ? own : 'One WAV file for each sample, in a ZIP file', saveWav, !sounds || x.own),
        button('Make disk from WAV files', `Select the ZIP file of "Save samples as WAV", or its WAV files and ${SIDECAR}`, make),
        button('Save disk image', x?.own ? own : 'Save the open disk as an image file', saveImage, !x || x.own));
      clear(content); if (!x) { content.append(h('p.muted', 'No disk image is open.')); return; }
      const free = x.d.disk ? `, ${Math.round(x.d.disk.free / 2)} KB free` : ''; content.append(h('div.card-title', h('h2', x.name)), h('div', `${x.d.disk ? `${Math.round(x.d.disk.blocks / 2)} KB` : 'One instrument file'}${free}. ${count(inst.length, 'instrument')}.`));
      if (x.d.disk && x.d.disk.blocks === HIGH && floppy < HIGH) content.append(h('div.notice.warn', `This is a 1.6 MB disk. The ${name} reads only 800 KB disks.`));
      if (x.made?.length) content.append(h('details', { open: x.made.length < 9 }, h('summary', `Changed: ${count(x.made.length, 'sample')}`), h('ul', x.made.map((t) => h('li', t)))));
      if (x.ignored?.length) content.append(h('div.small.muted', `Not used: ${x.ignored.slice(0, 6).join(', ')}${x.ignored.length > 6 ? ' ...' : ''}.`));
      content.append(...inst.map(instrument)); if (rest.length) content.append(h('div.small.muted', `Other files on the disk: ${rest.slice(0, 12).map((f) => `${f.name} (${kindText(f.kind)})`).join(', ')}${rest.length > 12 ? ` and ${rest.length - 12} more` : ''}. They stay as they are.`));
    }
    root.append(
      h('div.card.col', h('div.card-title', h('h2', 'Disk image')), buttons,
        shortNote(`This page works with files on the computer. It sends nothing to the unit. Edit the WAV files in any sample editor and keep their names. Unchanged files make the same disk again, byte for byte. The loop and the root key come from the WAV file. All other settings stay as they are on the disk, in ${SIDECAR}.`),
        shortNote(`A PC cannot read the unit's floppy disks. Use the image files of a floppy emulator or of a drive for SCSI cards, or images made with a flux reader. The ${name} reads disks of 800 KB${floppy === HIGH ? ' and 1.6 MB' : ''}. Copy a disk before you replace it.`)),
      h('div.card.col', content));
    draw();
  }
  return { key: 'disksamples', label: 'Disk samples', icon: '⇪', view };
}
