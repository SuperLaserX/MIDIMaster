// Technics SX-KN5000 (1997): arranger keyboard, 64 voices, 16 parts, 80 panel memories in 10 banks. How it was found, and what
// the unit's own program does with each message: docs/devices/technics-kn5000.md; tests/technics-kn5000*.test.js.
//   23 settings of the current panel go one by one, both ways. All others go only with a whole memory: the performance (the panel
//   and the 80 panel memories), the user sounds, the composer, the sequencer, the MSP banks. The unit sends each on a request, and
//   takes it on its page SYSEX BULK DUMP. Copies and dumps: -banks.js; sounds: -user.js, -sound.js; tracks: -tracks.js, -view.js.
import { compatibleIds } from '../../core/mainlib/compatible.js';
import { h, clear, toast, confirmDialog, pickFiles, downloadBlob, shortNote, splitSysex } from '../../core/ui/dom.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { requestAndRecord, syxBytes } from '../generic/fulldump.js';
import * as D from './technics-kn5000-data.js';
import * as P from './technics-kn5000-params.js';
import * as I from './technics-kn5000-init.js';
import * as S from './technics-kn5000-sound.js';
import { simulate, single } from './technics-kn5000-sim.js';
import * as T from './technics-kn5000-tracks.js';
import { unit, reset, BANKS, BULK_PAGE, NO_ANSWER, whole, bankStep, bankIn, bankButtons, jobs, sendDump } from './technics-kn5000-banks.js';
import { sound, kit, drum, soundItems, pieceIn } from './technics-kn5000-user.js';
import { sequencerPage, composerPage, mspPage } from './technics-kn5000-view.js';
import { panelToCommon, panelFromCommon, memoryToCommon, memoryFromCommon } from './technics-kn5000-translate.js';

const FAMILY = 'technics-kn5000', NAME = 'KN5000', { AT, CMD } = D;
const LIVE = P.PANEL.filter((p) => p.single !== undefined), READABLE = LIVE.filter((p) => p.take !== null);
/** What a change makes the unit do elsewhere: these do not go with the other live settings. */
const EVENTS = ['pmem', 'msa'], TYPES_FIRST = (a, b) => /Type$/.test(b.key) - /Type$/.test(a.key);

// ------------------------------------------------------------------ messages of the live settings
const liveMessage = (p, v) => D.write(p.single, single.bytes(p, v));
export const liveMessages = (d) => LIVE.filter((p) => !EVENTS.includes(p.key)).sort(TYPES_FIRST).map((p) => liveMessage(p, readParam(d, p)));
const isReply = (addr) => (raw) => { const m = D.parse(raw); return m?.cmd === CMD.write && m.addr === addr; };
/** The live settings, read one by one into the panel that the editor has. */
async function readLive(api) {
  const d = Uint8Array.from(api.g?.objectData?.panel ?? I.initPanel()), silent = [];
  for (const p of READABLE) {
    try { writeParam(d, p, single.value(p, await api.request(D.ask(p.single, p.size ?? 1), isReply(p.single), (raw) => D.parse(raw).data))); } catch (err) {
      if (err?.cancelled || p.single >> 14 !== 10) throw err; silent.push(p.label);
    }
  }
  if (silent.length) toast(`The unit did not send: ${silent.join(', ')}. Set APC CONTROL and INTRO,FILLIN ENDING to ON on it (MIDI > COMMON SETTING).`, 'warn', 8000);
  else if (!unit.store) toast('These are the live settings. For all other settings, use Read on the Memories page.', '', 6000);
  return d;
}

