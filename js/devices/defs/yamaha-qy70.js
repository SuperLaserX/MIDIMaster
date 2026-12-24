// Yamaha QY70 Music Sequencer (OS 1.10). Live over MIDI: the XG tone generator (system, effects, the 16 parts with their MIDI
// channels page and mixer, the two drum setups). Its songs, user styles and Utility settings travel in its bulk mode as copies
// (yamaha-qy70-format.js, -seq.js); their pages: yamaha-qy70-ui.js. docs/devices/yamaha-qy70.md.

import * as Q from './yamaha-qy70-format.js';
import { noteEdit } from './yamaha-qy70-seq.js';
import { qy70Simulator } from './yamaha-qy70-sim.js';
import * as TR from './yamaha-qy70-translate.js';
import * as X from './yamaha-qy70-xg.js';
import { xgEditor } from './yamaha-xg-editor.js';

const LIVE = 'Live over MIDI.';
const LABELS = { system: 'System', effects: 'Effects', parts: 'Parts 1-16', drums: 'Drum setups 1-2' };
const XG = xgEditor({ X, name: 'QY70', labels: LABELS });
const { readObject, follow, partOfSetup, kitMaps, KIT, request } = XG;
export { partOfSetup };
/** A whole send is kept: on the Song page the QY70 writes it into the song it shows (tests/yamaha-qy70-emu.test.js). */
const files = (key) => { const f = XG.files(key); return { ...f, sendAll: { memory: true, title: 'On the Song page this goes into the song the QY70 shows', build: f.sendAll.build, label: f.sendAll.label } }; };
const sendParam = (p, v, d, ctx) => { noteEdit(ctx); return X.sendParam(p, v, d, ctx); };

/** The pages on songs, styles and settings, loaded when they open. */
const seqPage = (key, label, icon, load) => ({
  key: `seq-${key}`, label, icon,
  view(root, g) {
    let page = null, gone = false;
    load().then((view) => { if (!gone) page = view(root, g); }).catch((err) => g.error(err, `Opening the ${label} page`));
    return { destroy() { gone = true; page?.destroy?.(); } };
  },
});
const SEQ_PAGES = [
  seqPage('song', 'Song', '♫', () => import('./yamaha-qy70-ui-song.js').then((m) => m.songPage)),
  seqPage('pattern', 'Pattern', '▦', () => import('./yamaha-qy70-ui-style.js').then((m) => m.patternPage)),
  seqPage('phrases', 'Phrases', '♪', () => import('./yamaha-qy70-ui-style.js').then((m) => m.phrasesPage)),
  seqPage('memory', 'Memory', '▣', () => import('./yamaha-qy70-ui.js').then((m) => m.memoryPage)),
  seqPage('setup', 'Setup', '⚙', () => import('./yamaha-qy70-ui.js').then((m) => m.setupPage)),
];

// ---- What is never sent -------------------------------------------------------------------------------------------
/** Messages the editor never sends to the QY70: a text why, or null. */
function neverSend(raw) {
  if (X.isTestStart(raw)) return 'a message that starts the QY70\'s test program or takes over its display';
  return Q.isClear(raw) ? 'the message that clears songs, styles or settings' : null;
}
const isBlock = (raw) => Q.isSeq(raw) && !(raw[2] & 0xf0) && Q.kindOf(raw.slice(6, 9)) !== null;
/** Not sent back out of a saved dump. */
function skipOnSend(raw) {
  const never = neverSend(raw);
  if (never) return never;
  if (X.isXg(raw) && X.parseXg(raw)?.addr[0] === 1) return 'the unit\'s XG name (read only)';
  if (Q.isSeq(raw) && Q.kindOf(raw.slice(6, 9)) === 'list' && isBlock(raw)) return 'a list of songs or styles (read only)';
  // the name the unit gives to the style it plays: it has no place of its own
  if (isBlock(raw) && raw[6] === 2 && raw[7] === Q.CURRENT) return 'the style the QY70 played (it has no number to go to)';
  return null;
}
/** Songs, styles and settings of a dump go together in one bulk mode, before the parts and effects: leaving it, the unit loads its song again. */
function tidySend(msgs) {
  const blocks = msgs.filter(isBlock);
  if (!blocks.length) return msgs.filter((m) => !Q.isSeq(m));
  return [Uint8Array.from(Q.enterBulk()), Uint8Array.from(Q.askStatus()), ...blocks, Uint8Array.from(Q.leaveBulk()), ...msgs.filter((m) => !Q.isSeq(m))];
}
const itemName = (kind, x) => `${kind === 'song' ? `song ${String(x.no + 1).padStart(2, '0')}` : `style U${String(x.no + 1).padStart(2, '0')}`} ${Q.nameOf(x)}`.trim();
function sendQuestion(msgs) {
  const r = Q.readMessages(msgs), list = [...r.songs.map((x) => itemName('song', x)), ...r.styles.map((x) => itemName('style', x)), ...(r.settings ? ['the Utility settings'] : [])];
  if (!list.length) return null;
  return { title: 'Replace on the QY70', ok: 'Replace', text: `This replaces what the QY70 has now at the same numbers: ${list.length > 8 ? `${list.slice(0, 7).join(', ')} and ${list.length - 7} more` : list.join(', ')}. First show the main page of Song or Pattern on the QY70 and stop it.`,
    more: 'Make a complete dump first if you want to keep what is there. When a transfer is cut off, the song or style that was on its way is lost on the QY70: send it again.' };
}
/** Bulk mode is on before the first block goes. */
const awaitOnSend = (raw) => (Q.isSeq(raw) && (raw[2] & 0xf0) === 0x30 ? { answer: (r) => Q.statusOf(r) !== null, ok: (r) => Q.statusOf(r) === true, timeout: 2000 } : null);

