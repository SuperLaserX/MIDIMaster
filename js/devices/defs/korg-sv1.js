// Korg SV-1 stage piano: 36 sounds and 8 favorites with an equalizer and six effects, the global settings, the tuning curves.
//
// What shapes it (its own system program 1.3 in an emulator, docs/devices/korg-sv1.md):
//   every message carries one setting; the unit answers most of them with the value it took;
//   the instrument itself (which piano, which organ) belongs to the place: no message reads or sets it;
//   only the place that plays can be stored to: a store selects it, sends every setting, then stores under the name;
//   selecting a place drops what was changed; a new type of effect brings its own settings, so all of its settings follow (fxMessages);
//   once a setting of the Total FX was changed, another type of it is named but not heard until the sound is loaded again: whole();
//   a curve stored without its number first makes the unit write to address 0 and stop: curveStore, neverSend.
import * as P from './korg-sv1-params.js';
import { keepBefore } from './korg-logue-keep.js';
import { soundToCommon, soundFromCommon } from './korg-sv1-translate.js';
import { sv1Sim } from './korg-sv1-sim.js';

const { M, FN, G, is, upTo } = P, FAV = 6, BANKS = [...P.BANKS.map((n, i) => [i, `${i + 1} ${n}`]), [FAV, 'Favorites']];
const placeAt = (b, i) => (Number(b) === FAV ? P.SOUNDS + i : 6 * Number(b) + i), slotOf = (n) => (n < P.SOUNDS ? [Math.floor(n / 6), n % 6] : [FAV, n - P.SOUNDS]);
const states = new WeakMap(), nowhere = {};
/** place: what plays on the unit, when known. mark: another place was selected on it. quiet: until when such news comes from messages of ours. */
const stateOf = (ctx) => { const k = ctx?.data ?? nowhere; if (!states.has(k)) states.set(k, { place: null, mark: false, quiet: 0 }); return states.get(k); };
const hush = (ctx, ms = 4000) => { stateOf(ctx).quiet = Date.now() + ms; };
const LOADED = is(FN.event, 3, 0), value = (api, g, i) => api.request(M.ask(g, i), is(FN.value, g, i), (b) => Uint8Array.from(b));

async function select(api, n) { hush(api.ctx); await api.request(M.select(n), LOADED, () => true); Object.assign(stateOf(api.ctx), { mark: false, place: n }); }
/** Everything, to what plays: the unit loads its sound first, or a new type of Total FX is not heard. */
const whole = (ctx, d) => { const n = stateOf(ctx).place; hush(ctx); return [...(n === null ? [] : [M.select(n)]), ...P.soundMessages(d)]; };
async function readSound(api) {
  hush(api.ctx); const got = []; for (const [g, i] of P.READS) got.push(await value(api, g, i));
  let d = P.soundFrom(got); for (const [g, i] of P.FXREADS(d)) got.push(await value(api, g, i));
  d = P.soundFrom(got); d = P.withName(d, P.textOf(await value(api, G.edit, P.placeOf(d)))); Object.assign(stateOf(api.ctx), { mark: false, place: P.placeOf(d) }); return d;
}
const readPlace = async (api, n) => { await select(api, n); return readSound(api); };
async function readCurve(api) {
  const no = P.valueOf(await value(api, G.sound, 9)), d = P.initCurve(); d[0] = no;
  for (const [k, p] of P.CURVE_PARAMS.entries()) { await api.g.client.send(Uint8Array.from(M.set(G.unit, 1, P.LOWEST + k))); p.set(d, P.valueOf(await value(api, G.unit, 2), true)); }
  const name = P.USER.includes(no) ? P.textOf(await value(api, G.unit, 6 + no)) : ''; return P.withCurveName(d, name || P.CURVES[no].slice(0, P.NAME));
}
/** The knobs of the unit, in the order of the panel; the rest of an effect follows. */
const CARDS = (section) => [...new Set(P.SOUND_PARAMS.filter((p) => p.section === section).map((p) => p.group))].map((group) => ({ group, ...(section === 'effects' ? { wide: true } : {}) }));

