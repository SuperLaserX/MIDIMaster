// Roland E-660 digital parametric equalizer (1988): from its owner's manual alone, MIDI implementation 1.00, p. 48-51 (fromDocs, docs/devices/roland-e660.md).
// Model 24H, DT1 only: the unit takes settings and memories, answers no request and sends its 99 memories (or the program change table) when its panel
// says so. Addresses of two bytes: 00 nn what plays, a block at a time, 01-63 00 the memories, 64 00 the names (8 bytes each), 6A 18 the table.
// A memory here: the 78 bytes of the unit (eight bands of eight bytes, delays, mode), then the eight letters of its name as the unit counts them.
import { emptyReport } from '../../core/mainlib/common.js';
import { programList } from '../generic/program-list.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';

const N = 'E-660', MODEL = 0x24, SIZE = 86, BODY = 78, COUNT = 99, FAMILY = 'roland-e660', range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
const PRE = 64, POST = 68, MODE = 76, SIDE = 77, NAME = 78, NAME_AT = 0x64 << 7, TABLE_AT = (0x6a << 7) | 0x18;
const CHARS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!"#$%&\'*+-./:;=?';
/** The bands in the order of the memory: channel, place, number in the 8-band modes, lowest and highest frequency, first frequency with 4 and with 8 bands. */
const PLACES = [['Low', 30, 960, 100], ['Mid low', 200, 6400, 500], ['Mid high', 500, 16000, 2000], ['High', 800, 20000, 10000]], NUMBER = [1, 3, 6, 8, 2, 4, 5, 7], FIRST8 = [50, 100, 200, 500, 1000, 2000, 5000, 10000];
const BANDS = range(8, (b) => ({ at: 8 * b, ch: b >> 2, place: PLACES[b & 3][0], lo: PLACES[b & 3][1], hi: PLACES[b & 3][2], hz4: PLACES[b & 3][3], n: NUMBER[b], hz8: FIRST8[NUMBER[b] - 1], shelf: !(b & 3) || (b & 3) === 3 }));

// ------------------------------------------------------------------ messages
const sum = (l) => (128 - (l.reduce((a, b) => a + b, 0) & 127)) & 127, channel = (ctx) => (ctx?.channel ?? 0) & 15;
const say = (ctx, at, bytes) => { const body = [at >> 7, at & 127, ...Array.from(bytes, (x) => x & 127)]; return [0xf0, 0x41, channel(ctx), MODEL, 0x12, ...body, sum(body), 0xf7]; };
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL && raw[2] < 16;
const parse = (raw) => { if (!isOwn(raw) || raw[4] !== 0x12 || raw.length < 10 || raw.at(-1) !== 0xf7) return null; const b = Array.from(raw.slice(5, -1)); return b.reduce((x, y) => x + y, 0) & 127 ? null : { at: (b[0] << 7) | b[1], data: Uint8Array.from(b.slice(2, -1)) }; };
/** The blocks of what plays: address, bytes, place in a memory. Any other length is ignored by the unit. */
const LIVE = [...BANDS.map((b) => [b.at, 8, b.at]), [0x40, 4, PRE], [0x44, 4, POST], [0x48, 4, POST + 4], [0x56, 1, MODE], [0x57, 1, SIDE]];
const blockMsg = (d, ctx, at) => { const [a, n, o] = LIVE.find(([, size, off]) => at >= off && at < off + size); return say(ctx, a, d.slice(o, o + n)); };
const play = (d, ctx) => LIVE.map(([, , o]) => blockMsg(safe(d), ctx, o));
const memoryMsgs = (i, d, ctx) => { const s = safe(d); return [say(ctx, (i + 1) << 7, s.slice(0, BODY)), say(ctx, NAME_AT + 8 * i, s.slice(NAME))]; };
/** What a message holds: {kind: 'memory' | 'name', slot} | {kind: 'table', half} | {kind: 'live'}; null: nothing the unit knows. */
function whatIs(m) {
  if (!m) return null; const { at, data: { length: n } } = m;
  if (at >= 128 && at <= COUNT << 7 && !(at & 127) && n === BODY) return { kind: 'memory', slot: (at >> 7) - 1 };
  if (at >= NAME_AT && at < NAME_AT + 8 * COUNT && !((at - NAME_AT) & 7) && n === 8) return { kind: 'name', slot: (at - NAME_AT) >> 3 };
  if ((at === TABLE_AT || at === TABLE_AT + 64) && n === 64) return { kind: 'table', half: at === TABLE_AT ? 0 : 1 };
  return LIVE.some(([a, size]) => a === at && size === n) ? { kind: 'live' } : INPUT_BLOCKS.some(([a, size]) => a === at && size === n) ? { kind: 'input' } : null;
}

