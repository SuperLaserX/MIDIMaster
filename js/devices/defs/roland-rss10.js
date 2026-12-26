// Roland RSS-10 Sound Space Processor (1995): the editor from its v1.01 program (docs/devices/roland-rss10.md). The unit has no
// memories and sends no setting: the editor shows what it sent last. Messages: DT1 (F0 41 id 6C 12 <address, 2 bytes> ... F7),
// a value in each byte or low, high 7 bits. The unit places a source by X (front), Y (left) and Z (up) with 14 bits and a unit
// of 1, 2, 4 or 8 cm; the editor keeps azimuth, elevation and distance, the parameters of the owner's manual.
import { emptyReport } from '../../core/mainlib/common.js';
import { dt1 as rolandDt1, parseDt1 } from '../../core/midi/roland.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { FAR, positionMap } from './roland-rss10-map.js';

const FAMILY = 'roland-rss10', UNIT = 'RSS-10', MODEL = [0x6c], RAD = Math.PI / 180;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const dev = (ctx) => (ctx?.deviceId ?? 0) & 0x7f;
const dt1 = (ctx, addr, data) => rolandDt1(MODEL, dev(ctx), addr, data);
const lo7 = (v) => v & 0x7f, hi7 = (v) => v >> 7 & 0x7f;

// ------------------------------------------------------------------ the setting: 35 bytes of the editor's own
export const SIZE = 35;
const O = { func: 0, delay: 1, move: 2, A: 3, B: 14, size: 25, time: 26, level: 27, wall: 28, flavor: 29, floor: 30, floorColor: 32, reflection: 33, out: 34 };
const S = { az: 0, el: 2, dist: 3, level: 5, direct: 6, mute: 7, clip: 8, noLimit: 10 }; // in A and B: azimuth + 179, elevation + 90, distance and clipping area in cm
export const FLYING = 0x10, STATIONARY = 0x21, TRANSAURAL = 1;
const get16 = (d, o) => d[o] | d[o + 1] << 8, put16 = (d, o, v) => { d[o] = v & 255; d[o + 1] = v >> 8; };
export const source = (d, k) => { const o = O[k]; return { az: get16(d, o) - 179, el: d[o + 2] - 90, dist: get16(d, o + 3) }; };
const place = (d, k, { az, el, dist }) => { const o = O[k]; put16(d, o, az + 179); d[o + 2] = el + 90; put16(d, o + 3, dist); };
/** As the unit is after power on. */
export function initial() {
  const d = new Uint8Array(SIZE);
  d[O.func] = STATIONARY; d[O.delay] = 1; d[O.move] = 103;
  for (const [k, az] of [['A', -24], ['B', 24]]) { place(d, k, { az, el: 0, dist: 100 }); d[O[k] + S.level] = 127; put16(d, O[k] + S.clip, 100); }
  d[O.size] = 8; d[O.time] = 32; d[O.level] = 127; d[O.wall] = 16; put16(d, O.floor, 120); d[O.floorColor] = 16; d[O.reflection] = 127; d[O.out] = 127;
  return d;
}

/** The unit's X, Y, Z and unit (cm = 1 << u) for a place. */
export function toXyz({ az, el, dist }) {
  const c = Math.cos(el * RAD) * dist, v = [c * Math.cos(az * RAD), -c * Math.sin(az * RAD), Math.sin(el * RAD) * dist];
  let u = 0; while (u < 3 && Math.max(...v.map(Math.abs)) / (1 << u) > 8191) u++;
  return { xyz: v.map((x) => clamp(Math.round(x / (1 << u)), -8191, 8191) + 0), u };
}
export function fromXyz([x, y, z], u) {
  const flat = Math.hypot(x, y), az = Math.round(Math.atan2(-y, x) / RAD);
  return { az: az === -180 ? 180 : az, el: Math.round(Math.atan2(z, flat) / RAD), dist: Math.min(FAR, Math.round(Math.hypot(flat, z) * (1 << u))) };
}
// Room sizes and reverb times rise in equal steps of their logarithm; each size has 33 of the 53 times (1 m: to 4 s; 100 m: from 1 s).
export const roomMeters = (i) => 10 ** (i / 5), seconds = (i) => 0.1 * 10 ** (i / 20), timesOf = (size) => [2 * size, 2 * size + 32];
const num = (x) => (x < 1 ? x.toFixed(2) : x < 10 ? x.toFixed(1) : String(Math.round(x)));
const SIZES = ['1', '1.6', '2.5', '4', '6.3', '10', '16', '25', '40', '63', '100'];
export function settle(data) {
  const d = Uint8Array.from(data);
  d[O.size] = Math.min(d[O.size], 10); d[O.time] = clamp(d[O.time], ...timesOf(d[O.size])); d[O.flavor] = Math.min(d[O.flavor], 2);
  if (![FLYING, STATIONARY, TRANSAURAL].includes(d[O.func])) d[O.func] = STATIONARY;
  return d;
}
const settled = (d) => { d.set(settle(d)); };

