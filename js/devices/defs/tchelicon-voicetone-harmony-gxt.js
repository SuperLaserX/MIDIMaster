// TC-Helicon VoiceTone Harmony-G XT (OS 1.2.01), a pedal for harmony, double and effects; see docs/devices/tchelicon-voicetone-harmony-gxt.md.
// Shared with the VoiceTone Synth: tchelicon-voicetone-small.js. Messages: tchelicon-vl2-common.js. Editor: tchelicon-vl2-editor.js.
import { clampTo, makeUnit } from './tchelicon-vl2-common.js';
import { makeEditor } from './tchelicon-vl2-editor.js';
import { ASCII, KEYS, ONOFF, bits, list, makeSmallControls, micButton, notes, numbers, pair, usbSetup } from './tchelicon-voicetone-small.js';

/** A row: number for SysEx, lowest, highest, new value, -, name. The program takes 0 to 31 for the double; from 16 it reads past the end of its list of styles. */
const SIDE = (s, o) => [[o, 0, 1, 0, '#raw', `${s}.manual`], [o + 1, 0, 15, 0, '#raw', `${s}.double`], [o + 2, 0, 18, 0, '#raw', `${s}.fx`], [o + 3, 0, 6, 1, '#raw', `${s}.voice1`], [o + 4, 0, 6, 0, '#raw', `${s}.voice2`], [o + 5, 0, 71, 0, '#raw', `${s}.key`]];
export const PRESET = [...SIDE('a', 0), ...SIDE('b', 6)];
export const SETUP = [[12, 0, 31, 0, '#raw', 'tone'], [13, 0, 10, 1, '#raw', 'now'], [14, 3, 10, 5, '#raw', 'count'], [15, 0, 1, 0, '#raw', 'side'], [16, 0, 1, 0, '#raw', 'lamp'], [17, 0, 1, 0, '#raw', 'foot'], [18, 0, 1, 0, '#raw', 'phantom'], [19, 0, 1, 0, '#raw', 'output'], [20, 0, 16, 1, '#raw'], [21, 0, 1, 1, '#raw'], [22, 0, 3, 0, '#raw'], [23, 0, 127, 0, '#raw'], [24, 0, 8, 4, '#raw', 'mic']];
/** The effects by the manual: text, reverb time in s, delay time in s. */
const FX = [['Off'], ['Hall 1: Broadway hall, 2.6 s', 2.6], ['Hall 2: Smooth plate, 4.7 s', 4.7], ['Hall 3: Arena, 6 s', 6], ['Room 1: Bouncy room, 0.9 s', 0.91], ['Room 2: Music club, 1.6 s', 1.6], ['Room 3: Stretched room, 0.4 s', 0.44], ['Echo 1: 300 ms, repeats', 0, 0.3], ['Echo 2: 400 ms into bright chamber', 0, 0.4], ['Echo 3: 515 ms left, 350 ms right', 0, 0.515], ['Slap 1: 140 ms, repeats', 0, 0.14], ['Slap 2: 140 ms into thin spring', 0, 0.141], ['Slap 3: 150 ms left, 165 ms right', 0, 0.15],
  ['Combi 1: detune, 360 ms, bright chamber', 0, 0.36], ['Combi 2: chorus, 110 ms, broadway hall', 0, 0.11], ['Combi 3: detune, 690 ms, broadway hall', 0, 0.69], ['Special 1: church, 4.2 s', 4.2], ['Special 2: 515 and 815 ms, repeats', 0, 0.815], ['Special 3: heavy flanger']];
const VOICES = ['Off', 'Higher', 'High', 'Low', 'Lower', 'Bass', 'Octave'], SCALES = ['Major 1', 'Major 2', 'Major 3', 'Minor 1', 'Minor 2', 'Minor 3'], DOUBLES = ['Tight, 1 voice', 'Natural, 1 voice', 'Tight, 2 voices', 'Natural, 2 voices'];
const TONE = ['Normal', 'Less bright', 'Warm', 'More compression', 'Normal, no gate', 'Less bright, no gate', 'Warm, no gate', 'More compression, no gate'];
const DEMO = [['Two up', { 'a.voice1': 1, 'a.voice2': 2, 'b.voice1': 4 }], ['Doubled', { 'a.voice1': 0, 'a.double': 1, 'b.voice1': 0, 'b.double': 13 }], ['Long hall', { 'a.fx': 2, 'b.fx': 3 }], ['Tape echo', { 'a.fx': 7, 'b.fx': 10 }], ['Low choir', { 'a.voice1': 4, 'a.voice2': 5, 'a.fx': 1 }]];

