// Roland C-280 classic organ, from its MIDI Implementation (version 1.00, 1999) and Owner's Manual; not checked on a unit: docs/devices/roland-c280.md.
// It sends what its panel changes and takes the same messages; no message asks it for its settings. Everything goes over the basic channel n:
//   F0 41 0n 1A 12 aa bb data sum F7   00 02 reverb   00 05 temperament and root note   01 05 baroque pitch   01 23 (2 bytes) the eight drawknobs
//   Cn pp                              tone: 0 organ, 1 chime, 2 celesta, 3 choir; 16, 32, 48 the same three with the organ
//   Bn 07 / 0B                         volume, expression;   Bn 65 00 64 01 06 mm 26 ll: tuning, +-50 cents of its knob
import { dt1, parseDt1 } from '../../core/midi/roland.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';

const MODEL = [0x1a], ID = 'roland-c280', SIZE = 11, A = { tone: 0, reverb: 1, temper: 2, baroque: 3, stops: 4, volume: 6, expression: 7, tune: 8, type: 10 };
const ch = (ctx) => (ctx?.channel ?? 0) & 15, set = (addr, data, ctx) => dt1(MODEL, ch(ctx), addr, Array.from(data));
const TONES = [[0, 'Organ'], [1, 'Chime'], [2, 'Celesta'], [3, 'Choir'], [16, 'Chime + Organ'], [32, 'Celesta + Organ'], [48, 'Choir + Organ']], ORGANS = [0, 16, 32, 48];
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], TEMPER = ['Equal', 'Just major', 'Just minor', 'Meantone', 'Werckmeister', 'Kirnberger', 'Pythagorean', 'Vallotti'];
/** The drawknobs: [byte, bit, name with Organ Type 1, with Type 2, pitch in semitones, waves]. */
const STOPS = [
  [0, 8, "Principal 8'", "Diapason 8'", 0, 'saw'], [1, 8, "Nason Flute 8'", "Gedackt 8'", 0, 'sine'], [0, 4, "Octave 4'", "Principal 4'", 12, 'saw'], [1, 4, "Spitzflöte 4'", "Rohrflöte 4'", 12, 'sine'],
  [0, 2, "Super Octave 2'", "Fifteenth 2'", 24, 'saw'], [1, 2, "Nazard 2 2/3'", "Tierce 1 3/5'", 19, 'sine'], [0, 1, "Quintflöte 1 1/3'", 'Mixture IV', 31, 'sine'], [1, 1, "Subbass 16'", "Principal 16'", -12, 'sine'],
];
const cents = (v) => ((v - 8192) * 100) / 8192, tuneText = (v) => `${(440 * 2 ** (cents(v) / 1200)).toFixed(1)} Hz`;
const tuning = (d, ctx) => { const b = 0xb0 | ch(ctx); return [[b, 0x65, 0], [b, 0x64, 1], [b, 6, d[A.tune]], [b, 0x26, d[A.tune + 1]], [b, 0x64, 0x7f], [b, 0x65, 0x7f]]; };
const stops = (d, ctx) => set([1, 0x23], d.slice(A.stops, A.stops + 2), ctx), OFFON = [[0, 'Off'], [1, 'On']];