// ------------------------------------------------------------------ the whole performance
const STEP = { bytes: () => D.ask(AT.panel, D.PANEL), accept: D.isOwn, expect: whole, timeout: 5000, quiet: 5000 };
const performanceIn = (msgs) => { const b = D.blocksOf(msgs), p = b.find((x) => x.addr === AT.panel && x.size === D.PANEL), m = b.find((x) => x.addr === AT.memories && x.size === D.STORE); return { panel: p?.data ?? null, store: m?.data ?? null }; };
const performanceMessages = (panel, store) => D.bulkMessages([{ addr: AT.panel, data: panel }, { addr: AT.memories, data: store }]);
async function readPerformance(g, how = {}) {
  const r = await requestAndRecord({ transport: g.transport, client: g.client, ctx: g.ctx }, { label: '', ...STEP }, how), got = performanceIn(r);
  if (how.cancelled?.()) return null;
  if (!got.panel || !got.store) throw new Error(r.length ? 'The dump was not complete. Try again.' : NO_ANSWER);
  unit.store = got.store; g.setObjectData('panel', got.panel, { fromUnit: true }); g.emit?.('names', 'memory'); return got;
}

const ascii = (c) => c >= 32 && c < 127;
const nameField = (at) => ({ length: 16, get: (d) => D.nameOf(d, at), set: (d, t) => D.putName(d, t, at), allow: ascii, help: 'Up to 16 characters.' });
const panelFile = (panel) => D.bulkMessages([{ addr: AT.panel, data: panel }]).reduce((a, m) => { const o = new Uint8Array(a.length + m.length); o.set(a); o.set(m, a.length); return o; }, new Uint8Array(0));
const CHANNELS = Array.from({ length: 17 }, (_, i) => [i, i > 15 ? 'Off' : `Channel ${i + 1}`]);
const multi = (page) => ({
  page, label: 'Parts', count: D.PARTS.length, section: (i) => D.PARTS[i].key, partLabel: (i) => D.PARTS[i].label,
  columns: [{ label: 'Sound', params: ['Sound'], role: 'patch' }, { label: 'Channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Reverb', params: ['Reverb depth'] }],
  channels: CHANNELS, note: 'These settings go to the unit with the whole performance (Memories page).',
});
/** The four values of a drawbar sound are changes from its own: no picture of an envelope. */
const groupInfo = Object.fromEntries(['Right 1', 'Right 2', 'Left'].map((x) => [`${x} percussion and envelope`, { envelope: false }]));
const panel = {
  key: 'panel', page: 'Panel', icon: '◆', label: 'Panel', size: D.PANEL, init: I.initPanel, params: P.PANEL, sections: P.PARAM_SECTIONS, sectionLabel: 'Page', cols: 3, groupInfo,
  name: (d) => D.nameOf(d, D.NAME_AT), nameField: nameField(D.NAME_AT),
  note: 'The page Main and the effect types change on the unit at once. All other settings go with Send on the Memories page.',
  fetch: readLive, sendParam: (p, v) => (p.single === undefined ? null : [liveMessage(p, v)]),
  sendAll: { label: 'Send live settings', title: 'The settings of the page Main and the effect types', memory: false, build: liveMessages },
  toSyx: panelFile, fromSyx: (msgs) => performanceIn(msgs).panel,
  actions: [{ label: 'Init', title: 'Plain settings to start from. Nothing goes to the unit yet.', run: (api) => { api.setData(I.initPanel()); } }],
  multi: multi('MIDI channels'), toCommon: panelToCommon, fromCommon: panelFromCommon,
};
const stored = (n) => unit.store.slice(D.memoryAt(n), D.memoryAt(n + 1));
const memory = {
  key: 'memory', page: 'Panel memory', icon: '▦', label: 'Panel memory', size: D.MEMORY, init: I.initMemory, params: P.MEMORY, sections: P.PARAM_SECTIONS, sectionLabel: 'Page', cols: 3, groupInfo, notLive: true,
  name: (d) => D.nameOf(d, D.NAME_AT - 32), nameField: nameField(D.NAME_AT - 32),
  note: 'A stored panel memory. The unit takes them only all together: put it in the copy, then use Send on the Memories page.',
  actions: [{ label: 'Put in the copy', title: 'Puts it in its place in the copy of the Memories page. Nothing goes to the unit yet.', run: (api) => { if (!unit.store) { toast('Read the performance on the Memories page first.', 'warn'); return; } unit.store.set(api.data, D.memoryAt(unit.memory)); unit.g?.emit?.('names', 'memory'); toast(`Panel memory ${D.memoryText(unit.memory)} is in the copy. Send it on the Memories page.`, 'good'); } }],
  slots: {
    label: 'Panel memories', banks: [['pm', 'Banks 1 to 10']], count: D.MEMORIES, slotLabel: (_b, i) => D.memoryText(i), recallNeeds: 'sysex', needs: 'reply',
    names: () => (unit.store ? Array.from({ length: D.MEMORIES }, (_, i) => D.nameOf(unit.store, D.memoryAt(i) + 2)) : null),
    note: () => 'The first read gets the whole performance and takes about 90 seconds.',
    // after a performance came in, the unit only marks the first panel memory that is selected, also from its own buttons: twice then
    recall: (_b, i) => { const m = D.write(D.A(0, 0, 0x10), [i + 1]), twice = unit.sent; unit.sent = false; return twice ? [m, m] : [m]; },
    fetch: async (api, _b, i) => { if (!unit.store) await readPerformance(api.g); unit.memory = i; return stored(i); },
  },
  toSyx: (d) => panelFile(D.memoryToPanel(d, I.initPanel())), fromSyx: (msgs) => { const p = performanceIn(msgs).panel; return p ? D.panelToMemory(p) : null; },
  toCommon: memoryToCommon, fromCommon: memoryFromCommon,
};

