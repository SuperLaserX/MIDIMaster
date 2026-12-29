// Hammond XK-1c: single keyboard organ with drawbars, vibrato and chorus, Leslie simulation, overdrive, effects and pipes;
// 64 user and 64 preset patches, 8 user cabinets, 15 sets of custom tone wheels. From its own program 1.012 (SH-2A), run in
// an emulator (tools/hammond/xk1c_board.mjs); docs/devices/hammond-xk1c.md.
//
// Changes go to what plays now, one message each, or as the packets that hold them. The whole memory can be read; it is
// written packet by packet, never its last one (UNSAFE in hammond-xk1c-memory.js).
import * as M from './hammond-xk1c-memory.js';
import * as P from './hammond-xk1c-params.js';
import * as T from './hammond-xk1c-translate.js';
import { stateOf } from './hammond-packets.js';
import { simulate } from './hammond-xk1c-sim.js';

const { upTo, KIND, NOW, AT, L } = M, X = M.M;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dev = (ctx) => ctx.deviceId;
const TX = P.offsetOf('21.0'), RX = P.offsetOf('21.3'), PROG = P.offsetOf('20.6'), REGI = P.offsetOf('20.7'), LOADS = P.offsetOf('0E.0');
const CABINET = P.offsetOf('08.3'), WHEEL = P.offsetOf('00.9'), TYPE = '09.5';
const GLIDE = '07.9'; // down: its message only takes values up
const APPLY = 27, READ_SECONDS = 15;
/** The settings as last read or changed here, or null. */
const settingsNow = (x) => ((x.loadedKeys ?? x.loaded)?.has('settings') ? (x.objectData ?? x.data)?.settings : null) ?? null;
const readFirst = (ctx) => { stateOf(ctx).api?.toast?.('Not sent: read the unit first (Get from device).', 'warn', 5000); return null; };

// ------------------------------------------------------------------ names read from the unit
const listOf = (st, n, get) => (st.mem ? upTo(n).map((i) => get(st.mem, i)) : null);
const patchNames = (st) => listOf(st, M.PATCHES, (m, i) => M.patchName(M.patchOf(m, i)));
const cabinetNames = (st) => listOf(st, M.CABINETS, (m, i) => M.cabinetName(M.cabinetOf(m, i)));
const wheelNames = (st, t) => listOf(st, M.SETS, (m, i) => M.wheelsName(M.wheelsOf(m, t, i)));
P.useNames((ctx) => { if (!ctx) return null; const st = stateOf(ctx); return { patches: patchNames(st), cabinets: cabinetNames(st), wheels: upTo(M.TYPES).map((t) => wheelNames(st, t)) }; });
async function readStored(api, { fresh = false, age = 3000 } = {}) {
  const st = stateOf(api.g), m = await L.read(api, KIND.ALL, { fresh, age, label: 'Reading the memory' });
  st.mem = m;
  api.g.emit?.('names', 'patch');
  return m;
}

