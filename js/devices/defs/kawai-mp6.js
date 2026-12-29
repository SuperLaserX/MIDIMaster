// Kawai MP6 stage piano (docs/devices/kawai-mp6.md). Read from its operating system (1.13) and checked by running it (tools/kawai/mp7_machine.mjs,
// tests/kawai-mp6*-emu.test.js), not on hardware. Settings, lists and translator are shared with the MP5: kawai-mp-data.js, kawai-mp-params.js.
//
// The unit sends nothing and answers nothing. It takes the setup that plays (528 bytes) at any time, so each change goes out as the whole setup.
// Its stored setups and sounds come and go as files on a USB memory only.
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import * as F from './kawai-mp-data.js';
import * as P from './kawai-mp-params.js';
import * as T from './kawai-mp-translate.js';

const KIND = 'mp6', NAME = 'MP6', ID = 'kawai-mp6', COUNT = 256, PER = 32, TONE = F.INT(0, KIND), PLACE = 80, HEAD = 16, FLASH = 0x10000, FILES = '.km0,.km2,.km3,.km4,.km5,.km6';
const upTo = (n) => Array.from({ length: n }, (_, i) => i), u8 = (d) => Uint8Array.from(d), chan = (ctx) => (ctx?.channel ?? 0) & 15, nowhere = {}, states = new WeakMap();
/** The setups and sounds of the files that were opened, as they are in the file. */
const stateOf = (ctx) => { const k = ctx?.data ?? nowhere; if (!states.has(k)) states.set(k, { setups: null, sounds: null }); return states.get(k); };
const placeOf = (i) => `${(i >> 5) + 1}-${((i >> 2) & 7) + 1}-${'ABCD'[i & 3]}`, fileName = (s) => String(s).replace(/[^A-Za-z0-9 _+-]/g, '_').trim() || 'setup';

// ------------------------------------------------------------------ files on the USB memory
//   16 bytes: "hKM", the kind of file as a digit, FF 7F 7F "MP6" and the version; then the data:
//   0 the setup that plays, 5 one sound (in a setup), 6 one setup: 528 bytes. 2 all sounds: 256 x 76. 3 all setups: 256 x 528.
//   4 backup: three blocks of flash memory with 80, 80 and 96 setups; 128 sounds after the setups of the first and of the second.
const header = (what) => [0x68, 0x4b, 0x4d, 0x30 + what, 0xff, 0x7f, 0x7f, ...[...'MP6V1.13 '].map((c) => c.charCodeAt(0))];
export function readFile6(b) {
  if (b.length <= HEAD || header(0).slice(0, 10).some((x, i) => i !== 3 && b[i] !== x)) return null; const what = b[3] - 0x30, S = F.SETUP6, N = F.SOUND6;
  const list = (n, size, at) => (b.length >= HEAD + at + n * size ? upTo(n).map((i) => u8(b.subarray(HEAD + at + i * size, HEAD + at + (i + 1) * size))) : null);
  if (what === 0 || what === 6) { const setups = list(1, S, 0); return setups && { what, setups }; }
  if (what === 5) { const l = list(1, S, 0); return l && { what, sounds: [asSound(l[0])] }; }
  if (what === 2) { const sounds = list(COUNT, N, 0); return sounds && { what, sounds }; } if (what === 3) { const setups = list(COUNT, S, 0); return setups && { what, setups }; }
  if (what === 4 && b.length >= HEAD + 3 * FLASH) return { what, setups: [80, 80, 96].flatMap((n, k) => list(n, S, k * FLASH)), sounds: [0, 1].flatMap((k) => list(128, N, k * FLASH + 80 * S)) }; return null;
}
export const writeFile6 = (what, list) => { const size = list[0].length, out = new Uint8Array(HEAD + list.length * size); out.set(header(what)); list.forEach((d, i) => out.set(d, HEAD + i * size)); return out; };
/** The sound in zone 1 of a setup, as the unit takes it from a file of one sound. */
function asSound(d) { const s = F.initSound(KIND); s.set(d.slice(36, 38), 1); s.set(d.slice(38, 42), 3); s.set(d.slice(TONE, TONE + 67), 8); return s; }
/** A setup of a file for a page: byte 80 is the number of its place in the unit, which can be above 127 and so cannot go over MIDI. */
const forPage = (d) => { const o = u8(d); if (o[PLACE] > 127) o[PLACE] = 0; return o; };
/** Each place of the sound memory plays its own tone: the unit passes over the tone of a stored sound, and its own files hold other ones for a few. */
const voiced = (d, i) => { const o = u8(d), t = F.PANEL.mp6[i]; o.set([t >> 7, t & 127], 8); return o; };
const placed = (d, i) => { const o = u8(d); o[PLACE] = i; return o; };

