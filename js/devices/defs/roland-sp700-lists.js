// The Lists page of the SP-700: volume IDs, quick load lists, mark sets and preset templates. The first two can be changed here as on
// the unit (delete, sort, a new ID); the other two are for reading. Layouts read from its program; docs/devices/roland-sp700.md.
import { h, clear, toast, shortNote } from '../../core/ui/dom.js';
import { formatParam, readParam } from '../../core/model/memmap.js';
import { TNAME, TDATA, PRESETS, TEMPLATE_PARAMS, REGION } from './roland-sp700-data.js';

const text = (d, at, n) => { let t = ''; for (let i = at; i < at + n && d[i]; i++) t += String.fromCharCode(d[i]); return t; };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const abc = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// ------------------------------------------------------------------ volume IDs: 200 x 3 characters, how many, the one selected last
export const IDS = 200, IDLEN = 3, COUNT = 600;
export const idsOf = (d) => Array.from({ length: Math.min(d[COUNT], IDS) }, (_, i) => text(d, IDLEN * i, IDLEN)), selectedId = (d) => text(d, COUNT + 1, IDLEN);
export function withIds(d, list) {
  const o = Uint8Array.from(d); o.fill(0x7f, 0, COUNT); list.forEach((t, i) => { for (let k = 0; k < IDLEN; k++) o[IDLEN * i + k] = t.padEnd(IDLEN).charCodeAt(k); }); o[COUNT] = list.length; return o;
}
/** The unit's order of IDs: signs and digits, then A a B b ... */
const weight = (c) => (/[a-z]/i.test(c) ? 256 + 2 * (c.toUpperCase().charCodeAt(0) - 65) + (c > 'Z' ? 1 : 0) : c.charCodeAt(0));
export const sortIds = (d) => withIds(d, idsOf(d).sort((a, b) => [0, 1, 2].map((k) => weight(a[k]) - weight(b[k])).find((v) => v) ?? 0));
/** A new ID as the unit keeps it, or an error that says what to change. */
export function newId(d, t) {
  const id = String(t ?? '').slice(0, IDLEN).padEnd(IDLEN), l = idsOf(d); if (!id.trim() || !/^[ -~]{3}$/.test(id)) throw new Error('Type 1 to 3 letters, digits or signs.');
  if (l.includes(id)) throw new Error(`"${id.trim()}" is in the list already.`); if (l.length >= IDS) throw new Error(`The list is full: ${IDS} IDs.`); return withIds(d, [...l, id]);
}

// ------------------------------------------------------------------ quick load: 3 lists of 32 (name 16, time 5, drive), then a spare place
export const LISTS = ['Volume', 'Performance', 'Patch'], ENTRIES = 32, ENTRY = 22;
const FREE = Uint8Array.from([0x7f, 0x20, 0x20, 0x3a, ...Array(17).fill(0x20), 0x2d]), at = (list, i) => (list * ENTRIES + i) * ENTRY, isFree = (d, list, i) => d[at(list, i)] === 0x7f;
export const entriesOf = (d, list) => Array.from({ length: ENTRIES }, (_, i) => { if (isFree(d, list, i)) return null; const a = at(list, i), t = text(d, a, 16), drive = d[a + 21]; return { i, name: (t.startsWith('   :') ? t.slice(4) : t).trimEnd(), time: text(d, a + 16, 5).trim(), drive: drive < 8 ? String(drive) : '-' }; }).filter(Boolean);
export const deleteEntry = (d, list, i) => { const o = Uint8Array.from(d); o.set(FREE, at(list, i)); return o; };
/** By name; free places go to the end. */
export function sortEntries(d, list) {
  const o = Uint8Array.from(d), l = Array.from({ length: ENTRIES }, (_, i) => d.slice(at(list, i), at(list, i) + ENTRY)).map((b) => [String.fromCharCode(...b.subarray(0, 16)), b]).sort((a, b) => abc(a[0], b[0])); l.forEach(([, b], i) => o.set(b, at(list, i))); return o;
}

