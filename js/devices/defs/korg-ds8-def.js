// The editor of the DS-8 (1986) and the 707 (1987): 100 programs of an FM synthesizer laid out like an analog one, 10 combinations.
// ds8Device(T) makes the definition. T: id, name, model byte, P (settings, memory formats and messages: korg-ds8-params.js or
// korg-707-params.js), leave (the modes to go through to reach Program mode from any other), where (its panel's names), sim (how its
// modes behave), controllers, sliders and hangs (for its notes), sister (the other model's sounds, korg-ds8-translate.js).
//
// What shapes it (its own system program in an emulator, docs/devices/korg-ds8.md):
//   every message belongs to a mode of the unit: single changes to Voice Parameter mode, whole programs to Program mode with the
//   keyboard on Single, combinations to Combination mode. The editor chooses the mode and remembers it (stateOf);
//   a message in the wrong mode leaves the unit refusing everything until it is cleared (M.clear, the start of `ready`);
//   it can miss a byte while it works on the last message, and the DS-8 has a race that loses one message in a thousand or hangs it: hence GAP;
//   EXCLUSIVE is off after every power-on; with it on, the unit reports its mode, its edits and the program chosen.
import * as DS8 from './korg-ds8-params.js';
import { writeParam, formatParam, readParam } from '../../core/model/memmap.js';
import { ds8Sim } from './korg-ds8-sim.js';
import { translators } from './korg-ds8-translate.js';

const { PROGRAMS, COMBIS, progName, nameOf, sameSound } = DS8, upTo = (n) => Array.from({ length: n }, (_, i) => i);
const eg = (e) => ({ envelope: { keys: { attack: `${e}A`, decay: `${e}D`, sustain: `${e}S`, release: `${e}R` } } });
const GAP = { 0x7f: 20, 0x4e: 120, 0x4a: 150, 0x40: 70, 0x41: 60, 0x49: 250, 0x11: 60, 0x1a: 60, 0x4c: 100, 0x4d: 60 };

