// Yamaha DTX900 / DTX900M (drum trigger module, 2009) with operating system 1.10: kits, trigger setups, chains, click and utility live over MIDI; its files
// (kits, triggers, chains, songs, user voices ...) on their page. Everything here is from its own program, run in an emulator (docs/devices/yamaha-dtx900.md).
//
// Only what plays now can be read and written over MIDI, block by block without header messages. A kit of the memory is selected (bank select 125, program
// change on channel 10) and read; storing is done on the unit.
import { F, KEYS, KITS, CHAIN_NAME, FIRST_NOTE, keyName, playsOf, dtxParams, sendParam, init, keep } from './yamaha-dtx900-params.js';
import { SOURCES, INPUTS, HIDDEN, KIT_BANKS, upTo, n2 } from './yamaha-dtx900-labels.js';
import * as MAP from './yamaha-dtx900-map.js';
import { loadObject } from '../generic/objects.js';
import { toCommon, fromCommon } from './yamaha-dtx900-translate.js';
import { simulate, IDENTITY } from './yamaha-dtx900-sim.js';
import { stackPage } from './yamaha-dtx900-stack.js';
import { filesPage, openFile, saveKitFile } from './yamaha-dtx900-ui.js';
import { ACCEPT, KINDS, kindOf, readFile, dataOf } from './yamaha-dtx900-files.js';

const ID = 'yamaha-dtx900', TIMEOUT = 3000, LINE = 9, PORT = 0x29, NUMBER = 0x2c; // LINE: the channel that plays the pads and selects the kits
const tabs = (...list) => list.map(([key, label]) => ({ key, label })), PLAIN = { envelope: false };
const HIDDEN_NOTE = { ...PLAIN, note: 'The DTX900 keeps these values, but no page of it shows them. They are not in the manual.' };

// ---------------------------------------------------------------- reading
const askFor = (ctx, b) => Uint8Array.from(F.ask(ctx, b.addr));
const answers = (b) => (_m, raw) => { const x = F.parseBulk(raw); return !!x && x.addr.join() === b.addr.join() && x.data.length === b.len; };
async function readBlock(api, b, d) {
  try { const r = await api.g.client.request(askFor(api.ctx, b), { match: answers(b), timeout: TIMEOUT }); d.set(F.parseBulk(r.raw ?? r).data, b.at); } catch (err) {
    if (err.cancelled) throw err;
    throw new Error(`No answer from the DTX900. Check UTILITY, MIDI: DeviceNo. and MIDI IN/OUT; Merge must be off. (${err.message})`);
  }
}
const KEPT = new WeakMap(); // objectData -> the MIDI connection and device number of the unit when its settings were read: a whole send leaves them
async function read(api, key) {
  opened(api);
  const d = init(key);
  for (const b of F.KIND[key].blocks) await readBlock(api, b, d);
  if (key === 'system') KEPT.set(api.ctx.data ?? api.g, [d[PORT], d[NUMBER]]);
  return d;
}
const recallKit = (bank, i) => [[0xb0 | LINE, 0, 125], [0xb0 | LINE, 32, bank], [0xc0 | LINE, i]];

