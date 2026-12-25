// DigiTech RP-20 (OS 1.50): messages, what the unit plays now, reading and writing programs and settings, the simulator. The
// program itself is digitech-rp20-program.js; tables: digitech-rp20-fw.js; notes: docs/devices/digitech-rp20.md.
//
// SysEx F0 00 00 10 <SysEx channel - 1> 4B <command> ... F7. A byte travels as two: bit 7, then bits 6-0. What the editor sends:
//   28                    the unit answers 29: its version, the program that plays and its name
//   23 <module or 7F>     24: the values of a module, or of all modules, of the program that plays
//   5C / 5E / 64          5D links / 5F LFOs / 65 input level sources of the program that plays; 5D, 5F and 65 also set them
//   18 <module> <number> <value>, 24 1 <module> <module> <count> <values>, 5A <name>    change the program that plays
//   5B <n>                the unit stores the program that plays as user program n and loads it
//   01 <n> <0 user, 1 factory>   42: a stored program; 42 also writes one into user memory
//   13 <module or FF> <n> 14: a user preset of a module, or (FF) of the whole preamp; 14 also writes one
//   06 a19-16 a15 a14-8 a7 a6-0 n    memory read, answered with 10
//   11                    12: the settings; 12 also sets them. It also goes before links to a footswitch: they change the settings
// and program changes. Never sent: 02 (memory write), 20-22 (restart, factory reset), 30, 40, 41, 47 (sound processor), 48 (all
// memory), 55 (key presses).
import * as P from './digitech-rp20-program.js';
import { MODULES, PRESET_AT, PREAMP_PRESETS, PREAMPS } from './digitech-rp20-fw.js';

const { AT, START, OUT, TONE, EFFECT, LINKS, OWN, FREE } = P;
export const UNIT = 'RP-20', PRODUCT = 0x4b, N = 100;
const HDR = [0xf0, 0x00, 0x00, 0x10];
const FACTORY = { table: 0x61397, data: 0x616b7 }, USER = { table: 0x8d0ad, data: 0x8d3c9 }; // offsets of the programs, the records
const u32 = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24);

// ------------------------------------------------------------------ messages
export const pairs = (a) => Array.from(a).flatMap((v) => [(v >> 7) & 1, v & 0x7f]);
const unpairs = (a) => Array.from({ length: a.length >> 1 }, (_, i) => ((a[2 * i] & 1) << 7) | (a[2 * i + 1] & 0x7f));
export const isRP20 = (r) => r?.[0] === 0xf0 && r.length > 7 && r[1] === 0 && r[2] === 0 && r[3] === 0x10 && r[5] === PRODUCT;
export const msg = (ch, cmd, body = []) => Uint8Array.from([...HDR, (ch || 0) & 15, PRODUCT, cmd, ...body, 0xf7]);
export const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const addr = (p) => [(p >> 16) & 15, (p >> 15) & 1, (p >> 8) & 127, (p >> 7) & 1, p & 127];
const unaddr = (b) => (b[0] << 16) | (b[1] << 15) | (b[2] << 8) | (b[3] << 7) | b[4];
export const programChange = (n, ch) => Uint8Array.of(0xc0 | (ch & 15), n & 0x7f);
export const SYS = 1287;                    // the settings without their version (1.1)
export function parse(raw) {
  if (!isRP20(raw) || raw[raw.length - 1] !== 0xf7) return null;
  const ch = raw[4] & 15, b = Array.from(raw.slice(7, -1)), cmd = raw[6], u = unpairs(b), other = { kind: 'other', ch, cmd };
  switch (cmd) {
    case 0x01: return u.length === 2 ? { kind: 'askProgram', ch, n: u[0], bank: u[1] ? 1 : 0 } : other;
    case 0x06: return b.length === 6 ? { kind: 'read', ch, at: unaddr(b), n: b[5] } : other;
    case 0x10: return { kind: 'memory', ch, at: unaddr(b), n: b[5], data: unpairs(b.slice(6)) };
    case 0x11: return { kind: 'askSettings', ch };
    case 0x12: return u.length === SYS + 2 && u[0] === 1 && u[1] === 1 ? { kind: 'settings', ch, data: u.slice(2) } : other;
    case 0x13: return u.length === 2 ? { kind: 'askPreset', ch, id: u[0], n: u[1] } : other;
    case 0x14: return u.length >= 4 && u[2] === 1 && u.length === 4 + u[3] ? { kind: 'preset', ch, id: u[0], n: u[1], data: u.slice(4) } : other;
    case 0x18: return u.length === 3 ? { kind: 'value', ch, module: u[0], param: u[1], value: u[2] } : other;
    case 0x23: return u.length === 1 ? { kind: 'askModule', ch, module: u[0] } : other;
    case 0x24: { // one module (the unit's answer names the count of all modules, a message that sets one has 1 there), or 7F: all
      const one = u[1] !== 0x7f, mods = []; let i = 2; if (one) i = 1; for (let q = 0; q < (one ? 1 : u[0]); q++) { const [module, id, len, at] = one ? [u[i], u[i + 1], u[i + 2], i + 3] : [q, u[i], u[i + 1], i + 2]; if (!(at + len <= u.length)) return other; mods.push({ module, id, values: u.slice(at, at + len) }); i = at + len; }
      return { kind: 'modules', ch, mods, sets: one && u[0] === 1 };
    }
    case 0x28: return { kind: 'askName', ch };
    case 0x29: return { kind: 'name', ch, version: u.slice(1, 3), n: u[5], name: String.fromCharCode(...u.slice(6).filter((c) => c >= 32 && c < 127)).trimEnd() };
    case 0x42: { const d = u.length > 7 && u[2] === 2 && u[1] < N ? P.decode(u.slice(5)) : null; return d ? { kind: 'program', ch, bank: u[0] ? 1 : 0, n: u[1], data: d } : other; }
    case 0x5a: return { kind: 'setName', ch, name: String.fromCharCode(...b.filter((c) => c >= 32 && c < 127)).trimEnd() };
    case 0x5b: return u.length === 1 ? { kind: 'store', ch, n: u[0] } : other;
    case 0x5c: return { kind: 'askLinks', ch }; case 0x5e: return { kind: 'askLfo', ch }; case 0x64: return { kind: 'askDyn', ch };
    case 0x5d: return u.length === 9 * LINKS ? { kind: 'links', ch, data: u } : other;
    case 0x5f: return u.length >= 18 ? { kind: 'lfo', ch, data: u } : other;
    case 0x65: return u.length >= 76 ? { kind: 'dyn', ch, data: u } : other;
    default: return other;
  }
}
export const isRequest = (raw) => /^(ask|read$)/.test(parse(raw)?.kind || '');
export const readMessage = (p, n, ch) => msg(ch, 0x06, [...addr(p), n]);
export const askPreset = (id, n, ch) => msg(ch, 0x13, pairs([id, n]));

