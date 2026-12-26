// Korg multi/poly and multi/poly module (one firmware, OS 1.1.2): the MIDI page, the Performance and Program editors,
// the wavetables, the USB link page. Device notes: docs/devices/korg-multipoly.md.
//
// The multi/poly shares its platform with the modwave, and the editor's engine with the modwave's (korg-cp-*.js). MIDI
// carries the Mod Knobs, Scale Select, Kaoss Physics, program change and MIDI-CI reads (korg-multipoly-midi.js). Whole
// performances and programs are in files (korg-multipoly-files.js) and are read over the USB network link
// (korg-cp-link.js), which only reads: the bridge takes no write for a multi/poly until a unit was checked.
// Built from the firmware; no unit was asked.

import { toast } from '../../core/ui/dom.js';
import { MIDI } from './korg-multipoly-midi.js';
import * as F from './korg-multipoly-files.js';
import * as PB from './korg-modwave-pb.js';
import { M, LAYERS } from './korg-multipoly-model.js';
import { soundObject, soundsOf, openSound, dataOfItem, setScaleNames, setMultisampleNames, setWavetableNames } from './korg-multipoly-perf.js';
import { headCategoryId, multipolyCategory, setCategoryNames } from './korg-multipoly-categories.js';
import { layerChannels, soundFiles } from './korg-cp-def.js';
import { createLink } from './korg-cp-link.js';
import { modwaveWavetables } from './korg-modwave-wavetable.js';

// ------------------------------------------------------------------ the objects
const midi = MIDI.midiPage({ key: 'setup', page: 'MIDI', label: 'MIDI' });
const PERF = soundObject('perf');
const PROG = soundObject('prog');
const unitCategory = (d) => { try { return String(M.model(d).info.instrument_main_category?.[0] ?? ''); } catch { return ''; } };
for (const [obj, type] of [[PERF, 5], [PROG, 4]]) {
  obj.libraryParams = 'shown'; // the Head Library keeps the settings a sound shows, not those of every type a slot could hold
  obj.category = (d) => headCategoryId(unitCategory(d));
  obj.setCategory = (d, id) => {
    const m = M.model(d);
    m.info.instrument_main_category = [multipolyCategory(id, type), ...(m.info.instrument_main_category?.slice(1) ?? [])];
    M.commit(d, m);
    return d;
  };
}
layerChannels(PERF, { unit: 'multi/poly', layers: LAYERS, note: 'Global: the layer takes the multi/poly\'s Global Channel.' });

// ------------------------------------------------------------------ the USB link (reads only)
const LINK = createLink({
  unit: 'multi/poly', profile: 'multipoly', slot: 'multipolyLink', files: F, types: F.SOUND_TYPES, sections: F.BACKUP_SECTIONS,
  kinds: { backup: 'mpbackup', bundle: 'mpbundle', sound: 'mpsound', file: 'mpfile' }, pb: PB, model: M,
  sounds: { dataOfItem, setScaleNames, setMultisampleNames, setWavetableNames }, setCategoryNames,
});
PERF.actions = [
  ...PERF.actions,
  { label: 'Get edit buffer', title: 'The multi/poly\'s current performance with its unsaved edits, over the USB link', available: LINK.bridgeKnown,
    run: async (api) => { try { await LINK.getEditBuffer(api.g); } catch (e) { api.g.error ? api.g.error(e, 'Get edit buffer') : toast(e.message, 'warn', 6000); } } },
];

// ------------------------------------------------------------------ files (Branch Library entries)
const { identify, filePatches, readFile } = soundFiles({ unit: 'multi/poly', files: F, soundsOf,
  exts: /\.(mp\w+|korgscale)$/i, own: /\.(mpperf|mpprog|mpbundle|mpbackup|mpsetlist)$/i });
const openAction = (kind) => ({
  label: kind === 'perf' ? 'Open a performance...' : 'Open a program...',
  title: `One of its ${kind === 'perf' ? 'performances' : 'programs'} into the ${kind === 'perf' ? 'Performance' : 'Program'} page`,
  run: (api, e) => openSound(api.g, kind, e.bytes, e.name),
});
const SOUND_ACTIONS = [openAction('perf'), openAction('prog')];
const SOUND_FILES = ['.mpperf', '.mpprog', '.mpbundle', '.mpsetlist', '.mpbackup'];
const FILES = [
  { kind: 'mpbackup', label: 'multi/poly backup', accept: '.mpbackup', ext: '.mpbackup', identify: identify(['Backup']), actions: SOUND_ACTIONS, patches: filePatches },
  { kind: 'mpbundle', label: 'multi/poly bundle', accept: '.mpbundle,.mpsetlist', ext: '.mpbundle', identify: identify(null), actions: SOUND_ACTIONS, patches: filePatches },
  { kind: 'mpsound', label: 'multi/poly sound', accept: '.mpperf,.mpprog', ext: '.mpperf', identify: identify(['SingleItem']), actions: SOUND_ACTIONS, patches: filePatches },
  // Kaoss Physics, motion sequences, lanes, effects, scales: kept as they are (the Wavetables page opens .mpwavetable files)
  { kind: 'mpfile', label: 'multi/poly preset', accept: F.FILE_EXTS.filter((x) => !SOUND_FILES.includes(x)).join(','), ext: '.mpbundle', identify: identify(['SingleItem']), actions: [] },
];

export default {
  simulate: MIDI.simulate,
  unitSetup: [
    { name: 'USB Network', value: 'RNDIS or NCM', where: 'UTILITY, then MIDI & USB', need: 'the USB link page.', more: 'If the link finds no multi/poly, try the other one. Switch the multi/poly off and on after a change.' },
  ],
  coverage: 'Over MIDI: the performance\'s Mod Knobs, Kaoss Physics, Scale Select, the Set List\'s 64 slots, master volume and tuning. Whole Performances and Programs: from files, or read over the USB link (desktop app or node serve.js). Not on hardware.',
  sysex: { manufacturer: [0x42], deviceIdDefault: 0 },
  identity: MIDI.IDENTITY,
  describeIdentity: MIDI.describeIdentity,
  ports: MIDI.PORTS,
  minGap: 2,
  link: MIDI.link,
  linkNeeds: MIDI.LINK_NEEDS,
  describe: MIDI.describe,
  isOwn: MIDI.isOwn,
  isRequest: MIDI.isRequest,
  deviceIds: ['korg-multipoly'],
  recognise: () => false, // no SysEx holds a multi/poly sound; the Head Library takes its files through readFile
  readFile,
  connectTasks: [midi.connectTask],
  // whether there is a bridge (nothing is asked of the unit); the pages redraw once it answers
  restore: (g) => { LINK.linkOf(g).probe().then((yes) => { if (yes && !g.destroyed) g.emit('refresh'); }).catch(() => {}); },
  completeDump: LINK.backupAll,
  completeDumpTitle: 'Every stored sound, wavetable, set list and the settings over the USB link, into the Branch Library (needs the desktop app or node serve.js)',
  files: FILES,
  // read only: from the unit over the USB link, and files
  wavetables: modwaveWavetables({ read: LINK.readWavetable, slots: LINK.wavetableSlots, unit: 'multi/poly', file: { product: 'multipoly', version: '1.1.2' },
    exts: { one: '.mpwavetable', bundle: '.mpbundle', backup: '.mpbackup' } }),
  objects: [midi.object, PERF, PROG, MIDI.globalObject()],
  pages: [{ key: 'link', label: 'USB link', icon: '⇄', view: LINK.linkPage }],
};

export const _test = { readFile, identify, filePatches, FILES, midi, LINK };
