// Arturia MiniFreak, OS 5.0.1. Over MIDI it takes and sends 40 controls and loads a preset by program change, and has no
// message for more (the Knobs page: -params.js, -data.js). Presets, live changes of every value and the settings go over its
// own USB interface (the USB link: -protocol.js, -link.js, -library.js; values and texts: -preset.js, -texts.js).
// docs/devices/arturia-minifreak.md

import { byteName, ALNUM } from '../generic/namefield.js';
import { toast } from '../../core/ui/dom.js';
import * as P from './arturia-minifreak-params.js';
import { toCommon, fromCommon } from './arturia-minifreak-translate.js';
import * as V from './arturia-minifreak-preset.js';
import { presetToCommon, presetFromCommon } from './arturia-minifreak-preset-translate.js';
import { linkOf, ready, linkAvailable, slotName } from './arturia-minifreak-link.js';
import { completeDump, linkPage, FILES, readFile, settingList } from './arturia-minifreak-library.js';

const ch = (ctx) => (ctx?.channel ?? 0) & 15;
const cc = (ctx, n, v) => [0xb0 | ch(ctx), n, v & 0x7f];
export const presetMsgs = (n, ctx) => [cc(ctx, 0, n >> 7), [0xc0 | ch(ctx), n & 0x7f]];
const all = (d, ctx) => P.CONTROLS.map(([, n], i) => cc(ctx, n, d[i]));

/** A control change of the unit into the data; false when it is none of the controls. */
export function applyCc(d, n, v) { const i = P.BY_CC.get(n); if (i === undefined) return false; d[i] = v & 0x7f; return true; }

const link = { g: null, off: null };
const editors = new WeakMap(); // an editor's objectData -> the editor
const editorOf = (ctx) => (ctx?.data ? editors.get(ctx.data) ?? null : null);
/** The knobs of the unit (its "Knob Send CC"), followed on the page. */
function follow(g) {
  if (link.g === g) return;
  if (g.objectData) editors.set(g.objectData, g);
  if (g.host) linkOf(g).auto();
  link.off?.(); link.g = g; link.off = null;
  if (!g.transport?.on) return;
  let drawn = null;
  const off = g.transport.on('midi', (raw) => {
    const d = g.objectData?.sound;
    if ((raw[0] & 0xf0) !== 0xb0 || !d || !applyCc(d, raw[1], raw[2])) return;
    drawn ??= setTimeout(() => { drawn = null; g.emit?.('object', 'sound'); }, 80);
  });
  link.off = () => { off?.(); clearTimeout(drawn); };
}

// ------------------------------------------------------------------ demo: a MiniFreak that listens
export function simulate() {
  const st = { knobs: P.initData().slice(0, P.LIVE), bank: 0, preset: 0, programChange: true, held: new Set() };
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0) return b[1] === 0x7e && b[3] === 6 && b[4] === 1 ? [[0xf0, 0x7e, b[2], 6, 2, 0, 0x20, 0x6b, 6, 0, 6, 2, 5, 0, 1, 0x63, 0xf7]] : null;
      const k = b[0] & 0xf0;
      if (k === 0x90 && b[2]) st.held.add(b[1]); else if (k === 0x80 || k === 0x90) st.held.delete(b[1]);
      else if (k === 0xc0) { const n = st.bank * 128 + b[1]; if (st.programChange && n < P.PRESETS) st.preset = n; } else if (k === 0xb0) {
        if (b[1] === 0) { if (st.programChange) st.bank = b[2]; } else if (b[1] === 120 || b[1] === 123) st.held.clear(); else applyCc(st.knobs, b[1], b[2]);
      }
      return null;
    },
  };
}

// ------------------------------------------------------------------ over the USB link
let warned = 0;
/** The link of the page, for a change made there; without it the change stays here, and the page says so once in a while. */
function live(ctx) {
  const g = editorOf(ctx); const L = g && linkOf(g);
  if (L?.open) return L;
  if (g && Date.now() - warned > 30000) { warned = Date.now(); toast('Changes stay here until the USB link is connected.', 'info', 5000); }
  return null;
}
/** Opens the link when needed, then does it; errors are shown. */
const over = (ctx, what, f) => { const g = editorOf(ctx); if (g) ready(g).then(f).catch((err) => { if (err.code !== 'none') g.error(err, what); }); return []; };

