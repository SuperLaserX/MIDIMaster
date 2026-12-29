// ADA MP-1 (software 2.01), a MIDI guitar preamp with tubes: the editor from its own OS; see docs/devices/ada-mp1.md.
//
// A program is 11 values. SysEx reads and writes the edit buffer and the 128 programs; the MIDI map is only on the panel. While the chorus moves, the
// unit can lose bytes that it receives. So each edit waits for its answer, each store is read back, and where nothing helps the editor stops the
// chorus for a moment (`hold`).
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { partsDump } from '../generic/partsdump.js';
import { programChoices } from '../generic/program-list.js';

export const UNIT = 'MP-1', N = 128, SIZE = 11, EDIT = 0x7f, ALL_CHANNELS = 16;
export const F = { od1: 0, od2: 1, master: 2, bass: 3, mid: 4, treble: 5, presence: 6, loop: 7, depth: 8, rate: 9, voice: 10 };
const range = (n) => Array.from({ length: n }, (_, i) => i), chOf = (ctx) => (ctx?.channel ?? 0) & 15, clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
/** The highest value of each byte. The unit refuses a program with a value above it. */
export const MAX = Uint8Array.of(40, 40, 28, 12, 12, 12, 12, 1, 100, 100, 2);
/** The numbers on the display for each value, times 10. */
export const OD = [...range(11), ...range(20).map((i) => 12 + 2 * i), ...range(10).map((i) => 55 + 5 * i)], MASTER = [...range(11), ...range(18).map((i) => 15 + 5 * i)];
export const WIDE = [-16, -12, -9, -6, -4, -2, 0, 2, 4, 6, 9, 12, 16], NARROW = [-12, -10, -8, -6, -4, -2, 0, 2, 4, 6, 8, 10, 12];
export const VOICES = ['Solid State', 'Distortion Tube', 'Clean Tube'], SHORT = ['S.S.', 'Dist', 'Clean'];
const TONE = [['bass', 'Bass', WIDE, 100], ['mid', 'Mid', NARROW, 500], ['treble', 'Treble', WIDE, 3000], ['presence', 'Presence', NARROW, 6000]];

// ------------------------------------------------------------------ a program
/** A clean sound, flat, without chorus. */
export const initProgram = () => Uint8Array.of(20, 20, 16, 6, 6, 6, 6, 0, 0, 0, 2);
export const wellFormed = (d) => d?.length === SIZE && Array.prototype.every.call(d, (v, i) => v <= MAX[i]);
const tenth = (v) => (v / 10).toFixed(1);
/** The unit has no names: the voice and the three gains, as its display shows them. */
export const summary = (d) => `${SHORT[d[F.voice]]} ${tenth(OD[d[0]])} ${tenth(OD[d[1]])} ${tenth(MASTER[d[2]])}`;