// ------------------------------------------------------------------ what plays now
/** The tone wheel organ whose set the Tone wheels page shows. */
const shown = { type: 0 };
const settingsRead = async (api, fresh) => M.join(await L.read(api, KIND.GLOBAL, { fresh }), await L.read(api, KIND.SYSTEM, { fresh }));
async function readNow(api, fresh = false) { const st = stateOf(api.g), m = await L.read(api, KIND.NOW, { fresh }); st.now = Uint8Array.from(m); st.stale = false; return m; }
/** Reads it and shows it on every page. */
async function refresh(api, fresh = true) {
  const { g } = api, m = await readNow(api, fresh);
  g.setObjectData('patch', M.nowPatch(m));
  g.setObjectData('cabinet', M.nowCabinet(m));
  g.setObjectData('wheels', M.nowWheels(m, shown.type));
  g.setObjectData('pipes', M.nowPipes(m));
  g.setObjectData('settings', await settingsRead(api, fresh));
  return m;
}
const fetchNow = (get) => async (api) => get(await readNow(api));
const changed = (ctx, out) => { L.touched(ctx); return out; };
const live = (id, v, ctx) => { const [group, index, form] = P.LIVE.get(id); return X.set(dev(ctx), 0, group, index, ...P.bytesFor(form, v)); };
/** Keeps what was read of the unit in step with what is sent. */
const hold = (ctx, at, d) => { stateOf(ctx).now?.set(d, at); };
/** Packets of what plays now, as it is with `d` at `at`; null when nothing was read yet. */
function nowPackets(ctx, at, d, from, to, apply = false) {
  const { now } = stateOf(ctx);
  if (!now) return null;
  hold(ctx, at, d);
  const first = from >> 6, last = (to - 1) >> 6;
  return changed(ctx, [...upTo(last - first + 1).map((i) => first + i), ...(apply ? [APPLY] : [])].map((n) => X.packet(dev(ctx), KIND.NOW, n, now.subarray(n * 64, (n + 1) * 64))));
}
/** A patch into what plays now. The unit then loads the cabinet and the wheel sets it names. */
function patchDump(ctx, d) {
  for (const k of ['cabinet', 'wheels']) ctx.loaded?.delete(k);
  return nowPackets(ctx, NOW.patch, d, 0, NOW.patch + M.PATCH, true) ?? changed(ctx, everyValue(d, ctx));
}
const BAR_CC = { '00': 12, '01': 21 }, PEDAL_CC = [33, 35];
const barCc = (p) => (p.cc === 82 ? PEDAL_CC[p.step] : BAR_CC[p.id.slice(0, 2)] + p.step);
/** The channel for drawbars and program changes, or null when the unit takes them on none. */
const channelFor = (ctx, sw) => { const s = settingsNow(ctx); return !s ? 0 : s[RX] < 16 && s[sw] ? s[RX] : null; };
const barMessage = (p, v, ch) => Uint8Array.from([0xb0 | ch, barCc(p), v > 7 ? 127 : 16 * v]);
/** Without the bytes around it a patch goes value by value: all but its name. */
function everyValue(d, ctx) {
  const ch = channelFor(ctx, REGI) ?? 0, seen = new Set(), out = [];
  for (const p of P.PATCH_PARAMS) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    const v = p.signed ? (d[p.offset] << 24) >> 24 : d[p.offset];
    if (p.cc) out.push(barMessage(p, v, ch)); else if (P.LIVE.has(p.id)) out.push(live(p.id, p.id === GLIDE ? Math.max(0, v) : v, ctx));
  }
  return out;
}
function sendPatch(p, v, d, ctx) {
  if (p.id === '08.3') ctx.loaded?.delete('cabinet'); // the unit loads another one: read when its page opens
  if (/^00\.(9|10|11)$/.test(p.id) && shown.type === Number(p.id.slice(3)) - 9) ctx.loaded?.delete('wheels');
  hold(ctx, NOW.patch, d);
  if (p.cc) {
    const ch = channelFor(ctx, REGI);
    if (ch !== null) return changed(ctx, barMessage(p, v, ch));
    const at = NOW.patch + p.offset;
    return nowPackets(ctx, NOW.patch, d, at, at + 1) ?? readFirst(ctx);
  }
  if (p.id === GLIDE && v < 0) return nowPackets(ctx, NOW.patch, d, NOW.patch + p.offset, NOW.patch + p.offset + 1) ?? readFirst(ctx);
  if (p.id !== TYPE) return changed(ctx, live(p.id, v, ctx));
  const next = P.effectLimits(Uint8Array.from(d)); // a waveform or source the new effect does not have
  hold(ctx, NOW.patch, next);
  return changed(ctx, [live(p.id, v, ctx), ...['09.6', '09.7'].map((id) => live(id, next[P.offsetOf(id)], ctx))]);
}
const PATCH_PARAMS = P.PATCH_PARAMS.map((p) => (p.id === TYPE ? { ...p, after: (d) => { P.effectLimits(d); } } : p));

// ------------------------------------------------------------------ choosing a patch
const canChoose = (s) => !!s && s[RX] < 16 && !!s[PROG];
const loadsAll = (s) => !!s && upTo(8).every((i) => s[LOADS + i]);
async function settingsFirst(api) { if (!settingsNow(api.g)) api.g.setObjectData('settings', await settingsRead(api)); return settingsNow(api.g); }
/** Patch 0-63 user, 64-127 preset: program changes 1-100, the rest in the next bank. */
export const programOf = (n) => [n >= 100 ? 1 : 0, n % 100];
async function choose(api, n) {
  const ch = settingsNow(api.g)[RX], [bank, program] = programOf(n);
  L.touched(api.g);
  for (const m of [[0xb0 | ch, 0, bank], [0xb0 | ch, 0x20, 0], [0xc0 | ch, program]]) await api.g.client.send(Uint8Array.from(m));
  await sleep(api.g.demo ? 30 : 500);
}
const PRESETS = 1, number = (b, i) => 64 * Number(b) + i;
const SETUP = 'For this the unit must take program changes: on the Settings page, set the upper receive channel, Program change to On, and all of "What a patch brings" to On.';
async function playStored(api, i) {
  const d = M.patchOf(await readStored(api), i);
  if (!stateOf(api.g).now) await readNow(api);
  for (const m of patchDump(api.g.ctx, d)) await api.g.client.send(m);
  return d;
}
/** What is shown is what plays: the patch is chosen on the unit and read, or taken from its memory and sent. */
async function fetchPatch(api, b, i) {
  const s = await settingsFirst(api);
  if (canChoose(s) && loadsAll(s)) { await choose(api, number(b, i)); return M.nowPatch(await refresh(api)); }
  if (Number(b) === PRESETS) throw new Error(SETUP);
  return playStored(api, i);
}
async function playPatch(api, b, i) {
  const s = await settingsFirst(api);
  if (canChoose(s)) { await choose(api, number(b, i)); await refresh(api); return; }
  if (Number(b) === PRESETS) throw new Error(SETUP);
  api.g.setObjectData('patch', await playStored(api, i));
}

