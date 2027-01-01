// What the definitions of the Kurzweil PC3 and of its followers (PC4, K2700, K2088) have in common: object messages, live edits, the memory, dumps, the demo
// unit's memory and the pages every one of them has. A unit's own file (kurzweil-pc3-def.js, kurzweil-pc4-def.js) brings its kinds of
// object, what a new one starts as, the parts its edit buffers take and how its programs and setups are shown.

import { toast } from '../../core/ui/dom.js';
import { storeWatched } from '../generic/answers.js';

const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
const same = (a, b) => { if (!a || !b || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
const REFUSED = { 2: 'it arrived damaged', 3: 'the unit has no room to take it', 4: 'the unit does not have it', 6: 'it was not opened', 7: 'more was asked for than there is', 8: 'the memory is full', 11: 'the unit does not know this kind', 12: 'it could not be written' };
const refusal = (code) => REFUSED[code] ?? `error ${code}`;
const NO_CURVE = ['ENVCTL Attack', 'ENVCTL Decay', 'ENVCTL Release', 'ENVCTL Impact', 'LFO1', 'LFO2', 'GLFO2', 'ASR1', 'ASR2', 'GASR2', 'FXLFO1', 'FXLFO2', 'FXASR1', 'FXASR2', 'Percussion', 'Key click', 'Loud+Fast', 'Loud+Slow', 'Soft+Fast', 'Soft+Slow', 'Delay', 'Arpeggiator', 'LFO', 'Voice'];
export const noCurve = Object.fromEntries(NO_CURVE.map((g) => [g, { envelope: false }]));

/**
 * One unit's definition. UNIT: its name; MODEL_ID: the byte its identity reply has; M, X: its model and parameters; KINDS, RAW: its
 * objects with and without a page; WORDS: what it calls a setup; own(tools): {inits, live, readPlaying, readSetupPlaying, programPage,
 * setupPage, masterPage, demos, parts, more}, what is the unit's own.
 */
export function vastDef({ UNIT, MODEL_ID, unitId, coverage, unitSetup, M, X, KINDS, RAW, SETUP = 'setup', USER = 8, FULL = {}, own, extra = {} }) {
const REPLY = extra.reply ?? [7, 0, MODEL_ID]; // maker and family in an identity reply
const { HEAD, NAME, T, P, S, C, G, REST, IO, LIVE, SIZE, nameOf, setName, idOf, label, put16, s16, u16, layersOf, layerAt, isKb3, zonesOf, zoneAt, boxesOf, boxAt, readObject, objectForm, infoBytes, setInfo, FIRST = 0, slotId, slotOf, build, parse, parseSegment, isOwn, commandOf, ioOf } = M;
const { view, FACTORY, OWN, nameFor, choicesOf, unitsOf, startEffect, modAt, clearMod, shownLayer, shownZone, shownBox, channelAt } = X;
const COUNT = 128, DEV = 3 + (M.MODEL.length - 1); // where the device ID stands
const Setup = SETUP[0].toUpperCase() + SETUP.slice(1);
const keyOf = (type) => Object.keys(KINDS).find((k) => KINDS[k].type === type) ?? null;
/** The first of the unit's own numbers of a type. */
const firstOf = (type) => extra.first?.[type] ?? slotId(USER, 1 - FIRST);
const typeText = (type) => KINDS[keyOf(type)]?.label ?? RAW[type]?.[0] ?? `Object of type ${type}`;

// ------------------------------------------------------------------ what a new one starts as: the unit's structure, our own values
function newChain() {
  const d = new Uint8Array(SIZE[T.CHAIN]);
  d[HEAD] = d[HEAD + 8] = 0x14; d[HEAD + 16] = d[HEAD + 24] = 0x10; for (const o of [32, 36, 40, 44]) d[HEAD + o] = 0x18;
  range(0, C.MOD_COUNT).forEach((k) => clearMod(d, k)); put16(d, HEAD + C.COUNT, 1); startEffect(d, boxAt(0), 1); setInfo(d, []);
  return label(d, 'New Chain');
}
const small = (type, name, bytes) => { const d = new Uint8Array(SIZE[type]); d.set(bytes, HEAD); return label(d, name); };
const LINEAR = range(1, 8).map((i) => i * 16 - 1), qaEntries = [0, extra.qaForm ?? 1, ...range(0, 10).flatMap((i) => [0, 0, 0, 1, 0, 0, 0, T.PROGRAM, 0, 0, 0, extra.qaForm ? i : (i + 9) % 10])];
const NEW = {
  chain: newChain, preset: () => label(startEffect(new Uint8Array(SIZE[T.PRESET]), HEAD, 1), 'New Effect'), qa: () => small(T.QA, 'New Bank', qaEntries),
  shift: () => small(T.SHIFT, 'New Shift', [1, 2, 0, 8]), velpattern: () => small(T.VELPATTERN, 'New Velocity', [1, 0, 0, 8]), velocity: () => small(T.VELOCITY, 'New Velocity', LINEAR), pressure: () => small(T.PRESSURE, 'New Pressure', LINEAR), intonation: () => small(T.INTONATION, 'New Intonation', []),
};

// ------------------------------------------------------------------ messages
const dev = (ctx) => (ctx?.deviceId ?? 127) & 127, chan = (ctx) => (ctx?.channel ?? 0) & 15;
const form = (type, d) => objectForm(type, d, unitsOf);
const isLoad = (raw) => ioOf(raw) === IO.LOAD, isInfo = (raw) => ioOf(raw) === IO.INFO || ioOf(raw) === IO.NEW;
/** One of the parts of the global settings, as asked for or as set. */
const isMaster = (raw) => { const m = commandOf(raw) === LIVE.MASTER ? parseSegment(raw) : null; return !!m && m.op === 1 && G.SIZES[m.seg] === m.data.length; };
/** What a LOAD holds: {key, type, id, data}, or null when it is none, or one no page shows. */
function decode(raw, name = '') {
  const m = isLoad(raw) ? parse(raw) : null, key = m && keyOf(m.type);
  if (!key || key === 'master' || !m.ok || m.offs) return null;
  const d = readObject(m.type, m.data);
  return d ? { key, type: m.type, id: m.id, name, data: label(d, name, m.id) } : null;
}
/** The objects of a list of messages, each with the name that came before it: [{raw LOAD, info, ...decoded}]. */
function objectsOf(msgs) {
  const names = new Map(), out = [];
  for (const raw of msgs) {
    if (isInfo(raw)) { const m = parse(raw); if (m) names.set(`${m.type}:${m.id}`, { raw, name: m.name }); } else if (isLoad(raw)) { const m = parse(raw), n = m && names.get(`${m.type}:${m.id}`); if (m) out.push({ load: raw, info: n?.raw ?? null, type: m.type, id: m.id, ok: m.ok, name: n?.name ?? '', ...decode(raw, n?.name ?? '') }); }
  }
  return out;
}
function masterFrom(msgs) {
  let d = null;
  for (const raw of msgs) if (isMaster(raw)) { const m = parseSegment(raw); d ??= NEW.master(); d.set(m.data, HEAD + G.AT[m.seg]); }
  return d;
}
const masterSegment = (d, seg, ctx) => build.segment(dev(ctx), LIVE.MASTER, 0, seg, 0, 1, d.subarray(HEAD + G.AT[seg], HEAD + G.AT[seg] + G.SIZES[seg]));
/** The channels with their volumes and pans. The unit takes those two only as controllers 7 and 10, on a channel that is on and not locked;
 *  switching a channel off sets them back. */
function mixMsgs(d, all, ctx) {
  const at = (c, o) => channelAt(c) + o, open = Uint8Array.from(d), chans = all.filter((c) => !d[at(c, 2)]);
  for (const c of chans) { open[at(c, 6)] = 0; open[at(c, 7)] = 0; }
  const ccs = chans.flatMap((c) => [[0xb0 | c, 7, d[at(c, 4)]], [0xb0 | c, 10, d[at(c, 3)]]]);
  return same(open, d) ? ccs : [masterSegment(open, 3, ctx), ...ccs, masterSegment(d, 3, ctx)];
}
const channelMsgs = (d, ctx) => { const m = mixMsgs(d, range(0, 16), ctx); return m[0]?.[0] === 0xf0 ? m : [masterSegment(d, 3, ctx), ...m]; };
const masterSegments = (d, ctx) => G.SIZES.map((_, seg) => masterSegment(d, seg, ctx));
const objectMsgs = (type, id, d, ctx) => { const f = form(type, d); return [build.create(dev(ctx), type, id, f.length, nameOf(d)), build.load(dev(ctx), type, id, f)]; };
const storeMsgs = (type, id, d, ctx) => [...objectMsgs(type, id, d, ctx), build.ask(dev(ctx), IO.SAVE, type, id)];
const choose = (id, ctx) => { const [bank, i] = slotOf(id), c = chan(ctx); return [[0xb0 | c, 0, 0], [0xb0 | c, 32, bank], [0xc0 | c, i]]; };

// ------------------------------------------------------------------ live: what the unit's edit buffers hold, as far as this editor put or read it
const padName = (d) => nameOf(d).padEnd(20, '\0');
/** The whole of a program or setup into the edit buffer. */
const wholeMsgs = (key, d, ctx) => (key === 'master' ? masterSegments(d, ctx).flatMap((m, seg) => (seg === 3 ? channelMsgs(d, ctx) : [m])) : O.live.whole(key, d, ctx));

const live = {};
const setLive = (key, id, d) => { live[key] = { id, d: Uint8Array.from(d), sent: new Map() }; };
const isLive = (key, d) => !!live[key] && same(live[key].d, d);
/** The messages that take the unit from what it holds to d. pkey: the parameter, whose messages still waiting these replace. */
function changes(key, d, ctx, pkey) {
  const L = live[key], old = L.d, sent = L.sent.get(pkey) ?? new Set();
  L.sent.set(pkey, sent); L.d = Uint8Array.from(d);
  for (let i = HEAD; i < d.length; i++) if (d[i] !== old[i]) sent.add(i - HEAD);
  const parts = new Map(), mix = new Set(), single = new Map(); let plain = true;
  for (const i of sent) {
    const [part, n, off] = O.live.placeOf(key, i), v = O.live.V?.[part]?.get(off);
    if (part === 'master' && n === 3 && off >= 2 && (off - 2) % 8 === 2) mix.add((off - 2) >> 3);
    if (part === 'mix') { mix.add(n); continue; }
    parts.set(`${part}:${n}`, [part, n]);
    if (v) single.set(`${part}:${n}:${v.off}`, [part, n, v]); else plain = false;
  }
  if ([...sent].some((i) => (key === 'program' && i === P.COUNT) || (key === 'setup' && i === S.COUNT))) return wholeMsgs(key, d, ctx);
  const one = (list) => { const out = []; for (const [part, n, v] of list) { const m = O.live.numbered(part, n, v, d, ctx); if (!m) return null; out.push(...m); } return out; };
  const byNumber = O.live.byNumber ?? [], arps = [...single.values()].filter(([part]) => byNumber.includes(part)), short = plain && !mix.size && single.size <= 4 ? one([...single.values()]) : null;
  return short ?? [...[...parts.values()].filter(([part]) => !byNumber.includes(part)).flatMap(([part, n]) => { const m = O.live.partMsg(part, n, d, ctx); return Array.isArray(m) ? m : m ? [m] : []; }), ...(mix.size ? mixMsgs(d, [...mix], ctx) : []), ...(one(arps) ?? [])];
}
const sendParam = (key) => (p, v, d, ctx) => {
  const L = live[key];
  if (p.view || !L) return [];
  const before = Uint8Array.from(L.d);
  p.set(before, v);
  return same(before, d) ? changes(key, d, ctx, p.key) : []; // anything else is another sound than the unit's
};
function sendName(key) { return (d) => { const L = live[key]; if (L) { const b = Uint8Array.from(L.d); b.set(d.subarray(0, 17), 0); if (same(b, d)) L.d = b; } return null; }; }
/** Change the shown object as a whole: into the editor and, while it is live, to the unit. */
function apply(api, key, d) {
  const on = isLive(key, api.data);
  api.setData(d);
  if (on) api.send(changes(key, d, api.ctx, 'whole'), `${key}:whole`);
}

// ------------------------------------------------------------------ reading
const ask = (api, bytes, match, timeout) => api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => match(raw), timeout }).then((r) => r.raw ?? r);
const code = (...codes) => (raw) => isOwn(raw) && codes.includes(ioOf(raw));
/** An object as DUMP gives it: {info, data}, or null when the unit has none of that number. */
async function readRaw(api, type, id) {
  const d = dev(api.ctx), info = parse(await ask(api, build.ask(d, IO.OPEN, type, id), code(IO.INFO, IO.NACK), 3000));
  if (info.code === IO.NACK) { if (info.error === 4) return null; throw new Error(`${typeText(type)} ${id} was not sent: ${refusal(info.error)}.`); }
  const m = parse(await ask(api, build.dump(d, type, id, info.size), code(IO.LOAD, IO.NACK), 4000 + info.size * 2));
  try { await ask(api, build.ask(d, IO.DISPOSE, type, id), code(IO.DACK, IO.NACK), 1500); } catch { /* it closes with the next one */ }
  if (m.code === IO.NACK) throw new Error(`${typeText(type)} ${id} was not sent: ${refusal(m.error)}.`);
  if (!m.ok) throw new Error('The reply arrived damaged. Try again.');
  return { info, data: m.data };
}
async function readFrom(api, type, id) {
  const r = await readRaw(api, type, id);
  if (!r) throw new Error(`The ${UNIT} has no ${typeText(type)} ${id}.`);
  const d = readObject(type, r.data);
  if (!d) throw new Error(`${typeText(type)} ${id} is not laid out as this editor knows it.`);
  return label(d, r.info.name, id);
}
const askSegment = (api, cmd, mode, seg, inst = 0) => ask(api, build.segment(dev(api.ctx), cmd, mode, seg, inst, 0), (raw) => { const m = commandOf(raw) === cmd ? parseSegment(raw) : null; return !!m && m.op === 1 && m.seg === seg && m.inst === inst; }, 4000).then(parseSegment);
async function readMaster(api) {
  const d = NEW.master();
  for (const seg of range(0, G.SIZES.length)) { const m = await askSegment(api, LIVE.MASTER, 0, seg); if (m.data.length !== G.SIZES[seg]) throw new Error('The global settings are not laid out as this editor knows them.'); d.set(m.data, HEAD + G.AT[seg]); }
  return d;
}
/** The names of the unit's own objects of a type, for the lists that choose one. */
async function learnNames(api, type, bank = USER) {
  const got = new Map(OWN[type] ?? []);
  await readNames(api, type, bank, (i, name) => { if (name === null) got.delete(slotId(bank, i)); else got.set(slotId(bank, i), name); });
  OWN[type] = got;
}
async function readNames(api, type, bank, onName) {
  for (let i = 0; i < COUNT; i++) { const m = parse(await ask(api, build.ask(dev(api.ctx), IO.DIR, type, slotId(bank, i)), code(IO.INFO, IO.NACK), 2000)); onName(i, m.code === IO.INFO ? m.name.trim() || '(no name)' : null, m); }
}
async function fetchId(api, key, id) {
  const d = await readFrom(api, KINDS[key].type, id);
  Object.assign(view, { layer: 0, zone: 0, box: 0 });
  delete live[key];
  if (key === 'program') { api.send(choose(id, api.ctx)); setLive(key, id, d); }
  if (key === 'setup') { api.send(wholeMsgs(key, d, api.ctx), 'setup:whole'); setLive(key, id, d); }
  api.g.emit?.('badge', key);
  return d;
}

// ------------------------------------------------------------------ the memory: 128 numbers a bank; the unit's own ones from 1025
const HAS_FACTORY = {}, factoryBanks = (type) => (HAS_FACTORY[type] ??= new Set([...(FACTORY[type]?.keys() ?? [])].map((id) => slotOf(id)[0])));
const bankName = (b, type = T.PROGRAM) => extra.bankName?.(b, type) ?? `${slotId(b, 0)}-${slotId(b, 127)}${b === 32 && type === T.PROGRAM ? ', General MIDI' : b < USER || factoryBanks(type).has(b) ? ', factory' : ''}`;
const banksOf = FULL.banks;
const slots = (key) => {
  const { type, label: one, many } = KINDS[key], liveKey = key === 'program' || key === 'setup';
  return {
    label: many, banks: banksOf(type).map((b) => [b, bankName(b, type)]), count: COUNT, slotLabel: (b, i) => String(slotId(b, i)), name: nameOf,
    scanBank: async (api, bank, onName) => { const own = OWN[type] ??= new Map(); await readNames(api, type, bank, (i, name, m) => { if (name !== null && m.user) own.set(slotId(bank, i), name); else own.delete(slotId(bank, i)); onName(i, name ?? '(empty)'); }); },
    fetch: (api, bank, i) => fetchId(api, key, slotId(bank, i)),
    ...(key === 'program' ? { recall: (bank, i, ctx) => choose(slotId(bank, i), ctx) } : {}),
    store: (bank, i, ctx, d) => { const id = slotId(bank, i); if (liveKey) setLive(key, id, d); (OWN[type] ??= new Map()).set(id, nameOf(d)); return [...storeMsgs(type, id, d, ctx), ...(key === 'program' ? choose(id, ctx) : [])]; },
    storeQuestion: (bank, i, ctx) => { const id = slotId(bank, i), n = nameFor(type, id, ctx), rom = FACTORY[type]?.has(id); return `Store as ${one} ${id}? ${n ? `This ${rom ? 'covers' : 'replaces'} "${n}"${rom ? extra.restores ?? '; deleting it on the unit brings the factory\'s own back' : ''}.` : 'The place is free.'}${extra.storeNote?.(type, id) ?? ''}`; },
    note: { program: 'Edit reads the program and plays it. Changes are heard at once and kept when you store them.', setup: `Edit reads the ${SETUP} into the unit's edit buffer: play it in ${Setup} mode. Changes are kept when you store them.`, chain: `Programs and ${SETUP}s select a chain by its number. Select the program again to hear a changed one.` }[key] ?? 'Kept when you store it.',
  };
};
const receive = (raw) => { const m = isOwn(raw) ? parse(raw) : null; if (m?.code === IO.NACK && !storeWatched()) toast(`The ${UNIT} refused what was sent: ${refusal(m.error)}.`, 'warn', 8000); return null; };
const badge = (key) => (g) => {
  const d = g.objectData?.[key], L = live[key];
  if (!d) return null;
  if (isLive(key, d)) return { text: key === 'master' ? 'Live' : `Live${L.id ? `: ${L.id}` : ''}`, kind: 'live', title: key === 'master' ? 'Changes go to the unit as you make them' : 'Changes are heard at once. Store them to keep them.' };
  return { text: 'Only here', kind: 'warn', title: 'Send it, or Edit one of the unit\'s own, to hear changes as you make them' };
};
const common = (key) => {
  const { type, label: one } = KINDS[key], liveKey = ['program', 'setup', 'master'].includes(key), sound = key === 'program' || key === 'setup' || key === 'chain' || key === 'preset';
  return {
    key, label: one, size: SIZE[type], init: () => NEW[key](), cols: 3, receive: (raw) => receive(raw),
    ...(liveKey ? { sendParam: sendParam(key), badge: badge(key), ...(key === 'master' ? {} : { warning: () => 'Heard at once, but kept only when you store it. A new name reaches the unit then too.' }) } : { notLive: true }), // (the state line says "Changed, not sent", and Store carries the mark)
    ...(sound ? {} : { mainlib: false }),
    ...(key === 'master' ? {
      match: isMaster, decode: (raw) => masterFrom([raw]), toSyx: masterSegments, fromSyx: masterFrom,
      sendAll: { label: 'Send', title: 'All global, MIDI and channel settings, over the unit\'s own', question: () => `Replace the ${UNIT}\'s global, MIDI and channel settings?`, build: (d, ctx) => { const out = wholeMsgs('master', d, ctx); setLive('master', 0, d); return out; } },
    } : {
      match: (raw) => decode(raw)?.key === key, decode: (raw) => decode(raw).data, toSyx: (d, ctx) => objectMsgs(type, idOf(d) || firstOf(type), d, ctx), fromSyx: (msgs) => objectsOf(msgs).find((x) => x.key === key)?.data ?? null,
      slots: slots(key), name: nameOf, setName, nameField: { ...NAME, get: nameOf, set: setName, ...(liveKey ? { send: sendName(key) } : {}) },
    }),
    ...(key === 'program' || key === 'setup' ? { sendAll: { label: 'Send', memory: false, title: `Into the unit's edit buffer: ${key === 'program' ? 'heard at once on the channel set here' : `heard in ${Setup} mode`}. Nothing is stored.`, build: (d, ctx) => { const out = wholeMsgs(key, d, ctx); setLive(key, idOf(d), d); return out; } } } : {}),
  };
};
const initAction = (key, make = () => NEW[key](), text = 'Init') => ({ label: text, title: `A new ${text === 'Init' ? KINDS[key].label.toLowerCase() : 'KB3 organ program'} into the editor`, run: async (api) => { Object.assign(view, { layer: 0, zone: 0, box: 0 }); api.setData(make()); } });

// ------------------------------------------------------------------ layers, zones and boxes: add one, take one away
/** kind: {count(d), max, at(n), size, put(d, n), show, set(n), word, last} */
const listActions = (key, k) => [
  { label: `Add ${k.word}`, title: `A copy of the ${k.word} shown, at the end`, run: async (api) => {
    const d = Uint8Array.from(api.data), n = k.count(d), s = k.show(d);
    if (k.no?.(d)) { toast(k.no(d), 'warn'); return; }
    if (n >= k.max) { toast(`${KINDS[key].label}s have ${k.max} ${k.word}s at most.`, 'warn'); return; }
    d.copyWithin(k.at(n), k.at(s), k.at(s) + k.size); k.put(d, n + 1); k.set(n); k.added?.(d, n, s); apply(api, key, d);
  } },
  { label: `Delete ${k.word}`, title: `Takes the ${k.word} shown away`, run: async (api) => {
    const d = Uint8Array.from(api.data), n = k.count(d), s = k.show(d);
    if (n < 2) { toast(`At least one ${k.word} stays.`, 'warn'); return; }
    if (!(await api.confirm(`Delete ${k.word}`, `Take ${k.word} ${s + 1} of ${n} away?`, 'Delete', true))) return;
    d.copyWithin(k.at(s), k.at(s + 1), k.at(n)); d.fill(0, k.at(n - 1), k.at(n)); k.put(d, n - 1); k.set(Math.min(s, n - 2)); k.gone?.(d, s, n); apply(api, key, d);
  } },
];
/** The layers over the keyboard (../generic/keyranges.js): one layer is shown at a time. */
const layerZones = {
  low: 'lokey', high: 'hikey', vel: ['lovel', 'hivel'], show: 'layer@layer', count: (d) => (isKb3(d) ? 0 : layersOf(d)), name: (n) => `Layer ${n + 1}`,
  at: (n, fn) => { const was = view.layer; view.layer = n; try { return fn(); } finally { view.layer = was; } },
};
const layerActionsFor = (hooks = {}) => listActions('program', { word: 'layer', count: layersOf, max: P.LAYERS, at: layerAt, size: P.LAYER, put: (d, n) => { d[HEAD + P.COUNT] = n; }, show: shownLayer, set: (n) => { view.layer = n; }, no: (d) => (isKb3(d) ? 'A KB3 program has one layer.' : null), ...hooks });
const zoneActionsFor = (hooks = {}) => listActions('setup', { word: 'zone', count: zonesOf, max: S.ZONES, at: zoneAt, size: S.ZONE, put: (d, n) => { d[HEAD + S.COUNT] = n; }, show: shownZone, set: (n) => { view.zone = n; }, added: (d, n) => { d[zoneAt(n) + 3] = n + 1; }, ...hooks });
const boxActions = listActions('chain', { word: 'box', count: boxesOf, max: C.BOX_COUNT, at: boxAt, size: C.BOX, put: (d, n) => put16(d, HEAD + C.COUNT, n), show: shownBox, set: (n) => { view.box = n; }, gone: (d, s) => { for (const k of range(0, C.MOD_COUNT)) { const b = s16(d, modAt(k)); if (b === s) clearMod(d, k); else if (b > s) put16(d, modAt(k), b - 1); } } });
const usePreset = { label: 'Use a stored effect', title: 'Reads one of the unit\'s effects, with its values, into the box shown', run: async (api) => {
  const d = Uint8Array.from(api.data);
  if (!boxesOf(d)) { toast('Add a box first.', 'warn'); return; }
  const a = boxAt(shownBox(d)), now = u16(d, a), v = await api.form('Use a stored effect', [{ key: 'id', label: 'Effect', type: 'select', value: String(now || 1), options: choicesOf(T.PRESET, api.ctx).map(([id, label]) => ({ value: String(id), label })) }], 'Use');
  if (!v) return;
  const id = Number(v.id), p = await readFrom(api, T.PRESET, id);
  d.set(p.subarray(HEAD + 2, HEAD + C.BOX), a + 2); put16(d, a, id);
  for (const k of range(0, C.MOD_COUNT)) if (s16(d, modAt(k)) === shownBox(d)) clearMod(d, k);
  apply(api, 'chain', d);
} };
const playing = (read, title) => ({ label: 'Read what plays', title, run: async (api) => { api.setData(await read(api)); } });

// ------------------------------------------------------------------ dumps: which numbers a bank uses is asked first, then those are read
const LIST = 32, FETCH = 16;
/** The steps that read a bank of a type. The unit's own objects only; a factory one counts once it was changed. */
function bankSteps(type, many, bank, more = {}) {
  const found = [], text = `${many} ${bankName(bank, type)}`, entry = text;
  // every DISPOSE is answered by a DACK, which names no object: a step ends with its last one
  let closed = 0; const closes = (n) => (raw) => ioOf(raw) === IO.DACK && ++closed >= n();
  const listing = range(0, COUNT / LIST).map((k) => {
    const ids = range(slotId(bank, k * LIST), LIST), end = ids.at(-1);
    return {
      label: `${text}: which there are`, entry, silentOk: true, timeout: 4000, seconds: 0.5, ...more, end: closes(() => 1), expect: () => false,
      bytes: (ctx) => { closed = 0; if (!k) found.length = 0; return [...ids.map((id) => build.ask(dev(ctx), IO.DIR, type, id)), build.ask(dev(ctx), IO.DISPOSE, type, end)]; },
      accept: (raw) => { const m = isInfo(raw) ? parse(raw) : null; if (m?.code === IO.INFO && m.type === type && m.user && ids.includes(m.id) && !found.some((x) => x.id === m.id)) { found.push({ id: m.id, size: m.size }); (OWN[type] ??= new Map()).set(m.id, m.name.trim()); } return false; },
    };
  });
  const fetching = range(0, COUNT / FETCH).map((k) => {
    const mine = () => found.slice(k * FETCH, (k + 1) * FETCH), idle = slotId(bank, 0);
    return {
      label: text, entry, silentOk: true, timeout: 15000, quiet: 15000, seconds: k ? 0.1 : 2, ...more, end: closes(() => Math.max(1, mine().length)), expect: () => false,
      bytes: (ctx) => { closed = 0; return mine().length ? mine().flatMap(({ id, size }) => [build.ask(dev(ctx), IO.OPEN, type, id), build.dump(dev(ctx), type, id, size), build.ask(dev(ctx), IO.DISPOSE, type, id)]) : build.ask(dev(ctx), IO.DISPOSE, type, idle); },
      accept: (raw) => { const m = isInfo(raw) || isLoad(raw) ? parse(raw) : null; return !!m && m.type === type && mine().some((x) => x.id === m.id); },
    };
  });
  return [...listing, ...fetching];
}
const OPTIONAL = { more: { group: `Banks from ${slotId(FULL.more?.[0], 0)} on`, optional: true }, changed: { group: `Changed factory programs and ${SETUP}s`, optional: true }, others: { group: `Other objects from ${slotId(FULL.others?.[0], 0)} on`, optional: true } };
/** FULL: {own: [first bank, how many], more: the same, for programs and setups; changed: how many banks from 0 the factory's fill (own and changed
 *  can be {type: ...} where the two differ);
 *  others: more banks of every other type}. */
const fullDump = () => [
  ...[T.PROGRAM, T.SETUP].flatMap((t) => range(...(FULL.own[t] ?? FULL.own)).flatMap((b) => bankSteps(t, KINDS[keyOf(t)].many, b))),
  ...Object.keys(KINDS).filter((k) => !['program', 'setup', 'master'].includes(k)).flatMap((k) => bankSteps(KINDS[k].type, KINDS[k].many, USER)),
  ...Object.entries(RAW).flatMap(([t, [, many]]) => bankSteps(Number(t), many, USER)),
  { label: KINDS.master.label, entry: KINDS.master.label, bytes: (ctx) => G.SIZES.map((_, seg) => build.segment(dev(ctx), LIVE.MASTER, 0, seg, 0, 0)), accept: isMaster, expect: G.SIZES.length, timeout: 5000, seconds: 1 },
  ...(FULL.more ? [T.PROGRAM, T.SETUP].flatMap((t) => range(...FULL.more).flatMap((b) => bankSteps(t, KINDS[keyOf(t)].many, b, OPTIONAL.more))) : []),
  ...[T.PROGRAM, T.SETUP].flatMap((t) => range(0, FULL.changed[t] ?? FULL.changed).flatMap((b) => bankSteps(t, KINDS[keyOf(t)].many, b, OPTIONAL.changed))),
  ...(FULL.others ? [...Object.keys(KINDS).filter((k) => !['program', 'setup', 'master'].includes(k)).map((k) => [KINDS[k].type, KINDS[k].many]), ...Object.entries(RAW).map(([t, [, many]]) => [Number(t), many])].flatMap(([t, many]) => range(...FULL.others).flatMap((b) => bankSteps(t, many, b, OPTIONAL.others))) : []),
];

// ------------------------------------------------------------------ the demo unit, with sounds of our own
/** One part of what plays, as the unit's segment messages carry it: how it reads and how it takes one. at and len: its place in d. */
const plainPart = (d, at, len, name = false) => (len ? { read: () => [d.subarray(at, at + len), name ? padName(d) : null], write: (m) => { d.set(m.data.subarray(0, len), at); if (name) label(d, m.name.trim(), idOf(d)); } } : null);
function simulator() {
  const st = { id: 0, mem: new Map(), open: null, bank: 0, program: { id: 1, d: NEW.program() }, setup: NEW.setup(), master: NEW.master(), nrpn: {} }, NACK = (n) => Uint8Array.from([0xf0, 7, ...M.MODEL, st.id, 0x5a, IO.NACK, n, 0xf7]);
  for (const [type, i, name, d] of O.demos()) st.mem.set(`${type}:${firstOf(type) + i - 1}`, { type, id: firstOf(type) + i - 1, name, data: form(type, d) });
  const get = (type, id) => { const o = st.mem.get(`${type}:${id}`), name = FACTORY[type]?.get(id), key = keyOf(type); return o ? { ...o, user: true } : name !== undefined && key && key !== 'master' ? { type, id, name, user: false, data: form(type, NEW[key]()) } : null; };
  const info = (o) => build.info(st.id, o.type, o.id, o.data.length, o.user, o.name), ack = (type, id) => Uint8Array.from(build.ask(st.id, IO.DACK, type, id));
  const masterPart = (m) => (G.SIZES[m.seg] ? { read: () => [st.master.subarray(HEAD + G.AT[m.seg], HEAD + G.AT[m.seg] + G.SIZES[m.seg]), null], write: ({ data }) => { const keep = st.master.slice(); st.master.set(data.subarray(0, G.SIZES[m.seg]), HEAD + G.AT[m.seg]); if (m.seg === 3) for (const c of range(0, 16)) st.master.set(keep.subarray(channelAt(c) + 3, channelAt(c) + 5), channelAt(c) + 3); } } : null);
  return {
    state: st,
    handle(raw) {
      if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, ...REPLY, ...IDENTITY, 0xf7]];
      if (raw[0] >> 4 === 12) { const id = slotId(st.bank, raw[1]), o = get(T.PROGRAM, id); if (o) { st.program = { id, d: label(readObject(T.PROGRAM, o.data), o.name, id) }; put16(st.master, channelAt(raw[0] & 15), id); } return []; }
      if (raw[0] >> 4 === 11) {
        const ch = channelAt(raw[0] & 15);
        if ((raw[1] === 7 || raw[1] === 10) && !st.master[ch + 2] && !st.master[ch + (raw[1] === 7 ? 7 : 6)] && st.master[HEAD + O.MIDI_MODE] === 3) st.master[ch + (raw[1] === 7 ? 4 : 3)] = raw[2];
        if (raw[1] === 32) st.bank = raw[2];
        O.controller?.(st, raw);
        return [];
      }
      if (!isOwn(raw)) return raw[0] === 0xf0 ? null : [];
      if (raw[DEV] !== st.id && raw[DEV] !== 127) return [];
      const seg = parseSegment(raw);
      if (seg) {
        const p = seg.cmd === LIVE.MASTER ? masterPart(seg) : O.part(st, seg);
        if (!p) return [];
        if (seg.op === 1) { p.write(seg); return [Uint8Array.from([0xf0, 7, ...M.MODEL, st.id, seg.cmd, 0, 0, 0, 0, seg.seg, seg.inst, 0, 0xf7])]; }
        const [data, name] = p.read();
        return [build.segment(st.id, seg.cmd, seg.mode, seg.seg, seg.inst, 1, data, name)];
      }
      const m = parse(raw);
      if (!m) return [];
      const o = get(m.type, m.id);
      switch (m.code) {
        case IO.DIR: case IO.OPEN: if (!o) return [NACK(4)]; if (m.code === IO.OPEN) st.open = { ...o }; return [info(o)];
        case IO.DUMP: return !st.open || st.open.type !== m.type || st.open.id !== m.id ? [NACK(6)] : m.offs + m.size > st.open.data.length ? [NACK(7)] : [build.load(st.id, m.type, m.id, st.open.data.subarray(m.offs, m.offs + m.size))];
        case IO.NEW: st.open = { type: m.type, id: m.id, name: m.name, data: new Uint8Array(m.size) }; return [ack(m.type, m.id)];
        case IO.LOAD: if (!m.ok) return [NACK(2)]; if (!st.open || st.open.id !== m.id) return [NACK(6)]; if (m.offs + m.size > st.open.data.length) return [NACK(7)]; st.open.data.set(m.data, m.offs); return [ack(m.type, m.id)];
        case IO.SAVE: if (!st.open || st.open.id !== m.id) return [NACK(6)]; st.mem.set(`${m.type}:${m.id}`, { ...st.open, user: true }); return [ack(m.type, m.id)];
        case IO.DISPOSE: st.open = null; return [ack(0, 0)];
        case IO.DEL: if (!st.mem.delete(`${m.type}:${m.id}`)) return [NACK(4)]; return [ack(m.type, m.id)];
        default: return [];
      }
    },
  };
}
const IDENTITY = extra.identity ?? [0, 0x40, 0x32, 0x2e, 0x32, 0x31]; // the model within the family and the version, in letters

