// The editor of the minilogue family. logueDevice(T) makes the definition of a model T; korg-minilogue.js shows what a model gives.
//
// What shapes the messages (system program in an emulator, docs/devices/korg-minilogue.md):
//   a knob or switch has a control change (128 places for the knob's 1024); nothing else changes a single setting, so the rest
//   goes as the whole program (40). It stops notes that are held, and waits for the next step while the sequencer plays;
//   a store writes the place itself (4C); the edit buffer stays as it is;
//   requests are answered over USB only, also those that came in at MIDI IN.

import { korgRefusal } from './korg-refusal.js';
import { readParam, writeParam, formatParam } from '../../core/model/memmap.js';
import { programList } from '../generic/program-list.js';
import { FN, ANSWERS, TUNINGS, SIZE, logueCodec } from './korg-logue-codec.js';
import { range, sequencer, toCC, fromCC, nameAt, setName, nameField, tuning, initTuning } from './korg-logue-params.js';
import { keepBefore } from './korg-logue-keep.js';
import { logueSim } from './korg-logue-sim.js';
import { logueTranslate } from './korg-logue-translate.js';

export const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const READ = ['sysex', 'reply'], progLabel = (n) => String(n + 1).padStart(3, '0');
const wire = (n) => 10 + n + Math.ceil(n / 7);

/** The parameters of a model with what finds them. */
function logueParams(T) {
  const byId = new Map(), rows = T.program; for (const p of rows) if (T.ids[p.key]) byId.set(T.ids[p.key], p);
  const seq = sequencer(T, byId), PROGRAM = [...rows, ...seq.params], BY_KEY = new Map(PROGRAM.map((p) => [p.key, p])), BY_CC = new Map(PROGRAM.filter((p) => p.cc !== undefined).map((p) => [p.cc, p]));
  const favorites = range(T.favorites, (i) => ({ key: `fav${i}`, label: `Step button ${i + 1}`, group: 'Favorites', offset: 64 + i, min: 0, max: T.programs - 1, control: 'list', ...programList({ object: 'program', count: T.programs, label: progLabel, slot: (v) => [Math.floor(v / 100), v % 100] }) }));
  const GLOBAL = [...T.global, ...favorites], GLOBAL_BY = new Map(GLOBAL.map((p) => [p.key, p]));
  const P = {
    PROGRAM, BY_KEY, BY_CC, GLOBAL, GLOBAL_BY, seq, AT: { channel: 17 }, progLabel, nameAt, setName,
    write: writeParam, put: (d, k, v) => { const p = BY_KEY.get(k); if (!p) return; if (p.set) p.set(d, v); else writeParam(d, p, v); },
    initProgram: (name = 'Init Program') => setName(T.initProgram(P), name),
    initGlobal: () => { const d = new Uint8Array(T.size.global); d.set([0x47, 0x4c, 0x4f, 0x42, 0, 0, 3, 0, 1, 0, 1, 0, 0, 1]); d.set([1, 1, 1], 18); d.set([9, 1, 1, 1], 24); d.fill(2, 32, 39); range(16).forEach((i) => { d[64 + i] = Math.min(8 * i, T.programs - 1); }); for (const [o, v] of T.globalInit || []) d[o] = v; return d; },
  };
  return P;
}

