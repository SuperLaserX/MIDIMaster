// Generalmusic S2R / S2 / S3 Turbo (docs/devices/gem-s2r.md): performances, sounds, kits, effects and general settings, edited live. Read from
// the operating system (MIOS 2.0) and checked by running it (tools/gem/s2r_board.mjs, tests/gem-s2r-emu.test.js), not on hardware.
//
// The unit has one edit memory for each kind of thing: the performance it plays, one sound or kit (that of the current track) and an entry of
// each effect library. Live messages change only these. Storing is a sequence of messages:
//   performance   a file for a bank other than the one that plays: so another bank is selected first, and the stored performance after it
//   sound, kit    only over a user sound that is there: open it, change everything, name the place, store
//   effect        open an entry, change it, name the place, store
// Files of the other kinds it takes wrongly (it puts them beside the ones it uses), so they never go back: see `tidySend`.

import { toast } from '../../core/ui/dom.js';
import { charRange } from '../generic/namefield.js';
import { demoUnit } from './gem-s2r-demo.js';
import { samplesPage } from './gem-s2r-samples.js';
import * as X from './gem-s2r-protocol.js';
import * as P from './gem-s2r-params.js';
import * as T from './gem-s2r-translate.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const chan = (ctx) => (ctx?.deviceId ?? 0) & 15;
const refuse = (text) => { toast(text, 'warn', 8000); return []; };
const MODEL = 'S2R', C = { performance: 1, general: 2, sound: 3, refs: 6, library: 7, kit: 8, effect: 9 };
const trimmed = (s) => s.replace(/\0.*$/s, '').trimEnd();

// ------------------------------------------------------------------ what the unit was seen to hold, for this session
const states = new WeakMap();
/** The unit has let go of the sound and the effects it held open. */
const closed = (st) => { st.open = null; st.fxOpen = [null, null]; };
/** {block, tracks: Map(n -> 12h bytes), open: {cls, entry}, map: [18 byte entries], fx: [Map, Map], fxOpen: [{number, type}] effects open for editing, banks: Map(bank -> {folder, performances: Map})} */
function stateOf(ctx) { const key = ctx?.data || states; if (!states.has(key)) states.set(key, { block: null, tracks: new Map(), open: null, map: null, fx: [null, null], fxOpen: [null, null], banks: null, files: [], slow: '' }); return states.get(key); }
const place = (e) => P.slotOf(e[12] - 1, e[13] - 1);
const entryAt = (st, bank, slot) => st.map?.find((e) => { const p = place(e); return p.bank === bank && p.slot === slot; });
const readMap = (content) => { const out = []; for (let i = 6; i + 18 <= content.length; i += 18) { const e = content.slice(i, i + 18); if (e[12] >= 1 && e[12] <= 128 && e[13] >= 1 && e[13] <= 16) out.push(e); } return out; };
/** Keeps what an answer of the unit tells. */
function learn(raw, ctx) {
  const st = stateOf(ctx), m = X.parseLive(raw), s = X.stepOf(raw);
  if (m?.cls === C.performance && m.sub === 1 && m.data.length > 0x11) st.block = m.data;
  if (m?.cls === C.performance && [2, 3].includes(m.sub) && m.data.length >= 0x12) st.tracks.set(m.item, m.data.slice(0, 0x12));
  if (s?.group === X.LIVE && X.isEnd(raw, X.LIVE)) st.fxOpen = [null, null]; // it refused: open the effect again
  if (s?.group !== X.KINDS) return;
  if (s.cmd === X.CMD.header) st.files = [];
  if ([X.CMD.header, X.CMD.packet].includes(s.cmd)) st.files.push(Array.from(raw));
  if (s.cmd !== X.CMD.end || !st.files.length) return;
  const f = X.readFiles(st.files)[0]; st.files = []; if (!f?.whole) return;
  if (f.kind === X.KIND.soundMap) st.map = readMap(f.content);
  if (f.kind === X.KIND.effect1 || f.kind === X.KIND.effect2) st.fx[f.kind - X.KIND.effect1] = P.readLibrary(f.content);
}
/** After a file or a folder the unit does not listen at once. */
const rest = (ms) => new Promise((done) => { setTimeout(done, ms); });
const ask = (api, bytes, group, take, timeout = 4000) => {
  const got = [];
  return api.g.client.request(Uint8Array.from(bytes), { collect: (_m, raw) => { const last = X.isEnd(raw, group); if (last || take(raw)) { got.push(Array.from(raw)); return true; } return false; }, complete: () => got.length > 0 && X.isEnd(got.at(-1), group), quiet: 2500, timeout }).then(() => rest(100)).then(() => got);
};
/** One live object: its bytes, [] when the unit has nothing there. */
async function read(api, cls, sub, item = 0, mode = 0) {
  const r = await api.g.client.request(Uint8Array.from(X.askLive(chan(api.ctx), cls, sub, item, mode)), { match: (_m, raw) => { const a = X.parseLive(raw); return !!a && a.cmd === X.CMD.set && a.sub === sub && a.item === item && (a.cls === cls || (cls === C.sound && a.cls === C.kit) || (cls === C.kit && a.cls === C.sound)); }, timeout: 4000 });
  learn(r.raw, api.ctx); return X.parseLive(r.raw).data;
}
/** A file by kind, or null when there is none. */
async function readFile(api, kind, bank = 0, program = 0) {
  const got = await ask(api, X.askFile(chan(api.ctx), kind, bank, program), X.KINDS, (raw) => { const s = X.stepOf(raw); return s?.group === X.KINDS && [X.CMD.header, X.CMD.packet].includes(s.cmd); });
  for (const m of got) learn(m, api.ctx);
  const f = X.readFiles(got)[0]; if (!f) return null;
  if (!f.whole) throw new Error('The answer was cut short. Try again.');
  return f;
}
async function readFolder(api, name, path) { return (await ask(api, X.askFolder(chan(api.ctx), name, path), X.FILES, (raw) => X.stepOf(raw)?.group === X.FILES && X.stepOf(raw).cmd <= 1)).map(X.folderEntry).filter(Boolean); }
const loadMap = async (api) => { if (!(await readFile(api, X.KIND.soundMap))) throw new Error('The unit sent no sound list.'); return stateOf(api.ctx).map; };
/** The current track, read now. */
async function currentTrack(api) { const b = await read(api, C.performance, 1); if (b.length < 0x14) throw new Error('The unit sent no performance.'); return b[0x11] & 15; }

