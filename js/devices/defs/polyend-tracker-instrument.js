// Polyend Tracker: the Instrument page. Every value of a .pti file, and the controllers that the unit takes for the instrument selected on
// it. Names, ranges and texts are the unit's (polyend-tracker-data.js), the places in polyend-tracker-protocol.js.
import * as T from './polyend-tracker-data.js';
import * as X from './polyend-tracker-protocol.js';

const { I, A, L, AUTOMATIONS, automationAt, lfoAt } = X, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), signed = (v) => (v << 24) >> 24;
export const number = (t) => { const n = Number(String(t).replace(',', '.').replace(/[^0-9.+-]/g, '')); return String(t).trim() && Number.isFinite(n) ? n : null; };
/** 0 to 100 shown in dB by one of the unit's tables. */
export const inDb = (table) => ({
  min: 0, max: 100, control: 'knob', format: (v) => (table[v] == null ? '-inf dB' : `${table[v].toFixed(2)} dB`),
  parse: (t) => { if (/inf|off/i.test(t)) return 0; const n = number(t); if (n == null) return null; let best = 1; for (let i = 1; i <= 100; i++) if (Math.abs(table[i] - n) < Math.abs(table[best] - n)) best = i; return best; },
});
export const knob = (min, max, unit = '', scale = 1) => ({ min, max, control: 'knob', bipolar: min < 0 && max > 0, format: (v) => `${v / scale}${unit}`, parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round(n * scale), min, max); } });
export const listed = (names) => ({ options: names.map((n, i) => [i, n]) });
export const byte = (at) => ({ offset: at, size: 1, get: (d) => d[at], set: (d, v) => { d[at] = v; } }), sbyte = (at) => ({ offset: at, size: 1, get: (d) => signed(d[at]), set: (d, v) => { d[at] = v & 255; } }), word = (at) => ({ offset: at, size: 2, get: (d) => X.u16(d, at), set: (d, v) => X.set16(d, at, v) });
/** A float of 0 to 1 (or to `full`) in steps of a hundredth, as the unit turns it. */
export const share = (at, full = 1) => ({ offset: at, size: 4, get: (d) => { const v = Math.round((100 * X.float(d, at)) / full); return Number.isFinite(v) ? clamp(v, 0, 100) : 0; }, set: (d, v) => X.setFloat(d, at, (v * full) / 100), ...knob(0, 100) });
// A share that the unit shows cut off, not rounded: the value kept here is the nearest one that the unit shows as the number wanted.
const F32 = Math.fround, view = new DataView(new ArrayBuffer(4)), next = (x) => { view.setFloat32(0, x); view.setUint32(0, view.getUint32(0) + 1); return view.getFloat32(0); };
export const cut = (at, full = 1, top = 100) => { const seen = (x) => clamp(Math.trunc(full === 1 ? F32(x * 100) : F32(F32(x / F32(full)) * 100)) || 0, 0, top); return { offset: at, size: 4, get: (d) => seen(X.float(d, at)), set: (d, v) => { let x = F32((v * full) / 100); for (let k = 0; k < 8 && seen(x) < v; k++) x = next(x); X.setFloat(d, at, x); }, ...knob(0, top) }; };
const onOff = listed(['Off', 'On']);

// ------------------------------------------------------------------ the times of the sample
const FULL = 65535;
export const PLAY = ['1-Shot', 'Forward Loop', 'Backward Loop', 'Pingpong Loop', 'Slice', 'Beat Slice', 'Wavetable', 'Granular'], FILTERS = ['Off', 'Low-pass', 'High-pass', 'Band-pass'];
export const rateOf = (d) => 44100 / Math.max(1, 1 - Math.trunc(signed(d[I.rate]) / 12));
export const secondsAt = (d, v) => Math.fround(Math.fround(Math.fround(X.lengthOf(d) / rateOf(d)) * v) / FULL); // as the unit works it out
const place = (d) => ({ format: (v) => (X.lengthOf(d) ? `${secondsAt(d, v).toFixed(3)} s` : String(v)), parse: (t) => { const n = number(t); if (n == null) return null; return X.lengthOf(d) ? clamp(Math.round((n * rateOf(d) * FULL) / X.lengthOf(d)), 0, FULL) : clamp(Math.round(n), 0, FULL); } });
const mode = (d) => d[I.mode], only = (...m) => (d) => m.includes(mode(d));
const point = (key, label, at, when, help) => ({ key, label, group: 'Playback', ...word(at), min: 0, max: FULL, control: 'knob', help, dynamic: (d) => (when(d) ? place(d) : { hidden: true }) });
const not = (...m) => (d) => !m.includes(mode(d));
const WINDOWS = [32, 64, 128, 256, 512, 1024, 2048], slicing = only(4, 5);
/** The window of a wavetable: the unit counts how many of them the sample holds. */
export function setWindow(d, w) { X.set16(d, I.window, w); const n = Math.floor(X.lengthOf(d) / w); X.set32(d, I.windows, n); if (X.u32(d, I.position) >= n) X.set32(d, I.position, Math.max(0, n - 1)); }
export function setMode(d, v) { d[I.mode] = v; d[I.wavetable] = v === X.WAVETABLE ? 1 : 0; if (v === X.WAVETABLE) setWindow(d, WINDOWS.includes(X.u16(d, I.window)) ? X.u16(d, I.window) : 2048); }