// ---- the program that plays, message by message
/** The unit's number of a module of the object: effects from 8, then output and tone. */
export const unitModule = (d, m) => (m >= EFFECT ? 8 + m - EFFECT : m >= OUT ? 8 + P.configOf(d).sizes.length + m - OUT : m);
const objModule = (d, u) => { const n = P.configOf(d).sizes.length; return u < 8 ? u : u < 8 + n ? EFFECT + u - 8 : u - 8 - n + OUT; };
export const valueMessage = (d, m, p, v, ch) => msg(ch, 0x18, pairs([unitModule(d, m), p, v]));
export const onMessage = (d, k, ch) => valueMessage(d, EFFECT + k, 0, P.value(d, k, 0), ch);
/** All values of a module, and its preset after them while the editor does not know what the preset holds. */
export function moduleMessages(d, m, ch) {
  const u = unitModule(d, m); let v, preset = null;
  if (m >= EFFECT) { const k = m - EFFECT, o = P.slotAt(k), e = P.moduleOf(d, k), ok = P.known(d, k), pr = d[o + 2]; v = [d[o + 1], d[o], ok ? pr : OWN, ...e.params.map((p) => (ok ? P.value(d, k, p.p) : P.neutral(p, e)))]; if (!e.presets.length) v[2] = OWN; if (!ok) preset = [2, pr]; } else {
    v = P.PREAMP[m].rows.map((r) => P.row(d, r.row)); if (m < 7 && !P.preKnown(d, m)) { preset = [1, v[1]]; v[1] = OWN; }
  }
  return [msg(ch, 0x24, pairs([1, u, u, v.length, ...v])), ...(m >= EFFECT ? [onMessage(d, m - EFFECT, ch)] : []), ...(preset ? [valueMessage(d, m, ...preset, ch)] : [])];
}
export function linkMessage(d, ch) {
  const out = []; for (const x of P.linksOf(d)) out.push(...(x.source === FREE ? [0, FREE, 0, 0, FREE, 0, 0, 0, 0] : [1, x.source, 0, P.rowOf(d, x), FREE, x.max & 255, x.max >> 8, x.min & 255, x.min >> 8]));
  return msg(ch, 0x5d, pairs(out));
}
/** No links: before new values go out, so that a source of the program before does not move them. */
export const noLinks = (ch) => msg(ch, 0x5d, pairs(Array.from({ length: LINKS }, () => [0, FREE, 0, 0, FREE, 0, 0, 0, 0]).flat()));
export const lfoMessage = (d, ch) => msg(ch, 0x5f, pairs([0, 1].flatMap((q) => [...d.slice(AT.lfo + 3 * q, AT.lfo + 3 * q + 3), 0, 0, 0, 0, 0, 0])));
export const dynMessage = (d, ch) => msg(ch, 0x65, pairs([0, 1].flatMap((q) => { const [on, hi, lo, attack, release, hold] = d.slice(AT.dyn + 6 * q, AT.dyn + 6 * q + 6); return [on, 0, hi, lo, attack, release, 0, hold, ...new Array(30).fill(0)]; })));
export const nameMessage = (d, ch) => msg(ch, 0x5a, [...d.slice(AT.name, AT.name + P.NAME), 0]);
export const storeMessage = (n, ch) => msg(ch, 0x5b, pairs([n]));
/** An effect as a new configuration leaves it: Thru, on, untouched. */
const untouched = (d, k) => { const e = P.moduleOf(d, k); return e.short === 'Thru Module' && d[P.slotAt(k) + 2] === 0 && P.value(d, k, 0) === 1 && e.params.every((p) => P.value(d, k, p.p) === P.neutral(p, e)); };
/** Configuration, output, tone and effects: what a new configuration needs, whose effects are all Thru at first. */
export const placeMessages = (d, ch) => [valueMessage(d, 7, 0, d[AT.config], ch), ...[OUT, TONE].flatMap((m) => moduleMessages(d, m, ch)), ...P.configOf(d).sizes.flatMap((_z, k) => (untouched(d, k) ? [] : moduleMessages(d, EFFECT + k, ch)))];
/** The messages that make the unit play program d; its memory stays as it is. */
export function playMessages(d, ch) {
  if (d[AT.whole] !== OWN) throw new Error('This program uses a preamp preset whose values the editor does not know yet. Click Read preset values first.');
  const value = (p) => valueMessage(d, 7, p, P.row(d, START[7] + p), ch);
  const [config, ...places] = placeMessages(d, ch);
  return [config, noLinks(ch), ...[0, 1, 2, 3, 4, 5, 6].flatMap((m) => moduleMessages(d, m, ch)), value(1), value(2), ...places, lfoMessage(d, ch), dynMessage(d, ch), linkMessage(d, ch), nameMessage(d, ch)];
}
/** Put one of these messages into d (a file, the simulator, what the unit answers). */
export function apply(d, m) {
  const set = (u, p, v) => { const o = objModule(d, u);
    if (o === 7 && p === 0) { if (P.CONFIGS[v]) { d[AT.config] = v; d.fill(0, AT.fx, AT.links); P.configOf(d).sizes.forEach((z, k) => P.setAlgorithm(d, k, P.thru(z))); for (let l = 0; l < LINKS; l++) P.clearLink(d, l); } } else if (o >= EFFECT) { const k = o - EFFECT, a = P.slotAt(k); if (p === 0) d[a + 1] = v; else if (p === 1) P.setAlgorithm(d, k, v); else if (p === 2) { d[a + 2] = v; if (v !== OWN) d[a + 3] = 0; } else { P.setValue(d, k, p, v); d[a + 2] = OWN; } } else if (o <= TONE && P.PREAMP[o].rows[p]) { P.setRow(d, START[o] + p, v); if (p === 1 && P.hasPresets(o)) P.setPreKnown(d, o, v === OWN); else if (p > 1 && o < 7 && P.hasPresets(o)) P.setRow(d, START[o] + 1, OWN); if (o === OUT && p === 1) P.setRow(d, START[OUT], 100 - v); }
    P.fixWet(d); };
  switch (m?.kind) {
    case 'value': set(m.module, m.param, m.value); break;
    case 'modules': for (const x of m.mods) { const o = objModule(d, x.module); if (o === 7) { if (x.values[0] !== d[AT.config]) set(7, 0, x.values[0]); set(7, 1, x.values[1]); set(7, 2, x.values[2]); } else if (o >= EFFECT) { const k = o - EFFECT, a = P.slotAt(k); if (P.ALG[P.configOf(d).sizes[k]][x.values[1]]) { d.fill(0, a, a + P.SLOT); d[a] = x.values[1]; d[a + 1] = x.values[0]; d[a + 2] = P.moduleOf(d, k).presets.length ? x.values[2] : OWN; d[a + 3] = 1; P.moduleOf(d, k).params.forEach((p, i) => P.setValue(d, k, p.p, x.values[3 + i] ?? 0)); } } else if (o <= TONE) { x.values.forEach((v, p) => { if (P.PREAMP[o].rows[p]) P.setRow(d, START[o] + p, v); }); if (o < 7) P.setPreKnown(d, o, true); P.fixWet(d); } } break;
    case 'links': for (let l = 0; l < LINKS; l++) { const [on, source, , r, , a, b, c, e] = m.data.slice(9 * l, 9 * l + 9), t = P.placeOfRow(d, r); if (on && source !== FREE && t) P.setLink(d, l, { source, ...t, max: a | (b << 8), min: c | (e << 8) }); else P.clearLink(d, l); } break;
    case 'lfo': for (const q of [0, 1]) d.set(m.data.slice(9 * q, 9 * q + 3).map((v, i) => (i ? v : v ? 1 : 0)), AT.lfo + 3 * q); break;
    case 'dyn': for (const q of [0, 1]) { const x = m.data.slice(38 * q, 38 * q + 8); d.set([x[0] ? 1 : 0, x[2], x[3], x[4], x[5], x[7]], AT.dyn + 6 * q); } break;
    case 'setName': case 'name': P.setName(d, m.name); break;
    case 'askPreset': if (m.id === 0xff) d[AT.whole] = P.WHOLE.length + m.n; break;
    default: return false;
  }
  return true;
}

