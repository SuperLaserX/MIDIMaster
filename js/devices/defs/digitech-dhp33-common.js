// DigiTech DHP-33 (OS 1.12): messages, the unit's memory as the editor knows it, simulator. The bytes come from the unit's own OS, run in
// an emulator (tools/digitech/vocalist); see docs/devices/digitech-dhp33.md.
//
// Every message writes into the memory. There is no message for the edit buffer: a program change loads what was stored.

export const UNIT = 'DHP-33', PRODUCT = 0x0a;
/** What the unit stores, by the name that this editor uses: how many, bytes of one in a message. */
export const STORE = { program: { n: 128, size: 75, one: 0x42, all: 0x41, ask: 0x01, askAll: 0x00, list: 'programs' }, harmony: { n: 64, size: 24, one: 0x44, all: 0x43, ask: 0x03, askAll: 0x02, list: 'harmonies' }, pattern: { n: 32, size: 17, one: 0x46, all: 0x45, ask: 0x05, askAll: 0x04, list: 'patterns' } };
export const KINDS = Object.keys(STORE), N = STORE.program.n;
const HEAD = [0xf0, 0x00, 0x00, 0x10], range = (n) => Array.from({ length: n }, (_, i) => i);
export const chOf = (ctx) => (ctx?.channel ?? 0) & 15;

// ------------------------------------------------------------------ text: 64 characters, 6 bits each
export const CHARS = ' -0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', NAME = 16;
export const nameOf = (d) => Array.from(d.slice(0, NAME), (v) => CHARS[v & 63]).join('').trimEnd();
export const setName = (d, t) => { range(NAME).forEach((i) => { d[i] = Math.max(0, CHARS.indexOf(String(t ?? '')[i] ?? ' ')); }); return d; };

