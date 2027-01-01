// Polyend Synth (2024): three synthesizers in one box, each with one of ten engines, 60 pads, a sequencer and effects. A patch is a
// file on its card; MIDI changes the sound that plays, in 128 steps. Everything here comes from its own OS 2.0.1 (a plain Cortex-M7
// program), run in tools/polyend/synth_emu.py. docs/devices/polyend-synth.md.
//
// MIDI in: a list of controllers for each engine, 102-107 for the six macros, program changes 0-7 for the patches of the scene's own
// list. Out: the controller of a knob that is turned. It has no SysEx.
import { dialog, downloadBlob, h, pickFiles, safeFileName } from '../../core/ui/dom.js';
import * as X from './polyend-synth-protocol.js';
import * as S from './polyend-synth-sound.js';
import * as C from './polyend-card.js';
import * as Q from './polyend-synth-scene-protocol.js';
import * as D from './polyend-synth-scene.js';
import * as F from './polyend-synth-scenes.js';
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
  return C.memoryCard(all, ['GRAIN/Demo pad.wav', 'WAVS/BasicDigital.wav', 'WAVS/Demo waves.wav', 'DWA/Demo hit.wav'], 'Demo card', demoScene(all));
};
/** A scene of our own for the demo: two chords, a bass line, an arpeggio. */
const demoScene = (all) => {
  const s = Q.initSettings('Demo scene'), at = Q.SETTINGS.at, seq = D.initSequences(), put = (k, i, notes) => { seq[3 * Q.SEQ.size] = k; D.putStep(seq, i, { base: notes[0], bits: Q.bitsOf(notes, notes[0]) }); }, o = {};
  [['Two Saws', 4], ['Rubber', 1], ['Glass', 5]].forEach(([n, e], k) => { Q.setAt(s, at('slot', k, 'name'), n); Q.setAt(s, at('slot', k, 'engine'), e); Q.setAt(s, at('slot', k, 'voices'), [4, 1, 3][k]); Q.setAt(s, at('mixer', k, 'send', 2), -18); Q.setAt(s, at('program', k, 'name'), n); Q.setAt(s, at('program', k, 'engine'), e); });
  put(0, 0, [57, 60, 64]); put(0, 8, [53, 57, 60]); [0, 3, 6, 8, 11, 14].forEach((i, k) => put(1, i, [k < 3 ? 33 : 29])); [0, 1].forEach((k) => Q.setAt(D.seqPart(seq, k), Q.SEQ.at('seq', 'count'), 16)); [2, 2, 1].forEach((m, k) => Q.setAt(D.seqPart(seq, k), Q.SEQ.at('head', 'mode'), m));
  const files = { settings: Q.SETTINGS.write(s), 'chordpack.palette': Q.writePack(Q.initPack()) }; [0, 1, 2].forEach((k) => { files[`${k}.seq`] = Q.writeSeq(D.seqPart(seq, k)); files[`${k}.patch`] = all[['VAP/Two Saws', 'ACD/Rubber', 'WTFM/Glass'][k]]; files[`${k + 3}.patch`] = X.writePatch(X.initPatch(Q.EFFECT_IDS[k])); });
  for (const [n, b] of Object.entries(files)) o[`Scenes/Demo scene/${n}`] = b; o['ChordPacks/Demo.palette'] = files['chordpack.palette']; o.globalSettings = Q.GLOBALS.write(Q.initGlobals()); return o;
};
/** The samples of the card that is open, for the lists; the demo has a card of its own. */
function ready(g) {
  if (g.demo && !C.cardOf(g)) C.setCard(g, demoCard());
  const sync = () => { const c = C.cardOf(g); S.setWaves(c?.waves ?? []); D.setPatches(c?.items); D.setScenes(F.sceneNames(c)); }; g.polyendWaves ??= g.on?.('polyend-card', sync) ?? true; sync();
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

const needCard = async (api) => { ready(api.g); return C.cardOf(api.g) ?? C.chooseCard(api.g, cardOpts); };
const down = (api, bytes, name) => (api.download ?? downloadBlob)(bytes, name);
const openOne = (ext, key, read, what) => async (api) => { const [f] = await (api.pickFiles ?? pickFiles)(ext, false) ?? []; if (!f) return; const d = read(new Uint8Array(await f.arrayBuffer()), api); if (!d) throw new Error(`This is no ${what} that the Synth would load.`); api.g.setObjectData(key, d); api.toast(`${f.name} is open.`, 'good', 2500); };
const page = (key, page, icon, label, more) => ({ key, page, icon, label, mainlib: false, generator: false, notLive: true, name: () => '', cols: 3, ...more });
const saveScene = { label: 'Save scene', title: 'The files that you changed in the open scene, read back to check', run: async (api) => { if (!await needCard(api)) return; const r = F.sceneOf(api.g).path ? await F.saveScene(api.g, api.dialogs) : await F.saveNew(api.g, api.dialogs); if (r) api.toast(r.count === 0 ? 'Nothing has changed.' : `${r.name} is on the card.`, 'good', 3000); } };
const RELOAD = 'Open a scene on the Scenes page. The Synth plays the change when it loads the scene again.', seqNow = (d) => D.seqPart(d, d[3 * Q.SEQ.size]);
const scene = page('scene', 'Scene', '◫', 'Scene', { size: Q.SETTINGS.size, init: () => Q.initSettings(), name: D.sceneName, params: D.SCENE_PARAMS, sections: D.SCENE_SECTIONS, layout: D.SCENE_LAYOUT, groupInfo: D.SCENE_INFO, note: RELOAD, actions: [saveScene] });
const sequences = page('seq', 'Sequences', '▦', 'Sequences', { size: D.SEQ_BYTES, init: D.initSequences, params: D.SEQ_PARAMS, layout: D.SEQ_LAYOUT, groupInfo: D.SEQ_INFO, note: `The arpeggiator and the sequence of each synth. ${RELOAD}`, actions: [saveScene,
  { label: 'Open file', title: 'A single .seq file, for the synth shown', run: openOne('.seq', 'seq', (b, api) => { const q = Q.readSeq(b); if (!q) return null; const d = Uint8Array.from(api.data); seqNow(d).set(q); return d; }, 'sequence') },
  { label: 'Save as file', title: 'The sequence shown, as a .seq file', run: (api) => down(api, Q.writeSeq(seqNow(api.data)), `${api.data[3 * Q.SEQ.size]}.seq`) }] });
const chords = page('chords', 'Chords', '♫', 'Chord pack', { size: D.PACK_BYTES, init: D.initChords, params: D.PACK_PARAMS, layout: D.PACK_LAYOUT, groupInfo: D.PACK_INFO, name: D.packName, setName: (d, t) => { D.setPackName(d, t); },
  nameField: [{ length: D.PACK_NAME, chars: C.NAME_CHARS, help: 'Up to 31 characters', get: D.packName, set: D.setPackName }], note: `The chords for the pads: part of the scene. ${RELOAD}`, actions: [saveScene,
    { label: 'Save as pack', title: 'Into ChordPacks on the card, for every scene', run: async (api) => { if (!await needCard(api)) return; const n = await F.savePack(api.g, api.data, api.dialogs); if (n) api.toast(`${n} is on the card.`, 'good', 3000); } },
    { label: 'Open file', title: 'A single .palette file', run: openOne('.palette', 'chords', (b) => { const p = Q.readPack(b); if (!p) return null; const d = D.initChords(); d.set(p); return d; }, 'chord pack') },
    { label: 'Save as file', title: 'A .palette file on this computer', run: (api) => { const bad = Q.packProblem(D.packPart(api.data)); if (bad) throw new Error(bad); down(api, Q.writePack(D.packPart(api.data)), `${safeFileName(D.packName(api.data)) || 'Chords'}.palette`); } }] });
const effects = page('effects', 'Effects', '≋', 'Effects', { size: D.EFFECT_BYTES, init: D.initEffects, params: D.EFFECT_PARAMS, layout: D.EFFECT_LAYOUT, note: `The three effects of the scene. How much each synth sends to them: Scene page, Mixer. ${RELOAD}`, actions: [saveScene] });
const unitPage = page('unit', 'Unit', '⚙', 'Settings of the unit', { size: Q.GLOBALS.size, init: Q.initGlobals, params: D.UNIT_PARAMS, layout: D.UNIT_LAYOUT, groupInfo: D.UNIT_INFO, note: 'The settings that hold for all scenes. Open them on the Scenes page. The Synth reads them when it starts.', actions: [
  { label: 'Save to card', title: 'Read back to check', run: async (api) => { if (await needCard(api) && await F.saveGlobals(api.g, api.data, api.dialogs)) api.toast('The settings are on the card.', 'good', 3000); } }] });
const sceneFile = (kind, ext, key, title, read) => ({ kind: `polyend-synth-${key}`, label: `Synth ${kind}`, accept: ext, ext, identify: (b, n) => (String(n ?? '').toLowerCase().endsWith(ext) && read(b) ? { name: base(n), notes: kind } : null),
  actions: [{ label: 'Open', title: `On the ${title} page`, run: async (api, e) => { const d = Uint8Array.from(api.g.objectData?.[key] ?? (key === 'seq' ? D.initSequences() : D.initChords())), p = read(e.bytes); if (key === 'seq') seqNow(d).set(p); else d.set(p); api.g.setObjectData(key, d); api.toast(`The file is on the ${title} page.`, 'good', 2500); } }] });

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
    note: () => 'The Synth loads the patch that its scene holds for the number: Scene Settings, Program Change Mapping. It cannot send names over MIDI: the Scenes page reads them from its card.',
  },
  actions: [
    { label: 'Save to card', title: 'Into the folder of its engine, read back to check', run: saveCard },
    { label: 'Use in the scene', title: 'For one of the three synths of the scene that is open', run: async (api) => { const k = await F.useInScene(api.g, api.data, api.dialogs); if (k != null) api.toast(`Synth ${k + 1} has the patch now. Save scene writes it.`, 'good', 3500); } },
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

// The device tests: the Synth answers no request, so the person says what the unit did.
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const askPerson = (title, text) => dialog(title, h('p', text), [{ label: 'No', value: false }, { label: 'Yes', value: true, primary: true }]);
const HINT = 'On the Synth: Main menu, Synths, MIDI Channel. Over USB it must be a USB channel, and the same number as here.';
export const TEST_TIMES = { note: 700, gap: 200, knob: 20000, step: 100 };
const NOTES = [60, 64, 67];
export const selfTests = [
  { key: 'note', label: 'Play three notes and ask if you hear them', writes: false, run: async (t) => {
    for (const n of NOTES) {
      if (t.stop()) return { status: 'skip', detail: 'stopped' };
      try { await t.api.send([0x90 | ch(t.ctx), n, 100]); await wait(TEST_TIMES.note); } finally { await t.api.send([0x80 | ch(t.ctx), n, 0]); }
      await wait(TEST_TIMES.gap);
    }
    const yes = await (t.ask ?? askPerson)('Device tests', 'Did the Synth play three notes?');
    return yes ? { status: 'pass', detail: `heard on channel ${ch(t.ctx) + 1}` } : { status: 'fail', detail: `not heard on channel ${ch(t.ctx) + 1}. ${HINT}` };
  } },
  { key: 'knob', label: 'Turn a knob on the Synth within 20 seconds', writes: false, run: async (t) => {
    const seen = [], other = new Set();
    const off = t.g.transport.on('midi', (raw) => { if ((raw[0] & 0xf0) !== 0xb0) return; if ((raw[0] & 15) === ch(t.ctx)) seen.push([raw[1], raw[2]]); else other.add((raw[0] & 15) + 1); });
    try { for (let ms = 0; ms < TEST_TIMES.knob && !seen.length && !t.stop(); ms += TEST_TIMES.step) await wait(TEST_TIMES.step); } finally { off?.(); }
    if (seen.length) return { status: 'pass', detail: `controller ${seen[0][0]} arrived with value ${seen[0][1]}`, data: seen.slice(0, 20) };
    if (other.size) return { status: 'warn', detail: `controllers arrived on channel ${[...other].join(', ')}, not on ${ch(t.ctx) + 1}. Select that channel here.` };
    return { status: 'none', detail: `no controller arrived. ${HINT}` };
  } },
  { key: 'macro', label: 'Move Macro 1 up and down while a note plays, and ask if the sound changes', writes: true, effect: 'Macro 1 of the patch playing stays at 0 until you load the patch again.', run: async (t) => {
    try {
      await t.api.send([0x90 | ch(t.ctx), NOTES[0], 100]);
      for (const v of [0, 32, 64, 96, 127, 96, 64, 32, 0]) { await t.api.send(cc(t.ctx, MACRO_CC, v)); await wait(TEST_TIMES.gap); }
    } finally { await t.api.send([0x80 | ch(t.ctx), NOTES[0], 0]); }
    const yes = await (t.ask ?? askPerson)('Device tests', 'Did the sound change, or the first knob value on the screen?');
    return yes ? { status: 'pass', detail: 'Macro 1 changed the patch playing' } : { status: 'warn', detail: 'no change heard or seen. The patch may have no target for Macro 1.' };
  } },
];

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
    { name: 'MIDI Channel', value: 'USB Channel 1 to 16, as selected here', where: 'Main menu, Synths, for each of the three', need: 'live changes and program changes.', required: true, more: 'New units listen to Jack Channel 1, 2 and 3: the MIDI jack only. Over USB nothing arrives until you choose a USB channel. With a MIDI cable, keep Jack.' },
    { name: 'Engine', value: 'The same as on the Patch page', where: 'The patch that plays', need: 'live changes.', required: true, more: 'Each engine has its own controllers. The Synth ignores the settings of another engine.' },
    { name: 'USB Storage Mode', value: 'On, then open the drive on the Card page', where: 'Settings', need: 'patches and scenes, with their names.', when: 'Patches and scenes', more: 'The Synth cannot send them over MIDI. Eject the drive before you leave the mode, then load the scene again on the Synth.' },
    { name: 'Program Change Mapping', value: 'A patch for each number', where: 'Scene Settings', need: 'the Scene list.', when: 'Program changes' },
  ],
  selfTests,
  coverage: 'Edits every setting of a patch for all ten engines, its macros and samples: live by MIDI where the Synth has a controller, the others through the files on its card (over USB Storage Mode or a card reader). Whole scenes too: tempo, mixer, pads, program changes, arpeggiators, sequences, chords and the three effects, and the settings of the unit.',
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
  }, sceneFile('sequence', '.seq', 'seq', 'Sequences', Q.readSeq), sceneFile('chord pack', '.palette', 'chords', 'Chords', Q.readPack)],
  readFile: (name, b) => { const d = X.readPatch(b, C.cleanName(base(name))); return d ? [{ object: 'patch', name: X.nameOf(d), data: d }] : null; },
  status: (g) => { ready(g); return []; },
  pages: [{ key: 'card', label: 'Card', icon: '▤', view: (root, g) => { ready(g); return C.cardPage(root, g, cardOpts); } }, { key: 'scenes', label: 'Scenes', icon: '🗎', view: (root, g) => { ready(g); return F.scenesPage(root, g, () => C.chooseCard(g, cardOpts)); } }],
  objects: [patch, live, scene, sequences, chords, effects, unitPage],
};
export const _parts = { cardOpts, codec, demoCard, ready };
