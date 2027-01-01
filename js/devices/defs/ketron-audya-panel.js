// The page Panel of the Ketron Audya: the buttons of the unit (F0 26 7C 03), its foot switch functions (F0 26 79 03), songs and
// registrations. Buttons that can save, delete, format or record are left out (NO_BUTTON in ketron-audya-codec.js). Every number was sent to its OS 5.4C in an emulator, which took each one (docs/devices/ketron-audya.md).
import { h } from '../../core/ui/dom.js';
import { sendOut } from '../generic/objects.js';
import { button, foot, registrationMessages, songMessage } from './ketron-audya-codec.js';
import { upTo } from './ketron-common.js';

const run = (from, names) => names.split('|').map((n, i) => [from + i, n]).filter(([, n]) => n);
/** Buttons in groups: [number, name]. */
export const BUTTONS = [
  ['Style', [...run(0x67, 'Arr. A|Arr. B|Arr. C|Arr. D|Fill|Break'), ...run(0x62, 'Intro/End 1|Intro/End 2|Intro/End 3|Key Start|Key Stop'), [0x78, 'Start'], [0x55, 'Fade'], ...run(0x50, 'Tempo Slow|Tempo Fast'), [0x79, 'Hold'], [0x70, 'To Lowest'], [0x6f, 'Manual Bass'], [0x71, 'Bassist'], [0x72, 'Pianist'], [0x75, 'Style Mode'], [0x4f, 'Style View'], [0x74, 'Drum Mixer']]],
  ['Styles and numbers', run(0x40, '0 Folk|1 Ballad|2 Pop|3 Dance|4 Party|5 Rock & Soul|6 Country|7 Swing & Jazz|8 Latin|9 Rock & Roll|* Unplugged|# Ballroom')],
  ['Voices', [...run(0x00, 'Piano|El. Piano|Chrom|Organ|Accordion|Guitar|Bass|String|Choir|Brass|Sax|Flute|Pad|Synth|Ethnic|Effect||Program|Touch|Preset'), [0x15, 'RAM Sound'], [0x16, 'Second Voice'], [0x3f, 'Drawbar'], [0x52, 'GM Voice'], [0x5a, 'Drum Set'], [0x4e, 'GM Part'], [0x73, 'Left']]],
  ['Playing', [...run(0x17, 'Transpose Down|Transpose Up'), ...run(0x4c, 'Octave Down|Octave Up'), [0x35, 'Split'], [0x60, 'Double'], [0x1a, 'Harmony'], [0x6d, 'Portamento'], [0x6e, 'Aftertouch'], ...run(0x58, 'Rotor On/Off|Rotor Slow/Fast'), [0x57, 'Voicetron'], [0x61, 'Micro'], [0x5f, 'Line In'], [0x3d, 'Assignable']]],
  ['Player', [[0x14, 'Style'], [0x19, 'Stream List'], ...run(0x36, 'MIDI File|Wave|DJ Loop||MP3||Registration'), [0x76, 'MP3 2'], ...run(0x5b, 'Pattern|Playlist|Rewind|Forward'), [0x7b, 'Pause'], [0x7c, 'Cross Fade'], [0x3e, 'Finder']]],
  ['Display', [...run(0x2f, 'Cursor Up|Cursor Down|Value Down|Value Up|Page Up|Page Down'), ...run(0x53, 'Dial Up|Dial Down'), ...run(0x1b, 'Menu||Edit||Exit')]],
];
export const FEET = [
  ['Style', [...run(0x03, 'Arr. A|Arr. B|Arr. C|Arr. D|Intro/End 1|Intro/End 2|Intro/End 3|Fill 1|Fill 2|Fill 3|Fill 4|Break 1|Break 2|Break 3|Break 4|Tempo +|Tempo -'), [0x1b, 'Fill In'], [0x2b, 'Start/Stop'], [0x76, 'Break'], [0x77, 'Style Stop'], ...run(0x5f, 'Re-intro|Auto Fill|After Fill|Arr. Mute|Swing Bass|Bass To Root|Loop On/Off'), [0x5a, 'Fill To Arr.'], [0x28, 'Voice List To Arr.'], [0x42, 'Fade Out'], [0x5c, 'Cross Fade'], [0x4b, 'Hold'], [0x6d, 'Key Start'], [0x6e, 'Key Stop'], [0x79, 'Pause/Count-in/Restart']]],
  ['Chords and bass', [...run(0x14, 'Minor|7th|m7th|5+|dim|6th|7th+'), [0x6f, 'Manual Bass'], [0x51, 'Bass To Lowest'], ...run(0x53, 'Pianist|Bassist'), ...run(0x57, 'Accordion|Pianist Sustain|Bass Sustain'), [0x5b, 'Bass Mono/Poly'], [0x66, 'Lower Mute'], [0x67, 'Lower Off Stop'], [0x68, 'Lower 1 Hold'], [0x69, 'Lower 2 Hold']]],
  ['Drums', [...run(0x1c, 'Kick Off|Snare Off|Hi-hat Off|Cymbal Off|Tom/Fx Off|Rimshot Off|Latin 1 Off|Latin 2 Off|Latin 3 Off|Clap/Fx Off'), [0x55, 'Only Kick'], [0x56, 'Drum & Bass'], [0x5e, 'Manual Drum'], [0x4c, 'Left Drum'], [0x43, 'Crash'], [0x73, 'Play Kick 1'], [0x74, 'Play Kick 2'], [0x78, 'Dry On Stop']]],
  ['Voices and pedals', [...run(0x00, 'Sustain|Soft|Sostenuto'), [0x44, 'Voice Down'], [0x45, 'Voice Up'], [0x7a, 'Program/Preset'], [0x4a, 'Second Voice'], [0x26, 'Double'], ...run(0x46, 'Harmony|Swell|Transpose -|Transpose +'), [0x4d, 'Inter. Guitar'], ...run(0x4e, 'Rotor On/Off|Rotor Slow/Fast'), [0x7c, 'Aftertouch'], [0x7d, 'Portamento'], [0x75, 'Right Boost']]],
  ['Effects and microphone', [...run(0x2c, 'Echo/Delay|Wah|Chorus|Reverb|Distorsion/Overdrive'), [0x33, 'Voicetron'], [0x7b, 'Vocalizer On/Off'], [0x50, 'Micro On/Off'], [0x41, 'Micro Talk'], [0x52, 'Lead Mute']]],
  ['Arabic scales', [...upTo(13).map((i) => [0x34 + i, String(i + 1)]), ...upTo(3).map((i) => [0x6a + i, String(i + 14)])]],
  ['Songs and display', [[0x27, 'MIDI Reset'], [0x29, 'Lyric On/Off'], [0x2a, 'Autoplay On/Off'], [0x31, 'Text Page -'], [0x32, 'Text Page +'], [0x5d, 'Zoom'], [0x70, 'Exit'], [0x71, 'Registration Down'], [0x72, 'Registration Up']]],
];
const nameIn = (groups) => new Map(groups.flatMap(([g, l]) => l.map(([n, name]) => [n, g === 'Arabic scales' ? `Arabic scale ${name}` : name])));
export const buttonName = nameIn(BUTTONS), footName = nameIn(FEET);
export const panelPage = (root, g) => {
  const send = (l) => { if (!g.connected) { g.toast?.('Connect the Audya first', 'info'); return; } sendOut(g, l); };
  const key = (press, name, both) => h('button.btn', { type: 'button', onclick: () => send(both ? [press(true), press(false)] : [press(true)]) }, name);
  const buttons = BUTTONS.map(([title, l]) => h('div.card.col', h('h2', title), h('div.row', l.map(([n, name]) => key((on) => button(n, on), name, true)))));
  const feet = FEET.map(([title, l]) => h('div.col', h('h3', title), h('div.row', l.map(([n, name]) => key((on) => foot(n, on), name, true)))));
  const number = (label, max, make, title) => { const box = h('input', { type: 'number', min: 1, max, value: 1, 'aria-label': label }); return h('label.row', { title }, label, box, h('button.btn', { type: 'button', onclick: () => { const v = Math.max(1, Math.min(max, Math.round(Number(box.value) || 1))); box.value = v; send(make(v)); } }, 'Call')); };
  const channel = () => g.objectData?.keyboard ? g.objectData.keyboard[REGIS_RX()] || 16 : 16;
  root.append(h('h1', 'Panel'), h('div.sub', 'Each click presses the button on the unit. If nothing happens, set the filter "Tabs Exc. Msg" of the MIDI menu to "-".'), h('div.small.muted', 'Save, Disk, Record, Enter and the F keys are not here: they can overwrite or delete. Press them on the unit.'), ...buttons,
    h('div.card.col', h('h2', 'Songs and registrations'), h('div.row', number('Song number', 255, (v) => [songMessage(v)], 'The number of a MIDI file, as the unit lists it'), number('Registration', 320, (v) => registrationMessages(v, channel() - 1), 'On the keyboard input, on the channel of the part Registration'))),
    h('div.card.col', h('h2', 'Foot switch functions'), h('div.small.muted', 'Each click presses and releases the switch.'), ...feet));
  return {};
};
let REGIS_RX = () => 0;
/** The place of the receive channel of the part Registration in the page of the keyboard parts. */
export const setRegistrationAt = (offset) => { REGIS_RX = () => offset; };
