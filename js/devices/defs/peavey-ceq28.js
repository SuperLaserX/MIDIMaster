// Peavey CEQ 28 Autograph (OS 1.10), a graphic equalizer with 28 bands and an analyzer: the editor from its own OS; see docs/devices/peavey-ceq28.md.
//
// A program is 39 bytes: level, 28 bands (0-127, in 25 steps), switches, the number of an added program, a name of 8 characters.
// Controllers move what plays; SysEx reads and writes the 128 stored programs. The unit has no message that reads what plays.
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { startTransfer } from '../generic/dumpjob.js';
import { programChoices, programList } from '../generic/program-list.js';

export const UNIT = 'CEQ 28', N = 128, SIZE = 39, BANDS = 28, F = { level: 0, bands: 1, flags: 29, added: 30, name: 31 }, NAME = 8;
export const HZ = [32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000];
export const FLAG = { add: 1, wide: 2, sub: 8 }, CC = { level: 0, sub: 64, range: 65 }, STEPS = 24, ZERO = 12;
export const OP = { one: 1, ask: 2, all: 3, askAll: 4 };
const HEAD = [0xf0, 0x00, 0x00, 0x1b, 0x04], range = (n) => Array.from({ length: n }, (_, i) => i), chOf = (ctx) => (ctx?.channel ?? 0) & 15, three = (n) => String(n + 1).padStart(3, '0');

// ------------------------------------------------------------------ a program
/** The 25 steps of a fader and the byte the unit's own buttons give for each (the unit's table: 0-5 is step 0, 121-127 step 24). */
export const stepOf = (v) => Math.max(0, Math.min(STEPS, Math.round((v - 3) / 5))), byteOf = (s) => 3 + 5 * s;
export const isWide = (d) => !!(d[F.flags] & FLAG.wide), subOn = (d) => !!(d[F.flags] & FLAG.sub);
export const dbOf = (s, wide) => (s - ZERO) * (wide ? 1 : 0.5), dbText = (s, wide) => { const v = dbOf(s, wide); return v ? `${v > 0 ? '+' : ''}${wide ? v : v.toFixed(1)} dB` : '0 dB'; };
const hzText = (hz) => (hz < 1000 ? String(hz) : `${hz / 1000}k`);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(F.name, SIZE), (v) => (v < 32 || v > 126 ? 32 : v))).trimEnd();
export const setName = (d, t) => { d.set(Array.from(String(t).padEnd(NAME).slice(0, NAME), (c) => { const v = c.charCodeAt(0); return v < 32 || v > 126 ? 32 : v; }), F.name); return d; };
/** A flat program. */
export const initProgram = (name = 'Flat') => { const d = new Uint8Array(SIZE).fill(byteOf(ZERO), 0, F.flags); d[F.flags] = FLAG.wide; return setName(d, name); };
export const wellFormed = (d) => d?.length === SIZE && Array.prototype.every.call(d, (v) => v < 128);

