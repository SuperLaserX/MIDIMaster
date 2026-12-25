// The Head Library, copy and paste for one editor page (UX report, U6): the items of the "Library" menu in the
// page head (views/editor.js).
//  - Save to Head Library: one click. The first save makes the sub-library "[model] sounds"; later saves go into it.
//    The message has Open (the sub-library on the Head Library page) and Undo (the patch is removed again).
//  - Save to Head Library as...: the sub-library is asked.
//  - Load from Head Library...: the pick dialog (mainlib-pick.js).
//  - Copy / Paste: the page's sound is kept for this session (its own data and the shared model). Paste goes
//    through the send dialog as a load does: into the page, or to the edit buffer, with the questions a send has.
//    A sound of another model goes through its translator. Paste never stores in a memory slot.
// Nothing here sends by itself.

import { h, toast } from '../../../core/ui/dom.js';
import { icon } from '../../../core/ui/icons.js';
import { chooseSub, kindLabel } from '../../../core/ui/mainlib.js';
import { deviceRef, indexRow } from '../../../core/mainlib/format.js';
import { savePageState } from '../../../core/settings.js';
import { patchFromObject } from '../../patches.js';
import { fitFor, fitObject, sendToDevice } from '../sendto.js';
import { importFromMainLibrary } from './mainlib-pick.js';

const CLIP_SUB = ':copied'; // where the send dialog finds the copied sound (no sub-library has this id)
let clip = null; // {patch, row}: what was copied last, for this session

/** What was copied last ({patch, row}), or null. */
export const copiedSound = () => clip;
/** Forget what was copied. */
export function clearCopied() { clip = null; }

/** The name of the sub-library that "Save to Head Library" uses for a model. */
export const soundsSubName = (entry) => `${entry.model} sounds`;

const patchOf = (g, obj, data) => patchFromObject(g.entry, g.def, obj, data, { source: { file: `${g.entry.model} editor`, slot: obj.label } });

async function library(g) {
  try { return await g.host.shell.mainLibrary(); } catch (err) { toast(`The Head Library could not be opened: ${err.message}`, 'bad'); return null; }
}

/** Why the page holds nothing to save or copy yet (a text), or '' when it does. */
function nothingYet(g, obj, data) {
  if (g.loadedKeys?.has(obj.key)) return '';
  // not read and not loaded: the default values count once one of them was changed
  const d = data, init = obj.init?.();
  if (d && init && (d.length !== init.length || init.some((v, i) => v !== d[i]))) return '';
  return `The page shows default values. Read the ${obj.label.toLowerCase()} or load one first.`;
}

/**
 * Save the page's data as one Head Library patch. ask: the sub-library is asked; else it goes into "[model] sounds"
 * (made by the first save). Returns {sub, id} or null.
 */
export async function saveSound(g, obj, data, { ask = false } = {}) {
  const lib = await library(g);
  if (!lib) return null;
  const patch = patchOf(g, obj, data);
  const name = soundsSubName(g.entry);
  const own = lib.subs().filter((s) => s.device?.id === g.entry.id);
  let sub = null;
  if (ask) sub = await chooseSub(lib, 'Save to the Head Library', { name, okLabel: 'Save', note: `${kindLabel(patch.kind)} "${patch.name}" of the ${g.entry.model}.`, device: g.entry, preferNew: !own.length });
  else sub = own.find((s) => s.name === name)?.id || await lib.createSub(name, { device: deviceRef(g.entry) });
  if (!sub) return null;
  await lib.addPatches(sub, [patch], []);
  const subName = lib.subs().find((s) => s.id === sub)?.name || name;
  toast(`Saved "${patch.name}" in "${subName}".`, 'good', 6000, { actions: [
    { label: 'Open', title: 'Show this sub-library on the Head Library page', run: () => { savePageState('mainlibFilter', { sub }); g.host.shell.go?.('#/library'); } },
    { label: 'Undo', title: 'Remove the patch from the Head Library again', run: async () => { await lib.deletePatch(sub, patch.id); toast(`Removed "${patch.name}" from the Head Library.`, 'info'); } },
  ] });
  return { sub, id: patch.id };
}

