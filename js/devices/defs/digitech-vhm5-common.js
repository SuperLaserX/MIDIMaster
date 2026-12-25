// DigiTech VHM-5 Vocalist (OS 1.09, 1.02): messages, the unit's memory as the editor knows it, simulator. The bytes come from the unit's
// own OS, run in an emulator (tools/digitech/vocalist); see docs/devices/digitech-vhm5.md.
//
// Every program message writes into the memory. There is no message for the edit buffer: a program change loads what was stored.

export const UNIT = 'VHM-5', PRODUCT = 0x20, N = 128, VARIATIONS = 4, VOICES = 4;
const HEAD = [0xf0, 0x00, 0x00, 0x10], range = (n) => Array.from({ length: n }, (_, i) => i);
export const chOf = (ctx) => (ctx?.channel ?? 0) & 15;

// ------------------------------------------------------------------ text: 64 characters, 6 bits each
export const CHARS = ' -0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
export const textBytes = (t, n) => range(n).map((i) => Math.max(0, CHARS.indexOf(String(t ?? '')[i] ?? ' ')));
export const textOf = (d, at, n) => Array.from(d.slice(at, at + n), (v) => CHARS[v & 63]).join('').trimEnd();

// ------------------------------------------------------------------ a program: 392 bytes, as the message carries them
export const PARAMS = 34, NOTES = 48, PART = PARAMS + NOTES, STEPS = 32, NAME = 16, TITLE = 4;
export const AT = { name: 0, titles: 16, song: 32, variation: 64 }, SIZE = AT.variation + VARIATIONS * PART;
/** Places inside a variation. */
export const V = { voicing: 0, detune: 4, voices: 8, delay: 9, speed: 10, depth: 12, volume: 14, random: 16, portamento: 17, type: 21, key: 22, count: 23, spread: 24, chord: 25, table: 26, bend: 28, transpose: 29, split: 30, attack: 32, release: 33, notes: 34 };
export const partAt = (v) => AT.variation + v * PART;
export const nameOf = (d) => textOf(d, AT.name, NAME);
export const setName = (d, t) => { d.set(textBytes(t, NAME), AT.name); return d; };
export const titleOf = (d, v) => textOf(d, AT.titles + TITLE * v, TITLE);
export const END = 15, BYPASS = 12;
export const TYPE = { custom: 7, customChord: 13, factory: 14, factoryChord: 15, pitch: 12, chord: 6 }, TYPES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15], TABLES = 52;
export const typeOf = (d, v) => d[partAt(v) + V.type];
export const isCustom = (t) => t === TYPE.custom || t === TYPE.customChord, isFactory = (t) => t === TYPE.factory || t === TYPE.factoryChord, hasNotes = (t) => isCustom(t) || isFactory(t);
export const tableOf = (d, v) => d[partAt(v) + V.table] << 7 | d[partAt(v) + V.table + 1];
/** The lowest and highest interval of a scale kind, from the sung note: two octaves down and one up. */
export const REACH = [[-24, 12], [-14, 7], [-14, 7], [-12, 6], [-12, 6], [-16, 8]];
/** Without its notes a factory table has zeros there (no note value of the unit): the unit sends them with the program. */
export const notesKnown = (d, v) => hasNotes(typeOf(d, v)) && d[partAt(v) + V.notes] !== 0;
export const wellFormed = (d) => d?.length === SIZE && Array.prototype.every.call(d, (v) => v < 128) && range(VARIATIONS).every((v) => TYPES.includes(typeOf(d, v)) && (!isFactory(typeOf(d, v)) || tableOf(d, v) < TABLES));
/** What each kind of harmony reads besides the values that all have: the unit keeps the others in the same bytes. */
const USES = (t) => (t < 6 ? range(4) : t === TYPE.chord ? [V.count, V.spread, V.chord] : isFactory(t) ? [V.table, V.table + 1] : isCustom(t) ? [] : [V.bend, V.transpose, V.split, V.split + 1, ...(t === TYPE.pitch ? [V.attack, V.release] : [])]);
const OWN = [...range(4), V.count, V.spread, V.chord, V.table, V.table + 1, V.bend, V.transpose, V.split, V.split + 1, V.attack, V.release];
/** A program with a rest value wherever its kinds of harmony read nothing, so that equal programs have equal bytes. */
export function clean(d0) {
  const d = Uint8Array.from(d0);
  for (let v = 0; v < VARIATIONS; v++) { const o = partAt(v), t = d[o + V.type], used = USES(t); for (const i of OWN) if (!used.includes(i)) d[o + i] = i < 4 || i === V.transpose ? 64 : 0; if (t < 6) for (let i = 0; i < 4; i++) d[o + i] = Math.max(64 + REACH[t][0], Math.min(64 + REACH[t][1], d[o + i])); if (!hasNotes(t)) d.fill(63, o + V.notes, o + PART); }
  return d;
}
/** As the unit takes it: its byte for a factory table's number is written again by the split, so both say the same. */
function wire(d0) {
  const d = Uint8Array.from(d0, (v) => v & 127);
  for (let v = 0; v < VARIATIONS; v++) if (isFactory(typeOf(d, v))) { const o = partAt(v); d.copyWithin(o + V.split, o + V.table, o + V.table + 2); if (!d[o + V.notes]) d.fill(63, o + V.notes, o + PART); }
  return d;
}

