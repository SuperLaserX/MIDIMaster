// The Kurzweil K1000 family: one definition for the K1000 keyboard, the 1000PX, SX, HX and GX modules and the K1200, from what
// their own operating systems say (kurzweil-k1000-data.js and -names.js, written by tools/k1000/build.mjs). See
// docs/devices/kurzweil-k1000.md.
//
// SysEx: F0 07 <SysX ID> ..., a conversation in small packets (kurzweil-k1000-codec.js). Objects have a type and an ID; the unit
// has no edit buffer that MIDI reaches, so a change here is the whole object written again to its memory. An object in ROM, or a
// sound from a file or the library, is changed only here until it is stored.

import { toast } from '../../core/ui/dom.js';
import * as C from './kurzweil-k1000-codec.js';
import { MAPS, MAPS2, LISTS } from './kurzweil-k1000-names.js';
import { DEFAULTS } from './kurzweil-k1000-data.js';
import {
  T, MASTER_ID, SIZE, NAMES as NAME, hexBytes, u16, put16, lengthOf, objectBytes, readObject, nameOf, setName, setId, layerIds, layerAt, layers, newLayer, copyLayer, cleanLayer, deleteLayer, chooseEffect, set,
} from './kurzweil-k1000-model.js';
import { k1000Params, view, layerShown, KEY, slotId, slotOf, slotsIn, threeDigits, ZONES } from './kurzweil-k1000-params.js';
import { createReader, piecesToObjects, demoUnit, inRam } from './kurzweil-k1000-unit.js';
import { k1000Translator } from './kurzweil-k1000-translate.js';

const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
/** Equal but for the ID, which is the place's. */
const same = (a, b) => { if (!a || !b || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && i !== 1) return false; return true; };
const LABEL = {
  [T.PROGRAM]: ['Program', 'Programs'], [T.INTONATION]: ['Intonation Table', 'Intonation Tables'], [T.VELOCITY]: ['Velocity Map', 'Velocity Maps'], [T.PRESSURE]: ['Pressure Map', 'Pressure Maps'], [T.PMAP]: ['MIDI Program Map', 'MIDI Program Maps'],
  [T.SETUP]: ['Performance Setup', 'Performance Setups'], [T.LIST]: ['Program List', 'Program Lists'], [T.BINS]: ['Bin Map', 'Bin Maps'], [T.MASTER]: ['Master', 'Master'],
};
const WIRE = 0.32; // ms for one byte of MIDI
// The unit's Master as it is after a reset (OS 5.32; OS 2.1 has 32 bytes less and other places for the maps)
const MASTER5 = '421000c0030100010501000a000001000101010000010001000000000520050c0100000000000000000000000000000040420102060000000000000000000000' + '00'.repeat(64) + '0c6c'.repeat(16) + '0001' + '00'.repeat(30);
const MASTER2 = '421000a0010100010200200000000100010104000000000000000000011e011e0100000000000000000000000000000040420102060000000000000000000000' + '00'.repeat(64) + '0c6c'.repeat(16);
const SETUP = '5c00003c0c6c00000100ffff000100000100f4f4000100000100f4f40001000040420102060000000000000000000000' + '4e657753657475700000ff00';

