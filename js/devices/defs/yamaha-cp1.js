// The Yamaha CP1 stage piano: performances with two parts and four zones, and the system settings, live over MIDI, from its own program 1.21 in the emulator
// (docs/devices/yamaha-cp1.md). It speaks the message format of the Motif line (yamaha-motif-format.js, yamaha-motif-core.js) with blocks of its own (yamaha-cp1-map.js).
import { motifFormat } from './yamaha-motif-format.js';
import { motifCore, tabs } from './yamaha-motif-core.js';
import { motifSimulator } from './yamaha-motif-sim.js';
import { effectTypes } from './yamaha-motif-params.js';
import { BLOCKS, LABELS, FX, STIFFNESS } from './yamaha-cp1-map.js';
import { LOW_PEAK } from './yamaha-cp5-map.js';
import { PRESETS } from './yamaha-cp1-data.js';
import { cp1Formats, cp1Params, sendCp1, slotOf, startEffect, loadVoice, settlePower, PRE_SWITCH, PRE_TWIN } from './yamaha-cp1-params.js';
import { cp1Translators } from './yamaha-cp1-translate.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), KEY = 'performance', NAME = 'CP1', ID = 'yamaha-cp1', TIMEOUT = 4000;
const PAGE_OF = [[/^(Pitch bend|Foot .*|Left pedal|Center pedal|Assignable knobs)$/, 'controllers']];
const viewOf = (key) => ({ base, i }) => {
  if (key === 'system') return { section: base === '000000' ? 'common' : 'eq' };
  if (/^31/.test(base)) return { key: `p${i + 1}_`, section: `part${i + 1}` };
  if (base === '320000') return { key: `z${i + 1}_`, section: 'zones', group: (g) => `Zone ${i + 1}${g === 'Zone' ? '' : `: ${g === 'MIDI sound' ? g : g.toLowerCase()}`}` };
  return { section: 'common' };
};
const masterEq = { eq: { range: 12, bands: ['lowshelf', 'peak', 'peak', 'peak', 'highshelf'].map((type, i) => { const k = (n) => `002000_${(4 * i + n).toString(16).padStart(2, '0')}`; return { type, freq: k(1), gain: k(0), ...(type === 'peak' ? { q: k(2) } : { shape: k(3) }) }; }) } };

const memory = (kind, first, high, i) => ({ msb: 63, lsb: first + i, label: `${kind} ${i + 1}`, object: KEY, bank: high + i, count: 16 });
const banks = [...range(3).map((i) => memory('User', 64, 0x40, i)), ...range(3).map((i) => ({ ...memory('Preset', 61, 0x3d, i), names: PRESETS[i].map(([n]) => n) })), ...range(3).map((i) => memory('External', 67, 0x43, i))];
// [bank, label, second byte of the header, how many, may be stored]; the external ones only while they play
const performances = banks.map((b) => (b.label[0] === 'E' ? [b.bank, b.label, null, 16, false, 0, [b.msb, b.lsb]] : [b.bank, b.label, b.bank, 16, b.label[0] === 'U']));
const spec = {
  id: ID, name: NAME, model: [0x7f, 0x0c], banks, voices: [], drums: [], performances, anyMode: true, identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x3b, 6, 2, 0, 0, 0x7f, 0xf7],
  coverage: 'Edits the CP1 live: performances with two parts, their pre-amplifiers, modulation effects and power amplifiers, reverb, controllers, knobs and zones, the system settings with master EQ, and the hammer stiffness steps. Reads the presets, reads and stores user performances. Checked with its own program in an emulator, not on hardware.',
  unitSetup: [
    { name: 'DevNo', value: 'all, or this editor\'s device number', where: '[UTILITY], MIDI page', need: 'everything this editor does.', required: true, more: 'off: the CP1 neither sends nor takes sound data.' },
    { name: 'In/Out', value: 'MIDI or USB MIDI, as the cable you use', where: '[UTILITY], MIDI page', need: 'everything this editor does.', required: true, more: 'Only one of the two works at a time.' },
    { name: 'RecvCh', value: 'the channel of this editor, or omni', where: '[UTILITY], MIDI page', when: 'for Play', need: 'Play in the list, and reading external performances.' },
  ],
};
const F = motifFormat({
  model: spec.model, map: { blocks: BLOCKS, formats: cp1Formats, UNUSED: {} }, labels: LABELS,
  objects: {
    performance: { header: [0x4f, 0], blocks: ['300000', '300100', '300500', '300600', ...['310000', '311000', '312000', '313000', '314000', '315000'].map((b) => [2, [b]]), [4, ['320000']]] },
    system: { header: null, blocks: ['000000', '002000'] }, stiffness: { header: null, blocks: ['005000'] },
  },
});
const effects = effectTypes(FX), WORD = { performance: 'Performance' }, core = motifCore(spec, { F, WORD, mixMode: '' }), { read, send, slots, select } = core;
const blank = () => { const d = F.init(KEY); for (const i of range(4)) d[F.blockAt(KEY, '320000', i).at] = [0x30, 0x21, 2, 3][i]; for (const i of [0, 1]) loadVoice(F, d, i); d[F.blockAt(KEY, '310000', 1).at + 34] = 0; return d; };
const T = cp1Translators({ F, id: ID, effects, blank });

