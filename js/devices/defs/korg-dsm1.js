// Korg DSM-1 (1987): the rack sister of the DSS-1. 16 voices play multisounds (samples spread over the keys) through an analog
// filter and two six-stage envelopes; a combination puts up to four programs (timbres A to D) on key and velocity windows or on
// MIDI channels. 32 programs, 32 combinations and four banks of multisounds in a memory that is loaded from disk.
// This editor reaches programs, combinations, the settings of the multisounds and their samples over MIDI (korg-dsm1-wav.js). The
// samples also go as WAV files from and to images of its disks (korg-dsm1-disk.js).
//
// What shapes it (its own programs 1.3 in an emulator, docs/devices/korg-dsm1.md):
//   it works on messages in Play mode only (and in MIDI REMOTE EDIT); in every other mode it answers 24. One message brings it
//   to Play mode from every mode, so the editor looks at the mode first and changes it when the user reads, sends or stores;
//   it plays combinations: a program is heard when a timbre of the combination plays it. Single changes reach the timbres that
//   play the program selected for editing;
//   no message sets one value of a combination: every change sends the 78 bytes;
//   it checks none of the values it is sent, so everything goes through tidy;
//   the single change of VCA Init Touch Total Level is stored but not heard: the whole program goes instead;
//   while it passes a program or a combination to its voice processor it loses bytes: the pauses in gapAfter;
//   a multisound's settings are written into its memory at once (no edit buffer), and its name is also in the bank's list;
//   it sends nothing by itself, not even when a combination is selected on its panel.
import * as P from './korg-dsm1-params.js';
import { toCommon, fromCommon, combiToCommon, combiFromCommon } from './korg-dsm1-translate.js';
import { dsm1Sim } from './korg-dsm1-sim.js';
import { diskSamples } from './korg-dsm1-disk-page.js';
import { sampleWav } from './korg-dsm1-wav.js';

const { G, PARAMS, COMBI_PARAMS, COMBI_SECTIONS, MS_PARAMS, MS_SECTIONS, PROGRAMS, COMBIS, BANKS, PER_BANK, SIZE, COMBI_SIZE, MS_SIZE, TIMBRES, TIMBRE_NAMES, M, isOurs, fnOf, isDump, isCombi, isNames, isCombiNames, isList, isMs, isMode,
  soundOf, combiOf, namesOf, listOf, msOf, nameOf, combiName, msName, tidy, tidyCombi, sameSound, sameCombi, progName, combiLabel, msLabel, codeOf, slotOf, timbreAt } = P;
const name = 'DSM-1', upTo = (n) => Array.from({ length: n }, (_, i) => i);
const eg = (e) => ({ envelope: { times: ['a', 'd', 's', 'r'].map((k) => e + k), levels: [1, `${e}b`, `${e}u`, 0], start: 0, sustain: 2 } });
const keep = (list) => Object.assign(list, { sendKey: null }); // a later change must not replace the change of mode
const is = (...fns) => (raw) => fns.includes(fnOf(raw));

// what is known of the unit, by the device's data: the app makes ctx anew each time
const states = new WeakMap(), nowhere = {};
/** prog: the program selected for editing; combi: the combination selected; ms: the multisound being edited; counts: multisounds a bank. */
const stateOf = (ctx) => { const k = ctx?.data ?? nowhere; if (!states.has(k)) states.set(k, { prog: undefined, combi: undefined, ms: undefined, counts: [], api: null, writing: null, dirty: false }); return states.get(k); };
let before = Promise.resolve();
/** One exchange after the other. */
const inTurn = (run) => { const mine = before.then(run); before = mine.catch(() => {}); return mine; };

