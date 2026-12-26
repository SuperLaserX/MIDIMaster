// Gallien-Krueger 100MPL (OS 1.2E), a MIDI guitar preamp: the editor from its own OS; see docs/devices/gk-100mpl.md.
//
// A program is 44 bytes. SysEx writes the 100 stored programs, the program change map, the controller maps, the program lists and the settings, and
// reads the edit buffer and the tables. Program 100 of the write message is the edit buffer itself, which no manual tells; that makes live editing work.
import { emptyReport } from '../../core/mainlib/common.js';
import { ccName } from '../../core/music.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { partsDump } from '../generic/partsdump.js';
import { programChoices, programList } from '../generic/program-list.js';

export const UNIT = '100MPL', N = 100, SIZE = 44, NAME = 12, EDIT = 100, MAPS = 4, CCS = 29, ROW = 30, LISTS = 4, STEPS = 30, LIST = STEPS + 1, CHANGES = 128, SET = 6;
export const F = { tone: 0, eq: 4, gain: 11, ratio: 12, volume: 13, sustain: 14, rate: 15, depth: 16, delay: 17, trem: 18, aux: 19, threshold: 21, shape: 22, out: 23, flags: 29, more: 30, name: 31, end: 43 };
export const FLAG = { chorusOff: 1, loopOut: 2, nr: 4, od: 0x20, voice: 0x38, ext1: 0x40, ext2: 0x80 }, RND = 0x10;
export const S = { channel: 0, step: 1, foot: 2, map: 3, ext1: 4, ext2: 5 };
const HEAD = [0xf0, 0x00, 0x00, 0x39, 0x01], range = (n) => Array.from({ length: n }, (_, i) => i), chOf = (ctx) => (ctx?.channel ?? 0) & 15, clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
export const two = (n) => String(n).padStart(2, '0');

// ------------------------------------------------------------------ a program
const TOP = { [F.gain]: 50, [F.ratio]: 25, [F.volume]: 99, [F.sustain]: 25, [F.rate]: 50, [F.depth]: 50, [F.delay]: 50, [F.trem]: 25, [F.aux]: 50, [F.aux + 1]: 50, [F.threshold]: 25, [F.shape]: 25 };
export const signed = (v) => (v > 127 ? v - 256 : v);
/** A program with only values the unit has. The places that were never stored hold what was in the memory by chance, so what comes in goes through here. */
export function clean(d0) {
  const d = Uint8Array.from(d0); for (let i = 0; i < F.gain; i++) { const v = signed(d[i]); if (Math.abs(v) > 12) d[i] = Math.sign(v) * (Math.abs(v) % 13); }
  for (const [i, top] of Object.entries(TOP)) if (d[i] > top) d[i] = top; for (let i = 0; i < 3; i++) { if (d[F.out + 2 * i] > 16) d[F.out + 2 * i] = 0; d[F.out + 2 * i + 1] &= 127; }
  if (!(d[F.flags] & FLAG.od)) d[F.flags] &= ~FLAG.voice; if (d[F.flags] & FLAG.chorusOff) d[F.more] &= ~RND; for (let i = F.name; i < F.end; i++) if (d[i] < 32 || d[i] > 126) d[i] = 32; d[F.end] = 0; return d;
}
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(F.name, F.end), (v) => (v < 32 || v > 126 ? 32 : v))).trim();
const rawName = (d) => String.fromCharCode(...Array.from(d.slice(F.name, F.end), (v) => (v < 32 || v > 126 ? 32 : v))).trimEnd();
export const setName = (d, t) => { d.set(Array.from(String(t ?? '').padEnd(NAME).slice(0, NAME), (c) => { const v = c.charCodeAt(0); return v < 32 || v > 126 ? 32 : v; }), F.name); return d; };
export const initProgram = (name = 'Init') => { const d = new Uint8Array(SIZE); d.set([25, 0, 50], F.gain); d.set([25, 20], F.rate); d[F.flags] = FLAG.chorusOff | FLAG.loopOut; return setName(d, name); };
export const VOICES = ['Clean', 'Overdrive 1', 'Overdrive 2', 'Overdrive 3', 'Overdrive 4'];
export const voiceOf = (d) => { const v = d[F.flags]; return v & FLAG.od ? 1 + (v & 0x10 ? 2 : 0) + (v & 8 ? 1 : 0) : 0; };
export const setVoice = (d, v) => { d[F.flags] = (d[F.flags] & ~FLAG.voice) | (v ? FLAG.od | (v > 2 ? 0x10 : 0) | (v === 2 || v === 4 ? 8 : 0) : 0); return d; };
/** 0 off, 1 triangle, 2 random. */
export const chorusOf = (d) => (d[F.flags] & FLAG.chorusOff ? 0 : d[F.more] & RND ? 2 : 1);
// the unit clears the shape bit when it loads a program with the chorus off
const setChorus = (d, v) => { d[F.flags] = v ? d[F.flags] & ~FLAG.chorusOff : d[F.flags] | FLAG.chorusOff; d[F.more] = v === 2 ? d[F.more] | RND : d[F.more] & ~RND; return d; };

