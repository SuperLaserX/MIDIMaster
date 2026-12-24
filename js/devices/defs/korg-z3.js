// Korg Z3 guitar synthesizer (1988): 128 FM sounds, 128 programs (a sound and its settings for each string), 8 patch banks.
//
// What shapes it (its own system program in an emulator, docs/devices/korg-z3.md):
//   its messages work in every mode and nothing protects its memory; a change of one sound setting goes to all six strings, whatever sound
//   each has, so the first change sends the whole sound (stateOf, `whole`);
//   selecting a program, or a sound of a string, loads the sounds from the memory again: edits of the sound go;
//   it sets both LFO sensitivities to 0 while the LFO reaches nothing, so they follow the change that makes it heard (oneValue);
//   only programs can be selected over MIDI: a sound is played by sending it;
//   after a whole program, the MIDI channel of string 6 can stay on its old value (a race in its program): it is sent again (wholeProgram).
import * as P from './korg-z3-params.js';
import { formatParam } from '../../core/model/memmap.js';
import { ALGORITHMS4, eg4Graph } from './yamaha-dx4.js';
import { algorithmCard, algorithmGallery } from './yamaha-dx-draw.js';
import { z3Sim } from './korg-z3-sim.js';
import { soundToCommon, soundFromCommon, programToCommon, programFromCommon } from './korg-z3-translate.js';

const { M, OPS, AT, PAT, SOUNDS, PROGRAMS, BANKS, STRINGS, fnOf, is, upTo, nameOf } = P, num = (i) => String(i + 1);
const states = new WeakMap(), nowhere = {};
/** whole: the six strings hold the sound edited here. sounds: the 128 sounds as last read (the panel cannot change them). */
const stateOf = (ctx) => { const k = ctx?.data ?? nowhere; /* the app makes ctx anew each time, its data stays */ if (!states.has(k)) states.set(k, { whole: false, sounds: null }); return states.get(k); };
const keep = (list) => Object.assign(list, { sendKey: null }); // a later change must not replace it in the queue
const wholeSound = (ctx, d) => { stateOf(ctx).whole = true; return M.sound(ctx, d); };
const wholeProgram = (ctx, d) => { stateOf(ctx).whole = false; return [M.program(ctx, d), M.programValue(ctx, P.LAST_CHANNEL, d[P.LAST_CHANNEL])]; };

/** One setting of the sound, when the strings have the rest; for the LFO also the sensitivities, the one that counts first. */
const oneValue = (ctx, at, d) => {
  const say = (o) => M.soundValue(ctx, o, d[o]);
  if (![P.PMD, P.PMS, P.AMD, P.AMS].includes(at) || !P.lfoHeard(d)) return say(at);
  const sens = d[P.PMD] && d[P.PMS] ? [P.PMS, P.AMS] : [P.AMS, P.PMS]; return [...(sens.includes(at) ? [] : [say(at)]), ...sens.map(say)];
};

const DONE = 0x23, WRITTEN = 0x21, BAD = [0x22, 0x24, 0x26];
const ask = (api, bytes, fn, decode) => api.request(bytes, is(fn), decode);
const done = async (api, bytes) => { if (await api.request(bytes, is(DONE, ...BAD), fnOf) !== DONE) throw new Error('The Z3 refused it. Send it again.'); };
const readSounds = async (api) => { const list = await ask(api, M.requestSounds(api.ctx), 0x4c, P.soundsOf); stateOf(api.ctx).sounds = list; return list; };
const readPrograms = (api) => ask(api, M.requestPrograms(api.ctx), 0x4d, P.programsOf), readBanks = (api) => ask(api, M.requestBanks(api.ctx), 0x5d, P.banksOf);

