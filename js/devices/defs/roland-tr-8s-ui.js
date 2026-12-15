// The TR-8S Samples page: the user samples over USB (TR-8S CTRL). List with the memory picture, the detail of one
// sample (play in the browser, name, category, loop, gain, start / end, save, replace in every kit), export (WAV, ZIP,
// the Head Library), delete, and the import of many files at once (files, a folder or Head Library samples: converted,
// named, categorised, placed in free memory, saved, put on a kit), or through the SD card (the folder or a ZIP for the
// unit's own import, then the names, categories, settings and kit applied over USB). Formats and transfers:
// roland-tr-8s-samples.js; design: intdocs/TR8S_SAMPLES.md.

import { h, clear, toast, confirmDialog, dialog, downloadBlob, safeFileName } from '../../core/ui/dom.js';
import { selectField, numberField, switchField } from '../../core/ui/controls.js';
import { parseWav, parseAiff } from '../../core/wav.js';
import { chooseSub } from '../../core/ui/mainlib.js';
import { makePatch, newId } from '../../core/mainlib/format.js';
import { categorize } from '../../core/mainlib/categories.js';
import { deviceTypes } from '../../core/mainlib/devicetypes.js';
import { startTransfer } from '../generic/dumpjob.js';
import * as S from './roland-tr-8s-samples.js';
import * as M from './roland-tr-8s-mem.js';
import * as J from './roland-tr-8s-jobs.js';
import { NAME_CHARS } from './roland-tr-8s-params.js';

// The unit's sample categories as Head Library categories (the others by name)
const LIB_CATEGORY = { 1: 'drums', 2: 'drums', 3: 'drums', 4: 'drums', 5: 'drums', 6: 'drums', 7: 'drums', 8: 'percussion', 9: 'percussion', 10: 'percussion', 11: 'percussion', 12: 'percussion', 13: 'sound-fx', 14: 'vox', 15: 'other-synth', 16: 'other-synth', 17: 'bass' };
const PLAN_KEY = 'midimaster.tr8s.cardImport';
const loadCardPlan = () => { try { return JSON.parse(localStorage.getItem(PLAN_KEY) || 'null'); } catch { return null; } };
const saveCardPlan = (p) => { try { if (p) localStorage.setItem(PLAN_KEY, JSON.stringify(p)); else localStorage.removeItem(PLAN_KEY); } catch { /* storage unavailable */ } };

/** A Head Library sample patch for a TR-8S sample (entry: the device's catalog entry; wav: its WAV bytes). */
export function libraryPatch(entry, slot, catName) {
  const id = newId();
  const r = slot.record;
  const h0 = slot.header;
  const tr8s = { number: slot.tone + 1, category: h0.category, loop: h0.loop ? 1 : 0, gain: r.gain, start: r.start, end: r.end };
  const patch = makePatch({
    name: h0.name, kind: 'sample', device: { id: entry.id, maker: entry.maker, model: entry.model, types: deviceTypes(entry) },
    category: categorize(h0.name, LIB_CATEGORY[h0.category] ?? null), source: { file: entry.model, slot: `Sample ${S.toneLabel(slot.tone)}` },
    settings: { Sample: { Number: S.toneLabel(slot.tone), Category: catName, Length: `${S.frames(r)} frames (${S.seconds(r).toFixed(2)} s)`, Rate: `${r.rate} Hz`, Channels: r.channels === 2 ? 'stereo' : 'mono', Loop: h0.loop ? 'ON' : 'OFF', Gain: S.GAINS[r.gain + 18], Start: String(r.start), End: String(r.end), 'Bit depth': '16 bits' } },
    samples: [{ id, file: `samples/${id}.wav`, name: h0.name, rate: r.rate }],
  });
  return { patch, id, info: { name: h0.name, rate: r.rate, channels: r.channels === 2 ? 2 : 1, device: entry.id, tr8s } };
}

const P = { NAME_CHARS };

const KB = (n) => `${Math.round(n / 1024)} K`;
const MB = (n) => (n / 1048576).toFixed(1);
const secs = (frames, rate) => `${(frames / rate).toFixed(2)} s`;
const rateText = (r) => `${r % 1000 ? (r / 1000).toFixed(1) : r / 1000}k`;
const AUDIO_FILE = /\.(wav|wave|aif|aiff|aifc)$/i;
const COLUMNS = ['No.', 'Name', 'Category', 'Length', 'Rate', 'Ch', 'Memory', 'In kits'];
// a deleted sample's record as it was (the unit's delete clears its address and size)
const recOf = (s) => (s.deleted && S.recoverRecord(s.record)) || s.record;
const SORT_KEYS = [
  (s) => s.tone, (s) => s.header.name.toLowerCase(), (s) => s.header.category, (s) => S.seconds(recOf(s)), (s) => recOf(s).rate,
  (s) => recOf(s).channels, (s) => S.audioBytes(recOf(s)), (s, st) => (st.used.get(s.tone) || []).length,
];

/** A stored (uncompressed) ZIP of [{name, bytes}]. */
export function zipStored(files) {
  const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.bytes);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true); head.setUint16(6, 0x800, true);
    head.setUint32(14, crc, true); head.setUint32(18, f.bytes.length, true); head.setUint32(22, f.bytes.length, true); head.setUint16(26, name.length, true);
    parts.push(new Uint8Array(head.buffer), name, f.bytes);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true);
    c.setUint32(16, crc, true); c.setUint32(20, f.bytes.length, true); c.setUint32(24, f.bytes.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + f.bytes.length;
  }
  const size = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}

