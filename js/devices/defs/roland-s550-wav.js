// The samples of the S-550 and S-50 (makeWav) over MIDI, as WAV files and back (12 bits, no word is lost). What its program does (docs/devices/roland-s550.md):
//
//   - wave memory is four banks of 18 segments (12,288 words each): A and B of block I, A and B of block II. A tone says where its sample is;
//   - a word is two bytes of seven bits, the upper seven first; RQ1 is answered in messages of 64 words, some 13 seconds a segment;
//   - WSD, then DAT with 64 words each, then EOD: it answers ACK to every one. The tone is sent last;
//   - it takes the free memory from the tones: a new sample needs nothing else.
//
// "Save as WAV" makes a ZIP file with the WAV file and a JSON file with the 128 bytes of the tone; with both, the same sample with the same
// settings comes back: { format, version, model, file, rate, bits, words, total, check, settings }
import { wavOf, openOne, askNew, checkOf, toB64, fromB64, wordsText, PICK } from '../../core/sample/keep.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { pickFiles, downloadBlob, safeFileName } from '../../core/ui/dom.js';
import { checksum } from '../../core/midi/roland.js';
import { startTransfer } from '../generic/dumpjob.js';
import * as S550 from './roland-s550-data.js';

export const FORMAT = 'roland-s550-sample', MID = 2048, RATES = [30000, 15000], READ = 0.00107, SEND = 0.00086; // seconds a word
const TAIL = 8, BLOCK = 4096;
/** The unit's words (signed, 12 bits) as the unsigned values of the sample modules, and back. */
export const toUnsigned = (w) => Uint16Array.from(w, (v) => v ^ 0x800), toUnit = toUnsigned;
export const timeText = (words, rate) => { const s = words * rate; return s < 90 ? `about ${Math.max(1, Math.round(s))} seconds` : `about ${Math.round(s / 60)} minutes`; };

/** An address or a size as the unit's bytes of seven bits. */
export const addrBytes = (v, n) => Array.from({ length: n }, (_, i) => Math.floor(v / 128 ** (n - 1 - i)) & 127);