// ------------------------------------------------------------------ storing: started by store(), waited for by stored()
async function storePieces(api, pieces) {
  const now = await readStored(api, { age: 60000 });
  if (!M.isMemory(now)) throw new Error('This is not the memory of an XK-1c. Nothing was sent.');
  const next = await L.writePieces(api, KIND.ALL, now, pieces);
  stateOf(api.g).mem = next;
  api.g.emit?.('names', 'patch');
  return true;
}
const storing = (pieces, then) => {
  const run = async (api, b, i, d) => { await storePieces(api, pieces(b, i, d)); await then?.(api, b, i); return true; };
  return {
    store: (b, i, ctx, d) => {
      const st = stateOf(ctx);
      st.job = st.api ? run(st.api, b, i, d) : null;
      st.job?.catch((err) => st.api.toast?.(err.message, 'warn', 9000));
      return null;
    },
    stored: async (api, b, i, d) => { const st = stateOf(api.g), job = st.job ?? run(api, b, i, d); st.job = null; return job; },
  };
};
const HANDS_OFF = 'Do not touch the unit meanwhile.';
const scan = (namesIn) => ({
  scanBank: async (api, b, onName) => { await readStored(api); (namesIn(stateOf(api.g), Number(b)) || []).forEach((n, i) => onName(i, n)); },
  scanNote: () => `The unit sends its whole memory: about ${READ_SECONDS} seconds. ${HANDS_OFF}`,
});
const question = (what, held) => `Store this as ${what}${held ? `, in place of "${held}"` : ''}? The unit is read first: about ${READ_SECONDS} seconds. ${HANDS_OFF}`;

// ------------------------------------------------------------------ what the unit sends when its panel is used
/** A controller from the panel -> [id, value], or null. */
function fromPanel(raw, ctx) {
  if ((raw[0] & 0xf0) !== 0xb0) return null;
  const ch = raw[0] & 15, [, cc, v] = raw, s = settingsNow(ctx), level = v === 127 ? 8 : v >> 4;
  if (s && s[TX] < 16 && s[TX] !== ch) return null;
  if (cc >= 12 && cc <= 20) return [`00.${cc}`, level];
  if (cc >= 21 && cc <= 29) return [`01.${cc - 18}`, level];
  if (PEDAL_CC.includes(cc)) return [`02.${10 + PEDAL_CC.indexOf(cc)}`, level];
  const n = (stateOf(ctx).nrpn[ch] ??= {});
  if (cc === 99) n.index = v; else if (cc === 98) n.group = v; else if (cc === 6) n.high = v;
  if (cc !== 6 && cc !== 38) return null;
  const id = P.NRPN.get(`${n.group}:${n.index}`);
  if (!id) return null;
  if (id === P.TUNE) return cc === 38 ? [id, (n.high << 7) | v] : null;
  return cc === 6 ? [id, P.LIVE.get(id)[2] === 0 ? v - 64 : id === GLIDE && v > 63 ? v - 128 : v] : null;
}
function takeChange(params, keep) {
  const map = new Map(params.map((p) => [p.id, p]));
  return (raw, d, ctx) => {
    const x = fromPanel(raw, ctx), p = x && map.get(x[0]);
    if (!p) return null;
    const next = Uint8Array.from(d);
    if (p.size === 2) { next[p.offset] = x[1] >> 8; next[p.offset + 1] = x[1] & 255; } else next[p.offset] = x[1] & 255;
    if (p.id === TYPE) P.effectLimits(next);
    keep?.(ctx, next);
    return next;
  };
}
/** A dump started on the unit, packet by packet: the piece get(kind, bytes) finds in it. */
function takeDump(raw, d, ctx, page, get) {
  if (!X.isPacket(raw)) return null;
  const p = X.parse(raw), st = stateOf(ctx), all = X.count(p.kind);
  if (!p.data || !all || st.reader) return null;
  const key = `${page}${p.kind}`, got = (st.parts[key] ??= []);
  got[p.n] = p.data;
  if (p.n !== all - 1 || upTo(all).some((n) => !got[n])) return null;
  delete st.parts[key];
  return get(p.kind, M.join(...got).slice(0, X.kinds[p.kind].size), d, st);
}
const patchChange = takeChange(P.PATCH_PARAMS, (ctx, d) => hold(ctx, NOW.patch, d)), settingsChange = takeChange(P.SETTINGS_PARAMS), cabinetChange = takeChange(P.CABINET_PARAMS, (ctx, d) => hold(ctx, NOW.cabinet, d));
const patchFrom = (kind, m, _d, st) => { if (kind !== KIND.NOW) return null; st.now = Uint8Array.from(m); st.stale = false; return M.nowPatch(m); };
const cabinetFrom = (kind, m) => (kind === KIND.NOW ? M.nowCabinet(m) : null);
const settingsFrom = (kind, m, d) => { const at = kind === KIND.GLOBAL ? 0 : kind === KIND.SYSTEM ? M.GLOBAL : -1; if (at < 0) return null; const next = Uint8Array.from(d); next.set(m, at); return next; };
function receivePatch(raw, d, ctx) {
  const st = stateOf(ctx), s = settingsNow(ctx);
  if ((raw[0] & 0xf0) === 0xc0 && !(s && s[TX] < 16 && s[TX] !== (raw[0] & 15)) && !st.reader) { st.stale = true; st.now = null; L.touched(ctx); st.api?.g?.emit?.('badge', 'patch'); return null; }
  return raw[0] === 0xf0 ? takeDump(raw, d, ctx, 'patch', patchFrom) : patchChange(raw, d, ctx);
}
const reread = (g) => { const { api } = stateOf(g); if (api) { g.setBusy?.(1, 'Reading the XK-1c'); refresh(api).catch((err) => g.error?.(err, 'Read')).finally(() => g.setBusy?.(0)); } };

