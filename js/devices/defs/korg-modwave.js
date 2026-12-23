// Korg modwave (and modwave mkII / module: one family, 65 01): the MIDI page, the Performance and Program editors,
// the Wavetables page. Research and plan: intdocs/MODWAVE_PLAN.md; device notes: docs/devices/korg-modwave.md.
//
// What MIDI carries (USB MIDI and DIN alike, korg-modwave-midi.js): the Performance Mod Knobs, Scale Select and
// Kaoss Physics CCs, program change 0-63 (the current Set List's slots), MIDI-CI reads (set list names, Mod Knob
// names and texts), universal identity / master volume / tuning. Performances, programs, wavetables and settings
// travel only over the modwave's USB network link (korg-modwave-link.js, through the desktop app or node serve.js)
// and as the Editor/Librarian's files (korg-modwave-files.js): the Performance and Program pages (korg-modwave-perf.js)
// edit those, every setting as the unit names and shows it (korg-modwave-params.js, generated from the unit).

import { toast } from '../../core/ui/dom.js';
import * as MIDI from './korg-modwave-midi.js';
import * as F from './korg-modwave-files.js';
import { soundObject, soundsOf, openSound } from './korg-modwave-perf.js';
import { modwaveWavetables } from './korg-modwave-wavetable.js';
import * as S from './korg-modwave-session.js';
import * as M from './korg-modwave-model.js';
import { headCategoryId, modwaveCategory } from './korg-modwave-categories.js';
import { liveOf, editorOf } from './korg-modwave-live.js';

// ------------------------------------------------------------------ the objects
const midi = MIDI.modwaveMidi({ key: 'setup', page: 'MIDI', label: 'MIDI' });
const PERF = soundObject('perf');
const PROG = soundObject('prog');
// Head Library patches keep the raw values of the settings a sound shows (patches.js paramsOf): a performance has
// ~15,500 settings for every type a slot could hold, of which a sound shows ~6,000
PERF.libraryParams = 'shown';
PROG.libraryParams = 'shown';
// Head Library categories from the unit's own (korg-modwave-categories.js: GetCategoryNames on OS 2.2.1)
const unitCategory = (d) => { try { return String(M.model(d).info.instrument_main_category?.[0] ?? ''); } catch { return ''; } };
for (const [obj, type] of [[PERF, 5], [PROG, 4]]) {
  obj.category = (d) => headCategoryId(unitCategory(d));
  obj.setCategory = (d, id) => {
    const m = M.model(d);
    m.info.instrument_main_category = [modwaveCategory(id, type), ...(m.info.instrument_main_category?.slice(1) ?? [])];
    M.commit(d, m);
    return d;
  };
}

// live editing over the USB link (korg-modwave-live.js): each change of the Performance page goes to the edit buffer,
// each change of the Program page to its layer A, at once; the pages follow the unit. Nothing goes as MIDI.
const liveFor = (g) => liveOf(g, { perf: PERF, prog: PROG }, S.linkOf(g));
for (const obj of [PERF, PROG]) {
  // a MIDI channels page copy (below) names the values it stands for: those go live, in one round
  obj.sendParam = (p, v, d, ctx) => { editorOf(ctx)?.modwaveLive?.param(obj.key, p.meta?.alias || p, d); return null; };
  obj.badge = (g) => {
    const L = liveFor(g);
    const b = L.badge(obj.key);
    return b ? { ...b, onclick: () => L.toggle() } : null;
  };
}
PERF.note = 'Edits a performance from a file or the USB link; Save writes an .mwperf. Over the USB link each change goes to the modwave\'s edit buffer at once (Live).';