// ------------------------------------------------------------------ what the pages share
const page = (key, icon, params, more = {}) => ({ ...common(key), page: KINDS[key].many, icon, params, namesFrom: [key], sections: [{ key: 'main', label: KINDS[key].label }], actions: [initAction(key)], ...more });
const envelope = (name, bipolar) => (ps) => {
  const has = (k) => (ps.some((p) => p.key === `${name}.${k}`) ? `${name}.${k}` : undefined);
  return has('t0') ? { ...(bipolar ? { bipolar: true } : {}), start: 0, times: range(0, 7).map((i) => has(`t${i}`)), levels: range(0, 7).map((i) => has(`l${i}`) ?? 0), sustain: 3 } : false;
};
const isWrite = (b) => [IO.INFO, IO.NEW, IO.LOAD].includes(ioOf(b));
const withDev = (b, id) => { const out = Uint8Array.from(b); out[DEV] = id; return out; };

const NOTES = {
  shift: 'A step moves the arpeggiator\'s note by this many semitones. Rest: no note.', velpattern: 'A step makes the arpeggiator\'s note louder or softer. Rest: no note.',
};
const tools = { UNIT, choose, firstOf, apply, range, same, dev, chan, small, NEW, newChain, form, padName, ask, askSegment, setLive, isLive, label, readFrom, learnNames, common, page, initAction, playing, envelope, listActions, layerActionsFor, zoneActionsFor, plainPart, masterSegments, channelMsgs, masterSegment, readMaster };
const O = own(tools);
Object.assign(NEW, O.inits);
const patterns = (key, icon, shift) => page(key, icon, X.patternParams(shift), { groupInfo: { Pattern: { note: NOTES[key], steps: { end: 'length' } } } });
const envs = { AMPENV: { envelope: envelope('AMPENV') }, ENV2: { envelope: envelope('ENV2', true) }, ENV3: { envelope: envelope('ENV3', true) } };