// ------------------------------------------------------------------ files
/** The sound dump (07) around a piece: what was read last, else plain values of our own. */
const wholeNow = (ctx, at, d) => { const m = Uint8Array.from((ctx && stateOf(ctx).now) ?? T.initNow()); m.set(d, at); return m; };
const patchSyx = (ctx, d) => { const m = wholeNow(ctx, NOW.patch, d); return [0, 1, 2, 3, APPLY].map((n) => X.packet(dev(ctx), KIND.NOW, n, m.subarray(n * 64, (n + 1) * 64))); };
const patchIn = (msgs) => {
  const m = new Uint8Array(256), got = new Set();
  for (const b of msgs) if (X.isPacket(b)) { const p = X.parse(b); if (p.kind === KIND.NOW && p.n < 4 && p.data) { m.set(p.data, 64 * p.n); got.add(p.n); } }
  return got.size === 4 ? M.nowPatch(m) : null;
};
const nowSyx = (at) => (d, ctx) => X.dump(dev(ctx), KIND.NOW, wholeNow(ctx, at, d));
const nowIn = (get) => (msgs) => { const m = X.dumpsOf(msgs)[KIND.NOW]; return m ? get(m) : null; };

// ------------------------------------------------------------------ the pages
const NAME_RULE = (n) => `Up to ${n} letters, digits and signs`;
const nameField = (at, length, help, send) => ({ length, get: (d) => String.fromCharCode(...d.subarray(at, at + length)).trimEnd(), set: (d, t) => M.putText(d, at, t, length), help, ...(send ? { send } : {}) });
const groups = (params) => P.groupsOf(params).map((group) => ({ group }));

const patch = {
  key: 'patch', page: 'Patch', icon: '♫', label: 'Patch', size: M.PATCH, init: () => T.initPatch(), params: PATCH_PARAMS, sections: P.PATCH_SECTIONS, layout: groups(P.PATCH_PARAMS).map((x) => (['Upper', 'Lower'].includes(x.group) ? { ...x, wide: true } : x)), cols: 2,
  autoLoad: true, name: M.patchName, category: () => 'organ',
  nameField: nameField(M.NAME_AT, M.NAME, NAME_RULE(M.NAME), (d, ctx) => nowPackets(ctx, NOW.patch, d, NOW.patch + M.NAME_AT, NOW.patch + M.PATCH) ?? readFirst(ctx)),
  note: 'What plays now: changes are heard at once. Store keeps it.',
  warning: (ctx) => (stateOf(ctx).now ? null : 'Read the unit first (Get from device): until then a new name and a glide down stay here.'),
  groupInfo: { 'Key ranges': { note: 'For the keyboard and MIDI.' }, Depths: { note: 'Vibrato and chorus, for each mode.' } },
  fetch: async (api) => { await settingsFirst(api); return M.nowPatch(await readNow(api)); }, sendParam: sendPatch, receive: receivePatch,
  badge: (g) => (stateOf(g).stale ? { text: 'Read again', kind: 'warn', title: 'Another patch was selected on the unit. Click to read it.', onclick: () => reread(g) } : null),
  sendAll: { label: 'Send patch', title: 'Send the whole patch into what plays now (not stored)', memory: false, build: (d, ctx) => patchDump(ctx, d) },
  toSyx: (d, ctx) => patchSyx(ctx, d), fromSyx: patchIn,
  actions: [{ label: 'Init', title: 'A plain organ to start from', run: (api) => { const d = T.initPatch(); api.setData(d); api.send(patchDump(api.ctx, d)); } }],
  slots: {
    label: 'Patches', banks: [[0, 'User'], [PRESETS, 'Preset']], count: M.PATCHES, slotLabel: (b, i) => `${Number(b) === PRESETS ? 'P' : 'U'}${M.patchLabel(i)}`, name: M.patchName, writable: (b) => Number(b) !== PRESETS,
    names: (b, ctx) => (Number(b) === PRESETS ? null : patchNames(stateOf(ctx))), namesOnOpen: false, ...scan((st, b) => (b === PRESETS ? null : patchNames(st))),
    fetch: fetchPatch, play: playPatch,
    storeQuestion: (_b, i, ctx) => question(`patch U${M.patchLabel(i)}`, patchNames(stateOf(ctx))?.[i]),
    ...storing((_b, i, d) => [{ at: AT.patch(i), bytes: d }]),
    note: 'Named by the bank and number buttons. The unit does not send the names of its presets: Play or Edit shows one.',
  },
  generator: { exclude: ['External zone 1', 'External zone 2', 'External zone 3', 'Key ranges', 'Split and manual bass', 'Octaves'] },
  toCommon: T.patchToCommon, fromCommon: T.patchFromCommon,
};

