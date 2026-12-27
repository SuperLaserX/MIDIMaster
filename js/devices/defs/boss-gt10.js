// Boss GT-10 guitar effects processor: patches with two preamps, two FX, the chain and eight assigns, the quick settings, the system
// settings and the program map, from its OS 1.02 (docs/devices/boss-gt10.md). The pages are in boss-gt100-kit.js, the parameters in
// boss-gt10-params.js, the tables in boss-gt10-data.js. What differs from the GT-100 is here: patches are chosen without an editor
// mode, names come in blocks, the panel sends nothing, and there are memories with quick settings.

import { rq1, dt1, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { readParam } from '../../core/model/memmap.js';
import * as D from './boss-gt10-data.js';
import { range } from './boss-gt100-base.js';
import { gt10Params } from './boss-gt10-params.js';
import { gt100Translator } from './boss-gt100-translate.js';
import { gt100Editor } from './boss-gt100-kit.js';
import { byteName } from '../generic/namefield.js';

const TOP = 128 ** 3, STEP = 128 * 128, USERS = 200, PRESETS = 200, MODEL = [0, 0, 0x2f], U8 = (m) => Uint8Array.from(m), same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
// 71 00 00 00: choose a patch; 71 00 01 00: the number of the patch being played; 71 01 00 00: the names of all patches, 16 letters each
const CHOOSE = 0x71 * TOP, NUMBER = CHOOSE + STEP / 128, NAMES = CHOOSE + STEP, NAMES_AT_ONCE = 15;
// In these commands the presets start at 210: 200 to 209 are the user quick settings. The program map counts them from 200.
const PRESET_NO = USERS + 10, isNumber = (n) => n < USERS || (n >= PRESET_NO && n < PRESET_NO + PRESETS);
export const patchName = (v) => `${v < USERS ? 'U' : 'P'}${String(Math.floor((v % USERS) / 4) + 1).padStart(2, '0')}-${(v % 4) + 1}`;
const system = [{ address: 0, size: 0x17e, offset: 0 }, { address: STEP, size: 0x14d, offset: 0x17e }, { address: 2 * STEP, size: 0x480, offset: 0x2cb }];
export const P = gt10Params(D, { model: MODEL, live: 0x60 * TOP, size: 0x623, system, users: USERS, presets: PRESETS, patchName, chainAt: 0x580, nameSize: 16 });
// the preamps have one switch for both channels; the shared model asks for each
const byKey = new Map([...P.byKey, ['pre_b_on', P.byKey.get('pre_a_on')]]);
export const T = gt100Translator({ ...P, byKey, read: (d, key) => readParam(d, byKey.get(key)) }, D, { family: 'boss-gt10', model: 'GT-10', maxDelay: 3400 });
const { def, _test } = gt100Editor({
  id: 'gt10', name: 'GT-10', D, P, T, users: USERS, presets: PRESETS, patchName, live: 0x60 * TOP, userAt: 0x10 * TOP, presetAt: 0x20 * TOP, system, identity: { family: [0x2f, 2], model: [0, 0] },
  on: { 'PREAMP B': 'pre_a_on' }, noAnswer: 'Check the cables in both directions and the DEVICE ID (1 on the unit is 0 here).',
  chainNote: 'What comes before what, from the input. The preamps stay in their channels, between the divider and the mixer.',
  groupInfo: { 'Manual mode': undefined, 'Pedal FX': { note: 'Pedal bend or wah, as the function of the EXP1 pedal says.' }, 'Preamp channels': { note: 'SINGLE plays one channel, DUAL both, DYNAMIC chooses by how hard you play.' }, ...Object.fromEntries(['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'].map((n) => [`User phrase, playing ${n}`, { note: 'Each step sets the note it plays, in semitones from the note you play. End starts the phrase again.' }])) },
  systemInfo: { 'Manual mode': { note: 'What each pedal does while manual mode is on.' }, Knobs: { note: 'What the four knobs change on the play screen.' }, 'Settings come from': { note: 'PATCH: each patch has its own. SYSTEM: the settings on this page are used in every patch.' } },
  demo: [
    ['INIT PATCH', () => {}], ['CLEAN CHORUS', (put, on) => { on('comp', 'cho', 'rev'); put('pre_a_type', 1); }], ['BIG LEAD', (put, on) => { on('od', 'pre_a', 'dly', 'rev'); put('pre_a_type', 23); }],
    ['TWO AMPS', (put, on) => { on('pre_a', 'rev'); put('div_mode', 1); put('pre_a_type', 4); put('pre_b_type', 25); }], ['PHASE IT', (put, on) => { on('fx1'); put('fx1_type', 22); }], ['HARMONY', (put, on) => { on('fx2', 'od'); put('fx2_type', 16); }], ['AUTO RIFF', (put, on) => { on('fx1', 'rev'); put('fx1_type', 17); }], ['TWO DELAYS', (put, on) => { on('dly'); put('dly_type', 5); }],
  ],
  more: {
    keyboard: false,
    unitSetup: [
      { name: 'DRIVER MODE', value: 'STANDARD for MIDI cables, ADVANCED for USB', where: 'SYSTEM MENU > USB', need: 'every message of this editor.', required: true, more: 'The unit uses a new mode after the next power on.' },
      { name: 'DEVICE ID', value: '1', where: 'SYSTEM MENU > MIDI', need: 'every message of this editor.', required: true, more: '1 is SysEx device ID 0 on this page. For another number, set one less here.' },
    ],
    coverage: 'Edits every setting the GT-10 (OS 1.02) stores: patches with both preamps, all effects and their chain, pedals and assigns, the ten user quick settings with their names, the system settings, system preamps, category names and the program map. Reads the presets. Checked with its own OS in an emulator, not on hardware.',
  },
});

const [patch, sys] = def.objects, dev = (ctx) => ctx?.deviceId ?? 0, ask = (ctx, addr, size) => rq1(MODEL, dev(ctx), intToAddr(addr), size), say = (ctx, addr, data) => dt1(MODEL, dev(ctx), intToAddr(addr), Array.from(data));
const numberOf = (bank, i) => i + PRESET_NO * bank, choose = (ctx, n) => say(ctx, CHOOSE, [n >> 7, n & 127]);

// ---------------------------------------------------------------- choosing patches, names
async function select(api, bank, i) {
  const n = numberOf(bank, i), { client } = api.g; await client.send(U8(choose(api.ctx, n)));
  for (let k = 0; k < 10; k++) { const d = await readBlock(client, MODEL, dev(api.ctx), intToAddr(NUMBER), 2); if (d[0] * 128 + d[1] === n) return; await wait(50); }
  throw new Error(`The GT-10 did not select ${patchName(i + USERS * bank)}`);
}
/** The names of a bank in blocks of 15; the unit answers no request that starts in the last 9 names. */
async function scanBank(api, bank, onName, shouldStop) {
  for (let next = 0; next < USERS && !shouldStop?.(); next += NAMES_AT_ONCE) {
    const i = Math.min(next, USERS - NAMES_AT_ONCE), d = U8(await readBlock(api.g.client, MODEL, dev(api.ctx), intToAddr(NAMES + 16 * numberOf(bank, i)), 16 * NAMES_AT_ONCE));
    for (let k = 0; k < NAMES_AT_ONCE; k++) onName(i + k, T.nameOf(d.slice(16 * k, 16 * k + 16)));
  }
}
delete patch.actions;
const { store, stored } = patch.slots; // (Edit reads the memory: in the patch being played the pedals have already moved their settings)
Object.assign(patch.slots, { play: select, scanBank, store: (bank, i, ctx, d) => store(bank, i, ctx, P.stored(d)), stored: (api, bank, i, d) => stored(api, bank, i, P.stored(d)), fetch: async (api, bank, i) => { await select(api, bank, i); return _test.fetchMemory(api, bank, i); }, recall: (bank, i, ctx) => [choose(ctx, numberOf(bank, i))] });

// ---------------------------------------------------------------- category names
const nameChars = { allow: (c) => c >= 32 && c <= 125, help: 'Letters, digits and signs' }, C = P.CATEGORY;
sys.nameField = range(C.count).map((i) => ({ ...byteName({ at: C.at + C.length * i, length: C.length }), ...nameChars, label: `User category ${i + 1}`, section: 'names', card: 'Category names', send: (d, ctx) => P.systemChange(ctx, d, C.at + C.length * i, C.length) }));

// ---------------------------------------------------------------- quick settings: 30 nn 00 00 user, 40 nn 00 00 preset; the names at nn 40 00
const QUICK = [[0x30 * TOP, 10, 'U'], [0x40 * TOP, 20, 'P']], quickName = (bank, i) => `${QUICK[bank][2]}${i + 1}`, quickNames = 64 * 128;
const quickAt = (bank, i, o) => QUICK[bank][0] + i * STEP + (o < P.SIZE ? o : quickNames + o - P.SIZE), QUICK_LAST = P.QUICK_CUTS.at(-1)[0];
/** { bank, i, offset } of an address in the quick settings, or null. */
function quickPlace(a) {
  const bank = QUICK.findIndex(([base, n]) => a >= base && a < base + n * STEP); if (bank < 0) return null;
  const i = Math.floor((a - QUICK[bank][0]) / STEP), o = (a - QUICK[bank][0]) % STEP, offset = o < P.SIZE ? o : o >= quickNames && o < quickNames + P.QUICK_SIZE - P.SIZE ? P.SIZE + o - quickNames : null;
  return offset === null ? null : { bank, i, offset, key: `${bank}:${i}`, label: `${bank ? 'Preset' : 'User'} quick settings ${quickName(bank, i)}` };
}
const ownQuick = (raw) => { const p = parseDt1(raw, MODEL), at = p?.ok ? quickPlace(addrToInt(p.addr)) : null; return at && { ...p, at }; };
const quickMessages = (d, ctx, i) => P.QUICK_CUTS.map(([o, n]) => say(ctx, quickAt(0, i, o), d.slice(o, o + n)));
/** The first whole memory in messages; key: only this one. */
function gatherQuick(msgs, key = null) {
  const found = new Map();
  for (const raw of msgs) {
    const p = ownQuick(U8(raw)); if (!p || (key && p.at.key !== key)) continue;
    if (!found.has(p.at.key)) found.set(p.at.key, { d: P.blankQuick(), have: new Uint8Array(P.QUICK_SIZE) });
    const x = found.get(p.at.key); p.data.forEach((b, k) => { const o = p.at.offset + k; if (P.QUICK_KNOWN[o]) { x.d[o] = b; x.have[o] = 1; } });
    if (P.QUICK_KNOWN.every((k, o) => !k || x.have[o])) return x.d;
  }
  return null;
}
const quickRequests = (ctx, bank, i) => [ask(ctx, quickAt(bank, i, 0), P.SIZE), ask(ctx, quickAt(bank, i, P.SIZE), P.QUICK_SIZE - P.SIZE)];
async function fetchQuick(api, bank, i) {
  const key = `${bank}:${i}`, got = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const [k, m] of quickRequests(api.ctx, bank, i).entries()) {
      const end = k ? P.QUICK_SIZE : P.KNOWN.lastIndexOf(1) + 1; let done = false;
      try { await api.g.client.request(U8(m), { collect: (x, r) => { const raw = r ?? x.raw, p = ownQuick(raw); if (p?.at.key !== key) return false; got.push(raw); if (p.at.offset + p.data.length === end) done = true; return true; }, complete: () => done, quiet: 500, resolveOnQuiet: true, timeout: 2500 }); } catch (e) { if (e?.cancelled) throw e; if (!got.length && attempt === 2) throw new Error('No answer from the GT-10. Check the cables in both directions.'); }
    }
    const d = gatherQuick(got, key); if (d) return d;
  }
  throw new Error('The GT-10 sent its data incompletely. Read again.');
}
const NAME_CARD = (l) => (/^(COMP|OD\/DS|PREAMP|EQ)$/.test(l) ? 'Drive' : /^FX /.test(l) ? 'FX1 and FX2' : 'Other effects');
const quick = {
  key: 'quick', page: 'Quick settings', icon: '⚡', label: 'Quick settings', size: P.QUICK_SIZE, cols: 3, mainlib: false, init: P.blankQuick, params: P.QUICK_PARAMS, sections: P.QUICK_SECTIONS,
  note: 'A quick setting is a stored sound for one effect. Edit opens a memory, Store writes it. The changes here do not sound before you store them and choose the quick setting on the unit.',
  nameField: D.QUICK_NAMES.map(([label, at]) => ({ ...byteName({ at: P.SIZE + P.QUICK_NAME * at, length: P.QUICK_NAME }), ...nameChars, label, section: 'names', card: NAME_CARD(label) })),
  groupInfo: { ...patch.groupInfo, 'Assign 1': { note: 'The quick setting of the assigns.' } },
  toSyx: (d, ctx) => quickMessages(P.fitQuick(d), ctx, 0).flat(), fromSyx: (msgs) => { const d = gatherQuick(msgs); return d && P.fitQuick(d); },
  slots: {
    label: 'Memories', banks: [[0, 'User U1 to U10'], [1, 'Presets P1 to P20']], count: (bank) => QUICK[bank][1], slotLabel: quickName, names: (bank) => range(QUICK[bank][1]).map((i) => `${bank ? 'Preset' : 'User'} settings ${i + 1}`), writable: (bank) => bank === 0,
    note: () => 'Each memory holds one setting for every effect.', fetch: fetchQuick,
    store: (bank, i, ctx, d) => quickMessages(P.fitQuick(d), ctx, i), stored: async (api, bank, i, d) => { const ok = same(await fetchQuick(api, 0, i), P.fitQuick(d)); if (!ok) api.toast?.('Not stored: the GT-10 did not confirm it', 'warn', 8000); return ok; },
    storeQuestion: (bank, i) => `Store all quick settings of the editor in ${quickName(0, i)}? This replaces that setting of every effect.`,
  },
};
def.objects.splice(1, 0, quick);

