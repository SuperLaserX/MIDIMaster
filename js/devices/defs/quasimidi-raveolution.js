// Quasimidi Rave-O-Lution 309 (OS 2.0E): a groovebox with four drum parts (Kick, Snare, Hihat, Perc) and a Bass-Lead
// synth, two effects and an EQ. Everything is from its OS, run in an emulator (tools/quasimidi), and its manual;
// docs/devices/quasimidi-raveolution.md. The messages and the motif format are those of the Sirius.
//
// A dump is applied at once: to what plays now (system, song settings, parts), or straight into the user memory. There
// is no store command and nothing is answered.
import * as P from './quasimidi-309-params.js';
import * as G from './quasimidi-groove.js';
import * as T from './quasimidi-309-translate.js';
import * as L from './quasimidi-309-data.js';
import { DUMP, MAKER, REQUEST, equal, fromNibbles, memoryGuard, systemChannel, toNibbles, useChannel } from './quasimidi-common.js';
import { simulate } from './quasimidi-309-sim.js';
import { keepOf, keepReads } from '../generic/groove/keep.js';

const { S, PARTS, TYPES, RAW, range, KIND, N, X } = P;
const two = (n) => String(n).padStart(2, '0'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const bytesOf = (p) => p.bytes ?? [p.offset];
/** A change as it is made: each byte of the parameter to its place in a block. */
const liveTo = (params, place) => params.map((p) => ({ ...p, send: (_v, ctx, d) => bytesOf(p).map((o) => { const at = place(o, ctx, d); return at && S.put(ctx, at, [d[o]]); }).filter(Boolean) }));
const pack = (msgs) => msgs.map((x) => S.parse(x)).filter((p) => p?.op === DUMP);

// ------------------------------------------------------------------ the unit's memory
const SETS = 0x50, PATTERNS = 0x14, SONGS = 0x15, MOTIFS = 0x77, SONG_COUNT = 16;
const isSound = (h) => h >= 5 && h <= 9, isSet = (h) => h >= SETS && h < SETS + P.SET_COUNT, isSong = (h) => h >= SONGS && h < SONGS + SONG_COUNT;
/** The bytes of a block of user memory. */
const sizeAt = (h, m) => (isSound(h) ? RAW : isSet(h) && m < 12 ? (m ? 6 : P.SET) : h === PATTERNS && m < 100 ? P.PATTERN : isSong(h) ? (m === 0 ? 8 : m === 1 ? P.COMMON : m === 2 ? 4 * G.STEPS : m <= G.STEPS + 1 ? 4 : m === 0x66 ? 2 * RAW : m === 0x67 ? RAW : undefined) : undefined);
const placeText = (h, m) => (h === 0 ? 'system' : h === 1 ? (m === 0 ? 'song settings now' : m < 6 ? `${PARTS[m - 1]} now` : m < 14 ? `loop track ${m - 5} now` : m < 16 ? `Ext ${m - 13} now` : `address 1 ${m}`) : h === 3 ? 'song name now' : h === 4 ? `song step ${m + 1} now` : isSound(h) ? `${TYPES[h - 5]} sound ${two(m)}`
  : (h >= 0x0a && h < 0x14) || isSet(h) ? `percussion set ${h - (isSet(h) ? SETS : 0x0a)}` : h === PATTERNS ? `pattern P${two(m)}` : isSong(h) ? `song ${h - SONGS + 1}` : h === MOTIFS ? `motif USR ${two(m)}` : `address ${h.toString(16)} ${m.toString(16)}`);
const guard = memoryGuard(S, { size: sizeAt, label: placeText });
/** 77 7F 7F empties the whole motif memory; motifs from 100 up are the master tracks of the songs. */
const harmful = (raw) => { const p = S.parse(raw); return !!p && p.op === DUMP && p.h === MOTIFS && p.m > 99; };
const readHalves = async (api, at, n) => fromNibbles(await S.read(api, at, n));

/** An object that is one place of user memory: opened, changed here, written with Send or Store. */
const slotOf = new WeakMap(); // the open unit -> { key: place }
const slots = (ctx) => { const k = ctx?.loadedKeys ?? ctx?.loaded ?? slotOf; if (!slotOf.has(k)) slotOf.set(k, {}); return slotOf.get(k); };
const slotNow = (ctx, key) => slots(ctx)[key] ?? 0;
function memoryObject({ key, count, label, read, messages, text, plain = (d) => d, ...rest }) {
  const verify = async (api, i, d) => { if (!equal(plain(await read(api, i)), plain(d))) throw new Error(`The 309 did not take ${text(i)}. Try again.`); };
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
    }, guard.putBack],
    slots: {
      label, banks: [[0, label]], count: () => count, namesOnOpen: false, scannable: () => false, name: () => '', slotLabel: (_b, i) => text(i, true), writable: () => true,
      fetch: async (api, _b, i) => { const d = await read(api, i); slots(api.g)[key] = i; return d; },
      store: (_b, i, ctx, d) => { slots(ctx)[key] = i; return messages(i, ctx, d); },
      stored: async (api, _b, i, d) => { await verify(api, i, d); return true; },
      storeQuestion: (_b, i) => `Write this over ${text(i)}?`,
    },
    toSyx: (d, ctx) => messages(slotNow(ctx, key), ctx, d),
  };
}