// ------------------------------------------------------------------ the unit
// target: the user program that Store writes; map: which program each received program change loads; mirror: the program that
// plays, as far as the editor made or read it: live changes go out only while the editor shows that program; primed: effects
// that already got a value since the program was loaded (the unit makes the first one 0). All of it holds for one connection.
// ways: how each footswitch of each bank works (Program, or one of the two kinds of Link), as last read; linked: what the links that the
// editor sent make of a footswitch; changed: footswitches these links changed, with the way they had. built: the last Send that was made.
export const unit = { target: 0, ok: false, map: null, mirror: null, primed: new Set(), ways: null, linked: new Set(), changed: new Map(), built: null };
let session; const watched = new WeakSet();
const forget = () => { unit.ok = false; unit.map = unit.mirror = unit.ways = unit.built = null; unit.primed.clear(); unit.linked.clear(); unit.changed.clear(); };
export const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } };
function watch(g) {
  if (!g?.transport?.on || watched.has(g)) return;
  watched.add(g);
  const off = g.transport.on('connection', () => { const was = unit.mirror; forget(); if (was) g.emit?.('refresh'); });
  // the unit loads its stored program again when settings, a user preset or that program arrive, and another one from its footswitches
  const lost = g.transport.on('traffic', (e) => {
    if (!e?.data) return; if (seen(e.dir, e.data)) g.emit?.('refresh'); if (!unit.mirror) return; const k = e.dir === 'out' ? parse(e.data)?.kind : (e.data[0] & 0xf0) === 0xc0 ? 'change' : '';
    if (['settings', 'preset', 'program', 'change'].includes(k) && (e.dir === 'out' || k === 'change')) { unit.mirror = null; unit.primed.clear(); g.emit?.('refresh'); }
  });
  g.on?.('destroyed', () => { forget(); off?.(); lost?.(); });
}
/** After the end of a settings or program answer the unit loses a message for up to 100 ms (measured). wait: for the emulator check. */
export const timing = { after: 200, wait: (ms) => new Promise((ok) => { setTimeout(ok, ms); }) };
export async function request(api, bytes, want, timeout = 6000) {
  const once = () => api.g.client.request(bytes, { match: (_m, raw) => { const m = parse(raw); return !!m && want(m); }, timeout });
  const r = await once().catch((e) => { if (e?.cancelled) throw e; return once(); }), raw = r.raw ?? r; // a busy unit now and then loses a message: ask again once
  if (['program', 'settings'].includes(parse(raw)?.kind)) await timing.wait(timing.after); return raw;
}
export const ask = async (api, bytes, want, timeout) => parse(await request(api, bytes, want, timeout));
export async function memory(api, at, n) {
  const out = [];
  for (let o = 0; o < n; o += 100) { const len = Math.min(100, n - o); out.push(...(await ask(api, readMessage(at + o, len, chOf(api.ctx)), (m) => m.kind === 'memory' && m.at === at + o && m.data.length === len)).data); }
  return out;
}
/** Which OS the unit has: another one is refused, its modules and addresses would differ. */
export async function info(api) {
  same(api.ctx); watch(api.g); if (unit.ok) return;
  const m = await ask(api, msg(chOf(api.ctx), 0x28), (x) => x.kind === 'name');
  if (m.version[0] !== 1 || m.version[1] !== 0x50) throw new Error(`This unit has OS ${m.version[0]}.${m.version[1].toString(16).padStart(2, '0')}; this editor is made for OS 1.50.`);
  unit.ok = true;
}