// ------------------------------------------------------------------ the MIDI channels page
// Layers A and B each take notes on their own MIDI channel or on the Global MIDI Channel (checked on the unit
// 2026-12-21, tools/korg/modwave_live.mjs filters: layer B on channel 2 played only from channel 2, A only from 1;
// Enable Damper held B's voice). The page (views/multi.js) finds a part's values by section and label, and the two
// layers' share the Performance page's section and labels: so each layer's are given again as hidden copies in a
// section of their own (chA, chB: on no page, not kept in the Head Library), editing the same values; a copy's
// change goes live as the values it stands for (meta.alias, sendParam above).
const GLOBAL_CH = -2;
const CHANNELS = [[GLOBAL_CH, 'Global'], [-1, 'None'], ...Array.from({ length: 16 }, (_, k) => [k, String(k + 1)])];
function layerCopies(obj) {
  const byKey = new Map(obj.params.map((p) => [p.key, p]));
  return ['A', 'B'].flatMap((L, i) => {
    const sec = `ch${L}`;
    const of = (k) => { const p = byKey.get(`Tr.${i}.IT.Co.${k}`); if (!p) throw new Error(`modwave: no layer ${L} ${k}`); return p; };
    const base = { section: sec, group: `Layer ${L}`, hidden: true, gene: false, generator: false, unitPath: null, unitValue: null };
    // a value the sound does not hold (no layer track) is shown, not changed
    const copy = (short, q) => ({
      ...q, ...base, key: `${sec}.${short}`, meta: { alias: [q] },
      ...(q.dynamic ? { dynamic: (d, ctx) => { const v = q.dynamic(d, ctx); return v.hidden ? { ...v, hidden: false, readOnly: true } : v; } } : {}),
    });
    const ug = of('UGMC.Va');
    const mic = of('MIC.Va');
    const name = byKey.get(`L${L}.Na`);
    return [
      copy('on', of('ET2.Va')),
      {
        ...base, key: `${sec}.program`, label: 'Program', readOnly: true, options: [[0, '']],
        get: () => 0, set: (d) => d,
        dynamic: (d) => ({ options: [[0, String(name?.get(d) ?? '').trim() || '(no name)']] }),
        help: `The program layer ${L} plays: chosen and edited on the Performance page.`, meta: { alias: [] },
      },
      {
        ...base, key: `${sec}.channel`, label: 'MIDI Channel', options: CHANNELS, min: GLOBAL_CH, max: 15,
        get: (d) => (ug.get(d) ? GLOBAL_CH : mic.get(d)),
        set: (d, v) => {
          if (v === GLOBAL_CH) { if (!ug.get(d)) ug.set(d, 1); return d; }
          if (ug.get(d)) ug.set(d, 0);
          if (mic.get(d) !== v) mic.set(d, v);
          return d;
        },
        help: `The MIDI channel layer ${L} takes notes on: Global is the modwave's Global MIDI Channel (Use Global MIDI Channel On); None, no channel.`,
        meta: { alias: [ug, mic] },
      },
      copy('bottom', of('KZ.Ra3.Mi.Va')),
      copy('top', of('KZ.Ra3.Ma2.Va')),
      copy('damper', of('EMD.Va')),
      copy('other', of('EMOC.Va')),
    ];
  });
}
PERF.params.push(...layerCopies(PERF));
PERF.multi = {
  page: 'MIDI channels', label: 'Layers', count: 2,
  section: (i) => `ch${'AB'[i]}`,
  partLabel: (i) => `Layer ${'AB'[i]}`,
  columns: [
    { label: 'On', params: ['Enable'], role: 'on' },
    { label: 'Program', params: ['Program'], role: 'patch' },
    { label: 'MIDI channel', params: ['MIDI Channel'], role: 'channel' },
    { label: 'Keys', params: ['Bottom Key', 'Top Key'] },
    { label: 'Damper', params: ['Enable Damper'] },
    { label: 'Other controllers', params: ['Enable Other Controllers'] },
  ],
  note: 'Global: the layer takes the modwave\'s Global MIDI Channel. Over the USB link each change goes to the edit buffer (Live).',
};
PROG.note = 'Edits one layer\'s program from an .mwprog; Save writes the file. Over the USB link each change goes to layer A of the performance in use at once (Live).';