const def = {
  coverage, unitId, unitSetup,
  sysex: { manufacturer: [0x07], deviceIdDefault: 127 },
  identity: { family: REPLY.slice(1), model: IDENTITY.slice(0, 2) },
  describeIdentity: (raw) => (raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && [...REPLY, ...IDENTITY.slice(0, 2)].every((v, i) => raw[5 + i] === v) ? `${UNIT} (OS ${String.fromCharCode(...raw.slice(10, 14))})` : null),
  minGap: 10, gapAfter: (b) => ({ [IO.LOAD]: 40, [IO.SAVE]: 300 }[ioOf(b)] ?? 0), // a SAVE writes flash
  speedTest: { only: true, read: { probe: { label: 'Object request', bytes: (ctx) => build.ask(dev(ctx), IO.DIR, T.PROGRAM, 1), match: (raw) => ioOf(raw) === IO.INFO } } },
  recognise: (raw) => { if (isMaster(raw)) return true; if (!isLoad(raw)) return false; const m = parse(raw); return !!m?.ok && (!!RAW[m.type] || !!decode(raw)); },
  prefer: (msgs) => (msgs.some((m) => isLoad(m) || isMaster(m)) ? 2 : 0),
  isOwn,
  isRequest: (raw) => isOwn(raw) && ([IO.DUMP, IO.DIR, IO.OPEN].includes(ioOf(raw)) || parseSegment(raw)?.op === 0),
  simulate: simulator,
  describe: (raw) => {
    if (!isOwn(raw)) return null;
    const seg = parseSegment(raw);
    if (seg) { const what = { [LIVE.PROGRAM]: 'program that plays', [LIVE.MASTER]: 'global settings', [LIVE.SETUP]: `${SETUP} that plays`, [LIVE.CHAIN]: 'effects chain' }[seg.cmd]; return `${UNIT} ${what}, part ${seg.seg}${seg.inst ? ` (${seg.inst + 1})` : ''}${seg.data.length ? '' : seg.op ? ' taken' : ': request'}`; }
    const m = parse(raw);
    if (!m) return null;
    if (m.code === IO.NACK) return `${UNIT}: refused, ${refusal(m.error)}`;
    const what = `${typeText(m.type)} ${m.id}`;
    return { [IO.DUMP]: `${UNIT} request for ${what}`, [IO.LOAD]: `${UNIT} ${what}: ${m.size} bytes${m.ok ? '' : ', damaged'}`, [IO.DACK]: m.type ? `${UNIT}: ${what} taken` : `${UNIT}: closed`, [IO.DIR]: `${UNIT} question about ${what}`, [IO.INFO]: `${UNIT} ${what} "${m.name}", ${m.size} bytes${m.user ? '' : ', factory'}`, [IO.NEW]: `${UNIT} new ${what} "${m.name}"`, [IO.DEL]: `${UNIT} deletes ${what}`, [IO.OPEN]: `${UNIT} opens ${what}`, [IO.SAVE]: `${UNIT} stores ${what}`, [IO.DISPOSE]: `${UNIT} closes ${what}` }[m.code] ?? `${UNIT} ${what}`;
  },
  libraryItems: (msgs) => {
    const master = msgs.filter(isMaster), out = objectsOf(msgs).filter((x) => x.ok).map((x, i) => ({ key: String(i), label: `${typeText(x.type)} ${x.id}`, name: x.name.trim(), msgs: [...(x.info ? [x.info] : []), x.load], ...(x.key ? { object: x.key, data: x.data } : {}) }));
    return master.length ? [...out, { key: 'master', label: KINDS.master.label, name: '', object: 'master', data: masterFrom(master), msgs: master }] : out;
  },
  sendQuestion: (msgs) => {
    const all = [...new Set([...msgs.filter((m) => isLoad(m)).map((m) => { const x = parse(m); return `${typeText(x.type)} ${x.id}`; }), ...(msgs.some(isMaster) ? ['the global and MIDI settings'] : [])])];
    return all.length ? { title: 'Overwrite the unit\'s memory', text: `This replaces ${all.length > 6 ? `${all.slice(0, 5).join(', ')} and ${all.length - 5} more` : all.join(', ')} in the ${UNIT}.`, ok: 'Replace' } : null;
  },
  skipOnSend: (b) => (isOwn(b) && !isWrite(b) && !isMaster(b) ? 'a reply of the unit, no object' : null),
  // what the unit sends as "this is" goes back as "a new one", and what is loaded is stored
  rewriteOnSend: (b, ctx) => {
    if (isInfo(b)) { const m = parse(b); return [build.create(dev(ctx), m.type, m.id, m.size, m.name)]; }
    if (isLoad(b)) { const m = parse(b); return [withDev(b, dev(ctx)), build.ask(dev(ctx), IO.SAVE, m.type, m.id)]; }
    if (!isMaster(b)) return null;
    const m = parseSegment(b);
    return m.seg === 3 ? channelMsgs(masterFrom([b]), ctx) : b[DEV] === dev(ctx) ? null : [withDev(b, dev(ctx))];
  },
  awaitOnSend: (b) => ([IO.NEW, IO.LOAD, IO.SAVE].includes(ioOf(b)) ? { answer: code(IO.DACK, IO.NACK), ok: (raw) => ioOf(raw) === IO.DACK, timeout: 5000 + b.length } : null),
  fullDump: fullDump(),
  requests: [{ label: 'Global and MIDI settings', bytes: (ctx) => G.SIZES.map((_, seg) => build.segment(dev(ctx), LIVE.MASTER, 0, seg, 0, 0)) }],
  objects: [
    { ...common('program'), page: 'Program', icon: '◆', params: X.programParams(), zones: layerZones, actions: [playing(O.readPlaying, 'The program on the channel set here, with what was edited on the unit'), ...layerActionsFor(O.layerHooks), initAction('program'), initAction('program', O.newKb3, 'Init KB3'), ...(O.programPage.more ?? [])], note: 'Edit a program below, or send this one: from then on the unit plays every change.', ...O.programPage, groupInfo: { ...noCurve, Drawbars: { wide: true }, ...envs, ...O.programPage.groupInfo } },
    {
      ...common('setup'), page: Setup, icon: '▤', params: X.setupParams(), actions: [playing(O.readSetupPlaying, `The ${SETUP} in use, with what was edited on the unit`), ...zoneActionsFor(O.zoneHooks), initAction('setup')], groupInfo: noCurve,
      note: `Heard in ${Setup} mode. Edit a ${SETUP} below, or send this one: from then on the unit plays every change.`, ...O.setupPage,
      multi: {
        page: 'MIDI channels', label: 'Zones', count: (d) => zonesOf(d), on: (z, d) => (extra.zoneOn ?? [2, 6]).includes(d[zoneAt(z) + 2]), section: (n) => `z${n + 1}`, partLabel: (n) => `Zone ${n + 1}`,
        columns: [{ label: 'Status', params: ['Status'], role: 'on' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Dest', params: ['Destination'] }, { label: 'Keys', params: ['Low Key', 'High Key'] }, { label: 'Velocity', params: ['Low Velocity', 'High Velocity'] }, { label: 'Transpose', params: ['Transpose'] }],
        note: 'Each zone plays its program on its own channel.',
      },
    },
    { ...common('chain'), page: 'Effects chains', icon: '✶', params: X.chainParams(), namesFrom: ['chain', 'preset'], sections: [{ key: 'boxes', label: 'Effects' }, { key: 'mods', label: 'Modulation' }, { key: 'ctl', label: 'FXLFO, FXASR, FXFUN' }], groupInfo: noCurve, actions: [...boxActions, usePreset, initAction('chain')], note: `Up to 16 effects one after another. Programs and ${SETUP}s select a chain by its number.`, ...O.fx.chain },
    page('preset', '✷', X.presetParams(), { note: 'One effect with its values, to put into chains.', ...O.fx.preset }),
    patterns('shift', '▦', true), patterns('velpattern', '▥', false), ...(O.more ?? []),
    ...(KINDS.qa ? [page('qa', '☰', X.qaParams(), { namesFrom: ['program', 'setup', 'qa'], note: extra.qaNote ?? 'What the ten number buttons select in Quick Access mode.' })] : []),
    page('velocity', '↗', X.mapParams()), ...(KINDS.pressure ? [page('pressure', '↗', X.mapParams())] : []), ...(KINDS.intonation ? [page('intonation', '♯', X.intonationParams(), { note: 'How far each note of the scale is from equal temperament.' })] : []),
    {
      ...common('master'), page: 'Global and MIDI', icon: '⚙', params: X.masterParams(), namesFrom: ['program', 'setup', 'chain'], groupInfo: noCurve,
      fetch: async (api) => { for (const t of [T.VELOCITY, T.PRESSURE, T.INTONATION].filter(keyOf)) await learnNames(api, t); const d = await readMaster(api); setLive('master', 0, d); return d; },
      multi: { page: 'Channels', label: 'Channels', count: 16, on: (c, d) => !d[channelAt(c) + 2], section: (n) => `c${n + 1}`, partLabel: (n) => `Channel ${n + 1}`, columns: [{ label: 'On', params: ['Enable'], role: 'on' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }], note: 'What the unit plays on each MIDI channel in Program mode.' },
      note: 'Read these first: from then on the unit takes every change at once.', ...O.masterPage,
    },
  ],
};
return { def, NEW, decode, objectMsgs, storeMsgs, wholeMsgs: (key, d, ctx) => wholeMsgs(key, d, ctx), changes, setLive, live, tools };
}
