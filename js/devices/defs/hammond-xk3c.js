// Hammond XK-3c: portable organ with drawbars for two manuals and pedals, vibrato and chorus, tube overdrive, Leslie
// simulation, effects and an extra voice; 132 presets, 8 Leslie cabinets, 25 sets of custom tone wheels. From its own
// OS 1.024 (SH-2A), run in an emulator (tools/hammond/xk3c_board.mjs); docs/devices/hammond-xk3c.md.
//
// Changes go to what plays now, one message each. Stored pieces are read and written block by block: hammond-xk3c-link.js.
import * as M from './hammond-xk3c-memory.js';
import * as P from './hammond-xk3c-params.js';
import * as L from './hammond-xk3c-link.js';
import * as T from './hammond-xk3c-translate.js';
import { simulate } from './hammond-xk3c-sim.js';

const { stateOf } = L, { upTo, KEYS } = M;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dev = (ctx) => ctx.deviceId;
const UPPER = P.offsetOf('2B.0'), LOWER = P.offsetOf('2B.1'), PEDAL = P.offsetOf('2B.2'), PROG = P.offsetOf('2A.5'), LINK = P.offsetOf('13.0');
/** The settings as last read or changed here, or null. */
const settingsNow = (x) => ((x.loadedKeys ?? x.loaded)?.has('settings') ? (x.objectData ?? x.data)?.settings : null) ?? null;

// ------------------------------------------------------------------ names read from the unit
const listOf = (st, n, at, size, get) => { const list = upTo(n).map((i) => (L.knows(st, at(i), size) ? get(st.copy, i) : '')); return list.some(Boolean) ? list : null; };
const cabinetNames = (st) => listOf(st, M.CABINETS, M.AT.cabinet, M.CABINET, (m, i) => M.cabinetName(M.cabinetOf(m, i)));
const wheelNames = (st, type) => listOf(st, M.SETS, (i) => M.AT.wheels(type, i), M.WHEELSET, (m, i) => M.wheelsName(M.wheelsOf(m, type, i)));
const soundNames = (st, bank) => listOf(st, M.PER_BANK, (i) => M.AT.preset(bank, i), M.PRESET, (m, i) => M.soundName(m.subarray(M.AT.preset(bank, i), M.AT.preset(bank, i) + M.PRESET)));
P.useNames((ctx) => { if (!ctx) return null; const st = stateOf(ctx); return { cabinets: cabinetNames(st), wheels: upTo(M.TYPES).map((t) => wheelNames(st, t)) }; });

// ------------------------------------------------------------------ what plays now
/** The drawbar type whose wheels the Tone wheels page shows. */
const shown = { type: 0 };
/** Reads it and shows it on every page. */
async function refresh(api, fresh = true) {
  const { g } = api, m = await L.readNow(api, fresh);
  g.setObjectData('preset', M.currentSound(m));
  g.setObjectData('cabinet', M.currentCabinet(m));
  g.setObjectData('wheels', M.currentWheels(m, shown.type));
  g.setObjectData('settings', M.settingsOf(m));
  return m;
}
const fetchNow = (get) => async (api) => get(await L.readNow(api));
const send = (ctx, out) => { L.touched(ctx); return out; };
const liveChange = (p, v, ctx) => { const [area, group, index, form] = P.LIVE.get(p.id); return M.change(dev(ctx), area, group, index, ...P.bytesFor(form, v)); };
const REVERB = ['08.7', '08.8', '08.9'], TYPE = '08.5';
function sendSound(p, v, d, ctx) {
  if (p.id === '07.7') ctx.loaded?.delete('cabinet'); // the unit loads another one: read when its page opens
  if (/^00\.1[3-7]$/.test(p.id) && shown.type === Number(p.id.slice(3)) - 13) ctx.loaded?.delete('wheels');
  if (!P.LIVE.has(p.id)) return send(ctx, p.offset < M.PRESET ? M.dump(dev(ctx), M.KIND.PRESET, d.slice(0, M.PRESET)) : M.dump(dev(ctx), M.KIND.PARTS, d.slice(M.PRESET, M.SOUND)));
  if (p.id !== TYPE) return send(ctx, liveChange(p, v, ctx));
  // the unit puts its own reverb times in with a new type: ours again
  const next = P.reverbTimes(Uint8Array.from(d));
  return send(ctx, [liveChange(p, v, ctx), ...REVERB.filter((id) => (id === '08.7' ? ![7, 8].includes(v) : v >= 7)).map((id) => liveChange({ id }, next[P.offsetOf(id)], ctx))]);
}
const SOUND_PARAMS = P.SOUND_PARAMS.map((p) => (p.id === TYPE ? { ...p, after: (d) => { P.reverbTimes(d); } } : p));

