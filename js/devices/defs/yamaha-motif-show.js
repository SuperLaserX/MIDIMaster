// Value texts of the Yamaha Motif ES line that follow a rule. The others are lists in the unit's own map (yamaha-motif-es-map.js).
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 2}`;
export function noteValue(text) {
  const m = /^\s*([A-Ga-g])([#b]?)\s*(-?\d)\s*$/.exec(text);
  if (!m) return null;
  const v = NOTES.indexOf(m[1].toUpperCase()) + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * (Number(m[3]) + 2);
  return v >= 0 && v < 128 ? v : null;
}
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const about = (middle, by = 1, digits = 0) => ({
  show: (v) => { const n = (v - middle) * by; return `${n > 0 ? '+' : ''}${n.toFixed(digits)}`; },
  parse: (t) => { const n = Number(String(t).replace(/\s/g, '')); return Number.isFinite(n) ? middle + Math.round(n / by) : null; },
});
const choice = (list, from = 0) => ({ options: (min, max) => list.map((l, i) => [i + from, l]).filter(([v]) => v >= min && v <= max) });
const by = (list, from = 0) => ({ show: (v) => list[v - from] ?? String(v) });
/** The controllers of the unit's assignable knobs, pedals and sliders by their numbers; "-" has no name on the unit. */
const CC = { 1: 'ModWheel', 2: 'Breath', 4: 'FootCtrl', 5: 'PortTime', 6: 'DataEnt', 7: 'MainVol', 10: 'Panpot', 11: 'Express', 16: 'General1', 17: 'General2', 18: 'General3', 19: 'General4', 64: 'Sustain', 65: 'PortaSw', 66: 'Sostenuto', 67: 'Soft', 71: 'Harmonic', 72: 'Release', 73: 'Attack', 74: 'Bright', 75: 'Decay', 84: 'PortaCtl', 91: 'Effect 1', 92: 'Effect 2', 93: 'Effect 3', 94: 'Effect 4', 95: 'Effect 5' };
export const ccText = (v) => (v === 0 || v === 32 ? `${v} off` : CC[v] ? `${v} ${CC[v]}` : String(v));
export const CATEGORIES = [['--', 'No category', ['-', '-', '-', '-']], ['Ap', 'Piano', ['A. piano', 'E. grand', 'Other']], ['Kb', 'Keyboard', ['E. piano', 'Clavi', 'Other']], ['Or', 'Organ', ['Electric', 'Pipe', 'Other']], ['Gt', 'Guitar / plucked', ['A. guitar', 'E. guitar', 'Plucked']],
  ['Ba', 'Bass', ['A. bass', 'E. bass', 'Synth']], ['St', 'Strings', ['Solo', 'Ensemble', 'Synth']], ['Br', 'Brass', ['Solo', 'Section', 'Synth']], ['Rp', 'Reed / pipe', ['Sax / reed', 'Pipe', 'Other']], ['Ld', 'Synth lead', ['Hard', 'Soft', '-']], ['Pd', 'Synth pad / choir', ['Bright', 'Soft', 'Choir']],
  ['Sc', 'Synth comping', ['Hard', 'Soft', '-']], ['Cp', 'Chromatic percussion', ['Mallet', 'Bell', 'Percussion']], ['Dr', 'Drum / percussion', ['Drums', 'Percussion', '-']], ['Se', 'Sound effect', ['Synth', 'Natural', '-']], ['Me', 'Musical effect', ['Motion', 'Hit', '-']], ['Co', 'Combination', ['Split', 'Sequence', '-']]];
export const subCategories = (c) => ['Not assigned', ...(CATEGORIES[c]?.[2] ?? ['-', '-', '-'])].slice(0, 4);
const SYNC = ['1/16', '1/8 triplet', '1/16 dotted', '1/8', '1/4 triplet', '1/8 dotted', '1/4', '1/2 triplet', '1/4 dotted', '1/2', '1/1 triplet', '1/2 dotted', '1/4 x4', '1/4 x5', '1/4 x6', '1/4 x7', '1/4 x8'];
const SOURCES = ['Pitch bend', 'Mod wheel', 'Mod wheel (2)', 'Aftertouch', 'Foot controller 1', 'Footswitch', 'Ribbon', 'Breath', 'Assign 1', 'Assign 2', 'Assign 2 (10)', 'Foot controller 2', 'Foot controller 2'];
const AFTER_FX = ['Common LFO speed', 'Common LFO depth 1', 'Common LFO depth 2', 'Common LFO depth 3', 'Portamento time', 'Element level', 'Element pan', 'Element key on delay', 'Element LFO speed', 'Element LFO pitch', 'Element LFO amplitude', 'Element LFO filter', 'Pitch coarse', 'Pitch fine', 'Pitch EG depth', 'Pitch EG hold', 'Pitch EG attack', 'Pitch EG decay 1', 'Pitch EG decay 2', 'Pitch EG release',
  'Amp EG attack', 'Amp EG decay 1', 'Amp EG decay 2', 'Amp EG release', 'Filter EG depth', 'Filter EG hold', 'Filter EG attack', 'Filter EG decay 1', 'Filter EG decay 2', 'Filter EG release', 'Filter cutoff', 'Filter resonance', 'HPF cutoff'];
export const DESTINATIONS = ['Off', 'Volume', 'Reverb send', 'Chorus send', ...['A', 'B'].flatMap((s) => Array.from({ length: 16 }, (_, i) => `Insertion ${s} ${i + 1}`)), ...AFTER_FX];
const OUT = ['L&R', ...[1, 3, 5, 7].map((n) => `as${n}&${n + 1}`)];
const pairsOut = (from) => [1, 3, 5, 7, 9, 11, 13].map((n, i) => [from + i, `outputs ${n}&${n + 1}`]);
const choiceOf = (list) => ({ options: (min, max) => list.filter(([v]) => v >= min && v <= max) });
const FOOT = ['Arpeggio switch', 'Arpeggio hold', 'Play / stop', 'Program +1', 'Program -1', 'Octave reset'];
const sixteen = (name) => Array.from({ length: 16 }, (_, i) => `${name} ${i + 1}`);
const MOVES = ['Off', ...['low', 'low mid', 'mid', 'high mid', 'high'].flatMap((b) => ['gain', 'frequency', 'Q'].map((w) => `EQ ${b} ${w}`)), ...sixteen('Master effect'), ...sixteen('Reverb'), 'Reverb return', 'Reverb pan', ...sixteen('Chorus'), 'Chorus return', 'Chorus pan', 'Chorus to reverb', 'Arpeggio unit multiply', 'Arpeggio velocity', 'Arpeggio gate time', 'Arpeggio quantize value', 'Arpeggio quantize strength', 'Arpeggio swing', 'Tempo',
  'Amp EG attack', 'Amp EG decay', 'Amp EG sustain', 'Amp EG release', 'Filter EG attack', 'Filter EG decay', 'Filter EG release', 'Filter EG depth', 'Cutoff', 'Resonance'];
/** The unit's frequencies: of the element, key and part equalizers (0-255), and of the master equalizer. */
const FREQS = '50.1 51.2 52.3 53.3 54.4 56.1 58.3 60.4 62.5 64.7 66.8 69.0 71.1 73.3 75.4 77.5 79.7 81.8 84.0 86.1 88.2 90.4 92.5 94.7 96.8 99.0 101.1 103.2 105.4 107.5 109.7 114.0 118.2 122.5 126.8 131.1 135.4 139.7 143.9 148.2 152.5 156.8 161.1 165.4 169.6 173.9 178.2 182.5 186.8 191.1 195.3 199.6 203.9 208.2 212.5 216.8 222.8 231.3 239.9 248.5 257.0 265.6 274.2 282.7 291.3 299.9 308.4 317.0 325.6 334.1 342.7 351.3 359.8 368.4 377.0 385.5 394.1 402.7 411.3 419.8 428.4 437.0 452.4 469.5 486.6 503.8 520.9 538.1 555.2 572.3 589.5 606.6 623.7 640.9 658.0 675.1 692.3 709.4 726.5 743.7 760.8 778.0 795.1 812.2 829.4 846.5 863.6 884.2 918.5 952.7 987.0 1.02k 1.06k 1.09k 1.12k 1.16k 1.19k 1.23k 1.26k 1.30k 1.33k 1.36k 1.40k 1.43k 1.47k 1.50k 1.54k 1.57k 1.60k 1.64k 1.67k 1.71k 1.74k 1.80k 1.86k 1.93k 2.00k 2.07k 2.14k 2.21k 2.28k 2.34k 2.41k 2.48k 2.55k 2.62k 2.69k 2.76k 2.82k 2.89k 2.96k 3.03k 3.10k 3.17k 3.24k 3.30k 3.37k 3.44k 3.51k 3.65k 3.78k 3.92k 4.06k 4.19k 4.33k 4.47k 4.61k 4.74k 4.88k 5.02k 5.15k 5.29k 5.43k 5.57k 5.70k 5.84k 5.98k 6.11k 6.25k 6.39k 6.53k 6.66k 6.80k 6.94k 7.13k 7.40k 7.68k 7.95k 8.23k 8.50k 8.77k 9.05k 9.32k 9.60k 9.87k 10.1k 10.4k 10.7k 11.0k 11.2k 11.5k 11.8k 12.1k 12.3k 12.6k 12.9k 13.2k 13.4k 13.7k 14.0k'.split(' ');
const FREQ = (v) => { const x = FREQS[Math.max(0, Math.min(FREQS.length - 1, v - 46))]; return x.endsWith('k') ? `${x.slice(0, -1)} kHz` : `${x} Hz`; };
const BAND = '32 36 40 45 50 56 63 70 80 90 100 110 125 140 160 180 200 225 250 280 315 355 400 450 500 560 630 700 800 900 1.0k 1.1k 1.2k 1.4k 1.6k 1.8k 2.0k 2.2k 2.5k 2.8k 3.2k 3.6k 4.0k 4.5k 5.0k 5.6k 6.3k 7.0k 8.0k 9.0k 10k 11k 12k 14k 16k'.split(' ').map((x) => (x.endsWith('k') ? `${x.slice(0, -1)} kHz` : `${x} Hz`));
const PITCH_LIST = '-200 -199 -198 -197 -196 -195 -194 -193 -192 -191 -190 -185 -180 -175 -170 -165 -160 -155 -150 -145 -140 -135 -130 -125 -120 -115 -110 -105 -104 -103 -102 -101 -100 -99 -98 -97 -96 -95 -90 -85 -80 -75 -70 -65 -60 -55 -50 -45 -40 -35 -30 -25 -20 -15 -10 -9 -8 -7 -6 -5 -4 -3 -2 -1 0 1 2 3 4 5 6 7 8 9 10 15 20 25 30 35 40 45 50 55 60 65 70 75 80 85 90 95 96 97 98 99 100 101 102 103 104 105 110 115 120 125 130 135 140 145 150 155 160 165 170 175 180 185 190 192 193 194 195 196 197 198 199 200'.split(' ').map(Number);
const PITCH_FOLLOW = (v) => PITCH_LIST[v] ?? 0;
const panValue = (t) => { const m = /^\s*([LRlr])\s*(\d+)/.exec(t); return m ? 64 + (/l/i.test(m[1]) ? -1 : 1) * Number(m[2]) : /^\s*[Cc0]/.test(t) ? 64 : null; };
/** The nearest value of a scale whose texts run up ("440 Hz", "1.2 kHz"). */
const nearest = (show, from, to) => (t) => {
  const hz = (x) => { const m = /(-?[\d.]+)\s*(k?)/i.exec(x); return m ? Number(m[1]) * (m[2] ? 1000 : 1) : NaN; }, want = hz(t);
  if (!Number.isFinite(want)) return null;
  let best = from;
  for (let v = from; v <= to; v++) if (Math.abs(hz(show(v)) - want) < Math.abs(hz(show(best)) - want)) best = v;
  return best;
};
const FOLLOW = (v) => signed(v === 127 ? 200 : Math.sign(v - 64) * Math.floor(3.125 * Math.abs(v - 64) + 0.5)), BANDS = (v) => BAND[v - 4] ?? String(v);
export const FORMATS = {
  n: {}, on: choice(['off', 'on']), gain12: { show: (v) => `${signed(v - 64)} dB`, parse: (t) => 64 + Math.round(parseFloat(t)) },
  altPan: { show: (v) => (v === 64 ? '0' : v < 64 ? `L${64 - v}` : `R${v - 64}`), parse: panValue }, 64: about(64), 128: about(128), note: { show: noteText, parse: noteValue },
  pan: { show: (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`), parse: panValue },
  one: { show: (v) => String(v + 1), parse: (t) => Number(t) - 1 }, tenth: { show: (v) => (v / 10).toFixed(1), parse: (t) => Math.round(10 * Number(t)) },
  detune: { show: (v) => `${v > 128 ? '+' : ''}${((v - 128) / 10).toFixed(1)} Hz`, parse: (t) => 128 + Math.round(10 * parseFloat(t)) },
  mono: choice(['mono', 'poly']), assign: choice(['single', 'multi']), porta: choice(['fingered', 'full time']), portaTime: choice(['rate 1', 'time 1', 'rate 2', 'time 2']), phase: choice(['0°', '90°', '120°', '180°', '240°', '270°']),
  arpHold: choice(['sync off', 'off', 'on']), arpUnit: choice(['50%', '66%', '75%', '100%', '133%', '150%', '200%']), arpKey: choice(['sort', 'thru', 'direct', 'sort + direct', 'thru + direct']), arpVel: choice(['original', 'thru']), arpChange: choice(['realtime', 'measure']),
  quant: choice(['1/32', '1/16 triplet', '1/16', '1/8 triplet', '1/8', '1/4 triplet', '1/4']), percent: { show: (v) => `${v}%`, parse: (t) => parseInt(t, 10) },
  knobs: choice(['Pan', 'Tone', 'Assign', 'Master EQ', 'Master effect', 'Arpeggio effects', 'Volume']), sync: choice(SYNC, 5), clfo: choice(['triangle', 'triangle +', 'saw up', 'saw down', 'square 1/4', 'square 1/3', 'square', 'square 2/3', 'square 3/4', 'trapezoid', 'S/H 1', 'S/H 2', 'user']),
  tuning: choice(['Equal temperament', 'Pure major', 'Pure minor', 'Werckmeister', 'Kirnberger', 'Vallotti & Young', '1/4 shift', '1/4 tone', '1/8 tone', 'Indian', 'Arabic 1', 'Arabic 2', 'Arabic 3']), root: choice(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']),
  segment: choice(['attack', 'attack + decay', 'decay', 'attack + release', 'all']), reset: choice(['off', 'each on', '1st on']), lfoDest: choice(['amplitude', 'pitch', 'filter', 'resonance', 'pan', 'element LFO speed']), lfoSteps: choice([2, 3, 4, 6, 8, 12, 16].map(String)), slope: choice(['off', 'up', 'down', 'up & down']),
  elfo: choice(['saw', 'triangle', 'square']), insertion: choice(['thru', 'insertion A', 'insertion B']), connect: choice(['A and B parallel', 'A to B', 'B to A']), source: { options: () => [0, 1, 3, 4, 12, 5, 6, 7, 8, 9].map((v) => [v, SOURCES[v]]) }, dest: choice(DESTINATIONS),
  waveBank: choice(['preset', 'user', '(2)']), keySound: choice(['preset wave', 'voice', 'user wave', '(3)']), filter: { options: () => ['LPF24D', 'LPF24A', 'LPF18', 'LPF18s', 'LPF12', 'LPF6', 'HPF24D', 'HPF12', 'BPF12D', 'BPF12D (9)', 'BPFw', 'BPF6', 'BEF12', 'BEF6', 'Dual LPF', 'Dual HPF', 'Dual BPF', 'Dual BEF', 'Dual BEF (18)', 'LPF12 + BPF6', 'LPF12 + BPF6 (20)', 'thru'].map((t, i) => [i, t]).filter(([i]) => ![9, 18, 20].includes(i)) },
  eqType: choice(['low / high shelf', 'parametric', 'boost 6 dB', 'boost 12 dB', 'boost 18 dB', 'thru']), hold127: { show: (v) => (v === 127 ? 'hold' : String(v)) }, off0: { show: (v) => (v ? String(v) : 'off') },
  shelf: choice(['shelving', 'peaking']), cc: { options: (min, max) => Array.from({ length: max - min + 1 }, (_, i) => [min + i, ccText(min + i)]) }, ribbon: choice(['hold', 'reset']), arpChannel: choice([...Array.from({ length: 16 }, (_, i) => String(i + 1)), 'keyboard channel']),
  arp: { show: (v) => (v < 8192 ? `Preset ${v + 1}` : `User ${v - 8191}`), parse: (x) => { const m = /(user|usr|u)?\D*(\d+)/i.exec(x); return m ? Number(m[2]) - 1 + (m[1] ? 8192 : 0) : null; } },
  tune: { show: (v) => `${v > 1024 ? '+' : ''}${((v - 1024) / 10).toFixed(1)} cents`, parse: (x) => 1024 + Math.round(10 * parseFloat(x)) },
  freq: { show: FREQ, parse: nearest(FREQ, 46, 255) }, bandFreq: { show: BANDS, parse: nearest(BANDS, 4, 58) }, follow: { show: FOLLOW, parse: nearest(FOLLOW, 0, 127) }, pitchFollow: { show: (v) => signed(PITCH_FOLLOW(v)), parse: nearest((v) => signed(PITCH_FOLLOW(v)), 0, 127) },
  output: choiceOf([[0, 'L&R'], [8, 'assignable L&R'], ...pairsOut(9), [64, 'assignable L'], [65, 'assignable R'], ...Array.from({ length: 14 }, (_, i) => [66 + i, `output ${i + 1}`])]), partOutput: choiceOf([[0, 'L&R'], [8, 'assignable L&R'], ...pairsOut(9), [64, 'assignable L'], [65, 'assignable R'], ...Array.from({ length: 14 }, (_, i) => [66 + i, `output ${i + 1}`]), [127, 'as the drum voice']]),
  receive: { options: () => [...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), [127, 'off']] }, channel: choice(Array.from({ length: 16 }, (_, i) => String(i + 1))), basic: { options: (min, max) => Array.from({ length: max - min + 1 }, (_, i) => [min + i, min + i < 16 ? String(min + i + 1) : 'off']) },
  '64dB': { show: (v) => `${signed(v - 64)} dB`, parse: (t) => 64 + Math.round(parseFloat(t)) }, ms10: { show: (v) => `${(v / 10).toFixed(1)} ms`, parse: (t) => Math.round(10 * parseFloat(t)) }, tenthMs: { show: (v) => `${(v / 10).toFixed(1)} ms`, parse: (t) => Math.round(10 * parseFloat(t)) },
  zeroOff: { show: (v) => (v ? String(v) : 'off') }, plgPart: { options: (min, max) => [...Array.from({ length: 16 }, (_, i) => [i, `part ${i + 1}`]), [127, 'off']].filter(([v]) => v >= min && v <= max) },
  octave: { show: (v) => signed(v - 64) }, breath: choice(['thru', 'soft', 'hard', 'wide']), velocity: choice(['normal', 'soft', 'hard', 'wide', 'fixed']), power: choice(['performance', 'voice (user 1)', 'voice (preset 1)', 'GM', 'last', 'master', 'multi']), ctrlReset: choice(['hold', 'reset']), gain: choice(['0 dB', '+6 dB']), input: choice(['mic', 'line']), ccMode: choice(['1', '2']), port: choice(['MIDI', 'USB', 'mLAN']),
  masterMode: choice(['Voice', 'Performance', 'Pattern', 'Song']), knobsZone: choice(['Pan', 'Tone', 'Assign', 'Master EQ', 'Master effect', 'Arpeggio effects', 'Zone', 'Volume']), audio: choice(['L mono', 'R mono', 'L+R mono', 'stereo']),
  footswitch: { options: (min, max) => Array.from({ length: max - min + 1 }, (_, i) => [min + i, FOOT[min + i - 96] ?? ccText(min + i)]) }, assignDest: choice(MOVES),
  category: { options: () => CATEGORIES.map((c, i) => [i, c[1]]) },
};
export { about, choice, signed, by, OUT };
