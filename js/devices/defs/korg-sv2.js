// Korg SV-2 stage piano: 72 sounds and 64 favorites of three programs with an equalizer and six effects, the global settings, the tuning curves.
//
// What shapes it (its MIDI Implementation of 16 Dec 2019, docs/devices/korg-sv2.md; no unit was connected):
//   every message carries one setting; a request is answered by the message that would set it;
//   a store takes what plays: first the number of the favorite, then the name, which stores (storeMessages, neverSend);
//   the effects have settings per type: all of them follow a new type (fxMessages);
//   the instruments with no number in the document are shown by bank and program, and go back as they came;
//   the backup files are opaque: kept and sent back as they are (korg-sv2-file.js).
import * as P from './korg-sv2-params.js';
import * as F from './korg-sv2-file.js';
import { keepBefore } from './korg-logue-keep.js';
import { soundToCommon, soundFromCommon } from './korg-sv2-translate.js';
import { sv2Sim } from './korg-sv2-sim.js';

const { M, FN, G, N, is, upTo } = P, BANKS = [...P.TYPES.map((n, i) => [i, n]), ...Array.from('ABCDEFGH', (c, i) => [6 + i, `Favorites ${c}`])];
const placeAt = (b, i) => (Number(b) < 6 ? 12 * Number(b) + i : P.SOUNDS + 8 * (Number(b) - 6) + i);
const states = new WeakMap(), nowhere = {};
/** place: what plays on the unit, when known. mark: another sound was selected on it. quiet: until when such news comes from messages of ours. off: it takes no settings now. */
const stateOf = (ctx) => { const k = ctx?.data ?? nowhere; if (!states.has(k)) states.set(k, { place: null, mark: false, quiet: 0, off: false }); return states.get(k); };
const hush = (ctx, ms = 4000) => { stateOf(ctx).quiet = Date.now() + ms; };
const LOADED = is(FN.event, G.loaded, 0), value = (api, g, i) => api.request(M.ask(g, i), is(FN.set, g, i), (b) => Uint8Array.from(b)), known = (ctx, d) => stateOf(ctx).place ?? P.placeOf(d);

async function select(api, n) { hush(api.ctx); await api.request(M.select(n), LOADED, () => true); Object.assign(stateOf(api.ctx), { mark: false, place: n }); }
async function readSound(api) {
  hush(api.ctx); const got = [], ask = async (list) => { for (const [g, i] of list) got.push(await value(api, g, i)); };
  const fav = P.valueOf(await value(api, G.edit, N.dest)), n = fav >= 0 ? P.SOUNDS + fav : P.valueOf(await value(api, G.edit, N.sound));
  await ask([...P.READS, ...P.SLOTS.map((_s, i) => [G.edit, N.type + i])]); const d = P.soundFrom(got); await ask(P.fxReads(P.SLOTS.map((_s, i) => P.typeOf(d, i))));
  Object.assign(stateOf(api.ctx), { mark: false, place: n }); return P.withPlace(P.withName(P.soundFrom(got), P.textOf(await value(api, G.edit, n))), n);
}
const readPlace = async (api, n) => { await select(api, n); return readSound(api); };
async function readCurve(api) {
  const no = P.valueOf(await value(api, G.sound, 9)), d = P.initCurve(); d[0] = no;
  for (const [k, p] of P.CURVE_PARAMS.entries()) { await api.g.client.send(Uint8Array.from(M.set(G.unit, 1, P.LOWEST + k))); p.set(d, P.valueOf(await value(api, G.unit, 2))); }
  return P.withCurveName(d, P.USER.includes(no) ? P.textOf(await value(api, G.unit, 6 + no)) : P.CURVES[no] ?? '');
}
const CARDS = (section) => [...new Set(P.SOUND_PARAMS.filter((p) => p.section === section).map((p) => p.group))].map((group) => ({ group, ...(section === 'effects' ? { wide: true } : {}) }));
/** The start of a category of the unit -> the category of the Head Library; the first that fits. The old sounds ("Legacy") of a kind are mixed: their name decides. */
const KINDS = Object.entries({
  'Electric Piano': 'el-piano', 'Acoustic Piano: Electric Grand': 'el-piano', 'Acoustic Piano': 'ac-piano', Clavier: 'keyboards', Organ: 'organ', 'Orchestra: Vocal': 'vox', 'Orchestra: Brass': 'ac-brass', 'Orchestra: Mallets': 'mallet', 'Orchestra: Full': 'orchestra', Orchestra: 'strings',
  'Synth: Brass': 'synth-brass', 'Synth: Lead': 'hard-lead', 'Synth: Bass': 'synth-bass', Synth: 'soft-pad', 'Guitar: Acoustic Guitar': 'ac-guitar', Guitar: 'bass',
});
const LEGACY = [[/^Choir/, 'vox'], [/Brass/, 'synth-brass'], [/Lead$/, 'hard-lead'], [/Reso Synth/, 'other-synth'], [/^Elect\. Grand/, 'el-piano']];
const kindOf = (v) => { const g = P.GROUPS[P.groupOf(v)]?.[0] ?? '', name = P.instrumentName(v); return (/Legacy/.test(g) && LEGACY.find(([re]) => re.test(name))?.[1]) || (KINDS.find(([w]) => g.startsWith(w))?.[1] ?? 'none'); };

