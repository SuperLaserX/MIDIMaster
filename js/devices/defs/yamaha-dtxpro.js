// Yamaha DTX-PRO (module of the DTX6) and DTX-PROX (module of the DTX8 and DTX10) with program 2.10: kits, the trigger setup, click sets, all
// settings, training and what is selected, live over MIDI. Everything here is from its own program, run in an emulator
// (docs/devices/yamaha-dtxpro.md).
//
// The blocks read and change what is in use now. Kits and click sets are selected by a parameter (block 6E) and stored by the messages of the
// unit's app (group 64); its file transfers are on the Files page (yamaha-dtxpro-files.js). Its messages 03 02 to 03 04 are never sent.
import { F, dtxParams, sendParam, init, keep, nameOf, setName, nameChanges, playsOf, userNames, askName, nameIn, storeAs, parseApp, padAt, layerAt, padOf, kitAgain } from './yamaha-dtxpro-params.js';
import { HIDDEN, LAYERS, PAD_NAMES, CLICK_NOTES, OUTPUTS, USER_KITS, USER_CLICKS, USER_VOICES, kitName, upTo, n2, n3 } from './yamaha-dtxpro-labels.js';
import { ZONES, KITS } from './yamaha-dtxpro-map.js';
import { loadObject } from '../generic/objects.js';
import { toCommon, fromCommon } from './yamaha-dtxpro-translate.js';
import { simulate, IDENTITY } from './yamaha-dtxpro-sim.js';
import * as X from './yamaha-dtxpro-files.js';
import { filesPage, openFile, ACCEPT } from './yamaha-dtxpro-ui.js';

const TIMEOUT = 3000, LINE = 9, PRESETS = KITS.length; // LINE: the channel that plays the pads
const tabs = (...list) => list.map(([key, label]) => ({ key, label })), HIDDEN_NOTE = { envelope: false, note: 'The unit keeps these values, but no page of it shows them. They are not in the manual.' };

// ---------------------------------------------------------------- reading and selecting
const answers = (b) => (_m, raw) => { const x = F.parseBulk(raw); return !!x && x.addr.join() === b.addr.join() && x.data.length === b.len; };
async function readBlock(api, b, d) {
  try { const r = await api.g.client.request(Uint8Array.from(F.ask(api.ctx, b.addr)), { match: answers(b), timeout: TIMEOUT }); d.set(F.parseBulk(r.raw ?? r).data, b.at); } catch (err) {
    if (err.cancelled) throw err;
    throw new Error(`No answer from the DTX-PRO. Check the connection to its USB or MIDI port. (${err.message})`);
  }
}
/** The name in a memory place; nothing is selected for it. */
async function readName(api, kind, i) { const r = await api.g.client.request(Uint8Array.from(askName(kind, i)), { match: (_m, raw) => nameIn(raw, kind, i) !== null, timeout: 1000 }); return nameIn(r.raw ?? r, kind, i); }
const NAMED = new WeakSet(); // ctx.data: the names of the user voices were read
/** The names of the user voices, once for each connection: the voice lists show them. */
async function readVoices(api) {
  const k = api.ctx.data; if (!k || NAMED.has(k)) return; NAMED.add(k);
  const names = userNames(api.ctx); try { for (let i = 0; i < USER_VOICES; i++) names.voices[i] = await readName(api, 'voices', i); } catch (err) { NAMED.delete(k); if (err.cancelled) throw err; }
}
async function read(api, key) {
  opened(api);
  const d = init(key); for (const b of F.KIND[key].blocks) await readBlock(api, b, d);
  if (key === 'kit') await readVoices(api);
  return keep(key, d);
}
const change = (a, ...v) => F.change({ deviceId: 0 }, a, v);
/** Kits by their place in one row: 70 preset, 200 user. */
const kitValue = (v) => (v < PRESETS ? [0, v] : [1 + Math.floor((v - PRESETS) / 100), (v - PRESETS) % 100]);
const select = { kit: (v) => change([0x6e, 0, 2], ...kitValue(v)), click: (v) => change([0x6e, 0, 0x0a], 0, v) };

