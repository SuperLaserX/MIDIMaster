// Yamaha S03: normal voices, drum voices, Multis and the system settings, live over MIDI, from its Data List and manual (docs/devices/yamaha-s03.md).
// It speaks the message format of the later Motif line (yamaha-motif-format.js, yamaha-motif-core.js) with one model byte and blocks of its own
// (yamaha-s03-map.js); effects and parts of the Multi that plays go live as XG messages (yamaha-s03-xg.js).
import { motifFormat, FOOT, HEAD } from './yamaha-motif-format.js';
import { motifCore, tabs } from './yamaha-motif-core.js';
import { xgEditor } from './yamaha-xg-editor.js';
import { noteText } from './yamaha-motif-show.js';
import { S03_BLOCKS, S03_LABELS, xgPlace } from './yamaha-s03-map.js';
import { BANK_LIST, FORMATS, number3, s03Params, sendS03, SLOT, SPECIAL, startEffect } from './yamaha-s03-params.js';
import { s03Simulator } from './yamaha-s03-sim.js';
import { s03Translators } from './yamaha-s03-translate.js';
import { WAVES } from './yamaha-s03-data.js';
import * as X from './yamaha-s03-xg.js';

const NEED = { voice: 1, drum: 1, performance: 0 }, range = (n) => Array.from({ length: n }, (_, i) => i), ID = 'yamaha-s03', NAME = 'S03', KEYS = X.KEYS, LOW = X.NOTE_LOW, MODE = 0x0a;

// ------------------------------------------------------------------ its two modes
/** ctx.data (one object for each open device) -> the mode this editor put the unit in last (0: Multi, 1: Voice). */
const NOW = new WeakMap(), elsewhere = (ctx, mode) => { const now = ctx?.data && NOW.get(ctx.data); return now !== undefined && now !== mode; };
/** A change of an object goes with its mode and the whole object when the unit was put in the other mode since: that dropped its edits. */
const inMode = (mode, send, whole) => (...a) => { const [d, ctx] = a.slice(-2); return elsewhere(ctx, mode) ? whole(d, ctx) : send(...a); };
const WAIT = new WeakMap(); // open device -> its last read: reads that need different modes go one after the other
const inTurn = (fetch) => (api, ...a) => { const p = (WAIT.get(api.g) ?? Promise.resolve()).then(() => fetch(api, ...a)); WAIT.set(api.g, p.catch(() => {})); return p; };

// ------------------------------------------------------------------ the format
const F = motifFormat({
  model: [0x6c], nameLen: 8, map: { blocks: S03_BLOCKS, formats: FORMATS, UNUSED: {} }, labels: S03_LABELS,
  objects: {
    voice: { header: [0x0f, 0], blocks: ['400000', '400010', [4, ['410000']], [4, ['420000']]] }, drum: { header: [0x2f, 0], blocks: ['460000', [KEYS, ['470d00']]] },
    performance: { header: [0x41, 0], blocks: ['300000', '300100', '300120', '300140', [16, ['310000']]] }, system: { header: null, blocks: ['000000'] },
  },
});
{ // the name of a voice does not start its block
  const at = (key) => (key === 'voice' ? 3 : 0), ok = (c) => c > 31 && c < 127;
  F.nameOf = (key) => (d) => String.fromCharCode(...Array.from(d.subarray(at(key), at(key) + 8), (c) => (ok(c) ? c : 32))).trimEnd();
  F.setName = (key) => (d, name) => { const s = String(name).padEnd(8); for (let i = 0; i < 8; i++) d[at(key) + i] = ok(s.charCodeAt(i)) ? s.charCodeAt(i) : 32; return d; };
  F.nameChanges = (key) => (d, ctx, before) => range(8).map((i) => at(key) + i).filter((o) => !before || before[o] !== d[o]).map((o) => F.change(ctx, [F.KIND[key].blocks[0].addr[0], 0, o], [d[o]]));
  // MULTI and VOICE are two keys of its remote switch
  const change = F.change; F.change = (ctx, a, bytes) => {
    if (a[0] !== MODE || a[1] || a[2] !== 1) return change(ctx, a, bytes);
    if (ctx?.data) NOW.set(ctx.data, bytes[0]);
    return change(ctx, [MODE, 0, bytes[0]], [1]);
  };
  // the chorus and variation blocks also with the byte counts the Data List prints for them
  const objectsIn = F.objectsIn, PRINTED = { '48,1,32': 53, '48,1,64': 103 };
  F.objectsIn = (msgs, ...more) => objectsIn(msgs.map((raw) => { const x = F.parseBulk(raw), n = x && PRINTED[x.addr.join()]; return n && x.data.length === n ? Uint8Array.from(F.bulk({ deviceId: raw[2] & 15 }, x.addr, Array.from(x.data.subarray(0, S03_BLOCKS[x.addr[2] === 32 ? '300120' : '300140'][1])))) : raw; }), ...more);
}
function init(key) {
  const d = F.init(key), at = (base, i) => F.blockAt(key, base, i).at;
  if (key === 'performance') for (const p of range(16)) { d[at('310000', p) + 3] = p; if (p === 9) { d[at('310000', p)] = 127; d[at('310000', p) + 5] = 2; } }
  if (key === 'drum') for (const k of range(KEYS)) d.set(X.drumKeyStart(k), at('470d00', k));
  return d;
}