// ------------------------------------------------------------------ messages
/** The tables: the command that writes each, the one after it asks for it. */
export const TABLE = { map: { op: 2, size: CHANGES, label: 'program change map' }, ctl: { op: 4, size: MAPS * ROW, label: 'controller maps' }, lists: { op: 6, size: LISTS * LIST, label: 'program lists' }, setup: { op: 12, size: SET, label: 'settings' } };
const KEYS = Object.keys(TABLE), nibbles = (d) => Array.from(d).flatMap((v) => [v & 15, v >> 4]), bytesOf = (a) => Uint8Array.from({ length: a.length >> 1 }, (_, i) => a[2 * i] | a[2 * i + 1] << 4), sumOf = (a) => a.reduce((n, v) => n + v, 0) & 127;
export const msg = (op, data = []) => Uint8Array.from([...HEAD, op, ...data, 0xf7]);
export const oneMessage = (n, d) => { const a = [n, ...nibbles(d)]; return msg(0, [...a, sumOf(a)]); };
export const tableMessage = (key, d) => { const a = nibbles(d); return msg(TABLE[key].op, [...a, sumOf(a)]); };
/** The first bytes of a table: the unit keeps the rest. */
export const partMessage = (key, d) => msg(TABLE[key].op, nibbles(d));
export const askProgram = (n) => msg(1, [n]), askTable = (key) => msg(TABLE[key].op + 1);
/** The tables with only values the unit can use: a program number above 99 would load a sound from other memory. */
export const cleanTable = (key, d0) => Uint8Array.from(d0, (v, i) => {
  if (key === 'map') return v % N; if (key === 'ctl') return v < CCS ? v : CCS - 1; if (key === 'lists') return i % LIST === STEPS ? clampTo(v, 2, STEPS) : v % N;
  return i === S.channel ? Math.min(v, 17) : i === S.step ? v & 127 : i === S.foot ? (v > 5 ? 0 : v) : v ? 1 : 0;
});
export const isOurs = (b) => b?.length > 6 && HEAD.every((v, i) => b[i] === v) && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
/** {what: edit, one, table, part, ask, broken, other; n, key, data} */
export function parse(raw) {
  if (!isOurs(raw)) return null; const op = raw[5], a = Array.from(raw.slice(6, -1)), key = KEYS.find((k) => TABLE[k].op === (op & ~1)), low = (x) => x.every((v) => v < 16), broken = { op, what: 'broken' };
  if (op === 1) return a.length === 1 && a[0] <= EDIT ? { op, what: 'ask', n: a[0] } : broken; if (key && op & 1) return a.length ? broken : { op, what: 'ask', key };
  if (op === 0) return a.length === 2 + 2 * SIZE && a[0] <= EDIT && low(a.slice(1, -1)) && sumOf(a.slice(0, -1)) === a.at(-1) ? { op, what: a[0] === EDIT ? 'edit' : 'one', n: a[0], data: bytesOf(a.slice(1, -1)) } : broken; // a number above 100 would write over the tables
  if (key) { const { size } = TABLE[key]; if (a.length === 2 * size + 1 && low(a.slice(0, -1)) && sumOf(a.slice(0, -1)) === a.at(-1)) return { op, what: 'table', key, data: bytesOf(a.slice(0, -1)) }; return a.length && !(a.length & 1) && a.length < 2 * size && low(a) ? { op, what: 'part', key, data: bytesOf(a) } : broken; }
  return { op, what: 'other' };
}
/** Why a message from a file stays out. */
const refused = (raw) => { const m = parse(raw); return m?.what === 'broken' ? 'message(s) that are damaged' : m?.what === 'part' ? 'message(s) with only a part of a table' : m?.what === 'other' ? 'message(s) for a remote control' : null; };

