// E-mu EOS (Emulator IV, E4K, E64, E6400, E4XT, E5000, the Ultras): how a preset lies in its dump, and every number of the remote
// protocol with the unit's own ranges and display texts. Read from EOS 4.70 (compared with 4.62, 4.10 and 2.80): its table of 271
// numbers, and the texts by calling its display functions in the emulator. See docs/devices/emu-e4.md.
//
// A preset as it goes over MIDI (the editor keeps these bytes): the name (16 characters), then 14-bit words, low seven bits first:
//   numbers 0-21, a count of links and 29 words for each (23-35, 251-266), a count of voices and for each 146 words (the group, 37;
//   the sample, 38, -1 for a multisample; 39-182) and its zones: a count, 1 for none, and 13 words for each of two or more.
import { programList, programChoices } from '../generic/program-list.js';

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
export const PRESETS = 1000, SAMPLES = 1000, NAME = 16, GLOBALS = 22, LINK = 29, VOICE = 146, ZONE = 13, MAX_PARTS = 256;
export const LINK_IDS = [...range(23, 35), ...range(251, 266)], ZONE_IDS = [38, 39, 40, 42, 44, ...range(45, 52)];
export const lo7 = (v) => [v & 127, (v >> 7) & 127];
export const s14 = (a, b) => { const v = (a & 127) | ((b & 127) << 7); return v > 8191 ? v - 16384 : v; };
export const word = (d, i) => s14(d[NAME + 2 * i], d[NAME + 2 * i + 1]);
export const setWord = (d, i, v) => { d[NAME + 2 * i] = v & 127; d[NAME + 2 * i + 1] = (v >> 7) & 127; };

// ------------------------------------------------------------------ where things are
export const linksOf = (d) => word(d, GLOBALS);
export const linkAt = (d, l) => GLOBALS + 1 + l * LINK;
const voicesAt = (d) => linkAt(d, linksOf(d));
export const voicesOf = (d) => word(d, voicesAt(d));
/** Every voice: { at: its first word, zones: their number (1: a single sample), zoneAt }. Read again after each change of the layout. */
const known = new WeakMap();
export function voices(d) {
  const old = known.get(d); if (old && old.length === voicesOf(d) && old.links === linksOf(d)) return old;
  const out = []; let at = voicesAt(d) + 1;
  for (let v = voicesOf(d); v > 0; v--) { const zones = word(d, at + VOICE); out.push({ at, zones, zoneAt: at + VOICE + 1 }); at += VOICE + 1 + (zones > 1 ? zones * ZONE : 0); }
  out.links = linksOf(d); out.end = at; known.set(d, out);
  return out;
}
/** True when these bytes are a whole preset. */
export function isPreset(d) {
  const words = (d.length - NAME) / 2;
  if (!Number.isInteger(words) || words < GLOBALS + 2 + VOICE + 1 || linksOf(d) < 0 || linksOf(d) > MAX_PARTS || voicesAt(d) >= words || voicesOf(d) < 1 || voicesOf(d) > MAX_PARTS) return false;
  let at = voicesAt(d) + 1;
  for (let v = voicesOf(d); v > 0; v--) { if (at + VOICE >= words) return false; const z = word(d, at + VOICE); if (z < 0 || z > MAX_PARTS) return false; at += VOICE + 1 + (z > 1 ? z * ZONE : 0); }
  return at === words;
}
export const nameOf = (d) => String.fromCharCode(...d.subarray(0, NAME)).replace(/\0/g, ' ').trimEnd();
export const setName = (d, s) => { const t = String(s ?? '').padEnd(NAME).slice(0, NAME); for (let i = 0; i < NAME; i++) d[i] = t.charCodeAt(i) & 127; return d; };

/** What the page shows of the preset. */
export const view = { voice: 0, link: 0, zone: 0 };
export const shownVoice = (d) => Math.max(0, Math.min(view.voice, voicesOf(d) - 1));
export const shownLink = (d) => Math.max(0, Math.min(view.link, linksOf(d) - 1));
export const shownZone = (d) => Math.max(0, Math.min(view.zone, voices(d)[shownVoice(d)].zones - 1));
/** The word that holds number id of voice v, link l or zone z. */
export const wordOf = {
  p: (d, id) => id,
  l: (d, id, l = shownLink(d)) => linkAt(d, l) + LINK_IDS.indexOf(id),
  v: (d, id, v = shownVoice(d)) => voices(d)[v].at + id - 37,
  z: (d, id, v = shownVoice(d), z = shownZone(d)) => voices(d)[v].zoneAt + z * ZONE + ZONE_IDS.indexOf(id),
};
export const read = (d, kind, id, ...at) => { const v = word(d, wordOf[kind](d, id, ...at)); return id === 61 ? v & 16383 : v; };
export const write = (d, kind, id, v, ...at) => {
  setWord(d, wordOf[kind](d, id, ...at), v);
  // the original key of a multisample's voice is that of its first zone: the unit takes it over by itself
  if (kind === 'z' && id === 44 && !(at[1] ?? shownZone(d))) setWord(d, wordOf.v(d, 44, at[0]), v);
};

// ------------------------------------------------------------------ the preset EOS makes (4.70): its words, one voice
const NEW_LINK = [0, 0, 0, 0, 0, 0, 0, 127, 0, 0, 0, 127, 0, ...Array(16).fill(0)];
export const NEW_ZONE = [0, 0, 0, 0, 72, 0, 0, 127, 0, 0, 0, 127, 0];
export const NEW_VOICE = [
  1, 0, 0, 0, 0, 0, 0, 72, 0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 0, 99, 0, 100, 20, 0, 0, 0, 1, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 0, 99, 0, 100, 20, 0, 0, 0,
  64, 0, 0, 0, 0, 64, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 0, 99, 0, 100, 20, 0, 0, 0, 12, 64, 24, 16, 48, 6, 96, 48, 0, 17, 170, 13, 12, 56, 0, 80, 56, 0, 8, 56, 0, 22, 8, 100, ...Array(30).fill(0), 1];
