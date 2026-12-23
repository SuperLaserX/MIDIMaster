// Nord Stage Classic and Stage EX: the controls of a program and of a synth sound (bits: clavia-nordstage-data.js).
// Names, lists and texts are the ones the OS shows (docs/devices/clavia-nordstage.md).
import * as D from './clavia-nordstage-data.js';
import * as T from './clavia-nordstage-texts.js';
import { getBits, setBits } from './clavia-nord-dump.js';
import { programList } from '../generic/program-list.js';

const { range } = D;
const named = (list) => list.map((l, i) => [i, l]);
const OFF_ON = named(['Off', 'On']);
const lamp = { options: OFF_ON, control: 'switch' };
const show = (list) => ({ format: (v) => list[v] ?? String(v) });
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const SOURCES = { options: named(['Organ', 'Piano', 'Synth']) };
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
export const PANELS = ['A', 'B'];
export const MODELS = ['B3', 'V-Type', 'F-Type'];
export const PIANOS = ['E.Piano', 'Wurl', 'Clav/Hps', 'A.Grand', 'A.Upright', 'E.Grand'];
/** What the unit keeps beside a piano category: the instrument's own type (Clavinet pickups only for type 4). */
export const PIANO_KIND = [0, 3, 4, 5, 6, 1];
export const WAVE_KINDS = ['Digital', 'FM', 'Analog'];
export const BANKS = ['Bass', 'Pad', 'Synth'];
const SPLITS = ['F2', 'C3', 'F3', 'C4', 'F4', 'C5', 'F5', 'C6', 'F6', 'C7'];
const BARS = [
  ['Sub', 'Sub3', 'Fund', '2nd', '3rd', '4th', '5th', '6th', '8th'],
  ['Sub', 'Sub3', 'Fund', '2nd', '5th', '3-4-8th', '7th bar', 'Mix 1', 'Mix 2'],
  ['Bas16', 'Str16', 'Flute8', 'Oboe8', 'Trmp8', 'Str8', 'Flute4', 'Str4', '2 2/3'],
];
const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"];
export const MORPHS = ['Wheel', 'Control Pedal', 'Aftertouch'];

export const G = {
  split: 'Keyboard Zones', panels: 'Panels', sounds: 'Synth Sounds', out: 'Outputs', rotor: 'Rotor', comp: 'Compressor', rev: 'Reverb', rotorMorph: 'Rotor Speed Morph',
  organ: 'Organ', bars: 'Drawbars', stops: 'Register Selectors', perc: 'Percussion', vib: 'Organ Vibrato',
  piano: 'Piano', clav: 'Clavinet',
  synth: 'Synth', osc: 'Oscillators', filter: 'Filter', mod: 'Mod Envelope', amp: 'Amp Envelope', voice: 'Voices', eq: 'Equalizer',
  fx1: 'Effect 1', fx2: 'Effect 2', delay: 'Delay', sim: 'AmpSim / EQ',
  ext: 'Extern', extValues: 'Extern Values', extSend: 'Extern Sends',
};
const morphGroup = (n) => `Morph: ${MORPHS[n]}`;
/** Values the OS keeps but never uses, and marks it sets by itself (shown by comparing what reaches the sound engine). */
export const UNUSED = { P: ['1:0', '3:8', '3:10', '8:8', '8:11'], panel: ['2:59', '4:10', '5:12', '5:27', '5:28', '5:29', '5:30', '6:7', '6:13', '7:0', '7:25', '9:0'] };

const model = (d) => D.read(d, 'P', '3:0');

/** Adds controls of one scope ('P' program, 'A' / 'B' panel, 'S' synth sound) to `out`. */
function adder(out, scope, suffix) {
  return (section, id, key, label, group, more = {}) => {
    const f = D.field(scope, id);
    out.push({
      key: key + suffix, label, group, scope, id, offset: f.at >> 3, ...(section ? { section: section + (scope === 'P' || scope === 'S' ? '' : suffix) } : {}),
      ...(more.options ? {} : { min: 0, max: f.max }), get: (d) => getBits(d, f), set: (d, v) => setBits(d, f, v), ...more,
    });
  };
}