// ------------------------------------------------------------------ a program: 75 bytes, as the message carries them
/** Places in a program. Pairs are left and right; type, detune, delay, pattern and tempo take two bytes (high bits, low 7 bits). */
export const F = { type: 16, key: 18, bend: 19, interval: 20, detune: 22, level: 26, mix: 27, balance: 28, pmConfig: 29, pmSpeed: 30, pmDepth: 32, pmShape: 34, vmConfig: 36, vmSpeed: 37, vmDepth: 39, delay: 41, regen: 45, amount: 47, attack: 48, xHarmony: 49, xBend: 50, bendRange: 52, bendDir: 53, xLevel: 56, xMix: 57, xPmDepth: 58, xPmSpeed: 59, xVmDepth: 60, xVmSpeed: 61, tracking: 62, pattern: 63, tempo: 67, notes: 69, repeats: 70, lengths: 72, trigger: 74 };
export const SIZE = STORE.program.size, MAX_DELAY = 1300, SCALES = 58;
/** Numbers of the harmony type: 0 chromatic, 1-58 scales, 60 chords, 64 arpeggio (chromatic), 65-122 arpeggio in a scale, 128-191 factory harmonies, 192-255 user harmonies. */
export const T = { chord: 60, arp: 64, factory: 128, user: 192 };
export const KIND = { chromatic: 0, scale: 1, chord: 2, arp: 3, custom: 4 };
export const kindOf = (t) => (t >= T.factory ? KIND.custom : t >= T.arp && t <= T.arp + SCALES ? KIND.arp : t === T.chord ? KIND.chord : t >= 1 && t <= SCALES ? KIND.scale : t === 0 ? KIND.chromatic : null);
export const get2 = (d, i) => d[i] << 7 | d[i + 1], set2 = (d, i, v) => { d[i] = v >> 7; d[i + 1] = v & 127; };
export const typeOf = (d) => get2(d, F.type), kind = (d) => kindOf(typeOf(d));
export const detuneOf = (d, q) => (get2(d, F.detune + 2 * q) << 24) >> 24, setDetune = (d, q, v) => set2(d, F.detune + 2 * q, v & 255);
/** The patterns a type can use: the unit has 64 for semitones and 64 for scale steps, and the 32 of the user for both. */
export const patternBase = (t) => (t === T.arp ? 0 : 64), USER_PATTERN = 128, PATTERNS = 160;
const free = (t) => t === 0 || t === T.arp; // these two follow no key
const LIMITS = [[F.level, 0, 100], [F.mix, 0, 100], [F.balance, 0, 100], [F.pmConfig, 0, 2], [F.pmSpeed, 1, 31, 2], [F.pmDepth, 0, 31, 2], [F.pmShape, 0, 3, 2], [F.vmConfig, 0, 4], [F.vmSpeed, 1, 31, 2], [F.vmDepth, 0, 31, 2], [F.regen, 0, 99, 2], [F.amount, 0, 20], [F.attack, 0, 2], [F.xHarmony, 0, 7], [F.xBend, 0, 15, 2], [F.bendRange, 0, 54], [F.bendDir, 0, 3], [F.bendRange + 2, 0, 54], [F.bendDir + 2, 0, 3], [F.xLevel, 0, 7, 6], [F.notes, 0, 7], [F.repeats, 0, 31, 2], [F.trigger, 0, 1], [F.bend, 0, 1]];
export const RESTS = { lengths: 4 };
/** A program with a rest value wherever its harmony type reads nothing (the unit keeps other values in the same bytes), so that equal programs have equal bytes. */
export function clean(d0) {
  const d = Uint8Array.from(d0), t = typeOf(d), k = kindOf(t); d.fill(RESTS.lengths, F.lengths, F.lengths + 2); // the unit works these two out from the patterns
  if (free(t)) d[F.key] = d[F.bend] = 0; if (t) d.fill(0, F.regen, F.regen + 2);
  if (k === KIND.chord) d[F.interval + 1] = 64; else if (k > KIND.chord) d.fill(64, F.interval, F.interval + 2);
  if (k === KIND.arp) { d[F.vmConfig] = d[F.xVmDepth] = d[F.xVmSpeed] = 0; d.fill(1, F.vmSpeed, F.vmSpeed + 2); d.fill(0, F.vmDepth, F.vmDepth + 2); } else { d.fill(0, F.pattern, F.lengths); d[F.trigger] = 0; }
  return d;
}
/** Two octaves up and down: semitones for Chromatic, steps of the scale for the others (scales have 5 to 8 steps). */
export const reach = (t) => (t === 0 ? 24 : t > 57 ? 12 : t > 55 ? 10 : t > 45 ? 16 : t > 40 ? 12 : 14);
export function wellFormed(d) {
  if (d?.length !== SIZE || !Array.prototype.every.call(d, (v) => v < 128)) return false; const t = typeOf(d), k = kindOf(t); if (k === null) return false;
  if (!LIMITS.every(([i, a, b, n = 1]) => range(n).every((q) => d[i + q] >= a && d[i + q] <= b)) || d[F.tracking] > (free(t) ? 5 : 2)) return false;
  if (!range(2).every((q) => Math.abs(detuneOf(d, q)) <= 100 && d[F.detune + 2 * q] < 2 && get2(d, F.delay + 2 * q) <= MAX_DELAY && d[F.tempo] < 2)) return false;
  if (k === KIND.chord ? (d[F.key] & 15) > 11 || d[F.key] > 59 || d[F.interval] < 64 || d[F.interval] > 87 : d[F.key] > 11) return false;
  if (k < KIND.chord && !range(2).every((q) => Math.abs(d[F.interval + q] - 64) <= reach(t))) return false;
  return k !== KIND.arp || range(2).every((q) => { const p = get2(d, F.pattern + 2 * q); return p < PATTERNS && (p >= USER_PATTERN || (p >= patternBase(t) && p < patternBase(t) + 64)); });
}

// ------------------------------------------------------------------ a harmony: for each of 12 notes from the key, left then right; a pattern: 16 steps and its length
export const ZERO = 64, LOW = -32, HIGH = 31, STEPS = 16, LENGTH = 16;
const inRange = (d, n) => range(n).every((i) => d[i] >= ZERO + LOW && d[i] <= ZERO + HIGH);
export const goodHarmony = (d) => d?.length === 24 && inRange(d, 24), goodPattern = (d) => d?.length === 17 && inRange(d, STEPS) && d[LENGTH] > 1 && d[LENGTH] <= STEPS;
export const GOOD = { program: wellFormed, harmony: goodHarmony, pattern: goodPattern }, tidyOf = (k, d) => (k === 'program' ? clean(d) : Uint8Array.from(d));

