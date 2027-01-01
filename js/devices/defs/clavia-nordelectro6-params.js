// Nord Electro 6: the controls of a program, in the order of its panel. Names, lists and texts are the ones of its display and its manual
// (docs/devices/clavia-nordelectro6.md); bits: clavia-nordelectro6-data.js.
import * as D from './clavia-nordelectro6-data.js';
import { CATEGORIES } from './clavia-nordstage2-data.js';
import { SHOW } from './clavia-nordwave2-data.js';
import { controlsOf, range, named, signed, hide, lamp, show, reader, FILE_ONLY } from './clavia-nord-controls.js';

const { P, HANDS } = D, rd = (d, k) => P.read(d, k), { adder, id32, DELAY } = controlsOf(P, D);
const TEN = show(D.TEN), DB = show(range(121).map((i) => SHOW.db(i - 60)), -60), LEVEL = show(D.LEVEL), SOURCES = { options: named(['Organ', 'Piano', 'Synth']) };
const FEET = ['16 ft', '5 1/3 ft', '8 ft', '4 ft', '2 2/3 ft', '2 ft', '1 3/5 ft', '1 1/3 ft', '1 ft'];
const BARS = [FEET, ['16 ft', '8 ft', '4 ft', '2 ft', 'II', 'III', 'IV', 'Soft', 'Bright'], ['Bass 16', 'Strings 16', 'Flute 8', 'Oboe 8', 'Trumpet 8', 'Strings 8', 'Flute 4', 'Strings 4', '2 2/3'], FEET, FEET, ['16 ft', '8 ft']];
const FARF = 2, B3 = 0, BASS = 5, CLAV = 3, ELECTRIC = 2;
const TIMBRE = [['None', 'Soft', 'Mid', 'Bright'], ['None', 'Soft', 'Mid', 'Bright', 'Dyno 1', 'Dyno 2'], ['None', 'Soft', 'Treble', 'Soft + Treble', 'Brilliant', 'Soft + Brilliant', 'Treble + Brilliant', 'Soft + Treble + Brilliant']];
export const G = {
  about: 'Program', split: 'Keyboard Split', trans: 'Transpose', rotor: 'Rotary Speaker', organ: 'Organ', hand: 'Upper Manual', low: 'Lower Manual', bars: 'Drawbars', perc: 'Percussion', piano: 'Piano', sound: 'Piano Sound',
  synth: 'Sample Synth', env: 'Envelope and Dynamics', own: 'Set by the sample', fx1: 'Effect 1', fx2: 'Effect 2', delay: 'Delay', spk: 'Spkr / Comp', eq: 'Equalizer', verb: 'Reverb',
};
export const isDual = (d) => rd(d, 'manuals') === 3;
/** Which organ model a manual plays: B3 Bass is the lower manual of a Dual Organ, with the drawbars of the B3 on the upper one. */
const modelOf = (d, s) => { const m = rd(d, 'organ'); return m === BASS && isDual(d) && s === 'U' ? B3 : m; };
/** Shows a value that the unit does not use too, when a program has it. */
const known = (list, k) => ({ options: named(list), dynamic: (d) => (rd(d, k) < list.length ? {} : { options: [...named(list), [rd(d, k), `${rd(d, k)} (not used)`]] }) });
const zone = (add, id, group) => add(id, 'KB Zone', group, { ...known(D.ZONES, id), help: 'Lo and Up are the two sides of the split. Without a split it has no effect' });
const octave = { options: range(13).map((i) => [i - 6, signed(i - 6)]) }, sustain = { ...lamp, help: 'The sustain pedal works on this section' }, pedal = { ...lamp, help: 'The control pedal sets the volume of this section' };

