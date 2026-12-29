// Kawai MP10 stage piano (docs/devices/kawai-mp10.md). Read from its operating system (1.07) and checked by running it (tools/kawai/mp7_machine.mjs,
// tests/kawai-mp10-*-emu.test.js), not on hardware.
//
// The unit takes no System Exclusive. With Receive Mode "Section" each of its three sound sections takes eleven settings as controllers and RPN,
// and its sound as a program change, on its own channel; with "Panel" one channel chooses sounds and setups. All else goes as files on a USB memory.
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import * as F from './kawai-mp10-data.js';
import * as P from './kawai-mp10-params.js';
import * as T from './kawai-mp10-translate.js';

const ID = 'kawai-mp10', NAME = 'MP10', FILES = '.km2,.km3,.km4,.km5,.km6', PANEL = 'mp10Panel', LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', VARIATIONS = 6;
const upTo = (n) => Array.from({ length: n }, (_, i) => i), u8 = (d) => Uint8Array.from(d), chan = (ctx, s = 0) => ((ctx?.channel ?? 0) + s) & 15, nowhere = {}, states = new WeakMap(), fileName = (s) => String(s).replace(/[^A-Za-z0-9 _+-]/g, '_').trim() || 'setup';
/** The setups and sounds of the files that were opened, as they are in the file. */
const stateOf = (ctx) => { const k = ctx?.data ?? nowhere; if (!states.has(k)) states.set(k, { setups: null, sounds: null }); return states.get(k); };