// Some settings load others on the unit (the voices of a voice set, the values of an effect preset): those are read again.
const OPEN = new WeakMap(); // ctx.data -> { g, timers }
const opened = (api) => { if (api.g?.objectData && !OPEN.has(api.g.objectData)) OPEN.set(api.g.objectData, { g: api.g, timers: {} }); };
function readAgain(ctx, key) {
  const o = OPEN.get(ctx?.data);
  if (!o) return;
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
  const get = (d) => F.nameOf(key)(d).slice(0, length).trimEnd(), set = (d, t) => { const end = F.nameOf(key)(d).padEnd(12).slice(length); return F.setName(key)(d, String(t).padEnd(length).slice(0, length) + end); };
  return { name: get, setName: set, nameField: { length, label, get, set, help: `${length} characters: letters, digits, signs and spaces.`, send: F.nameChanges(key) } };
}
function object(key, o) {
  const params = dtxParams(key), used = new Set(params.map((p) => p.section));
  return {
    key, size: F.KIND[key].size, cols: 3, init: () => init(key), params, generator: false,
    fetch: (api) => read(api, key),
    sendParam: (p, v, d, ctx) => { if (p.loads) readAgain(ctx, key); return sendParam(p, v, d, ctx); },
    toSyx: whole(key), fromSyx: (msgs) => { const x = F.objectsIn(msgs).find((q) => q.key === key); return x ? keep(key, x.data) : null; },
    receive: (raw, d) => (F.parseChange(raw) ? F.receive(key, raw, d) : null),
    ...o, sections: o.sections.filter((s) => used.has(s.key) || s.key === o.kit?.section), groupInfo: { [HIDDEN]: HIDDEN_NOTE, ...o.groupInfo },
  };
}
const live = 'Live over MIDI: changes the one in use. Store it on the unit to keep it.';
const send = (key, what, seconds) => ({ label: 'Send to DTX900', title: `Send ${what} to the one in use now (about ${seconds} s); no memory is changed`, memory: false, build: whole(key) });

const byKey = new Map(), cell = { bank: '00', voice: '02', volume: '03', pan: '04', tune: '0a', rev: '05', cho: '06', vari: '07', cutoff: '0c', decay: '0f', group: '15' };
const kit = object('kit', {
  page: 'Kit', icon: '◍', label: 'Kit', autoLoad: true, sectionLabel: 'Page', ...nameField('kit', 12, 'Kit name'),
  sections: tabs(['keys', 'All keys'], ['sources', 'Pads'], ['inputs', 'Voice sets'], ['common', 'Kit'], ['effects', 'Effects'], ['channels', 'MIDI channels'], ...upTo(KEYS, (k) => [`k${k}`, `Key ${keyName(k)}`])),
  kit: {
    section: 'keys', label: 'Keys', octave: -2, channel: () => LINE, playTitle: 'Plays the key on the unit (channel 10)',
    maps: (d) => { const plays = playsOf(d); return [{ key: 'keys', label: 'Keys', kit: { label: 'Keys', notes: upTo(KEYS, (k) => ({ note: k + FIRST_NOTE, label: (plays.get(k + FIRST_NOTE) ?? []).slice(0, 2).join(', ') || '(no pad)', title: (plays.get(k + FIRST_NOTE) ?? []).join(', ') })) } }]; },
    columns: [['bank', 'Voice bank'], ['voice', 'Voice'], ['volume', 'Volume'], ['pan', 'Pan'], ['tune', 'Tuning'], ['rev', 'RevSend'], ['cho', 'ChoSend'], ['vari', 'VarSend'], ['cutoff', 'Cutoff'], ['decay', 'Decay'], ['group', 'AltGroup']].map(([key, label]) => ({ key, label })),
    param: (_m, col, note) => byKey.get(`k${note - FIRST_NOTE}_100000_${cell[col]}`) ?? null,
    note: 'The pads play these notes. Which pad plays which note: Pads tab, or the Stack / alternate page for more than one.',
  },
  category: () => 'drums', patchKinds: ['rhythm'], toCommon, fromCommon,
  groupInfo: Object.fromEntries(['EQ', 'Filter', 'EG', 'Velocity', 'Output', 'Hi-hat pedal'].map((g) => [g, PLAIN])),
  note: live, sendAll: send('kit', 'the whole kit', 4),
  slots: {
    label: 'Kit', banks: [[0, 'Preset'], [1, 'User'], [2, 'USB memory A'], [3, 'USB memory B'], [4, 'USB memory C'], [5, 'USB memory D']], count: () => KITS, slotLabel: (_b, i) => n2(i + 1), name: F.nameOf('kit'), writable: () => false, namesOnOpen: false, namesSwitch: true,
    recall: (b, i) => recallKit(b, i),
    fetch: async (api, b, i) => { await api.send(recallKit(b, i)); return read(api, 'kit'); },
    fetchName: async (api, b, i) => { await api.send(recallKit(b, i)); const d = init('kit'); await readBlock(api, F.KIND.kit.blocks[0], d); return F.nameOf('kit')(d); },
    note: () => 'Reading a kit or its name selects it on the unit: store an edited kit there first. The DTX900 takes no kit into a memory over MIDI: send it, then press STORE. Or put it into a file (Files page).',
  },
  actions: [{ label: 'Save as kit file', title: 'A .T3K file with this kit, for a USB memory. On the unit: FILE, LOAD, type Kit', run: (api) => saveKitFile(api) }],
});
for (const p of kit.params) byKey.set(p.key, p);
const trigger = object('trigger', {
  page: 'Trigger', icon: '⇥', label: 'Trigger setup', sectionLabel: 'Page', mainlib: false, ...nameField('trigger', 12, 'Setup name'), sections: tabs(['pads', 'Inputs'], ['hidden', 'Not on the display']),
  note: live, sendAll: send('trigger', 'the whole setup', 0.3),
});
const chain = object('chain', {
  page: 'Chain', icon: '⛓', label: 'Drum kit chain', mainlib: false, ...nameField('chain', CHAIN_NAME, 'Chain name'), sections: tabs(['steps', 'Steps']), note: live, sendAll: send('chain', 'the whole chain', 0.5),
});
const click = object('click', {
  page: 'Click', icon: '▶', label: 'Click set', mainlib: false, sections: tabs(['click', 'Click'], ['sounds', 'Sounds'], ['groove', 'Groove check'], ['hidden', 'Not on the display']),
  note: 'Live over MIDI. Tempo and beat are set on the unit: it sends and takes none of them. Store there to keep the changes.', sendAll: send('click', 'the click set', 0.1),
});
const system = object('system', {
  page: 'Utility', icon: '⚙', label: 'Utility', mainlib: false, sections: tabs(['common', 'Settings'], ['midi', 'MIDI'], ['pads', 'Pad functions'], ['master', 'Master EQ and effect'], ['aux', 'AUX IN']),
  groupInfo: { 'Master EQ': { ...PLAIN } }, note: 'Live over MIDI. Press STORE on the unit to keep the settings.',
  sendAll: { label: 'Send to DTX900', title: 'Send all settings, except MIDI IN/OUT and DeviceNo.', memory: true, build: (d, ctx) => { const o = Uint8Array.from(d), was = KEPT.get(ctx?.data); if (was) [o[PORT], o[NUMBER]] = was; return whole('system')(o, ctx); } },
});
const MIDI_HELP = { [`000000_${PORT.toString(16)}`]: 'Another connection than the one in use cuts this editor off.', [`000000_${NUMBER.toString(16)}`]: 'The editor must have the same number: Connect page.', '000000_22': 'Off: notes on channel 10 do not play.', '000000_25': 'Off: the editor cannot select kits.' };
for (const p of system.params) if (MIDI_HELP[p.key]) p.help = MIDI_HELP[p.key];

