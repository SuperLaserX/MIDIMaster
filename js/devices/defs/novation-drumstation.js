// Novation Drum Station (1996, program V1.2): the sounds of the TR-808 and the TR-909, 25 factory and 15 user programs without names. The unit answers
// nothing: it sends programs and its memory only when SAVE is pressed on the panel. With WRITE on Enable it stores a program that arrives in the selected
// one, and takes the memory. Checked by running the unit's program (tools/bassstation/check-drum.mjs). docs/devices/novation-drumstation.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import * as P from './novation-drumstation-data.js';
import { simulate } from './novation-drumstation-sim.js';
import { FAMILY, programToCommon, programFromCommon } from './novation-drumstation-translate.js';

const { two, upTo } = P, u8 = (b) => Uint8Array.from(b), chOf = (ctx) => (ctx?.channel ?? 0) & 15, KEEP = 600000;
const save = (type) => `press MODE until SAVE is on, press - until the display shows ${type}, then press +`, DUMP = `On the unit, ${save('SA')}.`;

// ------------------------------------------------------------------ what the unit sent: kept 10 minutes, changed with every store
const unit = { tr: null, mem: null, at: 0 };
const kept = () => (unit.mem && Date.now() - unit.at < KEEP ? unit.mem : null);
/** Another MIDI port: what was read belongs to the unit before. */
function on(g) { const tr = g?.transport; if (tr && tr !== unit.tr) Object.assign(unit, { tr, mem: null, at: 0 }); }
function take(raw) { const m = P.parse(raw); if (m?.kind !== 'memory' || !m.whole) return; unit.mem = m.bytes; unit.at = Date.now(); }
/** Waits until SAVE is pressed on the unit; `kind` is the message to wait for. */
function listen(api, type, kind, timeout = 60000) {
  on(api.g); const tr = api.g?.transport; if (!tr?.on) throw new Error('No MIDI input is open to receive from the unit.');
  api.toast?.(`On the unit, ${save(type)}.`, 'info', 12000);
  return new Promise((resolve, reject) => {
    let off = null; const end = (f, x) => { clearTimeout(timer); off?.(); f(x); }, timer = setTimeout(() => end(reject, new Error(`Nothing arrived. On the unit, ${save(type)}, and check the cable from its MIDI OUT.`)), timeout);
    off = tr.on('sysex', (raw) => { const m = P.parse(raw); if (!m) return; take(raw); if (m.kind === kind && m.whole) end(resolve, m.bytes); });
    if (tr.sim?.dump && typeof tr._reply === 'function') tr.sim.dump(type === 'SA').forEach((x) => tr._reply(x, 200)); // demo mode: as if the button was pressed
  });
}
const readMemory = async (api) => { on(api.g); return kept() ?? listen(api, 'SA', 'memory', 90000); };
const readProgram = (api) => listen(api, 'SS', 'program');
const select = (ctx, i) => [[0xc0 | chOf(ctx), i]], slotOf = (b, i) => (b ? i : i + P.FACTORY);
async function readSlot(api, i) {
  if (i >= P.FACTORY) return P.programsOf(await readMemory(api))[i - P.FACTORY].bytes;
  for (const b of select(api.ctx, i)) await api.g.client.send(u8(b)); return readProgram(api);
}
/** V1.2 sets the loudness of the individual outputs anew only with a volume controller, not after a program that arrives. */
const whole = (d, ctx) => [P.single(d), ...(P.individual(d) ? [[0xb0 | chOf(ctx), 7, 127]] : [])];

