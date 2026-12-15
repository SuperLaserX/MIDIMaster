// Velocity maps, pressure maps, intonation tables and Quick Access banks: one page per type, each laid out as the
// K2000's own edit page (model/smallobjects.js: layouts and texts from the OS, run in an emulator). The list holds
// the K2000's ROM and RAM objects; a RAM object's changes go to the K2000 at once (LOAD of the changed bytes), a ROM
// object or a new one stays in the editor until it is written to a RAM ID (WRITE). New, copy, rename (the name box),
// delete, export and the Head Library work as on the Objects page.

import { h, svg, clear, toast, formDialog, confirmDialog, dialog, downloadBlob, safeFileName } from '../../../core/ui/dom.js';
import { chooseSub } from '../../../core/ui/mainlib.js';
import { fromBase64 } from '../../../core/mainlib/format.js';
import { T, typeName, validId, firstFreeId } from '../model/types.js';
import {
  SMALL, valueEntries, readValues, writeValue, valueText, valueUnit, qaDecode, qaSetEntry, qaTypeName, QA_TYPES,
  shownText, objectText, romEntryName, romObjects, newObjectData, objectIssue,
} from '../model/smallobjects.js';
import { build, NAME_RULE } from '../protocol.js';
import { cleanName, nameHint } from '../../generic/namefield.js';
import { k2000Patch } from '../disk/mainlib.js';

const RAM_FROM = 200;
/** The IDs these types can have (model/types.js intId): 1-75, then 20 per bank. */
const ID_RULE = '1-75, 100-119, 200-219 ... 900-919';

const ABOUT = {
  [T.VELMAP]: 'Eight points, ppp to fff, as the K2000\'s velocity map page shows them.',
  [T.PRESSMAP]: 'Eight points, ppp to fff, as the K2000\'s pressure map page shows them.',
  [T.INTONATION]: 'An offset for each of the 12 notes, as the K2000\'s intonation page shows them.',
  [T.QABANK]: 'Ten entries, each a program or a setup.',
};
const NEW_NAME = { [T.VELMAP]: 'New Velocity Map', [T.PRESSMAP]: 'New Pressure Map', [T.INTONATION]: 'New Intonation', [T.QABANK]: 'New QA Bank' };

/** The page view for one of the four types. */
export function smallObjectView(type) {
  return (root, app, params) => objectPage(type, root, app, params || {});
}

