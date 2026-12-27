// Korg CX-3 (2000) and BX-3: 64 normal and 64 EX programs of an organ with drawbars, the global settings. One system program runs in both.
//
// What shapes it (their own program in an emulator, docs/devices/korg-cx3.md):
//   no message changes one setting: a change sends the whole program (153 bytes) to what plays; the unit answers each one;
//   drawbars that come in a program are heard only once the drawbar preset is selected, with a controller (useDrawbars);
//   it sends its panel as controllers, with numbers of the user's choice in the global settings (fromPanel); its dump holds the program as loaded;
//   normal programs can be stored in A-1 to H-8 only, EX programs in EA-1 to EH-8 only: it refuses the rest;
//   there is no message for one stored program: a list or a copy reads all 128 (six seconds);
//   the global settings hold the calibration of the expression pedal: they go out only after a read, with the unit's own (globalOut).
import * as P from './korg-cx3-params.js';
import { keepBefore } from './korg-logue-keep.js';
import { programToCommon, programFromCommon } from './korg-cx3-translate.js';
import { cx3Sim } from './korg-cx3-sim.js';
import { toast } from '../../core/ui/dom.js';

const { M, FN, AT, GL, fnOf, is, nameOf, slotName, upTo } = P, BANKS = [[0, 'Normal A to H'], [1, 'EX A to H']], HALF = 64;
const states = new WeakMap(), nowhere = {};
/** sel: the drawbars in use, upper and lower (0 the preset, null not known). mark: the unit went to another program. pedal: the calibration of its expression pedal. */
const stateOf = (ctx) => { const k = ctx?.data ?? nowhere; if (!states.has(k)) states.set(k, { sel: [null, null], mark: false, pedal: null }); return states.get(k); };
const globalOf = (x) => ((x?.loadedKeys ?? x?.loaded)?.has?.('global') ? (x.objectData ?? x.data)?.global : null) ?? null;
const ask = (api, bytes, fn, decode) => api.request(bytes, is(fn), decode);
/** The long dumps: six seconds on the wire. */
const askLong = async (api, bytes, fn, decode) => { const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => fnOf(raw) === fn, timeout: 15000 }); return decode(r.raw ?? r); };
const readProgram = (api) => ask(api, M.askProgram(api.ctx), FN.program, P.programOf);
const PEDAL = [[0xcc, 0xcf], [0xd6, 0xdb]], keepPedal = (ctx, d) => { stateOf(ctx).pedal = PEDAL.map(([a, b]) => d.slice(a, b)); return d; };
const readGlobal = async (api) => keepPedal(api.ctx, await ask(api, M.askGlobal(api.ctx), FN.global, P.bodyOf));
/** The settings with this unit's own pedal calibration; null before a read. */
const globalOut = (ctx, d) => { const { pedal } = stateOf(ctx); if (!pedal) return null; const e = Uint8Array.from(d); PEDAL.forEach(([a], i) => e.set(pedal[i], a)); return M.global(ctx, e); };
const FIRST = 'Read the global settings first (Get from device): they hold the calibration of the expression pedal.';
const readAll = (api) => askLong(api, M.askPrograms(api.ctx), FN.programs, (b) => P.programsIn(P.bodyOf(b)));
const send = (ctx, d) => { stateOf(ctx).mark = false; return M.program(ctx, d); };
const DRAWBARS = (p) => p.control === 'drawbar' || ['mode', 'exType'].includes(p.key);
/** After a program: the preset drawbars selected for both keyboards. The unit takes new drawbars into the sound only then. */
function useDrawbars(ctx) {
  const s = stateOf(ctx), g = globalOf(ctx) ?? P.initGlobal(); s.sel = [0, 0];
  return [0, 1].map((i) => g[GL.cc + i]).filter((cc) => cc !== 96).map((cc) => M.cc(ctx, cc, 0));
}
const whole = (ctx, d) => [send(ctx, d), ...useDrawbars(ctx)];
/** The program change that selects program n, or null: switched off on the unit, or another program has its number. */
export function changeFor(g, n) { if (!g) return n; if (g[GL.rxProgram]) return null; if (g[GL.mapper]) return n; const k = g[GL.map + n]; return g.subarray(GL.map, GL.map + P.PROGRAMS).indexOf(k) === n ? k : null; }
/** Selects a program on the unit and reads it, or takes it from the memory and sends it. */
async function goTo(api, n) {
  const g = globalOf(api.g) ?? await readGlobal(api).then((d) => { api.g.setObjectData?.('global', d, { fromUnit: true }); return d; }), k = changeFor(g, n);
  if (k === null) { const d = (await readAll(api))[n]; await ask(api, send(api.ctx, d), FN.done, () => true); for (const m of useDrawbars(api.ctx)) await api.g.client.send(Uint8Array.from(m)); return d; }
  await api.g.client.send(Uint8Array.from(M.select(api.ctx, k))); stateOf(api.ctx).mark = false; return readProgram(api);
}