const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: P.SOUND, init: () => P.initSound(), params: P.SOUND_PARAMS, cols: 3, autoLoad: true, name: P.nameOf, relayout: true,
  category: (d) => ['el-piano', 'el-piano', 'keyboards', 'ac-piano', 'organ', 'strings'][P.placeOf(d) < P.SOUNDS ? Math.floor(P.placeOf(d) / 6) : 9] ?? 'keyboards',
  sections: [{ key: 'sound', label: 'Sound' }, { key: 'effects', label: 'Effects' }], layout: [...CARDS('sound'), ...CARDS('effects')],
  note: 'What plays now: changes are heard at once. Store keeps them. The instrument itself (piano, organ ...) belongs to its place: MIDI cannot change it.',
  groupInfo: { 'RX noise and layer': { note: 'The mechanical noises of an instrument, or the second instrument of a layered sound.' }, 'Total FX': { note: 'The last effect, after the reverb.' } },
  nameField: { length: P.NAME, get: P.nameOf, set: P.withName, allow: (c) => c >= 32 && c < 127, help: 'Up to 17 characters: letters, digits and signs. The unit takes the name with Store.' },
  fetch: readSound,
  // another type of effect brings the settings it had: all of its settings here go after it
  sendParam: (p, _v, d, ctx) => (p.key === 'totalType' ? Object.assign(whole(ctx, d), { sendKey: 'sound:all' }) : p.typeOf !== undefined ? Object.assign([P.setting(p, d), ...P.fxMessages(d, p.typeOf)], { sendKey: `sound:${p.key}` }) : [P.setting(p, d)]),
  sendAll: { label: 'Send sound', title: 'Send every setting to what plays (heard at once, not stored)', memory: false, build: (d, ctx) => whole(ctx, d) },
  toSyx: (d) => [M.text(G.edit, P.placeOf(d), P.nameOf(d), FN.value), ...P.soundMessages(d)],
  fromSyx: (msgs) => (msgs.some((b) => [FN.set, FN.value].includes(P.fnOf(b)) && (b[6] >= G.pre || (b[6] === G.edit && b[7] >= 54 && b[7] < 60))) ? P.soundFrom(msgs) : null),
  receive: (raw, d, ctx) => {
    const s = stateOf(ctx), g = raw[6], i = raw[7];
    if (LOADED(raw) || (is(FN.value, G.edit)(raw) && (i === 52 || i === 53))) { if (Date.now() > s.quiet) { s.mark = true; const v = LOADED(raw) ? -1 : P.valueOf(raw, true); s.place = v < 0 ? null : i === 52 ? v : P.SOUNDS + v; } return null; }
    if (!d || P.fnOf(raw) !== FN.value) return null; const p = P.byMessage(g, i, d); if (!p) return null;
    const v = P.valueOf(raw, p.min < 0); if (v < p.min || v > p.max || v === p.get(d)) return null; const o = Uint8Array.from(d); p.set(o, v); return o;
  },
  badge: (g) => (stateOf(g.ctx).mark ? { text: 'Read again', kind: 'warn', title: 'Another sound was selected on the unit. Get from device reads it.' } : null),
  actions: [
    { label: 'Init', title: 'Every effect as it starts, all of them off (not sent until you change something or press Send)', run: (api) => api.setData(P.withPlace(P.initSound(), api.data ? P.placeOf(api.data) : 0)) },
    { label: 'Back to stored', title: 'The unit drops the changes and plays the stored sound', needs: ['sysex', 'reply'], run: async (api) => { hush(api.ctx); await api.request(M.run(G.sound, 2), LOADED, () => true); api.g.setObjectData('sound', await readSound(api), { fromUnit: true }); } },
  ],
  slots: {
    label: 'Sounds', banks: BANKS, count: (b) => (Number(b) === FAV ? P.FAVORITES : 6), slotLabel: (b, i) => P.placeName(placeAt(b, i)), name: P.nameOf, namesOnOpen: true, needs: ['sysex', 'reply'], recallNeeds: ['sysex', 'reply'], storeNeeds: ['sysex', 'reply'],
    note: 'A place keeps its instrument: a store there takes the name, the effects and the other settings of this page.',
    fetchName: async (api, b, i) => P.textOf(await value(api, G.edit, placeAt(b, i))),
    play: (api, b, i) => readPlace(api, placeAt(b, i)).then((d) => { api.g.setObjectData('sound', d, { fromUnit: true }); }), fetch: (api, b, i) => readPlace(api, placeAt(b, i)),
    storeQuestion: (b, i, _ctx, d) => { const n = placeAt(b, i), other = d && P.placeOf(d) !== n; return `Store into ${P.placeName(n)}? This replaces the name and the settings there.${other ? ' The instrument of that place stays: the sound can be another one.' : ''}`; },
    store: (b, i, ctx, d) => { hush(ctx, 8000); stateOf(ctx).place = placeAt(b, i); return Object.assign(P.storeMessages(d, placeAt(b, i)), { sendKey: null }); },
  },
  generator: { exclude: ['Keyboard'] }, toCommon: soundToCommon, fromCommon: soundFromCommon,
};
const global = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global settings', size: P.GLOBAL, init: P.initGlobal, params: P.GLOBAL_PARAMS, layout: [{ group: 'MIDI' }, { group: 'Pitch' }], cols: 2, autoLoad: true, mainlib: false, name: () => '', category: () => 'none',
  note: 'Heard at once. Write Global keeps them; without it they are gone at power off.',
  fetch: async (api) => { const got = []; for (const [g, i] of [...P.GLOBAL_PARAMS.map((p) => p.msg), ...P.VERSION.map((i) => [G.edit, i])]) got.push(await value(api, g, i)); return P.globalFrom(got); },
  sendParam: (p, _v, d) => [M.set(...p.msg, p.get ? p.get(d) : d[p.offset])],
  sendAll: { label: 'Send settings', title: 'Send these settings (kept only after Write Global)', memory: false, build: P.globalMessages },
  toSyx: P.globalMessages, fromSyx: (msgs) => P.globalFrom(msgs),
  receive: (raw, d) => { if (!d || P.fnOf(raw) !== FN.value) return null; const o = P.globalFrom([raw], d); return o && o.some((v, i) => v !== d[i]) ? o : null; },
  badge: (g) => (g.loadedKeys?.has('global') ? { text: `Version ${P.versionOf(g.objectData.global)}`, title: 'The system program of the unit' } : null),
  actions: [{ label: 'Write Global', title: 'The unit keeps the settings of this page and the user curves', needs: ['sysex'], run: (api) => { api.send([M.run(G.unit, 30)]); } }],
};
const curveSlot = (i) => P.USER[i];
const curve = {
  key: 'curve', page: 'Tuning curve', icon: '♮', label: 'Tuning curve', size: P.CURVE, init: P.initCurve, params: P.CURVE_PARAMS, layout: [{ group: 'Cents', wide: true }], cols: 1, mainlib: false, name: P.curveName, category: () => 'none',
  note: 'The curve of the sound that plays, in cents for each key. Two curves of your own can be stored; choose a curve on the page Sound.',
  nameField: { length: P.NAME, get: P.curveName, set: P.withCurveName, allow: (c) => c >= 32 && c < 127, help: 'Up to 17 characters. The unit takes the name with Store.' },
  fetch: readCurve, sendParam: (p, _v, d) => Object.assign(P.keyMessages(d, P.CURVE_PARAMS.indexOf(p)), { sendKey: `curve:${p.key}` }),
  sendAll: { label: 'Send curve', title: 'Send all 88 keys to the curve in use (heard at once, not stored)', memory: false, build: P.curveMessages },
  toSyx: (d) => [M.text(G.unit, 5, P.curveName(d)), ...P.curveMessages(d)], fromSyx: (msgs) => P.curveFrom(msgs),
  actions: [{ label: 'All 0', title: 'Every key at 0 cents', sends: true, run: (api) => { const d = Uint8Array.from(api.data); d.fill(0, 1, 1 + P.KEYS); api.setData(d); api.send(P.curveMessages(d), 'curve:all'); return true; } }],
  slots: {
    label: 'User curves', banks: [[0, 'User curves']], count: 2, slotLabel: (_b, i) => P.CURVES[curveSlot(i)], name: P.curveName, namesOnOpen: false, needs: ['sysex', 'reply'], recallNeeds: ['sysex', 'reply'], storeNeeds: ['sysex'], note: 'Load selects the curve for the sound that plays.',
    fetchName: async (api, _b, i) => P.textOf(await value(api, G.unit, 6 + curveSlot(i))),
    fetch: async (api, _b, i) => { await api.request(M.set(G.sound, 9, curveSlot(i)), is(FN.value, G.sound, 9), () => true); return readCurve(api); },
    storeQuestion: (_b, i) => `Store as ${P.CURVES[curveSlot(i)]}? This replaces the curve there.`, store: (_b, i, _ctx, d) => Object.assign(P.curveStore(d, curveSlot(i)), { sendKey: null }),
  },
};