export const unit = makeUnit({ name: 'VoiceTone Harmony-G XT', model: 0x59, PRESET, SETUP, TEXTS: [], presets: 10, steps: 1, packets: 1, version: 90, ids: { own: 'own', now: 'now' }, chars: ASCII, plain: true, nameless: true, demo: { presets: DEMO } });
const controls = makeSmallControls(unit, {
  build({ preset, setup }) {
    for (const [s, t] of [['a', 'A'], ['b', 'B']]) {
      const G = `Side ${t}`;
      preset(`${s}.voice1`, 'Voice 1', G, { options: list(VOICES) }); preset(`${s}.voice2`, 'Voice 2', G, { options: list(VOICES) });
      preset(`${s}.manual`, 'Harmony from', G, { options: [[0, 'Guitar'], [1, 'Key and scale']], help: 'Guitar: the unit follows the chords you play' });
      preset(`${s}.key`, 'Key', G, { part: pair('root', 6, 0), options: list(KEYS), help: 'Used when Harmony from is Key and scale' }); preset(`${s}.key`, 'Scale', G, { part: pair('scale', 6, 1), options: list(SCALES), help: 'The three sorts differ in single notes of the scale' });
      preset(`${s}.double`, 'Double', G, { part: bits('on', 0, 1), options: ONOFF }); preset(`${s}.double`, 'Double style', G, { part: bits('style', 2, 3), options: list(DOUBLES) }); preset(`${s}.double`, 'Guitar detune', G, { part: bits('detune', 1, 1), options: ONOFF, help: 'A light chorus on the guitar' });
      preset(`${s}.fx`, 'Effect', G, { options: list(FX.map(([x]) => x)), help: 'Reverb, echo and special effects for the voice' });
    }
    setup('side', 'Side in use', 'Play', { options: [[0, 'A'], [1, 'B']], help: 'You hear changes of the side in use only' }); setup('count', 'Number of presets', 'Play', { options: numbers(3, 10), help: 'How many presets the footswitch steps through' });
    setup('foot', 'Preset footswitch', 'Play', { options: [[0, 'Side A or B'], [1, 'Next preset']], help: 'At power on it is always Side A or B' });
    setup('tone', 'Tone', 'Tone', { part: bits('on', 3, 1), options: ONOFF, help: 'Equalizer, compressor, de-esser and gate for the voice' }); setup('tone', 'Tone style', 'Tone', { part: bits('style', 0, 7), options: list(TONE) });
    setup('output', 'Outputs', 'Input and output', { options: [[0, 'Stereo'], [1, 'Mono and dry voice']] }); setup('phantom', 'Phantom power', 'Input and output', { options: ONOFF, help: 'For condenser microphones, and for the button of a TC-Helicon microphone' });
    setup('mic', 'Microphone button', 'Input and output', { control: 'list', options: list(micButton('Side A or B', 'Effects on or off')), help: 'Needs phantom power' });
  },
  layout: [{ group: 'Side A' }, { group: 'Side B' }], setupLayout: [{ group: 'Play' }, { group: 'Tone' }, { group: 'Input and output' }],
  toEffects(get) {
    const e = {}, [name, reverb, delay] = FX[get('a.fx')], type = name.split(': ')[1]; if (reverb) e.reverb = { type, time: reverb, level: 1 }; if (delay) e.delay = { type: 'DELAY', time: delay, level: 1 }; if (get('a.fx') === 18) e.chorus = { type: 'Flanger', level: 1 }; return e;
  },
  fromEffects(fx, put, r) {
    const best = (k, x) => FX.reduce((b, q, i) => (q[k] && (!b || Math.abs(Math.log(q[k] / x)) < Math.abs(Math.log(FX[b][k] / x))) ? i : b), 0), on = (q) => q && (q.level ?? 1) > 0;
    if (on(fx.reverb)) { put('a.fx', best(1, clampTo(100 * (fx.reverb.time || 2), 10, 2000) / 100)); r.approximated.push('Reverb: the effect of side A with the nearest time'); return ['reverb']; }
    if (on(fx.delay)) { put('a.fx', best(2, clampTo(1000 * (fx.delay.time || 0.3), 20, 5000) / 1000)); r.approximated.push('Delay: the effect of side A with the nearest time'); return ['delay']; }
    if (on(fx.chorus) && /flang/i.test(fx.chorus.type || '')) { put('a.fx', 18); r.approximated.push('Flanger: the effect of side A'); return ['chorus']; } return [];
  },
});
export const { def, M } = makeEditor(unit, {
  controls, usb: true, minutes: 1, scanTime: 3, storeNote: 'Store keeps both sides and the name. The unit has no display: only the editor shows the name.', setupNote: 'Some are lost at power off: Send keeps them all. The preset in use stays.', unitSetup: [usbSetup],
  midiNotes: notes('59', 13, ['The unit takes no program change and no controllers. Values 20 to 23 of the setup do nothing in its program.']),
  coverage: 'Edits the 10 presets with both sides (harmony voices, key, double, effect), and the setup. A change plays at once. The unit has no display: texts come from its manual and from what its program does. OS 1.2.01. Checked with the unit\'s own program in an emulator, not on hardware.',
});
export default def;
