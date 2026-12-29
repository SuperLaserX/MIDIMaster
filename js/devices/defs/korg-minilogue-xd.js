// Korg minilogue xd (and its module), OS 2: 500 programs of four voices with the multi engine, three effects, a sequencer of 16 steps
// with eight notes and four motion lanes, the global settings, the user tunings and the user units. Made from Korg's MIDI
// implementation; its system program was not at hand (docs/devices/korg-minilogue-xd.md). Messages and tunings: korg-logue-*.js.
//
//   a control change or NRPN sets one setting with its exact value (korg-minilogue-xd-params.js, "live messages"). Without either: the
//   octave, the key trigger, MIDI Aftertouch, the arpeggiator's gate and rate, and the sequence. They go as the whole program (40).

import { readParam, formatParam } from '../../core/model/memmap.js';
import { FN, logueCodec } from './korg-logue-codec.js';
import { logueParts, same } from './korg-logue-def.js';
import { range } from './korg-logue-params.js';
import { toCommon, fromCommon } from './korg-minilogue-xd-translate.js';
import { xdSim } from './korg-minilogue-xd-sim.js';
import { keepBefore } from './korg-logue-keep.js';
import { fileKind, fileActions, readFile } from './korg-minilogue-xd-files.js';
import * as P from './korg-minilogue-xd-params.js';
import { LOAD, logueUnits, unitsEntry, unitsOf } from './korg-logue-units.js';
import { unitDump } from './korg-logue-dump.js';

const T = { id: 'korg-minilogue-xd', name: 'minilogue xd', product: 0x51, programs: P.PROGRAMS, size: { program: P.SIZE, global: P.GLOBAL_SIZE } };
const plainCodec = logueCodec(T);
/** Its end mark stands before the sequence. A program of system 1 comes out as one of system 2. */
const codec = { ...plainCodec, parse: (raw) => { const m = plainCodec.parse(raw); if (m?.good && m.kind === 'program') { m.good = P.isProgram(m.data); m.data = P.modern(m.data); } return m; } };
const { M, parse } = codec, { ch, inTurn, exchange, firstOf, scale, octave, describeOf, step, request, messages, tuningSteps } = logueParts(T, codec);
const READ = ['sysex', 'reply'], inBank = (b, i) => 100 * b + i, pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); }), LATER = 700;
const readEdit = (api) => exchange(api, M.editReq(ch(api.ctx)), (m) => m.fn === FN.edit);
const readProgram = (api, n) => exchange(api, M.programReq(ch(api.ctx), n), (m) => m.fn === FN.program && m.n === n);

/** Own oscillators and effects. Whether the check sum it sends is right is not known: a unit is read twice instead. */
const UNITS = logueUnits({ name: T.name, product: T.product, platform: 'minilogue-xd', mark: 2, file: '.mnlgxdunit', message: (channel, fn, ...x) => Uint8Array.from([0xf0, 0x42, 0x30 | channel, 0, 1, T.product, fn, ...x, 0xf7]), inTurn, tries: 4 });
async function userUnits(api) {
  let found; try { found = await UNITS.readNames(api.g, ch(api.ctx)); } catch (err) { api.g.error(err, 'Read user units'); return false; }
  if (!found) return false;
  api.refresh?.(); const count = Object.values(found).reduce((n, k) => n + Object.keys(k).length, 0);
  api.toast(count ? `${count} user oscillators and effects found. The lists show their names.` : 'No user oscillators or effects are loaded.', count ? 'good' : 'info'); return true;
}

/** As on the prologue: for two seconds after a program was read or stored a program change can be lost, so the bank select before it waits. */
const DISPLAY = 2200, BANK = 32; let busyUntil = 0;
const gapAfter = (b) => {
  const fn = parse(b)?.fn, now = Date.now(); if ([FN.programReq, FN.program, FN.global].includes(fn)) busyUntil = now + DISPLAY;
  if ((b[0] & 0xf0) === 0xb0 && b[1] === BANK) return Math.max(0, busyUntil - now);
  return fn === FN.edit ? 40 : codec.dumps.has(fn) ? 250 : 0;
};

// ---------------------------------------------------------------- program
const select = (n, ctx) => [[0xb0 | ch(ctx), 0, 0], [0xb0 | ch(ctx), BANK, Math.floor(n / 100)], [0xc0 | ch(ctx), n % 100]].map((x) => Uint8Array.from(x));
/** The whole program; one still waiting to go is replaced by the next. */
const whole = (d, ctx) => Object.assign([M.edit(ch(ctx), d)], { sendKey: 'program:whole' });
const banks = range(P.PROGRAMS / 100, (b) => [b, `${P.progLabel(100 * b)}-${P.progLabel(100 * b + 99)}`]);
const plain = (api, d) => { api.setData(d); api.send(whole(d, api.ctx)); }, groups = (...g) => (p) => g.includes(p.group) && (p.section === 'sound' || p.section === 'fx'), part = (key, label, test) => ({ key, label, test });
const eg = (ps) => { const k = (s) => ps.find((p) => p.label === s)?.key, s = k('Sustain'); return { keys: { attack: k('Attack'), decay: k('Decay'), ...(s ? { sustain: s, release: k('Release') } : {}) } }; };
const follow = P.decoder();