/** Loads a stored cabinet or wheel set into what plays now, then reads it. */
const loadBy = (id, get, { take, first = () => 0 } = {}) => async (api, b, i) => {
  take?.(b);
  L.touched(api.g);
  await api.g.client.send(live(id(b), first(b) + i, api.g.ctx));
  await sleep(api.g.demo ? 30 : 400);
  return get(await refresh(api));
};
const loadCabinet = loadBy(() => '08.3', M.nowCabinet, { first: (b) => 8 * Number(b) }), loadWheels = loadBy((b) => `00.${9 + Number(b)}`, (m) => M.nowWheels(m, shown.type), { take: (b) => { shown.type = Number(b); } });
const cabinet = {
  key: 'cabinet', page: 'Cabinet', icon: '◎', label: 'Leslie cabinet', size: M.CABINET, init: () => T.initCabinet(), params: P.CABINET_PARAMS.map((p) => (P.LIVE.has(p.id) ? p : { ...p, help: `${p.help ? `${p.help}. ` : ''}Heard after Store` })), layout: groups(P.CABINET_PARAMS), cols: 2,
  autoLoad: true, name: M.cabinetName, category: () => 'none', nameField: nameField(0, M.SHORT, `${NAME_RULE(M.SHORT)}. Sent with Store.`),
  note: 'The cabinet of the patch that plays. Store keeps it, for every patch that uses it.',
  groupInfo: Object.fromEntries(['Tube amplifier', 'Coloration filters', 'Coloration equalizer'].map((k) => [k, { note: 'Heard after Store in U1-U8. Not on the display of the unit.' }])),
  fetch: fetchNow(M.nowCabinet), sendParam: (p, v, d, ctx) => { hold(ctx, NOW.cabinet, d); return P.LIVE.has(p.id) ? changed(ctx, live(p.id, v, ctx)) : null; },
  receive: (raw, d, ctx) => (raw[0] === 0xf0 ? takeDump(raw, d, ctx, 'cabinet', cabinetFrom) : cabinetChange(raw, d, ctx)),
  toSyx: nowSyx(NOW.cabinet), fromSyx: nowIn(M.nowCabinet),
  slots: {
    label: 'Cabinets', banks: [[0, 'User'], [PRESETS, 'Preset']], count: M.CABINETS, slotLabel: (b, i) => `${Number(b) === PRESETS ? 'P' : 'U'}${i + 1}`, name: M.cabinetName, namesOnOpen: false, writable: (b) => Number(b) !== PRESETS,
    names: (b, ctx) => (Number(b) === PRESETS ? null : cabinetNames(stateOf(ctx))), ...scan((st, b) => (b === PRESETS ? null : cabinetNames(st))),
    fetch: loadCabinet, play: loadCabinet,
    storeQuestion: (_b, i, ctx) => question(`cabinet U${i + 1}`, cabinetNames(stateOf(ctx))?.[i]),
    ...storing((_b, i, d) => [{ at: AT.cabinet(i), bytes: d }], (api, _b, i) => loadCabinet(api, 0, i)),
    note: 'Edit, Play and Store select the cabinet for the patch that plays.',
  },
  ...T.native('cabinet', M.cabinetName, M.CABINET, () => T.initCabinet()),
};
const typeName = (t) => P.ORGANS[t] ?? '?';
const wheelsAt = (d) => NOW.wheels(d[0]);
const wheels = {
  key: 'wheels', page: 'Tone wheels', icon: '⚙', label: 'Custom tone wheels', size: M.WHEELSET + 1, init: () => T.initWheels(), params: P.WHEEL_PARAMS, sections: P.WHEEL_SECTIONS, layout: P.groupsOf(P.WHEEL_PARAMS).map((group) => ({ group, wide: true })), cols: 1,
  autoLoad: true, name: M.wheelsName, category: () => 'none',
  nameField: nameField(1, M.SHORT, `${NAME_RULE(M.SHORT)}. Sent with Store.`), notLive: true,
  note: 'The 96 wheels of the set the patch uses, for one organ type. Changes are heard after Store: the unit plays only stored sets.',
  target: { label: 'For type', options: () => P.WHEEL_TYPES, title: 'Each type has its own set in use', value: () => shown.type, set: (v) => { shown.type = Number(v); } },
  fetch: fetchNow((m) => M.nowWheels(m, shown.type)),
  toSyx: (d, ctx) => X.dump(dev(ctx), KIND.NOW, wholeNow(ctx, wheelsAt(d), d.subarray(1))), fromSyx: nowIn((m) => M.nowWheels(m, shown.type)),
  slots: {
    label: 'Sets', banks: P.WHEEL_TYPES, count: M.SETS, slotLabel: (_b, i) => String(i + 1), name: M.wheelsName, namesOnOpen: false, names: (b, ctx) => wheelNames(stateOf(ctx), Number(b)), ...scan((st, b) => wheelNames(st, b)),
    fetch: loadWheels, play: loadWheels,
    storeQuestion: (b, i, ctx) => question(`${typeName(b)} set ${i + 1}`, wheelNames(stateOf(ctx), Number(b))?.[i]),
    ...storing((b, i, d) => [{ at: AT.wheels(Number(b), i), bytes: d.slice(1) }], loadWheels),
    note: 'Edit, Play and Store select the set for the patch that plays.',
  },
  ...T.native('wheels', M.wheelsName, M.WHEELSET + 1, () => T.initWheels()),
};
const pipes = {
  key: 'pipes', page: 'Pipes', icon: '♪', label: 'Pipes', size: M.PIPE, init: T.initPipes, params: P.PIPE_PARAMS, sections: P.PIPE_SECTIONS, layout: P.groupsOf(P.PIPE_PARAMS).map((group) => ({ group, wide: true })), cols: 1,
  autoLoad: true, name: () => '', category: () => 'none', mainlib: false,
  note: 'The twenty stops of the organ type Pipe, for every patch. A change stays in the unit and is heard after it was switched off and on. Direction (from the seventh stop on) and Imaging can only be read: the unit does not take them.',
  fetch: fetchNow(M.nowPipes), sendParam: (p, _v, d, ctx) => nowPackets(ctx, NOW.pipes, d, NOW.pipes + p.offset, NOW.pipes + p.offset + 1) ?? readFirst(ctx),
  toSyx: nowSyx(NOW.pipes), fromSyx: nowIn(M.nowPipes),
};

