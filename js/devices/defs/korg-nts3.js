// Korg NTS-3 kaoss pad kit: four effects played from a touch pad, 200 programs, and 50 slots for own effects.
// Made from Korg's MIDI implementation 1.00 and owner's manual; its system program was not at hand (docs/devices/korg-nts3.md).
//   The places on the pad and the switches go as control changes. A new effect goes as its own control change, and the program is read again after it: the unit
//   gives the effect its settings, which no document lists. The settings, the routing and the name go in the whole program.
import * as D from './korg-nts3-data.js';
import { pack, unpack } from './korg-ms2000.js';
import { korgRefusal } from './korg-refusal.js';
import { readParam, formatParam } from '../../core/model/memmap.js';
import { PLATFORMS, makeUnit2, readUnit2 } from './korg-logue-units2.js';
import { crc32, unitsEntry } from './korg-logue-units.js';
import { unitDump } from './korg-logue-dump.js';
import { LOAD, logueUnits2, simulatedUnits2 } from './korg-logue-load2.js';
import { keepBefore } from './korg-logue-keep.js';
import { nts3Sim } from './korg-nts3-sim.js';
import { padPage, routingPicture } from './korg-nts3-pad.js';
import { toCommon, fromCommon } from './korg-nts3-translate.js';

const { NAME, PRODUCT, PROGRAMS } = D, P = PLATFORMS.nts3, READ = ['sysex', 'reply'], ch = (ctx) => (ctx?.channel ?? 0) & 15;
const FN = { editReq: 0x10, programReq: 0x1c, globalReq: 0x0e, edit: 0x40, program: 0x4c, global: 0x51, changed: 0x7e };
export const message = (channel, fn, ...x) => Uint8Array.from([0xf0, 0x42, 0x30 | channel, 0, 1, PRODUCT, fn, ...x, 0xf7]);
const isOwn = (b) => b?.[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x30 && b[3] === 0 && b[4] === 1 && b[5] === PRODUCT && b[b.length - 1] === 0xf7;
const dataOf = (raw, fn, at, good) => { if (!isOwn(raw) || raw[6] !== fn) return null; const d = Uint8Array.from(unpack(Uint8Array.from(raw).subarray(at, -1))); return good(d) ? d : null; };
const editOf = (raw) => dataOf(raw, FN.edit, 7, D.isProgram), globalOf = (raw) => dataOf(raw, FN.global, 7, D.isGlobal), storedOf = (raw) => { const d = dataOf(raw, FN.program, 9, D.isProgram), n = raw[7] + 128 * raw[8]; return d && n < PROGRAMS ? { n, d } : null; }, programOf = (raw) => editOf(raw) ?? storedOf(raw)?.d ?? null;
const M = {
  edit: (c, d) => message(c, FN.edit, ...pack(d)), program: (c, n, d) => message(c, FN.program, n & 127, n >> 7, ...pack(d)), global: (c, d) => message(c, FN.global, ...pack(d)),
  editReq: (c) => message(c, FN.editReq), programReq: (c, n) => message(c, FN.programReq, n & 127, n >> 7), globalReq: (c) => message(c, FN.globalReq),
};
const label = (n) => String(n + 1).padStart(3, '0'), pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); }), same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

let before = Promise.resolve(); const inTurn = (run) => { const mine = before.then(run); before = mine.catch(() => {}); return mine; };
const KINDS = { fx: { module: 7, slots: D.USER_SLOTS, label: 'effects' } }, UNITS = { ...logueUnits2({ name: NAME, product: PRODUCT, P, message, slotOf: D.slotOf, inTurn, kinds: KINDS, slotLabel: (_m, s) => `Effect ${s + 1}` }), what: 'effects', title: 'User effects' };
async function read(api, bytes, take) {
  let failed; for (let i = 0; i < 3; i++) { let d = null; try { await api.g.client.request(bytes, { timeout: 2500, match: (_m, raw) => !!(d = take(Uint8Array.from(raw))) }); return d; } catch (err) { failed = err; } } throw failed;
}
const readEdit = (api) => read(api, M.editReq(ch(api.ctx)), editOf), readProgram = (api, n) => read(api, M.programReq(ch(api.ctx), n), (raw) => { const x = storedOf(raw); return x?.n === n ? x.d : null; });
const firstOf = (take) => (msgs) => { for (const r of msgs) { const d = take(r); if (d) return d; } return null; };
async function names(api) {
  let found; try { found = await UNITS.readNames(api.g, ch(api.ctx)); } catch (err) { api.g.error?.(err, 'Read user effects'); return; } if (!found) return;
  api.refresh?.(); const n = Object.keys(found.fx).length; api.toast?.(n ? `${n} user effect${n > 1 ? 's' : ''} found. The lists show the names.` : 'No user effects are loaded.', n ? 'good' : 'info');
}

