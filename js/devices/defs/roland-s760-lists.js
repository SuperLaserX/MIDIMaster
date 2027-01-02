// The Lists page of the S-760: volume IDs, quick load lists, page marks and preset templates. The unit sends these, and its user
// templates, only by SysDump on its page Volume Dump; a request is answered with zeros. keeper() holds what a SysDump brought and what
// was sent since. The lists are changed here and sent whole, after a question. Layouts: docs/devices/roland-s760.md.
import { h, clear, toast, shortNote, confirmDialog } from '../../core/ui/dom.js';
import { startCapture } from '../generic/dumpjob.js';
import { PRESETS } from './roland-sp700-data.js';
import { IDS, IDLEN, LISTS, idsOf, selectedId, withIds, sortIds, newId, entriesOf, deleteEntry, sortEntries, presetRows } from './roland-sp700-lists.js';
import { MARK_PAGES } from './roland-s760-marks.js';

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]), HOW = 'press F2 (SysDump) on its page Volume Dump (System, menu MIDI)';

// ------------------------------------------------------------------ page marks: 20 for the video screen, 20 for its own display
/** at: the place; w: characters of a title; gap: bytes after the titles. Then 20 places in the stack, 20 page groups, words used and free, the stack (500 words), a cursor for each. */
const SCREENS = [{ name: 'Video screen', at: 0, w: 20, gap: 20 }, { name: 'Display of the unit', at: 0x7ea, w: 20, gap: 0 }], MARKS = 20, WORDS = 500;
const word = (d, a) => d[a] | (d[a + 1] << 8), setWord = (d, a, v) => { d[a] = v & 255; d[a + 1] = v >> 8; }, partsOf = (k) => { const { at, w, gap } = SCREENS[k], ptr = at + MARKS * w + gap; return { at, w, ptr, mode: ptr + 40, used: ptr + 80, stack: ptr + 84, cursor: ptr + 84 + 2 * WORDS }; };
/** The marks of a screen: [{ title, mode, path, cursor }]. */
export function marksOf(d, k) {
  const q = partsOf(k), from = Array.from({ length: MARKS }, (_, i) => word(d, q.ptr + 2 * i)), used = Math.min(WORDS, word(d, q.used));
  return from.map((a, i) => {
    const end = Math.min(used, ...from.filter((b) => b > a)), idx = Array.from({ length: Math.max(0, end - a) }, (_, n) => a + n), t = d.subarray(q.at + q.w * i, q.at + q.w * (i + 1)), stop = t.indexOf(0);
    return { title: String.fromCharCode(...t.subarray(0, stop < 0 ? q.w : stop)), mode: [d[q.mode + 2 * i], d[q.mode + 2 * i + 1]], path: idx.map((n) => word(d, q.stack + 2 * n)), cursor: idx.map((n) => d[q.cursor + n]) };
  });
}
export function withMarks(d, k, list) {
  const o = Uint8Array.from(d), q = partsOf(k); if (list.reduce((n, m) => n + m.path.length, 0) > WORDS) throw new Error('These pages need more room than the unit has.');
  o.fill(0, q.at, q.at + MARKS * q.w); o.fill(0, q.ptr, q.cursor + WORDS); let a = 0;
  list.forEach((m, i) => { for (let c = 0; c < m.title.length && c < q.w - 1; c++) o[q.at + q.w * i + c] = m.title.charCodeAt(c); setWord(o, q.ptr + 2 * i, a); o.set(m.mode, q.mode + 2 * i); m.path.forEach((v, n) => { setWord(o, q.stack + 2 * (a + n), v); o[q.cursor + a + n] = m.cursor[n]; }); a += m.path.length; });
  setWord(o, q.used, a); setWord(o, q.used + 2, WORDS - a); return o;
}
const markId = (m) => JSON.stringify([m.mode, m.path]), titleOf = (m) => `${m.title.replace(/^[ *]+/, '').trim() || '-'}${m.title[0] === '*' ? (m.mode[1] === 5 ? ' (from a patch)' : ' (from a performance)') : ''}`;
/** The pages a mark can have: those marked in this dump and those recorded from the unit. [{ id, label, mark }]. A mark with * is a page opened from the performance or patch. */
export function pagesFor(d, k) {
  const all = new Map(), seen = new Map(); for (const m of [...marksOf(d, k), ...MARK_PAGES[k]]) if (!all.has(markId(m))) all.set(markId(m), m);
  const l = [...all].map(([id, mark]) => ({ id, mark, label: titleOf(mark), group: mark.mode[0] })).sort((x, y) => x.group - y.group || x.mark.path.at(-2) - y.mark.path.at(-2)); for (const x of l) { const n = (seen.get(x.label) ?? 0) + 1; seen.set(x.label, n); if (n > 1) x.label += ` ${n}`; } return l;
}