function sendSetting(p, v, d, ctx) {
  if (P.LIVE.has(p.id)) return changed(ctx, live(p.id, v, ctx));
  if (!ctx.loaded?.has('settings')) return readFirst(ctx); // the others travel with their neighbours
  if (p.offset >= M.GLOBAL) return changed(ctx, X.dump(dev(ctx), KIND.SYSTEM, d.slice(M.GLOBAL)));
  const n = p.offset >> 6, last = X.count(KIND.GLOBAL) - 1; // the last packet makes the unit take the new settings
  return changed(ctx, [...new Set([n, last])].map((k) => X.packet(dev(ctx), KIND.GLOBAL, k, d.subarray(k * 64, Math.min((k + 1) * 64, M.GLOBAL)))));
}
const settingsSyx = (d, id) => [...X.dump(id, KIND.GLOBAL, d.slice(0, M.GLOBAL)), ...X.dump(id, KIND.SYSTEM, d.slice(M.GLOBAL))];
const settingsIn = (msgs) => { const p = X.dumpsOf(msgs); return p[KIND.GLOBAL] && p[KIND.SYSTEM] ? M.join(p[KIND.GLOBAL], p[KIND.SYSTEM]) : null; };
const settings = {
  key: 'settings', page: 'Settings', icon: '☰', label: 'Settings', size: M.GLOBAL + M.SYSTEM, init: T.initSettings, params: P.SETTINGS_PARAMS, sections: P.SETTINGS_SECTIONS, layout: groups(P.SETTINGS_PARAMS), cols: 3,
  autoLoad: true, mainlib: false, name: () => '', category: () => 'none',
  note: 'For the whole unit. Changes count at once.',
  groupInfo: { 'Set on the unit': { note: 'Menu MIDI. The unit takes these from its panel only.' }, 'What a patch brings': { note: 'Off: this part stays as it is when a patch is selected.' } },
  fetch: (api) => settingsRead(api), sendParam: sendSetting,
  receive: (raw, d, ctx) => (raw[0] === 0xf0 ? takeDump(raw, d, ctx, 'settings', settingsFrom) : settingsChange(raw, d, ctx)),
  toSyx: (d, ctx) => settingsSyx(d, dev(ctx)), fromSyx: settingsIn,
};

