// Boss RC-50: every setting of a patch and of the setup (boss-rc50-data.js, from its own OS 1.01).
import * as D from './boss-rc50-data.js';
import * as F from './boss-rc50-files.js';
import { nice as plain } from './boss-rc-text.js';

const { ID, get, put } = F, upTo = (n) => Array.from({ length: n }, (_, i) => i);
/** A text of the display in sentence case. */
export const nice = (t) => plain(t.replace('PLY/STP', 'PLAY/STOP').replace('(TAP)', ' (TAP)').replace('ONESHOT', 'ONE SHOT').replace(/ INC$/, ' UP').replace(/ DEC$/, ' DOWN')).replace(/^Overdub mode up/, 'Next overdub mode').replace(/^(PHRASE \d|CURRENT) ONE SHOT/, (x) => x[0] + x.slice(1).toLowerCase());
const list = (texts) => ({ options: texts.map((x, i) => [i, x]), control: 'list' }), SWITCH = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
const LEVEL = { format: (v) => String(2 * v) }, TEMPO = { format: (v) => (v / 10).toFixed(1) }, PAN = { format: (v) => (v === 50 ? 'Center' : v < 50 ? `L${50 - v}` : `R${v - 50}`) };
const FUNCTIONS = list(D.FUNCTIONS.map(nice)), OF_PATCH = list(D.FUNCTIONS.slice(0, 28).map(nice)), AMOUNTS = list(D.AMOUNTS.map(nice));
const JACKS = ['Main', 'Sub', 'Main + Sub'], OUT = list(JACKS), OUT_OF = list(['Patch', ...JACKS]), COUNT = list(['Off', '1 measure']), SYNC = ['Auto', 'Internal', 'Remote'];
function param(p, label, card, section, more = {}, i = 0, tag = '') { const [, min, max, , size] = D.VALUES[p]; return { key: `${section ?? 'setup'}.${p.toString(16)}${tag}`, label, group: card, section, size, offset: F.place(p, i), min, max, get: (d) => get(d, p, i), set: (d, v) => put(d, p, v, i), ...more }; }

