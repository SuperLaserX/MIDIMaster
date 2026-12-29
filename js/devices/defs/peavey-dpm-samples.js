// The Samples page of the Peavey DPM V3 and DPM 4: sounds in their sample RAM (an option) as WAV files and back, by the MIDI Sample Dump
// Standard. What the units' own programs do with the messages (run in an emulator, docs/devices/peavey-dpm.md):
//
// - Request n (from 0) is answered with that sample's header; past the end there is no answer. Words have 16 bits.
// - A dump with a number that is there replaces that sample; any other number makes a new sample and a wave of it, WAVE01, WAVE02 ...
//   The editor sends new ones only. A sound that does not fit, or a unit without the RAM, is refused before anything is stored.
// - It keeps a forward loop only, and gives a looped sound back up to the end of its loop. The period is kept as it is sent.
// - The V3 puts a new program with the sound into its edit buffer: unsaved changes there are lost.
import { wavOf, openOne, askNew, wordsText, khz, PICK } from '../../core/sample/keep.js';
import { SampleDump } from '../../core/midi/sds.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { h, clear, toast, confirmDialog, formDialog, pickFiles, downloadBlob, shortNote } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import { protocol } from './peavey-dpm-data.js';

export const MOST_WORDS = 1048576, MOST_SAMPLES = 48;
const three = (b, i) => b[i] | (b[i + 1] << 7) | (b[i + 2] << 14), to3 = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127];
const message = (ch, sub, ...l) => Uint8Array.from([0xf0, 0x7e, ch, sub, ...l, 0xf7]);
const count = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`, two = (n) => String(n).padStart(2, '0');
const long = (s) => (s < 90 ? `about ${Math.max(1, Math.round(s))} seconds` : `about ${Math.round(s / 60)} minutes`), seconds = (words) => (words / 40) * 0.047;
const channelOf = (g) => g.ctx?.channel ?? 0;

/** A dump header -> a sample of the list. n: its number in the messages, from 0. */
export function headerOf(m) {
  if (m[1] !== 0x7e || m[3] !== 1 || m.length !== 21) return null;
  const start = three(m, 13), end = three(m, 16), words = three(m, 10);
  return { n: m[4] | (m[5] << 7), words, period: three(m, 7), rate: Math.round(1e9 / three(m, 7)), loop: m[19] !== 0x7f && start < end ? { start, end } : null };
}
/** Values and loop as the unit plays them: one forward loop, the sound ends with it; a loop in both directions is written out. */
export function forUnit(values, loop) {
  if (!loop || loop.end <= loop.start) return { values, loop: null };
  const end = Math.min(loop.end, values.length - 1), head = values.subarray(0, end + 1);
  if (!loop.alternate) return { values: head, loop: { start: loop.start, end } };
  const back = Uint16Array.from(values.subarray(loop.start + 1, end)).reverse(), all = new Uint16Array(head.length + back.length);
  all.set(head); all.set(back, head.length); return { values: all, loop: { start: loop.start, end: all.length - 1 } };
}
const pcmOf = (values) => Int16Array.from(values, (v) => v - 32768), valuesOf = (pcm) => Uint16Array.from(pcm, (v) => v + 32768);

/** Runs fn(io, sds) with the port to itself. -> what fn gives, or null: stopped, or failed and told. */
async function transfer(g, title, direction, fn) {
  await g.client?.drain?.();
  return startTransfer(g, {
    title, direction, stopped: 'Stopped.', done: () => null,
    run: async (io) => {
      const sds = new SampleDump({ send: (b) => { if (!io.signal.aborted) io.send(b); else g.transport.send(Uint8Array.from(b)); }, on: (e, f) => g.transport.on(e, f) }, channelOf(g));
      const stop = () => sds.cancel(); // (the unit is told too)
      io.signal.addEventListener('abort', stop, { once: true });
      return fn(io, sds);
    },
  });
}
export function sampleTools(M) {
  const P = protocol(M), NAME = M.name, file = M.id.replace('peavey-', ''), SILENT = `The ${NAME} did not answer. Check the connection in both directions and its MIDI channel.`;
  const ask = async (g, io, n, wait = 1200) => {
    const p = io.waitFor((m) => headerOf(m)?.n === n, wait); io.send(message(channelOf(g), 3, n & 127, n >> 7)); const m = await p; if (!m) return null;
    io.send(message(channelOf(g), 0x7d, 0)); await io.wait(60); return headerOf(m);
  };
  async function readList(g, io) {
    const alive = io.waitFor((m) => P.parse(m)?.kind === 'global', 2500); io.send(P.askGlobal(channelOf(g))); if (!await alive) throw new Error(SILENT);
    const list = []; for (let n = 0; n < MOST_SAMPLES; n++) { const s = await ask(g, io, n); if (!s) break; list.push(s); io.progress(n, MOST_SAMPLES, `Sample ${n + 1}`); }
    return list;
  }
  async function readOne(sds, s, progress) {
    const r = await sds.receive(s.n, progress);
    if (r.missing || r.samples.length !== s.words) throw new Error(`Sample ${s.n + 1} is not complete, or the samples in the ${NAME} have changed. Read the list again.`);
    return valuesOf(r.samples);
  }
  async function save(g, list, { save: put = downloadBlob } = {}) {
    const total = list.reduce((a, s) => a + s.words, 0);
    const files = await transfer(g, list.length === 1 ? `Reading sample ${list[0].n + 1}` : `Reading ${list.length} samples`, 'read', async (io, sds) => {
      const out = []; let before = 0;
      for (const s of list) { const v = await readOne(sds, s, (f) => io.progress(Math.round(before + f * s.words), total, `Sample ${s.n + 1}`)); out.push({ name: `${file}-sample-${two(s.n + 1)}.wav`, bytes: wavOf(v, s.rate, s.loop, 16) }); before += s.words; await io.wait(100); }
      return out;
    });
    if (!files) return null;
    if (files.length === 1) put(files[0].bytes, files[0].name, 'audio/wav'); else put(zipBytes(files), `${file}-samples.zip`, 'application/zip');
    toast(files.length === 1 ? `Saved ${files[0].name}.` : `Saved ${files.length} samples as WAV in one ZIP file.`, 'good', 6000);
    return files;
  }
  /** A WAV or AIFF file becomes a new sample. list: those that are there (else they are read). -> the list with the new one, or null. */
  async function add(g, { list = null, pick = pickFiles, form = formDialog } = {}) {
    const picked = []; for (const f of await pick(PICK, true)) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    if (!picked.length) return null;
    const there = list ?? await transfer(g, 'Reading the list of samples', 'read', (io) => readList(g, io)); if (!there) return null;
    if (there.length >= MOST_SAMPLES) throw new Error(`The ${NAME} holds ${MOST_SAMPLES} samples. Erase one on the unit, then read the list again.`);
    const r = await openOne(picked, { readSide: () => null, mine: () => false, words: 0, bits: 16 }), own = Math.min(48000, r.sound.rate);
    const x = await askNew({ g, form }, r, { model: NAME, words: MOST_WORDS, bits: 16, rates: [...new Set([own, 44100, 32000, 22050, 16000, 11025])].map((hz) => ({ hz, text: (w) => long(seconds(w)) })) }); if (!x) return null;
    const { values, loop } = forUnit(x.values, x.loop), words = values.length; if (words < 2) throw new Error('The sound is too short.');
    const notes = [M.v3 ? ` The ${NAME} puts a new program with it in the edit buffer: store your changes first.` : '', x.loop?.alternate ? ' Its loop in both directions becomes a forward loop.' : '', loop && x.loop.end < x.values.length - 1 ? ' The part after the loop is left out.' : ''].join('');
    const go = await form('Send sample', [{ key: 'check', label: 'Check', type: 'select', value: 'no', options: [{ value: 'no', label: 'None' }, { value: 'yes', label: 'Read it back' }] }], 'Send', `"${r.name}" becomes a new sample and replaces nothing. The ${NAME} makes a new wave of it. ${wordsText(words)} words take ${long(seconds(words))}.${notes}`); if (!go) return null;
    const n = there.length, period = Math.round(1e9 / x.rate.hz);
    const made = await transfer(g, `Sending "${r.name}"`, 'send', async (io, sds) => {
      const label = (f) => `${wordsText(Math.round(f * words))} of ${wordsText(words)} words`;
      if (await ask(g, io, n)) throw new Error(`The samples in the ${NAME} have changed. Read the list again.`); // (this number would be replaced)
      try { await sds.send(pcmOf(values), { number: n, sampleRate: 1e9 / period, ...(loop ? { loop: true, loopStart: loop.start, loopEnd: loop.end } : {}), onProgress: (f) => io.progress(Math.round(f * words), words, label(f)), strict: SILENT }); } catch (e) {
        if (/rejected the sample header/.test(e.message)) throw new Error(`The ${NAME} refused the sound. Its sample RAM is full, or it has none.`);
        throw e;
      }
      await io.wait(600); const s = await ask(g, io, n); if (!s) throw new Error('The sound was sent, but it could not be read back.');
      if (go.check === 'yes') { const back = await readOne(sds, s, (f) => io.progress(Math.round(f * words), words, label(f))); if (back.length !== words || back.some((v, i) => v !== values[i])) throw new Error('The sound was read back different. Send it again.'); }
      return s;
    });
    if (!made) return null;
    const other = r.ignored.length ? ` Not used: ${r.ignored.join(', ')}.` : '';
    toast(`"${r.name}" is sample ${n + 1} of the ${NAME}. Its wave stands last in the lists of waves. ${x.text}${other}`, 'good', 12000);
    return [...there, made];
  }
  return { readList, save, add, ask, transfer };
}

// ------------------------------------------------------------------ the page
export function samplesPage(M) {
  const T = sampleTools(M), NAME = M.name, lists = new WeakMap(); // the list as last read, while the unit's pages are open
  function view(root, g) {
    const buttons = h('div.row'), content = h('div.col'); let busy = false;
    const run = (what, f) => async () => { if (busy) return; busy = true; draw(); try { await f(); } catch (e) { toast(`${what}: ${e.message}`, 'bad', 12000); } finally { busy = false; draw(); } };
    const saveAll = async (list) => { const words = list.reduce((a, s) => a + s.words, 0); if (await confirmDialog('Save as WAV', `${count(list.length, 'sample')} with ${wordsText(words)} words. This takes ${long(seconds(words))}.`, 'Read')) await T.save(g, list); };
    const button = (label, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: off || busy, onclick: f }, label);
    function draw() {
      const list = lists.get(g);
      clear(buttons).append(
        button('Read list', 'Read which samples are in the RAM of the unit', run('Read list', async () => { const l = await T.transfer(g, 'Reading the list of samples', 'read', (io) => T.readList(g, io)); if (l) lists.set(g, l); })),
        button('Save all as WAV', list?.length ? 'One WAV file for each sample, in a ZIP file' : 'First read the list', run('Save all as WAV', () => saveAll(list)), !list?.length),
        button('Import WAV…', 'A WAV or AIFF file becomes a new sample in the RAM of the unit', run('Import WAV', async () => { const l = await T.add(g, { list: lists.get(g) }); if (l) lists.set(g, l); })));
      clear(content);
      if (!list) { content.append(h('p.muted', 'The list was not read yet.')); return; }
      if (!list.length) { content.append(h('p.muted', 'There are no samples in RAM, or the unit has no sample RAM.')); return; }
      content.append(h('div.table-wrap', h('table.table', h('thead', h('tr', ...['Sample', 'Words', 'Length', 'Rate', 'Loop', ''].map((t) => h('th', t)))), h('tbody', list.map((s) => h('tr',
        h('td', String(s.n + 1)), h('td', wordsText(s.words)), h('td', `${(s.words / s.rate).toFixed(2)} s`), h('td', khz(s.rate)), h('td', s.loop ? `from ${wordsText(s.loop.start)}` : '-'),
        h('td', button('Save as WAV', 'Read this sample and save it as a WAV file', run('Save as WAV', () => saveAll([s]))))))))));
    }
    root.append(
      h('div.card.col', h('div.card-title', h('h2', 'Samples in RAM')), buttons,
        shortNote(`These are the samples in the sample RAM of the ${NAME}, an option. The waves in its ROM cannot be read.`),
        shortNote(`A saved WAV file makes the same sample again: 16 bits, its rate and a forward loop. The ${NAME} holds ${MOST_SAMPLES} samples and names the new waves WAVE01, WAVE02 and so on. Names are not sent over MIDI. Choose the wave in a program as RAM wave.`)),
      h('div.card.col', content));
    draw();
  }
  return { key: 'samples', label: 'Samples', icon: '∿', view };
}

// ------------------------------------------------------------------ the unit's side, for demo mode
export function simulateSamples(channel) {
  const tone = (n, f) => Uint16Array.from({ length: n }, (_, i) => 32768 + Math.round(25000 * Math.exp((-4 * i) / n) * Math.sin(i * f)));
  const list = [{ words: tone(3000, 0.05), period: 22676, loop: null }, { words: tone(2000, 0.21), period: 31250, loop: [1500, 1999] }]; let out = null, into = null;
  const header = (i) => { const s = list[i], n = s.words.length; return message(channel(), 1, i & 127, i >> 7, 16, ...to3(s.period), ...to3(n), ...to3(s.loop?.[0] ?? 0), ...to3(s.loop?.[1] ?? n - 1), s.loop ? 0 : 0x7f); };
  const packet = () => {
    if (out.at >= out.words.length) { out = null; return []; }
    const b = [0x7e, channel(), 2, out.n & 127]; for (let i = 0; i < 40; i++) { const w = out.words[out.at + i] ?? 32768; b.push(w >> 9, (w >> 2) & 127, (w & 3) << 5); }
    out.at += 40; out.n++; return [Uint8Array.from([0xf0, ...b, b.reduce((x, y) => x ^ y, 0), 0xf7])];
  };
  return {
    list,
    handle(b) {
      if (b[1] !== 0x7e || b[2] !== channel()) return null;
      const answer = (...l) => message(channel(), ...l);
      if (b[3] === 3) { const i = b[4] | (b[5] << 7); if (i >= list.length) return []; out = { words: list[i].words, at: 0, n: 0 }; return [header(i)]; }
      if (b[3] === 1) {
        const h_ = headerOf(b); if (h_.words > MOST_WORDS || list.length >= MOST_SAMPLES) return [answer(0x7d, 0)];
        into = { n: h_.n, words: new Uint16Array(h_.loop ? h_.loop.end + 1 : h_.words), all: h_.words, at: 0, period: h_.period, loop: h_.loop ? [h_.loop.start, h_.loop.end] : null }; return [answer(0x7c, 0), answer(0x7f, 0)];
      }
      if (b[3] === 2 && into) {
        for (let i = 0; i < 40 && into.at < into.all; i++, into.at++) if (into.at < into.words.length) into.words[into.at] = (b[5 + 3 * i] << 9) | (b[6 + 3 * i] << 2) | (b[7 + 3 * i] >> 5);
        if (into.at >= into.all) { if (into.n < list.length) list[into.n] = into; else list.push(into); into = null; }
        return [answer(0x7c, b[4]), answer(0x7f, b[4])];
      }
      if (b[3] === 0x7f && out) return packet();
      if (b[3] === 0x7d) out = null;
      return [];
    },
  };
}
