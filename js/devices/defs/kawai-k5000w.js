// Kawai K5000W: the workstation of the K5000 family. Its singles A, E and F and its combis are the K5000S's (kawai-k5000.js);
// its own are bank B (two PCM sources), a drum kit and 32 drum instruments. Everything here is read from its OS 4.03 and
// checked by running it in an emulator (tools/kawai/check_k5000w.mjs). See docs/devices/kawai-k5000w.md.
//
// Beside the K5000S's messages (F0 40 <channel> <function> 00 0A ...):
//   00 00 0A 00 01 n    request a single of B: only B070-B116 (n 69-115), 254 bytes     01 .. 00 01 00  all 47, without a map
//   00 00 0A 10 00 00   request the drum kit B117, 183 bytes                            (no bulk request)
//   00 00 0A 11 00 n    request an instrument U01-U32, 25 bytes                         01 .. 11 00 00  all 32
//   10 00 0A 00 ..      one parameter of the kit, 10 of the instrument on the unit's Inst Edit page
//
// Found running the program:
//   - its songs, patterns and phrases have no message at all: of all 128 functions and 128 kinds only those above answer
//   - the fixed sounds (G001-G128, B001-B069, the kits B118-B128) cannot be read
//   - a kit needs the channel turned to drums first, a single or combi the channel turned back
//   - a fault of the OS: a single or kit chosen over MIDI while a combi plays writes over byte 3 of the stored kit (131B92h: a table
//     by mode, one mode too short). The kit's old sum still tells what was there; chosen() puts it back. The unit's own buttons
//     do no harm

import { programChoices } from '../generic/program-list.js';
import { splitMessages } from '../../core/midi/native-wire.js';
import { readParam } from '../../core/model/memmap.js';
import {
  COMMON, SOURCE, MULTI, srcAt, waveOf, sum, singleParams, multiParams, effectParams, nameOf, setName, slotName, keyName, NAME_CHARS, SINGLE,
} from './kawai-k5000-params.js';
import * as K from './kawai-k5000.js';
import { GM_NAMES, B_NAMES, KIT_NAMES, B_SELECT, WAVE_USERS, INST_USERS, STANDARD_KIT } from './kawai-k5000w-data.js';
import { k5000wTranslator } from './kawai-k5000w-translate.js';

export const PCM = COMMON + 2 * SOURCE, KIT = 183, INST = 25, NOTES = 64, FIRST_NOTE = 25, INSTS = 32, USER_INST = 254;
const PCMS = 47, FIRST_PCM = 69, WAVES = 341, INST_WAVES = 224;
const { head, isK5000, param, together, byteMessages, effectPlace, plural, NAME, wide } = K;
const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
const two = (n) => String(n).padStart(2, '0');

