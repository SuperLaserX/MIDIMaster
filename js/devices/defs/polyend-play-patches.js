// Polyend Play+, Tracker Mini and Tracker+: the patches of their three synthesizers: the Patch page, the Patches page (the Patches folder of the
// card, a folder for each engine) and the patches that a project holds (Projects/<name>/0.patch to 2.patch). docs/devices/polyend-play.md.
import { downloadBlob, pickFiles, safeFileName, formDialog } from '../../core/ui/dom.js';
import PLAY from './polyend-play-patch.js';
import * as SOUND from './polyend-play-patch-sound.js';
import * as F from './polyend-card.js';
import * as C from './polyend-play-card.js';
import * as P from './polyend-play-protocol.js';
import { MODELS, SYNTH_AT } from './polyend-play-project.js';
import * as COMMON from './polyend-play-patch-translate.js';

const EXT = '.patch', SYNTHS = [0, 1, 2], NAME = 32;
/** unit: its name; X, S, toCommon, fromCommon: its patches; own: how its projects are kept: { settingsPath(p), read, write, set(settings, synth, patch) }; about: what the Patch page says; demos: our own patches. */
export function patchPages({ id, unit: UNIT, X, S, toCommon, fromCommon, own, about, demos }) {
  const codec = { read: X.readPatch, write: X.writePatch, nameOf: X.nameOf, setName: X.setName, folderOf: (d) => X.engineOf(d).name };
  const folderOpts = { unit: UNIT, folder: 'Patches', samples: null, ext: EXT };
  const cardOpts = {
    ...folderOpts, id, key: 'patch', page: 'Patch', codec, title: 'Patches', missing: (g) => (C.cardOf(g) ? 'This card has no Patches folder.' : null),
    note: 'The patches in the Patches folder of the card, a folder for each engine. The three that a project uses are on the Card page, with its patterns.',
  };
  const base = (n) => String(n ?? 'Patch').replace(/^.*[\\/]/, '').replace(/\.patch$/i, ''), named = (b, n) => X.readPatch(b, F.cleanName(base(n)));
  const pathOf = (project, k) => `${project}/${k}${EXT}`;

  /** Asks for the project and the synth, and writes the patch and the settings of the project. */
  async function useInProject(g, d, { form = formDialog, confirm } = {}) {
    const c = C.cardOf(g), all = c.projects.filter((p) => p.settings); if (!all.length) throw new Error('No project on this card: make one on the unit first.');
    const r = await form('Use in a project', [{ key: 'project', label: 'Project', type: 'select', value: c.open?.settings ?? c.project, options: all.map((p) => ({ value: p.name, label: p.name })) }, { key: 'synth', label: 'Synth', type: 'select', value: '0', options: SYNTHS.map((k) => ({ value: String(k), label: `Synth ${k + 1}` })) }], 'Save');
    const p = r && all.find((x) => x.name === r.project), k = Number(r?.synth); if (!p || !SYNTHS.includes(k)) return null;
    const path = own.settingsPath(p), now = own.read(await c.read(path)); if (!now) throw new Error(`The settings of ${p.name} are no file the ${UNIT} would load.`);
    const what = `Synth ${k + 1} of ${p.name}`; if (!(await C.storeAll(g, [[pathOf(p.name, k), X.writePatch(d)], [path, own.write(own.set(now, k, d))]], what, confirm ? { confirm } : undefined))) return null;
    if (c.open?.settings === p.name && g.objectData?.project) g.setObjectData('project', own.set(g.objectData.project, k, d)); // its settings are open: the page has the new patch too
    return what;
  }

  const patch = ({ ready, needCard }) => ({
    key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', notLive: true, size: X.PATCH_BYTES, init: () => X.initPatch(4), params: S.PARAMS, sections: S.SECTIONS, layout: S.LAYOUT, cols: 3,
    name: X.nameOf, setName: (d, t) => { X.setName(d, t); },
    nameField: [{ length: F.NAME_LENGTH, chars: F.NAME_CHARS, help: 'The name of the file on the card: up to 40 letters, digits and signs, without " * / : < > ? \\ |', get: X.nameOf, set: (d, t) => X.setName(d, t) },
      ...S.MACRO_NAMES.map(({ label, k }) => ({ label, length: X.MACRO_NAME, section: 'macros', card: 'Names', help: 'Up to 20 characters', get: (d) => X.macroName(d, k), set: (d, t) => { X.setMacroName(d, k, t); return d; } }))],
    note: about,
    actions: [
      { label: 'Save to card', title: 'Into the folder of its engine in Patches, read back to check', run: async (api) => { if (!await needCard(api)) return; if (!F.cardOf(api.g)) throw new Error('This card has no Patches folder. Use in a project works without it.'); const k = await F.saveItem(api.g, Uint8Array.from(api.data), cardOpts, api.dialogs); if (k) api.toast(`${k.name} is on the card.`, 'good', 3000); } },
      { label: 'Use in a project', title: 'For one of the three synths of a project on the card: its patch and its settings', run: async (api) => { if (!await needCard(api)) return; const t = await useInProject(api.g, Uint8Array.from(api.data), api.dialogs); if (t) api.toast(`${t} has the patch now.`, 'good', 3000); } },
      { label: 'Open file', title: 'A single .patch file', run: async (api) => { ready(api.g); const [f] = await (api.pickFiles ?? pickFiles)(EXT, false) ?? []; if (!f) return; const d = named(new Uint8Array(await f.arrayBuffer()), f.name); if (!d) throw new Error(`This is no patch the ${UNIT} would load.`); api.g.setObjectData('patch', d); api.toast(`${X.nameOf(d)} is open.`, 'good', 2500); } },
      { label: 'Save as file', title: 'A .patch file on this computer', run: (api) => (api.download ?? downloadBlob)(X.writePatch(api.data), `${safeFileName(X.nameOf(api.data)) || 'Patch'}${EXT}`) },
    ],
    toCommon, fromCommon, generator: { exclude: ['Patch', ...S.LAYOUT.slice(-8).map((x) => x.group)] },
  });

  const more = {
    coverage: ', the patches of the three synths',
    objects: (tools) => [patch(tools)],
    pages: (tools) => [{ key: 'patches', label: 'Patches', icon: '▤', view: (root, g) => { tools.ready(g); return F.cardPage(root, g, { ...cardOpts, choose: tools.choose }); } }],
    files: [{
      kind: `${id}-patch`, label: `${UNIT} patch`, accept: EXT, ext: EXT,
      identify: (b, n) => { const d = String(n ?? '').toLowerCase().endsWith(EXT) && X.readPatch(b); return d ? { name: base(n), notes: `${X.engineOf(d).name} patch` } : null; },
      patches: (b, e) => { const d = named(b, e?.name); return d ? [{ object: 'patch', name: X.nameOf(d), data: d }] : []; },
      actions: [{ label: 'Open', title: 'On the Patch page', run: async (api, e) => { api.g.setObjectData('patch', named(e.bytes, e.name)); api.toast('The patch is on the Patch page.', 'good', 2500); } }],
    }],
    readFile: (n, b) => { const d = String(n ?? '').toLowerCase().endsWith(EXT) && named(b, n); return d ? [{ object: 'patch', name: X.nameOf(d), data: d }] : null; },
    /** The Patches folder of the folder that was opened; a card without one has none. */
    also: async (g, root) => { let c = null; try { c = await F.openFolder(root, folderOpts); } catch { /* no Patches folder */ } F.setCard(g, c); },
    rows: (card, p) => SYNTHS.filter((k) => card.has(pathOf(p.name, k))).map((k) => ({ name: `Synth ${k + 1}`, more: 'The patch of this project', path: pathOf(p.name, k), read: (b) => { const d = X.readPatch(b); if (d) X.setName(d, `Synth ${k + 1}`); return d; }, key: 'patch', page: 'Patch' })),
    projectFiles: () => Object.fromEntries(demos().slice(0, 3).map((d, k) => [`${k}${EXT}`, X.writePatch(d)])),
    demo: (g) => F.setCard(g, F.memoryCard(Object.fromEntries(demos().map((d) => [`${X.engineOf(d).name}/${X.nameOf(d)}`, X.writePatch(d)])))),
  };
  return { ...more, cardOpts, useInProject };
}
/** A patch with some values changed, for a demo. */
export const demoPatch = (X, id, name, edit = {}) => { const d = X.setName(X.initPatch(id), name), e = X.engineOf(d); for (const [n, v] of Object.entries(edit)) X.setValue(d, e.specs.findIndex((s) => s.name === n), v); return d; };

