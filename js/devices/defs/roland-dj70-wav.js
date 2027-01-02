// The samples of the DJ-70 and DJ-70 MkII as WAV files and back, by the MIDI Sample Dump Standard (16 bits, no word is lost).
// What their programs do (docs/devices/roland-dj70.md):
//
//   - a dump makes a new sample in the first free number, whatever number its header has. Nothing is replaced;
//   - its device number is the Unit Number less 1; it is refused (7D) when the memory is full or the loop end is past length - 2;
//   - loop start n is kept as n - 1 and loop end as it is: the kept end is the word after the last one of the loop;
//   - a sample fills blocks of 4,608 words: a dump that it sends ends with zeros.
//
// "Save as WAV" makes a ZIP file with the WAV file and a JSON file with the 48 bytes of settings; with both, the same sample with
// the same settings comes back: { format, version, family, model, file, rate, bits, words, total, check, settings }
import { wavOf, openOne, askNew, checkOf, toB64, fromB64, wordsText, PICK } from '../../core/sample/keep.js';
import { SampleDump, sdsTransferSeconds } from '../../core/midi/sds.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { pickFiles, downloadBlob, safeFileName } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import { SAMPLE, SAMPLES, SEGMENT, AFTER_END, REGION, WAVE_AT, sampleKit, nameOf, putName, isEmpty, segsOf, segOf, wordsOf, segmentsFor } from './roland-dj70-data.js';

export const FORMAT = 'roland-dj70-sample', FAMILY = 'roland-dj70', MOST = 0x1fffff, NEW = /^MIDI Samp/;
const OWN = sampleKit(WAVE_AT), PANEL = 'Check System Exclusive and Unit Number on its page MIDI Config.'; // (the SP-700 gives its own: M.kit, M.family, M.panel)
const MID = 0x8000, sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** The words without the zeros behind the last one used. */
export function trimmed(values, d, { pointOf } = OWN) { let n = values.length; const least = Math.min(n, Math.max(1, pointOf(d, 'end'), pointOf(d, 'end2'))); while (n > least && values[n - 1] === MID) n--; return values.subarray(0, n); }
/** The WAV file and its JSON file. values: all words of the sample, unsigned; d: its record. */
export function sampleFiles(values, d, { model, name, family = FAMILY, kit = OWN }) {
  const v = trimmed(values, d, kit), rate = kit.rateOf(d), l = kit.loopOf(d), loop = l && l.end < v.length ? l : null;
  const side = { format: FORMAT, version: 1, about: `A sample of a Roland ${model}. Keep this file with the WAV file: with it the WAV file makes the same sample again.`, family, model, file: `${name}.wav`, rate, bits: 16, words: v.length, total: values.length, check: checkOf(v), settings: toB64(d) };
  return [{ name: side.file, bytes: wavOf(v, rate, loop, 16) }, { name: `${name}.json`, bytes: new TextEncoder().encode(`${JSON.stringify(side, null, 1)}\n`) }];
}
export function readSide(bytes) {
  let s; try { s = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; } if (s?.format !== FORMAT) return null;
  const d = s.version === 1 && s.words > 0 && s.total >= s.words && s.rate > 0 ? fromB64(s.settings) : []; if (d.length !== SAMPLE || wordsOf(d) !== s.total) throw new Error('The settings file is from a newer version of the app, or is damaged.');
  return { ...s, settings: d };
}
/** A new sound with the silence (or the loop again) that must follow its last word. */
export function withTail(values, loop) {
  const end = loop ? loop.end + 1 : values.length, n = Math.max(values.length, end + AFTER_END); if (n === values.length) return values;
  const o = new Uint16Array(n).fill(MID); o.set(values); if (loop) for (let i = values.length; i < n; i++) o[i] = o[i - (end - loop.start)]; return o;
}

