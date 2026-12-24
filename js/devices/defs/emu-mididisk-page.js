// The MidiDisk page of the SP-12 and the SP-1200: the app is the disk drive (emu-mididisk.js). The disks are images
// kept in the browser (one shelf for both units); one of them is in the drive. The unit starts everything on its own
// panel: this page shows what goes on, asks the drive's questions (format; which sound or segment) and keeps the
// images: new, import from a file, save as a file, protect, delete. The sounds of a sound disk also go out as WAV files,
// and WAV files make a new sound disk (emu-mididisk-wav.js): the image they came from stays as it is.
//
// The drive answers in the MIDI input's own event (station.receive), never from a redraw of this page; the page only
// follows it. A disk changes in two cases: a whole file has arrived from the unit and the unit has ended the work, or
// the user said Format to the question. The content before the last change stays with the disk ("Put back").

import { h, clear, toast, formDialog, confirmDialog, downloadBlob, pickFiles, shortNote, safeFileName } from '../../core/ui/dom.js';
import { library } from '../../core/library.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { MidiDiskDrive, describeDisk, isFrame, BLOCK } from './emu-mididisk.js';
import { functionsOf } from './emu-mididisk-unit.js';
import { exportSounds, diskFromFiles, soundsInfo, useText, SIDECAR } from './emu-mididisk-wav.js';

const SHELF = 'emu-mididisk'; // the library key of the disk images: not a device, so both units share them
const KIND = 'mididisk';
const LAST = 'midimaster.mididisk.disk';
export const MAX_BLOCKS = 2048; // the largest image taken from a file (a full Turbo sound file has 772 blocks)
export const FILE_EXT = '.img'; // the blocks one after the other, 256 bytes each, block 0 first

const remembered = () => { try { return Number(globalThis.localStorage?.getItem(LAST)) || null; } catch { return null; } };
const remember = (id) => { try { if (id) globalThis.localStorage?.setItem(LAST, String(id)); else globalThis.localStorage?.removeItem(LAST); } catch { /* not kept */ } };

/** The demo's shelf: in memory only, so that the stand-in unit's made-up data never joins the user's disks. */
function memoryShelf() {
  const all = new Map(); let next = 1;
  return {
    async list() { return [...all.values()]; },
    async put(e) { const id = next++; all.set(id, { ...e, id }); return id; },
    async update(id, patch) { Object.assign(all.get(id) || {}, patch); },
    async remove(id) { all.delete(id); },
  };
}
const libraryShelf = () => ({
  async list() { return (await library.list(SHELF)).filter((e) => e.kind === KIND); },
  put: (e) => library.put({ ...e, device: SHELF, kind: KIND }),
  update: (id, patch) => library.update(id, patch),
  remove: (id) => library.remove(id),
});

/** Bytes of a file as a disk image: whole blocks. Throws a text for the user when it cannot be one. */
export function imageOf(bytes) {
  if (!bytes.length) throw new Error('The file is empty.');
  if (bytes.length > MAX_BLOCKS * BLOCK) throw new Error(`The file is too large for a disk image (${MAX_BLOCKS} blocks at most).`);
  const out = new Uint8Array(Math.ceil(bytes.length / BLOCK) * BLOCK);
  out.set(bytes);
  return out;
}

const stations = new WeakMap();
/**
 * The drive of one open device with its shelf of disks. Made once for a device context (def.restore, or the page):
 * from then on the app answers the unit, whatever page is shown.
 */
export function stationOf(g) {
  let st = stations.get(g);
  if (!st) { st = new Station(g); stations.set(g, st); }
  return st;
}

class Station {
  constructor(g) {
    this.g = g;
    this.shelf = g.demo ? memoryShelf() : libraryShelf();
    this.disks = []; this.current = null; this.listeners = new Set(); this.question = null;
    this.drive = new MidiDiskDrive({ send: (bytes) => { try { g.transport?.send?.(bytes); } catch (err) { g.error?.(err, 'MidiDisk'); } } });
    this.off = g.transport?.on?.('sysex', (raw) => this.receive(raw)) || null;
    g.on?.('destroyed', () => this.close());
    this.drive.on('commit', (c) => this.commit(c));
    this.drive.on('ask', (a) => this.ask(a));
    this.drive.on('state', () => { if (this.question && this.drive.asking !== this.question.ask) this.unask(); this.changed(); });
    this.ready = this.load().catch((err) => g.error?.(err, 'Opening the MidiDisk disks'));
  }
  receive(raw) { if (isFrame(raw)) this.drive.receive(raw); }
  close() { this.off?.(); this.off = null; this.unask(); this.drive.insert(null); this.listeners.clear(); stations.delete(this.g); }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  changed() { for (const fn of [...this.listeners]) { try { fn(); } catch { /* a page's error is not the drive's */ } } }
  get disk() { return this.disks.find((d) => d.id === this.current) || null; }