// ------------------------------------------------------------------ program
const COLUMNS = [
  { key: 'level', label: 'Level' }, { key: 'levelV', label: 'Velocity', help: 'The velocity of the notes sets the loudness. Off: every note plays at full loudness' }, { key: 'out', label: 'Output' }, { key: 'dist', label: 'Distortion' }, { key: 'cut', label: 'Front cut' }, { key: 'off', label: 'Note off', help: 'The end of the note stops the sound' },
];
const kitTable = {
  label: 'Both kits', section: 'mix', keepOrder: true, columns: COLUMNS, playTitle: 'Plays the sound on the unit',
  maps: (d) => { const gm = d[P.KIT] & 1; return [{ key: `gm${gm}`, label: 'Both kits', kit: { label: 'Both kits', notes: [...P.SOUNDS.filter((s) => s.kit === 808), ...P.SOUNDS.filter((s) => s.kit === 909)].map((s) => { const note = P.mainNote(d, s.index), more = P.notesFor(d, s.index).filter((n) => n !== note); return { note, label: s.label, title: more.length ? `Also ${more.join(', ')}` : undefined }; }) } }]; },
  param: (map, col, note) => { const s = P.SOUNDS[P.NOTES[Number(map.slice(2))].get(note)]; return s ? P.paramOf(`${s.id}.${col}`) : null; },
  channel: (_m, g) => g.ctx.channel,
};
const groups = (kit) => P.SOUNDS.filter((s) => s.kit === kit).map((s) => s.name), side = P.PARAMS.filter((p) => /\.(out|off|\w+V)$/.test(p.key) || !p.key.includes('.')).map((p) => p.key);
const program = {
  key: 'program', page: 'Program', icon: '▦', label: 'Program', size: P.PROGRAM, init: P.initProgram, params: P.PARAMS, cols: 4, name: () => '', autoLoad: false, fetchOnOpen: false, needs: 'sysex', category: () => 'drums', patchKinds: ['rhythm'],
  sections: [{ key: 'mix', label: 'Both kits' }, { key: 'k808', label: 'TR-808' }, { key: 'k909', label: 'TR-909' }, { key: 'notes', label: 'Notes' }], kit: kitTable,
  layout: [...new Set([...groups(808), ...groups(909)]), 'General MIDI kit', 'Assign banks'].map((group) => ({ group })),
  groupInfo: { 'Assign banks': { note: 'Each bank plays one sound over 12 notes, in semitones. The sound has its own pitch between the sixth and the seventh note.' } },
  note: () => 'Changes are heard at once and are not stored. Leave WRITE on Protect.',
  // a controller where there is one; not for the output, as the unit takes none for a sound on an individual output
  sendParam: (p, _v, d, ctx) => { const c = p.key.endsWith('.out') ? null : P.toCC(p, d); return c ? [[0xb0 | chOf(ctx), ...c]] : p.key.endsWith('.out') ? whole(d, ctx) : [P.single(d)]; },
  sendAll: { label: 'Send to the unit', title: 'Play it. With WRITE on Enable the unit also stores it in the program that is selected (25 to 39)', memory: false, build: (d, ctx) => whole(d, ctx) },
  fetch: readProgram,
  receive: (raw, d, ctx) => { if ((raw[0] & 0xf0) === 0xb0) return (raw[0] & 15) === chOf(ctx) || (kept() && (raw[0] & 15) === kept()[P.SETTINGS] - 1) ? P.control(d, raw[1], raw[2]) : null; const m = P.parse(raw); return m?.kind === 'program' && m.whole ? m.bytes : null; },
  slots: {
    label: 'Programs', banks: [[0, 'User 25-39'], [1, 'Factory 00-24']], count: (b) => (b ? P.FACTORY : P.USER), slotLabel: (b, i) => two(slotOf(b, i)), writable: (b) => b === 0, needs: ['sysex', 'reply'], storeNeeds: 'sysex', recallNeeds: 'pc',
    names: (b) => (b ? P.FACTORY_NAMES : upTo(P.USER).map(() => '')),
    note: 'User programs have numbers only. The unit sends them only from its panel. To store: WRITE on Enable.',
    recall: (b, i, ctx) => select(ctx, slotOf(b, i)), fetch: (api, b, i) => readSlot(api, slotOf(b, i)),
    scanBank: async (api, b) => { if (!b) await readMemory(api); }, scanNote: () => `The unit sends its memory only from its panel. ${DUMP}`,
    storeQuestion: (_b, i) => `Store it into program ${i + P.FACTORY}? This replaces what is there. WRITE must be on Enable; set it back to Protect after that.`,
    store: (_b, i, ctx, d) => { kept()?.set(P.pack(P.usable(d)), i * P.RECORD); return [...select(ctx, i + P.FACTORY), P.single(d)]; },
  },
  toSyx: (d) => P.single(d), fromSyx: (msgs) => { for (const raw of msgs) { const m = P.parse(raw); if (m?.whole) return m.kind === 'program' ? m.bytes : P.programsOf(m.bytes)[0].bytes; } return null; },
  generator: { exclude: side, parts: [{ key: 'k808', label: 'TR-808', sections: ['k808'] }, { key: 'k909', label: 'TR-909', sections: ['k909'] }] },
  toCommon: programToCommon, fromCommon: programFromCommon,
};

