// Viscount Legend One organ and stage keyboard (61 and 73 keys), docs/devices/viscount-legend-one.md. Read from its operating system 1.06 and checked by
// running it (tools/viscount/legendone_emu.py, tests/viscount-legend-one-emu.test.js), not on hardware.
//
// It has no System Exclusive for its settings. The controls of the panel are controllers both ways, on the Global Channel; the rest of a program goes as a
// file on a USB flash drive: .LOP (a program) and .LOB (a backup with all 396 programs and the general settings).
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import * as F from './viscount-legend-one-data.js';
import * as P from './viscount-legend-one-params.js';
import * as T from './viscount-legend-one-translate.js';

const ID = 'viscount-legend-one', NAME = 'Legend One', PAGE = 40, upTo = (n) => Array.from({ length: n }, (_, i) => i), u8 = (d) => Uint8Array.from(d), nowhere = {}, states = new WeakMap();
const cc = (ctx) => 0xb0 | ((ctx?.channel ?? 0) & 15), fileName = (s) => String(s).replace(/[^A-Za-z0-9 _+-]/g, '_').trim() || 'program', same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
/** The backup that was opened, and what the unit was last told or said about the program that plays. */
const stateOf = (ctx) => { const k = ctx?.data ?? nowhere; if (!states.has(k)) states.set(k, { backup: null, bank: 0, other: false }); return states.get(k); };
const params = P.programParams(), LIVE = params.filter((p) => p.cc !== undefined), byKey = new Map(params.map((p) => [p.key, p])), getOf = (p, d) => (p.get ? p.get(d) : d[p.offset]), put = (p, d, v) => { if (p.set) p.set(d, v); else d[p.offset] = v; };

// ------------------------------------------------------------------ settings as controllers
const VC = [22, 88, 44, 110, 0, 66], isMeter = (p, d) => /^(ifx1|ifx2|mfx)\.(amount|rate)$/.test(p.key) && F.effectOf(d, F.FX[p.key.split('.')[0]]);
/** The value of the controller for setting p of program d, and the way back (null: a value that the unit passes over). */
function toUnit(p, d) {
  const v = getOf(p, d), k = isMeter(p, d); if (p.control === 'switch') return v ? 127 : 0; if (p.cc === 49) return d[143] ? 127 : d[144] ? 64 : 0; if (p.key === 'organ.model') return F.ORGAN_CC[v]; if (p.key === 'ped.model') return F.BASS_CC[v]; if (p.key === 'vc.type') return VC[v];
  if (/^perc\./.test(p.key)) return v ? 127 : 0; if (k === 11 && p.key.endsWith('amount')) return Math.ceil(((v - 79) * 127) / 48); if (k === 12 && p.key.endsWith('rate')) return [0, 60, 127][v]; return v & 127;
}
function fromUnit(p, d, v) {
  const k = isMeter(p, d), at = (l) => { const i = l.indexOf(v); return i < 0 ? null : i; }; if (p.control === 'switch' || /^perc\./.test(p.key)) return v > 63 ? 1 : 0; if (p.key === 'organ.model') return at(F.ORGAN_CC); if (p.key === 'ped.model') return at(F.BASS_CC); if (p.key === 'vc.type') return at(VC);
  if (k === 11 && p.key.endsWith('amount')) return 79 + Math.floor((v * 48) / 127); if (k === 12 && p.key.endsWith('rate')) return v < 43 ? 0 : v < 86 ? 1 : 2; const x = { ...p, ...p.dynamic?.(d) }; return x.options ? (x.options.some(([o]) => o === v) ? v : null) : Math.max(x.min, Math.min(x.max, v));
}
/** What the unit takes now: Set B in Split and Dual only, the cutoff of the pedals with the basses that have one, the filter of a sound that
    has one, and its reverb send at Main L-R and not in the MFX. */
