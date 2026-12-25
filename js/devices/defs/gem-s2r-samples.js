// The Samples page of the Generalmusic S2R / S2 / S3 Turbo: the 16 places of its sample translator as WAV files and back, by the MIDI Sample
// Dump Standard. What its own MIOS 2.0 does with the messages (run in an emulator, docs/devices/gem-s2r.md):
//
// - It takes and answers them only while its page SAMPLE TRANSLATOR is open, and only with its common channel as the device number.
// - The number in the header is the place, 00 to 15. A used place loses its sample, also when the transfer is stopped: so only empty
//   places are used, and the place is asked for again just before.
// - Its own headers and packets have the device number 0, on every channel.
// - A place without a sample is not answered. With one, the header comes after 0.1 s to 6 s, by the length: the unit copies the sample first
//   and misses what comes meanwhile.
// - It keeps 14 bits. A header with 16 bits is taken too, but 14 need two bytes a word: 60 words a packet.
// - While a message is open on its display it acknowledges everything, stores nothing and answers no request; after a whole sample sent
//   then, it takes none until its page is opened again. So a sample that is there is asked for first, and the new one after the transfer.
// - With a loop, when the first word and the word at the loop start are far apart, it asks on its display before it stores.
// - When two neighbouring words are more than half of the range apart (noise, clicks), it lowers the whole sample until they are not.
// - With its option Cut End it leaves out the words behind the loop.
// - 500,000 words a sample, 1M words for all. Leaving its page without Save loses them.
import { wavOf, openOne, askNew, wordsText, khz, PICK } from '../../core/sample/keep.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { h, clear, toast, confirmDialog, formDialog, pickFiles, downloadBlob, shortNote } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import { headerOf, long } from './yamaha-sample-rates.js';

const NAME = 'S2R', PLACES = 16, PACKET = 60, BITS = 14, MOST = 500000, MEMORY = 0xfffff - 8, FAR = 4096; // (FAR: in 14 bits)
const HEADER = 1, DATA = 2, REQUEST = 3, CANCEL = 0x7d, NAK = 0x7e, ACK = 0x7f;
const three = (b, i) => b[i] | (b[i + 1] << 7) | (b[i + 2] << 14), to3 = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127];
const two = (n) => String(n).padStart(2, '0'), count = (n) => `${n} ${n === 1 ? 'sample' : 'samples'}`, time = (words) => (words / PACKET) * 0.046;
const message = (d, sub, ...l) => Uint8Array.from([0xf0, 0x7e, d, sub, ...l, 0xf7]);
const isSds = (m, d, ...subs) => m[1] === 0x7e && (m[2] === d || m[2] === 0) && subs.includes(m[3]);
const sum = (m) => { let x = 0; for (let i = 1; i < m.length - 2; i++) x ^= m[i]; return x & 127; };
const packet = (d, n, words, from) => { const m = new Uint8Array(127); m.set([0xf0, 0x7e, d, DATA, n & 127]); for (let i = 0; i < PACKET; i++) { const v = words[from + i] ?? 0; m[5 + 2 * i] = v >> 7; m[6 + 2 * i] = v & 127; } m[125] = sum(m); m[126] = 0xf7; return m; };

/** The places without a sample. */
export const freeOf = (list) => Array.from({ length: PLACES }, (_, n) => n).filter((n) => !list.some((s) => s.n === n));
/** The most words a new sample can have beside these. */
export const roomFor = (list) => Math.max(0, Math.min(MOST, MEMORY - list.reduce((a, s) => a + s.words, 0)));
/** By how much the unit lowers a sample: 1, or less when two neighbouring words are too far apart. */
export function levelOf(values) { let step = 0; for (let i = 1; i < values.length; i++) step = Math.max(step, Math.abs(values[i] - values[i - 1])); return step > 8191 ? 8191 / step : 1; }
/** The rates for a file of hz: the unit takes nearly every one. */
export const ratesOf = (hz) => [...new Set([hz, 48000, 44100, 32000, 22050, 16000, 11025, 8000])].filter((x) => x >= 500 && x < 65000).map((x) => ({ hz: x, text: (words) => long(time(words)) }));