const text = (key, label, group, get) => ({ key, label, group, readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, get(d) || '-']] }) });
/** What is stored: patches, wheel sets, cabinets. Behind them lies a copy of what plays, which the unit keeps itself. */
const STORED = AT.cabinet(M.CABINETS);
const LAST_LINE = 'The last packet is left out: the XK-1c would write leftover data over its settings.';
async function replaceAll(api, mem, title, words) {
  if (!M.isMemory(mem)) { api.toast('No memory here yet: read one, or take one from the Branch Library.', 'warn', 5000); return; }
  if (!(await api.confirm(title, `${words} The unit is read first, then written: up to a minute. ${HANDS_OFF}`, title))) return;
  const st = stateOf(api.g), from = Uint8Array.from(mem.subarray(0x20, STORED)), before = await readStored(api, { fresh: true });
  await storePieces(api, [{ at: 0x20, bytes: from }]);
  st.before = before;
  api.toast('Stored.', 'good', 3000);
  await refresh(api);
}
const memory = {
  key: 'memory', page: 'Memory', icon: '▦', label: 'Whole memory', size: M.ALL_PACKETS * 64, init: T.initMemory, autoLoad: false, fetchOnOpen: false, notLive: true, cols: 3, name: M.setupName, category: () => 'none',
  params: [text('name', 'Name', 'Memory', M.setupName), ...upTo(M.PATCHES).map((i) => text(`p${i}`, `U${M.patchLabel(i)}`, 'Patches', (d) => M.patchName(M.patchOf(d, i)))), ...upTo(M.CABINETS).map((i) => text(`c${i}`, `U${i + 1}`, 'Cabinets', (d) => M.cabinetName(M.cabinetOf(d, i)))),
    ...upTo(M.TYPES * M.SETS).map((i) => text(`w${i}`, `${typeName(Math.floor(i / M.SETS))} ${(i % M.SETS) + 1}`, 'Tone wheel sets', (d) => M.wheelsName(M.wheelsOf(d, Math.floor(i / M.SETS), i % M.SETS))))],
  layout: [{ group: 'Memory' }, { group: 'Patches', wide: true }, { group: 'Cabinets' }, { group: 'Tone wheel sets' }],
  note: 'All user patches, cabinets and wheel sets. Reading takes about 15 seconds and brings all names. Save it in the Branch Library before big changes.',
  fetch: (api) => readStored(api).then((m) => Uint8Array.from(m)),
  actions: [
    { label: 'Replace everything', title: 'Send this whole memory to the unit', run: (api) => replaceAll(api, api.g.loadedKeys.has('memory') ? api.data : null, 'Replace everything', 'This replaces all user patches, cabinets and tone wheel sets on the XK-1c.') },
    { label: 'Put back', title: 'The memory the unit had before Replace everything', available: (g) => !!stateOf(g).before, run: (api) => replaceAll(api, stateOf(api.g).before, 'Put back', 'This puts back the memory the XK-1c had before the last Replace everything.') },
  ],
  toSyx: (d, ctx) => X.dump(dev(ctx), KIND.ALL, d).slice(0, M.UNSAFE), fromSyx: (msgs) => memoryIn(msgs),
  ...T.native('memory', M.setupName, M.ALL_PACKETS * 64, T.initMemory),
};

// ------------------------------------------------------------------ files and library
/** The whole memory in a list of messages, also without its last packet (as this editor saves it). */
function memoryIn(msgs) {
  const all = X.dumpsOf(msgs)[KIND.ALL];
  if (all) return all;
  const got = new Map();
  for (const b of msgs) if (X.isPacket(b)) { const p = X.parse(b); if (p.kind === KIND.ALL && p.data) got.set(p.n, p.data); }
  if (upTo(M.UNSAFE).some((n) => !got.has(n))) return null;
  return M.join(...upTo(M.UNSAFE).map((n) => got.get(n)), got.get(M.UNSAFE) ?? new Uint8Array(64));
}
const isLast = (m) => { if (!X.isPacket(m) || m[6] !== KIND.ALL) return false; return ((m[7] << 7) | m[8]) >= M.UNSAFE; };
function libraryItems(msgs) {
  const own = msgs.filter(X.isPacket), p = X.dumpsOf(own), of = (...k) => own.filter((m) => k.includes(m[6])), ctx = { deviceId: 16 }, items = [];
  const m = memoryIn(own);
  if (m) {
    const all = of(KIND.ALL).filter((x) => !isLast(x)), last = own.filter(isLast);
    if (last.length) items.push({ key: 'last', label: LAST_LINE, name: '', object: null, msgs: last });
    items.push({ key: 'memory', label: 'Whole memory', name: M.setupName(m), object: 'memory', data: m, msgs: all });
    for (let i = 0; i < M.PATCHES; i++) { const d = M.patchOf(m, i); items.push({ key: `p${i}`, label: `U${M.patchLabel(i)}`, name: M.patchName(d), object: 'patch', data: d, msgs: patchSyx(ctx, d) }); }
    for (let i = 0; i < M.CABINETS; i++) { const d = M.cabinetOf(m, i); items.push({ key: `c${i}`, label: `Cabinet U${i + 1}`, name: M.cabinetName(d), object: 'cabinet', data: d, msgs: all }); }
    for (let t = 0; t < M.TYPES; t++) for (let s = 0; s < M.SETS; s++) { const d = M.wheelsOf(m, t, s); items.push({ key: `w${t}.${s}`, label: `${typeName(t)} set ${s + 1}`, name: M.wheelsName(d), object: 'wheels', data: d, msgs: all }); }
  }
  const now = p[KIND.NOW], one = now ? M.nowPatch(now) : patchIn(own);
  if (one) items.push({ key: 'now', label: 'Patch that plays', name: M.patchName(one), object: 'patch', data: one, msgs: of(KIND.NOW) });
  if (now) items.push({ key: 'nowc', label: 'Cabinet that plays', name: M.cabinetName(M.nowCabinet(now)), object: 'cabinet', data: M.nowCabinet(now), msgs: of(KIND.NOW) }, { key: 'nowp', label: 'Pipes', name: '', object: 'pipes', data: M.nowPipes(now), msgs: of(KIND.NOW) });
  const s = settingsIn(own);
  if (s) items.push({ key: 'settings', label: 'Settings', name: '', object: 'settings', data: s, msgs: of(KIND.GLOBAL, KIND.SYSTEM) });
  return items;
}
/** What must never go out: the last packet of the whole memory, answers other than "taken", other operations, resets. */
const refusal = (raw) => {
  if (raw[0] !== 0xf0) return null;
  if (isLast(raw)) return 'last packet of the whole memory (the XK-1c would write leftover data over its settings)';
  if (raw[1] === 0x7e || raw[1] === 0x7f) return raw[3] === 0x09 ? 'message that resets the unit' : null;
  if (raw[1] === 0x41 || raw[1] === 0x42 || raw[1] === 0x43) return 'message of another maker (one of these resets the unit)';
  if (!X.isOwn(raw)) return 'message that is not for the XK-1c';
  if (X.isPacket(raw)) { const p = X.parse(raw); return X.kinds[p.kind] && p.data && p.n < X.count(p.kind) ? null : 'damaged or unknown packet'; }
  if (X.isAck(raw)) return raw[7] === 0 ? null : 'answer that the XK-1c takes wrongly';
  return X.isSet(raw) || raw[5] === 2 || (X.isAsk(raw) && X.kinds[raw[6]]) ? null : 'message the XK-1c must not be sent';
};
const skipOnSend = (raw) => refusal(raw) ?? (X.isAck(raw) ? 'answer to a packet' : null);

