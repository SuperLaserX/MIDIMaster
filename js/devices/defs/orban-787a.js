// Orban 787A Programmable Mic Processor (software 4.0) with its second channel, the 787ASL: the editor from the unit's own program; the names of the
// controls are those of its panel. See docs/devices/orban-787a.md.
//
// Two objects with the same controls: channel A (the 787A) and channel B (the 787ASL). The unit takes and gives the "front panel" of a channel (what plays)
// and the 100 presets of a channel as one message. So an edit sends the whole front panel; a store sends it too and then tells the unit to keep it as preset n.
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';

const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i), clampTo = (v, a, b) => Math.max(a, Math.min(b, v));
const chOf = (ctx) => (ctx?.channel ?? 0) & 15, u8 = (a) => Uint8Array.from(a), equal = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);
export const UNIT = '787A', SIZE = 20, N = 100, BANK = N * SIZE, SIDES = ['A', 'B'], maskOf = (side) => 1 << side;
/** Bytes of a preset: 0-16 are the registers of the audio board, 17-19 are free. */
export const F = { flags: 0, input: 1, release: 2, effects: 3, gate: 5, depth: 6, deess: 7, low: 8, mid: 11, high: 14 };
const FLAG = { eq: 1, noGate: 4, deess: 8, mute: 0x80 };