// ------------------------------------------------------------------ system
/** Reads the system block; a unit on another system channel is looked for. The identity answer names its boards. */
async function openSystem(api) {
  P.setBoards(api.g, P.readBoards(api.g.identityReply));
  const first = systemChannel(api.g);
  for (const ch of [first, ...range(16).filter((x) => x !== first)]) {
    useChannel(api.g, ch);
    try { return await S.read(api, [0, 0], P.SYSTEM, ch === first ? 1500 : 200); } catch (err) { if (err?.cancelled || err?.closed) throw err; }
  }
  useChannel(api.g, first);
  throw new Error('No answer from the 309. Connect both MIDI IN and OUT.');
}
const system = {
  key: 'system', page: 'System', icon: '⚙', label: 'System settings', size: P.SYSTEM, autoLoad: true, mainlib: false, cols: 4, init: P.initSystem, fetch: openSystem, name: () => '',
  params: liveTo(P.SYSTEM_PARAMS, (o) => [0, 0, o]).map((p) => (p.key === 'chan' ? { ...p, sendKey: null, send: (v, ctx) => { const out = S.put(ctx, [0, 0, 0], [v]); useChannel(ctx, v); return out; } } : p)),
  toSyx: (d, ctx) => S.put(ctx, [0, 0], d), fromSyx: (msgs) => { const p = pack(msgs).find((x) => x.h === 0 && x.l === 0 && x.data.length === P.SYSTEM); return p ? p.data : null; },
};
/** Messages for a part's channel. */
const chan = (ctx, part) => (systemChannel(ctx) + part) & 15;
const loadSound = (ctx, part, n) => [[0xc0 | chan(ctx, part), n]];

// ------------------------------------------------------------------ all parts
const multi = {
  key: 'multi', page: 'Parts', icon: '▦', label: 'Parts now', size: P.MULTI, autoLoad: true, mainlib: false, cols: 4, init: P.initMulti, name: () => '', namesFrom: ['sound'],
  params: P.MULTI_PARAMS.map((p) => {
    const part = Number(p.section.slice(1));
    if (p.role === 'patch') return { ...p, relayout: true, send: (v, ctx) => [...loadSound(ctx, part, v), S.ask(ctx, [1, part + 1], P.ROW)] };
    return { ...p, send: (_v, ctx, d) => S.put(ctx, [1, part + 1, p.offset - P.partAt(part)], [d[p.offset]]) };
  }),
  sections: [{ key: 'all', label: 'All parts' }, ...PARTS.map((label, i) => ({ key: `p${i}`, label }))],
  multi: {
    page: 'All parts', tab: 'all', label: 'Parts', count: 5, section: (i) => `p${i}`, partLabel: (i) => PARTS[i], on: () => true,
    columns: [{ label: 'Sound', params: ['Sound'], role: 'patch' }, { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'FX1 send', params: ['FX1 send'], role: 'send' }, { label: 'FX2 send', params: ['FX2 send'], role: 'send' }, { label: 'Sequencer plays', params: ['Sequencer plays'] }],
    note: (ctx) => `${PARTS[0]} receives on channel ${chan(ctx, 0) + 1}, the other parts on the channels after it. A sound has no name: the list shows what it plays.`,
  },
  fetch: async (api) => { const d = new Uint8Array(P.MULTI); for (let i = 0; i < 5; i++) d.set(await S.read(api, [1, i + 1], P.ROW), P.partAt(i)); return d; },
  receive: (raw, d) => {
    const p = S.parse(raw);
    if (p?.op !== DUMP || p.h !== 1 || p.m < 1 || p.m > 5 || p.l || p.data.length < P.ROW) return null;
    const out = Uint8Array.from(d); out.set(p.data.slice(0, P.ROW), P.partAt(p.m - 1)); return out;
  },
};

