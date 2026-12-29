// Korg prologue (OS 2.10), 8 and 16 voices: 500 programs of two timbres with effects and arpeggiator, the live sets, the global
// settings and the user tunings. Checked against its own system program in an emulator (docs/devices/korg-prologue.md).
// The messages and the tunings are those of its family: korg-logue-codec.js, korg-logue-def.js.
//
//   a control change sets one place of the panel (128 places for a knob's 1024): the main timbre and the common settings on the
//   MIDI Global Ch, the sub timbre on the MIDI Sub CC Ch. Nothing else changes a single setting, so the rest goes as the whole
//   program (40);
//   a store (4C) is answered at once, and written up to about 0.7 s later: until then the place still reads as before;
//   for two seconds after a program was read (1C) or stored, or the global settings were written, the unit shows it on its
//   display and ignores program changes: gapAfter holds them back. It never loads again the program it is on;
//   requests are answered where they came in, USB or MIDI.

import { readParam, writeParam, formatParam } from '../../core/model/memmap.js';
import { FN, logueCodec } from './korg-logue-codec.js';
import { logueParts, same } from './korg-logue-def.js';
import { range, nameAt, setName, nameField } from './korg-logue-params.js';
import { toCommon, fromCommon } from './korg-prologue-translate.js';
import { prologueSim } from './korg-prologue-sim.js';
import * as P from './korg-prologue-params.js';
import { LOAD, logueUnits, unitsEntry, unitsOf } from './korg-logue-units.js';
import { unitDump } from './korg-logue-dump.js';

const T = {
  id: 'korg-prologue', name: 'prologue', product: 0x4b, programs: P.PROGRAMS, size: { program: 336, global: 32, liveset: 128 }, footer: { program: 'PRED', global: 'GLOE' },
  liveOk: (d) => range(P.SETS).every((s) => d[32 * s] === 0x4c && d[32 * s + 1] === 0x53 && d[32 * s + 2] === 0x41 + s && d[32 * s + 3] === 0x48),
};
const codec = logueCodec(T), { M, parse } = codec, { ch, inTurn, exchange, firstOf, scale, octave, describeOf, step, request, messages, tuningSteps } = logueParts(T, codec);
const READ = ['sysex', 'reply'], inBank = (b, i) => 100 * b + i, pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); }), LATER = 700, NONE = -1;

/** The MIDI Sub CC Ch as the unit last gave it or took it; without it a change of the sub timbre goes as the whole program. */
let subChannel = NONE;
const seen = (d) => { subChannel = d[P.AT.sub]; return d; };
const readGlobal = async (api) => seen(await exchange(api, M.globalReq(ch(api.ctx)), (m) => m.fn === FN.global));
const readEdit = (api) => exchange(api, M.editReq(ch(api.ctx)), (m) => m.fn === FN.edit);
const readProgram = (api, n) => exchange(api, M.programReq(ch(api.ctx), n), (m) => m.fn === FN.program && m.n === n);

/** Own oscillators and effects. The check sum it sends is wrong: its routine (0x080102F0) never reads the unit. A store is in its flash some time after the answer, so it is read back more than once. */
const UNITS = logueUnits({ name: T.name, product: T.product, platform: 'prologue', mark: 1, file: '.prlgunit', message: (channel, fn, ...x) => Uint8Array.from([0xf0, 0x42, 0x30 | channel, 0, 1, T.product, fn, ...x, 0xf7]), inTurn, tries: 4 });
/** Their names, for the lists of the Program page. */
async function userUnits(api) {
  let found;
  try { found = await UNITS.readNames(api.g, ch(api.ctx)); } catch (err) { api.g.error(err, 'Read user units'); return false; }
  if (!found) return false;
  api.refresh?.();
  const count = Object.values(found).reduce((n, k) => n + Object.keys(k).length, 0);
  api.toast(count ? `${count} user oscillators and effects found. The lists show their names.` : 'No user oscillators or effects are loaded.', count ? 'good' : 'info');
  return true;
}

