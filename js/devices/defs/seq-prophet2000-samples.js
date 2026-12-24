// The Prophet 2000 / 2002 / 2002+ Samples page: the 16 sounds' memory and samples; a sample read by Sample Dump (saved
// as a WAV or a Prophet2012 .p2s file, or added to the Head Library with the sound's settings), a WAV / AIFF file, a
// .p2s file or a Head Library sample sent into a sound at 16, 31 or 42 kHz in 12 bits with its loop (room made in the
// sample memory first when the sound's memory is too small), a sound deleted, its memory recovered; the whole unit
// backed up into a Prophet2012 .p2k file and restored from one. The flows are in seq-prophet2000-format.js (sendSample,
// receiveSample, sendSound, backupAll, restoreAll), checked against the OS in an emulator
// (tools/sequential/check_p2000.mjs). runJob / portIo also serve the editor's copy actions (seq-prophet2000.js).
import { h, clear, toast, formDialog, confirmDialog, downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { parseWav, parseAiff, writeWav, mixToMono, resampleLinear } from '../../core/wav.js';
import { chooseSub } from '../../core/ui/mainlib.js';
import { patchFromObject } from '../patches.js';
import {
  SOUNDS, STAT, RATES, getAddr, halfWords, halfOf, halfTop, memWords, readSound, sendSample, receiveSample, sendSound,
  toWords, fromWords, sdsSeconds, deleteFrame, recoverFrame, memoryCommand, backupAll, restoreAll, writeP2k, parseP2k,
  writeP2s, parseP2s, sdsReceive,
} from './seq-prophet2000-format.js';
import { noteName } from './seq-prophet2000.js';

/** The editor's io over the MIDI port (the transport's SysEx events); each message goes out on its own. */
export function portIo(g) {
  const inbox = [];
  const waiters = new Set();
  const off = g.transport.on('sysex', (raw) => {
    for (const w of waiters) if (w.pred(raw)) { waiters.delete(w); clearTimeout(w.timer); w.resolve(raw); return; }
    inbox.push(raw);
    if (inbox.length > 64) inbox.shift();
  });
  return {
    send: (bytes) => {
      const msgs = Array.isArray(bytes[0]) || bytes[0] instanceof Uint8Array ? bytes : [bytes];
      for (const m of msgs) g.transport.send(Uint8Array.from(m));
    },
    wait: (pred, ms) => new Promise((resolve) => {
      const i = inbox.findIndex(pred);
      if (i >= 0) { resolve(inbox.splice(i, 1)[0]); return; }
      if (ms <= 0) { resolve(null); return; }
      const w = { pred, resolve, timer: setTimeout(() => { waiters.delete(w); resolve(null); }, ms) };
      waiters.add(w);
    }),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    close: () => { off?.(); for (const w of waiters) { clearTimeout(w.timer); w.resolve(null); } waiters.clear(); },
  };
}

/**
 * A transfer with the port to itself: fn(io, progress(f, text)) runs with the editor's other messages held back.
 * ui: {start(title), progress(f, text), end()} (the Samples page's box); without it the busy bar shows the text.
 */
export async function runJob(g, title, fn, ui = null) {
  if (g.p2kJob) { toast('A transfer is already running.', 'warn'); return null; }
  if (!g.connected || !g.transport?.input || !g.transport?.output) { toast('Select both MIDI ports on the Connect page first: this needs both cables.', 'warn'); return null; }
  g.p2kJob = title;
  await g.client.drain?.();
  g.host.exclusive = true;
  ui?.start(title);
  if (!ui) g.setBusy?.(1, title);
  const io = portIo(g);
  try {
    return await fn(io, (f, text) => { if (ui) ui.progress(f, text); else if (text) g.setBusy?.(1, text); });
  } catch (err) { g.error(err, title); return null; } finally {
    io.close(); g.host.exclusive = false; g.p2kJob = null;
    if (ui) ui.end(); else g.setBusy?.(0);
  }
}

const soundLabel = (n) => `${n + 1} (${n < 8 ? 'A' : 'B'})`;
const rateLabel = (srate) => { const r = RATES.find((x) => x[0] === srate); return r ? `${(r[1] / 1000).toFixed(3)} kHz` : `? (${srate})`; };
const nearestRate = (hz) => (hz >= 36000 ? 0x01 : hz >= 23000 ? 0x00 : 0xff);
/** The MIDI unity note of a WAV's 'smpl' chunk (the key the sample was recorded at), or null. */
function wavUnityNote(buf) {
  const v = new DataView(buf);
  for (let p = 12; p + 8 <= v.byteLength;) {
    const id = String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3));
    const size = v.getUint32(p + 4, true);
    if (id === 'smpl' && size >= 16) { const n = v.getUint32(p + 8 + 12, true); return n >= 21 && n <= 108 ? n : null; }
    p += 8 + size + (size & 1);
  }
  return null;
}
const keyOptions = (keep) => [{ value: '', label: keep }, ...Array.from({ length: 88 }, (_, i) => ({ value: String(21 + i), label: `${noteName(21 + i)} (MIDI ${21 + i})` }))];