// Some settings load others on the unit (the voices of an instrument, the settings of an effect): their blocks are read again.
const OPEN = new WeakMap(); // ctx.data -> { g, timers, waiting }
const opened = (api) => { if (api.g?.objectData && !OPEN.has(api.g.objectData)) OPEN.set(api.g.objectData, { g: api.g, timers: {}, waiting: {} }); };
async function readBlocks(o, key, blocks) {
  const { g } = o;
  if (blocks.size === F.KIND[key].blocks.length) return loadObject(g, g.def.objects.find((x) => x.key === key));
  const got = []; for (const b of blocks) { const part = new Uint8Array(b.at + b.len); await readBlock({ g, ctx: g.ctx }, b, part); got.push([b, part.subarray(b.at)]); }
  const d = Uint8Array.from(g.objectData[key]); for (const [b, part] of got) d.set(part, b.at); // (what was changed meanwhile stays)
  g.setObjectData(key, keep(key, d), { fromUnit: true });
}
function readAgain(ctx, [key, blocks]) {
  const o = OPEN.get(ctx?.data); if (!o || !o.g.objectData?.[key]) return;
  const set = (o.waiting[key] ??= new Set()); for (const b of blocks) set.add(b);
  clearTimeout(o.timers[key]);
  o.timers[key] = setTimeout(() => {
    o.waiting[key] = null; o.g.setBusy?.(1, 'Reading the unit');
    readBlocks(o, key, set).catch((err) => { if (!err?.cancelled) o.g.error?.(err, 'Read again'); }).finally(() => o.g.setBusy?.(0));
  }, 500);
  o.timers[key]?.unref?.();
}