// ------------------------------------------------------------------ messages
const at = (k) => (k === 'A' ? 0 : 8);
export function placeMsg(d, k, ctx) {
  const { xyz, u } = toXyz(source(d, k)), o = O[k];
  return dt1(ctx, [8, at(k)], [...xyz.flatMap((v) => [lo7(v), hi7(v)]), u | (d[o + S.direct] ? 0x40 : 0) | (d[o + S.mute] ? 0x20 : 0)]);
}
const sourceMsg = (d, k, ctx) => { const o = O[k], c = get16(d, o + S.clip); return dt1(ctx, [7, at(k)], [d[o + S.level], lo7(c), hi7(c), d[o + S.noLimit]]); };
const floorMsg = (d, ctx) => { let v = get16(d, O.floor), u = 0; while (v >> u > 16383) u++; v >>= u; return dt1(ctx, [5, 4], [lo7(v), hi7(v), u]); };
const HOLD = [3, 0x0b];
/** Everything as the unit's own demos do it: hold (it takes the values and waits), all values, then go on. */
export const spaceMsgs = (d0, ctx) => { const d = settle(d0); return [
  dt1(ctx, HOLD, [1]), dt1(ctx, [0, 0], [d[O.func]]), dt1(ctx, [0, 5], [d[O.delay], d[O.move]]), sourceMsg(d, 'A', ctx), sourceMsg(d, 'B', ctx), placeMsg(d, 'A', ctx), placeMsg(d, 'B', ctx),
  dt1(ctx, [4, 0], [d[O.size] * 8, d[O.time] * 2, d[O.level], d[O.wall] * 4, d[O.flavor] * 16]), dt1(ctx, [4, 7], [d[O.out]]), floorMsg(d, ctx), dt1(ctx, [5, 8], [d[O.floorColor] * 4, d[O.reflection]]), dt1(ctx, HOLD, [0])]; };

export const parse = (raw) => { const m = raw?.length > 8 ? parseDt1(raw, MODEL, 2) : null; return m && m.data.length ? m : null; };
const each = (m, fn) => { let [a, b] = m.addr; for (const v of m.data) { fn(a, b, v); b++; } };
/** Puts what the messages set into the setting d; false when none of them does. */
export function apply(d, raw, held = {}) {
  const m = parse(raw); let used = false;
  if (!m) return false;
  const set = (o, v) => { d[o] = v; used = true; };
  each(m, (a, b, v) => {
    held[a * 128 + b] = v; const had = (x, y) => held[x * 128 + y] ?? 0, word = (x, y) => had(x, y) | had(x, y + 1) << 7;
    if (a === 0) { if (b === 0) { if ([FLYING, STATIONARY, TRANSAURAL].includes(v)) set(O.func, v); } else if (b === 5) set(O.delay, v & 1); else if (b === 6) set(O.move, v); }
    else if (a === 4) { if (b === 0) set(O.size, Math.min(v >> 3, 10)); else if (b === 1) set(O.time, v >> 1); else if (b === 2) set(O.level, v); else if (b === 3) set(O.wall, v >> 2); else if (b === 4) set(O.flavor, Math.min(v >> 4, 2)); else if (b === 7) set(O.out, v); }
    else if (a === 5) { if (b === 5 || b === 6) { put16(d, O.floor, Math.min(65535, word(5, 4) << (had(5, 6) & 3))); used = true; } else if (b === 8) set(O.floorColor, v >> 2); else if (b === 9) set(O.reflection, v); }
    else if ((a === 7 || a === 8) && b < 16) {
      const k = b < 8 ? 'A' : 'B', n = b & 7, o = O[k];
      if (a === 7) { if (n === 0) set(o + S.level, v); else if (n === 2) { put16(d, o + S.clip, Math.min(1000, word(7, b - 1))); used = true; } else if (n === 3) set(o + S.noLimit, v ? 1 : 0); }
      else if (n === 6) {
        const xyz = [0, 2, 4].map((i) => word(8, at(k) + i) << 18 >> 18);
        place(d, k, fromXyz(xyz, v & 3)); d[o + S.direct] = v & 0x40 ? 1 : 0; d[o + S.mute] = v & 0x20 ? 1 : 0; used = true;
      }
    }
  });
  if (used) d.set(settle(d));
  return used;
}
export function fromMessages(msgs) { const d = initial(), held = {}; let used = false; for (const raw of msgs) used = apply(d, raw, held) || used; return used ? d : null; }

