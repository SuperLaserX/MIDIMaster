// Open choices of a translation (devices/patches.js): values a translator could not move one-to-one
// (a SUPER SAW on an instrument without one). The load / send dialogs list them, each with the
// suggestion first, the other targets and "None (decide later)"; "Always use this" adds the pair to
// the user's Equivalents (core/mainlib/aliases.js), so the same choice is made by itself next time.
// A None stays open: the Head Library patch keeps its decisions per device (patch.choices) and shows a
// badge, and the editor page it was loaded into shows a notice until it is set (openChoicesNotice).

import { h, toast, dialog, badge } from '../../../core/ui/dom.js';
import { applyChoices, setChoices } from '../../patches.js';

const NONE = '__none__';
const SOURCE = { stored: 'chosen before', equivalent: 'from your Equivalents', answer: '' };

/** The options in dialog order: the suggestion first, then the others as the translator gave them. */
const ordered = (c) => {
  const opts = c.options || [];
  const sug = opts.find(([v]) => v === c.suggested);
  return sug ? [sug, ...opts.filter((o) => o !== sug)] : opts;
};
const labelOf = (c, v) => (c.options || []).find(([x]) => x === v)?.[1] ?? String(v);

/**
 * A form over choices (from objectFromPatch). Returns {el, read()}: read() gives the choices with the
 * values picked (null = None) and `always` where "Always use this" is ticked.
 */
export function choicesForm(choices, { title = true } = {}) {
  const rows = choices.map((c) => {
    const cur = c.value === null ? NONE : String(c.value === undefined ? c.suggested : c.value);
    const sel = h('select', { 'aria-label': c.what, title: `What the ${c.what.toLowerCase()} becomes` },
      ordered(c).map(([v, l]) => h('option', { value: String(v), selected: String(v) === cur }, v === c.suggested ? `${l} (suggested)` : l)),
      h('option', { value: NONE, selected: cur === NONE }, 'None (decide later)'));
    const always = h('input', { type: 'checkbox' });
    const alwaysRow = h('label.row.small', { title: `Adds "${c.wanted}" = the selected value to your Equivalents. MIDIMaster then makes this choice by itself next time.` }, always, 'Always use this');
    const sync = () => { alwaysRow.hidden = sel.value === NONE; };
    sel.addEventListener('change', sync);
    sync();
    const note = SOURCE[c.source];
    const el = h('div.row.ml-choice',
      h('span.grow', h('b', c.what), h('span.muted', ` ${c.wanted}`), note ? h('span.small.muted', ` (${note})`) : null),
      sel, alwaysRow);
    const read = () => {
      const v = sel.value === NONE ? null : (c.options || []).find(([x]) => String(x) === sel.value)?.[0];
      return { ...c, value: v === undefined ? c.suggested : v, source: 'answer', always: sel.value !== NONE && always.checked };
    };
    return { el, read };
  });
  const el = choices.length ? h('div.col.ml-choices',
    title ? h('b.c-warn', { title: 'These values have no one-to-one match on this model. Select one, or select None to decide later. The patch then shows them as open.' }, `Choices (${choices.length})`) : null,
    rows.map((r) => r.el)) : null;
  return { el, read: () => rows.map((r) => r.read()) };
}

/** Groups for the user's Equivalents from the choices with "Always use this" ticked. */
export function alwaysGroups(answered, from = '', to = '') {
  return answered.filter((c) => c.always && c.value !== null).map((c) => ({
    kind: c.kind || 'other', names: [c.wanted, labelOf(c, c.value)], note: `Always use this${from || to ? ` (${from} -> ${to})` : ''}`,
  }));
}

/**
 * After a dialog: write the answers into `data`, keep them in the Head Library patch (when it is known:
 * {lib, sub, patch}) and add "Always use this" pairs to the Equivalents. Returns the open ones.
 */
export async function settleChoices({ lib = null, sub = null, patch = null, deviceId, obj, data, answered, from = '', to = '' }) {
  if (!answered?.length) return [];
  const pending = applyChoices(obj, data, answered);
  if (lib && sub && patch) {
    setChoices(patch, deviceId, answered);
    try { await lib.updatePatch(sub, patch); } catch { /* the patch file is not reachable: the decisions are not kept */ }
  }
  const groups = alwaysGroups(answered, from, to);
  if (lib && groups.length) await lib.addEquivalents(groups);
  return pending;
}

/** "2 open choices" as a badge (the Head Library lists), or null. */
export function openBadge(n, title = '') {
  return n ? badge(`${n} open choice${n === 1 ? '' : 's'}`, 'warn', { title: title || 'Translation choices left for later: open the patch to set them' }) : null;
}

// ------------------------------------------------------------ the editor page
/**
 * Remember the open choices of what was just loaded into an editor object (g.openChoices[obj.key]):
 * {data (the array loaded; a later load or read replaces it), sub, id, name, from, choices}. Called
 * right after g.setObjectData; the page is drawn again with the notice.
 */
export function rememberOpen(g, obj, info) {
  const had = !!g.openChoices?.[obj.key];
  g.openChoices ??= {};
  if (info?.choices?.some((c) => c.value === null)) g.openChoices[obj.key] = { ...info, data: g.objectData?.[obj.key] };
  else delete g.openChoices[obj.key];
  if (had || g.openChoices[obj.key]) g.emit?.('object', obj.key);
}

/** The editor's notice for open choices (null when there are none, or the page holds other data now). */
export function openChoicesNotice(g, obj) {
  const o = g.openChoices?.[obj.key];
  if (!o || o.data !== g.objectData?.[obj.key]) return null;
  const n = o.choices.filter((c) => c.value === null).length;
  if (!n) return null;
  return h('wa-callout.ml-open-choices', { variant: 'warning', size: 'small' },
    h('div.row',
      h('span.grow', { title: o.choices.filter((c) => c.value === null).map((c) => `${c.what}: ${c.wanted}`).join('\n') },
        `${n} open choice${n === 1 ? '' : 's'} from "${o.name}"${o.from ? ` (${o.from})` : ''}.`),
      h('button.btn.small', { onclick: () => chooseInEditor(g, obj).catch((err) => g.error?.(err, 'Open choices')) }, 'Select...')));
}

async function chooseInEditor(g, obj) {
  const o = g.openChoices?.[obj.key];
  if (!o) return;
  const form = choicesForm(o.choices, { title: false });
  const ok = await dialog(`Open choices: "${o.name}"`, h('div.col', h('div.small.muted', `From the ${o.from || 'other model'}. Nothing is sent.`), form.el), [
    { label: 'Cancel', value: false }, { label: 'Set', value: true, primary: true }]);
  if (!ok) return;
  const answered = form.read();
  const data = Uint8Array.from(g.objectData[obj.key]);
  let lib = null;
  let patch = null;
  try { lib = await g.host?.shell?.mainLibrary?.(); patch = lib && o.sub ? await lib.getPatch(o.sub, o.id) : null; } catch { lib = null; }
  const pending = await settleChoices({ lib, sub: o.sub, patch, deviceId: g.entry.id, obj, data, answered, from: o.from, to: g.entry.model });
  g.setObjectData(obj.key, data, { edit: true, key: 'choices', sent: false }); // (a change of the sound; nothing is sent)
  rememberOpen(g, obj, { ...o, choices: answered });
  toast(pending.length ? `${pending.length} choice(s) still open.` : `Set. Nothing was sent: use the page's send button to hear it on the ${g.entry.model}.`, 'info', 5000);
}