// ------------------------------------------------------------------ messages
const set = (ctx, cls, sub, item, data) => X.setLive(chan(ctx), cls, sub, item, data);
const open = (ctx, cls) => X.askLive(chan(ctx), cls, 0);
/** The class 7 messages that store the open sound or kit at `entry`. */
const storeAt = (ctx, entry) => [X.askLive(chan(ctx), C.library, 1, 0, 1), set(ctx, C.library, 1, 0, [...entry, 0, 0]), X.command(chan(ctx), C.library, 0, 1, 5), X.command(chan(ctx), C.sound, 0, 0, 8)];
const allSound = (ctx, d) => [set(ctx, C.sound, 0x19, P.TO_STRUCTURE[P.structureOf(d)], Array(8).fill(0)), ...P.piecesFor(d).map(([sub, at, l]) => set(ctx, C.sound, sub, 0, d.slice(at, at + l)))];
const allKit = (ctx, d) => upTo(88).map((i) => { const at = P.keyAt(P.FIRST_KEY + i); return set(ctx, C.kit, 1, P.FIRST_KEY + i, d.slice(at, at + P.KEY_SIZE)); });
/** `d` with the name, place and date of `entry`: the unit finds the sound to store by them. */
const asEntry = (d, entry) => { const x = Uint8Array.from(d); x.set(entry.slice(0, 18)); return x; };
const NAME = (length) => ({ length, chars: charRange(32, 126), help: `Letters, digits and signs, up to ${length}` });
const NOT_OPEN = 'Click Get from device first. The changes go to the sound of the current track.';