/** Pauses after a message, as the unit's own operating system was checked with. */
function gapAfter(raw) {
  if (X.isXg(raw)) return (raw[2] & 0xf0) === 0 ? 60 : 0;
  if (!Q.isSeq(raw)) return 0;
  if ((raw[2] & 0xf0) === 0x10 && raw.length === 9) return raw[7] ? 50 : 300; // out of bulk mode: it loads its song again
  return (raw[2] & 0xf0) === 0 ? 40 : 0;
}

// ---- Dumps and the Branch Library ------------------------------------------------------------------------------------
function libraryItems(msgs) {
  const own = msgs.filter(Q.isSeq), rest = msgs.filter((m) => !Q.isSeq(m)), items = rest.length ? XG.libraryItems(rest) : [];
  const put = (key, label, name, list) => { if (list.length) items.push({ key, label, name, object: null, msgs: list }); };
  const of = (kind, no) => own.filter((m) => isBlock(m) && m[6] === kind && m[7] === no);
  const r = Q.readMessages(own), nn = (v) => String(v + 1).padStart(2, '0');
  for (const x of r.songs) put(`song${x.no}`, `Song ${nn(x.no)}`, Q.nameOf(x), of(1, x.no));
  for (const x of r.styles) put(`style${x.no}`, x.no === Q.CURRENT ? 'Style played' : `Style U${nn(x.no)}`, Q.nameOf(x), of(2, x.no));
  if (r.settings) put('settings', 'Utility settings', '', own.filter((m) => isBlock(m) && m[6] === 3));
  const known = new Set(items.flatMap((x) => x.msgs));
  put('otherSeq', 'Other messages', '', own.filter((m) => !known.has(m)));
  return items;
}
const seqStep = (group, label, bytes, o = {}) => ({ label, group, entry: group, seconds: 1, timeout: 3000, quiet: 2500, bytes: () => bytes, accept: (raw) => isBlock(raw), silentOk: true, ...o });
const whole = (kind, c, no) => ({ accept: (raw) => isBlock(raw) && raw[6] === c && raw[7] === no, expect: (got) => Q.complete(kind, got) });
const SEQ = 'Songs, styles and Utility settings';
const fullDump = [
  ...XG.fullDump,
  { label: 'Bulk mode', group: SEQ, seconds: 0.2, expect: 1, timeout: 2000, bytes: () => [Q.enterBulk(), Q.askStatus()], accept: (raw) => Q.statusOf(raw) === true },
  seqStep('Utility settings', 'Utility settings', Q.askSettings(), { accept: (raw) => isBlock(raw) && raw[6] === 3, expect: 1, seconds: 0.2 }),
  ...Array.from({ length: Q.SONGS }, (_, no) => seqStep('Songs', `Song ${String(no + 1).padStart(2, '0')}`, Q.askSong(no), { ...whole('songs', 1, no), seconds: 1.5, timeout: 700 })),
  ...Array.from({ length: Q.STYLES }, (_, no) => seqStep('User styles', `Style U${String(no + 1).padStart(2, '0')}`, Q.askStyle(no), { ...whole('styles', 2, no), seconds: 0.8, timeout: 700 })),
];
/** Out of bulk mode again; the answer to the status question is not kept. */
async function afterFullDump({ results, send }) {
  for (const r of results) if (r.label === 'Bulk mode') { r.messages = []; r.count = 0; r.bytes = 0; }
  await send(Uint8Array.from(Q.leaveBulk()));
}

