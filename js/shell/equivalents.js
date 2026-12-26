// The Head Library's "Equivalents" card: the user's own groups of names that mean the same feature
// (core/mainlib/aliases.js), saved as aliases.json in the library folder (MainLibrary.setAliases). A group
// either adds names to a built-in feature ("Union Saw" = Super saw) or makes its names one ("FEEDBACK OSC" =
// "SAW", what "Always use this" in a translation choice adds). The built-in names can be looked up below.

import { h, clear, badge } from '../core/ui/dom.js';
import { KINDS, FEATURES, NAMING_LABEL, feature, canonicalOf, cleanGroups } from '../core/mainlib/aliases.js';

const KIND_CHOICES = [...KINDS, ['other', 'Other names']];

/**
 * lib: the Head Library; guard(fn, context): the page's error wrapper; onClose(): hide the card.
 * Returns {el, render()}. The rows being edited are kept as a draft, so a group that is not complete
 * yet (one name and no feature) stays on screen; only complete groups are saved.
 */
export function equivalentsCard(lib, { guard = (fn) => fn, onClose = null } = {}) {
  const el = h('div.card.col.ml-equiv');
  const st = { draft: null, kind: 'osc-wave', look: '' };
  const save = guard(async () => { await lib.setAliases(st.draft); }, 'Equivalents');

  function render() {
    st.draft ??= lib.aliases();
    const where = lib.state === 'none' ? 'Kept in this browser until you select a library folder.' : `Saved in ${lib.folderName || 'the library folder'}/aliases.json.`;
    clear(el).append(
      h('div.card-head.row',
        h('h2.grow', 'Equivalents', h('span.small.muted', ` ${cleanGroups(st.draft).length}`)),
        h('button.btn.small', { title: 'A new group of names', onclick: () => { st.draft.push({ kind: 'osc-wave', names: [] }); render(); } }, 'Add group'),
        onClose ? h('button.btn.small', { onclick: onClose }, 'Close') : null),
      h('div.small.muted', { title: `MIDIMaster uses these names when it translates a patch for another model. The report shows them as the same feature, and they answer open choices. ${where}` },
        'Names that different models use for the same feature.'),
      st.draft.length ? h('div.table-wrap', h('table.list.stacked.ml-equiv-table',
        h('thead', h('tr', h('th', 'Kind'), h('th', { title: 'The built-in feature these names stand for. None: the names only mean the same as each other.' }, 'Feature'), h('th', 'Names'), h('th', ''))),
        h('tbody', st.draft.map((g, i) => row(g, i))))) : h('div.empty', 'No groups yet. Click Add group, or use "Always use this" in a translation choice.'),
      builtInTable());
  }

  function row(g, i) {
    const kindSel = h('select', { title: 'What the names are', onchange: () => { g.kind = kindSel.value; if (g.id && !feature(g.kind, g.id)) delete g.id; changed(); } },
      KIND_CHOICES.map(([v, l]) => h('option', { value: v, selected: v === g.kind }, l)));
    const featSel = h('select', { title: 'The built-in feature these names are', disabled: !FEATURES[g.kind], onchange: () => { if (featSel.value) g.id = featSel.value; else delete g.id; changed(); } },
      h('option', { value: '', selected: !g.id }, 'None: the names mean the same'),
      (FEATURES[g.kind] || []).map((x) => h('option', { value: x.id, selected: x.id === g.id, title: x.about || '' }, x.label)));
    const names = h('wa-tag-input', { size: 'small', placeholder: 'Type a name, then press Enter', value: [...g.names], 'aria-label': 'Names' });
    names.addEventListener('change', () => { g.names = [...(names.value || [])]; changed(); });
    const complete = cleanGroups([g]).length === 1;
    return h('tr',
      h('td', kindSel),
      h('td', featSel),
      h('td.grow.line', names,
        !complete ? h('div.small.c-warn', g.id ? 'Add a name.' : 'Add two names, or select a feature.') : null,
        g.note ? h('div.small.muted', g.note) : null),
      h('td', h('button.btn.small.danger', { title: 'Remove this group', onclick: () => { st.draft.splice(i, 1); changed(); } }, 'Remove')));
  }

  function changed() { render(); save(); }

  /** The built-in names of one kind, and a name lookup. */
  function builtInTable() {
    const kindSel = h('select', { onchange: () => { st.kind = kindSel.value; render(); } }, KINDS.map(([v, l]) => h('option', { value: v, selected: v === st.kind }, l)));
    const look = h('input', { type: 'search', placeholder: 'Look up a name', value: st.look, oninput: () => { st.look = look.value; showHits(); } });
    const hits = h('span.small');
    const showHits = () => {
      clear(hits);
      if (!st.look.trim()) return;
      const found = KINDS.map(([k, l]) => [l, feature(k, canonicalOf(k, st.look))]).filter(([, x]) => x);
      hits.append(found.length ? found.map(([l, x]) => h('span.row', badge(x.label, 'live'), h('span.muted', l))) : h('span.muted', 'Not a known name.'));
    };
    showHits();
    const names = (x) => [
      ...Object.entries(x.names).map(([k, n]) => h('div', h('span.muted', `${NAMING_LABEL[k] || k}: `), n.join(', '))),
      ...st.draft.filter((g) => g.kind === st.kind && g.id === x.id && g.names.length).map((g) => h('div', h('span.muted', 'Yours: '), g.names.join(', '))),
    ];
    const rows = (FEATURES[st.kind] || []).map((x) => h('tr',
      h('td', { title: x.about || '' }, x.label, h('div.small.muted', x.id)),
      h('td.small', names(x))));
    return h('details.ml-equiv-builtin',
      h('summary.small', 'Built-in names'),
      h('div.row', kindSel, look, hits),
      h('div.table-wrap', h('table.list', h('thead', h('tr', h('th', 'Feature'), h('th', 'Names'))), h('tbody', rows))));
  }

  return { el, render };
}
