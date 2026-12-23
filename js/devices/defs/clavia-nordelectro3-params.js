// Nord Electro 3, 3 HP and 4: the controls of a program (bits: clavia-nordelectro3-data.js). Names are the panel's; the order
// of every list and the formulas are read off the lamps, the display and the sound engine's values (docs/devices/clavia-nordelectro3.md).
import * as D from './clavia-nordelectro3-data.js';

const { range } = D;
const named = (list) => list.map((l, i) => [i, l]);
const lamp = { options: named(['Off', 'On']), control: 'switch' };
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;
const signed = (v, unit) => { const s = v.toFixed(1); return `${v > 0.04 ? '+' : ''}${s} ${unit}`; };
const TEN = { format: (v) => (v / 12.7).toFixed(1) };
const DB = { format: (v) => signed(((v - 64) * 15) / 64, 'dB') };
export const eqHz = (v) => (v <= 64 ? 200 * 5 ** (v / 64) : 1000 * 8 ** ((v - 64) / 63));
const HZ = { format: (v) => { const f = eqHz(v); return f < 1000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(2)} kHz`; } };

export const ORGANS = ['B3', 'Farf', 'VX'];
export const pianoTypes = (hp) => ['Grand', 'Upright', hp ? 'E Piano 1' : 'E Piano', hp ? 'E Piano 2' : 'Wurl', 'Clav/Hps', 'Samp Lib'];
export const FX1 = ['Tremolo 1', 'Tremolo 2', 'Tremolo 3', 'Pan 1', 'Pan 2', 'Pan 3', 'A-Wa', 'P-Wa', 'Ring Mod'];
export const FX2 = ['Phaser 1', 'Phaser 2', 'Phaser 3', 'Flanger 1', 'Flanger 2', 'Flanger 3', 'Chorus 1', 'Chorus 2', 'Chorus 3'];
export const AMPS = ['Small', 'JC', 'Twin', 'Comp', 'Rotary'];
export const REVERBS = ['Room', 'Stage', 'Hall', 'Stage Soft', 'Hall Soft'];
export const BARS = {
  b: ['Sub', 'Sub3', 'Fund', '2nd', '3rd', '4th', '5th', '6th', '8th'],
  f: ['Bass16', 'Str16', 'Flute8', 'Oboe8', 'Trmp8', 'Str8', 'Flute4', 'Str4', '2 2/3'],
  v: ["16'", "8'", "4'", "2'", 'II', 'III', 'IV', 'Sine', 'Triangle'],
};
const LETTER = ['b', 'f', 'v'];

const G = {
  program: 'Program', organ: 'Organ', bars1: 'Preset 1 / Lower: Drawbars', bars2: 'Preset 2 / Upper: Drawbars', more1: 'Preset 1 / Lower: Vibrato, Percussion', more2: 'Preset 2 / Upper: Vibrato, Percussion',
  piano: 'Piano', clav: 'Clavinet', env: 'Sample Envelope', eq: 'Equalizer', fx1: 'Effect 1', fx2: 'Effect 2', amp: 'Speaker / Comp', delay: 'Delay', verb: 'Reverb', rotary: 'Rotary Speed',
};

/** The controls of one model; hp: false, true or 'e4', as in the data module. */
export function paramsOf(F, hp) {
  const e4 = hp === 'e4';
  const out = [], read = (d, id) => D.get(d, F[id]);
  const add = (section, id, label, group, { field = id, ...more } = {}) => {
    const f = F[field];
    out.push({ key: id, id, label, group, offset: f.at >> 3, ...(section ? { section } : {}), ...(more.options ? {} : { min: 0, max: f.max }), get: (d) => D.get(d, f), set: (d, v) => D.set(d, f, v), ...more });
  };
  const when = (test) => ({ dynamic: (d) => (test(d) ? {} : { hidden: true }) });
  const organ = (n) => when((d) => read(d, 'organ') === n), type = (t) => when((d) => read(d, 'type') === t);
  const octave = { options: range(5).map((i) => [i, i > 2 ? `+${i - 2}` : String(i - 2)]) };

  add(null, 'inst', 'Instrument', G.program, { options: named(['Organ', 'Piano']), relayout: true });
  add(null, 'gain', 'Gain', G.program, TEN);

  add('organ', 'organ', 'Organ Model', G.organ, { options: named(ORGANS), relayout: true });
  add('organ', 'split', 'Split', G.organ, { ...lamp, help: 'Preset 1 on the left of the keyboard, preset 2 on the right' });
  add('organ', 'point', 'Upper Manual From', G.organ, { options: range(128).map((i) => [i, i < 127 ? noteName(i + 1) : 'nowhere']), help: 'Where preset 2 starts when Split is on' });
  ['B', 'F', 'V'].forEach((k, n) => add('organ', `sel${k}`, 'Preset', G.organ, { options: named(['1 / Lower', '2 / Upper']), ...organ(n), help: `The preset ${ORGANS[n]} plays, and the one the unit's panel sets. With Split on both play` }));
  for (const p of [1, 2]) {
    const bars = G[`bars${p}`], more = G[`more${p}`];
    LETTER.forEach((l, n) => BARS[l].forEach((label, i) => add('organ', `${l}${i + 1}${p}`, label, bars, l === 'f' ? { ...lamp, ...organ(n) } : { control: 'fader', help: 'Drawbar, 0-8', ...organ(n) })));
    if (e4) ['B', 'F', 'V'].forEach((k, n) => add('organ', `oct${k}${p}`, 'Octave Shift', bars, { ...octave, ...organ(n) }));
    else add('organ', `octave${p}`, 'Octave Shift', bars, octave);
    ['B', 'F', 'V'].forEach((k, n) => add('organ', `vib${k}On${p}`, 'Vibrato/Chorus', more, { ...lamp, ...organ(n) }));
    add('organ', `vibB${p}`, 'Mode', more, { options: named(['V1', 'C1', 'V2', 'C2', 'V3', 'C3']), help: 'V: vibrato, C: chorus', ...organ(0) });
    add('organ', `vibF${p}`, 'Mode', more, { options: named(['Light, slow', 'Light, fast', 'Heavy, slow', 'Heavy, fast']), help: 'The unit lights V1, C1, V2, C2 for these', ...organ(1) });
    add('organ', `perc${p}`, 'Percussion', more, { ...lamp, ...organ(0), ...(p === 1 ? { help: 'With Split on only the upper manual has percussion' } : {}) });
    add('organ', `percSoft${p}`, 'Percussion Soft', more, { ...lamp, ...organ(0) });
    add('organ', `percFast${p}`, 'Percussion Fast', more, { ...lamp, ...organ(0) });
    add('organ', `percThird${p}`, 'Percussion Third', more, { ...lamp, ...organ(0), help: 'Off: the 2nd harmonic' });
  }

  const TYPES = pianoTypes(hp), isSample = (d) => read(d, 'type') === 5;
  add('piano', 'type', 'Type', G.piano, { options: named(TYPES), relayout: true, ...(e4 ? { set: (d, v) => { D.set(d, F.type, v); D.setSoundId(F, d, 0); } } : {}) });
  if (e4) {
    add('piano', 'm', 'Model', G.piano, { control: 'list', options: range(50).map((i) => [i, String(i + 1)]), set: (d, v) => { D.set(d, F.m, v); D.setSoundId(F, d, 0); }, help: 'Which of those of this type in the unit. The unit does not tell their names over MIDI' });
    add('piano', 'soundId', 'Sound ID', G.piano, { field: 'x1', min: 0, max: 0xffffffff, control: 'number', input: 'number', generator: false, get: (d) => D.soundId(F, d), set: (d, v) => D.setSoundId(F, d, v), help: 'The number of the piano or sample. The unit looks for this one first, wherever it is in the list. 0: it goes by Type and Model' });
  } else range(6).forEach((t) => add('piano', `m${t}`, 'Model', G.piano, { control: 'list', options: range(50).map((i) => [i, String(i + 1)]), ...type(t), help: `Which ${TYPES[t]} of those in the unit. The unit does not tell their names over MIDI` }));
  add('piano', 'octPiano', 'Octave Shift', G.piano, { ...octave, ...when((d) => !isSample(d)) });
  add('piano', 'octSamp', 'Octave Shift', G.piano, { ...octave, ...type(5) });
  add('piano', 'mono', 'Mono', G.piano, lamp);
  if (hp) {
    add('piano', 'dynamics', 'Dynamics', G.piano, { options: named(['Normal', '1', '2', '3']), help: 'Higher: loud notes come easier' });
    add('piano', 'acoustics', 'Acoustics', G.piano, { options: named(['Off', 'String Res', 'Long Release', 'Long Release + String Res']) });
  }
  const PICKUPS = named(['CA: neck', 'CB: bridge', 'DA: both, in phase', 'DB: both, out of phase']);
  if (e4) add('piano', 'clavSel', 'Pick-up', G.clav, { options: [...PICKUPS, ...range(4).map((i) => [i + 4, String(i + 5)])], set: (d, v) => { D.set(d, F.clavSel, v); D.set(d, F.pickup, v); }, ...type(4), help: 'The unit\'s Clavinets have the first four' });
  else add('piano', 'pickup', 'Pick-up', G.clav, { options: PICKUPS, ...type(4) });
  for (const [id, label] of [['brill', 'Brilliant'], ['treble', 'Treble'], ['medium', 'Medium'], ['soft', 'Soft']]) add('piano', id, label, G.clav, { ...lamp, ...type(4) });
  add('piano', 'clav', 'Model Is A Clavinet', G.clav, { ...lamp, ...type(4), help: 'Off for a harpsichord: the unit sets it when it loads the model' });
  add('piano', 'attack', 'Attack', G.env, { options: named(['Normal', 'Slow At', 'Vel Dyn', 'Slow At + Vel Dyn']), ...type(5) });
  add('piano', 'release', 'Release', G.env, { options: named(['Normal', 'Rel 1: short', 'Rel 2: medium', 'Rel 1&2: long']), ...type(5) });

  const effect = (id, group, more = {}) => ['O', 'P'].forEach((k, piano) => add('fx', `${id}On${k}`, 'On', group, { ...lamp, ...when((d) => read(d, 'inst') === piano), help: 'Kept apart for organ and piano: this is the one in use now', ...more }));
  effect('eq', G.eq);
  add('fx', 'bass', 'Bass', G.eq, DB);
  add('fx', 'freq', 'Freq', G.eq, HZ);
  add('fx', 'mid', 'Gain', G.eq, DB);
  add('fx', 'high', 'Treble', G.eq, DB);
  effect('fx1', G.fx1);
  add('fx', 'fx1', 'Type', G.fx1, { options: named(FX1), relayout: true, help: 'A-Wa: follows the level. P-Wa: by the control pedal' });
  add('fx', 'rate1', 'Rate', G.fx1, { ...TEN, dynamic: (d) => (read(d, 'fx1') > 5 ? { label: 'Rate / Frequency' } : {}) });
  effect('fx2', G.fx2);
  add('fx', 'fx2', 'Type', G.fx2, { options: named(FX2) });
  add('fx', 'rate2', 'Rate', G.fx2, TEN);
  effect('amp', G.amp);
  add('fx', 'amp', 'Type', G.amp, { options: named(AMPS), relayout: true });
  add('fx', 'drive', 'Drive / Comp', G.amp, TEN);
  if (hp) {
    const delay = (d) => read(d, 'delay') === 1;
    add('fx', 'delay', 'Effect', G.verb, { options: named(['Reverb', 'Delay']), relayout: true });
    effect('verb', G.verb);
    add('fx', 'verb', 'Type', G.verb, { options: named(REVERBS), dynamic: (d) => (delay(d) ? { label: 'Feedback', options: range(5).map((i) => [i, String(i + 1)]) } : {}) });
    add('fx', 'wet', 'Dry / Wet', G.verb, TEN);
    add('fx', 'time', 'Delay Time', G.verb, { ...when(delay) });
    add('fx', 'pong', 'Ping Pong', G.verb, { ...lamp, ...when(delay) });
  } else {
    effect('verb', G.verb);
    add('fx', 'verb', 'Type', G.verb, { options: named(REVERBS) });
    add('fx', 'wet', 'Dry / Wet', G.verb, TEN);
  }
  add('fx', 'fast', 'Speed', G.rotary, { options: named(['Slow / Stop', 'Fast']), help: 'Heard with Speaker / Comp on Rotary' });
  add('fx', 'stop', 'Stop Mode', G.rotary, { ...lamp, help: 'The slow speed stops the rotors' });
  if (e4) for (const [id, label, what] of [['y1', 'Horn Stopped At', 'horn'], ['y2', 'Bass Stopped At', 'bass rotor']]) add('fx', id, label, G.rotary, { generator: false, help: `Where the ${what} stood when it stopped: the unit writes it` });
  return out;
}
export const LAYOUT = Object.values(G).map((group) => (group === G.bars1 || group === G.bars2 ? { group, wide: true } : { group }));
export const SECTIONS = [{ key: 'organ', label: 'Organ' }, { key: 'piano', label: 'Piano' }, { key: 'fx', label: 'Effects' }];
