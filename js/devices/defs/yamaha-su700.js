// Yamaha SU700 Loop Factory (OS 1.03, 1998): a loop sampler with 40 sample tracks, three effects, eight scenes and a sequencer. Over MIDI it
// takes notes and controllers for its tracks, one way (yamaha-su700-live.js). Songs and samples travel only on its disks: the file pages work
// on images of them (yamaha-su700-files.js, -samples.js, -work.js; pages -ui.js, -ui-song.js, -ui-mixer.js). docs/devices/yamaha-su700.md.

import * as L from './yamaha-su700-live.js';
import * as TR from './yamaha-su700-translate.js';
import { su700Simulator } from './yamaha-su700-sim.js';

const ONE_WAY = 'The SU700 sends nothing back: the page starts from its usual values and shows what was last sent from here.';

/** The pages on disk images, loaded when they open. */
const filePage = (key, label, icon, load) => ({
  key: `files-${key}`, label, icon,
  view(root, g) {
    let page = null, gone = false;
    load().then((view) => { if (!gone) page = view(root, g); }).catch((err) => g.error(err, `Opening the ${label} page`));
    return { destroy() { gone = true; page?.destroy?.(); } };
  },
});
const PAGES = [
  filePage('song', 'Song', '♫', () => import('./yamaha-su700-ui-song.js').then((m) => m.songPage)),
  filePage('mixer', 'Mixer', '▦', () => import('./yamaha-su700-ui-mixer.js').then((m) => m.mixerPage)),
  filePage('effects', 'Effects', '≋', () => import('./yamaha-su700-ui-mixer.js').then((m) => m.effectsPage)),
  filePage('samples', 'Samples', '∿', () => import('./yamaha-su700-ui.js').then((m) => m.samplesPage)),
  filePage('disk', 'Disk', '▣', () => import('./yamaha-su700-ui.js').then((m) => m.diskPage)),
];

/** Messages the editor never sends to the SU700: a text why, or null. */
function neverSend(raw) {
  if (raw?.[0] === 0xf0 && raw[1] === 0x43 && (raw[2] & 0xf0) === 0x10 && raw[3] === 0x5a) return 'the message that starts the SU700\'s test program, which holds its Factory Set';
  return null;
}
const def = {
  coverage: 'Edits songs and samples of SU700 disks in image files, also sets of several floppies: the 40 tracks, notes, recorded movements, scenes, the three effects, tempo, markers, controller numbers, and samples as WAV files both ways. Live over MIDI: notes and the 17 controllers for each track.',
  sysex: { manufacturer: [0x43], deviceIdDefault: 0 }, deviceId: false, identity: false, sds: false,
  link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: ['cc', 'notes'], note: 'The SU700 takes notes and controllers and answers nothing.' }),
  linkNeeds: { reply: 'answers, which the SU700 does not give', sysex: 'SysEx, which the SU700 does not take' },
  gapAfter: () => 0,
  unitSetup: [
    { name: 'CHANNELS, RECEIVE', value: 'a channel for each track you want to play', where: 'SYSTEM', need: 'playing tracks and moving their values from the editor.', required: true, more: 'It is Off on every track of a new song. It is kept with the song, so save the song. The Song page sets it in a disk image (Tracks, MIDI in).' },
    { name: 'CONTROL NUMBERS', value: 'the numbers of the Channels page', where: 'SYSTEM', need: 'moving more than the seven values a new song has numbers for.', more: 'A new song has numbers for level, pan, attack, release, LFO pitch depth, cutoff and resonance; the others are Off.' },
  ],
  neverSend,
  simulate: () => su700Simulator(),
  pages: PAGES,
  objects: [{
    key: 'channels', page: 'Channels', icon: '⇄', label: 'Channels', size: L.SIZE, init: L.init, params: L.PARAMS, sendParam: L.sendParam, cols: 3,
    sections: [...Array.from({ length: L.CHANNELS }, (_, c) => ({ key: `c${c}`, label: L.channelLabel(c) })), { key: 'numbers', label: 'Controller numbers' }], sectionLabel: 'Channel',
    toCommon: TR.toCommon, fromCommon: TR.fromCommon,
    groupInfo: { 'Controller numbers': { note: 'Which controller each value goes out as. They must be the same in the song on the unit (SYSTEM, CONTROL NUMBERS). Changing one here sends nothing.' } },
    multi: {
      page: 'MIDI channels', label: 'Channels', count: L.CHANNELS, section: (i) => `c${i}`, partLabel: L.channelLabel,
      columns: [{ label: 'Level', params: ['Level'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Cutoff', params: ['Filter cutoff'] }, { label: 'Resonance', params: ['Resonance'] }, { label: 'Attack', params: ['Attack'] }, { label: 'Release', params: ['Release'] }],
      note: 'A channel plays the one track that receives on it (SYSTEM, CHANNELS on the unit).',
    },
    sendAll: { memory: true, label: 'Send to SU700', title: 'Every value of the 16 channels. They go into the song the unit shows and stay until another song or disk is loaded.', build: (d) => L.messages(d) },
    toSyx: (d) => L.messages(d), fromSyx: (msgs) => { const r = L.apply(msgs, L.init()); return r.count ? r.data : null; },
    note: `${ONE_WAY} The values go into the song the unit shows.`,
  }],
  midiNotes: [
    'Any note on the channel of a track plays its sample; the note number does not count, the velocity does.',
    'The controllers follow the song\'s own list; a new song has level 7, pan 10, attack 73, release 72, LFO pitch depth 1, cutoff 74, resonance 71. Sample length works on LP tracks only.',
    'It takes MIDI clock, start, stop, song position and MTC. It takes no program change and no SysEx, and has no bulk dump.',
  ],
};
def._test = { neverSend };
export default def;