// ------------------------------------------------------------------ transfers
const PAGE = 'its page SAMPLE TRANSLATOR';
const SILENT = `The ${NAME} did not answer. Open ${PAGE}. Then check the connection in both directions and the device ID.`;
const BLOCKED = `If the display of the ${NAME} shows a message, close it with enter. If it still takes no samples, save yours and open ${PAGE} again.`;
const later = new WeakMap(); // g -> { stop: ends the listening, rest: ms to wait before the next message }
/**
 * Runs fn(io, d) with the port to itself; the unit is told when it is stopped or fails. -> what fn gives, or null. Between transfers what still
 * comes is cancelled: the header of a long sample after a stop, or the answers to requests that waited while a message was open.
 */
async function transfer(g, title, direction, fn) {
  await g.client?.drain?.();
  return startTransfer(g, {
    title, direction, stopped: 'Stopped. Read the list again.', done: () => null,
    run: async (io) => {
      const d = (g.ctx.deviceId ?? 0) & 15, cancel = () => g.transport.send(message(d, CANCEL, 0)), was = later.get(g); let rest = 0;
      try { if (was?.rest) await io.wait(was.rest); was?.stop(); return await fn(io, d); } catch (e) { if (io.signal.aborted || e.cancel) { cancel(); rest = 800; } throw e; } finally {
        was?.stop(); later.set(g, { rest, stop: g.transport.on('sysex', (m) => { if (isSds(m, d, HEADER, DATA, ACK)) cancel(); }) ?? (() => {}) });
      }
    },
  });
}
const failed = (text) => Object.assign(new Error(text), { cancel: true });
const place = (m, d) => { const s = isSds(m, d, HEADER) ? headerOf(m) : null; return s && { n: s.n, words: s.words, rate: s.rate, loop: s.loop }; };
/** Asks which sample is in a place, ms at most, and stops the unit when it begins to send it. n: null: only waits, for any. any: the header of another place counts too. */
async function look(io, d, n, ms, any = false) {
  for (let first = true, end = performance.now() + ms; ; first = false) {
    const p = io.waitFor((m) => place(m, d), Math.max(1, first ? ms : end - performance.now())); if (first && n !== null) io.send(message(d, REQUEST, n, 0));
    const m = await p; if (!m) return null;
    io.send(message(d, CANCEL, 0)); await io.wait(120); const s = place(m, d); if (any || n === null || s.n === n) return s;
  }
}
/** The samples in the unit, from the headers alone. */
export async function readList(io, d) {
  const found = new Map(); let n = 0;
  for (let asked = 0; asked < 4 * PLACES; asked++) {
    // (a long sample answers late, and what was asked meanwhile is lost: go on behind it. At the end, time for the longest one.)
    const s = n < PLACES ? await look(io, d, n, 400, true) : await look(io, d, null, 6500);
    if (s) { found.set(s.n, s); n = s.n + 1; } else if (n >= PLACES) break; else n++;
    io.progress(n, PLACES + 1, `Place ${two(Math.min(n, PLACES - 1))}`);
  }
  return [...found.values()].sort((a, b) => a.n - b.n);
}
export const listOf = (g) => transfer(g, 'Reading the list of samples', 'read', readList);

