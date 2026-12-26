// The Line 6 POD family (POD, POD Pro, Bass POD): what the three editors share. From the units' own OS; see docs/devices/line6-pod.md.
//
// A program is 71 bytes (Bass POD 80). SysEx reads and writes the edit buffer, one stored program or all 36. Most settings also have a controller, which
// changes one value without a new load; the amp model and the effect do not use theirs, because it would set the rest of the sound to defaults.
import { compatibleIds } from '../../core/mainlib/compatible.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { startTransfer } from '../generic/dumpjob.js';
import { programChoices } from '../generic/program-list.js';

export const N = 36, NAME = 16;
export const range = (n) => Array.from({ length: n }, (_, i) => i), clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
export const slotName = (n) => `${1 + (n >> 2)}${'ABCD'[n & 3]}`, num = (t) => { const v = parseFloat(String(t).replace(',', '.')); return Number.isFinite(v) ? v : null; };
const HEAD = [0xf0, 0x00, 0x01, 0x0c], nibbles = (d) => Array.from(d).flatMap((v) => [v >> 4, v & 15]), bytesOf = (a) => Uint8Array.from({ length: a.length >> 1 }, (_, i) => a[2 * i] << 4 | a[2 * i + 1]);
const equal = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]), flatBytes = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m)));
const IDENTITY = Uint8Array.from([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]);
/** {channel (0-15, 16 = all), family, version} of the answer to the universal question who is there. */
export const parseIdentity = (b) => (b?.length === 17 && b[1] === 0x7e && b[3] === 6 && b[4] === 2 && b[5] === 0 && b[6] === 1 && b[7] === 0x0c ? { channel: b[2] > 15 ? 16 : b[2], family: b[8], member: b[11], version: String.fromCharCode(...b.slice(12, 16)) } : null);

// ------------------------------------------------------------------ parameters: value <-> bytes <-> controller
// `cc(v, d)` gives the controller messages [[number, value], ...] of a value; a parameter without it goes out with the whole edit buffer.
const word = (d, o) => d[o] << 8 | d[o + 1], putWord = (d, o, v) => { d[o] = v >> 8; d[o + 1] = v & 255; };
export const tools = {
  /** 0-63, of which the controller sends the double. */
  half: (key, label, o, cc, group, section, help, more = {}) => ({ key, label, group, section, offset: o, min: 0, max: 63, cc: (v) => [[cc, v * 2]], help, ...more }),
  full: (key, label, o, cc, group, section, help, more = {}) => ({ key, label, group, section, offset: o, min: 0, max: 127, cc: (v) => [[cc, v]], help, ...more }),
  onoff: (key, label, o, cc, group, section, help, more = {}) => ({ key, label, group, section, offset: o, options: [[0, 'Off'], [1, 'On']], ...(cc === null ? {} : { cc: (v) => [[cc, v ? 127 : 0]] }), help, ...more }),
  /** A 16-bit value that the unit makes from the controller value by `f`; the control moves in these steps. */
  curve: (key, label, o, cc, f, from, group, section, help, more = {}) => {
    const T = range(128).map(f), near = (x) => { let b = from; for (let v = from; v < 128; v++) if (Math.abs(T[v] - x) < Math.abs(T[b] - x)) b = v; return b; };
    return { key, label, group, section, min: from, max: 127, get: (d) => near(word(d, o)), set: (d, v) => putWord(d, o, T[v]), cc: (v) => [[cc, v]], table: T, near, help, ...more };
  },
  /** The gate threshold: 0-96 dB below full level. */
  threshold: (o, group, section) => ({
    key: 'gateThr', label: 'Threshold', group, section, offset: o, min: 0, max: 96, cc: (v) => { for (let c = 127; c >= 0; c--) if ((127 - c) * 194 >> 8 >= v) return [[23, c]]; return [[23, 0]]; },
    format: (v) => (v ? `-${v} dB` : '0 dB'), parse: (t) => { const v = num(t); return v === null ? null : clampTo(Math.abs(v), 0, 96); }, help: 'Below this level the gate closes',
  }),
  /** Volume pedal and wah have the same places and controllers in every model. */
  pedals: (o, group, section, before = 'Before the amp', after = 'After the amp') => [
    tools.full('wah', 'Wah position', o, 4, group.wah, section, 'Where the wah pedal is. 0 is off'), tools.full('wahLow', 'Bottom', o + 1, 44, group.wah, section, 'The low end of the wah'), tools.full('wahHigh', 'Top', o + 2, 45, group.wah, section, 'The high end of the wah'),
    tools.full('vol', 'Volume pedal', o + 4, 7, group.vol, section, 'Where the volume pedal is'), tools.full('volMin', 'Minimum', o + 5, 46, group.vol, section, 'The level with the pedal at its lowest place'), tools.onoff('volPos', 'Position', o + 6, 47, group.vol, section, 'Before the amp the pedal changes the distortion too', { offset: undefined, get: (d) => +!!d[o + 6], set: (d, v) => { d[o + 6] = v; }, options: [[0, before], [1, after]] }),
  ],
};

