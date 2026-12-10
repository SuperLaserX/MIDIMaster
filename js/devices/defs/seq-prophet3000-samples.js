// The Prophet 3000's Samples page: the panel's current range by Sample Dump as its OS does it
// (seq-prophet3000-sds.js): what the range holds (a header-only read: its memory, rate and release loop), the range
// read and saved as a WAV or added to the Head Library, a WAV / AIFF file or a Head Library sample sent into it at the
// range's own rate (the unit keeps the range's rate and memory: the sample is resampled and cut to fit).
import { h, clear, toast, formDialog, downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { parseWav, parseAiff, writeWav, mixToMono, resampleLinear } from '../../core/wav.js';
import { chooseSub } from '../../core/ui/mainlib.js';
import { makePatch, newId } from '../../core/mainlib/format.js';
import { categorize } from '../../core/mainlib/categories.js';
import { deviceTypes } from '../../core/mainlib/devicetypes.js';
import { LOOP, rateOf, loopText, fromWords, sdsSeconds, rangeFromHeader, fitToRange, sendSample, receiveSample, readHeader } from './seq-prophet3000-sds.js';
import { validHeader } from './seq-prophet3000.js';

/** The editor's io over the MIDI port (the transport's SysEx events); nothing is dropped while a transfer runs. */
function portIo(g) {
  const inbox = [];
  const waiters = new Set();
  const off = g.transport.on('sysex', (raw) => {
    for (const w of waiters) if (w.pred(raw)) { waiters.delete(w); clearTimeout(w.timer); w.resolve(raw); return; }
    inbox.push(raw);
  });
  return {
    send: (bytes) => g.transport.send(Uint8Array.from(bytes)),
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

const NO_RANGE = 'The Prophet 3000 has no sample to send: load or record a preset first, and choose a range on the unit.';

export function samplesPage(root, g) {
  const st = { head: undefined, cancel: false, busy: false };
  const info = h('div');
  const progress = h('div');
  const text = h('div.small');
  const box = h('div.card.col', { hidden: true }, h('div.row', text, h('span.grow'), h('button.btn.small.danger', { onclick: () => { st.cancel = true; } }, 'Cancel')), h('div.progress', progress));
  const ch = () => g.channel ?? 0;

  async function job(title, fn) {
    if (st.busy) { toast('A transfer is already running.', 'warn'); return null; }
    if (!g.connected || !g.transport?.input || !g.transport?.output) { toast('Choose both MIDI ports on the Connect page first: samples need both cables.', 'warn'); return null; }
    st.busy = true; st.cancel = false;
    await g.client.drain?.();
    g.host.exclusive = true;
    box.hidden = false; text.textContent = title; progress.style.width = '0%';
    const io = portIo(g);
    try {
      return await fn(io, (f, t) => { progress.style.width = `${Math.round(f * 100)}%`; if (t) text.textContent = t; });
    } catch (err) { g.error(err, title); return null; } finally {
      io.close(); g.host.exclusive = false; st.busy = false; box.hidden = true;
    }
  }

  /** The current range's header (asked for when not known yet). */
  async function head(io) {
    const hd = await readHeader(io, { ch: ch() });
    if (!hd) throw new Error('The Prophet 3000 did not answer. Check both MIDI cables and that its OS is loaded.');
    if (!validHeader(hd)) throw new Error(NO_RANGE);
    st.head = hd;
    return hd;
  }

  async function look() {
    await job('Reading what the current range holds', (io) => head(io));
    render();
  }

  async function read() {
    const r = await job('Reading the current range', async (io, prog) => {
      const res = await receiveSample(io, { ch: ch(), onProgress: (f) => prog(f, `Receiving the current range: ${Math.round(f * 100)} %`), cancelled: () => st.cancel });
      if (!validHeader(res.header)) throw new Error(NO_RANGE);
      return res;
    });
    if (!r) return null;
    st.head = r.header;
    render();
    const rg = rangeFromHeader(r.header);
    // the release loop goes into the WAV as its loop (the unit sends it whether it is on or off)
    const lp = r.header.loopEnd > r.header.loopStart ? { start: r.header.loopStart, end: r.header.loopEnd } : null;
    return { ...r, hz: rg.hz, rate: rateOf(rg.rate), loop: lp };
  }
  async function toWav() {
    const r = await read();
    if (!r) return;
    downloadBlob(writeWav([fromWords(r.words)], r.hz, r.loop), `${safeFileName(g.entry.model)}_range.wav`, 'audio/wav');
    toast(`Current range: ${r.words.length} words at ${r.hz} Hz`, 'good');
  }
  async function toLibrary() {
    const r = await read();
    if (!r) return;
    let lib;
    try { lib = await g.host.shell.mainLibrary(); } catch (err) { toast(`The Head Library could not be opened: ${err.message}`, 'bad'); return; }
    const sub = await chooseSub(lib, 'Add to the Head Library', { name: `${g.entry.model} samples`, okLabel: 'Add', device: g.entry });
    if (!sub) return;
    const fr = await formDialog('Name the sample', [{ key: 'name', label: 'Name', value: 'Range' }], 'Add', 'The Prophet 3000 does not send its preset or range names.');
    if (!fr) return;
    const name = (fr.name || 'Range').trim() || 'Range';
    const id = newId();
    const patch = makePatch({
      name, kind: 'sample', device: { id: g.entry.id, maker: g.entry.maker, model: g.entry.model, types: deviceTypes(g.entry) },
      category: categorize(name), source: { file: g.entry.model, slot: 'Current range' },
      settings: { Sample: { Rate: `${r.rate.text} (${r.hz} Hz)`, Length: `${r.words.length} words (${(r.words.length / r.hz).toFixed(2)} s)`, 'Release loop': r.loop ? `${r.loop.start}-${r.loop.end} ${loopText(r.header.loopType)}` : 'none', 'Bit depth': '16 bits' } },
      samples: [{ id, file: `samples/${id}.wav`, name, rate: r.hz }],
    });
    await lib.addPatches(sub, [patch], [{ id, bytes: new Uint8Array(writeWav([fromWords(r.words)], r.hz, r.loop)), info: { name, rate: r.hz, loop: r.loop, device: g.entry.id } }]);
    toast(`"${name}" added to the Head Library`, 'good');
  }

  /** float channels at `fileRate`, loop in file frames, into the current range */
  async function sendAudio(channels, fileRate, loop, title) {
    // the range's rate and room come from the unit first: it keeps both
    const hd = await job('Reading the current range\'s rate and length', (io) => head(io));
    render();
    if (!hd) return;
    const rg = rangeFromHeader(hd);
    const rate = rateOf(rg.rate);
    const frames = channels[0].length;
    const fields = [];
    if (channels.length > 1) fields.push({ key: 'ch', label: 'Channel', type: 'select', value: 'mix', options: [{ value: 'mix', label: 'Both, mixed to one' }, { value: '0', label: 'Left' }, { value: '1', label: 'Right' }] });
    fields.push({ key: 'loop', label: 'Release loop', type: 'select', value: loop ? 'f' : 'end', options: [...(loop ? [{ value: 'f', label: 'The file\'s loop, FORWARD' }, { value: 'b', label: 'The file\'s loop, BACK/FORWARD' }] : []), { value: 'end', label: 'On the last word only' }] });
    const fits = Math.round(frames * (rate.hz / fileRate));
    const r = await formDialog(`Send ${title} to the current range`, fields, 'Send',
      `${frames} frames at ${fileRate} Hz. The range plays ${rate.text} and holds ${rg.length} words (${(rg.length / rate.hz).toFixed(2)} s): the sample is resampled to ${rate.text}${fits > rg.length ? ` and cut to ${(rg.length / rate.hz).toFixed(2)} s` : ''}, 16 bits, about ${Math.ceil(sdsSeconds(Math.min(fits, rg.length)))} s to send. The unit turns the range's release loop on.`);
    if (!r) return;
    const mono = channels.length > 1 && r.ch !== 'mix' ? channels[Number(r.ch)] : mixToMono(channels);
    const fit = fitToRange(mono, fileRate, rg, r.loop === 'end' ? null : loop && { ...loop, type: r.loop === 'b' ? LOOP.BACK_FORTH : LOOP.FORWARD }, resampleLinear);
    const res = await job('Sending to the current range', (io, prog) => sendSample(io, fit.words, {
      rate: rg.rate, loop: fit.loop, ch: ch(), onProgress: (f) => prog(f, `Sending to the current range: ${Math.round(f * 100)} %`), cancelled: () => st.cancel,
    }));
    if (!res) return;
    toast(`${fit.words.length} words sent${fit.cut ? ' (cut to the range\'s length)' : ''}`, 'good', 5000);
    st.head = null;
    render();
  }
  async function sendFile() {
    const [file] = await pickFiles('.wav,.aif,.aiff,audio/wav,audio/aiff');
    if (!file) return;
    let a;
    try { const buf = await file.arrayBuffer(); a = /\.aif/i.test(file.name) ? parseAiff(buf) : parseWav(buf); } catch (err) { g.error(err, file.name); return; }
    await sendAudio(a.channels, a.sampleRate, a.loop, file.name);
  }
  async function fromLibrary() {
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
    await sendAudio(a.channels, a.sampleRate, a.loop, patch.name);
  }

  function render() {
    clear(info);
    const x = st.head;
    if (!x) {
      info.append(h('div.small.muted', x === null ? 'The range has changed: read it again to see what it holds.' : 'Read the current range to see what it holds.'));
      return;
    }
    const rg = rangeFromHeader(x);
    const rate = rateOf(rg.rate);
    info.append(h('table.table',
      h('tr', ['Length', 'Rate', 'Release loop'].map((t) => h('th', t))),
      h('tr',
        h('td.mono', { title: 'The range\'s memory less its last word: what the unit sends, and the most a sample sent to it can hold' }, `${x.length} words (${(x.length / rate.hz).toFixed(2)} s)`),
        h('td', rate.text),
        h('td', { title: 'The unit sends the release loop\'s points whether the loop is on or off' }, `${x.loopStart}-${x.loopEnd} ${loopText(x.loopType)}`))));
  }

  root.append(
    h('h1', 'Samples'),
    h('div.sub', { title: 'Sample Dump, 16 bits: about 1000 words a second, after a wait of up to 4 seconds. The unit sends and takes only the range shown on its EDIT SOUND page (Range/Root); a stereo range sends and takes its left channel. A sample sent to it keeps the range\'s rate and memory: it is resampled to that rate and cut to that length here, and the unit turns the range\'s release loop on.' },
      'The current range: read it, save it as a WAV, send a WAV / AIFF file or a Head Library sample into it. Both MIDI cables are needed.'),
    h('div.card.col',
      h('div.row',
        h('button.btn', { onclick: look, title: 'Ask the unit for the range\'s header only: its length, rate and release loop' }, 'What it holds'),
        h('button.btn', { onclick: toWav, title: 'Read the range by Sample Dump and save it as a WAV file (its release loop as the WAV loop)' }, 'Save WAV'),
        h('button.btn', { onclick: toLibrary, title: 'Read the range and add it to the Head Library as a sample' }, 'To Head Library'),
        h('button.btn', { onclick: sendFile, title: 'Send a WAV or AIFF file into the range' }, 'Send file'),
        h('button.btn', { onclick: fromLibrary, title: 'Send a sample from the Head Library into the range' }, 'From Head Library')),
      h('div.small.muted', 'Choose the range on the unit first (EDIT, SOUND, Range/Root). Only samples travel over MIDI: presets, names and settings stay on the unit and its disks.')),
    box, info);
  render();
  return { destroy() { st.cancel = true; } };
}
