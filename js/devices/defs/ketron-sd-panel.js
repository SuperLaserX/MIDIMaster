// The page Panel of the Ketron SD7, SD9, SD40, SD60 and SD90: buttons (F0 26 7C 03), foot switch functions (F0 26 79 05), styles, voices
// and registrations. Buttons that can save, delete, format or record are left out (NO_BUTTON and NO_FOOT in ketron-sd-codec.js).
import { h } from '../../core/ui/dom.js';
import { sendOut } from '../generic/objects.js';
import { BUTTONS as AUDYA } from './ketron-audya-panel.js';
import { button, foot, MIDI_RESET, NO_BUTTON, programMessages, registrationMessages } from './ketron-sd-codec.js';
import { FOLDERS, KEYBOARD, setOf, upTo } from './ketron-sd-params.js';

/** The buttons have the numbers of the Audya; those without a function in this unit are left out. */
export const BUTTONS = AUDYA.map(([title, l]) => [title, l.filter(([n]) => !NO_BUTTON.has(n))]);
const run = (from, names) => names.split('|').map((n, i) => [from + i, n]).filter(([, n]) => n);
export const FEET = [
  ['Style', [...run(0x03, 'Arr. A|Arr. B|Arr. C|Arr. D|Fill 1|Fill 2|Fill 3|Fill 4|Break 1|Break 2|Break 3|Break 4|Intro/End 1|Intro/End 2|Intro/End 3|Start/Stop|Tempo Up|Tempo Down|Fill|Break|To End'), ...run(0x21, 'Auto Fill|Fill to Arr.|After Fill'), ...run(0x30, 'Key Start|Key Stop'), [0x35, 'Fade'], [0x39, 'Restart, Count In'], [0x50, 'Hold'], [0x52, 'Pause'], [0x88, 'Tap'], [0x91, 'Play'], [0x94, 'Arr. Off'], [0x95, 'Fill and Drum In'], [0xa0, 'Half Bar'], [0xa3, 'Reintro'], ...run(0xa7, 'Intro on Arr.|Ending on Arr.|Arr. Down|Arr. Up')]],
  ['Chords and bass', [...run(0x80, 'Minor|7th|m7th|5+|dim|6th|7th+'), ...run(0x18, 'Bass to Lowest|Bass to Root|Live Bass|Acc. Bass to Chord|Manual Bass|Voice Lock Bass|Bass Mono/Poly'), ...run(0x24, 'Lower Hold Start|Lower Hold Stop|Lower Hold Break|Lower Stop Mute|Lower Mute|Lower and Bass|Lower Voice Lock|Pianist|Pianist Auto/Standard|Pianist Sustain|Bassist|Bassist Easy/Expert'), [0xa1, 'Bass Sustain Pedal']]],
  ['Drums', [...run(0x54, 'Manual Drum|Kick Off|Snare Off|Rimshot Off|Hi-hat Off|Cymbal Off|Tom Off|Latin 1 Off|Latin 2 Off|Latin 3/Tamb. Off|Clap/Fx Off'), ...run(0x6a, 'Variation 1|Variation 2|Variation 3|Drum On/Off'), [0x89, 'Auto Crash'], [0x8d, 'Bass and Drum']]],
  ['Voices and pedals', [...run(0x00, 'Sustain|Soft|Sostenuto'), ...run(0x36, 'Harmony|Octave Up|Octave Down'), ...run(0x5f, 'Voice Down|Voice Up'), ...run(0x63, 'Style Voice Down|Style Voice Up'), [0x51, '2nd On/Off'], [0x87, 'Voice to ABCD'], ...run(0x8a, 'Transpose Down|Transpose Up'), ...run(0x92, 'Double Down|Double Up'), ...run(0xab, 'Voice Select 1|Voice Select 2|Voice Select 3|Voice Select 4|Voice Select 5')]],
  ['Microphone and effects', [...run(0x3a, 'Micro 1 On/Off|Micro 1 Down|Micro 1 Up|Voicetron On/Off|Voicetron Down|Voicetron Up|Micro 2 On/Off|EFX 1 On/Off|EFX 2 On/Off'), [0x53, 'Talk On/Off'], ...run(0x65, 'EFX 1 Preset Down|EFX 1 Preset Up|Guitar Setup Down|Guitar Setup Up|Guitar FX Bypass'), ...run(0x9e, 'Micro Edit|Micro 2 Edit')]],
  ['Guitar setup', upTo(16).map((i) => [0x70 + i, String(i + 1)])],
  ['Arabic scale', [...upTo(12).map((i) => [0x43 + i, String(i + 1)]), [0x4f, 'Reset'], [0xa2, 'Scale']]],
  ['Registrations and display', [[0x34, 'Registration'], ...run(0x61, 'Registration Down|Registration Up'), ...run(0x96, 'Scene Down|Scene Up|Scene 1|Scene 2|Scene 3|Scene 4|Scene 5|Scene 6'), ...run(0xa4, 'Set Down|Set Up|Foot Switch Delay'), ...run(0x1f, 'Dial Down|Dial Up'), [0x33, 'Exit'], ...run(0x6e, 'Text Page -|Text Page +'), [0x8e, 'PDF Clear']]],
];
const nameIn = (groups) => new Map(groups.flatMap(([g, l]) => l.map(([n, name]) => [n, g === 'Guitar setup' || g === 'Arabic scale' ? `${g} ${name}` : name])));
export const buttonName = nameIn(BUTTONS), footName = nameIn(FEET);
const RIGHT = KEYBOARD.findIndex((p) => p.title === 'Right');

