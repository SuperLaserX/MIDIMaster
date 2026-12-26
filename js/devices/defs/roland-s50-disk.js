// The disks of the S-50 for the page Disk samples. An open disk has both forms: `was`, the S-50's own image, and `image`, the same as an
// S-550 disk, with which roland-s550-disk.js works. Patches and tones of the editor go into both. docs/devices/roland-s50.md.
import * as K from './roland-s550-disk.js';
import * as D from './roland-s50-data.js';
import { startTransfer } from '../generic/dumpjob.js';
import { wordsText } from '../../core/sample/keep.js';
import { readWords, writeWords } from './roland-s50-wav.js';

const { AT } = K, cut = (b, n) => Array.from({ length: b.length / n }, (_, i) => b.slice(i * n, i * n + n)), G = D.REGION;
const patchAt = (i) => AT.patch + D.PATCH * i, toneAt = (i) => AT.tone + D.TONE * i;
export const patchOf = (d, i) => d.was.slice(patchAt(i), patchAt(i + 1)), toneOf = (d, i) => d.was.slice(toneAt(i), toneAt(i + 1));
/** A disk of openDisk with the S-50's own image. */
export function both(d) { const was = d.was ?? K.to50(d.image); return { ...d, was, system: was.subarray(0x200, AT.patch).some((v) => v) }; }
/** The same for a disk that was made here: it switches Exclusive on, because a loaded disk sets it. */
export function made(d) { const own = !d.was, o = both(d); if (own && !d.system) {
    o.was[AT.midi + D.X.on] = 1; o.kind = 'S-50'; for (let i = 0; i < D.PATCHES; i++) for (const t of [D.FIRST, D.SECOND]) { const p = o.was.subarray(patchAt(i) + t, patchAt(i) + t + D.KEYS); p.fill(p[12], 0, 12); p.fill(p[120], 121); } // (the notes that an S-550 disk does not have)
  } return o; }
export function put(d, key, i, x) {
  if (key === 'patch') { d.was.set(x, patchAt(i)); d.image.set(K.patchFrom50(x), AT.patch + 256 * i); return; }
  d.was.set(x, toneAt(i)); d.was.set(x.subarray(0, 16), AT.list + 16 * i); K.putTone(d.image, i, d.kind === 'S-550' ? x : K.toneFrom50(x));
}
const segments = (tones) => K.usedSegments(tones.filter((t) => !D.isEmpty(t)));

/** What the unit holds as an image of an S-50 disk, or null when it was stopped. */
export async function readUnit(U, api) {
  const { R, devOf } = U, play = await R.object(api, 'play', 0), p = await R.read(api, G.patch.at, G.patch.count * D.PATCH), t = await R.read(api, G.tone.at, D.TONES * D.TONE), b = K.to50(K.blank());
  b.set(p, AT.patch); b.set(play, AT.func); b.set(t, AT.tone); cut(t, D.TONE).forEach((d, i) => b.set(d.subarray(0, 16), AT.list + 16 * i)); const segs = segments(cut(t, D.TONE)), total = segs.length * D.SEGMENT; let out = null; if (!total) return b;
  await startTransfer(api.g, { title: `Reading the ${U.model}`, direction: 'read', stopped: 'Stopped. Nothing was kept.', done: () => null, run: async (io) => { let n = 0; for (const [bank, top] of segs) { const w = await readWords(io, devOf(api.g.ctx), bank * D.BANK + top * D.SEGMENT, D.SEGMENT, { silent: R.silent(api.g), say: (k) => io.progress(n + k, total, `${wordsText(n + k)} of ${wordsText(total)} words`) }); K.putWords(b, bank, top, w); n += D.SEGMENT; } out = b; return true; } });
  return out;
}
/** A disk into the unit: its sound first, then its tones, patches, label and note pad. true when all went. */
export async function sendUnit(U, api, _block, d) {
  const { R, devOf, objectMsgs, putMsgs, stateOf } = U, b = d.was, tones = Array.from({ length: D.TONES }, (_, i) => toneOf(d, i)), segs = segments(tones), total = segs.length * D.SEGMENT, dev = devOf(api.g.ctx), send = async (l) => { for (const m of l) await api.g.client.send(m); };
  let ok = !total; if (total) await startTransfer(api.g, { title: `Sending to the ${U.model}`, direction: 'send', stopped: `Stopped. The ${U.model} holds parts of both sounds now. Send again, or load a disk on the unit.`, done: () => null, run: async (io) => { let n = 0; for (const [bank, top] of segs) { await writeWords(io, dev, bank * D.BANK + top * D.SEGMENT, K.wordsAt(b, bank, top, D.SEGMENT), { silent: R.silent(api.g), say: (k) => io.progress(n + k, total, `${wordsText(n + k)} of ${wordsText(total)} words`) }); n += D.SEGMENT; } ok = true; return true; } });
  if (!ok) return false; const s = stateOf(api.g); delete s.held.tone; delete s.held.patch; s.wave = null;
  for (let i = 0; i < D.TONES; i++) { await send(objectMsgs(dev, 'tone', i, tones[i])); api.g.setSlotName?.('tone', 0, i, D.nameOf('tone', tones[i])); }
  for (let i = 0; i < D.PATCHES; i++) { await send(objectMsgs(dev, 'patch', i, patchOf(d, i))); api.g.setSlotName?.('patch', 0, i, D.nameOf('patch', patchOf(d, i))); }
  const at = D.F.label, n = D.PADAT + 48 - at; await send(putMsgs(dev, G.play.at + at, b.slice(AT.func + at, AT.func + at + n)));
  const t = await R.read(api, G.tone.at, D.TONES * D.TONE), p = await R.read(api, G.patch.at, G.patch.count * D.PATCH); if (!U.same(t, b.subarray(AT.tone, AT.tone + t.length)) || !U.same(p, b.subarray(AT.patch, AT.patch + p.length))) throw new Error('The patches and tones were read back different. Send it again.');
  return true;
}
export const DISK = {
  open: (bytes) => both(K.openDisk(bytes)), made, patches: () => D.PATCHES, blocks: null, unit: 'the unit', whole: 'all 8 patches, 32 tones and samples of the unit', full: 'All of its memory',
  as: [['S-50', 'S-50'], ['S-550', 'S-550']], first: () => 'S-50', imageFor: (d, as) => (as === 'S-550' ? d.image : d.was), record: (d, key, i) => (key === 'patch' ? patchOf(d, i) : toneOf(d, i)), put, read: readUnit, send: sendUnit,
  note: 'S-550 disks can be opened too: the S-50 gets their patches 1 to 8, and their tones without the filter.',
};