// ------------------------------------------------------------------ the automations
const TIME = { min: 0, max: 10000, control: 'knob', format: (v) => `${v} ms`, parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round(/[0-9]\s*s$/i.test(t) && !/ms/i.test(t) ? n * 1000 : n), 0, 10000); } };
export const kindOf = (d, k) => { const a = automationAt(k); return !d[a + A.on] ? 0 : d[a + A.lfo] ? 2 : 1; };
const forKind = (k, want, more) => (d) => (kindOf(d, k) === want ? more ?? {} : { hidden: true });
const automation = (k) => {
  const a = automationAt(k), l = lfoAt(k), group = AUTOMATIONS[k], speeds = k ? T.SPEEDS : T.VOLUME_SPEEDS, key = (n) => `a${k}${n}`, env = (d) => (kindOf(d, k) === 1 ? {} : { hidden: true });
  return [
    { key: key('type'), label: 'Type', group, offset: a + A.lfo, size: 2, ...listed(T.AUTOMATION), relayout: true, get: (d) => kindOf(d, k), set: (d, v) => { d[a + A.on] = v ? 1 : 0; if (v) d[a + A.lfo] = v === 2 ? 1 : 0; } },
    { key: key('amount'), label: 'Amount', group, ...share(a + A.amount), dynamic: env }, { key: key('delay'), label: 'Delay', group, ...word(a + A.delay), ...TIME, dynamic: env },
    { key: key('attack'), label: 'Attack', group, ...word(a + A.attack), ...TIME, dynamic: env }, { key: key('hold'), label: 'Hold', group, ...word(a + A.hold), ...TIME, dynamic: env }, { key: key('decay'), label: 'Decay', group, ...word(a + A.decay), ...TIME, dynamic: env },
    { key: key('sustain'), label: 'Sustain', group, ...share(a + A.sustain), dynamic: env }, { key: key('release'), label: 'Release', group, ...word(a + A.release), ...TIME, dynamic: env },
    { key: key('shape'), label: 'Shape', group, ...byte(l + L.shape), ...listed(T.SHAPES), dynamic: forKind(k, 2) }, { key: key('speed'), label: 'Speed', group, ...byte(l + L.speed), ...listed(speeds), control: 'list', help: 'How long one round of the LFO is', dynamic: forKind(k, 2) },
    { key: key('depth'), label: 'LFO amount', group, ...share(l + L.amount), dynamic: forKind(k, 2) },
  ].map((p) => ({ section: 'automation', ...p }));
};
export const PARAMS = [
  { key: 'mode', label: 'Play mode', group: 'Playback', ...byte(I.mode), ...listed(PLAY), control: 'list', relayout: true, set: setMode },
  point('start', 'Start', I.start, not(6)), point('loopStart', 'Loop start', I.loopStart, only(1, 2, 3)), point('loopEnd', 'Loop end', I.loopEnd, only(1, 2, 3)), point('end', 'End', I.end, not(6)),
  { key: 'sliceCount', label: 'Slices', group: 'Playback', ...byte(I.sliceCount), min: 0, max: X.SLICES, control: 'number', relayout: true, help: 'A new slice starts in the middle of the space behind the last one', set: (d, v) => setSlices(d, v), dynamic: (d) => (slicing(d) ? {} : { hidden: true }) },
  { key: 'slice', label: 'Slice selected', group: 'Playback', ...byte(I.slice), options: [[0, 'Slice 1']], control: 'list', dynamic: (d) => (slicing(d) && d[I.sliceCount] ? { options: Array.from({ length: d[I.sliceCount] }, (_, i) => [i, `Slice ${i + 1}`]) } : { hidden: true }) },
  { key: 'window', label: 'Window', group: 'Playback', offset: I.window, size: 2, options: WINDOWS.map((w) => [w, `${w} samples`]), control: 'list', relayout: true, get: (d) => X.u16(d, I.window), set: setWindow, help: 'How long one wave of the wavetable is', dynamic: (d) => (mode(d) === X.WAVETABLE ? {} : { hidden: true }) },
  { key: 'position', label: 'Position', group: 'Playback', offset: I.position, size: 4, min: 0, max: 255, control: 'knob', get: (d) => X.u32(d, I.position), set: (d, v) => X.set32(d, I.position, v), format: (v) => String(v + 1), parse: (t) => { const n = number(t); return n == null ? null : Math.round(n) - 1; }, dynamic: (d) => (mode(d) === X.WAVETABLE ? { max: Math.max(0, X.u32(d, I.windows) - 1) } : { hidden: true }), help: 'Which wave of the wavetable plays' },
  { key: 'grain', label: 'Grain length', group: 'Playback', ...word(I.grain), min: 44, max: 44100, control: 'knob', format: (v) => `${(v / 44.1).toFixed(1)} ms`, parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round(n * 44.1), 44, 44100); }, dynamic: (d) => (mode(d) === X.GRANULAR ? { max: clamp(X.lengthOf(d) || 44100, 45, 44100) } : { hidden: true }) },
  { ...point('grainPosition', 'Grain position', I.grainPosition, only(7)) }, { key: 'shape', label: 'Grain shape', group: 'Playback', ...byte(I.shape), ...listed(['Square', 'Triangle', 'Gauss']), dynamic: (d) => (mode(d) === X.GRANULAR ? {} : { hidden: true }) },
  { key: 'direction', label: 'Grain direction', group: 'Playback', ...byte(I.direction), ...listed(['Forward', 'Backward', 'PingPong']), dynamic: (d) => (mode(d) === X.GRANULAR ? {} : { hidden: true }) },
  { key: 'rate', label: 'Sample rate', group: 'Playback', ...sbyte(I.rate), options: [[0, '44.1 kHz'], [-12, '22.05 kHz']], readOnly: true, help: 'Chosen when the sample is loaded' },
  { key: 'volume', label: 'Volume', group: 'Sound', ...byte(I.volume), ...inDb(T.VOLUME_DB) }, { key: 'panning', label: 'Panning', group: 'Sound', ...word(I.panning), min: -50, max: 50, control: 'knob', bipolar: true, get: (d) => X.u16(d, I.panning) - 50, set: (d, v) => X.set16(d, I.panning, v + 50) },
  { key: 'tune', label: 'Tune', group: 'Sound', ...sbyte(I.tune), ...knob(-24, 24, ' st') }, { key: 'finetune', label: 'Finetune', group: 'Sound', ...sbyte(I.finetune), ...knob(-100, 100, ' c') },
  { key: 'filter', label: 'Filter', group: 'Filter', offset: I.filter, size: 2, ...listed(FILTERS), get: (d) => (d[I.filterOn] ? d[I.filter] + 1 : 0), set: (d, v) => { d[I.filterOn] = v ? 1 : 0; if (v) d[I.filter] = v - 1; } },
  { key: 'cutoff', label: 'Cutoff', group: 'Filter', ...cut(I.cutoff) }, { key: 'resonance', label: 'Resonance', group: 'Filter', ...cut(I.resonance, X.MAX_RESONANCE) },
  { key: 'overdrive', label: 'Overdrive', group: 'Effects', ...byte(I.overdrive), ...knob(0, 100) }, { key: 'bits', label: 'Bit depth', group: 'Effects', ...byte(I.bits), ...knob(4, 16, ' bit') },
  { key: 'reverb', label: 'Reverb send', group: 'Effects', ...byte(I.reverb), ...inDb(T.SEND_DB) }, { key: 'delay', label: 'Delay send', group: 'Effects', ...byte(I.delay), ...inDb(T.SEND_DB) },
  ...Array.from({ length: X.SLICES }, (_, i) => ({ key: `slice${i}`, label: `Slice ${i + 1}`, group: 'Slices', section: 'slices', ...word(I.slices + 2 * i), min: 0, max: FULL, control: 'knob', dynamic: (d) => (i < d[I.sliceCount] ? place(d) : { hidden: true }), help: 'Where the slice starts' })),
  ...AUTOMATIONS.map((_, k) => automation(k)).flat(),
].map((p) => ({ section: 'sound', ...p }));
export const SECTIONS = [{ key: 'sound', label: 'Sound' }, { key: 'automation', label: 'Automation' }, { key: 'slices', label: 'Slices' }];
export const LAYOUT = ['Playback', 'Sound', 'Filter', 'Effects', 'Slices', ...AUTOMATIONS].map((group) => ({ group }));
export const INFO = { Slices: { wide: true, note: 'Used by the play modes Slice and Beat Slice. Set how many there are under Playback.' }, 'Wavetable position': { note: 'Used by the play mode Wavetable.' }, 'Granular position': { note: 'Used by the play mode Granular.' } };
export function setSlices(d, n) {
  const was = d[I.sliceCount]; let from = was ? X.u16(d, I.slices + 2 * (was - 1)) : 0;
  for (let i = was; i < n; i++) { if (i) from += Math.floor((FULL - from) / 2); X.set16(d, I.slices + 2 * i, from); } d[I.sliceCount] = n; if (d[I.slice] >= n) d[I.slice] = Math.max(0, n - 1);
}
/** Slices of the same length. */
export function equalSlices(d, n) { for (let i = 0; i < X.SLICES; i++) X.set16(d, I.slices + 2 * i, i < n ? Math.round((i * FULL) / n) : 0); d[I.sliceCount] = n; d[I.slice] = 0; return d; }

