// Samples of a unit as WAV files that go back to the unit's own format (no DOM). A unit's sample values of `bits` bits
// stand in the upper bits of a 16-bit WAV file, at the unit's rate, with its loop as the file's loop (`smpl`). What a WAV
// file cannot hold is in a small JSON file beside it, written and read by the device's own module (the MidiDisk of the
// SP-12: emu-mididisk-wav.js; Akai's first samplers: akai-wav.js). Values are unsigned; the middle one is silence.
//
//   wavOf(values, rate, loop, bits)     -> the WAV file
//   exactValues(bytes, rate, bits)      -> the values of such a file, or null when it has another form
//   readSound(bytes)                    -> readAudio() of any WAV / AIFF file with its loop; throws a text for the user
//   toValues(sound, { rate, bits, how, say })  -> the sound as a unit's values: { samples, loop, lowered } (null: say() stopped it)
//   openFiles(picked, readSide)         -> { audio, sides, ignored }: picked files, ZIP files opened
//   openOne(picked, { ... })            -> the one sound in them: a unit's own values again, or a new sound
//   ratesFor(sound, { ... })            -> the rates at which a new sound fits; askNew(api, ...) asks and converts it
//   checkOf(values), toB64, fromB64     for the JSON file

import { writeWav, parseWav, aiffToWav } from '../wav.js';
import { isZip, readZip } from '../disk/zip.js';
import { BytesSource } from '../disk/source.js';
import { AUDIO_FILE, probe, readAudio, formatText } from './file.js';
import { mono, resample, peak, normalize, toDb } from './edit.js';

export const PICK = '.wav,.wave,.aif,.aiff,.aifc,.zip,.json'; // for pickFiles()
const bufferOf = (bytes) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