// ------------------------------------------------------------------ the unit's tables: [byte, what the display shows x 10]
const halves = (n) => range(n).map((i) => 5 * i);
const LEVELS = [255, 241, 227, 215, 203, 191, 181, 170, 161, 152, 143, 135, 128, 121, 114, 108, 102, 96, 90, 85, 81, 76, 72, 68, 64, 60, 57, 54, 51, 48, 45, 43, 40, 38, 36, 34, 32, 30, 29, 27, 26, 24, 23, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
const DOWN = [...halves(52), 260, 270, 280, 290, 300, 310, 325, 340, 360, 385, 420, 480].map((v) => -v), OFF = null;
const pairs = (bytes, shown) => bytes.map((b, i) => [b, shown[i]]).reverse(); // up on the unit's keys = up here
/** Each list goes from the lowest to the highest value of the UP key; OFF (-inf in the equaliser) is null. */
export const T = {
  input: pairs([8, 9, 10, 11, 13, 14, 15, 16, 17, 18, 19, 20, 21, 23, 24, 26, 27, 29, 30, 32, 34, 36, 38, 40, 43, 45, 48, 51, 54, 57, 60, 64, 68, 72, 76, 81, 85, 90, 96, 102, 108, 114, 121, 128, 135, 143, 152, 161, 170, 181, 191, 203, 215, 227, 241, 255], [50, 40, 30, 20, 10, ...halves(51).map((v) => -v)]),
  release: pairs([222, 171, 155, 133, 111, 89, 67, 53, 44, 35, 27, 22, 18, 16, 14, 12, 11, 10, 9, 8, 7, 6, 5, 4], [500, 400, 350, 300, 250, 200, 150, 120, 100, 80, 60, 50, 40, 35, 31, 28, 25, 22, 20, 18, 16, 14, 12, 10]),
  level: pairs([...LEVELS, 0], [...range(33).map((i) => 160 - 5 * i), ...range(20, 1).map((i) => -5 * i), ...[110, 120, 130, 140, 150, 160, 180, 200, 225, 260, 300].map((v) => -v), OFF]),
  gate: pairs([...LEVELS.slice(0, 57), 0], [...DOWN.slice(0, 57), OFF]),
  depth: pairs([0, 14, 28, 41, 53, 64, 75, 85, 95, 104, 112, 120, 128, 135, 142, 148, 154, 160, 165, 170, 175, 180, 184, 188, 192, 196, 199, 202, 205, 208, 211, 214, 216, 218, 220, 222, 224, 226, 228, 230, 232, 234, 236, 237, 238, 239, 240, 241, 242, 243, 244], DOWN.slice(0, 51)),
  deess: pairs(LEVELS, DOWN),
  width: pairs([250, 225, 200, 175, 150, 125, 100, 75, 60, 50, 40, 30, 25, 20, 15, 10, 5], [50, 45, 40, 35, 30, 25, 20, 15, 12, 10, 8, 6, 5, 4, 3, 2, 1]),
};
/** The place of byte b in a list; the unit's own bytes are all in it, another one gets the nearest. */
export const placeOf = (list, b) => list.reduce((best, [x], i) => (Math.abs(x - b) < Math.abs(list[best][0] - b) ? i : best), 0);
const nearestShown = (list, x) => list.reduce((best, [, v], i) => (v !== OFF && (list[best][1] === OFF || Math.abs(v - x) < Math.abs(list[best][1] - x)) ? i : best), 0);
const dB = (v) => `${v > 0 ? '+' : ''}${(v / 10).toFixed(1)} dB`;
const BANDS = [['low', 'LOW', 12, 253, 2.5], ['mid', 'MID', 7, 255, 30], ['high', 'HIGH', 7, 255, 60]]; // key, name, lowest and highest frequency byte, Hz in a step
/** The frequency as the display rounds it. */
export function hzText(b, step) { const hz = Math.floor(b * step); return hz < 1000 ? `${hz} Hz` : hz < 10000 ? `${(hz / 1000).toFixed(2)} kHz` : `${(Math.floor(hz / 100) / 10).toFixed(1)} kHz`; }

// ------------------------------------------------------------------ a preset
/** Everything flat and off: our own start values. */
export function initPreset() { const d = new Uint8Array(SIZE); d.set([0x40 | FLAG.noGate, 14, 22, 0, 255, 0, 0, 255, 40, 100, 50, 40, 34, 50, 40, 100, 50]); return d; }
/** As it goes to the unit: without the bit that mutes the output. */
const clean = (d) => { const o = u8(d.subarray(0, SIZE)); o[F.flags] &= ~FLAG.mute; return o; };
const on = { eq: (d) => !!(d[0] & FLAG.eq), gate: (d) => !(d[0] & FLAG.noGate), deess: (d) => !!(d[0] & FLAG.deess) };
const shownAt = (list, b) => list[placeOf(list, b)][1];
/** The unit has no names: the input attenuator, the release and what is on. */
export const summary = (d) => [`${dB(shownAt(T.input, d[F.input])).replace(' dB', '')} dB, ${(shownAt(T.release, d[F.release]) / 10).toFixed(1)} dB/s`, on.eq(d) ? 'EQ' : '', on.gate(d) ? 'gate' : '', on.deess(d) ? 'de-ess' : ''].filter(Boolean).join(', ');

// ------------------------------------------------------------------ messages: F0 00 00 21 <channel - 1> 01 <function> <1 A, 2 B, 3 both> ... F7
export const FN = { memory: 0x01, panel: 0x02, askMemory: 0x41, askPanel: 0x42, store: 0x62 };
const HEAD = [0xf0, 0, 0, 0x21];
const pack = (d) => Array.from(d).flatMap((v) => [v & 0x7f, v >> 7]);
export const msg = (ch, fn, mask, data = []) => u8([...HEAD, ch, 1, fn, mask, ...data, 0xf7]);
export const askMemory = (ch, side) => msg(ch, FN.askMemory, maskOf(side)), askPanel = (ch, side) => msg(ch, FN.askPanel, maskOf(side));
export const panelMessage = (ch, side, d) => msg(ch, FN.panel, maskOf(side), pack(clean(d)));
export const memoryMessage = (ch, side, bank) => msg(ch, FN.memory, maskOf(side), pack(bank));
/** The unit stores the front panel of this channel as preset n (1-99). Not in the manual. */
export const storeMessage = (ch, side, n) => msg(ch, FN.store, maskOf(side), [n - 1]);
/** Program change: preset n into channel A, by its MIDI channel (and into B where B has the same one). */
export const recallMessage = (ch, n) => u8([0xc0 | ch, n ? n - 1 : 127]);
/** {ch, fn, what: memory, panel, ask, store, broken, other; mask, data: [of A, of B], n} */
export function parse(raw) {
  if (!(raw?.length > 8) || HEAD.some((v, i) => raw[i] !== v) || raw[4] > 15 || raw[5] !== 1 || raw[raw.length - 1] !== 0xf7) return null;
  const ch = raw[4], fn = raw[6], mask = raw[7], a = raw.slice(8, -1), out = (what, more) => ({ ch, fn, mask, what, ...more }), size = { 0x01: BANK, 0x02: SIZE, 0x21: SIZE }[fn];
  if (mask < 1 || mask > 3) return out('broken');
  if (size) { // (the manual gives 21h for the front panel; software 4.0 sends and takes 02h)
    const sides = [0, 1].filter((s) => mask & maskOf(s)); if (a.length !== 2 * size * sides.length || a.some((v, i) => (i % 2 ? v > 1 : v > 127))) return out('broken');
    const data = [null, null]; sides.forEach((s, k) => { data[s] = Uint8Array.from({ length: size }, (_, i) => a[2 * (k * size + i)] | (a[2 * (k * size + i) + 1] << 7)); }); return out(size === BANK ? 'memory' : 'panel', { data });
  }
  if (fn === FN.askMemory || fn === FN.askPanel) return a.length ? out('broken') : out('ask', { memory: fn === FN.askMemory });
  if (fn === FN.store) return a.length === 1 && a[0] < N - 1 ? out('store', { n: a[0] + 1 }) : out('broken');
  return out('other');
}
export const storeMessages = (ch, side, n, d) => [panelMessage(ch, side, d), storeMessage(ch, side, n)];
const presetOf = (bank, n) => bank.slice(SIZE * n, SIZE * (n + 1));

// ------------------------------------------------------------------ what the editor knows of the unit, for one connection
/** presets: the 100 of each channel as read last; undo: what stores replaced. */
export const unit = { presets: [null, null], saved: [false, false], undo: [], target: [1, 1] };
let session; export function forget() { Object.assign(unit, { presets: [null, null], saved: [false, false], undo: [] }); }
const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } };
const KEYS = ['a', 'b'];
async function ask(api, bytes, ok, timeout) {
  same(api.ctx);
  try { const r = await api.g.client.request(bytes, { match: (_m, raw) => { const m = parse(raw); return !!m && ok(m); }, timeout }); return parse(r.raw ?? r); } catch (err) { if (err?.cancelled) throw err; throw new Error(`No answer. On the ${UNIT}, check the MIDI channel (MODE, "chn").`); }
}
export const readPanel = async (api, side) => (await ask(api, askPanel(chOf(api.ctx), side), (m) => m.what === 'panel' && m.data[side], 1500)).data[side];
/** The 100 presets of a channel: 1.3 s. */
export async function readPresets(api, side) { const bank = (await ask(api, askMemory(chOf(api.ctx), side), (m) => m.what === 'memory' && m.data[side], 5000)).data[side]; unit.presets[side] = bank; nameAll(api.g, side); return bank; }
const nameAll = (g, side) => { const bank = unit.presets[side]; range(N).forEach((n) => g?.setSlotName?.(KEYS[side], n ? 0 : 1, n ? n - 1 : 0, summary(presetOf(bank, n)))); };
/** Channel A loads by program change. The MIDI channel of B cannot be read, so B gets the preset as a front panel. */
async function load(api, side, n) {
  const ch = chOf(api.ctx); same(api.ctx); await api.g.client.send(side ? panelMessage(ch, side, presetOf(await readPresets(api, side), n)) : recallMessage(ch, n));
  if (n) unit.target[side] = n; return readPanel(api, side);
}
/** What the messages leave in the presets of each channel they write: [Map of preset number to its bytes, or to null where that is not known]. */
function writes(msgs) {
  const out = [null, null], plays = [null, null];
  for (const raw of msgs) {
    const m = parse(raw); if (!m) { if ((raw[0] & 0xf0) === 0xc0) plays.fill(null); continue; }
    [0, 1].filter((s) => m.mask & maskOf(s)).forEach((s) => { if (m.what === 'panel') plays[s] = clean(m.data[s]); if (m.what === 'store') (out[s] ??= new Map()).set(m.n, plays[s]); if (m.what === 'memory') out[s] = new Map(range(N).map((n) => [n, presetOf(m.data[s], n)])); });
  }
  return out;
}
/** Before the presets of a channel are written: read them now, keep them for Put back and once in the Branch Library. */
async function beforeWrite(api, msgs) {
  same(api.ctx); const undo = [], w = writes(msgs);
  for (const side of [0, 1]) {
    if (!w[side]) continue; undo.push(memoryMessage(chOf(api.ctx), side, await readPresets(api, side)));
    if (!unit.saved[side] && api.g.host?.library?.put) { await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of the presets of channel ${SIDES[side]} before a store`, bytes: undo.at(-1), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: presets 0-99. Send it to put them back.` }); api.g.emit?.('library'); }
    unit.saved[side] = true;
  }
  if (undo.length) { unit.undo.push(undo); if (unit.undo.length > 10) unit.undo.shift(); }
  return true;
}
/** The presets are read back. */
async function afterSend(api, msgs) {
  const lost = [], unread = [], w = writes(msgs);
  for (const side of [0, 1]) { if (!w[side]) continue; try { const got = await readPresets(api, side), bad = [...w[side]].filter(([n, d]) => d && !equal(presetOf(got, n), d)).map(([n]) => n); if (bad.length) lost.push(bad.length === N ? `the presets of channel ${SIDES[side]}` : `channel ${SIDES[side]}: preset ${bad.slice(0, 6).join(', ')}${bad.length > 6 ? ' and others' : ''}`); } catch { unread.push(`channel ${SIDES[side]}`); } }
  return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write the presets it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write the presets as they were before the last store?', 'Put back'))) return false;
    for (const m of last) await api.g.client.send(m); const back = await afterSend(api, last);
    if (back.lost.length || back.unread.length) { api.toast(`Not put back: ${[...back.lost, ...back.unread].join('; ')}.`, 'warn', 10000); return true; }
    unit.undo.splice(unit.undo.indexOf(last), 1); api.toast('The last store is undone. Load the preset again to hear it.', 'good'); api.g.emit?.('refresh'); return true;
  },
};