// ---------------------------------------------------------------- program
const cc = (ctx, l) => l.map((x) => Uint8Array.from([0xb0 | ch(ctx), ...x])), whole = (d, ctx) => Object.assign([M.edit(ch(ctx), d)], { sendKey: 'program:whole' }), follow = D.decoder();
/** The effect asked for with a controller, until the program that comes back says that it is there. pick.whole: how this unit counts (selection() in the data). */
const pick = { whole: false, want: null, api: null, at: 0, timer: null };
const choose = (k, v, ctx) => { const x = D.numberOf(v, ctx); return x ? [...cc(ctx, [[80 + k, D.selection(x, pick.whole)]]), M.editReq(ch(ctx))] : null; };
function arrived(d, ctx) {
  const w = pick.want; if (!w) return; pick.want = null; if (D.typeOf(d, w.k) === w.v || !pick.api) return;
  if (w.again) { pick.whole = !pick.whole; pick.api.toast?.(`The ${NAME} chose another effect. Read the user effects again, then choose the type again.`, 'warn', 6000); return; }
  pick.whole = !pick.whole; const out = choose(w.k, w.v, ctx); if (out) { pick.want = { ...w, again: true }; pick.api.send(out); }
}
/** Something was changed on the unit itself: its program is read once it is quiet. Not while the editor sends. */
function later(ctx) { if (!pick.api || Date.now() - pick.at < 1500) return; clearTimeout(pick.timer); pick.timer = setTimeout(() => { if (!pick.api?.g?.destroyed) pick.api.send([M.editReq(ch(ctx))]); }, 400); pick.timer?.unref?.(); }
const select = (n, ctx) => [[0xb0 | ch(ctx), 0, 0], [0xb0 | ch(ctx), 32, Math.floor(n / 100)], [0xc0 | ch(ctx), n % 100]].map((x) => Uint8Array.from(x)), inBank = (b, i) => 100 * b + i;
const part = (k) => ({ key: `fx${k + 1}`, label: `FX ${k + 1}`, test: (p) => p.section === `fx${k + 1}` });
const program = {
  key: 'program', page: 'Program', label: 'Program', icon: '◆', size: D.SIZE, cols: 3, autoLoad: true, needs: READ, params: D.PROGRAM, init: () => D.initProgram(),
  sections: [{ key: 'program', label: 'Routing' }, ...D.upTo(D.FX).map((k) => ({ key: `fx${k + 1}`, label: `FX ${k + 1}`, rows: { match: /^Setting \d$/, title: 'Settings', head: 'No.', note: 'Moved by says what moves a setting from Min to Max: the pad, or FX DEPTH. With None it stays at Value.' } }))],
  note: 'Changes play live. The settings of the effects, the routing and the name go as a whole program; a new type is read back with the settings the unit gives it.',
  groupInfo: { Program: { wide: true, draw: ({ data }) => routingPicture(data) }, Pad: { note: 'Where the effect stands: touch the pad, or move it here.' } },
  generator: { parts: [{ key: 'routing', label: 'Routing', keys: ['routing'] }, ...D.upTo(D.FX).map(part)], first: D.upTo(D.FX).map((k) => `f${k + 1}type`), exclude: (p) => /hold$/.test(p.key), send: 'all' },
  name: D.nameAt, setName: D.setName, nameField: { ...D.nameField, send: (d, ctx) => whole(d, ctx) },
  fetch: (api) => { pick.api = api; return inTurn(() => readEdit(api)); },
  sendParam: (p, v, d, ctx) => {
    pick.at = Date.now(); if (p.fx !== undefined) { const out = choose(p.fx, v, ctx); if (out) { pick.want = { k: p.fx, v }; return out; } return whole(d, ctx); }
    const l = D.messagesFor(p, v); return l ? cc(ctx, l) : whole(d, ctx);
  },
  receive: (raw, d, ctx) => {
    const x = editOf(raw); if (x) { arrived(x, ctx); return x; } if (isOwn(raw) && raw[6] === FN.changed) { later(ctx); return null; }
    if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== ch(ctx)) return null;
    const hit = follow(raw[1], raw[2], d); if (!hit) return null; if (hit.p.fx !== undefined) { later(ctx); return null; } if (readParam(d, hit.p) === hit.v) return null; const y = Uint8Array.from(d); D.putValue(y, hit.p.key, hit.v); return y;
  },
  sendAll: { label: 'Send', needs: 'sysex', title: 'Send the whole program to the edit buffer; nothing is stored', build: whole, memory: false },
  toSyx: (d, ctx) => M.edit(ch(ctx), d), fromSyx: firstOf(programOf),
  actions: [
    { label: 'Init', needs: 'sysex', title: 'A plain program; nothing is stored', run: (api) => { const d = D.initProgram(); api.setData(d); api.send(whole(d, api.ctx)); } },
    { label: 'Read user effects', needs: READ, title: 'The lists then show your own effects, and the settings their names. It changes nothing.', run: names },
  ],
  slots: {
    label: 'Programs', banks: [[0, '001-100'], [1, '101-200']], count: 100, slotLabel: (b, i) => label(inBank(b, i)), name: D.nameAt, writable: () => true, needs: READ, recallNeeds: 'pc', storeNeeds: 'sysex',
    scanBank: (api, b, onName) => inTurn(async () => { for (let i = 0; i < 100; i++) onName(i, D.nameAt(await readProgram(api, inBank(b, i)))); }),
    recall: (b, i, ctx) => select(inBank(b, i), ctx),
    fetch: (api, b, i) => inTurn(async () => { const n = inBank(b, i); api.send(select(n, api.ctx)); const d = await readProgram(api, n); api.send([M.edit(ch(api.ctx), d)]); return d; }),
    store: (b, i, ctx, d) => [M.program(ch(ctx), inBank(b, i), d)],
    stored: (api, b, i, d) => inTurn(async () => { for (let k = 0; k < 4; k++) { if (same(await readProgram(api, inBank(b, i)), d)) return true; await pause(400); } return false; }),
  },
  category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon,
};