// ------------------------------------------------------------------ what the unit holds, as far as it was seen
/** keys: the regions that come by SysDump only. */
export function keeper({ model, REGION, keys, dataOf }) {
  const all = new WeakMap(), size = (k) => REGION[k].size * REGION[k].count;
  const of = (g) => { const at = g.loadedKeys ?? g; if (!all.has(at)) all.set(at, { unit: {}, got: {}, orig: {}, heard: new Set() }); return all.get(at); };
  /** A message in either direction. What comes in is a new copy of a region; what goes out changes it. */
  function take(g, raw, incoming) {
    const x = dataOf(raw); if (!x) return; const s = of(g);
    for (const k of keys) {
      const { at } = REGION[k], n = size(k), a = Math.max(at, x.at), b = Math.min(at + n, x.at + x.data.length); if (a >= b) continue;
      if (incoming && a === at) delete s.got[k]; else if (!incoming && !s.unit[k]) continue;
      const p = incoming ? (s.got[k] ??= { d: new Uint8Array(n), has: new Set() }) : { d: (s.unit[k] = s.unit[k].slice()) }; p.d.set(x.data.subarray(a - x.at, b - x.at), a - at);
      if (incoming) { for (let i = a; i < b; i++) p.has.add(i - at); if (p.has.size < n) continue; s.unit[k] = p.d; s.orig[k] = p.d.slice(); delete s.got[k]; }
      for (const f of s.heard) f(k);
    }
  }
  return {
    of, take, keys, has: (g) => keys.every((k) => of(g).unit[k]), error: () => new Error(`The ${model} sends its templates and lists only by SysDump. With the editor open, ${HOW}.`),
    read(g, key, off, n) { const d = of(g).unit[key]; if (!d) throw this.error(); return d.slice(off, off + n); },
    opened(g) {
      const sim = g.demo && g.transport?.sim; if (sim?.mem) for (const k of keys) { of(g).unit[k] = sim.mem.get(k).slice(); of(g).orig[k] = sim.mem.get(k).slice(); }
      if (g.transport?.on) g.offs?.push(g.transport.on('traffic', (e) => { if (e.data?.[0] === 0xf0) take(g, Uint8Array.from(e.data), e.dir === 'in'); }));
    },
  };
}