/** One manual of the organ, and its two sets of drawbars. */
function handParams(out, s) {
  const add = adder(out, s, s === 'U' ? 'organ' : 'lower'), two = (d) => (rd(d, `preset${s}`) ? 'II' : 'I'), group = s === 'U' ? G.hand : G.low;
  add('organZone', 'KB Zone', group, { ...known(D.ZONES, `organZone${s}`), help: 'Lo and Up are the two sides of the split. With Dual Organ each manual has its own side' }); add('organOct', 'Octave Shift', group, octave);
  add('preset', 'Preset', group, { ...lamp, relayout: true, help: 'A second set of drawbars, vibrato and percussion' });
  const rocker = { format: (v) => (v > 4 ? `On (${v})` : `Off (${v})`), parse: (t) => (/^\s*on/i.test(t) ? 8 : /^\s*off/i.test(t) ? 0 : /^\s*[0-8]\s*$/.test(t) ? Number(t) : null) };
  for (const x of ['I', 'II']) {
    const mine = (more, when = () => true) => ({ ...more, dynamic: (d) => (two(d) === x && when(d) ? more.dynamic?.(d) ?? {} : hide) }), b3 = (d) => modelOf(d, s) === B3, id = (k) => k + x;
    range(9).forEach((n) => add(id(`bar${n + 1}`), `Drawbar ${n + 1}`, G.bars, mine({ control: 'fader', dynamic: (d) => { const m = modelOf(d, s); return { label: BARS[m]?.[n] ?? `Drawbar ${n + 1}`, ...(m === FARF ? rocker : {}) }; } })));
    add(id('vib'), 'Vibrato / Chorus', group, mine({ ...lamp, help: 'With Pipe 1 and 2: less exact tuning' }));
    add(id('perc'), 'Percussion', G.perc, mine(lamp, b3)); add(id('percThird'), 'Harmonic', G.perc, mine({ options: named(['Second', 'Third']) }, b3)); add(id('percFast'), 'Decay', G.perc, mine({ options: named(['Slow', 'Fast']) }, b3)); add(id('percSoft'), 'Volume', G.perc, mine({ options: named(['Normal', 'Soft']) }, b3));
  }
}