/** One sample -> { values: its words, unsigned, 14 bits; rate; loop }. */
async function readSample(io, d, n, progress = () => {}) {
  const first = io.waitFor((m) => place(m, d)?.n === n, 9000); io.send(message(d, REQUEST, n, 0));
  const head = await first; if (!head) throw new Error(`No sample came from place ${two(n)}. Open ${PAGE} and read the list again.`);
  const s = place(head, d), values = new Uint16Array(s.words); let last = 0, bad = 0;
  for (let at = 0, no = 0; at < s.words;) {
    const p = io.waitFor((m) => isSds(m, d, DATA, CANCEL), 3000); io.send(message(d, bad ? NAK : ACK, last));
    const m = await p; if (!m || m[3] === CANCEL) throw failed(`The ${NAME} stopped sending the sample of place ${two(n)}. Try again.`);
    if (m.length !== 127 || sum(m) !== m[125] || m[4] !== (no & 127)) { if (++bad > 5) throw failed(`The sample of place ${two(n)} came damaged. Try again.`); last = no & 127; continue; }
    bad = 0; last = m[4]; no++; for (let i = 0; i < PACKET && at < s.words; i++) values[at++] = (m[5 + 2 * i] << 7) | m[6 + 2 * i];
    progress(at / s.words);
  }
  const end = io.waitFor((m) => isSds(m, d, CANCEL), 1000); io.send(message(d, ACK, last)); await end; await io.wait(150);
  return { ...s, values };
}
/** Saves samples as WAV files: one as it is, more in a ZIP file. */
export async function saveSamples(g, list, { save = downloadBlob } = {}) {
  const all = list.reduce((a, s) => a + s.words, 0); let before = 0;
  const files = await transfer(g, list.length === 1 ? `Reading sample ${two(list[0].n)}` : `Reading ${list.length} samples`, 'read', async (io, d) => {
    const out = [];
    for (const s of list) { const x = await readSample(io, d, s.n, (f) => io.progress(before + f * s.words, all, `Sample ${two(s.n)}`)); before += s.words; out.push({ name: `s2r-sample-${two(s.n)}.wav`, bytes: wavOf(x.values, x.rate, x.loop, BITS) }); }
    return out;
  });
  if (!files) return null;
  if (files.length === 1) save(files[0].bytes, files[0].name, 'audio/wav'); else save(zipBytes(files), 's2r-samples.zip', 'application/zip');
  toast(files.length === 1 ? `Saved ${files[0].name}.` : `Saved ${files.length} samples as WAV in one ZIP file.`, 'good', 6000);
  return files;
}

