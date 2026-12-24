// Groove Synthesis 3rd Wave files: programs (.pro), programs with their wavetables and samples (.pgdata), wavetables
// (.wt) and multisamples (.bin). Layouts read from the factory packs, docs/devices/waldorf-packs.md.
//
//   .pro     text: W3_PROG_n, the name, then a number a line. Which setting each is: devices/defs/groove-3rdwave-pro.js, which turns them into a
//            program of the 3rd Wave editor
//   .pgdata  W3_UNIPROG_1; u8 count, count x {u8 index, u8 type, u16 number}; a block for each {type, index, u8 has data}
//            and its wavetable (type 0 P, 1 U) or multisample (4 S); the name and the .pro's values as 32-bit words
//   .wt      text: UNAME or PNAME, the name, the values. P: 64 waves of 128, each sample followed by the step to the
//            next; U: 64 waves of 1024, then shorter copies for higher notes
//   .bin     W3_MSAMPLE_1 or _4: a multisample
// Sample: length, [rate], bits, name 32, start, end, loop start, loop end, root, low, high, loop, crossfade, type,
//         [pitch, rate, volume], 16-bit samples.

import { writeWav } from '../../wav.js';
import { categorize } from '../categories.js';
import { toBase64 } from '../format.js';
import { Output, nativeFile, wavetableEntry, latin } from './common.js';

const DEVICE = { id: 'groove-synthesis-3rd-wave', maker: 'Groove Synthesis', model: '3rd Wave', types: ['Synthesizer', 'Sampler'] };
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const LOOPS = ['off', 'while held', 'always'];
const pad = (n) => String(n).padStart(2, '0');

/** A wavetable number of a program: 'P05', 'U10', 'A2', 'S03'. */
export function waveName(n) {
  if (n >= 4000) return `S${pad(n - 4000)}`;
  if (n >= 2000) return `U${pad(n - 1993)}`;
  if (n >= 1000) return `P${pad(n - 1000 + 34)}`;
  if (n >= 41) return `A${pad(n - 41)}`;
  if (n >= 34) return `U${pad(n - 34)}`;
  return `P${pad(n)}`;
}

/** 64 frames from the values of a P (16384) or U (131072) wavetable. */
export function framesOf(values, user) {
  const [len, step] = user ? [1024, 1] : [128, 2];
  if (values.length < 64 * len * step) throw new Error('the wavetable is cut short');
  return Array.from({ length: 64 }, (_, f) => Float32Array.from({ length: len }, (_x, i) => values[(f * len + i) * step]));
}