// ------------------------------------------------------------------ controls
const G = { comp: 'Compressor', gates: 'Gates', eq: 'Equaliser', deess: 'De-esser', fx: 'Effects return' };
const num = (t) => { const v = parseFloat(String(t).replace(',', '.').replace('−', '-')); return Number.isFinite(v) ? v : null; };
const listed = (key, label, group, offset, list, help, { text = dB, off = 'OFF', ...more } = {}) => ({
  key, label, group, offset, min: 0, max: list.length - 1, help, get: (d) => placeOf(list, d[offset]), set: (d, v) => { d[offset] = list[v][0]; }, format: (v) => (list[v][1] === OFF ? off : text(list[v][1])),
  parse: (t) => { if (/off|inf|∞/i.test(t)) return list[0][1] === OFF ? 0 : null; const v = num(t); return v === null ? null : nearestShown(list, 10 * v); }, ...more,
});
const flag = (key, label, group, bit, inverted, help) => ({ key, label, group, offset: F.flags, options: [[0, 'Off'], [1, 'On']], control: 'switch', relayout: true, help, get: (d) => ((d[0] & bit ? 1 : 0) ^ (inverted ? 1 : 0)), set: (d, v) => { d[0] = (d[0] & ~bit) | (!!v !== !!inverted ? bit : 0); } });
/** The display cuts digits off: the byte that shows what was typed, else the nearest. */
const parseHz = (lo, hi, step) => (t) => { const v = num(t); if (v === null) return null; const x = (/k/i.test(t) ? 1000 * v : v) / step, near = clampTo(Math.round(x), lo, hi), up = clampTo(Math.ceil(x - 1e-6), lo, hi), said = (y) => num(hzText(y, step)) * (/k/.test(hzText(y, step)) ? 1000 : 1); return Math.abs(said(up) - x * step) < 0.01 ? up : near; };
export const params = [
  listed('input', 'INPUT ATTEN', G.comp, F.input, T.input, 'Level into the compressor: the higher, the more gain reduction'),
  listed('release', 'RELEASE TIME', G.comp, F.release, T.release, 'How fast the gain comes back', { text: (v) => `${(v / 10).toFixed(1)} dB/s` }),
  flag('noise', 'NOISE gate', G.gates, FLAG.noGate, true, 'Makes the sound below the threshold quieter by DEPTH'),
  listed('gate', 'THRESHOLD', G.gates, F.gate, T.gate, 'For the compressor gate and the noise gate. Below it the compressor goes slowly to 10 dB of gain reduction, so that noise does not come up. OFF: no gate'),
  listed('depth', 'DEPTH', G.gates, F.depth, T.depth, 'How much quieter the noise gate makes the sound'),
  flag('eq', 'EQ', G.eq, FLAG.eq, false, 'The three bands on or off'),
  ...BANDS.flatMap(([key, name, lo, hi, step]) => [
    listed(`${key}Gain`, `${name} BOOST/CUT`, G.eq, F[key], T.level, `Boost or cut of the ${key} band`, { off: '-∞ dB' }),
    { key: `${key}Freq`, label: `${name} CENTER FREQ`, group: G.eq, offset: F[key] + 1, min: lo, max: hi, format: (v) => hzText(v, step), parse: parseHz(lo, hi, step), help: `Centre of the ${key} band` },
    listed(`${key}Width`, `${name} BANDWIDTH`, G.eq, F[key] + 2, T.width, `Width of the ${key} band`, { text: (v) => `${(v / 10).toFixed(1)} oct` }),
  ]),
  flag('deessOn', 'DE-ESSER', G.deess, FLAG.deess, false, 'Lowers sharp S sounds (above 6 kHz)'),
  listed('deess', 'THRESHOLD', G.deess, F.deess, T.deess, 'The lower, the more de-essing'),
  listed('effects', 'LEVEL', G.fx, F.effects, T.level, 'Level of the signal that comes back from an external effect. OFF: no return'),
];
/** Q of a peak that is w octaves wide. */
export const qOf = (w) => 1 / (2 * Math.sinh((Math.LN2 / 2) * w));
const groupInfo = { [G.eq]: { eq: { range: 18, bands: BANDS.map(([key, name]) => ({ type: 'peak', freq: `${key}Freq`, gain: `${key}Gain`, q: `${key}Width`, on: 'eq', label: name, db: (_v, _k, t) => (/∞/.test(t) ? -40 : num(t)), qv: (_v, _k, t) => qOf(num(t) || 1) })) } } };