const REQUESTS = [[KIND.ALL, 'Whole memory', READ_SECONDS], [KIND.NOW, 'Sound that plays', 2], [KIND.GLOBAL, 'Global settings', 1], [KIND.SYSTEM, 'System settings', 1]];
const def = {
  coverage: 'Edits everything in an XK-1c: patches with their external zones, Leslie cabinets, custom tone wheels, pipes and settings. Stores patches, cabinets and wheel sets into their places. Checked with its own OS 1.012 in an emulator, not on hardware.',
  simulate: () => simulate(),
  sysex: { manufacturer: [0x55], deviceIdDefault: 16 },
  minGap: 2,
  gapAfter: (b) => (X.isPacket(b) ? 50 : b[0] === 0xf0 ? 5 : 0),
  answer: L.answer,
  unitSetup: [
    { name: 'Device ID', value: '17 (one more than the number here)', required: true, where: 'MENU, MIDI, page MAST', need: 'everything but notes and controllers.' },
    { name: 'RECV.DUMP', value: 'ON', required: true, where: 'MENU, MIDI, page MAST', need: 'storing, tone wheels, pipes, and sending a whole patch.' },
    { name: 'RX channel UPPER', value: '1-16, not OFF', where: 'MENU, MIDI, or the Settings page here', need: 'Play, Edit and the drawbars.' },
    { name: 'NRPN, PROG and REGI', value: 'ON', where: 'MENU, MIDI, page MAST, or the Settings page here', need: 'seeing panel changes here, Play and the drawbars.' },
  ],
  describe: X.describe, recognise: X.isPacket, isOwn: X.isOwn, isRequest: (raw) => X.isAsk(raw) || X.isAck(raw),
  requests: REQUESTS.map(([kind, label]) => ({ label, bytes: (ctx) => X.ask(ctx.deviceId, kind), needs: 'reply' })),
  fullDump: REQUESTS.map(([kind, label, seconds]) => ({ request: label, accept: (m) => X.isPacket(m) && m[6] === kind, expect: (got) => got.some((m) => m[6] === kind && ((m[7] << 7) | m[8]) === X.count(kind) - 1), timeout: 5000, quiet: 2000, seconds })),
  panelDump: { text: 'MENU, MIDI, page ALL DUMP', quiet: 3000 },
  libraryItems, skipOnSend, neverSend: refusal,
  sendQuestion: (msgs) => (msgs.some((m) => X.isPacket(m) && m[6] === KIND.ALL) ? { title: 'Replace everything', ok: 'Replace everything', text: `This replaces all user patches, cabinets and tone wheel sets on the XK-1c. ${LAST_LINE} ${HANDS_OFF}` } : null),
  objects: [patch, cabinet, wheels, pipes, settings, memory],
  midiNotes: [
    'Notes play the upper, lower and pedal parts, each on its own channel. MIDI IN on page MAST sets how the unit takes them.',
    'Program changes 1-64 select the user patches, 65-100 the presets P1-1 to P5-4. After controller 0 with 1, program changes 1-28 select P5-5 to P8-8.',
    'Drawbars: controllers 12-20 upper, 21-29 lower, 33 and 35 pedal, in steps of 16, on the upper channel.',
  ],
};
def._test = { stateOf, refresh, isLast, STORED, LAST_LINE, patch, cabinet, wheels, pipes, settings, memory };
export default def;