// ---- the values of presets: built-in ones stand in the unit's OS, user ones come with 13h
/** Where the preset of effect k (or preamp module m, or the whole preamp) is: {at, n} in memory, or {id, slot} of a user one. */
export function presetPlace(d, w) {
  if (w === 'whole') return d[AT.whole] < P.WHOLE.length ? { at: PREAMPS.at + 78 * d[AT.whole], n: 78 } : { id: 0xff, slot: d[AT.whole] - P.WHOLE.length };
  if (w < 7) { const v = P.row(d, START[w] + 1), n = P.PREAMP[w].rows.length - 2, base = P.builtIn(w); return v < base ? { at: PREAMP_PRESETS[w].at + v * (n + 2), n } : { id: 0x80 + w, slot: v - base, n }; }
  const k = w - EFFECT, e = P.moduleOf(d, k), v = d[P.slotAt(k) + 2], n = e.params.length;
  return v < e.presets.length ? { at: PRESET_AT[e.index] + v * (n + 2), n } : { id: MODULES[e.index][1], slot: v - e.presets.length, n };
}
/** The modules whose preset values the editor does not have yet: 'whole', 0-6, EFFECT + k. */
export function waiting(d) {
  const effects = P.configOf(d).sizes.map((_z, k) => EFFECT + k).filter((m) => !P.known(d, m - EFFECT));
  return [...(d[AT.whole] !== OWN ? ['whole'] : [0, 2, 3, 4, 5, 6].filter((m) => !P.preKnown(d, m))), ...effects];
}
export function fill(d, w, values) { if (w === 'whole') P.fillWhole(d, values); else if (w < 7) P.fillPre(d, w, values); else P.fillFx(d, w - EFFECT, values); }
/** The values in a user preset's answer: 10 bytes of name first (the whole preamp: all 78 bytes); null when the place is empty. */
const userValues = (x, data) => (x.id === 0xff ? (data.length === 78 && data[0] ? data : null) : data.length === x.n + 10 ? data.slice(10) : null);
export const presetRequest = (d, w, ch) => { const x = presetPlace(d, w); return x.at ? readMessage(x.at, x.n, ch) : askPreset(x.id, x.slot, ch); };
/** Read the values of every preset in d. An empty user preset: the values stay as they are, with a note in the result's list. */
export async function readPresets(api, d) {
  await info(api);
  for (const w of waiting(d)) {
    const x = presetPlace(d, w);
    if (x.at) fill(d, w, await memory(api, x.at, x.n)); else {
      const v = userValues(x, (await ask(api, askPreset(x.id, x.slot, chOf(api.ctx)), (m) => m.kind === 'preset' && m.id === x.id && m.n === x.slot)).data);
      if (v) fill(d, w, v); else if (w === 'whole') { d[AT.whole] = OWN; d[AT.known] = 0; } else if (w < 7) { P.setRow(d, START[w] + 1, OWN); P.setPreKnown(d, w, true); } else { const k = w - EFFECT, o = P.slotAt(k), on = d[o + 1], links = d.slice(AT.links, AT.lfo); P.setAlgorithm(d, k, d[o]); d[o + 1] = on; d.set(links, AT.links); }
    }
  }
  return d;
}
/** The answer to a preset's request, put into every module of d that waits for it: a new object, or null. */
export function receive(raw, d) {
  const m = parse(raw); if (!d || (m?.kind !== 'memory' && m?.kind !== 'preset')) return null;
  const hit = waiting(d).filter((w) => { const x = presetPlace(d, w); return m.kind === 'memory' ? x.at === m.at && x.n === m.data.length : x.id === m.id && x.slot === m.n && !!userValues(x, m.data); }); if (!hit.length) return null;
  const was = isLive(null, d), next = Uint8Array.from(d); for (const w of hit) fill(next, w, m.kind === 'memory' ? m.data : userValues(presetPlace(d, w), m.data));
  if (was) unit.mirror = Uint8Array.from(next);
  return next;
}

// ---- reading
export async function readProgram(api, bank, n, presets = true) {
  await info(api);
  const m = await ask(api, msg(chOf(api.ctx), 0x01, pairs([n, bank])), (x) => x.kind === 'program' && x.n === n, 8000);
  return presets ? readPresets(api, m.data) : m.data;
}
/** The program that plays, with every change made on the unit. */
export async function readPlaying(api, { switches = true } = {}) {
  await info(api); if (switches && !unit.ways) await readSettings({ ...api, data: null }).catch((e) => { if (e?.cancelled) throw e; unit.ways = null; }); // once for each connection (6 s); without them the question before Send says so
  const ch = chOf(api.ctx), head = await ask(api, msg(ch, 0x28), (m) => m.kind === 'name'), all = await ask(api, msg(ch, 0x23, pairs([0x7f])), (m) => m.kind === 'modules' && m.mods.length > 9, 10000);
  const cfg = P.CONFIGS[all.mods[7].values[0]]; if (!cfg || cfg.sizes.length !== all.mods.length - 10) throw new Error('The unit did not send a whole program. Read it again.');
  const d = P.make(cfg.v, head.name); apply(d, all);
  apply(d, await ask(api, msg(ch, 0x5c), (m) => m.kind === 'links')); apply(d, await ask(api, msg(ch, 0x5e), (m) => m.kind === 'lfo')); apply(d, await ask(api, msg(ch, 0x64), (m) => m.kind === 'dyn'));
  unit.mirror = Uint8Array.from(d); unit.primed.clear(); return d;
}
export async function readNames(api, bank, onName, stop) {
  await info(api); const f = await memory(api, FACTORY.table, 4 * N), u = bank ? null : await memory(api, USER.table, 4 * N);
  for (let i = 0; i < N && !stop?.(); i++) {
    const own = u && u32(u, 4 * i) !== -1, r = await memory(api, own ? USER.data + u32(u, 4 * i) + 3 : FACTORY.data + u32(f, 4 * i) + 3, P.NAME), e = r.indexOf(0);
    onName(i, String.fromCharCode(...(e < 0 ? r : r.slice(0, e)).filter((c) => c >= 32 && c < 127)).trim());
  }
}
/** The user places that hold a program of their own (the others play their factory program). */
export async function storedPlaces(api) { await info(api); const u = await memory(api, USER.table, 4 * N); return Array.from({ length: N }, (_, i) => i).filter((i) => u32(u, 4 * i) !== -1); }