/** All of it for a model. D: its data module. */
export function makeWav(D) {
const { TONE, TONES, SEGMENT, SEGMENTS, REGION, WAVE, POINTS, ADDR, BLOCKS, KEYTOP, nameOf, putName, isEmpty, isSub, sourceOf, segsOf, wordsOf, waveAt, rateOf, loopOf, toneFor, freePlace, mostFree, putPoint, w24, numberOf, slotOf, blockOf, labelled } = D, MODEL = D.MODEL[0], BODY = 5 + ADDR;
/** All words without the silence behind the last one used. values: unsigned. */
function trimmed(values, d) { let n = values.length; const least = Math.min(n, Math.max(1, w24(d, POINTS.end) + 1)); while (n > least && values[n - 1] === MID) n--; return values.subarray(0, n); }
/** The WAV file and its JSON file. */
function sampleFiles(values, d, { model, name }) {
  const v = trimmed(values, d), rate = rateOf(d), l = loopOf(d), loop = l && l.end < v.length ? l : null;
  const side = { format: FORMAT, version: 1, about: `A sample of a Roland ${model}. Keep this file with the WAV file: with it the WAV file makes the same tone again.`, model, file: `${name}.wav`, rate, bits: 12, words: v.length, total: values.length, check: checkOf(v), settings: toB64(d) };
  return [{ name: side.file, bytes: wavOf(v, rate, loop, 12) }, { name: `${name}.json`, bytes: new TextEncoder().encode(`${JSON.stringify(side, null, 1)}\n`) }];
}
function readSide(bytes) {
  let s; try { s = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; } if (s?.format !== FORMAT) return null;
  const d = s.version === 1 && s.words > 0 && s.total >= s.words && RATES.includes(s.rate) ? fromB64(s.settings) : []; if (d.length !== TONE || wordsOf(d) !== s.total || s.total > SEGMENTS * SEGMENT) throw new Error('The settings file is from a newer version of the app, or is damaged.');
  return { ...s, settings: d };
}
/** The words behind the end of a new sound: the loop again, or silence. */
function withTail(values, loop) {
  const o = new Uint16Array(Math.min(SEGMENTS * SEGMENT, values.length + TAIL)).fill(MID); o.set(values.subarray(0, o.length)); if (loop) for (let i = loop.end + 1; i < o.length && i <= loop.end + TAIL; i++) o[i] = loop.alternate ? values[Math.max(loop.start, 2 * loop.end - i)] : values[loop.start + ((i - loop.end - 1) % (loop.end - loop.start + 1))]; return o;
}
/** A new sound as a tone. was: the record of a tone whose settings it keeps, or null. */
function toneOf(name, i, x, was) {
  const d = toneFor(name, i, { bank: 0, top: 0, words: x.values.length, rate: x.rate, loop: x.loop, key: x.key ?? 60 }); if (!was) return d;
  const o = Uint8Array.from(was); o.set(d.subarray(9, 0x0c), 9); if (x.key) o[0x0c] = d[0x0c]; o.set(d.subarray(0x0d, 0x1a), 0x0d); o.set(d.subarray(0x66, 0x69), 0x66); return o;
}

// ------------------------------------------------------------------ over MIDI
const frame = (dev, cmd, body = []) => Uint8Array.from([0xf0, 0x41, dev, MODEL, cmd, ...body, ...(body.length ? [checksum(body)] : []), 0xf7]), addr = (v) => addrBytes(v, ADDR), place = (word) => addr(2 * (WAVE + word));
const mine = (b, dev) => b[0] === 0xf0 && b[1] === 0x41 && b[2] === dev && b[3] === MODEL;
/** io: of startTransfer. The words from `at` of wave memory, as the unit has them. say(words so far). */
async function readWords(io, dev, at, count, { silent, say }) {
  const out = new Uint16Array(count); if (!count) return out;
  for (let done = 0; done < count;) {
    const n = Math.min(BLOCK, count - done), have = new Uint8Array(n); let left = n, ok = false;
    for (let again = 0; again < 3 && !ok; again++) {
      let heard = performance.now(), refused = false;
      const wait = io.waitFor((b) => {
        if (!mine(b, dev)) return false; if (b[4] === 0x4f) { refused = true; return true; } if (b[4] !== 0x12 || checksum(b.slice(5, -1))) return false; heard = performance.now();
        const a = b.slice(5, BODY).reduce((x, v) => x * 128 + v, 0) / 2 - WAVE - at - done, l = b.slice(BODY, -2); if (a < 0 || a + l.length / 2 > n) return false;
        for (let i = 0; i < l.length / 2; i++) { out[done + a + i] = (l[2 * i] << 5) | (l[2 * i + 1] >> 2); if (!have[a + i]) { have[a + i] = 1; left--; } } say?.(done + n - left); return !left;
      }, 2000 + n * READ * 2000); io.send(frame(dev, 0x11, [...place(at + done), ...addr(2 * n)])); await wait;
      if (refused) throw new Error('The unit refused the request.'); if (left === n && again && performance.now() - heard > 1500) throw silent; ok = !left; if (!ok) await io.wait(500);
    }
    if (!ok) throw new Error('The sample did not arrive complete. Try again.'); done += n; await io.wait(5);
  }
  return out;
}
/** Words to wave memory, each message answered. */
async function writeWords(io, dev, at, words, { silent, say }) {
  const step = async (bytes) => {
    for (let again = 0; again < 4; again++) { const wait = io.waitFor((b) => mine(b, dev) && [0x43, 0x4e, 0x4f].includes(b[4]), 1500); io.send(bytes); const r = await wait; if (r?.[4] === 0x43) return; if (r?.[4] === 0x4f) throw new Error('The unit refused the sample.'); if (!r && bytes[4] === 0x40 && again) break; }
    throw bytes[4] === 0x40 ? silent : new Error('The unit stopped answering. Send the sample again.');
  };
  if (!words.length) return; await io.wait(60); await step(frame(dev, 0x40, [...place(at), ...addr(2 * words.length)]));
  for (let i = 0; i < words.length; i += 64) { const b = []; for (const w of words.subarray(i, i + 64)) b.push((w >> 5) & 127, (w & 31) << 2); await step(frame(dev, 0x42, [...place(at + i), ...b])); say?.(Math.min(words.length, i + 64)); }
  await step(frame(dev, 0x45));
}
/** The words 7-bit, for the wave card. */
const viewOf = (values) => { const o = new Uint8Array(2 * values.length); values.forEach((w, k) => { o[2 * k] = (w & 31) << 2; o[2 * k + 1] = w >> 5; }); return o; };

/** The actions of the Tone page. */
function sampleActions(U) {
  const { model, cur, R, keep, stateOf, devOf, objectMsgs } = U, dev = (api) => devOf(api.ctx ?? api.g), recordsOf = async (api) => { const b = await R.read(api, REGION.tone.at, TONES * TONE, (n) => api.g.setBusy?.(1, `Reading the tones: ${Math.round((100 * n) / (TONES * TONE))} %`)); api.g.setBusy?.(0); return Array.from({ length: TONES }, (_, i) => b.slice(i * TONE, (i + 1) * TONE)); };
  const named = (api, i, d) => { const [b, k] = slotOf('tone', i); api.g.setSlotName?.('tone', b, k, nameOf('tone', d)); }, send = async (api, msgs) => { for (const m of msgs) await api.g.client.send(m); };
  const show = (api, i, d, values) => { stateOf(api.g).wave = { i, at: waveAt(d), words: values.length, view: viewOf(values) }; };
  async function transfer(api, title, direction, words, fn) { await api.g.client.drain?.(); let r = null; await startTransfer(api.g, { title, direction, stopped: 'Stopped.', done: () => null, run: async (io) => { r = await fn(io, (n) => io.progress(n, words, `${wordsText(n)} of ${wordsText(words)} words`)); return true; } }); return r; }

  const where = (block) => (BLOCKS.length > 1 ? BLOCKS[block] : `The ${model}`);
  async function save(api) {
    let i = cur.tone, d = await R.object(api, 'tone', i); if (isEmpty(d)) throw new Error(`Tone ${numberOf('tone', i)} is empty.`); const words = wordsOf(d), name = nameOf('tone', d) || `tone ${numberOf('tone', i)}`;
    if (!await api.confirm('Save as WAV', `"${name}" has ${wordsText(words)} words and takes ${timeText(words, READ)}.`, 'Read')) return; keep(api.g, 'tone', i, d); api.setData(d);
    const got = await transfer(api, `Reading "${name}"`, 'read', words, (io, say) => readWords(io, dev(api), waveAt(d), words, { silent: R.silent(api), say })); if (!got) return; const values = toUnsigned(got);
    const file = safeFileName(name); (api.save ?? downloadBlob)(zipBytes(sampleFiles(values, d, { model, name: file })), `${file}.zip`, 'application/zip');
    show(api, isSub(d) ? sourceOf(d) : i, d, values); api.refresh?.(); api.toast(`Saved "${name}" as WAV in a ZIP file. Keep ${file}.json with the WAV file: it makes the same tone again.`, 'good', 10000);
  }

  async function load(api) {
    const files = await (api.pick ?? pickFiles)(PICK, true); if (!files.length) return; const picked = []; for (const f of files) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    const i = cur.tone, block = blockOf('tone', i), tones = await recordsOf(api), was = tones[i], full = !isEmpty(was); if (full && isSub(was)) throw new Error(`Tone ${numberOf('tone', i)} is a sub tone. Select an empty tone, or ${labelled(api.ctx, 'tone', sourceOf(was))}, whose sample it plays.`);
    const others = tones.map((t, k) => (k === i || (isSub(t) && sourceOf(t) === i) ? new Uint8Array(TONE) : t)), most = Math.max(full ? segsOf(was) : 0, mostFree(others, block)); if (!most) throw new Error(`${where(block)} has no free wave memory. Delete a tone on the unit${BLOCKS.length > 1 ? ', or select a tone of the other block' : ''}. Nothing was changed.`);
    const r = await openOne(picked, { readSide, mine: () => true, words: SEGMENTS * SEGMENT }), not = r.ignored.length ? ` Not used: ${r.ignored.join(', ')}.` : ''; let values, d, text;
    if (r.values) { values = new Uint16Array(r.side.total).fill(MID); values.set(r.values); d = Uint8Array.from(r.side.settings); if (r.side.model !== model) d = U.adopt?.(d, r.side.model) ?? d; d[9] = i; d[0x0a] = 0; text = r.changed ? 'The changed sample, with the settings it was saved with.' : 'The same sample as the one that was saved, with its settings.'; } else {
      const x = await askNew(api, r, { model, words: most * SEGMENT - TAIL, rates: RATES.map((hz) => ({ hz, text: (w) => timeText(w, SEND) })), bits: 12 }); if (!x) return; const note = r.sound.loop?.note, loop = x.loop && x.loop.end > x.loop.start + 1 ? x.loop : null;
      d = toneOf(r.name, i, { values: x.values, rate: x.rate.hz, loop, key: note >= 12 && note <= KEYTOP ? note : null }, full ? was : null); values = withTail(x.values, loop); if (Math.ceil(values.length / SEGMENT) > d[0x0f]) values = values.subarray(0, d[0x0f] * SEGMENT); text = x.text;
    }
    const segs = segsOf(d); if (segs > most) throw new Error(`The sample needs ${segs} segments in one piece. ${where(block)} has ${most}. Nothing was changed.`);
    const at = full && segsOf(was) >= segs ? { bank: was[0x0d], top: was[0x0e] } : freePlace(others, block, segs); d[0x0d] = at.bank; d[0x0e] = at.top; const subs = full ? tones.map((t, k) => [t, k]).filter(([t, k]) => k !== i && !isEmpty(t) && isSub(t) && sourceOf(t) === i) : [], name = nameOf('tone', d) || 'sample';
    const go = await api.form('Send sample', [{ key: 'check', label: 'Check', type: 'select', value: 'no', options: [{ value: 'no', label: 'Its settings only' }, { value: 'yes', label: 'Read the sample back too' }] }], 'Send', `"${name}" goes into tone ${numberOf('tone', i)}${full ? ` and replaces "${nameOf('tone', was)}"${subs.length ? `, also in its ${subs.length} sub tone${subs.length > 1 ? 's' : ''}` : ''}` : ''}. ${wordsText(values.length)} words take ${timeText(values.length, SEND)}.`); if (!go) return;
    const words = toUnit(values), start = waveAt(d), done = await transfer(api, `Sending "${name}"`, 'send', words.length, async (io, say) => { await writeWords(io, dev(api), start, words, { silent: R.silent(api), say }); return true; }); if (!done) return;
    const writes = [[i, d], ...subs.map(([t, k]) => { const o = Uint8Array.from(t); o[0x0b] = d[0x0b]; o.set(d.subarray(0x0d, 0x10), 0x0d); if (wordsOf(t) !== wordsOf(d) || !r.changed) for (const p of ['start', 'end', 'loop']) putPoint(o, p, w24(d, POINTS[p])); return [k, o]; })];
    let good = true; for (const [k, o] of writes) { await send(api, objectMsgs(dev(api), 'tone', k, o)); good &&= U.same(await R.object(api, 'tone', k), o); named(api, k, o); } let whole = true;
    if (go.check === 'yes') { const back = await transfer(api, `Checking "${name}"`, 'read', words.length, (io, say) => readWords(io, dev(api), start, words.length, { silent: R.silent(api), say })); if (!back) return; whole = back.every((v, k) => v === words[k]); }
    cur.tone = i; keep(api.g, 'tone', i, d); const all = new Uint16Array(wordsOf(d)).fill(MID); all.set(values); show(api, i, d, all); api.setData(d); api.refresh?.();
    api.toast(!whole ? 'The sample was read back different. Send it again.' : good ? `"${name}" is tone ${numberOf('tone', i)} of the ${model}. ${text}${not} Save it to disk on the unit to keep it.` : `The sample is on the ${model}, but some settings are not as sent. Look at them here.`, good && whole ? 'good' : 'warn', 12000);
  }

  /** A tone that plays the sample of another, as "Sub Tone" on the unit does. */
  async function sub(api) {
    const i = cur.tone, tones = await recordsOf(api), was = tones[i], from = tones.map((t, k) => k).filter((k) => k !== i && blockOf('tone', k) === blockOf('tone', i) && !isEmpty(tones[k]) && !isSub(tones[k])); tones.forEach((t, k) => named(api, k, t));
    if (!isEmpty(was) && !isSub(was)) throw new Error(`Tone ${numberOf('tone', i)} has a sample of its own. Select an empty tone.`); if (!from.length) throw new Error(`${where(blockOf('tone', i))} has no sample yet.`);
    const f = await api.form('Make sub tone', [{ key: 'from', label: 'Sample of', type: 'select', value: String(from[0]), options: from.map((k) => ({ value: String(k), label: `${numberOf('tone', k)}: ${nameOf('tone', tones[k])}` })) }], 'Make', `Tone ${numberOf('tone', i)} gets the settings of that tone and plays its sample. It takes no wave memory.`); if (!f) return;
    const k = Number(f.from), d = Uint8Array.from(tones[k]); d[9] = k; d[0x0a] = 1; putName('tone', d, nameOf('tone', isEmpty(was) || !nameOf('tone', was) ? tones[k] : was)); await send(api, objectMsgs(dev(api), 'tone', i, d)); const now = await R.object(api, 'tone', i); if (!U.same(now, d)) throw new Error(`The ${model} did not take the sub tone. Try again.`);
    keep(api.g, 'tone', i, d); named(api, i, d); api.setData(d); api.refresh?.(); api.toast(`Tone ${numberOf('tone', i)} is a sub tone of ${numberOf('tone', k)}.`, 'good');
  }
  return [
    { label: 'Save as WAV…', title: 'The sample of this tone as a WAV file, with a file of its settings', run: save }, { label: 'Import WAV…', title: 'A WAV or AIFF file, or a ZIP file of Save as WAV, becomes the sample of this tone', run: load },
    { label: 'Make sub tone…', title: 'This tone plays the sample of another tone with its own settings', run: sub },
  ];
}
return { trimmed, sampleFiles, readSide, withTail, toneOf, readWords, writeWords, sampleActions };
}
export const { trimmed, sampleFiles, readSide, withTail, toneOf, readWords, writeWords, sampleActions } = makeWav(S550);
