// TC Electronic D-Two: a rhythm delay with up to ten taps. Built from TC's "D-Two MIDI specification" (1.00 of 2000) and the owner's manual;
// not checked on a unit. Messages, storing and files: tcelectronic-rack-common.js. See docs/devices/tcelectronic-dtwo.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { KIND, NAME, NOTES, clampTo, equal, freq20, fromCc, nameOf, num, opts, rack, range, setName, setWord, speed, timeText, word } from './tcelectronic-rack-common.js';

const UNIT = 'D-Two', SYSTEM = 1, ALGO = 20, WORDS = 53, TAPS = 10, MOST = 10000;
// ------------------------------------------------------------------ the preset: word 0 the switches of the effects, then value n (the number of the specification) in word 1 + n: 0-31, 32-41 tap times, 42-51 tap levels
/** The effects that keys switch, in the order of the controllers 22-28; the word has one bit for each, most likely in this order. */
export const SWITCHES = ['spatial', 'filter', 'chorus', 'reverse', 'dynamic', 'pingpong', 'rhythm'];
const V = { delay: 0, base: 1, feedback: 2, repeats: 3, style: 4, note: 5, shuffle: 6, track: 7, quantize: 8, level: 9, offset: 10, phase: 11, fbHigh: 12, fbLow: 13, high: 14, low: 15, speed: 16, depth: 17, amount: 18, choFeedback: 19, choTime: 20, golden: 21, choPhase: 22, curve: 23, lfoPhase: 24, pan: 25, threshold: 26, release: 27, damping: 28, revThreshold: 29, revStyle: 30 };
const get = (d, k) => word(d, 1 + V[k]), isOn = (d, k) => word(d, 0) >> SWITCHES.indexOf(k) & 1, setOn = (d, k, on) => { const b = 1 << SWITCHES.indexOf(k); return setWord(d, 0, on ? word(d, 0) | b : word(d, 0) & ~b); }, tapTime = (d, i) => word(d, 33 + i), used = (d) => range(TAPS).reduce((n, i) => (tapTime(d, i) > 0 ? i + 1 : n), 0), total = (d) => range(TAPS).reduce((n, i) => n + Math.max(0, tapTime(d, i)), 0);

const SET = [
  [0, 'input', 0, 1, 0], [1, 'outRange', 0, 3, 3], [2, 'clock', 0, 2, 0], [3, 'inRange', 0, 1, 0], [4, 'dither', 0, 3, 0], [5, 'outLevel', -100, 0, 0], [6, 'digitalGain', -100, 6, 0], [7, 'inLevel', -5, 7, -5], [8, 'mix', 0, 100, 100], [9, 'bypass', 0, 1, 0], [10, 'delayUnit', 0, 1, 0], [11, 'bank', 0, 2, 1], [12, 'channel', 0, 17, 17], [13, 'cc', 0, 1, 1], [15, 'sync', 0, 1, 0], [17, 'bypassMode', 0, 2, 0], [18, 'pedal', 0, 2, 0], [21, 'statusBits', 0, 1, 0], [22, 'mono', 0, 1, 0], [23, 'reverseOffset', 0, 200, 0], [14, 'id', 0, 127, 0],
].map(([id, key, min, max, first]) => ({ id, key, min, max, first }));
const CONTROLLERS = [[16, 'inLevel'], [17, 'digitalGain'], [18, 'outLevel'], [19, 'mix'], [20, 'bypass'], [21, 'reverseOffset']], SWITCH_CC = 22, VALUE_CC = 48;
const R = rack({ UNIT, MODEL: 0x45, FACTORY: 50, USERS: 100, WORDS, SYSTEM, SET, CONTROLLERS, ITEMS: 51, RHYTHM: true, isTime: (i) => i < 2 || (i > 31 && i < 42), labelOf: (_page, i) => presetParams.find((p) => p.num === i)?.label ?? `value ${i}`, MENU: 'SETUP menu', CHANNEL_NEED: 'the switches of the effects and the page to follow the unit.' });
export const { SIZE, parse, presetMessage, askPreset, askValue, setValue, initSettings } = R;