async function sendSample(io, d, n, { values, hz, loop }, progress) {
  const words = values.length, range = loop ? [...to3(loop.start), ...to3(loop.end), loop.alternate ? 1 : 0] : [0, 0, 0, 0, 0, 0, 0x7f];
  const say = (bytes, ms) => { const p = io.waitFor((m) => isSds(m, d, ACK, NAK, CANCEL), ms); io.send(bytes); return p; };
  let r = await say(message(d, HEADER, n, 0, BITS, ...to3(Math.round(1e9 / hz)), ...to3(words), ...range), 4000);
  if (!r) throw failed(SILENT);
  if (r[3] !== ACK) throw new Error(`The ${NAME} refused the sample. Nothing was stored. Close the message on its display.`);
  for (let at = 0, no = 0, bad = 0; at < words;) {
    r = await say(packet(d, no, values, at), 2500);
    if (r?.[3] === NAK && ++bad <= 5) continue;
    if (r?.[3] !== ACK) throw failed(`The ${NAME} stopped taking the sample. Nothing was stored. Close the message on its display.`);
    bad = 0; no++; at += PACKET; progress(Math.min(1, at / words));
  }
}
/** A WAV or AIFF file becomes a new sample. list: the samples that are there (else they are read). -> the list with the new one, or null. */
export async function importSample(g, { list = null, pick = pickFiles, form = formDialog } = {}) {
  const picked = []; for (const f of await pick(PICK, true)) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  if (!picked.length) return null;
  const there = list ?? await listOf(g); if (!there) return null;
  const free = freeOf(there), room = roomFor(there); if (!free.length) throw new Error(`All ${PLACES} places have a sample. Delete one on the ${NAME} and read the list again.`);
  if (room < 2) throw new Error(`The sample memory of the ${NAME} is full.`);
  const r = await openOne(picked, { readSide: () => null, mine: () => false, words: 0, bits: BITS });
  const x = await askNew({ g, form }, r, { model: NAME, words: room, rates: ratesOf(r.sound.rate), bits: BITS }); if (!x) return null;
  const { values, loop } = x, words = values.length, hz = x.rate.hz; if (words < 2) throw new Error('The sound is too short.');
  const level = levelOf(values), far = !!loop && Math.abs(values[0] - values[loop.start]) * level >= FAR;
  const go = await form('Send sample', [
    { key: 'place', label: 'Place', type: 'select', value: String(free[0]), options: free.map((n) => ({ value: String(n), label: two(n) })) },
    ...(far ? [{ key: 'first', label: 'First word', type: 'select', value: 'fit', options: [{ value: 'fit', label: 'Fit to the loop' }, { value: 'keep', label: 'Keep, without Detune' }] }] : []),
    { key: 'check', label: 'Check', type: 'select', value: 'no', options: [{ value: 'no', label: 'None' }, { value: 'yes', label: 'Read it back' }] },
  ], 'Send', `Select a place that the ${NAME} shows as empty. ${wordsText(words)} words take ${long(time(words))}.${level < 1 ? ` The ${NAME} lowers the level by ${Math.max(0.1, -20 * Math.log10(level)).toFixed(1)} dB, because two words next to each other are too far apart.` : ''}${far ? ` Detune works only if the first word is near the word at the loop start. If you keep it, press enter on the ${NAME} when it shows a warning.` : ''}`);
  if (!go) return null;
  const n = Number(go.place), keep = far && go.first === 'keep'; if (far && !keep) values[0] = values[loop.start];
  const result = await transfer(g, `Sending "${r.name}"`, 'send', async (io, d) => {
    const known = there.reduce((a, s) => (a && a.words <= s.words ? a : s), null);
    if (known && !await look(io, d, known.n, 1500 + known.words * 0.0065, true)) { lists.delete(g); throw new Error(`Sample ${two(known.n)} did not answer. Nothing was sent. ${BLOCKED} Then read the list again.`); }
    if (await look(io, d, n, 1200)) throw new Error(`Place ${two(n)} has a sample now. Read the list again. Nothing was sent.`);
    const progress = (f) => io.progress(Math.round(f * words), words, `${wordsText(Math.round(f * words))} of ${wordsText(words)} words`);
    await sendSample(io, d, n, { values, hz, loop }, progress);
    if (keep) io.progress(words, words, `Press enter on the ${NAME}`);
    let s = null; for (let t = 0; !s && t < (keep ? 2 : 4); t++) { await io.wait(500); s = await look(io, d, n, (keep ? 60000 : 3000) + words * 0.0065); } // (a request waits while the warning is open)
    if (!s) throw new Error(`The ${NAME} did not store the sample. Its memory can be full. ${BLOCKED}`);
    let same = (s.words === words || s.words === (loop?.end ?? -2) + 1) && Math.abs(s.rate - hz) <= 3 + hz * hz / 1e9 && (loop ? s.loop?.start === loop.start && s.loop.end === loop.end && !!s.loop.alternate === !!loop.alternate : !s.loop);
    if (same && go.check === 'yes') { const back = await readSample(io, d, n, progress); same = back.values.every((v, i) => (level < 1 ? Math.abs(v - 8192 - (values[i] - 8192) * level) < 1.5 : v === values[i])); }
    return { same, s };
  });
  if (!result) { lists.delete(g); return null; }
  if (!result.same) { lists.delete(g); throw new Error('The sample was read back different. Delete it, then send it again.'); }
  const other = r.ignored.length ? ` Not used: ${r.ignored.join(', ')}.` : '';
  toast(`"${r.name}" is in place ${two(n)} of the ${NAME}. ${x.text}${other} Save it on the ${NAME} to keep it.`, 'good', 12000);
  return [...there, result.s].sort((a, b) => a.n - b.n);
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
    if (!list.length) { content.append(h('p.muted', `No sample came. The places are empty, the ${NAME} does not show ${PAGE}, or it shows a message.`)); return; }
    content.append(h('div.table-wrap', h('table.table', h('thead', h('tr', ...['Place', 'Words', 'Length', 'Rate', 'Loop', ''].map((t) => h('th', t)))), h('tbody', list.map((s) => h('tr',
      h('td', two(s.n)), h('td', wordsText(s.words)), h('td', `${(s.words / s.rate).toFixed(2)} s`), h('td', khz(s.rate)), h('td', s.loop ? (s.loop.alternate ? 'both ways' : 'loop') : '-'),
      h('td', button('Save as WAV', 'Read this sample and save it as a WAV file', run('Save as WAV', () => saveAll([s]))))))))));
  }
  root.append(
    h('div.card.col', h('div.card-title', h('h2', 'Samples in the sample translator')), buttons,
      shortNote(`First open the page on the ${NAME}: Edit Sound, sample trs., enter. Keep it open, and close any message on its display with enter. This page cancels the sound in edit.`),
      shortNote(`To keep a new sample, make a sound with it on the ${NAME}: select the sample with the dial, press Assign, then set the lowest and the highest key with enter. Press Save, name the waveform and the sound, and select a program. If you leave the page without Save, its samples are lost. To read the samples of a saved sound, select that sound on the current track, open the page and answer Load with enter. The ${NAME} keeps 14 bits, the loop and the rate, but no names over MIDI. A saved WAV file makes the same sample again. When you save a sound, the ${NAME} can change the first word of its sample to fit the loop.`)),
    h('div.card.col', content));
  draw();
}
export const samplesPage = { key: 'samples', label: 'Samples', icon: '∿', view };

