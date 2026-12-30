// The Samples page of the Oberheim DPX-1: its sounds as WAV files and back, by the MIDI Sample Dump Standard. What the unit's own programs
// 2.2 and 1.5 do with the messages (run in an emulator, docs/devices/oberheim-dpx1.md):
//
// - Any channel byte is taken. Request n (0-127) is answered with that sample, or not at all when there is none: the list is read by asking.
// - It holds 12 bits. Dumps with more than 14 bits come out wrong, so this page has a sender of its own that sends 12.
// - When the loop ends with the last word (or there is none), it adds a copy of that word, and sends it too.
// - The first dump after a disk (or after a dump that was cut off) clears the whole memory; so does a number that is in use. Others are added.
// - Loop type 0 is forward, every other type is back and forth; start = end is no loop.
// - A packet with a wrong number ends the dump without an answer. A damaged one is asked for again.
import { wavOf, openFiles, readSound, toValues, wordsText, khz, PICK } from '../../core/sample/keep.js';
import { SampleDump, rateFromPeriod } from '../../core/midi/sds.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { h, clear, toast, confirmDialog, formDialog, pickFiles, downloadBlob, shortNote } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import { headerOf, long } from './yamaha-sample-rates.js';

const NAME = 'DPX-1', NUMBERS = 128, CHANNEL = 0;
export const MEMORY = 524288; // words
const two = (n) => String(n).padStart(2, '0'), to3 = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127];
const message = (sub, ...l) => Uint8Array.from([0xf0, 0x7e, CHANNEL, sub, ...l, 0xf7]);
const count = (n) => `${n} ${n === 1 ? 'sample' : 'samples'}`, seconds = (words) => (words / 60) * 0.045;
const SILENT = `The ${NAME} did not answer. Check the cables in both directions, and set MIDI Echo (EC) to off.`;
const BROKEN = `The next sample you send clears the memory of the ${NAME}.`;

/** The period sent for a rate: the unit counts in steps of 100 ns. */
export const periodOf = (hz) => Math.max(1, Math.round(1e7 / hz)) * 100;
/** The words that are free beside the samples of a list. */
export const roomFor = (list) => Math.max(0, MEMORY - list.reduce((a, s) => a + s.words, 0) - 1);
/** A sample dump header -> a sample of the list, its loop only when it is one. added: whether the last word is the unit's copy. */
export function sampleOf(m) {
  const s = headerOf(m); if (!s) return null;
  return { n: s.n, words: s.words, rate: s.rate, loop: s.loop && s.loop.end > s.loop.start ? s.loop : null, added: s.loop?.end === s.words - 2 };
}
/** The same for a sample that was sent: { n, values, period, loop }. */
const sampleSent = (x) => { const words = x.values.length, added = !x.loop || x.loop.end >= words - 1; return { n: x.n, words: words + (added ? 1 : 0), rate: rateFromPeriod(x.period), loop: x.loop, added }; };
export const headerMsg = (n, words, period, loop) => message(1, n & 127, n >> 7, 12, ...to3(period), ...to3(words), ...to3(loop ? loop.start : words - 1), ...to3(loop ? loop.end : words - 1), loop?.alternate ? 1 : 0);
/** Packet k of 12-bit values: 60 words of two bytes. */
export function packetMsg(k, values) {
  const b = [0x7e, CHANNEL, 2, k & 127];
  for (let i = 0; i < 60; i++) { const w = (values[k * 60 + i] ?? 2048) << 2; b.push(w >> 7, w & 127); }
  return Uint8Array.from([0xf0, ...b, b.reduce((x, y) => x ^ y, 0), 0xf7]);
}

