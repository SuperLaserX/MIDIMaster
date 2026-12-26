// Yamaha A3000, A4000, A5000: the pages Samples (its sounds as WAV files and back), Sequences (MIDI files), Disk (its floppy disks and hard disks as images) and Panel
// (its keys and knobs). docs/devices/yamaha-a3000.md, yamaha-a4000.md.
import { h, clear, toast, confirmDialog, formDialog, pickFiles, downloadBlob, shortNote, badge, safeFileName } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import { openImage } from '../../core/disk/image.js';
import { buildFloppy, floppyRoom, floppyUse } from '../../core/disk/fatwrite.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { openFiles, readSound, PICK, khz } from '../../core/sample/keep.js';
import { mono, resample, peak, normalize } from '../../core/sample/edit.js';
import { make as wire } from './yamaha-aseries-wire.js';
import { make as sound } from './yamaha-aseries-sound.js';
import { make as disk } from './yamaha-aseries-disk.js';
import { openDisk as openHardDisk, newDisk } from './yamaha-sfs.js';
import { make as seq } from './yamaha-aseries-seq.js';
import { make as params } from './yamaha-aseries-params.js';
import { make as link } from './yamaha-aseries-link.js';
import { each } from './yamaha-aseries-models.js';

export const make = each((M) => {
const W = wire(M);
const S = sound(M);
const D = disk(M);
const Q = seq(M);
const { KEYS, noteName } = params(M);
const { NAME, BYTES_MS, cur, ask, askIn, sendIn, catalog, setCatalog, silent, open, dev, SETTLE, busy } = link(M);
const { u16, u32, nameOf } = W, count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, kb = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);
/** Seconds that so many bytes of sound take on the cable, in words. */
const timeOf = (bytes) => { const s = (2 * bytes) / BYTES_MS / 1000; return s < 90 ? `${Math.max(1, Math.round(s))} seconds` : s < 5400 ? `${Math.round(s / 60)} minutes` : `${(s / 3600).toFixed(1)} hours`; };
const TYPE = { [W.WD]: 'Wave', [W.SP]: 'Sample', [W.SB]: 'Sample bank', [W.PG]: 'Program', [W.SQ]: 'Sequence', [W.SY]: 'Settings of the unit' }, ORDER = [W.WD, W.SP, W.SB, W.PG, W.SQ, W.SY];
const transfer = (g, title, direction, run) => (async () => { await g.client?.drain?.(); return startTransfer(g, { title, direction, stopped: 'Stopped.', done: () => null, run }); })();
const act = (what, f) => async () => { try { await f(); } catch (e) { if (!e.cancelled) toast(`${what}: ${e.message}`, 'bad', 12000); } };
const button = (text, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: off, onclick: f }, text), small = (text, title, f, off = false) => h('button.btn.small.ghost', { type: 'button', title, disabled: off, onclick: f }, text);
const table = (heads, rows) => h('div.table-wrap', h('table.table', h('thead', h('tr', heads.map((t) => h('th', t)))), h('tbody', rows.map((r) => h('tr', r.map((c) => (c instanceof Array ? h('td.row', c) : h('td', c))))))));
const save = { file: downloadBlob };

