// The DR-880's Pattern list page: user patterns and songs as tables with the settings the groove pages do not show, the
// chords and fill-ins of a pattern, and the 80 favorites (kept in the system data). Every edit stays in the editor
// until Send changes (boss-dr880.js, def.groove.batch).
import { h, clear, formDialog, shortNote, toast } from '../../core/ui/dom.js';
import { charRange, nameInput } from '../generic/namefield.js';
import { batchBar } from '../generic/views/groove-common.js';
import { lazySelect } from '../generic/views/lazyselect.js';
import * as D from './boss-dr880-data.js';
import * as S from './boss-dr880-model.js';

const NAME = { length: 14, chars: charRange(32, 126), help: '14 characters of the DR-880\'s display' };
const list = { tab: 'patterns', all: false, scroll: 0, pattern: 0 };
const TABS = [['patterns', 'Patterns'], ['songs', 'Songs'], ['chords', 'Chords and fill-ins'], ['favorites', 'Favorites']];
const SHIFTS = Array.from({ length: 25 }, (_, i) => [i - 12, i > 12 ? `+${i - 12}` : String(i - 12)]);
const ONOFF = [[0, 'OFF'], [1, 'ON']], SOURCE = [[0, 'SONG'], [1, 'PATTERN']];
const KEYS = [[-1, '--'], ...S.KEY_NAMES.map((k, i) => [i, k])], REC_KEYS = S.KEY_NAMES.map((k, i) => [i, k]);
const s8 = (v) => (v > 127 ? v - 256 : v);
const u16 = (d, a) => d[a] | (d[a + 1] << 8);
export const favoriteAt = (sys, i) => { const v = new DataView(sys.buffer, sys.byteOffset), g = (k) => v.getInt32(4 * (k + i), true); return { kind: g(31), bank: g(111), no: g(191), gfxOn: g(271), gfxBank: g(351), gfxNo: g(431) }; };
export function putFavorite(sys, i, f) { const d = Uint8Array.from(sys), v = new DataView(d.buffer); [f.kind, f.bank, f.no, f.gfxOn, f.gfxBank, f.gfxNo].forEach((x, k) => v.setInt32(4 * (31 + 80 * k + i), x, true)); return d; }