export function program(place) {
  const out = []; let add = adder(out, '', 'common');
  out.push(place, { key: 'category', label: 'Category', group: G.about, section: 'common', offset: 16, options: CATEGORIES, generator: false, dynamic: (d) => (CATEGORIES.some(([v]) => v === d[16]) ? {} : { options: [[d[16], `No Cat (${d[16]})`], ...CATEGORIES] }), help: FILE_ONLY });
  add('split', 'KBD Split', G.split, { control: 'list', options: named(D.SPLITS), relayout: true, set: (d, v) => { const dual = v === 5 || v === 7; P.write(d, 'split', v); P.write(d, 'manuals', dual ? 3 : 1); if (!dual) P.write(d, 'focus', 0); }, help: 'Dual Organ: two manuals. External keyboard to Lo: a keyboard on its own MIDI channel plays the Lo side' });
  add('splitAt', 'Position', G.split, { options: named(D.SPLIT_AT) }); add('splitWidth', 'Width', G.split, { options: named(['Off', 'Small', 'Large']), help: 'How wide the two sides fade into each other: 12 or 24 semitones' });
  add('focus', 'Edit Lower Manual', G.split, { ...lamp, dynamic: (d) => (isDual(d) ? {} : hide), help: 'The manual that the unit shows and that control changes reach' });
  add('transOn', 'Transpose', G.trans, lamp); add('trans', 'Amount', G.trans, { options: range(13).map((i) => [i - 6, `${signed(i - 6)} semi`]) });
  add('rotSpeed', 'Speed', G.rotor, { options: [[0, 'Stop'], [1, 'Slow'], [2, 'Fast'], [3, 'Fast (3)']] }); add('hornAngle', 'Horn Stopped At', G.rotor, { generator: false, help: 'The unit writes it' }); add('rotAngle', 'Rotor Stopped At', G.rotor, { generator: false, help: 'The unit writes it' });

  add = adder(out, '', 'organ');
  add('organOn', 'On', G.organ, lamp); add('organLevel', 'Level', G.organ, LEVEL); add('organ', 'Model', G.organ, { options: named(D.MODELS), relayout: true, help: 'B3 Bass with Dual Organ: bass on the lower manual, B3 on the upper one' });
  add('vibType', 'Vibrato Type', G.organ, { options: named(D.VIBRATO), help: 'For both manuals' }); add('organSust', 'Sustped', G.organ, sustain); add('organPedal', 'Ctrlped', G.organ, pedal);
  add('manual', 'Manual Organ', G.organ, { ...lamp, help: 'An organ of its own, the same for all programs, that follows the real drawbars. Then the settings here have no effect' });
  handParams(out, 'U'); handParams(out, 'L');

  add = adder(out, '', 'piano');
  add('pianoOn', 'On', G.piano, lamp); add('pianoLevel', 'Level', G.piano, LEVEL); zone(add, 'pianoZone', G.piano); add('pianoOct', 'Octave Shift', G.piano, octave); add('pianoSust', 'Sustped', G.piano, sustain); add('pianoPedal', 'Ctrlped', G.piano, pedal);
  /** A sound chosen by its place in the unit: a program change does it, and the number of the old one no longer counts. */
  const pick = (id, label, group, key, msb, more) => { add(id, label, group, { ...more, set: (d, v) => { P.write(d, id, v); P.write(d, key, 0); } }); out.at(-1).help = `${more.help ? `${more.help}. ` : ''}Sent as bank MSB ${msb}, bank LSB and program change`; };
  pick('type', 'Type', G.sound, 'pianoId', 3, { options: named(D.PIANOS), relayout: true }); pick('model', 'Model', G.sound, 'pianoId', 3, { control: 'list', options: range(D.PIANO_MODELS).map((i) => [i, String(i + 1)]), help: 'By number: the unit does not send the names' });
  pick('variation', 'Variation', G.sound, 'pianoId', 3, { options: range(4).map((i) => [i, String(i + 1)]), dynamic: (d) => (rd(d, 'type') === CLAV ? { options: named(['A: neck', 'B: bridge', 'C: both, in phase', 'D: both, out of phase']) } : {}), help: 'Of a Clavinet: its pick-ups' });
  add('pianoId', 'Piano ID', G.sound, id32('pianoId', '', 'The number that names the piano. 0: by its type and model'));
  add('touch', 'Kbd Touch', G.sound, { options: named(['Normal', '1', '2', '3']) }); add('acoustics', 'String Res / Soft Release', G.sound, { options: named(['Off', 'String Res', 'Soft Release', 'String + Soft']) });
  add('pianoEq', 'Equalizer', G.sound, { control: 'list', options: named(TIMBRE[0]), dynamic: (d) => { const t = TIMBRE[{ [ELECTRIC]: 1, [CLAV]: 2 }[rd(d, 'type')] ?? 0], v = rd(d, 'pianoEq'); return { options: v < t.length ? named(t) : [...named(t), [v, `${t[v % t.length]} (${v})`]] }; } });

  add = adder(out, '', 'synth');
  add('synthOn', 'On', G.synth, lamp); add('synthLevel', 'Level', G.synth, LEVEL); zone(add, 'synthZone', G.synth); add('synthOct', 'Octave Shift', G.synth, octave); add('synthSust', 'Sustped', G.synth, sustain); add('synthPedal', 'Ctrlped', G.synth, pedal);
  pick('sample', 'Sample', G.synth, 'sampleId', 4, { control: 'list', options: range(D.SAMPLES).map((i) => [i, String(i + 1)]), help: 'By number: the unit does not send the names. It loads the settings of the sample too' });
  add('sampleId', 'Sample ID', G.synth, id32('sampleId', '', 'The number that names the sample. 0: by its place in the list'));
  add('attack', 'Attack', G.env, show(D.ATTACK)); add('decRel', 'Decay / Release', G.env, { ...show(range(121).map((i) => (i === 60 ? 'Sustain' : `${i < 60 ? 'Decay' : 'Release'} ${D.DECAY_RELEASE[i]}`)), -60), parse: decRel, help: 'Left: the sound fades while the key is held. Middle: it holds. Right: it fades after the key' });
  add('dynamics', 'Dynamics', G.env, { options: named(['Off', '1', '2', '3']) }); add('filterOn', 'Filter', G.env, { ...lamp, help: 'A low pass that follows velocity' });
  const own = 'The unit takes it from the sample: the panel has no control for it';
  add('filter', 'Filter Type', G.own, { options: range(6).map((i) => [i, String(i)]), help: own }); add('track', 'Filter KB Track', G.own, { options: range(4).map((i) => [i, String(i)]), help: own }); add('freq', 'Filter Frequency', G.own, { help: own }); add('velFreq', 'Filter Velocity', G.own, { help: own }); add('release', 'Release', G.own, { help: own });

  add = adder(out, '', 'fx');
  add('fx1On', 'On', G.fx1, lamp); add('fx1Src', 'Source', G.fx1, SOURCES); add('fx1Type', 'Type', G.fx1, { options: named(D.FX1) }); add('fx1Rate', 'Rate', G.fx1, TEN); add('fx1Pedal', 'Ctrlped', G.fx1, { ...lamp, help: 'The control pedal moves the amount of Tremolo and Panning, or the rate of Wah-Wah and Ring Mod' });
  add('fx2On', 'On', G.fx2, lamp); add('fx2Src', 'Source', G.fx2, SOURCES); add('fx2Type', 'Type', G.fx2, { options: named(D.FX2) }); add('fx2Rate', 'Rate', G.fx2, show(D.FX2_RATE)); add('deep', 'Deep', G.fx2, lamp);
  add('delOn', 'On', G.delay, lamp); add('delSrc', 'Source', G.delay, SOURCES); add('delRate', 'Tempo', G.delay, DELAY); add('delMix', 'Dry / Wet', G.delay, TEN); add('delFb', 'Feedback', G.delay, { options: named(['Off', '1', '2', '3']) }); add('pong', 'Ping Pong', G.delay, lamp);
  add('ampOn', 'On', G.spk, lamp); add('ampSrc', 'Source', G.spk, SOURCES); add('ampType', 'Model', G.spk, { options: named(D.AMPS) }); add('drive', 'Drive / Comp', G.spk, TEN);
  add('eqOn', 'On', G.eq, lamp); add('eqSrc', 'Source', G.eq, SOURCES); add('low', 'Bass', G.eq, DB); add('mid', 'Mid', G.eq, DB); add('midFreq', 'Mid Freq', G.eq, show(D.MID)); add('high', 'Treble', G.eq, DB);
  add('verbOn', 'On', G.verb, lamp); add('verb', 'Type', G.verb, { options: named(D.REVERBS) }); add('wet', 'Dry / Wet', G.verb, TEN); add('bright', 'Bright', G.verb, lamp);
  return out;
}
/** "Release 1.2 s", "decay 80 ms", "sustain". */
const DECAYS = reader(D.DECAY_RELEASE.slice(0, 60), -60), RELEASES = reader(D.DECAY_RELEASE.slice(61), 1);
function decRel(t) { const s = String(t).trim(); return /^sus|^0$/i.test(s) ? 0 : /^dec/i.test(s) ? DECAYS(s.replace(/^\D+/, '')) : RELEASES(s.replace(/^[a-z ]+/i, '')); }