// ------------------------------------------------------------------ the controllers it takes: [controller, the value it makes of 0 to 127]
const scaled = (max, from = 0) => (v) => from + Math.trunc((v * max) / 127);
const times = (v) => (v <= 64 ? Math.trunc((v * 100) / 64) * 10 : 1000 + Math.trunc(((v - 64) * 90) / 63) * 100);
const PLAIN = {
  cutoff: [1, scaled(100)], finetune: [3, scaled(200, -100), 2], tune: [5, scaled(48, -24), 2], volume: [7, scaled(100)], filter: [9, (v) => v >> 5], panning: [10, scaled(100, -50)], resonance: [11, scaled(100)],
  overdrive: [12, scaled(100)], bits: [13, scaled(12, 4)], reverb: [14, scaled(100)], delay: [15, scaled(100)], shape: [18, scaled(2)], direction: [19, scaled(2)], grainPosition: [16, scaled(65535)],
};
const AUTOMATION_CC = [20, 26, 83, 102, 108, 114], KIND = (v) => (v < 64 ? 0 : v < 127 ? 1 : 2);
export const LIVE = { ...PLAIN };
AUTOMATION_CC.forEach((c, k) => Object.assign(LIVE, {
  [`a${k}type`]: [c, KIND], [`a${k}attack`]: [c + 1, times], [`a${k}decay`]: [c + 2, times], [`a${k}sustain`]: [c + 3, scaled(100)], [`a${k}release`]: [c + 4, times], [`a${k}amount`]: [c + 5, scaled(100)],
  [`a${k}shape`]: [c + 1, (v) => v >> 5], [`a${k}speed`]: [c + 2, scaled((k ? T.SPEEDS : T.VOLUME_SPEEDS).length - 1), 6], [`a${k}depth`]: [c + 5, scaled(100)],
}));
/** The controller value that comes nearest to a value of the unit. */
export function nearest(f, x) { let best = 0; for (let v = 1; v < 128; v++) if (Math.abs(f(v) - x) < Math.abs(f(best) - x)) best = v; return best; }
const windows = (d) => { const n = Math.max(1, Math.floor(Math.log2(Math.max(32, Math.min(2048, X.lengthOf(d) || 2048)))) - 4); return (v) => 32 << Math.trunc((v * (n - 1)) / 127); };
/** Controller messages for one value; [] for one without a controller. A speed moves at most five places with a message, so it goes several times,
 * and Tune, Finetune and Window land exactly with the second one. The filter counts from where it is, so it goes off first; Cutoff and Resonance count only while it is on. */