// ------------------------------------------------------------------ memories
const banks = BANK_LIST.map(([msb, lsb, label, names]) => {
  const object = msb > 125 || (msb === 63 && lsb === 40) ? 'drum' : 'voice', programs = names ? [...names.keys()].sort((a, b) => a - b) : range(lsb === 40 ? 2 : 128);
  return { msb, lsb, label, object, bank: msb === 63 ? lsb : msb > 125 ? 0x100 + msb : 0x300 + lsb, programs, names: names && programs.map((p) => names.get(p)) };
});
const kits = banks.find((b) => b.msb === 127), KITS8 = { msb: 127, lsb: 0, label: 'S03 drum kits', object: 'drum', bank: 0x7f, programs: kits.programs.filter((p) => p > 119), names: kits.names.filter((_n, i) => kits.programs[i] > 119) };
kits.programs = kits.programs.filter((p) => p < 120); kits.names = kits.names.slice(0, kits.programs.length); // those of S03_KITS come without playing them
const multis = { msb: 63, lsb: 64, label: 'User', object: 'performance', bank: 0x40, programs: range(32), names: null };
const ALL = [...banks, KITS8, multis], bankOf = (b) => ALL.find((x) => x.bank === b);
/** [bank, label, second byte of the header, how many, may be stored, first number, bank select of those it sends only while they play] */
const row = (b) => [b.bank, b.label, b.bank < 0x100 ? b.bank : null, b.programs.length, !b.names, b === KITS8 ? 120 : 0, ...(b.bank < 0x100 ? [] : [[b.msb, b.lsb]])];
const pick = (object, ...first) => [...first.map(bankOf), ...ALL.filter((b) => b.object === object && !first.includes(b.bank))].map(row);
const spec = {
  id: ID, name: NAME, model: [0x6c], anyMode: true, modes: NEED, voices: pick('voice', 8, 0), drums: pick('drum', 40, 0x7f), performances: pick('performance'), identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x77, 4, 0, 0, 0, 1, 0xf7],
  coverage: 'Edits the S03 live: normal voices with four elements, drum voices with 79 keys, Multis with their effects and 16 parts, the part settings and drum setups of its XG tone generator, and the system settings; reads and stores the memories, reads the other sounds while they play. Made from the Yamaha documents, not checked on a unit.',
  unitSetup: [
    { name: 'HOST SELECT', value: 'MIDI', where: 'the switch on the rear panel', need: 'everything this editor does over the MIDI connectors.', required: true },
    { name: 'Device No', value: 'all, or this editor\'s device number', where: 'MIDI mode, page 1', need: 'everything this editor does.', required: true, more: 'off: the S03 neither sends nor takes bulk data and parameter changes.' },
    { name: 'RxPgmChng and RxBankSel', value: 'on', where: 'MIDI mode, page 5', when: 'for Play', need: 'Play in the voice lists, and reading the GM/XG voices and kits.' },
    { name: 'Rcv Ch', value: 'the channel of this editor, or omni', where: 'MIDI mode, page 3', when: 'for Play', need: 'Play in the voice lists, and reading the GM/XG voices and kits.' },
    { name: 'Compare', value: 'off', where: 'the COMPARE / EDIT button', need: 'reading and sending: the S03 takes no SysEx while it compares.' },
  ],
};
const WORD = { voice: 'Voice', drum: 'Drum voice', performance: 'Multi' }, MODES = { voice: 'Voice', drum: 'Voice', performance: 'Multi' };
const core = motifCore(spec, { F, WORD, mixMode: '' }), { read, readSystem, send, slots, toMode } = core, T = s03Translators({ F, init });
const recall = (b, i, ctx) => { const x = bankOf(b); return [...(elsewhere(ctx, 1) ? toMode('voice', ctx) : []), [0xb0 | ctx.channel, 0, x.msb], [0xb0 | ctx.channel, 32, x.lsb], [0xc0 | ctx.channel, x.programs[i]]]; };
function memories(key, list, note, more = {}) {
  const s = slots(key, list, MODES[key], { label: WORD[key], ...more, own: { note: () => note, names: (b) => bankOf(b)?.names ?? null, recall, slotLabel: (b, i) => number3(bankOf(b)?.programs[i] ?? i) } }), fetch = s.fetch;
  return { ...s, ...(s.play ? { play: inTurn(s.play) } : {}), fetch: inTurn(async (api, b, i) => {
    if (b < 0x100) return fetch(api, b, i);
    await api.send([...toMode(key, api.ctx), ...recall(b, i, api.ctx)]);
    await new Promise((r) => { setTimeout(r, 300); });
    return read(api, key, F.KIND[key].header, MODES[key]);
  }) };
}