/** Program changes choose a preset when the upper part has a channel; and it comes as stored when the unit loads all of it. */
const canChoose = (s) => !!s && s[UPPER] < 16 && !!s[PROG];
const loadsAll = (s, b) => !!s && !!s[LINK] && s.slice(6 + 9 * b, 6 + 9 * b + 9).every(Boolean);
async function settingsFirst(api) { if (!settingsNow(api.g)) await refresh(api, false); return settingsNow(api.g); }
async function choose(api, b, i) {
  const ch = settingsNow(api.g)[UPPER];
  L.touched(api.g);
  for (const m of [[0xb0 | ch, 0, b], [0xc0 | ch, i]]) await api.g.client.send(Uint8Array.from(m));
  await sleep(api.g.demo ? 30 : 400);
}
const storedSound = async (api, b, i, fresh = false) => { await L.readPiece(api, M.AT.preset(b, i), M.PRESET, fresh); return M.soundOf(await L.readPiece(api, M.AT.parts(b, i), M.PARTS, fresh), b, i); };
async function playStored(api, b, i) {
  const d = await storedSound(api, b, i);
  L.touched(api.g);
  for (const m of M.soundDump(dev(api.g.ctx), d)) await api.g.client.send(m);
  api.g.loadedKeys?.delete('cabinet'); api.g.loadedKeys?.delete('wheels');
  return d;
}
/** What is shown is what plays: the preset is chosen on the unit and read, or read from its memory and sent. */
async function fetchSound(api, b, i) {
  const s = await settingsFirst(api);
  if (canChoose(s) && loadsAll(s, b)) {
    await choose(api, b, i);
    const d = M.currentSound(await refresh(api)), st = stateOf(api.g);
    for (const p of M.putSound(b, i, d)) st.copy.set(p.bytes, p.at); // the unit has just loaded it from there
    api.g.emit?.('names', 'preset');
    return d;
  }
  return playStored(api, b, i);
}
async function playSound(api, b, i) {
  const s = await settingsFirst(api);
  if (!canChoose(s)) { api.g.setObjectData('preset', await playStored(api, b, i)); return; }
  await choose(api, b, i);
  await refresh(api);
}

// ------------------------------------------------------------------ storing: started by store(), waited for by stored()
const storing = (pieces) => ({
  store: (b, i, ctx, d) => {
    const st = stateOf(ctx);
    st.job = st.api ? L.storePieces(st.api, pieces(b, i, d)) : null;
    st.job?.catch((err) => st.api.toast?.(err.message, 'warn', 9000));
    return null;
  },
  stored: async (api, b, i, d) => { const st = stateOf(api.g), job = st.job ?? L.storePieces(api, pieces(b, i, d)); st.job = null; return job; },
});
const HANDS_OFF = 'Do not touch the unit meanwhile.';
/** Read names: the unit sends its memory from the start up to the piece `at(bank)`. */
const scan = (at, size, namesIn) => ({
  scanBank: async (api, b, onName) => { await L.readPiece(api, at(b), size, true); (namesIn(stateOf(api.g), b) || []).forEach((n, i) => onName(i, n)); },
  scanNote: (b) => `The unit sends its memory from the start: about ${L.secondsTo(at(b) + size)} seconds to these. ${HANDS_OFF}`,
});
const question = (what, at, held) => `Store this as ${what}${held ? `, in place of "${held}"` : ''}? The unit is read first: about ${L.secondsTo(at)} seconds. ${HANDS_OFF}`;
const soundLabel = (b, i) => `${KEYS[b]}-${KEYS[i]}`;
const BANKS = upTo(M.BANKS).map((b) => [b, `Bank ${KEYS[b]}`]);

