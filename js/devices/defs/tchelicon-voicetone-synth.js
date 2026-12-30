// TC-Helicon VoiceTone Synth (OS 1.2.01), a pedal for HardTune, vocoder and effects; see docs/devices/tchelicon-voicetone-synth.md.
// Shared with the VoiceTone Harmony-G XT: tchelicon-voicetone-small.js. Messages: tchelicon-vl2-common.js. Editor: tchelicon-vl2-editor.js.
import { makeUnit } from './tchelicon-vl2-common.js';
import { makeEditor } from './tchelicon-vl2-editor.js';
import { ASCII, KEYS, ONOFF, bits, list, makeSmallControls, micButton, notes, numbers, usbSetup } from './tchelicon-voicetone-small.js';

/** A row: number for SysEx, lowest, highest, new value, -, name. Channel 0 is left out: with it the unit answers no request any more. */
export const PRESET = [[0, 0, 15, 0, '#raw', 'tune'], [1, 0, 35, 0, '#raw', 'vocoder'], [2, 0, 6, 0, '#raw', 'fx'], [3, 0, 1, 0, '#raw', 'follow'], [4, 0, 11, 0, '#raw', 'key'], [5, 0, 2, 0, '#raw', 'scale'], [6, 0, 100, 50, '#raw', 'mix'], [7, 0, 100, 50, '#raw', 'vocmod'], [8, 0, 100, 50, '#raw', 'fxmod']];
export const SETUP = [[9, 0, 15, 8, '#raw', 'tone'], [10, 0, 10, 1, '#raw', 'now'], [11, 2, 10, 10, '#raw', 'count'], [12, 0, 1, 0, '#raw', 'phantom'], [13, 1, 16, 1, '#raw', 'channel'], [14, 0, 1, 1, '#raw'], [15, 0, 3, 0, '#raw'], [16, 0, 127, 0, '#raw'], [17, 0, 8, 4, '#raw', 'mic']];
const TUNE = ['Off', ...['Unison', 'Octave up', 'Octave down', 'Unison, voice color -32', 'Unison, voice color +12'].flatMap((t) => [`${t}: hard`, `${t}: soft`, `${t}: soft (2)`])];
/** The 35 sounds of the vocoder: the wave of the built-in synth, the shift of the voice color, octaves down, as the program sets them. */
const wave = (w, color = 0, down = 0) => [`wave ${w}`, color ? `voice color ${color > 0 ? '+' : ''}${color}` : '', down ? `${down} octave${down > 1 ? 's' : ''} down` : ''].filter(Boolean).join(', ');
const row = (name, l) => l.map((q, i) => `${name} ${i + 1}: ${wave(...q)}`), color = (c) => (c ? `voice color ${c > 0 ? '+' : ''}${c}` : 'normal');
export const VOCODER = ['Off', ...row('Synth A', [[4], [4, 13], [8], [9, 6], [2, -28]]), ...row('Synth B', [[2, 0, 1], [2, -30, 1], [8, -11, 1], [8, 0, 2], [9, 0, 2], [2, 0, 2]]), ...row('Synth C', [[6], [6, -22], [6, 11], [7], [3, 28], [1, 6]]), ...row('Synth D', [[5], [5, 46], [10, 12, 3]]),
  ...row('Fixed note', [[4], [6, 0, 1], [6], [1], [5, 10], [8, -25, 1], [9, -32, 1]]), ...['Instrument A', 'Instrument B'].flatMap((n) => [0, 16, -29, 0].map((c, i) => `${n} ${i + 1}: ${color(c)}`))];
const FX = ['Off', 'Clip megaphone', 'Clear megaphone', 'Medium drive', 'Hard drive', 'Low cut', 'Radio'], TONE = ['Normal', 'Less bright', 'Warm', 'More compression', 'Gate at -50 dB', 'Gate at -40 dB', 'Gate at -30 dB', 'Normal (8)'];
const DEMO = [['Hard tuned', { tune: 1 }], ['Low synth', { vocoder: 7 }], ['One note', { vocoder: 23, follow: 1, key: 9 }], ['Loud hailer', { fx: 1 }], ['Octave above', { tune: 4, fx: 5 }], ['With guitar', { vocoder: 32 }]];