export default {
  coverage: 'Edits the QY70\'s XG tone generator live: system, the three effects, the 16 parts (MIDI channels page, mixer) and the two drum setups. Songs (tracks, chords, patterns, tempo, voices, play effects), user styles with their phrases, and the Utility settings are read, edited as copies and stored; MIDI file import and export.',
  sysex: { manufacturer: [X.YAMAHA], deviceIdDefault: 0 },
  minGap: 20,
  gapAfter,
  unitSetup: [
    { name: 'XG parameter out', value: 'On', where: 'MENU, Utility (F4), then MIDI', need: 'reading parts, effects and drum setups.', required: true, more: 'Off: the QY70 takes changes but answers no read. Songs, styles and settings can be read either way.' },
    { name: 'Page shown', value: 'the main page of Song or Pattern, stopped', need: 'reading and storing songs, styles and Utility settings.', more: 'The QY70 answers such requests on these pages only (their mixers too), and not while it plays.' },
  ],
  recognise: (raw) => (!!X.parseXg(raw) && !!X.placeOf(X.parseXg(raw).addr)) || (isBlock(raw) && !!Q.parseBulk(raw)),
  isOwn: (raw) => X.isXg(raw) || Q.isSeq(raw),
  isRequest: (raw) => raw?.length === 8 && raw[0] === 0xf0 && raw[1] === X.YAMAHA && [0x20, 0x30].includes(raw[2] & 0xf0) && [X.XG, Q.SEQ].includes(raw[3]),
  simulate: () => qy70Simulator(),
  neverSend, skipOnSend, tidySend, sendQuestion, awaitOnSend,
  requests: [request('System', [0, 0, 0]), request('XG name', [1, 0, 0]), request('Reverb', [2, 1, 0]), request('Chorus', [2, 1, 0x20]), request('Variation', [2, 1, 0x40]), request('Part 1', [8, 0, 0])],
  fullDump, afterFullDump, libraryItems,
  connectTasks: [{ label: 'Following the QY70', run: follow }],
  pages: SEQ_PAGES,
  groove: { pages: ['mixer'], mixer: { object: 'parts', label: (i) => X.partLabel(i) } },
  objects: [
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: X.SYSTEM_SIZE, autoLoad: true,
      init: X.systemInit, fetch: (api) => readObject(api, 'system'), params: X.PARAMS.system, sendParam,
      note: LIVE,
      ...files('system'),
    },
    {
      key: 'effects', page: 'Effects', icon: '≋', label: 'Effects', size: X.EFFECTS_SIZE, autoLoad: true,
      init: X.effectsInit, fetch: (api) => readObject(api, 'effects'), params: X.PARAMS.effects, sendParam, cols: 3,
      sections: [{ key: 'reverb', label: 'Reverb' }, { key: 'chorus', label: 'Chorus' }, { key: 'variation', label: 'Variation' }], sectionLabel: 'Effect',
      toCommon: TR.effectsToCommon, fromCommon: TR.effectsFromCommon,
      note: `${LIVE} A song or style brings its own effects when it is loaded.`,
      groupInfo: { 'Not on the unit\'s screens': { note: 'Kept and used by the QY70, without a screen. Variation: the unit cannot be asked for its last six (delay EQ, chorus mid EQ...); the type\'s own values are shown until you change them.' } },
      ...files('effects'),
    },
    {
      key: 'parts', page: 'Parts', icon: '▦', label: 'Parts', size: X.PARTS * X.PART_SIZE, autoLoad: true,
      init: X.partsInit, fetch: (api) => readObject(api, 'parts'), params: X.PARAMS.parts, sendParam, cols: 3,
      sections: Array.from({ length: X.PARTS }, (_, p) => ({ key: `p${p}`, label: X.partLabel(p) })), sectionLabel: 'Part',
      toCommon: TR.partsToCommon, fromCommon: TR.partsFromCommon,
      multi: {
        page: 'MIDI channels', label: 'Parts', count: X.PARTS, section: (i) => `p${i}`, partLabel: X.partLabel,
        channels: X.CHANNELS.slice(0, 16),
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
        on: (i, d) => d[i * X.PART_SIZE + 4] < 16,
        note: 'Show the Song page on the QY70 for live edits: its parts are the song\'s tracks 1-16. On the Pattern page the style plays on parts 1-8, and the QY70 does not report the style\'s voices here: set them on the editor\'s Pattern page.',
      },
      note: `${LIVE} On the Song page a change goes into the song as well.`,
      ...files('parts'),
    },
    {
      key: 'drums', page: 'Drum setup', icon: '▤', label: 'Drum setups', size: 2 * X.DRUM_SIZE,
      init: X.drumsInit, fetch: (api) => readObject(api, 'drums'), params: X.PARAMS.drums, sendParam, cols: 4,
      kit: KIT,
      toCommon: (d) => TR.drumsToCommon(d), fromCommon: (c, base) => TR.drumsFromCommon(c, base),
      note: `${LIVE} The kits of the parts set to DrumSet1 and DrumSet2, one row per instrument. A song keeps the 16 instruments of the QY70's own drum page; the others go back to the kit's values when it is loaded.`,
      ...files('drums'),
    },
  ],
};

export const _test = { readObject, follow, kitMaps, neverSend, tidySend };
