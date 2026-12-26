// The conversation of a Kurzweil K2000-family editor with its unit, shared by the K2000 (kurzweil-k2000.js) and the K2500, K2600
// and K2661 (kurzweil-k2500-def.js): objects by type and ID, read whole and changed in place. The units have no edit buffer: what
// is changed here is changed in their memory, by LOAD messages of the bytes that differ, or a WRITE of the whole object when its
// size changes. An object in ROM, or a sound from a file or the library, is changed only here until it is stored.

import { toast } from '../../core/ui/dom.js';
import { build, parse, isK2, MSG } from './kurzweil-k2000-protocol.js';
import { NAME, nameOf, setName, idOf, label, validId } from './kurzweil-k2500-model.js';

const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
const MASTER = 100;
export const MASTER_ID = 16;
export const same = (a, b) => { if (!a || !b || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
export const REFUSED = { 1: 'it is open in the unit\'s own editor. Press EXIT there.', 2: 'it arrived damaged.', 3: 'the unit has no such ID.', 4: 'the unit does not have it.', 5: 'its memory is full.' };

/** The banks of a type and the ID behind a slot: bank 0 starts at ID 1; types with 8-bit IDs have fewer in each bank. */
export const BANKS = range(0, 10);
export const slotId = (bank, i) => (bank ? bank * 100 + i : i + 1);
export const slotsIn = (type, bank) => { let n = 0; while (n < 100 && validId(type, slotId(bank, n))) n++; return bank ? n : Math.min(n, 99); };
export const slotOf = (id) => (id < 100 ? [0, id - 1] : [Math.floor(id / 100), id % 100]);

/**
 * UNIT: the unit's name; KINDS: {object key: {type, label, many}}; NAMES: {type: {ID: factory name}}; SIZE, readObject, objectForm: the
 * editor's data and the form the unit takes; init(key) -> () => data; PAR: {nameFor, learn?}; view: what the pages show ({layer,
 * level, range, was}), put back by fresh() when another object is read; select: the messages that select a program after a read or
 * a store, recall: those of Play (default: the same); onRead(api, key, d): after a read; complete(type, bytes): the form a unit takes
 * in a WRITE, where that is not the stored one; onStore(): after a store.
 */
export function k2Engine({ UNIT, KINDS, NAMES, SIZE, readObject, objectForm, init, PAR, view, typeText, fresh = () => { view.layer = 0; view.level = 0; view.range = 0; }, recall = null, onRead = async () => {}, complete = (_type, b) => b, onStore = () => {} }) {
  const keyOf = (type) => Object.keys(KINDS).find((k) => KINDS[k].type === type) ?? null, learn = PAR.learn ?? (() => {});
  // ------------------------------------------------------------------ messages
  const dev = (ctx) => (ctx?.deviceId ?? 0) & 127, chan = (ctx) => (ctx?.channel ?? 0) & 15;
  const own = (raw) => isK2(raw), read = (raw) => (own(raw) ? parse(Uint8Array.from(raw)) : null);
  const isWrite = (raw) => own(raw) && raw[4] === MSG.WRITE;
  const write = (type, id, d, ctx, name = nameOf(d)) => build.write(dev(ctx), type, id, 0, type === MASTER ? '' : name, complete(type, objectForm(type, d)));
  /** True when a WRITE leaves the unit with the very bytes the editor has, so that a LOAD can follow. */
  const asStored = (type, form) => complete(type, form).length === form.length;
  /** What a WRITE message holds: {key, type, id, name, data}, or null when it is none, or one no page shows. */
  function decode(raw) {
    const m = isWrite(raw) ? read(raw) : null, key = m && keyOf(m.type);
    if (!key || !m.checksumOk || (key === 'master' && m.id !== MASTER_ID)) return null;
    const d = readObject(m.type, complete(m.type, m.data));
    return d ? { key, type: m.type, id: m.id, name: m.objName, data: label(d, key === 'master' ? 'Master' : m.objName, m.id) } : null;
  }
  const choose = (id, ctx) => [[0xb0 | chan(ctx), 32, Math.floor(id / 100)], [0xc0 | chan(ctx), id % 100]];

  // ------------------------------------------------------------------ live: which object of the unit's memory each page holds
  const live = {};
  const setLive = (key, id, d, ram = true) => { const { type } = KINDS[key]; live[key] = { type, id, ram, d: Uint8Array.from(d), form: objectForm(type, d), sent: new Map() }; if (ram) learn(type, id, d); };
  /** True while the page still holds what was read from (or stored to) the unit, with every change since then sent. */
  const isLive = (key, d) => !!live[key]?.ram && same(live[key].d, d);
  /** The messages that bring the unit's object from what it holds to d; key: the parameter, whose messages waiting in the queue these replace. */
  function changes(key, d, ctx, pkey) {
    const L = live[key], form = objectForm(L.type, d), old = L.form, sent = L.sent.get(pkey) ?? new Set();
    L.sent.set(pkey, sent);
    L.d = Uint8Array.from(d); L.form = form; if (!old || old.length !== form.length) L.form = asStored(L.type, form) ? form : null; learn(L.type, L.id, d);
    if (!old || old.length !== form.length || sent.has('all')) { sent.add('all'); return [write(L.type, L.id, d, ctx)]; }
    form.forEach((v, i) => { if (v !== old[i]) sent.add(i); });
    const at = [...sent].sort((a, b) => a - b), out = [];
    for (let i = 0; i < at.length;) { let j = i; while (j + 1 < at.length && at[j + 1] - at[j] <= 8) j++; out.push(build.load(dev(ctx), L.type, L.id, at[i], form.subarray(at[i], at[j] + 1))); i = j + 1; }
    return out;
  }
  const sendParam = (key) => (p, v, d, ctx) => {
    const L = live[key];
    if (p.view || !L?.ram) return [];
    const before = Uint8Array.from(L.d), range = view.range;
    if (p.moves) view.range = view.was;
    p.set(before, v);
    view.range = range;
    return same(before, d) ? changes(key, d, ctx, p.key) : []; // anything else is another sound than the unit's
  };
  function sendName(key) {
    return (d, ctx) => {
      const L = live[key];
      if (!L?.ram) return null;
      const before = Uint8Array.from(L.d); before.set(d.subarray(0, 17), 0);
      if (!same(before, d)) return null;
      L.d = before;
      return [build.change(dev(ctx), L.type, L.id, 0, nameOf(d))];
    };
  }
  /** Change the shown object as a whole: into the editor and, while it is live, to the unit. */
  function apply(api, key, d) {
    const on = isLive(key, api.data);
    api.setData(d);
    if (on) api.send(changes(key, d, api.ctx, 'whole'), `${key}:whole`);
  }

  // ------------------------------------------------------------------ reading
  const waitFor = (size) => 2500 + Math.ceil(size / 2);
  const ask = (api, bytes, match, timeout) => api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => own(raw) && match(read(raw)), timeout }).then((r) => read(r.raw ?? r));
  async function readFrom(api, type, id) {
    const info = type === MASTER ? { size: 400, inRam: true } : await ask(api, build.dir(dev(api.ctx), type, id), (m) => m?.msg === MSG.INFO && m.type === type && m.id === id, 2500);
    if (!info.size) throw new Error(`The ${UNIT} has no ${typeText(type)} ${id}.`);
    const m = await ask(api, build.read(dev(api.ctx), type, id), (x) => (x?.msg === MSG.WRITE || x?.msg === MSG.DNAK) && x.type === type && x.id === id, waitFor(info.size + 1000));
    if (m.msg === MSG.DNAK) throw new Error(`${typeText(type)} ${id} was not sent: ${REFUSED[m.code] ?? m.reason}`);
    if (!m.checksumOk) throw new Error('The reply arrived damaged. Try again.');
    const d = readObject(type, m.data);
    if (!d) throw new Error(`${typeText(type)} ${id} is not laid out as this editor knows it.`);
    return { d: label(d, type === MASTER ? 'Master' : m.objName, id), ram: info.inRam };
  }
  async function fetchId(api, key, id) {
    const { type } = KINDS[key], { d, ram } = await readFrom(api, type, id);
    await onRead(api, key, d);
    fresh(key, d);
    setLive(key, id, d, ram);
    if (!ram) learn(type, id, d);
    if (key === 'program') api.send(choose(id, api.ctx));
    api.g.emit?.('badge', key);
    return d;
  }
  const names = async (api, key, bank, onName) => {
    const { type } = KINDS[key], got = new Map();
    const r = await api.g.client.request(build.dirBank(dev(api.ctx), type, bank, false), { collect: (_m, raw) => read(raw)?.msg === MSG.INFO, match: (_m, raw) => { const m = read(raw); return m?.msg === MSG.ENDOFBANK && m.type === type; }, quiet: 3000, resolveOnQuiet: true, timeout: 4000 });
    for (const x of r.messages || []) { const m = read(x.raw ?? x); if (m.type === type) got.set(slotOf(m.id)[1], m.objName); }
    for (let i = 0; i < slotsIn(type, bank); i++) onName(i, got.get(i) ?? '(empty)');
  };
  const slots = (key) => {
    const { type, label: word, many } = KINDS[key];
    return {
      label: many, banks: BANKS.map((b) => { const n = slotsIn(type, b); return [b, `${slotId(b, 0)}-${slotId(b, n - 1)}`]; }), count: (bank) => slotsIn(type, bank), slotLabel: (bank, i) => String(slotId(bank, i)), name: nameOf,
      scanBank: (api, bank, onName) => names(api, key, bank, onName),
      fetch: (api, bank, i) => fetchId(api, key, slotId(bank, i)),
      ...(key === 'program' ? { recall: (bank, i, ctx) => (recall ?? choose)(slotId(bank, i), ctx) } : {}),
      store: (bank, i, ctx, d) => { const id = slotId(bank, i), out = write(type, id, d, ctx); setLive(key, id, d); if (!asStored(type, live[key].form)) live[key].form = null; onStore(); return [out, ...(key === 'program' ? choose(id, ctx) : [])]; },
      storeQuestion: (bank, i, ctx) => { const id = slotId(bank, i), n = PAR.nameFor(type, id, ctx); return `Store as ${word} ${id}? ${n && n !== '(empty)' ? `This replaces "${n}"${NAMES[type]?.[id] !== undefined ? '; deleting it on the unit brings the factory\'s own back' : ''}.` : 'The place is free.'} From then on, changes here are changes there.`; },
      note: `Edit reads the ${word.toLowerCase()}${key === 'program' ? ' and selects it' : ''}. One in RAM is changed as you edit; one in ROM only here, until you store it.`,
    };
  };
  const receive = (key) => (raw) => {
    const m = own(raw) && raw[4] === MSG.DNAK ? read(raw) : null, L = live[key];
    if (!m || !L || m.type !== L.type || m.id !== L.id) return null;
    L.form = null; // what the unit holds is not known any more: the next change sends it all
    toast(`${typeText(m.type)} ${m.id} was not changed: ${REFUSED[m.code] ?? m.reason}`, 'warn', 8000);
    return null;
  };
  const badge = (key) => (g) => {
    const d = g.objectData?.[key], L = live[key];
    if (!d) return null;
    if (isLive(key, d)) return { text: L.type === MASTER ? 'Live' : `Live: ${L.id}`, kind: 'live', title: 'Changes go to the unit\'s memory as you make them' };
    return { text: 'Only here', kind: 'warn', title: L && !L.ram && same(L.d, d) ? 'This one is in ROM: store it to an ID to hear changes' : 'Store it to an ID to hear it' };
  };
  const common = (key) => {
    const { type } = KINDS[key], one = type === MASTER;
    return {
      key, label: KINDS[key].label, size: SIZE[type], init: init(key), cols: 3, sendParam: sendParam(key), receive: receive(key), badge: badge(key),
      warning: () => (live[key]?.ram ? null : 'What is here is not in the unit\'s memory yet: Edit one of its own, or store this one, and changes are heard as you make them.'),
      match: (raw) => decode(raw)?.key === key, decode: (raw) => decode(raw).data,
      toSyx: (d, ctx) => write(type, one ? MASTER_ID : idOf(d) || 200, d, ctx),
      fromSyx: (msgs) => { for (const m of msgs) { const x = decode(m); if (x?.key === key) return x.data; } return null; },
      ...(one ? {} : { name: nameOf, setName, nameField: { ...NAME, get: nameOf, set: setName, send: sendName(key) }, slots: slots(key) }),
    };
  };
  const initAction = (key) => ({ label: 'Init', title: `A new ${KINDS[key].label.toLowerCase()} as the unit starts one, into the editor`, run: async (api) => { fresh(key); api.setData(init(key)()); } });
  const envelope = (name, bipolar) => (ps) => {
    const by = (t) => ps.find((p) => p.group === name && p.label === t)?.key;
    return by('Att1 Time') ? { ...(bipolar ? { bipolar: true } : {}), start: 0, times: ['Att1', 'Att2', 'Att3', 'Dec1', 'Rel1', 'Rel2', 'Rel3'].map((t) => by(`${t} Time`)), levels: [...['Att1', 'Att2', 'Att3', 'Dec1', 'Rel1', 'Rel2'].map((t) => by(`${t} Level`)), by('Rel3 Level') ?? 0], sustain: 3 } : false;
  };

  // ------------------------------------------------------------------ dumps and the Branch Library
  const bankStep = (type, many, bank) => ({
    label: `${many} ${slotId(bank, 0)}-${slotId(bank, slotsIn(type, bank) - 1)}`, entry: `${many} ${slotId(bank, 0)}-${slotId(bank, slotsIn(type, bank) - 1)}`, bytes: (ctx) => build.readBank(dev(ctx), type, bank, undefined, true), silentOk: true,
    accept: (raw) => isWrite(raw) && read(raw).type === type, end: (raw) => { const m = read(raw); return m?.msg === MSG.ENDOFBANK && m.type === type; }, expect: () => false, timeout: 8000, seconds: type === 132 && bank > 1 ? 4 : 0.3,
  });
  const master = { label: 'Master and MIDI settings', bytes: (ctx) => build.read(dev(ctx), MASTER, MASTER_ID), accept: (raw) => isWrite(raw) && read(raw).type === MASTER, expect: 1, timeout: 5000, seconds: 0.5, separate: false };
  /** What the definition of each unit has in common. */
  const fields = {
    sysex: { manufacturer: [0x07], deviceIdDefault: 0 },
    isOwn: own,
    isRequest: (raw) => own(raw) && [MSG.DUMP, MSG.DIR, MSG.READ, MSG.READBANK, MSG.DIRBANK, MSG.MEMQUERY].includes(raw[4]),
    describe: (raw) => {
      const m = read(raw);
      if (!m) return null;
      const what = m.type !== undefined ? `${typeText(m.type)}${m.id !== undefined ? ` ${m.id}` : m.bank !== undefined ? 's' : ''}` : '';
      return { [MSG.WRITE]: `${UNIT} ${what} "${m.objName}"${m.checksumOk ? '' : ', damaged'}`, [MSG.LOAD]: `${UNIT} ${what}: ${m.size} bytes from ${m.offs}`, [MSG.DACK]: `${UNIT}: ${what} taken`, [MSG.DNAK]: `${UNIT}: ${what} refused (${REFUSED[m.code] ?? m.code})`, [MSG.INFO]: `${UNIT} ${what} "${m.objName}", ${m.size} bytes${m.inRam ? ', in RAM' : ''}`,
        [MSG.DIR]: `${UNIT} question about ${what}`, [MSG.READ]: `${UNIT} request for ${what}`, [MSG.DUMP]: `${UNIT} request for ${what}`, [MSG.READBANK]: `${UNIT} request for ${what} of bank ${m.bank}`, [MSG.DIRBANK]: `${UNIT} request for the list of ${what} in bank ${m.bank}`, [MSG.ENDOFBANK]: `${UNIT}: end of bank ${m.bank}`, [MSG.CHANGE]: `${UNIT} new name for ${what}: "${m.objName}"`, [MSG.DEL]: `${UNIT} deletes ${what}` }[m.msg] ?? `${UNIT} ${m.name}`;
    },
    sendQuestion: (msgs) => {
      const all = [...new Set(msgs.map((m) => (isWrite(m) ? read(m) : null)).filter(Boolean).map((m) => (m.type === MASTER ? 'the Master settings' : `${typeText(m.type)} ${m.id}`)))];
      return all.length ? { title: 'Overwrite the unit\'s memory', text: `This replaces ${all.length > 6 ? `${all.slice(0, 5).join(', ')} and ${all.length - 5} more` : all.join(', ')} in the ${UNIT}.`, ok: 'Replace' } : null;
    },
    skipOnSend: (b) => (own(b) && !isWrite(b) ? 'a reply of the unit, no object' : null),
    rewriteOnSend: (b, ctx) => {
      if (!isWrite(b)) return null;
      const m = read(b), whole = m.checksumOk ? complete(m.type, m.data) : m.data;
      if (whole.length !== m.data.length) return [Uint8Array.from(build.write(dev(ctx), m.type, m.id, 0, m.objName, whole))];
      return b[2] !== dev(ctx) ? [Uint8Array.from([...b.slice(0, 2), dev(ctx), ...b.slice(3)])] : null;
    },
    awaitOnSend: (b) => { if (!isWrite(b)) return null; const m = read(b); return { answer: (raw) => { const r = read(raw); return !!r && (r.msg === MSG.DACK || r.msg === MSG.DNAK) && r.type === m.type; }, ok: (raw) => raw[4] === MSG.DACK, timeout: waitFor(b.length) }; },
  };
  return { keyOf, dev, chan, own, read, isWrite, write, decode, choose, live, setLive, isLive, changes, sendParam, sendName, apply, waitFor, ask, readFrom, fetchId, names, slots, receive, badge, common, initAction, envelope, bankStep, master, fields };
}