/** What the wave number means follows the category. */
const waves = (scope) => (d) => ({ options: named(T.WAVES[D.read(d, scope, '5:9')] || T.WAVES[0]) });
const TEN = show(T.SCALE);

function synthParams(add, scope, sec) {
  const cat = (d, v) => { D.write(d, scope, '5:9', v); const n = T.WAVES[v].length; if (D.read(d, scope, '5:10') >= n) D.write(d, scope, '5:10', 0); };
  add(sec, '5:9', 'waveKind', 'Category', G.osc, { options: named(WAVE_KINDS), relayout: true, set: cat });
  add(sec, '5:10', 'wave', 'Waveform', G.osc, { options: named(T.WAVES[0]), dynamic: waves(scope), get: (d) => Math.min(D.read(d, scope, '5:10'), (T.WAVES[D.read(d, scope, '5:9')] || T.WAVES[0]).length - 1) });
  add(sec, '5:11', 'timbre', 'Timbre', G.osc, { ...TEN, help: 'Shape, FM amount, detune or sync, by waveform' });
  add(sec, '5:13', 'timbreCtrl', 'Timbre Ctrl', G.osc, { ...TEN, help: 'How far velocity or the Mod Envelope moves Timbre' });
  add(sec, '5:14', 'timbreEnv', 'Mod Envelope', G.osc, { ...lamp, help: 'On: Timbre Ctrl follows the Mod Envelope, off: velocity' });
  add(sec, '5:15', 'freq', 'Frequency', G.filter, show(T.FREQ));
  add(sec, '5:16', 'resonance', 'Resonance', G.filter, TEN);
  add(sec, '5:17', 'freqCtrl', 'Freq Ctrl', G.filter, { ...TEN, help: 'How far velocity or the Mod Envelope moves the frequency' });
  add(sec, '5:18', 'filterEnv', 'Mod Envelope', G.filter, { ...lamp, help: 'On: Freq Ctrl follows the Mod Envelope, off: velocity' });
  add(sec, '5:19', 'track', 'KB Track', G.filter, { options: named(['Off', '1/3', '2/3', 'Full']) });
  add(sec, '5:20', 'slope', 'Slope', G.filter, { options: named(['2-Pole', '4-Pole']) });
  add(sec, '5:5', 'modAttack', 'Attack', G.mod, show(T.ATTACK));
  add(sec, '5:6', 'modDecay', 'Rel/Decay', G.mod, show(T.DECAY));
  add(sec, '5:7', 'modMode', 'Mode', G.mod, { options: named(['Atk/Dcy', 'Atk/Rel', 'Repeat']) });
  add(sec, '5:8', 'modVel', 'Velocity', G.mod, lamp);
  add(sec, '5:21', 'ampAttack', 'Attack', G.amp, show(T.ATTACK));
  add(sec, '5:22', 'ampDecay', 'Rel/Decay', G.amp, show(T.DECAY));
  add(sec, '5:23', 'ampMode', 'Mode', G.amp, { options: named(['Atk/Dcy', 'Atk/Rel', 'Attack']) });
  add(sec, '5:24', 'ampVel', 'Velocity', G.amp, lamp);
  add(sec, '5:2', 'voices', 'Mode', G.voice, { options: named(['Poly', 'Mono', 'Legato']) });
  add(sec, '5:3', 'unison', 'Unison', G.voice, show(T.UNISON));
  add(sec, '5:0', 'glide', 'Glide Rate', G.voice, TEN);
  add(sec, '5:1', 'glideMode', 'Glide Mode', G.voice, { options: named(['Normal', 'Auto']) });
  add(sec, '5:4', 'vibrato', 'Vibrato', G.voice, { options: named(['Off', 'AfterTouch', 'Wheel', 'Delayed 1', 'Delayed 2', 'Delayed 3']) });
  add(sec, '5:25', 'synthBass', 'Bass', G.eq, show(T.EQ));
  add(sec, '5:26', 'synthTreble', 'Treble', G.eq, show(T.EQ));
}