// ------------------------------------------------------------------ settings: 10 bytes, the program map, the controllers
export const SET = { ess: 0, keych: 1, split: 2, tuning: 4, bypass: 5, foot: 6, gate: 7, synth: 8, flags: 9, map: 10, cc: 266, size: 282 }, CONTROLLERS = 16, NO_CC = 127, FACTORY = 128, BYPASS_PROGRAM = 255;
const LIMITS = [[SET.ess, 0, 10], [SET.keych, 0, 17], [SET.split, 0, 1], [SET.tuning, 0, 40], [SET.bypass, 0, 2], [SET.foot, 0, 3], [SET.gate, 1, 10], [SET.synth, 0, 10]];
export const badSettings = (d) => LIMITS.some(([i, a, b]) => d[i] < a || d[i] > b) || range(128).some((i) => d[SET.map + 2 * i] > 1) || range(CONTROLLERS).some((i) => d[SET.cc + i] > 120 && d[SET.cc + i] !== NO_CC);
export const mapOf = (d, i) => d[SET.map + 2 * i] << 7 | d[SET.map + 2 * i + 1];
export function initSettings() { const d = new Uint8Array(SET.size); d.set([1, 0, 0, 127, 20, 0, 0, 4, 5, 0x7e]); range(128).forEach((i) => { d[SET.map + 2 * i + 1] = i; }); d[SET.map + 254] = 1; d.fill(NO_CC, SET.cc); return d; }
/** The program values that the controllers move, in the order of their list. */
export const CC_VALUES = [...range(4).map((i) => V.detune + i), V.delay, V.speed, V.speed + 1, V.depth, V.depth + 1, V.volume, V.volume + 1, V.random, ...range(4).map((i) => V.portamento + i)];
/** The controller value that sets a value of the program. */
export const ccValue = (i, v) => (i < 4 ? 64 + 2 * (v - 64) : i < 9 ? v << 3 : i < 11 ? v << 2 : v << 5) & 127;

