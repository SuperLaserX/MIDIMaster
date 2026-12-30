// Crumar Bit 99 (1985) and Bit 01, the rack: six voices of two DCOs, a VCF, a VCA, two envelopes and two LFOs; programs 1-75,
// splits and doubles 76-99. Numbers only, no names. From the units' own operating systems (8031), run in an emulator
// (tools/crumar/bit_board.mjs); docs/devices/crumar-bit99.md, the bytes in crumar-bit-data.js.
//
// - Over MIDI a program is stored at once (07), whatever the unit's memory protect says; there is no message for one setting
//   and none for the sound being played. The Bit 99 also sends a program when asked (09). The Bit 01 never sends anything.
// - So an edit is heard by writing the last program (75, 99 for a split or double) and choosing it: the unit plays a copy,
//   and what was there goes back right behind it when it is known. The Bit 01 needs a moment between the two (gapAfter).
// - Both work on 256 bytes ahead; the Bit 99 a little slower than MIDI brings them, so whole banks are paced.
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { compatibleIds } from '../../core/mainlib/compatible.js';
import * as M from './crumar-bit-data.js';

const { G, upTo } = M;
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const pc = (ctx, n) => [0xc0 | chOf(ctx), n];
const KINDS = {
  program: { first: 0, count: M.PROGRAMS, scratch: 74, init: M.initProgram, word: M.programWord, noun: 'program' },
  combo: { first: M.PROGRAMS, count: M.COMBOS, scratch: 98, init: M.initCombo, word: M.comboWord, noun: 'split or double' },
};
const kindOf = (n) => (n < M.PROGRAMS ? 'program' : 'combo');
const label = (n) => String(n + 1);