// ---------------------------------------------------------------- complete dump, descriptions, what is not sent
const quickStep = (bank) => (i) => ({ label: `${bank ? 'Preset' : 'User'} quick settings ${quickName(bank, i)}`, entry: `${bank ? 'Preset' : 'User'} quick settings`, ...(bank ? { group: 'Presets', optional: true } : {}), bytes: (ctx) => quickRequests(ctx, bank, i), seconds: 1.2, timeout: 3000, quiet: 700, accept: (raw) => ownQuick(raw)?.at.key === `${bank}:${i}`, expect: (got) => !!gatherQuick(got, `${bank}:${i}`) });
def.fullDump.splice(1 + USERS, 0, ...range(10).map(quickStep(0))); def.fullDump.push(...range(20).map(quickStep(1)));
const base = { describe: def.describe, libraryItems: def.libraryItems, recognise: def.recognise, simulate: def.simulate, gapAfter: def.gapAfter };
const addrOf = (raw) => addrToInt(Array.from(raw.slice(7, 11))), command = (a) => (a === CHOOSE ? 'Choose a patch' : a === NUMBER ? 'Patch number' : a >= NAMES && a < NAMES + 16 * (PRESET_NO + PRESETS) ? 'Patch names' : null);
Object.assign(def, {
  recognise: (raw) => base.recognise(raw) || !!ownQuick(raw),
  describe: (raw) => { if (!def.isOwn(raw)) return null; const a = addrOf(raw), what = command(a) ?? quickPlace(a)?.label; return what ? `GT-10 ${raw[6] === 0x11 ? 'request ' : ''}${what}` : base.describe(raw); },
  libraryItems(msgs) {
    const rest = [], items = new Map();
    for (const raw of msgs) { const p = ownQuick(U8(raw)); if (!p) { rest.push(raw); continue; } const k = `quick ${p.at.key}`; if (!items.has(k)) items.set(k, { key: k, label: p.at.label, object: 'quick', name: '', msgs: [] }); items.get(k).msgs.push(raw); }
    return [...base.libraryItems(rest), ...items.values()];
  },
  gapAfter: (raw) => (raw[0] === 0xf0 && raw[1] === 0x41 && ownQuick(U8(raw))?.at.offset === QUICK_LAST ? 1500 : base.gapAfter(raw)), // the unit writes 98 KB of its memory for each
  /** Why a message of a file does not go to the unit, or null. */
  skipOnSend(m) {
    const raw = U8(m); if (!def.isOwn(raw)) return null;
    const a = addrOf(raw); if (raw[6] === 0x11) return _test.place(a) || quickPlace(a) || command(a) ? null : 'a request outside the known memory of the GT-10';
    const p = parseDt1(raw, MODEL); if (!p?.ok) return 'a damaged message (checksum)';
    if (a >= 0x70 * TOP) return a === CHOOSE && p.data.length === 2 && isNumber(p.data[0] * 128 + p.data[1]) ? null : command(a) ? 'an answer of the GT-10' : 'a command that can empty a patch';
    const end = a + p.data.length - 1, at = _test.place(a) ?? quickPlace(a), to = _test.place(end) ?? quickPlace(end); if (!at || at.key !== to?.key) return 'an address this editor does not know';
    return a >= 0x20 * TOP && a < 0x30 * TOP || a >= 0x40 * TOP && a < 0x50 * TOP ? 'the presets are read only' : null;
  },
});

