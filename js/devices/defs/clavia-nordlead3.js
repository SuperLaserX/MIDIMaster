// Clavia Nord Lead 3 and Nord Rack 3 (2001, OS 1.20): programs and performances. The two run the same OS and answer alike.
// Bytes: clavia-nordlead3-data.js; controls: clavia-nordlead3-params.js; evidence and hand-over: docs/devices/clavia-nordlead3.md.
//
// How the unit stores (its OS decides, the manual only hints): a stored-sound dump (21, 29) is ignored with "Snd dump
// ignored!" unless the unit waits in Program Receive or Perf. Receive, which erases the chosen bank first. One sound is
// kept by sending it to a slot and pressing STORE twice on the panel. Both are offered, and both are read back.
import * as D from './clavia-nordlead3-data.js';
import { SLOTS, programParams, categoryParam, perfParams, PROGRAM_LAYOUT, PROGRAM_INFO } from './clavia-nordlead3-params.js';
import { programToCommon, programFromCommon, perfToCommon, perfFromCommon, programCategory, setProgramCategory } from './clavia-nordlead3-translate.js';
import { simulator } from './clavia-nordlead3-sim.js';

const { range } = D;
const unit = { slot: 0 };
const live = new WeakMap(); // the open device (ctx.data) -> { api, tail }: jobs that wait for answers, one after another
const NAME_HELP = 'Up to 16 characters: letters, digits and signs, no accents.';
const idOf = (ctx) => ctx?.deviceId ?? 0x7f;
const place = (b, i) => `${b + 1}:${i + 1}`;
const PROGRAMS = [categoryParam(0, '', 'sound'), ...programParams()];
const PERFS = perfParams();
const RECEIVE = { program: 'SYNTH button, Program Receive', performance: 'SYNTH button, Perf. Receive' };

// ---- the unit's state as last read
const perfOf = (ctx) => (ctx?.loaded?.has?.('performance') && ctx.data?.performance) || null;
/** The MIDI channel that reaches slot s alone, by the settings read; else null. */
function channelOf(ctx, s) {
  const p = perfOf(ctx), ch = p?.[2 + s];
  return p && ch < 16 && range(4).every((o) => o === s || p[2 + o] !== ch) ? ch : null;
}
const soundAt = (s) => D.PERF_SOUND + s * D.SIZE;
const mirror = (ctx, s, d) => perfOf(ctx)?.set(d, soundAt(s));

const editProgram = (ctx, slot, d) => D.encodeProgram(idOf(ctx), 0x20, slot, 0, d);
const editPerf = (ctx, d) => D.encodePerf(idOf(ctx), 0x28, 0, 0, d);
/** One change: its controller where the slot has a channel of its own and the parameter a controller, else the whole sound. */
function change(ctx, slot, p, d) {
  const ch = channelOf(ctx, slot), cc = ch == null ? null : D.controllerFor(p.at, d);
  return cc ? [0xb0 | ch, ...cc] : editProgram(ctx, slot, d);
}

// ---- stored sounds. An empty place gives no answer, so one is asked for with a short wait
const KIND = {
  program: { ask: 0x31, is: (r, b, i) => D.isProgram(r) && r[4] === 0x21 && r[5] === b && r[6] === i, decode: D.decodeProgram, empty: D.initProgram, name: D.NAME, label: 'Program' },
  performance: { ask: 0x39, is: (r, b, i) => D.isPerf(r) && r[4] === 0x29 && r[5] === b && r[6] === i, decode: D.decodePerf, empty: D.initPerf, name: D.PERF_NAME, label: 'Performance' },
};
const stored = (api, kind, b, i) => { const K = KIND[kind]; return api.request(D.ask(idOf(api.ctx), K.ask, b, i), (r) => K.is(r, b, i), (r) => K.decode(r)); };
const noReply = (err) => /no (reply|answer|response)|timed? ?out/i.test(err?.message || '');
/** Is the unit there? Tells an empty place from a unit that does not answer. */
const alive = (api) => api.request(D.ask(idOf(api.ctx), 0x30, 0), (r) => D.isProgram(r) && r[4] === 0x20, () => true);
async function fetchStored(api, kind, b, i) {
  try { return await stored(api, kind, b, i); } catch (err) {
    if (!noReply(err)) throw err;
    await alive(api);
    throw new Error(`${KIND[kind].label} ${place(b, i)} is empty.`);
  }
}
async function fetchName(api, kind, b, i) {
  try { return D.nameAt(await stored(api, kind, b, i), KIND[kind].name) || '(no name)'; } catch (err) {
    if (!noReply(err)) throw err;
    await alive(api);
    return '(empty)';
  }
}
function job(ctx, run) {
  const L = live.get(ctx?.data);
  if (!L) return null;
  const p = L.tail.then(() => run(L.api));
  L.tail = p.catch((err) => { L.api.g?.error ? L.api.g.error(err, 'Store') : L.api.toast(err.message, 'bad'); });
  return L.tail;
}
const same = (a, b) => a.length === b.length && b.every((v, i) => v === a[i]);
/** slots.store: the dump that names its place, then a read back that says so when the unit did not take it. */
function store(kind, b, i, ctx, d) {
  const want = kind === 'program' ? D.clean(d) : D.cleanPerf(d);
  setTimeout(() => job(ctx, async (api) => {
    let got = null;
    try { got = await stored(api, kind, b, i); } catch (err) { if (!noReply(err)) throw err; }
    if (!got || !same(got, want)) throw new Error(`${place(b, i)} was not stored: the unit was not waiting for dumps (${RECEIVE[kind]}). To keep one sound, use "Keep in memory...".`);
  }), 0);
  return (kind === 'program' ? D.encodeProgram : D.encodePerf)(idOf(ctx), kind === 'program' ? 0x21 : 0x29, b, i, want);
}
const storeQuestion = (kind) => (b, i) => `Store as ${place(b, i)}? The unit takes this only while it waits for dumps (${RECEIVE[kind]}), and starting that erases the whole bank ${b + 1}. For one sound use "Keep in memory..." instead.`;

