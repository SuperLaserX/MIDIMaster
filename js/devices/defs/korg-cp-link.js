// The USB link of a Korg CommonProduct unit that the bridge only reads (the wavestate; the multi/poly): the link of an
// editor, its complete backup, the edit buffer, and the USB link page. The bridge (server/link) refuses every write for
// these products until a unit's reads were checked, so nothing here asks for one. The modwave has its own modules
// (korg-modwave-session.js, -link-ui.js), which also write.
//
//   createLink(C) -> {linkOf(g, {korg}), bridgeKnown(), backupAll(g), readBackup, editBuffer(g), getEditBuffer(g),
//                     readSound, exportRows, toHeadLibrary, wavetableSlots(g), readWavetable(g, slot), linkPage(root, g)}
// C: {unit (its name in texts), profile (the bridge's), slot (the property of g that holds the link), files (a
//     createFiles result), types (its SOUND_TYPES), sections (a backup's, in order), backupExt, kinds ({backup, bundle,
//     sound, file}: the Branch Library kinds), pb, model, sounds ({dataOfItem, setScaleNames, setMultisampleNames,
//     setWavetableNames}),
//     setCategoryNames(type, names)}

import { h, clear, toast, shortNote, badge, keepScroll } from '../../core/ui/dom.js';
import { Emitter } from '../../core/emitter.js';
import { createKorgLink, LinkError, b64ToBytes, productReads } from '../../core/link/korg-link.js';
import { startTransfer } from '../generic/dumpjob.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const no = (i) => String(i + 1).padStart(3, '0');
let bridgeSeen = false;