// ------------------------------------------------------------------ the frame
export const msg = (ch, op, n, data = []) => Uint8Array.from([...HEAD, ch & 15, PRODUCT, op, n & 127, ...data, 0xf7]);
export const isOurs = (b) => b?.length > 8 && HEAD.every((v, i) => b[i] === v) && b[5] === PRODUCT && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(4, -1), (v) => v < 128);
export const ask = (ch, k, n) => msg(ch, STORE[k].ask, n), askAll = (ch, k) => msg(ch, STORE[k].askAll, 0);
export const oneMessage = (ch, k, n, d) => msg(ch, STORE[k].one, n, d);
export const allMessage = (ch, k, list) => msg(ch, STORE[k].all, 0, list.flatMap((d) => Array.from(d)));
export const memoryMessages = (ch, u) => KINDS.map((k) => allMessage(ch, k, u[k]));
const BY_OP = new Map(KINDS.flatMap((k) => ['one', 'all', 'ask', 'askAll'].map((w) => [STORE[k][w], [k, w]])));
/** {ch, what: one, all, ask, askAll, broken, other; kind: program, harmony, pattern; n; data or list} */
export function parse(raw) {
  if (!isOurs(raw)) return null; const ch = raw[4], op = raw[6], n = raw[7], data = Uint8Array.from(raw.slice(8, -1)), [k, what] = BY_OP.get(op) || []; if (!k) return { ch, what: 'other', op };
  const s = STORE[k]; if (what === 'ask' || what === 'askAll') return data.length || n >= s.n ? { ch, what: 'other', op } : { ch, what, kind: k, n };
  if (what === 'one') return data.length === s.size && n < s.n ? { ch, what, kind: k, n, data: tidyOf(k, data) } : { ch, what: 'broken', kind: k, op };
  return data.length === s.size * s.n ? { ch, what, kind: k, n: 0, list: range(s.n).map((i) => tidyOf(k, data.slice(i * s.size, (i + 1) * s.size))) } : { ch, what: 'broken', kind: k, op };
}
/** Why a message from a file stays out, or null. */
export function refused(raw) {
  const m = parse(raw); if (!m || m.what === 'ask' || m.what === 'askAll') return null; if (m.what === 'broken') return 'message(s) that are not complete'; if (m.what === 'other') return `message(s) the ${UNIT} does not have`;
  return (m.list || [m.data]).every(GOOD[m.kind]) ? null : `${STORE[m.kind].list} with values the ${UNIT} does not have`;
}
/** What the unit needs after a message before it takes the next one, in ms (without the time on the cable): below 30 ms it mixes up what comes. A
 *  program change takes it up to 350 ms, and a store has to wait for that (see quiet). */
export function gapAfter(b) { if ((b[0] & 0xf0) === 0xc0) return 400; const m = parse(b); return m?.what === 'one' ? 60 : m?.what === 'all' ? (m.kind === 'program' ? 1000 : 500) : 0; }

// ------------------------------------------------------------------ what the editor knows of the unit, for one connection
// program, harmony, pattern: the lists as read or sent; now: the program that the unit shows, by the program changes that went by; plays: the
// one that it plays, which is another one after a request, because the unit takes every program that it sends into its edit buffer; playing: its data.
export const unit = { target: { program: 0, harmony: 0, pattern: 0 }, program: null, harmony: null, pattern: null, now: null, plays: null, playing: null, saved: false, undo: [] };
let session, back = null; const watched = new WeakSet();
const forget = () => { back = null; unit.program = unit.harmony = unit.pattern = unit.now = unit.plays = unit.playing = null; unit.saved = false; unit.undo = []; };
export const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } return unit; };
export const known = () => KINDS.every((k) => unit[k]);
/** Program change 1-127 loads programs 1-127 and 128 is Bypass, as the unit is new. Its panel can change this (MIDI Program), and no message tells it. */
export const loadMessages = (ch, n) => (n < N - 1 ? [Uint8Array.from([0xc0 | ch, n])] : []);
/** A fault of the OS: while an arpeggio plays, its clock writes the two intervals of the arpeggio over those of the program that the unit
 *  stores or sends at that moment (one in six stores in the emulator, at the highest speed). Worse, the arpeggio reads the type of the program that
 *  comes in: with the scale Lydian Mod (34) and a step down it can count for ever, and the unit hangs until it is switched off (7 of 500 such
 *  stores). Nothing happens while another program plays: see settle. */
