// Nord Electro 7: the controls of a program, in the order of its panel. Names, lists and texts are the ones of its display, its panel and its
// manual (docs/devices/clavia-nordelectro7.md); bits: clavia-nordelectro7-data.js.
import * as D from './clavia-nordelectro7-data.js';
import { CATEGORIES } from './clavia-nordstage4-data.js';
import { SHOW } from './clavia-nordwave2-data.js';
import { programList } from '../generic/program-list.js';
import { controlsOf, range, named, signed, hide, lamp, show, only, FILE_ONLY } from './clavia-nord-controls.js';

const { P, CHAINS } = D, rd = (d, k) => P.read(d, k);
/** The sections that share an effect: Delay and Comp with Global, the reverb amount without Layer Send. */
export const shares = (d, f) => (CHAINS.includes(f.suffix) && ((/^del/.test(f.plain) && rd(d, 'delGlobal')) || (/^comp/.test(f.plain) && rd(d, 'compGlobal')) || (/^wet/.test(f.plain) && !rd(d, 'verbSend'))) ? CHAINS : [f.suffix]);
const { adder, id32, DELAY } = controlsOf(P, { ...D, link: (d, f) => shares(d, f).map((s) => f.plain + s) });
const TEN = show(D.TEN), DB = show(range(121).map((i) => SHOW.db(i - 60)), -60), part = (n, by, sign = false) => show(range(n).map((v) => (v / by).toFixed(1)).map((t) => (sign && t !== '0.0' ? `+${t}` : t)));
const both = (top, by) => show(range(2 * top + 1).map((i) => { const v = (i - top) / by; return `${v > 0 ? '+' : ''}${v.toFixed(1)}`; }), -top);
export const [SAMPLES, ANALOG, FM] = [0, 1, 2], [B3, VOX, FARF, PIPE, SOFT, BASS] = range(6);
const FEET = ['16 ft', '5 1/3 ft', '8 ft', '4 ft', '2 2/3 ft', '2 ft', '1 3/5 ft', '1 1/3 ft', '1 ft'];
const BARS = [FEET, ['16 ft', '8 ft', '4 ft', '2 ft', 'II', 'III', 'IV', 'Soft', 'Bright'], ['Bass 16', 'Strings 16', 'Flute 8', 'Oboe 8', 'Trumpet 8', 'Strings 8', 'Flute 4', 'Strings 4', '2 2/3'], FEET, FEET, FEET], CLAV = 3, ELECTRIC = 2, SUPER = 5;
const TIMBRE = [['None', 'Soft', 'Mid', 'Bright'], ['None', 'Soft', 'Mid', 'Bright', 'Dyno 1', 'Dyno 2'], ['None', 'Soft', 'Treble', 'Soft + Treble', 'Brilliant', 'Soft + Brilliant', 'Treble + Brilliant', 'Soft + Treble + Brilliant']];
export const G = {
  about: 'Program', split: 'Keyboard Split', trans: 'Transpose', aux: 'Aux KB', rotor: 'Rotary Speaker', verb: 'Reverb', organ: 'Organ', vib: 'Vibrato / Chorus', one: 'Preset 1', barsOne: 'Drawbars, Preset 1', two: 'Preset 2', barsTwo: 'Drawbars, Preset 2',
  piano: 'Piano', sound: 'Piano Sound', synth: 'Synth', source: 'Sound', voice: 'Voice', vibrato: 'Vibrato', sample: 'Sample', osc: 'Oscillators', fm: 'FM', ops: 'Partials', fmKey: 'FM Keyboard Tracking', env: 'Amp Envelope', filter: 'Filter', env2: 'Filter Envelope',
  fx1: 'Mod 1', fx2: 'Mod 2', eq: 'EQ / Amp', delay: 'Delay', comp: 'Compressor', send: 'Reverb Amount', by: 'Moved by the Pedal',
};
/** Which list of vibrato types an organ model has: its key, or none for the pipes. */
export const vibOf = (d) => ({ [VOX]: 'vibVox', [FARF]: 'vibFarf', [PIPE]: null })[rd(d, 'organ')] ?? (rd(d, 'organ') === PIPE ? null : 'vibB3');
const hasPerc = (d) => [B3, BASS].includes(rd(d, 'organ')), mode = (d) => rd(d, 'mode'), is = (...m) => (d) => m.includes(mode(d)), filtered = (d) => mode(d) === ANALOG || (mode(d) === SAMPLES && rd(d, 'filterOn') === 1);
/** Shows a value that the unit does not use too, when a program has it. */
const known = (list, k) => ({ options: named(list), dynamic: (d) => (rd(d, k) < list.length ? {} : { options: [...named(list), [rd(d, k), `${rd(d, k)} (not used)`]] }) });
const octave = { options: range(13).map((i) => [i - 6, signed(i - 6)]) }, sustain = { ...lamp, help: 'The sustain pedal works on this section' }, stick = { ...lamp, help: 'The pitch stick works on this section' }, STEPS = { options: named(['Off', '1', '2', '3']) };
const zone = (add, id, group, help) => add(id, 'KB Zone', group, { ...known(D.ZONES, id), help: help ?? 'Lo and Up are the two sides of the split. Without a split it has no effect' });
const BY = { ...lamp, generator: false }, byHelp = 'The expression pedal moves it from 0 to the value of the setting';

