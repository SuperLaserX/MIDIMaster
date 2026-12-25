// The Disk samples page of the S-550: disk images as WAV files and back, their patches and tones in the editor, and a block of the unit
// read as a disk or filled from one (roland-s550-disk.js). The unit's own disk drive is never used from here.
import { h, clear, toast, downloadBlob, pickFiles, shortNote, safeFileName, formDialog } from '../../core/ui/dom.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { PICK, khz, wordsText } from '../../core/sample/keep.js';
import { badText } from '../../core/disk/hfe.js';
import { writeWav } from '../../core/wav.js';
import { startTransfer } from '../generic/dumpjob.js';
import * as K from './roland-s550-disk.js';
import * as D from './roland-s550-data.js';
import { readWords, writeWords, timeText } from './roland-s550-wav.js';

const LIMIT = 64 * 1024 * 1024, count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`, bare = (t) => t.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, ''), READ = 0.00107, SEND = 0.00086;
/** What is open: { name, d (openDisk), own (the demo's), edited, changed, made, ignored }. Kept while the unit's pages are open. */
const open = new WeakMap();
async function demoDisk() { const wav = (name, period, n) => ({ name, bytes: new Uint8Array(writeWav([Int16Array.from({ length: n }, (_, i) => Math.round(12000 * Math.sin((2 * Math.PI * i) / period)))], 30000, { start: 0, end: n - 1 })) }); return (await K.newDisk([wav('LOW.wav', 200, 20000), wav('HIGH.wav', 50, 20000)], [], () => true, 'DEMO DISK')).d; }

// ------------------------------------------------------------------ a block of the unit, over MIDI
const need = (tones) => K.usedSegments(tones).length * D.SEGMENT;
/** The patches, tones and sound of block 0 or 1 as a disk image, or null when it was stopped. */
export async function readBlock(U, api, block) {
  const { R, devOf } = U, G = D.REGION, play = await R.object(api, 'play', 0), p = await R.read(api, block * 16 * D.PATCH, 16 * D.PATCH), t = await R.read(api, G.tone.at + block * 32 * D.TONE, 32 * D.TONE), cut = (b, n) => Array.from({ length: b.length / n }, (_, i) => b.slice(i * n, i * n + n)), tones = cut(t, D.TONE), b = K.blockDisk(block, { play, patches: cut(p, D.PATCH), tones });
  const segs = K.usedSegments(tones), total = segs.length * D.SEGMENT; let out = null; if (!total) return b;
  await startTransfer(api.g, { title: `Reading block ${block ? 'II' : 'I'}`, direction: 'read', stopped: 'Stopped. Nothing was kept.', done: () => null, run: async (io) => { let n = 0; for (const [bank, top] of segs) { const w = await readWords(io, devOf(api.g.ctx), (2 * block + bank) * D.BANK + top * D.SEGMENT, D.SEGMENT, { silent: R.silent(api.g), say: (k) => io.progress(n + k, total, `${wordsText(n + k)} of ${wordsText(total)} words`) }); K.putWords(b, bank, top, w); n += D.SEGMENT; } out = b; return true; } });
  return out;
}
/** A disk image into block 0 or 1: its sound first, then its tones, patches and label. true when all went. */
export async function sendBlock(U, api, block, image) {
  const { R, devOf, objectMsgs, putMsgs, stateOf } = U, tones = K.tonesOf(image), segs = K.usedSegments(tones), total = segs.length * D.SEGMENT, dev = devOf(api.g.ctx), send = async (l) => { for (const m of l) await api.g.client.send(m); };
  let ok = !total; if (total) await startTransfer(api.g, { title: `Sending block ${block ? 'II' : 'I'}`, direction: 'send', stopped: `Stopped. Block ${block ? 'II' : 'I'} holds parts of both sounds now. Send again, or load a disk on the unit.`, done: () => null, run: async (io) => { let n = 0; for (const [bank, top] of segs) { await writeWords(io, dev, (2 * block + bank) * D.BANK + top * D.SEGMENT, K.wordsAt(image, bank, top, D.SEGMENT), { silent: R.silent(api.g), say: (k) => io.progress(n + k, total, `${wordsText(n + k)} of ${wordsText(total)} words`) }); n += D.SEGMENT; } ok = true; return true; } });
  if (!ok) return false; const held = stateOf(api.g).held; delete held.tone; delete held.patch; stateOf(api.g).wave = null;
  for (let i = 0; i < 32; i++) { const d = K.toneToBlock(tones[i], block); await send(objectMsgs(dev, 'tone', 32 * block + i, d)); api.g.setSlotName?.('tone', block, i, D.nameOf('tone', d)); }
  for (let i = 0; i < 16; i++) { const d = K.patchToBlock(K.patchOf(image, i), block); await send(objectMsgs(dev, 'patch', 16 * block + i, d)); api.g.setSlotName?.('patch', block, i, D.nameOf('patch', d)); }
  await send(putMsgs(dev, D.REGION.play.at + (block ? D.BLOCK2 : 0) + D.F.label, image.slice(K.AT.func + D.F.label, K.AT.func + D.F.label + D.LABEL)));
  const t = await R.read(api, D.REGION.tone.at + block * 32 * D.TONE, 32 * D.TONE), p = await R.read(api, block * 16 * D.PATCH, 16 * D.PATCH); if (!tones.every((d, i) => U.same(K.toneToBlock(d, block), t.slice(i * D.TONE, (i + 1) * D.TONE))) || !Array.from({ length: 16 }, (_, i) => i).every((i) => U.same(K.patchToBlock(K.patchOf(image, i), block), p.slice(i * D.PATCH, (i + 1) * D.PATCH)))) throw new Error('The patches and tones were read back different. Send it again.');
  return true;
}

export function diskSamples(U) {
  const { model, cur } = U;
  function view(root, g) {
    const now = () => open.get(g) ?? null, content = h('div.col'), buttons = h('div.row'), api = { g, ctx: g.ctx }; let busy = false;
    const run = (what, f) => async () => { if (busy) return; busy = true; draw(); try { await f(); } catch (e) { toast(`${what}: ${e.message}`, 'bad', 12000); } finally { busy = false; g.setBusy?.(0); draw(); } };
    const many = async (pick, multiple = true) => { const l = []; for (const f of await pickFiles(pick, multiple)) { if (f.size > LIMIT) throw new Error(`${f.name} is larger than 64 MB.`); l.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); } return l; };
    const openImage = run('Open disk image', async () => { const [f] = await many('.img,.ima,.dsk,.bin,.out,.hfe', false); if (f) open.set(g, { name: bare(f.name), d: K.openDisk(f.bytes) }); });
    const saveWav = run('Save samples as WAV', async () => { const x = now(), files = await K.toFiles(x.d, x.name); downloadBlob(zipBytes(files), `${safeFileName(x.name)}-samples.zip`, 'application/zip'); toast(`Saved ${count(files.length - 1, 'sample')} as WAV in one ZIP file. Keep ${K.SIDECAR} with the WAV files: it makes the same disk again.`, 'good', 9000); });
    const make = run('Make disk from WAV files', async () => { const picked = await many(PICK); if (!picked.length) return; const r = await K.fromFiles(picked); open.set(g, r); toast(r.made.length ? `Made a new disk with ${count(r.made.length, 'sample')}. Save it to keep it.` : r.changed.length ? `Made "${r.name}" with ${count(r.changed.length, 'changed sound')}. Save it to keep it.` : `Made "${r.name}". It is the same as before.`, 'good', 8000); });
    const saveAs = run('Save disk image', async () => {
      const x = now(), f = await formDialog('Save disk image', [{ key: 'as', label: 'For', type: 'select', value: x.d.kind, options: [{ value: 'S-550', label: 'S-550' }, { value: 'S-50', label: 'S-50 (patches 1 to 8)' }] }, { key: 'form', label: 'File', type: 'select', value: 'img', options: [{ value: 'img', label: 'Raw image (IMG)' }, { value: 'hfe', label: 'Floppy emulator (HFE)' }] }], 'Save', x.d.system ? null : 'This disk has no system: the unit loads it, but cannot start from it.'); if (!f) return;
      const b = f.as === 'S-50' ? K.to50(x.d.image, x.d.was) : x.d.image; downloadBlob(f.form === 'hfe' ? K.hfeOf(b) : b, `${safeFileName(x.name)}${f.as === x.d.kind ? '' : `-${f.as}`}.${f.form}`); toast('Saved as a new file. The file that was opened is not changed.', 'good');
    });
    const blocks = [{ value: '0', label: 'Block I' }, { value: '1', label: 'Block II' }];
    const fromUnit = run('Read a block', async () => {
      const f = await formDialog('Read a block from the unit', [{ key: 'block', label: 'Block', type: 'select', value: '0', options: blocks }], 'Read', `Its patches, tones and samples become a disk image here. A full block takes ${timeText(36 * D.SEGMENT, READ)}.`); if (!f) return; const b = await readBlock(U, api, Number(f.block)); if (b) { open.set(g, { name: `${model} block ${f.block === '1' ? 'II' : 'I'}`, d: K.openDisk(b), edited: true }); toast('The block is open here. Save it as a disk image or as WAV files.', 'good', 8000); }
    });
    const toUnit = run('Send to a block', async () => {
      const x = now(), words = need(K.tonesOf(x.d.image)), f = await formDialog('Send to a block of the unit', [{ key: 'block', label: 'Block', type: 'select', value: '0', options: blocks }, { key: 'keep', label: 'Before', type: 'select', value: 'yes', options: [{ value: 'yes', label: 'Save the block as a disk image' }, { value: 'no', label: 'Do not save it' }] }], 'Send', `This replaces all 16 patches, 32 tones and samples of the block. It takes ${timeText(words, SEND)}, and as long as the block needs to save it before. Its play and MIDI settings stay.`); if (!f) return; const block = Number(f.block);
      if (f.keep === 'yes') { const b = await readBlock(U, api, block); if (!b) return; downloadBlob(b, `${safeFileName(`${model} block ${block ? 'II' : 'I'} before`)}.img`); }
      if (await sendBlock(U, api, block, x.d.image)) toast(`"${x.name}" is in block ${block ? 'II' : 'I'} of the ${model}. Save it to disk on the unit to keep it.`, 'good', 9000);
    });
    // ---------------------------------------------- patches and tones: to the editor's pages and back
    const toEditor = (key, i) => run('Edit', async () => { const x = now(); g.setObjectData(key, key === 'patch' ? K.patchToBlock(K.patchOf(x.d.image, i), 0) : K.toneOfDisk(x.d.image, i), { unsent: true }); toast(`${key === 'patch' ? 'Patch' : 'Tone'} ${D.numberOf(key, i)} of the disk is on the page ${key === 'patch' ? 'Patch' : 'Tone'}. Come back here and select Put back when it is ready.`, 'good', 9000); });
    const back = (key, i) => run('Put back', async () => { const x = now(), d = g.objectData?.[key]; if (!d) throw new Error(`The page ${key === 'patch' ? 'Patch' : 'Tone'} is empty.`); if (key === 'patch') K.putPatch(x.d.image, i, d); else { const there = K.toneOfDisk(x.d.image, i); K.putTone(x.d.image, i, D.isEmpty(there) ? there : D.keepSample(d, there)); } x.edited = true; toast(`${key === 'patch' ? 'Patch' : 'Tone'} ${D.numberOf(key, i)} of the disk holds the ${key} of the editor now. Save the disk image to keep it.`, 'good', 8000); });
    const button = (label, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: off || busy, onclick: f }, label), small = (key, i) => h('td', h('div.row', button('Edit', `Show it on the page ${key === 'patch' ? 'Patch' : 'Tone'}`, toEditor(key, i)), button('Put back', key === 'patch' ? 'The patch on the page Patch replaces this one' : 'The settings on the page Tone replace these; the sample stays', back(key, i))));
    const table = (heads, rows) => h('div.table-wrap', h('table.table', h('thead', h('tr', ...heads.map((t) => h('th', t)))), h('tbody', rows))), list = (title, items) => h('details', { open: items.length < 9 }, h('summary', title), h('ul', items.map((t) => h('li', t))));
    const toneRow = (x, { i, d }) => { const l = D.loopOf(d), sub = D.isSub(d); return h('tr', h('td', D.numberOf('tone', i)), h('td', D.nameOf('tone', d)), h('td', sub ? `sub tone of ${D.numberOf('tone', D.sourceOf(d))}` : `${D.wordsOf(d).toLocaleString('en')} words`), h('td', `${((D.w24(d, D.POINTS.end) + 1 - D.w24(d, D.POINTS.start)) / D.rateOf(d)).toFixed(2)} s`), h('td', khz(D.rateOf(d))), h('td', l ? `${l.start.toLocaleString('en')} to ${l.end.toLocaleString('en')}` : '-'), small('tone', i)); };
    function draw() {
      const x = now(), own = 'Not in the demo: the demo disk is made up';
      clear(buttons).append(
        button('Open disk image', 'Open the raw image or the HFE file of an S-550 or S-50 disk', openImage), button('Save samples as WAV', x?.own ? own : 'One WAV file for each sample, in a ZIP file', saveWav, !x || x.own || !K.samplesOf(x.d.image).length), button('Make disk from WAV files', 'Select the ZIP file of "Save samples as WAV" to make its disk again. Other WAV files make a new disk, with a tone and a patch for each', make),
        button('Save disk image…', x?.own ? own : 'Save the open disk as a new file, for the S-550 or the S-50', saveAs, !x || x.own), button('Read block…', 'A block of the unit becomes the open disk', fromUnit), button('Send to block…', 'The open disk goes into a block of the unit', toUnit, !x));
      clear(content); if (!x) { content.append(h('p.muted', 'No disk image is open.')); return; }
      const { d } = x, b = d.image, tones = K.tonesOf(b).map((t, i) => ({ i, d: t })).filter((t) => !D.isEmpty(t.d)), patches = Array.from({ length: d.was ? 8 : 16 }, (_, i) => [i, D.nameOf('patch', K.patchOf(b, i))]), label = K.labelOf(b).match(/.{12}/g).map((t) => t.trimEnd()).filter(Boolean).join(' / ');
      content.append(h('div.card-title', h('h2', x.name)), h('div', `${d.kind} disk${d.system ? ' with system' : ', no system'}: ${count(tones.length, 'tone')}, ${36 - K.usedSegments(tones.map((t) => t.d)).length} of 36 segments free.`), ...(label ? [h('div.muted', label)] : []));
      if (d.bad.length) content.append(list(`${count(d.bad.length, 'sector')} cannot be read. Their bytes are zero here.`, badText(d.bad))); if (x.edited) content.append(h('div.small', 'This is only here until you save it.'));
      if (x.changed?.length) content.append(list(`Changed: ${count(x.changed.length, 'sound')}`, x.changed)); if (x.made?.length) content.append(list(`New: ${count(x.made.length, 'sample')}`, x.made)); if (x.ignored?.length) content.append(h('div.small.muted', `Not used: ${x.ignored.slice(0, 6).join(', ')}${x.ignored.length > 6 ? ' ...' : ''}.`));
      if (tones.length) content.append(h('h3', 'Tones'), table(['No.', 'Tone', 'Sample', 'Length', 'Rate', 'Loop', ''], tones.map((t) => toneRow(x, t)))); content.append(h('h3', 'Patches'), table(['No.', 'Patch', ''], patches.map(([i, n]) => h('tr', h('td', D.numberOf('patch', i)), h('td', n || '-'), small('patch', i)))));
    }
    root.append(
      h('div.card.col', h('div.card-title', h('h2', 'Disk image')), buttons,
        shortNote(`Read block and Send to block use MIDI. All else works with files on the computer. Edit the WAV files in any sample editor and keep their names. Unchanged files make the same disk again, byte for byte. All other settings stay as they are, in ${K.SIDECAR}.`),
        shortNote('A disk made here has no system. Start the unit with its own system disk, then load this one with Disk, Load. S-50 disks are changed to the S-550 form when they are opened, as Convert on the unit does.')),
      h('div.card.col', content));
    draw(); if (g.demo && !now()) demoDisk().then((d) => { if (!now()) { open.set(g, { name: 'Demo disk', d, own: true }); draw(); } });
  }
  return { key: 'disksamples', label: 'Disk samples', icon: '⇪', view, cur };
}
