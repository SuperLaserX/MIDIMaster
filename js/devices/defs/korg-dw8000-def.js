// The editor of the DW-8000 (1985) and its rack, the EX-8000: 64 programs of two digital waves, an analog filter, two six-stage
// envelopes and a digital delay. Numbers only, no names. dwDevice(T) makes the definition of one of them, and of the DW-6000 (1984),
// whose messages work the same way: T.P is its own module of settings and messages (korg-dw6000-params.js). The DVP-1 (1985) has the
// same messages too (korg-dvp1.js): T.word, T.groupInfo, T.simulate, T.gapAfter, T.listShows, T.protectHint and T.sendMemory are for it.
//
// What shapes it (their own system programs in an emulator, docs/devices/korg-dw8000.md):
//   only the sound being played can be asked for: reading a stored program chooses it first, and that drops unstored changes;
//   a store writes the sound being played, so the program goes over first, then the write message (answered 21, or 22 when protected);
//   both send the model byte 03, so MIDI does not tell them apart;
//   the unit sends no edits made on its panel, only a program change when a program is chosen there.
import * as DW8 from './korg-dw8000-params.js';
import { readParam } from '../../core/model/memmap.js';
import * as translate from './korg-dw8000-translate.js';
import { dwSim } from './korg-dw8000-sim.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const eg = (e) => ({ envelope: { times: ['a', 'd', 's', 'r'].map((k) => e + k), levels: [1, `${e}b`, `${e}u`, 0], start: 0, sustain: 2 } });
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