/** One set of drawbars. */
function barParams(out, s, group, bars) {
  const add = adder(out, s, 'organ'), rocker = { format: (v) => (v > 4 ? `On (${v})` : `Off (${v})`), parse: (t) => (/^\s*on/i.test(t) ? 8 : /^\s*off/i.test(t) ? 0 : /^\s*[0-8]\s*$/.test(t) ? Number(t) : null) }, bassTwo = (d) => s === 'II' && rd(d, 'organ') === BASS;
  range(9).forEach((n) => add(`bar${n + 1}`, `Drawbar ${n + 1}`, bars, { control: 'fader', dynamic: (d) => (bassTwo(d) && n > 1 ? hide : bassTwo(d) ? { label: ['16 ft', '8 ft'][n] } : { label: BARS[rd(d, 'organ')]?.[n] ?? `Drawbar ${n + 1}`, ...(rd(d, 'organ') === FARF ? rocker : {}) }) }));
  add('vib', 'Vibrato / Chorus', group, { ...lamp, help: 'With the Pipe organ: less exact tuning' }); const perc = (id, label, more) => add(id, label, group, only((d) => hasPerc(d), more));
  perc('perc', 'Percussion', lamp); perc('percThird', 'Harmonic', { options: named(['Second', 'Third']) }); perc('percFast', 'Decay', { options: named(['Slow', 'Fast']) }); perc('percSoft', 'Volume', { options: named(['Normal', 'Soft']) });
}

/** The effects of one section. */
function fxParams(out, s, section) {
  const add = adder(out, s, section), by = (id, label) => add(`${id}By`, label, G.by, { ...BY, help: byHelp });
  add('fx1On', 'On', G.fx1, lamp); add('fx1Type', 'Type', G.fx1, { options: named(D.FX1) }); add('fx1Rate', 'Rate / Wah', G.fx1, TEN); add('fx1Amt', 'Amount', G.fx1, TEN);
  add('fx2On', 'On', G.fx2, lamp); add('fx2Type', 'Type', G.fx2, { options: named(D.FX2) }); add('fx2Rate', 'Rate', G.fx2, TEN); add('fx2Amt', 'Amount', G.fx2, TEN); add('fx2Wide', 'Wide', G.fx2, { ...lamp, help: 'Stereo instead of mono' });
  add('ampOn', 'On', G.eq, lamp); add('ampType', 'Amp', G.eq, { options: named(D.AMPS), help: 'Tube: no amplifier model, only the overdrive' }); add('drive', 'Drive', G.eq, TEN); add('low', 'Bass', G.eq, DB); add('mid', 'Mid', G.eq, DB); add('midFreq', 'Mid Freq', G.eq, show(D.MID)); add('high', 'Treble', G.eq, DB);
  add('delOn', 'On', G.delay, lamp); add('delRate', 'Tempo', G.delay, DELAY); add('delMix', 'Dry / Wet', G.delay, TEN); add('delFb', 'Feedback', G.delay, TEN); add('delFilter', 'FB Filter', G.delay, { options: named(['Off', 'LP', 'HP', 'BP']) }); add('pong', 'Ping Pong', G.delay, STEPS); add('delAnalog', 'Analog', G.delay, { ...lamp, help: 'A tempo change bends the pitch of the repeats' });
  add('compOn', 'On', G.comp, lamp); add('comp', 'Amount', G.comp, TEN); add('wet', 'Dry / Wet', G.send, { ...TEN, help: 'Without Layer Send the same for all sections' });
  by('fx1Rate', 'Mod 1 Rate'); by('fx1Amt', 'Mod 1 Amount'); by('fx2Rate', 'Mod 2 Rate'); by('fx2Amt', 'Mod 2 Amount'); by('drive', 'Drive'); by('delRate', 'Delay Tempo'); by('delFb', 'Delay Feedback'); by('delMix', 'Delay Dry / Wet'); by('wet', 'Reverb Dry / Wet');
}