const wire = (list) => Uint8Array.from(list.flatMap(lo7));
export function initPreset(name = 'Untitled Preset') {
  const d = new Uint8Array(NAME + 2 * (GLOBALS + 2 + NEW_VOICE.length)); setName(d, name);
  d.set(wire([0, 0, -1, -1, -1, -1, ...Array(16).fill(0), 0, 1, ...NEW_VOICE]), NAME);
  return d;
}
/** The preset with `drop` words at word `at` replaced by `add` (words or bytes), and another count in word `count`. */
function splice(d, at, drop, add, count, n) {
  const a = NAME + 2 * at, ins = add instanceof Uint8Array ? add : wire(add), out = new Uint8Array(d.length - 2 * drop + ins.length);
  out.set(d.subarray(0, a)); out.set(ins, a); out.set(d.subarray(a + 2 * drop), a + ins.length); setWord(out, count, n);
  return out;
}
const bytesAt = (d, from, to) => d.slice(NAME + 2 * from, NAME + 2 * to);
export const voiceBytes = (d, v) => { const l = voices(d); return bytesAt(d, l[v].at, l[v + 1]?.at ?? l.end); };
export const addVoice = (d, bytes = NEW_VOICE) => splice(d, voices(d).end, 0, bytes, voicesAt(d), voicesOf(d) + 1);
export function deleteVoice(d, v) { const l = voices(d), to = l[v + 1]?.at ?? l.end; return splice(d, l[v].at, to - l[v].at, [], voicesAt(d), l.length - 1); }
export const addLink = (d, bytes = NEW_LINK) => splice(d, linkAt(d, linksOf(d)), 0, bytes, GLOBALS, linksOf(d) + 1);
export const linkBytes = (d, l) => bytesAt(d, linkAt(d, l), linkAt(d, l + 1));
export const deleteLink = (d, l) => splice(d, linkAt(d, l), LINK, [], GLOBALS, linksOf(d) - 1);
const WINDOWS = range(45, 52), FULL = [0, 0, 127, 0, 0, 0, 127, 0];
/** Another zone: a copy of zone z at the end. A single sample first becomes a zone, with its key, tuning, pan, volume and windows. */
export function addZone(d, v, z = 0) {
  const x = voices(d)[v];
  if (x.zones > 1) return splice(d, x.zoneAt + x.zones * ZONE, 0, bytesAt(d, x.zoneAt + z * ZONE, x.zoneAt + (z + 1) * ZONE), x.at + VOICE, x.zones + 1);
  const one = ZONE_IDS.map((id) => read(d, 'v', id, v)), out = splice(d, x.zoneAt, 0, [...one, ...one], x.at + VOICE, 2);
  for (const id of [39, 40, 42]) write(out, 'v', id, 0, v);
  write(out, 'v', 38, -1, v); WINDOWS.forEach((id, i) => write(out, 'v', id, FULL[i], v));
  return out;
}
const clip = (v, a, b) => Math.max(a, Math.min(b, v));
/** Takes a zone out. The last but one goes with it: the voice has a single sample again, that of the zone left. */
export function deleteZone(d, v, z) {
  const x = voices(d)[v]; if (x.zones < 2) return d;
  if (x.zones > 2) { const out = splice(d, x.zoneAt + z * ZONE, ZONE, [], x.at + VOICE, x.zones - 1); write(out, 'z', 44, read(out, 'z', 44, v, 0), v, 0); return out; }
  const left = Object.fromEntries(ZONE_IDS.map((id) => [id, read(d, 'z', id, v, 1 - z)])), out = splice(d, x.zoneAt, 2 * ZONE, [], x.at + VOICE, 1), sum = (id, a, b) => write(out, 'v', id, clip(read(d, 'v', id, v) + left[id], a, b), v);
  sum(39, -96, 10); sum(40, -64, 63); sum(42, -64, 64); write(out, 'v', 38, left[38], v); write(out, 'v', 44, left[44], v);
  WINDOWS.forEach((id, i) => { if (read(d, 'v', id, v) === FULL[i]) write(out, 'v', id, left[id], v); });
  return out;
}