// ------------------------------------------------------------------ messages
/** Turns the unit's channel to drums, or back: its own way of telling a kit's program number from a single's. */
export function drums(on, ctx) {
  const c = dev(ctx), at = [0x40, 0x10 | (c < 9 ? c + 1 : c === 9 ? 0 : c), 0x15, on ? 1 : 0];
  return [0xf0, 0x41, 0x10, 0x42, 0x12, ...at, (128 - at.reduce((a, v) => a + v, 0) % 128) % 128, 0xf7];
}
const program = (cc, n, ctx) => [[0xb0 | dev(ctx), 0, cc], [0xc0 | dev(ctx), n]];
/** pcm: n counts from B070. A kit is chosen for an instrument too: it is what plays it. */
export function choose(object, bank, n, ctx) {
  if (object === 'kit' || object === 'inst') return [drums(true, ctx), [0xc0 | dev(ctx), 95]];
  return [drums(false, ctx), ...(object === 'pcm' ? program(...B_SELECT[n], ctx) : K.choose(object, bank, n, ctx))];
}
const summed = (d, size) => { const x = Uint8Array.from(d); x[0] = sum(x, 0, size); return x; };
const SIZE = { pcm: PCM, kit: KIT, inst: INST };
/** What comes before a sound's bytes, and what asks for one, or for all of a kind. */
const placeIn = { pcm: (n) => [0, 1, FIRST_PCM + n], kit: () => [0x10], inst: (n) => [0x11, n] };
export function request(object, bank, n, ctx) {
  const at = { pcm: [0, 1, FIRST_PCM + n], kit: [0x10, 0, 0], inst: [0x11, 0, n] }[object];
  return at ? [...head(ctx, 0x00), ...at, 0xf7] : K.request(object, bank, n, ctx);
}
export const requestAll = (object, ctx) => [...head(ctx, 0x01), ...(object === 'pcm' ? [0, 1, 0] : [0x11, 0, 0]), 0xf7];
export const dump = (object, bank, n, d, ctx) => (SIZE[object] ? [...head(ctx, 0x20), ...placeIn[object](n), ...summed(d, SIZE[object]), 0xf7] : K.dump(object, bank, n, d, ctx));
const whole = (object, slot, b) => (b.length === SIZE[object] && b[0] === sum(b, 0, b.length) && b.every((v) => v < 128) ? { object, bank: 0, slot, data: Uint8Array.from(b) } : null);
/** A kit whose byte 3 the OS's fault has written over: with the value its sum tells. Null when that is no value (0-100). */
export function mendKit(b) {
  if (b.length !== KIT) return null;
  const d = Uint8Array.from(b, (v) => v & 127); d[3] = 0; d[3] = (b[0] - sum(d, 0, KIT)) & 127;
  return d[3] <= 100 ? { object: 'kit', bank: 0, slot: 0, data: d } : null;
}
/** Like K.decode, with the W's own kinds. A bank D is the S's and the R's: none of the W's. */
export function decode(raw) {
  if (!isK5000(raw) || raw[3] !== 0x20) return null;
  if (raw[6] === 0x10) return whole('kit', 0, raw.slice(7, -1)) ?? mendKit(raw.slice(7, -1));
  if (raw[6] === 0x11) return raw[7] < INSTS ? whole('inst', raw[7], raw.slice(8, -1)) : null;
  if (raw[6] === 0 && raw[7] === 1) return raw[8] >= FIRST_PCM && raw[8] < FIRST_PCM + PCMS ? whole('pcm', raw[8] - FIRST_PCM, raw.slice(9, -1)) : null;
  return raw[6] === 0 && raw[7] === 2 ? null : K.decode(raw);
}
const several = (object, b) => { const n = SIZE[object], all = range(0, b.length / n).map((i) => whole(object, i, b.slice(i * n, (i + 1) * n))); return all.filter(Boolean); };
export function decodeBank(raw) {
  if (!isK5000(raw) || raw[3] !== 0x21) return null;
  if (raw[6] === 0x11) return raw.length === 8 + INSTS * INST ? several('inst', raw.slice(7, -1)) : null;
  if (raw[6] === 0 && raw[7] === 1) return raw.length === 9 + PCMS * PCM ? several('pcm', raw.slice(8, -1)) : null;
  return raw[6] === 0 && raw[7] === 2 ? null : K.decodeBank(raw);
}

