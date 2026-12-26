// DigiTech Vocalist Workstation (OS 1.00 and 1.02) and Vocalist Workstation EX (OS 2.02): what they add to the Studio Vocalist: a reverb, the
// identity reply, requests, an edit buffer over MIDI and single values heard at once. makeWorkstation(cfg) builds the editor for one of them.
// The bytes come from the units' own OS, run in an emulator (tools/digitech/vocalist/ws_board.mjs); see docs/devices/digitech-vocalist-ws.md.
import { makeVocalist, chOf } from './digitech-vocalist-core.js';
import { makeProgram } from './digitech-vocalist-program.js';
import { makeEditor } from './digitech-vocalist-editor.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), opts = (a) => a.map((t, i) => [i, t]);
const HEAD = [0xf0, 0x00, 0x00, 0x10], EDIT_SIZE = 513, SETTINGS_AT = 435, HARMONY_AT = 165, VERB_AT = 413;
// Where the parts of a program lie in the 513 bytes of the edit buffer (the numbers of its styles, 20-41 and 413-414, stay the unit's own).
const PARTS_AT = { detune: 42, vibrato: 62, timing: 93, scoop: 114, mix: 135, gender: 148, reverb: 415, balance: 431 };
/** Bytes that message 60 sets: [first byte of the edit buffer, how many, number of the first]. */
const LIVE = [[53, 9, 0x1101], [73, 20, 0x2101], [125, 10, 0x4101], [135, 13, 0x5100], [159, 6, 0x6101], [426, 5, 0x1201], [431, 4, 0x2200], ...range(8).map((i) => [HARMONY_AT + 31 * i + 17, 14, (0x7101 + (i << 12))])];
const liveId = (at) => { for (const [a, n, id] of LIVE) if (at >= a && at < a + n) return id + at - a; return null; };
export const OPS = { reply: 0x5a, memory: 0x5b, edit: 0x5c, editReply: 0x5d, request: 0x5e, value: 0x60 };
const FACTORY_CC = 5, MAP = 128;

const ROOMS = [[1, 'Studio'], [2, 'Chamber'], [3, 'Club'], [4, 'Hall'], [5, 'Arena']];
const DECAY = { 1: range(10).map((i) => (0.1 * (i + 1)).toFixed(1)), 2: range(10).map((i) => (0.2 * (i + 1)).toFixed(1)), 3: ['0.5', '0.7', '1.0', '1.2', '1.4', '1.6', '1.8', '2.0', '2.2', '2.5'],
  4: ['1.5', '1.7', '2.0', '2.2', '2.4', '2.7', '3.0', '3.3', '3.6', '4.0'], 5: ['2.0', '2.5', '3.0', '4', '5', '6', '8', '10', '15', '20'] };
const ROLLOFF = ['0.5', '0.63', '0.8', '1.0', '1.3', '1.6', '2.0', '2.5', '3.2', '4.0', '5', '6.3', '8.0', '10', '13', '16', '20'];

/** RAM addresses of OS 1.02 and 2.02; OS 1.00 has everything 1Dh lower. Another version: null, and the editor asks for no memory. */
const TABLES = { name: 0x51fd, program: 0x55e5, detune: 0x5a31, mix: 0x5af9, timing: 0x5d83, vibrato: 0x5d98, scoop: 0x5ece, gender: 0x5fa0, verb: 0x60f4, balance: 0x6158, reverb: 0x6220, harmony: 0x486b, custom: 0x4e79 }, CC_RAM = 0x1bbc;
export const shiftOf = (version) => ({ '1.0': -0x1d, '1.2': 0, '2.2': 0 }[version] ?? null);
export const versionOf = (raw) => (raw?.length >= 15 && raw[1] === 0x7e && raw[5] === 0 && raw[6] === 0 && raw[7] === 0x10 && raw[8] === 0x24 ? `${raw[12]}.${raw[13]}` : null);