// ------------------------------------------------------------------ what the unit sends when its panel is used
const bars = { 0x50: ['00', 18, 9, UPPER], 0x51: ['0B', 0, 9, LOWER], 0x52: ['0C', 0, 2, PEDAL] };
const channelOk = (ctx, at, ch) => { const s = settingsNow(ctx); return !s || s[at] === ch; };
/** A controller from the panel -> [id, value], or null. */
function fromPanel(raw, ctx) {
  if ((raw[0] & 0xf0) !== 0xb0) return null;
  const ch = raw[0] & 15, [, cc, v] = raw, bar = bars[cc];
  if (bar) { const n = Math.floor(v / 9); return n < bar[2] && channelOk(ctx, bar[3], ch) ? [`${bar[0]}.${bar[1] + n}`, v % 9] : null; }
  if (!channelOk(ctx, UPPER, ch)) return null;
  const st = stateOf(ctx), n = (st.nrpn[ch] ??= {});
  if (cc === 99) n.index = v; else if (cc === 98) n.group = v; else if (cc === 6) n.high = v;
  if (cc !== 6 && cc !== 38) return null;
  const id = P.NRPN.get(`${n.group}:${n.index}`);
  if (!id) return null;
  const form = P.LIVE.get(id)?.[3] ?? 1;
  if (form === 3) return cc === 38 ? [id, (n.high << 7) | v] : null;
  return cc === 6 ? [id, form === 0 ? v - 64 : v] : null;
}
const byId = (params) => new Map(params.map((p) => [p.id, p]));
function takeChange(params) {
  const map = byId(params);
  return (raw, d, ctx) => {
    const x = fromPanel(raw, ctx), p = x && map.get(x[0]);
    if (!p) return null;
    const next = Uint8Array.from(d);
    if (p.size === 2) { next[p.offset] = x[1] >> 8; next[p.offset + 1] = x[1] & 255; } else next[p.offset] = x[1] & 255;
    if (p.id === TYPE) P.reverbTimes(next);
    return next;
  };
}
/** The pieces of a TEMPORARY DUMP, block by block. */
function takeDump(raw, d, ctx, kinds) {
  if (!M.isBlock(raw)) return null;
  const b = M.parseBlock(raw), to = kinds[b.kind], st = stateOf(ctx);
  if (to === undefined || !b.data) return null;
  const got = (st.parts[b.kind] ??= []);
  got[b.n] = b.data;
  const size = M.KIND_SIZE[b.kind];
  if (b.n !== Math.ceil(size / M.BLOCK) - 1 || upTo(b.n + 1).some((n) => !got[n])) return null;
  const next = Uint8Array.from(d);
  next.set(M.join(...got).subarray(0, size), to);
  st.parts[b.kind] = [];
  return next;
}
const soundChange = takeChange(P.SOUND_PARAMS), settingsChange = takeChange(P.SETTINGS_PARAMS), cabinetChange = takeChange(P.CABINET_PARAMS);
function receiveSound(raw, d, ctx) {
  const st = stateOf(ctx);
  if ((raw[0] & 0xf0) === 0xc0 && channelOk(ctx, UPPER, raw[0] & 15) && !st.reader) { st.stale = true; st.now = null; st.api?.g?.emit?.('badge', 'preset'); return null; }
  return raw[0] === 0xf0 ? takeDump(raw, d, ctx, { [M.KIND.PRESET]: 0, [M.KIND.PARTS]: M.PRESET }) : soundChange(raw, d, ctx);
}
const reread = (g) => { const { api } = stateOf(g); if (api) { g.setBusy?.(1, 'Reading the XK-3c'); refresh(api).catch((err) => g.error?.(err, 'Read')).finally(() => g.setBusy?.(0)); } };

// ------------------------------------------------------------------ the pages
const fromSyxPiece = (kinds, whole) => (msgs) => {
  const p = M.piecesOf(msgs);
  if (kinds.every((k) => p[k])) return M.join(...kinds.map((k) => p[k]));
  return p[2] ? whole(p[2]) : null;
};
const nameField = (at, help, sendName) => ({ length: M.NAME, get: (d) => String.fromCharCode(...d.subarray(at, at + M.NAME)).trimEnd(), set: (d, t) => M.putText(d, at, t), help, ...(sendName ? { send: sendName } : {}) });
const NAME_RULE = 'Up to 10 letters, digits and signs';
const groups = (params) => P.groupsOf(params).map((group) => ({ group }));