// ------------------------------------------------------------------ display texts
const signed = (v) => (v > 0 ? `+${v}` : String(v)), pct = (v) => `${v}%`, onOff = [[0, 'off'], [1, 'on']], num3 = (v) => String(v).padStart(3, '0');
export const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], keyName = (k) => `${NOTES[k % 12]}${Math.floor(k / 12) - 2}`;
const db = (v) => `${signed(v)}dB`, KEYS = range(0, 127).map((k) => [k, keyName(k)]), trans = (v) => `${signed(v)} semitones`, sixty = (v) => `${signed(v)}/64`;
/** LFO rates in 1/100 Hz, glide in ms an octave, envelope times in 1/100 s: the tables of the OS. */
export const LFO_HZ = [8, 11, 15, 17, 21, 25, 28, 32, 36, 38, 42, 48, 50, 53, 56, 65, 69, 72, 76, 80, 84, 92, 95, 99, 103, 111, 113, 122, 126, 130, 137, 141, 149, 156, 160, 168, 172, 179, 187, 195, 198, 206, 214, 221, 229, 237, 244, 252, 259, 267, 275, 282, 298, 305, 313, 320, 328, 343, 351, 359, 374, 381, 389, 404, 412, 426, 434, 450, 458, 473, 488, 496, 511, 526, 534, 549, 565, 580, 595, 610, 626, 641, 656, 671, 687, 702, 717, 732, 763, 778, 793, 809, 839, 853, 869, 885, 916, 931, 961, 977, 1007, 1022, 1053, 1068, 1099, 1114, 1144, 1175, 1205, 1221, 1251, 1282, 1312, 1343, 1373, 1404, 1434, 1465, 1495, 1526, 1556, 1587, 1617, 1678, 1709, 1739, 1770, 1801];
export const GLIDE_MS = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 50, 52, 56, 58, 64, 68, 72, 76, 82, 86, 92, 98, 104, 110, 116, 124, 130, 140, 148, 158, 166, 176, 186, 196, 208, 220, 234, 248, 262, 278, 294, 312, 330, 348, 368, 390, 412, 436, 462, 488, 518, 546, 578, 612, 646, 684, 724, 764, 808, 856, 904, 956, 1010, 1068, 1128, 1194, 1264, 1334, 1412, 1492, 1580, 1670, 1766, 1868, 1974, 2090, 2212, 2340, 2476, 2622, 2776, 2940, 3112, 3298, 3496, 3706, 3930, 4170, 4426, 4700, 4994, 5308, 5648, 6012, 6404, 6830, 7288, 7786, 8328, 8920, 9568, 10282, 11068, 11940, 12912, 14006, 15244, 16656, 18280, 20174, 22418, 25130, 28472, 32738];
export const ENV_CS = [...range(0, 23), 25, 26, 28, 29, 32, 34, 36, 38, 41, 43, 46, 49, 52, 55, 58, 62, 65, 70, 74, 79, 83, 88, 93, 98, 104, 110, 117, 124, 131, 139, 147, 156, 165, 174, 184, 195, 206, 218, 231, 244, 259, 273, 289, 306, 323, 342, 362, 382, 404, 428, 452, 478, 505, 534, 564, 597, 632, 667, 706, 746, 790, 835, 883, 934, 987, 1045, 1106, 1170, 1238, 1311, 1388, 1470, 1556, 1649, 1748, 1853, 1965, 2085, 2213, 2350, 2497, 2654, 2824, 3006, 3202, 3415, 3644, 3893, 4164, 4460, 4784, 5141, 5534, 5970, 6456, 7003, 7622, 8328, 9140, 10087, 11209, 12565, 14236, 16369];
const lfoRate = (v) => `${(LFO_HZ[v] / 100).toFixed(2)}Hz`;
const SOLO = ['Off', 'Multiple Trigger', 'Melody (last)', 'Melody (low)', 'Melody (high)', 'Synth (last)', 'Synth (low)', 'Synth (high)', 'Fingered Glide'];
const ASSIGN = ['Poly All', ...['16 A', '16 B', ' 8 A', ' 8 B', ' 8 C', ' 8 D', ' 4 A', ' 4 B', ' 4 C', ' 4 D', ' 2 A', ' 2 B', ' 2 C', ' 2 D'].map((x) => `Poly${x}`), ...[...'ABCDEFGHI'].map((x) => `Mono ${x}`)];
export const SHAPES = ['triangle', 'sine', 'sawtooth', 'square', '33% pulse', '25% pulse', '16% pulse', '12% pulse', 'pat:Octaves', 'pat:Fifth+Oct', 'pat:Sus4 trip', 'pat:Neener', 'sine 1,2', 'sine 1,3,5', 'sine+noise', 'hemi-quaver'];
export const FXA = ['Master Effect A', 'Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Plate', 'Delay', 'Panning Delay', 'Multitap 1', 'Multitap Pan', '3 Tap', '3 Tap Pan', 'Soft Room', 'Warm Room', 'Perfect Room', 'Tiled Room', 'Hard Plate', 'Warm Hall', 'Spacious Hall', 'Bright Hall', 'Brt Hall Pan', 'Bright Plate', 'BBall Court', 'Gymnasium', 'Cavern', 'Concert 9', 'Concert 10 Pan', 'Reverse Gate', 'Gate 2', 'Gate Pan', 'Concert 11', 'MediumConcert', 'Large Concert', 'Lg Concert Pan', 'Canyon', 'DelayVerb 1', 'DelayVerb 2', 'DelayVerb 3', 'DelayVerb4Pan', 'DelayVerb5Pan', 'DelayVerb 6', 'DelayVerb 7', 'DelayVerb 8', 'DelayVerb 9'];
export const FXB = ['Master Effect B', 'Chorus 1', 'Chorus 2', 'Chorus 3', 'Chorus 4', 'Chorus 5', 'Doubling', 'Slapback', 'Flange 1', 'Flange 2', 'Flange 3', 'Flange 4', 'Flange 5', 'Flange 6', 'Flange 7', 'Big Chorus', 'Symphonic', 'Ensemble', 'Delay', 'Delay Stereo', 'Delay Stereo 2', 'Panning Delay', 'Delay Chorus', 'Pan Dly Chrs 1', 'Pan Dly Chrs 2', 'DualTap 1/3', 'DualTap 1/4', 'Vibrato', 'Distortion 1', 'Distortion 2', 'DistortedFlange', 'DistortedChorus', 'DistortedDouble'];
const named = (list, from = 0) => list.map((n, i) => [i + from, n]);
const SUBMIX = [[0, 'main'], ...range(1, 7).map((n) => [n, `sub${n}`])];
/** Cords: numbers and names of sources and destinations (4.70; the ones older versions lack are left as they are there). */
const codes = (text) => text.split(' ').map((x) => { const i = x.indexOf(':'); return [Number(x.slice(0, i)), x.slice(i + 1)]; });
export const SOURCES = codes("0:Off 4:XfdRnd 8:Key+ 9:Key~ 10:Vel+ 11:Vel~ 12:Vel< 13:RlsVel 14:Gate 16:PitWl 17:ModWl 18:Press 19:Pedal 20:MidiA 21:MidiB 22:FtSw1 23:FtSw2 24:Ft1FF 25:Ft2FF 26:MidVl 27:MidPn 32:MidiC 33:MidiD 34:MidiE 35:MidiF 36:MidiG 37:MidiH 38:Thumb 39:ThmFF 40:MidiI 41:MidiJ 42:MidiK 43:MidiL 48:KeyGld 72:VEnv+ 73:VEnv~ 74:VEnv< 80:FEnv+ 81:FEnv~ 82:FEnv< 88:AEnv+ 89:AEnv~ 90:AEnv< 96:Lfo1~ 97:Lfo1+ 98:White 99:Pink 100:kRand1 101:kRand2 104:Lfo2~ 105:Lfo2+ 106:Lag0in 107:Lag0 108:Lag1in 109:Lag1 144:CkDwhl 145:CkWhle 146:CkHalf 147:CkQtr 148:Ck8th 149:Ck16th 160:DC 161:Sum 162:Switch 163:Abs 164:Diode 165:FlipFlop 166:Quantize 167:Gain4X");
export const TARGETS = [...codes("0:Off 8:KeySust 47:FinePtch 48:Pitch 49:Glide 50:ChrsAmt 51:'ChrsITD 52:'SStart 53:SLoop 54:SRetrig 56:FilFreq 57:'FilRes 64:AmpVol 65:AmpPan 66:AmpXfd 68:SndMain 69:SndAux1 70:SndAux2 71:SndAux3 72:VEnvRts 73:VEnvAtk 74:VEnvDcy 75:VEnvRls 80:FEnvRts 81:FEnvAtk 82:FEnvDcy 83:FEnvRls 86:FEnvTrg 88:AEnvRts 89:AEnvAtk 90:AEnvDcy 91:AEnvRls 94:AEnvTrg 96:Lfo1Rt 97:Lfo1Trg 104:Lfo2Rt 105:Lfo2Trg 106:Lag0in 108:Lag1in 161:Sum 162:Switch 163:Abs 164:Diode 165:FlipFlop 166:Quantize 167:Gain4X"), ...range(0, 23).map((n) => [168 + n, `C${String(n).padStart(2, '0')}Amt`])];