// ------------------------------------------------------------------ the Play+
/** The settings of a project with a patch in one of its synths. */
export function inProject(settings, k, d) {
  const o = Uint8Array.from(settings), at = SYNTH_AT(k); new DataView(o.buffer).setInt32(at + 8, MODELS.indexOf(PLAY.engineOf(d).name), true); P.setTextAt(o, at + 16, NAME, PLAY.nameOf(d) || 'Init'); return o;
}
export const plusPatches = patchPages({
  id: 'polyend-play-plus', unit: 'Play+', X: PLAY, S: SOUND, toCommon: COMMON.toCommon, fromCommon: COMMON.fromCommon, own: { settingsPath: (p) => C.settingsPath(p.name), read: (b) => P.readProject(b, true), write: P.writeProject, set: inProject },
  about: 'A sound for one of the three synths. Save it to the card, then load it on the Play+. Use in a project puts it into a synth of a project at once.',
  demos: () => [demoPatch(PLAY, 4, 'Two Saws', { 'Tune 2': 12, Detune: 9 }), demoPatch(PLAY, 6, 'Small Kit'), demoPatch(PLAY, 7, 'Bent', { Warp: 0.4 }), demoPatch(PLAY, 1, 'Rubber', { Cutoff: 700 }), demoPatch(PLAY, 2, 'Wide', { Fatness: 0.6 })],
});
export const { cardOpts, useInProject } = plusPatches;
