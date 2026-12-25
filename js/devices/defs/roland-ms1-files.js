// The sounds of a Roland MS-1 as WAV files, and its memory or card made from them again (no DOM). What a WAV file cannot hold is in
// ms1.json: with the unchanged WAV files it gives the same bytes. The sequences go to and from MIDI files. docs/devices/samples-as-wav.md
import { openFiles, readSound, checkOf, toB64, fromB64 } from '../../core/sample/keep.js';
import { resample, peak, normalize, toDb, mono } from '../../core/sample/edit.js';
import { writeWav, parseWav } from '../../core/wav.js';
import { sysexMessages, smfNotes, writeSmf } from '../../core/midi/smf.js';
import * as D from './roland-ms1-data.js';
import * as W from './roland-ms1-wave.js';

export const SIDECAR = 'ms1.json', FORMAT = 'roland-ms1';
const { range } = D, pipe = async (b, stream) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(stream)).arrayBuffer());

/** An opened memory or card: { kind, name, parts: [{ key, part }], card?, memory?, rate: { grade, pitch } (what the banks of a card are played at) }. */
export function openImage(bytes, name = '') {
  if (D.isMemory(bytes)) return memoryImage(Uint8Array.from(bytes), name);
  if (bytes[0] === 0xf0 || String.fromCharCode(...bytes.subarray(0, 4)) === 'MThd') { const r = D.memoryOf(sysexMessages(bytes)); if (!r) throw new Error('There is no bulk dump of the MS-1 in this file.'); if (r.got !== D.MEMORY || !D.isMemory(r.memory)) throw new Error(`The bulk dump is not complete: ${Math.floor((100 * r.got) / D.MEMORY)} % of it is there.`); return memoryImage(r.memory, name); }
  return cardImage(D.openCard(bytes), name);
}
export const memoryImage = (memory, name = 'Memory') => ({ kind: 'memory', name, memory, parts: [{ key: 'memory', label: 'Banks A and B', part: D.memoryPart(memory), memory }] });
export function cardImage(card, name = 'Card') {
  const parts = [{ key: 'card', label: 'Card, banks C to E', part: card.bank }], bufs = range(card.bufs, (i) => i).filter((i) => D.bufOf(card, i)).map((i) => ({ key: `buf${i + 1}`, label: `BUF ${i + 1}`, memory: D.bufOf(card, i), part: D.memoryPart(D.bufOf(card, i)) })), one = bufs[0]?.memory;
  return { kind: 'card', name, card, parts: [...parts, ...bufs], rate: { grade: one ? one[0x13] & 3 : 2, pitch: one ? one[0x14] : 0x40 } };
}
export const bytesOf = (img) => (img.kind === 'memory' ? Uint8Array.from(img.memory) : D.cardImage(img.card));
export const rateOf = (img, p) => (p.part.kind === 'card' ? D.rateOf(img.rate.grade, img.rate.pitch) : p.part.rate);
/** The loop of a pad as a WAV file has it. */
export const loopOf = (pad) => (pad.loop ? { start: pad.loop === 2 ? pad.loopAt : pad.start, end: pad.end - 1 } : null);
const sameLoop = (a, b) => (!a && !b) || (a && b && a.start === b.start && a.end === b.end);
const joined = (channels) => { const n = channels[0].length, o = new Uint16Array(n * channels.length); channels.forEach((c, i) => { for (let k = 0; k < n; k++) o[i * n + k] = c[k] & 0xffff; }); return o; };
export const wavOfPad = (part, pad, rate) => new Uint8Array(writeWav(W.decode(part.read(part.list()[pad.sample]), pad.stereo), rate, loopOf(pad)));