const preset = {
  key: 'preset', page: 'Preset', icon: '♫', label: 'Preset', size: M.SOUND, init: () => T.initSound(), params: SOUND_PARAMS, sections: P.SOUND_SECTIONS, layout: groups(P.SOUND_PARAMS).map((x) => (['Upper', 'Lower'].includes(x.group) ? { ...x, wide: true } : x)), cols: 2,
  autoLoad: true, name: M.soundName, category: () => 'organ',
  nameField: nameField(M.NAME_AT, NAME_RULE, (d, ctx) => send(ctx, M.nameChange(dev(ctx), M.soundName(d)))),
  note: 'What plays now: changes are heard at once. Store keeps it.',
  groupInfo: { 'Key ranges': { note: 'For the manuals and MIDI.' }, Reverb: { note: 'A new type brings its own times.' }, Depths: { note: 'Vibrato and chorus, for each mode.' } },
  fetch: fetchNow(M.currentSound), sendParam: sendSound, receive: receiveSound,
  badge: (g) => (stateOf(g).stale ? { text: 'Read again', kind: 'warn', title: 'Another preset was chosen on the unit. Click to read it.', onclick: () => reread(g) } : null),
  sendAll: { label: 'Send preset', title: 'Send the whole preset into what plays now (not stored)', build: (d, ctx) => send(ctx, M.soundDump(dev(ctx), d)) },
  toSyx: (d, ctx) => M.soundDump(dev(ctx), d), fromSyx: fromSyxPiece([7, 8], M.currentSound),
  actions: [{ label: 'Init', title: 'A plain organ to start from', run: (api) => { const d = T.initSound(); api.setData(d); api.send(send(api.ctx, M.soundDump(dev(api.ctx), d))); } }],
  slots: {
    label: 'Presets', banks: BANKS, count: M.PER_BANK, slotLabel: (_b, i) => (i ? `${KEYS[i]} ${i}` : 'C'), name: M.soundName,
    names: (b, ctx) => soundNames(stateOf(ctx), b), namesOnOpen: false,
    ...scan((b) => M.AT.preset(b, 0), M.PRESET * M.PER_BANK, soundNames),
    fetch: fetchSound, play: playSound,
    storeQuestion: (b, i, ctx) => question(`preset ${soundLabel(b, i)}`, M.AT.parts(b, i), soundNames(stateOf(ctx), b)?.[i]),
    ...storing(M.putSound),
    note: 'Named by the two keys that choose them: bank key, then number key.',
  },
  generator: { exclude: ['Upper zone 1', 'Upper zone 2', 'Upper zone 3', 'Lower zone 1', 'Lower zone 2', 'Pedal zone', 'Key ranges', 'Split and coupler', 'Assignable knobs', 'Assignable buttons'] },
  toCommon: T.soundToCommon, fromCommon: T.soundFromCommon,
};

const initBank = () => M.join(...upTo(M.PER_BANK).map(() => T.initSound().slice(0, M.PRESET)), ...upTo(M.PER_BANK).map(() => T.initSound().slice(M.PRESET)));
const bankWord = (d) => [...new Set(upTo(M.PER_BANK).slice(1).map((i) => M.soundName(M.soundIn(d, i))))].slice(0, 3).join(', ');
const text = (key, label, group, get) => ({ key, label, group, readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, get(d) || '-']] }) });
const bankWords = (st) => { const list = upTo(M.BANKS).map((b) => (soundNames(st, b) || []).slice(1).filter(Boolean).slice(0, 3).join(', ')); return list.some(Boolean) ? list : null; };
/** A bank as its part of a setup file: the unit has no message for a bank alone. */
const bank = {
  key: 'bank', page: 'Bank', icon: '▤', label: 'Bank of presets', size: M.BANK, init: initBank, autoLoad: false, notLive: true, cols: 3, name: bankWord, category: () => 'none',
  params: upTo(M.PER_BANK).map((i) => text(`p${i}`, i ? `${KEYS[i]} ${i}` : 'C', 'Presets', (d) => M.soundName(M.soundIn(d, i)))),
  note: 'Eleven presets in one piece: choose a bank below to read, move or replace it whole.',
  slots: {
    label: 'Banks', banks: [[0, 'Bank keys C-B']], count: M.BANKS, slotLabel: (_b, i) => `Bank ${KEYS[i]}`, name: bankWord, namesOnOpen: false,
    names: (_b, ctx) => bankWords(stateOf(ctx)), ...scan(() => M.AT.preset(0, 0), M.PRESET * M.PER_BANK + 0x743 * (M.BANKS - 1), bankWords),
    fetch: async (api, _b, i) => M.bankOf(await L.readPiece(api, M.AT.parts(i, 0), M.PARTS * M.PER_BANK, true), i),
    storeQuestion: (_b, i) => question(`bank ${KEYS[i]}, in place of all eleven presets there`, M.AT.parts(i, M.PER_BANK - 1)),
    ...storing((_b, i, d) => [{ at: M.AT.preset(i, 0), bytes: d.slice(0, M.PER_BANK * M.PRESET) }, { at: M.AT.parts(i, 0), bytes: d.slice(M.PER_BANK * M.PRESET) }]),
  },
  ...T.native('bank', bankWord, M.BANK, initBank),
};

