// The Samples page of the Yamaha TG500: the samples in its wave memory (an option, one or two modules) as WAV files and back, by the
// MIDI Sample Dump Standard. What its own OS 1.20 does with the messages (run in an emulator, docs/devices/yamaha-tg500.md):
//
// - A dump always becomes a new sample with the next free number, 00 to 63; the number in the header is not used. So nothing is
//   replaced, and only Initialize on the panel frees memory. No room, no module or no free number: cancel, and nothing is stored.
// - A request for a sample that is not there is not answered. The numbers have no gaps, so the list is read until one is silent.
// - A module has 1024 blocks of 256 words; a sample takes whole ones. No message tells how many modules there are.
// - The words, the loop (off, forward, both directions) and the period come back as they were sent, 8 to 16 bits.
// - The last packet is stored whole, also the words behind the sound: a sound may not end in the last 39 words of a module.
// - Its pitch comes from a table of periods, most of them right (yamaha-sample-rates.js). Two entries of the table are wrong, so rates between 16.7 and
//   21.9 kHz play up to nearly four semitones low: the editor changes such a file to another rate.
// - After a cancel it takes no request for up to 300 ms (REST). Bulk Protect: it does not answer a header; the editor switches it off.
// - A stopped transfer leaves its sample in the memory; the unit then takes the next header as always.
import { wavOf, openOne, askNew, wordsText, khz, PICK } from '../../core/sample/keep.js';
import { SampleDump } from '../../core/midi/sds.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { h, clear, toast, confirmDialog, formDialog, pickFiles, downloadBlob, shortNote } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import * as F from './yamaha-tg500-format.js';
import { ratesOf, headerOf, long } from './yamaha-sample-rates.js';

const NAME = 'TG500', BLOCK = 256, MODULE = 1024, MOST = 64, PACKET = 40, REST = 450;
const three = (b, i) => b[i] | (b[i + 1] << 7) | (b[i + 2] << 14), to3 = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127];
const message = (dev, sub, ...l) => Uint8Array.from([0xf0, 0x7e, dev, sub, ...l, 0xf7]);
const two = (n) => String(n).padStart(2, '0');

// ------------------------------------------------------------------ memory
const blocks = (words) => Math.ceil(words / BLOCK), usedBy = (list) => list.reduce((a, s) => a + blocks(s.words), 0);
/** The most words a new sample can have beside these when the unit has two modules; 0: nothing is free. */
export const roomFor = (list) => (list.length >= MOST ? 0 : Math.max(0, Math.floor(((2 * MODULE - usedBy(list)) * BLOCK) / PACKET) * PACKET));
/** The words to leave out so that the last packet does not go past the end of a module; 0: it does not. */
export function pastEnd(list, words) {
  const last = usedBy(list) + blocks(words), packets = Math.ceil(words / PACKET) * PACKET, room = blocks(words) * BLOCK;
  return last % MODULE === 0 && packets > room ? words - Math.floor(room / PACKET) * PACKET : 0;
}
const seconds = (words) => (words / PACKET) * 0.06, sending = seconds;
const count = (n) => `${n} ${n === 1 ? 'sample' : 'samples'}`;

// ------------------------------------------------------------------ transfers
const SILENT = `The ${NAME} did not answer. Check the connection in both directions and the Device Number.`;
const LEFT = `The incomplete sample stays in the memory of the ${NAME}. Only UTILITY, 5:Wave, 3:Initialize removes it, with all other samples.`;
/** Runs fn(io, sds) with the port to itself. sending: () => is a sample on its way? -> what fn gives, or null: stopped, or failed and told. */
async function transfer(g, title, direction, fn, stopped = 'Stopped.') {
  await g.client?.drain?.();
  return startTransfer(g, {
    title, direction, stopped, done: () => null,
    run: async (io) => {
      const sds = new SampleDump({ send: (b) => { if (!io.signal.aborted) io.send(b); else g.transport.send(Uint8Array.from(b)); }, on: (e, f) => g.transport.on(e, f) }, g.ctx.deviceId);
      io.signal.addEventListener('abort', () => sds.cancel(), { once: true }); // (the unit is told too)
      return fn(io, sds);
    },
  });
}
const ask = (io, dev, n) => { const p = io.waitFor((m) => headerOf(m)?.n === n, 1200); io.send(message(dev, 3, n, 0)); return p; };

