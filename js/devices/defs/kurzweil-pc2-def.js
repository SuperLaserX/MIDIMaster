// The Kurzweil PC2 and PC1X: one definition for both, from what each unit's own operating system says (kurzweil-pc2-data.js,
// written by tools/kurzweil/build_pc2.mjs). See docs/devices/kurzweil-pc2.md.
//
// SysEx: F0 07 <device ID> 78 <message> ... F7, the K2000's messages (devices/kurzweil-k2000-protocol.js). As on the K2500 there is no
// edit buffer: what is changed here is changed in the unit's memory, by LOAD messages of the bytes that differ, or a WRITE of the whole
// object when its size changes. An object in ROM, or a sound from a file or the library, is changed only here until it is stored.

import { toast } from '../../core/ui/dom.js';
import { build, parse, isK2, MSG } from './kurzweil-k2000-protocol.js';
import { HEAD, T, P, S, F, PANEL, SIZE, NAME, hexBytes, nameOf, setName, idOf, label, readObject, objectForm, layersOf, layerAt, zoneAt, isKb3, put16, slotId, slotOf, number3 } from './kurzweil-pc2-model.js';
import { pc2Params, view } from './kurzweil-pc2-params.js';
import { pc2Translator } from './kurzweil-pc2-translate.js';

const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
const MASTER_ID = 16, BANKS = range(0, 8), COUNT = 128, FIRST_USER = slotId(1, 0), FIRST_MAP = 20;
const same = (a, b) => { if (!a || !b || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
const REFUSED = { 1: 'it is open on one of the unit\'s own edit pages. Leave them there.', 2: 'it arrived damaged.', 3: 'the unit has no such number.', 4: 'the unit does not have it.', 5: 'its memory is full.' };

export function pc2Definition(u) {
  const OWN = {}; // the names of objects of the unit's own that pages offer as choices: {type: Map(ID -> name)}
  const { name: UNIT, data: D } = u, PAR = pc2Params(D, { ...u, own: OWN }), { START } = D;
  const KINDS = {
    program: { type: T.PROGRAM, label: 'Program', many: 'Programs' }, setup: { type: T.SETUP, label: 'Setup', many: 'Setups' },
    storedfx: { type: T.STOREDFX, label: 'Stored FX', many: 'Stored FX', perBank: true }, category: { type: T.CATEGORY, label: 'Category Buttons', many: 'Category Buttons', perBank: true },
    velocity: { type: T.VELOCITY, label: 'Velocity Map', many: 'Velocity Maps', map: 'velocity' }, pressure: { type: T.PRESSURE, label: 'Pressure Map', many: 'Pressure Maps', map: 'pressure' },
    master: { type: T.MASTER, label: 'Global and MIDI', many: 'Global and MIDI' },
  };
  /** Kept, sent and chosen, with no page: what the unit can hold of its own but not make. */
  const RAW = { [T.KEYMAP]: ['Keymap', 'Keymaps'], [T.PANTABLE]: ['Pan Table', 'Pan Tables'], [T.EXCLUSIVE]: ['Exclusive Keys', 'Exclusive Keys'], [T.REMAP]: ['Drum Remap', 'Drum Remaps'] };
  const FACTORY = { [T.PROGRAM]: u.names.PROGRAMS, [T.SETUP]: u.names.SETUPS, [T.KEYMAP]: u.names.KEYMAPS, [T.VELOCITY]: D.VELOCITY_MAPS, [T.PRESSURE]: D.PRESSURE_MAPS };
  const keyOf = (type) => Object.keys(KINDS).find((k) => KINDS[k].type === type) ?? null;
  const typeText = (type) => KINDS[keyOf(type)]?.label ?? RAW[type]?.[0] ?? `Object type ${type}`;
  const bankName = (b) => `${b} ${u.banks[b]}`;
  /** The unit's own number of an object: "1:005", or its bank. */
  const idText = (type, id) => (type === T.PROGRAM || type === T.SETUP ? number3(id) : type === T.STOREDFX || type === T.CATEGORY ? `of bank ${id - 1}` : String(id));

  // ------------------------------------------------------------------ what a new one starts as
  const word = (b, a, v) => { b[a] = v >> 8 & 255; b[a + 1] = v & 255; };
  /** Effects at their own standard values, with nothing sent to them. */
  function noEffects(b, a) {
    const A = D.FXA[1], B = D.FXB[1];
    word(b, a + 2, A[1]); word(b, a + 4, 1); b.fill(0, a + 6, a + 8); word(b, a + 8, 1); b.fill(0, a + 10, a + 32);
    [...A[2].slice(0, 4), ...B[2].slice(0, 4)].forEach((p, i) => { b[a + 16 + i] = p ? p[2] : 0; });
    return b;
  }
  function newProgram() {
    const head = hexBytes(START.head), layer = hexBytes(START.layer), b = new Uint8Array(P.HEAD + P.LAYER + 2);
    head[2] = 1; head[3] = 0; noEffects(head, P.FX);
    layer[4] = 0; layer[5] = 127; word(layer, 0xa4, 1); word(layer, 0xa0, 0); layer[9] &= ~32;
    b.set(head, 0); b.set(layer, P.HEAD);
    return b;
  }
  function newSetup() {
    const zone = hexBytes(START.zone), tail = hexBytes(START.tail), b = new Uint8Array(S.SIZE);
    for (const z of range(0, S.ZONES)) { const c = Uint8Array.from(zone); c[0] = z ? 2 : 1; c[1] = z + 1; c[9] = c[10] = 0; c[0xf] = 0; c[0x10] = 127; b.set(c, z * S.ZONE); }
    b.set(tail.subarray(0, S.SIZE - S.COMMON), S.COMMON);
    return noEffects(b, S.FX);
  }
  const LINEAR = Uint8Array.from(range(1, 8), (i) => i * 16 - 1);
  const NEW = { [T.PROGRAM]: newProgram(), [T.SETUP]: newSetup(), [T.STOREDFX]: new Uint8Array(F.ENTRY * F.ENTRIES).fill(255), [T.CATEGORY]: new Uint8Array(16), [T.MASTER]: hexBytes(D.MASTER), [T.VELOCITY]: LINEAR, [T.PRESSURE]: LINEAR };
  /** What the unit itself calls the objects it keeps for a bank. */
  const keptName = (type, b) => (type === T.CATEGORY ? 'Variation prefs' : bankName(b).slice(0, 16));
  const init = (key) => () => { const { type, perBank } = KINDS[key]; return label(readObject(type, NEW[type]), type === T.MASTER ? 'Global and MIDI' : perBank ? keptName(type, 1) : `New ${KINDS[key].label}`.slice(0, 16), perBank ? 2 : 0); };

  // ------------------------------------------------------------------ messages
  const dev = (ctx) => (ctx?.deviceId ?? 0) & 127, chan = (ctx) => (ctx?.channel ?? 0) & 15;
  const own = (raw) => isK2(raw), read = (raw) => (own(raw) ? parse(Uint8Array.from(raw)) : null), isWrite = (raw) => own(raw) && raw[4] === MSG.WRITE;
  // F0 07 dev 31 <model> <1 ask, 2 set> 07 <no> 00 <no> <value, two bytes> F7: the three settings the PC2 keeps outside its objects
  const PANEL_NAMES = u.pc1x ? {} : { 1: ['Local Control', ['Off', 'On']], 5: ['Clock', ['Internal', 'External']], 12: ['Xmit Buttons', ['Off', 'On']] }, PANEL_NOS = Object.keys(PANEL_NAMES).map(Number);
  const panelMsg = (no, v, ctx) => [0xf0, 7, dev(ctx), 0x31, 0x1a, v === null ? 1 : 2, 7, no, 0, no, 0, v ?? 0, 0xf7];
  const isPanel = (raw) => raw?.length === 13 && raw[0] === 0xf0 && raw[1] === 7 && raw[3] === 0x31 && raw[5] === 2 && raw[6] === 7 && !!PANEL_NAMES[raw[7]] && raw[10] === 0 && raw[11] < 2;
  const panelText = (raw) => `${PANEL_NAMES[raw[7]][0]}: ${PANEL_NAMES[raw[7]][1][raw[11]]}`;
  const learnPanel = (d, raw) => { d[PANEL.AT + PANEL[raw[7]]] = raw[11] + 1; return d; };
  /** The panel messages a Global and MIDI object holds. */
  const panelOf = (d, ctx) => PANEL_NOS.filter((no) => d[PANEL.AT + PANEL[no]]).map((no) => panelMsg(no, d[PANEL.AT + PANEL[no]] - 1, ctx));
  const write = (type, id, d, ctx, name = nameOf(d)) => build.write(dev(ctx), type, id, 0, type === T.MASTER ? '' : name, objectForm(type, d));
  /** What a WRITE message holds: {key, type, id, name, data}, or null when it is none, or one no page shows. */
  function decode(raw) {
    const m = isWrite(raw) ? read(raw) : null, key = m && keyOf(m.type);
    if (!key || !m.checksumOk || (key === 'master' && m.id !== MASTER_ID)) return null;
    const d = readObject(m.type, m.data), name = key === 'master' ? KINDS.master.label : m.objName;
    return d ? { key, type: m.type, id: m.id, name, data: label(d, name, m.id) } : null;
  }
  let kb3Channel = null; // the one channel that plays KB3 programs, once the Master was read
  const choose = (id, ctx, c = chan(ctx)) => { const [bank, i] = slotOf(id); return [[0xb0 | c, 0, 0], [0xb0 | c, 32, bank], [0xc0 | c, i]]; };
  const chooseProgram = (id, ctx) => choose(id, ctx, !u.pc1x && [4, 5].includes(slotOf(id)[0]) && kb3Channel !== null ? kb3Channel : undefined);

  // ------------------------------------------------------------------ live: which object of the unit's memory each page holds
  const live = {};
  const learn = (key, d) => { if (key === 'master') kb3Channel = (d[HEAD + 0x2e] || 1) - 1 & 15; };
  const setLive = (key, id, d, ram = true) => { const { type } = KINDS[key]; live[key] = { type, id, ram, d: Uint8Array.from(d), form: objectForm(type, d), sent: new Map() }; learn(key, d); };
  /** True while the page still holds what was read from (or stored to) the unit, with every change since then sent. */
  const isLive = (key, d) => !!live[key]?.ram && same(live[key].d, d);
  /** The messages that bring the unit's object from what it holds to d; pkey: the parameter, whose messages waiting in the queue these replace. */
  function changes(key, d, ctx, pkey) {
    const L = live[key], form = objectForm(L.type, d), old = L.form, sent = L.sent.get(pkey) ?? new Set();
    L.sent.set(pkey, sent);
    L.d = Uint8Array.from(d); L.form = form; learn(key, d);
    if (!old || old.length !== form.length || sent.has('all')) { sent.add('all'); return [write(L.type, L.id, d, ctx)]; }
    form.forEach((v, i) => { if (v !== old[i]) sent.add(i); });
    const at = [...sent].sort((a, b) => a - b), out = [];
    for (let i = 0; i < at.length;) { let j = i; while (j + 1 < at.length && at[j + 1] - at[j] <= 8) j++; out.push(build.load(dev(ctx), L.type, L.id, at[i], form.subarray(at[i], at[j] + 1))); i = j + 1; }
    return out;
  }
  const sendParam = (key) => (p, v, d, ctx) => {
    const L = live[key];
    if (p.view || !L?.ram) return [];
    const before = Uint8Array.from(L.d);
    p.set(before, v);
    if (p.panel && same(before, d)) { L.d = before; return v ? [panelMsg(p.panel, v - 1, ctx)] : []; }
    return same(before, d) ? changes(key, d, ctx, p.key) : []; // anything else is another sound than the unit's
  };
  const sendName = (key) => (d, ctx) => {
    const L = live[key];
    if (!L?.ram) return null;
    const before = Uint8Array.from(L.d); before.set(d.subarray(0, 17), 0);
    if (!same(before, d)) return null;
    L.d = before;
    return [build.change(dev(ctx), L.type, L.id, 0, nameOf(d))];
  };
  /** Change the shown object as a whole: into the editor and, while it is live, to the unit. */
  function apply(api, key, d) {
    const on = isLive(key, api.data);
    api.setData(d);
    if (on) api.send(changes(key, d, api.ctx, 'whole'), `${key}:whole`);
  }

  // ------------------------------------------------------------------ reading. The unit sends 128 bytes, then rests 123 ms
  const waitFor = (size) => 3000 + size * 3;
  const ask = (api, bytes, match, timeout) => api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => own(raw) && match(read(raw)), timeout }).then((r) => read(r.raw ?? r));
  async function readFrom(api, type, id) {
    const info = type === T.MASTER ? { size: 476, inRam: true } : await ask(api, build.dir(dev(api.ctx), type, id), (m) => m?.msg === MSG.INFO && m.type === type && m.id === id, 2500);
    const what = `${typeText(type)} ${idText(type, id)}`;
    if (!info.size) throw new Error(`The ${UNIT} has no ${what}.`);
    const m = await ask(api, build.read(dev(api.ctx), type, id), (x) => (x?.msg === MSG.WRITE || x?.msg === MSG.DNAK) && x.type === type && x.id === id, waitFor(info.size + 1000));
    if (m.msg === MSG.DNAK) throw new Error(`${what} was not sent: ${REFUSED[m.code] ?? m.reason}`);
    if (!m.checksumOk) throw new Error('The reply arrived damaged. Try again.');
    const d = readObject(type, m.data);
    if (!d) throw new Error(`${what} is not laid out as this editor knows it.`);
    return { d: label(d, type === T.MASTER ? KINDS.master.label : m.objName, id), ram: info.inRam };
  }
  /** Learns the names of the unit's own objects of these types, for the lists that choose one. */
  async function learnNames(api, types) {
    for (const type of types) {
      try {
        const r = await api.g.client.request(build.dirBank(dev(api.ctx), type, 127, true), { collect: (_m, raw) => read(raw)?.msg === MSG.INFO, match: (_m, raw) => { const m = read(raw); return m?.msg === MSG.ENDOFBANK && m.type === type; }, quiet: 1500, resolveOnQuiet: true, timeout: 2500 });
        OWN[type] = new Map((r.messages || []).map((x) => read(x.raw ?? x)).filter((m) => m.type === type && m.size).map((m) => [m.id, m.objName]));
      } catch (err) { if (err?.cancelled) throw err; /* the lists keep what they had */ }
    }
  }
  async function readMaster(api) {
    const { d } = await readFrom(api, T.MASTER, MASTER_ID);
    for (const no of PANEL_NOS) { try { const r = await api.g.client.request(Uint8Array.from(panelMsg(no, null, api.ctx)), { match: (_m, raw) => isPanel(raw) && raw[7] === no, timeout: 1500 }); learnPanel(d, r.raw ?? r); } catch (err) { if (err?.cancelled) throw err; /* shown as not read */ } }
    return d;
  }
  async function fetchId(api, key, id) {
    const { type } = KINDS[key], { d, ram } = await readFrom(api, type, id);
    view.layer = 0;
    setLive(key, id, d, ram);
    if (key === 'program') {
      await learnNames(api, [T.KEYMAP, T.PANTABLE, T.EXCLUSIVE]);
      if (!u.pc1x && isKb3(d) && kb3Channel === null) { try { learn('master', (await readFrom(api, T.MASTER, MASTER_ID)).d); } catch (err) { if (err?.cancelled) throw err; /* chosen on the channel set here */ } }
      api.send(chooseProgram(id, api.ctx));
    }
    api.g.emit?.('badge', key);
    return d;
  }
  async function scan(api, key, bank, onName) {
    const { type } = KINDS[key], got = new Map();
    const r = await api.g.client.request(build.dirBank(dev(api.ctx), type, bank, false), { collect: (_m, raw) => read(raw)?.msg === MSG.INFO, match: (_m, raw) => { const m = read(raw); return m?.msg === MSG.ENDOFBANK && m.type === type; }, quiet: 3000, resolveOnQuiet: true, timeout: 4000 });
    for (const x of r.messages || []) { const m = read(x.raw ?? x); if (m.type === type) got.set(slotOf(m.id)[1], m.objName); }
    for (let i = 0; i < COUNT; i++) onName(i, got.get(i) ?? '(empty)');
  }
  const FROM_THEN = 'From then on, changes here are changes there.';
  const slots = (key) => {
    const { type, label: one, many, perBank, map } = KINDS[key];
    if (map) return {
      label: many, banks: [[0, 'All']], count: 255, slotLabel: (_b, i) => String(i + 1), name: nameOf,
      scanBank: async (api, _b, onName) => {
        const got = new Map(), r = await api.g.client.request(build.dirBank(dev(api.ctx), type, 127, false), { collect: (_m, raw) => read(raw)?.msg === MSG.INFO, match: (_m, raw) => { const m = read(raw); return m?.msg === MSG.ENDOFBANK && m.type === type; }, quiet: 3000, resolveOnQuiet: true, timeout: 4000 });
        for (const x of r.messages || []) { const m = read(x.raw ?? x); if (m.type === type) got.set(m.id, m.objName); }
        OWN[type] = new Map([...got].filter(([i, n]) => FACTORY[type][i] !== n));
        for (let i = 0; i < 255; i++) onName(i, got.get(i + 1) ?? '(empty)');
      },
      fetch: (api, _b, i) => fetchId(api, key, i + 1),
      store: (_b, i, ctx, d) => { setLive(key, i + 1, d); (OWN[type] ??= new Map()).set(i + 1, nameOf(d)); return [write(type, i + 1, d, ctx)]; },
      storeQuestion: (_b, i, ctx) => { const n = ctx?.names?.[key]?.get?.(`0:${i}`) ?? FACTORY[type][i + 1]; return `Store as ${one} ${i + 1}? ${n && n !== '(empty)' ? `This replaces "${n}"${FACTORY[type][i + 1] ? ', one of the factory\'s' : ''}.` : 'Select it on the Global and MIDI page.'} ${FROM_THEN}`; },
      note: 'Select a map on the Global and MIDI page. The unit\'s panel cannot edit maps.',
    };
    if (perBank) return {
      label: many, banks: [[0, 'All']], count: 8, slotLabel: (_b, i) => String(i), name: (d) => u.banks[Math.max(0, idOf(d) - 1)] ?? '',
      scanBank: async (_api, _b, onName) => { BANKS.forEach((b) => onName(b, u.banks[b])); },
      fetch: async (api, _b, i) => {
        const info = await ask(api, build.dir(dev(api.ctx), type, i + 1), (m) => m?.msg === MSG.INFO && m.type === type && m.id === i + 1, 2500);
        if (info.size) return fetchId(api, key, i + 1);
        delete live[key]; toast(`The unit keeps none for bank ${bankName(i)} yet. Store this empty one to begin.`, 'info', 7000);
        return label(init(key)(), keptName(type, i), i + 1);
      },
      store: (_b, i, ctx, d) => { const x = label(Uint8Array.from(d), keptName(type, i), i + 1); setLive(key, i + 1, x); return [write(type, i + 1, x, ctx)]; },
      storeQuestion: (_b, i) => `Store as the ${many} of bank ${bankName(i)}? This replaces what the unit keeps there. ${FROM_THEN}`,
      note: 'One for each program bank.',
    };
    return {
      label: many, banks: BANKS.map((b) => [b, bankName(b)]), count: COUNT, slotLabel: (_b, i) => String(i).padStart(3, '0'), name: nameOf,
      scanBank: (api, bank, onName) => scan(api, key, bank, onName),
      fetch: (api, bank, i) => fetchId(api, key, slotId(bank, i)),
      ...(key === 'program' ? { recall: (bank, i, ctx) => chooseProgram(slotId(bank, i), ctx) } : {}),
      store: (bank, i, ctx, d) => { const id = slotId(bank, i), out = write(type, id, d, ctx); setLive(key, id, d); return [out, ...(key === 'program' ? chooseProgram(id, ctx) : [])]; },
      storeQuestion: (bank, i, ctx) => { const id = slotId(bank, i), n = PAR.nameFor(key, id, ctx), rom = (key === 'program' ? u.names.PROGRAMS : u.names.SETUPS)[id] !== undefined; return `Store as ${one} ${number3(id)}? ${n ? `This replaces "${n}"${rom ? '; deleting it on the unit brings the factory\'s own back' : ''}.` : 'The place is free.'} ${FROM_THEN}`; },
      note: key === 'program' ? 'Edit reads the program and selects it. One in the unit\'s memory is changed as you edit; a factory one only here, until you store it.' : 'Edit reads the setup. One in the unit\'s memory is changed as you edit, a factory one only here, until you store it.',
    };
  };
  const receive = (key) => (raw) => {
    const m = own(raw) && raw[4] === MSG.DNAK ? read(raw) : null, L = live[key];
    if (!m || !L || m.type !== L.type || m.id !== L.id) return null;
    L.form = null; // what the unit holds is not known any more: the next change sends it all
    toast(`${typeText(m.type)} ${idText(m.type, m.id)} was not changed: ${REFUSED[m.code] ?? m.reason}`, 'warn', 8000);
    return null;
  };
  const badge = (key) => (g) => {
    const d = g.objectData?.[key], L = live[key];
    if (!d) return null;
    if (isLive(key, d)) return { text: L.type === T.MASTER ? 'Live' : KINDS[key].perBank ? `Live: bank ${L.id - 1}` : `Live: ${idText(L.type, L.id)}`, kind: 'live', title: 'Changes go to the unit\'s memory as you make them' };
    return { text: 'Only here', kind: 'warn', title: L && !L.ram && same(L.d, d) ? 'This one is the factory\'s: store it to change it on the unit' : 'Store it on the unit to hear it' };
  };
  const common = (key) => {
    const { type, perBank, map } = KINDS[key], one = type === T.MASTER;
    return {
      key, label: KINDS[key].label, size: SIZE[type], init: init(key), cols: 3, sendParam: sendParam(key), receive: receive(key), badge: badge(key),
      warning: () => (live[key]?.ram ? null : 'What is here is not in the unit\'s memory yet: Edit one of its own, or store this one, and it changes there as you edit.'),
      match: (raw) => decode(raw)?.key === key, decode: (raw) => decode(raw).data,
      toSyx: (d, ctx) => (one ? (panelOf(d, ctx).length ? [write(type, MASTER_ID, d, ctx), ...panelOf(d, ctx)] : write(type, MASTER_ID, d, ctx)) : write(type, idOf(d) || (perBank ? 2 : map ? FIRST_MAP : FIRST_USER), d, ctx)),
      fromSyx: (msgs) => { for (const m of msgs) { const x = decode(m); if (x?.key === key) { if (one) for (const p of msgs) if (isPanel(p)) learnPanel(x.data, p); return x.data; } } return null; },
      ...(one ? {} : { slots: slots(key) }), ...(one || perBank || map ? { mainlib: false } : {}), ...(one || perBank ? {} : { name: nameOf, setName, nameField: { ...NAME, get: nameOf, set: setName, send: sendName(key) } }),
    };
  };
  const initAction = (key) => ({ label: 'Init', title: `A new ${KINDS[key].label.toLowerCase()} into the editor`, run: async (api) => { view.layer = 0; api.setData(init(key)()); } });

  // ------------------------------------------------------------------ programs: layers. Setups: choosing one
  const shownLayer = (d) => Math.min(view.layer, layersOf(d) - 1);
  /** The layers over the keyboard (../generic/keyranges.js): one layer is shown at a time. */
  const layerZones = {
    low: '82.0', high: '82.1', vel: ['82.2', '82.3'], show: 'layer@layer', count: (d) => (isKb3(d) ? 0 : layersOf(d)), name: (n) => `Layer ${n + 1}`,
    at: (n, fn) => { const was = view.layer; view.layer = n; try { return fn(); } finally { view.layer = was; } },
  };
  const layerActions = [
    { label: 'Add layer', title: 'A copy of the layer shown, at the end', run: async (api) => {
      const d = Uint8Array.from(api.data), n = layersOf(d), l = shownLayer(d);
      if (isKb3(d)) { toast('A KB3 program has no layers to add.', 'warn'); return; }
      if (n >= P.LAYERS) { toast(`A program has ${P.LAYERS} layers at most.`, 'warn'); return; }
      d.copyWithin(layerAt(n), layerAt(l), layerAt(l + 1)); d[HEAD + 2] = n + 1; view.layer = n; apply(api, 'program', d);
    } },
    { label: 'Delete layer', title: 'Takes the layer shown out of the program', run: async (api) => {
      const d = Uint8Array.from(api.data), n = layersOf(d), l = shownLayer(d);
      if (n < 2) { toast('A program keeps at least one layer.', 'warn'); return; }
      if (!(await api.confirm('Delete layer', `Take layer ${l + 1} of ${n} out of the program?`, 'Delete', true))) return;
      d.copyWithin(layerAt(l), layerAt(l + 1), layerAt(n)); d.fill(0, layerAt(n - 1), layerAt(n)); d[HEAD + 2] = n - 1; view.layer = Math.max(0, Math.min(l, n - 2)); apply(api, 'program', d);
    } },
  ];
  const chooseSetup = { label: 'Choose on the unit', title: 'The unit plays a changed setup only after it is selected again', run: async (api) => {
    const L = live.setup;
    if (!L || !same(L.d, api.data)) { toast('Store it on the unit first.', 'warn'); return; }
    const { d } = await readFrom(api, T.MASTER, MASTER_ID), c = d[HEAD + 0x5e];
    if (!c) { toast('Set Setup Chg Chan first (Global and MIDI, MIDI).', 'warn', 8000); return; }
    api.send(choose(L.id, api.ctx, c - 1));
    toast(`Setup ${number3(L.id)} selected, if the unit is in Setup mode.`, 'info');
  } };
  const envelope = (name, bipolar) => (ps) => {
    const by = (t) => ps.find((p) => p.group === name && p.label === t)?.key;
    return by('Att1 Time') ? { ...(bipolar ? { bipolar: true } : {}), start: 0, times: ['Att1', 'Att2', 'Att3', 'Dec1', 'Rel1', 'Rel2', 'Rel3'].map((t) => by(`${t} Time`)), levels: [...['Att1', 'Att2', 'Att3', 'Dec1', 'Rel1', 'Rel2'].map((t) => by(`${t} Level`)), by('Rel3 Level') ?? 0], sustain: 3 } : false;
  };
  const TR = pc2Translator({ D, names: u.names, unit: u.id, init: init('program'), initSetup: init('setup') });

  // ------------------------------------------------------------------ dumps
  const isEnd = (type) => (raw) => { const m = read(raw); return m?.msg === MSG.ENDOFBANK && m.type === type; };
  /** What the unit keeps itself of a bank; factory objects never touched are not sent. bank 127: all of a type. */
  const bankStep = (type, text, bank, seconds) => ({ label: text, entry: text, bytes: (ctx) => build.readBank(dev(ctx), type, bank, undefined, true), silentOk: true, accept: (raw) => isWrite(raw) && read(raw).type === type, end: isEnd(type), expect: () => false, timeout: 8000, seconds });
  const fullDump = [
    ...['program', 'setup'].flatMap((k) => BANKS.map((b) => bankStep(KINDS[k].type, `${KINDS[k].many} ${bankName(b)}`, b, b === 1 ? 8 : 0.4))),
    bankStep(T.STOREDFX, 'Stored FX', 127, 3), bankStep(T.CATEGORY, 'Category Buttons', 127, 1),
    ...[T.VELOCITY, T.PRESSURE].map((t) => bankStep(t, KINDS[keyOf(t)].many, 127, 0.3)), ...Object.entries(RAW).map(([t, [, many]]) => bankStep(Number(t), many, 127, 0.3)),
    { label: 'Global and MIDI', entry: 'Global and MIDI', bytes: (ctx) => build.read(dev(ctx), T.MASTER, MASTER_ID), accept: (raw) => isWrite(raw) && read(raw).type === T.MASTER, expect: 1, timeout: 5000, seconds: 0.9 },
    ...(PANEL_NOS.length ? [{ label: PANEL_NOS.map((no) => PANEL_NAMES[no][0]).join(', '), entry: 'Global and MIDI', bytes: (ctx) => PANEL_NOS.map((no) => panelMsg(no, null, ctx)), accept: isPanel, expect: PANEL_NOS.length, timeout: 2000, seconds: 0.3 }] : []),
  ];

  function simulator() {
    const st = { id: 0, mem: new Map(), rom: new Map(), panel: { 1: 1, 5: 0, 12: 0 } };
    const put = (type, id, name, data) => st.mem.set(`${type}:${id}`, { type, id, name, data });
    for (const [t, all] of Object.entries(FACTORY)) for (const [i, n] of Object.entries(all)) st.rom.set(`${t}:${i}`, n);
    const p1 = init('program')(), p2 = Uint8Array.from(p1);
    p2.copyWithin(layerAt(1), layerAt(0), layerAt(1)); p2[HEAD + 2] = 2; put16(p2, layerAt(1) + 0xa4, 100);
    [['Demo Program', p1], ['Demo Layers', p2]].forEach(([n, d], i) => put(T.PROGRAM, FIRST_USER + i, n, objectForm(T.PROGRAM, d)));
    const s1 = init('setup')(); s1[zoneAt(1)] = 1; put16(s1, zoneAt(1) + 9, 48); put(T.SETUP, FIRST_USER, 'Demo Setup', objectForm(T.SETUP, s1));
    for (const b of BANKS) { put(T.STOREDFX, b + 1, '', NEW[T.STOREDFX]); put(T.CATEGORY, b + 1, '', NEW[T.CATEGORY]); }
    put(T.MASTER, MASTER_ID, '', NEW[T.MASTER]); put(T.VELOCITY, FIRST_MAP, 'Demo Touch', Uint8Array.from([10, 22, 36, 52, 70, 88, 106, 127]));
    const info = (type, id) => { const o = st.mem.get(`${type}:${id}`), rom = st.rom.get(`${type}:${id}`), size = o?.data.length ?? (rom !== undefined ? 100 : 0), b = Array.from(build.new(st.id, type, id, size, o ? 1 : 0, o?.name ?? rom ?? '?')); b[4] = MSG.INFO; return b; };
    const ack = (type, id, offs, size, code) => { const b = Array.from(build.dump(st.id, type, id, offs, size)); b[4] = code ? MSG.DNAK : MSG.DACK; b.splice(-2, 2, ...(code ? [code] : []), 0xf7); return b; };
    const end = (type, bank) => { const b = Array.from(build.delBank(st.id, type, bank)); b[4] = MSG.ENDOFBANK; return b; };
    const inBank = (type, bank, ram) => { const ids = new Set([...st.mem.values()].filter((o) => o.type === type).map((o) => o.id)); if (!ram) for (const k of st.rom.keys()) { const [t, i] = k.split(':').map(Number); if (t === type) ids.add(i); } return [...ids].filter((i) => bank > 7 || slotOf(i)[0] === bank).sort((a, b) => a - b); };
    const reply = (type, id) => { const o = st.mem.get(`${type}:${id}`), rom = st.rom.get(`${type}:${id}`), data = o?.data ?? (rom !== undefined ? NEW[type] : null); return data ? Array.from(build.write(st.id, type, id, 0, o?.name ?? rom, data)) : null; };
    return {
      state: st,
      handle(raw) {
        if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, st.id, 6, 2, 7, ...u.identity, 0xf7]];
        if (raw[0] === 0xf0 && raw[1] === 7 && raw[3] === 0x31 && !u.pc1x) {
          if (raw[5] === 2 && isPanel(raw)) st.panel[raw[7]] = raw[11];
          return raw[5] === 1 && PANEL_NAMES[raw[7]] ? [panelMsg(raw[7], st.panel[raw[7]], { deviceId: st.id })] : [];
        }
        if (!own(raw)) return null;
        if (raw[2] !== st.id && raw[2] !== 127) return [];
        const m = read(raw);
        switch (m.msg) {
          case MSG.DIR: return [info(m.type, m.id)];
          case MSG.READ: { const r = reply(m.type, m.id); return [r ?? ack(m.type, m.id, 0, 0, 4)]; }
          case MSG.DIRBANK: return [...inBank(m.type, m.bank, m.ramOnly).map((i) => info(m.type, i)), end(m.type, m.bank)];
          case MSG.READBANK: return [...inBank(m.type, m.bank, m.ramOnly).map((i) => reply(m.type, i)).filter(Boolean), end(m.type, m.bank)];
          case MSG.WRITE: if (!m.checksumOk) return [ack(m.type, m.id, 0, m.size, 2)]; put(m.type, m.id, m.objName, m.data); return [ack(m.type, m.id, 0, m.size)];
          case MSG.LOAD: { const o = st.mem.get(`${m.type}:${m.id}`); if (!o || m.offs + m.size > o.data.length) return [ack(m.type, m.id, m.offs, m.size, 4)]; o.data = Uint8Array.from(o.data); o.data.set(m.data, m.offs); return [ack(m.type, m.id, m.offs, m.size)]; }
          case MSG.CHANGE: { const o = st.mem.get(`${m.type}:${m.id}`); if (o && m.objName) o.name = m.objName; return [info(m.type, m.id)]; }
          case MSG.DEL: st.mem.delete(`${m.type}:${m.id}`); return [info(m.type, m.id)];
          default: return [];
        }
      },
    };
  }

  const NO_CURVE = ['AMPENV Loop', 'ENVCTL Attack', 'ENVCTL Decay', 'ENVCTL Release', 'ENVCTL Impact', 'LFO1', 'LFO2', 'GLFO2', 'ASR1', 'ASR2', 'GASR2', 'FASR1', 'FASR2', 'FLFO1', 'FLFO2', 'Percussion', 'Key click', 'Perc Ld/Fast', 'Perc Ld/Slow', 'Perc Sft/Fast', 'Perc Sft/Slow'];
  const channelColumns = [{ label: 'On', params: ['Enable'], role: 'on' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Routing', params: ['Routing'] }, { label: 'Wet', params: ['FXA Wet', 'FXB Wet'] }];
  return {
    coverage: u.coverage, unitId: u.id,
    sysex: { manufacturer: [0x07], deviceIdDefault: 0 },
    identity: { family: u.identity.slice(0, 2) },
    describeIdentity: (raw) => (raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 7 && raw[6] === u.identity[0] && raw[7] === 0 ? `${UNIT}${{ 0x1a: ', 76 keys', 0x1b: ', 88 keys' }[raw[8]] ?? ''} (OS ${raw[11]}.${raw[12]}${raw[13]})` : null),
    unitSetup: [
      { name: 'Device ID', value: 'the device ID set here', where: 'Global Settings', need: 'everything this editor reads and sends.', required: true, more: 'Device ID 127 reaches the unit whatever its own is.' },
      { name: 'Bank Sel Ctl', value: '32, 0/32 or 0or32', where: 'Global Settings', need: 'selecting programs from here.' },
      { name: 'Setup Chg Chan', value: 'any channel', where: 'Global Settings', need: 'selecting setups from here.' },
      { name: 'Edit pages', value: 'closed', where: 'Leave them on the unit', when: 'while editing here', need: 'changing the same program: the unit refuses it while its own editor holds it.' },
    ],
    minGap: 20, gapAfter: (b) => (own(b) && (b[4] === MSG.LOAD || b[4] === MSG.CHANGE) ? 150 : 0), // each takes the unit about that long
    speedTest: { read: { probe: { label: 'Object request', bytes: (ctx) => build.dir(dev(ctx), T.PROGRAM, 1), match: (raw) => read(raw)?.msg === MSG.INFO } } },
    recognise: (raw) => !!decode(raw) || isPanel(raw) || (isWrite(raw) && !!RAW[read(raw).type] && read(raw).checksumOk),
    prefer: (msgs) => (msgs.some(decode) ? 2 : 0), // its settings have a length of their own; the K2500's reader takes them too
    isOwn: (raw) => own(raw) || isPanel(raw),
    isRequest: (raw) => own(raw) && [MSG.DUMP, MSG.DIR, MSG.READ, MSG.READBANK, MSG.DIRBANK].includes(raw[4]),
    simulate: simulator,
    describe: (raw) => {
      if (isPanel(raw)) return `${UNIT} ${panelText(raw)}`;
      const m = read(raw);
      if (!m) return null;
      const what = m.type !== undefined ? `${typeText(m.type)}${m.id !== undefined ? ` ${idText(m.type, m.id)}` : m.bank !== undefined ? 's' : ''}` : '';
      return { [MSG.WRITE]: `${UNIT} ${what} "${m.objName}"${m.checksumOk ? '' : ', damaged'}`, [MSG.LOAD]: `${UNIT} ${what}: ${m.size} bytes from ${m.offs}`, [MSG.DACK]: `${UNIT}: ${what} taken`, [MSG.DNAK]: `${UNIT}: ${what} refused (${REFUSED[m.code] ?? m.code})`, [MSG.INFO]: `${UNIT} ${what} "${m.objName}", ${m.size} bytes${m.inRam ? ', in RAM' : ''}`,
        [MSG.DIR]: `${UNIT} question about ${what}`, [MSG.READ]: `${UNIT} request for ${what}`, [MSG.DUMP]: `${UNIT} request for ${what}`, [MSG.READBANK]: `${UNIT} request for ${what} of bank ${m.bank}`, [MSG.DIRBANK]: `${UNIT} request for the list of ${what} in bank ${m.bank}`, [MSG.ENDOFBANK]: `${UNIT}: end of bank ${m.bank}`, [MSG.CHANGE]: `${UNIT} new name for ${what}: "${m.objName}"`, [MSG.DEL]: `${UNIT} deletes ${what}` }[m.msg] ?? `${UNIT} ${m.name}`;
    },
    libraryItems: (msgs) => msgs.map((m, i) => {
      const settings = msgs.filter(isPanel), whole = msgs.some((x) => decode(x)?.key === 'master'); // the panel's settings go with the global ones
      if (isPanel(m)) return whole ? null : { key: String(i), label: panelText(m), name: '', msgs: [m] };
      if (settings.length && decode(m)?.key === 'master') return { key: String(i), label: KINDS.master.label, name: '', object: 'master', data: settings.reduce(learnPanel, decode(m).data), msgs: [m, ...settings] };
      const x = decode(m), r = x ? null : read(m), named = x && x.key !== 'master' && !KINDS[x.key].perBank;
      if (x) return { key: String(i), label: x.key === 'master' ? KINDS.master.label : `${typeText(x.type)} ${idText(x.type, x.id)}`, name: named ? x.name : '', object: x.key, data: x.data, msgs: [m] };
      return { key: String(i), label: r?.type !== undefined ? `${typeText(r.type)} ${r.id}` : `Message ${i + 1}`, name: r?.objName ?? '', msgs: [m] };
    }).filter(Boolean),
    sendQuestion: (msgs) => {
      const all = [...new Set(msgs.map((m) => (isPanel(m) ? { type: T.MASTER } : isWrite(m) ? read(m) : null)).filter(Boolean).map((m) => (m.type === T.MASTER ? 'the global and MIDI settings' : `${typeText(m.type)} ${idText(m.type, m.id)}`)))];
      return all.length ? { title: 'Overwrite the unit\'s memory', text: `This replaces ${all.length > 6 ? `${all.slice(0, 5).join(', ')} and ${all.length - 5} more` : all.join(', ')} in the ${UNIT}.`, ok: 'Replace' } : null;
    },
    skipOnSend: (b) => (own(b) && !isWrite(b) ? 'a reply of the unit, no object' : null),
    rewriteOnSend: (b, ctx) => ((isWrite(b) || isPanel(b)) && b[2] !== dev(ctx) ? [Uint8Array.from([...b.slice(0, 2), dev(ctx), ...b.slice(3)])] : null),
    awaitOnSend: (b) => { if (!isWrite(b)) return null; const m = read(b); return { answer: (raw) => { const r = read(raw); return !!r && (r.msg === MSG.DACK || r.msg === MSG.DNAK) && r.type === m.type; }, ok: (raw) => raw[4] === MSG.DACK, timeout: waitFor(b.length) }; },
    fullDump,
    requests: [{ label: 'Programs in the unit\'s memory', bytes: (ctx) => build.dirBank(dev(ctx), T.PROGRAM, 127, true) }],
    objects: [
      {
        ...common('program'), page: 'Program', icon: '◆', params: PAR.programParams().filter((p) => !(u.pc1x && p.section === 'kb3')), namesFrom: ['program'],
        sections: [...(u.pc1x ? [] : [{ key: 'kb3', label: 'KB3' }]), { key: 'common', label: 'Common' }, { key: 'layer', label: 'Layer' }, { key: 'keymap', label: 'Keymap' }, { key: 'dsp', label: 'Algorithm' }, { key: 'pitch', label: 'Pitch' }, { key: 'output', label: 'Output' }, { key: 'env', label: 'Envelopes' }, { key: 'mod', label: 'LFO, ASR, FUN' }, { key: 'fx', label: 'Effects' }, { key: 'fxmod', label: 'FX mods' }],
        groupInfo: { AMPENV: { envelope: envelope('AMPENV') }, ENV2: { envelope: envelope('ENV2', true) }, ENV3: { envelope: envelope('ENV3', true) }, ...Object.fromEntries(NO_CURVE.map((g) => [g, { envelope: false }])) },
        zones: layerZones, actions: [...layerActions, initAction('program')],
        note: 'Edit a program below, or store what is here: from then on the unit plays every change.',
        toCommon: TR.toCommon, fromCommon: TR.fromCommon,
      },
      {
        ...common('setup'), page: 'Setup', icon: '▤', params: PAR.setupParams(), namesFrom: ['program', 'setup'],
        sections: [{ key: 'common', label: 'Common' }, { key: 'fx', label: 'Effects' }, ...range(1, S.ZONES).map((n) => ({ key: `z${n}`, label: `Zone ${n}` }))],
        groupInfo: { Arpeggiator: { envelope: false } },
        multi: {
          page: 'MIDI channels', label: 'Zones', count: S.ZONES, section: (n) => `z${n + 1}`, partLabel: (n) => `Zone ${n + 1}`,
          columns: [{ label: 'Status', params: ['Status'], role: 'on' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Dest', params: ['Dest'] }, { label: 'Keys', params: ['Low', 'High'] }, { label: 'Velocity', params: ['Vel Min', 'Vel Max'] }, { label: 'Transpose', params: ['Transposition'] }],
          note: 'Each zone plays its program on its own channel.',
        },
        actions: [chooseSetup, initAction('setup')], note: 'Changes are kept at once but heard after the setup is selected again.',
        toCommon: TR.setupToCommon, fromCommon: TR.setupFromCommon,
      },
      { ...common('storedfx'), page: 'Stored FX', icon: '✶', params: PAR.storedFxParams(), namesFrom: ['program'], sections: [{ key: 'main', label: 'Stored FX' }], note: 'Effects kept beside a bank\'s programs. Used while Stored FX is User (Global and MIDI, Effects).' },
      { ...common('category'), page: 'Category buttons', icon: '☰', params: PAR.categoryParams(), namesFrom: ['program'], sections: [{ key: 'main', label: 'Category Buttons' }], note: 'Which of its eight programs each of the 16 buttons selects in this bank.' },
      ...['velocity', 'pressure'].map((key) => ({ ...common(key), page: KINDS[key].many, icon: '↗', params: PAR.mapParams(key), namesFrom: [key], sections: [{ key: 'main', label: KINDS[key].label }], actions: [initAction(key)] })),
      {
        ...common('master'), page: 'Global and MIDI', icon: '⚙', params: PAR.masterParams(), namesFrom: ['program'],
        sections: [{ key: 'global', label: 'Global' }, { key: 'midi', label: 'MIDI' }, { key: 'fx', label: 'Effects' }, { key: 'channels', label: 'Channels' }, ...range(1, 16).map((n) => ({ key: `c${n}`, label: `Channel ${n}` }))],
        fetch: async (api) => { const d = await readMaster(api); await learnNames(api, [T.VELOCITY, T.PRESSURE, T.REMAP]); setLive('master', MASTER_ID, d); return d; },
        multi: { page: 'Channels', label: 'Channels', count: 16, section: (n) => `c${n + 1}`, partLabel: (n) => `Channel ${n + 1}`, columns: channelColumns, note: 'What the unit plays on each MIDI channel in Program mode.' },
        note: `Changed in the unit at once. A changed Device ID also has to be set here. ${u.pc1x ? 'Local Control, Clock and the EQ are' : 'The EQ is'} set on the unit only.`,
      },
    ],
  };
}
