// Polyend Synth (2024): three synthesizers in one box, each with one of ten engines, 60 pads, a sequencer and effects. A patch is a
// file on its card; MIDI changes the sound that plays, in 128 steps. Everything here comes from its own OS 2.0.1 (a plain Cortex-M7
// program), run in tools/polyend/synth_emu.py. docs/devices/polyend-synth.md.
//
// MIDI in: a list of controllers for each engine, 102-107 for the six macros, program changes 0-7 for the patches of the scene's own
// list. Out: the controller of a knob that is turned. It has no SysEx.
import { downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import * as X from './polyend-synth-protocol.js';
import * as S from './polyend-synth-sound.js';
import * as C from './polyend-card.js';
import { toCommon, fromCommon } from './polyend-synth-translate.js';

const ch = (ctx) => ctx?.channel ?? 0, cc = (ctx, n, v) => [0xb0 | ch(ctx), n, v];
const EXT = '.patch', MACRO_CC = 102, MACROS = 6;
const messageOf = (d, i, ctx) => { const s = X.specOf(d, i); return s.cc == null ? null : cc(ctx, s.cc, X.ccOf(s, X.valueOf(d, i))); };
/** Every controller of the engine shown. */
export const allControllers = (d, ctx) => X.engineOf(d).specs.map((s) => messageOf(d, s.index, ctx)).filter(Boolean);
/** What the Synth sends when one of its knobs turns. */
export const receive = (raw, d) => {
  if ((raw[0] & 0xf0) !== 0xb0) return null;
  const s = S.byController(d, raw[1]); if (!s) return null;
  const o = Uint8Array.from(d); X.setValue(o, s.index, X.fromUnit(s, raw[2])); return o;
};

const codec = { read: X.readPatch, write: X.writePatch, nameOf: X.nameOf, setName: X.setName, folderOf: (d) => X.engineOf(d).name };
const cardOpts = {
  unit: 'Synth', id: 'polyend-synth', folder: 'Patches', samples: 'Samples', ext: EXT, key: 'patch', page: 'Patch', codec,
  note: 'On the Synth: Settings, Enter USB Storage Mode. It then shows as a drive. Its card in a card reader works as well. Patches are files in Patches, a folder for each engine. Eject the drive before you leave the mode on the Synth, then load the patch there. A patch in use on the Synth stays as it is until you load it again.',
};
const demoCard = () => {
  const all = {};
  for (const [id, name, edit] of [[4, 'Two Saws', { vap5: 0, vap6: 12, vap7: 9 }], [2, 'Wide', { fat0: 6000 }], [1, 'Rubber', { acd1: 6350 }], [5, 'Glass', { wtfm0: 7 }], [7, 'Bent', { phz6: 0 }]]) {
    const d = X.setName(X.initPatch(id), name); for (const [k, v] of Object.entries(edit)) S.PARAMS.find((p) => p.key === k).set(d, v); all[`${X.engineOf(d).name}/${name}`] = X.writePatch(d);
  }
  return C.memoryCard(all, ['GRAIN/Demo pad.wav', 'WAVS/BasicDigital.wav', 'WAVS/Demo waves.wav', 'DWA/Demo hit.wav']);
};
/** The samples of the card that is open, for the lists; the demo has a card of its own. */
function ready(g) {
  if (g.demo && !C.cardOf(g)) C.setCard(g, demoCard());
  const sync = () => S.setWaves(C.cardOf(g)?.waves ?? []); g.polyendWaves ??= g.on?.('polyend-card', sync) ?? true; sync();
}
const base = (n) => String(n ?? 'Patch').replace(/^.*[\\/]/, '').replace(/\.patch$/i, '');
const openFile = async (api) => {
  const [f] = await (api.pickFiles ?? pickFiles)(EXT, false) ?? []; if (!f) return;
  const d = X.readPatch(new Uint8Array(await f.arrayBuffer()), C.cleanName(base(f.name))); if (!d) throw new Error('This is no patch the Synth would load.');
  api.g.setObjectData('patch', d); api.toast(`${X.nameOf(d)} is open.`, 'good', 2500);
};
const saveFile = (api) => (api.download ?? downloadBlob)(X.writePatch(api.data), `${safeFileName(X.nameOf(api.data)) || 'Patch'}${EXT}`);
const saveCard = async (api) => {
  ready(api.g); if (!C.cardOf(api.g) && !await C.chooseCard(api.g, cardOpts)) return;
  const k = await C.saveItem(api.g, Uint8Array.from(api.data), cardOpts); if (k) api.toast(`${k.name} is on the card.`, 'good', 3000);
};

const FILE_NAME = 'The name of the file on the card: up to 40 letters, digits and signs, without " * / : < > ? \\ |';
const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: X.PATCH_BYTES, init: () => X.initPatch(4), params: S.PARAMS, sections: S.SECTIONS, layout: S.LAYOUT, cols: 3,
  name: X.nameOf, setName: (d, t) => { X.setName(d, t); },
  nameField: [{ length: C.NAME_LENGTH, chars: C.NAME_CHARS, help: FILE_NAME, get: X.nameOf, set: (d, t) => X.setName(d, t) },
    ...S.MACRO_NAMES.map(({ label, k }) => ({ label, length: X.MACRO_NAME, section: 'macros', card: 'Names', help: 'Up to 20 characters', get: (d) => X.macroName(d, k), set: (d, t) => { X.setMacroName(d, k, t); return d; } }))],
  note: 'Settings with a controller play at once, in 128 steps, when the Synth plays the same engine. The others (lists, modulation, macros, samples) have no controller: save the patch to the card and load it on the Synth. The first three macros are the knobs C1 to C3.',
  sendParam: (p, _v, d, ctx) => (p.spec ? messageOf(d, p.spec.index, ctx) : null), receive,
  sendAll: { memory: false, label: 'Send to the Synth', title: 'Every setting with a controller, into the patch playing. The Synth must play the same engine. Nothing is stored.', build: allControllers },
  slots: {
    label: 'Scene list', banks: [[0, 'Program changes']], count: 8, slotLabel: (_b, i) => `Program ${i}`, scannable: () => false, recall: (_b, i, ctx) => [[0xc0 | ch(ctx), i]],
    note: () => 'The Synth loads the patch that its scene holds for the number: Scene Settings, Program Change Mapping.',
  },
  actions: [
    { label: 'Save to card', title: 'Into the folder of its engine, read back to check', run: saveCard },
    { label: 'Open file', title: 'A single .patch file', run: openFile },
    { label: 'Save as file', title: 'A .patch file on this computer, without its samples', run: saveFile },
  ],
  toCommon, fromCommon, generator: { exclude: ['Patch', ...S.LAYOUT.slice(-8).map((x) => x.group)] },
};
const live = {
  key: 'macros', page: 'Macro knobs', icon: '◐', label: 'Macro knobs', size: MACROS, init: () => new Uint8Array(MACROS), mainlib: false, generator: false, cols: 3, name: () => '',
  note: 'The six macros of the patch playing, live. What they move is set on the Patch page, Macros. A bipolar macro has its middle at 63. These controllers are in the Synth\'s program, not in its manual.',
  params: Array.from({ length: MACROS }, (_, k) => ({ key: `macro${k + 1}`, label: `Macro ${k + 1}`, group: 'Macros', offset: k, size: 1, min: 0, max: 127, control: 'knob', format: (v) => `${Math.round(X.macroFromCc(v))} %`, parse: (t) => { const n = Number(String(t).replace('%', '').replace(',', '.')); return String(t).trim() && Number.isFinite(n) ? Math.max(0, Math.min(127, Math.round((n * 127) / 100))) : null; }, help: k < 3 ? `The knob C${k + 1}` : undefined })),
  layout: [{ group: 'Macros' }],
  sendParam: (p, _v, d, ctx) => cc(ctx, MACRO_CC + p.offset, d[p.offset]),
  receive: (raw, d) => { const k = raw[1] - MACRO_CC; if ((raw[0] & 0xf0) !== 0xb0 || k < 0 || k >= MACROS) return null; const o = Uint8Array.from(d); o[k] = raw[2]; return o; },
  sendAll: { memory: false, label: 'Send to the Synth', title: 'The six macros. Nothing is stored.', build: (d, ctx) => [...d].map((v, k) => cc(ctx, MACRO_CC + k, v)) },
};

