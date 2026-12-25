// The Samples page of the GEM Equinox: the samples in its Sample Translator as WAV files and back, by the MIDI Sample Dump Standard. What the
// routines of its own OS do with the messages (run in an emulator, docs/devices/gem-equinox.md):
//
// - It takes them only while the Sample Translator is open (its window for a dump opens by itself). The device number is not checked.
// - A new sample takes the first free place, 0 to 31; the number in the header is not used. So nothing is replaced. No memory: it stores nothing
//   and sends a cancel that is cut off (F0 7E n 7D FF), so the editor hears nothing. It then gives back the memory of the last sample it
//   received or sent, although that sample is still in its list: so the page says to look at the free memory first.
// - It stores 16 bits, and sends 16-bit packets with the lowest 2 bits empty. It answers a wrong sum with NAK.
// - A request for an empty place is not answered. But it sends the sample with that number in the order of loading, not that of the place: after
//   an erase the two differ, and for a number behind the last sample it sends nonsense. So such numbers are left out, and the samples that
//   cannot be asked for come back when the empty place is filled.
// - After the last packet it sends nothing more.
// - It knows a loop or none: both directions become forward, and a loop start of 0 becomes 1.
// - A cancel while it receives is taken for a packet. So a stop only ends the packets: some seconds (5000 of
//   its ticks) after the last one it sends a cancel, shows a message and drops the sample. After a header alone it waits for ever: so a stop waits for the first packet.
// - The rate is a whole number of Hz, 65,535 at most.
import { wavOf, openOne, askNew, wordsText, khz, PICK } from '../../core/sample/keep.js';
import { SampleDump } from '../../core/midi/sds.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { h, clear, toast, confirmDialog, formDialog, pickFiles, downloadBlob, shortNote } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import { headerOf, long } from './yamaha-sample-rates.js';

const NAME = 'Equinox', PLACES = 32, PACKET = 40, MOST = 0x1fffff, PAGE = 'the Sample Translator';
const HEADER = 1, REQUEST = 3, CANCEL = 0x7d;
const two = (n) => String(n).padStart(2, '0'), count = (n) => `${n} ${n === 1 ? 'sample' : 'samples'}`, time = (words) => (words / PACKET) * 0.046;
const message = (d, sub, ...l) => Uint8Array.from([0xf0, 0x7e, d, sub, ...l, 0xf7]);
const three = (b, i) => b[i] | (b[i + 1] << 7) | (b[i + 2] << 14), to3 = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127];
/** The first place without a sample; -1: none. places: those with one. */
export const freeOf = (places) => { for (let n = 0; n < PLACES; n++) if (!places.includes(n)) return n; return -1; };
const placesOf = (list) => list.places ?? list.map((s) => s.n);
export const ratesOf = (hz) => [...new Set([hz, 48000, 44100, 32000, 22050, 16000, 11025, 8000])].filter((x) => x >= 500 && x < 65000).map((x) => ({ hz: x, text: (words) => long(time(words)) }));

// ------------------------------------------------------------------ transfers
const SILENT = `The ${NAME} did not answer.`;
const DROPPED = `Nothing was stored. After some seconds the ${NAME} shows a timeout message: close it.`;
const LONGEST = 25000, later = new WeakMap(); // g -> after a stop: { ready: the unit has sent its cancel, off }
/** Runs fn(io, sds) with the port to itself. reading: a stop is told to the unit; else late: { packets } it waits for the first packet. -> what fn gives, or null: stopped, or failed and told. */
async function transfer(g, title, reading, fn, late = null) {
  await g.client?.drain?.();
  return startTransfer(g, {
    title, direction: reading ? 'read' : 'send', stopped: reading ? 'Stopped.' : `Stopped. ${DROPPED}`, done: () => null,
    run: async (io) => {
      const d = g.ctx.deviceId ?? 0, sds = new SampleDump({ send: (b) => { if (!io.signal.aborted) io.send(b); else if (!reading) g.transport.send(Uint8Array.from(b)); }, on: (e, f) => g.transport.on(e, f) }, d);
      const stop = () => { if (reading || late.packets) sds.cancelled = true; if (reading) g.transport.send(message(d, CANCEL, 0)); }; io.signal.addEventListener('abort', stop, { once: true });
      const was = later.get(g);
      if (was) { for (let t = 0; t < LONGEST && !was.ready; t += 200) { io.progress(0, 1, `The ${NAME} ends the last transfer`); await io.wait(200); } was.off?.(); later.delete(g); await io.wait(300); }
      try { return await fn(io, sds); } catch (e) {
        if (reading || late.packets) { const s = { ready: reading }; if (!reading) s.off = g.transport.on('sysex', (m) => { if (m[1] === 0x7e && m[3] === CANCEL) s.ready = true; }); later.set(g, s); }
        if (reading && !io.signal.aborted) g.transport.send(message(d, CANCEL, 0)); throw e;
      }
    },
  });
}
/** Asks which sample is in a place, ms at most, and stops the unit before it sends the words. -> { n, words, rate, loop } or null. */
async function look(io, d, n, ms) {
  const p = io.waitFor((m) => headerOf(m)?.n === n, ms); io.send(message(d, REQUEST, n, 0)); const m = await p; if (!m) return null;
  const end = io.waitFor((r) => r[1] === 0x7e && r[3] === CANCEL, 500); io.send(message(d, CANCEL, 0)); await end; await io.wait(60);
  const { words, rate, loop } = headerOf(m); return { n, words, rate, loop };
}
/** The samples in the unit that it can send, from the headers alone. Their numbers: the order of loading. places: all places with a sample. */
export async function readList(io, d) {
  const list = []; for (let n = 0; n < PLACES; n++) { const s = await look(io, d, n, 350); if (s) list.push(s); io.progress(n + 1, PLACES, `Place ${two(n)}`); }
  const places = list.map((s) => s.n); return Object.assign(list.filter((s) => s.n < list.length), { places });
}
export const listOf = (g) => transfer(g, 'Reading the list of samples', true, (io) => readList(io, g.ctx.deviceId ?? 0));