// ------------------------------------------------------------------ sound
const ALG_NOTE = 'On the diagrams 4 is M-1 (with the feedback), 3 is C-1, 2 is M-2, 1 is C-2. The bottom row is heard.';
const loud = (d, dx) => 1 - d[AT.tl + 4 - dx] / 127;
const groupInfo = { Algorithm: { wide: true, note: ALG_NOTE, draw: ({ data }) => algorithmCard({ algorithms: ALGORITHMS4, current: data[P.ALG] & 7, level: (op) => loud(data, op) }) } };
OPS.forEach((op, i) => {
  groupInfo[`${op.name} EG`] = { draw: ({ data: d }) => { const [ar, d1r, d2r, sl, rr] = ['ar', 'd1r', 'd2r', 'sl', 'rr'].map((k) => d[AT[k] + i]); return eg4Graph({ ar, d1r, d1l: 15 - sl, d2r, rr }, `Attack ${ar}  Decay 1 ${d1r}  Sustain ${sl}  Decay 2 ${d2r}  Release ${rr}`); } };
});
const carrier = (d, op) => ALGORITHMS4[d[P.ALG] & 7].carriers.includes(op.dx);
async function playSound(api, i) { const d = (stateOf(api.ctx).sounds ?? await readSounds(api))[i]; await done(api, wholeSound(api.ctx, d)); return Uint8Array.from(d); }

const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: P.SOUND, init: P.initSound, autoLoad: true, params: P.SOUND_PARAMS, cols: 2, name: nameOf,
  nameField: { length: P.NAME, get: nameOf, set: P.withName, chars: String.fromCharCode(...upTo(95).map((i) => 32 + i)), help: 'Up to 8 characters: letters, digits and signs.', send: (d, ctx) => keep([wholeSound(ctx, d)]) },
  sections: [{ key: 'sound', label: 'Voice' }, ...OPS.map((op) => ({ key: op.key, label: op.name }))],
  layout: [{ group: 'Algorithm', wide: true }, { group: 'LFO' }, ...OPS.flatMap((op) => ['Oscillator', 'Level', 'EG', 'Reverb'].map((g) => ({ group: `${op.name} ${g}` })))],
  groupInfo, galleries: [algorithmGallery({ algorithms: ALGORITHMS4, param: 'alg', level: loud, note: `${ALG_NOTE} Shading: the sound's levels.`, after: 'sound' })],
  note: 'A change puts this sound on all six strings. Selecting a program on the Z3 drops changes that are not stored.',
  needs: ['sysex', 'reply'],
  fetch: (api) => { stateOf(api.ctx).whole = false; return ask(api, M.requestSound(api.ctx), 0x40, P.soundOf); },
  sendParam: (p, _v, d, ctx) => (stateOf(ctx).whole ? oneValue(ctx, p.offset, d) : keep([wholeSound(ctx, d)])),
  sendAll: { label: 'Send to the Z3', title: 'Send the whole sound to all six strings (heard at once, not stored)', memory: false, build: (d, ctx) => keep([wholeSound(ctx, d)]) },
  toSyx: (d, ctx) => M.sound(ctx, d),
  fromSyx: (msgs) => { const m = msgs.find(is(0x40)); return m ? P.soundOf(m) : null; },
  receive: (raw, _d, ctx) => {
    const s = stateOf(ctx), fn = fnOf(raw);
    if ((raw[0] & 0xf0) === 0xc0) { s.whole = false; ctx?.loaded?.delete?.('program'); return null; } // the unit announces the program it goes to
    if (fn === 0x4c) s.sounds = P.soundsOf(raw); else if (BAD.includes(fn)) Object.assign(s, { whole: false, sounds: null });
    if (fn !== 0x40) return null;
    s.whole = false; return P.soundOf(raw);
  },
  actions: [{ label: 'Init', title: 'A plain sound to start from (not sent until you change something or press Send)', run: (api) => { stateOf(api.ctx).whole = false; api.setData(P.initSound()); } }],
  generator: {
    parts: [{ key: 'algorithm', label: 'Algorithm', groups: ['Algorithm'] }, { key: 'lfo', label: 'LFO', groups: ['LFO'] }, ...OPS.map((op) => ({ key: op.key, label: op.name, sections: [op.key] }))],
    first: ['alg'], options: [{ key: 'roles', label: 'Keep operator roles', on: true, help: 'An operator takes its settings only from a sound in which it has the same role: heard (carrier) or modulating. Off: from any sound.' }],
    allow: (p, src, d, { options }) => { const op = OPS.find((o) => o.key === p.section); return !options.roles || !op || carrier(d, op) === carrier(src, op); },
    shorter: 'time', locks: true,
  },
  slots: {
    label: 'Sounds', banks: [[0, 'Internal']], count: SOUNDS, slotLabel: (_b, i) => num(i), name: nameOf, needs: ['sysex', 'reply'], recallNeeds: ['sysex', 'reply'], storeNeeds: ['sysex', 'reply'],
    note: () => 'Selecting a sound puts it on all six strings. The number selected on the Z3 is a program\'s and stays.',
    play: (api, _b, i) => playSound(api, i), fetch: (api, _b, i) => playSound(api, i),
    scanBank: async (api, _b, onName) => (await readSounds(api)).forEach((d, i) => onName(i, nameOf(d))),
    store: (_b, i, ctx, d) => { const list = stateOf(ctx).sounds, out = [wholeSound(ctx, d), M.writeSound(ctx, i)]; if (list) list[i] = P.kept(d); return keep(out); },
  },
  toCommon: soundToCommon, fromCommon: soundFromCommon,
};