function simulate() {
  const st = { patch: X.initPatch(4), macros: new Uint8Array(MACROS), program: 0 };
  return { state: st, handle(b) {
    const s = (b[0] & 0xf0) === 0xb0 ? S.byController(st.patch, b[1]) : null;
    if (s) X.setValue(st.patch, s.index, X.fromCc(s, b[2])); else if ((b[0] & 0xf0) === 0xb0 && b[1] >= MACRO_CC && b[1] < MACRO_CC + MACROS) st.macros[b[1] - MACRO_CC] = b[2]; else if ((b[0] & 0xf0) === 0xc0) st.program = b[1];
    return null;
  } };
}

export default {
  simulate, deviceId: false, sds: false, identity: false, minGap: 1, speedTest: { only: true },
  ports: { input: /polyend.*synth/i, output: /polyend.*synth/i },
  unitSetup: [
    { name: 'MIDI Channel', value: 'The channel used here', where: 'Main menu, Synths, for each of the three', need: 'live changes and program changes.', required: true, more: 'Each of the three synths has a channel of its own: choose the one to edit.' },
    { name: 'Program Change Mapping', value: 'A patch for each number', where: 'Scene Settings', need: 'the Scene list.', when: 'Program changes' },
  ],
  coverage: 'Edits every setting of a patch for all ten engines, its macros and samples: live by MIDI where the Synth has a controller, the others through the .patch files on its card (over USB Storage Mode or a card reader).',
  recognise: () => false, isOwn: () => false,
  describe: (raw) => {
    if ((raw?.[0] & 0xf0) !== 0xb0) return null;
    if (raw[1] >= MACRO_CC && raw[1] < MACRO_CC + MACROS) return `Synth macro ${raw[1] - MACRO_CC + 1}: ${raw[2]}`;
    return raw[1] === 123 ? 'Synth notes off' : null;
  },
  libraryItems: (msgs) => msgs.map((m, i) => ({ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] })),
  files: [{
    kind: 'polyend-synth-patch', label: 'Synth patch', accept: EXT, ext: EXT,
    identify: (b, name) => { const d = X.readPatch(b); return d ? { name: base(name), notes: `${X.engineOf(d).name} patch${X.engineOf(d).samples ? ', without its samples' : ''}` } : null; },
    patches: (b, e) => { const d = X.readPatch(b, C.cleanName(base(e?.name))); return d ? [{ object: 'patch', name: X.nameOf(d), data: d }] : []; },
    actions: [{ label: 'Open', title: 'On the Patch page', run: async (api, e) => { api.g.setObjectData('patch', X.readPatch(e.bytes, C.cleanName(base(e.name)))); api.toast('The patch is on the Patch page.', 'good', 2500); } }],
  }],
  readFile: (name, b) => { const d = X.readPatch(b, C.cleanName(base(name))); return d ? [{ object: 'patch', name: X.nameOf(d), data: d }] : null; },
  status: (g) => { ready(g); return []; },
  pages: [{ key: 'card', label: 'Card', icon: '▤', view: (root, g) => { ready(g); return C.cardPage(root, g, cardOpts); } }],
  objects: [patch, live],
};
export const _parts = { cardOpts, codec, demoCard };
