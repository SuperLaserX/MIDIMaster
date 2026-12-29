// Novation Super Bass Station (1997, program V1.9): 50 factory and 150 user programs of 54 bytes, no names. The unit answers nothing: it sends programs and
// its memory only when SAVE is pressed on the panel. With WRITE on Enable it takes the memory, from its start for as many bytes as arrive: program n goes
// with the ones before it. Checked by running the unit's program (tools/bassstation/check-super.mjs). docs/devices/novation-superbassstation.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import * as P from './novation-superbassstation-data.js';
import { simulate } from './novation-superbassstation-sim.js';
import { FAMILY, programToCommon, programFromCommon } from './novation-superbassstation-translate.js';

const { G, two, upTo } = P, u8 = (b) => Uint8Array.from(b), chOf = (ctx) => (ctx?.channel ?? 0) & 15, KEEP = 600000;
const save = (type) => `press MODE until SAVE is on, press - until the display shows ${type}, then press +`, DUMP = `On the unit, ${save('AS')}.`;

// ------------------------------------------------------------------ what the unit sent: kept 10 minutes, changed with every store
const unit = { tr: null, mem: null, at: 0 };
const kept = () => (unit.mem && Date.now() - unit.at < KEEP ? unit.mem : null);
/** Another MIDI port: what was read belongs to the unit before. */
function on(g) { const tr = g?.transport; if (tr && tr !== unit.tr) Object.assign(unit, { tr, mem: null, at: 0 }); }
function take(raw) { const m = P.parse(raw); if (m?.kind !== 'memory' || !m.whole) return null; unit.mem = m.bytes; unit.at = Date.now(); return m.bytes; }
/** Waits until SAVE is pressed on the unit; `pick` gives the result of a message, or null to go on waiting. */
function listen(api, type, pick, timeout = 60000) {
  on(api.g); const tr = api.g?.transport; if (!tr?.on) throw new Error('No MIDI input is open to receive from the unit.');
  api.toast?.(`On the unit, ${save(type)}.`, 'info', 12000);
  return new Promise((resolve, reject) => {
    let off = null; const end = (f, x) => { clearTimeout(timer); off?.(); f(x); }, timer = setTimeout(() => end(reject, new Error(`Nothing arrived. On the unit, ${save(type)}, and check the cable from its MIDI OUT.`)), timeout);
    off = tr.on('sysex', (raw) => { const m = P.parse(raw); if (!m) return; take(raw); const x = pick(m); if (x) end(resolve, x); else if (m.kind === 'rack' || m.kind === 'keyboard') end(reject, new Error(`That was the form for another Bass Station (${m.kind === 'rack' ? 'Sr' : 'Sb'}). Press - until the display shows ${type}.`)); });
    if (tr.sim?.dump && typeof tr._reply === 'function') tr.sim.dump(type === 'AS').forEach((x) => tr._reply(x, 200)); // demo mode: as if the button was pressed
  });
}
const readMemory = async (api) => { on(api.g); return kept() ?? listen(api, 'AS', (m) => (m.kind === 'memory' && m.whole ? m.bytes : null), 90000); };
const readProgram = (api) => listen(api, 'SS', (m) => (m.kind === 'program' && m.whole ? m.bytes : null));
const ofMemory = (m, i) => m.slice((i - P.FIRST) * P.PROGRAM, (i - P.FIRST + 1) * P.PROGRAM);
const select = (ctx, i) => [[0xb0 | chOf(ctx), 32, i < 100 ? 0 : 1], [0xc0 | chOf(ctx), i % 100]];
async function readSlot(api, i) {
  if (i >= P.FIRST) return ofMemory(await readMemory(api), i);
  for (const b of select(api.ctx, i)) await api.g.client.send(u8(b)); return readProgram(api);
}
/** Programs 50 to i in one message, with `d` as program i. */
function upToSlot(i, d) {
  const m = kept(); if (!m && i > P.FIRST) throw new Error(`First read the memory (Unit page): the unit takes programs only from 50 on, so 50 to ${i - 1} are sent again.`);
  const n = (i - P.FIRST + 1) * P.PROGRAM, o = new Uint8Array(n); if (m) o.set(m.subarray(0, n)); o.set(P.usable(d), n - P.PROGRAM); if (m) m.set(o.subarray(n - P.PROGRAM), n - P.PROGRAM); return [P.memory(o)];
}