const inMfx = (d, s) => [2 + s, 5, 6].includes(d[F.FX.mfx + 1]), dry = (d, s) => d[F.SOUND_AT[s] + 3] > 0 || inMfx(d, s);
const takes = (p, d) => !(/^s[12]\.send$/.test(p.key) && dry(d, p.key[1] - 1)) && !(/^s[12]\.(cutoff|resonance)$/.test(p.key) && F.fixedFilter(...d.subarray(F.SOUND_AT[p.key[1] - 1]))) && !(/^barB/.test(p.key) && !d[226]) && !(p.key === 'ped.cutoff' && d[108] < 7);
const one = (p, d, ctx) => (p.cc === undefined || !takes(p, d) ? [] : [[cc(ctx), p.cc, toUnit(p, d)]]);
const whole = (d, ctx) => LIVE.filter((p) => p.key !== 'rotary.stop').flatMap((p) => one(p, d, ctx));
/** A program d with one controller of the unit's panel in it, or null when nothing changes. */
function heard(d, num, v) {
  const o = u8(d); if (num === 49) { o[143] = v > 82 ? 1 : 0; if (v < 83) o[144] = v > 44 ? 1 : 0; } else { const p = LIVE.find((x) => x.cc === num); if (!p) return null; const x = fromUnit(p, o, v); if (x === null) return null; put(p, o, x); }
  return same(o, d) ? null : o;
}

// ------------------------------------------------------------------ files
const save = (api, bytes, name) => (api.download ?? downloadBlob)(bytes, name), WRONG = `This is not a .LOP or .LOB file of the ${NAME}, or it is from a newer version of its system than 1.06.`;
async function openFile(api) {
  const [f] = await (api.pickFiles ?? pickFiles)('.lop,.lob', false) ?? []; if (!f) return; const got = F.readFile(new Uint8Array(await f.arrayBuffer())); if (!got) throw new Error(WRONG);
  if (got.program) { api.g.setObjectData('program', got.program); return; }
  const s = stateOf(api.ctx); s.backup = got; if (got.settings) api.g.setObjectData('settings', u8(got.settings)); for (const e of ['names', 'object']) api.g.emit?.(e, 'program');
  api.toast?.(`${F.COUNT} programs opened. Choose one in the list.${got.rest ? '' : ' This backup is from an older system: it can be read here, not saved again.'}`, 'good', got.rest ? 4000 : 8000);
}
async function saveBackup(api) {
  const { backup } = stateOf(api.ctx); if (!backup) throw new Error('Open a backup (.LOB) first.'); if (!backup.rest) throw new Error(`This backup is from an older system. Make a new one on the ${NAME}: UTILITY, Save All.`);
  save(api, F.writeBackup({ ...backup, settings: api.ctx?.data?.settings ?? backup.settings }), 'LegendOne.LOB');
}
const open = { label: 'Open file', sends: false, title: 'A program (.LOP) or a backup (.LOB) from the USB flash drive', run: openFile }, saveAll = { label: 'Save backup', sends: false, title: 'The opened backup with the programs and settings that you put into it, as a .LOB file', run: saveBackup };

// ------------------------------------------------------------------ the programs of an opened backup
const place = (b, i) => Number(b) * PAGE + i, none = 'Open a backup (.LOB) first';
const slots = {
  label: 'Programs', banks: upTo(10).map((b) => [b, `Programs ${String(b * 10 + 1).padStart(2, '0')}-${Math.min(99, b * 10 + 10)}`]), count: (b) => Math.min(PAGE, F.COUNT - place(b, 0)), slotLabel: (b, i) => F.placeName(place(b, i)), name: F.nameOf, scannable: () => false, writable: (_b, ctx) => !!stateOf(ctx).backup,
  names: (b, ctx) => stateOf(ctx).backup?.programs.slice(place(b, 0), place(b, PAGE)).map(F.nameOf) ?? null, cannotRead: (_b, _i, ctx) => (stateOf(ctx).backup ? null : none),
  recall: (b, i, ctx) => { const n = place(b, i); return [[cc(ctx), 32, n >> 7], [0xc0 | (cc(ctx) & 15), n & 127]]; },
  fetch: async (api, b, i) => { const s = stateOf(api.ctx); for (const m of slots.recall(b, i, api.ctx)) api.send(m); if (!s.backup) throw new Error(`${none}.`); s.other = false; return u8(s.backup.programs[place(b, i)]); },
  store: (b, i, ctx, d) => { const { backup } = stateOf(ctx); if (!backup) throw new Error(`${none}.`); backup.programs[place(b, i)] = u8(d); return []; },
  storeQuestion: (b, i, ctx) => { const n = place(b, i), was = stateOf(ctx).backup?.programs[n]; return `Replace program ${F.placeName(n)}${was ? ` (${F.nameOf(was)})` : ''} in the opened backup? The unit is not changed. "Save backup" writes the file.`; },
  note: `No MIDI message stores a program. Open a backup here (UTILITY, Save All on the ${NAME}), put programs into it, save it and load it on the unit with Load All. To keep a sound on the unit only, press MENU/STORE there.`,
};