export const SECTIONS = [{ key: 'zones', label: 'Zones' }, { key: 'common', label: 'Common' }, { key: 'organ', label: 'Organ' }, { key: 'lower', label: 'Lower Manual' }, { key: 'piano', label: 'Piano' }, { key: 'synth', label: 'Sample Synth' }, { key: 'fx', label: 'Effects' }];
export const LAYOUT = Object.values(G).map((group) => (group === G.bars ? { group, wide: true } : { group }));
const FOCUS = 'Control changes reach the organ manual in focus. The editor moves the focus (Edit Lower Manual, control change 8) before it sends a setting of the other manual. The unit then shows that manual. Without Dual Organ only the upper manual gets settings.';
export const GROUP_INFO = { [G.hand]: { note: FOCUS }, [G.low]: { note: 'Heard with Dual Organ: KBD Split on the Common tab.' }, [G.own]: { note: 'The unit loads these with a sample. They are in the program only.' } };
export const PARTS = [{ key: 'organ', on: 'organOn' }, { key: 'lower' }, { key: 'piano', on: 'pianoOn' }, { key: 'synth', on: 'synthOn' }].map((p) => ({ ...p, label: { organ: 'Organ', lower: 'Organ, lower manual', piano: 'Piano', synth: 'Sample Synth' }[p.key] }));
