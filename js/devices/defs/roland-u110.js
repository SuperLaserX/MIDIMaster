// Roland U-110 (OS 2.00 and 2.03). From its own operating system, run in an emulator (tools/roland/la/u110.mjs,
// tests/roland-u110-emu.test.js); docs/devices/roland-u110.md.
//
// - The patch being played: read in one request, every setting changed by its own message.
// - The patch memory comes on request only as a whole (about 6 seconds); single places can be written. With MEM. PROTECT on the unit
//   refuses them on its display only, so a store switches it off first (it is part of the setup, which the editor reads).
// - The SysEx device number is the unit's CTRL CHANNEL: when nothing answers, the editor asks with the other 15.
import * as U from './roland-u110-data.js';
import { partToCommon, partFromCommon, patchToCommon, patchFromCommon } from './roland-u110-translate.js';

const { PARTS, PLACES, BLOCK, G } = U;
const NAME = 'U-110', MEMORY = 2 * PLACES; // messages of the whole memory
const devOf = (ctx) => (ctx?.deviceId ?? 15) & 15;
const place = (i) => `P-${String(i + 1).padStart(2, '0')}`;
const SILENT = `The ${NAME} does not answer. Set EXCLUSIVE to ON (SETUP > MIDI).`;

// ------------------------------------------------------------------ what is known of the unit
let part = 0; // the part the Part page edits
const live = { g: null }; // the connected unit
const states = new WeakMap();
/** mem: the 64 patches as last read or stored. */
const stateOf = (x) => { const key = x?.loadedKeys ?? x?.loaded ?? x ?? states; if (!states.has(key)) states.set(key, { mem: null }); return states.get(key); };
const has = (ctx, key) => !!(ctx?.data?.[key] && ctx.loaded?.has(key));
const keep = (ctx, key, d) => { if (!ctx?.data) return; ctx.data[key] = d; ctx.loaded?.add?.(key); };
const slice = (d, p = part) => d.slice(U.partAt(p), U.partAt(p) + U.PART);
/** The patch being played, and the part of it on the Part page. */
function know(ctx, d) { keep(ctx, 'performance', d); keep(ctx, 'patch', slice(d)); return d; }
const partInto = (ctx, d) => { if (has(ctx, 'performance')) { const all = ctx.data.performance.slice(); all.set(d.subarray(0, U.PART), U.partAt(part)); keep(ctx, 'performance', all); } };