// ------------------------------------------------------------------ the page
const FUNCTIONS = [[FLYING, 'Flying'], [STATIONARY, 'Stationary'], [TRANSAURAL, 'Transaural']], has = (d, k) => d[O.func] === STATIONARY || (d[O.func] === FLYING && k === 'A');
const side = (v) => (v === 0 ? '0° front' : Math.abs(v) === 180 ? '180° rear' : `${Math.abs(v)}° ${v < 0 ? 'left' : 'right'}`);
const typedSide = (t) => { const n = parseFloat(t); return !Number.isFinite(n) ? null : /l/i.test(t.replace(/^[^a-z]*/i, '')) ? -Math.abs(n) : n; };
const metres = (cm) => (cm < 100 ? `${cm} cm` : `${+(cm / 100).toFixed(cm < 10000 ? 2 : 1)} m`);
const typedMetres = (t) => { const n = parseFloat(String(t).replace(',', '.')); return !Number.isFinite(n) ? null : /cm/i.test(t) ? Math.round(n) : Math.round(n * 100); };
const when = (on, x = {}) => ({ dynamic: (d) => ({ hidden: !on(d), ...(x.of?.(d) || {}) }) });
const notTransaural = (d) => d[O.func] !== TRANSAURAL;
const position = (k) => (_v, ctx, d) => placeMsg(d, k, ctx), level = (k, n, of) => (_v, ctx, d) => dt1(ctx, [7, at(k) + n], of(d));
const sourceParams = (k) => {
  const o = O[k], on = when((d) => has(d, k)), group = `Source ${k}`, input = `input ${k}`;
  return [
    { key: `az${k}`, label: 'Azimuth', group, min: -179, max: 180, bipolar: true, format: side, parse: typedSide, get: (d) => source(d, k).az, set: (d, v) => place(d, k, { ...source(d, k), az: v }), send: position(k), ...on, help: `The horizontal direction of ${input}.` },
    { key: `el${k}`, label: 'Elevation', group, min: -90, max: 90, bipolar: true, format: (v) => (v ? `${Math.abs(v)}° ${v < 0 ? 'down' : 'up'}` : '0°'), parse: (t) => { const n = parseFloat(t); return !Number.isFinite(n) ? null : /down/i.test(t) ? -Math.abs(n) : n; }, get: (d) => source(d, k).el, set: (d, v) => place(d, k, { ...source(d, k), el: v }), send: position(k), ...on, help: `The vertical direction of ${input}.` },
    { key: `dist${k}`, label: 'Distance (cm)', group, min: 0, max: FAR, control: 'number', get: (d) => source(d, k).dist, set: (d, v) => place(d, k, { ...source(d, k), dist: v }), send: position(k), ...on, help: 'From the listener. Steps of 1 cm to 81 m and of 8 cm to 655 m. The Absolute delay mode reaches 352 m.' },
    { key: `level${k}`, label: 'Level', group, offset: o + S.level, min: 0, max: 127, send: level(k, 0, (d) => [d[o + S.level]]), ...on, help: `The level of ${input}. The manual does not name it.` },
    { key: `direct${k}`, label: 'Direct sound', group, offset: o + S.direct, options: [[0, 'On'], [1, 'Off']], send: position(k), ...on, help: 'Off: only the reverb of this source stays. The floor reflection goes off too.' },
    { key: `mute${k}`, label: 'Mute', group, offset: o + S.mute, options: [[0, 'Off'], [1, 'On']], send: position(k), ...on, help: 'On: no direct sound and no reverb. The manual does not name it.' },
    { key: `clip${k}`, label: 'Clipping area', group, min: 0, max: 1000, format: metres, parse: typedMetres, get: (d) => get16(d, o + S.clip), set: (d, v) => put16(d, o + S.clip, v), send: level(k, 1, (d) => { const c = get16(d, o + S.clip); return [lo7(c), hi7(c)]; }), ...on, help: 'Nearer than this, the source gets no louder. A larger area makes distant sounds louder.' },
    { key: `limit${k}`, label: 'Clipping', group, offset: o + S.noLimit, options: [[0, 'On'], [1, 'Off']], send: level(k, 3, (d) => [d[o + S.noLimit]]), ...on, help: 'Off: the level also rises inside the clipping area. The manual does not name it.' },
  ];
};
const one = (a, b, of) => (_v, ctx, d) => dt1(ctx, [a, b], [of(d)]);
// Flying: the unit takes no place and level of source B. Not flying: it takes no movement time. So a new mode sends them again.
const funcMsgs = (_v, ctx, d) => [dt1(ctx, [0, 0], [d[O.func]]), ...(d[O.func] === FLYING ? [dt1(ctx, [0, 6], [d[O.move]])] : d[O.func] === STATIONARY ? [sourceMsg(d, 'B', ctx), placeMsg(d, 'B', ctx)] : [])];
export const params = [
  { key: 'func', label: 'Function mode', group: 'Mode', offset: O.func, control: 'list', options: FUNCTIONS, send: funcMsgs, help: 'Flying moves source A smoothly. Stationary places A and B. Transaural plays binaural recordings on speakers.' },
  { key: 'delay', label: 'Delay mode', group: 'Mode', offset: O.delay, options: [[0, 'Absolute'], [1, 'Relative']], send: one(0, 5, (d) => d[O.delay]), ...when((d) => d[O.func] === FLYING), help: 'Absolute: a source that moves has the Doppler effect. Relative: no Doppler effect.' },
  { key: 'move', label: 'Movement time', group: 'Mode', offset: O.move, min: 0, max: 127, send: one(0, 6, (d) => d[O.move]), ...when((d) => d[O.func] === FLYING), help: 'How slowly the sound follows a new position. The demos of the unit use 20. The manual does not name it.' },
  { key: 'out', label: 'Output level', group: 'Mode', offset: O.out, min: 0, max: 127, send: one(4, 7, (d) => d[O.out]), help: 'Normally at its maximum.' },
  ...sourceParams('A'), ...sourceParams('B'),
  { key: 'level', label: 'Level', group: 'Reverb', offset: O.level, min: 0, max: 127, send: one(4, 2, (d) => d[O.level]), ...when(notTransaural), help: 'The reverb against the direct sound.' },
  { key: 'size', label: 'Room size (m)', group: 'Reverb', offset: O.size, control: 'list', options: SIZES.map((t, i) => [i, t]), after: settled, send: one(4, 0, (d) => d[O.size] * 8), ...when(notTransaural), help: 'Each size has its own range of reverb times.' },
  { key: 'time', label: 'Reverb time (s)', group: 'Reverb', offset: O.time, control: 'list', options: upTo(53).map((i) => [i, num(seconds(i))]), send: one(4, 1, (d) => d[O.time] * 2), ...when(notTransaural, { of: (d) => { const [a] = timesOf(Math.min(d[O.size], 10)); return { options: upTo(33).map((i) => [a + i, num(seconds(a + i))]) }; } }), help: 'Below 4 s with 1 m, above 1 s with 100 m.' },
  { key: 'wall', label: 'Wall color', group: 'Reverb', offset: O.wall, min: 0, max: 31, send: one(4, 3, (d) => d[O.wall] * 4), ...when(notTransaural), help: 'The tone of the reverb.' },
  { key: 'flavor', label: 'Flavor type', group: 'Reverb', offset: O.flavor, control: 'list', options: [[0, '1'], [1, '2'], [2, '3']], send: one(4, 4, (d) => d[O.flavor] * 16), ...when(notTransaural), help: 'Give each RSS-10 its own type when you mix the reverb of more than one unit.' },
  { key: 'floor', label: 'Floor distance (cm)', group: 'Floor', min: 0, max: FAR, control: 'number', get: (d) => get16(d, O.floor), set: (d, v) => put16(d, O.floor, v), send: (_v, ctx, d) => floorMsg(d, ctx), ...when(notTransaural), help: 'From the ears down to the floor.' },
  { key: 'reflection', label: 'Reflection', group: 'Floor', offset: O.reflection, min: 0, max: 127, send: one(5, 9, (d) => d[O.reflection]), ...when(notTransaural), help: 'The level of the floor reflection.' },
  { key: 'floorColor', label: 'Floor color', group: 'Floor', offset: O.floorColor, min: 0, max: 31, send: one(5, 8, (d) => d[O.floorColor] * 4), ...when(notTransaural), help: 'The tone of the floor reflection.' },
];
export function nameOf(d) {
  if (d[O.func] === TRANSAURAL) return 'Transaural';
  const a = source(d, 'A');
  return `${d[O.func] === FLYING ? 'Flying' : 'Stationary'} ${side(a.az)}, ${SIZES[Math.min(10, d[O.size])]} m room ${num(seconds(d[O.time]))} s`;
}

