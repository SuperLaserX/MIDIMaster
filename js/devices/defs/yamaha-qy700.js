// Yamaha QY700 Music Sequencer (OS 1.10): queue row 81. Live over MIDI: the XG tone generator (system, effects, the 32 parts
// with their MIDI channels page and mixer, the two drum setups). Its songs, patterns, phrases and utility settings have no
// SysEx at all: they travel only in disk files (yamaha-qy700-files.js, yamaha-qy700-setup.js); their pages: yamaha-qy700-ui.js.
// docs/devices/yamaha-qy700.md.

import * as X from './yamaha-qy700-xg.js';
import * as TR from './yamaha-qy700-translate.js';
import { qy700Simulator } from './yamaha-qy700-sim.js';
import { xgEditor } from './yamaha-xg-editor.js';

const LIVE = 'Live over MIDI.';
const FILES = 'Songs, patterns, phrases and Utility settings are in the QY700\'s disk files only: it has no MIDI message for them.';

const LABELS = { system: 'System', effects: 'Effects', parts: 'Parts 1-32', drums: 'Drum setups 1-2' };
const { readObject, follow, partOfSetup, kitMaps, KIT, files, libraryItems, fullDump, request } = xgEditor({
  X, name: 'QY700', labels: LABELS,
  // parts on A01-A16 can be played from MIDI IN-A
  kitTexts: { playTitle: 'Play an instrument on the QY700 when its name is clicked (a part on channel A01-A16, with the cable at MIDI IN-A).' },
});
export { partOfSetup };

/** The pages on disk files, loaded when they open. */
const filePage = (key, label, icon, load) => ({
  key: `files-${key}`, label, icon,
  view(root, g) {
    let page = null, gone = false;
    load().then((view) => { if (!gone) page = view(root, g); }).catch((err) => g.error(err, `Opening the ${label} page`));
    return { destroy() { gone = true; page?.destroy?.(); } };
  },
});
const FILE_PAGES = [
  filePage('song', 'Song', '♫', () => import('./yamaha-qy700-ui-song.js').then((m) => m.songPage)),
  filePage('pattern', 'Pattern', '▦', () => import('./yamaha-qy700-ui-style.js').then((m) => m.patternPage)),
  filePage('phrases', 'Phrases', '♪', () => import('./yamaha-qy700-ui-style.js').then((m) => m.phrasesPage)),
  filePage('setup', 'Setup', '⚙', () => import('./yamaha-qy700-ui.js').then((m) => m.setupPage)),
  filePage('disk', 'Disk', '▣', () => import('./yamaha-qy700-ui.js').then((m) => m.diskPage)),
];

const TEST = 'the message that starts the QY700\'s test program, which holds its Factory Set';
/** Messages the editor never sends to the QY700: a text why, or null. */
const neverSend = (raw) => (X.isTestStart(raw) ? TEST : null);