// ------------------------------------------------------------------ the parameters
const list = (texts, first = 0) => texts.map((t, i) => [i + first, t]);
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const around = (top) => ({ min: -top, max: top, bias: 64, format: plus }), upTo = (max) => ({ min: 0, max });
const pan = { min: -63, max: 63, bias: 64, format: (v) => (v ? `${Math.abs(v)}${v < 0 ? 'L' : 'R'}` : '0') };
export const waveText = (v) => `${v + 1}${WAVE_USERS[v] ? ` (in ${WAVE_USERS[v]})` : ''}`;
export const instText = (v) => (v ? v >= USER_INST ? `U${two(v - USER_INST + 1)}` : `${v}${INST_USERS[v] ? ` (${INST_USERS[v]})` : ''}` : 'MUTE');
const WAVE_LIST = range(0, WAVES).map((v) => [v, waveText(v)]);
const INST_LIST = range(0, USER_INST + INSTS).map((v) => [v, instText(v)]);
/** The K5000S's single without what the W has not: the USER knobs and the switches. Their bytes stay as they are. */
const wSingleParams = () => singleParams().filter((p) => !/^User\d$|^Switches$/.test(p.group));
/** What only ADD has (FF Bias and on) is no destination in a single of B, on the unit's page or by message; one stored so is still named. */
const PCM_DESTS = 13;
/** A single of B: the first two sources without ADD. */
function pcmParams() {
  return wSingleParams().filter((p) => !p.kit && (p.src === undefined || p.src < 2) && p.key !== 'sources' && p.label !== 'Wave Type').map((p) => {
    if (/^DEST/.test(p.label) && p.src !== undefined) return { ...p, options: p.options.slice(0, PCM_DESTS), dynamic: (d) => { const v = readParam(d, p), now = p.dynamic?.(d) ?? {}; return v < PCM_DESTS ? now : { ...now, options: [...p.options.slice(0, PCM_DESTS), p.options[v] ?? [v, String(v)]] }; } };
    if (!/wave$/.test(p.key) || !p.label.startsWith('PCM')) return p.key === 'am' ? { ...p, options: p.options.slice(0, 2), dynamic: undefined } : p;
    return {
      ...p, options: WAVE_LIST, help: 'The unit shows only the number. In brackets: a fixed sound of the unit\'s that plays the wave',
      set: (d, v) => { d[srcAt(p.src) + 28] = v >> 7; d[srcAt(p.src) + 29] = v & 127; },
      dynamic: (d) => { const v = waveOf(d, p.src); return v < WAVES ? {} : { options: [...WAVE_LIST, [v, `${v + 1} (of banks A, E and F)`]] }; },
    };
  });
}
export const noteText = (n) => `${n} ${keyName(n)}`;
function kitParams() {
  const out = [{ key: 'vol', section: 'common', group: 'Drum kit', label: 'VOL', offset: 48, ...upTo(127) }, ...effectParams(49)];
  for (let i = 0; i < NOTES; i++) {
    const at = 55 + i * 2, n = FIRST_NOTE + i, o = Math.floor(n / 12);
    out.push({
      key: `n${n}`, note: n, section: 'notes', group: `Notes ${Math.max(FIRST_NOTE, o * 12)}-${Math.min(FIRST_NOTE + NOTES - 1, o * 12 + 11)}`, label: noteText(n), offset: at, options: INST_LIST,
      help: 'The instrument this key plays. In brackets: a fixed kit and the key that plays it there', get: (d) => d[at] << 7 | d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; },
    });
  }
  return out;
}
/** Where a byte of an instrument stands in the unit's parameter message. */
const INST_AT = { 3: [0, 2], 4: [0, 3], 5: [0, 4], 7: [1, 0], 8: [1, 1], 9: [1, 2], 11: [1, 3], 12: [1, 5], 13: [1, 6], 14: [1, 7], 15: [1, 8], 16: [1, 9], 17: [1, 10], 18: [1, 14], 19: [1, 15], 20: [1, 16], 21: [1, 17], 22: [1, 18], 23: [1, 19], 24: [1, 20] };
function instParams() {
  const P = (key, group, label, offset, extra) => ({ key, section: 'inst', group, label, offset, ...extra }), sig = around(63), time = upTo(127);
  return [
    P('path', 'Common', 'Effect Path', 5, { options: list(['1', '2', '3', '4']) }),
    P('group', 'Common', 'EXCL Group', 4, { options: list(['OFF', '1', '2', '3', '4', '5', '6', '7']), help: 'Instruments of one group cut each other off' }),
    P('gate', 'Common', 'Gate', 3, { options: list(['Note Off', ...range(1, 32).map(String)]), help: 'Note Off: it stops with the key' }),
    P('vol', 'Control', 'Volume', 7, time), P('pan', 'Control', 'Pan', 8, pan),
    P('wave', 'DCO', 'PCM Wave No.', 9, { options: range(0, INST_WAVES + 1).map((v) => [v, String(v)]), get: (d) => d[9] << 7 | d[10], set: (d, v) => { d[9] = v >> 7; d[10] = v & 127; }, help: 'The percussion waves: a list of their own. The unit shows only numbers' }),
    P('coarse', 'DCO', 'Coarse', 11, { ...around(24), help: 'Semitones' }), P('fine', 'DCO', 'Fine', 12, sig),
    P('start', 'DCO', 'Env Start LVL', 13, sig), P('patk', 'DCO', 'Env Atk Time', 14, time), P('venv', 'DCO', 'Vel to Env', 15, sig),
    P('cutoff', 'DCF', 'Cutoff', 16, time), P('vcut', 'DCF', 'Velo to Cut', 17, sig),
    P('aatk', 'DCA Envelope', 'Atak T', 18, time), P('adcy', 'DCA Envelope', 'Dcay T', 19, time), P('alev', 'DCA Envelope', 'Dcay L', 20, time), P('arel', 'DCA Envelope', 'Rels T', 21, time),
    P('avl', 'Velocity', 'Vel to Level', 22, upTo(63)), P('ava', 'Velocity', 'Vel to Attack', 23, sig), P('avd', 'Velocity', 'Vel to Dcay T', 24, sig),
  ];
}
/** A combi section's single: every single and kit of the unit. */
const BANK_LETTERS = 'GBAAEF'; // bank codes 0 G, 1 B, 2 A, 4 E, 5 F
const SECTION_SINGLES = {
  values: [0, 1, 2, 4, 5].flatMap((b) => range(b * 128, 128)), label: (v) => slotName(BANK_LETTERS[v >> 7], v & 127), slot: (v) => [v >> 7, v & 127],
};
const fixedName = (b, i) => (b === 0 ? GM_NAMES[i] : b === 1 ? (i < FIRST_PCM ? B_NAMES[i] : i > 116 ? KIT_NAMES[i - 116] : null) : null);
const singlesOf = (ctx) => programChoices(ctx, { ...SECTION_SINGLES, names: { get: (at) => {
  const [b, i] = at.split(':').map(Number), names = ctx?.names || {};
  if (b === 1 && i >= FIRST_PCM && i < 116) return names.pcm?.get(`0:${i - FIRST_PCM}`);
  return fixedName(b, i) ?? (b === 1 ? names.kit?.get('0:0') : names.single?.get(`${{ 2: 0, 4: 3, 5: 4 }[b]}:${i}`));
} } });
const singles = { options: singlesOf(null), dynamic: (_d, ctx) => ({ options: singlesOf(ctx) }) };