// ------------------------------------------------------------------ program
const program = {
  key: 'program', page: 'Program', icon: '▦', label: 'Program', size: P.PROGRAM, init: P.initProgram, autoLoad: true, params: P.PROGRAM_PARAMS, cols: 2, name: () => '', namesFrom: ['sound'],
  sections: [{ key: 'common', label: 'Common' }, ...upTo(STRINGS).map((i) => ({ key: `s${i}`, label: `String ${i + 1}` }))],
  layout: [{ group: 'Reverb' }, ...upTo(STRINGS).flatMap((i) => ['', ' Playing', ' MIDI'].map((g) => ({ group: `String ${i + 1}${g}` })))],
  note: 'Changes are heard at once. Store keeps them; selecting another program on the Z3 drops them.',
  needs: ['sysex', 'reply'],
  fetch: (api) => ask(api, M.requestProgram(api.ctx), 0x49, P.programOf),
  sendParam: (p, _v, d, ctx) => { if (p.offset >= PAT.sound && p.offset < PAT.sound + STRINGS) stateOf(ctx).whole = false; return M.programValue(ctx, p.offset, d[p.offset]); },
  sendAll: { label: 'Send to the Z3', title: 'Send the whole program (heard at once, not stored)', memory: false, build: (d, ctx) => keep(wholeProgram(ctx, d)) },
  toSyx: (d, ctx) => M.program(ctx, d),
  fromSyx: (msgs) => { const m = msgs.find(is(0x49)); return m ? P.programOf(m) : null; },
  receive: (raw) => (fnOf(raw) === 0x49 ? P.programOf(raw) : null),
  multi: {
    label: 'Strings', count: STRINGS, section: (i) => `s${i}`, partLabel: (i) => `String ${i + 1}`, on: (i, d) => d[PAT.channel + i] > 0,
    columns: [{ label: 'MIDI Channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Sound', params: ['Sound'], role: 'patch' }, { label: 'Timbre Output Level', params: ['Timbre Output Level'] }, { label: 'Transpose', params: ['Transpose'] }],
    note: 'Each string plays one note at a time. Notes over MIDI are heard only in Sound Generator mode.',
  },
  slots: {
    label: 'Programs', banks: [[0, 'Internal']], count: PROGRAMS, slotLabel: (_b, i) => num(i), name: (d) => P.programWord(d), needs: ['sysex', 'reply'], storeNeeds: ['sysex', 'reply'],
    note: () => 'Programs have no names: the list shows their sounds. Program changes select programs in the guitar mode only.',
    recall: (_b, i, ctx) => { stateOf(ctx).whole = false; return [M.select(ctx, i)]; },
    fetch: async (api, _b, i) => { const d = (await readPrograms(api))[i], [all, channel] = wholeProgram(api.ctx, d); await done(api, all); await done(api, channel); return d; },
    scanBank: async (api, _b, onName) => (await readPrograms(api)).forEach((d, i) => onName(i, P.programWord(d, api.ctx?.names?.sound))),
    store: (_b, i, ctx, d) => keep([...wholeProgram(ctx, d), M.writeProgram(ctx, i)]),
  },
  toCommon: programToCommon, fromCommon: programFromCommon,
};

