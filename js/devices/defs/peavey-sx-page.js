// The Recording page of the Peavey DPM SX: arm, start, stop, level, clip count, and the recording as a WAV file by the MIDI Sample Dump
// Standard. What the unit's own program does (run in an emulator, docs/devices/peavey-sx.md):
//
// - It holds one recording and sends it for any sample number, but only when asked with its own number (not 7F). With nothing recorded it is silent.
// - It takes no sample: a dump to it is refused. It never repeats a packet: after NAK the next one comes. A damaged packet ends the job here.
// - A long recording comes in parts: the dump starts at part × length of a part, and has at most that length.
import { wavOf, wordsText, khz } from '../../core/sample/keep.js';
import { h, clear, toast, confirmDialog, downloadBlob, shortNote } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import * as D from './peavey-sx-data.js';

const NAME = 'SX', { M } = D, QUIET = 48, NOTHING = `The ${NAME} sent no recording. Record a sound first. If it records now, wait until it stops.`;
const SILENT = `The ${NAME} did not answer. Check the cables in both directions.`;
const long = (s) => (s < 90 ? `about ${Math.max(1, Math.round(s))} seconds` : `about ${Math.round(s / 60)} minutes`), seconds = (words) => (words / 40) * 0.047;
const isDump = (m) => m[1] === 0x7e && [1, 2, 0x7d].includes(m[3]);
export const levelText = (m) => (m.db === 0 ? 'full: too loud' : m.db >= QUIET ? 'below -48 dB' : `-${m.db} dB`);
export const clipText = (n) => (n >= 0x3fff ? 'The unit gives no count (nothing recorded, or 16,383 and more).' : n ? `${wordsText(n)} clipped samples. Lower the input level and record again.` : 'No clipped samples.');

export function recordingTools() {
  const ask = async (io, bytes, kind, wait = 1500) => { const p = io.waitFor((m) => D.parse(m)?.kind === kind, wait); io.send(bytes); const m = await p; if (!m) throw new Error(SILENT); return D.parse(m); };
  /** The header of one part, or null: there is no sound there. */
  async function openPart(io, dev, n, tries) {
    io.send(M.part(n)); await io.wait(60);
    for (let i = 0; i < tries; i++) { const p = io.waitFor(isDump, 1200); io.send(Uint8Array.from([0xf0, 0x7e, dev, 3, 0, 0, 0xf7])); const m = await p; if (m?.[3] === 1) return { period: D.get7(m, 7, 3), words: D.get7(m, 10, 3) }; if (m?.[3] === 2) throw new Error('The unit still sends a sound. Wait a minute and try again.'); }
    return null;
  }
  async function readPart(io, dev, words, progress) {
    const sds = (sub, n) => Uint8Array.from([0xf0, 0x7e, dev, sub, n & 127, 0xf7]), out = new Uint16Array(words); let at = 0, next = 0, p = io.waitFor(isDump, 5000); io.send(sds(0x7f, 0));
    const end = (text) => { io.send(sds(0x7d, next)); throw new Error(text); };
    while (at < words) {
      const m = await p; if (!m) throw new Error('The sound stopped arriving. Try again.'); if (m[3] !== 2) throw new Error('The unit stopped the transfer. Try again.');
      let x = 0; for (let i = 1; i < m.length - 2; i++) x ^= m[i];
      if (m.length !== 127 || (x & 127) !== m.at(-2) || m[4] !== next) end('The sound arrived damaged. The unit cannot repeat a part of it: read it again.');
      for (let i = 5; i < 125 && at < words; i += 3) out[at++] = (m[i] << 9) | (m[i + 1] << 2) | (m[i + 2] >> 5);
      progress(at); if (at < words) p = io.waitFor(isDump, 5000); io.send(sds(0x7f, next)); next = (next + 1) & 127;
    }
    return out;
  }
  /** The complete recording -> { values, rate }. The part that was set is set again. */
  async function read(io) {
    const s = await ask(io, M.status(), 'status'), parts = []; let period = s.period, done = 0;
    const cancel = () => io.sendNow?.(Uint8Array.from([0xf0, 0x7e, s.dev, 0x7d, 0, 0xf7])); io.signal?.addEventListener('abort', cancel, { once: true });
    try {
      for (let n = 0; n < 128 && n * s.partWords < s.memory; n++) {
        const head = await openPart(io, s.dev, n, n ? 2 : 3); if (!head) break;
        ({ period } = head); const before = done, whole = before + head.words;
        parts.push(await readPart(io, s.dev, head.words, (at) => io.progress(before + at, whole, `${wordsText(before + at)} of ${wordsText(whole)} words${n ? `, part ${n + 1}` : ''}`)));
        done = whole; await io.wait(600); if (head.words < s.partWords) break;
      }
    } finally { io.signal?.removeEventListener('abort', cancel); if (!io.signal?.aborted) io.send(M.part(s.part)); }
    if (!parts.length) throw new Error(NOTHING);
    const values = new Uint16Array(done); let at = 0; for (const p of parts) { values.set(p, at); at += p.length; }
    return { values, rate: D.rateOf(period) };
  }
  async function save(g, { save: put = downloadBlob } = {}) {
    await g.client?.drain?.();
    const r = await startTransfer(g, { title: 'Reading the recording', direction: 'read', stopped: 'Stopped.', done: () => null, run: (io) => read(Object.assign(Object.create(io), { sendNow: (b) => g.transport.send(b) })) }); if (!r) return null;
    put(wavOf(r.values, r.rate, null, 16), 'sx-recording.wav', 'audio/wav'); toast(`Saved ${(r.values.length / r.rate).toFixed(2)} seconds at ${khz(r.rate)} as sx-recording.wav.`, 'good', 6000); return r;
  }
  return { read, save, ask };
}

