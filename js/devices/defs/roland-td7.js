// Roland TD-7 (1992): percussion sound module with 9 trigger inputs. 32 patches, 512 instruments, performance sections, chains and system, over its own
// messages; sequences are kept whole. Built from its owner's manual alone (roland-td7-model.js, docs/devices/roland-td-7.md); nothing ran in an emulator or
// on hardware. Shared with the TD-10, TD-6 and TD-5: roland-td-early.js.
import * as P from './roland-td7-model.js';
import { tdEditor, soundTable, upTo } from './roland-td-early.js';
import { panelWay } from './roland-td7-panel.js';
import { tdTranslate } from './roland-td-early-translate.js';
import { byteName } from '../generic/namefield.js';
import { writeParam, readParam } from '../../core/model/memmap.js';
import { clamp } from './translate-helpers.js';

const { M, I, NOTES, OFF } = P, dev = (ctx) => (ctx?.deviceId ?? 0x10) & 31;
/** Bulk Dump of the panel (manual p. 122). */
const W = panelWay({
  M, unit: 'TD-7', how: 'stop its sequencer, press SYSTEM, select MIDI, ENTER, select Bulk Dump, choose ALL, then press ENTER twice',
  seen: (g, key, n, d) => { if (key === 'patch') programsOf(g.ctx).set(n, d.slice(0, 2)); U.seen(g, key, n, d); },
});
const U = tdEditor({ M, dev, panel: W, named: { patch: P.patchName.get, inst: P.instLabel }, WHERE: { patch: (n) => `Patch ${n + 1}`, inst: (n) => `Instrument ${n + 1}` } });
const { stateOf } = U;
/** A channel of the system page once it was read, else the one of a new unit. */
const channel = (ctx, at) => (stateOf(ctx).setup?.[at] ?? 9) & 15;

// ---------------------------------------------------------------- patches
const byKey = (note, what) => P.param(`n${note}.${what}`);
const T = tdTranslate({
  id: 'roland-td-7', what: 'patch', size: M.objects.patch.size, first: P.firstPatch, names: I.names.slice(0, OFF), forNote: P.forNote, nameOf: P.patchName.get, setName: P.patchName.put,
  places: NOTES.map(({ note }) => ({ label: P.noteText(note), note: () => note })), byNote: Object.fromEntries(NOTES.map(({ note }, i) => [note, i])), spare: [],
  get: (d, i) => { const n = P.instAt(d, NOTES[i].at + 3); return { inst: n >= OFF ? null : n }; },
  set: (d, i, x) => { d.set([0, 0, 0], NOTES[i].at); P.putInst(d, NOTES[i].at + 3, x.inst); d[NOTES[i].at + 5] = 0; P.putInst(d, NOTES[i].at + 6, OFF); },
  off: (d, i) => { P.putInst(d, NOTES[i].at + 3, OFF); P.putInst(d, NOTES[i].at + 6, OFF); },
});
function toCommon(d) {
  const c = T.toCommon(d);
  c.notes = c.notes.map(({ note, label, name }) => ({ note, label, name, coarse: readParam(d, byKey(note, 'ap')) }));
  return c;
}
/** Level, pan and sends are settings of the instruments, which all patches share. */
function fromCommon(c, base) {
  const { data, report } = T.fromCommon(c, base), at = report.mapped.indexOf('level, pan and reverb send'); if (at < 0) return { data, report };
  let moved = 0;
  for (const n of c.notes) if (n.coarse && byKey(n.note, 'ap') && P.instAt(data, NOTES[n.note - 35].at + 3) !== OFF) { writeParam(data, byKey(n.note, 'ap'), clamp(n.coarse, -48, 48)); moved++; }
  report.mapped.splice(at, 1, ...(moved ? ['pitch, in semitones'] : [])); report.dropped = report.dropped.filter((t) => !/^pitch, filters/.test(t));
  report.dropped.push('level, pan, sends and decay: on the TD-7 they belong to the instruments, which all patches share');
  return { data, report };
}
/** The program number of patch i: read with its name; else that of a new unit. null: the patch has none. */
const programs = new WeakMap(), programsOf = (ctx) => { const st = stateOf(ctx); if (!programs.has(st)) programs.set(st, new Map()); return programs.get(st); };
const programOf = (ctx, i) => { const L = stateOf(ctx).live.patch, d = L?.n === i ? L.d : programsOf(ctx).get(i) ?? [64 + i, 0]; return d[1] ? null : d[0]; };
async function patchHead(g, i) {
  const from = (d) => { const name = P.patchName.get(d); programsOf(g.ctx).set(i, d.slice(0, 2)); stateOf(g).names.patch.set(i, name); return name || '(no name)'; };
  const known = W.before(g, 'patch', i); if (known) return from(known);
  try { const d = await askHead(g, i); W.answered(g); return from(d); } catch (err) { return from(W.instead(g, 'patch', i, err)); }
}
async function askHead(g, i) {
  const r = await g.client.request(M.ask(dev(g.ctx), [0, i, 0, 0], 8), { match: (_m, raw) => { const p = M.parse(Uint8Array.from(raw.raw ?? raw)); return p?.key === 'patch' && p.n === i && p.at === 0; }, timeout: 2000 });
  return M.parse(Uint8Array.from(r.raw ?? r)).data;
}
const patch = U.memoryObject('patch', {
  label: 'Patches', slotLabel: (_b, i) => String(i + 1), namesOnOpen: true, fetchName: (api, _b, i) => patchHead(api.g, i),
  scanBank: async (api, _b, onName, stop) => { for (let i = 0; i < P.PATCHES && !stop?.(); i++) onName(i, await patchHead(api.g, i)); },
  recall: (_b, i, ctx) => { const pc = programOf(ctx, i); return pc === null ? [] : [0xc0 | channel(ctx, P.CTRL_CH), pc]; },
  note: () => 'Edit reads a patch. The TD-7 has no edit buffer: changes go into that patch at once.',
}, {
  page: 'Patch', icon: '▦', label: 'Patch', cols: 3, init: P.firstPatch, params: P.PATCH_PARAMS, name: (d) => P.patchName.get(d) || '(no name)', nameField: { ...U.nameField('patch', P.NAME), ...byteName({ at: 2, length: P.NAME }) },
  sections: [{ key: 'notes', label: 'Notes' }, { key: 'trig', label: 'Triggers' }, { key: 'patch', label: 'Pedal and patch' }, { key: 'fx', label: 'Effects' }],
  kit: {
    ...soundTable([], () => '', [['a.group', 'Group 1'], ['a.0', 'Sound 1'], ['ap', 'Pitch 1'], ['l', 'Layer'], ['v', 'Value'], ['b.group', 'Group 2'], ['b.0', 'Sound 2'], ['bp', 'Pitch 2']], (_s, col) => byKey(35, col)), label: 'Notes', section: 'notes',
    maps: () => [{ key: 'notes', label: `${NOTES.length} notes`, kit: { label: '', notes: NOTES.map(({ note }) => ({ note, label: P.noteText(note) })) } }],
    param: (_k, col, note) => byKey(note, col), channel: (_k, g) => channel(g.ctx, P.INST_CH), playTitle: 'Play the note on the TD-7, with its patch',
  },
  groupInfo: Object.fromEntries([...P.TRIGGERS.map((t) => t.label), 'Hall', 'Room', 'Plate', 'Delay', 'Chorus', 'Flanger', 'Hi-hat pedal'].map((k) => [k, { envelope: false }])),
  category: () => 'none', patchKinds: ['rhythm'], toCommon, fromCommon,
});