// ------------------------------------------------------------------ translator: the compressor, gate and de-esser as effects.dynamics, the bands as effects.eq
const FAMILY = 'orban-787a';
export const bandsOf = (d) => BANDS.map(([key, name, , , step]) => { const g = shownAt(T.level, d[F[key]]); return { name, kind: 'peak', hz: d[F[key] + 1] * step, gain: g === OFF ? -40 : g / 10, q: qOf(shownAt(T.width, d[F[key] + 2]) / 10) }; });
export function toCommon(d) {
  const thr = shownAt(T.gate, d[F.gate]), stages = [{ type: 'compressor', input: shownAt(T.input, d[F.input]) / 10, releaseRate: shownAt(T.release, d[F.release]) / 10 }];
  if (on.gate(d) && thr !== OFF) stages.push({ type: 'gate', threshold: thr / 10, range: shownAt(T.depth, d[F.depth]) / 10 }); if (on.deess(d)) stages.push({ type: 'de-esser', threshold: shownAt(T.deess, d[F.deess]) / 10 });
  const effects = { dynamics: { type: stages.map((s) => s.type).join(' + '), level: 1, stages } }; if (on.eq(d)) effects.eq = { type: 'Equaliser', level: 1, bands: bandsOf(d) };
  return { model: 1, kind: 'effect', name: '', effects, extra: { family: FAMILY, model: UNIT, data: Array.from(d), match: hashBytes(d) } };
}
export function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Preset (exact)'); return { data: clean(u8(x.data)), report: tidy(r) }; }
  const d = clean(base?.length === SIZE ? base : initPreset()), fx = c?.effects || {}, live = (e) => e && (e.level ?? 1) > 0, used = new Set(), put = (at, list, v) => { if (Number.isFinite(v)) d[at] = list[nearestShown(list, 10 * v)][0]; };
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).map((b) => ({ hz: b?.hz ?? b?.freq, gain: b?.gain, q: b?.q })).filter((b) => b.hz > 0 && Number.isFinite(b.gain) && b.gain);
  if (live(fx.eq) && Array.isArray(fx.eq.bands)) {
    used.add('eq'); d[0] |= FLAG.eq; for (const [key] of BANDS) d[F[key]] = 40; const strong = [...bands].sort((a, b) => Math.abs(b.gain) - Math.abs(a.gain)).slice(0, 3).sort((a, b) => a.hz - b.hz);
    // the lowest band goes to the first of LOW, MID, HIGH that reaches it, with room left for the others
    let at = 0; strong.forEach((b, i) => { const last = 3 - strong.length + i; while (at < last && b.hz > [500, 5000][at]) at++; const [key, , lo, hi, step] = BANDS[at++]; put(F[key], T.level, b.gain); d[F[key] + 1] = clampTo(Math.round(b.hz / step), lo, hi); if (b.q > 0) put(F[key] + 2, T.width, (2 / Math.LN2) * Math.asinh(1 / (2 * b.q))); });
    r.approximated.push('Equaliser: the three strongest bands'); if (bands.length > 3) r.dropped.push(`${bands.length - 3} more EQ band(s)`);
  }
  const dyn = fx.dynamics, stages = live(dyn) ? (Array.isArray(dyn.stages) ? dyn.stages : [dyn]) : live(fx.compressor) ? [{ type: 'compressor' }] : [];
  for (const s of stages) {
    const t = String(s?.type || '').toLowerCase();
    if (/compress|limit/.test(t)) { put(F.input, T.input, s.input); put(F.release, T.release, s.releaseRate); r.approximated.push('Compressor: its release; set INPUT ATTEN by ear'); } else if (/gate|expand/.test(t)) { d[0] &= ~FLAG.noGate; put(F.gate, T.gate, Number.isFinite(s.threshold) ? s.threshold : -20); put(F.depth, T.depth, Number.isFinite(s.range) ? -Math.abs(s.range) : -10); r.approximated.push('Gate: its threshold and depth'); } else if (/ess/.test(t)) { d[0] |= FLAG.deess; put(F.deess, T.deess, Number.isFinite(s.threshold) ? s.threshold : -15); r.approximated.push('De-esser: its threshold'); } else if (t) r.dropped.push(`Dynamics: ${s.type}`);
  }
  if (stages.length) used.add(live(dyn) ? 'dynamics' : 'compressor'); for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`Effect ${k}`); if (!used.size) r.dropped.push('No equaliser or dynamics in the source: the preset keeps its values');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the pages: a channel each