export function ds8Device(T) {
  const { name, where: W } = T, P = T.P ?? DS8, { G, PARAMS, COMBI_PARAMS, KBD, AT } = P, X = P.messages(T.model), { M, isOurs, fnOf, isDump, isCombi, isAll, isCombis, soundOf, combiOf } = X, TR = translators(T.id, name, P, T.sister);
  // the mode and keyboard mode the unit is in, as far as heard or sent here; null: not known. at: the setting its panel is on
  const states = new WeakMap(), nowhere = {};
  const stateOf = (ctx) => { const k = ctx?.data ?? nowhere; /* the app makes ctx anew each time, its data stays */ if (!states.has(k)) states.set(k, { mode: null, kbd: null, at: null, cleared: -1e9 }); return states.get(k); };
  const leave = (ctx) => T.leave.map((m) => M.mode(ctx, m)); // from any mode to Program mode; the edited sound stays
  /** Whatever the unit is doing: ready for a whole program. The sound it had is replaced by what follows. */
  const ready = (ctx) => { Object.assign(stateOf(ctx), { mode: P.PROGRAM_MODE, kbd: 0, cleared: performance.now() }); return [M.clear(ctx), ...leave(ctx), M.keyboard(ctx, 0)]; };
  const ready4 = (ctx) => { Object.assign(stateOf(ctx), { mode: P.COMBI_MODE, cleared: performance.now() }); return [M.clear(ctx), ...leave(ctx), M.mode(ctx, P.COMBI_MODE)]; };
  const whole = (ctx, d) => [...ready(ctx), M.dump(ctx, d)];
  const keep = (list) => Object.assign(list, { sendKey: null }); // a later change must not replace the change of mode
  /** Follow the unit by what it says; true when the message was about that. */
  const follow = (raw, ctx) => {
    const s = stateOf(ctx), fn = fnOf(raw);
    if (fn === 0x4e || fn === 0x42) { s.mode = raw[5]; s.at = null; } else if (fn === 0x4a || fn === 0x4b) s.kbd = raw[5];
    else if (fn === 0x24) { if (performance.now() - s.cleared > 1500) s.mode = s.kbd = null; } else return false;
    return true;
  };

  // ---------------------------------------------------------------- asking
  const refused = () => { throw new Error(`The ${name} refused. Is ${W.exclusive.name} on (${W.exclusive.where.toLowerCase()})?`); };
  const is = (...fns) => (raw) => fns.includes(fnOf(raw));
  const said = (api, bytes, ...fns) => api.request(bytes, is(...fns), (raw) => raw);
  let before = Promise.resolve();
  /** One read after the other: each depends on the mode the last one left. */
  const inTurn = (run) => { const mine = before.then(run); before = mine.catch(() => {}); return mine; };
  /** Into a mode, step by step with the unit's answers. Keyboard mode Single only when it is on another: choosing it reloads the program. */
  async function enter(api, mode) {
    const s = stateOf(api.ctx); s.cleared = performance.now(); s.mode = null;
    await said(api, M.clear(api.ctx), 0x24);
    const go = async (m) => { if (fnOf(await said(api, M.mode(api.ctx, m), 0x23, 0x24)) !== 0x23) refused(); };
    const now = await answer(api, M.askMode(api.ctx), 0x42, (raw) => raw[5]); // with EXCLUSIVE off it refuses here
    if (now !== mode) { if (now !== P.PROGRAM_MODE) for (const m of T.leave) await go(m); if (mode !== P.PROGRAM_MODE) await go(mode); } // Function mode and Combination mode are left for Program mode only
    if (mode === P.PROGRAM_MODE) {
      if ((await said(api, M.askKeyboard(api.ctx), 0x4b))[5]) await said(api, M.keyboard(api.ctx, 0), 0x23, 0x24);
      s.kbd = 0;
    }
    s.mode = mode;
  }
  const answer = async (api, bytes, fn, decode) => { const raw = await said(api, bytes, fn, 0x24); return fnOf(raw) === fn ? decode(raw) : refused(); };
  const all = (api) => answer(api, M.requestAll(api.ctx), 0x4c, X.programsOf), allCombis = (api) => answer(api, M.requestCombis(api.ctx), 0x4d, X.combisOf);

  // ---------------------------------------------------------------- program
  /** The value a panel key or the slider gives the setting the unit is on (controllers 96, 97 and 6). */
  const turned = (raw, d, s) => {
    if (s.mode !== P.VOICE_MODE || s.at === null || (raw[0] & 0xf0) !== 0xb0 || ![6, 96, 97].includes(raw[1])) return null;
    const p = P.paramNo(s.at, d); if (!p) return null;
    const top = P.topOf(p, d), was = p.key === 'fxMode' ? readParam(d, p) : d[p.offset];
    return put(p, d, raw[1] === 6 ? (raw[2] * (top + 1)) >> 7 : Math.max(0, Math.min(top, was + (raw[1] === 96 ? 1 : -1))));
  };
  const put = (p, d, v) => { const e = Uint8Array.from(d); if (p.key === 'fxMode') writeParam(e, p, v); else e[p.offset] = Math.min(v, P.topOf(p, e)); return e; };
  const program = {
    key: 'program', page: 'Program', icon: '◆', label: 'Program', size: P.SIZE, init: P.initProgram, autoLoad: true, params: PARAMS, cols: 3, name: nameOf,
    nameField: { length: 10, get: nameOf, set: P.withName, chars: String.fromCharCode(...upTo(95).map((i) => 32 + i)), help: 'Up to 10 characters: letters, digits and signs.', send: (d, ctx) => keep(whole(ctx, d)) },
    layout: ['pitch', 'wave1', 'wave2', 'pitchEg', 'teg1', 'teg2', 'assign', 'aeg1', 'aeg2', 'mg', 'vel', 'touch', 'joy', 'porta', 'fx', 'octave'].filter((k) => G[k]).map((k) => ({ group: G[k] })),
    groupInfo: {
      [G.pitchEg]: { envelope: { bipolar: true, start: 'pStart', times: ['pA', 'pD', 'pR'], levels: ['pAL', 0, 'pRL'], sustain: 1 } },
      [G.teg1]: eg('t1'), [G.teg2]: eg('t2'), [G.aeg1]: eg('a1'), [G.aeg2]: eg('a2'),
    },
    note: `Changes are heard at once. Store keeps them; choosing another program on the ${name} drops them.`,
    needs: ['sysex', 'reply'],
    fetch: (api) => inTurn(async () => { await enter(api, P.PROGRAM_MODE); return answer(api, M.request(api.ctx), 0x40, soundOf); }),
    sendParam: (p, _v, d, ctx) => {
      const s = stateOf(ctx), no = P.numberOf(p, d); if (no === null) return null;
      const one = M.value(ctx, no, p.key === 'fxMode' ? d[P.FX] : d[p.offset]), { mode, kbd } = s;
      if (mode === P.VOICE_MODE && kbd === 0) { s.at = no; return one; }
      const list = mode === null || kbd !== 0 ? [...whole(ctx, d), M.mode(ctx, P.VOICE_MODE)] : [...(mode === P.PROGRAM_MODE ? [] : leave(ctx)), M.mode(ctx, P.VOICE_MODE), one];
      s.mode = P.VOICE_MODE; s.at = no; return keep(list);
    },
    sendAll: { label: `Send to the ${name}`, title: 'Send the whole program (heard at once, not stored)', build: (d, ctx) => keep(whole(ctx, d)) },
    toSyx: (d, ctx) => M.dump(ctx, d),
    fromSyx: (msgs) => { const m = msgs.find(isDump); return m ? soundOf(m) : null; },
    receive: (raw, d, ctx) => {
      if (isDump(raw)) { Object.assign(stateOf(ctx), { mode: P.PROGRAM_MODE, kbd: 0 }); return soundOf(raw); }
      if (follow(raw, ctx)) return null;
      const s = stateOf(ctx);
      if (fnOf(raw) !== 0x41) return turned(raw, d, s);
      s.mode = P.VOICE_MODE; s.at = raw[5];
      const p = P.paramNo(raw[5], d); return p ? put(p, d, raw[6] | (raw[7] << 7)) : null;
    },
    actions: [{ label: 'Init', title: 'A plain sound to start from (not sent until you change something or press Send)', run: (api) => { Object.assign(stateOf(api.ctx), { mode: null }); api.setData(P.initProgram()); } }],
    generator: { shorter: 'time', discrete: ['pitch1', 'pitch2'] },
    slots: {
      label: 'Programs', banks: [[0, 'Internal']], count: PROGRAMS, slotLabel: (_b, i) => progName(i), name: nameOf, needs: ['sysex', 'reply'], storeNeeds: 'sysex',
      note: () => `Edit also chooses the program on the ${name}.`,
      recall: (_b, i, ctx) => keep([...ready(ctx), M.select(ctx, i)]),
      fetch: (api, _b, i) => inTurn(async () => { await enter(api, P.PROGRAM_MODE); api.send([M.select(api.ctx, i)]); return answer(api, M.request(api.ctx), 0x40, soundOf); }),
      scanBank: (api, _b, onName) => inTurn(async () => (await all(api)).forEach((d, i) => onName(i, nameOf(d)))),
      store: (_b, i, ctx, d) => keep([...whole(ctx, d), M.write(ctx, i)]),
      // read back: with the memory protected, the unit refuses
      stored: (api, _b, i, d) => inTurn(async () => {
        const kept = sameSound((await all(api))[i], P.tidy(d));
        if (!kept) api.toast?.(`Is ${W.protect.name} of the ${name} off (${W.protect.where.toLowerCase()})?`, 'warn', 6000);
        return kept;
      }),
    },
    toCommon: TR.toCommon, fromCommon: TR.fromCommon,
  };

  // ---------------------------------------------------------------- combination
  /** What a combination is, in a list: the unit keeps no names. */
  const combiWord = (d, names) => {
    const k = d[KBD] & 3, n = [1, 2, 2, 8][k], used = upTo(n).filter((i) => k < 3 || d[AT.voices + i]), at = (v) => (v < 128 ? names?.get?.(`0:${v}`)?.trim() || progName(v) : `Card ${progName(v - 128)}`);
    return `${P.KEYBOARD[k]}: ${used.slice(0, 3).map((i) => at(d[AT.program + i])).join(k === 2 ? ' | ' : ' + ')}${used.length > 3 ? ` + ${used.length - 3} more` : ''}`;
  };
  const wholeCombi = (ctx, d) => [...ready4(ctx), M.combi(ctx, d)];
  const combination = {
    key: 'combination', page: 'Combination', icon: '▦', label: 'Combination', size: P.COMBI_SIZE, init: P.initCombi, params: COMBI_PARAMS, cols: 3, name: () => '', namesFrom: ['program'],
    layout: ['Keyboard', 'Controllers', 'Modulation Generator', ...(AT.fx ? ['Multi Effect'] : []), ...upTo(8).map((i) => `Group ${i + 1}`)].map((group) => ({ group })),
    note: `Opening this page puts the ${name} in Combination mode. Read the program names on the Program page to see them here.`,
    needs: ['sysex', 'reply'],
    fetch: (api) => inTurn(async () => { await enter(api, P.COMBI_MODE); return answer(api, M.requestCombi(api.ctx), 0x49, combiOf); }),
    sendParam: (_p, _v, d, ctx) => (stateOf(ctx).mode === P.COMBI_MODE ? Object.assign([M.combi(ctx, d)], { sendKey: 'combination:all' }) : keep(wholeCombi(ctx, d))), // no message sets one value
    sendAll: { label: `Send to the ${name}`, title: 'Send the whole combination (heard at once, not stored)', build: (d, ctx) => keep(wholeCombi(ctx, d)) },
    toSyx: (d, ctx) => M.combi(ctx, d),
    fromSyx: (msgs) => { const m = msgs.find(isCombi); return m ? combiOf(m) : null; },
    receive: (raw, _d, ctx) => { if (isCombi(raw)) { stateOf(ctx).mode = P.COMBI_MODE; return combiOf(raw); } follow(raw, ctx); return null; },
    multi: {
      label: 'Groups', count: P.GROUPS, section: (i) => `g${i}`, partLabel: (i) => `Group ${i + 1}`, on: (i, d) => (d[KBD] & 3) === 3 && d[AT.voices + i] > 0,
      columns: [{ label: 'MIDI Channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Voices', params: ['Voices'] }, { label: 'Program', params: ['Program'], role: 'patch' }, ...(AT.volume ? [{ label: 'Volume', params: ['Volume'] }] : []), { label: 'Pan', params: ['Pan'] }],
      mode: { param: 'Mode', value: 3, note: 'The channels count in keyboard mode Multi only.', button: 'Switch to Multi' },
      note: 'The 8 voices are shared: lower one group before raising another.',
    },
    slots: {
      label: 'Combinations', banks: [[0, 'Internal']], count: COMBIS, slotLabel: (_b, i) => String(i), name: (d) => combiWord(d), needs: ['sysex', 'reply'], storeNeeds: 'sysex',
      note: () => 'Combinations have no names: the list shows the programs they play.',
      recall: (_b, i, ctx) => keep([...ready4(ctx), M.select(ctx, i)]),
      fetch: (api, _b, i) => inTurn(async () => { await enter(api, P.COMBI_MODE); api.send([M.select(api.ctx, i)]); return answer(api, M.requestCombi(api.ctx), 0x49, combiOf); }),
      scanBank: (api, _b, onName) => inTurn(async () => (await allCombis(api)).forEach((d, i) => onName(i, combiWord(d, api.ctx?.names?.program)))),
      store: (_b, i, ctx, d) => keep([...wholeCombi(ctx, d), M.writeCombi(ctx, i)]),
      stored: (api, _b, i, d) => inTurn(async () => {
        const kept = P.sameCombi((await allCombis(api))[i], d);
        if (!kept) api.toast?.(`Is ${W.protect.name} of the ${name} off (${W.protect.where.toLowerCase()})?`, 'warn', 6000);
        return kept;
      }),
    },
    toCommon: TR.combiToCommon, fromCommon: TR.combiFromCommon,
  };

  // ---------------------------------------------------------------- monitor texts, files, complete dump
  const ALL = P.BANK_COMBIS ? 'All programs and combinations' : 'All programs', ALL_COMBIS = 'All combinations';
  const MODES = ['Program', 'Voice Parameter', 'Combi Parameter', 'Function', 'Combination'];
  const describe = (raw) => {
    if (!isOurs(raw)) return null;
    const fn = fnOf(raw);
    if (fn === 0x41) { const v = raw[6] | (raw[7] << 7), p = P.paramNo(raw[5], P.initProgram()); return raw[5] > 120 && P.FX ? `Multi Effect value ${raw[5] - 120} = ${v}` : p ? `${p.group} ${p.label} = ${formatParam(p, v - (p.bias || 0))}` : raw[5] >= 112 ? 'Voice Name' : `value ${raw[5]} = ${v}`; }
    return { 0: `${name} is there`, 0x10: 'request the program being played', 0x11: `write into program ${progName(raw[5])}`, 0x12: 'request the mode', 0x19: 'request the combination', 0x1a: `write into combination ${raw[5]}`, 0x1b: 'request the keyboard mode',
      0x1c: `request ${ALL.toLowerCase()}`, 0x1d: 'request all combinations', 0x21: 'write done', 0x22: 'write refused', 0x23: 'done', 0x24: 'refused', 0x40: 'program', 0x42: `mode ${MODES[raw[5]] ?? raw[5]}`, 0x49: 'combination',
      0x4a: `keyboard mode ${P.KEYBOARD[raw[5]] ?? raw[5]}`, 0x4b: `keyboard mode ${P.KEYBOARD[raw[5]] ?? raw[5]}`, 0x4c: ALL.toLowerCase(), 0x4d: 'all combinations', 0x4e: `mode ${MODES[raw[5]] ?? raw[5]}`, 0x7f: 'clear' }[fn] ?? `${name} message`;
  };
  const libraryItems = (msgs) => msgs.flatMap((raw, m) => {
    const ctx = { channel: raw[2] & 15 }, fn = fnOf(raw), next = msgs[m + 1];
    const combis = (list) => list.map((data, i) => ({ key: `m${m}c${i}`, label: `Combination ${i}`, name: '', object: 'combination', data, msgs: [M.combi(ctx, data), M.writeCombi(ctx, i)] }));
    if (fn === 0x4c) return [...X.programsOf(raw).map((data, i) => ({ key: `m${m}p${i}`, label: `Program ${progName(i)}`, name: nameOf(data), object: 'program', data, msgs: [M.dump(ctx, data), M.write(ctx, i)] })), ...combis(X.combisIn(raw))];
    if (fn === 0x4d) return combis(X.combisOf(raw));
    const one = fn === 0x40 ? { object: 'program', data: soundOf(raw), write: 0x11, max: PROGRAMS, label: 'Program' } : fn === 0x49 ? { object: 'combination', data: combiOf(raw), write: 0x1a, max: COMBIS, label: 'Combination' } : null;
    if (!one) return [];
    const n = next && fnOf(next) === one.write && next[5] < one.max ? next[5] : null, sound = one.object === 'program';
    return [{ key: `m${m}`, label: n === null ? one.label : `${one.label} ${sound ? progName(n) : n}`, name: sound ? nameOf(one.data) : '', object: one.object, data: one.data, msgs: [sound ? M.dump(ctx, one.data) : M.combi(ctx, one.data), ...(n === null ? [] : [Uint8Array.from(next)])] }];
  });
  const goodWrite = (b) => (fnOf(b) === 0x11 && b[5] < PROGRAMS) || (fnOf(b) === 0x1a && b[5] < COMBIS);

  return {
    simulate: () => ds8Sim(X, P, T.sim),
    deviceIds: [T.id],
    coverage: `Edits all ${PARAMS.length} settings and the name of a program live, and every setting of a combination; reads and stores the 100 programs and 10 combinations. ${T.coverage} Checked against the unit's own system in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x42], model: T.model },
    deviceId: false, identity: false, // the messages carry the MIDI channel; it answers only Korg's own request
    recognise: (raw) => fnOf(raw) !== null,
    isOwn: isOurs, isRequest: (raw) => [0x10, 0x12, 0x19, 0x1b, 0x1c, 0x1d].includes(fnOf(raw)),
    unitSetup: [
      { ...W.exclusive, value: 'ON', required: true, need: 'everything but notes and program changes.', when: 'after every power-on', more: `The ${name} switches it off by itself at every power-on.` },
      { ...W.channel, value: 'the channel chosen here', required: true, need: 'every message.' },
      { ...W.protect, value: 'OFF', required: true, need: 'Store and sending banks.', when: 'only to store', more: 'With it on the unit refuses every store. Editing works.' },
      { ...W.program, value: 'ON', required: true, need: 'choosing programs.', more: 'It is on after power-on.' },
    ],
    gapAfter: (raw) => ((raw[0] & 0xf0) === 0xc0 ? 100 : GAP[fnOf(raw)] ?? 0),
    awaitOnSend: (raw) => {
      const fn = fnOf(raw), w = [0x11, 0x1a].includes(fn);
      if (fn === 0x7f) return { answer: is(0x24), ok: () => true, timeout: 1500 };
      return w || [0x40, 0x49, 0x4a, 0x4c, 0x4d, 0x4e].includes(fn) ? { answer: is(...(w ? [0x21, 0x22] : [0x23, 0x24])), ok: is(w ? 0x21 : 0x23), timeout: 3000 } : null;
    },
    skipOnSend: (raw) => {
      if (!isOurs(raw)) return null;
      const f = raw[4];
      if ((f === 0x11 || f === 0x1a) && !goodWrite(raw)) return 'write outside the memory';
      if ([0x40, 0x49, 0x4c, 0x4d].includes(f) && fnOf(raw) === null) return 'damaged dump';
      return f === 0x41 ? 'single change' : null; // it means a sound and a mode the unit is not in
    },
    // a file's messages are on the channel they were read on, may hold values that upset the unit, and need its mode
    rewriteOnSend: (raw, ctx) => {
      switch (fnOf(raw)) {
        case 0x40: return whole(ctx, soundOf(raw));
        case 0x49: return wholeCombi(ctx, combiOf(raw));
        case 0x4c: return [M.all(ctx, X.programsOf(raw), X.combisIn(raw))];
        case 0x4d: return [M.combis(ctx, X.combisOf(raw))];
        case 0x11: return goodWrite(raw) ? [M.write(ctx, raw[5])] : null;
        case 0x1a: return goodWrite(raw) ? [M.writeCombi(ctx, raw[5])] : null;
        default: return null;
      }
    },
    sendQuestion: (msgs) => {
      const p = msgs.filter((b) => fnOf(b) === 0x11).map((b) => progName(b[5])), c = msgs.filter((b) => fnOf(b) === 0x1a).map((b) => String(b[5])), few = (l) => (l.length > 6 ? `${l[0]} to ${l[l.length - 1]} (${l.length})` : l.join(', '));
      const what = [msgs.some(isAll) ? 'all 100 programs' : '', msgs.some((b) => isCombis(b) || (P.BANK_COMBIS && isAll(b))) ? 'all 10 combinations' : '', p.length ? `program${p.length > 1 ? 's' : ''} ${few(p)}` : '', c.length ? `combination${c.length > 1 ? 's' : ''} ${few(c)}` : ''].filter(Boolean);
      return what.length ? `This replaces ${what.join(' and ')} of the ${name}. Go on?` : null;
    },
    describe, libraryItems,
    objects: [program, combination],
    requests: [
      { label: ALL, bytes: (ctx) => M.requestAll(ctx) }, { label: ALL_COMBIS, bytes: (ctx) => M.requestCombis(ctx) },
      { label: 'Program being played', bytes: (ctx) => M.request(ctx) }, { label: 'Combination being played', bytes: (ctx) => M.requestCombi(ctx) },
    ],
    fullDump: [{ request: ALL, entry: P.BANK_COMBIS ? 'Programs and combinations' : 'Programs', expect: 1, accept: isAll, timeout: 8000, seconds: P.BANK_COMBIS ? 4 : 3 }, ...(P.BANK_COMBIS ? [] : [{ request: ALL_COMBIS, entry: 'Combinations', expect: 1, accept: isCombis, timeout: 3000, seconds: 0.3 }])],
    midiNotes: [
      T.controllers ?? 'Notes with velocity, pitch bend, aftertouch (channel pressure); controllers 1 (pitch MG), 2 (timbre MG), 7 volume, 10 pan, 64 damper, 65 portamento, 122 local, 123 all notes off, 124 to 127 modes.',
      'Program change 0-99 chooses 00-99; in Combination mode the last digit counts.',
      'Omni is on after every power-on. Editing messages need the right channel all the same.',
      `Edits made with the ${name}'s ${T.sliders ? 'VALUE keys and slider follow here; after editing with other sliders press Get from device' : 'UP, DOWN and VALUE slider follow here'}.`,
      `${T.hangs ? `Editing over MIDI can now and then hang the ${name}: switch it off and on. ` : ''}A change that is not heard goes over with Send to the ${name}.`,
      'Korg\'s editing works in one mode at a time, so the display changes page as you edit here.',
    ],
    _test: { program, combination, stateOf, X },
  };
}
