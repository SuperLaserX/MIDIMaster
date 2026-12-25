// The Samples page of the Yamaha SY99: the samples in its sample memory (512 KB, up to 3 MB) as WAV files and back, by the MIDI Sample
// Dump Standard. What its own OS 1.57 does with the messages (run in an emulator, docs/devices/yamaha-sy99.md):
//
// - A dump becomes the sample with the number of its header, 01 to 99, or the next free one behind it: nothing is replaced. No room or no
//   free number: cancel, and nothing is stored.
// - It sends without listening: the header, 2.2 s of rest, then all packets in a row, about 44 ms each. Only EXIT on its panel ends that.
//   So the list does not come from the headers (each would bring the whole sample), but from LM  0040SA: name, pitch and loop, no length.
// - A sample that is not there is not answered. Requests 60 ms apart are all answered.
// - The words, the loop and the period come back as they were sent, 8 to 16 bits. Only the words of the sound are stored.
// - A dump stopped before its first packet leaves a sample without memory; deleting it later takes the memory of another sample. So a
//   stop waits for the first packet, and the page says to delete the incomplete sample before the next import.
// - Bulk Protect: it does not answer a header; the editor switches it off.
import { wavOf, openOne, askNew, wordsText, khz, PICK } from '../../core/sample/keep.js';
import { SampleDump } from '../../core/midi/sds.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { h, clear, toast, confirmDialog, formDialog, pickFiles, downloadBlob, shortNote } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import * as F from './yamaha-sy99-format.js';
import { ratesOf, pitchOf, headerOf, long } from './yamaha-sample-rates.js';

const NAME = 'SY99', MOST = 99, PACKET = 40, WORDS = 3072 * 512, BASE = 0x13ab;
const three = (b, i) => b[i] | (b[i + 1] << 7) | (b[i + 2] << 14), to3 = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127];
const label = (n) => String(n + 1).padStart(2, '0');
const count = (n) => `${n} ${n === 1 ? 'sample' : 'samples'}`;
const sending = (words) => (words / PACKET) * 0.047;

// ------------------------------------------------------------------ the unit's own message about a sample
const askInfo = (ctx, n) => Uint8Array.from([0xf0, F.YAMAHA, 0x20 | (ctx.deviceId & 15), 0x7a, ...[...'LM  0040SA'].map((c) => c.charCodeAt(0)), ...Array(14).fill(0), 0, n, 0xf7]);
/** A sample's message -> { n, name, pitch (1/1024 octave below 48 kHz), rate (about), loop: '', 'loop' or 'both ways' }; null: another message. */
export function infoOf(raw) {
  const m = F.parseMsg(raw); if (m?.id !== 'SA' || m.from !== 0 || m.body.length !== 24) return null;
  const b = m.body.subarray(8), pitch = ((b[5] << 15) | (b[6] << 8) | (b[7] << 7) | b[8]) - BASE;
  return { n: m.no, name: String.fromCharCode(...m.body.subarray(0, 8)).trimEnd(), pitch, rate: Math.round(48000 * 2 ** (-pitch / 1024)), loop: ['', '', 'loop', 'both ways'][b[9]] ?? '' };
}
/** The first free number, 0 to 98; -1: none. */
export const freeOf = (list) => { for (let n = 0; n < MOST; n++) if (!list.some((s) => s.n === n)) return n; return -1; };