// ------------------------------------------------------------------ messages
/** The first sound of a setup, chosen as on the panel. A setup alone does not switch the tone wheels of the T.Wheel sounds on. */
function choose(d, ctx) { const i = F.PANEL.mp6.indexOf(d[TONE] * 128 + d[TONE + 1]), c = chan(ctx); return i < 0 ? [] : [[0xb0 | c, 0, 0], [0xb0 | c, 32, i >> 7], [0xc0 | c, i & 127]]; }
const dump = (d, ctx) => F.buildSetup(KIND, forPage(d), chan(ctx));
const whole = (d, ctx) => Object.assign([...choose(d, ctx), dump(d, ctx)], { sendKey: 'setup:sound' });
const recall = (what) => (b, i, ctx) => { const n = Number(b) * PER + i, c = chan(ctx); return [[0xb0 | c, 0, 0], [0xb0 | c, 32, (what === 'setups' ? 2 : 0) + (n >> 7)], [0xc0 | c, n & 127]]; };

// ------------------------------------------------------------------ opening and saving
const pick = (api, accept) => (api.pickFiles ?? pickFiles)(accept, false), save = (api, bytes, name) => (api.download ?? downloadBlob)(bytes, name);
const LISTS = { setups: { key: 'setup', all: 3, file: 'AllSetup-000.km3', ends: '.KM3 or .KM4', accept: '.km0,.km3,.km4,.km6' }, sounds: { key: 'sound', all: 2, file: 'AllSound-000.km2', ends: '.KM2 or .KM4', accept: '.km2,.km4,.km5' } };
const openFile = (what) => async (api) => {
  const L = LISTS[what], [f] = await pick(api, L.accept) ?? []; if (!f) return; const got = readFile6(u8(new Uint8Array(await f.arrayBuffer()))), list = got?.[what];
  if (!list) throw new Error(`${f.name} holds no ${what} of the ${NAME}.`); if (list.length === 1) { api.g.setObjectData(L.key, what === 'setups' ? forPage(list[0]) : list[0]); return; }
  for (const k of Object.keys(LISTS)) if (got[k]) { stateOf(api.ctx)[k] = got[k]; for (const e of ['names', 'object']) api.g.emit?.(e, LISTS[k].key); } api.toast?.(`${list.length} ${what} opened. Choose one in the list.`, 'good', 4000);
};
const saveAll = (what) => async (api) => { const l = stateOf(api.ctx)[what]; if (!l) throw new Error(`Open a file with all ${what} first (${LISTS[what].ends}).`); save(api, writeFile6(LISTS[what].all, l), LISTS[what].file); };
const shown = (what, d, i) => (what === 'setups' ? forPage(d) : voiced(d, i));
const slots = (what, name) => {
  const L = LISTS[what], none = `Open a file with all ${what} first (${L.ends})`, go = recall(what);
  return {
    label: what === 'setups' ? 'Setups' : 'Sounds', banks: upTo(8).map((b) => [b, `Bank ${b + 1}`]), count: PER, slotLabel: (b, i) => placeOf(Number(b) * PER + i), name, scannable: () => false, writable: (_b, ctx) => !!stateOf(ctx)[what],
    names: (b, ctx) => { const l = stateOf(ctx)[what]; return l ? l.map((d, i) => name(shown(what, d, i))).slice(Number(b) * PER, (Number(b) + 1) * PER) : null; }, recall: go, cannotRead: (_b, _i, ctx) => (stateOf(ctx)[what] ? null : none),
    fetch: async (api, b, i) => { for (const m of go(b, i, api.ctx)) api.send(m); const l = stateOf(api.ctx)[what]; if (!l) throw new Error(`${none}.`); const n = Number(b) * PER + i; return shown(what, l[n], n); },
    store: (b, i, ctx, d) => { const l = stateOf(ctx)[what], n = Number(b) * PER + i; if (!l) throw new Error(`${none}.`); const o = what === 'setups' ? placed(d, n) : u8(d); if (what === 'sounds') o.set(l[n].slice(8, 10), 8); l[n] = o; return []; },
    storeQuestion: (b, i, ctx) => { const n = Number(b) * PER + i, was = stateOf(ctx)[what]?.[n]; return `Replace ${L.key} ${placeOf(n)}${was ? ` (${name(shown(what, was, n))})` : ''} in the opened file?${what === 'sounds' ? ` The place keeps its own tone, ${F.toneName(KIND, F.PANEL.mp6[n])}; only the settings change.` : ''} The unit is not changed. "Save all ${what}" writes the file.`; },
    note: `No MIDI message stores a ${L.key}. Press STORE on the ${NAME}, or open its file of all ${what} here, put ${what} into it and load it on the unit again.`,
  };
};
const fileActions = (what, one) => [{ label: 'Open file', sends: false, title: what === 'setups' ? 'A setup (.KM6), all setups (.KM3) or a backup (.KM4) from the USB memory' : 'A sound (.KM5), all sounds (.KM2) or a backup (.KM4) from the USB memory', run: openFile(what) }, one, { label: `Save all ${what}`, sends: false, title: `The opened file with the ${what} you put into it, as a .KM${LISTS[what].all} file`, run: saveAll(what) }];