export function program(place) {
  const out = []; let add = adder(out, '', 'common');
  out.push(place, { key: 'category', label: 'Category', group: G.about, section: 'common', offset: 16, options: CATEGORIES, generator: false, dynamic: (d) => (CATEGORIES.some(([v]) => v === d[16]) ? {} : { options: [[d[16], `No Cat (${d[16]})`], ...CATEGORIES] }), help: FILE_ONLY });
  add('split', 'KB Split', G.split, lamp); add('splitAt', 'Position', G.split, { options: named(D.SPLIT_AT) }); add('splitWidth', 'X-Fade', G.split, { options: named(['Off', '1', '2']), help: 'How far the two sides fade into each other. 1: 6 semitones to each side, 2: 12' });
  add('transOn', 'Transpose', G.trans, lamp); add('trans', 'Amount', G.trans, { options: range(13).map((i) => [i - 6, `${signed(i - 6)} semi`]) });
  add('aux', 'Aux KB', G.aux, { ...lamp, help: 'A second keyboard plays one section, on the Aux KB MIDI Channel of the MIDI menu' }); add('auxTo', 'Plays', G.aux, { control: 'list', options: named(D.AUX) });
  add('rotorOn', 'On', G.rotor, lamp); add('rotorSrc', 'Source', G.rotor, { options: named(['Organ', 'Piano', 'Synth']) }); add('rotSpeed', 'Speed', G.rotor, { options: named(['Stop', 'Slow', 'Fast']) }); add('rotorDrive', 'Drive', G.rotor, TEN); add('fixAngle', 'Fix Angle', G.rotor, { ...lamp, help: 'The rotors always stop at the same angle' });
  const angle = { control: 'number', input: 'number', generator: false, noRandom: true, help: 'The unit writes it' }; add('hornAngle', 'Horn Stopped At', G.rotor, angle); add('rotAngle', 'Rotor Stopped At', G.rotor, angle);
  add('verbOn', 'On', G.verb, lamp); add('verb', 'Type', G.verb, { options: named(D.REVERBS) }); add('verbColor', 'Bright / Dark', G.verb, { options: named(['Off', 'Bright', 'Dark']) }); add('chorale', 'Chorale', G.verb, lamp);
  const spread = (id, label, group, plain, help) => add(id, label, group, { ...lamp, relayout: true, help, set: (d, v) => { P.write(d, id, v); const from = CHAINS[rd(d, 'fxFocus')] ?? 'O'; if (id === 'verbSend' ? !v : v) for (const f of Object.values(P.F)) if (f.suffix === from && plain.test(f.plain)) for (const s of CHAINS) P.write(d, f.plain + s, rd(d, f.key)); } });
  spread('verbSend', 'Layer Send', G.verb, /^wet/, 'Each section has its own reverb amount'); spread('delGlobal', 'Delay Global', G.verb, /^del/, 'One delay setting for all sections'); spread('compGlobal', 'Comp Global', G.verb, /^comp/, 'One compressor setting for all sections');
  add('fxFocus', 'FX Focus', G.verb, { options: named(['Organ', 'Piano', 'Synth']), help: 'The section whose effects the panel and control changes reach' });

  add = adder(out, '', 'organ');
  add('organOn', 'On', G.organ, lamp); add('organLevel', 'Level', G.organ, TEN); zone(add, 'organZone', G.organ, 'With Lo + Up and a split, Preset 2 plays Lo and Preset 1 plays Up'); add('organ', 'Model', G.organ, { options: named(D.MODELS), relayout: true, help: 'B3 Bass: Preset 2 is the bass, with two drawbars' });
  adder(out, 'U', 'organ')('organOct', 'Octave Shift', G.organ, { ...octave, help: 'Of Preset 1' }); adder(out, 'L', 'organ')('organOct', 'Octave Shift, Lower', G.organ, { ...octave, help: 'Of Preset 2' });
  add('organSust', 'Sustped', G.organ, sustain); add('swellOn', 'Sw Ped', G.organ, { ...lamp, help: 'The expression pedal is the swell pedal of the organ' }); add('organStick', 'PStick', G.organ, stick); add('organLevelBy', 'Level by Pedal', G.organ, { ...BY, help: byHelp });
  const vib = (id, list) => add(id, 'Type', G.vib, only((d) => vibOf(d) === id, { options: named(list), help: 'For both presets' })); vib('vibB3', D.VIBRATO[0]); vib('vibVox', D.VIBRATO[1]); vib('vibFarf', D.VIBRATO[2]); add('vibDeep', 'Deep Chorus', G.vib, lamp); add('percPoly', 'Percussion Poly', G.vib, only(hasPerc, { ...lamp, help: 'Every key has its percussion, not only the first one' }));
  add('set1', 'Upper Plays Preset 1', G.vib, { ...lamp, help: 'Off: Drwb Live, the real drawbars. A program does not keep their positions' }); add('set2', 'Preset 2 in Focus', G.vib, { ...lamp, help: 'The preset that the panel and control changes reach' }); add('lock', 'Lock', G.vib, { ...lamp, help: 'The real drawbars do not change Preset 1' });
  barParams(out, 'I', G.one, G.barsOne); barParams(out, 'II', G.two, G.barsTwo);

  add = adder(out, '', 'piano');
  add('pianoOn', 'On', G.piano, lamp); add('pianoLevel', 'Level', G.piano, TEN); zone(add, 'pianoZone', G.piano); add('pianoOct', 'Octave Shift', G.piano, octave); add('pianoSust', 'Sustped', G.piano, sustain); add('pianoStick', 'PStick', G.piano, stick); add('pianoLevelBy', 'Level by Pedal', G.piano, { ...BY, help: byHelp });
  /** A sound chosen by its place in the unit: the number of the old one no longer counts. */
  const pick = (id, label, group, key, more) => add(id, label, group, { ...more, set: (d, v) => { P.write(d, id, v); P.write(d, key, 0); } });
  pick('type', 'Category', G.sound, 'pianoId', { options: named(D.PIANOS), relayout: true }); pick('model', 'Model', G.sound, 'pianoId', { control: 'list', options: range(D.PIANO_MODELS).map((i) => [i, String(i + 1)]), help: 'By number: the unit does not send the names' });
  pick('variation', 'Variation', G.sound, 'pianoId', { options: range(4).map((i) => [i, String(i + 1)]), dynamic: (d) => (rd(d, 'type') === CLAV ? { options: named(['A: neck', 'B: bridge', 'C: both, in phase', 'D: both, out of phase']) } : {}), help: 'Of a Clavinet: its pick-ups' });
  add('pianoId', 'Piano ID', G.sound, id32('pianoId', '', 'The number that names the piano. 0: by its category and model'));
  add('touch', 'KB Touch', G.sound, known(['Heavy', 'Medium', 'Light'], 'touch')); add('stringRes', 'String Res', G.sound, { ...lamp, help: 'Grand and upright pianos only' }); add('pianoUni', 'Unison', G.sound, STEPS); add('dynComp', 'Dyn Comp', G.sound, STEPS);
  add('timbre', 'Timbre', G.sound, { control: 'list', options: named(TIMBRE[0]), dynamic: (d) => { const t = TIMBRE[{ [ELECTRIC]: 1, [CLAV]: 2 }[rd(d, 'type')] ?? 0], v = rd(d, 'timbre'); return { options: v < t.length ? named(t) : [...named(t), [v, `${v} (not used)`]] }; } });

  add = adder(out, '', 'synth');
  add('synthOn', 'On', G.synth, lamp); add('synthLevel', 'Level', G.synth, TEN); zone(add, 'synthZone', G.synth); add('synthOct', 'Octave Shift', G.synth, octave); add('synthSust', 'Sustped', G.synth, sustain); add('synthStick', 'PStick', G.synth, stick); add('bend', 'PStick Range', G.synth, { control: 'list', options: named(D.BENDS) }); add('synthLevelBy', 'Level by Pedal', G.synth, { ...BY, help: byHelp });
  add('mode', 'Type', G.source, { options: named(D.MODES), relayout: true }); add('preset', 'From Preset', G.source, { control: 'list', ...programList({ object: 'synthPreset', count: P.F.preset.hi + 1, label: (v) => String(v + 1) }), generator: false, noRandom: true, help: 'The synth preset that was loaded, by number: the unit does not send the names' }); add('edited', 'Preset Changed', G.source, { ...lamp, generator: false });
  add('voice', 'Voice Mode', G.voice, { options: named(D.VOICES) }); add('glide', 'Glide', G.voice, only((d) => rd(d, 'voice') > 0, STEPS)); add('unison', 'Unison', G.voice, STEPS); add('dynamics', 'Dynamics', G.voice, STEPS);
  add('vibOn', 'Vibrato', G.vibrato, lamp); add('vibRate', 'Rate', G.vibrato, show(D.VIB_RATE)); add('vibAmt', 'Amount', G.vibrato, part(51, 5)); add('vibDelay', 'Delay', G.vibrato, show(range(31).map((v) => (v ? `${(v / 10).toFixed(1)} s` : 'Off')))); add('wheelVib', 'By Wheel', G.vibrato, { ...lamp, help: 'The modulation wheel moves the vibrato' });
  // 16384 places: a list of the hundreds, and a list of the numbers of one hundred
  const spot = (d) => rd(d, 'sample'), choose = (d, v) => { P.write(d, 'sample', Math.max(0, Math.min(P.F.sample.hi, v))); P.write(d, 'sampleId', 0); }, numbers = (h) => range(Math.min(100, P.F.sample.hi + 1 - h * 100)).map((i) => [h * 100 + i, String(h * 100 + i + 1)]);
  out.push({ key: 'sampleFrom', label: 'Samples', group: G.sample, section: 'synth', offset: P.F.sample.at >> 3, control: 'list', options: range(164).map((h) => [h, `${h * 100 + 1} to ${Math.min(P.F.sample.hi + 1, h * 100 + 100)}`]), relayout: true, generator: false, noRandom: true, get: (d) => Math.floor(spot(d) / 100), set: (d, h) => choose(d, h * 100 + (spot(d) % 100)), dynamic: (d) => (is(SAMPLES)(d) ? {} : hide), help: 'The hundred of the sample' });
  add('sample', 'Sample', G.sample, { control: 'list', options: numbers(0), noRandom: true, help: 'By number: the unit does not send the names', set: choose, dynamic: (d) => (is(SAMPLES)(d) ? { options: numbers(Math.floor(spot(d) / 100)) } : hide) }); add('sampleId', 'Sample ID', G.sample, only(is(SAMPLES), id32('sampleId', '', 'The number that names the sample. 0: by its place in the list')));
  const two = (d) => mode(d) === ANALOG && rd(d, 'waveA') !== SUPER;
  add('waveA', 'Osc A', G.osc, only(is(ANALOG), { options: named(D.WAVES), relayout: true })); add('waveB', 'Osc B', G.osc, only(two, { options: named(D.WAVES_B), help: 'Off with Super Saw' })); add('detune', 'Detune', G.osc, only(is(ANALOG), part(31, 3))); add('semi', 'Semi', G.osc, only(two, { control: 'list', options: range(49).map((i) => [i - 24, signed(i - 24)]), help: 'The pitch of Osc B' })); add('mix', 'Mix', G.osc, only(two, { ...both(20, 2), help: 'Left: Osc A. Right: Osc B' }));
  const fm = (id, label, group, more) => add(id, label, group, only(is(FM), more)); fm('alg', 'Algorithm', G.fm, { control: 'list', options: range(10).map((i) => [i, String(i + 1)]) }); fm('fmAmt', 'Amount', G.fm, TEN); fm('fmFb', 'Feedback', G.fm, show(range(29).map((v) => ((v * 10) / 28).toFixed(1)))); fm('envB', 'Env Body', G.fm, TEN); fm('envS', 'Env Spectra', G.fm, TEN); fm('balance', 'Balance', G.fm, { ...both(15, 1.5), help: 'Left: Body. Right: Spectra' }); fm('fmAmtBy', 'Amount By', G.fm, { ...BY, help: byHelp });
  const MOD = { control: 'list', options: named(D.MODULATOR) }, CAR = { control: 'list', options: named(D.CARRIER) }; fm('modB', 'Body Modulator', G.ops, MOD); fm('modS', 'Spectra Modulator', G.ops, MOD); fm('carB', 'Body Carrier', G.ops, CAR); fm('carS', 'Spectra Carrier', G.ops, CAR);
  const low = show(range(11).map((v) => (v ? `-${v}` : '0'))); fm('amtLo', 'Amount Low', G.fmKey, { help: 'More modulation for notes below middle C' }); fm('amtHi', 'Amount High', G.fmKey, { ...low, help: 'Less modulation for notes above middle C' }); fm('trkAtk', 'Attack', G.fmKey, { help: 'Longer for low notes, shorter for high notes' }); fm('trkRel', 'Decay / Release', G.fmKey, { help: 'Longer for low notes, shorter for high notes' });
  const DECAY = show(D.DECAY.map((t, i) => (i === 127 ? 'Sustain' : t))), ATTACK = show(D.ATTACK), RELEASE = show(D.DECAY), mod = is(FM), low2 = (more) => only((d) => mod(d) || filtered(d), more);
  add('attack', 'Attack', G.env, ATTACK); add('decay', 'Decay', G.env, DECAY); add('sustain', 'Sustain', G.env, TEN); add('release', 'Release', G.env, RELEASE);
  add('filterOn', 'On', G.filter, only(is(SAMPLES), { ...lamp, relayout: true, help: 'For samples. With Analog the filter is always on' })); add('freq', 'Freq', G.filter, only(filtered, show(D.CUTOFF))); add('res', 'Res', G.filter, only(filtered, TEN)); add('track', 'KB Track', G.filter, only(filtered, { options: named(['Off', '1/3', '2/3', '3/3']) })); add('filterDrive', 'Drive', G.filter, only((d) => mod(d) || filtered(d), { ...TEN, help: 'With FM: overdrive for the FM sound' })); add('envAmt', 'Env Amt', G.filter, only(filtered, TEN)); add('freqBy', 'Freq by Pedal', G.filter, only(filtered, { ...BY, help: byHelp }));
  add('attack2', 'Attack', G.env2, low2(ATTACK)); add('decay2', 'Decay', G.env2, low2(DECAY)); add('sustain2', 'Sustain', G.env2, low2(TEN)); add('release2', 'Release', G.env2, low2(RELEASE)); add('velOn', 'Velocity', G.env2, low2({ ...lamp, help: 'Velocity moves this envelope' })); add('vel', 'Velocity Amount', G.env2, low2({ options: named(['1', '2', '3']) }));
  CHAINS.forEach((s) => fxParams(out, s, `fx${s}`));
  return out;
}