// ------------------------------------------------------------------ opening and saving
const pick = (api, accept) => (api.pickFiles ?? pickFiles)(accept, false), save = (api, bytes, name) => (api.download ?? downloadBlob)(bytes, name);
const LISTS = {
  setups: { key: 'setup', all: 3, file: 'AllSetup-000.km3', ends: '.KM3 or .KM4', accept: '.km3,.km4,.km6', per: VARIATIONS, banks: upTo(26).map((b) => [b, `Bank ${LETTERS[b]}`]), place: (n) => `${LETTERS[Math.floor(n / VARIATIONS)]}-${(n % VARIATIONS) + 1}` },
  sounds: { key: 'sound', all: 2, file: 'AllSound-000.km2', ends: '.KM2 or .KM4', accept: '.km2,.km4,.km5', per: F.PER, banks: F.SECTIONS.map((n, b) => [b, n]), place: (n) => `${F.SECTIONS[F.sectionOfTone(n)]} ${(n % F.PER) + 1}` },
};
const openFile = (what) => async (api) => {
  const L = LISTS[what], [f] = await pick(api, L.accept) ?? []; if (!f) return; const got = F.readFile(u8(new Uint8Array(await f.arrayBuffer()))), list = got?.[what];
  if (!list) throw new Error(`${f.name} holds no ${what} of the ${NAME}.`); if (list.length === 1) { api.g.setObjectData(L.key, list[0]); return; }
  for (const k of Object.keys(LISTS)) if (got[k]) { stateOf(api.ctx)[k] = got[k]; for (const e of ['names', 'object']) api.g.emit?.(e, LISTS[k].key); } api.toast?.(`${list.length} ${what} opened. Choose one in the list.`, 'good', 4000);
};
const saveAll = (what) => async (api) => { const l = stateOf(api.ctx)[what]; if (!l) throw new Error(`Open a file with all ${what} first (${LISTS[what].ends}).`); save(api, F.writeFile(LISTS[what].all, l), LISTS[what].file); };
/** A place of the sound memory keeps its own tone and name: only the settings change. A setup keeps the two bytes with the number of its place. */
const placed = (what, d, was, n) => { const o = u8(d); if (what === 'sounds') { F.putTone(o, 0, n); o.set(was.slice(0, 17), 0); } else o.set(was.slice(34, 36), 34); return o; };
const shown = (what, d, n) => (what === 'sounds' ? F.putTone(u8(d), 0, n) : u8(d));
/** Choosing from here. Panel: bank select and program change on one channel. Section: a sound on the channel of its section, no setups. */
const recalls = (panel) => ({ setups: panel ? (b, i, ctx) => { const c = chan(ctx); return [[0xb0 | c, 0, 1], [0xb0 | c, 32, Number(b)], [0xc0 | c, i]]; } : null, sounds: panel ? (b, i, ctx) => { const c = chan(ctx); return [[0xb0 | c, 0, 0], [0xb0 | c, 32, Number(b)], [0xc0 | c, i]]; } : (b, i, ctx) => [[0xc0 | chan(ctx, Number(b)), i]] });
const slots = (what, panel) => {
  const L = LISTS[what], none = `Open a file with all ${what} first (${L.ends})`, go = recalls(panel)[what], at = (b, i) => Number(b) * L.per + i;
  return {
    label: what === 'setups' ? 'Setups' : 'Sounds', banks: L.banks, count: L.per, slotLabel: (b, i) => L.place(at(b, i)), name: F.nameOf, scannable: () => false, writable: (_b, ctx) => !!stateOf(ctx)[what],
    names: (b, ctx) => { const l = stateOf(ctx)[what]; return l ? l.slice(at(b, 0), at(b, L.per)).map(F.nameOf) : what === 'sounds' ? F.TONES.slice(at(b, 0), at(b, L.per)) : null; }, ...(go ? { recall: go } : {}), cannotRead: (_b, _i, ctx) => (stateOf(ctx)[what] ? null : none),
    fetch: async (api, b, i) => { if (go) for (const m of go(b, i, api.ctx)) api.send(m); const l = stateOf(api.ctx)[what]; if (!l) throw new Error(`${none}.`); return shown(what, l[at(b, i)], at(b, i)); },
    store: (b, i, ctx, d) => { const l = stateOf(ctx)[what], n = at(b, i); if (!l) throw new Error(`${none}.`); l[n] = placed(what, d, l[n], n); return []; },
    storeQuestion: (b, i, ctx) => { const n = at(b, i), was = stateOf(ctx)[what]?.[n]; return `Replace ${L.key} ${L.place(n)}${was ? ` (${F.nameOf(was)})` : ''} in the opened file?${what === 'sounds' ? ' The place keeps its own sound; only the settings change.' : ''} The unit is not changed. "Save all ${what}" writes the file.`; },
    note: `No MIDI message stores a ${L.key}. Open the unit's file of all ${what} here, put ${what} into it and load it on the unit again.`,
  };
};
const fileActions = (what, one) => [{ label: 'Open file', sends: false, title: what === 'setups' ? 'A setup (.KM6), all setups (.KM3) or a backup (.KM4) from the USB memory' : 'A sound (.KM5), all sounds (.KM2) or a backup (.KM4) from the USB memory', run: openFile(what) }, one, { label: `Save all ${what}`, sends: false, title: `The opened file with the ${what} you put into it, as a .KM${LISTS[what].all} file`, run: saveAll(what) }];