// ------------------------------------------------------------------ sounds from the unit and to it
/** What a sample's record says about its sound. */
const infoOf = (sp) => ({ name: nameOf(sp), rate: u16(sp, 0xa0), stereo: S.isStereo(sp), words: Math.max(u32(sp, 0x124), u32(sp, 0x128)), key: sp[0x9e], loop: sp[0xad] === 1 || sp[0xad] === 2, sp });
const bytesOf = (x) => 2 * x.words * (x.stereo ? 2 : 1);
/** The objects of samples, banks or programs with everything they play, out of the unit. */
async function collect(io, g, wants) {
  const out = new Map(), list = [...wants], take = async (tag, name, words) => {
    const id = `${tag}:${name}`; if (out.has(id)) return out.get(id); io.progress(out.size, out.size + list.length + 1, `${TYPE[W.TAGS[tag]]} "${name}"`);
    const d = await askIn(io, g, tag, name, words); if (!d) throw new Error(`The ${NAME} did not send ${TYPE[W.TAGS[tag]].toLowerCase()} "${name}".`); out.set(id, d); return d;
  };
  for (const [tag, name] of list) {
    const d = await take(tag, name); if (tag === 'PG') for (const x of W.links(d)) list.push([x.type === W.SB ? 'SB' : 'SP', x.name]); if (tag === 'SB') for (const n of W.members(d)) list.push(['SP', n]);
    if (tag === 'SP') { const i = infoOf(d); for (const n of S.waveNames(d)) await take('WD', n, 4 * i.words + 100000); }
  }
  return [...out.values()];
}
async function saveSamples(g, names, sizes = []) {
  const bytes = names.reduce((a, _n, i) => a + (sizes[i] ?? 0), 0); if (bytes > 200000 && !await confirmDialog('Save as WAV', `${count(names.length, 'sample')}, ${kb(bytes)}: about ${timeOf(bytes)} over MIDI.`, 'Read')) return null;
  const got = await transfer(g, names.length === 1 ? `Reading "${names[0]}"` : `Reading ${names.length} samples`, 'read', (io) => collect(io, g, names.map((n) => ['SP', n]))); if (!got) return null;
  const find = (type, name) => got.find((d) => d[0] === type && nameOf(d) === name); return saveWavs(names.map((n) => { const sp = find(W.SP, n); return { sp, waves: S.waveNames(sp).map((w) => find(W.WD, w)) }; }), NAME);
}
/** One sample: a WAV file and its settings in a ZIP file; more: all in one. */
function saveWavs(list, title) {
  const files = [], used = new Set(); for (const { sp, waves } of list) { let base = nameOf(sp).replace(/[^\w #+-]/g, '_').trim() || 'sample'; for (let n = 2, b = base; used.has(base.toLowerCase()); n++) base = `${b} ${n}`; used.add(base.toLowerCase()); const { wav, side } = S.sampleToWav(sp, waves, `${base}.wav`); files.push({ name: `${base}.wav`, bytes: wav }, { name: `${base}.json`, bytes: side }); }
  const name = `${safeFileName(list.length === 1 ? files[0].name.replace(/\.wav$/, '') : `${title}-samples`)}.zip`; save.file(zipBytes(files), name, 'application/zip'); toast(`Saved ${name}: ${count(list.length, 'WAV file')}, with ${list.length === 1 ? 'its' : 'their'} settings.`, 'good', 6000); return files;
}
/** WAV, AIFF or ZIP files as samples: those saved here as they were, others converted. -> [{ sample, waves, text }] or null. */
async function openSounds({ pick = pickFiles, form = formDialog, rates = S.RATES } = {}) {
  const picked = []; for (const f of await pick(PICK, true)) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); if (!picked.length) return null;
  const { audio, sides } = await openFiles(picked, S.readSide); if (!audio.length) throw new Error('No WAV or AIFF file was selected.'); const out = [], fresh = [];
  for (const f of audio) { const base = f.name.replace(/\.[^.]*$/, ''), side = sides.find((s) => String(s.file).toLowerCase() === f.name.toLowerCase()) ?? (sides.length === 1 && audio.length === 1 ? sides[0] : null), same = side && S.wavToSample(f.bytes, side); if (same) out.push({ ...same, text: 'as it was' }); else fresh.push({ base, side, sound: await readSound(f.bytes) }); }
  if (fresh.length) {
    const top = Math.max(...fresh.map((x) => x.sound.rate)), one = fresh.length === 1 ? fresh[0] : null, wide = fresh.some((x) => x.sound.channels.length > 1), list = rates.filter((r) => r < top);
    const r = await form(one ? `Import ${one.base}` : `Import ${fresh.length} sounds`, [...(one ? [{ key: 'name', label: 'Name', type: 'text', value: W.clean(one.base).slice(0, 16) }] : []),
      { key: 'rate', label: 'Sampling rate', type: 'select', value: top > S.MAX_RATE ? String(S.MAX_RATE) : '0', options: [...(top > S.MAX_RATE ? [] : [{ value: '0', label: one ? `${khz(top)}, as it is` : 'as each is' }]), ...list.map((x) => ({ value: String(x), label: khz(x) }))] }, { key: 'key', label: 'Original key', type: 'select', value: '60', options: KEYS.map(([v, l]) => ({ value: String(v), label: l })) },
      ...(wide ? [{ key: 'ch', label: 'Channels', type: 'select', value: 'keep', options: [{ value: 'keep', label: 'Stereo stays stereo' }, { value: 'mix', label: 'Mixed to mono' }] }] : [])], 'Import', fresh.some((x) => x.side) ? 'The settings file does not belong to the sound any more and is not used.' : null); if (!r) return null;
    for (const x of fresh) {
      const s = x.sound; let ch = s.channels.length > 2 || (r.ch === 'mix' && s.channels.length > 1) ? mono(s.channels, 'mix') : s.channels, to = Number(r.rate) && Number(r.rate) < s.rate ? Number(r.rate) : Math.min(s.rate, S.MAX_RATE); if (to !== s.rate) ch = await resample(ch, s.rate, to); if (peak(ch) > 1) ch = normalize(ch, 0);
      const at = (v) => Math.round((v * to) / s.rate), n = ch[0].length, loop = s.loop ? { start: at(s.loop.start), end: Math.min(n, at(s.loop.end + 1)) - 1 } : null; out.push({ ...S.soundToSample((one && W.clean(r.name).trim()) || x.base, ch.map(S.int16), to, loop, Number(r.key)), text: khz(to) });
    }
  }
  return out;
}
/** Sends objects in the order the unit needs: what plays something after it. -> the names that are not there afterwards, null: stopped. */
async function sendObjects(g, list, title) {
  const objects = [...list].sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0])); if (!objects.length) return [];
  return transfer(g, title, 'send', async (io) => {
    const msgs = [open(g.ctx), ...objects.flatMap((d) => W.bulks(W.TAG_OF[d[0]], nameOf(d), d, dev(g.ctx)))]; await sendIn(io, g, msgs, count(objects.length, 'object')); await io.wait(SETTLE.ms);
    let got = null; const p = io.waitFor((raw) => { const x = raw[3] === 0x7a ? W.parse(raw) : null; if (x?.tag === 'OL') got = x.list; return !!got; }, 30000); io.send(W.ask('OL', '', dev(g.ctx))); await p; if (!got) throw silent(); setCatalog(got); g.loadedKeys?.delete('sample'); g.loadedKeys?.delete('bank'); g.loadedKeys?.delete('program');
    return objects.filter((d) => !got.some((x) => x.type === d[0] && x.name === nameOf(d))).map(nameOf);
  });
}
const REFUSED = (l) => `The ${NAME} did not keep ${l.slice(0, 4).map((n) => `"${n}"`).join(', ')}${l.length > 4 ? ` and ${l.length - 4} more` : ''}. Its memory may be full.`;
/** Sounds become samples of the unit; same names are replaced after a question. */
async function importSounds(g, { confirm = confirmDialog, ...how } = {}) {
  if (!cur.cat) await catalog({ g }); const l = await openSounds(how); if (!l) return null; const objects = l.flatMap((x) => [...x.waves, x.sample]), bytes = objects.reduce((a, d) => a + (d[0] === W.WD ? d.length : 0), 0), there = l.map((x) => nameOf(x.sample)).filter((n) => cur.cat.samples.includes(n) || cur.cat.waves.includes(n));
  if (!await confirm('Send to the unit', `${count(l.length, 'sample')}, ${kb(bytes)}: about ${timeOf(bytes)} over MIDI.${there.length ? ` Replaces ${there.slice(0, 5).map((n) => `"${n}"`).join(', ')}${there.length > 5 ? ` and ${there.length - 5} more` : ''}.` : ''}`, 'Send')) return null;
  const bad = await sendObjects(g, objects, l.length === 1 ? `Sending "${nameOf(l[0].sample)}"` : `Sending ${l.length} samples`); if (!bad) return null; if (bad.length) throw new Error(REFUSED(bad)); toast(`${count(l.length, 'sample')} sent (${l[0].text}). Put ${l.length === 1 ? 'it' : 'them'} into a program with Add sample.`, 'good', 9000); return l;
}

