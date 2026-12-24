// The Machinedrum UW's Samples page: a sound file or a Head Library sample into one of the unit's sample slots by Sample
// Dump, with the slot's four-letter name; and a sample the unit sends (SAMPLE MGR, SEND) saved or added to the Head
// Library. The unit answers no request for a sample. The flows below are also run against the OS (tools/elektron/check_md.mjs).
import { h, toast, formDialog, downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { parseWav, parseAiff, writeWav, mixToMono, resampleLinear } from '../../core/wav.js';
import { chooseSub } from '../../core/ui/mainlib.js';
import { makePatch, newId } from '../../core/mainlib/format.js';
import { categorize } from '../../core/mainlib/categories.js';
import { deviceTypes } from '../../core/mainlib/devicetypes.js';
import { sdsHeader, sdsPacket, sdsPacketOk, parseSdsHeader, packetWords, handshake, handshakeKind, isHandshake, isSdsHeader, isSdsPacket, toWords, fromWords, WORDS_PER_PACKET } from './seq-prophet3000-sds.js';
import { msg, isUnit } from './elektron-md-format.js';

export const MAX_RATE = 48000;
const MAX_WORDS = 0x1fffff; // the header's three 7-bit bytes
const WAIT_MS = 20000; // after WAIT the unit clears its sample memory first
const NO_ANSWER = 'The Machinedrum did not answer. Check both MIDI cables.';

// ---------------------------------------------------------------- the flows
/** The unit's version: [has sample memory, its sample slots]. The identity reply's version byte: 1 SPS-1, 2 SPS-1UW, 4 SPS-1 MKII, 8 SPS-1UW MKII. */
export async function sampleSlots(io) {
  io.send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]);
  const r = await io.wait((x) => x[1] === 0x7e && x[3] === 6 && x[4] === 2 && x[7] === 0x3c && x[8] === 2, 2500);
  if (!r) throw new Error(NO_ANSWER);
  return { 2: 32, 8: 48 }[r[10]] ?? 0;
}
async function answer(io, ms) {
  for (;;) {
    const r = await io.wait(isHandshake, ms);
    if (!r) return null;
    if (handshakeKind(r) !== 'wait') return handshakeKind(r);
    ms = WAIT_MS;
  }
}
/** Send 16-bit words into a sample slot, its name first (the unit gives that name to the next sample it takes). */
export async function sendSample(io, { slot, name, words, rate, loop = null, onProgress, cancelled = () => false }) {
  if (words.length > MAX_WORDS) throw new Error('The sample is too long for a sample dump.');
  io.send(msg(0x73, slot, ...sampleName(name).split('').map((c) => c.charCodeAt(0))));
  await io.sleep(50);
  io.send(sdsHeader({ number: slot, bits: 16, period: Math.round(1e9 / rate), length: words.length, loopStart: loop?.start ?? 0, loopEnd: loop?.end ?? words.length - 1, loopType: loop ? 0 : 0x7f }));
  const first = await answer(io, 3000);
  if (!first) throw new Error(NO_ANSWER);
  if (first !== 'ack') throw new Error('The Machinedrum refused the sample: there is no room for it in its sample memory.');
  const packets = Math.ceil(words.length / WORDS_PER_PACKET);
  for (let k = 0; k < packets; k++) {
    if (cancelled()) { io.send(handshake('cancel', k & 127)); throw new Error('Cancelled. The slot does not hold a whole sample: send it again.'); }
    const p = sdsPacket(words, k * WORDS_PER_PACKET, k & 127);
    io.send(p);
    let r = await answer(io, 3000);
    if (r === 'nak') { io.send(p); r = await answer(io, 3000); } // the unit takes one repeat of a packet, then it gives up
    if (r !== 'ack') throw new Error(r ? `The Machinedrum stopped the transfer at packet ${k + 1} of ${packets}.` : `The Machinedrum stopped answering at packet ${k + 1} of ${packets}.`);
    onProgress?.((k + 1) / packets);
  }
  return packets;
}
/** Take the next sample the unit sends: {slot, name, rate, words, loop}. */
export async function receiveSample(io, { onProgress, cancelled = () => false, waitMs = 60000 } = {}) {
  let raw = null;
  for (let t = 0; t < waitMs && !raw; t += 500) { if (cancelled()) throw new Error('Cancelled'); raw = await io.wait(isSdsHeader, 500); }
  if (!raw) throw new Error('No sample arrived.');
  const head = parseSdsHeader(raw), words = new Uint16Array(head.length), packets = Math.ceil(head.length / WORDS_PER_PACKET);
  const named = await io.wait((x) => isUnit(x) && x[6] === 0x73, 300); // the name follows the header
  io.send(handshake('ack', 0));
  for (let k = 0; k < packets; k++) {
    if (cancelled()) { io.send(handshake('cancel', k & 127)); throw new Error('Cancelled'); }
    let p = await io.wait((x) => isSdsPacket(x) && x[4] === (k & 127), 4000);
    if (p && !sdsPacketOk(p)) { io.send(handshake('nak', k & 127)); p = await io.wait((x) => isSdsPacket(x) && x[4] === (k & 127), 4000); }
    if (!p || !sdsPacketOk(p)) { io.send(handshake('cancel', k & 127)); throw new Error('The sample did not arrive whole. Send it again on the unit.'); }
    packetWords(p, head.bits).forEach((w, i) => { if (k * WORDS_PER_PACKET + i < words.length) words[k * WORDS_PER_PACKET + i] = w; });
    io.send(handshake('ack', k & 127));
    onProgress?.((k + 1) / packets);
  }
  return { slot: head.number, name: named ? String.fromCharCode(...named.slice(8, 12)).trim() : '', rate: rateOf(head.period), words, loop: head.loopType < 2 && head.loopEnd > head.loopStart ? { start: head.loopStart, end: head.loopEnd } : null };
}
/** Four characters of the unit's name list. */
export const sampleName = (text) => String(text ?? '').toUpperCase().replace(/[^A-Z0-9 +\-=&/().!?]/g, '').slice(0, 4).padEnd(4);
/** Float audio as the unit takes it: one channel, at most 48 kHz. */
export function fitSample(channels, rate, loop) {
  let x = channels.length > 1 ? mixToMono(channels) : channels[0];
  const to = Math.min(MAX_RATE, rate), r = to / rate;
  if (to !== rate) x = resampleLinear(x, rate, to);
  const words = toWords(x), end = loop ? Math.min(words.length - 1, Math.round(loop.end * r)) : 0, start = loop ? Math.round(loop.start * r) : 0;
  return { words, rate: to, loop: end > start ? { start, end } : null };
}
/** The rate of a period in nanoseconds: the usual one when the period is its own. */
export const rateOf = (ns) => [48000, 44100, 32000, 22050, 16000, 11025, 8000].find((r) => Math.abs(1e9 / r - ns) < 1) ?? Math.round(1e9 / ns);
const seconds = (n) => Math.ceil((n / WORDS_PER_PACKET) * 0.045);
const time = (s) => (s < 90 ? `${s} s` : `${Math.round(s / 60)} min`);