// ------------------------------------------------------------------ transfers
const SILENT = `The ${NAME} did not answer. Check the connection in both directions and the Device Number.`;
const DEL = 'JUMP, 827, ENTR, select the sample with the dial, F5 (Del)';
const left = (n) => `Sample ${label(n)} is incomplete. Delete it on the ${NAME} before the next import: ${DEL}.`;
const STOPREAD = `Stopped. The ${NAME} still sends the sample to its end and takes no message until then. Press EXIT on it to stop it.`;
/** Runs fn(io, sds) with the port to itself. late: { packets } a stop waits for the first packet. -> what fn gives, or null: stopped, or failed and told. */
async function transfer(g, title, direction, fn, { stopped = 'Stopped.', late = null } = {}) {
  await g.client?.drain?.();
  return startTransfer(g, {
    title, direction, stopped, done: () => null,
    run: async (io) => {
      const sds = new SampleDump({ send: (b) => { if (!io.signal.aborted) io.send(b); else g.transport.send(Uint8Array.from(b)); }, on: (e, f) => g.transport.on(e, f) }, g.ctx.deviceId);
      io.signal.addEventListener('abort', () => { if (!late || late.packets) sds.cancel(); }, { once: true });
      return fn(io, sds);
    },
  });
}
const info = (io, ctx, n, ms = 500) => { const p = io.waitFor((m) => infoOf(m)?.n === n, ms); io.send(askInfo(ctx, n)); return p.then((m) => m && infoOf(m)); };

/** The samples in the unit: numbers, names, pitches. */
export async function readList(io, ctx, on) {
  // (twice: it misses a request that comes less than 1 ms after its last answer)
  const alive = () => { const p = io.waitFor((m) => F.parseMsg(m)?.id === 'SY', 1500); io.send(Uint8Array.from(F.askDump(ctx, 'system'))); return p; };
  if (!await alive() && !await alive()) throw new Error(SILENT);
  await io.wait(150); const found = new Map(), off = on('sysex', (m) => { const s = infoOf(m); if (s) found.set(s.n, s); });
  try { for (let n = 0; n < MOST; n++) { io.send(askInfo(ctx, n)); io.progress(n + 1, MOST, `Sample ${label(n)}`); await io.wait(80); } await io.wait(300); } finally { off(); }
  return [...found.values()].sort((a, b) => a.n - b.n);
}
const list99 = (g) => transfer(g, 'Reading the list of samples', 'read', (io) => readList(io, g.ctx, (e, f) => g.transport.on(e, f)));