// ------------------------------------------------------------------ messages
export const msg = (ch, op, data = []) => Uint8Array.from([...HEAD, ch & 15, op, ...data, 0xf7]);
export const nibbles = (d) => Array.from(d).flatMap((v) => [v >> 4, v & 15]), bytesOf = (a) => Uint8Array.from({ length: a.length >> 1 }, (_, i) => a[2 * i] << 4 | a[2 * i + 1]);
const sumOf = (a) => -a.reduce((n, v) => n + v, 0) & 127;
export const askOne = (ch, n) => msg(ch, OP.ask, [n]), askAll = (ch) => msg(ch, OP.askAll), oneMessage = (ch, n, d) => msg(ch, OP.one, [n, ...nibbles(d)]);
export const allMessage = (ch, list) => { const a = list.flatMap((d) => nibbles(d)); return msg(ch, OP.all, [...a, sumOf(a)]); };
export const isOurs = (b) => b?.length > 7 && HEAD.every((v, i) => b[i] === v) && b[b.length - 1] === 0xf7;
/** {ch, what: one, all, ask, askAll, broken, other; n, data or list} */
export function parse(raw) {
  if (!isOurs(raw)) return null; const ch = raw[5], op = raw[6], a = Array.from(raw.slice(7, -1)), fit = (n) => a.length === n && a.every((v) => v < 128), low = (x) => x.every((v) => v < 16);
  if (op === OP.askAll) return { ch, op, what: a.length ? 'broken' : 'askAll' }; if (op === OP.ask) return fit(1) ? { ch, op, what: 'ask', n: a[0] } : { ch, op, what: 'broken' };
  if (op === OP.one) { const d = fit(1 + 2 * SIZE) && low(a.slice(1)) ? bytesOf(a.slice(1)) : null; return wellFormed(d) ? { ch, op, what: 'one', n: a[0], data: d } : { ch, op, what: 'broken' }; }
  if (op === OP.all) {
    const x = a.slice(0, -1); if (!fit(2 * SIZE * N + 1) || !low(x) || sumOf(x) !== a.at(-1)) return { ch, op, what: 'broken' };
    const d = bytesOf(x), list = range(N).map((n) => d.slice(SIZE * n, SIZE * (n + 1))); return list.every(wellFormed) ? { ch, op, what: 'all', list } : { ch, op, what: 'broken' };
  }
  return { ch, op, what: 'other' };
}
/** Why a message from a file stays out. The other commands belong to the CEQ-28R remote control, factory calibration among them; the unit stores a damaged dump. */
const refused = (raw) => { const m = parse(raw); return m?.what === 'broken' ? 'message(s) that are damaged' : m?.what === 'other' ? 'message(s) for the remote control or the factory calibration' : null; };
const cc = (ch, n, v) => Uint8Array.from([0xb0 | ch, n, v]);
/** The controllers that give what plays these values: all but the added program and the name. The switches go first. */
export const playMessages = (ch, d) => [cc(ch, CC.range, isWide(d) ? 127 : 0), cc(ch, CC.sub, subOn(d) ? 127 : 0), ...range(1 + BANDS).map((i) => cc(ch, CC.level + i, d[i]))];
const loadMessage = (ch, n) => Uint8Array.from([0xc0 | ch, n]);

// ------------------------------------------------------------------ what the editor knows of the unit, for one connection
export const unit = { target: 0, programs: null, saved: false, undo: [] };
let session; const watched = new WeakSet(), forget = () => { unit.programs = null; unit.saved = false; unit.undo = []; };
const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } return unit; };
/** Take in what the unit sends and what goes out to it. */
export function seen(raw) { const m = parse(raw); if (m?.what === 'all') unit.programs = m.list; else if (m?.what === 'one' && unit.programs) unit.programs[m.n] = m.data; return m; }
function watch(g) {
  if (!g?.transport?.on || watched.has(g)) return; watched.add(g);
  const off = g.transport.on('connection', forget), lost = g.transport.on('traffic', (e) => {
    const b = e?.data; if (b?.[0] === 0xf0) seen(b);
    else if (e?.dir === 'in' && b?.[0] === (0xc0 | chOf(g.ctx))) { unit.target = b[1]; Promise.resolve(g.client.send(askOne(chOf(g.ctx), b[1]))).catch(() => {}); } // a program chosen on the panel: the page follows
  });
  g.on?.('destroyed', () => { forget(); off?.(); lost?.(); });
}
const NO_ANSWER = `No answer. On the ${UNIT}, check the MIDI channel. On the MIDI page SEND/RECEIVE, SYS EX must show Y.`;
async function ask(api, bytes, ok, timeout) {
  same(api.ctx); watch(api.g); let r; try { r = await api.g.client.request(bytes, { match: (_m, raw) => ok(parse(raw)), timeout }); } catch { throw new Error(NO_ANSWER); }
  return seen(r.raw ?? r);
}
export const readOne = async (api, n) => Uint8Array.from((await ask(api, askOne(chOf(api.ctx), n), (m) => m?.what === 'one' && m.n === n, 1500)).data);
/** All programs: about 4 seconds. */
export const readAll = async (api) => (await ask(api, askAll(chOf(api.ctx)), (m) => m?.what === 'all', 9000)).list;
/** Load program n on the unit and read it: then the page shows what plays. */
async function loadAndRead(api, n) { same(api.ctx); await api.g.client.send(loadMessage(chOf(api.ctx), n)); const d = await readOne(api, n); unit.target = n; return d; }

