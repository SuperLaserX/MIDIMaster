// Clavia Nord Modular G2, G2X and G2 Engine (2004, OS 1.62; one OS for all). Live editing over the unit's own USB interface,
// whole patches and performances over MIDI, files without either.
// Format: clavia-g2-format.js; USB messages: -protocol.js; SysEx: -sysex.js; the open unit: -unit.js; pages: -page.js;
// evidence and hand-over: docs/devices/clavia-nord-modular-g2.md.
import * as F from './clavia-g2-format.js';
import * as D from './clavia-g2-data.js';
import * as S from './clavia-g2-sysex.js';
import { SETTINGS } from './clavia-g2-modules.js';
import { Unit, unitFor, placeName, BANKS, PLACES } from './clavia-g2-unit.js';
import { linkAvailable } from './clavia-g2-link.js';
import { patchPage, knobsPage, linkPage, openInto, saveFile, savePerf, storeDialog, askPlace } from './clavia-g2-page.js';
import { FILES, readFile, completeDump, patchItem, perfItem } from './clavia-g2-library.js';
import { CATEGORIES, VARIATIONS, MORPH_NAMES, settingText } from './clavia-g2-kit.js';
import { toCommon, fromCommon } from './clavia-g2-translate.js';
import { simulator } from './clavia-g2-sim.js';
import { noteName } from '../../core/music.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), onOff = [[0, 'Off'], [1, 'On']], { SLOTS } = F, NAME_HELP = 'Up to 16 characters: letters, digits and signs, no accents.';
const state = {}, open = (g) => { state.unit = Unit.of(g); return state.unit; }, live = () => !!state.unit?.live, later = (fn) => { setTimeout(fn, 0); return null; };
const liveLink = (key) => (g) => { const u = Unit.of(g); return u.live ? { step: (_from, to) => { if (key === 'patch') u.fromEditor(to); else if (key === 'perf') u.perfFromEditor(to); else u.saveSettings(to); return 'params'; } } : null; };
const name = (key, at = 0) => ({ length: 16, get: (d) => D.nameOf(d, at), set: (d, t) => D.withName(d, t, at), help: NAME_HELP, send: (d, ctx) => { unitFor(ctx)?.[key](d); return null; } });
/** The open unit sends by itself; without one the messages for the MIDI ports. */
const whole = (ctx, what, run, msgs) => { const u = unitFor(ctx); return u?.live ? later(() => run(u).catch((e) => u.report(e, what))) : msgs(); };