// ------------------------------------------------------------------ pages
const VOICE_TAB = { 'Mod wheel': 'controllers', AC1: 'controllers', 'Variation effect': 'effect' };
const viewOf = (key) => ({ base, i }) => (key === 'voice' && base[1] !== '0' ? { key: `e${i + 1}_`, section: `el${i + 1}` } : base === '470d00' ? { key: `k${i}_`, section: `k${i}` } : base === '310000' ? { key: `p${i + 1}_`, section: `part${i + 1}` } : { section: base.startsWith('3001') ? 'effects' : 'common' });
const by = (ps, label) => ps.find((p) => p.label === label)?.key, envelope = (levels, more) => ({ envelope: (ps) => ({ rates: ['Attack', 'Decay 1', 'Decay 2', 'Release'].map((l) => by(ps, `${l} rate`)), levels: levels.map((l) => (typeof l === 'number' ? l : by(ps, `${l} level`))), start: by(ps, 'Initial level'), sustain: 2, ...more }) });
const FIVE = ['Attack', 'Decay 1', 'Sustain', 'Release'];
const GROUPS = {
  'Pitch EG': envelope(FIVE, { bipolar: true }), 'Filter EG': envelope(FIVE, { bipolar: true }), 'Amplitude EG': envelope([1, 'Decay 1', 'Sustain', 0]), 'Filter and EG': { envelope: false }, Key: { envelope: false },
  'Table numbers': { note: 'Numbers of tables in the S03. Yamaha publishes no list of them.' },
};
const object = (key, o) => {
  const x = core.object(key, o, { params: s03Params({ F, key, view: viewOf(key) }).map((p) => (key === 'voice' && VOICE_TAB[p.group] ? { ...p, section: VOICE_TAB[p.group] } : p)), sendParam: key === 'system' ? sendS03(F) : inMode(NEED[key], sendS03(F), send(key)), init: () => init(key), startEffect: () => {}, groups: GROUPS });
  if (x.nameField) x.nameField.send = (d, ctx, before) => (elsewhere(ctx, NEED[key]) ? send(key)(d, ctx) : F.nameChanges(key)(d, ctx, before));
  return x;
};
const whole = (key, what, time) => ({ label: `Send to ${NAME}`, title: `Send the whole ${what} to what plays now (${MODES[key]} mode, about ${time} s); no memory is changed`, memory: false, build: send(key) });
const page = (key, sections, more) => object(key, { page: WORD[key], label: WORD[key], sectionLabel: 'Page', sections: tabs(...sections), fetch: inTurn((api) => read(api, key, F.KIND[key].header, MODES[key])), ...more });
const PLAYED = 'Play selects the sound on the unit. The GM/XG sounds are read while they play: a sound edited on the unit and not stored is lost.';