const NAME_AT = { kit: 40 };
const kitName = (d) => { let s = ''; for (let i = 0; i < 8; i++) { const c = d[NAME_AT.kit + i]; s += c >= 32 && c < 127 ? String.fromCharCode(c) : ' '; } return s.trimEnd(); };
const setKitName = (d, text) => { const s = String(text ?? '').padEnd(8).slice(0, 8); for (let i = 0; i < 8; i++) d[NAME_AT.kit + i] = NAME_CHARS.includes(s[i]) ? s.charCodeAt(i) : 32; return d; };

export function initPcm() { const d = K.initSingle().slice(0, PCM); for (const s of [0, 1]) d.fill(0, srcAt(s) + 28, srcAt(s) + 30); d[0] = sum(d, 0, PCM); return d; }
export function initKit() {
  const d = new Uint8Array(KIT);
  d.set(K.initSingle().subarray(1, 39), 1); d[39] = 1; setKitName(d, 'INIT'); d.set([127, 2, 0, 64, 2, 0, 64], 48);
  STANDARD_KIT.forEach((v, i) => d.set([v >> 7, v & 127], 55 + i * 2));
  d[0] = sum(d, 0, KIT); return d;
}
export const initInst = () => summed([0, 0, 127, 2, 0, 3, 1, 114, 64, 0, 1, 64, 64, 64, 64, 64, 127, 64, 0, 0, 127, 10, 63, 64, 64], INST);

// ------------------------------------------------------------------ live messages of the kit and of an instrument
function kitByte(d, o, ctx) {
  if (o >= 1 && o < 39) return [param(effectPlace(o), d[o], ctx)];
  if (o >= 40 && o < 49) return [param([0, 0, 0, 0, o - 40], d[o], ctx)];
  if (o >= 49 && o < 55) return [param([0, 0, 0, 0, o - 39], d[o], ctx)];
  const i = (o - 55) >> 1, at = 55 + i * 2;
  return o >= 55 ? [param([0, 1, i, 0, 0], d[at] << 7 | d[at + 1], ctx)] : [];
}
export const kitMessages = (p, _v, d, ctx) => (/^t[0-4]$/.test(p.key) ? range(p.offset, 6).flatMap((o) => kitByte(d, o, ctx)) : kitByte(d, p.offset, ctx));
export const loadKit = (d, ctx) => [...range(40, 15), ...range(0, NOTES).map((i) => 55 + i * 2), ...range(1, 38)].flatMap((o) => kitByte(d, o, ctx));
const instByte = (d, o, ctx) => { const at = INST_AT[o]; return at ? [param([16, at[0], 0, 0, at[1]], o === 9 ? d[9] << 7 | d[10] : d[o], ctx)] : []; };
export const loadInst = (d, ctx) => Object.keys(INST_AT).flatMap((o) => instByte(d, Number(o), ctx));