// ------------------------------------------------------------------ messages
export const OP = { status: 3, part: 6, askPart: 7, askOne: 8, one: 9, askLibrary: 0x0a, library: 0x0b };
/** 0-3Fh is one byte, 40h-7Fh is 41h and the byte. */
export const coded = (a) => Array.from(a).flatMap((v) => (v < 0x40 ? [v] : [0x41, v]));
export function decoded(a) { const out = []; for (let i = 0; i < a.length; i++) { if (a[i] < 0x40) out.push(a[i]); else if (a[i] === 0x41 && a[i + 1] < 0x80) out.push(a[++i]); else return null; } return out; }
const sumOf = (a) => -a.reduce((n, v) => n + v, 0) & 127;
export const msg = (ch, op, data = []) => { const a = [0x0d, ch, op, ...data]; return Uint8Array.from([0xf0, ...a, sumOf(a), 0xf7]); };
export const askEdit = (ch) => msg(ch, OP.askPart, [EDIT, 0x7f, 0]), askOne = (ch, n) => msg(ch, OP.askOne, [1, ...coded([n])]);
/** In command 09 the values are single bytes. */
export const editMessage = (ch, d) => msg(ch, OP.one, [1, EDIT, ...d]), oneMessage = (ch, n, d) => msg(ch, OP.one, [1, ...coded([n]), ...d]);
export const partMessage = (ch, at, data) => msg(ch, OP.part, [EDIT, data.length, at, ...coded(data)]);
export const libraryMessage = (ch, list) => msg(ch, OP.library, [1, ...list.flatMap((d) => Array.from(d))]);
const askPart = (ch, at, count) => msg(ch, OP.askPart, [EDIT, count, at]), loadMessage = (ch, pc) => Uint8Array.of(0xc0 | ch, pc);
export const isOurs = (b) => b?.length > 5 && b[0] === 0xf0 && b[1] === 0x0d && b[2] <= ALL_CHANNELS && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
/** {ch, what: edit, one, part, values, library, ask, status, ack, broken, other; n (null: the edit buffer), at, data, list} */
export function parse(raw) {
  if (!isOurs(raw)) return null; const ch = raw[2], a = Array.from(raw.slice(3, -2)), broken = { ch, op: a[0], what: 'broken' }; if (raw.slice(1, -1).reduce((n, v) => n + v, 0) & 127) return broken;
  const answer = a[0] === 0 && a.length > 1; if (answer) a.shift(); const op = a.shift(), out = (what, more) => ({ ch, op, what, answer, ...more }), target = () => { const v = a.shift(); return v === EDIT ? null : v === 0x41 ? a.shift() : v; }, fits = (d, at = 0) => d.every((v, i) => v <= MAX[at + i]);
  if (op === OP.status) return out('status', { errors: answer ? a.at(-1) : null }); if (op === OP.askLibrary) return out('ask', { library: true }); if (op === OP.askOne && a.shift() === 1) return out('ask', { n: target() });
  if (op === OP.one) { const good = a.shift() === 1, n = target(), data = Uint8Array.from(a); return good && (n === null || n < N) && wellFormed(data) ? out(n === null ? 'edit' : 'one', { n, data }) : broken; }
  if (op === OP.library) { const good = a.shift() === 1, list = range(N).map((n) => Uint8Array.from(a.slice(SIZE * n, SIZE * (n + 1)))); return good && a.length === N * SIZE && list.every(wellFormed) ? out('library', { list }) : broken; }
  if (op === OP.part && answer) return out('ack', { good: a[0] === 0 });
  if (op === OP.part) { const n = target(), count = a.shift(), at = a.shift(), data = decoded(a); return data && count && data.length === count && at + count <= SIZE && fits(data, at) && (n === null || n < N) ? out('part', { n, at, data: Uint8Array.from(data) }) : broken; }
  if (op === OP.askPart) { const n = target(); if (!answer) return out('ask', { n, count: a[0], at: a[1] }); const count = a.shift(), d = decoded(a); if (d?.length !== count) return broken; const data = Uint8Array.from(d); return count === SIZE && wellFormed(data) ? out(n === null ? 'edit' : 'one', { n, data }) : out('values', { n, data }); }
  return out('other');
}
/** Why a message from a file stays out. */
const refused = (raw) => { const m = parse(raw); return m?.what === 'broken' ? 'message(s) that are damaged' : ['other', 'values', 'ack'].includes(m?.what) ? 'message(s) that restart or stop the unit, change its MIDI channel, or are only an answer' : null; };