/** Morph amounts of the values listed as [id, key, label, shown(d)?, text list?]. */
function morphParams(out, scope, suffix, section, list, group = morphGroup) {
  for (const n of range(3)) for (const [id, key, label, when, text] of list) {
    const f = D.field(scope, id), m = f.morph[n];
    out.push({
      key: `${key}${['Wheel', 'Pedal', 'Touch'][n]}${suffix}`, label: group === morphGroup ? label : MORPHS[n], group: group(n), section, scope, id, morph: n, offset: m.at >> 3, min: -f.max, max: f.max, format: signed,
      get: (d) => Math.max(-f.max, Math.min(f.max, getBits(d, m))), set: (d, v) => setBits(d, m, v),
      dynamic: (d) => {
        if (when && !when(d)) return { hidden: true };
        const from = getBits(d, f);
        return text ? { format: (v) => (v ? `${signed(v)}: ${text[Math.max(0, Math.min(f.max, from + v))]}` : '0') } : {};
      },
    });
  }
}

const octave = { options: range(14).map((i) => [i, signed(i - 7)]) };
const LEVEL = show(T.LEVEL);
/** Zone lists: with fewer zones, choices mean the same (the lowest one stands for them). */
const zoneOf = (d, v) => { const z = D.read(d, 'P', '1:6'); return z === 2 || v > 5 ? v : z === 0 ? 5 : v < 2 ? 0 : v < 5 ? 2 : 5; };
const ZONES = [[[5, 'All'], [6, 'None']], [[0, 'Lo'], [2, 'Up'], [5, 'Lo + Up'], [6, 'None']], named(['Lo', 'Lo + Up', 'Up', 'Up + Hi', 'Hi', 'Lo + Up + Hi', 'None'])];

