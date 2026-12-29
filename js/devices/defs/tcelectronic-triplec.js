// TC Electronic Triple-C (software 1.02), a multi-band compressor and envelope shaper: the editor from the unit's own program.
// See docs/devices/tcelectronic-triplec.md.
//
// Two objects: the preset (each control goes out as a parameter message; 50 factory and 100 user presets) and the settings of the unit.
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { partsDump } from '../generic/partsdump.js';

const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i), clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v))), opts = (l) => l.map((t, i) => [i, t]), num = (v) => typeof v === 'number' && Number.isFinite(v);
const equal = (a, b) => a?.length === b?.length && Array.prototype.every.call(a, (v, i) => v === b[i]), flat = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m))), signed = (v) => (v > 0 ? `+${v}` : String(v));
export const UNIT = 'Triple-C', FACTORY = 50, USERS = 100, NAME = 20, WORDS = 43, SIZE = NAME + 2 * WORDS, EMPTY = '(empty)';

// ------------------------------------------------------------------ the preset: 20 characters, then words 21-63 of the unit (words 32-48 are the 17 values, the others stay as they are)
const FIRST = 21, VALUES = 32, spot = (w) => NAME + 2 * (w - FIRST);
const word = (d, w) => { const v = d[spot(w)] << 8 | d[spot(w) + 1]; return v > 32767 ? v - 65536 : v; }, setWord = (d, w, v) => { d[spot(w)] = v >> 8 & 255; d[spot(w) + 1] = v & 255; };
const charOf = (c) => (c < 32 || c > 126 ? 32 : c);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(0, NAME), charOf)).trim(), setName = (d, t) => { d.set(Array.from(String(t ?? '').padEnd(NAME).slice(0, NAME), (c) => charOf(c.charCodeAt(0))), 0); return d; };

// ------------------------------------------------------------------ the 17 values: number, key, label, group, lowest, highest, texts of the display
const RATIO = ['Off', '1.12:1', '1.25:1', '1.40:1', '1.60:1', '1.80:1', '2.0:1', '2.5:1', '3.0:1', '4.0:1', '6.0:1', '8.0:1', '16:1', '32:1', '64:1', 'Inf:1'];
const ATTACK = [0.2, 0.3, 0.5, 0.7, 1, 1.4, 2, 3, 5, 7, 10, 14, 20, 30, 50, 70], RELEASE = [20, 30, 50, 70, 100, 140, 200, 300, 500, 700, 1000, 1400, 2000], ms = (v) => (v >= 1000 ? `${v / 1000} s` : `${Math.round(v * 10) / 10} ms`);
const HZ = [20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000], hz = (v) => (v >= 1000 ? `${v / 1000} kHz` : `${v} Hz`);
const G = { mode: 'Mode', dyn: 'Dynamics', bands: 'Bands', out: 'Output' }, dB = (v) => `${signed(v)} dB`, half = (v) => `${signed(v / 2)} dB`, IDLE = 'Does nothing in this mode';
const fromText = (scale, a, b) => (t) => { const m = /-?\d+(\.\d+)?/.exec(String(t).replace(',', '.')); return m ? clampTo(Number(m[0]) * scale, a, b) : null; };
const V = { threshold: 0, ratio: 1, attack: 2, release: 3, low: 4, high: 5, level: 6, style: 7, drg: 8, hiCross: 9, loCross: 10, side: 11, full: 12, peak: 13, limiter: 14, ahead: 15, envelope: 16 };
export const get = (d, k) => word(d, VALUES + V[k]), set = (d, k, v) => { setWord(d, VALUES + V[k], v); return d; };
/** One value changed as the unit does it: the low crossover never goes above the high one. */
const change = (d, k, v) => set(d, k, k === 'loCross' ? Math.min(v, get(d, 'hiCross')) : k === 'hiCross' ? Math.max(v, get(d, 'loCross')) : v);
const isEnvelope = (d) => get(d, 'envelope') === 1, isFull = (d) => get(d, 'full') === 1, bandsOn = (d) => !isEnvelope(d) && !isFull(d);
const value = (key, label, group, min, max, help, more = {}) => ({ key, label, group, idx: V[key], offset: spot(VALUES + V[key]) + 1, min, max, get: (d) => clampTo(get(d, key), min, max), set: (d, v) => { change(d, key, clampTo(v, min, max)); }, help, ...more });
const pick = (key, label, group, list, help, more = {}) => { const { min: _a, max: _b, ...p } = value(key, label, group, 0, list.length - 1, help, more); return { ...p, options: opts(list) }; };
export const params = [
  pick('envelope', 'Envelope mode', G.mode, ['Off', 'On'], 'On: change the start and the end of each sound instead of its level'),
  pick('full', 'Multi-band', G.mode, ['On', 'Off'], 'On: three bands, each with a compressor. Off: one compressor for the full range', { dynamic: (d) => (isEnvelope(d) ? { help: 'Used when Envelope mode is off' } : {}) }),
  pick('style', 'Comp style', G.mode, ['Flat', 'Music', 'Speech', 'Vocal', 'Percussion', 'Guitar', 'Bass', 'Horns', 'HF sensitive'], 'How the bands work together, for a kind of sound', { dynamic: (d) => (isFull(d) && !isEnvelope(d) ? { help: IDLE } : {}) }),
  pick('side', 'External sidechain', G.mode, ['Off', 'On', 'Add'], 'A signal at the sidechain input controls the compressor. Add: that signal and the input'),
  value('threshold', 'Threshold', G.dyn, -40, 0, 'The compressor works above this level', { format: (v) => `${v} dB`, parse: fromText(1, -40, 0) }),
  pick('ratio', 'Ratio', G.dyn, RATIO, 'How strong the compression is', { dynamic: (d) => (isEnvelope(d) ? { help: IDLE } : {}) }),
  pick('attack', 'Attack', G.dyn, ATTACK.map(ms), 'Time until the compressor works', { dynamic: (d) => (isEnvelope(d) ? { options: opts(ATTACK.map((v) => ms(4 * v))), help: 'Length of the start of a sound' } : {}) }),
  pick('release', 'Release', G.dyn, RELEASE.map(ms), 'Time until the compressor stops', { dynamic: (d) => (isEnvelope(d) ? { options: opts(RELEASE.map((v) => ms(2 * v))), help: 'Length of the end of a sound' } : {}) }),
  pick('peak', 'Detector', G.dyn, ['RMS', 'Peak'], 'Peak: for percussion', { dynamic: (d) => (bandsOn(d) ? {} : { help: IDLE }) }),
  pick('ahead', 'Look ahead', G.dyn, ['Off', 'On'], 'Delays the sound by 3 ms so that the compressor reacts in time', { dynamic: (d) => (bandsOn(d) ? {} : { help: IDLE }) }),
  value('low', 'Low band level', G.bands, -30, 30, 'Level of the low band', { format: half, parse: fromText(2, -30, 30), dynamic: (d) => (isEnvelope(d) ? { label: 'Attack gain', format: dB, parse: fromText(1, -30, 30), help: 'Makes the start of a sound louder or softer' } : isFull(d) ? { help: IDLE } : {}) }),
  value('high', 'High band level', G.bands, -30, 30, 'Level of the high band', { format: half, parse: fromText(2, -30, 30), dynamic: (d) => (isEnvelope(d) ? { label: 'Release gain', format: dB, parse: fromText(1, -30, 30), help: 'Makes the end of a sound louder or softer' } : isFull(d) ? { help: IDLE } : {}) }),
  pick('loCross', 'Low crossover', G.bands, HZ.map(hz), 'Frequency between the low and the middle band. Never above the high crossover', { dynamic: (d) => ({ options: opts(HZ.map(hz)).filter(([v]) => v <= get(d, 'hiCross')), ...(isFull(d) && !isEnvelope(d) ? { help: IDLE } : {}) }) }),
  pick('hiCross', 'High crossover', G.bands, HZ.map(hz), 'Frequency between the middle and the high band. Never below the low crossover', { dynamic: (d) => ({ options: opts(HZ.map(hz)).filter(([v]) => v >= get(d, 'loCross')), ...(isFull(d) && !isEnvelope(d) ? { help: IDLE } : {}) }) }),
  value('level', 'Level', G.out, -18, 18, 'Gain after the compressor', { format: dB, parse: fromText(1, -18, 18) }),
  value('drg', 'DRG', G.out, 0, 10, 'Digital Radiance: adds second harmonic distortion, as a tube does'),
  pick('limiter', 'Soft limiter', G.out, ['Off', 'On'], 'Limits the output softly'),
];
const by = (k) => params.find((p) => p.key === k);
const NEW = { threshold: -20, ratio: 8, attack: 9, release: 6, style: 0, hiCross: 23, loCross: 11, limiter: 1 };
export function initPreset(name = 'Init', o = {}) { const d = setName(new Uint8Array(SIZE), name); setWord(d, 30, 5); setWord(d, 31, 100); setWord(d, 49, 17); setWord(d, 50, -25); for (const [k, v] of Object.entries({ ...NEW, ...o })) set(d, k, v); return d; }

