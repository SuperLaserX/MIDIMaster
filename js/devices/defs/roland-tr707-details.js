// The Pattern details page of the TR-707 and TR-727: each pattern's last step, scale, chain, shuffle and flam interval, each
// track's bars; copy, clear. Every edit is kept in the editor until Send (roland-tr707-def.js, batch).
import { h, clear, formDialog, shortNote, toast } from '../../core/ui/dom.js';
import { batchBar } from '../generic/views/groove-common.js';
import { lazySelect } from '../generic/views/lazyselect.js';
import * as M from './roland-tr707-memory.js';
import * as S from './roland-tr707-model.js';

const { upTo } = M;
const list = { tab: 'patterns', at: { patterns: 0, tracks: 0 }, all: false, scroll: 0 };
const COUNT = { patterns: M.PATTERNS, tracks: 4 }, WORD = { patterns: 'pattern', tracks: 'track' };
/** The choices as the panel makes them: SHUFFLE or FLAM held with a Main Key. */
export const SHUFFLES = [[0, 'Off'], ...upTo(4).map((i) => [i + 1, `Main Key ${i + 2}`])];
export const FLAM_TIMES = [[0, 'Off'], ...upTo(4).map((i) => [i + 1, `Main Key ${i + 10}: about ${M.FLAM_MS[i + 1]} ms`])];