// ---- a patch: what its settings page shows; modules and cables are on the Patch page
const label = (g, n) => (g ? SETTINGS[g].params[n][0] : n < 8 ? MORPH_NAMES[n] : `${MORPH_NAMES[n - 8]} played by`);
const settingParams = SETTINGS.flatMap((s, g) => s.params.map(([, max], n) => {
  const words = max < 24, p = { key: `s${g}_${n}`, label: g === 4 && n === 0 ? 'Vibrato from' : label(g, n), group: g ? (g === 6 ? 'Keyboard' : s.name) : n < 8 ? 'Morphs' : 'Morphs played by', offset: D.settingPlace(g, n) };
  return max === 1 && ['Off', 'Muted'].includes(settingText(g, n, 0)) ? { ...p, options: [[0, settingText(g, n, 0)], [1, settingText(g, n, 1)]] } : words ? { ...p, options: range(max + 1).map((v) => [v, settingText(g, n, v)]) } : { ...p, min: 0, max, format: (v) => settingText(g, n, v) };
}));
const patch = {
  key: 'patch', page: 'Patch settings', icon: '◆', label: 'Patch', init: () => D.packPatch(F.emptyPatch('Init')), cols: 3,
  params: [
    { key: 'mono', label: 'Voice mode', group: 'Voices', offset: D.FRONT.mono, options: [[0, 'Poly'], [1, 'Mono'], [2, 'Legato']] }, { key: 'voices', label: 'Number of voices', group: 'Voices', offset: D.FRONT.voices, min: 1, max: 32, help: 'For Poly. The unit gives as many as the size of the patch allows.' },
    { key: 'category', label: 'Category', group: 'Voices', offset: D.FRONT.category, options: CATEGORIES.map((l, i) => [i, l]) }, ...settingParams,
  ],
  layout: ['Voices', 'Volume', 'Glide', 'Bend', 'Vibrato', 'Arpeggiator', 'Keyboard', 'Morphs', 'Morphs played by'].map((group) => ({ group })),
  name: (d) => D.nameOf(d), nameField: name('fromEditor'),
  target: { label: 'Slot', title: 'The slot the pages show', options: () => SLOTS.map((l, i) => [i, l]), value: () => state.unit?.at ?? 0, set: (v) => { state.unit?.choose(Number(v)).catch((e) => state.unit.report(e, 'Reading the slot')); } },
  get notLive() { return !live(); }, liveLink: liveLink('patch'),
  fetch: async ({ g }) => { const u = open(g); return D.packPatch(await u.read()); }, autoLoad: false, fetchOnOpen: false, decode: (d) => d,
  sendParam: (_p, _v, d, ctx) => { unitFor(ctx)?.fromEditor(d); return null; },
  sendAll: { label: 'Send to the slot', memory: false, build: (d, ctx) => { const i = unitFor(ctx)?.at ?? 0; return whole(ctx, 'Sending the patch', (u) => u.load(D.unpackPatch(d)), () => S.patchDump(D.unpackPatch(d), i)); } },
  toSyx: (d) => S.patchDump(D.unpackPatch(d)), fromSyx: (msgs) => { const x = S.undump(msgs).find((i) => i.patch); return x ? D.packPatch(x.patch) : null; },
  note: `The settings of the variation shown (${VARIATIONS[0]}-${VARIATIONS.at(-1)}: Patch page), where the modules and cables are too.`,
  actions: [
    { label: 'Open…', title: 'Open a .pch2, .prf2 or .syx file', run: ({ g }) => openInto(open(g)) }, { label: 'Save…', title: 'Save as a .pch2 file', run: ({ data }) => saveFile(D.unpackPatch(data)) },
    { label: 'Store…', title: 'Keep the patch in one of the memories of the unit', needs: 'link', sends: false, run: ({ g }) => storeDialog(open(g)) },
  ],
  slots: {
    label: 'Patches', banks: range(BANKS.patch).map((b) => [b, `Bank ${b + 1}`]), count: PLACES, slotLabel: placeName, needs: 'link', recallNeeds: 'link', storeNeeds: 'link', name: (d) => D.nameOf(d),
    scanBank: ({ g }, b, onName, stop) => Unit.of(g).names('patch', b, onName, stop),
    fetch: async ({ g }, b, i) => { const x = await Unit.of(g).stored('patch', b, i); if (!x) throw new Error(`${placeName(b, i)} is empty.`); return D.packPatch(x.patch); },
    store: (b, i, ctx, d) => { const u = unitFor(ctx); if (u) state.stored = u.keep('patch', { patch: D.unpackPatch(d) }, b, i).then(() => true); state.stored?.catch(() => {}); return []; }, stored: async () => state.stored,
    play: async ({ g }, b, i) => { await Unit.of(g).recall(b, i); }, note: () => 'Play loads a patch into the slot shown.', scannable: (b, ctx) => !!unitFor(ctx)?.live, noteLink: (ctx) => (unitFor(ctx)?.live ? null : { text: 'Names and memories need the USB link.', label: 'USB link page', page: 'link' }),
  },
  toCommon, fromCommon,
};