function panelParams(out, panel) {
  const add = adder(out, panel, panel), at = (id) => D.field(panel, id);
  /** On, zone, octave, level and pedals of a section; base: its first number in group 9. */
  const part = (sec, group, base, stick = true) => {
    const id = (n) => `9:${base + n}`, k = sec;
    add(sec, id(4), `${k}On`, 'On', group, lamp);
    add(sec, id(3), `${k}Level`, 'Level', group, sec === 'extern' ? { help: 'The position of the Extern knob as the panel shows it' } : LEVEL);
    add(sec, id(5), `${k}Zone`, 'KB Zone', group, { options: ZONES[2], get: (d) => zoneOf(d, getBits(d, at(id(5)))), dynamic: (d) => ({ options: ZONES[D.read(d, 'P', '1:6')] || ZONES[2] }), help: 'The keyboard zones this section plays in' });
    add(sec, id(2), `${k}Octave`, 'Octave', group, octave);
    add(sec, id(1), `${k}Sustain`, 'SustainPedal', group, lamp);
    if (stick) add(sec, id(0), `${k}Stick`, 'PitchStick', group, lamp);
  };
  const shared = adder(out, 'P', panel), SHARED = 'Panel A and B share this';
  const share = (id, key, label, group, more) => shared(`organ${panel}`, id, key, label, group, { ...more, help: more.help || SHARED });

  // organ
  part('organ', G.organ, 0, false);
  share('3:0', 'model', 'Model', G.organ, { options: named(MODELS), relayout: true });
  add('organ', '2:0', 'preset', 'Preset', G.organ, { options: named(['I', 'II']), relayout: true });
  share('3:9', 'organStick', 'PitchStick', G.organ, lamp);
  BARS.forEach((list, m) => list.forEach((label, n) => range(2).forEach((two) => {
    const id = `2:${D.FIRST_BAR[m] + 9 * two + n}`, when = (d) => model(d) === m && D.read(d, panel, '2:0') === two;
    add('organ', id, `${['b3', 'v', 'f'][m]}${two ? 'II' : 'I'}${n + 1}`, label, m < 2 ? G.bars : G.stops, {
      ...(m < 2 ? { control: 'fader', help: m ? (n === 6 ? 'The unit has no name for this one' : 'Drawbar, 0-8') : `Drawbar ${FEET[n]}, 0-8` } : lamp), dynamic: (d) => (when(d) ? {} : { hidden: true }),
    });
  })));
  const b3 = (two) => (d) => (model(d) === 0 && (two == null || D.read(d, panel, '2:0') === two) ? {} : { hidden: true }), only = (m) => (d) => (model(d) === m ? {} : { hidden: true });
  for (const two of [0, 1]) add('organ', `2:${57 + two}`, `percOn${two ? 'II' : 'I'}`, 'Mode', G.perc, { ...lamp, dynamic: b3(two) });
  share('3:5', 'percHarmonic', 'Harmonic', G.perc, { options: named(['2nd', '3rd']), dynamic: b3() });
  share('3:6', 'percDecay', 'Decay', G.perc, { options: named(['Slow', 'Fast']), dynamic: b3() });
  share('3:7', 'percVolume', 'Volume', G.perc, { options: named(['Soft', 'Hard']), dynamic: b3() });
  for (const two of [0, 1]) add('organ', `2:${55 + two}`, `vibOn${two ? 'II' : 'I'}`, 'Mode', G.vib, { ...lamp, dynamic: b3(two) });
  share('3:1', 'b3Vibrato', 'Type', G.vib, { options: named(['V1', 'V2', 'V3', 'C1', 'C2', 'C3']), dynamic: b3() });
  share('3:4', 'vVibrato', 'Mode', G.vib, { ...lamp, dynamic: only(1) });
  share('3:3', 'fVibrato', 'Mode', G.vib, { ...lamp, dynamic: only(2) });
  share('3:2', 'fVibratoType', 'Type', G.vib, { options: named(['V1', 'V2', 'C1', 'C2']), dynamic: only(2) });

  // piano
  part('piano', G.piano, 6);
  add('piano', '4:8', 'pianoKind', 'Category', G.piano, { options: named(PIANOS), relayout: true, set: (d, v) => { D.write(d, panel, '4:8', v); D.write(d, panel, '4:3', PIANO_KIND[v]); } });
  add('piano', '4:5', 'pianoType', 'Type', G.piano, { options: range(9).map((i) => [i, String(i + 1)]), help: 'Which piano of the category. The unit\'s Type display blinks when it does not hold this one' });
  add('piano', '4:6', 'dynamics', 'Dynamics', G.piano, { options: named(['Normal', '1', '2', '3']) });
  add('piano', '4:7', 'pianoMono', 'Mono Mode', G.piano, lamp);
  add('piano', '4:9', 'stringRes', 'String Res', G.piano, lamp);
  add('piano', '4:0', 'pianoUnison', 'Unison', G.piano, { options: named(['Off', '1', '2', '3']) });
  const clav = { dynamic: (d) => (D.read(d, panel, '4:8') === 2 ? {} : { hidden: true }) };
  add('piano', '4:4', 'pickup', 'Pickups', G.clav, { options: named(['CA: neck', 'CB: bridge', 'DA: both, out of phase', 'DB: both, in phase']), ...clav, get: (d) => D.read(d, panel, '4:4') & 3, help: 'For a Clavinet, not a harpsichord' });
  add('piano', '4:1', 'clavHigh', 'EQ High', G.clav, { options: named(['Off', 'Treble', 'Brilliant', 'Treb+Brill']), ...clav });
  add('piano', '4:2', 'clavLow', 'EQ Low', G.clav, { options: named(['Off', 'Soft', 'Medium', 'Soft+Medium']), ...clav });

  // synth
  part('synth', G.synth, 12);
  synthParams(add, panel, 'synth');

  // effects
  const effect = (g, k, base, types) => {
    add('fx', `7:${base + 4}`, `${k}On`, 'Mode', g, lamp);
    add('fx', `7:${base}`, `${k}Type`, 'Type', g, { options: named(types) });
    add('fx', `7:${base + 1}`, `${k}Source`, 'Source', g, SOURCES);
    add('fx', `7:${base + 3}`, `${k}Rate`, 'Rate', g);
    add('fx', `7:${base + 2}`, `${k}Amount`, 'Amount', g);
  };
  effect(G.fx1, 'fx1', 1, ['Auto Pan', 'Tremolo', 'Ring Mod', 'Wah Wah', 'Auto Wah 1', 'Auto Wah 2']);
  effect(G.fx2, 'fx2', 6, ['Phaser 1', 'Phaser 2', 'Flanger 1', 'Flanger 2', 'Chorus 1', 'Chorus 2']);
  add('fx', '7:16', 'delayOn', 'Mode', G.delay, lamp);
  add('fx', '7:11', 'delaySource', 'Source', G.delay, SOURCES);
  add('fx', '7:13', 'delayTempo', 'Tempo', G.delay, { dynamic: (d) => { const fine = D.read(d, panel, '7:24') >> 6; return { format: (v) => T.TEMPO[v * 2 + fine] }; } });
  add('fx', '7:24', 'delayFine', 'Tempo Fine', G.delay, { help: 'Between two steps of Tempo: the shown tempo moves on at 64' });
  add('fx', '7:14', 'delayFeedback', 'Feedback', G.delay, TEN);
  add('fx', '7:12', 'delayAmount', 'Amount', G.delay);
  add('fx', '7:15', 'pingPong', 'Ping Pong', G.delay, lamp);
  add('fx', '7:23', 'simOn', 'Mode', G.sim, lamp);
  add('fx', '7:17', 'simModel', 'Model', G.sim, { options: named(['Clean', 'Amp 1', 'Amp 2', 'Amp 3']) });
  add('fx', '7:18', 'simSource', 'Source', G.sim, SOURCES);
  add('fx', '7:19', 'simDrive', 'Drive', G.sim, TEN);
  add('fx', '7:20', 'simBass', 'Bass', G.sim, show(T.AMPEQ));
  add('fx', '7:21', 'simMid', 'Mid', G.sim, show(T.AMPEQ));
  add('fx', '7:22', 'simTreble', 'Treble', G.sim, show(T.AMPEQ));

  // extern
  part('extern', G.ext, 18);
  add('extern', '6:6', 'externChannel', 'MIDI Channel', G.ext, { options: range(16).map((i) => [i, String(i + 1)]) });
  add('extern', '6:0', 'externParam', 'Parameter', G.ext, { options: named(['Volume', 'Program', 'MIDI CC']), help: 'What the Extern knob sends' });
  const off = (add1) => ({ options: [[128, 'Off'], ...range(128).map((i) => [i, String(i + add1)])] });
  add('extern', '6:8', 'externVolume', 'Volume', G.extValues, { ...off(0), control: 'list' });
  add('extern', '6:4', 'externProgram', 'Prog Change', G.extValues, off(1));
  add('extern', '6:5', 'externBank0', 'BankSel cc00', G.extValues, off(0));
  add('extern', '6:3', 'externBank32', 'BankSel cc32', G.extValues, off(0));
  add('extern', '6:1', 'externCc', 'MIDI CC', G.extValues, { control: 'cc' });
  add('extern', '6:2', 'externCcValue', 'CC Value', G.extValues, { ...off(0), control: 'list' });
  add('extern', '6:9', 'externTouch', 'Send A.Touch', G.extSend, lamp);
  add('extern', '6:10', 'externWheel', 'Send Wheel', G.extSend, lamp);
  add('extern', '6:11', 'externPedal', 'Send CtrlPed', G.extSend, lamp);
  add('extern', '6:12', 'externCurve', 'Vel Curve', G.extSend, { options: named(['Soft', 'Norm', 'Hard']) });

  // morph
  const bars = [0, 1].flatMap((m) => range(18).map((n) => [`2:${D.FIRST_BAR[m] + n}`, `m${['b3', 'v'][m]}${n + 1}`, `Bar ${BARS[m][n % 9]}`, (d) => model(d) === m && D.read(d, panel, '2:0') === (n > 8 ? 1 : 0)]));
  morphParams(out, panel, panel, `morph${panel}`, [
    ['9:3', 'mOrgan', 'Organ Level', null, T.LEVEL], ['9:9', 'mPiano', 'Piano Level', null, T.LEVEL], ['9:15', 'mSynth', 'Synth Level', null, T.LEVEL], ['9:21', 'mExtern', 'Extern Level'],
    ['5:11', 'mTimbre', 'Timbre', null, T.SCALE], ['5:15', 'mFreq', 'Filter Freq', null, T.FREQ],
    ['7:3', 'mFx1Amount', 'Fx 1 Amount'], ['7:4', 'mFx1Rate', 'Fx 1 Rate'], ['7:8', 'mFx2Amount', 'Fx 2 Amount'], ['7:9', 'mFx2Rate', 'Fx 2 Rate'], ['7:12', 'mDelayAmount', 'Delay Amount'], ['7:13', 'mDelayTempo', 'Delay Tempo'],
    ['6:8', 'mExternVolume', 'Extern Volume'], ['6:2', 'mExternCc', 'Extern CC Value'], ...bars,
  ]);
}