// ------------------------------------------------------------------ the pages
const nameField = { length: F.NAME_LENGTH, allow: (c) => c >= 32 && c < 127, get: F.nameOf, set: F.putName, help: 'Up to 14 characters: letters, digits and signs' };
const setupParams = P.setupParams(), soundParams = P.soundParams(), noCurve = { 'Live over MIDI': { note: 'These settings are heard at once.' } };
/** The sections that play, each with its sound and the settings it takes over MIDI. */
const live = (d, ctx) => Object.assign([0, 1, 2].filter((s) => d[F.at(s) + 14]).flatMap((s) => P.section(chan(ctx, s), d, F.at(s))), { sendKey: 'setup:sections' });
function sendParam(p, v, d, ctx) {
  const l = p.live; if (!l) return []; const c = chan(ctx, l.s); if (l.tone) return Object.assign(P.section(c, d, F.at(l.s)), { sendKey: `setup:tone${l.s}` }); return Object.assign(P.message(c, l.cc, v), { sendKey: `setup:${p.key}` });
}
const setup = (panel) => ({
  key: 'setup', page: 'Setup', icon: '♪', label: 'Setup', size: F.SETUP, init: () => F.initSetup(), params: setupParams, sections: P.SETUP_SECTIONS, cols: 3, name: F.nameOf, nameField, fetchOnOpen: false, category: () => 'keyboards',
  groupInfo: { ...(panel ? {} : noCurve), Equalizer: { note: 'The curve is a sketch: the unit states the middle frequency only.', eq: { bands: [{ type: 'lowshelf', freq: 100, gain: 'eqLow' }, { type: 'peak', freq: 'eqFreq', gain: 'eqMid' }, { type: 'highshelf', freq: 8000, gain: 'eqHigh' }], range: 9 } } },
  ...(panel ? { notLive: true } : { sendParam, sendAll: { label: 'Send', memory: false, title: 'The sounds of the sections that play, and the settings on the "Live over MIDI" cards', build: live } }),
  note: panel ? `Changes go to the ${NAME} as a file: Save file, then load it from the USB memory.` : `The "Live over MIDI" cards change the ${NAME} at once. All other settings go as a file: Save file, then load it from the USB memory.`,
  actions: [...fileActions('setups', { label: 'Save file', sends: false, title: `This setup as a .KM6 file, for the USB menu of the ${NAME}`, run: async (api) => save(api, F.writeFile(6, [api.data]), `${fileName(F.nameOf(api.data))}.km6`) }), { label: 'Init', sends: false, title: 'One piano, plain settings', run: async (api) => api.setData(F.initSetup()) }],
  toSyx: null, slots: slots('setups', panel), ...T.setups,
});
const sound = (panel) => ({
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: F.SOUND, init: () => F.initSound(), params: soundParams, cols: 3, name: F.nameOf, fetchOnOpen: false, notLive: true,
  ...(panel ? {} : { sendAll: { label: 'Listen', memory: false, title: 'Chooses this sound on the unit and sends the settings it takes over MIDI. Nothing is stored', build: (d, ctx) => P.section(chan(ctx, F.sectionOfTone(F.toneOf(d))), d, 0) } }),
  note: `The 27 sounds of the panel, each with its own settings. A place always plays its own sound.${panel ? '' : ' Listen sends level, pan, tone, tuning, bend range and reverb depth; the rest goes as a file.'}`,
  actions: fileActions('sounds', { label: 'Save file', sends: false, title: `This sound as a .KM5 file, for the USB menu of the ${NAME}`, run: async (api) => save(api, F.writeFile(5, [F.soundAsSetup(api.data)]), `${fileName(F.nameOf(api.data))}.km5`) }),
  toSyx: null, slots: slots('sounds', panel), ...T.sounds,
});

// ------------------------------------------------------------------ demo unit
/** Takes what the unit takes: in Receive Mode "Section" (panel false) or "Panel", on channels 1 to 3. */
function simulate(panel = false) {
  const make = (name, edit) => { const d = F.putName(F.initSetup(), name); edit?.(d); return d; }, put = (d, k, v) => setupParams.find((p) => p.key === k).set(d, v), own = [make('Demo Piano'), make('Demo EP', (d) => { put(d, 'p.on', 0); put(d, 'e.on', 1); }), make('Demo Pno+Str', (d) => { put(d, 's.on', 1); put(d, 's.volume', 70); })];
  const mem = { setups: upTo(F.COUNT).map((i) => own[i] ?? make(`Demo ${LISTS.setups.place(i)}`, (d) => put(d, 'p.tone', i % F.PER))) }; let now = u8(mem.setups[0]); const bank = [0, 0], rpn = [127, 127];
  return {
    mem, now: () => now,
    handle(raw) {
      const [st, a, v] = raw, s = st & 15, kind = st & 0xf0; if (st >= 0xf0) return null;
      if (kind === 0xb0 && (a === 0 || a === 32)) { bank[a ? 1 : 0] = v; return []; } if (s > 2 || (panel && s)) return null;
      if (kind === 0xc0) { if (!panel) { if (a < F.PER) F.putTone(now, F.at(s), s * F.PER + a); } else if (bank[0] === 1) now = u8(mem.setups[bank[1] * VARIATIONS + a] ?? now); else if (bank[1] < 3 && a < F.PER) F.putTone(now, F.at(bank[1]), bank[1] * F.PER + a); return []; }
      if (kind !== 0xb0 || panel) return null; if (a === 101 || a === 100) { rpn[101 - a] = v; return []; }
      const k = a === 6 && rpn[0] === 0 ? P.LIVE_KEYS.find((x) => x[2] === (rpn[1] === 1 ? 'fine' : rpn[1] === 0 ? 'range' : null)) : P.LIVE_KEYS.find((x) => x[2] === a); if (k) { now[F.at(s) + k[1]] = k[2] === 'range' ? Math.min(7, v) : v; F.followKnobs(now, F.at(s), now); } return k ? [] : null;
    },
  };
}

