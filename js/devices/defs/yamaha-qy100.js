// Yamaha QY100 Music Sequencer, from its documents only (never checked on a unit). Live over MIDI: the XG tone generator (system,
// effects, the 16 parts with their MIDI channels page and mixer, the two drum setups). Its songs, styles, amp setups and Utility
// settings are kept in dumps as they come: the documents do not say what is inside them. docs/devices/yamaha-qy100.md.

import * as B from './yamaha-qy100-bulk.js';
import { qy100Simulator } from './yamaha-qy100-sim.js';
import * as TR from './yamaha-qy100-translate.js';
import * as X from './yamaha-qy100-xg.js';
import { xgEditor } from './yamaha-xg-editor.js';

const LIVE = 'Live over MIDI.';
const XG = xgEditor({ X, name: 'QY100', labels: { system: 'System', effects: 'Effects', parts: 'Parts 1-16', drums: 'Drum setups 1-2' } });
const { readObject, follow, partOfSetup, KIT, request } = XG;
/** A whole send is kept: on the Song page the QY70 writes it into the song it shows; taken to be so here too. */
const files = (key) => { const f = XG.files(key); return { ...f, sendAll: { memory: true, title: 'On the Song page this may go into the song the QY100 shows', build: f.sendAll.build, label: f.sendAll.label } }; };
const sendParam = X.sendParam;

// ---- What is never sent -------------------------------------------------------------------------------------------
/** Messages the editor never sends to the QY100: a text why, or null. */
function neverSend(raw) {
  if (X.isTestStart(raw)) return 'a message for the unit\'s test program';
  return B.isClear(raw) ? 'the message that clears songs, styles or amp setups' : null;
}
const block = (raw) => B.parseBlock(raw);
/** Not sent back out of a saved dump. */
function skipOnSend(raw) {
  const never = neverSend(raw);
  if (never) return never;
  if (X.isXg(raw) && X.parseXg(raw)?.addr[0] === 1) return 'the unit\'s XG name (read only)';
  if (!B.isSeq(raw) || raw[2] & 0xf0) return null;
  const b = block(raw);
  if (!b) return 'a damaged block of a song or style';
  if (b.kind === 'list') return 'a list of songs or styles (read only)';
  return b.qy70 ? 'a song or style in the QY70\'s format' : null;
}
/** Songs, styles, amp setups and settings of a dump go together in one bulk mode, before the parts and effects. */
function tidySend(msgs) {
  const blocks = msgs.filter((m) => { const b = block(m); return b && !b.qy70 && b.kind !== 'list'; }), rest = msgs.filter((m) => !B.isSeq(m));
  return blocks.length ? [Uint8Array.from(B.enterBulk()), Uint8Array.from(B.askStatus()), ...blocks, Uint8Array.from(B.leaveBulk()), ...rest] : rest;
}
function sendQuestion(msgs) {
  const list = [...new Set(msgs.map(block).filter((b) => b && !b.qy70 && b.kind !== 'list').map((b) => (b.kind === 'settings' ? 'the Utility settings' : B.placeName(b.kind, b.no))))];
  if (!list.length) return null;
  return { title: 'Replace on the QY100', ok: 'Replace', text: `This replaces what the QY100 has now in the same places: ${list.length > 8 ? `${list.slice(0, 7).join(', ')} and ${list.length - 7} more` : list.join(', ')}. First press SONG on the QY100 (PATTERN for styles only) and stop it.`,
    more: 'Make a complete dump first if you want to keep what is there. Do not switch off or unplug during the transfer.' };
}
/** Bulk mode is on before the first block goes. */
const awaitOnSend = (raw) => (B.isSeq(raw) && (raw[2] & 0xf0) === 0x30 ? { answer: (r) => B.statusOf(r) !== null, ok: (r) => B.statusOf(r) === true, timeout: 2000 } : null);

/** Pauses after a message: the document gives 50 ms after XG System On; those after blocks are the QY70's, whose program was run. */
function gapAfter(raw) {
  if (X.isXg(raw)) return (raw[2] & 0xf0) === 0 || raw[6] === 0x7e ? 60 : 0;
  if (!B.isSeq(raw)) return 0;
  if ((raw[2] & 0xf0) === 0x10 && raw.length === 9) return raw[7] ? 50 : 300;
  return (raw[2] & 0xf0) === 0 ? 40 : 0;
}

