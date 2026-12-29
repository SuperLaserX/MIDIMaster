// Erica Synths LXR-02 (OS 1.6.1): the kit's parameters as the unit's own tables have them. P is the unit's parameter
// number, 0-246 = the 247 bytes of a kit; what it shares with the first LXR is in lxr-kit.js. P 1-126 are
// controllers 2-127, P 128-246 are NRPN 0-118. Where each table is in the OS: docs/devices/erica-lxr02.md.
import { NAME, at, VOICES, kitModel, list, named, numbered, nameOf } from './lxr-kit.js';

export { NAME, at, VOICES, named, nameOf, putName, control, CHARS, FILTERS, GROUPS, LFO_VOICE } from './lxr-kit.js';
export const COUNT = 247, SIZE = NAME + COUNT;
export const WAVES = numbered(['Sine', 'Triangle', 'Saw', 'Rectangle', 'Noise', 'PWM']);
const OUTPUTS = numbered(['Stereo 1', 'Stereo 2', 'L1', 'R1', 'L2', 'R2', 'FX']);
export const KITS = Array.from({ length: 64 }, (_x, i) => [i, `Kit ${i}`]);

// ---- the effect: what the four knobs do goes by its type
const FX = 'FX', type = (d) => d[at(234)];
const KNOBS = { 1: ['Overdrive', 'Colour', 'Tone', 'Volume'], 2: ['Frequency'], 3: ['Attack', 'Decay', 'Threshold', 'Gain'], 4: ['Time', 'Range', 'Tone', 'Feedback'] };
const COLOUR = ['Tube bias', 'Fold offset', 'Clip feedback'];
const only = (t) => ({ dynamic: (d) => (type(d) === t ? {} : { hidden: true }) });
function more(add) {
  add(234, 'fxtype', 'Type', FX, 'fx', { ...list([[0, 'Off'], [1, 'Drive'], [2, 'Ring modulator'], [3, 'Compressor'], [4, 'Delay']]), relayout: true });
  add(235, 'fxout', 'Output', FX, 'fx', { ...list(OUTPUTS), help: 'Where the effect is heard. A voice goes through it with its own Output at FX' });
  add(236, 'fxmix', 'Dry/Wet', FX, 'fx', { max: 100 });
  add(237, 'fxdrive', 'Drive Type', FX, 'fx', { ...list([[0, 'Tube'], [1, 'Fold'], [2, 'Clip']]), relayout: true, ...only(1) });
  add(243, 'fxwave', 'Waveform', FX, 'fx', { ...list(WAVES), ...only(2) });
  add(242, 'fxratio', 'Ratio', FX, 'fx', { ...list(named('1:1 2:1 3:1 4:1 6:1 8:1')), ...only(3) });
  add(245, 'fxdelay', 'Delay Type', FX, 'fx', { ...list([[0, 'Delay'], [1, 'Ping pong']]), ...only(4) });
  for (let i = 0; i < 4; i++) {
    add(238 + i, `fx${i + 1}`, `Knob ${i + 1}`, FX, 'fx', { dynamic: (d) => { const l = KNOBS[type(d)]?.[i]; return l ? { label: l, ...(l === 'Colour' ? { help: COLOUR[d[at(237)]] } : l === 'Range' ? { help: 'Low: 1 to 20 ms, high: 20 ms to 0.7 s' } : {}) } : { hidden: true }; } });
  }
  add(114, 'rate', 'Sample Rate', 'All voices', 'fx', { help: 'Lower values take away more of the sample rate of the whole kit' });
  add(246, 'morph', 'Morph Kit', 'All voices', 'fx', { ...list(KITS), help: 'The kit that Morph on the unit goes to. The unit takes it the next time it loads this kit: save the kit there first' });
}

export const MODEL = kitModel({
  count: COUNT, waves: WAVES, outputs: OUTPUTS, semis: true, pw: true,
  tail: '238 239 240 241', tailLabel: (P) => (P >= 238 && P <= 241 ? `FX parameter ${P - 237}` : null),
  more, sections: [{ key: 'fx', label: 'FX' }], init: { fxmix: 50, fx1: 64, fx2: 64, fx3: 64, fx4: 64 },
});
export const { TARGETS, SPAN, PARAMS, BY_KEY, BY_P, SECTIONS, voiceOf, overMidi, placeOf, targetLabel, initKit, messagesFor, everything, take, fromFile } = MODEL;

// ---- kit files of the card: <project>/NN-NAME.snd
export const isKitFile = (name, bytes) => /\.snd$/i.test(name) && bytes?.length === SIZE && bytes.slice(0, NAME).every((c) => c === 0 || (c >= 32 && c < 127));
/** The file's name as the unit writes it: up to five letters of the kit's name. */
export const fileName = (n, d) => `${String(n).padStart(2, '0')}-${nameOf(d).slice(0, 5).replace(/[^A-Za-z0-9!#$%&()@^_`{}~-]/g, '_') || 'Kit'}.snd`;
