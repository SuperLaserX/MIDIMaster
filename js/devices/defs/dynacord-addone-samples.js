// The Samples page of the Dynacord ADD-one: sounds in its RAM board as WAV files and back, by the MIDI Sample Dump Standard. What
// the unit's own program 2.22 does with the messages (run in an emulator, docs/devices/dynacord-addone.md):
//
// - Request n is answered with sound n + 1 and that number in the header, or, past the end, with the last sound again: so the list
//   is read by asking until a number repeats. Without sounds it does not answer. A cancelled dump needs about 0.2 s to end.
// - A dump always makes a new sound, "NEW" with a free number, and puts it on channel 1 of the program being played. RAM is
//   24 blocks of 32768 words, and each sound takes whole ones (38 words are the unit's own): 24 sounds at most. A sound that does
//   not fit is refused before anything is stored.
// - A sound of several samples (dynamics) gives the one chosen on the unit's page, the first by itself.
// - Words have 8 bits. In MODE: NORMAL it sends 14 bits, the 8-bit value times 255/256 (or times the curve of a sound recorded as
//   DECAYING); in MODE: COMPRESSED the 8 bits themselves.
// - It writes an end mark (7Fh) over the last word. So a file goes out with one word more, and comes back without it.
// - 24 rates an octave, from 50 kHz down; other rates get the next higher one. So a file is changed to one of these rates.
// - It keeps a loop only when it is forward and ends with the last word. Its own headers say type 2, with start = end for no loop.
// - Nothing but its GO key ends a reception: a cancelled one stays in the list as an incomplete sound.
import { wavOf, openOne, askNew, wordsText, khz, PICK } from '../../core/sample/keep.js';
import { SampleDump } from '../../core/midi/sds.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { h, clear, toast, confirmDialog, formDialog, pickFiles, downloadBlob, shortNote } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import * as M from './dynacord-addone-data.js';

const NAME = 'Add One', CHANNEL = 0, BLOCKS = 24, BLOCK = 32768, OWN = 39, LAST = 0x3ff; // (OWN: 38 words and the end mark; LAST: past the end, so the newest sound)
const three = (b, i) => b[i] | (b[i + 1] << 7) | (b[i + 2] << 14), to3 = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127];
const message = (sub, ...l) => Uint8Array.from([0xf0, 0x7e, CHANNEL, sub, ...l, 0xf7]);
const count = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

// ------------------------------------------------------------------ rates
const OCTAVE = [20000, 20586, 21189, 21810, 22449, 23107, 23784, 24481, 25198, 25937, 26697, 27479, 28284, 29113, 29966, 30844, 31748, 32678, 33636, 34621, 35636, 36680, 37755, 38861];
/** Period in ns of step 0 (50 kHz) to 126. */
export const periodOf = (step) => OCTAVE[step % 24] * 2 ** Math.floor(step / 24);
export const rateOf = (step) => Math.round(1e9 / periodOf(step));
/** The step nearest to a rate. */
export const stepOf = (hz) => Math.max(0, Math.min(126, Math.round(24 * Math.log2(50000 / hz))));
/** The rates offered for a file: the next higher one of the unit, then lower ones. */
const ratesOf = (hz) => { let own = stepOf(hz); if (rateOf(own) < hz && own) own--; return [...new Set([own, 0, 4, 16, 28, 40, 52, 64])].map((step) => ({ hz: rateOf(step), step, text: timeText })); };

// ------------------------------------------------------------------ words
const NORMAL = new Map(Array.from({ length: 256 }, (_, s) => [((32768 + (s - 128) * 255) >> 2) << 2, s])); // 14-bit word (in 16 bits) -> the 8-bit one
/** A dump as received (signed 16-bit) -> { values, bits }: the unit's own 8 bits where the words are those, else the 14 bits it sent. */
export function wordsOf(samples, bits) {
  const u = Uint16Array.from(samples, (v) => v + 32768);
  if (bits <= 8) return { values: u.map((v) => v >> 8), bits: 8 };
  return u.every((v) => NORMAL.has(v)) ? { values: u.map((v) => NORMAL.get(v)), bits: 8 } : { values: u.map((v) => v >> 2), bits: 14 };
}
/** Values and loop as the unit can play them: a loop is forward and at the end; one in both directions is written out. */
export function forUnit(values, loop) {
  if (!loop || loop.end <= loop.start) return { values, loop: null };
  const end = Math.min(loop.end, values.length - 1), head = values.subarray(0, end + 1);
  if (!loop.alternate) return { values: head, loop: { start: loop.start, end } };
  const back = Uint16Array.from(values.subarray(loop.start + 1, end)).reverse(), all = new Uint16Array(head.length + back.length);
  all.set(head); all.set(back, head.length); return { values: all, loop: { start: loop.start, end: all.length - 1 } };
}
const pcmOf = (values) => { const p = new Int16Array(values.length + 1); values.forEach((v, i) => { p[i] = (v - 128) << 8; }); return p; };
/** A dump header -> a sound of the list. n: its place in the unit, from 1; words: without the end mark. */
export function headerOf(m) {
  if (m[1] !== 0x7e || m[3] !== 1 || m.length !== 21) return null;
  const all = three(m, 10), start = three(m, 13), end = three(m, 16);
  return { n: m[4] | (m[5] << 7), words: all - 1, rate: Math.round(1e9 / three(m, 7)), loop: start < end - 1 && end === all - 1 ? { start, end: end - 1 } : null };
}
/** The most words a new sound can have beside these; 0: no block is free. */
export const roomFor = (list) => { const free = BLOCKS - list.reduce((a, s) => a + Math.ceil((s.words + OWN) / BLOCK), 0); return free > 0 ? free * BLOCK - OWN : 0; };
const seconds = (words) => (words / 60) * 0.055, sending = (words) => (words / 40) * 0.052;
const long = (s) => (s < 90 ? `about ${Math.max(1, Math.round(s))} seconds` : `about ${Math.round(s / 60)} minutes`);
const timeText = (words) => long(sending(words));