/** Every memory of a kind, with the names read so far. */
const places = (api, kind, banks) => range(banks * 128).map((n) => { const name = api.g?.slotNames?.[kind]?.get(`${n >> 7}:${n & 127}`); return { value: String(n), label: `${place(n >> 7, n & 127)}${name ? `  ${name}` : ''}` }; });

/** Keep one sound: into the slot, STORE pressed twice by the user, then read back. */
const keepAction = (kind, count) => ({
  label: 'Keep in memory...', title: `Keep this ${kind} in one of the unit's memories, with two presses of its STORE button`,
  run: async (api) => {
    const { ctx } = api;
    const r = await api.form(`Keep this ${kind}`, [
      { key: 'n', label: 'Memory', type: 'select', value: '0', options: places(api, kind, count) },
    ], 'Next');
    if (!r) return;
    const b = Number(r.n) >> 7, i = Number(r.n) & 127;
    let old = null;
    try { old = await stored(api, kind, b, i); } catch (err) { if (!noReply(err)) throw err; await alive(api); }
    const want = kind === 'program' ? D.clean(api.data) : D.cleanPerf(api.data);
    const ch = kind === 'program' ? channelOf(ctx, unit.slot) : null;
    // the program change makes STORE offer this place; the sound follows it into the slot
    if (kind === 'program') api.send([...(ch == null ? [] : [[0xb0 | ch, 32, b], [0xc0 | ch, i]]), editProgram(ctx, unit.slot, want)]);
    else api.send(editPerf(ctx, want));
    const holds = old ? `"${D.nameAt(old, KIND[kind].name)}"` : 'nothing';
    const slot = kind === 'program' ? ` Slot ${SLOTS[unit.slot]} must be the selected one.` : ' The unit must be in Performance mode.';
    if (!(await api.confirm('Press STORE on the unit', `1. Press STORE. 2. Turn the dial until the display shows ${place(b, i)} (it holds ${holds}, which is replaced). 3. Press STORE again. Then press Check here.${slot}`, 'Check'))) return;
    let got = null;
    try { got = await stored(api, kind, b, i); } catch (err) { if (!noReply(err)) throw err; }
    if (got && same(got, want)) api.toast(`${place(b, i)} holds "${D.nameAt(want, KIND[kind].name)}" now.`, 'good');
    else api.toast(`${place(b, i)} does not hold this ${kind}. Is Memory Protect off (SYNTH button, last page)?`, 'bad', 8000);
  },
});

const slotTarget = { label: 'Slot', title: 'The slot this page reads and edits', options: () => SLOTS.map((l, i) => [i, l]), value: () => unit.slot, set: (v) => { unit.slot = Number(v); } };