// ---------------------------------------------------------------- the page
function portIo(g) {
  const inbox = [], waiters = new Set();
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

export function samplesPage(root, g) {
  const st = { cancel: false, busy: false };
  const progress = h('div'), text = h('div.small');
  const box = h('div.card.col', { hidden: true }, h('div.row', text, h('span.grow'), h('button.btn.small.danger', { onclick: () => { st.cancel = true; } }, 'Cancel')), h('div.progress', progress));

  async function job(title, fn) {
    if (st.busy) { toast('A transfer is already running.', 'warn'); return null; }
    if (!g.connected || !g.transport?.on) { toast('Select both MIDI ports on the Connect page first: samples need both cables.', 'warn'); return null; }
    st.busy = true; st.cancel = false;
    await g.client.drain?.();
    g.host.exclusive = true;
    box.hidden = false; text.textContent = title; progress.style.width = '0%';
    const io = portIo(g);
    try { return await fn(io, (f, t) => { progress.style.width = `${Math.round(f * 100)}%`; if (t) text.textContent = t; }); } catch (err) { g.error(err, title); return null; } finally {
      io.close(); g.host.exclusive = false; st.busy = false; box.hidden = true;
    }
  }

  async function send(channels, fileRate, fileLoop, title) {
    const slots = await job('Asking the unit for its version', sampleSlots);
    if (slots === null) return;
    if (!slots) { toast('This Machinedrum has no sample memory: only the UW versions take samples.', 'warn', 6000); return; }
    const fit = fitSample(channels, fileRate, fileLoop), stem = title.replace(/\.[a-z]+$/i, '');
    const r = await formDialog(`Send ${title}`, [
      { key: 'slot', label: 'Sample slot', type: 'select', value: '0', options: Array.from({ length: slots }, (_, i) => ({ value: String(i), label: `ROM-${String(i + 1).padStart(2, '0')}` })) },
      { key: 'name', label: 'Name (4 characters)', value: sampleName(stem).trim() },
    ], 'Send', `Replaces the sample in that slot. ${(fit.words.length / fit.rate).toFixed(2)} s at ${fit.rate} Hz, one channel, 16 bits${fit.rate !== fileRate ? ` (converted from ${fileRate} Hz)` : ''}: about ${time(seconds(fit.words.length))} to send.`);
    if (!r) return;
    const slot = Number(r.slot), label = `ROM-${String(slot + 1).padStart(2, '0')}`;
    const n = await job(`Sending to ${label}`, (io, prog) => sendSample(io, { slot, name: r.name, ...fit, onProgress: (f) => prog(f, `Sending to ${label}: ${Math.round(f * 100)} %`), cancelled: () => st.cancel }));
    if (n) toast(`${label} "${sampleName(r.name).trim()}" sent`, 'good', 4000);
  }
  async function sendFile() {
    const [file] = await pickFiles('.wav,.aif,.aiff,audio/wav,audio/aiff');
    if (!file) return;
    let a;
    try { const buf = await file.arrayBuffer(); a = /\.aif/i.test(file.name) ? parseAiff(buf) : parseWav(buf); } catch (err) { g.error(err, file.name); return; }
    await send(a.channels, a.sampleRate, a.loop, file.name);
  }
  const library = async () => { try { return await g.host.shell.mainLibrary(); } catch (err) { toast(`The Head Library could not be opened: ${err.message}`, 'bad'); return null; } };
  async function fromLibrary() {
    const lib = await library();
    if (!lib) return;
    if (!lib.subs().length) { toast('The Head Library has no sub-libraries yet.', 'warn'); return; }
    const sub = await chooseSub(lib, 'Send a Head Library sample', { allowNew: false, okLabel: 'Next', device: g.entry });
    if (!sub) return;
    const rows = (await lib.getSub(sub)).patches.filter((p) => p.samples);
    if (!rows.length) { toast('No patch of that sub-library holds a sample.', 'warn'); return; }
    const r = await formDialog('Send a Head Library sample', [{ key: 'id', label: 'Patch', type: 'select', value: rows[0].id, options: rows.map((p) => ({ value: p.id, label: `${p.name} (${p.model})` })) }], 'Next');
    if (!r) return;
    const patch = await lib.getPatch(sub, r.id), s = patch?.samples?.[0], bytes = s && (await lib.getSample(sub, s.id));
    if (!bytes) { toast('The sample file was not found.', 'warn'); return; }
    const a = parseWav(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    await send(a.channels, a.sampleRate, a.loop, patch.name);
  }
  const take = () => job('Waiting: choose SEND in the SAMPLE MGR on the unit', (io, prog) => receiveSample(io, { onProgress: (f) => prog(f, `Receiving: ${Math.round(f * 100)} %`), cancelled: () => st.cancel }));
  const nameOf = (r) => r.name || `ROM-${String(r.slot + 1).padStart(2, '0')}`;
  async function toWav() {
    const r = await take();
    if (!r) return;
    downloadBlob(writeWav([fromWords(r.words)], r.rate, r.loop), `${safeFileName(nameOf(r))}.wav`, 'audio/wav');
    toast(`${nameOf(r)} saved`, 'good');
  }
  async function toLibrary() {
    const r = await take();
    if (!r) return;
    const lib = await library();
    if (!lib) return;
    const sub = await chooseSub(lib, 'Add to the Head Library', { name: `${g.entry.model} samples`, okLabel: 'Add', device: g.entry });
    if (!sub) return;
    const id = newId(), name = nameOf(r);
    const patch = makePatch({
      name, kind: 'sample', device: { id: g.entry.id, maker: g.entry.maker, model: g.entry.model, types: deviceTypes(g.entry) },
      category: categorize(name), source: { file: g.entry.model, slot: `ROM-${String(r.slot + 1).padStart(2, '0')}` },
      settings: { Sample: { Rate: `${r.rate} Hz`, Length: `${r.words.length} words (${(r.words.length / r.rate).toFixed(2)} s)`, Loop: r.loop ? `${r.loop.start}-${r.loop.end}` : 'none', 'Bit depth': '16 bits' } },
      samples: [{ id, file: `samples/${id}.wav`, name, rate: r.rate }],
    });
    await lib.addPatches(sub, [patch], [{ id, bytes: new Uint8Array(writeWav([fromWords(r.words)], r.rate, r.loop)), info: { name, rate: r.rate, loop: r.loop, device: g.entry.id } }]);
    toast(`"${name}" added to the Head Library`, 'good');
  }

  root.append(
    h('h1', 'Samples'),
    h('div.sub', 'For the UW versions: samples for the ROM machines. Both MIDI cables are needed.'),
    h('div.card.col',
      h('div.row',
        h('button.btn', { onclick: sendFile, title: 'Send a WAV or AIFF file into a sample slot' }, 'Send file'),
        h('button.btn', { onclick: fromLibrary, title: 'Send a sample from the Head Library into a sample slot' }, 'From Head Library')),
      h('div.small.muted', { title: 'Sample Dump, 16 bits, one channel. A stereo file is mixed to one; above 48 kHz it is converted to 48 kHz.' }, 'Stop the sequencer first. One second of sound takes about 50 seconds to send.')),
    h('div.card.col',
      h('div.row',
        h('button.btn', { onclick: toWav, title: 'Take the next sample the unit sends and save it as a WAV file' }, 'Receive to WAV'),
        h('button.btn', { onclick: toLibrary, title: 'Take the next sample the unit sends and add it to the Head Library' }, 'Receive to Head Library')),
      h('div.small.muted', 'The unit sends a sample only from its own SAMPLE MGR page: press the button here, then SEND there.')),
    box);
  return { destroy() { st.cancel = true; } };
}