export const toB64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x6000) s += String.fromCharCode(...bytes.subarray(i, i + 0x6000)); return btoa(s); };
export function fromB64(text) {
  let s;
  try { s = atob(String(text || '')); } catch { throw new Error('The settings file is damaged.'); }
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
/** A short sum of 16-bit values: whether a WAV file still holds the samples it was made with. */
export function checkOf(values) {
  let h = 0x811c9dc5;
  for (let i = 0; i < values.length; i++) { h ^= values[i] & 0xff; h = Math.imul(h, 0x01000193); h ^= values[i] >> 8; h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function wavOf(values, rate, loop = null, bits = 12) {
  const pcm = new Int16Array(values.length), mid = 2 ** (bits - 1), up = 16 - bits;
  for (let i = 0; i < values.length; i++) pcm[i] = (values[i] - mid) << up;
  return new Uint8Array(writeWav([pcm], rate, loop));
}
const quantize = (x, bits) => {
  const mid = 2 ** (bits - 1), top = 2 * mid - 1, out = new Uint16Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = Math.max(0, Math.min(top, Math.round(x[i] * mid) + mid));
  return out;
};
export function exactValues(bytes, rate, bits = 12) {
  let w;
  try { w = parseWav(bufferOf(bytes)); } catch { return null; }
  return w.sampleRate === rate && w.channels.length === 1 ? quantize(w.channels[0], bits) : null;
}

export async function readSound(bytes) {
  const info = await probe(new Blob([bytes]));
  if (info.problem) throw new Error(/[.]$/.test(info.problem) ? info.problem : `${info.problem}.`);
  const sound = readAudio(bytes);
  if (!sound.frames || !sound.channels.length) throw new Error('There is no sound in the file.');
  let loop = null;
  try { const l = parseWav(bufferOf(info.kind === 'aiff' ? aiffToWav(bytes) : bytes)).loop; if (l && l.end > l.start && l.start < sound.frames) loop = l; } catch { /* no loop */ }
  return { ...sound, loop };
}

/** how: 'mix', 'left' or 'right' for a sound of several channels. lowered: the dB the level had to come down, 0 for none. */
export async function toValues(sound, { rate, bits = 12, how = 'mix', say = () => true }) {
  let ch = mono(sound.channels, how);
  ch = await resample(ch, sound.rate, rate, say);
  if (!ch) return null;
  const top = peak(ch), lowered = top > 1 ? toDb(top) : 0;
  if (lowered) ch = normalize(ch, 0);
  const samples = quantize(ch[0], bits), at = (x) => Math.round((x * rate) / sound.rate), l = sound.loop;
  return { samples, lowered, loop: l ? { ...l, start: at(l.start), end: Math.min(samples.length, at(l.end + 1)) - 1 } : null };
}

const baseName = (path) => String(path).replace(/^.*[\\/]/, '');
/** picked: [{ name, bytes }]. readSide(bytes) -> the device's JSON file as an object, or null when it is something else. paths: names keep their folders. */
export async function openFiles(picked, readSide, paths = false) {
  const files = [], sides = [], audio = [], ignored = [], nameOf = paths ? String : baseName;
  for (const f of picked) {
    if (!isZip(f.bytes)) { files.push({ name: nameOf(f.name), bytes: f.bytes }); continue; }
    const zip = await readZip(new BytesSource(f.bytes, f.name));
    for (const e of zip.entries) if (!e.dir && !e.encrypted) files.push({ name: nameOf(e.name), bytes: await zip.read(e) });
  }
  for (const f of files) {
    if (/\.json$/i.test(f.name)) { const side = readSide(f.bytes); if (side) sides.push(side); else ignored.push(f.name); } else if (AUDIO_FILE.test(f.name)) audio.push(f); else ignored.push(f.name);
  }
  return { audio, sides, ignored };
}

/**
 * The one sound in picked files. mine(side): is this JSON file from this kind of unit? Its fields used here: file, rate, words, check.
 * -> { name, ignored } and either { values, side, changed } (the WAV file with its JSON file; changed: other samples in a file
 * of the same name and length) or { sound, apart } (readSound() of any other; apart: a JSON file was there and does not fit).
 */
export async function openOne(picked, { readSide, mine, words, bits = 12 }) {
  const { audio, sides, ignored } = await openFiles(picked, readSide);
  if (!audio.length) throw new Error('No WAV or AIFF file was selected.');
  if (audio.length > 1) throw new Error(`Select one sound. ${audio.length} were selected.`);
  const [f] = audio, out = { name: f.name.replace(/\.[^.]*$/, ''), ignored };
  for (const side of sides.filter(mine)) {
    const values = side.words <= words && exactValues(f.bytes, side.rate, bits);
    if (!values || values.length !== side.words) continue;
    const same = checkOf(values) === side.check;
    if (same || String(side.file).toLowerCase() === f.name.toLowerCase()) return { ...out, values, side, changed: !same };
  }
  return { ...out, sound: await readSound(f.bytes), apart: sides.length > 0 };
}

export const wordsText = (n) => n.toLocaleString('en');
export const khz = (hz) => `${(hz / 1000).toFixed(1)} kHz`;
const secs = (s) => `${s.toFixed(2)} s`;
/**
 * The rates a sound can have on the unit: the nearest at or above its own first, then the lower ones, those it fits in.
 * rates: [{ hz, ... }]. -> { list, first: what the list would begin with }. Throws a text when it fits at none.
 */
export function ratesFor(sound, { rates, words, model }) {
  const all = [...rates].sort((a, b) => b.hz - a.hz), above = all.filter((r) => r.hz >= sound.rate).at(-1) ?? all[0];
  const count = (r) => Math.max(1, Math.round((sound.frames * r.hz) / sound.rate));
  const usable = all.filter((r) => r.hz <= above.hz), list = usable.map((r) => ({ ...r, words: count(r) })).filter((r) => r.words <= words);
  if (!list.length) { const low = all.at(-1); throw new Error(`The sound is ${secs(sound.frames / sound.rate)} long. The ${model} holds ${secs(Math.floor((words * 100) / low.hz) / 100)} at most, at its lowest rate (${khz(low.hz)}). Nothing was changed.`); }
  return { list, first: above };
}
/**
 * Asks for the rate and the channel of a new sound (r: from openOne), and makes the unit's values of it. unit: { model, words: the
 * most it takes, rates: [{ hz, text?: a text or (words) => text }], bits }. -> null (stopped) or { values, rate: the entry of rates,
 * loop, text: what was done }.
 */
export async function askNew(api, r, unit) {
  const { sound } = r, { list, first } = ratesFor(sound, unit), stereo = sound.channels.length === 2, bits = unit.bits ?? 12;
  const more = (x) => { const t = typeof x.text === 'function' ? x.text(x.words) : x.text; return t ? `, ${t}` : ''; };
  const note = [`The file: ${formatText(sound)}, ${secs(sound.frames / sound.rate)}. The ${unit.model} takes one channel of ${bits} bits, ${wordsText(unit.words)} words at most.`];
  if (list[0].hz !== first.hz) note.push(`At ${khz(first.hz)} the sound is too long: ${secs(unit.words / first.hz)} fit.`);
  if (sound.channels.length > 2) note.push(`Its ${sound.channels.length} channels are mixed to one.`);
  if (r.apart) note.push('The settings file does not belong to this sound and is not used.');
  const form = await api.form(`Import ${r.name}`, [
    { key: 'rate', label: 'Sampling rate', type: 'select', value: '0', options: list.map((x, i) => ({ value: String(i), label: `${khz(x.hz)}${x.hz === sound.rate ? ' (as the file)' : ''}: ${wordsText(x.words)} words${more(x)}` })) },
    ...(stereo ? [{ key: 'how', label: 'Channel', type: 'select', value: 'mix', options: [{ value: 'mix', label: 'Both, mixed' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }] }] : []),
  ], 'Import', note.join(' '));
  if (!form) return null;
  const rate = list[Number(form.rate) || 0], how = form.how || 'mix';
  let v;
  try { v = await toValues(sound, { rate: rate.hz, bits, how, say: (x) => { api.g.setBusy?.(1, `Converting the sound: ${Math.round(100 * x)}%`); return true; } }); } finally { api.g.setBusy?.(0); }
  const done = [rate.hz === sound.rate ? khz(rate.hz) : `${khz(sound.rate)} changed to ${khz(rate.hz)}`, `${bits} bits`];
  if (sound.channels.length > 1) done.push(stereo && how !== 'mix' ? `${how} channel only` : `${sound.channels.length} channels mixed to one`);
  if (v.lowered) done.push(`level lowered by ${Math.max(0.1, v.lowered).toFixed(1)} dB`);
  return { values: v.samples, rate, loop: v.loop, text: `${wordsText(v.samples.length)} words: ${done.join(', ')}.` };
}