const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: D.SIZE, init: D.initProgram, params: PROGRAMS, cols: 3, layout: [...PROGRAM_LAYOUT, { group: 'Category' }], groupInfo: PROGRAM_INFO,
  sections: [{ key: 'sound', label: 'Sound' }, { key: 'mod', label: 'Modulation and Arpeggio' }, { key: 'morph', label: 'Morph' }],
  name: (d) => D.nameAt(d, D.NAME), target: slotTarget, generator: true,
  nameField: { length: 16, get: (d) => D.nameAt(d, D.NAME), set: (d, t) => D.withName(d, D.NAME, t), help: NAME_HELP, send: (d, ctx) => { mirror(ctx, unit.slot, d); return editProgram(ctx, unit.slot, d); } },
  request: (ctx) => D.ask(idOf(ctx), 0x30, unit.slot), match: (r) => D.isProgram(r) && r[4] === 0x20 && r[5] === unit.slot,
  decode: (raw, ctx) => { const d = D.decodeProgram(raw); mirror(ctx, unit.slot, d); return d; },
  sendParam: (p, v, d, ctx) => { mirror(ctx, unit.slot, d); return change(ctx, unit.slot, p, d); },
  sendAll: { label: 'Send to the slot', build: (d, ctx) => { mirror(ctx, unit.slot, D.clean(d)); return editProgram(ctx, unit.slot, d); } },
  receive: (raw, data, ctx) => {
    if (D.isProgram(raw) && raw[4] === 0x20 && raw[5] === unit.slot && D.known(raw)) return D.decodeProgram(raw);
    if ((raw[0] & 0xf0) !== 0xb0 || channelOf(ctx, unit.slot) !== (raw[0] & 15)) return null;
    const d = Uint8Array.from(data);
    return D.applyController(d, raw[1], raw[2]) ? D.clean(d) : null;
  },
  toSyx: (d, ctx) => editProgram(ctx, unit.slot, d),
  fromSyx: (msgs) => { for (const m of msgs) if (D.isProgram(m)) return D.decodeProgram(m); return null; },
  note: 'Changes are heard at once in the chosen slot.',
  actions: [keepAction('program', 8)],
  slots: {
    label: 'Programs', banks: range(8).map((b) => [b, `Bank ${b + 1}`]), count: 128, slotLabel: place, needs: 'reply',
    fetch: (api, b, i) => fetchStored(api, 'program', b, i), fetchName: (api, b, i) => fetchName(api, 'program', b, i), name: (d) => D.nameAt(d, D.NAME),
    store: (b, i, ctx, d) => store('program', b, i, ctx, d), storeQuestion: storeQuestion('program'),
    recall: (b, i, ctx) => { const ch = channelOf(ctx, unit.slot) ?? ((ctx?.channel ?? 0) & 15); return [[0xb0 | ch, 32, b], [0xc0 | ch, i]]; },
    play: async (api, b, i) => {
      const { ctx } = api, ch = channelOf(ctx, unit.slot);
      if (ch != null) { api.send([[0xb0 | ch, 32, b], [0xc0 | ch, i]]); return; }
      api.send(editProgram(ctx, unit.slot, await fetchStored(api, 'program', b, i)));
    },
    note: () => 'Play loads a program into the chosen slot. To keep one sound use "Keep in memory..."; Store needs the unit in Program Receive, which erases the bank.',
  },
  category: programCategory, setCategory: setProgramCategory,
  toCommon: programToCommon, fromCommon: programFromCommon,
};