// ------------------------------------------------------------------ the controls
const G = { delay: 'Delay', times: 'Rhythm: tap times', levels: 'Rhythm: tap levels', spatial: 'Spatial', filter: 'Filter', chorus: 'Chorus', reverse: 'Reverse', dynamic: 'Dynamic', pingpong: 'Ping-pong' }, OFFON = { options: opts(['Off', 'On']) }, NOTE_HELP = 'The names are in the order of the other TC units', ACCENTS = ['Mute', '-12 dB', '-6 dB', '-3 dB', '0 dB', '+3 dB', '+6 dB'];
const STYLES = ['All taps', 'First tap', 'First tap, others triggered', 'Second tap', 'Second tap, others triggered', 'Last tap', 'Last tap, others triggered', 'Odd taps', 'Odd taps, others triggered', 'Even taps', 'Even taps, others triggered'];
const value = (key, label, group, kind, min, max, help, more = {}) => ({ key, label, group, num: V[key], offset: NAME + 2 * (1 + V[key]) + 1, get: (d) => clampTo(get(d, key), min, max), set: (d, v) => setWord(d, 1 + V[key], clampTo(v, min, max)), ...(Array.isArray(kind) ? { options: opts(kind, min) } : { min, max, ...(min < 0 ? { signed: true } : {}), ...KIND[kind] }), ...(help ? { help } : {}), ...more });
const toggle = (key, group, help) => ({ key: `${key}.on`, label: 'On', group, toggle: SWITCHES.indexOf(key), offset: NAME + 1, ...OFFON, get: (d) => isOn(d, key), set: (d, v) => setOn(d, key, v), help });
const rhythm = (d) => isOn(d, 'rhythm'), classic = (d) => !rhythm(d) && get(d, 'repeats') === 0, IDLE = (when) => (d) => (when(d) ? {} : { help: 'Does nothing in this delay mode' });
/** The room of all taps together is 10 s in mono and 5 s in stereo. */
const longText = (ms) => (ms > MOST ? 'Longer than the unit can play (10 s in mono, 5 s in stereo): it plays fewer repeats' : ms > MOST / 2 ? 'Longer than 5 s: only complete with Mono in the settings' : null);
export const presetParams = [
  { ...toggle('rhythm', G.delay, 'On: the taps of the rhythm play. Off: equal repeats'), label: 'Rhythm mode' },
  value('delay', 'Delay', G.delay, 'ms', 0, MOST, 'Time of one repeat; with Rhythm mode the tempo of the rhythm. Up to 5 s in stereo and 10 s in mono', { parse: (t) => { const v = Number.parseFloat(String(t).replace(',', '.')); return /bpm/i.test(t) ? Math.round(60000 / v) : v; }, dynamic: (d) => { const t = !rhythm(d) && longText(Math.max(1, get(d, 'repeats')) * get(d, 'delay')); return t ? { help: t } : {}; } }),
  value('repeats', 'Repeats', G.delay, ['By feedback', ...range(10, 1).map(String)], 0, 10, 'By feedback: a traditional delay. 1-10: exactly so many repeats'),
  value('feedback', 'Feedback', G.delay, 'pct', 0, 100, 'How slowly the repeats get softer'),
  value('style', 'Rhythm decay', G.delay, ['Normal', 'Step'], 0, 1, 'Normal: softer with each tap. Step: softer with each pattern', { dynamic: IDLE(rhythm) }),
  value('note', 'Note length', G.delay, NOTES.slice(0, 13), 0, 12, `The delay time from a tapped beat, and the grid of Quantize. ${NOTE_HELP}`),
  value('shuffle', 'Shuffle', G.delay, 'pct', 0, 100, 'Moves each second repeat. Only with 1/2, 1/4, 1/8 and 1/16', { dynamic: IDLE((d) => !classic(d)) }),
  value('quantize', 'Quantize', G.delay, ['Off', 'On'], 0, 1, 'Moves the taps to the grid of the note length', { dynamic: IDLE(rhythm) }),
  value('track', 'Track tap', G.delay, ['Off', 'On'], 0, 1, 'On: the preset uses the tempo tapped last'),
  value('level', 'Effect level', G.delay, 'pct', 0, 100, 'Level of the delay'),
  ...range(TAPS).map((i) => ({ key: `tap${i + 1}`, label: `Tap ${i + 1} time`, group: G.times, num: 32 + i, tap: i, offset: NAME + 2 * (33 + i) + 1, min: 0, max: MOST, format: (v) => (v ? `${v} ms` : 'Off'), parse: (t) => (/^off/i.test(String(t).trim()) ? 0 : Number.parseFloat(t)), get: (d) => clampTo(tapTime(d, i), 0, MOST), set: (d, v) => setWord(d, 33 + i, clampTo(v, 0, Math.max(0, MOST - (total(d) - Math.max(0, tapTime(d, i)))))), help: 'Time from the tap before to this tap. All taps together: up to 10 s in mono, 5 s in stereo', dynamic: (d) => ({ max: Math.max(clampTo(tapTime(d, i), 0, MOST), MOST - (total(d) - Math.max(0, tapTime(d, i)))) }) })),
  ...range(TAPS).map((i) => ({ key: `accent${i + 1}`, label: `Tap ${i + 1} level`, group: G.levels, num: 42 + i, offset: NAME + 2 * (43 + i) + 1, options: opts(ACCENTS), get: (d) => clampTo(word(d, 43 + i), 0, 6), set: (d, v) => setWord(d, 43 + i, clampTo(v, 0, 6)), help: 'A muted tap still takes its time' })),
  toggle('spatial', G.spatial, 'Spatial on or off'), value('offset', 'Left offset', G.spatial, 'offset', 0, 400, 'Moves the left channel against the delay time'), value('phase', 'Phase reverse', G.spatial, ['Off', 'Left', 'Right', 'Left and right'], 0, 3, 'Turns the phase of the delay over'),
  toggle('filter', G.filter, 'The four filters on or off'), value('fbHigh', 'Feedback high cut', G.filter, 'hz20', 0, 60, 'Each repeat gets darker'), value('fbLow', 'Feedback low cut', G.filter, 'hz20', 0, 60, 'Each repeat gets thinner'), value('high', 'High cut', G.filter, 'hz20', 0, 60, 'Cuts the high frequencies of the delay'), value('low', 'Low cut', G.filter, 'hz20', 0, 60, 'Cuts the low frequencies of the delay'),
  toggle('chorus', G.chorus, 'Chorus on or off'), value('speed', 'Speed', G.chorus, 'speed', 0, 208, 'Speed of the modulation'), value('depth', 'Depth', G.chorus, 'pct', 0, 100, 'Depth of the modulation'), value('amount', 'Amount', G.chorus, 'pct', 0, 100, 'How much chorus the delay gets'), value('choFeedback', 'Feedback', G.chorus, 'pct', -100, 100, 'Makes a flanger. Below 0 the phase is turned over'), value('choTime', 'Chorus time', G.chorus, 'ms10', 0, 500, 'Chorus: 10-20 ms. Flanger: 5-10 ms'), value('golden', 'Golden ratio', G.chorus, ['Off', 'On'], 0, 1, 'Sets the speed that belongs to the depth'), value('choPhase', 'Phase reverse', G.chorus, ['Off', 'On'], 0, 1, 'Turns the phase of the left chorus over'), value('curve', 'LFO curve', G.chorus, ['Sine', 'Triangle'], 0, 1, 'Shape of the modulation'), value('lfoPhase', 'LFO phase', G.chorus, ['0 degrees', '90 degrees', '180 degrees'], 0, 2, 'Difference between the left and the right channel. The document gives only three steps, no degrees'),
  toggle('reverse', G.reverse, 'Reverse on or off'), value('revStyle', 'Style', G.reverse, STYLES, 0, 10, 'The taps that play backwards. The others follow the delay or are triggered in the same way'), value('revThreshold', 'Threshold', G.reverse, 'num', 0, 5, 'The level that starts the reverse delay, in six steps. The document gives no dB'),
  toggle('dynamic', G.dynamic, 'Dynamic on or off'), value('threshold', 'Threshold', G.dynamic, 'db', -60, 0, 'Above this input level the delay gets softer'), value('damping', 'Damping', G.dynamic, 'db', -60, 0, 'How much softer the delay gets'), value('release', 'Release', G.dynamic, range(16, 11).map((i) => timeText(i)), 11, 26, 'Time until the delay is back'),
  toggle('pingpong', G.pingpong, 'Ping-pong on or off'), value('pan', 'Style', G.pingpong, ['Left - right', 'Left - center - right', 'Dynamic'], 0, 2, 'Dynamic: the repeats move from the left to the right', { dynamic: (d) => (classic(d) ? { help: 'Does nothing when Repeats is By feedback' } : {}) }),
];
const START = { delay: 400, feedback: 30, repeats: 4, note: 5, level: 100, offset: 200, fbHigh: 60, high: 60, speed: 104, depth: 50, amount: 50, choTime: 100, threshold: -30, damping: -20, release: 16 };
/** x: values by key, on: [effects that are on], taps: [[ms, level 0-6]]. */
export function initPreset(name = 'Init', { on = [], taps = [], ...x } = {}) {
  const d = setName(new Uint8Array(SIZE), name); for (const [k, v] of Object.entries({ ...START, ...x })) setWord(d, 1 + V[k], v); if (x.base === undefined) setWord(d, 1 + V.base, get(d, 'delay')); for (const k of on) setOn(d, k, 1); range(TAPS).forEach((i) => { setWord(d, 33 + i, taps[i]?.[0] ?? 0); setWord(d, 43 + i, taps[i]?.[1] ?? 4); }); return d;
}
const by = (k) => presetParams.find((p) => p.key === k);