// ------------------------------------------------------------------ program
const env = (n) => ({ envelope: { keys: Object.fromEntries(['attack', 'decay', 'sustain', 'release'].map((k) => [k, `${k}${n}`])) } });
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: P.PROGRAM, init: P.initProgram, params: P.PARAMS, cols: 4, name: () => '', autoLoad: false, fetchOnOpen: false, needs: 'sysex',
  layout: Object.values(G).map((group) => ({ group })),
  groupInfo: { [G.env1]: env(1), [G.env2]: { ...env(2), note: 'Moves the filter, and what is set to Envelope 2.' }, [G.mod1]: { envelope: false }, [G.mod2]: { envelope: false }, [G.lfo1]: { note: 'Moves the pitch.' }, [G.lfo2]: { note: 'Moves the filter and the pulse width.' } },
  note: () => 'Changes are heard at once and are not stored; some end a held note. Leave WRITE on Protect.',
  // a controller where there is one: a whole program ends the note that is held
  sendParam: (p, _v, d, ctx) => { const c = P.toCC(p, d); return [c ? [0xb0 | chOf(ctx), ...c] : P.single(d)]; },
  sendAll: { label: 'Send to the unit', title: 'Play it. With WRITE on Enable the unit also stores it in the program that is selected (50 to 199)', memory: false, build: (d) => [P.single(d)] },
  fetch: readProgram,
  receive: (raw, d, ctx) => { if ((raw[0] & 0xf0) === 0xb0) return (raw[0] & 15) === chOf(ctx) || (kept() && (raw[0] & 15) === kept()[P.SETTINGS + 4] - 1) ? P.control(d, raw[1], raw[2]) : null; const m = P.parse(raw); return m?.kind === 'program' && m.whole ? m.bytes : null; },
  slots: {
    label: 'Programs', banks: [[0, 'User 50-199'], [1, 'Factory 0-49']], count: (b) => (b ? P.FIRST : P.USER), slotLabel: (b, i) => (b ? two(i) : String(i + P.FIRST)), writable: (b) => b === 0, needs: ['sysex', 'reply'], storeNeeds: 'sysex', recallNeeds: 'pc',
    names: (b) => { const m = b ? null : kept(); return upTo(b ? P.FIRST : P.USER).map((i) => (m ? P.CATEGORIES[m[i * P.PROGRAM] - 1] ?? '' : '')); },
    note: () => `Programs have numbers only; after a read the list shows the category. The unit sends them only from its panel. To store: WRITE on Enable. The unit takes programs only from 50 on, so the ones before are sent again.${kept() ? '' : ' First read the memory.'}`,
    recall: (b, i, ctx) => select(ctx, b ? i : i + P.FIRST), fetch: (api, b, i) => readSlot(api, b ? i : i + P.FIRST),
    scanBank: async (api, b) => { if (!b) await readMemory(api); }, scanNote: () => `The unit sends its memory only from its panel. ${DUMP}`,
    storeQuestion: (_b, i) => `Store it into program ${i + P.FIRST}? ${i ? `Programs 50 to ${i + P.FIRST - 1} are sent again as they were read: changes made on the unit since then are lost. ` : 'This replaces what is there. '}WRITE must be on Enable; set it back to Protect after that.`,
    store: (_b, i, _ctx, d) => upToSlot(i + P.FIRST, d),
  },
  toSyx: (d) => P.single(d), fromSyx: (msgs) => { for (const raw of msgs) { const m = P.parse(raw), d = P.programOf(m) ?? (m?.kind === 'memory' && m.whole ? P.programsOf(m.bytes)[0].bytes : null); if (d) return u8(d); } return null; },
  generator: { exclude: ['levelSets', 'category', 'clock1', 'clock2', 'arpSync', 'external'], parts: [{ key: 'osc', label: 'Oscillators', groups: [G.osc, G.mod1, G.mod2, G.mixer] }, { key: 'filter', label: 'Filter', groups: [G.filter, G.env2] }, { key: 'env', label: 'Loudness', groups: [G.env1] }, { key: 'lfo', label: 'LFOs', groups: [G.lfo1, G.lfo2] }, { key: 'fx', label: 'Effects', groups: [G.chorus, G.drive, G.pan] }, { key: 'arp', label: 'Arpeggiator', groups: [G.arp] }, { key: 'play', label: 'Playing', groups: [G.play, G.wheel, G.touch, G.breath] }] },
  toCommon: programToCommon, fromCommon: programFromCommon,
};