// ------------------------------------------------------------------ the pages
const nameField = { length: F.NAME_LENGTH, allow: (c) => c >= 32 && c < 127, get: F.nameOf, set: F.putName, help: 'Up to 14 characters: letters, digits and signs' };
const soundName = (d) => T.soundName(d, KIND), sounds = T.soundTranslator(KIND), noCurve = { Tone: { envelope: false }, Drawbars: { note: 'The stops of the tone wheel organs (T.Wheel sounds).' } };
const setup = {
  key: 'setup', page: 'Setup', icon: '♪', label: 'Setup', size: F.SETUP6, init: () => F.initSetup(KIND), params: P.setupParams(KIND), sections: P.SETUP_SECTIONS, cols: 3, name: F.nameOf, nameField, fetchOnOpen: false, category: () => 'keyboards',
  groupInfo: { ...noCurve, Equalizer: { note: 'The curve is a sketch: the unit states the middle frequency only.', eq: { bands: [{ type: 'lowshelf', freq: 100, gain: 'eq0' }, { type: 'peak', freq: 'eqFreq', gain: 'eq1' }, { type: 'highshelf', freq: 8000, gain: 'eq3' }], range: 9 } } },
  receive: (raw) => (F.isOwn(KIND, raw) ? F.dumpsOf(KIND, [raw])[0]?.list[0] ?? null : null),
  sendParam: (p, _v, d, ctx) => (p.key === 'tempo' ? [] : p.key === 'z1.tone' ? whole(d, ctx) : Object.assign([dump(d, ctx)], { sendKey: 'setup' })),
  sendAll: { label: 'Send', memory: false, title: 'To the setup that plays. Press STORE on the unit to keep it', build: whole },
  note: `Changes are heard at once. To keep them, press STORE on the ${NAME}. It cannot be read over MIDI: open its files here.`,
  actions: [...fileActions('setups', { label: 'Save file', sends: false, title: `This setup as a .KM6 file, for the USB menu of the ${NAME}`, run: async (api) => save(api, writeFile6(6, [forPage(api.data)]), `${fileName(F.nameOf(api.data))}.km6`) }), { label: 'Init', title: 'One piano in zone 1', run: async (api) => api.setData(F.initSetup(KIND)) }],
  toSyx: dump, fromSyx: (msgs) => F.dumpsOf(KIND, msgs)[0]?.list[0] ?? null, slots: slots('setups', F.nameOf), toCommon: T.setupToCommon(KIND), fromCommon: T.setupFromCommon(KIND),
};
const listen = (d, ctx) => whole(P.soundAsSetup(d, KIND), ctx);
const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: F.SOUND6, init: () => F.initSound(KIND), params: P.soundParams(KIND), cols: 3, name: soundName, fetchOnOpen: false, notLive: true, groupInfo: noCurve,
  sendAll: { label: 'Listen', memory: false, title: 'Plays this sound as zone 1 of the setup in the unit. Nothing is stored', build: listen },
  note: 'The 256 sounds of the panel, each with its own settings. A place always plays its own tone. Listen plays the sound without storing it.',
  actions: fileActions('sounds', { label: 'Save file', sends: false, title: `This sound as a .KM5 file, for the USB menu of the ${NAME}`, run: async (api) => save(api, writeFile6(5, [P.soundAsSetup(api.data, KIND)]), `${fileName(soundName(api.data))}.km5`) }),
  toSyx: (d, ctx) => dump(P.soundAsSetup(d, KIND), ctx), fromSyx: () => null, slots: slots('sounds', soundName), ...sounds,
};