export const unit = makeUnit({ name: 'VoiceTone Synth', model: 0x58, PRESET, SETUP, TEXTS: [], presets: 10, steps: 1, packets: 1, version: 90, ids: { own: 'own', now: 'now' }, programs: 0, chars: ASCII, plain: true, demo: { presets: DEMO } });
const controls = makeSmallControls(unit, {
  build({ preset, setup }) {
    preset('tune', 'HardTune', 'Voice', { options: list(TUNE), help: 'Hard: at once on the note. The program has the same values for soft and soft (2)' }); preset('vocoder', 'Vocoder', 'Voice', { options: list(VOCODER), help: 'Synth: the unit plays your notes. Fixed note: it stays on the key. Instrument: your instrument makes the sound' });
    preset('fx', 'Effect', 'Voice', { options: list(FX) });
    preset('follow', 'Notes from', 'Notes', { options: [[0, 'Found by the unit'], [1, 'Key and scale']] }); preset('key', 'Key', 'Notes', { options: list(KEYS), help: 'Also the note of the vocoder sounds Fixed note' }); preset('scale', 'Scale', 'Notes', { options: list(['Major', 'Minor', 'Chromatic']) });
    preset('mix', 'Mix', 'Amounts', { help: 'With the vocoder: less of the direct voice as you go up. With HardTune only: more of the effect' }); preset('vocmod', 'Vocoder modify', 'Amounts', { help: 'Moves one value of the vocoder filters: 8, 20 in the middle, up to 108' });
    preset('fxmod', 'Effect modify', 'Amounts', { help: 'Clip megaphone and the drives: more drive. Clear megaphone and Radio: less treble. Low cut: less bass' });
    setup('count', 'Number of presets', 'Play', { options: numbers(2, 10), help: 'How many presets the footswitch and program changes reach' }); setup('channel', 'MIDI channel', 'Play', { options: numbers(1, 16), help: 'For program changes 1 to 10' });
    setup('tone', 'Tone', 'Tone', { part: bits('on', 3, 1), options: ONOFF, help: 'Equalizer, compressor, de-esser and gate for the voice' }); setup('tone', 'Tone style', 'Tone', { part: bits('style', 0, 7), options: list(TONE) });
    setup('phantom', 'Phantom power', 'Input', { options: ONOFF, help: 'For condenser microphones, and for the button of a TC-Helicon microphone' }); setup('mic', 'Microphone button', 'Input', { control: 'list', options: list(micButton('Next preset', 'Effects on or off')), help: 'Needs phantom power' });
  },
  layout: [{ group: 'Voice', wide: true }, { group: 'Notes' }, { group: 'Amounts' }], setupLayout: [{ group: 'Play' }, { group: 'Tone' }, { group: 'Input' }],
  toEffects(get) { const v = get('fx'); return v && v !== 5 ? { distortion: { type: FX[v], ...([1, 3, 4].includes(v) ? { drive: get('fxmod') / 100 } : {}), level: 1 } } : {}; },
  fromEffects(fx, put, r) { const q = fx.distortion; if (!q || (q.level ?? 1) <= 0) return []; const t = String(q.type || ''), k = FX.findIndex((n, i) => i && n.toLowerCase() === t.toLowerCase()); put('fx', k > 0 ? k : /radio|phone/i.test(t) ? 6 : /mega/i.test(t) ? 1 : (q.drive ?? 0.5) > 0.6 ? 4 : 3); if (Number.isFinite(q.drive) && k !== 2 && k !== 6) put('fxmod', Math.max(0, Math.min(100, Math.round(100 * q.drive)))); r.approximated.push('Distortion: type and amount'); return ['distortion']; },
});
export const { def, M } = makeEditor(unit, {
  controls, usb: true, minutes: 1, scanTime: 3, storeNote: 'Store keeps all values and the name. The display of the unit shows only the number.', setupNote: 'Some are lost at power off: Send keeps them all. The preset in use stays.', unitSetup: [usbSetup],
  midiNotes: notes('58', 10, ['Program changes 1 to 10 (counted from 1) choose a preset, on the MIDI channel of the unit. The unit takes no controllers.', 'With MIDI channel 0 the unit still takes messages but answers none: the editor does not send it. Values 14 to 16 of the setup do nothing in its program.']),
  coverage: 'Edits the 10 presets (HardTune, vocoder, effect, key and amounts) and the setup. A change plays at once. We had no manual: the texts say what the unit\'s program does, so the panel can use other words. OS 1.2.01. Checked with the unit\'s own program in an emulator, not on hardware.',
});
export default def;
