// Simmons Portakit: its 12 sequences on the shared Pattern page (js/devices/generic/views/groove-pattern.js), and how they get into the unit.
//
// They lie one after the other in its memory, and program 1.6 damages them when one is replaced (simmons-portakit-format.js, Memory). So the
// editor reads all 12, empties those from the first changed one up, writes them again, and reads them back.
import * as F from './simmons-portakit-format.js';
import { PAD_NAMES, SEQ_PARAMS } from './simmons-portakit-params.js';
import { seqToCommon, seqFromCommon } from './simmons-portakit-translate.js';

const { Q } = F, NAME = 'Portakit', upTo = (n) => Array.from({ length: n }, (_x, i) => i), label = (i) => `Sequence ${String(i + 1).padStart(2, '0')}`;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
const states = new WeakMap();
/** x: the device module, or its ctx. seqs: number -> { read: as on the unit (null: not read), data: as edited }. */
export function stateOf(x) { const k = x.loadedKeys ?? x.loaded ?? x; if (!states.has(k)) states.set(k, { seqs: new Map(), place: null, shown: 0, at: 0 }); return states.get(k); }
const took = (st, i, d) => { st.seqs.set(i, { read: d, data: Uint8Array.from(d) }); st.at = Date.now(); };
const hold = (st, i, d) => st.seqs.set(i, { read: st.seqs.get(i)?.read ?? null, data: Uint8Array.from(d) });
const edited = (e) => !!e && !F.sameSeq(e.read, e.data), redraw = (g) => g.emit?.('groove-batch', { reload: true });
const show = (g, i) => { const st = stateOf(g), e = st.seqs.get(i); if (e && st.place === i) g.setObjectData?.('sequence', e.data); };

// ------------------------------------------------------------------ the unit
export async function readSeq(g, n) {
  const r = await g.client.request(Uint8Array.from(F.ask(F.T.data, n)), {
    collect: (_m, raw) => { const x = F.parse(raw); return !!x && x.n === n && (x.type === F.T.head || x.type === F.T.data); }, complete: (l) => F.collect(l.map((m) => m.raw)).seqs.has(n), timeout: 2500, quiet: 2500,
  });
  const d = F.collect(r.messages.map((m) => m.raw)).seqs.get(n); if (!d) throw new Error(`${label(n)} did not come whole. Read it again.`); return d;
}
async function readAll(g) { const out = []; try { for (const i of upTo(F.SEQS)) { g.setBusy?.(1, `Reading ${label(i)}`); out.push(await readSeq(g, i)); } } finally { g.setBusy?.(0); } return out; }
export const NOT_TAKEN = 'The Portakit did not take it. Open its SysEx page first: press SPECIAL, then the down key until it shows SysEx.';
/** Writes sequences (number -> bytes); the others stay. Resolves with the labels of those that did not arrive. */
export async function writeSeqs(g, next) {
  const clean = new Map([...next].map(([i, d]) => [i, F.cleanSeq(d)])), now = await readAll(g), plan = F.replacePlan(now, clean);
  if (!plan) throw new Error('The sequences in the Portakit overlap each other, so nothing was sent. Clear them on the unit first (SPECIAL, Clear).');
  const all = now.map((d, i) => clean.get(i) ?? d), used = new Set(plan.map((p) => F.parse(p.bytes).n));
  try {
    for (const [k, p] of plan.entries()) {
      g.setBusy?.(1, `Writing the sequences (${k + 1} of ${plan.length}). Do not switch the unit off`);
      const pause = p.bytes.length * 0.33 + p.wait; await g.client.send(Uint8Array.from(p.bytes), { gapAfter: pause });
      // the first message empties a place: did it?
      if (k === 0) { await wait(pause); if (!F.isVoid(await readSeq(g, F.parse(p.bytes).n))) throw Object.assign(new Error(NOT_TAKEN), { untouched: true }); }
    }
    await wait(300); const lost = [];
    for (const i of used) { g.setBusy?.(1, `Checking ${label(i)}`); const d = await readSeq(g, i); if (F.sameSeq(d, withEvents(all[i]))) took(stateOf(g), i, d); else lost.push(i); }
    for (const i of lost) hold(stateOf(g), i, all[i]);
    return lost.map(label);
  } catch (err) {
    // what was emptied stays in the editor, to be sent again
    if (!err.untouched) for (const i of used) stateOf(g).seqs.set(i, { read: null, data: Uint8Array.from(all[i]) });
    throw err;
  } finally { g.setBusy?.(0); redraw(g); }
}
/** As the unit then holds it. */
const withEvents = (d) => { const o = Uint8Array.from(d); o.set(F.tidySeq(d.subarray(0, F.HEAD))); return o; };

