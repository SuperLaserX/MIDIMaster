// The Sound files page of the ZEN-Core editors: whole banks of tones from Roland's sound files (many files or a folder at
// once), from the unit and from the Head Library; ticked in bulk (Shift for a range), then added to the Head Library, saved
// as .svz files, or written into the unit's tone places. Reading and writing the files: zencore-files.js.
//
//   zencoreBanksPage({ Z, F, object: 'tone', model: 'MV-1', places: { read(api, bank, i) } | null })   one entry of def.pages
//     places: the unit's tone places of the object's slot list can be read (and, where writable, written) one by one;
//     places.banks: only these banks of the list (the others are presets that cannot be read)

import { h, clear, toast, dialog, confirmDialog, keepScroll, pickFiles, downloadBlob, safeFileName, shortNote } from '../../core/ui/dom.js';
import { CATEGORY_LABEL } from '../../core/mainlib/categories.js';
import { newSubName, deviceRef, fromBase64 } from '../../core/mainlib/format.js';
import { subLabel } from '../../core/ui/mainlib.js';
import { patchFromObject, dataPatch, objectFromPatch } from '../patches.js';
import { asList, objectApi } from '../generic/objects.js';
import { PACK } from './zencore-files.js';

const FILE = /\.(svz|bin|exz|sdz)$/i;
const plural = (n, s) => `${n} ${s}${n === 1 ? '' : 's'}`;
const two = (n) => String(n).padStart(2, '0');
let nextId = 1;

/** Tick `id` in `list` (ids in the order shown); with range, everything between it and the last one ticked. */
export function tick(set, list, id, on, last = null, range = false) {
  const a = list.indexOf(id); const b = range && last !== null ? list.indexOf(last) : a;
  for (const x of list.slice(Math.min(a, b < 0 ? a : b), Math.max(a, b) + 1)) { if (on) set.add(x); else set.delete(x); }
}
/** Banks for what is ticked: [{ bank, tones }]. */
export const chosen = (banks, ticked) => banks.map((bank) => ({ bank, tones: bank.tones.filter((t) => ticked.has(t.id)) })).filter((x) => x.tones.length);
const needsText = (t) => t.needs.map((x) => x.text).join(', ');

export function zencoreBanksPage(o) {
  const state = new WeakMap(); // device -> the banks open, kept while its pages change
  return { key: 'soundfiles', label: 'Sound files', icon: '🗎', view: (root, g) => banksView(root, g, o, state) };
}