// ---------------------------------------------------------------- objects
const whole = (key) => (d, ctx) => F.toMessages(key, ctx, d, null), sent = (key) => (key === 'kit' ? (d, ctx) => [...whole('kit')(d, ctx), ...kitAgain(d, ctx)] : whole(key));
function nameField(key, length, label) {
  const get = nameOf(key), set = setName(key);
  return { name: get, setName: set, nameField: { length, label, get, set, help: `${length} characters: letters, digits, signs and spaces.`, send: nameChanges(key) } };
}
function object(key, o) {
  const params = dtxParams(key), used = new Set(params.map((p) => p.section));
  return {
    key, size: F.KIND[key].size, cols: 3, init: () => init(key), params, generator: false,
    fetch: (api) => read(api, key),
    sendParam: (p, v, d, ctx) => { if (p.loads) readAgain(ctx, p.loads); if (p.alsoLoads) readAgain(ctx, p.alsoLoads); return sendParam(p, v, d, ctx); },
    toSyx: whole(key), fromSyx: (msgs) => { const x = F.objectsIn(msgs).find((q) => q.key === key); return x ? keep(key, x.data) : null; },
    receive: (raw, d) => (F.parseChange(raw) ? F.receive(key, raw, d) : null),
    ...o, sections: [...o.sections, { key: 'hidden', label: HIDDEN }].filter((s) => used.has(s.key) || s.key === o.kit?.section), groupInfo: { [HIDDEN]: HIDDEN_NOTE, ...o.groupInfo },
  };
}
const live = 'Live over MIDI: changes the one in use. Store it to keep it.', KEEPS = 'Live over MIDI. The unit keeps it by itself.';
const send = (key, what, seconds, memory = false) => ({ label: 'Send to DTX-PRO', title: `Send ${what} to the unit (about ${seconds} s)${memory ? '' : ': the one in use now, no memory is changed'}`, memory, build: sent(key) });
let PLAYS = new Map(); // what the Pads tab shows now
const byKey = new Map(), LAYER = { cat: '10', voice: '11', volume: '12', pan: '13', tune: '14', decay: '18', filter: '17' };
const kit = object('kit', {
  page: 'Kit', icon: '◍', label: 'Kit', autoLoad: true, sectionLabel: 'Page', ...nameField('kit', 12, 'Kit name'),
  sections: tabs(['keys', 'Pads'], ['pads', 'Instruments'], ...LAYERS.flatMap((l, i) => [[`layer${i}a`, `Layer ${l}`], [`layer${i}b`, `Layer ${l}: notes`]]), ['zones', 'Zones'], ['eq', 'EQ, compressor'], ['ins', 'Pad effects'], ['common', 'Kit'], ['ambience', 'Ambience'], ['fx1', 'Effect 1'], ['fx2', 'Effect 2'], ['master', 'Master']),
  kit: {
    section: 'keys', label: 'Pads', octave: -2, channel: () => LINE, playTitle: 'Plays the note on the unit (channel 10)',
    maps: (d) => { PLAYS = playsOf(d ?? init('kit')); return [{ key: 'pads', label: 'Pads', kit: { label: 'Pads', notes: [...PLAYS].sort((a, b) => a[1].first - b[1].first).map(([note, x]) => ({ note, label: x.texts.slice(0, 2).join(', '), title: x.texts.join(', ') })) } }]; },
    columns: [['cat', 'Category'], ['voice', 'Voice'], ['volume', 'Volume'], ['pan', 'Pan'], ['tune', 'Tune'], ['decay', 'Decay'], ['filter', 'Filter']].map(([key, label]) => ({ key, label })),
    param: (_m, col, note) => { const x = PLAYS.get(note); return x ? byKey.get(`z${x.first}_170000_${LAYER[col]}`) ?? null : null; },
    note: 'Layer A of each zone, by the note it plays. The other layers: Layer B, C and D.',
  },
  category: () => 'drums', patchKinds: ['rhythm'], toCommon, fromCommon, note: live, sendAll: send('kit', 'the whole kit', 4),
  slots: {
    label: 'Kit', banks: [[0, 'Preset'], [1, 'User']], count: (b) => (b ? USER_KITS : PRESETS), slotLabel: (_b, i) => n3(i + 1), name: nameOf('kit'), namesOnOpen: false, writable: (b) => b === 1,
    names: (b) => (b ? null : KITS), recall: (b, i) => [select.kit(b ? PRESETS + i : i)],
    fetch: async (api, b, i) => { await api.send([select.kit(b ? PRESETS + i : i)]); return read(api, 'kit'); },
    fetchName: (api, b, i) => (b ? readName(api, 'kits', i) : KITS[i]),
    store: (_b, i, ctx, d) => [...sent('kit')(d, ctx), storeAs('kits', i)],
    note: () => 'Reading a kit selects it on the unit: store what you changed first. Reading the names selects nothing.',
  },
});
for (const p of kit.params) byKey.set(p.key, p);
const trigger = object('trigger', {
  page: 'Trigger', icon: '⇥', label: 'Trigger setup', sectionLabel: 'Page', mainlib: false, ...nameField('trigger', 14, 'Setup name'), sections: tabs(['inputs', 'Inputs'], ['crosstalk', 'Crosstalk']),
  note: 'Live over MIDI: the setup in use. Store it on the Files page; the unit loads setups on its own Trigger page. A pad type loads its start values.', sendAll: send('trigger', 'the whole setup', 0.5),
});
const click = object('click', {
  page: 'Click', icon: '▶', label: 'Click set', mainlib: false, ...nameField('click', 10, 'Click set name'), sections: tabs(['click', 'Click']), note: live, sendAll: send('click', 'the click set', 0.1),
  slots: {
    label: 'Click set', banks: [[0, 'User']], count: () => USER_CLICKS, slotLabel: (_b, i) => n2(i + 1), name: nameOf('click'), writable: () => true, recall: (_b, i) => [select.click(i)],
    fetch: async (api, _b, i) => { await api.send([select.click(i)]); return read(api, 'click'); }, fetchName: (api, _b, i) => readName(api, 'clicks', i), store: (_b, i, ctx, d) => [...whole('click')(d, ctx), storeAs('clicks', i)],
  },
});
const system = object('system', {
  page: 'Settings', icon: '⚙', label: 'Settings', mainlib: false, sections: tabs(['common', 'Settings'], ['outputs', 'Inputs, outputs'], ['functions', 'Pad functions'], ['eq', 'EQ'], ['recorder', 'Recorder']), groupInfo: { 'Master EQ': { envelope: false } },
  note: KEEPS, sendAll: send('system', 'all settings', 0.7, true),
});
const training = object('training', { page: 'Training', icon: '♫', label: 'Training', mainlib: false, sections: tabs(['training', 'Training']), note: KEEPS, sendAll: send('training', 'the training settings', 0.2, true) });
const now = object('now', { page: 'Selected', icon: '▷', label: 'What is selected', mainlib: false, noDump: true, sections: tabs(['now', 'Selected']), note: 'Live over MIDI: the kit, click set, song and tempo of the unit.' });