export function makeBit({ id, model, name, reads }) {
  const dev = (ctx) => model | chOf(ctx);
  const states = new WeakMap();
  /** known: what the unit holds, by number (sent from here; on the Bit 99 only the two scratch programs, while edits are heard). */
  const stateOf = (x) => { const key = x?.loadedKeys ?? x?.loaded ?? x; if (!states.has(key)) states.set(key, { known: new Map(), hear: { program: false, combo: false }, g: null }); return states.get(key); };
  function keep(s) {
    if (reads || !s.g) return;
    s.g.host?.device?.update?.({ bitPrograms: Object.fromEntries([...s.known].map(([n, d]) => [n, toBase64(d)])) });
    for (const k of Object.keys(KINDS)) s.g.emit?.('names', k);
  }
  const read = (api, n) => api.request(M.askMsg(dev(api.ctx), n), (m) => M.programOf(m)?.n === n, (m) => M.programOf(m).data);

  // ---------------------------------------------------------------- hearing an edit
  const play = (kind) => (d, ctx) => {
    const n = KINDS[kind].scratch, old = stateOf(ctx).known.get(n);
    return [M.storeMsg(dev(ctx), n, d), pc(ctx, n), ...(old ? [M.storeMsg(dev(ctx), n, old)] : [])];
  };
  const lost = (kind, ctx) => (stateOf(ctx).known.has(KINDS[kind].scratch) ? null
    : `This overwrites program ${label(KINDS[kind].scratch)} of the ${name}${reads ? '. With Hear edits on, it is put back each time' : ', which cannot be read back first'}. Go on?`);
  async function hearOn(api, kind) {
    const s = stateOf(api.g), n = KINDS[kind].scratch;
    const back = reads || s.known.has(n) ? (reads ? 'What it holds goes back right after each change.' : 'What was last sent to it from here goes back right after each change.') : `What it holds now is lost: the ${name} cannot send it. Save it to tape first if you need it.`;
    if (!(await api.confirm('Hear edits', `The ${name} has no edit buffer over MIDI. Each change is written to program ${label(n)} and played from there. ${back}`, 'Start'))) return;
    if (reads) s.known.set(n, await read(api, n));
    s.hear[kind] = true;
    api.send(play(kind)(api.g.objectData?.[kind] ?? api.data ?? KINDS[kind].init(), api.g.ctx));
    api.refresh?.();
  }
  function hearOff(api, kind) {
    const s = stateOf(api.g);
    s.hear[kind] = false; if (reads) s.known.delete(KINDS[kind].scratch);
    api.refresh?.();
  }
  const actions = (kind) => [
    { label: 'Hear edits', title: `Play every change at once, through program ${label(KINDS[kind].scratch)}`, needs: reads ? 'reply' : 'sysex', available: (g) => !stateOf(g).hear[kind], run: (api) => hearOn(api, kind) },
    { label: 'Stop hearing edits', title: 'Changes stay in the editor', needs: 'sysex', available: (g) => stateOf(g).hear[kind], run: async (api) => hearOff(api, kind) },
  ];

  // ---------------------------------------------------------------- the two pages
  const slots = (kind) => {
    const K = KINDS[kind], at = (i) => K.first + i;
    return {
      banks: [[0, kind === 'program' ? 'Programs 1-75' : 'Programs 76-99']], count: K.count, slotLabel: (_b, i) => label(at(i)), name: K.word, namesOnOpen: false, storeNeeds: 'sysex',
      ...(reads ? { needs: 'reply', stored: async (api, _b, i, d) => { const got = await read(api, at(i)); return got.length === d.length && got.every((x, k) => x === d[k]); } }
        : { names: (_b, ctx) => { const s = stateOf(ctx); return upTo(K.count).map((i) => (s.known.has(at(i)) ? K.word(s.known.get(at(i))) : null)); } }),
      fetch: async (api, _b, i) => {
        if (reads) return read(api, at(i));
        const d = stateOf(api.g).known.get(at(i));
        if (!d) throw new Error(`The ${name} cannot send its programs. Edit opens only what was stored from here.`);
        return Uint8Array.from(d);
      },
      store: (_b, i, ctx, d) => { const s = stateOf(ctx), n = at(i); if (!reads || s.known.has(n)) { s.known.set(n, Uint8Array.from(d)); keep(s); } return M.storeMsg(dev(ctx), n, d); },
      storeQuestion: (_b, i) => `Store into program ${label(at(i))}? This replaces what is there${reads ? '' : ', which cannot be read back first'}.`,
      recall: (_b, i, ctx) => pc(ctx, at(i)),
      note: reads ? 'Programs have numbers only; the words say what a sound is made of.' : `The ${name} never sends its programs. The words are for what was stored from here.`,
    };
  };
  const page = (kind, more) => ({
    key: kind, size: KINDS[kind].init().length, init: KINDS[kind].init, autoLoad: false, name: () => '', ...more,
    note: `The ${name} takes no single settings over MIDI: Hear edits plays every change through program ${label(KINDS[kind].scratch)}. Store keeps it.`,
    sendParam: (_p, _v, d, ctx) => (stateOf(ctx).hear[kind] ? play(kind)(d, ctx) : null), actions: actions(kind),
    sendAll: { label: 'Send', title: `Write program ${label(KINDS[kind].scratch)} and select it`, build: play(kind), question: (_d, ctx) => lost(kind, ctx) },
    toSyx: (d, ctx) => M.storeMsg(dev(ctx), KINDS[kind].scratch, d),
    fromSyx: (msgs) => { for (const m of msgs) { const x = M.programOf(m); if (x && kindOf(x.n) === kind) return x.data; } return null; },
  });
  const program = page('program', {
    page: 'Program', icon: '◆', label: 'Program', params: M.PARAMS, cols: 3,
    layout: [G.dco1, G.dco2, G.vcf, G.vcfEnv, G.vca, G.vcaEnv, G.lfo1, G.lfo2].map((group) => ({ group })),
    groupInfo: { [G.vcfEnv]: { envelope: { keys: { attack: 'fA', decay: 'fD', sustain: 'fS', release: 'fR' } } }, [G.vcaEnv]: { envelope: { keys: { attack: 'aA', decay: 'aD', sustain: 'aS', release: 'aR' } } } },
    generator: { send: 'all' }, slots: { label: 'Programs', ...slots('program') }, toCommon: M.toCommon, fromCommon: M.fromCommon,
  });
  const combo = page('combo', {
    page: 'Split / Double', icon: '▤', label: 'Split / Double', params: M.COMBO_PARAMS, cols: 2, namesFrom: ['program'], layout: ['Keyboard', 'Programs'].map((group) => ({ group })),
    generator: false, slots: { label: 'Splits and doubles', ...slots('combo') }, ...M.nativeCombo,
  });

  // ---------------------------------------------------------------- the unit's side of the messages, for demo mode
  function simulate() {
    const vary = (i) => M.make({ oct1: 1 + (i % 3), oct2: 1 + ((i >> 1) % 3), freq2: i % 7 === 3 ? 7 : 0, saw1: i % 3 !== 1, pulse1: i % 3 === 1, saw2: i % 4 === 0, pulse2: i % 4 === 1, tri2: i % 4 === 2, pw1: 6 + (i % 18), detune: (i * 5) % 24, cutoff: 12 + ((i * 11) % 48), reso: (i * 7) % 40, envAmt: (i * 9) % 50, track: 32, fD: 20 + (i % 30), fS: (i * 13) % 60, fR: 15, aA: (i % 5) * 6, aD: 30, aS: 40 + (i % 24), aR: 5 + (i % 30), volume: 56, volDyn: 20, wave1: 1, rate1: 38, wheel: 20, to10: 1, to11: 1 });
    const mem = upTo(M.ALL).map((n) => (n < M.PROGRAMS ? vary(n) : Uint8Array.from([1 + ((n * 3) % 75), 1 + ((n * 7) % 75), 1 + (n & 1), 24, 24, 255, 220])));
    const st = { ch: 0, mem, at: 0, edit: mem[0].slice() };
    return {
      state: st,
      handle(b) {
        if (b[0] === (0xc0 | st.ch)) { st.at = b[1] % 99; st.edit = mem[st.at].slice(); return null; }
        const x = M.programOf(b);
        if (x && b[2] === (model | st.ch)) { mem[x.n] = x.data; return null; }
        if (reads && b[0] === 0xf0 && b[1] === 0x25 && b[2] === (model | st.ch) && b[3] === 9 && b[5] < M.ALL) return [Uint8Array.from(M.storeMsg(b[4], b[5], mem[b[5]]))];
        return null;
      },
    };
  }

  const isOwn = (raw) => M.isBit(raw) && (raw[2] & 0xf0) === model;
  const channel = (raw) => ` (channel ${(raw[2] & 15) + 1})`;
  return {
    simulate,
    coverage: `Edits all 63 settings of a program and the splits and doubles. Selects and stores all 99${reads ? ', and reads them back' : ''}. ${reads ? '' : `The ${name} never sends anything: what it holds cannot be read. `}Not covered: MIDI settings (in no message). Checked with its own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x25] },
    deviceId: false, identity: false, // the messages carry the MIDI channel; no answer to an identity request
    deviceIds: compatibleIds(id),
    gapAfter: (b) => (b[0] === 0xf0 ? 12 : (b[0] & 0xf0) === 0xc0 ? 20 : 0),
    unitSetup: [
      ...(reads ? [{ name: 'Program Change (71)', value: '1', where: 'ADDRESS, 7 1, then ON', required: true, need: 'selecting programs and hearing edits from here.', more: 'It is off again each time the unit is switched on. Reading and storing work without it.' }] : []),
      { name: 'Receive Channel (73)', value: 'the channel selected here', where: 'ADDRESS, 7 3, then OFF or ON', required: true, need: 'everything this editor does.', more: 'It is 1 each time the unit is switched on. Omni does not help: programs still need the channel.' },
    ],
    recognise: (raw) => isOwn(raw) && !!M.programOf(raw), isOwn, isRequest: (raw) => isOwn(raw) && raw[3] === 9,
    describe: (raw) => {
      if (!isOwn(raw)) return null;
      const x = M.programOf(raw);
      if (x) return `${name} program ${label(x.n)}: ${KINDS[kindOf(x.n)].word(x.data)}${channel(raw)}`;
      const cmd = { 0: 'split on', 1: 'split off', 2: 'double on', 3: 'double off', 5: `lower program ${raw[4] + 1}`, 6: `upper program ${raw[4] + 1}`, 9: `request: program ${raw[5] + 1}` }[raw[3]];
      return cmd ? `${name} ${cmd}${channel(raw)}` : `${name} message`;
    },
    libraryItems: (msgs) => msgs.flatMap((m, i) => { const x = M.programOf(m); return x ? [{ key: String(i), label: `Program ${label(x.n)}`, name: '', object: kindOf(x.n), data: x.data, msgs: [m] }] : []; }),
    // on the channel in use now, and from the other model
    rewriteOnSend: (raw, ctx) => { const x = M.programOf(raw); return x ? [M.storeMsg(dev(ctx), x.n, x.data)] : null; },
    skipOnSend: (raw) => (M.isBit(raw) && !M.programOf(raw) ? 'not a whole program' : M.breaksBitOne(raw) ? 'can overwrite a program of a Bit One' : null),
    neverSend: (raw) => (M.breaksBitOne(raw) ? 'this message can overwrite a program of a Bit One' : null),
    sendQuestion: (msgs, ctx) => {
      const list = [...new Set(msgs.map((m) => M.programOf(m)?.n).filter((n) => n != null))].sort((a, b) => a - b), s = stateOf(ctx);
      if (!list.length) return null;
      for (const n of list) s.known.delete(n); // no longer what the unit holds
      keep(s);
      return `This replaces ${list.length === 1 ? `program ${label(list[0])}` : `${list.length} programs (${list.slice(0, 8).map(label).join(', ')}${list.length > 8 ? ' ...' : ''})`} of the ${name}${reads ? '' : ', which cannot be read back first'}. Go on?`;
    },
    restore: async (g) => {
      const s = stateOf(g); s.g = g;
      if (!reads) for (const [n, t] of Object.entries(g.host?.device?.value?.bitPrograms || {})) { const d = fromBase64(t); if (d.length === M.sizeOf(Number(n))) s.known.set(Number(n), d); }
    },
    ...(reads ? { fullDump: upTo(M.ALL).map((n) => ({
      label: `Program ${label(n)}`, bytes: (ctx) => M.askMsg(dev(ctx), n), expect: 1, timeout: 2000, retry: 1, seconds: n < M.PROGRAMS ? 0.06 : 0.03, accept: (m) => M.programOf(m)?.n === n, entry: n < M.PROGRAMS ? 'Programs' : 'Splits and doubles',
    })) } : {}),
    objects: [program, combo],
    midiNotes: [
      'Notes with velocity, pitch bend, modulation wheel, controller 64 sustain pedal; 123 all notes off, 124 omni off, 125 omni on.',
      'Program change 1-75 selects a program, 76-99 a split or double.',
      `Its MIDI settings (${reads ? '68-76' : '68-73'}) go back to their start values each time it is switched on, and no message sets them.`,
    ],
    _test: { stateOf, play, hearOn, hearOff, program, combo },
  };
}

export default makeBit({ id: 'crumar-bit99', model: M.MODEL.bit99, name: 'Bit 99', reads: true });
export const bit01 = makeBit({ id: 'crumar-bit01', model: M.MODEL.bit01, name: 'Bit 01', reads: false });