// ------------------------------------------------------------------ patch bank
const bank = {
  key: 'bank', page: 'Patches', icon: '▤', label: 'Patch bank', size: P.BANK, init: () => Uint8Array.from(upTo(P.BANK)), autoLoad: true, params: P.BANK_PARAMS, cols: 2, name: () => '', namesFrom: ['program'], mainlib: false, // program numbers, no sound
  layout: [{ group: 'Patches' }], groupInfo: { Patches: { wide: true } },
  note: 'The programs that patches 1 to 8 of a bank select in Patch Play.',
  needs: ['sysex', 'reply'],
  fetch: (api) => ask(api, M.requestBank(api.ctx), 0x5c, P.bankOf),
  sendParam: (_p, _v, d, ctx) => Object.assign([M.bank(ctx, d)], { sendKey: 'bank:all' }), // no message sets one of them
  sendAll: { label: 'Send to the Z3', title: 'Send the whole patch bank (not stored)', memory: false, build: (d, ctx) => [M.bank(ctx, d)] },
  toSyx: (d, ctx) => M.bank(ctx, d),
  fromSyx: (msgs) => { const m = msgs.find(is(0x5c)); return m ? P.bankOf(m) : null; },
  receive: (raw) => (fnOf(raw) === 0x5c ? P.bankOf(raw) : null),
  slots: {
    label: 'Patch banks', banks: [[0, 'Internal']], count: BANKS, slotLabel: (_b, i) => num(i), name: (d) => P.bankWord(d), needs: ['sysex', 'reply'], storeNeeds: ['sysex', 'reply'],
    note: () => 'The list shows the program numbers of the eight patches.',
    fetch: async (api, _b, i) => { const d = (await readBanks(api))[i]; await done(api, M.bank(api.ctx, d)); return d; },
    scanBank: async (api, _b, onName) => (await readBanks(api)).forEach((d, i) => onName(i, P.bankWord(d))),
    store: (_b, i, ctx, d) => keep([M.bank(ctx, d), M.writeBank(ctx, i)]),
  },
};