// ------------------------------------------------------------------ the pages
const program = {
  key: 'program', page: 'Program', navGroup: 'sounds', icon: '♫', label: 'Program', size: F.PROGRAM, init: F.initProgram, params, cols: 3, sections: P.SECTIONS, maxTabs: P.SECTIONS.length, fetchOnOpen: false, category: T.category, name: F.nameOf,
  nameField: { length: F.NAME, allow: (c) => c >= 32 && c < 127, get: F.nameOf, set: F.putName, help: 'Up to 20 characters. The name goes with a file only' },
  layout: [...new Set(params.map((p) => p.group))].map((group) => ({ group })),
  groupInfo: { 'Drawbars B': { note: 'Set B plays the Lower part in Split and Dual (Keyboard).' }, Percussion: { note: 'Tone wheel organs only.' }, 'Key ranges (file)': { note: 'Split uses the split point instead.' } },
  note: `The ${NAME} cannot be read over MIDI: open its files here. Cards marked "(file)" go to it as a file only: Save file, then UTILITY, Load Program. All other cards change it at once, and its panel changes them here.`,
  sendParam: (p, _v, d, ctx) => one(p, d, ctx), sendAll: { label: 'Send', memory: false, title: `All settings that the ${NAME} takes over MIDI. Cards marked "(file)" are not sent`, build: whole },
  receive: (raw, d, ctx) => {
    const [st, a, v] = raw, s = stateOf(ctx); if (!d) return null; if ((st & 0xf0) === 0xc0 && (st & 15) === (cc(ctx) & 15)) { const n = s.bank * 128 + a, p = s.backup?.programs[n]; s.other = !p; return p ? u8(p) : null; }
    if (st !== cc(ctx)) return null; if (a === 32) { s.bank = v & 3; return null; } return heard(d, a, v);
  },
  badge: (g) => (stateOf(g.ctx).other ? { text: 'Not the same', kind: 'warn', title: `Another program was chosen on the ${NAME}, and it cannot be read over MIDI. Open a backup, or press Send to hear what this page has.` } : null),
  actions: [open, { label: 'Save file', sends: false, title: `This program as a .LOP file: on the ${NAME}, UTILITY, Load Program`, run: async (api) => save(api, F.writeProgram(api.data), `${fileName(F.nameOf(api.data))}.LOP`) }, saveAll, { label: 'Init', sends: false, title: "The unit's own empty program", run: async (api) => api.setData(F.initProgram()) }],
  toSyx: null, slots, toCommon: T.toCommon, fromCommon: T.fromCommon,
};
const tuning = (v) => { const n = Math.round(8192 + (v - 64) * 81.92); return [[0xf0, 0x7f, 0x7f, 4, 3, n & 127, n >> 7, 0xf7]]; };
const settings = {
  key: 'settings', mainlib: false, page: 'General settings', icon: '⚙', label: 'General settings', size: F.SETTINGS, init: F.initSettings, params: P.settingsParams(), cols: 3, fetchOnOpen: false,
  note: `These settings travel in a backup only: Open file, change them, Save backup, then UTILITY, Load All on the ${NAME}. Fine tuning also goes at once.`,
  sendParam: (p, v) => (p.live ? tuning(v) : []), sendAll: { label: 'Send', memory: false, title: 'The fine tuning', build: (d) => tuning(d[1]) },
  actions: [open, saveAll, { label: 'Sound off', title: 'Stops notes that hang', run: async (api) => { for (const n of [120, 123, 121]) api.send([cc(api.ctx), n, 0]); } }], toSyx: null,
};