// ------------------------------------------------------------------ disk files: .KBA (47 singles of B), .KIK (the kit and the 32 instruments)
export function readDisk(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length === PCMS * PCM) { const all = several('pcm', b); return all.length ? all : null; }
  if (b.length === KIT + INSTS * INST) { const kit = whole('kit', 0, b.slice(0, KIT)); return kit ? [kit, ...several('inst', b.slice(KIT))] : null; }
  if (b.length === PCM && whole('pcm', 0, b) && [0, 1].every((s) => waveOf(b, s) < WAVES)) return [{ object: 'pcm', bank: 0, slot: 0, data: Uint8Array.from(b) }];
  return K.readDisk(b);
}

// ------------------------------------------------------------------ what the shared definition needs to know
const WORDS = { single: 'Single', pcm: 'Single', kit: 'Drum kit', inst: 'Instrument', multi: 'Combi' };
const labelOf = (object, bank, i) => ({ single: () => slotName({ 0: 'A', 3: 'E', 4: 'F' }[bank] ?? '?', i), pcm: () => slotName('B', FIRST_PCM + i), kit: () => 'B117', inst: () => `U${two(i + 1)}`, multi: () => `C${two(i + 1)}` })[object]();
const NAMES = { single: nameOf('single'), pcm: nameOf('single'), multi: nameOf('multi'), kit: kitName, inst: (d) => `Wave ${d[9] << 7 | d[10]}` };
const nameIn = (x) => NAMES[x.object](x.data), itemLabel = (x) => `${WORDS[x.object]} ${labelOf(x.object, x.bank, x.slot)}`;
const countText = (all) => ['single', 'pcm', 'multi', 'kit', 'inst'].map((o) => [o, all.filter((x) => x.object === o).length]).filter(([, n]) => n).map(([o, n]) => plural(n, WORDS[o].toLowerCase())).join(', ');
const base = K.k5000Definition({
  name: 'K5000W', word: 'Combi', banks: [[0, 'A'], [3, 'E'], [4, 'F']], choose, singleParams: wSingleParams, multiParams: () => multiParams({ singles, channels: false }), initMulti: initCombi, channels: false, playPage: true, decode, decodeBank, dump, nameIn, itemLabel, countText,
  chosen, readDisk, extensions: ['kaa', 'ka1', 'kca', 'kba', 'kik'], fileBanks: [0],
});
const [single, combi] = base.objects;

const P = { pcm: pcmParams(), kit: kitParams(), inst: instParams() }, INIT = { pcm: initPcm, kit: initKit, inst: initInst };
const TR = k5000wTranslator({ P, INIT, single, nameIn, waveText, instText });