/** The WAV files, one for each sample, and ms1.json: [{ name, bytes }]. */
export async function toFiles(img) {
  const files = [], sounds = [];
  for (const p of img.parts) {
    const pads = D.padsOf(p.part).filter(Boolean), rate = rateOf(img, p);
    for (const s of p.part.list()) { const pad = pads.find((x) => x.sample === s.i); if (!pad) continue; const file = `${p.key === 'memory' ? '' : `${p.key === 'card' ? 'Card' : p.label} `}${pad.name}.wav`; files.push({ name: file, bytes: wavOfPad(p.part, pad, rate) }); sounds.push({ file, part: p.key, sample: s.i, rate, check: checkOf(joined(W.decode(p.part.read(s), pad.stereo))) }); }
  }
  const image = toB64(await pipe(bytesOf(img), new CompressionStream('gzip')));
  files.push({ name: SIDECAR, bytes: new TextEncoder().encode(JSON.stringify({ format: FORMAT, version: 1, about: 'Memory or card of a Roland MS-1. Keep this file with the WAV files: together they make the same memory or card again.', name: img.name, rate: img.rate, sounds, image })) }); return files;
}
export function readSide(bytes) { let j; try { j = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; } if (j?.format !== FORMAT) return null; if (j.version !== 1) throw new Error(`${SIDECAR} was made by a newer version of this program.`); return j; }

/** Any sound in the unit's format: { bytes, stereo, length, loop, text } at `rate`; null: stopped. stereo: true, false, or null (as the file). */
export async function toSound(file, rate, stereo = null, say = () => true) {
  const s = await readSound(file), done = [], two = stereo ?? s.channels.length > 1; let ch = two ? [s.channels[0], s.channels[1] ?? s.channels[0]] : mono(s.channels, 'mix');
  if (s.channels.length > ch.length) done.push(`${s.channels.length} channels mixed to one`); ch = await resample(ch, s.rate, rate, say); if (!ch) return null; if (s.rate !== rate) done.push(`${s.rate} Hz changed to ${rate}`);
  const top = peak(ch); if (top > 1) { ch = normalize(ch, 0); done.push(`level lowered by ${Math.max(0.1, toDb(top)).toFixed(1)} dB`); }
  const x = ch.map((c) => Int16Array.from(c, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768))))), at = (v) => Math.round((v * rate) / s.rate), bytes = W.encode(x);
  return { bytes, stereo: two, length: (bytes.length / (two ? 2 : 1)) * 2, loop: s.loop ? { start: at(s.loop.start), end: at(s.loop.end + 1) } : null, text: done.join(', ') };
}
/** Puts sounds on the empty pads of a part from pad `from` on: the texts of what was made. */
export async function addFiles(img, p, audio, from = 0, say) {
  const made = [], rate = rateOf(img, p), sorted = [...audio].sort((x, y) => x.name.localeCompare(y.name, 'en', { numeric: true })), empty = D.padsOf(p.part).map((x, i) => (x ? -1 : i)).filter((i) => i >= from);
  if (sorted.length > empty.length) throw new Error(`${sorted.length} files were selected, but only ${empty.length} pads are empty${from ? ` from ${D.PADS[p.part.first + from]} on` : ''}.`);
  for (const [k, f] of sorted.entries()) { const v = await toSound(f.bytes, rate, null, say); if (!v) return null; const pad = D.addSound(p.part, empty[k], v.bytes, v); made.push(`${pad.name}: ${f.name}${v.text ? `, ${v.text}` : ''}`); }
  return made;
}