// ------------------------------------------------------------------ values
const two = (o) => ({ size: 2, bytes: 2, get: (d) => (d[o] << 7) | d[o + 1], set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; } });
const Q = { min: 30, max: 990, default: 200, format: (v) => (v / 100).toFixed(2), parse: (t) => Math.round(100 * Number.parseFloat(t)) };
const hertz = (d, o) => (d[o] << 14) | (d[o + 1] << 7) | d[o + 2], putHertz = (d, o, v) => { d[o] = v >> 14; d[o + 1] = (v >> 7) & 127; d[o + 2] = v & 127; };
const levelOf = (d, b) => (d[b.at + 5] ? -1 : 1) * d[b.at + 6] || 0, putLevel = (d, b, v) => { d[b.at + 5] = v < 0 ? 1 : 0; d[b.at + 6] = Math.abs(v); };
const mode = (d) => d[MODE] & 3, eight = (d) => !!(d[MODE] & 1), linked = (d) => !(d[MODE] & 8);
/** The channels whose settings count in the 4-band modes. */
const counts = (d, ch) => !linked(d) || (d[SIDE] & 1) === ch;
const SETS = [
  { key: 's', on: (d, b) => mode(d) === 0 && counts(d, b.ch), group: (b) => `Channel ${'AB'[b.ch]}`, label: (b) => b.place, shelf: (b) => b.shelf },
  { key: 'p', on: (d, b) => mode(d) === 2 && counts(d, b.ch), group: (b) => `Channel ${'AB'[b.ch]}: band filters`, label: (b) => b.place, shelf: () => false },
  { key: 'e', on: (d) => eight(d), group: () => 'Eight bands', label: (b) => `Band ${b.n}`, shelf: (b) => b.n === 1 || b.n === 8 },
];
const params = [
  { key: 'mode', label: 'Equalizer', group: 'Mode', offset: MODE, shift: 0, bits: 2, options: [[0, '4 bands, serial'], [2, '4 bands, parallel'], [1, '8 bands on channel A'], [3, '8 bands on channel B']], control: 'list', relayout: true, help: 'With 8 bands the other channel passes with its pre delay only.' },
  { key: 'link', label: 'Channels', group: 'Mode', offset: MODE, shift: 3, bits: 1, default: 1, options: [[1, 'A and B on their own'], [0, 'A and B the same']], control: 'list', relayout: true, dynamic: (d) => (eight(d) ? { hidden: true } : {}) },
  { key: 'side', label: 'Settings of', group: 'Mode', offset: SIDE, options: [[0, 'Channel A'], [1, 'Channel B']], control: 'list', relayout: true, help: 'The channel whose settings both use.', dynamic: (d) => (eight(d) || !linked(d) ? { hidden: true } : {}) },
];
for (const s of SETS) for (const b of [...BANDS].sort((x, y) => (s.key === 'e' ? x.n - y.n : 0))) {
  const all = { group: s.group(b) }, key = `${s.key}${b.at >> 3}`, name = s.label(b), shown = (d, x = {}) => (s.on(d, b) ? x : { hidden: true }), shelved = (d) => s.shelf(b) && d[b.at + 7] === 1;
  if (s.shelf(b)) params.push({ ...all, key: `${key}t`, label: `${name} type`, offset: b.at + 7, options: [[0, 'Peaking'], [1, 'Shelving']], relayout: true, lineStart: true, dynamic: (d) => shown(d) });
  params.push({ ...all, key: `${key}f`, label: `${name} frequency`, offset: b.at + 2, size: 3, bytes: 3, min: b.lo, max: b.hi, default: s.key === 'e' ? b.hz8 : b.hz4, get: (d) => hertz(d, b.at + 2), set: (d, v) => putHertz(d, b.at + 2, v), format: (v) => `${v} Hz`, ...(s.shelf(b) ? {} : { lineStart: true }), dynamic: (d) => shown(d) },
    { ...all, key: `${key}l`, label: `${name} level`, offset: b.at + 5, size: 2, bytes: 2, min: -120, max: 120, default: 0, get: (d) => levelOf(d, b), set: (d, v) => putLevel(d, b, v), format: (v) => `${v > 0 ? '+' : ''}${(v / 10).toFixed(1)} dB`, parse: (t) => Math.round(10 * Number.parseFloat(t)), dynamic: (d) => shown(d) },
    { ...all, key: `${key}q`, label: `${name} Q`, offset: b.at, ...two(b.at), ...Q, dynamic: (d) => (shelved(d) ? { hidden: true } : shown(d)) });
  if (s.key === 'p') params.push({ ...all, key: `${key}d`, label: `${name} delay`, offset: POST + (b.at >> 3), min: 0, max: 99, format: (v) => `${v} ms`, help: 'Post delay of this band.', dynamic: (d) => shown(d) });
}
for (const ch of [0, 1]) params.push({ key: `pre${ch}`, label: `Pre delay ${'AB'[ch]}`, group: 'Delay', offset: PRE + 2 * ch, ...two(PRE + 2 * ch), min: 0, max: 500, default: 0, format: (v) => `${v} ms`, help: 'Delays the whole channel.' });
for (const p of params) { p.default ??= 0; p.send = (_v, ctx, d) => blockMsg(d, ctx, p.offset); }