export function organ(T) {
  const cx = T.keys === 1, PARAMS = P.PROGRAM_PARAMS[cx ? 'cx' : 'bx'], GPARAMS = P.GLOBAL_PARAMS[cx ? 'cx' : 'bx'];
  const groups = (ps) => [...new Set(ps.map((p) => p.group))].map((group) => ({ group, ...(['Upper', 'Lower', 'EX drawbars', 'EX percussion', 'Tone wheels', 'Percussion'].includes(group) ? { wide: true } : {}) }));
  const program = {
    key: 'program', page: 'Program', icon: '♫', label: 'Program', size: P.PROGRAM, init: () => P.initProgram(), params: PARAMS, cols: 2, autoLoad: true, name: nameOf, category: () => 'organ',
    sections: [{ key: 'sound', label: 'Sound' }, { key: 'effects', label: 'Effects' }, { key: 'control', label: 'Controllers' }], layout: groups(PARAMS),
    nameField: { length: P.NAME, get: nameOf, set: P.withName, allow: (c) => c >= 32 && c < 127, help: 'Up to 12 characters: letters, digits and signs.', send: (d, ctx) => send(ctx, d) },
    note: 'What plays now: changes are heard at once. Store keeps them.',
    groupInfo: { Upper: { note: 'In EX programs: drawbar 1 of the panel.' }, Lower: { note: cx ? 'Below the split point, and for notes on the lower MIDI channel.' : 'The lower keyboard.' }, 'EX percussion': { note: 'Drawbars 5 to 9 of drawbar 2.' } },
    fetch: async (api) => { const d = await readProgram(api); stateOf(api.ctx).mark = false; return d; },
    sendParam: (p, _v, d, ctx) => (DRAWBARS(p) ? Object.assign(whole(ctx, d), { sendKey: 'program:bars' }) : Object.assign([send(ctx, d)], { sendKey: 'program:all' })), // no message changes one setting
    sendAll: { label: 'Send program', title: 'Send the whole program (heard at once, not stored)', memory: false, build: (d, ctx) => whole(ctx, d) },
    toSyx: (d, ctx) => M.program(ctx, d), fromSyx: (msgs) => { const m = msgs.find(is(FN.program)); return m ? P.programOf(m) : null; },
    receive: (raw, d, ctx) => {
      const s = stateOf(ctx); if ((raw[0] & 0xf0) === 0xc0) { s.mark = true; s.sel = [null, null]; return null; }
      if (fnOf(raw) === FN.program) { s.mark = false; return P.programOf(raw); }
      return d ? P.fromPanel(raw, d, globalOf(ctx), s.sel) : null;
    },
    badge: (g) => (stateOf(g.ctx).mark ? { text: 'Read again', kind: 'warn', title: 'Another program was selected on the unit. Get from device reads it.' } : null),
    actions: [{ label: 'Init', title: 'A plain organ to start from (not sent until you change something or press Send)', run: (api) => api.setData(P.initProgram('Init', api.data ? P.isEx(api.data) : false)) }],
    generator: { exclude: ['Pedals', 'Pedal ranges', 'Split'] },
    slots: {
      label: 'Programs', banks: BANKS, count: HALF, slotLabel: (b, i) => slotName(HALF * Number(b) + i), name: nameOf, namesOnOpen: false, needs: ['sysex', 'reply'], recallNeeds: ['sysex', 'reply'], storeNeeds: ['sysex'],
      note: 'The unit sends all programs at once: names take six seconds. Normal programs belong in the first list, EX programs in the second.',
      play: (api, b, i) => goTo(api, HALF * Number(b) + i).then((d) => { api.g.setObjectData('program', d, { fromUnit: true }); }), fetch: (api, b, i) => goTo(api, HALF * Number(b) + i),
      scanBank: async (api, b, onName) => (await readAll(api)).forEach((d, n) => (n >> 6 === Number(b) ? onName(n & 63, nameOf(d)) : api.g.setSlotName?.('program', n >> 6, n & 63, nameOf(d)))),
      storeQuestion: (b, i, _ctx, d) => (P.isEx(d) === (Number(b) === 1) ? `Store into ${slotName(HALF * Number(b) + i)}? This replaces the program there.` : `${slotName(HALF * Number(b) + i)} takes ${Number(b) ? 'EX' : 'normal'} programs only and this is ${P.isEx(d) ? 'an EX' : 'a normal'} program: the unit will refuse it. Try anyway?`),
      store: (b, i, ctx, d) => Object.assign([send(ctx, d), M.write(ctx, HALF * Number(b) + i)], { sendKey: null }),
    },
    toCommon: programToCommon, fromCommon: programFromCommon,
  };
  const SECTIONS = [{ key: 'general', label: 'General' }, { key: 'midi', label: 'MIDI' }, { key: 'upper', label: 'Upper' }, { key: 'lower', label: 'Lower' }, { key: 'cc', label: 'Controllers' }, { key: 'ex', label: 'EX drawbars' }, { key: 'map', label: 'Program mapper' }];
  const global = {
    key: 'global', page: 'Global', icon: '☰', label: 'Global settings', size: P.GLOBAL, init: P.initGlobal, params: GPARAMS, sections: SECTIONS, layout: groups(GPARAMS), cols: 3, autoLoad: true, mainlib: false, name: () => '', category: () => 'none', namesFrom: ['program'],
    note: 'For the whole unit. A change is stored at once.', groupInfo: { 'Type 1': { note: "The pitches of the four EX drawbars, for programs with ExDrawbar Type 1. In semitones above the 1' drawbar." } },
    fetch: readGlobal,
    sendParam: (_p, _v, d, ctx) => { const m = globalOut(ctx, d); if (!m) { toast(`Not sent. ${FIRST}`, 'warn', 5000); return null; } return Object.assign([m], { sendKey: 'global:all' }); },
    sendAll: { label: 'Send settings', title: 'Send all global settings (stored at once)', memory: true, build: (d, ctx) => { const m = globalOut(ctx, d); if (!m) throw new Error(FIRST); return [m]; } },
    toSyx: (d, ctx) => M.global(ctx, d), fromSyx: (msgs) => { const m = msgs.find(is(FN.global)); return m ? P.bodyOf(m) : null; }, receive: (raw, _d, ctx) => (fnOf(raw) === FN.global ? keepPedal(ctx, P.bodyOf(raw)) : null),
    multi: { page: 'MIDI channels', label: 'Parts', count: 2, section: (i) => ['upper', 'lower'][i], partLabel: (i) => ['Upper', 'Lower'][i], on: () => true, columns: [{ label: 'Rx ch', params: ['Rx ch'], role: 'channel' }, { label: 'Tx ch', params: ['Tx ch'] }, { label: '2nd ch', params: ['2nd ch'] }], channels: upTo(16).map((v) => [v, String(v + 1)]), note: 'Notes on the upper channel play the upper drawbars, notes on the lower channel the lower ones.' },
  };

  function describe(raw) {
    const fn = fnOf(raw); if (fn === null) return P.isOurs(raw) ? `${T.name} message` : null;
    return { [FN.askGlobal]: 'request the global settings', [FN.askAll]: 'request all programs and global settings', [FN.askProgram]: 'request the program that plays', [FN.askPrograms]: 'request all programs', [FN.write]: `store as ${slotName(raw[6] & 127)}`, [FN.program]: `program ${fn === FN.program ? nameOf(P.programOf(raw)) : ''}`.trim(),
      [FN.programs]: 'all programs', [FN.all]: 'all programs and global settings', [FN.global]: 'global settings', [FN.written]: 'stored', [FN.refused]: 'store refused', [FN.done]: 'done', [FN.error]: 'refused' }[fn];
  }
  const programItem = (ctx, m, n, data) => ({ key: `m${m}p${n}`, label: slotName(n), name: nameOf(data), object: 'program', data, msgs: [M.program(ctx, data), M.write(ctx, n)] });
  const libraryItems = (msgs) => msgs.flatMap((raw, m) => {
    const ctx = { channel: raw[2] & 15 }, next = msgs[m + 1];
    switch (fnOf(raw)) {
      case FN.programs: return P.programsIn(P.bodyOf(raw)).map((d, n) => programItem(ctx, m, n, d));
      case FN.all: { const d = P.bodyOf(raw), g = d.slice(-P.GLOBAL); return [...P.programsIn(d).map((x, n) => programItem(ctx, m, n, x)), { key: `m${m}g`, label: 'Global settings', name: '', object: 'global', data: g, msgs: [M.global(ctx, g)] }]; }
      case FN.program: { const data = P.programOf(raw), to = next && fnOf(next) === FN.write ? next : null; return [{ key: `m${m}`, label: to ? slotName(to[6]) : 'Program', name: nameOf(data), object: 'program', data, msgs: [Uint8Array.from(raw), ...(to ? [Uint8Array.from(to)] : [])] }]; }
      case FN.global: return [{ key: `m${m}`, label: 'Global settings', name: '', object: 'global', data: P.bodyOf(raw), msgs: [Uint8Array.from(raw)] }];
      default: return [];
    }
  });
  const BIG = [FN.programs, FN.all], one = 'All programs and global settings';
  return {
    simulate: () => cx3Sim(), deviceIds: ['korg-cx3', 'korg-bx3'],
    coverage: `Edits everything in a ${T.name}, live: ${PARAMS.length} settings and the name of a program, normal and EX, and the ${GPARAMS.length} global settings. Reads, stores and dumps all 128 programs. The panel moves the controls here. Checked with its own system program 2.00 in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x42], model: P.MODEL }, deviceId: false, recognise: (raw) => fnOf(raw) !== null, isOwn: P.isOurs, isRequest: is(FN.askGlobal, FN.askAll, FN.askProgram, FN.askPrograms),
    unitSetup: [
      { name: 'MIDI Rx Sys Exc', value: 'Ena', where: '[GLOBAL], then PROGRAM [4]', need: 'everything this editor reads and sends.', required: true },
      { name: 'MIDI Global ch', value: 'the channel selected here', where: '[GLOBAL], then PROGRAM [2]', need: 'every message.', required: true },
      { name: 'MIDI Rx C.Change, Tx C.Change', value: 'Ena', where: '[GLOBAL], then PROGRAM [4]', need: 'hearing the drawbars, seeing the panel move here.' },
      { name: 'MIDI Rx Prg Chng', value: 'Ena', where: '[GLOBAL], then PROGRAM [4]', need: 'selecting programs without the long read.' },
    ],
    // it works a program off in 5 ms and a store in 0.14 s, then writes its memory; Korg gives 1 s for one program or the settings, 7 s for all
    gapAfter: (raw) => ((raw[0] & 0xf0) === 0xc0 ? 100 : { [FN.program]: 20, [FN.write]: 1000, [FN.global]: 300 }[fnOf(raw)] ?? 0),
    awaitOnSend: (raw) => { const fn = fnOf(raw), w = fn === FN.write; return w || [FN.program, FN.global, ...BIG].includes(fn) ? { answer: is(w ? FN.written : FN.done, FN.refused, FN.error), ok: is(w ? FN.written : FN.done), timeout: BIG.includes(fn) ? 15000 : 4000 } : null; },
    refusal: (raw) => ({ [FN.refused]: 'normal programs go in A-1 to H-8 only, EX programs in EA-1 to EH-8 only', [FN.error]: 'it could not use the data' }[fnOf(raw)] ?? null),
    skipOnSend: (raw) => {
      if (raw[0] !== 0xf0) return null; if (raw[1] !== 0x42) return null;
      if (raw[3] !== P.MODEL) return `not for the ${T.name}`; return fnOf(raw) === null || [FN.written, FN.refused, FN.done, FN.error].includes(raw[4]) ? 'not a program or settings: it could be part of a system update' : null;
    },
    rewriteOnSend: (raw, ctx) => {
      switch (fnOf(raw)) {
        case FN.program: return whole(ctx, P.programOf(raw)); case FN.write: return raw[6] < P.PROGRAMS ? [M.write(ctx, raw[6])] : null;
        case FN.programs: return [M.programs(ctx, P.bodyOf(raw))]; case FN.global: return [M.global(ctx, P.bodyOf(raw))]; case FN.all: return [M.all(ctx, P.bodyOf(raw))]; default: return null;
      }
    },
    sendQuestion: (msgs) => {
      const w = msgs.filter(is(FN.write)).map((b) => slotName(b[6])), all = msgs.some(is(...BIG)), set = msgs.some(is(FN.global, FN.all));
      const what = [all ? 'all 128 programs' : w.length ? `program${w.length > 1 ? 's' : ''} ${w.length > 6 ? `${w[0]} to ${w.at(-1)} (${w.length})` : w.join(', ')}` : '', set ? 'the global settings, with the calibration of the expression pedal' : ''].filter(Boolean);
      return what.length ? `This replaces ${what.join(' and ')} of the ${T.name}. Go on?` : null;
    },
    beforeWrite: keepBefore({ name: T.name, count: P.PROGRAMS, storesIn: (msgs) => (msgs.some(is(...BIG)) ? upTo(P.PROGRAMS) : msgs.filter(is(FN.write)).map((b) => b[6])), label: slotName, message: (ctx, n, d) => [...M.program(ctx, d), ...M.write(ctx, n)],
      read: async (api, n) => { const s = stateOf(api.ctx); if (!s.copy || Date.now() - s.copy.at > 5000) s.copy = { at: Date.now(), list: await readAll(api) }; s.copy.at = Date.now(); return s.copy.list[n]; } }),
    describe, libraryItems, objects: [program, global],
    requests: [{ label: one, bytes: (ctx) => M.askAll(ctx) }, { label: 'All programs', bytes: (ctx) => M.askPrograms(ctx) }, { label: 'Program that plays', bytes: (ctx) => M.askProgram(ctx) }, { label: 'Global settings', bytes: (ctx) => M.askGlobal(ctx) }],
    fullDump: [{ request: one, entry: 'Programs and settings', expect: 1, accept: is(FN.all), timeout: 15000, seconds: 6.2 }],
    panelDump: { text: '[GLOBAL], then PROGRAM [7], page Dump: Dump All Prog + Global', quiet: 3000, expect: 1 },
    midiNotes: [
      `Notes on the upper and the lower channel play the upper and the lower drawbars. The ${T.name} has no velocity.`,
      'Program change 0-127 on the global channel selects a program, through the program mapper: 0-63 are A-1 to H-8, 64-127 EA-1 to EH-8.',
      'Every drawbar and key of the panel has a controller; the page Global, Controllers, gives the numbers. Drawbars take steps of 14, keys turn on at 64.',
      'Bank select has no effect. Pitch bend and controller 1 work on the global channel.',
      'The CX-3 and the BX-3 answer an identity request alike: pick the model by hand.',
    ],
    _test: { program, global, stateOf, changeFor },
  };
}