// ---------------------------------------------------------------- the patch
function phrase(t) {
  const p = (n, label, more) => param(n, label, `Phrase ${t + 1}`, 'phrases', more, t, `.${t + 1}`);
  return [
    p(0x56, 'Level', LEVEL), p(0x57, 'Pan', PAN), p(ID.ONE_SHOT, 'Play mode', { ...list(['Loop', 'One shot']), help: 'One shot: plays once and stops' }), p(0x53, 'Reverse', SWITCH),
    p(0x54, 'Start', list(['Immediate', 'Fade in'])), p(0x55, 'Stop', list(['Immediate', 'Fade out', 'Loop end'])), p(0x5a, 'Start with the others', { ...SWITCH, help: 'Simul Start: these phrases start together' }), p(0x51, 'Output', OUT),
    p(ID.TEMPO_SYNC, 'Tempo sync', { ...SWITCH, help: 'Plays at the tempo of the patch' }), p(ID.LOOP_TEMPO, 'Original tempo', { ...TEMPO, help: 'The tempo the loop was played at. The Loops page works it out from the measures' }),
  ];
}
const own = (p, label, card, section, more) => param(p, label, card, section, more), patterns = (d) => D.PATTERNS[get(d, ID.BEAT)].split('|').map((x, i) => [i, x]);
const PEDALS = [['TEMPO', 0x11, 0x1b, 0x43], ['UNDO/REDO', 0x12, 0x1c, 0x44], ['CTL1', 0x13, 0x1d, 0x45], ['CTL2', 0x14, 0x1e, 0x46], ['CTL3', 0x15, 0x1f, 0x47], ['CTL4', 0x16, 0x20, 0x48], ['EXP', 0x17, 0x21, 0x49], ['Control change 1', 0x18, 0x26, 0x4e], ['Control change 7', 0x19, 0x27, 0x4f], ['Control change 80', 0x1a, 0x28, 0x50]];
const SHORT = { 'UNDO/REDO': 'UNDO/REDO pedal', TEMPO: 'TEMPO pedal', EXP: 'EXP pedal' }, pedalLabel = (x) => SHORT[x] ?? x, amount = (p) => [0x21, 0x26, 0x27, 0x49, 0x4e, 0x4f].includes(p);
export const MEMORY_PARAMS = [
  ...[0, 1, 2].flatMap(phrase),
  own(ID.TEMPO, 'Tempo', 'Patch', 'patch', TEMPO), own(ID.LEVEL, 'Level', 'Patch', 'patch', LEVEL), own(0x34, 'Play mode', 'Patch', 'patch', { ...list(['Single', 'Multi']), help: 'Single: one phrase plays at a time' }), own(0x35, 'Loop sync', 'Patch', 'patch', { ...SWITCH, help: 'Multi: all phrases stay as long as the first one' }),
  own(0x33, 'Selected phrase', 'Patch', 'patch', list(['Phrase 1', 'Phrase 2', 'Phrase 3'])), own(0x2f, 'Phrase change', 'Patch', 'patch', { ...list(['Immediate', 'Loop end']), help: 'When the next phrase starts in Single' }),
  own(0x31, 'Fade-in time', 'Patch', 'patch', { help: 'For phrases with Start set to Fade in' }), own(0x30, 'Fade-out time', 'Patch', 'patch', { help: 'For phrases with Stop set to Fade out' }), own(0x32, 'Tempo from', 'Patch', 'patch', { ...list(SYNC), help: 'Remote: follows the MIDI clock. Auto: when there is one' }),
  own(0x36, 'Overdub', 'Recording', 'patch', { ...list(['Overdub', 'Replace', 'Momentary punch-in']), help: 'Replace: the new sound takes the place of the old' }), own(0x3a, 'Auto recording', 'Recording', 'patch', { ...SWITCH, help: 'Recording starts when you play' }), own(0x39, 'Recording', 'Recording', 'patch', list(['Stereo', 'Mono'])),
  own(0x3c, 'Input to output', 'Recording', 'patch', { ...OUT, help: 'Where the sound of the inputs goes' }), own(0x37, 'AUX center cancel', 'Recording', 'patch', { ...SWITCH, help: 'Takes out what is in the middle, often the voice' }), own(0x38, 'Flat amp for AUX and MIC', 'Recording', 'patch', { ...SWITCH, help: 'Makes up for a guitar amplifier' }),
  own(ID.BEAT, 'Beat', 'Guide', 'patch', { ...list(D.BEATS), relayout: true, set: (d, v) => { if (get(d, ID.BEAT) !== v) { put(d, ID.BEAT, v); put(d, ID.PATTERN, 0); } }, help: 'Fixed on the RC-50 once a phrase is recorded' }),
  own(ID.PATTERN, 'Pattern', 'Guide', 'patch', { options: upTo(56).map((i) => [i, `Pattern ${i + 1}`]), control: 'list', get: (d) => { const v = get(d, ID.PATTERN); return v < patterns(d).length ? v : 0; }, dynamic: (d) => ({ options: patterns(d) }) }), own(0x3e, 'Level', 'Guide', 'patch', { format: (v) => (v ? String(2 * v) : 'Off') }), own(0x3d, 'Output', 'Guide', 'patch', OUT), own(0x41, 'Count-in, recording', 'Guide', 'patch', COUNT), own(0x42, 'Count-in, playing', 'Guide', 'patch', COUNT),
  ...PEDALS.map(([name, , , p]) => own(p, pedalLabel(name), 'Pedals and control changes', 'pedals', { ...(amount(p) ? AMOUNTS : OF_PATCH), help: 'Used when the Setup page says Patch for it' })),
  own(0x4a, 'Lowest level', 'EXP range', 'pedals', { ...LEVEL, help: 'With the EXP pedal on a level' }), own(0x4b, 'Highest level', 'EXP range', 'pedals', LEVEL), own(0x4c, 'Lowest tempo', 'EXP range', 'pedals', { ...TEMPO, help: 'With the EXP pedal on the tempo' }), own(0x4d, 'Highest tempo', 'EXP range', 'pedals', TEMPO),
];