/** {name, user, table} from the text of a .wt file. */
export function readWt(text) {
  const lines = String(text).split(/\r?\n/);
  if (!/^[UP]NAME\s*$/.test(lines[0] || '')) throw new Error('not a 3rd Wave wavetable');
  const user = lines[0][0] === 'U';
  const values = lines.slice(2).filter((l) => l.trim() && !/^\s*\/\//.test(l)).map((l) => parseFloat(l));
  if (values.some(Number.isNaN) || values.length !== (user ? 131072 : 16384)) throw new Error('not a 3rd Wave wavetable');
  const name = (lines[1] || '').trim();
  return { name, user, table: { name, frameLength: user ? 1024 : 128, frames: framesOf(values, user) } };
}

/** {version, name, values} from the text of a .pro file. */
export function readPro(text) {
  const lines = String(text).split(/\r?\n/);
  if (!/^W3_PROG_\d+\s*$/.test(lines[0] || '')) throw new Error('not a 3rd Wave program');
  const values = lines.slice(2).filter((l) => l.trim()).map((l) => parseFloat(l));
  if (values.length < 4 || values.some(Number.isNaN)) throw new Error('not a 3rd Wave program');
  return { version: Number(/\d+/.exec(lines[0].slice(8))[0]), name: (lines[1] || '').trim(), values };
}

/** The wavetable numbers of the four parts: [[osc 1, 2, 3] x 4]. The first value is the length of a part. */
export function partWaves(values) {
  const size = values[0];
  return [0, 1, 2, 3].map((p) => [0, 1, 2].map((o) => values[4 + p * size + o])).filter((w) => w.every(Number.isInteger));
}

function readSample(b, o, kind) {
  const v = view(b);
  const s = { length: v.getUint32(o, true) };
  o += 4;
  if (kind !== 1) { s.madeAt = v.getFloat32(o, true); o += 4; s.bits = [8, 12, 16][b[o]] ?? 16; o += 1; } else s.bits = 16;
  s.name = latin(b, o, 32).trim(); o += 32;
  [s.start, s.end, s.loopStart, s.loopEnd] = [0, 4, 8, 12].map((k) => v.getUint32(o + k, true)); o += 16;
  [s.root, s.low, s.high, s.loop] = b.subarray(o, o + 4); o += 4;
  s.crossfade = v.getUint32(o, true); o += 5; // and the crossfade's type
  if (kind !== 1) { s.pitch = v.getFloat32(o, true); s.rate = v.getFloat32(o + 4, true); o += 8; } else s.rate = 48000;
  if (kind === 5) { s.volume = v.getFloat32(o, true); o += 4; }
  if (!(s.rate > 1000 && s.rate < 400000) || o + 2 * s.length > b.length) throw new Error('the sample data is damaged or cut short');
  s.at = o;
  return { s, end: o + 2 * s.length };
}

/** A multisample file: {name, samples}. */
export function readMultisample(b) {
  const kind = Number(/^W3_MSAMPLE_(\d+)/.exec(latin(b, 0, 16))?.[1]);
  if (kind !== 1 && kind !== 4) throw new Error('not a 3rd Wave multisample');
  const name = latin(b, 17, 32).trim();
  const samples = [];
  let o = 49;
  for (let i = 0; i < b[16]; i++) { const r = readSample(b, o, kind); samples.push(r.s); o = r.end; }
  return { name, samples, end: o };
}

/** A program with its data: {name, waves: [{type, number, name?, at?, samples?}], words}. */
export function readPgdata(b) {
  if (!/^W3_UNIPROG_1$/.test(latin(b, 0, 16))) throw new Error('not a 3rd Wave program with its samples');
  const v = view(b);
  const n = b[16];
  let o = 17;
  const waves = Array.from({ length: n }, (_, i) => ({ index: b[o + 4 * i], type: b[o + 4 * i + 1], number: v.getUint16(o + 4 * i + 2, true) }));
  o += 4 * n;
  for (const w of waves) {
    if (b[o] !== w.type || b[o + 1] !== w.index) throw new Error('the program file is damaged');
    const has = b[o + 2];
    o += 3;
    if (!has) continue;
    if (w.type === 4) {
      const count = b[o];
      w.name = latin(b, o + 1, 32).trim();
      w.samples = [];
      o += 33;
      for (let i = 0; i < count; i++) { const r = readSample(b, o, 5); w.samples.push(r.s); o = r.end; }
    } else if (w.type < 2) {
      w.name = latin(b, o, 32).trim();
      w.at = o + 32;
      o = w.at + (w.type ? 524288 : 65536);
      if (o > b.length) throw new Error('the program file is cut short');
    } else throw new Error('the program file holds data of an unknown kind');
  }
  const name = latin(b, o, 32).trim();
  o += 32;
  if (o + 16 > b.length) throw new Error('the program file is cut short');
  return { name, waves, words: Array.from({ length: (b.length - o) >> 2 }, (_, i) => v.getInt32(o + 4 * i, true)) };
}

/** Store the samples of a multisample: refs, cuts (the audio's place in the file) and settings. */
async function storeSamples(out, b, name, list, file) {
  const refs = [];
  const cuts = [];
  const settings = {};
  for (const [i, s] of list.entries()) {
    const rate = Math.round(s.rate);
    const label = `${name}${list.length > 1 ? ` ${i + 1}` : ''}${s.name && s.name !== name ? ` ${s.name}` : ''}`;
    settings[`${i + 1}. ${s.name || name}`] = `root ${s.root}, keys ${s.low}-${s.high}, ${rate} Hz, ${s.bits}-bit, loop ${LOOPS[s.loop] ?? s.loop}`;
    if (!s.length) continue;
    const pcm = new Int16Array(b.slice(s.at, s.at + 2 * s.length).buffer);
    const loop = s.loop && s.loopEnd > s.loopStart ? { start: s.loopStart, end: Math.min(s.loopEnd, s.length - 1) } : null;
    const wav = new Uint8Array(writeWav([pcm], rate, loop));
    const ref = await out.sample(wav, { name: label, rate, channels: 1, frames: s.length, loop, rootKey: s.root, source: file });
    if (!refs.some((r) => r.id === ref.id)) refs.push({ ...ref, root: s.root });
    cuts.push({ at: s.at, len: 2 * s.length, sample: ref.id, from: 0 });
  }
  return { refs, cuts, settings };
}

/** The settings a program's values are known by. */
function programSettings(values, version, nameOf) {
  const osc = {};
  partWaves(values).forEach((w, p) => w.forEach((n, o) => { osc[`Part ${p + 1} oscillator ${o + 1}`] = nameOf(n); }));
  return { Wavetables: osc, File: { ...(version ? { Version: String(version) } : {}), Values: String(values.length) } };
}
const NOTE = 'Only the wavetables of the oscillators are named: this version of the file is not known. The whole file is kept.';
/** What the editor takes: the program's settings (native.bytes, beside the whole file) and the shared model. */
async function editorProgram(values, name, isWords, waveNames) {
  const { programOf, NOTES } = await import('../../../devices/defs/groove-3rdwave-pro.js');
  const r = programOf(values, name, isWords);
  if (!r) return { native: {}, notes: NOTE };
  const { programToCommon } = await import('../../../devices/defs/groove-3rdwave-translate.js');
  return { native: { object: 'program', bytes: toBase64(r.data) }, common: programToCommon(r.data, waveNames), notes: [...new Set(r.notes), NOTES].join(' ') };
}
const slotOf = (file) => { const m = /^(B\d+)(P\d+)/i.exec(file); return m ? { bank: m[1].toUpperCase(), slot: m[2].toUpperCase() } : {}; };
/** v1 banks are folders of 000.PRO..099.PRO. */
const folderSlot = (pack, file) => { const m = /^(\d{2,3})\.pro$/i.exec(file); const dir = pack.where.path.split('/').slice(-2, -1)[0]; return m ? { bank: dir || '', slot: m[1] } : {}; };

export async function importPro(bytes, file, pack, opts) {
  const p = readPro(latin(bytes, 0, bytes.length));
  const out = new Output(pack, opts);
  const { native, common, notes } = await editorProgram(p.values, p.name, false);
  out.add({
    name: p.name || file.replace(/\.[^.]+$/, ''), kind: 'program', device: DEVICE, category: categorize(p.name),
    source: { file, ...folderSlot(pack, file), ...slotOf(file) }, settings: programSettings(p.values, p.version, waveName), native: { ...(await nativeFile(bytes, file)), ...native }, common, notes,
  });
  return out.result(file, DEVICE.model);
}

export async function importPgdata(bytes, file, pack, opts) {
  const p = readPgdata(bytes);
  const out = new Output(pack, opts);
  const samples = [];
  const cuts = [];
  const links = [];
  const groups = {};
  const label = (w) => (w ? `${waveName(w.number)}${w.name ? ` ${w.name}` : ''}` : '?');
  for (const w of p.waves) {
    if (w.samples) {
      const r = await storeSamples(out, bytes, w.name || p.name, w.samples, file);
      for (const x of r.refs) if (!samples.some((s) => s.id === x.id)) samples.push(x);
      cuts.push(...r.cuts);
      groups[`${waveName(w.number)} ${w.name}`.trim()] = r.settings;
    } else if (w.at) {
      const v = view(bytes);
      const user = w.type === 1;
      const values = Float32Array.from({ length: user ? 65536 : 16384 }, (_, i) => v.getFloat32(w.at + 4 * i, true));
      const e = await wavetableEntry(out, { name: w.name || waveName(w.number), frameLength: user ? 1024 : 128, frames: framesOf(values, user) }, { device: DEVICE, file, slot: `${p.name}, ${waveName(w.number)}`, settings: { Kind: user ? 'U (high resolution)' : 'P' } });
      links.push({ role: waveName(w.number), id: e.patch.id, name: e.patch.name, kind: 'wavetable' });
    }
  }
  // the program's words name its wavetables by their place in the file's list
  const byIndex = new Map(p.waves.map((w) => [w.index, w]));
  const values = p.words.slice();
  for (let i = 0; i < 4; i++) for (let o = 0; o < 3; o++) { const at = 4 + i * values[0] + o; values[at] = byIndex.get(values[at])?.number ?? values[at]; }
  const { waveOf } = await import('../../../devices/defs/groove-3rdwave-pro.js');
  const { native, common, notes } = await editorProgram(values, p.name, true, new Map(p.waves.filter((w) => w.name).map((w) => { const v = waveOf(w.number); return [`${v >> 7}:${v & 127}`, w.name]; })));
  const patch = out.add({
    name: p.name || file.replace(/\.[^.]+$/, ''), kind: 'program', device: DEVICE, category: categorize(p.name),
    source: { file, ...slotOf(file) }, settings: { ...programSettings(p.words, 0, (n) => label(byIndex.get(n))), ...groups },
    samples, links, native: { ...(await nativeFile(bytes, file, { cuts })), ...native }, common, notes,
  });
  out.patches.sort((a, b) => (b === patch) - (a === patch));
  return out.result(file, DEVICE.model);
}

export async function importWt(bytes, file, pack, opts) {
  const { name, user, table } = readWt(latin(bytes, 0, bytes.length));
  const out = new Output(pack, opts);
  const slot = /^(\d\d)(P?)[-_.]/i.exec(file)?.[1] ?? /^P(\d\d)_/i.exec(file)?.[1];
  table.name = name || file.replace(/\.[^.]+$/, '');
  const { repeated } = await wavetableEntry(out, table, {
    device: DEVICE, file, slot: slot ? `${user ? 'U' : 'P'}${slot}` : '', settings: { Kind: user ? 'U (high resolution)' : 'P' },
    notes: user ? 'The file\'s shorter copies for higher notes are left out: they are made again from the frames.' : '',
  });
  return out.result(file, DEVICE.model, repeated ? 'the same wavetable is already in this import' : undefined);
}

export async function importMultisample(bytes, file, pack, opts) {
  const m = readMultisample(bytes);
  const out = new Output(pack, opts);
  const name = m.name || file.replace(/\.[^.]+$/, '');
  const r = await storeSamples(out, bytes, name, m.samples, file);
  out.add({ name, kind: 'multisample', device: DEVICE, category: categorize(name), source: { file }, settings: { Samples: r.settings }, samples: r.refs, native: await nativeFile(bytes, file, { cuts: r.cuts }) });
  return out.result(file, DEVICE.model);
}