// ------------------------------------------------------------------ the settings: number, key, label, lowest, highest, first value; the others of the unit's menu have no message
const SET = [[0, 'input', 0, 1, 0], [1, 'outRange', 0, 3, 3], [2, 'clock', 0, 2, 0], [3, 'inRange', 0, 1, 0], [4, 'dither', 0, 3, 0], [5, 'outLevel', -100, 0, 0], [6, 'digitalGain', -100, 6, 0], [7, 'inLevel', -5, 7, -5], [9, 'bypass', 0, 1, 0], [11, 'bank', 0, 2, 1], [13, 'cc', 0, 1, 1], [12, 'channel', 0, 17, 17], [14, 'id', 0, 127, 0], [10, 'link', 0, 1, 0]], SETTINGS = SET.length;
const sAt = (k) => SET.findIndex((s) => s[1] === k), sGet = (d, k) => { const i = sAt(k), v = SET[i][2] < 0 && d[i] > 127 ? d[i] - 256 : d[i]; return clampTo(v, SET[i][2], SET[i][3]); }, sSet = (d, k, v) => { d[sAt(k)] = v & 255; return d; };
export const initSettings = (o = {}) => { const d = new Uint8Array(SETTINGS); for (const [, k, , , v] of SET) sSet(d, k, o[k] ?? v); return d; };
/** The input level of the unit has two ranges, 12 dB apart: -6 to +6 dB and +6 to +18 dB. */
const inputOf = (d) => sGet(d, 'inLevel') + (sGet(d, 'inRange') ? -1 : 11), setInput = (d, v) => { const low = v <= 6; sSet(d, 'inRange', low ? 1 : 0); sSet(d, 'inLevel', low ? v + 1 : v - 11); };
const setting = (key, label, group, help, more = {}) => { const [, , min, max] = SET[sAt(key)]; return { key, label, group, offset: sAt(key), get: (d) => sGet(d, key), set: (d, v) => { sSet(d, key, v); }, ...(more.options ? {} : { min, max }), help, ...more }; };
const settingParams = [
  setting('input', 'Input', 'Input', 'The input that the unit uses', { options: opts(['Analog', 'Digital']) }),
  { key: 'inputLevel', label: 'Input level', group: 'Input', offset: sAt('inLevel'), min: -6, max: 18, get: inputOf, set: setInput, format: dB, parse: fromText(1, -6, 18), help: 'Gain of the analog input' },
  setting('digitalGain', 'Digital input gain', 'Input', 'Gain of the digital input', { format: dB, parse: fromText(1, -100, 6) }),
  setting('clock', 'Clock', 'Input', 'Digital: the unit follows the digital input. Without a signal there is no sound', { options: opts(['44.1 kHz', '48 kHz', 'Digital']) }),
  setting('outRange', 'Output range', 'Output', 'The highest level of the analog output', { options: opts(['2 dBu', '8 dBu', '14 dBu', '20 dBu']) }),
  setting('outLevel', 'Output level', 'Output', 'Level of the analog output', { format: dB, parse: fromText(1, -100, 0) }),
  setting('dither', 'Dither', 'Output', 'For a digital recorder with fewer bits', { options: opts(['Off', '20 bits', '16 bits', '8 bits']) }),
  setting('bypass', 'Bypass', 'Output', 'On: the sound passes without compression', { options: opts(['Off', 'On']) }),
  setting('channel', 'MIDI channel', 'MIDI', 'For program changes and controllers', { options: [[0, 'Off'], ...range(16, 1).map((n) => [n, String(n)]), [17, 'All']] }),
  setting('cc', 'Controllers', 'MIDI', 'On: the unit follows controllers and sends its own changes', { options: opts(['Off', 'On']) }),
  setting('bank', 'Program changes', 'MIDI', 'The presets that program changes load. Bank select: controller 32, 0 = factory, 1 = user', { options: [[1, 'Factory presets'], [2, 'User presets'], [0, 'By bank select']] }),
  setting('id', 'SysEx ID', 'MIDI', 'The device ID here follows', { options: range(128).map((n) => [n, String(n)]) }),
  setting('link', 'Link', 'MIDI', 'Two units change together. The unit then uses SysEx ID 0 and MIDI channel 1', { options: opts(['Off', 'On']) }),
];

