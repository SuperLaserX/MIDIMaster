// The Pattern list page of the RX5, RX11 and RX21: patterns and songs as tables, with what the groove pages do not show, copy and clear.
// Every edit waits in the editor until Send (yamaha-rx.js). u.lists: { patterns, songs }: [[heading, (pick, item, set, ctx, name) -> element]]; pick.text(value, length, title, set): a text box
import { h, clear, formDialog, shortNote, toast } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { batchBar } from '../generic/views/groove-common.js';
import { each, pad2, placed } from './yamaha-rx.js';

const lists = new Map();
const pick = (options, value, title, set) => { const s = h('select', { title, 'aria-label': title, onchange: () => set(Number(s.value)) }, options.map(([v, l]) => h('option', { value: v }, l))); s.value = String(value); return s; };

pick.text = (value, max, title, set) => h('input', { type: 'text', value, maxlength: max, size: max, title, 'aria-label': title, onchange: (e) => set(e.target.value) });

export function listsPage(root, g, def, R) {
  const { u, F } = R, st = R.stateOf(g), list = lists.get(u.id) ?? lists.set(u.id, { tab: 'patterns', all: false, scroll: 0 }).get(u.id);
  const bar = batchBar(g, def), body = h('div'), top = h('div.obj-top.groove-top'), name = (kind, i) => (kind === 'patterns' ? pad2(i) : u.songText(i));
  root.append(top, bar, body);
  const put = (kind, i, x) => { R.keep(st, kind, i, x); g.emit('groove-batch', { reload: true }); };
  /** A pattern of another length or grid: its hits stay where they are, those after the new end go. */
  function reshape(i, patch) {
    const was = R.item(st, 'patterns', i), now = { ...was, ...patch }, hits = F.hitsOf(was), lost = hits.filter((x) => x.tick >= F.patternTicks(now)).length;
    if (lost) toast(`${lost} hits after the new end were left out.`, 'warn', 4000);
    put('patterns', i, hits.length ? F.withHits(now, hits) : now);
  }
  async function copyTo(kind) {
    const isP = kind === 'patterns', own = each(isP ? R.own : F.SONGS, (i) => ({ value: String(i), label: placed(name(kind, i), isP ? R.patternText(st, i) : R.songState(st, i)) }));
    const from = isP ? [...own, ...each(F.PATTERNS - R.own, (i) => ({ value: String(R.own + i), label: placed(String(R.own + i), 'preset') }))] : own;
    const r = await formDialog(isP ? 'Copy a pattern' : 'Copy a song', [{ key: 'from', label: 'From', type: 'select', value: '0', options: from }, { key: 'to', label: 'To', type: 'select', value: '0', options: own }], 'Copy');
    if (!r) return;
    const x = isP ? R.patternAt(st, Number(r.from)) : R.item(st, kind, Number(r.from));
    if (!x) { toast(u.presets.none, 'warn', 5000); return; }
    put(kind, Number(r.to), structuredClone(x));
  }
  function row(kind, i) {
    const x = R.item(st, kind, i), n = name(kind, i), isP = kind === 'patterns';
    if (!R.inUse(kind, x) && !list.all && !R.edits(st)[kind].has(i)) return null;
    const set = (patch) => (isP ? reshape(i, patch) : put(kind, i, { ...x, ...patch })), hits = isP ? F.hitsOf(x).length : 0;
    return h('tr', h('td.mono', n), ...u.lists[kind].map(([, cell]) => h('td', cell(pick, x, set, g.ctx, `${isP ? 'pattern' : 'song'} ${n}`))),
      h('td', isP ? (hits ? String(hits) : 'none') : x.rows.length ? String(x.rows.length) : 'none'),
      h('td', h('button.icon-btn', { type: 'button', 'aria-label': `Clear ${isP ? 'pattern' : 'song'} ${n}`, title: `Clear ${isP ? 'pattern' : 'song'} ${n} (Send writes it; Undo above brings it back)`, onclick: () => put(kind, i, isP ? F.emptyPattern() : F.emptySong()) }, icon('eraser'))));
  }
  function render() {
    clear(top); clear(body);
    const kind = list.tab, isP = kind === 'patterns';
    top.append(h('h1', 'Pattern list'),
      h('div.tabs', [['patterns', 'Patterns'], ['songs', 'Songs']].map(([k, l]) => h(`button${k === kind ? '.active' : ''}`, { type: 'button', onclick: () => { list.tab = k; list.scroll = 0; render(); } }, l))),
      h('button.btn.small', { onclick: () => copyTo(kind), title: isP ? 'Copy a pattern into another place' : 'Copy a song into another place' }, 'Copy...'),
      h('label.small', { title: 'Show the empty places too' }, h('input', { type: 'checkbox', checked: list.all, onchange: (e) => { list.all = !!e.target.checked; render(); } }), ' Show empty'),
      shortNote(u.texts.lists));
    const rows = each(isP ? R.own : F.SONGS, (i) => row(kind, i)).filter(Boolean);
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { list.scroll = wrap.scrollTop; } }, h('table.list.kit-table.tight',
      h('thead', h('tr', ['No.', ...u.lists[kind].map(([t]) => t), isP ? 'Hits' : 'Rows', ''].map((t) => h('th', t)))), h('tbody', rows)));
    body.append(h('div.card.wide', rows.length ? wrap : h('p.muted', st.copy ? 'All empty.' : `Not read yet: Get all reads the ${u.name}.`)));
    setTimeout(() => { if (list.scroll) wrap.scrollTop = list.scroll; }, 0);
  }
  const off = g.on('groove-batch', render);
  render();
  return { destroy() { off?.(); bar.destroy?.(); } };
}