const BANK = 128;
const EMPTY = '(empty)';
const NAME = { ...byteName({ at: V.AT.name, length: V.NAME - 1, pad: 0 }), chars: `${ALNUM}._-`, help: 'Letters, digits, space, dot, underscore and hyphen. The name goes to the unit with Store' };
const nameOf = (d) => NAME.get(d).trim();
const setName = (d, n) => { NAME.set(d, n); d[V.AT.name + V.NAME - 1] = 0; return d; };
const preset = {
  key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: 3424, init: V.initPreset, params: V.PRESET, sections: V.SECTIONS, layout: V.LAYOUT, cols: 3, needs: 'link',
  groupInfo: { Steps: V.stepGrid, 'Shaper 1 steps': V.shaperGrid(0), 'Shaper 2 steps': V.shaperGrid(1), Envelope: { envelope: false }, 'Cycling Env': { envelope: false }, 'LFO 1': { envelope: false }, 'LFO 2': { envelope: false } },
  note: 'Works over the USB link. Edit reads a stored preset and plays it; changes play at once, the name goes with Store.',
  name: nameOf, setName, nameField: { ...NAME, set: setName, keys: Array.from({ length: V.NAME }, (_, i) => `name${i}`) },
  fetch: async ({ g }) => { const L = await ready(g); const d = await L.preset(0x200); L.playing = d; return d; },
  fetchOnOpen: false,
  sendParam: (p, _v, _d, ctx) => { live(ctx)?.edit(p); return null; },
  sendAll: { label: 'Play', title: 'Make this the sound playing. Nothing is stored', needs: 'link', build: (d, ctx) => over(ctx, 'Play', (L) => L.play(d)) },
  actions: [{ label: 'Init', title: 'The unit\'s own starting preset', needs: 'link', run: (api) => { const d = V.initPreset(); api.setData(d); over(api.ctx, 'Init', (L) => L.play(d)); } }],
  slots: {
    label: 'Presets', banks: [0, 1, 2, 3].map((b) => [b, `Presets ${BANK * b + 1}-${BANK * (b + 1)}`]), count: BANK, slotLabel: (b, i) => slotName(BANK * b + i), name: nameOf, writable: () => true,
    needs: 'link', recallNeeds: 'link', storeNeeds: 'link', recall: () => [],
    note: 'Store writes over the preset, factory presets too, and reads it back.',
    fetchName: async ({ g }, b, i) => { const h = await linkOf(g).name(BANK * b + i); return V.isEmpty(h) ? EMPTY : nameOf(h); },
    fetch: async ({ g }, b, i) => { const L = await ready(g); const d = V.sealed(await L.preset(BANK * b + i), BANK * b + i); await L.play(d); return d; },
    play: async ({ g }, b, i) => { const L = await ready(g); await L.play(await L.preset(BANK * b + i)); },
    store: (b, i, ctx, d) => { const g = editorOf(ctx); if (g) linkOf(g).store(BANK * b + i, d).catch(() => {}); return []; },
    stored: ({ g }, b, i, d) => linkOf(g).stored(BANK * b + i, d),
  },
  toCommon: presetToCommon, fromCommon: presetFromCommon,
  generator: { play: async (g, d) => { const L = await ready(g); await L.play(d); }, exclude: ['Preset', 'Arp / Seq', 'Arpeggiator', 'Scale', 'Chord', 'Sequence', 'Steps', 'Assign', 'Not on the unit', 'Texts'] },
};
const settings = {
  key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: V.SETTINGS_BYTES, init: () => new Uint8Array(V.SETTINGS_BYTES), params: V.SETTING_PARAMS, cols: 3, needs: 'link', name: () => '',
  note: 'The unit keeps each change at once.',
  fetch: async ({ g }) => (await ready(g)).settings(), fetchOnOpen: false,
  sendParam: (p, _v, d, ctx) => { live(ctx)?.set([[0x9000 | p.setting, V.settingValue(d, p.setting)]]); return null; },
  sendAll: { label: 'Send to unit', title: 'Replace the unit\'s settings', needs: 'link', question: () => 'Replace the settings of the unit\'s Utility menu with the ones shown here?', build: (d, ctx) => over(ctx, 'Settings', (L) => L.set(settingList(d))) },
};