// ------------------------------------------------------------------ transfers
async function transfer(g, title, direction, fn) {
  await g.client?.drain?.();
  return startTransfer(g, {
    title, direction, stopped: direction === 'send' ? `Stopped. ${BROKEN}` : 'Stopped.', done: () => null,
    run: async (io) => {
      const stop = () => { try { g.transport.send(message(0x7d, 0)); } catch { /* the port is gone */ } };
      io.signal.addEventListener('abort', stop, { once: true });
      return fn(io);
    },
  });
}
/** The samples in memory, from the headers alone. gap: how long an empty number is waited for. */
export async function readList(io, gap = 200) {
  const list = [];
  for (let n = 0; n < NUMBERS; n++) {
    const p = io.waitFor((m) => headerOf(m)?.n === n, gap); io.send(message(3, n, 0));
    const m = await p; if (m) { list.push(sampleOf(m)); io.send(message(0x7d, 0)); await io.wait(60); }
    io.progress(n + 1, NUMBERS, `Number ${two(n)}, ${count(list.length)} found`);
  }
  return list;
}
/** One sample -> its 12-bit values, without the copy of the last word. */
async function readSample(io, g, s, progress) {
  const sds = new SampleDump({ send: (b) => io.send(b), on: (e, f) => g.transport.on(e, f) }, CHANNEL), stop = () => { sds.cancelled = true; };
  io.signal.addEventListener('abort', stop, { once: true });
  const r = await sds.receive(s.n, progress);
  if (r.missing || r.samples.length !== s.words) throw new Error(`Sample ${two(s.n)} is not complete, or the samples in the ${NAME} have changed. Read the list again.`);
  const v = Uint16Array.from(r.samples, (x) => (x + 32768) >> 4);
  return s.added && v.at(-1) === v.at(-2) ? v.subarray(0, -1) : v;
}
/** Sends one sample. x: { n, values, period, loop } */
async function sendSample(io, x, progress) {
  const answer = async (msg, ms) => {
    let end = ms, p = io.waitFor((m) => m[1] === 0x7e && m[3] >= 0x7c, end); io.send(msg);
    for (;;) { const m = await p; if (m?.[3] !== 0x7c) return m?.[3] ?? null; end = 30000; p = io.waitFor((r) => r[1] === 0x7e && r[3] >= 0x7c, end); }
  };
  const packets = Math.ceil(x.values.length / 60), head = await answer(headerMsg(x.n, x.values.length, x.period, x.loop), 5000);
  if (head === null) throw new Error(SILENT);
  if (head !== 0x7f) throw new Error(`The ${NAME} refused sample ${two(x.n)}.`);
  for (let k = 0, again = 0; k < packets;) {
    const r = await answer(packetMsg(k, x.values), 3000);
    if (r === 0x7f) { k++; again = 0; progress(k / packets); } else if (r === 0x7e && ++again < 6) continue;
    else throw new Error(`${r === 0x7d ? `The ${NAME} stopped the transfer: its memory is full.` : `Sample ${two(x.n)} did not arrive.`} ${BROKEN}`);
  }
}

/** Saves samples as WAV files: one as it is, more in a ZIP file. */
export async function saveSamples(g, list, { save = downloadBlob } = {}) {
  const total = list.reduce((a, s) => a + s.words, 0);
  const files = await transfer(g, list.length === 1 ? `Reading sample ${two(list[0].n)}` : `Reading ${count(list.length)}`, 'read', async (io) => {
    const out = []; let before = 0;
    for (const s of list) {
      if (out.length) await io.wait(100);
      const v = await readSample(io, g, s, (f) => io.progress(Math.round(before + f * s.words), total, `Sample ${two(s.n)}`));
      out.push({ name: `dpx-1-sample-${two(s.n)}.wav`, bytes: wavOf(v, s.rate, s.loop, 12) }); before += s.words;
    }
    return out;
  });
  if (!files) return null;
  if (files.length === 1) save(files[0].bytes, files[0].name, 'audio/wav'); else save(zipBytes(files), 'dpx-1-samples.zip', 'application/zip');
  toast(files.length === 1 ? `Saved ${files[0].name}.` : `Saved ${count(files.length)} as WAV in one ZIP file.`, 'good', 6000);
  return files;
}