// ------------------------------------------------------------------ transfers
const SILENT = `The ${NAME} did not answer. Check the connection in both directions.`;
const HANGS = `If the ${NAME} still shows "RECEIVING", press GO on it. The incomplete sound stays in its RAM until you erase it there.`;
/** Runs fn(io, sds) with the port to itself. -> what fn gives, or null: stopped, or failed and told. */
async function transfer(g, title, direction, fn) {
  await g.client?.drain?.();
  return startTransfer(g, {
    title, direction, stopped: direction === 'send' ? `Stopped. ${HANGS}` : 'Stopped.', done: () => null,
    run: async (io) => {
      const sds = new SampleDump({ send: (b) => { if (!io.signal.aborted) io.send(b); else g.transport.send(Uint8Array.from(b)); }, on: (e, f) => g.transport.on(e, f) }, CHANNEL);
      const stop = () => sds.cancel(); // (the unit is told too)
      io.signal.addEventListener('abort', stop, { once: true });
      return fn(io, sds);
    },
  });
}
const ask = (io, n) => { const p = io.waitFor((m) => !!headerOf(m), 2500); io.send(message(3, n & 127, n >> 7)); return p; };

/** The sounds in the unit's RAM, from the headers alone. */
export async function readList(io) {
  const alive = io.waitFor((m) => !!M.globalOf(m), 2500); io.send(M.askMsg(M.CMD.askGlobal)); if (!await alive) throw new Error(SILENT);
  const list = [];
  for (let n = 0; n < 1000; n++) {
    const m = await ask(io, n) ?? await ask(io, n), s = m && headerOf(m); // (twice: the first may meet the end of another dump)
    if (m) { io.send(message(0x7d, 0)); await io.wait(300); }
    if (!s) { if (n) throw new Error(SILENT); break; }
    if (s.n !== n + 1) break;
    list.push(s); io.progress(n, BLOCKS, `Sound ${s.n}`);
  }
  return list;
}
/** One sound -> { values, bits }. */
async function readSound(io, sds, s, progress) {
  const r = await sds.receive(s.n - 1, progress);
  if (r.missing || r.samples.length !== s.words + 1) throw new Error(`Sound ${s.n} is not complete, or the sounds in the ${NAME} have changed. Read the list again.`);
  return wordsOf(r.samples.subarray(0, s.words), r.bits);
}
const fileOf = (s, x) => ({ name: `add-one-sound-${String(s.n).padStart(2, '0')}.wav`, bytes: wavOf(x.values, s.rate, s.loop, x.bits) });

/** Saves sounds as WAV files: one as it is, more in a ZIP file. */
export async function saveSounds(g, list, { save = downloadBlob } = {}) {
  const total = list.reduce((a, s) => a + s.words, 0);
  const files = await transfer(g, list.length === 1 ? `Reading sound ${list[0].n}` : `Reading ${list.length} sounds`, 'read', async (io, sds) => {
    const out = []; let before = 0;
    for (const s of list) { if (out.length) await io.wait(300); out.push(fileOf(s, await readSound(io, sds, s, (f) => io.progress(Math.round(before + f * s.words), total, `Sound ${s.n}`)))); before += s.words; }
    return out;
  });
  if (!files) return null;
  if (files.length === 1) save(files[0].bytes, files[0].name, 'audio/wav'); else save(zipBytes(files), 'add-one-sounds.zip', 'application/zip');
  toast(files.length === 1 ? `Saved ${files[0].name}.` : `Saved ${files.length} sounds as WAV in one ZIP file.`, 'good', 6000);
  return files;
}