const program = {
  key: 'program', page: 'Program', label: 'Program', icon: '◆', size: P.SIZE, cols: 3, autoLoad: true, needs: READ, params: P.PROGRAM, init: () => P.initProgram(),
  sections: [{ key: 'sound', label: 'Panel' }, { key: 'fx', label: 'Effects' }, { key: 'edit', label: 'Program Edit' }, { key: 'seq', label: 'Sequencer' }, { key: 'motion', label: 'Motion' }],
  note: 'Changes play live with their exact values. The steps, the motion lanes and a few other settings go as a whole program, which can interrupt held notes.',
  groupInfo: {
    'Amp EG': { envelope: eg }, EG: { envelope: eg },
    Steps: { wide: true, pattern: P.SEQ.stepsGrid, note: 'A step holds up to eight notes, each with its velocity and gate time.' },
    Motion: { wide: true, pattern: P.SEQ.motionGrid, note: 'Four lanes, each moves one control. A step sets the control to its value; with Smooth it moves through five points.' },
  },
  generator: {
    parts: [part('osc', 'Oscillators and mixer', groups('VCO 1', 'VCO 2', 'Multi Engine', 'Mixer')), part('filter', 'Filter and EG', groups('Filter', 'EG')), part('amp', 'Amp EG', groups('Amp EG')), part('lfo', 'LFO', groups('LFO')), part('voice', 'Voice mode', groups('Voice Mode')), part('fx', 'Effects', (p) => p.section === 'fx')],
    exclude: (p) => !['sound', 'fx'].includes(p.section) || ['octave', 'user', 'usermod'].includes(p.key),
  },
  name: P.nameAt, setName: P.setName, nameField: { ...P.nameField, send: (d, ctx) => whole(d, ctx) },
  fetch: (api) => inTurn(() => readEdit(api)),
  sendParam: (p, v, d, ctx) => { const l = P.messagesFor(p, v); return l ? l.map((x) => Uint8Array.from([0xb0 | ch(ctx), ...x])) : whole(d, ctx); },
  receive: (raw, d, ctx) => {
    const m = parse(raw); if (m) return m.good && m.fn === FN.edit ? m.data : null;
    if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== ch(ctx)) return null;
    const hit = follow(raw[1], raw[2], d); if (!hit || readParam(d, hit.p) === hit.v) return null;
    const x = Uint8Array.from(d); P.put(x, hit.p.key, hit.v); return x;
  },
  sendAll: { label: 'Send', needs: 'sysex', title: 'Send the whole program to the edit buffer; nothing is stored', build: whole, memory: false },
  toSyx: (d, ctx) => M.edit(ch(ctx), d), fromSyx: firstOf('program'),
  actions: [
    { label: 'Init', needs: 'sysex', title: 'A plain program; nothing is stored', run: (api) => plain(api, P.initProgram()) },
    { label: 'Clear sequence', needs: 'sysex', title: 'Empty steps and motion lanes; nothing is stored', run: (api) => { const d = Uint8Array.from(api.data); d.set(P.initProgram().subarray(P.SEQ_AT, P.SEQ_END), P.SEQ_AT); plain(api, d); } },
    ...fileActions,
    { label: 'Read user units', needs: READ, title: 'The lists then show the names of your user oscillators and effects, and the knobs the names of an oscillator\'s parameters. It changes nothing. Read again after you load others. Over a MIDI cable it can take a few minutes.', run: userUnits },
  ],
  slots: {
    label: 'Programs', banks, count: 100, slotLabel: (b, i) => P.progLabel(inBank(b, i)), name: P.nameAt, writable: () => true, needs: READ, recallNeeds: 'pc', storeNeeds: 'sysex',
    scanBank: (api, b, onName) => inTurn(async () => { for (let i = 0; i < 100; i++) onName(i, P.nameAt(await readProgram(api, inBank(b, i)))); }),
    recall: (b, i, ctx) => select(inBank(b, i), ctx),
    fetch: (api, b, i) => inTurn(async () => { const n = inBank(b, i); api.send(select(n, api.ctx)); const d = await readProgram(api, n); api.send([M.edit(ch(api.ctx), d)]); return d; }),
    store: (b, i, ctx, d) => [M.program(ch(ctx), inBank(b, i), d)],
    stored: (api, b, i, d) => inTurn(async () => { for (let k = 0; k < 4; k++) { if (same(await readProgram(api, inBank(b, i)), d)) return true; await pause(LATER); } return false; }),
  },
  toCommon, fromCommon,
};