const letters = (text) => range(8, (i) => Math.max(0, CHARS.indexOf((text[i] ?? ' ').toUpperCase()))), nameOf = (d) => Array.from(d.slice(NAME, SIZE), (c) => CHARS[c] ?? ' ').join('').trimEnd(), setName = (d, text) => { d.set(letters(String(text ?? '')), NAME); return d; };
function safe(data) {
  const d = new Uint8Array(SIZE); d.set(Uint8Array.from(data).slice(0, SIZE)); const lim = (v, a, b, x) => (v < a || v > b ? x : v);
  for (const b of BANDS) { const o = b.at, q = lim(two(o).get(d), 30, 990, 200); two(o).set(d, q); putHertz(d, o + 2, lim(hertz(d, o + 2), b.lo, b.hi, b.hz4)); d[o + 5] &= 1; d[o + 6] = Math.min(120, d[o + 6]); d[o + 7] = b.shelf ? d[o + 7] & 1 : 0; }
  for (const o of [PRE, PRE + 2]) two(o).set(d, Math.min(500, two(o).get(d))); for (let i = 0; i < 8; i++) { d[POST + i] = Math.min(99, d[POST + i]); d[NAME + i] = d[NAME + i] < CHARS.length ? d[NAME + i] : 0; }
  d[MODE] &= 11; d[SIDE] &= 1; return d;
}
const init = () => { const d = new Uint8Array(SIZE); d[MODE] = 8; for (const b of BANDS) { two(b.at).set(d, 200); putHertz(d, b.at + 2, b.hz4); } return d; };
/** The curve of a card: shelves and peaks. The parallel band filters have none. */
const curve = (ps, d) => { const f = ps.filter((p) => /^[se]\df$/.test(p.key)); return f.length ? { range: 12, bands: f.map((p) => { const b = BANDS[p.key[1]], k = p.key.slice(0, 2), shelf = d[b.at + 7] === 1 && SETS.find((s) => s.key === k[0]).shelf(b); return { type: !shelf ? 'peak' : b.place === 'Low' ? 'lowshelf' : 'highshelf', freq: p.key, gain: `${k}l`, ...(shelf ? { q: Math.SQRT1_2 } : { q: `${k}q` }), label: p.label.replace(/ frequency$/, '') }; }) } : []; };