// ---------------------------------------------------------------- system: one request, two blocks; the stiffness steps: a request for each value
const SYSTEM_ASK = [0, 0, 0], PORT = 25, port = new WeakMap(), STEPS = F.KIND.stiffness.blocks[0]; // the MIDI connection the unit had when it was read: a whole send leaves it
const parsed = (raw) => F.parseBulk(raw), isSystem = (raw) => { const x = parsed(raw); return !!x && F.KIND.system.by.has(x.addr.join()); }, isStep = (raw) => { const x = F.parseChange(raw); return !!x && x.addr[0] === 0 && x.addr[1] === 0x50 && x.addr[2] < 15; };
async function readSystem(api) {
  const r = await api.g.client.request(Uint8Array.from(F.ask(api.ctx, SYSTEM_ASK)), { collect: (_m, raw) => isSystem(raw), match: () => false, complete: (l) => l.length >= 2, timeout: TIMEOUT }), d = F.init('system');
  const got = r.messages.map((m) => parsed(m.raw ?? m)); if (got.length < 2) throw new Error('The system settings arrived incomplete.');
  for (const x of got) d.set(x.data, F.KIND.system.by.get(x.addr.join()).at);
  if (api.ctx.data) port.set(api.ctx.data, d[PORT]);
  return d;
}
const buildSystem = (d, ctx) => { const o = Uint8Array.from(d), was = ctx?.data && port.get(ctx.data); if (was !== undefined) o[PORT] = was; return F.toMessages('system', ctx, o, null); };
const askStep = (ctx, i) => { const m = F.ask(ctx, [0, 0x50, i]); m[2] = 0x30 | (m[2] & 15); return m; }, stepMessages = (d, ctx) => range(15).map((i) => F.change(ctx, [0, 0x50, i], [d[i]]));
async function readSteps(api) {
  const d = F.init('stiffness');
  for (const i of range(15)) { const r = await api.g.client.request(Uint8Array.from(askStep(api.ctx, i)), { match: (_m, raw) => isStep(raw) && F.parseChange(raw).addr[2] === i, timeout: TIMEOUT }); d[i] = F.parseChange(r.raw ?? r).bytes[0]; }
  return d;
}