function banksView(root, g, { Z, F, object, model, places }, state) {
  let st = state.get(g);
  if (!st) state.set(g, st = { banks: [], open: null, ticked: new Set(), q: '', plain: false, errors: [], last: null, lastBank: null, job: null });
  const obj = g.def.objects.find((x) => x.key === object);
  const api = objectApi(g, obj);
  let alive = true;
  const guard = (fn, what) => async (...a) => { try { await fn(...a); } catch (err) { g.error(err, what); } };
  const box = h('div.col');
  const status = h('div.row.small.c-info');
  root.append(h('div.row.obj-head', h('h1', 'Sound files')), box);

  // ------------------------------------------------------------ long jobs: a line with progress and Stop
  async function job(title, run) {
    if (st.job) { toast(`Wait: ${st.job.title} is running.`, 'warn'); return; }
    const j = { title, stopped: false };
    st.job = j;
    const line = h('span.grow', title);
    clear(status).append(line, h('button.btn.small', { onclick: () => { j.stopped = true; line.textContent = 'Stopping...'; } }, 'Stop'));
    render();
    try { await run((text) => { if (!j.stopped) line.textContent = `${title}: ${text}`; return !j.stopped; }); } finally { st.job = null; clear(status); if (alive) render(); }
  }

  function add(bank) {
    const b = { ...bank, id: nextId++ };
    b.tones = bank.tones.map((t) => ({ ...t, id: nextId++ }));
    st.banks.push(b);
    st.open ??= b.id;
    return b;
  }

  // ------------------------------------------------------------ sources
  async function openFiles(files) {
    const list = [...files].filter((f) => FILE.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    if (!list.length) { toast('No sound files there (.svz, or .bin banks).', 'warn'); return; }
    st.errors = [];
    let packs = 0;
    await job('Reading files', async (say) => {
      for (const [i, f] of list.entries()) {
        if (!say(`${i + 1}/${list.length} ${f.name}`)) break;
        if (PACK.test(f.name)) { packs++; continue; } // never opened
        try {
          const b = add(await F.readBank(f.name, new Uint8Array(await f.arrayBuffer())));
          for (const t of b.tones) if (!t.needs.length) st.ticked.add(t.id);
        } catch (err) { st.errors.push({ file: f.name, text: err.message }); }
      }
    });
    if (packs) st.errors.push({ file: plural(packs, 'sound pack'), text: `Licensed .exz / .sdz files are not opened here. Load their sounds on the ${model} itself.` });
    render();
  }
  async function dropped(dt) {
    const out = [];
    const walk = async (e) => {
      if (e.isFile) out.push(await new Promise((ok, no) => { e.file(ok, no); }));
      else if (e.isDirectory) { const r = e.createReader(); for (;;) { const part = await new Promise((ok, no) => { r.readEntries(ok, no); }); if (!part.length) break; for (const x of part) await walk(x); } }
    };
    const entries = [...dt.items].map((x) => x.webkitGetAsEntry?.()).filter(Boolean);
    const plain = [...dt.files];
    if (!entries.length) return plain;
    for (const e of entries) await walk(e);
    return out;
  }
  const pickFolder = () => new Promise((resolve) => {
    const inp = h('input', { type: 'file', multiple: true });
    inp.webkitdirectory = true;
    inp.addEventListener('change', () => resolve([...inp.files]));
    inp.addEventListener('cancel', () => resolve([]));
    inp.click();
  });

  const slotBanks = () => (typeof obj.slots.banks === 'function' ? obj.slots.banks(g.ctx) : obj.slots.banks).filter(([b]) => !places?.banks || places.banks.includes(b));
  const countOf = (b) => (typeof obj.slots.count === 'function' ? obj.slots.count(b, g.ctx) : obj.slots.count);
  async function fromUnit() {
    if (!g.connected) { toast('Select the MIDI output on the Connect page first.', 'warn'); return; }
    const boxes = slotBanks().map(([v, l], _, all) => [v, l, h('input', { type: 'checkbox', checked: v !== 0 || all.length === 1 })]);
    const ok = await dialog(`Read tones from the ${model}`, h('div.col', h('p.small.muted', 'Each one read becomes a bank here. Initial tones and repeats are left out.'), boxes.map(([, l, b]) => h('label.row', b, l))),
      [{ label: 'Cancel', value: false }, { label: 'Read', value: true, primary: true }]);
    if (!ok) return;
    const todo = boxes.filter(([, , b]) => b.checked).flatMap(([v, l]) => Array.from({ length: countOf(v) }, (_, i) => ({ bank: v, label: l, i })));
    let left = 0;
    await job(`Reading from the ${model}`, async (say) => {
      const made = new Map();
      const seen = new Set();
      const t0 = performance.now();
      for (const [n, p] of todo.entries()) {
        const each = n ? (performance.now() - t0) / n : 0;
        if (!say(`${n + 1}/${todo.length} ${obj.slots.slotLabel(p.bank, p.i)}${n > 2 ? `, about ${Math.ceil((each * (todo.length - n)) / 1000)} s left` : ''}`)) break;
        const t = F.fromData(await places.read(api, p.bank, p.i));
        const key = t.data.join();
        if (/^(init ?tone)?$/i.test(t.name.trim()) || seen.has(key)) { left++; continue; }
        seen.add(key);
        if (!made.has(p.bank)) made.set(p.bank, { name: `${model} ${p.label}`, tones: [], note: '' });
        made.get(p.bank).tones.push({ ...t, slot: p.i });
      }
      for (const b of made.values()) for (const t of add(b).tones) st.ticked.add(t.id);
      if (!made.size) toast('Only initial tones there.', 'info');
    });
    if (left) toast(`${plural(left, 'initial or repeated tone')} left out.`, 'info');
  }

  async function fromLibrary() {
    const lib = await g.host.shell.mainLibrary();
    const subs = [];
    for (const s of lib.subs()) {
      const rows = (await lib.getSub(s.id))?.patches.filter((r) => r.kind === object || r.kind === 'model-tone') || [];
      if (rows.length) subs.push({ s, rows, box: h('input', { type: 'checkbox' }) });
    }
    if (!subs.length) { toast('No tones in the Head Library yet.', 'warn'); return; }
    const ok = await dialog('Open sub-libraries', h('div.col', h('div.table-wrap.ml-table', h('table.list', h('tbody', subs.map((x) => h('tr', h('td', x.box), h('td', subLabel(x.s)), h('td.small.muted', plural(x.rows.length, 'tone')))))))),
      [{ label: 'Cancel', value: false }, { label: 'Open', value: true, primary: true }]);
    if (!ok) return;
    let other = 0;
    await job('Reading the Head Library', async (say) => {
      for (const { s, rows, box: b } of subs) {
        if (!b.checked) continue;
        const tones = [];
        for (const [i, r] of rows.entries()) {
          if (!say(`${s.name} ${i + 1}/${rows.length}`)) return;
          const p = await lib.getPatch(s.id, r.id);
          const t = p && toneOfPatch(p);
          if (t) tones.push({ ...t, slot: tones.length }); else other++;
        }
        if (tones.length) for (const t of add({ name: s.name, tones, note: '' }).tones) st.ticked.add(t.id);
      }
    });
    if (other) toast(`${plural(other, 'tone')} of other synthesizers left out.`, 'info');
  }
  function toneOfPatch(p) {
    if (p.kind === 'model-tone') { const b = p.native?.syx ? fromBase64(p.native.syx) : null; return b ? F.fromFile(b, p.name) : null; }
    const own = p.device.id === g.entry.id || p.common?.extra?.family === 'roland-zencore';
    const r = own ? objectFromPatch(g.entry, g.def, obj, p, { mapping: [] }) : null;
    return r ? { ...F.fromData(r.data), name: p.name } : null;
  }

  // ------------------------------------------------------------ what is done with the ticked tones
  const patchOf = (bank, t) => {
    const source = { file: bank.file || bank.name, slot: `Tone ${two(t.slot + 1)}` };
    if (t.model) { const it = F.modelItem(t); return dataPatch(g.entry, it.label, it.msgs, { name: it.name, source, kind: it.kind, settings: it.settings, notes: it.notes }); }
    return patchFromObject(g.entry, g.def, obj, t.data, { name: t.name, source, tags: t.needs.map((x) => `needs ${x.text}`), notes: t.needs.length ? `Needs ${needsText(t)}.` : '' });
  };
  async function toLibrary() {
    const sets = chosen(st.banks, st.ticked);
    const lib = await g.host.shell.mainLibrary();
    const into = h('select', [h('option', { value: '' }, sets.length > 1 ? `Each bank its own new sub-library (${sets.length})` : `A new sub-library "${newSubName(sets[0].bank.name, { subs: lib.subs() })}"`), ...lib.subs().map((s) => h('option', { value: s.id }, subLabel(s)))]);
    const n = sets.reduce((x, s) => x + s.tones.length, 0);
    const ok = await dialog(`Add ${plural(n, 'tone')} to the Head Library`, h('div.col', h('label.field', 'Into', into)), [{ label: 'Cancel', value: false }, { label: 'Add', value: true, primary: true }]);
    if (!ok) return;
    const target = into.value;
    let done = 0;
    await job('Adding to the Head Library', async (say) => {
      for (const { bank, tones } of sets) {
        if (!say(`${done}/${n} ${bank.name}`)) break;
        const patches = tones.map((t) => patchOf(bank, t));
        const sub = target || await lib.createSub(newSubName(bank.name, { subs: lib.subs() }), { device: deviceRef(g.entry) });
        await lib.addPatches(sub, patches, [], { onProgress: (d) => say(`${done + d}/${n} ${bank.name}`) });
        done += tones.length;
      }
    });
    toast(`${plural(done, 'tone')} added to the Head Library.`, 'good');
  }
  async function saveFiles() {
    const sets = chosen(st.banks, st.ticked);
    let dir = null;
    if (sets.length > 1 && typeof globalThis.showDirectoryPicker === 'function') {
      try { dir = await globalThis.showDirectoryPicker({ mode: 'readwrite' }); } catch (err) { if (err.name === 'AbortError') return; throw err; }
    }
    const used = new Set();
    let n = 0;
    await job('Saving', async (say) => {
      for (const { bank, tones } of sets) {
        if (!say(`${n + 1}/${sets.length} ${bank.name}`)) break;
        const base = safeFileName(bank.name);
        let name = base;
        for (let i = 2; used.has(name.toLowerCase()) || (dir && await dir.getFileHandle(`${name}.svz`).then(() => true, () => false)); i++) name = `${base}_${i}`;
        used.add(name.toLowerCase());
        const bytes = F.writeBank(tones);
        if (dir) { const w = await (await dir.getFileHandle(`${name}.svz`, { create: true })).createWritable(); await w.write(bytes); await w.close(); } else { downloadBlob(bytes, `${name}.svz`); if (sets.length > 1) await new Promise((r) => { setTimeout(r, 250); }); }
        n++;
      }
    });
    toast(`${plural(n, 'file')} saved. For the ${model}: the card's ROLAND/SOUND folder.`, 'good', 6000);
  }
  async function toUnit() {
    if (!g.connected) { toast('Select the MIDI output on the Connect page first.', 'warn'); return; }
    const all = chosen(st.banks, st.ticked).flatMap((x) => x.tones);
    const tones = all.filter((t) => !t.model);
    if (!tones.length) { toast(`These tones play ${needsText(all[0])}, which cannot be sent.`, 'warn', 6000); return; }
    const banks = slotBanks().filter(([b]) => obj.slots.writable?.(b, g.ctx) !== false);
    const bankSel = h('select', banks.map(([v, l]) => h('option', { value: v }, l)));
    const first = h('select');
    const info = h('div.small.c-warn');
    const nameAt = (b, i) => String(g.slotNames?.[obj.key]?.get(`${b}:${i}`) || '').trim();
    const fit = () => Math.min(tones.length, countOf(Number(bankSel.value)) - Number(first.value));
    const say = () => { info.textContent = `Replaces ${plural(fit(), 'tone')}. They are read first and kept here as a bank.${fit() < tones.length ? ` ${tones.length - fit()} do not fit and are left out.` : ''}`; };
    const fill = () => { const b = Number(bankSel.value); clear(first).append(...Array.from({ length: countOf(b) }, (_, i) => h('option', { value: i }, `${obj.slots.slotLabel(b, i)} ${nameAt(b, i)}`.trim()))); say(); };
    bankSel.addEventListener('change', fill); first.addEventListener('change', say); fill();
    const needy = tones.filter((t) => t.needs.length);
    const ok = await dialog(`Write ${plural(tones.length, 'tone')} into the ${model}`, h('div.col',
      h('div.row', h('label.field', 'Place', bankSel), h('label.field', 'From', first)), info,
      all.length > tones.length ? h('div.small', `${plural(all.length - tones.length, 'model tone')} left out: ${needsText(all.find((t) => t.model))} cannot be sent.`) : null,
      needy.length ? h('div.small.c-warn', `${plural(needy.length, 'tone')} will not sound right without what they need: ${[...new Set(needy.flatMap((t) => t.needs.map((x) => x.text)))].join(', ')}.`) : null),
    [{ label: 'Cancel', value: false }, { label: 'Write', value: true, danger: true }]);
    if (!ok) return;
    const bank = Number(bankSel.value); const from = Number(first.value); const n = fit();
    const old = []; const bad = [];
    let done = 0;
    try {
      await job(`Writing into the ${model}`, async (tell) => {
        for (let k = 0; k < n; k++) {
          const label = obj.slots.slotLabel(bank, from + k);
          if (!tell(`${k + 1}/${n} ${label}`)) break;
          old.push({ ...F.fromData(await places.read(api, bank, from + k)), slot: from + k });
          for (const m of asList(obj.slots.store(bank, from + k, g.ctx, tones[k].data))) await g.client.send(Uint8Array.from(m));
          const got = await places.read(api, bank, from + k);
          if (got.some((x, i) => x !== tones[k].data[i])) bad.push(label); else g.setSlotName?.(obj.key, bank, from + k, tones[k].name);
          done++;
        }
      });
    } finally { if (old.length) add({ name: `${model} before ${new Date().toLocaleTimeString()}`, tones: old, note: 'What the last writing replaced' }); render(); }
    if (bad.length) toast(`Not taken as sent: ${bad.join(', ')}.`, 'bad', 10000); else toast(`${plural(done, 'tone')} written and read back.`, 'good');
  }
  function edit(t) {
    if (t.model) { toast(`It plays ${needsText(t)}: this editor cannot show or send that.`, 'warn', 6000); return; }
    g.setObjectData(obj.key, Uint8Array.from(t.data));
    toast(`"${t.name}" is in the ${obj.page} page. Nothing was sent.`, 'info');
    g.nav(obj.key);
  }

  // ------------------------------------------------------------ the page
  const search = h('input', { type: 'search', placeholder: 'Search all tones', 'aria-label': 'Search tones by name', oninput: () => { st.q = search.value; renderLists(); } });
  search.value = st.q;
  const plain = h('input', { type: 'checkbox', checked: st.plain, onchange: () => { st.plain = plain.checked; renderLists(); } });
  const lists = h('div');

  const visible = (b) => b.tones.filter((t) => (!st.plain || !t.needs.length) && (!st.q || t.name.toLowerCase().includes(st.q.trim().toLowerCase())));

  function renderLists() { keepScroll(lists, drawLists); }
  function drawLists() {
    const banks = st.banks.filter((b) => visible(b).length || !st.q);
    const shown = st.q ? banks.flatMap((b) => visible(b).map((t) => ({ t, b }))) : (() => { const b = st.banks.find((x) => x.id === st.open); return b ? visible(b).map((t) => ({ t, b })) : []; })();
    const sets = chosen(st.banks, st.ticked);
    const n = sets.reduce((x, s) => x + s.tones.length, 0);
    const busy = !!st.job;
    const ids = shown.map((x) => x.t.id);
    const allOn = !!ids.length && ids.every((id) => st.ticked.has(id));
    const everything = banks.flatMap(visible).map((t) => t.id);
    const bankIds = banks.map((b) => b.id);
    const setBank = (b, on) => { for (const t of visible(b)) { if (on) st.ticked.add(t.id); else st.ticked.delete(t.id); } };
    const canWrite = places && obj.slots?.store;
    clear(lists).append(
      h('div.row.ml-bulk', h('b', `${plural(n, 'tone')} ticked`, sets.length > 1 ? ` in ${sets.length} banks` : ''),
        h('button.btn.small.primary', { disabled: !n || busy, title: 'A sub-library for each bank, named after it', onclick: guard(toLibrary, 'Add to the Head Library') }, 'Add to Head Library...'),
        h('button.btn.small', { disabled: !n || busy, title: 'One .svz file for each bank, all at once', onclick: guard(saveFiles, 'Save as .svz') }, 'Save as .svz...'),
        canWrite ? h('button.btn.small', { disabled: !n || busy, title: `Into tone places of the ${model}, one after another, each read back`, onclick: guard(toUnit, `Write into the ${model}`) }, `Write into the ${model}...`) : null,
        h('button.btn.small', { disabled: everything.every((id) => st.ticked.has(id)), onclick: () => { for (const id of everything) st.ticked.add(id); renderLists(); } }, 'Tick all'),
        h('button.btn.small', { disabled: !n, onclick: () => { st.ticked.clear(); renderLists(); } }, 'Tick none')),
      h('div.zen-banks',
        h('div.table-wrap.ml-table', h('table.list', h('thead', h('tr', h('th'), h('th', 'Bank'), h('th', 'Tones'), h('th'))), h('tbody', banks.map((b) => {
          const v = visible(b); const on = v.filter((t) => st.ticked.has(t.id)).length;
          const cb = h('input', { type: 'checkbox', checked: !!on && on === v.length, 'aria-label': `Tick the bank ${b.name}`, onclick: (ev) => {
            ev.stopPropagation();
            const some = new Set(); tick(some, bankIds, b.id, true, st.lastBank, ev.shiftKey); st.lastBank = b.id;
            for (const x of banks) if (some.has(x.id)) setBank(x, cb.checked);
            renderLists();
          } });
          cb.indeterminate = !!on && on < v.length;
          return h('tr' + (b.id === st.open && !st.q ? '.sel' : ''), { title: b.note || null, onclick: () => { st.open = b.id; renderLists(); } }, h('td', cb), h('td', b.name, b.note ? h('div.small.muted', b.note) : null),
            h('td.small.mono', on === v.length ? String(v.length) : `${on}/${v.length}`),
            h('td', h('button.btn.small', { title: 'Close this bank (its file stays)', 'aria-label': `Close ${b.name}`, onclick: (ev) => { ev.stopPropagation(); for (const t of b.tones) st.ticked.delete(t.id); st.banks = st.banks.filter((x) => x !== b); if (st.open === b.id) st.open = st.banks[0]?.id ?? null; render(); } }, '×')));
        })))),
        h('div.table-wrap.ml-table', h('table.list', h('thead', h('tr', h('th', h('input', { type: 'checkbox', checked: allOn, title: 'Tick all shown', onchange: (ev) => { for (const id of ids) { if (ev.target.checked) st.ticked.add(id); else st.ticked.delete(id); } renderLists(); } })), h('th', '#'), h('th', 'Tone'), h('th', 'Category'), h('th', 'Needs'), h('th'))),
          h('tbody', shown.map(({ t, b }) => {
            const flip = (on, ev) => { tick(st.ticked, ids, t.id, on, st.last, ev.shiftKey); st.last = t.id; renderLists(); };
            const cb = h('input', { type: 'checkbox', checked: st.ticked.has(t.id), 'aria-label': `Tick ${t.name}`, onclick: (ev) => { ev.stopPropagation(); flip(cb.checked, ev); } });
            return h('tr', { onclick: (ev) => flip(!st.ticked.has(t.id), ev) }, h('td', cb), h('td.mono.muted', two(t.slot + 1)), h('td', t.name, st.q ? h('div.small.muted', b.name) : null),
              h('td.small', CATEGORY_LABEL[obj.category?.(t.data)] || ''), h('td.small' + (t.needs.length ? '.c-warn' : ''), needsText(t)),
              h('td', h('button.btn.small', { title: `Into the ${obj.page} page; nothing is sent`, onclick: (ev) => { ev.stopPropagation(); edit(t); } }, 'Edit')));
          }))))));
  }

  function render() {
    const busy = !!st.job;
    const drop = h('div.dropzone', 'Drop sound files or a folder here');
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', guard(async (e) => { e.preventDefault(); drop.classList.remove('over'); await openFiles(await dropped(e.dataTransfer)); }, 'Open files'));
    keepScroll(box, () => {
      clear(box).append(
        shortNote('Whole banks of tones in one step: ZEN-Core .svz files, and the .bin banks the software synthesizer saves with Export, For Plug-in. A software bank saved again as .svz is the file its Export For Hardware makes, without selecting the tones one by one. Sound packs (.exz, .sdz) are bound to their licence and are not opened. A tone that plays a sound model, an expansion\'s waves or a newer effect is marked under Needs.'),
        h('div.row', h('button.btn.primary', { disabled: busy, onclick: guard(async () => { const f = await pickFiles('.svz,.bin', true); if (f?.length) await openFiles(f); }, 'Open files') }, 'Open files...'),
          h('button.btn', { disabled: busy, title: 'Every sound file in a folder and its sub-folders', onclick: guard(async () => { const f = await pickFolder(); if (f?.length) await openFiles(f); }, 'Open a folder') }, 'Open a folder...'),
          places ? h('button.btn', { disabled: busy || !g.connected, title: g.connected ? (places.banks ? 'The user tones, as a bank' : 'The user tones and the tones of the clips, as banks') : 'Select the MIDI output on the Connect page first', onclick: guard(fromUnit, 'Read tones') }, `Read from the ${model}...`) : null,
          h('button.btn', { disabled: busy, title: 'Tones of the Head Library, to save them as files', onclick: guard(fromLibrary, 'Head Library') }, 'From the Head Library...')),
        st.job ? status : null, drop,
        st.errors.length ? h('details', { open: st.errors.length < 6 }, h('summary', `${plural(st.errors.length, 'item')} not read`), h('ul.small', st.errors.map((e) => h('li', h('b', e.file), ` ${e.text}`)))) : null,
        st.banks.length ? h('div.row', search, h('label.row.small', plain, 'Only tones that need nothing more')) : null, st.banks.length ? lists : null);
      if (st.banks.length) drawLists();
    });
  }
  render();
  const off = g.on('refresh', () => render());
  return { destroy() { alive = false; off?.(); } };
}