// ------------------------------------------------------------------ the pages
function memoriesPage(root, g) {
  const J = jobs(g, () => render()), { run, say, status } = J;
  const get = async () => { say('Reading: about 90 seconds. Do not press keys on the unit.'); return (await readPerformance(g, { cancelled: J.gone })) ? 'Performance: read' : null; };
  const put = async () => {
    const d = g.objectData?.panel; if (!d) throw new Error('The Panel page has no settings yet.');
    if (!(await confirmDialog('Send the performance', `This replaces the current panel and all 80 panel memories of the unit. ${BULK_PAGE} Do not switch the unit off while it writes.`, 'Send', true))) return null;
    await sendDump(g, performanceMessages(d, unit.store), say);
    unit.sent = true; return 'Performance: sent';
  };
  const load = async () => {
    const [f] = await pickFiles('.syx'); if (!f) return null; const got = performanceIn(splitSysex(await f.arrayBuffer())); if (!got.panel && !got.store) throw new Error('There is no performance of a KN5000 in this file.');
    if (got.store) unit.store = got.store; if (got.panel) g.setObjectData('panel', got.panel); g.emit?.('names', 'memory'); return 'Opened. The unit still has its own.';
  };
  const cell = (label, title, onclick) => h('button.btn.small', { style: { justifyContent: 'flex-start', minWidth: 0 }, title, disabled: busy, onclick }, h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, label));
  const places = Array.from({ length: D.MEMORIES }, (_, n) => n);
  function render() {
    if (J.ended) return; const s = unit.store, busy = J.busy, name = (n) => `${D.memoryText(n)}  ${D.nameOf(s, D.memoryAt(n) + 2)}`, line = (label, holds, got, ...buttons) => h('div.row', h('span', { style: { minWidth: '16rem' } }, h('b', label), h('div.small.muted', `${holds}. ${got ? 'Copy in the editor.' : 'Not read.'}`)), ...buttons);
    clear(root).append(h('div.card', h('h3', 'Memories of the unit'),
      line('Performance', 'The current panel and 80 panel memories', s,
        h('button.btn', { disabled: busy || !g.connected, title: 'Reads the current panel and all panel memories (about 90 seconds)', onclick: run('Reading', get) }, 'Read'),
        h('button.btn', { disabled: busy || !g.connected || !s, title: 'Replaces the current panel and all panel memories in the unit', onclick: run('Sending', put) }, 'Send…'),
        h('button.btn', { disabled: busy || !s || !g.objectData?.panel, onclick: () => downloadBlob(syxBytes(performanceMessages(g.objectData.panel, unit.store)), 'KN5000-performance.syx') }, 'Save .syx'),
        h('button.btn', { disabled: busy, onclick: run('Opening the file', load) }, 'Open .syx…')),
      ...BANKS.map((bank) => line(bank.label, bank.holds[0].toUpperCase() + bank.holds.slice(1), unit[bank.key], ...bankButtons(g, bank, J))), status,
      shortNote('Read a memory before you change something, and save the file. To send, open MIDI > SYSEX BULK DUMP on the unit. The unit takes each memory only as a whole.')));
    if (!s) return;
    const sel = h('select', { 'aria-label': 'Panel memory to replace' }, places.map((n) => h('option', { value: n }, name(n)))), into = (d, what) => { if (!d) { toast(`The ${what} page has no settings yet.`, 'warn'); return; } const n = Number(sel.value); s.set(d, D.memoryAt(n)); g.emit?.('names', 'memory'); toast(`Panel memory ${D.memoryText(n)} is in the copy. Send it to the unit when you are ready.`, 'good'); render(); };
    root.append(h('div.card', h('h3', 'Panel memories'), h('div.row', h('span', 'Replace'), sel, h('span', 'with'), h('button.btn', { disabled: busy, title: 'Changes the copy only', onclick: () => into(g.objectData?.panel && D.panelToMemory(g.objectData.panel), 'Panel') }, 'Panel page'), h('button.btn', { disabled: busy, title: 'Changes the copy only', onclick: () => into(g.objectData?.memory, 'Panel memory') }, 'Panel memory page')),
      ...Array.from({ length: 10 }, (_, b) => h('div', { style: { marginTop: '8px' } },
        h('div.row', h('b', `Bank ${b + 1}`), h('input', { type: 'text', maxLength: 16, 'aria-label': `Name of bank ${b + 1}`, title: 'Name of the bank, up to 16 characters', value: D.nameOf(s, D.bankNameAt(b)), onchange: (e) => { D.putName(s, e.target.value.replace(/[^ -~]/g, ' '), D.bankNameAt(b)); e.target.value = D.nameOf(s, D.bankNameAt(b)); } })),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '2px 12px' } }, places.slice(8 * b, 8 * b + 8).map((n) => cell(name(n), 'Open on the Panel memory page', () => { unit.memory = n; g.setObjectData('memory', stored(n)); g.nav('memory'); })))))));
  }
  render(); const off = g.on?.('kn5000', () => { if (!J.busy) render(); }); return { destroy() { J.ended = true; off?.(); } };
}
/** The buttons of the rhythm that have a message. */
const BUTTONS = [['Intro and fill in', [['Intro 1', 0x0a, 1], ['Intro 2', 0x0a, 2], ['Fill in 1', 0x0c, 1], ['Fill in 2', 0x0c, 2]]], ['Ending and break', [['Ending 1', 0x0e, 1], ['Ending 2', 0x0e, 2], ['Synchro and break', 0x08, 1]]], ['Fade', [['Fade in', 0x10, 1], ['Fade out', 0x11, 1]]]];
export const buttonMessage = (lo, v) => D.write(D.A(10, 0, lo), [v]);
function buttonsPage(root, g) {
  const press = (lo, v) => async () => { try { await g.client.send(buttonMessage(lo, v)); } catch (err) { if (!err?.cancelled) g.error(err, 'Rhythm buttons'); } };
  clear(root).append(h('div.card', h('h3', 'Rhythm buttons'), ...BUTTONS.map(([t, list]) => h('div.row', h('span', { style: { minWidth: '11rem' } }, t), ...list.map(([label, lo, v]) => h('button.btn', { disabled: !g.connected, title: 'Same as the button on the unit', onclick: press(lo, v) }, label)))),
    shortNote('On the unit: set INTRO,FILLIN ENDING to ON (MIDI > COMMON SETTING). Fill in and ending work while the rhythm runs. The unit has no message for START / STOP: use its button, or MIDI clock.')));
  return { destroy() {} };
}