// ------------------------------------------------------------------ monitor texts, files, complete dump
const one = (list, at, v, other) => { const p = list.find((x) => x.offset === at); return p ? `${p.group} ${p.label} = ${formatParam(p, v - (p.bias || 0))}` : other; };
function describe(raw) {
  if (!P.isOurs(raw)) return null;
  const fn = fnOf(raw);
  if (fn === 0x41) return one(P.SOUND_PARAMS, raw[5], raw[5] === P.LFO_RATE ? (raw[6] << 7) | raw[7] : raw[6], `Name character ${raw[5] + 1}`);
  if (fn === 0x59) return one(P.PROGRAM_PARAMS, raw[5], raw[6], `value ${raw[5]} = ${raw[6]}`);
  return { 0x10: 'request the sound being played', 0x19: 'request the program being played', 0x0c: 'request the patch bank being played', 0x1c: 'request all sounds', 0x1d: 'request all programs', 0x0d: 'request all patch banks',
    0x11: `write into sound ${raw[5] + 1}`, 0x0a: `write into program ${raw[5] + 1}`, 0x0f: `write into patch bank ${raw[5] + 1}`, 0x40: `sound ${fn === 0x40 ? nameOf(P.soundOf(raw)) : ''}`.trim(), 0x49: 'program', 0x5c: 'patch bank', 0x4c: 'all sounds', 0x4d: 'all programs', 0x5d: 'all patch banks',
    0x21: 'write done', 0x22: 'write refused', 0x23: 'done', 0x24: 'refused', 0x26: 'message refused' }[fn] ?? 'Z3 message';
}
const KINDS = {
  0x40: { object: 'sound', write: 0x11, max: SOUNDS, label: 'Sound', of: P.soundOf }, 0x49: { object: 'program', write: 0x0a, max: PROGRAMS, label: 'Program', of: P.programOf }, 0x5c: { object: 'bank', write: 0x0f, max: BANKS, label: 'Patch bank', of: P.bankOf },
};
const goodWrite = (b) => Object.values(KINDS).some((k) => k.write === fnOf(b) && b[5] < k.max);
function libraryItems(msgs) {
  return msgs.flatMap((raw, m) => {
    const ctx = { channel: raw[2] & 15 }, fn = fnOf(raw), next = msgs[m + 1];
    if (fn === 0x4c) return P.soundsOf(raw).map((data, i) => ({ key: `m${m}s${i}`, label: `Sound ${i + 1}`, name: nameOf(data), object: 'sound', data, msgs: [M.sound(ctx, data), M.writeSound(ctx, i)] }));
    if (fn === 0x4d) return P.programsOf(raw).map((data, i) => ({ key: `m${m}p${i}`, label: `Program ${i + 1}`, name: '', object: 'program', data, msgs: [M.program(ctx, data), M.writeProgram(ctx, i)] }));
    if (fn === 0x5d) return P.banksOf(raw).map((data, i) => ({ key: `m${m}b${i}`, label: `Patch bank ${i + 1}`, name: '', object: 'bank', data, msgs: [M.bank(ctx, data), M.writeBank(ctx, i)] }));
    const k = KINDS[fn]; if (!k) return [];
    const data = k.of(raw), to = next && fnOf(next) === k.write && next[5] < k.max ? next : null;
    return [{ key: `m${m}`, label: to ? `${k.label} ${to[5] + 1}` : k.label, name: k.object === 'sound' ? nameOf(data) : '', object: k.object, data, msgs: [Uint8Array.from(raw), ...(to ? [Uint8Array.from(to)] : [])] }];
  });
}
const ALL_SOUNDS = 'All sounds', ALL_PROGRAMS = 'All programs', ALL_BANKS = 'All patch banks';