// ------------------------------------------------------------------ the translator (the reverb; positions stay in extra)
function toCommon(d0) {
  const d = settle(d0.slice(0, SIZE)), s = seconds(d[O.time]), m = roomMeters(d[O.size]);
  return { model: 1, kind: 'effect', name: nameOf(d), effects: d[O.func] === TRANSAURAL ? {} : { reverb: { type: `${m >= 25 ? 'HALL' : 'ROOM'} ${SIZES[d[O.size]]}`, seconds: +s.toFixed(2), time: clamp(s / 25, 0, 1), level: d[O.level] / 127 } },
    extra: { family: FAMILY, model: UNIT, data: Array.from(d), match: hashBytes(d) } };
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Setting (exact)'); return { data: settle(x.data.map((y) => y & 255)), report: tidy(r) }; }
  const d = Uint8Array.from(base?.length === SIZE ? base : initial()), fx = c?.effects || {}, rv = fx.reverb && (fx.reverb.level ?? 1) > 0 ? fx.reverb : null, ok = Number.isFinite;
  if (rv) {
    if (d[O.func] === TRANSAURAL) d[O.func] = STATIONARY;
    const t = String(rv.type || ''), s = ok(rv.seconds) ? Math.abs(rv.seconds) : ok(rv.time) ? rv.time * 25 : null, m = Number(/(\d+(\.\d+)?)/.exec(t)?.[1]) || (/hall|church|cathedral/i.test(t) ? 40 : /plate/i.test(t) ? 10 : 6);
    d[O.size] = clamp(Math.round(5 * Math.log10(m)), 0, 10);
    if (s) { const i = clamp(Math.round(20 * Math.log10(s / 0.1)), 0, 52); d[O.size] = clamp(d[O.size], Math.ceil((i - 32) / 2), Math.floor(i / 2)); d[O.time] = i; }
    if (ok(rv.level)) d[O.level] = Math.round(clamp(rv.level, 0, 1) * 127);
    r.approximated.push('Reverb: room size, reverb time and level'); if (ok(rv.preDelayMs) && rv.preDelayMs > 0) r.dropped.push('Reverb pre-delay');
  } else r.dropped.push('No reverb in the source: the setting keeps its reverb');
  for (const k of Object.keys(fx)) if (k !== 'reverb') r.dropped.push(`Effect ${k}`);
  return { data: settle(d), report: tidy(r) };
}