function page(root, draw) { const box = h('div.col'); root.append(box); let running = false; const render = () => { clear(box); draw(box, (what, f) => act(what, async () => { if (running) return; running = true; try { await f(); } finally { running = false; render(); } }), render); }; render(); return render; }
const details = new Map(); // what the samples of the list are, as last read
const samplesPage = { key: 'samples', label: 'Samples', icon: '∿', view(root, g) {
  page(root, (box, run) => {
    const names = cur.cat?.samples, sizes = names?.map((n) => (details.get(n) ? bytesOf(details.get(n)) : 0));
    box.append(h('div.card.col', h('div.card-title', h('h2', 'Samples in the memory')), h('div.row',
      button('Read list', 'Read which samples are in the unit', run('Read list', () => busy({ g }, async () => { const c = await catalog({ g }); details.clear(); for (const [i, n] of c.samples.entries()) { g.setBusy?.(1, `Reading the samples: ${i + 1} of ${c.samples.length}`); const p = await ask(g, 'SP', n); if (p) details.set(n, infoOf(p.data)); } }))),
      button('Save all as WAV', names?.length ? 'A WAV file for each sample, in a ZIP file' : 'First read the list', run('Save all as WAV', () => saveSamples(g, names, sizes)), !names?.length), button('Import WAV…', 'WAV or AIFF files become samples in the unit', run('Import WAV', () => importSounds(g)))),
    shortNote(`The sounds themselves, over MIDI: a second of CD sound takes about a minute. The ZIP file holds a WAV file, stereo where the sample is, with its loop, and a small file with its settings. Import the ZIP file and the same sample comes back, byte for byte. Any other WAV or AIFF file up to 48 kHz stays at its own rate. The ${NAME} cannot delete by MIDI: COMMAND key, Delete.`)),
    h('div.card.col', !names ? h('p.muted', 'The list was not read yet.') : !names.length ? h('p.muted', 'There are no samples in the unit.') : table(['Sample', 'Size', 'Rate', 'Channels', 'Key', 'Loop', ''], names.map((n, i) => { const x = details.get(n); return [n, x ? kb(sizes[i]) : '-', x ? khz(x.rate) : '-', x ? (x.stereo ? 'stereo' : 'mono') : '-', x ? noteName(x.key) : '-', x?.loop ? 'loop' : '-', [small('Save as WAV', 'Read this sample and save it', run('Save as WAV', () => saveSamples(g, [n], [sizes[i]])))]]; }))));
  });
} };

