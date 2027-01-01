// Yamaha DTX502 (drum trigger module, 2012) with operating system 1.30: kits, trigger setups, click sets, settings and what is selected live over MIDI;
// waves, songs, kits with what they use and the whole memory as files on their page. Everything here is from its own program, run in an emulator
// (docs/devices/yamaha-dtx502.md).
//
// The blocks read and change what plays now. Kits, trigger setups and click sets are selected and stored by messages of the group 78; one more message
// makes the unit write its memory (as its own STORE does).
import { F, NAME, CLICK_NAME, dtxParams, sendParam, init, keep, nameOf, setName, nameChanges, playsOf, userNames } from './yamaha-dtx502-params.js';
import { SOURCES, INPUTS, HIDDEN, CLICK_SOUNDS, USER_TRIGGERS, USER_SONGS, USER_CLICKS, PRESET_KITS, WAVES, upTo, n2 } from './yamaha-dtx502-labels.js';
import { KITS, TRIGGERS, TRIGGER_NUMBERS } from './yamaha-dtx502-map.js';
import { loadObject } from '../generic/objects.js';
import { toCommon, fromCommon } from './yamaha-dtx502-translate.js';
import { simulate, IDENTITY } from './yamaha-dtx502-sim.js';
import { filesPage, openFile, saveKitFile, ACCEPT } from './yamaha-dtx502-ui.js';
import * as X from './yamaha-dtx502-files.js';

const ID = 'yamaha-dtx502', TIMEOUT = 3000, LINE = 9; // LINE: the channel that plays the pads
const tabs = (...list) => list.map(([key, label]) => ({ key, label })), HIDDEN_NOTE = { envelope: false, note: 'The DTX502 keeps these values, but no page of it shows them. They are not in the manual.' };

// ---------------------------------------------------------------- reading
const answers = (b) => (_m, raw) => { const x = F.parseBulk(raw); return !!x && x.addr.join() === b.addr.join() && x.data.length === b.len; };
async function readBlock(api, b, d) {
  try { const r = await api.g.client.request(Uint8Array.from(F.ask(api.ctx, b.addr)), { match: answers(b), timeout: TIMEOUT }); d.set(F.parseBulk(r.raw ?? r).data, b.at); } catch (err) {
    if (err.cancelled) throw err;
    throw new Error(`No answer from the DTX502. Check the connection to its MIDI or USB port. (${err.message})`);
  }
}
const NAMED = new WeakSet(); // ctx.data: the names of the user waves and songs were read
/** The names of the user waves and songs, once for each connection: the lists of the pages show them. */
async function readNames(api) {
  const k = api.ctx.data; if (!k || NAMED.has(k)) return; NAMED.add(k);
  const names = userNames(api.ctx), one = async (h, no) => { const r = await api.g.client.request(Uint8Array.from(X.askName(api.ctx, h, no)), { match: (_m, raw) => !!X.nameIn(raw, h, no), timeout: 1000 }); const x = X.nameIn(r.raw ?? r, h, no); return x?.size ? X.plainName(x.name) : ''; };
  try { for (let i = 0; i < WAVES; i++) names.waves[i] = await one(0x7a, i); for (let i = 0; i < USER_SONGS[1]; i++) names.songs[USER_SONGS[0] + i] = await one(0x79, USER_SONGS[0] + i); } catch (err) { NAMED.delete(k); if (err.cancelled) throw err; }
}
async function read(api, key) {
  opened(api);
  const d = init(key); for (const b of F.KIND[key].blocks) await readBlock(api, b, d);
  if (key === 'kit' || key === 'songs') await readNames(api);
  return keep(key, d);
}
const change = (a, ...v) => F.change({ deviceId: 0 }, a, v);
const select = { kit: (v) => change([0x7e, 0, 1], v), trigger: (v) => change([0x7e, 0, 3], v), click: (v) => change([0x7e, 0, 6], v) };
const STORE = { kit: 9, trigger: 0x0a, click: 0x0b }, store = (key, v) => change([0x78, 0, STORE[key]], v), KEEP = change([0x78, 0, 0x0c], 0);