/** Loads a stored cabinet or wheel set into what plays now, then reads it. */
const loadBy = (id, get) => async (api, b, i) => {
  const [area, group, index] = P.LIVE.get(id(b));
  L.touched(api.g);
  await api.g.client.send(M.change(dev(api.g.ctx), area, group, index, i, 0));
  await sleep(api.g.demo ? 30 : 400);
  if (id(b) !== '07.7') shown.type = Number(b);
  return get(await refresh(api));
};
const loadCabinet = loadBy(() => '07.7', M.currentCabinet), loadWheels = loadBy((b) => `00.${13 + Number(b)}`, (m) => M.currentWheels(m, shown.type));
const cabinet = {
  key: 'cabinet', page: 'Cabinet', icon: '◎', label: 'Leslie cabinet', size: M.CABINET, init: () => T.initCabinet(), params: P.CABINET_PARAMS, layout: groups(P.CABINET_PARAMS), cols: 2,
  autoLoad: true, name: M.cabinetName, category: () => 'none', nameField: nameField(0, `${NAME_RULE}. Sent with Store.`),
  note: 'The cabinet of the preset that plays: changes are heard at once. Store keeps it, for every preset that uses it.',
  fetch: fetchNow(M.currentCabinet), sendParam: (p, v, _d, ctx) => send(ctx, liveChange(p, v, ctx)), receive: cabinetChange,
  slots: {
    label: 'Cabinets', banks: [[0, 'Cabinets 1-8']], count: M.CABINETS, slotLabel: (_b, i) => String(i + 1), name: M.cabinetName, namesOnOpen: false, names: (_b, ctx) => cabinetNames(stateOf(ctx)),
    ...scan(() => M.AT.cabinet(0), M.CABINET * M.CABINETS, cabinetNames),
    fetch: loadCabinet, play: loadCabinet,
    storeQuestion: (_b, i, ctx) => question(`cabinet ${i + 1}`, M.AT.cabinet(i), cabinetNames(stateOf(ctx))?.[i]),
    ...storing((_b, i, d) => [{ at: M.AT.cabinet(i), bytes: d }]),
    note: 'Edit and Play choose the cabinet for the preset that plays.',
  },
  ...T.native('cabinet', M.cabinetName, M.CABINET, () => T.initCabinet()),
};
const typeName = (t) => P.DRAWBAR_TYPES[t] ?? '?';
const wheels = {
  key: 'wheels', page: 'Tone wheels', icon: '⚙', label: 'Custom tone wheels', size: M.WHEELSET + 1, init: () => T.initWheels(), params: P.WHEEL_PARAMS, sections: P.WHEEL_SECTIONS, layout: P.groupsOf(P.WHEEL_PARAMS).map((group) => ({ group, wide: true })), cols: 1,
  autoLoad: true, name: M.wheelsName, category: () => 'none',
  nameField: nameField(1, NAME_RULE, (d, ctx) => send(ctx, Uint8Array.from([0xf0, 0x55, dev(ctx), 0x10, 0x19, 0x13, 2, d[0] << 4, 0, ...d.slice(1, 1 + M.NAME), 0xf7]))),
  note: 'The 96 wheels of the set the preset uses, for one drawbar type: changes are heard at once.',
  target: { label: 'For type', options: () => P.WHEEL_TYPES, title: 'Each type has its own set in use', value: () => shown.type, set: (v) => { shown.type = Number(v); } },
  fetch: fetchNow((m) => M.currentWheels(m, shown.type)),
  sendParam: (p, v, d, ctx) => send(ctx, M.change(dev(ctx), 2, (d[0] << 4) + p.wheel[0].group, p.wheel[1], ...P.wheelBytes(p.wheel[0], v))),
  slots: {
    label: 'Sets', banks: P.WHEEL_TYPES, count: M.SETS, slotLabel: (_b, i) => String(i + 1), name: M.wheelsName, namesOnOpen: false, names: (b, ctx) => wheelNames(stateOf(ctx), Number(b)),
    ...scan((b) => M.AT.wheels(Number(b), 0), M.WHEELSET * M.SETS, (st, b) => wheelNames(st, Number(b))),
    fetch: loadWheels, play: loadWheels,
    storeQuestion: (b, i, ctx) => question(`${typeName(b)} set ${i + 1}`, M.AT.wheels(Number(b), i), wheelNames(stateOf(ctx), Number(b))?.[i]),
    ...storing((b, i, d) => [{ at: M.AT.wheels(Number(b), i), bytes: d.slice(1) }]),
    note: 'Edit and Play choose the set for the preset that plays.',
  },
  ...T.native('wheels', M.wheelsName, M.WHEELSET + 1, () => T.initWheels()),
};