export const quiet = () => !!unit.playing && kind(unit.playing) !== KIND.arp;
/** And another one: while a Chordal program plays, the unit sends the notes of that chord in place of every custom harmony. */
const calm = (d) => kind(d) !== KIND.arp && kind(d) !== KIND.chord;
const hasIntervals = (d) => kind(d) <= KIND.chord;
/** Take in what the unit sends, or what went out to it. */
export function seen(dir, raw, ch = 0) {
  const plays = (n, d) => { unit.plays = n; unit.playing = d || (n === null ? null : unit.program?.[n]) || null; };
  if ((raw[0] & 0xf0) === 0xc0) { if ((raw[0] & 15) === ch) { unit.now = raw[1] < N - 1 ? raw[1] : null; plays(unit.now, unit.now === unit.plays ? unit.playing : null); if (unit.now !== null) unit.target.program = raw[1]; } return null; }
  const m = parse(raw); if (m?.what === 'all') unit[m.kind] = m.list; if (m?.what === 'one' && unit[m.kind]) unit[m.kind][m.n] = m.data;
  if (m?.what === 'one' || m?.what === 'all') { if (dir === 'out') plays(unit.now); else if (m.kind === 'program') plays(m.data ? m.n : N - 1, m.data || m.list.at(-1)); } return m; // after a store the unit loads the program it shows again
}
export function watch(g) {
  if (!g?.transport?.on || watched.has(g)) return;
  watched.add(g);
  const off = g.transport.on('connection', () => { const was = known(); forget(); if (was) g.emit?.('refresh'); });
  const lost = g.transport.on('traffic', (e) => { if (e?.data && (e.data[0] === 0xf0 || (e.data[0] & 0xf0) === 0xc0)) seen(e.dir, e.data, chOf(g.ctx)); });
  g.on?.('destroyed', () => { forget(); off?.(); lost?.(); });
}

// ------------------------------------------------------------------ reading
async function request(api, bytes, want, timeout) {
  same(api.ctx); watch(api.g); const r = await api.g.client.request(bytes, { match: (_m, raw) => { const m = parse(raw); return !!m && want(m); }, timeout }), raw = r.raw ?? r; seen('in', raw); return parse(raw);
}
/** The unit plays a program after this that is neither an arpeggio nor a chord, so that the two faults above cannot happen: it plays what it is asked for. */
async function hush(api) {
  if (unit.playing && calm(unit.playing)) return; const at = unit.target.program, list = unit.program, first = list ? list.findIndex(calm) : 0;
  for (let i = Math.max(0, first); i < N; i++) if (calm(await readOne(api, 'program', i)) || first < 0) break; unit.target.program = at;
}
/** Before programs are stored: the unit shows and plays one that is not an arpeggio, as it loads the program that it shows again after every
 *  store, and that msgs do not make one before the last of them. False when the memory has none. verify loads the first one again. */