const LABEL = { 52: 'select sound', 53: 'select favorite', 54: 'Pre-FX type', 55: 'amp model', 56: 'cabinet', 57: 'modulation type', 58: 'reverb type', 59: 'total FX type', 66: 'tempo' }, DO = { [FN.set]: 'set', [FN.value]: 'value', [FN.ask]: 'request', [FN.reset]: 'default' };
function describe(raw) {
  const fn = P.fnOf(raw); if (fn === null) return null; const g = raw[6], i = raw[7];
  if (fn === FN.event) return { '3.0': 'sound loaded', '3.3': 'sound stored', '3.4': 'store failed', '4.0': 'curve stored', '5.0': 'writing', '5.1': 'written' }[`${g}.${i}`] ?? 'news';
  if (fn === FN.run) return { '1.1': 'store the sound', '1.2': 'back to the stored sound', '2.0': 'curve to 0', '2.3': 'store the curve', '2.30': 'write the global settings' }[`${g}.${i}`] ?? 'command';
  const p = [...P.SOUND_PARAMS, ...P.GLOBAL_PARAMS].find((q) => q.msg[0] === g && q.msg[1] === i), what = g === G.edit && i < P.PLACES ? `name of ${P.placeName(i)}` : g === G.edit && LABEL[i] ? LABEL[i] : g === G.sound && i === 16 ? 'store under a name' : g === G.unit && i === 2 ? 'cents of a key' : g >= G.pre ? `effect setting ${i + 1}` : p?.label ?? `setting ${g}/${i}`;
  return `${DO[fn] ?? 'message'}: ${what}`;
}
/** A file: one item for each stored sound, or for the settings that stand alone. */
function libraryItems(msgs) {
  const out = []; let part = [], from = 0; const text = (b) => is(FN.value, G.edit)(b) && b[7] < P.PLACES;
  const flush = (end) => { const d = sound.fromSyx(part); if (d) { const to = P.storesTo(part)[0]; out.push({ key: `m${from}`, label: to === undefined || to === null ? 'Sound' : P.placeName(to), name: P.nameOf(d), object: 'sound', data: d, msgs: to === undefined || to === null ? P.soundMessages(d) : P.storeMessages(d, to) }); } const c = P.curveFrom(part); if (c) out.push({ key: `c${from}`, label: 'Tuning curve', name: P.curveName(c), object: 'curve', data: c, msgs: P.USER.includes(c[0]) ? P.curveStore(c, c[0]) : P.curveMessages(c) }); const g = P.globalFrom(part); if (g) out.push({ key: `g${from}`, label: 'Global settings', name: '', object: 'global', data: g, msgs: P.globalMessages(g) }); part = []; from = end; };
  msgs.forEach((b, i) => { if (is(FN.set, G.edit, 52)(b) || is(FN.set, G.edit, 53)(b) || (text(b) && !is(FN.set, G.edit)(msgs[i - 1] ?? []) && part.some((x) => x[6] >= G.pre))) flush(i); part.push(b); }); flush(msgs.length); return out;
}