function programParams() {
  const out = [], add = adder(out, 'P', '');
  const zones = (d) => D.read(d, 'P', '1:6');
  add('common', '1:6', 'zones', 'KB Zones', G.split, { options: named(['One', 'Two', 'Three']), relayout: true });
  add('common', '1:4', 'splitLow', 'Upper zone from', G.split, { options: named(SPLITS), dynamic: (d) => (zones(d) ? {} : { hidden: true }) });
  add('common', '1:5', 'splitHigh', 'High zone from', G.split, { options: named(SPLITS), dynamic: (d) => (zones(d) === 2 ? {} : { hidden: true }) });
  // which panels play: one button each on the unit
  const both = D.field('P', '1:1'), sel = D.field('P', '1:2');
  add('common', '1:1', 'panels', 'Playing', G.panels, {
    options: [[0, 'Panel A'], [1, 'Panel B'], [2, 'A + B, A selected'], [3, 'A + B, B selected']], relayout: true, control: 'list',
    get: (d) => getBits(d, both) * 2 + getBits(d, sel), set: (d, v) => { setBits(d, both, v >> 1); setBits(d, sel, v & 1); },
  });
  add('common', '1:3', 'dualKb', 'Dual KB', G.panels, { ...lamp, help: 'Panel B is played from a second keyboard' });
  const ROUTES = { options: named(['1&2', '3&4', '3', '4']), help: 'Used when Audio Routing in the System menu is Program' };
  ['Organ', 'Piano', 'Synth'].forEach((l, i) => PANELS.forEach((p, k) => add('common', `1:${11 + 3 * k + i}`, `out${l}${p}`, `${l} ${p}`, G.out, { ...ROUTES, ...(l === 'Organ' && k ? { help: 'The unit uses one output for both organs, that of panel A' } : {}) })));
  PANELS.forEach((p, k) => {
    add('common', `1:${7 + 2 * k}`, `soundBank${p}`, `Bank ${p}`, G.sounds, { options: named(BANKS) });
    add('common', `1:${8 + 2 * k}`, `sound${p}`, `Sound ${p}`, G.sounds, { control: 'list', ...programList({ object: 'sound', count: 99, label: (v) => String(v + 1), bankOf: (d) => D.read(d, 'P', `1:${7 + 2 * k}`) }), help: 'The number the unit shows: where the synth settings came from' });
  });
  add('common', '8:4', 'rotorOn', 'Mode', G.rotor, lamp);
  add('common', '8:0', 'rotorSource', 'Source', G.rotor, SOURCES);
  add('common', '8:2', 'rotorSpeed', 'Speed', G.rotor, { options: [[64, 'Slow'], [127, 'Fast']], dynamic: (d) => { const v = D.read(d, 'P', '8:2'); return v === 64 || v === 127 ? {} : { options: [[v, String(v)], [64, 'Slow'], [127, 'Fast']] }; } });
  add('common', '8:3', 'rotorStop', 'Stop', G.rotor, lamp);
  add('common', '8:1', 'rotorDrive', 'Drive', G.rotor, TEN);
  add('common', '8:6', 'compOn', 'Mode', G.comp, lamp);
  add('common', '8:5', 'compAmount', 'Amount', G.comp, TEN);
  add('common', '8:9', 'reverbOn', 'Mode', G.rev, lamp);
  add('common', '8:10', 'reverbSize', 'Size', G.rev, { options: named(['Room', 'Stage Soft', 'Stage', 'Hall soft', 'Hall']) });
  add('common', '8:7', 'reverbMix', 'Dry/Wet', G.rev, TEN);
  morphParams(out, 'P', '', 'common', [['8:2', 'mRotor', 'Speed']], () => G.rotorMorph);
  return out;
}
export const PROGRAM = (() => { const out = programParams(); PANELS.forEach((p) => panelParams(out, p)); return out; })();
export const SOUND = (() => {
  const out = [];
  synthParams(adder(out, 'S', ''), 'S', null);
  morphParams(out, 'S', '', undefined, [['5:11', 'mTimbre', 'Timbre', null, T.SCALE], ['5:15', 'mFreq', 'Filter Freq', null, T.FREQ]]);
  return out;
})();

