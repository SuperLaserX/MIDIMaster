// The samples of the Dynacord ADD-two, ADS and ADS-K (software 2.00) as WAV files and back, by the MIDI Sample Dump Standard.
// The unit takes and answers sample dumps only on its page REQUEST SAMPLE (with NORM), and the editor's own messages only on its
// MIX page, so a transfer tells the user twice which page to open. What the unit's program does (docs/devices/dynacord-addtwo.md):
//
// - A dump always makes a new sample in the first free number, "NEW nnn"; the number in its header is ignored. Nothing is replaced.
// - It checks no sum and no space: a dump longer than its free memory writes on past it. So the free memory is read first.
// - The loop points in a dump's header count from 1 (the points on its pages, and in a WAV file, from 0): word n goes out as n + 1.
//   A 0 in a header leaves a point of -1, and the unit then answers with bytes that are no SysEx: never sent.
// - A dump says 22050 or 44100 Hz whatever the rate is; the settings (message 0A) hold it, 1536 steps an octave.
//
// "Save as WAV" makes a ZIP file with the WAV file and a JSON file with the 42 bytes of settings; with both the same sample,
// tuning, start and both loops come back. { format, version, family, model, file, rate, bits, words, check, settings }
import { wavOf, openOne, askNew, checkOf, toB64, fromB64, wordsText, PICK } from '../../core/sample/keep.js';
import { SampleDump, sdsTransferSeconds } from '../../core/midi/sds.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { pickFiles, downloadBlob, safeFileName } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import { SAMPLES, sampleName, sampleNumber, sampleLength, initSample, cleanName, SAMPLE_PARAMS } from './dynacord-common.js';

export const FORMAT = 'dynacord-sample';
const FAMILY = 'dynacord-2.00', SPARE = 40; // (the last packet is always written whole)
const at = Object.fromEntries(SAMPLE_PARAMS.map((p) => [p.key, p])), RATE = 16;

// ------------------------------------------------------------------ rates: bytes 16 (the half tone) and 17 (128 steps in it)
const LAST = 0x1fff, PERIOD = (0x242e8f + 0x2c41 / 0x10000) / 256; // the last step and its period in ns
const STANDARD = [48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000];
/** The unit's step for a rate: the first at or above its period, as its program looks for it. */
export const stepOf = (hz) => Math.max(0, Math.min(LAST, LAST - Math.ceil(Math.log2(Math.round(1e9 / hz) / PERIOD) * 1536)));
export const rateOf = (d) => { const s = (d[RATE] << 7) | d[RATE + 1]; return STANDARD.find((r) => Math.abs(stepOf(r) - s) <= 1) ?? Math.round(1e9 / (PERIOD * 2 ** ((LAST - s) / 1536))); };
export const setRate = (d, hz) => { const s = stepOf(hz); d[RATE] = s >> 7; d[RATE + 1] = s & 127; return d; };

// ------------------------------------------------------------------ settings and loops (points: words from 0; the end is the last one played)
/** The first of the two loops that is on, or null. */
export function loopOf(d) {
  for (const n of [1, 2]) {
    const mode = (d[14] >> (n === 1 ? 4 : 0)) & 3, start = at[`point${n}`].get(d), end = at[`end${n}`].get(d);
    if (mode > 1 && end > start && end < sampleLength(d)) return { start, end, ...(mode === 3 ? { alternate: true } : {}) };
  }
  return null;
}
/** The settings of a new sound. */
export function settingsFor(name, words, hz, loop) {
  const d = setRate(initSample(0, name, words), hz);
  if (loop) { d[14] = (loop.alternate ? 3 : 2) << 4; at.point1.set(d, loop.start); at.end1.set(d, loop.end); }
  return d;
}