// ------------------------------------------------------------------ filters: what each of the 21 does with its numbers
/** The frequency the unit shows: f falls from max by mul/1024 for each step under 255, whole Hz each time. */
export const hz = (v, max, mul) => { let f = max; for (let n = 255 - v; n > 0; n--) f = Math.trunc((f * mul) / 1024); return f; };
const freq = (max, mul) => (v) => `${hz(v, max, mul)}Hz`, gain = (v) => { const g = -240 + Math.trunc((v * 120) / 32); return `${g < 0 ? '-' : '+'}${Math.floor(Math.abs(g) / 10)}.${Math.abs(g) % 10}dB`; };
const LP = freq(20000, 1002), HP = freq(18000, 1003), BP = freq(10000, 1005), EQ = freq(10000, 1006), MORPH = (v) => `${hz(2 * v, 10000, 1006)}Hz`;
const EQS = [['EQ 1 Low', MORPH], ['EQ 1 High', MORPH], ['EQ 1 Gain', gain], ['EQ 2 Low', MORPH], ['EQ 2 High', MORPH], ['EQ 2 Gain', gain]];
const shelf = (v) => String(v - 64), PEAK = [['Low Freq', MORPH], ['Low Shelf', shelf], ['Low Peak', gain], ['High Freq', MORPH], ['High Shelf', shelf], ['High Peak', gain]];
const simple = (name, f, second = 'Q', fmt = null, first = 'Frequency') => ({ name, first: [first, f], second: [second, fmt], more: [] });
export const FILTERS = [
  simple('2 Pole Low-pass', LP), simple('4 Pole Low-pass', LP), simple('6 Pole Low-pass', LP), simple('2nd Order High-pass', HP), simple('4th Order High-pass', HP),
  simple('2nd Order Band-pass', BP), simple('4th Order Band-pass', BP), simple('Contrary Band-pass', BP), ...['1 octave', '2->1 oct', '3->1 oct'].map((x) => simple(`Swept EQ ${x}`, EQ, 'Gain', gain)),
  ...['Phaser 1', 'Phaser 2', 'Bat-Phaser', 'Flanger Lite'].map((x) => simple(x, null, 'Resonance')), ...['Vocal Ah-Ay-Ee', 'Vocal Oo-Ah'].map((x) => simple(x, null, 'Body Size', null, 'Morph')),
  { name: 'Dual EQ Morph', first: ['Morph', null], second: ['Gain', gain], more: EQS }, { name: '2EQ+Lowpass Morph', first: ['Fc / Morph', null], second: ['LPF Q', null], more: EQS },
  { name: '2EQMorph+Exprssn', first: ['Morph', null], second: ['Expression', null], more: EQS }, { name: 'Peak/Shelf Morph', first: ['Morph', null], second: ['Peak', gain], more: PEAK },
];

