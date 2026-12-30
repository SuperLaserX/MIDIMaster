// The Details page of the Oberheim DMX and DX: sequences with time signature, tempo and length, songs with their tempo change;
// copy, clear, select. Every edit is kept in the editor until Send (oberheim-dmx-common.js, def.groove.batch).
import { h, clear, formDialog, shortNote, toast } from '../../core/ui/dom.js';
import { batchBar } from '../generic/views/groove-common.js';
import { sendOut } from '../generic/objects.js';
import { lazySelect } from '../generic/views/lazyselect.js';
import * as M from './oberheim-dmx-memory.js';
import * as S from './oberheim-dmx-model.js';

const { upTo } = S, WORD = { seqs: 'sequence', songs: 'song' };

export function detailsPage(root, g, def, m) {
  const st = M.stateOf(g), list = st.list ??= { tab: 'seqs', all: false, scroll: 0 };
  const bar = batchBar(g, def), top = h('div.obj-top.groove-top'), body = h('div.col');
  root.append(top, bar, body);
  const item = (what, i) => M.itemAt(st, what, i);
  const put = (what, i, d) => { M.keep(st, what, i, d); g.emit('groove-batch', { reload: true }); };
  const number = (value, min, max, onchange, title) => { const inp = h('input', { type: 'number', min, max, value, title: `${title} (${min}-${max})`, onchange: () => onchange(M.clamp(inp.value, min, max)) }); return inp; };
  const field = (label, control) => h('label.row', h('span.small.muted', label), control);

  async function copyTo(what) {
    const options = upTo(m[what]).map((i) => ({ value: String(i), label: `${M.nameOf(what, i)}  ${S.wordOf(what, item(what, i))}` }));
    const free = upTo(m[what]).find((i) => !item(what, i)) ?? 0;
    const r = await formDialog(`Copy a ${WORD[what]}`, [{ key: 'from', label: 'From', type: 'select', value: String(st.place[what]), options }, { key: 'to', label: 'To', type: 'select', value: String(free), options }], 'Copy');
    if (!r) return;
    const d = item(what, Number(r.from));
    if (!d) { toast('That one is empty.', 'warn', 3000); return; }
    st.place[what] = Number(r.to);
    put(what, Number(r.to), Uint8Array.from(d));
  }

  function row(what, i) {
    const d = item(what, i), sel = i === st.place[what];
    if (!d && !list.all && !sel) return null;
    let facts = [];
    if (d && what === 'seqs') { const s = M.decodeSeq(d); facts = [S.barsOf(s), `${s.beats}/${M.WHOLE / s.unit}`, M.bpmOf(s.period), s.hits.length]; }
    if (d && what === 'songs') { const s = M.decodeSong(d); facts = [s.steps.length, s.tempo > 0 ? `+${s.tempo}` : s.tempo]; }
    return h(`tr${sel ? '.sel' : ''}`, h('td', h(`button.btn.small${sel ? '.primary' : '.ghost'}`, { title: `Show this ${WORD[what]} below`, onclick: () => { st.place[what] = i; render(); } }, M.nameOf(what, i))),
      ...(d ? facts.map((x) => h('td', String(x))) : [h('td.muted', { colSpan: what === 'seqs' ? 4 : 2 }, 'empty')]),
      h('td.row', what === 'songs' && d ? h('button.btn.small.ghost', { disabled: !g.connected, title: `Select it on the stopped ${m.name}, by song select`, onclick: () => sendOut(g, [0xf3, i]) }, 'Select') : null,
        d ? h('button.btn.small.ghost', { title: `Clear this ${WORD[what]} (Send writes it; Undo above brings it back)`, onclick: () => put(what, i, null) }, 'Clear') : null));
  }

  function card(what, i) {
    const d = item(what, i), title = h('h2', M.nameOf(what, i));
    if (what === 'songs') {
      if (!d) return h('div.card.wide', title, h('p.muted', 'Empty. Add parts on the Song page, or copy a song here.'));
      const s = M.decodeSong(d);
      return h('div.card.wide', title, h('div.row', field('Tempo change', number(s.tempo, -M.SONG_TEMPO, M.SONG_TEMPO, (tempo) => put(what, i, M.encodeSong({ ...s, tempo })), 'As the unit shows it after the BPM: + is faster, for every sequence in this song'))));
    }
    const s = M.decodeSeq(d), edit = (x) => put(what, i, M.encodeSeq({ ...s, ...x })), bars = s.length / M.barTicks(s);
    const sign = lazySelect(S.SIGNS, () => s.unit, { title: 'The note of a beat', onchange: () => edit(resign({ unit: Number(sign.value) })) });
    // a new time signature keeps the hits and their times, and fills up the last bar
    const resign = (x) => { const n = { ...s, ...x }; return { ...x, length: Math.ceil(s.length / M.barTicks(n)) * M.barTicks(n) }; };
    return h('div.card.wide', title, h('div.row',
      field('Tempo', number(M.bpmOf(s.period), ...M.TEMPO, (bpm) => edit({ period: M.periodOf(bpm) }), 'BPM')),
      field('Time signature', h('span.row', number(s.beats, 1, 99, (beats) => edit(resign({ beats })), 'Beats a bar'), '/', sign)),
      field('Bars', number(Math.ceil(bars), 1, 999, (n) => edit({ length: n * M.barTicks(s) }), 'Length'))),
    shortNote('Hits keep their time from the start; those past a new end are left out. The unit cannot play every tempo: the nearest one it has is taken.'));
  }

  function render() {
    clear(top); clear(body);
    const what = list.tab;
    top.append(h('h1', 'Details'),
      h('div.tabs', [['seqs', 'Sequences'], ['songs', 'Songs']].map(([key, l]) => h(`button${key === what ? '.active' : ''}`, { type: 'button', onclick: () => { list.tab = key; list.scroll = 0; render(); } }, l))),
      h('button.btn.small', { onclick: () => copyTo(what), title: 'Copy into another place' }, 'Copy...'),
      h('label.small', { title: 'Show the empty places too' }, h('input', { type: 'checkbox', checked: list.all, onchange: (e) => { list.all = !!e.target.checked; render(); } }), ' Show empty'),
      shortNote('Nothing is written until Send.'));
    const heads = { seqs: ['Sequence', 'Length', 'Time', 'BPM', 'Hits', ''], songs: ['Song', 'Parts', 'Tempo change', ''] }[what];
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { list.scroll = wrap.scrollTop; }, style: { maxHeight: '40vh' } }, h('table.list', h('thead', h('tr', heads.map((t) => h('th', t)))), h('tbody', upTo(m[what]).map((i) => row(what, i)).filter(Boolean))));
    body.append(h('div.card.wide', wrap), card(what, st.place[what]));
    setTimeout(() => { if (list.scroll) wrap.scrollTop = list.scroll; }, 0);
  }
  const off = g.on('groove-batch', render);
  render();
  return { destroy() { off?.(); bar.destroy?.(); } };
}