// ---- a performance: four slots with their patches, the clock and the global knobs
const P = D.PERF, slotParam = (i) => (key, text, more) => ({ key: `${key}${i}`, label: text, group: `Slot ${SLOTS[i]}`, section: `slot${i}`, offset: D.slotPlace(i, key), ...more });
const perf = {
  key: 'perf', page: 'Performance', icon: '▦', label: 'Performance', init: () => D.packPerf(F.emptyPerf('Init'), SLOTS.map(() => F.emptyPatch('Init'))), cols: 3,
  sections: [{ key: 'common', label: 'Performance' }, ...SLOTS.map((l, i) => ({ key: `slot${i}`, label: `Slot ${l}` }))],
  params: [
    { key: 'tempo', label: 'Tempo', group: 'Clock', section: 'common', offset: P.tempo, min: 30, max: 240, unit: ' BPM' }, { key: 'run', label: 'Clock', group: 'Clock', section: 'common', offset: P.run, options: [[0, 'Stopped'], [1, 'Running']] },
    { key: 'focus', label: 'Slot in focus', group: 'Panel', section: 'common', offset: P.focus, options: SLOTS.map((l, i) => [i, l]), help: 'The slot that the knobs and buttons of the unit work on.' },
    { key: 'global', label: 'Knobs', group: 'Panel', section: 'common', offset: P.global, options: [[0, 'Patch pages'], [1, 'Global pages']] }, { key: 'zones', label: 'Keyboard ranges', group: 'Panel', section: 'common', offset: P.zones, options: onOff, help: 'On: each slot plays only between its lowest and highest note.' },
    ...range(4).flatMap((i) => { const p = slotParam(i); return [p('on', 'Slot', { options: onOff }), p('keyboard', 'Keyboard', { options: onOff, help: 'The keyboard plays this slot.' }), p('hold', 'Hold', { options: onOff }), p('low', 'Lowest note', { min: 0, max: 127, format: noteName }), p('high', 'Highest note', { min: 0, max: 127, format: noteName })]; }),
  ],
  name: (d) => D.nameOf(d), nameField: name('perfFromEditor'), get notLive() { return !live(); }, liveLink: liveLink('perf'),
  fetch: async ({ g }) => open(g).wholePerf(), fetchOnOpen: false, decode: (d) => d, sendParam: (_p, _v, d, ctx) => { unitFor(ctx)?.perfFromEditor(d); return null; },
  sendAll: { label: 'Send', title: 'The performance with its four patches into the slots', question: () => 'Replace the patches in all four slots?', build: (d, ctx) => whole(ctx, 'Sending the performance', (u) => { u.takePerf(D.unpackPerf(d)); return u.sendPerf(); }, () => { const x = D.unpackPerf(d); return S.perfDump(x.perf, x.patches); }) },
  toSyx: (d) => { const x = D.unpackPerf(d); return S.perfDump(x.perf, x.patches); }, fromSyx: (msgs) => { const x = S.undump(msgs).find((i) => i.perf); return x ? D.packPerf(x.perf, x.patches) : null; },
  note: 'What the four slots do together. Their patches are on the Patch page.',
  actions: [
    { label: 'Open…', title: 'Open a .prf2 file', run: ({ g }) => openInto(open(g)) }, { label: 'Save…', title: 'Save as a .prf2 file with its four patches', run: ({ data }) => { const x = D.unpackPerf(data); savePerf(x.perf, x.patches); } },
    { label: 'Load…', title: 'Load a stored performance into the slots', needs: 'link', sends: false, run: async ({ g }) => { const u = open(g), to = await askPlace(u, 'perf', 'Load a performance', 'Load'); if (to) await u.recallPerf(to.bank, to.place); } },
    { label: 'Store…', title: 'Keep the performance in one of the memories of the unit', needs: 'link', sends: false, run: ({ g }) => storeDialog(open(g), 'perf') },
  ],
  slots: {
    label: 'Performances', banks: range(BANKS.perf).map((b) => [b, `Bank ${b + 1}`]), count: PLACES, slotLabel: placeName, needs: 'link', recallNeeds: 'link', storeNeeds: 'link', name: (d) => D.nameOf(d),
    scanBank: ({ g }, b, onName, stop) => Unit.of(g).names('perf', b, onName, stop),
    fetch: async ({ g }, b, i) => { const x = await Unit.of(g).stored('perf', b, i); if (!x) throw new Error(`${placeName(b, i)} is empty.`); return D.packPerf(x.perf, x.patches); },
    store: (b, i, ctx, d) => { const u = unitFor(ctx); if (u) state.stored = u.keep('perf', D.unpackPerf(d), b, i).then(() => true); state.stored?.catch(() => {}); return []; }, stored: async () => state.stored,
    play: async ({ g }, b, i) => { await Unit.of(g).recallPerf(b, i); }, note: () => 'Play loads a performance into the four slots.', scannable: (b, ctx) => !!unitFor(ctx)?.live, noteLink: (ctx) => (unitFor(ctx)?.live ? null : { text: 'Names and memories need the USB link.', label: 'USB link page', page: 'link' }),
  },
  toCommon: (d) => { const { perf: q, patches } = D.unpackPerf(d), i = Math.max(0, q.slots.findIndex((s) => s.on)); return { ...toCommon(D.packPatch(patches[i])), name: q.name }; },
  fromCommon: (c, base) => { const x = D.unpackPerf(base), r = fromCommon(c, D.packPatch(x.patches[0])), p = D.unpackPatch(r.data); x.patches[0] = p; x.perf.name = p.name; Object.assign(x.perf.slots[0], { on: 1, keyboard: 1, name: p.name }); return { data: D.packPerf(x.perf, x.patches), report: r.report }; },
};