// ------------------------------------------------------------------ demo mode
export function simulator() {
  const unit = K.simulator(), st = unit.state, ctx = () => ({ deviceId: st.channel }), done = (fn) => [[...head(ctx(), fn), 0xf7]];
  const named = (d, text, wave) => { nameSet(d, text); if (wave) [0, 1].forEach((s) => { d[srcAt(s) + 28] = wave >> 7; d[srcAt(s) + 29] = wave & 127; }); return d; }, nameSet = setName('single');
  Object.assign(st, { drums: false, pcms: range(0, PCMS).map((i) => named(initPcm(), ['Brass', 'Strings', 'Soft EP', 'Organ', 'Lead'][i % 5] + (i > 4 ? ` ${Math.floor(i / 5)}` : ''), [130, 112, 14, 18, 330][i % 5])), kit: initKit(), insts: range(0, INSTS).map((i) => { const d = initInst(); d[10] = i + 1; return d; }), kitEdit: null, instEdit: null, cc: 0 });
  st.kitEdit = Uint8Array.from(st.kit); st.instEdit = Uint8Array.from(st.insts[0]);
  st.mem[2] = null;
  const put = (x) => { if (x.object === 'pcm') st.pcms[x.slot] = x.data; else if (x.object === 'kit') st.kit = x.data; else st.insts[x.slot] = x.data; };
  const own = (b) => {
    if (b[0] === 0xf0 && b[1] === 0x41) { st.drums = b[8] === 1; return []; }
    if (b[0] === (0xc0 | st.channel)) {
      if (st.drums) { st.kitOn = b[1] === 95; st.kitEdit = Uint8Array.from(st.kit); return []; }
      st.kitOn = false;
      const i = B_SELECT.findIndex(([cc, n]) => cc === st.cc && n === b[1]);
      if (i >= 0) { st.multi = false; st.edit = K.initSingle(); st.edit.set(st.pcms[i]); return []; }
      return null;
    }
    if (b[0] === (0xb0 | st.channel) && b[1] === 0) { st.cc = b[2]; return null; }
    if (!isK5000(b) || b[2] !== st.channel) return null;
    if (b[3] === 0x60) return [[0xf0, 0x40, st.channel, 0x61, 0, 0x0a, 1, 0xf7]];
    if (b[3] === 0x00 && b[6] === 0 && b[7] === 1) return b[8] >= FIRST_PCM && b[8] < FIRST_PCM + PCMS ? [dump('pcm', 0, b[8] - FIRST_PCM, st.pcms[b[8] - FIRST_PCM], ctx())] : [];
    if (b[3] === 0x00 && b[6] === 0x10) return [dump('kit', 0, 0, st.kit, ctx())];
    if (b[3] === 0x00 && b[6] === 0x11) return b[8] < INSTS ? [dump('inst', 0, b[8], st.insts[b[8]], ctx())] : [];
    if (b[3] === 0x01 && b[6] === 0 && b[7] === 1) return [[...head(ctx(), 0x21), 0, 1, ...st.pcms.flatMap((d) => Array.from(summed(d, PCM))), 0xf7]];
    if (b[3] === 0x01 && b[6] === 0x11) return [[...head(ctx(), 0x21), 0x11, ...st.insts.flatMap((d) => Array.from(summed(d, INST))), 0xf7]];
    if (b[3] === 0x20 && (b[6] === 0x10 || b[6] === 0x11 || (b[6] === 0 && b[7] === 1))) { const x = decode(b); if (!x) return done(0x41); put(x); return done(0x40); }
    if (b[3] === 0x10) { const v = b[11] << 7 | b[12], [a, q, c, , e] = b.slice(6, 11);
      if (a === 0 && q === 0) { st.kitEdit[e < 9 ? 40 + e : 39 + e] = v; return []; }
      if (a === 0) { st.kitEdit.set([v >> 7, v & 127], 55 + c * 2); return []; }
      if (a === 16) { const at = Object.entries(INST_AT).find(([, w]) => w[0] === q && w[1] === e)?.[0]; if (at === '9') st.instEdit.set([v >> 7, v & 127], 9); else if (at) st.instEdit[at] = v; return []; }
      if (a === 3 && st.kitOn) { const x = K.initSingle(); x.set(st.kitEdit.subarray(0, 39)); K.applyParam(x, b.slice(6, 11), v); st.kitEdit.set(x.subarray(1, 39), 1); return []; } }
    return null;
  };
  return { state: st, handle: (raw) => splitMessages(raw).flatMap((m) => { const b = Array.from(m); return own(b) ?? unit.handle(m) ?? []; }) };
}

// ------------------------------------------------------------------ the W's own objects
const state = { pcm: 0, inst: 0 };
const LASTS = 'Stored sounds last until the unit is switched off; SYSTEM > BKUP on it keeps them all.';
const ask = (api, object, i) => api.request(request(object, 0, i, api.ctx), (raw) => { const x = decode(raw); return x?.object === object && x.slot === i; }, (raw) => decode(raw).data);
const askAll = (api, object) => api.g.client.request(Uint8Array.from(requestAll(object, api.ctx)), { match: (_m, raw) => !!decodeBank(raw)?.length && decodeBank(raw)[0].object === object, timeout: object === 'pcm' ? 12000 : 4000 }).then((r) => decodeBank(r.raw ?? r));
/** After a sound was chosen: is the stored kit as it was? If the fault above has struck, the kit goes back whole. Asked twice, so that
 *  no slip on the line is taken for it. */
