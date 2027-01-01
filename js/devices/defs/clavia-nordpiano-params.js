// Nord Piano 4 and Nord Grand: the controls of a program, in the order of the panel. Names, lists and texts are the ones of the display and the manual
// (docs/devices/clavia-nordpiano4.md); bits: clavia-nordpiano-data.js.
import * as D from './clavia-nordpiano-data.js';
import { CATEGORIES } from './clavia-nordstage2-data.js';
import { SHOW } from './clavia-nordwave2-data.js';
import { controlsOf, range, named, signed, lamp, show, reader, hide, FILE_ONLY } from './clavia-nord-controls.js';

const TEN = show(D.TEN), DB = show(range(121).map((i) => SHOW.db(i - 60)), -60), LEVEL = show(D.LEVEL), SOURCES = { options: [[D.PIANO, 'Piano'], [D.SYNTH, 'Synth']] };
const CLAV = 3, ELECTRIC = 2, TIMBRE = [['None', 'Soft', 'Mid', 'Bright'], ['None', 'Soft', 'Mid', 'Bright', 'Dyno 1', 'Dyno 2'], ['None', 'Soft', 'Treble', 'Soft + Treble', 'Brilliant', 'Soft + Brilliant', 'Treble + Brilliant', 'Soft + Treble + Brilliant']];
export const G = {
  about: 'Program', split: 'Keyboard Split', trans: 'Transpose', piano: 'Piano', sound: 'Piano Sound', synth: 'Sample Synth', env: 'Envelope and Dynamics', own: 'Set by the sample',
  fx1: 'Effect 1', fx2: 'Effect 2', delay: 'Delay', amp: 'Amp / Comp', eq: 'Equalizer', verb: 'Reverb',
};
const octave = { options: range(13).map((i) => [i - 6, signed(i - 6)]) }, sustain = { ...lamp, help: 'The sustain pedal works on this section' }, pedal = { ...lamp, help: 'The control pedal sets the volume of this section' };
/** "Release 1.2 s", "decay 80 ms", "sustain". */
const DECAYS = reader(D.DECAY_RELEASE.slice(0, 60), -60), RELEASES = reader(D.DECAY_RELEASE.slice(61), 1);
function decRel(t) { const s = String(t).trim(); return /^sus|^0$/i.test(s) ? 0 : /^dec/i.test(s) ? DECAYS(s.replace(/^\D+/, '')) : RELEASES(s.replace(/^[a-z ]+/i, '')); }

/** The split sets the sides of both sections too: 0 left, 1 right, 2 all keys. */
export function setSplit(P, d, v) { P.write(d, 'split', v); P.write(d, 'splitMode', v ? 1 : 0); P.write(d, 'pianoZone', v ? v - 1 : 2); P.write(d, 'synthZone', v ? 2 - v : 2); }