// ------------------------------------------------------------------ a sound
let part0 = 4; // the part the Sound page edits
const partNow = () => part0;
const setPart = (v) => { part0 = v; };
const typed = (data, type) => { const d = new Uint8Array(P.SOUND); d.set(data); d[KIND] = type; return d; };
const readPart = async (api, part) => typed(await S.read(api, [1, part + 1], RAW), part);
const wrongType = (d, type) => new Error(`This is a ${TYPES[d[KIND]]} sound: store it in the ${TYPES[d[KIND]]} bank, not under ${TYPES[type]}.`);
const sound = {
  key: 'sound', page: 'Sound', icon: '♪', label: 'Sound', size: P.SOUND, init: () => P.initSound(4), cols: 3, name: P.waveName,
  params: liveTo(P.SOUND_PARAMS, (o, _ctx, d) => (partNow() === d[KIND] ? [1, partNow() + 1, o] : null)),
  target: { label: 'Part', options: () => PARTS.map((x, i) => [i, x]), value: () => part0, set: (v) => setPart(Number(v)) },
  layout: ['Instrument', 'Filter', 'Envelope', 'LFO', 'Mix'].map((group) => ({ group })),
  fetch: (api) => readPart(api, partNow()),
  sendAll: { label: 'Send', title: 'Play this sound on the part. Nothing is stored', memory: false, build: (d, ctx) => { setPart(d[KIND]); return S.put(ctx, [1, d[KIND] + 1], d.slice(0, RAW)); } },
  receive: (raw, d, ctx) => {
    const at = P.CC[raw[1]];
    if ((raw[0] & 0xf0) !== 0xb0 || at === undefined || (raw[0] & 15) !== chan(ctx, partNow()) || partNow() !== d[KIND]) return null;
    const out = Uint8Array.from(d); out[at] = raw[2]; return out;
  },
  actions: [{ label: 'New sound', title: 'A plain sound for this part, here and on the unit\'s part. Nothing is stored', run: async (api) => {
    const part = partNow(), d = P.initSound(part);
    api.setData(d); api.send(S.put(api.g.ctx, [1, part + 1], d.slice(0, RAW))); api.refresh();
  } }, guard.putBack],
  slots: {
    label: 'Sounds', banks: [4, 0, 1, 2, 3].map((t) => [t, `${TYPES[t]} sounds`]), count: () => 128, namesOnOpen: true, name: P.waveName, writable: () => true, slotLabel: (_b, i) => two(i),
    fetchName: async (api, b, i) => P.waveName(typed(await S.read(api, [5 + b, i], 3), b)),
    fetch: async (api, b, i) => {
      setPart(b);
      for (const m of loadSound(api.g.ctx, b, i)) await api.g.client.send(m);
      await wait(60);
      const d = await readPart(api, b);
      if (d[1] !== i) throw new Error(b < 4 && i > 63 ? 'The 309 did not load the sound. The drum sounds from 64 up need the drum expansion.' : 'The 309 did not load the sound. Set "Receive program change" to ON on the System page.');
      return d;
    },
    recall: (b, i, ctx) => { setPart(b); return loadSound(ctx, b, i); },
    store: (b, i, ctx, d) => { if (d[KIND] !== b) throw wrongType(d, b); return S.put(ctx, [5 + b, i], d.slice(0, RAW)); },
    stored: async (api, b, i, d) => { if (!equal(await S.read(api, [5 + b, i], RAW), d.slice(0, RAW))) throw new Error('The 309 holds something else there. Try again.'); return true; },
    note: 'Edit and Play load the sound into its part. Sounds have no names: the list shows what they play. The drum sounds from 64 up need the drum expansion.',
  },
  toSyx: (d, ctx) => S.put(ctx, [1, d[KIND] + 1], d.slice(0, RAW)),
  fromSyx: (msgs) => { const p = pack(msgs).find((x) => soundType(x) !== null); return p ? P.cleanSound(typed(p.data, soundType(p))) : null; },
  category: (d) => (d[KIND] < 4 ? 'drums' : 'none'), patchKinds: ['patch'], toCommon: T.toCommon, fromCommon: T.fromCommon,
};
/** The kind of sound in a dump (user memory or a part), or null. */
function soundType(p) { const t = isSound(p.h) ? p.h - 5 : p.h === 1 && p.m > 0 && p.m < 6 ? p.m - 1 : null; return t !== null && p.l === 0 && p.data.length === RAW ? t : null; }