/** cfg: { id, name, product, relatives (product numbers), factory: how many factory records of the kinds that differ, os, demoVersion, def } */
export function makeWorkstation(cfg) {
  let X, P;
  const own = { edit: null, at: null, notes: new Map(), version: null };
  const plain = (ch, op, data) => Uint8Array.from([...HEAD, ch & 15, cfg.product, op, ...data, 0xf7]);
  const ours = (b, op) => b?.[0] === 0xf0 && b[1] === 0 && b[2] === 0 && b[3] === 0x10 && b[5] === cfg.product && (op === undefined || b[6] === op);
  const payload = (b) => X.unpack(b.slice(7, -1));
  const editOf = (b) => { if (!ours(b, OPS.editReply)) return null; const d = payload(b); return d[0] === 1 && d.length >= 3 + EDIT_SIZE ? Uint8Array.from(d.slice(3, 3 + EDIT_SIZE)) : null; };
  const plainReverb = (d, AT) => { d.set([0x0a, ...X.textBytes('Plain', 10), 1, 4, 2, 5, 17], AT.reverb); d.set([20, 80, 20, 80], AT.balance); return d; };

  // ------------------------------------------------------------------ messages
  /** One value of the sound, heard at once: its number and 16 bits, in nibbles and high bits as the unit reads them. */
  const valueMessage = (ch, id, v, signed = false) => { const hi = signed && v > 127 ? 255 : 0; return plain(ch, OPS.value, [id >> 8 & 15, id >> 12 & 15, id & 127, hi >> 7 | v >> 7 << 1, hi & 127, v & 127]); };
  const editRequest = (ch) => plain(ch, OPS.request, [1]);
  const memoryRequest = (ch, at, n) => plain(ch, OPS.memory, X.pack([0, 0, at >> 8, at & 255, n >> 8, n & 255]));
  const editMessage = (ch, edit) => X.msg(ch, OPS.edit, edit);

  // ------------------------------------------------------------------ the unit's memory by request
  const version = (g) => { own.version = versionOf(g?.identityReply) || own.version; return own.version; };
  const canRead = (g) => shiftOf(version(g)) !== null;
  async function readMemory(api, at, n) {
    const shift = shiftOf(version(api.g)), out = [], ch = chOf(api.ctx);
    for (let q = 0; q < n; q += 512) { const k = Math.min(512, n - q); out.push(...await api.request(memoryRequest(ch, at + shift + q, k), (b) => ours(b, OPS.reply), (b) => { const d = payload(b); if (d[0] !== 0 || d.length < 3 + k) throw new Error('The unit sent less memory than asked.'); return d.slice(3, 3 + k); })); }
    return out;
  }
  const userTable = async (api, k) => { const t = X.TYPES[k], b = await readMemory(api, TABLES[k], t.size * t.user); return range(t.user).map((i) => b.slice(i * t.size, (i + 1) * t.size)); };
  async function readEdit(api) { X.same(api.ctx); X.watch(api.g); const e = await api.request(editRequest(chOf(api.ctx)), (b) => !!editOf(b), editOf); own.edit = e; return e; }
  /** The notes of custom record n, or null when the unit cannot tell (a factory one, before its programs were sent). */
  async function notesOf(api, n) {
    if (X.known()) return X.unit.records.custom[n] || null; if (own.notes.has(n)) return own.notes.get(n); const { factory, user, size } = X.TYPES.custom;
    if (n < factory || n >= factory + user || !canRead(api.g)) return null; const r = await readMemory(api, TABLES.custom + (n - factory) * size, size); own.notes.set(n, r); return r;
  }
  const customOf = (edit, i) => edit[HARMONY_AT + 31 * i + 18];
  /** The edit buffer as a program of the page. notes: custom record number -> 36 bytes. */
  function fromEdit(edit, notes) {
    const { AT, TYPES } = X, d = X.blank(); d.set(edit.slice(0, 18), AT.name); for (const [k, at] of Object.entries(PARTS_AT)) d.set(edit.slice(at, at + TYPES[k].size), AT[k]);
    for (let i = 0; i < 8; i++) { d.set(edit.slice(HARMONY_AT + 31 * i, HARMONY_AT + 31 * i + 31), AT.harmony[i]); const n = customOf(edit, i); if (n !== X.NONE) d.set(notes.get(n) || new Array(36).fill(0), AT.custom[i]); }
    return X.clean(d);
  }
  async function programFrom(api, edit) {
    const notes = new Map(); for (const n of new Set(range(8).map((i) => customOf(edit, i)))) if (n !== X.NONE) { const r = await notesOf(api, n); if (r) { notes.set(n, r); own.notes.set(n, r); } }
    if (range(8).some((i) => customOf(edit, i) !== X.NONE && !notes.has(customOf(edit, i)))) api.toast?.('A harmony of this program uses factory custom notes, which the unit sends only with all its programs: here they show empty. Press Read names under Programs to get them.', 'warn', 12000);
    return fromEdit(edit, notes);
  }
  /** The page's program as the 513 bytes, over the bytes read last. Custom notes sound only when a record of the unit holds them. */
  function toEdit(d) {
    const { AT, TYPES, NONE } = X, e = Uint8Array.from(own.edit), same = (a, b) => a.length === b.length && a.every((v, q) => v === b[q]);
    e.set(d.slice(AT.name + 1, AT.name + 18), 1); for (const [k, at] of Object.entries(PARTS_AT)) e.set(d.slice(AT[k], AT[k] + TYPES[k].size), at);
    for (let i = 0; i < 8; i++) {
      const at = HARMONY_AT + 31 * i, was = customOf(own.edit, i); e.set(d.slice(AT.harmony[i], AT.harmony[i] + 31), at); for (const q of [19, 20]) if (e[at + 17] < 3 && e[at + q] === 255) e[at + q] = 0; if (d[AT.harmony[i] + 18] === NONE) continue;
      const want = Array.from(d.slice(AT.custom[i], AT.custom[i] + 36)), all = X.known() ? X.unit.records.custom.map((r, n) => [n, r]) : [...own.notes]; const hit = all.find(([, r]) => same(Array.from(r), want));
      e[at + 18] = hit ? hit[0] : was;
    }
    return e;
  }
  const whole = (d, ctx) => { if (!own.edit) throw new Error('Get the program from the unit first: Get from device.'); X.same(ctx); const e = toEdit(d); own.edit = e; return editMessage(chOf(ctx), e); };
  /**
   * A control moved: one message for each byte that is not the unit's yet. What a harmony is (type, scale, chord, voicing, motion, bending, mode) goes out
   * with the whole buffer: as single values the unit cuts them to the limits of the harmony whose type came last, and drops custom notes.
   */
  function changed(p, _v, d, ctx) {
    if (!own.edit) return null; const old = own.edit, e = toEdit(d), ch = chOf(ctx), at = range(SETTINGS_AT).filter((i) => e[i] !== old[i]), whole_ = at.some((i) => liveId(i) === null || (i >= HARMONY_AT && i < VERB_AT && (i - HARMONY_AT) % 31 < 29));
    own.edit = e; return !at.length ? [] : whole_ || at.length > 25 ? editMessage(ch, e) : at.map((i) => valueMessage(ch, liveId(i), e[i], signedAt(i)));
  }
  // detune, voice level and both gender settings go below zero, and so does the transposition of a harmony
  const signedAt = (i) => (i >= 53 && i < 57) || (i >= 137 && i < 141) || i === 163 || i === 164 || (i >= HARMONY_AT && i < VERB_AT && (i - HARMONY_AT) % 31 === 29);

  /** Everything: the factory part from "dump all programs" (once for each OS version while the app runs), the user part by request. */
  const factoryOf = new Map();
  async function needPrograms(api, stop) {
    X.same(api.ctx); if (X.known()) return true; const v = version(api.g), kept = canRead(api.g) && factoryOf.get(v);
    if (kept) { X.watch(api.g); const rec = {}; for (const k of X.NEEDED) { if (stop?.()) return false; rec[k] = [...kept[k], ...await userTable(api, k)]; } X.unit.records = rec; X.unit.held.clear(); X.unit.saved = false; for (const k of X.NEEDED) X.unit.got.add(k); return true; }
    const done = await X.needPrograms(api, stop); if (done && v) factoryOf.set(v, Object.fromEntries(X.NEEDED.map((k) => [k, X.unit.records[k].slice(0, X.TYPES[k].factory)]))); return done;
  }
  async function readMaps(api) { const b = await readMemory(api, CC_RAM, FACTORY_CC + 2 * MAP); X.unit.map = b.slice(FACTORY_CC, FACTORY_CC + MAP); X.unit.songMap = b.slice(FACTORY_CC + MAP); return b; }
  async function readSettings(api) {
    if (!canRead(api.g)) return X.readSettings(api); const e = await readEdit(api), d = new Uint8Array(X.SET.size); d.set(e.slice(SETTINGS_AT)); d.set(await readMaps(api), X.SETTINGS); X.unit.settings = Uint8Array.from(d); return d;
  }
  /** Settings as single values: the unit takes them at once and does not restart. Controllers and maps: the place first, then its value. */
  function settingsMessages(ch, d, was) {
    const out = [], set = (n, v) => out.push(valueMessage(ch, 0x0f00 + n - 2, v, n === 48 || n === 50));
    for (const n of SETTINGS_BYTES) if (d[n] !== was[n]) set(n, d[n]);
    for (let i = 0; i < FACTORY_CC; i++) { const o = X.SET.cc + i; if (d[o] !== was[o]) { set(24, i); set(25, d[o] & 127); set(26, d[o] >> 7); } }
    // a single value cannot say "bypass" or "none" (the unit makes the last program of it): then the whole map goes out
    for (const [k, place, value] of [['programs', 31, 33], ['songs', 35, 37]]) {
      const now = range(MAP).filter((i) => d[X.SET[k] + i] !== was[X.SET[k] + i]); if (now.some((i) => d[X.SET[k] + i] >= 254)) { out.push(X.tablesMessage(ch, d, [k])); continue; }
      for (const i of now) { set(place, i); set(value, d[X.SET[k] + i]); }
    }
    return out;
  }
  const SETTINGS_BYTES = [16, 19, 21, 22, 23, 27, 28, 29, 30, 34, 38, 39, 40, 41, 42, 43, 45, 46, 47, 48, 49, 50, 52, 53, 54, 55];

  // ------------------------------------------------------------------ the simulator's part
  function simulateMore(b, st, ch) {
    if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, 0, 6, 2, 0, 0, 0x10, 0x24, 0, 0, 0, ...cfg.demoVersion, 0, 0, 0xf7])];
    if (!ours(b) || (b[4] !== ch && st.settings[20] !== 16)) return null; const { AT, TYPES } = X;
    const load = (n) => { const d = st.compose(n), e = new Uint8Array(EDIT_SIZE); e.set(st.rec.name[n], 0); e.set(st.rec.program[n], 20); for (const [k, at] of Object.entries(PARTS_AT)) e.set(d.slice(AT[k], AT[k] + TYPES[k].size), at); for (let i = 0; i < 8; i++) e.set(st.rec.harmony[st.rec.program[n][6 + 2 * i] << 8 | st.rec.program[n][7 + 2 * i]], HARMONY_AT + 31 * i); e.set(st.rec.verb[n], VERB_AT); st.edit = e; };
    st.loaded = load; if (!st.edit) load(st.now);
    if (b[6] === OPS.request) { const e = Uint8Array.from(st.edit); e.set(st.settings.slice(0, X.SETTINGS), SETTINGS_AT); return [X.msg(ch, OPS.editReply, [1, 2, 1, ...e])]; }
    if (b[6] === OPS.edit) { const e = payload(b).slice(0, EDIT_SIZE); st.edit = Uint8Array.from(e); st.settings.set(e.slice(SETTINGS_AT), 0); return []; }
    if (b[6] === OPS.value) {
      const id = b[8] << 12 | b[7] << 8 | b[9], v = (b[10] >> 1 & 1) << 7 | b[12];
      if (id >> 8 === 15) { const n = (id & 127) + 2, s = st.settings; if (n === 25 || n === 26) { const o = X.SET.cc + s[24]; s[o] = n === 25 ? (s[o] & 128) | v : (s[o] & 127) | v << 7; } else if (n === 33) s[X.SET.programs + s[31]] = v; else if (n === 37) s[X.SET.songs + s[35]] = v; else s[n] = v; return []; }
      const at = LIVE.find(([, n, first]) => id >= first && id < first + n); if (at) { const i = at[0] + id - at[2]; st.edit[i] = v; if ([135, 136, 431, 432, 433, 434].includes(i)) st.edit[i % 2 ? i + 1 : i - 1] = 100 - v; } return [];
    }
    if (b[6] === OPS.memory) {
      const [kind, , hi, lo, nh, nl] = payload(b), from = (hi << 8 | lo) - shiftOf(`${cfg.demoVersion[0]}.${cfg.demoVersion[1]}`), n = nh << 8 | nl; if (kind) return [];
      const ram = new Uint8Array(n), put = (at, bytes) => bytes.forEach((v, i) => { if (at + i >= from && at + i < from + n) ram[at + i - from] = v; });
      for (const [k, at] of Object.entries(TABLES)) st.rec[k].slice(TYPES[k].factory).forEach((r, i) => put(at + i * TYPES[k].size, r)); put(CC_RAM, st.settings.slice(X.SETTINGS));
      return [X.msg(ch, OPS.reply, [0, nh, nl, ...ram])];
    }
    return null;
  }

  X = makeVocalist({
    name: cfg.name, product: cfg.product, places: 50, settings: 78, programsFrom: cfg.programsFrom, oddDump: 0x1e, plainReverb,
    types: {
      name: { id: 0x01, size: 20, factory: 50, user: 50 }, program: { id: 0x02, size: 22, factory: 50, user: 50 }, mix: { id: 0x11, size: 13, factory: 50, user: 50 },
      detune: { id: 0x0a, size: 20, factory: 7, user: 10, label: 'detune styles' }, vibrato: { id: 0x0e, size: 31, factory: cfg.factory.vibrato, user: 10, label: 'vibrato styles' },
      timing: { id: 0x0f, size: 21, factory: 1, user: 1, label: 'timing styles' }, scoop: { id: 0x10, size: 21, factory: cfg.factory.scoop, user: 10, label: 'scoop styles' },
      gender: { id: 0x13, size: 17, factory: 32, user: 20, label: 'gender styles' }, harmony: { id: 0x0c, size: 31, factory: cfg.factory.harmony, user: 50, label: 'harmonies' },
      custom: { id: 0x12, size: 36, factory: cfg.factory.custom, user: 25, label: 'custom harmonies' }, verb: { id: 0x1e, size: 2, factory: 50, user: 50 },
      reverb: { id: 0x1f, size: 16, factory: cfg.factory.reverb, user: 10, label: 'reverb styles' }, balance: { id: 0x20, size: 4, factory: 50, user: 50 },
    },
    limits: { 16: 7, 19: 17, 20: 17, 21: 17, 22: 17, 23: 17, 24: 4, 26: 1, 27: 2, 28: 3, 29: 1, 34: 3, 38: 3, 41: 3, 42: 1, 49: 1, 52: 1, 53: 9, 54: 9, 55: 9 },
    firstSettings: [[15, 0], [16, 4], [55, 0], [54, 3], [53, 2]], pauses: { [OPS.edit]: 250, [OPS.value]: 15, [OPS.request]: 450, [OPS.memory]: 60 }, simulateMore,
    seenMore: (dir, raw) => { if (dir === 'in' || ours(raw, OPS.editReply)) { const e = editOf(raw); if (e) own.edit = e; } if (dir === 'out' && ours(raw, 0x41)) own.notes.clear(); },
    forget: () => { own.edit = null; own.notes.clear(); },
    // the edit buffer whole, single values and reads of the RAM are harmless; a read of the program memory stops the unit, 5F presses its keys
    refuse: (b) => { if (b[6] === OPS.request) return null; if (b[6] === OPS.reply || b[6] === OPS.editReply) return 'an answer of the unit: OS 1.02 ignores all MIDI after it until Exit'; if (b[6] === OPS.value) return b.length === 14 ? null : 'damaged'; if (b[6] === OPS.memory) return payload(b)[0] === 0 ? null : 'a read that stops the unit'; if (b[6] === OPS.edit) { const d = payload(b); return d.length < EDIT_SIZE ? 'damaged' : X.badSettings(d.slice(SETTINGS_AT)).length ? 'settings with values the unit does not have' : null; } return undefined; },
  });
  P = makeProgram(X, {
    plain: plainReverb,
    more: ({ add, num, picker, P: list, AT }) => {
      list.push(picker('reverb', undefined, { section: 'styles', group: 'Reverb' }));
      add('styles', 'Reverb', 'rev_on', 'Reverb', AT.reverb + 11, { options: [[0, 'Off'], [1, 'On']] });
      add('styles', 'Reverb', 'rev_room', 'Room', AT.reverb + 12, { options: ROOMS, relayout: true });
      add('styles', 'Reverb', 'rev_decay', 'Decay time', AT.reverb + 13, { control: 'list', min: 0, max: 9, options: DECAY[4].map((t, i) => [i, `${t} s`]), dynamic: (d) => ({ options: (DECAY[d[AT.reverb + 12]] || DECAY[4]).map((t, i) => [i, `${t} s`]) }) });
      add('styles', 'Reverb', 'rev_bright', 'Brightness', AT.reverb + 14, num(0, 9, (v) => (v === 0 ? 'Dark' : v === 9 ? 'Bright' : String(v))));
      add('styles', 'Reverb', 'rev_roll', 'High cut', AT.reverb + 15, { options: [...ROLLOFF.map((t, i) => [i, `${t} kHz`]), [17, 'Flat']] });
      list.push({ key: 'reverb_name', label: 'Style name', section: 'styles', group: 'Reverb', name: true, offset: AT.reverb + 1, length: 10 });
      for (const [key, label, at] of [['wet_harm', 'Harmony reverb', AT.balance], ['wet_lead', 'Lead reverb', AT.balance + 2]]) list.push({ key, label, section: 'mix', group: 'Reverb amount', min: 0, max: 100, get: (d) => d[at], set: (d, v) => { d[at] = v; d[at + 1] = 100 - v; }, format: (v) => `${v} / ${100 - v} %`, help: 'Wet / dry: the unit keeps the sum of both at 100 %' });
    },
    moreLayout: [{ group: 'Reverb' }, { group: 'Reverb amount' }],
  });
  const range01 = (v) => Math.max(0, Math.min(1, v));
  const M = makeEditor(X, P, {
    family: 'digitech-vocalist-ws', relatives: ['digitech-studiovocalist'], workstation: true, noCc: [16, 17, 18, 19, 64], readSettings, settingsMessages, def: cfg.def,
    effects: (d) => (d[X.AT.reverb + 11] ? { reverb: { type: ROOMS.find(([v]) => v === d[X.AT.reverb + 12])?.[1] || 'Hall', time: parseFloat((DECAY[d[X.AT.reverb + 12]] || DECAY[4])[d[X.AT.reverb + 13]] || 2), level: range01(d[X.AT.balance] / 100) } } : {}),
    describe: (b) => { const e = editOf(b); return e ? `${cfg.name} edit buffer "${X.textOf(e, 2, 16)}"` : { [OPS.edit]: `${cfg.name} edit buffer`, [OPS.value]: `${cfg.name} single value`, [OPS.request]: `${cfg.name} request for the edit buffer`, [OPS.memory]: `${cfg.name} request for memory`, [OPS.reply]: `${cfg.name} memory` }[b[6]] || null; },
    program: ({ numberOf, placeText, loadAfter, storeAt, newPlace, putBack, beforeWrite }) => ({
      object: {
        notLive: false, fetchOnOpen: true, autoLoad: true, groupInfo: { Timing: { note: 'The unit has no page for these.' } }, note: 'This is the program that sounds. Changes are heard at once; Store under Programs keeps them. Custom notes are heard after Store.',
        warning: (ctx) => { X.same(ctx); return own.edit ? null : 'Press Get from device first. Until then your changes stay in the editor.'; },
        fetch: async (api) => programFrom(api, await readEdit(api)), receive: (raw) => { const m = X.parse(raw); return m?.kind === 'program' ? X.clean(Uint8Array.from(m.data)) : null; },
        sendParam: changed,
        sendAll: { label: 'Send', title: 'Send the whole program to the edit buffer: heard at once, not stored', memory: false, build: (d, ctx) => whole(d, ctx) },
        actions: [{ label: 'Store as a new program', title: 'Store this program in a free user place', run: async (api) => {
          X.same(api.ctx); const d = Uint8Array.from(api.data), f = newPlace(), q = X.known() ? `Store "${X.nameOf(d)}" as the free program ${placeText(50 + f)}?` : `Store "${X.nameOf(d)}" in the first free user place? Nothing is replaced. With no free place the unit shows an error.`;
          if (!(await api.confirm('Store', q, 'Store'))) return false; const msgs = X.known() ? storeAt(f, api.ctx, d) : [X.programMessage(chOf(api.ctx), d)]; if (!(await beforeWrite(api, msgs))) return false; for (const m of msgs) await api.g.client.send(m); api.toast('Stored.', 'good'); return true; } }, putBack],
      },
      slots: {
        fetch: async (api, bank, i) => { X.same(api.ctx); if (!bank) X.unit.target = i; if (X.known()) return X.compose(numberOf(bank, i)); await playSlot(api, numberOf(bank, i)); return programFrom(api, await readEdit(api)); },
        scanBank: async (api, bank, onName, stop) => { X.same(api.ctx);
          if (!bank && !X.known() && canRead(api.g)) { (await userTable(api, 'name')).forEach((r, i) => onName(i, X.textOf(r, 2, 16))); return; }
          if (await needPrograms(api, stop)) range(50).forEach((i) => onName(i, X.programName(numberOf(bank, i)))); },
        scanNote: (bank) => (bank === 0 && !X.known() ? '' : `The unit sends the factory programs only from its own menu. Press Read names, then: ${X.STEPS_FOR.programs}`),
        recall: (bank, i, ctx) => { X.same(ctx); const out = loadAfter(ctx, numberOf(bank, i)); return out.length ? [...out, editRequest(chOf(ctx))] : []; },
        play: async (api, bank, i) => { await playSlot(api, numberOf(bank, i)); api.send(editRequest(chOf(api.ctx))); },
        store: (_bank, i, ctx, d) => { const out = storeAt(i, ctx, d); return X.known() ? [...out, editRequest(chOf(ctx))] : out; },
        note: 'Edit loads the program on the unit. Store can use an exact place after the editor has all programs once: Read names of the factory bank tells how.',
      },
    }),
  });
  for (const f of M.def.objects[0].nameField) f.send = (d, ctx) => (own.edit ? whole(d, ctx) : null);
  async function playSlot(api, n) {
    if (!X.unit.map && canRead(api.g)) await readMaps(api); const p = X.changeFor(n); if (p === null) throw new Error('No program change loads this program. Give it a place in the program map (Settings page).');
    await api.g.client.send(Uint8Array.from([0xc0 | chOf(api.ctx), p]));
  }
  return { ...M, own, fromEdit, toEdit, editOf, editRequest, editMessage, memoryRequest, valueMessage, settingsMessages, needPrograms, readSettings, versionOf, TABLES, HARMONY_AT, PARTS_AT };
}