// ---------------------------------------------------------------- demo unit
const DEMO_QUICK = ['SOFT', 'BRIGHT', 'WARM', 'HARD', 'THIN', 'FAT', 'SLOW', 'FAST', 'DARK', 'WIDE'];
function demoQuick(i, title = DEMO_QUICK[i % 10]) {
  const d = P.blankQuick(); d[P.byKey.get('comp_sustain').offset] = 10 * (i % 10); quick.nameField.forEach((f) => f.set(d, title)); return d;
}
def.simulate = () => {
  const sim = base.simulate(), st = sim.state, handle = sim.handle; st.quick = range(10).map((i) => demoQuick(i));
  const patchOf = (n) => (n < USERS ? st.user[n] : T.setName(_test.demoPatch(n - PRESET_NO), `PRESET ${n - PRESET_NO + 1}`)), quickOf = (at) => (at.bank ? demoQuick(at.i, `PRESET ${at.i + 1}`) : st.quick[at.i]);
  sim.handle = (raw) => {
    if (!def.isOwn(raw) || (raw[2] !== 0 && raw[2] !== 0x7f)) return handle(raw);
    const a = addrOf(raw), at = quickPlace(a);
    if (raw[6] === 0x11) {
      const size = addrToInt(Array.from(raw.slice(11, 15)));
      if (a === NUMBER) return [U8(say({}, a, [st.number >> 7, st.number & 127]))];
      if (command(a) === 'Patch names') { const n = Math.min(NAMES_AT_ONCE, Math.ceil(size / 16)), first = (a - NAMES) / 16; return [U8(say({}, a, range(n).flatMap((k) => Array.from(isNumber(first + k) ? patchOf(first + k).slice(0, 16) : new Uint8Array(16)))))]; }
      if (!at) return handle(raw);
      const src = quickOf(at), end = at.offset < P.SIZE ? P.SIZE : P.QUICK_SIZE; return P.QUICK_CUTS.filter(([o, n]) => o >= at.offset && o + n <= Math.min(end, at.offset + size)).map(([o, n]) => U8(say({}, quickAt(at.bank, at.i, o), src.slice(o, o + n))));
    }
    const p = parseDt1(raw, MODEL); if (!p?.ok) return [];
    if (a === CHOOSE) { const n = p.data[0] * 128 + p.data[1]; if (isNumber(n)) { st.number = n; st.live = U8(patchOf(n)); } return []; }
    if (at) { if (!at.bank) p.data.forEach((b, k) => { if (P.QUICK_KNOWN[at.offset + k]) st.quick[at.i][at.offset + k] = b; }); return []; }
    return handle(raw);
  };
  return sim;
};
export default def;
Object.assign(_test, { quick, quickMessages, gatherQuick, fetchQuick, quickPlace, select, demoQuick });
export { _test };