// ------------------------------------------------------------------ what the editor knows of the unit, for one connection
export const unit = { target: 0, all: false, held: null, saved: false, undo: [], own: 0, due: null, wake: null, unsure: false, open: 0, mine: '', heard: false, asking: false, late: false, rate: null, working: null };
export const times = { answer: 250, quick: 160, value: 80, wake: 1200, edit: 450, tries: 120 };
let session; const watched = new WeakSet(), later = (f, ms) => { const t = setTimeout(f, ms); t.unref?.(); return t; };
const forget = () => { clearTimeout(unit.due); clearTimeout(unit.wake); Object.assign(unit, { all: false, held: null, saved: false, undo: [], own: 0, due: null, wake: null, unsure: false, open: 0, mine: '', heard: false, asking: false, late: false, rate: null }); };
const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } return unit; };
/** The channel in SysEx: with the unit on ALL it takes only 10h. */
export const sysCh = (ctx) => (unit.all ? ALL_CHANNELS : chOf(ctx));
const equal = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);
const whole = (d) => { const o = Uint8Array.from(d); if (unit.held !== null) o[F.rate] = unit.held; return o; };
async function once(g, bytes, ok, timeout) { try { const r = await g.client.request(bytes, { match: (_m, raw) => { const m = parse(raw); return !!m && ok(m); }, timeout }); return parse(r.raw ?? r); } catch { return null; } }
/** Stop the chorus of the edit buffer: then the unit takes every byte. It starts again by itself after the last request (`wakeLater`). was: its rate, where the editor knows it. */
async function hold(g, was = null) {
  if (unit.held !== null) return true;
  const tries = unit.heard ? times.tries : times.tries / 4; was ||= unit.rate || null; // off as the editor knows it: the unit can have another program
  for (let k = 0; k < tries && was === null; k++) { const ch = sysCh(g.ctx), m = await once(g, askPart(ch, F.rate, 1), (q) => q.what === 'values' && q.data.length === 1, times.value); if (m) was = m.data[0]; }
  if (!was) return was === 0; if (!(await setRate(g, 0, times.tries))) return false; unit.held = was; wakeLater(g); return true;
}
/** The chorus rate of the edit buffer, sent until the unit answers. */
async function setRate(g, v, tries = 8) {
  for (let k = 0; k < tries; k++) { const m = partMessage(sysCh(g.ctx), F.rate, [v]); unit.mine = m.join(); unit.quiet = true; const a = await once(g, m, (q) => q.what === 'ack', times.quick); unit.quiet = false; unit.mine = ''; if (a?.good) return true; unit.late = !a; } // refused: a byte was lost inside the message
  return false;
}
async function wake(g) { const r = unit.held; if (r === null || !g.connected) return; if (unit.asking) { wakeLater(g); return; } if (await setRate(g, r)) { if (unit.held === r) unit.held = null; } }
function wakeLater(g) { clearTimeout(unit.wake); if (unit.held !== null) unit.wake = later(() => { unit.working = wake(g).catch(() => {}); }, times.wake); }
const settled = () => { clearTimeout(unit.due); Object.assign(unit, { due: null, unsure: false, open: 0 }); };
const repairLater = (g) => later(() => { unit.working = repair(g).catch(() => {}); }, times.edit);
/** Some time after the last edit: an edit had no answer, or a whole program went out (it has none). Where the unit does not have the page, the chorus stops, the page goes until the unit has it, and the chorus starts. */
async function repair(g) {
  const page = () => { const d = g.objectData?.program; return d && wellFormed(d) ? Uint8Array.from(d) : null; }, read = () => once(g, askEdit(sysCh(g.ctx)), (q) => q.what === 'edit', times.answer); unit.due = null; if (!g.connected || !page()) return; if (unit.asking) { unit.due = repairLater(g); return; }
  if (unit.unsure) { const m = await read(); if (unit.due) return; if (m && equal(whole(m.data), page())) { settled(); return; } }
  if (!(await hold(g, page()[F.rate]))) return; clearTimeout(unit.wake);
  for (let k = 0; k < 6 && !unit.due; k++) {
    const d = page(), still = Uint8Array.from(d); still[F.rate] = 0; const m = editMessage(sysCh(g.ctx), still); unit.mine = m.join(); await g.client.send(m); unit.mine = ''; const got = await read();
    if (got && equal(got.data, still) && !unit.due) { unit.held = d[F.rate] || null; settled(); await wake(g); return; }
  }
  wakeLater(g); // an edit came in between: its own answer is awaited
}
/** A choice on the panel: the page is read. */
async function follow(g) { const read = () => once(g, askEdit(sysCh(g.ctx)), (m) => m.what === 'edit', times.answer); let m = await read(); if (!m && (await hold(g))) m = await read(); wakeLater(g); if (m) { const d = whole(m.data); unit.rate = d[F.rate]; g.setObjectData?.('program', d); } }
function watch(g) {
  if (!g?.transport?.on || watched.has(g)) return; watched.add(g);
  const off = g.transport.on('connection', forget), lost = g.transport.on('traffic', (e) => {
    const b = e?.data; if (!b) return;
    if (b[0] === 0xf0) {
      const m = parse(b), edit = m?.n === null && ['edit', 'part'].includes(m.what), ours = edit && Array.from(b).join() === unit.mine; if (e.dir === 'in') { unit.heard ||= !!m; if (m?.what === 'ack' && m.good && !unit.quiet && unit.open > 0 && !--unit.open && !unit.unsure) settled(); return; }
      if (edit && !ours && (m.what === 'edit' || (m.at <= F.rate && m.at + m.data.length > F.rate))) { unit.held = null; unit.rate = m.data[m.what === 'edit' ? F.rate : F.rate - m.at]; } // the page sets the chorus
      if (edit && !ours && !unit.loading) { // late: an answer to the editor's own message can still come and look like one to this
        clearTimeout(unit.due); if (m.what === 'part') unit.open++; if (m.what === 'edit' || unit.late) unit.unsure = true; unit.late = false; unit.due = repairLater(g);
      }
      return;
    }
    if ((b[0] & 0xf0) !== 0xc0) return; if (e.dir === 'out') { unit.own = Date.now(); unit.held = null; unit.rate = null; settled(); return; }
    unit.target = b[1]; const mine = Date.now() - unit.own < 1500; unit.own = 0; if (!mine) unit.rate = null; if (!mine) unit.working = follow(g).catch(() => {}); // the unit answers with the number of the program, and sends the same after a choice on the panel
  });
  g.on?.('destroyed', () => { forget(); off?.(); lost?.(); });
}
const NO_ANSWER = `No answer. On the ${UNIT}, check the MIDI channel, and that PROTECT is off.`;
/** Ask some times; then as a unit on ALL; then with the chorus stopped. */
async function ask(api, build, ok, rate) {
  const { g } = api; same(api.ctx); watch(g); clearTimeout(unit.wake); await unit.working; clearTimeout(unit.wake); unit.asking = true; let m = null; const go = () => once(g, build(sysCh(api.ctx)), ok, times.answer);
  for (let k = 0; k < 3 && !m; k++) m = await go(); if (!m && !unit.all) { unit.all = true; m = await go(); if (!m) { m = await go(); unit.all = !!m; } } if (!m && (await hold(g, rate))) for (let k = 0; k < 3 && !m; k++) m = await go();
  unit.asking = false; wakeLater(g); if (!m) throw new Error(NO_ANSWER); return m;
}
/** d: what should play, where the editor knows it. */
export const readEdit = async (api, d) => { const e = whole((await ask(api, askEdit, (m) => m.what === 'edit', d?.[F.rate])).data); unit.rate = e[F.rate]; return e; };
export const readOne = async (api, n) => Uint8Array.from((await ask(api, (ch) => askOne(ch, n), (m) => m.what === 'one' && m.n === n)).data);
/** Load program n on the unit. A program change goes through the unit's MIDI map, which SysEx cannot read: where another program came, the editor sends the right one as an edit. */
async function loadAndRead(api, n) {
  const { g } = api, want = await readOne(api, n); unit.loading = true;
  try { await g.client.send(loadMessage(chOf(api.ctx), n)); let d = await readEdit(api, want); for (let k = 0; k < 3 && !equal(d, want); k++) { if (k) await hold(g, want[F.rate]); await g.client.send(editMessage(sysCh(api.ctx), want)); d = await readEdit(api, want); } } finally { unit.loading = false; settled(); }
  unit.target = n; return want;
}