/** Many equal cards of a tab as one table. */
const rows = (o, section, names, title, head, note) => { const s = o.sections.find((x) => x.key === section), set = new Set(names); s.rows = { match: { test: (g) => set.has(g) }, title, head, ...(note ? { note } : {}) }; };
rows(kit, 'pads', PAD_NAMES, 'Instruments of the pads', 'Pad', 'An instrument puts its voices on the zones of the pad (layers A to D).'); rows(kit, 'zones', ZONES, 'How the layers of each zone play', 'Zone'); rows(kit, 'eq', PAD_NAMES, 'EQ, transient and compressor of each pad', 'Pad');
LAYERS.forEach((l, i) => { rows(kit, `layer${i}a`, ZONES, `Layer ${l}`, 'Zone'); rows(kit, `layer${i}b`, ZONES, `Layer ${l}: velocity, notes`, 'Zone', 'The unit sends and plays these notes. Gate time: how long a note is held.'); });
rows(trigger, 'inputs', PAD_NAMES, 'Trigger inputs', 'Input'); rows(trigger, 'crosstalk', PAD_NAMES, 'Crosstalk: how much each input is held back by the others', 'Input'); rows(click, 'click', CLICK_NOTES, 'Sounds', 'Beat'); rows(system, 'outputs', OUTPUTS, 'Where each input goes', 'Input'); rows(system, 'functions', ZONES, 'Pad functions', 'Zone');

// ---------------------------------------------------------------- dumps
const TITLE = { trigger: 'Trigger setup', click: 'Click set', system: 'Settings', training: 'Training', kit: 'Current kit' };
const blocksStep = (key, label, more) => {
  const blocks = F.KIND[key].blocks, size = blocks.reduce((n, b) => n + b.len + 21, 0);
  return { label, seconds: size / 3000, retry: 1, timeout: TIMEOUT, expect: blocks.length, accept: (raw) => { const x = F.parseBulk(raw); return !!x && F.KIND[key].by.has(x.addr.join()); }, ...more, bytes: (ctx) => [...(more.first ?? []), ...blocks.map((b) => F.ask(ctx, b.addr))] };
};
/** A message that selects a kit or a click set: [object, place in one row]. */
const selected = (m) => { const x = F.parseChange(m); if (!x || x.addr[0] !== 0x6e) return null; const v = x.bytes; return x.addr[2] === 2 ? ['kit', v[0] ? PRESETS + 100 * (v[0] - 1) + v[1] : v[1]] : x.addr[2] === 0x0a ? ['click', v[1]] : null; };
const steps = ['system', 'training', 'trigger', 'click'].map((key) => blocksStep(key, TITLE[key], { group: 'Settings and setups in use', entry: 'Settings and setups' }));
steps.push(blocksStep('kit', 'Current kit', { group: 'Current kit', entry: 'Current kit' }));
const memory = (key, label, from, count, text) => { for (let i = 0; i < count; i++) steps.push(blocksStep(key, `${label} ${text(i)}`, { group: `${label} (selects each one${label === 'User kits' ? '; without user waves: they are on the Files page' : ''})`, optional: true, entry: label, first: [select[key](from + i)], record: (m) => !!selected(m) })); };
memory('kit', 'User kits', PRESETS, USER_KITS, (i) => n3(i + 1)); memory('click', 'Click sets', 0, USER_CLICKS, (i) => n2(i + 1)); memory('kit', 'Preset kits', 0, PRESETS, (i) => n3(i + 1));

const keyOf = (a) => Object.keys(F.KIND).find((k) => F.KIND[k].by.has(a.join()));
function libraryItems(msgs) {
  const out = []; let place = null, cur = null;
  msgs.forEach((m, i) => {
    const s = selected(m); if (s) { place = s; cur = null; return; }
    const x = F.parseBulk(m), key = x && keyOf(x.addr);
    if (!key) { cur = null; out.push({ key: `other-${i}`, label: parseApp(m) ? 'Message of the app' : 'Other message', name: '', object: null, msgs: [m] }); return; }
    if (!cur || cur.object !== key || cur.seen.has(x.addr.join())) {
      const at = place?.[0] === key ? place[1] : null; place = null;
      cur = { key: `${key}-${i}`, object: key, label: TITLE[key] ?? 'What is selected', name: '', msgs: [], seen: new Set() }; out.push(cur);
      if (at !== null) { const [bank, slot] = key === 'kit' ? [at < PRESETS ? 0 : 1, at < PRESETS ? at : at - PRESETS] : [0, at]; Object.assign(cur, { bank, slot, key: `${key}-${bank}-${slot}`, label: key === 'kit' ? `Kit ${bank ? 'U' : 'P'}${n3(slot + 1)}` : `Click set ${n2(slot + 1)}` }); }
    }
    cur.msgs.push(m); cur.seen.add(x.addr.join());
  });
  for (const it of out) { const o = ['kit', 'trigger', 'click'].includes(it.object) && F.objectsIn(it.msgs)[0]; if (o) it.name = nameOf(it.object)(o.data); delete it.seen; }
  return out;
}
const known = (a) => Object.values(F.KIND).some((k) => k.blocks.some((b) => b.addr[0] === a[0] && b.addr[1] === a[1] && a[2] >= b.addr[2] && a[2] < b.addr[2] + b.len));
const isOwn = (raw) => { const x = F.parseBulk(raw) ?? F.parseChange(raw); return !!x && (known(x.addr) || !!parseApp(raw)); };
const appCommand = (raw) => { const m = parseApp(raw); return m ? `${m.a}.${m.b}` : null; };