  async load() {
    this.disks = (await this.shelf.list()).sort((a, b) => (a.created || 0) - (b.created || 0));
    if (this.g.demo && !this.disks.length) await this.create('Demo disk');
    const last = remembered();
    this.insert(this.disks.some((d) => d.id === last) ? last : this.g.demo ? this.disks[0]?.id ?? null : null);
  }
  /** Put a disk in the drive (null: none). A transfer that is going on is dropped: the drive says so. */
  insert(id) {
    const d = this.disks.find((x) => x.id === id) || null;
    this.current = d ? d.id : null;
    if (!this.g.demo) remember(this.current);
    this.drive.insert(d ? { bytes: d.bytes, protect: !!d.protect } : null);
    this.changed();
  }
  async create(name, bytes = new Uint8Array(0)) {
    const e = { name, bytes: Uint8Array.from(bytes), created: Date.now(), notes: '', protect: false };
    e.id = await this.shelf.put(e);
    this.disks.push(e);
    this.changed();
    return e;
  }
  async rename(id, name) { const d = this.disks.find((x) => x.id === id); if (!d) return; d.name = name; await this.shelf.update(id, { name }); this.changed(); }
  async protect(id, on) {
    const d = this.disks.find((x) => x.id === id); if (!d) return;
    d.protect = !!on; await this.shelf.update(id, { protect: d.protect });
    if (id === this.current && !this.drive.busy) this.drive.insert({ bytes: d.bytes, protect: d.protect });
    this.changed();
  }
  async remove(id) {
    if (id === this.current) this.insert(null);
    this.disks = this.disks.filter((x) => x.id !== id);
    await this.shelf.remove(id);
    this.changed();
  }
  /** The content before the last change, back on the disk (and the present content kept in its place). */
  async putBack(id) {
    const d = this.disks.find((x) => x.id === id); if (!d?.before) return;
    [d.bytes, d.before] = [d.before, d.bytes]; d.rev = (d.rev || 0) + 1;
    await this.shelf.update(id, { bytes: d.bytes, before: d.before });
    if (id === this.current) this.drive.insert({ bytes: d.bytes, protect: !!d.protect });
    this.changed();
  }
  /** The drive's own change of the disk in it: a whole file from the unit, or a format the user allowed. */
  commit({ bytes, why, info }) {
    const d = this.disk; if (!d) return;
    d.before = d.bytes; d.bytes = bytes; d.rev = (d.rev || 0) + 1;
    Promise.resolve(this.shelf.update(d.id, { bytes, before: d.before })).catch((err) => this.g.error?.(err, 'Saving the disk'));
    toast(why === 'format' ? `"${d.name}" is formatted: it is empty.` : `"${d.name}" now holds ${info.summary.toLowerCase()}.`, 'good', 5000);
    this.changed();
  }