// ------------------------------------------------------------------ controls
const RANGES = [[0, '6 dB'], [1, '12 dB']], ON = [[0, 'Off'], [1, 'On']], flag = (bit) => ({ get: (d) => (d[F.flags] & bit ? 1 : 0), set: (d, v) => { d[F.flags] = v ? d[F.flags] | bit : d[F.flags] & ~bit; } });
const formats = [false, true].map((w) => (s) => dbText(s, w)), parses = [false, true].map((w) => (t) => { const v = parseFloat(String(t).replace(',', '.')); return Number.isFinite(v) ? Math.max(0, Math.min(STEPS, Math.round(v / (w ? 1 : 0.5)) + ZERO)) : null; });
const fader = (i, key, label, group, help) => ({ key, label, group, control: 'fader', min: 0, max: STEPS, get: (d) => stepOf(d[i]), set: (d, s) => { if (stepOf(d[i]) !== s) d[i] = byteOf(s); }, format: formats[1], parse: parses[1], help, index: i,
  dynamic: (d) => ({ format: formats[+isWide(d)], parse: parses[+isWide(d)], ...(i === 1 || i === 2 ? { readOnly: subOn(d) } : {}) }) });
const bandGroup = 'Bands', params = [
  ...HZ.map((hz, i) => fader(F.bands + i, `b${i}`, hzText(hz), bandGroup, `${hz < 1000 ? `${hz} Hz` : `${hz / 1000} kHz`}${i < 2 ? '. The unit sets this band itself while the subsonic filter is on' : ''}`)),
  fader(F.level, 'level', 'Level', 'Output', 'Level of the output'),
  { key: 'range', label: 'EQ range', group: 'Output', options: RANGES, ...flag(FLAG.wide), relayout: true, help: 'The range of the bands and the level: 12 dB in steps of 1 dB, or 6 dB in steps of 0.5 dB' },
  { key: 'sub', label: 'Subsonic filter', group: 'Output', options: ON, ...flag(FLAG.sub), relayout: true, help: 'Cuts what is below the lowest bands. The unit then sets 32 and 40 Hz itself' },
  { key: 'add', label: 'Add a program', group: 'Added program', options: ON, ...flag(FLAG.add), relayout: true, help: 'The unit adds the bands and the level of another stored program to this one' },
  { key: 'added', label: 'Program', group: 'Added program', offset: F.added, ...programList({ object: 'program', count: N, label: three }), help: 'The stored program whose bands are added' },
];
const added = params.at(-1), listed = added.dynamic; added.dynamic = (d, ctx) => ({ ...listed(d, ctx), hidden: !(d[F.flags] & FLAG.add) });
function sendParam(p, _v, d, ctx) {
  const ch = chOf(ctx); if (p.index !== undefined) return [cc(ch, CC.level + p.index, d[p.index])];
  return p.key === 'range' ? [cc(ch, CC.range, isWide(d) ? 127 : 0)] : p.key === 'sub' ? [cc(ch, CC.sub, subOn(d) ? 127 : 0)] : null;
}