// ------------------------------------------------------------------ sequences
async function pickMidi(pick = pickFiles, form = formDialog) {
  const [f] = await pick('.mid,.midi', false); if (!f) return null; const bytes = new Uint8Array(await f.arrayBuffer()), r = await form('Import MIDI file', [{ key: 'name', label: 'Name', type: 'text', value: W.clean(f.name.replace(/\.[^.]*$/, '')).slice(0, 16) }], 'Import'); if (!r) return null; return Q.fromMidi(bytes, W.clean(r.name).trim() || 'Sequence');
}
const lostText = (l) => (l.length ? ` Not in it: ${l.join(', ')}.` : ''), saveMidi = (d) => { const n = `${safeFileName(nameOf(d))}.mid`; save.file(Q.toMidi(d), n, 'audio/midi'); toast(`Saved ${n}.`, 'good', 5000); };
const sequencesPage = { key: 'sequences', label: 'Sequences', icon: '♫', view(root, g) {
  page(root, (box, run) => {
    const l = cur.cat?.sequences;
    box.append(h('div.card.col', h('div.card-title', h('h2', 'Sequences in the memory')), h('div.row', button('Read list', 'Read which sequences are in the unit', run('Read list', () => busy({ g }, () => catalog({ g })))),
      button('Import MIDI file…', 'A MIDI file becomes a sequence of the unit', run('Import MIDI file', async () => { if (!cur.cat) await catalog({ g }); const s = await pickMidi(); if (!s) return; const n = nameOf(s.data); if (cur.cat.sequences.includes(n) && !await confirmDialog('Replace', `There is a sequence "${n}" in the ${NAME}. Replace it?`, 'Replace')) return; const bad = await sendObjects(g, [s.data], `Sending "${n}"`); if (!bad) return; if (bad.length) throw new Error(REFUSED(bad)); toast(`"${n}" is in the ${NAME}: UTILITY, F3.${lostText(s.lost)}`, 'good', 8000); }))),
    shortNote(`Its sequencer plays what a MIDI file holds, at one tempo from 30 to 250. All channels in one sequence, 96 steps for a quarter note.`)),
    h('div.card.col', !l ? h('p.muted', 'The list was not read yet.') : !l.length ? h('p.muted', 'There are no sequences in the unit.') : table(['Sequence', ''], l.map((n) => [n, [small('Save as MIDI file', 'Read this sequence and save it', run('Save as MIDI file', async () => { const got = await transfer(g, `Reading "${n}"`, 'read', (io) => askIn(io, g, 'SQ', n, 200000)); if (got) saveMidi(got); }))]]))));
  });
} };