// ------------------------------------------------------------------ footswitches
// A link to a footswitch (5Dh) also changes, in the settings memory, how that footswitch works in the bank in use: Program becomes Link. The
// unit does not say which bank is in use, so the settings are read before such links go, and again before they are put back.
const MERGE = 'The unit took no settings, because its MIDI merge is on. Switch it off on the unit (Utility key), then send again.';
export const WAYS = ['Program', 'Link, on and off', 'Link, while held'];
const waysOf = (s) => Array.from({ length: BANKS * SWITCHES }, (_, i) => (s[S.switches + 3 * i + 1] >> 5) & 3);
const pairOf = (source) => (source >= 159 && source < 169 ? `${source - 159}:1` : source >= 169 && source < 179 ? `${source - 169}:2` : null);
const pairsIn = (sources) => [...new Set(sources.map(pairOf).filter(Boolean))].sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
/** The footswitches that the links of d use: 'footswitch:way' (footswitch from 0). */
export const pairsOf = (d) => pairsIn(P.linksOf(d).map((x) => x.source));
const pairsSent = (m) => pairsIn(Array.from({ length: LINKS }, (_, l) => (m.data[9 * l] ? m.data[9 * l + 1] : FREE)));
/** Banks where the footswitch of a pair works in another way now. */
const otherBanks = (pair) => { const [i, w] = pair.split(':').map(Number); return Array.from({ length: BANKS }, (_, b) => b).filter((b) => unit.ways?.[b * SWITCHES + i] !== w); };
/** The settings request that must go before the links of d, when they link a footswitch the editor has not linked in this session. */
export const readBefore = (d, ch, always = false) => (pairsOf(d).some((x) => always || !unit.linked.has(x)) ? [msg(ch, 0x11)] : []);
/** The unit's settings, as an answer brings them: what the links changed since the settings before is kept for "Put back". */
function noteSettings(s) {
  const now = waysOf(s); unit.map = mapOf(s);
  if (unit.ways) now.forEach((w, i) => { if (w === unit.ways[i]) return; const old = unit.changed.get(i) ?? unit.ways[i]; if (w !== old && unit.linked.has(`${i % SWITCHES}:${w}`)) unit.changed.set(i, old); else unit.changed.delete(i); });
  unit.ways = now;
}
/** A message that went out or came in. True: the page can change with it. */
export function seen(dir, raw) {
  if (!isRP20(raw)) return false; const m = parse(raw);
  if (dir === 'in') { if (m?.kind !== 'settings') return false; const n = unit.changed.size; noteSettings(m.data); return unit.changed.size !== n; }
  if (m?.kind === 'settings') { unit.ways = waysOf(m.data); unit.linked.clear(); unit.changed.clear(); return true; }
  if (m?.kind === 'value' && m.module === 7 && !m.param && unit.built?.trial && unit.built.first === Array.from(raw).join()) { unit.mirror = unit.built.d; unit.primed = new Set([0, 1, 2, 3]); unit.built = null; return true; }
  if (m?.kind !== 'links') return false; const fresh = pairsSent(m).filter((x) => !unit.linked.has(x)); for (const x of fresh) unit.linked.add(x); return fresh.length > 0;
}
const listText = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
/** What the links do to the footswitches in the settings memory: a text for the question before a send, or ''. */
export function switchText(list, ctx) {
  same(ctx); const change = list.filter((x) => otherBanks(x).length); if (!change.length) return '';
  const what = change.map((x) => { const [i, w] = x.split(':').map(Number); return `footswitch ${i + 1} to "${WAYS[w]}"`; }), one = change.length === 1;
  return `The links also set ${listText(what)} in the settings memory of the ${UNIT}, in the footswitch bank in use. ${one ? 'It then loads no program.' : 'They then load no program.'} ${unit.ways ? `Put back footswitches sets ${one ? 'it' : 'them'} as before.`
    : `The editor could not read how ${one ? 'it is' : 'they are'} set now. It tries again when it sends; without an answer it cannot put ${one ? 'it' : 'them'} back.`}`;
}
export const switchQuestion = (d, ctx) => switchText(pairsOf(d), ctx);
/** The same for messages from a file. */
export function sendQuestion(msgs, ctx) {
  const u = unit.built; if (u && u.out === msgs && !u.trial) { u.trial = true; unit.mirror = u.mirror; unit.primed = u.primed; } // only asked about: it counts when it goes out
  const text = switchText([...new Set(msgs.map(parse).filter((m) => m?.kind === 'links').flatMap(pairsSent))], ctx); return text || null;
}
/** Can the footswitches differ from what they were before the links? */
export const canPutBack = () => unit.changed.size > 0 || (!!unit.ways && [...unit.linked].some((x) => otherBanks(x).length));
/** Read the settings, set the footswitches that links changed as they were, read them back. */
export async function putBack(api) {
  const old = await readSettings({ ...api, data: null }), list = [...unit.changed]; if (!list.length) { unit.linked.clear(); api.toast?.('No footswitch was changed.', 'good'); return false; }
  const text = list.map(([i, w]) => `bank ${Math.floor(i / SWITCHES) + 1}, footswitch ${(i % SWITCHES) + 1} to "${WAYS[w]}"`);
  if (!(await api.confirm('Put back footswitches', `Set ${listText(text)}? The ${UNIT} then loads its stored program again: changes that are not stored are lost.`, 'Put back'))) return false;
  const d = Uint8Array.from(old); for (const [i, w] of list) { const o = S.switches + 3 * i + 1; d[o] = (d[o] & 0x9f) | (w << 5); }
  if (old[S.merge]) throw new Error(MERGE); const linked = await writeSettings(api, old, d); api.toast?.(linked ? 'Written. A footswitch with a link in the program that plays works for that link.' : 'The footswitches are as they were.', 'good'); return true;
}