// ---------------------------------------------------------------- Play mode
/** A message with its answer; 24 is the unit's "no". */
async function ask(api, bytes, fn, read = (raw) => raw) {
  const raw = await api.request(bytes, is(fn, 0x24), (r) => r);
  if (fnOf(raw) !== fn) throw new Error(`The ${name} refused the message. Put it in Play mode.`);
  return read(raw);
}
/** Its mode, and the numbers of the combination and of the program selected for editing. */
const status = (api) => api.request(M.mode(api.ctx), isMode, (raw) => ({ mode: raw[5], combi: raw[6], prog: raw[7] }));
/** A read the user did not ask for (names when the device connects or a page opens): it must not change the unit's mode. */
const unasked = (api) => !!(api.g?.namesJob?.auto || api.g?.loadingStandard);
/** Play mode, seen in the unit's own answer. quiet: only look; null when it is in another mode. */
async function enter(api, quiet = false) {
  let now = await status(api);
  if (now.mode !== 0) {
    if (quiet) return null;
    await ask(api, M.play(api.ctx), 0x23);
    now = await status(api);
    if (now.mode !== 0) throw new Error(`The ${name} did not go to Play mode. Put it in Play mode on its panel.`);
  }
  const s = stateOf(api.ctx); s.prog = now.prog < PROGRAMS ? now.prog : undefined; s.combi = now.combi < COMBIS ? now.combi : undefined;
  return now;
}

// ---------------------------------------------------------------- program
/** Select a stored program for editing and read it. */
async function open(api, i) {
  await enter(api);
  await ask(api, M.selectProgram(api.ctx, i), 0x23);
  stateOf(api.ctx).prog = i;
  return ask(api, M.request(api.ctx), 0x40, soundOf);
}
const whole = (ctx, d) => keep([M.play(ctx), M.dump(ctx, d)]);
/** Timbre A of the combination in the unit plays the program selected for editing: its changes are then heard. */
async function hear(api) {
  const now = await enter(api), d = await ask(api, M.requestCombi(api.ctx), 0x49, combiOf), at = timbreAt(0);
  if (now.prog >= PROGRAMS) throw new Error('Click Edit on a program in the list first.');
  d[at + 16] = now.prog;
  if (!d[at + 10]) d[at + 10] = Math.max(1, P.VOICES - upTo(TIMBRES).reduce((s, t) => s + d[timbreAt(t) + 10], 0));
  if (!d[at + 10]) throw new Error('Timbre A has no voices. Lower the voices of another timbre on the Combination page.');
  await ask(api, M.combi(api.ctx, d), 0x23);
  api.toast?.(`Timbre A plays program ${progName(now.prog)}. Not stored.`, 'ok', 4000);
}
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, init: P.initProgram, params: PARAMS, cols: 3, name: nameOf, namesFrom: ['multisound'],
  nameField: { length: P.NAME_LEN, get: nameOf, set: P.withName, chars: P.CHARS, help: P.NAME_HELP, send: (d, ctx) => whole(ctx, d) },
  layout: ['osc', 'oscMg', 'bend', 'vcf', 'vcfMg', 'vcfEg', 'vcfTouch', 'vcfAfter', 'vca', 'vcaEg', 'vcaTouch', 'joy'].map((k) => ({ group: G[k] })),
  groupInfo: { [G.vcfEg]: eg('f'), [G.vcaEg]: eg('a') },
  note: `The ${name} plays combinations. You hear a program when a timbre of the combination plays it. Store keeps the program.`,
  needs: ['sysex', 'reply'],
  // "Get from device": the program selected for editing, with the changes made to it
  fetch: (api) => inTurn(async () => { await enter(api); return ask(api, M.request(api.ctx), 0x40, soundOf); }),
  sendParam: (p, _v, d, ctx) => (P.DEAF.has(p.offset) ? Object.assign([M.play(ctx), M.dump(ctx, d)], { sendKey: 'program:all' }) : [M.play(ctx), M.value(ctx, p.offset, d)]),
  sendAll: { label: `Send to the ${name}`, title: 'Send the whole program (heard at once, not stored)', build: (d, ctx) => whole(ctx, d) },
  toSyx: (d, ctx) => M.dump(ctx, d),
  fromSyx: (msgs) => { const m = msgs.find(isDump); return m ? soundOf(m) : null; },
  actions: [
    { label: 'Init', title: 'A plain sound to start from. It is not sent until you change a setting or click Send.', run: (api) => api.setData(P.initProgram()) },
    { label: 'Play on timbre A', title: `Set timbre A of the combination in the ${name} to the program you edit. Not stored.`, run: (api) => inTurn(() => hear(api)) },
  ],
  generator: { shorter: 'time', discrete: ['ms'] },
  slots: {
    label: 'Programs', banks: [[0, 'Memory']], count: PROGRAMS, slotLabel: (_b, i) => progName(i), name: nameOf, autoNames: [0], needs: ['sysex', 'reply'], storeNeeds: 'sysex',
    note: () => `The ${name} loses its memory at power-off. Save programs to disk on the unit. Edit selects the program for editing on the unit.`,
    fetch: (api, _b, i) => inTurn(() => open(api, i)),
    scanBank: (api, _b, onName) => inTurn(async () => {
      if (!(await enter(api, unasked(api)))) return;
      (await ask(api, M.names(api.ctx), 0x46, namesOf)).forEach((n, i) => onName(i, n));
    }),
    store: (_b, i, ctx, d) => keep([M.play(ctx), M.dump(ctx, d), M.write(ctx, i)]),
    // read back: the stored program is selected for editing, so that later changes go to the timbres that play it
    stored: (api, _b, i, d) => inTurn(async () => sameSound(await open(api, i), tidy(d))),
  },
  toCommon: (d) => toCommon(d), fromCommon,
};