  // ---------------------------------------------------------------- the drive's questions
  ask(a) {
    this.unask();
    const d = this.disk, name = d?.name || 'the disk';
    let body, buttons, title;
    if (a.kind === 'format') {
      const info = describeDisk(d?.bytes);
      title = 'Format the disk';
      body = h('div.col',
        h('p', `The unit asks to format "${name}". Format clears this disk in the app. It holds: ${info.summary.toLowerCase()}.`),
        h('p.small.muted', 'The unit waits for the answer. With "Do not format" it shows "Data Read Error".'));
      buttons = [{ label: 'Do not format', value: false }, { label: 'Format', value: true, danger: true }];
    } else {
      const what = a.what === 'segment' ? 'segment' : 'sound';
      const sel = h('select', a.choices.map((c) => h('option', { value: String(c.number) }, c.label)));
      title = `Which ${what} does the unit load?`;
      body = h('div.col',
        h('p', `The unit loads one ${what}, and its request did not arrive whole. Select the ${what} that you selected on the unit.`),
        h('label.field', what === 'segment' ? 'Segment' : 'Sound', sel),
        h('p.small.muted', `A wrong answer loads wrong data into the unit. If the unit shows an error, click "None of these".`));
      buttons = [{ label: 'None of these', value: () => null }, { label: 'Go on', value: () => Number(sel.value), primary: true }];
    }
    const dlg = h('wa-dialog.mm-dialog', { label: title }, body);
    const q = { ask: a, dlg, done: false };
    const finish = (v) => { if (q.done) return; q.done = true; if (this.question === q) this.question = null; a.answer(v); };
    const actions = h('div.actions', { slot: 'footer' });
    for (const b of buttons) {
      actions.appendChild(h(`button.btn${b.primary ? '.primary' : ''}${b.danger ? '.danger' : ''}`, {
        onclick: () => { finish(typeof b.value === 'function' ? b.value() : b.value); dlg.open = false; },
      }, b.label));
    }
    dlg.appendChild(actions);
    // Escape, the close button: "no" to a format, "none" to which one
    dlg.addEventListener('wa-hide', (ev) => { if (ev.target === dlg) finish(a.kind === 'format' ? false : null); });
    dlg.addEventListener('wa-after-hide', (ev) => { if (ev.target === dlg) dlg.remove(); });
    this.question = q;
    document.body.appendChild(dlg);
    dlg.open = true;
  }
  /** The unit went on or gave up: the question is closed without an answer. */
  unask() {
    const q = this.question; if (!q) return;
    this.question = null; q.done = true;
    q.dlg.open = false; q.dlg.remove?.();
  }
}

// ------------------------------------------------------------------------------------------------ the page
const HOW = {
  sp12: {
    steps: 'Press CASSETTE/DISK, the two digits of the function, then {enter} ENTER. At "Insert Disk and Press Enter", press {enter} ENTER again.',
    rows: [['30', 'Format the disk'], ['31', 'Save the sequences'], ['32', 'Save the sounds'], ['33', 'Load the sequences'], ['34', 'Load one segment'], ['35', 'Load the sounds'], ['36', 'Load one sound'], ['37', 'Verify the sequences'], ['38', 'Verify the sounds'], ['39', 'Catalog']],
    note: 'A disk holds one file: the sequences or the sounds. A save replaces what the disk held. NO on the unit ends a function that waits.',
  },
  sp1200: {
    steps: '{power} Switch on the unit and hold DISK. At "1 = Cassette 2 = MidiDisk", press 2. Press the digit of the function, then {enter} ENTER.',
    rows: [['1', 'Seqs: load an SP-12\'s sequences'], ['2', 'Snds: load an SP-12\'s sounds'], ['3', 'MakeDsk: write them to a disk in the unit\'s own drive']],
    note: 'The unit\'s ROM only reads a MidiDisk, and only an SP-12\'s files. Its own software uses its own disk drive.',
  },
};

const blocksText = (n) => `${n} block${n === 1 ? '' : 's'}`;
function statusText(st) {
  const d = st.drive, info = d.info;
  if (d.asking) return 'Waiting for your answer.';
  if (!st.disk) return 'No disk in the drive. The unit shows "Drive Not Ready".';
  if (d.work === 'read') return `Reading: block ${Math.min(d.pos, Math.max(info.need, 1))} of ${info.need}`;
  if (d.work === 'write') return `Writing: ${blocksText(d.written?.size || 0)} so far`;
  if (d.work === 'open') return 'The unit asked for the drive.';
  return 'Ready. Start a function on the unit.';
}