// ------------------------------------------------------------------ settings (12h without its version)
export const S = { channel: 0, transmit: 1, cabinet: 2, switches: 3, banks: 573, cursor: 896, map: 897, transmitMap: 1153, cursor2: 1154, out: 1155, sysex: 1283, merge: 1284, output: 1285, pedal: 1286 };
export const BANKS = 19, SWITCHES = 10, BANKNAME = 16;
export function initSettings() {
  const d = new Uint8Array(SYS + 1); for (let i = 0; i < BANKS * SWITCHES; i++) d.set([i % N, 0, 128], S.switches + 3 * i); // the last byte: the bank the page shows
  for (let b = 0; b < BANKS; b++) for (let i = 0; i < BANKNAME; i++) d[S.banks + 17 * b + i] = `Bank ${b + 1}`.charCodeAt(i) || 32;
  for (let i = 0; i < 128; i++) d.set([i < N ? 0 : 1, i % N], S.map + 2 * i); for (let i = 0; i < 128; i++) d[S.out + i] = i; d[S.output] = 1; d[S.pedal] = 128; return d;
}
export const settingsMessage = (d, ch) => msg(ch, 0x12, pairs([1, 1, ...d.slice(0, SYS)]));
const switchOk = (lo, hi) => { const w = lo | (hi << 8), n = w & 0x1fff; return (w >> 13) < 3 && (n < N || (n >= 400 && n < 400 + N)); };
const mapOk = (k, v) => (k < 2 ? v < N : k === 2 && v < 3);
/** What in these settings would stop the unit when it is used: a text, or ''. */
export function badSettings(d) {
  for (let i = 0; i < BANKS * SWITCHES; i++) { const o = S.switches + 3 * i; if (!switchOk(d[o], d[o + 1]) || d[o + 2] > 128) return `bank ${Math.floor(i / SWITCHES) + 1}, footswitch ${(i % SWITCHES) + 1}`; }
  for (let i = 0; i < 128; i++) if (!mapOk(d[S.map + 2 * i], d[S.map + 2 * i + 1])) return `received program change ${i + 1}`;
  if (d[S.channel] > 17 || d[S.transmit] > 15 || d[S.cabinet] > 2 || d[S.pedal] > 128 || d[S.sysex] > 16) return 'the MIDI settings';
  return '';
}
export const code = (bank, n) => bank * 256 + n;
const mapOf = (s) => Array.from({ length: 128 }, (_, i) => code(s[S.map + 2 * i], s[S.map + 2 * i + 1]));
export async function readSettings(api) { await info(api); const m = await ask(api, msg(chOf(api.ctx), 0x11), (x) => x.kind === 'settings', 12000); noteSettings(m.data); return Uint8Array.from([...m.data, api.data?.length === SYS + 1 ? api.data[SYS] : 0]); }
/** Read the settings, write what differs, read them back. The SysEx channel stays: another one would end the connection. */
export async function sendSettings(api) {
  const old = await readSettings(api), d = Uint8Array.from(api.data); for (const i of [S.sysex, S.cursor, S.cursor2]) d[i] = old[i]; d[SYS] = old[SYS];
  if (d.every((v, i) => v === old[i])) { api.toast?.('The unit has these settings already.', 'good'); return 0; }
  const bad = badSettings(d); if (bad) throw new Error(`Nothing was sent: ${bad} has a value that would stop the unit. Choose another one.`);
  api.toast?.((await writeSettings(api, old, d)) ? 'Settings written and read back. A footswitch with a link in the program that plays works for that link.' : 'Settings written and read back.', 'good'); return 1;
}
/** Write d and read it back. True: the program that loads again set a footswitch for its link. */
async function writeSettings(api, old, d) {
  const changed = new Map(unit.changed), linked = new Set(unit.linked); unit.mirror = null; unit.primed.clear(); await api.g.client.send(settingsMessage(d, chOf(api.ctx))); unit.linked.clear(); const now = await readSettings(api);
  // a link to a footswitch in the program that loads again sets how that footswitch works
  const type = (i) => i >= S.switches && i < S.banks && (i - S.switches) % 3 === 1, off = now.map((v, i) => (v === d[i] ? 0 : type(i) && !((v ^ d[i]) & 0x9f) && v & 0x60 && d[i] & 0x60 ? 1 : 2)); // (between the two kinds of link only)
  if (off.includes(2)) { unit.changed = changed; unit.linked = linked; } else unit.changed.clear();
  if (off.includes(2)) throw new Error(old[S.merge] ? MERGE : 'The unit did not take every setting. Read them again and check.');
  return off.includes(1);
}