// ------------------------------------------------------------------ demo unit
/** Takes controllers, programs and the fine tuning as the unit does. */
function simulate() {
  const demo = (name, edit) => { const d = F.putName(F.initProgram(), name); for (const [k, v] of Object.entries(edit)) put(byKey.get(k), d, v); return d; };
  const own = [demo('Demo Organ', { 'organ.on': 1, 'rotary.on': 1 }), demo('Demo Piano', { 's1.on': 1 }), demo('Demo Strings', { 's1.on': 1, 's1.category': 3 }), demo('Demo Pipes', { 'organ.on': 1, 'organ.model': 7 })], programs = upTo(F.COUNT).map((i) => own[i] ?? demo(`Demo ${F.placeName(i)}`, { 'organ.on': 1, 'organ.model': i % 11 }));
  let now = u8(programs[0]), bank = 0, tune = 8192;
  return {
    programs, now: () => now, tune: () => tune,
    handle(raw) { const [st, a, v] = raw, m = Array.from(raw); if (st === 0xf0) { if (m.length === 8 && m[1] === 0x7f && m[3] === 4 && m[4] === 3) { tune = m[5] + m[6] * 128; return []; } return null; } if (st === 0xc0) { now = u8(programs[bank * 128 + a] ?? now); return []; } if (st !== 0xb0) return null; if (a === 32) { bank = v & 3; return []; } if (a > 119) return []; now = heard(now, a, v) ?? now; return []; },
  };
}

// ------------------------------------------------------------------ the definition
const items = (got) => (!got ? [] : got.program ? [got.program] : got.programs.filter((d) => !same(d, F.initProgram()))).map((data) => ({ object: 'program', name: F.nameOf(data), data }));
const isMaker = (m) => m[0] === 0xf0 && m[1] === 0x31, NEVER = `messages of the ${NAME}'s service and of the update of its second keyboard`;
export default {
  coverage: 'Edits programs and general settings: organ with drawbars, two sounds, pedals, effects, zones, keyboard and controllers. What the panel has changes live, both ways; the rest goes as the files of its USB flash drive. The unit cannot send its programs over MIDI. Checked with its operating system 1.06 in an emulator, not on hardware.',
  sysex: null, noSysex: true, deviceId: false, identity: false, sds: false, minGap: 3, gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 150 : 0), // a precaution: time to load the program
  unitSetup: [
    { name: 'Global Channel', value: 'The MIDI channel chosen here', where: 'EDIT menu, GENERAL SETTINGS, MIDI SETTINGS.', need: 'everything.', required: true, more: 'MIDI 1-16 is for the MIDI sockets, USB 1-16 for the USB TO HOST socket. The unit listens to one of the two only.' },
    { name: 'Tx/Rx CC', value: 'Tx/Rx', where: 'The same menu.', need: 'live changes.', required: true }, { name: 'Tx/Rx Program', value: 'Tx/Rx', where: 'The same menu.', need: 'choosing programs from here.' },
  ],
  isOwn: () => false, isRequest: () => false, recognise: () => false, neverSend: (raw) => (isMaker(raw) ? NEVER : null),
  describe: (raw) => { if (raw[0] === 0xf0 || (raw[0] & 0xf0) !== 0xb0) return null; const p = LIVE.find((x) => x.cc === raw[1]); return p ? `${P.SECTIONS.find((s) => s.key === p.section).label}: ${p.label}` : null; },
  readFile: (_name, bytes) => { const l = items(F.readFile(u8(bytes))); return l.length ? l : null; },
  files: [{ kind: ID, label: `${NAME} file`, accept: '.lop,.lob', ext: '.lop', identify: (bytes, name) => { const got = F.readFile(u8(bytes)); return got ? { name: got.program ? F.nameOf(got.program) : String(name).replace(/\.[^.]*$/, '') || NAME, notes: got.program ? '1 program' : `${items(got).length} programs in use` } : null; }, patches: (bytes) => items(F.readFile(u8(bytes))) }],
  midiNotes: ['Controller 32 with 0 to 3, then a program change: programs 01-1 to 99-4, four to a number.', 'IFX 2 On is controller 59 (the manual says 58), and the last six effects are in another order than in the manual: Ring Mod 7, PEQ3 8, PEQ5 9, GEQ5 10, Comp 11, Simple Rotary 12.'],
  simulate, objects: [program, settings], _test: { stateOf, simulate, heard, whole },
};
