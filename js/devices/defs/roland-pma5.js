// Roland PMA-5, from its manual (docs/devices/roland-pma5.md). In GM/GS sound module mode it is a GS module of the SC-55mkII generation
// (roland-sc-common.js) with tones and drum sets of its own. In Normal mode it sends its songs and user styles as bulk data in a form that the
// manual does not describe: they are kept and sent back as they are.

import { rq1, parseDt1, dt1 } from '../../core/midi/roland.js';
import * as SC_DATA from './roland-sc-data.js';
import { soundCanvas } from './roland-sc-common.js';
import { TONES, SETS } from './roland-pma5-data.js';

export const OWN_MODEL = [0, 5];
const SC55 = SC_DATA.UNITS.sc55mk2;
const valuesOf = new Map(SC55.kits.map(([pc, , , values]) => [pc, values]));
const dev = (ctx) => ctx?.deviceId ?? 0x10;
const PATCH_NAME = [0x40, 1, 0]; // the SC-55's name of the whole; not in this manual

export const SC = soundCanvas({
  id: 'roland-pma5', name: 'PMA-5', generation: 2,
  data: { ...SC55, tones: 0, kits: SETS.map(([pc, name, , from], i) => [pc, name, i, from === null ? null : valuesOf.get(from)]) },
  pools: { ...SC_DATA, TONES: [TONES], NOTES: SETS.map(([, , notes]) => notes) },
  options: { voiceLimit: false, bendMin: 0x40, cutoffMax: 0x72 },
  reverbs: ['Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Plate', 'Delay', 'Panning Delay'],
  choruses: ['Chorus 1', 'Chorus 2', 'Chorus 3', 'Chorus 4', 'Feedback Chorus', 'Flanger', 'Short Delay', 'Short Delay (FB)'],
});
export const { GS } = SC;

// ------------------------------------------------------------------ Normal mode: songs and user styles
/** What can be asked for: address and size as the manual lists them. */
export const BULKS = [
  ['Songs, user styles and setup', [0, 0, 0, 0]], ['All songs', [0, 0x10, 0, 0]], ['All user styles', [0, 0x20, 0, 0]], ['Setup', [0, 0x40, 0, 0]],
];
const isOwnData = (raw) => !!parseDt1(raw, OWN_MODEL, 4)?.ok;
const askBulk = (addr) => (ctx) => rq1(OWN_MODEL, dev(ctx), addr, 0);

const drop = (m) => PATCH_NAME.every((x, i) => m[5 + i] === x);
const systemMessages = (d, ctx) => GS.systemMessages(d, ctx).filter((m) => !drop(m));
/** Every whole send is taken as temporary: the manual says that all settings of this mode are lost when it is left. */
const objects = SC.def.objects.map((o) => {
  const out = { ...o, sendAll: { ...o.sendAll, memory: false } };
  if (o.key !== 'gsSystem') return out;
  delete out.nameField; delete out.setName; delete out.name;
  return { ...out, sendAll: { ...out.sendAll, build: systemMessages }, toSyx: (d, ctx) => systemMessages(d, ctx).flat() };
});

function simulate() {
  const gs = SC.simulate();
  const bulk = [dt1(OWN_MODEL, 0x10, [0, 0x10, 0, 0], [0, 0, 0, 0]), dt1(OWN_MODEL, 0x10, [0, 0x20, 0, 0], [0, 0, 0, 0])]; // not a unit's data: only something to record
  return {
    ...gs,
    handle(b) {
      if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [[0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x42, 0, 0x0c, 1, 0, 0, 0, 0, 0xf7]];
      if (b[0] === 0xf0 && b[1] === 0x41 && b[2] === 0x10 && b[3] === 0 && b[4] === 5) return b[5] === 0x11 ? bulk.map((m) => Array.from(m)) : null;
      return gs.handle(b);
    },
  };
}

const MIDI_PAGE = '[MIDI], then the page buttons';
const { probe, ident, ...base } = SC.def;
export default {
  ...base,
  fromDocs: true, objects, simulate,
  coverage: 'Edits every setting of the GM/GS sound module mode: 16 parts, both drum maps, reverb, chorus and master. Songs, user styles and setup are kept and sent back as they are. Not offered: editing songs and styles, whose data the manual does not describe. Built from Roland\'s manual; not checked on a PMA-5.',
  unitSetup: [
    { name: 'GM/GS sound module mode', value: 'On', where: `${MIDI_PAGE} to GM/GS Mode; [ENTER]`, need: 'every page of this editor.', required: true, more: 'The PMA-5 forgets the settings of this mode when you leave it with [EXIT]: keep them in the library.' },
    { name: 'Device-ID', value: '17', where: `${MIDI_PAGE} to Device-ID`, need: 'everything.', required: true, more: 'Another number works too: set the same device ID on the Connect page, counted from 0 (17 is 16).' },
    { name: 'Computer switch', value: 'MIDI', where: 'Next to the computer connector', need: 'the MIDI sockets.', when: 'with MIDI cables', more: 'The PMA-5 reads this switch at power on.' },
    { name: 'Song mode or Style mode', value: 'Basic screen', where: '[EXIT], several times', need: 'songs and styles, in both directions.' },
  ],
  // the reply to the inquiry: GM/GS mode, Normal mode
  identity: (raw) => { const r = Array.from(raw ?? []); return r[0] === 0xf0 && r[1] === 0x7e && r[3] === 6 && r[4] === 2 && r[5] === 0x41 && ['66,0,12,1', '5,1,0,0'].includes(r.slice(6, 10).join()); },
  minGap: 40,
  gapAfter: (b) => (b?.[0] === 0xf0 && b[1] === 0x41 && b[3] === 0 && b[4] === 5 ? 60 : 0), // between the packets of songs and styles
  recognise: (raw) => GS.carries(raw) || isOwnData(raw),
  isOwn: (raw) => GS.carries(raw) || isOwnData(raw),
  isRequest: (raw) => base.isRequest(raw) || (raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === 0 && raw[4] === 5 && raw[5] === 0x11),
  describe: (raw) => (raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === 0 && raw[4] === 5 ? `PMA-5 songs and styles${raw[5] === 0x11 ? ', request' : ''}` : GS.describe(raw)),
  libraryItems: (msgs) => {
    const own = msgs.filter(isOwnData);
    return [...GS.libraryItems(msgs.filter((m) => !isOwnData(m))), ...(own.length ? [{ key: 'bulk', label: 'Songs and styles (replace those of the unit)', name: '', msgs: own }] : [])];
  },
  fullDump: [
    { label: BULKS[0][0], entry: 'Songs and styles', group: 'Songs, user styles and setup (Song or Style mode)', optional: true, bytes: askBulk(BULKS[0][1]), accept: isOwnData, timeout: 6000, quiet: 3000, seconds: 60 },
    ...base.fullDump.map((s) => ({ ...s, entry: 'GM/GS settings', group: 'Settings of the GM/GS mode', optional: true })),
  ],
  requests: [
    ...BULKS.map(([label, addr]) => ({ label: `${label} (Song or Style mode)`, bytes: askBulk(addr) })),
    ...Array.from({ length: 20 }, (_, i) => ({ label: `Song ${i + 1} (Song or Style mode)`, bytes: askBulk([0, 0x11, 0, i]) })),
    ...base.requests,
  ],
};