/** One sample -> { values: its words, unsigned, 16 bits; rate; loop }. */
async function readSample(g, sds, s, progress) {
  let head = null; const off = g.transport.on('sysex', (m) => { head ??= headerOf(m); });
  let r; try { r = await sds.receive(s.n, progress); } catch (e) { throw new Error(/No dump header/.test(e.message) ? `Sample ${label(s.n)} did not come. Read the list again.` : e.message); } finally { off(); }
  if (r.missing || head?.n !== s.n || r.samples.length !== head.words) throw new Error(`Sample ${label(s.n)} did not come completely. Try again when the ${NAME} has stopped sending.`);
  return { values: Uint16Array.from(r.samples, (v) => v + 32768), rate: head.rate, loop: head.loop };
}
const fileOf = (s, x) => ({ name: `sy99-sample-${label(s.n)}${s.name && !/^-MIDI-/.test(s.name) ? ` ${s.name.replace(/[^\w #+-]/g, '_')}` : ''}.wav`, bytes: wavOf(x.values, x.rate, x.loop, 16) });

/** Saves samples as WAV files: one as it is, more in a ZIP file. The lengths go into the entries of the list. */
export async function saveSamples(g, list, { save = downloadBlob } = {}) {
  const files = await transfer(g, list.length === 1 ? `Reading sample ${label(list[0].n)}` : `Reading ${list.length} samples`, 'read', async (io, sds) => {
    const out = [];
    for (const [i, s] of list.entries()) {
      if (i) await io.wait(300);
      const x = await readSample(g, sds, s, (f) => io.progress(Math.round((i + f) * 1000), list.length * 1000, `Sample ${label(s.n)}`));
      out.push(fileOf(s, x)); Object.assign(s, { words: x.values.length, rate: x.rate });
    }
    return out;
  }, { stopped: STOPREAD });
  if (!files) return null;
  if (files.length === 1) save(files[0].bytes, files[0].name, 'audio/wav'); else save(zipBytes(files), 'sy99-samples.zip', 'application/zip');
  toast(files.length === 1 ? `Saved ${files[0].name}.` : `Saved ${files.length} samples as WAV in one ZIP file.`, 'good', 6000);
  return files;
}

/** A WAV or AIFF file becomes a new sample. list: the samples that are there (else they are read). -> the list with the new one, or null. */
export async function importSample(g, { list = null, pick = pickFiles, form = formDialog } = {}) {
  const picked = []; for (const f of await pick(PICK, true)) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  if (!picked.length) return null;
  const there = list ?? await list99(g); if (!there) return null;
  const n = freeOf(there); if (n < 0) throw new Error(`The ${NAME} has ${MOST} samples. It cannot take more.`);
  const r = await openOne(picked, { readSide: () => null, mine: () => false, words: 0, bits: 16 });
  const x = await askNew({ g, form }, r, { model: NAME, words: WORDS, rates: ratesOf(r.sound.rate, (words) => long(sending(words))), bits: 16 });
  if (!x) return null;
  const { values, loop } = x, words = values.length; if (words < 2) throw new Error('The sound is too short.');
  const go = await form('Send sample', [{ key: 'check', label: 'Check', type: 'select', value: 'no', options: [{ value: 'no', label: 'None' }, { value: 'yes', label: 'Read it back' }] }], 'Send',
    `"${r.name}" becomes sample ${label(n)} and replaces nothing. It needs ${Math.ceil(words / 256) / 2} KB. ${wordsText(words)} words take ${long(sending(words))}.`);
  if (!go) return null;
  const late = { packets: false };
  const result = await transfer(g, `Sending "${r.name}"`, 'send', async (io, sds) => {
    const text = (f) => `${wordsText(Math.round(f * words))} of ${wordsText(words)} words`;
    if (await info(io, g.ctx, n)) { lists.delete(g); throw new Error(`The samples in the ${NAME} have changed. Read the list again. Nothing was sent.`); }
    io.send(Uint8Array.from(F.protectOff(g.ctx))); await io.wait(100);
    let started = false;
    try {
      await sds.send(Int16Array.from(values, (v) => v - 32768), { number: n, sampleRate: 1e9 / x.rate.period, ...(loop ? { loop: true, loopStart: loop.start, loopEnd: loop.end, alternate: loop.alternate } : {}), strict: SILENT,
        onProgress: (f) => { started = true; late.packets = true; if (io.signal.aborted && !sds.cancelled) sds.cancel(); io.progress(Math.round(f * words), words, text(f)); } });
    } catch (e) {
      if (/rejected the sample header/.test(e.message)) throw new Error(`The ${NAME} refused the sample. Its sample memory is full, or no memory is set for samples. JUMP, 820, ENTR shows the memory. Nothing was stored.`);
      if (io.signal.aborted) throw e;
      if (!started && !await info(io, g.ctx, n)) throw e; // (the header did not arrive)
      throw new Error(`${e.message} ${left(n)}`);
    }
    await io.wait(400);
    const s = await info(io, g.ctx, n) ?? await info(io, g.ctx, n); if (!s) throw new Error(`The sample was sent, but the ${NAME} does not have it as sample ${label(n)}. Read the list again.`);
    Object.assign(s, { words, rate: x.rate.hz });
    let same = s.pitch === pitchOf(x.rate.period) && s.loop === (loop ? loop.alternate ? 'both ways' : 'loop' : '');
    if (same && go.check === 'yes') {
      await io.wait(200); const back = await readSample(g, sds, s, (f) => io.progress(Math.round(f * words), words, text(f))), l = back.loop;
      same = back.values.length === words && back.values.every((v, i) => v === values[i]) && (loop ? l?.start === loop.start && l.end === loop.end : !l);
    }
    return { same, s };
  }, { stopped: `Stopped. ${left(n)}`, late });
  if (!result) { lists.delete(g); return null; }
  if (!result.same) { lists.delete(g); throw new Error('The sample was read back different. Read the list again.'); }
  const other = r.ignored.length ? ` Not used: ${r.ignored.join(', ')}.` : '';
  toast(`"${r.name}" is sample ${label(n)} of the ${NAME}, with the name ${result.s.name}. ${x.text}${other}`, 'good', 12000);
  return [...there, result.s].sort((a, b) => a.n - b.n);
}

// ------------------------------------------------------------------ the page
const lists = new WeakMap(); // the list as last read, while the unit's pages are open
function view(root, g) {
  const buttons = h('div.row'), content = h('div.col'); let busy = false;
  const run = (what, f) => async () => { if (busy) return; busy = true; draw(); try { await f(); } catch (e) { toast(`${what}: ${e.message}`, 'bad', 12000); } finally { busy = false; draw(); } };
  const saveAll = async (list) => {
    const known = list.every((s) => s.words), words = known ? list.reduce((a, s) => a + s.words, 0) : 0;
    const time = known ? `${wordsText(words)} words take ${long(sending(words))}.` : 'One second of sound at 44.1 kHz takes about 50 seconds. The length is known when the sample comes.';
    if (await confirmDialog('Save as WAV', `${count(list.length)}. ${time} To stop, press EXIT on the ${NAME} too.`, 'Read')) await saveSamples(g, list);
  };
  const button = (text, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: off || busy, onclick: f }, text);
  function draw() {
    const list = lists.get(g);
    clear(buttons).append(
      button('Read list', 'Read which samples are in the unit', run('Read list', async () => { const l = await list99(g); if (l) lists.set(g, l); })),
      button('Save all as WAV', list?.length ? 'One WAV file for each sample, in a ZIP file' : 'First read the list', run('Save all as WAV', () => saveAll(list)), !list?.length),
      button('Import WAV…', 'A WAV or AIFF file becomes a new sample in the unit', run('Import WAV', async () => { const l = await importSample(g, { list: lists.get(g) }); if (l) lists.set(g, l); })));
    clear(content);
    if (!list) { content.append(h('p.muted', 'The list was not read yet.')); return; }
    if (!list.length) { content.append(h('p.muted', 'There are no samples in the unit.')); return; }
    content.append(h('div.table-wrap', h('table.table', h('thead', h('tr', ...['Sample', 'Name', 'Words', 'Rate', 'Loop', ''].map((t) => h('th', t)))), h('tbody', list.map((s) => h('tr',
      h('td', label(s.n)), h('td', s.name), h('td', s.words ? wordsText(s.words) : '-'), h('td', khz(s.rate)), h('td', s.loop || '-'),
      h('td', button('Save as WAV', 'Read this sample and save it as a WAV file', run('Save as WAV', () => saveAll([s]))))))))));
  }
  root.append(
    h('div.card.col', h('div.card-title', h('h2', 'Samples in the memory')), buttons,
      shortNote(`These are the samples in the sample memory of the ${NAME}. The preset waves cannot be read.`),
      shortNote(`A new sample gets the next free number and replaces nothing. To play it, edit an AWM element on the ${NAME}: JUMP, 257, ENTR, F4 (Intr), F8 (Edit). Set From and To of a waveform to the samples it plays. A saved WAV file makes the same sample again: 16 bits, with its loop, without its name and its keys. The memory has 512 KB, or up to 3 MB with more memory installed. JUMP, 820, ENTR shows how much is used. To delete a sample: ${DEL}. Bulk Protect is switched off before a sample is sent.`)),
    h('div.card.col', content));
  draw();
}
export const samplesPage = { key: 'samples', label: 'Samples', icon: '∿', view };

// ------------------------------------------------------------------ the unit's side, for demo mode
/** kb: the sample memory. dev(): the device number, or null for all; protect(): Bulk Protect. */
export function simulateSamples({ kb = 512, dev = () => 0, protect = () => false } = {}) {
  const tone = (n, f, soft) => Uint16Array.from({ length: n }, (_, i) => 32768 + Math.round(24000 * Math.exp((-soft * i) / n) * Math.sin(i * f)));
  const list = new Map([[0, { name: 'DemoBell', words: tone(3000, 0.31, 5), period: 22676, start: 0, end: 2999, type: 0x7f }], [1, { name: 'DemoTone', words: tone(2000, Math.PI / 50, 0), period: 31250, start: 1000, end: 1999, type: 0 }]]);
  let into = null; const blocks = (n) => Math.ceil(n / 256), used = () => [...list.values()].reduce((a, s) => a + blocks(s.words.length), 0);
  const reply = (d, sub, ...l) => Uint8Array.from([0xf0, 0x7e, d, sub, ...l, 0xf7]);
  return {
    list,
    /** LM  0040SA: null when the sample is not there. */
    info(ctx, n) {
      const s = list.get(n); if (!s) return null;
      const p = BASE + pitchOf(s.period), body = [...s.name.padEnd(8)].map((c) => c.charCodeAt(0)).concat([1, 0x2a, 0, 0, 0x3c, p >> 15, (p >> 8) & 127, (p >> 7) & 1, p & 127, s.type === 0x7f ? 0 : s.type === 1 ? 3 : 2, 0, 0, 0, 0, 0, 0]);
      const data = [...'LM  0040SA'].map((c) => c.charCodeAt(0)).concat(Array(14).fill(0), [0, n], body);
      return Uint8Array.from([0xf0, F.YAMAHA, ctx.deviceId, 0x7a, data.length >> 7, data.length & 127, ...data, -data.reduce((a, x) => a + x, 0) & 127, 0xf7]);
    },
    handle(b) {
      if (b[1] !== 0x7e || ![1, 2, 3, 0x7d, 0x7f].includes(b[3])) return null;
      const own = dev(), d = b[2]; if (own !== null && d !== own) return [];
      if (b[3] === 3) {
        const n = b[4] | (b[5] << 7), s = list.get(n); if (!s) return []; const out = [reply(d, 1, n, 0, 16, ...to3(s.period), ...to3(s.words.length), ...to3(s.start), ...to3(s.end), s.type)];
        for (let p = 0; p * PACKET < s.words.length; p++) { const m = [0x7e, d, 2, p & 127]; for (let i = 0; i < PACKET; i++) { const w = s.words[p * PACKET + i] ?? 0; m.push(w >> 9, (w >> 2) & 127, (w << 5) & 96); } out.push(Uint8Array.from([0xf0, ...m, m.reduce((x, y) => x ^ y, 0), 0xf7])); }
        return out;
      }
      if (b[3] === 1) {
        if (protect()) return []; let n = b[4] | (b[5] << 7); const words = three(b, 10); while (n < MOST && list.has(n)) n++;
        if (n >= MOST || used() + blocks(words) > kb * 2) return [reply(d, 0x7d, 0)];
        into = { at: 0, s: { name: `-MIDI-${label(n)}`, words: new Uint16Array(words), period: three(b, 7), start: three(b, 13), end: three(b, 16), type: b[19] } }; list.set(n, into.s); return [reply(d, 0x7f, 0)];
      }
      if (b[3] === 2 && into) {
        const w = into.s.words; for (let i = 0; i < PACKET && into.at < w.length; i++) w[into.at++] = (b[5 + 3 * i] << 9) | (b[6 + 3 * i] << 2) | (b[7 + 3 * i] >> 5);
        if (into.at >= w.length) into = null;
        return [reply(d, 0x7f, b[4])];
      }
      if (b[3] === 0x7d) into = null;
      return [];
    },
  };
}