/** What every model of the family does the same way: asking the unit, the user tunings, and the texts, checks and steps of its messages. */
export function logueParts(T, codec) {
  const { M, parse, identity } = codec, ch = (ctx) => (ctx?.channel ?? 0) & 15;
  let before = Promise.resolve();
  /** Jobs of several messages go one after the other. */
  const inTurn = (run) => { const mine = before.then(run); before = mine.catch(() => {}); return mine; };

  async function exchange(api, bytes, ok, tries = 3) {
    let failed = null;
    for (let i = 0; i < tries; i++) {
      try {
        const r = await api.g.client.request(bytes, { timeout: 2500, match: (_m, raw) => { const m = parse(raw); return !!m && ok(m); } }), m = parse(Uint8Array.from(r.raw ?? r));
        if (m.good) return m.data;
        failed = new Error(`The ${T.name} sent damaged data. Try again.`);
      } catch (err) { failed = err; }
    }
    throw failed;
  }
  const firstOf = (kind) => (msgs) => { for (const r of msgs) { const m = parse(r); if (m?.good && m.kind === kind) return Uint8Array.from(m.data); } return null; };
  const tuningObj = (kind, label, page, note) => {
    const octave = kind === 'octave', fn = octave ? FN.octave : FN.scale, req = octave ? M.octaveReq : M.scaleReq, make = octave ? M.octave : M.scale, { params, grid } = tuning(octave), at = { n: 0 };
    const read = (api, n) => exchange(api, req(ch(api.ctx), n), (m) => m.fn === fn && m.n === n);
    return {
      key: kind, page, label, icon: '♪', size: SIZE[kind], cols: 1, mainlib: false, notLive: true, noName: true, generator: false, needs: READ, params, init: () => initTuning(octave), note,
      groupInfo: { Keys: { wide: true, pattern: grid, note: 'Drag the cents here, or type them in the Tracker view.' } },
      target: { label, title: 'Which of the six Get reads and Send writes', options: () => range(TUNINGS, (n) => [n, `${label} ${n + 1}`]), value: () => at.n, set: (v) => { at.n = Number(v); } },
      fetch: (api) => inTurn(() => read(api, at.n)),
      sendAll: { label: 'Send', needs: 'sysex', title: 'Write it into the unit; it is stored at once', question: () => `Write this tuning into ${label} ${at.n + 1}? It replaces the one there.`, build: (d, ctx) => [make(ch(ctx), at.n, d)] },
      actions: [{ label: 'Equal temperament', title: 'Every key at its own pitch, here only', run: (api) => api.setData(initTuning(octave)) }],
      toSyx: (d, ctx) => make(ch(ctx), at.n, d), fromSyx: firstOf(kind),
    };
  };
  const scale = tuningObj('scale', 'User Scale', 'User scales', 'A pitch for each of the 128 keys. A program uses it with Microtuning USER SCALE 1-6.');
  const octave = tuningObj('octave', 'User Octave', 'User octaves', 'A pitch for each of the 12 keys, the same in every octave. A program uses it with Microtuning USER OCTAVE 1-6.');

  // ---------------------------------------------------------------- files, dumps, texts
  const describeOf = (m) => {
    if (!m.good) return 'damaged message';
    const n = m.n + 1, name = m.kind === 'program' ? `"${nameAt(m.data)}"` : '';
    return {
      [FN.editReq]: 'request edit buffer', [FN.programReq]: `request program ${progLabel(m.n ?? 0)}`, [FN.globalReq]: 'request global settings', [FN.scaleReq]: `request user scale ${n}`, [FN.octaveReq]: `request user octave ${n}`,
      [FN.edit]: `program ${name}`, [FN.program]: `program ${progLabel(m.n ?? 0)} ${name}`, [FN.global]: 'global settings', [FN.scale]: `user scale ${n}`, [FN.octave]: `user octave ${n}`, [FN.liveReq]: 'request live sets', [FN.live]: 'live sets', [FN.ok]: 'received', [FN.busy]: 'busy', [FN.format]: 'not understood',
    }[m.fn];
  };
  const libraryItems = (msgs) => msgs.map((r, i) => {
    const m = parse(r); if (!m?.good || !m.data) return { key: `${i}`, label: m ? `${T.name} ${describeOf(m)}` : `Message ${i + 1}`, name: '', msgs: [r] };
    const label = m.kind === 'program' ? (m.n === undefined ? 'Program (edit buffer)' : `Program ${progLabel(m.n)}`) : m.kind === 'global' ? 'Global settings' : m.kind === 'liveset' ? 'Live sets' : `User ${m.kind} ${m.n + 1}`;
    return { key: `${i}`, label, name: m.kind === 'program' ? nameAt(m.data) : '', object: m.kind, data: m.data, msgs: [r] };
  });
  const step = (entry, label, bytes, ok, size) => ({ entry, label, group: entry, bytes: (ctx) => bytes(ch(ctx)), accept: (raw) => { const m = parse(raw); return !!m?.good && ok(m); }, expect: 1, retry: 2, timeout: 2500, seconds: 0.05 + wire(size) * 0.0001 });
  const request = (label, make) => ({ label, bytes: (ctx) => make(ch(ctx)), needs: READ }), isMsg = (raw) => !!parse(raw);
  /** The parts of the definition about messages in general. */
  const messages = {
    recognise: isMsg, isOwn: isMsg, isRequest: (raw) => codec.requests.has(parse(raw)?.fn), refusal: korgRefusal((raw) => parse(raw)?.fn, { [FN.busy]: 'it is busy', 0x22: null }), identity, describeIdentity: (raw) => (identity(raw) ? `Korg ${T.name} (OS ${raw[10]}.${String(raw[12]).padStart(2, '0')})` : null), libraryItems,
    rewriteOnSend: (x, ctx) => { const m = parse(x); if (!m || m.ch === ch(ctx)) return null; const y = Uint8Array.from(x); y[2] = 0x30 | ch(ctx); return [y]; },
    skipOnSend: (x) => { const m = parse(x); return !m ? null : ANSWERS.has(m.fn) ? `answers of the ${T.name} (not data it takes)` : codec.requests.has(m.fn) ? `requests (they ask the ${T.name} for data)` : !m.good ? 'incomplete or unknown messages' : null; },
    awaitOnSend: (b, ctx) => (codec.dumps.has(parse(b)?.fn) && ctx?.link?.can?.includes('reply') !== false ? { timeout: 10000, answer: (raw) => ANSWERS.has(parse(raw)?.fn), ok: (raw) => parse(raw)?.fn === FN.ok } : null),
  };
  const tuningSteps = [
    ...range(TUNINGS, (n) => step('User scales and octaves', `User scale ${n + 1}`, (c) => M.scaleReq(c, n), (m) => m.fn === FN.scale && m.n === n, SIZE.scale)),
    ...range(TUNINGS, (n) => step('User scales and octaves', `User octave ${n + 1}`, (c) => M.octaveReq(c, n), (m) => m.fn === FN.octave && m.n === n, SIZE.octave)),
  ];
  return { ch, inTurn, exchange, firstOf, scale, octave, describeOf, step, request, messages, tuningSteps };
}