function sendSetting(p, v, d, ctx) {
  if (P.LIVE.has(p.id)) return send(ctx, liveChange(p, v, ctx));
  // the others travel with the whole of their part, which holds the pedal calibration: only after a read
  if (!ctx.loaded?.has('settings')) { stateOf(ctx).api?.toast?.('Not sent: read the settings first (Get from device).', 'warn', 5000); return null; }
  return send(ctx, p.offset < M.CONTROL ? M.dump(dev(ctx), M.KIND.CONTROL, d.slice(0, M.CONTROL)) : M.dump(dev(ctx), M.KIND.SYSTEM, d.slice(M.CONTROL)));
}
const settings = {
  key: 'settings', page: 'Settings', icon: '☰', label: 'Settings', size: M.CONTROL + M.SYSTEM, init: T.initSettings, params: P.SETTINGS_PARAMS, sections: P.SETTINGS_SECTIONS, layout: groups(P.SETTINGS_PARAMS), cols: 3,
  autoLoad: true, mainlib: false, name: () => '', category: () => 'none',
  note: 'For the whole unit. Changes count at once.',
  groupInfo: { 'Set on the unit': { note: 'Menu MIDI. The unit takes these from its panel only.' }, 'Lower and pedal': { note: 'Below: what a preset of each bank brings with it when it is chosen.' } },
  fetch: fetchNow(M.settingsOf), sendParam: sendSetting,
  receive: (raw, d, ctx) => (raw[0] === 0xf0 ? takeDump(raw, d, ctx, { [M.KIND.CONTROL]: 0, [M.KIND.SYSTEM]: M.CONTROL }) : settingsChange(raw, d, ctx)),
  toSyx: (d, ctx) => M.settingsDump(dev(ctx), d), fromSyx: fromSyxPiece([9, 10], M.settingsOf),
  multi: {
    page: 'MIDI channels', label: 'Parts', count: 3, section: (i) => ['upper', 'lower', 'pedal'][i], partLabel: (i) => ['Upper', 'Lower', 'Pedal'][i],
    on: (i, d) => d[UPPER + i] < 16, columns: [{ label: 'MIDI channel', params: ['Channel'], role: 'channel' }], channels: upTo(16).map((v) => [v, String(v + 1)]),
    note: 'The upper channel also takes program changes and NRPN.',
  },
};