// ---------------------------------------------------------------- instruments, performance sections, chains, system
const inst = U.memoryObject('inst', {
  label: 'Instruments', slotLabel: (_b, i) => I.text(i), ...U.nameSlots('inst', 6), namesOnOpen: false,
  note: () => 'The names beside the numbers are those of a new TD-7. All patches share the instruments: a change is heard in each patch that uses it.',
}, {
  warning: (ctx) => (ctx && stateOf(ctx).live.inst ? null : 'What is here is not in the TD-7 yet. Edit an instrument of the list, or store this one: then changes go to the TD-7 as you make them.'),
  page: 'Instruments', icon: '◆', label: 'Instrument', cols: 3, init: P.firstInst, params: P.INST_PARAMS, name: P.instLabel, nameField: { ...U.nameField('inst', 5), help: 'The extension, the letter for the kind of sound, is a setting of its own' }, mainlib: false,
  sections: [{ key: 'inst', label: 'Instrument' }], groupInfo: { 'Pitch bend': { envelope: false }, Sound: { envelope: false } },
});
const AT_ONCE = 'Changes go to the TD-7 at once.';
const chain = U.setupObject({ page: 'Chains', icon: '⛓', label: 'Patch chains', cols: 4, init: P.firstChain, params: P.CHAIN_PARAMS, sections: [{ key: 'chain', label: 'Chains' }], note: `The order in which a footswitch goes through the patches. ${AT_ONCE}` }, 'chain');
const pfm = U.setupObject({ page: 'Performance', icon: '♪', label: 'Performance sections', init: P.firstPfm, params: P.PFM_PARAMS, sections: [{ key: 'pfm', label: 'Sections' }], note: `Three parts that play one instrument over the keys, a bass for example. Each patch chooses the instruments. ${AT_ONCE}` }, 'pfm');
const setup = U.setupObject({ page: 'System', icon: '⚙', label: 'System', init: P.firstSystem, params: P.SYSTEM_PARAMS, sections: [{ key: 'sys', label: 'System' }], note: `One for the whole TD-7. ${AT_ONCE}` });