// ------------------------------------------------------------------ files
function libraryItems(msgs) {
  const { panel: p, store: s } = performanceIn(msgs), out = [];
  if (p) out.push({ key: 'panel', label: 'Current panel', name: D.nameOf(p, D.NAME_AT), object: 'panel', data: p, msgs: D.bulkMessages([{ addr: AT.panel, data: p }]) });
  if (s) for (let n = 0; n < D.MEMORIES; n++) { const d = s.slice(D.memoryAt(n), D.memoryAt(n + 1)); if (D.isMemory(d)) out.push({ key: `pm${n}`, label: D.memoryText(n), name: D.nameOf(d, 2), object: 'memory', data: d, msgs: D.bulkMessages([{ addr: AT.panel, data: D.memoryToPanel(d, I.initPanel()) }]) }); }
  return [...out, ...soundItems(msgs)];
}
/** A panel without the memories is for files: the unit does not take it. Its live settings go instead. */
function tidySend(msgs) { const { panel: p, store: s } = performanceIn(msgs); return p && !s ? [...msgs.filter((m) => !D.isOwn(m)), ...liveMessages(p)] : msgs; }
const AREA = { sounds: 'user sounds', msp: 'MSP banks', composer: 'composer', sequencer: 'sequencer' };
/** The memories that a list of messages replaces. */
const replaced = (msgs) => { const at = new Set(msgs.map((r) => D.parse(r)).filter((m) => m?.cmd === CMD.bulk).map((m) => m.addr)); return [...(at.has(AT.memories) ? ['the current panel and all 80 panel memories'] : []), ...BANKS.filter((b) => at.has(T.BANK_ADDRESSES[b.key][0])).map((b) => b.what)]; };
const describe = (b) => {
  if (!D.isOwn(b)) return null; const m = D.parse(b);
  if (!m) return `${NAME}: ${{ [CMD.hello]: 'start of a dump', [CMD.ready]: 'ready for a dump', [CMD.faster]: 'dump, go on', [CMD.news]: 'the panel changed', [CMD.no]: 'dump stopped', [CMD.stop]: 'dump stopped', [CMD.end]: 'end of a dump', [CMD.done]: 'end of a dump' }[b[2]] ?? 'message'}`;
  if (m.cmd === CMD.more) return `${NAME}: dump, next ${m.data.length} bytes`;
  const p = LIVE.find((x) => x.single === m.addr), what = p ? p.label : m.addr === AT.panel ? 'current panel' : m.addr === AT.memories ? 'panel memories' : m.addr >> 14 === 10 ? 'rhythm control' : m.addr >> 14 >= 0x38 ? AREA[Object.keys(AREA).find((k) => T.BANK_ADDRESSES[k].includes(m.addr))] ?? { sound: 'one user sound', kit: 'user drum kit', drum: 'one drum sound' }[pieceIn({ ...m, cmd: CMD.write })?.[0]] ?? 'other data' : 'other data';
  return `${NAME}: ${{ [CMD.ask]: 'request', [CMD.write]: 'data', [CMD.bulk]: 'dump' }[m.cmd]}, ${what}, ${m.size} byte${m.size > 1 ? 's' : ''}`;
};
const KNOWN = new Set([AT.panel, AT.memories, ...Object.values(T.BANK_ADDRESSES).flat(), ...LIVE.map((p) => p.single), ...BUTTONS.flatMap(([, l]) => l.map(([, lo]) => D.A(10, 0, lo)))]);