const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: P.SOUND, init: () => P.initSound(), params: P.SOUND_PARAMS, cols: 3, autoLoad: true, name: P.nameOf, relayout: true,
  category: (d) => kindOf(P.by('mainProgram').get(d)),
  sections: [{ key: 'sound', label: 'Sound' }, { key: 'effects', label: 'Effects' }], layout: [...CARDS('sound'), ...CARDS('effects')],
  note: 'What plays now: changes are heard at once. Store keeps them in a favorite.',
  groupInfo: { Equalizer: { note: 'For the whole sound. Each program has an equalizer of its own on the page Sound.' }, 'Total FX': { note: 'The last effect. The panel of the unit has no control for it.' } },
  nameField: { length: P.NAMED, get: P.nameOf, set: P.withName, allow: (c) => c >= 32 && c < 127, help: 'Up to 16 characters: letters, digits and signs. The unit takes the name with Store.' },
  fetch: readSound,
  // another type of effect can bring settings of its own: all of its settings here go after it
  sendParam: (p, _v, d) => (p.typeOf !== undefined ? Object.assign([P.setting(p, d), ...P.fxMessages(d, p.typeOf)], { sendKey: `sound:${p.key}` }) : [P.setting(p, d)]),
  sendAll: { label: 'Send sound', title: 'Send every setting to what plays (heard at once, not stored)', memory: false, build: P.soundMessages },
  toSyx: (d) => [M.text(G.edit, P.placeOf(d), P.nameOf(d)), ...P.soundMessages(d)],
  fromSyx: (msgs) => (msgs.some((b) => P.isValue(b) && b[6] === G.sound && P.numberOf(b) === P.TRACKS[0].program) ? P.soundFrom(msgs) : null),
  receive: (raw, d, ctx) => {
    const s = stateOf(ctx), g = raw[6], i = P.numberOf(raw); if (is(FN.event, G.busy)(raw)) { s.off = i === 0; return null; }
    if (LOADED(raw) || (is(FN.set, G.edit)(raw) && (i === N.sound || i === N.favorite))) { if (Date.now() > s.quiet) { s.mark = true; s.place = null; } return null; }
    if (!d || !P.isValue(raw)) return null; const p = P.byMessage(g, i, d); if (!p) return null; const o = P.soundFrom([raw], d); return o.some((v, k) => v !== d[k]) ? o : null;
  },
  badge: (g) => { const s = stateOf(g.ctx); return s.off ? { text: 'No edits now', kind: 'warn', title: 'The unit says that it takes no settings over MIDI now' } : s.mark ? { text: 'Read again', kind: 'warn', title: 'Another sound was selected on the unit. Get from device reads it.' } : null; },
  actions: [
    { label: 'Init', title: 'One electric piano, every effect off (not sent until you change something or press Send)', run: (api) => api.setData(P.withPlace(P.initSound(), api.data ? P.placeOf(api.data) : 0)) },
    { label: 'Back to stored', title: 'The unit drops the changes and plays the stored sound', needs: ['sysex', 'reply'], run: async (api) => { api.g.setObjectData('sound', await readPlace(api, known(api.ctx, api.data ?? P.initSound())), { fromUnit: true }); } },
  ],
  slots: {
    label: 'Sounds', banks: BANKS, count: (b) => (Number(b) < 6 ? 12 : 8), slotLabel: (b, i) => P.placeName(placeAt(b, i)), name: P.nameOf, namesOnOpen: true, needs: ['sysex', 'reply'], recallNeeds: ['sysex', 'reply'], storeNeeds: ['sysex'], writable: (b) => Number(b) >= 6,
    note: 'To store, choose a favorites bank: the factory sounds stay. Edit selects a sound on the unit.',
    fetchName: async (api, b, i) => P.textOf(await value(api, G.edit, placeAt(b, i))),
    play: (api, b, i) => readPlace(api, placeAt(b, i)).then((d) => { api.g.setObjectData('sound', d, { fromUnit: true }); }), fetch: (api, b, i) => readPlace(api, placeAt(b, i)),
    storeQuestion: (b, i) => `Store into ${P.placeName(placeAt(b, i))}? This replaces the sound there.`,
    store: (b, i, ctx, d) => { const n = placeAt(b, i); if (n < P.SOUNDS) throw new Error('A factory sound cannot be replaced: choose a favorite.'); hush(ctx, 8000); return Object.assign(P.storeMessages(d, n - P.SOUNDS), { sendKey: null }); },
  },
  generator: { exclude: ['Keyboard'] }, toCommon: soundToCommon, fromCommon: soundFromCommon,
};
const global = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global settings', size: P.GLOBAL, init: P.initGlobal, params: P.GLOBAL_PARAMS, layout: [{ group: 'MIDI' }, { group: 'Pitch' }, { group: 'Unit' }], cols: 3, autoLoad: true, mainlib: false, name: () => '', category: () => 'none',
  note: 'The unit keeps MIDI channel, Master Tune and Auto Power Off. Transpose and Local Off end at power off.',
  fetch: async (api) => { const got = []; for (const [g, i] of [...P.GLOBAL_PARAMS.map((p) => p.msg), ...P.VERSION.map((i) => [G.edit, i])]) got.push(await value(api, g, i)); return P.globalFrom(got); },
  sendParam: (p, _v, d) => [P.globalMessage(p, d)], sendAll: { label: 'Send settings', title: 'Send these settings: the unit keeps them', memory: true, build: P.globalMessages },
  toSyx: P.globalMessages, fromSyx: (msgs) => P.globalFrom(msgs),
  receive: (raw, d) => { if (!d) return null; const o = P.globalFrom([raw], d); return o && o.some((v, i) => v !== d[i]) ? o : null; },
  badge: (g) => (g.loadedKeys?.has('global') && g.objectData.global[5] ? { text: `Version ${P.versionOf(g.objectData.global)}`, title: 'The system program of the unit' } : null),
  actions: [{ label: 'Panic', title: 'End every note that hangs', needs: ['sysex'], run: (api) => { api.send([M.run(G.panic, 0)]); } }],
};
const curveNo = (i) => P.USER[i];
const curve = {
  key: 'curve', page: 'Tuning curve', icon: '♮', label: 'Tuning curve', size: P.CURVE, init: P.initCurve, params: P.CURVE_PARAMS, layout: [{ group: 'Cents', wide: true }], cols: 1, mainlib: false, name: P.curveName, category: () => 'none',
  note: 'The curve of the sound that plays, in cents for each key. Two curves of your own can be stored; choose a curve on the page Sound.',
  nameField: { length: P.NAMED, get: P.curveName, set: P.withCurveName, allow: (c) => c >= 32 && c < 127, help: 'Up to 16 characters. The unit takes the name with Store.' },
  fetch: readCurve, sendParam: (p, _v, d) => Object.assign(P.keyMessages(d, P.CURVE_PARAMS.indexOf(p)), { sendKey: `curve:${p.key}` }),
  sendAll: { label: 'Send curve', title: 'Send all keys to the curve in use (heard at once, not stored)', memory: false, build: P.curveMessages },
  toSyx: (d) => [M.text(G.unit, 5, P.curveName(d)), ...P.curveMessages(d)], fromSyx: (msgs) => P.curveFrom(msgs),
  actions: [{ label: 'All 0', title: 'Every key at 0 cents', sends: true, run: (api) => { const d = Uint8Array.from(api.data); d.fill(0, 1, 1 + P.KEYS); api.setData(d); api.send(P.curveMessages(d), 'curve:all'); return true; } }],
  slots: {
    label: 'User curves', banks: [[0, 'User curves']], count: 2, slotLabel: (_b, i) => P.CURVES[curveNo(i)], name: P.curveName, namesOnOpen: false, needs: ['sysex', 'reply'], recallNeeds: ['sysex', 'reply'], storeNeeds: ['sysex'], note: 'Edit selects the curve for the sound that plays.',
    fetchName: async (api, _b, i) => P.textOf(await value(api, G.unit, 6 + curveNo(i))),
    fetch: async (api, _b, i) => { await api.g.client.send(Uint8Array.from(M.set(G.sound, 9, curveNo(i)))); return readCurve(api); },
    storeQuestion: (_b, i) => `Store as ${P.CURVES[curveNo(i)]}? This replaces the curve there.`, store: (_b, i, _ctx, d) => Object.assign(P.curveStore(d, curveNo(i)), { sendKey: null }),
  },
};