// ------------------------------------------------------------------ unit
const settingsOf = (m) => m.slice(P.SETTINGS, P.SETTINGS + P.SETTINGS_SIZE);
const settings = {
  key: 'unit', page: 'Unit', icon: '⚙', label: 'Settings', size: P.SETTINGS_SIZE, init: P.initSettings, params: P.SETTING_PARAMS, cols: 3, name: () => '', notLive: true, autoLoad: false, fetchOnOpen: false, needs: 'sysex',
  layout: [{ group: 'MIDI' }, { group: 'CV and gate' }, { group: 'Trigger' }],
  note: 'The settings that the unit keeps for all programs. They go to the unit only together with all 150 user programs, as they were read. Tuning is set on the unit and is lost at power off.',
  fetch: async (api) => settingsOf(await readMemory(api)),
  sendAll: { label: 'Store in the unit', memory: true, question: 'This writes the settings and all 150 user programs, as they were read, into the unit. WRITE must be on Enable. Changes made on the unit since then are lost.', build: (d) => { const m = kept(); if (!m) throw new Error('First select Get from device: the unit takes its settings only together with its programs.'); m.set(d, P.SETTINGS); return [P.memory(m)]; } },
  actions: [
    { label: 'Read the memory', title: 'Wait until the unit sends all user programs and settings, for Store', needs: ['sysex', 'reply'], run: async (api) => { on(api.g); unit.mem = null; await readMemory(api); api.toast('Programs 50 to 199 and the settings were read.', 'good', 3000); } },
    { label: 'Stop the arpeggio', title: 'CC 64 off: ends a latched arpeggio', needs: 'cc', run: (api) => api.send([[0xb0 | chOf(api.ctx), 64, 0]]) },
  ],
  fromSyx: (msgs) => { for (const raw of msgs) { const m = P.parse(raw); if (m?.kind === 'memory' && m.whole) return settingsOf(m.bytes); } return null; },
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: '', extra: { family: `${FAMILY}-settings`, settings: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => { const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-settings` && fromBase64(c.extra.settings); if (d?.length === P.SETTINGS_SIZE) { r.mapped.push('all of it'); return { data: d, report: r }; } r.dropped.push('settings of another instrument'); return { data: u8(base ?? P.initSettings()), report: r }; },
};

// ------------------------------------------------------------------ monitor, files
const mine = (raw) => { const m = P.parse(raw); return m?.kind === 'program' || m?.kind === 'memory'; };
const WORD = { program: 'program', rack: 'program in the form of the Bass Station Rack', keyboard: 'program in the form of the Bass Station keyboard' };
const describe = (raw) => {
  const m = P.parse(raw); if (!m) return null; const n = m.bytes.length;
  if (m.kind === 'memory') return `Super Bass Station ${m.whole ? 'all programs and settings' : !n || n % P.PROGRAM ? 'damaged memory' : `programs 50 to ${49 + n / P.PROGRAM}`}`;
  return `Super Bass Station ${WORD[m.kind]}${m.whole ? '' : ', damaged'}`;
};
const libraryItems = (msgs) => msgs.flatMap((raw, k) => {
  const m = P.parse(raw); if (!m || m.odd) return [];
  if (m.kind !== 'memory') { const data = P.programOf(m); return data ? [{ key: `m${k}`, label: m.kind === 'program' ? 'Program' : `Program of the ${m.kind === 'rack' ? 'Rack' : 'keyboard'}`, name: '', object: 'program', data, msgs: m.kind === 'program' ? [u8(raw)] : [] }] : []; }
  const list = P.programsOf(m.bytes); if (!list.length) return [];
  return [{ key: `m${k}`, label: m.whole ? 'All programs and settings' : `Programs 50 to ${49 + list.length}`, name: '', object: null, msgs: [u8(raw)] }, ...list.map((p) => ({ key: `m${k}s${p.slot}`, label: `Program ${p.slot}`, name: '', object: 'program', data: p.bytes, msgs: [] })), ...(m.whole ? [{ key: `m${k}u`, label: 'Settings', name: '', object: 'unit', data: settingsOf(m.bytes), msgs: [] }] : [])];
});

export default {
  simulate,
  coverage: 'Edits every setting of a program and the settings of the unit, reads all of them when the unit sends them from its panel, and stores the 150 user programs. Changes are heard at once. Tuning does not go over MIDI.',
  credits: { text: 'How the processor of this unit works was looked up in the MAME project. No code was copied. Thanks to its authors.', link: 'MAME', href: 'https://www.mamedev.org/' },
  sysex: { manufacturer: [0, 0x20, 0x29] }, deviceId: false, identity: false, minGap: 1,
  // it works out a program after it took it, and loads the selected one again after a memory
  gapAfter: (b) => { const m = P.parse(b); return !m ? 0 : m.kind === 'memory' ? 400 : 20; },
  unitSetup: [
    { name: 'WRITE', value: 'Protect', where: 'The switch on the front', need: 'editing. On Enable the unit stores what it gets and takes no program changes.' },
    { name: 'WRITE, to store', value: 'Enable', where: 'The same switch', when: 'Before Store', need: 'storing programs and settings.', more: 'Set it back to Protect after that.' },
    { name: 'MIDI RX CH', value: 'The channel selected here', where: 'MODE to MIDI RX CH', need: 'program changes, notes and controllers.' },
    { name: 'SAVE', value: 'AS', where: 'MODE to SAVE, then -', when: 'To read', need: 'reading. Then press +. The unit answers no request.', more: 'AS sends all user programs and the settings, SS the program that plays.' },
  ],
  midiNotes: [
    'The knobs of the unit send, and it takes: CC 16 and 17 LFO 1 speed and delay, 18 and 19 LFO 2, 20 to 27 oscillators, 28 to 31 and 33 mixer, 34 keyboard tracking, 35 filter LFO, 105 frequency, 106 resonance, 107 filter envelope, 108 to 112 and 114 to 118 envelopes.',
    'It also takes CC 5 portamento, 10 pan position, 92 pan depth (99 is the most), 91 distortion, 93 and 94 chorus, 64 arpeggiator latch, 1 modulation wheel, 2 breath, 7 volume, aftertouch and pitch bend.',
    'Programs: CC 32 with 0 or 1 selects 0 to 99 or 100 to 199, then program change 0 to 99. Not with WRITE on Enable.',
    'Notes 12 to 120. Notes on the CV and gate channel go to the CV and gate outputs only.',
  ],
  recognise: (raw) => mine(raw), isOwn: (raw) => mine(raw), isRequest: () => false, describe, libraryItems,
  panelDump: { text: DUMP, quiet: 3000, expect: 1 },
  skipOnSend: (raw) => {
    if (raw[0] !== 0xf0) return null; const m = P.parse(raw); if (!m) return null; const n = m.bytes.length;
    if (m.kind === 'rack' || m.kind === 'keyboard') return 'program in the form of another Bass Station (the unit takes it over wrongly: open it on the Program page, which converts it)';
    if (m.odd || !n) return 'damaged message';
    if (m.whole || (m.kind === 'memory' && n % P.PROGRAM === 0 && n <= P.USER * P.PROGRAM)) return null;
    return n > (m.kind === 'program' ? P.PROGRAM : P.MEMORY) ? 'message of a wrong length (the unit writes past the end of it)' : 'damaged message';
  },
  sendQuestion: (msgs) => { const n = Math.max(0, ...msgs.map((raw) => { const m = P.parse(raw); return m?.kind === 'memory' ? (m.whole ? 999 : P.programsOf(m.bytes).length) : 0; })); return n ? { title: 'Replace programs', text: `This replaces ${n === 999 ? 'all user programs and the settings' : n > 1 ? `programs 50 to ${49 + n}` : 'program 50'} in the unit. WRITE must be on Enable.`, ok: 'Replace' } : null; },
  restore: async (g) => { on(g); },
  objects: [program, settings],
};
export const _test = { unit, on, take, kept, listen, readMemory, readProgram, readSlot };