// ---- the settings of the unit (its System menu)
const A = D.AT, bits = (at, mask) => ({ get: (d) => (d[at] & mask ? 1 : 0), set: (d, v) => { d[at] = v ? d[at] | mask : d[at] & ~mask; } }), signed = (at) => ({ get: (d) => (d[at] << 24) >> 24, set: (d, v) => { d[at] = v & 255; } });
const set = (key, text, group, offset, more) => ({ key, label: text, group, offset, ...more }), channels = [...range(16).map((c) => [c, String(c + 1)]), [16, 'Off']], ways = [[0, 'Off'], [1, 'Send'], [2, 'Receive'], [3, 'Send and receive']];
const plus = (v, unit) => `${v > 0 ? '+' : ''}${v} ${unit}`;
const settings = {
  key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: D.SETTINGS_SIZE, cols: 3, mainlib: false, needs: 'link', init: D.initSettings,
  params: [
    set('mode', 'Mode', 'Memory', A.mode, { ...bits(A.mode, 128), options: [[0, 'Patch'], [1, 'Performance']], help: 'Performance: the four slots load and store together.' }), set('protect', 'Memory Protect', 'Memory', A.protect, { ...bits(A.protect, 128), options: onOff }),
    ...SLOTS.map((l, i) => set(`channel${i}`, `Slot ${l}`, 'MIDI channels', A.channel + i, { options: channels })), set('global', 'Global', 'MIDI channels', A.global, { options: channels, help: 'Plays the slot in focus.' }), set('id', 'SysEx ID', 'MIDI', A.id, { options: [...range(16).map((v) => [v, String(v + 1)]), [16, 'All']] }),
    set('program', 'Program change', 'MIDI', A.program, { options: ways }), set('controllers', 'Controllers', 'MIDI', A.controllers, { options: ways }), set('clockIn', 'Receive clock', 'MIDI', A.clock, { ...bits(A.clock, 32), options: onOff }), set('clockOut', 'Send clock', 'MIDI', A.clock, { ...bits(A.clock, 64), options: onOff }), set('arp', 'Send arpeggiator', 'MIDI', A.clock, { ...bits(A.clock, 128), options: onOff, readOnly: true, help: 'Shows what the unit has. Only its System menu can switch it on, and the unit switches it off when any setting comes from here.' }),
    set('local', 'Local', 'Keyboard', A.local, { ...bits(A.local, 128), options: onOff, help: 'Off: the keyboard sends only to MIDI.' }), set('shiftOn', 'Global octave shift', 'Keyboard', A.shiftOn, { ...bits(A.shiftOn, 128), options: onOff }), set('shift', 'Octave shift', 'Keyboard', A.shift, { ...signed(A.shift), min: -2, max: 2, format: (v) => plus(v, 'oct') }),
    set('semis', 'Tune, semitones', 'Tuning', A.semis, { ...signed(A.semis), min: -6, max: 6, format: (v) => plus(v, 'semitones') }), set('cents', 'Tune, cents', 'Tuning', A.cents, { ...signed(A.cents), min: -100, max: 100, format: (v) => plus(v, 'cents') }),
    set('gain', 'Control pedal gain', 'Pedals', A.gain, { min: 0, max: 32, format: (v) => `x${(1 + v / 64).toFixed(2)}` }), set('pedal', 'Sustain pedal', 'Pedals', A.pedal, { ...bits(A.pedal, 128), options: [[0, 'Open'], [1, 'Closed']], help: 'The rest position of the pedal\'s switch.' }),
  ],
  name: (d) => D.nameOf(d), nameField: { ...name('saveSettings'), label: 'Name of the unit' }, get notLive() { return !live(); }, liveLink: liveLink('settings'),
  fetch: ({ g }) => open(g).settings(), fetchOnOpen: false, sendParam: (p, v, d, ctx) => { const u = unitFor(ctx); if (u?.live) { if (p.key === 'mode') u.mode(v).catch((e) => u.report(e, 'Settings')); else u.saveSettings(d); } return null; },
  sendAll: { label: 'Send to unit', title: 'Replace the unit\'s settings', needs: 'link', memory: true, question: () => 'Replace the settings of the unit with the ones shown here?', build: (d, ctx) => { unitFor(ctx)?.saveSettings(d); return []; } },
  note: 'The unit keeps each change at once. Read and set over the USB link.',
};