/** The samples in the unit, from the headers alone. */
export async function readList(io, ctx) {
  const dev = ctx.deviceId, alive = io.waitFor((m) => F.parseDump(m)?.kind === 'system', 2500); io.send(F.askDump(ctx, 'system')); if (!await alive) throw new Error(SILENT);
  await io.wait(150); const list = [];
  for (let n = 0; n < MOST; n++) {
    const m = await ask(io, dev, n) ?? await ask(io, dev, n); if (!m) break;
    io.send(message(dev, 0x7d, 0)); list.push(headerOf(m)); io.progress(n + 1, MOST, `Sample ${two(n)}`); await io.wait(REST);
  }
  return list;
}
/** One sample -> its words, unsigned, 16 bits. */
async function readWords(sds, s, progress) {
  const r = await sds.receive(s.n, progress);
  if (r.missing || r.samples.length !== s.words) throw new Error(`Sample ${two(s.n)} is not complete, or the samples in the ${NAME} have changed. Read the list again.`);
  return Uint16Array.from(r.samples, (v) => v + 32768);
}
const fileOf = (s, values) => ({ name: `tg500-sample-${two(s.n)}.wav`, bytes: wavOf(values, s.rate, s.loop, 16) });

/** Saves samples as WAV files: one as it is, more in a ZIP file. */
export async function saveSamples(g, list, { save = downloadBlob } = {}) {
  const total = list.reduce((a, s) => a + s.words, 0);
  const files = await transfer(g, list.length === 1 ? `Reading sample ${two(list[0].n)}` : `Reading ${list.length} samples`, 'read', async (io, sds) => {
    const out = []; let before = 0;
    for (const s of list) { if (out.length) await io.wait(REST); out.push(fileOf(s, await readWords(sds, s, (f) => io.progress(Math.round(before + f * s.words), total, `Sample ${two(s.n)}`)))); before += s.words; }
    return out;
  });
  if (!files) return null;
  if (files.length === 1) save(files[0].bytes, files[0].name, 'audio/wav'); else save(zipBytes(files), 'tg500-samples.zip', 'application/zip');
  toast(files.length === 1 ? `Saved ${files[0].name}.` : `Saved ${files.length} samples as WAV in one ZIP file.`, 'good', 6000);
  return files;
}