// ------------------------------------------------------------------ reading
const kindOf = (raw, kind) => U.parse(raw)?.kind === kind;
const rawsOf = (r) => r.messages.map((m) => m.raw ?? m);
/** One request, all its answers: `count` messages of `kind`. */
async function read(api, bytes, kind, count, timeout) {
  const { client } = api.g, got = [];
  await client.request(Uint8Array.from(bytes), { collect: (_m, raw) => { const x = U.parse(raw); if (x?.kind !== kind) return false; got.push(x); return true; }, complete: () => got.length >= count, quiet: 1500, resolveOnQuiet: true, timeout });
  if (got.length < count) throw new Error(`Only ${got.length} of ${count} parts arrived. Try again.`);
  return got;
}
/** The setup; it also finds the unit's CTRL CHANNEL, which is its device number. */
async function readSetup(api) {
  const { g } = api, first = devOf(g.ctx);
  live.g = g;
  for (const dev of [first, ...U.CHANNELS.map(([c]) => c).filter((c) => c !== first)]) {
    let x = null;
    try { [x] = await read(api, U.REQUEST.setup(dev), 'setup', 1, dev === first ? 700 : 250); } catch (err) { if (/parts arrived/.test(err.message)) throw err; continue; }
    if (dev !== first) { g.deviceId = dev; api.toast?.(`The ${NAME} listens on CTRL CHANNEL ${dev + 1}: device ID ${dev} set.`, 'good', 5000); }
    const d = U.cleanSetup(x.data);
    keep(g.ctx, 'system', d);
    return d;
  }
  throw new Error(SILENT);
}
async function readPatch(api) {
  if (!has(api.g.ctx, 'system')) await readSetup(api); // the first read of a connection: is this its Ctrl Channel?
  const got = await read(api, U.REQUEST.patch(devOf(api.g.ctx)), 'temp', 2, 1500).catch((err) => { throw new Error(/parts arrived/.test(err.message) ? err.message : SILENT); });
  return know(api.g.ctx, got.reduce((d, x) => U.applyPatch(x, d), U.initPatch()));
}
/** The 64 patches: read once a session, or again when asked. */
function readMemory(api, again = false) {
  const { g } = api, s = stateOf(g);
  if (s.mem && !again) return Promise.resolve(s.mem);
  return s.reading ??= (async () => {
    const mem = memoryOf(await read(api, U.REQUEST.memory(devOf(g.ctx)), 'place', MEMORY, 2500));
    if (!mem.every(Boolean)) throw new Error('Part of the memory did not arrive. Read it again.');
    s.mem = mem;
    mem.forEach((d, i) => g.setSlotName?.('performance', 0, i, U.getName(d)));
    g.emit?.('names', 'performance');
    return mem;
  })().finally(() => { s.reading = null; });
}
/** The patches of parsed memory messages: 64 places, null where one is not whole. */
function memoryOf(blocks) {
  const raw = Array.from({ length: PLACES }, () => ({ d: new Uint8Array(U.PATCH), n: 0 }));
  for (const x of blocks) if (x.kind === 'place' && raw[x.i]) { x.data.forEach((v, k) => { if (x.at + k < U.PATCH) raw[x.i].d[x.at + k] = v; }); raw[x.i].n |= x.at ? (x.data.length >= U.PATCH - BLOCK ? 2 : 0) : x.data.length === BLOCK ? 1 : 0; }
  return raw.map((x) => (x.n === 3 ? U.cleanPatch(x.d) : null));
}

// ------------------------------------------------------------------ storing
/** The setup with MEM. PROTECT off, when it is known to be on. */
function unprotect(ctx) {
  if (!has(ctx, 'system') || !(ctx.data.system[0] & 1)) return [];
  const d = ctx.data.system.slice(); d[0] &= ~1; keep(ctx, 'system', d);
  return [U.setupMsg(devOf(ctx), U.cleanSetup(d))];
}