// ------------------------------------------------------------------ translator
const FAMILY = 'dtwo';
export function toCommon(d0) {
  const d = Uint8Array.from(d0), n = rhythm(d) ? used(d) : 0, ms = n ? total(d) / n : get(d, 'delay'), extras = SWITCHES.filter((k) => isOn(d, k)), effects = { delay: { type: n ? 'Multitap delay' : isOn(d, 'pingpong') && !classic(d) ? 'Ping-pong delay' : isOn(d, 'reverse') ? 'Reverse delay' : isOn(d, 'dynamic') ? 'Ducking delay' : 'Stereo delay', ms: Math.round(ms), time: ms / 1000, feedback: get(d, 'feedback') / 100, level: get(d, 'level') / 100, ...(n ? { taps: range(n).map((i) => ({ ms: tapTime(d, i), gain: [-100, -12, -6, -3, 0, 3, 6][word(d, 43 + i)] ?? 0 })) } : {}), ...(isOn(d, 'filter') ? { highCutHz: freq20.to(get(d, 'high')), lowCutHz: freq20.to(get(d, 'low')) } : {}) } };
  if (isOn(d, 'chorus')) effects.modulation = { type: Math.abs(get(d, 'choFeedback')) > 20 ? 'Flanger' : 'Chorus', rate: get(d, 'speed') / 208, hz: speed.to(get(d, 'speed')), depth: get(d, 'depth') / 100, feedback: get(d, 'choFeedback') / 100, level: get(d, 'amount') / 100 };
  const data = Array.from(d); return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: UNIT, type: extras.join(', ') || 'delay', data, match: hashBytes(data) } };
}
export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Preset (exact)'); const d = Uint8Array.from(x.data); if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: d, report: tidy(r) }; }
  const fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), d = initPreset(c?.name || 'Init', { repeats: 0 }), w = (k, v) => { if (num(v)) by(k).set(d, v); }, done = new Set(['delay']), dl = live(fx.delay);
  if (dl) {
    const t = String(dl.type ?? ''), ms = dl.ms ?? (num(dl.time) ? 1000 * dl.time : NaN); if (ms > MOST) r.approximated.push(`Delay ${Math.round(ms)} ms -> ${MOST} ms`); w('delay', ms); if (num(dl.feedback)) w('feedback', 100 * Math.abs(dl.feedback)); w('level', num(dl.level) ? 100 * dl.level : 100); r.mapped.push('Delay');
    if (/ping|pan|cross/i.test(t)) { setOn(d, 'pingpong', 1); w('repeats', 5); r.approximated.push('Ping-pong with five repeats'); } else if (/duck|dynamic/i.test(t)) setOn(d, 'dynamic', 1); else if (/reverse|backw/i.test(t)) setOn(d, 'reverse', 1);
    if (Array.isArray(dl.taps) && dl.taps.length) { setOn(d, 'rhythm', 1); dl.taps.slice(0, TAPS).forEach((q, i) => { by(`tap${i + 1}`).set(d, Number(q?.ms) || 0); const g = num(q?.gain) ? q.gain : 0; by(`accent${i + 1}`).set(d, g < -24 ? 0 : [-12, -6, -3, 0, 3, 6].reduce((b, v, k, l) => (Math.abs(v - g) < Math.abs(l[b] - g) ? k : b), 0) + 1); }); if (dl.taps.length > TAPS) r.dropped.push(`${dl.taps.length - TAPS} taps`); }
    if (dl.highCutHz > 0 || dl.lowCutHz > 0) { setOn(d, 'filter', 1); if (dl.highCutHz > 0) w('high', freq20.from(dl.highCutHz)); if (dl.lowCutHz > 0) w('low', freq20.from(dl.lowCutHz)); }
  } else { w('level', 0); r.dropped.push('No delay: the effect is silent'); }
  const own = fx.modulation ? 'modulation' : 'chorus', m = live(fx[own]), t = String(m?.type ?? own);
  if (dl && m && /chor|flang|ensemble/i.test(t)) { done.add(own); setOn(d, 'chorus', 1); if (m.hz > 0) w('speed', speed.from(m.hz)); else if (num(m.rate)) { w('speed', 208 * m.rate); r.approximated.push('Chorus speed'); } if (num(m.depth)) w('depth', 100 * m.depth); w('choFeedback', num(m.feedback) ? 100 * m.feedback : /flang/i.test(t) ? 50 : 0); w('choTime', /flang/i.test(t) ? 50 : 150); w('amount', num(m.level) ? 100 * m.level : 50); r.approximated.push('Chorus: only on the delay'); }
  for (const k of Object.keys(fx)) if (fx[k] && !done.has(k)) r.dropped.push(`Effect ${k}`); return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the pages
