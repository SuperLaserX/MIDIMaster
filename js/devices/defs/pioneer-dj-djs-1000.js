// Pioneer DJ DJS-1000: the controllers of its 16 tracks, each on the MIDI channel of the track (manual p. 52-54). It sends none of them and
// cannot be read. The manual prints no value scales. fromDocs. See docs/devices/pioneer-dj-djs-1000.md.

import { openTable, fx, sw, simulateAll } from './cc-unknown.js';
import { chan } from './cc-live.js';

const TRACKS = Array.from({ length: 16 }, (_, i) => i), OPEN = { def: null }, RAW = { ...OPEN, generator: false };
/** Settings of a track: group, key, label, controller. */
export const SETTINGS = [
  ['Playback', 'pitch', 'Pitch', 20], ['Playback', 'start', 'Start', 21], ['Playback', 'loopstart', 'Loop start', 22], ['Playback', 'length', 'Length', 23], ['Playback', 'loop', 'Track loop', 15, RAW], ['Playback', 'stretch', 'Time stretch', 14, { ...RAW, help: 'Off, RESMPL or M.TMP on the unit. The manual gives no values for them' }], ['Playback', 'trigger', 'Trigger mode', 16, RAW],
  ['Amp envelope', 'velocity', 'Velocity', 26], ['Amp envelope', 'attack', 'Attack', 27], ['Amp envelope', 'hold', 'Hold', 28], ['Amp envelope', 'release', 'Release', 29],
  ...[1, 2, 3, 4, 5, 6].map((n) => ['FX1', `fx${n}`, `Param ${n}`, 45 + n, { help: 'What it does follows the effect of the track' }]),
  ['LFO', 'speed', 'Speed', 60], ['LFO', 'depth', 'Depth', 61], ['LFO', 'phase', 'Phase offset', 62], ['Sequence', 'offset', 'Offset', 54], ['Sequence', 'count', 'Retrigger count', 55, RAW], ['Sequence', 'rate', 'Retrigger speed', 56],
];
const GROUPS = [...new Set(SETTINGS.map((s) => s[0]))], groupOf = (i, g) => `${g} (track ${i + 1})`;
export const TRACK_ROWS = TRACKS.flatMap((i) => SETTINGS.map(([g, key, label, cc, more]) => fx(`t${i + 1}.${key}`, `t${i}`, groupOf(i, g), label, cc, { ...OPEN, ...more, ch: () => i })));
export const MIX_ROWS = TRACKS.flatMap((i) => [['volume', 'Volume', 7, { control: 'fader' }], ['pan', 'Pan', 10], ['send', 'Send amount', 17]].map(([key, label, cc, more]) => fx(`m${i + 1}.${key}`, 'all', `Track ${i + 1}`, label, cc, { ...RAW, ...more, ch: () => i })).concat(sw(`m${i + 1}.mute`, 'all', `Track ${i + 1}`, 'Mute', 18, { ...RAW, ch: () => i })));
const tracks = openTable(TRACK_ROWS, { programs: false }), mixer = openTable(MIX_ROWS, { programs: false });

const one = { value: '', label: 'Leave it' }, sixteen = [one, ...TRACKS.map((i) => ({ value: String(i), label: String(i + 1) }))];
const select = (blank) => ({ label: 'Select a scene or pattern...', title: 'Switches the scene, the pattern or both', run: async (api) => {
  const f = await api.form('Select a scene or pattern', [{ key: 's', label: 'Scene', type: 'select', value: '', options: sixteen }, { key: 'p', label: 'Pattern', type: 'select', value: '', options: sixteen }], 'Select', 'The unit ignores this while its SAMPLING / EDIT screen is open. All settings here are "?" then.');
  if (!f || (f.s === '' && f.p === '')) return; const st = 0xb0 | chan(api.ctx); if (f.s !== '') api.send([st, 0, Number(f.s) & 15]); if (f.p !== '') api.send([st, 32, Number(f.p) & 15]); api.setData(blank());
} });
const page = { unit: 'DJS-1000', follows: false, plainAction: false, mainlib: false }, NOTE = 'The manual gives no scales, so the values are 0 to 127.';

export default {
  coverage: 'Every controller of the 16 tracks of the DJS-1000, live: mixer, sample playback, envelope, six parameters of the track effect, LFO and sequence, and the choice of scene and pattern. The unit sends none of them and cannot be read: a setting is unknown ("?") until it is set here. Samples and projects do not travel over MIDI. Built from the manual, not checked with the unit\'s own program or on hardware.',
  fromDocs: true, deviceId: false, identity: false, minGap: 5,
  unitSetup: [
    { name: 'CHANNEL MAPPING', value: 'TRACK1 to TRACK16 on CH.1 to CH.16', where: 'UTILITY, PROJECT SETTING (MIDI IN)', need: 'every track.', required: true, more: 'The unit starts this way. CHANNEL MAPPING RESET brings it back.' }, { name: 'NOTE/CC', value: 'ENABLE', where: 'UTILITY, PROJECT SETTING (MIDI IN)', need: 'all controls.', required: true },
    { name: 'TRACK TYPE', value: 'SAMPLE or THRU', where: 'TRACK MENU', need: 'the controls of that track.', required: true }, { name: 'MIDI I/F SELECT', value: 'the connection in use, DIN or USB', where: 'SYNC screen', need: 'everything.', required: true },
  ],
  recognise: () => false, isOwn: () => false, requests: [], simulate: () => simulateAll({ tracks, mixer }),
  objects: [
    mixer.page({ ...page, key: 'mixer', page: 'Mixer', icon: '▥', label: 'Mixer', cols: 4, note: NOTE, generator: false, actions: [select(mixer.init)] }),
    tracks.page({ ...page, key: 'tracks', page: 'Tracks', icon: '◆', label: 'Tracks', note: NOTE, sections: TRACKS.map((i) => ({ key: `t${i}`, label: `Track ${i + 1}` })), layout: TRACKS.flatMap((i) => GROUPS.map((g) => ({ group: groupOf(i, g) }))), actions: [select(tracks.init)] }),
  ],
  midiNotes: ['Notes 0 to 15 trigger tracks 1 to 16 on any channel.', 'Notes 24 to 72 play the sample of the track of that channel, 48 at its own pitch. With TIME STRETCH on M.TMP the range is 12 semitones up and down.', 'Pitch bend works when the touch strip is on PITCH.'],
  _test: { tracks, mixer },
};