/** def.pages view. model: 'sp12' | 'sp1200'. */
export function midiDiskPage(root, g, model = 'sp12') {
  const st = stationOf(g);
  const status = h('div.mididisk-status', { 'aria-live': 'polite' }), note = h('div.small.muted'), counts = h('div.small.muted');
  const select = h('select', { title: 'The disk that the unit reads and writes', onchange: () => st.insert(Number(select.value) || null) });
  const protect = h('input', { type: 'checkbox', onchange: () => { if (st.disk) st.protect(st.disk.id, protect.checked).catch(fail); } });
  const buttons = h('div.row'), content = h('div.col'), standIn = h('div.col');
  const fail = (err) => g.error?.(err, 'MidiDisk');
  const busy = () => st.drive.busy;
  const names = () => new Set(st.disks.map((d) => d.name));
  const freeName = (base) => { const used = names(); if (!used.has(base)) return base; for (let i = 2; ; i++) if (!used.has(`${base} ${i}`)) return `${base} ${i}`; };

  async function newDisk() {
    const r = await formDialog('New disk', [{ key: 'name', label: 'Name', value: freeName('Disk'), maxlength: 40 }], 'Make');
    if (!r?.name?.trim()) return;
    const d = await st.create(r.name.trim());
    st.insert(d.id);
  }
  async function importFile() {
    const [file] = await pickFiles(`${FILE_EXT},.bin,.dsk,application/octet-stream`);
    if (!file) return;
    let bytes;
    try { bytes = imageOf(new Uint8Array(await file.arrayBuffer())); } catch (err) { toast(`${file.name}: ${err.message}`, 'bad', 7000); return; }
    const info = describeDisk(bytes);
    const d = await st.create(freeName(file.name.replace(/\.[^.]+$/, '') || 'Disk'), bytes);
    toast(info.type === 'other' ? `Imported "${d.name}". It is not a sequence or sound file of these units: the unit shows "Wrong File Type".` : `Imported "${d.name}": ${info.summary.toLowerCase()}.`, info.type === 'other' ? 'warn' : 'good', 6000);
    if (!st.disk && !busy()) st.insert(d.id);
  }
  function saveFile() {
    const d = st.disk; if (!d) return;
    downloadBlob(d.bytes, `${safeFileName(d.name)}${FILE_EXT}`);
  }
  /** The sounds of the disk in the drive as WAV files, in one ZIP file with the text file that keeps the rest. */
  function saveWavs() {
    const d = st.disk; if (!d) return;
    let out;
    try { out = exportSounds(d.bytes, { disk: d.name }); } catch (err) { toast(err.message, 'bad', 7000); return; }
    if (!out.sounds) { toast('This disk holds no user sounds.', 'warn', 5000); return; }
    downloadBlob(zipBytes(out.files), `${safeFileName(d.name)}-sounds.zip`, 'application/zip');
    toast(`Saved ${out.sounds} sound${out.sounds === 1 ? '' : 's'} as WAV in one ZIP file. Keep ${SIDECAR} with the WAV files: it makes the same disk again.`, 'good', 8000);
  }
  /** A new sound disk from WAV files (or from the files of saveWavs()). The disk in the drive gives its settings. */
  async function makeFromWavs() {
    const files = await pickFiles('.wav,.wave,.aif,.aiff,.aifc,.zip,.json', true);
    if (!files.length) return;
    const picked = [];
    for (const f of files) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    const base = st.disk && describeDisk(st.disk.bytes).type === 'sounds' ? st.disk.bytes : null;
    let r;
    try { r = await diskFromFiles(picked, { model, base }); } catch (err) { toast(err.message, 'bad', 12000); return; }
    if (!r) return;
    const d = await st.create(freeName(r.name), r.bytes);
    if (!busy() && !st.drive.asking) st.insert(d.id);
    toast(`Made "${d.name}": ${r.text.charAt(0).toLowerCase()}${r.text.slice(1)}`, 'good', 10000);
  }
  async function rename() {
    const d = st.disk; if (!d) return;
    const r = await formDialog('Rename the disk', [{ key: 'name', label: 'Name', value: d.name, maxlength: 40 }], 'Rename');
    if (r?.name?.trim()) await st.rename(d.id, r.name.trim());
  }
  async function remove() {
    const d = st.disk; if (!d) return;
    const info = describeDisk(d.bytes);
    if (!(await confirmDialog('Delete the disk', `Deletes "${d.name}" from the app (${info.summary.toLowerCase()}). Save it as a file first to keep it.`, 'Delete', true))) return;
    await st.remove(d.id);
  }
  async function putBack() {
    const d = st.disk; if (!d?.before) return;
    const was = describeDisk(d.before), now = describeDisk(d.bytes);
    if (!(await confirmDialog('Put back', `Puts back what "${d.name}" held before the last change (${was.summary.toLowerCase()}). What it holds now (${now.summary.toLowerCase()}) is kept in its place.`, 'Put back'))) return;
    await st.putBack(d.id);
  }
  const button = (label, title, run, { off = false, danger = false } = {}) => h(`button.btn.small${danger ? '.danger' : ''}`, { type: 'button', title, disabled: off, onclick: () => Promise.resolve(run()).catch(fail) }, label);

  function drawContent() {
    clear(content);
    const d = st.disk;
    if (!d) { content.append(h('p.muted', 'No disk in the drive.')); return; }
    const info = describeDisk(d.bytes);
    content.append(h('div', `${info.summary}. ${blocksText(info.blocks)}${info.complete ? '' : ` of ${info.need}: the file is not complete`}.`));
    if (info.type === 'sequences') {
      const segs = info.items.filter((x) => x.kind === 'segment'), songs = info.items.filter((x) => x.kind === 'song');
      if (segs.length) content.append(h('div.table-wrap', h('table.table', h('thead', h('tr', h('th', 'Segment'), h('th', 'Bytes'))), h('tbody', segs.map((x) => h('tr', h('td', x.label), h('td', String(x.bytes))))))));
      if (songs.length) content.append(h('div.small', `Songs: ${songs.map((x) => String(x.number).padStart(2, '0')).join(', ')}`));
      content.append(h('div.small.muted', info.turbo ? 'Saved by a unit with the Turbo memory.' : 'Saved by a unit without the Turbo memory.'));
    } else if (info.type === 'sounds') {
      const snd = soundsInfo(d.bytes);
      if (snd.sounds.length) {
        content.append(h('div.table-wrap', h('table.table',
          h('thead', h('tr', h('th', 'Sound'), h('th', 'Samples'), h('th', 'Seconds'), h('th', { title: 'The sound memory has two parts. The second one is the Turbo memory.' }, 'Memory part'), h('th', { title: 'The end of the sound that the unit repeats, in samples' }, 'Loop'))),
          h('tbody', snd.sounds.map((x) => h('tr', h('td', x.label), h('td', String(x.samples)), h('td', x.seconds), h('td', x.part < 0 ? '-' : String(x.part + 1)), h('td', x.loop ? String(x.loop.samples) : '-')))))));
      }
      content.append(h('div.small', `Memory used: ${useText(snd.use)}.`));
      content.append(h('div.small.muted', 'The unit names its 8 user sounds "User 1" to "User 8".'));
      if (model === 'sp12' && !snd.own && !g.demo) content.append(h('div.notice.warn', 'This disk has no settings for the unit\'s own 24 sounds. Function 35 takes the settings of all 32 sounds from the disk. Load its sounds with function 36.'));
      content.append(
        h('div.row', button('Save sounds as WAV', g.demo ? 'Not in the demo: the stand-in unit\'s data is made up' : 'One WAV file for each user sound, in a ZIP file', saveWavs, { off: !info.complete || !snd.sounds.length || g.demo })),
        shortNote('The WAV files have the unit\'s format: 26.04 kHz, one channel, 12 bits in 16. The ZIP file also holds sounds.json: the settings that a WAV file cannot hold. With it, "Make a disk from WAV files" makes the same disk again.'));
    }
  }
  function draw() {
    const d = st.disk, off = busy() || !!st.drive.asking;
    clear(select).appendChild(h('option', { value: '', selected: !d }, 'No disk'));
    for (const x of st.disks) select.appendChild(h('option', { value: String(x.id), selected: x.id === st.current }, `${x.name} (${describeDisk(x.bytes).summary.toLowerCase()})`));
    select.value = d ? String(d.id) : '';
    select.disabled = off;
    protect.checked = !!d?.protect; protect.disabled = !d || off;
    clear(buttons).append(
      button('New disk', 'An empty disk in the app', newDisk, { off }),
      button('Import file', `A disk image from a file (${FILE_EXT}: the blocks one after the other)`, importFile, { off }),
      button('Save as file', g.demo ? 'Not in the demo: the stand-in unit\'s data is made up' : 'The disk in the drive as a file, to keep it outside the browser', saveFile, { off: !d || !d.bytes.length || g.demo }),
      button('Make a disk from WAV files', 'A new sound disk from WAV files, or from the ZIP file of "Save sounds as WAV". Other sound files are converted to 26.04 kHz, one channel, 12 bits.', makeFromWavs, { off }),
      button('Rename', 'Another name for the disk in the drive', rename, { off: !d || off }),
      button('Put back', 'What the disk held before the last save or format', putBack, { off: !d?.before || off }),
      button('Delete', 'Delete the disk in the drive from the app', remove, { off: !d || off, danger: true }));
    drawContent();
    follow();
  }
  /** What changes while the unit works: the status lines only. */
  function follow() {
    status.textContent = statusText(st);
    note.textContent = st.drive.note || '';
    const c = st.drive.counts;
    counts.textContent = c.read || c.written ? `Blocks read: ${c.read}. Blocks written: ${c.written}.${c.guessed ? ` Requests worked out: ${c.guessed}.` : ''}` : '';
  }
  let shown = '', due = null;
  const onChange = () => {
    // a block is a change too: redraw the lists only when a disk or the drive's work changed
    const key = `${st.current}|${st.disks.map((d) => `${d.id}:${d.name}:${d.rev || 0}:${d.protect ? 1 : 0}`).join(',')}|${busy()}|${!!st.drive.asking}`;
    if (key !== shown) { shown = key; draw(); return; }
    if (due === null) due = setTimeout(() => { due = null; follow(); }, 150);
  };
  const offChange = st.on(onChange);

  // ---------------------------------------------------------------- the demo's unit
  function drawStandIn() {
    const sim = g.transport?.sim;
    if (!g.demo || !sim?.press) return;
    const result = h('div.small');
    const number = h('input', { type: 'number', min: 0, max: 99, value: 24, title: 'The segment (0-99) or the sound (24-31: User 1-8) for "Load one ..."', style: { width: '5em' } });
    const inject = (list) => (list || []).forEach((m, i) => (g.transport._reply ? g.transport._reply(m, 5 + 5 * i) : g.transport.emit('sysex', m)));
    sim.unit.onEnd = () => { result.textContent = `The stand-in unit shows: ${sim.unit.result}`; };
    standIn.append(
      h('div.card.col',
        h('div.card-title', h('h2', 'Stand-in unit (demo)')),
        shortNote('No unit is connected in the demo. These buttons do what the unit\'s panel does. Its sounds and sequences are made up.'),
        h('div.row', functionsOf(model).map((f) => button(f.label, f.arg ? `For ${f.arg} ${f.arg === 'sound' ? '24-31' : '0-99'}: the number beside the buttons` : 'As on the unit\'s panel', () => {
          result.textContent = '';
          const first = sim.press(f.key, f.arg ? Number(number.value) : undefined);
          if (!first) { toast('The stand-in unit is at work. Click NO to end it.', 'warn'); return; }
          inject(first);
        })), h('label.row', h('span.small.muted', 'Number'), number), button('NO', 'Ends a function that waits', () => inject(sim.no()))),
        result));
  }

  const how = HOW[model] || HOW.sp12;
  root.append(
    h('div.grid.cols-2',
      h('div.card.col',
        h('div.card-title', h('h2', 'Drive')),
        shortNote('The app is the unit\'s disk drive. Start every function on the unit: it is the master. Some of the unit\'s requests cannot pass a computer\'s MIDI interface. The drive then goes on by itself after 0.25 s, or asks which sound or segment the unit loads. Keep this browser window in front during a transfer: a hidden window makes those waits longer.'),
        status, note, counts,
        h('label.field', 'Disk in the drive', select),
        h('label.row.check', { title: 'The unit cannot write to a protected disk and cannot format it. It shows "Write Protected".' }, protect, h('span', 'Protected')),
        buttons,
        shortNote('The disks are kept in this browser. Save a disk as a file to keep it outside the browser. A save on the unit replaces what the disk held: "Put back" brings the content before the last change.')),
      h('div.card.col',
        h('div.card-title', h('h2', 'On this disk')),
        content)),
    h('div.card.col',
      h('div.card-title', h('h2', 'On the unit')),
      shortNote(how.steps),
      h('div.table-wrap', h('table.table', h('thead', h('tr', h('th', 'Press'), h('th', 'Function'))), h('tbody', how.rows.map(([k, text]) => h('tr', h('td', k), h('td', text)))))),
      shortNote(how.note)),
    standIn);
  drawStandIn();
  draw();
  Promise.resolve(st.ready).then(() => { shown = ''; onChange(); });
  return { destroy() { offChange(); if (due !== null) clearTimeout(due); } };
}