/** One sample -> { values: its words, unsigned, 16 bits; rate; loop }. */
async function readSample(g, sds, n, progress) {
  let head = null; const off = g.transport.on('sysex', (m) => { head ??= headerOf(m); });
  let r; try { r = await sds.receive(n, progress); } catch (e) { throw new Error(/No dump header/.test(e.message) ? `No sample came from place ${two(n)}. Open ${PAGE} and read the list again.` : e.message); } finally { off(); }
  if (r.missing || head?.n !== n || r.samples.length !== head.words) throw new Error(`The sample of place ${two(n)} did not come completely. Try again.`);
  return { values: Uint16Array.from(r.samples, (v) => v + 32768), rate: head.rate, loop: head.loop };
}
/** Saves samples as WAV files: one as it is, more in a ZIP file. */
export async function saveSamples(g, list, { save = downloadBlob } = {}) {
  const all = list.reduce((a, s) => a + s.words, 0); let before = 0;
  const files = await transfer(g, list.length === 1 ? `Reading sample ${two(list[0].n)}` : `Reading ${list.length} samples`, true, async (io, sds) => {
    const out = [];
    for (const s of list) { const x = await readSample(g, sds, s.n, (f) => io.progress(before + f * s.words, all, `Sample ${two(s.n)}`)); before += s.words; out.push({ name: `equinox-sample-${two(s.n)}.wav`, bytes: wavOf(x.values, x.rate, x.loop, 16) }); await io.wait(200); }
    return out;
  });
  if (!files) return null;
  if (files.length === 1) save(files[0].bytes, files[0].name, 'audio/wav'); else save(zipBytes(files), 'equinox-samples.zip', 'application/zip');
  toast(files.length === 1 ? `Saved ${files[0].name}.` : `Saved ${files.length} samples as WAV in one ZIP file.`, 'good', 6000);
  return files;
}
/** A WAV or AIFF file becomes a new sample. list: the samples that are there (else they are read). -> the list with the new one, or null. */
export async function importSample(g, { list = null, pick = pickFiles, form = formDialog } = {}) {
  const picked = []; for (const f of await pick(PICK, true)) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  if (!picked.length) return null;
  const there = list ?? await listOf(g); if (!there) return null;
  const places = placesOf(there), at = freeOf(places), n = places.length, d = g.ctx.deviceId ?? 0; if (at < 0) throw new Error(`All ${PLACES} places have a sample. Erase one on the ${NAME} and read the list again.`);
  if (n !== at && !places.includes(n)) throw new Error(`The ${NAME} has several empty places between its samples. Erase the samples behind place ${two(at)}, then read the list again.`);
  const r = await openOne(picked, { readSide: () => null, mine: () => false, words: 0, bits: 16 });
  const x = await askNew({ g, form }, r, { model: NAME, words: MOST, rates: ratesOf(r.sound.rate), bits: 16 }); if (!x) return null;
  const { values, loop } = x, words = values.length, hz = x.rate.hz; if (words < 2) throw new Error('The sound is too short.');
  if (loop && loop.end <= Math.max(1, loop.start)) throw new Error('The loop of the file is too short.');
  const go = await form('Send sample', [{ key: 'check', label: 'Check', type: 'select', value: 'no', options: [{ value: 'no', label: 'None' }, { value: 'yes', label: 'Read it back' }] }], 'Send',
    `"${r.name}" goes to place ${two(at)} and replaces nothing. It needs ${Math.ceil(words / 512)} KB of sample memory. ${wordsText(words)} words take ${long(time(words))}. Look at the free memory first (SYSTEM, OTHER, INFO on the ${NAME}): if it is too small, the last sample can be lost.${loop?.alternate ? ` The ${NAME} plays its loop forward only.` : ''}`);
  if (!go) return null;
  const late = { packets: false };
  const result = await transfer(g, `Sending "${r.name}"`, false, async (io, sds) => {
    const known = there.reduce((a, s) => (a && a.words <= s.words ? a : s), null), text = (f) => `${wordsText(Math.round(f * words))} of ${wordsText(words)} words`;
    if ((known && !await look(io, d, known.n, 1500)) || await look(io, d, at, 500)) { lists.delete(g); throw new Error(`The samples in the ${NAME} have changed, or it does not show ${PAGE}. Nothing was sent. Read the list again.`); }
    try {
      await sds.send(Int16Array.from(values, (v) => v - 32768), { number: n, sampleRate: hz, ...(loop ? { loop: true, loopStart: loop.start, loopEnd: loop.end } : {}), strict: SILENT, onProgress: (f) => { late.packets = true; if (io.signal.aborted) sds.cancelled = true; io.progress(Math.round(f * words), words, text(f)); } });
    } catch (e) {
      throw io.signal.aborted ? e : new Error(late.packets ? `The ${NAME} stopped taking the sample. ${DROPPED}` : `The ${NAME} did not take the sample. Nothing was stored. Its sample memory is full, or it does not show ${PAGE}. If it shows a window for the sample, press ESCAPE.`);
    }
    await io.wait(500); const s = await look(io, d, n, 10000 + words * 0.01) ?? await look(io, d, n, 5000); // (it prepares the sample for playing first)
    if (!s) throw new Error(`The sample was sent, but the ${NAME} does not have it in place ${two(at)}. Read the list again.`);
    let same = s.words === words && Math.abs(s.rate - hz) <= 3 + hz * hz / 1e9 && (loop ? s.loop?.start === Math.max(1, loop.start) && s.loop.end === loop.end : !s.loop);
    if (same && go.check === 'yes') { const back = await readSample(g, sds, n, (f) => io.progress(Math.round(f * words), words, text(f))); same = back.values.every((v, i) => v === (values[i] & ~3)); }
    return { same, s };
  }, late);
  if (!result) { lists.delete(g); return null; }
  if (!result.same) { lists.delete(g); throw new Error('The sample was read back different. Erase it, then send it again.'); }
  const other = r.ignored.length ? ` Not used: ${r.ignored.join(', ')}.` : '';
  toast(`"${r.name}" is in place ${two(at)} of the ${NAME}. ${x.text}${other} Store it on the ${NAME} to keep it.`, 'good', 12000);
  if (at !== n) { lists.delete(g); return listOf(g); } // (the empty place is filled: now it can send the others too)
  return Object.assign([...there, result.s], { places: [...places, at] });
}

