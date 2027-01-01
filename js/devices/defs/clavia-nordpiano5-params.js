// Nord Piano 5: the controls of a program, in the order of the panel. Names, lists and texts are the ones of the display and the manual
// (docs/devices/clavia-nordpiano5.md); bits: clavia-nordpiano5-data.js.
import * as D from './clavia-nordpiano5-data.js';
import { CATEGORIES } from './clavia-nordstage2-data.js';
import { SHOW } from './clavia-nordwave2-data.js';
import { controlsOf, range, named, signed, lamp, show, reader, FILE_ONLY } from './clavia-nord-controls.js';

const { P } = D, rd = (d, k) => P.read(d, k), { adder, id32, DELAY } = controlsOf(P, D);
const TEN = show(D.TEN), DB = show(range(121).map((i) => SHOW.db(i - 60)), -60), LEVEL = show(D.LEVEL), STEPS = { options: named(['Off', '1', '2', '3']) };
const CLAV = 3, ELECTRIC = 2, TIMBRE = [['None', 'Soft', 'Mid', 'Bright'], ['None', 'Soft', 'Mid', 'Bright', 'Dyno 1', 'Dyno 2'], ['None', 'Soft', 'Treble', 'Soft + Treble', 'Brilliant', 'Soft + Brilliant', 'Treble + Brilliant', 'Soft + Treble + Brilliant']];
export const G = { about: 'Program', split: 'Keyboard Split', trans: 'Transpose', focus: 'Focus', fx1: 'Mod 1', fx2: 'Mod 2', delay: 'Delay', amp: 'Amp / Comp', eq: 'Equalizer', verb: 'Reverb' };
const OF = { layer: 'Layer', sound: 'Sound', env: 'Envelope and Dynamics', vib: 'Vibrato and Voices' }, groupOf = (l, k) => `${l.label} ${OF[k]}`;
const octave = { options: range(13).map((i) => [i - 6, signed(i - 6)]) };
/** "Release 1.2 s", "decay 80 ms", "sustain". */
const DECAYS = reader(D.DECAY_RELEASE.slice(0, 60), -60), RELEASES = reader(D.DECAY_RELEASE.slice(61), 1);
function decRel(t) { const s = String(t).trim(); return /^sus|^0$/i.test(s) ? 0 : /^dec/i.test(s) ? DECAYS(s.replace(/^\D+/, '')) : RELEASES(s.replace(/^[a-z ]+/i, '')); }

export const isOn = (d, l) => (rd(d, l.on) >> l.n) & 1;
/** The keyboard is split when a layer that is on plays one side only: the unit writes it like this. */
export const splits = (d) => D.LAYERS.some((l) => isOn(d, l) && rd(d, `zone${l.suffix}`) < 2);
export const settle = (d) => { P.write(d, 'splitMode', splits(d) ? 1 : 0); return d; };
/** A program that this editor did not make may differ: only a change of a layer or a side sets it. */
export const SPLITTING = new Set(['pianoLayers', 'synthLayers', ...D.LAYERS.map((l) => `zone${l.suffix}`)]);

