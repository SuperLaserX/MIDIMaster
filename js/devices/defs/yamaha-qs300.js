// Yamaha QS300 (OS 01.05), a synthesizer workstation of 1995. Live over MIDI: its voices of up to four elements with their effect,
// the user drum kit, the settings of the unit, and the XG tone generator its songs play (system, effects, 16 parts, two drum
// setups). Songs, styles and phrases stay on the unit: it gives them to a disk only. docs/devices/yamaha-qs300.md.

import * as F from './yamaha-qs300-format.js';
import { qs300Simulator } from './yamaha-qs300-sim.js';
import * as TR from './yamaha-qs300-translate.js';
import * as X from './yamaha-qs300-xg.js';
import { xgEditor } from './yamaha-xg-editor.js';

const LABELS = { system: 'XG system', effects: 'Effects', parts: 'Parts 1-16', drums: 'Drum setups 1-2' };
const XG = xgEditor({ X, name: 'QS300', labels: LABELS });
const TIMEOUT = 1500, eq = (a, b) => a.every((x, i) => x === b[i]);

// ------------------------------------------------------------------ reading
/** Once in a while the QS300 misses a request that comes while it does something else: one more try. */
const twice = (fn) => fn().catch(fn);
/** One request and its answer in the common form. */
async function ask(api, addr) {
  const r = await twice(() => api.g.client.request(Uint8Array.from(F.request(api.ctx, addr)), { match: (_m, raw) => { const x = F.parse(raw); return !!x?.bulk && eq(x.addr, addr); }, timeout: TIMEOUT }));
  return Uint8Array.from(F.parse(r.raw ?? r).data);
}
/** The answers to several requests: the others go out together after the first answer. */
const answers = (api, step) => twice(() => together(api, step));
async function together(api, step) {
  const got = [], [first, ...others] = step.bytes(api.ctx).map((b) => Uint8Array.from(b));
  await api.g.client.request(first, { timeout: TIMEOUT, match: (_m, raw) => {
    if (!step.accept(raw)) return false;
    got.push(Array.from(raw));
    if (got.length === 1) for (const b of others) api.g.client.sendNow(b);
    return got.length === step.count;
  } });
  return got;
}
const onPage = (page, promise) => promise.catch((err) => { throw new Error(`No reply. Press ${page} on the QS300, then read again.`, { cause: err }); });
async function readXg(api, key) {
  const steps = X.STEPS[key], got = [];
  for (const [i, s] of steps.entries()) { api.g.setBusy?.(1, `Reading ${LABELS[key].toLowerCase()} (${i + 1}/${steps.length})`); got.push(...await answers(api, s)); }
  return X.applyMessages(key, X.canon(got, api.ctx, true), X.INIT[key]()).data;
}
const KIT_BATCH = 14;
/** The requests for the user kit, some keys at a time: a key's dump and the value the dump leaves out. */
const KIT_STEPS = [{ label: 'Base kit', count: 1, bytes: (ctx) => [F.request(ctx, F.BASE)], accept: (raw) => { const x = F.parse(raw); return !!x?.bulk && eq(x.addr, F.BASE); } },
  ...Array.from({ length: Math.ceil(2 * F.KEYS / KIT_BATCH) }, (_, i) => Array.from({ length: KIT_BATCH / 2 }, (_k, k) => F.FIRST_KEY + i * (KIT_BATCH / 2) + k).filter((n) => n < F.FIRST_KEY + F.KEYS)).map((notes) => ({
    label: `Keys ${notes[0]}-${notes.at(-1)}`, count: 2 * notes.length, bytes: (ctx) => notes.flatMap((n) => [F.request(ctx, F.kitKey(n)), F.askValue(ctx, [0x30, n, 0x0f])]),
    accept: (raw) => { const x = F.parse(raw); return x?.addr[0] === 0x30 && notes.includes(x.addr[1]) && x.addr[2] === (x.bulk ? 0 : 0x0f); },
  }))];
/** The unit's answers for the kit as messages it takes. */
function canonKit(msgs, ctx = {}) {
  const last = new Map(msgs.map(F.parse).filter((x) => x && !x.bulk && x.addr[2] === 0x0f).map((x) => [x.addr[1], x.data[0]]));
  return msgs.map((raw) => { const x = F.parse(raw); return x?.bulk && x.addr[0] === 0x30 && last.has(x.addr[1]) ? Uint8Array.from(F.bulk(ctx, x.addr, F.keyFromDump(x.data, last.get(x.addr[1])))) : raw; }).filter((raw) => { const x = F.parse(raw); return !x || x.bulk; });
}
async function readKit(api) {
  const got = [];
  for (const [i, s] of KIT_STEPS.entries()) { api.g.setBusy?.(1, `Reading the user kit (${i + 1}/${KIT_STEPS.length})`); got.push(...await answers(api, s)); }
  const d = F.kitInit();
  F.applyKit(canonKit(got, api.ctx), d);
  return d;
}

