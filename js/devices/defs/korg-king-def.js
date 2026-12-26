// The editor of the KingKORG family. kingDevice(T) makes the definition of a model T; korg-kingkorg.js lists what a model gives.
//
// What shapes the messages (OS 1.13 in an emulator, docs/devices/korg-kingkorg.md):
//   a single change (41) goes into the edit buffer and is not answered; it is in place 8 to 30 ms later;
//   a new oscillator or effect type brings back what its controls held last, so its values follow it in the same change;
//   a store writes the place itself (4C); it and the global settings (51) need Memory Protect off;
//   programs count from 1 in a program change, and it is only followed after a bank was chosen.

import { korgRefusal } from './korg-refusal.js';
import { storeWatched } from '../generic/answers.js';
import { formatParam } from '../../core/model/memmap.js';
import { toast } from '../../core/ui/dom.js';
import { changedAt } from '../generic/namefield.js';
import { FN, M, REQUESTS, ANSWERS, DUMPS, PRODUCT, kingCodec } from './korg-king-codec.js';
import { kingParams, progLabel } from './korg-king-params.js';
import { kingSim, applyChange } from './korg-king-sim.js';
import { kingTranslate } from './korg-king-translate.js';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const wire = (n) => 10 + n + Math.ceil(n / 7); // bytes of a message with n bytes of data

