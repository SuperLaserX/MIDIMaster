// The Studio 440's Samples page: its 32 sounds' samples by Sample Dump as its OS does it (seq-studio440-sds.js):
// what each holds (the header: length, rate, loop), a sample read and saved as a WAV or added to the Head Library, a WAV /
// AIFF file or a Head Library sample sent into a sound at 16, 31 or 42 KHz in 12 bits with its loop.
import { h, clear, toast, formDialog, downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { parseWav, parseAiff, writeWav, mixToMono, resampleLinear } from '../../core/wav.js';
import { chooseSub } from '../../core/ui/mainlib.js';
import { makePatch, newId } from '../../core/mainlib/format.js';
import { categorize } from '../../core/mainlib/categories.js';
import { deviceTypes } from '../../core/mainlib/devicetypes.js';
import {
  SOUNDS, MEMORY_WORDS, RATES, LOOP, rateOf, nearestRate, loopText, rateFromPeriod, toWords, fromWords, sdsSeconds,
  sendSample, receiveSample, readHeader,
} from './seq-studio440-sds.js';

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

const label = (n) => `#${n + 1}`;

export function samplesPage(root, g) {
  const st = { heads: new Array(SOUNDS).fill(undefined), cancel: false, busy: false };
  const table = h('div');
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

  async function scan() {
    await job('Reading what the 32 sounds hold', async (io, prog) => {
      for (let n = 0; n < SOUNDS; n++) {
        if (st.cancel) break;
        st.heads[n] = await readHeader(io, n, { ch: ch() });
        prog((n + 1) / SOUNDS, `Sound ${label(n)}`);
      }
    });
    render();
  }

  async function read(n) {
    const r = await job(`Reading sound ${label(n)}`, (io, prog) => receiveSample(io, n, { ch: ch(), onProgress: (f) => prog(f, `Receiving sound ${label(n)}: ${Math.round(f * 100)} %`), cancelled: () => st.cancel }));
    if (!r) return null;
    st.heads[n] = r.header;
    render();
    const hz = rateOf(rateFromPeriod(r.header.period)).hz;
    const lp = r.header.loopType !== LOOP.OFF && r.header.loopEnd > r.header.loopStart ? { start: r.header.loopStart, end: r.header.loopEnd } : null;
    return { ...r, hz, loop: lp };
  }
  async function toWav(n) {
    const r = await read(n);
    if (!r) return;
    downloadBlob(writeWav([fromWords(r.words)], r.hz, r.loop), `${safeFileName(g.entry.model)}_sound_${n + 1}.wav`, 'audio/wav');
    toast(`Sound ${label(n)}: ${r.words.length} words at ${r.hz} Hz`, 'good');
  }
  async function toLibrary(n) {
    const r = await read(n);
    if (!r) return;
    let lib;
    try { lib = await g.host.shell.mainLibrary(); } catch (err) { toast(`The Head Library could not be opened: ${err.message}`, 'bad'); return; }
    const sub = await chooseSub(lib, 'Add to the Head Library', { name: `${g.entry.model} samples`, okLabel: 'Add', device: g.entry });
    if (!sub) return;
    const name = `Sound ${n + 1}`;
    const id = newId();
    const rate = rateOf(rateFromPeriod(r.header.period));
    const patch = makePatch({
      name, kind: 'sample', device: { id: g.entry.id, maker: g.entry.maker, model: g.entry.model, types: deviceTypes(g.entry) },
      category: categorize(name), source: { file: g.entry.model, slot: name },
      settings: { Sample: { Rate: `${rate.text} (${rate.hz} Hz)`, Length: `${r.words.length} words (${(r.words.length / rate.hz).toFixed(2)} s)`, Loop: r.loop ? `${r.loop.start}-${r.loop.end} ${loopText(r.header.loopType)}` : 'LOOP OFF', 'Bit depth': '12 bits' } },
      samples: [{ id, file: `samples/${id}.wav`, name, rate: rate.hz }],
    });
    await lib.addPatches(sub, [patch], [{ id, bytes: new Uint8Array(writeWav([fromWords(r.words)], rate.hz, r.loop)), info: { name, rate: rate.hz, loop: r.loop, device: g.entry.id } }]);
    toast(`Sound ${label(n)} added to the Head Library`, 'good');
  }

  /** float samples (mono, at `fileRate`, loop in file frames) into sound n */
  async function sendAudio(n, f32, fileRate, loop, title) {
    const r = await formDialog(`Send ${title} to sound ${label(n)}`, [
      { key: 'rate', label: 'Sample rate on the 440', type: 'select', value: String(nearestRate(fileRate)), options: RATES.map((x) => ({ value: String(x.rate), label: `${x.text} (${x.hz} Hz, about ${Math.ceil(sdsSeconds(Math.round(f32.length * (x.hz / fileRate))))} s to send)` })) },
      { key: 'loop', label: 'Loop', type: 'select', value: loop ? 'f' : 'off', options: [{ value: 'off', label: 'LOOP OFF' }, ...(loop ? [{ value: 'f', label: 'RELEASE --> --> (forward)' }, { value: 'b', label: 'RELEASE <---> (back and forth)' }] : [])] },
    ], 'Send', `${f32.length} frames at ${fileRate} Hz${loop ? `, a loop ${loop.start}-${loop.end}` : ''}. The sample becomes 12-bit; whatever sound ${label(n)} holds now is deleted first, and the new one starts with the 440's default settings and the name "MIDIdata".`);
    if (!r) return;
    const rate = rateOf(Number(r.rate));
    const ratio = rate.hz / fileRate;
    const words = toWords(resampleLinear(f32, fileRate, rate.hz));
    if (words.length > MEMORY_WORDS - 1024) { toast('That sample is longer than the 440\'s whole sample memory.', 'bad'); return; }
    const lp = loop && r.loop !== 'off' ? { start: Math.round(loop.start * ratio), end: Math.min(words.length - 1, Math.round(loop.end * ratio)), type: r.loop === 'b' ? LOOP.BACK_FORTH : LOOP.FORWARD } : null;
    const res = await job(`Sending to sound ${label(n)}`, (io, prog) => sendSample(io, n, words, {
      rate: rate.rate, loop: lp, ch: ch(),
      status: (t) => prog(0, t), onProgress: (f) => prog(f, `Sending to sound ${label(n)}: ${Math.round(f * 100)} %`), cancelled: () => st.cancel,
    }));
    if (!res) return;
    st.heads[n] = { number: n, bits: 12, period: rate.period, length: words.length, loopStart: lp ? lp.start : words.length - 1, loopEnd: lp ? lp.end : words.length - 1, loopType: lp ? lp.type : LOOP.OFF };
    render();
    toast(`Sound ${label(n)}: ${words.length} words sent`, 'good', 5000);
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

  function render() {
    clear(table);
    const known = st.heads.filter((x) => x !== undefined).length;
    const used = st.heads.reduce((a, x) => a + (x ? Math.ceil(x.length / 1024) * 1024 : 0), 0);
    table.append(
      h('div.small.muted', known === SOUNDS ? `Samples use at least ${used} of ${MEMORY_WORDS} words (start to end of each; the 440 may keep more memory around a truncated sample).` : 'Read the sounds to see what they hold.'),
      h('table.table',
        h('tr', ['Sound', 'Sample', 'Rate', 'Loop', ''].map((t) => h('th', t))),
        st.heads.map((x, n) => {
          if (x === undefined) return h('tr', h('td', label(n)), h('td.muted', { colSpan: 3 }, 'not read'), h('td', actions(n, null)));
          if (x === null) return h('tr', h('td', label(n)), h('td.muted', { colSpan: 3 }, 'empty (deleted)'), h('td', actions(n, false)));
          const rate = rateOf(rateFromPeriod(x.period));
          return h('tr',
            h('td', label(n)),
            h('td.mono', { title: 'Words from START to END of the parameter set the 440 has selected (ALT PARAMS)' }, `${x.length} (${(x.length / rate.hz).toFixed(2)} s)`),
            h('td', rate.text),
            h('td', x.loopType === LOOP.OFF ? 'LOOP OFF' : `${x.loopStart}-${x.loopEnd} ${loopText(x.loopType)}`),
            h('td', actions(n, true)));
        })));
  }
  function actions(n, has) {
    return h('div.row',
      h('button.btn.small', { disabled: has === false, title: 'Read the sample by Sample Dump and save it as a WAV file (its loop as the WAV loop)', onclick: () => toWav(n) }, 'Save WAV'),
      h('button.btn.small', { disabled: has === false, title: 'Read the sample and add it to the Head Library', onclick: () => toLibrary(n) }, 'To Head Library'),
      h('button.btn.small', { title: 'Send a WAV or AIFF file into this sound', onclick: () => sendFile(n) }, 'Send file'),
      h('button.btn.small', { title: 'Send a sample from the Head Library into this sound', onclick: () => fromLibrary(n) }, 'From Head Library'));
  }

  root.append(
    h('h1', 'Samples'),
    h('div.sub', { title: 'Sample Dump with the 440\'s handshake: about 2 seconds for a second of 31 KHz sound. The 440 sends the START to END of the parameter set ALT PARAMS selects; a sample it receives replaces the sound in that slot and starts with default settings and the name "MIDIdata". Its sequencer must be stopped, and its "Rcv samp number" option (SYSTEM MIDI 2) must be "from dump header" (the default) for a sample to go into the sound chosen here.' },
      'The 32 sounds\' samples: read them, save them as WAV, send WAV / AIFF files or Head Library samples into them. Both MIDI cables are needed; the MIDI channel is the 440\'s MIDI IN channel.'),
    h('div.card.col', h('div.row', h('button.btn.primary', { onclick: scan }, 'Read the 32 sounds')),
      h('div.small.muted', 'Only the samples travel over MIDI: the sounds\' other settings, names, kits and sequences stay on the 440 and its disks.')),
    box, table);
  render();
  return { destroy() { st.cancel = true; } };
}