/** Keep the page's data for this session. */
export function copySound(g, obj, data) {
  const patch = patchOf(g, obj, data);
  clip = { patch, row: { ...indexRow(patch), sub: CLIP_SUB } };
  toast(`Copied "${patch.name}". Paste it on another page or device.`, 'good');
  return clip;
}

/** {ok, text}: whether what was copied loads into this page, and the tooltip that says so. */
export function pasteState(g, obj) {
  if (!clip) return { ok: false, text: 'Nothing is copied yet. Use Copy on an editor page first.' };
  const from = `"${clip.patch.name}" (${kindLabel(clip.patch.kind).toLowerCase()} of the ${clip.patch.device.model})`;
  const m = fitObject(g, clip.row, obj) || fitFor(g, clip.row);
  if (m?.obj !== obj) return { ok: false, text: `${from} does not load into this page.` };
  return { ok: true, mode: m.mode, text: `${from}${m.mode === 'translate' ? ', through the translator' : ''}. It goes into the page or to the edit buffer. Nothing is stored.` };
}

/** What was copied, through the send dialog: into the page or to the edit buffer. */
export async function pasteSound(g, obj) {
  if (!clip || !pasteState(g, obj).ok) return;
  const lib = await library(g);
  if (!lib) return;
  const { patch, row } = clip;
  // the send dialog reads its patches from the library: the copied one stands in under a sub-library of its own
  const view = new Proxy(lib, { get(t, k) {
    if (k === 'getPatch') return async (sub, id) => (sub === CLIP_SUB ? patch : t.getPatch(sub, id));
    if (k === 'updatePatch') return async (sub, p) => (sub === CLIP_SUB ? null : t.updatePatch(sub, p));
    const v = t[k];
    return typeof v === 'function' ? v.bind(t) : v;
  } });
  await sendToDevice(g, view, [row], { obj, noStore: true });
}

/**
 * The buttons of one page: {groups: [[save, saveAs, load], [copy, paste]], sync()}. data(): the page's data now.
 * load: the page takes a sound (not a read-only object). sync() sets what is disabled and the tooltips: call it
 * when the menu opens.
 */
export function soundMenu(g, obj, data, { load = true } = {}) {
  const what = obj.label.toLowerCase(), model = g.entry.model;
  const run = (fn, context) => () => Promise.resolve().then(fn).catch((err) => g.error(err, context));
  const tips = new Map();
  const btn = (name, label, tip, onclick) => { const b = h('button.btn', { type: 'button', title: tip, onclick }, icon(name), label); tips.set(b, tip); return b; };
  const save = btn('inbox', 'Save to Head Library', `Keep the ${what} in the Head Library, in "${soundsSubName(g.entry)}"`, run(() => saveSound(g, obj, data()), 'Save to Head Library'));
  const saveAs = btn('inbox', 'Save to Head Library as...', `Keep the ${what} in the Head Library: select the sub-library`, run(() => saveSound(g, obj, data(), { ask: true }), 'Save to Head Library'));
  const loadBtn = load ? btn('database', 'Load from Head Library...', 'Load a Head Library patch into this page, send it to the edit buffer, or store it. A patch of another model goes through its translator.', run(() => importFromMainLibrary(g, obj), 'Load from Head Library')) : null;
  const copy = btn('copy', `Copy ${what}`, `Keep the ${what} for this session, to paste it on another page or device`, () => { try { copySound(g, obj, data()); } catch (err) { g.error(err, `Copy ${what}`); } });
  const paste = load ? btn('paste', `Paste ${what}`, '', run(() => pasteSound(g, obj), `Paste ${what}`)) : null;
  const sync = () => {
    const why = nothingYet(g, obj, data());
    for (const b of [save, saveAs, copy]) { b.disabled = !!why; b.setAttribute('title', why || tips.get(b)); }
    if (paste) { const p = pasteState(g, obj); paste.disabled = !p.ok; paste.setAttribute('title', p.text); }
  };
  sync();
  return { groups: [[save, saveAs, loadBtn].filter(Boolean), [copy, paste].filter(Boolean)], sync, save, saveAs, load: loadBtn, copy, paste, model };
}