/** A WAV or AIFF file becomes a new sample. list: the samples that are there (else they are read). -> the list with the new one, or null. */
export async function importSample(g, { list = null, pick = pickFiles, form = formDialog } = {}) {
  const picked = []; for (const f of await pick(PICK, true)) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  if (!picked.length) return null;
  const there = list ?? await transfer(g, 'Reading the list of samples', 'read', (io) => readList(io, g.ctx)); if (!there) return null;
  const n = there.length, most = roomFor(there);
  if (n >= MOST) throw new Error(`The ${NAME} has ${MOST} samples. It cannot take more.`);
  if (!most) throw new Error(`The wave memory of the ${NAME} is full.`);
  const r = await openOne(picked, { readSide: () => null, mine: () => false, words: 0, bits: 16 });
  const x = await askNew({ g, form }, r, { model: NAME, words: most, rates: ratesOf(r.sound.rate, (words) => long(sending(words))), bits: 16 });
  if (!x) return null;
  const { values, loop } = x, words = values.length, over = pastEnd(there, words); if (words < 2) throw new Error('The sound is too short.');
  if (over) throw new Error(`The sound ends too close to the end of the memory. Make it ${over} ${over === 1 ? 'word' : 'words'} shorter. Nothing was sent.`);
  const go = await form('Send sample', [{ key: 'check', label: 'Check', type: 'select', value: 'no', options: [{ value: 'no', label: 'None' }, { value: 'yes', label: 'Read it back' }] }], 'Send',
    `"${r.name}" becomes sample ${two(n)} and replaces nothing. ${wordsText(words)} words take ${long(sending(words))}. Only Initialize on the ${NAME} removes a sample, and it removes all of them.`);
  if (!go) return null;
  const at = { packets: false };
  const result = await transfer(g, `Sending "${r.name}"`, 'send', async (io, sds) => {
    const label = (f) => `${wordsText(Math.round(f * words))} of ${wordsText(words)} words`;
    io.send(F.protectOff(g.ctx)); await io.wait(100);
    try {
      await sds.send(Int16Array.from(values, (v) => v - 32768), { number: n, sampleRate: 1e9 / x.rate.period, ...(loop ? { loop: true, loopStart: loop.start, loopEnd: loop.end, alternate: loop.alternate } : {}), onProgress: (f) => { at.packets = true; io.progress(Math.round(f * words), words, label(f)); }, strict: SILENT });
    } catch (e) {
      if (/rejected the sample header/.test(e.message)) throw new Error(`The ${NAME} refused the sample. Its wave memory is full, is not initialized, or is not installed.`);
      throw io.signal.aborted || !at.packets ? e : new Error(`${e.message} ${LEFT}`);
    }
    await io.wait(REST);
    const m = await ask(io, g.ctx.deviceId, n) ?? await ask(io, g.ctx.deviceId, n), s = m && headerOf(m); if (!s) throw new Error(`The sample was sent, but the ${NAME} does not have it as sample ${two(n)}. Read the list again.`);
    io.send(message(g.ctx.deviceId, 0x7d, 0)); await io.wait(REST);
    const l = s.loop, same = s.words === words && (loop ? l?.start === loop.start && l.end === loop.end && !!l.alternate === !!loop.alternate : !l); if (!same || go.check !== 'yes') return { same, s };
    const back = await readWords(sds, s, (f) => io.progress(Math.round(f * words), words, label(f)));
    return { same: back.every((v, i) => v === values[i]), s };
  }, `Stopped. ${LEFT}`);
  if (!result) { lists.delete(g); return null; }
  if (!result.same) { lists.delete(g); throw new Error('The sample was read back different. Read the list again.'); }
  const other = r.ignored.length ? ` Not used: ${r.ignored.join(', ')}.` : '';
  toast(`"${r.name}" is sample ${two(n)} of the ${NAME}. ${x.text}${other}`, 'good', 12000);
  return [...there, result.s];
}

// ------------------------------------------------------------------ the page
const lists = new WeakMap(); // the list as last read, while the unit's pages are open
const loopText = (l) => (!l ? '-' : `${l.alternate ? 'both ways, ' : ''}${wordsText(l.start)} to ${wordsText(l.end)}`);
function view(root, g) {
  const buttons = h('div.row'), content = h('div.col'); let busy = false;
  const run = (what, f) => async () => { if (busy) return; busy = true; draw(); try { await f(); } catch (e) { toast(`${what}: ${e.message}`, 'bad', 12000); } finally { busy = false; draw(); } };
  const read = async () => { const l = await transfer(g, 'Reading the list of samples', 'read', (io) => readList(io, g.ctx)); if (l) lists.set(g, l); };
  const saveAll = async (list) => { const words = list.reduce((a, s) => a + s.words, 0); if (await confirmDialog('Save as WAV', `${count(list.length)} with ${wordsText(words)} words. This takes ${long(seconds(words))}.`, 'Read')) await saveSamples(g, list); };
  const button = (label, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: off || busy, onclick: f }, label);
  function draw() {
    const list = lists.get(g);
    clear(buttons).append(
      button('Read list', 'Read which samples are in the wave memory of the unit', run('Read list', read)),
      button('Save all as WAV', list?.length ? 'One WAV file for each sample, in a ZIP file' : 'First read the list', run('Save all as WAV', () => saveAll(list)), !list?.length),
      button('Import WAV…', 'A WAV or AIFF file becomes a new sample in the unit', run('Import WAV', async () => { const l = await importSample(g, { list: lists.get(g) }); if (l) lists.set(g, l); })));
    clear(content);
    if (!list) { content.append(h('p.muted', 'The list was not read yet.')); return; }
    if (!list.length) { content.append(h('p.muted', 'There are no samples, or the unit has no wave memory.')); return; }
    content.append(h('p.muted', `${count(list.length)} of ${MOST}, ${usedBy(list)} blocks used. A memory module has ${MODULE}.`),
      h('div.table-wrap', h('table.table', h('thead', h('tr', ...['Sample', 'Words', 'Length', 'Rate', 'Loop', ''].map((t) => h('th', t)))), h('tbody', list.map((s) => h('tr',
        h('td', two(s.n)), h('td', wordsText(s.words)), h('td', `${(s.words / s.rate).toFixed(2)} s`), h('td', khz(s.rate)), h('td', loopText(s.loop)),
        h('td', button('Save as WAV', 'Read this sample and save it as a WAV file', run('Save as WAV', () => saveAll([s]))))))))));
  }
  root.append(
    h('div.card.col', h('div.card-title', h('h2', 'Samples in the wave memory')), buttons,
      shortNote(`These are the user samples of the ${NAME}. It needs a memory module, an option. The preset waves cannot be read.`),
      shortNote(`To play a new sample, use the ${NAME}: UTILITY, 5:Wave, EDIT, 1:Waveform. Set 1-2:Enable to on, select the samples in 1-1:Assign, then select that waveform in a voice. A saved WAV file makes the same sample again: 16 bits, with its loop. A module holds 262,144 words, and each sample takes whole blocks of 256. A new module must be initialized first: UTILITY, 5:Wave, EDIT, 3:Initialize. This erases all samples and waveforms.`)),
    h('div.card.col', content));
  draw();
}
export const samplesPage = { key: 'samples', label: 'Samples', icon: '∿', view };