// ------------------------------------------------------------------ messages: F0 00 20 1F <SysEx ID> 47 <type> <data> F7; all numbers are 14 bits, the high seven first
const HEAD = [0xf0, 0x00, 0x20, 0x1f], MODEL = 0x47, two = (v) => [v >> 7 & 127, v & 127], from2 = (h, l) => { const v = h << 7 | l; return v > 8191 ? v - 16384 : v; };
export const idOf = (ctx) => (ctx?.deviceId ?? 0) & 0x7f, msg = (id, ...a) => Uint8Array.from([...HEAD, id, MODEL, ...a, 0xf7]), IDENTITY = [0xf0, 0x7e, 0x7f, 6, 1, 0xf7];
export const askPreset = (id, n) => msg(id, 0x45, ...two(n)), askValue = (id, page, i) => msg(id, 0x47, page, i), setValue = (id, page, i, v) => msg(id, 0x22, page, i, ...two(v));
/** A preset for place n: 0 what plays, 1-50 factory, 51-150 user. The last word makes the sum of all words 0. */
export function presetMessage(id, n, d) { const w = [n, ...Array.from(d.slice(0, NAME)), ...range(WORDS).map((i) => word(d, FIRST + i))]; return msg(id, 0x20, 0, ...two(n), ...w.flatMap(two), ...two(-w.reduce((a, v) => a + v, 0))); }
export const isOurs = (b) => b?.length > 7 && HEAD.every((v, i) => b[i] === v) && b[5] === MODEL && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
/** {what: ask, askValue, value, preset, test, other, broken; id, n, page, at, v, data}. */
export function parse(raw) {
  if (raw?.length > 7 && HEAD.every((v, i) => raw[i] === v) && raw[5] === 0x44 && raw[6] === 0x7e) return { what: 'test', id: raw[4] }; if (!isOurs(raw)) return null; const op = raw[6], a = Array.from(raw.slice(7, -1)), id = raw[4], broken = { what: 'broken', id };
  if (op === 0x7e) return { what: 'test', id }; if (op === 0x45) return a.length === 2 ? { what: 'ask', id, n: a[0] << 7 | a[1] } : broken; if (op === 0x47) return a.length === 2 ? { what: 'askValue', id, page: a[0], at: a[1] } : broken;
  if (op === 0x22) return a.length === 4 && a[0] < 2 && a[1] < (a[0] ? 16 : 17) ? { what: 'value', id, page: a[0], at: a[1], v: from2(a[2], a[3]) } : broken; if (op !== 0x20) return { what: 'other', id, op };
  const w = range((a.length - 3) >> 1).map((i) => from2(a[3 + 2 * i], a[4 + 2 * i])), n = a[1] << 7 | a[2]; if (a.length !== 133 || w.reduce((x, v) => x + v, 0) & 16383 || n > FACTORY + USERS) return broken;
  const data = new Uint8Array(SIZE); w.slice(1, 1 + NAME).forEach((v, i) => { data[i] = v & 255; }); range(WORDS).forEach((i) => setWord(data, FIRST + i, w[FIRST + i])); return { what: 'preset', id, n, data };
}
/** Last the ID and Link, Link twice: with the ID before and with the new one, because the unit listens to one ID only (with Link on: 0). */
const settingMessages = (id, d) => [...SET.map(([i, k]) => setValue(id, 1, i, sGet(d, k))), setValue(sGet(d, 'id'), 1, 10, sGet(d, 'link'))];
/** The settings among value messages, or null when they are not all there. */
function settingsFrom(list) { const got = new Map(list.map(parse).filter((m) => m?.what === 'value' && m.page === 1).map((m) => [m.at, m.v])); return SET.every(([i]) => got.has(i)) ? initSettings(Object.fromEntries(SET.map(([i, k]) => [k, got.get(i)]))) : null; }
/** The ID that the unit answers with after these settings. */
const idFor = (d) => (sGet(d, 'link') ? 0 : sGet(d, 'id'));

