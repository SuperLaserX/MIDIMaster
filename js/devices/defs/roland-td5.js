// Roland TD-5 (1994): percussion sound module with 8 trigger inputs. 32 patches, the instruments of the other notes, triggers and system, over its own
// messages. Built from its French owner's manual alone (roland-td5-model.js, docs/devices/roland-td-5.md); nothing ran in an emulator or on hardware.
// Shared with the TD-10 and TD-6: roland-td-early.js.
import * as P from './roland-td5-model.js';
import { tdEditor, soundTable, column, upTo } from './roland-td-early.js';
import { tdTranslate } from './roland-td-early-translate.js';
import { clamp } from './translate-helpers.js';

// Device number and MIDI channel are one setting on the unit.
const { M, I, PADS, SOUNDS } = P, dev = (ctx) => (ctx?.channel ?? 9) & 15, CHANNEL = 9;
const U = tdEditor({ M, dev, WHERE: { kit: (n) => `Patch ${n + 1}` } });

const NAMES = I.names.map((n) => n.slice(4)); // without the letter and number: other units name no such thing
/** Sounds of 7 bytes as rhythm notes. */
const T = (what, size, first, places, more) => tdTranslate({
  id: 'roland-td-5', what, size, first, names: NAMES, forNote: P.forNote, nameOf: () => (what === 'patch' ? 'TD-5 patch' : 'TD-5 other notes'), places: places.map((s) => ({ label: s.label, note: () => s.note })),
  get: (d, i) => { const { at } = places[i], pan = d[at + 3]; return { inst: P.instAt(d, at), level: d[at + 2] / 15, pan: pan < 15 ? (pan - 7) / 7 : 0, send: d[at + 6] / 15 }; },
  set: (d, i, x) => {
    const { at } = places[i]; P.putInst(d, at, x.inst);
    if (x.level !== undefined) d[at + 2] = clamp(x.level * 15, 0, 15);
    if (x.pan !== undefined) d[at + 3] = clamp(7 + x.pan * 7, 0, 14);
    if (x.send !== undefined) d[at + 6] = clamp(x.send * 15, 0, 15);
  },
  off: (d, i) => { d[places[i].at + 2] = 0; }, ...more, // there is no instrument OFF: a silent one
});
const kitT = T('patch', M.objects.kit.size, P.firstKit, SOUNDS, { byNote: { ...Object.fromEntries(SOUNDS.map((s, i) => [s.note, i])), 42: 4, 44: 4, 55: 7, 57: 7, 59: 15 }, spare: [] });
const extraT = T('instruments of the other notes', M.objects.extra.size, P.firstExtra, P.EXTRA_NOTES.map((note, i) => ({ note, at: i * P.SOUND, label: `Note ${note}` })), { byNote: Object.fromEntries(P.EXTRA_NOTES.map((n, i) => [n, i])), spare: [] });

