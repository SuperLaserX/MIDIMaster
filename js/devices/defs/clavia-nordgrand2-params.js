// Nord Grand 2: the controls of a program, in the order of the panel. Names, lists and texts are the ones of the display and the manual
// (docs/devices/clavia-nordgrand2.md); bits: clavia-nordgrand2-data.js.
import * as D from './clavia-nordgrand2-data.js';
import { SHOW } from './clavia-nordwave2-data.js';
import { controlsOf, range, named, signed, lamp, show, reader } from './clavia-nord-controls.js';

const { P, LAYERS } = D, rd = (d, k) => P.read(d, k), ALL = LAYERS.map((l) => l.suffix);
/** The layers that share a value: an effect that is Global, and the reverb amount without Layer Send. */
export const shares = (d, f) => ((f.plain.startsWith('eq') && rd(d, 'eqGlobal')) || (f.plain.startsWith('del') && rd(d, 'delGlobal')) || (f.plain.startsWith('comp') && rd(d, 'compGlobal')) || (f.plain === 'wet' && !rd(d, 'verbSend')) ? ALL : [f.suffix]);
const { adder, id32, DELAY } = controlsOf(P, { ...D, link: (d, f) => (f.suffix ? shares(d, f).map((s) => f.plain + s) : [f.key]) });
const TEN = show(D.TEN), DB = show(range(121).map((i) => SHOW.db(i - 60)), -60), LEVEL = show(D.LEVEL), STEPS = { options: named(['Off', '1', '2', '3']) };
const TIMBRE = [['None', 'Soft', 'Mid', 'Bright'], ['None', 'Soft', 'Mid', 'Bright', 'Dyno 1', 'Dyno 2'], ['None', 'Soft', 'Treble', 'Soft + Treble', 'Brilliant', 'Soft + Brilliant', 'Treble + Brilliant', 'Soft + Treble + Brilliant']];
export const G = { about: 'Program', split: 'Keyboard Split', trans: 'Transpose', focus: 'Focus', global: 'Global Effects', verb: 'Reverb' };
const OF = { layer: 'Layer', sound: 'Sound', env: 'Envelope and Dynamics', vib: 'Vibrato and Voices', fx1: 'Mod 1', fx2: 'Mod 2', eq: 'Equalizer', delay: 'Delay', amp: 'Amp', comp: 'Comp / Reverb' };
export const groupOf = (l, k) => `${l.label} ${OF[k]}`;
const octave = { options: range(13).map((i) => [i - 6, signed(i - 6)]) };
/** "Release 1.2 s", "decay 80 ms", "sustain". */
const DECAYS = reader(D.TIMES, -60), RELEASES = reader(D.TIMES, 1);
function decRel(t) { const s = String(t).trim(); if (/^(dec|rel)\w*\s+sus/i.test(s)) return /^d/i.test(s) ? -1 : 60; return /^sus|^0$/i.test(s) ? 0 : /^dec/i.test(s) ? DECAYS(s.replace(/^decay\s*|^dec\s*/i, '')) : RELEASES(s.replace(/^release\s*|^rel\s*/i, '')); }

export const isOn = (d, l) => (rd(d, l.on) >> l.n) & 1;