// ---------------------------------------------------------------- dumps, demo mode
const other = { test: (b) => b[0] === 5 || M.parse(M.message(0, 0x12, [...b])) === null, end: () => true, label: 'sequences' };
const some = (key, first, count, label) => ({
  label, bytes: (ctx) => upTo(count).flatMap((i) => M.requests(dev(ctx), key, first + i)), accept: (raw) => { const p = M.parse(Uint8Array.from(raw)); return p?.key === key && p.n >= first && p.n < first + count; },
  expect: (l) => { const all = M.gather(l); return upTo(count).every((i) => all.get(`${key} ${first + i}`)?.whole); }, timeout: 4000, quiet: 1500, gap: 60, seconds: Math.ceil(count * 0.09),
});
const sequences = { label: 'Sequences', bytes: (ctx) => [M.message(dev(ctx), 0x11, [5, 0, 0, 0, 0, 1, 0, 0])], accept: (raw) => M.bodyOf(Uint8Array.from(raw))?.[0] === 5, timeout: 5000, quiet: 3000, gap: 100, seconds: 20 };
const requests = [U.step('setup', 0, { seconds: 1 }), U.step('pfm', 0, { seconds: 1 }), U.step('chain', 0, { seconds: 1 }), ...upTo(4).map((b) => some('inst', 128 * b, 128, `Instruments ${128 * b + 1}-${128 * b + 128}`)), sequences];
export function simulate() {
  const own = { patch: upTo(P.PATCHES).map((i) => { const d = P.patchName.put(P.firstPatch(), `Demo${i + 1}`); d[0] = 64 + i; [[36, 0, 89], [38, 89, 110], [48, 203, 90], [51, 323, 16]].forEach(([note, first, n]) => P.putInst(d, NOTES[note - 35].at + 3, first + ((i * 7) % n))); return d; }), inst: upTo(P.INSTRUMENTS).map((i) => { const d = P.firstInst(); P.instName.put(d, `I${i + 1}`); d[5] = 'KSTHCPMEB?E'.charCodeAt(I.groupOf(i)); if (i === OFF) d[5] = 69; d[6] = (i >> 4) & 15; d[7] = i & 15; return d; }), pfm: [P.firstPfm()], setup: [P.firstSystem()], chain: [P.firstChain()] };
  return U.simulator({
    own, device: 0x10, answer: ([a]) => (a === 5 ? [M.message(0x10, 0x12, [5, 0, 0, 0, ...upTo(64)])] : []),
    short: (b, st) => { const s = own.setup[0]; if (b[0] === (0xc0 | s[P.CTRL_CH]) && s[P.PC_RX]) { const n = own.patch.findIndex((d) => !d[1] && d[0] === b[1]); if (n >= 0) st.kit = n; } },
  });
}
const MIDI_PAGE = 'SYSTEM, then MIDI, ENTER';
export const def = {
  simulate, fromDocs: true, opened: W.opened, completeDump: W.completeDump, beforeMissing: () => {},
  completeDumpTitle: 'Read everything into the Branch Library: by request, or by the Bulk Dump of the panel',
  coverage: 'Edits the TD-7\'s 32 patches, 512 instruments, performance sections, chains and system as you change them; saves its sequences and sends them back. Built from its manual, not checked on a unit.',
  sysex: { manufacturer: [0x41], model: M.model, deviceIdDefault: 0x10 }, defaultChannel: 9, identity: false,
  gapAfter: (raw) => (!M.isOwn(raw) ? 0 : 45),
  unitSetup: [
    { name: 'Sys Exc Rx', value: 'ON', where: MIDI_PAGE, need: 'reading and storing.', required: true },
    { name: 'Midi In', value: 'ON', where: MIDI_PAGE, need: 'everything.', required: true, more: 'Stop the sequencer too: the TD-7 takes data only while it is stopped.' },
    { name: 'Device ID', value: '17', where: MIDI_PAGE, need: 'reading and storing.', required: true, more: 'Another number works too: set it on the Connect page, counted from 0 (17 is 16).' },
    { name: 'Prg Chg Rx', value: 'ON', where: MIDI_PAGE, need: 'Play: choosing a patch from the editor.', more: 'The channel is Ctrl Tr Ch, read with the System page; until then the editor uses 10.' },
  ],
  ...U.library(other), requests: [...requests, ...upTo(P.PATCHES).map((i) => U.step('patch', i, { seconds: 5 }))], fullDump: [...requests, ...upTo(P.PATCHES).map((i) => U.step('patch', i, { entry: 'Patches', seconds: 5 }))],
  objects: [patch, inst, chain, pfm, setup],
  midiNotes: [
    'The notes of the triggers are set in each patch: 35 (B1) to 93 (A6).',
    'A program change selects the patch that has this number. On a new TD-7 patch 1 is program 65, patch 17 is 81.',
    'The notes play on the channel of the instrument section, 10 on a new unit; the performance sections have 11 to 13.',
    'The TD-7 has no edit buffer: what is changed here is changed in its memory.',
    'If the TD-7 does not answer, start Bulk Dump on it (SYSTEM, MIDI): the pages take what comes. Complete dump also saves it. The manual is not clear about requests.',
  ],
};
export default def;
export const _test = { U, W, programOf };