// ---------------------------------------------------------------- global settings
const globalObj = {
  key: 'global', page: 'Global', label: 'Global', icon: '⚙', size: D.GLOBAL_SIZE, cols: 3, autoLoad: true, mainlib: false, notLive: true, noName: true, generator: false, needs: READ, params: D.GLOBAL, init: D.initGlobal,
  note: 'Changes stay here until Send writes them into the unit. After a new MIDI Channel, select it on the Connect page too.',
  fetch: (api) => inTurn(() => read(api, M.globalReq(ch(api.ctx)), globalOf)),
  sendAll: { label: 'Send', needs: 'sysex', title: 'Write the global settings into the unit', build: (d, ctx) => [M.global(ch(ctx), d)], question: () => 'Write the global settings into the unit? They are stored at once.' },
  toSyx: (d, ctx) => M.global(ch(ctx), d), fromSyx: firstOf(globalOf), receive: (raw) => globalOf(raw),
};

// ---------------------------------------------------------------- the definition
const USB = /NTS-?3/i, CAN = ['sysex', 'cc', 'pc', 'notes', 'reply'], TOTALS = { 7: 'volume', 12: 'pad X', 13: 'pad Y', 14: 'FX DEPTH', 15: 'input mute', 102: 'pad touch', 103: 'freeze' };
const WORDS = { 0x0d: 'request the program number', 0x0e: 'request global settings', 0x10: 'request the program that plays', 0x17: 'version request', 0x18: 'room request', 0x19: 'request a slot', 0x1a: 'request a user effect', 0x47: 'version', 0x48: 'room for user effects', 0x49: 'slot', 0x4a: 'user effect', 0x51: 'global settings', 0x5c: 'program saved', 0x5d: 'program number', 0x7e: 'the program changed', 0x23: 'done', 0x24: 'busy', 0x26: 'not understood' };
function describe(b) {
  if ((b?.[0] & 0xf0) === 0xb0) {
    if (TOTALS[b[1]]) return `${NAME} ${TOTALS[b[1]]} = ${b[2]}`; const x = D.ofCC(b[1]); if (!x) return null; const v = x.p.fx !== undefined ? b[2] : x.low ? null : formatParam(x.p, x.p.options ? (b[2] > 63 ? 1 : 0) : b[2] << 3);
    return `${NAME} FX ${x.p.key[1]}: ${x.p.label}${x.low ? ' (low bits)' : ` = ${v}`}`;
  }
  if (!isOwn(b)) return null; const e = editOf(b), s = e ? null : storedOf(b); if (e) return `${NAME} program "${D.nameAt(e)}"`; if (s) return `${NAME} program ${label(s.n)} "${D.nameAt(s.d)}"`; if (b[6] === FN.programReq) return `${NAME} request program ${label(b[7] + 128 * b[8])}`;
  return `${NAME} ${[0x19, 0x1a, 0x49, 0x4a].includes(b[6]) ? `effect ${b[8] + 1}: ` : ''}${WORDS[b[6]] ?? `message ${b[6].toString(16).toUpperCase()}h`}`;
}
const REQUESTS = new Set([0x0d, 0x0e, 0x10, 0x17, 0x18, 0x19, 0x1a, 0x1c]), step = (entry, text, make, take) => ({ entry, label: text, group: entry, bytes: (ctx) => make(ch(ctx)), accept: (raw) => !!take(raw), expect: 1, retry: 2, timeout: 2500, seconds: 0.1 });
const DEMO = (param) => [['7.0', makeUnit2(P, 7, 'Demo Freezer', ['Size', 'Tone', 'Mix'].map((n) => param(n)))], ['7.1', makeUnit2(P, 7, 'Demo Bender', ['Bend', 'Speed'].map((n) => param(n)))], ['7.4', makeUnit2(P, 7, 'Demo Sparks', ['Rate', 'Density', 'Pitch', 'Mix'].map((n) => param(n)))]].map(([at, u]) => {
  const o = readUnit2(u, P).section.at + P.params + P.each * P.most; D.upTo(readUnit2(u, P).head.count).forEach((i) => u.set([i < 3 ? i + 1 : 0, i === 2 ? 0x81 : 0, 0, 0, 100, 0, 50, 0], o + 8 * i)); return [at, u];
});
const ctxOf = (units) => ({ settings: { logueUnits: { fx: Object.fromEntries([...units].map(([at, u]) => [at.split('.')[1], D.slotOf(u.slice(readUnit2(u, P).section.at, readUnit2(u, P).section.at + P.head))])) } } });
export const simulate = ({ channel = 0, whole: down = false } = {}) => nts3Sim({ channel, whole: down, ctxOf, units: (c) => simulatedUnits2({ P, message, kinds: KINDS, demo: DEMO }, c) });
const dump = unitDump({ U: UNITS, product: PRODUCT, crc: crc32 });
export default {
  unitName: NAME, deviceId: false, // the channel in a message (3g) is the MIDI channel
  unitSetup: [
    { name: 'MIDI Channel', value: 'the channel selected here', where: 'power on with EDIT held, then the knob', need: 'everything this editor sends and reads.', required: true },
    { name: 'MIDI RX/short messages', value: 'On', where: 'power on with EDIT held, then the knob', need: 'live changes and opening programs.' },
  ],
  coverage: 'Edits every program live: the routing, the four effects with their settings, ranges, curves and places on the pad. Reads, stores and dumps all 200 programs, edits the global settings, plays the pad. Shows your user effects by name, loads, saves and removes them. Made from Korg\'s MIDI implementation, not on hardware.',
  link: ({ output = '', input = '' } = {}) => ({ key: 'usb', label: `USB (${output || input})`, short: 'USB', can: CAN, note: 'The NTS-3 has a USB socket only. Everything works over it.' }),
  ports: { output: USB, input: USB }, minGap: 2, gapAfter: (b) => (isOwn(b) ? ([FN.edit, FN.program, FN.global].includes(b[6]) ? 80 : 0) : (b[0] & 0xf0) === 0xc0 || ((b[0] & 0xf0) === 0xb0 && b[1] >= 80 && b[1] < 84) ? 100 : 0),
  simulate,
  isOwn, recognise: isOwn, isRequest: (b) => isOwn(b) && REQUESTS.has(b[6]), describe, refusal: korgRefusal((raw) => (isOwn(raw) ? raw[6] : undefined), { 0x24: 'it is busy' }),
  identity: (b) => b?.[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 2 && b[5] === 0x42 && b[6] === PRODUCT && b[7] === 1, describeIdentity: (b) => (b[6] === PRODUCT ? `Korg ${NAME} (${b[12]}.${b[10]})` : null),
  rewriteOnSend: (x, ctx) => { if (!isOwn(x) || (x[2] & 15) === ch(ctx)) return null; const y = Uint8Array.from(x); y[2] = 0x30 | ch(ctx); return [y]; },
  // 4A loads code that the unit runs, 1B removes a unit: only from the page User effects, which asks first. 1D and 1E clear or swap many at once.
  skipOnSend: (b) => (b[0] !== 0xf0 || (b[1] === 0x7e && b[3] === 6) ? null : !isOwn(b) ? `not a message of the ${NAME}` : b[6] === LOAD ? 'user effects are loaded on the page User effects' : REQUESTS.has(b[6]) ? `requests (they ask the ${NAME} for data)` : programOf(b) || globalOf(b) ? null : 'only programs and global settings are sent'),
  beforeWrite: keepBefore({ name: NAME, count: PROGRAMS, storesIn: (msgs) => msgs.map((m) => storedOf(m)?.n).filter((n) => n !== undefined), read: readProgram, label, message: (ctx, n, d) => M.program(ch(ctx), n, d) }),
  connectTasks: [{ label: 'Reading the user effects', needs: READ, enabled: (ctx) => !ctx.settings?.logueUnits, run: names }],
  libraryItems: (l) => dump.items(l, (rest) => rest.map((m, i) => { const e = editOf(m), s = e ? null : storedOf(m), g = e || s ? null : globalOf(m), d = e ?? s?.d ?? g; return { key: String(i), label: e ? 'Program' : s ? `Program ${label(s.n)}` : g ? 'Global settings' : describe(m) ?? `Message ${i + 1}`, name: e || s ? D.nameAt(d) : '', ...(d ? { object: g ? 'global' : 'program', data: d } : {}), msgs: [m] }; })),
  objects: [program, globalObj],
  pages: [{ key: 'pad', label: 'Pad', icon: '▣', view: (root, g) => padPage(root, g, program) }, { ...unitsEntry(UNITS, 'then take its power off and on, and open a program that does not use this slot.'), label: 'User effects' }],
  requests: [{ label: 'Program that plays', bytes: (ctx) => M.editReq(ch(ctx)), needs: READ }, { label: 'Global settings', bytes: (ctx) => M.globalReq(ch(ctx)), needs: READ }],
  fullDump: [step('Global settings', 'Global settings', M.globalReq, globalOf), ...D.upTo(PROGRAMS).map((n) => step(`Programs ${n < 100 ? '001-100' : '101-200'}`, `Program ${label(n)}`, (c) => M.programReq(c, n), (raw) => storedOf(raw)?.n === n)), ...dump.steps],
};
export const _test = { UNITS, KINDS, M, pick, editOf, storedOf, globalOf, program, globalObj, arrived };