// ------------------------------------------------------------------ voices
const BANKS = [[X.USER_BANK, 'User'], [X.PRESET_BANK, 'Preset'], ...X.XG_BANKS.filter(([b]) => b >> 7 < 126).map(([b, l]) => [b, l.replace(/^Normal/, 'XG')])];
const plain = (t) => t.replace(/^\d+ ?/, '').replace(/^[A-Z][a-z] /, '');
/** A voice by bank and number: bank select and program change on the channel of the Voice page. */
function choose(bank, no, ctx) {
  const rx = ctx.data?.utility?.[F.RECEIVE_AT], ch = rx === undefined || rx > 15 ? ctx.channel ?? 0 : rx;
  return [[0xb0 | ch, 0, bank >> 7], [0xb0 | ch, 32, bank & 127], [0xc0 | ch, no]];
}
/** The whole edit buffer; also for an element that is switched on, since the QS300 does not send the settings of one that is off. */
const editBulk = (d, ctx) => F.bulk(ctx, F.EDIT, Array.from(d));
const readVoice = (api) => onPage('VOICE', ask(api, F.EDIT));
const CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).filter((c) => c !== '\\' && c !== '~').join('');
const elementsText = () => `The 128 user voices share about ${F.ELEMENTS} elements`;
const VOICE = {
  key: 'voice', page: 'Voice', icon: '♪', label: 'Voice', size: F.VOICE_SIZE, cols: 3,
  init: F.voiceInit, fetch: readVoice, params: F.VOICE_PARAMS, sendParam: (p, v, d, ctx) => (/^on\d$/.test(p.key) && v ? editBulk(d, ctx) : F.sendVoice(p, d, ctx)), sections: F.VOICE_SECTIONS, sectionLabel: 'Page', layout: F.VOICE_LAYOUT,
  groupInfo: {
    'Amplitude EG': { envelope: (ps) => (ps.some((p) => p.label === 'Attack Rate') ? { rates: [1, 2, 3, 4].map((i) => ps.find((p) => p.key.endsWith(`arate${i}`)).key), levels: [1, ...[2, 3].map((i) => ps.find((p) => p.key.endsWith(`alevel${i}`)).key), 0], start: 0, sustain: 2 } : false) },
    ...Object.fromEntries([['Filter EG', 'f'], ['Pitch EG', 'p']].map(([group, k]) => [group, { envelope: (ps) => { const at = (n) => ps.find((p) => p.key.endsWith(n))?.key; return { rates: [1, 2, 3, 4].map((i) => at(`${k}rate${i}`)), levels: [1, 2, 3, 4].map((i) => at(`${k}level${i}`)), start: at(`${k}level0`), sustain: 2, bipolar: true }; } }])),
    Effect: { note: 'A new type starts with its own settings.' },
    'Cutoff scaling': { note: 'Cutoff over the keyboard: an offset at each of four notes. The QS300 has no screen for it.' }, 'Level scaling': { note: 'Level over the keyboard: an offset at each of four notes. The QS300 has no screen for it.' },
  },
  name: F.nameOf, setName: F.setName,
  nameField: { length: F.NAME_LEN, label: 'Voice name', chars: CHARS, get: F.nameOf, set: F.setName, help: '10 characters: letters, digits, signs and spaces.', send: (d, ctx) => F.change(ctx, [0x10, 0, 0], Array.from(d.subarray(0, F.NAME_LEN))) },
  note: 'Live over MIDI while the QS300 shows its Voice page (VOICE). Store keeps the voice.',
  receive: (raw, d) => { const x = F.parse(raw); if (!x) return null; if (x.bulk) return eq(x.addr, F.EDIT) ? Uint8Array.from(x.data) : null; const at = F.voicePlace(x.addr); if (at < 0) return null; const out = Uint8Array.from(d); out.set(x.data.slice(0, out.length - at), at); return out; },
  sendAll: { label: 'Send to QS300', title: 'Send this voice to the Voice page of the QS300; no memory is changed', memory: false, build: editBulk },
  toSyx: editBulk, fromSyx: (msgs) => { const x = msgs.map(F.parse).find((m) => m?.bulk && [0x10, 0x11].includes(m.addr[0]) && m.data.length === F.VOICE_SIZE); return x ? Uint8Array.from(x.data) : null; },
  slots: {
    label: 'Voice', banks: BANKS.map((b, i) => [i, b[1]]), count: F.VOICES, slotLabel: (_b, i) => String(i + 1).padStart(3, '0'), name: F.nameOf, writable: (bank) => bank === 0,
    names: (bank) => (bank ? X.voiceOptions(BANKS[bank][0] >> 7, BANKS[bank][0] & 127).map(([, t]) => plain(t)) : null),
    fetch: (api, bank, i) => { if (!bank) return ask(api, F.userVoice(i)); api.send(choose(BANKS[bank][0], i, api.ctx)); return readVoice(api); },
    recall: (bank, i, ctx) => choose(BANKS[bank][0], i, ctx),
    store: (bank, i, ctx, d) => F.bulk(ctx, F.userVoice(i), Array.from(d)),
    stored: async (api, bank, i, d) => F.same(F.kept(await ask(api, F.userVoice(i))), F.kept(d)),
    note: () => `User voices are read and stored on every page of the QS300. For the other banks, show its Voice page: the voice is played, then read. ${elementsText()}. When none are left, the QS300 keeps the old voice without a message; the editor reads each stored voice back and tells you.`,
  },
  toCommon: TR.voiceToCommon, fromCommon: TR.voiceFromCommon,
};