const LABEL = { [N.sound]: 'factory sound', [N.favorite]: 'favorite', [N.dest]: 'favorite to store to', [N.major]: 'version', [N.minor]: 'version', [N.build]: 'version', [N.revision]: 'version', [N.preview]: 'preview', [N.calibrate]: 'pedal calibration', [N.restore]: 'factory restore' };
const EVENT = { '3.0': 'sound selected', '3.1': 'sound not available', '3.2': 'sound not selected', '3.3': 'favorite stored', '3.4': 'store failed', '4.0': 'curve stored', '4.1': 'curve not stored', '4.2': 'factory restore ended', '5.0': 'no edits over MIDI now', '5.1': 'edits over MIDI again' };
function describe(raw) {
  if (F.isRequest(raw)) return 'request: backup file'; if (F.isHeader(raw)) return `backup file ${F.nameOf(raw)}`; if (F.isPacket(raw)) return `backup file, part ${raw[5] + 1}`; if (F.isEnd(raw)) return 'end of the backup file';
  const fn = P.fnOf(raw); if (fn === null) return null; const g = raw[6], i = P.numberOf(raw), id = `${g}.${i}`; if (fn === FN.event) return EVENT[id] ?? 'news';
  if (fn === FN.run) return { '1.2': 'compare', '2.3': 'store the curve', '16.0': 'panic' }[id] ?? 'command';
  const p = [...P.SENT, ...P.GLOBAL_PARAMS].find((q) => q.msg[0] === g && q.msg[1] === i), what = g === G.edit && i < P.PLACES ? `name of ${P.placeName(i)}` : g === G.edit && LABEL[i] ? LABEL[i] : g === G.sound && i === 1 ? 'store under a name' : g === G.unit && i === 2 ? 'cents of a key' : g === G.unit && i === 1 ? 'key' : g >= G.pre && g !== G.eq ? `effect setting ${i}` : p ? `${p.section === 'sound' && p.group !== 'Keyboard' ? `${p.group} ` : ''}${p.label}` : `setting ${id}`;
  return `${fn === FN.ask ? 'request: ' : ''}${what}`;
}
/** A file: one item for each stored favorite, curve and backup file, or for the settings that stand alone. */
function libraryItems(msgs) {
  const out = []; let part = [], from = 0, file = null;
  const flush = (end) => {
    const d = sound.fromSyx(part), to = P.storesTo(part)[0], c = P.curveFrom(part), g = P.globalFrom(part);
    if (d) out.push({ key: `m${from}`, label: P.placeName(to === undefined ? P.placeOf(d) : P.SOUNDS + to), name: P.nameOf(d), object: 'sound', data: d, msgs: to === undefined ? P.soundMessages(d) : P.storeMessages(d, to) });
    if (c) out.push({ key: `c${from}`, label: 'Tuning curve', name: P.curveName(c), object: 'curve', data: c, msgs: part.some(is(FN.run, G.unit, 3)) ? P.curveStore(c, c[0]) : P.curveMessages(c) });
    if (g) out.push({ key: `g${from}`, label: 'Global settings', name: '', object: 'global', data: g, msgs: P.globalMessages(g) }); part = []; from = end;
  };
  msgs.forEach((b, i) => {
    if (F.isHeader(b)) file = [];
    if (file && F.isPart(b)) { file.push(b); if (F.isEnd(b)) { const bad = F.check(file), what = F.FILES.find(([, n]) => n === F.nameOf(file[0]))?.[0] ?? F.nameOf(file[0]); out.push({ key: `f${i}`, label: 'Backup file', name: bad ? `${what}: ${bad}` : what, msgs: bad ? [] : F.restore(file) }); file = null; } return; }
    if (P.isText(b) && b[6] === G.edit && part.length) flush(i); part.push(b); if (is(FN.set, G.sound, 1)(b) || is(FN.run, G.unit, 3)(b)) flush(i + 1);
  }); flush(msgs.length); return out;
}