// ------------------------------------------------------------------ song settings
/** What a song keeps besides its steps, in a block each: the name, the settings, and the two Ext parts. */
const songNow = (ctx, d) => [S.put(ctx, [3, 0], d.slice(0, N)), S.put(ctx, [1, 0], d.slice(N, X)), S.put(ctx, [1, 0x0e], d.slice(X))];
const song = {
  key: 'song', page: 'Song settings', icon: '♫', label: 'Song settings', size: P.SONG, autoLoad: true, mainlib: false, cols: 4, init: P.initSong, name: P.songName.get, setName: P.songName.set, nameField: P.songName, namesFrom: ['sound', 'motif'],
  params: liveTo(P.SONG_PARAMS, (o) => (o < X ? [1, 0, o - N] : [1, 0x0e + (o - X >> 5), (o - X) & 31])),
  sections: [{ key: 'main', label: 'Song' }, { key: 'pads', label: 'Pads' }, { key: 'fx', label: 'Effects and EQ' }, { key: 'ext1', label: 'Ext 1' }, { key: 'ext2', label: 'Ext 2' }],
  groupInfo: { 'Pads 9 to 16: loop track': { note: 'Each pad adds one motif, on one part and with its own sound, to the pattern that plays.' } },
  note: (ctx) => { const b = P.boardsOf(ctx); return `What plays now: tempo, pads, effects, EQ. A stored song keeps them with its name and steps.${!b || b.io || b.synth ? ' Ext 1 and Ext 2 are the parts of the In/Out module and the synth expansion.' : ''}`; },
  fetch: async (api) => { const d = new Uint8Array(P.SONG); d.set(await S.read(api, [3, 0], N)); d.set(await S.read(api, [1, 0], P.COMMON), N); d.set(await S.read(api, [1, 0x0e], 2 * RAW), X); return d; },
  sendAll: { label: 'Send', title: 'Use this name and these settings now. Nothing is stored', memory: false, build: (d, ctx) => songNow(ctx, d) },
  actions: [guard.putBack],
  slots: {
    label: 'Songs', banks: [[0, 'Songs 1-16']], count: () => SONG_COUNT, slotLabel: (_b, i) => String(i + 1), name: P.songName.get, writable: () => true, namesOnOpen: true,
    fetchName: async (api, _b, i) => P.songName.get(await S.read(api, [SONGS + i, 0], 8)),
    fetch: async (api, _b, i) => { const d = await readSong(api, i); for (const m of songNow(api.g.ctx, d)) await api.g.client.send(m); return d; },
    store: (_b, i, ctx, d) => [S.put(ctx, [SONGS + i, 0], d.slice(0, N)), S.put(ctx, [SONGS + i, 1], d.slice(N, X)), S.put(ctx, [SONGS + i, 0x66], d.slice(X))],
    stored: async (api, _b, i, d) => { if (!equal((await readSong(api, i)).slice(N), d.slice(N))) throw new Error('The 309 holds something else there. Try again.'); return true; },
    note: 'Edit also makes the settings play now. Store keeps the name and the settings; the steps are on the Songs page.',
  },
  toSyx: (d, ctx) => songNow(ctx, d),
  fromSyx: (msgs) => {
    const all = pack(msgs), at = (now, m, n) => all.find((p) => p.l === 0 && p.data.length === n && (p.h === 1 ? p.m === now : isSong(p.h) && p.m === m))?.data, c = at(0, 1, P.COMMON), e = at(0x0e, 0x66, 2 * RAW), n = all.find((p) => (isSong(p.h) && p.m === 0) || p.h === 3);
    if (!c) return null;
    const d = P.initSong(); if (n) d.set(n.data.slice(0, 8)); d.set(c, N); if (e) d.set(e, X); return d;
  },
};
async function readSong(api, i) { const d = new Uint8Array(P.SONG); d.set(await S.read(api, [SONGS + i, 0], 8)); d.set(await S.read(api, [SONGS + i, 1], P.COMMON), N); d.set(await S.read(api, [SONGS + i, 0x66], 2 * RAW), X); return d; }