// ------------------------------------------------------------------ the settings
const G = { output: 0, angle: 1, phase: 2, bypass: 3, lock: 4, partA: 5, partB: 6, cc: 7, demoLock: 8, receive: 9, demo: 10, groups: 11 }, GROUPS = 62;
export const ANGLES = [12, 24, 30, 36, 48, 60, 72, 84];
export const initSystem = () => { const d = new Uint8Array(G.groups + GROUPS); d[G.output] = 2; d[G.angle] = 2; d[G.partB] = 1; d[G.demo] = 1; return d; };
const SYS = { output: [0, 1], angle: [0, 2, (v) => ANGLES[v] / 3], phase: [0, 3], bypass: [3, 3], lock: [3, 2], partA: [1, 0], partB: [1, 1], cc: [3, 0x0d], demoLock: [3, 0x0c], receive: [3, 0x0e, (v) => (v ? 0x7f : 0)] };
const sysMsg = (k, v, ctx) => { const [a, b, of = (x) => x] = SYS[k]; return dt1(ctx, [a, b], [of(v)]); };
const onOff = [[0, 'Off'], [1, 'On']], take = [[0, 'Take'], [1, 'Ignore']], NOT = 'The manual does not name it.';
export const systemParams = [
  ...[['output', 'Output mode', 'Output', [[2, 'Speaker'], [1, 'Headphones'], [0, 'Binaural']], 'Speaker removes the sound that reaches the wrong ear.'], ['angle', 'Speaker angle', 'Output', ANGLES.map((a, i) => [i, `${a}°`]), 'From the center to one speaker. The unit uses it in the Speaker mode.'],
    ['phase', 'Output phase', 'Output', [[0, 'Normal'], [1, 'Inverted']], NOT], ['bypass', 'Bypass', 'Output', onOff, 'On: the unit gives out its input unchanged.'], ['lock', 'Panel lock', 'Panel', onOff, 'On: the buttons change nothing. On the unit, press LOCK for two seconds.'],
    ['cc', 'Control changes', 'MIDI', take, `Take: an MCR-8 can change the settings when the MCR-8 mode is on. ${NOT}`], ['demoLock', 'Demo number', 'MIDI', take, `Ignore: MIDI messages do not select another demo. ${NOT}`], ['receive', 'Setting messages', 'MIDI', take, `Ignore: the unit takes no setting until you select Take again. ${NOT}`]]
    .map(([key, label, group, options, help]) => ({ key, label, group, offset: G[key], options, control: 'list', help, send: (v, ctx) => sysMsg(key, v, ctx) })),
  ...['A', 'B'].map((k) => ({ key: `part${k}`, label: `Number of source ${k}`, group: 'Several units', offset: G[`part${k}`], min: 0, max: 63, format: (v) => String(v + 1), help: `The number of input ${k} in messages for many units at once. ${NOT}`, send: (v, ctx) => sysMsg(`part${k}`, v, ctx) })),
  { key: 'demo', label: 'Demo', group: 'Demo', offset: G.demo, control: 'list', options: upTo(91).map((i) => [i, i ? String(i) : '0 All demos of the ROM list']), send: (v, ctx) => dt1(ctx, [3, 0], [v]), help: 'The demos move the sound at the inputs. The unit plays 91-99 from its panel only.' },
  ...upTo(GROUPS).map((i) => ({ key: `g${i}`, label: `Device ID ${65 + i}`, group: 'Group IDs', offset: G.groups + i, options: onOff, control: 'switch', send: (v, ctx) => dt1(ctx, [2, i], [v]), help: `On: the unit also takes messages with device ID ${65 + i} (byte ${(64 + i).toString(16).toUpperCase()}h). ${NOT}` })),
];
const systemMsgs = (d, ctx) => [...Object.keys(SYS).filter((k) => k !== 'receive').map((k) => sysMsg(k, d[G[k]], ctx)), dt1(ctx, [3, 0], [Math.min(d[G.demo], 90)]), dt1(ctx, [2, 0], Array.from(d.slice(G.groups, G.groups + GROUPS), (v) => (v ? 1 : 0))), sysMsg('receive', d[G.receive], ctx)];
export function applySystem(d, raw) {
  const m = parse(raw); let used = false;
  if (!m) return false;
  const set = (o, v) => { d[o] = v; used = true; };
  each(m, (a, b, v) => {
    if (a === 2 && b < GROUPS) return v < 2 ? set(G.groups + b, v) : undefined;
    if (a === 3 && b === 0) return v < 91 ? set(G.demo, v) : undefined;
    if (a === 0 && b === 2) return ANGLES.includes(v * 3) ? set(G.angle, ANGLES.indexOf(v * 3)) : undefined;
    const k = Object.keys(SYS).find((x) => SYS[x][0] === a && SYS[x][1] === b), top = { output: 2, partA: 63, partB: 63 }[k] ?? 1;
    if (k === 'receive') return v === 0 || v === 0x7f ? set(G.receive, v ? 1 : 0) : undefined;
    if (k && k !== 'angle' && v <= top) set(G[k], v);
    return undefined;
  });
  return used;
}
const systemFrom = (msgs) => { const d = initSystem(); let used = false; for (const raw of msgs) used = applySystem(d, raw) || used; return used ? d : null; };
const demoMsgs = (ctx, n) => [dt1(ctx, [3, 0], [n]), dt1(ctx, [3, 1], [1]), dt1(ctx, [3, 1], [2])];