// ------------------------------------------------------------------ the user drum kit
const kitPlace = new Map(F.KIT_PARAMS.map((p) => [p.offset, p]));
const KIT = {
  key: 'kit', page: 'User kit', icon: '◎', label: 'User kit', size: F.KIT_SIZE, init: F.kitInit, fetch: readKit, params: F.KIT_PARAMS, sendParam: (p, _v, d, ctx) => F.sendKit(p, d, ctx),
  kit: {
    label: 'User kit', octave: -2, columns: F.KIT_COLUMNS,
    maps: (d) => { const k = F.BASE_KITS[d?.[0]] ?? F.BASE_KITS[0], names = new Map(X.kitNotes(k.msb, k.pgm)); return [{ key: 0, label: 'User kit', kit: { label: k.name, notes: Array.from({ length: F.KEYS }, (_, i) => F.FIRST_KEY + i).filter((n) => names.has(n)).map((note) => ({ note, label: names.get(note) })) } }]; },
    param: (_m, k, note) => (note >= F.FIRST_KEY && note < F.FIRST_KEY + F.KEYS ? kitPlace.get(F.keyAt(note) + k) : null),
    note: 'To hear it, select D12 User Kit on the QS300.',
  },
  note: 'A change here is kept in the QS300 at once: the user kit has no edit buffer.',
  sendAll: { label: 'Send to QS300', title: 'Replaces the user kit in the QS300 with this page', memory: true, question: 'This replaces the user drum kit in the QS300. Go on?', build: F.kitMessages },
  toSyx: (d, ctx) => F.kitMessages(d, ctx).flat(), fromSyx: (msgs) => { const d = F.kitInit(); return F.applyKit(canonKit(msgs), d) ? d : null; },
  toCommon: TR.kitToCommon, fromCommon: TR.kitFromCommon,
};

// ------------------------------------------------------------------ the unit's settings
const GREETING = {
  length: F.GREETING, label: 'Greeting Message', chars: CHARS, get: (d) => F.greetingOf(d).trimEnd(), help: '40 characters: two lines of 20, shown when the QS300 starts.',
  set: (d, text) => { const x = Uint8Array.from(d); for (let i = 0; i < F.GREETING; i++) { const c = String(text).charCodeAt(i); x[F.GREETING_AT + i] = c > 31 && c < 127 ? c : 32; } return x; },
  send: (d, ctx) => F.change(ctx, [0, 0, F.GREETING_AT], Array.from(d.subarray(F.GREETING_AT, F.GREETING_AT + F.GREETING))),
};
const UTILITY = {
  key: 'utility', page: 'Utility', icon: '⚙', label: 'Utility settings', size: F.SYSTEM_SIZE, autoLoad: true, mainlib: false, init: F.systemInit, fetch: (api) => ask(api, F.SYSTEM), params: F.SYSTEM_PARAMS, sendParam: (p, _v, d, ctx) => F.sendSystem(p, d, ctx),
  layout: ['Synthesizer', 'MIDI', 'Input filter', 'Sequencer', 'Fingered chord zone', 'Display'].map((group) => ({ group })), nameField: GREETING, note: 'Live over MIDI, kept by the QS300.',
  sendAll: { label: 'Send to QS300', title: 'Replaces the settings in the QS300 with this page; the device number and the System Exclusive filter stay', memory: true, build: F.systemMessages },
  toSyx: (d, ctx) => F.bulk(ctx, F.SYSTEM, Array.from(d)), fromSyx: (msgs) => { const x = msgs.map(F.parse).find((m) => m?.bulk && !m.addr[0] && m.data.length === F.SYSTEM_SIZE); return x ? Uint8Array.from(x.data) : null; },
};