// ---- a complete dump: each place is selected and asked for the same list of settings
const asks = (n) => [[G.edit, n], ...P.READS, ...Object.entries(P.MOST).flatMap(([g, c]) => upTo(c).map((i) => [Number(g), i]))], idOf = (b) => `${b[6]}.${b[7]}`;
const dumpStep = (n) => { const want = new Set(asks(n).map((x) => x.join('.'))); return { label: `Sound ${P.placeName(n)}`, entry: n < P.SOUNDS ? 'Sounds' : 'Favorites', place: n, bytes: () => [M.select(n), ...asks(n).map(([g, i]) => M.ask(g, i))], accept: is(FN.value), expect: (got) => new Set(got.map(idOf).filter((x) => want.has(x))).size === want.size, timeout: 4000, quiet: 1500, seconds: 1.6 }; };
const GLOBALS = { label: 'Global settings', bytes: () => P.GLOBAL_PARAMS.map((p) => M.ask(...p.msg)), accept: is(FN.value), expect: P.GLOBAL_PARAMS.length, timeout: 3000, seconds: 0.2 };

let curveTo = false; // whether the number of a curve went before a "store the curve" (neverSend)
const never = (b) => {
  const fn = P.fnOf(b), g = b[6], i = b[7]; if (fn === null) return null;
  if (g === G.unit && ((i >= 18 && i <= 21) || i === 31) && fn !== FN.ask) return 'a setting of the factory test of the valve';
  if (fn === FN.set && g === G.unit && i === 4) { curveTo = P.USER.includes(P.valueOf(b)); return curveTo ? null : 'only the user curves can be stored'; }
  if (fn === FN.run && g === G.unit && i === 3) { const ok = curveTo; curveTo = false; return ok ? null : 'the number of the curve must go first, or the unit stops'; }
  if (fn === FN.set && g === G.sound && i === 0 && P.valueOf(b, true) !== -1) return 'the unit can store to the place that plays only';
  return null;
};
const TO = 5000, waits = [[(b) => is(FN.set, G.edit, 52)(b) || is(FN.set, G.edit, 53)(b) || is(FN.run, G.sound, 2)(b), LOADED, LOADED], [(b) => is(FN.set, G.sound, 16)(b) || is(FN.run, G.sound, 1)(b), (b) => is(FN.event, 3, 3)(b) || is(FN.event, 3, 4)(b), is(FN.event, 3, 3)], [is(FN.run, G.unit, 3), is(FN.event, 4, 0), is(FN.event, 4, 0)], [is(FN.run, G.unit, 30), is(FN.event, 5, 1), is(FN.event, 5, 1)]];

