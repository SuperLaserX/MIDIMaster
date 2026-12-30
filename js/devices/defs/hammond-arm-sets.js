// What the ARM Hammonds take but never send: the big tables of a custom set (volume of each key and drawbar, leakage from wheel to wheel,
// harmonics, load, contacts), each a page with one grid, and the copy of every value sent, kept in the Branch Library.
// Places and limits from the units' own programs (docs/devices/hammond-arm.md, hammond-xk5.md). A cell nobody set here is empty: the
// editor cannot know what the unit has there, and only cells that were set are sent.
import { h } from '../../core/ui/dom.js';
import { stateOf, upTo } from './hammond-packets.js';

const EMPTY = 0xffff, KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"];
/** The keys as the unit writes them: 1C is the lowest. */
export const keys = (n) => upTo(n).map((i) => `${Math.floor(i / 12) + 1}${KEYS[i % 12]}`);

// ------------------------------------------------------------------ kinds of values
/** Volume: 0 is off, then steps from `low` dB to +4 dB. */
export const volume = (low, step, max) => ({ max, two: true, unit: 'dB', low, high: low + (max - 1) * step, step, off: '-Inf', text: (v) => (v ? `${(low + (v - 1) * step).toFixed(1)} dB` : '-Inf'), of: (x) => Math.max(1, Math.min(max, Math.round((x - low) / step) + 1)), shown: (v) => (low + (v - 1) * step).toFixed(1) });
export const degrees = { max: 359, two: true, unit: 'degrees', low: 0, high: 359, step: 1, text: (v) => `${v} degrees`, of: (x) => Math.max(0, Math.min(359, Math.round(x))), shown: String };
/** A number as it is sent, one byte. */
export const plain = (max = 127) => ({ max, unit: `0 to ${max}`, low: 0, high: max, step: 1, text: String, of: (x) => Math.max(0, Math.min(max, Math.round(x))), shown: String });
export const words = (list) => ({ max: list.length - 1, list, text: (v) => list[v] });
export const bytes = (v, kind) => (kind.two ? [v >> 7, v & 127] : [v]);

// ------------------------------------------------------------------ tables
/**
 * One table: {name, rows, cols (names), row, col (which numbers of the address count), rowAt, colAt (their values), base, kind, skip?(r, c)}.
 * A set page: {key, page, icon, label, rowName, colName, help, tables, nameTo? or names? [{label, address}], singles?, stored?}.
 * stored (a unit whose memory can be read): {count, at(table, row, column, k): the place of the value in the memory, name?(i, k)}: set k of the memory.
 */
export function setPage(s) {
  let at = 0;
  const tables = s.tables.map((t) => {
    const T = { ...t, from: at, cells: t.rows.length * t.cols.length };
    at += T.cells;
    T.address = (r, c) => { const a = [...t.base]; a[t.row] = t.rowAt[r]; a[t.col] = t.colAt[c]; return a; };
    T.cell = (a) => { if (a.length !== t.base.length || a.some((v, i) => i !== t.row && i !== t.col && v !== t.base[i])) return null; const r = t.rowAt.indexOf(a[t.row]), c = t.colAt.indexOf(a[t.col]); return r < 0 || c < 0 || t.skip?.(r, c) ? null : [r, c]; };
    T.index = (r, c) => T.from + r * t.cols.length + c;
    return T;
  });
  return { ...s, tables, cells: at };
}
const get = (d, i) => d[2 * i] | (d[2 * i + 1] << 8), put = (d, i, v) => { d[2 * i] = v & 255; d[2 * i + 1] = v >> 8; };