// ------------------------------------------------------------------ the page
const WHAT = { ids: 'volume IDs', quick: 'quick load lists', marks: 'page marks' };
/** K: keeper(); put(ctx, place, bytes) -> messages. */
export function listsPage({ K, put, model, REGION }) {
  const KEYS = Object.keys(WHAT), pages = new WeakMap(), of = (g) => { if (!pages.has(g)) pages.set(g, { edit: {}, past: [], list: 0, screen: 1 }); return pages.get(g); };
  const now = (g, k) => of(g).edit[k] ?? K.of(g).unit[k], changed = (g, k) => !!of(g).edit[k] && !same(of(g).edit[k], K.of(g).unit[k]);
  const change = (g, k, next) => { const s = of(g); if (same(now(g, k), next)) return false; s.past.push([k, now(g, k)]); s.edit[k] = next; return true; };
  const undo = (g) => { const s = of(g), p = s.past.pop(); if (p) s.edit[p[0]] = p[1]; };
  const question = (k) => `This replaces the ${WHAT[k]} of the ${model} with those on this page.${k === 'quick' ? ' A SysDump leaves out every entry after the first empty place: entries that the unit has and that are not on this page are lost. Afterwards open its page Quick Load: there the unit takes the lists over.' : ''} Go on?`;
  async function send(g, k) { const d = now(g, k); for (const m of put(g.ctx, REGION[k].at, d)) await g.client.send(m); await g.client.drain?.(); delete of(g).edit[k]; }
  function view(root, g) {
    const s = of(g), content = h('div.col'), top = h('div.row'); let busy = false, gone = false;
    const run = (what, f) => async () => { if (busy) return; busy = true; draw(); try { await f(); } catch (e) { if (!e?.cancelled) toast(`${what}: ${e.message}`, 'bad', 10000); } finally { busy = false; if (!gone) draw(); } };
    const button = (label, title, f, off = false, kind = '') => h(`button.btn${kind}`, { type: 'button', title, disabled: off || busy, onclick: f }, label), remove = (what, f, sign = 'Delete') => { const b = button(sign, `Delete ${what}`, f); b.setAttribute('aria-label', `Delete ${what}`); return b; };
    const table = (heads, rows) => h('div.table-wrap', h('table.table', h('thead', h('tr', heads.map((t) => h('th', t)))), h('tbody', rows))), cells = (l) => h('tr', l.map((x) => h('td', x)));
    const edit = (what, k, f) => run(what, async () => { change(g, k, f(now(g, k))); });
    const ask = (k) => run('Send', async () => { if (await confirmDialog('Send', question(k), 'Send')) { await send(g, k); toast(`The ${WHAT[k]} were sent.`, 'good'); } });
    const card = (k, title, note, ...more) => h('div.card.col', h('div.card-title', h('h2', title), ...(k ? [h('div.row', button(`Send to the ${model}`, `Replace the ${WHAT[k]} of the ${model}`, ask(k), !changed(g, k) || !g.connected, '.primary'), button('Put back', 'The list as the last SysDump brought it. Send then stores it', edit('Put back', k, () => K.of(g).orig[k].slice()), same(now(g, k), K.of(g).orig[k])))] : [])), h('div.small.muted', note), ...(k && changed(g, k) ? [h('div.small', `Changed here. Send to the ${model} stores it there.`)] : []), ...more);
    function idCard() {
      const d = now(g, 'ids'), l = idsOf(d), inp = h('input', { type: 'text', size: 4, maxlength: IDLEN, spellcheck: false, 'aria-label': 'New volume ID', disabled: busy }), add = edit('New ID', 'ids', (x) => newId(x, inp.value)); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
      return card('ids', `Volume IDs (${l.length} of ${IDS})`, `Groups that names can start with, as in "BAS:Slap". Last selected on the unit: ${selectedId(d).trim() || '-'}.`, h('div.row', inp, button('Add', 'Add this ID at the end of the list', add), button('Sort', 'Sort the IDs by letter', edit('Sort', 'ids', sortIds), l.length < 2)),
        l.length ? h('div.row', l.map((t, i) => h('span', h('b.mono', t), ' ', remove(`ID ${t.trim()}`, edit('Delete', 'ids', (x) => withIds(x, l.filter((_, n) => n !== i))), '×')))) : h('p.muted', 'No IDs.'));
    }
    function quickCard() {
      const l = entriesOf(now(g, 'quick'), s.list), sel = h('select', { 'aria-label': 'Quick load list', onchange: () => { s.list = Number(sel.value); draw(); } }, LISTS.map((t, i) => h('option', { value: String(i), selected: i === s.list }, t)));
      return card('quick', 'Quick load lists', 'Files on the SCSI drives that the unit loads from its page Quick Load. Add files on the unit: they are selected on its disk. A SysDump has only the entries before the first empty place, over all three lists.', h('div.row', h('label', 'List ', sel), button('Sort', 'Sort this list by name', edit('Sort', 'quick', (x) => sortEntries(x, s.list)), !l.length)),
        l.length ? table(['No.', 'Name', 'Time (s)', 'Drive', ''], l.map((e) => cells([String(e.i + 1), e.name, e.time, e.drive, remove(`${e.i + 1}: ${e.name}`, edit('Delete', 'quick', (x) => deleteEntry(x, s.list, e.i)))]))) : h('p.muted', 'This list is empty.'));
    }
    function markCard() {
      const d = now(g, 'marks'), l = marksOf(d, s.screen), known = pagesFor(K.of(g).orig.marks, s.screen), sel = h('select', { 'aria-label': 'Screen', onchange: () => { s.screen = Number(sel.value); draw(); } }, [1, 0].map((k) => h('option', { value: String(k), selected: k === s.screen }, SCREENS[k].name)));
      const pick = (m, i) => { const own = known.findIndex((q) => q.id === markId(m)), box = h('select', { 'aria-label': `Page of mark ${i + 1}`, disabled: busy, onchange: () => edit('Page marks', 'marks', (x) => withMarks(x, s.screen, marksOf(x, s.screen).map((q, n) => (n === i ? known[Number(box.value)].mark : q))))() }, [...(own < 0 ? [h('option', { value: '-1', selected: true }, titleOf(m))] : []), ...known.map((q, n) => h('option', { value: String(n), selected: n === own }, q.label))]); return box; };
      return card('marks', 'Page marks', 'The pages that Mark and Jump of the unit list, 20 for each screen. A page that is missing here can be marked on the unit.', h('div.row', h('label', 'For ', sel)), table(['Mark', 'Page'], l.map((m, i) => cells([String(i + 1), pick(m, i)]))));
    }
    function presetCard() {
      let group = ''; const rows = presetRows(K.of(g).unit.preset).flatMap((r) => { const head = r.group === group ? [] : [h('tr', h('th', { colspan: PRESETS.length + 1 }, r.group))]; group = r.group; return [...head, cells([r.label, ...r.values])]; });
      return card(null, 'Preset templates', 'Read only. "Use template..." on the Partial page puts one into a partial.', table(['Setting', ...PRESETS], rows));
    }
    const record = run('SysDump', async () => { startCapture(g, { name: 'SysDump', notes: 'templates, lists and page marks', quiet: 4000, patience: 180000, text: `On the ${model} now: ${HOW}. The editor saves the dump in the Branch Library and shows it here.` }); });
    function draw() {
      const ready = K.has(g); clear(top).append(button('Record a SysDump', 'Then start it on the unit. It is saved in the Branch Library and shown here', record, !g.connected || !!g.job, ready ? '' : '.primary'), button('Undo', 'Take back the last change on this page', run('Undo', async () => undo(g)), !s.past.length)); clear(content);
      if (!ready) content.append(h('p.muted', g.connected ? `Not read yet. The ${model} sends these lists only by itself: ${HOW}.` : `Connect the ${model} to read its lists.`)); else content.append(idCard(), quickCard(), markCard(), presetCard());
    }
    const heard = (k) => { if (s.edit[k] && same(s.edit[k], K.of(g).unit[k])) delete s.edit[k]; if (!gone && !busy && K.has(g)) draw(); }, off = g.on?.('job', () => { if (!gone && !busy) draw(); });
    K.of(g).heard.add(heard); root.append(h('div.col', h('div.card.col', top, shortNote('A change stays on this page until you send its list.')), content)); draw();
    return { destroy() { gone = true; off?.(); K.of(g).heard.delete(heard); } };
  }
  return { page: { key: 'lists', label: 'Lists', icon: '≣', view }, now, change, changed, undo, send, question, of, KEYS };
}
