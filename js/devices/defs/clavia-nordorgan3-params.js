// Nord Organ 3: the controls of a program, in the order of the panel. Names, lists and texts are the ones of the display and the manual
// (docs/devices/clavia-nordorgan3.md); bits: clavia-nordorgan3-data.js.
import * as D from './clavia-nordorgan3-data.js';
import { SHOW } from './clavia-nordwave2-data.js';
import { controlsOf, range, named, signed, hide, lamp, show, only, FILE_ONLY } from './clavia-nord-controls.js';

const { P, B3, VOX, FARF, SOFT, PIPE } = D, rd = (d, k) => P.read(d, k), { adder, DELAY } = controlsOf(P, D);
const TEN = show(D.TEN), DB = show(range(121).map((i) => SHOW.db(i - 60)), -60);
export const G = {
  about: 'Program', trans: 'Transpose', organ: 'Organ', upper: 'Drawbars, Upper Manual', lower: 'Drawbars, Lower Manual', perc: 'Percussion, Upper Manual', bass: 'Bass Pedals', rotor: 'Rotary Speaker / Amp',
  mod: 'Modulation', eq: 'Equalizer', delay: 'Delay', verb: 'Reverb',
};
const FEET = ['16 ft', '5 1/3 ft', '8 ft', '4 ft', '2 2/3 ft', '2 ft', '1 3/5 ft', '1 1/3 ft', '1 ft'];
const BARS = { [VOX]: ['16 ft', '8 ft', '4 ft', '2 ft', 'II', 'III', 'IV', '', 'Soft to Bright'], [FARF]: ['Bass 16', 'Strings 16', 'Flute 8', 'Oboe 8', 'Trumpet 8', 'Strings 8', 'Flute 4', 'Strings 4', '2 2/3'] };
/** The two drawbars of the pedals, by the bass model. */
const TWO = [['16 ft', '8 ft'], ['16 ft', '8 ft'], ['16 ft', '8 ft'], ['16 ft', '8 ft'], ['Level', 'Soft to Hard'], ['Level', 'Bright'], ['16 ft', '8 ft'], ['16 ft', '8 ft'], ['Drawbar 1', 'Drawbar 2']];
/** The Farf has switches instead of drawbars: over the middle is on. */
const rocker = { format: (v) => (v > 4 ? `On (${v})` : `Off (${v})`), parse: (t) => (/^\s*on/i.test(t) ? 8 : /^\s*off/i.test(t) ? 0 : /^\s*[0-8]\s*$/.test(t) ? Number(t) : null) };
const is = (...models) => (d) => models.includes(rd(d, 'organ')), rotary = (d) => rd(d, 'speaker') === D.ROTARY, FOCUS = 'Preset 1 to 3 are memories of the unit, a set for each organ model. A program does not hold them';