/** Many equal cards of a tab as one table. */
const table = (o, section, names, title, head, note) => { const s = o.sections.find((x) => x.key === section), set = new Set(names); s.rows = { match: { test: (g) => set.has(g) }, title, head, ...(note ? { note } : {}) }; };
table(kit, 'sources', SOURCES, 'What each pad does', 'Pad'); table(kit, 'inputs', INPUTS, 'Voice sets of the pads', 'Input', 'A voice set puts its voices on the keys that the pad plays.'); table(kit, 'channels', upTo(16, (i) => `Channel ${i + 1}`), 'Sent when the kit is selected', 'Channel');
table(trigger, 'pads', INPUTS, 'Trigger inputs', 'Input'); table(trigger, 'hidden', INPUTS, 'Not on the display', 'Input', HIDDEN_NOTE.note);
table(chain, 'steps', upTo(64, (i) => `Step ${i + 1}`), 'Steps', 'Step'); table(system, 'pads', SOURCES, 'Pad functions', 'Pad');

// ---------------------------------------------------------------- dumps, files
const group = { trigger: 'Trigger setup', chain: 'Drum kit chain', click: 'Click set', system: 'Utility' }, steps = [];
const blocksStep = (key, label, more) => {
  const blocks = F.KIND[key].blocks, size = blocks.reduce((n, b) => n + b.len + 21, 0);
  return { label, seconds: size / 3000, retry: 1, timeout: TIMEOUT, expect: blocks.length, accept: (raw) => { const x = F.parseBulk(raw); return !!x && F.KIND[key].by.has(x.addr.join()); }, ...more, bytes: (ctx) => [...(more.first ?? []), ...blocks.map((b) => F.ask(ctx, b.addr))] };
};
for (const key of ['system', 'trigger', 'chain', 'click']) steps.push(blocksStep(key, group[key], { group: `Current ${group[key].toLowerCase()}`, entry: 'Utility and setups' }));
steps.push(blocksStep('kit', 'Current kit', { group: 'Current kit', entry: 'Current kit' }));
for (const [bank, label] of [[1, 'User kits'], [0, 'Preset kits']]) for (let i = 0; i < KITS; i++) steps.push(blocksStep('kit', `${label} ${n2(i + 1)}`, { group: `${label} (selects each one)`, optional: true, entry: label, first: recallKit(bank, i), record: (b) => (b[0] & 0xf0) !== 0xf0 }));