// ------------------------------------------------------------------ controls
const num = (t) => { const v = parseFloat(String(t).replace(',', '.')); return Number.isFinite(v) ? v : null; }, nearest = (table, x) => table.reduce((best, v, i) => (Math.abs(v - x) < Math.abs(table[best] - x) ? i : best), 0), from = (table, f = 1) => (t) => { const v = num(t); return v === null ? null : nearest(table, v * f); };
const dbText = (table) => (v) => `${table[v] > 0 ? '+' : ''}${table[v]} dB`, rateText = (v) => (v ? `${tenth(v)} Hz` : 'Off');
const G = { gain: 'Voicing and gain', tone: 'Tone', chorus: 'Chorus', loop: 'Effects loop' };
const knob = (key, label, group, help, more) => ({ key, label, group, offset: F[key], min: 0, max: MAX[F[key]], help, ...more }), gain = (key, label, table, help, more = {}) => knob(key, label, G.gain, help, { format: (v) => tenth(table[v]), parse: from(table, 10), ...more });
export const params = [
  { key: 'voice', label: 'Voicing', group: G.gain, offset: F.voice, options: VOICES.map((t, i) => [i, t]), relayout: true, help: 'The circuit. On the panel a new voicing sets Master Gain to 0; here Master Gain stays' },
  gain('od1', 'Overdrive 1', OD, 'Gain before the tubes: distortion with high harmonics'),
  gain('od2', 'Overdrive 2', OD, 'Gain between the tubes: a fuller distortion', { dynamic: (d) => (d[F.voice] === 0 ? { label: 'Compression', help: 'Overdrive 2 on the panel: in Solid State it sets the compression' } : {}) }),
  gain('master', 'Master Gain', MASTER, 'Level after the tubes, before the tone controls'),
  ...TONE.map(([key, label, table]) => knob(key, label, G.tone, `${label}: up to ${table.at(-1)} dB more or less`, { control: 'fader', format: dbText(table), parse: from(table) })),
  knob('depth', 'Depth', G.chorus, 'How deep it is. With the rate off: a fixed short delay', { format: (v) => `${v} %`, parse: (t) => { const v = num(t); return v === null ? null : clampTo(v, 0, 100); } }),
  knob('rate', 'Rate', G.chorus, 'How fast it moves', { format: rateText, parse: (t) => { const v = /off/i.test(t) ? 0 : num(t); return v === null ? null : clampTo(10 * v, 0, 100); } }),
  { key: 'loop', label: 'Loop', group: G.loop, offset: F.loop, options: [[0, 'Out'], [1, 'In']], help: 'The effects loop on the back of the unit' },
];
const sendParam = (p, _v, d, ctx) => [partMessage(sysCh(ctx), p.offset, [d[p.offset]])];