// the USB link page and the writes it shares with the pages and the Branch Library (loaded when first used)
const linkUi = () => import('./korg-modwave-link-ui.js');
const overLink = () => S.bridgeKnown();
const linkAction = (label, title, run) => ({ label, title, available: overLink, run: async (api) => {
  try { await run(api); } catch (e) { api.g.error ? api.g.error(e, label) : toast(e.message, 'warn', 6000); }
} });
/** Send to edit buffer on a live page: through the live session (no writes session, no backup of the library). */
async function sendLive(g, kind) {
  const L = g.modwaveLive;
  if (!L?.live(kind)) return false;
  const r = await L.sendWhole(kind);
  if (!r) return false;
  toast(kind === 'perf' ? `Sent to the edit buffer${r.equal === false ? '; the modwave read it back with differences (it sets some values itself)' : ''}; nothing stored.`
    : `The program is layer A of the performance in use${r.equal === false ? ' (read back with differences)' : ''}; nothing stored.`, 'good', 4000);
  return true;
}
PERF.actions = [
  ...PERF.actions,
  linkAction('Get edit buffer', 'The modwave\'s current performance with its unsaved edits, over the USB link', async (api) => {
    api.g.setBusy?.(1, 'Reading the modwave edit buffer');
    try {
      const e = await S.editBuffer(api.g);
      api.g.setObjectData('perf', e.data);
      toast(`${e.name} (edit buffer) is in the Performance page.`, 'good', 4000);
    } finally { api.g.setBusy?.(0); }
  }),
  linkAction('Send to edit buffer', 'This performance into the modwave\'s edit buffer over the USB link: heard at once, nothing stored (a backup is read before the first write)',
    async (api) => { if (!(await sendLive(api.g, 'perf'))) await S.sendEditBuffer(api.g, api.data); }),
  linkAction('Store on the modwave', 'This performance as a new performance on the modwave over the USB link (a backup is read before the first write)',
    (api) => S.storeSound(api.g, api.data)),
  linkAction('Write over a performance...', 'This performance over one of the user performances on the modwave (names what it replaces first; factory ones are not offered; a backup is read before writing)',
    async (api) => (await linkUi()).writeOver(api.g, api.data)),
];
PROG.actions = [
  ...PROG.actions,
  linkAction('Send to edit buffer', 'This program as layer A of the modwave\'s performance in use, over the USB link: heard at once, nothing stored (a backup is read before the first write)',
    async (api) => { if (!(await sendLive(api.g, 'prog'))) await (await linkUi()).sendProgramToBuffer(api.g, api.data); }),
  linkAction('Store on the modwave', 'This program as a new program on the modwave over the USB link (a backup is read before the first write)',
    (api) => S.storeSound(api.g, api.data)),
  linkAction('Write over a program...', 'This program over one of the user programs on the modwave (names what it replaces first; factory ones are not offered; a backup is read before writing)',
    async (api) => (await linkUi()).writeOver(api.g, api.data)),
];
// the Generator page: Play (and the morpher as it moves) sends a result into the edit buffer over the USB link (a
// program as layer A of the performance in use), quietly and without storing; the first write reads the backup
const NO_LINK_PLAY = 'Play needs the USB link (the desktop app or "node serve.js"). Keep opens a result in the page.';
const play = async (g, d) => {
  if (!S.bridgeKnown()) {
    if (!g.modwavePlayWarned) { g.modwavePlayWarned = true; toast(NO_LINK_PLAY, 'warn', 6000); }
    return undefined;
  }
  // live: through the live session (the pages keep their sounds and stop following until their next change)
  if (g.modwaveLive?.open) return g.modwaveLive.play(d);
  return (await linkUi()).playOverLink(g, d);
};
PERF.generator = { ...PERF.generator, play, note: 'Play sends a result into the modwave\'s edit buffer over the USB link (nothing stored); Keep opens one in the page.' };
PROG.generator = { ...PROG.generator, play, note: 'Play sends a result as layer A of the modwave\'s performance in use over the USB link (nothing stored); Keep opens one in the page.' };

// ------------------------------------------------------------------ files (Branch Library entries)
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** What a modwave file holds, in words: "3 performances, 1 wavetable". */
function contentsOf(bytes) {
  const items = F.itemsOf(bytes);
  if (!items.length) return null;
  const n = new Map();
  for (const x of items) n.set(x.sound?.label || x.type, (n.get(x.sound?.label || x.type) || 0) + 1);
  return { items, text: [...n].map(([k, c]) => plural(c, k.toLowerCase())).join(', ') };
}
function identify(kinds) {
  return (bytes, fileName = '') => {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const f = F.readFile(b);
    const c = contentsOf(b);
    if (!f && !c) return null;
    if (f && kinds && !kinds.includes(f.kind)) return null;
    const one = c?.items.length === 1 ? F.infoOf(c.items[0].info)?.name?.trim() : '';
    return { name: String(fileName).replace(/\.(mw\w+|korgscale)$/i, '') || one || 'modwave file', notes: c?.text || (f?.kind === 'Backup' ? 'settings only' : 'empty') };
  };
}
const openAction = (kind) => ({
  label: kind === 'perf' ? 'Open a performance...' : 'Open a program...',
  title: `One of its ${kind === 'perf' ? 'performances' : 'programs'} into the ${kind === 'perf' ? 'Performance' : 'Program'} page`,
  run: (api, e) => openSound(api.g, kind, e.bytes, e.name),
});
const HEAD_ACTION = { label: 'Add to Head Library...', title: 'Its performances and programs as Head Library patches: a sub-library each, or all in one',
  run: async (api, e) => (await linkUi()).entryToHeadLibrary(api, e) };
const SEND_ACTION = { label: 'Send to the modwave...', title: 'Its sounds onto the modwave over the USB link, as chosen: new ones, copies or replacing the user\'s (names what it replaces first; a backup is read before writing)',
  available: overLink, run: async (api, e) => (await linkUi()).sendFile(api.g, e) };