/** {objects, take(address, data): is it a value of these pages, load(messages): the pages they fill}. */
export function armSets({ M, dev, touched, name: UNIT, count, nameLength: NAME = 16, storedAction }, pages, keep) {
  const sets = pages.map(setPage), key = (s) => `custom-${s.key}`, SINGLES = (s) => s.singles ?? [], NAMES = (s) => s.names ?? (s.nameTo ? [{ address: s.nameTo }] : []);
  const size = (s) => 2 * s.cells + SINGLES(s).length + NAMES(s).length * NAME, nameAt = (s, i = 0) => 2 * s.cells + SINGLES(s).length + i * NAME;
  const init = (s) => { const d = new Uint8Array(size(s)).fill(255); d.fill(32, nameAt(s)); return d; };
  const send = (ctx, a, data) => M.set(dev(ctx), a[0], a[1], a[2], ...a.slice(3), ...data);
  const cellMessage = (ctx, t, r, c, v) => send(ctx, t.address(r, c), bytes(v, t.kind));
  const nameIn = (s, d, i = 0) => String.fromCharCode(...d.subarray(nameAt(s, i), nameAt(s, i) + NAME)).trimEnd(), nameMessage = (ctx, s, d, i) => send(ctx, NAMES(s)[i].address, d.subarray(nameAt(s, i), nameAt(s, i) + NAME));
  function messages(s, d, ctx) {
    const out = upTo(NAMES(s).length).filter((i) => nameIn(s, d, i)).map((i) => nameMessage(ctx, s, d, i));
    SINGLES(s).forEach((q, i) => { if (d[2 * s.cells + i] !== 255) out.push(send(ctx, q.address, [d[2 * s.cells + i]])); });
    for (const t of s.tables) for (let r = 0; r < t.rows.length; r++) for (let c = 0; c < t.cols.length; c++) { const v = get(d, t.index(r, c)); if (v !== EMPTY && v <= t.kind.max && !t.skip?.(r, c)) out.push(cellMessage(ctx, t, r, c, v)); }
    return out;
  }
  /** Where an address belongs: {s, put(d, data)}, or null. */
  function find(a) {
    for (const s of sets) {
      const k = NAMES(s).findIndex((q) => q.address.every((v, j) => v === a[j])); if (k >= 0) return { s, put: (d, x) => { if (x.length === NAME) d.set(x, nameAt(s, k)); } };
      const i = SINGLES(s).findIndex((q) => q.address.every((v, k) => v === a[k])); if (i >= 0) return { s, put: (d, x) => { if (x[0] <= SINGLES(s)[i].kind.max) d[2 * s.cells + i] = x[0]; } };
      for (const t of s.tables) { const at = t.cell(a); if (at) return { s, put: (d, x) => { const v = t.kind.two ? (x[0] << 7) | x[1] : x[0]; if (x.length === (t.kind.two ? 2 : 1) && v <= t.kind.max) put(d, t.index(...at), v); } }; }
    }
    return null;
  }
  /** Set k of the memory, as the page has it. */
  function fill(s, m, k) {
    const d = init(s);
    for (const t of s.tables) for (let r = 0; r < t.rows.length; r++) for (let c = 0; c < t.cols.length; c++) { if (t.skip?.(r, c)) continue; const at = s.stored.at(t, r, c, k), v = t.kind.two ? m[at] | (m[at + 1] << 8) : m[at]; if (v <= t.kind.max) put(d, t.index(r, c), v); }
    NAMES(s).forEach((_, i) => d.set(m.subarray(s.stored.name(i, k), s.stored.name(i, k) + NAME), nameAt(s, i)));
    return d;
  }
  const objects = sets.map((s) => ({
    key: key(s), page: s.page, icon: s.icon, label: s.label, size: size(s), init: () => init(s), params: [], autoLoad: false, mainlib: false, generator: false, history: false, category: () => 'none',
    name: (d) => (NAMES(s).length === 1 ? nameIn(s, d) : ''),
    ...(NAMES(s).length ? { nameField: ((list) => (list.length > 1 ? list : list[0]))(NAMES(s).map((q, k) => ({
      ...(q.label ? { label: q.label } : {}), length: NAME, get: (d) => nameIn(s, d, k), help: `Up to ${NAME} letters, digits and signs`,
      set: (d, t) => { for (let i = 0; i < NAME; i++) { const c = t.charCodeAt(i); d[nameAt(s, k) + i] = c >= 32 && c < 127 ? c : 32; } return d; },
      send: (d, ctx) => { const m = [nameMessage(ctx, s, d, k)]; keep(ctx, key(s), s.label, m); touched(ctx); return m; },
    }))) } : {}),
    ...(s.stored ? { actions: [storedAction(s.stored, (m, k) => fill(s, m, k))] } : {}),
    note: s.stored ? `The ${UNIT} takes these values but does not send the set in use: an empty cell was not set here. Get stored set shows a set of its memory. Every value sent is kept in the Branch Library. Record the set on the unit to store it.` : `The ${UNIT} takes these values but never sends them back: an empty cell was not set here, and the unit has a value of its own there. Every value sent is kept in the Branch Library. Record the set on the unit to store it.`,
    toSyx: (d, ctx) => messages(s, d, ctx),
    fromSyx: (msgs) => load(msgs).find((x) => x.object === key(s))?.data ?? null,
    sendAll: { label: 'Send set values', title: 'Send every value that was set on this page', memory: false, build: (d, ctx) => { const m = messages(s, d, ctx); keep(ctx, key(s), s.label, m); touched(ctx); return m; } },
    panel: (e) => gridPanel(e, s, { get, put, singles: SINGLES(s), cellMessage, single: (ctx, q, v) => send(ctx, q.address, [v]), sent: (ctx, m) => { keep(ctx, key(s), s.label, m); touched(ctx); } }),
  }));
  function load(msgs) {
    const out = new Map();
    for (const m of msgs) {
      if (!M.isSet(m)) continue;
      const n = count, a = [...m.slice(6, 6 + n)], hit = find(a); if (!hit) continue;
      let x = out.get(hit.s); if (!x) out.set(hit.s, x = { object: key(hit.s), label: hit.s.label, data: init(hit.s), msgs: [] });
      hit.put(x.data, m.slice(6 + n, -1)); x.msgs.push(m);
    }
    return [...out.values()];
  }
  return { objects, sets, find, load, fill };
}