export async function settle(api, msgs) {
  await needAll(api); const list = msgs.map(parse).filter((m) => m?.kind === 'program' && (m.data || m.list)), arps = new Set(list.slice(0, -1).flatMap((m) => (m.list || [m.data]).map((d, i) => (kind(d) === KIND.arp ? m.n + i : -1))));
  if (unit.now !== null && quiet() && kind(unit.program[unit.now]) !== KIND.arp && !arps.has(unit.now)) return true;
  const at = { ...unit.target }, was = unit.now ?? at.program, find = (f) => unit.program.findIndex((d, i) => i < N - 1 && !arps.has(i) && f(d)), calmest = find(calm), n = calmest < 0 ? find((d) => kind(d) !== KIND.arp) : calmest; if (n < 0) return false;
  const known = unit.program[n]; await loadAfter(api, n); if (!equal(await readOne(api, 'program', n), known)) await readOne(api, 'program', n); back = [n, was]; unit.target = at; return true; // the request makes it sure, also when the unit's program map is another one
}
const loadAfter = async (api, n) => { for (const m of loadMessages(chOf(api.ctx), n)) await api.g.client.send(m); };
/** One program, harmony or pattern, for the pages: the unit plays a program that it sent, so it is loaded, and the display shows it too. */
export async function read(api, k, n) { const d = await readOne(api, k, n); await loadAfter(api, k === 'program' ? n : unit.now ?? unit.target.program); return d; }
async function readOne(api, k, n) {
  if (k === 'harmony') await hush(api); const loud = k === 'program' && !quiet(), get = () => request(api, ask(chOf(api.ctx), k, n), (x) => x.what === 'one' && x.kind === k && x.n === n, 6000);
  let m = await get(); if (loud && hasIntervals(m.data)) m = await get(); unit.target[k] = n; return Uint8Array.from(m.data); // the first answer has stopped the arpeggio: the second is right
}
let reading = null;
/** The whole memory, about 15 seconds. Two readers share one job. */
export function readAll(api, progress) {
  reading ||= (async () => {
    const back = unit.now ?? unit.target.program, loud = !quiet();
    if (!progress) api.toast?.(`The ${UNIT} sends its memory. This takes about 15 seconds.`, 'info', 15000);
    for (const [i, k] of KINDS.entries()) { progress?.(i, `Reading the ${STORE[k].list}`); if (k === 'harmony') await hush(api); await request(api, askAll(chOf(api.ctx), k), (x) => x.what === 'all' && x.kind === k, k === 'program' ? 60000 : 30000); }
    // in a whole message every arpeggio comes before another program: what follows one is read again alone
    const list = unit.program; for (let i = 0; i < N; i++) if (hasIntervals(list[i]) && (i ? kind(list[i - 1]) === KIND.arp : loud)) { const at = unit.target.program; list[i] = await readOne(api, 'program', i); unit.target.program = at; }
    await loadAfter(api, back); return unit; // the unit played what it sent
  })().finally(() => { reading = null; });
  return reading;
}
export const needAll = async (api) => { same(api.ctx); if (!known()) await readAll(api); return unit; };

const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
/** Read back what msgs stored and store again what is different: {lost, unread} as def.afterSend gives it. */
export async function verify(api, msgs, label) {
  same(api.ctx); const want = new Map(), lost = [], unread = [], playing = back && unit.now === back[0] ? back[1] : unit.now ?? unit.target.program, target = { ...unit.target }, put = (k, n, d) => want.set(`${k} ${n}`, [k, n, tidyOf(k, d)]);
  for (const m of msgs.map(parse)) { if (m?.what === 'one') put(m.kind, m.n, m.data); if (m?.what === 'all') m.list.forEach((d, n) => put(m.kind, n, d)); } if (!want.size) return { lost, unread };
  const whole = want.size > 24; if (whole) await readAll(api);
  for (const [k, n, d] of want.values()) {
    try {
      if (equal(whole ? unit[k][n] : await readOne(api, k, n), d)) continue;
      const m = oneMessage(chOf(api.ctx), k, n, d); if (k === 'program' && !(await settle(api, [m]))) await hush(api); await api.g.client.send(m); if (!equal(await readOne(api, k, n), d)) lost.push(label(k, n));
    } catch { unread.push(label(k, n)); }
  }
  if (playing !== unit.now || playing !== unit.plays) await loadAfter(api, playing); unit.target = target; back = null; return { lost, unread };
}

/** Messages that write back what msgs replace, as far as the editor knows it. */
export function undoMessages(ch, msgs) {
  const out = [], done = new Set(); if (!known()) return out;
  for (const m of msgs.map(parse)) { const all = `${m?.kind}`, one = `${all}${m?.n}`; if (m?.what === 'all' && !done.has(all)) { done.add(all); out.push(allMessage(ch, m.kind, unit[m.kind])); } if (m?.what === 'one' && !done.has(all) && !done.has(one)) { done.add(one); out.push(oneMessage(ch, m.kind, m.n, unit[m.kind][m.n])); } }
  return out;
}