// ------------------------------------------------------------------ translator
// The voicing and the gains become effects.distortion, the tone effects.eq (the frequencies are not in the OS: common ones), the chorus effects.chorus and
// modulation. In Solid State Overdrive 2 is effects.compressor.
const FAMILY = 'ada-mp1';
export function toCommon(d) {
  const solid = d[F.voice] === 0, od1 = OD[d[0]] / 100, od2 = OD[d[1]] / 100, effects = { distortion: { type: VOICES[d[F.voice]], drive: solid ? od1 / 4 : (od1 + od2) / 2, level: MASTER[d[2]] / 100 }, eq: { type: 'Tone', bands: TONE.map(([key, name, table, hz]) => ({ hz, name, gain: table[d[F[key]]] })), level: 1 } };
  if (solid && d[1]) effects.compressor = { type: 'Compressor', threshold: 1 - od2, ratio: 4, level: 1 }; if (d[F.depth]) { effects.chorus = { type: 'CHORUS', depth: d[F.depth] / 100, rate: d[F.rate] / 100, level: 1 }; effects.modulation = { ...effects.chorus }; }
  return { model: 1, kind: 'effect', name: '', effects, extra: { family: FAMILY, model: FAMILY, data: Array.from(d), match: hashBytes(d) } };
}
const voiceFor = (type, drive) => { const i = VOICES.findIndex((v) => v.toLowerCase() === String(type || '').toLowerCase()); return i >= 0 ? i : /solid|acoustic|jazz/i.test(type) ? 0 : /clean/i.test(type) ? 2 : /dist|metal|high|hi |lead|fuzz|recti|gain/i.test(type) || drive > 0.6 ? 1 : 2; };
export function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && wellFormed(x.data)) { r.mapped.push('Program (exact)'); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
  const d = Uint8Array.from(base || initProgram()), fx = c?.effects || {}, on = (e) => e && (e.level ?? 1) > 0, u = (v, or) => clampTo(100 * (Number.isFinite(v) ? v : or), 0, 100), used = new Set(), done = (...k) => k.forEach((q) => used.add(q));
  if (on(fx.distortion)) { const e = fx.distortion, v = voiceFor(e.type, e.drive), g = nearest(OD, u(e.drive, 0.5)); d[F.voice] = v; d[0] = v ? g : nearest(OD, Math.min(100, 4 * u(e.drive, 0.1))); if (v) d[1] = g; if (Number.isFinite(e.level)) d[2] = nearest(MASTER, u(e.level, 0.5)); r.approximated.push('Distortion: the nearest voicing, its gain and level'); done('distortion'); }
  const src = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).map((b) => ({ hz: b?.hz ?? b?.freq, gain: b?.gain })).filter((b) => b.hz > 0 && Number.isFinite(b.gain));
  if (src.length) { for (const [key, , table, h] of TONE) { const near = src.reduce((a, b) => (Math.abs(Math.log(b.hz / h)) < Math.abs(Math.log(a.hz / h)) ? b : a)); d[F[key]] = nearest(table, near.gain); } r.approximated.push('Equalizer: the four tone controls from the nearest bands'); done('eq'); }
  const mod = fx.modulation, isChorus = /CHORUS/i.test(mod?.type || ''), ch = on(fx.chorus) ? fx.chorus : on(mod) && isChorus ? mod : null; if (ch) { d[F.depth] = u(ch.depth, 0.5); d[F.rate] = u(ch.rate, 0.1); r.approximated.push('Chorus: depth and rate'); done('chorus', ...(isChorus ? ['modulation'] : [])); }
  if (on(fx.compressor) && d[F.voice] === 0) { d[1] = nearest(OD, 100 - u(fx.compressor.threshold, 0.5)); r.approximated.push('Compressor: its amount'); done('compressor'); }
  for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`Effect ${k}`); if (!used.size) r.dropped.push('Nothing in the source sound that a guitar preamp has: the program keeps its values');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ storing, the backup, Put back