// ------------------------------------------------------------------ demo mode, names of messages, files
/** The unit as its program acts: it takes the messages and answers nothing. */
export function simulate(o = {}) {
  const st = { id: o.deviceId ?? 0, space: initial(), system: initSystem(), held: {}, hold: false, demo: 'off' };
  return { state: st, handle(raw) {
    const m = parse(raw);
    if (!m || (m.dev !== st.id && m.dev !== 0x7f && !(m.dev >= 0x40 && (m.dev === 0x7e ? st.system.slice(G.groups).some(Boolean) : st.system[G.groups + m.dev - 0x40])))) return [];
    applySystem(st.system, raw); if (st.system[G.receive]) return [];
    apply(st.space, raw, st.held);
    each(m, (a, b, v) => { if (a === 3 && b === 0x0b) st.hold = v === 1; if (a === 3 && b === 1) st.demo = ['off', 'ready', 'plays'][v] ?? st.demo; if (a === 3 && b === 0x0f && !v) { st.system.fill(0, G.groups); st.system[G.partA] = st.system[G.partB] = 0; } });
    return [];
  } };
}
const WHAT = { 0: 'mode', 1: 'source numbers', 2: 'group IDs', 3: 'control', 4: 'reverb and output', 5: 'floor', 7: 'source level and clipping', 8: 'source position' };
function describe(raw) {
  const m = parse(raw); if (!m) return null;
  const [a, b] = m.addr, k = b < 8 ? 'A' : 'B', d = initial();
  if (a === 8 && m.data.length === 7 && apply(d, raw)) { const s = source(d, k); return `${UNIT} source ${k}: ${side(s.az)}, ${s.el}° up, ${metres(s.dist)}`; }
  if (a === 3 && b === 0x0b) return `${UNIT} ${m.data[0] ? 'hold the values' : 'use the held values'}`;
  if (a === 3 && b < 2) return `${UNIT} demo ${b ? ['off', 'ready', 'play'][m.data[0]] ?? '' : m.data[0]}`;
  return `${UNIT} ${WHAT[a] || 'setting'}${a === 7 ? ` ${k}` : ''}`;
}
function libraryItems(msgs) {
  const own = msgs.filter(parse), d = fromMessages(own), s = systemFrom(own), items = [];
  if (d) items.push({ key: 'space', label: 'Setting', name: nameOf(d), object: 'space', data: d, msgs: spaceMsgs(d, {}).map((x) => Uint8Array.from(x)) });
  if (s) items.push({ key: 'system', label: 'Settings', name: '', object: 'system', data: s, msgs: systemMsgs(s, {}).map((x) => Uint8Array.from(x)) });
  return items;
}