// ------------------------------------------------------------------ demo unit
function simulate() {
  const make = (name, edit) => { const d = F.putName(F.initSetup(KIND), name); edit?.(d); return d; }, put = (d, k, v) => { const p = setup.params.find((x) => x.key === k); if (p.set) p.set(d, v); else d[p.offset] = v; }, tones = F.PANEL.mp6;
  const own = [make('Demo Piano'), make('Demo Pno+Str', (d) => { put(d, 'z2.on', 1); put(d, 'z2.tone', 128); put(d, 'z2.volume', 70); }), make('Demo Organ', (d) => put(d, 'z1.tone', 84))];
  const mem = { setups: upTo(COUNT).map((i) => own[i] ?? make(`Demo ${placeOf(i)}`, (d) => put(d, 'z1.tone', tones[i]))) }; let now = u8(mem.setups[0]), bank = 0;
  return {
    mem, now: () => now,
    handle(raw) {
      const m = Array.from(raw); if (m[0] === 0xf0) { const r = F.dumpsOf(KIND, [m])[0]; if (!r) return null; now = u8(r.list[0]); return []; }
      if ((m[0] & 0xf0) === 0xb0 && m[1] === 32) { bank = m[2]; return []; }
      if ((m[0] & 0xf0) === 0xc0) { if (bank > 1) now = u8(mem.setups[(bank - 2) * 128 + m[1]] ?? now); else put(now, 'z1.tone', tones[bank * 128 + m[1]]); return []; } return null;
    },
  };
}

// ------------------------------------------------------------------ the definition
const itemsOf = (got, name = '') => [...(got?.setups ?? []).map((d, i) => ({ object: 'setup', name: F.nameOf(d) || `${name} ${i + 1}`, data: forPage(d) })), ...(got?.sounds ?? []).map((d, i, l) => (l.length > 1 ? voiced(d, i) : d)).map((data) => ({ object: 'sound', name: soundName(data), data }))];
export default {
  coverage: 'Edits the setup that plays, live: four zones with sounds, key ranges, tone, effects, pedals and MIDI OUT; amp simulator, drawbars and metronome; the 256 sounds. The unit sends nothing over MIDI: setups and sounds are opened and saved as its USB files. SYSTEM settings have no MIDI message. Checked with its operating system in an emulator, not on hardware.',
  sysex: { manufacturer: [F.MAKER], deviceIdDefault: 0 }, deviceId: false, identity: false, minGap: 5, 
  // a precaution: time for the unit to load the sound before the setup comes, also over USB
  gapAfter: (b) => (b[0] === 0xf0 ? 40 : (b[0] & 0xf0) === 0xc0 ? 100 : 0),
  unitSetup: [
    { name: 'System Channel', value: 'The MIDI channel selected here', where: 'SYSTEM, MENU to "System Ch".', need: 'everything: setups on another channel give "Sys.Ch Error".', required: true },
    { name: 'Receive Mode', value: 'Panel', where: 'SYSTEM, MENU to "Rcv Mode".', need: 'choosing setups and sounds from here.' },
  ],
  isOwn: (raw) => F.isOwn(KIND, raw), isRequest: () => false, recognise: (raw) => F.isOwn(KIND, raw), describe: (raw) => { const r = F.dumpsOf(KIND, [raw])[0]; return r ? `Setup: ${F.nameOf(r.list[0])}` : null; },
  libraryItems: (msgs) => F.dumpsOf(KIND, msgs).map(({ list: [data] }, k) => ({ key: `now${k}`, label: 'Setup', name: F.nameOf(data), object: 'setup', data, msgs: [F.buildSetup(KIND, data)] })),
  tidySend: (msgs, ctx) => msgs.map((m) => { if (!F.isOwn(KIND, m)) return m; const o = Array.from(m); o[2] = chan(ctx); return o; }),
  /** The unit also takes all setups or sounds of an MP5: that would replace all of its own. */
  skipOnSend: (raw) => (raw[0] !== 0xf0 || raw[1] !== F.MAKER || F.isOwn(KIND, raw) ? null : `not a setup of the ${NAME}`),
  readFile: (name, bytes) => { const l = itemsOf(readFile6(u8(bytes)), name); return l.length ? l : null; },
  files: [{ kind: ID, label: `${NAME} file`, accept: FILES, ext: '.km6', identify: (bytes, name) => { const got = readFile6(u8(bytes)); return got ? { name: String(name).replace(/\.[^.]*$/, '') || NAME, notes: ['setups', 'sounds'].filter((k) => got[k]).map((k) => `${got[k].length} ${got[k].length > 1 ? k : k.slice(0, -1)}`).join(', ') } : null; }, patches: (bytes) => itemsOf(readFile6(u8(bytes))) }],
  midiNotes: ['Bank select LSB 0 and 1 with a program change choose a sound, 2 and 3 a setup.', `The ${NAME} takes a whole setup in about 0.2 seconds, so changes made here follow each other closely.`],
  simulate, objects: [setup, sound], _test: { stateOf, readFile6, writeFile6, asSound },
};