async function chosen(api, object) {
  if (object === 'multi') return;
  const raw = () => api.request(request('kit', 0, 0, api.ctx), (r) => isK5000(r) && r[3] === 0x20 && r[6] === 0x10, (r) => r.slice(7, -1));
  try {
    const a = await raw();
    if (whole('kit', 0, a)) return;
    const b = await raw(), kit = mendKit(a);
    if (kit && a.every((v, i) => v === b[i])) api.send([dump('kit', 0, 0, kit.data, api.ctx)]);
  } catch { /* no answer: nothing to put back */ }
}
const slotsOf = (object, label, count, bank, note) => ({
  label, banks: [[0, bank]], count, slotLabel: (_b, i) => labelOf(object, 0, i), name: NAMES[object],
  scanBank: async (api, _bank, onName) => { const all = object === 'kit' ? [{ slot: 0, data: await ask(api, 'kit', 0) }] : await askAll(api, object); for (const x of all) onName(x.slot, NAMES[object](x.data)); },
  fetch: async (api, _bank, i) => { const d = await ask(api, object, i); state[object] = i; api.send(choose(object, 0, i, api.ctx)); await chosen(api, object); return d; },
  play: async (api, _bank, i) => { state[object] = i; api.send(choose(object, 0, i, api.ctx)); await chosen(api, object); },
  recall: (_bank, i, ctx) => { state[object] = i; return choose(object, 0, i, ctx); },
  store: (_bank, i, ctx, d) => { state[object] = i; return [dump(object, 0, i, d, ctx)]; },
  note: `${note} ${LASTS}`,
});
const own = (object, last) => ({
  size: SIZE[object], params: P[object], init: INIT[object], name: NAMES[object], cols: 3,
  receive: single.receive, match: (raw) => decode(raw)?.object === object, decode: (raw) => decode(raw).data,
  toSyx: (d, ctx) => dump(object, 0, last, d, ctx), fromSyx: (msgs) => { for (const m of msgs) for (const x of (decode(m) ? [decode(m)] : decodeBank(m)) || []) if (x.object === object) return x.data; return null; },
});
const live = (messages) => (p, v, d, ctx) => together(messages(p, v, d, ctx));
const nameRange = (byte) => (d, ctx, before) => together(range(40, 8).filter((o) => !before || before[o] !== d[o]).flatMap((o) => byte(d, o, ctx)));
const pcm = {
  key: 'pcm', page: 'Single B', icon: '◇', label: 'Single B', ...own('pcm', PCMS - 1), setName: setName('single'),
  sections: [{ key: 'common', label: 'Common' }, { key: 'fx', label: 'Effects' }, { key: 's1', label: 'S1' }, { key: 's2', label: 'S2' }],
  groupInfo: Object.fromEntries(Object.entries(single.groupInfo).filter(([k]) => /^(Pitch|DCF|DCA) Env|^GEQ|^LFO|Modulation$/.test(k))),
  sendParam: live(K.paramMessages),
  nameField: { ...NAME, get: nameOf('single'), set: setName('single'), send: nameRange(byteMessages) },
  sendAll: { label: 'Send to K5000W', title: 'Play it on the K5000W without storing it. Choose a single of B070-B116 and open EDIT on it first', build: (d, ctx) => together(K.loadSingle(d, ctx)) },
  slots: slotsOf('pcm', 'Singles of bank B', PCMS, 'Bank B', 'Edit reads the single and chooses it on the K5000W; an edit there is lost unless written.'),
  note: 'B070 to B116: two PCM sources each. Choose one below to edit it. Changes are heard at once; Store keeps them. The other sounds of B and the GM bank are fixed, and no message reads them.',
  actions: [{ label: 'Init', title: 'Two sources with wave 1, into the editor. Send plays it', run: async (api) => { api.setData(initPcm()); } }],
  toCommon: TR.pcmToCommon, fromCommon: TR.pcmFromCommon,
};
const noteGroups = [...new Set(P.kit.filter((p) => p.note).map((p) => p.group))];
const kit = {
  key: 'kit', page: 'Drum kit', icon: '◍', label: 'Drum kit', ...own('kit', 0), setName: setKitName,
  sections: [{ key: 'common', label: 'Common' }, { key: 'notes', label: 'Instruments' }, { key: 'fx', label: 'Effects' }],
  groupInfo: { GEQ: { envelope: false }, ...Object.fromEntries(noteGroups.map((g) => [g, wide()])) },
  sendParam: live(kitMessages),
  nameField: { ...NAME, get: kitName, set: setKitName, send: nameRange(kitByte) },
  sendAll: { label: 'Send to K5000W', title: 'Play it on the K5000W without storing it. Choose the kit B117 on it first', build: (d, ctx) => together(loadKit(d, ctx)) },
  slots: slotsOf('kit', 'Drum kit', 1, 'Bank B', 'B117 is the one kit that can be changed. Edit reads it and chooses it on the K5000W.'),
  note: 'The user\'s kit B117: an instrument for each key from 25 to 88. U01-U32 are the user\'s own, on the page Instrument. Changes are heard at once; Store keeps them.',
  actions: [{ label: 'Init', title: 'The instruments of the fixed kit B120, into the editor. Send plays them', run: async (api) => { api.setData(initKit()); } }],
  toCommon: TR.kitToCommon, fromCommon: TR.kitFromCommon,
};
const inst = {
  key: 'inst', page: 'Instrument', icon: '◌', label: 'Instrument', ...own('inst', INSTS - 1),
  sections: [{ key: 'inst', label: 'Instrument' }],
  groupInfo: { 'DCA Envelope': { envelope: { times: ['aatk', 'adcy', 'arel'], levels: [1, 'alev', 0], start: 0, sustain: 1 } }, Velocity: { envelope: false }, DCO: { envelope: false } },
  sendParam: live((p, _v, d, ctx) => instByte(d, p.offset, ctx)),
  sendAll: { label: 'Send to K5000W', title: 'Into the instrument that is open on the unit\'s Inst Edit page, without storing it', build: (d, ctx) => together(loadInst(d, ctx)) },
  slots: slotsOf('inst', 'Instruments', INSTS, 'User', 'Edit reads the instrument and chooses the kit B117.'),
  note: 'U01 to U32: drum sounds for the kit B117. Changes are heard after Store, or before it while the unit shows its Inst Edit page: there they go to the instrument that is open.',
  actions: [{ label: 'Init', title: 'A plain instrument with wave 1, into the editor', run: async (api) => { api.setData(initInst()); } }],
  toCommon: TR.instToCommon, fromCommon: TR.instFromCommon,
};