export const SECTIONS = [
  { key: 'zones', label: 'Sections and zones' }, { key: 'common', label: 'Zones, rotor, reverb, outputs' },
  ...PANELS.flatMap((p) => [['organ', 'Organ'], ['piano', 'Piano'], ['synth', 'Synth'], ['fx', 'Effects'], ['extern', 'Extern'], ['morph', 'Morph']].map(([k, l]) => ({ key: k + p, label: `${l} ${p}` }))),
];
const WIDE = new Set([G.bars, ...MORPHS.map((_, n) => morphGroup(n))]);
const cards = (names) => names.map((group) => (WIDE.has(group) ? { group, wide: true } : { group }));
export const LAYOUT = cards([G.split, G.panels, G.rotor, G.comp, G.rev, G.out, G.sounds, G.rotorMorph, G.organ, G.bars, G.stops, G.perc, G.vib, G.piano, G.clav, G.synth, G.osc, G.filter, G.mod, G.amp, G.voice, G.eq, G.fx1, G.fx2, G.delay, G.sim, G.ext, G.extValues, G.extSend, ...MORPHS.map((_, n) => morphGroup(n))]);
export const SOUND_LAYOUT = cards([G.osc, G.filter, G.mod, G.amp, G.voice, G.eq, ...MORPHS.map((_, n) => morphGroup(n))]);
export const GROUP_INFO = Object.fromEntries(MORPHS.map((m, n) => [morphGroup(n), { note: `How far each value moves with ${['the wheel at the top', 'the pedal pressed', 'full aftertouch'][n]}. 0: not at all.` }]));
/** The eight sections of the parts table. */
export const PARTS = PANELS.flatMap((p) => [['organ', 'Organ'], ['piano', 'Piano'], ['synth', 'Synth'], ['extern', 'Extern']].map(([k, l]) => ({ key: k + p, label: `${l} ${p}` })));