export const SECTIONS = [{ key: 'zones', label: 'Zones' }, { key: 'common', label: 'Common' }, { key: 'organ', label: 'Organ' }, { key: 'piano', label: 'Piano' }, { key: 'synth', label: 'Synth' }, { key: 'fxO', label: 'Organ Effects' }, { key: 'fxP', label: 'Piano Effects' }, { key: 'fxS', label: 'Synth Effects' }];
export const LAYOUT = Object.values(G).map((group) => (group === G.barsOne || group === G.barsTwo ? { group, wide: true } : { group }));
const FOCUS = 'Control changes reach the organ preset in focus. The editor moves the focus (Preset 2 in Focus, control changes 59 and 65) before it sends a setting of the other preset. The unit then shows that preset.', FX = 'Control changes reach the effects of the section in FX Focus. The editor moves the focus (control change 31) before it sends a setting of another section. A section that is off gets its settings with Send.';
export const GROUP_INFO = { [G.one]: { note: FOCUS }, [G.two]: { note: 'With a split and KB Zone Lo + Up it plays the lower side.' }, [G.fx1]: { note: FX }, [G.env2]: { note: 'With FM it is the envelope of Spectra; the Amp envelope is also the one of Body.' } };
export const PARTS = [{ key: 'organ', on: 'organOn', label: 'Organ' }, { key: 'piano', on: 'pianoOn', label: 'Piano' }, { key: 'synth', on: 'synthOn', label: 'Synth' }];