const isMine = (raw) => S.isOurs(raw);
export default {
  simulate: () => simulator(), deviceId: false, identity: false, speedTest: false, sysex: { manufacturer: [0x33], model: 0x0a }, minGap: 20,
  unitSetup: [
    { name: 'USB', value: 'the G2\'s own USB socket', where: 'the back of the unit', need: 'live editing, storing and the names of the memory.', more: 'Without it whole patches still go over MIDI. Windows needs its WinUSB driver for the G2: see the USB link page.' },
    { name: 'Controllers', value: 'Send and receive', where: 'the Settings page, or the System menu of the unit', need: 'the MIDI controllers of a patch.' }, { name: 'Program Change', value: 'Send and receive', where: 'the Settings page, or the System menu of the unit', need: 'choosing patches over MIDI.' },
  ],
  credits: [
    'Three public projects were used only as reference and to check our results. No code was copied from them. Thanks to their makers:',
    { text: 'gleb812:', link: 'pch2csd', href: 'https://github.com/gleb812/pch2csd' },
    { text: 'msg:', link: 'g2ools', href: 'https://github.com/msg/g2ools' },
    { text: 'BVerhue:', link: 'nord_g2_editor', href: 'https://github.com/BVerhue/nord_g2_editor' },
  ],
  coverage: 'Edits patches of the G2, G2X and G2 Engine: all modules with every value, cables, both areas, 8 variations, morphs, 120 knobs, controllers and names. Opens and saves .pch2 and .prf2 files. Over USB (Chrome, Edge or the desktop app): live in slots A-D, performances, settings, loading, storing and naming all banks, complete dump. Over MIDI alone: reads and sends whole patches and performances. Checked with its own OS in an emulator, not on hardware.',
  link: () => ({ key: 'din', label: 'MIDI', can: ['sysex', 'reply', 'cc', 'pc', 'notes', 'bend', 'aftertouch', ...(linkAvailable() ? ['link'] : [])], note: 'Whole patches and performances. Live editing and storing use the G2\'s own USB connection: see the USB link page.' }), linkNeeds: { link: 'Chrome, Edge or the desktop app, for the USB link' },
  status: (g) => { open(g); return []; },
  recognise: (raw) => S.isDump(raw), isOwn: isMine, isRequest: S.isRequest,
  describe: (raw) => { if (!isMine(raw)) return null; if (S.isDump(raw)) { const p = S.partOf(raw); return `Nord Modular G2 ${p.type === S.TYPE.perf ? 'performance' : 'patch'}, part ${p.part + 1} of ${p.parts}`; } return { 0x30: 'Nord Modular G2 request: slot', 0x31: 'Nord Modular G2 request: stored patch', 0x38: 'Nord Modular G2 request: performance', 0x39: 'Nord Modular G2 request: stored performance', 0x40: 'Nord Modular G2 request: controllers' }[raw[4]] || 'Nord Modular G2'; },
  libraryItems: (msgs) => S.undump(msgs).map((x, n) => ({ key: String(n), ...(x.patch ? patchItem(x.patch) : perfItem(x)), msgs: x.msgs })),
  requests: [...SLOTS.map((l, i) => ({ label: `Slot ${l}`, bytes: () => S.request.slot(i), needs: 'reply' })), { label: 'Performance', bytes: () => S.request.perf(), needs: 'reply' }],
  files: FILES, readFile, completeDump, completeDumpTitle: 'Every stored patch and performance, a bank an entry, and the settings, over the USB link',
  pages: [
    { key: 'modules', first: true, label: 'Patch', icon: '⌗', quietTitle: true, view: (root, g) => { open(g); return patchPage(root, g); } }, { key: 'knobs', first: true, label: 'Knobs and morphs', icon: '◉', view: (root, g) => { open(g); return knobsPage(root, g); } },
    { key: 'link', label: 'USB link', icon: '⇄', view: (root, g) => { open(g); return linkPage(root, g); } },
  ],
  objects: [patch, perf, settings], _test: { state },
};