/** The volume of each key: address(part) -> {base, row (drawbar), col (key)}. Percussion: the drawbars it plays (4' and 2 2/3'). */
export const SUB = FEET.slice(0, 8), PEDALS = [...SUB.map((f) => `16' key: ${f}`), ...SUB.map((f) => `8' key: ${f}`)], PARTS = ['Upper', 'Lower', 'Percussion', 'Pedal'];
export const partRows = (p, pedal = PEDALS) => (p === 2 ? { rows: ['Second', 'Third'], rowAt: [3, 4] } : p === 3 ? { rows: pedal, rowAt: upTo(pedal.length) } : { rows: FEET, rowAt: upTo(9) });
export const matrixPage = (kind, address, n, pedal = PEDALS) => ({
  key: 'matrix', page: 'Matrix', icon: '▦', label: 'Volume of each key and drawbar', rowName: 'Drawbar', colName: 'Key', nameTo: null,
  help: `Drag over cells, click a drawbar name for its row or the top line for a key, then set the volume.${n === 60 ? ' The highest key, 6C, can only be set on the unit.' : ''}${pedal.length < 16 ? " The pedal rows of the 8' key above 16' can only be set on the unit." : ''}`,
  tables: PARTS.map((name, p) => ({ name, ...partRows(p, pedal), cols: keys(n), colAt: upTo(n), kind, ...address(p) })),
});

