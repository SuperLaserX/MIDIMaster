// The MD16's Pattern details page: patterns and songs with their names, copy, clear and choose on the unit; for the pattern
// chosen its own settings and the sounds its hits use, for the song its tempo changes. Every edit is kept in the editor
// until Send (cheetah-md16.js, def.groove.batch).
import { h, clear, formDialog, shortNote, toast } from '../../core/ui/dom.js';
import { batchBar } from '../generic/views/groove-common.js';
import { sendOut } from '../generic/objects.js';
import { lazySelect } from '../generic/views/lazyselect.js';
import * as M from './cheetah-md16-memory.js';
import * as P from './cheetah-md16-params.js';
import * as S from './cheetah-md16-model.js';

const list = { tab: 'patterns', at: { patterns: 0, songs: 0 }, all: false, scroll: 0 };
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
/** A pattern's own copies of the A and B setups: [label, byte, shift, options]. */
const OWN = [['Env. length', 3], ['Auto pan', 0], ['Roll pan', 1], ['Auto pitch', 2]].flatMap(([label, byte]) => ['A', 'B'].map((t, k) => [`${label} ${t}`, byte, 4 * k, upTo(16).map((v) => [v, byte === 3 ? String(v + 1) : P.STEP_TEXT(v)])]));

export function listsPage(root, g, def) {
  const st = S.stateOf(g);
  const bar = batchBar(g, def), top = h('div.obj-top.groove-top'), body = h('div.col');
  root.append(top, bar, body);
  const itemAt = (what, i) => (what === 'patterns' ? S.patternAt(st, i) : S.songAt(st, i));
  const nameOf = (what, b) => (what === 'patterns' ? S.patternName(b) : S.songName(b));
  const put = (what, i, bytes) => { S.keep(st, what, i, bytes); g.emit('groove-batch', { reload: true }); };
  const tryPut = (what, i, make) => { try { put(what, i, make()); } catch (err) { g.error?.(err, 'Pattern details'); } };

  const select = (options, value, onchange, title = '') => { const sel = lazySelect(options, () => value, { title, onchange: () => onchange(Number(sel.value)) }); return sel; };
  const toggle = (on, onclick, title = '') => h(`button.btn.small.toggle.switch${on ? '.on' : ''}`, { type: 'button', title, onclick: () => onclick(on ? 0 : 1) }, h('span.lamp'), on ? 'ON' : 'OFF');
  const number = (value, min, max, onchange, title = '') => { const inp = h('input', { type: 'number', min, max, value, title: `${title} (${min}-${max})`.trim(), onchange: () => onchange(Math.max(min, Math.min(max, Math.round(Number(inp.value) || min)))) }); return inp; };
  const field = (label, control, title = '') => h('label.row', { title }, h('span.small.muted', label), control);
  function nameBox(value, onchange) {
    const inp = h('input.name-input', { type: 'text', value: S.shownName(value), maxLength: M.MAX_NAME, size: M.MAX_NAME + 1, title: `Up to ${M.MAX_NAME} letters, digits and signs`, oninput: () => { const v = inp.value.replace(/[^\x20-\x7e]/g, ''); if (v !== inp.value) inp.value = v; }, onchange: () => onchange(inp.value.slice(0, M.MAX_NAME)) });
    return inp;
  }

  async function copyTo(what) {
    const options = upTo(M.PLACES).map((i) => ({ value: String(i), label: `${i + 1}  ${nameOf(what, itemAt(what, i))}` }));
    const firstFree = upTo(M.PLACES).find((i) => !itemAt(what, i)) ?? 0;
    const r = await formDialog(what === 'patterns' ? 'Copy a pattern' : 'Copy a song', [{ key: 'from', label: 'From', type: 'select', value: String(list.at[what]), options }, { key: 'to', label: 'To', type: 'select', value: String(firstFree), options }], 'Copy');
    if (!r) return;
    const bytes = itemAt(what, Number(r.from));
    if (!bytes) { toast('That one is empty.', 'warn', 3000); return; }
    list.at[what] = Number(r.to);
    put(what, Number(r.to), Uint8Array.from(bytes));
  }
  /** Program change n chooses number n; it needs RX PATT/SONG on the unit. */
  const choose = (what, i) => { sendOut(g, what === 'patterns' ? [0xc0 | S.channelOf(st), i + 1] : [0xf3, i + 1]); };

  function row(what, i) {
    const b = itemAt(what, i);
    if (!b && !list.all) return null;
    const word = what === 'patterns' ? 'pattern' : 'song', sel = i === list.at[what];
    const facts = !b ? [h('td.muted', { colSpan: 2 }, 'empty')] : what === 'patterns' ? (() => { const p = M.decodePattern(b); return [h('td', S.beatsText(p.length)), h('td', String(p.hits.length))]; })()
      : (() => { const s = M.decodeSong(b); return [h('td', String(s.steps.length)), h('td', s.tempo ? `${s.tempo}${s.changes.length ? ` and ${s.changes.length} change${s.changes.length > 1 ? 's' : ''}` : ''}` : 'as set')]; })();
    return h(`tr${sel ? '.sel' : ''}`, h('td.mono', String(i + 1)), h('td', h(`button.btn.small${sel ? '.primary' : '.ghost'}`, { onclick: () => { list.at[what] = i; render(); }, title: `Show this ${word} below` }, b ? nameOf(what, b) : 'empty')), ...facts,
      h('td.row', b && i < 127 && what === 'patterns' ? h('button.btn.small.ghost', { disabled: !g.connected, title: 'Select it on the MD16, by program change (needs RX PATT/SONG on)', onclick: () => choose(what, i) }, 'Select') : null,
        b ? h('button.btn.small.ghost', { title: `Clear ${word} ${i + 1} (Send writes it; Undo above brings it back)`, onclick: () => put(what, i, null) }, 'Clear') : null));
  }

  function patternCard(i) {
    const b = S.patternAt(st, i);
    if (!b) return h('div.card.wide', h('h2', `Pattern ${i + 1}`), h('p.muted', 'Empty. Add hits on the Pattern page, or copy a pattern here.'));
    const p = M.decodePattern(b);
    const edit = (change) => tryPut('patterns', i, () => { const n = M.decodePattern(b); change(n); return M.encodePattern(n); });
    const uses = new Map();
    for (const x of p.hits) uses.set(x.sound, (uses.get(x.sound) ?? 0) + 1);
    const cell = (s, f) => {
      const v = P.read([0, ...p.sounds[s]], f), set = (x) => edit((n) => { n.sounds[s] = Array.from(P.write([0, ...n.sounds[s]], f, x)).slice(1); });
      return f[5] === P.OFF_ON ? toggle(v, set, f[6]) : Array.isArray(f[5][0]) ? select(f[5], v, set, `${f[1]}: ${f[6]}`) : number(v, f[5][0], f[5][1], set, `${f[1]}: ${f[6]}`);
    };
    return h('div.col', h('div.card.wide', h('h2', `Pattern ${i + 1}`), h('div.col',
      h('div.row', field('Name', nameBox(p.name, (v) => edit((n) => { n.name = v; }))),
        field('Beats per bar', select(upTo(16).map((v) => [v, String(v + 1)]), p.flags & 15, (v) => edit((n) => { n.flags = (n.flags & ~15) | v; }))),
        field('Auto voice', toggle((p.flags >> 4) & 1, (v) => edit((n) => { n.flags = (n.flags & ~16) | v << 4; }), 'Finds a free voice by itself'))),
      ...[0, 4].map((ab) => h('div.row', OWN.filter((o) => o[2] === ab).map(([label, byte, shift, options]) => field(label, select(options, (p.steps[byte] >> shift) & 15, (v) => edit((n) => { n.steps[byte] = (n.steps[byte] & ~(15 << shift)) | v << shift; })))))),
      h('div.row', h('span.small.muted', { title: 'The voices in the stereo output' }, 'Stereo mix'), upTo(8).map((k) => field(String(k + 1), toggle((p.mix >> (7 - k)) & 1, (v) => edit((n) => { n.mix = (n.mix & ~(128 >> k)) | (v ? 128 >> k : 0); }), `Voice ${k + 1}`)))),
      shortNote('The pattern brings these when it is selected: they replace the ones of the Setup page.'))),
    h('div.card.wide', h('h2', 'Sounds', h('span.muted', `  ${p.sounds.length} in this pattern`)), h('div.col',
      shortNote('What its hits play. A pattern keeps its own sounds: a change here changes every hit with that sound.'),
      h('div.table-wrap.kit-wrap', h('table.list.kit-table', h('thead', h('tr', h('th', 'No.'), h('th', 'Hits'), P.SOUND_FIELDS.map((f) => h('th', { title: `${f[1]}: ${f[6]}` }, f[7])))),
        h('tbody', p.sounds.map((_x, s) => h('tr', h('td.mono', String(s + 1)), h('td', String(uses.get(s) ?? 0)), P.SOUND_FIELDS.map((f) => h('td', cell(s, f)))))))))));
  }
  function songCard(i) {
    const b = S.songAt(st, i);
    if (!b) return h('div.card.wide', h('h2', `Song ${i + 1}`), h('p.muted', 'Empty. Add patterns on the Song page, or copy a song here.'));
    const s = M.decodeSong(b);
    const edit = (change) => tryPut('songs', i, () => { const n = M.decodeSong(b); change(n); return M.encodeSong(n); });
    const tempos = upTo(P.TEMPO[1] - P.TEMPO[0] + 1).map((v) => [v + P.TEMPO[0], String(v + P.TEMPO[0])]);
    return h('div.card.wide', h('h2', `Song ${i + 1}`), h('div.col',
      h('div.row', field('Name', nameBox(s.name, (v) => edit((n) => { n.name = v; }))),
        field('Start tempo', select([[0, 'OFF'], ...tempos], s.tempo, (v) => edit((n) => { n.tempo = v; if (!v) n.changes = []; }), 'OFF: the song plays at the tempo set'))),
      !s.tempo ? h('p.muted', 'Tempo changes need a start tempo.') : h('div.col', h('h3', 'Tempo changes'),
        s.changes.length ? h('div.table-wrap', h('table.list', h('thead', h('tr', ['At beat', 'Tempo', 'Rate', ''].map((t) => h('th', t)))),
          h('tbody', s.changes.map((c, k) => h('tr',
            h('td', beatBox(c.at, (v) => edit((n) => { n.changes[k].at = v; }))),
            h('td', select(tempos, c.tempo, (v) => edit((n) => { n.changes[k].tempo = v; }))),
            h('td', number(c.rate, 0, 254, (v) => edit((n) => { n.changes[k].rate = v; }), 'RATE: 0 changes at once, higher is slower')),
            h('td', h('button.btn.small.ghost', { title: 'Remove this change', onclick: () => edit((n) => { n.changes.splice(k, 1); }) }, 'Remove'))))))) : null,
        h('div.row', h('button.btn.small', { onclick: () => edit((n) => { const last = n.changes[n.changes.length - 1]; n.changes.push({ tempo: last?.tempo ?? n.tempo, at: Math.min(0xffff, (last?.at ?? 0) + 16), rate: 0 }); }) }, 'Add a change')))));
  }
  /** A place in a song: beats from 0, in quarters. */
  function beatBox(at, onchange) {
    const inp = h('input', { type: 'number', min: 0, max: 0xffff / 4, step: 0.25, value: at / 4, title: 'Beats from the start of the song (0 is its first), in quarters of a beat', onchange: () => onchange(Math.max(0, Math.min(0xffff, Math.round((Number(inp.value) || 0) * 4)))) });
    return inp;
  }

  function render() {
    clear(top); clear(body);
    const what = list.tab, isP = what === 'patterns';
    top.append(h('h1', 'Pattern details'),
      h('div.tabs', [['patterns', 'Patterns'], ['songs', 'Songs']].map(([key, l]) => h(`button${key === what ? '.active' : ''}`, { type: 'button', onclick: () => { list.tab = key; list.scroll = 0; render(); } }, l))),
      h('button.btn.small', { onclick: () => copyTo(what), title: isP ? 'Copy a pattern with its sounds into another place' : 'Copy a song into another place' }, 'Copy...'),
      h('label.small', { title: 'Show the empty places too' }, h('input', { type: 'checkbox', checked: list.all, onchange: (e) => { list.all = !!e.target.checked; render(); } }), ' Show empty'),
      shortNote('Nothing is written until Send.'));
    const rows = upTo(M.PLACES).map((i) => row(what, i)).filter(Boolean);
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { list.scroll = wrap.scrollTop; }, style: { maxHeight: '40vh' } }, h('table.list',
      h('thead', h('tr', (isP ? ['No.', 'Name', 'Length', 'Hits', ''] : ['No.', 'Name', 'Steps', 'Tempo', '']).map((t) => h('th', t)))), h('tbody', rows)));
    body.append(h('div.card.wide', rows.length ? wrap : h('p.muted', st.copy ? 'All empty.' : 'Not read yet: Get all reads the unit.')));
    if (rows.length) body.append(isP ? patternCard(list.at.patterns) : songCard(list.at.songs));
    setTimeout(() => { if (list.scroll) wrap.scrollTop = list.scroll; }, 0);
  }
  const off = g.on('groove-batch', render);
  render();
  return { destroy() { off?.(); bar.destroy?.(); } };
}