// ------------------------------------------------------------------ performance
const FROM_UNIT = 'performance';
async function fetchPerformance(api) {
  const d = P.initPerformance(), ctx = api.ctx, client = api.g.client;
  for (const [cls, sub, at, l] of P.PERFORMANCE_PIECES) { const x = await read(api, cls, sub); if (x.length < l) throw new Error('The unit sent no performance.'); d.set(x.slice(0, l), at); }
  const now = d[0x76];
  for (const b of upTo(4)) { await client.send(Uint8Array.from(set(ctx, C.performance, 0, 0, P.blockHead(d, b)))); d.set((await read(api, C.performance, 1)).slice(0, P.BLOCK_SIZE), P.BLOCK + b * P.BLOCK_SIZE); }
  await client.send(Uint8Array.from(set(ctx, C.performance, 0, 0, P.blockHead(d, now)))); await read(api, C.performance, 1);
  d[0x56] = d[0x66] = 0x20; d[P.COUNT] = 0; // the unit's marks for "changed"
  for (const n of upTo(P.TRACKS)) {
    const x = await read(api, C.performance, 2, n), there = x.length >= P.TRACK_SIZE;
    if (there) { d.set(x.slice(0, P.TRACK_SIZE), P.TRACK + n * P.TRACK_SIZE); d[P.COUNT]++; } d[P.ORDER + n] = there ? n : 0xff;
  }
  stateOf(ctx)[FROM_UNIT] = upTo(P.TRACKS).filter((n) => P.usesTrack(d, n)); return d;
}
const blocks = (d, ctx, which = upTo(4)) => [...which.flatMap((b) => [set(ctx, C.performance, 0, 0, P.blockHead(d, b)), set(ctx, C.performance, 1, 0, d.slice(P.BLOCK + b * P.BLOCK_SIZE, P.BLOCK + (b + 1) * P.BLOCK_SIZE))]), set(ctx, C.performance, 0, 0, P.blockHead(d, d[0x76]))];
const wholeTrack = (d, n, ctx) => set(ctx, C.performance, 2, n, d.slice(P.TRACK + n * P.TRACK_SIZE, P.TRACK + (n + 1) * P.TRACK_SIZE));
const makeTrack = (n, ctx) => X.command(chan(ctx), C.performance, 2, n, 3);
function sendPerformance(d, ctx) {
  const st = stateOf(ctx), used = upTo(P.TRACKS).filter((n) => P.usesTrack(d, n)), fresh = used.filter((n) => !st[FROM_UNIT]?.includes(n));
  if (st[FROM_UNIT]) st[FROM_UNIT] = [...st[FROM_UNIT], ...fresh]; closed(st);
  return [...fresh.map((n) => makeTrack(n, ctx)), ...used.map((n) => wholeTrack(d, n, ctx)), ...P.PERFORMANCE_PIECES.map(([cls, sub, at, l]) => set(ctx, cls, sub, 0, d.slice(at, at + l))), ...blocks(d, ctx)];
}
function sendPerformanceParam(p, _v, d, ctx) {
  const at = P.performancePlace(p.offset);
  if (at.block !== undefined) return blocks(d, ctx, [at.block]);
  if (at.track === undefined) return set(ctx, at.piece[0], at.piece[1], 0, d.slice(at.piece[2], at.piece[2] + at.piece[3]));
  if (at.piece) { const [sub, o, l] = at.piece, t = P.TRACK + at.track * P.TRACK_SIZE; if (sub === 3) stateOf(ctx).open = null; return set(ctx, C.performance, sub, at.track, d.slice(t + o, t + o + l)); }
  if (!P.usesTrack(d, at.track)) return blocks(d, ctx);
  const st = stateOf(ctx); st[FROM_UNIT] = [...(st[FROM_UNIT] ?? []), at.track]; return [makeTrack(at.track, ctx), wholeTrack(d, at.track, ctx), ...blocks(d, ctx)];
}
/** The banks and what is in them, from the unit's folders. */
async function loadBanks(api) {
  const st = stateOf(api.ctx), banks = new Map();
  for (const folder of await readFolder(api, 'BANKS', 'A:\\')) {
    const c = folder.charCodeAt(10); if (c < 0x30 || c > 0x39) continue;
    const inside = (await readFolder(api, 'PERF', `A:\\BANKS\\${folder}\\`)).filter((n) => /[0-9]$/.test(n));
    banks.set(X.fromDigit(c), { folder, performances: new Map(inside.map((n) => [X.fromDigit(n.charCodeAt(10)), trimmed(n.slice(0, 10))])) });
  }
  st.banks = banks; return banks;
}
const otherBank = (st, bank) => [...(st.banks ?? [])].find(([b, x]) => b !== bank && x.performances.size);
const NO_BANKS = 'Read the names first.';
const cannotStore = (st, bank) => (!st.banks ? NO_BANKS : !st.banks.has(bank) ? `Bank ${bank + 1} is not on the ${MODEL}. Make it there first.` : !otherBank(st, bank) ? `The ${MODEL} cannot replace a performance in the bank it plays. Make a second bank with a performance first.` : null);
function storePerformance(bank, i, ctx, d) {
  const st = stateOf(ctx), no = cannotStore(st, bank); if (no) return refuse(no);
  const [away, x] = otherBank(st, bank), here = st.banks.get(bank), name = P.performanceName(d) || 'Unnamed';
  here.performances.set(i, name); st[FROM_UNIT] = upTo(P.TRACKS).filter((n) => P.usesTrack(d, n)); closed(st);
  return [X.selectPerformance(chan(ctx), away, [...x.performances.keys()][0]), ...X.buildFile(chan(ctx), { kind: X.KIND.performance, bank, program: i, name: name.padEnd(10).slice(0, 10) + String.fromCharCode(X.digit(i)), folder: here.folder, content: P.performanceToFile(d) }), X.selectPerformance(chan(ctx), bank, i)];
}
const digitText = (i) => String((i + 1) % 10);
const performance = {
  key: 'performance', page: 'Performance', icon: '▤', label: 'Performance', size: P.PERFORMANCE, init: P.initPerformance, params: P.performanceParams(), cols: 3, namesFrom: ['sound', 'kit', 'effect1', 'effect2'], autoLoad: true,
  name: P.performanceName, setName: P.namePerformance, nameField: { ...NAME(10), get: P.performanceName, set: P.namePerformance, help: 'Up to 10 characters. The unit gets the name with Store' },
  sections: [{ key: 'common', label: 'Common' }, ...upTo(P.TRACKS).map((n) => ({ key: P.trackSection(n), label: `Track ${n + 1}` }))],
  layout: [...P.COMMON_GROUPS.filter((g) => !['Keyboard', 'MIDI in'].includes(g)), ...P.TRACK_GROUPS].map((group) => ({ group })),
  groupInfo: { 'MIDI in filters': { note: 'What the track does not take from MIDI IN.' }, 'MIDI out filters': { note: 'What the track does not send to MIDI OUT.' } },
  fetch: fetchPerformance, sendParam: sendPerformanceParam,
  sendAll: { label: 'Send', memory: false, build: sendPerformance },
  multi: {
    page: 'MIDI channels', label: 'Tracks', count: P.TRACKS, section: P.trackSection, partLabel: (n, d) => { const name = d && P.nameOnTrack(d, n); return name && name !== `Track ${n + 1}` ? `${n + 1} ${name}` : `Track ${n + 1}`; }, on: (n, d) => P.usesTrack(d, n) && (d[P.BLOCK + P.BLOCK_SIZE + n] & 12) === 4,
    channels: upTo(16).map((c) => [c + 1, String(c + 1)]),
    columns: [{ label: 'Family', params: ['Family'], role: 'bank' }, { label: 'Sound', params: ['Sound'], role: 'patch' }, { label: 'In port', params: ['In port'] }, { label: 'Channel', params: ['In channel'], role: 'channel' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Transpose', params: ['Transpose'] }],
    note: 'Each track has its own port and channel.',
  },
  note: `You hear changes at once. The ${MODEL} keeps them only after Store.`,
  actions: [{ label: 'Init', title: 'Tracks 1 to 16 on channels 1 to 16', run: async (api) => api.setData(P.initPerformance()) }],
  toSyx: (d, ctx) => X.buildFile(chan(ctx), { kind: X.KIND.performance, bank: 0, program: 0, name: `${P.performanceName(d).padEnd(10)}1`, folder: 'BANK      1', content: P.performanceToFile(d) }),
  fromSyx: (msgs) => X.readFiles(msgs).filter((f) => f.kind === X.KIND.performance && f.whole).map((f) => P.performanceFromFile(f.content)).find(Boolean) ?? null,
  slots: {
    label: 'Performances', banks: upTo(10).map((b) => [b, `Bank ${b + 1}`]), count: 10, slotLabel: (_b, i) => digitText(i), name: P.performanceName, namesOnOpen: true,
    scanBank: async (api, bank, onName) => { const x = (await loadBanks(api)).get(bank); for (const i of upTo(10)) onName(i, x?.performances.get(i) ?? ''); },
    recall: (b, i, ctx) => { const st = stateOf(ctx); closed(st); st[FROM_UNIT] = null; return X.selectPerformance(chan(ctx), b, i); },
    fetch: async (api, b, i) => { const f = await readFile(api, X.KIND.performance, b, i), d = f && P.performanceFromFile(f.content); if (!d) throw new Error(`Bank ${b + 1} holds no performance ${digitText(i)}.`); return d; },
    store: storePerformance,
    storeQuestion: (b, i, ctx) => { const st = stateOf(ctx), no = cannotStore(st, b), was = st.banks?.get(b)?.performances.get(i); return no ? `${no} Nothing is sent.` : `Store this performance in bank ${b + 1}, ${digitText(i)}${was ? ` (${was})` : ''}? The ${MODEL} then plays it. Changes not stored on the ${MODEL} are lost.`; },
    stored: async (api, b, i, d) => { const f = await readFile(api, X.KIND.performance, b, i); return !!f && f.content.length === P.performanceToFile(d).length && P.performanceName(P.performanceFromFile(f.content)) === (P.performanceName(d) || 'Unnamed'); },
    note: 'The banks are in the memory of the unit. Save them to its disk: they may be lost at power off.',
  },
  toCommon: T.performanceToCommon, fromCommon: T.performanceFromCommon,
};

// ------------------------------------------------------------------ sounds and kits: the edit memory of the current track's sound
/** Puts the sound at a slot on the current track and leaves its bytes there; null: the sound that is there now. */
async function openSound(api, entry) {
  const st = stateOf(api.ctx), t = await currentTrack(api);
  if (entry) { st.tracks.set(t, entry.slice(0, 18)); await api.g.client.send(Uint8Array.from(set(api.ctx, C.performance, 3, t, entry))); }
  st.open = null; return t;
}
const readSound = async (api) => {
  const d = new Uint8Array(P.SOUND_SIZE);
  for (const [sub, at, l] of P.SOUND_PIECES) { const x = await read(api, C.sound, sub); if (!sub && x.length === 0x12) throw new Error('The current track plays a kit. Get it on the Kit page.'); if (x.length < l) throw new Error('The current track plays no sound.'); d.set(x.slice(0, l), at); }
  stateOf(api.ctx).open = { cls: C.sound, entry: Array.from(d.slice(0, 18)) }; return d;
};
const readKit = async (api) => {
  const d = P.initKit(), head = await read(api, C.kit, 0); if (head.length !== 0x12) throw new Error('The current track plays no kit. Choose one here, or on the unit.');
  d.set(head); for (const i of upTo(88)) { const x = await read(api, C.kit, 1, P.FIRST_KEY + i); if (x.length < P.KEY_SIZE) throw new Error('The unit sent no kit.'); d.set(x.slice(0, P.KEY_SIZE), P.keyAt(P.FIRST_KEY + i)); }
  stateOf(api.ctx).open = { cls: C.kit, entry: Array.from(d.slice(0, 18)) }; return d;
};
const isOpen = (ctx, cls) => stateOf(ctx).open?.cls === cls;
/** The slots of sounds (kit: false) or kits. */
const soundSlots = (kit, readNow, all) => {
  const cls = kit ? C.kit : C.sound, word = kit ? 'kit' : 'sound', fits = (e) => P.isKit(e[10]) === kit;
  const target = (ctx, b, i) => { const e = entryAt(stateOf(ctx), b, i); return e && fits(e) && P.isUser(e[10]) ? e : null; };
  const label = (_b, i) => { const { program, variation } = P.placeOf(_b, i); return P.numberText(program, variation); };
  const why = (ctx, b, i) => (!stateOf(ctx).map ? NO_BANKS : !target(ctx, b, i) ? `${label(b, i)} holds no ${word} of yours. Save a ${word} there once on the ${MODEL}: Edit Sound, save. Then read the names again.` : !stateOf(ctx).block ? 'Click Get from device first.' : null);
  return {
    label: kit ? 'Kits' : 'Sounds', banks: kit ? [...P.FAMILY_LIST].reverse() : P.FAMILY_LIST, count: 128, slotLabel: label, name: P.soundName, namesOnOpen: true,
    scanBank: async (api, bank, onName) => { const map = await loadMap(api); if (!stateOf(api.ctx).block) await currentTrack(api); const st = { map }; for (const i of upTo(128)) { const e = entryAt(st, bank, i); onName(i, e && fits(e) ? P.nameAt(Uint8Array.from(e), 0) : ''); } },
    fetch: async (api, b, i) => { const st = stateOf(api.ctx); if (!st.map) await loadMap(api); const e = entryAt(st, b, i); if (!e || !fits(e)) throw new Error(`${label(b, i)} holds no ${word}.`); await openSound(api, e); return readNow(api); },
    recall: (b, i, ctx) => { const st = stateOf(ctx), e = entryAt(st, b, i); if (!e || !st.block) return refuse(NO_BANKS); st.open = null; st.tracks.set(st.block[0x11], e.slice(0, 18)); return set(ctx, C.performance, 3, st.block[0x11], e); },
    store: (b, i, ctx, d) => {
      const no = why(ctx, b, i); if (no) return refuse(no);
      const st = stateOf(ctx), e = target(ctx, b, i); st.open = null; st.tracks.set(st.block[0x11], e.slice(0, 18));
      return [set(ctx, C.performance, 3, st.block[0x11], e), open(ctx, cls), ...all(ctx, asEntry(d, e)), ...storeAt(ctx, e)];
    },
    storeQuestion: (b, i, ctx) => { const no = why(ctx, b, i); return no ? `${no} Nothing is sent.` : `Store this ${word} over your ${word} ${label(b, i)}? It keeps its name there: ${P.nameAt(Uint8Array.from(target(ctx, b, i)), 0)}. The current track then plays it.`; },
    stored: async (api, b, i, d) => { const e = target(api.ctx, b, i); if (!e) return false; await openSound(api, e); const got = await readNow(api); return kit ? P.sameKit(got, d) : P.sameSound(got, d); },
    note: `Edit puts the ${word} on the current track. Store works only over your own ${word}s and keeps their names.`,
  };
};
const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: P.SOUND_SIZE, init: P.initSound, params: P.soundParams(), cols: 3, name: P.soundName, setName: (d, name) => P.putName(d, 0, name), sections: P.SOUND_SECTIONS,
  nameField: { ...NAME(10), get: P.soundName, set: (d, name) => P.putName(d, 0, name), help: `The name in this app. A sound on the ${MODEL} keeps its own name` },
  groupInfo: Object.fromEntries(P.ENV_GROUPS.map((g) => [g, { envelope: P.envelopeSpec }])), layout: [...P.SOUND_GROUPS, ...P.ENV_GROUPS, ...P.CURVE_GROUPS].map((group) => ({ group })),
  fetch: async (api) => { await openSound(api); return readSound(api); },
  sendParam: (p, _v, d, ctx) => {
    if (!isOpen(ctx, C.sound)) return refuse(NOT_OPEN);
    const x = asEntry(d, stateOf(ctx).open.entry); if (p.key === 'structure') return allSound(ctx, x);
    const end = p.offset + (p.size ?? 1), touched = p.key.includes('.') && P.SOUND_PIECES.some(([, at]) => at === p.offset) ? [p.offset] : [p.offset, end - 1, ...(p.also ?? [])];
    return P.piecesFor(d).filter(([, at, l]) => touched.some((o) => o >= at && o < at + l) || (p.key === 'finish' && at === 0x50) || (/^lfo/.test(p.key) && [0x7c, 0x1a4].includes(at))).map(([sub, at, l]) => set(ctx, C.sound, sub, 0, x.slice(at, at + l)));
  },
  sendAll: { label: 'Send', memory: false, build: (d, ctx) => (isOpen(ctx, C.sound) ? [open(ctx, C.sound), ...allSound(ctx, asEntry(d, stateOf(ctx).open.entry))] : refuse(NOT_OPEN)) },
  note: 'You hear changes at once on the current track. They are lost when you choose another sound: use Store.',
  actions: [{ label: 'Init', title: 'A plain sound to start from', run: async (api) => api.setData(P.initSound()) }],
  toSyx: (d, ctx) => P.SOUND_PIECES.map(([sub, at, l]) => set(ctx, C.sound, sub, 0, d.slice(at, at + l))), fromSyx: (msgs) => soundsIn(msgs)[0]?.data ?? null,
  slots: soundSlots(false, readSound, allSound), toCommon: T.soundToCommon, fromCommon: T.soundFromCommon,
};
const kit = {
  key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: P.KIT_SIZE, init: P.initKit, params: P.kitParams(), name: P.soundName, setName: (d, name) => P.putName(d, 0, name), namesFrom: ['sound', 'kit'],
  nameField: { ...NAME(10), get: P.soundName, set: (d, name) => P.putName(d, 0, name), help: `The name in this app. A kit on the ${MODEL} keeps its own name` },
  sections: upTo(9).map((o) => ({ key: `k${o + 1}`, label: `Octave ${o}` })),
  kit: {
    label: 'Kit', columns: P.KIT_COLUMNS, param: (_m, col, key) => kitParam.get(`k${key}.${col}`) ?? null, channel: (_m, g) => { const st = stateOf(g.ctx), d = g.objectData?.performance; return st.block && d ? (d[P.TRACK + st.block[0x11] * P.TRACK_SIZE + 0x17] - 1) & 15 : null; }, playTitle: 'Plays on the MIDI channel of the current track',
    maps: (d) => [{ key: 'kit', label: '', kit: { label: P.soundName(d), title: '', notes: P.keysInUse(d).map((note) => { const at = P.keyAt(note) + 2; return { note, label: P.nameAt(d, P.nameAt(d, at) === 'Empty' ? at + 0x1a : at) }; }) } }],
  },
  fetch: async (api) => { await openSound(api); return readKit(api); },
  sendParam: (p, _v, d, ctx) => { if (!isOpen(ctx, C.kit)) return refuse('Click Get from device first. The changes go to the kit of the current track.'); const key = Number(/^k(\d+)/.exec(p.key)[1]), at = P.keyAt(key); return set(ctx, C.kit, 1, key, d.slice(at, at + P.KEY_SIZE)); },
  sendAll: { label: 'Send', memory: false, build: (d, ctx) => (isOpen(ctx, C.kit) ? [open(ctx, C.kit), ...allKit(ctx, d)] : refuse('Click Get from device first. The kit goes to the current track.')) },
  note: 'You hear changes at once on the current track. They are lost when you choose another sound: use Store.',
  toSyx: (d, ctx) => [set(ctx, C.kit, 0, 0, d.slice(0, P.KIT_HEAD)), ...allKit(ctx, d)], fromSyx: (msgs) => kitsIn(msgs)[0]?.data ?? null,
  slots: soundSlots(true, readKit, allKit), toCommon: T.kitToCommon, fromCommon: T.kitFromCommon,
};
const kitParam = new Map(kit.params.map((p) => [p.key, p]));

// ------------------------------------------------------------------ the two effect libraries
const effect = (k) => {
  const SEL = k, DEST = 2 + k, HEAD = 4 + 2 * k, VALUES = 5 + 2 * k, key = `effect${k + 1}`, label = `Effect ${k + 1}`;
  const at = (d, number) => { const x = Array.from(d.slice(0, 0x14)); x[12] = number; return x; };
  /** Values for the open effect. With another type the unit first takes the values that type had last: then the message goes twice, with time to load it. */
  const values = (ctx, d) => { const o = stateOf(ctx).fxOpen[k], to = P.effectType(d), m = set(ctx, C.effect, VALUES, 0, d.slice(0x14)), twice = !o || o.type !== to; if (o) o.type = to; if (twice) stateOf(ctx).slow = String(m); return twice ? [m, m] : [m]; };
  /** Opens entry `number` for editing, then puts `d` there. */
  const load = (ctx, number, d) => { const st = stateOf(ctx), x = st.fx[k]?.get(number); st.fxOpen[k] = { number, type: x ? P.effectType(x) : null }; return [set(ctx, C.effect, SEL, 0, at(d, number)), X.askLive(chan(ctx), C.effect, HEAD, 0, 1), X.askLive(chan(ctx), C.effect, VALUES, 0, 1), ...values(ctx, d)]; };
  const open = (ctx) => stateOf(ctx).fxOpen[k]?.number === some(ctx);
  const library = async (api) => { if (!(await readFile(api, X.KIND[key]))) throw new Error('The unit sent no effect library.'); return stateOf(api.ctx).fx[k]; };
  const some = (ctx) => { const st = stateOf(ctx); return st[key] ?? [...(st.fx[k]?.keys() ?? [0])][0] ?? 0; };
  const nameOf = (d) => P.nameAt(d, 0), clash = (ctx, i, d) => [...stateOf(ctx).fx[k]].find(([n, x]) => n !== i && nameOf(x) === nameOf(d));
  const why = (ctx, i, d) => (!stateOf(ctx).fx[k]?.size ? NO_BANKS : !nameOf(d) ? 'Give the effect a name first.' : clash(ctx, i, d) ? `Effect ${clash(ctx, i, d)[0]} has the same name. Change the name first.` : null);
  return {
    key, page: label, icon: '≋', label, size: P.EFFECT, init: () => P.initEffect(k), params: P.effectParams(k), name: nameOf, setName: (d, name) => P.putName(d, 0, name), nameField: { ...NAME(10), get: nameOf, set: (d, name) => P.putName(d, 0, name) },
    fetch: async (api) => {
      const head = await read(api, C.effect, SEL); if (head.length < 0x14) throw new Error('The unit sent no effect.');
      if (!stateOf(api.ctx).fx[k]) await library(api); const n = head[12] < 64 ? head[12] : some(api.ctx); stateOf(api.ctx)[key] = n;
      if (open(api.ctx)) { const a = await read(api, C.effect, HEAD), b = await read(api, C.effect, VALUES); if (a.length >= 0x14 && b.length >= 16) return Uint8Array.from([...a.slice(0, 0x14), ...b.slice(0, 16)]); }
      const d = stateOf(api.ctx).fx[k].get(n) ?? [...stateOf(api.ctx).fx[k].values()][0]; if (!d) throw new Error('The library is empty.'); return Uint8Array.from(d);
    },
    sendParam: (_p, _v, d, ctx) => (open(ctx) ? values(ctx, d) : load(ctx, some(ctx), d)), sendAll: { label: 'Send', memory: false, build: (d, ctx) => load(ctx, some(ctx), d) },
    note: 'You hear changes at once. They are lost until you store them.',
    toSyx: (d, ctx) => [set(ctx, C.effect, HEAD, 0, d.slice(0, 0x14)), set(ctx, C.effect, VALUES, 0, d.slice(0x14))], fromSyx: (msgs) => effectsIn(msgs, k)[0]?.data ?? null,
    slots: {
      label: `Library ${k + 1}`, banks: [[0, 'Library']], count: 64, slotLabel: (_b, i) => String(i), name: nameOf, namesOnOpen: true,
      scanBank: async (api, _b, onName) => { const m = await library(api); for (const i of upTo(64)) onName(i, m.has(i) ? nameOf(m.get(i)) : ''); },
      fetch: async (api, _b, i) => { const d = (await library(api)).get(i); if (!d) throw new Error(`Place ${i} is empty.`); const st = stateOf(api.ctx); st[key] = i; st.fxOpen[k] = null; return Uint8Array.from(d); },
      store: (_b, i, ctx, d) => {
        const no = why(ctx, i, d); if (no) return refuse(no); const lib = stateOf(ctx).fx[k], from = lib.has(i) ? i : some(ctx);
        const x = Uint8Array.from(d); x[12] = i; const opened = load(ctx, from, d); lib.set(i, x); stateOf(ctx)[key] = i; stateOf(ctx).fxOpen[k] = null;
        return [...opened, set(ctx, C.effect, HEAD, 0, at(d, from)), set(ctx, C.effect, DEST, 0, at(d, i)), X.command(chan(ctx), C.effect, HEAD, 0, 7)];
      },
      storeQuestion: (_b, i, ctx, d) => { const no = why(ctx, i, d); if (no) return `${no} Nothing is sent.`; const was = stateOf(ctx).fx[k].get(i); return was ? `Store this effect over ${i} (${nameOf(was)})? Performances that use it change too.` : `Store this effect at ${i}?`; },
      stored: async (api, _b, i, d) => { const x = (await library(api)).get(i); return !!x && nameOf(x) === nameOf(d) && x.slice(0x14).every((v, n) => v === d[0x14 + n]); },
    },
    toCommon: (d) => T.effectToCommon(d, k), fromCommon: (c) => T.effectFromCommon(c, k),
  };
};

// ------------------------------------------------------------------ general settings and the scale
const memorize = { label: 'Memorize', title: 'Keeps these settings at power off, as "memorize" on the unit does', run: async (api) => { api.send(X.command(chan(api.ctx), C.general, 0, 0, 7)); api.toast?.('Settings memorized.', 'good', 2000); } };
const general = {
  key: 'general', page: 'General', icon: '⚙', label: 'General settings', size: P.GENERAL, init: P.initGeneral, params: P.generalParams(), cols: 3, mainlib: false, autoLoad: true, actions: [memorize],
  fetch: async (api) => { const d = P.initGeneral(); for (const [sub, at, l] of P.GENERAL_PIECES) d.set((await read(api, C.general, sub)).slice(0, l), at); return d; },
  sendParam: (p, _v, d, ctx) => { const [sub, at, l] = P.GENERAL_PIECES.find(([, a, n]) => p.offset >= a && p.offset < a + n), x = d.slice(at, at + l); if (sub === 6) x[4] = 0; return set(ctx, C.general, sub, 0, x); }, // byte 114h on: the unit takes no SysEx any more
  note: 'The unit takes each change at once. Click Memorize to keep it at power off.',
};
const scale = {
  key: 'scale', page: 'Scale', icon: '♯', label: 'Scale', size: P.SCALE, init: () => Uint8Array.from(upTo(128).flatMap((n) => [n, 0])), mainlib: false, cols: 4, sections: upTo(11).map((o) => ({ key: `o${o}`, label: `Octave ${o - 1}` })), params: P.scaleParams(),
  fetch: async (api) => { const d = new Uint8Array(P.SCALE); for (const n of upTo(128)) d.set((await read(api, C.general, 4, n)).slice(0, 2), 2 * n); return d; },
  sendParam: (p, _v, d, ctx) => { const n = p.offset >> 1; return set(ctx, C.general, 4, n, d.slice(2 * n, 2 * n + 2)); },
  note: 'The tuning of each note in the scale that plays now. Choose a scale on the General page, change it here, then save it as a user scale.',
  actions: [{ label: 'Save as…', title: 'Saves the scale as one of the four user scales', run: async (api) => { const r = await api.form('Save the scale', [{ key: 'to', label: 'As', type: 'select', value: '12', options: upTo(4).map((i) => ({ value: String(12 + i), label: `User ${i + 1}` })) }], 'Save', 'This replaces that user scale.'); if (r) api.send([set(api.ctx, C.general, 4, 128, [Number(r.to), 0]), X.command(chan(api.ctx), C.general, 4, 0, 3)]); } }],
};

// ------------------------------------------------------------------ dumps: what live messages and files hold
const lives = (msgs) => msgs.map((m) => X.parseLive(m)).filter((a) => a?.cmd === X.CMD.set);
/** Runs of live messages of one class that begin with `head`, laid out by `lay(d, a)`. */
function runs(msgs, starts, init, lay) { const out = []; let now = null; for (const m of msgs) { const a = X.parseLive(m); if (a?.cmd !== X.CMD.set) continue; if (starts(a)) out.push(now = { data: init(), msgs: [] }); if (now && lay(now.data, a)) now.msgs.push(Array.from(m)); } return out; }
const soundsIn = (msgs) => runs(msgs, (a) => a.cls === C.sound && a.sub === 0 && a.data.length === 0x14, P.initSound, (d, a) => { const p = a.cls === C.sound && P.SOUND_PIECES.find(([sub]) => sub === a.sub); if (!p || a.data.length < p[2]) return false; d.set(a.data.slice(0, p[2]), p[1]); return true; }).filter((r) => r.msgs.length >= P.SOUND_PIECES.length);
const kitsIn = (msgs) => runs(msgs, (a) => [C.kit, C.sound].includes(a.cls) && a.sub === 0 && a.data.length === 0x12, P.initKit, (d, a) => { if (a.sub === 0 && a.data.length === 0x12) { d.set(a.data); return true; } if (a.cls !== C.kit || a.sub !== 1 || a.data.length < P.KEY_SIZE || a.item < P.FIRST_KEY || a.item > 108) return false; d.set(a.data.slice(0, P.KEY_SIZE), P.keyAt(a.item)); return true; }).filter((r) => r.msgs.length === 89);
const effectsIn = (msgs, k) => runs(msgs, (a) => a.cls === C.effect && a.sub === 4 + 2 * k, () => P.initEffect(k), (d, a) => { if (a.cls !== C.effect || a.data.length > 0x14) return false; if (a.sub === 4 + 2 * k) d.set(a.data); else if (a.sub === 5 + 2 * k) d.set(a.data.slice(0, 16), 0x14); else return false; return true; }).filter((r) => r.msgs.length === 2);
const KIND_NAMES = { 0: 'Sound file', 1: 'Sample file', 2: 'Sound list', 3: 'Effect library 1', 4: 'Effect library 2', 5: 'General settings', 6: 'Song', 7: 'Performance' };
const CLASS_NAMES = { 1: 'performance', 2: 'general', 3: 'sound', 6: 'performance effect', 7: 'library', 8: 'kit', 9: 'effect' };

const effects = [effect(0), effect(1)];
function libraryItems(msgs, ctx) {
  const out = [], add = (label, object, data, m) => out.push({ key: String(out.length), label, name: object ? objectName[object](data) : '', ...(object ? { object, data } : {}), msgs: m });
  for (const r of soundsIn(msgs)) add(`Sound ${r.data[12]}-${r.data[13]}`, 'sound', r.data, r.msgs);
  for (const r of kitsIn(msgs)) add(`Kit ${r.data[12]}-${r.data[13]}`, 'kit', r.data, r.msgs);
  for (const k of [0, 1]) for (const r of effectsIn(msgs, k)) add(`Effect ${k + 1}`, `effect${k + 1}`, r.data, r.msgs);
  for (const f of X.readFiles(msgs)) {
    const d = f.whole && f.kind === X.KIND.performance ? P.performanceFromFile(f.content) : null, k = f.kind - X.KIND.effect1;
    if (d) add(`Bank ${f.bank + 1}-${digitText(f.program)}`, 'performance', d, f.msgs);
    else if (f.whole && (k === 0 || k === 1)) for (const [n, x] of P.readLibrary(f.content)) add(`Effect ${k + 1}, ${n}`, `effect${k + 1}`, x, effects[k].toSyx(x, ctx));
    else add(KIND_NAMES[f.kind] ?? 'File', null, null, f.msgs);
  }
  const known = new Set(out.flatMap((i) => i.msgs).map(String)), rest = msgs.filter((m) => !known.has(String(Array.from(m))) && X.stepOf(m)?.group !== X.KINDS);
  if (rest.length) add('Other settings', null, null, rest.map((m) => Array.from(m)));
  return out;
}
const objectName = { sound: P.soundName, kit: P.soundName, performance: P.performanceName, effect1: P.soundName, effect2: P.soundName };

/** Only what is proved safe goes out: see "Messages never sent" in docs/devices/gem-s2r.md. */
function allowed(m, ctx) {
  const s = X.stepOf(m); if (!s) return true;
  if (s.cmd === X.CMD.ack && [X.FILES, X.LIVE, X.KINDS].includes(s.group)) return true;
  if (s.group === X.FILES) return s.cmd === X.CMD.folder;
  if (s.group === X.KINDS) return [0, X.CMD.select, X.CMD.fileRequest].includes(s.cmd);
  const a = s.group === X.LIVE ? X.parseLive(m) : null; if (!a) return false;
  if (a.cmd === X.CMD.request) return a.cls !== C.library || (a.sub === 1 && !!stateOf(ctx).block);
  if (a.cmd === X.CMD.command) return [[1, 2, 3], [2, 0, 7], [2, 4, 3], [3, 0, 8], [7, 0, 5], [9, 4, 7], [9, 6, 7]].some(([c, sub, mode]) => a.cls === c && a.sub === sub && a.mode === mode) && !(a.cls === 7 && a.item !== 1);
  if (a.cls === C.library) return a.sub === 1;
  return !(a.cls === C.general && a.sub === 6 && a.data[4]);
}
function tidySend(msgs, ctx) {
  const files = X.readFiles(msgs), own = msgs.filter((m) => X.stepOf(m)), isFile = (m) => { const s = X.stepOf(m); return s?.group === X.KINDS && [X.CMD.header, X.CMD.packet, X.CMD.end].includes(s.cmd); };
  if (files.length) {
    if (files.some((f) => !f.whole)) return refuse('This dump is damaged or cut short. Nothing was sent.');
    if (files.some((f) => f.kind !== X.KIND.performance) || own.some((m) => !isFile(m) && X.stepOf(m).cmd !== X.CMD.select)) return refuse(`The ${MODEL} takes back only performances as files. Open the sounds and effects and store them one by one.`);
    const out = []; for (const f of files) { const d = P.performanceFromFile(f.content), l = d ? storePerformance(f.bank, f.program, ctx, d) : refuse('This is not a performance.'); if (!l.length) return []; out.push(...l); }
    return out;
  }
  if (own.some(isFile)) return refuse('This dump is damaged or cut short. Nothing was sent.');
  const n = chan(ctx), out = msgs.map((m) => (X.stepOf(m) ? X.rechannel(m, n) : m)); if (!out.every((m) => allowed(m, ctx))) return refuse(`These messages can harm the memory of the ${MODEL}. Nothing was sent.`);
  if (out.some((m) => [X.CMD.command, X.CMD.request].includes(X.parseLive(m)?.cmd))) return out; // the editor's own stores and sends
  const whole = [...soundsIn(out).map((r) => [sound, r.data]), ...kitsIn(out).map((r) => [kit, r.data])], cls = lives(out).map((a) => a.cls);
  if (whole.length > 1) return refuse(`The ${MODEL} takes sounds and kits one by one. Open them from the library.`);
  if (whole.length) return whole[0][0].sendAll.build(whole[0][1], ctx);
  for (const c of [C.sound, C.kit]) if (cls.includes(c) && !isOpen(ctx, c)) return refuse(NOT_OPEN);
  return out;
}

// ------------------------------------------------------------------ complete dump
const isLive = (cls) => (raw) => { const a = X.parseLive(raw); return !!a && a.cmd === X.CMD.set && cls.includes(a.cls); };
const fileStep = (label, kind, bank, program, more) => ({ label, bytes: (ctx) => X.askFile(chan(ctx), kind, bank, program), accept: (raw) => { const s = X.stepOf(raw); return s?.group === X.KINDS && [X.CMD.header, X.CMD.packet].includes(s.cmd); }, end: (raw) => X.isEnd(raw, X.KINDS), expect: (got) => X.readFiles(got).some((f) => f.whole && f.kind === kind && f.bank === bank && f.program === program), timeout: 4000, seconds: 3, gap: 100, ...more });
/** Every user sound (or kit) in turn on the current track; the list and the track come from the steps before. */
const soundStep = (label, kit) => {
  let want = 0; const mine = (ctx) => (stateOf(ctx).block ? (stateOf(ctx).map ?? []).filter((e) => P.isUser(e[10]) && P.isKit(e[10]) === kit) : []);
  return { label, entry: label, silentOk: true, timeout: 3000, seconds: 10, gap: 100, accept: isLive([C.sound, C.kit]), expect: (got) => got.length >= want && want > 0,
    bytes: (ctx) => { const st = stateOf(ctx), l = mine(ctx), n = chan(ctx); st.open = null; want = l.length * (kit ? 89 : P.SOUND_PIECES.length); return l.flatMap((e) => [set(ctx, C.performance, 3, st.block[0x11], e), ...(kit ? [X.askLive(n, C.kit, 0), ...upTo(88).map((i) => X.askLive(n, C.kit, 1, P.FIRST_KEY + i))] : P.SOUND_PIECES.map(([sub]) => X.askLive(n, C.sound, sub)))]); } };
};
const TRACK_STEP = { label: 'Current performance', separate: false, seconds: 3, timeout: 4000, accept: isLive([C.performance]), expect: (got) => got.length >= 1 + P.TRACKS, bytes: (ctx) => [X.askLive(chan(ctx), C.performance, 1), ...upTo(P.TRACKS).map((n) => X.askLive(chan(ctx), C.performance, 2, n))] };

/** The unit loses what comes while it is busy: the pauses are measured in the emulator (tests/gem-s2r-emu.test.js keeps to them). */
const gapAfter = (bytes, ctx) => {
  const s = X.stepOf(bytes); if (!s) return 0;
  const a = X.parseLive(bytes);
  if (a?.cmd === X.CMD.request) return a.sub === 0 || a.cls === C.library ? 250 : 100;
  if (a?.cmd === X.CMD.command) return a.cls === C.library ? 5000 : a.cls === C.effect ? 1000 : 300;
  if (a?.cls === C.effect) return a.sub > 4 && a.sub & 1 && String(Array.from(bytes)) === stateOf(ctx).slow ? ([28, 29].includes(a.data[3]) ? 900 : 300) : 60; // loading a rotary takes longest
  if (a?.cls === C.sound) return [1, 0x19, 0x1b].includes(a.sub) ? 80 : 20; // these load a wave
  if (a?.cls === C.refs) return a.sub < 2 ? 900 : 20;
  if (a) return a.cls === C.performance && a.sub === 3 ? 400 : a.cls === C.performance && a.sub < 2 ? 80 : 20;
  if (s.group === X.KINDS) return s.cmd === X.CMD.select ? 1500 : s.cmd === X.CMD.end ? 1500 : 60;
  return 5;
};

export default {
  coverage: 'Edits performances, sounds, kits, both effect libraries, general settings and the scale. Sounds and kits go only over ones that you saved on the unit before. Samples go both ways as WAV files. Songs are not edited. Checked in an emulator, not on hardware.',
  pages: [samplesPage],
  sysex: { manufacturer: [X.MAKER], deviceIdDefault: 0 }, identity: false, minGap: 20, gapAfter,
  unitSetup: [
    { name: 'Midi common ch', value: 'The device ID set here', where: 'On the Edit General, Midi page.', need: 'everything this editor reads and sends.', required: true, more: 'It must not be Off.' },
    { name: 'Sys. Excl. midi filter', value: '---', where: 'On the same page.', need: 'everything this editor reads and sends.', required: true, more: `If it is On, the ${MODEL} ignores all SysEx messages.` },
    { name: 'Banks', value: 'Two banks with a performance', where: 'Load them from disk, or make them on the unit.', need: 'storing performances.', more: `The ${MODEL} cannot replace a performance in the bank it plays.` },
  ],
  isOwn: (raw) => raw[0] === 0xf0 && raw[1] === X.MAKER && [X.FILES, X.LIVE, X.KINDS].includes(raw[2] & 0xf0),
  isRequest: (raw) => { const s = X.stepOf(raw); return !!s && (X.parseLive(raw)?.cmd === X.CMD.request || (s.group === X.KINDS && [0, X.CMD.fileRequest].includes(s.cmd)) || (s.group === X.FILES && [3, 4].includes(s.cmd))); },
  recognise: (raw) => { const a = X.parseLive(raw), s = X.stepOf(raw); return a ? a.cmd === X.CMD.set && !!CLASS_NAMES[a.cls] : s?.group === X.KINDS && (s.cmd === X.CMD.header ? [49, 50].includes(raw.length) : s.cmd === X.CMD.packet && raw.length === 8 + 8 * raw[5]); },
  /** Our word for each packet of the unit; what the packet tells is kept on the way. */
  answer: (raw, ctx) => { learn(raw, ctx); return X.answer(raw); },
  speedTest: { only: true, read: { probe: { label: 'a general setting', bytes: (ctx) => X.askLive(chan(ctx), C.general, 3), match: (raw) => { const a = X.parseLive(raw); return a?.cls === C.general && a.sub === 3; } }, dump: 'general' } },
  simulate: () => demoUnit(),
  describe: (raw) => {
    const a = X.parseLive(raw), s = X.stepOf(raw); if (!s) return null;
    if (a) return `${MODEL} ${CLASS_NAMES[a.cls] ?? 'data'} ${{ [X.CMD.request]: 'request', [X.CMD.command]: 'command' }[a.cmd] ?? 'data'} (${a.cls}.${a.sub}${a.item ? `, ${a.item}` : ''})`;
    const word = { [X.CMD.wait]: 'busy', [X.CMD.ack]: 'done', [X.CMD.end]: 'end, or refused', [X.CMD.error]: 'error' }[s.cmd]; if (word) return `${MODEL} ${word}`;
    if (s.group === X.KINDS) return s.cmd === X.CMD.header || s.cmd === X.CMD.fileRequest ? `${MODEL} ${KIND_NAMES[raw[5]] ?? 'file'}${s.cmd === X.CMD.fileRequest ? ' request' : ''}` : s.cmd === X.CMD.packet ? `${MODEL} file, packet` : s.cmd === X.CMD.select ? `${MODEL} performance select` : `${MODEL} message`;
    return s.group === X.FILES ? `${MODEL} folder ${s.cmd === X.CMD.folder ? 'request' : 'entry'}` : null;
  },
  libraryItems, tidySend,
  sendQuestion: (msgs) => {
    const f = X.readFiles(msgs).filter((x) => x.kind === X.KIND.performance); if (!f.length) return null;
    return { title: `Send to the ${MODEL}`, text: `This replaces ${f.length === 1 ? `performance ${digitText(f[0].program)} in bank ${f[0].bank + 1}` : `${f.length} performances`}. Changes not stored on the ${MODEL} are lost.`, ok: 'Send' };
  },
  fullDump: [TRACK_STEP, fileStep('General settings', X.KIND.general, 0, 0, { separate: false }), fileStep('Sound list', X.KIND.soundMap, 0, 0, { separate: false, seconds: 5 }), fileStep('Effect library 1', X.KIND.effect1, 0, 0), fileStep('Effect library 2', X.KIND.effect2, 0, 0),
    ...upTo(10).flatMap((b) => upTo(10).map((i) => fileStep(`Bank ${b + 1}, performance ${digitText(i)}`, X.KIND.performance, b, i, { entry: `Performances, bank ${b + 1}`, silentOk: true, seconds: 1, timeout: 2500 }))), soundStep('User sounds', false), soundStep('User kits', true)],
  afterFullDump: async ({ ctx, send }) => { const st = stateOf(ctx), t = st.block?.[0x11], was = st.tracks.get(t); closed(st); if (was) await send(Uint8Array.from(set(ctx, C.performance, 3, t, was))); },
  requests: [{ label: 'General settings', bytes: (ctx) => X.askFile(chan(ctx), X.KIND.general) }, { label: 'Sound list', bytes: (ctx) => X.askFile(chan(ctx), X.KIND.soundMap) }, { label: 'Effect library 1', bytes: (ctx) => X.askFile(chan(ctx), X.KIND.effect1) }, { label: 'Effect library 2', bytes: (ctx) => X.askFile(chan(ctx), X.KIND.effect2) }],
  objects: [performance, sound, kit, ...effects, general, scale],
};
