// Novation Bass Station Rack (1995, program V1.5): 40 factory and 60 user programs of 34 bytes, no names. The unit has no request, but with Poly Mode on it
// sends back what it takes: an empty program message gives the program that plays, an empty memory message everything (WRITE on Enable). A store writes
// the memory from its start, so program n goes with the ones before it. Checked by running the unit's program (tools/bassstation/check.mjs).
// Messages, bytes, limits: docs/devices/novation-bassstationrack.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import * as P from './novation-bassstationrack-data.js';
import { simulate } from './novation-bassstationrack-sim.js';
import { FAMILY, programToCommon, programFromCommon } from './novation-bassstationrack-translate.js';

const { G, two, upTo } = P, u8 = (b) => Uint8Array.from(b), chOf = (ctx) => (ctx?.channel ?? 0) & 15, KEEP = 600000, FRESH = 60000;
const PANEL = 'press MODE until SAVE is on, press the button 3 (the display shows Ar), then press +', SWITCHES = 'Set Poly Mode to On (UTILITY, button 0)';

// ------------------------------------------------------------------ what was read: the memory for 10 minutes, the position of WRITE for one
const unit = { tr: null, mem: null, at: 0, write: null, seen: 0 };
const kept = () => (unit.mem && Date.now() - unit.at < KEEP ? unit.mem : null);
/** Another MIDI port: what was read belongs to the unit before. */
function on(g) { const tr = g?.transport; if (tr && tr !== unit.tr) Object.assign(unit, { tr, mem: null, at: 0, write: null, seen: 0 }); }
function take(raw) { const m = P.parse(raw); if (m?.kind !== 'memory' || !m.whole) return null; unit.mem = m.bytes; unit.at = Date.now(); return m.bytes; }
const sawWrite = (v) => { unit.write = v; unit.seen = Date.now(); };
const first = (r) => { const m = r?.messages?.[0]; return m ? u8(m.raw ?? m) : null; };
const isMemory = (raw) => { const m = P.parse(raw); return m?.kind === 'memory' && m.whole; }, isProgram = (raw) => { const m = P.parse(raw); return m?.kind === 'program' && m.whole; };
/** Everything, over MIDI: the unit answers only with WRITE on Enable and Poly Mode on. Null when it does not. */
async function askMemory(api) {
  on(api.g); let raw = null;
  try { raw = first(await api.g.client.request(P.ASK_MEMORY, { collect: (_m, b) => isMemory(b), complete: (l) => l.length > 0, timeout: 1900 })); } catch { /* WRITE on Protect, or Poly Mode off */ }
  sawWrite(!!raw); return raw ? take(raw) : null;
}
/** Everything, from the panel when it does not come by itself. */
async function readMemory(api) {
  const m = await askMemory(api); if (m) return m;
  const tr = api.g?.transport; if (!tr?.on) throw new Error('No MIDI input is open to receive the memory.');
  api.toast?.(`Set WRITE to Enable with Poly Mode on and read again, or on the unit ${PANEL}.`, 'info', 12000);
  return new Promise((resolve, reject) => {
    let off = null; const timer = setTimeout(() => { off?.(); reject(new Error(`Nothing arrived. On the unit ${PANEL}, and check the cable from its MIDI OUT.`)); }, 60000);
    off = tr.on('sysex', (raw) => { const x = take(raw); if (x) { clearTimeout(timer); off(); resolve(x); } });
    if (tr.sim?.dump && typeof tr._reply === 'function') tr.sim.dump().forEach((x) => tr._reply(x, 200)); // demo mode: as if the button was pressed
  });
}
/** With WRITE on Enable an empty program message would store the sound that plays, so its position is looked at first. */
async function protectedNow(api) { on(api.g); if (unit.write === null || Date.now() - unit.seen > FRESH) await askMemory(api); return !unit.write; }
async function askProgram(api) {
  let raw = null; try { raw = first(await api.g.client.request(P.ASK_PROGRAM, { collect: (_m, b) => isProgram(b), complete: (l) => l.length > 0, timeout: 700 })); } catch { /* said below */ }
  if (!raw) throw new Error(`The Bass Station Rack does not answer. ${SWITCHES}, check its receive channel and the cable from its MIDI OUT.`);
  return P.parse(raw).bytes;
}
const ofMemory = (m, i) => m.slice((i - P.FIRST) * P.PROGRAM, (i - P.FIRST + 1) * P.PROGRAM);
async function readProgram(api) {
  if (await protectedNow(api)) return askProgram(api);
  const m = kept(), at = m?.[P.CURRENT] ?? 0; if (m && at >= P.FIRST && at < P.COUNT) return ofMemory(m, at); // (it went back to this program when it sent its memory)
  throw new Error('WRITE is on Enable: set it to Protect, then select Get from device again.');
}
async function readSlot(api, i) {
  if (await protectedNow(api)) { await api.g.client.send(u8([0xc0 | chOf(api.ctx), i])); return askProgram(api); }
  if (i < P.FIRST) throw new Error('With WRITE on Enable the unit takes no program changes. Set it to Protect to read a factory program.');
  return ofMemory(kept() ?? await readMemory(api), i);
}
/** Programs 40 to i in one message, with `d` as program i. */
function upToSlot(i, d) {
  const m = kept(); if (!m && i > P.FIRST) throw new Error(`First read the memory (Unit page): the unit takes programs only from 40 on, so 40 to ${i - 1} are sent again.`);
  const n = (i - P.FIRST + 1) * P.PROGRAM, o = new Uint8Array(n); if (m) o.set(m.subarray(0, n)); o.set(P.usable(d), n - P.PROGRAM); if (m) m.set(o.subarray(n - P.PROGRAM), n - P.PROGRAM); return [P.memory(o)];
}