export function k1000Definition(u) {
  const { name: UNIT, os } = u, PAR = k1000Params(u), OLD = os === 2, TR = k1000Translator({ ...u, params: PAR, init: () => init(T.PROGRAM) });
  const MADE = OLD ? MAPS2 : MAPS;
  const TYPES = OLD ? [T.PROGRAM, T.PMAP, T.INTONATION, T.VELOCITY, T.MASTER] : [T.PROGRAM, T.SETUP, T.LIST, T.BINS, T.INTONATION, T.VELOCITY, T.PRESSURE, T.MASTER];
  const keyOf = (type) => (TYPES.includes(type) ? (type === T.MASTER ? 'master' : KEY[type]) : null), typeOf = (key) => TYPES.find((t) => keyOf(t) === key);
  const typeText = (type) => LABEL[type]?.[0] ?? { 0x46: 'Sound File', 0x44: 'LFO Shape', 0x5b: 'Song' }[type] ?? `Object type ${type}`;
  const title = (type, id) => { const n = type === T.PROGRAM ? PAR.numbers.numberOf(id, live.program?.id === id && live.program.ram) : null; return `${typeText(type)} ${id}${n !== null ? ` (${threeDigits(n)})` : ''}`; };

  // ------------------------------------------------------------------ first values
  function init(type) {
    const named = (d) => setName(d, `New ${{ [T.INTONATION]: 'Table', [T.VELOCITY]: 'Vel Map', [T.PRESSURE]: 'Prs Map', [T.PMAP]: 'Prg Map', [T.SETUP]: 'Setup', [T.LIST]: 'List', [T.BINS]: 'Bins' }[type] ?? 'Program'}`), empty = (from) => { const d = readObject(type, hexBytes(from)); return d; };
    switch (type) {
      case T.MASTER: return readObject(type, hexBytes(OLD ? MASTER2 : MASTER5));
      case T.PROGRAM: { const d = new Uint8Array(SIZE[type]), layer = hexBytes(DEFAULTS[0x51]); layer[1] = 1; d[0] = type; d[1] = 200; put16(d, 2, 18 + layer.length); d.set(layer, 18); chooseEffect(d, 1, 1); return named(d); }
      case T.SETUP: return named(empty(SETUP));
      case T.LIST: { const d = new Uint8Array(SIZE[type]); d.set([type, 6, 0, 0, 0, 0, 0, 99, 0, 4]); put16(d, 2, 112); return named(d); }
      case T.BINS: { const d = new Uint8Array(SIZE[type]); d.set([type, 2, 0, 0, 0, 0, 0, 29, 0, 4]); put16(d, 2, 72); return named(d); }
      case T.PMAP: { const d = new Uint8Array(SIZE[type]); d.set([type, 5, 0, 0, 0, 0, 0, 127, 0, 4]); put16(d, 2, 140); return named(d); }
      default: return named(empty(MADE[`${type}:1`]));
    }
  }

  // ------------------------------------------------------------------ messages
  const dev = (ctx) => (ctx?.deviceId ?? 0) & 127, chan = (ctx) => (ctx?.channel ?? 0) & 15;
  const read = (raw) => C.parse(Uint8Array.from(raw)), packetOf = (raw) => { const m = C.isKurz(raw) && raw[3] === C.F.DATA ? read(raw) : null; return m?.ok ? m : null; };
  /** Channels switched off: OS 5 takes that by its own message only, so it follows the Master object. */
  const channels = (d, ctx) => (OLD ? [] : [C.command(dev(ctx), C.CMD.CHANNEL, ...range(0, 16).flatMap((n) => [n + 1, d[64 + n] >> 7]))]);
  const write = (type, id, d, ctx, old = null) => { const b = objectBytes(d); b[1] = id; return [...C.objectMessages(dev(ctx), type, id, b), ...(type === T.MASTER && !range(64, 16).every((a) => old && !((old[a] ^ d[a]) & 128)) ? channels(d, ctx) : [])]; };
  /** The program change messages for a program ID; none when no number calls it up. */
  function choose(id, ctx, ram = false) {
    if (OLD) return id > 0 && id <= 128 ? [[0xc0 | chan(ctx), id - 1]] : [];
    const n = PAR.numbers.numberOf(id, ram); return n === null ? [] : [[0xc0 | chan(ctx), 100 + Math.floor(n / 100)], [0xc0 | chan(ctx), n % 100]];
  }
  /** Objects in a list of messages: [{type, id, key, data, name}]; key and data null for one no page shows. */
  function collect(msgs) {
    const feed = C.collector(), out = [];
    for (const raw of msgs) { const o = feed(Uint8Array.from(raw)); if (o) out.push(o); }
    out.push(...piecesToObjects(msgs));
    return out.map((o) => { const key = o.type === T.MASTER && o.id !== MASTER_ID ? null : keyOf(o.type), d = key && fits(o.type, o.data) ? readObject(o.type, o.data) : null; if (d) setId(d, o.id); return { type: o.type, id: o.id, bytes: o.data, key: d ? key : null, data: d, name: d && key !== 'master' ? nameOf(d) : '' }; });
  }
  const fits = (type, bytes) => type !== T.MASTER || u16(bytes, 2) === (OLD ? 160 : 192); // the Master of the other operating system is another layout

  // ------------------------------------------------------------------ live: which object of the unit's memory each page holds
  const live = {}, reader = createReader();
  const setLive = (key, type, id, d, ram = true) => { live[key] = { type, id, ram, d: Uint8Array.from(d) }; if (key !== 'master') PAR.learn(type, id, nameOf(d)); };
  const isLive = (key, d) => !!live[key]?.ram && same(live[key].d, d);
  const changed = (key, d, ctx) => { const L = live[key], old = L.d; L.d = Uint8Array.from(d); if (key !== 'master') PAR.learn(L.type, L.id, nameOf(d)); return write(L.type, L.id, d, ctx, old); };
  const sendParam = (key) => (p, v, d, ctx) => {
    const L = live[key]; if (p.view || !L?.ram) return [];
    const before = Uint8Array.from(L.d); p.set(before, v);
    return same(before, d) ? changed(key, d, ctx) : []; // anything else is another sound than the unit's
  };
  const sendName = (key) => (d, ctx) => { const L = live[key]; if (!L?.ram) return null; const before = setName(Uint8Array.from(L.d), nameOf(d)); return same(before, d) ? changed(key, d, ctx) : null; };
  /** Change the shown object as a whole: into the editor and, while it is live, to the unit. */
  function apply(api, key, d) { const on = isLive(key, api.data); api.setData(d); if (on) api.send(changed(key, d, api.ctx), `${key}:whole`); }

  // ------------------------------------------------------------------ reading
  async function ask(api, type, opts, timeout) {
    const out = reader.start(dev(api.ctx), type, opts), first = out.pop(), { job } = reader;
    for (const m of out) api.g.client.send(Uint8Array.from(m)).catch(() => {});
    await api.g.client.request(Uint8Array.from(first), { match: (_m, raw) => { if (reader.job !== job) return true; reader.feed(raw); return job.done; }, timeout });
    if (reader.job !== job) throw new Error('Another reading began meanwhile. Try again.');
    return job;
  }
  async function readFrom(api, type, id) {
    const job = await ask(api, type, { id }, 6000), o = job.objects[0];
    if (!o) throw new Error(`The ${UNIT} has no ${typeText(type)} ${id}.`);
    const d = fits(type, o.data) ? readObject(type, o.data) : null;
    if (!d) throw new Error(type === T.MASTER && !fits(type, o.data) ? `This unit has ${OLD ? 'a newer' : 'an older'} operating system. Select its other entry on the front page.` : `${typeText(type)} ${id} is not laid out as this editor knows it.`);
    return { d: setId(d, id), ram: o.ram };
  }
  async function fetchId(api, key, id) {
    const type = typeOf(key), { d, ram } = await readFrom(api, type, id);
    if (key === 'program') view.layer = 1;
    setLive(key, type, id, d, ram);
    if (key === 'program') api.send(choose(id, api.ctx, ram));
    api.g.emit?.('badge', key);
    return d;
  }
  const lists = {}; // one list serves the names of every bank
  async function names(api, type, bank, onName) {
    let l = lists[type];
    if (!l || Date.now() - l.at > 8000 || l.g !== api.g) { l = lists[type] = { at: Date.now(), g: api.g, got: ask(api, type, {}, 12000) }; l.got.catch(() => { if (lists[type] === l) delete lists[type]; }); }
    const { infos } = await l.got; l.at = Date.now();
    const got = new Map(infos.map((x) => [x.id, x.name])); infos.forEach((x) => PAR.learn(type, x.id, x.name));
    range(0, slotsIn(type, bank)).forEach((i) => onName(i, got.get(slotId(type, bank, i)) ?? (type === T.SETUP && !bank && !i ? '(current)' : '(empty)')));
  }
  const slotText = (type, id) => { if (type !== T.PROGRAM) return String(id); const n = PAR.numbers.numberOf(id); return n === null || OLD ? String(id) : `${id}/${threeDigits(n)}`; };
  const slots = (type) => {
    const key = keyOf(type), word = typeText(type), low = word.toLowerCase();
    return {
      label: LABEL[type][1], banks: [0, 1, 2].map((b) => [b, `${slotId(type, b, 0)}-${slotId(type, b, slotsIn(type, b) - 1)}`]), count: (bank) => slotsIn(type, bank), slotLabel: (bank, i) => slotText(type, slotId(type, bank, i)), name: nameOf,
      scanBank: (api, bank, onName) => names(api, type, bank, onName),
      fetch: (api, bank, i) => fetchId(api, key, slotId(type, bank, i)),
      ...(type === T.PROGRAM ? { recall: (bank, i, ctx) => choose(slotId(type, bank, i), ctx) } : {}),
      store: (bank, i, ctx, d) => { const id = slotId(type, bank, i), out = write(type, id, d, ctx); setLive(key, type, id, d); return [...out, C.packet(dev(ctx), out.length - 4, C.op(C.OP.ASK, type, id)), ...(type === T.PROGRAM ? choose(id, ctx) : [])]; },
      storeQuestion: (bank, i, ctx) => { const id = slotId(type, bank, i), n = PAR.nameFor(type, id, ctx), rom = PAR.N[type]?.[id] !== undefined; return `Store as ${word} ${id}? ${n ? `This replaces "${n}"${rom ? '; deleting it brings the factory\'s own back' : ''}.` : 'The place is free.'} From then on, changes here are changes there.`; },
      note: `The number is the unit's object ID${type === T.PROGRAM && !OLD ? ', after the stroke the program number that calls it up' : ''}. A ${low} in RAM changes as you edit; one in ROM only here, until you store it.${type === T.PROGRAM ? (OLD ? ' Programs above 128 cannot be selected from here while the unit\'s RxPMap is Direct.' : ' IDs 157 to 255 get a program number of their own.') : ''}`,
    };
  };
  const receive = (key) => (raw) => {
    const m = packetOf(raw), L = live[key];
    if (![C.OP.NEWED, C.OP.WRITTEN, C.OP.INFO].includes(m?.op) || (m.size && (m.op !== C.OP.INFO || inRam(m))) || !L?.ram || !m.id || m.type !== L.type || m.id !== L.id) return null;
    L.ram = false; // a full memory: the beginning is refused, and what follows goes nowhere
    // the index of the unit's memory has 4 bytes for every ID up to the highest of each kind; when it is full the unit says "stored" and keeps nothing
    toast(m.op !== C.OP.INFO ? `${typeText(m.type)} ${m.id} was not stored: the unit's memory is full.` : `${typeText(m.type)} ${m.id} was not kept: the unit has no room for so high a number. Use a lower one.`, 'warn', 10000);
    return null;
  };
  const badge = (key) => (g) => {
    const d = g.objectData?.[key], L = live[key];
    if (!d) return null;
    if (isLive(key, d)) return { text: key === 'master' ? 'Live' : `Live: ${L.id}`, kind: 'live', title: 'Changes go to the unit\'s memory as you make them' };
    return { text: 'Only here', kind: 'warn', title: L && !L.ram && same(L.d, d) ? 'This one is in ROM: store it to hear changes' : 'Store it to hear it' };
  };
  const common = (type) => {
    const key = keyOf(type), one = type === T.MASTER;
    return {
      key, label: typeText(type), size: SIZE[type], init: () => init(type), cols: 3, sendParam: sendParam(key), receive: receive(key), badge: badge(key),
      warning: () => (live[key]?.ram ? null : 'What is here is not in the unit\'s memory yet: Edit one of its own, or store this one, and changes are heard as you make them.'),
      toSyx: (d, ctx) => write(type, one ? MASTER_ID : d[1] || (type === T.SETUP ? 0 : 200), d, ctx),
      fromSyx: (msgs) => collect(msgs).find((x) => x.key === key)?.data ?? null,
      ...(one ? {} : { name: nameOf, setName, nameField: { ...NAME, help: 'Up to 16 characters.', get: nameOf, set: setName, send: sendName(key) }, slots: slots(type) }),
    };
  };
  const initAction = (type) => ({ label: 'Init', title: `A new ${typeText(type).toLowerCase()}, into the editor`, run: async (api) => { view.layer = 1; api.setData(init(type)); } });
  const deleteAction = (type) => ({
    label: 'Delete on the unit', title: `Deletes the ${typeText(type).toLowerCase()} shown from the unit's memory`, run: async (api) => {
      const key = keyOf(type), L = live[key];
      if (!L?.ram || !isLive(key, api.data)) { toast('What is shown is not in the unit\'s memory.', 'warn'); return; }
      const rom = PAR.N[type]?.[L.id] !== undefined;
      if (!(await api.confirm('Delete on the unit', `Delete ${typeText(type)} ${L.id} "${nameOf(api.data)}" from the unit's memory? ${rom ? 'The factory\'s own comes back.' : 'It stays here in the editor.'}`, 'Delete', true))) return;
      if (type === T.PROGRAM) api.send(choose(L.id === 1 ? 2 : 1, api.ctx)); // the unit keeps a program that it plays
      const out = [...C.opening(dev(api.ctx)), C.packet(dev(api.ctx), 0, C.op(C.OP.DELETE, type, L.id))], last = out.pop(); let kept = false;
      for (const m of out) api.g.client.send(Uint8Array.from(m)).catch(() => {});
      await api.g.client.request(Uint8Array.from(last), { match: (_m, raw) => { const m = packetOf(raw); if (m?.op !== C.OP.DELETED || m.id !== L.id) return false; kept = m.size > 0 && inRam(m); return true; }, timeout: 2000 });
      if (kept) { toast(`${typeText(type)} ${L.id} is in use on the unit${type === T.PROGRAM ? ': select another program there on every channel that plays it' : ''}. It was not deleted.`, 'warn', 8000); return; }
      if (type === T.PROGRAM && rom) api.send(choose(L.id, api.ctx));
      L.ram = false; PAR.learn(type, L.id, rom ? PAR.N[type][L.id] : null); api.g.setSlotName?.(key, ...slotOf(type, L.id), rom ? PAR.N[type][L.id] : '(empty)'); api.g.emit?.('badge', key);
    },
  });

  // ------------------------------------------------------------------ programs: layers
  const layerDone = (api, d, r) => { if (typeof r === 'string') { toast(r, 'warn', 6000); return; } view.layer = r; apply(api, 'program', d); };
  const layerAction = (label, tip, f) => ({ label, title: tip, run: async (api) => { const d = Uint8Array.from(api.data); layerDone(api, d, f(d, layerShown(d))); } });
  const layerActions = [
    layerAction('New layer', 'A layer with the unit\'s first values, after the others', (d) => newLayer(d)),
    layerAction('Copy layer', 'The layer shown once more, after the others', (d, l) => copyLayer(d, l)),
    {
      label: 'Import layer', title: 'A layer of another program of the unit, after the others', run: async (api) => {
        const pick = await api.form('Import layer', [{ key: 'id', label: 'Program', type: 'select', value: 1, options: PAR.objects(T.PROGRAM, api.ctx).map(([value, label]) => ({ value, label })) }], 'Read');
        if (!pick) return;
        const { d: from } = await readFrom(api, T.PROGRAM, Number(pick.id)), all = layers(from);
        let l = all[0]?.id;
        if (all.length > 1) { const which = await api.form('Import layer', [{ key: 'l', label: 'Layer', type: 'select', value: l, options: all.map((x) => ({ value: x.id, label: PAR.layerText(from, x.id) })) }], 'Import'); if (!which) return; l = Number(which.l); }
        const d = Uint8Array.from(api.data); layerDone(api, d, copyLayer(d, l, from));
      },
    },
    layerAction('Clean layer', 'Takes the effect and every module out of the layer shown; its first page stays', (d, l) => cleanLayer(d, l)),
    { label: 'Delete layer', title: 'Takes the layer shown out of the program', run: async (api) => { const d = Uint8Array.from(api.data), l = layerShown(d); if (layerIds(d).length > 1 && !(await api.confirm('Delete layer', `Take layer ${PAR.layerText(d, l)} out of the program?`, 'Delete', true))) return; layerDone(api, d, deleteLayer(d, l)); } },
  ];

  // ------------------------------------------------------------------ dumps, the demo unit
  const ownBank = (type, bank) => (x) => x.ram && x.id >= slotId(type, bank, 0) && x.id < slotId(type, bank, 0) + slotsIn(type, bank);
  const step = (type, label, pick, more = {}) => ({
    label, entry: label, bytes: (ctx) => reader.start(dev(ctx), type, { pick }), silentOk: true, ...more,
    accept: (raw) => { reader.feed(raw); const m = packetOf(raw); return m?.op === C.OP.BLOCK && m.type === type; },
    end: (raw) => { reader.feed(raw); const m = packetOf(raw); return m?.op === C.OP.INFO && m.type === type && !!reader.job?.done; }, expect: () => !!reader.job?.done, timeout: 15000, seconds: type === T.PROGRAM ? 5 : 1,
  });
  const fullDump = [
    ...TYPES.filter((t) => t !== T.PROGRAM && t !== T.MASTER).map((t) => step(t, LABEL[t][1], (x) => x.ram && x.id)),
    ...[0, 1, 2].map((b) => step(T.PROGRAM, `Programs ${slotId(T.PROGRAM, b, 0)}-${slotId(T.PROGRAM, b, slotsIn(T.PROGRAM, b) - 1)}`, ownBank(T.PROGRAM, b))),
    ...[0, 1].map((b) => step(T.PROGRAM, `Factory programs ${slotId(T.PROGRAM, b, 0)}-${slotId(T.PROGRAM, b, slotsIn(T.PROGRAM, b) - 1)}`, (x) => !x.ram && ownBank(T.PROGRAM, b)({ ...x, ram: true }), { group: 'Factory programs', optional: true, seconds: 25 })),
    { ...step(T.MASTER, 'Master and MIDI settings', () => false), entry: undefined, bytes: (ctx) => reader.start(dev(ctx), T.MASTER, { id: MASTER_ID }), separate: false },
  ];
  function simulator() {
    const rom = new Map(), ram = new Map(), put = (map, type, id, d) => { setId(d, id); map.set(`${type}:${id}`, objectBytes(d)); };
    for (const type of TYPES) for (const [id, n] of Object.entries(PAR.N[type] ?? {})) {
      if (type === T.MASTER || (type === T.PROGRAM && !Number(id))) continue;
      const own = LISTS[u.image]?.[`${type}:${id}`] ?? MADE[`${type}:${id}`], d = own ? readObject(type, hexBytes(own)) : init(type);
      if (d) put(rom, type, Number(id), type === T.SETUP || !own ? setName(d, n) : d);
    }
    const p = (id, name, f) => { const d = setName(init(T.PROGRAM), name); f(d); put(ram, T.PROGRAM, id, d); };
    p(200, 'Demo Vibrato', (d) => chooseEffect(d, 1, 2)); p(201, 'Demo Layers', (d) => { newLayer(d); set(d, 0x1000, 2, 2); set(d, 0x1001, -6, 2); set(d, 0x1003, 60, 2); }); p(202, 'Demo Modular', (d) => chooseEffect(d, 1, 0));
    for (const t of TYPES) if (t !== T.PROGRAM && t !== T.MASTER) put(ram, t, 100, setName(init(t), `Demo ${{ [T.INTONATION]: 'Table', [T.VELOCITY]: 'Velocity', [T.PRESSURE]: 'Pressure', [T.PMAP]: 'Prg Map', [T.SETUP]: 'Setup', [T.LIST]: 'List', [T.BINS]: 'Bins' }[t]}`));
    put(ram, T.MASTER, MASTER_ID, init(T.MASTER));
    return demoUnit({ rom, ram, identity: u.identity, os, nameOf: (d) => nameOf(d), idAt: PAR.numbers.idAt });
  }

  // ------------------------------------------------------------------ the definition
  const isFrame = (raw) => C.isKurz(raw) && raw.length === 10 && raw[3] >= C.F.OPEN && raw[3] <= C.F.READY && raw[5] === 1 && raw[6] === 1;
  const isObject = (raw) => { const m = packetOf(raw); return !!m && [C.OP.NEW, C.OP.WRITE, C.OP.BLOCK].includes(m.op); };
  const isChannels = (raw) => C.isKurz(raw) && raw[3] === C.MODEL && raw[4] === C.CMD.CHANNEL;
  const small = (type, page, icon, params, sections, more = {}) => ({ ...common(type), page, icon, params, sections, mainlib: false, actions: [initAction(type), deleteAction(type)], ...more });
  const main = (type) => [{ key: 'main', label: typeText(type) }], ofFour = (n, per, text) => range(0, n).map((i) => ({ key: `s${i}`, label: text(i * per) }));
  const channelColumns = [...(OLD ? [] : [{ label: 'On', params: ['Channel'], role: 'on' }]), { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Volume control', params: ['Volume Ctl'] }, { label: 'Pan', params: ['Pan Override', 'Pn'] }, { label: 'Keys', params: ['MIDI Range', 'Low Note', 'High Note'] }, { label: 'Poly limit', params: ['Poly Limit'] }];
  /** The layers over the keyboard (../generic/keyranges.js): one layer is shown at a time. */
  const layerZones = {
    low: '1003', high: '1004', show: 'layer@layer', count: layerIds, name: (n) => `Layer ${n}`,
    at: (n, fn) => { const was = view.layer; view.layer = n; try { return fn(); } finally { view.layer = was; } },
  };
  const PAGES = {
    [T.PROGRAM]: () => ({
      ...common(T.PROGRAM), page: 'Program', icon: '◆', params: PAR.programParams(), namesFrom: ['program'],
      sections: [{ key: 'common', label: 'Common' }, { key: 'layer', label: 'Layer' }, { key: 'fx', label: 'Effect' }, { key: 'env', label: 'Envelopes' }, { key: 'mod', label: 'Modules' }, { key: 'global', label: 'Global modules' }],
      groupInfo: PAR.envelopes, zones: layerZones, actions: [...layerActions, initAction(T.PROGRAM), deleteAction(T.PROGRAM)],
      note: 'Up to four layers; an effect may take some of them. Its own parts show on the Modules page only when FX is Modular.',
      toCommon: TR.toCommon, fromCommon: TR.fromCommon,
    }),
    [T.SETUP]: () => small(T.SETUP, 'Performance Setup', '▤', PAR.setupParams(), [{ key: 'common', label: 'Common' }, { key: 'z2', label: ZONES[2] }, { key: 'z0', label: ZONES[0] }, { key: 'z1', label: ZONES[1] }], {
      namesFrom: ['program', 'setup'], note: 'What the keyboard and its controllers play and send. Setup 0 "(current)" is the one in use; Master, PSet selects another.',
    }),
    [T.LIST]: () => small(T.LIST, 'Program List', '☰', PAR.listParams(), ofFour(5, 20, (n) => `${threeDigits(n)}-${threeDigits(n + 19)}`), { namesFrom: ['program'], note: 'A hundred programs under numbers of your own. Lists 1 to 10 make the program numbers 000 to 999: list 6, entry 12 is program 512.' }),
    [T.BINS]: () => small(T.BINS, 'Bin Map', '▦', PAR.binParams(), main(T.BINS), { namesFrom: ['program', 'velocity', 'pressure', 'intonation', 'setup'], note: 'What each bin button calls up.' }),
    [T.PMAP]: () => small(T.PMAP, 'MIDI Program Map', '☰', PAR.pmapParams(), ofFour(4, 32, (n) => `${n + 1}-${n + 32}`), { namesFrom: ['program'], note: 'Which program each program change calls up, for RxPMap and TxPMap (Master).' }),
    [T.INTONATION]: () => small(T.INTONATION, 'Intonation', '♯', PAR.smallParams[T.INTONATION](), main(T.INTONATION), { note: 'How far each note is from equal temperament, in cents above the reference key.' }),
    [T.VELOCITY]: () => small(T.VELOCITY, 'Velocity Map', '↗', PAR.smallParams[T.VELOCITY](), main(T.VELOCITY), { note: 'The key velocity that gives each loudness.' }),
    [T.PRESSURE]: () => small(T.PRESSURE, 'Pressure Map', '↗', PAR.smallParams[T.PRESSURE](), main(T.PRESSURE), { note: 'The pressure that gives each loudness.' }),
    [T.MASTER]: () => ({
      ...common(T.MASTER), page: 'Master and MIDI', icon: '⚙', params: PAR.masterParams(), mainlib: false, namesFrom: ['program', 'velocity', 'intonation', ...(OLD ? ['pmap'] : ['pressure', 'setup', 'bins'])],
      sections: [{ key: 'master', label: 'Master' }, { key: 'midi', label: 'MIDI' }, { key: 'ctl', label: 'Controllers' }, ...range(1, 16).map((n) => ({ key: `c${n}`, label: `Channel ${n}` }))],
      fetch: async (api) => { const { d } = await readFrom(api, T.MASTER, MASTER_ID); setLive('master', T.MASTER, MASTER_ID, d); return d; },
      multi: { page: 'MIDI channels', label: 'Channels', count: 16, section: (n) => `c${n + 1}`, partLabel: (n) => `Channel ${n + 1}`, columns: channelColumns, note: 'What each MIDI channel plays. Needs Play mode Multi (Master and MIDI, MIDI).' },
      actions: OLD ? [] : [[127, 'on'], [0, 'off']].map(([v, t]) => ({ label: `Local ${t}`, title: `Local Ctl ${t}: the unit's own keys ${v ? 'play' : 'do not play'} its sounds`, run: async (api) => { api.send([[0xb0 | chan(api.ctx), 122, v]]); } })),
      note: 'Changed in the unit at once. A changed MIDI SysX ID also has to be set here.',
    }),
  };

  return {
    coverage: u.coverage, unitId: u.id,
    sysex: { manufacturer: [0x07], deviceIdDefault: 0 }, identity: { family: u.identity.slice(0, 2), model: u.identity.slice(2, 4) },
    unitSetup: [
      { name: 'MIDI SysX ID', value: 'the device ID set here', where: 'Master menu', need: 'everything this editor reads and sends.', required: true, more: 'The factory setting is 0. The unit names itself without its ID, so this editor cannot find a wrong one by itself.' },
      ...(OLD ? [{ name: 'RxPMap', value: 'Direct', where: 'Master menu', need: 'selecting programs from here.' }]
        : [{ name: 'Recv Prg Chg', value: 'Ext', where: 'Master menu', need: 'selecting programs from here.', more: 'The unit then takes program changes 100 to 109 as the hundreds of the program number.' }]),
    ],
    minGap: 1,
    link: () => ({ key: 'din', label: 'MIDI', gap: 1 }), // the pace is gapAfter's
    // An object is taken over once its last packet is in. After a program change, new Master settings or channels switched, OS 5 draws its screen and
    // falls behind: with 60 ms a series of them ends in a stopped unit, with 130 ms never (emulator). A busy unit also loses one of
    // an opening's frames when they come without a pause.
    gapAfter: (b) => { const m = b.length > 12 && packetOf(b), more = b[0] >> 4 === 0xc || isChannels(b) ? 150 : isFrame(b) ? 8 : m && m.op === C.OP.WRITE && !m.size ? (m.type === T.MASTER ? 180 : 60) : 0; return b.length * WIRE + more; },
    answer: (raw) => reader.feed(raw),
    speedTest: { read: { probe: { label: 'Object question', bytes: (ctx) => C.askDump(dev(ctx), T.VELOCITY, 1), match: (raw) => packetOf(raw)?.op === C.OP.WRITE } } },
    recognise: (raw) => isFrame(raw) || isObject(raw),
    prefer: (msgs) => { let n = 1; for (const o of collect(msgs)) { if (o.type === T.MASTER && o.id === MASTER_ID) n = fits(o.type, o.bytes) ? 3 : 0; else if (!o.key && [T.PMAP, T.SETUP, T.LIST, T.BINS, T.PRESSURE].includes(o.type)) n = 0; } return n; },
    isOwn: C.isKurz,
    isRequest: (raw) => { if (C.isKurz(raw) && raw[3] === C.MODEL && raw[4] === C.CMD.SEND) return true; const m = packetOf(raw); return !!m && [C.OP.ASK, C.OP.READ].includes(m.op); },
    simulate: simulator,
    describe: (raw) => {
      const m = read(raw); if (!m || m.kind === 'identity') return null;
      if (m.kind === 'frame') return `${UNIT}: opening of a transfer`;
      if (m.kind === 'answer') return `${UNIT}: packet ${m.seq} ${m.ok ? 'taken' : 'arrived damaged'}`;
      if (m.kind === 'command') return m.cmd === C.CMD.CHANNEL ? `${UNIT}: channels on and off` : m.cmd === C.CMD.SEND ? `${UNIT} request for an object` : `${UNIT} command ${m.cmd}`;
      if (!m.ok) return `${UNIT}: a damaged packet`;
      const what = `${typeText(m.type)} ${m.id}`;
      return { [C.OP.ASK]: m.id ? `question about ${what}` : `question for the list of ${LABEL[m.type]?.[1] ?? typeText(m.type)}`, [C.OP.INFO]: m.size ? `${what}, ${m.size} bytes` : 'end of the list', [C.OP.READ]: `request for ${what}, from byte ${m.offset}`, [C.OP.BLOCK]: `${what}, bytes from ${m.offset}`, [C.OP.NEW]: `beginning of ${what}, ${m.size} bytes`, [C.OP.NEWED]: `${what} begun`, [C.OP.WRITE]: m.size ? `${what}, bytes from ${m.offset}` : `end of ${what}`, [C.OP.WRITTEN]: m.size ? `${what} stored` : `${what} not stored: memory full`, [C.OP.DELETE]: `delete ${what}`, [C.OP.DELETED]: `${what} deleted` }[m.op]?.replace(/^/, `${UNIT}: `) ?? `${UNIT} packet`;
    },
    libraryItems: (msgs) => collect(msgs).map((o, i) => ({ key: String(i), label: o.key === 'master' ? 'Master' : `${typeText(o.type)} ${o.id}`, name: o.name, ...(o.key ? { object: o.key, data: o.data } : {}), msgs: C.objectMessages(0, o.type, o.id, Array.from(o.bytes)).map((m) => Uint8Array.from(m)) })),
    sendQuestion: (msgs) => { const all = [...new Set(collect(msgs).map((o) => (o.type === T.MASTER ? 'the Master settings' : `${typeText(o.type)} ${o.id}`)))]; return all.length ? { title: 'Overwrite the unit\'s memory', text: `This replaces ${all.length > 6 ? `${all.slice(0, 5).join(', ')} and ${all.length - 5} more` : all.join(', ')} in the ${UNIT}.`, ok: 'Replace' } : null; },
    skipOnSend: (b) => { if (!C.isKurz(b)) return null; const m = packetOf(b); return isFrame(b) || isChannels(b) || (m && [C.OP.NEW, C.OP.WRITE].includes(m.op)) ? null : 'a reply of the unit, no object'; },
    rewriteOnSend: (b, ctx) => { if (!C.isKurz(b) || (b[2] === dev(ctx) && (isChannels(b) || b[4] === C.HOST))) return null; const out = Uint8Array.from(b); out[2] = dev(ctx); if (!isChannels(b)) out[4] = C.HOST; return [out]; },
    awaitOnSend: (b) => {
      if (!C.isKurz(b) || isChannels(b)) return null;
      if (isFrame(b)) return b[3] === C.F.READY ? null : { answer: (raw) => isFrame(raw) && raw[3] === b[3] + 1, ok: () => true, timeout: 1500 };
      const m = packetOf(b); if (!m) return null;
      if (m.op === C.OP.NEW) return { answer: (raw) => { const x = packetOf(raw); return x?.op === C.OP.NEWED && x.id === m.id; }, ok: (raw) => packetOf(raw).size > 0, timeout: 2000 }; // 0: the memory is full
      if (m.op === C.OP.WRITE && !m.size) return { answer: (raw) => { const x = packetOf(raw); return x?.op === C.OP.WRITTEN && x.id === m.id; }, ok: (raw) => packetOf(raw).size > 0, timeout: 3000 };
      return { answer: (raw) => C.isKurz(raw) && (raw[3] === C.F.ACK || raw[3] === C.F.NAK) && raw[5] === m.seq, ok: (raw) => raw[3] === C.F.ACK, timeout: 1500 };
    },
    fullDump,
    afterFullDump: ({ results }) => { for (const r of results) { const all = piecesToObjects(r.messages ?? []); if (all.length) { r.messages = all.flatMap((o) => C.objectMessages(0, o.type, o.id, Array.from(o.data)).map((m) => Uint8Array.from(m))); r.count = r.messages.length; } } },
    requests: [{ label: 'Master and MIDI settings', bytes: (ctx) => C.askDump(dev(ctx), T.MASTER, MASTER_ID) }].filter(() => !OLD),
    objects: TYPES.map((t) => PAGES[t]()),
  };
}