// ------------------------------------------------------------------ the preset's parameters
export const PRESET_LIST = programList({ object: 'preset', count: PRESETS, label: (v) => `P${num3(v)}`, slot: (v) => [Math.floor(v / 100), v % 100] });
/** Sample numbers with the names read so far. */
export const sampleList = (ctx) => programChoices(ctx, { object: 'sample', count: SAMPLES, label: (v) => `S${num3(v)}` });
const SAMPLE_OPTIONS = sampleList(null);
const list = (options) => ({ options, control: 'list', min: options[0][0], max: options.at(-1)[0] }), num = (min, max, format) => ({ min, max, ...(format ? { format } : {}) });
/** An option the unit holds but the list has not (another version's): shown with its number. */
const orOther = (options, v) => (options.some(([x]) => x === v) ? {} : { options: [...options, [v, `(${v})`]] });

function make(kind, id, section, group, label, ui, more = {}) {
  const { hide, dynamic, ...rest } = more, gone = (d) => (kind === 'l' && !linksOf(d)) || (kind === 'z' && voices(d)[shownVoice(d)].zones < 2) || !!hide?.(d);
  const p = { key: `${kind}${id}`, id, kind, section, group, label, ...ui, ...rest, get: (d) => (gone(d) && kind !== 'v' ? ui.min ?? 0 : read(d, kind, id)), set: (d, v) => { if (!gone(d) || kind === 'v') write(d, kind, id, v); } };
  if (kind !== 'p' || hide || dynamic) p.dynamic = (d, ctx) => (gone(d) ? { hidden: true } : { ...(ui.options && !dynamic ? orOther(ui.options, p.get(d)) : {}), ...dynamic?.(d, ctx) });
  return p;
}
const WINDOW = [['Low key', KEYS], ['Low fade'], ['High key', KEYS], ['High fade']], VELOCITY = [['Low'], ['Low fade'], ['High'], ['High fade']];
const windowOf = (kind, first, section, group, rows, more) => [0, 1, 2, 3].map((i) => make(kind, first + i, section, group, rows[i][0], rows[i][1] ? list(rows[i][1]) : num(0, 127), more));
const STAGES = ['Attack 1', 'Attack 2', 'Decay 1', 'Decay 2', 'Release 1', 'Release 2'];
const envelope = (first, section, group, low) => STAGES.flatMap((s, i) => [make('v', first + 2 * i, section, group, `${s} rate`, num(0, 127), { help: 'Higher is slower' }), make('v', first + 1 + 2 * i, section, group, `${s} level`, num(low, 100, pct))]);
const chooser = (key, section, group, label, count, get, set) => ({ key, section, group, label, view: true, relayout: true, control: 'list', options: [[0, '1']], get, set: (_d, v) => { set(v); }, dynamic: (d) => { const n = count(d); return { options: n ? range(1, n).map((x) => [x - 1, `${x} of ${n}`]) : [[0, 'None']] }; } });
const voiceChooser = (section) => chooser(`voice@${section}`, section, 'Voice shown', 'Voice', voicesOf, shownVoice, (v) => { view.voice = v; view.zone = 0; });
const single = (d) => voices(d)[shownVoice(d)].zones > 1;
const filterOf = (d) => FILTERS[read(d, 'v', 82)] ?? FILTERS[0];
const sampleUi = { ...list(SAMPLE_OPTIONS), dynamic: (d, ctx) => ({ options: sampleList(ctx) }) };
const fx = (kind, A, B, section, master) => {
  const make2 = (id, group, label, ui) => make(kind, id, section, group, label, ui), from = master ? 1 : 0, a = master ? 'Master effect A' : 'Effect A', b = master ? 'Master effect B' : 'Effect B';
  return [make2(A, a, 'Effect', list(named(FXA).slice(from))), make2(A + 1, a, 'Decay Time', num(0, 90)), make2(A + 2, a, 'HF Damping', num(0, 127)), make2(A + 3, a, 'FxB==>FxA', num(0, 127)),
    ...['Main', 'Sub1', 'Sub2', 'Sub3'].map((s, i) => make2(A + 4 + i, a, `${s} send`, num(0, 100, pct))),
    make2(B, b, 'Effect', list(named(FXB).slice(from))), make2(B + 1, b, 'Feedback', num(0, 127)), make2(B + 2, b, 'LFO Rate', num(0, 127)), make2(B + 3, b, 'Delay Time', num(0, 127, (v) => (v ? `${5 * v} ms` : '---'))),
    ...['Main', 'Sub1', 'Sub2', 'Sub3'].map((s, i) => make2(B + 4 + i, b, `${s} send`, num(0, 100, pct)))];
};
export const PRESET_PARAMS = [
  make('p', 0, 'preset', 'Preset', 'Transpose', num(-24, 24, trans)), make('p', 1, 'preset', 'Preset', 'Volume', num(-96, 10, db)),
  ...['A', 'B', 'C', 'D'].map((x, i) => make('p', 2 + i, 'preset', 'Preset', `Initial Controller ${x}`, num(-1, 127, (v) => (v < 0 ? 'off' : String(v))), { help: `Where Midi${x} starts when the preset is selected` })),
  // voices
  voiceChooser('voices'),
  make('v', 37, 'voices', 'Voice', 'Group', list(range(1, 32).map((n) => [n, String(n)])), { help: 'A number that keeps voices together for editing on the unit' }),
  make('v', 38, 'voices', 'Voice', 'Sample', { ...list(SAMPLE_OPTIONS) }, { hide: single, dynamic: sampleUi.dynamic }),
  make('v', 44, 'voices', 'Voice', 'Original key', list(KEYS), { hide: single, help: 'The key that plays the sample as it was recorded' }),
  make('v', 57, 'voices', 'Voice', 'Non-transpose', list(onOff)), make('v', 62, 'voices', 'Voice', 'Start offset', num(0, 127)), make('v', 61, 'voices', 'Voice', 'Delay', num(0, 10000, (v) => `${v} ms`)),
  make('v', 43, 'voices', 'Tuning', 'Transpose', num(-24, 24, trans)), make('v', 41, 'voices', 'Tuning', 'Coarse tune', num(-72, 24, trans)), make('v', 42, 'voices', 'Tuning', 'Fine tune', num(-64, 64, sixty), { help: '64ths of a semitone' }),
  make('v', 63, 'voices', 'Tuning', 'Glide rate', num(0, 127, (v) => `${(GLIDE_MS[v] / 1000).toFixed(3)} s/oct`)), make('v', 64, 'voices', 'Tuning', 'Glide curve', num(0, 8, (v) => ['0 linear', '1', '2', '3', '4', '5', '6', '7', '8 exponential'][v])),
  make('v', 65, 'voices', 'Playing', 'Solo mode', list(named(SOLO))), make('v', 66, 'voices', 'Playing', 'Assign group', list(named(ASSIGN)), { help: 'How many notes the voices of a group may play at once' }), make('v', 67, 'voices', 'Playing', 'Latch mode', list(onOff)),
  make('v', 58, 'voices', 'Chorus', 'Amount', num(0, 100, (v) => (v ? pct(v) : 'off'))), make('v', 59, 'voices', 'Chorus', 'Stereo width', num(-128, 0, (v) => pct(Math.floor(((v + 128) * 100) / 128)))), make('v', 60, 'voices', 'Chorus', 'Initial ITD', num(-32, 32, (v) => `${(Math.trunc((v / 22.05) * 1000 + Math.sign(v) * 1e-6) / 1000).toFixed(3)} ms`), { help: 'The delay between left and right at the start' }),
  // keys and velocity
  voiceChooser('keys'), ...windowOf('v', 45, 'keys', 'Key window', WINDOW), ...windowOf('v', 49, 'keys', 'Velocity window', VELOCITY), ...windowOf('v', 53, 'keys', 'Realtime window', VELOCITY),
  // zones
  voiceChooser('zones'), chooser('zone@zones', 'zones', 'Zone', 'Zone shown', (d) => voices(d)[shownVoice(d)].zones, shownZone, (v) => { view.zone = v; }),
  make('z', 38, 'zones', 'Zone', 'Sample', { ...list(SAMPLE_OPTIONS) }, { dynamic: sampleUi.dynamic }), make('z', 44, 'zones', 'Zone', 'Original key', list(KEYS)), make('z', 42, 'zones', 'Zone', 'Fine tune', num(-64, 64, sixty)), make('z', 39, 'zones', 'Zone', 'Volume', num(-96, 10, db)), make('z', 40, 'zones', 'Zone', 'Pan', num(-64, 63, signed)),
  ...windowOf('z', 45, 'zones', 'Zone keys', WINDOW), ...windowOf('z', 49, 'zones', 'Zone velocity', VELOCITY),
  // amplifier
  voiceChooser('amp'), make('v', 39, 'amp', 'Amplifier', 'Volume', num(-96, 10, db)), make('v', 40, 'amp', 'Amplifier', 'Pan', num(-64, 63, signed)), make('v', 69, 'amp', 'Amplifier', 'Submix', list(SUBMIX), { help: 'Sub4 to sub7 need the output expansion' }), make('v', 68, 'amp', 'Amplifier', 'Amp env depth', num(0, 16, (v) => `${3 * v - 96}dB`)), ...envelope(70, 'amp', 'Amplifier envelope', 0),
  // filter
  voiceChooser('filter'), make('v', 82, 'filter', 'Filter', 'Type', list(FILTERS.map((f, i) => [i, f.name])), { relayout: true }),
  make('v', 83, 'filter', 'Filter', 'Frequency', num(0, 255), { dynamic: (d) => { const [label, f] = filterOf(d).first; return { label, format: f ?? String }; } }), make('v', 84, 'filter', 'Filter', 'Q', num(0, 127), { dynamic: (d) => { const [label, f] = filterOf(d).second; return { label, format: f ?? String }; } }),
  ...range(0, 5).map((i) => make('v', 87 + i, 'filter', 'Morph frames', `Value ${i + 1}`, num(0, 127), { hide: (d) => !filterOf(d).more.length, dynamic: (d) => { const [label, f] = filterOf(d).more[i]; return { label, format: f }; } })),
  ...envelope(93, 'filter', 'Filter envelope', -100),
  // LFOs, the third envelope, cords
  voiceChooser('mod'),
  ...[[105, 'LFO 1'], [110, 'LFO 2']].flatMap(([o, g]) => [make('v', o, 'mod', g, 'Rate', num(0, 127, lfoRate)), make('v', o + 1, 'mod', g, 'Shape', list(named(SHAPES))), make('v', o + 2, 'mod', g, 'Delay', num(0, 127)), make('v', o + 3, 'mod', g, 'Variation', num(0, 100, pct)), make('v', o + 4, 'mod', g, 'Sync', list([[0, 'key sync'], [1, 'free run']]))]),
  make('v', 115, 'mod', 'Lags', 'Lag 0', num(0, 10)), make('v', 116, 'mod', 'Lags', 'Lag 1', num(0, 10)), ...envelope(117, 'mod', 'Auxiliary envelope', -100),
  voiceChooser('cords'), ...range(0, 17).flatMap((n) => [make('v', 129 + 3 * n, 'cords', 'Cords', 'From', list(SOURCES)), make('v', 130 + 3 * n, 'cords', 'Cords', 'To', list(TARGETS)), make('v', 131 + 3 * n, 'cords', 'Cords', 'Amount', num(-100, 100, (v) => `${signed(v)}%`))]),
  // links
  chooser('link@links', 'links', 'Link', 'Link shown', linksOf, shownLink, (v) => { view.link = v; }),
  make('l', 23, 'links', 'Link', 'Preset', { ...list(PRESET_LIST.options) }, { dynamic: PRESET_LIST.dynamic }), make('l', 24, 'links', 'Link', 'Volume', num(-96, 10, db)), make('l', 25, 'links', 'Link', 'Pan', num(-64, 63, signed)), make('l', 26, 'links', 'Link', 'Transpose', num(-24, 24, trans)), make('l', 27, 'links', 'Link', 'Fine tune', num(-64, 64, sixty)),
  make('l', 251, 'links', 'Link', 'Plays', list([[0, 'Internal'], ...range(1, 16).map((c) => [c, `Ext/c${String(c).padStart(2, '0')}`])]), { help: 'The preset in the unit, or notes sent out on a MIDI channel (EOS 4)' }),
  ...windowOf('l', 28, 'links', 'Link keys', WINDOW), ...windowOf('l', 32, 'links', 'Link velocity', VELOCITY),
  ...['Pitch', 'Mod', 'Pressure', 'Pedal', ...[...'ABCDEFGH'].map((x) => `Midi${x}`), 'Switch 1', 'Switch 2', 'Thumb'].map((x, i) => make('l', 252 + i, 'links', 'Link filters', x, list(onOff), { help: 'on: this controller does not reach the link' })),
  ...fx('p', 6, 14, 'effects', false),
];
export const PRESET_SECTIONS = [['preset', 'Preset'], ['voices', 'Voices'], ['keys', 'Keys'], ['zones', 'Zones'], ['amp', 'Amplifier'], ['filter', 'Filter'], ['mod', 'LFOs, Aux'], ['cords', 'Cords'], ['links', 'Links'], ['effects', 'Effects']].map(([key, label]) => ({ key, label }));
const seconds = (v) => ENV_CS[clip(Math.round(v), 0, 127)] / 100;
export const envelopeSpec = (first, bipolar) => ({ ...(bipolar ? { bipolar: true } : {}), start: 0, times: range(0, 5).map((i) => `v${first + 2 * i}`), levels: range(0, 5).map((i) => `v${first + 1 + 2 * i}`), sustain: 3, time: seconds });