const VOICE = page('voice', [['common', 'Common'], ['controllers', 'Controllers'], ['effect', 'Effect'], ...range(4).map((i) => [`el${i + 1}`, `Element ${i + 1}`])], {
  icon: '\u25c6', category: T.category, note: 'Live over MIDI: what plays now in Voice mode. Select a normal voice on the unit.', sendAll: whole('voice', 'voice', 0.3), slots: memories('voice', spec.voices, PLAYED), ...T.voice,
});

const KIT_AT = F.blockAt('drum', '460000').at + 9, kitOf = (d) => X.KITS[d?.[KIT_AT] ?? 0] ?? X.KITS[0], byKey = new Map();
const CELL = [[2, 'Level'], [4, 'Pan'], [0, 'Coarse'], [1, 'Fine'], [11, 'Cutoff'], [12, 'Resonance'], [13, 'Attack'], [14, 'Decay 1'], [15, 'Decay 2'], [5, 'Reverb'], [6, 'Chorus'], [3, 'Alternate group'], [8, 'Key assign'], [9, 'Note off'], [10, 'Note on']];
const DRUM = page('drum', [['keys', 'All keys'], ['common', 'Common'], ...range(KEYS).map((i) => [`k${i}`, `Key ${noteText(LOW + i)}`])], {
  icon: '\u25cd', category: () => 'drums', note: 'Live over MIDI: what plays now in Voice mode. Select a drum voice on the unit.',
  kit: {
    section: 'keys', label: 'Keys', octave: -2, channel: (_m, g) => g.ctx.channel, playTitle: 'Needs the drum voice selected on the unit',
    maps: (d) => { const k = kitOf(d), names = new Map(X.kitNotes(k.msb, k.pgm)); return [{ key: 'keys', label: 'Keys', kit: { label: k.name, notes: range(KEYS).map((i) => ({ note: LOW + i, label: names.get(LOW + i) ?? noteText(LOW + i) })) } }]; },
    columns: CELL.map(([off, label]) => ({ key: off, label, ...(off === 10 ? { dims: true } : {}) })), param: (_m, off, note) => byKey.get(`k${note - LOW}_470d00_${off.toString(16).padStart(2, '0')}`) ?? null,
  },
  sendAll: whole('drum', 'drum voice', 0.8), slots: memories('drum', spec.drums, PLAYED), ...T.drum,
});
for (const p of DRUM.params) byKey.set(p.key, p);

