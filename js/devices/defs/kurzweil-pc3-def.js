// The Kurzweil PC3's definition: its messages, what it holds, live edits, dumps and the demo unit. Everything here was read from
// OS 2.21 and checked against it in an emulator (docs/devices/kurzweil-pc3.md).
//
// Unlike the K2000 to PC2, the PC3 has an edit buffer. Programs and setups are written into it part by part (commands 2 and 11), single
// values by their own numbers (control changes 110-119), and nothing is kept until it is stored: NEW, LOAD, SAVE.

import { toast } from '../../core/ui/dom.js';
import * as D from './kurzweil-pc3-data.js';
import { HEAD, NAME, T, P, S, C, G, REST, IO, LIVE, SIZE, nameOf, setName, idOf, label, put16, s16, u16, hexBytes, layersOf, layerAt, isKb3, zonesOf, zoneAt, boxesOf, boxAt, readObject, objectForm, infoBytes, infoOf, setInfo, slotId, slotOf, build, parse, parseSegment, isOwn, parameter } from './kurzweil-pc3-model.js';
import { view, FACTORY, OWN, nameFor, choicesOf, unitsOf, startEffect, putFunction, modAt, clearMod, shownLayer, shownZone, shownBox, channelAt, programParams, setupParams, chainParams, presetParams, intonationParams, mapParams, patternParams, qaParams, masterParams } from './kurzweil-pc3-params.js';
import { pc3Translator } from './kurzweil-pc3-translate.js';