export function samplesPage(root, g) {
  const st = {
    slots: null, kits: null, cats: null, used: new Map(), sel: null, checked: new Set(), edits: new Map(), audio: new Map(),
    filter: { cat: -1, unused: false, deleted: false, find: '' }, unit: null, sort: { col: 0, dir: 1 }, imp: null, busy: false, ctx: null, playing: null,
    card: loadCardPlan(), // an SD card import made here and not applied yet (kept in the browser until it is)
  };
  const dev = () => g.deviceId ?? S.DEV;
  const can = () => g.can('sysex') && g.connected;
  // USER01-32 with the name the unit gives them (UTILITY SAMPLE: Category Name), unless it is the default
  const catName = (c) => {
    const own = c >= 21 ? st.cats?.[c - 21]?.trim() : '';
    return own && !/^-*$/.test(own) && own !== S.CATEGORIES[c] ? `${S.CATEGORIES[c]} ${own}` : S.CATEGORIES[c] ?? String(c);
  };
  const catOptions = () => S.CATEGORIES.map((_, i) => ({ value: i, label: catName(i) }));

  /** Run a transfer as a background job (status line, Stop); fn gets the TR-8S io. */
  async function job(title, fn, { quiet = false } = {}) {
    if (st.busy) { toast('A TR-8S transfer is already running.', 'warn'); return null; }
    if (!can()) { toast(g.cannot('sysex') || 'Connect the TR-8S first (TR-8S CTRL as input and output).', 'warn'); return null; }
    st.busy = true;
    render();
    try {
      // one transfer at a time with the other pages' reads (roland-tr-8s-mem.js serial)
      return await M.serial(() => startTransfer(g, { title, run: (io) => fn(S.ioForJob(g, io)), done: quiet ? () => null : undefined }));
    } finally { st.busy = false; render(); }
  }

  async function readCategoryNames(io) {
    const want = 32 * 16;
    const out = new Uint8Array(want);
    let got = 0;
    await new Promise((resolve) => {
      let timer = setTimeout(resolve, 1500);
      const off = io.on((raw) => {
        const p = S.parse(raw);
        if (!p || p.cmd !== 0x12 || p.addr[0] !== 0 || p.addr[1] !== 1) return;
        const o = p.addr[2] * 128 + p.addr[3];
        out.set(p.data.slice(0, Math.max(0, want - o)), o);
        got += p.data.length;
        clearTimeout(timer);
        timer = setTimeout(() => { off(); resolve(); }, got >= want ? 0 : 400);
      });
      io.send(S.rq1([0, 1, 0, 0], want, dev()));
    });
    return got ? Array.from({ length: 32 }, (_, i) => String.fromCharCode(...out.subarray(i * 16, i * 16 + 16)).replace(/[\0\s]+$/, '')) : null;
  }

  async function readAll() {
    const r = await job('Reading the samples', async (io) => {
      const slots = await S.readUserSlots(io, { dev: dev() });
      const kits = await S.readKits(io, { dev: dev() }).catch(() => null);
      const cats = await readCategoryNames(io).catch(() => null);
      // the unit's own count (21-23, OS 3.00): shown beside the editor's, which reads the same slots
      const unit = await S.readUnitCounts(io, { dev: dev() }).catch(() => null);
      return { slots, kits, cats, unit };
    }, { quiet: true });
    if (!r) return;
    Object.assign(st, r);
    // the status bar's sample memory follows every read (imports, deletes, restores and edits read again)
    S.noteMemory(st.slots, st.unit);
    g.renderStatus?.();
    st.used = S.usedBy(st.kits);
    // the user samples' names for the tone lists of the Kit page
    M.tones.user = new Map(st.slots.filter((s) => s.used).map((s) => [s.tone, { name: s.header.name, category: s.header.category }]));
    g.emit?.('refresh');
    st.edits.clear();
    if (st.sel !== null && !st.slots.find((s) => s.tone === st.sel)?.used) st.sel = null;
    render();
  }

  // ------------------------------------------------------------ audio in the browser
  const audioKey = (r) => `${r.address}:${r.size}:${r.channels}:${r.counter}`;
  async function audioOf(slot) {
    const k = audioKey(slot.record);
    if (st.audio.has(k)) return st.audio.get(k);
    const bytes = await job(`Reading ${slot.header.name}`, (io) => S.readAudio(io, slot.record, { dev: dev(), onBytes: (n, t) => io.progress?.(n, t, slot.header.name) }), { quiet: true });
    if (!bytes) return null;
    const a = { bytes, channels: S.pcmToChannels(bytes, slot.record.channels === 2 ? 2 : 1), rate: slot.record.rate };
    st.audio.set(k, a);
    return a;
  }
  async function play(slot) {
    const a = await audioOf(slot);
    if (!a) return;
    const e = edited(slot);
    st.ctx ??= new AudioContext();
    st.playing?.stop?.();
    const n = Math.max(1, e.end - e.start + 1);
    const buf = st.ctx.createBuffer(a.channels.length, n, a.rate);
    a.channels.forEach((c, i) => buf.copyToChannel(c.subarray(e.start, e.end + 1), i));
    const src = st.ctx.createBufferSource();
    src.buffer = buf;
    const gain = st.ctx.createGain();
    gain.gain.value = 10 ** (e.gain / 20);
    src.connect(gain).connect(st.ctx.destination);
    src.start();
    st.playing = src;
    renderDetail();
  }

  /**
   * Play a sample on the TR-8S (the user's choice 4): kit 128 lends its RC for a moment. The editor reads the current
   * kit number and kit 128, makes kit 128 current, puts the sample on RC, plays RC's note, then writes kit 128 back as
   * it was read and selects the kit that was current: nothing is saved, nothing else changes.
   */
  async function playOnUnit(slot) {
    const BORROW = 127; // kit 128
    const RC = 10;
    await job(`Playing ${slot.header.name} on the TR-8S`, async (io) => {
      const opt = { dev: dev(), inQueue: true };
      const state = await M.readArea(io, M.STP, 0, opt);
      const [sys] = await M.readItems(io, M.SYS, 0, 1, opt);
      const at = M.structAt(M.SYS, 'sysMidi').offset;
      const note = M.getField(sys, at + 4 + 2 * RC, 'n2');
      const ch = sys[at + 2] & 15;
      const kitBin = await S.readBlock(io, S.CMD.readKits, [...S.n7(BORROW), ...S.n7(1)], S.KIT_SIZE, { dev: dev() });
      const wait = (ms) => (io.wait ? io.wait(ms) : new Promise((r) => setTimeout(r, ms)));
      try {
        io.send(S.dt1([0x01, 0, 0, 0], [BORROW], dev()));
        io.send(S.instToneMessage(BORROW, RC, slot.tone, dev()));
        await wait(60);
        if (note < 128) {
          io.send([0x90 | ch, note, 110]);
          await wait(Math.min(3000, Math.max(300, Math.round((S.seconds(slot.record) || 0.5) * 1000))));
          io.send([0x80 | ch, note, 0]);
        }
      } finally {
        // put RC back while kit 128 is still the current kit: edits of the current kit live in the unit's edit buffer,
        // which goes back into the kit's memory when another kit is selected (a block write would not reach it; checked
        // on the unit). Its tone first (the unit then resets the tone's parameters), then the parameters as read.
        const k7 = M.fromBinary(M.KIT, kitBin);
        const at = M.structAt(M.KIT, 'instCommon', RC).offset;
        const share = M.structAt(M.KIT, 'instShare', RC).offset;
        for (const m of M.dt1For(M.KIT, BORROW, k7, at, share - at, dev())) io.send(m);
        await wait(80);
        for (const m of M.dt1For(M.KIT, BORROW, k7, share, 48, dev())) io.send(m);
        await wait(80);
        io.send(S.dt1([0x01, 0, 0, 0], [state[0]], dev()));
      }
      return true;
    }, { quiet: true });
  }

  /** The USER01-32 category names (system 00 01 00 00): a box each, the changed ones sent. */
  async function editCategoryNames() {
    const inputs = Array.from({ length: 32 }, (_, i) => h('input.name-input', { type: 'text', maxLength: 16, value: st.cats?.[i] ?? '', spellcheck: false, style: { width: '19ch' } }));
    const body = h('div.col', h('p.small.muted', 'Up to 16 characters each (the unit\'s name characters). Lost at power off until saved on the TR-8S: [WRITE], [VALUE] to System, [ENTER], OK, [ENTER] (no MIDI message saves them).'),
      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '4px 12px' } }, inputs.map((inp, i) => h('label.row.small', h('span.mono', `USER${String(i + 1).padStart(2, '0')}`), inp))));
    if (!(await dialog('Category names', body, [{ label: 'Cancel', value: false }, { label: 'Send to the TR-8S', value: true, primary: true }]))) return;
    const allowed = new Set([...P.NAME_CHARS]);
    const names = inputs.map((inp) => [...inp.value].filter((c) => allowed.has(c)).join('').slice(0, 16));
    const changed = names.map((n, i) => [n, i]).filter(([n, i]) => n !== (st.cats?.[i] ?? ''));
    if (!changed.length) return;
    const ok = await job('Sending category names', async (io) => {
      for (const [n, i] of changed) io.send(S.dt1([0x00, 0x01, Math.floor((i * 16) / 128), (i * 16) % 128], [...n.padEnd(16, ' ')].map((c) => c.charCodeAt(0) & 127), dev()));
      return true;
    }, { quiet: true });
    if (ok) { st.cats = names; render(); toast(`${changed.length} category name${changed.length > 1 ? 's' : ''} sent: save on the TR-8S with [WRITE] > System`, 'good', 6000); }
  }

  // ------------------------------------------------------------ edits (collected, saved with a button)
  const edited = (slot) => ({ name: slot.header.name, category: slot.header.category, loop: slot.header.loop, gain: slot.record.gain, start: slot.record.start, end: slot.record.end, ...(st.edits.get(slot.tone) || {}) });
  function edit(slot, patch) {
    const e = { ...(st.edits.get(slot.tone) || {}), ...patch };
    const base = { name: slot.header.name, category: slot.header.category, loop: slot.header.loop, gain: slot.record.gain, start: slot.record.start, end: slot.record.end };
    for (const k of Object.keys(e)) if (e[k] === base[k]) delete e[k];
    if (Object.keys(e).length) st.edits.set(slot.tone, e); else st.edits.delete(slot.tone);
    renderList();
    renderHead();
    // the detail's Save / Revert follow at once (the detail itself is not redrawn: a name being typed keeps its box)
    if (st.detailButtons?.tone === slot.tone) {
      st.detailButtons.save.disabled = st.busy || !can() || !st.edits.has(slot.tone);
      st.detailButtons.revert.disabled = !st.edits.has(slot.tone);
    }
  }
  async function saveEdits(tones) {
    const list = tones.map((t) => st.slots.find((s) => s.tone === t)).filter(Boolean);
    const ok = await job('Saving sample settings', async (io) => {
      for (const s of list) {
        const e = edited(s);
        const header = S.encodeHeader({ ...s.header, name: e.name, category: e.category, loop: e.loop });
        const record = S.encodeRecord({ ...s.record, gain: e.gain, start: e.start, end: e.end });
        await S.writeRecord(io, s.tone, record, { dev: dev() });
        await S.writeHeader(io, s.tone, header, { dev: dev() });
        await S.saveTones(io, [s.tone], { dev: dev() });
      }
      return true;
    });
    if (ok) await readAll();
  }

  // ------------------------------------------------------------ export, delete
  async function exportTones(tones) {
    const list = tones.map((t) => st.slots.find((s) => s.tone === t)).filter((s) => s?.used);
    if (!list.length) return;
    const total = list.reduce((a, s) => a + S.audioBytes(s.record), 0);
    const files = await job(`Exporting ${list.length} sample${list.length > 1 ? 's' : ''}`, async (io) => {
      const out = [];
      let done = 0;
      for (const s of list) {
        const bytes = await S.readAudio(io, s.record, { dev: dev(), onBytes: (n) => io.progress?.(done + n, total, s.header.name) });
        st.audio.set(audioKey(s.record), { bytes, channels: S.pcmToChannels(bytes, s.record.channels === 2 ? 2 : 1), rate: s.record.rate });
        done += bytes.length;
        out.push({ s, wav: S.wavBytes(s.record, bytes) });
      }
      return out;
    });
    if (!files) return;
    const fname = (s) => `${S.toneLabel(s.tone)} ${safeFileName(s.header.name)}.wav`;
    if (files.length === 1) { downloadBlob(files[0].wav, fname(files[0].s), 'audio/wav'); return; }
    const list2 = files.map(({ s }) => ({ number: s.tone + 1, name: s.header.name, category: S.CATEGORIES[s.header.category], loop: !!s.header.loop, gain: s.record.gain, start: s.record.start, end: s.record.end, rate: s.record.rate, channels: s.record.channels, file: fname(s), kits: (st.used.get(s.tone) || []).map((u) => `${S.kitLabel(u.kit)} ${S.INSTRUMENTS[u.inst]}`) }));
    const zip = zipStored([...files.map(({ s, wav }) => ({ name: fname(s), bytes: wav })), { name: 'samples.json', bytes: new TextEncoder().encode(JSON.stringify(list2, null, 1)) }]);
    downloadBlob(zip, `TR-8S samples ${new Date().toISOString().slice(0, 10)}.zip`);
  }
  async function deleteSelected(tones) {
    const list = tones.map((t) => st.slots.find((s) => s.tone === t)).filter((s) => s?.used);
    if (!list.length) return;
    const inKits = list.filter((s) => st.used.has(s.tone));
    const ok = await confirmDialog(`Delete ${list.length} sample${list.length > 1 ? 's' : ''}`,
      `${list.slice(0, 12).map((s) => `${S.toneLabel(s.tone)} ${s.header.name}`).join(', ')}${list.length > 12 ? ' ...' : ''}. ${inKits.length ? `${inKits.length} of them are used in kits (those instruments go silent). ` : ''}They can be restored (Show: deleted) until another sample takes their memory.`, 'Delete', true);
    if (!ok) return;
    const done = await job('Deleting samples', async (io) => { await S.deleteTones(io, list.map((s) => s.tone), { dev: dev() }); return true; });
    if (done) { for (const s of list) st.checked.delete(s.tone); await readAll(); }
  }
  /** Deleted samples back as they were (their audio is still in the memory until another sample takes it). */
  async function restoreSelected(tones) {
    let rows = S.planRestore(st.slots, tones);
    // the audio itself first: memory erased since the delete (it reads FF) holds nothing to bring back
    if (rows.some((r) => !r.problem)) {
      rows = await job('Checking the deleted samples\' audio', (io) => S.checkRestoreAudio(io, rows, { dev: dev() }), { quiet: true });
      if (!rows) return;
    }
    const ok = rows.filter((r) => !r.problem);
    const bad = rows.filter((r) => r.problem);
    if (!ok.length) { toast(bad.length ? `${S.toneLabel(bad[0].tone)} ${bad[0].slot.header.name}: ${bad[0].problem}.` : 'Tick deleted samples to restore.', 'warn', 8000); return; }
    const yes = await confirmDialog(`Restore ${ok.length} sample${ok.length > 1 ? 's' : ''}`,
      `${ok.slice(0, 12).map((r) => `${S.toneLabel(r.tone)} ${r.header.name}`).join(', ')}${ok.length > 12 ? ' ...' : ''}: back on the TR-8S with their audio, loop, gain, start and end; the category from the name.${bad.length ? ` ${bad.length} cannot come back (${bad[0].problem}).` : ''}`, 'Restore');
    if (!yes) return;
    const n = await job('Restoring samples', (io) => S.restoreTones(io, ok, { dev: dev() }));
    if (n) { for (const r of ok) st.checked.delete(r.tone); toast(`${n} sample${n > 1 ? 's' : ''} restored.`, 'good'); await readAll(); }
  }

  // ------------------------------------------------------------ the Head Library
  /** The ticked samples (or one) as Head Library sample items: WAV + name, category, loop, gain, start / end. */
  async function toLibrary(tones) {
    const list = tones.map((t) => st.slots.find((s) => s.tone === t)).filter((s) => s?.used);
    if (!list.length) return;
    let lib;
    try { lib = await g.host.shell.mainLibrary(); } catch (err) { toast(`The Head Library could not be opened: ${err.message}`, 'bad'); return; }
    const sub = await chooseSub(lib, 'Add to the Head Library', { name: `${g.entry.model} samples`, okLabel: 'Add', device: g.entry });
    if (!sub) return;
    const total = list.reduce((a, s) => a + S.audioBytes(s.record), 0);
    const got = await job(`Reading ${list.length} sample${list.length > 1 ? 's' : ''} for the Head Library`, async (io) => {
      const out = [];
      let done = 0;
      for (const s of list) {
        const k = audioKey(s.record);
        const bytes = st.audio.get(k)?.bytes ?? await S.readAudio(io, s.record, { dev: dev(), onBytes: (n) => io.progress?.(done + n, total, s.header.name) });
        st.audio.set(k, { bytes, channels: S.pcmToChannels(bytes, s.record.channels === 2 ? 2 : 1), rate: s.record.rate });
        done += bytes.length;
        out.push({ s, wav: S.wavBytes(s.record, bytes) });
      }
      return out;
    });
    if (!got) return;
    const items = got.map(({ s, wav }) => ({ ...libraryPatch(g.entry, s, catName(s.header.category)), wav }));
    await lib.addPatches(sub, items.map((x) => x.patch), items.map((x) => ({ id: x.id, bytes: x.wav, info: x.info })));
    toast(`${items.length} sample${items.length > 1 ? 's' : ''} added to the Head Library`, 'good');
  }

  /** Head Library samples into the import list (TR-8S samples keep their name, category and settings). */
  async function fromLibrary() {
    let lib;
    try { lib = await g.host.shell.mainLibrary(); } catch (err) { toast(`The Head Library could not be opened: ${err.message}`, 'bad'); return; }
    const rows = (await lib.allRows()).filter((r) => r.samples > 0);
    if (!rows.length) { toast('No Head Library item holds a sample.', 'warn'); return; }
    const picked = new Set();
    const find = h('input', { type: 'search', placeholder: 'find', oninput: () => draw() });
    const count = h('span.small.muted');
    const box = h('div.table-wrap', { style: { maxHeight: '55vh' } });
    const key = (r) => `${r.sub}/${r.id}`;
    function draw() {
      const q = find.value.trim().toLowerCase();
      const shown = rows.filter((r) => !q || `${r.name} ${r.model} ${r.subName}`.toLowerCase().includes(q));
      clear(box).append(h('table.list.tr8s-table', h('thead', h('tr', h('th', ''), ['Name', 'Device', 'Sub-library'].map((t) => h('th', t)))),
        h('tbody', shown.slice(0, 500).map((r) => h('tr', h('td', h('input', { type: 'checkbox', checked: picked.has(key(r)), onchange: (e) => { if (e.target.checked) picked.add(key(r)); else picked.delete(key(r)); count.textContent = `${picked.size} chosen`; } })),
          h('td', r.name), h('td.small', r.model || ''), h('td.small', r.subName || ''))))));
      count.textContent = `${picked.size} chosen${shown.length > 500 ? ` · ${shown.length} match: the first 500 shown` : ''}`;
    }
    draw();
    const ok = await dialog('Head Library samples', h('div.col', h('div.row', find, count), box), [{ label: 'Cancel', value: false }, { label: 'Add to the import', value: true, primary: true }], { wide: true });
    if (!ok || !picked.size) return;
    const files = [];
    for (const r of rows.filter((x) => picked.has(key(x)))) {
      try {
        const patch = await lib.getPatch(r.sub, r.id);
        for (const smp of patch?.samples || []) {
          const got = await lib.getSample(r.sub, smp.id);
          if (!got) continue;
          const b = got.bytes;
          const decoded = parseWav(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
          const t = got.info?.device === 'roland-tr-8s' ? got.info.tr8s : null;
          files.push({ file: `${r.subName}/${patch.name}`, short: `${patch.name}.wav`, decoded, name: S.cleanName(got.info?.name || smp.name || patch.name), category: t ? t.category : null, settings: t ? { loop: t.loop, gain: t.gain, start: t.start, end: t.end } : null, keepAsIs: !!t });
        }
      } catch (err) { toast(`${r.name}: ${err.message}`, 'warn', 6000); }
    }
    addDecoded(files);
  }

  // ------------------------------------------------------------ replace in every kit
  async function replaceInKits(slot) {
    const others = st.slots.filter((s) => s.used && s.tone !== slot.tone);
    if (!others.length) { toast('There is no other sample to put in its place.', 'warn'); return; }
    const kits = st.used.get(slot.tone) || [];
    const to = h('select', others.map((s) => h('option', { value: s.tone }, `${S.toneLabel(s.tone)} ${s.header.name}`)));
    const body = h('div.col',
      h('p.small', `Every instrument that plays ${S.toneLabel(slot.tone)} ${slot.header.name} gets the sample chosen here, keeping its own settings; each kit changed is saved (WRITE kit, which also saves any other unsaved change of that kit). The current kit stays current.`),
      h('label.field', 'Replace with', to),
      h('p.small.muted', kits.length ? `As read: ${kits.map((u) => `${S.kitLabel(u.kit)} ${st.kits?.[u.kit]?.name || ''} ${S.INSTRUMENTS[u.inst]}`).join(', ')}. The current kit is read again first (its unsaved edits count too).` : 'No kit uses it as read; the current kit is read again first.'));
    if (!(await dialog(`Replace ${slot.header.name} in every kit`, body, [{ label: 'Cancel', value: false }, { label: 'Replace and save', value: true, primary: true }]))) return;
    const target = Number(to.value);
    const res = await job(`Replacing ${slot.header.name}`, (io) => J.replaceTone(io, slot.tone, target, { dev: dev(), progress: (d, t, text) => io.progress?.(d, t, text) }));
    if (!res) return;
    const bad = res.kits.filter((k) => !k.ok);
    if (!res.changes.length) toast('No instrument played it: nothing changed.', 'info');
    else if (bad.length) toast(`Kits ${bad.map((k) => S.kitLabel(k.kit)).join(', ')} did not take the new sample.`, 'bad', 8000);
    else toast(`${res.changes.length} instrument${res.changes.length > 1 ? 's' : ''} in ${res.kits.length} kit${res.kits.length > 1 ? 's' : ''} now play ${S.toneLabel(target)}; the kits are saved.`, 'good', 8000);
    await readAll();
  }

  // ------------------------------------------------------------ the SD card (the unit's own import)
  async function cardFiles() {
    const plan = importPlan();
    const c = S.cardImport(plan, st.slots, { folder: st.imp.folder, kit: st.imp.kit, mode: st.imp.mode });
    if (!c.files.length) { toast('Nothing to put on the card: see the reasons in the list.', 'warn'); return null; }
    return c;
  }
  async function toCardFolder() {
    const c = await cardFiles();
    if (!c) return;
    if (!window.showDirectoryPicker) { toast('This browser cannot write into folders: use Download ZIP, or Chrome / Edge.', 'warn', 6000); return; }
    let dir;
    try { dir = await window.showDirectoryPicker({ mode: 'readwrite', id: 'tr8s-sd' }); } catch { return; }
    // the card itself, or its ROLAND, TR-8S or SAMPLE folder
    const top = String(dir.name || '').toUpperCase();
    const path = [...S.CARD_FOLDER, c.folder];
    const skip = { ROLAND: 1, 'TR-8S': 2, SAMPLE: 3 }[top] ?? 0;
    try {
      for (const p of path.slice(skip)) dir = await dir.getDirectoryHandle(p, { create: true });
      for (const f of c.files) {
        const w = await (await dir.getFileHandle(f.file, { create: true })).createWritable();
        await w.write(f.bytes);
        await w.close();
      }
    } catch (err) { g.error(err, 'Writing to the card'); return; }
    planned(c);
  }
  async function toCardZip() {
    const c = await cardFiles();
    if (!c) return;
    downloadBlob(zipStored(c.files.map((f) => ({ name: f.path, bytes: f.bytes }))), `TR-8S SAMPLE ${c.folder}.zip`);
    planned(c);
  }
  function planned(c) {
    st.card = c.plan;
    saveCardPlan(c.plan);
    st.imp = null;
    toast(`${c.files.length} file${c.files.length > 1 ? 's' : ''} for ${[...S.CARD_FOLDER, c.folder].join('/')}. Import them on the TR-8S, then Check the import here.`, 'good', 10000);
    render();
  }
  async function checkCardImport() {
    const plan = st.card;
    if (!plan) return;
    await readAll();
    if (!st.slots) return;
    const { matches, missing } = S.matchCardImport(plan, st.slots);
    if (!matches.length) { toast(`None of the ${plan.rows.length} samples is on the TR-8S yet (UTILITY > SAMPLE:Import > FOLDER > ${plan.folder}).`, 'warn', 8000); return; }
    const kit = plan.kit;
    const res = await job(`Applying the card import (${matches.length})`, async (io) => {
      await S.applyCardImport(io, matches, { dev: dev() });
      if (kit >= 0) return S.assignTones(io, kit, S.assignPlan(matches.map((m) => ({ tone: m.slot.tone, category: m.row.category })), plan.mode), { dev: dev() });
      return true;
    });
    if (!res) return;
    st.card = missing.length ? { ...plan, rows: missing } : null;
    saveCardPlan(st.card);
    toast(`${matches.length} sample${matches.length > 1 ? 's' : ''} named and set${res.index != null ? `; kit ${S.kitLabel(res.index)} plays them` : ''}${missing.length ? `; ${missing.length} not found yet` : ''}.`, missing.length ? 'warn' : 'good', 10000);
    await readAll();
  }

  // ------------------------------------------------------------ import
  async function addFiles(fileList) {
    const files = [...fileList].filter((f) => AUDIO_FILE.test(f.name));
    if (!files.length) { toast('No WAV or AIFF files there.', 'warn'); return; }
    const rows = [];
    for (const f of files) {
      try {
        const buf = await f.arrayBuffer();
        rows.push({ file: f.webkitRelativePath || f.name, short: f.name, decoded: /\.aif/i.test(f.name) ? parseAiff(buf) : parseWav(buf) });
      } catch (err) { toast(`${f.name}: ${err.message}`, 'warn', 6000); }
    }
    await addDecoded(rows);
  }
  /** Rows for the import list: [{file, short, decoded, name?, category?, settings?, keepAsIs?}] (keepAsIs: a TR-8S
   *  sample from the Head Library, sent at its own rate and length so its start / end fit). */
  async function addDecoded(rows) {
    if (!rows.length) return;
    // the unit's samples (free slots and memory) when it is connected; without it only the SD card path is offered
    if (!st.slots && (can() || g.demo)) await readAll();
    st.imp ??= { rows: [], opts: { halfRate: true, trim: true, mono: false, normalize: false }, kit: -1, mode: 'category', folder: 'IMPORT' };
    for (const r of rows) {
      const opts = r.keepAsIs ? { ...st.imp.opts, halfRate: false, trim: false } : { ...st.imp.opts };
      st.imp.rows.push({ file: r.file, short: r.short, decoded: r.decoded, opts, name: r.name ?? null, category: r.category ?? null, settings: r.settings ?? null, conv: null, key: '' });
    }
    renderImport();
  }
  function convOf(row) {
    const key = JSON.stringify(row.opts);
    if (row.key !== key) { row.conv = S.convert(row.decoded, row.opts); row.key = key; }
    return row.conv;
  }
  // an empty unit stands in for one not read (not connected): the plan then checks only what the unit takes at all
  const NO_UNIT = S.userSlots(Array.from({ length: S.USER_COUNT }, () => new Uint8Array(S.HEADER_SIZE)), Array.from({ length: S.USER_COUNT }, () => new Uint8Array(S.RECORD_SIZE)));
  function importPlan() {
    const files = st.imp.rows.map((r) => ({ name: r.short, decoded: r.decoded, conv: convOf(r), unitName: r.name ?? undefined, category: r.category ?? undefined, settings: r.settings ?? undefined }));
    return S.planImport(files, st.slots ?? NO_UNIT, st.imp.opts);
  }
  async function sendImport() {
    const plan = importPlan();
    if (!plan.count) { toast('Nothing to send: see the reasons in the list.', 'warn'); return; }
    const slots = st.slots;
    const kit = st.imp.kit;
    const mode = st.imp.mode;
    const res = await job(`Importing ${plan.count} sample${plan.count > 1 ? 's' : ''}`, async (io) => {
      const out = await S.importRows(io, plan, slots, { dev: dev() });
      let k = null;
      if (kit >= 0) k = await S.assignTones(io, kit, S.assignPlan(out.map((x) => ({ tone: x.row.tone, category: x.row.category })), mode), { dev: dev() });
      return { out, k };
    });
    if (!res) return;
    toast(`${res.out.length} sample${res.out.length > 1 ? 's' : ''} on the TR-8S${res.k ? `; kit ${S.kitLabel(res.k.index)} ${res.k.name} plays them now` : ''}.`, 'good', 8000);
    st.imp = null;
    await readAll();
  }

  // ------------------------------------------------------------ rendering
  const head = h('div.row');
  const memBar = h('div.tr8s-mem', { title: 'The 51 MiB of user sample memory: each sample takes whole 128 KiB blocks; gaps are free; hatched: deleted samples that can be restored' });
  const note = h('div');
  const impBox = h('div');
  const filters = h('div.row');
  const listBox = h('div.table-wrap.tr8s-list');
  const detail = h('div');
  const folderInput = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => { addFiles(folderInput.files); folderInput.value = ''; } });
  folderInput.setAttribute('webkitdirectory', '');
  const fileInput = h('input', { type: 'file', multiple: true, hidden: true, accept: '.wav,.wave,.aif,.aiff,.aifc,audio/wav,audio/aiff', onchange: () => { addFiles(fileInput.files); fileInput.value = ''; } });
  root.append(h('div.col', head, memBar, note, impBox, filters, listBox, detail, folderInput, fileInput));
  root.addEventListener('dragover', (e) => e.preventDefault());
  root.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files); });

  function renderHead() {
    const m = st.slots ? S.memoryMap(st.slots) : null;
    // the unit's own count (21-23) when read, with the deleted samples' share apart (the status bar shows the same)
    const sum = st.slots ? S.memorySummary(st.slots, st.unit) : null;
    const dis = st.busy || !can();
    const checked = [...st.checked];
    clear(head).append(
      h('b', 'Samples'),
      sum ? h('span.small.muted', { title: [...S.memoryGauges(sum).map((x) => x.title), `Audio ${MB(m.audio)} MiB; ${MB(m.rounding)} MiB lost to the 128 KiB blocks; holes ${MB(m.holes)} MiB, free at the end ${MB(m.tail)} MiB.`].join('\n') },
        `${sum.samples} of ${sum.slots} · free ${MB(sum.free)} of ${MB(sum.total)} MiB${sum.deleted ? ` · deleted ${sum.deleted} (${MB(sum.held)} MiB)` : ''}`) : h('span.small.muted', 'not read yet'),
      st.unit && st.slots ? unitCheck() : null,
      h('span.grow'),
      h('button.btn.small', { disabled: dis, onclick: readAll, title: 'Read the sample list, the kits and the category names from the TR-8S (about 3 s)' }, 'Read'),
      h('button.btn.small', { disabled: st.busy, onclick: () => fileInput.click(), title: 'WAV or AIFF files (or drop them on this page). Without the USB connection: for the SD card' }, 'Import files...'),
      h('button.btn.small', { disabled: st.busy, onclick: () => folderInput.click(), title: 'Every WAV and AIFF file in a folder and its subfolders' }, 'Import a folder...'),
      h('button.btn.small', { disabled: st.busy, onclick: fromLibrary, title: 'Samples kept in the Head Library (a TR-8S sample keeps its name, category and settings)' }, 'From Head Library...'),
      h('button.btn.small', { disabled: dis || !checked.length, onclick: () => exportTones(checked), title: 'The ticked samples as WAV (several: a ZIP with a list of their settings)' }, `Export${checked.length ? ` (${checked.length})` : ''}...`),
      h('button.btn.small', { disabled: dis || !checked.length, onclick: () => toLibrary(checked), title: 'The ticked samples into the Head Library as sample items (WAV, name, category, loop, gain, start, end)' }, 'To Head Library...'),
      st.filter.deleted ? h('button.btn.small', { disabled: dis || !checked.length, onclick: () => restoreSelected(checked), title: 'Bring the ticked deleted samples back (their audio is still in the memory)' }, 'Restore...')
        : h('button.btn.small.danger', { disabled: dis || !checked.length, onclick: () => deleteSelected(checked), title: 'Delete the ticked samples from the TR-8S (the unit\'s own delete: they can be restored until their memory is used again)' }, 'Delete...'),
      st.edits.size ? h('button.btn.small.primary', { disabled: dis, onclick: () => saveEdits([...st.edits.keys()]), title: 'Write and save every changed sample' }, `Save ${st.edits.size} change${st.edits.size > 1 ? 's' : ''}`) : null,
      h('button.btn.small', { disabled: dis || !st.cats, onclick: editCategoryNames, title: 'Name the categories USER01-32 (UTILITY SAMPLE: Category Name), so the unit\'s SAMPLE screen groups your samples by them' }, 'Category names...'),
    );
    clear(memBar);
    if (m) {
      const pct = (a) => `${((a - S.MEM_START) / m.total) * 100}%`;
      // deleted samples that can come back: their memory, hatched (free for the unit)
      for (const r of S.planRestore(st.slots).filter((x) => !x.problem)) {
        const len = S.blocksOf(S.audioBytes(r.record)) * S.BLOCK;
        memBar.append(h('div.tr8s-mem-del', {
          style: { left: pct(r.record.address), width: `calc(${(len / m.total) * 100}% - 1px)` },
          title: `${S.toneLabel(r.tone)} ${r.slot.header.name} (deleted, can be restored): ${KB(len)}`,
        }));
      }
      for (const u of m.used) {
        memBar.append(h('div.tr8s-mem-used' + (u.tone === st.sel ? '.sel' : ''), {
          style: { left: pct(u.start), width: `calc(${((u.end - u.start) / m.total) * 100}% - 1px)` },
          title: `${S.toneLabel(u.tone)} ${st.slots[u.tone - S.USER_FIRST].header.name}: ${KB(u.end - u.start)}`,
          onclick: () => select(u.tone),
        }));
      }
    }
    clear(note);
    if (!can() && !g.demo) note.append(h('div.notice.warn', g.cannot('sysex') || 'Connect the TR-8S (TR-8S CTRL as input and output) to read and write its samples.'));
    // free memory in more than one run: the unit's own Optimize (the steps and what it does in the tooltip)
    const adv = S.optimizeAdvice(sum);
    if (adv) note.append(h('div.notice', { title: adv[1] }, h('span.small', `${adv[0]} `, h('u', 'Optimize'), ' on the TR-8S joins them.')));
    if (st.card) {
      note.append(h('div.notice.row',
        h('span.small', `SD card import planned (${new Date(st.card.made).toLocaleString()}): ${st.card.rows.length} sample${st.card.rows.length > 1 ? 's' : ''} in ${[...S.CARD_FOLDER, st.card.folder].join('/')}. On the TR-8S: UTILITY, SAMPLE:Import, FOLDER, ${st.card.folder}, OK. Then:`),
        h('span.grow'),
        h('button.btn.small.primary', { disabled: dis, onclick: checkCardImport, title: 'Find the imported samples on the TR-8S and give them the planned names, categories, settings and kit' }, 'Check the import'),
        h('button.btn.small', { onclick: () => { st.card = null; saveCardPlan(null); render(); }, title: 'Forget this plan (the samples on the unit stay as they are)' }, 'Forget')));
    }
  }

  /** The unit's own count (21-23) beside the editor's: a mark when they differ. */
  function unitCheck() {
    const u = st.unit;
    const c = S.unitCounts(st.slots);
    const same = u.free === c.free && u.freeSlots === c.freeSlots && u.nextSlot === c.nextSlot;
    return h('span.small' + (same ? '.muted' : '.c-warn'), { title: `The TR-8S itself counts ${S.USER_COUNT - u.freeSlots} samples, ${MB(u.free)} MiB free (largest free run ${MB(u.largest)} MiB), next import into ${u.nextSlot == null ? '-' : S.toneLabel(u.nextSlot)}${same ? ': the same as here' : `; here: ${S.USER_COUNT - c.freeSlots}, ${MB(c.free)} MiB. Read again.`}` }, same ? '✓ unit' : '≠ unit');
  }

  function rowsShown() {
    if (!st.slots) return [];
    const f = st.filter;
    const q = f.find.trim().toLowerCase();
    const rows = st.slots.filter((s) => (f.deleted ? s.deleted : s.used) && (f.cat < 0 || s.header.category === f.cat) && (!f.unused || !st.used.has(s.tone)) && (!q || s.header.name.toLowerCase().includes(q) || S.toneLabel(s.tone).includes(q)));
    const key = SORT_KEYS[st.sort.col];
    return key ? rows.sort((a, b) => { const x = key(a, st); const y = key(b, st); return (x < y ? -1 : x > y ? 1 : a.tone - b.tone) * st.sort.dir; }) : rows;
  }

  function renderFilters() {
    const cat = h('select', { onchange: () => { st.filter.cat = Number(cat.value); renderList(); } }, h('option', { value: -1 }, 'any category'), catOptions().map((o) => h('option', { value: o.value }, o.label)));
    cat.value = String(st.filter.cat);
    clear(filters).append(
      h('span.small', 'Show'), cat,
      h('label.small', h('input', { type: 'checkbox', checked: st.filter.unused, onchange: (e) => { st.filter.unused = e.target.checked; renderList(); } }), ' not in a kit'),
      st.slots?.some((s) => s.deleted) || st.filter.deleted ? h('label.small', { title: 'Samples deleted on the TR-8S: the unit keeps their name and audio until another sample takes the slot or the memory' },
        h('input', { type: 'checkbox', checked: st.filter.deleted, onchange: (e) => { st.filter.deleted = e.target.checked; st.checked.clear(); render(); } }), ` deleted (${st.slots?.filter((s) => s.deleted).length ?? 0})`) : null,
      h('input', { type: 'search', placeholder: 'find', value: st.filter.find, oninput: (e) => { st.filter.find = e.target.value; renderList(); } }),
    );
  }

  function renderList() {
    const rows = rowsShown();
    const all = h('input', { type: 'checkbox', title: 'Tick every sample shown', checked: rows.length && rows.every((s) => st.checked.has(s.tone)), onchange: (e) => { for (const s of rows) { if (e.target.checked) st.checked.add(s.tone); else st.checked.delete(s.tone); } renderList(); renderHead(); } });
    const tbody = h('tbody', rows.map((s) => {
      const e = edited(s);
      const r = recOf(s);
      const kits = st.used.get(s.tone) || [];
      return h('tr' + (s.tone === st.sel ? '.sel' : '') + (s.deleted ? '.muted' : ''), { onclick: (ev) => { if (ev.target.type !== 'checkbox') select(s.tone); } },
        h('td', h('input', { type: 'checkbox', checked: st.checked.has(s.tone), onchange: (ev) => { if (ev.target.checked) st.checked.add(s.tone); else st.checked.delete(s.tone); renderHead(); } })),
        h('td.mono', S.toneLabel(s.tone)),
        h('td', e.name, st.edits.has(s.tone) ? h('span.badge.c-warn', { title: 'Changed here, not saved on the TR-8S yet' }, 'unsaved') : null),
        h('td', catName(e.category)),
        h('td.mono', secs(S.frames(r), r.rate)),
        h('td.mono', rateText(r.rate)),
        h('td', r.channels === 2 ? 'stereo' : 'mono'),
        h('td.mono', KB(S.blocksOf(S.audioBytes(r)) * S.BLOCK)),
        h('td.small', kits.length ? kits.slice(0, 3).map((u) => `${S.kitLabel(u.kit)} ${S.INSTRUMENTS[u.inst]}`).join(', ') + (kits.length > 3 ? ` +${kits.length - 3}` : '') : h('span.muted', '-')),
      );
    }));
    clear(listBox).append(h('table.list.tr8s-table',
      h('thead', h('tr', h('th', all), COLUMNS.map((t, i) => h('th', {
        title: 'Sort by this column (again: the other way)',
        onclick: () => { st.sort = { col: i, dir: st.sort.col === i ? -st.sort.dir : 1 }; renderList(); },
      }, t, st.sort.col === i ? (st.sort.dir > 0 ? ' ▲' : ' ▼') : '')))),
      tbody));
    if (!st.slots) listBox.append(h('p.muted.small', can() || g.demo ? 'Read the samples from the TR-8S (Read).' : 'Not connected.'));
  }

  function select(tone) { st.sel = tone; renderHead(); renderList(); renderDetail(); }

  function waveform(slot, e) {
    const cv = h('canvas.tr8s-wave', { width: 900, height: 110 });
    const a = st.audio.get(audioKey(slot.record));
    const ctx = cv.getContext?.('2d');
    if (!ctx) return cv;
    const W = cv.width;
    const H = cv.height;
    const css = getComputedStyle(document.documentElement);
    ctx.clearRect(0, 0, W, H);
    if (a) {
      const n = a.channels[0].length;
      const rows = a.channels.length;
      ctx.fillStyle = css.getPropertyValue('--accent') || '#4a9';
      a.channels.forEach((c, ci) => {
        const mid = (H / rows) * (ci + 0.5);
        const amp = H / rows / 2 - 2;
        for (let x = 0; x < W; x++) {
          let lo = 0; let hi = 0;
          for (let i = Math.floor((x * n) / W); i < Math.floor(((x + 1) * n) / W); i++) { lo = Math.min(lo, c[i]); hi = Math.max(hi, c[i]); }
          ctx.fillRect(x, mid - hi * amp, 1, Math.max(1, (hi - lo) * amp));
        }
      });
      ctx.fillStyle = css.getPropertyValue('--warn') || '#c80';
      ctx.fillRect((e.start / n) * W, 0, 2, H);
      ctx.fillRect((e.end / n) * W - 2, 0, 2, H);
    } else {
      ctx.fillStyle = css.getPropertyValue('--muted') || '#888';
      ctx.font = '12px sans-serif';
      ctx.fillText('Play here reads the audio from the TR-8S and draws it.', 10, H / 2);
    }
    return cv;
  }

  function renderDetail() {
    clear(detail);
    const s = st.slots?.find((x) => x.tone === st.sel);
    if (!s?.used) return;
    const e = edited(s);
    const r = s.record;
    const frames = S.frames(r);
    const dis = st.busy || !can();
    const name = h('input.name-input', {
      value: e.name, maxlength: S.NAME_LEN, size: 18, title: 'Up to 16 characters: letters, digits, space and ! " # $ % & \' ( ) * + , - . / : ; < = > ? @ [ \\ ] ^ _ ` { | }',
      onchange: () => { name.value = S.cleanName(name.value); edit(s, { name: name.value }); },
    });
    const kits = st.used.get(s.tone) || [];
    detail.append(h('div.card.col',
      h('div.row', h('b.mono', S.toneLabel(s.tone)), h('label.name-field', 'Name', name),
        selectField({ label: 'Category', value: e.category, options: catOptions(), onChange: (v) => edit(s, { category: v }) }),
        switchField({ label: 'Loop', value: e.loop ? 1 : 0, options: [[0, 'OFF'], [1, 'ON']], onChange: (v) => edit(s, { loop: v }) }),
        selectField({ label: 'Gain', value: e.gain + 18, options: S.GAINS.map((t, i) => ({ value: i, label: t })), onChange: (v) => edit(s, { gain: v - 18 }) })),
      waveform(s, e),
      h('div.row',
        numberField({ label: 'Start (frame)', value: e.start, min: 0, max: frames - 1, onChange: (v) => { edit(s, { start: Math.min(v, edited(s).end - 1) }); renderDetail(); } }),
        numberField({ label: 'End (frame)', value: e.end, min: 1, max: frames - 1, onChange: (v) => { edit(s, { end: Math.max(v, edited(s).start + 1) }); renderDetail(); } }),
        h('span.small.muted', `${secs(frames, r.rate)} · ${rateText(r.rate)} · ${r.channels === 2 ? 'stereo' : 'mono'} · ${KB(S.blocksOf(S.audioBytes(r)) * S.BLOCK)}`)),
      h('div.row',
        h('button.btn.small', { disabled: st.busy, onclick: () => play(s), title: 'Play it in the browser with this start, end and gain (read from the TR-8S once)' }, '▶ Play here'),
        h('button.btn.small', { disabled: dis, onclick: () => playOnUnit(s), title: 'Play it on the TR-8S: kit 128 lends its RC for a moment and is put back as it was (nothing is saved)' }, '▶ Play on the TR-8S'),
        h('button.btn.small', { disabled: dis, onclick: () => exportTones([s.tone]) }, 'Export WAV'),
        h('button.btn.small', { disabled: dis, onclick: () => toLibrary([s.tone]), title: 'Add it to the Head Library as a sample item' }, 'To Head Library...'),
        h('button.btn.small', { disabled: dis, onclick: () => replaceInKits(s), title: 'Put another sample in its place on every instrument that plays it (the kits are saved)' }, 'Replace in kits...'),
        (st.detailButtons = { tone: s.tone,
          save: h('button.btn.small.primary', { disabled: dis || !st.edits.has(s.tone), onclick: () => saveEdits([s.tone]), title: 'Write the changes to the TR-8S and save them there' }, 'Save to the TR-8S'),
          revert: h('button.btn.small', { disabled: !st.edits.has(s.tone), onclick: () => { st.edits.delete(s.tone); renderHead(); renderList(); renderDetail(); } }, 'Revert') }).save,
        st.detailButtons.revert,
        h('span.grow'),
        h('span.small.muted', kits.length ? `In kits: ${kits.map((u) => `${S.kitLabel(u.kit)} ${st.kits?.[u.kit]?.name || ''} ${S.INSTRUMENTS[u.inst]}`).join(', ')}` : 'In no kit')),
    ));
  }

  function renderImport() {
    clear(impBox);
    if (!st.imp) return;
    const imp = st.imp;
    const plan = importPlan();
    const free = plan.map.free;
    const optBox = (o, key, label, title) => h('label.small', { title }, h('input', { type: 'checkbox', checked: o[key], onchange: (ev) => { o[key] = ev.target.checked; renderImport(); } }), ` ${label}`);
    const glob = (key, label, title) => h('label.small', { title }, h('input', { type: 'checkbox', checked: imp.opts[key], onchange: (ev) => { imp.opts[key] = ev.target.checked; for (const r of imp.rows) r.opts[key] = ev.target.checked; renderImport(); } }), ` ${label}`);
    const kitSel = h('select', { onchange: () => { imp.kit = Number(kitSel.value); } },
      h('option', { value: -1 }, 'no kit (only import)'),
      (st.kits || Array.from({ length: S.KITS }, (_, index) => ({ index, name: '' }))).map((k) => h('option', { value: k.index }, `kit ${S.kitLabel(k.index)} ${k.name}`)));
    kitSel.value = String(imp.kit);
    const modeSel = h('select', { onchange: () => { imp.mode = modeSel.value; } }, h('option', { value: 'category' }, 'by category (BD on BD ...)'), h('option', { value: 'order' }, 'in order (BD, SD, LT ...)'));
    modeSel.value = imp.mode;
    const body = h('tbody', plan.rows.map((pr, i) => {
      const row = imp.rows[i];
      const asIs = row.decoded.frames * 2 * Math.min(2, row.decoded.channels.length) * (row.decoded.sampleRate > 96000 ? 96000 / row.decoded.sampleRate : 1);
      const nm = h('input', { value: pr.name, maxlength: S.NAME_LEN, size: 16, onchange: () => { row.name = S.cleanName(nm.value); renderImport(); } });
      const cat = h('select', { onchange: () => { row.category = Number(cat.value); renderImport(); } }, catOptions().map((o) => h('option', { value: o.value }, o.label)));
      cat.value = String(pr.category);
      return h('tr',
        h('td.small', { title: row.file }, row.short),
        h('td', nm), h('td', cat),
        h('td.small', optBox(row.opts, 'halfRate', '48k', '96 / 88.2 kHz to 48 / 44.1 kHz'), optBox(row.opts, 'trim', 'trim', 'Cut silence (below -60 dBFS) at both ends'), optBox(row.opts, 'mono', 'mono', 'Mix stereo to mono'), optBox(row.opts, 'normalize', 'norm', 'Raise the peak to full level')),
        h('td.mono.small', `${secs(pr.conv.frames, pr.conv.rate)} ${rateText(pr.conv.rate)} ${pr.conv.channels.length === 2 ? 'st' : 'mo'}`),
        h('td.mono.small', { title: `As the file is: ${KB(S.blocksOf(asIs) * S.BLOCK)}` }, KB(pr.blocks * S.BLOCK), S.blocksOf(asIs) > pr.blocks ? h('span.muted', ` (saves ${KB((S.blocksOf(asIs) - pr.blocks) * S.BLOCK)})`) : null),
        h('td.small', pr.problem ? h('span.c-bad', pr.problem) : `${S.toneLabel(pr.tone)}`),
        h('td', h('button.icon-btn', { title: 'Leave this file out', onclick: () => { imp.rows.splice(i, 1); if (!imp.rows.length) st.imp = null; renderImport(); } }, '✕')),
      );
    }));
    impBox.append(h('div.card.col',
      h('div.row', h('b', `Import ${imp.rows.length} file${imp.rows.length > 1 ? 's' : ''}`), h('span.small.muted', `${plan.count} fit: ${MB(plan.bytes)} of ${MB(free)} MiB free · ${plan.freeSlots + plan.count} free slots`), h('span.grow'),
        glob('halfRate', '96 kHz → 48 kHz', 'Half the memory for 96 kHz files'), glob('trim', 'trim silence', 'Cut silence (below -60 dBFS) at both ends'), glob('mono', 'stereo → mono', 'Mix stereo files to mono: half the memory'), glob('normalize', 'normalize', 'Raise each peak to full level')),
      h('div.table-wrap', { style: { maxHeight: '40vh' } }, h('table.list.tr8s-table', h('thead', h('tr', ['File', 'Name on the TR-8S', 'Category', 'Convert', 'Sent as', 'Memory', 'Slot', ''].map((t) => h('th', t)))), body)),
      plan.rows.some((r) => r.problem) && /memory/.test(plan.rows.find((r) => r.problem)?.problem || '') ? h('div.notice.warn', 'Not enough memory for every file: convert them (96 kHz → 48 kHz, mono), or export and delete samples you do not use.') : null,
      h('div.row', h('span.small', 'Then put them on'), kitSel, modeSel, h('span.small.muted', { title: 'The unit saves the kit and plays it (WRITE kit selects it). At most 11 samples go on a kit.' }, '(saves the kit)'), h('span.grow'),
        h('button.btn.small', { onclick: () => { st.imp = null; renderImport(); } }, 'Cancel'),
        h('button.btn.small.primary', { disabled: st.busy || !can() || !plan.count || !st.slots, onclick: sendImport, title: 'Write the files into free memory and slots over USB and save them on the TR-8S' }, `Send ${plan.count} to the TR-8S`)),
      h('div.row.small',
        h('span', { title: 'Without USB, or as a second way: the files go into ROLAND/TR-8S/SAMPLE/<folder> on the SD card for the unit\'s own import (UTILITY, SAMPLE:Import, FOLDER). Then Check the import here (over USB) gives them the names, categories, settings and kit planned above. The TR-8S\'s folder list stops at folder 389 (seen on the unit): keep fewer folders in SAMPLE.' }, 'Or by the SD card: folder'),
        h('input', { value: imp.folder, maxLength: 16, size: 14, title: 'The folder under ROLAND/TR-8S/SAMPLE (letters, digits, space, _ and -)', onchange: (ev) => { imp.folder = S.cardFolderName(ev.target.value); ev.target.value = imp.folder; } }),
        h('button.btn.small', { disabled: st.busy, onclick: toCardFolder, title: 'Write the WAV files onto the card (pick the card, or its ROLAND, TR-8S or SAMPLE folder): a card reader, or the TR-8S in storage mode (hold SHIFT while connecting USB; MIDI stops meanwhile)' }, 'Write to the SD card...'),
        h('button.btn.small', { disabled: st.busy, onclick: toCardZip, title: 'The WAV files in a ZIP with the ROLAND/TR-8S/SAMPLE/<folder> path: unpack it at the top of the card' }, 'Download ZIP'),
        !st.slots ? h('span.muted', 'The TR-8S is not read: its free memory and slots are not checked.') : null),
    ));
  }

  function render() { renderHead(); renderFilters(); renderList(); renderDetail(); renderImport(); }

  render();
  if (can() || g.demo) readAll();
  const off = g.on?.('refresh', render);
  return { destroy() { off?.(); st.playing?.stop?.(); st.ctx?.close?.(); } };
}