function objectPage(type, root, app, params) {
  const S = SMALL[type];
  const LAST = `midimaster.k2000.last.${S.key}`;
  const st = { list: [], cur: null, dirty: false, editorLock: false, entryLists: null };
  const online = () => app.connected && app.online;

  const picker = h('select.k2-obj-pick', { title: `${S.single} (number and name)`, onchange: () => open(Number(picker.value)) });
  const head = h('div');
  const body = h('div');
  root.append(
    h('div.row', h('h1.grow', S.name), h('button.btn', { title: 'Read the list from the K2000 again', onclick: () => refresh(st.cur?.id) }, 'Refresh')),
    h('div.sub', ABOUT[type]),
    h('div.row.k2-obj-bar', picker, h('span.grow'),
      h('button.btn', { title: `A new ${S.single.toLowerCase()} in the editor, from the K2000's default; Write puts it in RAM`, onclick: newObject }, 'New'),
      h('button.btn', { title: 'Write a copy into another RAM ID', onclick: copyTo }, 'Copy...'),
      h('button.btn', { title: 'Export as a .syx file (a K2000 WRITE message)', onclick: exportSyx }, 'Export'),
      h('button.btn', { title: 'Keep this object in the Head Library', onclick: addToLibrary }, 'Add to Head Library'),
      h('button.btn', { title: `Open a ${S.single.toLowerCase()} from the Head Library in the editor`, onclick: loadFromLibrary }, 'Load from Head Library...')),
    head, body);

  // ------------------------------------------------------------ list
  async function refresh(openId = null) {
    if (online()) {
      try {
        const infos = await app.client.dirAll(type, false);
        infos.forEach((i) => app.rememberInfo(i));
        st.list = infos.filter((i) => i.size > 0).map((i) => ({ id: i.id, name: i.objName, inRam: i.inRam, size: i.size })).sort((a, b) => a.id - b.id);
      } catch (err) { app.error(err, `${S.name}: list`); }
    } else {
      st.list = romObjects(type).map((o) => ({ id: o.id, name: o.name, inRam: false, size: o.data.length }));
    }
    renderPicker();
    let want = openId;
    if (want === null) { try { want = Number(localStorage.getItem(LAST)) || null; } catch { /* storage unavailable */ } }
    if (!st.list.some((i) => i.id === want)) want = st.list.find((i) => i.inRam)?.id ?? st.list[0]?.id ?? null;
    if (want !== null && !st.cur?.isNew) await open(want, true);
    else render();
  }

  function renderPicker() {
    const opt = (i) => h('option', { value: i.id }, objectText(i.id, { name: i.name, inRam: i.inRam }));
    const ram = st.list.filter((i) => i.inRam);
    const rom = st.list.filter((i) => !i.inRam);
    clear(picker).append(
      st.cur?.isNew ? h('option', { value: -1 }, `(new) ${st.cur.name}`) : null,
      ram.length ? h('optgroup', { label: 'RAM' }, ram.map(opt)) : null,
      rom.length ? h('optgroup', { label: 'ROM' }, rom.map(opt)) : null);
    picker.value = String(st.cur?.isNew ? -1 : st.cur?.id ?? '');
  }

  const firstFree = () => firstFreeId(type, (id) => st.list.some((i) => i.id === id && i.inRam), RAM_FROM) ?? RAM_FROM;
  /** The ID and name of a Write or Copy dialog, or null (an ID this type cannot have is refused). */
  async function idDialog(title, id, name, okLabel, note) {
    const r = await formDialog(title, [
      { key: 'id', label: `ID (${ID_RULE}; RAM from ${RAM_FROM})`, type: 'number', value: id, min: 1, max: 919 },
      { key: 'name', label: 'Name', value: name, maxlength: NAME_RULE.length },
    ], okLabel, note);
    if (!r) return null;
    if (!validId(type, r.id)) { toast(`${r.id} is not an ID a ${S.single.toLowerCase()} can have (${ID_RULE})`, 'warn', 6000); return null; }
    return r;
  }

  // ------------------------------------------------------------ open / write
  async function open(id, quiet = false) {
    if (id < 0) return;
    if (st.dirty && !quiet && !(await confirmDialog('Discard changes?', `The changes to ${st.cur.name} are not on the K2000.`, 'Discard', true))) { renderPicker(); return; }
    const item = st.list.find((i) => i.id === id);
    try {
      let obj;
      if (online()) obj = await app.client.fetchObject(type, id);
      else obj = romObjects(type).find((o) => o.id === id);
      if (!obj) throw new Error(`${S.single} ${id} is not there`);
      st.cur = { id, name: obj.name, data: Uint8Array.from(obj.data), inRam: !!obj.inRam, isNew: false, issue: objectIssue(type, obj.data) };
      st.dirty = false;
      st.editorLock = false;
      try { localStorage.setItem(LAST, String(id)); } catch { /* storage unavailable */ }
    } catch (err) {
      app.error(err, `${S.single} ${id}`);
      if (item) st.cur = null;
    }
    renderPicker();
    render();
  }

  async function writeTo(id, name) {
    const cur = st.cur;
    try {
      await app.client.writeObject(type, id, cleanName(name, NAME_RULE), cur.data);
      toast(`Written to ${S.single.toLowerCase()} ${id}`, 'good');
      st.dirty = false;
      st.cur = { ...cur, isNew: false };
      app.refreshMemory();
      await refresh(id);
    } catch (err) { app.error(err, 'Write'); }
  }

  async function writeDialog() {
    if (!online()) { toast('Connect to the K2000 to write', 'warn'); return; }
    const cur = st.cur;
    const r = await idDialog(`Write ${S.single.toLowerCase()}`, cur.inRam && !cur.isNew ? cur.id : firstFree(), cur.name, 'Write', 'A RAM object at that ID is replaced.');
    if (r) await writeTo(r.id, r.name);
  }

  async function copyTo() {
    if (!st.cur) return;
    if (!online()) { toast('Connect to the K2000 to copy', 'warn'); return; }
    const r = await idDialog(`Copy ${S.single.toLowerCase()} ${st.cur.isNew ? '' : st.cur.id}`, firstFree(), st.cur.name, 'Copy', 'An existing RAM object at the destination is replaced.');
    if (r) await writeTo(r.id, r.name);
  }

  async function newObject() {
    if (st.dirty && !(await confirmDialog('Discard changes?', `The changes to ${st.cur.name} are not on the K2000.`, 'Discard', true))) return;
    st.cur = { id: firstFree(), name: NEW_NAME[type], data: newObjectData(type), inRam: false, isNew: true, issue: null };
    st.dirty = true;
    renderPicker();
    render();
  }

  async function del() {
    const cur = st.cur;
    if (!(await confirmDialog(`Delete ${S.single.toLowerCase()}`, `Delete ${S.single.toLowerCase()} ${cur.id} "${cur.name}" from RAM?`, 'Delete', true))) return;
    try {
      await app.client.deleteObject(type, cur.id);
      toast(`Deleted ${S.single.toLowerCase()} ${cur.id}`, 'good');
      app.refreshMemory();
      st.cur = null;
      await refresh(cur.id);
    } catch (err) { app.error(err, 'Delete'); }
  }

  async function rename(name) {
    const cur = st.cur;
    cur.name = cleanName(name, NAME_RULE);
    if (!cur.inRam || cur.isNew || !online()) { st.dirty = true; render(); return; }
    try {
      await app.client.rename(type, cur.id, cur.name);
      toast('Renamed', 'good', 1500);
      await refresh(cur.id);
    } catch (err) { app.error(err, 'Rename'); }
  }

  function exportSyx() {
    const c = st.cur;
    if (c) downloadBlob(build.write(0, type, c.id, 0, c.name, c.data), `${S.osName}_${c.id}_${safeFileName(c.name)}.syx`);
  }

  // ------------------------------------------------------------ Head Library
  async function addToLibrary() {
    const c = st.cur;
    if (!c) return;
    try {
      const lib = await app.host.shell.mainLibrary();
      const sub = await chooseSub(lib, 'Add to the Head Library', { name: 'K2000 objects', okLabel: 'Add', device: app.host.entry });
      if (!sub) return;
      const patch = k2000Patch(app.host.entry, { name: c.name || `${S.single} ${c.id}`, kind: S.kind, file: 'K2000', slot: `${typeName(type)} ${c.id}`, objs: [{ type, id: c.id, name: c.name, data: c.data }] });
      await lib.addPatches(sub, [patch], []);
      toast(`Added ${c.name} to the Head Library`, 'good');
    } catch (err) { app.error(err, 'Add to Head Library'); }
  }

  async function loadFromLibrary() {
    try {
      const lib = await app.host.shell.mainLibrary();
      if (!lib.subs().length) { toast('The Head Library has no sub-libraries yet.', 'warn'); return; }
      const sub = await chooseSub(lib, 'Load from the Head Library', { allowNew: false, okLabel: 'Next', device: app.host.entry });
      if (!sub) return;
      const rows = (await lib.getSub(sub)).patches.filter((r) => r.device === 'kurzweil-k2000' && r.kind === S.kind);
      if (!rows.length) { toast(`That sub-library has no K2000 ${S.single.toLowerCase()}s.`, 'warn'); return; }
      const sel = h('select', rows.map((r, i) => h('option', { value: i }, r.name)));
      const ok = await dialog('Load from the Head Library', h('label.field', S.single, sel), [{ label: 'Cancel', value: false }, { label: 'Open', value: true, primary: true }]);
      if (!ok) return;
      const p = await lib.getPatch(sub, rows[Number(sel.value)].id);
      const o = (p?.native?.objects || []).find((x) => x.type === type);
      if (!o) throw new Error(`no ${S.single.toLowerCase()} in that patch`);
      const data = fromBase64(o.data);
      const issue = objectIssue(type, data);
      if (issue) throw new Error(issue);
      if (st.dirty && !(await confirmDialog('Discard changes?', `The changes to ${st.cur.name} are not on the K2000.`, 'Discard', true))) return;
      st.cur = { id: firstFree(), name: cleanName(p.name || o.name, NAME_RULE), data, inRam: false, isNew: true, issue: null };
      st.dirty = true;
      renderPicker();
      render();
    } catch (err) { app.error(err, 'Load from Head Library'); }
  }

  // ------------------------------------------------------------ edits
  /** Apply LOAD patches: sent at once for a RAM object, kept in the editor otherwise. */
  function commit(patches) {
    const list = patches.filter(Boolean);
    if (!list.length) return;
    const c = st.cur;
    if (!c.inRam || c.isNew || !online()) { if (!st.dirty) { st.dirty = true; renderHead(); } return; }
    for (const p of list) {
      app.client.load(type, c.id, p.offset, p.bytes, { key: `${type}:${c.id}:${p.offset}` })
        .then(() => { if (st.editorLock) { st.editorLock = false; renderHead(); } })
        .catch((err) => {
          if (/open in the K2000 editor/i.test(err.message)) { st.editorLock = true; st.dirty = true; renderHead(); return; }
          app.error(err, `${S.single} edit`);
        });
    }
  }

  // ------------------------------------------------------------ rendering
  function render() { renderHead(); renderBody(); }

  function renderHead() {
    const c = st.cur;
    clear(head);
    if (!online()) head.append(h('div.notice.warn', 'Not connected: the K2000\'s ROM objects (from its firmware). ', h('button.btn.small', { onclick: () => app.nav('intro') }, 'Connect')));
    if (!c) return;
    const nameInput = h('input.pname', {
      value: c.name, maxlength: NAME_RULE.length, spellcheck: false, title: nameHint(NAME_RULE),
      oninput: () => { const v = cleanName(nameInput.value, NAME_RULE); if (v !== nameInput.value) nameInput.value = v; },
      onkeydown: (e) => { if (e.key === 'Enter') nameInput.blur(); },
      onchange: () => rename(nameInput.value),
    });
    head.append(
      h('div.prog-head',
        h('span.mono.muted', c.isNew ? `(new, ID ${c.id})` : `#${c.id}`), nameInput,
        h('span.badge.' + (c.inRam && !c.isNew ? 'ram' : 'rom'), c.isNew ? 'new' : c.inRam ? 'RAM' : 'ROM'),
        st.dirty ? h('span.badge.warn', 'not on the K2000') : null,
        h('span.grow'),
        h('button.btn' + (st.dirty ? '.primary' : ''), { title: 'Write the whole object into a RAM ID of the K2000', onclick: writeDialog, disabled: !online() }, c.inRam && !c.isNew ? 'Write' : 'Write to RAM...'),
        h('button.btn', { title: 'Back to what the K2000 holds', onclick: () => (c.isNew ? refresh() : open(c.id, true)) }, 'Revert'),
        c.inRam && !c.isNew ? h('button.btn.danger', { onclick: del }, 'Delete') : null),
      !c.inRam && !c.isNew ? h('div.notice', 'A ROM object: changes stay in the editor until you write it to a RAM ID. A RAM object takes each change at once.') : null,
      c.issue ? h('div.notice.warn', c.issue) : null,
      st.editorLock ? h('div.notice.bad', 'The K2000 refused the change: this object is open in its own editor. Press Exit on the K2000, then Write.') : null);
  }

  function renderBody() {
    clear(body);
    const c = st.cur;
    if (!c) { body.append(h('div.empty', online() || st.list.length ? `No ${S.single.toLowerCase()} open.` : 'Reading...')); return; }
    if (c.issue) return;
    if (type === T.QABANK) body.append(qaEditor());
    else if (type === T.INTONATION) body.append(intonationEditor());
    else body.append(curveEditor());
  }

  /** A value's tooltip: what the K2000's page shows (cut to its field: "17ve") and the OS's range. */
  function shownTip(i, v) {
    const e = valueEntries(type)[i];
    const full = valueText(type, i, v);
    const shown = shownText(type, i, v);
    return `${e.name}: the K2000 shows "${shown}"${shown !== full ? ` (${full})` : ''}; ${e.p.r[0][0]} to ${e.p.r[0][0] + e.p.r[0][1]}`;
  }

  // a typed value with the OS's range; Shift+arrows step by the OS's coarse step (the alpha wheel's)
  function valueInput(i, v, onValue) {
    const e = valueEntries(type)[i];
    const lo = e.p.r[0][0];
    const hi = lo + e.p.r[0][1];
    const inp = h('input', {
      type: 'number', min: lo, max: hi, value: v, title: shownTip(i, v),
      onchange: () => { const n = Math.max(lo, Math.min(hi, Math.round(Number(inp.value) || 0))); inp.value = n; onValue(n); },
      onkeydown: (ev) => {
        if (!ev.shiftKey || (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown')) return;
        ev.preventDefault();
        const n = Math.max(lo, Math.min(hi, Number(inp.value) + (ev.key === 'ArrowUp' ? 1 : -1) * (e.p.big || 10)));
        inp.value = n;
        onValue(n);
      },
    });
    return inp;
  }

  // ------------------------------------------------------------ velocity / pressure maps
  function curveEditor() {
    const c = st.cur;
    const entries = valueEntries(type);
    const vals = readValues(type, c.data);
    const W = 560; const H = 220; const PAD = 28;
    const x = (i) => PAD + (i * (W - 2 * PAD)) / (entries.length - 1);
    const y = (v) => H - PAD - (v * (H - 2 * PAD)) / 127;
    const graph = svg('svg', { class: 'k2-curve', viewBox: `0 0 ${W} ${H}`, width: W, height: H });
    const inputs = [];
    const set = (i, v) => {
      commit([writeValue(type, c.data, i, v)]);
      vals[i] = readValues(type, c.data)[i];
      inputs[i].value = vals[i];
      inputs[i].title = shownTip(i, vals[i]);
      draw();
    };
    function draw() {
      clear(graph);
      for (const v of [0, 32, 64, 96, 127]) graph.append(svg('line', { x1: PAD, x2: W - PAD, y1: y(v), y2: y(v), class: 'grid' }), svg('text', { x: 4, y: y(v) + 4, class: 'axis' }, String(v)));
      graph.append(svg('polyline', { points: vals.map((v, i) => `${x(i)},${y(v)}`).join(' '), class: 'line' }));
      vals.forEach((v, i) => {
        const dot = svg('circle', { cx: x(i), cy: y(v), r: 7, class: 'dot' }, svg('title', `${entries[i].name}: ${valueText(type, i, v)}`));
        dot.addEventListener('pointerdown', (ev) => {
          ev.preventDefault();
          dot.setPointerCapture(ev.pointerId);
          const move = (m) => {
            const r = graph.getBoundingClientRect();
            const py = ((m.clientY - r.top) * H) / r.height;
            set(i, Math.round(((H - PAD - py) * 127) / (H - 2 * PAD)));
          };
          const up = () => { dot.removeEventListener('pointermove', move); dot.removeEventListener('pointerup', up); };
          dot.addEventListener('pointermove', move);
          dot.addEventListener('pointerup', up);
        });
        graph.append(dot, svg('text', { x: x(i), y: H - 6, class: 'label', 'text-anchor': 'middle' }, entries[i].name));
      });
    }
    draw();
    const unit = valueUnit(type);
    const fields = entries.map((e, i) => {
      const inp = valueInput(i, vals[i], (v) => set(i, v));
      inputs.push(inp);
      return h('div.pfield', h('div.p-label', e.name), h('div.row.k2-unit', inp, h('span.small.muted', unit)));
    });
    return h('div.card.fw-card',
      h('div.card-head', h('h2', S.single), h('span.tag', 'drag a point or type a value')),
      graph, h('div.params', fields));
  }

  // ------------------------------------------------------------ intonation tables
  const KEY_W = 84; // a white key (css/app.css .k2-key.white); the black keys sit across the line between two
  function intonationEditor() {
    const c = st.cur;
    const entries = valueEntries(type);
    const vals = readValues(type, c.data);
    const white = entries.map((e, i) => ({ e, i })).filter((k) => !k.e.black);
    const keys = h('div.k2-keys');
    entries.forEach((e, i) => {
      const inp = valueInput(i, vals[i], (v) => { commit([writeValue(type, c.data, i, v)]); inp.title = shownTip(i, v); });
      const pos = e.black ? white.findIndex((k) => k.i > i) : white.findIndex((k) => k.i === i);
      keys.append(h(`div.k2-key.${e.black ? 'black' : 'white'}`, { style: { left: `${pos * KEY_W - (e.black ? 32 : 0)}px` } }, h('div.k2-note', e.name), inp));
    });
    return h('div.card.fw-card',
      h('div.card-head', h('h2', S.single), h('span.tag', { title: 'The K2000 page shows each as a number, with "(cents)" in its title line' }, 'cents per note')),
      keys);
  }

  // ------------------------------------------------------------ Quick Access banks
  /** The programs and setups an entry can name: from the K2000, else the ROM's. [{id, name, inRam}] by type. */
  async function entryLists() {
    if (st.entryLists) return st.entryLists;
    const out = {};
    for (const t of QA_TYPES) {
      if (online()) {
        try {
          const infos = await app.client.dirAll(t, false);
          infos.forEach((i) => app.rememberInfo(i));
          out[t] = infos.filter((i) => i.size > 0).map((i) => ({ id: i.id, name: i.objName, inRam: i.inRam })).sort((a, b) => a.id - b.id);
          continue;
        } catch (err) { app.error(err, `${typeName(t)} list`); }
      }
      out[t] = Object.entries(t === T.PROGRAM ? romNames(T.PROGRAM) : romNames(T.SETUP)).map(([id, name]) => ({ id: Number(id), name, inRam: false }));
    }
    st.entryLists = out;
    return out;
  }

  // the entries as the K2000's QUICK ACCESS page lays them out: its keypad, 1 2 3 / 4 5 6 / 7 8 9 / 0
  const KEYPAD = [1, 2, 3, 4, 5, 6, 7, 8, 9, null, 0, null];

  function qaEditor() {
    const c = st.cur;
    const box = h('div.card.fw-card', h('div.card-head', h('h2', S.single), h('span.tag', 'Entry 0-9: a program or a setup')), h('div.empty', 'Reading the programs and setups...'));
    entryLists().then((lists) => {
      const q = qaDecode(c.data);
      const label = (it) => objectText(it.id, { name: it.name, inRam: it.inRam });
      const cell = (i) => {
        const e = q.entries[i];
        const objSel = h('select.k2-qa-obj', { title: `Entry ${i}: the program or setup` });
        const fill = (t, id) => {
          const list = lists[t] || [];
          clear(objSel).append(
            h('option', { value: 0 }, objectText(0)),
            list.map((it) => h('option', { value: it.id }, label(it))),
            id && !list.some((it) => it.id === id) ? h('option', { value: id }, objectText(id)) : null);
          objSel.value = String(id);
        };
        const typeSel = h('select', {
          title: `Entry ${i}: Type`,
          onchange: () => {
            const t = Number(typeSel.value);
            const first = lists[t]?.[0]?.id ?? 0;
            commit([qaSetEntry(c.data, i, t, first)]);
            fill(t, first);
          },
        }, QA_TYPES.map((t) => h('option', { value: t }, qaTypeName(t))));
        typeSel.value = String(QA_TYPES.includes(e.type) ? e.type : T.PROGRAM);
        objSel.addEventListener('change', () => commit([qaSetEntry(c.data, i, Number(typeSel.value), Number(objSel.value))]));
        fill(e.type, e.id);
        return h('div.k2-qa-cell', h('div.k2-qa-num', String(i)), typeSel, objSel);
      };
      clear(box).append(
        h('div.card-head', h('h2', S.single), h('span.tag', { title: 'Laid out as the QUICK ACCESS page and keypad of the K2000. * marks a RAM object, as the K2000 shows it.' }, 'Entry 0-9: a program or a setup')),
        h('div.k2-qa', KEYPAD.map((i) => (i === null ? h('div') : cell(i)))));
    });
    return box;
  }

  // ------------------------------------------------------------ start
  const offOnline = app.on?.('online', (ok) => { if (ok) { st.entryLists = null; refresh(st.cur?.id ?? params.id ?? null); } });
  refresh(params.id ?? null);
  return { destroy() { offOnline?.(); } };
}

/** ROM program / setup names by ID, for a bank shown without a K2000. */
function romNames(type) {
  const out = {};
  for (let id = 1; id <= 999; id++) { const n = romEntryName(type, id); if (n !== null) out[id] = n; }
  return out;
}