const emptyMemory = () => {
  const m = new Uint8Array(M.SIZE);
  M.putText(m, 0, 'XK3CSetup ', 12); m[10] = 0; m[11] = 0; M.putText(m, M.AT.setupName, 'MIDIMaster', 16);
  for (let b = 0; b < M.BANKS; b++) for (let i = 0; i < M.PER_BANK; i++) for (const p of M.putSound(b, i, T.initSound(i ? 'Init' : 'Cancel'))) m.set(p.bytes, p.at);
  for (let i = 0; i < M.CABINETS; i++) m.set(T.initCabinet(`Cabinet ${i + 1}`), M.AT.cabinet(i));
  for (let t = 0; t < M.TYPES; t++) for (let s = 0; s < M.SETS; s++) m.set(T.initWheels(t, `Set ${s + 1}`).slice(1), M.AT.wheels(t, s));
  const d = T.initSound('Init');
  m.set(d.slice(0, M.PRESET), M.AT.current); m.set(d.slice(M.PRESET), M.AT.currentParts); m.set(T.initCabinet('Cabinet 1'), M.AT.currentCabinet);
  for (let t = 0; t < M.TYPES; t++) m.set(T.initWheels(t, 'Set 1').slice(1), M.AT.currentWheels(t));
  const s = T.initSettings(); m.set(s.slice(0, M.CONTROL), M.AT.control); m.set(s.slice(M.CONTROL), M.AT.system);
  // the two saved copies of what plays (for the unit's own use)
  m.copyWithin(0xa8d7, M.AT.current, M.AT.current + M.PRESET); m.copyWithin(0xa980, M.AT.current, M.AT.current + M.PRESET);
  m.copyWithin(0xaa29, M.AT.currentParts, M.AT.currentParts + M.PARTS); m.copyWithin(0xaa79, M.AT.currentParts, M.AT.currentParts + M.PARTS);
  return m;
};
async function replaceAll(api, mem, title, words) {
  if (!M.isMemory(mem)) { api.toast('No setup here yet: read one, or take one from the Branch Library.', 'warn', 5000); return; }
  if (!(await api.confirm(title, `${words} The unit is read first, then written: about two minutes. ${HANDS_OFF}`, title))) return;
  await L.storeAll(api, Uint8Array.from(mem));
  api.toast('Stored.', 'good', 3000);
  await refresh(api);
}
const memory = {
  key: 'memory', page: 'Memory', icon: '▦', label: 'Whole setup', size: M.SIZE, init: emptyMemory, autoLoad: false, fetchOnOpen: false, notLive: true, cols: 3, name: M.setupName, category: () => 'none',
  params: [text('name', 'Setup', 'Setup', M.setupName), ...upTo(M.BANKS).map((b) => text(`b${b}`, `Bank ${KEYS[b]}`, 'Presets', (d) => bankWord(M.bankOf(d, b)))), ...upTo(M.CABINETS).map((i) => text(`c${i}`, `Cabinet ${i + 1}`, 'Cabinets', (d) => M.cabinetName(M.cabinetOf(d, i))))],
  layout: [{ group: 'Setup' }, { group: 'Presets' }, { group: 'Cabinets' }],
  note: 'All presets, cabinets, wheel sets and settings. Reading takes about 50 seconds and brings all names. Save it in the Branch Library before big changes.',
  fetch: (api) => L.readAll(api).then((m) => Uint8Array.from(m)),
  actions: [
    { label: 'Replace everything', title: 'Send this whole setup to the unit', run: (api) => replaceAll(api, api.data, 'Replace everything', 'This replaces all presets, cabinets, tone wheels and settings on the XK-3c.') },
    { label: 'Put back', title: 'The setup the unit had before Replace everything', available: (g) => !!stateOf(g).before, run: (api) => replaceAll(api, stateOf(api.g).before, 'Put back', 'This puts back the setup the XK-3c had before the last Replace everything.') },
  ],
  toSyx: (d, ctx) => M.dump(dev(ctx), M.KIND.SETUP, d), fromSyx: (msgs) => M.piecesOf(msgs)[2] ?? null,
  ...T.native('setup', M.setupName, M.SIZE, emptyMemory),
};

// ------------------------------------------------------------------ files and library
function libraryItems(msgs) {
  const own = msgs.filter(M.isBlock), p = M.piecesOf(own), of = (k) => own.filter((m) => k.includes(m[6])), items = [];
  if (p[2]) {
    const m = p[2], all = of([2]);
    items.push({ key: 'setup', label: 'Whole setup', name: M.setupName(m), object: 'memory', data: m, msgs: all });
    for (let b = 0; b < M.BANKS; b++) {
      items.push({ key: `bank${b}`, label: `Bank ${KEYS[b]}`, name: bankWord(M.bankOf(m, b)), object: 'bank', data: M.bankOf(m, b), msgs: all });
      for (let i = 0; i < M.PER_BANK; i++) { const d = M.soundOf(m, b, i); items.push({ key: `p${b}.${i}`, label: soundLabel(b, i), name: M.soundName(d), object: 'preset', data: d, msgs: M.soundDump(16, d) }); }
    }
    for (let i = 0; i < M.CABINETS; i++) { const d = M.cabinetOf(m, i); items.push({ key: `c${i}`, label: `Cabinet ${i + 1}`, name: M.cabinetName(d), object: 'cabinet', data: d, msgs: all }); }
    for (let t = 0; t < M.TYPES; t++) for (let s = 0; s < M.SETS; s++) { const d = M.wheelsOf(m, t, s); items.push({ key: `w${t}.${s}`, label: `${typeName(t)} set ${s + 1}`, name: M.wheelsName(d), object: 'wheels', data: d, msgs: all }); }
    items.push({ key: 'settings', label: 'Settings', name: '', object: 'settings', data: M.settingsOf(m), msgs: M.settingsDump(16, M.settingsOf(m)) });
  }
  if (p[7] && p[8]) { const d = M.join(p[7], p[8]); items.push({ key: 'now', label: 'Preset', name: M.soundName(d), object: 'preset', data: d, msgs: of([7, 8]) }); }
  if (p[9] && p[10]) items.push({ key: 'set', label: 'Settings', name: '', object: 'settings', data: M.join(p[9], p[10]), msgs: of([9, 10]) });
  return items;
}
/** What must not go out from a file: the requests that crash this OS, other operations, updates and resets. */
const skipOnSend = (raw) => {
  if (raw[0] !== 0xf0 || raw[1] === 0x7e || raw[1] === 0x7f) return raw[1] === 0x7e && raw[3] === 0x09 ? 'it resets the unit' : null;
  if (!M.isOwn(raw)) return 'not a dump of the XK-3c';
  return M.isBlock(raw) || M.isAck(raw) || raw[5] === 0x13 || (raw[5] === 0x12 && raw[6] === M.KIND.SETUP) ? null : 'the XK-3c must not be sent this';
};