// ------------------------------------------------------------------ files
export function sampleFiles(values, settings, { model, name }) {
  const rate = rateOf(settings), side = { format: FORMAT, version: 1, about: `A sample of a Dynacord ${model}. Keep this file with the WAV file: with it the WAV file makes the same sample again.`, family: FAMILY, model, file: `${name}.wav`, rate, bits: 16, words: values.length, check: checkOf(values), settings: toB64(settings) };
  return [{ name: side.file, bytes: wavOf(values, rate, loopOf(settings), 16) }, { name: `${name}.json`, bytes: new TextEncoder().encode(`${JSON.stringify(side, null, 1)}\n`) }];
}
export function readSide(bytes) {
  let s;
  try { s = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
  if (s?.format !== FORMAT) return null;
  const d = s.version <= 1 && s.words > 0 && s.rate > 0 ? fromB64(s.settings) : [];
  if (d.length !== 42 || d.some((v) => v > 127) || sampleLength(d) !== s.words) throw new Error('The settings file is from a newer version of the app, or is damaged.');
  return { ...s, settings: d };
}
/** A name no other sample has: the unit keeps each name once. */
export function freeName(text, used) {
  const base = cleanName(text) || 'SAMPLE', has = new Set([...used].map((n) => n.trim()));
  let name = base;
  for (let i = 2; has.has(name); i++) name = `${base.slice(0, 10 - String(i).length)}${i}`;
  return name;
}

/** The two actions of the Samples page. o: { NAME, ask(api, i): the settings of sample i, count(api), free(api): words, put(d): the message } */
export function sampleWav({ NAME, ask, count, free, put }) {
  const time = (words) => { const s = sdsTransferSeconds(words) * 1.15; return s < 90 ? `about ${Math.max(1, Math.round(s))} seconds` : `about ${Math.round(s / 60)} minutes`; };
  const SHOW = 'On the unit, open the page REQUEST SAMPLE. Its second line must begin with NORM.', SILENT = `The ${NAME} did not answer. ${SHOW} Then try again.`;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  /** Runs fn(dump, progress) with the port to itself. -> what fn gives, or null: stopped, or failed and told. */
  async function transfer(api, title, direction, fn) {
    await api.g.client?.drain?.();
    let ended = null;
    const r = await startTransfer(api.g, {
      title, direction, stopped: `Stopped. On the ${NAME}, open the MIX page.`, done: () => null,
      run: async (io) => {
        const sds = new SampleDump({ send: (b) => { if (!io.signal.aborted) io.send(b); else api.g.transport.send(Uint8Array.from(b)); }, on: (e, f) => api.g.transport.on(e, f) }, 0x7f);
        const stop = () => sds.cancel(); // (the unit is told too)
        io.signal.addEventListener?.('abort', stop, { once: true });
        ended = await fn(sds, (f, words) => io.progress(Math.round(f * words), words, `${wordsText(Math.round(f * words))} of ${wordsText(words)} words`));
        return true;
      },
    });
    return r && ended;
  }
  const receive = async (sds, n, words, progress) => {
    let r;
    try { r = await sds.receive(n, (f) => progress(f, words)); } catch (e) { throw /No dump header/.test(e.message) ? new Error(SILENT) : e; }
    if (r.missing || r.samples.length !== words) throw new Error(`The sample is not complete: ${wordsText(r.samples.length)} of ${wordsText(words)} words came. Try again.`);
    return Uint16Array.from(r.samples, (v) => v + 32768);
  };

  async function save(api) {
    const d = Uint8Array.from(api.data), n = sampleNumber(d), words = sampleLength(d), name = sampleName.get(d).trim();
    if (!await api.confirm('Save as WAV', `${SHOW} Then select Read. "${name}" has ${wordsText(words)} words and takes ${time(words)}.`, 'Read')) return;
    const values = await transfer(api, `Reading "${name}"`, 'read', (sds, progress) => receive(sds, n, words, progress));
    if (!values) return;
    const file = safeFileName(name || `sample ${n + 2}`);
    (api.save ?? downloadBlob)(zipBytes(sampleFiles(values, d, { model: NAME, name: file })), `${file}.zip`, 'application/zip');
    api.toast(`Saved "${name}" as WAV in a ZIP file. Keep ${file}.json with the WAV file: it makes the same sample again. On the unit, open the MIX page.`, 'good', 12000);
  }

  /** The names in memory (a sample with a point of -1 gives no answer), and the number the next sample gets: erasing closes the gaps. */
  async function look(api) {
    const names = new Map(), n = await count(api), words = await free(api);
    try {
      for (let i = 0; i < n; i++) { api.g.setBusy?.(1, `Reading the names of the samples: ${i + 1} of ${n}`); try { names.set(i, sampleName.get(await ask(api, i))); } catch { /* unknown */ } }
    } finally { api.g.setBusy?.(0); }
    return { names, n, words };
  }
  async function load(api) {
    const files = await (api.pick ?? pickFiles)(PICK, true);
    if (!files.length) return;
    const picked = [];
    for (const f of files) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    const there = await look(api), most = Math.min(there.words - SPARE, 0x1fffff);
    if (there.n >= SAMPLES) throw new Error(`The ${NAME} holds ${SAMPLES} samples already.`);
    if (most < 8) throw new Error(`The memory of the ${NAME} is full.`);
    const r = await openOne(picked, { readSide, mine: (s) => s.family === FAMILY, words: most, bits: 16 }), not = r.ignored.length ? ` Not used: ${r.ignored.join(', ')}.` : '';
    let values, d, text;
    if (r.values) {
      values = r.values; d = Uint8Array.from(r.side.settings); sampleName.set(d, freeName(sampleName.get(d), there.names.values()));
      text = r.changed ? 'The changed sample, with the settings it was saved with.' : 'The same sample as the one that was saved, with its settings.';
    } else {
      const own = r.sound.rate, rates = [...new Set([...(own <= 48000 && own >= 4000 ? [own] : []), ...STANDARD])].map((hz) => ({ hz, text: time }));
      const x = await askNew(api, r, { model: NAME, words: most, rates, bits: 16 });
      if (!x) return;
      values = x.values; if (values.length < 8) throw new Error('The sound is too short.');
      const short = x.loop && x.loop.end - x.loop.start < 4; // (the unit takes no shorter one from a dump)
      d = settingsFor(freeName(r.name, there.names.values()), values.length, x.rate.hz, short ? null : x.loop); text = `${x.text}${short ? ' Its loop is too short for the unit and is left out.' : ''}`;
    }
    const name = sampleName.get(d).trim(), words = values.length, loop = loopOf(d), pcm = Int16Array.from(values, (v) => v - 32768);
    const go = await api.form('Send sample', [{ key: 'check', label: 'Check', type: 'select', value: 'no', options: [{ value: 'no', label: 'Its settings only' }, { value: 'yes', label: 'Read all of it back too (twice the time)' }] }], 'Send',
      `${SHOW} Then select Send. "${name}" becomes a new sample and replaces nothing. ${wordsText(words)} words take ${time(words)}.`);
    if (!go) return;
    const sent = await transfer(api, `Sending "${name}"`, 'send', async (sds, progress) => {
      await sds.send(pcm, { number: 0, sampleRate: rateOf(d), ...(loop ? { loop: true, loopStart: loop.start + 1, loopEnd: loop.end + 1, alternate: loop.alternate } : {}), onProgress: (f) => progress(f, words), strict: SILENT });
      if (go.check !== 'yes') return { ok: true };
      await new Promise((ok) => { setTimeout(ok, 600); }); // (the unit writes its table)
      return { ok: same(await receive(sds, there.n, words, progress), values) };
    });
    if (!sent) return;
    if (!sent.ok) throw new Error(`The sample was read back different. On the ${NAME}, erase the last new sample and send it again.`);
    // its name, rate, tuning and loops: messages for the MIX page
    for (let first = true; ; first = false) {
      if (!await api.confirm('Set the sample', `${first ? '' : `The ${NAME} did not answer. `}On the unit, open the MIX page again. Then select Continue: the name, the tuning and the loops are set.`, 'Continue')) { api.toast(`The sample is on the ${NAME} as "NEW ...", without its name and settings.`, 'warn', 10000); return; }
      let now = null; const n = there.n;
      try { now = await count(api); } catch (err) { if (err?.cancelled) throw err; continue; }
      const is = now === n + 1 ? await ask(api, n).catch(() => null) : null;
      if (!is || sampleLength(is) !== words || !/^ ?NEW /.test(sampleName.get(is))) throw new Error(`The new sample was not found on the ${NAME}. Look for "NEW ..." in its list of samples. No settings were changed.`);
      d.set(is.subarray(0, 2), 0); await api.g.client.send(put(d));
      now = await ask(api, n);
      api.g.setSlotName?.('sample', 0, n, sampleName.get(now)); api.setData(now); api.refresh?.();
      api.toast(same(now, d) ? `"${name}" is sample ${n + 2} of the ${NAME}. ${text}${not} Save it to disk on the unit to keep it.` : `The sample is on the ${NAME}, but some of its settings are not as sent. Look at them here.`, same(now, d) ? 'good' : 'warn', 12000);
      return;
    }
  }
  const read = (g) => g?.loadedKeys?.has?.('sample');
  return [
    { label: 'Save as WAV…', title: 'This sample as a WAV file, with a file of its settings', needs: 'reply', disabled: (g) => (read(g) ? null : 'First open a sample from the list'), run: save },
    { label: 'Import WAV…', title: 'A WAV or AIFF file, or a ZIP file of Save as WAV, becomes a new sample on the unit', needs: 'reply', run: load },
  ];
}

// ------------------------------------------------------------------ the unit's side, for demo mode
/** handle(b): the answer to a message of the sample dump standard, or null. list: the settings of the samples; at most `words` in all. */
export function simulateDumps(list, { channel = 0 } = {}) {
  const sound = new Map(), three = (b, i) => b[i] | (b[i + 1] << 7) | (b[i + 2] << 14), to3 = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127];
  const wordsOf = (d) => { if (!sound.has(d[0] * 128 + d[1])) sound.set(d[0] * 128 + d[1], Uint16Array.from({ length: sampleLength(d) }, (_, i) => 32768 + Math.round(12000 * Math.exp(-i / 3000) * Math.sin(i / (6 + d[1]))))); return sound.get(d[0] * 128 + d[1]); };
  let out = null, into = null;
  const reply = (sub, ...l) => Uint8Array.from([0xf0, 0x7e, channel, sub, ...l, 0xf7]);
  const packet = () => {
    if (out.at >= out.words.length) { out = null; return []; }
    const b = [0x7e, channel, 2, out.n & 127]; for (let i = 0; i < 40; i++) { const v = out.words[out.at + i] ?? 0; b.push(v >> 9, (v >> 2) & 127, (v & 3) << 5); }
    out.at += 40; out.n++; return [Uint8Array.from([0xf0, ...b, b.reduce((x, y) => x ^ y, 0) & 127, 0xf7])];
  };
  return {
    sound,
    handle(b) {
      if (b[1] !== 0x7e || (b[2] !== 0x7f && b[2] !== channel)) return null;
      if (b[3] === 3) {
        const d = list[b[4] | (b[5] << 7)]; if (!d) return [];
        out = { words: wordsOf(d), at: 0, n: 0 }; const l = loopOf(d);
        return [reply(1, b[4], b[5], 16, ...to3(d[RATE] < 48 ? 45351 : 22676), ...to3(sampleLength(d)), ...to3(at.point1.get(d) + 1), ...to3(at.end1.get(d) + 1), l ? (l.alternate ? 1 : 0) : 0x7f)];
      }
      if (b[3] === 1) { into = { words: new Uint16Array(three(b, 10)), at: 0, n: 0, hz: 1e9 / three(b, 7), loop: b[19] === 0x7f ? null : { start: three(b, 13) - 1, end: three(b, 16) - 1, alternate: b[19] === 1 } }; return [reply(0x7f, 0)]; }
      if (b[3] === 2 && into) {
        for (let i = 0; i < 40 && into.at < into.words.length; i++) into.words[into.at++] = (b[5 + 3 * i] << 9) | (b[6 + 3 * i] << 2) | (b[7 + 3 * i] >> 5);
        if (into.at >= into.words.length) { const n = list.length, d = settingsFor(` NEW ${String(n + 1).padStart(3, '0')}`, into.words.length, into.hz, into.loop); d[0] = n >> 7; d[1] = n & 127; list.push(d); sound.set(n, into.words); into = null; }
        return [reply(0x7f, b[4])];
      }
      if (b[3] === 0x7f && out) return packet();
      if (b[3] === 0x7d) out = into = null;
      return [];
    },
  };
}