/** Picked WAV, AIFF, ZIP and JSON files with their ms1.json: { img, changed, ignored }; without it: { audio, ignored }. null: stopped. */
export async function fromFiles(picked, say = () => true) {
  const { audio, sides, ignored } = await openFiles(picked, readSide); if (sides.length > 1) throw new Error(`Select the files of one memory or card. ${sides.length} files ${SIDECAR} were selected.`); if (!sides.length) { if (!audio.length) throw new Error('No WAV or AIFF file was selected.'); return { audio, ignored }; }
  const [side] = sides, key = (t) => t.toLowerCase(), changed = [], took = new Set(); let img; try { img = openImage(await pipe(fromB64(side.image), new DecompressionStream('gzip')), side.name); } catch { throw new Error(`${SIDECAR} is damaged.`); } if (img.rate && side.rate) img.rate = side.rate;
  const missing = side.sounds.filter((s) => !audio.some((a) => key(a.name) === key(s.file))); if (missing.length) throw new Error(`${missing.length === 1 ? 'A WAV file is' : `${missing.length} WAV files are`} missing: ${missing.slice(0, 3).map((s) => s.file).join(', ')}${missing.length > 3 ? ' ...' : ''}.`);
  for (const [k, m] of side.sounds.entries()) {
    if (!say(k / side.sounds.length)) return null; const file = audio.find((a) => key(a.name) === key(m.file)), p = img.parts.find((x) => x.key === m.part), pads = p ? D.padsOf(p.part).filter((x) => x?.sample === m.sample) : []; if (!pads.length) throw new Error(`${SIDECAR} is damaged.`); took.add(file);
    let w = null; try { w = parseWav(file.bytes.buffer.slice(file.bytes.byteOffset, file.bytes.byteOffset + file.bytes.byteLength)); } catch { /* another kind of file */ }
    const [pad] = pads, was = loopOf(pad), exact = w && w.sampleRate === m.rate && w.channels.length === (pad.stereo ? 2 : 1) ? w.channels.map((c) => Int16Array.from(c, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768))))) : null, same = exact && exact[0].length === pad.length && checkOf(joined(exact)) === m.check, loop = w?.loop && w.loop.end > w.loop.start ? { start: w.loop.start, end: w.loop.end } : null;
    if (same && sameLoop(was, loop)) continue; let text = [same ? 'other loop' : 'other sound'], l = loop && { start: loop.start, end: loop.end + 1 }, points = !sameLoop(was, loop);
    if (!same) {
      const v = await toSound(file.bytes, m.rate, pad.stereo, (x) => say((k + x) / side.sounds.length)); if (!v) return null; l = v.loop; if (v.text) text.push(v.text); if (v.length !== pad.length) points = true; D.replaceSound(p.part, m.sample, v.bytes);
      if (points) for (const x of pads) D.putPad(p.part, x.i, { start: 0, loopAt: 0, end: v.length });
    }
    if (points) { if (was && !l) text.push('no loop in the file'); for (const x of pads) D.putPad(p.part, x.i, l ? { loop: 2, start: Math.min(D.padOf(p.part, x.i).start, l.start), loopAt: l.start, end: l.end } : { loop: 0 }); } changed.push(`${m.file}: ${text.join(', ')}`);
  }
  return { img, changed, ignored: [...ignored, ...audio.filter((a) => !took.has(a)).map((a) => a.name)] };
}

// ------------------------------------------------------------------ sequences as MIDI files
/** One step of a sequence, in ms: not found in the OS (its clock is set in the part that the update does not hold), so the page asks for the length. */
export const STEP = 4;
export function sequenceFile(memory, seq, ms = STEP) {
  const ppq = 480, at = (t) => Math.round((t * ms * ppq) / 500); // 120 BPM
  return writeSmf({ ppq, tempo: 500000, tracks: [{ name: seq.name, end: at(seq.ticks), events: seq.events.map((e) => { const n = D.noteOfPad(memory, e.pad), note = n < 0 ? 36 + e.pad : n; return { tick: at(e.time), bytes: e.velocity ? [0x90, note, e.velocity] : [0x80, note, 64] }; }) }] });
}
/** The notes of a MIDI file as events; notes without a pad are left out: { events, left }. */
export function sequenceFrom(memory, bytes, ms = STEP) {
  const map = memory.subarray(0x2d0, 0x350), all = smfNotes(bytes); let left = 0; const events = [];
  for (const n of all) { const pad = map[n.note]; if (pad > 39) { if (n.on) left++; continue; } events.push({ time: Math.round((n.time * 1000) / ms), pad, velocity: n.on ? n.velocity : 0 }); } if (!events.length) throw new Error('No note in this file plays a pad.'); return { events, left };
}