// ------------------------------------------------------------------ the XG tone generator
const xgFiles = (key) => {
  const f = XG.files(key);
  return { ...f, fromSyx: (msgs) => f.fromSyx(X.canon(msgs)), sendAll: { memory: true, title: 'On the Song page this goes into the song the QS300 shows', build: f.sendAll.build, label: f.sendAll.label } };
};
const SONG = 'Live over MIDI while the QS300 shows its Song page (SONG).';
const xgObject = (key, more) => ({ key, label: LABELS[key], init: X.INIT[key], fetch: (api) => onPage('SONG', readXg(api, key)), params: X.PARAMS[key], sendParam: X.sendParam, ...xgFiles(key), ...more });
const XG_SYSTEM = xgObject('system', { page: 'XG system', icon: '⚙', size: X.SYSTEM_SIZE, note: SONG });
const EFFECTS = xgObject('effects', {
  page: 'Effects', icon: '≋', size: X.EFFECTS_SIZE, cols: 3, sections: ['Reverb', 'Chorus', 'Variation'].map((label) => ({ key: label.toLowerCase(), label })), sectionLabel: 'Effect',
  note: `${SONG} The QS300 does not send which type the variation has when it is a chorus, flanger, distortion or the like. The editor recognizes it by its settings: when you changed most of them, it can show another type.`,
  toCommon: TR.effectsToCommon, fromCommon: TR.effectsFromCommon,
  groupInfo: { 'Not on the unit\'s screens': { note: 'Kept and used by the QS300, without a screen. Variation: the QS300 does not send the last three; the type\'s own values are shown until you change them.' } },
});
const PARTS = xgObject('parts', {
  sendAll: {
    memory: true, label: 'Send to QS300', title: 'On the Song page this goes into the song the QS300 shows',
    // a kit brings its own settings into its drum setup: the Drum setup page goes after it
    build: (d, ctx) => { const kits = Array.from({ length: X.PARTS }, (_, p) => d[p * X.PART_SIZE + 7]).some((m) => m === 2 || m === 3); return [...X.withVoices(X.objectMessages('parts', d, ctx), ctx), ...(kits && ctx.loaded?.has('drums') ? X.objectMessages('drums', ctx.data.drums, ctx) : [])]; },
  },
  page: 'Parts', icon: '▦', size: X.PARTS * X.PART_SIZE, cols: 3, sections: Array.from({ length: X.PARTS }, (_, p) => ({ key: `p${p}`, label: X.partLabel(p) })), sectionLabel: 'Part', namesFrom: ['voice'], note: SONG,
  toCommon: TR.partsToCommon, fromCommon: TR.partsFromCommon,
  multi: {
    page: 'MIDI channels', label: 'Parts', count: X.PARTS, section: (i) => `p${i}`, partLabel: X.partLabel, channels: X.CHANNELS.slice(0, 16),
    columns: [['Channel', 'Channel', 'channel'], ['Bank', 'Bank'], ['Voice', 'Voice', 'patch'], ['Volume', 'Volume', 'level'], ['Pan', 'Pan', 'pan'], ['Reverb', 'Reverb Send', 'send'], ['Chorus', 'Chorus Send', 'send'], ['Variation', 'Variation Send', 'send'], ['Note shift', 'Note Shift', 'keyShift']].map(([label, param, role]) => ({ label, params: [param], ...(role ? { role } : {}) })),
    on: (i, d) => d[i * X.PART_SIZE + 4] < 16,
    note: 'Show the Song page on the QS300. A channel stays only until the QS300 shows another page: then part 1 receives channel 1, part 2 channel 2, and so on. The other settings go into the song.',
  },
});
const DRUMS = xgObject('drums', {
  page: 'Drum setup', icon: '▤', size: 2 * X.DRUM_SIZE, cols: 4, kit: { ...XG.KIT, maps: (...a) => XG.kitMaps(...a).map((m, s) => (m.warning ? { ...m, warning: `No part is set to Drum setup ${s + 1}: the instrument names are the Standard kit's.` } : m)) }, note: SONG,
  toCommon: (d) => TR.drumsToCommon(d), fromCommon: (c, base) => TR.drumsFromCommon(c, base),
});