// ------------------------------------------------------------------ controllers 48-64 and 16-19, as the unit scales them (it sends them for a change on its panel)
const quot = Math.trunc, linear = (v, a, b) => a + (b - a > 127 ? quot(v * (b - a) / 127) : quot((b - a + 1) * v / 128));
const KNOB = [[-40, -30, -20, -15, -10, -5, 0], [0, 6, 8, 9, 10, 11, 15], [0, 3, 6, 8, 10, 12, 15], [0, 4, 6, 8, 9, 10, 12]].map((y) => [[0, 16, 44, 68, 94, 118, 127], y]).concat([[-30, 0, 0, 30], [-30, 0, 0, 30], [-18, 0, 0, 18]].map((y) => [[0, 62, 74, 127], y]));
function knob(k, v) { const [x, y] = KNOB[k], i = Math.max(0, x.findLastIndex((a, j) => j < x.length - 1 && v >= a)), n = x[i + 1] - x[i], d = y[i + 1] - y[i], p = v - x[i]; return y[i] + (d > n - 1 ? quot(d * p / (n - 1)) : quot((d + 1) * p / n)); }
const ORDER = Object.keys(V), limits = ORDER.map((k) => { const p = by(k); return p.options ? [0, p.options.length - 1] : [p.min, p.max]; });
/** The value of controller 48 + k. */
export const fromController = (k, v) => clampTo(KNOB[k] ? knob(k, v) : linear(v, ...limits[k]), ...limits[k]);
const chOf = (ctx) => (ctx?.channel ?? 0) & 15, isController = (raw, ctx) => raw?.length === 3 && raw[0] === (0xb0 | chOf(ctx));

// ------------------------------------------------------------------ reading
const unit = { target: 0, undo: [], g: null }; let session; const same = (api) => { if (api?.g) unit.g = api.g; if (api?.ctx && api.ctx.loaded !== session) { session = api.ctx.loaded; unit.undo = []; } }, liveId = (api) => (api.g?.ctx?.deviceId ?? api.ctx?.deviceId ?? 0) & 127;
const NO_ANSWER = `No answer. Connect both MIDI cables. On the ${UNIT}, compare the SysEx ID with the device ID here.`, placeText = (n) => (n > FACTORY ? `User ${n - FACTORY}` : n ? `Factory ${n}` : 'What plays');
const isRefusal = (raw) => raw?.length === 6 && raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x7e && raw[4] === 0;
const useId = (api, id) => { if (api.g && api.g.deviceId !== id) api.g.deviceId = id; if (api.ctx) api.ctx.deviceId = id; };
/** Asks who is there (every ID answers) and takes the ID of the unit. */
async function findId(api) {
  try { const r = await api.g.client.request(Uint8Array.from(IDENTITY), { match: (_m, raw) => raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[8] === MODEL, timeout: 700 }), id = (r.raw ?? r)[2]; if (id === liveId(api)) return null; useId(api, id); api.toast?.(`The ${UNIT} has SysEx ID ${id}. The device ID here is set to it.`, 'good', 6000); return id; } catch (err) { if (err?.cancelled) throw err; return null; }
}
async function ask(api, build, good, timeout = 900) {
  same(api); for (let k = 0; k < 3; k++) { const id = liveId(api), ok = (raw) => good(raw) ?? null; try { const r = await api.g.client.request(build(id), { match: (_m, raw) => ok(raw) !== null, timeout }); return ok(r.raw ?? r); } catch (err) { if (err?.cancelled) throw err; if (k === 1 && await findId(api) === null) break; } } throw new Error(NO_ANSWER);
}
/** Preset n, or null: this user place is empty. */
async function readPreset(api, n) { const r = await ask(api, (id) => askPreset(id, n), (raw) => { if (isRefusal(raw)) return { empty: true }; const m = parse(raw); return m?.what === 'preset' && m.n === n ? m : null; }); return r.empty ? null : r.data; }
async function readSettings(api) { const o = {}; for (const [i, k] of SET) o[k] = await ask(api, (id) => askValue(id, 1, i), (raw) => { const m = parse(raw); return m?.what === 'value' && m.page === 1 && m.at === i ? m.v : null; }); return initSettings(o); }
const whole = (ctx, d) => Object.assign([presetMessage(idOf(ctx), 0, d)], { sendKey: 'preset:edit' });
async function open(api, n) { const d = await readPreset(api, n); if (!d) throw new Error(`${placeText(n)} is empty.`); for (const m of whole({ deviceId: liveId(api) }, d)) await api.g.client.send(m); return d; }

// ------------------------------------------------------------------ storing, the backup, Put back
/** What messages change for good: the user presets [{n, data}] and the settings [{at, v}]. */
function writes(msgs) { const presets = new Map(), settings = new Map(); for (const m of msgs.map(parse)) { if (m?.what === 'preset' && m.n > FACTORY) presets.set(m.n, m.data); if (m?.what === 'value' && m.page === 1) settings.set(m.at, m.v); } return { presets: [...presets].map(([n, data]) => ({ n, data })), settings: [...settings].map(([at, v]) => ({ at, v })) }; }
const textFor = ({ presets: p, settings: s }) => [p.length === 1 ? placeText(p[0].n).toLowerCase() : p.length ? `${p.length} user presets` : '', s.length ? 'the settings' : ''].filter(Boolean).join(' and ');
async function keep(api, undo, what) { if (!api.g.host?.library?.put) return; await api.g.host.library.put({ device: api.g.entry.id, name: `Before a store: ${what}`, bytes: flat(undo), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: what a store replaced. Send it to put it back.` }); api.g.emit?.('library'); }
/** Before a write: read what it replaces, into the Branch Library and for "Put back". */
async function beforeWrite(api, msgs) {
  const w = writes(msgs), undo = []; let empty = 0; if (!w.presets.length && !w.settings.length) return true;
  for (const { n } of w.presets) { const d = await readPreset(api, n); if (d) undo.push(presetMessage(liveId(api), n, d)); else empty++; } if (w.settings.length) undo.push(...settingMessages(liveId(api), await readSettings(api)));
  if (undo.length) { await keep(api, undo, textFor(w)); unit.undo.push({ msgs: undo, empty }); if (unit.undo.length > 20) unit.undo.shift(); } return true;
}
/** After settings with another ID (or with Link) the unit listens to that ID. */
function follow(api, w) { const v = (i) => w.settings.find((s) => s.at === i)?.v; if (v(14) === undefined || v(10) === undefined) return; useId(api, v(10) ? 0 : v(14)); }
/** Read back what was stored; a preset that is different is stored once more. */
async function afterSend(api, msgs) {
  same(api); const w = writes(msgs), lost = [], unread = []; follow(api, w);
  for (const q of w.presets) { try { if (equal(await readPreset(api, q.n), q.data)) continue; await api.g.client.send(presetMessage(liveId(api), q.n, q.data)); if (!equal(await readPreset(api, q.n), q.data)) lost.push(placeText(q.n)); } catch (err) { if (err?.cancelled) throw err; unread.push(placeText(q.n)); break; } }
  if (w.settings.length && !unread.length) { try { const now = await readSettings(api); if (w.settings.some(({ at, v }) => { const s = SET.find((x) => x[0] === at); return s && sGet(now, s[1]) !== v; })) lost.push('Settings'); } catch (err) { if (err?.cancelled) throw err; unread.push('Settings'); } } return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write back what the last store replaced: ${textFor(writes(last.msgs))}?`, 'Put back'))) return false; const id = liveId(api), ms = last.msgs.map((m) => { const c = Uint8Array.from(m); c[4] = id; return c; });
    for (const m of ms) await api.g.client.send(m); unit.undo.splice(unit.undo.indexOf(last), 1); const r = await afterSend(api, ms), bad = [...r.lost, ...r.unread];
    if (bad.length) api.toast(`Not put back: ${bad.join(', ')}.`, 'warn', 10000); else api.toast(`The last store is undone.${last.empty ? ' Places that were empty stay full.' : ''}`, 'good'); api.g.emit?.('refresh'); return true;
  },
};