// ------------------------------------------------------------------ the frame
export const OP = { askAll: 0x00, ask: 0x01, all: 0x40, program: 0x41 };
export const msg = (ch, op, n, data = []) => Uint8Array.from([...HEAD, ch & 15, PRODUCT, op, n & 127, ...data, 0xf7]);
export const isOurs = (b) => b?.length > 8 && HEAD.every((v, i) => b[i] === v) && b[5] === PRODUCT && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(4, -1), (v) => v < 128);
export const askProgram = (ch, n) => msg(ch, OP.ask, n), askAll = (ch) => msg(ch, OP.askAll, 0);
export const programMessage = (ch, n, d) => msg(ch, OP.program, n, wire(d));
/** The head of a memory dump without its programs: the unit takes over the settings, the map and the controllers and leaves the programs as they are. */
export const settingsMessage = (ch, d) => msg(ch, OP.all, 0, d);
export function allMessage(ch, mem) { const out = new Uint8Array(SET.size + N * SIZE); out.set(mem.settings); mem.programs.forEach((d, i) => out.set(wire(d), SET.size + i * SIZE)); return msg(ch, OP.all, 0, out); }
export function parse(raw) {
  if (!isOurs(raw)) return null; const ch = raw[4], op = raw[6], n = raw[7], data = Uint8Array.from(raw.slice(8, -1));
  if (op === OP.askAll || op === OP.ask) return data.length ? { ch, kind: 'other', op } : { ch, kind: op ? 'ask' : 'askAll', n };
  if (op === OP.program) return data.length === SIZE ? { ch, kind: 'program', n, data: clean(data) } : { ch, kind: 'broken', op };
  if (op === OP.all) { const settings = data.slice(0, SET.size); if (data.length === SET.size) return { ch, kind: 'settings', settings }; return data.length === SET.size + N * SIZE ? { ch, kind: 'all', settings, programs: range(N).map((i) => clean(data.slice(SET.size + i * SIZE, SET.size + (i + 1) * SIZE))) } : { ch, kind: 'broken', op }; }
  return { ch, kind: 'other', op };
}
/** Why a message from a file stays out, or null. */
export function refused(raw) {
  if (!isOurs(raw)) return null; const m = parse(raw), k = m.kind;
  if (k === 'askAll' || k === 'ask') return null; if (k === 'broken') return 'message(s) that are not complete'; if (k === 'other') return `message(s) the ${UNIT} does not have`;
  if (m.settings && badSettings(m.settings)) return `settings with values the ${UNIT} does not have`;
  return (m.programs || (m.data ? [m.data] : [])).every(wellFormed) ? null : `programs with values the ${UNIT} does not have`;
}
/** What the unit needs after a message before it takes the next one, in ms (without the time on the cable). It shows "MIDI Dump" for a second after a program
 *  that it sent and loses bytes of what comes meanwhile. */
export function gapAfter(b) { if ((b[0] & 0xf0) === 0xc0) return 120; if (!isOurs(b)) return 0; return b[6] === OP.program ? 120 : b[6] === OP.all ? (b.length > 1000 ? 2500 : 300) : b[6] === OP.ask ? 1700 : 0; }