// ---- a complete dump: each favorite is selected and asked for its settings, then for those of the effect types it named
const idOf = (b) => `${b[6]}.${P.numberOf(b)}`, whole = (want) => (got) => { const w = new Set(want()); return new Set(got.map(idOf).filter((x) => w.has(x))).size === w.size; };
function dumpSteps(f) {
  const n = P.SOUNDS + f, types = P.SLOTS.map(() => 0), first = [[G.edit, n], ...P.READS, ...P.SLOTS.map((_s, i) => [G.edit, N.type + i])], more = () => P.fxReads(types), base = { entry: 'Favorites', place: n, timeout: 4000, quiet: 1500 };
  const note = (b) => { const k = b[6] === G.edit ? P.numberOf(b) - N.type : -1; if (k >= 0 && k < types.length && P.isValue(b)) types[k] = P.valueOf(b); return true; };
  return [
    { ...base, label: P.placeName(n), bytes: () => [M.select(n), ...first.map(([g, i]) => M.ask(g, i))], accept: (b) => is(FN.set)(b) && note(b), expect: whole(() => first.map((x) => x.join('.'))), seconds: 1.5 },
    { ...base, label: `${P.placeName(n)} effects`, bytes: () => more().map(([g, i]) => M.ask(g, i)), accept: is(FN.set), expect: whole(() => more().map((x) => x.join('.'))), seconds: 0.8 },
  ];
}
const GLOBALS = { label: 'Global settings', bytes: () => P.GLOBAL_PARAMS.map((p) => M.ask(...p.msg)), accept: is(FN.set), expect: P.GLOBAL_PARAMS.length, timeout: 3000, seconds: 0.2 };
const FILES = F.FILES.map(([what, name]) => ({ label: `Backup file: ${what}`, bytes: () => F.request(name), accept: F.isPart, expect: (got) => got.some(F.isEnd), timeout: 6000, quiet: 3000, seconds: 5 }));