// ------------------------------------------------------------------ translator
const FAMILY = 'triplec', nearest = (list, v) => list.reduce((best, x, i) => (Math.abs(Math.log(x / v)) < Math.abs(Math.log(list[best] / v)) ? i : best), 0), ratioOf = (i) => (i === 0 ? 1 : i === 15 ? 100 : Number.parseFloat(RATIO[i]));
export function toCommon(d) {
  const env = isEnvelope(d), stage = env ? { type: 'envelope', threshold: get(d, 'threshold'), attackGain: get(d, 'low'), releaseGain: get(d, 'high'), attackMs: 4 * ATTACK[by('attack').get(d)], releaseMs: 2 * RELEASE[by('release').get(d)], gain: get(d, 'level') } : { type: isFull(d) ? 'compressor' : 'multiband compressor', threshold: get(d, 'threshold'), ratio: ratioOf(by('ratio').get(d)), attackMs: ATTACK[by('attack').get(d)], releaseMs: RELEASE[by('release').get(d)], gain: get(d, 'level'), ...(isFull(d) ? {} : { crossover: [HZ[by('loCross').get(d)], HZ[by('hiCross').get(d)]] }) };
  const effects = { dynamics: { type: stage.type, level: 1, stages: [stage] } }; if (bandsOn(d) && (get(d, 'low') || get(d, 'high'))) effects.eq = { type: 'Bands', level: 1, bands: [{ name: 'Low', kind: 'low shelf', hz: HZ[by('loCross').get(d)], gain: get(d, 'low') / 2 }, { name: 'High', kind: 'high shelf', hz: HZ[by('hiCross').get(d)], gain: get(d, 'high') / 2 }] };
  return { model: 1, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: UNIT, data: Array.from(d), match: hashBytes(d) } };
}
export function fromCommon(c, _base) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Preset (exact)'); const d = Uint8Array.from(x.data); if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: d, report: tidy(r) }; }
  const fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), dyn = live(fx.dynamics) ?? live(fx.compressor), stages = dyn ? (Array.isArray(dyn.stages) ? dyn.stages : [{ ...dyn, type: dyn.type || 'compressor' }]) : [], s = stages.find((q) => /comp|limit|dyna|envelope/i.test(q?.type ?? '')), d = initPreset(c?.name || 'Init', { ratio: 0, full: 1, limiter: 0 });
  const put = (k, v) => { const p = by(k); set(d, k, p.options ? clampTo(v, 0, p.options.length - 1) : clampTo(v, p.min, p.max)); };
  if (s) {
    r.mapped.push('Compressor'); const env = /envelope/i.test(s.type), multi = /multi/i.test(s.type); put('envelope', +env); put('full', +!multi); if (num(s.threshold)) put('threshold', s.threshold); put('ratio', num(s.ratio) && s.ratio > 1 ? (s.ratio > 90 ? 15 : 1 + nearest(RATIO.slice(1, 15).map(Number.parseFloat), s.ratio)) : /limit/i.test(s.type) ? 15 : num(s.ratio) ? 0 : 8);
    if (s.attackMs > 0) put('attack', nearest(ATTACK, s.attackMs / (env ? 4 : 1))); if (s.releaseMs > 0) put('release', nearest(RELEASE, s.releaseMs / (env ? 2 : 1))); if (num(s.gain)) put('level', s.gain); if (env) { put('low', s.attackGain ?? 0); put('high', s.releaseGain ?? 0); } if (multi && Array.isArray(s.crossover)) { put('loCross', nearest(HZ, s.crossover[0] || 250)); put('hiCross', nearest(HZ, s.crossover[1] || 4000)); }
    for (const q of stages) if (q !== s) r.dropped.push(`Effect ${q?.type || 'dynamics'}`);
  } else r.dropped.push('No compressor: the preset does nothing');
  const own = s && fx.eq?.type === 'Bands' && /multi/i.test(s.type); if (own) { put('low', 2 * (fx.eq.bands?.[0]?.gain ?? 0)); put('high', 2 * (fx.eq.bands?.[1]?.gain ?? 0)); r.mapped.push('Levels of the bands'); }
  for (const k of Object.keys(fx)) if (fx[k] && !['dynamics', ...(fx.dynamics ? [] : ['compressor']), ...(own ? ['eq'] : [])].includes(k)) r.dropped.push(`Effect ${k}`); return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the pages