/** Program changes wait until the unit takes them again: the bank select before one gets the rest of the pause. */
const DISPLAY = 2200, BANK = 32; let busyUntil = 0;
const gapAfter = (b) => {
  const fn = parse(b)?.fn, now = Date.now(); if ([FN.programReq, FN.program, FN.global].includes(fn)) busyUntil = now + DISPLAY;
  if ((b[0] & 0xf0) === 0xb0 && b[1] === BANK) return Math.max(0, busyUntil - now);
  return fn === FN.edit ? 40 : codec.dumps.has(fn) ? 250 : 0; // without answers the unit needs time between two stores
};

// ---------------------------------------------------------------- program
const select = (n, ctx) => [[0xb0 | ch(ctx), 0, 0], [0xb0 | ch(ctx), 32, Math.floor(n / 100)], [0xc0 | ch(ctx), n % 100]].map((x) => Uint8Array.from(x));
/** The whole program; one still waiting to go is replaced by the next. */
const whole = (d, ctx) => Object.assign([M.edit(ch(ctx), d)], { sendKey: 'program:whole' });
const banks = range(P.PROGRAMS / 100, (b) => [b, `${P.progLabel(100 * b)}-${P.progLabel(100 * b + 99)}`]);
const eg = (ps) => { const k = (s) => ps.find((p) => p.label === s)?.key; return { keys: { attack: k('Attack'), decay: k('Decay'), sustain: k('Sustain'), release: k('Release') } }; };
const inTimbre = (...groups) => (p) => p.timbre !== undefined && groups.includes(p.group), part = (key, label, test) => ({ key, label, test });
const plain = (api, d) => { api.setData(d); api.send(whole(d, api.ctx)); }, copy = (from, to) => (api) => { const d = Uint8Array.from(api.data); d.copyWithin(80 + P.SUB * to, 80 + P.SUB * from, 80 + P.SUB * (from + 1)); if (to) P.put(d, 'subon', 1); plain(api, d); };

