// The Pattern details page of a Korg DDD drum machine: patterns with name, bars, time signature, swing and flam; songs with
// name, tempo and instrument setting; the DDD-5's sections and combinations (CHANGE OPERATION); copy, clear. Every edit is kept in the editor until Send (korg-ddd-def.js, batch).
import { h, clear, formDialog, shortNote, toast } from '../../core/ui/dom.js';
import { batchBar } from '../generic/views/groove-common.js';
import { sendOut } from '../generic/objects.js';
import { lazySelect } from '../generic/views/lazyselect.js';
import { cleanName as fit } from '../generic/namefield.js';
import * as M from './korg-ddd-memory.js';
import * as S from './korg-ddd-model.js';

const { upTo, pp } = S;
const list = { tab: 'patterns', at: { patterns: 0, songs: 0, combis: 0 }, all: false, scroll: 0 };
const WORD = { patterns: 'pattern', songs: 'song', combis: 'combination' };
const NAME = { length: M.NAME, chars: M.CHARS };

export function detailsPage(root, g, def, T, texts = {}) {
  const L = T.L, st = M.stateOf(g), COUNT = { patterns: L.patterns, songs: L.songs, combis: L.combis };
  if (!COUNT[list.tab]) list.tab = 'patterns';
  const bar = batchBar(g, def), top = h('div.obj-top.groove-top'), body = h('div.col');
  root.append(top, bar, body);
  const item = (what, i) => M.itemAt(st, what, i, L), blank = (what, rec) => (what === 'patterns' ? M.isEmptyPattern(rec) : what === 'songs' ? M.isEmptySong(rec, L) : M.isEmptyCombi(rec));
  const fresh = (what, i) => M.emptyOf(what, i, L);
  const put = (what, i, rec) => { M.keep(st, what, i, rec, L); g.emit('groove-batch', { reload: true }); };
  const tryPut = (what, i, make) => { try { put(what, i, make()); } catch (err) { g.error?.(err, 'Pattern details'); } };
  const wordOf = (what, rec) => (what === 'patterns' ? S.patternWord(rec) : what === 'songs' ? S.songWord(rec, L) : S.combiWord(rec));
  const place = (what, i) => M.placeName(what, i, L);

  const select = (options, value, onchange, title = '') => { const sel = lazySelect(options, () => value, { title, onchange: () => onchange(Number(sel.value)) }); return sel; };
  const number = (value, min, max, onchange, title = '') => { const inp = h('input', { type: 'number', min, max, value, title: `${title} (${min}-${max})`.trim(), onchange: () => onchange(M.clamp(inp.value, min, max)) }); return inp; };
  const field = (label, control, title = '') => h('label.row', { title }, h('span.small.muted', label), control);
  const nameBox = (value, onchange) => { const inp = h('input.name-input', { type: 'text', value, maxLength: M.NAME, size: M.NAME + 1, title: `Up to ${M.NAME} characters of the unit's display. The unit shows the name and has no page to change it`, oninput: () => { const v = fit(inp.value, NAME); if (v !== inp.value) inp.value = v; }, onchange: () => onchange(inp.value) }); return inp; };

  async function copyTo(what) {
    const options = upTo(COUNT[what]).map((i) => ({ value: String(i), label: `${place(what, i)}  ${wordOf(what, item(what, i))}` }));
    const free = upTo(COUNT[what]).find((i) => blank(what, item(what, i))) ?? 0;
    const r = await formDialog(`Copy a ${WORD[what]}`, [{ key: 'from', label: 'From', type: 'select', value: String(list.at[what]), options }, { key: 'to', label: 'To', type: 'select', value: String(free), options }], 'Copy');
    if (!r) return;
    const rec = item(what, Number(r.from));
    if (blank(what, rec)) { toast('That one is empty.', 'warn', 3000); return; }
    list.at[what] = Number(r.to);
    put(what, Number(r.to), Uint8Array.from(rec));
  }

  function row(what, i) {
    const rec = item(what, i), none = blank(what, rec), sel = i === list.at[what];
    if (none && !list.all && !sel && what !== 'combis') return null;
    const p = what === 'patterns' ? M.decodePattern(rec) : what === 'songs' ? M.decodeSong(rec, L) : { ...M.decodeCombi(rec), name: '' };
    const facts = what === 'patterns' ? [p.bars, `${pp(p.num)}/${p.den}`, p.hits.length, p.swing, p.flam] : what === 'songs' ? [p.parts.length, p.tempo, S.setLabel(p.set)] : [S.combiWord(rec) || '-', p.tempo];
    return h(`tr${sel ? '.sel' : ''}`, h('td', h(`button.btn.small${sel ? '.primary' : '.ghost'}`, { onclick: () => { list.at[what] = i; render(); }, title: `Show this ${WORD[what]} below` }, `${place(what, i)}  ${p.name}`.trim())),
      ...facts.map((x) => h('td', String(x))),
      h('td.row', what === 'songs' ? h('button.btn.small.ghost', { disabled: !g.connected, title: `Select it on the ${L.name} (song select), while it shows SONG SELECT`, onclick: () => sendOut(g, [0xf3, i]) }, 'Select') : null,
        none ? null : h('button.btn.small.ghost', { title: `Clear this ${WORD[what]}. Send writes it. Undo above brings it back`, onclick: () => put(what, i, fresh(what, i)) }, 'Clear')));
  }

  function patternCard(i) {
    const rec = item('patterns', i), p = M.decodePattern(rec);
    const edit = (change) => tryPut('patterns', i, () => M.encodePattern({ ...M.decodePattern(rec), ...change }));
    const most = M.DENOMS.find((x) => x[0] === p.den)[2];
    return h('div.card.wide', h('h2', place('patterns', i)), h('div.row',
      field('Name', nameBox(p.name, (name) => edit({ name }))),
      field('NUMBER OF BARS', number(p.bars, 1, 99, (bars) => edit({ bars }), 'BAR')),
      field('TIME SIGNATURE', h('span.row', number(p.num, 1, most, (num) => edit({ num }), 'Beats a bar'), '/', select(M.DENOMS.map(([d]) => [d, String(d)]), p.den, (den) => edit({ den }), 'The note of a beat. A bar holds 8 quarter notes at most'))),
      field('SWING VALUE', number(p.swing, 0, 9, (swing) => edit({ swing }), 'How late each second 1/8 note plays'), 'SWING VALUE: 0 is straight, each step makes every second 1/8 note 1/96 note later'),
      field('FLAM', number(p.flam, 0, 9, (flam) => edit({ flam }), 'The time between the two hits of a flam'))),
    shortNote('Hits keep their time from the start. Hits past the new end are left out. The unit changes the time signature only while a pattern is empty. The editor can change it at any time.'));
  }
  function songCard(i) {
    const rec = item('songs', i), s = M.decodeSong(rec, L);
    const edit = (change) => tryPut('songs', i, () => M.encodeSong({ ...M.decodeSong(rec, L), ...change }, L));
    return h('div.card.wide', h('h2', place('songs', i)), h('div.row',
      field('Name', nameBox(s.name, (name) => edit({ name }))),
      field('TEMPO', number(s.tempo, 40, 250, (tempo) => edit({ tempo }), 'The song\'s tempo')),
      field('Instrument setting', select(upTo(L.sets).map((k) => [k, S.setLabel(k)]), s.set, (set) => edit({ set }), 'SONG SELECT, I=: the instrument setting the song plays with'))),
    s.parts.length ? null : h('p.muted', 'No parts. Add them on the Song page.'),
    L.combis ? h('div', h('h3', 'Preset song'), h('div.row', M.SECTIONS.map(([, name], k) => field(name, sectionSelect(s, k, edit)))),
      shortNote(texts.sections)) : null);
  }
  const patternList = () => upTo(L.patterns).map((n) => [n, `PTN${pp(n)} ${S.patternWord(item('patterns', n))}`]);
  /** The pattern of one section. ENDING with bit 7 (from a file: the unit has no page for it): kept, and said. */
  function sectionSelect(s, k, edit) {
    const v = s.marks[k], off = v !== 0xff && (v & 0x80), options = [[M.NONE, '-'], ...(off ? [[v, `PTN${pp(v & 0x7f)}${k === 3 ? ' (does not play)' : ''}`]] : []), ...patternList()];
    return select(options, v === 0xff ? M.NONE : v, (n) => edit({ marks: s.marks.map((x, j) => (j === k ? n : x)) }), `SONG CREATE, ${M.SECTIONS[k][1]}: the pattern of this section`);
  }
  function combiCard(i) {
    const rec = item('combis', i), c = M.decodeCombi(rec), risk = M.riskOf(rec), mute = M.muteFills(rec, (n) => item('songs', n));
    const edit = (change) => tryPut('combis', i, () => M.encodeCombi({ ...c, ...change }, L));
    const step = (k, change) => edit({ steps: c.steps.map((x, j) => (j === k ? { ...x, ...change } : x)) });
    const songs = [[-1, '-'], ...upTo(L.songs).map((n) => [n, `${place('songs', n)} ${S.songWord(item('songs', n), L)}`])], sections = M.SECTIONS.map(([l, name], n) => [n, `${l} ${name}`]);
    return h('div.card.wide', h('h2', place('combis', i)),
      risk.length ? h('div.notice.warn', `${risk.join(' and ')} ${risk.length > 1 ? 'have' : 'has'} no song. The INTRO/FILL-IN key then stops the unit's program, and the unit clears its whole memory. Select a song for ${risk.join(' and ')}.`) : null,
      mute.length ? h('div.notice.warn', `${mute.join(' and ')} will not play: in a combination the unit ignores PTN31 as a fill-in. Use another pattern in that song.`) : null,
      h('table.list', h('thead', h('tr', ['Step', 'Song', 'Section'].map((t) => h('th', t)))), h('tbody', c.steps.map((x, k) => { const [letters, name, own] = M.STEPS[k]; return h('tr', h('td', `${letters} ${name}`),
        h('td', select(songs, x.song ?? -1, (n) => step(k, n < 0 ? { song: null, section: 0 } : { song: n, ...(x.song === null ? { section: own } : {}) }), `${letters}: the song`)),
        h('td', select(sections, x.section, (section) => step(k, { section }), `${letters}: the section of that song`))); }))),
      h('div.row', field('TEMPO', number(c.tempo, 40, 250, (tempo) => edit({ tempo }), 'The tempo of the combination'))),
      shortNote(texts.combis));
  }

  function render() {
    clear(top); clear(body);
    const what = list.tab;
    top.append(h('h2', 'Pattern details'),
      h('div.tabs', [['patterns', 'Patterns'], ['songs', 'Songs'], ...(L.combis ? [['combis', 'Combinations']] : [])].map(([key, l]) => h(`button${key === what ? '.active' : ''}`, { type: 'button', onclick: () => { list.tab = key; list.scroll = 0; render(); } }, l))),
      h('button.btn.small', { onclick: () => copyTo(what), title: 'Copy into another place' }, 'Copy...'),
      h('label.small', { title: 'Show the empty places too' }, h('input', { type: 'checkbox', checked: list.all, onchange: (e) => { list.all = !!e.target.checked; render(); } }), ' Show empty'),
      shortNote('Nothing is written until Send.'));
    const heads = { patterns: ['Pattern', 'Bars', 'Time', 'Hits', 'Swing', 'Flam', ''], songs: ['Song', 'Parts', 'Tempo', 'Setting', ''], combis: ['Combination', 'Steps', 'Tempo', ''] }[what];
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { list.scroll = wrap.scrollTop; }, style: { maxHeight: '40vh' } }, h('table.list', h('thead', h('tr', heads.map((t) => h('th', t)))), h('tbody', upTo(COUNT[what]).map((i) => row(what, i)).filter(Boolean))));
    body.append(h('div.card.wide', wrap), what === 'patterns' ? patternCard(list.at.patterns) : what === 'songs' ? songCard(list.at.songs) : combiCard(list.at.combis));
    setTimeout(() => { if (list.scroll) wrap.scrollTop = list.scroll; }, 0);
  }
  const off = g.on('groove-batch', render);
  render();
  return { destroy() { off?.(); bar.destroy?.(); } };
}