// ------------------------------------------------------------------ floppy disks
const same = (a, b) => a.type === b.type && a.name === b.name, item = (d, extra = null) => ({ type: d[0], name: nameOf(d), data: d, ...(extra ? { extra } : {}) }), settings = (d) => ({ type: W.SY, name: D.SETTINGS, data: d });
/** Records as things of a disk: a wave takes along where its sample plays it. */
const toItems = (list) => list.map((d) => { if (d[0] !== W.WD) return item(d); const sp = list.find((x) => x[0] === W.SP && S.sideOf(x, nameOf(d)) >= 0); return item(d, sp ? D.extraOf(sp, S.sideOf(sp, nameOf(d))) : null); }).filter((o) => o.type !== W.WD || o.extra);
const DISK = `${M.name.toLowerCase()}disk`, HOW = M.later ? 'DISK, F4 (Volume), LOAD, which clears its memory; F1 to F3 load a program, sample or sequence and what it plays. Settings of the unit: DISK, F4, COMMAND, SYS_FILE, Load. It takes disks of the A3000 too, and so does this page' : null;
const diskOf = (g) => { if (!g[DISK]) { g[DISK] = { label: 'MIDIMASTER', objects: [], others: [], changed: false, name: null, hard: null }; g.leaveGuards?.set(`${M.id}-disk`, { asks: () => g[DISK].changed, ask: () => confirmDialog(`Leave the ${NAME}`, 'The disk image is not saved. Leave and lose the changes?', 'Leave', true) }); } return g[DISK]; };
/** Puts objects on the disk in the editor; one of the same name is replaced. Throws when they do not fit. */
function putOnDisk(disk, items) {
  const objects = [...disk.objects]; for (const o of items) { const i = objects.findIndex((x) => same(x, o)); if (i >= 0) objects[i] = o; else objects.push(o); } if (!disk.hard) D.volumeDisks(objects, disk.label); Object.assign(disk, { objects, changed: true });
}
/** The images of the floppy disks it takes. */
const imagesOf = (disk) => D.volumeDisks(disk.objects, disk.label).map((files) => buildFloppy(files, '1440', { oem: D.OEM }));
async function readImage(blob, name) {
  const { volume } = await openImage(blob, { name }), files = []; for (const e of await volume.list('')) if (!e.isDir) files.push({ name: (e.shortName ?? e.name).toUpperCase(), bytes: await volume.fileSource(e).read(0, e.size) }); return { ...D.readDisk(files), image: name };
}
/** One volume out of the images of its floppy disks; more(numbers missing) gives further ones, or null. */
async function openDisk(blobs, more = async () => null, choose = async (l) => l[0].value) {
  const first = [blobs].flat()[0], hd = await openHardDisk(first, first.name); if (hd) return openVolume(hd, first, choose);
  const l = [], add = async (list) => { for (const f of list) l.push(await readImage(f, f.name)); }; await add([blobs].flat()); for (let gone; (gone = D.missingDisks(l)).length;) { const f = await more(gone, l[0].label); if (!f?.length) break; await add(f); }
  if (l.length > 1 && l.some((x) => !x.set || x.label !== l[0].label)) throw new Error('These images are not disks of one volume. Open them one by one.');
  const r = D.joinDisks(l); return { label: r.label || 'MIDIMASTER', objects: r.objects, others: [...r.others, ...r.bad.map(([n, w]) => `${n}: ${w}`)], changed: false, name: l.length > 1 ? `${r.label}, ${l.length} disks` : l[0].image, hard: null };
}
/** One volume of a hard disk. choose(options) -> the value of the volume wanted, null: none. */
async function openVolume(hd, blob, choose) {
  if (!hd.partitions.length) throw new Error(hd.bad.length ? hd.bad.map(([n, w]) => `${n}: ${w}`).join(' ') : 'This hard disk has no partitions.');
  const where = (p) => (hd.partitions.length > 1 ? ` (${p.name})` : ''), o = []; for (const [i, p] of hd.partitions.entries()) for (const v of await p.volumes()) o.push({ value: `${i}:${v.node}`, label: `${v.name}${where(p)}` }); if (hd.writable) hd.partitions.forEach((p, i) => o.push({ value: `${i}:0`, label: `New volume${where(p)}` })); if (!o.length) throw new Error('This disk has no volumes.');
  const v = await choose(o); if (!v) return null; const [part, node] = v.split(':').map(Number), p = hd.partitions[part], volume = node ? (await p.volumes()).find((x) => x.node === node).name : null, r = { objects: [], others: [], bad: [] }, add = (x) => { for (const k of ['objects', 'others', 'bad']) r[k].push(...x[k]); };
  if (node) { const f = await p.files(node); add(D.readVolume(f.files)); r.bad.push(...f.bad); add(D.readVolume((await p.settings()).filter((x) => x.name.trimEnd() === D.SETTINGS))); }
  return { label: volume ?? 'MIDIMASTER', objects: r.objects, others: [...r.others, ...r.bad.map(([n, w]) => `${n}: ${w}`)], changed: false, name: `${hd.name}: ${volume ?? 'New volume'}`, hard: { blob, part, volume, free: p.free, writable: hd.writable, name: hd.name } };
}
/** The disk as a volume on a hard disk image. -> the changed image. */
async function toHard(disk, blob, part = 0) {
  const hd = await openHardDisk(blob), p = hd.partitions[part], { files, settings: sy } = D.volumeFiles(disk.objects); await p.putVolume(disk.label, files, D.VOLUME); if (sy) await p.putSettings(sy); await p.flush(); return hd.source.toBlob();
}
const HARD = [100, 250, 500, 1000], HARD_HOW = `A hard disk: DISK, F5 (Disk), ${M.later ? 'then mount it' : 'then set Mount to on on the SCSI ID page'}. A volume on it loads as one on a floppy.`;
/** Saves the disk in the editor. to: 'floppy', 'hard' (the image it came from) or the size of a new hard disk in MB. sure(name) asks before a volume is replaced. */
async function saveDisk(d, label, to, sure = async () => true) {
  const name = W.clean(label).slice(0, 16).trim() || 'MIDIMASTER';
  if (to === 'floppy') { const l = imagesOf({ ...d, label: name }), names = l.map((_, i) => `${safeFileName(name)}${l.length > 1 ? ` ${String(i + 1).padStart(2, '0')}` : ''}.img`); l.forEach((b, i) => save.file(b, names[i], 'application/octet-stream')); d.label = name; d.changed = false; return names; }
  const own = to === 'hard', blob = own ? d.hard.blob : newDisk(to * 1048576, ['MIDIMaster']), part = own ? d.hard.part : 0; if (own && name !== d.hard.volume && (await (await openHardDisk(blob)).partitions[part].volumes()).some((v) => v.name === name) && !await sure(name)) return null;
  let out; try { out = await toHard({ ...d, label: name }, blob, part); } catch (e) { throw e.name === 'NotReadableError' ? new Error('The image file has changed on this computer. Open it again.') : e; } const file = own ? d.hard.name : `${safeFileName(name)}.hda`;
  save.file(out, file, 'application/octet-stream'); Object.assign(d, { label: name, changed: false, name: `${file}: ${name}`, hard: { blob: out, part, volume: name, free: (await openHardDisk(out)).partitions[part].free, writable: true, name: file } }); return [file];
}
/** The object with everything on the disk that it plays, as records. */
function withParts(disk, o, out = []) {
  if (out.includes(o.data)) return out; const go = (type, name) => { const x = disk.objects.find((y) => y.type === type && y.name === name); if (x) withParts(disk, x, out); }, d = o.data; if (o.type === W.SP) for (const n of S.waveNames(d)) go(W.WD, n); if (o.type === W.SB) for (const n of W.members(d)) go(W.SP, n); if (o.type === W.PG) for (const x of W.links(d)) go(x.type, x.name); out.push(d); return out;
}
const diskPage = { key: 'disk', label: 'Disk', icon: '▦', view(root, g) {
  page(root, (box, run) => {
    const d = diskOf(g), n = d.objects.length, disks = d.hard ? [] : D.volumeDisks(d.objects, d.label), used = disks.reduce((a, x) => a + floppyUse(x, '1440'), 0), room = floppyRoom('1440').bytes, find = (type, name) => d.objects.find((o) => o.type === type && o.name === name);
    const sizes = (o) => (o.type === W.WD ? kb(o.data.length) : o.type === W.SP ? khz(u16(o.data, 0xa0)) : o.type === W.SB ? count(W.memberCount(o.data), 'sample') : o.type === W.PG ? `${W.text(o.data, 0x40, 8)}, ${count(W.linkCount(o.data), 'sample')}` : ''), wavs = (o) => S.waveNames(o.data).map((x) => find(W.WD, x)?.data);
    const whole = (o) => { const w = wavs(o); return w.length > 0 && w.every(Boolean); }, fresh = async () => !d.changed || confirmDialog('Replace the disk', 'The disk in the editor is not saved. Replace it?', 'Replace', true);
    box.append(h('div.card.col', h('div.card-title', h('h2', d.name ? `Disk: ${d.name}` : 'Disk'), d.changed ? badge('not saved', 'warn') : null), h('div.row',
      button('Open image…', 'Open the image of a floppy disk, of all disks of a volume, or of a hard disk', run('Open image', async () => {
        const pick = () => pickFiles('.img,.ima,.dsk,.bin,.hda,.hds,.iso', true), l = await pick(); if (!l.length || !await fresh()) return;
        const got = await openDisk(l, async (gone, label) => (await confirmDialog('More disks', `"${label}" is on several disks. Disk ${gone.join(', ')} is missing. Open it too?`, 'Open image...') ? pick() : null), async (o) => (await formDialog('Open a volume', [{ key: 'v', label: 'Volume', type: 'select', value: o[0].value, options: o }], 'Open'))?.v ?? null); if (!got) return; Object.assign(d, got); toast(`${d.name}: ${count(d.objects.length, 'object')}`, 'good');
      })),
      button('New disk', 'Start with an empty disk', run('New disk', async () => { if (await fresh()) Object.assign(d, { label: 'MIDIMASTER', objects: [], others: [], changed: false, name: null, hard: null }); })),
      button('Add WAV…', 'WAV or AIFF files become samples on this disk', run('Add WAV', async () => { const l = await openSounds(); if (l) putOnDisk(d, toItems(l.flatMap((x) => [...x.waves, x.sample]))); })), button('Add MIDI file…', 'A MIDI file becomes a sequence on this disk', run('Add MIDI file', async () => { const s = await pickMidi(); if (s) { putOnDisk(d, [item(s.data)]); toast(`"${nameOf(s.data)}" is on the disk.${lostText(s.lost)}`, 'good', 6000); } })),
      button('Add from the unit…', 'Read a program, bank or sample with all it plays', run('Add from the unit', async () => {
        const c = await catalog({ g }), o = [{ value: 'SY', label: 'Settings of the unit' }, ...Array.from({ length: W.PROGRAMS }, (_, i) => String(i + 1).padStart(3, '0')).map((x, i) => ({ value: `PG${x}`, label: `Program ${x}${cur.names[i] ? ` ${cur.names[i]}` : ''}` })), ...c.banks.map((x) => ({ value: `SB${x}`, label: `Bank ${x}` })), ...c.samples.map((x) => ({ value: `SP${x}`, label: `Sample ${x}` })), ...c.sequences.map((x) => ({ value: `SQ${x}`, label: `Sequence ${x}` }))];
        const r = await formDialog('Add from the unit', [{ key: 'what', label: 'What', type: 'select', value: o[0].value, options: o }], 'Read', 'With its samples and their sounds. A second of CD sound takes about a minute.'); if (!r) return; if (r.what === 'SY') { const p = await ask(g, 'SY'); if (!p) throw silent(); putOnDisk(d, [settings(p.data)]); return; } const got = await transfer(g, `Reading "${r.what.slice(2)}"`, 'read', (io) => collect(io, g, [[r.what.slice(0, 2), r.what.slice(2)]])); if (got) putOnDisk(d, toItems(got));
      })), button('Save image', n ? 'Save as images of floppy disks, or as a volume on a hard disk image' : 'The disk is empty', run('Save image', async () => { const own = d.hard?.writable, o = [...(own ? [{ value: 'hard', label: `Volume on ${d.hard.name}` }] : []), { value: 'floppy', label: 'Floppy disk images' }, ...HARD.map((x) => ({ value: String(x), label: `New hard disk image, ${x === 1000 ? '1 GB' : `${x} MB`}` }))], r = await formDialog('Save image', [{ key: 'label', label: 'Name of the volume', type: 'text', value: d.label, maxlength: 16 }, { key: 'to', label: 'Save as', type: 'select', value: o[0].value, options: o }], 'Save'); if (!r) return; const l = await saveDisk(d, r.label, Number(r.to) || r.to, (name) => confirmDialog('Replace the volume', `The hard disk has a volume "${name}" already. Replace it?`, 'Replace', true)); if (l) toast(`Saved ${l.join(', ')}.${l.length > 1 ? ' On the unit: DISK, F4, LOAD, with the first disk in.' : ''}`, 'good', 8000); }), !n)),
    h('p.small.muted', `${d.hard ? `${kb(d.objects.reduce((a, o) => a + o.data.length, 0))} in this volume, ${kb(d.hard.free)} free on the hard disk` : disks.length > 1 ? `${kb(used)} on ${disks.length} floppy disks` : `${kb(used)} of ${kb(room)} used`}, ${count(n, 'object')}.`), shortNote(`Works on images of its floppy disks and hard disks on this computer. Write a floppy image to a disk with a floppy drive, or use it in a floppy emulator. Use a hard disk image in a SCSI disk emulator. Checked with its own OS ${M.os} in an emulator, not yet with a real disk. ${HOW ? `On the ${NAME}: ${HOW}. ${HARD_HOW}` : `On the ${NAME}: DISK key. Loading all programs clears its memory first and loads only what programs play. More than a floppy holds goes over several: load them with DISK, F4 (Volume), LOAD, which clears its memory. Settings of the unit: UTILITY, F5, COMMAND, LOADSYS. ${HARD_HOW}`}`)),
    h('div.card.col', !n ? h('p.muted', 'The disk is empty.') : table(['Name', 'Type', '', ''], [...d.objects].sort((a, b) => ORDER.indexOf(b.type) - ORDER.indexOf(a.type) || a.name.localeCompare(b.name)).map((o) => [o.name, TYPE[o.type], sizes(o), [
      o.type === W.SP ? small('Save as WAV', whole(o) ? 'Save as a WAV file with its settings' : 'Its wave is not on this disk', act('Save as WAV', () => saveWavs([{ sp: o.data, waves: wavs(o) }], NAME)), !whole(o)) : null, o.type === W.SQ ? small('Save as MIDI file', 'Save as a MIDI file', act('Save as MIDI file', () => saveMidi(o.data))) : null,
      o.type === W.SY ? small('Open in Setup', 'Show them on the Setup page, where Send sends them', act('Open in Setup', () => { g.setObjectData('system', o.data); g.nav?.('system'); })) : null,
      o.type === W.WD || o.type === W.SY ? null : small('Send', 'Send it to the unit with what it plays', run('Send', async () => { const l = withParts(d, o), bytes = l.reduce((a, x) => a + x.length, 0); if (!await confirmDialog('Send to the unit', `${count(l.length, 'object')}, ${kb(bytes)}: about ${timeOf(bytes)} over MIDI. Those of the same name in the ${NAME} are replaced.`, 'Send')) return; const bad = await sendObjects(g, l, `Sending "${o.name}"`); if (!bad) return; if (bad.length) throw new Error(REFUSED(bad)); toast(`"${o.name}" sent.`, 'good', 5000); })),
      small('Remove', 'Take it off this disk', run('Remove', async () => { d.objects = d.objects.filter((x) => x !== o); if (o.type === W.SP) for (const w of S.waveNames(o.data)) if (!d.objects.some((x) => x.type === W.SP && S.waveNames(x.data).includes(w))) d.objects = d.objects.filter((x) => x.type !== W.WD || x.name !== w); d.changed = true; }))]])),
    d.others.length ? h('p.small.muted', `Not shown: ${d.others.join('; ')}. A saved image leaves them out.`) : null));
  });
} };