// Some settings load others on the unit (the voices of a voice set, the trigger setup of a kit): those are read again.
const OPEN = new WeakMap(); // ctx.data -> { g, timers }
const opened = (api) => { if (api.g?.objectData && !OPEN.has(api.g.objectData)) OPEN.set(api.g.objectData, { g: api.g, timers: {} }); };
function readAgain(ctx, key) {
  const o = OPEN.get(ctx?.data); if (!o || !o.g.objectData?.[key]) return;
  clearTimeout(o.timers[key]);
  o.timers[key] = setTimeout(() => {
    o.g.setBusy?.(1, 'Reading the unit');
    loadObject(o.g, o.g.def.objects.find((x) => x.key === key)).catch((err) => { if (!err?.cancelled) o.g.error?.(err, 'Read again'); }).finally(() => o.g.setBusy?.(0));
  }, 500);
  o.timers[key]?.unref?.();
}

// ---------------------------------------------------------------- objects
const whole = (key) => (d, ctx) => F.toMessages(key, ctx, d, null);
function nameField(key, length, label) {
  const get = nameOf(key), set = setName(key);
  return { name: get, setName: set, nameField: { length, label, get, set, help: `${length} characters: letters, digits, signs and spaces.`, send: nameChanges(key) } };
}
function object(key, o) {
  const params = dtxParams(key), used = new Set(params.map((p) => p.section));
  return {
    key, size: F.KIND[key].size, cols: 3, init: () => init(key), params, generator: false,
    fetch: (api) => read(api, key),
    sendParam: (p, v, d, ctx) => { for (const k of p.loads ?? []) readAgain(ctx, k); return sendParam(p, v, d, ctx); },
    toSyx: whole(key), fromSyx: (msgs) => { const x = F.objectsIn(msgs).find((q) => q.key === key); return x ? keep(key, x.data) : null; },
    receive: (raw, d) => (F.parseChange(raw) ? F.receive(key, raw, d) : null),
    ...o, sections: o.sections.filter((s) => used.has(s.key) || s.key === o.kit?.section), groupInfo: { [HIDDEN]: HIDDEN_NOTE, ...o.groupInfo },
  };
}
const live = 'Live over MIDI: changes the one in use. Store it to keep it.';
const send = (key, what, seconds) => ({ label: 'Send to DTX502', title: `Send ${what} to the one in use now (about ${seconds} s); no memory is changed`, memory: false, build: whole(key) });
/** The memory places of a kind: selected to be read, stored with what plays now. */
function slots(key, label, { banks, count, first, text, names, user }) {
  const no = (b, i) => first(b, i);
  return {
    label, banks, count, slotLabel: (b, i) => text(no(b, i)), name: nameOf(key), namesOnOpen: false, namesSwitch: true, writable: (b) => b === user,
    ...(names ? { names: (b) => (b === user ? null : names) } : {}), // (those of the presets are known: reading them would select each one)
    recall: (b, i) => [select[key](no(b, i))],
    fetch: async (api, b, i) => { await api.send([select[key](no(b, i))]); return read(api, key); },
    fetchName: async (api, b, i) => { await api.send([select[key](no(b, i))]); const d = init(key); await readBlock(api, F.KIND[key].blocks[0], d); return nameOf(key)(d); },
    store: (b, i, ctx, d) => [...whole(key)(d, ctx), store(key, no(b, i)), KEEP],
    note: () => 'Reading one, or its name, selects it on the unit: store what you changed first. After a store the unit writes its memory for some seconds: do not switch it off.',
  };
}
let PLAYS = new Map(); // what the Pads tab shows now
const byKey = new Map(), LAYER = { cat: '00', voice: '01', volume: '02', pan: '03', tune: '04', decay: '07', cutoff: '06' };
const kit = object('kit', {
  page: 'Kit', icon: '◍', label: 'Kit', autoLoad: true, sectionLabel: 'Page', ...nameField('kit', NAME, 'Kit name'),
  sections: tabs(['keys', 'Pads'], ['inputs', 'Voice sets'], ['layer1', 'Layer 1'], ['layer2', 'Layer 2'], ['sources', 'Layers'], ['common', 'Kit'], ['channels', 'MIDI channels']),
  kit: {
    section: 'keys', label: 'Pads', octave: -2, channel: () => LINE, playTitle: 'Plays the note on the unit (channel 10)',
    maps: (d) => { PLAYS = playsOf(d ?? init('kit')); return [{ key: 'pads', label: 'Pads', kit: { label: 'Pads', notes: [...PLAYS].sort((a, b) => a[1].first[0] - b[1].first[0]).map(([note, x]) => ({ note, label: x.texts.slice(0, 2).join(', '), title: x.texts.join(', ') })) } }]; },
    columns: [['cat', 'Category'], ['voice', 'Voice'], ['volume', 'Volume'], ['pan', 'Pan'], ['tune', 'Tune'], ['decay', 'Decay'], ['cutoff', 'CutOffFreq']].map(([key, label]) => ({ key, label })),
    param: (_m, col, note) => { const x = PLAYS.get(note); return x ? byKey.get(`v${2 * x.first[0]}_170000_${LAYER[col]}`) ?? null : null; },
    note: 'Layer 1 of each pad, by the note it plays. The other layer: Layer 2. Pads without a layer are not here: Layers page.',
  },
  category: () => 'drums', patchKinds: ['rhythm'], toCommon, fromCommon, note: live, sendAll: send('kit', 'the whole kit', 1),
  slots: slots('kit', 'Kit', { banks: [[0, 'Preset'], [1, 'User']], count: () => 50, first: (b, i) => (b ? PRESET_KITS : 0) + i, text: (v) => n2(v + 1), names: KITS.slice(0, PRESET_KITS), user: 1 }),
  actions: [{ label: 'Save as file', title: 'For the Files page of this editor. Without waves and songs: read the kit there for those', run: (api) => saveKitFile(api) }],
});
for (const p of kit.params) byKey.set(p.key, p);
const trigger = object('trigger', {
  page: 'Trigger', icon: '⇥', label: 'Trigger setup', sectionLabel: 'Page', mainlib: false, ...nameField('trigger', NAME, 'Setup name'), sections: tabs(['pads', 'Inputs'], ['hidden', HIDDEN]),
  note: live, sendAll: send('trigger', 'the whole setup', 0.2),
  slots: slots('trigger', 'Trigger setup', { banks: [[0, 'Preset'], [1, 'User']], count: (b) => (b ? USER_TRIGGERS[1] : 17), first: (b, i) => (b ? USER_TRIGGERS[0] + i : TRIGGER_NUMBERS.indexOf(i + 1)), text: (v) => n2(TRIGGER_NUMBERS[v]), names: upTo(17, (i) => TRIGGERS[TRIGGER_NUMBERS.indexOf(i + 1)]), user: 1 }),
});
const click = object('click', {
  page: 'Click', icon: '▶', label: 'Click set', mainlib: false, ...nameField('click', CLICK_NAME, 'Click set name'), sections: tabs(['click', 'Click']), note: live, sendAll: send('click', 'the click set', 0.1),
  slots: slots('click', 'Click set', { banks: [[0, 'User']], count: () => USER_CLICKS, first: (_b, i) => i, text: (v) => n2(v + 1), user: 0 }),
});
const system = object('system', {
  page: 'Settings', icon: '⚙', label: 'Settings', mainlib: false, sections: tabs(['common', 'Settings'], ['pads', 'Pad functions'], ['eq', 'Master EQ'], ['training', 'Training'], ['hidden', HIDDEN]), groupInfo: { 'Master EQ': { envelope: false } },
  note: 'Live over MIDI. "Keep" makes the unit write its memory, as its own STORE does.', sendAll: { label: 'Send to DTX502', title: 'Send all settings', memory: true, build: whole('system') },
  actions: [{ label: 'Keep', title: 'The unit writes its memory: the settings stay when it is switched off. This takes some seconds', run: async (api) => { await api.send([KEEP]); api.toast?.('The DTX502 saves. Do not switch it off while its display says so.', 'good', 5000); } }],
});
const now = object('now', {
  page: 'Selected', icon: '▷', label: 'What is selected', mainlib: false, noDump: true, sections: tabs(['now', 'Selected'], ['hidden', HIDDEN]), note: 'Live over MIDI: the kit, trigger setup, song and click of the unit, its tempo, and what is muted.',
});
const songs = object('songs', { page: 'Song loops', icon: '↻', label: 'Song loops', mainlib: false, sections: tabs(['songs', 'Songs']), note: 'Live over MIDI: which songs start again at their end.' });
const effects = object('effects', {
  page: 'Effects', icon: '≋', label: 'Effects', mainlib: false, sections: tabs(['effects', 'Effects']), sendAll: send('effects', 'the effects', 0.1),
  note: 'Not in the manual, and no page of the unit shows them: the effects of its sound generator, by number. The unit takes them live and forgets them at power off. The reverb of a kit: RevType on the Kit page.',
});
const HELP = { '000000_15': 'Off: notes on channel 10 do not play.', '000000_18': 'Notes that come in work as hits on the pads. Not in the manual.', '000000_1e': 'Not in the manual.', '000000_09': 'As CC 4. Not in the manual.', '000000_3f': 'Not in the manual.', '000000_3d': 'Not in the manual.', '000000_3e': 'Not in the manual.', '000000_16': 'Off: program changes do not select kits.' };
for (const p of system.params) if (HELP[p.key]) p.help = HELP[p.key];