// ------------------------------------------------------------------ what the editor knows of the unit, for one connection
// settings and programs come with a memory dump; now, variation: what plays, by the program changes that went by; tables: the notes of
// the factory tables that came with programs.
export const unit = { target: 0, programs: null, settings: null, now: null, variation: null, saved: false, undo: [], before: null, tables: new Map() };
let session; const watched = new WeakSet();
const forget = () => { unit.programs = unit.settings = unit.now = unit.variation = unit.before = null; unit.saved = false; unit.undo = []; };
export const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } return unit; };
export const known = () => !!unit.programs;
const learn = (d) => range(VARIATIONS).forEach((v) => { if (isFactory(typeOf(d, v)) && notesKnown(d, v)) { const o = partAt(v); unit.tables.set(tableOf(d, v), Array.from(d.slice(o + V.notes, o + PART))); } });
/** Take in what the unit sends, or what went out to it. */
export function seen(dir, raw, ch = 0) {
  if ((raw[0] & 0xf0) === 0xc0) {
    const s = unit.settings, key = s && !(s[SET.flags] & 4) ? s[SET.keych] : null;
    if ((raw[0] & 15) === ch) { const n = s ? mapOf(s, raw[1]) : raw[1]; unit.now = n; unit.variation = 0; if (n < N) unit.target = n; } else if (key !== null && (key === 16 || key === (raw[0] & 15)) && raw[1] < 48) unit.variation = Math.floor(raw[1] / 12);
    return null;
  }
  const m = parse(raw); if (!m) return null;
  if (m.settings) unit.settings = m.settings; if (m.programs) { unit.programs = m.programs; if (dir === 'in') m.programs.forEach(learn); }
  if (m.kind === 'program') { if (unit.programs) unit.programs[m.n] = m.data; if (dir === 'in') learn(m.data); }
  if (['program', 'all'].includes(m.kind)) { unit.now = m.kind === 'all' ? (dir === 'in' ? 0 : N - 1) : m.n; unit.variation = 3; } // the unit goes through a program that it sends or takes, and stays at its end
  return m;
}
export function watch(g) {
  if (!g?.transport?.on || watched.has(g)) return;
  watched.add(g);
  const off = g.transport.on('connection', () => { const was = known(); forget(); if (was) g.emit?.('refresh'); });
  const lost = g.transport.on('traffic', (e) => { if (e?.data && (e.data[0] === 0xf0 || (e.data[0] & 0xf0) === 0xc0)) seen(e.dir, e.data, chOf(g.ctx)); });
  g.on?.('destroyed', () => { forget(); off?.(); lost?.(); });
}

// ------------------------------------------------------------------ reading
async function ask(api, bytes, want, timeout) {
  same(api.ctx); watch(api.g);
  const r = await api.g.client.request(bytes, { match: (_m, raw) => { const m = parse(raw); return !!m && want(m); }, timeout }), raw = r.raw ?? r; seen('in', raw); return parse(raw);
}
export const programName = (n) => nameOf(unit.programs[n]);
/** The program change that loads program n (0-127 user, 128-254 factory), by the unit's map; without the map, as the unit is new (the last one is Bypass there). */
export function changeFor(n) { if (!unit.settings) return n < 127 ? n : null; const i = range(128).findIndex((q) => mapOf(unit.settings, q) === n); return i < 0 ? null : i; }
export const loadMessages = (ch, n) => { const p = changeFor(n); return p === null ? [] : [Uint8Array.from([0xc0 | ch, p])]; };
/** The same second after the whole memory, whose length in time differs. */
export const timing = { after: 1100, wait: (ms) => new Promise((ok) => { setTimeout(ok, ms); }) };
const loadAfter = async (api, n) => { for (const b of loadMessages(chOf(api.ctx), n)) await api.g.client.send(b); };
export async function readProgram(api, n) {
  const m = await ask(api, askProgram(chOf(api.ctx), n), (x) => x.kind === 'program' && x.n === n, 5000); unit.target = n;
  await loadAfter(api, n); return Uint8Array.from(m.data); // the unit showed its fourth variation
}
let reading = null;
/** The whole memory, about 32 seconds. Two readers share one request. */
export function readAll(api) {
  reading ||= (async () => {
    api.toast?.(`The ${UNIT} sends its whole memory. This takes about half a minute.`, 'info', 30000); const back = unit.now;
    const m = await ask(api, askAll(chOf(api.ctx)), (x) => x.kind === 'all', 90000); await timing.wait(timing.after); await loadAfter(api, back ?? unit.target); return m;
  })().finally(() => { reading = null; });
  return reading;
}
export const needAll = async (api) => { same(api.ctx); if (!known()) await readAll(api); return unit; };
/** The unit takes the switches of new settings (receive, transmit, key change) when it loads a program, and with Receive Program off no program
 *  change loads one: a request for a program always does. */
export const takeSettings = (api) => readProgram(api, unit.now !== null && unit.now < N ? unit.now : unit.target);
/** Custom note tables in use, of the 255 the unit has room for. When they are used up it drops a new program without a message over MIDI. */
export const ROOM = 255, tablesUsed = (list) => list.reduce((n, d) => n + range(VARIATIONS).filter((v) => isCustom(typeOf(d, v))).length, 0);