export function kingDevice(T) {
  const P = kingParams(T), { parse, identity } = kingCodec(T), Tr = kingTranslate(T, P);
  const ch = (ctx) => (ctx?.deviceId ?? 0) & 15, inBank = (b, i) => 100 * b + i;
  let before = Promise.resolve();
  /** Jobs of several messages go one after the other. */
  const inTurn = (run) => { const mine = before.then(run); before = mine.catch(() => {}); return mine; };

  async function exchange(api, bytes, ok, tries = 3) {
    let failed = null;
    for (let i = 0; i < tries; i++) {
      try {
        const r = await api.g.client.request(bytes, { timeout: 2500, match: (_m, raw) => { const m = parse(raw); return !!m && (ok(m) || m.fn === FN.error || m.fn === FN.format); } });
        const m = parse(Uint8Array.from(r.raw ?? r));
        if (m.good && ok(m)) return m;
        failed = new Error(ok(m) ? `The ${T.name} sent damaged data. Try again.` : `The ${T.name} refused the request.`);
      } catch (err) { failed = err; }
    }
    throw failed;
  }
  const readEdit = async (api) => (await exchange(api, M.editReq(ch(api.ctx)), (m) => m.fn === FN.edit)).data;
  const readProgram = async (api, n) => (await exchange(api, M.programReq(ch(api.ctx), n), (m) => m.fn === FN.program && m.n === n)).data;
  const readGlobal = async (api) => (await exchange(api, M.globalReq(ch(api.ctx)), (m) => m.fn === FN.global)).data;
  const foreign = (m) => m?.good && m.kind === 'program' && !P.fits(m.data);
  const firstOf = (kind) => (msgs) => {
    for (const r of msgs) {
      const m = parse(r); if (!m?.good || m.kind !== kind) continue;
      if (foreign(m)) { toast(`This program has waves the ${T.name} has not: it is from a ${T.other}. Import it into the Head Library, which translates it.`, 'warn', 9000); return null; }
      return Uint8Array.from(m.data);
    }
    return null;
  };
  const refused = (m) => { if (m?.fn === FN.error && !storeWatched()) toast(`The ${T.name} did not take it. Is Memory Protect off (GLOBAL, page ${T.protectPage})?`, 'warn', 6000); };

  // ---------------------------------------------------------------- program
  const select = (n, ctx) => [[0xb0 | ch(ctx), 0, 0], [0xb0 | ch(ctx), 32, Math.floor(n / 100)], [0xc0 | ch(ctx), (n % 100) + 1]].map((x) => Uint8Array.from(x));
  const sendProgram = (d, ctx) => [M.edit(ch(ctx), d)];
  const wireValue = (p, v) => (p.id === 7 && p.sub === 8 ? v - 2 : v); // Formant Shift counts from -2 in a message
  const banks = range(T.programs / 100, (b) => [b, `${progLabel(100 * b)}-${progLabel(100 * b + 99)}`]);
  const eg = (ps) => { const k = (s) => ps.find((p) => p.label === s)?.key; return { keys: { attack: k('Attack'), decay: k('Decay'), sustain: k('Sustain'), release: k('Release') } }; };
  const part = (key, label, section, re = /./) => ({ key, label, test: (p) => p.section === section && re.test(p.group) });
  const program = {
    key: 'program', page: 'Program', label: 'Program', icon: '◆', size: T.size.program, cols: 3, autoLoad: true, params: P.PROGRAM, sections: P.SECTIONS, init: () => P.initProgram(),
    note: `Changes play at once; Store keeps them. A .syx file is taken as a ${T.name}'s; import one of a ${T.other} into the Head Library, which translates it.`,
    groupInfo: {
      'Filter EG': { envelope: eg, note: 'EG1. It moves the cutoff by EG1 Int.' }, 'Amp EG': { envelope: eg, note: 'EG2. The volume of the timbre.' }, 'Virtual Patches': { wide: true },
      'Formant Hold': { wide: true, note: 'The levels the vocoder keeps with E.F. Sens at Hold.' },
      'Arpeggio Steps': { note: 'On: the step plays; Off: a rest. Last Step sets where the pattern starts again.', steps: { lanes: { '': 'Play' }, end: 'a_9' } },
    },
    generator: {
      parts: [
        ...[1, 2].flatMap((t) => [part(`o${t}`, `Timbre ${'AB'[t - 1]} oscillators`, `t${t}`, /Osc|Mixer|Pitch|Voice/), part(`f${t}`, `Timbre ${'AB'[t - 1]} filter, amp`, `t${t}`, /^(Filter|Amp|LFO)/), part(`p${t}`, `Timbre ${'AB'[t - 1]} patches`, `t${t}`, /Virtual/)]),
        part('fx', 'Effects', 'fx'), part('voc', 'Vocoder', 'vocoder'), part('arp', 'Arpeggiator', 'arp'),
      ],
      exclude: (p) => p.section === 'common' || p.whole || p.label === 'MIDI Channel',
    },
    name: (d) => P.nameAt(d), setName: (d, n) => P.setName(d, n), nameField: { ...P.nameField, send: (d, ctx, was) => changedAt(d, was, 0, 12).map((i) => M.change(ch(ctx), 0, i, d[i])) },
    fetch: (api) => inTurn(() => readEdit(api)),
    sendParam: (p, v, d, ctx) => (p.whole ? sendProgram(d, ctx) : [M.change(ch(ctx), p.id, p.sub, wireValue(p, v)), ...(p.alsoSend?.(d) ?? []).map(([sub, x]) => M.change(ch(ctx), p.id, sub, x))]),
    receive: (raw, d) => {
      const m = parse(raw); if (!m?.good) return null;
      refused(m);
      if (m.fn === FN.edit) return m.data;
      if (m.fn !== FN.change) return null;
      const x = Uint8Array.from(d), p = applyChange(P, x, m.id, m.sub, m.value);
      return p || (m.id === 0 && m.sub < 12) ? x : null;
    },
    sendAll: { label: 'Send', title: 'Send the whole program to the edit buffer; nothing is stored', build: sendProgram },
    toSyx: (d, ctx) => M.edit(ch(ctx), d), fromSyx: firstOf('program'),
    actions: [{ label: 'Init', title: 'A plain program; nothing is stored', run: (api) => { const d = P.initProgram(); api.setData(d); api.send(sendProgram(d, api.ctx)); } }],
    multi: {
      page: 'MIDI channels', label: 'Timbres', count: 2, section: (i) => `t${i + 1}`, partLabel: (i) => `Timbre ${'AB'[i]}`, on: (i, d) => i === 0 || d[P.AT.voiceMode] > 0,
      columns: [{ label: 'MIDI channel', params: ['MIDI Channel'] }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }],
      note: 'Timbre A plays on the Global Channel (Global page). Timbre B plays with Voice Mode Layer or Split, on its own channel or, with Global, on that of timbre A. Store the program to keep it.',
    },
    slots: {
      label: 'Programs', banks, count: 100, slotLabel: (b, i) => progLabel(inBank(b, i)), name: (d) => P.nameAt(d), writable: () => true,
      scanBank: (api, b, onName) => inTurn(async () => { for (let i = 0; i < 100; i++) onName(i, P.nameAt(await readProgram(api, inBank(b, i)))); }),
      recall: (b, i, ctx) => select(inBank(b, i), ctx),
      fetch: (api, b, i) => inTurn(async () => { const n = inBank(b, i), d = await readProgram(api, n); api.send([...select(n, api.ctx), M.edit(ch(api.ctx), d)]); return d; }),
      store: (b, i, ctx, d) => [M.program(ch(ctx), inBank(b, i), d)],
      stored: (api, b, i, d) => inTurn(async () => same(await readProgram(api, inBank(b, i)), d)),
    },
    toCommon: Tr.toCommon, fromCommon: Tr.fromCommon,
  };

  // ---------------------------------------------------------------- global
  const unlocked = (d) => { const x = Uint8Array.from(d); x[P.protectAt] = 0; return x; }; // it is taken only while Protect is off: it stays off
  const globalObj = {
    key: 'global', page: 'Global', label: 'Global', icon: '⚙', size: T.size.global, cols: 3, autoLoad: true, mainlib: false, notLive: true, noName: true, generator: false, params: P.GLOBAL, sections: P.GLOBAL_SECTIONS, init: () => P.initGlobal(), namesFrom: 'program',
    note: 'Changes stay here until Send writes them into the unit (Memory Protect off).',
    groupInfo: {
      'Control Changes': { wide: true, note: 'The control change each knob and switch sends and follows. EQ High and Low Gain are knobs only: no program holds them.' }, 'User Key Tune': { note: 'Cents of each key, the same in every octave.' },
      Favorites: { wide: true, note: 'The programs of the category and favorite buttons. Read the names on the Program page to see them here.' },
    },
    fetch: (api) => inTurn(() => readGlobal(api)),
    sendAll: { label: 'Send', title: 'Write the global settings into the unit', build: (d, ctx) => [M.global(ch(ctx), unlocked(d))] },
    toSyx: (d, ctx) => M.global(ch(ctx), d), fromSyx: firstOf('global'),
    receive: (raw) => { const m = parse(raw); refused(m); return m?.good && m.fn === FN.global ? m.data : null; },
  };

  // ---------------------------------------------------------------- files, dumps, texts
  const libraryItems = (msgs) => msgs.map((r, i) => {
    const m = parse(r); if (!m?.good || !m.data) return { key: `${i}`, label: m ? `${T.name} ${describeOf(m)}` : `Message ${i + 1}`, name: '', msgs: [r] };
    if (foreign(m)) return { key: `${i}`, label: `Program with waves the ${T.name} has not`, name: P.nameAt(m.data), msgs: [r] };
    if (m.kind === 'global') return { key: `${i}`, label: 'Global settings', name: '', object: 'global', data: m.data, msgs: [r] };
    return { key: `${i}`, label: m.n === undefined ? 'Program (edit buffer)' : `Program ${progLabel(m.n)}`, name: P.nameAt(m.data), object: 'program', data: m.data, msgs: [r] };
  });
  const TEXT = {
    [FN.editReq]: () => 'request edit buffer', [FN.programReq]: (m) => `request program ${progLabel(m.n)}`, [FN.globalReq]: () => 'request global settings',
    [FN.edit]: (m) => `program "${P.nameAt(m.data)}"`, [FN.program]: (m) => `program ${progLabel(m.n)} "${P.nameAt(m.data)}"`, [FN.global]: () => 'global settings', [FN.write]: (m) => `store program ${progLabel(m.n)}`,
    [FN.written]: () => 'stored', [FN.writeError]: () => 'not stored', [FN.ok]: () => 'received', [FN.error]: () => 'refused', [FN.format]: () => 'not understood',
  };
  function describeOf(m) {
    if (!m.good) return 'damaged message';
    if (m.fn !== FN.change) return TEXT[m.fn]?.(m) ?? 'message';
    if (m.id === 0 && m.sub < 12) return `name character ${m.sub + 1} = "${String.fromCharCode(m.value)}"`;
    const p = P.IDS.get(`${m.id}/${m.sub}`), v = p?.id === 7 && p.sub === 8 ? m.value + 2 : m.value;
    return p ? `${P.SECTIONS.find((s) => s.key === p.section).label} ${p.group}: ${p.label} = ${p.dynamic && !p.options && !p.format ? v : formatParam(p, v)}` : `change ${m.id.toString(16)} ${m.sub.toString(16)} = ${m.value}`;
  }
  const isMsg = (raw) => !!parse(raw);
  const step = (entry, label, bytes, ok, size) => ({ entry, label, group: entry, bytes: (ctx) => bytes(ch(ctx)), accept: (raw) => { const m = parse(raw); return !!m?.good && ok(m); }, expect: 1, retry: 2, timeout: 2500, seconds: 0.05 + wire(size) * 0.00032 });
  const request = (label, make) => ({ label, bytes: (ctx) => make(ch(ctx)) });

  return {
    unitSetup: T.unitSetup, coverage: T.coverage, unitName: T.name,
    // a program takes the unit about 0.3 s; changes at the speed of a MIDI cable (5 ms each) are all taken, faster ones over USB are not tried
    gapAfter: (b) => { const fn = parse(b)?.fn; return DUMPS.has(fn) ? 400 : fn === FN.change ? 5 : 0; },
    simulate: () => kingSim(T, P),
    sysex: { manufacturer: [0x42], model: PRODUCT, deviceIdDefault: 0 },
    describe: (raw) => { const m = parse(raw); return m ? `${T.name} ${describeOf(m)}` : null; }, recognise: isMsg, isOwn: isMsg, refusal: korgRefusal((raw) => parse(raw)?.fn, { [FN.error]: `data load error; look at Memory Protect (GLOBAL, page ${T.protectPage})` }),
    // a program does not say which of the two units it is from; only waves the shorter list has not decide (a tie: the first of them, or the device the user names)
    prefer: (msgs) => (msgs.some((r) => foreign(parse(r))) ? 0 : 1), ...(T.ports ? { ports: T.ports } : {}), isRequest: (raw) => REQUESTS.has(parse(raw)?.fn),
    identity, describeIdentity: (raw) => (identity(raw) ? `Korg ${T.name} (OS ${raw[10]}.${String(raw[11]).padStart(2, '0')})` : null), libraryItems,
    rewriteOnSend: (x, ctx) => { const m = parse(x); if (!m || m.ch === ch(ctx)) return null; const y = Uint8Array.from(x); y[2] = 0x30 | ch(ctx); return [y]; },
    skipOnSend: (x) => { const m = parse(x); return !m ? null : ANSWERS.has(m.fn) ? `answers of the ${T.name} (not data it takes)` : REQUESTS.has(m.fn) ? `requests (they ask the ${T.name} for data)` : DUMPS.has(m.fn) && !m.good ? 'incomplete dumps' : foreign(m) ? `programs with waves the ${T.name} has not` : null; },
    awaitOnSend: (b) => (DUMPS.has(parse(b)?.fn) ? { timeout: 4000, answer: (raw) => [FN.ok, FN.error, FN.format].includes(parse(raw)?.fn), ok: (raw) => parse(raw)?.fn === FN.ok } : null),
    objects: [program, globalObj],
    requests: [request('Program edit buffer', M.editReq), request('Global settings', M.globalReq)],
    fullDump: [
      step('Global settings', 'Global settings', M.globalReq, (m) => m.fn === FN.global, T.size.global),
      ...range(T.programs, (n) => step(`Programs ${banks[Math.floor(n / 100)][1]}`, `Program ${progLabel(n)}`, (c) => M.programReq(c, n), (m) => m.fn === FN.program && m.n === n, T.size.program)),
    ],
    _king: { T, P, parse },
  };
}