export function detailsPage(root, g, def, T) {
  const st = M.stateOf(g), bar = batchBar(g, def), top = h('div.obj-top.groove-top'), body = h('div.col');
  root.append(top, bar, body);
  const item = (what, i) => M.itemAt(st, what, i);
  const blank = (what, rec) => (what === 'patterns' ? M.isEmptyPattern(rec) : !rec.length);
  const wordOf = (what, rec) => (what === 'patterns' ? S.patternWord(rec) : S.trackWord(rec));
  const put = (what, i, rec) => { M.keep(st, what, i, rec); g.emit('groove-batch', { reload: true }); };
  const select = (options, value, onchange, title, disabled = false) => { const sel = lazySelect(options, () => value, { title, disabled, onchange: () => onchange(Number(sel.value)) }); return sel; };
  const field = (label, control, title = '') => h('label.row', { title }, h('span.small.muted', label), control);
  const barsWithout = (i) => upTo(4).reduce((n, k) => n + (k === i ? 0 : item('tracks', k).length), 0);

  async function copyTo(what) {
    const options = upTo(COUNT[what]).map((i) => ({ value: String(i), label: `${M.placeName(what, i)}  ${wordOf(what, item(what, i))}` }));
    const free = upTo(COUNT[what]).find((i) => blank(what, item(what, i))) ?? 0;
    const r = await formDialog(`Copy a ${WORD[what]}`, [{ key: 'from', label: 'From', type: 'select', value: String(list.at[what]), options }, { key: 'to', label: 'To', type: 'select', value: String(free), options }], 'Copy');
    if (!r) return;
    const rec = item(what, Number(r.from)), to = Number(r.to);
    if (blank(what, rec)) { toast('That one is empty.', 'warn', 3000); return; }
    if (what === 'tracks' && rec.length + barsWithout(to) > M.BARS) { toast(`Too many bars. The four tracks hold ${M.BARS} together.`, 'warn', 4000); return; }
    list.at[what] = to;
    put(what, to, rec);
  }

  function row(what, i) {
    const rec = item(what, i), none = blank(what, rec), sel = i === list.at[what];
    if (none && !list.all && !sel && what === 'patterns') return null;
    let facts = [rec.length];
    if (what === 'patterns') { const p = M.decodePattern(rec); facts = [p.last, M.SCALES[p.scale][0], p.steps.slice(0, p.last).reduce((n, s) => n + s.hits.length, 0), p.chain ? 'yes' : '-', SHUFFLES[p.shuffle][1], p.flam ? `${M.FLAM_MS[p.flam]} ms` : 'Off']; }
    return h(`tr${sel ? '.sel' : ''}`, h('td', h(`button.btn.small${sel ? '.primary' : '.ghost'}`, { onclick: () => { list.at[what] = i; render(); }, title: `Show this ${WORD[what]} below` }, M.placeName(what, i))),
      ...facts.map((x) => h('td', String(x))),
      h('td.row', none ? null : h('button.btn.small.ghost', { title: `Clear this ${WORD[what]}. Send writes it. Undo above brings it back`, onclick: () => put(what, i, M.emptyOf(what)) }, 'Clear')));
  }

  function patternCard(i) {
    const rec = item('patterns', i), p = M.decodePattern(rec), chain = M.chainOf(i, (n) => item('patterns', n));
    const edit = (change) => put('patterns', i, M.encodePattern({ ...p, ...change }));
    const lastOne = (i & 15) === 15;
    return h('div.card.wide', h('h2', M.placeName('patterns', i)), h('div.row',
      field('LAST STEP', select(S.lengthsOf(), p.last, (last) => edit({ last }), 'The number of steps')),
      field('SCALE', select(M.SCALES.map(([l], n) => [n, l]), p.scale, (scale) => edit({ scale }), 'The note value of one step')),
      field('SHUFFLE', select(SHUFFLES, p.shuffle, (shuffle) => edit({ shuffle }), 'How late every second step plays: the key held with SHUFFLE on the unit. Higher keys are later')),
      field('FLAM', select(FLAM_TIMES, p.flam, (flam) => edit({ flam }), 'The time between the two hits of a flam: the key held with FLAM on the unit')),
      h('label.small', { title: lastOne ? 'The last pattern of a group has no next one' : `Play ${M.patternName(i)} and ${M.patternName(i + 1)} as one long pattern` }, h('input', { type: 'checkbox', checked: p.chain, disabled: lastOne, onchange: (e) => edit({ chain: !!e.target.checked }) }), ' Chain to the next')),
    chain.length > 1 ? h('p.small.muted', `Plays as one: ${chain.map(M.patternName).join(', ')}`) : null,
    p.shuffle && !M.canShuffle(p.scale) ? h('p.small.muted', 'Shuffle has no effect with a triplet scale.') : null,
    shortNote(`A flam plays on ${T.flamNames}. Set it for a hit in the Event list of the Pattern page. Steps after the last step stay in the memory, and the unit does not play them.`));
  }
  const trackCard = (i) => h('div.card.wide', h('h2', M.placeName('tracks', i)), h('p.muted', `${wordOf('tracks', item('tracks', i))} here, ${M.BARS - barsWithout(i) - item('tracks', i).length} bars free. Change its bars on the Song page.`));

  function render() {
    clear(top); clear(body);
    const what = list.tab;
    top.append(h('h2', 'Pattern details'),
      h('div.tabs', [['patterns', 'Patterns'], ['tracks', 'Tracks']].map(([key, l]) => h(`button${key === what ? '.active' : ''}`, { type: 'button', onclick: () => { list.tab = key; list.scroll = 0; render(); } }, l))),
      h('button.btn.small', { onclick: () => copyTo(what), title: 'Copy into another place' }, 'Copy...'),
      what === 'patterns' ? h('label.small', { title: 'Show the empty places too' }, h('input', { type: 'checkbox', checked: list.all, onchange: (e) => { list.all = !!e.target.checked; render(); } }), ' Show empty') : null,
      shortNote('Nothing is written until Send.'));
    const heads = { patterns: ['Pattern', 'Steps', 'Scale', 'Hits', 'Chained', 'Shuffle', 'Flam', ''], tracks: ['Track', 'Bars', ''] }[what];
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { list.scroll = wrap.scrollTop; }, style: { maxHeight: '40vh' } }, h('table.list', h('thead', h('tr', heads.map((t) => h('th', t)))), h('tbody', upTo(COUNT[what]).map((i) => row(what, i)).filter(Boolean))));
    body.append(h('div.card.wide', wrap), what === 'patterns' ? patternCard(list.at.patterns) : trackCard(list.at.tracks));
    setTimeout(() => { if (list.scroll) wrap.scrollTop = list.scroll; }, 0);
  }
  const off = g.on('groove-batch', render);
  render();
  return { destroy() { off?.(); bar.destroy?.(); } };
}