let names = [];
export const setNames = (l) => { names = l ?? []; };
export const memoryText = (k) => `${String(k + 1).padStart(2, '0')} ${names[k] ?? ''}`.trim();
export const memoryList = () => upTo(F.MEMORIES).map((k) => [k, memoryText(k)]);
const picker = { control: 'list', options: upTo(F.MEMORIES).map((k) => [k, String(k + 1).padStart(2, '0')]), dynamic: () => ({ options: memoryList() }) };

// ---------------------------------------------------------------- the setup
const sys = (p, label, card, more, i, tag) => param(p, label, card, undefined, more, i, tag), RX = list([...upTo(16).map((i) => String(i + 1))]);
/** An end of the range of patches; the unit takes the first one only when it is not above the last. */
const end = (p, other, f) => ({ ...picker, set: (d, v) => { put(d, p, v); put(d, other, f(get(d, other), v)); } });
/** Not shown and not used by the RC-50 itself, as far as its OS says: kept as they are. */
export const UNUSED = [0x2a, 0x2b, 0x2c];
export const SYSTEM_PARAMS = [
  sys(ID.IN_USE, 'Patch in use', 'General', { ...picker, dynamic: () => ({ options: memoryList(), readOnly: true }), help: 'The patch that was selected last. Choose another on the RC-50, or with Load on the unit' }),
  sys(1, 'Contrast', 'General', { format: (v) => String(v + 1) }), sys(ID.FIRST, 'First patch', 'General', { ...end(ID.FIRST, ID.LAST, Math.max), help: 'The RC-50 steps through the patches from the first to the last' }), sys(ID.LAST, 'Last patch', 'General', end(ID.LAST, ID.FIRST, Math.min)),
  sys(4, 'Knobs', 'General', { ...list(['Immediate', 'Current setting', 'Knob position']), help: 'What the knobs do after a change of patch' }), sys(8, 'Preset protect', 'General', { ...SWITCH, help: 'Keeps the patches it came with from being changed on the RC-50. Saving here changes them all the same' }),
  sys(5, 'Auto recording threshold', 'Recording', { help: 'How loud the input is when Auto recording starts' }), sys(0x10, 'Record pedal', 'Recording', { ...list(['Record, then play', 'Record, then overdub']), help: 'What follows a recording' }),
  sys(ID.PRIORITY, 'Start of playback', 'Recording', { ...list(['Rhythm priority', 'Sound priority']), help: 'Sound priority: a phrase plays from its very start after recording. Not on the display: on the RC-50, hold LOOP SYNC and PHRASE 1 or 2 while you switch it on' }),
  sys(6, 'Input', 'Outputs', { ...list(['Patch', ...JACKS, 'Mute']), help: 'Patch: each patch has its own setting' }), ...upTo(3).map((t) => sys(9, `Phrase ${t + 1}`, 'Outputs', OUT_OF, t, `.${t + 1}`)), sys(7, 'Guide', 'Outputs', OUT_OF),
  sys(0xa, 'Receive channel', 'MIDI', RX), sys(0xb, 'Omni', 'MIDI', { ...SWITCH, help: 'Receives on all channels' }), sys(0xc, 'Send channel', 'MIDI', { options: [...RX.options, [16, 'As the receive channel']], control: 'list' }), sys(0xd, 'Tempo from', 'MIDI', { ...list(['Patch', ...SYNC]), help: 'Patch: each patch has its own setting' }), sys(0xe, 'Send program changes', 'MIDI', SWITCH), sys(0xf, 'Send control changes', 'MIDI', SWITCH),
  ...PEDALS.flatMap(([name, from, p]) => [sys(from, 'Set by', 'Pedals', { ...list(['Setup', 'Patch']), help: 'Patch: each patch has its own function' }), sys(p, 'Function', 'Pedals', { ...(amount(p) ? AMOUNTS : FUNCTIONS), dynamic: (d) => ({ readOnly: get(d, from) === 1 }) })]),
  sys(0x22, 'Lowest level', 'EXP range', LEVEL), sys(0x23, 'Highest level', 'EXP range', LEVEL), sys(0x24, 'Lowest tempo', 'EXP range', TEMPO), sys(0x25, 'Highest tempo', 'EXP range', TEMPO),
];
export const PEDAL_ROWS = PEDALS.map(([name, from, p]) => ({ label: pedalLabel(name), keys: [`setup.${from.toString(16)}`, `setup.${p.toString(16)}`] }));