// ------------------------------------------------------------------ the multimode map: preset, volume, pan and submix of each of 16 or 32 channels
export const channelsOf = (d) => (d.length >= 256 ? 32 : 16);
const m14 = (d, i) => s14(d[2 * i], d[2 * i + 1]), mset = (d, i, v) => { d[2 * i] = v & 127; d[2 * i + 1] = (v >> 7) & 127; };
export const MULTI = [[247, 'Preset'], [248, 'Volume'], [249, 'Pan'], [250, 'Submix']];
export const multiGet = (d, ch, k) => m14(d, 4 * ch + k), multiSet = (d, ch, k, v) => mset(d, 4 * ch + k, v);
export function initMulti(n = 16) { const d = new Uint8Array(8 * n); for (let c = 0; c < n; c++) { multiSet(d, c, 0, -1); multiSet(d, c, 1, 127); multiSet(d, c, 3, -1); } return d; }
const MULTI_LIST = programList({ object: 'preset', values: range(-1, PRESETS - 1), label: (v) => (v < 0 ? 'none' : `P${num3(v)}`), slot: (v) => (v < 0 ? null : [Math.floor(v / 100), v % 100]) });
export const MULTI_PARAMS = range(0, 31).flatMap((ch) => [{ ...list(MULTI_LIST.options), dynamic: MULTI_LIST.dynamic }, num(0, 127), num(-64, 63, signed), list([[-1, 'voice'], ...SUBMIX])].map((ui, k) => ({
  key: `m${ch + 1}.${MULTI[k][0]}`, id: MULTI[k][0], ch, section: `ch${ch + 1}`, group: 'Channel', label: MULTI[k][1], ...ui,
  get: (d) => (ch < channelsOf(d) ? multiGet(d, ch, k) : ui.min), set: (d, v) => { if (ch < channelsOf(d)) multiSet(d, ch, k, v); },
  dynamic: (d, ctx) => (ch >= channelsOf(d) ? { hidden: true } : { ...ui.dynamic?.(d, ctx) }), ...(k === 3 ? { help: 'voice: where each voice\'s own Submix sends it' } : {}),
})));