const PARAMS = [
  { key: 'tone', label: 'Tone', group: 'Tone', offset: A.tone, options: TONES, control: 'list', help: 'The drawknobs make the organ tone.', send: (v, ctx) => [0xc0 | ch(ctx), v] },
  { key: 'type', label: 'Organ Type', group: 'Tone', offset: A.type, options: [[0, 'Type 1'], [1, 'Type 2']], relayout: true, help: 'Set it as the [Organ Type] switch on the bottom of the unit. It only changes the names of the drawknobs here: the switch has no MIDI message.', send: () => [] },
  ...STOPS.map(([byte, bit, one, two], i) => ({
    key: `stop${i + 1}`, label: one, group: 'Drawknobs', offset: A.stops + byte, shift: Math.log2(bit), bits: 1, options: OFFON, control: 'switch',
    dynamic: (d) => ({ label: d[A.type] ? two : one }), send: (_v, ctx, d) => stops(d, ctx), ...(bit === 1 && byte === 1 ? { help: 'Bass Coupler: it sounds under the lowest key you play, up to C4 when the unit is switched on.' } : {}),
  })),
  { key: 'reverb', label: 'Reverb', group: 'Sound', offset: A.reverb, min: 0, max: 127, send: (v, ctx) => set([0, 2], [v], ctx) },
  { key: 'volume', label: 'Volume', group: 'Sound', offset: A.volume, min: 0, max: 127, help: 'MIDI volume. The [Volume] knob of the unit comes after it.', send: (v, ctx) => [0xb0 | ch(ctx), 7, v] },
  { key: 'expression', label: 'Expression', group: 'Sound', offset: A.expression, min: 0, max: 127, send: (v, ctx) => [0xb0 | ch(ctx), 11, v] },
  { key: 'temperament', label: 'Temperament', group: 'Tuning', offset: A.temper, shift: 4, bits: 3, options: TEMPER.map((x, i) => [i, x]), control: 'list', send: (_v, ctx, d) => set([0, 5], [d[A.temper]], ctx) },
  { key: 'root', label: 'Root note', group: 'Tuning', offset: A.temper, shift: 0, bits: 4, options: NOTES.map((x, i) => [i, x]), control: 'list', help: 'The key that the temperament is made for. Equal is the same in every key.', send: (_v, ctx, d) => set([0, 5], [d[A.temper]], ctx) },
  { key: 'baroque', label: 'Baroque pitch', group: 'Tuning', offset: A.baroque, options: OFFON, control: 'switch', help: 'A semitone lower: A4 = 415 Hz.', send: (v, ctx) => set([1, 5], [v ? 0x7f : 0], ctx) },
  { key: 'tune', label: 'Tuning', group: 'Tuning', offset: A.tune, size: 2, min: 0x20 << 7, max: (0x5f << 7) | 127, get: (d) => (d[A.tune] << 7) | d[A.tune + 1], set: (d, v) => { d[A.tune] = v >> 7; d[A.tune + 1] = v & 127; return d; }, format: tuneText, help: 'The pitch of A4 without Baroque pitch: 50 cents up or down.', send: (_v, ctx, d) => tuning(d, ctx) },
];
const init = () => Uint8Array.from([0, 64, 0, 0, 8, 0, 127, 127, 0x40, 0, 0]);
const messages = (d, ctx) => [[0xc0 | ch(ctx), d[A.tone]], stops(d, ctx), set([0, 2], [d[A.reverb]], ctx), set([0, 5], [d[A.temper]], ctx), set([1, 5], [d[A.baroque] ? 0x7f : 0], ctx), [0xb0 | ch(ctx), 7, d[A.volume]], [0xb0 | ch(ctx), 11, d[A.expression]], ...tuning(d, ctx)];