// ------------------------------------------------------------------ places of user memory
const pattern = memoryObject({
  key: 'pattern', page: 'Patterns', icon: '▤', label: 'Patterns', size: P.PATTERN, init: P.initPattern, params: P.PATTERN_PARAMS, count: 100, text: (i, short) => (short ? `P${two(i)}` : `pattern P${two(i)}`), namesFrom: ['sound', 'motif'],
  read: (api, i) => S.read(api, [PATTERNS, i], P.PATTERN), messages: (i, ctx, d) => [S.put(ctx, [PATTERNS, i], d)],
  sections: [{ key: 'all', label: 'All tracks' }, ...PARTS.map((label, i) => ({ key: `p${i}`, label })), { key: 'groove', label: 'Groove' }],
  multi: { page: 'All tracks', tab: 'all', label: 'Tracks', count: 5, section: (i) => `p${i}`, partLabel: (i) => PARTS[i], on: () => true, columns: [{ label: 'Motif', params: ['Motif'] }, { label: 'Sound', params: ['Sound'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'FX1 send', params: ['FX1 send'] }, { label: 'FX2 send', params: ['FX2 send'] }], note: 'A pattern gives each part a motif (its notes), a sound and its mix.' },
  fromSyx: (msgs) => pack(msgs).find((p) => p.h === PATTERNS && p.data.length === P.PATTERN)?.data ?? null,
});
const readSet = (api, i) => readHalves(api, [SETS + i, 0], P.SET);
const set = memoryObject({
  key: 'set', page: 'Percussion sets', icon: '◍', label: 'Percussion sets', size: P.SET, init: P.initSet, params: P.SET_PARAMS, count: P.SET_COUNT, text: (i, short) => (short ? `Set ${i}` : `percussion set ${i}`),
  plain: (d) => d.map((v, o) => (o % 6 === 2 ? Math.max(3, Math.min(125, v)) : v)), // the unit keeps the pan of a set inside what its outputs allow
  read: readSet, messages: (i, ctx, d) => [S.put(ctx, [SETS + i, 0], toNibbles(d))],
  layout: [{ group: 'Percussion set', wide: true, rows: P.KEYS.map((label, i) => ({ label, keys: ['i', 't', 'l', 'a', 'x', 'y'].map((k) => `${k}${i}`) })) }],
  groupInfo: { 'Percussion set': { note: 'The twelve keys of an octave, C to B. Sets 10 to 19 need the drum expansion.' } },
  fromSyx: (msgs) => { const p = pack(msgs).find((x) => !x.l && !x.m && ((isSet(x.h) && x.data.length === 2 * P.SET) || (x.h >= 0x0a && x.h < 0x14 && x.data.length === P.SET))); return !p ? null : isSet(p.h) ? fromNibbles(p.data) : p.data; },
});

// ------------------------------------------------------------------ motifs and songs
const partList = (ctx) => PARTS.map((label, i) => ({ key: `P${i}`, label, kind: i < 4 ? 'drum' : 'melodic', channel: chan(ctx, i), kit: i < 4 ? String(i) : undefined, vel: 100 }));
const DRUMS = [[[36, 'Kick']], [[38, 'Snare']], [[42, 'ClosedHH'], [46, 'OpenHH']]];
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
const ccLabel = (c) => { const at = P.CC[c]; return CC_NAMES[c] ?? (at ? P.SOUND_PARAMS.filter((p) => p.offset === at).map((p) => `${['Wave', 'Rate', 'Depth'].includes(p.label) && p.group === 'LFO' ? 'LFO: ' : ''}${p.label}`)[0] : null) ?? `Controller ${c}`; };
const stepsOf = async (api, i) => { const d = await readHalves(api, [SONGS + i, 2], 4 * G.STEPS), out = range(G.STEPS, (k) => d.slice(4 * k, 4 * k + 4)), n = out.findIndex((e) => !e[0]); return n < 0 ? out : out.slice(0, n); };
const songNames = new Map();
const newPattern = (d, ctx, more) => G.toModel(d, partList(ctx), more, P.FORMAT);
export const groove = {
  pages: ['pattern', 'song'], labels: { pattern: 'Motifs', song: 'Songs' }, ppq: G.PPQ, noteOctave: -2, parts: partList(null),
  kits: async (key, api) => {
    const i = Number(key);
    if (i < 3) return { key, label: PARTS[i], map: DRUMS[i].map(([note, label]) => ({ note, sound: label, pad: PARTS[i], label })) };
    let d = null, n = 0;
    if (api.g.connected) try { n = Math.min(P.SET_COUNT - 1, (await S.read(api, [1, 4, 2], 1))[0]); d = await readSet(api, n); } catch (err) { if (err?.cancelled) throw err; }
    return { key, label: d ? `Percussion set ${n}` : 'Perc', map: P.KEYS.map((k, s) => { const name = d ? L.PERC[d[6 * s]] : ''; return { note: 36 + s, sound: name, pad: k, label: `${k} ${name}`.trim() }; }) };
  },
  patterns: keepReads({
    label: 'Motif', banks: [[0, 'User (USR)']], count: 100, slotLabel: (_b, i) => `USR ${two(i)}`,
    empty: (_b, _i, ctx) => newPattern(null, ctx),
    read: async (api, _b, i, { auto = false } = {}) => { const d = await readMotif(api, i); if (!d && !auto) api.toast(`Motif USR ${two(i)} is empty.`, '', 3000); return newPattern(d, api.g, { tempo: tempoOf(api) }); },
    writable: () => true,
    // the unit never replaces a motif: one sent to a place in use goes to its first free place
    write: async (api, _b, i, p) => {
      const { data, report } = G.toMotif(p, P.FORMAT);
      let at = i;
      if (await readMotif(api, i)) { at = 0; while (at < 100 && await readMotif(api, at)) at++; }
      if (at > 99) throw new Error('All 100 user motifs are in use. Clear one on the unit (RECORD, [Patt.], page 3), then send again.');
      await api.g.client.send(S.put(api.g.ctx, [MOTIFS, at], toNibbles(data)));
      keepOf(api.g).drop(`motif${at}`);
      const now = await readMotif(api, at);
      if (!now || !G.sameMotif(now, data, P.FORMAT)) throw new Error('The 309 did not take the motif. Its motif memory may be full.');
      return at === i ? report : [`USR ${two(i)} was in use, and the 309 does not replace a motif by MIDI. It is now USR ${two(at)}. Choose it on the Patterns page.`, ...report];
    },
    toSyx: (p, _b, i, ctx) => S.put(ctx, [MOTIFS, i], toNibbles(G.toMotif(p, P.FORMAT).data)),
    grids: [[6, '1/16'], [3, '1/32'], [4, '1/16 triplet'], [8, '1/8 triplet'], [12, '1/8'], [24, '1/4']], lengths: range(8, (i) => [i + 1, `${i + 1} bar${i ? 's' : ''}`]),
    limits: { grid: 1, length: G.MAX_BARS * 96, velocity: [1, 127], range: [G.FIRST, G.LAST], maxGate: G.MAX_BARS * 96 },
    note: () => 'A motif holds the notes of all five parts. A step sets a note, its velocity and its length. On step 1, Track bars is the length of the part\'s own loop and Sound the sound number kept with it. A pattern chooses the motif and the sound of each part. ROM motifs cannot be read.',
  }, { key: (_b, i) => `motif${i}` }),
  songs: keepReads({
    label: 'Song', count: SONG_COUNT, slotLabel: (i) => `${i + 1} ${songNames.get(i) ?? ''}`.trim(), patternChoices: () => range(100, (i) => [i, `P${two(i)}`]),
    read: async (api, i) => { const name = P.songName.get(await S.read(api, [SONGS + i, 0], 8)); songNames.set(i, name); return { name, steps: G.songSteps(await stepsOf(api, i), PARTS, 0) }; },
    write: async (api, i, s) => {
      const list = s.steps.slice(0, G.STEPS).map((x) => G.stepBytes(x, PARTS, 0)), m = S.put(api.g.ctx, [SONGS + i, 2], toNibbles([...list, ...(list.length < G.STEPS ? [[0, 0, 0, 0x1f]] : [])].flat()));
      await guard.beforeWrite(api, [m]);
      await api.g.client.send(m);
      const now = await stepsOf(api, i);
      if (now.length !== list.length || now.some((e, k) => !equal(e, Uint8Array.from(list[k])))) throw new Error('The 309 holds other steps now. Send again.');
    },
    columns: G.songColumns(PARTS), maxSteps: G.STEPS,
    note: 'A step plays a pattern for a number of bars. Transpose moves the Bass part. The name, tempo and effects are on the Song settings page. The master track stays on the unit.',
  }, { key: (i) => `song${i}` }),
  mixer: { object: 'multi', parts: range(5) },
  transport: { tempo: { min: 50, max: 250, step: 1 }, start: () => [0xfa], cont: () => [0xfb], stop: () => [0xfc], unitNote: 'The 309 plays the pattern or song selected on it. It follows this clock with "Sync" on External (System page).' },
  motion: { controls: (p, part) => G.lanes(p, part, ccLabel, P.FORMAT) },
  ctlLabel: (ctl) => (ctl === G.LEN ? 'Track bars' : ctl === G.SOUND ? 'Sound' : ccLabel(ctl)), ctlRange: (ctl) => (ctl === G.LEN ? { min: 1, max: 8 } : { min: 0, max: 127 }),
  audition: (part, note, vel, ctx) => { const i = PARTS.findIndex((_, k) => `P${k}` === (part?.key ?? part)), ch = chan(ctx, i < 0 ? 4 : i); return [[0x90 | ch, note, vel], [0x80 | ch, note, 0]]; },
  fileName: (_b, i) => `309 motif ${two(i)}`,
};
const tempoOf = (api) => { const d = api.g.objectData?.song; return d ? (d[N] << 1 | (d[N + 1] & 1)) || 120 : 120; };

// ------------------------------------------------------------------ monitor text, library, dump
function describe(raw) {
  const p = S.parse(raw);
  if (!p) return raw?.[0] === 0xf0 && raw[1] === MAKER && raw[3] === S.model ? 'Rave-O-Lution 309 message' : null;
  return `Rave-O-Lution 309 ${p.op === REQUEST ? 'request' : 'dump'}: ${harmful(raw) && p.m === 127 ? 'clear all user motifs' : p.h === MOTIFS && p.m > 99 ? `master track of song ${p.m - 99}` : placeText(p.h, p.m)}${p.l ? `, byte ${p.l}` : ''}`;
}
function libraryItems(msgs) {
  const out = [], songs = new Map();
  for (const m of msgs) {
    const p = S.parse(m);
    if (!p || p.op !== DUMP) continue;
    const type = soundType(p);
    if (type !== null) { const d = P.cleanSound(typed(p.data, type)); out.push({ key: `s${p.h}.${p.m}`, label: p.h === 1 ? `${PARTS[p.m - 1]} now` : `${TYPES[type]} ${two(p.m)}`, name: P.waveName(d), object: 'sound', data: d, msgs: [m] }); } else if (isSong(p.h)) {
      if (!songs.has(p.h)) { const item = { key: `song${p.h}`, label: `Song ${p.h - SONGS + 1}`, name: '', object: null, msgs: [] }; songs.set(p.h, item); out.push(item); }
      songs.get(p.h).msgs.push(m);
    } else {
      const object = p.h === PATTERNS ? 'pattern' : p.h === 0 ? 'system' : isSet(p.h) || (p.h >= 0x0a && p.h < 0x14) ? 'set' : null, data = object && { pattern, system, set }[object].fromSyx([m]), t = placeText(p.h, p.m);
      out.push({ key: `x${p.h}.${p.m}.${p.l}`, label: t[0].toUpperCase() + t.slice(1), name: '', object: data ? object : null, ...(data ? { data } : {}), msgs: [m] });
    }
  }
  for (const it of songs.values()) { const d = song.fromSyx(it.msgs); if (d) { it.object = 'song'; it.data = d; it.name = P.songName.get(d); } }
  return out;
}
const step = (label, entry, group, at, n, more = {}) => ({ label, entry, group, bytes: (ctx) => S.ask(ctx, at, n), accept: (raw) => S.isDump(raw, at, n), expect: 1, timeout: 1200 + (n ?? 1000) * 2, retry: 1, seconds: ((n ?? 300) + 20) / 3125, ...more });
/** An empty place answers nothing: a second question, for one system byte, ends its step at once. */
const motifStep = (i) => step(`Motif USR ${two(i)}`, 'User motifs', 'Motifs', [MOTIFS, i], undefined, { bytes: (ctx) => [S.ask(ctx, [MOTIFS, i]), S.ask(ctx, [0, 0, 1 + (i % 9)], 1)], end: (raw) => S.isDump(raw, [0, 0, 1 + (i % 9)], 1), silentOk: true, retry: 0 });

const def = {
  deviceIds: ['quasimidi-raveolution'],
  coverage: 'Edits the 309\'s sounds, song settings, patterns, motifs, songs, percussion sets and system settings, with its expansion boards, for OS 2.0E. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [MAKER] },
  deviceId: false,
  identity: (raw) => raw[5] === MAKER && raw[6] === 0x25,
  describeIdentity: (raw) => { const b = P.readBoards(raw); if (!b) return null; const have = [b.drum && 'drum expansion', b.synth && 'synth expansion', b.io && 'In/Out module'].filter(Boolean); return `Rave-O-Lution 309, OS ${b.version}${have.length ? `, ${have.join(', ')}` : ''}`; },
  speedTest: { read: true },
  minGap: 10,
  gapAfter: (bytes) => { if (bytes?.[0] !== 0xf0) return (bytes?.[0] & 0xf0) === 0xc0 ? 40 : 0; const p = S.parse(bytes); return p?.op === DUMP ? 5 + Math.ceil(p.data.length * 2.4) : 5; },
  unitSetup: [
    { name: 'RxPrgChg', value: 'ON', where: 'EDIT, page 4, [System], page 4', need: 'loading sounds: Play, Edit and the sound lists.', more: 'It is ON as delivered. Reading, changing and storing work without it. The editor finds the system channel by itself.' },
    { name: 'MidiSync', value: 'EXT', where: 'EDIT, page 4, [System], page 3', need: 'the tempo and Play from the editor.', when: 'you play from here', more: 'It is on the System page of the editor too.' },
  ],
  describe, libraryItems, simulate, groove,
  recognise: (raw) => S.parse(raw)?.op === DUMP, isOwn: (raw) => raw?.[1] === MAKER && raw[3] === S.model, isRequest: (raw) => S.parse(raw)?.op === REQUEST,
  neverSend: (raw) => (harmful(raw) ? 'It clears user motifs or lands in the wrong place.' : null),
  skipOnSend: (raw) => (harmful(raw) ? 'message(s) for the master tracks or that clear all user motifs' : S.parse(raw)?.op === REQUEST ? 'request(s)' : null),
  beforeWrite: guard.beforeWrite,
  objects: [system, song, multi, sound, pattern, set],
  requests: [
    { label: 'System settings', bytes: (ctx) => S.ask(ctx, [0, 0], P.SYSTEM), needs: 'reply' }, { label: 'Song settings now', bytes: (ctx) => S.ask(ctx, [1, 0], P.COMMON), needs: 'reply' },
    ...PARTS.map((label, i) => ({ label: `${label} now`, bytes: (ctx) => S.ask(ctx, [1, i + 1], RAW), needs: 'reply' })),
  ],
  fullDump: [
    step('System settings', 'System settings', 'System', [0, 0], P.SYSTEM), step('Song settings now', 'Song settings now', 'System', [1, 0], P.COMMON),
    ...range(5).flatMap((t) => range(128, (i) => step(`${TYPES[t]} ${two(i)}`, `${TYPES[t]} sounds`, 'Sounds', [5 + t, i], RAW))),
    ...range(P.SET_COUNT, (i) => step(`Percussion set ${i}`, 'Percussion sets', 'Percussion sets', [SETS + i, 0], P.SET)),
    ...range(100, (i) => step(`Pattern P${two(i)}`, 'Patterns', 'Patterns', [PATTERNS, i], P.PATTERN)),
    ...range(100, (i) => motifStep(i)),
    ...range(SONG_COUNT).flatMap((i) => [[0, 8, 'name'], [1, P.COMMON, 'settings'], [2, 4 * G.STEPS, 'steps'], [0x66, 2 * RAW, 'Ext parts']].map(([m, n, what]) => step(`Song ${i + 1}, ${what}`, 'Songs', 'Songs', [SONGS + i, m], n))),
  ],
  midiNotes: [
    'The parts receive on five channels from the system channel up: Kick, Snare, Hihat, Perc, Bass. With the In/Out module or the synth expansion, Ext 1 and Ext 2 follow.',
    'A program change loads a user sound into a part.',
    'Controllers that move a sound: 7 mix level, 10 pan, 11 level, 12 instrument, 14 tune, 16 cutoff, 17 resonance, 18 to 21 the envelope, 26 to 31 the LFO, 91 and 93 the effect sends. The unit sends the same.',
    'A motif sent by MIDI never replaces another one, and the master tracks of the songs cannot be written. The message that clears all motifs is blocked here.',
  ],
};
export default def;
export const _test = { S, system, song, multi, sound, pattern, set, guard, harmful, describe, libraryItems, readMotif, sizeAt, ccLabel };