export default {
  simulate: () => z3Sim(),
  deviceIds: ['korg-z3'],
  coverage: `Edits all ${P.SOUND_PARAMS.length} settings and the name of a sound, all ${P.PROGRAM_PARAMS.length} settings of a program and the patch banks, live. Reads and stores the 128 sounds, 128 programs and 8 patch banks. Checked with its own OS in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x42], model: P.MODEL },
  deviceId: false, identity: false, // the messages carry the MIDI channel
  recognise: (raw) => fnOf(raw) !== null,
  isOwn: P.isOurs, isRequest: is(0x10, 0x19, 0x0c, 0x1c, 0x1d, 0x0d),
  unitSetup: [
    { name: 'MIDI IN / REMOTE switch', where: 'Rear panel, beside MIDI IN', value: 'IN', required: true, need: 'everything over MIDI.' },
    { name: 'Basic channel', where: 'SYNTH OFF, then hold FUNC and press STRING SELECT 6; DEC or INC changes it', value: 'the channel selected here', required: true, need: 'every message.', more: 'The display shows "C." and the channel. With omni on (a second point) the editor needs the channel all the same.' },
    { name: 'Sound Generator mode', where: 'Hold FUNC and press SYNTH OFF: the display shows GEN', value: 'on', need: 'playing it from a keyboard.', when: 'only without a guitar', more: 'Each string answers on its own MIDI channel (Program page).' },
  ],
  gapAfter: (raw) => ((raw[0] & 0xf0) === 0xc0 ? 100 : { 0x40: 5, 0x41: 5, 0x49: 60, 0x59: 20 }[fnOf(raw)] ?? 0),
  awaitOnSend: (raw) => {
    const fn = fnOf(raw), w = [0x11, 0x0a, 0x0f].includes(fn);
    return w || [0x40, 0x49, 0x5c, 0x4c, 0x4d, 0x5d].includes(fn) ? { answer: is(w ? WRITTEN : DONE, ...BAD), ok: is(w ? WRITTEN : DONE), timeout: 3000 } : null;
  },
  skipOnSend: (raw) => {
    if (!P.isOurs(raw)) return null;
    const f = raw[4];
    if ([0x11, 0x0a, 0x0f].includes(f) && !goodWrite(raw)) return 'write outside the memory';
    if ([0x40, 0x49, 0x5c, 0x4c, 0x4d, 0x5d].includes(f) && fnOf(raw) === null) return 'damaged dump';
    return f === 0x41 || f === 0x59 ? 'single change' : null; // it means a sound or program the unit may not have
  },
  // a file's messages are on the channel they were read on and may hold values that upset the unit (a bend range over 12)
  rewriteOnSend: (raw, ctx) => {
    const s = stateOf(ctx), n = raw[5];
    switch (fnOf(raw)) {
      case 0x40: return [wholeSound(ctx, P.soundOf(raw))];
      case 0x49: return wholeProgram(ctx, P.programOf(raw));
      case 0x5c: return [M.bank(ctx, P.bankOf(raw))];
      case 0x4c: s.sounds = null; return [M.sounds(ctx, P.soundsOf(raw))];
      case 0x4d: return [M.programs(ctx, P.programsOf(raw))];
      case 0x5d: return [M.banks(ctx, P.banksOf(raw))];
      case 0x11: s.sounds = null; return [M.writeSound(ctx, n)];
      case 0x0a: return [M.writeProgram(ctx, n)];
      case 0x0f: return goodWrite(raw) ? [M.writeBank(ctx, n)] : null;
      default: return null;
    }
  },
  sendQuestion: (msgs) => {
    const has = (fn) => msgs.some(is(fn)), few = (l) => (l.length > 6 ? `${l[0]} to ${l.at(-1)} (${l.length})` : l.join(', '));
    const list = (fn, word) => { const l = msgs.filter(is(fn)).map((b) => num(b[5])); return l.length ? `${word}${l.length > 1 ? 's' : ''} ${few(l)}` : ''; };
    const what = [has(0x4c) ? 'all 128 sounds' : '', has(0x4d) ? 'all 128 programs' : '', has(0x5d) ? 'all 8 patch banks' : '', list(0x11, 'sound'), list(0x0a, 'program'), list(0x0f, 'patch bank')].filter(Boolean);
    return what.length ? `This replaces ${what.join(' and ')} of the Z3. Go on?` : null;
  },
  describe, libraryItems,
  objects: [sound, program, bank],
  requests: [
    { label: ALL_SOUNDS, bytes: (ctx) => M.requestSounds(ctx) }, { label: ALL_PROGRAMS, bytes: (ctx) => M.requestPrograms(ctx) }, { label: ALL_BANKS, bytes: (ctx) => M.requestBanks(ctx) },
    { label: 'Sound being played', bytes: (ctx) => M.requestSound(ctx) }, { label: 'Program being played', bytes: (ctx) => M.requestProgram(ctx) }, { label: 'Patch bank being played', bytes: (ctx) => M.requestBank(ctx) },
  ],
  fullDump: [
    { request: ALL_SOUNDS, entry: 'Sounds', expect: 1, accept: is(0x4c), timeout: 9000, seconds: 4.1 }, { request: ALL_PROGRAMS, entry: 'Programs', expect: 1, accept: is(0x4d), timeout: 8000, seconds: 3.5 },
    { request: ALL_BANKS, entry: 'Patch banks', expect: 1, accept: is(0x5d), timeout: 3000, seconds: 0.1 },
  ],
  midiNotes: [
    'Notes are heard in Sound Generator mode only, on the MIDI channels of the strings; each string plays one note at a time.',
    'A program change on the basic channel selects a program in the guitar mode, patches 1-64 in Patch Play. In Sound Generator mode it selects the sound of the strings on its channel.',
    'In Sound Generator mode the sounds of the strings stay when a program is sent.',
    'The strings share one LFO: with different sounds, the first string whose sound uses the LFO sets it for all.',
    'The memory has no write protection: Store always replaces.',
    '"Err" on the display after a message it did not take goes away with the next button.',
  ],
  _test: { sound, program, bank, stateOf },
};