// ------------------------------------------------------------------ the pages
const PAGES = [G.bas, G.levl, G.pit, G.lfo];
const groupInfo = { [G.levl]: { envelope: false }, [G.lfo]: { envelope: false } }; // offsets and vibrato times: no curve of their own
const performance = {
  key: 'performance', page: 'Patch', icon: '\u25a6', label: 'Patch', size: U.PATCH, init: U.initPatch, params: U.patchParams, cols: 2, groupInfo, autoLoad: true,
  sections: [{ key: 'common', label: 'Common' }, ...PARTS.map((p) => ({ key: `part${p}`, label: `Part ${p + 1}` }))], sectionLabel: 'Part',
  name: U.getName,
  nameField: { length: 10, chars: U.NAME_CHARS, help: 'Letters, digits, spaces and punctuation, but not @ \\ ^ ` | ~', get: U.getName, set: U.withName, send: (d, ctx) => U.nameMsg(devOf(ctx), d) },
  multi: {
    page: 'MIDI channels', label: 'Parts', count: 6, section: (i) => `part${i}`, partLabel: (i) => `Part ${i + 1}`,
    columns: [{ label: 'Channel', params: ['MIDI Rcv. Ch'], role: 'channel' }, { label: 'Tone', params: ['Card', 'Tone'], role: 'patch' }, { label: 'Output', params: ['Output Asgn'] }, { label: 'Level', params: ['Part Level'] }, { label: 'Keys', params: ['Key Range Lo', 'Key Range Hi'] }],
    on: (i, d) => d[U.partAt(i) + 11] >> 5 < 6, channels: U.CHANNELS,
    note: 'Parts on the same channel play together. A program change on a part\'s channel chooses its tone; on the Ctrl Channel (Setup page) it chooses a patch.',
  },
  note: 'What the U-110 plays now: up to six parts. Changes are heard at once and stay out of the memory until you store them.',
  fetch: readPatch,
  sendParam: (p, _v, d, ctx) => { keep(ctx, 'patch', slice(d)); return p.part === undefined ? U.commonMsg(devOf(ctx), p, d) : U.partMsg(devOf(ctx), p.part, p, d); },
  sendAll: { label: 'Send', title: `Play it on the ${NAME} without storing it`, build: (d, ctx) => { const x = U.cleanPatch(d); keep(ctx, 'patch', slice(x)); return U.patchMsgs(devOf(ctx), x); } },
  receive: (raw, d) => U.applyPatch(U.parse(raw), d),
  toSyx: (d, ctx) => U.patchMsgs(devOf(ctx), U.cleanPatch(d)),
  fromSyx: (msgs) => libraryItems(msgs).find((x) => x.object === 'performance')?.data ?? null,
  toCommon: patchToCommon, fromCommon: patchFromCommon,
  slots: {
    label: 'Patches', banks: [[0, 'Internal']], count: PLACES, slotLabel: (_b, i) => place(i), needs: 'reply', storeNeeds: 'sysex', name: U.getName,
    scanBank: async (api, _b, onName) => { (await readMemory(api, true)).forEach((d, i) => onName(i, U.getName(d))); },
    fetch: async (api, _b, i) => (await readMemory(api))[i].slice(),
    store: (_b, i, ctx, d) => { const s = stateOf(ctx), x = U.cleanPatch(d); if (s.mem) s.mem[i] = x; return [...unprotect(ctx), ...U.placeMsgs(devOf(ctx), i, x)]; },
    storeQuestion: (_b, i, ctx) => `Replace patch ${place(i)}?${!has(ctx, 'system') ? ' MEM. PROTECT must be OFF.' : ctx.data.system[0] & 1 ? ' MEM. PROTECT is ON: it is switched off first and stays off.' : ''}`,
    // the unit says "Memory Protected" on its display only, so ask for the switch
    stored: async (api) => { const ok = !((await readSetup(api))[0] & 1); if (!ok) stateOf(api.g).mem = null; return ok; },
    play: async (api, _b, i) => { const d = (await readMemory(api))[i]; api.send(U.patchMsgs(devOf(api.g.ctx), d)); know(api.g.ctx, d.slice()); api.g.setObjectData?.('performance', d); },
    note: 'The memory is read as a whole, about 6 seconds.',
  },
  actions: [{ label: 'Read memory', title: `Read the 64 patches again, after something was stored on the ${NAME} itself`, needs: 'reply', run: async (api) => { try { await readMemory(api, true); api.toast?.('Memory read', 'good', 1500); } catch (err) { api.toast?.(err.message, 'warn', 8000); } } }],
};
const onePart = {
  key: 'patch', page: 'Part', icon: '\u25c6', label: 'Part', size: U.PART, init: U.initPart, params: U.partParams, cols: 2, groupInfo, layout: PAGES.map((group) => ({ group })),
  name: (d) => U.toneLabel(d[0] & 31, d[1]),
  target: {
    label: 'Edit', title: 'The part this page shows and changes', value: () => String(part), options: () => PARTS.map((p) => [String(p), `Part ${p + 1}`]),
    set: (v) => { part = Number(v) || 0; const c = live.g?.ctx; if (has(c, 'performance')) keep(c, 'patch', slice(c.data.performance)); },
  },
  note: 'One part of the patch, to load sounds from the Head Library into it. The Patch page has all six.',
  generator: { exclude: ['media', 'out', 'ch', 'pgm', 'map', 'lo', 'hi'] },
  fetch: async (api) => slice(await readPatch(api)),
  sendParam: (p, _v, d, ctx) => { partInto(ctx, d); return U.partMsg(devOf(ctx), part, p, d); },
  sendAll: { label: 'Send', title: `Put it into the part on the ${NAME}, not stored`, build: (d, ctx) => { const x = U.cleanPart(d); partInto(ctx, x); return U.partMsgs(devOf(ctx), part, x); } },
  receive: (raw, d) => U.applyPart(U.parse(raw), d, part),
  toSyx: (d, ctx) => U.partMsgs(devOf(ctx), part, U.cleanPart(d)),
  fromSyx: (msgs) => { const all = libraryItems(msgs), one = all.find((x) => x.object === 'patch'), whole = all.find((x) => x.object === 'performance'); return one?.data ?? (whole ? slice(whole.data) : null); },
  toCommon: partToCommon, fromCommon: partFromCommon,
};
const maps = {
  key: 'map', page: 'Program maps', icon: '\u21c4', label: 'Program maps', size: U.MAPS, init: U.initMaps, params: U.mapParams, sections: U.mapSections, sectionLabel: 'Map', layout: U.mapLayout, cols: 2, mainlib: false,
  note: 'Which tone a program change chooses. Each part uses one of the six maps (Pgm~Tone Map). Changes are kept at once.',
  fetch: async (api) => (await read(api, U.REQUEST.maps(devOf(api.g.ctx)), 'map', U.MAPS / BLOCK, 1500)).reduce((d, x) => U.applyMaps(x, d), U.initMaps()),
  sendParam: (p, _v, d, ctx) => U.mapMsg(devOf(ctx), p.block, d),
  sendAll: { label: 'Send', title: `Replace all six maps in the ${NAME}`, build: (d, ctx) => U.mapMsgs(devOf(ctx), U.cleanMaps(d)) },
  receive: (raw, d) => U.applyMaps(U.parse(raw), d),
  toSyx: (d, ctx) => U.mapMsgs(devOf(ctx), U.cleanMaps(d)),
  fromSyx: (msgs) => libraryItems(msgs).find((x) => x.object === 'map')?.data ?? null,
};
/** The unit listens to its new Ctrl Channel from now on; the names read stay. */
function follow(ch) {
  const g = live.g;
  if (!g || devOf(g.ctx) === ch) return;
  g.deviceId = ch;
  stateOf(g).mem?.forEach((d, i) => g.setSlotName?.('performance', 0, i, U.getName(d)));
}
const system = {
  key: 'system', page: 'Setup', icon: '\u2699', label: 'Setup', size: U.SETUP, init: U.initSetup, params: U.setupParams.map((p) => (p.key === 'ctrl' ? { ...p, after: (_d, v) => { follow(v); } } : p)), cols: 2, mainlib: false, autoLoad: true,
  note: 'Kept at once. Exclusive stays ON: without it the U-110 takes nothing from here.',
  fetch: readSetup,
  sendParam: (_p, _v, d, ctx) => U.setupMsg(devOf(ctx), U.cleanSetup(d)),
  sendAll: { label: 'Send', title: `Replace the setup of the ${NAME}`, build: (d, ctx) => { const x = U.cleanSetup(d); if (x[1] !== devOf(ctx)) setTimeout(() => follow(x[1]), 0); return U.setupMsg(devOf(ctx), x); } },
  receive: (raw) => { const x = U.parse(raw); return x?.kind === 'setup' ? U.cleanSetup(x.data) : null; },
  toSyx: (d, ctx) => U.setupMsg(devOf(ctx), U.cleanSetup(d)),
  fromSyx: (msgs) => libraryItems(msgs).find((x) => x.object === 'system')?.data ?? null,
};