// ---------------------------------------------------------------- global
const globalObj = {
  key: 'global', page: 'Global', label: 'Global', icon: '⚙', size: P.GLOBAL_SIZE, cols: 3, autoLoad: true, mainlib: false, notLive: true, noName: true, generator: false, needs: READ, params: P.GLOBAL, init: P.initGlobal, namesFrom: ['program'],
  note: 'Changes stay here until Send writes them into the unit. After a new MIDI Ch, select it on the Connect page too.',
  groupInfo: { Favorites: { wide: true, note: 'SHIFT and a step button open these programs. Read the names on the Program page to see them here.' } },
  fetch: (api) => inTurn(() => exchange(api, M.globalReq(ch(api.ctx)), (m) => m.fn === FN.global)),
  sendAll: { label: 'Send', needs: 'sysex', title: 'Write the global settings into the unit', build: (d, ctx) => [M.global(ch(ctx), d)] },
  toSyx: (d, ctx) => M.global(ch(ctx), d), fromSyx: firstOf('global'), receive: (raw) => { const m = parse(raw); return m?.good && m.fn === FN.global ? m.data : null; },
};

// ---------------------------------------------------------------- the definition
const ccText = (b) => {
  if (b[1] === P.LOW) return 'minilogue xd: low bits of the next value';
  const l = P.sharing(b[1]), p = l[0]; if (!p) return null;
  const v = p.options ? p.options[(b[2] * p.options.length) >> 7][0] : p.max > 127 ? b[2] << 3 : b[2];
  return `minilogue xd ${p.group}: ${[...new Set(l.map((x) => x.label))].join(' / ')} = ${p.dynamic ? b[2] : formatParam(p, v)}`;
};
const CAN = ['sysex', 'cc', 'pc', 'notes', 'reply'], usbName = /\bminilogue ?xd\b/i;

const dump = unitDump({ U: UNITS, product: T.product });
export default {
  unitName: T.name, deviceId: false, // the channel in a message (3g) is the MIDI channel
  unitSetup: [
    { name: 'MIDI Ch', value: 'the channel selected here', where: 'GLOBAL EDIT, then step button 6', need: 'everything this editor reads and sends.', required: true },
    { name: 'MIDI Rx CC, MIDI Rx Prog Chg', value: 'On', where: 'GLOBAL EDIT, then step button 7', need: 'live changes and opening programs.' },
    { name: 'MIDI Route', value: 'USB+MIDI', where: 'GLOBAL EDIT, then step button 6', need: 'use over the MIDI IN socket.' },
  ],
  coverage: 'Edits every program (all panel controls, the effects, the 16 steps with eight notes each, the four motion lanes), the global settings with the favorites, and the user scales and octaves. Reads, stores and dumps all 500 programs. User oscillators and effects: select them by name, load them and save them. Opens and saves files of Korg\'s Sound Librarian. Made from Korg\'s MIDI implementation, not on hardware.',
  gapAfter,
  link: ({ output = '', input = '' } = {}) => (usbName.test(input) || usbName.test(output) ? { key: 'usb', label: `USB (${output || input})`, short: 'USB', can: CAN, note: 'The minilogue xd has two USB ports. The editor needs SOUND (out) and KBD/KNOB (in), on Windows the second ones; MIDI IN and MIDI OUT are its sockets.' }
    : { key: 'din', label: `MIDI (${output || 'DIN'})`, short: 'DIN', can: CAN, note: 'Needs both MIDI cables. If nothing can be read, use USB.' }),
  ports: { output: /(minilogue xd _? ?SOUND|MIDIOUT2 \(minilogue xd\))/i, input: /(minilogue xd _? ?KBD|MIDIIN2 \(minilogue xd\))/i },
  simulate: () => xdSim(T.product, codec, UNITS),
  describe: (raw) => { const m = parse(raw); return m ? `minilogue xd ${describeOf(m)}` : (raw[0] & 0xf0) === 0xb0 ? ccText(raw) : null; }, ...messages,
  skipOnSend: (x) => (parse(x)?.fn === LOAD ? 'user units are loaded on the page User units' : messages.skipOnSend(x)),
  beforeWrite: keepBefore({ name: T.name, count: P.PROGRAMS, storesIn: (msgs) => msgs.map(parse).filter((m) => m?.good && m.fn === FN.program).map((m) => m.n), read: readProgram, label: P.progLabel, message: (ctx, n, d) => M.program(ch(ctx), n, d) }),
  libraryItems: (l) => dump.items(l, messages.libraryItems), // the user units too
  objects: [program, globalObj, scale, octave], files: [fileKind], readFile,
  pages: [unitsEntry(UNITS, 'then take its power off and on, and open a program that does not use this slot.')],
  requests: [request('Program edit buffer', M.editReq), request('Global settings', M.globalReq)],
  fullDump: [
    step('Global settings', 'Global settings', M.globalReq, (m) => m.fn === FN.global, P.GLOBAL_SIZE), ...tuningSteps,
    ...range(P.PROGRAMS, (n) => step(`Programs ${banks[Math.floor(n / 100)][1]}`, `Program ${P.progLabel(n)}`, (c) => M.programReq(c, n), (m) => m.fn === FN.program && m.n === n, P.SIZE)),
    ...dump.steps,
  ],
  _logue: { T, P, parse, M, unitsOf, userUnits, UNITS, codec },
};