// what must go before a store: the favorite; the number and the name of a curve
const ready = { fav: false, curve: false, name: false };
const never = (b) => {
  if (F.isRequest(b)) return null; const fn = P.fnOf(b); if (fn === null || fn === FN.ask) return null; const g = b[6], i = P.numberOf(b), v = P.isValue(b) ? P.valueOf(b) : null;
  if (g === G.edit && i === N.restore) return 'the factory restore: it erases every favorite'; if (g === G.edit && i === N.calibrate) return 'the pedal calibration: it needs you at the pedals';
  if (g === G.edit && i === N.dest) { ready.fav = v >= 0 && v < P.FAVORITES; return ready.fav ? null : 'not a favorite'; }
  if (g === G.sound && i === 1) { const ok = ready.fav; ready.fav = false; return ok ? null : 'the number of the favorite must go first'; } if (g === G.sound && i === 16) return 'a new name for the stored favorite: Store does that';
  if (g === G.unit && i === 4) { ready.curve = P.USER.includes(v); return ready.curve ? null : 'only the user curves can be stored'; } if (g === G.unit && i === 5) { ready.name = true; return null; }
  if (fn === FN.run && g === G.unit && i === 3) { const ok = ready.curve && ready.name; ready.curve = ready.name = false; return ok ? null : 'the number and the name of the curve must go first'; }
  return null;
};
const TO = 5000, picks = (b) => is(FN.set, G.edit, N.sound)(b) || is(FN.set, G.edit, N.favorite)(b), saves = is(FN.set, G.sound, 1), tunes = is(FN.run, G.unit, 3), news = (g, ...i) => (b) => is(FN.event, g)(b) && i.includes(P.numberOf(b));
const waits = [[picks, news(3, 0, 1, 2), LOADED], [saves, news(3, 3, 4), news(3, 3)], [tunes, news(4, 0, 1), news(4, 0)]];
let shakes = false; // whether the unit answers the parts of a file: the handshake is optional
const partWait = (b) => { if (F.isHeader(b)) shakes = false; return { answer: (raw) => { const s = F.handshake(raw); if (!['ok', 'again', 'cancel'].includes(s)) return false; shakes = true; return true; }, ok: (raw) => F.handshake(raw) === 'ok', timeout: F.isHeader(b) ? 3000 : shakes ? TO : 250 }; };
const keep = keepBefore({ name: 'SV-2', count: P.FAVORITES, storesIn: P.storesTo, label: (n) => P.placeName(P.SOUNDS + n), read: (api, n) => readPlace(api, P.SOUNDS + n), message: (_ctx, n, d) => P.storeMessages(d, n).flatMap((m) => Array.from(m)) });