/** Value i changed as the unit limits it. */
function changeValue(d, i, v) { if (i === V.base) return setWord(d, 1 + i, clampTo(v, 0, MOST)); const p = presetParams.find((q) => q.num === i); if (p) p.set(d, v); return d; }
const limits = (i) => { const p = presetParams.find((q) => q.num === i); return p ? (p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max]) : null; };
/** A controller as [page, item, value], or null: 22-28 the switches, 48-78 the values 0-30, 80-99 the taps. */
function ofController(c, v) { if (c >= SWITCH_CC && c < SWITCH_CC + 7) return [SYSTEM, ALGO, v]; const i = c - VALUE_CC, l = i >= 0 && i <= 51 && i !== V.base && limits(i); return l ? [0, i, fromCc(v, ...l)] : null; }
function byController(d, c, v) { const x = ofController(c, v); if (!x) return null; return x[0] === SYSTEM ? setOn(d, SWITCHES[c - SWITCH_CC], v >= 64) : changeValue(d, x[1], x[2]); }
const presetObject = {
  ...R.presetPart, key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: SIZE, init: () => initPreset(), params: presetParams, cols: 4, category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon,
  layout: [{ group: G.delay, wide: true }, { group: G.times, wide: true }, { group: G.levels, wide: true }, { group: G.spatial }, { group: G.filter }, { group: G.chorus, wide: true }, { group: G.reverse }, { group: G.dynamic }, { group: G.pingpong }],
  note: 'Changes play at once and are not stored. Store keeps them. Without Rhythm mode the taps do nothing.',
  sendParam: (p, _v, d, ctx) => {
    if (p.toggle !== undefined) { R.askExactly(SYSTEM, ALGO); return Object.assign([Uint8Array.from([0xb0 | R.chOf(ctx), SWITCH_CC + p.toggle, p.get(d) ? 127 : 0])], { sendKey: `preset:on${p.toggle}` }); }
    return Object.assign([setValue(R.idOf(ctx), 0, p.num, word(d, 1 + p.num))], { sendKey: `preset:${p.num}` });
  },
  receive: (raw, d, ctx) => {
    const m = parse(raw), out = Uint8Array.from(d); if (m?.what === 'preset') return m.n || !m.sum ? null : m.data;
    if (m?.what === 'value') { if (m.page === 0) changeValue(out, m.at, m.v); else if (m.at === ALGO && m.v >= 0 && m.v < 128) setWord(out, 0, m.v); else return null; } else if (raw?.length === 3 && raw[0] === (0xb0 | R.chOf(ctx))) { const x = ofController(raw[1], raw[2]); if (!x) return null; byController(out, raw[1], raw[2]); R.askExactly(x[0], x[1]); } else return null;
    return equal(out, d) ? null : out;
  },
};
const { setting } = R, onOff = OFFON;
const settingParams = [
  setting('input', 'Input', 'Input', 'The input that the unit uses', { options: opts(['Analog', 'Digital']) }), R.inputLevel, setting('digitalGain', 'Digital input gain', 'Input', 'Gain of the digital input', { format: KIND.gain.format }), setting('clock', 'Clock', 'Input', 'Digital: the unit follows the digital input. Without a signal there is no sound', { options: opts(['44.1 kHz', '48 kHz', 'Digital']) }),
  setting('outRange', 'Output range', 'Output', 'The highest level of the analog output', { options: opts(['2 dBu', '8 dBu', '14 dBu', '20 dBu']) }), setting('outLevel', 'Output level', 'Output', 'Level of the outputs', { format: KIND.db.format }), setting('mix', 'Mix', 'Output', 'Dry sound and delay', { format: KIND.pct.format }), setting('dither', 'Dither', 'Output', 'For a digital recorder with fewer bits', { options: opts(['Off', '20 bits', '16 bits', '8 bits']) }), setting('statusBits', 'Status bits', 'Output', 'The kind of the digital output. The names are in the order of the manual', { options: opts(['AES/EBU', 'S/PDIF']) }),
  setting('mono', 'Delay mode', 'Delay', 'Stereo: up to 5 s. Mono: up to 10 s', { options: opts(['Stereo', 'Mono']) }), setting('delayUnit', 'Delay display', 'Delay', 'What the display of the unit shows', { options: opts(['ms', 'BPM']) }), setting('reverseOffset', 'Reverse offset', 'Delay', 'Moves the reverse delay. The range is the one of the manual', { format: KIND.ms.format }), setting('sync', 'MIDI clock', 'Delay', 'On: the delay follows the MIDI clock. Later software can have note lengths here', onOff),
  setting('bypass', 'Bypass', 'Bypass and pedal', 'On: no delay', onOff), setting('bypassMode', 'Bypass mode', 'Bypass and pedal', '0% mix: only the dry sound. Effect input: the delay can ring out. Effect output: the delay stops at once', { options: opts(['0% mix', 'Effect input', 'Effect output']) }), setting('pedal', 'Pedal', 'Bypass and pedal', 'What the first pedal (tip) does. The second (ring) always taps the tempo', { options: opts(['Bypass', 'Tap tempo', 'Rhythm tap']) }),
  setting('channel', 'MIDI channel', 'MIDI', 'For program changes and controllers', { options: R.channelOptions }), setting('cc', 'Controllers', 'MIDI', 'On: the unit follows controllers', onOff), setting('bank', 'Program changes', 'MIDI', 'The presets that program changes load. Bank select: controller 32, 0 = factory, 1 = user', R.BANK), setting('id', 'SysEx ID', 'MIDI', 'The device ID here follows', { options: range(128).map((n) => [n, String(n)]) }),
];
const settingsObject = { ...R.settingsPart, params: settingParams, layout: [{ group: 'Input' }, { group: 'Output', wide: true }, { group: 'Delay' }, { group: 'Bypass and pedal' }, { group: 'MIDI' }], note: 'Changes work at once. View Angle is not here: set it on the unit.' };