// ---------------------------------------------------------------- objects
const paramsOf = (key) => cp1Params({ F, effects, key, view: viewOf(key) }).map((p) => ({ ...p, section: p.section === 'common' && key === KEY ? PAGE_OF.find(([re]) => re.test(p.group))?.[1] ?? 'common' : p.section }));
const object = (key, o, more = {}) => core.object(key, o, { params: paramsOf(key), sendParam: sendCp1(F), init: () => (key === KEY ? blank() : F.init(key)), startEffect: (slot, d, at) => startEffect(effects, slot, d, at), groups: {}, ...more });
const PERFORMANCE = object(KEY, {
  page: 'Performance', label: 'Performance', icon: '◫', sectionLabel: 'Page', category: T.category, note: 'Live over MIDI: the performance that plays now.', fetch: (api) => read(api, KEY, F.KIND.performance.header, 'Performance'),
  sections: tabs(['common', 'Common'], ['part1', 'Part 1'], ['part2', 'Part 2'], ['controllers', 'Controllers'], ['zones', 'Zones']),
  slots: slots(KEY, performances, 'Performance', {
    label: 'Performance', own: { names: (b) => banks.find((x) => x.bank === b)?.names ?? null, recall: select(banks), slotLabel: (_b, i) => String(i + 1).padStart(2, '0'), note: () => 'Presets are read only. Stored performances stay until power off; to keep one, play it and press [STORE] on the unit. External performances come from the USB drive at the unit: reading one plays it.' },
  }),
  sendAll: { label: `Send to ${NAME}`, title: 'Send the whole performance to what plays now (about 0.3 s over MIDI); no memory is changed', memory: false, build: send(KEY) },
  nameField: { length: F.nameLen, label: 'Performance name', get: F.nameOf(KEY), set: F.setName(KEY), help: '10 characters: letters, digits, signs and spaces.', send: F.nameChanges(KEY) },
  groupInfo: {
    Keyboard: { note: 'Split: part 1 plays below the split point, part 2 from it on. Zones: the page Zones works.' }, 'Pre-amplifier': { note: 'It comes with the voice: a new voice loads its own one. The volume of the part is here.' },
    'Assignable knobs': { note: 'What the six knobs move when a performance is chosen.' }, 'Modulation effect': { note: 'A new type loads the start values of the unit.' }, 'Power amplifier': { note: 'The grand pianos take only the clean amplifier and the compressor.' },
    ...Object.fromEntries(range(4).map((i) => [`Zone ${i + 1}`, { note: `${i < 2 ? `Plays part ${i + 1}; over` : 'Over'} MIDI it sends on channel ${i + 1}.${i ? '' : ' Zones work when Mode is zones (Common page).'}` }])),
  },
  multi: { label: 'Parts', page: 'Parts', count: 2, section: (i) => `part${i + 1}`, partLabel: (i) => `Part ${i + 1}`, note: 'Both parts play on the receive channel of the unit.',
    columns: [{ label: 'On', params: ['Part'], role: 'on' }, { label: 'Voice', params: ['Voice'], role: 'patch' }, { label: 'Pan', params: ['Pan'] }, { label: 'Reverb', params: ['Reverb send'] }, { label: 'Note shift', params: ['Note shift'] }, { label: 'Detune', params: ['Detune'] }] },
  toCommon: T.toCommon, fromCommon: T.fromCommon,
});
const { receive } = PERFORMANCE;
PERFORMANCE.receive = (raw, d) => { const n = receive(raw, d); return n && settlePower(F, d, n); };
const SYSTEM = object('system', {
  page: 'System', icon: '⚙', label: 'System', sectionLabel: 'Page', autoLoad: true, mainlib: false, sections: tabs(['common', 'Settings'], ['eq', 'Master EQ']), fetch: readSystem, note: 'Live over MIDI.', groupInfo: { 'Master EQ': masterEq },
  sendAll: { label: `Send to ${NAME}`, title: 'Send all system settings, except which connection carries MIDI', memory: true, build: buildSystem },
});
SYSTEM.params.find((p) => p.label === 'MIDI connection').help = 'Leave it on the connection you use now: the other one cuts this editor off.';
const STEP = object('stiffness', {
  page: 'Hammer steps', icon: '♪', label: 'Hammer stiffness steps', sectionLabel: 'Page', autoLoad: true, mainlib: false, sections: tabs(['common', 'Steps']), fetch: readSteps, note: 'What each step of "Hammer stiffness" does in the piano sound. These values are on no screen of the unit.',
  sendAll: { label: `Send to ${NAME}`, title: 'Send the 15 values', memory: true, build: stepMessages }, groupInfo: { [STIFFNESS[2]]: { note: 'The start values of the unit are those of New.' } },
  toSyx: (d, ctx) => stepMessages(d, ctx).map((m) => Uint8Array.from(m)), fromSyx: (msgs) => { const l = msgs.map((m) => Uint8Array.from(m)).filter(isStep); if (!l.length) return null; const d = F.init('stiffness'); for (const m of l) { const x = F.parseChange(m); d[x.addr[2]] = x.bytes[0]; } return d; },
});