const performance = {
  key: 'performance', page: 'Performance', icon: '▦', label: 'Performance', size: D.PERF_SIZE, init: D.initPerf, params: PERFS, cols: 3, autoLoad: true,
  layout: [{ group: 'Common' }, { group: 'Clock' }, { group: 'Slot' }, { group: 'From' }, { group: 'Category' }, ...PROGRAM_LAYOUT],
  groupInfo: PROGRAM_INFO,
  sections: [{ key: 'common', label: 'Common' }, ...SLOTS.map((l) => ({ key: `slot${l}`, label: `Slot ${l}` })), ...SLOTS.flatMap((l) => [{ key: `sound${l}`, label: `${l} Sound` }, { key: `mod${l}`, label: `${l} Modulation` }, { key: `morph${l}`, label: `${l} Morph` }])],
  name: (d) => D.nameAt(d, D.PERF_NAME),
  nameField: [
    { length: 16, get: (d) => D.nameAt(d, D.PERF_NAME), set: (d, t) => D.withName(d, D.PERF_NAME, t), help: NAME_HELP, send: (d, ctx) => editPerf(ctx, d) },
    ...SLOTS.map((l, s) => ({ label: `Slot ${l} name`, length: 16, section: `slot${l}`, card: 'Sound', get: (d) => D.nameAt(d, soundAt(s) + D.NAME), set: (d, t) => D.withName(d, soundAt(s) + D.NAME, t), help: NAME_HELP, send: (d, ctx) => editProgram(ctx, s, d.subarray(soundAt(s), soundAt(s) + D.SIZE)) })),
  ],
  request: (ctx) => D.ask(idOf(ctx), 0x38), match: (r) => D.isPerf(r) && r[4] === 0x28, decode: (raw) => D.decodePerf(raw),
  sendParam: (p, v, d, ctx) => {
    if (p.at == null) return editPerf(ctx, d);
    const s = Math.floor((p.offset - D.PERF_SOUND) / D.SIZE), one = d.subarray(soundAt(s), soundAt(s) + D.SIZE);
    if (s === unit.slot && ctx?.loaded?.has?.('program') && ctx.data?.program) ctx.data.program.set(one);
    return change(ctx, s, p, one);
  },
  sendAll: { label: 'Send to the edit buffer', build: (d, ctx) => editPerf(ctx, d) },
  receive: (raw) => (D.isPerf(raw) && raw[4] === 0x28 && D.known(raw) ? D.decodePerf(raw) : null),
  toSyx: (d, ctx) => editPerf(ctx, d),
  fromSyx: (msgs) => { for (const m of msgs) if (D.isPerf(m)) return D.decodePerf(m); return null; },
  note: 'In Program mode this page shows the settings the four slots have now; a performance sent then waits until you press PERFORMANCE MODE.',
  actions: [
    keepAction('performance', 2),
    { label: 'Load a program into a slot...', title: 'Copy a stored program into one of the four slots', run: async (api) => {
      const r = await api.form('Load into a slot', [
        { key: 's', label: 'Slot', type: 'select', value: '0', options: SLOTS.map((l, i) => ({ value: String(i), label: l })) },
        { key: 'n', label: 'Program', type: 'select', value: '0', options: places(api, 'program', 8) },
      ], 'Load');
      if (!r) return;
      const s = Number(r.s), b = Number(r.n) >> 7, n = Number(r.n) & 127;
      const p = await fetchStored(api, 'program', b, n);
      const d = Uint8Array.from(api.data); d.set(p, soundAt(s)); d[15 + 2 * s] = b; d[16 + 2 * s] = n;
      api.setData(d); api.send(editProgram(api.ctx, s, p));
    } },
  ],
  multi: {
    page: 'MIDI channels', label: 'Slots', count: 4, section: (i) => `slot${SLOTS[i]}`, partLabel: (i) => `Slot ${SLOTS[i]}`,
    columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'Channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Bank', params: ['Bank'] }, { label: 'Program', params: ['Program'], role: 'patch' }],
    note: 'Give each slot its own channel to edit it live: a channel shared by two slots changes both, so whole sounds are sent instead.',
  },
  slots: {
    label: 'Performances', banks: [[0, 'Bank 1'], [1, 'Bank 2']], count: 128, slotLabel: place, needs: 'reply',
    fetch: (api, b, i) => fetchStored(api, 'performance', b, i), fetchName: (api, b, i) => fetchName(api, 'performance', b, i), name: (d) => D.nameAt(d, D.PERF_NAME),
    store: (b, i, ctx, d) => store('performance', b, i, ctx, d), storeQuestion: storeQuestion('performance'),
    play: async (api, b, i) => { const d = await fetchStored(api, 'performance', b, i); api.send(editPerf(api.ctx, d)); },
    note: () => 'Play loads a performance (press PERFORMANCE MODE first). To keep one use "Keep in memory..."; Store needs the unit in Perf. Receive, which erases the bank.',
  },
  toCommon: perfToCommon, fromCommon: perfFromCommon,
};

