// Electro-Harmonix 45000: the files of its SD card. A loop is a folder LOOP00 to LOOP99 with five WAV files (TRACK1 to TRACK4 mono, TRACKM stereo: the mix down) and the text
// file TEMPO.TXT. Read from its own program (update 24) and compared with it in an emulator (tools/ehx/check_45000.mjs); docs/devices/electro-harmonix-45000.md.
export const LOOPS = 100, TRACKS = 5, MIX = 4, RATE = 44100, TEXT = 'TEMPO.TXT';
export const MIN_FRAMES = 22016; // a shorter loop is refused
export const pad = (k) => String(k).padStart(2, '0');
export const folder = (k) => `LOOP${pad(k)}`;
export const fileName = (t) => `TRACK${t === MIX ? 'M' : t + 1}.WAV`;
export const trackName = (t) => (t === MIX ? 'Mix down' : `Track ${t + 1}`);
export const channelsOf = (t) => (t === MIX ? 2 : 1);
/** The length the unit gives a loop of files like these: that of the shortest one, even. */
export const loopFrames = (lengths) => Math.min(...lengths) & ~1;

// ---------------------------------------------------------------- the settings (TEMPO.TXT)
/** Data of the page: tempo (1/100000 BPM), position of the tempo fader (255: the tempo of the loop), On or Off of the others. */
export const O = { tempo: 0, pot: 4, quantize: 5, stereo: 6, octave: 7, reverse: 8 }, SIZE = 9, AUTO = 255, MIN_TEMPO = 5900000, MAX_TEMPO = 30000000;
export const getTempo = (d) => (d[0] * 2 ** 24) + ((d[1] << 16) | (d[2] << 8) | d[3]);
export const putTempo = (d, v) => { for (let i = 3; i >= 0; i--) { d[i] = v & 255; v = Math.floor(v / 256); } };
export function makeData(tempo = 12000000) { const d = new Uint8Array(SIZE); putTempo(d, tempo); d[O.pot] = AUTO; return d; }
/** The tempo that the fader asks for: 60 to 240 BPM. */
export const faderTempo = (v) => (60 * Math.round(256 * 2 ** (v / 63.5))) / 256;
/** The semitones by which the unit plays a loop of this tempo faster or slower with the fader there: the nearest, with the rounding of its own calculation. */
export function semitones(v, tempo) {
  const speed = Math.floor((Math.round(256 * 2 ** (v / 63.5)) * Math.floor(Math.round(7225344000 / tempo) / 65536)) / 32) * 1141, q = Math.floor(speed / 4096) * 4216; let k = 24;
  while (k > -39 && 256 * Math.round(65536 * 2 ** (k / 12)) > q) k--;
  return k;
}
/** The tempo (1/100000 BPM) at which the unit plays a loop with these settings: without a fader position its own one, as far as the fader reaches. */
export function playTempo(d) { const t = getTempo(d) / 100000, p = d[O.pot], k = p !== AUTO ? semitones(p, t) : t < 60 ? semitones(0, t) : t > 240 ? semitones(127, t) : 0; return Math.round(getTempo(d) * 2 ** (k / 12 - d[O.octave])); }
const at = (b, i) => (i < b.length ? b[i] : 32), digit = (c) => c >= 48 && c <= 57;
/** The place of the first sign after the next "=" that is no space, from i on; 0: none. */
function next(b, i) { while (i < b.length && b[i] !== 61) i++; if (i >= b.length) return 0; i++; while (i < b.length && b[i] === 32) i++; return i < b.length ? i : 0; }
const on = (b, i) => ((at(b, i) | 32) === 111 && (at(b, i + 1) | 32) === 110 ? 1 : 0);
/** What the unit takes from the text: the values in the order of their "=" signs. Without a tempo from 59 to 300 it takes nothing. */
export function readText(bytes) {
  const b = bytes.subarray(0, 512), d = makeData(); let i = next(b, 0), n = 0, f = 0, unit = 1; if (!i) return { data: d, known: false };
  let p = i; while (digit(at(b, p)) && n < 1000) n = 10 * n + b[p++] - 48;
  if (at(b, p) === 46) for (p++; digit(at(b, p)) && unit > 1e-8; p++) { unit /= 10; f += (b[p] - 48) * unit; }
  const tempo = Math.round((n + f) * 100000); if (!digit(at(b, i)) || tempo < MIN_TEMPO || tempo > MAX_TEMPO) return { data: d, known: false };
  putTempo(d, tempo);
  for (const key of ['quantize', 'stereo']) { i = next(b, i); if (!i) return { data: d, known: true }; d[O[key]] = on(b, i); }
  i = next(b, i); if (!i) return { data: d, known: true };
  if (digit(at(b, i))) { let v = 0; for (p = i; digit(at(b, p)) && v < 1000; p++) v = 10 * v + b[p] - 48; d[O.pot] = Math.min(127, v); }
  for (const key of ['octave', 'reverse']) { i = next(b, i); if (!i) return { data: d, known: true }; d[O[key]] = on(b, i); }
  return { data: d, known: true };
}
export const tempoText = (v, digits = 5) => { const s = (v / 100000).toFixed(digits); return digits > 2 ? s : s.replace(/\.?0+$/, ''); };
/** TEMPO.TXT: 512 characters, as long as the one the unit writes. */
export function writeText(d) {
  const yes = (k) => (d[O[k]] ? 'On' : 'Off'), t = ['Recorded with:', `  Tempo= ${tempoText(getTempo(d))}`, `  QUANTISE= ${yes('quantize')}`, `  STEREO= ${yes('stereo')}`, 'Played with:', `  TEMPO POT= ${d[O.pot] === AUTO ? '' : d[O.pot]}`, `  OCTAVE= ${yes('octave')}`, `  REVERSE= ${yes('reverse')}`, ''].join('\r\n');
  return new TextEncoder().encode(t.padEnd(512));
}

