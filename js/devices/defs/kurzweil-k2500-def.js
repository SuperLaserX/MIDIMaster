// The Kurzweil K2500 family: one definition for the K2500, the K2600 and the K2661, from what each unit's own operating system says
// (kurzweil-k2500-data.js and its neighbours, written by tools/k2500/build.py). See docs/devices/kurzweil-k2500.md.
//
// SysEx: F0 07 <device ID> 78 <message> ... F7, the K2000's messages (devices/kurzweil-k2000/protocol.js). Objects have a type
// and an ID. The unit has no edit buffer: what is changed here is changed in its memory, by LOAD messages of the bytes that
// differ, or a WRITE of the whole object when its size changes. An object in ROM, or a sound from a file or the library, is
// changed only here until it is stored.

import { toast } from '../../core/ui/dom.js';
import { build, parse, isK2, MSG } from '../kurzweil-k2000/protocol.js';
import { HEAD, T, P, S, SIZE, NAME, hexBytes, nameOf, setName, idOf, label, readObject, objectForm, layersOf, layerAt, tripleAt, isKb3, validId, extId, put16 } from './kurzweil-k2500-model.js';
import { toolsOf } from './kurzweil-k2500-unit.js';
import { songPatch } from './kurzweil-k2500-song.js';
import { songsPage } from './kurzweil-k2500-songs.js';
import { samplesPage } from './kurzweil-k2500-samples.js';
import { filesPage } from './kurzweil-k2500-filespage.js';
import { keymapFor } from './kurzweil-k2500-files.js';
import { demoSamples, demoSong, demoTone } from './kurzweil-k2500-demo.js';
import { k2500Params, view } from './kurzweil-k2500-params.js';
import { k2500Translator } from './kurzweil-k2500-translate.js';