// ------------------------------------------------------------------ what the unit sent from its panel, kept 10 minutes and changed with every store
const unit = { at: 0, memories: null }, kept = () => (unit.memories && Date.now() - unit.at < 600000 ? unit.memories : null);
const STEPS = 'press UTILITY until the display shows MIDI BULK DUMP, then', MEMORY_STEPS = `${STEPS} +: all memories (about 10 s)`, TABLE_STEPS = `${STEPS} -: the program change table`;
function listen(api, kinds, steps, { first = 60000, quiet = 2000 } = {}) {
  const tr = api.g?.transport; if (!tr?.on) return Promise.reject(new Error('No MIDI input is open to receive the data.'));
  api.toast?.(`On the ${N} ${steps}.`, 'info');
  return new Promise((resolve, reject) => {
    const got = []; let off = null, timer = setTimeout(() => { off?.(); reject(new Error(`Nothing arrived: on the ${N} ${steps}.`)); }, first);
    off = tr.on('sysex', (raw) => { if (!kinds.includes(whatIs(parse(raw))?.kind)) return; got.push(raw); clearTimeout(timer); timer = setTimeout(() => { off(); resolve(got); }, quiet); });
    if (tr.sim?.dump && typeof tr._reply === 'function') tr.sim.dump(kinds[0]).forEach((m, i) => tr._reply(m, 100 + 4 * i)); // demo mode: as if the button was pressed
  });
}
/** The memories of a list of messages: Map(slot -> data). A memory without its name has an empty one. */
function gather(msgs) {
  const by = new Map(), names = new Map();
  for (const raw of msgs) { const m = parse(raw), w = whatIs(m); if (w?.kind === 'memory') { const d = init(); d.set(m.data); by.set(w.slot, safe(d)); } if (w?.kind === 'name') names.set(w.slot, m.data); }
  for (const [slot, d] of by) if (names.has(slot)) { d.set(names.get(slot), NAME); by.set(slot, safe(d)); }
  return by;
}
async function memories(api) { const have = kept(); if (have) return have; const got = gather(await listen(api, ['memory', 'name'], MEMORY_STEPS)); Object.assign(unit, { at: Date.now(), memories: got }); return got; }

// ------------------------------------------------------------------ input, hum canceller, thru: taken, never sent, in no memory
const INPUT_BLOCKS = [[0x4c, 2, 0], [0x4e, 2, 2], [0x50, 2, 4], [0x52, 3, 6], [0x58, 1, 9]], ONOFF = { options: [[0, 'Off'], [1, 'On']], control: 'switch' }, PERCENT = { min: 0, max: 100, default: 100, format: (v) => `${v}%` };
const INPUT = [
  { key: 'digital', label: 'Digital level', group: 'Input', offset: 0, ...PERCENT }, { key: 'analog', label: 'Analog level', group: 'Input', offset: 1, ...PERCENT },
  ...['A', 'B'].map((c, i) => ({ key: `phase${c}`, label: `Phase ${c}`, group: 'Input', offset: 2 + i, options: [[0, 'Normal'], [1, 'Reversed']], help: 'Of the analog input.' })),
  ...['A', 'B'].map((c, i) => ({ key: `hum${c}`, label: `Channel ${c}`, group: 'Hum canceller', offset: 4 + i, ...ONOFF })),
  { key: 'freq', label: 'Frequency', group: 'Hum canceller', offset: 6, min: 30, max: 90, default: 50, format: (v) => `${v} Hz`, help: 'The frequency of the hum; its multiples go too.' },
  { key: 'fine', label: 'Fine', group: 'Hum canceller', offset: 7, min: -9, max: 9, get: (d) => (d[7] & 16 ? -1 : 1) * (d[7] & 15) || 0, set: (d, v) => { d[7] = v < 0 ? 16 - v : v; }, format: (v) => `${v > 0 ? '+' : ''}${(v / 10).toFixed(1)} Hz`, parse: (t) => Math.round(10 * Number.parseFloat(t)) },
  { key: 'ratio', label: 'Ratio', group: 'Hum canceller', offset: 8, min: 10, max: 99, default: 50, help: 'More takes away more hum, and more of the sound.' },
  { key: 'thru', label: 'Thru', group: 'Thru', offset: 9, ...ONOFF, help: 'On: the sound passes the equalizer unchanged. The hum canceller still works.' },
].map((p) => ({ default: 0, ...p, send: (_v, ctx, d) => inputMsg(d, ctx, p.offset) }));
function inputMsg(d, ctx, at) { const [a, n, o] = INPUT_BLOCKS.find(([, size, off]) => at >= off && at < off + size); return say(ctx, a, d.slice(o, o + n)); }
const initInput = () => Uint8Array.from([100, 100, 0, 0, 0, 0, 50, 0, 50, 0]);