const SOUND_ACTIONS = [openAction('perf'), openAction('prog'), HEAD_ACTION, SEND_ACTION];
/** The performances and programs of a file as Head Library patches. */
const filePatches = (bytes) => soundsOf(bytes).map((x, i) => ({ object: x.object, name: x.name, data: x.data, slot: String(i + 1).padStart(3, '0'), tags: [x.category].filter(Boolean) }));
const OTHER_EXTS = F.FILE_EXTS.filter((x) => !['.mwperf', '.mwprog', '.mwbundle', '.mwsetlist', '.mwbackup'].includes(x));
const FILES = [
  { kind: 'mwbackup', label: 'modwave backup', accept: '.mwbackup', ext: '.mwbackup', identify: identify(['Backup']), actions: SOUND_ACTIONS, patches: filePatches },
  { kind: 'mwbundle', label: 'modwave bundle', accept: '.mwbundle,.mwsetlist', ext: '.mwbundle', identify: identify(null), actions: SOUND_ACTIONS, patches: filePatches },
  { kind: 'mwsound', label: 'modwave sound', accept: '.mwperf,.mwprog', ext: '.mwperf', identify: identify(['SingleItem']), actions: SOUND_ACTIONS, patches: filePatches },
  // wavetables, Kaoss Physics, motion sequences and lanes, effects, scales: kept as they are (the Wavetables page
  // opens .mwwavetable files); they go to the unit as they are
  { kind: 'mwfile', label: 'modwave preset', accept: OTHER_EXTS.join(','), ext: '.mwbundle', identify: identify(['SingleItem']), actions: [SEND_ACTION] },
];
/** Head Library import: the performances and programs of any modwave file. */
function readFile(name, bytes) {
  const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  if (!/\.(mwperf|mwprog|mwbundle|mwbackup|mwsetlist)$/i.test(String(name?.name ?? name ?? '')) && !F.isKorg(b)) return null;
  let list = [];
  try { list = soundsOf(b); } catch { return null; }
  if (!list.length) return null;
  return list.map((x) => ({ object: x.object, data: x.data, label: x.object === 'perf' ? 'Performance' : 'Program', name: x.name }));
}

// ------------------------------------------------------------------ the USB link
// The editor looks for a bridge as it opens (nothing is asked of the unit); the pages redraw once it answers
function probeLink(g) {
  S.linkOf(g).probe().then((yes) => { if (yes && !g.destroyed) g.emit('refresh'); }).catch(() => {});
}

export default {
  simulate: MIDI.simulate,
  unitSetup: [
    { name: 'USB Network', value: 'RNDIS or NCM', where: 'UTILITY twice, then SHIFT + > to MIDI & USB', need: 'the USB link page.', more: 'If the link finds no modwave, try the other one. Switch the modwave off and on after a change.' },
  ],
  coverage: 'Edits the modwave over MIDI: the Performance Mod Knobs (named and shown as on the unit, read through MIDI-CI and followed), the Kaoss Physics pad, Scale Select, the current Set List\'s 64 slots (number + name lists, program change), master volume and tuning. The whole Performance (two layers and their Programs: wavetable oscillators A/B with the unit\'s wavetable lists, morph, sub oscillator, the 34 filter types, amp, pitch and voice assign, the 24 voice modulators and processors, the Motion Sequence lanes and steps, arpeggiator, effects with each type\'s settings, every modulation routing; layer zones, Kaoss Physics, Vector EG, master EQ, reverb and outputs) and single Programs are edited from the files the modwave Editor/Librarian saves (.mwperf, .mwprog, bundles, backups), every value as the unit names and shows it, byte for byte where nothing changed; or over the modwave\'s USB link (desktop app or node serve.js): the library of every kind (Get, Head Library, export), the edit buffer and the Generator\'s Play, storing, replacing, renaming and deleting user sounds, Editor/Librarian files onto the unit, set lists slot by slot, wavetables to and from the unit, and a complete .mwbackup into the Branch Library.',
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
  deviceIds: ['korg-modwave'],
  recognise: () => false, // no SysEx holds a modwave sound; the Head Library takes its files through readFile
  readFile,
  connectTasks: [midi.connectTask],
  restore: (g) => { liveFor(g); probeLink(g); },
  completeDump: S.backupAll,
  completeDumpTitle: 'Every performance, program, wavetable, preset, scale and set list and the settings over the USB link, into the Branch Library as an .mwbackup (needs the desktop app or node serve.js)',
  files: FILES,
  wavetables: modwaveWavetables({ read: S.readWavetable, send: S.sendWavetable, slots: S.wavetableSlots }),
  objects: [midi.object, PERF, PROG, MIDI.globalObject()],
  // the USB link: the library of every kind, set lists, settings, and the writes (korg-modwave-link-ui.js)
  pages: [{ key: 'link', label: 'USB link', icon: '⇄', view: (root, g) => {
    let v = null;
    let gone = false;
    linkUi().then((m) => { if (!gone) v = m.linkPage(root, g); }).catch((err) => g.error(err, 'USB link page'));
    return { destroy: () => { gone = true; v?.destroy?.(); } };
  } }],
};

export const _test = { readFile, identify, filePatches, FILES, midi };