// ------------------------------------------------------------------ what the editor knows of the unit, for one connection
export const unit = { target: 0, map: null, setup: null, undo: [], lent: { map: false, setup: false } };
let session; const watched = new WeakSet(), forget = () => { unit.map = null; unit.setup = null; unit.undo = []; unit.lent = { map: false, setup: false }; };
const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } return unit; };
/** While the first two entries of the map are lent, the second is 100, which the unit itself never stores: so an interrupted change is always seen. */
const lentIn = (map) => map[0] === EDIT || map[1] === EDIT;
/** The true values of what a change lends, kept in the browser before the first message goes out: they outlive a lost connection and a restart. */
const KEPT = 'midimaster.gk-100mpl.lent';
const keepTrue = () => { try { globalThis.localStorage?.setItem(KEPT, JSON.stringify({ map: Array.from(unit.map.slice(0, 2)), on: unit.setup[S.map] })); } catch { /* not kept: ready() says what to check */ } };
const keptTrue = () => { try { const k = JSON.parse(globalThis.localStorage?.getItem(KEPT) ?? 'null'); return Array.isArray(k?.map) && k.map.length === 2 && k.map.every((v) => Number.isInteger(v) && v >= 0 && v < N) && (k.on === 0 || k.on === 1) ? k : null; } catch { return null; } };
/** Take in what the unit sends and what goes out to it. */
export function seen(raw) { const m = parse(raw); if (m?.what === 'table') { if (m.key === 'map' && !lentIn(m.data)) unit.map = m.data; if (m.key === 'setup') unit.setup = m.data; } if (m?.what === 'part') { if (m.key === 'map' && unit.map) unit.lent.map = lentIn(m.data); if (m.key === 'setup' && unit.setup) unit.lent.setup = m.data[S.map] !== unit.setup[S.map]; } return m; }
const settingsWith = (on) => { const s = Uint8Array.from(unit.setup.slice(0, S.map + 1)); s[S.map] = on; return partMessage('setup', s); };
// the map goes last: its mark stays until everything else is back
const giveBack = () => [...(unit.lent.setup ? [settingsWith(unit.setup[S.map])] : []), ...(unit.lent.map ? [partMessage('map', unit.map.slice(0, 2))] : [])];
function watch(g) {
  if (!g?.transport?.on || watched.has(g)) return; watched.add(g); const off = g.transport.on('connection', forget), lost = g.transport.on('traffic', (e) => { if (e?.data?.[0] === 0xf0) seen(e.data); });
  const stopped = g.on?.('stopped', () => { for (const m of giveBack()) g.client.send(m).catch?.(() => {}); }); g.on?.('destroyed', () => { forget(); off?.(); lost?.(); stopped?.(); });
}
const NO_ANSWER = `No answer. Connect both MIDI cables, and switch the ${UNIT} on. If "Checksum Error" is on its display, press a key.`;
/** Ask, up to three times: while the unit writes its display after an answer, it forgets a new request. */
async function ask(api, bytes, ok) {
  same(api.ctx); watch(api.g);
  for (let k = 0; k < 3; k++) { try { const r = await api.g.client.request(bytes, { match: (_m, raw) => { const m = parse(raw); return !!m && ok(m); }, timeout: 1300 }); return seen(r.raw ?? r); } catch { /* once more */ } }
  throw new Error(NO_ANSWER);
}
export const readTable = async (api, key) => Uint8Array.from((await ask(api, askTable(key), (m) => m.what === 'table' && m.key === key)).data);
export const readEdit = async (api) => clean((await ask(api, askProgram(EDIT), (m) => m.what === 'edit')).data);
/** The program change map and the settings, once for each connection: loading and live changes need them. */
export async function ready(api) {
  same(api.ctx); if (!unit.setup) await readTable(api, 'setup');
  if (unit.map) return; const m = await readTable(api, 'map'); if (!lentIn(m)) { unit.map = m; return; }
  const k = keptTrue(); m.set(k ? k.map : [0, 1]);
  if (k && unit.setup[S.map] !== k.on) { await api.g.client.send(settingsWith(k.on)); unit.setup[S.map] = k.on; } await api.g.client.send(partMessage('map', m.slice(0, 2))); unit.map = m; unit.lent = { map: false, setup: false };
  api.toast?.(k ? `The last change was interrupted. The editor put the PC map back: PC 0 loads program ${two(m[0])}, PC 1 loads program ${two(m[1])}, PC map is ${k.on ? 'on' : 'off'}.` : 'The last change was interrupted, and this browser does not have the values that were there. PC 0 loads program 00 and PC 1 loads program 01 now. Check the PC map, and PC map on the Settings page.', k ? 'good' : 'warn', 15000);
}
const CHANNEL_OFF = `The MIDI channel of the ${UNIT} is off. Set RECEIVE CH on the unit, or here on the Settings page.`;
/** The program change that the unit hears: its own channel, or the editor's when it hears all. */
const change = (ctx, n) => { const c = unit.setup[S.channel]; if (!c) throw new Error(CHANNEL_OFF); return Uint8Array.from([0xc0 | (c > 16 ? chOf(ctx) : c - 1), n]); };
/** Load through entry 0 of the program change map. The map is marked first and given back last. */
const throughMap = (ctx, n) => { const on = unit.setup[S.map], pc = change(ctx, 0); keepTrue(); return [partMessage('map', [n, EDIT]), ...(on ? [] : [settingsWith(1)]), pc, ...(on ? [] : [settingsWith(on)]), partMessage('map', unit.map.slice(0, 2))]; };
export const loadMessages = (ctx, n) => (!same(ctx).setup || !unit.map ? [] : unit.setup[S.map] ? throughMap(ctx, n) : [change(ctx, n)]);
/** Heard, not stored: the program goes into the edit buffer, and "program 100" is loaded, which is the edit buffer. */
export const liveMessages = (ctx, d) => { if (!same(ctx).setup || !unit.map) throw new Error('Get the program from the device first.'); return [oneMessage(EDIT, clean(d)), ...throughMap(ctx, EDIT)]; };
const equal = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);
/** The unit sends only what plays, so it loads program n first. */
export async function loadAndRead(api, n) { await ready(api); for (const m of loadMessages(api.ctx, n)) await api.g.client.send(m); return clean((await ask(api, askProgram(n), (m) => m.what === 'one' && m.n === n)).data); }
/** Do something that loads programs, then give the unit back what played. */
async function keepSound(api, work) { await ready(api); const was = await readEdit(api); try { return await work(); } finally { try { for (const m of liveMessages(api.ctx, was)) await api.g.client.send(m); } catch { /* no output */ } } }