export function createLink(C) {
  const { unit: UNIT, files: F, pb: PB, model: M, sounds: SO } = C;
  const TAG = `${C.profile}-link`;
  const TEXT = {
    idle: 'Not checked yet.',
    checking: `Looking for the ${UNIT}...`,
    'no-bridge': 'Not available here: the USB link needs the desktop app or "node serve.js".',
    'no-adapter': `No USB link: connect the ${UNIT} by USB (its network function comes with USB MIDI).`,
    'no-unit': `No ${UNIT} answers on the USB link.`,
    'other-unit': `A Korg unit answers on the USB link, but it is not a ${UNIT}.`,
    failed: 'The USB link failed.',
    open: 'Connected over the USB link.',
  };
  const labelOf = (type) => C.types.find((t) => t.type === type)?.label ?? 'Sound';
  const objectOf = (type) => (type === 5 ? 'perf' : type === 4 ? 'prog' : null);
  const pageOf = (kind) => (kind === 'perf' ? 'Performance' : 'Program');
  const soft = (p) => p.catch((e) => { if (e?.code === 'link-lost') throw e; return null; });

  class Link extends Emitter {
    constructor(g, { korg = null } = {}) {
      super();
      Object.assign(this, { g, korg: korg || createKorgLink(), state: 'idle', why: '', unit: null, session: null, reads: null, bridge: null,
        queue: Promise.resolve(), checking: null, lists: new Map(), current: null });
      this.offDestroy = g?.on?.('destroyed', () => this.close());
    }
    set(patch) { Object.assign(this, patch); this.emit('change', this); }
    to(state, more = '') { this.set({ state, why: `${TEXT[state]}${more ? ` ${more}` : ''}` }); }
    get open() { return this.state === 'open' && !!this.session; }
    /** Only whether there is a bridge (no unit is asked). */
    async probe() {
      if (this.bridge !== null) return this.bridge;
      this.bridge = !!(await this.korg.status()).bridge;
      if (this.bridge) bridgeSeen = true;
      if (!this.bridge && this.state === 'idle') this.to('no-bridge'); else this.emit('change', this);
      return this.bridge;
    }
    /** Find the unit and open a reads session (address: a typed 169.254.x.y). Never throws. */
    check({ address = '' } = {}) {
      this.checking ??= (async () => {
        this.dropSession();
        this.to('checking');
        try {
          this.bridge = !!(await this.korg.status({ fresh: true })).bridge;
          if (!this.bridge) { this.to('no-bridge'); return; }
          bridgeSeen = true;
          const found = await this.korg.find(address ? { address } : {});
          const units = found.units || [];
          const u = units.find((x) => x.profile === C.profile);
          if (!u) { this.to(units.length ? 'other-unit' : found.why === 'no-adapter' ? 'no-adapter' : 'no-unit'); return; }
          const session = await this.korg.open(u.address, { adapter: u.adapter?.address });
          const id = session.identity || u.identity || {};
          if (this.unit && this.unit.unitId !== session.unitId) this.lists.clear();
          this.set({ session, reads: productReads(session), unit: { product: id.product_name || UNIT, model: id.product_model_name || '', os: id.product_version || '',
            address: u.address, adapter: u.adapter?.name || '', unitId: session.unitId, checked: session.checked ?? u.checked ?? false } });
          this.to('open');
        } catch (e) {
          const state = { 'no-bridge': 'no-bridge', 'no-adapter': 'no-adapter', 'wrong-product': 'other-unit', 'not-korg': 'other-unit' }[e?.code] || 'failed';
          if (state === 'no-bridge') this.bridge = false;
          this.to(state, state === 'failed' ? e?.message : '');
        }
      })().finally(() => { this.checking = null; });
      return this.checking;
    }
    dropSession() {
      const s = this.session;
      this.session = null;
      this.reads = null;
      s?.close().catch(() => {});
    }
    close() {
      this.dropSession();
      this.offDestroy?.();
      if (this.state === 'open') this.to('idle');
    }
    async ensure() {
      if (this.open) return;
      await this.check();
      if (!this.open) throw new LinkError(this.state === 'no-bridge' ? 'no-bridge' : 'no-unit', this.why);
    }
    /** fn(reads, session), one at a time; a session the bridge closed is opened again once. */
    run(fn) {
      const go = async () => {
        await this.ensure();
        try { return await fn(this.reads, this.session); } catch (e) {
          if (e?.code !== 'link-lost') throw e;
          this.dropSession();
          this.to('idle');
          await this.ensure();
          return fn(this.reads, this.session);
        }
      };
      const p = this.queue.then(go, go);
      this.queue = p.catch(() => {});
      return p;
    }
    /** The sounds of one type as read last, or read now (fresh). The lists of the pages take the unit's names. */
    async soundList(type, { fresh = false } = {}) {
      if (this.lists.has(type) && !fresh) return this.lists.get(type);
      const list = await this.run((reads) => reads.list(type));
      const cats = await soft(this.run((reads) => reads.categories(type)));
      if (cats) C.setCategoryNames?.(type, cats);
      this.lists.set(type, list);
      const names = () => list.map((x) => [x.uuid, x.name]);
      if (type === 8) SO.setScaleNames?.(names());
      if (type === 2) SO.setMultisampleNames?.(names());
      if (type === 19) SO.setWavetableNames?.(names());
      this.emit('change', this);
      return list;
    }
    async inUse() { this.set({ current: await this.run((reads) => soft(reads.current())) }); return this.current; }
  }

  /** The link of an editor (made once per editor; opts.korg: a page client, for tests). */
  const linkOf = (g, opts) => (g[C.slot] ??= new Link(g, opts));
  const bridgeKnown = () => bridgeSeen;
  const busy = (g) => {
    if (g.job) toast(`A ${g.job.title.toLowerCase()} is running; wait for it or stop it first.`, 'warn');
    return !!g.job;
  };

  // ------------------------------------------------------------------ sounds
  /** A stored performance or program: {kind, data, name, item (the unit's container)}. */
  async function readSound(g, rowId, opt) {
    const r = await linkOf(g).run((reads) => reads.read(rowId, opt));
    const x = F.readItem(r.data);
    const data = x && SO.dataOfItem(x);
    if (!data) throw new Error(`Row ${rowId} of the ${UNIT} is not a performance or program.`);
    return { kind: x.type === 'Performance' ? 'perf' : 'prog', data, name: String(F.infoOf(x.info)?.name ?? '').trim(), item: r.data };
  }
  /** The performance in use with its unsaved edits: {data, name}. */
  async function editBuffer(g) {
    const e = await linkOf(g).run((reads) => reads.readEditBuffer());
    const x = e.info || {};
    const fields = { name: e.name || 'Performance' };
    if (typeof x.uuid === 'string' && x.uuid) fields.uuid = b64ToBytes(x.uuid);
    for (const k of ['author', 'instrument_main_category', 'instrument_sub_category']) if (x[k] !== undefined) fields[k] = x[k];
    return { data: M.pack('perf', e.perf, PB.encode(PB.create('ObjectInfo', fields))), name: fields.name };
  }
  function show(g, kind, data, name, from) {
    g.setObjectData(kind, data, { fromUnit: true });
    toast(`${String(name || pageOf(kind)).trim()} (${from}) is in the ${pageOf(kind)} page.`, 'good', 4000);
    g.nav?.(kind);
  }
  /** def.wavetables' slots and read, for a unit with wavetables (type 19): its rows, once a page asks for them. */
  function wavetableSlots(g) {
    const L = linkOf(g);
    if (!L.lists.has(19) && bridgeSeen && !L.listing) L.listing = L.soundList(19).catch(() => null).finally(() => { L.listing = null; });
    return (L.lists.get(19) || []).map((x, i) => ({ id: x.rowId, label: no(i), name: x.name, readOnly: x.writeProtected }));
  }
  async function readWavetable(g, slot) {
    if (!Number(slot)) throw new Error(`Select one of the ${UNIT}'s wavetables to read.`);
    return (await linkOf(g).run((reads) => reads.read(Number(slot)))).data;
  }
  async function withBusy(g, text, fn) {
    g.setBusy?.(1, text);
    try { return await fn(); } finally { g.setBusy?.(0); }
  }
  const getSound = (g, row) => withBusy(g, `Reading ${String(row.name).trim()}`, async () => {
    const s = await readSound(g, row.rowId);
    show(g, s.kind, s.data, s.name || row.name, `from the ${UNIT}`);
  });
  const getEditBuffer = (g) => withBusy(g, `Reading the ${UNIT} edit buffer`, async () => {
    const e = await editBuffer(g);
    show(g, 'perf', e.data, e.name, 'edit buffer');
  });

  // ------------------------------------------------------------------ jobs
  const job = (g, title, text, run, done) => startTransfer(g, { title, text, exclusive: false, hold: false, tag: TAG, direction: 'read',
    leave: `The ${UNIT} is being read over the USB link. Leave and stop?`, run, done });
  const osText = (L) => (L.unit?.os ? ` (OS ${L.unit.os})` : '');

  /** Every stored sound and both settings blocks as a backup file: {bytes, count}. The calibration is not read. */
  async function readBackup(reads, session, { onProgress, signal } = {}) {
    const rows = [];
    for (const t of C.types) for (const row of await reads.rows(t.type, { signal })) rows.push([t, row]);
    const items = new Map(C.sections.map((s) => [s, []]));
    let done = 0;
    for (const [t, row] of rows) {
      if (signal?.aborted) throw new LinkError('aborted', 'Stopped.');
      const data = await session.exportRow(row, { signal });
      if (!data.length) throw new LinkError('bad-reply', `The unit gave no data for row ${row} (${t.label}).`);
      items.get(t.section).push(data);
      done++;
      onProgress?.(done, rows.length + 1, t.label);
    }
    const s = await reads.readGlobal({ signal });
    items.get('SystemPreferences').push(s.systemPreferences);
    items.get('Product').push(s.product);
    onProgress?.(rows.length + 1, rows.length + 1, 'Settings');
    return { bytes: F.writeFile(F.newFile('Backup', C.sections.map((type) => ({ type, items: items.get(type) })))), count: done };
  }
  /** Complete dump: the whole unit into the Branch Library (a background job). */
  async function backupAll(g) {
    const L = linkOf(g);
    if (!(await L.probe())) { toast(`The ${UNIT}'s complete dump goes over its USB link. ${TEXT['no-bridge']}`, 'warn', 8000); return undefined; }
    if (busy(g)) return undefined;
    return job(g, `Backing up the ${UNIT}`, 'Every stored sound, set list and the settings, over the USB link.', async (io) => {
      const r = await L.run((reads, session) => readBackup(reads, session, { signal: io.signal, onProgress: (n, of, what) => io.progress(n, of, what) }));
      await g.host.library.put({ device: g.entry.id, name: `${g.entry.model} backup ${new Date().toLocaleString()}`, bytes: r.bytes, kind: C.kinds.backup,
        notes: `${plural(r.count, 'stored sound')} and the settings, read over the USB link${osText(L)}; without the panel calibration` });
      io.tally(r.bytes.length);
      return r.bytes.length;
    }, (t) => `${g.entry.model} backed up (${t}) into the Branch Library.`);
  }
  /** Rows of one type into the Branch Library: one sound as its own file, several as a bundle. */
  async function exportRows(g, rows, type) {
    if (!rows.length || busy(g)) return undefined;
    const L = linkOf(g);
    const what = plural(rows.length, labelOf(type).toLowerCase());
    return job(g, `Exporting from the ${UNIT}`, `${what} over the USB link into the Branch Library.`, async (io) => {
      const items = [];
      for (const x of rows) {
        if (io.signal.aborted) throw new Error('Stopped.');
        items.push((await L.run((reads) => reads.read(x.rowId, { signal: io.signal }))).data);
        io.tally(items.at(-1).length);
        io.progress(items.length, rows.length, String(x.name).trim());
      }
      const one = items.length === 1 && type !== 16;
      const name = items.length === 1 ? String(rows[0].name).trim() || labelOf(type) : `${g.entry.model} ${what} ${new Date().toLocaleDateString()}`;
      await g.host.library.put({ device: g.entry.id, name, bytes: one ? F.singleFile(items[0]) : F.bundleFile(items),
        kind: one ? (objectOf(type) ? C.kinds.sound : C.kinds.file) : C.kinds.bundle, notes: `${what}, read over the USB link${osText(L)}` });
      g.emit?.('library', name);
      return name;
    }, (t) => `Exported into the Branch Library (${t}).`);
  }
  /** Performances and programs of the unit into the Head Library: rows, or every one. */
  async function toHeadLibrary(g, rows = null) {
    if (busy(g)) return undefined;
    const L = linkOf(g);
    const ui = await import('./korg-modwave-link-ui.js');
    const lib = await ui.openHeadLibrary(g);
    if (!lib) return undefined;
    const list = rows || [...(await L.soundList(5)).map((x, i) => ({ ...x, type: 5, at: i })), ...(await L.soundList(4)).map((x, i) => ({ ...x, type: 4, at: i }))];
    const count = (t) => list.filter((x) => x.type === t).length;
    const choice = await ui.askHeadLibrary(g, lib, { title: `From the ${UNIT} to the Head Library`, counts: { perf: count(5), prog: count(4) } });
    if (!choice?.kinds.length) return undefined;
    const chosen = list.filter((x) => choice.kinds.includes(objectOf(x.type)));
    const r = await job(g, `Reading ${UNIT} sounds`, `${plural(chosen.length, 'sound')} over the USB link, then into the Head Library.`, async (io) => {
      const got = [];
      for (const x of chosen) {
        if (io.signal.aborted) throw new Error('Stopped.');
        const s = await readSound(g, x.rowId, { signal: io.signal });
        got.push({ kind: s.kind, name: x.name || s.name, data: s.data, category: x.category, slot: no(x.at) });
        io.tally(s.item.length);
        io.progress(got.length, chosen.length * 2, String(x.name).trim());
      }
      return ui.addSounds(g, lib, choice, got, `${g.entry.model} (USB link)`, { signal: io.signal, progress: (n, of, what) => io.progress(chosen.length + n, chosen.length * 2, what) });
    }, () => null);
    if (r) toast(ui.addedText(r, lib, choice), 'good', 8000);
    return r || undefined;
  }

  // ------------------------------------------------------------------ the USB link page
  function linkPage(root, g) {
    const L = linkOf(g);
    const st = { type: 5, find: '', cat: '', ticks: new Set(), address: '', reading: '' };
    const headBtns = h('div.row.wrap');
    const statusBox = h('div');
    const libBox = h('div');
    let gone = false;

    const btn = (label, title, run, { primary = false, needsOpen = true, small = false, off = '' } = {}) => {
      const why = L.state === 'no-bridge' ? L.why : needsOpen && !L.open ? `Find the ${UNIT} first.` : off;
      return h(`button.btn${small ? '.small' : ''}${primary ? '.primary' : ''}`, { title: why || title, disabled: !!why || !!st.reading,
        onclick: () => Promise.resolve().then(run).catch((err) => g.error(err, label)) }, label);
    };
    async function reading(what, fn) {
      st.reading = what;
      renderAll();
      try { return await fn(); } finally { st.reading = ''; renderAll(); }
    }
    const loadType = (type, fresh = false) => reading(`Reading: ${labelOf(type)}`, () => L.soundList(type, { fresh }));
    async function find() {
      await L.check({ address: st.address.trim() });
      if (L.open && !gone) { await L.inUse(); await loadType(st.type); }
    }
    const rowsShown = () => {
      const q = st.find.trim().toLowerCase();
      return (L.lists.get(st.type) || []).map((x, i) => ({ ...x, type: st.type, at: i })).filter((x) => (!st.cat || x.category === st.cat)
        && (!q || `${x.name} ${x.category} ${x.subCategory} ${x.author} ${x.collection}`.toLowerCase().includes(q)));
    };

    function renderHead() {
      const off = g.job ? `A ${g.job.title.toLowerCase()} is running.` : '';
      clear(headBtns).append(
        btn(L.open ? 'Find again' : `Find the ${UNIT}`, `Look for the ${UNIT} on the USB link`, find, { primary: !L.open, needsOpen: false }),
        btn('Get edit buffer', 'The performance in use with its unsaved edits, into the Performance page', () => getEditBuffer(g)),
        btn('To Head Library...', 'Every performance and program into the Head Library', () => toHeadLibrary(g), { off }),
        btn('Back up all', 'Every stored sound and the settings into the Branch Library', () => backupAll(g), { off }));
    }
    function renderStatus() {
      const u = L.unit;
      clear(statusBox).append(h('div.card.col',
        h('div.row', badge(L.open ? 'connected' : L.state === 'no-bridge' ? 'unavailable' : L.state === 'checking' ? 'looking' : 'not connected', L.open ? 'ram' : ['checking', 'idle'].includes(L.state) ? '' : 'warn'),
          h('span.grow', L.why || ''), st.reading ? h('span.small.muted', h('span.spinner'), ` ${st.reading}...`) : null),
        L.open && u ? h('div.small', `${u.product}${u.model && u.model !== 'original' ? ` ${u.model}` : ''}${u.os ? `, OS ${u.os}` : ''}, at ${u.address}${u.adapter ? ` (${u.adapter})` : ''}`,
          u.checked ? null : h('span.c-warn', { title: `The link was built from the ${UNIT}'s firmware, not checked with a unit.` }, ' (not checked)')) : null,
        L.open && L.current ? h('div.small.muted', `In use: ${String(L.current.name).trim()}`) : null,
        L.state !== 'no-bridge' ? h('details.small', h('summary', 'Address'), h('div.row', h('span.muted', 'Ask one address instead of looking:'),
          h('input', { type: 'text', placeholder: '169.254.x.y', value: st.address, size: 14, oninput: (e) => { st.address = e.target.value; } }))) : null));
    }
    function renderLib() {
      const type = st.type;
      const list = L.lists.get(type);
      const redraw = () => keepScroll(libBox, renderLib);
      const typeSel = h('select', { title: 'Kind of sound', onchange: (e) => {
        Object.assign(st, { type: Number(e.target.value), cat: '', ticks: new Set() });
        if (L.open && !L.lists.has(st.type)) loadType(st.type).catch((err) => g.error(err, 'USB link')); else redraw();
      } }, C.types.map((t) => h('option', { value: t.type, selected: t.type === type }, `${t.label}${L.lists.has(t.type) ? ` (${L.lists.get(t.type).length})` : ''}`)));
      const head = [h('h2.grow', 'Library'), typeSel];
      if (!list) {
        clear(libBox).append(h('div.card.col', h('div.card-head.row', ...head), h('div.small.muted', `The library is read once the ${UNIT} is found.`)));
        return;
      }
      const cats = [...new Set(list.map((x) => x.category).filter(Boolean))].sort();
      const rows = rowsShown();
      const ticked = list.map((x, i) => ({ ...x, type, at: i })).filter((x) => st.ticks.has(x.rowId));
      const off = g.job ? `A ${g.job.title.toLowerCase()} is running.` : ticked.length ? '' : 'Tick sounds first.';
      const tick = (list2) => (e) => { for (const x of list2) { if (e.target.checked) st.ticks.add(x.rowId); else st.ticks.delete(x.rowId); } redraw(); };
      clear(libBox).append(h('div.card.col',
        h('div.card-head.row.wrap', ...head,
          cats.length ? h('select', { title: 'Category', onchange: (e) => { st.cat = e.target.value; redraw(); } }, h('option', { value: '' }, 'All categories'), cats.map((c) => h('option', { value: c, selected: c === st.cat }, c))) : null,
          h('input', { type: 'search', placeholder: 'Filter', value: st.find, oninput: (e) => {
            st.find = e.target.value; const at = e.target.selectionStart; renderLib();
            const i = libBox.querySelector?.('input[type=search]'); i?.focus(); i?.setSelectionRange?.(at, at);
          } }),
          btn('Read again', 'Read this list again', () => loadType(type, true), { small: true })),
        h('div.row.wrap.small', h('span', `${ticked.length} ticked:`),
          btn('Export...', 'Into the Branch Library: one sound as its own file, several as a bundle', () => exportRows(g, ticked, type), { small: true, off }),
          objectOf(type) ? btn('To Head Library...', 'The ticked sounds into the Head Library', () => toHeadLibrary(g, ticked), { small: true, off }) : null),
        h('div.table-wrap', { style: 'max-height:60vh;overflow:auto' }, h('table.list',
          h('thead', h('tr', h('th', h('input', { type: 'checkbox', title: 'Tick every row shown', checked: rows.length > 0 && rows.every((x) => st.ticks.has(x.rowId)), onchange: tick(rows) })),
            ['No.', 'Name', 'Category', 'Collection', 'Author', ''].map((t) => h('th', t)))),
          h('tbody', rows.map((x) => h('tr',
            h('td', h('input', { type: 'checkbox', checked: st.ticks.has(x.rowId), title: 'Tick for the buttons above the list', onchange: tick([x]) })), h('td.mono', no(x.at)),
            h('td', String(x.name), x.writeProtected ? h('span.small.muted', ' factory') : null, type === 5 && x.rowId === L.current?.rowId ? h('span.small.c-good', ' in use') : null),
            h('td.small', [x.category, x.subCategory].filter((c) => c && c !== 'None').join(' / ')), h('td.small.muted', x.collection), h('td.small.muted', x.author),
            h('td', objectOf(type) ? btn('Get', `${String(x.name).trim()} into the ${pageOf(objectOf(type))} page`, () => getSound(g, x), { small: true }) : null))))))));
    }
    function renderAll() {
      if (gone) return;
      renderHead();
      renderStatus();
      keepScroll(libBox, renderLib);
    }
    clear(root).append(h('div.row.obj-head', h('h1.grow', 'USB link'), headBtns),
      shortNote(`Reads the ${UNIT} over its USB network link: its library, the edit buffer and a backup. It does not write to the ${UNIT}.`), statusBox, libBox);
    const offs = [L.on('change', renderAll), g.on('job', renderAll)];
    renderAll();
    (async () => {
      if (!(await L.probe()) || gone) return;
      if (!L.open && L.state === 'idle') await find();
      else if (L.open && !L.lists.has(st.type)) await loadType(st.type);
    })().catch((err) => { if (!gone) g.error(err, 'USB link'); });
    return { destroy() { gone = true; offs.forEach((off) => off()); } };
  }

  return Object.freeze({ linkOf, bridgeKnown, backupAll, readBackup, editBuffer, getEditBuffer, readSound, exportRows, toHeadLibrary, wavetableSlots, readWavetable, linkPage });
}