/** A WAV or AIFF file becomes a new sound. list: the sounds that are there (else they are read). -> the list with the new one, or null. */
export async function importSound(g, { list = null, pick = pickFiles, form = formDialog } = {}) {
  const picked = []; for (const f of await pick(PICK, true)) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  if (!picked.length) return null;
  const there = list ?? await transfer(g, 'Reading the list of sounds', 'read', (io) => readList(io)); if (!there) return null;
  const most = roomFor(there); if (!most) throw new Error(`The RAM of the ${NAME} is full. Each sound takes at least one of its ${BLOCKS} blocks. Erase a sound on the unit, then read the list again.`);
  const r = await openOne(picked, { readSide: () => null, mine: () => false, words: 0, bits: 8 });
  const x = await askNew({ g, form }, r, { model: NAME, words: most, rates: ratesOf(r.sound.rate), bits: 8 });
  if (!x) return null;
  const { values, loop } = forUnit(x.values, x.loop), words = values.length; if (words < 2) throw new Error('The sound is too short.'); if (words > most) throw new Error(`With its loop written out the sound has ${wordsText(words)} words. ${wordsText(most)} fit.`);
  const notes = [x.loop?.alternate ? ' Its loop in both directions becomes a forward loop.' : '', loop && x.loop.end < x.values.length - 1 ? ' The part after the loop is left out.' : ''].join('');
  const go = await form('Send sound', [{ key: 'check', label: 'Check', type: 'select', value: 'no', options: [{ value: 'no', label: 'None' }, { value: 'yes', label: 'Read it back' }] }], 'Send',
    `"${r.name}" becomes a new sound and replaces nothing. The ${NAME} names it NEW, with a free number, and puts it on channel 1 of the program that plays. ${wordsText(words)} words take ${timeText(words)}.${notes}`);
  if (!go) return null;
  const result = await transfer(g, `Sending "${r.name}"`, 'send', async (io, sds) => {
    const label = (f) => `${wordsText(Math.round(f * words))} of ${wordsText(words)} words`;
    try {
      await sds.send(pcmOf(values), { number: 0, sampleRate: 1e9 / periodOf(x.rate.step), ...(loop ? { loop: true, loopStart: loop.start, loopEnd: words } : {}), onProgress: (f) => io.progress(Math.round(f * words), words, label(f)), strict: SILENT });
    } catch (e) {
      if (/rejected the sample header/.test(e.message)) throw new Error(`The ${NAME} refused the sound. Its RAM is full, or it has no RAM board.`);
      throw io.signal.aborted ? e : new Error(`${e.message} ${HANGS}`);
    }
    if (go.check !== 'yes') return { same: true };
    await io.wait(600);
    const m = await ask(io, LAST), s = m && headerOf(m); if (!s) throw new Error('The sound was sent, but it could not be read back.');
    io.send(message(0x7d, 0)); await io.wait(300);
    if (s.words !== words) return { same: false };
    const back = await readSound(io, sds, s, (f) => io.progress(Math.round(f * words), words, label(f)));
    return { same: back.bits === 8 && back.values.every((v, i) => v === values[i]) && s.loop?.start === loop?.start };
  });
  if (!result) return null;
  if (!result.same) throw new Error(`The sound was read back different. On the ${NAME}, set SOUND TYPE to SUSTAINING (the page REQUEST MIDI SOUND DUMP) and MODE to NORMAL (the page SEND SOUND). Then send it again.`);
  const other = r.ignored.length ? ` Not used: ${r.ignored.join(', ')}.` : '';
  toast(`"${r.name}" is a sound of the ${NAME}: NEW, with the number on its display. ${x.text}${other}`, 'good', 12000);
  return [...there, { n: there.length + 1, words, rate: rateOf(x.rate.step), loop }];
}