// ------------------------------------------------------------------ mark sets: 10 titles x 31, 10 labels x 7, 10 places in the stack x 2, the stack
export const MARKS = 10, TITLE = 31, LABEL = 7, WHERE = MARKS * (TITLE + LABEL), STACK = WHERE + 2 * MARKS;
export const marksOf = (d) => Array.from({ length: MARKS }, (_, i) => (d[WHERE + 2 * i] === 255 && d[WHERE + 2 * i + 1] === 255 ? null : { set: i < 5 ? 1 : 2, key: `F${(i % 5) + 1}`, page: text(d, TITLE * i, TITLE).replace(/^\[(.*?) *\]/, '$1').trim(), label: text(d, MARKS * TITLE + LABEL * i, LABEL).trim() }));
export const EMPTY_MARKS = (() => { const d = new Uint8Array(REGION.marks.size); for (let i = 0; i < MARKS; i++) { d.fill(0x20, TITLE * i, TITLE * i + TITLE - 1); d.set([0x20, 0x2d, 0x2d, 0x2d, 0x2d, 0x2d, 0x20], MARKS * TITLE + LABEL * i); } d.fill(255, WHERE, STACK); return d; })();
export const EMPTY_QUICK = (() => { const d = new Uint8Array(REGION.quick.size); for (let i = 0; i < d.length; i += ENTRY) d.set(FREE, i); return d; })();

// ------------------------------------------------------------------ preset templates: values only; the names are in the program
export const presetOf = (d, i) => { const t = new Uint8Array(TNAME + TDATA); t.set(d.subarray(TDATA * i, TDATA * (i + 1)), TNAME); return t; };
export const presetRows = (d) => TEMPLATE_PARAMS.map((p) => ({ group: `${p.section === 'tvf' ? 'Filter' : 'Amplifier'}: ${p.group}`, label: p.label, values: PRESETS.map((_, i) => String(formatParam(p, readParam(presetOf(d, i), p)))) }));