// ------------------------------------------------------------------ the program change table
const tableOf = (msgs) => { const d = new Uint8Array(128); let got = 0; for (const raw of msgs) { const m = parse(raw), w = whatIs(m); if (w?.kind === 'table') { d.set(m.data.map((v) => Math.min(98, v)), 64 * w.half); got |= 1 << w.half; } } return got === 3 ? d : null; };
const initTable = () => Uint8Array.from(range(128, (i) => Math.min(98, i))), tableMsgs = (d, ctx) => [0, 1].map((h) => say(ctx, TABLE_AT + 64 * h, d.slice(64 * h, 64 * h + 64)));
const MEMORY_LIST = { ...programList({ object: 'patch', count: COUNT, label: (v) => String(v + 1), slot: (v) => [0, v] }), control: 'list' };

// ------------------------------------------------------------------ the shared model
const bandText = (d, b, label, shelf) => ({ name: label, kind: shelf && d[b.at + 7] ? (b.place === 'Low' ? 'lowshelf' : 'highshelf') : 'peak', hz: hertz(d, b.at + 2), q: two(b.at).get(d) / 100, gain: levelOf(d, b) / 10 });
function toCommon(d) {
  const ch = eight(d) ? 0 : linked(d) ? d[SIDE] & 1 : 0, list = (c) => (eight(d) ? [...BANDS].sort((x, y) => x.n - y.n).map((b) => bandText(d, b, `Band ${b.n}`, b.n === 1 || b.n === 8)) : BANDS.filter((b) => b.ch === c).map((b) => bandText(d, b, b.place, b.shelf && mode(d) === 0)));
  return { model: 1, kind: 'effect', name: nameOf(d), effects: { eq: { type: 'Parametric EQ', level: 1, bands: list(ch), ...(!eight(d) && !linked(d) ? { sections: [list(0), list(1)] } : {}) } }, extra: { family: FAMILY, model: FAMILY, data: Array.from(d), match: hashBytes(d) } };
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && x.data?.length === SIZE) { r.mapped.push('the whole memory (same model)'); return { data: safe(x.data), report: tidy(r) }; }
  const d = init(), eq = c?.effects?.eq, lists = Array.isArray(eq?.sections) && eq.sections.length > 1 ? eq.sections.slice(0, 2) : Array.isArray(eq?.bands) ? [eq.bands] : null;
  if (c?.name) setName(d, c.name); else if (base?.length === SIZE) d.set(base.slice(NAME), NAME);
  for (const k of Object.keys(c?.effects ?? {})) if (k !== 'eq') r.dropped.push(`Effect ${k}`);
  if (!lists) { r.dropped.push('No equalizer in the source: all bands stay flat'); return { data: d, report: tidy(r) }; }
  if (lists.length === 1) d[MODE] = 0; // both channels take the settings of channel A
  lists.forEach((l, ch) => {
    const want = l.filter((b) => Number.isFinite(b?.gain) && b.gain && b.hz > 0).sort((a, b) => Math.abs(b.gain) - Math.abs(a.gain)), free = new Set(BANDS.filter((b) => b.ch === ch));
    for (const b of want) {
      const shelf = /low/.test(b.kind ?? '') ? 'Low' : /high/.test(b.kind ?? '') ? 'High' : null, far = (p) => (b.hz < p.lo ? 10 * Math.log(p.lo / b.hz) : b.hz > p.hi ? 10 * Math.log(b.hz / p.hi) : 0) + Math.abs(Math.log(b.hz / p.hz4)), fit = [...free].filter((p) => !shelf || p.place === shelf).sort((p, q) => far(p) - far(q))[0];
      if (!fit) { r.dropped.push(`Band ${Math.round(b.hz)} Hz`); continue; }
      free.delete(fit); d[fit.at + 7] = shelf ? 1 : 0; putHertz(d, fit.at + 2, clamp(b.hz, fit.lo, fit.hi)); two(fit.at).set(d, clamp(100 * (b.q ?? 2), 30, 990)); putLevel(d, fit, clamp(10 * b.gain, -120, 120));
      (b.hz < fit.lo || b.hz > fit.hi || Math.abs(b.gain) > 12 ? r.approximated : r.mapped).push(`Band ${Math.round(b.hz)} Hz as ${fit.place}`);
    }
  });
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo unit
const demo = (i) => { const d = setName(init(), `DEMO ${i + 1}`); BANDS.forEach((b, k) => { putHertz(d, b.at + 2, Math.round(b.hz4 * (1 + ((i * 3 + k) % 5) / 5))); putLevel(d, b, ((i * 17 + k * 31) % 161) - 80); }); d[MODE] = [8, 0, 9, 10][i % 4]; return d; };
function simulate() {
  const st = { now: demo(0), mem: range(COUNT, demo), table: initTable(), input: initInput() }, ctx = { channel: 0 };
  return { state: st, dump: (kind) => (kind === 'table' ? tableMsgs(st.table, ctx) : [...st.mem.map((d, i) => memoryMsgs(i, d, ctx)[0]), ...st.mem.map((d, i) => memoryMsgs(i, d, ctx)[1])]), handle(raw) {
    if ((raw[0] & 0xf0) === 0xc0) { st.now = Uint8Array.from(st.mem[st.table[raw[1]]]); return []; }
    const m = parse(raw), w = whatIs(m); if (!w) return [];
    if (w.kind === 'live') st.now.set(m.data, LIVE.find(([a]) => a === m.at)[2]); if (w.kind === 'input') st.input.set(m.data, INPUT_BLOCKS.find(([a]) => a === m.at)[2]);
    if (w.kind === 'memory') st.mem[w.slot].set(m.data); if (w.kind === 'name') st.mem[w.slot].set(m.data, NAME); if (w.kind === 'table') st.table.set(m.data, 64 * w.half); return [];
  } };
}