/** Messages that write back what msgs replace, as far as the editor knows it. */
export function undoMessages(ch, msgs) {
  const out = [], done = new Set(); if (!known()) return out;
  for (const m of msgs.map(parse)) {
    if (m?.kind === 'all') return [allMessage(ch, unit)];
    if (m?.kind === 'program' && !done.has(m.n)) { done.add(m.n); out.push(programMessage(ch, m.n, unit.programs[m.n])); } if (m?.kind === 'settings' && !done.has('s')) { done.add('s'); out.push(settingsMessage(ch, unit.settings)); }
  }
  return out;
}

// ------------------------------------------------------------------ live: the key, the variation, the controllers
/** How the editor can choose a key and variation: {ch, notes}, or null (chords, off, or program changes on the program channel). */
export function keyWay(ch) {
  const s = unit.settings; if (!s || !(s[SET.flags] & 64) || s[SET.keych] > 16) return null; const notes = (s[SET.flags] & 6) === 4; if ((s[SET.flags] & 6) === 6) return null;
  const to = s[SET.keych] === 16 ? (notes ? ch : (ch + 1) & 15) : s[SET.keych]; return !notes && to === ch ? null : { ch: to, notes };
}
export function keyMessages(ch, variation, key) {
  const w = keyWay(ch); if (!w) return []; const n = 12 * variation + key; if (!w.notes) return [Uint8Array.from([0xc0 | w.ch, n])];
  const s = unit.settings, note = 0x24 + n; if (s[SET.split] ? note < s[SET.split + 1] : note > s[SET.split + 1]) return []; return [Uint8Array.from([0x90 | w.ch, note, 100]), Uint8Array.from([0x80 | w.ch, note, 0])];
}

// ------------------------------------------------------------------ a unit for demo mode and the tests, by the rules the OS follows
export function simulate(make) {
  const st = { settings: initSettings(), programs: range(N).map(make), channel: 0, now: 0, variation: 0, edit: null }, load = (n, v) => { st.now = n; st.variation = v; st.edit = n < N ? st.programs[n].slice(partAt(v), partAt(v) + PART) : null; }; load(0, 0);
  const put = (n, d) => { st.programs[n] = clean(d); load(n, 3); };
  return {
    state: st,
    handle(b) {
      const s = st.settings, on = b[0] & 15, kind = b[0] & 0xf0;
      if (kind === 0xc0) { if (on === st.channel) { if (s[SET.flags] & 16) load(mapOf(s, b[1]), 0); } else if ((s[SET.flags] & 68) === 64 && [on, 16].includes(s[SET.keych]) && b[1] < 48) load(st.now, Math.floor(b[1] / 12)); return []; }
      if (kind === 0x90 && b[2] && (s[SET.flags] & 70) === 68 && [on, 16].includes(s[SET.keych]) && b[1] >= 36 && b[1] < 84) { load(st.now, Math.floor((b[1] - 36) / 12)); return []; }
      if (kind === 0xb0 && on === st.channel && st.edit) range(CONTROLLERS).forEach((i) => { if (s[SET.cc + i] === b[1]) st.edit[CC_VALUES[i]] = i < 4 ? 64 + Math.trunc((b[2] - 64) / 2) : b[2] >> (i < 9 ? 3 : i < 11 ? 2 : 5); });
      if (b[0] !== 0xf0) return null; const m = parse(b); if (!m || m.ch !== st.channel) return [];
      if (m.kind === 'askAll') { load(0, 3); return [allMessage(st.channel, st)]; } if (m.kind === 'ask') { load(m.n, 3); return [programMessage(st.channel, m.n, st.programs[m.n])]; }
      if (m.kind === 'program') put(m.n, m.data); if (m.settings) st.settings = Uint8Array.from(m.settings); if (m.programs) m.programs.forEach((d, i) => put(i, d));
      return [];
    },
  };
}