// ------------------------------------------------------------------ controls
const ON = [[0, 'Off'], [1, 'On']], num = (t) => { const v = parseFloat(String(t).replace(',', '.')); return Number.isFinite(v) ? v : null; }, dbText = (v) => `${v > 0 ? '+' : ''}${v} dB`;
export const HZ = [88, 160, 340, 650, 1300, 2500, 5000], TONES = ['Bass', 'Lo mid', 'Hi mid', 'Treble'], hzText = (hz) => (hz < 1000 ? String(hz) : `${hz / 1000}k`);
const G = { voice: 'Voice', tone: 'Tone', eq: 'Graphic equalizer', chorus: 'Chorus and tremolo', nr: 'Noise reduction', loop: 'Effects loop and aux', ext: 'Control outputs', ctl: 'Controllers', out: 'Program changes sent' }, sendKey = 'edit';
const knob = (key, label, offset, group, section, help, more = {}) => ({ key, label, group, section, offset, min: 0, max: TOP[offset], help, sendKey, ...more });
const db = (key, label, offset, group, help) => ({ key, label, group, section: 'preamp', control: 'fader', min: -12, max: 12, get: (d) => signed(d[offset]), set: (d, v) => { d[offset] = v & 255; }, format: dbText, parse: (t) => { const v = num(t); return v === null ? null : clampTo(v, -12, 12); }, help, sendKey });
const pick = (key, label, group, section, options, get, set, help, more = {}) => ({ key, label, group, section, options, get, set, help, sendKey, ...more });
const bit = (b, inverse = false) => [(d) => +(!!(d[F.flags] & b) !== inverse), (d, v) => { d[F.flags] = !!v !== inverse ? d[F.flags] | b : d[F.flags] & ~b; }];
const cleanOnly = { dynamic: (d) => ({ hidden: voiceOf(d) > 0 }) };
export const params = [
  pick('voice', 'Voice', G.voice, 'preamp', VOICES.map((t, i) => [i, t]), voiceOf, setVoice, 'CLN and OD1 to OD4 on the unit', { relayout: true }), knob('gain', 'Gain', F.gain, G.voice, 'preamp', 'Gain of the preamp'),
  knob('shape', 'Shape', F.shape, G.voice, 'preamp', 'Tone character of the voice'), knob('ratio', 'Ratio', F.ratio, G.voice, 'preamp', 'Compressor of the clean voice: how much it holds loud notes back', cleanOnly), knob('sustain', 'Sustain', F.sustain, G.voice, 'preamp', 'Compressor of the clean voice: how long the notes stay', cleanOnly),
  knob('volume', 'Volume', F.volume, G.voice, 'preamp', 'Level of the program'),
  ...TONES.map((t, i) => db(`tone${i}`, t, F.tone + i, G.tone, `Tone control: ${t.toLowerCase()}`)), ...HZ.map((h, i) => db(`eq${i}`, hzText(h), F.eq + i, G.eq, h < 1000 ? `${h} Hz` : `${h / 1000} kHz`)),
  pick('chorus', 'Chorus', G.chorus, 'effects', [[0, 'Off'], [1, 'Triangle'], [2, 'Random']], chorusOf, setChorus, 'The movement of the chorus: OFF, TRI or RND on the unit'), knob('rate', 'Rate', F.rate, G.chorus, 'effects', 'Speed of the chorus and the tremolo'), knob('depth', 'Depth', F.depth, G.chorus, 'effects', 'Depth of the chorus'), knob('delay', 'Delay', F.delay, G.chorus, 'effects', 'Delay of the chorus'), knob('trem', 'Tremolo', F.trem, G.chorus, 'effects', 'Depth of the tremolo. 0 is off'),
  pick('nr', 'NR', G.nr, 'effects', ON, ...bit(FLAG.nr), 'Takes away noise between the notes'), knob('threshold', 'Threshold', F.threshold, G.nr, 'effects', 'Below this level it works'),
  pick('loop', 'Loop', G.loop, 'effects', [[0, 'Out'], [1, 'In']], ...bit(FLAG.loopOut, true), 'The effects loop on the back of the unit'), ...[0, 1].map((i) => knob(`aux${i + 1}`, `Aux ${i + 1}`, F.aux + i, G.loop, 'effects', `Level AUX${i + 1} on the unit`)),
  ...[1, 2].map((i) => pick(`ext${i}`, `EXT ${i}`, G.ext, 'effects', [[0, '-'], [1, '+']], ...bit(FLAG[`ext${i}`]), 'Switches another device. A pulse comes only when a program is loaded, not while you edit. The Settings page sets which one it is')),
  pick('ctl', 'Controller map', G.ctl, 'midi', range(MAPS).map((i) => [i, String(i + 1)]), (d) => d[F.more] & 3, (d, v) => { d[F.more] = (d[F.more] & ~3) | v; }, 'The map that says what the MIDI controllers move. The maps are on their own page'),
  ...range(3).flatMap((i) => [
    { key: `outch${i}`, label: 'Channel', group: G.out, section: 'midi', offset: F.out + 2 * i, options: [[0, 'Off'], ...range(16).map((c) => [c + 1, String(c + 1)])], relayout: true, sendKey, help: 'The MIDI channel of another device. The unit sends the program change when it loads this program' },
    { key: `outpc${i}`, label: 'Program', group: G.out, section: 'midi', offset: F.out + 2 * i + 1, options: range(128).map((n) => [n, String(n)]), control: 'list', sendKey, help: 'The program number that is sent, from 0', dynamic: (d) => ({ hidden: !d[F.out + 2 * i] }) },
  ]),
];
const live = (d, ctx) => (same(ctx).setup && unit.map ? Object.assign(liveMessages(ctx, d), { sendKey: 'program:edit' }) : null);

// ------------------------------------------------------------------ translator
// The voice becomes effects.distortion, tone and bands effects.eq, chorus and tremolo effects.chorus / modulation, ratio and sustain effects.compressor.
const FAMILY = 'gk-100mpl', TONE_HZ = [100, 500, 1500, 5000];
export function toCommon(d) {
  const v = voiceOf(d), rate = d[F.rate] / 50, effects = { distortion: { type: VOICES[v], drive: d[F.gain] / 50, level: d[F.volume] / 99 }, eq: { type: 'Graphic EQ', bands: HZ.map((h, i) => ({ hz: h, name: hzText(h), gain: signed(d[F.eq + i]) })), level: 1 } };
  if (!v && d[F.ratio]) effects.compressor = { type: 'Compressor', ratio: 1 + (d[F.ratio] * 9) / 25, sustain: d[F.sustain] / 25, level: 1 };
  if (chorusOf(d)) { effects.chorus = { type: 'CHORUS', depth: d[F.depth] / 50, rate, level: 1 }; effects.modulation = { ...effects.chorus }; } else if (d[F.trem]) effects.modulation = { type: 'TREMOLO', depth: d[F.trem] / 25, rate, level: 1 };
  return { model: 1, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: FAMILY, data: Array.from(d), match: hashBytes(d) } };
}
const voiceFor = (type, drive = 0.5) => { const i = VOICES.findIndex((v) => v.toLowerCase() === String(type || '').toLowerCase()); return i >= 0 ? i : /clean|jazz|acoustic/i.test(type) ? 0 : /metal|high|hi |lead|fuzz|recti/i.test(type) ? 4 : clampTo(1 + 3 * drive, 1, 4); };
export function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Program (exact)'); return { data: clean(x.data), report: tidy(r) }; }
  const d = clean(base || initProgram()), fx = c?.effects || {}, on = (e) => e && (e.level ?? 1) > 0, u = (v, or, top) => clampTo(top * (Number.isFinite(v) ? v : or), 0, top), used = new Set(), done = (...k) => k.forEach((q) => used.add(q));
  if (on(fx.distortion)) { const e = fx.distortion; setVoice(d, voiceFor(e.type, e.drive)); d[F.gain] = u(e.drive, 0.5, 50); r.approximated.push('Distortion: the nearest voice and its gain'); done('distortion'); }
  const src = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).map((b) => ({ hz: b?.hz ?? b?.freq, gain: b?.gain })).filter((b) => b.hz > 0 && Number.isFinite(b.gain));
  if (src.length) { HZ.forEach((h, i) => { d[F.eq + i] = clampTo(src.reduce((a, b) => (Math.abs(Math.log(b.hz / h)) < Math.abs(Math.log(a.hz / h)) ? b : a)).gain, -12, 12) & 255; }); r.approximated.push('Equalizer: each band from the nearest band of the source'); done('eq'); }
  const mod = fx.modulation, ch = on(fx.chorus) ? fx.chorus : on(mod) && /CHORUS/i.test(mod.type) ? mod : null; if (ch) { setChorus(d, 1); d[F.depth] = u(ch.depth, 0.5, 50); d[F.rate] = u(ch.rate, 0.3, 50); r.approximated.push('Chorus: depth and rate'); done('chorus', ...(/CHORUS/i.test(mod?.type || '') ? ['modulation'] : [])); }
  if (on(mod) && /TREM/i.test(mod.type)) { d[F.trem] = u(mod.depth, 0.5, 25); d[F.rate] = u(mod.rate, 0.5, 50); r.approximated.push('Tremolo: depth and rate'); done('modulation'); }
  if (on(fx.compressor)) { const e = fx.compressor; d[F.ratio] = clampTo((((e.ratio ?? 4) - 1) * 25) / 9, 0, 25); d[F.sustain] = u(e.sustain, 0.5, 25); (voiceOf(d) ? r.dropped : r.approximated).push(voiceOf(d) ? 'Compressor: only the clean voice has one' : 'Compressor'); done('compressor'); }
  for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`Effect ${k}`); if (used.size) { if (c.name) setName(d, c.name); } else r.dropped.push('Nothing in the source sound that a guitar preamp has: the program keeps its values');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ storing, the backup, Put back
