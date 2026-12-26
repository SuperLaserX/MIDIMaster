// The XR10's Pattern list page: the 99 user patterns and 20 songs as tables (they have no names on the unit), time
// signature, copy and delete. Every edit is kept in the editor until Send (akai-xr10.js, def.groove.batch).
import { h, clear, formDialog, shortNote, toast } from '../../core/ui/dom.js';
import { batchBar } from '../generic/views/groove-common.js';
import * as M from './akai-xr10-memory.js';
import * as S from './akai-xr10-model.js';
import { PRESET_NAMES, PRESET_TEMPO } from './akai-xr10-data.js';

const list = { tab: 'patterns', all: false, scroll: 0 };
const SIGS = M.DENOMS.flatMap(([den]) => Array.from({ length: den }, (_, i) => [M.sigByte(i + 1, den), `${i + 1}/${den}`]));

/** The pattern with another time signature: the same hits, as many bars as they need (4 at most). */
export function withSig(bytes, sig) {
  const p = M.decodePattern(bytes), bars = Math.min(4, Math.max(1, Math.ceil(p.length / M.sigOf(sig).bar))), length = bars * M.sigOf(sig).bar;
  const hits = p.hits.filter((x) => x.tick < length);
  return { bytes: hits.length ? M.encodePattern({ ...p, sig, length, hits }) : null, lost: p.hits.length - hits.length };
}

export function listsPage(root, g, def) {
  const st = S.stateOf(g);
  const bar = batchBar(g, def), body = h('div'), top = h('div.obj-top.groove-top');
  root.append(top, bar, body);
  const put = (what, i, bytes) => { S.keep(st, what, i, bytes); g.emit('groove-batch', { reload: true }); };
  const itemAt = (what, i) => (what === 'patterns' ? S.patternAt(st, i) : S.songAt(st, i));
  const word = (what, b) => (what === 'patterns' ? S.patternWord(b) : S.songWord(b));
  const total = (what) => (what === 'patterns' ? M.PATTERNS : M.SONGS);

  async function copyTo(what) {
    const own = Array.from({ length: total(what) }, (_, i) => ({ value: String(i), label: `${S.pp2(i + 1)}  ${word(what, itemAt(what, i))}` }));
    // the preset rhythms a full dump brought along
    const presets = what === 'patterns' && st.copy?.presets ? PRESET_NAMES.slice(27).flatMap((n, k) => M.TYPES.map((t, type) => ({ value: `p${27 + k}.${type}`, label: `Preset ${28 + k} ${n} ${t}` }))) : [];
    const r = await formDialog(what === 'patterns' ? 'Copy a pattern' : 'Copy a song', [{ key: 'from', label: 'From', type: 'select', value: '0', options: [...own, ...presets] }, { key: 'to', label: 'To', type: 'select', value: '0', options: own }], 'Copy');
    if (!r) return;
    let bytes = null;
    if (r.from[0] === 'p') {
      const [no, type] = r.from.slice(1).split('.').map(Number), x = M.presetPattern(st.copy.presets, no, type), t = PRESET_TEMPO[no];
      bytes = x?.hits.length ? M.encodePattern({ tempo: (t & 0x7f) + 40, sig: M.sigByte(t & 0x80 ? 3 : 4, 4), ...x }) : null;
    } else bytes = itemAt(what, Number(r.from));
    if (!bytes) { toast('That one is empty.', 'warn', 3000); return; }
    put(what, Number(r.to), Uint8Array.from(bytes));
  }
  const deleteBtn = (what, i, name) => h('button.btn.small.ghost', { title: `Delete ${name} (Send writes it; Undo above brings it back)`, onclick: () => put(what, i, null) }, 'Delete');
  function sigSelect(i, b) {
    const s = h('select', { title: 'Time signature: the hits stay where they are', onchange: () => { const r = withSig(b, Number(s.value)); if (r.lost) toast(`${r.lost} hits after the new end left out.`, 'warn', 5000); put('patterns', i, r.bytes); } }, SIGS.map(([v, l]) => h('option', { value: v }, l)));
    s.value = String(b[1]);
    return s;
  }
  const emptyRow = (i, span) => (list.all ? h('tr', h('td.mono', S.pp2(i + 1)), h('td.muted', { colSpan: span }, 'empty')) : null);
  function patternRow(i) {
    const b = S.patternAt(st, i);
    if (!b) return emptyRow(i, 6);
    const p = M.decodePattern(b), kit = S.kitNow(st), sounds = [...new Set(p.hits.map((x) => x.sound))];
    return h('tr', h('td.mono', S.pp2(i + 1)), h('td', String(p.tempo)), h('td', sigSelect(i, b)), h('td', String(S.barsOf(p))), h('td', String(p.hits.length)),
      h('td', { title: sounds.map((s) => S.soundText(s, kit)).join(', ') }, `${sounds.slice(0, 5).map(S.soundName).join(', ')}${sounds.length > 5 ? ' ...' : ''}`), h('td', deleteBtn('patterns', i, `pattern ${S.pp2(i + 1)}`)));
  }
  function songRow(i) {
    const b = S.songAt(st, i);
    if (!b) return emptyRow(i, 4);
    const s = M.decodeSong(b), name = (x) => (x.user ? `USER ${S.pp2(x.no + 1)}` : `${PRESET_NAMES[x.no] ?? '?'} ${M.TYPES[x.type] ?? '?'}`);
    return h('tr', h('td.mono', S.pp2(i + 1)), h('td', String(s.tempo)), h('td', String(s.steps.length)), h('td', `${s.steps.slice(0, 6).map(name).join(', ')}${s.steps.length > 6 ? ' ...' : ''}`), h('td', deleteBtn('songs', i, `song ${S.pp2(i + 1)}`)));
  }
  function render() {
    clear(top); clear(body);
    const isP = list.tab === 'patterns';
    top.append(h('h1', 'Pattern list'),
      h('div.tabs', [['patterns', 'Patterns'], ['songs', 'Songs']].map(([key, l]) => h(`button${key === list.tab ? '.active' : ''}`, { type: 'button', onclick: () => { list.tab = key; list.scroll = 0; render(); } }, l))),
      h('button.btn.small', { onclick: () => copyTo(list.tab), title: isP ? 'Copy a pattern into another place' : 'Copy a song into another place' }, 'Copy...'),
      h('label.small', { title: 'Show the empty places too' }, h('input', { type: 'checkbox', checked: list.all, onchange: (e) => { list.all = !!e.target.checked; render(); } }), ' Show empty'),
      shortNote('Time signature, copy, delete. The hits are edited on the Pattern page, the steps on the Song page. Nothing is written until Send.'));
    const rows = Array.from({ length: total(list.tab) }, (_, i) => (isP ? patternRow(i) : songRow(i))).filter(Boolean);
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { list.scroll = wrap.scrollTop; } }, h('table.list.kit-table',
      h('thead', h('tr', (isP ? ['No.', 'Tempo', 'Time', 'Bars', 'Hits', 'Sounds', ''] : ['No.', 'Tempo', 'Steps', 'Patterns', '']).map((t) => h('th', t)))), h('tbody', rows)));
    body.append(h('div.card.wide', rows.length ? wrap : h('p.muted', st.copy ? 'All empty.' : 'Not read yet: Get all reads the unit.')));
    setTimeout(() => { if (list.scroll) wrap.scrollTop = list.scroll; }, 0);
  }
  const off = g.on('groove-batch', render);
  render();
  return { destroy() { off?.(); bar.destroy?.(); } };
}