// ------------------------------------------------------------------ the page
const lists = new WeakMap(); // the list as last read, while the unit's pages are open
function view(root, g) {
  const buttons = h('div.row'), content = h('div.col'); let busy = false;
  const run = (what, f) => async () => { if (busy) return; busy = true; draw(); try { await f(); } catch (e) { toast(`${what}: ${e.message}`, 'bad', 12000); } finally { busy = false; draw(); } };
  const saveAll = async (list) => { const words = list.reduce((a, s) => a + s.words, 0); if (await confirmDialog('Save as WAV', `${count(list.length)}. ${wordsText(words)} words take ${long(time(words))}.`, 'Read')) await saveSamples(g, list); };
  const button = (text, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: off || busy, onclick: f }, text);
  function draw() {
    const list = lists.get(g);
    clear(buttons).append(
      button('Read list', 'Read which places have a sample', run('Read list', async () => { const l = await listOf(g); if (l) lists.set(g, l); })),
      button('Save all as WAV', list?.length ? 'One WAV file for each sample, in a ZIP file' : 'First read the list', run('Save all as WAV', () => saveAll(list)), !list?.length),
      button('Import WAV…', 'A WAV or AIFF file becomes a new sample in the unit', run('Import WAV', async () => { const l = await importSample(g, { list: lists.get(g) }); if (l) lists.set(g, l); })));
    clear(content);
    if (!list) { content.append(h('p.muted', 'The list was not read yet.')); return; }
    if (!list.length) { content.append(h('p.muted', `No sample came. ${PAGE[0].toUpperCase()}${PAGE.slice(1)} is empty or not open.`)); return; }
    if (list.places?.length > list.length) content.append(h('p.muted', `${count(list.places.length - list.length)} cannot be read, because a sample was erased. Import a sample into the empty place, then read the list again.`));
    content.append(h('div.table-wrap', h('table.table', h('thead', h('tr', ...['Number', 'Words', 'Length', 'Rate', 'Loop', ''].map((t) => h('th', t)))), h('tbody', list.map((s) => h('tr',
      h('td', two(s.n)), h('td', wordsText(s.words)), h('td', `${(s.words / s.rate).toFixed(2)} s`), h('td', khz(s.rate)), h('td', s.loop ? 'loop' : '-'),
      h('td', button('Save as WAV', 'Read this sample and save it as a WAV file', run('Save as WAV', () => saveAll([s]))))))))));
  }
  root.append(
    h('div.card.col', h('div.card-title', h('h2', 'Samples in the Sample Translator')), buttons,
      shortNote(`First open the Sample Translator on the ${NAME}: press SAMPLE. If another page opens, press SAMPLE again. Press ENTER to edit the samples of the selected sound again, or ESCAPE for new samples. Keep the page open. The ${NAME} needs optional sample memory.`),
      shortNote(`To keep a new sample, make a sound with it on the ${NAME}: press ASSIGN (F3), then ENTER for the full range of keys, then ESCAPE. Then press STORE and select a name and a place. The ${NAME} stores 16 bits and sends 14 bits back, with the loop and the rate, but no names. The numbers follow the order in which the samples were loaded.`)),
    h('div.card.col', content));
  draw();
}
export const samplesPage = { key: 'samples', label: 'Samples', icon: '∿', view };