// ------------------------------------------------------------------ the unit's side, for demo mode
/** modules: 0, 1 or 2. dev(): the device number, or null for all. */
export function simulateSamples({ modules = 1, dev = () => 0 } = {}) {
  const tone = (n, f, soft) => Uint16Array.from({ length: n }, (_, i) => 32768 + Math.round(24000 * Math.exp((-soft * i) / n) * Math.sin(i * f)));
  const list = modules ? [{ words: tone(9000, 0.031, 5), period: 22676, bits: 16, start: 0, end: 8999, type: 0x7f }, { words: tone(4000, Math.PI / 50, 0), period: 31250, bits: 16, start: 2000, end: 3999, type: 0 }] : [];
  let out = null, into = null;
  const reply = (d, sub, ...l) => message(d, sub, ...l);
  const packet = (d) => {
    const { s } = out; if (out.at >= s.words.length) { out = null; return []; }
    const b = [0x7e, d, 2, out.n & 127]; for (let i = 0; i < PACKET; i++) { const w = s.words[out.at + i] ?? 0; b.push(w >> 9, (w >> 2) & 127, (w << 5) & 96); }
    out.at += PACKET; out.n++; return [Uint8Array.from([0xf0, ...b, b.reduce((x, y) => x ^ y, 0), 0xf7])];
  };
  return {
    list,
    handle(b) {
      if (b[1] !== 0x7e || ![1, 2, 3, 0x7d, 0x7f].includes(b[3])) return null;
      const own = dev(), d = b[2]; if (own !== null && d !== own && d !== 127) return [];
      if (b[3] === 3) { const n = Math.min(63, b[4] | (b[5] << 7)), s = list[n]; if (!s) return []; out = { s, at: 0, n: 0 }; return [reply(d, 1, n, 0, 16, ...to3(s.period), ...to3(s.words.length), ...to3(s.start), ...to3(s.end), s.type)]; }
      if (b[3] === 1) {
        const n = three(b, 10); if (list.length >= MOST || usedBy(list.map((s) => ({ words: s.words.length }))) + blocks(n) > modules * MODULE) return [reply(d, 0x7d, 0)];
        into = { at: 0, s: { words: new Uint16Array(n), period: three(b, 7), bits: b[6], start: three(b, 13), end: three(b, 16), type: b[19] } }; list.push(into.s); return [reply(d, 0x7f, 0)];
      }
      if (b[3] === 2 && into) {
        const w = into.s.words; for (let i = 0; i < PACKET && into.at < w.length; i++) w[into.at++] = (b[5 + 3 * i] << 9) | (b[6 + 3 * i] << 2) | (b[7 + 3 * i] >> 5);
        if (into.at >= w.length) into = null;
        return [reply(d, 0x7f, b[4])];
      }
      if (b[3] === 0x7f && out) return packet(d);
      if (b[3] === 0x7d) { out = null; into = null; }
      return [];
    },
  };
}