const def = {
  coverage: 'Edits kits (14 pads, 33 zones with four layers, EQ, compressor and effect of each pad, ambience, effects), the trigger setup, click sets, all settings and training live over MIDI; stores kits and click sets. The trigger setup is stored as the user setup; the unit loads setups itself. User waves (WAV) both ways; everything, all kits, or a kit with its waves as files. Checked with its program 2.10 in an emulator, not on a unit.',
  sysex: { manufacturer: [0x43], deviceIdDefault: 0 }, defaultChannel: LINE, minGap: 2, identity: { family: [0, 0x41], member: [0x5d, 6] },
  gapAfter: (raw) => (appCommand(raw) === '3.1' ? 1000 : raw[0] === 0xf0 && raw[1] === 0x43 && selected(raw) ? 200 : 0), // (estimates: the emulator has no clock)
  // Of the messages of the app only names, version and "store" go out here; transfers go from the Files page.
  skipOnSend: (raw) => { const c = appCommand(raw); return c && !['0.16', '0.18', '3.1'].includes(c) ? X.BLOCKED.includes(c) ? 'a message of the app that this editor does not send' : 'a file transfer: use the Files page' : null; },
  recognise: isOwn, isOwn, isRequest: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && [0x20, 0x30].includes(raw[2] & 0xf0) && raw[3] === 0x7f && raw[4] === 0x1d, simulate,
  requests: [['kit', 'Kit name and settings'], ['trigger', 'Trigger setup'], ['click', 'Click set'], ['system', 'Settings'], ['now', 'What is selected']].map(([key, label]) => ({ label, bytes: (ctx) => F.ask(ctx, F.KIND[key].blocks[0].addr) })),
  fullDump: steps, libraryItems, objects: [kit, trigger, click, now, system, training], format: F,
  pages: [{ key: 'dtxpro-files', label: 'Files', icon: '🗎', view: filesPage }],
  files: [{
    kind: 'yamaha-dtxpro-file', label: 'DTX-PRO file', accept: ACCEPT, ext: ACCEPT,
    identify: (bytes) => { if (X.kindOf(bytes) === null) return null; try { const f = X.readFile(bytes); return { name: f.kind === X.ONE_KIT ? nameOf('kit')(f.kits[0].data) : `DTX-PRO ${X.KINDS[f.kind][1]}`, notes: [[f.kits, 'kits'], [f.waves, 'waves']].filter(([l]) => l.length).map(([l, w]) => `${l.length} ${w}`).join(', ') }; } catch { return null; } },
    patches: (bytes) => { try { return X.readFile(bytes).kits.map((k) => ({ object: 'kit', name: nameOf('kit')(k.data), data: k.data })); } catch { return []; } },
    actions: [{ label: 'Open', title: 'On the Files page', run: (api, e) => { openFile(api.g, Uint8Array.from(e.bytes), e.name); location.hash = '#/yamaha-dtxpro/dtxpro-files'; } }],
  }],
  midiNotes: ['When a kit is chosen on the unit, it sends on channel 10: bank select 125 / 0 (preset), 1 or 2 (user) (CC 0, CC 32), then the program change.', 'Notes on channel 10 play the kit: each layer has its own notes and channel.'],
};
export default def;
export const _test = { IDENTITY, select, selected, OPEN, padAt, layerAt, padOf, kitName };