export function messagesFor(key, d, channel = 0) {
  let e = LIVE[key]; if (key === 'window' && mode(d) === X.WAVETABLE) e = [17, windows(d), 2]; if (key === 'position' && mode(d) === X.WAVETABLE) e = [16, scaled(Math.max(0, X.u32(d, I.windows) - 1))];
  if (!e || (['cutoff', 'resonance'].includes(key) && !d[I.filterOn])) return [];
  if (key === 'filter') return [0, nearest(e[1], d[I.filter] + 1)].slice(0, d[I.filterOn] ? 2 : 1).map((v) => Uint8Array.of(0xb0 | channel, e[0], v)).concat(...['cutoff', 'resonance'].map((k) => messagesFor(k, d, channel)));
  const p = PARAMS.find((x) => x.key === key), v = nearest(e[1], p.get(d)); return Array.from({ length: e[2] ?? 1 }, () => Uint8Array.of(0xb0 | channel, e[0], v));
}
/** Every value with a controller, kinds before their values. Values that are hidden (of another play mode or kind) are left out. */
export const allMessages = (d, channel = 0) => PARAMS.filter((p) => !p.dynamic?.(d).hidden && !['cutoff', 'resonance'].includes(p.key)).flatMap((p) => messagesFor(p.key, d, channel));
/** Where a value ends on the unit when it is sent: the controllers have 128 places, so times and Finetune come only near. */
export const landing = (key, d) => { const e = key === 'window' ? [17, windows(d)] : key === 'position' ? [16, scaled(Math.max(0, X.u32(d, I.windows) - 1))] : LIVE[key], p = PARAMS.find((x) => x.key === key); return e[1](nearest(e[1], p.get(d))); };
