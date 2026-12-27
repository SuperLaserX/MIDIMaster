// Value texts of the Yamaha MOX and the units after it, beside those of the Motif ES line (yamaha-motif-show.js).
import { about, choice, ccText } from './yamaha-motif-show.js';

const list = (pairs) => ({ options: (min, max) => pairs.filter(([v]) => v >= min && v <= max) });
/** Main and sub categories of voices and of performances. */
export const VOICE_CATEGORIES = [['Acoustic piano', ['Acoustic piano', 'Layer', 'Modern', 'Vintage', 'Arpeggio']], ['Keyboard', ['Electric piano', 'FM piano', 'Clavi', 'Synth', 'Arpeggio']], ['Organ', ['Tone wheel', 'Combo', 'Pipe', 'Synth', 'Arpeggio']], ['Guitar', ['Acoustic', 'Electric clean', 'Electric distortion', 'Synth', 'Arpeggio']],
  ['Bass', ['Acoustic', 'Electric', 'Synth', 'Arpeggio']], ['Strings', ['Solo', 'Ensemble', 'Pizzicato', 'Synth', 'Arpeggio']], ['Brass', ['Solo', 'Brass ensemble', 'Orchestra', 'Synth', 'Arpeggio']], ['Sax / woodwind', ['Saxophone', 'Flute', 'Woodwind', 'Reed / pipe', 'Arpeggio']],
  ['Synth lead', ['Analog', 'Digital', 'Hip hop', 'Dance', 'Arpeggio']], ['Synth pad / choir', ['Analog', 'Warm', 'Bright', 'Choir', 'Arpeggio']], ['Synth comping', ['Analog', 'Digital', 'Fade', 'Hook', 'Arpeggio']], ['Chromatic percussion', ['Mallet percussion', 'Bell', 'Synth bell', 'Pitched drum', 'Arpeggio']],
  ['Drum / percussion', ['Drums', 'Percussion', 'Synth', 'Arpeggio']], ['Sound effect', ['Moving', 'Ambient', 'Nature', 'Sci-fi', 'Arpeggio']], ['Musical effect', ['Moving', 'Ambient', 'Sweep', 'Hit', 'Arpeggio']], ['Ethnic', ['Bowed', 'Plucked', 'Struck', 'Blown', 'Arpeggio']], ['Vocoder', []], ['No category', []]];
export const PERFORMANCE_CATEGORIES = [['Rock / pops', ['Top 40', 'Classic rock', 'Hard rock', 'Country', 'Blues', 'Folk', 'Ballad', 'Film']], ['R&B / hip hop', ['Hip hop', 'Modern R&B', 'Classic R&B', 'Funk']], ['Electronic', ['Techno', 'Trance', 'Dance pop / house', 'Breakbeats / drum & bass', 'Chillout / ambient']],
  ['Jazz', ['Swing', 'Modern jazz', 'Smooth jazz', 'Jazz funk', 'Club jazz']], ['World', ['Latin', 'Reggae / dancehall', 'Ethnic / world']], ['Splits & layers', ['Piano', 'Organ', 'Synth', 'Symphonic', 'Strings', 'Woodwind', 'Brass', 'Guitar', 'Bass', 'Chromatic percussion', 'Pad']], ['FX', ['Sequence', 'Hard', 'Soft', 'Sound effect']], ['No category', []]];
/** The sub categories to choose from; the last one is "none". */
export const subOptions = (table, main) => { const l = table[main]?.[1] ?? []; return [...l.map((t, i) => [i, t]), [l.length, 'none']]; };