export function programParams(place) {
  const out = []; let add = adder(out, '', 'common');
  out.push(place);
  add('splitOn', 'On', G.split, lamp); add('splitAt', 'Key', G.split, { options: named(D.SPLITS), help: 'KB Zone of a layer gives it a side' }); add('splitWidth', 'X-Fade', G.split, { options: named(D.WIDTHS), help: 'How far the two sides fade into each other, in semitones on each side' });
  add('transOn', 'Transpose', G.trans, lamp); add('trans', 'Amount', G.trans, { options: range(13).map((i) => [i - 6, `${signed(i - 6)} semi`]) });
  const focus = 'The layer that the panel shows and that control changes reach'; add('pianoFocus', 'Piano', G.focus, { options: named(['A', 'B']), help: focus }); add('synthFocus', 'Synth', G.focus, { options: named(['A', 'B']), help: focus }); add('fxFocus', 'FX Focus', G.focus, { options: named(['Piano', 'Synth']), help: 'Whose effects control changes reach: of the layer in focus there' });
  const one = (what) => ({ ...lamp, help: `All layers use the same ${what}` }); add('eqGlobal', 'Equalizer Global', G.global, one('equalizer')); add('delGlobal', 'Delay Global', G.global, one('delay')); add('compGlobal', 'Comp Global', G.global, one('compressor'));
  add('verbOn', 'On', G.verb, lamp); add('verb', 'Type', G.verb, { options: named(D.REVERBS) }); add('colour', 'Color', G.verb, { options: named(D.COLOURS) }); add('chorale', 'Chorale', G.verb, lamp); add('preDelay', 'Pre-Delay', G.verb, lamp); add('verbSend', 'Layer Send', G.verb, { ...lamp, help: 'On: each layer has its own Dry / Wet. Off: all have the same' });

  for (const l of LAYERS) {
    const s = l.suffix, g = (k) => groupOf(l, k), id = `soundId${s}`; add = adder(out, s, s);
    out.push({ key: `on${s}`, field: l.on, label: 'On', group: g('layer'), section: s, offset: P.F[l.on].at >> 3, ...lamp, get: (d) => isOn(d, l), set: (d, v) => { const bit = 1 << l.n; P.write(d, l.on, v ? rd(d, l.on) | bit : rd(d, l.on) & ~bit); }, help: `Control change ${P.F[l.on].cc} switches both layers` });
    add('zone', 'KB Zone', g('layer'), { options: named(D.ZONES), help: 'With Keyboard Split on. Lower: left of the split key. Upper: right of it' });
    add('level', 'Level', g('layer'), LEVEL); add('oct', 'Octave Shift', g('layer'), octave); add('sust', 'Sustain Pedal', g('layer'), lamp); add('pedal', 'Volume Pedal', g('layer'), { ...lamp, help: 'The control pedal sets the volume of this layer' });
    /** A sound chosen by its place in the unit: the number of the old one no longer counts. */
    const sound = (key, label, more) => add(key, label, g('sound'), { ...more, set: (d, v) => { P.write(d, key + s, v); P.write(d, id, 0); } });
    if (l.of === 'piano') {
      sound('type', 'Type', { options: named(D.TYPES), relayout: true }); sound('model', 'Model', { control: 'list', options: range(D.MODELS).map((i) => [i, String(i + 1)]), help: 'By number: the unit does not send the names' });
      sound('variation', 'Variation', { options: range(4).map((i) => [i, String(i + 1)]), dynamic: (d) => (rd(d, `type${s}`) === D.CLAV ? { options: named(['A: neck', 'B: bridge', 'C: both, in phase', 'D: both, out of phase']) } : {}), help: 'Of a Clavinet: its pick-ups' });
      add('soundId', 'Piano ID', g('sound'), id32('soundId', s, 'The number that names the piano. 0: by its type and model'));
      add('timbre', 'Timbre', g('sound'), { control: 'list', options: named(TIMBRE[0]), dynamic: (d) => { const t = TIMBRE[{ [D.ELECTRIC]: 1, [D.CLAV]: 2 }[rd(d, `type${s}`)] ?? 0], v = rd(d, `timbre${s}`); return { options: v < t.length ? named(t) : [...named(t), [v, `${t[v % t.length]} (${v})`]] }; } });
      add('unison', 'Unison', g('sound'), STEPS); add('touch', 'KB Touch', g('sound'), { options: named(['Heavy', 'Normal', 'Light']) }); add('acoustics', 'String Res / Soft Release', g('sound'), { options: named(['Off', 'String Res', 'Soft Release', 'String + Soft']) }); add('noise', 'Pedal Noise', g('sound'), lamp); add('dyn', 'Dyn Comp', g('sound'), STEPS);
    } else {
      const spot = (d) => rd(d, `sample${s}`), choose = (d, v) => { P.write(d, `sample${s}`, Math.max(0, Math.min(P.F[`sample${s}`].hi, v))); P.write(d, id, 0); }, numbers = (h) => range(Math.min(100, P.F[`sample${s}`].hi + 1 - h * 100)).map((i) => [h * 100 + i, String(h * 100 + i + 1)]);
      out.push({ key: `sampleFrom${s}`, label: 'Samples', group: g('sound'), section: s, offset: P.F[`sample${s}`].at >> 3, control: 'list', options: range(164).map((h) => [h, `${h * 100 + 1} to ${Math.min(P.F[`sample${s}`].hi + 1, h * 100 + 100)}`]), relayout: true, generator: false, noRandom: true, get: (d) => Math.floor(spot(d) / 100), set: (d, h) => choose(d, h * 100 + (spot(d) % 100)), help: 'The hundred of the sample' });
      add('sample', 'Sample', g('sound'), { control: 'list', options: numbers(0), noRandom: true, help: 'By number: the unit does not send the names. It loads the settings of the sample too', set: choose, dynamic: (d) => ({ options: numbers(Math.floor(spot(d) / 100)) }) });
      add('soundId', 'Sample ID', g('sound'), id32('soundId', s, 'The number that names the sample. 0: by its place in the list')); add('timbre', 'Timbre', g('sound'), { options: named(['Normal', 'Soft', 'Bright']) });
      add('attack', 'Attack', g('env'), show(D.ATTACK)); add('decRel', 'Decay / Release', g('env'), { ...show(range(121).map((i) => (i === 60 ? 'Sustain' : i < 60 ? `Decay ${D.TIMES[i]}` : `Release ${D.TIMES[i - 61]}`)), -60), parse: decRel, help: 'Left: the sound fades while the key is held. Middle: it holds. Right: it fades after the key' }); add('dynamics', 'Dynamics', g('env'), STEPS);
      add('vib', 'Vibrato', g('vib'), { options: named(D.VIBRATOS) }); add('vibRate', 'Rate', g('vib'), show(D.VIB_RATE)); add('vibAmt', 'Amount', g('vib'), show(range(51).map((i) => (i / 5).toFixed(1)))); add('vibDly', 'Delay', g('vib'), show(range(30).map((i) => `${((i + 1) / 10).toFixed(1)} s`), 1)); add('vibButton', 'Vibrato Button', g('vib'), { ...lamp, help: 'The button beside the keyboard works on this layer' });
      add('voice', 'Voice Mode', g('vib'), { options: named(['Poly', 'Legato', 'Mono']) }); add('glide', 'Glide Rate', g('vib'), STEPS); add('unison', 'Unison', g('vib'), STEPS);
    }
    add('fx1On', 'On', g('fx1'), lamp); add('fx1Type', 'Type', g('fx1'), { options: named(D.FX1) }); add('fx1Rate', 'Rate', g('fx1'), TEN); add('fx1Amt', 'Amount', g('fx1'), TEN); add('fx1Pedal', 'Control Pedal', g('fx1'), { ...lamp, help: 'The control pedal moves the effect' });
    add('fx2On', 'On', g('fx2'), lamp); add('fx2Type', 'Type', g('fx2'), { options: named(D.FX2) }); add('fx2Rate', 'Rate', g('fx2'), TEN); add('fx2Amt', 'Amount', g('fx2'), TEN); add('mono', 'Mono', g('fx2'), lamp);
    add('ampOn', 'On', g('amp'), lamp); add('ampType', 'Type', g('amp'), { options: named(D.AMPS) }); add('drive', 'Drive', g('amp'), TEN); add('alt', 'Alt Tone', g('amp'), lamp);
    add('eqOn', 'On', g('eq'), lamp); add('eqLow', 'Bass', g('eq'), DB); add('eqMid', 'Mid', g('eq'), DB); add('eqFreq', 'Mid Freq', g('eq'), show(D.MID)); add('eqHigh', 'Treble', g('eq'), DB);
    add('delOn', 'On', g('delay'), lamp); add('delRate', 'Tempo', g('delay'), DELAY); add('delMix', 'Dry / Wet', g('delay'), TEN); add('delFb', 'Feedback', g('delay'), TEN); add('delPong', 'Ping Pong', g('delay'), STEPS); add('delFilter', 'Filter', g('delay'), { options: named(D.FILTERS) }); add('delFlam', 'Flam', g('delay'), lamp);
    add('compOn', 'Comp', g('comp'), lamp); add('comp', 'Amount', g('comp'), TEN); add('wet', 'Reverb Dry / Wet', g('comp'), TEN);
  }
  return out;
}

export const SECTIONS = [{ key: 'zones', label: 'Layers' }, { key: 'common', label: 'Common' }, ...LAYERS.map((l) => ({ key: l.suffix, label: l.label }))];
export const LAYOUT = [...['split', 'trans', 'focus', 'global', 'verb'].map((k) => ({ group: G[k] })), ...LAYERS.flatMap((l) => ['layer', 'sound', ...(l.of === 'synth' ? ['env', 'vib'] : []), 'fx1', 'fx2', 'amp', 'eq', 'delay', 'comp'].map((k) => ({ group: groupOf(l, k) })))];