const slotNumber = (bank, i) => (bank ? 0 : i + 1);
function channelObject(side) {
  const S = SIDES[side], other = 1 - side, question = (n, ctx) => { const was = ctx?.names?.[KEYS[side]]?.get?.(`0:${n - 1}`); return `Store these settings as preset ${n} of channel ${S}? They replace ${was ? `"${was}"` : 'that preset'} and play on channel ${S}.`; };
  return {
    key: KEYS[side], page: `Channel ${S}`, icon: side ? '◇' : '◆', label: `Channel ${S} preset`, size: SIZE, init: initPreset, params, groupInfo, cols: 4, category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon, name: () => '',
    layout: [{ group: G.comp }, { group: G.gates }, { group: G.deess }, { group: G.fx }, { group: G.eq, wide: true, rows: BANDS.map(([key, name]) => ({ label: name, keys: ['Gain', 'Freq', 'Width'].map((x) => key + x) })) }],
    note: side ? 'Needs the 787ASL second channel unit. Changes play at once and are not stored. The output is muted for a moment at each change.' : 'Changes play at once and are not stored. The output is muted for a moment at each change.',
    fetch: (api) => readPanel(api, side), receive: (raw) => { const m = parse(raw); return m?.what === 'panel' ? m.data[side] : null; },
    sendParam: (_p, _v, d, ctx) => Object.assign([panelMessage(chOf(ctx), side, d)], { sendKey: `${KEYS[side]}:panel` }),
    sendAll: { label: 'Send', title: `Send all settings to channel ${S}: heard at once, not stored`, memory: false, build: (d, ctx) => [panelMessage(chOf(ctx), side, d)] },
    actions: [{ label: `Send to ${SIDES[other]} too`, sends: true, title: `Give channel ${SIDES[other]} these settings, for stereo: heard at once, not stored`, run: (api) => { const d = clean(api.data); api.send([panelMessage(chOf(api.ctx), other, d)]); api.g.setObjectData?.(KEYS[other], d); return true; } }, putBack],
    toSyx: (d, ctx) => panelMessage(chOf(ctx), side, d), fromSyx: (msgs) => { const l = msgs.map(parse).filter((m) => m?.data), pick = (m) => m && (m.data[side] ?? m.data[other]), p = pick(l.find((m) => m.what === 'panel')), k = pick(l.find((m) => m.what === 'memory')); return p || (k ? presetOf(k, unit.target[side]) : null); },
    slots: {
      label: 'Presets', banks: [[0, 'Presets 1-99'], [1, 'Preset 0 (flat)']], count: (bank) => (bank ? 1 : N - 1), slotLabel: (bank, i) => String(slotNumber(bank, i)), name: summary, writable: (bank) => bank === 0,
      note: (bank) => (bank ? 'A flat start. The unit cannot store here.' : 'The unit has no names: the list shows the input, the release and what is on.'),
      fetch: (api, bank, i) => load(api, side, slotNumber(bank, i)), play: async (api, bank, i) => { await load(api, side, slotNumber(bank, i)); }, recall: (bank, i, ctx) => (!side ? [recallMessage(chOf(ctx), slotNumber(bank, i))] : unit.presets[1] ? [panelMessage(chOf(ctx), 1, presetOf(unit.presets[1], slotNumber(bank, i)))] : []),
      scanBank: async (api, bank, onName) => { const d = await readPresets(api, side); for (const i of range(bank ? 1 : N - 1)) onName(i, summary(presetOf(d, slotNumber(bank, i)))); },
      store: (bank, i, ctx, d) => { if (bank) throw new Error('Preset 0 cannot be stored.'); unit.target[side] = i + 1; return storeMessages(chOf(ctx), side, i + 1, d); }, storeQuestion: (_bank, i, ctx) => question(i + 1, ctx),
      stored: async (api, _bank, i, d) => equal(presetOf(await readPresets(api, side), i + 1), clean(d)),
    },
  };
}
const objects = [0, 1].map(channelObject);