const START = (name, f) => ({ name, make: () => { const d = initial(); f(d); return settle(d); } });
const STARTS = [
  START('Power on', () => {}),
  START('Speakers in a small room', (d) => { d[O.size] = 4; d[O.time] = 14; d[O.level] = 70; }),
  START('Behind the listener', (d) => { place(d, 'A', { az: -150, el: 0, dist: 200 }); place(d, 'B', { az: 150, el: 0, dist: 200 }); }),
  START('Above the listener', (d) => { place(d, 'A', { az: -30, el: 70, dist: 300 }); place(d, 'B', { az: 30, el: 70, dist: 300 }); }),
  START('Large hall', (d) => { d[O.size] = 10; d[O.time] = 31; for (const k of ['A', 'B']) { const s = source(d, k); place(d, k, { ...s, dist: 1500 }); put16(d, O[k] + S.clip, 600); } }),
  START('Flying, with Doppler effect', (d) => { d[O.func] = FLYING; d[O.delay] = 0; d[O.move] = 20; place(d, 'A', { az: -90, el: 10, dist: 800 }); d[O.level] = 60; }),
];
const space = {
  key: 'space', page: 'Sound space', icon: '◆', label: 'Setting', size: SIZE, cols: 4,
  init: initial, params,
  layout: ['Mode', 'Source A', 'Source B', 'Reverb', 'Floor'].map((group) => ({ group })),
  groupInfo: { Mode: { wide: true, draw: ({ data, set, prev }) => positionMap({
    prev, sources: ['A', 'B'].filter((k) => has(data, k)).map((k) => ({ key: k, ...source(data, k), off: !!data[O[k] + S.mute] })),
    put: (k, to) => { for (const [n, v] of Object.entries(to)) if (source(data, k)[n] !== v) set(n + k, v); },
  }) } },
  note: 'The RSS-10 has no memories and cannot send its settings. This page shows what the editor sent last. Drag A or B on the map to move a source.',
  name: nameOf, category: () => 'none', patchKinds: ['effect'],
  sendAll: { label: 'Send', title: 'Send every value of this page. The unit changes once, at the end.', memory: false, build: spaceMsgs },
  actions: [{ label: 'Start from…', title: 'Open one of the settings of the editor.', run: async (api) => {
    const pick = await api.form('Start from', [{ key: 'n', label: 'Setting', type: 'select', value: '0', options: STARTS.map((s, i) => ({ value: String(i), label: s.name })) }], 'Open');
    if (pick) api.setData(STARTS[Number(pick.n)].make());
  } }],
  toSyx: spaceMsgs, fromSyx: fromMessages, toCommon, fromCommon,
};
const system = {
  key: 'system', page: 'Settings', icon: '⚙', label: 'Settings', size: G.groups + GROUPS, cols: 4, mainlib: false,
  init: initSystem, params: systemParams,
  layout: ['Output', 'Panel', 'MIDI', 'Demo', 'Several units', 'Group IDs'].map((group) => ({ group, wide: group === 'Group IDs' })),
  note: 'The unit cannot send these settings. The page starts with the values of a new unit. After power on, the unit uses the values that its panel stored.',
  sendAll: { label: 'Send', title: 'Send every value of this page.', memory: false, build: systemMsgs },
  actions: [
    { label: 'Play demo', title: 'Start the demo of this page. The unit plays its own movements, also on its MIDI OUT.', sends: false, run: (api) => { api.send(demoMsgs(api.ctx, Math.min(90, api.data[G.demo]))); } },
    { label: 'Stop demo', title: 'Leave the demo mode. The unit goes back to its settings.', sends: false, run: (api) => { api.send(dt1(api.ctx, [3, 1], [0])); } },
  ],
  toSyx: systemMsgs, fromSyx: systemFrom,
};

