// The Pattern details page of the TR-909: each pattern's last step, scale, chain, shuffle and flam interval, each track's bars and
// tempo; copy, clear. Every edit is kept in the editor until Send (roland-tr-transfer.js, batch).
import { h, clear, formDialog, shortNote, toast } from '../../core/ui/dom.js';
import { batchBar } from '../generic/views/groove-common.js';
import { lazySelect } from '../generic/views/lazyselect.js';
import * as M from './roland-tr909-memory.js';
import * as S from './roland-tr909-model.js';

const { upTo } = M;
const list = { tab: 'patterns', at: { patterns: 0, tracks: 0 }, all: false, scroll: 0 };
const COUNT = { patterns: M.PATTERNS, tracks: M.TRACKS }, WORD = { patterns: 'pattern', tracks: 'track' };
/** The choices as the panel makes them: SHUFFLE/FLAM held with a Main Key. */
export const SHUFFLES = upTo(7).map((i) => [i, i ? `Main Key ${i + 1}` : 'Main Key 1: off']);
export const FLAM_TIMES = upTo(8).map((i) => [i, `Main Key ${i + 9}: about ${M.FLAM_MS[i]} ms`]);

export function detailsPage(root, g, def) {
  const st = M.stateOf(g), bar = batchBar(g, def), top = h('div.obj-top.groove-top'), body = h('div.col');
  root.append(top, bar, body);
  const item = (what, i) => M.itemAt(st, what, i);
  const blank = (what, rec) => (what === 'patterns' ? M.isEmptyPattern(rec) : !M.barsOf(rec));
  const wordOf = (what, rec) => (what === 'patterns' ? S.patternWord(rec) : S.trackWord(rec));
  const put = (what, i, rec) => { M.keep(st, what, i, rec); g.emit('groove-batch', { reload: true }); };
  const select = (options, value, onchange, title) => { const sel = lazySelect(options, () => value, { title, onchange: () => onchange(Number(sel.value)) }); return sel; };
  const field = (label, control) => h('label.row', h('span.small.muted', label), control);
  const barsWithout = (t) => upTo(4).reduce((n, k) => { const o = (t & 4) + k; return n + (o === t ? 0 : M.barsOf(item('tracks', o))); }, 0);

  async function copyTo(what) {
    const options = upTo(COUNT[what]).map((i) => ({ value: String(i), label: `${M.placeName(what, i)}  ${wordOf(what, item(what, i))}` }));
    const free = upTo(COUNT[what]).find((i) => blank(what, item(what, i))) ?? 0;
    const r = await formDialog(`Copy a ${WORD[what]}`, [{ key: 'from', label: 'From', type: 'select', value: String(list.at[what]), options }, { key: 'to', label: 'To', type: 'select', value: String(free), options }], 'Copy');
    if (!r) return;
    const from = Number(r.from), to = Number(r.to), rec = item(what, from);
    if (blank(what, rec)) { toast('That one is empty.', 'warn', 3000); return; }
    if (what === 'tracks' && M.barsOf(rec) + barsWithout(to) > M.BARS) { toast(`Too many bars. The four tracks of a bank hold ${M.BARS} together.`, 'warn', 4000); return; }
    if (what === 'tracks' && from >> 2 !== to >> 2) toast('The copy plays the patterns with the same numbers in its own bank.', 'info', 5000);
    list.at[what] = to;
    put(what, to, rec);
  }

  function row(what, i) {
    const rec = item(what, i), none = blank(what, rec), sel = i === list.at[what];
    if (none && !list.all && !sel && what === 'patterns') return null;
    let facts = [M.barsOf(rec), M.tempoOfTrack(rec) ?? '-'];
    if (what === 'patterns') { const p = M.decodePattern(rec), steps = p.steps.slice(0, p.last); facts = [p.last, M.SCALES[p.scale][0], steps.reduce((n, s) => n + s.hits.length, 0), steps.reduce((n, s) => n + s.ext.length, 0), p.chain ? 'yes' : '-', p.shuffle ? p.shuffle + 1 : 'off', `${M.FLAM_MS[p.flam]} ms`]; }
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
      field('SHUFFLE', select(p.shuffle === 7 ? [...SHUFFLES, [7, 'Later than Main Key 7']] : SHUFFLES, p.shuffle, (shuffle) => edit({ shuffle }), 'How late every second step plays: the Main Key pressed with SHUFFLE/FLAM on the unit. Higher keys are later')),
      field('FLAM', select(FLAM_TIMES, p.flam, (flam) => edit({ flam }), 'The time between the two hits of a flam: the Main Key pressed with SHUFFLE/FLAM on the unit')),
      h('label.small', { title: lastOne ? 'The last pattern of a group has no next one' : `Play ${M.patternName(i)} and ${M.patternName(i + 1)} as one long pattern` }, h('input', { type: 'checkbox', checked: p.chain, disabled: lastOne, onchange: (e) => edit({ chain: !!e.target.checked }) }), ' Chain to the next')),
    chain.length > 1 ? h('p.small.muted', `Plays as one: ${chain.map(M.patternName).join(', ')}`) : null,
    p.shuffle && !M.canShuffle(p.scale) ? h('p.small.muted', 'Shuffle has no effect with a triplet scale.') : null,
    p.scale === 1 ? h('p.small.muted', 'With 1/32 steps, Main Keys 1-2, 3-4 and 5-6 give the same shuffle.') : null,
    shortNote('A flam plays on the bass drum, the snare drum and the toms. Set it for a hit in the Event list of the Pattern page. Its second hit plays at the next step at the latest. Steps after the last step stay in the memory, and the unit does not play them.'));
  }
  function trackCard(t) {
    const rec = item('tracks', t), tempo = M.tempoOfTrack(rec);
    const input = h('input', { type: 'number', min: M.TEMPO[0], max: M.TEMPO[1], value: tempo ?? '', placeholder: 'none', title: `The tempo this track keeps, ${M.TEMPO.join(' to ')}. Empty: none`, onchange: () => { const v = Number(input.value); put('tracks', t, Uint8Array.from([M.tempoByte(v), ...rec.subarray(1)])); } });
    return h('div.card.wide', h('h2', M.placeName('tracks', t)), h('div.row', field('Tempo', input)),
      h('p.muted', `${M.barsOf(rec)} bars here, ${M.BARS - barsWithout(t) - M.barsOf(rec)} bars free in ${M.bankName(t >> 2)}. Change its bars on the Song page.`),
      shortNote('The unit plays this tempo when you hold TEMPO and press the TRACK button. With the TRACK button alone, its TEMPO knob sets the tempo.'));
  }

  function render() {
    clear(top); clear(body);
    const what = list.tab;
    top.append(h('h1', 'Pattern details'),
      h('div.tabs', [['patterns', 'Patterns'], ['tracks', 'Tracks']].map(([key, l]) => h(`button${key === what ? '.active' : ''}`, { type: 'button', onclick: () => { list.tab = key; list.scroll = 0; render(); } }, l))),
      h('button.btn.small', { onclick: () => copyTo(what), title: 'Copy into another place' }, 'Copy...'),
      what === 'patterns' ? h('label.small', { title: 'Show the empty places too' }, h('input', { type: 'checkbox', checked: list.all, onchange: (e) => { list.all = !!e.target.checked; render(); } }), ' Show empty') : null,
      shortNote('Nothing is written until Send.'));
    const heads = { patterns: ['Pattern', 'Steps', 'Scale', 'Hits', 'External', 'Chained', 'Shuffle', 'Flam', ''], tracks: ['Track', 'Bars', 'Tempo', ''] }[what];
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { list.scroll = wrap.scrollTop; }, style: { maxHeight: '40vh' } }, h('table.list', h('thead', h('tr', heads.map((t) => h('th', t)))), h('tbody', upTo(COUNT[what]).map((i) => row(what, i)).filter(Boolean))));
    body.append(h('div.card.wide', wrap), what === 'patterns' ? patternCard(list.at.patterns) : trackCard(list.at.tracks));
    setTimeout(() => { if (list.scroll) wrap.scrollTop = list.scroll; }, 0);
  }
  const off = g.on('groove-batch', render);
  render();
  return { destroy() { off?.(); bar.destroy?.(); } };
}
