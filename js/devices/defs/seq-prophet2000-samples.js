// The Prophet 2000 / 2002 / 2002+ Samples page: the 16 sounds' memory and samples; a sample read by Sample Dump (saved
// as a WAV or added to the Head Library with the sound's settings), a WAV / AIFF file or a Head Library sample sent
// into a sound at 16, 31 or 42 kHz in 12 bits with its loop (room made in the sample memory first when the sound's
// memory is too small), a sound deleted, its memory recovered. The flows are in seq-prophet2000-format.js
// (sendSample, receiveSample), checked against the OS in an emulator (tools/sequential/check_p2000.mjs).
import { h, clear, toast, formDialog, confirmDialog, downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { parseWav, parseAiff, writeWav, mixToMono, resampleLinear } from '../../core/wav.js';
import { chooseSub } from '../../core/ui/mainlib.js';
import { patchFromObject } from '../patches.js';
import {
  SOUNDS, STAT, RATES, getAddr, halfWords, halfOf, halfTop, memWords, readSound, sendSample, receiveSample,
  toWords, fromWords, sdsSeconds, deleteFrame, recoverFrame,
} from './seq-prophet2000-format.js';

/** The editor's io over the MIDI port (the transport's SysEx events). */
function portIo(g) {
  const inbox = [];
  const waiters = new Set();
  const off = g.transport.on('sysex', (raw) => {
    for (const w of waiters) if (w.pred(raw)) { waiters.delete(w); clearTimeout(w.timer); w.resolve(raw); return; }
    inbox.push(raw);
    if (inbox.length > 64) inbox.shift();
  });
  return {
    send: (bytes) => { const flat = Array.isArray(bytes[0]) || bytes[0] instanceof Uint8Array ? bytes.flatMap((m) => [...m]) : [...bytes]; g.transport.send(Uint8Array.from(flat)); },
    wait: (pred, ms) => new Promise((resolve) => {
      const i = inbox.findIndex(pred);
      if (i >= 0) { resolve(inbox.splice(i, 1)[0]); return; }
      const w = { pred, resolve, timer: setTimeout(() => { waiters.delete(w); resolve(null); }, ms) };
      waiters.add(w);
    }),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    close: () => { off?.(); for (const w of waiters) { clearTimeout(w.timer); w.resolve(null); } waiters.clear(); },
  };
}

const soundLabel = (n) => `${n + 1} (${n < 8 ? 'A' : 'B'})`;
const rateLabel = (srate) => { const r = RATES.find((x) => x[0] === srate); return r ? `${(r[1] / 1000).toFixed(3)} kHz` : `? (${srate})`; };
const nearestRate = (hz) => (hz >= 36000 ? 0x01 : hz >= 23000 ? 0x00 : 0xff);

export function samplesPage(root, g) {
  const st = { sounds: new Array(SOUNDS).fill(null), half: 0x40000, cancel: false, busy: false };
  const table = h('div');
  const progress = h('div');
  const label = h('div.small');
  const box = h('div.card.col', { hidden: true }, h('div.row', label, h('span.grow'), h('button.btn.small.danger', { onclick: () => { st.cancel = true; } }, 'Cancel')), h('div.progress', progress));
  const halfSel = h('select', { onchange: () => { st.half = Number(halfSel.value); render(); } },
    h('option', { value: String(0x20000) }, '128K words a half (a 256K-word Prophet 2000)'),
    h('option', { value: String(0x40000), selected: true }, '256K words a half (512K words: expanded 2000, 2002, 2002+)'));

  async function job(title, fn) {
    if (st.busy) { toast('A transfer is already running.', 'warn'); return null; }
    if (!g.connected || !g.transport?.input || !g.transport?.output) { toast('Choose both MIDI ports on the Connect page first: samples need both cables.', 'warn'); return null; }
    st.busy = true; st.cancel = false;
    await g.client.drain?.();
    g.host.exclusive = true;
    box.hidden = false; label.textContent = title; progress.style.width = '0%';
    const io = portIo(g);
    try {
      return await fn(io, (f, text) => { progress.style.width = `${Math.round(f * 100)}%`; if (text) label.textContent = text; });
    } catch (err) { g.error(err, title); return null; } finally {
      io.close(); g.host.exclusive = false; st.busy = false; box.hidden = true;
    }
  }

  async function readAll() {
    await job('Reading the 16 sounds', async (io, prog) => {
      for (let n = 0; n < SOUNDS; n++) { st.sounds[n] = await readSound(io, n); prog((n + 1) / SOUNDS, `Reading sound ${n + 1}`); }
      st.half = halfWords(st.sounds);
      halfSel.value = String(st.half);
    });
    render();
  }

  async function saveWav(n) {
    const r = await job(`Reading the sample of sound ${n + 1}`, (io, prog) => receiveSample(io, n, { ch: g.channel ?? 0, onProgress: (f) => prog(f, `Receiving sound ${n + 1}: ${Math.round(f * 100)} %`), cancelled: () => st.cancel }));
    if (!r) return null;
    st.sounds[n] = r.record;
    render();
    return r;
  }
  async function toWav(n) {
    const r = await saveWav(n);
    if (!r) return;
    downloadBlob(writeWav([fromWords(r.words)], r.rate, r.loop), `${safeFileName(g.entry.model)}_sound_${n + 1}.wav`, 'audio/wav');
    toast(`Sound ${n + 1}: ${r.words.length} words at ${r.rate} Hz`, 'good');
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

  /** float samples (mono, at `fileRate`, loop in file frames) into sound n */
  async function sendAudio(n, f32, fileRate, loop, title) {
    const dflt = nearestRate(fileRate);
    const r = await formDialog(`Send ${title} to sound ${n + 1}`, [
      { key: 'rate', label: 'Sample rate on the Prophet', type: 'select', value: String(dflt), options: RATES.map(([v, hz]) => ({ value: String(v), label: `${(hz / 1000).toFixed(3)} kHz (about ${Math.ceil(sdsSeconds(Math.round(f32.length * (hz / fileRate))))} s to send)` })) },
    ], 'Send', `${f32.length} frames at ${fileRate} Hz${loop ? `, a loop ${loop.start}-${loop.end}` : ''}. The sample is made 12-bit; when sound ${n + 1}'s memory is too small the Prophet deletes it and gives it new memory at the top of its half first (a few seconds).`);
    if (!r) return;
    const srate = Number(r.rate);
    const hz = RATES.find((x) => x[0] === srate)[1];
    const ratio = hz / fileRate;
    const words = toWords(resampleLinear(f32, fileRate, hz));
    const lp = loop ? { start: Math.round(loop.start * ratio), end: Math.min(words.length - 1, Math.round(loop.end * ratio)) } : null;
    const res = await job(`Sending to sound ${n + 1}`, (io, prog) => sendSample(io, n, words, {
      rate: srate, loop: lp, ch: g.channel ?? 0, sounds: st.sounds,
      status: (t) => prog(0, t), onProgress: (f) => prog(f, `Sending to sound ${n + 1}: ${Math.round(f * 100)} %`), cancelled: () => st.cancel,
    }));
    if (!res) return;
    st.sounds[n] = res.record;
    render();
    toast(res.cancelled ? `Sound ${n + 1}: its memory took ${res.words} of ${words.length} words` : `Sound ${n + 1}: ${words.length} words sent`, res.cancelled ? 'warn' : 'good', 5000);
  }
  async function sendFile(n) {
    const [file] = await pickFiles('.wav,.aif,.aiff,audio/wav,audio/aiff');
    if (!file) return;
    let a;
    try { const buf = await file.arrayBuffer(); a = /\.aif/i.test(file.name) ? parseAiff(buf) : parseWav(buf); } catch (err) { g.error(err, file.name); return; }
    await sendAudio(n, mixToMono(a.channels), a.sampleRate, a.loop, file.name);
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
    const a = parseWav(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    await sendAudio(n, mixToMono(a.channels), a.sampleRate, a.loop, patch.name);
  }
  async function memCommand(n, kind) {
    const what = kind === 'delete' ? `Delete sound ${n + 1}? Its sample memory is freed and the sounds above it move down.` : `Recover the unused memory of sound ${n + 1} (before its start and after its end)? The sounds above it move down.`;
    if (!(await confirmDialog(kind === 'delete' ? 'Delete' : 'Recover memory', what))) return;
    await job(`${kind === 'delete' ? 'Deleting' : 'Recovering'} sound ${n + 1}`, async (io) => {
      io.send(kind === 'delete' ? deleteFrame(n) : recoverFrame(n));
      if (!(await io.wait((raw) => raw?.[1] === 0x7e && raw[3] === 0x7f, 20000))) throw new Error('The Prophet did not answer (ACK).');
      for (let k = 0; k < SOUNDS; k++) if (halfOf(k) === halfOf(n)) st.sounds[k] = await readSound(io, k);
    });
    render();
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
          return h('tr',
            h('td', soundLabel(n)),
            h('td', !(stt & STAT.NOT_DELETED) ? 'deleted' : stt & STAT.SAMPLED ? 'sampled' : 'empty'),
            h('td.mono', { title: 'Words of sample memory, where they start' }, stt & STAT.NOT_DELETED ? `${memWords(d)} @ ${b.toString(16).toUpperCase()}h` : '-'),
            h('td.mono', { title: 'Words from START to END' }, stt & STAT.SAMPLED ? `${len} (${(len / hz).toFixed(2)} s)` : '-'),
            h('td', rateLabel(d[72])),
            h('td', stt & STAT.SUSTAIN_LOOP ? `${getAddr(d, 26) - getAddr(d, 23)}-${getAddr(d, 29) - getAddr(d, 23)}` : 'off'),
            h('td', actions(n, d)));
        })));
  }
  function actions(n, d) {
    const sampled = d && d[44] & STAT.SAMPLED;
    return h('div.row',
      h('button.btn.small', { disabled: !sampled, title: 'Read the sample by Sample Dump and save it as a WAV file (start to end, the sustain loop as its loop)', onclick: () => toWav(n) }, 'Save WAV'),
      h('button.btn.small', { disabled: !sampled, title: 'Read the sample and add the sound with it to the Head Library', onclick: () => toLibrary(n) }, 'To Head Library'),
      h('button.btn.small', { title: 'Send a WAV or AIFF file into this sound', onclick: () => sendFile(n) }, 'Send file'),
      h('button.btn.small', { title: 'Send a sample from the Head Library into this sound', onclick: () => fromLibrary(n) }, 'From Head Library'),
      h('button.btn.small', { title: 'Free the unused memory before the start and after the end', disabled: !d, onclick: () => memCommand(n, 'recover') }, 'Recover'),
      h('button.btn.small.danger', { title: 'Delete the sound and free its memory', onclick: () => memCommand(n, 'delete') }, 'Delete'));
  }

  root.append(
    h('h1', 'Samples'),
    h('div.sub', { title: 'Sample Dump with the Prophet\'s handshake: about 4 seconds for a second of 31 kHz sound over MIDI.' }, 'The 16 sounds\' samples: read them, send WAV / AIFF files or Head Library samples into them. Both MIDI cables are needed.'),
    h('div.card.col',
      h('div.row', h('button.btn.primary', { onclick: readAll }, 'Read the 16 sounds'), h('label.field', 'Sample memory', halfSel)),
      h('div.small.muted', 'Sounds 1-8 live in memory half A, 9-16 in half B. On a Prophet with two memories (1M words) the one selected on the unit is used.')),
    box, table);
  render();
  return { destroy() { st.cancel = true; } };
}