export default {
  simulate: () => sv2Sim(), deviceIds: ['korg-sv2'], fromDocs: true,
  coverage: `Edits an SV-2 live: three programs with their mix, the keyboard, every documented setting of its ${P.SLOTS.reduce((n, s) => n + s.types.length, 0)} effect types, the global settings and the tuning curves. Reads all 136 sounds, stores the 64 favorites, keeps backup files. From Korg's MIDI document, not checked on hardware.`,
  sysex: { manufacturer: [0x42], model: 0x60 }, deviceId: false, recognise: (raw) => P.fnOf(raw) !== null || F.isHeader(raw), isOwn: (raw) => P.isOurs(raw) || F.isPart(raw), isRequest: (raw) => is(FN.ask)(raw) || F.isRequest(raw),
  describeIdentity: (b) => (b[5] === 0x42 && b[6] === 0x59 && b[7] === 0x01 ? `SV-2 with ${b[8] & 8 ? 88 : 73} keys${b[8] & 0x10 ? ' and speakers' : ''}` : null),
  // the document gives no times: a select and a store wait for the unit's word (awaitOnSend), the rest gets short pauses
  gapAfter: (b) => (picks(b) ? 200 : is(FN.set, G.edit)(b) && P.numberOf(b) >= N.type && P.numberOf(b) < N.type + 6 ? 30 : waits.slice(1).some(([w]) => w(b)) ? 300 : P.isOurs(b) ? 5 : 0),
  awaitOnSend: (b) => { if (F.isHeader(b) || F.isPacket(b)) return partWait(b); const w = waits.find(([of]) => of(b)); return w ? { answer: w[1], ok: w[2], timeout: TO } : null; },
  refusal: (raw) => { const s = F.handshake(raw); return is(FN.event)(raw) ? { '3.1': 'this sound is not available', '3.2': 'the sound was not selected', '3.4': 'the store failed', '4.1': 'the curve was not stored' }[idOf(raw)] ?? null : s === 'cancel' ? 'the unit ended the backup file' : s === 'again' ? 'a part of the backup file did not arrive' : null; }, neverSend: never,
  skipOnSend: (raw) => {
    if (F.isPart(raw)) return raw[2] !== 0x60 || (F.isHeader(raw) && !F.restores(raw)) ? 'a backup file as the unit sent it: send it as an item' : null; if (F.isRequest(raw)) return null;
    if (raw[0] !== 0xf0 || raw[1] !== 0x42) return null; const fn = P.fnOf(raw); if (fn === null) return 'not for the SV-2'; if (fn === FN.event) return 'an answer of the unit';
    if (P.isText(raw) && raw[6] === G.edit) return 'a name: the unit takes it with Store only'; if (P.isValue(raw) && raw[6] === G.edit && P.VERSION.includes(P.numberOf(raw))) return 'the version of the unit'; return never(raw);
  },
  sendItems: true,
  sendQuestion: (msgs) => {
    const files = msgs.filter(F.restores).length; if (files) return { title: 'Restore', text: `Send ${files > 1 ? `${files} backup files` : 'the backup file'}? The unit replaces what is in ${files > 1 ? 'them' : 'it'}: favorites, or settings and user curves.`, ok: 'Restore', dumpFirst: true };
    const to = P.storesTo(msgs), curves = msgs.filter(tunes).length, what = [to.length ? (to.length > 6 ? `${to.length} favorites` : to.map((n) => P.placeName(P.SOUNDS + n)).join(', ')) : '', curves ? 'a user curve' : ''].filter(Boolean); return what.length ? `This replaces ${what.join(' and ')} of the SV-2. Go on?` : null;
  },
  /** The copies select favorites: the sound that played is selected again after them. */
  beforeWrite: async (api, msgs, o) => { const was = stateOf(api.ctx).place, go = await keep(api, msgs, o); if (go && was !== null && stateOf(api.ctx).place !== was) await select(api, was); return go; },
  describe, libraryItems, objects: [sound, global, curve],
  requests: [GLOBALS, ...FILES], fullDump: [...upTo(P.FAVORITES).flatMap(dumpSteps), GLOBALS],
  /** The answers of each favorite become what stores it again; then the unit goes back to where it was. */
  afterFullDump: async ({ g, results, send }) => {
    const parts = new Map(); for (const r of results) if (r.step?.place !== undefined) parts.set(r.step.place, [...(parts.get(r.step.place) ?? []), r]);
    for (const [n, rs] of parts) {
      const both = rs.length === 2 && rs.every((r) => r.count && r.step.expect(r.messages)), msgs = both ? P.storeMessages(P.withPlace(P.soundFrom(rs.flatMap((r) => r.messages)), n), n - P.SOUNDS).map((m) => Uint8Array.from(m)) : [];
      rs.forEach((r, k) => { r.messages = k ? msgs.slice(-2) : msgs.slice(0, -2); r.count = r.messages.length; }); // the second part stores
    }
    for (const r of results) if (r.count && r.step?.label === GLOBALS.label) { const d = P.globalFrom(r.messages); if (d) { r.messages = P.globalMessages(d).map((m) => Uint8Array.from(m)); r.count = r.messages.length; } }
    const d = g?.loadedKeys?.has('sound') ? g.objectData.sound : null; if (d && send) { hush(g.ctx, 6000); await send(Uint8Array.from(M.select(P.placeOf(d)))); }
  },
  midiNotes: [
    'Program change 0 to 71 on bank 0 (CC 0 = 0, CC 32 = 0) selects a factory sound; 0 to 63 on bank 64 (CC 32 = 64) a favorite.',
    'Controllers 102 to 107 switch the equalizer, Pre FX, amplifier, modulation, ambient and Total FX: 0 to 63 off, 64 to 127 on.',
    'Controller 66 is Sostenuto, or the speed of the rotary speaker when that is on.',
    'A complete dump selects every favorite in turn: changes that are not stored are lost. The backup files hold the user curves too.',
  ],
  _test: { sound, global, curve, stateOf, never, placeAt, dumpSteps },
};