/** U: PIANO4 or GRAND; eq: what the unit calls the piano's equalizer. */
export function programParams({ U, eq, place }) {
  const { P } = U, rd = (d, k) => P.read(d, k), { adder, id32, DELAY } = controlsOf(P, D), out = []; let add = adder(out, '', 'common');
  out.push(place, { key: 'category', label: 'Category', group: G.about, section: 'common', offset: 16, options: CATEGORIES, generator: false, dynamic: (d) => (CATEGORIES.some(([v]) => v === d[16]) ? {} : { options: [[d[16], `No Cat (${d[16]})`], ...CATEGORIES] }), help: FILE_ONLY });
  add('split', 'KBD Split', G.split, { options: named(D.SPLITS), relayout: true, set: (d, v) => setSplit(P, d, v), help: 'The first section plays the left side' });
  add('splitAt', 'Position', G.split, { options: named(U.splitAt), dynamic: (d) => (rd(d, 'split') ? {} : hide), ...(P.F.oldSplitAt ? { set: (d, v) => { P.write(d, 'splitAt', v); P.write(d, 'oldSplitAt', v - 1); } } : {}) });
  add('splitWidth', 'Width', G.split, { options: named(U.widths), dynamic: (d) => (rd(d, 'split') ? {} : hide), help: 'How wide the two sides fade into each other: 12 or 24 semitones' });
  add('transOn', 'Transpose', G.trans, lamp); add('trans', 'Amount', G.trans, { options: range(13).map((i) => [i - 6, `${signed(i - 6)} semi`]) });

  add = adder(out, '', 'piano');
  add('pianoOn', 'On', G.piano, lamp); add('pianoLevel', 'Level', G.piano, LEVEL); add('pianoOct', 'Octave Shift', G.piano, octave); add('pianoSust', 'Sustain', G.piano, sustain); add('pianoPedal', 'Volume Pedal', G.piano, pedal);
  /** A sound chosen by its place in the unit: a program change does it, and the number of the old one no longer counts. */
  const pick = (id, label, group, key, msb, more) => { add(id, label, group, { ...more, set: (d, v) => { P.write(d, id, v); P.write(d, key, 0); } }); out.at(-1).help = `${more.help ? `${more.help}. ` : ''}Sent as bank MSB ${msb}, bank LSB and program change`; };
  pick('type', 'Type', G.sound, 'pianoId', 3, { options: named(U.types), relayout: true }); pick('model', 'Model', G.sound, 'pianoId', 3, { control: 'list', options: range(D.PIANO_MODELS).map((i) => [i, String(i + 1)]), help: 'By number: the unit does not send the names' });
  pick('variation', 'Variation', G.sound, 'pianoId', 3, { options: range(4).map((i) => [i, String(i + 1)]), dynamic: (d) => (rd(d, 'type') === CLAV ? { options: named(['A: neck', 'B: bridge', 'C: both, in phase', 'D: both, out of phase']) } : {}), help: 'Of a Clavinet: its pick-ups' });
  add('pianoId', 'Piano ID', G.sound, id32('pianoId', '', 'The number that names the piano. 0: by its type and model'));
  add('touch', 'Kbd Touch', G.sound, { options: named(U.touch) }); add('acoustics', 'String Res / Soft Release', G.sound, { options: named(['Off', 'String Res', 'Soft Release', 'String + Soft']) }); add('noise', 'Pedal Noise', G.sound, lamp);
  add('pianoEq', eq, G.sound, { control: 'list', options: named(TIMBRE[0]), dynamic: (d) => { const t = TIMBRE[{ [ELECTRIC]: 1, [CLAV]: 2 }[rd(d, 'type')] ?? 0], v = rd(d, 'pianoEq'); return { options: v < t.length ? named(t) : [...named(t), [v, `${t[v % t.length]} (${v})`]] }; } });

  add = adder(out, '', 'synth');
  add('synthOn', 'On', G.synth, lamp); add('synthLevel', 'Level', G.synth, LEVEL); add('synthOct', 'Octave Shift', G.synth, octave); add('synthSust', 'Sustain', G.synth, sustain); add('synthPedal', 'Volume Pedal', G.synth, pedal);
  pick('sample', 'Sample', G.synth, 'sampleId', 4, { control: 'list', options: range(D.SAMPLES).map((i) => [i, String(i + 1)]), help: 'By number: the unit does not send the names. It loads the settings of the sample too' });
  add('sampleId', 'Sample ID', G.synth, id32('sampleId', '', 'The number that names the sample. 0: by its place in the list'));
  add('attack', 'Attack', G.env, show(D.ATTACK)); add('decRel', 'Decay / Release', G.env, { ...show(range(121).map((i) => (i === 60 ? 'Sustain' : `${i < 60 ? 'Decay' : 'Release'} ${D.DECAY_RELEASE[i]}`)), -60), parse: decRel, help: 'Left: the sound fades while the key is held. Middle: it holds. Right: it fades after the key' });
  add('dynOn', 'Amp Velocity', G.env, lamp); add('dynamics', 'Velocity Amount', G.env, { options: named(['Off', '1', '2', '3']), help: 'The unit takes it from the sample too' }); add('filterOn', 'Filter', G.env, { ...lamp, help: 'A low pass that follows velocity' });
  const own = 'The unit takes it from the sample: the panel has no control for it';
  add('filter', 'Filter Type', G.own, { options: range(6).map((i) => [i, String(i)]), help: own }); add('track', 'Filter KB Track', G.own, { options: range(4).map((i) => [i, String(i)]), help: own }); add('freq', 'Filter Frequency', G.own, { help: own }); add('velFreq', 'Filter Velocity', G.own, { help: own }); add('release', 'Release', G.own, { help: own });

  add = adder(out, '', 'fx');
  add('fx1On', 'On', G.fx1, lamp); add('fx1Src', 'Source', G.fx1, SOURCES); add('fx1Type', 'Type', G.fx1, { options: named(D.FX1) }); add('fx1Rate', 'Rate', G.fx1, TEN); add('fx1Pedal', 'Control Pedal', G.fx1, { ...lamp, help: 'The control pedal moves the effect' });
  add('fx2On', 'On', G.fx2, lamp); add('fx2Src', 'Source', G.fx2, SOURCES); add('fx2Type', 'Type', G.fx2, { options: named(D.FX2) }); add('fx2Rate', 'Rate', G.fx2, show(D.FX2_RATE)); add('deep', 'Deep', G.fx2, lamp);
  add('delOn', 'On', G.delay, lamp); add('delSrc', 'Source', G.delay, SOURCES); add('delRate', 'Tempo', G.delay, DELAY); add('delMix', 'Dry / Wet', G.delay, TEN); add('delFb', 'Feedback', G.delay, { options: named(['Off', '1', '2', '3']) }); add('pong', 'Ping Pong', G.delay, lamp);
  add('ampOn', 'On', G.amp, lamp); add('ampSrc', 'Source', G.amp, SOURCES); add('ampType', 'Type', G.amp, { options: named(D.AMPS) }); add('drive', 'Drive / Comp', G.amp, TEN);
  add('eqOn', 'On', G.eq, lamp); add('eqSrc', 'Source', G.eq, SOURCES); add('low', 'Bass', G.eq, DB); add('mid', 'Mid', G.eq, DB); add('midFreq', 'Mid Freq', G.eq, show(D.MID)); add('high', 'Treble', G.eq, DB);
  add('verbOn', 'On', G.verb, lamp); add('verb', 'Type', G.verb, { options: named(D.REVERBS) }); add('wet', 'Dry / Wet', G.verb, TEN); add('bright', 'Bright', G.verb, lamp);
  return out;
}

export const SECTIONS = [{ key: 'zones', label: 'Sections' }, { key: 'common', label: 'Common' }, { key: 'piano', label: 'Piano' }, { key: 'synth', label: 'Sample Synth' }, { key: 'fx', label: 'Effects' }];
export const LAYOUT = Object.values(G).map((group) => ({ group })), GROUP_INFO = { [G.own]: { note: 'The unit loads these with a sample. They are in the program only.' } };
export const PARTS = [{ key: 'piano', on: 'pianoOn', label: 'Piano' }, { key: 'synth', on: 'synthOn', label: 'Sample Synth' }];