export default {
  simulate: () => sv1Sim(), deviceIds: ['korg-sv1'],
  coverage: `Edits an SV-1 live: the equalizer and every setting of its ${P.SLOTS.reduce((n, s) => n + s.names.length, 0)} effect types, the RX noises, touch, the global settings and the tuning curves key by key. Reads and stores the 36 sounds and 8 favorites; the instrument of a place stays, as no message changes it. Checked with its own system program 1.3 in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x42], model: 0x60 }, deviceId: false, recognise: (raw) => P.fnOf(raw) !== null, isOwn: P.isOurs, isRequest: is(FN.ask),
  // a store ends before the next message (awaitOnSend); a place loads its effects after a select, an effect after its type
  gapAfter: (b) => (waits[0][0](b) ? 200 : is(FN.set, G.edit)(b) && b[7] >= 54 && b[7] < 60 ? 30 : waits.slice(1).some(([w]) => w(b)) ? 300 : 0),
  awaitOnSend: (b) => { const w = waits.find(([of]) => of(b)); return w ? { answer: w[1], ok: w[2], timeout: TO } : null; },
  refusal: (raw) => (is(FN.event, 3, 4)(raw) ? 'the store failed' : null), neverSend: never,
  skipOnSend: (raw) => { if (raw[0] !== 0xf0 || raw[1] !== 0x42) return null; if (raw[3] !== 0x60) return 'not for the SV-1'; const fn = P.fnOf(raw); if (fn === FN.value && raw[6] === G.edit && raw[7] < P.PLACES) return 'a name: the unit takes it with Store only'; return fn === null || ![FN.set, FN.ask, FN.reset, FN.run].includes(fn) ? 'an answer of the unit' : never(raw); },
  sendQuestion: (msgs) => { const to = P.storesTo(msgs), curves = msgs.filter(is(FN.run, G.unit, 3)).length, what = [to.length ? `${to.length > 6 ? `${to.length} sounds` : to.map((n) => (n === null ? 'the sound that plays' : P.placeName(n))).join(', ')}` : '', curves ? 'a user curve' : ''].filter(Boolean); return what.length ? `This replaces ${what.join(' and ')} of the SV-1. Each place keeps its instrument. Go on?` : null; },
  beforeWrite: keepBefore({ name: 'SV-1', count: P.PLACES, storesIn: (msgs) => P.storesTo(msgs).filter((n) => n !== null), label: P.placeName, read: readPlace, message: (_ctx, n, d) => P.storeMessages(d, n).flatMap((m) => Array.from(m)) }),
  describe, libraryItems, objects: [sound, global, curve],
  requests: [GLOBALS], fullDump: [...upTo(P.PLACES).map(dumpStep), GLOBALS],
  /** The answers of each place become what stores it again; then the unit goes back to where it was. */
  afterFullDump: async ({ g, results, send }) => {
    for (const r of results) if (r.step?.place !== undefined && r.count) { r.messages = P.storeMessages(P.withPlace(P.soundFrom(r.messages), r.step.place), r.step.place).map((m) => Uint8Array.from(m)); r.count = r.messages.length; } else if (r.count && r.step?.label === GLOBALS.label) { const d = P.globalFrom(r.messages); if (d) { r.messages = P.globalMessages(d).map((m) => Uint8Array.from(m)); r.count = r.messages.length; } }
    const d = g?.loadedKeys?.has('sound') ? g.objectData.sound : null; if (d && send) { hush(g.ctx, 6000); await send(Uint8Array.from(M.select(P.placeOf(d)))); }
  },
  midiNotes: [
    'Program change 0 to 35 selects a sound (1-1 to 6-6), 36 to 43 a favorite.',
    'Controllers 102 to 107 switch the equalizer, Pre-FX, amp and cabinet, modulation, reverb and Total FX; 91 is the send to the reverb.',
    'Controllers 70 to 78 move resonance, release, attack, cutoff, decay and vibrato. 1 and 2 are the wah pedal, 66 the speed of the rotary speaker.',
    'A complete dump selects every sound in turn: changes that are not stored are lost.',
  ],
  _test: { sound, global, curve, stateOf, never, placeAt, slotOf, asks },
};