export function samplesPage(root, g) {
  const st = { sounds: new Array(SOUNDS).fill(null), half: 0x40000, cancel: false };
  const table = h('div');
  const progress = h('div');
  const label = h('div.small');
  const box = h('div.card.col', { hidden: true }, h('div.row', label, h('span.grow'), h('button.btn.small.danger', { onclick: () => { st.cancel = true; } }, 'Cancel')), h('div.progress', progress));
  const halfSel = h('select', { onchange: () => { st.half = Number(halfSel.value); render(); } },
    h('option', { value: String(0x20000) }, '128K words a half (a 256K-word Prophet 2000)'),
    h('option', { value: String(0x40000), selected: true }, '256K words a half (512K words: expanded 2000, 2002, 2002+)'));
  const ui = {
    start: (title) => { st.cancel = false; box.hidden = false; label.textContent = title; progress.style.width = '0%'; },
    progress: (f, text) => { progress.style.width = `${Math.round(f * 100)}%`; if (text) label.textContent = text; },
    end: () => { box.hidden = true; },
  };
  const job = (title, fn) => runJob(g, title, fn, ui);
  const cancelled = () => st.cancel;
  const base = () => safeFileName(g.entry.model);

  async function readAll() {
    await job('Reading the 16 sounds', async (io, prog) => {
      for (let n = 0; n < SOUNDS; n++) { st.sounds[n] = await readSound(io, n); prog((n + 1) / SOUNDS, `Reading sound ${n + 1}`); }
      st.half = halfWords(st.sounds);
      halfSel.value = String(st.half);
    });
    render();
  }

  async function saveWav(n) {
    const r = await job(`Reading the sample of sound ${n + 1}`, (io, prog) => receiveSample(io, n, { ch: g.channel ?? 0, onProgress: (f) => prog(f, `Receiving sound ${n + 1}: ${Math.round(f * 100)} %`), cancelled }));
    if (!r) return null;
    st.sounds[n] = r.record;
    render();
    return r;
  }
  async function toWav(n) {
    const r = await saveWav(n);
    if (!r) return;
    downloadBlob(writeWav([fromWords(r.words)], r.rate, r.loop), `${base()}_sound_${n + 1}.wav`, 'audio/wav');
    toast(`Sound ${n + 1}: ${r.words.length} words at ${r.rate} Hz`, 'good');
  }
  async function allWavs() {
    const out = await job('Saving every sample as WAV', async (io, prog) => {
      const files = [];
      for (let n = 0; n < SOUNDS; n++) st.sounds[n] = await readSound(io, n);
      const todo = st.sounds.map((d, n) => (d[44] & STAT.SAMPLED ? n : -1)).filter((n) => n >= 0);
      for (const [i, n] of todo.entries()) {
        const r = await receiveSample(io, n, { ch: g.channel ?? 0, cancelled, onProgress: (f) => prog((i + f) / todo.length, `Receiving sound ${n + 1}`) });
        files.push([n, writeWav([fromWords(r.words)], r.rate, r.loop)]);
      }
      return files;
    });
    render();
    if (!out) return;
    for (const [n, wav] of out) downloadBlob(wav, `${base()}_${String(n + 1).padStart(2, '0')}.wav`, 'audio/wav');
    toast(`${out.length} WAV files saved`, 'good');
  }
  async function toP2s(n) {
    const r = await job(`Reading sound ${n + 1}`, async (io, prog) => {
      const rec = await readSound(io, n);
      const { words } = await sdsReceive(io, n, { ch: g.channel ?? 0, cancelled, onProgress: (f) => prog(f, `Receiving sound ${n + 1}: ${Math.round(f * 100)} %`) });
      return { rec, words };
    });
    if (!r) return;
    st.sounds[n] = r.rec;
    render();
    downloadBlob(writeP2s(r.rec, r.words, `Sound ${n + 1}`), `${base()}_sound_${n + 1}.p2s`);
  }
  async function toLibrary(n) {
    const r = await saveWav(n);
    if (!r) return;
    let lib;
    try { lib = await g.host.shell.mainLibrary(); } catch (err) { toast(`The Head Library could not be opened: ${err.message}`, 'bad'); return; }
    const sub = await chooseSub(lib, 'Add to the Head Library', { name: `${g.entry.model} sounds`, okLabel: 'Add', device: g.entry });
    if (!sub) return;
    const obj = g.def.objects.find((o) => o.key === 'sound');
    const patch = patchFromObject(g.entry, g.def, obj, r.record, { name: `Sound ${n + 1}`, source: { file: g.entry.model, slot: `Sound ${n + 1}` } });
    const id = `${patch.id}-s`;
    patch.samples = [{ id, file: `${id}.wav`, name: `Sound ${n + 1}`, rate: r.rate }];
    await lib.addPatches(sub, [patch], [{ id, bytes: new Uint8Array(writeWav([fromWords(r.words)], r.rate, r.loop)), info: { name: `Sound ${n + 1}`, rate: r.rate, loop: r.loop, device: g.entry.id } }]);
    toast(`Sound ${n + 1} added to the Head Library with its sample`, 'good');
  }

  /** a file's channels (at `fileRate`, loop in file frames) into sound n; root: the file's key (MIDI note) or null */
  async function sendAudio(n, channels, fileRate, loop, title, root = null) {
    const dflt = nearestRate(fileRate);
    const fields = [
      { key: 'rate', label: 'Sample rate on the Prophet', type: 'select', value: String(dflt), options: RATES.map(([v, hz]) => ({ value: String(v), label: `${(hz / 1000).toFixed(3)} kHz (about ${Math.ceil(sdsSeconds(Math.round(channels[0].length * (hz / fileRate))))} s to send)` })) },
      { key: 'root', label: 'Root key (the key it was recorded at)', type: 'select', value: root ? String(root) : '', options: keyOptions('Keep the sound\'s') },
    ];
    if (channels.length > 1) fields.push({ key: 'chan', label: 'Channels', type: 'select', value: 'mix', options: [{ value: 'mix', label: 'Both, mixed' }, { value: '0', label: 'Left only' }, { value: '1', label: 'Right only' }] });
    const r = await formDialog(`Send ${title} to sound ${n + 1}`, fields, 'Send', `${channels[0].length} frames at ${fileRate} Hz${loop ? `, a loop ${loop.start}-${loop.end}` : ''}. The sample is made 12-bit. If sound ${n + 1}'s memory is too small, the Prophet first deletes the sound and gives it new memory at the top of its half (a few seconds).`);
    if (!r) return;
    const f32 = channels.length > 1 && r.chan !== 'mix' ? channels[Number(r.chan)] : mixToMono(channels);
    const srate = Number(r.rate);
    const hz = RATES.find((x) => x[0] === srate)[1];
    const ratio = hz / fileRate;
    const words = toWords(resampleLinear(f32, fileRate, hz));
    const lp = loop ? { start: Math.round(loop.start * ratio), end: Math.min(words.length - 1, Math.round(loop.end * ratio)) } : null;
    const res = await job(`Sending to sound ${n + 1}`, (io, prog) => sendSample(io, n, words, {
      rate: srate, loop: lp, ch: g.channel ?? 0, sounds: st.sounds, rootKey: r.root ? Number(r.root) : null,
      status: (t) => prog(0, t), onProgress: (f) => prog(f, `Sending to sound ${n + 1}: ${Math.round(f * 100)} %`), cancelled,
    }));
    if (!res) return;
    st.sounds[n] = res.record;
    render();
    toast(res.cancelled ? `Sound ${n + 1}: its memory took ${res.words} of ${words.length} words` : `Sound ${n + 1}: ${words.length} words sent`, res.cancelled ? 'warn' : 'good', 5000);
  }
  async function sendP2s(n, file) {
    let s;
    try { s = parseP2s(new Uint8Array(await file.arrayBuffer())); } catch (err) { g.error(err, file.name); return; }
    if (!(s.sound[44] & STAT.SAMPLED) || !s.words.length) { toast('That .p2s file holds no sample.', 'warn'); return; }
    if (!(await confirmDialog('Send a Prophet2012 sound', `Send "${s.name || file.name}" (${s.words.length} words at ${rateLabel(s.sound[72])}, with its settings, loops, root key and map slots) into sound ${n + 1}?`, 'Send'))) return;
    const rec = await job(`Sending to sound ${n + 1}`, (io, prog) => sendSound(io, n, s.sound, s.words, {
      ch: g.channel ?? 0, sounds: st.sounds, status: (t) => prog(0, t), onProgress: (f) => prog(f, `Sending to sound ${n + 1}: ${Math.round(f * 100)} %`), cancelled,
    }));
    if (!rec) return;
    st.sounds[n] = rec;
    render();
    toast(`Sound ${n + 1}: "${s.name || file.name}" sent`, 'good');
  }
  async function sendFile(n) {
    const [file] = await pickFiles('.wav,.aif,.aiff,.p2s,audio/wav,audio/aiff');
    if (!file) return;
    if (/\.p2s$/i.test(file.name)) { await sendP2s(n, file); return; }
    let a, root = null;
    try {
      const buf = await file.arrayBuffer();
      a = /\.aif/i.test(file.name) ? parseAiff(buf) : parseWav(buf);
      if (!/\.aif/i.test(file.name)) root = wavUnityNote(buf);
    } catch (err) { g.error(err, file.name); return; }
    await sendAudio(n, a.channels, a.sampleRate, a.loop, file.name, root);
  }
  async function fromLibrary(n) {
    let lib;
    try { lib = await g.host.shell.mainLibrary(); } catch (err) { toast(`The Head Library could not be opened: ${err.message}`, 'bad'); return; }
    if (!lib.subs().length) { toast('The Head Library has no sub-libraries yet.', 'warn'); return; }
    const sub = await chooseSub(lib, 'Send a Head Library sample', { allowNew: false, okLabel: 'Next', device: g.entry });
    if (!sub) return;
    const rows = (await lib.getSub(sub)).patches.filter((p) => p.samples);
    if (!rows.length) { toast('No patch of that sub-library holds a sample.', 'warn'); return; }
    const r = await formDialog('Send a Head Library sample', [{ key: 'id', label: 'Patch', type: 'select', value: rows[0].id, options: rows.map((p) => ({ value: p.id, label: `${p.name} (${p.model})` })) }], 'Next');
    if (!r) return;
    const patch = await lib.getPatch(sub, r.id);
    const s = patch?.samples?.[0];
    const bytes = s && (await lib.getSample(sub, s.id));
    if (!bytes) { toast('The sample file was not found.', 'warn'); return; }
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const a = parseWav(buf);
    await sendAudio(n, a.channels, a.sampleRate, a.loop, patch.name, wavUnityNote(buf));
  }
  async function memCommand(n, kind) {
    const what = kind === 'delete' ? `Delete sound ${n + 1}? Its sample memory is freed and the sounds above it move down.` : `Recover the unused memory of sound ${n + 1} (before its start and after its end)? The sounds above it move down.`;
    if (!(await confirmDialog(kind === 'delete' ? 'Delete' : 'Recover memory', what))) return;
    await job(`${kind === 'delete' ? 'Deleting' : 'Recovering'} sound ${n + 1}`, async (io) => {
      await memoryCommand(io, kind === 'delete' ? deleteFrame(n) : recoverFrame(n), kind === 'delete' ? 'the delete' : 'recovering the memory');
      for (let k = 0; k < SOUNDS; k++) if (halfOf(k) === halfOf(n)) st.sounds[k] = await readSound(io, k);
    });
    render();
  }

  // ---------------------------------------------------------- the whole unit (Prophet2012's Transfer to PC / to Prophet)
  async function backup() {
    const b = await job('Backing up the Prophet', (io, prog) => backupAll(io, { ch: g.channel ?? 0, cancelled, status: (t) => prog(0, t), onProgress: (f) => prog(f) }));
    if (!b) return;
    st.sounds = b.sounds.slice();
    render();
    downloadBlob(writeP2k({ ...b, names: b.sounds.map((_, n) => `Sound ${n + 1}`) }), `${base()}_backup.p2k`);
    toast('Backup saved (.p2k: it opens in Prophet2012 too)', 'good', 5000);
  }
  async function restore() {
    const [file] = await pickFiles('.p2k');
    if (!file) return;
    let b;
    try { b = parseP2k(new Uint8Array(await file.arrayBuffer())); } catch (err) { g.error(err, file.name); return; }
    const sampled = b.sounds.filter((d, n) => d[44] & STAT.SAMPLED && b.words[n]?.length);
    const words = b.sounds.reduce((a, d, n) => a + (d[44] & STAT.SAMPLED && b.words[n]?.length ? getAddr(d, 41) - getAddr(d, 20) + 1 : 0), 0);
    const ok = await confirmDialog('Restore the whole Prophet', `This deletes all sample memory on the Prophet and replaces every sound, sample, map and preset with ${file.name}: ${sampled.length} samples, ${words} words (about ${Math.ceil(sdsSeconds(words) / 60) + 1} minutes).`, 'Restore', true);
    if (!ok) return;
    const done = await job('Restoring the Prophet', async (io, prog) => {
      await restoreAll(io, b, { ch: g.channel ?? 0, half: st.half, cancelled, status: (t) => prog(0, t), onProgress: (f) => prog(f) });
      for (let n = 0; n < SOUNDS; n++) st.sounds[n] = await readSound(io, n);
      return true;
    });
    render();
    if (done) toast(`${file.name} restored`, 'good', 5000);
  }

  function render() {
    clear(table);
    const halves = [0, 1].map((hf) => {
      const top = halfTop(st.sounds, hf, st.half);
      const known = st.sounds.slice(hf * 8, hf * 8 + 8).every(Boolean);
      return known ? `half ${hf ? 'B' : 'A'}: ${top - hf * st.half} words used, ${(hf + 1) * st.half - top} free` : `half ${hf ? 'B' : 'A'}: read the sounds to see`;
    });
    table.append(
      h('div.small.muted', halves.join('; ')),
      h('table.table',
        h('tr', ['Sound', 'Status', 'Memory', 'Sample', 'Rate', 'Loop', ''].map((t) => h('th', t))),
        st.sounds.map((d, n) => {
          if (!d) return h('tr', h('td', soundLabel(n)), h('td.muted', { colSpan: 5 }, 'not read'), h('td', actions(n, null)));
          const stt = d[44];
          const b = getAddr(d, 20);
          const len = getAddr(d, 38) - getAddr(d, 23) + 1;
          const hz = RATES.find((x) => x[0] === d[72])?.[1] ?? 31250;
          const nw = { style: 'white-space:nowrap' };
          return h('tr',
            h('td', nw, soundLabel(n)),
            h('td', nw, !(stt & STAT.NOT_DELETED) ? 'deleted' : stt & STAT.SAMPLED ? 'sampled' : 'empty'),
            h('td.mono', { ...nw, title: 'Words of sample memory, where they start' }, stt & STAT.NOT_DELETED ? `${memWords(d)} @ ${b.toString(16).toUpperCase()}h` : '-'),
            h('td.mono', { ...nw, title: 'Words from START to END' }, stt & STAT.SAMPLED ? `${len} (${(len / hz).toFixed(2)} s)` : '-'),
            h('td', nw, rateLabel(d[72])),
            h('td', nw, stt & STAT.SUSTAIN_LOOP ? `${getAddr(d, 26) - getAddr(d, 23)}-${getAddr(d, 29) - getAddr(d, 23)}` : 'off'),
            h('td', actions(n, d)));
        })));
  }
  function actions(n, d) {
    const sampled = d && d[44] & STAT.SAMPLED;
    return h('div.row',
      h('button.btn.small', { disabled: !sampled, title: 'Read the sample by Sample Dump and save it as a WAV file (start to end, the sustain loop as its loop)', onclick: () => toWav(n) }, 'Save WAV'),
      h('button.btn.small', { disabled: !sampled, title: 'Read the sound and its sample memory and save them as a Prophet2012 sound file (.p2s)', onclick: () => toP2s(n) }, 'Save .p2s'),
      h('button.btn.small', { disabled: !sampled, title: 'Read the sample and add the sound with it to the Head Library', onclick: () => toLibrary(n) }, 'To Head Library'),
      h('button.btn.small', { title: 'Send a WAV, AIFF or Prophet2012 .p2s file into this sound', onclick: () => sendFile(n) }, 'Send file'),
      h('button.btn.small', { title: 'Send a sample from the Head Library into this sound', onclick: () => fromLibrary(n) }, 'From Head Library'),
      h('button.btn.small', { title: 'Free the unused memory before the start and after the end', disabled: !d, onclick: () => memCommand(n, 'recover') }, 'Recover'),
      h('button.btn.small.danger', { title: 'Delete the sound and free its memory', onclick: () => memCommand(n, 'delete') }, 'Delete'));
  }

  root.append(
    h('h1', 'Samples'),
    h('div.sub', { title: 'Sample Dump with the Prophet\'s handshake: about 4 seconds for a second of 31 kHz sound over MIDI.' }, 'The 16 sounds\' samples: read them, send WAV / AIFF / .p2s files or Head Library samples into them. Both MIDI cables are needed.'),
    h('div.card.col',
      h('div.row',
        h('button.btn.primary', { onclick: readAll }, 'Read the 16 sounds'),
        h('button.btn', { title: 'Every sampled sound as a WAV file (named _01 to _16)', onclick: allWavs }, 'Save all WAV'),
        h('button.btn', { title: 'Every sound, sample, map and preset into one Prophet2012 data file (.p2k); it can take many minutes', onclick: backup }, 'Back up all (.p2k)'),
        h('button.btn.danger', { title: 'Replace everything on the Prophet with a .p2k file (made here or by Prophet2012)', onclick: restore }, 'Restore (.p2k)'),
        h('label.field', 'Sample memory', halfSel)),
      h('div.small.muted', 'Sounds 1-8 live in memory half A, 9-16 in half B. On a Prophet with two memories (1M words) the one selected on the unit is used.')),
    box, table);
  render();
  return { destroy() { st.cancel = true; } };
}