const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
const MASTER_ID = 16;
const same = (a, b) => { if (!a || !b || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
const REFUSED = { 1: 'it is open in the unit\'s own editor. Press EXIT there.', 2: 'it arrived damaged.', 3: 'the unit has no such ID.', 4: 'the unit does not have it.', 5: 'its memory is full.' };

/** The banks of a type and the ID behind a slot: bank 0 starts at ID 1; types with 8-bit IDs have fewer in each bank. */
const BANKS = range(0, 10);
export const slotId = (bank, i) => (bank ? bank * 100 + i : i + 1);
export const slotsIn = (type, bank) => { let n = 0; while (n < 100 && validId(type, slotId(bank, n))) n++; return bank ? n : Math.min(n, 99); };
export const slotOf = (id) => (id < 100 ? [0, id - 1] : [Math.floor(id / 100), id % 100]);

/** The objects of a .KRZ, .K25 or .K26 file: [{type, id, name, data}], or null for another file. Their samples stay in the file. */
export function readDisk(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), u16 = (a) => b[a] << 8 | b[a + 1], s32 = (a) => b[a] << 24 | b[a + 1] << 16 | b[a + 2] << 8 | b[a + 3];
  if (String.fromCharCode(...b.subarray(0, 4)) !== 'PRAM') return null;
  const out = [];
  for (let p = 32; p + 4 <= b.length && s32(p) < 0;) {
    const end = Math.min(b.length, p - s32(p));
    for (let o = p + 4; o + 6 <= end && u16(o + 2);) {
      const h = u16(o), size = u16(o + 2), at = o + 4 + u16(o + 4), stop = o + size;
      if (stop > end || at > stop) break;
      let name = ''; for (let i = o + 6; b[i] && i < at; i++) name += String.fromCharCode(b[i]);
      const type = h & 0x8000 ? (h >> 10) + 96 : h >> 8;
      out.push({ type, id: h & 0x8000 ? h & 1023 : extId(type, h & 255), name: name.trim(), data: b.slice(at, stop) }); // a file keeps an 8-bit ID for some types
      o += size + (size & 1);
    }
    p = end;
  }
  return out;
}

export function k2500Definition(u) {
  const { name: UNIT, data: D } = u, PAR = k2500Params(D, u), { NAMES, START } = D;
  /** Object kinds with an editor page (the K2600 and K2661 have no effects of the K2000's kind: their KDFX is always there). */
  const KINDS = {
    program: { type: T.PROGRAM, label: 'Program', many: 'Programs' }, setup: { type: T.SETUP, label: 'Setup', many: 'Setups' }, keymap: { type: T.KEYMAP, label: 'Keymap', many: 'Keymaps' },
    studio: { type: T.STUDIO, label: 'Studio', many: 'Studios' }, preset: { type: T.PRESET, label: 'FX Preset', many: 'FX Presets' }, effect: { type: T.EFFECT, label: 'Effect', many: 'Effects' },
    intonation: { type: T.INTONATION, label: 'Intonation Table', many: 'Intonation Tables' }, velocity: { type: T.VELOCITY, label: 'Velocity Map', many: 'Velocity Maps' }, pressure: { type: T.PRESSURE, label: 'Pressure Map', many: 'Pressure Maps' },
    qa: { type: T.QA, label: 'Quick Access Bank', many: 'Quick Access Banks' }, master: { type: T.MASTER, label: 'Master', many: 'Master' },
  };
  if (!NAMES[T.EFFECT]) delete KINDS.effect;
  const keyOf = (type) => Object.keys(KINDS).find((k) => KINDS[k].type === type) ?? null;
  const typeText = (type) => KINDS[keyOf(type)]?.label ?? { [T.SAMPLE]: 'Sample', [T.SONG]: 'Song', [T.OLDSETUP]: 'K2000 setup', 143: 'FX Algorithm' }[type] ?? `Object type ${type}`;
  const START_BYTES = Object.fromEntries(Object.entries(START).map(([t, x]) => [t, hexBytes(x)])), MASTER = hexBytes(D.MASTER);
  MASTER[1] |= 3; // MIDI Mode Multi, as the operating system sets it (1A4E4AA)
  const init = (key) => () => { const { type } = KINDS[key]; return label(readObject(type, type === T.MASTER ? MASTER : START_BYTES[type]), type === T.MASTER ? 'Master' : `New ${KINDS[key].label.replace(/ (Table|Bank)$/, '')}`.slice(0, 16)); };

  // ------------------------------------------------------------------ messages
  const dev = (ctx) => (ctx?.deviceId ?? 0) & 127, chan = (ctx) => (ctx?.channel ?? 0) & 15;
  const own = (raw) => isK2(raw), read = (raw) => (own(raw) ? parse(Uint8Array.from(raw)) : null);
  const isWrite = (raw) => own(raw) && raw[4] === MSG.WRITE;
  const write = (type, id, d, ctx, name = nameOf(d)) => build.write(dev(ctx), type, id, 0, type === T.MASTER ? '' : name, objectForm(type, d));
  /** What a WRITE message holds: {key, type, id, name, data}, or null when it is none, or one no page shows. */
  function decode(raw) {
    const m = isWrite(raw) ? read(raw) : null, key = m && keyOf(m.type);
    if (!key || !m.checksumOk || (key === 'master' && m.id !== MASTER_ID)) return null;
    const d = readObject(m.type, m.data);
    return d ? { key, type: m.type, id: m.id, name: m.objName, data: label(d, key === 'master' ? 'Master' : m.objName, m.id) } : null;
  }
  const choose = (id, ctx) => [[0xb0 | chan(ctx), 32, Math.floor(id / 100)], [0xc0 | chan(ctx), id % 100]];

  // ------------------------------------------------------------------ live: which object of the unit's memory each page holds
  const live = {};
  const setLive = (key, id, d, ram = true) => { const { type } = KINDS[key]; live[key] = { type, id, ram, d: Uint8Array.from(d), form: objectForm(type, d), sent: new Map() }; if (ram) PAR.learn(type, id, d); };
  /** True while the page still holds what was read from (or stored to) the unit, with every change since then sent. */
  const isLive = (key, d) => !!live[key]?.ram && same(live[key].d, d);
  /** The messages that bring the unit's object from what it holds to d; key: the parameter, whose messages waiting in the queue these replace. */
  function changes(key, d, ctx, pkey) {
    const L = live[key], form = objectForm(L.type, d), old = L.form, sent = L.sent.get(pkey) ?? new Set();
    L.sent.set(pkey, sent);
    L.d = Uint8Array.from(d); L.form = form; PAR.learn(L.type, L.id, d);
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
    const info = type === T.MASTER ? { size: 400, inRam: true } : await ask(api, build.dir(dev(api.ctx), type, id), (m) => m?.msg === MSG.INFO && m.type === type && m.id === id, 2500);
    if (!info.size) throw new Error(`The ${UNIT} has no ${typeText(type)} ${id}.`);
    const m = await ask(api, build.read(dev(api.ctx), type, id), (x) => (x?.msg === MSG.WRITE || x?.msg === MSG.DNAK) && x.type === type && x.id === id, waitFor(info.size + 1000));
    if (m.msg === MSG.DNAK) throw new Error(`${typeText(type)} ${id} was not sent: ${REFUSED[m.code] ?? m.reason}`);
    if (!m.checksumOk) throw new Error('The reply arrived damaged. Try again.');
    const d = readObject(type, m.data);
    if (!d) throw new Error(`${typeText(type)} ${id} is not laid out as this editor knows it.`);
    return { d: label(d, type === T.MASTER ? 'Master' : m.objName, id), ram: info.inRam };
  }
  /** The studio of a program or setup, when it is one of the unit's own: its effects name the FXMods' parameters. */
  async function readStudio(api, key, d) {
    const id = key === 'program' ? d[HEAD + P.KDFX + 2] << 8 | d[HEAD + P.KDFX + 3] : 0;
    if (!id || PAR.studioOf(id)) return;
    try { const s = await readFrom(api, T.STUDIO, id); PAR.learn(T.STUDIO, id, s.d); } catch { /* the parameters stay numbered */ }
  }
  async function fetchId(api, key, id) {
    const { type } = KINDS[key], { d, ram } = await readFrom(api, type, id);
    if (key === 'program') await readStudio(api, key, d);
    view.layer = 0; view.level = 0; view.range = 0;
    setLive(key, id, d, ram);
    if (!ram) PAR.learn(type, id, d);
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
      ...(key === 'program' ? { recall: (bank, i, ctx) => choose(slotId(bank, i), ctx) } : {}),
      store: (bank, i, ctx, d) => { const id = slotId(bank, i), out = write(type, id, d, ctx); setLive(key, id, d); return [out, ...(key === 'program' ? choose(id, ctx) : [])]; },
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
    if (isLive(key, d)) return { text: L.type === T.MASTER ? 'Live' : `Live: ${L.id}`, kind: 'live', title: 'Changes go to the unit\'s memory as you make them' };
    return { text: 'Only here', kind: 'warn', title: L && !L.ram && same(L.d, d) ? 'This one is in ROM: store it to an ID to hear changes' : 'Store it to an ID to hear it' };
  };
  const common = (key) => {
    const { type } = KINDS[key], one = type === T.MASTER;
    return {
      key, label: KINDS[key].label, size: SIZE[type], init: init(key), cols: 3, sendParam: sendParam(key), receive: receive(key), badge: badge(key),
      warning: () => (live[key]?.ram ? null : 'What is here is not in the unit\'s memory yet: Edit one of its own, or store this one, and changes are heard as you make them.'),
      match: (raw) => decode(raw)?.key === key, decode: (raw) => decode(raw).data,
      toSyx: (d, ctx) => write(type, one ? MASTER_ID : idOf(d) || 200, d, ctx),
      fromSyx: (msgs) => { for (const m of msgs) { const x = decode(m); if (x?.key === key) return x.data; } return null; },
      ...(one ? {} : { name: nameOf, setName, nameField: { ...NAME, get: nameOf, set: setName, send: sendName(key) }, slots: slots(key) }),
    };
  };
  const initAction = (key) => ({ label: 'Init', title: `A new ${KINDS[key].label.toLowerCase()} as the unit starts one, into the editor`, run: async (api) => { view.layer = 0; api.setData(init(key)()); } });

  // ------------------------------------------------------------------ programs: layers
  const tooMany = (n) => { if (n > P.LAYERS) toast(`A program has ${P.LAYERS} layers at most.`, 'warn'); return n > P.LAYERS; };
  /** The layers that belong to the one shown: itself, or the three of its triple. */
  const together = (d) => { const l = Math.min(view.layer, layersOf(d) - 1), t = tripleAt(d, l); return t ? [l - t + 1, 3] : [l, 1]; };
  /** Put layers (their bytes) at the end of the program shown. */
  function append(api, bytes) {
    const d = Uint8Array.from(api.data), n = layersOf(d), more = bytes.length / P.LAYER;
    if (isKb3(d)) { toast('A KB3 program has no layers to add.', 'warn'); return; }
    if (tooMany(n + more)) return;
    d.set(bytes, layerAt(n)); d[HEAD + 2] = n + more; view.layer = n; apply(api, 'program', d);
    if (n <= 3 && n + more > 3) toast('More than three layers: the unit plays it only on its drum channels.', 'warn', 7000);
  }
  const layerActions = [
    { label: 'Add layer', title: `A copy of the layer shown${D.TRIPLE ? ', or of its whole triple' : ''}, at the end`, run: async (api) => { const [from, n] = together(api.data); append(api, api.data.slice(layerAt(from), layerAt(from + n))); } },
    ...(D.TRIPLE ? [{ label: 'Add triple', title: 'Three layers that work as one, as the unit starts a new triple', run: async (api) => { append(api, readObject(T.PROGRAM, hexBytes(D.TRIPLE)).slice(layerAt(0), layerAt(3))); } }] : []),
    { label: 'Delete layer', title: `Takes the layer shown${D.TRIPLE ? ', or its whole triple,' : ''} out of the program`, run: async (api) => { const d = Uint8Array.from(api.data), n = layersOf(d), [from, k] = together(d); if (n <= k) { toast('A program keeps at least one layer.', 'warn'); return; } if (!(await api.confirm(k > 1 ? 'Delete triple' : 'Delete layer', `Take ${k > 1 ? `layers ${from + 1} to ${from + k}` : `layer ${from + 1}`} of ${n} out of the program?`, 'Delete', true))) return; d.copyWithin(layerAt(from), layerAt(from + k), layerAt(n)); d.fill(0, layerAt(n - k), layerAt(n)); d[HEAD + 2] = n - k; view.layer = Math.max(0, Math.min(from, n - k - 1)); apply(api, 'program', d); } },
  ];
  const envelope = (name, bipolar) => (ps) => {
    const by = (t) => ps.find((p) => p.group === name && p.label === t)?.key;
    return by('Att1 Time') ? { ...(bipolar ? { bipolar: true } : {}), start: 0, times: ['Att1', 'Att2', 'Att3', 'Dec1', 'Rel1', 'Rel2', 'Rel3'].map((t) => by(`${t} Time`)), levels: [...['Att1', 'Att2', 'Att3', 'Dec1', 'Rel1', 'Rel2'].map((t) => by(`${t} Level`)), by('Rel3 Level') ?? 0], sustain: 3 } : false;
  };
  const TR = k2500Translator({ NAMES, family: u.id, init: init('program'), initSetup: init('setup') });

  // ------------------------------------------------------------------ files, dumps, the demo unit
  const FROM_FILE = new Set([T.PROGRAM, T.SETUP, T.KEYMAP, T.STUDIO, T.PRESET, ...(KINDS.effect ? [T.EFFECT] : []), T.INTONATION, T.VELOCITY, T.PRESSURE]);
  const fileObjects = (bytes) => (readDisk(bytes) || []).filter((x) => FROM_FILE.has(x.type)).flatMap((x) => { const d = readObject(x.type, x.data); return d ? [{ object: keyOf(x.type), name: x.name, data: label(d, x.name, x.id), id: x.id }] : []; });
  const DUMPED = [[T.INTONATION, 'Intonation Tables'], [T.VELOCITY, 'Velocity Maps'], [T.PRESSURE, 'Pressure Maps'], [T.KEYMAP, 'Keymaps'], [T.PRESET, 'FX Presets'], [T.STUDIO, 'Studios'], [T.EFFECT, 'Effects'], [T.PROGRAM, 'Programs'], [T.SETUP, 'Setups'], [T.QA, 'Quick Access Banks'], [T.SONG, 'Songs']].filter(([t]) => t !== T.EFFECT || KINDS.effect);
  const bankStep = (type, many, bank) => ({
    label: `${many} ${slotId(bank, 0)}-${slotId(bank, slotsIn(type, bank) - 1)}`, entry: `${many} ${slotId(bank, 0)}-${slotId(bank, slotsIn(type, bank) - 1)}`, bytes: (ctx) => build.readBank(dev(ctx), type, bank, undefined, true), silentOk: true,
    accept: (raw) => isWrite(raw) && read(raw).type === type, end: (raw) => { const m = read(raw); return m?.msg === MSG.ENDOFBANK && m.type === type; }, expect: () => false, timeout: 8000, seconds: type === T.PROGRAM && bank > 1 ? 4 : 0.3,
  });
  const master = { label: 'Master and MIDI settings', bytes: (ctx) => build.read(dev(ctx), T.MASTER, MASTER_ID), accept: (raw) => isWrite(raw) && read(raw).type === T.MASTER, expect: 1, timeout: 5000, seconds: 0.5, separate: false };

  function simulator() {
    const st = { id: 0, mem: new Map(), rom: new Map(), program: 200 };
    const put = (type, id, name, data) => st.mem.set(`${type}:${id}`, { type, id, name, data });
    for (const [t, all] of Object.entries(NAMES)) for (const [i, n] of Object.entries(all)) st.rom.set(`${t}:${i}`, n);
    const p1 = init('program')(), p2 = Uint8Array.from(p1), p3 = Uint8Array.from(p1);
    d2(p2, 2, 5); d2(p3, 3, 9);
    function d2(d, layers, studio) { for (let l = 1; l < layers; l++) d.copyWithin(layerAt(l), layerAt(0), layerAt(1)); d[HEAD + 2] = layers; for (let l = 0; l < layers; l++) { put16(d, layerAt(l) + 0x9c, [152, 6, 5][l]); d[layerAt(l) + 0xa3] = l * 7; d[layerAt(l) + 0xae] = 1; } put16(d, HEAD + P.KDFX + 2, studio); }
    [['Demo Default', p1], ['Demo Layers', p2], ['Demo Pad', p3]].forEach(([n, d], i) => put(T.PROGRAM, 200 + i, n, objectForm(T.PROGRAM, d)));
    const s1 = init('setup')(); s1[HEAD + 5] = 3; put(T.SETUP, 200, 'Demo Setup', objectForm(T.SETUP, s1));
    const audio = demoSamples(st.mem, () => st.id); st.audio = audio;
    audio.put(200, 'Demo Pluck', demoTone(8192, 169, 5), 22675, null); audio.put(201, 'Demo Organ', demoTone(6760, 169, 0), 22675, [0, 6759]);
    put(T.KEYMAP, 200, 'Demo Keymap', objectForm(T.KEYMAP, init('keymap')()));
    put(T.KEYMAP, 201, 'Demo Samples', objectForm(T.KEYMAP, keymapFor(def, [{ id: 200, root: 60 }, { id: 201, root: 72 }])));
    put(T.SONG, 200, 'Demo Song', demoSong());
    for (const k of ['studio', 'preset', 'velocity', 'pressure', 'intonation', 'qa', 'effect']) if (KINDS[k]) put(KINDS[k].type, KINDS[k].type === T.EFFECT || KINDS[k].type < 128 ? 100 : 200, `Demo ${KINDS[k].label}`.slice(0, 16), objectForm(KINDS[k].type, init(k)()));
    put(T.MASTER, MASTER_ID, '', MASTER);
    const info = (type, id) => { const o = st.mem.get(`${type}:${id}`), rom = st.rom.get(`${type}:${id}`), size = o?.data.length ?? (rom !== undefined ? 100 : 0), b = Array.from(build.new(st.id, type, id, size, o ? 1 : 0, o?.name ?? rom ?? '?')); b[4] = MSG.INFO; return b; };
    const romData = (type) => (START_BYTES[type] ? objectForm(type, readObject(type, START_BYTES[type])) : null);
    const ack = (type, id, offs, size, code) => { const b = Array.from(build.dump(st.id, type, id, offs, size)); b[4] = code ? MSG.DNAK : MSG.DACK; b.splice(-2, 2, ...(code ? [code] : []), 0xf7); return b; };
    const end = (type, bank) => { const b = Array.from(build.delBank(st.id, type, bank)); b[4] = MSG.ENDOFBANK; return b; };
    const inBank = (type, bank, ram) => { const ids = new Set([...st.mem.values()].filter((o) => o.type === type).map((o) => o.id)); if (!ram) for (const k of st.rom.keys()) { const [t, i] = k.split(':').map(Number); if (t === type) ids.add(i); } return [...ids].filter((i) => bank > 9 || Math.floor(i / 100) === bank).sort((a, b) => a - b); };
    const reply = (type, id) => { const o = st.mem.get(`${type}:${id}`), rom = st.rom.get(`${type}:${id}`), data = o?.data ?? (rom !== undefined ? romData(type) : null); return data ? Array.from(build.write(st.id, type, id, 0, o?.name ?? rom, data)) : null; };
    return {
      state: st,
      handle(raw) {
        if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, st.id, 6, 2, 7, 0x78, 0, u.member ?? 3, 0, 0, ...(u.version ?? [5, 0, 1]), 0xf7]];
        if (raw[1] === 0x7e) return audio.handle(raw);
        if (!own(raw)) return null;
        if (raw[2] !== st.id && raw[2] !== 127) return [];
        const m = read(raw);
        switch (m.msg) {
          case MSG.DIR: return [info(m.type, m.id)];
          case MSG.READ: { const r = reply(m.type, m.id); return [r ?? ack(m.type, m.id, 0, 0, 4)]; }
          case MSG.DIRBANK: return [...inBank(m.type, m.bank, m.ramOnly).map((i) => info(m.type, i)), end(m.type, m.bank)];
          case MSG.READBANK: return [...inBank(m.type, m.bank, m.ramOnly).map((i) => reply(m.type, i)).filter(Boolean), end(m.type, m.bank)];
          case MSG.WRITE: if (!m.checksumOk) return [ack(m.type, m.id, 0, m.size, 2)]; put(m.type, m.id, m.objName, m.data); if (m.type === T.SAMPLE) audio.tidy(); return [ack(m.type, m.id, 0, m.size)];
          case MSG.LOAD: { const o = st.mem.get(`${m.type}:${m.id}`); if (!o || m.offs + m.size > o.data.length) return [ack(m.type, m.id, m.offs, m.size, 4)]; o.data = Uint8Array.from(o.data); o.data.set(m.data, m.offs); return [ack(m.type, m.id, m.offs, m.size)]; }
          case MSG.CHANGE: { const o = st.mem.get(`${m.type}:${m.id}`); if (o && m.objName) o.name = m.objName; return [info(m.type, m.id)]; }
          case MSG.DEL: st.mem.delete(`${m.type}:${m.id}`); if (m.type === T.SAMPLE) audio.tidy(); return [info(m.type, m.id)];
          case MSG.MEMQUERY: return [audio.memory()];
          case MSG.SPLITBLOCK: audio.split(raw[5] << 7 | raw[6], raw[7] << 7 | raw[8]); return [];
          case MSG.SUBNAME: audio.subName(raw[5] << 7 | raw[6], raw[7] << 7 | raw[8], String.fromCharCode(...raw.slice(9, 41).filter(Boolean))); return [];
          default: return [];
        }
      },
    };
  }

  const fxSections = [{ key: 'kdfx', label: 'KDFX' }, { key: 'fxmod', label: 'FX mods' }, { key: 'fxctl', label: 'FX LFO, ASR, FUN' }];
  const small = (key, icon, page, more = {}) => ({ ...common(key), page, icon, params: more.params ?? PAR.smallParams[KINDS[key].type](), sections: [{ key: 'main', label: KINDS[key].label }], mainlib: false, actions: [initAction(key)], ...more.extra });
  const page = (key, label, icon, show) => ({ key, label, icon, view: (root, g, params) => show(root, toolsOf(g, u, D), params) });
  const def = {
    coverage: u.coverage,
    unitId: u.id, triples: !!D.TRIPLE, // which of the family (kurzweil-k2500-files.js)
    ...(u.deviceIds ? { deviceIds: u.deviceIds } : {}),
    pages: [
      page('songs', 'Songs', '♪', (root, K, params) => songsPage(root, K, params, { masterStart: D.MASTER })),
      page('samples', 'Samples', '∿', (root, K, params) => samplesPage(root, K, params, { def })),
      page('files', 'Object files', '⇥', (root, K, params) => filesPage(root, K, params, { def })),
    ],
    dataKinds: ['song'], sds: false, // songs go as they are stored; Sample Dumps have the Samples page
    sysex: { manufacturer: [0x07], deviceIdDefault: 0 },
    identity: { family: [0x78, 0x00] },
    /** The K2661 answers with a number of its own; the K2500 and K2600 answer alike (4, 3, or 2 without KDFX). */
    describeIdentity: (raw) => (raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 7 && raw[6] === 0x78 && raw[8] >= 2 ? `${raw[8] === 4 ? 'K2661' : `K2500 or K2600${raw[8] === 2 ? ' without KDFX' : ''}`} (OS ${raw[11]}.${raw[12]}${raw[13]})` : null),
    unitSetup: [
      { name: 'SysEx ID', value: 'the device ID set here', where: 'MIDI mode, RECEIVE page', need: 'everything this editor reads and sends.', required: true, more: 'Device ID 127 reaches the unit whatever its SysEx ID is.' },
      { name: 'ProgChgType', value: 'Extended', where: 'MIDI mode, RECEIVE page', need: 'selecting programs from here.' },
      { name: 'BankSelect', value: 'Ctl 32', where: 'MIDI mode, RECEIVE page', need: 'selecting programs from here.' },
      { name: 'Edit pages', value: 'closed', where: 'Press EXIT', when: 'while editing here', need: 'changing the same object: the unit refuses it while its own editor holds it.' },
    ],
    minGap: 20,
    speedTest: { read: { probe: { label: 'Object request', bytes: (ctx) => build.dir(dev(ctx), T.PROGRAM, 1), match: (raw) => read(raw)?.msg === MSG.INFO } } },
    recognise: (raw) => { const m = isWrite(raw) ? read(raw) : null; return !!m?.checksumOk && !!(decode(raw) || [T.SONG, T.SAMPLE, T.OLDSETUP].includes(m.type)); },
    prefer: (msgs) => (msgs.some((raw) => { const m = read(raw); return m?.data && (m.type === T.PROGRAM ? m.data[1] > 2 && (m.data[1] < 5 || !!D.TRIPLE) : [T.SETUP, T.STUDIO, T.PRESET].includes(m.type)); }) ? 2 : 0),
    isOwn: own,
    isRequest: (raw) => own(raw) && [MSG.DUMP, MSG.DIR, MSG.READ, MSG.READBANK, MSG.DIRBANK, MSG.MEMQUERY].includes(raw[4]),
    simulate: simulator,
    describe: (raw) => {
      const m = read(raw);
      if (!m) return null;
      const what = m.type !== undefined ? `${typeText(m.type)}${m.id !== undefined ? ` ${m.id}` : m.bank !== undefined ? 's' : ''}` : '';
      return { [MSG.WRITE]: `${UNIT} ${what} "${m.objName}"${m.checksumOk ? '' : ', damaged'}`, [MSG.LOAD]: `${UNIT} ${what}: ${m.size} bytes from ${m.offs}`, [MSG.DACK]: `${UNIT}: ${what} taken`, [MSG.DNAK]: `${UNIT}: ${what} refused (${REFUSED[m.code] ?? m.code})`, [MSG.INFO]: `${UNIT} ${what} "${m.objName}", ${m.size} bytes${m.inRam ? ', in RAM' : ''}`,
        [MSG.DIR]: `${UNIT} question about ${what}`, [MSG.READ]: `${UNIT} request for ${what}`, [MSG.DUMP]: `${UNIT} request for ${what}`, [MSG.READBANK]: `${UNIT} request for ${what} of bank ${m.bank}`, [MSG.DIRBANK]: `${UNIT} request for the list of ${what} in bank ${m.bank}`, [MSG.ENDOFBANK]: `${UNIT}: end of bank ${m.bank}`, [MSG.CHANGE]: `${UNIT} new name for ${what}: "${m.objName}"`, [MSG.DEL]: `${UNIT} deletes ${what}` }[m.msg] ?? `${UNIT} ${m.name}`;
    },
    libraryItems: (msgs) => msgs.map((m, i) => {
      const x = decode(m), r = x ? null : read(m);
      if (x) return { key: String(i), label: x.key === 'master' ? 'Master' : `${typeText(x.type)} ${x.id}`, name: x.key === 'master' ? '' : x.name, object: x.key, data: x.data, msgs: [m] };
      if (r?.type === T.SONG && r.data) { const p = songPatch({ id: u.id }, { id: r.id, name: r.objName, data: r.data }); return { key: String(i), label: `Song ${r.id}`, name: r.objName, kind: 'song', settings: p.settings, msgs: [m] }; }
      return { key: String(i), label: r?.type !== undefined ? `${typeText(r.type)} ${r.id}` : `Message ${i + 1}`, name: r?.objName ?? '', msgs: [m] };
    }),
    sendQuestion: (msgs) => {
      const all = [...new Set(msgs.map((m) => (isWrite(m) ? read(m) : null)).filter(Boolean).map((m) => (m.type === T.MASTER ? 'the Master settings' : `${typeText(m.type)} ${m.id}`)))];
      return all.length ? { title: 'Overwrite the unit\'s memory', text: `This replaces ${all.length > 6 ? `${all.slice(0, 5).join(', ')} and ${all.length - 5} more` : all.join(', ')} in the ${UNIT}.`, ok: 'Replace' } : null;
    },
    skipOnSend: (b) => (own(b) && !isWrite(b) ? 'a reply of the unit, no object' : null),
    rewriteOnSend: (b, ctx) => (isWrite(b) && b[2] !== dev(ctx) ? [Uint8Array.from([...b.slice(0, 2), dev(ctx), ...b.slice(3)])] : null),
    awaitOnSend: (b) => { if (!isWrite(b)) return null; const m = read(b); return { answer: (raw) => { const r = read(raw); return !!r && (r.msg === MSG.DACK || r.msg === MSG.DNAK) && r.type === m.type; }, ok: (raw) => raw[4] === MSG.DACK, timeout: waitFor(b.length) }; },
    fullDump: [...DUMPED.flatMap(([type, many]) => BANKS.map((b) => bankStep(type, many, b))), master],
    requests: [{ label: 'Programs in the unit\'s RAM', bytes: (ctx) => build.dirBank(dev(ctx), T.PROGRAM, 127, true) }],
    files: [{
      kind: 'k2500disk', label: `${UNIT} object file`, accept: '.krz,.k25,.k26', ext: u.ext,
      identify: (bytes, name) => { const all = readDisk(bytes); return all ? { name: String(name || '').replace(/\.[^.]*$/, ''), notes: `${all.length} objects${all.some((x) => x.type === T.SAMPLE) ? '; the Object files page sends its samples too' : ''}` } : null; },
      patches: fileObjects,
    }],
    readFile: (name, bytes) => (u.file.test(String(name?.name ?? name ?? '')) ? fileObjects(bytes).map((x) => ({ object: x.object, data: x.data, name: x.name, label: `${KINDS[x.object].label} ${x.id}` })) : null),
    objects: [
      {
        ...common('program'), page: 'Program', icon: '◆', params: PAR.programParams(), namesFrom: ['program', 'keymap', 'studio', 'effect'],
        sections: [{ key: 'kb3', label: 'KB3' }, { key: 'common', label: 'Common' }, { key: 'layer', label: 'Layer' }, { key: 'keymap', label: 'Keymap' }, { key: 'dsp', label: 'Algorithm' }, { key: 'pitch', label: 'Pitch' }, { key: 'output', label: 'Output' }, { key: 'env', label: 'Envelopes' }, { key: 'mod', label: 'LFO, ASR, FUN' }, ...fxSections, ...(KINDS.effect ? [{ key: 'effect', label: 'Effect (no KDFX)' }] : [])],
        groupInfo: { AMPENV: { envelope: envelope('AMPENV') }, ENV2: { envelope: envelope('ENV2', true) }, ENV3: { envelope: envelope('ENV3', true) }, ...Object.fromEntries(['ENVCTL Attack', 'ENVCTL Decay', 'ENVCTL Release', 'LFO1', 'LFO2', 'GLFO2', 'ASR1', 'ASR2', 'GASR2', 'FASR1', 'FASR2', 'PERC2', 'KEYCLK', 'PERC'].map((g) => [g, { envelope: false }])) },
        actions: [...layerActions, initAction('program')],
        note: 'Edit a program below, or store what is here to an ID: from then on the unit plays every change.',
        toCommon: TR.toCommon, fromCommon: TR.fromCommon,
      },
      {
        ...common('setup'), page: 'Setup', icon: '▤', params: PAR.setupParams(), namesFrom: ['program', 'setup', 'studio', 'effect'],
        sections: [{ key: 'common', label: 'Common' }, { key: 'arpeg', label: 'Arpeggiator' }, { key: 'ribbon', label: 'Ribbons' }, ...range(1, S.ZONES).map((n) => ({ key: `z${n}`, label: `Zone ${n}` })), ...fxSections],
        groupInfo: { ARPEG: { envelope: false } },
        multi: {
          page: 'MIDI channels', label: 'Zones', count: S.ZONES, section: (n) => `z${n + 1}`, partLabel: (n) => `Zone ${n + 1}`,
          columns: [{ label: 'Status', params: ['Status'], role: 'on' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Destination', params: ['Destination'] }, { label: 'Keys', params: ['LoKey', 'HiKey'] }, { label: 'Velocity', params: ['LoVel', 'HiVel'] }, { label: 'Transpose', params: ['Transpose'] }, { label: 'Out', params: ['Out'] }],
          note: 'Each zone plays its program on its own channel. Zones that are not in use are left out: Common, Zones.',
        },
        actions: [initAction('setup')], note: 'The unit plays a setup while it is in Setup mode with it selected there.',
        toCommon: TR.setupToCommon, fromCommon: TR.setupFromCommon,
      },
      {
        ...common('keymap'), page: 'Keymap', icon: '▦', params: PAR.keymapParams(), sections: [{ key: 'main', label: 'Keymap' }], namesFrom: ['keymap'], mainlib: false,
        actions: [{ label: 'New range', title: 'Splits the key range shown in the middle', run: async (api) => {
          const d = Uint8Array.from(api.data), P2 = PAR.keymapParams(), lo = P2.find((p) => p.key === 'lo'), hi = P2.find((p) => p.key === 'hi');
          const a = lo.get(d), b = hi.get(d);
          if (a === b) { toast('This range is one key: nothing to split.', 'warn'); return; }
          PAR.splitRange(d, Math.floor((a + b) / 2) + 1); apply(api, 'keymap', d);
          toast('Split in the middle. The upper half is a semitone off, or it would still be one range: set it as you want.', 'info', 7000);
        } }, initAction('keymap')],
        note: 'Which sample plays on which keys. One velocity zone and one key range is shown at a time.',
      },
      { ...common('studio'), page: 'Studio', icon: '◫', params: PAR.studioParams(), namesFrom: ['preset', 'studio'], sections: [{ key: 'inputs', label: 'Inputs' }, { key: 'buses', label: 'FX buses' }, { key: 'outputs', label: 'Outputs' }], mainlib: false, actions: [initAction('studio')], note: `Four effects buses and an auxiliary one, and what goes into them.${KINDS.effect ? ' Needs KDFX.' : ''}` },
      { ...common('preset'), page: 'FX Preset', icon: '✶', params: PAR.presetParams(), sections: [{ key: 'main', label: 'FX Preset' }], mainlib: false, actions: [initAction('preset')], note: `One effect with its settings, for a studio's buses.${KINDS.effect ? ' Needs KDFX.' : ''}` },
      ...(!KINDS.effect ? [] : [small('effect', '✶', 'Effect', { params: PAR.effectObjectParams(Object.fromEntries(Object.entries(D.EFFECTS || {}).map(([t, x]) => [t, hexBytes(x)]))), extra: { note: 'For units without KDFX: one that has it refuses these.' } })]),
      small('qa', '☰', 'Quick Access', { extra: { namesFrom: ['program', 'setup'], note: 'Ten programs or setups on the number keys of Quick Access mode.' } }),
      small('intonation', '♯', 'Intonation', { extra: { note: 'How far each note is from equal temperament, in cents.' } }), small('velocity', '↗', 'Velocity Map'), small('pressure', '↗', 'Pressure Map'),
      {
        ...common('master'), page: 'Master and MIDI', icon: '⚙', params: PAR.masterParams(), namesFrom: ['program', 'setup', 'effect', 'velocity', 'pressure', 'intonation'], mainlib: false,
        sections: [{ key: 'master', label: 'Master' }, { key: 'midi', label: 'MIDI' }, { key: 'fx', label: 'Effects' }, ...range(1, 16).map((n) => ({ key: `c${n}`, label: `Channel ${n}` }))],
        fetch: async (api) => { const { d } = await readFrom(api, T.MASTER, MASTER_ID); setLive('master', MASTER_ID, d); return d; },
        multi: { page: 'Channels', label: 'Channels', count: 16, section: (n) => `c${n + 1}`, partLabel: (n) => `Channel ${n + 1}`, columns: [{ label: 'Enable', params: ['Enable'], role: 'on' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Out', params: ['OutPair', 'OutGain'] }, { label: 'Locks', params: ['Program Lock', 'Volume Lock', 'Pan Lock'] }], note: 'What the unit plays on each MIDI channel.' },
        note: 'Changed in the unit at once. A changed SysEx ID also has to be set here.',
      },
    ],
  };
  return def;
}