export function pending(api) {
  const st = stateOf(api.g);
  return [...st.seqs].filter(([, e]) => edited(e)).sort((a, b) => a[0] - b[0]).map(([i, e]) => ({
    key: `seq:${i}`, id: i, label: label(i), detail: e.read ? '' : 'not on the unit as shown', undo: () => { if (e.read) took(st, i, e.read); else st.seqs.delete(i); show(api.g, i); },
  }));
}
async function sendChanges(api) {
  const { g } = api, st = stateOf(g), list = pending(api); if (!list.length) return null;
  if (!(await api.confirm(`Store on the ${NAME}`, `${list.map((x) => x.label).join(', ')}. The unit must show its SysEx page. It keeps its sequences in one row, so the editor also writes the ones behind them again: do not switch it off meanwhile.`, 'Store'))) return null;
  const lost = await writeSeqs(g, new Map(list.map((x) => [x.id, st.seqs.get(x.id).data])));
  if (st.place !== null) show(g, st.place);
  if (!lost.length) { api.toast('Stored and read back.', 'good', 3000); return []; }
  return [`Not kept by the ${NAME}: ${lost.join(', ')}. The editor still has them: send again.`];
}

// ------------------------------------------------------------------ a sequence as the Pattern page shows it
const DRUMS = 9, PARTS = upTo(16).map((c) => ({ key: `c${c}`, label: `Channel ${c + 1}`, kind: c === DRUMS ? 'drum' : 'melodic', channel: c, ...(c === DRUMS ? { kit: 'pads' } : {}) }));
export function toModel(d) {
  const { events: raw } = F.decodeEvents(d), length = F.ticksOf(d), events = [], open = new Map();
  for (const { tick, bytes: [s, a, v] } of raw) {
    if (tick >= length) continue; const c = s & 15, part = `c${c}`, k = c * 128 + a, kind = s >> 4;
    if (kind === 9 && v) { const e = { part, tick, note: a, vel: v, gate: Math.max(1, length - tick) }; if (open.has(k)) { const o = open.get(k); o.gate = Math.max(1, tick - o.tick); } open.set(k, e); events.push(e); }
    else if (kind === 9 || kind === 8) { const e = open.get(k); if (e) { e.gate = Math.max(1, tick - e.tick); open.delete(k); } }
    else events.push({ part, tick, ...(kind === 0xb ? { ctl: a, value: v } : kind === 0xe ? { ctl: 'bend', value: a + 128 * v } : kind === 0xc ? { ctl: 'prog', value: a } : { ctl: 'press', value: a }) });
  }
  return { name: F.nameOf(d), ppq: F.PPQ, timeSig: [d[Q.num], d[Q.den]], tempo: d[Q.tempo] + 40, swing: 0.5, length, parts: PARTS.map((p) => ({ ...p })), events };
}
/** The pattern in the bytes of `base` (its name and what the page does not show stay). */
export function fromModel(p, base) {
  const d = F.tidySeq((base ?? F.initSeq()).subarray(0, F.HEAD)); if (p.tempo) d[Q.tempo] = clamp(p.tempo - 40, 0, 200);
  d[Q.bars] = clamp(p.length / F.barTicks(d), 1, 255); const end = F.ticksOf(d), out = [];
  for (const e of p.events) {
    const c = Number(String(e.part).slice(1)) & 15, tick = Math.round(e.tick), v = clamp(e.value ?? 0, 0, e.ctl === 'bend' ? 16383 : 127); if (tick < 0 || tick >= end) continue;
    if (e.ctl === undefined) { out.push({ tick, on: 1, bytes: [0x90 | c, e.note & 127, clamp(e.vel ?? 100, 1, 127)] }, { tick: Math.min(end - 1, tick + Math.max(1, Math.round(e.gate ?? 12))), on: 0, bytes: [0x80 | c, e.note & 127, 0] }); }
    else out.push({ tick, on: 0, bytes: e.ctl === 'bend' ? [0xe0 | c, v & 127, v >> 7] : e.ctl === 'prog' ? [0xc0 | c, v] : e.ctl === 'press' ? [0xd0 | c, v] : [0xb0 | c, e.ctl & 127, v] });
  }
  return F.encodeEvents(d, out.sort((a, b) => a.tick - b.tick || a.on - b.on));
}
const seqAt = (st, i) => st.seqs.get(i)?.data ?? F.initSeq();
let openG = null; // the names in the list: slotLabel gets no api, and one device is open at a time
const CONTROLS = [[1, 'Modulation'], [4, 'Hi-hat pedal'], [7, 'Volume'], [10, 'Pan'], [11, 'Expression'], [64, 'Sustain']], WORDS = { bend: 'Pitch bend', prog: 'Program change', press: 'Channel pressure' };
export const groove = {
  pages: ['pattern'], labels: { pattern: 'Sequence' }, ppq: F.PPQ, parts: PARTS, noteOctave: -2, kitsLocal: true,
  // the pads of the kit on the Kit page that play a note on channel 10
  kits: (_kit, api) => {
    const d = api?.g?.objectData?.kit ?? F.initKit(), map = [];
    for (const p of upTo(F.PADS)) { const note = d[F.at('note', p)]; if (d[F.at('channel', p)] === DRUMS && d[F.at('mode', p)] < 2 && !map.some((x) => x.note === note)) map.push({ note, sound: PAD_NAMES[p], label: PAD_NAMES[p] }); }
    return { key: 'pads', label: 'Pads', note: 'The pads of the kit on the Kit page that play channel 10.', map };
  },
  patterns: {
    label: 'Sequence', banks: [['S', 'Sequences']], count: F.SEQS, slotLabel: (_b, i) => { const n = openG ? F.nameOf(seqAt(stateOf(openG), i)) : ''; return `${String(i + 1).padStart(2, '0')}${n ? ` ${n}` : ''}`; },
    empty: () => toModel(F.initSeq()),
    autoRead: 'groove-read', autoKey: (_b, i) => i,
    open: ({ g }, _b, i) => { openG = g; const st = stateOf(g), e = st.seqs.get(i); st.shown = i; return e ? toModel(e.data) : null; },
    read: async ({ g }, _b, i) => { const st = stateOf(g), d = await readSeq(g, i); took(st, i, d); show(g, i); return toModel(d); },
    /** A sequence from elsewhere for one of the places: it waits there. */
    put: (g, i, d) => { hold(stateOf(g), i, d); show(g, i); redraw(g); },
    writable: () => true, itemKey: (_b, i) => `seq:${i}`,
    keep: ({ g }, _b, i, p) => { const st = stateOf(g); hold(st, i, fromModel(p, st.seqs.get(i)?.data)); show(g, i); },
    write: async (api, b, i, p) => { groove.patterns.keep(api, b, i, p); return (await sendChanges(api)) ?? []; },
    grids: [[96, '1/4'], [48, '1/8'], [32, '1/12'], [24, '1/16'], [16, '1/24'], [12, '1/32']], lengths: upTo(255).map((i) => [i + 1, `${i + 1} bar${i ? 's' : ''}`]), window: { bars: 4 }, limits: { grid: 1, velocity: [1, 127] },
    getTitle: () => 'Read this sequence again', note: () => 'A pad in Sequence mode plays it. Name and time signature: Sequence settings page.',
  },
  motion: { controls: (p, part) => { const used = [...new Set((p?.events ?? []).filter((e) => e.part === part?.key && typeof e.ctl === 'number').map((e) => e.ctl))].filter((c) => !CONTROLS.some(([n]) => n === c)); return [...CONTROLS, ...used.sort((a, b) => a - b).map((c) => [c, `CC ${c}`])].map(([key, text]) => ({ key, cc: key, label: text, min: 0, max: 127 })); } },
  ctlLabel: (k) => WORDS[k] ?? `CC ${k}`, ctlRange: (k) => ({ min: 0, max: k === 'bend' ? 16383 : 127 }),
  batch: {
    pending, send: sendChanges, sendLabel: 'Store changes', refreshLabel: 'Get all',
    refresh: async ({ g }) => { const st = stateOf(g), kept = [...st.seqs].filter(([, e]) => edited(e)); (await readAll(g)).forEach((d, i) => took(st, i, d)); for (const [i, e] of kept) hold(st, i, e.data); if (st.place !== null) show(g, st.place); redraw(g); },
    age: ({ g }) => { const st = stateOf(g); return st.at ? { text: `Last read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: `The ${NAME} does not say when a sequence changes on it: Get reads it again.` } : null; },
    empty: ({ g }) => (stateOf(g).at ? null : 'Not read yet. Get reads one sequence, Get all reads all 12.'), refreshTitle: 'Read all 12 sequences', note: 'Stores every change and reads it back.',
  },
};

// ------------------------------------------------------------------ the settings page
function follow(_p, _v, d, ctx) { const st = stateOf(ctx); if (st.place !== null) hold(st, st.place, d); return null; }
export const sequence = {
  key: 'sequence', page: 'Sequence settings', icon: '▤', label: 'Sequence', init: F.initSeq, params: SEQ_PARAMS, cols: 3, notLive: true, generator: false, name: F.nameOf, setName: F.setName,
  nameField: { length: 8, label: 'Sequence name', get: F.nameOf, set: F.setName, help: 'Up to 8 letters, digits and signs.', send: (d, ctx) => follow(null, null, d, ctx) },
  sendParam: follow, note: (ctx) => { const st = stateOf(ctx); return `${st.place === null ? 'Not read yet.' : `${label(st.place)}.`} Its notes are on the Sequence page, and changes go out with Store changes there. Fewer bars leave out the notes after the last one.`; },
  fetch: async ({ g }) => { const st = stateOf(g), i = st.shown, d = await readSeq(g, i); took(st, i, d); st.place = i; return d; },
  slots: {
    label: 'Sequences', banks: [[0, 'Sequences']], count: F.SEQS, slotLabel: (_b, i) => String(i + 1).padStart(2, '0'), name: F.nameOf, writable: () => false,
    fetch: async ({ g }, _b, i) => { const st = stateOf(g), d = await readSeq(g, i); took(st, i, d); st.place = i; return d; }, note: () => 'To store: Sequence page, Store changes.',
  },
  actions: [{ label: 'Put in a place', title: 'This sequence, with its notes, for one of the 12 places. It waits on the Sequence page', run: async (api) => {
    const st = stateOf(api.g), r = await api.form('Put in a place', [{ key: 'n', label: 'Sequence', type: 'select', value: String(st.place ?? st.shown), options: upTo(F.SEQS).map((i) => ({ value: String(i), label: label(i) })) }], 'Put', 'Then use Store changes on the Sequence page.');
    if (!r) return; const i = Number(r.n), d = Uint8Array.from(api.data); st.place = i; groove.patterns.put(api.g, i, d); api.toast?.(`${label(i)} waits on the Sequence page.`, 'good');
  } }],
  toSyx: (d) => F.seqMessages(0, F.cleanSeq(d)), fromSyx: (msgs) => [...F.collect(msgs).seqs.values()][0] ?? null, toCommon: seqToCommon, fromCommon: seqFromCommon,
};