const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
const UNIT = 'PC3', COUNT = 128, USER = 8;
const same = (a, b) => { if (!a || !b || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
const REFUSED = { 2: 'it arrived damaged', 3: 'the unit has no room to take it', 4: 'the unit does not have it', 6: 'it was not opened', 7: 'more was asked for than there is', 8: 'the memory is full', 11: 'the unit does not know this kind', 12: 'it could not be written' };
const refusal = (code) => REFUSED[code] ?? `error ${code}`;

const KINDS = {
  program: { type: T.PROGRAM, label: 'Program', many: 'Programs' }, setup: { type: T.SETUP, label: 'Setup', many: 'Setups' }, chain: { type: T.CHAIN, label: 'Effects Chain', many: 'Effects Chains' }, preset: { type: T.PRESET, label: 'Effect', many: 'Effects' },
  qa: { type: T.QA, label: 'Quick Access Bank', many: 'Quick Access Banks' }, shift: { type: T.SHIFT, label: 'Shift Pattern', many: 'Shift Patterns' }, velpattern: { type: T.VELPATTERN, label: 'Velocity Pattern', many: 'Velocity Patterns' },
  velocity: { type: T.VELOCITY, label: 'Velocity Map', many: 'Velocity Maps' }, pressure: { type: T.PRESSURE, label: 'Pressure Map', many: 'Pressure Maps' }, intonation: { type: T.INTONATION, label: 'Intonation Map', many: 'Intonation Maps' },
  master: { type: T.MASTER, label: 'Global and MIDI', many: 'Global and MIDI' },
};
/** Read, kept and sent back, with no page. */
const RAW = { [T.SONG]: ['Song', 'Songs'], [T.KEYMAP]: ['Keymap', 'Keymaps'], [T.KEYACTION]: ['Key Action', 'Key Actions'], [T.KEYACTION2]: ['Key Action Map', 'Key Action Maps'], [T.PANTABLE]: ['Pan Table', 'Pan Tables'], [T.EXCLUSIVE]: ['Exclusive Zone Map', 'Exclusive Zone Maps'], [T.REMAP]: ['Drum Remap', 'Drum Remaps'] };
const keyOf = (type) => Object.keys(KINDS).find((k) => KINDS[k].type === type) ?? null;
const typeText = (type) => KINDS[keyOf(type)]?.label ?? RAW[type]?.[0] ?? `Object of type ${type}`;

// ------------------------------------------------------------------ what a new one starts as: the unit's structure, our own values
const keymapNamed = (re) => [...FACTORY[T.KEYMAP]].find(([, n]) => re.test(n))?.[0] ?? 1;
const PLAIN = keymapNamed(/^saw/i), WHEELS = keymapNamed(/^tone wheel/i);
const hexInto = (d, a, hex) => d.set(hexBytes(hex), a);
/** A layer of our own: one keymap, no functions, a plain envelope. */
function newLayer(d, l) {
  hexInto(d, l, D.START.layer);
  [[1, 0], [2, 0], [3, 127], [4, 0], [5, 127], [6, 0], [7, 4], [8, 0], [9, 0], [0x83, 0x7f], [0x84, 0], [0x85, 0], [0x86, 0], [0x87, 0], [0x92, 0], [0x94, 0], [0x95, 0], [0x9f, 0], [0x3e, 0], [0x53, 0], [0xdc, 0], [0xdd, 0], [0xd1, 0]].forEach(([o, v]) => { d[l + o] = v; });
  [[100, 0], [0, 0], [0, 0], [100, 0], [0, 12], [0, 0], [0, 0]].forEach(([v, t], i) => { d[l + 0x54 + 2 * i] = v; d[l + 0x55 + 2 * i] = t; });
  put16(d, l + 0x8e, PLAIN); put16(d, l + 0x8a, 0); d[l + 0x9e] = 0; d[l + 0xa0] = 1;
  putFunction(d, l, 0, 60, 2); putFunction(d, l, 2, 1); putFunction(d, l, 3, 60); putFunction(d, l, 4, 60);
  return d;
}
function newProgram() {
  const d = new Uint8Array(SIZE[T.PROGRAM]), c = HEAD;
  hexInto(d, c, D.START.common); hexInto(d, HEAD + P.ARP, D.START.arp);
  d[c + 0x0a] = 7; d[c + P.COUNT] = 1; d[c + P.FLAGS] = 0; d[c + 0x2a] = 2; d[c + 0x3a] = 2; put16(d, c + 0x59, 0); put16(d, c + 0x65, 0); put16(d, c + 0x71, 0); d.fill(255, c + 0x2e, c + 0x3a);
  setInfo(d, []);
  newLayer(d, layerAt(0));
  return label(d, 'New Program');
}
/** A tonewheel organ of our own: 91 wheels, three drawbars out, no percussion, a little click. */
function newKb3() {
  const d = newProgram(), k = HEAD + P.KB3;
  hexInto(d, layerAt(0), D.START.kb3); d[HEAD + P.FLAGS] = 0x40; d[HEAD + 0x0a] = 4;
  d.set([120, 1, 36, 91, 0, 0, 0, 0, 255, 255, 0, 0, 102, 0, 244, 7, 0, 12, 19, 24, 28, 31, 36, 0, 0, 0, 0, 0, 0, 13, 0, 51, 18, 0, 80, 18, 0, 90, 0, 121, 50, 80, 14, 0, 0, 255, 0, 9, 4, 5, 0, 0], k);
  d.set([40, 40, 40, 40, 30, 90, 22, 58, 0, 0, 0, 0, 64, 40, 129, 1, 0, 0, 2, 122, 127, 127, 127, 0, 0, 0, 0, 0, 0, 0, 0, 9, 0, 0, 0, 1, 72, 97, 109, 109], k + 0x34);
  [[5, 0], [0x2b, 0], [0x2c, 0], [0x2d, 1], [0x2e, 0], [0x44, 0], [0x45, 0], [0x57, 1]].forEach(([o, v]) => { d[k + o] = v; });
  d[layerAt(0) + 0x84] = 40; d[layerAt(0) + 0x92] = 0;
  put16(d, layerAt(0) + 0x8e, WHEELS);
  return label(d, 'New Organ');
}
const newZone = (d, z) => { const a = zoneAt(z); hexInto(d, a, D.START.zone); d[a + 2] = 2; d[a + 3] = z + 1; put16(d, a + 0x0b, 0); d[a + 0x0d] = 1; put16(d, a + 0x4b8, 1); d[a + S.ZONE - 1] = 0; return d; };
function newSetup() { const d = new Uint8Array(SIZE[T.SETUP]); hexInto(d, HEAD, D.START.setup); d[HEAD + S.COUNT] = 1; return label(newZone(d, 0), 'New Setup'); }
function newChain() {
  const d = new Uint8Array(SIZE[T.CHAIN]);
  d[HEAD] = d[HEAD + 8] = 0x14; d[HEAD + 16] = d[HEAD + 24] = 0x10; for (const o of [32, 36, 40, 44]) d[HEAD + o] = 0x18;
  range(0, C.MOD_COUNT).forEach((k) => clearMod(d, k)); put16(d, HEAD + C.COUNT, 1); startEffect(d, boxAt(0), 1); setInfo(d, []);
  return label(d, 'New Chain');
}
function newMaster() {
  const d = new Uint8Array(SIZE[T.MASTER]), a = HEAD;
  for (const [o, v] of [[2, 0], [8, 1], [10, 1], [12, 1], [14, 1], [0x12, 1], [0x17, 0x2e], [0x18, 0xe0], [0x20, 1], [0x2d, 7], [0x2c, 1], [0x2f, 1], [0x31, 1], [0x32, 1], [0x33, 1], [0x35, 3], [0x39, 1], [0x3b, 1], [0x3d, 3]]) d[a + o] = v;
  d.set(hexBytes(D.START.setup).subarray(S.SEG1), a + G.AT[1]);
  for (const c of range(0, 16)) d.set([0, 1, 0, 64, 127, 0, 0, 0], channelAt(c));
  return label(d, 'Global and MIDI');
}
const small = (type, name, bytes) => { const d = new Uint8Array(SIZE[type]); d.set(bytes, HEAD); return label(d, name); };
const LINEAR = range(1, 8).map((i) => i * 16 - 1), qaEntries = [0, 1, ...range(0, 10).flatMap((i) => [0, 0, 0, 1, 0, 0, 0, T.PROGRAM, 0, 0, 0, (i + 9) % 10])];
const NEW = {
  program: newProgram, setup: newSetup, chain: newChain, master: newMaster, preset: () => label(startEffect(new Uint8Array(SIZE[T.PRESET]), HEAD, 1), 'New Effect'), qa: () => small(T.QA, 'New Bank', qaEntries),
  shift: () => small(T.SHIFT, 'New Shift', [1, 2, 0, 8]), velpattern: () => small(T.VELPATTERN, 'New Velocity', [1, 0, 0, 8]), velocity: () => small(T.VELOCITY, 'New Velocity', LINEAR), pressure: () => small(T.PRESSURE, 'New Pressure', LINEAR), intonation: () => small(T.INTONATION, 'New Intonation', []),
};

// ------------------------------------------------------------------ messages
const dev = (ctx) => (ctx?.deviceId ?? 127) & 127, chan = (ctx) => (ctx?.channel ?? 0) & 15;
const form = (type, d) => objectForm(type, d, unitsOf);
const isLoad = (raw) => isOwn(raw) && raw[4] === 0x5a && raw[5] === IO.LOAD, isInfo = (raw) => isOwn(raw) && raw[4] === 0x5a && (raw[5] === IO.INFO || raw[5] === IO.NEW);
/** One of the four parts of the global settings, as asked for or as set. */
const isMaster = (raw) => { const m = isOwn(raw) && raw[4] === LIVE.MASTER ? parseSegment(raw) : null; return !!m && m.op === 1 && G.SIZES[m.seg] === m.data.length; };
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
  for (const raw of msgs) if (isMaster(raw)) { const m = parseSegment(raw); d ??= newMaster(); d.set(m.data, HEAD + G.AT[m.seg]); }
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
const values = (rows) => { const out = new Map(); for (const [off, bytes, st, inst, no, lo, hi] of rows) for (let i = 0; i < bytes; i++) out.set(off + i, { off, bytes, st, inst, no, lo, hi }); return out; };
const V = { common: values(D.K_COMMON), layer: values(D.K_LAYER), arp: values([...D.K_ARP, [0x24, 2, 7, 0, 0, -1, 4223]]), zone: values(D.K_ZONE) }, ARP_AT = P.ARP + 6;
/** Where a byte of a program or a setup belongs: [part, its number, offset in it]. */
function placeOf(key, i) {
  if (key === 'master') { const seg = G.AT.findLastIndex((a) => i >= a), off = i - G.AT[seg]; return seg === 3 && off >= 2 && [3, 4].includes((off - 2) % 8) ? ['mix', (off - 2) >> 3, off] : ['master', seg, off]; }
  if (key === 'setup') return i < S.SEG1 ? ['setup', 0, i] : i < S.COMMON ? ['setup', 1, i - S.SEG1] : ['zone', Math.floor((i - S.COMMON) / S.ZONE), (i - S.COMMON) % S.ZONE];
  if (i < P.KB3) return ['common', 0, i];
  if (i < P.COMMON) return ['kb3', 0, i - P.KB3];
  if (i < P.ARP) return ['layer', Math.floor((i - P.COMMON) / P.LAYER), (i - P.COMMON) % P.LAYER];
  return i < P.INFO ? ['arp', 0, i - ARP_AT] : ['info', 0, 0];
}
const DOMAIN = { common: 1, layer: 2, arp: 1, zone: 5 };
/** The control changes that set one of the unit's numbered values to what d holds, or null when its range does not take it. */
function numbered(part, n, v, d, ctx) {
  const a = { common: HEAD, layer: layerAt(n), arp: HEAD + ARP_AT, zone: zoneAt(n) }[part] + v.off;
  let x = v.bytes === 2 ? u16(d, a) : d[a];
  if (x > v.hi) x -= v.bytes === 2 ? 65536 : 256;
  return x < v.lo || x > v.hi || x < -8192 || x > 8191 ? null : parameter(chan(ctx), DOMAIN[part], part === 'common' || part === 'arp' ? 0 : n, v.st, v.inst, v.no, x);
}
const padName = (d) => nameOf(d).padEnd(20, '\0');
function partMsg(part, n, d, ctx) {
  const seg = (cmd, mode, s, i, bytes, name) => build.segment(dev(ctx), cmd, mode, s, i, 1, bytes, name), c = chan(ctx), cut = (a, len) => d.subarray(a, a + len);
  switch (part) {
    case 'common': return seg(LIVE.PROGRAM, c, 0, 0, cut(HEAD + 5, 133), padName(d));
    case 'layer': return seg(LIVE.PROGRAM, c, 1, n, cut(layerAt(n), P.LAYER));
    case 'kb3': return seg(LIVE.PROGRAM, c, 2, 0, cut(HEAD + P.KB3, P.KB3_SIZE));
    case 'info': { const b = infoBytes(d); return seg(LIVE.PROGRAM, c, 4, 0, [0, 0, b.length >> 8, b.length & 255, ...b]); }
    case 'setup': return n ? seg(LIVE.SETUP, 0, 1, 0, cut(HEAD + S.SEG1, S.COMMON - S.SEG1)) : seg(LIVE.SETUP, 0, 0, 0, cut(HEAD + S.SEG0, S.SEG1 - S.SEG0), padName(d));
    case 'zone': return seg(LIVE.SETUP, 0, 2, n, cut(zoneAt(n), S.ZONE));
    default: return masterSegment(d, n, ctx);
  }
}
/** The whole of a program or setup into the edit buffer. */
function wholeMsgs(key, d, ctx) {
  if (key === 'master') return [...masterSegments(d, ctx).slice(0, 3), ...channelMsgs(d, ctx)];
  if (key === 'setup') return [partMsg('setup', 0, d, ctx), partMsg('setup', 1, d, ctx), ...range(0, zonesOf(d)).map((z) => partMsg('zone', z, d, ctx))];
  const arp = [...new Set(V.arp.values())].flatMap((v) => numbered('arp', 0, v, d, ctx) ?? []);
  return [partMsg('common', 0, d, ctx), ...range(0, layersOf(d)).map((n) => partMsg('layer', n, d, ctx)), ...(isKb3(d) ? [partMsg('kb3', 0, d, ctx)] : []), partMsg('info', 0, d, ctx), ...arp];
}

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
    const [part, n, off] = placeOf(key, i), v = V[part]?.get(off);
    if (part === 'master' && n === 3 && off >= 2 && (off - 2) % 8 === 2) mix.add((off - 2) >> 3);
    if (part === 'mix') { mix.add(n); continue; }
    parts.set(`${part}:${n}`, [part, n]);
    if (v) single.set(`${part}:${n}:${v.off}`, [part, n, v]); else plain = false;
  }
  if ([...sent].some((i) => (key === 'program' && i === P.COUNT) || (key === 'setup' && i === S.COUNT))) return wholeMsgs(key, d, ctx);
  const one = (list) => { const out = []; for (const [part, n, v] of list) { const m = numbered(part, n, v, d, ctx); if (!m) return null; out.push(...m); } return out; };
  const arps = [...single.values()].filter(([part]) => part === 'arp'), short = plain && !mix.size && single.size <= 4 ? one([...single.values()]) : null;
  return short ?? [...[...parts.values()].filter(([part]) => part !== 'arp').map(([part, n]) => partMsg(part, n, d, ctx)), ...(mix.size ? mixMsgs(d, [...mix], ctx) : []), ...(one(arps) ?? [])];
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
const code = (...codes) => (raw) => isOwn(raw) && raw[4] === 0x5a && codes.includes(raw[5]);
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
const askSegment = (api, cmd, mode, seg, inst = 0) => ask(api, build.segment(dev(api.ctx), cmd, mode, seg, inst, 0), (raw) => { const m = isOwn(raw) && raw[4] === cmd ? parseSegment(raw) : null; return !!m && m.op === 1 && m.seg === seg && m.inst === inst; }, 4000).then(parseSegment);
async function readMaster(api) {
  const d = newMaster();
  for (const seg of range(0, 4)) { const m = await askSegment(api, LIVE.MASTER, 0, seg); if (m.data.length !== G.SIZES[seg]) throw new Error('The global settings are not laid out as this editor knows them.'); d.set(m.data, HEAD + G.AT[seg]); }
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
/** The program that plays on the channel set here, edited or not. */
async function readPlaying(api) {
  const c = chan(api.ctx), m = await askSegment(api, LIVE.MASTER, 0, 3), id = u16(m.data, 2 + 8 * c);
  let d; try { d = await readFrom(api, T.PROGRAM, id); } catch { d = newProgram(); }
  const s0 = await askSegment(api, LIVE.PROGRAM, c, 0);
  if (s0.data.length < 132) throw new Error('What plays is not laid out as this editor knows it.');
  d.set(s0.data.subarray(0, P.KB3 - 5), HEAD + 5); label(d, s0.name, id);
  for (const n of range(0, layersOf(d))) d.set((await askSegment(api, LIVE.PROGRAM, c, 1, n)).data.subarray(0, P.LAYER), layerAt(n));
  if (isKb3(d)) d.set((await askSegment(api, LIVE.PROGRAM, c, 2)).data.subarray(0, P.KB3_SIZE), HEAD + P.KB3);
  const info = (await askSegment(api, LIVE.PROGRAM, c, 4)).data, len = u16(info, 2);
  if (len <= P.INFO_MAX && info.length >= 4 + len && info[4] === 1) { d.fill(0, HEAD + P.INFO, d.length); put16(d, HEAD + P.INFO, len); d.set(info.subarray(4, 4 + len), HEAD + P.INFO + 2); }
  view.layer = 0; setLive('program', id, d);
  return d;
}
async function readSetupPlaying(api) {
  const d = newSetup(), s0 = await askSegment(api, LIVE.SETUP, 0, 0);
  d.set(s0.data.subarray(0, S.SEG1 - S.SEG0), HEAD + S.SEG0); label(d, s0.name, 0);
  d.set((await askSegment(api, LIVE.SETUP, 0, 1)).data.subarray(0, S.COMMON - S.SEG1), HEAD + S.SEG1);
  for (const z of range(0, zonesOf(d))) { d.set((await askSegment(api, LIVE.SETUP, 0, 2, z)).data.subarray(0, S.ZONE), zoneAt(z)); d[zoneAt(z) + S.ZONE - 1] = 0; }
  view.zone = 0; setLive('setup', 0, d);
  return d;
}

// ------------------------------------------------------------------ the memory: 128 numbers a bank; the unit's own ones from 1025
const bankName = (b) => `${b * COUNT}-${b * COUNT + 127}${b < USER ? ', factory' : b === 32 ? ', General MIDI' : ''}`;
const banksOf = (type) => { const used = new Set([...(FACTORY[type]?.keys() ?? [])].map((id) => id >> 7)); return [...range(0, 33).filter((b) => (b < USER && used.has(b)) || b === USER || ((type === T.PROGRAM || type === T.SETUP) && b > USER && b < 16) || (used.has(b) && b >= 16))].sort((a, b) => (a >= USER && a < 16 ? a - 100 : a) - (b >= USER && b < 16 ? b - 100 : b)); };
const slots = (key) => {
  const { type, label: one, many } = KINDS[key], liveKey = key === 'program' || key === 'setup';
  return {
    label: many, banks: banksOf(type).map((b) => [b, bankName(b)]), count: COUNT, slotLabel: (b, i) => String(slotId(b, i)), name: nameOf,
    scanBank: async (api, bank, onName) => { const own = OWN[type] ??= new Map(); await readNames(api, type, bank, (i, name, m) => { if (name !== null && m.user) own.set(slotId(bank, i), name); else own.delete(slotId(bank, i)); onName(i, name ?? '(empty)'); }); },
    fetch: (api, bank, i) => fetchId(api, key, slotId(bank, i)),
    ...(key === 'program' ? { recall: (bank, i, ctx) => choose(slotId(bank, i), ctx) } : {}),
    store: (bank, i, ctx, d) => { const id = slotId(bank, i); if (liveKey) setLive(key, id, d); (OWN[type] ??= new Map()).set(id, nameOf(d)); return [...storeMsgs(type, id, d, ctx), ...(key === 'program' ? choose(id, ctx) : [])]; },
    storeQuestion: (bank, i, ctx) => { const id = slotId(bank, i), n = nameFor(type, id, ctx), rom = FACTORY[type]?.has(id); return `Store as ${one} ${id}? ${n ? `This ${rom ? 'covers' : 'replaces'} "${n}"${rom ? '; deleting it on the unit brings the factory\'s own back' : ''}.` : 'The place is free.'}`; },
    note: { program: 'Edit reads the program and plays it. Changes are heard at once and kept when you store them.', setup: 'Edit reads the setup into the unit\'s setup buffer: play it in Setup mode. Changes are kept when you store them.', chain: 'Programs and setups choose a chain by its number. Choose the program again to hear a changed one.' }[key] ?? 'Kept when you store it.',
  };
};
const receive = (raw) => { const m = isOwn(raw) ? parse(raw) : null; if (m?.code === IO.NACK) toast(`The ${UNIT} refused what was sent: ${refusal(m.error)}.`, 'warn', 8000); return null; };
const badge = (key) => (g) => {
  const d = g.objectData?.[key], L = live[key];
  if (!d) return null;
  if (isLive(key, d)) return { text: key === 'master' ? 'Live' : `Live${L.id ? `: ${L.id}` : ''}`, kind: 'live', title: key === 'master' ? 'Changes go to the unit as you make them' : 'Changes are heard at once. Store them to keep them.' };
  return { text: 'Only here', kind: 'warn', title: 'Send it, or Edit one of the unit\'s own, to hear changes as you make them' };
};
const common = (key) => {
  const { type, label: one } = KINDS[key], liveKey = ['program', 'setup', 'master'].includes(key), sound = key === 'program' || key === 'setup' || key === 'chain' || key === 'preset';
  return {
    key, label: one, size: SIZE[type], init: NEW[key], cols: 3, receive: (raw) => receive(raw),
    ...(liveKey ? { sendParam: sendParam(key), badge: badge(key), ...(key === 'master' ? {} : { warning: () => 'Heard at once, but kept only when you store it. A new name reaches the unit then too.' }) } : { notLive: true, warning: () => 'Changed only here until you store it.' }),
    ...(sound ? {} : { mainlib: false }),
    ...(key === 'master' ? {
      match: isMaster, decode: (raw) => masterFrom([raw]), toSyx: masterSegments, fromSyx: masterFrom,
      sendAll: { label: 'Send', title: 'All global, MIDI and channel settings, over the unit\'s own', question: () => `Replace the ${UNIT}\'s global, MIDI and channel settings?`, build: (d, ctx) => { const out = wholeMsgs('master', d, ctx); setLive('master', 0, d); return out; } },
    } : {
      match: (raw) => decode(raw)?.key === key, decode: (raw) => decode(raw).data, toSyx: (d, ctx) => objectMsgs(type, idOf(d) || slotId(USER, 1), d, ctx), fromSyx: (msgs) => objectsOf(msgs).find((x) => x.key === key)?.data ?? null,
      slots: slots(key), name: nameOf, setName, nameField: { ...NAME, get: nameOf, set: setName, ...(liveKey ? { send: sendName(key) } : {}) },
    }),
    ...(key === 'program' || key === 'setup' ? { sendAll: { label: 'Send', title: `Into the unit's edit buffer: ${key === 'program' ? 'heard at once on the channel set here' : 'heard in Setup mode'}. Nothing is stored.`, build: (d, ctx) => { const out = wholeMsgs(key, d, ctx); setLive(key, idOf(d), d); return out; } } } : {}),
  };
};
const initAction = (key, make = NEW[key], text = 'Init') => ({ label: text, title: `A new ${text === 'Init' ? KINDS[key].label.toLowerCase() : 'KB3 organ program'} into the editor`, run: async (api) => { Object.assign(view, { layer: 0, zone: 0, box: 0 }); api.setData(make()); } });

// ------------------------------------------------------------------ layers, zones and boxes: add one, take one away
/** kind: {count(d), max, at(n), size, put(d, n), show, set(n), word, last} */
const listActions = (key, k) => [
  { label: `Add ${k.word}`, title: `A copy of the ${k.word} shown, at the end`, run: async (api) => {
    const d = Uint8Array.from(api.data), n = k.count(d), s = k.show(d);
    if (k.no?.(d)) { toast(k.no(d), 'warn'); return; }
    if (n >= k.max) { toast(`${KINDS[key].label}s have ${k.max} ${k.word}s at most.`, 'warn'); return; }
    d.copyWithin(k.at(n), k.at(s), k.at(s) + k.size); k.put(d, n + 1); k.set(n); k.added?.(d, n); apply(api, key, d);
  } },
  { label: `Delete ${k.word}`, title: `Takes the ${k.word} shown away`, run: async (api) => {
    const d = Uint8Array.from(api.data), n = k.count(d), s = k.show(d);
    if (n < 2) { toast(`At least one ${k.word} stays.`, 'warn'); return; }
    if (!(await api.confirm(`Delete ${k.word}`, `Take ${k.word} ${s + 1} of ${n} away?`, 'Delete', true))) return;
    d.copyWithin(k.at(s), k.at(s + 1), k.at(n)); d.fill(0, k.at(n - 1), k.at(n)); k.put(d, n - 1); k.set(Math.min(s, n - 2)); k.gone?.(d, s); apply(api, key, d);
  } },
];
const layerActions = listActions('program', { word: 'layer', count: layersOf, max: P.LAYERS, at: layerAt, size: P.LAYER, put: (d, n) => { d[HEAD + P.COUNT] = n; }, show: shownLayer, set: (n) => { view.layer = n; }, no: (d) => (isKb3(d) ? 'A KB3 program has one layer.' : null) });
const zoneActions = listActions('setup', { word: 'zone', count: zonesOf, max: S.ZONES, at: zoneAt, size: S.ZONE, put: (d, n) => { d[HEAD + S.COUNT] = n; }, show: shownZone, set: (n) => { view.zone = n; }, added: (d, n) => { d[zoneAt(n) + 3] = n + 1; } });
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
  const found = [], text = `${many} ${bankName(bank)}`, entry = text;
  // every DISPOSE is answered by a DACK, which names no object: a step ends with its last one
  let closed = 0; const closes = (n) => (raw) => isOwn(raw) && raw[4] === 0x5a && raw[5] === IO.DACK && ++closed >= n();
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
const OPTIONAL = { more: { group: 'Banks from 2048 on', optional: true }, changed: { group: 'Changed factory programs and setups', optional: true } };
const fullDump = [
  ...range(USER, 8).flatMap((b) => bankSteps(T.PROGRAM, 'Programs', b)), ...range(USER, 8).flatMap((b) => bankSteps(T.SETUP, 'Setups', b)),
  ...['chain', 'preset', 'qa', 'shift', 'velpattern', 'velocity', 'pressure', 'intonation'].flatMap((k) => bankSteps(KINDS[k].type, KINDS[k].many, USER)),
  ...Object.entries(RAW).flatMap(([t, [, many]]) => bankSteps(Number(t), many, USER)),
  { label: KINDS.master.label, entry: KINDS.master.label, bytes: (ctx) => range(0, 4).map((seg) => build.segment(dev(ctx), LIVE.MASTER, 0, seg, 0, 0)), accept: isMaster, expect: 4, timeout: 5000, seconds: 1 },
  ...[T.PROGRAM, T.SETUP].flatMap((t) => range(16, 16).flatMap((b) => bankSteps(t, KINDS[keyOf(t)].many, b, OPTIONAL.more))),
  ...[T.PROGRAM, T.SETUP].flatMap((t) => range(0, USER).flatMap((b) => bankSteps(t, KINDS[keyOf(t)].many, b, OPTIONAL.changed))),
];

// ------------------------------------------------------------------ the demo unit, with sounds of our own
function demos() {
  const soft = newProgram(), l0 = layerAt(0); // a slow pad of two layers, one a little sharp
  soft.set([100, 60, 0, 0, 0, 0, 80, 40, 0, 90, 0, 0, 0, 0], l0 + 0x54); put16(soft, l0 + 0x8e, PLAIN);
  soft.copyWithin(layerAt(1), l0, l0 + P.LAYER); soft[HEAD + P.COUNT] = 2; soft[layerAt(1) + 0x95] = 7; soft[HEAD + 0x0a] = 6;
  const s = newZone(newZone(newSetup(), 0), 1); s[HEAD + S.COUNT] = 2; put16(s, zoneAt(0) + 0x4b8, slotId(USER, 1)); put16(s, zoneAt(1) + 0x4b8, slotId(USER, 2)); s[zoneAt(0) + 0x13] = 59; s[zoneAt(1) + 0x12] = 60;
  const x = newChain(); startEffect(x, boxAt(1), 2); put16(x, HEAD + C.COUNT, 2);
  const shift = NEW.shift(); shift.set([0, 0, 12, 7, 12, 0, 7, 12].map((v) => v & 255), HEAD + 4); shift[HEAD + 6] = REST & 255;
  const vel = NEW.velpattern(); vel.set([20, 0, 0, 0, 10, 0, 0, 0], HEAD + 4);
  return [[T.PROGRAM, 1, 'Demo Saw', newProgram()], [T.PROGRAM, 2, 'Demo Layers', soft], [T.PROGRAM, 3, 'Demo Organ', newKb3()], [T.SETUP, 1, 'Demo Split', s], [T.CHAIN, 1, 'Demo Chain', x], [T.SHIFT, 1, 'Demo Octaves', shift], [T.VELPATTERN, 1, 'Demo Accents', vel], [T.VELOCITY, 1, 'Demo Touch', small(T.VELOCITY, '', [10, 22, 36, 52, 70, 88, 106, 127])]];
}
function simulator() {
  const st = { id: 0, mem: new Map(), open: null, bank: 0, program: { id: 1, d: newProgram() }, setup: newSetup(), master: newMaster(), nrpn: {} }, NACK = (code) => [0xf0, 7, 0x40, st.id, 0x5a, 3, code, 0xf7];
  for (const [type, i, name, d] of demos()) st.mem.set(`${type}:${slotId(USER, i)}`, { type, id: slotId(USER, i), name, data: form(type, d) });
  const get = (type, id) => { const o = st.mem.get(`${type}:${id}`), name = FACTORY[type]?.get(id), key = keyOf(type); return o ? { ...o, user: true } : name !== undefined && key && key !== 'master' ? { type, id, name, user: false, data: form(type, NEW[key]()) } : null; };
  const info = (o) => build.info(st.id, o.type, o.id, o.data.length, o.user, o.name), ack = (type, id) => Uint8Array.from(build.ask(st.id, IO.DACK, type, id));
  const part = (m) => {
    if (m.cmd === LIVE.MASTER) return G.SIZES[m.seg] ? [st.master, HEAD + G.AT[m.seg], G.SIZES[m.seg]] : null;
    if (m.cmd === LIVE.SETUP) return [st.setup, ...([[HEAD + S.SEG0, S.SEG1 - S.SEG0], [HEAD + S.SEG1, S.COMMON - S.SEG1], [zoneAt(m.inst), S.ZONE]][m.seg] ?? [0, 0])];
    return m.cmd === LIVE.PROGRAM ? [st.program.d, ...([[HEAD + 5, 133], [layerAt(m.inst), P.LAYER], [HEAD + P.KB3, P.KB3_SIZE]][m.seg] ?? [0, 0])] : null;
  };
  const numberOf = (part) => new Map([...new Set(V[part].values())].map((v) => [`${v.st}:${v.inst}:${v.no}`, v]));
  const NUM = { 1: new Map([...numberOf('arp')].map(([k, v]) => [k, [HEAD + ARP_AT, v]]).concat([...numberOf('common')].map(([k, v]) => [k, [HEAD, v]]))), 2: numberOf('layer'), 5: numberOf('zone') };
  return {
    state: st,
    handle(raw) {
      if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 7, 0, 0x40, 0, 0x40, 0x32, 0x2e, 0x32, 0x31, 0xf7]];
      if (raw[0] >> 4 === 12) { const id = slotId(st.bank, raw[1]), o = get(T.PROGRAM, id); if (o) { st.program = { id, d: label(readObject(T.PROGRAM, o.data), o.name, id) }; put16(st.master, channelAt(raw[0] & 15), id); } return []; }
      if (raw[0] >> 4 === 11) {
        const n = st.nrpn;
        const ch = channelAt(raw[0] & 15);
        if ((raw[1] === 7 || raw[1] === 10) && !st.master[ch + 2] && !st.master[ch + (raw[1] === 7 ? 7 : 6)] && st.master[HEAD + 0x35] === 3) st.master[ch + (raw[1] === 7 ? 4 : 3)] = raw[2];
        if (raw[1] === 32) st.bank = raw[2]; else if (raw[1] >= 110 && raw[1] <= 119) n[raw[1]] = raw[2];
        if (raw[1] === 119) {
          const x = (n[118] << 7 | n[119]) - 8192, key = `${n[112]}:${n[113]}:${n[114]}`, hit = NUM[n[110]]?.get(key);
          const [d, base, v] = n[110] === 1 ? [st.program.d, ...(hit ?? [])] : n[110] === 2 ? [st.program.d, layerAt(n[111]), hit] : [st.setup, zoneAt(n[111]), hit];
          if (v && x >= v.lo && x <= v.hi) { if (v.bytes === 2) put16(d, base + v.off, x & 0xffff); else d[base + v.off] = x & 255; }
        }
        return [];
      }
      if (!isOwn(raw)) return raw[0] === 0xf0 ? null : [];
      if (raw[3] !== st.id && raw[3] !== 127) return [];
      const seg = parseSegment(raw);
      if (seg) {
        const info2 = seg.cmd === LIVE.PROGRAM && seg.seg === 4, p = info2 ? null : part(seg);
        if (!info2 && !p?.[2]) return [];
        if (seg.op === 1) {
          if (info2) { const len = u16(seg.data, 2), d = st.program.d; d.fill(0, HEAD + P.INFO, d.length); put16(d, HEAD + P.INFO, len); d.set(seg.data.subarray(4, 4 + len), HEAD + P.INFO + 2); }
          else { const keep = st.master.slice(); p[0].set(seg.data.subarray(0, p[2]), p[1]); if (seg.cmd === LIVE.MASTER && seg.seg === 3) for (const c of range(0, 16)) st.master.set(keep.subarray(channelAt(c) + 3, channelAt(c) + 5), channelAt(c) + 3); if (seg.seg === 0 && seg.cmd !== LIVE.MASTER) label(p[0], seg.name.trim(), idOf(p[0])); }
          return [[0xf0, 7, 0x40, st.id, seg.cmd, 0, 0, 0, 0, seg.seg, seg.inst, 0, 0xf7]];
        }
        if (info2) { const b = infoBytes(st.program.d); return [build.segment(st.id, seg.cmd, seg.mode, seg.seg, 0, 1, [0, 0, b.length >> 8, b.length & 255, ...b])]; }
        return [build.segment(st.id, seg.cmd, seg.mode, seg.seg, seg.inst, 1, p[0].subarray(p[1], p[1] + p[2]), seg.seg === 0 && seg.cmd !== LIVE.MASTER ? padName(p[0]) : null)];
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

// ------------------------------------------------------------------ the definition
const envelope = (name, bipolar) => (ps) => {
  const has = (k) => (ps.some((p) => p.key === `${name}.${k}`) ? `${name}.${k}` : undefined);
  return has('t0') ? { ...(bipolar ? { bipolar: true } : {}), start: 0, times: range(0, 7).map((i) => has(`t${i}`)), levels: range(0, 7).map((i) => has(`l${i}`) ?? 0), sustain: 3 } : false;
};
const NO_CURVE = ['ENVCTL Attack', 'ENVCTL Decay', 'ENVCTL Release', 'ENVCTL Impact', 'LFO1', 'LFO2', 'GLFO2', 'ASR1', 'ASR2', 'GASR2', 'FXLFO1', 'FXLFO2', 'FXASR1', 'FXASR2', 'Percussion', 'Key click', 'Loud+Fast', 'Loud+Slow', 'Soft+Fast', 'Soft+Slow', 'Delay', 'Arpeggiator'];
const noCurve = Object.fromEntries(NO_CURVE.map((g) => [g, { envelope: false }]));
const TR = pc3Translator({ init: newProgram, initSetup: newSetup, newLayer, newZone });
const mapPage = (key, icon, params, extra = {}) => ({ ...common(key), page: KINDS[key].many, icon, params, namesFrom: [key], sections: [{ key: 'main', label: KINDS[key].label }], actions: [initAction(key)], ...extra });
const isWrite = (b) => isOwn(b) && b[4] === 0x5a && (b[5] === IO.INFO || b[5] === IO.NEW || b[5] === IO.LOAD);
const withDev = (b, id) => Uint8Array.from([...b.slice(0, 3), id, ...b.slice(4)]);

export default {
  coverage: 'Edits the PC3\'s programs with every layer, function and the KB3 organ, setups with their 16 zones, effects chains and effects, arpeggiator patterns, Quick Access banks, maps, and the global, MIDI and channel settings, in the unit\'s own words (OS 2.21).',
  unitId: 'kurzweil-pc3',
  sysex: { manufacturer: [0x07], deviceIdDefault: 127 },
  identity: { family: [0, 0x40] },
  describeIdentity: (raw) => (raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 7 && raw[6] === 0 && raw[7] === 0x40 ? `${UNIT} (OS ${String.fromCharCode(...raw.slice(10, 14))})` : null),
  unitSetup: [
    { name: 'BankSelect', value: 'Ctl 0/32 or Ctl 32', where: 'MIDI button, RECEIVE', need: 'choosing programs above 127 from here.', required: true },
    { name: 'MIDI channel', value: 'the channel set here', where: 'the channel whose program you play', need: 'hearing edits at once.', required: true },
    { name: 'SysExId', value: 'the device ID set here', where: 'MIDI button, RECEIVE', need: 'everything this editor reads and sends.', more: 'Device ID 127 reaches the unit whatever its own is.' },
    { name: 'Setup mode', value: 'on', where: 'Setup button', when: 'while you edit setups', need: 'hearing the setup edited here.' },
  ],
  minGap: 10, gapAfter: (b) => (isOwn(b) && b[4] === 0x5a ? { [IO.LOAD]: 40, [IO.SAVE]: 300 }[b[5]] ?? 0 : 0), // a SAVE writes flash
  speedTest: { read: { probe: { label: 'Object request', bytes: (ctx) => build.ask(dev(ctx), IO.DIR, T.PROGRAM, 1), match: (raw) => isOwn(raw) && raw[4] === 0x5a && raw[5] === IO.INFO } } },
  recognise: (raw) => { if (isMaster(raw)) return true; if (!isLoad(raw)) return false; const m = parse(raw); return !!m?.ok && (!!RAW[m.type] || !!decode(raw)); },
  prefer: (msgs) => (msgs.some((m) => isLoad(m) || isMaster(m)) ? 2 : 0),
  isOwn,
  isRequest: (raw) => isOwn(raw) && ((raw[4] === 0x5a && [IO.DUMP, IO.DIR, IO.OPEN].includes(raw[5])) || parseSegment(raw)?.op === 0),
  simulate: simulator,
  describe: (raw) => {
    if (!isOwn(raw)) return null;
    const seg = parseSegment(raw);
    if (seg) { const what = { [LIVE.PROGRAM]: 'program that plays', [LIVE.MASTER]: 'global settings', [LIVE.SETUP]: 'setup that plays', [LIVE.CHAIN]: 'effects chain' }[seg.cmd]; return `${UNIT} ${what}, part ${seg.seg}${seg.inst ? ` (${seg.inst + 1})` : ''}${seg.data.length ? '' : seg.op ? ' taken' : ': request'}`; }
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
    return m.seg === 3 ? channelMsgs(masterFrom([b]), ctx) : b[3] === dev(ctx) ? null : [withDev(b, dev(ctx))];
  },
  awaitOnSend: (b) => (isOwn(b) && b[4] === 0x5a && [IO.NEW, IO.LOAD, IO.SAVE].includes(b[5]) ? { answer: code(IO.DACK, IO.NACK), ok: (raw) => raw[5] === IO.DACK, timeout: 5000 + b.length } : null),
  fullDump,
  requests: [{ label: 'Global and MIDI settings', bytes: (ctx) => range(0, 4).map((seg) => build.segment(dev(ctx), LIVE.MASTER, 0, seg, 0, 0)) }],
  objects: [
    {
      ...common('program'), page: 'Program', icon: '◆', params: programParams(), namesFrom: ['program', 'chain', 'shift', 'velpattern'], maxTabs: 16,
      sections: [{ key: 'kb3', label: 'KB3' }, { key: 'common', label: 'Common' }, { key: 'layer', label: 'Layer' }, { key: 'keymap', label: 'Keymap' }, { key: 'dsp', label: 'Algorithm' }, { key: 'pitch', label: 'Pitch' }, { key: 'output', label: 'Output' }, { key: 'env', label: 'Envelopes' }, { key: 'mod', label: 'LFO, ASR, FUN' }, { key: 'fx', label: 'Effects' }, { key: 'lfx', label: 'Layer effects' }, { key: 'ctl', label: 'Controllers' }, { key: 'arp', label: 'Arpeggiator' }],
      groupInfo: { ...noCurve, Drawbars: { wide: true }, AMPENV: { envelope: envelope('AMPENV') }, ENV2: { envelope: envelope('ENV2', true) }, ENV3: { envelope: envelope('ENV3', true) } },
      actions: [playing(readPlaying, 'The program on the channel set here, with what was edited on the unit'), ...layerActions, initAction('program'), initAction('program', newKb3, 'Init KB3')],
      note: 'Edit a program below, or send this one: from then on the unit plays every change.',
      toCommon: TR.toCommon, fromCommon: TR.fromCommon,
    },
    {
      ...common('setup'), page: 'Setup', icon: '▤', params: setupParams(), namesFrom: ['program', 'setup', 'chain', 'shift', 'velpattern'], maxTabs: 26,
      sections: [{ key: 'common', label: 'Common' }, ...range(1, S.ZONES).map((n) => ({ key: `z${n}`, label: `Zone ${n}` })), { key: 'ctl', label: 'Wheels, pressure' }, { key: 'sliders', label: 'Sliders' }, { key: 'pedals', label: 'Pedals, ribbon' }, { key: 'switches', label: 'Switches' }, { key: 'arp', label: 'Arpeggiators' }, { key: 'riff', label: 'Riffs' }, { key: 'fx', label: 'Effects' }, { key: 'masterfx', label: 'Master effects' }],
      groupInfo: noCurve,
      multi: {
        page: 'MIDI channels', label: 'Zones', count: (d) => zonesOf(d), on: (z, d) => [2, 6].includes(d[zoneAt(z) + 2]), section: (n) => `z${n + 1}`, partLabel: (n) => `Zone ${n + 1}`,
        columns: [{ label: 'Status', params: ['Status'], role: 'on' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Dest', params: ['Destination'] }, { label: 'Keys', params: ['Low Key', 'High Key'] }, { label: 'Velocity', params: ['Low Velocity', 'High Velocity'] }, { label: 'Transpose', params: ['Transpose'] }],
        note: 'Each zone plays its program on its own channel.',
      },
      actions: [playing(readSetupPlaying, 'The setup in use, with what was edited on the unit'), ...zoneActions, initAction('setup')],
      note: 'Heard in Setup mode. Edit a setup below, or send this one: from then on the unit plays every change.',
      toCommon: TR.setupToCommon, fromCommon: TR.setupFromCommon,
    },
    { ...common('chain'), page: 'Effects chains', icon: '✶', params: chainParams(), namesFrom: ['chain', 'preset'], sections: [{ key: 'boxes', label: 'Effects' }, { key: 'mods', label: 'Modulation' }, { key: 'ctl', label: 'FXLFO, FXASR, FXFUN' }], groupInfo: noCurve, actions: [...boxActions, usePreset, initAction('chain')], note: 'Up to 16 effects one after another. Programs and setups choose a chain by its number.' },
    mapPage('preset', '✷', presetParams(), { note: 'One effect with its values, to put into chains.' }),
    mapPage('shift', '▦', patternParams(true), { groupInfo: { Pattern: { note: 'A step moves the arpeggiator\'s note by this many semitones. Rest: no note.', steps: { end: 'length' } } } }),
    mapPage('velpattern', '▥', patternParams(false), { groupInfo: { Pattern: { note: 'A step makes the arpeggiator\'s note louder or softer. Rest: no note.', steps: { end: 'length' } } } }),
    mapPage('qa', '☰', qaParams(), { namesFrom: ['program', 'setup', 'qa'], note: 'What the ten number buttons choose in Quick Access mode.' }),
    mapPage('velocity', '↗', mapParams()), mapPage('pressure', '↗', mapParams()), mapPage('intonation', '♯', intonationParams(), { note: 'How far each note of the scale is from equal temperament.' }),
    {
      ...common('master'), page: 'Global and MIDI', icon: '⚙', params: masterParams(), namesFrom: ['program', 'setup', 'chain'], maxTabs: 22,
      sections: [{ key: 'global', label: 'Global' }, { key: 'midi', label: 'MIDI' }, { key: 'fx', label: 'Effects' }, { key: 'masterfx', label: 'Master effects' }, ...range(1, 16).map((n) => ({ key: `c${n}`, label: `Channel ${n}` }))],
      groupInfo: noCurve,
      fetch: async (api) => { for (const t of [T.VELOCITY, T.PRESSURE, T.INTONATION]) await learnNames(api, t); const d = await readMaster(api); setLive('master', 0, d); return d; },
      multi: { page: 'Channels', label: 'Channels', count: 16, on: (c, d) => !d[channelAt(c) + 2], section: (n) => `c${n + 1}`, partLabel: (n) => `Channel ${n + 1}`, columns: [{ label: 'On', params: ['Enable'], role: 'on' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }], note: 'What the unit plays on each MIDI channel in Program mode.' },
      note: 'Read these first: from then on the unit takes every change at once.',
    },
  ],
};
export { newProgram, newKb3, newSetup, newChain, decode, objectMsgs, storeMsgs, wholeMsgs, changes, setLive, live };