// ------------------------------------------------------------------ what is never sent
/** A place the XG tone generator has: a request for another one stops the QS300 until it is switched off. */
const REQUESTS = new Set([...Object.values(X.STEPS).flat().flatMap((s) => s.bytes({})), X.xgRequest({}, [1, 0, 0])].map((b) => `${b[2]},${b.slice(4, 7)}`));
export function neverSend(raw) {
  if (X.isTestStart(raw)) return 'a message that starts the QS300\'s test program or takes over its display';
  if (X.isXg(raw) && [0x20, 0x30].includes(raw[2] & 0xf0) && !REQUESTS.has(`${raw[2] & 0xf0},${raw.slice(4, 7)}`)) return 'a request the QS300\'s tone generator does not know: the unit would stop';
  return null;
}
const skipOnSend = (raw) => neverSend(raw) ?? (X.parseXg(raw)?.addr[0] === 1 ? 'the unit\'s XG name (read only)' : null);
/** Saved answers of the unit go back in the form it takes. */
const tidySend = (msgs, ctx) => X.withVoices(X.canon(canonKit(msgs)), ctx);
/** Pauses after a message, as the unit's own operating system was checked with. */
export function gapAfter(raw) {
  if (F.isOwn(raw)) return (raw[2] & 0xf0) === 0 ? (raw[6] === 0x11 ? 150 : raw[6] === 0x10 ? 100 : 5) : raw[4] === 0x40 ? 300 : 0;
  if (X.isXg(raw)) return (raw[2] & 0xf0) === 0 ? 20 : 0;
  return 0;
}
const userVoices = (msgs) => msgs.map(F.parse).filter((x) => x?.bulk && x.addr[0] === 0x11 && x.data.length === F.VOICE_SIZE);
function sendQuestion(msgs) {
  const v = userVoices(msgs), kit = msgs.some((m) => { const x = F.parse(m); return x && (x.addr[0] === 0x30 || x.addr[0] === 0x40); });
  if (!v.length && !kit) return null;
  const n = v.reduce((s, x) => s + F.elementsOf(x.data), 0), what = [...(v.length ? [`${v.length} user voice${v.length > 1 ? 's' : ''}`] : []), ...(kit ? ['the user drum kit'] : [])].join(' and ');
  return { title: 'Replace on the QS300', ok: 'Replace', text: `This replaces ${what} in the QS300.${n > F.ELEMENTS ? ` These voices use ${n} elements; the QS300 has room for about ${F.ELEMENTS}, so the last ones will not be stored.` : ''}`, more: `Make a complete dump first if you want to keep what is there. ${elementsText()}.` };
}