// ------------------------------------------------------------------ program
const env = (n) => ({ envelope: { keys: Object.fromEntries(['attack', 'decay', 'sustain', 'release'].map((k) => [k, `${k}${n}`])) } });
// not as controllers: with Poly Mode on the unit adds 1 to some of them, and makes 0 of 127 (a fault of its program)
const change = (d) => [P.single(d)];
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: P.PROGRAM, init: P.initProgram, params: P.PARAMS, cols: 4, name: () => '', get notLive() { return unit.write === true; }, autoLoad: true, needs: ['sysex', 'reply'],
  layout: Object.values(G).map((group) => ({ group })),
  groupInfo: { [G.env1]: env(1), [G.env2]: { ...env(2), note: 'Moves the filter, and what is set to Envelope 2.' }, [G.mod1]: { envelope: false }, [G.mod2]: { envelope: false } },
  note: (_ctx, g) => { on(g); return unit.write ? 'WRITE was on Enable at the last read, so changes stay here: the unit would store each one. Set it to Protect and select Get from device.' : 'Changes are heard at once and are not stored. Leave WRITE on Protect: on Enable the unit stores each change.'; },
  sendParam: (_p, _v, d) => (unit.write ? [] : change(d)),
  sendAll: { label: 'Send to the unit', title: 'Play it. With WRITE on Enable the unit also stores it in the program that is selected', memory: false, build: (d) => [P.single(d)] },
  fetch: readProgram,
  receive: (raw, d, ctx) => { if ((raw[0] & 0xf0) === 0xb0) return (raw[0] & 15) === chOf(ctx) || (kept() && (raw[0] & 15) === kept()[P.SETTINGS + 3] - 1) ? P.control(d, raw[1], raw[2]) : null; const m = P.parse(raw); return m?.kind === 'program' || m?.kind === 'keyboard' ? P.programsOf(m)[0]?.bytes ?? null : null; },
  slots: {
    label: 'Programs', banks: [[0, 'User 40-99'], [1, 'Factory 0-39']], count: (b) => (b ? P.FIRST : P.USER), slotLabel: (b, i) => two(b ? i : i + P.FIRST), names: (b) => (b ? P.FACTORY : upTo(P.USER).map(() => '')), writable: (b) => b === 0, needs: ['sysex', 'reply'], storeNeeds: 'sysex', recallNeeds: 'pc',
    note: () => `User programs have numbers only. To store: WRITE on Enable, Poly Mode on. The unit takes them only from 40 on, so the ones before are sent again.${kept() ? '' : ' First read the memory.'}`,
    recall: (b, i, ctx) => [[0xc0 | chOf(ctx), b ? i : i + P.FIRST]], fetch: (api, b, i) => readSlot(api, b ? i : i + P.FIRST),
    storeQuestion: (_b, i) => `Store it into program ${i + P.FIRST}? ${i ? `Programs 40 to ${i + P.FIRST - 1} are sent again as they were read: changes made on the unit since then are lost. ` : 'This replaces what is there. '}WRITE must be on Enable; set it back to Protect after that.`,
    store: (_b, i, _ctx, d) => upToSlot(i + P.FIRST, d),
    stored: async (api, _b, i, d) => { const m = await askMemory(api); if (!m) throw new Error('not read'); const want = P.usable(d); return ofMemory(m, i + P.FIRST).every((v, k) => v === want[k]); },
  },
  toSyx: (d) => P.single(d), fromSyx: (msgs) => { for (const raw of msgs) { const p = P.programsOf(P.parse(raw))[0]; if (p) return u8(p.bytes); } return null; },
  generator: { exclude: ['source'], parts: [{ key: 'osc', label: 'Oscillators', groups: [G.osc, G.mod1, G.mod2] }, { key: 'filter', label: 'Filter', groups: [G.filter, G.env2] }, { key: 'env', label: 'Loudness', groups: [G.env1] }, { key: 'lfo', label: 'LFO', groups: [G.lfo] }, { key: 'play', label: 'Playing', groups: [G.play, G.wheel, G.touch, G.breath] }] },
  toCommon: programToCommon, fromCommon: programFromCommon,
};