const link = ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: ['sysex', 'cc', 'notes'], note: 'The editor sends to MIDI IN. The unit sends only the notes of its demos.' });
const def = {
  coverage: 'Edits the function modes, the place of both sources on a map, reverb, floor, output and the unit settings, more than the manual names. The RSS-10 sends no settings: the editor cannot read it. Checked with its own program in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0 }, identity: false, keyboard: false, // notes only start its demos
  unitSetup: [
    { name: 'Device ID', value: '1 for SysEx device ID 0 of the editor', where: 'Press DEVICE ID. The display shows the number.', need: 'all messages.', more: 'The number on the unit is one higher than the number in the editor. The unit keeps it after power off.', required: true },
    { name: 'Demo mode', value: 'Off', where: 'Press FUNCTION to leave the demo mode.', need: 'your settings. A demo replaces them while it plays.' },
  ],
  link, linkNeeds: { reply: 'messages that the RSS-10 cannot send' },
  isOwn: (raw) => !!parse(raw), recognise: (raw) => !!parse(raw),
  describe, libraryItems, simulate, objects: [space, system],
  midiNotes: [
    'SysEx F0 41 <device ID> 6C 12 <address, 2 bytes> <data> <sum> F7. The unit does not check the sum. Device ID 7F reaches every unit. 40-7D are group IDs, 7E is any group.',
    'Position at 08 00 (A) and 08 08 (B): X front, Y left, Z up, each with 14 bits, low 7 bits first. Then bits 0-1: 1, 2, 4 or 8 cm; 20h: mute; 40h: direct sound off.',
    'With the MCR-8 mode on, the unit takes control changes on the channel of its device ID: 48-63 the faders and knobs of the MCR-8 template.',
  ],
};
export default def;
export const _test = { O, S, G, space, system, STARTS, link, describe, libraryItems, demoMsgs, systemMsgs };