/** The numbers for files: from their names, or from `first` on, past the used ones. null: too few are free. */
export function numbersFor(names, first, used) {
  if (first === 'names') { const l = names.map(numberIn); return l.every((n) => n !== null) && new Set(l).size === l.length && !l.some((n) => used.has(n)) ? l : null; }
  const out = []; for (let n = Number(first); n < NUMBERS && out.length < names.length; n++) if (!used.has(n)) out.push(n);
  return out.length === names.length ? out : null;
}
const numberIn = (name) => { const m = /sample-(\d{1,3})(?=\.[^.]*$)/i.exec(name), n = m ? Number(m[1]) : NUMBERS; return n < NUMBERS ? n : null; };
const RATES = [44100, 32000, 22050, 16000, 11025, 8000];

/**
 * WAV and AIFF files, or a ZIP file of them, become samples. st: { list, adds } as last known; adds: the memory holds samples this page sent, so
 * new ones are added. -> the new st, or null (stopped before anything was sent).
 */
export async function importSamples(g, st, { pick = pickFiles, form = formDialog } = {}) {
  const picked = []; for (const f of await pick(PICK, true)) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  if (!picked.length) return null;
  const { audio, ignored } = await openFiles(picked, () => null); if (!audio.length) throw new Error('No WAV or AIFF file was selected.');
  const sounds = []; for (const f of audio) { try { sounds.push(await readSound(f.bytes)); } catch (e) { throw new Error(`${f.name}: ${e.message}`); } }
  const kept = st.adds ? st.list ?? [] : [], used = new Set(kept.map((s) => s.n)), room = roomFor(kept), names = audio.map((f) => f.name);
  const at = (top) => sounds.map((s) => Math.min(s.rate, top)), words = (top) => at(top).reduce((a, r, i) => a + Math.ceil((sounds[i].frames * r) / sounds[i].rate) + 1, 0);
  const highest = Math.max(...sounds.map((s) => s.rate)), rates = [highest, ...RATES.filter((r) => r < highest)].map((r) => ({ r, words: words(r) })).filter((x) => x.words <= room);
  if (!rates.length) throw new Error(`${audio.length === 1 ? 'The sound is' : 'The sounds are'} too long: ${wordsText(room)} words are free in the ${NAME}. Nothing was sent.`);
  const byName = numbersFor(names, 'names', used), firsts = Array.from({ length: NUMBERS }, (_, n) => n).filter((n) => !used.has(n) && numbersFor(names, n, used));
  if (!firsts.length) throw new Error(`The ${NAME} has too few free numbers. Nothing was sent.`);
  const many = audio.length > 1, stereo = sounds.some((s) => s.channels.length === 2);
  const r = await form(many ? `Send ${count(audio.length)}` : `Send ${names[0]}`, [
    { key: 'first', label: many ? 'First number' : 'Number', type: 'select', value: byName ? 'names' : String(firsts[0]), options: [...(byName ? [{ value: 'names', label: many ? 'As in the file names' : `${two(byName[0])} (as in the file name)` }] : []), ...firsts.map((n) => ({ value: String(n), label: two(n) }))] },
    { key: 'rate', label: many ? 'Highest sampling rate' : 'Sampling rate', type: 'select', value: String(rates[0].r), options: rates.map((x) => ({ value: String(x.r), label: `${khz(x.r)}${x.r === highest ? (many ? ' (each as its file)' : ' (as the file)') : ''}: ${wordsText(x.words)} words, ${long(seconds(x.words))}` })) },
    ...(stereo ? [{ key: 'how', label: 'Channel', type: 'select', value: 'mix', options: [{ value: 'mix', label: 'Both, mixed' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }] }] : []),
    { key: 'check', label: 'Check', type: 'select', value: 'no', options: [{ value: 'no', label: 'None' }, { value: 'yes', label: 'Read back' }] },
  ], 'Send', st.adds ? `${wordsText(room)} words are free. If a disk was loaded after the last sample was sent, the memory of the ${NAME} is cleared first.` : `This clears the memory of the ${NAME}: the presets and samples in it are lost. Its disks do not change.`);
  if (!r) return null;
  const numbers = numbersFor(names, r.first, used), top = Number(r.rate), items = []; let lowered = 0;
  try {
    for (const [i, s] of sounds.entries()) {
      const rate = at(top)[i], v = await toValues(s, { rate, bits: 12, how: r.how || 'mix', say: (x) => { g.setBusy?.(1, `Converting: ${Math.round((100 * (i + x)) / sounds.length)}%`); return true; } });
      lowered = Math.max(lowered, v.lowered); const loop = v.loop && v.loop.end > v.loop.start ? v.loop : null;
      items.push({ n: numbers[i], values: v.samples, period: periodOf(rate), loop: loop && { start: loop.start, end: loop.end, ...(loop.alternate ? { alternate: true } : {}) } });
    }
  } finally { g.setBusy?.(0); }
  const total = items.reduce((a, x) => a + x.values.length, 0) * (r.check === 'yes' ? 2 : 1); let before = 0;
  const step = (io, x, text) => (f) => io.progress(Math.round(before + f * x.values.length), total, `${text} ${two(x.n)}`);
  const sent = await transfer(g, `Sending ${count(items.length)}`, 'send', async (io) => {
    for (const x of items) { await sendSample(io, x, step(io, x, 'Sample')); before += x.values.length; await io.wait(150); }
    const wrong = [];
    if (r.check === 'yes') for (const x of items) {
      const v = await readSample(io, g, sampleSent(x), step(io, x, 'Reading back')); before += x.values.length;
      if (v.length !== x.values.length || x.values.some((w, i) => w !== v[i])) wrong.push(two(x.n));
      await io.wait(100);
    }
    return { wrong };
  });
  if (!sent) return { list: null, adds: false };
  if (sent.wrong.length) toast(`Read back different: ${sent.wrong.join(', ')}.`, 'bad', 12000);
  else toast(`${count(items.length)} in the ${NAME}. Program change ${items.length === 1 ? items[0].n : `${items[0].n} to ${items.at(-1).n}`} plays ${items.length === 1 ? 'it' : 'them'}.${lowered ? ` Level lowered by up to ${Math.max(0.1, lowered).toFixed(1)} dB.` : ''}${ignored.length ? ` Not used: ${ignored.join(', ')}.` : ''}`, 'good', 10000);
  return { adds: true, list: [...kept, ...items.map(sampleSent)].sort((a, b) => a.n - b.n) };
}