export default {
  coverage: 'Edits the QY700\'s XG tone generator live: system, the three effects with every type\'s parameters, the 32 parts (MIDI channels page and mixer) and the two drum setups, with every voice and kit by name. Songs, patterns, phrases and Utility settings are not reachable over MIDI: edited in the QY700\'s disk files and floppy images, with MIDI file import and export.',
  sysex: { manufacturer: [X.YAMAHA], deviceIdDefault: 0 },
  minGap: 30,
  // a block of a dump: the pause the unit was checked with (230 blocks sent and read back)
  gapAfter: (bytes) => (X.isXg(bytes) && (bytes[2] & 0xf0) === 0 ? 60 : 0),
  unitSetup: [
    { name: 'XG Parameter OUT', value: 'Out-A,B', where: 'UTILITY, then F2 (MIDI)', need: 'reading from the unit.', required: true, more: 'Out-A or Out-B alone also works when it is the port the editor is connected to. Off (as delivered): the QY700 takes changes but answers no read.' },
    { name: 'Echo Back IN-A', value: 'Off', where: 'UTILITY, then F2 (MIDI)', need: 'playing each part on its own channel while the recording mode is not MULTI.', more: 'For the editor on MIDI IN-A; on IN-B it is Echo Back IN-B, whose channels then play parts 17-32. RecMonitor (as delivered) sends every channel to the selected track.' },
  ],
  recognise: (raw) => !!X.parseXg(raw) && !!X.placeOf(X.parseXg(raw).addr),
  isOwn: X.isXg,
  isRequest: (raw) => raw?.length === 8 && raw[0] === 0xf0 && raw[1] === X.YAMAHA && (raw[2] & 0xf0) === 0x20 && raw[3] === X.XG,
  simulate: () => qy700Simulator(),
  neverSend,
  // the XG name (read only) and the answer for variation 11-16, which holds the chorus's values
  skipOnSend: (raw) => neverSend(raw) ?? (X.isXg(raw) && X.parseXg(raw)?.addr[0] === 1 ? 'the unit\'s XG name (read only)' : null),
  requests: [request('System', [0, 0, 0]), request('XG name', [1, 0, 0]), request('Reverb', [2, 1, 0]), request('Chorus', [2, 1, 0x20]), request('Variation', [2, 1, 0x40]), request('Part 1', [8, 0, 0])],
  fullDump,
  libraryItems,
  connectTasks: [{ label: 'Following the QY700', run: follow }],
  pages: FILE_PAGES,
  groove: { pages: ['mixer'], mixer: { object: 'parts', label: (i) => X.partLabel(i) } },
  objects: [
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: X.SYSTEM_SIZE, autoLoad: true,
      init: X.systemInit, fetch: (api) => readObject(api, 'system'), params: X.PARAMS.system, sendParam: X.sendParam,
      note: `${LIVE} ${FILES}`,
      ...files('system'),
    },
    {
      key: 'effects', page: 'Effects', icon: '≋', label: 'Effects', size: X.EFFECTS_SIZE, autoLoad: true,
      init: X.effectsInit, fetch: (api) => readObject(api, 'effects'), params: X.PARAMS.effects, sendParam: X.sendParam, cols: 3,
      sections: [{ key: 'reverb', label: 'Reverb' }, { key: 'chorus', label: 'Chorus' }, { key: 'variation', label: 'Variation' }], sectionLabel: 'Effect',
      toCommon: TR.effectsToCommon, fromCommon: TR.effectsFromCommon,
      note: `${LIVE} A song or style brings its own effects when it is loaded.`,
      groupInfo: { 'Not on the unit\'s screens': { note: 'Kept and used by the QY700, without a screen. Variation: the unit cannot be asked for its last six (delay EQ, chorus mid EQ...); the type\'s own values are shown until you change them.' } },
      ...files('effects'),
    },
    {
      key: 'parts', page: 'Parts', icon: '▦', label: 'Parts', size: X.PARTS * X.PART_SIZE, autoLoad: true,
      init: X.partsInit, fetch: (api) => readObject(api, 'parts'), params: X.PARAMS.parts, sendParam: X.sendParam, cols: 3,
      sections: Array.from({ length: X.PARTS }, (_, p) => ({ key: `p${p}`, label: X.partLabel(p) })), sectionLabel: 'Part',
      toCommon: TR.partsToCommon, fromCommon: TR.partsFromCommon,
      multi: {
        page: 'MIDI channels', label: 'Parts', count: X.PARTS, section: (i) => `p${i}`, partLabel: X.partLabel,
        channels: X.CHANNELS.slice(0, 32),
        columns: [
          { label: 'Channel', params: ['Channel'], role: 'channel' },
          { label: 'Bank', params: ['Bank'] },
          { label: 'Voice', params: ['Voice'], role: 'patch' },
          { label: 'Volume', params: ['Volume'], role: 'level' },
          { label: 'Pan', params: ['Pan'], role: 'pan' },
          { label: 'Reverb', params: ['Reverb Send'], role: 'send' },
          { label: 'Chorus', params: ['Chorus Send'], role: 'send' },
          { label: 'Variation', params: ['Variation Send'], role: 'send' },
          { label: 'Note shift', params: ['Note Shift'], role: 'keyShift' },
        ],
        on: (i, d) => d[i * X.PART_SIZE + 4] < 32,
        note: 'A01-A16 are the channels of MIDI IN-A, B01-B16 those of MIDI IN-B: the two sockets together reach all 32 parts. An editor cable at either one can change every part. With Echo Back at RecMonitor (UTILITY, MIDI) what you play goes to the recording track\'s part instead, on both sockets.',
      },
      note: `${LIVE} Loading a song on the unit replaces these settings.`,
      ...files('parts'),
    },
    {
      key: 'drums', page: 'Drum setup', icon: '▤', label: 'Drum setups', size: 2 * X.DRUM_SIZE,
      init: X.drumsInit, fetch: (api) => readObject(api, 'drums'), params: X.PARAMS.drums, sendParam: X.sendParam, cols: 4,
      kit: KIT,
      toCommon: (d) => TR.drumsToCommon(d), fromCommon: (c, base) => TR.drumsFromCommon(c, base),
      note: `${LIVE} The kits of the parts set to DRUMS1 and DRUMS2, one row per instrument.`,
      ...files('drums'),
    },
  ],
};


export const _test = { readObject, follow, kitMaps, libraryItems, neverSend };
