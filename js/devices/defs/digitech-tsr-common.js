// DigiTech TSR family (TSR-24S and TSR-24 with OS 2, TSR-24 with OS 1.22, TSR-12) and the RP-10, which has the same OS: the editor, made for each model.
// The program itself is digitech-tsr-program.js; tables: digitech-tsr-fw.js; notes: docs/devices/digitech-tsr24s.md.
//
// SysEx F0 00 00 10 <channel - 1> <product> <command> ... F7 (product 40h: the TSR-24s, 42h: TSR-12, 43h: RP-10). A byte travels as
// two: bit 7, then bits 6-0. What the editor sends:
//   00                                     the unit answers 41 <address of its header, low byte first>
//   06 a19-16 a15 a14-8 a7 a6-0 n          memory read: the unit answers 10 <the same address and n> <n bytes>
//   42 <program number> <record> <tail>    a program into user memory; the unit loads it when that number is playing
//   30 <algorithm record>                    TSR-24S, TSR-24: an algorithm made on a unit. After a 42 whose program has one, the unit waits for it;
//                                          it keeps it once and gives it a number of its own
//   48 a19-16 a15 a14-8 a7 a6-0 n (3x7)    memory write, only for the settings: only at addresses the unit's own header
//      <n bytes>                           gives (and the RP-10's pedals), only after its header was read and is that of
//                                          an OS the editor knows
// and program changes. Never sent: 20 (stop; RP-10: restart), 21 (restart), 22 (clears the memory), 41 (all memory: an incomplete one
// clears the memory), 47 (DSP registers).
import { makeProgram, isMixer, AT, LINKS, NAME, NO_CC, CHP, NONE, VALUES, OWN_MAX } from './digitech-tsr-program.js';
import { blockChain } from './fx-blocks.js';
import { fxGenerator } from './fx-generator.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { startTransfer } from '../generic/dumpjob.js';

const HDR = [0xf0, 0x00, 0x00, 0x10];
const LOGICAL = 0x75000;            // where the OS's own (16-bit) RAM addresses stand in the memory SysEx addresses
const HEADER = 0x50;                // bytes of the header the editor reads
const w16 = (b, o) => b[o] | (b[o + 1] << 8), w24 = (b, o) => w16(b, o) | (b[o + 2] << 16);