/** Many equal cards of a tab as one table. */
const rows = (o, section, names, title, head, note) => { const s = o.sections.find((x) => x.key === section), set = new Set(names); s.rows = { match: { test: (g) => set.has(g) }, title, head, ...(note ? { note } : {}) }; };
rows(kit, 'inputs', INPUTS, 'Voice sets of the pads', 'Pad', 'A voice set puts its voices on the zones of the pad (Layer 1 and Layer 2).'); rows(kit, 'sources', SOURCES, 'How the layers of each pad play', 'Pad', 'Three and four layers are for the snare: the snare zones "snares off" hold layers 3 and 4.');
for (const l of [1, 2]) rows(kit, `layer${l}`, SOURCES, `Layer ${l}`, 'Pad'); rows(kit, 'channels', upTo(16, (i) => `Channel ${i + 1}`), 'Sent when the kit is selected', 'Channel');
rows(trigger, 'pads', INPUTS, 'Trigger inputs', 'Input'); rows(trigger, 'hidden', INPUTS, HIDDEN, 'Input', HIDDEN_NOTE.note); rows(system, 'pads', SOURCES, 'Pad functions', 'Pad'); rows(click, 'click', CLICK_SOUNDS, 'Sounds', 'Sound'); rows(songs, 'songs', songs.params.map((p) => p.group), 'Song loops', 'Song');