// ---- playing: a program change goes through the unit's program map
export const changeFor = (bank, n) => (unit.map ? unit.map.indexOf(code(bank, n)) : -1);
export async function play(api, bank, n, d = null) {
  same(api.ctx); if (!unit.map) await readSettings({ ...api, data: null }); const pc = changeFor(bank, n); unit.mirror = null; unit.primed.clear();
  if (pc < 0) throw new Error(`No program change loads ${bank ? 'factory' : 'user'} program ${n + 1}: give it a place in the program map (Settings page).`);
  api.send([programChange(pc, chOf(api.ctx))]); if (d) unit.mirror = Uint8Array.from(d);
}
/** The messages that make the unit play d; with n also those that store it as user program n. */
export function write(d, n, ctx) {
  same(ctx); const ch = chOf(ctx), play = playMessages(d, ch), out = [...readBefore(d, ch, true), ...play, ...(n === null ? [] : [storeMessage(n, ch)])], copy = Uint8Array.from(d);
  unit.built = { out, d: copy, first: Array.from(play[0]).join(), mirror: unit.mirror, primed: unit.primed, trial: false }; unit.mirror = copy; unit.primed = new Set([0, 1, 2, 3]); return out;
}
// Measured with the OS in the emulator, from the message to the unit's own "done", with every kind of program playing: a value up to 0.8 s,
// a new configuration 2.1 s, a preset 2.6 s, all values of a preamp module 2-4.1 s, of an effect 5-11.5 s, storing 4 s, settings or a user preset 3.2 s, a program message
// up to 9 s, a program change 6 s. A message that comes earlier is lost.
const sourcesRun = () => !!unit.mirror && [AT.lfo, AT.lfo + 3, AT.dyn, AT.dyn + 6].some((i) => unit.mirror[i]); // an LFO moves values all the time
// Links: 0.2 s, but 4.2 s when a link with a running source (LFO, input level) goes away or changes, or when any other link goes away or gets
// another source or target while such a source runs.
const linksGap = { now: null, spots: null, gap: 0 }, RUNS = new Set([138, 139, 148, 149]);
function afterLinks(data) {
  const used = Array.from({ length: LINKS }, (_, l) => data.slice(9 * l, 9 * l + 9)).filter((x) => x[0]), now = used.filter((x) => RUNS.has(x[1])).map((x) => x.join()), key = data.join();
  const spots = used.map((x) => x.slice(0, 5).join()), left = !!linksGap.now?.length && !!linksGap.spots?.some((x) => !spots.includes(x));
  if (linksGap.key !== key) Object.assign(linksGap, { gap: !linksGap.now || linksGap.now.some((x) => !now.includes(x)) || left ? 4800 : data.some((v, i) => i % 9 === 0 && v) ? 700 : 2000, now, spots, key }); return linksGap.gap;
}
const SETTINGS_GAP = 7500; // the answer takes the unit 5.8 s, then the pause after it
export function gapAfter(b) {
  if ((b[0] & 0xf0) === 0xc0) { linksGap.now = linksGap.key = null; return 7000; } if (!isRP20(b)) return 0; const m = parse(b);
  if (['program', 'settings', 'preset', 'store'].includes(m?.kind) || (m?.kind === 'value' && m.module === 7 && !m.param)) linksGap.now = linksGap.key = null; // links of a program the editor may not know
  switch (m?.kind) {
    case 'value': return m.module === 7 ? (m.param ? 900 : 2800) : m.param === (m.module < 7 ? 1 : 2) && m.module !== 1 ? 3500 : m.module > 7 && !m.param ? 2500 : sourcesRun() ? 900 : 500;
    case 'modules': { const u = m.mods[0].module; return u === 3 || u === 5 ? 5000 : u === 2 || u === 4 ? 3800 : u < 8 ? 2800 : unit.mirror && u >= 8 + P.configOf(unit.mirror).sizes.length ? 2800 : 13000; }
    case 'program': return 10000; case 'store': return 5000; case 'settings': case 'preset': return 4500; case 'links': return afterLinks(m.data); case 'lfo': case 'dyn': case 'setName': return 800; case 'askSettings': return SETTINGS_GAP;
    default: return 0;
  }
}