// ------------------------------------------------------------------ the master settings
export const MASTER_IDS = [...range(183, 195), ...range(198, 222), ...range(228, 245), ...range(267, 270)];
/** The value that says: this unit has no such setting. */
export const NONE = -8192;
const at = (id) => MASTER_IDS.indexOf(id);
export const masterGet = (d, id) => m14(d, at(id)), masterSet = (d, id, v) => mset(d, at(id), v);
const tuning = (v) => `${v < 0 ? '-' : '+'}${Math.floor((Math.abs(v) * 25) / 16)}.${Math.floor(((Math.abs(v) % 4) * 10) / 4)}`;
const CC = [[-1, 'off'], ...range(0, 31).map((n) => [n, `cc${n}`]), [32, 'ptwheel'], [33, 'chnpres']], FOOT = [[-1, 'off'], ...range(0, 33).map((n) => [n, `cc${n + 64}`])];
const TRANSPOSE = range(-12, 12).map((v) => [v, v ? `${NOTES[(v + 12) % 12]} (${signed(v)})` : 'off (C)']);
const phase = (v) => `${((v * 360) / 512).toFixed(2)} deg`;
const M = (id, section, group, label, ui, help) => ({
  key: `g${id}`, id, section, group, label, ...ui, ...(help ? { help } : {}), get: (d) => { const v = masterGet(d, id); return v === NONE ? ui.min : v; }, set: (d, v) => { if (masterGet(d, id) !== NONE) masterSet(d, id, v); },
  dynamic: (d, ctx) => (masterGet(d, id) === NONE ? { hidden: true } : { ...(ui.options ? orOther(ui.options, masterGet(d, id)) : {}), ...ui.dynamic?.(d, ctx) }),
});
const MAGIC = programList({ object: 'preset', values: range(0, 128), label: (v) => (v ? `P${num3(v - 1)}` : 'off'), slot: (v) => (v ? [Math.floor((v - 1) / 100), (v - 1) % 100] : null) });
export const MASTER_PARAMS = [
  M(183, 'main', 'Tuning', 'Tuning offset', num(-64, 64, (v) => `${tuning(v)} cents`)), M(184, 'main', 'Tuning', 'Transposition', list(TRANSPOSE)),
  M(185, 'main', 'Output', 'Headroom', num(0, 15)), M(186, 'main', 'Output', 'Output boost', list([[0, '+0dB'], [1, '+12dB']])), M(187, 'main', 'Output', 'Output format', list([[0, 'analog'], [1, 'AES pro'], [2, 'S/PDIF']]), 'analog: not on an Ultra'), M(188, 'main', 'Output', 'Default clock', list([[0, '44.1kHz'], [1, '48kHz']])), M(189, 'main', 'Output', 'AES boost', list(onOff)), M(270, 'main', 'Output', 'Output dither', list(onOff)),
  M(267, 'main', 'Word clock', 'Word clock in', list(named(['Internal', 'BNC', 'AES', 'ADAT'])), 'Without that input it stays on Internal'), M(268, 'main', 'Word clock', 'Phase in', num(0, 511, phase)), M(269, 'main', 'Word clock', 'Phase out', num(0, 511, phase)),
  M(190, 'main', 'SCSI', 'SCSI ID', list(range(0, 7).map((n) => [n, String(n)]))), M(191, 'main', 'SCSI', 'Termination', list([[0, 'on'], [1, 'off']])), M(192, 'main', 'SCSI', 'Avoid host on ID', list([[-1, 'none'], ...range(0, 6).map((n) => [n, String(n)]), [7, '7 (Mac)']])),
  M(193, 'main', 'Import', 'Combine L/R into stereo', list([[0, 'on'], [1, 'off']])), M(194, 'main', 'Import', 'Adjust Akai/Ensoniq loops', list(onOff)), M(195, 'main', 'Import', 'Foreign sampler SCSI ID', list([[-1, 'none'], ...range(0, 7).map((n) => [n, String(n)])])),
  M(199, 'midi', 'MIDI mode', 'MIDI mode', list(named(['omni', 'poly', 'multi']))), M(198, 'midi', 'MIDI mode', 'Basic channel', list(range(0, 31).map((n) => [n, String(n + 1)])), '17-32: with the MIDI expansion'),
  M(220, 'midi', 'Preferences', 'Receive program change', list(onOff)), M(221, 'midi', 'Preferences', 'Send program change', list(onOff)), M(222, 'midi', 'Preferences', 'Magic load preset', { ...list(MAGIC.options), dynamic: MAGIC.dynamic }, 'A program change to this preset loads a bank from disk over the memory. off is safest'),
  M(216, 'midi', 'Preferences', 'Velocity curve', list(range(0, 23).map((n) => [n, n ? String(n) : 'linear']))), M(217, 'midi', 'Preferences', 'Ctrl#7 sensitivity', num(0, 31)), M(218, 'midi', 'Preferences', 'Ctrl#7 curve', list(named(['linear', 'squared', 'logarithmic']))), M(219, 'midi', 'Preferences', 'Global pedal override', list(onOff)),
  ...['Pitch', 'Mod', 'Pressure', 'Pedal'].map((x, i) => M(201 + i, 'controls', 'Controllers', x, list(CC))), ...['Switch 1', 'Switch 2', 'Thumb (Switch 3)'].map((x, i) => M(205 + i, 'controls', 'Switches', x, list(FOOT))), ...[...'ABCDEFGH'].map((x, i) => M(208 + i, 'controls', 'Midi A to H', `Midi${x}`, list(CC))),
  M(244, 'effects', 'Effects', 'Effects', list([[0, 'Enabled'], [1, 'Bypassed']])), M(245, 'effects', 'Effects', 'Multimode effects', list([[-1, 'master settings'], ...range(0, 15).map((n) => [n, `preset on channel ${n + 1}`])])), M(200, 'effects', 'Effects', 'Effects control channel', list([[-1, 'off'], ...range(0, 15).map((n) => [n, String(n + 1)])]), 'The channel whose controllers reach the effects in multimode'),
  ...fx('p', 228, 236, 'effects', true).map(({ id, section, group, label, get, set, dynamic, key, kind, ...ui }) => M(id, section, group, label, ui)),
];
/** The settings as an EOS 4.70 starts with them. */
export function initMaster() {
  const d = new Uint8Array(2 * MASTER_IDS.length), START = { 185: 3, 187: 1, 190: 6, 191: 1, 192: -1, 193: 1, 194: 1, 195: -1, 201: 32, 202: 1, 203: 33, 204: 3, 206: 1, 207: 2, ...Object.fromEntries(range(0, 7).map((i) => [208 + i, 21 + i])), 217: 31, 218: 2, 220: 1, 221: 1, 228: 14, 229: 54, 230: 64, 232: 10, 233: 20, 234: 30, 235: 40, 236: 1, 238: 3, 240: 10, 241: 15, 242: 30 };
  for (const id of MASTER_IDS) masterSet(d, id, START[id] ?? 0);
  return d;
}