export function programParams(place) {
  const out = []; let add = adder(out, '', 'common');
  out.push(place, { key: 'category', label: 'Category', group: G.about, section: 'common', offset: 16, options: CATEGORIES, generator: false, dynamic: (d) => (CATEGORIES.some(([v]) => v === d[16]) ? {} : { options: [[d[16], `No Cat (${d[16]})`], ...CATEGORIES] }), help: FILE_ONLY });
  add('splitAt', 'Key', G.split, { options: named(D.SPLITS), help: 'KB Split of a layer gives it a side' }); add('splitWidth', 'X-Fade', G.split, { options: named(D.WIDTHS), help: 'How far the two sides fade into each other, in semitones on each side' });
  add('transOn', 'Transpose', G.trans, lamp); add('trans', 'Amount', G.trans, { options: range(13).map((i) => [i - 6, `${signed(i - 6)} semi`]) });
  add('pianoFocus', 'Piano', G.focus, { options: named(['A', 'B']), help: 'The layer that the panel shows and that control changes reach' }); add('synthFocus', 'Synth', G.focus, { options: named(['A', 'B']), help: 'The layer that the panel shows and that control changes reach' });

  for (const l of D.LAYERS) {
    const s = l.suffix, g = (k) => groupOf(l, k), id = `soundId${s}`; add = adder(out, s, s);
    out.push({ key: `on${s}`, field: l.on, label: 'On', group: g('layer'), section: s, offset: P.F[l.on].at >> 3, ...lamp, get: (d) => isOn(d, l), set: (d, v) => { const bit = 1 << l.n; P.write(d, l.on, v ? rd(d, l.on) | bit : rd(d, l.on) & ~bit); settle(d); }, help: `Control change ${P.F[l.on].cc} switches both layers` });
    add('zone', 'KB Split', g('layer'), { options: named(D.ZONES), dynamic: (d) => (rd(d, `zone${s}`) > 2 ? { options: [...named(D.ZONES), [3, 'Off (3)']] } : {}), set: (d, v) => { P.write(d, `zone${s}`, v); settle(d); }, help: 'Lower: left of the split key. Upper: right of it. Off: all keys' });
    add('level', 'Level', g('layer'), LEVEL); add('oct', 'Octave Shift', g('layer'), octave); add('sust', 'Sustain Pedal', g('layer'), lamp); add('pedal', 'Volume Pedal', g('layer'), { ...lamp, help: 'The control pedal sets the volume of this layer' });
    if (l.of === 'piano' && !l.n) out.push({ ...pick('detune', 'Layer Detune', g('layer'), s, STEPS), help: `Both piano layers against each other. Control change ${P.F.detune.cc}` });
    /** A sound chosen by its place in the unit: a program change does it, and the number of the old one no longer counts. */
    const sound = (key, label, msb, more) => { add(key, label, g('sound'), { ...more, set: (d, v) => { P.write(d, key + s, v); P.write(d, id, 0); } }); out.at(-1).help = `${more.help ? `${more.help}. ` : ''}Sent as bank MSB ${msb}, bank LSB and program change`; };
    if (l.of === 'piano') {
      sound('type', 'Type', 3, { options: named(D.TYPES), relayout: true }); sound('model', 'Model', 3, { control: 'list', options: range(D.MODELS).map((i) => [i, String(i + 1)]), help: 'By number: the unit does not send the names' });
      sound('variation', 'Variation', 3, { options: range(4).map((i) => [i, String(i + 1)]), dynamic: (d) => (rd(d, `type${s}`) === CLAV ? { options: named(['A: neck', 'B: bridge', 'C: both, in phase', 'D: both, out of phase']) } : {}), help: 'Of a Clavinet: its pick-ups' });
      add('soundId', 'Piano ID', g('sound'), id32('soundId', s, 'The number that names the piano. 0: by its type and model'));
      add('touch', 'KB Touch', g('sound'), { options: named(['Heavy', 'Medium', 'Light']) }); add('acoustics', 'String Res / Soft Release', g('sound'), { options: named(['Off', 'String Res', 'Soft Release', 'String + Soft']) }); add('noise', 'Pedal Noise', g('sound'), lamp); add('dyn', 'Dyn Comp', g('sound'), STEPS);
      add('timbre', 'Timbre', g('sound'), { control: 'list', options: named(TIMBRE[0]), dynamic: (d) => { const t = TIMBRE[{ [ELECTRIC]: 1, [CLAV]: 2 }[rd(d, `type${s}`)] ?? 0], v = rd(d, `timbre${s}`); return { options: v < t.length ? named(t) : [...named(t), [v, `${t[v % t.length]} (${v})`]] }; } });
      continue;
    }
    sound('sample', 'Sample', 4, { control: 'list', options: range(D.SAMPLES).map((i) => [i, String(i + 1)]), help: 'By number: the unit does not send the names. It loads the settings of the sample too' });
    add('soundId', 'Sample ID', g('sound'), id32('soundId', s, 'The number that names the sample. 0: by its place in the list')); add('timbre', 'Timbre', g('sound'), { options: named(['None', 'Soft', 'Bright']) });
    add('attack', 'Attack', g('env'), show(D.ATTACK)); add('decRel', 'Decay / Release', g('env'), { ...show(range(121).map((i) => (i === 60 ? 'Sustain' : `${i < 60 ? 'Decay' : 'Release'} ${D.DECAY_RELEASE[i]}`)), -60), parse: decRel, help: 'Left: the sound fades while the key is held. Middle: it holds. Right: it fades after the key' }); add('dynamics', 'Dynamics', g('env'), STEPS);
    add('vibSrc', 'Vibrato', g('vib'), { options: named(['Off', 'On', 'Delay', 'Button / Pedal']) }); add('vibRate', 'Rate', g('vib'), show(range(61).map((i) => `${(2 + i / 10).toFixed(1)} Hz`))); add('vibAmt', 'Amount', g('vib'), show(range(51).map((i) => (i / 5).toFixed(1)))); add('vibDly', 'Delay', g('vib'), { options: named(['Short', 'Long']) });
    add('voice', 'Voice Mode', g('vib'), { options: named(['Poly', 'Legato', 'Mono']) }); add('glide', 'Glide Rate', g('vib'), STEPS); add('unison', 'Unison', g('vib'), STEPS);
  }

  add = adder(out, '', 'fx'); const src = (n) => ({ options: named(D.SOURCES.slice(0, n)) });
  add('fx1On', 'On', G.fx1, lamp); add('fx1Src', 'Source', G.fx1, src(6)); add('fx1Type', 'Type', G.fx1, { options: named(D.FX1) }); add('fx1Rate', 'Rate', G.fx1, TEN); add('fx1Pedal', 'Control Pedal', G.fx1, { ...lamp, help: 'The control pedal moves the effect' });
  add('fx2On', 'On', G.fx2, lamp); add('fx2Src', 'Source', G.fx2, src(6)); add('fx2Type', 'Type', G.fx2, { options: named(D.FX2) }); add('fx2Rate', 'Rate', G.fx2, TEN); add('deep', 'Deep', G.fx2, lamp);
  add('delOn', 'On', G.delay, lamp); add('delSrc', 'Source', G.delay, src(7)); add('delRate', 'Tempo', G.delay, DELAY); add('delMix', 'Dry / Wet', G.delay, TEN); add('delFb', 'Feedback', G.delay, STEPS); add('pong', 'Ping Pong', G.delay, lamp);
  add('ampOn', 'On', G.amp, lamp); add('ampSrc', 'Source', G.amp, src(6)); add('ampType', 'Type', G.amp, { options: named(D.AMPS) }); add('drive', 'Drive / Comp', G.amp, TEN);
  add('eqOn', 'On', G.eq, lamp); add('eqSrc', 'Source', G.eq, src(7)); add('low', 'Bass', G.eq, DB); add('mid', 'Mid', G.eq, DB); add('midFreq', 'Mid Freq', G.eq, show(D.MID)); add('high', 'Treble', G.eq, DB);
  add('verbOn', 'On', G.verb, lamp); add('verb', 'Type', G.verb, { options: named(D.REVERBS) }); add('wet', 'Dry / Wet', G.verb, TEN); add('colour', 'Color', G.verb, { options: named(D.COLOURS) }); add('chorale', 'Chorale', G.verb, lamp);
  return out;
}
/** A setting of the common block that has its place on a layer's page. */
const pick = (key, label, group, section, more) => { const l = []; adder(l, '', section)(key, label, group, more); return l[0]; };

export const SECTIONS = [{ key: 'zones', label: 'Layers' }, { key: 'common', label: 'Common' }, ...D.LAYERS.map((l) => ({ key: l.suffix, label: l.label })), { key: 'fx', label: 'Effects' }];
export const LAYOUT = [...['split', 'trans', 'focus'].map((k) => ({ group: G[k] })), ...D.LAYERS.flatMap((l) => ['layer', 'sound', ...(l.of === 'synth' ? ['env', 'vib'] : [])].map((k) => ({ group: groupOf(l, k) }))), ...['fx1', 'fx2', 'delay', 'amp', 'eq', 'verb'].map((k) => ({ group: G[k] }))];