// ------------------------------------------------------------------ the copy in the Branch Library
/** Keeps what was sent: one entry for each page and session, renewed a moment after each change. */
export function setKeeper(M, count, NAME) {
  async function save(st, k) {
    clearTimeout(k.timer); k.timer = null;
    const g = st.unit; if (!g?.host?.library?.put || !k.fresh) return;
    k.fresh = false;
    const list = [...k.map.values()], all = new Uint8Array(list.reduce((n, m) => n + m.length, 0)); let at = 0; for (const m of list) { all.set(m, at); at += m.length; }
    try { k.id = await g.host.library.put({ ...(k.id ? { id: k.id } : {}), device: g.entry.id, name: `${k.label} sent ${k.at}`, bytes: all, kind: 'sysex', notes: `${NAME}: ${list.length} value${list.length === 1 ? '' : 's'} sent from the editor. The unit cannot send them back.` }); } catch (err) { g.error?.(err, 'Branch Library'); }
  }
  const keep = (ctx, key, label, msgs) => {
    const st = stateOf(ctx), g = st.unit; if (!g || g.demo || !g.connected) return;
    const k = ((st.kept ??= {})[key] ??= { map: new Map(), at: new Date().toLocaleString(), label });
    for (const m of msgs) { const a = m.slice(6, 6 + count).join('.'); k.map.set(a, Uint8Array.from(m)); }
    k.fresh = true; clearTimeout(k.timer); k.timer = setTimeout(() => save(st, k), 3000);
  };
  const opened = (g) => { const st = stateOf(g); st.unit = g; g.on?.('destroyed', () => { for (const k of Object.values(st.kept ?? {})) save(st, k); }); };
  return { keep, opened };
}

