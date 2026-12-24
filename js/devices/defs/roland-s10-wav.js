// The samples of a Roland S-10 / MKS-100 as WAV files and back. "Save as WAV" makes a ZIP file: a WAV file for each sample
// (12 bits in the upper bits of 16, the loop as the file's loop) and a JSON file with the rest of its dump. With all of
// them, "Import WAV" gives the same bytes again. Any other WAV or AIFF file becomes a new sample. Nothing is cut.
//
// The JSON file: { format, version, model, files: [{ file, rate, words, check }], bits, head (the dump without its words) }.
import { wavOf, exactValues, openFiles, readSound, askNew, checkOf, toB64, fromB64, PICK } from '../../core/sample/keep.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { pickFiles, downloadBlob, safeFileName } from '../../core/ui/dom.js';

export const FORMAT = 'roland-s10-sample';
/** parts: [{ label, values, rate, loop }]; head: the bytes of the sample object before its words. */
export function sampleFiles({ model, name, head, parts }) {
  const files = parts.map((p) => ({ file: `${name}${parts.length > 1 ? ` ${p.label}` : ''}.wav`, rate: p.rate, words: p.values.length, check: checkOf(p.values) }));
  const side = { format: FORMAT, version: 1, about: `A sample of a Roland ${model}. Keep this file with the WAV file: with it the WAV file makes the same sample again.`, model, bits: 12, files, head: toB64(head) };
  return [...parts.map((p, i) => ({ name: files[i].file, bytes: wavOf(p.values, p.rate, p.loop) })), { name: `${name}.json`, bytes: new TextEncoder().encode(`${JSON.stringify(side, null, 1)}\n`) }];
}
export function readSide(bytes) {
  let s;
  try { s = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
  if (s?.format !== FORMAT) return null;
  if (!(s.version <= 1) || !Array.isArray(s.files) || !s.files.length || s.files.length > 4 || s.files.some((f) => !(f?.words > 0) || !(f.rate > 0) || typeof f.file !== 'string')) throw new Error('The settings file is from a newer version of the app, or is damaged.');
  return s;
}
export function saveSamples(api, opts) {
  const name = safeFileName(opts.name);
  (api.save ?? downloadBlob)(zipBytes(sampleFiles({ ...opts, name })), `${name}.zip`, 'application/zip');
  api.toast(`Saved as WAV in a ZIP file. Keep ${name}.json with the WAV file${opts.parts.length > 1 ? 's' : ''}: it makes the same sample again.`, 'good', 8000);
}
/** -> null (stopped), { head, parts: [values], name, text } or { values, rate, loop, name, text }. */
export async function importSamples(api, unit) {
  const files = await (api.pick ?? pickFiles)(PICK, true); if (!files.length) return null;
  const picked = []; for (const f of files) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  const { audio, sides, ignored } = await openFiles(picked, readSide), not = ignored.length ? ` Not used: ${ignored.join(', ')}.` : '';
  if (!audio.length) throw new Error('No WAV or AIFF file was selected.');
  for (const s of sides) {
    if (s.files.length !== audio.length) continue;
    const parts = s.files.map((f) => { const l = audio.length === 1 ? audio : audio.filter((a) => a.name.toLowerCase() === f.file.toLowerCase()); const v = l[0] && exactValues(l[0].bytes, f.rate, 12); return v?.length === f.words ? v : null; });
    if (parts.some((v) => !v)) continue;
    const same = parts.every((v, i) => checkOf(v) === s.files[i].check);
    if (!same && audio.length === 1 && audio[0].name.toLowerCase() !== s.files[0].file.toLowerCase()) continue;
    return { head: fromB64(s.head), parts, name: audio[0].name.replace(/\.[^.]*$/, ''), text: `${same ? 'The same sample as the one that was saved, with its settings.' : 'The changed sample, with the settings it was saved with.'}${not}` };
  }
  if (audio.length > 1) throw new Error(`Select one sound, or all files of one Save as WAV. ${audio.length} sounds were selected.`);
  const name = audio[0].name.replace(/\.[^.]*$/, ''), r = { name, sound: await readSound(audio[0].bytes), apart: sides.length > 0 }, n = await askNew(api, r, unit);
  return n && { values: n.values, rate: n.rate, loop: n.loop, name, text: `${n.text}${not}` };
}
