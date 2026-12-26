// "Import from Head Library": pick patches the open device can load (its own, or another model's
// through the translators) and hand them to the send dialog (load into the editor, send to the edit
// buffer, or store into memory slots). Used by the editor pages (only that page's object) and by the
// Branch Library (any object).

import { h, clear, toast, dialog } from '../../../core/ui/dom.js';
import { CATEGORY_LABEL } from '../../../core/mainlib/categories.js';
import { filterRows, filterBar, kindLabel } from '../../../core/ui/mainlib.js';
import { fitFor, sendToDevice } from '../sendto.js';

const PAGE = 150;
// performances (and combinations, multis) are not offered by the Branch Library's import: sounds only there
const PERFORMANCE_KINDS = ['performance', 'combination', 'multi'];

/** g: the device module; obj: limit to rows that load into this object (null: any object but performances). */
export async function importFromMainLibrary(g, obj = null) {
  let lib;
  try { lib = await g.host.shell.mainLibrary(); } catch (err) { toast(`The Head Library could not be opened: ${err.message}`, 'bad'); return; }
  const rows = (await lib.allRows()).filter((r) => { const m = fitFor(g, r); return m?.obj && (obj ? m.obj === obj : !PERFORMANCE_KINDS.includes(r.kind)); });
  const what = obj ? `${obj.label.toLowerCase()} page` : g.entry.model;
  if (!rows.length) {
    toast(`Nothing in the Head Library loads into the ${what}${lib.subs().length ? '' : ' (it is empty: import files on the Head Library page)'}.`, 'warn', 6000);
    return;
  }
  const st = { f: { q: '', sub: '', device: '', type: '', category: '', kind: '' }, limit: PAGE, picked: new Set() };
  const key = (r) => `${r.sub}/${r.id}`;
  const subs = lib.subs();
  const subName = new Map(subs.map((s) => [s.id, s.name]));
  const list = h('div');
  const count = h('div.small.muted');
  const bar = h('div');
  const showCount = () => { count.textContent = `${st.picked.size} selected. One patch goes to the edit buffer (or the editor); several are stored into memory slots one after another.`; };
  const draw = () => {
    const shown = filterRows(rows, st.f);
    const page = shown.slice(0, st.limit);
    const boxes = new Map(); // row key -> [checkbox, tr]
    const all = h('input', { type: 'checkbox', title: 'Select all shown', checked: !!shown.length && shown.every((r) => st.picked.has(key(r))),
      onchange: () => { for (const r of shown) { if (all.checked) st.picked.add(key(r)); else st.picked.delete(key(r)); } sync(); } });
    // ticking a row updates it where it is: the list is not drawn again, so it keeps its scroll position
    const sync = () => {
      for (const [k, [box, tr]] of boxes) { box.checked = st.picked.has(k); tr.classList.toggle('sel', box.checked); }
      all.checked = !!shown.length && shown.every((r) => st.picked.has(key(r)));
      showCount();
    };
    const toggle = (k, on) => { if (on) st.picked.add(k); else st.picked.delete(k); sync(); };
    clear(list).append(page.length ? h('div.table-wrap.ml-table', h('table.list',
      h('thead', h('tr', h('th', all), h('th', 'Name'), h('th.roomy', 'Category'), h('th.roomy', 'From'), h('th.roomy', 'Kind'), h('th', 'Loads as'))),
      h('tbody', page.map((r) => {
        const m = fitFor(g, r);
        const k = key(r);
        const box = h('input', { type: 'checkbox', checked: st.picked.has(k), onclick: (ev) => ev.stopPropagation(), onchange: () => toggle(k, box.checked) });
        const tr = h('tr' + (st.picked.has(k) ? '.sel' : ''), { onclick: () => toggle(k, !st.picked.has(k)) },
          h('td', box), h('td', r.name, h('div.small.muted', subName.get(r.sub) || ''), h('div.brief.small.muted', [CATEGORY_LABEL[r.category] || r.category, r.model, kindLabel(r.kind)].filter(Boolean).join(', '))),
          h('td.small.roomy', CATEGORY_LABEL[r.category] || r.category), h('td.small.roomy', r.model), h('td.small.roomy', kindLabel(r.kind)),
          h('td', m.mode === 'native' ? h('span.badge.live', m.obj.label) : h('span.badge.ram', { title: `From the ${r.model} through the shared synth model` }, `${m.obj.label}, translated`)));
        boxes.set(k, [box, tr]);
        return tr;
      })))) : h('div.empty', 'Nothing matches.'),
    shown.length > page.length ? h('button.btn.small', { onclick: () => { const top = list.querySelector?.('.ml-table')?.scrollTop ?? 0; st.limit += PAGE * 3; draw(); const t = list.querySelector?.('.ml-table'); if (t) t.scrollTop = top; } }, `Show more (${shown.length - page.length} not shown)`) : null);
    showCount();
  };
  clear(bar).append(filterBar(rows, st.f, () => { st.limit = PAGE; draw(); }, { subs }));
  draw();
  const ok = await dialog(`Import into the ${what} from the Head Library`, h('div.col.ml-pick', bar, list, count), [
    { label: 'Cancel', value: false }, { label: 'Next...', value: true, primary: true }]);
  if (!ok) return;
  const chosen = rows.filter((r) => st.picked.has(key(r)));
  if (!chosen.length) { toast('Nothing was selected.', 'warn'); return; }
  await sendToDevice(g, lib, chosen);
}