/** The two actions of the Sample page. */
export function sampleWav({ M, R, cur, keep, stateOf, devOf, objectMsgs, names }) {
  const { model, family = FAMILY, kit = OWN, panel = PANEL } = M, { initSample, moveSample, pointOf, rates, rateOf } = kit, time = (words) => { const s = sdsTransferSeconds(words) * 1.2; return s < 90 ? `about ${Math.max(1, Math.round(s))} seconds` : `about ${Math.round(s / 60)} minutes`; };
  const SILENT = `The ${model} did not answer. ${panel}`, record = (api, i) => R.read(api, REGION.sample.at + i * SAMPLE, SAMPLE);
  /** Runs fn(dump, progress) with the port to itself. -> what fn gives, or null: stopped, or failed and told. */
  async function transfer(api, title, direction, fn) {
    await R.settle(api); await sleep(M.rest); let ended = null;
    const r = await startTransfer(api.g, { title, direction, stopped: 'Stopped.', done: () => null, run: async (io) => {
      const sds = new SampleDump({ send: (b) => { if (!io.signal.aborted) io.send(b); else api.g.transport.send(Uint8Array.from(b)); }, on: (e, f) => api.g.transport.on(e, f) }, devOf(api.ctx ?? api.g));
      io.signal.addEventListener?.('abort', () => sds.cancel(), { once: true });
      ended = await fn(sds, (f, words) => io.progress(Math.round(f * words), words, `${wordsText(Math.round(f * words))} of ${wordsText(words)} words`)); return true;
    } });
    await sleep(M.rest); return r && ended;
  }
  async function receive(sds, i, words, progress) {
    let r; try { r = await sds.receive(i, (f) => progress(f, words)); } catch (e) { throw /No dump header/.test(e.message) ? new Error(SILENT) : e; }
    if (r.missing || r.samples.length !== words) throw new Error(`The sample is not complete: ${wordsText(r.samples.length)} of ${wordsText(words)} words came. Try again.`);
    return Uint16Array.from(r.samples, (v) => v + MID);
  }
  const show = (api, i, d, values) => { const view = new Uint8Array(2 * values.length); values.forEach((v, k) => { const w = v >> 4; view[2 * k] = (w & 31) << 2; view[2 * k + 1] = w >> 5; }); stateOf(api.g).wave = { i, name: nameOf(d), words: values.length, view }; };

  async function save(api) {
    const i = cur.sample, d = await record(api, i); if (isEmpty(d) || !segsOf(d)) throw new Error(`Sample ${i + 1} is empty.`); const words = wordsOf(d), name = nameOf(d).trim() || `sample ${i + 1}`; if (words > MOST) throw new Error(`"${name}" is too long for a MIDI sample dump. Save it to disk on the unit.`);
    if (!await api.confirm('Save as WAV', `"${name}" has ${wordsText(words)} words and takes ${time(words)}. Do not use the ${model} meanwhile.`, 'Read')) return;
    const values = await transfer(api, `Reading "${name}"`, 'read', (sds, progress) => receive(sds, i, words, progress)); if (!values) return;
    const file = safeFileName(name); (api.save ?? downloadBlob)(zipBytes(sampleFiles(values, d, { model, name: file, family, kit })), `${file}.zip`, 'application/zip');
    keep(api.g, 'sample', i, d); show(api, i, d, values); api.setData(d); api.refresh?.(); api.toast(`Saved "${name}" as WAV in a ZIP file. Keep ${file}.json with the WAV file: it makes the same sample again.`, 'good', 10000);
  }

  async function load(api) {
    const files = await (api.pick ?? pickFiles)(PICK, true); if (!files.length) return; const picked = []; for (const f of files) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    const most = Math.min(MOST, M.words) - AFTER_END, r = await openOne(picked, { readSide, mine: (s) => s.family === family, words: most, bits: 16 }), not = r.ignored.length ? ` Not used: ${r.ignored.join(', ')}.` : ''; let values, d, text, head;
    if (r.values) { values = new Uint16Array(r.side.total).fill(MID); values.set(r.values); d = r.side.settings; head = { start: 1, end: values.length - 2 * AFTER_END }; // (a loop end nearer to the end takes a block more; its settings follow)
      text = r.changed ? 'The changed sample, with the settings it was saved with.' : 'The same sample as the one that was saved, with its settings.'; } else {
      const own = r.sound.rate, x = await askNew(api, r, { model, words: most, rates: [...rates].sort((a, b) => b - a).map((hz) => ({ hz, text: time })), bits: 16 }); if (!x) return;
      const loop = x.loop && x.loop.end - x.loop.start > 3 ? x.loop : null; values = withTail(x.values, loop); d = initSample(r.name, values.length, { rate: x.rate.hz, loop }); if (!loop) { d = initSample(r.name, x.values.length, { rate: x.rate.hz }); d[0x2a] = segmentsFor(values.length) & 255; d[0x2b] = segmentsFor(values.length) >> 8; }
      head = { start: (loop?.start ?? 0) + 1, end: pointOf(d, 'end') }; text = x.text + (x.loop && !loop ? ' Its loop is too short and is left out.' : '') + (own === x.rate.hz ? '' : '');
    }
    const name = nameOf(d).trim() || 'sample', words = values.length, pcm = Int16Array.from(values, (v) => v - MID);
    const go = await api.form('Send sample', [{ key: 'check', label: 'Check', type: 'select', value: 'no', options: [{ value: 'no', label: 'Its settings only' }, { value: 'yes', label: 'Read all of it back too (twice the time)' }] }], 'Send', `"${name}" becomes a new sample and replaces nothing. ${wordsText(words)} words take ${time(words)}. Do not use the ${model} meanwhile.`); if (!go) return;
    let i = -1;
    const find = async () => { // the first free number: from the names read, checked in the unit, or from all records
      const known = names(api); for (let k = 0; k < SAMPLES && known.has?.(`0:${k}`); k++) if (known.get(`0:${k}`) === '') { if (!segsOf(await record(api, k))) return k; break; }
      const all = await R.read(api, REGION.sample.at, SAMPLES * SAMPLE, (n) => api.g.setBusy?.(1, `Reading the sample list: ${Math.round((100 * n) / (SAMPLES * SAMPLE))} %`)); api.g.setBusy?.(0);
      let free = -1; for (let k = 0; k < SAMPLES; k++) { const x = all.subarray(k * SAMPLE, (k + 1) * SAMPLE); api.g.setSlotName?.('sample', 0, k, nameOf(x)); if (free < 0 && !segsOf(x)) free = k; } return free;
    };
    i = await find(); if (i < 0) throw new Error(`The ${model} holds ${SAMPLES} samples already.`);
    const sent = await transfer(api, `Sending "${name}"`, 'send', async (sds, progress) => {
      try { await sds.send(pcm, { number: i, sampleRate: rateOf(d), loop: true, loopStart: head.start, loopEnd: head.end, onProgress: (f) => progress(f, words), strict: SILENT }); } catch (e) { throw /rejected/.test(e.message) ? new Error(`The ${model} did not take the sample: its memory is full. Nothing was changed.`) : e; }
      return true;
    }); if (!sent) return;
    await sleep(600); // (it writes its table)
    let now = await record(api, i);
    if (!NEW.test(nameOf(now)) || segsOf(now) !== segmentsFor(words)) throw new Error(`The new sample was not found at number ${i + 1}. Look for "MIDI Samp" in the list of samples of the ${model}. No settings were changed.`);
    const want = moveSample(putName(Uint8Array.from(d), nameOf(d)), now); await api.g.client.send(objectMsgs(devOf(api.ctx ?? api.g), 'sample', i, want)[0]); for (const m of objectMsgs(devOf(api.ctx ?? api.g), 'sample', i, want).slice(1)) await api.g.client.send(m);
    now = await record(api, i); const good = now.every((v, k) => v === want[k]); let whole = true;
    if (go.check === 'yes') { const back = await transfer(api, `Checking "${name}"`, 'read', (sds, progress) => receive(sds, i, segmentsFor(words) * SEGMENT, progress)); if (!back) return; whole = back.every((v, k) => v === (values[k] ?? MID)); }
    cur.sample = i; keep(api.g, 'sample', i, now); const full = new Uint16Array(wordsOf(now)).fill(MID); full.set(values); show(api, i, now, full); api.g.setSlotName?.('sample', 0, i, nameOf(now)); api.setData(now); api.refresh?.();
    api.toast(!whole ? `Sample ${i + 1} was read back different. Delete it on the ${model} and send it again.` : good ? `"${name}" is sample ${i + 1} of the ${model}. ${text}${not} Save it to disk on the unit to keep it.` : `The sample is on the ${model}, but some of its settings are not as sent. Look at them here.`, good && whole ? 'good' : 'warn', 12000);
  }
  return [
    { label: 'Save as WAV…', title: 'This sample as a WAV file, with a file of its settings', run: save },
    { label: 'Import WAV…', title: 'A WAV or AIFF file, or a ZIP file of Save as WAV, becomes a new sample on the unit', run: load },
  ];
}