const REPLACE = 'The next recording replaces the one in the memory of the SX.';
export function recordingPage() {
  const T = recordingTools();
  function view(root, g) {
    const bar = h('meter', { min: 0, max: QUIET, high: QUIET - 6, value: 0, 'aria-label': 'Input level', style: { width: '20rem', maxWidth: '100%' } }), text = h('span.muted', 'off'), info = h('p.muted', '');
    let on = false;
    const fail = (e) => { if (!e?.cancelled) g.toast(e.message, 'bad', 9000); };
    const get = async (bytes, kind) => { try { const r = await g.client.request(bytes, { match: (_n, x) => D.parse(x)?.kind === kind, timeout: 1500 }); return D.parse(r.raw); } catch (e) { if (e?.cancelled) throw e; throw new Error(SILENT); } };
    const button = (label, title, f) => h('button.btn', { type: 'button', title, onclick: async () => { try { await f(); } catch (e) { fail(e); } } }, label);
    const send = (bytes) => { if (g.client.hold) throw new Error('A transfer runs now. Wait until it ends.'); return g.client.send(bytes); };
    const begin = (title, bytes, yes) => async () => { if (await confirmDialog(title, REPLACE, yes)) { await send(bytes); clear(info).append(title === 'Arm' ? 'The SX waits for the input level, a note, a controller or Start.' : 'The SX records.'); } };
    const meter = h('button.btn', { type: 'button', title: 'Show the input level of the unit', 'aria-pressed': 'false', onclick: () => (on ? off() : run()) }, 'Show level');
    const off = () => { on = false; meter.setAttribute('aria-pressed', 'false'); meter.classList?.remove('active'); bar.value = 0; clear(text).append('off'); };
    async function run() {
      on = true; meter.setAttribute('aria-pressed', 'true'); meter.classList?.add('active');
      while (on && root.isConnected !== false) {
        if (!g.job && !g.client.hold) { try { const m = await get(M.level(), 'level'); if (!on) break; bar.value = Math.max(0, QUIET - m.db); clear(text).append(levelText(m)); } catch (e) { fail(e); break; } }
        await new Promise((r) => { setTimeout(r, 120); });
      }
      off();
    }
    root.append(
      h('div.card.col', h('div.card-title', h('h2', 'Record')),
        h('div.row', button('Arm…', 'Wait for the level, a note, a controller or Start', begin('Arm', M.arm(), 'Arm')), button('Start…', 'Record now', begin('Start', M.start(), 'Record')), button('Stop', 'Stop the recording, or disarm', async () => { await send(M.stop()); clear(info).append('Stopped.'); })),
        info, h('div.row', meter, bar, text), shortNote('The settings have the rate, the length and what starts an armed recording. The meter has 48 dB.')),
      h('div.card.col', h('div.card-title', h('h2', 'The recording')),
        h('div.row', button('Save as WAV…', 'Read the recording and save it as a WAV file', async () => {
          if (await confirmDialog('Save as WAV', `The unit sends its recording over MIDI. One second at 44.1 kHz takes ${long(seconds(44100))}. You can stop it.`, 'Read')) await T.save(g);
        }), button('Clipped samples', 'Ask how many samples were too loud', async () => { clear(info).append(clipText((await get(M.clips(), 'clips')).n)); })),
        shortNote('The SX sends sounds but takes none. To play the sound, load the WAV file into a sampler, for example the DPM-SP.'),
        shortNote('The recording is lost at power off.')));
  }
  return { key: 'recording', label: 'Recording', icon: '∿', view };
}