const program = {
  key: 'program', page: 'Program', label: 'Program', icon: '◆', size: T.size.program, cols: 3, autoLoad: true, needs: READ, params: P.PROGRAM, init: () => P.initProgram(),
  sections: [{ key: 'main', label: 'Main Timbre' }, { key: 'sub', label: 'Sub Timbre' }, { key: 'common', label: 'Program' }, { key: 'fx', label: 'Effects' }, { key: 'arp', label: 'Arpeggiator' }],
  note: 'Knobs play live in 128 places; Send and Store set the exact values. Settings without a knob go as a whole program, which can interrupt held notes.',
  groupInfo: { 'Amp EG': { envelope: eg }, EG: { envelope: eg } },
  generator: {
    parts: [part('osc', 'Oscillators and mixer', inTimbre('VCO 1', 'VCO 2', 'Multi Engine', 'Mixer')), part('filter', 'Filter and EG', inTimbre('Filter', 'EG')), part('amp', 'Amp EG', inTimbre('Amp EG')), part('lfo', 'LFO', inTimbre('LFO')), part('voice', 'Voice mode', inTimbre('Voice Mode')), part('fx', 'Effects', (p) => p.section === 'fx'), part('arp', 'Arpeggiator', (p) => p.section === 'arp')],
    exclude: (p) => p.section === 'common' || /Pedal|Modulation/.test(p.group) || /_user$|_up\d$|^usermod$/.test(p.key),
  },
  name: nameAt, setName, nameField: { ...nameField, send: (d, ctx) => whole(d, ctx) },
  fetch: (api) => inTurn(async () => { const d = await readEdit(api); await readGlobal(api).catch((err) => { if (err?.cancelled) throw err; subChannel = NONE; }); return d; }),
  sendParam: (p, v, d, ctx) => { const c = p.timbre === 1 ? subChannel : ch(ctx); return p.cc === undefined || c < 0 ? whole(d, ctx) : [Uint8Array.from([0xb0 | c, p.cc, P.toCC(p, v)])]; },
  receive: (raw, d, ctx) => {
    const m = parse(raw); if (m) return m.good && m.fn === FN.edit ? m.data : null;
    const c = raw[0] & 15, sub = c !== ch(ctx); if ((raw[0] & 0xf0) !== 0xb0 || (sub && c !== subChannel)) return null;
    const p = P.byCC(sub, raw[1], d); if (!p || P.toCC(p, readParam(d, p)) === raw[2]) return null; // the exact value stays
    const x = Uint8Array.from(d); writeParam(x, p, P.fromCC(p, raw[2])); return x;
  },
  sendAll: { label: 'Send', needs: 'sysex', title: 'Send the whole program to the edit buffer with its exact values; nothing is stored', build: whole },
  toSyx: (d, ctx) => M.edit(ch(ctx), d), fromSyx: firstOf('program'),
  actions: [
    { label: 'Init', needs: 'sysex', title: 'A plain program; nothing is stored', run: (api) => plain(api, P.initProgram()) },
    { label: 'Main to Sub', needs: 'sysex', title: 'Copy the main timbre into the sub timbre and switch it on; nothing is stored', run: copy(0, 1) },
    { label: 'Sub to Main', needs: 'sysex', title: 'Copy the sub timbre into the main timbre; nothing is stored', run: copy(1, 0) },
    { label: 'Read user units', needs: READ, title: 'The lists then show the names of your user oscillators and effects, and the knobs the names of an oscillator\'s parameters. It changes nothing. Read again after you load others. Over a MIDI cable it can take a few minutes.', run: userUnits },
  ],
  slots: {
    label: 'Programs', banks, count: 100, slotLabel: (b, i) => P.progLabel(inBank(b, i)), name: nameAt, writable: () => true, needs: READ, recallNeeds: 'pc', storeNeeds: 'sysex',
    scanBank: (api, b, onName) => inTurn(async () => { for (let i = 0; i < 100; i++) onName(i, nameAt(await readProgram(api, inBank(b, i)))); }),
    recall: (b, i, ctx) => select(inBank(b, i), ctx),
    fetch: (api, b, i) => inTurn(async () => { const n = inBank(b, i); api.send(select(n, api.ctx)); const d = await readProgram(api, n); api.send([M.edit(ch(api.ctx), d)]); return d; }),
    store: (b, i, ctx, d) => [M.program(ch(ctx), inBank(b, i), d)],
    /** The unit writes the place a moment after its answer: ask until it is there. */
    stored: (api, b, i, d) => inTurn(async () => { for (let k = 0; k < 4; k++) { if (same(await readProgram(api, inBank(b, i)), d)) return true; await pause(LATER); } return false; }),
  },
  toCommon, fromCommon,
};

// ---------------------------------------------------------------- live sets, global
const flat = { cols: 3, autoLoad: true, mainlib: false, notLive: true, noName: true, generator: false, needs: READ };
const liveset = {
  ...flat, key: 'liveset', page: 'Live Sets', label: 'Live sets', icon: '▦', size: T.size.liveset, cols: 2, params: P.LIVESETS, init: P.initLiveSets, namesFrom: ['program'],
  note: 'Four sets of eight programs. Changes stay here until Send writes them into the unit. Read the names on the Program page to see them here.',
  fetch: (api) => inTurn(() => exchange(api, M.liveReq(ch(api.ctx)), (m) => m.fn === FN.live)),
  sendAll: { label: 'Send', needs: 'sysex', title: 'Write the four live sets into the unit', build: (d, ctx) => [M.live(ch(ctx), d)] },
  toSyx: (d, ctx) => M.live(ch(ctx), d), fromSyx: firstOf('liveset'), receive: (raw) => { const m = parse(raw); return m?.good && m.fn === FN.live ? m.data : null; },
};
const globalObj = {
  ...flat, key: 'global', page: 'Global', label: 'Global', icon: '⚙', size: T.size.global, params: P.GLOBAL, init: P.initGlobal,
  note: 'Changes stay here until Send writes them into the unit. After a new MIDI Global Ch, select it on the Connect page too.',
  fetch: (api) => inTurn(() => readGlobal(api)),
  sendAll: { label: 'Send', needs: 'sysex', title: 'Write the global settings into the unit', build: (d, ctx) => [M.global(ch(ctx), seen(d))] },
  toSyx: (d, ctx) => M.global(ch(ctx), d), fromSyx: firstOf('global'), receive: (raw) => { const m = parse(raw); return m?.good && m.fn === FN.global ? seen(m.data) : null; },
};