export function logueDevice(T) {
  const P = logueParams(T), codec = logueCodec(T), { M, parse } = codec, Tr = (T.translate ?? logueTranslate)(T, P), inBank = (b, i) => 100 * b + i;
  const { ch, inTurn, exchange, firstOf, scale, octave, describeOf, step, request, messages, tuningSteps } = logueParts(T, codec);
  const readEdit = (api) => exchange(api, M.editReq(ch(api.ctx)), (m) => m.fn === FN.edit);
  const readProgram = (api, n) => exchange(api, M.programReq(ch(api.ctx), n), (m) => m.fn === FN.program && m.n === n);
  const channelOf = (b) => (b[0] < 0xf0 ? b[0] & 15 : -1);

  // ---------------------------------------------------------------- program
  const select = (n, ctx) => [[0xb0 | ch(ctx), 0, 0], [0xb0 | ch(ctx), 32, Math.floor(n / 100)], [0xc0 | ch(ctx), n % 100]].map((x) => Uint8Array.from(x));
  /** The whole program; one still waiting to go is replaced by the next. */
  const whole = (d, ctx) => Object.assign([M.edit(ch(ctx), d)], { sendKey: 'program:whole' });
  const banks = range(T.programs / 100, (b) => [b, `${progLabel(100 * b)}-${progLabel(100 * b + 99)}`]);
  const eg = (ps) => { const k = (s) => ps.find((p) => p.label === s)?.key; return { keys: { attack: k('Attack'), decay: k('Decay'), sustain: k('Sustain'), release: k('Release') } }; };
  const part = (key, label, test) => ({ key, label, test });
  const program = {
    key: 'program', page: 'Program', label: 'Program', icon: '◆', size: T.size.program, cols: 3, autoLoad: true, needs: READ, params: P.PROGRAM, init: () => P.initProgram(),
    sections: [{ key: 'sound', label: 'Panel' }, { key: 'edit', label: 'Program Edit' }, { key: 'seq', label: 'Sequencer' }, { key: 'motion', label: 'Motion' }],
    note: 'Knobs play live in 128 places; Send and Store set the exact values. Settings without a knob go as a whole program: held notes stop, and a playing sequencer takes them at its next step.',
    groupInfo: {
      ...(P.BY_KEY.has('ampA') ? { 'Amp EG': { envelope: eg }, EG: { envelope: eg } } : {}), ...T.groupInfo,
      Steps: { wide: true, pattern: P.seq.stepsGrid, note: T.seq.voices > 1 ? 'A step holds up to four notes, each with its velocity and gate time.' : 'A step holds a note with its velocity and gate time.' },
      Motion: { wide: true, pattern: P.seq.motionGrid, note: 'Four lanes, each moves one control. A step sets the control to its value; with Smooth it moves from Start to End.' },
    },
    generator: {
      parts: [part('osc', 'Oscillators and mixer', (p) => /^(VCO\d|Mixer)$/.test(p.group)), part('filter', 'Filter and EG', (p) => /^(Filter|EG)$/.test(p.group)), part('amp', 'Amp EG', (p) => p.group === 'Amp EG'), part('lfo', 'LFO', (p) => p.group === 'LFO' && p.section === 'sound'), part('fx', 'Delay', (p) => p.group === 'Delay'), part('voice', 'Voice mode', (p) => p.group === 'Voice Mode'), part('drive', 'Drive', (p) => p.group === 'Drive')].filter((x) => T.program.some((p) => p.section === 'sound' && x.test(p))),
      exclude: (p) => p.section !== 'sound' || p.key === 'octave',
    },
    name: nameAt, setName, nameField: { ...nameField, send: (d, ctx) => whole(d, ctx) },
    fetch: (api) => inTurn(() => readEdit(api)),
    sendParam: (p, v, d, ctx) => (p.cc === undefined ? whole(d, ctx) : [Uint8Array.from([0xb0 | ch(ctx), p.cc, toCC(p, v)])]),
    receive: (raw, d, ctx) => {
      const m = parse(raw); if (m) return m.good && m.fn === FN.edit ? m.data : null;
      if ((raw[0] & 0xf0) !== 0xb0 || channelOf(raw) !== ch(ctx)) return null;
      const p = P.BY_CC.get(raw[1]); if (!p) return null;
      const now = readParam(d, p); if (toCC(p, now) === raw[2]) return null; // the exact value stays
      const x = Uint8Array.from(d); P.write(x, p, fromCC(p, raw[2])); return x;
    },
    sendAll: { label: 'Send', needs: 'sysex', title: 'Send the whole program to the edit buffer with its exact values; nothing is stored', build: whole },
    toSyx: (d, ctx) => M.edit(ch(ctx), d), fromSyx: firstOf('program'),
    actions: [
      { label: 'Init', needs: 'sysex', title: 'A plain program; nothing is stored', run: (api) => { const d = P.initProgram(); api.setData(d); api.send(whole(d, api.ctx)); } },
      { label: 'Clear sequence', needs: 'sysex', title: 'Empty steps and motion lanes; nothing is stored', run: (api) => { const d = Uint8Array.from(api.data), plain = P.initProgram(); for (const [a, b] of T.seq.clear || [[12]]) d.set(plain.subarray(T.seq.at + a, b && T.seq.at + b), T.seq.at + a); api.setData(d); api.send(whole(d, api.ctx)); } },
    ],
    slots: {
      label: 'Programs', banks, count: 100, slotLabel: (b, i) => progLabel(inBank(b, i)), name: nameAt, writable: () => true, needs: READ, recallNeeds: 'pc', storeNeeds: 'sysex',
      scanBank: (api, b, onName) => inTurn(async () => { for (let i = 0; i < 100; i++) onName(i, nameAt(await readProgram(api, inBank(b, i)))); }),
      recall: (b, i, ctx) => select(inBank(b, i), ctx),
      fetch: (api, b, i) => inTurn(async () => { const n = inBank(b, i), d = await readProgram(api, n); api.send([...select(n, api.ctx), M.edit(ch(api.ctx), d)]); return d; }),
      store: (b, i, ctx, d) => [M.program(ch(ctx), inBank(b, i), d)],
      stored: (api, b, i, d) => inTurn(async () => same(await readProgram(api, inBank(b, i)), d)),
    },
    toCommon: Tr.toCommon, fromCommon: Tr.fromCommon,
  };

  // ---------------------------------------------------------------- global, tunings
  const globalObj = {
    key: 'global', page: 'Global', label: 'Global', icon: '⚙', size: T.size.global, cols: 3, autoLoad: true, mainlib: false, notLive: true, noName: true, generator: false, needs: READ, params: P.GLOBAL, init: P.initGlobal, namesFrom: ['program'],
    note: 'Changes stay here until Send writes them into the unit. After a new MIDI Ch, select it on the Connect page too.',
    groupInfo: T.favorites ? { Favorites: { wide: true, note: 'The programs of the step buttons in favorite mode. Read the names on the Program page to see them here.' } } : {},
    fetch: (api) => inTurn(() => exchange(api, M.globalReq(ch(api.ctx)), (m) => m.fn === FN.global)),
    sendAll: { label: 'Send', needs: 'sysex', title: 'Write the global settings into the unit', build: (d, ctx) => [M.global(ch(ctx), d)] },
    toSyx: (d, ctx) => M.global(ch(ctx), d), fromSyx: firstOf('global'),
    receive: (raw) => { const m = parse(raw); return m?.good && m.fn === FN.global ? m.data : null; },
  };

  const CC_NAME = (b) => { const p = P.BY_CC.get(b[1]), v = p && fromCC(p, b[2]); return p ? `${T.name} ${p.group}: ${p.label} = ${p.dynamic ? v : formatParam(p, v)}` : null; };
  const usb = new RegExp(`\\b${T.name}\\b(?! ?xd)`, 'i');

  return {
    unitSetup: T.unitSetup, coverage: T.coverage, unitName: T.name,
    // a stored program is written to the unit's memory before the next is taken; over USB its answer is awaited instead
    gapAfter: (b) => { const fn = parse(b)?.fn; return fn === FN.edit ? 40 : codec.dumps.has(fn) ? 250 : 0; },
    link: ({ output = '', input = '' } = {}) => (usb.test(input) || usb.test(output) ? { key: usb.test(output) ? 'usb' : 'din', label: `USB (${output || input})`, short: usb.test(output) ? 'USB' : 'DIN + USB', can: ['sysex', 'cc', 'pc', 'notes', 'reply'], note: `The ${T.name} has two USB ports. The editor needs SOUND (out) and KBD/KNOB (in), on Windows the second ones; MIDI IN and MIDI OUT are its sockets.` }
      : { key: 'din', label: `MIDI (${output || 'DIN'})`, short: 'DIN', can: ['sysex', 'cc', 'pc', 'notes'], note: `Sends everything. The ${T.name} answers requests over USB only, so nothing is read here; its own All Dump comes through.` }),
    linkNeeds: { reply: `USB as the input (the ${T.name} answers over USB only)` },
    ports: { output: new RegExp(`(${T.name} _? ?SOUND|MIDIOUT2 \\(${T.name}\\))`, 'i'), input: new RegExp(`(${T.name} _? ?KBD|MIDIIN2 \\(${T.name}\\))`, 'i') },
    simulate: () => logueSim(T, P, codec),
    // no def.sysex: the channel in a SysEx message (3g) is the MIDI channel, so there is no device ID to show
    deviceId: false,
    describe: (raw) => { const m = parse(raw); return m ? `${T.name} ${describeOf(m)}` : (raw[0] & 0xf0) === 0xb0 ? CC_NAME(raw) : null; }, ...messages,
    beforeWrite: keepBefore({ name: T.name, count: T.programs, storesIn: (msgs) => msgs.map(parse).filter((m) => m?.good && m.fn === FN.program).map((m) => m.n), read: readProgram, label: progLabel, message: (ctx, n, d) => M.program(ch(ctx), n, d) }),
    objects: [program, globalObj, scale, octave],
    requests: [request('Program edit buffer', M.editReq), request('Global settings', M.globalReq)],
    fullDump: [
      step('Global settings', 'Global settings', M.globalReq, (m) => m.fn === FN.global, T.size.global),
      ...tuningSteps,
      ...range(T.programs, (n) => step(`Programs ${banks[Math.floor(n / 100)][1]}`, `Program ${progLabel(n)}`, (c) => M.programReq(c, n), (m) => m.fn === FN.program && m.n === n, T.size.program)),
    ],
    _logue: { T, P, parse, M },
  };
}
