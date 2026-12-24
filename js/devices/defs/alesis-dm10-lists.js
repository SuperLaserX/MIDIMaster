// The DM10's Sequence list page: its 100 sequences with their name, time signature, bars, loop and tempo, and copy, new and
// factory again. Every edit is kept in the editor until Send (alesis-dm10.js, def.groove.batch).
import { h, clear, formDialog, shortNote, toast } from '../../core/ui/dom.js';
import { batchBar } from '../generic/views/groove-common.js';
import { nameInput } from '../generic/namefield.js';
import { objectApi } from '../generic/objects.js';
import * as M from './alesis-dm10-memory.js';
import * as S from './alesis-dm10-model.js';
import { pp2 } from './alesis-dm10-params.js';

const view = { scroll: 0 };
export const NAME_FIELD = { length: M.NAME - 1, chars: (c) => (c >= 32 && c < 127) || c === 0xf1, help: '12 characters: letters, digits, signs and ñ' };
/** Change a sequence's facts; notes after its new end go. */
export function withFacts(bytes, facts) {
  const s = { ...M.decodeSequence(bytes), ...facts }, end = M.barTicks(s) * s.bars;
  return M.encodeSequence({ ...s, drums: s.drums.filter((e) => e.tick < end), accomp: s.accomp.filter((e) => e.tick < end) });
}

export function sequencesPage(root, g, def, { load, loadLabel }) {
  const st = S.stateOf(g), obj = def.objects[0];
  const bar = batchBar(g, def), body = h('div'), top = h('div.obj-top.groove-top');
  root.append(top, bar, body);
  const put = (i, bytes) => { S.keep(st, 'sequences', i, bytes); g.emit('groove-batch', { reload: true }); };
  const word = (i) => { const b = S.storedSequence(st, i); return `${pp2(i)}  ${b ? M.getName(b) : S.sequenceSlotName(i)}`; };
  async function copyTo() {
    const all = Array.from({ length: M.SEQUENCES }, (_, i) => ({ value: String(i), label: word(i) }));
    const r = await formDialog('Copy a sequence', [{ key: 'from', label: 'From', type: 'select', value: '0', options: all }, { key: 'to', label: 'To', type: 'select', value: '75', options: all }], 'Copy');
    if (!r) return;
    const b = S.sequenceAt(st, Number(r.from));
    if (!b) { toast('That one is known by its name only: Load from firmware opens the factory sequences.', 'warn', 5000); return; }
    put(Number(r.to), Uint8Array.from(b));
  }
  const choice = (options, value, onChange, title) => h('select', { title, onchange: (e) => onChange(Number(e.target.value)) }, options.map(([v, t]) => h('option', { value: String(v), selected: v === value }, t)));
  const number = (value, min, max, onChange, title) => h('input', { type: 'number', min, max, value, title, onchange: (e) => { const v = Math.max(min, Math.min(max, Math.round(Number(e.target.value) || min))); e.target.value = v; onChange(v); } });
  function row(i) {
    const b = S.sequenceAt(st, i), own = !!S.storedSequence(st, i);
    if (!b) return h('tr', h('td.mono', pp2(i)), h('td.muted', S.sequenceSlotName(i)), h('td.muted', { colSpan: 7 }, i < 75 ? 'factory' : 'empty'), h('td', i < 75 ? '' : h('button.btn.small.ghost', { title: 'An empty sequence of two bars', onclick: () => put(i, S.newSequence(i)) }, 'New')));
    const s = M.decodeSequence(b), set = (facts) => put(i, withFacts(b, facts));
    return h('tr', h('td.mono', pp2(i)), h('td', nameInput(NAME_FIELD, s.name, (name) => set({ name }), { label: `Name of sequence ${pp2(i)}` })),
      h('td', h('span.row', number(s.beats, 1, 24, (beats) => set({ beats }), 'Beats in a bar'), '/', choice([2, 4, 8, 16].map((v) => [v, String(v)]), s.unit, (unit) => set({ unit }), 'What a beat is'))),
      h('td', number(s.bars, 1, 99, (bars) => set({ bars }), 'Bars; notes after the end go')),
      h('td', choice([[0, 'OFF'], [1, 'ON']], s.loop, (loop) => set({ loop }), 'Starts again at its end')),
      h('td', number(s.tempo, 30, 300, (tempo) => set({ tempo }), 'BPM')),
      h('td.mono', String(s.drums.length)), h('td.mono', String(s.accomp.length)), h('td.small.muted', own ? 'stored' : 'factory'),
      h('td', own ? h('button.btn.small.ghost', { title: i < 75 ? 'The DM10\'s own sequence again' : 'Take it off the DM10', onclick: () => put(i, null) }, i < 75 ? 'Factory' : 'Clear') : ''));
  }
  function render() {
    clear(top); clear(body);
    top.append(h('h2', 'Sequence list'),
      h('button.btn.small', { onclick: () => copyTo(), title: 'Copy a sequence into another place' }, 'Copy...'),
      h('button.btn.small', { onclick: () => load(objectApi(g, obj, { refresh: render })).catch((err) => g.error(err, 'Load from firmware')), title: 'Open the factory kits and sequences from the sound ROM file of Alesis. They are kept in the Branch Library and open with the device; another file replaces them' }, loadLabel()),
      shortNote('The notes are edited on the Pattern page. Nothing is written until Send.'));
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { view.scroll = wrap.scrollTop; } }, h('table.list.kit-table',
      h('thead', h('tr', ['No.', 'Name', 'Time Sig', '#Bars', 'Loop', 'Tempo', 'Drum notes', 'Accomp notes', '', ''].map((t) => h('th', t)))),
      h('tbody', Array.from({ length: M.SEQUENCES }, (_, i) => row(i)))));
    body.append(h('div.card.wide', wrap));
    setTimeout(() => { if (view.scroll) wrap.scrollTop = view.scroll; }, 0);
  }
  const off = g.on('groove-batch', render);
  render();
  return { destroy() { off?.(); bar.destroy?.(); } };
}
