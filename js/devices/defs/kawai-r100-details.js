// The R-100's Pattern details page: patterns with their bars and time signature, songs and chains with name, tempo, repeats
// and jumps; copy, clear, choose. Every edit is kept in the editor until Send (kawai-r100.js, def.groove.batch).
import { h, clear, formDialog, shortNote, toast } from '../../core/ui/dom.js';
import { batchBar } from '../generic/views/groove-common.js';
import { sendOut } from '../generic/objects.js';
import { lazySelect } from '../generic/views/lazyselect.js';
import { cleanName as fit } from '../generic/namefield.js';
import * as M from './kawai-r100-memory.js';
import * as S from './kawai-r100-model.js';

const { upTo } = S;
const list = { tab: 'patterns', at: { patterns: 0, songs: 0, chains: 0 }, all: false, scroll: 0 };
const WORD = { patterns: 'pattern', songs: 'song', chains: 'chain' };
const COUNT = { patterns: M.PATTERNS, songs: M.SONGS, chains: M.CHAINS };
const TEMPOS = [[0, 'OFF'], ...upTo(211).map((v) => [v + 40, String(v + 40)])];
const NAME = { length: M.NAME, chars: M.CHARS, upper: true };

export function detailsPage(root, g, def) {
  const st = M.stateOf(g);
  const bar = batchBar(g, def), top = h('div.obj-top.groove-top'), body = h('div.col');
  root.append(top, bar, body);
  const item = (what, i) => M.itemAt(st, what, i), blank = (what, d) => !d || (what === 'patterns' && M.isEmptyPattern(d));
  const put = (what, i, d) => { M.keep(st, what, i, d); g.emit('groove-batch', { reload: true }); };
  const tryPut = (what, i, make) => { try { put(what, i, make()); } catch (err) { g.error?.(err, 'Pattern details'); } };

  const select = (options, value, onchange, title = '') => { const sel = lazySelect(options, () => value, { title, onchange: () => onchange(Number(sel.value)) }); return sel; };
  const number = (value, min, max, onchange, title = '') => { const inp = h('input', { type: 'number', min, max, value, title: `${title} (${min}-${max})`.trim(), onchange: () => onchange(M.clamp(inp.value, min, max)) }); return inp; };
  const field = (label, control, title = '') => h('label.row', { title }, h('span.small.muted', label), control);
  const nameBox = (value, onchange) => { const inp = h('input.name-input', { type: 'text', value, maxLength: M.NAME, size: M.NAME + 1, title: `Up to ${M.NAME} characters, as its name page has them`, oninput: () => { const v = fit(inp.value, NAME); if (v !== inp.value) inp.value = v; }, onchange: () => onchange(inp.value) }); return inp; };

  async function copyTo(what) {
    const options = upTo(COUNT[what]).map((i) => ({ value: String(i), label: `${M.nameOf(what, i)}  ${S.wordOf(what, item(what, i))}` }));
    const free = upTo(COUNT[what]).find((i) => blank(what, item(what, i))) ?? 0;
    const r = await formDialog(`Copy a ${WORD[what]}`, [{ key: 'from', label: 'From', type: 'select', value: String(list.at[what]), options }, { key: 'to', label: 'To', type: 'select', value: String(free), options }], 'Copy');
    if (!r) return;
    const d = item(what, Number(r.from));
    if (blank(what, d)) { toast('That one is empty.', 'warn', 3000); return; }
    list.at[what] = Number(r.to);
    put(what, Number(r.to), Uint8Array.from(d));
  }

  function row(what, i) {
    const d = item(what, i), none = blank(what, d), sel = i === list.at[what];
    if (none && !list.all && !sel) return null;
    const s = what === 'patterns' ? null : M.decodeSong(d);
    const facts = s ? [s.steps.length, s.repeats.length, s.jumps.length, ...(what === 'songs' ? [s.overdub ? `${s.overdub.hits.length} ${S.INST[s.overdub.inst]?.[0] ?? ''}` : '-'] : [s.tempo || 'OFF'])] : [d[0], S.metre(d), M.decodePattern(d).hits.length];
    return h(`tr${sel ? '.sel' : ''}`, h('td', h(`button.btn.small${sel ? '.primary' : '.ghost'}`, { onclick: () => { list.at[what] = i; render(); }, title: `Show this ${WORD[what]} below` }, `${M.nameOf(what, i)}${s?.name ? `  ${s.name}` : ''}`)),
      ...(none ? [h('td.muted', { colSpan: facts.length }, 'empty')] : facts.map((x) => h('td', String(x)))),
      h('td.row', s && !none ? h('button.btn.small.ghost', { disabled: !g.connected, title: `Select it on the R-100, by program change (while it shows ${what === 'songs' ? 'SONG' : 'CHAIN'})`, onclick: () => sendOut(g, [0xc0 | ((g.ctx?.channel ?? 0) & 15), what === 'songs' ? i : 100 + i]) }, 'Select') : null,
        none ? null : h('button.btn.small.ghost', { title: `Clear this ${WORD[what]} (Send writes it; Undo above brings it back)`, onclick: () => put(what, i, what === 'patterns' ? M.initPattern() : null) }, 'Clear')));
  }

  function patternCard(i) {
    const d = item('patterns', i), p = M.decodePattern(d);
    const edit = (change) => tryPut('patterns', i, () => { const n = M.decodePattern(d); Object.assign(n, change); return M.encodePattern(n); });
    return h('div.card.wide', h('h2', M.nameOf('patterns', i)), h('div.row',
      field('Bars', number(p.bars, 1, 99, (bars) => edit({ bars }), 'BAR')),
      field('Time signature', h('span.row', number(p.beats, 1, 99, (beats) => edit({ beats }), 'Beats a bar'), '/', select(M.UNITS.map((v) => [v, String(v)]), p.unit, (unit) => edit({ unit }), 'The note of a beat')))),
    shortNote('Hits keep their time from the start; those past the new end are left out.'));
  }
  /** Repeats or jumps: steps count from 1. */
  function loops(what, i, key, s, edit) {
    const n = s.steps.length, isR = key === 'repeats', rows = s[key];
    const help = isR ? 'How many more times it plays these steps' : 'It jumps when the first step has played this many times';
    return h('div.col', h('h3', isR ? 'Repeats' : 'Jumps'), rows.length ? h('div.table-wrap', h('table.list',
      h('thead', h('tr', [isR ? 'From step' : 'After step', isR ? 'To step' : 'To step', 'Times', ''].map((t, k) => h('th', { title: k === 2 ? help : '' }, t)))),
      h('tbody', rows.map((x, k) => h('tr',
        h('td', number(x.from, 1, isR ? x.to : n, (v) => edit((q) => { q[key][k].from = v; }))),
        h('td', number(x.to, isR ? x.from : 1, n, (v) => edit((q) => { q[key][k].to = v; }))),
        h('td', number(x.times, 1, 99, (v) => edit((q) => { q[key][k].times = v; }), help)),
        h('td', h('button.btn.small.ghost', { title: 'Remove this one', onclick: () => edit((q) => { q[key].splice(k, 1); }) }, 'Remove'))))))) : null,
    h('div.row', h('button.btn.small', { disabled: rows.length >= M.MAX_LOOPS, title: rows.length >= M.MAX_LOOPS ? 'At most 10' : '', onclick: () => edit((q) => { q[key].push(isR ? { from: 1, to: n, times: 1 } : { from: n, to: 1, times: 1 }); }) }, isR ? 'Add a repeat' : 'Add a jump')));
  }
  function order(s) {
    if (!s.repeats.length && !s.jumps.length) return null;
    const all = S.playOrder(s), text = all.slice(0, 80).map((k) => k + 1).join(' ');
    return h('p.small.muted', { title: 'The steps in the order it plays them. Two repeats that end at one step count together, and a repeat goes before a jump' }, `Plays: ${text}${all.length > 80 ? ' ...' : ''}`);
  }
  function songCard(what, i) {
    const d = item(what, i), title = h('h2', M.nameOf(what, i));
    if (!d) return h('div.card.wide', title, h('p.muted', `Empty. Add steps on the Song page, or copy a ${WORD[what]} here.`));
    const s = M.decodeSong(d);
    const edit = (change) => tryPut(what, i, () => { const n = M.decodeSong(d); change(n); return M.encodeSong(n); });
    return h('div.card.wide', title, h('div.col',
      h('div.row', field('Name', nameBox(s.name, (v) => edit((n) => { n.name = v; }))),
        what === 'chains' ? field('Tempo', select(TEMPOS, s.tempo, (v) => edit((n) => { n.tempo = v; }), 'OFF: the chain plays at the tempo set')) : null,
        s.overdub ? h('button.btn.small.ghost', { title: 'The hits: Pattern page, Song overdubs', onclick: () => edit((n) => { n.overdub = null; }) }, 'Remove the overdub') : null),
      loops(what, i, 'repeats', s, edit), loops(what, i, 'jumps', s, edit), order(s)));
  }

  function render() {
    clear(top); clear(body);
    const what = list.tab;
    top.append(h('h1', 'Pattern details'),
      h('div.tabs', [['patterns', 'Patterns'], ['songs', 'Songs'], ['chains', 'Chains']].map(([key, l]) => h(`button${key === what ? '.active' : ''}`, { type: 'button', onclick: () => { list.tab = key; list.scroll = 0; render(); } }, l))),
      h('button.btn.small', { onclick: () => copyTo(what), title: 'Copy into another place' }, 'Copy...'),
      h('label.small', { title: 'Show the empty places too' }, h('input', { type: 'checkbox', checked: list.all, onchange: (e) => { list.all = !!e.target.checked; render(); } }), ' Show empty'),
      shortNote('Nothing is written until Send.'));
    const heads = { patterns: ['Pattern', 'Bars', 'Time', 'Hits', ''], songs: ['Song', 'Steps', 'Repeats', 'Jumps', 'Overdub', ''], chains: ['Chain', 'Steps', 'Repeats', 'Jumps', 'Tempo', ''] }[what];
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { list.scroll = wrap.scrollTop; }, style: { maxHeight: '40vh' } }, h('table.list', h('thead', h('tr', heads.map((t) => h('th', t)))), h('tbody', upTo(COUNT[what]).map((i) => row(what, i)).filter(Boolean))));
    body.append(h('div.card.wide', wrap), what === 'patterns' ? patternCard(list.at.patterns) : songCard(what, list.at[what]));
    setTimeout(() => { if (list.scroll) wrap.scrollTop = list.scroll; }, 0);
  }
  const off = g.on('groove-batch', render);
  render();
  return { destroy() { off?.(); bar.destroy?.(); } };
}