// ------------------------------------------------------------------ the unit's side, for demo mode
/** records: { get(i), set(i, record) }; first: the words of the samples there; segments: the size of its memory; early: how much less than sent the loop start is kept. */
export function simulateDumps(records, first, { dev, segments, kit = OWN, early = 1, strict = true }) {
  const { initSample, pointOf, rates, rateOf } = kit;
  const sound = new Map(first.map((v, i) => [i, v])), three = (b, i) => b[i] | (b[i + 1] << 7) | (b[i + 2] << 14), to3 = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127], reply = (sub, ...l) => Uint8Array.from([0xf0, 0x7e, dev, sub, ...l, 0xf7]); let out = null, into = null, count = first.length;
  const packet = () => { if (out.at >= out.n) { out = null; return []; } const b = [0x7e, dev, 2, out.k++ & 127]; for (let i = 0; i < 40; i++) { const v = out.at + i < out.n ? out.words[out.at + i] ?? MID : MID; b.push(v >> 9, (v >> 2) & 127, (v & 3) << 5); } out.at += 40; return [Uint8Array.from([0xf0, ...b, b.reduce((x, y) => x ^ y, 0) & 127, 0xf7])]; };
  const free = (n) => { const used = []; for (let i = 0; i < SAMPLES; i++) { const d = records.get(i); if (segsOf(d)) used.push([segOf(d), segsOf(d)]); } let at = 0; for (const [s, k] of used.sort((a, b) => a[0] - b[0])) { if (s - at >= n) break; at = s + k; } return at + n <= segments ? at : -1; };
  return { sound, handle(b) {
    if (b[2] !== dev) return [];
    if (b[3] === 3) { const i = b[4] | (b[5] << 7), d = i < SAMPLES ? records.get(i) : null; if (!d || !segsOf(d)) return []; out = { words: sound.get(i) ?? [], n: wordsOf(d), at: 0, k: 0 }; return [reply(1, b[4], b[5], 16, ...to3(Math.round(1e9 / rateOf(d))), ...to3(out.n), ...to3(pointOf(d, 'loop') + 1), ...to3(pointOf(d, 'end')), d[0x24] === 2 ? 0x7f : 0)]; }
    if (b[3] === 1) { let i = 0; while (i < SAMPLES && segsOf(records.get(i))) i++; const n = three(b, 10), k = segmentsFor(Math.max(n, three(b, 16) + 15)), seg = i < SAMPLES ? free(k) : -1; if (seg < 0 || (strict && (three(b, 16) > n - 2 || b[6] !== 16))) return [reply(0x7d, 0)]; into = { i, seg, k, words: new Uint16Array(n), at: 0, hz: 1e9 / three(b, 7), start: three(b, 13), end: three(b, 16), type: b[19] }; return [reply(0x7f, 0x7f)]; }
    if (b[3] === 2 && into) {
      for (let i = 0; i < 40 && into.at < into.words.length; i++) into.words[into.at++] = (b[5 + 3 * i] << 9) | (b[6 + 3 * i] << 2) | (b[7 + 3 * i] >> 5);
      if (into.at >= into.words.length) { const near = [...rates].sort((a, c) => Math.abs(a - into.hz) - Math.abs(c - into.hz))[0], d = initSample(`MIDI Samp${String(++count).padStart(3)}`, into.words.length, { seg: into.seg, rate: near, loop: { start: Math.max(0, into.start - early), end: into.end - 1 } }); d[0x24] = { 0: 0, 1: 3 }[into.type] ?? 2; d[0x2a] = into.k & 255; d[0x2b] = into.k >> 8; records.set(into.i, d); sound.set(into.i, into.words); into = null; }
      return [reply(0x7f, b[4])];
    }
    if (b[3] === 0x7f && out) return packet(); if (b[3] === 0x7d) out = into = null; return [];
  } };
}