// ---------------------------------------------------------------- dumps, files
const TITLE = { trigger: 'Trigger setup', click: 'Click set', system: 'Settings', effects: 'Effects', songs: 'Song loops', kit: 'Current kit' };
const isSelect = (b) => b[0] === 0xf0 && b[1] === 0x43 && (b[2] & 0xf0) === 0x10 && b[5] === 0x7e && [1, 3, 6].includes(b[7]);
const blocksStep = (key, label, more) => {
  const blocks = F.KIND[key].blocks, size = blocks.reduce((n, b) => n + b.len + 21, 0);
  return { label, seconds: size / 3000, retry: 1, timeout: TIMEOUT, expect: blocks.length, accept: (raw) => { const x = F.parseBulk(raw); return !!x && F.KIND[key].by.has(x.addr.join()); }, ...more, bytes: (ctx) => [...(more.first ?? []), ...blocks.map((b) => F.ask(ctx, b.addr))] };
};
const steps = ['system', 'songs', 'effects', 'trigger', 'click'].map((key) => blocksStep(key, TITLE[key], { group: 'Settings and setups in use', entry: 'Settings and setups' }));
steps.push(blocksStep('kit', 'Current kit', { group: 'Current kit', entry: 'Current kit' }));
const memory = (key, label, from, count, text) => { for (let i = 0; i < count; i++) steps.push(blocksStep(key, `${label} ${text(from + i)}`, { group: `${label} (selects each one)`, optional: true, entry: label, first: [select[key](from + i)], record: isSelect })); };
memory('kit', 'User kits', PRESET_KITS, 50, (v) => n2(v + 1)); memory('trigger', 'User trigger setups', ...USER_TRIGGERS, (v) => n2(TRIGGER_NUMBERS[v])); memory('click', 'Click sets', 0, USER_CLICKS, (v) => n2(v + 1)); memory('kit', 'Preset kits', 0, PRESET_KITS, (v) => n2(v + 1));

