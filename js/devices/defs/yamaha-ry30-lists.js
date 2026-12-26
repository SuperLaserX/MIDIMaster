// The RY30's Pattern list page: the 100 patterns and 20 songs as tables, with what the groove pages do not show (names, meter, quantize,
// a song's own tempo), copy and clear. Every edit is kept in the editor until Send (yamaha-ry30.js, def.groove.batch).
import { h, clear, formDialog, shortNote, toast } from '../../core/ui/dom.js';
import { charRange, nameInput } from '../generic/namefield.js';
import { batchBar } from '../generic/views/groove-common.js';
import * as F from './yamaha-ry30-format.js';
import * as S from './yamaha-ry30-model.js';

const NAME = { length: 6, chars: charRange(32, 125).replace(/\\/g, ''), help: '6 characters of the RY30\'s display' };
const list = { tab: 'patterns', all: false, scroll: 0 };
const GRID = ['1/8', '1/16', '1/32', '1/12', '1/24', '1/48', '1/96'];
const each = (n, f) => Array.from({ length: n }, (_, i) => f(i));

export function listsPage(root, g, def) {
  const st = S.stateOf(g), bar = batchBar(g, def), body = h('div'), top = h('div.obj-top.groove-top');
  root.append(top, bar, body);
  const put = (kind, i, item) => { S.keep(st, kind, i, item); g.emit('groove-batch', { reload: true }); };
  const edit = (kind, i, patch) => put(kind, i, { ...S.itemAt(st, kind, i), ...patch });
  /** Another meter or number of bars: the hits stay where they are, those after the new end go. */
  function reshape(i, patch) {
    const was = S.itemAt(st, 'patterns', i), now = { ...was, ...patch };
    if (was.data) { const hits = F.readPattern(was.data, 0, F.patternTicks(was)).hits, end = F.patternTicks(now), lost = hits.filter((x) => x.tick >= end).length; now.data = F.writePattern(hits, end); if (lost) toast(`${lost} hits after the new end were left out.`, 'warn', 4000); }
    put('patterns', i, now);
  }
  async function copyTo(kind) {
    const isP = kind === 'patterns', own = each(isP ? F.PATTERNS : F.SONGS, (i) => ({ value: String(i), label: isP ? `${F.pad3(i)} ${S.patternName(st, i)}` : `${F.pad2(i)} ${S.songName(st, i)}` }));
    const from = isP && S.firmware.tables() ? [...own, ...each(100, (i) => ({ value: String(100 + i), label: `${100 + i} ${S.patternName(st, 100 + i)}` }))] : own;
    const r = await formDialog(isP ? 'Copy a pattern' : 'Copy a song', [{ key: 'from', label: 'From', type: 'select', value: '0', options: from }, { key: 'to', label: 'To', type: 'select', value: '0', options: own }], 'Copy');
    if (!r) return;
    const item = isP ? S.patternItem(st, Number(r.from)) : S.itemAt(st, kind, Number(r.from));
    if (!item?.data) { toast('That one is empty.', 'warn', 3000); return; }
    put(kind, Number(r.to), { ...item, data: Uint8Array.from(item.data) });
  }
  const select = (options, value, title, set) => { const s = h('select', { title, 'aria-label': title, onchange: () => set(Number(s.value)) }, options.map(([v, l]) => h('option', { value: v }, l))); s.value = String(value); return s; };
  const clearBtn = (kind, i, what) => h('button.btn.small.ghost', { title: `Clear ${what} (Send writes it; Undo above brings it back)`, onclick: () => put(kind, i, kind === 'patterns' ? F.emptyPattern() : F.emptySong()) }, 'Clear');
  function patternRow(i) {
    const p = S.itemAt(st, 'patterns', i);
    if (!p.data && !list.all && !st.patterns.has(i)) return null;
    const n = F.pad3(i), hits = p.data ? F.readPattern(p.data, 0, F.patternTicks(p)).hits.length : 0;
    return h('tr', h('td.mono', n), h('td', nameInput(NAME, p.name.trimEnd(), (t) => edit('patterns', i, { name: F.nameText(t, 6) }), { label: `Name of pattern ${n}` })),
      h('td', select(F.METERS.map(([a, b], k) => [k, `${a}/${b}`]), p.meter, `Meter of pattern ${n}`, (v) => reshape(i, { meter: v }))),
      h('td', select(each(4, (k) => [k, String(k + 1)]), p.flags & 3, `Bars of pattern ${n}`, (v) => reshape(i, { flags: (p.flags & ~3) | v }))),
      h('td', select(GRID.map((t, k) => [k, t]), Math.min(6, (p.flags >> 2) & 7), `Quantize of pattern ${n}: recording at the unit moves hits to it`, (v) => edit('patterns', i, { flags: (p.flags & ~28) | (v << 2) }))),
      h('td', hits ? String(hits) : 'empty'), h('td', clearBtn('patterns', i, `pattern ${n}`)));
  }
  function songRow(i) {
    const s = S.itemAt(st, 'songs', i), n = F.pad2(i);
    if (!s.data && !list.all && !st.songs.has(i)) return null;
    const tempo = h('input', { type: 'number', min: 40, max: 250, value: s.tempo || 120, disabled: !s.own, 'aria-label': `Tempo of song ${n}`, onchange: () => edit('songs', i, { tempo: Math.max(40, Math.min(250, Math.round(Number(tempo.value)) || 120)) }) });
    return h('tr', h('td.mono', n), h('td', nameInput(NAME, s.name.trimEnd(), (t) => edit('songs', i, { name: F.nameText(t, 6) }), { label: `Name of song ${n}` })),
      h('td', select([[0, 'OFF'], [1, 'ON']], s.own ? 1 : 0, `Initial tempo of song ${n}: ON sets the tempo when the song starts`, (v) => edit('songs', i, { own: v, tempo: s.tempo || 120 }))), h('td', tempo),
      h('td', s.data ? String(F.readSong(s.data, 0).parts.length) : 'empty'), h('td', clearBtn('songs', i, `song ${n}`)));
  }
  function render() {
    clear(top); clear(body);
    const isP = list.tab === 'patterns';
    top.append(h('h1', 'Pattern list'),
      h('div.tabs', [['patterns', 'Patterns'], ['songs', 'Songs']].map(([k, l]) => h(`button${k === list.tab ? '.active' : ''}`, { type: 'button', onclick: () => { list.tab = k; list.scroll = 0; render(); } }, l))),
      h('button.btn.small', { onclick: () => copyTo(list.tab), title: isP ? 'Copy a pattern into another place' : 'Copy a song into another place' }, 'Copy...'),
      h('label.small', { title: 'Show the empty places too' }, h('input', { type: 'checkbox', checked: list.all, onchange: (e) => { list.all = !!e.target.checked; render(); } }), ' Show empty'),
      shortNote('Names, meters, copy and clear. The hits are edited on the Pattern page, the rows of a song on the Song page. Nothing is written until Send.'));
    const rows = each(isP ? F.PATTERNS : F.SONGS, (i) => (isP ? patternRow(i) : songRow(i))).filter(Boolean);
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { list.scroll = wrap.scrollTop; } }, h('table.list.kit-table',
      h('thead', h('tr', (isP ? ['No.', 'Name', 'Meter', 'Bars', 'Quantize', 'Hits', ''] : ['No.', 'Name', 'Initial tempo', 'Tempo', 'Rows', '']).map((t) => h('th', t)))), h('tbody', rows)));
    body.append(h('div.card.wide', rows.length ? wrap : h('p.muted', st.copy ? 'All empty.' : 'Not read yet: Get all reads the RY30.')));
    setTimeout(() => { if (list.scroll) wrap.scrollTop = list.scroll; }, 0);
  }
  const off = g.on('groove-batch', render);
  render();
  return { destroy() { off?.(); bar.destroy?.(); } };
}