const NOTES = ['1/16', '1/8 triplet', '1/16 dotted', '1/8', '1/4 triplet', '1/8 dotted', '1/4', '1/2 triplet', '1/4 dotted', '1/2', '1/1 triplet', '1/2 dotted', ...[4, 5, 6, 7, 8, 16, 32, 64].map((n) => `1/4 x${n}`)];
const AF = { 86: 'A.Func 1', 87: 'A.Func 2' };
const cc = (v) => (AF[v] ? `${v} ${AF[v]}` : v === 6 ? '6 Data entry MSB' : v === 38 ? '38 Data entry LSB' : v >= 80 && v < 84 ? `${v} General ${v - 75}` : ccText(v));
const FOOT = ['Arpeggio switch', 'Play / stop', 'Program +1', 'Program -1', 'Octave reset'];
const gain = (v) => { const x = (v - 64) * 0.375; return `${x > 0 ? '+' : ''}${x.toFixed(2)} dB`; };
const banks = (presets) => [...Array.from({ length: presets }, (_, i) => [i, `Preset ${i + 1}`]), ...[1, 2, 3].map((n) => [presets + n - 1, `User ${n}`]), [12, 'Preset drums'], [13, 'User drums'], [14, 'GM'], [15, 'GM drums']];
const controls = (name) => ({ options: (min, max) => Array.from({ length: max - min + 1 }, (_, i) => [min + i, name(min + i)]) });
const channels = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
const Q = [0.7, 1.0, 1.3, 1.6, 1.9, 2.3, 2.6, 2.9, 3.2, 3.5, 3.8, 4.1, 4.4, 4.7, 5.0, 5.4, 5.7, 6.0, 6.3, 6.6, 6.9, 7.2, 7.5, 7.8, 8.1, 8.5, 8.8, 9.1, 9.4, 9.7, 10.0, 10.3];
export const FILTERS = ['LPF24D', 'LPF24A', 'LPF18', 'LPF18s', 'LPF12 + HPF12', 'LPF6 + HPF12', 'HPF24D', 'HPF12', 'BPF12D', null, 'BPFw', 'BPF6', 'BEF12', 'BEF6', 'Dual LPF', 'Dual HPF', 'Dual BPF', 'Dual BEF', null, 'LPF12 + BPF6', null, 'thru'];
/** What a controller set moves after the settings of the insertion effects. */
const MOVES = ['Volume', 'Reverb send', 'Chorus send', 'Common LFO speed', 'Common LFO depth 1', 'Common LFO depth 2', 'Common LFO depth 3', 'Portamento time', 'Element level', 'Element pan', 'Element key on delay', 'Element LFO speed', 'Element LFO pitch', 'Element LFO amplitude', 'Element LFO filter', 'Pitch coarse', 'Pitch fine', 'Pitch EG depth', 'Pitch EG hold', 'Pitch EG attack', 'Pitch EG decay 1', 'Pitch EG decay 2', 'Pitch EG release',
  'Amp EG attack', 'Amp EG decay 1', 'Amp EG decay 2', 'Amp EG release', 'Filter EG depth', 'Filter EG hold', 'Filter EG attack', 'Filter EG decay 1', 'Filter EG decay 2', 'Filter EG release', 'Filter cutoff', 'Filter resonance', 'HPF cutoff', 'Mono / poly'];
const SETTINGS = [...['A', 'B'].flatMap((s) => Array.from({ length: 16 }, (_, i) => `Insertion ${s} ${i + 1}`)), ...Array.from({ length: 32 }, (_, i) => `Vocoder ${i + 1}`)];
export const DESTINATIONS = ['Off', ...SETTINGS, ...MOVES], LFO_DESTINATIONS = [...SETTINGS, 'Amplitude', 'Pitch', 'Filter', 'Resonance', 'Pan', 'Element LFO speed'];