function libraryItems(msgs) {
  const out = [];
  let place = null, bank = [0, 0], cur = null;
  msgs.forEach((m, i) => {
    if ((m[0] & 0xf0) === 0xb0) { if (m[1] === 0) bank[0] = m[2]; if (m[1] === 32) bank[1] = m[2]; cur = null; out.push({ key: `pc-${i}`, label: 'Kit selection', name: '', object: null, msgs: [m], pc: true }); return; }
    if ((m[0] & 0xf0) === 0xc0) { place = bank[0] === 125 ? [bank[1], m[1]] : null; cur = null; out.push({ key: `pc-${i}`, label: 'Kit selection', name: '', object: null, msgs: [m], pc: true }); return; }
    const x = F.parseBulk(m), key = x && Object.keys(F.KIND).find((k) => F.KIND[k].by.has(x.addr.join()));
    if (!key) { cur = null; out.push({ key: `other-${i}`, label: 'Other message', name: '', object: null, msgs: [m] }); return; }
    if (!cur || cur.object !== key || cur.seen.has(x.addr.join())) { cur = { key: `${key}-${i}`, object: key, label: key === 'kit' ? 'Current kit' : group[key], name: '', msgs: [], seen: new Set(), at: key === 'kit' ? place : null }; out.push(cur); if (key === 'kit') place = null; }
    cur.msgs.push(m); cur.seen.add(x.addr.join());
  });
  // The selection stands with the kit that follows it.
  const kept = []; let before = [];
  for (const it of out) { if (it.pc) { before.push(...it.msgs); continue; } if (it.object === 'kit' && it.at) { const [b, i] = it.at; Object.assign(it, { bank: b, slot: i, key: `kit-${b}-${i}`, label: `${KIT_BANKS[b] ?? b} ${n2(i + 1)}` }); } before = []; kept.push(it); }
  for (const it of kept) { if (it.object && it.object !== 'click' && it.object !== 'system') { const o = F.objectsIn(it.msgs)[0]; if (o) it.name = F.nameOf(it.object)(o.data).slice(0, it.object === 'chain' ? CHAIN_NAME : 12).trimEnd(); } delete it.seen; delete it.at; }
  return kept;
}
const known = (a) => Object.values(F.KIND).some((k) => k.blocks.some((b) => b.addr[0] === a[0] && b.addr[1] === a[1] && a[2] >= b.addr[2] && a[2] < b.addr[2] + b.len));
const isOwn = (raw) => { const x = F.parseBulk(raw) ?? F.parseChange(raw); return !!x && known(x.addr); };
const patches = (bytes) => { const f = readFile(bytes); return (f.KIT ?? []).map((r) => { const data = dataOf('KIT', r); return { object: 'kit', name: F.nameOf('kit')(data), data }; }); };