// ------------------------------------------------------------------ what comes in: from the panel, from a file
const own = (raw) => { const x = raw?.[0] === 0xf0 && raw.length > 9 ? parseDt1(raw, MODEL, 2) : null; return x?.ok ? x : null; };
const rpn = new WeakMap(), noRpn = {}; // the RPN number that data entry goes to, by connection
function put(d0, raw, ctx, any = false) {
  const d = Uint8Array.from(d0), x = own(raw);
  if (x) {
    const at = x.addr[0] * 256 + x.addr[1], v = x.data;
    if (at === 0x002) d[A.reverb] = v[0]; else if (at === 0x005) d[A.temper] = Math.min(v[0] >> 4, 7) * 16 + Math.min(v[0] & 15, 11); else if (at === 0x105) d[A.baroque] = v[0] ? 1 : 0;
    else if (at === 0x123 && v.length > 1) { d[A.stops] = v[0] & 15; d[A.stops + 1] = v[1] & 15; } else return null;
    return d;
  }
  const kind = raw?.[0] & 0xf0; if (!any && (raw?.[0] & 15) !== ch(ctx)) return null;
  if (kind === 0xc0) { if (!TONES.some(([t]) => t === raw[1])) return null; d[A.tone] = raw[1]; return d; }
  if (kind !== 0xb0) return null;
  const key = ctx ?? noRpn, now = rpn.get(key) ?? [127, 127], [, cc, v] = raw;
  if (cc === 0x65 || cc === 0x64) { now[cc === 0x65 ? 0 : 1] = v; rpn.set(key, now); return null; }
  if (cc === 7) d[A.volume] = v; else if (cc === 11) d[A.expression] = v; else if ((cc === 6 || cc === 0x26) && now[0] === 0 && now[1] === 1) { if (cc === 6) { d[A.tune] = Math.max(0x20, Math.min(0x5f, v)); d[A.tune + 1] = 0; } else d[A.tune + 1] = v; } else return null;
  return d;
}
/** Channel messages of a file are split up first: a file holds them one after the other. */
const split = (msgs) => msgs.flatMap((m) => { if (m[0] === 0xf0) return [m]; const out = []; for (let i = 0; i < m.length;) { const n = (m[i] & 0xf0) === 0xc0 ? 2 : 3; out.push(m.slice(i, i + n)); i += n; } return out; });
const fromSyx = (msgs) => { let d = init(), hit = false; const ctx = {}; for (const m of split(msgs)) { const x = put(d, m, ctx, true); if (x) { d = x; hit ||= !!own(m); } } return hit ? d : null; };

// ------------------------------------------------------------------ the library: a stop is one tone
const on = (d, [byte, bit]) => !!(d[A.stops + byte] & bit), title = (d) => { const s = ORGANS.includes(d[A.tone]) ? STOPS.filter((x) => on(d, x)).map((x) => x[d[A.type] ? 3 : 2]) : [], t = TONES.find(([v]) => v === d[A.tone])?.[1] ?? 'Organ'; return d[A.tone] && !s.length ? t : `${d[A.tone] ? `${t}: ` : ''}${s.join(', ') || 'No stops'}`.slice(0, 60); };
function toCommon(d) {
  const osc = ORGANS.includes(d[A.tone]) ? STOPS.filter((x) => on(d, x)).slice(0, 8).map((x) => ({ on: true, wave: x[5], coarse: x[4], fine: 0, level: 1 })) : [], extra = { 1: 'Chime', 2: 'Celesta', 3: 'Choir' }[d[A.tone] > 3 ? d[A.tone] >> 4 : d[A.tone]];
  if (extra) osc.push({ on: true, wave: `rom:${extra}`, coarse: 0, fine: 0, level: 1 });
  return { model: COMMON_MODEL, kind: 'patch', name: title(d), voice: { mode: 'poly', octave: 0 }, osc, amp: { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } }, effects: d[A.reverb] ? { reverb: { type: 'hall', level: d[A.reverb] / 127 } } : {}, extra: { family: ID, model: 'C-280', match: hashBytes(d), data: Array.from(d) } };
}
function fromCommon(c, now) {
  const r = emptyReport(), x = c?.extra; if (x?.family === ID && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('All settings (exact)'); return { data: Uint8Array.from(x.data, (v) => v & 127), report: tidy(r) }; }
  const d = Uint8Array.from(now?.length === SIZE ? now : init()); d[A.stops] = d[A.stops + 1] = 0; let organ = false, ensemble = 0;
  for (const o of (c?.osc ?? []).filter((y) => y && y.on !== false && (y.level ?? 1) > 0)) {
    const w = String(o.wave ?? ''), k = ['chime|bell', 'celest|glock', 'choir|voice|vox|aah|ooh'].findIndex((p) => new RegExp(p, 'i').test(w)) + 1; if (k) { ensemble ||= k; continue; }
    const semi = Number.isFinite(o.coarse) ? o.coarse : 0, bright = /saw|square|pulse/.test(w), best = STOPS.map((s) => [Math.abs(s[4] - semi) + ((s[5] === 'saw') === bright ? 0 : 0.5), s]).sort((a, b) => a[0] - b[0])[0]; d[A.stops + best[1][0]] |= best[1][1]; organ = true;
  }
  if (!organ && !ensemble) { d[A.stops] = 8; r.dropped.push('No tone that the drawknobs can make: Principal 8\' alone'); } else r.approximated.push('Oscillators → drawknobs');
  d[A.tone] = ensemble ? (organ ? ensemble * 16 : ensemble) : 0;
  for (const [k, e] of Object.entries(c?.effects ?? {})) if (/reverb/.test(k)) { d[A.reverb] = Math.round(127 * Math.max(0, Math.min(1, e?.level ?? 0))); r.mapped.push('Reverb'); } else r.dropped.push(`Effect ${k}`);
  if (c?.filter) r.dropped.push('Filter'); return { data: d, report: tidy(r) };
}