const COLUMNS = [['group', 'Group'], ['0', 'Instrument'], ['2', 'Level'], ['3', 'Pan'], ['4', 'Pitch'], ['5', 'Decay'], ['6', 'Reverb']];
const kit = U.memoryObject('kit', {
  label: 'Patches', slotLabel: (_b, i) => String(i + 1), recall: (_b, i, ctx) => [0xc0 | dev(ctx), i],
  note: () => 'Edit reads a patch. The TD-5 has no edit buffer: changes go into that patch at once. It keeps no names.',
}, {
  page: 'Patch', icon: '▦', label: 'Patch', cols: 3, init: P.firstKit, params: P.KIT_PARAMS, name: () => '',
  sections: [{ key: 'pads', label: 'Instruments' }, { key: 'reverb', label: 'Reverb' }, ...PADS.map((label, i) => ({ key: `p${i}`, label }))],
  kit: soundTable(SOUNDS, (d, s) => I.name(P.instAt(d, s.at)), COLUMNS, P.soundParam),
  groupInfo: Object.fromEntries(SOUNDS.map((s) => [s.label, { envelope: false }])),
  category: () => 'none', patchKinds: ['rhythm'], toCommon: kitT.toCommon, fromCommon: kitT.fromCommon,
});
const extra = {
  ...U.setupObject({
    page: 'Other notes', icon: '▤', label: 'Other notes', init: P.firstExtra, params: P.EXTRA_PARAMS, sections: [{ key: 'notes', label: 'Notes' }], fetchOnOpen: true, mainlib: true,
    kit: {
      label: 'Notes', section: 'notes', maps: (d) => [{ key: 'set', label: `${P.EXTRA_NOTES.length} notes`, kit: { label: '', notes: P.EXTRA_NOTES.map((note, i) => ({ note, label: I.name(P.instAt(d, i * P.SOUND)), title: P.EXTRA_PARAMS[i * 7].group })) } }],
      columns: COLUMNS.map(([at, label]) => column(at, label, P.extraParam(60, at))), param: (_k, col, note) => P.extraParam(note, col), channel: (_k, g) => dev(g.ctx), playTitle: 'Play the note on the TD-5',
    },
    note: 'The notes that no pad plays: one set for all patches. Changes go to the TD-5 at once.',
    category: () => 'none', patchKinds: ['rhythm'], toCommon: extraT.toCommon, fromCommon: extraT.fromCommon,
  }, 'extra'),
};
const trig = U.setupObject({ page: 'Triggers', icon: '◎', label: 'Triggers', init: P.firstTrig, params: P.TRIG_PARAMS, sections: [{ key: 't', label: 'Inputs' }], note: 'How the pads are read. Choose the trigger type of each input first. Changes go to the TD-5 at once.' }, 'trig');
const setup = U.setupObject({ page: 'System', icon: '⚙', label: 'System', init: P.firstSetup, params: P.SETUP_PARAMS, sections: [{ key: 'x', label: 'System' }], note: 'One for the whole TD-5. Changes go into it at once.' });

const requests = [U.step('setup', 0, { seconds: 1 }), U.step('trig', 0, { seconds: 2 }), U.step('extra', 0, { seconds: 9 })];
export function simulate() {
  const own = { kit: upTo(P.PATCHES).map((i) => { const d = P.firstKit(); d[0] = i % 21; [[0, 0, 28], [2, 28, 60], [4, 125, 12], [6, 137, 10], [8, 88, 37]].forEach(([s, first, n]) => P.putInst(d, SOUNDS[s].at, first + ((i * 5) % n))); return d; }), extra: [P.firstExtra()], trig: [P.firstTrig()], setup: [P.firstSetup()] };
  return U.simulator({ own, device: CHANNEL, short: (b, st) => { if (b[0] === (0xc0 | CHANNEL) && own.setup[0][1] & 1 && b[1] < P.PATCHES) st.kit = b[1]; } });
}
export const def = {
  simulate, fromDocs: true,
  coverage: 'Edits the TD-5\'s 32 patches, the instruments of the other notes, its triggers and its system as you change them. Built from its manual, not checked on a unit.',
  sysex: { manufacturer: [0x41], model: M.model, deviceIdDefault: CHANNEL }, deviceId: false, defaultChannel: CHANNEL, identity: false,
  gapAfter: (raw) => (!M.isOwn(raw) || M.isRequest(raw) ? 0 : 45),
  unitSetup: [
    { name: 'MIDI channel', value: '10', where: 'hold EDIT, then LEVEL <', need: 'reading and storing.', required: true, more: 'Another channel works too: set it on the Connect page. It is the device number of the TD-5 as well. PATCH < and > change it.' },
    { name: 'MIDI sync', value: 'OFF', where: 'hold EDIT, then LEVEL >', need: 'storing.', required: true, more: 'The TD-5 takes data only with the metronome stopped.' },
    { name: 'Program change', value: 'RCE or R-T', where: 'hold EDIT, then PAN <', need: 'Play: choosing a patch from the editor.' },
  ],
  ...U.library(), requests: [...requests, ...upTo(P.PATCHES).map((i) => U.step('kit', i, { seconds: 4 }))], fullDump: [...requests, ...upTo(P.PATCHES).map((i) => U.step('kit', i, { entry: 'Patches', seconds: 4 }))],
  objects: [kit, extra, trig, setup],
  midiNotes: [
    'The notes of the pads are fixed: head and rim of kick 36 and 35, snare 38 and 40, crash 49 and 52, toms 48 and 50, 45 and 47, 41 and 43, ride 51 and 53.',
    'Hi-hat: 42 closed, 44 pedal, 46 open; its rim 22 and 26.',
    'Program changes 1-32 select a patch.',
    'The TD-5 has no edit buffer: what is changed here is changed in its memory.',
  ],
};
export default def;
export const _test = { U };
