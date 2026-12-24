// "Set on the unit first": the settings a device needs that only its own panel can make, as a box on its Connect page.
//
// A definition's `unitSetup` (optional) is a list of items (or a function of nothing giving one):
//   name      the setting as the unit shows it ('MIDI SysEx', 'Memory Protect')
//   value     what to set it to, as the unit shows it ('On')
//   where     the exact buttons or pages to it; left out when they are not known for certain (never guessed)
//   need      what works only with it, short, read after "Needed for" ('Store.', 'everything this editor reads.')
//   required  true: the editor, or a main part of it (reading sounds), cannot work without it. Left out: only the functions `need` names
//   when      optional: when it applies ('on the MIDI sockets', 'OS 2 and later')
//   more      optional: details, behind "More"
// where, need, more and when are our words: {up}, {down}, {left}, {right}, {plus}, {minus}, {play}, {stop} ... put a small
// icon beside the word after it ("PAGE {right} twice"; ../../core/ui/inline-icons.js). name and value are the unit's: shown as written.
// Only settings the editor cannot make itself over MIDI. Families share theirs in ../defs/unit-setup-common.js.
// An editor that needs nothing has no `unitSetup` and is on the NONE list of tests/unit-setup.test.js.

import { h } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { rich } from '../../core/ui/inline-icons.js';

export const SETUP_TITLE = 'Set on the unit first';
const OPTIONAL_TITLE = 'For some functions';

/** The items of a definition, the required ones first. */
export function setupItems(def) {
  const list = def?.unitSetup || [];
  return [...list.filter((x) => x.required), ...list.filter((x) => !x.required)];
}

/** For a message about a device that did not answer: where to look, or '' when nothing has to be set for an answer. */
export const setupHint = (def) => (setupItems(def).some((x) => x.required) ? ` See "${SETUP_TITLE}" on the Connect page.` : '');

function row(x) {
  const need = `Needed for ${x.need}`;
  return h('li',
    h('div.unit-setup-line', h('b', x.name), h('span.unit-setup-value', x.value), x.when ? h('span.small.muted', rich(x.when)) : null),
    x.where ? h('div.unit-setup-where', rich(x.where)) : null,
    x.more
      ? h('details.note-more.small.muted', h('summary', rich(need)), h('div', rich(x.more)))
      : h('div.small.muted', rich(need)));
}

/** The box, or null for a device that needs nothing. */
export function unitSetupBox(def) {
  const items = setupItems(def);
  if (!items.length) return null;
  const required = items.filter((x) => x.required);
  const optional = items.filter((x) => !x.required);
  return h('div.card.col.unit-setup',
    h('div.card-title', icon('sliders'), h('h2', SETUP_TITLE)),
    required.length ? h('ul', required.map(row)) : null,
    optional.length ? h('div.unit-setup-group', OPTIONAL_TITLE) : null,
    optional.length ? h('ul', optional.map(row)) : null);
}
