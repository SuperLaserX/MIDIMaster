// DigiTech Studio Quad (OS 1.01) and Studio 400 (OS 2.01): the editor, made for each of the two. The program itself is
// digitech-studio-program.js; tables: digitech-studio-fw.js; notes: docs/devices/digitech-studioquad.md.
//
// SysEx F0 00 00 10 <SysEx device channel - 1> <product: 46h Quad, 47h Studio 400> <command> ... F7. A byte travels as two:
// bit 7, then bits 6-0. The unit sends every message it gets back. What the editor sends:
//   00                               the unit answers 41 <address of its header, low byte first>
//   06 a19-16 a15 a14-8 a7 a6-0 n    memory read: 10 <the same address and n> <n bytes>
//   01 <0 user, 1 factory> <number>  the unit answers 42 with that program
//   42 <program>                     a program into user memory; the unit loads it when that number is playing
//   18 <module> <number> <value>     a value of the program that plays; the stored program stays as it is
//   24 1 <module> <module> <count> <values>  all values of one module of the program that plays, its algorithm too
//   11 / 13                          the unit answers 12 (settings) / 14 (input levels); both also set them
// and program changes. Never sent: 21 (restart), 22 (factory reset), 40 and 47 (sound processor), 48 (all memory: a wrong one
// clears it), 55 (key presses).
import { makeProgram, AT, SIZE, LINKS, NAME, CUSTOM, NO_LINK, MOD, ONLY, SOURCE, listOf } from './digitech-studio-program.js';
import { PRESET_AT } from './digitech-studio-fw.js';
import { blockChain } from './fx-blocks.js';
import { fxGenerator } from './fx-generator.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { startTransfer } from '../generic/dumpjob.js';

const HDR = [0xf0, 0x00, 0x00, 0x10];
const LOGICAL = 0x74000;            // where the OS's own (16-bit) RAM addresses stand in the memory SysEx addresses
const N = 100;                      // user programs, and as many factory programs
const u32 = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24);