// ---------------------------------------------------------------- combination
const wholeCombi = (ctx, d) => keep([M.play(ctx), M.combi(ctx, d)]);
async function openCombi(api, i) {
  await enter(api);
  await ask(api, M.selectCombi(api.ctx, i), 0x23);
  stateOf(api.ctx).combi = i;
  return ask(api, M.requestCombi(api.ctx), 0x49, combiOf);
}
const combination = {
  key: 'combination', page: 'Combination', icon: '▦', label: 'Combination', size: COMBI_SIZE, init: P.initCombi, params: COMBI_PARAMS, sections: COMBI_SECTIONS, cols: 3, name: combiName, namesFrom: ['program'],
  nameField: { length: P.NAME_LEN, get: combiName, set: P.withCombiName, chars: P.CHARS, help: P.NAME_HELP, send: (d, ctx) => wholeCombi(ctx, d) },
  layout: [{ group: 'Combination' }, { group: 'Timbre' }],
  note: `The ${name} plays each change at once. Store keeps the combination. Read the program names on the Program page to see them here.`,
  needs: ['sysex', 'reply'],
  fetch: (api) => inTurn(async () => { await enter(api); return ask(api, M.requestCombi(api.ctx), 0x49, combiOf); }),
  sendParam: (_p, _v, d, ctx) => Object.assign([M.play(ctx), M.combi(ctx, d)], { sendKey: 'combination:all' }), // no message sets one value
  sendAll: { label: `Send to the ${name}`, title: 'Send the whole combination (heard at once, not stored)', build: (d, ctx) => wholeCombi(ctx, d) },
  toSyx: (d, ctx) => M.combi(ctx, d),
  fromSyx: (msgs) => { const m = msgs.find(isCombi); return m ? combiOf(m) : null; },
  actions: [{ label: 'Init', title: 'A plain combination to start from. It is not sent until you change a setting or click Send.', run: (api) => api.setData(P.initCombi()) }],
  multi: {
    label: 'Timbres', count: TIMBRES, section: (i) => `t${i}`, partLabel: (i) => `Timbre ${TIMBRE_NAMES[i]}`, on: (i, d) => d[timbreAt(i) + 10] > 0,
    columns: [{ label: 'MIDI Channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Voices', params: ['Voices'] }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Keys', params: ['Key Window Bottom', 'Key Window Top'] }],
    mode: { param: 'Type', value: 7, note: 'Each timbre has its own channel with type MULTI or MANUAL only.', button: 'Set Type to MANUAL' },
    note: 'The four timbres share 16 voices. Lower one timbre before you raise another.',
  },
  slots: {
    label: 'Combinations', banks: [[0, 'Memory']], count: COMBIS, slotLabel: (_b, i) => combiLabel(i), name: combiName, autoNames: [0], needs: ['sysex', 'reply'], storeNeeds: 'sysex',
    note: () => `The ${name} loses its memory at power-off. Save combinations to disk on the unit. Edit selects the combination on the unit.`,
    recall: (_b, i, ctx) => keep([M.play(ctx), M.selectCombi(ctx, i)]),
    fetch: (api, _b, i) => inTurn(() => openCombi(api, i)),
    scanBank: (api, _b, onName) => inTurn(async () => {
      if (!(await enter(api, unasked(api)))) return;
      (await ask(api, M.combiNames(api.ctx), 0x46, namesOf)).forEach((n, i) => onName(i, n));
    }),
    store: (_b, i, ctx, d) => keep([M.play(ctx), M.combi(ctx, d), M.writeCombi(ctx, i)]),
    stored: (api, _b, i, d) => inTurn(async () => sameCombi(await openCombi(api, i), tidyCombi(d))),
  },
  toCommon: combiToCommon, fromCommon: combiFromCommon,
};

// ---------------------------------------------------------------- multisound
/** A bank's list of multisounds, kept for the lists that show their names. */
async function listed(api, bank) {
  const { entries } = await ask(api, M.list(api.ctx, bank), 0x45, listOf), s = stateOf(api.ctx);
  s.counts[bank] = entries.length;
  entries.forEach((e, i) => api.g?.setSlotName?.('multisound', bank, i, e.name)); // the Program page's list shows them
  return entries;
}
async function openMs(api, bank, i) {
  const s = stateOf(api.ctx); s.api = api;
  await enter(api);
  const list = await listed(api, bank), n = codeOf(bank, i);
  if (i >= list.length) throw new Error(list.length ? `Bank ${bank + 1} of the ${name} has ${list.length} multisound${list.length > 1 ? 's' : ''}.` : `Bank ${bank + 1} of the ${name} has no multisound.`);
  const { data } = await api.request(M.multisound(api.ctx, n), (raw) => (isMs(raw) && raw[5] === n) || fnOf(raw) === 0x24, (raw) => (isMs(raw) ? msOf(raw) : { data: null }));
  if (!data) throw new Error(`The ${name} refused the message. Put it in Play mode.`);
  s.ms = n;
  return data;
}
/** Write a multisound's settings, then its name in the bank's list. */
async function putMs(api, n, d) {
  await enter(api);
  await ask(api, M.msDump(api.ctx, n, d), 0x23);
  const [bank, i] = slotOf(n), list = await listed(api, bank);
  if (i >= list.length || list[i].name === msName(d)) return;
  list[i] = { ...list[i], name: msName(d) }; // read a moment ago: a list that is not the unit's would take multisounds off it
  await ask(api, M.setList(api.ctx, bank, list), 0x23);
  api.g?.setSlotName?.('multisound', bank, i, msName(d));
}
/** Changes go out by this path of their own, one write at a time with the latest settings. Nothing goes before a multisound was read. */
function writeMs(ctx) {
  const s = stateOf(ctx);
  if (s.ms === undefined || !s.api) return null;
  s.dirty = true;
  s.writing ??= inTurn(async () => {
    try { while (s.dirty) { s.dirty = false; await putMs(s.api, s.ms, Uint8Array.from(s.api.data)); } } catch (err) { s.dirty = false; s.api.g?.error?.(err, 'Multisound'); } finally { s.writing = null; }
  });
  return null;
}
const multisound = {
  key: 'multisound', page: 'Multisound', icon: '▤', label: 'Multisound', size: MS_SIZE, init: P.initMultisound, fetchOnOpen: false, params: MS_PARAMS, sections: MS_SECTIONS, cols: 3, name: msName, mainlib: false,
  nameField: { length: P.NAME_LEN, get: msName, set: P.withMsName, chars: P.CHARS, help: P.NAME_HELP, send: (_d, ctx) => writeMs(ctx) },
  layout: [{ group: 'Multisound' }, { group: 'Sound' }],
  // nothing is written into the unit before one of its multisounds was read: the page's start values are not a multisound of the unit
  warning: (ctx) => (stateOf(ctx).ms === undefined ? 'Click Edit on a multisound in the list first. Until then, changes are not sent.' : null),
  note: (ctx) => { const { ms } = stateOf(ctx); return ms === undefined ? 'This page edits the settings of a multisound. Save as WAV and Import WAV transfer its samples.' : `Each change goes into multisound ${msLabel(ms)} of the ${name} at once. The unit loses it at power-off. Save it to disk on the unit.`; },
  needs: ['sysex', 'reply'],
  actions: sampleWav({ stateOf, inTurn }),
  fetch: (api) => inTurn(() => openMs(api, ...slotOf(stateOf(api.ctx).ms ?? 0))),
  sendParam: (_p, _v, _d, ctx) => writeMs(ctx),
  toSyx: (d, ctx) => M.msDump(ctx, stateOf(ctx).ms ?? 0, d),
  fromSyx: (msgs) => { const m = msgs.find(isMs); return m ? msOf(m).data : null; },
  slots: {
    label: 'Multisounds', banks: upTo(BANKS).map((b) => [b, `Bank ${b + 1}`]), count: (b, ctx) => stateOf(ctx).counts[b] ?? PER_BANK, slotLabel: (b, i) => msLabel(codeOf(b, i)), name: msName, autoNames: upTo(BANKS), needs: ['sysex', 'reply'],
    note: () => `Edit reads a multisound. Its changes then go to the ${name} at once.`,
    fetch: (api, b, i) => inTurn(() => openMs(api, b, i)),
    scanBank: (api, b, onName) => inTurn(async () => {
      stateOf(api.ctx).api = api;
      if (!(await enter(api, unasked(api)))) return;
      (await listed(api, b)).forEach((e, i) => onName(i, e.name));
    }),
  },
};

// ---------------------------------------------------------------- monitor texts, files, complete dump
const describe = (raw) => {
  if (!isOurs(raw)) return null;
  const fn = raw.length === 5 ? 0 : raw[4], n = raw[5];
  const t = { 0: `${name} is there`, 0x10: 'request the program being edited', 0x11: `write into program ${progName(n & 31)}`, 0x12: 'request the mode', 0x14: `request samples of bank ${n + 1}`, 0x15: `request multisound ${msLabel(n)}`,
    0x16: `request the multisounds of bank ${n + 1}`, 0x17: n === 1 ? 'request the combination names' : 'request the program names', 0x19: 'request the combination', 0x1a: `write into combination ${combiLabel(n & 31)}`, 0x1e: n === 1 ? 'copy in the wave memory' : 'reverse in the wave memory',
    0x21: 'write done', 0x23: 'done', 0x24: 'refused', 0x25: 'done',
    0x40: () => (isDump(raw) ? `program ${nameOf(soundOf(raw))}` : 'program'), 0x41: () => P.valueWord(raw),
    0x42: () => `mode ${P.MODES[n] ?? n}${raw[6] < COMBIS ? `, combination ${combiLabel(raw[6])}` : ''}${raw[7] < PROGRAMS ? `, program ${progName(raw[7])}` : ''}`, 0x43: () => `samples of bank ${n + 1}, ${P.wordsIn(raw).length} words`,
    0x44: () => (isMs(raw) ? `multisound ${msLabel(n)} ${msName(msOf(raw).data)}` : 'multisound'), 0x45: `multisounds of bank ${n + 1}`, 0x46: n === 1 ? 'combination names' : 'program names',
    0x49: () => (isCombi(raw) ? `combination ${combiName(combiOf(raw))}` : 'combination') }[fn] ?? `${name} message`;
  return typeof t === 'function' ? t() : t;
};
/** A program or combination is followed by the message that writes it; alone it is a sound to play. */
const libraryItems = (msgs) => msgs.flatMap((raw, m) => {
  const ctx = { channel: raw[2] & 15 }, next = msgs[m + 1];
  if (isMs(raw)) { const { number, data } = msOf(raw); return [{ key: `m${m}`, label: `Multisound ${msLabel(number)}`, name: msName(data), object: 'multisound', data, msgs: [M.msDump(ctx, number, data)] }]; }
  if (isDump(raw)) {
    const n = next && fnOf(next) === 0x11 ? next[5] : null, data = soundOf(raw);
    return [{ key: `m${m}`, label: n === null ? 'Program' : `Program ${progName(n)}`, name: nameOf(data), object: 'program', data, msgs: [M.dump(ctx, data), ...(n === null ? [] : [M.write(ctx, n)])] }];
  }
  if (isCombi(raw)) {
    const n = next && fnOf(next) === 0x1a ? next[5] : null, data = combiOf(raw);
    return [{ key: `m${m}`, label: n === null ? 'Combination' : `Combination ${combiLabel(n)}`, name: combiName(data), object: 'combination', data, msgs: [M.combi(ctx, data), ...(n === null ? [] : [M.writeCombi(ctx, n)])] }];
  }
  return [];
});
const few = (l) => (l.length > 6 ? `${l[0]} to ${l[l.length - 1]} (${l.length})` : l.join(', '));
const NAMES = 'Program names', COMBI_NAMES = 'Combination names';

export default {
  simulate: () => dsm1Sim(),
  deviceIds: ['korg-dsm1'],
  coverage: `Edits all ${PARAMS.length} settings and the name of a program live, and every setting of a combination. Reads and stores the 32 programs and 32 combinations. Edits the settings of the multisounds in the four banks (keys, tuning, levels, loops). Saves their samples as WAV files and imports WAV files into its memory over MIDI, and copies or reverses samples there. WAV files also go from and to images of its disks, on the Disk samples page. For version 1.3. Checked against the unit's own programs in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x42], model: P.MODEL },
  deviceId: false, identity: false, // the messages carry the MIDI channel; it answers only Korg's own request
  sds: false, // its samples travel in Korg's own message, not as a MIDI sample dump
  recognise: (raw) => fnOf(raw) !== null,
  isOwn: isOurs, isRequest: (raw) => [0x10, 0x12, 0x14, 0x15, 0x16, 0x17, 0x19].includes(fnOf(raw)),
  unitSetup: [
    { name: 'SYSTEM COMMON MIDI Channel', value: 'the channel selected here', where: 'SYSTEM, 4', required: true, need: 'every message.' },
    { name: 'Mode', value: 'Play', where: 'Mode keys on the panel', need: `the names read when the ${name} connects.`, more: `The ${name} takes messages in Play mode only. The editor sets Play mode itself when you read, send or store.` },
  ],
  // while the unit passes a program or a combination to its voice processor, that processor loses bytes: after a program 65 ms,
  // after a selection 93 ms, after a combination 139 ms (emulated unit), with a margin here. A change of the multisound takes it a moment
  gapAfter: (raw) => { const fn = fnOf(raw); return fn === 0x42 ? (raw[6] < COMBIS || raw[7] < PROGRAMS ? 150 : 20) : fn === 0x41 ? (raw[5] ? 5 : 80) : ({ 0x40: 110, 0x49: 200, 0x11: 30, 0x1a: 30, 0x44: 40, 0x45: 40 }[fn] ?? 0); },
  awaitOnSend: (raw) => {
    const fn = fnOf(raw), w = fn === 0x11 || fn === 0x1a;
    return w || [0x40, 0x42, 0x43, 0x44, 0x45, 0x49].includes(fn) ? { answer: is(w ? 0x21 : 0x23, 0x24), ok: is(w ? 0x21 : 0x23), timeout: 3000 + (fn === 0x43 ? raw.length * 0.4 : 0) } : null;
  },
  skipOnSend: (raw) => {
    if (!isOurs(raw)) return null;
    const fn = fnOf(raw);
    // the unit checks no value and no number: a damaged message can write outside its tables
    if (fn === null) return [0x14, 0x43, 0x1e].includes(raw[4]) ? 'wave memory, outside a bank or damaged' : 'damaged message';
    return { 0x1e: 'operation in the wave memory', 0x41: 'single change', 0x42: 'mode', 0x45: 'list of multisounds', 0x46: 'names', 0x21: 'answer', 0x23: 'answer', 0x24: 'answer', 0x25: 'answer' }[fn] ?? null;
  },
  // a file's messages are on the channel they were read on, may hold values the unit does not check, and need Play mode
  rewriteOnSend: (raw, ctx) => {
    switch (fnOf(raw)) {
      case 0x40: return [M.play(ctx), M.dump(ctx, soundOf(raw))];
      case 0x11: return [M.write(ctx, raw[5])];
      case 0x49: return [M.play(ctx), M.combi(ctx, combiOf(raw))];
      case 0x1a: return [M.writeCombi(ctx, raw[5])];
      case 0x43: return [M.play(ctx), M.wave(ctx, raw[5], P.untriple(raw, 6), P.wordsIn(raw))];
      case 0x44: { const { number, data } = msOf(raw); return [M.play(ctx), M.msDump(ctx, number, data)]; }
      default: return null;
    }
  },
  sendQuestion: (msgs) => {
    const p = msgs.filter(is(0x11)).map((b) => progName(b[5])), c = msgs.filter(is(0x1a)).map((b) => combiLabel(b[5])), m = msgs.filter(isMs).map((b) => msLabel(b[5])), w = [...new Set(msgs.filter(is(0x43)).map((b) => `${b[5] + 1}`))];
    const what = [p.length ? `program${p.length > 1 ? 's' : ''} ${few(p)}` : '', c.length ? `combination${c.length > 1 ? 's' : ''} ${few(c)}` : '', m.length ? `the settings of multisound${m.length > 1 ? 's' : ''} ${few(m)}` : '', w.length ? `samples in bank ${few(w)}` : ''].filter(Boolean);
    return what.length ? `This replaces ${what.join(' and ')} of the ${name}.${m.length && !w.length ? ' The samples they play must be in its memory.' : ''} Go on?` : null;
  },
  describe, libraryItems,
  objects: [program, combination, multisound], pages: [diskSamples],
  requests: [{ label: NAMES, bytes: (ctx) => M.names(ctx) }, { label: COMBI_NAMES, bytes: (ctx) => M.combiNames(ctx) }],
  // a stored program or combination is read through the edit buffer: selected, then requested. That replaces what the unit
  // was editing, so the dump reads both edit buffers first and afterFullDump puts them back
  fullDump: [
    { label: 'Play mode', state: 'mode', bytes: (ctx) => [M.play(ctx), M.mode(ctx)], expect: 1, accept: isMode, timeout: 2000, seconds: 0.2 },
    { label: 'Program being edited', state: 'prog', expect: 1, accept: isDump, timeout: 2000, seconds: 0.1, bytes: (ctx) => M.request(ctx) },
    { label: 'Combination being played', state: 'combi', expect: 1, accept: isCombi, timeout: 2000, seconds: 0.1, bytes: (ctx) => M.requestCombi(ctx) },
    ...upTo(PROGRAMS).map((i) => ({ label: `Program ${progName(i)}`, entry: 'Programs', group: 'Programs', prog: i, expect: 1, accept: isDump, timeout: 3000, seconds: 0.3, bytes: (ctx) => [M.selectProgram(ctx, i), M.request(ctx)] })),
    ...upTo(COMBIS).map((i) => ({ label: `Combination ${combiLabel(i)}`, entry: 'Combinations', group: 'Combinations', separate: true, combi: i, expect: 1, accept: isCombi, timeout: 3000, seconds: 0.3, bytes: (ctx) => [M.selectCombi(ctx, i), M.requestCombi(ctx)] })),
    ...upTo(BANKS).flatMap((b) => [
      { label: `Multisounds of bank ${b + 1}`, entry: 'Multisounds', group: 'Multisounds', separate: true, list: b, expect: 1, accept: (raw) => isList(raw) && raw[5] === b, timeout: 2000, seconds: 0.2, bytes: (ctx) => M.list(ctx, b) },
      ...upTo(PER_BANK).map((i) => ({ label: `Multisound ${msLabel(codeOf(b, i))}`, entry: 'Multisounds', group: 'Multisounds', separate: true, ms: codeOf(b, i), expect: 1, accept: (raw) => isMs(raw) && raw[5] === codeOf(b, i), timeout: 2000, seconds: 0.3, bytes: (ctx) => M.multisound(ctx, codeOf(b, i)) })),
    ]),
  ],
  // the unit gets back the combination and the program it was on, with the changes it held. Each program and combination gets
  // the message that writes it, so the dump can be sent back; lists and the multisounds a bank does not count are left out
  afterFullDump: async ({ results, ctx, send }) => {
    const first = (key, test) => results.find((r) => r.step?.state === key)?.messages?.find(test);
    const mode = first('mode', isMode), edit = first('prog', isDump), editCombi = first('combi', isCombi), counts = [];
    if (mode && send) {
      if (mode[6] < COMBIS) await send(M.selectCombi(ctx, mode[6]));
      if (editCombi) await send(M.combi(ctx, combiOf(editCombi)));
      if (mode[7] < PROGRAMS) await send(M.selectProgram(ctx, mode[7]));
      if (edit) await send(M.dump(ctx, soundOf(edit)));
    }
    for (const r of results) { const m = r.messages?.find(isList); if (m && r.step?.list !== undefined) counts[r.step.list] = listOf(m).entries.length; }
    for (const r of results) {
      const { prog, combi, ms, list, state } = r.step || {}, set = (m) => { r.messages = m.map((x) => Uint8Array.from(x)); r.count = m.length; };
      const p = r.messages?.find(isDump), c = r.messages?.find(isCombi);
      if (state || list !== undefined) set([]);
      else if (prog !== undefined) set(p ? [M.dump(ctx, soundOf(p)), M.write(ctx, prog)] : []);
      else if (combi !== undefined) set(c ? [M.combi(ctx, combiOf(c)), M.writeCombi(ctx, combi)] : []);
      else if (ms !== undefined && (ms & 15) >= (counts[ms >> 4] ?? 0)) set([]);
    }
  },
  midiNotes: [
    'Notes with velocity, pitch bend, after touch (channel pressure) and modulation. Each timbre has switches for program change, modulation and after touch (Combination page).',
    `The ${name} takes this editor's messages in Play mode only. The editor sets Play mode itself when you read, send, store or change a setting.`,
    `The ${name} plays combinations. A program is heard when a timbre of the combination plays it. Its single changes go to the timbres that play the program selected for editing.`,
    `VCA Init Touch Total Level goes as a whole program. The ${name} does not apply its single change.`,
    'A program change on the system channel selects a combination. This editor sends none.',
    `The ${name} sends nothing after a change on its panel. Write the program or combination there. Then click Edit on it here.`,
    `After a program, a combination or a selection the ${name} loses messages for a moment. The editor waits.`,
    `The ${name} loses its programs, combinations and multisounds at power-off. Save them to disk on the unit.`,
    'With types SINGLE to SP.LYR every timbre receives on the system channel. With MULTI and MANUAL each timbre has its own channel.',
  ],
  _test: { program, combination, multisound, stateOf },
};
