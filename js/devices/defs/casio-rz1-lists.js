// The RZ-1's Pattern list page: the 100 patterns and 20 songs as tables (they have no names on the unit), time
// signature, bars, step (COMP), swing, copy, delete. Every edit is kept in the editor until Send (casio-rz1.js,
// def.groove.batch).
import { h, clear, formDialog, shortNote, toast } from '../../core/ui/dom.js';
import { batchBar } from '../generic/views/groove-common.js';
import * as M from './casio-rz1-memory.js';
import * as S from './casio-rz1-model.js';

const list = { tab: 'patterns', all: false, scroll: 0 };

export function listsPage(root, g, def) {
  const st = S.stateOf(g);
  const bar = batchBar(g, def), body = h('div'), top = h('div.obj-top.groove-top');
  root.append(top, bar, body);
  const put = (what, i, bytes) => { S.keep(st, what, i, bytes); g.emit('groove-batch', { reload: true }); };
  const itemAt = (what, i) => (what === 'patterns' ? S.patternAt(st, i) : S.songAt(st, i));
  const word = (what, b) => (what === 'patterns' ? S.patternWord(b) : S.songWord(b));
  const total = (what) => (what === 'patterns' ? M.PATTERNS : M.SONGS), no = (what, i) => S.pp2(what === 'patterns' ? i : i + 1);

  async function copyTo(what) {
    const options = Array.from({ length: total(what) }, (_, i) => ({ value: String(i), label: `${no(what, i)}  ${word(what, itemAt(what, i))}` }));
    const r = await formDialog(what === 'patterns' ? 'Copy a pattern' : 'Copy a song', [{ key: 'from', label: 'From', type: 'select', value: '0', options }, { key: 'to', label: 'To', type: 'select', value: '0', options }], 'Copy');
    if (!r) return;
    const bytes = itemAt(what, Number(r.from));
    if (!bytes) { toast('That one is empty.', 'warn', 3000); return; }
    put(what, Number(r.to), Uint8Array.from(bytes));
  }
  function change(i, b, what) {
    const r = S.reshape(b, what), said = [r.lost && `${r.lost} hits after the new end left out`, r.moved && `${r.moved} hits moved to the nearest step`, r.swingLost && 'swing is off: it needs a step of 1/8'].filter(Boolean);
    if (said.length) toast(`Pattern ${S.pp2(i)}: ${said.join('; ')}.`, 'warn', 5000);
    put('patterns', i, r.bytes);
  }
  const number = (value, title, run) => { const x = h('input', { type: 'number', min: 1, max: 99, value: String(value), title, style: { width: '4.2em' }, onchange: () => { const v = Math.round(Number(x.value)); if (v >= 1 && v <= 99) run(v); else x.value = String(value); } }); return x; };
  const select = (value, options, title, run) => { const x = h('select', { title, onchange: () => run(Number(x.value)) }, options.map(([v, t]) => h('option', { value: String(v) }, t))); x.value = String(value); return x; };
  const deleteBtn = (what, i) => h('button.btn.small.ghost', { title: `Delete ${what === 'patterns' ? 'pattern' : 'song'} ${no(what, i)} (Send writes it; Undo above brings it back)`, onclick: () => put(what, i, null) }, 'Delete');
  const silent = M.encodePattern({ comp: 5, unit: 1, beats: 4, bars: 1, hits: [] });
  function patternRow(i) {
    const b = S.patternAt(st, i);
    if (!b) return list.all ? h('tr', h('td.mono', S.pp2(i)), h('td.muted', { colSpan: 7 }, 'empty'), h('td', h('button.btn.small.ghost', { title: 'A bar without hits: a break for songs. An empty pattern ends a song', onclick: () => put('patterns', i, silent) }, 'Silent bar'))) : null;
    const p = M.decodePattern(b), sounds = S.ROWS.filter((s) => p.hits.some((x) => x.sound === s));
    return h('tr', h('td.mono', S.pp2(i)),
      h('td', { style: { whiteSpace: 'nowrap' } }, number(p.beats, 'Beats in a bar, 1-99', (v) => change(i, b, { beats: v })), ' / ', select(p.unit, M.BEAT_UNITS.map((u) => [u, String(M.DEN[u])]), 'The beat\'s note value', (v) => change(i, b, { unit: v }))),
      h('td', number(p.bars, 'Bars, 1-99', (v) => change(i, b, { bars: v }))),
      h('td', select(p.comp, S.stepChoices(b), 'COMP: the step. Only those every hit fits; a coarser one takes less memory', (v) => change(i, b, { comp: v }))),
      h('td', p.comp === M.SWING_COMP ? select(p.swing, M.SWING.map((n, k) => [k, `${n}%`]), 'SWG: every second 1/8 comes later', (v) => change(i, b, { swing: v })) : h('span.muted', { title: 'Swing needs a step of 1/8' }, '-')),
      h('td', String(p.hits.length)), h('td', { title: sounds.map(S.soundName).join(', ') }, p.hits.length ? `${sounds.slice(0, 5).map(S.soundName).join(', ')}${sounds.length > 5 ? ' ...' : ''}` : 'silent'),
      h('td', String(b.length)), h('td', deleteBtn('patterns', i)));
  }
  function songRow(i) {
    const b = S.songAt(st, i);
    if (!b) return list.all ? h('tr', h('td.mono', S.pp2(i + 1)), h('td.muted', { colSpan: 4 }, 'empty')) : null;
    const s = M.decodeSong(b);
    return h('tr', h('td.mono', S.pp2(i + 1)), h('td', String(s.steps.length)), h('td', `${s.steps.slice(0, 12).map(S.pp2).join(' ')}${s.steps.length > 12 ? ' ...' : ''}`),
      h('td', select(s.chain + 1, S.CHAIN, 'CHAIN: what follows', (v) => put('songs', i, M.encodeSong({ steps: s.steps, chain: v - 1 })))), h('td', deleteBtn('songs', i)));
  }
  function render() {
    clear(top); clear(body);
    const isP = list.tab === 'patterns', n = M.used({ patterns: Array.from({ length: M.PATTERNS }, (_, i) => S.patternAt(st, i)), songs: Array.from({ length: M.SONGS }, (_, i) => S.songAt(st, i)) });
    const [bytes, of] = isP ? [n.patterns, M.PATTERN_ROOM] : [n.songs, M.SONG_ROOM];
    top.append(h('h2', 'Pattern list'),
      h('div.tabs', [['patterns', 'Patterns'], ['songs', 'Songs']].map(([key, l]) => h(`button${key === list.tab ? '.active' : ''}`, { type: 'button', onclick: () => { list.tab = key; list.scroll = 0; render(); } }, l))),
      h('button.btn.small', { onclick: () => copyTo(list.tab), title: isP ? 'Copy a pattern into another place' : 'Copy a song into another place' }, 'Copy...'),
      h('label.small', { title: 'Show the empty places too' }, h('input', { type: 'checkbox', checked: list.all, onchange: (e) => { list.all = !!e.target.checked; render(); } }), ' Show empty'),
      h(bytes > of ? 'span.small.warn' : 'span.small.muted', { style: { marginLeft: '12px' }, title: 'With the changes made here' }, bytes > of ? `Too full: ${bytes - of} bytes over` : `${Math.round((100 * bytes) / of)}% of the ${isP ? 'pattern' : 'song'} memory used`),
      shortNote('Time signature, bars, step and swing of each pattern; the chain of each song. Hits are edited on the Pattern page, song steps on the Song page. Nothing is written until Send.'));
    const rows = Array.from({ length: total(list.tab) }, (_, i) => (isP ? patternRow(i) : songRow(i))).filter(Boolean);
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { list.scroll = wrap.scrollTop; } }, h('table.list.kit-table',
      h('thead', h('tr', (isP ? ['No.', 'Time', 'Bars', 'Step', 'Swing', 'Hits', 'Sounds', 'Bytes', ''] : ['No.', 'Steps', 'Patterns', 'Chain', '']).map((t) => h('th', t)))), h('tbody', rows)));
    body.append(h('div.card.wide', rows.length ? wrap : h('p.muted', st.copy ? 'All empty.' : 'Not read yet: Get all reads the unit.')));
    setTimeout(() => { if (list.scroll) wrap.scrollTop = list.scroll; }, 0);
  }
  const off = g.on('groove-batch', render);
  render();
  return { destroy() { off?.(); bar.destroy?.(); } };
}