// ------------------------------------------------------------------ simulator, files, the definition
/** A unit for demo mode and the tests, by the rules of its program. */
export function simulate() {
  const st = { channel: 0, channels: [1, 1], receive: true, panels: [demo(1, 0), demo(1, 1)], presets: [0, 1].map((s) => u8(range(N).flatMap((n) => Array.from(demo(n, s))))), now: [1, 1], sel: 1 };
  const load1 = (side, n) => { st.now[side] = n; st.panels[side] = presetOf(st.presets[side], n); };
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) { const n = (b[1] + 1) & 127; if (n < N) [0, 1].forEach((s) => { if (st.channels[s] === (b[0] & 15) + 1) load1(s, n); }); return []; }
      const m = b[0] === 0xf0 && b[4] === st.channels[0] - 1 ? parse(b) : null; if (!m || m.what === 'broken' || m.what === 'other') return []; const sides = [0, 1].filter((s) => m.mask & maskOf(s));
      if (m.what === 'ask') return [msg(m.ch, m.memory ? FN.memory : FN.panel, m.mask, sides.flatMap((s) => pack(m.memory ? st.presets[s] : st.panels[s])))];
      if (!st.receive || m.fn === 0x21) return []; if (m.what === 'store') sides.forEach((s) => { st.presets[s].set(st.panels[s], SIZE * m.n); st.now[s] = m.n; }); if (m.what === 'panel') sides.forEach((s) => { st.panels[s] = u8(m.data[s]); }); if (m.what === 'memory') sides.forEach((s) => { st.presets[s] = u8(m.data[s]); });
      return [];
    },
  };
}
function demo(n, s) { const d = initPreset(); if (!n) return d; const k = n + 3 * s, pick = (list, i) => list[i % list.length][0]; d[0] = 0x40 | (k % 2 ? FLAG.eq : 0) | (k % 3 ? FLAG.noGate : 0) | (k % 4 === 1 ? FLAG.deess : 0); d[F.input] = pick(T.input, 25 + (k % 20)); d[F.release] = pick(T.release, 5 + (k % 12)); d[F.gate] = pick(T.gate, 20 + (k % 25)); d[F.depth] = pick(T.depth, 10 + (k % 30)); d[F.deess] = pick(T.deess, 25 + (k % 25)); BANDS.forEach(([key], i) => { d[F[key]] = T.level[26 + ((k * (i + 3)) % 14)][0]; d[F[key] + 2] = pick(T.width, 5 + ((k + i) % 6)); }); return d; }
const pcName = (raw) => (raw?.length === 2 && (raw[0] & 0xf0) === 0xc0 ? `${UNIT}: preset ${(raw[1] + 1) & 127}` : null);
function describe(raw) {
  const m = parse(raw); if (!m) return null; const who = m.mask === 3 ? 'channels A and B' : `channel ${SIDES[m.mask - 1] ?? '?'}`;
  return { memory: `${UNIT}: the 100 presets of ${who}`, panel: `${UNIT}: front panel of ${who}`, ask: `${UNIT} request: ${m.memory ? 'the presets' : 'the front panel'} of ${who}`, store: `${UNIT}: store what plays as preset ${m.n}, ${who}`, broken: `${UNIT}: damaged message` }[m.what] || `${UNIT} message ${m.fn.toString(16).toUpperCase().padStart(2, '0')}h`;
}
function libraryItems(msgs) {
  const items = []; msgs.forEach((raw, i) => {
    const m = parse(raw); if (m?.what === 'panel') [0, 1].forEach((s) => { if (m.data[s]) items.push({ key: `p${i}-${s}`, label: `Front panel, channel ${SIDES[s]}`, name: summary(m.data[s]), object: KEYS[s], data: m.data[s], msgs: [panelMessage(m.ch, s, m.data[s])] }); });
    else if (m?.what === 'memory') { [0, 1].forEach((s) => { if (m.data[s]) range(N).forEach((n) => { const d = presetOf(m.data[s], n); items.push({ key: `m${i}-${s}-${n}`, label: `Channel ${SIDES[s]}, preset ${n}`, name: summary(d), object: KEYS[s], data: d, msgs: n ? storeMessages(m.ch, s, n, d) : [panelMessage(m.ch, s, d)] }); }); }); items.push({ key: `all${i}`, label: describe(raw), name: '', object: null, msgs: [u8(raw)] }); } else if (m?.what !== 'ask') items.push({ key: `x${i}`, label: describe(raw) || pcName(raw) || 'Other message', name: '', object: null, msgs: [u8(raw)] });
  }); return items;
}
function sendQuestion(msgs) {
  const w = writes(msgs), what = [0, 1].filter((s) => w[s]).map((s) => { const l = [...w[s].keys()].sort((a, b) => a - b); return `${l.length === N ? 'presets 0-99' : `preset ${l.slice(0, 8).join(', ')}${l.length > 8 ? ' and others' : ''}`} of channel ${SIDES[s]}`; }); if (!what.length) return null;
  return { title: 'Store', ok: 'Send', text: `This replaces ${what.join(' and ')}.`, more: 'The editor reads the presets first, for Put back, and keeps them once in the Branch Library.' };
}
/** A file goes out on this unit's channel, the presets of one channel in a message, the front panel as software 4.0 takes it (02h), nothing with a mute. */
function rewriteOnSend(raw, ctx) {
  const m = parse(raw), ch = chOf(ctx); if (!m || ['broken', 'other'].includes(m.what)) return null; const tidyBank = (b) => { const o = u8(b); range(N).forEach((n) => { o[SIZE * n] &= ~FLAG.mute; }); return o; };
  const out = m.data ? [0, 1].filter((s) => m.data[s]).map((s) => (m.what === 'panel' ? panelMessage(ch, s, m.data[s]) : memoryMessage(ch, s, tidyBank(m.data[s])))) : [msg(ch, m.fn, m.mask, raw.slice(8, -1))]; return out.length === 1 && equal(out[0], u8(raw)) ? null : out;
}
/** The time the unit works on a message (measured with its own program): a front panel mutes the output for 42 ms, and the input holds 3 bytes and then 255. */
export const gapAfter = (b) => { if ((b[0] & 0xf0) === 0xc0) return 90; const m = b[0] === 0xf0 ? parse(b) : null; return !m ? 0 : m.what === 'ask' ? 5 : m.mask === 3 && m.what !== 'memory' ? 150 : 90; };
const step = (side) => ({ label: `The presets of channel ${SIDES[side]}`, group: 'the presets', entry: `Presets, channel ${SIDES[side]}`, bytes: (ctx) => askMemory(chOf(ctx), side), expect: 1, timeout: 5000, seconds: 1.6, accept: (raw) => { const m = parse(raw); return m?.what === 'memory' && !!m.data[side]; } });
const panelStep = (side) => ({ label: `The front panel of channel ${SIDES[side]}`, group: 'what plays now', entry: 'Front panels', bytes: (ctx) => askPanel(chOf(ctx), side), expect: 1, timeout: 2000, seconds: 0.1, accept: (raw) => { const m = parse(raw); return m?.what === 'panel' && !!m.data[side]; } });
export const def = {
  unitSetup: [
    { name: 'MIDI interface', value: 'Installed', where: 'An option board in the 787A', need: 'everything.', required: true, more: 'With the board, "chn" is in the list of the MODE key. "bPS" there means RS-232: hold MODE while you press and release SYSTEM RESET to change to MIDI.' },
    { name: 'MIDI channel (chn)', value: 'The channel selected here', where: 'MODE, UP to "chn", hold MODE and press INPUT ATTEN', need: 'everything. It is off on a new unit.', required: true, more: 'Then choose the channel with UP and DOWN and press MODE. With a 787ASL, first choose A at the CHANNEL key: the channel of A counts for SysEx.' },
    { name: 'Receive (rcE)', value: '+ (on)', where: 'MODE, UP to "+rcE" or "-rcE"', need: 'live changes, loading and storing.', required: true, more: 'It is on when the unit is new. To change it: hold MODE, press INPUT ATTEN, UP for on, then MODE.' },
  ],
  coverage: 'Edits every setting of a preset live on channel A (787A) and channel B (787ASL): compressor, gates, three EQ bands, de-esser and effects return. Reads, loads and stores presets 1-99 of both channels. Software 4.0. The unit has no names for presets. Checked with the unit\'s own program in an emulator, not on hardware.',
  sysex: { manufacturer: [0, 0, 0x21] }, deviceId: false, identity: false, keyboard: false, minGap: 4, gapAfter, describe, recognise: (raw) => ['memory', 'panel'].includes(parse(raw)?.what), isOwn: (raw) => !!parse(raw), isRequest: (raw) => parse(raw)?.what === 'ask',
  requests: SIDES.flatMap((S, side) => [{ label: `Front panel, channel ${S}`, bytes: (ctx) => askPanel(chOf(ctx), side), timeout: 2000 }, { label: `Presets, channel ${S}`, bytes: (ctx) => askMemory(chOf(ctx), side), timeout: 5000 }]),
  fullDump: [step(0), step(1), panelStep(0), panelStep(1)],
  skipOnSend: (raw) => (parse(raw)?.what === 'broken' ? 'message(s) that are damaged' : null), rewriteOnSend, sendQuestion, beforeWrite, afterSend, simulate, libraryItems, objects,
  midiNotes: [
    'SysEx F0 00 00 21 <channel - 1> 01 <function> <787A channel> <data> F7. 787A channel: 1 A, 2 B, 3 both. A data byte goes as its low 7 bits, then bit 7. There is no checksum.',
    'Functions: 41 asks for the presets, 42 for the front panel. 01 is the 100 presets (2000 bytes for a channel), 02 the front panel (20 bytes); the unit sends and takes both.',
    'Not in the manual: 62 stores the front panel as a preset (preset - 1 follows), for the channels named. The manual gives 21 for the front panel; software 4.0 uses 02.',
    'Program change n loads preset n + 1; 127 loads preset 0. Channels A and B have a MIDI channel each. SysEx goes by that of A. The unit sends a program change when a preset is recalled on its panel.',
    'Notes and controllers do nothing.',
  ],
};
export default def;
export const _test = { objects, writes, beforeWrite, afterSend, putBack, rewriteOnSend, sendQuestion, libraryItems, describe, load, KEYS, BANDS, FLAG, presetOf };