// ------------------------------------------------------------------ files, dumps, monitor text
function libraryItems(msgs) {
  const out = [], used = new Set(), xs = msgs.map((m) => U.parse(m));
  const add = (key, label, object, name, data, ks) => { ks.forEach((k) => used.add(k)); out.push({ key, label, object, name, data, msgs: ks.map((k) => msgs[k]) }); };
  const of = (test) => xs.map((x, k) => (x && test(x) ? k : -1)).filter((k) => k >= 0);
  of((x) => x.kind === 'setup').forEach((k) => add(`s${k}`, 'Setup', 'system', '', U.cleanSetup(xs[k].data), [k]));
  const temps = of((x) => x.kind === 'temp');
  for (let i = 0; i + 1 < temps.length; i += 1) {
    const [a, b] = [temps[i], temps[i + 1]];
    if (xs[a].at || !xs[b].at || xs[a].data.length < BLOCK || xs[b].data.length < U.PATCH - BLOCK) continue;
    const d = U.applyPatch(xs[b], U.applyPatch(xs[a], U.initPatch()));
    add(`t${a}`, 'Patch being played', 'performance', U.getName(d), d, [a, b]); i++;
  }
  const places = of((x) => x.kind === 'place');
  memoryOf(places.map((k) => xs[k])).forEach((d, i) => { if (d) add(`p${i}`, `Patch ${place(i)}`, 'performance', U.getName(d), d, places.filter((k) => xs[k].i === i)); });
  const blocks = of((x) => x.kind === 'map');
  if (new Set(blocks.map((k) => xs[k].at)).size === U.MAPS / BLOCK) add('maps', 'Program maps', 'map', '', blocks.reduce((d, k) => U.applyMaps(xs[k], d), U.initMaps()), blocks);
  for (const p of PARTS) {
    const one = of((x) => x.kind === 'part' && x.part === p);
    if (new Set(one.map((k) => xs[k].p.key)).size < U.partParams.length) continue;
    const d = one.reduce((s, k) => U.applyPart(xs[k], s, p), U.initPart());
    add(`part${p}`, `Part ${p + 1}`, 'patch', U.toneLabel(d[0] & 31, d[1]), d, one);
  }
  const rest = msgs.filter((_, k) => !used.has(k));
  if (rest.length) out.push({ key: 'other', label: 'Other messages', object: null, name: '', msgs: rest });
  return out;
}
const ASKED = { 1: { 0: 'setup', 1: 'patch being played', 2: 'patch being played' }, 2: 'patch memory', 6: 'program maps' };
function describe(raw) {
  if (!U.isOwn(raw)) return null;
  const who = `${NAME}`, dev = ` (device ${raw[2]})`;
  if (raw[4] === 0x11) { const a = ASKED[raw[5]]; return `${who} request: ${(typeof a === 'object' ? a[raw[6]] : a) ?? 'a setting'}${dev}`; }
  const x = U.parse(raw);
  if (!x) return `${who} message${dev}`;
  if (x.p) { const p = x.p, d = new Uint8Array(U.PATCH); d[p.offset] = x.v << (p.shift ?? 0); const v = x.v - (p.bias ?? 0); return `${who}${x.kind === 'part' ? ` Part ${x.part + 1}` : ''} ${p.label} ${p.key === 'tone' ? v + 1 : p.options?.find(([o]) => o === v)?.[1] ?? p.format?.(v) ?? v}${dev}`; }
  return `${who} ${{ setup: 'setup', temp: `patch being played, half ${x.at ? 2 : 1}`, place: `patch ${place(x.i)}, half ${x.at ? 2 : 1}`, map: `program map ${(x.at >> 8) + 1}`, name: 'patch name' }[x.kind]}${dev}`;
}
const usable = (raw) => !!U.parse(raw);
const requests = [
  { label: 'Setup', bytes: (ctx) => U.REQUEST.setup(devOf(ctx)) }, { label: 'Program maps', bytes: (ctx) => U.REQUEST.maps(devOf(ctx)) },
  { label: 'Patch being played', bytes: (ctx) => U.REQUEST.patch(devOf(ctx)) }, { label: 'Patches 1-64', bytes: (ctx) => U.REQUEST.memory(devOf(ctx)) },
];
const step = (label, kind, expect, seconds) => ({ request: label, accept: (raw) => kindOf(raw, kind), expect, timeout: 2500, quiet: 1500, seconds });
const isStore = (m) => kindOf(m, 'place');