const KEYS = ['ids', 'quick', 'marks', 'preset'];
/** io: { read(api, place, size), put(ctx, place, bytes) -> messages, model }. */
export function listsPage(io) {
  const kept = new WeakMap(), stateOf = (g) => { if (!kept.has(g)) kept.set(g, { d: null, past: [], list: 0 }); return kept.get(g); };
  async function load(g) { const api = { g, ctx: g.ctx }, d = {}; for (const k of KEYS) d[k] = await io.read(api, REGION[k].at, REGION[k].size * REGION[k].count); Object.assign(stateOf(g), { d, past: [] }); return { ...d }; }
  /** Sends what differs, from the first byte to the last. */
  async function change(g, key, next, keep = true) {
    const s = stateOf(g), old = s.d[key]; if (same(old, next)) return false; let a = 0, b = next.length; while (old[a] === next[a]) a++; while (old[b - 1] === next[b - 1]) b--;
    for (const m of io.put(g.ctx, REGION[key].at + a, next.subarray(a, b))) await g.client.send(m); await g.client.drain?.(); if (keep) s.past.push([key, old]); s.d[key] = next; return true;
  }
  const undo = async (g) => { const s = stateOf(g), p = s.past.pop(); if (p) await change(g, p[0], p[1], false); };
  function view(root, g) {
    const s = stateOf(g), content = h('div.col'), top = h('div.row'); let busy = false, gone = false;
    const run = (what, f) => async () => { if (busy) return; busy = true; draw(); try { await f(); } catch (e) { if (!e?.cancelled) toast(`${what}: ${e.message}`, 'bad', 10000); } finally { busy = false; if (!gone) draw(); } };
    const button = (label, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: off || busy || !g.connected, onclick: f }, label), remove = (what, f, sign = 'Delete') => { const b = button(sign, `Delete ${what}`, f); b.setAttribute('aria-label', `Delete ${what}`); return b; };
    const get = run('Get from device', () => load(g)), table = (heads, rows) => h('div.table-wrap', h('table.table', h('thead', h('tr', heads.map((t) => h('th', t)))), h('tbody', rows))), cells = (l) => h('tr', l.map((x) => h('td', x))), card = (title, note, ...more) => h('div.card.col', h('div.card-title', h('h2', title)), h('div.small.muted', note), ...more);
    function idCard() {
      const l = idsOf(s.d.ids), inp = h('input', { type: 'text', size: 4, maxlength: IDLEN, spellcheck: false, 'aria-label': 'New volume ID', disabled: busy }), add = run('New ID', async () => { await change(g, 'ids', newId(s.d.ids, inp.value)); }); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
      return card(`Volume IDs (${l.length} of ${IDS})`, `Groups that names can start with, as in "BAS:Slap". Last selected on the unit: ${selectedId(s.d.ids).trim() || '-'}.`, h('div.row', inp, button('Add', 'Add this ID at the end of the list', add), button('Sort', 'Sort the IDs by letter', run('Sort', () => change(g, 'ids', sortIds(s.d.ids))), l.length < 2)),
        l.length ? h('div.row', l.map((t, i) => h('span', h('b.mono', t), ' ', remove(`ID ${t.trim()}`, run('Delete', () => change(g, 'ids', withIds(s.d.ids, l.filter((_, k) => k !== i)))), '×')))) : h('p.muted', 'No IDs.'));
    }
    function quickCard() {
      const l = entriesOf(s.d.quick, s.list), sel = h('select', { 'aria-label': 'Quick load list', onchange: () => { s.list = Number(sel.value); draw(); } }, LISTS.map((t, i) => h('option', { value: String(i), selected: i === s.list }, t)));
      return card('Quick load lists', 'Files on the SCSI drives that the unit loads from its page Quick Load. Add files on the unit: they are selected on its disk.', h('div.row', h('label', 'List ', sel), button('Sort', 'Sort this list by name', run('Sort', () => change(g, 'quick', sortEntries(s.d.quick, s.list))), !l.length)),
        l.length ? table(['No.', 'Name', 'Time (s)', 'Drive', ''], l.map((e) => cells([String(e.i + 1), e.name, e.time, e.drive, remove(`${e.i + 1}: ${e.name}`, run('Delete', () => change(g, 'quick', deleteEntry(s.d.quick, s.list, e.i))))]))) : h('p.muted', 'This list is empty.'));
    }
    const markCard = () => { const l = marksOf(s.d.marks).filter(Boolean); return card('Mark sets', 'Pages of the unit that its Mark button opens. Set them on the unit.', l.length ? table(['Set', 'Key', 'Page', 'Label'], l.map((m) => cells([String(m.set), m.key, m.page, m.label]))) : h('p.muted', 'No page is marked.')); };
    function presetCard() {
      let group = ''; const rows = presetRows(s.d.preset).flatMap((r) => { const head = r.group === group ? [] : [h('tr', h('th', { colspan: PRESETS.length + 1 }, r.group))]; group = r.group; return [...head, cells([r.label, ...r.values])]; });
      return card('Preset templates', 'Read only. "Use template..." on the Partial page puts one into a partial.', table(['Setting', ...PRESETS], rows));
    }
    function draw() {
      clear(top).append(button('Get from device', 'Read all four lists', get), button('Undo', 'Take back the last change on this page', run('Undo', () => undo(g)), !s.past.length)); clear(content);
      if (!s.d) content.append(h('p.muted', busy ? 'Reading the lists...' : g.connected ? 'Not read yet.' : `Connect the ${io.model} to read its lists.`)); else content.append(idCard(), quickCard(), markCard(), presetCard());
    }
    root.append(h('div.card.col', h('div.card-title', h('h2', 'Lists')), top, shortNote('Changes go to the unit at once. It forgets them when it is switched off: use its page System Load/Save, or a complete dump here.')), content);
    draw(); if (!s.d && g.connected) get(); return { destroy() { gone = true; } };
  }
  return { page: { key: 'lists', label: 'Lists', icon: '≣', view }, load, change, undo, stateOf };
}