const step = (object, label, extra) => ({
  label, entry: label, bytes: (ctx) => [object === 'kit' ? request('kit', 0, 0, ctx) : requestAll(object, ctx)], accept: (raw) => (object === 'kit' ? decode(raw)?.object === 'kit' : decodeBank(raw)?.[0]?.object === object),
  expect: 1, timeout: 12000, retry: 1, seconds: { pcm: 4, kit: 0.2, inst: 0.4 }[object], ...extra,
});
const [bankA, combis, ...expansion] = base.fullDump;

export default {
  ...base,
  coverage: 'Edits the K5000W\'s singles of banks A, B, E and F, its combis, the drum kit B117 and the instruments U01 to U32: every value of every page, in the unit\'s own words, and their disk files. Changes are heard at once. Songs, patterns, phrases, system settings and the disk are used on the unit: it has no messages for them. Checked with the unit\'s own OS in an emulator.',
  unitSetup: [
    ...base.unitSetup.filter((x) => !['Unit CH', 'Protect', 'EDIT'].includes(x.name)),
    { name: 'Unit CH', value: 'the device ID set here, plus 1', where: 'SYSTEM, F5 (MIDI)', need: 'everything this editor reads and sends.', required: true, more: 'Device ID 0 is channel 1. The letter before the number is the MIDI port.' },
    { name: 'EDIT', value: 'open', where: 'Press EDIT', when: 'before Send to K5000W', need: 'a whole single to arrive complete.', more: 'On its play page the K5000W loses some values of a whole single; single changes are taken there too. Choosing another sound from here closes EDIT.' },
    { name: 'Inst Edit', value: 'open', where: 'With kit B117: EDIT, R1 (Inst Edit)', when: 'while editing an instrument', need: 'hearing an instrument\'s changes at once.', more: 'Without it they are heard after Store. The number beside Inst Edit is the instrument that opens.' },
    { name: 'Protect', value: 'OFF', where: 'SYSTEM, F6 (SYS)', need: 'storing into banks E and F.' },
  ],
  simulate: () => simulator(),
  fullDump: [bankA, step('pcm', 'Bank B'), combis, step('kit', 'Drum kit'), step('inst', 'Instruments'), ...expansion],
  objects: [
    single, pcm,
    { ...combi, params: combi.params.map((p) => (p.group === 'Multi' ? { ...p, group: 'Combi' } : p)), namesFrom: ['single', 'pcm', 'kit'] },
    kit, inst,
  ],
};
/** The unit has no channels for its sections: 0 there, as in its own combis. */
export function initCombi() { const d = K.initMulti(); for (let n = 0; n < 4; n++) d[55 + n * 12 + 11] = 0; return d; }
export { PCMS, FIRST_PCM, SINGLE, MULTI, INST_AT };