// ------------------------------------------------------------------ the definition
const itemsOf = (got, name = '') => [...(got?.setups ?? []).map((data, i) => ({ object: 'setup', name: F.nameOf(data) || `${name} ${i + 1}`, data })), ...(got?.sounds ?? []).map((d, i, l) => (l.length > 1 ? shown('sounds', d, i) : d)).map((data) => ({ object: 'sound', name: F.nameOf(data), data }))];
const channels = [{ name: 'Piano Ch, E.Piano Ch, SUB Ch', value: 'The channel chosen here, and the two after it', where: 'EDIT, MIDI, "3.Receive".', need: 'live changes: each section has its own channel.', required: true }];
const define = (panel) => ({
  coverage: 'Edits setups and sounds as the files of its USB memory: three sound sections, MIDI section, effects, amp simulator, reverb, equalizer, pedals and knobs. With Receive Mode "Section", sound, level, pan, envelope, filter, tuning, bend range and reverb depth change live. The unit takes no System Exclusive. Checked with its operating system in an emulator, not on hardware.',
  sysex: null, noSysex: true, deviceId: false, identity: false, sds: false, minGap: 5, gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 100 : 0), // a precaution: time to load the sound
  connectOptions: [{ key: PANEL, label: 'Receive Mode is Panel', default: false, reopen: true, line: 'Chooses setups from here; no live changes', more: `Off: the ${NAME} is in Receive Mode "Section" and takes live changes for each section, but no setup choice. On: it is in Receive Mode "Panel" and takes the choice of setups and sounds on its System Channel, but no live changes.` }],
  unitSetup: panel ? [{ name: 'Rcv.Mode', value: 'Panel', where: 'EDIT, MIDI, "3.Receive".', need: 'choosing setups and sounds from here.', required: true }, { name: 'System Channel', value: 'The MIDI channel chosen here', where: 'SYSTEM.', need: 'everything.', required: true }]
    : [{ name: 'Rcv.Mode', value: 'Section', where: 'EDIT, MIDI, "3.Receive".', need: 'live changes. In "Panel" the unit passes over them.', required: true }, ...channels],
  isOwn: () => false, isRequest: () => false, recognise: () => false,
  readFile: (name, bytes) => { const l = itemsOf(F.readFile(u8(bytes)), name); return l.length ? l : null; },
  files: [{ kind: ID, label: `${NAME} file`, accept: FILES, ext: '.km6', identify: (bytes, name) => { const got = F.readFile(u8(bytes)); return got ? { name: String(name).replace(/\.[^.]*$/, '') || NAME, notes: ['setups', 'sounds'].filter((k) => got[k]).map((k) => `${got[k].length} ${got[k].length > 1 ? k : k.slice(0, -1)}`).join(', ') } : null; }, patches: (bytes) => itemsOf(F.readFile(u8(bytes))) }],
  midiNotes: ['Receive Mode "Section": program change 1 to 9 chooses the sound of a section on its channel.', 'Receive Mode "Panel": bank select MSB 0, LSB 0 to 2 chooses a sound of PIANO, E.PIANO or SUB; MSB 1, LSB 0 to 25 with program 1 to 6 a setup of bank A to Z.'],
  simulate: () => simulate(panel), objects: [setup(panel), sound(panel)], _test: { stateOf, simulate },
});
const def = define(false); let other = null;
def.variant = (settings) => (settings?.[PANEL] ? (other ??= define(true)) : null);
export default def;