// ------------------------------------------------------------------ translator
// The bands become effects.eq, as in the other graphic equalizers: bands [{hz, gain (dB), name}] and the level in dB. The exact program goes into extra.
const FAMILY = 'peavey-ceq28';
export function toCommon(d) {
  const w = isWide(d); return { model: 1, kind: 'effect', name: nameOf(d), effects: { eq: { type: '1/3 octave graphic EQ', bands: HZ.map((hz, i) => ({ hz, name: hzText(hz), gain: dbOf(stepOf(d[F.bands + i]), w) })), gain: dbOf(stepOf(d[F.level]), w), level: 1 } },
    extra: { family: FAMILY, model: FAMILY, data: Array.from(d), match: hashBytes(d) } };
}
export function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && wellFormed(x.data)) { r.mapped.push('Program (exact)'); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
  const d = Uint8Array.from(base || initProgram()), eq = c?.effects?.eq, src = (Array.isArray(eq?.bands) ? eq.bands : []).map((b) => ({ hz: b?.hz ?? b?.freq, gain: b?.gain })).filter((b) => b.hz > 0 && Number.isFinite(b.gain)).sort((a, b) => a.hz - b.hz);
  if (src.length) {
    const near = HZ.map((hz) => src.reduce((a, b) => (Math.abs(Math.log(b.hz / hz)) < Math.abs(Math.log(a.hz / hz)) ? b : a)).gain), level = Number.isFinite(eq.gain) ? eq.gain : 0, all = [level, ...near], wide = all.some((v) => Math.abs(v) > 6) || all.every((v) => Number.isInteger(v));
    d[F.flags] = wide ? FLAG.wide : 0; all.forEach((v, i) => { d[i] = byteOf(Math.max(0, Math.min(STEPS, Math.round(v / (wide ? 1 : 0.5)) + ZERO))); });
    r.approximated.push('Bands by frequency, each from the nearest band of the source'); if (all.some((v) => Math.abs(v) > 12)) r.dropped.push('More than 12 dB: set to 12 dB'); if (c.name) setName(d, c.name);
  } else r.dropped.push('No equalizer bands in the source sound: the program keeps its own');
  for (const k of Object.keys(c?.effects || {})) if (k !== 'eq') r.dropped.push(`Effect ${k}`);
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ storing, the backup, Put back
const nameIn = (ctx, n) => (unit.programs ? nameOf(unit.programs[n]) : ctx?.names?.program?.get?.(`0:${n}`)) || '';
const storeMessages = (n, ctx, d) => { if (!wellFormed(d)) throw new Error('This program has values the unit does not have.'); return [oneMessage(chOf(ctx), n, d), loadMessage(chOf(ctx), n)]; };
const storeText = (n, d, ctx) => { same(ctx); const was = nameIn(ctx, n); return `Store "${nameOf(d)}" as program ${three(n)}? It replaces ${was ? `"${was}"` : 'that program'}.`; };
/** All programs into the Branch Library: one message. */
async function saveAll(g, name) {
  const bytes = allMessage(chOf(g.ctx), unit.programs);
  if (g.host?.library?.put) { await g.host.library.put({ device: g.entry.id, name, bytes, kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: all ${N} programs. Send it to put everything back.` }); g.emit?.('library'); }
  unit.saved = true; return bytes.length;
}
/** Before a write: all programs once into the Branch Library, and what this write replaces for "Put back" (read again: the panel can store too). */
async function beforeWrite(api, msgs) {
  same(api.ctx); const list = msgs.map(parse), all = list.some((m) => m?.what === 'all'), some = [...new Set(list.filter((m) => m?.what === 'one').map((m) => m.n))]; if (!all && !some.length) return true;
  const fresh = !unit.saved || all || some.length > 40; if (fresh) await readAll(api); if (!unit.saved) await saveAll(api.g, 'Backup of all programs before a store');
  if (!all && !fresh) for (const n of some) await readOne(api, n);
  const ch = chOf(api.ctx); unit.undo.push(all ? [allMessage(ch, unit.programs)] : some.map((n) => oneMessage(ch, n, unit.programs[n]))); if (unit.undo.length > 20) unit.undo.shift(); return true;
}
const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
/** Read back what was stored; what is different is stored once more. */
async function afterSend(api, msgs) {
  same(api.ctx); const want = new Map(), lost = [], unread = []; for (const m of msgs.map(parse)) { if (m?.what === 'one') want.set(m.n, m.data); if (m?.what === 'all') m.list.forEach((d, n) => want.set(n, d)); } if (!want.size) return { lost, unread };
  const label = (n) => `program ${three(n)}`;
  try {
    const many = want.size > 40 ? await readAll(api) : null;
    for (const [n, d] of want) { if (equal(many ? many[n] : await readOne(api, n), d)) continue; await api.g.client.send(oneMessage(chOf(api.ctx), n, d)); if (!equal(await readOne(api, n), d)) lost.push(label(n)); }
  } catch { unread.push(want.size > 1 ? 'the programs' : label([...want.keys()][0])); }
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
const flat = {
  label: 'Flat', title: 'Set all bands and the level to 0 dB', run: async (api) => {
    const d = Uint8Array.from(api.data).fill(byteOf(ZERO), 0, F.flags); api.g.setObjectData('program', d, { edit: true, key: 'flat', sent: !!api.g.connected }); if (api.g.connected) api.send(playMessages(chOf(api.ctx), d)); return true;
  },
};

// ------------------------------------------------------------------ the page
/** What the unit's own faders and program buttons do comes in as controllers. */
function receive(raw, d, ctx) {
  const m = parse(raw); if (m) return m.what === 'one' && m.n === unit.target ? m.data : null; if (raw?.[0] !== (0xb0 | chOf(ctx)) || !d) return null;
  const out = Uint8Array.from(d), [, n, v] = raw; if (n <= BANDS) out[n] = v; else if (n === CC.sub || n === CC.range) out[F.flags] = v >= 64 ? out[F.flags] | (n === CC.sub ? FLAG.sub : FLAG.wide) : out[F.flags] & ~(n === CC.sub ? FLAG.sub : FLAG.wide); else return null;
  return out;
}
const programObject = {
  key: 'program', page: 'Equalizer', icon: '♫', label: 'Program', size: SIZE, init: () => initProgram(), params, fetchOnOpen: false, autoLoad: false, cols: 4, namesFrom: ['program'], generator: false,
  layout: [{ group: bandGroup, wide: true, rows: [{ label: '32-630 Hz', keys: range(14).map((i) => `b${i}`) }, { label: '800 Hz-16 kHz', keys: range(14).map((i) => `b${i + 14}`) }] }, { group: 'Output' }, { group: 'Added program' }],
  groupInfo: { [bandGroup]: { wide: true, eq: { range: 12, bands: HZ.map((hz, i) => ({ type: 'peak', freq: hz, gain: `b${i}`, q: 4.3, label: hzText(hz) })) } }, 'Added program': { note: 'Heard after Store.' } },
  name: nameOf, setName, nameField: { length: NAME, get: nameOf, set: setName, help: 'Up to 8 characters. The name goes to the unit with Store' },
  note: 'Faders move what plays. Store under Programs keeps it. The unit cannot send what plays: Get and Edit load a stored program on the unit and read it.',
  category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon, sendParam, receive,
  target: { label: 'Program', title: 'The program that Get loads and reads', options: (ctx) => programChoices(ctx, { object: 'program', count: N, label: three }), value: () => unit.target, set: (v) => { unit.target = Number(v); } },
  fetch: (api) => loadAndRead(api, unit.target),
  toSyx: (d, ctx) => oneMessage(chOf(ctx), unit.target, d), fromSyx: (msgs) => { const l = msgs.map(parse); return l.find((q) => q?.what === 'one')?.data || l.find((q) => q?.what === 'all')?.list[unit.target] || null; },
  sendAll: { label: 'Send', title: 'Send the bands, the level and the switches: heard at once, not stored', memory: false, build: (d, ctx) => playMessages(chOf(ctx), d) },
  actions: [flat, putBack],
  slots: {
    label: 'Programs', banks: [[0, `Programs 1-${N}`]], count: () => N, slotLabel: (_b, i) => three(i), name: nameOf,
    fetch: (api, _b, i) => loadAndRead(api, i), scanBank: async (api, _b, onName, stop) => { const l = await readAll(api); if (!stop?.()) l.forEach((d, i) => onName(i, nameOf(d))); },
    recall: (_b, i, ctx) => [loadMessage(chOf(ctx), i)], play: async (api, _b, i) => { same(api.ctx); watch(api.g); api.send([loadMessage(chOf(api.ctx), i)]); unit.target = i; },
    store: (_b, i, ctx, d) => { const out = storeMessages(i, ctx, d); unit.target = i; return out; }, storeQuestion: (_b, i, ctx, d) => storeText(i, d, ctx),
    stored: async (api, _b, i, d) => { const r = await afterSend(api, [oneMessage(chOf(api.ctx), i, d)]); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
  },
};

// ------------------------------------------------------------------ simulator, files, the definition
/** A unit for demo mode and the tests, by the rules the OS follows. */
export function simulate() {
  const st = { channel: 0, programs: range(N).map((n) => demo(n)), now: 0, analyzer: false }; st.edit = Uint8Array.from(st.programs[0]);
  return {
    state: st,
    handle(b) {
      if (b[0] === (0xc0 | st.channel)) { if (!st.analyzer) { st.now = b[1]; st.edit = Uint8Array.from(st.programs[b[1]]); } return []; }
      if (b[0] === (0xb0 | st.channel)) { const next = st.analyzer ? null : receive(b, st.edit, { channel: st.channel }); if (next) st.edit = next; return []; }
      const m = b[0] === 0xf0 ? parse(b) : null; if (!m || m.ch !== st.channel) return [];
      if (m.what === 'ask') return [oneMessage(st.channel, m.n, st.programs[m.n])]; if (m.what === 'askAll') return [allMessage(st.channel, st.programs)]; if (m.what === 'one') st.programs[m.n] = m.data; if (m.what === 'all') st.programs = m.list; return [];
    },
  };
}
function demo(n) { const d = initProgram(`Demo ${three(n)}`); range(BANDS).forEach((i) => { d[F.bands + i] = byteOf(ZERO + Math.round(((n % 9) - 1) * Math.cos((i * (1 + (n % 4))) / 9))); }); if (n % 5 === 3) d[F.flags] = 0; if (n % 7 === 6) { d[F.flags] |= FLAG.add; d[F.added] = n - 1; } return d; }
function libraryItems(msgs) {
  const items = [], add = (ch, n, data, key) => items.push({ key, label: `Program ${three(n)}`, name: nameOf(data), object: 'program', data, msgs: [oneMessage(ch, n, data)] });
  msgs.forEach((raw, i) => { const m = parse(raw); if (m?.what === 'one') add(m.ch, m.n, m.data, `p${m.n}-${i}`); else if (m?.what === 'all') m.list.forEach((d, n) => add(m.ch, n, d, `a${n}-${i}`)); else items.push({ key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [Uint8Array.from(raw)] }); });
  return items;
}
function describe(raw) {
  const m = parse(raw); if (!m) return null;
  return { askAll: `${UNIT} request: all programs`, ask: `${UNIT} request: program ${three(m.n)}`, all: `${UNIT}: all ${N} programs`, one: `${UNIT} program ${three(m.n)} "${m.data ? nameOf(m.data) : ''}"`, broken: `${UNIT}: damaged message` }[m.what] || `${UNIT} remote control message ${m.op.toString(16).toUpperCase().padStart(2, '0')}h`;
}
function sendQuestion(msgs) {
  const list = msgs.map(parse), some = new Set(list.filter((m) => m?.what === 'one').map((m) => m.n)), all = list.some((m) => m?.what === 'all'); if (!all && !some.size) return null;
  return { title: 'Store', ok: 'Send', text: `This replaces ${all ? `all ${N} programs` : some.size === 1 ? `program ${three([...some][0])}` : `${some.size} programs`}.`, more: 'The editor saves all programs first, once for each connection.' };
}
const completeDump = (g) => startTransfer(g, {
  title: 'Complete dump', text: 'All programs. It takes about 4 seconds.', direction: 'read', exclusive: false, hold: false,
  run: async (io) => { io.progress(0, 1, 'The unit sends its programs'); await readAll({ g, ctx: g.ctx }); if (io.signal.aborted) throw new Error('Stopped.'); const n = await saveAll(g, `All programs ${new Date().toLocaleString()}`); io.tally(n); unit.programs.forEach((d, i) => g.setSlotName?.('program', 0, i, nameOf(d))); io.progress(1, 1, 'Saved'); return n; },
  done: (t) => `${UNIT} read (${t}): the programs are in the Branch Library.`,
});
/** A file from a unit on another channel gets this one's. */
const rewriteOnSend = (raw, ctx) => { if (!isOurs(raw) || raw[5] === chOf(ctx)) return null; const m = Uint8Array.from(raw); m[5] = chOf(ctx); return [m]; };
export const def = {
  unitSetup: [
    { name: 'MIDI channel', value: 'The editor\'s MIDI channel', where: 'MIDI page, CHANNEL', need: 'everything: SysEx, program changes and controllers use it.', required: true, more: 'It is 1 when the unit is new.' },
    { name: 'Receive switches', value: 'RECV: PG CHG, CC CHG and SYS EX on Y', where: 'MIDI page, SEND/RECEIVE', need: 'reading, storing and moving faders.', required: true, more: 'They are on Y when the unit is new.' },
    { name: 'Page on the display', value: 'Not the analyzer (LEVEL, EQ, MIC)', where: 'Go to the Recall page', need: 'moving faders and loading programs.', required: true, when: 'Every time', more: 'On the analyzer page the unit ignores both. Reading and storing work on every page. In bypass everything works, but you do not hear it.' },
    { name: 'Controller numbers', value: 'EQ GAIN 000, SUBSONIC 064, EQ RANGE 065', where: 'MIDI page, CONT CNTRL and SWITCHES', need: 'moving faders and switches.', required: true, more: 'The unit has these numbers when it is new.' },
  ],
  coverage: `Edits the 28 bands, the level, the EQ range, the subsonic filter and the added program. Moves the faders live, and reads, stores and loads all ${N} programs. OS 1.10. The room and microphone curves and the MIDI settings are only on the panel. Checked with the unit's own OS in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x00, 0x00, 0x1b], model: 0x04 }, deviceId: false, identity: false, keyboard: false, minGap: 5, describe, recognise: isOurs, isOwn: isOurs, isRequest: (raw) => ['ask', 'askAll'].includes(parse(raw)?.what),
  completeDump, completeDumpTitle: 'Read all programs and save them in the Branch Library', skipOnSend: refused, rewriteOnSend, simulate, libraryItems, sendQuestion, beforeWrite, afterSend, objects: [programObject],
  midiNotes: [
    'SysEx F0 00 00 1B 04 <channel - 1> <command> <data> F7. Each data byte goes as two nibbles, the high one first.',
    'Command 02 asks for one program, 04 for all. The unit answers with 01 and 03, and takes the same two messages into its memory. 03 ends with a checksum.',
    'Controllers 0 to 28 move the level and the bands. 64 switches the subsonic filter, 65 the EQ range (12 dB from 64 up).',
    'The panel sends the same controllers and program changes, and the page follows them.',
    'Notes and pitch bend do nothing.',
  ],
};
export default def;
export const M = { def, toCommon, fromCommon, libraryItems, describe, sendQuestion, beforeWrite, afterSend, putBack, flat, refused, watch };
