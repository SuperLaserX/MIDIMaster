// The HR-16's Pattern list page: the 100 patterns and 100 songs as tables (they have no names on the unit: length, hits
// and the drum set's kick and snare tell them apart), copy and clear. Every edit is kept in the editor until Send
// (alesis-hr16-common.js, def.groove.batch).
import { h, clear, formDialog, shortNote, toast } from '../../core/ui/dom.js';
import { batchBar } from '../generic/views/groove-common.js';
import * as M from './alesis-hr16-memory.js';
import * as S from './alesis-hr16-model.js';

const list = { tab: 'patterns', all: false, scroll: 0 };

export function listsPage(root, g, def, k) {
  const st = S.stateOf(g);
  const bar = batchBar(g, def);
  const body = h('div');
  const top = h('div.obj-top.groove-top');
  root.append(top, bar, body);
  const put = (what, i, bytes) => { S.keep(st, what, i, bytes); g.emit('groove-batch', { reload: true }); };
  const itemAt = (what, i) => (what === 'patterns' ? S.patternAt(st, i) : S.songAt(st, i));
  const word = (what, b) => (what === 'patterns' ? S.patternWord(b) : S.songWord(b));

  async function copyTo(what) {
    const own = Array.from({ length: 100 }, (_, i) => ({ value: String(i), label: `${S.pp2(i)}  ${word(what, itemAt(what, i))}` }));
    const r = await formDialog(what === 'patterns' ? 'Copy a pattern' : 'Copy a song', [{ key: 'from', label: 'From', type: 'select', value: '0', options: own }, { key: 'to', label: 'To', type: 'select', value: '0', options: own }], 'Copy');
    if (!r) return;
    const bytes = itemAt(what, Number(r.from));
    if (!bytes) { toast('That one is empty.', 'warn', 3000); return; }
    put(what, Number(r.to), Uint8Array.from(bytes));
  }
  const clearBtn = (what, i, name) => h('button.btn.small.ghost', { title: `Clear ${name} (Send writes it; Undo above brings it back)`, onclick: () => put(what, i, null) }, 'Clear');

  function patternRow(i) {
    const b = S.patternAt(st, i);
    if (!b) return list.all ? h('tr', h('td.mono', S.pp2(i)), h('td.muted', { colSpan: 4 }, 'empty')) : null;
    const p = M.decodePattern(b);
    return h('tr', h('td.mono', S.pp2(i)), h('td', String(p.beats)), h('td', String(p.hits.length)), h('td', S.setTitle(k, p.set)), h('td', clearBtn('patterns', i, `pattern ${S.pp2(i)}`)));
  }
  function songRow(i) {
    const b = S.songAt(st, i);
    if (!b) return list.all ? h('tr', h('td.mono', S.pp2(i)), h('td.muted', { colSpan: 3 }, 'empty')) : null;
    const s = M.decodeSong(b), first = s.steps.slice(0, 12).map((x) => S.pp2(x.pattern)).join(' ');
    return h('tr', h('td.mono', S.pp2(i)), h('td', String(s.steps.length)), h('td', `${first}${s.steps.length > 12 ? ' ...' : ''}`), h('td', clearBtn('songs', i, `song ${S.pp2(i)}`)));
  }
  function render() {
    clear(top); clear(body);
    const isP = list.tab === 'patterns';
    top.append(h('h1', 'Pattern list'),
      h('div.tabs', [['patterns', 'Patterns'], ['songs', 'Songs']].map(([key, l]) => h(`button${key === list.tab ? '.active' : ''}`, { type: 'button', onclick: () => { list.tab = key; list.scroll = 0; render(); } }, l))),
      h('button.btn.small', { onclick: () => copyTo(list.tab), title: isP ? 'Copy a pattern with its drum set into another place' : 'Copy a song into another place' }, 'Copy...'),
      h('label.small', { title: 'Show the empty places too' }, h('input', { type: 'checkbox', checked: list.all, onchange: (e) => { list.all = !!e.target.checked; render(); } }), ' Show empty'),
      shortNote('Copy and clear. The hits are edited on the Pattern page, the drum sets on the Drum set page, the steps on the Song page. Nothing is written until Send.'));
    const rows = Array.from({ length: 100 }, (_, i) => (isP ? patternRow(i) : songRow(i))).filter(Boolean);
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { list.scroll = wrap.scrollTop; } }, h('table.list.kit-table',
      h('thead', h('tr', (isP ? ['No.', 'Beats', 'Hits', 'Drum set: kick / snare', ''] : ['No.', 'Steps', 'Patterns', '']).map((t) => h('th', t)))), h('tbody', rows)));
    body.append(h('div.card.wide', rows.length ? wrap : h('p.muted', st.copy ? 'All empty.' : 'Not read yet: Get all reads the unit.')));
    setTimeout(() => { if (list.scroll) wrap.scrollTop = list.scroll; }, 0);
  }
  const off = g.on('groove-batch', render);
  render();
  return { destroy() { off?.(); bar.destroy?.(); } };
}