export const panelPage = (unit) => (root, g) => {
  const { PAGES } = setOf(unit);
  const send = (l) => { if (!g.connected) { g.toast?.(`Connect the ${unit} first`, 'info'); return; } sendOut(g, l); };
  const key = (press, name) => h('button.btn', { type: 'button', onclick: () => send([press(true), press(false)]) }, name);
  const groups = (l, make) => l.map(([title, x]) => h('div.col', h('h3', title), h('div.row', x.map(([n, name]) => key((on) => make(n, on), name)))));
  const pick = (label, options) => { const s = h('select', { 'aria-label': label }, options.map(([v, t]) => h('option', { value: v }, t))); return { el: h('label.row', label, s), get value() { return Number(s.value); } }; };
  const number = (label, max) => { const b = h('input', { type: 'number', min: 1, max, value: 1, 'aria-label': label }); return { el: h('label.row', label, b), get value() { const v = Math.max(1, Math.min(max, Math.round(Number(b.value) || 1))); b.value = v; return v; } }; };
  const call = (make) => h('button.btn', { type: 'button', onclick: () => send(make()) }, 'Call');
  const folder = pick('Style', [...FOLDERS.map((n, i) => [40 + i, n]), ...FOLDERS.map((n, i) => [50 + i, `User page ${i + 1}`])]), style = number('Style number', 128), bank = pick('Registration bank', upTo(4, 1).map((n) => [n, String(n)])), registration = number('Registration', 1024), channel = pick('Channel', upTo(16, 1).map((c) => [c, String(c)]));
  channel.el.querySelector('select').value = '3';
  const right = () => (g.objectData?.keyboard ?? PAGES.keyboard.init())[PAGES.keyboard.at(RIGHT, 'channel')] || 1;
  root.append(h('h1', 'Panel'), h('div.sub', 'Each click presses and releases the button on the unit. Use the GM input: MIDI IN 1.'), h('div.small.muted', 'Save, Disk, Record, Enter and the F keys are not here: they can overwrite or delete. Press them on the unit.'),
    h('div.card.col', h('h2', 'Styles and registrations'), h('div.small.muted', 'On the keyboard input: styles on the channel of Right, registrations on the channel of the part Registration.'), h('div.row', folder.el, style.el, call(() => programMessages(right(), folder.value, style.value - 1))), h('div.row', bank.el, registration.el, channel.el, call(() => registrationMessages(channel.value, bank.value, registration.value)))),
    h('div.card.col', h('h2', 'Buttons'), ...groups(BUTTONS, button)), h('div.card.col', h('h2', 'Foot switch functions'), ...groups(FEET, foot)),
    h('div.card.col', h('h2', 'MIDI reset'), h('div.row', h('button.btn', { type: 'button', title: 'All sounds off, all controllers back', onclick: () => send([MIDI_RESET]) }, 'MIDI reset'))));
  return {};
};