// ---------------------------------------------------------------- the definition
const ccText = (b) => {
  const l = P.sharing((b[0] & 15) === subChannel, b[1]), p = l[0]; if (!p) return null;
  const who = p.timbre === undefined ? '' : p.timbre ? 'Sub ' : 'Main ', what = [...new Set(l.map((x) => x.label))].join(' / ');
  return `prologue ${who}${p.group}: ${what} = ${p.dynamic ? b[2] : formatParam(p, P.fromCC(p, b[2]))}`;
};
const CAN = ['sysex', 'cc', 'pc', 'notes', 'reply'], usbName = /\bprologue\b/i;

const dump = unitDump({ U: UNITS, product: T.product });
export default {
  unitName: 'prologue', deviceId: false, // the channel in a message (3g) is the MIDI channel
  unitSetup: [
    { name: 'MIDI Global Ch', value: 'the channel selected here', where: 'GLOBAL EDIT, page GLOBAL 5', need: 'everything this editor reads and sends.', required: true },
    { name: 'MIDI Rx CC, MIDI Rx Prog Chg', value: 'On', where: 'GLOBAL EDIT, page GLOBAL 6', need: 'live knob moves and opening programs.' },
    { name: 'MIDI Route', value: 'USB+MIDI', where: 'GLOBAL EDIT, page GLOBAL 5', need: 'use over the MIDI IN socket.' },
  ],
  coverage: 'Edits every program, the live sets, the global settings and the user scales and octaves. Reads, stores and dumps all 500 programs. User oscillators and effects: select them by name, load them and save them (messages that are not in the manual). Checked with its own OS in an emulator, not on hardware.',
  gapAfter,
  link: ({ output = '', input = '' } = {}) => (usbName.test(input) || usbName.test(output) ? { key: 'usb', label: `USB (${output || input})`, short: 'USB', can: CAN, note: 'The prologue has two USB ports. The editor needs SOUND (out) and KBD/KNOB (in), on Windows the second ones; MIDI IN and MIDI OUT are its sockets.' }
    : { key: 'din', label: `MIDI (${output || 'DIN'})`, short: 'DIN', can: CAN, note: 'Needs both MIDI cables: the prologue answers at MIDI OUT what came in at MIDI IN.' }),
  ports: { output: /(prologue _? ?SOUND|MIDIOUT2 \(prologue\))/i, input: /(prologue _? ?KBD|MIDIIN2 \(prologue\))/i },
  simulate: () => prologueSim(T.product, codec, UNITS),
  describe: (raw) => { const m = parse(raw); return m ? `prologue ${describeOf(m)}` : (raw[0] & 0xf0) === 0xb0 ? ccText(raw) : null; }, ...messages,
  skipOnSend: (x) => (parse(x)?.fn === LOAD ? 'user units are loaded on the page User units' : messages.skipOnSend(x)),
  libraryItems: (l) => dump.items(l, messages.libraryItems), // the user units too
  objects: [program, liveset, globalObj, scale, octave],
  pages: [unitsEntry(UNITS, `then take its power off and on. It starts with program ${P.progLabel(0)}, so that program should not use this slot.`)],
  requests: [request('Program edit buffer', M.editReq), request('Live sets', M.liveReq), request('Global settings', M.globalReq)],
  fullDump: [
    step('Global settings', 'Global settings', M.globalReq, (m) => m.fn === FN.global, T.size.global), step('Live sets', 'Live sets', M.liveReq, (m) => m.fn === FN.live, T.size.liveset), ...tuningSteps,
    ...range(P.PROGRAMS, (n) => step(`Programs ${banks[Math.floor(n / 100)][1]}`, `Program ${P.progLabel(n)}`, (c) => M.programReq(c, n), (m) => m.fn === FN.program && m.n === n, T.size.program)),
    ...dump.steps,
  ],
  _logue: { T, P, parse, M, unitsOf, userUnits, UNITS },
};