/** The unit works on each part of a sound dump for a moment, and loses the next one when it comes too early. */
let soundDump = false;
const slow = (raw) => { if (raw[0] !== 0xf0 || raw[1] !== 0x50) return false; if (raw[2] === CMD.bulk) soundDump = raw[6] === 0x38; else if (raw[2] !== CMD.more) soundDump = false; return soundDump; };

const def = {
  simulate: () => { reset(); return simulate(P.PANEL); },
  coverage: 'Edits the current panel and the 80 panel memories: parts, drawbars, effects, rhythm, controllers and MIDI settings. Also the 40 user sounds, the user drum kit with its 128 drum sounds, the songs of the sequencer, the patterns of the composer and the MSP banks. 23 settings change at once, all others go with a whole memory. The unit keeps the names of its sounds and waveforms in a chip whose data is not in its updates: the lists show numbers. Checked with the program of the unit (version 10) in an emulator, not yet on hardware.',
  sysex: { manufacturer: [0x50], model: [] }, deviceId: false, identity: false, deviceIds: compatibleIds(FAMILY),
  isOwn: D.isOwn, recognise: D.follows,
  unitSetup: [
    { name: 'REALTIME SYSEX', value: 'ON', where: 'MIDI > COMMON SETTING', required: true, need: 'the live settings.' },
    { name: 'NOTE ONLY', value: 'OFF', where: 'MIDI > COMMON SETTING', required: true, need: 'all SysEx.' },
    { name: 'APC CONTROL', value: 'ON', where: 'MIDI > COMMON SETTING', need: 'the auto play chord settings.', more: 'It is OFF at first.' },
    { name: 'INTRO,FILLIN ENDING', value: 'ON', where: 'MIDI > COMMON SETTING', need: 'the Rhythm buttons page.', more: 'It is OFF at first.' },
    { name: 'SYSEX BULK DUMP page', value: 'open', where: 'MIDI > SYSEX BULK DUMP', when: 'you send a memory', need: 'each Send of a memory.' },
  ],
  refusal: (raw) => (raw[0] === 0xf0 && raw[1] === 0x50 && raw[2] === CMD.no && raw.length === 5 ? 'the unit refused the request' : null),
  answer: (raw) => (raw[1] === 0x50 && raw[2] === CMD.hello ? D.GO_ON : null),
  gapAfter: (raw) => (raw[0] === 0xf0 && raw[1] === 0x50 && raw[2] === CMD.hello ? 400 : slow(raw) ? 150 : 0),
  skipOnSend: (raw) => { const m = raw[1] === 0x50 ? D.parse(raw) : null; return m && [CMD.bulk, CMD.write].includes(m.cmd) && !KNOWN.has(m.addr) ? (pieceIn(m) ? 'one user sound: the unit takes only all together (Memories page)' : 'data of another part of the unit (not checked)') : null; },
  tidySend, describe, libraryItems,
  sendQuestion: (msgs) => { const a = replaced(msgs); return a.length ? `This replaces ${a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0]} in the unit. ${BULK_PAGE} Go on?` : null; },
  restore: async (g) => { reset(g); S.learnBank(null); },
  objects: [panel, memory, sound, kit, drum],
  pages: [{ key: 'memories', label: 'Memories', icon: '▤', view: memoriesPage }, { key: 'sequencer', label: 'Sequencer', icon: '▶', view: sequencerPage }, { key: 'composer', label: 'Composer', icon: '♫', view: composerPage }, { key: 'msp', label: 'MSP', icon: '⊞', view: mspPage }, { key: 'buttons', label: 'Rhythm buttons', icon: '▷', view: buttonsPage }],
  fullDump: [{ label: 'Panel and panel memories', ...STEP, seconds: 90, entry: 'Panel memories' }, ...BANKS.map((b) => ({ label: b.label, ...bankStep(b.key), seconds: b.seconds, entry: b.label }))],
  midiNotes: [
    'The unit sends no names for its sounds. The lists show the group, the place in the group, and program / bank.',
    'Program change with bank select on the channel of a part selects its sound (MIDI > PART SETTING).',
    'The unit takes its user sounds, songs, patterns and pads only as whole memories. Read them first, and save the files.',
    'Not in this editor: the page PANEL MEMORY OUTPUT.',
  ],
};
export default def;
export const _test = { panel, memory, unit, readLive, performanceIn, performanceMessages, memoriesPage, buttonsPage, LIVE, READABLE, libraryItems, tidySend, sound, kit, drum, sequencerPage, composerPage, mspPage, bankIn };