const POWER = ['performance', 'voice (user 1)', 'voice (preset 1)', 'voice (GM)', 'master'];
export const FORMATS = {
  gainQ: { show: gain, parse: (t) => 64 + Math.round(parseFloat(t) / 0.375) }, qList: { show: (v) => Q[v]?.toFixed(1) ?? String(v), parse: (t) => { const n = parseFloat(t); return Number.isFinite(n) ? Q.reduce((b, x, i) => (Math.abs(x - n) < Math.abs(Q[b] - n) ? i : b), 0) : null; } },
  vcat: { options: () => VOICE_CATEGORIES.map(([t], i) => [i, t]) }, pcat: { options: () => PERFORMANCE_CATEGORIES.map(([t], i) => [i, t]) },
  knobUp: choice(['Cutoff, resonance, filter EG depth, portamento time', 'Attack, decay, sustain, release', 'Volume, pan, assign 1, assign 2']), knobLow: choice(['Equalizer', 'Chorus and reverb', 'Arpeggio and tempo']),
  func: choice(['momentary', 'latch']), root: choice(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']), connect4: choice(['A and B parallel', 'A to B', 'B to A', 'vocoder']), connect3: { options: () => [[1, 'A to B'], [2, 'B to A']] },
  source: { options: () => [[0, 'Pitch bend'], [1, 'Mod wheel'], [3, 'Aftertouch'], [4, 'Foot controller 1'], [12, 'Foot controller 2'], [5, 'Footswitch'], [6, 'Ribbon'], [7, 'Breath'], [8, 'Assign 1'], [9, 'Assign 2'], [13, 'A.Func 1'], [14, 'A.Func 2']] },
  tempo: choice(NOTES, 5), play: choice(['loop', 'one shot']), selected: choice(['ARP 1', 'ARP 2', 'ARP 3', 'ARP 4', 'ARP 5', 'ARP 6']), arpUnit: choice(['50%', '66%', '75%', '100%', '133%', '150%', '200%']), arpTicks: choice(['1/32', '1/16 triplet', '1/16', '1/8 triplet', '1/8', '1/4 triplet', '1/4'], 1), arpSync: choice(['off', '1/32', '1/16 triplet', '1/16', '1/8 triplet', '1/8', '1/4 triplet', '1/4']),
  trigger: choice(['gate', 'toggle']), xa: choice(['normal', 'legato', 'key off sound', 'wave cycle', 'wave random', 'all A.Func off', 'A.Func 1 on', 'A.Func 2 on']), filterX: { options: (min, max) => FILTERS.map((t, i) => [i, t]).filter(([v, t]) => t && v >= min && v <= max) },
  arpTx: { options: (min, max) => [...channels, [16, 'keyboard channel']].filter(([v]) => v >= min && v <= max) }, part: choice(['both', 'lower', 'upper']), usb: choice(['1 & 2', '3 & 4']), partRx: list([...channels, [127, 'off']]),
  ccOff: controls(cc), footswitch: controls((v) => FOOT[v - 96] ?? cc(v)), masterMode: choice(['Voice', 'Performance', 'Pattern', 'Song']),
  curve: choice(['1', '2', '3', '4', '5']), usbMode: choice(['VST', '2 stereo recordings', '1 stereo recording']), velocity: choice(['normal', 'soft', 'hard', 'wide', 'fixed']), basic: list([...channels, [16, 'all (omni)'], [127, 'off']]), keyboard: list([...channels, [127, 'off']]), port: { options: () => [[0, 'MIDI'], [1, 'USB']] },
  popup: choice(['off', '1 s', '1.5 s', '2 s', '3 s', '4 s', '5 s', 'keep']), power: choice(POWER), sleep: choice(['off', '5 min', '10 min', '15 min', '30 min', '60 min', '120 min']), interval: choice(Array.from({ length: 19 }, (_, i) => `${i < 10 ? 10 * i : 100 * (i - 9)} ms`)), lcd: choice(['normal', 'reverse']),
  pedal: choice(['foot controller 3 (half damper on)', 'foot controller 3 (half damper off)', 'foot switch 4 / 5']), creatorBank: list(banks(8)), program: { options: () => Array.from({ length: 128 }, (_, i) => [i, `${String(i + 1).padStart(3, '0')} (${'ABCDEFGH'[i >> 4]}${String((i & 15) + 1).padStart(2, '0')})`]) },
  clickSound: choice(Array.from({ length: 10 }, (_, i) => `Type ${i + 1}`)), click: choice(['off', 'recording', 'recording and play', 'all']), beat: choice(['1/16', '1/8', '1/4', '1/2', '1/1']), count: { options: () => Array.from({ length: 9 }, (_, i) => [i, i ? `${i} measure${i > 1 ? 's' : ''}` : 'off']) }, quantize: choice(['1/1', '1/2', '1/4', '1/8', '1/16']), chase: choice(['off', 'program change', 'program change, pitch bend, controllers', 'all']), clock: choice(['internal', 'external', 'auto', 'MTC']), control: choice(['off', 'in', 'out', 'in and out']),
  daw: choice(['Cubase', 'Logic Pro', 'Digital Performer', 'SONAR']), dawProgram: choice(['remote', 'program change', 'auto']), config: { options: () => Array.from({ length: 7 }, (_, i) => [i, i ? `configuration ${i}` : 'none']) }, tracks: choice(['all off', 'all on']),
  contrast: { show: (v) => String(v + 1), parse: (t) => Number(t) - 1 }, micLine: choice(['mic', 'line']), tuning: choice(['Equal temperament', 'Pure major', 'Pure minor', 'Werckmeister', 'Kirnberger', 'Vallotti & Young', '1/4 shift', '1/4 tone', '1/8 tone', 'Indian', 'Arabic 1', 'Arabic 2', 'Arabic 3']),
};
const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
/** What an MX voice's controllers and LFO boxes reach: one insertion effect, no vocoder, no high-pass filter. */
export const MX_REACH = { dest: [...span(0, 16), ...span(65, 99), 101], drum: [...span(0, 16), 65, 66, 67], lfoDest: [...span(0, 15), ...span(64, 69)] };
/** What the MX shows in another way: five filter types, two waves of the element LFO, one basic channel, what its four knobs do. */
export const MX_FILTERS = { 0: 'LPF24D', 2: 'LPF18', 4: 'LPF12', 5: 'LPF6', 21: 'thru' };
export const MX_FORMATS = {
  filterX: { options: () => Object.entries(MX_FILTERS).map(([v, t]) => [Number(v), t]) }, basic: list([...channels, [127, 'off']]), knobSet: choice(['Cutoff, resonance, chorus, reverb', 'Attack, decay, sustain, release', 'Volume, pan, assign 1, assign 2']), keyMode: choice(['single: part 1', 'layer: parts 1 and 2', 'split: parts 1 and 2']),
  source: { options: () => [[0, 'Pitch bend'], [1, 'Mod wheel'], [3, 'Aftertouch'], [4, 'Foot controller 1'], [12, 'Foot controller 2'], [5, 'Footswitch'], [6, 'Ribbon'], [7, 'Breath'], [8, 'Assign 1'], [9, 'Assign 2'], [13, 'A.Func 1'], [14, 'A.Func 2']] },
  voiceMain: list(VOICE_CATEGORIES.map(([t], i) => [i, t]).filter(([i]) => i !== 12 && i !== 16)), drumMain: list([[12, VOICE_CATEGORIES[12][0]], [17, VOICE_CATEGORIES[17][0]]]), insertion: choice(['thru', 'insertion effect', 'second input (no preset uses it)']), knobParts: choice(['part selected', 'keyboard parts 1 and 2 together']),
};
/** What the MOXF shows in another way: a ninth preset bank, controller 31, a power on mode of its own, waves of the flash module. */
const ccF = (v) => (v === 31 ? '31 EG sustain' : cc(v));
export const MOXF_FORMATS = { ccOff: controls(ccF), footswitch: controls((v) => FOOT[v - 96] ?? ccF(v)), creatorBank: list(banks(9)), power: choice([...POWER, 'what STORE with ENTER kept']), waveBank: choice(['preset', 'user (flash module)']) };