// ---- Dumps and the Branch Library ------------------------------------------------------------------------------------
function libraryItems(msgs) {
  const rest = msgs.filter((m) => !B.isSeq(m)), items = rest.length ? XG.libraryItems(rest) : [], places = new Map();
  for (const m of msgs.filter(B.isSeq)) {
    const b = block(m), key = !b ? 'otherSeq' : b.kind === 'list' ? 'list' : `${b.qy70 ? 'qy70-' : ''}${b.kind}${b.no}`;
    if (!places.has(key)) places.set(key, { key, label: b ? `${B.placeName(b.kind, b.no)}${b.qy70 ? ' (QY70 format)' : ''}` : 'Other messages', name: '', object: null, msgs: [] });
    places.get(key).msgs.push(m);
  }
  return [...items, ...places.values()];
}
const seqStep = (group, kind, no, seconds) => ({
  label: B.placeName(kind, no), group, entry: group, seconds, timeout: 800, quiet: 800, silentOk: true,
  bytes: () => B.ask(kind, no), accept: (raw) => { const b = block(raw); return !!b && b.kind === kind && b.no === no; },
});
const all = (n, make) => Array.from({ length: n }, (_, no) => make(no));
const fullDump = [
  ...XG.fullDump,
  { label: 'Bulk mode', group: 'Utility settings', seconds: 0.2, expect: 1, timeout: 2000, bytes: () => [B.enterBulk(), B.askStatus()], accept: (raw) => B.statusOf(raw) === true },
  { ...seqStep('Utility settings', 'settings', 0, 0.2), expect: 1 },
  ...all(B.EFFECTS, (no) => ({ ...seqStep('Amp setups', 'effect', no, 0.2), expect: 1 })),
  ...all(B.SONGS, (no) => seqStep('Songs', 'song', no, 2)),
  ...all(B.STYLES, (no) => seqStep('User styles', 'style', no, 1)),
];
/** Out of bulk mode again; the answer to the status question is not kept. */
async function afterFullDump({ results, send }) {
  for (const r of results) if (r.label === 'Bulk mode') { r.messages = []; r.count = 0; r.bytes = 0; }
  await send(Uint8Array.from(B.leaveBulk()));
}

export default {
  fromDocs: true,
  coverage: 'Edits the QY100\'s XG tone generator live: system, the three effects, the 16 parts (MIDI channels page, mixer) and the two drum setups. The complete dump also keeps its songs, user styles, amp setups and Utility settings, and stores them again; they are not edited.',
  sysex: { manufacturer: [X.YAMAHA], deviceIdDefault: 0 },
  identity: { family: [0, 0x41], model: [4, 0x34] },
  minGap: 20,
  gapAfter,
  unitSetup: [
    { name: 'HOST SELECT', value: 'MIDI', where: 'the switch beside the TO HOST connector', need: 'the MIDI connectors. PC-1, PC-2 and Mac use the TO HOST connector.', required: true },
    { name: 'XG PARM OUT', value: 'On', where: 'MENU, Utility, then MENU, MIDI', need: 'the editor to follow changes on the QY100.', more: 'Its smaller brother, the QY70, answers no read of parts and effects while this is Off. Set it On if a read gets no answer.' },
    { name: 'Page shown', value: 'the main page of Song or Pattern, stopped', need: 'the complete dump and storing songs or styles.' },
  ],
  recognise: (raw) => { const b = block(raw); if (b) return !b.qy70; const x = X.parseXg(raw); return !!x && !!X.placeOf(x.addr); },
  isOwn: (raw) => X.isXg(raw) || B.isSeq(raw),
  isRequest: (raw) => raw?.length === 8 && raw[0] === 0xf0 && raw[1] === X.YAMAHA && [0x20, 0x30].includes(raw[2] & 0xf0) && [X.XG, B.SEQ].includes(raw[3]),
  simulate: () => qy100Simulator(),
  neverSend, skipOnSend, tidySend, sendQuestion, awaitOnSend,
  requests: [request('System', [0, 0, 0]), request('XG name', [1, 0, 0]), request('Reverb', [2, 1, 0]), request('Chorus', [2, 1, 0x20]), request('Variation', [2, 1, 0x40]), request('Part 1', [8, 0, 0])],
  fullDump, afterFullDump, libraryItems,
  connectTasks: [{ label: 'Following the QY100', run: follow }],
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
      groupInfo: { 'Not on the unit\'s screens': { note: 'The QY100 shows its main effect settings only and takes the others over MIDI. Variation: the last six are not read; the type\'s own values are shown until you change them.' } },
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
        note: 'The parts play the song\'s tracks 1-16.',
      },
      note: LIVE,
      ...files('parts'),
    },
    {
      key: 'drums', page: 'Drum setup', icon: '▤', label: 'Drum setups', size: 2 * X.DRUM_SIZE,
      init: X.drumsInit, fetch: (api) => readObject(api, 'drums'), params: X.PARAMS.drums, sendParam, cols: 4,
      kit: KIT,
      toCommon: (d) => TR.drumsToCommon(d), fromCommon: (c, base) => TR.drumsFromCommon(c, base),
      note: `${LIVE} The kits of the parts set to DrumSet1 and DrumSet2, one row per instrument.`,
      ...files('drums'),
    },
  ],
};

export const _test = { readObject, follow, partOfSetup, neverSend, tidySend };