// ------------------------------------------------------------------ unit
const settingsOf = (m) => m.slice(P.SETTINGS, P.SETTINGS + P.SETTINGS_SIZE);
const settings = {
  key: 'unit', page: 'Unit', icon: '⚙', label: 'Settings', size: P.SETTINGS_SIZE, init: P.initSettings, params: P.SETTING_PARAMS, cols: 3, name: () => '', notLive: true, autoLoad: false, fetchOnOpen: false, needs: 'sysex',
  layout: [{ group: 'MIDI' }, { group: 'Auto-trigger' }, { group: 'At power on' }],
  note: 'The settings that the unit keeps for all programs. They go to the unit only together with all 15 user programs, as they were read.',
  fetch: async (api) => settingsOf(await readMemory(api)),
  sendAll: { label: 'Store in the unit', memory: true, question: 'This writes the settings and all 15 user programs, as they were read, into the unit. WRITE must be on Enable. Changes made on the unit since then are lost.', build: (d) => { const m = kept(); if (!m) throw new Error('First select Get from device: the unit takes its settings only together with its programs.'); m.set(d, P.SETTINGS); return [P.memory(m)]; } },
  actions: [{ label: 'Read the memory', title: 'Wait until the unit sends all user programs and settings, for Store', needs: ['sysex', 'reply'], run: async (api) => { on(api.g); unit.mem = null; await readMemory(api); api.toast('Programs 25 to 39 and the settings were read.', 'good', 3000); } }],
  fromSyx: (msgs) => { for (const raw of msgs) { const m = P.parse(raw); if (m?.kind === 'memory' && m.whole) return settingsOf(m.bytes); } return null; },
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: '', extra: { family: `${FAMILY}-settings`, settings: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => { const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-settings` && fromBase64(c.extra.settings); if (d?.length === P.SETTINGS_SIZE) { r.mapped.push('all of it'); return { data: d, report: r }; } r.dropped.push('settings of another instrument'); return { data: u8(base ?? P.initSettings()), report: r }; },
};

// ------------------------------------------------------------------ monitor, files
const mine = (raw) => P.parse(raw) !== null, isPart = (m) => m.kind === 'memory' && !m.odd && m.bytes.length > 0 && m.bytes.length % P.RECORD === 0 && m.bytes.length <= P.USER * P.RECORD;
const describe = (raw) => {
  const m = P.parse(raw); if (!m) return null; const n = m.bytes.length / P.RECORD;
  if (m.kind === 'memory') return `Drum Station ${m.whole ? 'all programs and settings' : isPart(m) ? `programs 25 to ${24 + n}` : 'damaged memory'}`;
  return `Drum Station program${m.whole ? '' : ', damaged'}`;
};
const libraryItems = (msgs) => msgs.flatMap((raw, k) => {
  const m = P.parse(raw); if (!m || !(m.whole || isPart(m))) return [];
  if (m.kind === 'program') return [{ key: `m${k}`, label: 'Program', name: '', object: 'program', data: m.bytes, msgs: [u8(raw)] }];
  const list = P.programsOf(m.bytes);
  return [{ key: `m${k}`, label: m.whole ? 'All programs and settings' : `Programs 25 to ${24 + list.length}`, name: '', object: null, msgs: [u8(raw)] }, ...list.map((p) => ({ key: `m${k}s${p.slot}`, label: `Program ${p.slot}`, name: '', object: 'program', data: p.bytes, msgs: [] })), ...(m.whole ? [{ key: `m${k}u`, label: 'Settings', name: '', object: 'unit', data: settingsOf(m.bytes), msgs: [] }] : [])];
});

export default {
  simulate,
  coverage: 'Edits every setting of a program and the settings of the unit, reads all of them when the unit sends them from its panel, and stores the 15 user programs. Changes are heard at once.',
  credits: { text: 'How the processor of this unit works was looked up in the MAME project. No code was copied. Thanks to its authors.', link: 'MAME', href: 'https://www.mamedev.org/' },
  sysex: { manufacturer: [0, 0x20, 0x29] }, deviceId: false, identity: false, minGap: 1, defaultChannel: 9,
  // it may still write a program to its memory when the next program change arrives, and then loads the new one
  gapAfter: (b) => { if ((b[0] & 0xf0) === 0xc0) return 300; const m = P.parse(b); return !m ? 0 : m.kind === 'memory' ? 400 : 20; },
  unitSetup: [
    { name: 'WRITE', value: 'Protect', where: 'The switch on the front', need: 'editing. On Enable the unit stores each program it gets.' },
    { name: 'WRITE, to store', value: 'Enable', where: 'The same switch', when: 'Before Store', need: 'storing programs and settings.', more: 'Set it back to Protect after that.' },
    { name: 'MIDI RX CH', value: 'The channel selected here', where: 'MODE to MIDI RX CH', need: 'program changes, notes and controllers.' },
    { name: 'SAVE', value: 'SA', where: 'MODE to SAVE, then -', when: 'To read', need: 'reading. Then press +. The unit answers no request.', more: 'SA sends all user programs and the settings, SS the program that plays.' },
  ],
  midiNotes: [
    'The knobs of the unit send, and it takes: CC 20 to 75 for the TR-808 and 76 to 119 for the TR-909. The Level knobs send nothing.',
    'It also takes CC 7 volume for all sounds, and program change 0 to 39.',
    'Notes 24 to 34 and 36 to 51 play the two kits, 56, 62 to 64, 70 and 75 the other TR-808 sounds, 12 to 23 and 84 to 119 the assign banks.',
    'MIDI clock comes out as DIN sync.',
  ],
  recognise: mine, isOwn: mine, isRequest: () => false, describe, libraryItems,
  panelDump: { text: DUMP, quiet: 3000, expect: 1 },
  skipOnSend: (raw) => {
    if (raw[0] !== 0xf0) return null; const m = P.parse(raw); if (!m || m.whole || isPart(m)) return null;
    return m.bytes.length > (m.kind === 'program' ? P.PROGRAM : P.MEMORY) ? 'message of a wrong length (the unit writes past the end of it, or stops)' : 'damaged message';
  },
  sendQuestion: (msgs) => { const n = Math.max(0, ...msgs.map((raw) => { const m = P.parse(raw); return m?.kind === 'memory' ? (m.whole ? 999 : P.programsOf(m.bytes).length) : 0; })); return n ? { title: 'Replace programs', text: `This replaces ${n === 999 ? 'all user programs and the settings' : n > 1 ? `programs 25 to ${24 + n}` : 'program 25'} in the unit. WRITE must be on Enable.`, ok: 'Replace' } : null; },
  restore: async (g) => { on(g); },
  objects: [program, settings],
};
export const _test = { unit, on, kept, readSlot };