export function dwDevice(T) {
  const { name, P = DW8, toCommon = translate.toCommon, fromCommon = translate.fromCommon } = T;
  const { BY_KEY, G, PROGRAMS, SIZE, M, isOurs, isDump, fnOf, soundOf, tidy, initProgram, sameSound, progName, MODEL } = P, PARAMS = T.ex ? P.EX_PARAMS : P.PARAMS;
  /** What a program is, in a list: the unit keeps no names. */
  const programWord = T.word ?? ((d) => {
    if (!d) return '';
    const v = (k) => readParam(d, BY_KEY.get(k)), wave = (k) => T.waves?.[v(k)] ?? v(k) + 1;
    return `${T.waves ? '' : 'Waves '}${wave('wave1')}${v('level2') ? ` + ${wave('wave2')}` : ''}, cutoff ${v('cutoff')}${(T.unison ?? [2, 3]).includes(v('assign')) ? ', unison' : ''}`;
  });
  let before = Promise.resolve();
  /** Reads go one after the other: each one chooses a program, then asks for it. */
  const inTurn = (run) => { const mine = before.then(run); before = mine.catch(() => {}); return mine; };
  // the program the unit is on, as far as it was heard or sent here
  const on = new WeakMap(), note = (ctx, n) => { if (ctx?.data) on.set(ctx.data, n); return n; }; // by its data: the app makes ctx anew each time
  const ask = (api) => api.request(M.request(api.ctx), isDump, soundOf);
  const read = async (api, n) => { api.send([M.select(api.ctx, note(api.ctx, n))]); return ask(api); };
  /** Back to the program and the sound that were there before a walk through the memory. */
  const back = (api, n, sound) => { if (n !== undefined) api.send([M.select(api.ctx, note(api.ctx, n))]); if (sound) api.send([M.dump(api.ctx, sound)]); };

  const program = {
    key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, init: initProgram, autoLoad: true, params: PARAMS, cols: 3, name: () => '',
    layout: (T.layout ?? ['osc1', 'osc2', 'bend', 'vcf', 'noise', 'assign', 'vcfEg', 'vcaEg', 'mg', 'joy', 'delay', 'touch', 'shown']).map((k) => ({ group: G[k] })),
    groupInfo: T.groupInfo ?? { [G.vcfEg]: eg('f'), [G.vcaEg]: eg('a') },
    note: `Changes are heard at once. Store keeps them; selecting another program on the ${name} drops them.`,
    needs: ['sysex', 'reply'],
    request: M.request, match: isDump, decode: soundOf,
    sendParam: (p, _v, d, ctx) => M.value(ctx, p.offset, d[p.offset]),
    // T.sendMemory false: the whole send reaches the edit buffer only, proven in the unit's own program (the Head Library's Audition relies on it)
    sendAll: { label: `Send to the ${name}`, title: 'Send the whole program (heard at once, not stored)', build: (d, ctx) => M.dump(ctx, d), ...(T.sendMemory === undefined ? {} : { memory: T.sendMemory }) },
    toSyx: (d, ctx) => M.dump(ctx, d),
    fromSyx: (msgs) => { const m = msgs.find(isDump); return m ? soundOf(m) : null; },
    receive: (raw, _d, ctx) => {
      if (raw[0] === (0xc0 | ((T.heardOn ?? ctx?.channel ?? 0) & 15))) note(ctx, raw[1] & 63);
      return isDump(raw) ? soundOf(raw) : null;
    },
    actions: [{ label: 'Init', title: 'A plain sound to start from (not sent until you change something or press Send)', run: (api) => api.setData(initProgram()) }],
    generator: { shorter: 'time', discrete: ['wave1', 'wave2', 'dTime'].filter((k) => BY_KEY.has(k)) },
    slots: {
      label: 'Programs', banks: [[0, '11 to 88']], count: PROGRAMS, slotLabel: (_b, i) => progName(i), name: programWord, namesOnOpen: false, needs: ['sysex', 'reply'], storeNeeds: 'sysex',
      note: () => `The ${name} has no names: Read names shows ${T.listShows ?? 'the waves'} instead. Edit also selects the program on the unit.`,
      recall: (_b, i, ctx) => M.select(ctx, note(ctx, i)),
      fetch: (api, _b, i) => inTurn(() => read(api, i)),
      scanNote: () => `The ${name} only sends the program it is on, so it goes through all 64 (about ${T.scanSeconds} seconds). Do not play it meanwhile. The sound it has now comes back afterwards.`,
      scanBank: (api, _b, onName, stop) => inTurn(async () => {
        const n = on.get(api.ctx.data), sound = await ask(api);
        try { for (const i of upTo(PROGRAMS)) { if (stop?.()) break; onName(i, programWord(await read(api, i))); } } finally { back(api, n, sound); }
      }),
      store: (_b, i, ctx, d) => [M.dump(ctx, d), M.write(ctx, note(ctx, i))],
      // read back: with the write protection on, the unit refuses
      stored: (api, _b, i, d) => inTurn(async () => {
        await wait(T.settle ?? 60);
        const kept = sameSound(await read(api, i), tidy(d));
        if (!kept) { api.send([M.dump(api.ctx, d)]); api.toast?.(T.protectHint ?? (T.ex ? `Is the write protection of the ${name} off?` : `Is the WRITE switch on the back of the ${name} on ENABLE?`), 'warn', 6000); }
        return kept;
      }),
    },
    toCommon: (d) => toCommon(d, T.id), fromCommon,
  };

  // ---------------------------------------------------------------- monitor texts, files, complete dump
  const describe = (raw) => {
    if (!isOurs(raw)) return null;
    const fn = fnOf(raw);
    return { 0: `${name} is there`, 0x10: 'request the program being played', 0x11: `write into program ${progName(raw[5] & 63)}`, 0x21: 'write done', 0x22: 'write refused', 0x40: 'program',
      0x41: P.valueWord(raw[5], raw[6]) }[fn] ?? `${name} message`;
  };
  const badWrite = (b) => isOurs(b) && b[4] === 0x11 && !(fnOf(b) === 0x11 && b[5] < PROGRAMS);
  /** A program is followed by the message that writes it; alone it is a sound for the edit buffer. */
  const libraryItems = (msgs) => msgs.flatMap((raw, m) => {
    if (!isDump(raw)) return [];
    const next = msgs[m + 1], n = next && fnOf(next) === 0x11 && next[5] < PROGRAMS ? next[5] : null, data = soundOf(raw);
    return [{ key: `m${m}`, label: n === null ? 'Program' : `Program ${progName(n)}`, name: '', object: 'program', data, msgs: n === null ? [M.dump({ channel: raw[2] & 15 }, data)] : [M.dump({ channel: raw[2] & 15 }, data), Uint8Array.from(next)] }];
  });
  const written = (msgs) => msgs.filter((b) => fnOf(b) === 0x11).map((b) => progName(b[5]));
  const NOW = 'Program being played';

  return {
    simulate: T.simulate ?? (() => dwSim(P)),
    deviceIds: P === DW8 ? ['korg-dw8000', 'korg-ex8000'] : [T.id],
    coverage: `Edits all ${PARAMS.length} ${P === DW8 ? 'values' : 'settings'} of a program live. Reads and stores the 64 programs. ${T.coverage} Checked with its own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x42], model: MODEL },
    deviceId: false, identity: false, // the messages carry the MIDI channel (the DW-6000's nothing); it answers only Korg's own request
    recognise: (raw) => fnOf(raw) !== null,
    isOwn: isOurs, isRequest: (raw) => fnOf(raw) === 0x10,
    unitSetup: T.unitSetup ?? [
      { name: 'MIDI channel', value: 'the channel selected here', where: 'Parameter 84', required: true, need: 'every message.' },
      { name: 'MIDI enable', value: '2', where: 'Parameter 85', required: true, need: 'everything but notes.', more: 'On 1 the unit takes notes only: no program changes, controllers or editing.' },
      T.writeSwitch ?? { name: 'Write protection', value: 'off', required: true, need: 'Store.', when: 'only to store', more: 'With it on the unit refuses every store. Editing works.' },
      ...(T.setup || []),
    ],
    // one write is over before the next program goes: sent on without waiting, the DW-8000 loses every third
    gapAfter: T.gapAfter ?? ((raw) => ({ 0x40: 10, 0x11: 80 }[fnOf(raw)] ?? 0)),
    awaitOnSend: (raw) => (fnOf(raw) === 0x11 ? { answer: (r) => [0x21, 0x22].includes(fnOf(r)), ok: (r) => fnOf(r) === 0x21, timeout: 1500 } : null),
    skipOnSend: (raw) => (badWrite(raw) ? 'write outside the 64 programs' : isOurs(raw) && raw[4] === 0x40 && !isDump(raw) ? 'damaged program' : null),
    // a file's messages are on the channel they were read on, and may hold values the unit does not check
    rewriteOnSend: (raw, ctx) => (isDump(raw) ? [M.dump(ctx, soundOf(raw))] : fnOf(raw) === 0x11 && raw[5] < PROGRAMS ? [M.write(ctx, raw[5])] : null),
    sendQuestion: (msgs) => { const w = written(msgs); return w.length ? `This replaces program${w.length > 1 ? 's' : ''} ${w.length > 6 ? `${w[0]} to ${w[w.length - 1]} (${w.length})` : w.join(', ')} of the ${name}. Go on?` : null; },
    describe, libraryItems,
    objects: [program],
    requests: [{ label: NOW, bytes: (ctx) => M.request(ctx) }],
    fullDump: [
      { request: NOW, now: true, expect: 1, accept: isDump, timeout: 2000, seconds: 0.1 },
      ...upTo(PROGRAMS).map((i) => ({ label: `Program ${progName(i)}`, entry: 'Programs', group: 'Programs', prog: i, expect: 1, accept: isDump, timeout: 2000, seconds: 0.1, bytes: (ctx) => [M.select(ctx, i), M.request(ctx)] })),
    ],
    // each program gets the message that writes it, so the dump can be sent back; then the unit is put as it was
    afterFullDump: async ({ results, ctx, send }) => {
      const n = on.get(ctx.data); let sound = null;
      for (const r of results) {
        const { prog, now } = r.step || {}, m = r.messages?.find(isDump);
        if (now && m) sound = soundOf(m);
        if (prog !== undefined && m) r.messages = [Uint8Array.from(m), Uint8Array.from(M.write(ctx, prog))];
      }
      if (n !== undefined) await send(M.select(ctx, n));
      if (sound) await send(M.dump(ctx, sound));
    },
    midiNotes: T.midiNotes ?? [
      'Notes with velocity, pitch bend, after touch (channel pressure); controllers 1 (OSC MG), 2 (VCF MG), 7 volume, 64 damper, 65 portamento, 122 local, 123 all notes off, 124 to 127 modes.',
      'Program change 1-64 selects 11-88; higher numbers start again at 11. The same number again reloads the program.',
      'Omni is on after every power-on.',
      `The ${name} sends no parameter changes: after editing on its panel press Get from device.`,
      ...(T.notes || []),
    ],
    _test: { program, note, on },
  };
}