// ------------------------------------------------------------------ live changes
const differs = (d, spans) => { const m = unit.mirror; if (!m) return true; for (let i = 0; i < P.SIZE; i++) if (d[i] !== m[i] && !spans.some(([a, n]) => i >= a && i < a + n)) return true; return false; };
export const isLive = (ctx, d = ctx?.data?.program) => { if (ctx) same(ctx); return !!d && !differs(d, []); };
/** The unit makes the first value an effect gets after a program was loaded 0: give it one that is 0, or On twice. */
function prime(d, k, ch) {
  if (unit.primed.has(k)) return []; unit.primed.add(k); const e = P.moduleOf(d, k), z = e.params.find((p) => !p.hidden && !p.time && P.value(d, k, p.p) === 0 && P.minOf(p) === 0);
  return z ? [valueMessage(d, EFFECT + k, z.p, 0, ch)] : [onMessage(d, k, ch), onMessage(d, k, ch)];
}
/** p.live(d, was) -> {spans: bytes it changes, k: effect it changes, wait: module whose preset is read, build(ch)}. */
export function sendParam(p, _v, d, ctx) {
  same(ctx); unit.built = null; const how = p?.live?.(d, unit.mirror); if (!how) return null; const ch = chOf(ctx), out = [];
  if (!differs(d, how.spans)) { const list = how.build(ch); if (how.k !== undefined && list.length) out.push(...prime(unit.mirror, how.k, ch)); out.push(...list); if (how.fresh) for (const k of how.fresh) unit.primed.add(k); unit.mirror = Uint8Array.from(d); }
  if (how.wait !== undefined && unit.ok && waiting(d).includes(how.wait)) out.push(presetRequest(d, how.wait, ch));
  return out.length ? out : null;
}
// ------------------------------------------------------------------ simulator
export function simulate() {
  const mem = new Map(), le = (v, n) => Array.from({ length: n }, (_, i) => (v >> (8 * i)) & 255), set = (at, b) => b.forEach((v, i) => mem.set(at + i, v));
  // presets of our own: neutral values, the first level a little lower with each one
  P.MODS.forEach((e, a) => e.presets.forEach((_t, n) => set(PRESET_AT[a] + n * (e.params.length + 2), e.params.map((p) => (/^fx:lvl$/i.test(p.name) ? Math.max(20, 80 - 5 * n) : P.neutral(p, e))))));
  for (const m of [0, 2, 3, 4, 5, 6]) for (let n = 0; n < P.builtIn(m); n++) set(PREAMP_PRESETS[m].at + n * P.PREAMP[m].rows.length, P.PREAMP[m].rows.slice(2).map((r) => r.start));
  const demo = Array.from({ length: N }, (_, i) => { const d = P.make(i % P.CONFIGS.length, `Demo ${i + 1}`); P.configOf(d).sizes.forEach((z, k) => { P.setAlgorithm(d, k, (i + 7 * k + 1) % P.ALG[z].length); if (k % 2 && P.moduleOf(d, k).presets.length) { const o = P.slotAt(k); d[o + 2] = 0; fill(d, EFFECT + k, P.moduleOf(d, k).params.map((p) => mem.get(PRESET_AT[P.moduleOf(d, k).index] + p.i))); } }); return d; });
  set(FACTORY.table, demo.flatMap((_d, i) => le(i * 32, 4))); demo.forEach((d, i) => set(FACTORY.data + 32 * i + 3, [...d.slice(AT.name, AT.name + P.NAME), 0]));
  const user = new Map(), presets = new Map(), st = { mem, user, presets, footBank: 0, settings: initSettings(), playing: Uint8Array.from(demo[0]), n: 0, bank: 0 };
  const layout = () => { set(USER.table, Array.from({ length: N }, (_, i) => (user.has(i) ? le(i * 32, 4) : [255, 255, 255, 255])).flat()); for (const [i, d] of user) set(USER.data + 32 * i + 3, [...d.slice(AT.name, AT.name + P.NAME), 0]); }; layout();
  const held = (bank, n) => (bank ? demo[n] : user.get(n) || demo[n]);
  /** Our own shortest record: no tables for the sound processor. */
  const record = (d) => {
    const c = P.configOf(d), R = (r) => P.row(d, r), out = [c.rec, ...Array.from(P.nameOf(d), (x) => x.charCodeAt(0)), 0], on = (r, s, m = 1) => (R(r) & m) << s, s = START;
    out.push(on(s[0], 0) | on(s[1], 1) | on(s[2], 2, 3) | on(s[3], 4) | on(s[4], 5, 3) | on(s[5], 7), on(s[6], 0) | on(s[OUT] + 3, 1) | c.sizes.reduce((v, _z, k) => v | ((P.value(d, k, 0) ? 1 : 0) << (3 + k)), 0), c.sizes.length + 1, ...c.order.map((k) => MODULES[P.moduleOf(d, k).index][1]), 0x64);
    out.push(0, 0, 0, 0, 0, 0, 0, 0, 0, 0); const v = [OWN], rows = (a, n) => Array.from({ length: n }, (_, i) => R(a + i));
    for (let m = 0; m < 7; m++) if (m === 1) v.push(...rows(s[1] + 1, 2)); else v.push(R(s[m] + 1), ...(R(s[m] + 1) === OWN ? rows(s[m] + 2, P.PREAMP[m].rows.length - 2) : []));
    v.push(R(s[7]), R(s[7] + 1), R(s[7] + 2), 0, 0, R(s[OUT]), R(s[OUT] + 2), R(s[OUT] + 4), R(s[OUT] + 5), ...rows(s[TONE], 5));
    for (const k of c.order) { const e = P.moduleOf(d, k), p = d[P.slotAt(k) + 2]; v.push(p, ...(p === OWN ? e.params.map((x) => P.value(d, k, x.p)) : [])); }
    const L = P.linksOf(d).filter((x) => x.source !== FREE); out.push(v.length, ...v, L.length, ...L.flatMap((x) => { const held = x.source >= 169 && x.source < 179 ? 1 : 0; return [x.source - 10 * held, P.rowOf(d, x), x.max & 255, x.max >> 8, x.min & 255, x.min >> 8, held]; }), 2);
    for (const q of [0, 1]) { const [o, w, sp] = d.slice(AT.lfo + 3 * q); out.push((o << 7) | w, sp, 0, 0, 0); } out.push(2);
    for (const q of [0, 1]) { const [o, a, b, at, re, ho] = d.slice(AT.dyn + 6 * q); out.push(o << 7, a, b, at, re, 0, ho, ...new Array(16).fill(0)); } out.push(0, 0); return out;
  };
  const load = (bank, n) => { st.playing = Uint8Array.from(held(bank, n)); st.bank = bank; st.n = n; };
  return {
    state: st, record,
    handle(m0) {
      const s = st.settings, d = st.playing;
      if ((m0[0] & 0xf0) === 0xc0) { if (s[S.channel] === 16 || s[S.channel] === (m0[0] & 15)) { const k = s[S.map + 2 * m0[1]], v = s[S.map + 2 * m0[1] + 1]; if (k < 2) load(k, v); } return []; }
      if (m0[0] !== 0xf0) return null; const m = parse(m0); if (!m || m.ch !== s[S.sysex]) return []; const out = (cmd, body) => [msg(m.ch, cmd, body)];
      const values = (u) => { const o = objModule(d, u); return o >= EFFECT ? (P.moduleOf(d, o - EFFECT) ? [P.value(d, o - EFFECT, 0), d[P.slotAt(o - EFFECT)], d[P.slotAt(o - EFFECT) + 2], ...P.moduleOf(d, o - EFFECT).params.map((p) => P.value(d, o - EFFECT, p.p))] : null) : P.PREAMP[o] ? P.PREAMP[o].rows.map((r) => P.row(d, r.row)) : null; };
      const count = 10 + P.configOf(d).sizes.length;
      switch (m.kind) {
        case 'askName': return out(0x29, pairs([0x20, 1, 0x50, 4, st.bank, st.n, ...Array.from(P.nameOf(d), (c) => c.charCodeAt(0)), 0]));
        case 'askModule': if (m.module === 0x7f) return out(0x24, pairs([count, 0x7f, ...Array.from({ length: count }, (_, u) => { const v = values(u); return [u, v.length, ...v]; }).flat()])); { const v = values(m.module); return v ? out(0x24, pairs([count, m.module, m.module, v.length, ...v])) : []; }
        case 'askLinks': return [linkMessage(d, m.ch)]; case 'askLfo': return [lfoMessage(d, m.ch)]; case 'askDyn': return [dynMessage(d, m.ch)];
        case 'read': return out(0x10, [...addr(m.at), m.n, ...pairs(Array.from({ length: m.n }, (_, i) => mem.get(m.at + i) ?? 0))]);
        case 'askProgram': { if (m.n >= N) return []; const r = record(held(m.bank, m.n)); return out(0x42, pairs([m.bank, m.n, 2, r.length & 255, r.length >> 8, ...r])); }
        case 'askPreset': { const v = presets.get(`${m.id}:${m.n}`) || (m.id === 0xff ? new Array(78).fill(0) : []); return out(0x14, pairs([m.id, m.n, 1, v.length, ...v])); }
        case 'preset': presets.set(`${m.id}:${m.n}`, m.data); load(st.bank, st.n); return [];
        case 'askSettings': return [settingsMessage(s, m.ch)];
        case 'settings': s.set(m.data); load(st.bank, st.n); return [];
        case 'program': if (!m.bank) { user.set(m.n, m.data); layout(); if (!st.bank && st.n === m.n) load(0, m.n); } return [];
        case 'store': if (m.n < N) { user.set(m.n, Uint8Array.from(d)); layout(); load(0, m.n); } return [];
        default: {
          if (m.kind === 'links') for (const x of pairsSent(m)) { const [i, way] = x.split(':').map(Number), o = S.switches + 3 * (st.footBank * SWITCHES + i) + 1; s[o] = (s[o] & 0x9f) | (way << 5); } // as the unit does
          apply(d, m); const w = waiting(d); for (const x of w) { const q = presetPlace(d, x); if (q.at) fill(d, x, Array.from({ length: q.n }, (_, i) => mem.get(q.at + i) ?? 0)); }
          return [];
        }
      }
    },
  };
}