const def = {
  coverage: 'Edits everything in an XK-3c: presets with their lower and pedal parts and external zones, Leslie cabinets, custom tone wheels and settings, live; stores each into its place, or the whole setup. From its OS 1.024, checked against that OS in an emulator; not on hardware.',
  simulate: () => simulate(emptyMemory),
  sysex: { manufacturer: [0x55], deviceIdDefault: 16 },
  minGap: 2, link: () => ({ key: 'din', label: 'DIN MIDI', gap: 5 }), // it reads its MIDI IN by interrupt and works a message off in under a millisecond
  // a block's time on the wire; after the last one the unit writes its flash memory
  gapAfter: (b) => (M.isBlock(b) ? (b[6] === M.KIND.SETUP && ((b[7] << 7) | b[8]) === M.LAST ? 3000 : 50) : b[0] === 0xf0 ? 4 : 0),
  answer: L.answer,
  unitSetup: [
    { name: 'Device ID', value: '17 (one more than the number here)', required: true, where: 'MENU, MIDI, page MAST ID', need: 'everything but notes and controllers.' },
    { name: 'RECV.DUMP', value: 'ON', required: true, where: 'MENU, MIDI, page MAST ID', need: 'storing, and sending a whole preset.' },
    { name: 'CH UPPER', value: '1-16, not OF', where: 'MENU, MIDI, page CH, or the Settings page here', need: 'Play, and seeing the panel move here.', more: 'LOWER and PEDL are the channels of the other two parts. Without the upper channel, Edit and Play take longer: they read the memory and send the preset.' },
    { name: 'NRPN, PROG and REGI', value: 'ON', where: 'MENU, MIDI, or the Settings page here', need: 'seeing panel changes here, and Play.' },
  ],
  describe: M.describe, recognise: M.isBlock, isOwn: M.isOwn, isRequest: (raw) => M.isOwn(raw) && (raw[5] === 0x12 || raw[5] === 0x14),
  requests: [{ label: 'Whole setup', bytes: (ctx) => M.askSetup(ctx.deviceId), needs: 'reply' }],
  fullDump: [{ request: 'Whole setup', accept: M.isBlock, expect: (got) => got.some((m) => m[6] === M.KIND.SETUP && M.parseBlock(m).n === M.LAST), timeout: 8000, quiet: 3000, seconds: 52 }],
  panelDump: { text: 'MENU, MIDI, page ALL DUMP', quiet: 3000, expect: M.BLOCKS },
  libraryItems, skipOnSend,
  sendQuestion: (msgs) => (msgs.some((m) => M.isBlock(m) && m[6] === M.KIND.SETUP) ? { title: 'Replace everything', ok: 'Replace everything', text: `This replaces all presets, cabinets, tone wheels and settings on the XK-3c. ${HANDS_OFF}` } : null),
  objects: [preset, bank, cabinet, wheels, settings, memory],
  midiNotes: [
    'Notes play the upper, lower and pedal parts, each on its own channel. The second MIDI IN is for a lower manual and pedals, or a second input: menu MIDI.',
    'Bank select (controller 0) 0-11 and program change 0-11 choose a preset: bank key, then number key. 0 is Cancel, 11 the drawbars as they stand.',
    'Controllers 12-20 set the upper drawbars, 21-29 the lower ones, in steps of 16; 80, 81 and 82 any drawbar of the upper, lower and pedal part.',
  ],
};
def._test = { stateOf, preset, bank, cabinet, wheels, settings, memory, emptyMemory, libraryItems, refresh };
export default def;
