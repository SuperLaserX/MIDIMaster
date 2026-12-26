// Yamaha SU700: the pages for what only its disks hold. This file: what is open in the editor, the Disk page and the Samples page. The Song
// page: yamaha-su700-ui-song.js; Mixer and Effects: -ui-mixer.js. What the pages do to the data: yamaha-su700-work.js.

import { h, clear, toast, badge, dialog, confirmDialog, formDialog, downloadBlob, pickFiles, keepScroll, shortNote, safeFileName } from '../../core/ui/dom.js';
import { openImage } from '../../core/disk/image.js';
import { FLOPPY_FORMATS } from '../../core/disk/fatwrite.js';
import { isZip, readZip } from '../../core/disk/zip.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { BytesSource } from '../../core/disk/source.js';
import * as player from '../../core/sample/player.js';
import { card, button, field, select, number, text, table, lines } from './yamaha-disk-ui.js';
import { itemUndo, itemWatch } from './yamaha-item-undo.js';
import * as F from './yamaha-su700-files.js';
import * as SMP from './yamaha-su700-samples.js';
import * as W from './yamaha-su700-work.js';
import * as HD from './yamaha-su700-hard.js';

const FILES = 'su700-files', STATE = 'su700-state';
const OFFLINE = 'Works on disk images, not live: the SU700 has no MIDI message for songs and samples.';
const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
export const kb = (n) => (n < 1024 * 1024 ? `${Math.ceil(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const REAL_DISK = () => badge('not checked with a real disk yet', 'warn', { title: 'Disks were checked against the operating system of the SU700 in an emulator, not yet with a floppy disk in the unit. Keep a copy of your disks.' });

// ---- What is open -------------------------------------------------------------------------------------------------------
/** { ws, unsaved: Set of songs, no: the song the pages show, scene, bank, tabs, at, grooves } */
export function work(g) {
  if (!g.su700Work) {
    const w = g.su700Work = { ws: W.newWork(), unsaved: new Set(), no: 0, scene: 0, tabs: {}, at: {}, grooves: new WeakMap(), format: '1440' };
    g.leaveGuards?.set(FILES, { asks: () => w.unsaved.size > 0, ask: () => confirmDialog('Leave the SU700', `Not saved to a disk image: ${names(w)}. Leave and lose the changes?`, 'Leave', true) });
  }
  return g.su700Work;
}
const names = (w) => [...w.unsaved].map((x) => (x === 'disk' ? 'the disk' : `song ${W.itemLabel(x)}`)).join(', ');
export const refresh = (g) => g.emit(FILES);
export function mark(g, item) { work(g).unsaved.add(item); g.emit(STATE); }
export function current(g) {
  const w = work(g), x = w.ws.songs[w.no] ?? W.songsOf(w.ws)[0] ?? null;
  if (x) { w.no = x.no; if (!x.song.scenes[w.scene]) w.scene = 0; }
  return x;
}
const PAGES = { song: 'Song', mixer: 'Mixer', effects: 'Effects', samples: 'Samples' };
/** What the head of a page and the note editors say: when an undo changes it, the page is drawn again. */
const headOf = (x) => JSON.stringify([x.name, W.noteGroups(x), x.song.tracks.map((b) => F.sampleName(b))]);
/**
 * A page that is drawn again when the files change. draw(box, again, undo) may return { destroy }. page: a page of the song shown;
 * the four of them have one undo, and undo is the element with its buttons.
 */
export function filesPage(root, g, draw, page = null) {
  const w = work(g), item = () => current(g);
  const undo = page ? itemUndo({ w, page, titles: PAGES, item, W: { snapshot: W.snapshot, putBack: (x, s) => W.putBack(w.ws, x, s) }, nameOf: headOf, phraseOf: () => null, mark: (x) => mark(g, x), refresh: () => refresh(g) }) : null;
  const watch = undo ? itemWatch(undo, item) : null;
  const box = h('div.qy-files');
  root.append(box);
  let inner = null, busy = false, gone = false;
  const render = () => { if (busy || gone) return; busy = true; try { inner?.destroy?.(); inner = null; keepScroll(box, () => { clear(box); inner = draw(box, render, undo?.el ?? null) ?? null; }); } finally { busy = false; } };
  const off = g.on(FILES, () => { if (!gone) { watch?.(); render(); } }), offState = watch ? g.on(STATE, watch) : null;
  watch?.();
  render();
  return { destroy() { gone = true; off?.(); offState?.(); undo?.destroy(); inner?.destroy?.(); } };
}
export function savedBadge(g, item) {
  const el = h('span'), draw = () => { clear(el); if (work(g).unsaved.has(item)) el.append(badge('not saved', 'warn', { title: 'Changed in the editor and not in a disk image yet' })); };
  draw();
  return { el, destroy: g.on(STATE, draw) };
}
export function tabs(g, key, list, redraw) {
  const w = work(g);
  if (!list.some(([k]) => k === w.tabs[key])) w.tabs[key] = list[0][0];
  return h('div.tabs', list.map(([k, l]) => h(`button${w.tabs[key] === k ? '.active' : ''}`, { onclick: () => { w.tabs[key] = k; redraw(); } }, l)));
}
/** The head of a page on one song, or what it shows while no song is open: { el, destroy } and `item`. */
export function songHead(g, title, undo = null, buttons = []) {
  const w = work(g), item = current(g);
  if (!item) return { item, el: h('div', h('div.obj-top', h('h1', title), shortNote(OFFLINE)), h('div.empty', 'No song is open. ', button('Open disk images', () => openFiles(g)), ' ', button('New song', () => addNew(g)))) };
  const saved = savedBadge(g, item);
  const el = h('div.obj-top', h('div.row', h('h1', title), select(W.songsOf(w.ws).map((x) => [x.no, W.itemLabel(x)]), item.no, (no) => { w.no = no; refresh(g); }, { 'aria-label': 'Song' }),
    text(8, item.name, (v) => rename(g, item, v), 'Song name'), saved.el, undo, buttons, REAL_DISK()), shortNote(`${OFFLINE} Open and save on the Disk page.`));
  return { item, el, destroy: saved.destroy };
}
function rename(g, item, v) {
  const w = work(g), name = W.cleanSongName(v);
  if (!name || W.songsOf(w.ws).some((x) => x !== item && x.name === name)) toast(name ? `Another song is named ${name}.` : 'A song needs a name.', 'warn');
  else { item.name = name; mark(g, item); }
  refresh(g);
}
export function addNew(g) {
  const w = work(g), no = W.freeNo(w.ws);
  if (no < 0) { toast('All 20 songs are used.', 'warn'); return; }
  const x = W.newSong(no);
  if (W.songsOf(w.ws).some((y) => y.name === x.name)) x.name = `NEW${String(no + 1).padStart(2, '0')}`;
  W.putSong(w.ws, x); w.no = no; w.unsaved.add(x); refresh(g);
}

// ---- Opening -----------------------------------------------------------------------------------------------------------
/** The files in what was picked: images and ZIP files opened. */
async function unpack(name, bytes, out, dirs) {
  if (isZip(bytes)) {
    const z = await readZip(new BytesSource(bytes, name));
    for (const e of z.entries) if (!e.dir) await unpack(e.name.split('/').pop(), await z.read(e), out, dirs);
  } else if (/\.(img|ima)$/i.test(name) || bytes.length === 720 * 1024 || bytes.length === 1440 * 1024) {
    const { volume } = await openImage(new Blob([bytes]), { name });
    for (const e of await volume.list()) if (e.isDir) dirs.push(e.name); else out.push({ name: (e.shortName ?? e.name).toUpperCase(), date: e.date, bytes: Uint8Array.from(await volume.fileSource(e).read(0, e.size)) });
  } else out.push({ name: name.toUpperCase(), bytes });
}
export async function openFiles(g) {
  const picked = [...await pickFiles('.img,.ima,.hda,.hds,.iso,.bin,.zip,.ssq,.ssp,.dat', true)], files = [], dirs = [], bad = [];
  let hard = null;
  if (!picked.length) return;
  try {
    const hd = await HD.open(picked[0]);
    if (hd) {
      const o = await HD.choices(hd), v = o.length === 1 ? o[0].value : (await formDialog('Open a volume', [{ key: 'v', label: 'Volume', type: 'select', value: o[0].value, options: o }], 'Open'))?.v;
      if (!v) return;
      const got = await HD.read(hd, v, picked[0]);
      files.push(...got.files); bad.push(...got.bad); hard = got.hard;
    } else for (const f of picked) await unpack(f.name, new Uint8Array(await f.arrayBuffer()), files, dirs);
    if (!W.isDisk(files)) throw new Error('There is no SU700 song here. Open an image of an SU700 floppy (all disks of a set together) or hard disk, a ZIP file of floppy images, or .SSQ files with their .SSP files.');
    const { ws, report } = W.readDisk(files), w = work(g), name = hard?.volume ?? picked[0].name.replace(/\.[^.]*$/, '');
    report.push(...bad); ws.hard = hard;
    if (W.songsOf(w.ws).length) {
      const r = await formDialog(`Open ${picked[0].name}`, [{ key: 'how', label: 'Songs in the editor', type: 'select', value: 'add', options: [{ value: 'add', label: 'Keep them, add the new ones' }, { value: 'replace', label: 'Replace them' }] }], 'Open', w.unsaved.size ? `Not saved to a disk image: ${names(w)}.` : '');
      if (!r) return;
      if (r.how === 'add') { const a = W.addSongs(w.ws, ws); for (const x of a.added) w.unsaved.add(x); if (a.added.length) w.no = a.added[0].no; done(a.added.length, [...report, ...a.report]); return; }
    }
    w.ws = ws; ws.name = name; w.unsaved.clear(); w.no = 0; w.scene = 0; done(W.songsOf(ws).length, report);
  } catch (err) { g.error(err, 'Open'); }
  function done(n, report) { refresh(g); toast(`${count(n, 'song')} opened`, 'good'); lines('What to know', [...report, ...dirs.map((d) => `The folder ${d} was not read: the SU700 uses none.`)]); }
}

// ---- Disk page ----------------------------------------------------------------------------------------------------------
export function diskPage(root, g) {
  return filesPage(root, g, (box, render) => {
    const w = work(g), { ws } = w, songs = W.songsOf(ws), act = (what, fn) => async () => { try { await fn(); } catch (err) { g.error(err, what); } };
    const saved = () => { w.unsaved.clear(); refresh(g); };
    const base = () => safeFileName(ws.name || 'SU700');
    const save = act('Save the disk image', async () => {
      const list = W.images(ws, w.format);
      if (list.length === 1) downloadBlob(list[0].bytes, `${base()}-new.img`);
      else { downloadBlob(zipBytes(list.map((x) => ({ name: `${x.name}.img`, bytes: x.bytes }))), `${base()}-set.zip`, 'application/zip'); await dialog('A set of floppies', h('p', `The songs need ${list.length} floppies. The ZIP file holds an image for each. On the SU700 load the volume from disk 1: it asks for the next ones.`)); }
      saved();
    });
    box.append(h('div.obj-top', h('div.row', h('h1', 'Disk'), h('button.btn.small.primary', { onclick: () => openFiles(g), title: 'Images of SU700 floppies (all disks of a set together), a ZIP file of them, the image of a SCSI hard disk, or .SSQ and .SSP files' }, 'Open disk images'), button('New song', () => addNew(g)), REAL_DISK()),
      shortNote('Works on disk images on this computer: write them to a floppy, or copy one from it, with a computer\'s drive. An opened image is never changed; each save is a new file. The SU700 loads and saves a whole volume of up to 20 songs: a floppy (or a set) holds one, a SCSI hard disk many. Use a hard disk image in a SCSI disk emulator. On the SU700: SYSTEM, SCSI CONFIG sets the number of the drive; DISK, LOAD VOLUME, DRIVE=SCSI.')));
    const saveHard = act('Save the hard disk image', async () => {
      const own = ws.hard?.writable, o = [...(own ? [{ value: 'hard', label: `Volume on ${ws.hard.name}` }] : []), ...HD.SIZES.map((x) => ({ value: String(x), label: `New hard disk image, ${x === 1000 ? '1 GB' : `${x} MB`}` }))];
      const r = await formDialog('Save to a hard disk', [{ key: 'name', label: 'Name of the volume', type: 'text', value: HD.volumeName(ws.hard?.volume ?? ws.name), maxlength: 16 }, { key: 'to', label: 'Save as', type: 'select', value: o[0].value, options: o }], 'Save');
      if (!r) return;
      const name = HD.volumeName(r.name), hard = r.to === 'hard' ? ws.hard : null;
      if (hard && name !== hard.volume && await HD.has(hard, name) && !await confirmDialog('Replace the volume', `The hard disk has a volume "${name}" already. Replace it?`, 'Replace', true)) return;
      const out = await HD.save(ws, name, { hard, size: Number(r.to) || 0, file: `${safeFileName(name)}.hda` });
      downloadBlob(out.blob, out.hard.name, 'application/octet-stream'); ws.hard = out.hard; ws.name = name; saved();
      toast(`Saved ${out.hard.name}. ${kb(out.hard.free)} free on it.`, 'good', 5000);
    });
    const number20 = (x) => select(Array.from({ length: F.SONGS }, (_, no) => { const t = ws.songs[no]; return [no, t && t !== x ? `${W.itemLabel(t)} (changes places)` : String(no + 1).padStart(2, '0')]; }), x.no, (no) => { const other = W.renumber(ws, x, no); w.unsaved.add(x); if (other) w.unsaved.add(other); w.no = no; refresh(g); }, { 'aria-label': `Number of ${x.name}` });
    const row = (x) => {
      const used = W.usedTracks(x), lost = used.filter((t) => !x.samples[t]).length, scenes = x.song.used.filter(Boolean).length;
      return [number20(x), h('span', x.name, ' ', w.unsaved.has(x) ? badge('not saved', 'warn') : null), h('span', `${count(used.length, 'track')}, ${count(scenes, 'scene')}, ${kb(x.samples.reduce((n, s) => n + (s ? SMP.sizeOf(s) : 0), 0))} `, lost ? badge(`${count(lost, 'sample')} missing`, 'bad') : null),
        h('td.row.slot-btns', h('a.btn.small.ghost', { href: '#/d/yamaha-su700/files-song', onclick: () => { w.no = x.no; } }, 'Edit'), button('Copy', act('Copy the song', async () => { const c = W.copySong(ws, x); w.unsaved.add(c); refresh(g); }), { title: 'A copy on the next free number' }),
          button(['xmark'], async () => { if (await confirmDialog('Remove the song', `Take ${W.itemLabel(x)} with its samples out of the editor? The opened file is not changed.`, 'Remove', true)) { ws.songs[x.no] = null; w.unsaved.delete(x); w.unsaved.add('disk'); refresh(g); } }, { title: 'Take out of the editor' }))];
    };
    box.append(card(`${songs.length} of 20 songs`, songs.length ? table(['Number', 'Name', 'Holds', ''], songs.map(row)) : h('p.small.muted', 'No songs. Open an image, or start a new song.')));
    if (songs.length) {
      let size = null, why = '';
      try { size = W.use(ws, w.format); } catch (err) { why = err.message; }
      const lost = songs.some((x) => W.usedTracks(x).some((t) => !x.samples[t])), n = size && !size.fits ? W.images(ws, w.format).length : 1;
      box.append(card('Save', h('div.row', field('Floppies', select(Object.values(FLOPPY_FORMATS).map((f) => [f.key, f.label]), w.format, (v) => { w.format = v; render(); })),
        h('button.btn.small.primary', { onclick: save, disabled: !size, title: 'Download new images; the opened ones are not changed' }, n > 1 ? `Save ${n} disk images` : 'Save the disk image'),
        button('Save as files', act('Save as files', async () => { downloadBlob(zipBytes(W.volumeFiles(ws)), `${base()}-files.zip`, 'application/zip'); saved(); }), { title: 'The files of the disk (.SSQ songs, .SSP samples) in a ZIP file', disabled: !size }), button('Save to a hard disk', saveHard, { title: 'As a volume on the image of a SCSI hard disk; the opened image is not changed', disabled: !size }),
        size ? h('span.small.muted', `${kb(size.bytes)}${n > 1 ? `, on ${n} floppies` : ` of ${kb(size.room)}`}`) : badge(why, 'bad'), w.unsaved.size ? badge('not saved', 'warn') : null, lost ? badge('samples are missing: the SU700 will not find them', 'bad') : null),
      h('p.small.muted', 'Loading it replaces all songs in the memory of the SU700.')));
    }
    if (ws.others.length) box.append(card('Other files of the disk', h('p.small.muted', 'They go along when everything fits on one floppy.'), table(['Name', 'Size', ''], ws.others.map((f) => [f.name, kb(f.bytes.length), h('td.row.slot-btns', button('Save', () => downloadBlob(f.bytes, f.name)), button(['xmark'], () => { ws.others = ws.others.filter((x) => x !== f); w.unsaved.add('disk'); refresh(g); }, { title: 'Leave it out' }))]))));
  });
}

// ---- Samples page ---------------------------------------------------------------------------------------------------------
const KINDS = [['phrase', 'Composed loop tracks (CL)'], ['free', 'Free tracks (FR)'], ['loop', 'Loop tracks (LP)']];
async function audioFiles(multiple) {
  const out = [], take = async (name, bytes) => { if (isZip(bytes)) { const z = await readZip(new BytesSource(bytes, name)); for (const e of z.entries) if (!e.dir) await take(e.name.split('/').pop(), await z.read(e)); } else if (/\.(wav|wave|aif|aiff|ssp)$/i.test(name)) out.push({ name, bytes }); };
  for (const f of await pickFiles('.wav,.wave,.aif,.aiff,.ssp,.zip', multiple)) await take(f.name, new Uint8Array(await f.arrayBuffer()));
  return out;
}
const stem = (name) => name.replace(/\.[^.]*$/, '');
const readAny = async (f) => (SMP.isSample(f.bytes) ? { sample: SMP.readSample(f.bytes), own: true, text: '' } : SMP.fromAudio(f.bytes, stem(f.name)));
async function hear(s) { const top = s.bits === 8 ? 128 : 32768; await player.play({ channels: s.channels.map((x) => Float32Array.from(x, (v) => v / top)), rate: s.rate }, { from: s.start, to: s.end + 1 }); }
const holds = (s) => `${s.channels.length === 2 ? 'Stereo' : 'Mono'}, ${s.bits} bit, ${s.rate / 1000} kHz, ${(SMP.framesOf(s) / s.rate).toFixed(2)} s`;

export function samplesPage(root, g) {
  return filesPage(root, g, (box, _render, undo) => {
    const w = work(g), { ws } = w, head = songHead(g, 'Samples', undo), { item } = head;
    box.append(head.el);
    if (!item) return null;
    const act = (what, fn) => async () => { try { await fn(); } catch (err) { g.error(err, what); } };
    w.at.kind ??= 'phrase';
    const add = act('Add samples', async () => {
      const files = await audioFiles(true), report = [];
      let n = 0;
      for (const f of files) {
        const t = Array.from({ length: F.TRACKS }, (_, i) => i).find((i) => F.kindOf(i) === w.at.kind && !F.sampleName(item.song.tracks[i]));
        if (t === undefined) { report.push(`${f.name}: no empty track of this kind is left.`); continue; }
        try { const r = await readAny(f); const s = W.putSample(ws, item, t, r.sample); n++; if (r.text) report.push(`${f.name}: ${r.text}`); if (s.name !== SMP.cleanName(r.sample.name)) report.push(`${f.name} is named ${s.name}.`); } catch (err) { report.push(`${f.name}: ${err.message}`); }
      }
      if (n) { mark(g, item); toast(`${count(n, 'sample')} added`, 'good'); }
      refresh(g); await lines('Changed for the SU700', report);
    });
    const replace = (t) => act('Replace the sample', async () => {
      const [f] = await audioFiles(false);
      if (!f) return;
      const r = await readAny(f), old = F.sampleName(item.song.tracks[t]).trimEnd();
      if (!(await confirmDialog('Replace the sample', `Put ${f.name} in the place of ${old}? The events and values of the track stay.`, 'Replace', true))) return;
      W.putSample(ws, item, t, { ...r.sample, name: r.sample.name || old }); mark(g, item); refresh(g); if (r.text) await lines('Changed for the SU700', [r.text]);
    });
    const row = (t) => {
      const b = item.song.tracks[t], s = item.samples[t], name = F.sampleName(b).trimEnd(), long = F.get(b, F.T.frames) - 1, tempo = F.get(b, F.T.tempo), beats = F.get(b, F.T.beats);
      const range = (a, z) => { try { W.setRange(item, t, a, z); mark(g, item); } catch (err) { toast(err.message, 'warn', 6000); } refresh(g); };
      const start = F.get(b, F.T.start), end = F.get(b, F.T.end);
      return [F.trackName(t), text(8, name, (v) => { W.renameSample(ws, item, t, v); mark(g, item); refresh(g); }, `Name of the sample on ${F.trackName(t)}`), s ? holds(s) : badge('its file is missing', 'bad'),
        number(start, 0, long, (v) => range(v, end), { 'aria-label': `Start on ${F.trackName(t)}` }), number(end, 0, long, (v) => range(start, v), { 'aria-label': `End on ${F.trackName(t)}` }), tempo ? h('span', { title: 'As the SU700 finds them from the length' }, `${(tempo / 10).toFixed(1)}, ${count(beats, 'beat')}`) : '',
        h('td.row.slot-btns', button(['play'], act('Play', () => hear(s)), { disabled: !s, title: 'Hear it on this computer', 'aria-label': 'Hear it' }), button(['file-export', 'Save WAV'], () => downloadBlob(SMP.toWav({ ...s, name }), `${safeFileName(name)}.wav`, 'audio/wav'), { disabled: !s, title: 'Save as a WAV file. Unchanged, it becomes the same sample again' }),
          button(['file-import', 'Replace'], replace(t), { title: 'Put a WAV or AIFF file in its place' }), button(['xmark'], async () => { if (await confirmDialog('Clear the track', `Take ${name} off ${F.trackName(t)}? Its events and its values in every scene go too, as on the SU700.`, 'Clear', true)) { W.clearTrack(item, t); mark(g, item); refresh(g); } }, { title: 'Take off the track' }))];
    };
    const used = W.usedTracks(item);
    box.append(card(null, h('div.row', field('Add to', select(KINDS, w.at.kind, (v) => { w.at.kind = v; })), button('Add WAV files', add, { title: 'WAV, AIFF or .SSP files, or a ZIP file of them: each on the next empty track' }), used.length ? button(['file-export', 'Save all as WAV'], act('Save as WAV files', async () => downloadBlob(zipBytes(used.filter((t) => item.samples[t]).map((t) => ({ name: `${F.trackName(t)} ${F.sampleName(item.song.tracks[t]).trimEnd()}.wav`, bytes: SMP.toWav({ ...item.samples[t], name: F.sampleName(item.song.tracks[t]).trimEnd() }) }))), `${safeFileName(item.name)} samples.zip`, 'application/zip')), { title: 'Every sample of the song in a ZIP file' }) : null),
      h('p.small.muted', 'LP: a loop that follows the tempo in slices. CL: a sound with a pattern that repeats. FR: a sound played anywhere in the song.')),
    card(`${used.length} of 40 tracks`, used.length ? table(['Track', 'Name', 'Holds', ['Start', 'First sample that plays'], ['End', 'Last sample that plays'], ['Tempo', 'Beats per minute'], ''], used.map(row)) : h('p.small.muted', 'No samples yet.')));
    return { destroy() { player.stop(); head.destroy?.(); } };
  }, 'samples');
}