const OF = { 1: 'kit', 3: 'trigger', 6: 'click' };
/** The place of a selected number in the lists of its page: [bank, slot]. */
const placeOf = { kit: (v) => [v >= PRESET_KITS ? 1 : 0, v % 50], trigger: (v) => (v >= USER_TRIGGERS[0] && v < 30 ? [1, v - USER_TRIGGERS[0]] : [0, TRIGGER_NUMBERS[v] - 1]), click: (v) => [0, v] };
function libraryItems(msgs) {
  const out = []; let place = null, cur = null;
  msgs.forEach((m, i) => {
    if (isSelect(m)) { place = [OF[m[7]], m[8]]; cur = null; return; }
    const x = F.parseBulk(m), key = x && Object.keys(F.KIND).find((k) => F.KIND[k].by.has(x.addr.join()));
    if (!key) { cur = null; out.push({ key: `other-${i}`, label: X.parse(m) ? 'File transfer' : 'Other message', name: '', object: null, msgs: [m] }); return; }
    if (!cur || cur.object !== key || cur.seen.has(x.addr.join())) {
      const at = place?.[0] === key ? place[1] : null; place = null;
      cur = { key: `${key}-${i}`, object: key, label: TITLE[key] ?? 'What is selected', name: '', msgs: [], seen: new Set() }; out.push(cur);
      if (at !== null) { const [bank, slot] = placeOf[key](at); Object.assign(cur, { bank, slot, key: `${key}-${bank}-${slot}`, label: `${key === 'kit' ? 'Kit' : TITLE[key]} ${key === 'trigger' ? n2(TRIGGER_NUMBERS[at]) : n2(at + 1)}` }); }
    }
    cur.msgs.push(m); cur.seen.add(x.addr.join());
  });
  for (const it of out) { if (STORE[it.object]) { const o = F.objectsIn(it.msgs)[0]; if (o) it.name = nameOf(it.object)(o.data); } delete it.seen; }
  return out;
}
const known = (a) => Object.values(F.KIND).some((k) => k.blocks.some((b) => b.addr[0] === a[0] && b.addr[1] === a[1] && a[2] >= b.addr[2] && a[2] < b.addr[2] + b.len));
const isOwn = (raw) => { const x = F.parseBulk(raw) ?? F.parseChange(raw); return !!x && (known(x.addr) || !!X.parse(raw)); };
const patches = (bytes) => X.readFile(bytes).kits.map((k) => ({ object: 'kit', name: nameOf('kit')(k.data), data: k.data }));

const def = {
  coverage: 'Edits kits (all 29 pad zones with two layers, voice sets, MIDI channels), trigger setups, click sets and all settings live over MIDI, and stores them. Waves (WAV) and songs (MIDI files) into the unit; kits with what they use and the whole memory as files. Checked with OS 1.30 in an emulator, not on a unit.',
  sysex: { manufacturer: [0x43], deviceIdDefault: 0 }, defaultChannel: LINE, minGap: 2, identity: { family: [0, 0x41], member: [0x4b, 6] },
  // The memory is written with the interrupts off (four blocks of 128 KB): what comes meanwhile is lost. The time is an estimate from the size.
  gapAfter: (raw) => (raw[0] === 0xf0 && raw[1] === 0x43 && raw[2] >> 4 === 1 && raw[4] === 0x18 && raw[5] === 0x78 && raw[7] === 0x0c ? 8000 : isSelect(raw) ? 100 : 0),
  // The transfers that delete (group 64, 03) and that write the whole memory do not go out by themselves.
  skipOnSend: (raw) => (X.parse(raw) ? 'a file transfer: use the Files page' : null),
  recognise: isOwn, isOwn, isRequest: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && [0x20, 0x30].includes(raw[2] & 0xf0) && raw[3] === 0x7f && raw[4] === 0x18, simulate,
  requests: [['kit', 'Kit name and settings'], ['trigger', 'Trigger setup'], ['click', 'Click set'], ['system', 'Settings'], ['now', 'What is selected']].map(([key, label]) => ({ label, bytes: (ctx) => F.ask(ctx, F.KIND[key].blocks[0].addr) })),
  fullDump: steps, libraryItems, objects: [kit, trigger, click, now, songs, system, effects], format: F,
  pages: [{ key: 'dtx502-files', label: 'Files', icon: '🗎', view: filesPage }],
  files: [{
    kind: `${ID}-file`, label: 'DTX502 file', accept: ACCEPT, ext: ACCEPT,
    identify: (bytes) => { const k = X.kindOf(bytes); if (!k) return null; try { const f = X.readFile(bytes); return { name: k === 'kit' ? nameOf('kit')(f.kits[0].data) : 'DTX502 memory', notes: [[f.kits, 'kits'], [f.waves, 'waves'], [f.songs, 'songs']].filter(([l]) => l.length).map(([l, w]) => `${l.length} ${w}`).join(', ') }; } catch { return null; } },
    patches: (bytes) => { try { return patches(bytes); } catch { return []; } },
    actions: [{ label: 'Open', title: 'On the Files page', run: (api, e) => { openFile(api.g, Uint8Array.from(e.bytes), e.name); location.hash = `#/${ID}/dtx502-files`; } }],
  }],
  midiNotes: ['Kits, on channel 10: bank select 125 / 1 (CC 0, CC 32), then program change 1 to 100 (50 preset, 50 user).', 'Notes on channel 10 play the kit: each layer has its own note and channel.', 'The DTX502 answers every device number.'],
};
export default def;
export const _test = { IDENTITY, select, store, KEEP };