// ------------------------------------------------------------------ the page
const states = new WeakMap(); // { list, adds } while the unit's pages are open
export const stateOf = (g) => { if (!states.has(g)) states.set(g, { list: null, adds: false }); return states.get(g); };
function view(root, g) {
  const buttons = h('div.row'), content = h('div.col'); let busy = false;
  const run = (what, f) => async () => { if (busy) return; busy = true; draw(); try { await f(stateOf(g)); } catch (e) { toast(`${what}: ${e.message}`, 'bad', 12000); } finally { busy = false; draw(); } };
  const save = async (list) => { const words = list.reduce((a, s) => a + s.words, 0); if (list.length === 1 || await confirmDialog('Save as WAV', `${count(list.length)} with ${wordsText(words)} words. This takes ${long(seconds(words))}.`, 'Read')) await saveSamples(g, list); };
  const button = (label, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: off || busy, onclick: f }, label);
  function draw() {
    const { list } = stateOf(g);
    clear(buttons).append(
      button('Read list', 'Ask for each of the 128 numbers which sample is there: about half a minute', run('Read list', async (st) => { const l = await transfer(g, 'Reading the list of samples', 'read', (io) => readList(io)); if (l) states.set(g, { ...st, list: l }); })),
      button('Save all as WAV', list?.length ? 'One WAV file for each sample, in a ZIP file' : 'First read the list', run('Save all as WAV', () => save(list)), !list?.length),
      button('Send WAV files…', 'WAV or AIFF files, or a ZIP file of them, become samples of the unit', run('Send WAV files', async (st) => { const s = await importSamples(g, st); if (s) states.set(g, s); })));
    clear(content);
    if (!list) { content.append(h('p.muted', 'The list was not read yet.')); return; }
    if (!list.length) { content.append(h('p.muted', 'No sample was found. If a disk is loaded, check the cables in both directions.')); return; }
    content.append(h('div.table-wrap', h('table.table', h('thead', h('tr', ...['Number', 'Words', 'Length', 'Rate', 'Loop', ''].map((t) => h('th', t)))), h('tbody', list.map((s) => h('tr',
      h('td', two(s.n)), h('td', wordsText(s.words)), h('td', `${(s.words / s.rate).toFixed(2)} s`), h('td', khz(s.rate)), h('td', s.loop ? `${wordsText(s.loop.start)} to ${wordsText(s.loop.end)}${s.loop.alternate ? ', back and forth' : ''}` : '-'),
      h('td', button('Save as WAV', 'Read this sample and save it as a WAV file', run('Save as WAV', () => save([s]))))))))));
    content.append(h('p.muted', `${wordsText(roomFor(list))} of ${wordsText(MEMORY)} words free.`));
  }
  root.append(
    h('div.card.col', h('div.card-title', h('h2', 'Samples in memory')), buttons,
      shortNote(`These are the samples of the disk that is loaded, or the ones you sent. The first sample you send clears the memory; more are added to it. The ${NAME} keeps them until it is switched off: write them to a disk on the unit (DATA DUMP, dd).`),
      shortNote(`A sample you send plays as the preset with its number. It covers all keys, with its natural pitch at note 60, and takes pitch bend (2 semitones), vibrato (CC 1), volume (CC 7) and sustain (CC 64), on the MIDI channel of the unit only. The panel shows numbers up to 99. Memory: ${wordsText(MEMORY)} words of 12 bits. Do not play the unit during a transfer, and set MIDI Echo (EC) to off.`)),
    h('div.card.col', content));
  draw();
}
export const samplesPage = { key: 'samples', label: 'Samples', icon: '∿', view };