// ------------------------------------------------------------------ the definition
const describe = (raw) => { if (!isOwn(raw)) return null; const w = whatIs(parse(raw)); return `Roland ${N}: ${!w ? 'message that is damaged or unknown' : w.kind === 'memory' ? `memory ${w.slot + 1}` : w.kind === 'name' ? `name of memory ${w.slot + 1}` : w.kind === 'table' ? `program change table ${w.half ? '65-128' : '1-64'}` : w.kind === 'live' ? 'setting that plays' : 'input setting'}`; };
const livePatch = (msgs) => { const d = init(), got = new Set(); for (const raw of msgs) { const m = parse(raw); if (whatIs(m)?.kind === 'live') { d.set(m.data, LIVE.find(([a]) => a === m.at)[2]); got.add(m.at); } } return got.size === LIVE.length ? safe(d) : null; };
const GROUPS = ['Mode', ...new Set(params.filter((p) => p.group !== 'Mode').map((p) => p.group))];
export default {
  fromDocs: true, simulate, deviceId: false, identity: false, sysex: { manufacturer: [0x41], model: [MODEL] }, minGap: 20, gapAfter: (raw) => (['memory', 'name', 'table'].includes(whatIs(parse(raw))?.kind) ? 60 : 0),
  coverage: "Edits the 4-band and 8-band equalizers live, stores the 99 memories, and sets the inputs, the hum canceller and the program change table. The unit answers no requests: it sends its memories from its panel. Built from the owner's manual, not checked on a unit.",
  unitSetup: [
    { name: 'MIDI channel', value: 'the channel on this page', where: 'UTILITY button, MIDI', need: 'every message of this editor.', required: true },
    { name: 'MIDI BULK DUMP', value: '+', where: 'UTILITY button, MIDI BULK DUMP', need: 'reading its memories.', when: 'when the app asks', more: 'The unit sends all 99 memories. - sends the program change table.' },
  ],
  recognise: (raw) => !!whatIs(parse(raw)), isOwn, isRequest: () => false, describe, panelDump: { text: MEMORY_STEPS, quiet: 2500 },
  skipOnSend: (raw) => (!isOwn(raw) || whatIs(parse(raw)) ? null : 'its address or length is not one of the unit'),
  sendQuestion: (msgs) => { const l = [...gather(msgs).keys()].map((i) => i + 1); return l.length ? `This replaces ${l.length > 3 ? `${l.length} memories (${l[0]}-${l.at(-1)})` : `memory ${l.join(', ')}`} of the ${N}. Go on?` : null; },
  libraryItems: (msgs) => { const t = tableOf(msgs), live = livePatch(msgs), of = (kind, slot) => msgs.filter((m) => { const w = whatIs(parse(m)); return w?.kind === kind || (kind === 'memory' && w?.kind === 'name') ? slot === undefined || w.slot === slot : false; }); return [...[...gather(msgs)].map(([i, data]) => ({ key: String(i), label: `Memory ${i + 1}`, name: nameOf(data), object: 'patch', data, msgs: of('memory', i) })), ...(live ? [{ key: 'live', label: 'Settings that play', name: '', object: 'patch', data: live, msgs: of('live') }] : []), ...(t ? [{ key: 'table', label: 'Program change table', name: '', object: 'table', data: t, msgs: of('table') }] : [])]; },
  objects: [
    {
      key: 'patch', page: 'Equalizer', icon: '∿', label: 'Memory', size: SIZE, cols: 3, init, params, name: nameOf, toCommon, fromCommon, nameField: { length: 8, chars: CHARS, upper: true, get: nameOf, set: setName, help: 'Capital letters, digits and signs. The unit takes the name when you store.' },
      layout: GROUPS.map((group) => ({ group, ...(/^(Channel|Eight)/.test(group) ? { wide: true } : {}) })), groupInfo: { ...Object.fromEntries(GROUPS.filter((g) => /^(Channel|Eight)/.test(g)).map((g) => [g, { eq: curve }])), Mode: { note: 'Parallel: each band is a filter with a delay of its own.' } },
      note: 'The sound that plays: changes are heard at once.', generator: { exclude: ['Mode', 'Delay'] },
      sendAll: { label: `Send to the ${N}`, memory: false, build: play }, toSyx: (d, ctx) => play(d, ctx).flat(), fromSyx: (msgs) => livePatch(msgs) ?? [...gather(msgs).values()][0] ?? null,
      slots: {
        label: 'Memories', banks: [[0, 'Memories']], count: COUNT, slotLabel: (_b, i) => String(i + 1), name: nameOf, needs: 'reply', namesOnOpen: false, writable: () => true,
        fetch: async (api, _b, i) => { const d = (await memories(api)).get(i); if (!d) throw new Error(`Memory ${i + 1} did not arrive.`); return Uint8Array.from(d); },
        scanBank: async (api, _b, onName) => { for (const [i, d] of await memories(api)) onName(i, nameOf(d)); }, scanNote: () => 'Waits until the unit sends its memories from its panel.',
        store: (_b, i, ctx, d) => { unit.memories?.set(i, safe(d)); return memoryMsgs(i, d, ctx); }, storeQuestion: (_b, i) => `Store the settings into memory ${i + 1}? This replaces what is there.`,
        recall: (_b, i, ctx) => { const n = (ctx?.data?.table ?? initTable()).indexOf(i); return n < 0 ? [] : [0xc0 | channel(ctx), n]; },
        note: () => `Edit waits until the unit sends its memories (UTILITY, MIDI BULK DUMP, then +) and keeps them for 10 minutes. Play goes by the page Program changes.`,
      },
    },
    { key: 'input', page: 'Input', icon: '⇥', label: 'Input', mainlib: false, size: 10, cols: 3, init: initInput, params: INPUT, layout: ['Input', 'Hum canceller', 'Thru'].map((group) => ({ group })), generator: false, note: 'The unit does not send these: the page starts at its own values. No memory holds them.', sendAll: { label: `Send to the ${N}`, memory: false, build: (d, ctx) => INPUT_BLOCKS.map(([, , o]) => inputMsg(d, ctx, o)) } },
    {
      key: 'table', page: 'Program changes', icon: '⇄', label: 'Program change table', mainlib: false, size: 128, cols: 4, notLive: true, namesFrom: ['patch'], init: initTable, generator: false, fetchOnOpen: false,
      params: range(128, (i) => ({ key: `t${i}`, label: `Program ${i + 1}`, group: `Program changes ${32 * (i >> 5) + 1}-${32 * (i >> 5) + 32}`, offset: i, default: Math.min(98, i), ...MEMORY_LIST })),
      fetch: async (api) => { const d = tableOf(await listen(api, ['table'], TABLE_STEPS)); if (!d) throw new Error('The table did not arrive whole.'); return d; }, note: 'The memory that a program change calls. Changes stay here until you send them.',
      sendAll: { label: `Send to the ${N}`, question: () => `Replace the program change table of the ${N}?`, build: tableMsgs }, toSyx: (d, ctx) => tableMsgs(d, ctx).flat(), fromSyx: tableOf,
    },
  ],
  _test: { parse, whatIs, safe, memoryMsgs, play, demo, unit, nameOf, setName, levelOf, hertz, BANDS, curve, initTable },
};