// ---- complete dump and files
const dumpStep = (kind, b, i) => ({
  label: `${KIND[kind].label} ${place(b, i)}`, entry: `${KIND[kind].label}s bank ${b + 1}`, expect: 1, timeout: 700, silentOk: true, seconds: kind === 'program' ? 0.15 : 0.4,
  bytes: (ctx) => D.ask(idOf(ctx), KIND[kind].ask, b, i), accept: (raw) => KIND[kind].is(raw, b, i),
});
const fullDump = [
  { label: 'Slots now', expect: 1, timeout: 3000, seconds: 0.5, bytes: (ctx) => D.ask(idOf(ctx), 0x38), accept: (raw) => D.isPerf(raw) && raw[4] === 0x28 },
  ...range(8).flatMap((b) => range(128).map((i) => dumpStep('program', b, i))), ...range(2).flatMap((b) => range(128).map((i) => dumpStep('performance', b, i))),
];
const isStored = (m) => (D.isProgram(m) && m[4] === 0x21) || (D.isPerf(m) && m[4] === 0x29);
function sendQuestion(msgs) {
  const prog = msgs.filter((m) => D.isProgram(m) && m[4] === 0x21), perf = msgs.filter((m) => D.isPerf(m) && m[4] === 0x29);
  if (!prog.length && !perf.length) return null;
  const banks = [...new Set((prog.length ? prog : perf).map((m) => m[5] + 1))];
  const both = prog.length && perf.length;
  return {
    title: 'Store', ok: 'Send',
    text: both ? 'This holds programs and performances, and the unit takes only one kind at a time. Send the entries one by one.'
      : `First, on the unit: ${RECEIVE[prog.length ? 'program' : 'performance']}, choose ${banks.length > 1 ? 'Bank:All' : `Bank:${banks[0]}`}, press the right arrow twice and wait for "Waiting for dump". This erases ${banks.length > 1 ? 'every bank' : 'that bank'} first.`,
    more: 'Memory Protect must be off (SYNTH button, last page). Otherwise the unit ignores the sounds and changes nothing. With one bank chosen every sound goes into it, whatever bank it came from.',
  };
}

const def = {
  simulate: simulator,
  sysex: { manufacturer: [0x33], model: 0x09, deviceIdDefault: 0x7f },
  minGap: 5,
  // how long each message keeps the OS busy, measured in the emulator with a full memory (a stored program 434 ms, a
  // performance into the edit buffer 342, into memory 120, a program into a slot 104) and doubled for a slower CPU
  gapAfter: (b) => (b[0] !== 0xf0 ? ((b[0] & 0xf0) === 0xc0 ? 80 : 0) : D.isProgram(b) ? (b[4] === 0x21 ? 850 : 210) : D.isPerf(b) ? (b[4] === 0x29 ? 250 : 700) : 0),
  unitSetup: [
    { name: 'PrgChg and MIDICtrl', value: 'Snd&Rcv', where: 'MIDI button, fourth page', need: 'live edits and Play.', more: 'Off, changes made here are not heard until you use Send to the slot.' },
    { name: 'Memory Protect', value: 'Off', where: 'SYNTH button, last page', need: 'storing.' },
  ],
  recognise: (raw) => D.isProgram(raw) || D.isPerf(raw),
  isOwn: D.isOurs,
  isRequest: D.isAsk,
  describe: (raw) => {
    if (!D.isOurs(raw)) return null;
    if (D.isAsk(raw)) return 'Nord Lead 3 request';
    const old = D.known(raw) ? '' : ` (OS ${(D.versionOf(raw) / 100).toFixed(2)})`;
    if (D.isProgram(raw)) return `Nord Lead 3 program ${raw[4] === 0x21 ? place(raw[5], raw[6]) : `in slot ${SLOTS[raw[5]] || 'in focus'}`}${old}`;
    if (D.isPerf(raw)) return `Nord Lead 3 performance ${raw[4] === 0x29 ? place(raw[5], raw[6]) : 'edit buffer'}${old}`;
    return raw[4] === 0x40 ? 'Nord Lead 3 all controllers' : null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    const kind = D.isProgram(m) ? 'program' : D.isPerf(m) ? 'performance' : null;
    if (!kind || !D.known(m)) return [];
    const K = KIND[kind], data = K.decode(m);
    return [{ key: String(i), label: isStored(m) ? `${K.label} ${place(m[5], m[6])}` : kind === 'program' ? `Slot ${SLOTS[m[5]] || ''}`.trim() : 'Performance edit buffer', name: D.nameAt(data, K.name), object: kind, data, msgs: [m] }];
  }),
  skipOnSend: (raw) => (D.isAsk(raw) ? 'requests' : null),
  sendQuestion, fullDump,
  connectTasks: [{ label: 'Getting ready', run: async (api) => { live.set(api.ctx.data, { api, tail: Promise.resolve() }); } }],
  objects: [program, performance],
  requests: [{ label: 'The slots and their settings', bytes: (ctx) => D.ask(idOf(ctx), 0x38), needs: 'reply' }],
  coverage: 'Edits the programs and performances of the Nord Lead 3 and Nord Rack 3: every value with the unit\'s own lists and texts, morphs, arpeggio mask and chord memory, live in slots A-D. Reads all eight program banks and both performance banks. Storing needs STORE on the unit, or its receive mode for whole banks.',
};
def._test = { unit, live, channelOf };
export default def;