const nameIn = (ctx, n) => ctx?.names?.program?.get?.(`0:${n}`) || '', SECONDS = (n) => Math.ceil(n * 1.1);
const storeMessages = (n, ctx, d) => [oneMessage(n, clean(d)), ...loadMessages(ctx, n)];
const storeText = (n, d, ctx) => { const was = nameIn(ctx, n); return `Store "${nameOf(d)}" as program ${two(n)}? It replaces ${was ? `"${String(was).trim()}"` : 'that program'}.`; };
/** What these messages write into the memory: {programs: Map n -> data, tables: Map key -> data}. */
function writes(msgs) { const programs = new Map(), tables = new Map(); for (const m of msgs.map(parse)) { if (m?.what === 'one') programs.set(m.n, clean(m.data)); if (m?.what === 'table') tables.set(m.key, cleanTable(m.key, m.data)); } return { programs, tables }; }
const flatBytes = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m)));
async function keep(g, name, msgs, notes) { if (!g.host?.library?.put) return; await g.host.library.put({ device: g.entry.id, name, bytes: flatBytes(msgs), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: ${notes}` }); g.emit?.('library'); }
/** Before a write: read what it replaces, into the Branch Library and for "Put back". */
async function beforeWrite(api, msgs) {
  const w = writes(msgs); if (!w.programs.size && !w.tables.size) return true; await ready(api); const undo = [], what = [];
  if (w.programs.size > 5) api.toast?.(`Reading the ${w.programs.size} programs that are replaced. It takes about ${SECONDS(w.programs.size)} seconds.`, 'info', 20000);
  for (const key of w.tables.keys()) { undo.push(tableMessage(key, cleanTable(key, await readTable(api, key)))); what.push(TABLE[key].label); }
  for (const n of w.programs.keys()) undo.push(oneMessage(n, await loadAndRead(api, n))); if (w.programs.size) what.unshift(w.programs.size === 1 ? `program ${two([...w.programs.keys()][0])}` : `${w.programs.size} programs`);
  await keep(api.g, `Before a store: ${what.join(', ')}`, undo, 'what a store replaced. Send it to put it back.'); unit.undo.push(undo); if (unit.undo.length > 20) unit.undo.shift(); return true;
}
/** Read back what was stored; what is different is stored once more. */
async function afterSend(api, msgs) {
  same(api.ctx); const w = writes(msgs), lost = [], unread = [], check = async (label, want, read, again) => { try { if (equal(await read(), want)) return; await api.g.client.send(again()); if (!equal(await read(), want)) lost.push(label); } catch { unread.push(label); } };
  for (const [key, d] of w.tables) await check(`the ${TABLE[key].label}`, d, async () => cleanTable(key, await readTable(api, key)), () => tableMessage(key, d));
  for (const [n, d] of w.programs) { await check(`program ${two(n)}`, d, () => loadAndRead(api, n), () => oneMessage(n, d)); if (unread.length) break; } return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
    for (const m of last) await api.g.client.send(m); unit.undo.splice(unit.undo.indexOf(last), 1); const back = await afterSend(api, last);
    if (back.lost.length || back.unread.length) { api.toast(`Not put back: ${[...back.lost, ...back.unread].join(', ')}.`, 'warn', 10000); return true; } api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
  },
};
/** Everything into the Branch Library, piece by piece. */
const dumpSpec = (g) => {
  const api = { g, ctx: g.ctx };
  return {
    text: `The ${N} programs, the maps, the lists and the settings. It takes about 2 minutes. The unit loads each program, so you hear them.`, name: 'Everything', what: 'the programs, maps, lists and settings',
    notes: `${UNIT}: the ${N} programs, the program change map, the controller maps, the program lists and the settings. Send it to put everything back.`,
    around: async (run) => { await ready(api); await keepSound(api, run); },
    plan: () => [...KEYS.map((key) => ({ label: TABLE[key].label, read: async () => tableMessage(key, cleanTable(key, await readTable(api, key))) })),
      ...range(N).map((n) => ({ label: `Program ${two(n)}`, read: async () => { const d = await loadAndRead(api, n); g.setSlotName?.('program', 0, n, nameOf(d)); return oneMessage(n, d); } }))],
  };
};

// ------------------------------------------------------------------ the pages
const programObject = {
  key: 'program', page: 'Program', icon: '♫', label: 'Program', size: SIZE, init: () => initProgram(), params, cols: 4, namesFrom: ['program'], category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon, sendParam: (_p, _v, d, ctx) => live(d, ctx),
  sections: [{ key: 'preamp', label: 'Preamp' }, { key: 'effects', label: 'Effects' }, { key: 'midi', label: 'MIDI' }],
  layout: [...[G.voice, G.tone, G.eq].map((group) => ({ group, wide: true })), { group: G.chorus, wide: true }, { group: G.nr }, { group: G.loop }, { group: G.ext }, { group: G.ctl }, { group: G.out, wide: true, rows: range(3).map((i) => ({ label: String(i + 1), keys: [`outch${i}`, `outpc${i}`] })) }],
  groupInfo: { [G.eq]: { wide: true, eq: { range: 12, bands: HZ.map((h, i) => ({ type: 'peak', freq: h, gain: `eq${i}`, q: 1.4, label: hzText(h) })) } } },
  name: nameOf, setName, nameField: { length: NAME, get: rawName, set: setName, help: 'Up to 12 letters, digits and signs', send: (d, ctx) => live(d, ctx) || [oneMessage(EDIT, clean(d))] }, // before the maps are read: into the edit buffer; a name needs no load
  note: 'Changes play half a second later and are not stored. Store keeps them. The unit loads the whole program for each change. Its number display shows 00 or a wrong number until you choose a program again.',
  target: { label: 'Program', title: 'The program number for Send as a file', options: (ctx) => programChoices(ctx, { object: 'program', count: N, label: two }), value: () => unit.target, set: (v) => { unit.target = Number(v); } },
  fetch: async (api) => { await ready(api); return readEdit(api); }, receive: (raw) => { const m = parse(raw); return m?.what === 'edit' ? clean(m.data) : null; },
  toSyx: (d) => oneMessage(unit.target, clean(d)), fromSyx: (msgs) => { const m = msgs.map(parse).find((q) => q?.what === 'one' || q?.what === 'edit'); return m ? clean(m.data) : null; },
  sendAll: { label: 'Send', title: 'Send the whole program: heard, not stored', memory: false, build: (d, ctx) => liveMessages(ctx, d) },
  actions: [putBack],
  slots: {
    label: 'Programs', banks: [[0, 'Programs 00-99']], count: () => N, slotLabel: (_b, i) => two(i), name: nameOf, scanNote: () => 'It takes about 2 minutes. The unit loads each program, so you hear them.',
    fetch: async (api, _b, i) => { const d = await loadAndRead(api, i); unit.target = i; return d; }, scanBank: (api, _b, onName, stop) => keepSound(api, async () => { for (const n of range(N)) { if (stop?.()) return; onName(n, nameOf(await loadAndRead(api, n))); } }),
    recall: (_b, i, ctx) => loadMessages(ctx, i), play: async (api, _b, i) => { await ready(api); for (const m of loadMessages(api.ctx, i)) await api.g.client.send(m); unit.target = i; },
    store: (_b, i, ctx, d) => { const out = storeMessages(i, ctx, d); unit.target = i; return out; }, storeQuestion: (_b, i, ctx, d) => storeText(i, d, ctx),
    stored: async (api, _b, i, d) => { const r = await afterSend(api, [oneMessage(i, clean(d))]); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
  },
};
/** A page for one table: it is read, changed on the page and stored as a whole. */
const tableObject = (key, page, icon, question, more) => ({
  key, page, icon, label: page, size: TABLE[key].size, init: () => cleanTable(key, new Uint8Array(TABLE[key].size)), mainlib: false, generator: false, notLive: true, name: () => '',
  fetch: async (api) => { await ready(api); return cleanTable(key, await readTable(api, key)); }, receive: (raw) => { const m = parse(raw); return m?.what === 'table' && m.key === key ? cleanTable(key, m.data) : null; },
  toSyx: (d) => tableMessage(key, cleanTable(key, d)), fromSyx: (msgs) => { const m = msgs.map(parse).find((q) => q?.what === 'table' && q.key === key); return m ? cleanTable(key, m.data) : null; },
  sendAll: { label: 'Send', title: `Store the ${TABLE[key].label} in the unit`, question: () => question, build: (d) => [tableMessage(key, cleanTable(key, d))] }, actions: [putBack], ...more,
});
const listed = { ...programList({ object: 'program', count: N, label: two }), control: 'list' };
const mapObject = tableObject('map', 'PC map', '⇄', 'Replace the program change map of the unit?', {
  cols: 6, namesFrom: ['program'], params: range(CHANGES).map((i) => ({ key: `m${i}`, label: `PC ${i}`, group: `Program changes ${32 * (i >> 5)}-${32 * (i >> 5) + 31}`, offset: i, ...listed, help: `The program that program change ${i} loads (numbers from 0)` })),
  note: 'Which program each program change loads. The unit uses it while PC map is on (Settings). Send stores the whole map. After a change on the unit itself, use Get from device: the next live change puts back what was read last.',
  actions: [{ label: 'One to one', title: 'Program change 0 loads program 00, and so on', run: (api) => { api.g.setObjectData('map', cleanTable('map', range(CHANGES)), { edit: true, key: 'one' }); return true; } }, putBack],
});
/** What a controller can move, in the order of the OS. */
export const TARGETS = ['Aux 1', 'Aux 2', 'Gain', 'Chorus rate', 'Chorus depth', 'Chorus delay', 'Tremolo', 'Volume', 'Sustain', 'Ratio', 'Shape', ...HZ.map((h) => `EQ ${hzText(h)}`), 'EQ bypass', ...TONES, 'Tone bypass', 'Effects loop', 'Chorus on/off', 'EXT 1', 'EXT 2', 'Nothing'];
const ccLabel = (n) => { const t = ccName(n); return t && !/^CC/i.test(t) ? `${n} ${t}` : `CC ${n}`; };
const ctlObject = tableObject('ctl', 'Controllers', '◎', 'Replace the four controller maps of the unit?', {
  cols: 4, sections: range(MAPS).map((m) => ({ key: `map${m}`, label: `Map ${m + 1}` })), params: range(MAPS).flatMap((m) => range(CCS).map((i) => ({ key: `c${m}_${i}`, label: ccLabel(i), group: `Controllers of map ${m + 1}`, section: `map${m}`, offset: m * ROW + i, options: TARGETS.map((t, k) => [k, t]), control: 'list', help: `What controller ${i} moves` }))),
  note: 'Do not send controllers above 28: the unit then writes over its working memory until the power is off. Each program names one of the four maps. For levels, value 127 gives the stored setting and lower values less of it. Tone and EQ: 64 is 0 dB. Switches: 0 is off, 127 is on. Send stores all four maps.',
});
const listObject = tableObject('lists', 'Program lists', '☰', 'Replace the four program lists of the unit?', {
  cols: 6, namesFrom: ['program'], sections: range(LISTS).map((l) => ({ key: `l${l}`, label: `List ${l + 1}` })),
  params: range(LISTS).flatMap((l) => [
    { key: `len${l}`, label: 'Length', group: `List ${l + 1}`, section: `l${l}`, offset: l * LIST + STEPS, options: range(STEPS - 1).map((i) => [i + 2, `${i + 2} steps`]), control: 'list', relayout: true, help: 'How many steps the list has' },
    ...range(STEPS).map((i) => ({ key: `s${l}_${i}`, label: `Step ${i + 1}`, group: `Steps of list ${l + 1}`, section: `l${l}`, offset: l * LIST + i, ...listed, dynamic: (d, ctx) => ({ ...listed.dynamic(d, ctx), hidden: i >= d[l * LIST + STEPS] }), help: 'The program of this step' })),
  ]),
  groupInfo: Object.fromEntries(range(LISTS).map((l) => [`Steps of list ${l + 1}`, { steps: false, note: 'Each step is the program that the footswitch loads.' }])),
  note: 'Programs that the footswitch goes through, one after the other. Settings chooses the list. Send stores all four.',
});
const setupObject = tableObject('setup', 'Settings', '⚙', 'Replace the settings of the unit?', {
  cols: 3, params: [
    { key: 'channel', label: 'Receive channel', group: 'MIDI', offset: S.channel, options: [[0, 'Off'], ...range(16).map((c) => [c + 1, String(c + 1)]), [17, 'Omni']], control: 'list', help: 'The unit uses a new channel after it was switched off and on' },
    { key: 'pcmap', label: 'PC map', group: 'MIDI', offset: S.map, options: ON, help: 'On: program changes go through the PC map. Off: program change 0 loads program 00, and so on' },
    { key: 'foot', label: 'Footswitch', group: 'Footswitch', get: (d) => d[S.foot], set: (d, v) => { if (d[S.foot] !== v) d[S.step] = 0; d[S.foot] = v; }, options: [[0, 'All programs'], [1, 'PC map'], ...range(LISTS).map((l) => [l + 2, `List ${l + 1}`])], help: 'What the footswitch goes through: INC, MAP or SL1 to SL4 on the unit' },
    ...[1, 2].map((i) => ({ key: `ext${i}`, label: `EXT ${i}`, group: 'Control outputs', offset: S[`ext${i}`], options: [[0, 'Steady'], [1, 'Pulse']], help: 'A or P on the unit. It is used after the unit was switched off and on' })),
  ],
  note: 'Send stores the settings. For a new channel or EXT kind, switch the unit off and on. After a change on the unit itself, use Get from device: the next live change puts back what was read last.',
  init: () => Uint8Array.from([17, 0, 0, 0, 0, 0]),
});

// ------------------------------------------------------------------ simulator, files, the definition
/** A unit for demo mode and the tests, by the rules the OS follows. */
export function simulate() {
  const st = { channel: 17, programs: range(N).map(demo), now: 0, tables: { map: Uint8Array.from(range(CHANGES), (i) => i % N), ctl: Uint8Array.from(range(MAPS * ROW), (i) => (i % ROW === 7 ? 7 : CCS - 1)), lists: Uint8Array.from(range(LISTS * LIST), (i) => (i % LIST === STEPS ? 4 : i % LIST)), setup: Uint8Array.from([17, 0, 0, 0, 0, 0]) } };
  st.edit = Uint8Array.from(st.programs[0]); st.plays = Uint8Array.from(st.edit);
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) { if (st.channel !== 17 && st.channel - 1 !== (b[0] & 15)) return []; st.now = st.tables.setup[S.map] ? st.tables.map[b[1]] : b[1] % N; if (st.now < N) st.edit = Uint8Array.from(st.programs[st.now]); st.plays = Uint8Array.from(st.edit); return []; }
      const m = b[0] === 0xf0 ? parse(b) : null; if (!m) return []; if (m.what === 'ask') return [m.key ? tableMessage(m.key, st.tables[m.key]) : oneMessage(m.n, st.edit)];
      if (m.what === 'edit') st.edit = m.data; if (m.what === 'one') st.programs[m.n] = m.data; if (m.what === 'table' || m.what === 'part') st.tables[m.key].set(m.data); return [];
    },
  };
}
function demo(n) { const d = initProgram(`Demo ${two(n)}`); setVoice(d, n % 5); d[F.gain] = 10 + (n * 7) % 40; range(7).forEach((i) => { d[F.eq + i] = Math.round(5 * Math.cos((i * (1 + (n % 3))) / 2)) & 255; }); range(4).forEach((i) => { d[i] = ((n + i) % 7) - 3 & 255; }); setChorus(d, n % 3); return d; }
function libraryItems(msgs) {
  return msgs.map((raw, i) => {
    const m = parse(raw); if (m?.what === 'one' || m?.what === 'edit') { const data = clean(m.data); return { key: `p${m.n}-${i}`, label: m.what === 'edit' ? 'Edit buffer' : `Program ${two(m.n)}`, name: nameOf(data), object: 'program', data, msgs: [oneMessage(m.n, data)] }; }
    if (m?.what === 'table') { const data = cleanTable(m.key, m.data); return { key: `${m.key}-${i}`, label: describe(raw).replace(`${UNIT}: `, ''), name: '', object: m.key, data, msgs: [tableMessage(m.key, data)] }; } return { key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [Uint8Array.from(raw)] };
  });
}
function describe(raw) {
  const m = parse(raw); if (!m) return null;
  return { ask: `${UNIT} request: ${m.key ? TABLE[m.key].label : m.n === EDIT ? 'edit buffer' : `what plays, as program ${two(m.n)}`}`, edit: `${UNIT} edit buffer "${m.data ? nameOf(m.data) : ''}"`, one: `${UNIT} program ${two(m.n)} "${m.data ? nameOf(m.data) : ''}"`, table: `${UNIT}: ${m.key ? TABLE[m.key].label : ''}`, part: `${UNIT}: a part of the ${m.key ? TABLE[m.key].label : ''}`, broken: `${UNIT}: damaged message` }[m.what] || `${UNIT} remote control message ${two(m.op)}`;
}
function sendQuestion(msgs) {
  const w = writes(msgs), n = w.programs.size, text = [n === N ? `all ${N} programs` : n === 1 ? `program ${two([...w.programs.keys()][0])}` : n ? `${n} programs` : null, ...[...w.tables.keys()].map((k) => `the ${TABLE[k].label}`)].filter(Boolean);
  return text.length ? { title: 'Store', ok: 'Send', text: `This replaces ${text.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`, more: 'The editor reads what is replaced first and keeps it in the Branch Library.' } : null;
}
const completeDump = (g) => partsDump(g, dumpSpec(g)), missingParts = (g, entry) => partsDump(g, dumpSpec(g), entry);
/** Values the unit does not have become ones it has; an edit buffer from a file is heard at once. */
function rewriteOnSend(raw, ctx) {
  const m = parse(raw); if (m?.what === 'edit' && same(ctx).setup && unit.map) return liveMessages(ctx, m.data); if (m?.what !== 'one' && m?.what !== 'table') return null;
  const out = m.what === 'one' ? oneMessage(m.n, clean(m.data)) : tableMessage(m.key, cleanTable(m.key, m.data)); return equal(out, Uint8Array.from(raw)) ? null : [out];
}
/** Milliseconds the unit works after a message (measured with its OS): it loads a program, or it answers and then writes its display again, and forgets a request that comes meanwhile. */
const gapAfter = (b) => { if ((b[0] & 0xf0) === 0xc0) return 500; const m = b[0] === 0xf0 ? parse(b) : null; return m?.what === 'ask' ? (m.key === 'setup' ? 360 : m.key ? 540 : 420) : 0; };
export const def = {
  unitSetup: [
    { name: 'RECEIVE CH', value: '1 to 16, or OMNI', where: 'The MIDI page with RECEIVE CH', need: 'loading programs and live changes.', required: true, more: 'The editor reads the channel and uses it. With OFF the unit ignores program changes.' },
    { name: 'MIDI cables', value: 'Both, IN and OUT', where: 'On the back', need: 'reading. The editor reads the maps before it can load a program.', required: true },
  ],
  coverage: `Edits every setting of a program: voice, tone, equalizer, chorus, tremolo, noise reduction, loop, control outputs, controller map and the program changes it sends. A change plays half a second later. Reads, stores and loads all ${N} programs, and edits the program change map, the four controller maps, the four program lists and the settings. OS 1.2E. The display contrast, the numbers from 0 or 1 (OFS) and the memory lock are only on the panel. Checked with the unit's own OS in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x00, 0x00, 0x39], model: 0x01 }, deviceId: false, identity: false, keyboard: false, controllers: false, panic: false, minGap: 4, gapAfter, describe, recognise: isOurs, isOwn: isOurs, isRequest: (raw) => parse(raw)?.what === 'ask',
  missingParts, completeDump, completeDumpTitle: 'Read all programs, maps, lists and settings and save them in the Branch Library', skipOnSend: refused, rewriteOnSend, simulate, libraryItems, sendQuestion, beforeWrite, afterSend, objects: [programObject, mapObject, ctlObject, listObject, setupObject],
  midiNotes: [
    'SysEx F0 00 00 39 01 <command> <data> <checksum> F7. There is no channel in it. Each data byte goes as two nibbles, the low one first. The checksum is the 7-bit sum of the data.',
    'Commands 00, 02, 04, 06 and 0C write a program, the program change map, the controller maps, the program lists and the settings. The next odd number asks for each.',
    'The unit sends only the program that plays. To read a stored one, the editor loads it with a program change.',
    'Controllers 0 to 28 move what the controller map of the program says. Do not send higher numbers: they write over working memory.',
    'Notes do nothing. The unit sends up to three program changes when it loads a program.',
  ],
};
export default def;
export const M = { def, programObject, mapObject, ctlObject, listObject, setupObject, toCommon, fromCommon, libraryItems, describe, sendQuestion, beforeWrite, afterSend, putBack, refused, watch, gapAfter };