// ------------------------------------------------------------------ dumps
const step = (group, s, o = {}) => ({ label: s.label, group, entry: group, seconds: 0.2, timeout: TIMEOUT, retry: 1, bytes: s.bytes, accept: s.accept, expect: s.count, ...o });
const single = (label, addr) => ({ label, count: 1, bytes: (ctx) => F.request(ctx, addr), accept: (raw) => { const x = F.parse(raw); return !!x?.bulk && eq(x.addr, addr); } });
const onSong = { optional: 'Song', timeout: 1000, retry: 0 };
const fullDump = [
  step('Utility settings', single('Utility settings', F.SYSTEM)),
  ...Array.from({ length: F.VOICES }, (_, i) => step('User voices', single(`User voice ${i + 1}`, F.userVoice(i)), { seconds: 0.35 })),
  ...KIT_STEPS.map((s) => step('User kit', s)),
  ...Object.entries(X.STEPS).flatMap(([key, steps]) => steps.map((s) => step(`${LABELS[key]} (Song page)`, s, onSong))),
];
/** The answers into the form the unit takes. */
function afterFullDump({ results, ctx }) {
  const groups = new Map();
  for (const r of results) { const g = r.step?.group ?? r.label; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
  for (const [g, list] of groups) {
    const xg = g.endsWith('(Song page)');
    if (!xg && g !== 'User kit') continue;
    const all = list.flatMap((r) => r.messages ?? []), out = xg ? X.canon(all, ctx, true) : canonKit(all, ctx);
    list.forEach((r, i) => { r.messages = i ? [] : out; r.count = r.messages.length; r.bytes = r.messages.reduce((n, m) => n + m.length, 0); });
  }
}
function libraryItems(msgs) {
  const items = [], rest = [], add = (key, label, name, object, list, more = {}) => items.push({ key, label, name, object, msgs: list, ...more }), kit = [];
  msgs.forEach((m, i) => {
    const x = F.parse(m), [h, no] = x?.addr ?? [];
    if (!x) { rest.push(m); return; }
    if (x.bulk && h === 0x11 && x.data.length === F.VOICE_SIZE) add(`voice${no}`, `Voice ${String(no + 1).padStart(3, '0')}`, F.nameOf(Uint8Array.from(x.data)), 'voice', [m], { bank: 0, slot: no });
    else if (x.bulk && h === 0x10 && x.data.length === F.VOICE_SIZE) add(`edit${i}`, 'Current voice', F.nameOf(Uint8Array.from(x.data)), 'voice', [m]);
    else if (h === 0x30 || h === 0x40) kit.push(m);
    else if (x.bulk && !h) add('utility', 'Utility settings', '', 'utility', [m]);
    else add(`own${i}`, 'Other message', '', null, [m]);
  });
  if (kit.length) add('kit', 'User kit', '', 'kit', kit);
  return [...items, ...(rest.length ? XG.libraryItems(X.canon(rest)) : [])];
}
const XG_PLACE = (raw) => { const m = X.parseXg(raw); return !!m && !!X.placeOf(m.addr); };
const isAnswer = (raw) => { const a = X.parseAnswer(raw); return !!a && (a.addr[0] === 2 || a.addr[0] === 8); };

export default {
  coverage: 'Edits the QS300 live: its voices of up to four elements with their effect (128 user voices stored, the presets and XG voices read), the user drum kit, the Utility settings, and the XG tone generator its songs play: system, the three effects, the 16 parts (MIDI channels page, mixer) and the two drum setups. Songs, styles and phrases stay on the unit: it gives them to a disk only.',
  sysex: { manufacturer: [X.YAMAHA], deviceIdDefault: 0 }, minGap: 4, gapAfter,
  unitSetup: [
    { name: 'Device No.', value: 'all, or this editor\'s device number', where: 'UTILITY, MIDI (F2)', need: 'everything this editor does.', required: true, more: 'off: the QS300 neither answers nor takes a change.' },
    { name: 'Sys Excl filter', value: 'off', where: 'UTILITY, MIDIFlt (F3)', need: 'everything this editor does.', required: true },
    { name: 'Page shown', value: 'VOICE or SONG', where: 'VOICE for a voice; SONG for Parts, Effects, Drum setup, XG system', need: 'live edits and reads.', more: 'User voices, the user kit and the Utility settings work on every page. For a complete dump, press SONG first.' },
  ],
  recognise: (raw) => (F.parse(raw) ? F.isOwn(raw) : XG_PLACE(raw) || isAnswer(raw)),
  isOwn: (raw) => X.isXg(raw) || F.isOwn(raw),
  isRequest: (raw) => raw?.length === 8 && raw[0] === 0xf0 && raw[1] === X.YAMAHA && [0x20, 0x30].includes(raw[2] & 0xf0) && [X.XG, F.MODEL].includes(raw[3]),
  simulate: () => qs300Simulator(),
  neverSend, skipOnSend, tidySend, sendQuestion,
  requests: [
    { label: 'Utility settings', bytes: (ctx) => F.request(ctx, F.SYSTEM) }, { label: 'Current voice (Voice page)', bytes: (ctx) => F.request(ctx, F.EDIT) }, { label: 'User voice 1', bytes: (ctx) => F.request(ctx, F.userVoice(0)) }, { label: 'User kit, key C1', bytes: (ctx) => F.request(ctx, F.kitKey(36)) },
    XG.request('XG name (Song page)', [1, 0, 0]), XG.request('Reverb (Song page)', [2, 1, 0]), XG.request('Part 1 (Song page)', [8, 0, 0]),
  ],
  fullDump, afterFullDump, libraryItems,
  connectTasks: [{ label: 'Following the QS300', run: XG.follow }],
  groove: { pages: ['mixer'], mixer: { object: 'parts', label: (i) => X.partLabel(i) } },
  objects: [VOICE, KIT, UTILITY, PARTS, EFFECTS, DRUMS, XG_SYSTEM],
};

export const _test = { readXg, readKit, canonKit, KIT_STEPS, choose, BANKS };