export const numberOf = (n) => String(n + 1);
/** Read all programs and put them into the Branch Library. */
async function saveAll(g, name) {
  const api = { g, ctx: g.ctx }, out = []; for (const n of range(N)) { const d = await readOne(api, n); out.push(...oneMessage(chOf(g.ctx), n, d)); g.setSlotName?.('program', 0, n, summary(d)); }
  const bytes = Uint8Array.from(out); if (g.host?.library?.put) { await g.host.library.put({ device: g.entry.id, name, bytes, kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: the ${N} programs. Send it to put everything back.` }); g.emit?.('library'); } unit.saved = true;
}
/** What these messages write into the memory: Map n -> data (null: a part of it). */
function writes(msgs) { const out = new Map(); for (const m of msgs.map(parse)) { if (m?.what === 'one') out.set(m.n, m.data); else if (m?.what === 'part' && m.n !== null) out.set(m.n, null); else if (m?.what === 'library') m.list.forEach((d, n) => out.set(n, d)); } return out; }
/** Before a write: everything once into the Branch Library, and what this write replaces for "Put back". */
async function beforeWrite(api, msgs) {
  same(api.ctx); watch(api.g); const w = writes(msgs); if (!w.size) return true; const undo = []; if (!unit.saved) { api.toast?.(`Saving the programs of the ${UNIT} first. It takes some seconds.`, 'info', 10000); await saveAll(api.g, 'Backup of all programs before a store'); }
  for (const n of w.keys()) undo.push(oneMessage(sysCh(api.ctx), n, await readOne(api, n))); unit.undo.push(undo); if (unit.undo.length > 20) unit.undo.shift(); return true;
}
/** Read back what was stored; what is different is stored again, the last time with the chorus stopped. */
async function afterSend(api, msgs) {
  same(api.ctx); const lost = [], unread = [];
  for (const [n, d] of writes(msgs)) { if (!d) continue; try { let good = equal(await readOne(api, n), d); for (let k = 0; k < 3 && !good; k++) { if (k) await hold(api.g); await api.g.client.send(oneMessage(sysCh(api.ctx), n, d)); good = equal(await readOne(api, n), d); } if (!good) lost.push(`program ${numberOf(n)}`); } catch { unread.push(`program ${numberOf(n)}`); break; } }
  return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
    for (const m of last) await api.g.client.send(m); unit.undo.splice(unit.undo.indexOf(last), 1); const back = await afterSend(api, last);
    if (back.lost.length || back.unread.length) { api.toast(`Not put back: ${[...back.lost, ...back.unread].join(', ')}.`, 'warn', 10000); return true; } api.toast('The last store is undone. Load the program again to hear it.', 'good'); api.g.emit?.('refresh'); return true;
  },
};

// ------------------------------------------------------------------ the page
const programObject = {
  key: 'program', page: 'Program', icon: '♫', label: 'Program', size: SIZE, init: () => initProgram(), params, cols: 4, category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon, sendParam, name: () => '',
  layout: Object.values(G).map((group) => ({ group, ...(group === G.tone ? { wide: true } : {}) })), note: 'Changes play at once and are not stored. Store keeps them in a program.',
  target: { label: 'Program', title: 'The program for Send as a file', options: (ctx) => programChoices(ctx, { object: 'program', count: N, label: numberOf }), value: () => unit.target, set: (v) => { unit.target = Number(v); } },
  fetch: (api) => readEdit(api), receive: (raw) => { const m = parse(raw); return m?.what === 'edit' ? whole(m.data) : null; },
  toSyx: (d, ctx) => oneMessage(chOf(ctx), unit.target, d), fromSyx: (msgs) => { const l = msgs.map(parse); return l.find((q) => q?.what === 'one' || q?.what === 'edit')?.data || l.find((q) => q?.what === 'library')?.list[unit.target] || null; },
  sendAll: { label: 'Send', title: 'Send the whole program: heard at once, not stored', memory: false, build: (d, ctx) => [editMessage(sysCh(ctx), d)] }, actions: [putBack],
  slots: {
    label: 'Programs', banks: [[0, `Programs 1-${N}`]], count: () => N, slotLabel: (_b, i) => numberOf(i), name: summary, scanNote: () => 'The unit has no names. The list shows the voicing, Overdrive 1 and 2, and Master Gain.',
    fetch: (api, _b, i) => loadAndRead(api, i), scanBank: async (api, _b, onName, stop) => { for (const n of range(N)) { if (stop?.()) return; onName(n, summary(await readOne(api, n))); } },
    recall: (_b, i, ctx) => [loadMessage(chOf(ctx), i)], play: async (api, _b, i) => { await loadAndRead(api, i); },
    store: (_b, i, ctx, d) => { if (!wellFormed(d)) throw new Error('This program has values the unit does not have.'); unit.target = i; return [oneMessage(sysCh(ctx), i, d)]; }, storeQuestion: (_b, i, ctx) => { const was = ctx?.names?.program?.get?.(`0:${i}`); return `Store this sound as program ${numberOf(i)}? It replaces ${was ? `"${was}"` : 'that program'}.`; },
    stored: async (api, _b, i, d) => { const r = await afterSend(api, [oneMessage(sysCh(api.ctx), i, d)]); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
  },
};

// ------------------------------------------------------------------ simulator, files, the definition
/** A unit for demo mode and the tests, by the rules the OS follows. `lose`: so many messages are lost while the chorus moves. */
export function simulate() {
  const st = { channel: 0, protect: false, lose: 0, errors: 0, programs: range(N).map(demo), map: range(N), now: 0 }; st.edit = Uint8Array.from(st.programs[0]); const back = (op, data) => { const a = [0x0d, st.channel, 0, op, ...data]; return Uint8Array.from([0xf0, ...a, sumOf(a), 0xf7]); };
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) { if (st.channel !== ALL_CHANNELS && (b[0] & 15) !== st.channel) return []; st.now = st.map[b[1]]; st.edit = Uint8Array.from(st.programs[st.now]); return st.channel === ALL_CHANNELS ? [] : [Uint8Array.of(0xc0 | st.channel, st.now)]; }
      const m = b[0] === 0xf0 && !st.protect && b[2] === st.channel ? parse(b) : null; if (!m) return []; if (st.lose > 0 && st.edit[F.rate]) { st.lose--; return []; }
      if (m.what === 'status') return [back(OP.status, [st.errors])]; if (m.what === 'edit') st.edit = Uint8Array.from(m.data); if (m.what === 'one') st.programs[m.n] = Uint8Array.from(m.data); if (m.what === 'library') st.programs = m.list.map((d) => Uint8Array.from(d));
      if (m.what === 'part') { (m.n === null ? st.edit : st.programs[m.n]).set(m.data, m.at); return [back(OP.part, [0])]; } if (m.what !== 'ask') return [];
      if (m.library) return [libraryMessage(st.channel, st.programs)]; const d = m.n === null ? st.edit : st.programs[m.n]; if (m.op === OP.askOne) return [m.n === null ? editMessage(st.channel, d) : oneMessage(st.channel, m.n, d)];
      const part = m.count === 0x7f ? d : d.slice(m.at, m.at + m.count); return [back(OP.askPart, [...(m.n === null ? [EDIT] : coded([m.n])), ...coded([part.length, ...part])])];
    },
  };
}
function demo(n) { const d = initProgram(); d[F.voice] = n % 3; d[0] = (n * 7) % 41; d[1] = (n * 5) % 41; d[2] = 12 + (n % 12); range(4).forEach((i) => { d[F.bass + i] = 6 + Math.round(3 * Math.cos(i * (1 + (n % 3)))); }); if (n % 4 === 1) d.set([30 + (n % 50), 3 + (n % 20)], F.depth); return d; }
function libraryItems(msgs) {
  const items = [], add = (ch, n, data, key) => items.push({ key, label: n === null ? 'Edit buffer' : `Program ${numberOf(n)}`, name: summary(data), object: 'program', data, msgs: [n === null ? editMessage(ch, data) : oneMessage(ch, n, data)] });
  msgs.forEach((raw, i) => { const m = parse(raw); if (m?.what === 'one' || m?.what === 'edit') add(m.ch, m.n, m.data, `p${m.n ?? 'e'}-${i}`); else if (m?.what === 'library') m.list.forEach((d, n) => add(m.ch, n, d, `a${n}-${i}`)); else items.push({ key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [Uint8Array.from(raw)] }); }); return items;
}
function describe(raw) {
  const m = parse(raw); if (!m) return null; const which = m.n === null || m.n === undefined ? 'edit buffer' : `program ${numberOf(m.n)}`;
  return { ask: `${UNIT} request: ${m.library ? 'all programs' : which}`, edit: `${UNIT} edit buffer`, one: `${UNIT} program ${numberOf(m.n)}`, part: `${UNIT}: a part of ${which}`, library: `${UNIT}: all ${N} programs`, status: `${UNIT} status`, values: `${UNIT}: values of the ${which}`, ack: `${UNIT}: ${m.good ? 'received' : 'not accepted'}`, broken: `${UNIT}: damaged message` }[m.what] || `${UNIT} message ${m.op.toString(16).toUpperCase().padStart(2, '0')}h`;
}
function sendQuestion(msgs) { const w = writes(msgs); if (!w.size) return null; return { title: 'Store', ok: 'Send', text: `This replaces ${w.size === N ? `all ${N} programs` : w.size === 1 ? `program ${numberOf([...w.keys()][0])}` : `${w.size} programs`}.`, more: 'The editor saves all programs first, once for each connection.' }; }
const dumpSpec = (g) => ({
  text: `The ${N} programs. It takes some seconds.`, name: 'All programs', what: 'the programs', whole: () => { unit.saved = true; }, notes: `${UNIT}: the ${N} programs. Send it to put everything back. The MIDI map of the unit is not in it: SysEx cannot read it.`,
  plan: () => range(N).map((n) => ({ label: `Program ${numberOf(n)}`, read: async () => { const d = await readOne({ g, ctx: g.ctx }, n); g.setSlotName?.('program', 0, n, summary(d)); return oneMessage(chOf(g.ctx), n, d); } })),
});
const completeDump = (g) => partsDump(g, dumpSpec(g)), missingParts = (g, entry) => partsDump(g, dumpSpec(g), entry);
/** A file from a unit on another channel gets this one's. The message with all programs goes as single ones: the unit writes it into its memory while it arrives, so a lost byte would move all that follows. */
function rewriteOnSend(raw, ctx) { const m = parse(raw), ch = sysCh(ctx); if (!m) return null; if (m.what === 'library') return m.list.map((d, n) => oneMessage(ch, n, d)); return m.ch === ch ? null : [msg(ch, raw[3], Array.from(raw.slice(4, -2)))]; }
/** The time the unit works on a message (measured with its OS). */
const gapAfter = (b) => { if ((b[0] & 0xf0) === 0xc0) return 130; if (b[0] !== 0xf0 || b[1] !== 0x0d) return 0; const m = parse(b); return m?.n === null && m.what === 'part' ? 100 : m?.what === 'edit' && !m.answer ? 130 : ['one', 'part'].includes(m?.what) ? 15 : 0; };
export const def = {
  unitSetup: [
    { name: 'PROTECT (memory protect)', value: 'Off', where: 'Press STORE, then hold BANK and press 8', need: 'all SysEx: reading, live changes and storing.', required: true, more: 'The display then runs PROTECT OFF or PROTECT ON. A new unit has it on. BANK with 8, without STORE, only shows it.' },
    { name: 'MIDI channel', value: 'The channel selected here', where: 'MIDI CHNL, the up and down buttons, MIDI CHNL again', need: 'everything.', required: true, more: 'With ALL the editor works too, but it does not see the programs that you choose on the unit.' },
  ],
  coverage: `Edits every setting of a program live: voicing, Overdrive 1 and 2, Master Gain, tone, chorus and effects loop. Reads, stores and loads all ${N} programs. Software 2.01. The unit has no names for programs. The MIDI map is only on the panel. Checked with the unit's own OS in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x0d] }, deviceId: false, identity: false, keyboard: false, minGap: 4, gapAfter, describe, recognise: isOurs, isOwn: isOurs, isRequest: (raw) => ['ask', 'status'].includes(parse(raw)?.what) && !parse(raw).answer,
  missingParts, completeDump, completeDumpTitle: 'Read all programs and save them in the Branch Library', skipOnSend: refused, rewriteOnSend, simulate, libraryItems, sendQuestion, beforeWrite, afterSend, objects: [programObject],
  midiNotes: [
    'SysEx F0 0D <channel - 1> <command> <data> <checksum> F7. The sum of all bytes after F0 is 0 (7 bits). On ALL the channel is 10h.',
    'Command 07 reads and 06 changes some values, 08 reads and 09 writes a program. Program 7F is the edit buffer.',
    'A program change goes through the MIDI map of the unit. The unit answers with the number of the program, but not on ALL.',
    'While the chorus moves, the unit can lose bytes that it receives. The editor sends such messages again.',
    'Notes and controllers do nothing.',
  ],
};
export default def;
export const M = { def, programObject, refused, watch, hold, repair, loadAndRead, putBack, beforeWrite, afterSend, gapAfter };