// ------------------------------------------------------------------ the page
const sound = {
  key: 'sound', page: 'Knobs', icon: '◉', label: 'Knobs', size: P.SIZE, init: P.initData, params: P.PARAMS, cols: 3, name: () => '',
  layout: ['Play', 'Osc 1', 'Osc 2', 'Filter', 'Envelope', 'Cycling Env', 'LFO', 'FX 1', 'FX 2', 'FX 3'].map((group) => ({ group })),
  groupInfo: { 'Cycling Env': { envelope: false } },
  note: 'Knobs play at once. For MIDI without the USB link. MIDI does not say which types the unit uses: set the lists marked "on the unit" to match it. Turn a knob on the unit to see its value here.',
  sendParam: (p, v, d, ctx) => (p.key === 'preset' ? (P.presetOf(d) < P.PRESETS ? presetMsgs(P.presetOf(d), ctx) : null) : p.local ? null : cc(ctx, p.cc, d[p.offset])),
  sendAll: { label: 'Send all knobs', title: 'Set every knob of the sound playing. Nothing is stored; save it on the unit.', build: all },
  toCommon, fromCommon,
};

const can = () => ['cc', 'pc', 'notes', 'bend', 'aftertouch', ...(linkAvailable() ? ['link'] : [])];
const USB = /mini ?freak/i;
const SERVICE = (raw) => raw[0] === 0xf0 && raw[1] === 0 && raw[2] === 0x20 && raw[3] === 0x6b && raw[4] === 9;
const OTHER = { 0: 'bank select', 1: 'Mod Wheel', 64: 'Sustain', 120: 'sound off', 123: 'notes off' };

export default {
  simulate,
  unitSetup: [
    { name: 'MIDI From', value: 'USB Only, MIDI DIN Only or USB and MIDI DIN', where: 'Utility, MIDI', need: 'everything this editor sends.', required: true, more: 'It must include the connection you use. None stops everything.' },
    { name: 'Program Change', value: 'Yes', where: 'Utility, MIDI', need: 'the Preset list.' },
    { name: 'Knob Send CC', value: 'Yes', where: 'Utility, MIDI', need: 'showing the unit\'s knobs here.' },
  ],
  coverage: 'Over the USB link (Chrome, Edge or the desktop app): edits every value of a preset live, follows the unit, reads and stores the 512 presets and sets its settings. Over MIDI alone: its 40 controls and preset selection. Checked with its own firmware in an emulator, not on hardware.',
  speedTest: { only: true },
  deviceId: false,
  minGap: 2,
  ports: { input: USB, output: USB },
  link: ({ output }) => (USB.test(output) ? { key: 'usb', label: 'USB', can: can(), note: 'MIDI carries the knobs and preset choice. Presets go over the USB link page.' } : { key: 'din', label: 'MIDI', can: can(), note: 'Knobs and preset choice. Presets need USB: see the USB link page.' }),
  linkNeeds: { link: 'Chrome, Edge or the desktop app, for the USB link', reply: 'a message the MiniFreak does not have', sysex: 'a message the MiniFreak does not have' },
  status: (g) => { follow(g); return []; },
  describe: (raw) => {
    if ((raw?.[0] & 0xf0) === 0xb0) {
      const i = P.BY_CC.get(raw[1]);
      if (i === undefined) return OTHER[raw[1]] ? `MiniFreak ${OTHER[raw[1]]} ${raw[2]}` : null;
      const d = link.g?.objectData?.sound ?? P.initData(); const [label, table] = P.shown(d, P.CONTROLS[i][0]);
      return `MiniFreak ${P.CONTROLS[i][2]} ${label} ${P.textOf(table, raw[2])}`;
    }
    return raw && SERVICE(raw) ? 'MiniFreak panel message (service)' : null;
  },
  recognise: () => false, isOwn: () => false,
  identity: (raw) => raw[5] === 0x00 && raw[6] === 0x20 && raw[7] === 0x6b && raw[8] === 0x06 && raw[10] === 0x06 && raw[11] === 0x02,
  libraryItems: (msgs) => msgs.map((m, i) => ({ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] })),
  files: FILES, readFile, completeDump, completeDumpTitle: 'Every preset, a bank an entry, and the settings, over the USB link',
  pages: [{ key: 'link', label: 'USB link', icon: '⇄', view: linkPage }],
  objects: [preset, settings, sound],
};