// ---------------------------------------------------------------- the WAV files
const tag = (b, i) => String.fromCharCode(...b.subarray(i, i + 4)), u16 = (b, i) => b[i] | (b[i + 1] << 8), u32 = (b, i) => (u16(b, i) | (u16(b, i + 2) << 16)) >>> 0;
/** The parts of a WAV file's head (its first 32760 bytes): { channels, rate, bits, pcm, at, bytes } or null. */
export function wavHead(b) {
  if (b.length < 44 || tag(b, 0) !== 'RIFF' || tag(b, 8) !== 'WAVE') return null; const o = { at: 0 };
  for (let i = 12; i + 8 <= b.length && i < 32760;) { const n = u32(b, i + 4), id = tag(b, i); if (id === 'fmt ') Object.assign(o, { pcm: u16(b, i + 8) === 1, channels: u16(b, i + 10), rate: u32(b, i + 12), bits: u16(b, i + 22) }); if (id === 'data') { o.at = i + 8; o.bytes = n; break; } if (n & 1) o.odd = true; i += 8 + n + (n & 1); }
  return o.at && o.channels ? o : null;
}
/** Why the unit would refuse the file of track t; '' when it takes it. */
export function problemOf(head, t) {
  if (!head) return 'not a WAV file it can read';
  if (head.odd) return 'a part of odd length is before the sound'; // (the unit does not skip the filler byte after it)
  if (!head.pcm || head.bits !== 16) return 'not 16-bit'; if (head.rate !== RATE) return 'not 44.1 kHz';
  return head.channels === channelsOf(t) ? '' : t === MIX ? 'not stereo' : 'not mono';
}
export const framesOf = (head, size, t) => Math.floor(Math.min(head.bytes, size - head.at) / (2 * channelsOf(t)));
/** A WAV file with these 16-bit samples, made so many frames long: cut, or filled with silence. */
export function wavOf(samples, t, frames) {
  const ch = channelsOf(t), n = 2 * ch * frames, b = new Uint8Array(44 + n), v = new DataView(b.buffer), w = (i, s) => { for (let k = 0; k < 4; k++) b[i + k] = s.charCodeAt(k); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, RATE, true); v.setUint32(28, 2 * ch * RATE, true); v.setUint16(32, 2 * ch, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n, true);
  b.set(samples.subarray(0, n), 44); return b;
}
/** The samples of a file that the unit takes. */
export function samplesOf(bytes, t) { const h = wavHead(bytes); if (problemOf(h, t)) return null; return bytes.subarray(h.at, h.at + 2 * channelsOf(t) * framesOf(h, bytes.length, t)); }

// ---------------------------------------------------------------- tempo and length
export const beatsTempo = (frames, beats) => Math.round((beats * 60 * RATE * 100000) / frames);
/** The numbers of beats that give a loop of this length a tempo the unit takes. */
export function beatsList(frames) { const out = []; for (let n = Math.max(1, Math.ceil((MIN_TEMPO / 100000) * frames / (60 * RATE))); n <= 2000 && beatsTempo(frames, n) <= MAX_TEMPO; n++) if (beatsTempo(frames, n) >= MIN_TEMPO) out.push(n); return out; }
/** The most likely one: bars of four beats, near 120 BPM. */
export function likelyBeats(frames) { const list = beatsList(frames), far = (n) => Math.abs(Math.log2(beatsTempo(frames, n) / 12000000)) + (n % 4 ? 0.6 : 0) + (Math.log2(n) % 1 ? 0.15 : 0); return list.reduce((a, n) => (far(n) < far(a) ? n : a), list[0]); }