// ------------------------------------------------------------------ the panel
const KEYS_OF = [['Function keys', [['F1', 0], ['F2', 1], ['F3', 2], ['F4', 3], ['F5', 4], ['F6', 5]]], ['Modes', [['PLAY', 9], ['EDIT', 10], ['RECORD', 11], ['DISK', 12], ['UTILITY', 13]]], ['Others', [['COMMAND', 6], ['ASSIGNABLE', 20], ['AUDITION', 21]]]];
const panelPage = { key: 'panel', label: 'Panel', icon: '▣', view(root, g) {
  const send = (m) => g.client.send(m).catch(() => {}), press = (n) => { send(W.key(n, true, dev(g.ctx))); setTimeout(() => send(W.key(n, false, dev(g.ctx))), 80); }, turn = (n, by) => send(W.knob(n, by, dev(g.ctx)));
  root.append(h('div.card.col', h('div.card-title', h('h2', 'Panel')), shortNote(`The keys and knobs of the ${NAME}, pressed over MIDI. Look at its display: it does not come here. They do all that the real ones do, saving and deleting too.`), KEYS_OF.map(([t, l]) => h('div.row', h('span.small.muted', t), l.map(([x, n]) => button(x, `Press ${x}`, () => press(n))))),
    h('div.row', h('span.small.muted', 'Knobs'), [1, 2, 3, 4, 5].map((n) => h('div.col', h('span.small', `Knob ${n}`), h('div.row', small('-10', `Turn knob ${n} down by 10`, () => turn(n, -10)), small('-1', `Turn knob ${n} down`, () => turn(n, -1)), small('+1', `Turn knob ${n} up`, () => turn(n, 1)), small('+10', `Turn knob ${n} up by 10`, () => turn(n, 10))), small(n === 5 ? 'Push (OK)' : n === 4 ? 'Push (NO)' : 'Push', `Push knob ${n}`, () => press(13 + n)))))));
} };
const _pages = { save, details, collect, diskOf, pickMidi };

return { _pages, saveDisk, toHard, diskPage, imagesOf, importSounds, infoOf, openDisk, openSounds, panelPage, putOnDisk, samplesPage, saveSamples, saveWavs, sendObjects, sequencesPage, toItems, withParts };
});