// ------------------------------------------------------------------ simulator and definition
const DEMO = [['Four Steps', { repeats: 4 }], ['Old Tape', { repeats: 0, feedback: 45, on: ['filter'], high: 48, low: 12 }], ['Side to Side', { repeats: 6, on: ['pingpong'], pan: 0 }], ['Gallop', { on: ['rhythm'], taps: [[250, 4], [125, 2], [125, 3], [250, 5]] }], ['Out of the Way', { on: ['dynamic'], repeats: 3 }], ['Backwards', { on: ['reverse'], revStyle: 7, repeats: 5 }], ['Soft Swirl', { on: ['chorus'], speed: 60, repeats: 0 }], ['Wide Slap', { on: ['spatial'], delay: 120, repeats: 1, offset: 215 }], ['Five of Eight', { on: ['rhythm', 'chorus'], delay: 500, quantize: 1, note: 8, taps: [[250, 4], [250, 3], [500, 4], [250, 0], [250, 5]] }], ['Long Walk', { delay: 1500, repeats: 3, on: ['spatial', 'pingpong'], pan: 2 }]];
export const demoPreset = (n) => initPreset(`${DEMO[n % 10][0]}${n > 9 ? ` ${1 + Math.floor(n / 10)}` : ''}`, DEMO[n % 10][1]);
/** how: {zero, sum}: other ways in which a unit could pack its presets. */
export function simulate(how) {
  const sim = R.simulator({ demo: demoPreset, change: (d, _page, i, v) => changeValue(d, i, v), read: (d, _page, i) => word(d, 1 + i), controller: (st, c, v) => byController(st.edit, c, v) }, how), { state } = sim;
  return { state, handle(b) { const m = parse(b); if (m && m.id === R.sGet(state.settings, 'id') && m.at === ALGO && m.page === SYSTEM) { if (m.what === 'value') { setWord(state.edit, 0, clampTo(m.v, 0, 127)); return []; } return [setValue(m.id, SYSTEM, ALGO, word(state.edit, 0))]; } return sim.handle(b); } };
}
export const def = {
  ...R.defPart, simulate: () => simulate(), objects: [presetObject, settingsObject],
  coverage: 'Edits the delay, the rhythm with its ten taps, all additional effects and the settings, reads the 50 factory presets and stores the 100 user presets with a copy of what they replace. Built from TC\'s MIDI specification and the manual, not checked on a unit.',
  midiNotes: [
    'SysEx F0 00 20 1F <SysEx ID> 45 <type> <data> F7. Numbers have 14 bits, the high seven first; negative numbers are 16384 less.',
    '45 <number> asks for a preset: 0 = what plays, 1-50 factory, 51-150 user. The answer is type 20.',
    '20 <number> <74 words> <check>: a preset. Number 0 is heard at once, 51-150 are stored.',
    '22 <0 delay, 1 system> <item> <value> sets one value, 47 <page> <item> asks for it. 46 asks for the rhythm, 21 is the rhythm.',
    'Controllers 16-21: input level, digital input gain, output level, mix, bypass, reverse offset. 22-28 switch spatial, filter, chorus, reverse, dynamic, ping-pong and rhythm. 48-78 are the values 0-30, 80-89 the tap times, 90-99 the tap levels.',
    'The document does not say which bit of a preset belongs to which effect. The editor asks the unit after each switch.',
  ],
};
export default def;
export const _test = { ...R, SET, V, G, get, isOn, setOn, total, params: presetParams, by, settingParams, presetObject, settingsObject, word, setWord };