// ------------------------------------------------------------------ live: controllers, the key
/** The 28 values that a controller can move, in the order of the unit's page "edited by CC": place in a program, then how the OS turns 0-127 into the value. */
const plain = (n) => ({ to: (v) => v << n, from: (c) => c >> n }), CENTS = { to: (v) => 64 + Math.trunc(v / 2), from: (c) => 2 * (c - 64) }, STEP = { to: (v) => 64 + 2 * v, from: (c) => (c - 64) >> 1 }, MS = { to: (v) => (v <= 300 ? Math.round(v / 5) : 60 + Math.round((v - 300) / 20)), from: (c) => (c < 61 ? 5 * c : 300 + 20 * (c - 60)) };
export const CC = [
  ['type', plain(0)], ['key', plain(1)], ['bend', plain(6)], ['interval0', STEP], ['interval1', STEP], ['detune0', CENTS], ['detune1', CENTS], ['level', plain(0)], ['mix', plain(0)], ['balance', plain(0)], ['delay0', MS], ['delay1', MS], ['regen0', plain(0)], ['regen1', plain(0)],
  ['pmConfig', plain(5)], ['pmSpeed0', plain(2)], ['pmSpeed1', plain(2)], ['pmDepth0', plain(2)], ['pmDepth1', plain(2)], ['pmShape0', plain(4)], ['pmShape1', plain(4)], ['vmConfig', plain(4)], ['vmSpeed0', plain(2)], ['vmSpeed1', plain(2)], ['vmDepth0', plain(2)], ['vmDepth1', plain(2)], ['amount', plain(2)], ['attack', plain(5)],
];
/** The scale that the controller of the type gives: it stays inside the kind of harmony that plays (a Custom one goes to Factory Custom 1). */
export function typeByCC(was, v) { const k = kindOf(was); return k === KIND.scale ? Math.max(1, Math.min(SCALES, v)) : k === KIND.arp ? Math.max(T.arp, Math.min(T.arp + SCALES, v)) : k === KIND.custom ? T.factory : was; }
/** A value of a program by its name in CC, as the unit's page shows it, and the other way. */
export function valueOf(d, name) { const [, f, q] = /^(\D+)(\d?)$/.exec(name), i = Number(q || 0); return f === 'type' ? typeOf(d) : f === 'interval' ? d[F.interval + i] - 64 : f === 'detune' ? detuneOf(d, i) : f === 'delay' ? get2(d, F.delay + 2 * i) : d[F[f] + i]; }
export function setValue(d, name, v) { const [, f, q] = /^(\D+)(\d?)$/.exec(name), i = Number(q || 0); if (f === 'type') set2(d, F.type, v); else if (f === 'interval') d[F.interval + i] = v + 64; else if (f === 'detune') setDetune(d, i, v); else if (f === 'delay') set2(d, F.delay + 2 * i, v); else d[F[f] + i] = v; return d; }
/** The notes of a chord from its root, by its type (Maj, Min, dom7, m7b5), as the unit recognises them. */
export const CHORD_NOTES = [[0, 4, 7], [0, 3, 7], [0, 4, 7, 10], [0, 3, 6, 10]];

// ------------------------------------------------------------------ a unit for demo mode and the tests, by the rules the OS follows
export function simulate(make) {
  const st = { channel: 0, keyChannel: 3, byNotes: false, now: 0, key: null, cc: new Array(CC.length).fill(-1), exp: {}, ...Object.fromEntries(KINDS.map((k) => [k, range(STORE[k].n).map((i) => tidyOf(k, make[k](i)))])) };
  const load = (n) => { st.now = n; st.edit = Uint8Array.from(st.program[n]); st.key = st.edit[F.key]; }; load(0);
  return {
    state: st,
    handle(b) {
      const on = b[0] & 15, s = b[0] & 0xf0;
      if (s === 0xc0) { if (on === st.channel) { if (b[1] < N - 1) load(b[1]); } else if (on === st.keyChannel && !st.byNotes && b[1] < 48) st.key = Math.floor(b[1] / 12) << 4 | b[1] % 12; return []; }
      if (s === 0xb0 && on === st.channel) { st.exp[b[1]] = b[2]; CC.forEach(([name, way], i) => { if (st.cc[i] === b[1]) setValue(st.edit, name, name === 'type' ? typeByCC(typeOf(st.edit), b[2]) : way.from(b[2])); }); return []; } if (s === 0xd0 || s === 0xe0) { st.exp[s] = b.at(-1); return []; }
      if (b[0] !== 0xf0) return []; const m = parse(b); if (!m || m.ch !== st.channel) return [];
      if (m.what === 'ask') return [oneMessage(st.channel, m.kind, m.n, st[m.kind][m.n])]; if (m.what === 'askAll') return [allMessage(st.channel, m.kind, st[m.kind])];
      if (m.what === 'one') st[m.kind][m.n] = m.data; if (m.what === 'all') st[m.kind] = m.list; if (m.data || m.list) load(st.now); return [];
    },
  };
}