// ------------------------------------------------------------------ unit
const settingsOf = (m) => m.slice(P.SETTINGS, P.SETTINGS + P.SETTINGS_SIZE);
const settings = {
  key: 'unit', page: 'Unit', icon: '⚙', label: 'Settings', size: P.SETTINGS_SIZE, init: P.initSettings, params: P.SETTING_PARAMS, cols: 3, name: () => '', notLive: true, autoLoad: false, fetchOnOpen: false, needs: ['sysex', 'reply'],
  layout: [{ group: 'MIDI' }, { group: 'CV and gate' }],
  note: 'The settings of the UTILITY pages. They go to the unit only together with all 60 user programs, as they were read. Tuning is set on the unit and is not kept.',
  fetch: async (api) => settingsOf(await readMemory(api)),
  sendAll: { label: 'Store in the unit', memory: true, question: 'This writes the settings and all 60 user programs, as they were read, into the unit. WRITE must be on Enable. Changes made on the unit since then are lost.', build: (d) => { const m = kept(); if (!m) throw new Error('First select Get from device: the unit takes its settings only together with its programs.'); m.set(d, P.SETTINGS); return [P.memory(m)]; } },
  actions: [
    { label: 'Read the memory', title: 'Read all user programs and settings, for Store', needs: ['sysex', 'reply'], run: async (api) => { await readMemory(api); api.toast('Programs 40 to 99 and the settings were read.', 'good', 3000); } },
    { label: 'All notes off', title: 'CC 123', needs: 'cc', run: (api) => api.send([[0xb0 | chOf(api.ctx), 123, 0]]) },
  ],
  fromSyx: (msgs) => { for (const raw of msgs) { const m = P.parse(raw); if (m?.kind === 'memory' && m.whole) return settingsOf(m.bytes); } return null; },
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: '', extra: { family: `${FAMILY}-settings`, settings: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => { const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-settings` && fromBase64(c.extra.settings); if (d?.length === P.SETTINGS_SIZE) { r.mapped.push('all of it'); return { data: d, report: r }; } r.dropped.push('settings of another instrument'); return { data: u8(base ?? P.initSettings()), report: r }; },
};

// ------------------------------------------------------------------ monitor, files
const describe = (raw) => {
  const m = P.parse(raw); if (!m) return null; const n = m.bytes.length;
  if (!n) return `Bass Station Rack request ${m.kind === 'program' ? 'the program that plays' : 'all programs and settings'}`;
  if (m.kind === 'memory') return `Bass Station Rack ${m.whole ? 'all programs and settings' : n % P.PROGRAM ? 'damaged memory' : `programs 40 to ${39 + n / P.PROGRAM}`}`;
  return `Bass Station ${{ program: 'Rack program', keyboard: 'keyboard program', 'keyboard bank': 'keyboard, 7 programs' }[m.kind]}${m.whole ? '' : ', damaged'}`;
};
const libraryItems = (msgs) => msgs.flatMap((raw, k) => {
  const m = P.parse(raw), list = P.programsOf(m); if (!list.length) return [];
  if (list[0].slot === null) return [{ key: `m${k}`, label: m.kind === 'keyboard' ? 'Program of the keyboard' : 'Program', name: '', object: 'program', data: list[0].bytes, msgs: [u8(raw)] }];
  return [{ key: `m${k}`, label: m.whole && m.kind === 'memory' ? 'All programs and settings' : `Programs 40 to ${39 + list.length}`, name: '', object: null, msgs: [u8(raw)] }, ...list.map((p) => ({ key: `m${k}s${p.slot}`, label: `Program ${p.slot}`, name: '', object: 'program', data: p.bytes, msgs: [] })), ...(m.kind === 'memory' && m.whole ? [{ key: `m${k}u`, label: 'Settings', name: '', object: 'unit', data: settingsOf(m.bytes), msgs: [] }] : [])];
});

export default {
  simulate,
  coverage: 'Edits every setting of a program, reads all 100 programs, stores the 60 user programs and the settings of the unit. Changes are heard at once. Tuning and volume do not go over MIDI.',
  credits: { text: 'How the processor of this unit works was looked up in the MAME project. No code was copied. Thanks to its authors.', link: 'MAME', href: 'https://www.mamedev.org/' },
  sysex: { manufacturer: [0, 0x20, 0x29] }, deviceId: false, identity: false, minGap: 1,
  // with Poly Mode on it sends back what it takes, and cannot hold more than 32 bytes meanwhile
  gapAfter: (b) => { const m = P.parse(b); return !m ? 0 : m.kind === 'program' || m.kind === 'keyboard' ? (m.bytes.length ? 40 : 0) : m.bytes.length ? 1700 : 0; },
  unitSetup: [
    { name: 'POLY MODE', value: 'On', where: 'MODE to UTILITY, button 0', need: 'reading. The unit has no request, but in this mode it sends back what it takes.', more: 'The mode is for chains of units: this one plays a note and passes other notes on.' },
    { name: 'WRITE', value: 'Protect', where: 'The switch on the front', need: 'editing. On Enable the unit stores each change and takes no program changes.' },
    { name: 'WRITE, to store', value: 'Enable', where: 'The same switch', when: 'Before Store and a full dump', need: 'storing, and reading the whole memory in one go.', more: `Set it back to Protect after that. The memory also comes from the panel: ${PANEL}.` },
    { name: 'MIDI RX CH', value: 'The channel selected here', where: 'MODE to MIDI RX CH', need: 'program changes, notes and controllers.' },
  ],
  midiNotes: [
    'CC 105 frequency, 106 resonance, 107 modulation depth, 108 to 112 envelope 1, 114 to 118 envelope 2 (attack, decay, sustain, release, velocity). The knobs of the unit send the same. With Poly Mode on, value 127 can arrive as 0: use 126.',
    'CC 1 modulation wheel, CC 2 breath, CC 7 volume, CC 123 notes off, aftertouch and pitch bend.',
    'Program changes 0 to 99 select a program, not with WRITE on Enable.',
    'Notes on the CV and gate channel go to the CV and gate outputs only.',
    'After it sends its memory, the unit goes to the program that was selected when its settings were last kept.',
  ],
  recognise: (raw) => P.parse(raw) !== null, isOwn: (raw) => P.parse(raw) !== null, isRequest: (raw) => P.parse(raw)?.bytes.length === 0, describe, libraryItems,
  skipOnSend: (raw) => {
    if (raw[0] !== 0xf0) return null; const m = P.parse(raw); if (!m) return null; const n = m.bytes.length;
    if (m.odd) return 'damaged message';
    if (m.kind === 'program' || m.kind === 'memory') { if (!n && raw[6] === (m.kind === 'program' ? 0x22 : 0x11)) return null; if (m.whole) return null; if (m.kind === 'memory' && n && n % P.PROGRAM === 0 && n <= P.USER * P.PROGRAM) return null; return n > P.PROGRAM ? 'message of a wrong length (the unit writes past the end of it, over its tuning values)' : 'damaged message'; }
    return m.whole ? null : 'damaged message of the Bass Station keyboard';
  },
  sendQuestion: (msgs) => { const n = Math.max(0, ...msgs.map((raw) => { const m = P.parse(raw); return m && (m.kind === 'memory' || m.kind === 'keyboard bank') && m.bytes.length ? (m.kind === 'memory' && m.whole ? 99 : P.programsOf(m).length) : 0; })); return n ? { title: 'Replace programs', text: `This replaces ${n === 99 ? 'all user programs and the settings' : n > 1 ? `programs 40 to ${39 + n}` : 'program 40'} in the unit. WRITE must be on Enable.`, ok: 'Replace' } : null; },
  restore: async (g) => { on(g); },
  objects: [program, settings],
  requests: [{ label: 'Program that plays (WRITE on Protect)', bytes: () => P.ASK_PROGRAM }, { label: 'All programs and settings (WRITE on Enable)', bytes: () => P.ASK_MEMORY }],
  fullDump: [{ label: 'All user programs and settings (WRITE on Enable)', bytes: () => P.ASK_MEMORY, entry: 'User programs and settings', expect: 1, accept: isMemory, timeout: 3500, seconds: 1.4 }],
};
export const _test = { unit, on, take, askMemory, readMemory, readProgram, readSlot };