// ------------------------------------------------------------------ the page
const TOP = 20, margin = (t) => Math.max(58, 14 + 6 * Math.max(...t.rows.map((n) => n.length))); // room for the row names
function gridPanel(e, s, { get: read, put: write, singles, cellMessage, single, sent }) {
  const { g } = e, st = (g.viewState ??= {})[`grid:${s.key}`] ??= { t: 0, r0: 0, r1: 0, c0: 0, c1: 0 };
  let canvas = null, says = null, box = null;
  const table = () => s.tables[st.t] ?? s.tables[0], cellsOf = (t) => { const out = []; for (let r = st.r0; r <= st.r1; r++) for (let c = st.c0; c <= st.c1; c++) if (!t.skip?.(r, c)) out.push([r, c]); return out; };
  const span = (names, a, b) => (a === b ? names[a] : a === 0 && b === names.length - 1 ? 'all' : `${names[a]} to ${names[b]}`);
  const where = () => { const t = table(); return `${t.name}, ${s.rowName.toLowerCase()} ${span(t.rows, st.r0, st.r1)}, ${s.colName.toLowerCase()} ${span(t.cols, st.c0, st.c1)}`; };
  function held() { const t = table(), d = e.data(); let v = null; for (const [r, c] of cellsOf(t)) { const x = read(d, t.index(r, c)); if (v === null) v = x; else if (v !== x) return { mixed: true }; } return { v: v === EMPTY ? null : v }; }
  const reading = () => { const x = held(); return `${where()}: ${x.mixed ? 'different values' : x.v === null || x.v === undefined ? 'not set here' : table().kind.text(x.v)}`; };
  async function set(v) {
    const t = table(), list = cellsOf(t), seconds = Math.round(list.length * 0.01);
    if (!list.length) { g.host?.toast?.('A wheel has no leakage into itself.'); return; }
    if (seconds > 15 && !(await e.api?.confirm?.('Set many values', `This sends ${list.length} values, about ${seconds} seconds. The unit does not send its old values back.`, 'Set'))) { controls(); return; }
    const d = Uint8Array.from(e.data()), msgs = list.map(([r, c]) => { write(d, t.index(r, c), v); return cellMessage(g.ctx, t, r, c, v); });
    g.setObjectData(e.obj.key, d); if (g.connected || g.demo) { e.send(msgs, null); sent(g.ctx, msgs); }
    controls(); draw();
  }
  function draw() {
    const x = canvas?.getContext?.('2d'); if (!x) return;
    const t = table(), d = e.data(), W = Math.max(400, canvas.clientWidth || 1000), tall = t.rows.length > 40 ? 8 : t.rows.length > 20 ? 12 : 20, H = TOP + tall * t.rows.length + 2, dpr = globalThis.devicePixelRatio || 1;
    canvas.width = W * dpr; canvas.height = H * dpr; canvas.style.height = `${H}px`; x.scale(dpr, dpr);
    const css = getComputedStyle(canvas), ink = css.color, LEFT = margin(t), accent = css.getPropertyValue('--accent') || ink, w = (W - LEFT - 2) / t.cols.length, gap = w > 6 ? 1 : 0.5;
    st.tall = tall; st.w = w; x.font = '11px sans-serif'; x.fillStyle = ink; x.textBaseline = 'middle';
    x.textAlign = 'right'; const every = Math.ceil(13 / tall); t.rows.forEach((n, r) => { if (r % every === 0) x.fillText(n, LEFT - 6, TOP + (r + 0.5) * tall); });
    x.textAlign = 'left'; let end = 0; t.cols.forEach((n, c) => { const px = LEFT + c * w; if ((t.cols.length < 70 ? /C$/.test(n) || t.cols.length < 40 : c % 12 === 0) && px > end) { x.fillText(n, px, TOP / 2); end = px + x.measureText(n).width + 6; } });
    for (let r = 0; r < t.rows.length; r++) for (let c = 0; c < t.cols.length; c++) {
      const v = read(d, t.index(r, c)), px = LEFT + c * w, py = TOP + r * tall;
      if (t.skip?.(r, c)) continue;
      x.globalAlpha = 0.1; x.fillStyle = ink; x.fillRect(px, py, w - gap, tall - gap);
      if (v === EMPTY) continue;
      x.globalAlpha = 0.25 + 0.75 * (v / t.kind.max); x.fillStyle = accent; x.fillRect(px, py, w - gap, tall - gap);
    }
    x.globalAlpha = 1; x.strokeStyle = ink; x.lineWidth = 2; x.strokeRect(LEFT + st.c0 * w - 0.5, TOP + st.r0 * tall - 0.5, (st.c1 - st.c0 + 1) * w, (st.r1 - st.r0 + 1) * tall);
    canvas.setAttribute('aria-label', reading());
  }
  const choice = (label, names, a, b, all, pick) => h('label.field', h('span.small.muted', label), h('select', { 'aria-label': label, onchange: (ev) => pick(Number(ev.target.value)) },
    all ? h('option', { value: -1, selected: a !== b }, a !== b && (a > 0 || b < names.length - 1) ? span(names, a, b) : 'All') : null, names.map((n, i) => h('option', { value: i, selected: a === b && a === i }, n))));
  function controls() {
    if (!box) return;
    const t = table(), k = t.kind, x = held(), v = x.mixed ? null : x.v ?? null, d = e.data();
    const value = k.list
      ? h('label.field', h('span.small.muted', s.valueName ?? 'Value'), h('select', { 'aria-label': 'Value', onchange: (ev) => { if (ev.target.value !== '') set(Number(ev.target.value)); } }, h('option', { value: '', selected: v === null }, x.mixed ? 'Different' : 'Not set here'), k.list.map((n, i) => h('option', { value: i, selected: v === i }, n))))
      : h('label.field', h('span.small.muted', `${s.valueName ?? 'Volume'} (${k.unit})`), h('input', { type: 'number', 'aria-label': `Value in ${k.unit}`, min: k.low, max: k.high, step: k.step, value: v === null || (k.off && !v) ? '' : k.shown(v), placeholder: x.mixed ? 'Different' : k.off && v === 0 ? k.off : 'Not set', onchange: (ev) => { const n = parseFloat(ev.target.value); if (Number.isFinite(n)) set(k.of(n)); } }));
    const one = (names, i, a, b) => { st[a] = i < 0 ? 0 : i; st[b] = i < 0 ? names.length - 1 : i; controls(); draw(); };
    box.replaceChildren(
      ...singles.map((q, i) => h('label.field', h('span.small.muted', q.name), h('select', { 'aria-label': q.name, onchange: (ev) => { const n = Number(ev.target.value); if (n < 0) return; const c = Uint8Array.from(d); c[2 * s.cells + i] = n; g.setObjectData(e.obj.key, c); if (g.connected || g.demo) { const m = [single(g.ctx, q, n)]; e.send(m, null); sent(g.ctx, m); } } }, h('option', { value: -1, selected: d[2 * s.cells + i] === 255 }, 'Not set here'), q.kind.list.map((n, j) => h('option', { value: j, selected: d[2 * s.cells + i] === j }, n))))),
      ...(s.tables.length > 1 ? [choice(s.tableName ?? 'Part', s.tables.map((q) => q.name), st.t, st.t, false, (i) => { st.t = i; const n = table(); st.r0 = Math.min(st.r0, n.rows.length - 1); st.r1 = Math.min(st.r1, n.rows.length - 1); st.c0 = Math.min(st.c0, n.cols.length - 1); st.c1 = Math.min(st.c1, n.cols.length - 1); controls(); draw(); })] : []),
      choice(s.rowName, t.rows, st.r0, st.r1, true, (i) => one(t.rows, i, 'r0', 'r1')), choice(s.colName, t.cols, st.c0, st.c1, true, (i) => one(t.cols, i, 'c0', 'c1')), value,
      ...(k.off ? [h('button.btn', { title: 'Off: -Inf', onclick: () => set(0) }, 'Off')] : []));
    if (says) says.textContent = reading();
  }
  const place = (ev) => { const b = canvas.getBoundingClientRect(), t = table(), LEFT = margin(t), lim = (v, n) => Math.max(0, Math.min(n - 1, Math.floor(v))); return { row: ev.clientX - b.left < LEFT, col: ev.clientY - b.top < TOP, c: lim((ev.clientX - b.left - LEFT) / st.w, t.cols.length), r: lim((ev.clientY - b.top - TOP) / st.tall, t.rows.length) }; };
  function pointers() {
    let from = null;
    const mark = (p) => { const t = table(); st.r0 = from.col ? 0 : Math.min(from.r, p.r); st.r1 = from.col ? t.rows.length - 1 : Math.max(from.r, p.r); st.c0 = from.row ? 0 : Math.min(from.c, p.c); st.c1 = from.row ? t.cols.length - 1 : Math.max(from.c, p.c); says.textContent = reading(); draw(); };
    canvas.addEventListener('pointerdown', (ev) => { if (ev.button || !st.w) return; ev.preventDefault(); canvas.focus?.({ preventScroll: true }); from = place(ev); canvas.setPointerCapture?.(ev.pointerId); mark(from); });
    canvas.addEventListener('pointermove', (ev) => { if (!st.w) return; const p = place(ev); if (from) { mark(p); return; } if (p.row || p.col) return; const t = table(), v = read(e.data(), t.index(p.r, p.c)); canvas.title = `${t.rows[p.r]}, ${t.cols[p.c]}: ${t.skip?.(p.r, p.c) ? 'the wheel itself' : v === EMPTY ? 'not set here' : t.kind.text(v)}`; });
    const over = () => { if (from) { from = null; controls(); } }; canvas.addEventListener('pointerup', over); canvas.addEventListener('pointercancel', over);
    canvas.addEventListener('keydown', (ev) => { const m = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[ev.key], t = table(); if (!m) return; ev.preventDefault(); st.r0 = st.r1 = Math.max(0, Math.min(t.rows.length - 1, st.r0 + m[0])); st.c0 = st.c1 = Math.max(0, Math.min(t.cols.length - 1, st.c0 + m[1])); controls(); draw(); });
  }
  return {
    shows: () => false,
    render(body) {
      box = h('div.row', { style: 'flex-wrap:wrap;gap:12px;align-items:flex-end' }); says = h('div.small', { 'aria-live': 'polite', style: 'margin:10px 0' });
      canvas = h('canvas', { tabindex: 0, role: 'img', style: 'display:block;width:100%;cursor:crosshair;touch-action:none' }); pointers();
      body.append(h('div.card', h('p.small.muted', s.help), box, says, canvas));
      controls(); if (typeof requestAnimationFrame === 'function') requestAnimationFrame(draw); else draw();
    },
    sync() { controls(); draw(); },
  };
}