// ------------------------------------------------------------------ demo unit: does what the OS does with these messages
function simulate() {
  const demo = (i) => {
    let d = U.withName(U.initPatch(), `Demo ${String(i + 1).padStart(2, '0')}`); d[14] = [21, 0, 28, 20][i & 3];
    for (const p of PARTS) { const at = U.partAt(p); d[at + 1] = (i * 7 + p * 13) % 98; d[at + 5] = 127 - 6 * p; if (p <= (i & 3)) d[at + 11] = (d[at + 11] & 31) | ((i & 3) === 2 ? Math.min(p, 4) << 5 : 0); }
    d = U.cleanPatch(d); return d;
  };
  const slot = (d) => { const o = new Uint8Array(U.SLOT); o.set(d); return o; };
  const st = { setup: U.initSetup(), places: Array.from({ length: PLACES }, (_, i) => slot(demo(i))), maps: U.initMaps() };
  st.temp = st.places[0].slice();
  const block = (addr, d) => U.write(st.setup[1], addr, U.nib(d));
  return {
    state: st,
    handle(b) {
      if (b[0] === (0xc0 | st.setup[1])) { if (b[1] < PLACES) st.temp = st.places[b[1]].slice(); return []; }
      if (b[0] !== 0xf0) return null;
      if (!U.isOwn(b) || b[2] !== st.setup[1] || !(st.setup[0] & 0x20)) return [];
      if (b[4] === 0x11) {
        const [a, c] = [b[5], b[6]];
        if (a === 1 && !c) return [block([1, 0, 0], [...st.setup, 0, 0, 0, 0])];
        if (a === 1) return [0, 1].map((h) => block([1, 1 + h, 0], st.temp.slice(h * BLOCK, (h + 1) * BLOCK)));
        if (a === 2) return st.places.flatMap((d, i) => [0, 1].map((h) => block([2, 2 * i + h, 0], d.slice(h * BLOCK, (h + 1) * BLOCK))));
        if (a === 6) return Array.from({ length: 24 }, (_, n) => block([6, n, 0], st.maps.slice(n * BLOCK, (n + 1) * BLOCK)));
        return [];
      }
      const x = U.parse(b);
      if (x?.kind === 'setup') st.setup = Uint8Array.from(x.data);
      else if (x?.kind === 'map') st.maps = U.applyMaps(x, st.maps);
      else if (x?.kind === 'place') { if (!(st.setup[0] & 1)) st.places[x.i].set(x.data, x.at); } else if (x) st.temp.set(U.applyPatch(x, st.temp.slice(0, U.PATCH)));
      return [];
    },
  };
}