// ------------------------------------------------------------------ the page
const lists = new WeakMap(); // the list as last read, while the unit's pages are open
function view(root, g) {
  const buttons = h('div.row'), content = h('div.col'); let busy = false;
  const run = (what, f) => async () => { if (busy) return; busy = true; draw(); try { await f(); } catch (e) { toast(`${what}: ${e.message}`, 'bad', 12000); } finally { busy = false; draw(); } };
  const read = async () => { const l = await transfer(g, 'Reading the list of sounds', 'read', (io) => readList(io)); if (l) lists.set(g, l); };
  const saveAll = async (list) => { const words = list.reduce((a, s) => a + s.words, 0); if (await confirmDialog('Save as WAV', `${count(list.length, 'sound')} with ${wordsText(words)} words. This takes ${long(seconds(words))}.`, 'Read')) await saveSounds(g, list); };
  const button = (label, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: off || busy, onclick: f }, label);
  function draw() {
    const list = lists.get(g);
    clear(buttons).append(
      button('Read list', 'Read which sounds are in the RAM of the unit', run('Read list', read)),
      button('Save all as WAV', list?.length ? 'One WAV file for each sound, in a ZIP file' : 'First read the list', run('Save all as WAV', () => saveAll(list)), !list?.length),
      button('Import WAV…', 'A WAV or AIFF file becomes a new sound in the RAM of the unit', run('Import WAV', async () => { const l = await importSound(g, { list: lists.get(g) }); if (l) lists.set(g, l); })));
    clear(content);
    if (!list) { content.append(h('p.muted', 'The list was not read yet.')); return; }
    if (!list.length) { content.append(h('p.muted', 'There are no sounds in RAM, or the unit has no RAM board.')); return; }
    content.append(h('div.table-wrap', h('table.table', h('thead', h('tr', ...['Sound', 'Words', 'Length', 'Rate', 'Loop', ''].map((t) => h('th', t)))), h('tbody', list.map((s) => h('tr',
      h('td', String(s.n)), h('td', wordsText(s.words)), h('td', `${(s.words / s.rate).toFixed(2)} s`), h('td', khz(s.rate)), h('td', s.loop ? `from ${wordsText(s.loop.start)}` : '-'),
      h('td', button('Save as WAV', 'Read this sound and save it as a WAV file', run('Save as WAV', () => saveAll([s]))))))))));
  }
  root.append(
    h('div.card.col', h('div.card-title', h('h2', 'Sounds in RAM')), buttons,
      shortNote(`These are the sounds in the RAM board of the ${NAME}, an option. The sounds in its EPROMs cannot be read. RAM is empty after power on: save the sounds you want to keep.`),
      shortNote(`A saved WAV file makes the same sound again. Its RAM has ${BLOCKS} blocks of 32,768 words, and each sound takes whole blocks. The ${NAME} keeps 8 bits, one forward loop and 24 rates an octave, so another file is changed to that. Names are not sent over MIDI. Of a sound with several samples, only one is sent. During a transfer the ${NAME} shows its own MIDI sample page: press GO on it to leave that page.`)),
    h('div.card.col', content));
  draw();
}
export const samplesPage = { key: 'samples', label: 'Samples', icon: '∿', view };

// ------------------------------------------------------------------ the unit's side, for demo mode
export function simulateSounds() {
  const tone = (n, f) => Uint8Array.from({ length: n + 1 }, (_, i) => (i === n ? 0x7f : 128 + Math.round(100 * Math.exp((-4 * i) / n) * Math.sin(i * f))));
  const list = [{ words: tone(9000, 0.02), step: 4, start: null }, { words: tone(6000, 0.31), step: 28, start: 5000 }]; let out = null, into = null;
  const header = (i) => { const s = list[i], n = s.words.length - 1; return message(1, (i + 1) & 127, (i + 1) >> 7, 14, ...to3(periodOf(s.step)), ...to3(n + 1), ...to3(s.start ?? n), ...to3(n), 2); };
  const packet = () => {
    if (out.at >= out.words.length) { out = null; return []; }
    const b = [0x7e, CHANNEL, 2, out.n & 127]; for (let i = 0; i < 60; i++) { const w = (32768 + ((out.words[out.at + i] ?? 128) - 128) * 255) >> 2; b.push(w >> 7, w & 127); }
    out.at += 60; out.n++; return [Uint8Array.from([0xf0, ...b, b.reduce((x, y) => x ^ y, 0), 0xf7])];
  };
  return {
    list,
    handle(b) {
      if (b[1] !== 0x7e) return null;
      if (b[3] === 3) { if (!list.length) return []; const i = Math.min(b[4] | (b[5] << 7), list.length - 1); out = { words: list[i].words, at: 0, n: 0 }; return [header(i)]; }
      if (b[3] === 1) {
        const n = three(b, 10), end = three(b, 16); if (n - 1 > roomFor(list.map((s) => ({ words: s.words.length - 1 })))) return [message(0x7c, 0), message(0x7d, 0)];
        into = { words: new Uint8Array(n), at: 0, step: stepOf(1e9 / three(b, 7)), start: b[19] === 0 && end >= n - 1 ? three(b, 13) : null }; return [message(0x7c, 0), message(0x7f, 0)];
      }
      if (b[3] === 2 && into) {
        for (let i = 0; i < 40 && into.at < into.words.length; i++) into.words[into.at++] = (b[5 + 3 * i] << 1) | (b[6 + 3 * i] >> 6);
        if (into.at >= into.words.length) { into.words[into.at - 1] = 0x7f; list.push(into); into = null; }
        return [message(0x7c, b[4]), message(0x7f, b[4])];
      }
      if (b[3] === 0x7f && out) return packet();
      if (b[3] === 0x7d) out = null;
      return [];
    },
  };
}
