// The SR-16's Pattern list page: the 100 user patterns and 100 songs as tables, with what the groove pages do not
// show (a pattern's name and drum set, a song's name), copy and clear. Every edit is kept in the editor until Send
// (alesis-sr16.js, def.groove.batch).
import { h, clear, formDialog, shortNote, toast } from '../../core/ui/dom.js';
import { charRange, nameInput } from '../generic/namefield.js';
import { batchBar } from '../generic/views/groove-common.js';
import * as M from './alesis-sr16-memory.js';
import * as S from './alesis-sr16-model.js';

const NAME = { length: 8, chars: charRange(32, 126), help: 'The characters of the SR-16\'s display' };
const list = { tab: 'patterns', all: false, scroll: 0 };
const KITS = S.setValues().map((k) => [k, `${S.setText(k)} set`]);

export function listsPage(root, g, def) {
  const st = S.stateOf(g);
  const bar = batchBar(g, def);
  const body = h('div');
  const top = h('div.obj-top.groove-top');
  root.append(top, bar, body);
  const changed = () => g.emit('groove-batch', { reload: true });
  const put = (kind, i, bytes) => { S.keep(st, kind, i, bytes); changed(); };
  const editPattern = (i, patch) => put('patterns', i, M.encodePattern({ ...M.decodePattern(S.patternAt(st, i)), ...patch }));
  const editSong = (i, patch) => put('songs', i, M.encodeSong({ ...M.decodeSong(S.songAt(st, i)), ...patch }));

  async function copyTo(kind) {
    const isP = kind === 'patterns';
    const own = Array.from({ length: 100 }, (_, i) => ({ value: String(i), label: isP ? `User ${S.patternLabel(i)} ${S.patternName(S.patternAt(st, i))}` : `Song ${S.pp2(i)} ${S.songName(S.songAt(st, i))}` }));
    const from = isP ? [...own, ...Array.from({ length: 100 }, (_, i) => ({ value: String(100 + i), label: `Preset ${S.patternLabel(i)} ${S.patternName(S.presetPattern(i))}` }))] : own;
    const r = await formDialog(isP ? 'Copy a pattern' : 'Copy a song', [{ key: 'from', label: 'From', type: 'select', value: isP ? '100' : '0', options: from }, { key: 'to', label: 'To', type: 'select', value: '0', options: own }], 'Copy');
    if (!r) return;
    const bytes = isP ? S.refBytes(st, Number(r.from)) : S.songAt(st, Number(r.from));
    if (!bytes) { toast('That one is empty.', 'warn', 3000); return; }
    put(kind, Number(r.to), Uint8Array.from(bytes));
  }
  const clearBtn = (kind, i, what) => h('button.btn.small.ghost', { title: `Clear ${what} (Send writes it; Undo above brings it back)`, onclick: () => put(kind, i, null) }, 'Clear');

  function patternRow(i) {
    const b = S.patternAt(st, i);
    if (!b) return list.all ? h('tr', h('td.mono', S.patternLabel(i)), h('td.muted', { colSpan: 5 }, 'empty')) : null;
    const p = M.decodePattern(b);
    const sel = h('select', { title: 'The drum set the pattern brings (SET MODE on PATT)', onchange: () => editPattern(i, { kit: Number(sel.value) }) }, KITS.map(([v, l]) => h('option', { value: v }, l)));
    sel.value = String(p.kit);
    return h('tr', h('td.mono', S.patternLabel(i)), h('td', nameInput(NAME, p.name.trimEnd(), (t) => editPattern(i, { name: t }), { label: `Name of pattern ${S.patternLabel(i)}` })),
      h('td', sel), h('td', String(p.beats)), h('td', `${p.main.length} / ${p.fill.length}`), h('td', clearBtn('patterns', i, `pattern ${S.patternLabel(i)}`)));
  }
  function songRow(i) {
    const b = S.songAt(st, i);
    if (!b) return list.all ? h('tr', h('td.mono', S.pp2(i)), h('td.muted', { colSpan: 4 }, 'empty')) : null;
    const s = M.decodeSong(b);
    return h('tr', h('td.mono', S.pp2(i)), h('td', nameInput(NAME, s.name.trimEnd(), (t) => editSong(i, { name: t }), { label: `Name of song ${S.pp2(i)}` })),
      h('td', String(s.tempo)), h('td', String(s.steps.length)), h('td', clearBtn('songs', i, `song ${S.pp2(i)}`)));
  }
  function render() {
    clear(top); clear(body);
    const isP = list.tab === 'patterns';
    top.append(h('h2', 'Pattern list'),
      h('div.tabs', [['patterns', 'Patterns'], ['songs', 'Songs']].map(([k, l]) => h(`button${k === list.tab ? '.active' : ''}`, { type: 'button', onclick: () => { list.tab = k; list.scroll = 0; render(); } }, l))),
      h('button.btn.small', { onclick: () => copyTo(list.tab), title: isP ? 'Copy a user or preset pattern into a user pattern' : 'Copy a song into another place' }, 'Copy...'),
      h('label.small', { title: 'Show the empty places too' }, h('input', { type: 'checkbox', checked: list.all, onchange: (e) => { list.all = !!e.target.checked; render(); } }), ' Show empty'),
      shortNote('Names, drum sets, copy and clear. The hits are edited on the Pattern page, the steps on the Song page. Nothing is written until Send.'));
    const rows = Array.from({ length: 100 }, (_, i) => (isP ? patternRow(i) : songRow(i))).filter(Boolean);
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { list.scroll = wrap.scrollTop; } }, h('table.list.kit-table',
      h('thead', h('tr', (isP ? ['No.', 'Name', 'Drum set', 'Beats', 'Hits main / fill', ''] : ['No.', 'Name', 'Tempo', 'Steps', '']).map((t) => h('th', t)))), h('tbody', rows)));
    body.append(h('div.card.wide', rows.length ? wrap : h('p.muted', st.copy ? 'All empty.' : 'Not read yet: Get all reads the SR-16. Or copy a preset pattern here.')));
    setTimeout(() => { if (list.scroll) wrap.scrollTop = list.scroll; }, 0);
  }
  const off = g.on('groove-batch', render);
  render();
  return { destroy() { off?.(); bar.destroy?.(); } };
}