/** opt: {id, name, kind ('quad' | 's400'), product, header, version (as in the header), os} */
export function makeStudio(opt) {
  const { name: UNIT, kind } = opt, P = makeProgram(kind), quad = kind === 'quad';
  const SYS = quad ? 259 : 265; // length of the settings without their version

  // ------------------------------------------------------------------ messages
  const pairs = (a) => Array.from(a).flatMap((v) => [(v >> 7) & 1, v & 0x7f]);
  const unpairs = (a) => Array.from({ length: a.length >> 1 }, (_, i) => ((a[2 * i] & 1) << 7) | (a[2 * i + 1] & 0x7f));
  const isStudio = (r) => r?.[0] === 0xf0 && r.length > 7 && r[1] === 0 && r[2] === 0 && r[3] === 0x10 && r[5] === opt.product;
  const msg = (ch, cmd, body = []) => Uint8Array.from([...HDR, (ch || 0) & 15, opt.product, cmd, ...body, 0xf7]);
  const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
  const addr = (p) => [(p >> 16) & 15, (p >> 15) & 1, (p >> 8) & 127, (p >> 7) & 1, p & 127];
  const unaddr = (b) => (b[0] << 16) | (b[1] << 15) | (b[2] << 8) | (b[3] << 7) | b[4];
  const readMessage = (p, n, ch) => msg(ch, 0x06, [...addr(p), n]);
  const programMessage = (n, d, ch) => msg(ch, 0x42, pairs(P.body(d, n)));
  const askProgram = (bank, n, ch) => msg(ch, 0x01, pairs([bank, n]));
  const valueMessage = (i, p, v, ch) => msg(ch, 0x18, pairs([i, p, v]));
  /** All values of module i: what the unit answers to 23h, one module of it. */
  function moduleMessage(d, i, ch) {
    const m = P.structure(d).mods[i], a = P.at(i);
    const v = m.role === P.EFFECT ? [P.isOn(d, i) ? 1 : 0, d[a] & 127, CUSTOM, ...P.moduleOf(d, i).params.map((p) => d[a + p.p])] : m.role === 4 ? P.modifiers(d) : m.role === P.INPUT ? [d[a]] : [d[a], d[a + 3]];
    return msg(ch, 0x24, pairs([1, i, i, v.length, ...v]));
  }
  const programChange = (n, ch) => Uint8Array.of(0xc0 | (ch & 15), n & 0x7f);
  const SYS_VERSION = quad ? [0, 1] : [0, 2]; // of the settings message, low byte first
  function parse(raw) {
    if (!isStudio(raw) || raw.at(-1) !== 0xf7) return null;
    const a = Array.from(raw), ch = a[4] & 15, b = a.slice(7, -1);
    switch (a[6]) {
      case 0x00: return { kind: 'ask', ch };
      case 0x01: { const u = unpairs(b); return u.length === 2 ? { kind: 'askProgram', ch, bank: u[0], n: u[1] } : null; }
      case 0x06: return b.length === 6 ? { kind: 'read', ch, at: unaddr(b), n: b[5] } : null;
      case 0x10: return { kind: 'memory', ch, at: unaddr(b), n: b[5], data: unpairs(b.slice(6)) };
      case 0x11: return { kind: 'askSettings', ch };
      case 0x12: { const u = unpairs(b); return u.length === SYS + 2 && u[0] === SYS_VERSION[0] && u[1] === SYS_VERSION[1] ? { kind: 'settings', ch, data: u.slice(2) } : null; }
      case 0x13: return { kind: 'askLevels', ch };
      case 0x14: { const u = unpairs(b); return u.length === 4 ? { kind: 'levels', ch, data: u } : null; }
      case 0x18: { const u = unpairs(b); return u.length === 3 ? { kind: 'value', ch, module: u[0], param: u[1], value: u[2] } : null; }
      case 0x24: { const u = unpairs(b); return u[0] === 1 && u.length === 4 + u[3] ? { kind: 'module', ch, module: u[2], values: u.slice(4) } : null; }
      case 0x41: return b.length === 4 ? { kind: 'header', ch, at: unpairs(b)[0] | (unpairs(b)[1] << 8) } : null;
      case 0x42: { const u = unpairs(b); const r = u[0] === P.version[0] && u[1] === P.version[1] ? P.fromBody(u) : null; return r ? { kind: 'program', ch, bank: r.bank, n: r.n, data: r.d } : null; }
      default: return { kind: 'other', ch, cmd: a[6] };
    }
  }

  // ------------------------------------------------------------------ the unit
  // target: the user program that Store and load writes; info: the addresses its header gives; map: which program each
  // received program change loads; mirror: the program that plays, as far as the editor made it: live changes go out only
  // while the editor shows that program. All of it holds for one connection only.
  // ctx is a new object at each use; ctx.loaded is the same set as long as the device is open.
  const unit = { target: 0, info: null, map: null, mirror: null };
  let session; const watched = new WeakSet();
  const forget = () => { unit.info = unit.map = unit.mirror = null; };
  const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } };
  function watch(g) {
    if (!g?.transport?.on || watched.has(g)) return;
    watched.add(g);
    const off = g.transport.on('connection', () => { const was = unit.mirror; forget(); if (was) g.emit?.('refresh'); });
    g.on?.('destroyed', () => { forget(); off?.(); });
  }
  const ask = async (api, bytes, want, timeout = 3000) => { const r = await api.g.client.request(bytes, { match: (_m, raw) => { const m = parse(raw); return !!m && want(m); }, timeout }); return parse(r.raw ?? r); };
  async function memory(api, at, n) {
    const out = [];
    for (let o = 0; o < n; o += 100) { const len = Math.min(100, n - o); out.push(...(await ask(api, readMessage(at + o, len, chOf(api.ctx)), (m) => m.kind === 'memory' && m.at === at + o && m.data.length === len)).data); }
    return out;
  }
  /** The unit's header: which OS it has and where its programs are. Another OS is refused: its modules would differ. */
  async function info(api) {
    same(api.ctx); watch(api.g);
    if (unit.info) return unit.info;
    const { at } = await ask(api, msg(chOf(api.ctx), 0x00), (m) => m.kind === 'header');
    const h = at === opt.header ? await memory(api, at + LOGICAL, 48) : null;
    if (!h || (h[0] | (h[1] << 8)) !== at || (h[22] | (h[23] << 8)) !== opt.version) throw new Error(`This unit does not have ${opt.os}, which this editor is made for.`);
    unit.info = { factory: u32(h, 24), factoryAt: u32(h, 28), user: u32(h, 40), userAt: u32(h, 44) };
    return unit.info;
  }
  const table = async (api, at) => { const t = await memory(api, at, 4 * N); return (i) => u32(t, 4 * i); };

  // ---- the values of an effect's preset stand in the unit's OS; the editor reads them there
  const placeOf = (d, i) => { const m = P.structure(d).mods[i]; return m?.role === P.EFFECT ? m : null; };
  /** Where the values of the preset at place i stand and how many they are, or null (own values, or no presets). */
  function presetAt(d, i) {
    const m = placeOf(d, i), e = m && P.moduleOf(d, i); if (!e || P.custom(d, i)) return null;
    const n = d[P.at(i) + 1] & 127, base = PRESET_AT[kind][m.size][d[P.at(i)] & 127];
    return base && n < e.presets.length ? { at: base + n * (e.params.length + 2), n: e.params.length } : null;
  }
  const waiting = (d) => P.structure(d).effects.filter((m) => !P.known(d, m.i) && presetAt(d, m.i)).map((m) => m.i);
  const WET = quad ? 50 : 100;
  /** Put the preset's values into place i; with "effect only" the unit makes the dry level 0 and the effect level 50 % (Quad) or 100 %. */
  function fillPreset(d, i, values) {
    const e = P.moduleOf(d, i), only = d[P.at(i) + 1] & ONLY;
    e.params.forEach((p, k) => P.setValue(d, i, p.p, only && /^fx:lvl$/i.test(p.name) ? WET : only && p.name === 'Dry:Lvl' ? 0 : values[k]));
    d[P.at(i) + 2] = 1;
  }
  async function readPresets(api, d) {
    await info(api);
    for (const i of waiting(d)) { const x = presetAt(d, i); fillPreset(d, i, await memory(api, x.at, x.n)); }
    return d;
  }
  async function readProgram(api, bank, n, presets = true) {
    await info(api);
    const m = await ask(api, askProgram(bank, n, chOf(api.ctx)), (x) => x.kind === 'program' && x.n === n, 6000);
    return presets ? readPresets(api, m.data) : m.data;
  }
  async function readNames(api, bank, onName, stop) {
    const I = await info(api), f = await table(api, I.factoryAt), u = bank ? null : await table(api, I.userAt);
    for (let i = 0; i < N && !stop?.(); i++) {
      const own = u && u(i) !== -1, r = await memory(api, own ? I.user + u(i) : I.factory + f(i), 2 + 12 + NAME + 1), at = 2 + r[1], e = r.indexOf(0, at);
      onName(i, String.fromCharCode(...r.slice(at, e < 0 ? at + NAME : e)).trim());
    }
  }

  // ---- program changes go through the unit's program map: 0 + n user, 256 + n factory, 512 nothing
  const mapOf = (s) => Array.from({ length: 128 }, (_, i) => Math.min(2, s[S.map + 2 * i]) * 256 + (s[S.map + 2 * i] < 2 ? s[S.map + 2 * i + 1] : 0));
  const code = (bank, n) => bank * 256 + n;
  const changeFor = (bank, n) => (unit.map ? unit.map.indexOf(code(bank, n)) : bank ? -1 : n);
  async function readMap(api) { const m = await ask(api, msg(chOf(api.ctx), 0x11), (x) => x.kind === 'settings'); unit.map = mapOf([0, 0, 0, 0, ...m.data]); return unit.map; }
  /** Make the unit play a program; d: the editor's copy of it. */
  async function play(api, bank, n, d = null) {
    same(api.ctx); await readMap(api); const pc = changeFor(bank, n);
    unit.mirror = null; if (pc < 0) throw new Error(`No program change loads ${bank ? 'factory' : 'user'} program ${n + 1}: give it a place in the program map (Settings page).`);
    api.send([programChange(pc, chOf(api.ctx))]); if (d) unit.mirror = Uint8Array.from(d);
  }
  /** The messages that store d as user program n and make the unit play it. */
  function write(d, n, ctx) {
    same(ctx); const pc = changeFor(0, n); unit.mirror = pc >= 0 ? Uint8Array.from(d) : null;
    return [...(pc >= 0 ? [programChange(pc, chOf(ctx))] : []), programMessage(n, d, chOf(ctx))];
  }
  // Measured with both OS versions in the emulator: a program is stored and loaded in up to 2.5 s, and another one that comes
  // before is lost, as is a value that comes while the unit works on the one before: 0.2 s for a value (a waveform, a chorus delay, a shift or detune 0.3-0.4 s, the type of a reverb 1.5 s, the time of a gated one 0.4 s), 0.4 s for on/off and the links, 2 s for an
  // input or output mode, 0.4 s for a preset (a reverb 2 s), 2-4 s for another algorithm (a reverb 6 s).
  const reverb = (e) => /Reverb/.test(e?.name || '');
  const digitalOf = (l) => (l ? `${l[262]},${l[263]}` : ''); // of the 12h values: inputs 1-2, digital output
  function gapAfter(b) {
    if ((b[0] & 0xf0) === 0xc0) return 1000; if (!isStudio(b)) return 0;
    switch (b[6]) {
      case 0x42: return 3000; case 0x12: return quad || digitalOf(parse(b)?.data) === unit.digital ? 3000 : 10000; case 0x14: return 200; // a new digital input or output: 8 s
      case 0x18: {
        if (b[10] === 0) return 500;
        const e = unit.mirror && P.moduleOf(unit.mirror, b[8]);
        if (b[10] === 2) return !unit.mirror || reverb(e) ? 2600 : 1200;
        const name = e?.params.find((x) => x.p === b[10])?.name || '';
        return reverb(e) && /^Type/.test(name) ? 2600 : reverb(e) && name === 'Time' ? 800 : /WvFrm|Dly|Shft|De?tn|Spread/.test(name) ? 500 : 250;
      }
      case 0x24: { const v = parse(b)?.values || []; return v.length <= 2 ? 2500 : v.length === 64 ? 500 : P.ALG.some((l) => reverb(l[v[1]]) && l[v[1]].params.length + 3 === v.length) ? 7000 : 4500; }
      default: return 0;
    }
  }

  // ------------------------------------------------------------------ live changes: the program that plays, not the stored one
  // The Quad stops ("Err4", "Err9": off and on again) when a message gives an effect some algorithms (the Dual Phaser, Dual Reverb
  // and others), because the values of the old one are still there; the Stereo Reverb also when all its values come in one message. So on
  // the Quad a new algorithm goes out with Store and load only, and 24h never for an effect.
  // Each parameter names the bytes it changes (spans); it goes out only when all the others are as in the mirror. So while a new
  // algorithm waits for Store and load, nothing of that effect goes out, and the mirror keeps the algorithm the unit has.
  const differs = (d, spans) => { const m = unit.mirror; if (!m) return true; for (let i = 0; i < SIZE; i++) if (d[i] !== m[i] && !(i >= AT.name && i < AT.name + NAME) && !spans.some(([a, n]) => i >= a && i < a + n)) return true; return false; };
  const LINKSPAN = [AT.links, 7 * LINKS];
  /** Does the unit have the algorithm that the editor shows for the effect at place i? */
  const hasAlg = (d, i) => !!unit.mirror && i >= 0 && (d[P.at(i)] & 127) === (unit.mirror[P.at(i)] & 127) && d[0] === unit.mirror[0];
  const isLive = (ctx, d = ctx?.data?.program) => { same(ctx); return !!d && !differs(d, []); };
  const modIndex = (d, role) => P.structure(d).mods.findIndex((m) => m.role === role);
  function sendParam(p, _v, d, ctx) {
    same(ctx); const how = p?.live?.(d); if (!how) return null;
    const ch = chOf(ctx), out = [], { spans } = how;
    if (!differs(d, spans)) { out.push(...how.build(ch, unit.mirror)); for (const [a, n] of spans) unit.mirror.set(d.slice(a, a + n), a); }
    if (how.preset !== undefined && unit.info && !P.known(d, how.preset)) { const x = presetAt(d, how.preset); if (x) out.push(readMessage(x.at, x.n, ch)); }
    return out.length ? out : null;
  }
  /** The values of a preset the editor asked for. */
  function receive(raw, d) {
    const m = parse(raw); if (m?.kind !== 'memory' || !d) return null;
    const hit = waiting(d).filter((i) => { const x = presetAt(d, i); return x.at === m.at && x.n === m.data.length; }); if (!hit.length) return null;
    const was = !!unit.mirror && !differs(d, []), next = Uint8Array.from(d); for (const i of hit) fillPreset(next, i, m.data);
    if (was) unit.mirror = Uint8Array.from(next);
    return next;
  }

  // ------------------------------------------------------------------ program parameters
  const MOST = Math.max(...P.STRUCT.map((s) => s.effects.length));
  // the most values the effect at each place can have
  const room = Array.from({ length: MOST }, (_, k) => Math.max(...P.STRUCT.filter((s) => s.effects[k]).map((s) => Math.max(...P.ALG[s.effects[k].size].map((m) => m.params.length)))));
  const idx = (d, k) => P.structure(d).effects[k]?.i ?? -1;
  const span = (i) => [P.at(i), MOD];
  const ON = [[0, 'Off'], [1, 'On']];
  /** The gate closes below the level that opens it: the unit moves the other threshold along, and so does the editor. */
  function gate(d, i, p) {
    const other = p.name === 'ThrshO' ? 'ThrshC' : p.name === 'ThrshC' ? 'ThrshO' : '', q = other && P.moduleOf(d, i).params.find((x) => x.name === other); if (!q) return;
    const v = P.value(d, i, p.p), w = P.value(d, i, q.p); if (p.name === 'ThrshO' ? w > v : w < v) P.setValue(d, i, q.p, v);
  }
  const effectParams = Array.from({ length: MOST }, (_, k) => {
    const group = `Effect ${k + 1}`, base = { group, section: 'effects', sendKey: `e${k}` }, gone = (d) => idx(d, k) < 0;
    const e = (d) => P.moduleOf(d, idx(d, k));
    return [
      { ...base, key: `e${k}_alg`, label: 'Algorithm', relayout: true, control: 'list', options: P.ALG[0].map((m, v) => [v, m.name]),
        get: (d) => (gone(d) ? 0 : d[P.at(idx(d, k))] & 127), set: (d, v) => { const i = idx(d, k); if (i >= 0 && v !== (d[P.at(i)] & 127)) P.setAlgorithm(d, i, v); },
        dynamic: (d) => { const m = P.structure(d).effects[k]; return m ? { hidden: false, options: P.ALG[m.size].map((x, v) => [v, x.name]) } : { hidden: true }; },
        live: (d) => { if (quad) return null; const i = idx(d, k); return { spans: [span(i), LINKSPAN], build: (ch, was) => [moduleMessage(d, i, ch), ...(P.linksOf(d).some((x) => d[AT.links + 7 * x.l] !== was[AT.links + 7 * x.l]) ? [moduleMessage(d, modIndex(d, 4), ch)] : [])] }; },
        help: 'What this effect is. It starts with neutral values' + (quad ? '. The Quad takes another algorithm only with Store and load' : '') },
      { ...base, key: `e${k}_on`, label: 'Effect', options: ON, get: (d) => (gone(d) || P.isOn(d, idx(d, k)) ? 1 : 0), set: (d, v) => { if (!gone(d)) P.setOn(d, idx(d, k), v); },
        dynamic: (d) => ({ hidden: gone(d) }), live: (d) => { const i = idx(d, k); return hasAlg(d, i) ? { spans: [[P.at(i), 1]], build: (ch) => [valueMessage(i, 0, P.isOn(d, i) ? 1 : 0, ch)] } : null; }, help: 'Off: the program loads with this effect bypassed' },
      { ...base, key: `e${k}_pre`, label: 'Preset', relayout: true, control: 'list', options: [[CUSTOM, 'Own values']],
        get: (d) => { const i = idx(d, k); return i < 0 || P.custom(d, i) ? CUSTOM : d[P.at(i) + 1] & 127; },
        set: (d, v) => { const i = idx(d, k); if (i < 0 || !e(d)?.presets.length) return; const a = P.at(i);
          if (v === CUSTOM) { if (P.known(d, i)) d[a + 1] = CUSTOM; else { const c = d[a], links = d.slice(AT.links, AT.links + 7 * LINKS); P.setAlgorithm(d, i, c & 127); d[a] = c; d.set(links, AT.links); } } else if ((d[a + 1] & 127) !== v || d[a + 1] === CUSTOM) { d.fill(0, a + 2, a + MOD); d[a + 1] = v; } },
        dynamic: (d) => { const m = gone(d) ? null : e(d); return m?.presets.length ? { hidden: false, options: [[CUSTOM, 'Own values'], ...m.presets.map((t, v) => [v, t])] } : { hidden: true }; },
        live: (d) => { const i = idx(d, k); const was = unit.mirror, own = P.custom(d, i), unchanged = own && was && P.moduleOf(d, i).params.every((p) => P.value(d, i, p.p) === P.value(was, i, p.p)); if ((own && !unchanged && quad) || !hasAlg(d, i)) return null; return { spans: [[P.at(i) + 1, MOD - 1]], preset: i, build: (ch) => (unchanged ? [] : [own ? moduleMessage(d, i, ch) : valueMessage(i, 2, d[P.at(i) + 1], ch)]) }; },
        help: 'One of the unit\'s own settings of this algorithm. Changing a value below makes it Own values' },
      { ...base, key: `e${k}_only`, label: 'Dry signal', options: [[0, 'As in the preset'], [1, `None, effect at ${WET}%`]],
        get: (d) => { const i = idx(d, k); return i >= 0 && !P.custom(d, i) && d[P.at(i) + 1] & ONLY ? 1 : 0; },
        set: (d, v) => { const i = idx(d, k); if (i < 0 || P.custom(d, i)) return; const a = P.at(i), n = (d[a + 1] & 127) | (v ? ONLY : 0); if (n !== d[a + 1]) { d.fill(0, a + 2, a + MOD); d[a + 1] = n; } },
        dynamic: (d) => { const i = idx(d, k); return { hidden: i < 0 || P.custom(d, i) || !e(d)?.params.some((p) => p.name === 'Dry:Lvl') }; },
        live: (d) => { const i = idx(d, k); return hasAlg(d, i) ? { spans: [[P.at(i) + 1, MOD - 1]], preset: i, build: (ch) => [valueMessage(i, 2, d[P.at(i) + 1], ch)] } : null; }, help: 'None: only the effect is heard, as for the send of a mixing desk' },
      ...Array.from({ length: room[k] }, (_v, j) => {
        const at = (d) => { const i = idx(d, k), p = i < 0 ? null : P.moduleOf(d, i)?.params[j]; return p && !p.hidden && P.known(d, i) ? { i, p } : null; };
        return { ...base, key: `e${k}_v${j}`, label: `Value ${j + 1}`, sendKey: `e${k}_v${j}`, min: 0, max: 255,
          get: (d) => { const x = at(d); return !x ? 0 : x.p.time ? P.value(d, x.i, x.p.p - 1) << 8 | P.value(d, x.i, x.p.p) : P.value(d, x.i, x.p.p); },
          set: (d, v) => { const x = at(d); if (!x) return; if (x.p.time) P.setValue(d, x.i, x.p.p - 1, v >> 8); P.setValue(d, x.i, x.p.p, v & 255); gate(d, x.i, x.p); if (P.moduleOf(d, x.i).presets.length) d[P.at(x.i) + 1] = CUSTOM; },
          dynamic: (d) => { const x = at(d); if (!x) return { hidden: true, options: undefined }; return x.p.time ? { hidden: false, label: x.p.label, options: undefined, min: 0, max: x.p.time, format: timeText, knobScale: 'raw' } : { hidden: false, label: x.p.label, options: P.choices(d, x.i, x.p) }; },
          live: (d) => { const x = at(d); if (!x || !hasAlg(d, x.i)) return null; const a = P.at(x.i), pair = /^Thrsh[OC]$/.test(x.p.name) ? P.moduleOf(d, x.i).params.filter((q) => /^Thrsh[OC]$/.test(q.name)) : [x.p]; return { spans: [[a + 1, 1], ...pair.map((q) => (q.time ? [a + q.p - 1, 2] : [a + q.p, 1]))], build: (ch) => [...(x.p.time ? [valueMessage(x.i, x.p.p - 1, P.value(d, x.i, x.p.p - 1), ch)] : []), valueMessage(x.i, x.p.p, P.value(d, x.i, x.p.p), ch)] }; },
          help: 'A value of the algorithm above' };
      }),
    ];
  }).flat();
  const timeText = (v) => (v < 1000 ? `${v} ms` : `${(v / 1000).toFixed(2)} s`);

  const PERCENT = Array.from({ length: 101 }, (_, v) => [v, v ? `${v}%` : 'Off']);
  /** A mode or a level of the input, output or mixer module: at byte o of the module. */
  const ioParam = (key, label, role, o, options, help) => ({
    key, group: 'In and out', section: 'inout', label, options: options || PERCENT, control: o ? undefined : 'list',
    get: (d) => { const i = modIndex(d, role); return i < 0 ? 0 : d[P.at(i) + o]; }, set: (d, v) => { const i = modIndex(d, role); if (i >= 0) d[P.at(i) + o] = v; },
    dynamic: (d) => { const s = P.structure(d); if (modIndex(d, role) < 0) return { hidden: true }; return o ? { hidden: false } : { hidden: false, options: (role === P.INPUT ? s.inputs : s.outputs).map((t, v) => [v, t]) }; },
    live: (d) => { const i = modIndex(d, role); return { spans: [o ? [P.at(i) + o, 1] : span(i)], build: (ch) => [o ? valueMessage(i, 1, d[P.at(i) + 3], ch) : moduleMessage(d, i, ch)] }; }, // the whole module: on the Studio 400 a new mode alone sets the level to 0
    help,
  });

  // links: a source moves a value of an effect or a level between two limits
  const SOURCES = [...Array.from({ length: 128 }, (_, i) => [i, `CC ${i}`]), [SOURCE.pressure, 'Channel pressure'], [SOURCE.lfo1, 'LFO 1'], [SOURCE.lfo2, 'LFO 2'], [SOURCE.dyn, 'Input level']];
  const NOT_LINKED = 255;
  const linkOf = (d, l) => P.linksOf(d)[l];
  const targetCode = (i, p) => i * 64 + p;
  const whole = (d, t) => ({ min: t.param ? P.minOf(t.param) : 0, max: t.max });
  const linkParams = Array.from({ length: LINKS }, (_, l) => {
    const base = { group: `Link ${l + 1}`, section: 'links', sendKey: `l${l}`, live: (d) => ({ spans: [[AT.links + 7 * l, 7]], build: (ch) => [moduleMessage(d, modIndex(d, 4), ch)] }) };
    const off = (d) => linkOf(d, l).module === NO_LINK, target = (d) => P.targetOf(d, linkOf(d, l));
    const limit = (key, label) => ({ ...base, key: `l${l}_${key}`, label, min: 0, max: 1400, get: (d) => linkOf(d, l)[key], set: (d, v) => { if (!off(d)) P.setLink(d, l, { ...linkOf(d, l), [key]: v }); },
      dynamic: (d) => { if (off(d)) return { hidden: true, options: undefined }; const t = target(d), v = linkOf(d, l)[key]; if (!t) return { hidden: false, options: undefined }; if (t.param?.time) return { hidden: false, options: undefined, min: 0, max: t.max, format: timeText, knobScale: 'raw' }; const L = t.param ? P.choices(d, t.i, t.param) : PERCENT; return { hidden: false, options: L.some(([x]) => x === v) ? L : [...L, [v, String(v)]] }; },
      help: `The value with the source at its ${key === 'min' ? 'lowest' : 'highest'}` });
    return [
      { ...base, key: `l${l}_src`, label: 'Source', options: [[NOT_LINKED, 'Not linked'], ...SOURCES], get: (d) => (off(d) ? NOT_LINKED : linkOf(d, l).source),
        set: (d, v) => { if (v === NOT_LINKED) { P.clearLink(d, l); return; } if (!off(d)) { P.setLink(d, l, { ...linkOf(d, l), source: v }); return; } const t = P.targets(d)[0]; P.setLink(d, l, { module: t.i, param: t.p, source: v, ...whole(d, t) }); },
        help: 'What moves the value: a MIDI controller, one of the program\'s LFOs or the level of an input' },
      { ...base, key: `l${l}_to`, label: 'Moves', options: [[0, 'Value']], get: (d) => (off(d) ? 0 : targetCode(linkOf(d, l).module, linkOf(d, l).param)),
        set: (d, v) => { if (off(d)) return; const t = P.targets(d).find((x) => targetCode(x.i, x.p) === v); if (t) P.setLink(d, l, { module: t.i, param: t.p, source: linkOf(d, l).source, ...whole(d, t) }); },
        dynamic: (d) => { if (off(d)) return { hidden: true }; const v = targetCode(linkOf(d, l).module, linkOf(d, l).param), L = P.targets(d).map((t) => [targetCode(t.i, t.p), t.label]); return { hidden: false, options: L.some(([x]) => x === v) ? L : [...L, [v, 'Another value']] }; },
        help: 'The value the source moves, over its whole range at first' },
      limit('min', 'Minimum'), limit('max', 'Maximum'),
    ];
  }).flat();
  const sourceParam = (key, group, label, o, list, src, n, help) => ({ key, group, section: 'links', label, offset: AT.sources + o, options: list, help,
    dynamic: (d) => ({ hidden: !P.linksOf(d).some((x) => x.module !== NO_LINK && x.source === src) }),
    live: (d) => ({ spans: [[AT.sources + o, 1]], build: (ch) => [valueMessage(modIndex(d, 4), n, d[AT.sources + o], ch)] }) });
  const WAVES = listOf('fb').map(([v, t]) => [v, { SIN: 'Sine', TRI: 'Triangle' }[t] || t]);
  const programParams = [
    { key: 'structure', group: 'Structure', section: 'effects', label: 'Structure', offset: 0, options: P.STRUCT.map((s) => [s.v, s.name]), relayout: true, control: 'list', stored: true, get: (d) => d[0], set: (d, v) => { if (v !== d[0]) P.setStructure(d, v); },
      help: 'How many effects the program has, how big each may be (q quarter, h half, f full) and how they are connected. > feeds the next one, + stands for side by side, a comma for separate paths' },
    ...effectParams,
    ioParam('input', 'Input mode', P.INPUT, 0, [[0, 'Stereo']], 'Which inputs feed the effects'),
    ioParam('output', 'Output mode', P.OUTPUT, 0, [[0, 'Stereo']], 'How the effects go to the outputs'),
    ioParam('level', 'Output level', P.OUTPUT, 3, null, 'The level of the program'),
    ioParam('mix', 'Mixer level', P.MIXER, 3, null, 'The level of the mixer that joins two effects'),
    ...linkParams,
    sourceParam('lfo1w', 'LFO 1', 'Waveform', 0, WAVES, SOURCE.lfo1, 57, 'The wave of LFO 1'), sourceParam('lfo1s', 'LFO 1', 'Speed', 1, listOf('fc'), SOURCE.lfo1, 58, 'The speed of LFO 1'),
    sourceParam('lfo2w', 'LFO 2', 'Waveform', 2, WAVES, SOURCE.lfo2, 59, 'The wave of LFO 2'), sourceParam('lfo2s', 'LFO 2', 'Speed', 3, listOf('fc'), SOURCE.lfo2, 60, 'The speed of LFO 2'),
    sourceParam('dynl', 'Input level', 'Low threshold', 4, listOf('fd'), SOURCE.dyn, 61, 'The input level that gives the minimum'), sourceParam('dynh', 'Input level', 'High threshold', 5, listOf('fd'), SOURCE.dyn, 62, 'The input level that gives the maximum'),
    sourceParam('dyni', 'Input level', 'Input', 6, listOf('ff'), SOURCE.dyn, 63, 'The input that is measured'),
  ];

  // ------------------------------------------------------------------ settings
  // the four input levels (14h), then the settings message without its version
  const S = { levels: 0, contrast: 4, channel: 5, autoload: 6, map: 7, merge: 263, tuning: 264, digital: 266, digout: 267, clock: 268 };
  const SETTINGS = quad ? 263 : 269;
  const initSettings = () => { const d = new Uint8Array(SETTINGS); d.fill(70, 0, 4); d[S.contrast] = 2; for (let i = 0; i < 128; i++) { d[S.map + 2 * i] = i < N ? 0 : 1; d[S.map + 2 * i + 1] = i % N; } if (!quad) { d[S.tuning] = 440 & 255; d[S.tuning + 1] = 440 >> 8; } return d; };
  const settingsMessages = (d, ch) => [...(d[0] ? [msg(ch, 0x14, pairs(d.slice(0, 4)))] : []), msg(ch, 0x12, pairs([...SYS_VERSION, ...d.slice(4).map((v, i) => (!quad && i === S.clock - 4 && v > 1 ? 0 : v))]))];
  const nameText = (ctx, bank, i) => { const n = ctx?.names?.program?.get?.(`${bank}:${i}`); return `${i + 1}${n ? ` ${n}` : ''}`; };
  const mapOptions = (ctx) => [...Array.from({ length: N }, (_, i) => [i, `User ${nameText(ctx, 0, i)}`]), ...Array.from({ length: N }, (_, i) => [256 + i, `Factory ${nameText(ctx, 1, i)}`]), [512, 'Nothing']];
  const settingsParams = [
    ...[0, 1, 2, 3].map((n) => ({ key: `in${n + 1}`, section: 'unit', group: 'Input levels', label: `Input ${n + 1}`, offset: n, min: 30, max: 100, help: 'The level of the input, 30 to 100: the unit\'s Level key' })),
    { key: 'channel', section: 'unit', group: 'MIDI', label: 'MIDI channel', offset: S.channel, options: [...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), [16, 'All channels'], [17, 'Off']], help: 'The channel of program changes and controllers. SysEx has its own: SysEx Device Channel, on the unit only' },
    ...(quad ? [] : [{ key: 'merge', section: 'unit', group: 'MIDI', label: 'MIDI Merge', offset: S.merge, options: ON, help: 'On: what comes in goes out again' }]),
    { key: 'autoload', section: 'unit', group: 'Unit', label: 'Program Autoload', offset: S.autoload, options: ON, help: 'On: a program loads as soon as it is dialled on the unit' },
    { key: 'contrast', section: 'unit', group: 'Unit', label: 'Screen contrast', offset: S.contrast, options: Array.from({ length: 8 }, (_, i) => [i, String(i + 1)]), help: 'The contrast of the display' },
    ...(quad ? [] : [
      { key: 'tuning', section: 'unit', group: 'Unit', label: 'Harmony tuning', min: 427, max: 453, unit: 'Hz', get: (d) => d[S.tuning] | (d[S.tuning + 1] << 8), set: (d, v) => { d[S.tuning] = v & 255; d[S.tuning + 1] = v >> 8; }, format: (v) => `A = ${v} Hz`, help: 'The pitch of A that the Harmony algorithm tunes to' },
      { key: 'digital', section: 'unit', group: 'Digital interface', label: 'Inputs 1-2', relayout: true, offset: S.digital, options: [[0, 'Analog'], [1, 'Digital']], help: 'Only with the digital interface fitted' },
      { key: 'digout', section: 'unit', group: 'Digital interface', label: 'Digital output', offset: S.digout, options: [[0, 'Outputs 1-2'], [1, 'Outputs 3-4']], help: 'Only with the digital interface fitted' },
      { key: 'clock', section: 'unit', group: 'Digital interface', label: 'Clock', get: (d) => (d[S.clock] === 1 ? 1 : 0), set: (d, v) => { d[S.clock] = v; }, // 2 and more: what came in with digital inputs; its own clock is then 44.1 kHz
        options: [[0, '44.1 kHz'], [1, '48.0 kHz']], help: 'The unit\'s own clock, used while inputs 1-2 are analog. Only with the digital interface fitted', dynamic: (d) => ({ hidden: d[S.digital] === 1 }) }]),
    ...Array.from({ length: 128 }, (_, i) => ({ key: `map${i}`, section: 'map', group: 'Received program changes', label: `MIDI program ${i + 1}`, options: mapOptions(null),
      get: (d) => (d[S.map + 2 * i] > 1 ? 512 : d[S.map + 2 * i] * 256 + d[S.map + 2 * i + 1]), set: (d, v) => { d[S.map + 2 * i] = v >> 8; d[S.map + 2 * i + 1] = v >> 8 > 1 ? 0 : v & 255; }, dynamic: (_d, ctx) => ({ options: mapOptions(ctx) }), help: `The program a received program change ${i + 1} loads` })),
  ];
  async function readSettings(api) {
    await info(api); const ch = chOf(api.ctx);
    const l = await ask(api, msg(ch, 0x13), (m) => m.kind === 'levels'), s = await ask(api, msg(ch, 0x11), (m) => m.kind === 'settings');
    const d = Uint8Array.from([...l.data, ...s.data]); unit.map = mapOf(d); unit.digital = digitalOf(s.data); return d;
  }
  // The page the unit shows, a byte of its OS (D884h): 0 program, 1 effect, 2 name and store, 3 utility, 4 input levels, 6 bypassed.
  // On page 2 settings stop it until a key is pressed (on the Studio 400 a stored program too); on page 4 input levels flood the Quad's output.
  const PAGE_AT = 0x81884, BUSY = { 2: 'Store', 4: 'input level' };
  /** The name of the page that must be left before settings go out, or ''. */
  async function busyPage(api) { await info(api); return BUSY[(await memory(api, PAGE_AT, 1))[0]] || ''; }
  const LEAVE = `The ${UNIT} must show its program, not its Store page: there it stops answering until you press a key.`;
  /** What the Branch Library asks before a dump with such messages goes back. */
  function sendQuestion(msgs) {
    const kinds = new Set(msgs.map((m) => parse(m)?.kind)); if (!kinds.has('settings') && !kinds.has('levels') && (quad || !kinds.has('program'))) return null;
    return { title: 'Check the display first', text: kinds.has('levels') ? LEAVE.replace('Store page:', 'Store or input level page:') : LEAVE, ok: 'It shows its program' };
  }
  /** Ask, look at the unit's page, ask again while it is one that must be left, then send. */
  async function askAndSend(api) {
    let text = `Write these settings into the ${UNIT}? Read them first, so that you change only what you want.`, title = 'Send the settings', ok = 'Send';
    for (;;) {
      if (!(await api.confirm(title, text, ok))) return false;
      const page = await busyPage(api); if (!page) { await sendSettings(api); return true; }
      title = 'Leave this page first'; ok = 'Check again and send'; text = `The ${UNIT} shows its ${page} page and stops answering when settings arrive there. Go back to its program display.`;
    }
  }
  /** Read the settings, write what differs, read them back. */
  async function sendSettings(api) {
    const d = Uint8Array.from(api.data), old = await readSettings(api), ch = chOf(api.ctx), [levels, rest] = settingsMessages(d, ch);
    const out = [...(d.slice(0, 4).some((v, i) => v !== old[i]) ? [levels] : []), ...(d.slice(4).some((v, i) => v !== old[4 + i]) ? [rest] : [])];
    if (!out.length) { api.toast?.('The unit has these settings already.', 'good'); return 0; }
    const page = await busyPage(api); if (page) throw new Error(`Nothing was sent: the unit shows its ${page} page. Go back to its program display.`);
    for (const m of out) await api.g.client.send(m);
    const now = await readSettings(api).catch(() => null);
    if (!now) throw new Error('The unit does not answer. Go back to its program display (it may show its Store or input level page), then read the settings again.');
    // the Studio 400 takes the last three bytes only with a digital interface, and the clock only while inputs 1-2 are analog (0AFA5h-0B0ABh in its OS)
    const wrong = (quad ? [] : [S.digital, S.digout, ...(now[S.digital] ? [] : [S.clock])]).filter((i) => (now[i] === 1) !== (d[i] === 1));
    if (now.some((v, i) => v !== d[i] && (quad || (i !== S.digital && i !== S.digout && i !== S.clock)))) throw new Error('The unit did not take every setting. Read them again and check.');
    if (wrong.length) throw new Error('The unit kept its own digital settings: it takes them only with a digital interface. The other settings are written.');
    api.toast?.('Settings written and read back.', 'good'); return out.length;
  }

  // ------------------------------------------------------------------ simulator
  function simulate() {
    const mem = new Map(), le = (v, n) => Array.from({ length: n }, (_, i) => (v >> (8 * i)) & 255), set = (at, b) => b.forEach((v, i) => mem.set(at + i, v));
    const I = { factory: 0x20000, factoryAt: 0x3f000, user: 0x86000, userAt: 0x85000 }, h = new Array(48).fill(0);
    const put = (o, v, n) => le(v, n).forEach((x, i) => { h[o + i] = x; }); put(0, opt.header, 2); put(22, opt.version, 2); put(24, I.factory, 4); put(28, I.factoryAt, 4); put(40, I.user, 4); put(44, I.userAt, 4); set(opt.header + LOGICAL, h);
    // presets of our own: the neutral values, the first level a little lower with each one
    P.ALG.forEach((l, z) => l.forEach((m, a) => m.presets.forEach((_t, n) => set(PRESET_AT[kind][z][a] + n * (m.params.length + 2), m.params.map((p) => (p.name === 'Fx:Lvl' ? Math.max(20, 80 - 5 * n) : P.neutral(p, m)))))));
    const demo = Array.from({ length: N }, (_, i) => { const s = P.STRUCT[i % P.STRUCT.length], d = P.make(s.v, `Demo ${i + 1}`); s.effects.forEach((m, k) => { const L = P.ALG[m.size]; P.setAlgorithm(d, m.i, (i + 5 * k) % L.length); if (k % 2 && P.moduleOf(d, m.i).presets.length) { d.fill(0, P.at(m.i) + 1, P.at(m.i) + MOD); } }); return d; });
    let end = 0; demo.forEach((d, i) => { const r = P.encode(d); set(I.factory + end, r); set(I.factoryAt + 4 * i, le(end, 4)); end += r.length; });
    const user = new Map(), st = { mem, user, settings: initSettings(), current: code(0, 0), edit: null, values: [] };
    const layout = () => { let o = 0; const t = new Array(4 * N).fill(255); for (const [n, d] of user) { const r = P.encode(d); set(I.user + o, r); le(o, 4).forEach((v, i) => { t[4 * n + i] = v; }); o += r.length; } set(I.userAt, t); }; layout();
    const held = (bank, n) => (bank ? demo[n] : user.get(n) || demo[n]);
    return {
      state: st,
      handle(m0) {
        const s = st.settings, mc = s[S.channel];
        if ((m0[0] & 0xf0) === 0xc0) { if (mc === 16 || mc === (m0[0] & 15)) { const v = mapOf(s)[m0[1] & 127]; if (v < 512) { st.current = v; st.edit = null; st.values = []; } } return []; }
        if (m0[0] !== 0xf0) return null;
        const m = parse(m0); if (!m || m.ch !== 0) return [];
        const out = (cmd, body) => [Uint8Array.from(m0), msg(0, cmd, body)];
        if (m.kind === 'ask') return out(0x41, pairs(le(opt.header, 2)));
        if (m.kind === 'read') return out(0x10, [...addr(m.at), m.n, ...pairs(Array.from({ length: m.n }, (_, i) => mem.get(m.at + i) ?? 0))]);
        if (m.kind === 'askProgram') return m.n < N ? out(0x42, pairs([...P.version, m.bank, ...P.body(held(m.bank, m.n), m.n).slice(3)])) : [];
        if (m.kind === 'askSettings') return out(0x12, pairs([...SYS_VERSION, ...s.slice(4)]));
        if (m.kind === 'askLevels') return out(0x14, pairs(s.slice(0, 4)));
        if (m.kind === 'settings') s.set(m.data, 4);
        if (m.kind === 'levels') s.set(m.data, 0);
        if (m.kind === 'program' && m.bank === 0) { user.set(m.n, m.data); layout(); if (st.current === m.n) st.values = []; }
        if (m.kind === 'value') st.values.push([m.module, m.param, m.value]);
        if (m.kind === 'module') m.values.forEach((v, i) => st.values.push([m.module, i, v]));
        return [Uint8Array.from(m0)];
      },
    };
  }

  // ------------------------------------------------------------------ monitor, library
  function describe(raw) {
    if (!isStudio(raw)) return null;
    const m = parse(raw), hex = (v) => v.toString(16).toUpperCase().padStart(5, '0');
    switch (m?.kind) {
      case 'ask': return `${UNIT} request: where its memory header is`;
      case 'header': return `${UNIT} answer: its memory header is at ${hex(m.at)}`;
      case 'read': return `${UNIT} memory request: ${m.n} bytes at ${hex(m.at)}`;
      case 'memory': return `${UNIT} memory: ${m.n} bytes at ${hex(m.at)}`;
      case 'askProgram': return `${UNIT} request: ${m.bank ? 'factory' : 'user'} program ${m.n + 1}`;
      case 'program': return `${UNIT} ${m.bank ? 'factory' : 'user'} program ${m.n + 1} "${P.nameOf(m.data)}"`;
      case 'askSettings': return `${UNIT} request: settings`; case 'settings': return `${UNIT} settings`;
      case 'askLevels': return `${UNIT} request: input levels`; case 'levels': return `${UNIT} input levels ${m.data.join(', ')}`;
      case 'module': return `${UNIT} module ${m.module + 1}: its ${m.values.length} values`;
      case 'value': return `${UNIT} value: module ${m.module + 1}, number ${m.param} = ${m.value}`;
      default: return m ? `${UNIT} command ${m.cmd.toString(16).toUpperCase().padStart(2, '0')}h` : `${UNIT} message`;
    }
  }
  function libraryItems(msgs) {
    const items = [], levels = msgs.map(parse).find((m) => m?.kind === 'levels');
    for (const raw of msgs) {
      const m = parse(raw), bytes = [Uint8Array.from(raw)];
      if (m?.kind === 'program') items.push({ key: `${m.bank ? 'f' : 'p'}${m.n}`, label: `${m.bank ? 'Factory' : 'Program'} ${m.n + 1}`, name: P.nameOf(m.data), object: 'program', data: m.data, msgs: bytes });
      else if (m?.kind === 'settings' && levels) items.push({ key: 'settings', label: 'Settings', name: '', object: 'settings', data: Uint8Array.from([...levels.data, ...m.data]), msgs: [msg(m.ch, 0x14, pairs(levels.data)), ...bytes] });
      else if (m?.kind !== 'levels' || !msgs.some((r) => parse(r)?.kind === 'settings')) items.push({ key: `x${items.length}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: bytes });
    }
    return items;
  }
  /** Why a stored message is not sent back: only user programs, settings and input levels go to the unit from a file. */
  function skipOnSend(raw) {
    if (!isStudio(raw)) return null; const m = parse(raw);
    if (m?.kind === 'settings' || (m?.kind === 'program' && m.bank === 0) || (m?.kind === 'levels' && m.data.every((v) => v >= 30 && v <= 100))) return null;
    return m?.kind === 'program' ? 'factory program(s): the unit does not store them' : `message(s) that are no program or settings: they could restart or clear the ${UNIT}`;
  }
  async function completeDump(g) {
    return startTransfer(g, {
      title: 'Complete dump', text: 'The stored user programs and the settings.', direction: 'read', exclusive: false, hold: false,
      run: async (io) => {
        const api = { g, ctx: g.ctx }, I = await info(api), u = await table(api, I.userAt), out = [], ch = chOf(g.ctx);
        for (const m of settingsMessages(await readSettings(api), ch)) out.push(...m);
        let n = 0;
        for (let i = 0; i < N; i++) {
          if (io.signal.aborted) throw new Error('Stopped.');
          io.progress(i, N, `Program ${i + 1}`); if (u(i) === -1) continue;
          const d = await readProgram(api, 0, i, false), m = programMessage(i, d, ch); out.push(...m); io.tally(m.length); n++; g.setSlotName?.('program', 0, i, P.nameOf(d));
        }
        await g.host.library.put({ device: g.entry.id, name: `User programs and settings ${new Date().toLocaleString()}`, bytes: Uint8Array.from(out), kind: 'sysex', notes: `${n} user programs and the settings. Places that play their factory program are left out.` });
        g.emit?.('library'); return out.length;
      },
      done: (t) => `${UNIT} read (${t}): the user programs and the settings are in the Branch Library.`,
    });
  }

  // ------------------------------------------------------------------ Head Library translator
  // The effects become effects.reverb / delay / chorus / modulation / eq: each value as a fraction of its range, from the first
  // effect of the kind that is on. The exact program goes into extra.
  const FAMILY = 'digitech-studio';
  const KINDS = [['reverb', /Reverb|Echo/], ['chorus', /Chorus/], ['flanger', /Flange/], ['delay', /Delay/], ['phaser', /Phaser/], ['pitch', /Pitch|Detune|Harmony/], ['eq', /EQ/]];
  const kindOf = (m) => (m ? KINDS.find(([, re]) => re.test(m.name))?.[0] : null);
  const RE = { time: /^(Decay|Time|Delay time)$/, pre: /^Pre-?delay/i, feedback: /^Feedback/, rate: /^Speed/, depth: /^Depth/, level: /^Effect level$/ };
  const usable = (d) => P.structure(d).effects.filter((m) => P.isOn(d, m.i) && P.known(d, m.i)).map((m) => ({ i: m.i, e: P.moduleOf(d, m.i) })).filter((x) => x.e);
  const valueAt = (d, i, p) => (p.time ? P.value(d, i, p.p - 1) << 8 | P.value(d, i, p.p) : P.value(d, i, p.p));
  const putAt = (d, i, p, v) => { if (p.time) P.setValue(d, i, p.p - 1, v >> 8); P.setValue(d, i, p.p, v & 255); };
  const paramLike = (e, re) => e.params.find((p) => !p.hidden && re.test(p.label));
  const frac = (d, x, re) => { const p = paramLike(x.e, re); return p ? Math.min(1, valueAt(d, x.i, p) / Math.max(1, P.maxOf(p))) : undefined; };
  const drop = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  function toCommon(d) {
    const on = usable(d), first = (k) => on.find((x) => kindOf(x.e) === k), effects = {}, s = P.structure(d);
    const rv = first('reverb'), dl = first('delay'), eq = first('eq');
    if (rv) effects.reverb = drop({ type: rv.e.name, time: frac(d, rv, RE.time) ?? 0.5, preDelay: frac(d, rv, RE.pre), level: frac(d, rv, RE.level) ?? 1 });
    if (dl) effects.delay = drop({ type: dl.e.name, time: frac(d, dl, RE.time) ?? 0.5, feedback: frac(d, dl, RE.feedback) ?? 0, level: frac(d, dl, RE.level) ?? 1 });
    for (const k of ['chorus', 'flanger', 'phaser']) { const x = first(k); if (x && !effects.modulation) effects.modulation = drop({ type: k.toUpperCase(), rate: frac(d, x, RE.rate) ?? 0.5, depth: frac(d, x, RE.depth) ?? 0.5, feedback: frac(d, x, RE.feedback), level: frac(d, x, RE.level) ?? 1 }); }
    if (effects.modulation?.type === 'CHORUS') effects.chorus = { ...effects.modulation };
    if (eq) effects.eq = { type: eq.e.name, level: 1 };
    const places = s.effects.map((m) => { const e = P.moduleOf(d, m.i); return { size: m.size, name: e.name, on: P.isOn(d, m.i), values: P.known(d, m.i) ? Object.fromEntries(e.params.filter((p) => !p.hidden).map((p) => [p.label, valueAt(d, m.i, p)])) : null }; });
    return { model: 1, kind: 'effect', name: P.nameOf(d), effects, extra: { family: FAMILY, model: opt.id, kind, structure: s.name, places, data: Array.from(d), match: hashBytes(d) } };
  }
  /** Give place i the module of a name (the best at its size), with values by label. */
  function setNamed(d, i, size, name, values) {
    const a = P.ALG[size].findIndex((m) => m.name === name); if (a < 0) return false;
    P.setAlgorithm(d, i, a); if (values) for (const p of P.moduleOf(d, i).params) { const v = values[p.label]; if (!p.hidden && Number.isInteger(v) && v >= P.minOf(p) && v <= P.maxOf(p)) putAt(d, i, p, v); }
    return true;
  }
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra;
    if (x?.family === FAMILY && x.kind === kind && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Program (exact)'); return { data: Uint8Array.from(x.data, (v) => v & 255), report: tidy(r) }; }
    const name = c?.name || 'Program';
    if (x?.family === FAMILY && Array.isArray(x.places)) { // the other unit of the family: the same structure, the effects both have
      const s = P.STRUCT.find((t) => t.name === x.structure);
      if (s) {
        const d = P.make(s.v, name); let n = 0;
        s.effects.forEach((m, k) => { const p = x.places[k]; if (p && setNamed(d, m.i, m.size, p.name, p.values)) { P.setOn(d, m.i, p.on); n++; } else if (p) r.dropped.push(`Effect ${p.name}`); });
        if (n) { r.approximated.push(`${n} of ${s.effects.length} effects`); return { data: d, report: tidy(r) }; }
      }
    }
    const fx = c?.effects || {}, on = (e) => e && (e.level ?? 1) > 0, mod = String(fx.modulation?.type || ''), want = [];
    if (on(fx.chorus) || (on(fx.modulation) && /CHORUS/i.test(mod))) want.push(['chorus', /^Dual Chorus$/, fx.chorus || fx.modulation]); else if (on(fx.modulation) && /FLANG/i.test(mod)) want.push(['flanger', /^Dual Flanger$/, fx.modulation]); else if (on(fx.modulation) && /PHASE/i.test(mod)) want.push(['phaser', /^Dual Phaser$/, fx.modulation]);
    if (on(fx.delay)) want.push(['delay', /^Delay$/, fx.delay]); if (on(fx.reverb)) want.push(['reverb', /^(Stereo )?Reverb$/, fx.reverb]);
    if (!want.length) { r.dropped.push('No effect in the source sound: the program keeps its effects and values'); return { data: Uint8Array.from(base || init()), report: tidy(r) }; }
    // one path with enough places in a row where each wanted effect fits, the fewest places first
    const fit = (s) => { let k = 0; const at = []; for (const w of want) { while (k < s.effects.length && !P.ALG[s.effects[k].size].some((m) => w[1].test(m.name))) k++; if (k >= s.effects.length) return null; at.push(k++); } return at; };
    const rows = P.STRUCT.filter((s) => !/[,+]/.test(s.name)).sort((a, b) => a.effects.length - b.effects.length), s = rows.find(fit), at = fit(s), d = P.make(s.v, name);
    want.forEach(([k, re, e], q) => {
      const m = s.effects[at[q]]; P.setAlgorithm(d, m.i, P.ALG[m.size].findIndex((y) => re.test(y.name))); r.mapped.push(`Effect ${k}`);
      const y = P.moduleOf(d, m.i), put = (rx, v, what) => { const p = paramLike(y, rx); if (!p || typeof v !== 'number' || Number.isNaN(v)) return; putAt(d, m.i, p, Math.max(P.minOf(p), Math.round(Math.max(0, Math.min(1, v)) * P.maxOf(p)))); r.approximated.push(what); };
      put(RE.time, e.time, `${k} time`); put(RE.pre, e.preDelay, `${k} pre-delay`); put(RE.feedback, e.feedback === undefined ? undefined : e.feedback * 0.9, `${k} feedback`); put(RE.rate, e.rate, `${k} rate`); put(RE.depth, e.depth, `${k} depth`); put(RE.level, e.level, `${k} level`);
    });
    for (const k of Object.keys(fx)) if (!want.some(([w]) => w === k) && !['modulation', 'chorus'].includes(k)) r.dropped.push(`Effect ${k}`);
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------------ definition
  /** The first sound: two effects in a row, a delay and a reverb. */
  function init() {
    const s = P.STRUCT.find((x) => /^1 > 2 \(2 /.test(x.name)), d = P.make(s.v, 'Init');
    setNamed(d, s.effects[0].i, s.effects[0].size, 'Stereo Delay'); setNamed(d, s.effects[1].i, s.effects[1].size, 'Stereo Reverb'); return d;
  }
  /** A structure as blocks: each effect with its size and what feeds it. */
  function drawStructure({ value }) {
    const s = P.STRUCT[value]; if (!s) return blockChain([]);
    const who = (x) => (typeof x === 'string' ? `input ${x}` : s.mods[x].role === P.MIXER ? 'mixer' : `effect ${s.mods[x].letter}`);
    const list = s.mods.filter((m) => m.role === P.EFFECT || m.role === P.MIXER);
    return blockChain([...list.map((m) => ({ label: m.role === P.MIXER ? 'Mixer' : `${m.letter} ${P.PLACE[m.size]}`, sub: `from ${m.from.map(who).join(', ').replace(/effect (\d), effect/g, 'effect $1,')}` })),
      { label: 'Out', sub: `from ${s.to.map(who).join(', ').replaceAll('effect ', '')}` }]);
  }
  const held = (n, ctx) => ctx?.names?.program?.get?.(`0:${n}`) || null;
  const replaces = (verb, n, d, ctx) => { const now = held(n, ctx); return `${verb} "${P.nameOf(d)}" into user program ${n + 1}? It replaces ${now ? `"${now}"` : 'what is there'}.${quad ? '' : ` ${LEAVE}`}`; };
  const liveNote = (ctx) => {
    const d = ctx?.data?.program, unknown = d ? waiting(d).map((i) => P.structure(d).mods[i].letter) : [];
    const more = unknown.length ? ` The values of effect ${unknown.join(', ')} are those of the preset. Read preset values shows them.` : '';
    return (isLive(ctx, d) ? `Value changes go to the program the ${UNIT} plays now. Its memory changes only with Store and load. Another structure ${quad ? 'or algorithm ' : ''}needs that too.`
      : `The ${UNIT} does not play this program yet: changes stay in the editor. Store and load writes it into user program ${unit.target + 1} and plays it.`) + more;
  };
  const def = {
    unitSetup: [
      { name: 'SysEx Device Channel', value: 'The editor\'s MIDI channel', where: 'Utility key, SysEx Device Channel page', need: 'reading and writing programs and settings.', required: true, more: 'It is 1 when the unit is new. No message can change it.' },
      { name: 'MIDI Chnl', value: 'The same channel, or all channels', where: 'Utility key, first page', need: 'loading the program that you edit.', required: true, more: 'Program changes and controllers use this channel. The Settings page can set it too.' },
    ],
    coverage: `Edits the ${UNIT}'s programs (${P.STRUCT.length} structures, every algorithm with its values and presets, links, LFOs), the input levels, the settings and the program map. Reads the user and factory programs and stores the user programs. ${opt.os}. Checked with the unit's own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x00, 0x00, 0x10], model: opt.product },
    deviceId: false, identity: false, keyboard: false,
    minGap: 20, gapAfter, describe, recognise: isStudio, isOwn: isStudio,
    isRequest: (raw) => ['ask', 'read', 'askProgram', 'askSettings', 'askLevels'].includes(parse(raw)?.kind),
    requests: [{ label: 'Memory header address (which OS)', bytes: (ctx) => msg(chOf(ctx), 0x00), timeout: 3000 }],
    completeDump, completeDumpTitle: 'Read the user programs and the settings and save them in the Branch Library',
    skipOnSend, sendQuestion, simulate, libraryItems,
    objects: [
      {
        key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, init,
        fetch: async (api) => { const d = await readProgram(api, 0, unit.target); await play(api, 0, unit.target, d).catch(() => {}); return d; },
        receive, params: programParams,
        sections: [{ key: 'effects', label: 'Effects' }, { key: 'inout', label: 'In and out' }, { key: 'links', label: 'Links' }],
        sendParam, warning: liveNote,
        actions: [{ label: 'Read preset values', title: 'Read from the unit the values of the presets this program uses', available: (g) => { const d = g?.objectData?.program; return !!d && waiting(d).length > 0; },
          run: async (api) => { const d = Uint8Array.from(api.data), was = isLive(api.ctx, d); await readPresets(api, d); if (was) unit.mirror = Uint8Array.from(d); api.setData(d); } }],
        name: P.nameOf, setName: P.setName,
        nameField: { length: NAME, get: P.nameOf, set: (d, t) => { P.setName(d, t); return d; }, help: 'Up to 24 characters: letters, digits and symbols. The unit takes a new name only with Store and load.' },
        category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon, cols: 4,
        target: { label: 'User program', title: 'The user program that Store and load overwrites', options: (ctx) => Array.from({ length: N }, (_, i) => [i, nameText(ctx, 0, i)]), value: () => unit.target, set: (v) => { unit.target = Number(v); } },
        namesFrom: ['program'],
        note: `The ${UNIT} needs about three seconds to store a program. "Program too big to save!" on its display: its memory is full and the program is not stored. "Rcvd bad program dump!": a byte was lost; switch the unit off and on before the next program.`,
        toSyx: (d, ctx) => programMessage(unit.target, d, chOf(ctx)),
        fromSyx: (msgs) => { for (const r of msgs) { const m = parse(r); if (m?.kind === 'program') return m.data; } return null; },
        sendAll: { label: 'Store and load', build: (d, ctx) => write(d, unit.target, ctx), question: (d, ctx) => replaces('Store', unit.target, d, ctx) },
        generator: fxGenerator({
          params: programParams, alg: ['structure', ...Array.from({ length: MOST }, (_, k) => `e${k}_alg`)], label: 'Structure and algorithms',
          algOf: (d, p) => { const k = /^e(\d)_/.exec(p?.key || '')?.[1]; return k === undefined ? d[0] : `${P.structure(d).effects[k]?.size}:${P.moduleOf(d, idx(d, +k))?.index}`; },
          exclude: (p) => /_(pre|only)$/.test(p.key) || p.section === 'links',
          note: `The ${UNIT} takes a whole program only into its memory: Play writes the result into the user program selected on the Program page. That program is read and kept first; leaving the page asks whether to keep the result or put it back.`,
          playInto: { slot: () => unit.target, bank: 0, label: (n) => `user program ${n + 1}`, held, read: (api, n) => readProgram(api, 0, n), write: (d, n, ctx) => write(d, n, ctx), syx: (d, n, ctx) => [programMessage(n, d, chOf(ctx))] },
        }),
        galleries: [{ key: 'structures', page: 'Structures', icon: '▦', param: 'structure', after: 'effects', note: 'The effects of each structure; the small line says what feeds each one.', label: (v) => P.STRUCT[v]?.name ?? '', draw: drawStructure }],
        slots: {
          label: 'Programs', banks: [[0, `User 1-${N}`], [1, `Factory 1-${N}`]], count: () => N, slotLabel: (_bank, i) => String(i + 1),
          note: (bank) => (bank ? 'Built into the unit. Play needs a place for the program in the program map (Settings page).' : 'A user program that was never stored plays the factory program of its number.'),
          writable: (bank) => bank === 0, name: P.nameOf,
          play: (api, bank, i) => play(api, bank, i),
          fetch: async (api, bank, i) => { const d = await readProgram(api, bank, i); if (!bank) unit.target = i; await play(api, bank, i, d).catch(() => {}); return d; },
          scanBank: (api, bank, onName, stop) => readNames(api, bank, onName, stop),
          store: (_bank, i, ctx, d) => [programMessage(i, d, chOf(ctx))],
          storeQuestion: (_bank, i, ctx, d) => replaces('Store', i, d, ctx),
        },
      },
      {
        key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: SETTINGS, notLive: true, mainlib: false, generator: false, namesFrom: ['program'],
        init: initSettings, fetch: readSettings, params: settingsParams, cols: 4,
        sections: [{ key: 'unit', label: 'Unit and MIDI' }, { key: 'map', label: 'Program map' }],
        toSyx: (d, ctx) => Uint8Array.from(settingsMessages(d, chOf(ctx)).flatMap((m) => Array.from(m))),
        fromSyx: (msgs) => { const L = msgs.map(parse), s = L.find((m) => m?.kind === 'settings'), l = L.find((m) => m?.kind === 'levels'); return s && l ? Uint8Array.from([...l.data, ...s.data]) : null; },
        note: `Changes stay here until you send them. Before you send, leave the unit on its program display. The editor checks this first.`,
        actions: [{ label: `Send to the ${UNIT}`, sends: true, title: 'Read the settings, write what differs, read them back', run: askAndSend }],
      },
    ],
    midiNotes: [
      `SysEx F0 00 00 10 <SysEx device channel - 1> ${opt.product.toString(16)} <command> ... F7. A byte travels as two: bit 7, then bits 6-0. The unit sends every message it gets back.`,
      'The editor asks for programs (01h), memory (06h: names and preset values), settings (11h) and input levels (13h); it sends programs (42h), single values (18h), the values of a module (24h), settings (12h) and input levels (14h).',
      'Commands 21h and 22h restart the unit or clear its memory, 40h and 47h write into its sound processor, 48h replaces its whole memory and 55h presses its keys: the editor never sends them and leaves them out of dumps sent back.',
      'A program change loads a program through the program map. Controllers and channel pressure move the values linked to them. Notes do nothing.',
    ],
  };
  return { def, P, unit, S, N, parse, msg, pairs, programMessage, programChange, readMessage, valueMessage, moduleMessage, readProgram, readSettings, sendSettings, askAndSend, busyPage, PAGE_AT, sendQuestion, readNames, readMap, play, write, changeFor, isLive, sendParam, receive, waiting, presetAt, fillPreset, initSettings, settingsMessages, info, programParams, settingsParams, toCommon, fromCommon, simulate, drawStructure, init };
}