function simulate() {
  const st = { data: init() }, ctx = { channel: 0 };
  return { state: st, handle(b) { if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, 0, 6, 2, 0x41, 0x1a, 0, 0, 3, 0, 1, 0, 0, 0xf7])]; if (b[0] === 0xf0 && b[2]) return null; const d = put(st.data, b, ctx); if (d) { d[A.type] = st.data[A.type]; st.data = d; } return null; } };
}

const organ = {
  key: 'organ', page: 'Organ', icon: '▥', label: 'Registration', size: SIZE, params: PARAMS, init, cols: 4, generator: false, name: title,
  receive: (raw, d, ctx) => put(d, raw, ctx), sendAll: { label: 'Send to C-280', title: 'Tone, drawknobs, sound and tuning', memory: false, build: messages }, toSyx: (d, ctx) => messages(d, ctx).flat(), fromSyx, toCommon, fromCommon,
  note: 'The page follows the panel of the unit, but it cannot ask for the settings: click Send to C-280 to start with the values shown here. To keep a registration on the unit, hold [Function] and press [R1] or [R2].',
};
export default {
  deviceIds: [ID], simulate, objects: [organ], sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0 }, deviceId: false, identity: { family: [0x1a, 0], model: [0, 3] }, minGap: 40,
  coverage: 'Edits the eight drawknobs, ensemble tones, reverb, temperament, root note, baroque pitch, tuning, volume and expression, live and both ways. Not covered: brilliance, transpose, octave shift, bass coupler range and the registrations R1 and R2, for which it has no messages. Built from its manuals, not checked on a unit.',
  unitSetup: [{ name: 'MIDI channel', value: 'The channel on this page', where: 'Hold [Function] and [Temperament], press a key: C2 is 1, C#2 is 2, D#3 is 16', need: 'everything this editor sends.', required: true, more: 'The unit goes back to channel 1 when it is switched on. Its device ID is always the same as the channel.' }],
  recognise: (raw) => !!own(raw), isOwn: (raw) => !!own(raw), describe: (raw) => { const x = own(raw); return x ? `C-280 ${{ 2: 'reverb', 5: 'temperament', 261: 'baroque pitch', 291: 'drawknobs' }[x.addr[0] * 256 + x.addr[1]] ?? 'setting'}` : null; },
  libraryItems: (msgs) => { const data = fromSyx(msgs); return data ? [{ key: 'organ', label: 'Registration', name: title(data), object: 'organ', data, msgs }] : []; },
  fullDump: [], requests: [],
  midiNotes: ['Everything goes over the basic channel.', 'Program changes 1 to 4 select a tone, 17, 33 and 49 a tone with the organ.'],
};
export const _test = { A, STOPS, messages, put, fromSyx, init, title, toCommon, fromCommon };
