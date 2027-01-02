// Electro-Harmonix 45000 Multi-Track Looping Recorder: 100 loops of four tracks and a stereo mix down on an SD card. Everything here is from its own program (update 24, Blackfin), which was
// run in an emulator (tools/ehx/ehx45000_unit.mjs, check_45000.mjs); docs/devices/electro-harmonix-45000.md. The names of the buttons are those on its panel.
// Over MIDI it takes controllers and program changes, sends its buttons and clock, and ignores SysEx and notes. Loops and their settings are files on the card.
import * as F from './electro-harmonix-45000-files.js';
import * as C from './electro-harmonix-45000-card.js';
import { remote, describe, simulate, BUTTONS } from './electro-harmonix-45000-midi.js';

export { demoFiles, demoCard } from './electro-harmonix-45000-card.js';
const { O } = F, SWITCH = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
const param = (key, label, group, more) => ({ key, label, group, offset: O[key], size: 1, ...more });
export const PARAMS = [
  { key: 'tempo', label: 'Tempo (BPM)', group: 'Recorded with', offset: 0, size: 4, min: F.MIN_TEMPO, max: F.MAX_TEMPO, control: 'text', get: F.getTempo, set: F.putTempo, format: (v) => F.tempoText(v).replace(/\.?0+$/, ''), parse: (t) => { const x = Number.parseFloat(String(t).replace(',', '.')); return Number.isFinite(x) ? Math.round(x * 100000) : null; }, help: '59 to 300, up to five decimals. The tempo of the sound on the tracks.' },
  param('quantize', 'Quantize', 'Recorded with', { ...SWITCH, help: 'Information only: the 45000 does not read it back.' }), param('stereo', 'Stereo', 'Recorded with', { ...SWITCH, help: 'Information only: the 45000 does not read it back.' }),
  param('pot', 'Tempo fader', 'Plays with', { options: [[F.AUTO, 'At the tempo of the loop'], ...Array.from({ length: 128 }, (_, v) => [v, `${v}: ${F.faderTempo(v).toFixed(1)} BPM`])], control: 'list', help: 'The 45000 goes to the nearest semitone: the pitch changes with the speed.' }),
  param('octave', 'Octave', 'Plays with', { ...SWITCH, help: 'Half speed, one octave lower' }), param('reverse', 'Reverse', 'Plays with', { ...SWITCH, help: 'Plays the loop backwards' }),
  { key: 'plays', label: 'Plays at (BPM)', group: 'Plays with', offset: 0, size: 4, readOnly: true, min: 0, max: 1e8, input: 'number', get: F.playTempo, set() {}, format: (v) => F.tempoText(v, 2), help: 'The tempo that the settings of this page give' },
];
const loop = {
  key: 'loop', page: 'Loop', icon: '◆', label: 'Loop settings', size: F.SIZE, init: () => F.makeData(), params: PARAMS, cols: 2, notLive: true, mainlib: false, generator: false, name: () => '',
  layout: [{ group: 'Recorded with' }, { group: 'Plays with' }],
  note: (_ctx, g) => `${C.nowOpen(g) ? `${C.nowOpen(g)} of the card. ` : ''}These settings are the file TEMPO.TXT of a loop. The 45000 writes it again each time it stops playing the loop after a change.`,
  actions: [{ label: 'Read from card', title: 'The settings of the open loop, as they are on the card', run: C.readPage }, { label: 'Save to card', title: 'To a loop of the card, read back to check', run: C.savePage }],
};
const HOLD = new Set(BUTTONS.filter(([n]) => n < 113).map(([n]) => n));

const def = {
  coverage: 'Edits the 100 loops on the SD card: settings and tracks, which go both ways as WAV files. Over MIDI: all faders and buttons. The 45000 sends no settings over MIDI. Checked with its own program in an emulator, not on a unit.',
  deviceId: false, keyboard: false,
  unitSetup: [{ name: 'MIDI channel', value: 'the channel of this connection', where: 'Hold MIX DOWN for two seconds', need: 'the Remote page and the selection of loops.', more: 'The track lights then show the channel. It goes up every two seconds while you hold the button.' }],
  /** A button counts as held for 0.3 s; the unit does not see another one before that. */
  gapAfter: (raw) => { const k = (raw?.[0] ?? 0) & 0xf0; return (k === 0xb0 && raw[2] === 127 && HOLD.has(raw[1])) || (k === 0xc0 && raw[1] >= 105 && raw[1] <= 120) ? 350 : 0; },
  describe, simulate, recognise: () => false, isOwn: () => false, isRequest: () => false, libraryItems: () => [],
  pages: [{ key: 'ehx45000-card', label: 'Card', icon: '▤', view: C.withDemo((root, g) => C.cardPage(root, g, def)) }, { key: 'ehx45000-tracks', label: 'Tracks', icon: '∿', view: C.withDemo(C.tracksPage) }],
  objects: [loop, remote],
  midiNotes: [
    'Loops, tracks and settings: files on its SD card.', 'Program changes 1 to 100 and controller 115 select a loop.', 'The faders are the controllers 20 to 31 and 9, the buttons 102 to 114.',
    'It sends its own buttons as controllers, and clock, start and stop, while Ext Clock is off.', 'It ignores SysEx and notes.',
  ],
};
export default def;