/**
 * One editor. M: { id, unit, type (byte 5 of the SysEx), ver (the byte before the data), size, params, sections, layout, groupInfo, init(name), clean(d), toCommon(d), fromCommon(c, d, report, used),
 * family, note, setup, coverage, notes, demo(n, d) }.
 */
export function makePod(M) {
  const UNIT = M.unit, SIZE = M.size, AT = SIZE - NAME, ALL = N * SIZE, H = [...HEAD, M.type];
  const rawName = (d) => String.fromCharCode(...Array.from(d.slice(AT), (v) => (v < 32 || v > 126 ? 32 : v))).trimEnd(), nameOf = (d) => rawName(d).trim();
  const setName = (d, t) => { d.set(Array.from(String(t ?? '').padEnd(NAME).slice(0, NAME), (c) => { const v = c.charCodeAt(0); return v < 32 || v > 126 ? 32 : v; }), AT); return d; };
  const clean = (d0) => M.clean(Uint8Array.from(d0)), initProgram = (name = 'Init') => setName(M.init(), name);

  // ---------------------------------------------------------------- messages
  const editMessage = (d) => Uint8Array.from([...H, 1, 1, M.ver, ...nibbles(d), 0xf7]), oneMessage = (n, d) => Uint8Array.from([...H, 1, 0, n, M.ver, ...nibbles(d), 0xf7]);
  const askEdit = Uint8Array.from([...H, 0, 1, 0xf7]), askAll = Uint8Array.from([...H, 0, 2, 0xf7]), askOne = (n) => Uint8Array.from([...H, 0, 0, n, 0xf7]);
  const isOurs = (b) => b?.length > 6 && H.every((v, i) => b[i] === v) && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
  /** {what: edit, one, all, ask, broken, other; n, data, list}. "other" writes straight into the sound processor. */
  function parse(raw) {
    if (!isOurs(raw)) return null; const [op, kind] = raw.slice(5, 7), a = Array.from(raw.slice(7, -1)), broken = { what: 'broken' };
    const body = (x, n) => (x.length === 1 + 2 * n && x[0] === M.ver && x.every((v) => v < 16) ? bytesOf(x.slice(1)) : null);
    if (op === 0) return kind === 0 && a.length === 1 && a[0] < N ? { what: 'ask', n: a[0] } : kind === 1 && !a.length ? { what: 'ask', edit: true } : kind === 2 && !a.length ? { what: 'ask', all: true } : broken;
    if (op !== 1) return { what: 'other', op };
    if (kind === 0) { const data = body(a.slice(1), SIZE); return data && a[0] < N ? { what: 'one', n: a[0], data } : broken; }
    if (kind === 1) { const data = body(a, SIZE); return data ? { what: 'edit', data } : broken; }
    if (kind === 2) { const all = body(a, ALL); return all ? { what: 'all', list: range(N).map((i) => all.slice(i * SIZE, (i + 1) * SIZE)) } : broken; }
    return broken;
  }
  const refused = (raw) => { const m = parse(raw); return m?.what === 'broken' ? 'message(s) that are damaged' : m?.what === 'other' ? 'message(s) that write into the sound processor' : null; };

  // ---------------------------------------------------------------- what the editor knows of the unit, for one connection
  const unit = { target: 0, who: null, undo: [], dumpAt: -1e9, sentAt: 0, loadAt: 0, follow: null };
  let session; const watched = new WeakSet(), forget = () => { unit.who = null; unit.undo = []; };
  const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } return unit; };
  const NO_ANSWER = `No answer. Connect both MIDI cables, and leave the tuner of the ${UNIT}.`;
  async function ask(api, bytes, ok, timeout = 1200) {
    same(api.ctx); watch(api.g); for (let k = 0; k < 2; k++) { try { const r = await api.g.client.request(bytes, { match: (_m, raw) => !!ok(raw), timeout }); return ok(r.raw ?? r); } catch { /* once more */ } } throw new Error(NO_ANSWER);
  }
  /** Which unit it is, and its MIDI channel: the answer tells both. */
  async function ready(api) { same(api.ctx); if (!unit.who) unit.who = await ask(api, IDENTITY, parseIdentity); return unit.who; }
  const readEdit = async (api) => clean((await ask(api, askEdit, (raw) => { const m = parse(raw); return m?.what === 'edit' ? m : null; })).data);
  const readOne = async (api, n) => clean((await ask(api, askOne(n), (raw) => { const m = parse(raw); return m?.what === 'one' && m.n === n ? m : null; })).data);
  const readAll = async (api) => (await ask(api, askAll, (raw) => { const m = parse(raw); return m?.what === 'all' ? m : null; }, 6000)).list.map(clean);
  const chOf = (ctx) => { const c = same(ctx).who?.channel; return c >= 0 && c < 16 ? c : (ctx?.channel ?? 0) & 15; };
  const change = (ctx, n) => Uint8Array.from([0xc0 | chOf(ctx), n + 1]); // 0 is manual mode, 37 the tuner
  /** The unit tells of a change on its panel: a controller for a knob, a program change for a loaded program. The editor then reads the edit buffer; not after its own Play, which leaves the page as it is. */
  function watch(g) {
    if (!g?.transport?.on || watched.has(g)) return; watched.add(g); let timer = null;
    const follow = () => { clearTimeout(timer); timer = setTimeout(async () => { if (g.destroyed || !g.connected || g.job || !g.unitHolds?.has('program')) return; if (Date.now() - unit.sentAt < 500) { follow(); return; } try { g.setObjectData('program', await readEdit({ g, ctx: g.ctx }), { fromUnit: true }); } catch { /* the next change */ } }, 450); timer?.unref?.(); };
    unit.follow = follow;
    const off = g.transport.on('connection', forget), lost = g.transport.on('traffic', (e) => { const s = e?.data?.[0] & 0xf0; if (s === 0xc0 && e.dir !== 'in') unit.loadAt = Date.now(); else if (e?.dir === 'in' && (s === 0xb0 || (s === 0xc0 && Date.now() - unit.loadAt > 2000))) follow(); });
    g.on?.('destroyed', () => { clearTimeout(timer); if (unit.follow === follow) unit.follow = null; forget(); off?.(); lost?.(); });
  }

  // ---------------------------------------------------------------- live changes
  const forUnit = (ctx, d) => (M.forVersion ? M.forVersion(clean(d), same(ctx).who) : clean(d)), now = () => globalThis.performance?.now?.() ?? Date.now();
  const whole = (ctx, d) => { unit.dumpAt = now(); unit.sentAt = Date.now(); return Object.assign([editMessage(forUnit(ctx, d))], { sendKey: 'program:edit' }); };
  /** One value by its controller. For a moment after a whole send, everything goes whole: a controller that waits before it in the queue would be undone by it. */
  function live(p, d, ctx) {
    if (!p.cc || (!p.macro && now() - unit.dumpAt < 1500)) return whole(ctx, d);
    unit.sentAt = Date.now(); if (p.macro) unit.follow?.(); return p.cc(p.get ? p.get(d) : d[p.offset], d).map(([c, v]) => Uint8Array.from([0xb0 | chOf(ctx), c, v]));
  }
  const params = M.params.map(({ table: _t, near: _n, ...p }) => (p.macro ? { ...p, help: `${p.help}. The unit moves several settings with it; the editor reads them after it` } : p));

  // ---------------------------------------------------------------- translator
  function toCommon(d0) { const d = clean(d0); return { model: 1, kind: 'effect', name: nameOf(d), effects: M.toCommon(d), extra: { family: M.family, model: M.id, data: Array.from(d), match: hashBytes(d) } }; }
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra; if (x?.family === M.family && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Program (exact)'); return { data: clean(x.data), report: tidy(r) }; }
    const d = clean(base || initProgram()), used = new Set(), fx = c?.effects || {}; M.fromCommon(fx, d, r, (...k) => k.forEach((q) => used.add(q)));
    for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`Effect ${k}`); if (used.size) { if (c.name) setName(d, c.name); } else r.dropped.push('Nothing in the source sound that an amp modeller has: the program keeps its values');
    return { data: clean(d), report: tidy(r) };
  }

  // ---------------------------------------------------------------- storing, the backup, Put back
  const nameIn = (ctx, n) => ctx?.names?.program?.get?.(`0:${n}`) || '';
  function writes(msgs) { const w = new Map(); for (const m of msgs.map(parse)) { if (m?.what === 'one') w.set(m.n, clean(m.data)); if (m?.what === 'all') m.list.forEach((d, i) => w.set(i, clean(d))); } return w; }
  async function keep(g, name, msgs, notes) { if (!g.host?.library?.put) return; await g.host.library.put({ device: g.entry.id, name, bytes: flatBytes(msgs), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: ${notes}` }); g.emit?.('library'); }
  const readSome = async (api, list) => { if (list.length > 6) { const all = await readAll(api); return list.map((n) => [n, all[n]]); } const out = []; for (const n of list) out.push([n, await readOne(api, n)]); return out; };
  /** Before a write: read what it replaces, into the Branch Library and for "Put back". */
  async function beforeWrite(api, msgs) {
    const w = writes(msgs); if (!w.size) return true; await ready(api); const undo = (await readSome(api, [...w.keys()])).map(([n, d]) => oneMessage(n, d));
    await keep(api.g, `Before a store: ${w.size === 1 ? `program ${slotName([...w.keys()][0])}` : `${w.size} programs`}`, undo, 'what a store replaced. Send it to put it back.'); unit.undo.push(undo); if (unit.undo.length > 20) unit.undo.shift(); return true;
  }
  /** Read back what was stored; what is different is stored once more. */
  async function afterSend(api, msgs) {
    same(api.ctx); const w = writes(msgs), lost = [], unread = []; if (!w.size) return { lost, unread };
    try {
      for (const [n, d] of await readSome(api, [...w.keys()])) { if (equal(d, w.get(n))) continue; await api.g.client.send(oneMessage(n, w.get(n))); if (!equal(await readOne(api, n), w.get(n))) lost.push(`program ${slotName(n)}`); }
    } catch { unread.push(w.size === 1 ? `program ${slotName([...w.keys()][0])}` : 'the programs'); }
    return { lost, unread };
  }
  const putBack = {
    label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
    run: async (api) => {
      const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit? The unit then plays that program.', 'Put back'))) return false;
      for (const m of last) await api.g.client.send(m); unit.undo.splice(unit.undo.indexOf(last), 1); const back = await afterSend(api, last);
      if (back.lost.length || back.unread.length) { api.toast(`Not put back: ${[...back.lost, ...back.unread].join(', ')}.`, 'warn', 10000); return true; } api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
    },
  };
  /** OS 1.4 does nothing for a program change to the program that already plays, so changes since then go away with a send of the stored one. */
  async function play(api, n) {
    await ready(api); const d = await readOne(api, n); await api.g.client.send(change(api.ctx, n)); if (!equal(await readEdit(api), d)) await api.g.client.send(editMessage(d)); unit.target = n; return d;
  }

  // ---------------------------------------------------------------- the page
  const programObject = {
    key: 'program', page: 'Program', icon: '♫', label: 'Program', size: SIZE, init: () => initProgram(), params, cols: 4, namesFrom: ['program'], category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon,
    sendParam: (p, _v, d, ctx) => live(p, d, ctx), sections: M.sections, layout: M.layout, groupInfo: M.groupInfo,
    name: nameOf, setName, nameField: { length: NAME, get: rawName, set: setName, help: 'Up to 16 letters, digits and signs. The unit has no display for it; other editors show it', send: (d, ctx) => whole(ctx, d) },
    note: M.note, target: { label: 'Program', title: 'The program for Send as a file', options: (ctx) => programChoices(ctx, { object: 'program', count: N, label: slotName }), value: () => unit.target, set: (v) => { unit.target = Number(v); } },
    fetch: async (api) => { await ready(api); return readEdit(api); }, receive: (raw) => { const m = parse(raw); return m?.what === 'edit' ? clean(m.data) : null; },
    toSyx: (d) => oneMessage(unit.target, clean(d)), fromSyx: (msgs) => { const m = msgs.map(parse).find((q) => q?.what === 'one' || q?.what === 'edit' || q?.what === 'all'); return m ? clean(m.data || m.list[0]) : null; },
    sendAll: { label: 'Send', title: 'Send the whole program: heard, not stored', memory: false, build: (d, ctx) => [editMessage(forUnit(ctx, d))] },
    actions: [putBack],
    slots: {
      label: 'Programs', banks: [[0, 'Programs 1A-9D']], count: () => N, slotLabel: (_b, i) => slotName(i), name: nameOf, scanNote: () => 'It takes about 3 seconds. The sound does not change.',
      fetch: async (api, _b, i) => { await ready(api); unit.target = i; return readOne(api, i); }, scanBank: async (api, _b, onName) => { (await readAll(api)).forEach((d, i) => onName(i, nameOf(d))); },
      recall: (_b, i, ctx) => [change(ctx, i)], play: async (api, _b, i) => { await play(api, i); },
      store: (_b, i, _ctx, d) => { unit.target = i; return [oneMessage(i, clean(d))]; }, storeQuestion: (_b, i, ctx, d) => { const was = nameIn(ctx, i); return `Store "${nameOf(d)}" as program ${slotName(i)}? It replaces ${was ? `"${String(was).trim()}"` : 'that program'}. The unit then plays ${slotName(i)}.`; },
      stored: async (api, _b, i, d) => { const r = await afterSend(api, [oneMessage(i, clean(d))]); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
    },
  };

  // ---------------------------------------------------------------- simulator, files, the definition
  const demo = (n) => { const d = initProgram(`Demo ${slotName(n)}`); M.demo(n, d); return clean(d); };
  /** A unit for demo mode and the tests, by the rules the OS follows. */
  function simulate() {
    const st = { channel: 16, programs: range(N).map(demo), now: 0 }; st.edit = Uint8Array.from(st.programs[0]);
    const byCc = new Map(); for (const p of M.params) if (p.cc && !p.macro) for (const [c] of p.cc(p.max ?? p.options.at(-1)[0], st.edit)) byCc.set(c, [...(byCc.get(c) || []), p]);
    return {
      state: st,
      handle(b) {
        if (equal(Array.from(b), Array.from(IDENTITY))) return [Uint8Array.from([0xf0, 0x7e, st.channel > 15 ? 0x7f : st.channel, 6, 2, 0, 1, 0x0c, ...M.identity, 0xf7])];
        const s = b[0] & 0xf0; if (s < 0xf0 && st.channel < 16 && (b[0] & 15) !== st.channel) return [];
        if (s === 0xc0) { const n = b[1] - 1; if (n >= 0 && n < N && n !== st.now) { st.now = n; st.edit = Uint8Array.from(st.programs[n]); return [Uint8Array.from([0xc0, n + 1])]; } return []; }
        if (s === 0xb0) { for (const p of byCc.get(b[1]) || []) { if (p.dynamic?.(st.edit, {})?.hidden) continue; if (p.fromCc) p.fromCc(st.edit, b[1], b[2]); else { const vals = p.options ? p.options.map((o) => o[0]) : range((p.max ?? 127) + 1).slice(p.min ?? 0), v = vals.find((q) => p.cc(q, st.edit).some(([c, x]) => c === b[1] && x === b[2])); if (v !== undefined) { if (p.set) p.set(st.edit, v); else st.edit[p.offset] = v; } } } return []; }
        const m = b[0] === 0xf0 ? parse(b) : null; if (!m) return [];
        if (m.what === 'ask') return [m.edit ? editMessage(st.edit) : m.all ? Uint8Array.from([...H, 1, 2, M.ver, ...st.programs.flatMap((d) => nibbles(d)), 0xf7]) : oneMessage(m.n, st.programs[m.n])];
        if (m.what === 'edit') st.edit = m.data; if (m.what === 'one') { st.programs[m.n] = m.data; st.now = m.n; st.edit = Uint8Array.from(m.data); } if (m.what === 'all') { st.programs = m.list; st.now = 0; st.edit = Uint8Array.from(m.list[0]); } return [];
      },
    };
  }
  function libraryItems(msgs) {
    const one = (n, data0, key) => { const data = clean(data0); return { key, label: `Program ${slotName(n)}`, name: nameOf(data), object: 'program', data, msgs: [oneMessage(n, data)] }; };
    return msgs.flatMap((raw, i) => {
      const m = parse(raw); if (m?.what === 'one') return one(m.n, m.data, `p${m.n}-${i}`); if (m?.what === 'all') return m.list.map((d, n) => one(n, d, `p${n}-${i}`));
      if (m?.what === 'edit') { const data = clean(m.data); return { key: `e-${i}`, label: 'Edit buffer', name: nameOf(data), object: 'program', data, msgs: [editMessage(data)] }; } return { key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [Uint8Array.from(raw)] };
    });
  }
  function describe(raw) {
    const m = parse(raw); if (!m) return null;
    return { ask: `${UNIT} request: ${m.edit ? 'edit buffer' : m.all ? 'all programs' : `program ${slotName(m.n ?? 0)}`}`, edit: `${UNIT} edit buffer "${m.data ? nameOf(m.data) : ''}"`, one: `${UNIT} program ${slotName(m.n ?? 0)} "${m.data ? nameOf(m.data) : ''}"`, all: `${UNIT}: all ${N} programs`, broken: `${UNIT}: damaged message` }[m.what] || `${UNIT}: a write into the sound processor`;
  }
  const sendQuestion = (msgs) => { const w = writes(msgs), n = w.size; return n ? { title: 'Store', ok: 'Send', text: `This replaces ${n === N ? `all ${N} programs` : n === 1 ? `program ${slotName([...w.keys()][0])}` : `${n} programs`}.`, more: 'The editor reads what is replaced first and keeps it in the Branch Library.' } : null; };
  const completeDump = (g) => startTransfer(g, {
    title: 'Complete dump', text: `The ${N} programs. It takes about 3 seconds. The sound does not change.`, direction: 'read', exclusive: false, hold: false,
    run: async (io) => {
      const api = { g, ctx: g.ctx }; await ready(api); io.progress(0, 1, 'Programs'); const out = (await readAll(api)).map((d, n) => { g.setSlotName?.('program', 0, n, nameOf(d)); return oneMessage(n, d); });
      await keep(g, `Everything ${new Date().toLocaleString()}`, out, `the ${N} programs. Send it to put them back.`); const n = flatBytes(out).length; io.tally(n); io.progress(1, 1, 'Saved'); return n;
    },
    done: (t) => `${UNIT} read (${t}): the ${N} programs are in the Branch Library.`,
  });
  /** Values the unit does not have become ones it has: the OS does not check them and would read past its tables. */
  function rewriteOnSend(raw) {
    const m = parse(raw); if (m?.what === 'all') return m.list.map((d, n) => oneMessage(n, clean(d))); if (m?.what !== 'one' && m?.what !== 'edit') return null;
    const out = m.what === 'one' ? oneMessage(m.n, clean(m.data)) : editMessage(clean(m.data)); return equal(out, Uint8Array.from(raw)) ? null : [out];
  }
  /** Milliseconds the unit works after a message (measured with its OS). Its receive buffer holds 100 bytes. OS 1.4 loads its effects again for a switch. */
  const SLOW = [22, 25, 26, 27, 28, 36, 37, 50, 55, 71, 73];
  const gapAfter = (b) => { const s = b[0] & 0xf0; if (s === 0xc0) return 500; if (s === 0xb0) return M.type === 1 && unit.who?.member === 1 && SLOW.includes(b[1]) ? 200 : 8; const m = b[0] === 0xf0 ? parse(b) : null; return m?.what === 'one' ? 500 : m?.what === 'edit' ? 300 : 0; };
  const def = {
    ...(M.family === 'line6-pod' ? { deviceIds: compatibleIds(M.id) } : {}),
    unitSetup: [
      { name: 'MIDI cables', value: 'Both, IN and OUT', where: 'On the back', need: 'reading.', required: true, more: 'The unit does not answer while its tuner is on.' },
      { name: 'MIDI channel', value: 'Any', where: M.channelAt, need: 'live changes of single settings and loading programs.', more: 'The unit tells the editor its channel. When it hears all channels, the editor uses the channel of this page.' },
    ],
    coverage: M.coverage, sysex: { manufacturer: [0x00, 0x01, 0x0c], model: M.type }, deviceId: false, identity: false, keyboard: false, controllers: false, panic: false, minGap: 2, gapAfter, describe, recognise: isOurs, isOwn: isOurs, isRequest: (raw) => parse(raw)?.what === 'ask',
    completeDump, completeDumpTitle: `Read the ${N} programs and save them in the Branch Library`, skipOnSend: refused, rewriteOnSend, simulate, libraryItems, sendQuestion, beforeWrite, afterSend, objects: [programObject],
    midiNotes: [
      `SysEx F0 00 01 0C 0${M.type} <command> <kind> <data> F7. There is no channel and no checksum in it. Each data byte goes as two nibbles, the high one first.`,
      `Command 00 asks: 00 00 <program 00-23>, 00 01 the edit buffer, 00 02 all programs. Command 01 writes the same: 01 00 <program> 0${M.ver} <data>, 01 01 0${M.ver} <data>, 01 02 0${M.ver} <data>.`,
      'A write of a stored program also loads it. Commands 06, 07 and 08 write into the sound processor: the editor does not send them.',
      'Program change 0 is manual mode, 1 to 36 are the programs 1A to 9D, 37 is the tuner. The unit sends a program change and controllers when you use its panel.',
      ...M.notes,
    ],
  };
  return { def, unit, params: M.params, programObject, parse, clean, initProgram, nameOf, setName, editMessage, oneMessage, askEdit, askAll, askOne, isOurs, refused, ready, readEdit, readOne, readAll, play, watch, change, live, toCommon, fromCommon, libraryItems, describe, sendQuestion, beforeWrite, afterSend, putBack, gapAfter, rewriteOnSend, SIZE, AT };
}