const def = {
  coverage: 'Edits the kit (all 82 keys, pads, stack and alternate, effects, MIDI channels), the trigger setup, the drum kit chain, the click set and all utility settings live over MIDI. Kits, songs (as MIDI files) and user voices (as WAV files) in the files of a USB memory. Checked with OS 1.10 in an emulator, not on a unit.',
  sysex: { manufacturer: [0x43], deviceIdDefault: 0 }, defaultChannel: LINE, minGap: 2, identity: { family: [0, 0x41], member: [0x3a, 6] },
  // A kit it loads (what follows waits in the unit too); a PadSong it loads; the first system block: for 100 to 200 ms the unit then loses what comes.
  gapAfter: (raw) => ((raw[0] & 0xf0) === 0xc0 ? 100 : raw[1] !== 0x43 ? 0 : raw.length > 20 ? (!raw[7] && !raw[8] && !raw[9] ? 300 : 0) : raw[2] >> 4 === 1 && raw[5] === 0x11 && raw[7] < 3 ? 100 : 0),
  unitSetup: [
    { name: 'DeviceNo.', value: 'all, or this editor\'s number', where: 'UTILITY, MIDI', need: 'every read and every change.' },
    { name: 'MIDI IN/OUT', value: 'MIDI or USB', where: 'UTILITY, MIDI', need: 'the connection you use: the DTX900 listens to one of them only.' },
    { name: 'Merge', value: 'off', where: 'UTILITY, MIDI', need: 'reading: with it on, the DTX900 can miss requests.' },
    { name: 'Receive10ch', value: 'on', where: 'UTILITY, MIDI', need: 'playing the pads from the editor.' },
    { name: 'ReceivePC and ReceivePC10ch', value: 'on', where: 'UTILITY, MIDI', need: 'selecting and reading the stored kits.' },
  ],
  recognise: isOwn, isOwn, isRequest: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && [0x20, 0x30].includes(raw[2] & 0xf0) && raw[3] === 0x7f && raw[4] === 8, simulate,
  requests: [['kit', 'Kit name and settings'], ['trigger', 'Trigger setup'], ['chain', 'Chain'], ['click', 'Click set'], ['system', 'Utility']].map(([key, label]) => ({ label, bytes: (ctx) => F.ask(ctx, F.KIND[key].blocks[0].addr) })),
  fullDump: steps, libraryItems, objects: [kit, trigger, chain, click, system], format: F,
  pages: [{ key: 'dtx-stack', label: 'Stack / alternate', icon: '⧉', view: stackPage }, { key: 'dtx-files', label: 'Files', icon: '🗎', view: filesPage }],
  files: [{
    kind: `${ID}-file`, label: 'DTX900 file', accept: ACCEPT, ext: '.T3A',
    identify: (bytes) => { const k = kindOf(bytes); if (!k) return null; try { const f = readFile(bytes); return { name: f.KIT?.length === 1 ? f.KIT[0].name : `DTX900 ${KINDS[k][0].toLowerCase()}`, notes: [['KIT', 'kits'], ['SNG', 'songs'], ['VCE', 'user voices']].filter(([t]) => f[t]?.length).map(([t, w]) => `${f[t].length} ${w}`).join(', ') }; } catch { return null; } },
    patches: (bytes) => { try { return patches(bytes); } catch { return []; } },
    actions: [{ label: 'Open', title: 'On the Files page', run: (api, e) => { openFile(api.g, Uint8Array.from(e.bytes), e.name); location.hash = `#/${ID}/dtx-files`; } }],
  }],
  midiNotes: ['Kits: bank select 125 with LSB 0 (preset), 1 (user), 2 to 53 (USB memory A to Z, a to z), then program change 1 to 50 on channel 10.', 'Notes on channel 10 play the keys of the kit, C#-1 to A#5 (C3 = 60).', 'The DTX900 has 50 user kits, 5 user trigger setups and 64 chains; only the ones in use are read and changed over MIDI.'],
};
export default def;
export const _test = { kit, trigger, chain, click, system, readAgain, IDENTITY, recallKit };