export function listsPage(root, g, def) {
  const st = S.stateOf(g), bar = batchBar(g, def), top = h('div.obj-top.groove-top'), body = h('div');
  root.append(top, bar, body);
  let gone = false;
  const changed = () => g.emit('groove-batch', { reload: true });
  const put = (kind, i, item) => { S.keep(st, kind, i, item); changed(); };
  const editHead = (kind, i, fn) => { const x = S.itemAt(st, kind, i), head = Uint8Array.from(x.head); fn(head); put(kind, i, { ...x, head }); };
  const pick = (options, value, title, fn) => { const sel = lazySelect(options, value, { title, 'aria-label': title, onchange: () => fn(Number(sel.value)) }); return sel; };
  const amount = (value, lo, hi, title, fn) => { const x = h('input', { type: 'number', min: lo, max: hi, value, title, 'aria-label': title, style: 'width:5em', onchange: () => { const v = Math.round(Number(x.value)); if (x.value !== '' && Number.isFinite(v)) fn(Math.max(lo, Math.min(hi, v))); else x.value = value; } }); return x; };
  const places = (kind, presets, count) => [...presets.map((n, i) => [i, `${kind === 'kits' ? S.kitText(0, i) : S.shortText(0, i)} ${n}`]),
    ...Array.from({ length: count }, (_, i) => [1000 + i, `${kind === 'kits' ? S.kitText(1, i) : S.shortText(1, i)} ${S.itemName(kind, S.itemAt(st, kind, i))}`.trim()])];
  const kitChoices = () => places('kits', D.KIT_NAMES, 100);
  const tscChoices = () => places('tscs', Array.from({ length: 20 }, (_, i) => S.nameOf(S.presetTsc(i))), 20);
  const gfxChoices = () => places('gfxs', Array.from({ length: 50 }, (_, i) => S.nameOf(S.presetGfx(i))), 50);
  const refPick = (options, d, a, title, fn) => pick(options, d[a] * 1000 + d[a + 1], title, (v) => fn((x) => { x[a] = v >= 1000 ? 1 : 0; x[a + 1] = v % 1000; }));
  const clearBtn = (kind, i, what) => h('button.btn.small.ghost', { title: `Clear ${what} (Undo above brings it back)`, onclick: () => put(kind, i, kind === 'patterns' ? S.emptyPattern() : S.emptySong()) }, 'Clear');

  async function copy(kind) {
    const isP = kind === 'patterns', count = S.COUNTS[kind];
    const own = Array.from({ length: count }, (_, i) => { const x = S.itemAt(st, kind, i), none = isP ? S.isEmptyPattern(x) : S.isEmptySong(x); return { value: String(500 + i), label: `U${S.pp(i + 1)} ${x ? (none ? '(empty)' : S.itemName(kind, x)) : ''}` }; });
    const from = isP ? [...D.PATTERN_NAMES.map((n, i) => ({ value: String(i), label: `P${S.pp(i + 1)} ${n}` })), ...own] : own;
    const r = await formDialog(isP ? 'Copy a pattern' : 'Copy a song', [{ key: 'from', label: 'From', type: 'select', value: from[0].value, options: from }, { key: 'to', label: 'To', type: 'select', value: '500', options: own }], 'Copy');
    if (!r) return;
    if (isP) await S.loadPresets();
    const x = isP ? S.refPattern(st, Number(r.from)) : S.itemAt(st, kind, Number(r.from) - 500);
    if (!x) { toast('That one was not read yet: Get all first.', 'warn', 3500); return; }
    put(kind, Number(r.to) - 500, isP ? { head: Uint8Array.from(x.head), chords: x.chords, notes: x.notes } : { head: Uint8Array.from(x.head), steps: [...x.steps] });
  }

  const empty = (label, n) => h('tr', h('td.mono', label), h('td.muted', { colSpan: n }, 'empty'));
  function patternRow(i, kits, tscs) {
    const p = S.itemAt(st, 'patterns', i), label = `U${S.pp(i + 1)}`;
    if (S.isEmptyPattern(p)) return list.all ? empty(label, 12) : null;
    const d = p.head, edit = (fn) => editHead('patterns', i, fn), n = S.readEvents(p.notes).events.length;
    const at = (a, options, title, value = d[a]) => h('td', pick(options, value, title, (v) => edit((x) => { x[a] = v & 255; })));
    return h('tr', h('td.mono', label), h('td', nameInput(NAME, S.latin(d, 0, 14), (t) => edit((x) => S.putName(x, 0, 14, t)), { label: `Name of pattern ${label}` })),
      h('td', S.BEATS[d[14]]?.join('/') ?? '?'), h('td', String(u16(d, 24))), h('td', String(u16(d, 26))), h('td', String(n)),
      h('td', refPick(kits, d, 19, 'Kit Number', edit)), at(21, ONOFF, 'TSC Switch'), h('td', refPick(tscs, d, 22, 'TSC Number', edit)),
      at(15, ONOFF, 'Arrange: the bass follows the chords'), at(16, KEYS, 'Key', s8(d[16])), at(17, REC_KEYS, 'Rec.Key'), at(18, SHIFTS, 'Key Shift', s8(d[18])),
      h('td', clearBtn('patterns', i, `pattern ${label}`)));
  }
  function songRow(i, kits, tscs) {
    const s = S.itemAt(st, 'songs', i), label = `U${S.pp(i + 1)}`;
    if (S.isEmptySong(s)) return list.all ? empty(label, 12) : null;
    const d = s.head, edit = (fn) => editHead('songs', i, fn), word = (a) => (v) => edit((x) => { x[a] = v & 255; x[a + 1] = v >> 8; });
    const at = (a, options, title, value = d[a]) => h('td', pick(options, value, title, (v) => edit((x) => { x[a] = v & 255; })));
    return h('tr', h('td.mono', label), h('td', nameInput(NAME, S.latin(d, 0, 14), (t) => edit((x) => S.putName(x, 0, 14, t)), { label: `Name of song ${label}` })),
      h('td', String(s.steps.length)), h('td', pick([[19, 'OFF'], ...Array.from({ length: 241 }, (_, k) => [20 + k, String(20 + k)])], u16(d, 22), 'Init.Tempo (OFF: the first pattern\'s)', word(22))),
      at(14, SHIFTS, 'Key Shift', s8(d[14])), h('td', amount(u16(d, 24) + 1, 1, 65536, 'Loop Start', (v) => word(24)(v - 1))), h('td', amount(u16(d, 26) + 1, 1, 65536, 'Loop End', (v) => word(26)(v - 1))),
      at(15, SOURCE, 'Kit Select: the song\'s kit, or each pattern\'s'), h('td', refPick(kits, d, 16, 'Kit Number', edit)), at(18, SOURCE, 'TSC Select'), at(19, ONOFF, 'TSC Switch'), h('td', refPick(tscs, d, 20, 'TSC Number', edit)),
      h('td', clearBtn('songs', i, `song ${label}`)));
  }
  const table = (heads, rows, none) => {
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { list.scroll = wrap.scrollTop; } }, h('table.list.kit-table', h('thead', h('tr', heads.map((t) => h('th', t)))), h('tbody', rows)));
    body.append(h('div.card.wide', rows.length ? wrap : h('p.muted', none)));
    setTimeout(() => { if (list.scroll) wrap.scrollTop = list.scroll; }, 0);
  };
  const patternChoices = () => Array.from({ length: 500 }, (_, i) => { const p = S.itemAt(st, 'patterns', i); return [i, `U${S.pp(i + 1)} ${p ? (S.isEmptyPattern(p) ? '(empty)' : S.itemName('patterns', p)) : ''}`.trim()]; });

  function chordsTab() {
    const i = list.pattern, p = S.itemAt(st, 'patterns', i);
    body.append(h('div.row', h('label', 'Pattern ', pick(patternChoices(), i, 'The pattern whose chords and fill-ins are shown', (v) => { list.pattern = v; render(); }))));
    if (!p) { body.append(h('p.muted', 'Not read yet: Get all reads the DR-880.')); return; }
    const m = S.patternModel(p, st), bar1 = S.barTicks(p.head[14]), beat = 384 / m.timeSig[1], mine = m.events.filter((e) => e.part === 'C');
    const save = () => put('patterns', i, S.patternBytes(m));
    const where = (e) => { const bars = Math.max(1, Math.ceil(m.length / bar1)); return h('td', amount(Math.floor(e.tick / bar1) + 1, 1, bars, 'Measure', (v) => { e.tick = (v - 1) * bar1 + (e.tick % bar1); save(); }), ' ', amount(Math.floor((e.tick % bar1) / beat) + 1, 1, m.timeSig[0], 'Beat', (v) => { e.tick = Math.floor(e.tick / bar1) * bar1 + (v - 1) * beat + (e.tick % beat); save(); }), ' ', amount(e.tick % beat, 0, beat - 1, 'Ticks after the beat (96 a quarter note)', (v) => { e.tick += v - (e.tick % beat); save(); })); };
    const del = (e) => h('td', h('button.btn.small.ghost', { onclick: () => { m.events.splice(m.events.indexOf(e), 1); save(); } }, 'Delete'));
    const row = (e) => {
      if (e.ctl === 'fill') return h('tr', where(e), h('td', 'Fill-in'), h('td', { colSpan: 4 }, pick(Array.from({ length: 100 }, (_, k) => [k, `Fill ${k + 1}`]), e.value, 'Fill-in', (v) => { e.value = v; save(); })), del(e));
      if (e.ctl !== 'chord') return h('tr', where(e), h('td.muted', { colSpan: 5 }, 'Other data (kept)'), del(e));
      const c = S.chordOf(e.value), set = (patch) => { e.value = S.chordNumber({ ...c, ...patch }); save(); };
      return h('tr', where(e), h('td', h('b', S.chordText(e.value))), h('td', pick(S.KEYS.map((k, n) => [n, k]), c.root, 'Root', (v) => set({ root: v }))),
        h('td', pick(S.CHORDS.map(([t, v]) => [v, t]), c.type, 'Chord type', (v) => set({ type: v }))),
        h('td', pick([[15, 'as the root'], ...S.KEYS.map((k, n) => [n, k])], c.on, 'Bass note (chord over bass)', (v) => set({ on: v }))),
        h('td', pick([-3, -2, -1, 0, 1, 2, 3].map((v) => [v, v > 0 ? `+${v}` : String(v)]), c.octave, 'Octave', (v) => set({ octave: v }))), del(e));
    };
    const add = (ctl, value) => { const last = mine.filter((e) => e.ctl === ctl).at(-1); m.events.push({ part: 'C', tick: last ? Math.min(m.length - bar1, Math.floor(last.tick / bar1) * bar1 + bar1) : 0, ctl, value }); save(); };
    table(['Measure, beat, ticks', 'Chord', 'Root', 'Type', 'Bass', 'Octave', ''], mine.map(row), 'No chords or fill-ins in this pattern.');
    body.append(h('div.row', h('button.btn.small', { onclick: () => add('chord', S.chordNumber({ root: 0, on: 15, type: 0x1b, octave: 0 })) }, 'Add chord'), h('button.btn.small', { onclick: () => add('fill', 0) }, 'Add fill-in')));
  }
  function favoritesTab() {
    const sys = g.loadedKeys?.has('system') ? g.objectData?.system : null;
    if (!sys || !st.copy.sys) { body.append(h('p.muted', 'Not read yet: Get all reads the DR-880.')); return; }
    const songs = Array.from({ length: 100 }, (_, i) => [i, `U${S.pp(i + 1)} ${S.itemName('songs', S.itemAt(st, 'songs', i))}`.trim()]);
    const patterns = Array.from({ length: 1000 }, (_, v) => [v, `${S.refText(v)} ${S.refName(st, v)}`.trim()]), gfx = gfxChoices();
    const rows = Array.from({ length: 80 }, (_, i) => {
      const f = favoriteAt(sys, i), set = (patch) => { g.setObjectData('system', putFavorite(g.objectData.system, i, { ...f, ...patch })); changed(); };
      return h('tr', h('td.mono', `Bank ${(i >> 2) + 1}, ${(i & 3) + 1}`), h('td', pick([[0, '(none)'], [1, 'Song'], [2, 'Pattern']], f.kind, 'What it calls up', (v) => set({ kind: v, bank: 0, no: 0 }))),
        h('td', f.kind === 1 ? pick(songs, f.no, 'Song', (v) => set({ bank: 0, no: v })) : f.kind === 2 ? pick(patterns, f.bank * 500 + f.no, 'Pattern', (v) => set({ bank: v >= 500 ? 1 : 0, no: v % 500 })) : ''),
        h('td', pick(ONOFF, f.gfxOn, 'Call up a guitar effect too', (v) => set({ gfxOn: v }))), h('td', f.gfxOn ? pick(gfx, f.gfxBank * 1000 + f.gfxNo, 'Guitar effect', (v) => set({ gfxBank: v >= 1000 ? 1 : 0, gfxNo: v % 1000 })) : ''));
    });
    table(['Favorite', 'Calls up', 'Which', 'Guitar effect', 'Which'], rows, '');
  }
  function render() {
    if (gone) return;
    clear(top); clear(body);
    const kind = list.tab, table2 = kind === 'patterns' || kind === 'songs';
    top.append(h('h2', 'Pattern list'),
      h('div.tabs', TABS.map(([k, l]) => h(`button${k === kind ? '.active' : ''}`, { type: 'button', onclick: () => { list.tab = k; list.scroll = 0; render(); } }, l))),
      table2 ? h('button.btn.small', { onclick: () => copy(kind).catch((e) => g.error?.(e, 'Copy')), title: kind === 'patterns' ? 'Copy a preset or user pattern into a user pattern' : 'Copy a song into another place' }, 'Copy...') : null,
      table2 ? h('label.small', { title: 'Show the empty places too' }, h('input', { type: 'checkbox', checked: list.all, onchange: (e) => { list.all = !!e.target.checked; render(); } }), ' Show empty') : null,
      shortNote('Nothing is written until Send changes. Notes are edited on the Pattern page, song steps on the Song page.'));
    if (kind === 'chords') return chordsTab();
    if (kind === 'favorites') return favoritesTab();
    const kits = kitChoices(), tscs = tscChoices(), isP = kind === 'patterns';
    const rows = Array.from({ length: S.COUNTS[kind] }, (_, i) => (isP ? patternRow(i, kits, tscs) : songRow(i, kits, tscs))).filter(Boolean);
    return table(isP ? ['No.', 'Name', 'Beat', 'Measures', 'Tempo', 'Notes', 'Kit', 'TSC', 'TSC Number', 'Arrange', 'Key', 'Rec.Key', 'Key Shift', ''] : ['No.', 'Name', 'Steps', 'Init.Tempo', 'Key Shift', 'Loop Start', 'Loop End', 'Kit Select', 'Kit', 'TSC Select', 'TSC', 'TSC Number', ''],
      rows, st.copy.useq ? 'All empty.' : 'Not read yet: Get all reads the DR-880.');
  }
  const off = g.on('groove-batch', render);
  render();
  return { destroy() { gone = true; off?.(); bar.destroy?.(); } };
}