const nameIn = (ctx, bank, i) => String(ctx?.names?.preset?.get?.(`${bank}:${i}`) || '').trim(), store = (i, ctx, d) => [presetMessage(idOf(ctx), FACTORY + i + 1, d)];
const presetObject = {
  key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: SIZE, init: () => initPreset(), params, cols: 4, category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon, layout: [{ group: G.mode, wide: true }, { group: G.dyn, wide: true }, { group: G.bands, wide: true }, { group: G.out }],
  sendParam: (p, _v, d, ctx) => Object.assign([setValue(idOf(ctx), 0, p.idx, p.get(d))], { sendKey: `preset:${p.key}` }),
  receive: (raw, d, ctx) => { const m = parse(raw), v = m?.what === 'value' && !m.page ? [m.at, m.v] : isController(raw, ctx) && raw[1] >= 48 && raw[1] <= 64 ? [raw[1] - 48, fromController(raw[1] - 48, raw[2])] : null; if (m?.what === 'preset' && !m.n) return m.data; if (!v) return null; const o = change(Uint8Array.from(d), ORDER[v[0]], v[1]); return equal(o, d) ? null : o; },
  name: nameOf, setName, nameField: { length: NAME, get: (d) => nameOf(d), set: setName, help: 'Up to 20 characters. The display shows the first 16', send: (d, ctx) => whole(ctx, d) },
  note: 'Changes play at once and are not stored. Store keeps them. The page follows the knobs and keys of the unit when Controllers is on in the settings.', target: { label: 'Preset', title: 'The user preset for Send as a file', options: (ctx) => range(USERS).map((i) => { const t = nameIn(ctx, 1, i); return [i, `${i + 1}${t && t !== EMPTY ? ` ${t}` : ''}`]; }), value: () => unit.target, set: (v) => { unit.target = Number(v); } },
  fetch: (api) => readPreset(api, 0), toSyx: (d, ctx) => presetMessage(idOf(ctx), FACTORY + 1 + unit.target, d), fromSyx: (msgs) => msgs.map(parse).find((m) => m?.what === 'preset')?.data ?? null,
  sendAll: { label: 'Send', title: 'Send the whole preset: heard, not stored', memory: false, build: (d, ctx) => [presetMessage(idOf(ctx), 0, d)] }, actions: [putBack],
  slots: {
    label: 'Presets', banks: [[0, 'Factory 1-50'], [1, 'User 1-100']], count: (b) => (b ? USERS : FACTORY), slotLabel: (_b, i) => String(i + 1), name: nameOf, writable: (b) => b === 1, scanNote: () => 'It takes about 15 seconds. The sound does not change.',
    note: (b) => (b ? 'Edit opens a preset here and plays it.' : 'Edit opens a preset here and plays it. The unit cannot store factory presets.'),
    fetch: (api, b, i) => { if (b) unit.target = i; return open(api, b * FACTORY + i + 1); }, play: async (api, b, i) => { await open(api, b * FACTORY + i + 1); }, fetchName: async (api, b, i) => { const d = await readPreset(api, b * FACTORY + i + 1); return d ? nameOf(d) : EMPTY; },
    scanBank: async (api, b, onName, stop) => { for (const i of range(b ? USERS : FACTORY)) { if (stop?.()) return; const d = await readPreset(api, b * FACTORY + i + 1); onName(i, d ? nameOf(d) : EMPTY); } },
    store: (b, i, ctx, d) => { if (!b) throw new Error('The factory presets cannot be replaced.'); return store(i, ctx, d); }, stored: async (api, _b, i, d) => { const r = await afterSend(api, store(i, { deviceId: liveId(api) }, d)); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
    storeQuestion: (b, i, ctx, d) => { const was = nameIn(ctx, b, i); return `Store "${nameOf(d)}" as user preset ${i + 1}?${was === EMPTY ? ' The place is empty.' : ` It replaces ${was ? `"${was}"` : 'what is there'}.`}`; },
  },
};
/** Controllers 16-19 as settings: input level, digital input gain, output level, bypass. */
function settingFromController(d, c, v) {
  const o = Uint8Array.from(d); if (c === 16) setInput(o, quot(v * 24 / 127) - 6); else if (c === 17) sSet(o, 'digitalGain', linear(v, -100, 6)); else if (c === 18) sSet(o, 'outLevel', linear(v, -100, 0)); else if (c === 19) sSet(o, 'bypass', linear(v, 0, 1)); else return null; return equal(o, d) ? null : o;
}
const settingsObject = {
  key: 'settings', mainlib: false, page: 'Settings', icon: '⚙', label: 'Settings', size: SETTINGS, init: () => initSettings(), params: settingParams, cols: 4, layout: [{ group: 'Input' }, { group: 'Output' }, { group: 'MIDI', wide: true }], fetch: readSettings,
  sendParam: (p, _v, d, ctx) => {
    const id = idOf(ctx), k = p.key; if (k === 'inputLevel') return Object.assign(['inRange', 'inLevel'].map((q) => setValue(id, 1, SET[sAt(q)][0], sGet(d, q))), { sendKey: 'set:in' });
    if ((k === 'id' || k === 'link') && unit.g) { const g = unit.g, next = idFor(d); setTimeout(() => { g.deviceId = next; }, 0); } return Object.assign([setValue(id, 1, SET[sAt(k)][0], sGet(d, k))], { sendKey: `set:${k}` });
  },
  receive: (raw, d, ctx) => { const m = parse(raw), s = m?.what === 'value' && m.page === 1 ? SET.find((q) => q[0] === m.at) : null; if (s) { const o = sSet(Uint8Array.from(d), s[1], m.v); return equal(o, d) ? null : o; } return isController(raw, ctx) ? settingFromController(d, raw[1], raw[2]) : null; },
  note: 'Changes work at once. Status Bits and View Angle have no MIDI message: set them on the unit.',
  sendAll: { label: 'Send', title: 'Send all settings to the unit', memory: true, question: (d) => `Replace the settings of the unit?${sGet(d, 'channel') ? '' : ' Its MIDI channel is Off: program changes and controllers stop.'}${sGet(d, 'clock') === 2 ? ' The clock is Digital: without a digital signal there is no sound.' : ''}`, build: (d, ctx) => settingMessages(idOf(ctx), d) }, actions: [putBack],
  toSyx: (d, ctx) => flat(settingMessages(idOf(ctx), d)), fromSyx: settingsFrom,
};

// ------------------------------------------------------------------ files and the definition
const settingName = (at) => settingParams.find((p) => p.key === SET.find((s) => s[0] === at)?.[1])?.label ?? (at === 3 || at === 7 ? 'Input level' : `setting ${at}`);
function describe(raw) { const m = parse(raw); if (!m) return null; return { ask: () => `${UNIT} request: ${placeText(m.n).toLowerCase()}`, askValue: () => `${UNIT} request: ${m.page ? settingName(m.at) : by(ORDER[m.at])?.label ?? m.at}`, value: () => `${UNIT} ${m.page ? settingName(m.at) : by(ORDER[m.at]).label} = ${m.v}`, preset: () => `${UNIT} ${placeText(m.n).toLowerCase()} "${nameOf(m.data)}"`, test: () => `${UNIT} factory test`, broken: () => `${UNIT}: damaged message`, other: () => `${UNIT} message ${m.op.toString(16)}h` }[m.what](); }
function libraryItems(msgs) {
  const items = [], isSetting = (raw) => { const m = parse(raw); return m?.what === 'value' && m.page === 1; }, all = msgs.filter(isSetting), data = settingsFrom(all); if (data) items.push({ key: 'settings', label: 'Settings', name: '', object: 'settings', data, msgs: all.map((r) => Uint8Array.from(r)) });
  msgs.forEach((raw, i) => { if (data && isSetting(raw)) return; const m = parse(raw), bytes = [Uint8Array.from(raw)]; items.push(m?.what === 'preset' ? { key: `p${m.n}-${i}`, label: placeText(m.n), name: nameOf(m.data), object: 'preset', data: m.data, msgs: bytes } : { key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: bytes }); }); return items;
}
const sendQuestion = (msgs) => { const w = writes(msgs), t = textFor(w); return t ? { title: 'Store', ok: 'Send', text: `This replaces ${t}.`, more: 'The editor reads what is replaced first and keeps it in the Branch Library.' } : null; };
const dumpSpec = (g) => { const api = { g, get ctx() { return g.ctx; }, toast() {} }; return {
  text: `The settings, ${FACTORY} factory presets and all user presets. It takes about 30 seconds. The sound does not change.`, name: 'Everything', what: 'the settings and all presets', notes: `${UNIT}: settings and all presets. Send it to put the settings and the user presets back; the unit does not store factory presets.`,
  plan: () => [{ label: 'Settings', read: async () => { const d = await readSettings(api); g.setObjectData?.('settings', d); return flat(settingMessages(liveId(api), d)); } }, ...range(FACTORY + USERS).map((k) => ({ label: placeText(k + 1), read: async () => { const d = await readPreset(api, k + 1), bank = +(k >= FACTORY); g.setSlotName?.('preset', bank, k - bank * FACTORY, d ? nameOf(d) : EMPTY); return d && presetMessage(liveId(api), k + 1, d); } }))],
}; };
const skipOnSend = (raw) => { if (raw?.[0] === 0xff) return 'a reset message'; const m = parse(raw); if (!m || m.what === 'ask' || m.what === 'askValue' || m.what === 'value') return null; if (m.what === 'preset') return m.n && m.n <= FACTORY ? 'factory preset(s), which the unit does not store' : null; return { broken: 'message(s) that are damaged', test: 'message(s) of the factory test' }[m.what] ?? 'message(s) of an unknown kind'; };
/** The ID of the unit goes into messages of files. */
function rewriteOnSend(raw, ctx) { const m = parse(raw); if (!m || !ctx || m.id === idOf(ctx) || !['preset', 'value', 'ask', 'askValue'].includes(m.what)) return null; const c = Uint8Array.from(raw); c[4] = idOf(ctx); return [c]; }
/** Pauses in ms after the message: a preset that is stored goes into the flash memory, another input or clock mutes the unit for a moment. */
const gapAfter = (b) => { const m = b[0] === 0xf0 ? parse(b) : null; return m?.what === 'preset' ? (m.n ? 500 : 60) : m?.what === 'value' ? (m.page ? (m.at === 0 || m.at === 2 ? 400 : 20) : 2) : 0; };

// ------------------------------------------------------------------ simulator
const DEMO = [['Tight Bass', { style: 6, threshold: -24, ratio: 9, loCross: 7 }], ['Soft Voice', { style: 3, threshold: -18, ratio: 7, attack: 6 }], ['Punchy Kit', { style: 4, peak: 1, ahead: 1, low: 4, high: 6 }], ['Wide Mix', { style: 1, low: 3, high: 5, drg: 3 }], ['One Band', { full: 1, ratio: 10 }], ['More Attack', { envelope: 1, low: 8, high: -6, attack: 5 }], ['Long Tail', { envelope: 1, low: -3, high: 9, release: 8 }], ['Loud Guitar', { style: 5, threshold: -30, level: 9 }], ['Calm Speech', { style: 2, threshold: -26, ratio: 8 }], ['Brass Hold', { style: 7, ratio: 12, side: 0 }]];
export const demoPreset = (n) => initPreset(`${DEMO[n % 10][0]}${n > 9 ? ` ${1 + Math.floor(n / 10)}` : ''}`, { ...DEMO[n % 10][1], ...(n > 9 ? { level: (n % 13) - 6 } : {}) });
/** A unit for demo mode and the tests, by the rules of the unit's program. The first ten user places are full, the others empty. */
export function simulate() {
  const st = { settings: initSettings(), factory: range(FACTORY).map(demoPreset), user: range(USERS).map((i) => (i < 10 ? setName(demoPreset(9 - i), `My Preset ${i + 1}`) : null)), edit: demoPreset(0), number: 1, bank: 0 }, held = (n) => (n === 0 ? st.edit : n <= FACTORY ? st.factory[n - 1] : st.user[n - FACTORY - 1] ?? null), listens = (c) => sGet(st.settings, 'link') || sGet(st.settings, 'channel') === 17 || sGet(st.settings, 'channel') === c + 1;
  const load = (n) => { const d = held(n); if (d) { st.edit = Uint8Array.from(d); st.number = n; } };
  return {
    state: st,
    handle(b) {
      const id = idFor(st.settings), out = id === 127 ? 0 : id; if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1 && (b[2] === 0x7f || b[2] === id)) return [Uint8Array.from([0xf0, 0x7e, out, 6, 2, 0, 0x20, 0x1f, MODEL, 0, 0, 0, 0, 0, 0, 0, 0xf7])];
      if ((b[0] & 0xf0) === 0xc0 && listens(b[0] & 15)) { const mode = sGet(st.settings, 'bank'), user = mode ? mode === 2 : st.bank; if (b[1] < (user ? USERS : FACTORY)) load(b[1] + 1 + (user ? FACTORY : 0)); return []; }
      if ((b[0] & 0xf0) === 0xb0 && listens(b[0] & 15)) { if (b[1] === 32 || b[1] === 0) { st.bank = +(b[2] > 0); return []; } if (sGet(st.settings, 'cc')) { if (b[1] >= 48 && b[1] <= 64) change(st.edit, ORDER[b[1] - 48], fromController(b[1] - 48, b[2])); else st.settings = settingFromController(st.settings, b[1], b[2]) ?? st.settings; } return []; }
      const m = b[0] === 0xf0 ? parse(b) : null; if (!m || (m.id !== id && id !== 127)) return []; const s = (m.what === 'value' || m.what === 'askValue') && m.page ? SET.find((q) => q[0] === m.at) : null;
      if (m.what === 'ask') { const d = m.n <= FACTORY + USERS && held(m.n); return [d ? presetMessage(out, m.n, d) : Uint8Array.from([0xf0, 0x7e, out, 0x7e, 0, 0xf7])]; }
      if (m.what === 'askValue') return m.page ? [setValue(out, 1, m.at, s ? sGet(st.settings, s[1]) : 0)] : ORDER[m.at] ? [setValue(out, 0, m.at, get(st.edit, ORDER[m.at]))] : [];
      if (m.what === 'value') { if (m.page) { if (s) sSet(st.settings, s[1], clampTo(m.v, s[2], s[3])); } else change(st.edit, ORDER[m.at], clampTo(m.v, ...limits[m.at])); return []; } if (m.what === 'preset') { if (!m.n) st.edit = m.data; else if (m.n > FACTORY) st.user[m.n - FACTORY - 1] = m.data; } return [];
    },
  };
}