// ------------------------------------------------------------------ the unit's side, for demo mode
export function simulateSamples({ words: memory = 2 ** 20 } = {}) {
  const tone = (n, f, soft) => Uint16Array.from({ length: n }, (_, i) => (32768 + Math.round(24000 * Math.exp((-soft * i) / n) * Math.sin(i * f))) & ~3);
  const places = new Map([[0, { words: tone(3000, 0.31, 5), rate: 44100, start: 1, end: 2999, type: 0x7f }], [1, { words: tone(2000, Math.PI / 50, 0), rate: 32000, start: 1000, end: 1999, type: 0 }]]);
  const unit = { places, open: true }; let into = null, out = null;
  const packet = (d, w, p) => { const m = [0x7e, d, 2, p & 127]; for (let i = 0; i < PACKET; i++) { const v = w[p * PACKET + i] ?? 0; m.push(v >> 9, (v >> 2) & 127, 0); } return Uint8Array.from([0xf0, ...m, m.reduce((x, y) => x ^ y, 0), 0xf7]); };
  /** null: not a sample message. */
  unit.handle = (b, own = 0) => {
    if (b[1] !== 0x7e || ![HEADER, 2, REQUEST, CANCEL, 0x7e, 0x7f].includes(b[3])) return null;
    if (!unit.open) return [];
    if (b[3] === REQUEST) {
      const n = b[4] | (b[5] << 7), s = places.get(n); if (!s || into || out) return []; out = { w: s.words, p: -1 };
      return [message(own, HEADER, n, 0, 16, ...to3(Math.floor(1e9 / s.rate)), ...to3(s.words.length), ...to3(s.start), ...to3(s.end), s.type)];
    }
    if (b[3] === 0x7f || b[3] === 0x7e) { if (!out) return []; if (b[3] === 0x7f) out.p++; if (out.p * PACKET >= out.w.length) { out = null; return []; } return [packet(own, out.w, Math.max(0, out.p))]; }
    if (b[3] === CANCEL) { if (into) { into = null; return []; } out = null; return [message(own, CANCEL, 0)]; }
    if (b[3] === HEADER) {
      const words = three(b, 10); if (into || out) return []; if ([...places.values()].reduce((a, s) => a + s.words.length, words) > memory) return [];
      into = { at: 0, s: { words: new Uint16Array(words), rate: Math.floor(1e9 / three(b, 7)), start: three(b, 13) || 1, end: three(b, 16) || words - 1, type: b[19] === 0x7f ? 0x7f : 0 } }; return [message(b[2], 0x7f, b[4])];
    }
    if (!into) return [];
    const w = into.s.words; for (let i = 0; i < PACKET && into.at < w.length; i++) w[into.at++] = (b[5 + 3 * i] << 9) | (b[6 + 3 * i] << 2) | (b[7 + 3 * i] >> 5);
    if (into.at >= w.length) { const n = freeOf([...places.keys()]); if (n >= 0) places.set(n, into.s); into = null; }
    return [message(b[2], 0x7f, b[4])];
  };
  return unit;
}
