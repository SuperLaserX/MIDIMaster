// Quasimidi Sirius (OS 2.05a): a groovebox synthesizer with seven parts (Kick, Snare, Hihat, Perc and three Synths), a
// vocoder, two effects and an arpeggiator. Everything is from its OS, run in an emulator (tools/quasimidi), and its
// manual's System Exclusive format; docs/devices/quasimidi-sirius.md.
//
// A dump is applied at once: to what plays now (system, song settings, parts), or straight into the user memory. There
// is no store command and nothing is answered.
import * as P from './quasimidi-sirius-params.js';
import * as G from './quasimidi-groove.js';
import * as V from './quasimidi-vocoder.js';
import * as T from './quasimidi-sirius-translate.js';
import * as L from './quasimidi-sirius-data.js';
import { DUMP, MAKER, REQUEST, equal, fromNibbles, memoryGuard, systemChannel, toNibbles, useChannel } from './quasimidi-common.js';
import { simulate } from './quasimidi-sirius-sim.js';
import { keepOf, keepReads } from '../generic/groove/keep.js';

const { S, PARTS, TYPES, range, typeOf, soundSize, soundLabel, KIND } = P;
const two = (n) => String(n).padStart(2, '0'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const bytesOf = (p) => p.bytes ?? [p.offset];
/** A change as it is made: each byte of the parameter to its place in a block. */
const liveTo = (params, place) => params.map((p) => ({ ...p, send: (_v, ctx, d) => bytesOf(p).map((o) => { const at = place(o, ctx, d); return at && S.put(ctx, at, [d[o]]); }).filter(Boolean) }));
const pack = (msgs) => msgs.map((x) => S.parse(x)).filter((p) => p?.op === DUMP);

// ------------------------------------------------------------------ the unit's memory
const SETS = 0x0a, PATTERNS = 0x33, SONGS = 0x34, VOCODERS = 0x54, MOTIONS = 0x64, MOTIFS = 0x77;
/** The bytes of a block of user memory (as they are sent). */
const sizeAt = (h, m) => (h >= 5 && h <= 9 && m < 96 ? soundSize(h - 5) : h >= SETS && h < SETS + 20 && m < 12 ? (m ? 8 : P.SET) : h === PATTERNS && m < 100 ? P.PATTERN : h >= SONGS && h < SONGS + 16 ? (m === 0 ? 8 : m === 1 ? P.COMMON : m === 2 ? 4 * G.STEPS : m <= G.STEPS + 1 ? 4 : undefined)
  : h >= VOCODERS && h < VOCODERS + 16 ? (m === 0 ? V.VOCODER : m < 9 ? 36 : m === 11 ? 29 : undefined) : h >= MOTIONS && h < MOTIONS + 9 && m === 0 ? P.MOTION : undefined);
const placeText = (h, m) => (h === 0 ? 'system' : h === 1 ? (m ? `${PARTS[m - 1] ?? ''} now` : 'song settings now') : h === 2 ? 'track mutes' : h >= 5 && h <= 9 ? `${TYPES[h - 5]} sound ${soundLabel(0, m)}` : h >= SETS && h < SETS + 20 ? `percussion set ${h - SETS + 1}` : h === PATTERNS ? `pattern P${two(m)}`
  : h >= SONGS && h < SONGS + 16 ? `song ${h - SONGS + 1}` : h >= VOCODERS && h < VOCODERS + 16 ? `vocoder preset ${h - VOCODERS + 1}` : h >= MOTIONS && h < MOTIONS + 9 ? `arpeggio motion ${h - MOTIONS + 1}` : h === MOTIFS ? `motif USR ${two(m)}` : `address ${h.toString(16)} ${m.toString(16)}`);
const guard = memoryGuard(S, { size: sizeAt, label: placeText });
/** Message 77 7F 7F empties the whole motif memory. */
const harmful = (raw) => { const p = S.parse(raw); return !!p && p.h === MOTIFS && p.m > 99; };

/** Read or write a place of user memory as one block. */
const readSet = (api, i) => S.read(api, [SETS + i, 0], P.SET);
const setMessages = (i, ctx, d) => [S.put(ctx, [SETS + i, 0], d)];
const readHalves = async (api, at, n) => fromNibbles(await S.read(api, at, n));
const readVocoder = (api, i) => readHalves(api, [VOCODERS + i, 0], V.VOCODER);
const vocoderMessages = (i, ctx, d) => [S.put(ctx, [VOCODERS + i, 0], toNibbles(d))];

/** An object that is one place of user memory: opened, changed here, written with Send or Store. */
const slotOf = new WeakMap(); // the open unit -> { key: place }
const slots = (ctx) => { const k = ctx?.loadedKeys ?? ctx?.loaded ?? slotOf; if (!slotOf.has(k)) slotOf.set(k, {}); return slotOf.get(k); };
const slotNow = (ctx, key) => slots(ctx)[key] ?? 0;
function memoryObject({ key, count, label, read, messages, text, ...rest }) {
  const verify = async (api, i, d) => { if (!equal(await read(api, i), d)) throw new Error(`The Sirius did not take ${text(i)}. Try again.`); };
  return {
    key, label, notLive: true, mainlib: false, cols: 4,
    note: (ctx) => `This is ${text(slotNow(ctx, key))}. Changes stay here until Send, which writes them over it.`,
    fetch: (api) => read(api, slotNow(api.g, key)),
    ...rest,
    actions: [{
      label: 'Send', title: 'Write it into its place on the unit', sends: true, run: async (api) => {
        const i = slotNow(api.g, key), d = Uint8Array.from(api.data), msgs = messages(i, api.g.ctx, d);
        await guard.beforeWrite(api, msgs);
        for (const x of msgs) await api.g.client.send(x);
        await verify(api, i, d);
        api.toast(`Sent to ${text(i)}`, 'good', 1500);
        return true;
      },
    }, guard.putBack, ...(rest.actions ?? [])],
    slots: {
      label, banks: [[0, label]], count: () => count, namesOnOpen: false, scannable: () => !!rest.slots?.fetchName, name: () => '', slotLabel: (_b, i) => text(i, true), writable: () => true,
      fetch: async (api, _b, i) => { const d = await read(api, i); slots(api.g)[key] = i; return d; },
      store: (_b, i, ctx, d) => { slots(ctx)[key] = i; return messages(i, ctx, d); },
      stored: async (api, _b, i, d) => { await verify(api, i, d); return true; },
      storeQuestion: (_b, i) => `Write this over ${text(i)}?`,
      ...rest.slots,
    },
    toSyx: (d, ctx) => messages(slotNow(ctx, key), ctx, d),
  };
}

// ------------------------------------------------------------------ system
/** Reads the system block; a unit on another system channel is looked for. */
async function openSystem(api) {
  const first = systemChannel(api.g);
  for (const ch of [first, ...range(16).filter((x) => x !== first)]) {
    useChannel(api.g, ch);
    try { return await S.read(api, [0, 0], P.SYSTEM, ch === first ? 1500 : 200); } catch (err) { if (err?.cancelled || err?.closed) throw err; }
  }
  useChannel(api.g, first);
  throw new Error('No answer from the Sirius. Connect both MIDI IN and OUT.');
}
const system = {
  key: 'system', page: 'System', icon: '⚙', label: 'System settings', size: P.SYSTEM, autoLoad: true, mainlib: false, cols: 4, init: P.initSystem, fetch: openSystem, name: () => '',
  params: liveTo(P.SYSTEM_PARAMS, (o) => [0, 0, o]).map((p) => (p.key === 'chan' ? { ...p, sendKey: null, send: (v, ctx) => { const out = S.put(ctx, [0, 0, 0], [v]); useChannel(ctx, v); return out; } } : p)),
  toSyx: (d, ctx) => S.put(ctx, [0, 0], d), fromSyx: (msgs) => { const p = pack(msgs).find((x) => x.h === 0 && x.l === 0 && x.data.length === P.SYSTEM); return p ? p.data : null; },
};
/** Messages for a part's channel. */
const chan = (ctx, part) => (systemChannel(ctx) + part) & 15;
const loadSound = (ctx, part, bank, n) => [[0xb0 | chan(ctx, part), 0, bank], [0xc0 | chan(ctx, part), n]];

// ------------------------------------------------------------------ all parts
const NOW = 'A new sound brings its own mix values.';
const multi = {
  key: 'multi', page: 'Parts', icon: '▦', label: 'Parts now', size: P.MULTI, autoLoad: true, mainlib: false, cols: 4, init: P.initMulti, name: () => '', namesFrom: ['sound'],
  params: P.MULTI_PARAMS.map((p) => {
    const part = Number(p.section.slice(1));
    if (p.role === 'patch') return { ...p, relayout: true, send: (v, ctx) => [...loadSound(ctx, part, v >> 7, v & 127), S.ask(ctx, [1, part + 1], P.ROW)] };
    if (p.label === 'Mute') return { ...p, send: (v, ctx) => S.put(ctx, [2, 0, part], [v]) };
    return { ...p, send: (_v, ctx, d) => S.put(ctx, [1, part + 1, p.offset - P.partAt(part)], [d[p.offset]]) };
  }),
  sections: [{ key: 'all', label: 'All parts' }, ...PARTS.map((label, i) => ({ key: `p${i}`, label }))],
  multi: {
    page: 'All parts', tab: 'all', label: 'Parts', count: 7, section: (i) => `p${i}`, partLabel: (i) => PARTS[i],
    columns: [{ label: 'Sound', params: ['Sound'], role: 'patch' }, { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'FX1 send', params: ['FX1 send'], role: 'send' }, { label: 'FX2 send', params: ['FX2 send'], role: 'send' }, { label: 'Mute', params: ['Mute'], role: 'mute' }, { label: 'Sequencer plays', params: ['Sequencer plays'] }],
    on: (i, d) => !d[P.MUTE + i],
    note: (ctx) => `${PARTS[0]} receives on channel ${chan(ctx, 0) + 1}, the other parts on the channels after it. ${NOW}`,
  },
  fetch: async (api) => { const d = new Uint8Array(P.MULTI); for (let i = 0; i < 7; i++) d.set(await S.read(api, [1, i + 1], P.ROW), P.partAt(i)); d.set(await S.read(api, [2, 0], 7), P.MUTE); return d; },
  receive: (raw, d) => {
    const p = S.parse(raw), out = Uint8Array.from(d);
    if (p?.op === DUMP && p.h === 1 && p.m > 0 && p.m < 8 && !p.l && p.data.length >= P.ROW) { out.set(p.data.slice(0, P.ROW), P.partAt(p.m - 1)); return out; }
    return null;
  },
};

// ------------------------------------------------------------------ a sound
let part0 = 4; // the part the Sound page edits
const partNow = () => part0;
const setPart = (_ctx, v) => { part0 = v; };
const readPart = async (api, part) => { const type = typeOf(part), d = new Uint8Array(P.SOUND); d.set(await S.read(api, [1, part + 1], soundSize(type))); d[KIND] = type; return d; };
const partFor = (ctx, type) => (typeOf(partNow(ctx)) === type ? partNow(ctx) : type);
const ROM_BANKS = [...range(4, (t) => [8 + t, `${TYPES[t]} ROM`]), ...range(3, (b) => [12 + b, `Synth ROM ${'ABC'[b]}`])];
const BANKS = [[4, 'Synth user'], ...ROM_BANKS.slice(4), ...range(4).flatMap((t) => [[t, `${TYPES[t]} user`], ROM_BANKS[t]])];
/** A slot bank: { type, bank (0 user, 1-3 ROM) }. */
const bankOf = (b) => (b < 5 ? { type: b, bank: 0 } : b < 12 ? { type: b - 8, bank: 1 } : { type: 4, bank: b - 11 });
const soundParams = liveTo(P.SOUND_PARAMS, (o, ctx, d) => (typeOf(partNow(ctx)) === d[KIND] ? [1, partNow(ctx) + 1, o] : null));
const wrongType = (d, type) => new Error(`This is a ${TYPES[d[KIND]]} sound: store it in the ${TYPES[d[KIND]]} bank, not under ${TYPES[type]}.`);
const typed = (data) => { const d = new Uint8Array(P.SOUND); d.set(data); return d; };
const sound = {
  key: 'sound', page: 'Sound', icon: '♪', label: 'Sound', size: P.SOUND, init: () => P.initSound(4), params: soundParams, cols: 3, name: P.soundName.get, setName: P.soundName.set, namesFrom: ['set'],
  nameField: { ...P.soundName, send: (d, ctx) => S.put(ctx, [1, partNow(ctx) + 1, 0], d.slice(0, 8)) },
  target: { label: 'Part', options: () => PARTS.map((x, i) => [i, x]), value: () => part0, set: (v) => { part0 = Number(v); } },
  layout: ['Oscillator', 'Pitch envelope', 'Filter', 'Filter envelope', 'Amplifier', 'Amplifier envelope', 'LFO', 'Modulation wheel', 'Arpeggiator', 'Mix'].map((group) => ({ group })),
  fetch: (api) => readPart(api, partNow(api.g)),
  sendAll: { label: 'Send', title: 'Play this sound on the part. Nothing is stored', memory: false, build: (d, ctx) => { const part = partFor(ctx, d[KIND]); setPart(ctx, part); return S.put(ctx, [1, part + 1], d.slice(0, soundSize(d[KIND]))); } },
  receive: (raw, d, ctx) => {
    const at = P.CC[raw[1]];
    if ((raw[0] & 0xf0) !== 0xb0 || at === undefined || (raw[0] & 15) !== chan(ctx, partNow(ctx)) || typeOf(partNow(ctx)) !== d[KIND]) return null;
    const out = Uint8Array.from(d); out[at] = raw[2]; return out;
  },
  actions: [{ label: 'New sound', title: 'A plain sound for this part, here and on the unit\'s part. Nothing is stored', run: async (api) => {
    const part = partNow(api.g), d = P.initSound(typeOf(part));
    api.setData(d); api.send(S.put(api.g.ctx, [1, part + 1], d.slice(0, soundSize(d[KIND])))); api.refresh();
  } }, guard.putBack],
  slots: {
    label: 'Sounds', banks: BANKS, count: () => 96, namesOnOpen: true, name: P.soundName.get, writable: (b) => b < 5,
    slotLabel: (b, i) => soundLabel(bankOf(b).bank, i),
    fetchName: async (api, b, i) => { const { type, bank } = bankOf(b); return bank ? P.romName(type, bank, i) : P.soundName.get(await S.read(api, [5 + type, i], 8)); },
    fetch: async (api, b, i) => {
      const { type, bank } = bankOf(b), part = partFor(api.g, type);
      setPart(api.g, part);
      for (const m of loadSound(api.g.ctx, part, bank, i)) await api.g.client.send(m);
      await wait(60);
      const d = await readPart(api, part);
      if (d[9] !== bank || d[10] !== i) throw new Error('The Sirius did not load the sound. Set "Receive program change" to ON on the System page.');
      return d;
    },
    recall: (b, i, ctx) => { const { type, bank } = bankOf(b), part = partFor(ctx, type); setPart(ctx, part); return loadSound(ctx, part, bank, i); },
    store: (b, i, ctx, d) => { if (d[KIND] !== b) throw wrongType(d, b); return S.put(ctx, [5 + b, i], d.slice(0, soundSize(b))); },
    stored: async (api, b, i, d) => { if (!equal(await S.read(api, [5 + b, i], soundSize(b)), d.slice(0, soundSize(b)))) throw new Error('The Sirius holds something else there. Try again.'); return true; },
    note: 'Edit and Play load the sound into a part. User sounds are kept by kind of part.',
  },
  toSyx: (d, ctx) => S.put(ctx, [1, partFor(ctx, d[KIND]) + 1], d.slice(0, soundSize(d[KIND]))),
  fromSyx: (msgs) => { const p = pack(msgs).find((x) => soundType(x) !== null); return p ? P.cleanSound(typed([...p.data, ...Array(P.KIND - p.data.length).fill(0), soundType(p)])) : null; },
  category: (d) => (d[KIND] < 4 ? 'drums' : 'none'), patchKinds: ['patch'], toCommon: T.toCommon, fromCommon: T.fromCommon,
};
/** The kind of sound in a dump (user memory or a part), or null. */
function soundType(p) { const t = p.h >= 5 && p.h <= 9 ? p.h - 5 : p.h === 1 && p.m > 0 && p.m < 8 ? typeOf(p.m - 1) : null; return t !== null && p.l === 0 && p.data.length === soundSize(t) ? t : null; }

// ------------------------------------------------------------------ song settings
const commonOf = (ctx, d) => S.put(ctx, [1, 0], d.slice(8));
const song = {
  key: 'song', page: 'Song settings', icon: '♫', label: 'Song settings', size: P.SONG, autoLoad: true, mainlib: false, cols: 4, init: P.initSong, params: liveTo(P.SONG_PARAMS, (o) => [1, 0, o - 8]), name: P.songName.get, setName: P.songName.set, nameField: P.songName, namesFrom: ['sound', 'motif', 'vocoder'],
  sections: [{ key: 'main', label: 'Song' }, { key: 'pads', label: 'Pads' }, { key: 'fx', label: 'Effects and EQ' }, { key: 'voc', label: 'Vocoder' }, { key: 'arp', label: 'Arpeggiator' }],
  groupInfo: { 'Pads 13 to 16: loop track': { note: 'Hold the pad and the unit loops one motif on one part.' }, 'Arpeggiator now': { note: 'The settings that play now. A Synth sound brings its own when it is loaded.' } },
  note: 'What plays now: tempo, pads, effects, EQ, vocoder. A stored song keeps them with its name and steps.',
  fetch: async (api) => { const d = Uint8Array.from(api.data?.length === P.SONG ? api.data : P.initSong()); d.set(await S.read(api, [1, 0], P.COMMON), 8); return d; },
  sendAll: { label: 'Send', title: 'Use these settings now. Nothing is stored', memory: false, build: (d, ctx) => commonOf(ctx, d) },
  actions: [guard.putBack],
  slots: {
    label: 'Songs', banks: [[0, 'Songs 1-16']], count: () => 16, slotLabel: (_b, i) => String(i + 1), name: P.songName.get, writable: () => true, namesOnOpen: true,
    fetchName: async (api, _b, i) => P.songName.get(await S.read(api, [SONGS + i, 0], 8)),
    fetch: async (api, _b, i) => { const d = new Uint8Array(P.SONG); d.set(await S.read(api, [SONGS + i, 0], 8)); d.set(await S.read(api, [SONGS + i, 1], P.COMMON), 8); await api.g.client.send(commonOf(api.g.ctx, d)); return d; },
    store: (_b, i, ctx, d) => [S.put(ctx, [SONGS + i, 0], d.slice(0, 8)), S.put(ctx, [SONGS + i, 1], d.slice(8))],
    stored: async (api, _b, i, d) => { if (!equal(await S.read(api, [SONGS + i, 1], P.COMMON), d.slice(8))) throw new Error('The Sirius holds something else there. Try again.'); return true; },
    note: 'Edit also makes the settings play now. Store keeps the name and the settings; the steps are on the Songs page.',
  },
  toSyx: commonBlock, fromSyx: (msgs) => { const all = pack(msgs), c = all.find((p) => p.data.length === P.COMMON && p.l === 0 && (p.h === 1 ? p.m === 0 : p.m === 1)), n = all.find((p) => p.h >= SONGS && p.h < SONGS + 16 && p.m === 0); if (!c) return null; const d = P.initSong(); if (n) d.set(n.data.slice(0, 8)); d.set(c.data, 8); return d; },
};
function commonBlock(d, ctx) { return commonOf(ctx, d); }

// ------------------------------------------------------------------ places of user memory
const pattern = memoryObject({
  key: 'pattern', page: 'Patterns', icon: '▤', label: 'Patterns', size: P.PATTERN, init: P.initPattern, params: P.PATTERN_PARAMS, count: 100, text: (i, short) => (short ? `P${two(i)}` : `pattern P${two(i)}`), namesFrom: ['sound', 'motif'],
  read: (api, i) => S.read(api, [PATTERNS, i], P.PATTERN), messages: (i, ctx, d) => [S.put(ctx, [PATTERNS, i], d)],
  sections: [{ key: 'all', label: 'All tracks' }, ...PARTS.map((label, i) => ({ key: `p${i}`, label }))],
  multi: { page: 'All tracks', tab: 'all', label: 'Tracks', count: 7, section: (i) => `p${i}`, partLabel: (i) => PARTS[i], on: () => true, columns: [{ label: 'Motif', params: ['Motif'] }, { label: 'Sound', params: ['Sound'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'FX1 send', params: ['FX1 send'] }, { label: 'FX2 send', params: ['FX2 send'] }, { label: 'Groove', params: ['Groove'] }], note: 'A pattern gives each part a motif (its notes), a sound and its mix.' },
  fromSyx: (msgs) => pack(msgs).find((p) => p.h === PATTERNS && p.data.length === P.PATTERN)?.data ?? null,
});
const set = memoryObject({
  key: 'set', page: 'Percussion sets', icon: '◍', label: 'Percussion sets', size: P.SET, init: P.initSet, params: P.SET_PARAMS, count: 20, text: (i, short) => (short ? `Set ${i + 1}` : `percussion set ${i + 1}`),
  read: readSet, messages: setMessages,
  layout: [{ group: 'Percussion set', wide: true, rows: P.KEYS.map((label, i) => ({ label, keys: ['i', 't', 'l', 'a', 'x', 'y'].map((k) => `${k}${i}`) })) }],
  groupInfo: { 'Percussion set': { note: 'The twelve keys of an octave, C to B. Every octave plays the same set.' } },
  fromSyx: (msgs) => { const all = pack(msgs).filter((p) => p.h >= SETS && p.h < SETS + 20 && !p.l), whole = all.find((p) => p.data.length === P.SET), d = new Uint8Array(P.SET), mine = all.filter((p) => p.h === all[0].h && p.data.length === 8); if (whole) return whole.data; mine.forEach((p) => d.set(p.data, 8 * p.m)); return mine.length === 12 ? d : null; },
});
const vocoder = memoryObject({
  key: 'vocoder', page: 'Vocoder presets', icon: '≋', label: 'Vocoder presets', size: V.VOCODER, init: V.initVocoder, params: V.VOCODER_PARAMS, count: 16, text: (i, short) => (short ? String(i + 1) : `vocoder preset ${i + 1}`), name: V.vocoderName.get, setName: V.vocoderName.set, nameField: V.vocoderName,
  read: readVocoder, messages: vocoderMessages,
  note: (ctx) => `This is vocoder preset ${slotNow(ctx, 'vocoder') + 1}. The unit has no page for its filters. Send writes them over it.`,
  slots: { name: V.vocoderName.get, namesOnOpen: true, fetchName: async (api, _b, i) => V.vocoderName.get(typedTail(await readHalves(api, [VOCODERS + i, 11], 29))) },
  fromSyx: (msgs) => { const all = pack(msgs).filter((p) => p.h >= VOCODERS && p.h < VOCODERS + 16), whole = all.find((p) => p.data.length === 2 * V.VOCODER), mine = all.filter((p) => p.h === all[0].h), d = new Uint8Array(V.VOCODER); if (whole) return fromNibbles(whole.data); for (const p of mine) d.set(fromNibbles(p.data), p.m === 11 ? V.TAIL : 36 * p.m); return mine.length === 10 ? d : null; },
});
function typedTail(t) { const d = new Uint8Array(V.VOCODER); d.set(t, V.TAIL); return d; }
const motion = memoryObject({
  key: 'motion', page: 'Arpeggio motions', icon: '⋰', label: 'Arpeggio motions', size: P.MOTION, init: P.initMotion, params: P.MOTION_PARAMS, count: 9, text: (i, short) => (short ? `Motion ${i + 1}` : `arpeggio motion ${i + 1}`), layout: [{ group: 'Steps', wide: true }],
  read: (api, i) => readHalves(api, [MOTIONS + i, 0], P.MOTION), messages: (i, ctx, d) => [S.put(ctx, [MOTIONS + i, 0], toNibbles(d))],
  groupInfo: { Steps: { note: 'A step plays the held keys that are lit: key 1 is the lowest one held. Velocity, gate time and shift (early or late) are the step\'s own.', steps: { end: 'loop', height: 34, lanes: Object.fromEntries([...range(8, (i) => [`key ${i + 1}`, `Key ${i + 1}`]), ['velocity', 'Velocity'], ['gate', 'Gate'], ['shift', 'Shift']]), zero: { Shift: 64 } } } },
  fromSyx: (msgs) => { const p = pack(msgs).find((x) => x.h >= MOTIONS && x.h < MOTIONS + 9 && x.data.length === 2 * P.MOTION); return p ? fromNibbles(p.data) : null; },
});

// ------------------------------------------------------------------ motifs and songs
const partList = (ctx) => PARTS.map((label, i) => ({ key: `P${i}`, label, kind: i < 4 ? 'drum' : 'melodic', channel: chan(ctx, i), kit: i < 4 ? String(i) : undefined, vel: 100 }));
const DRUMS = [[[36, 'Kick']], [[38, 'Snare']], [[42, 'Closed'], [46, 'Open']]];
const motifName = (api, i, there) => api.g.setSlotName?.('motif', 0, i, there ? `USR ${two(i)}` : '-');
/** A user motif, or null for an empty place (the unit then answers nothing). */
async function readMotif(api, i) {
  try { const d = fromNibbles(await S.read(api, [MOTIFS, i], undefined, 1800)); motifName(api, i, true); return d; } catch (err) {
    if (err?.cancelled || err?.closed) throw err;
    await S.read(api, [0, 0], P.SYSTEM); // it answers: so the place is empty
    motifName(api, i, false);
    return null;
  }
}
const CC_NAMES = { 0: 'Pitch bend', 2: 'Pressure', 3: 'Hold pedal' };
const ccLabel = (c) => { const at = P.CC[c]; return CC_NAMES[c] ?? (at ? P.SOUND_PARAMS.filter((p) => p.offset === at && !p.bits).map((p) => `${['Attack', 'Decay', 'Sustain', 'Release', 'Amount', 'Level', 'Velocity', 'Type', 'Wave', 'Rate', 'Depth'].includes(p.label) ? `${p.group}: ` : ''}${p.label}`)[0] : null) ?? `Controller ${c}`; };
const stepsOf = async (api, i) => { const d = await S.read(api, [SONGS + i, 2], 4 * G.STEPS), out = range(G.STEPS, (k) => d.slice(4 * k, 4 * k + 4)), n = out.findIndex((e) => !e[0]); return n < 0 ? out : out.slice(0, n); };
const songNames = new Map();
export const groove = {
  pages: ['pattern', 'song'], labels: { pattern: 'Motifs', song: 'Songs' }, ppq: G.PPQ, noteOctave: -2, parts: partList(null),
  kits: async (key, api) => {
    const i = Number(key);
    if (i < 3) return { key, label: PARTS[i], map: DRUMS[i].map(([note, label]) => ({ note, sound: label, pad: PARTS[i], label: i < 2 ? label : `${PARTS[i]} ${label.toLowerCase()}` })) };
    let d = null, n = 0;
    if (api.g.connected) try { n = Math.min(19, (await S.read(api, [1, 4, 0x0f], 1))[0]); d = await readSet(api, n); } catch (err) { if (err?.cancelled) throw err; }
    return { key, label: d ? `Percussion set ${n + 1}` : 'Perc', map: P.KEYS.map((k, s) => { const name = d ? L.PERC[(d[8 * s] & 1) << 7 | d[8 * s + 1]] : ''; return { note: 36 + s, sound: name, pad: k, label: `${k} ${name}`.trim() }; }) };
  },
  patterns: keepReads({
    label: 'Motif', banks: [[0, 'User (USR)']], count: 100, slotLabel: (_b, i) => `USR ${two(i)}`,
    empty: (_b, _i, ctx) => G.toModel(null, partList(ctx)),
    read: async (api, _b, i, { auto = false } = {}) => { const d = await readMotif(api, i); if (!d && !auto) api.toast(`Motif USR ${two(i)} is empty.`, '', 3000); return G.toModel(d, partList(api.g), { tempo: tempoOf(api) }); },
    writable: () => true,
    // the unit never replaces a motif: one sent to a place in use goes to its first free place
    write: async (api, _b, i, p) => {
      const { data, report } = G.toMotif(p);
      let at = i;
      if (await readMotif(api, i)) { at = 0; while (at < 100 && await readMotif(api, at)) at++; }
      if (at > 99) throw new Error('All 100 user motifs are in use. Clear one on the unit (Pattern Edit, Clear Motif), then send again.');
      await api.g.client.send(S.put(api.g.ctx, [MOTIFS, at], toNibbles(data)));
      keepOf(api.g).drop(`motif${at}`);
      const now = await readMotif(api, at);
      if (!now || !G.sameMotif(now, data, 7)) throw new Error('The Sirius did not take the motif. Its motif memory may be full ("Memory Overflow").');
      return at === i ? report : [`USR ${two(i)} was in use, and the Sirius does not replace a motif by MIDI. It is now USR ${two(at)}. Choose it on the Patterns page.`, ...report];
    },
    toSyx: (p, _b, i, ctx) => S.put(ctx, [MOTIFS, i], toNibbles(G.toMotif(p).data)),
    grids: [[6, '1/16'], [3, '1/32'], [4, '1/16 triplet'], [8, '1/8 triplet'], [12, '1/8'], [24, '1/4']], lengths: range(8, (i) => [i + 1, `${i + 1} bar${i ? 's' : ''}`]),
    limits: { grid: 1, length: G.MAX_BARS * 96, velocity: [1, 127], range: [G.FIRST, G.LAST], maxGate: G.MAX_BARS * 96 },
    note: () => 'A motif holds the notes of all seven parts. A step sets a note, its velocity and its length. Track bars, on step 1, is the length of the part\'s own loop. Patterns choose which motif each part plays. The 200 ROM motifs cannot be read.',
  }, { key: (_b, i) => `motif${i}` }),
  songs: keepReads({
    label: 'Song', count: 16, slotLabel: (i) => `${i + 1} ${songNames.get(i) ?? ''}`.trim(), patternChoices: () => range(100, (i) => [i, `P${two(i)}`]),
    read: async (api, i) => { const name = P.songName.get(await S.read(api, [SONGS + i, 0], 8)); songNames.set(i, name); return { name, steps: G.songSteps(await stepsOf(api, i), PARTS) }; },
    write: async (api, i, s) => {
      const list = s.steps.slice(0, G.STEPS).map((x) => G.stepBytes(x, PARTS)), m = S.put(api.g.ctx, [SONGS + i, 2], [...list, ...(list.length < G.STEPS ? [[0, 0, 12, 127]] : [])].flat());
      await guard.beforeWrite(api, [m]);
      await api.g.client.send(m);
      const now = await stepsOf(api, i);
      if (now.length !== list.length || now.some((e, k) => !equal(e, Uint8Array.from(list[k])))) throw new Error('The Sirius holds other steps now. Send again.');
    },
    columns: G.songColumns(PARTS), maxSteps: G.STEPS,
    note: 'A step plays a pattern for a number of bars. Transpose moves the Synth parts. The name, tempo and effects are on the Song settings page.',
  }, { key: (i) => `song${i}` }),
  mixer: { object: 'multi', parts: range(7) },
  live: { title: 'The mute of the part on the Sirius, at once', mute: (key, on, ctx) => [S.put(ctx, [2, 0, Number(key.slice(1))], [on ? 1 : 0])] },
  transport: { tempo: { min: 40, max: 250, step: 1 }, start: () => [0xfa], cont: () => [0xfb], stop: () => [0xfc], unitNote: 'The Sirius plays the pattern or song selected on it. It follows this clock with "Sync" on External and "Receive start" on ON (System page).' },
  motion: { controls: (p, part) => G.lanes(p, part, ccLabel) },
  ctlLabel: (ctl) => (ctl === G.LEN ? 'Track bars' : ccLabel(ctl)), ctlRange: (ctl) => (ctl === G.LEN ? { min: 1, max: 8 } : { min: 0, max: 127 }),
  audition: (part, note, vel, ctx) => { const i = PARTS.findIndex((_, k) => `P${k}` === (part?.key ?? part)), ch = chan(ctx, i < 0 ? 4 : i); return [[0x90 | ch, note, vel], [0x80 | ch, note, 0]]; },
  fileName: (_b, i) => `Sirius motif ${two(i)}`,
};
const tempoOf = (api) => { const d = api.g.objectData?.song; return d ? (d[8] << 1 | (d[9] & 1)) || 120 : 120; };

// ------------------------------------------------------------------ monitor text, library, dump
function describe(raw) {
  const p = S.parse(raw);
  if (!p) return raw?.[0] === 0xf0 && raw[1] === MAKER && raw[3] === S.model ? 'Sirius message' : null;
  return `Sirius ${p.op === REQUEST ? 'request' : 'dump'}: ${p.h === MOTIFS && p.m > 99 ? 'clear all user motifs' : placeText(p.h, p.m)}${p.l ? `, byte ${p.l}` : ''}`;
}
const GROUPS = [[(h) => h >= SETS && h < SETS + 20, 'set', 'Percussion set', SETS], [(h) => h >= SONGS && h < SONGS + 16, 'song', 'Song', SONGS], [(h) => h >= VOCODERS && h < VOCODERS + 16, 'vocoder', 'Vocoder preset', VOCODERS]];
const OBJECTS = { set, song, vocoder };
function libraryItems(msgs) {
  const out = [], groups = new Map();
  for (const m of msgs) {
    const p = S.parse(m);
    if (!p || p.op !== DUMP) continue;
    const type = soundType(p), many = GROUPS.find(([is]) => is(p.h));
    if (type !== null) { const d = P.cleanSound(typed([...p.data, ...Array(KIND - p.data.length).fill(0), type])); out.push({ key: `s${p.h}.${p.m}`, label: p.h === 1 ? `${PARTS[p.m - 1]} now` : `${TYPES[type]} ${soundLabel(0, p.m)}`, name: P.soundName.get(d), object: 'sound', data: d, msgs: [m] }); } else if (many) {
      const key = `${many[1]}${p.h}`;
      if (!groups.has(key)) { const item = { key, label: `${many[2]} ${p.h - many[3] + 1}`, name: '', object: null, msgs: [], kind: many[1] }; groups.set(key, item); out.push(item); }
      groups.get(key).msgs.push(m);
    } else { const object = p.h === PATTERNS ? 'pattern' : p.h >= MOTIONS && p.h < MOTIONS + 9 ? 'motion' : p.h === 0 ? 'system' : null, t = placeText(p.h, p.m); out.push({ key: `x${p.h}.${p.m}.${p.l}`, label: t[0].toUpperCase() + t.slice(1), name: '', object, ...(object ? { data: { pattern, motion, system }[object].fromSyx([m]) } : {}), msgs: [m] }); }
  }
  for (const it of groups.values()) { const o = OBJECTS[it.kind], d = o.fromSyx(it.msgs); if (d) { it.object = it.kind; it.data = d; it.name = o.name?.(d) ?? ''; } delete it.kind; }
  return out;
}
const step = (label, entry, group, at, n, more = {}) => ({ label, entry, group, bytes: (ctx) => S.ask(ctx, at, n), accept: (raw) => S.isDump(raw, at, n), expect: 1, timeout: 1200 + (n ?? 1000) * 2, retry: 1, seconds: ((n ?? 300) + 20) / 3125, ...more });

/** An empty place answers nothing: a second question, for one system byte, ends its step at once. */
const motifStep = (i) => step(`Motif USR ${two(i)}`, 'User motifs', 'Motifs', [MOTIFS, i], undefined, { bytes: (ctx) => [S.ask(ctx, [MOTIFS, i]), S.ask(ctx, [0, 0, 1 + (i % 17)], 1)], end: (raw) => S.isDump(raw, [0, 0, 1 + (i % 17)], 1), silentOk: true, retry: 0 });

const def = {
  deviceIds: ['quasimidi-sirius'],
  coverage: 'Edits the Sirius\'s sounds, song settings, patterns, motifs, songs, percussion sets, arpeggio motions, vocoder presets and system settings, for OS 2.05a. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [MAKER] },
  deviceId: false, identity: false, describeIdentity: () => null, // the OS answers no identity request
  speedTest: { read: true },
  minGap: 10,
  gapAfter: (bytes) => { if (bytes?.[0] !== 0xf0) return (bytes?.[0] & 0xf0) === 0xc0 ? 40 : 0; const p = S.parse(bytes); return p?.op === DUMP ? 5 + Math.ceil(p.data.length * 2.4) : 5; },
  unitSetup: [
    { name: 'RxPrgChg', value: 'ON', where: 'EDIT, page 5, [System], page 6', need: 'loading sounds: Play, Edit and the sound lists.', more: 'It is ON as delivered. Reading, changing and storing work without it. The editor finds the system channel by itself.' },
    { name: 'MidiSync', value: 'EXT', where: 'EDIT, page 5, [System], page 5', need: 'the tempo and Play from the editor.', when: 'you play from here', more: 'RxStart (page 8) is ON too. Both are on the System page of the editor.' },
  ],
  describe, libraryItems, simulate, groove,
  recognise: (raw) => S.parse(raw)?.op === DUMP, isOwn: (raw) => raw?.[1] === MAKER && raw[3] === S.model, isRequest: (raw) => S.parse(raw)?.op === REQUEST,
  neverSend: (raw) => (harmful(raw) ? 'It clears all user motifs.' : null),
  skipOnSend: (raw) => (harmful(raw) ? 'message(s) that clear all user motifs' : S.parse(raw)?.op === REQUEST ? 'request(s)' : null),
  beforeWrite: guard.beforeWrite,
  objects: [system, song, multi, sound, pattern, set, vocoder, motion],
  requests: [
    { label: 'System settings', bytes: (ctx) => S.ask(ctx, [0, 0], P.SYSTEM), needs: 'reply' }, { label: 'Song settings now', bytes: (ctx) => S.ask(ctx, [1, 0], P.COMMON), needs: 'reply' },
    ...PARTS.map((label, i) => ({ label: `${label} now`, bytes: (ctx) => S.ask(ctx, [1, i + 1], soundSize(typeOf(i))), needs: 'reply' })),
  ],
  fullDump: [
    step('System settings', 'System settings', 'System', [0, 0], P.SYSTEM), step('Song settings now', 'Song settings now', 'System', [1, 0], P.COMMON),
    ...range(5).flatMap((t) => range(96, (i) => step(`${TYPES[t]} ${soundLabel(0, i)}`, `${TYPES[t]} user sounds`, 'Sounds', [5 + t, i], soundSize(t)))),
    ...range(20, (i) => step(`Percussion set ${i + 1}`, 'Percussion sets', 'Percussion sets', [SETS + i, 0], P.SET)),
    ...range(100, (i) => step(`Pattern P${two(i)}`, 'Patterns', 'Patterns', [PATTERNS, i], P.PATTERN)),
    ...range(100, (i) => motifStep(i)),
    ...range(16).flatMap((i) => [step(`Song ${i + 1}, name`, 'Songs', 'Songs', [SONGS + i, 0], 8), step(`Song ${i + 1}, settings`, 'Songs', 'Songs', [SONGS + i, 1], P.COMMON), step(`Song ${i + 1}, steps`, 'Songs', 'Songs', [SONGS + i, 2], 4 * G.STEPS)]),
    ...range(16, (i) => step(`Vocoder preset ${i + 1}`, 'Vocoder presets', 'Vocoder presets', [VOCODERS + i, 0], V.VOCODER)),
    ...range(9, (i) => step(`Arpeggio motion ${i + 1}`, 'Arpeggio motions', 'Arpeggio motions', [MOTIONS + i, 0], P.MOTION)),
  ],
  midiNotes: [
    'The parts receive on seven channels from the system channel up: Kick, Snare, Hihat, Perc, Synth 1 to 3.',
    'Controller 0 (0 user, 1 to 3 ROM A to C) and a program change 1 to 96 load a sound into a part.',
    'Controllers that move a sound: 7 level, 10 pan, 16 cutoff, 17 resonance, 18 to 21 and 33 to 36 the filter and amplifier envelopes, 27 and 28 the LFO, 91 and 93 the effect sends. The unit sends the same.',
    'A motif sent by MIDI never replaces another one. The message that clears all motifs is blocked here.',
  ],
};
export default def;
export const _test = { S, system, song, multi, sound, pattern, set, vocoder, motion, guard, harmful, describe, libraryItems, readMotif, sizeAt, ccLabel };