export const def = {
  unitSetup: [
    { name: 'MIDI cables', value: 'Both, IN and OUT', where: 'On the back', need: 'reading.', required: true },
    { name: 'SysEx ID', value: 'The device ID of this page', where: 'I/O menu, SysEx ID', need: 'everything.', required: true, more: 'When you press Read, the editor finds the ID of the unit and uses it.' },
    { name: 'MIDI Chan', value: 'The MIDI channel here, or Omni', where: 'I/O menu, MIDI Chan', need: 'the page to follow the unit.', more: 'With Omni the unit sends on channel 1.' }, { name: 'MIDI CC', value: 'On', where: 'I/O menu, MIDI CC', need: 'the page to follow the unit.' },
  ],
  coverage: 'Edits every value of a preset live: compressor, bands, envelope mode, crossover, sidechain and output. Reads all 150 presets, stores the 100 user presets, edits the settings and follows the knobs of the unit. Software 1.02. Checked with the unit\'s own program in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x20, 0x1f], model: MODEL, deviceIdDefault: 0 }, identity: { family: [MODEL, 0], model: [0, 0] }, keyboard: false, minGap: 2, gapAfter, describe, recognise: (raw) => ['preset', 'value'].includes(parse(raw)?.what), isOwn: isOurs, isRequest: (raw) => ['ask', 'askValue'].includes(parse(raw)?.what),
  completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry), completeDumpTitle: 'Read the settings and all presets and save them in the Branch Library', skipOnSend, rewriteOnSend, simulate, libraryItems, sendQuestion, beforeWrite, afterSend, objects: [presetObject, settingsObject],
  midiNotes: [
    'SysEx F0 00 20 1F <SysEx ID> 47 <type> <data> F7. Numbers have 14 bits, the high seven first; negative numbers are 16384 less.',
    '45 <number> asks for a preset: 0 = what plays, 1-50 factory, 51-150 user. The answer is type 20. For an empty place it is F0 7E <ID> 7E 00 F7.',
    '20 00 <number> <64 words> <check>: a preset. All words and the check make 0. Number 0 is heard at once, 51-150 store at once.',
    '22 <page> <item> <value> sets one value, 47 <page> <item> asks for it. Page 0: the 17 values of the preset. Page 1: the settings.',
    'Controllers 48-64 are the 17 values, 16 the input level, 17 the digital input gain, 18 the output level, 19 the bypass. The unit sends the same for a change on its panel.',
    'Program changes load presets by the setting Program changes. The unit ignores notes. Not sent by the editor: type 7E, the factory test.',
  ],
};
export default def;
export const _test = { V, ORDER, SET, by, params, settingParams, sGet, sSet, unit, writes, beforeWrite, afterSend, putBack, readPreset, readSettings, dumpSpec, inputOf, limits, idFor, settingFromController, presetObject, settingsObject };