/** XG address -> the byte of the Multi that holds the same. */
const PLACES = new Map(F.KIND.performance.blocks.flatMap((b) => b.rows.flatMap(([off, type]) => { const a = xgPlace(b, off); return a ? range(type ? 2 : 1).map((i) => [[a[0], a[1], a[2] + i].join(), b.at + off + i]) : []; })));
const MULTI = page('performance', [['common', 'Common'], ['effects', 'Effects'], ...range(16).map((i) => [`part${i + 1}`, `Part ${i + 1}`])], {
  icon: '\u25eb', namesFrom: ['voice', 'drum'], category: T.category, note: 'Live over MIDI: the Multi that plays now, in Multi mode; each part has its own MIDI channel. Another mode on the S03 loses what is not stored.', sendAll: whole('performance', 'Multi', 0.4),
  slots: memories('performance', spec.performances, 'Play sends the Multi to what plays now.', { playEdit: true }),
  multi: {
    label: 'Parts', count: 16, section: (i) => `part${i + 1}`, partLabel: (i) => `Part ${i + 1}`, channels: range(16).map((i) => [i, String(i + 1)]), note: `The Multi that plays now on the ${NAME}.`,
    columns: [{ label: 'Voice', params: ['Bank', 'Program'], role: 'patch' }, { label: 'Channel', params: ['Receive channel'], role: 'channel' }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Reverb', params: ['Reverb send'], role: 'send' }, { label: 'Chorus', params: ['Chorus send'], role: 'send' }, { label: 'Variation', params: ['Variation send'], role: 'send' }],
  }, ...T.performance,
});
{ // its parts and effects change as XG messages, also those the unit sends
  const native = MULTI.receive;
  MULTI.receive = (raw, d) => {
    const m = X.parseXg(raw);
    if (!m || m.bulk) return m ? null : native(raw, d);
    const o = Uint8Array.from(d), hit = m.data.map((v, i) => [PLACES.get([m.addr[0], m.addr[1], m.addr[2] + i].join()), v]).filter(([at]) => at !== undefined);
    if (!hit.length) return null;
    for (const [at, v] of hit) o[at] = v;
    const b = m.data.length > 1 && F.KIND.performance.blocks.find((x) => SLOT[x.base] && x.at === hit[0][0]);
    if (b) startEffect(SLOT[b.base], o, b);
    return o;
  };
}
const SYSTEM = object('system', {
  page: 'System', icon: '\u2699', label: 'System', sectionLabel: 'Page', autoLoad: true, mainlib: false, sections: tabs(['common', 'Settings']), fetch: readSystem, note: 'Live over MIDI.',
  sendAll: { label: `Send to ${NAME}`, title: 'Send all system settings', memory: true, build: (d, ctx) => F.toMessages('system', ctx, d, null) },
});

// ------------------------------------------------------------------ what only its XG messages reach
const XG = xgEditor({ X, name: NAME, labels: { system: 'XG system', effects: 'XG effects', parts: 'More part settings', drums: 'Drum setups 1-2' } });
const inMulti = (key) => inTurn(async (api) => { await api.send(toMode('performance', api.ctx)); return XG.readObject(api, key); });
const sendXg = (key) => inMode(0, X.sendParam, (d, ctx) => files(key).sendAll.build(d, ctx));
const files = (key) => { const f = XG.files(key); return { ...f, sendAll: { ...f.sendAll, title: 'Send them to the Multi that plays now (Multi mode); the S03 does not store them', memory: false, build: (d, ctx) => [...toMode('performance', ctx), ...f.sendAll.build(d, ctx)] } }; };
const LIVE = 'Live over MIDI, in Multi mode. The S03 does not store these with a Multi.';
const PARTS = {
  key: 'parts', page: 'More part settings', icon: '\u25a6', label: 'Part settings', size: X.PARTS * X.PART_SIZE, cols: 3, mainlib: false, init: X.partsInit, fetch: inMulti('parts'), params: X.PARAMS.parts, sendParam: sendXg('parts'), sections: range(X.PARTS).map((p) => ({ key: `p${p}`, label: X.partLabel(p) })), sectionLabel: 'Part', note: LIVE, ...files('parts'),
};
const SETUPS = {
  key: 'drums', page: 'Drum setup', icon: '\u25a4', label: 'Drum setups', size: 2 * X.DRUM_SIZE, cols: 4, mainlib: false, init: X.drumsInit, fetch: inMulti('drums'), params: X.PARAMS.drums, sendParam: sendXg('drums'), kit: XG.KIT, note: `${LIVE} For the parts with the mode Drum setup 1 or 2.`, ...files('drums'),
};

// ------------------------------------------------------------------ the definition; its dump asks for one sound at a time
const NAMED = { voice: [spec.voices, 'Voices'], drum: [spec.drums, 'Drum voices'], performance: [spec.performances, 'Multis'] };
/** Plain sounds of our own for the demo. */
const demo = (key, n) => {
  const d = F.setName(key)(init(key), `${{ voice: 'Voi', drum: 'Drm', performance: 'Mlt' }[key]} ${number3(n)}`), at = (base, off, i = 0) => F.blockAt(key, base, i).at + off, two = (o, v) => { d[o] = v >> 7; d[o + 1] = v & 127; }, waves = WAVES.length - SPECIAL;
  if (key === 'voice') {
    d[11] = 2 + n % 15; d[2] = 2 ** (1 + n % 4) - 1;
    for (const e of range(1 + n % 4)) { two(at('410000', 2, e), SPECIAL + (37 * (n + e)) % waves); d[at('410000', 4, e)] = 64 + (e % 2 ? 14 : -14) * e; two(at('410000', 0x34, e), 900 + (90 * n) % 1100); d[at('410000', 0x5b, e)] = 127 - 5 * (n % 9); d[at('410000', 0x5c, e)] = 30; two(at('410000', 0x64, e), 40 + 10 * (n % 8)); two(at('410000', 0x62, e), 20); }
  } else if (key === 'drum') { d[8] = 13; d[KIT_AT] = n % 18; }
  else for (const p of range(16)) { const b = at('310000', 0, p); if (p !== 9) { d[b] = 63; d[b + 1] = 8; d[b + 2] = (p + n) % 128; } d[b + 9] = 90 + (p * 7) % 30; d[b + 12] = 40 + (p * 13) % 48; }
  return d;
};
const every = (l) => l.map((b) => (b[6] ? [...b.slice(0, 3), 128, ...b.slice(4)] : b)); // the programs of these banks have gaps
const def = core.definition({ NAMED, objects: [VOICE, DRUM, MULTI, SYSTEM], simulate: () => s03Simulator({ F, spec: { ...spec, banks: ALL.filter((b) => b !== KITS8), voices: every(spec.voices), drums: every(spec.drums) }, demo }) });
const isFoot = (raw) => F.parseBulk(raw)?.addr[0] === FOOT, steps = def.fullDump.filter((s) => s.group === 'System');
for (const user of [true, false]) for (const [key, [l, what]] of Object.entries(NAMED)) {
  const seconds = F.toMessages(key, {}, F.init(key), F.KIND[key].header).reduce((a, m) => a + m.length, 0) / 3000;
  for (const [, label, hi, count, , first] of l.filter((b) => !b[6] && b[4] === user)) for (const i of range(count)) steps.push({ label: `${what}, ${label} ${number3(i)}`, group: user ? what : `Preset ${what.toLowerCase()}`, optional: true, entry: `${what}, ${label}`, seconds, expect: (got) => got.some(isFoot), timeout: 4000, bytes: (ctx) => F.ask(ctx, [HEAD, hi, first + i]), accept: (raw) => !!F.parseBulk(raw) });
}
function libraryItems(msgs) {
  const xg = msgs.filter((m) => X.isXg(m)), items = def.libraryItems(msgs.filter((m) => !X.isXg(m)));
  return xg.length ? [...items, ...XG.libraryItems(xg).map((x) => ({ ...x, key: `xg-${x.key}`, object: ['parts', 'drums'].includes(x.object) ? x.object : null }))] : items;
}

export default {
  ...def, objects: [VOICE, DRUM, MULTI, PARTS, SETUPS, SYSTEM], fullDump: steps, libraryItems, minGap: 10, identity: { family: [0, 0x41], model: [0x77, 4] }, fromDocs: true,
  isOwn: (raw) => def.isOwn(raw) || X.isXg(raw), isRequest: (raw) => def.isRequest(raw) || (raw?.length === 8 && raw[0] === 0xf0 && raw[1] === X.YAMAHA && (raw[2] & 0xf0) === 0x20 && raw[3] === X.XG),
  connectTasks: [{ label: 'Following the S03', run: XG.follow }],
};