export default {
  simulate,
  coverage: `Edits everything a ${NAME} patch holds live, the setup and the six program maps, and reads and stores the 64 patches, with the names of its 99 tones and of the SN-U110 cards. From its own operating system (2.03 and 2.00); checked against that running in an emulator, not on a real ${NAME}.`,
  sysex: { manufacturer: [0x41], model: U.MODEL, deviceIdDefault: 15 },
  identity: false,
  unitSetup: [
    { name: 'EXCLUSIVE', value: 'ON', where: 'SETUP > MIDI', required: true, need: 'everything this editor does.', more: 'The device ID is the unit\'s CTRL CHANNEL less 1 (15 from the factory). The editor finds it by itself.' },
  ],
  // what the unit sends on its own (PART on an edit page, the bulk dumps) for the pages that are not open
  answer: (raw, ctx) => {
    const x = U.parse(raw), p = ctx?.data?.performance;
    if (x && has(ctx, 'performance')) { const d = U.applyPatch(x, p); if (d) know(ctx, d); }
    return null;
  },
  // it takes nothing while it loads the tones of a patch, and only 256 bytes wait: the time on the cable, then a pause
  gapAfter: (b, ctx) => {
    const wire = b.length * 0.32;
    if (b[0] === (0xc0 | devOf(ctx))) return wire + 120;
    if (!U.isOwn(b) || b[4] !== 0x12) return 0;
    const [a, c, n] = [b[5], b[6], b[7]];
    if (a === 1) return wire + [40, 10, 200][c];
    if (a === 0) return wire + (c >= 0x10 && (n === 2 || n === 3) ? 35 : c === 1 && n === 0x18 ? 30 : 5);
    return wire + 5;
  },
  isOwn: U.isOwn, recognise: usable, describe, libraryItems, requests,
  isRequest: (raw) => U.isOwn(raw) && raw[4] === 0x11,
  fullDump: [step('Setup', 'setup', 1, 1), step('Program maps', 'map', 24, 2), step('Patch being played', 'temp', 2, 1), step('Patches 1-64', 'place', MEMORY, 7)],
  skipOnSend: (raw) => (!U.isOwn(raw) || usable(raw) ? null : raw[4] === 0x11 ? 'request' : 'not a U-110 setting'),
  /** For this unit's device number; the setup keeps the Ctrl Channel in use, and MEM. PROTECT off for the patches after it. */
  rewriteOnSend: (raw, ctx) => {
    const x = U.parse(raw), dev = devOf(ctx);
    if (!x) return null;
    if (x.kind === 'setup') { const d = U.cleanSetup(x.data); d[1] = dev; d[0] &= ~1; return [U.setupMsg(dev, d)]; }
    if ((x.kind === 'temp' || x.kind === 'place') && !x.at && x.data[14] >= U.MODES.length) { const d = Uint8Array.from(x.data); d[14] = 0; return [U.write(dev, Array.from(raw.slice(5, 8)), U.nib(d))]; }
    if (x.p?.key === 'mode') return x.v < U.MODES.length ? [U.write(dev, Array.from(raw.slice(5, 8)), [x.v])] : [];
    return [U.write(dev, Array.from(raw.slice(5, 8)), Array.from(raw.slice(8, -2)))];
  },
  // the setup first; without one, MEM. PROTECT off when it is known to be on
  tidySend: (msgs, ctx) => {
    if (!msgs.some(isStore)) return msgs;
    stateOf(ctx).mem = null;
    const setup = msgs.filter((m) => kindOf(m, 'setup'));
    return [...(setup.length ? setup : unprotect(ctx).map((m) => Uint8Array.from(m))), ...msgs.filter((m) => !setup.includes(m))];
  },
  sendQuestion: (msgs, ctx) => {
    const n = new Set(msgs.map((m) => U.parse(m)).filter((x) => x?.kind === 'place').map((x) => x.i)).size;
    return n > 1 ? `This replaces ${n === PLACES ? 'all 64' : n} patches in the memory of the ${NAME}.${has(ctx, 'system') ? '' : ' MEM. PROTECT must be OFF.'}` : null;
  },
  objects: [performance, onePart, maps, system],
  midiNotes: [
    'On the Ctrl Channel, program changes 1-64 choose patches, while the unit shows its play screen.',
    'On a part\'s channel, a program change chooses its tone through one of the six program maps.',
    'Controllers 1 modulation, 7 volume, 64 hold; RPN 0 bend range; aftertouch, channel and polyphonic.',
  ],
  _test: { stateOf, readSetup, readPatch, readMemory, memoryOf, live, setPart: (p) => { part = p; } },
};