/** What the unit changes along with a setting. */
const follow = (key, d, w, off, was) => {
  if (w.base === '310000' && off === 2 && d[w.at + 2] !== was) loadVoice(F, d, w.i);
  if (w.base === '311000' && off === PRE_SWITCH) d[w.at + PRE_TWIN] = d[w.at + off];
  if (w.base === '002000' && off === 3 && d[w.at + off]) d[w.at + 1] = Math.max(d[w.at + 1], LOW_PEAK);
};
/** The presets of the demo play the voices of the unit's own; the other sounds are plain ones. */
const demo = (_key, n, label) => {
  // the simulator counts n from the bank modulo 7: 5, 6 and 0 are the presets
  const i = Number(/^Perf (\d+)$/.exec(label)?.[1] ?? 1) - 1, row = PRESETS[[2, -1, -1, -1, -1, 0, 1][n - i]]?.[i], [name, v1, v2] = row ?? [label, n % 17, n % 3 ? null : 15], d = F.setName(KEY)(blank(), name);
  for (const [p, v] of [[0, v1], [1, v2 ?? 14]]) { d[F.blockAt(KEY, '310000', p).at + 2] = v; loadVoice(F, d, p); } d[F.blockAt(KEY, '310000', 1).at + 34] = v2 === null ? 0 : 1;
  const m = F.blockAt(KEY, '312000', 0).at; d[m] = 32 + n % 10; d[m + 1] = 0; return startEffect(effects, 'mod', d, m);
};
function simulate() {
  const u = motifSimulator({ F, spec, effects, startEffect, slotOf, follow, demo });
  return { ...u, handle: (raw) => {
    const b = Array.from(raw), kind = b[2] & 0xf0, own = F.own(b), mine = own && b[5] === 0;
    if (mine && kind === 0x20) return b[6] === 0 && b[7] === 0 ? F.toMessages('system', { deviceId: b[2] & 15 }, u.mem.edit.system, null) : [];
    if (mine && kind === 0x30 && b[6] === 0x50 && b[7] < 15) return [F.change({ deviceId: b[2] & 15 }, [0, 0x50, b[7]], [u.mem.edit.stiffness[b[7]]])];
    if (mine && !kind && b[8] === 0x50) return []; // (the steps go as single values only)
    const was = Uint8Array.from(u.mem.edit.performance), out = u.handle(raw);
    if (own && kind === 0x10) settlePower(F, was, u.mem.edit.performance);
    return out;
  } };
}

const def = core.definition({ NAMED: { performance: [performances, 'Performances'] }, objects: [PERFORMANCE, SYSTEM, STEP], simulate });
const fullDump = [
  { label: 'System', group: 'System', entry: 'System', seconds: 0.1, expect: 2, retry: 1, timeout: TIMEOUT, bytes: (ctx) => F.ask(ctx, SYSTEM_ASK), accept: isSystem },
  { label: 'Hammer stiffness steps', group: 'System', entry: 'System', seconds: 0.3, expect: 15, retry: 1, timeout: TIMEOUT, bytes: (ctx) => range(15).map((i) => askStep(ctx, i)), accept: isStep },
  ...def.fullDump.filter((s) => !s.label.startsWith('System ') && !/005000|stiffness/i.test(s.label)),
];
/** The items of a file: the values of the stiffness steps are one. */
const libraryItems = (msgs) => {
  const steps = msgs.filter(isStep), out = def.libraryItems(msgs.filter((m) => !isStep(m)));
  return steps.length ? [...out, { key: 'stiffness', label: 'Hammer stiffness steps', name: '', object: 'stiffness', msgs: steps }] : out;
};
/** The memories in a list of messages: [their header, their messages]. */
const place = (raw) => { const x = parsed(Uint8Array.from(raw)); return x && (x.addr[0] === 0x0e || x.addr[0] === 0x0f) ? x.addr : null; }, isUser = (hi) => hi >= 0x40 && hi <= 0x42;
/** The unit would take a preset or external performance too, and keep it until power off: a file goes without them. */
function tidySend(msgs) {
  let skip = false; const out = [];
  for (const raw of msgs) { const a = place(raw), other = a && a[1] !== 0x4f && !isUser(a[1]); if (a?.[0] === 0x0e) skip = !!other; if (!skip && !other) out.push(raw); if (a?.[0] === 0x0f) skip = false; }
  return out;
}
// What comes over MIDI goes into the working memory only; the unit writes its flash memory at its own store.
const sendQuestion = (msgs) => {
  const k = msgs.filter((m) => { const a = place(m); return a?.[0] === 0x0e && isUser(a[1]); }).length;
  return k ? { title: 'Send into the user performances', text: `${k} user performance(s) of the CP1 are replaced, until power off.`, more: 'To keep one after that, play it and store it with [STORE] on the unit.', ok: 'Send' } : null;
};
export default { id: ID, name: NAME, ...def, tidySend, sendQuestion, fullDump, libraryItems, presetRows: PRESETS, identity: { family: [0, 0x41], model: [0x3b, 6] } };