// ------------------------------------------------------------------ the unit's side, for demo mode
export function simulateSamples() {
  const tone = (n, f) => Uint16Array.from({ length: n + 1 }, (_, i) => 2048 + Math.round(1900 * Math.exp((-4 * Math.min(i, n - 1)) / n) * Math.sin(Math.min(i, n - 1) * f)));
  const st = { disk: true, cut: false, samples: new Map([[0, { words: tone(9000, 0.03), period: 32000, loop: null }], [1, { words: tone(6000, 0.2), period: 32000, loop: { start: 5000, end: 5999 } }], [2, { words: tone(4000, 0.5), period: 64000, loop: null }]]) };
  let out = null, into = null;
  const packet = () => { if (out.k * 60 >= out.words.length) { out = null; return []; } return [packetMsg(out.k++, out.words)]; };
  st.handle = (b) => {
    const three = (i) => b[i] | (b[i + 1] << 7) | (b[i + 2] << 14);
    if (b[3] === 3) { const s = b[5] ? null : st.samples.get(b[4]); if (!s) return []; out = { words: s.words, k: 0 }; const end = s.words.length - 2; return [headerMsg(b[4], s.words.length, s.period, s.loop ?? { start: end, end })]; }
    if (b[3] === 1) {
      const n = b[5] ? 0 : b[4], words = three(10), start = three(13), end = three(16);
      if (st.disk || into || b[5] || st.samples.has(n)) st.samples.clear(); st.disk = false;
      into = { k: 0, at: 0, last: words, words: new Uint16Array(words + (end >= words - 1 ? 1 : 0)) }; st.samples.set(n, { words: into.words, period: three(7), loop: start === end ? null : { start, end, ...(b[19] ? { alternate: true } : {}) } }); return [message(0x7f, 0)];
    }
    if (b[3] === 2 && into) {
      if (b.slice(1, -2).reduce((x, y) => x ^ y, 0) !== b.at(-2)) return [message(0x7e, b[4])];
      if (b[4] !== (into.k & 127)) return [];
      for (let i = 0; i < 60 && into.at < into.last; i++) into.words[into.at++] = ((b[5 + 2 * i] << 7) | b[6 + 2 * i]) >> 2;
      into.k++; if (into.at === into.last) { if (into.words.length > into.last) into.words[into.last] = into.words[into.last - 1]; into = null; } return [message(0x7f, b[4])];
    }
    if (b[3] === 0x7f && out) return packet();
    if (b[3] === 0x7d) out = null;
    return [];
  };
  return st;
}