export function programParams(place) {
  const out = []; let add = adder(out, '', 'organ'); out.push(place);
  add('mode', 'Drawbar Mode', G.about, { options: named(['Panel', 'Program']), help: 'Program: the drawbars, vibrato, percussion, click and bass settings of this page sound. Panel: the unit uses what its own drawbars and buttons say' });
  add('transOn', 'Transpose', G.trans, lamp); add('trans', 'Amount', G.trans, { options: range(13).map((i) => [i - 6, `${signed(i - 6)} semi`]) });
  add('organ', 'Model', G.organ, { options: named(D.MODELS), relayout: true });
  for (const [k, list] of Object.entries(D.VIB)) add(k, 'Vibrato Type', G.organ, only((d) => D.VIB_OF[rd(d, 'organ')] === k, { options: named(list), help: 'For both manuals' }));
  add('deep', 'Chorus', G.organ, only(is(B3, SOFT), { options: named(['Normal', 'Deep']) })); add('click', 'Key Click', G.organ, only(is(B3), { options: named(['1', '2', '3']) }));
  for (const [s, group, focus] of [['U', G.upper, ['B: lit drawbars', 'A: real drawbars', 'Preset 1', 'Preset 2', 'Preset 3']], ['L', G.lower, ['A: lit drawbars', 'B: real drawbars', 'Preset 1', 'Preset 2', 'Preset 3']]]) {
    add = adder(out, s, 'organ'); add('focus', 'Plays', group, { options: named(focus), help: `The drawbars of this page are the lit ones. ${FOCUS}` });
    add('vib', 'Vibrato / Chorus', group, { ...lamp, help: 'With the Pipe organ: less exact tuning. The Vx and the Farf have one switch for both manuals' });
    range(9).forEach((n) => { add(`bar${n + 1}`, `Drawbar ${n + 1}`, group, { control: 'fader', dynamic: (d) => { const m = rd(d, 'organ'); return m === VOX && n === 7 ? hide : { label: (BARS[m] ?? FEET)[n], ...(m === FARF ? rocker : {}) }; } }); if (s === 'U') out.at(-1).help = `Control change ${D.UPPER_BARS + n}`; });
  }
  add = adder(out, '', 'organ'); const perc = (id, label, more) => add(id, label, G.perc, only(is(B3), more));
  perc('perc', 'Percussion', lamp); perc('percThird', 'Harmonic', { options: named(['Second', 'Third']) }); perc('percFast', 'Decay', { options: named(['Slow', 'Fast']) }); perc('percSoft', 'Volume', { options: named(['Normal', 'Soft']) }); perc('percPoly', 'Poly', lamp);
  perc('nine', 'Drawbar 9 Cancel', { ...lamp, get: (d) => 1 - rd(d, 'nine'), set: (d, v) => P.write(d, 'nine', 1 - v), help: 'Percussion turns off drawbar 9, as on the real organ' });
  add('bass', 'Model', G.bass, { options: named(D.BASSES), relayout: true }); add('preset', 'Preset', G.bass, only((d) => rd(d, 'bass') === D.BASS_PRESET, { options: named(D.PRESETS) }));
  range(2).forEach((n) => add(`barB${n + 1}`, `Bass Drawbar ${n + 1}`, G.bass, { control: 'fader', dynamic: (d) => ({ label: TWO[rd(d, 'bass')]?.[n] ?? `Drawbar ${n + 1}` }) }));
  add('bassSustain', 'Sustain', G.bass, { options: named(['Off', 'Short', 'Medium', 'Long']) }); add('bassLower', 'To Lower Manual', G.bass, lamp); add('bassDry', 'FX Bypass', G.bass, { ...lamp, help: 'No effect works on the pedals' });

  add = adder(out, '', 'fx');
  add('speakerOn', 'On', G.rotor, lamp); add('speaker', 'Model', G.rotor, { options: named(D.SPEAKERS), relayout: true }); add('driveType', 'Drive Type', G.rotor, only(rotary, { options: named(['Off', '1', '2']) })); add('ampDrive', 'Drive', G.rotor, only((d) => !rotary(d), lamp)); add('drive', 'Drive Amount', G.rotor, TEN);
  add('speed', 'Speed', G.rotor, only(rotary, { options: named(['Stop', 'Slow', 'Fast']) })); add('mic', 'Mic Position', G.rotor, only(rotary, { options: named(D.MICS) })); add('bassWide', 'Bass Wide', G.rotor, only(rotary, lamp));
  add('stopAngle', 'Stop Angle', G.rotor, only(rotary, { ...lamp, help: `The horn always stops at the angle of the Sound menu. ${FILE_ONLY}` })); for (const [k, l] of [['hornAt', 'Horn Stopped At'], ['rotorAt', 'Rotor Stopped At']]) add(k, l, G.rotor, only(rotary, { control: 'number', input: 'number', generator: false, noRandom: true, help: `The unit writes it. ${FILE_ONLY}` }));
  add('modOn', 'On', G.mod, lamp); add('modType', 'Type', G.mod, { options: named(D.MODS) }); add('modRate', 'Rate', G.mod, TEN); add('modAmt', 'Amount', G.mod, TEN); add('modUpper', 'Upper Only', G.mod, lamp);
  add('eqOn', 'On', G.eq, lamp); add('low', 'Bass', G.eq, DB); add('mid', 'Mid', G.eq, DB); add('midFreq', 'Mid Freq', G.eq, show(D.MID)); add('high', 'Treble', G.eq, DB);
  add('delOn', 'On', G.delay, lamp); add('delTime', 'Tempo', G.delay, { ...DELAY, help: 'By control change in 128 steps, in a program in 16384' }); add('delFb', 'Feedback', G.delay, TEN); add('delMix', 'Amount', G.delay, TEN); add('delFilter', 'Filter', G.delay, { options: named(D.FILTERS) }); add('analog', 'Analog', G.delay, lamp); add('delUpper', 'Upper Only', G.delay, lamp);
  add('verbOn', 'On', G.verb, lamp); add('verb', 'Type', G.verb, { options: named(D.REVERBS) }); add('wet', 'Amount', G.verb, TEN); add('colour', 'Color', G.verb, { options: named(D.COLOURS) }); add('chorale', 'Chorale', G.verb, lamp); add('preRotary', 'Routing', G.verb, { options: named(['Post-Rotary', 'Pre-Rotary']) });
  return out;
}
export const SECTIONS = [{ key: 'organ', label: 'Organ' }, { key: 'fx', label: 'Effects' }];
export const LAYOUT = Object.values(G).map((group) => (group === G.upper || group === G.lower ? { group, wide: true } : { group }));