// ------------------------------------------------------------------ the unit's side, for demo mode
export function simulateSamples() {
  const tone = (n, f, soft) => Uint16Array.from({ length: n }, (_, i) => 8192 + Math.round(6000 * Math.exp((-soft * i) / n) * Math.sin(i * f)));
  const places = new Map([[0, { words: tone(3000, 0.31, 5), period: 22676, start: 0, end: 0, type: 0x7f }], [1, { words: tone(2000, Math.PI / 50, 0), period: 31250, start: 1000, end: 1999, type: 0 }]]);
  const unit = { places, open: true, deaf: false }; let into = null, out = null;
  const next = (d) => { if (out.at >= out.s.words.length) { out = null; return [message(d, CANCEL, 0)]; } return [packet(0, out.at / PACKET, out.s.words, out.at)]; };
  /** null: not a sample message. deaf: a message is open on its display. */
  unit.handle = (b, own = 0) => {
    if (b[1] !== 0x7e || ![HEADER, DATA, REQUEST, CANCEL, NAK, ACK].includes(b[3])) return null;
    const d = b[2]; if (!unit.open || d !== own) return [];
    if (b[3] === REQUEST) { const n = b[4] & 15, s = unit.deaf ? null : places.get(n); if (!s) return []; out = { s, at: -PACKET }; return [message(0, HEADER, n, 0, BITS, ...to3(s.period), ...to3(s.words.length), ...to3(s.start), ...to3(s.end), s.type)]; }
    if (b[3] === ACK || b[3] === NAK) { if (!out) return []; if (b[3] === ACK || out.at < 0) out.at += PACKET; return next(d); }
    if (b[3] === CANCEL) { into = out = null; return []; }
    if (b[3] === HEADER) {
      const words = three(b, 10); if (words > MOST || b[6] !== BITS) return [message(d, CANCEL, 0)];
      into = { n: b[4] & 15, at: 0, s: { words: new Uint16Array(words), period: three(b, 7), start: three(b, 13), end: three(b, 16), type: b[19] } }; places.delete(into.n); return [message(d, ACK, 0)];
    }
    if (into) {
      const w = into.s.words; for (let i = 0; i < PACKET && into.at < w.length; i++) w[into.at++] = (b[5 + 2 * i] << 7) | b[6 + 2 * i];
      if (into.at >= w.length) { if (!unit.deaf && [...places.values()].reduce((a, s) => a + s.words.length, w.length) <= MEMORY) places.set(into.n, into.s); into = null; }
    }
    return [message(d, ACK, b[4])];
  };
  return unit;
}
