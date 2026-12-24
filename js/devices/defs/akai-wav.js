// The samples of Akai's first samplers (S612, S700, X7000) as WAV files and back: what akai-s612.js and
// akai-s700-common.js share. "Save as WAV" makes a ZIP file with two files: the sample (12 bits in the upper bits of 16, the
// loop as the file's loop) and a JSON file with what a WAV file cannot hold. With both, "Import WAV" gives the same bytes
// for the unit again. Any other WAV or AIFF file becomes a new sample: one channel, 12 bits, one of the unit's rates. A
// sound that is too long is refused; nothing is cut.
//
// The JSON file: { format, version, family, model, file, rate, bits, words, check (a sum of the values), low? (bits below
// the 12, when the unit's bytes had any), keep: the device's own part }.
import { wavOf, openOne, askNew, checkOf, toB64, fromB64, PICK } from '../../core/sample/keep.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { pickFiles, downloadBlob, safeFileName } from '../../core/ui/dom.js';
import { wordAt, putWord } from './akai-sampler-common.js';

export const FORMAT = 'akai-sample';
const LOW = 3; // the two bits of a word's first byte that hold no sample bits
export { wordsText, ratesFor } from '../../core/sample/keep.js';

/** The two files of a sample. d: the words as the unit sends them (2 bytes each); keep: the device's own part of the JSON file. */
export function sampleFiles(d, { family, model, name, rate, loop = null, keep = {} }) {
  const n = d.length >> 1, values = Uint16Array.from({ length: n }, (_, i) => wordAt(d, i));
  const side = { format: FORMAT, version: 1, about: `A sample of an Akai ${model}. Keep this file with the WAV file: with it the WAV file makes the same sample again.`, family, model, file: `${name}.wav`, rate, bits: 12, words: n, check: checkOf(values), keep };
  if (d.some((v, i) => !(i & 1) && v & LOW)) side.low = toB64(Uint8Array.from({ length: n }, (_, i) => d[2 * i] & LOW));
  return [{ name: side.file, bytes: wavOf(values, rate, loop) }, { name: `${name}.json`, bytes: new TextEncoder().encode(`${JSON.stringify(side, null, 1)}\n`) }];
}
export function readSide(bytes) {
  let s;
  try { s = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
  if (s?.format !== FORMAT) return null;
  if (!(s.version <= 1) || !(s.words > 0) || !(s.rate > 0) || typeof s.keep !== 'object' || !s.keep) throw new Error('The settings file is from a newer version of the app, or is damaged.');
  return s;
}
const toWords = (values) => { const d = new Uint8Array(2 * values.length); values.forEach((v, i) => putWord(d, i, v)); return d; };

/**
 * One sample from picked files ([{ name, bytes }]). -> { name, ignored } and either
 *   { d, keep, changed }   the WAV file with its JSON file: the words again; changed: other samples in a file of the same length
 *   { sound }              any other sound: readSound() of js/core/sample/keep.js. apart: a JSON file was there and does not fit
 */
export async function openSample(picked, { family, words }) {
  const { values, side, ...r } = await openOne(picked, { readSide, mine: (s) => s.family === family, words });
  if (!values) return r;
  const d = toWords(values);
  if (!r.changed && side.low) { const low = fromB64(side.low); if (low.length !== values.length) throw new Error('The settings file is damaged.'); low.forEach((x, i) => { d[2 * i] |= x & LOW; }); }
  return { ...r, d, keep: side.keep };
}

/** "Save as WAV". (api.save and api.pick take the place of the browser's files in tests.) */
export function saveSample(api, d, opts) {
  const name = safeFileName(opts.name);
  (api.save ?? downloadBlob)(zipBytes(sampleFiles(d, { ...opts, name })), `${name}.zip`, 'application/zip');
  api.toast(`Saved the sample as WAV in a ZIP file. Keep ${name}.json with the WAV file: it makes the same sample again.`, 'good', 8000);
}

/**
 * "Import WAV". unit: { family, model, words: the most a sample has, rates: [{ hz, text?, ... }] }. Asks for the rate and the
 * channel of a new sound. -> null (stopped), { d, keep, changed, name, text } or { d, rate: the entry of rates, loop, name, text };
 * text: what was done, for the message at the end.
 */
export async function importSample(api, unit) {
  const files = await (api.pick ?? pickFiles)(PICK, true);
  if (!files.length) return null;
  const picked = [];
  for (const f of files) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  const r = await openSample(picked, unit), not = r.ignored.length ? ` Not used: ${r.ignored.join(', ')}.` : '';
  if (r.d) return { ...r, text: `${r.changed ? 'The changed sample, with the settings it was saved with.' : 'The same sample as the one that was saved, with its settings.'}${not}` };
  const n = await askNew(api, r, unit);
  return n && { name: r.name, d: toWords(n.values), rate: n.rate, loop: n.loop, text: `${n.text}${not}` };
}