/** opt: {id, name, kind, product, header, version, os, tableAt, mixersAt, functions, firmware, places (user programs)} */
export function makeTsr(opt) {
  const { name: UNIT, kind } = opt;
  const P = makeProgram(kind), { SIZE } = P;
  const s2 = kind === 's2', t12 = kind === 't12', rp = kind === 'rp', small = t12 || rp;
  const N = opt.places || 128; // user programs; the factory programs follow them

  // ------------------------------------------------------------------ messages
  const pairs = (a) => Array.from(a).flatMap((v) => [(v >> 7) & 1, v & 0x7f]);
  const unpairs = (a) => Uint8Array.from({ length: a.length >> 1 }, (_, i) => ((a[2 * i] & 1) << 7) | (a[2 * i + 1] & 0x7f));
  const isTsr = (r) => r?.[0] === 0xf0 && r.length > 7 && r[1] === 0 && r[2] === 0 && r[3] === 0x10 && r[5] === opt.product;
  const msg = (ch, cmd, body = []) => Uint8Array.from([...HDR, (ch || 0) & 15, opt.product, cmd, ...body, 0xf7]);
  const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
  const addr = (p) => [(p >> 16) & 15, (p >> 15) & 1, (p >> 8) & 127, (p >> 7) & 1, p & 127];
  const unaddr = (b) => (b[0] << 16) | (b[1] << 15) | (b[2] << 8) | (b[3] << 7) | b[4];
  const askHeader = (ch) => msg(ch, 0x00);
  const readMessage = (p, n, ch) => msg(ch, 0x06, [...addr(p), n]);
  const writeMessage = (p, bytes, ch) => msg(ch, 0x48, [...addr(p), bytes.length & 127, (bytes.length >> 7) & 127, bytes.length >> 14, ...pairs(bytes)]);
  const programMessage = (n, d, ch) => msg(ch, 0x42, pairs([n & 0x7f, ...P.encode(d), ...P.tailOf(d)]));
  const algorithmMessage = (u, ch) => msg(ch, 0x30, pairs(u));
  const needsOwn = (d) => !small && d[0] < 0x40;
  /** Program d for user place n, with the algorithm it brings along: without that one the unit would wait for it and take no other program. */
  function programMessages(n, d, ch) {
    const u = needsOwn(d) ? P.ownOf(d) : null;
    if (needsOwn(d) && !u) throw new Error(`"${P.nameOf(d)}" uses an algorithm made on a ${UNIT}, and the editor does not have it. Read the program from that unit again.`);
    return [programMessage(n, d, ch), ...(u ? [algorithmMessage(u, ch)] : [])];
  }
  const joined = (list) => Uint8Array.from(list.flatMap((m) => Array.from(m)));
  const programChange = (n, ch) => Uint8Array.of(0xc0 | (ch & 15), n & 0x7f);
  function parse(raw) {
    if (!isTsr(raw) || raw.at(-1) !== 0xf7) return null;
    const a = Array.from(raw), ch = a[4] & 15, b = a.slice(7, -1);
    switch (a[6]) {
      case 0x00: return { kind: 'ask', ch };
      case 0x06: return b.length === 6 ? { kind: 'read', ch, at: unaddr(b), n: b[5] } : null;
      case 0x10: return { kind: 'memory', ch, at: unaddr(b), n: b[5], data: unpairs(b.slice(6)) };
      case 0x30: { const u = unpairs(b); return P.modulesIn(u) ? { kind: 'algorithm', ch, data: u } : { kind: 'other', ch, cmd: 0x30 }; }
      case 0x41: return b.length === 4 ? { kind: 'header', ch, at: unpairs(b)[0] | (unpairs(b)[1] << 8) } : { kind: 'all', ch };
      case 0x42: { const u = unpairs(b); const d = u.length > 6 ? P.fromBody(u.slice(1)) : null; return d ? { kind: 'program', ch, n: u[0] & 0x7f, data: d } : null; }
      case 0x48: { const data = unpairs(b.slice(8)); return data.length ? { kind: 'write', ch, at: unaddr(b), data } : null; }
      default: return { kind: 'other', ch, cmd: a[6] };
    }
  }

  // ------------------------------------------------------------------ reading the unit
  // target: the user program edits go to; loaded: the one the unit plays, as far as the editor made it; info: its header;
  // map: which program each received program change loads (read with every program; as delivered until then)
  const unit = { target: 0, loaded: null, info: null, map: null, live: null, bank: 0 };
  // What the editor knows of the connected unit holds for one connection only: another unit, a reopened port or a closed
  // device ends live changes (their backup is of the old unit) and forgets the loaded program and the program map.
  // ctx is a new object at each use; ctx.loaded is the same set as long as the device is open.
  let session, changes = 0; const watched = new WeakSet();
  const forget = () => { changes++; unit.live = unit.loaded = unit.map = null; };
  const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } };
  function watch(g) {
    if (!g?.transport?.on || watched.has(g)) return;
    watched.add(g);
    const off = g.transport.on('connection', () => { const was = unit.live !== null; forget(); if (was) g.emit?.('refresh'); });
    g.on?.('destroyed', () => { forget(); off?.(); });
  }
  /** The program change that loads program i (user, then factory), or -1 when the unit's program map holds none. */
  const changeFor = (i) => (unit.map ? ((unit.map[i & 127] === i) ? i & 127 : unit.map.indexOf(i)) : i < N ? i : -1);
  async function memory(api, at, n) {
    const out = new Uint8Array(n), ch = chOf(api.ctx);
    for (let o = 0; o < n; o += 120) {
      const len = Math.min(120, n - o);
      const r = await api.g.client.request(readMessage(at + o, len, ch), { match: (_m, raw) => { const m = parse(raw); return m?.kind === 'memory' && m.at === at + o && m.data.length === len; }, timeout: 3000 });
      out.set(parse(r.raw ?? r).data, o);
    }
    return out;
  }
  /** The unit's header: which OS it is and where its tables are. Another OS is refused: its addresses would differ. */
  async function info(api) {
    same(api.ctx); watch(api.g);
    const r = await api.g.client.request(askHeader(chOf(api.ctx)), { match: (_m, raw) => parse(raw)?.kind === 'header', timeout: 3000 });
    const at = parse(r.raw ?? r).at;
    unit.info = null;
    const h = at === opt.header ? await memory(api, at + LOGICAL, HEADER) : null;
    if (!h || w16(h, 0) !== at || !opt.version(w16(h, 0x16))) throw new Error(`This unit does not have ${opt.os}, which this editor is made for.${opt.other ? ` ${opt.other}` : ''}`);
    const ptr = (o) => w16(h, o) + LOGICAL;
    const m = rp ? { flags: 0x38, output: 0x3f, sys: 0x45, map: 0x47, devices: 0x49, send: 0x4b } : { flags: 0x38, output: 0x51, foot: 0x41, sys: 0x43, map: 0x45, devices: 0x47, send: 0x49 };
    unit.info = { factory: w24(h, 0x18), factoryAt: w24(h, 0x1c), user: w24(h, 0x28), userAt: w24(h, 0x2c), algs: w24(h, 0x30), algsAt: w24(h, 0x34), algsEnd: w16(h, 0x14), flags: at + LOGICAL + m.flags, output: at + LOGICAL + m.output, foot: rp ? 0 : ptr(m.foot), sys: ptr(m.sys), map: ptr(m.map), devices: ptr(m.devices), send: ptr(m.send) };
    return unit.info;
  }
  /** Where program i (user, then factory) stands, or null. A user place that is empty plays the factory program of its number. */
  async function pointers(api) {
    const I = await info(api); unit.map = await memory(api, I.map, 128);
    const u = await memory(api, I.userAt, 256), f = await memory(api, I.factoryAt, 256);
    const one = (t, base, i) => (w16(t, 2 * i) === 0xffff ? null : base + w16(t, 2 * i));
    return { I, user: (i) => one(u, I.user, i), of: (i) => (i < N ? one(u, I.user, i) ?? one(f, I.factory, i) : one(f, I.factory, i - N)) };
  }
  /** The record of the algorithm v (0-63) made on the unit, read once for each table of pointers; null without one. */
  async function userAlgorithm(api, T, v) {
    const { I } = T; if (small || I.algsAt === 0xffffff) return null; T.own ??= new Map(); if (T.own.has(v)) return T.own.get(v);
    T.algs ??= await memory(api, I.algsAt, 128); const at = w16(T.algs, 2 * v); let u = null;
    if (at !== 0xffff) { const ends = Array.from({ length: 64 }, (_, i) => w16(T.algs, 2 * i)).filter((x) => x !== 0xffff && x > at), n = Math.min(I.algsEnd, ...ends) - at; if (n > 45 && n <= OWN_MAX) u = await memory(api, I.algs + at, n); }
    T.own.set(v, u); return u;
  }
  async function readProgram(api, i, table = null) {
    const T = table || await pointers(api), at = T.of(i);
    if (at === null) throw new Error(`Program ${i + 1} is empty.`);
    let b = new Uint8Array(0), r = null;
    for (let n = 240; !r && n <= 2400; n += 240) { b = Uint8Array.from([...b, ...await memory(api, at + b.length, 240)]); r = P.decode(b, kind === 'v122' && at >= T.I.factory && at < T.I.factory + 0x10000); }
    if (!r) throw new Error(`Program ${i + 1} could not be read.`);
    const { d } = r;
    if (needsOwn(d)) { const u = await userAlgorithm(api, T, d[0]); if (u) P.setOwn(d, u); }
    if (t12) d[AT.tail] = i < N && T.user(i) !== null ? (await memory(api, opt.mixersAt + i, 1))[0] : 0;
    if (s2) { // hold and ramp come with the unit's own program dump only
      const x = await api.g.client.request(msg(chOf(api.ctx), 0x01, pairs([i])), { match: (_m, raw) => raw[6] === 0x42 && isTsr(raw), timeout: 3000 }).catch(() => null);
      const m = x && parse(x.raw ?? x); if (m?.kind === 'program') d.set(m.data.slice(AT.tail, AT.tail + 2), AT.tail);
    }
    return d;
  }
  async function readNames(api, bank, onName, stop) {
    const T = await pointers(api);
    for (let i = 0; i < N && !stop?.(); i++) {
      const at = T.of(N * bank + i);
      if (at === null) { onName(i, '(empty)'); continue; }
      const b = await memory(api, at + 1, 17), e = b.findIndex((c) => c === 0 || c === 0x0d);
      onName(i, String.fromCharCode(...b.slice(0, e < 0 ? 16 : e)).trim());
    }
  }

  // ------------------------------------------------------------------ program parameters
  const VAL = AT.values;
  const most = new Map(); // how many of each module an algorithm has at most (two for a user algorithm)
  for (const a of P.ALG.values()) { const n = new Map(); for (const m of a.mods) n.set(m.id, (n.get(m.id) || 0) + 1); for (const [id, c] of n) most.set(id, Math.max(most.get(id) || 0, c)); }
  const count = (m) => (m.id >= 126 ? 1 : Math.max(most.get(m.id) || 1, small ? 1 : 2));
  const LETTERS = 'ABCDEFGH';
  const valueParams = [];
  for (const m of P.rows.map(([id]) => P.MODULE.get(id))) {
    const total = count(m), same = P.rows.filter(([id]) => P.MODULE.get(id).name === m.name).length > 1;
    for (let k = 0; k < total; k++) m.params.forEach((p, j) => {
      if (p.t === 'F') return; // shown with the 0.1 s step before it
      const key = `m${m.id}_${k}_${j}`, group = `${P.cardOf(m, j)}${same ? ` #${m.id}` : ''}${(most.get(m.id) || 1) > 1 || k ? ` ${LETTERS[k]}` : ''}`;
      const base = { key, group, section: m.front && !(m.id === 127 && j >= 22) ? 'preamp' : isMixer(m) || m.front ? 'mixers' : 'effects', label: p.name, sendKey: 'program' };
      const hidden = (d) => P.placeOf(d, key) < 0;
      if (P.isTime(p.t)) {
        const max = (Number(p.t.slice(1)) - 1) * 100;
        valueParams.push({ ...base, min: 0, max, knobScale: 'raw', format: P.timeText,
          get: (d) => { const i = P.placeOf(d, key); return i < 0 ? 0 : Math.min(max, d[VAL + i] * 100 + d[VAL + i + 1]); },
          set: (d, v) => { const i = P.placeOf(d, key); if (i >= 0) { d[VAL + i] = Math.floor(v / 100); d[VAL + i + 1] = v % 100; } },
          help: `${m.name}: 0 to ${max / 1000} s in steps of 1 ms`, dynamic: (d) => ({ hidden: hidden(d) }) });
        return;
      }
      const follows = p.t[0] === 'Z' || p.t === 'CB', list = P.listOf(p.t);
      valueParams.push({ ...base, options: list,
        get: (d) => { const i = P.placeOf(d, key); return i < 0 ? 0 : d[VAL + i]; },
        set: (d, v) => { const i = P.placeOf(d, key); if (i >= 0) d[VAL + i] = v; },
        help: `${m.name}, ${p.name}: ${list[0][1]} to ${list[list.length - 1][1]}${p.t[0] === 'Z' ? '; the times follow the Size' : ''}`,
        dynamic: (d) => { const i = P.placeOf(d, key); if (i < 0) return { hidden: true }; if (!follows) return { hidden: false }; return { hidden: false, options: P.choices(d, i) }; } });
    });
  }
  const known = new Set(valueParams.map((p) => p.key));
  // the values no card above shows: a user algorithm with many of one module, or one whose modules were not read
  const loose = (d) => { const L = P.placesOf(d).list, out = []; for (let i = 0; i < d[AT.nv]; i++) { const x = L[i]; if (!x || !x.p || (x.p.t !== 'F' && !known.has(x.key)) || (x.p.t === 'F' && !known.has(`m${x.id}_${x.k}_${x.j - 1}`))) out.push(i); } return out; };
  const LOOSE = small ? 0 : 96;
  const looseParams = Array.from({ length: LOOSE }, (_, n) => ({
    key: `x${n}`, group: 'Other modules', section: 'mixers', label: `Value ${n + 1}`, min: 0, max: 255, input: 'number', sendKey: 'program',
    get: (d) => { const i = loose(d)[n]; return i === undefined ? 0 : d[VAL + i]; }, set: (d, v) => { const i = loose(d)[n]; if (i !== undefined) d[VAL + i] = v; },
    help: 'A value of a module the cards above do not show',
    dynamic: (d) => { const i = loose(d)[n]; if (i === undefined) return { hidden: true }; const x = P.placesOf(d).list[i]; return x?.p ? { hidden: false, label: `${x.title}: ${x.p.name}`, options: P.choices(d, i) || undefined } : { hidden: false, label: `Value ${i + 1}` }; },
  }));
  /** The parameters a link or a quick key can move: [index of the value, "module: parameter"]. */
  const targets = (d) => P.placesOf(d).list.flatMap((x, i) => (x.p && x.p.t !== 'F' ? [[i, `${x.title}: ${x.p.name}`]] : []));
  const ALL = Array.from({ length: VALUES }, (_, i) => [i, `Parameter ${i + 1}`]);
  const targetList = (d, v, first = []) => { const o = [...first, ...targets(d)]; return o.some(([x]) => x === v) ? o : [...o, [v, `Parameter ${v + 1}`]]; };
  const CC = [[NO_CC, 'Not linked'], ...Array.from({ length: 128 }, (_, i) => [i, `CC ${i}`]), [CHP, s2 ? 'Channel pressure' : 'Channel pressure (no effect)']]; // the other OSs lose it
  /** What a controller link counts a parameter in: {max, format} for a time, else null (its list). A time goes in ms;
   *  the sampler's start and stop on the TSR-24 1.22 and the TSR-12 in 0.1 s steps (measured in each OS). */
  function linkTime(p) {
    if (!p || !P.isTime(p.t)) return null;
    const steps = Number(p.t.slice(1)) - 1;
    return !s2 && !rp && /^(Sample|Smpl) St/.test(p.name) ? { max: steps, format: (v) => `${(v / 10).toFixed(1)} s` } : { max: steps * 100, format: P.timeText };
  }
  const linkMax = (p) => (!p ? 127 : linkTime(p)?.max ?? (P.listOf(p.t)?.length ?? 128) - 1);
  const linkAt = (n) => AT.links + 6 * n;
  const linkValue = (n, at, label) => ({
    key: `l${n}_${label.toLowerCase().slice(0, 3)}`, group: `Link ${n + 1}`, section: 'links', label, min: 0, max: 5000, sendKey: 'program',
    get: (d) => w16(d, linkAt(n) + at), set: (d, v) => { d[linkAt(n) + at] = v & 255; d[linkAt(n) + at + 1] = v >> 8; },
    help: `The parameter's value with the controller at ${label === 'Maximum' ? 127 : 0}`,
    dynamic: (d) => {
      const o = linkAt(n), x = P.placesOf(d).list[d[o + 1]];
      if (d[o] > CHP) return { hidden: true };
      if (linkTime(x?.p)) return { hidden: false, ...linkTime(x.p) };
      const list = P.choices(d, d[o + 1]), v = w16(d, o + at);
      return list ? { hidden: false, options: list.some(([a]) => a === v) ? list : [...list, [v, String(v)]] } : { hidden: false };
    },
  });
  const linkParams = Array.from({ length: P.maxLinks }, (_, n) => [
    { key: `l${n}_cc`, group: `Link ${n + 1}`, section: 'links', label: 'Controller', offset: linkAt(n), options: CC, sendKey: 'program',
      get: (d) => (d[linkAt(n)] > CHP ? NO_CC : d[linkAt(n)]),
      set: (d, v) => {
        const o = linkAt(n);
        if (v <= CHP && d[o] > CHP) { // a new link: the whole range of the first parameter with one
          if (d[o + 1] >= d[AT.nv]) d[o + 1] = targets(d)[0]?.[0] ?? 0;
          range(d, o);
        }
        d[o] = v; if (rp) d[AT.nl] = Array.from({ length: LINKS }, (_, i) => d[linkAt(i)]).filter((c) => c <= CHP).length; else if (v <= CHP) d[AT.nl] = Math.max(d[AT.nl], n + 1);
      },
      help: `The controller that moves the parameter (the program's own Local CC links)${rp ? '. The CC pedal sends CC 4 as delivered, the pedals 6-0 CC 21-25' : ''}` },
    { key: `l${n}_par`, group: `Link ${n + 1}`, section: 'links', label: 'Parameter', offset: linkAt(n) + 1, options: ALL, sendKey: 'program',
      get: (d) => d[linkAt(n) + 1], set: (d, v) => { d[linkAt(n) + 1] = v; range(d, linkAt(n)); }, help: 'What the controller moves',
      dynamic: (d) => ({ hidden: d[linkAt(n)] > CHP, options: targetList(d, d[linkAt(n) + 1]) }) },
    linkValue(n, 4, 'Minimum'), linkValue(n, 2, 'Maximum'),
  ]).flat();
  /** Give the link at o the whole range of its parameter. */
  function range(d, o) {
    const x = P.placesOf(d).list[d[o + 1]], max = linkMax(x?.p);
    d[o + 2] = max & 255; d[o + 3] = max >> 8; d[o + 4] = 0; d[o + 5] = 0;
  }
  const algOptions = [...[...P.ALG.values()].map((a) => [a.v, a.name])];
  const programParams = [
    { key: 'alg', group: 'Algorithm', section: 'effects', label: 'Algorithm', offset: 0, options: algOptions, relayout: true, sendKey: 'program', control: 'list', get stored() { return !isLive(); },
      get: (d) => d[0], set: (d, v) => { if (v !== d[0]) P.setAlgorithm(d, v); },
      dynamic: (d) => (P.ALG.has(d[0]) ? {} : { options: [[d[0], `${P.algName(d)} (yours)`], ...algOptions] }),
      help: `The modules of the program and how they are connected. A module both have keeps its values.${s2 ? ' The last six need the PPC-200 card.' : ''}` },
    ...valueParams, ...looseParams, ...linkParams,
    ...(P.quick ? Array.from({ length: 4 }, (_, n) => ({ key: `q${n + 1}`, group: 'Quick keys', section: 'links', label: `Quick key ${n + 1}`, offset: AT.quick + n, sendKey: 'program', options: [[NONE, 'None'], ...ALL], help: `The parameter the unit opens with quick key ${n + 1}`, dynamic: (d) => ({ options: targetList(d, d[AT.quick + n], [[NONE, 'None']]) }) })) : []),
    ...(s2 ? [['hold', 'Hold', AT.tail], ['ramp', 'Ramp', AT.tail + 1]].map(([key, label, offset]) => ({ key, group: 'Program change', section: 'links', label, offset, sendKey: 'program', options: Array.from({ length: 102 }, (_, v) => [v, v > 100 ? 'Infinite' : `${(v / 10).toFixed(1)} s`]), help: `${label === 'Hold' ? 'How long this program sounds on after the next one is chosen' : 'How long it then takes to fade out'} (with the PPC-200 card)` })) : []),
    ...(t12 ? [{ key: 'mixers', group: 'Display', section: 'links', label: 'Mixers', offset: AT.tail, sendKey: 'program', options: [[0, 'Displayed'], [1, 'Hidden'], [255, 'Hidden (never set)']], help: 'Whether the unit shows this program\'s mixer pages' }] : []),
  ];

  // ------------------------------------------------------------------ sending a program
  // Each change writes a user program, so changes stay in the editor until the user starts live changes for the selected
  // one: that reads the program and keeps it in the Branch Library first. A read or another selection ends it.
  const isLive = (ctx) => { same(ctx); return unit.live !== null && unit.live === unit.target; };
  async function startLive(api) {
    const n = unit.target, what = `user program ${n + 1}`;
    if (!(await api.confirm('Start live changes', `From now on each change overwrites ${what} in the ${UNIT}. MIDIMaster first reads that program and keeps a backup in the Branch Library.`, 'Back up and start'))) return false;
    same(api.ctx); watch(api.g);
    const then = changes; let d; unit.live = null;
    try { d = await readProgram(api, n); } catch (err) { throw new Error(`No backup of ${what}: ${err?.message || err}. Live changes stay off.`); }
    const lib = api.g.host?.library, name = `Backup of ${what} before live changes`;
    if (!lib) throw new Error(`There is no Branch Library to keep ${what} in. Live changes stay off.`);
    await lib.put({ device: api.g.entry.id, name, bytes: joined(programMessages(n, d, chOf(api.ctx))), kind: 'sysex', notes: `"${P.nameOf(d)}", as the ${UNIT} held it on ${new Date().toLocaleString()}` });
    if (changes !== then) throw new Error('The connection changed meanwhile. Live changes stay off.');
    if (unit.target !== n) throw new Error('Another user program was selected meanwhile. Live changes stay off.');
    unit.live = n; api.g.setSlotName?.('program', 0, n, P.nameOf(d)); api.g.emit?.('library', name); api.toast?.(`Live changes on. "${P.nameOf(d)}" is kept in the Branch Library.`, 'good'); api.refresh?.();
    return true;
  }
  const liveNote = (ctx) => (isLive(ctx) ? `Live changes are on: each change overwrites user program ${unit.target + 1} in the ${UNIT}. Its backup is in the Branch Library.`
    : `Live changes are off: your changes stay in the editor. Start live changes keeps a backup of user program ${unit.target + 1} first, then each change overwrites it.`);
  /** The program into user place n; a program change first when the unit plays another one (it loads what it plays). */
  function write(d, n, ctx, force = false) {
    same(ctx);
    const pc = changeFor(n), out = [...(pc >= 0 && (force || unit.loaded !== n) ? [programChange(pc, chOf(ctx))] : []), ...programMessages(n, d, chOf(ctx))];
    unit.loaded = pc >= 0 ? n : null; return out;
  }
  /** Load program i (0-255) with a program change, through the unit's own program map. */
  async function play(api, i) {
    unit.map = await memory(api, (await info(api)).map, 128); const pc = changeFor(i);
    if (pc < 0) throw new Error(`No program change loads program ${i + 1}: give it a place in the program map (Settings page).`);
    api.send([programChange(pc, chOf(api.ctx))]); unit.loaded = i; if (i < N) unit.target = i;
  }
  // The unit shows "Storing program n from MIDI" for up to 1.8 s and takes no other program meanwhile (all five OS
  // versions, measured in the emulator); a program change and the memory messages go in at once
  // (after one that loads an algorithm made on the unit, the next program needs a second more).
  // The RP-10 needs 3.8 s, and answers no memory request meanwhile.
  // With an algorithm made on the unit the unit first waits for that (30h), then stores both: 3.4 s.
  const gapAfter = (bytes) => ((bytes[0] & 0xf0) === 0xc0 ? (small ? 100 : 1200) : isTsr(bytes) && bytes[6] === 0x30 ? 4500 : isTsr(bytes) && bytes[6] === 0x42 ? (rp ? 4300 : !small && !(bytes[9] & 1) && bytes[10] < 0x40 ? 500 : 2000) : isTsr(bytes) && bytes[6] === 0x48 ? 40 : 0);

  // ------------------------------------------------------------------ settings
  const S = rp ? { sys: 0, map: 14, devices: 142, send: 146, flags: 1170, output: 1173, cabinet: 1174, pedal: 1175, transmit: 1176, steps: 1178, list: 1179, leds: 1211, pedals: 1212 }
    : { sys: 0, foot: 14, map: 68, devices: 196, send: 200, flags: 1224, output: 1227, used: 1228, table: 1230 };
  const LIST = rp ? S.list : S.foot + 1, STEPS = rp ? S.steps : S.foot + 38;
  const SETTINGS = rp ? 1712 : 1630, TABLE = 400, HEAD = 260, FREE = TABLE - HEAD, GLOBALS = small ? 0 : 20;
  const PEDALS = 10, BANKS = 25; // the RP-10's pedals 0-9: 25 banks each, [what, value] an entry
  /** [offset, length, address] of every block of the settings. */
  const blocks = (I) => (rp ? [[S.sys, 14, I.sys], [S.map, 128, I.map], [S.devices, 4, I.devices], [S.send, 1024, I.send], [S.flags, 3, I.flags], [S.output, 2, I.output],
    [S.pedal, 1, 0x83c43], [S.transmit, 2, 0x83c45], [S.steps, 1, 0x83c59], [S.list, 32, 0x83c5c], [S.leds, 1, 0x83c7c], [S.pedals, 2 * PEDALS * BANKS, 0x83c81]] : [[S.sys, 14, I.sys], [S.foot, 54, I.foot], [S.map, 128, I.map], [S.devices, 4, I.devices], [S.send, 1024, I.send], [S.flags, 3, I.flags],
    ...(t12 ? [[S.output, 1, I.output]] : [[S.used, 2, I.sys - 2], [S.table, TABLE, opt.tableAt]])]);
  function initSettings() {
    const d = new Uint8Array(SETTINGS);
    d.set([0, opt.product, opt.product, 0x90, 0, 0, 0, 0, 0, 0xff, 0, 0xff, 0, 0]);
    for (let i = 0; i < 32; i++) d[LIST + i] = i;
    if (rp) {
      d[9] = d[11] = 0; d[S.flags + 1] = 1; d[S.cabinet] = 2; d[S.pedal] = 4; d[S.transmit + 1] = 16; d[STEPS] = 10;
      for (let p = 0; p < PEDALS; p++) for (let k = 0; k < BANKS; k++) d.set(p > 0 && p < 6 ? (k < BANKS - 1 ? [2, p - 1 + 5 * k] : [[3, 2], [3, 1], [2, 0], [3, 4], [3, 3]][p - 1]) : [k < BANKS - 1 ? 0 : 1, p ? 15 + p : 25], S.pedals + 2 * (p * BANKS + k));
      d.set([1, 0], S.pedals + 2 * 19); // the reset table of the OS has CC 0 for pedal 0 in bank 20
    } else d.set(kind === 'v122' ? [6, 4, 1] : [3, 2, 1], S.foot + 34); if (!rp) { d[STEPS] = 32; d.fill(CHP, S.foot + 45, S.foot + 49); }
    for (let i = 0; i < 128; i++) d[S.map + i] = i;
    d.fill(0x10, S.devices, S.devices + 4);
    if (rp) d[S.devices] = 0;
    for (let i = 0; i < 1024; i++) d[S.send + i] = (i & 255) < 2 * N ? (i & 255) % N : 0;
    if (!rp) d.fill(0xff, S.table);
    return d;
  }
  // the global CC table: a word per controller (0-127, channel pressure; where its list starts), then the lists: a count,
  // then [module, parameter, max (2), min (2)] each
  function globals(d) {
    const out = [];
    for (let cc = 0; cc <= CHP; cc++) {
      const w = w16(d, S.table + 2 * cc); if (w >= FREE) continue;
      const at = S.table + HEAD + w;
      for (let i = 0; i < d[at] && w + 7 + 6 * i <= FREE; i++) { const o = at + 1 + 6 * i; out.push({ cc, id: d[o], j: d[o + 1], max: w16(d, o + 2), min: w16(d, o + 4) }); }
    }
    return out;
  }
  function setGlobals(d, list) {
    const by = new Map(); for (const x of list) if (x && x.cc <= CHP) by.set(x.cc, [...(by.get(x.cc) || []), x]);
    if ([...by.values()].reduce((n, l) => n + 1 + 6 * l.length, 0) > FREE) return false;
    d.fill(0xff, S.table); let w = 0;
    for (const [cc, l] of [...by].sort((a, b) => a[0] - b[0])) {
      d[S.table + 2 * cc] = w & 255; d[S.table + 2 * cc + 1] = w >> 8; let o = S.table + HEAD + w; d[o++] = l.length;
      for (const x of l) { d.set([x.id, x.j, x.max & 255, x.max >> 8, x.min & 255, x.min >> 8], o); o += 6; }
      w += 1 + 6 * l.length;
    }
    d[S.used] = w & 255; d[S.used + 1] = w >> 8;
    return true;
  }
  // every module parameter a global controller can move: value id * 64 + parameter
  const GLOBAL = P.rows.flatMap(([id]) => { const m = P.MODULE.get(id); return m.params.flatMap((p, j) => (p.t === 'F' ? [] : [[id * 64 + j, `${m.name}: ${p.name}`]])); });
  const paramOf = (x) => P.MODULE.get(x?.id)?.params[x?.j] || null;
  const maxOf = (p) => (!p ? 127 : P.isTime(p.t) ? (Number(p.t.slice(1)) - 1) * 100 : (P.listOf(p.t)?.length ?? 128) - 1);
  const put = (d, n, change) => { const l = globals(d), x = { cc: 0, id: GLOBAL[0][0] >> 6, j: GLOBAL[0][0] & 63, min: 0, max: 0, ...l[n], ...change }; if (x.cc > CHP) l.splice(n, 1); else l[Math.min(n, l.length)] = x; setGlobals(d, l); };
  const globalParams = Array.from({ length: GLOBALS }, (_, n) => {
    const base = { group: `Global CC ${n + 1}`, section: 'globals' }, off = (d) => !globals(d)[n];
    const range2 = (key, label) => ({ ...base, key: `g${n}_${key}`, label, min: 0, max: 5000, get: (d) => globals(d)[n]?.[key] ?? 0, set: (d, v) => put(d, n, { [key]: v }), help: `The parameter's value with the controller at ${key === 'max' ? 127 : 0}`,
      dynamic: (d) => { const x = globals(d)[n], p = paramOf(x); if (!x) return { hidden: true }; if (linkTime(p)) return { hidden: false, ...linkTime(p) }; const l = p && P.listOf(p.t, { size: 4 }); return l && p.t[0] !== 'Z' ? { hidden: false, options: l.some(([a]) => a === x[key]) ? l : [...l, [x[key], String(x[key])]] } : { hidden: false, max: maxOf(p) }; } });
    return [
      { ...base, key: `g${n}_cc`, label: 'Controller', options: CC, get: (d) => globals(d)[n]?.cc ?? NO_CC, set: (d, v) => { const was = globals(d)[n]; if (!was && v > CHP) return; put(d, n, was ? { cc: v } : { cc: v, max: linkMax(P.MODULE.get(GLOBAL[0][0] >> 6).params[GLOBAL[0][0] & 63]) }); },
        dynamic: (d) => ({ hidden: n > globals(d).length }), help: 'A controller that moves this parameter in every program that has the module; the rows sort themselves by controller' },
      { ...base, key: `g${n}_par`, label: 'Parameter', options: GLOBAL, get: (d) => { const x = globals(d)[n]; return x ? x.id * 64 + x.j : GLOBAL[0][0]; }, set: (d, v) => { const id = v >> 6, j = v & 63; put(d, n, { id, j, min: 0, max: linkMax(P.MODULE.get(id)?.params[j]) }); }, dynamic: (d) => ({ hidden: off(d) }), help: 'What the controller moves' },
      range2('min', 'Minimum'), range2('max', 'Maximum'),
    ];
  }).flat();
  const nameText = (ctx, i) => { const n = ctx?.names?.program?.get?.(`${Math.floor(i / N)}:${i % N}`); return `${i + 1}${n ? ` ${n}` : ''}`; };
  const programs = (n) => ({ options: Array.from({ length: n }, (_, i) => [i, nameText(null, i)]), dynamic: (d, ctx) => ({ options: Array.from({ length: n }, (_, i) => [i, nameText(ctx, i)]) }) });
  const ON = [[0, 'Off'], [1, 'On']];
  const CHANNELS = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
  /** The RP-10's own settings: cabinet emulator, LEDs, CC pedal, what each pedal does in each bank. */
  function pedalParams() {
    const names = [...Array.from({ length: 2 * N }, (_, i) => [512 + i, i]), ...['Program Up', 'Program Down', 'List Up', 'List Down'].map((t, i) => [769 + i, t]), ...Array.from({ length: 128 }, (_, i) => [i, `Toggle CC ${i}`]), ...Array.from({ length: 128 }, (_, i) => [256 + i, `CC pedal = CC ${i}`])];
    const does = (ctx) => names.map(([v, t]) => [v, typeof t === 'number' ? nameText(ctx, t) : t]), at = (p) => S.pedals + 2 * (((p + 1) % 10) * BANKS + unit.bank), off = [16, 'Off'];
    return [
      { key: 'cabinet', section: 'midi', group: 'Audio', label: 'Cabinet emulator', offset: S.cabinet, options: [[2, 'As in each program'], [0, 'On in all programs'], [1, 'Off in all programs']], help: 'CabEm: Local, All On, All Off' },
      { key: 'leds', section: 'midi', group: 'Display', label: 'LEDs', offset: S.leds, options: [[0, 'Normal'], [1, 'Reversed']], help: 'Reversed: lit where they are dark otherwise' },
      { key: 'ccpedal', section: 'foot', group: 'CC pedal', label: 'Controller', offset: S.pedal, options: [...Array.from({ length: 128 }, (_, i) => [i, `CC ${i}`]), [128, 'No link']], help: 'The controller the CC pedal moves. The factory programs link CC 4' },
      { key: 'pedalch', section: 'foot', group: 'CC pedal', label: 'Transmit channel', offset: S.transmit, options: [...CHANNELS, off], help: 'The channel the CC pedal is sent on' },
      { key: 'togglech', section: 'foot', group: 'CC pedal', label: 'Toggle CC channel', offset: S.transmit + 1, options: [...CHANNELS, off], help: 'Toggle Transmit: the channel the controllers of the pedals are sent on' },
      { key: 'bank', section: 'foot', group: 'Pedalboard', label: 'Show bank', options: Array.from({ length: BANKS }, (_, i) => [i, String(i + 1)]), relayout: true, get: () => unit.bank, set: (_d, v) => { unit.bank = v; }, help: 'The bank whose pedals are shown here. Nothing is changed in the unit' },
      ...Array.from({ length: PEDALS }, (_, p) => ({ key: `pedal${p + 1}`, section: 'foot', group: 'Pedalboard', label: `Pedal ${(p + 1) % 10}`, options: does(null), get: (d) => d[at(p)] * 256 + d[at(p) + 1], set: (d, v) => { d[at(p)] = v >> 8; d[at(p) + 1] = v & 255; },
        dynamic: (d, ctx) => { const v = d[at(p)] * 256 + d[at(p) + 1], L = does(ctx); return { options: L.some(([a]) => a === v) ? L : [...L, [v, 'Nothing']] }; }, help: `What pedal ${(p + 1) % 10} does in the bank shown: a program, a step, a controller to switch, or the controller of the CC pedal` })),
    ];
  }
  const settingsParams = [
    { key: 'channel', section: 'midi', group: 'MIDI', label: 'MIDI Channel', options: [...CHANNELS, [16, 'All channels']], get: (d) => (d[13] ? 16 : d[0] >> 4),
      set: (d, v) => { const c = v & 15; d[13] = v > 15 ? 1 : 0; if (v < 16) { d[0] = c << 4; d.fill((c << 4) | c, 5, 9); } },
      help: 'The unit\'s own "Disabled" is left out: it then takes no SysEx either' },
    { key: 'merge', section: 'midi', group: 'MIDI', label: 'MIDI Merge', options: ON, get: (d) => (d[4] ? 1 : 0), set: (d, v) => { d[4] = d[10] = d[12] = v ? 0xff : 0; }, help: 'On: what comes in goes out again' },
    { key: 'sendprg', section: 'midi', group: 'MIDI', label: 'Send program changes', offset: S.flags + 1, options: ON, hidden: kind === 'v122', help: 'Send Prg' },
    { key: 'dispcc', section: 'midi', group: 'Display', label: 'Show controller changes', offset: S.flags + 2, options: ON, help: 'Disp CC: the unit shows a parameter while a controller moves it' },
    { key: 'banner', section: 'midi', group: 'Display', label: 'Sales banner', offset: S.flags, options: ON, help: `A running text while nobody uses the unit${kind === 'v122' || rp ? '. Controllers do nothing while it runs' : ''}` },
    ...(small ? [{ key: 'output', section: 'midi', group: 'Audio', label: 'Output', offset: S.output, options: [[0, 'Stereo'], [1, 'Mono']], help: 'The outputs together (Mono) or left and right' }] : []),
    ...(rp ? pedalParams() : [0, 1, 2].map((n) => ({ key: `fs${n + 1}`, section: 'foot', group: 'Foot switches', label: `Switch ${n + 1}`, offset: S.foot + 34 + n, options: opt.functions.map((t, v) => [v, t]), help: 'What the foot switch does' }))),
    ...(s2 ? [1, 2, 3].map((n) => ({ key: `fcc${n}`, section: 'foot', group: 'Foot switches', label: `Switch ${n} controller`, offset: S.foot + 45 + n, options: CC.slice(1), dynamic: (d) => ({ hidden: d[S.foot + 33 + n] !== 8 }), help: 'The controller Toggle CC switches between 0 and 127' })) : []),
    { key: 'steps', section: 'foot', group: 'Program list', label: 'Steps', offset: STEPS, options: Array.from({ length: 32 }, (_, i) => [i + 1, String(i + 1)]), help: 'How many programs Prog List Up and Down step through' },
    ...Array.from({ length: 32 }, (_, i) => { const L = programs(2 * N); return { key: `list${i}`, section: 'foot', group: 'Program list', label: `Place ${i + 1}`, offset: LIST + i, options: L.options, dynamic: (d, ctx) => ({ ...L.dynamic(d, ctx), hidden: i >= d[STEPS] }), help: `The program of place ${i + 1} in the list` }; }),
    ...Array.from({ length: 128 }, (_, i) => ({ key: `map${i}`, section: 'map', group: 'Received program changes', label: `MIDI program ${i + 1}`, offset: S.map + i, ...programs(2 * N), help: `The program a received program change ${i + 1} loads` })),
    ...[0, 1, 2, 3].map((n) => ({ key: `dev${n}`, section: 'send', group: 'Devices', label: `Device ${n + 1} channel`, offset: S.devices + n, options: [...CHANNELS, [16, 'Disabled']], help: 'The channel the unit sends this device\'s program changes on' })),
    ...Array.from({ length: 1024 }, (_, i) => i).filter((i) => (i & 255) < 2 * N).map((i) => ({ key: `send${i}`, section: 'send', group: `Device ${(i >> 8) + 1} sends`, label: `Program ${(i & 255) + 1}`, offset: S.send + i, options: SENT, dynamic: (d) => ({ hidden: d[S.devices + (i >> 8)] > 15 }), help: `The program change device ${(i >> 8) + 1} gets when program ${(i & 255) + 1} is loaded` })),
    ...globalParams,
  ];
  async function readSettings(api) {
    const I = await info(api), d = initSettings();
    for (const [o, n, at] of blocks(I)) d.set(await memory(api, at, n), o);
    unit.map = d.slice(S.map, S.map + 128); unit.loaded = null;
    return d;
  }
  /** The writes that turn the settings `old` into d: whole small blocks, the runs that differ in the others. */
  function settingWrites(d, old, I, ch) {
    const out = [];
    for (const [o, n, at] of blocks(I)) {
      let a = 0, z = n - 1; while (a < n && old && d[o + a] === old[o + a]) a++;
      if (a === n) continue; while (old && z > a && d[o + z] === old[o + z]) z--;
      if (n <= 14) { a = 0; z = n - 1; }
      for (let i = a; i <= z; i += 100) out.push(writeMessage(at + i, d.slice(o + i, o + Math.min(z + 1, i + 100)), ch));
    }
    return out;
  }
  /** Read the settings, write what differs, read them back. */
  async function sendSettings(api) {
    const d = Uint8Array.from(api.data), old = await readSettings(api), out = settingWrites(d, old, unit.info, chOf(api.ctx));
    if (!out.length) { api.toast?.('The unit has these settings already.', 'good'); return 0; }
    for (const m of out) await api.g.client.send(m);
    const ctx = { ...api.ctx, channel: d[13] ? chOf(api.ctx) : d[0] >> 4 }, now = await readSettings({ g: api.g, ctx, data: d });
    if (now.some((v, i) => v !== d[i])) throw new Error('The unit did not take every setting. Read them again and check.');
    api.toast?.(`Settings written and read back.${s2 ? ' The unit may show "Xfer aborted": press any key to clear it.' : ''}${chOf(ctx) !== chOf(api.ctx) ? ` Set the editor's MIDI channel to ${chOf(ctx) + 1} now.` : ''}`, 'good', 9000);
    return out.length;
  }

  // ------------------------------------------------------------------ simulator: a small memory with the unit's layout
  function simulate() {
    const mem = new Map(), I = { factory: 0x50000, factoryAt: 0x6f000, user: 0xa0000, userAt: 0x9f000, algs: 0xb0000, algsAt: small ? 0xffffff : 0xb8000 }, L = { foot: 0xc800, sys: 0xe000, map: 0xcc00, devices: 0xcc90, send: 0xcca0 };
    const set = (at, b) => { for (let i = 0; i < b.length; i++) mem.set(at + i, b[i]); }, le = (v, n) => Array.from({ length: n }, (_, i) => (v >> (8 * i)) & 255);
    const h = new Array(HEADER).fill(0), at = (o, v, n) => le(v, n).forEach((x, i) => { h[o + i] = x; });
    at(0, opt.header, 2); at(0x16, opt.firmware, 2); at(0x18, I.factory, 3); at(0x1c, I.factoryAt, 3); at(0x28, I.user, 3); at(0x2c, I.userAt, 3); at(0x30, I.algs, 3); at(0x34, I.algsAt, 3);
    const o1 = rp ? 2 : 0; if (!rp) at(0x41, L.foot, 2); at(0x43 + o1, L.sys, 2); at(0x45 + o1, L.map, 2); at(0x47 + o1, L.devices, 2); at(0x49 + o1, L.send, 2);
    set(opt.header + LOGICAL, h);
    const algs = [...P.ALG.keys()], demo = []; let end = 0;
    for (let i = 0; i < N; i++) { const a = algs[i % algs.length], r = P.encode(P.make(a, `${P.ALG.get(a).name.slice(0, 11).trim()} ${i + 1}`)); set(I.factory + end, r); set(I.factoryAt + 2 * i, le(end, 2)); end += r.length; demo.push(r); }
    set(I.userAt, new Array(256).fill(0xff)); if (!small) set(I.algsAt, new Array(128).fill(0xff));
    const at2 = { sys: L.sys + LOGICAL, foot: L.foot + LOGICAL, map: L.map + LOGICAL, devices: L.devices + LOGICAL, send: L.send + LOGICAL, flags: opt.header + LOGICAL + 0x38, output: opt.header + LOGICAL + (rp ? 0x3f : 0x51) };
    const first = initSettings(); for (const [o, n, a] of blocks(at2)) set(a, first.slice(o, o + n));
    const st = { mem, current: 0, user: new Map(), writes: [], tails: new Map(), algs: [], waiting: null };
    const get = (a, n) => Array.from({ length: n }, (_, i) => mem.get(a + i) ?? 0);
    return {
      state: st,
      handle(m0) {
        const omni = mem.get(at2.sys + 13), ch = (mem.get(at2.sys) ?? 0) >> 4;
        if ((m0[0] & 0xf0) === 0xc0) { if (omni || (m0[0] & 15) === ch) st.current = mem.get(at2.map + (m0[1] & 127)); return []; }
        if (m0[0] !== 0xf0) return null;
        const m = parse(m0) || (isTsr(m0) ? { kind: 'other', ch: m0[4] & 15, cmd: m0[6] } : null); if (!m || !(omni || m.ch === ch)) return [];
        if (m.kind === 'ask') return [msg(m.ch, 0x41, pairs(le(opt.header, 2)))];
        if (m.kind === 'read') return [msg(m.ch, 0x10, [...addr(m.at), m.n, ...pairs(get(m.at, m.n))])];
        if (m.kind === 'write') { set(m.at, m.data); st.writes.push(m.at); return []; }
        if (m.kind === 'algorithm' && !small) { // kept once, each with a number of its own; then the program that waits for it
          let k = st.algs.findIndex((a) => a.join() === Array.from(m.data).join()); if (k < 0) k = st.algs.push(Array.from(m.data)) - 1;
          let end = 0; st.algs.forEach((a, i) => { set(I.algsAt + 2 * i, le(end, 2)); set(I.algs + end, a); end += a.length; }); set(opt.header + LOGICAL + 0x14, le(end, 2));
          if (!st.waiting) return []; const w = st.waiting; st.waiting = null; w.data[0] = k; m.kind = 'program'; m.n = w.n; m.data = w.data;
        } else if (m.kind === 'program' && st.waiting) return []; else if (m.kind === 'program' && needsOwn(m.data)) { st.waiting = m; return []; }
        if (m.kind === 'program') { // the records lie one after another; one that does not fit is not kept
          const kept = new Map(st.user).set(m.n, P.encode(m.data)); let o = 0; const ptr = new Array(256).fill(0xff);
          for (const [n, r] of kept) { ptr[2 * n] = o & 255; ptr[2 * n + 1] = o >> 8; o += r.length; }
          if (o > 0xfffe) return [];
          st.user = kept; set(I.user, [...kept.values()].flat()); set(I.userAt, ptr); st.tails.set(m.n, P.tailOf(m.data)); if (t12) set(opt.mixersAt + m.n, P.tailOf(m.data)); return [];
        }
        if (s2 && m.cmd === 0x01) { const n = unpairs(Array.from(m0).slice(7, -1))[0], own = n < 128 && st.user.has(n); return [msg(m.ch, 0x42, pairs([n & 127, ...(own ? st.user.get(n) : demo[n & 127]), ...(own ? st.tails.get(n) : [0, 2, 0, 0])]))]; }
        return [];
      },
    };
  }

  // ------------------------------------------------------------------ monitor, library
  function describe(raw) {
    if (!isTsr(raw)) return null;
    const m = parse(raw), hex = (v) => v.toString(16).toUpperCase().padStart(5, '0');
    if (!m) return `${UNIT} message`;
    switch (m.kind) {
      case 'ask': return `${UNIT} request: where its memory header is`;
      case 'header': return `${UNIT} answer: its memory header is at ${hex(m.at)}`;
      case 'read': return `${UNIT} memory request: ${m.n} bytes at ${hex(m.at)}`;
      case 'memory': return `${UNIT} memory: ${m.n} bytes at ${hex(m.at)}`;
      case 'write': return `${UNIT} settings write: ${m.data.length} bytes at ${hex(m.at)}`;
      case 'program': return `${UNIT} program ${m.n + 1} "${P.nameOf(m.data)}" (${P.algName(m.data)})`;
      case 'algorithm': return `${UNIT} algorithm made on the unit: ${P.modulesIn(m.data).length} modules`;
      case 'all': return `${UNIT} block of a whole memory dump`;
      default: return m.cmd === 0x01 ? `${UNIT} program request` : `${UNIT} command ${m.cmd.toString(16).toUpperCase().padStart(2, '0')}h`;
    }
  }
  function libraryItems(msgs) {
    const items = []; let open = null; // the program whose algorithm comes next
    for (const raw of msgs) {
      const m = parse(raw), last = open; open = null;
      if (m?.kind === 'algorithm' && last) { P.setOwn(last.data, m.data); last.msgs.push(Uint8Array.from(raw)); continue; }
      if (m?.kind === 'algorithm') { items.push({ key: `a${items.length}`, label: 'Algorithm made on the unit', name: '', object: null, msgs: [Uint8Array.from(raw)] }); continue; }
      if (m?.kind === 'program') items.push({ key: `p${m.n}`, label: `Program ${m.n + 1}`, name: P.nameOf(m.data), object: 'program', data: m.data, msgs: [Uint8Array.from(raw)] });
      if (m?.kind === 'program') { if (needsOwn(m.data)) open = items.at(-1); }
      else if (m?.kind === 'all' || m?.kind === 'write') items.push({ key: `x${items.length}`, label: describe(raw), name: '', object: null, msgs: [Uint8Array.from(raw)] });
      else if (m?.kind === 'other' || !m) items.push({ key: `x${items.length}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [raw] });
    }
    return items;
  }
  /** The program of these messages, with its algorithm. */
  const fromMessages = (msgs) => { const list = msgs.map(parse), i = list.findIndex((m) => m?.kind === 'program'); if (i < 0) return null; const d = list[i].data; if (needsOwn(d) && list[i + 1]?.kind === 'algorithm') P.setOwn(d, list[i + 1].data); return d; };
  /** Programs of a file without the algorithm they use. */
  function sendQuestion(msgs) {
    const list = msgs.map(parse), bad = list.filter((m, i) => m?.kind === 'program' && needsOwn(m.data) && list[i + 1]?.kind !== 'algorithm').map((m) => `"${P.nameOf(m.data)}"`);
    return bad.length ? { title: 'Algorithm missing', text: `${bad.slice(0, 5).join(', ')}${bad.length > 5 ? ` and ${bad.length - 5} more` : ''}: made with an algorithm that is not in this file. The ${UNIT} then waits for that algorithm and takes no other program until you press a key on it. Leave ${bad.length > 1 ? 'these programs' : 'this program'} out.`, ok: 'Send all the same' } : null;
  }
  /** Why a stored message is not sent back: only programs and their algorithms go to the unit from a file. */
  const skipOnSend = (raw) => { if (!isTsr(raw)) return null; const k = parse(raw)?.kind; return k === 'program' || k === 'algorithm' ? null : `message(s) that are no program: they could clear or damage the ${UNIT}'s memory`; };
  async function completeDump(g) {
    return startTransfer(g, {
      title: 'Complete dump', text: `The ${N} user programs.`, direction: 'read', exclusive: false, hold: false,
      run: async (io) => {
        const api = { g, ctx: g.ctx }, T = await pointers(api), out = [];
        for (let i = 0; i < N; i++) {
          if (io.signal.aborted) throw new Error('Stopped.');
          io.progress(i, N, `Program ${i + 1}`);
          if (T.user(i) === null) continue;
          const d = await readProgram(api, i, T), m = joined(programMessages(i, d, chOf(g.ctx))); out.push(...m); io.tally(m.length); g.setSlotName?.('program', 0, i, P.nameOf(d));
        }
        if (!out.length) throw new Error('The unit holds no user programs: every place still plays its factory program.');
        await g.host.library.put({ device: g.entry.id, name: `User programs ${new Date().toLocaleString()}`, bytes: Uint8Array.from(out), kind: 'sysex', notes: 'The user programs; places that play their factory program are left out' });
        g.emit?.('library'); return out.length;
      },
      done: (t) => `${UNIT} read (${t}): the user programs are in the Branch Library.`,
    });
  }

  // ------------------------------------------------------------------ Head Library translator
  // The modules become effects.reverb / delay / chorus / modulation / eq: each value as a fraction of its page's range,
  // from the first module of the kind that is on. The exact program goes into extra.
  const FAMILY = 'digitech-tsr';
  const KINDS = [['reverb', /Verb|Reverb|Rvrb|Revrb/i], ['delay', /Delay|Dly/], ['chorus', /Chorus/], ['flanger', /Flange/], ['phaser', /Phaser/], ['pitch', /Pitch|Detune|Whammy|Arpegg/], ['eq', /EQ/]];
  const kindOf = (m) => (m && !m.front && !isMixer(m) ? KINDS.find(([, re]) => re.test(m.name))?.[0] : null);
  const kindsOf = (a) => new Set(a.mods.map((m) => kindOf(P.MODULE.get(m.id))).filter(Boolean));
  /** The value of the first parameter like re in the first module of the kind: [index, last value], or null. */
  function find(d, want, re) { const L = P.placesOf(d).list; const i = L.findIndex((x) => x.p && x.p.t !== 'F' && kindOf(P.MODULE.get(x.id)) === want && re.test(x.p.name)); return i < 0 ? null : { i, max: maxOf(L[i].p), time: P.isTime(L[i].p.t) }; }
  const RE = { time: /RT60|RTMid|Decay Time|Reverb Time|Delay Time/, pre: /Predelay|Pre-Delay|Predly/, feedback: /Feedb/, rate: /Speed/, depth: /Depth/ };
  const frac = (d, w, re) => { const f = find(d, w, re); return f ? Math.min(1, (f.time ? d[VAL + f.i] * 100 + d[VAL + f.i + 1] : d[VAL + f.i]) / Math.max(1, f.max)) : undefined; };
  function setFrac(d, w, re, v, r, what) {
    const f = find(d, w, re); if (!f || v === undefined || v === null || Number.isNaN(v)) return;
    const x = Math.round(Math.max(0, Math.min(1, v)) * f.max); if (f.time) { d[VAL + f.i] = Math.floor(x / 100); d[VAL + f.i + 1] = x % 100; } else d[VAL + f.i] = x;
    r.approximated.push(what);
  }
  /** The RP-10's distortion from another sound's. */
  function dirt(d, x, r) {
    if (!rp || !x || (x.level ?? 1) <= 0) return false;
    d[VAL + 3] = 1; d[VAL + 4] = /over|blues|tube/i.test(x.type || '') ? 2 : /fuzz|grunge|rat/i.test(x.type || '') ? 0 : 1; d[VAL + 5] = Math.round(Math.max(0, Math.min(1, x.drive ?? 0.5)) * 22); r.approximated.push('Distortion');
    return true;
  }
  const drop = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  function toCommon(d) {
    const has = new Set(P.modsOf(d).map((m) => kindOf(P.MODULE.get(m.id))).filter(Boolean)), type = P.algName(d), effects = {};
    if (has.has('reverb')) effects.reverb = drop({ type, time: frac(d, 'reverb', RE.time) ?? 0.5, preDelay: frac(d, 'reverb', RE.pre), level: 1 });
    if (has.has('delay')) effects.delay = drop({ type, time: frac(d, 'delay', RE.time) ?? 0.5, feedback: frac(d, 'delay', RE.feedback) ?? 0, level: 1 });
    for (const k of ['chorus', 'flanger', 'phaser']) if (has.has(k) && !effects.modulation) effects.modulation = { type: k.toUpperCase(), rate: frac(d, k, RE.rate) ?? 0.5, depth: frac(d, k, RE.depth) ?? 0.5, level: 1 };
    if (effects.modulation?.type === 'CHORUS') effects.chorus = { ...effects.modulation };
    if (has.has('eq')) effects.eq = { type, level: 1 };
    if (rp && d[VAL + 3]) effects.distortion = { type: P.listOf('p4')[d[VAL + 4]]?.[1] ?? '', drive: Math.min(1, d[VAL + 5] / 22), level: 1 };
    const L = P.placesOf(d).list, bytes = Array.from(d);
    return { model: 1, kind: 'effect', name: P.nameOf(d), effects, extra: { family: FAMILY, model: opt.id, kind, algorithm: type, places: L.map((x) => `${x.title}: ${x.p?.name ?? ''}`), values: Array.from(d.slice(VAL, VAL + d[AT.nv])), data: bytes, match: hashBytes(d) } };
  }
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra;
    if (x?.family === FAMILY && x.kind === kind && Array.isArray(x.data) && (x.data.length === SIZE || x.data.length === AT.own)) { // (AT.own: kept before algorithms went along)
      const d = new Uint8Array(SIZE); d.set(x.data.map((v) => v & 255)); r.mapped.push(`Program (exact, ${P.algName(d)})`); return { data: d, report: tidy(r) };
    }
    const fx = c?.effects || {}, on = (e) => e && (e.level ?? 1) > 0, mod = String(fx.modulation?.type || ''), want = new Set();
    if (on(fx.reverb)) want.add('reverb'); if (on(fx.delay)) want.add('delay'); if (on(fx.chorus) || /CHORUS/i.test(mod)) want.add('chorus'); if (/FLANG/i.test(mod)) want.add('flanger'); if (/PHASE/i.test(mod)) want.add('phaser');
    if (!want.size && rp && on(fx.distortion)) { const d = P.make(0x60, c?.name || 'Program'); dirt(d, fx.distortion, r); return { data: d, report: tidy(r) }; } // 60h: no DSP effect
    if (!want.size) { r.dropped.push('No effect in the source sound: the program keeps its algorithm and values'); return { data: Uint8Array.from(base || init()), report: tidy(r) }; }
    // another TSR's program: an algorithm of the same name first; else the one with every wanted effect and the fewest others
    const twin = x?.family === FAMILY ? [...P.ALG.values()].find((a) => a.name.toLowerCase() === String(x.algorithm).toLowerCase()) : null;
    let best = twin, score = -1e9;
    if (!twin) for (const a of P.ALG.values()) { if (s2 && a.v >= 0x5a) continue; const has = kindsOf(a); let s = 0; for (const k of want) s += has.has(k) ? 10 : -20; for (const k of has) if (!want.has(k)) s -= 2; if (s > score) { score = s; best = a; } }
    const d = P.make(best.v, c?.name || 'Program');
    r.approximated.push(`Algorithm ${best.name}`);
    if (twin && Array.isArray(x.places)) { let n = 0; P.placesOf(d).list.forEach((q, i) => { const j = x.places.indexOf(`${q.title}: ${q.p?.name ?? ''}`), v = x.values?.[j]; if (j >= 0 && Number.isInteger(v) && v <= (q.p.t === 'F' ? 99 : P.isTime(q.p.t) ? Number(q.p.t.slice(1)) - 1 : maxOf(q.p))) { d[VAL + i] = v; n++; } }); r.approximated.push(`${n} of ${d[AT.nv]} values`); }
    else {
      if (fx.reverb) { setFrac(d, 'reverb', RE.time, fx.reverb.time, r, 'Reverb time'); setFrac(d, 'reverb', RE.pre, fx.reverb.preDelay, r, 'Pre-delay'); }
      if (fx.delay) { setFrac(d, 'delay', RE.time, fx.delay.time, r, 'Delay time'); setFrac(d, 'delay', RE.feedback, fx.delay.feedback === undefined ? undefined : fx.delay.feedback * 0.9, r, 'Delay feedback'); }
      const m = fx.modulation || fx.chorus; if (m) for (const k of ['chorus', 'flanger', 'phaser']) if (want.has(k)) { setFrac(d, k, RE.rate, m.rate, r, 'Modulation rate'); setFrac(d, k, RE.depth, m.depth, r, 'Modulation depth'); }
    }
    const dirty = !twin && dirt(d, fx.distortion, r);
    for (const k of Object.keys(fx)) if (!['reverb', 'delay', 'chorus', 'modulation', 'eq', ...(dirty || (rp && twin) ? ['distortion'] : [])].includes(k)) r.dropped.push(`Effect ${k}`);
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------------ definition
  const FIRST = [...P.ALG.values()].find((a) => { const k = kindsOf(a); return k.has('reverb') && k.has('delay') && k.has('chorus'); }) || P.ALG.values().next().value;
  function init() { return P.make(FIRST.v, 'Init'); }
  /** The modules of algorithm v as blocks; on the TSR-24S each with the modules it takes its signal from. */
  function drawAlgorithm({ value }) {
    const a = P.ALG.get(value); if (!a) return blockChain([]);
    const label = (m) => `${P.MODULE.get(m.id)?.short || 'In'}${m.letter ? ` ${String.fromCharCode(m.letter)}` : ''}`;
    return blockChain(a.mods.filter((m) => m.id < 126).map((m) => {
      if (!m.from.length) return label(m);
      const src = [...new Set(m.from.filter(([, o]) => o !== 0xfe && o !== 0xff).map(([s]) => (s === 0xff ? 'In' : label(a.mods[s]))))];
      return { label: label(m), sub: src.length ? `from ${src.join(', ')}` : '' };
    }));
  }
  const held = (n, ctx) => ctx?.names?.program?.get?.(`0:${n}`) || null;
  const replaces = (verb, n, d, ctx) => { const now = held(n, ctx); return `${verb} "${P.nameOf(d)}" into user program ${n + 1}? It replaces ${now ? `"${now}"` : 'what is there'}.`; };
  const own128 = `The ${UNIT} plays a program only from its memory. It needs about ${rp ? 'four' : 'two'} seconds to take one. If it shows "Prg too large", its program memory is full: the program is not stored; press any key on the unit.`;
  const def = {
    unitSetup: [
      { name: 'MIDI Channel', value: 'The editor\'s channel, or all channels', where: opt.where, need: 'everything this editor does.', required: true, more: 'The unit takes no SysEx on another channel, and none at all with MIDI Disabled.' },
    ],
    coverage: `Edits the ${UNIT}'s programs (${P.ALG.size} factory algorithms, every page of their modules, controller links) and its MIDI and ${rp ? 'pedal' : 'foot switch'} settings. Reads and stores the ${N} user programs, reads the factory programs. ${opt.os}. Checked with the unit's own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x00, 0x00, 0x10], model: opt.product },
    deviceId: false, identity: false, keyboard: false,
    minGap: 20, gapAfter, describe, recognise: isTsr, isOwn: isTsr,
    isRequest: (raw) => { const m = parse(raw); return m?.kind === 'ask' || m?.kind === 'read' || (m?.kind === 'other' && m.cmd === 0x01); },
    requests: [{ label: 'Memory header address (which OS)', bytes: (ctx) => askHeader(chOf(ctx)), timeout: 3000 }],
    completeDump, completeDumpTitle: 'Read the user programs and save them in the Branch Library',
    skipOnSend, simulate, libraryItems, sendQuestion,
    objects: [
      {
        key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, init,
        fetch: async (api) => { unit.live = null; const d = await readProgram(api, unit.target); await play(api, unit.target).catch(() => {}); return d; },
        receive: (raw) => { const m = parse(raw); return m?.kind === 'program' ? m.data : null; },
        params: programParams,
        sections: [...(rp ? [{ key: 'preamp', label: 'Preamp' }] : []), { key: 'effects', label: 'Effects' }, { key: 'mixers', label: 'Mixers' }, { key: 'links', label: rp ? 'Links' : 'Links and keys' }],
        emptySection: () => null,
        sendParam: (_p, _v, d, ctx) => (isLive(ctx) ? write(d, unit.target, ctx) : null), get notLive() { return !isLive(); }, warning: liveNote,
        actions: [
          { label: 'Start live changes', title: 'Keep a backup of the selected user program, then write each change into it', available: (g) => !isLive(g?.ctx), run: startLive },
          { label: 'Stop live changes', title: 'Changes stay in the editor again', available: (g) => isLive(g?.ctx), run: (api) => { unit.live = null; api.refresh?.(); } },
        ],
        name: P.nameOf, setName: P.setName,
        nameField: { length: NAME, get: P.nameOf, set: (d, t) => { P.setName(d, t); return d; }, help: 'Up to 16 characters: letters, digits and symbols. The unit shows ~ as an arrow and \\ as a yen sign.', send: (d, ctx) => (isLive(ctx) ? write(d, unit.target, ctx) : null) },
        category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon, cols: 4,
        target: { label: 'User program', title: 'The user program that Write and load and live changes overwrite', options: (ctx) => Array.from({ length: N }, (_, i) => [i, nameText(ctx, i)]), value: () => unit.target, set: (v) => { unit.target = Number(v); unit.live = null; } },
        namesFrom: ['program'],
        note: own128,
        toSyx: (d, ctx) => joined(programMessages(unit.target, d, chOf(ctx))),
        fromSyx: fromMessages,
        sendAll: { label: 'Write and load', build: (d, ctx) => write(d, unit.target, ctx, true), question: (d, ctx) => replaces('Write', unit.target, d, ctx) },
        generator: fxGenerator({
          params: programParams, alg: 'alg',
          note: `The ${UNIT} plays a program only from its memory: Play writes the result into the user program selected on the Program page. That program is read and kept first; leaving the page asks whether to keep the result or put it back.`,
          playInto: { slot: () => unit.target, bank: 0, label: (n) => `user program ${n + 1}`, held, read: (api, n) => readProgram(api, n), write: (d, n, ctx) => write(d, n, ctx, true), syx: (d, n, ctx) => programMessages(n, d, chOf(ctx)) },
        }),
        galleries: [{ key: 'algorithms', page: 'Algorithms', icon: '▦', param: 'alg', after: 'effects', note: s2 ? 'The modules of each algorithm; the small line says where a module takes its signal from.' : 'The modules of each algorithm, in the unit\'s order.', label: (v) => P.ALG.get(v)?.name ?? 'Your algorithm', draw: drawAlgorithm }],
        slots: {
          label: 'Programs', banks: [[0, `User 1-${N}`], [1, `Factory ${N + 1}-${2 * N}`]], count: () => N, slotLabel: (bank, i) => String(N * bank + i + 1),
          note: (bank) => (bank ? `Built into the unit. Play needs a place for the program in the program map (Settings page).${s2 ? ' Without the PPC-200 card they end at 240.' : ''}` : 'A user program that was never stored plays the factory program of its number. Play sends the program change that loads it.'),
          writable: (bank) => bank === 0, name: P.nameOf,
          play: (api, bank, i) => play(api, N * bank + i),
          fetch: async (api, bank, i) => { unit.live = null; const d = await readProgram(api, N * bank + i); if (!bank) unit.target = i; return d; },
          scanBank: (api, bank, onName, stop) => readNames(api, bank, onName, stop),
          store: (_bank, i, ctx, d) => programMessages(i, d, chOf(ctx)),
          storeQuestion: (_bank, i, ctx, d) => replaces('Store', i, d, ctx),
        },
      },
      {
        key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: SETTINGS, notLive: true, mainlib: false, generator: false, namesFrom: ['program'],
        init: initSettings, fetch: readSettings, params: settingsParams, cols: 4,
        sections: [{ key: 'midi', label: 'MIDI and unit' }, { key: 'foot', label: rp ? 'Pedals' : 'Foot switches' }, { key: 'map', label: 'Program map' }, { key: 'send', label: 'Send map' }, ...(GLOBALS ? [{ key: 'globals', label: 'Global CCs' }] : [])],
        note: `Changes stay here until you send them. The LCD contrast${rp ? ' and the pedal calibration are' : ' is'} set on the unit only.`,
        actions: [{ label: `Send to the ${UNIT}`, sends: true, title: 'Read the settings, write what differs, read them back', run: async (api) => {
          if (!(await api.confirm('Send the settings', `Write these settings into the ${UNIT}? Read them first, so that you change only what you want.`, 'Send'))) return false; await sendSettings(api); return true;
        } }],
      },
    ],
    midiNotes: [
      `SysEx F0 00 00 10 <channel - 1> ${opt.product.toString(16)} <command> ... F7. A byte travels as two: bit 7, then bits 6-0.`,
      'The editor reads the unit\'s memory (06h), stores programs (42h) and writes settings (48h), at the addresses the unit\'s own header gives.',
      rp ? 'Commands 20h and 21h restart the RP-10; 30h, 41h and 47h write its algorithms, its whole memory or the sound processor: the editor never sends them and leaves them out of dumps sent back.' : `Commands 20h, 21h and 22h stop, restart or clear the ${UNIT}, and a whole memory dump (41h) that breaks off clears it: the editor never sends them and leaves them out of dumps sent back.`,
      `A program change loads a program through the program map. Controllers move the parameters linked to them. Notes are ignored${kind !== 'v122' ? '' : ' (MIDI Merge passes them on)'}.`,
    ],
  };
  return { def, P, unit, S, N, parse, programMessage, programMessages, algorithmMessage, programChange, writeMessage, readMessage, askHeader, readProgram, readSettings, sendSettings, readNames, play, changeFor, startLive, isLive, settingWrites, initSettings, globals, setGlobals, blocks, info, programParams, settingsParams, valueParams, toCommon, fromCommon, simulate, loose, targets, write, drawAlgorithm, LINKS };
}
const SENT = [...Array.from({ length: 128 }, (_, i) => [i, String(i + 1)]), [128, 'Disabled']];
