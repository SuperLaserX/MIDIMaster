// Kawai K3 (1986) and K3m (rack): one program, one SysEx protocol. Everything here is read from the K3m's program ROM (6P-16)
// and checked by running it in an emulator (tools/kawai/k3_machine.mjs, check_k3.mjs). See docs/devices/kawai-k3.md.
//
// SysEx: F0 40 <channel> <function> 00 01 ... F7; the channel must be the unit's RCV CH, also with OMNI on.
//   00 n       request one: 0-49 internal tones, 50-99 cartridge tones, 100 / 101 the internal / cartridge user wave
//   01 n       request all 50 tones: 0 internal, 1 cartridge
//   10 n h l   one parameter of the tone being played (n: its number on the panel, 1-39; h l: the value's half bytes)
//   20 n data  one of them, to the memory; n = 102: a user wave to play, not stored (128 harmonics, no answer)
//   21 n data  the 50 tones (the answer to 01)
//   40 done, 41 error, 42 protected, 43 no cartridge: the answers to 20       60 / 61 machine ID request / answer
// Bytes travel as two half bytes, high first; a tone (34 bytes) or wave (64) is followed by the plain sum of its bytes.
//
// Found running the program:
//   - nothing reads the tone being played, and no dump goes there: a tone is auditioned with parameter messages
//   - PORTAMENTO goes as controller 65; MONO and the INCREMENT dial's parameter have no message: heard after Store
//   - a user wave is worked out by the next program change, which takes 0.7 s (102 with 128 harmonics: 1.5 s); messages
//     that come meanwhile overwrite each other (gapAfter)
//   - the wave's list of harmonics ends at the first level of 0; with a pair out of range, or a harmonic twice, the unit
//     plays a sawtooth of its own instead, so waves are only sent cleaned (waveDump)
//   - a request for a cartridge that is not there is answered with FF bytes, or with 43 (by the level of its detect line)

import { toast } from '../../core/ui/dom.js';
import { harmonics, fromHarmonics } from '../../core/wavetable/fft.js';
import { k3Translator } from './kawai-k3-translate.js';

export const TONE = 34, WAVE = 64, TONES = 50, PAIRS = 32, HARMONICS = 128;
const USER = 100, LISTEN = 102, LISTEN_BYTES = 256;
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;

// ------------------------------------------------------------------ messages
const head = (ctx, fn) => [0xf0, 0x40, dev(ctx), fn, 0x00, 0x01];
export const checksum = (d) => Array.from(d).reduce((a, b) => a + b, 0) & 0xff;
const halves = (d) => [...d, checksum(d)].flatMap((b) => [b >> 4, b & 15]);
export const request = (n, ctx) => [...head(ctx, 0x00), n, 0xf7];
export const requestAll = (card, ctx) => [...head(ctx, 0x01), card ? 1 : 0, 0xf7];
export const dump = (n, d, ctx) => [...head(ctx, 0x20), n, ...halves(d), 0xf7];
export const param = (n, v, ctx) => [...head(ctx, 0x10), n, v >> 4 & 15, v & 15, 0xf7];
export const machineId = (ctx) => [0xf0, 0x40, dev(ctx), 0x60, 0xf7];
export const select = (program, ctx) => [0xc0 | dev(ctx), program];
const portamento = (on, ctx) => [0xb0 | dev(ctx), 65, on ? 127 : 0];
export const waveDump = (card, d, ctx) => dump(USER + (card ? 1 : 0), waveOf(pairsOf(d)), ctx);
/** The wave to play: the 32 pairs in the 128 the message has room for. */
const listen = (d, ctx) => { const all = new Uint8Array(LISTEN_BYTES); all.set(waveOf(pairsOf(d))); return dump(LISTEN, all, ctx); };

const isK3 = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x40 && raw[raw.length - 1] === 0xf7 && ((raw[4] === 0x00 && raw[5] === 0x01) || (raw.length === 5 && raw[3] === 0x60));
export const statusOf = (raw) => (isK3(raw) && raw.length === 7 && raw[3] >= 0x40 && raw[3] <= 0x43 ? raw[3] : null);
const STATUS_TEXT = {
  0x41: 'refused the data.',
  0x42: 'did not store it: set the PROTECT switch on its back to OFF.',
  0x43: 'has no cartridge it can write to.',
};
const paramOf = (raw) => (isK3(raw) && raw[3] === 0x10 && raw.length === 10 ? { n: raw[6], v: raw[7] << 4 | raw[8] } : null);

/** What a dump holds: [{object, card, slot, data}] (a tone's slot 0-49, a wave's 0), or null when it is no (whole) K3 dump. */
export function decode(raw) {
  if (!isK3(raw) || (raw[3] !== 0x20 && raw[3] !== 0x21)) return null;
  const n = raw[6], all = raw[3] === 0x21;
  if (n > (all ? 1 : LISTEN)) return null;
  const object = !all && n >= USER ? 'wave' : 'tone';
  const size = object === 'tone' ? TONE : n === LISTEN ? LISTEN_BYTES : WAVE, count = all ? TONES : 1;
  if (raw.length !== 8 + count * (size + 1) * 2) return null;
  const out = [];
  for (let i = 0; i < count; i++) {
    const d = new Uint8Array(size + 1);
    for (let k = 0; k <= size; k++) { const h = raw[7 + (i * (size + 1) + k) * 2], l = raw[8 + (i * (size + 1) + k) * 2]; if ((h | l) > 15) return null; d[k] = h << 4 | l; }
    if (checksum(d.subarray(0, size)) !== d[size]) return null;
    out.push(object === 'tone'
      ? { object, card: all ? n : n >= TONES ? 1 : 0, slot: all ? i : n % TONES, data: d.slice(0, size) }
      : { object, card: n === USER + 1 ? 1 : 0, slot: 0, listen: n === LISTEN, data: d.slice(0, WAVE) });
  }
  return out;
}

// ------------------------------------------------------------------ the tone
/** The wave list as the K3 numbers it (its display shows the number only). */
export const WAVES = ['Off', 'Grand piano I', 'Bell', 'Strings', 'E.bass', 'Oboe', 'E.piano I', 'Organ', 'Brass I', 'Digital bell', 'Slap bass', 'Plucked string', 'Classic guitar',
  'Hammered tine', 'Metallic wave', 'Vox humana', 'Sharp wave', 'Digital harmonics', 'Pipe organ', 'Wood bass', 'Resonant strings', 'E.piano II', 'Jazz organ', 'Glocken',
  'Oriental bell', 'Harpsichord', 'Trumpet', 'Sax', 'Grand piano II', 'Square', 'Sawtooth', 'Sine', 'User wave', 'White noise'];
const WAVE_OPTIONS = WAVES.map((n, i) => [i, `${i} ${n}`]);
const list = (texts, first = 0) => texts.map((t, i) => [i, `${i + first} ${t}`]);
/** Signed values are kept, and sent, as a size and a sign (bit 7). */
const signed = (offset, top) => {
  const mask = top > 15 ? 0x1f : 0x0f;
  return { min: -top, max: top, get: (d) => { const v = d[offset] & mask; return v && d[offset] & 0x80 ? -v : v; }, set: (d, v) => { d[offset] = (d[offset] & ~(0x80 | mask)) | (v < 0 ? 0x80 | -v : v); } };
};
const to31 = { min: 0, max: 31, bits: 5 };
const to99 = { min: 0, max: 99, bits: 7 };
const to15 = { min: 0, max: 15, bits: 4 };
const STORED = 'MIDI cannot change it in the tone being played: heard after Store';

export const PARAMS = (() => {
  const P = (num, label, offset, group, extra) => ({ key: `p${num}`, num, label, offset, group, ...extra });
  const rows = [
    P(1, 'OSC 1 WAVE', 0, 'OSC', { bits: 6, options: WAVE_OPTIONS, help: 'The K3 shows the number. 32 is the user wave of the tone\'s own side, internal or cartridge' }),
    P(7, 'OSC 2 WAVE', 2, 'OSC', { bits: 6, options: WAVE_OPTIONS, help: 'The K3 shows the number. 32 is the user wave of the tone\'s own side, internal or cartridge' }),
    P(4, 'BALANCE', 5, 'OSC', { ...signed(5, 15), help: '-15: oscillator 1 only, 15: oscillator 2 only' }),
    P(2, 'RANGE', 0, 'OSC', { shift: 6, bits: 2, options: [[0, '16'], [1, '8'], [2, '4']], help: 'Feet: 16 low, 4 high; both oscillators' }),
    P(8, 'OSC 2 COARSE', 3, 'OSC', { ...signed(3, 24), help: 'Oscillator 2 above or below oscillator 1, in semitones' }),
    P(9, 'OSC 2 FINE', 4, 'OSC', { ...signed(4, 10), help: '10 is about 30 cents' }),
    P(5, 'PITCH BEND', 7, 'OSC', { min: 0, max: 12, bits: 4, help: 'The wheel\'s range in semitones' }),
    P(6, 'AUTO BEND', 6, 'OSC', { ...signed(6, 31), help: 'Each note glides to its pitch, from below (-) or above (+). DELAY (LFO) sets the time' }),
    P(3, 'PORTA SPEED', 1, 'OSC', { ...to99, help: 'With PORTAMENTO on. 0 fastest' }),
    { key: 'porta', label: 'PORTAMENTO', offset: 1, shift: 7, bits: 1, group: 'OSC', options: [[0, 'Off'], [1, 'On']], control: 'switch' },
    P(10, 'CUTOFF', 8, 'VCF', to99),
    P(11, 'RESO.', 9, 'VCF', { ...to31, help: 'At 31 the filter sounds by itself' }),
    P(12, 'LOW CUT', 18, 'VCF', { ...to31, help: 'Takes away the lows' }),
    P(13, 'ENV', 10, 'VCF', { ...to31, help: 'How far the envelope opens the filter' }),
    P(14, 'ATTACK', 11, 'VCF', to31), P(15, 'DECAY', 12, 'VCF', to31), P(17, 'SUSTAIN', 13, 'VCF', to31), P(18, 'RELEASE', 14, 'VCF', to31),
    P(19, 'LEVEL', 15, 'VCA', to31),
    P(20, 'ATTACK', 16, 'VCA', to31), P(21, 'DECAY', 17, 'VCA', to31), P(23, 'SUSTAIN', 19, 'VCA', to31), P(24, 'RELEASE', 20, 'VCA', to31),
    P(25, 'SHAPE', 21, 'LFO', { bits: 3, options: list(['Triangle', 'Sawtooth', 'Reverse sawtooth', 'Square', 'Inverted square', 'Random', 'Chromatic random'], 1) }),
    P(26, 'SPEED', 22, 'LFO', to99),
    P(27, 'DELAY', 23, 'LFO', { ...to31, help: 'Time before the LFO sets in; also the time of AUTO BEND' }),
    P(28, 'OSC', 24, 'LFO', { ...to31, help: 'Vibrato' }), P(29, 'VCF', 25, 'LFO', to31), P(30, 'VCA', 26, 'LFO', { ...to31, help: 'Tremolo' }),
    P(31, 'VELO VCF', 27, 'TOUCH SENS', { ...to15, help: 'Velocity to the cutoff' }),
    P(32, 'VELO VCA', 27, 'TOUCH SENS', { ...to15, shift: 4, help: 'Velocity to the level' }),
    P(33, 'PRES OSC BAL', 28, 'TOUCH SENS', { ...to15, help: 'Key pressure to the oscillator balance' }),
    P(34, 'PRES VCF', 28, 'TOUCH SENS', { ...to15, shift: 4, help: 'Key pressure to the cutoff' }),
    P(35, 'PRES VCA', 29, 'TOUCH SENS', { ...to15, help: 'Key pressure to the level' }),
    P(36, 'PRES LFO-OSC', 29, 'TOUCH SENS', { ...to15, shift: 4, help: 'Key pressure to the vibrato' }),
    P(37, 'VCF', 30, 'KCV', { ...signed(30, 15), help: 'How the cutoff follows the keys' }),
    P(38, 'VCA', 31, 'KCV', { ...signed(31, 15), help: 'How the level follows the keys' }),
    P(39, 'CHORUS', 32, 'Performance', { bits: 3, options: list(['Off', 'Chorus I', 'Chorus II', 'Chorus III', 'Tremolo', 'Chorus IV', 'Chorus V', 'Delay']) }),
    { key: 'mono', label: 'MONO', offset: 7, shift: 7, bits: 1, group: 'Performance', stored: true, options: [[0, 'Off'], [1, 'On']], control: 'switch', help: `All voices on one note. ${STORED}` },
  ];
  const named = rows.filter((p) => p.num).sort((a, b) => a.num - b.num).map((p) => [p.num, `${p.num} ${/^(OSC|Performance)$/.test(p.group) ? '' : `${p.group} `}${p.label}`]);
  rows.push({ key: 'dial', label: 'INCREMENT dial', offset: 33, group: 'Performance', stored: true, generator: false, options: [[0, 'None'], ...named], help: `The parameter the dial moves while you play. ${STORED}` });
  return rows;
})();
const LIVE = PARAMS.filter((p) => p.num).sort((a, b) => a.num - b.num);
const BY_NUM = new Map(LIVE.map((p) => [p.num, p]));
const readOf = (d, p) => (p.get ? p.get(d) : d[p.offset] >> (p.shift || 0) & ((1 << p.bits) - 1));
const wire = (v) => (v < 0 ? 0x80 | -v : v);
/** A whole tone as messages: everything but MONO and the dial's parameter. */
export const loadTone = (d, ctx) => [...LIVE.map((p) => param(p.num, wire(readOf(d, p)), ctx)), portamento(d[1] >> 7, ctx)];

/** A plain sawtooth: the K3 has no INIT tone of its own. */
export function initTone() {
  const d = new Uint8Array(TONE);
  d.set([0x40 | 30, 0, 30, 0, 3, 0, 0, 2, 70, 0, 0, 0, 10, 20, 8, 25, 0, 10, 0, 31, 6, 0, 50, 0, 0, 0, 0, 0x60, 0, 0, 4, 0, 0, 10]);
  return d;
}
/** The K3 keeps no names: a tone goes by its two waves. */
export const describeTone = (d) => { const [a, b] = [WAVES[d[0] & 63], WAVES[d[2] & 63]]; return !a || !b ? '' : a === b ? a : [a, b].filter((x) => x !== 'Off').join(' + ') || 'No wave'; };

// ------------------------------------------------------------------ the user wave: up to 32 of the first 128 harmonics
/** A wave's pairs: [[harmonic, level]], up to the first that is empty or not valid; a harmonic once. */
export function pairsOf(d) {
  const out = [];
  for (let i = 0; i < PAIRS; i++) { const h = d[i * 2], l = d[i * 2 + 1]; if (!h || h > HARMONICS || !l || l > 31) break; if (!out.some(([x]) => x === h)) out.push([h, l]); }
  return out;
}
export function waveOf(pairs) { const d = new Uint8Array(WAVE); pairs.slice(0, PAIRS).forEach(([h, l], i) => { d[i * 2] = h; d[i * 2 + 1] = l; }); return d; }
const levelOf = (d, h) => pairsOf(d).find(([x]) => x === h)?.[1] ?? 0;
export function setLevel(d, h, v) {
  const p = pairsOf(d), at = p.findIndex(([x]) => x === h);
  if (at >= 0) { if (v) p[at][1] = v; else p.splice(at, 1); } else if (v && p.length < PAIRS) p.push([h, v]);
  d.set(waveOf(p));
}
export const initWave = () => waveOf([[1, 31]]);
const START = {
  Sine: () => initWave(),
  Sawtooth: () => waveOf(Array.from({ length: 32 }, (_, i) => [i + 1, Math.round(31 / (i + 1))])),
  Square: () => waveOf(Array.from({ length: 32 }, (_, i) => [2 * i + 1, Math.round(31 / (2 * i + 1))]).filter(([, l]) => l)),
};
const RANGES = [1, 33, 65, 97].map((from) => ({ key: `h${from}`, label: `Harmonics ${from} - ${from + 31}`, from }));
const WAVE_PARAMS = RANGES.flatMap(({ key, label, from }) => Array.from({ length: 32 }, (_, i) => from + i).map((h) => ({
  key: `l${h}`, label: String(h), section: key, group: label, offset: 0, min: 0, max: 31, control: 'fader', harmonic: h,
  get: (d) => levelOf(d, h), set: (d, v) => setLevel(d, h, v),
  dynamic: (d) => (pairsOf(d).length >= PAIRS && !levelOf(d, h) ? { readOnly: true, help: 'All 32 harmonics are in use: set one to 0 first' } : {}),
})));

const SVG = 'http://www.w3.org/2000/svg';
/** All 128 harmonics as bars, drawn with the pointer; this tab's stand out. */
const drawBars = (from) => ({ data, prev, set }) => {
  const W = 1024, H = 150, step = W / HARMONICS, top = 6, floor = 124;
  const svg = prev || document.createElementNS(SVG, 'svg');
  const el = (tag, attrs, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; svg.append(e); return e; };
  if (!prev) {
    for (const [k, v] of Object.entries({ viewBox: `0 0 ${W} ${H}`, width: '100%', role: 'img', style: 'touch-action:none;cursor:crosshair;display:block' })) svg.setAttribute(k, v);
    let last = 0;
    const draw = (ev) => {
      const box = svg.getBoundingClientRect();
      const x = (ev.clientX - box.left) / box.width * W, y = (ev.clientY - box.top) / box.height * H;
      const h = Math.max(1, Math.min(HARMONICS, Math.floor(x / step) + 1));
      const v = Math.max(0, Math.min(31, Math.round((floor - y) / (floor - top) * 31)));
      const a = last || h, dir = Math.sign(h - a) || 1; // a quick stroke skips no harmonic
      for (let k = last && h !== a ? a + dir : h; ; k += dir) { svg.setBar(`l${k}`, v); if (k === h) break; }
      last = h;
    };
    svg.addEventListener('pointerdown', (ev) => { if (ev.button) return; ev.preventDefault(); last = 0; svg.setPointerCapture(ev.pointerId); draw(ev); });
    svg.addEventListener('pointermove', (ev) => { if (svg.hasPointerCapture(ev.pointerId)) draw(ev); });
  }
  svg.setBar = set;
  svg.replaceChildren();
  const pairs = pairsOf(data);
  svg.setAttribute('aria-label', `${pairs.length} of 32 harmonics in use`);
  el('rect', { x: (from - 1) * step, y: 0, width: 32 * step, height: floor + 2, fill: 'currentColor', opacity: 0.06 });
  el('line', { x1: 0, x2: W, y1: floor + 0.5, y2: floor + 0.5, stroke: 'currentColor', opacity: 0.4 });
  for (const [h, l] of pairs) el('rect', { x: (h - 1) * step + 1, y: floor - l / 31 * (floor - top), width: step - 2, height: l / 31 * (floor - top), fill: 'currentColor', opacity: h >= from && h < from + 32 ? 0.95 : 0.5 });
  for (const n of [1, 16, 32, 48, 64, 80, 96, 112, 128]) el('text', { x: (n - 0.5) * step, y: H - 10, 'font-size': 13, 'text-anchor': n === 1 ? 'start' : n === 128 ? 'end' : 'middle', fill: 'currentColor' }, String(n));
  return svg;
};

// ------------------------------------------------------------------ the wave <-> one drawn cycle (the Wavetables page)
/** The cycle the K3 makes of a wave: sines, all starting together, played from the middle backwards, at full level. */
export function waveToCycle(d) {
  const mag = new Float64Array(HARMONICS + 1);
  for (const [h, l] of pairsOf(d)) mag[h] = l / 31;
  const x = fromHarmonics(mag, null, 256);
  const peak = x.reduce((a, v) => Math.max(a, Math.abs(v)), 0) || 1;
  return Float32Array.from(x, (_, i) => -x[(i + 128) & 255] / peak);
}
/** The nearest wave to a cycle: its 32 strongest harmonics, the loudest at 31. The K3 has no phases. */
export function cycleToWave(x) {
  const { mag } = harmonics(x, HARMONICS + 1);
  const all = Array.from({ length: HARMONICS }, (_, i) => [i + 1, mag[i + 1]]);
  const top = Math.max(...all.map(([, m]) => m));
  if (!(top > 1e-6)) return initWave();
  return waveOf(all.map(([h, m]) => [h, Math.round(m / top * 31)]).filter(([, l]) => l).sort((a, b) => b[1] - a[1]).slice(0, PAIRS).sort((a, b) => a[0] - b[0]));
}

// ------------------------------------------------------------------ demo mode: a unit in memory, answering as its program does
export function simulator() {
  const demo = [[8, 30, 0, 2, 60, 1], [3, 3, 0, 4, 55, 2], [6, 13, 0, 0, 70, 0], [7, 18, 12, 0, 80, 4], [10, 4, -12, 0, 45, 0], [2, 9, 12, 3, 85, 7], [30, 30, 0, 5, 50, 1], [15, 3, 0, 3, 60, 5], [32, 31, -12, 0, 70, 0]];
  const tone = (i) => { const d = initTone(), x = demo[i]; if (x) { d[0] = 0x40 | x[0]; d[2] = x[1]; d[3] = wire(x[2]); d[4] = x[3]; d[8] = x[4]; d[32] = x[5]; } return d; };
  const st = { tones: Array.from({ length: TONES }, (_, i) => tone(i)), wave: START.Sawtooth(), channel: 0, protect: false, program: 0, edit: tone(0) };
  const reply = (fn, ...b) => [[0xf0, 0x40, st.channel, fn, 0x00, 0x01, ...b, 0xf7]];
  const none = (n) => Array(n * 2).fill(15); // no cartridge
  return {
    state: st,
    handle(raw) {
      const b = Array.from(raw);
      if ((b[0] & 15) === st.channel && (b[0] & 0xf0) === 0xc0) {
        if (b[1] >= TONES && b[1] < 2 * TONES) return []; // the cartridge's
        st.program = b[1] < TONES ? b[1] : 0;
        st.edit = Uint8Array.from(st.tones[st.program]);
        return [];
      }
      if ((b[0] & 15) === st.channel && (b[0] & 0xf0) === 0xb0) { if (b[1] === 65) st.edit[1] = (st.edit[1] & 127) | (b[2] > 63 ? 128 : 0); return []; }
      if (!isK3(b) || b[2] !== st.channel) return null;
      const [fn, n] = [b[3], b[6]];
      if (fn === 0x60) return reply(0x61);
      if (fn === 0x00) {
        if (n < TONES) return reply(0x20, n, ...halves(st.tones[n]));
        return n < USER ? reply(0x20, n, ...none(TONE + 1)) : n === USER ? reply(0x20, n, ...halves(st.wave)) : n === USER + 1 ? reply(0x20, n, ...none(WAVE + 1)) : [];
      }
      if (fn === 0x01) return n === 0 ? reply(0x21, 0, ...st.tones.flatMap(halves)) : n === 1 ? reply(0x21, 1, ...none(TONES * (TONE + 1))) : [];
      if (fn === 0x20 || fn === 0x21) {
        if (n === LISTEN) return [];
        if (fn === 0x20 ? (n >= TONES && n < USER) || n === USER + 1 : n === 1) return reply(0x43);
        if (st.protect) return reply(0x42);
        const got = decode(b);
        if (!got) return reply(0x41);
        for (const x of got) if (x.object === 'tone') st.tones[x.slot] = Uint8Array.from(x.data); else st.wave = Uint8Array.from(x.data);
        return reply(0x40);
      }
      if (fn === 0x10) applyParam(st.edit, paramOf(b));
      return [];
    },
  };
}
/** A parameter message on a tone, as the K3 takes it: a value out of its range changes nothing. */
function applyParam(d, m) {
  const p = m && BY_NUM.get(m.n);
  if (!p) return false;
  const v = p.min < 0 && m.v & 0x80 ? -(m.v & 0x7f) : m.v;
  const vs = p.options ? p.options.map(([x]) => x) : [p.min, p.max];
  if (v < Math.min(...vs) || v > Math.max(...vs)) return false;
  if (p.set) p.set(d, v); else { const mask = ((1 << p.bits) - 1) << (p.shift || 0); d[p.offset] = (d[p.offset] & ~mask) | v << (p.shift || 0); }
  return true;
}

// ------------------------------------------------------------------ the definition
const state = { program: 0, tone: null, wave: false }; // the program last chosen here, the tone sent on top of it, a wave still to be worked out
/** Time the unit needs after a message before the next one (measured in the emulator, check_k3.mjs). */
export function gapAfter(b) {
  if ((b[0] & 0xf0) === 0xc0) { const ms = state.wave ? 900 : 60; state.wave = false; return ms; }
  if (!isK3(b)) return 0;
  if (b[3] === 0x20 && b[6] >= USER) { state.wave = true; return 60; }
  return b[3] === 0x10 ? 10 : b[3] === 0x20 ? 60 : 0;
}

const play = (program, ctx) => { state.program = program; state.tone = null; return select(program, ctx); };
/** After a change of the user wave: the program change works it out, then the tone being edited goes on top again. */
const hearWave = (ctx) => [select(state.program, ctx), ...(state.tone ? loadTone(state.tone, ctx) : [])];
const NO_CARD = 'No cartridge, or an empty one.';
/** Ask for a dump. For a cartridge that is not there the K3 sends FF bytes, or says so. */
const ask = (api, n, all = false) => api.request(all ? requestAll(n, api.ctx) : request(n, api.ctx), (raw) => statusOf(raw) === 0x43 || (isK3(raw) && raw[3] === (all ? 0x21 : 0x20) && raw[6] === n), (raw) => {
  const d = decode(raw);
  if (!d) throw new Error((all ? n === 1 : n >= TONES && n !== USER) ? NO_CARD : 'The K3 sent damaged data: read it again.');
  return d;
});
const receive = (object) => (raw, data) => {
  const s = statusOf(raw);
  if (s && s !== 0x40 && object === 'tone') toast(`The K3 ${STATUS_TEXT[s]}`, 'warn', 7000); // the answer to a Store that went wrong
  if (object !== 'tone') return null;
  // the panel's changes, while the unit sends them (EXCLUSIVE I at 2 or 3)
  const d = Uint8Array.from(data);
  if (applyParam(d, paramOf(raw))) { state.tone = d; return d; }
  const got = raw[3] === 0x20 ? decode(raw)?.[0] : null;
  if (got?.object === 'tone') { state.program = got.card * TONES + got.slot; state.tone = null; return got.data; }
  return null;
};

const toneSlot = (card, i) => String(i + 1);
const itemLabel = (x) => (x.object === 'tone' ? `Tone ${x.card ? 'cartridge ' : ''}${x.slot + 1}` : `User wave${x.card ? ' (cartridge)' : ''}`);
const numberOf = (x) => (x.object === 'tone' ? x.card * TONES + x.slot : USER + x.card);
const TR = k3Translator({ params: PARAMS, waves: WAVES, initTone, initWave, waveOf, pairsOf, describe: describeTone });
const findIn = (msgs, object) => { for (const m of msgs) { const x = decode(m)?.find((y) => y.object === object); if (x) return x.data; } return null; };
const step = (label, bytes, accept, extra) => ({ label, bytes, accept: (raw) => { const d = decode(raw); return !!d && accept(d); }, expect: 1, gap: 100, timeout: 4000, seconds: 1.4, ...extra });
const CARD = { group: 'Cartridge', optional: true, silentOk: true };
const WAVE_NOTE = 'Heard in tones whose OSC 1 or OSC 2 WAVE is 32.';

export default {
  coverage: 'Edits the K3\'s and K3m\'s tones and user wave: every value as the display writes it, internal and cartridge memory. Changes to a tone are heard at once. Checked with the unit\'s own program in an emulator.',
  sysex: { manufacturer: [0x40], deviceIdDefault: 0 },
  unitSetup: [
    { name: 'FUNCTION (42)', value: 'the highest it goes (5 or 6)', where: 'MASTER, 42, INCREMENT dial', need: 'everything this editor reads and sends.', required: true, more: 'The manual says 6; the program checked here stops at 5. Below the highest number the K3 ignores this editor.' },
    { name: 'RCV CH (40)', value: 'the device ID set here, plus 1', where: 'MASTER, 40, INCREMENT dial', need: 'everything this editor reads and sends.', required: true, more: 'Needed with OMNI on too: SysEx always goes by RCV CH. Device ID 0 is channel 1.' },
    { name: 'PROTECT', value: 'OFF', where: 'Switch on the back panel', need: 'Store, and sending dumps to the memory.' },
    { name: 'EXCLUSIVE I (44)', value: '2 (after each power-on)', where: 'MASTER, 44, INCREMENT dial', need: 'seeing changes made on the K3 here. Everything else works without it.' },
  ],
  minGap: 5, // DIN MIDI only
  gapAfter,
  // nothing reads the tone being played, so no page has Get from device and the speed test only reads
  speedTest: { read: { probe: { label: 'tone request', bytes: (ctx) => request(0, ctx), match: (raw) => decode(raw)?.[0].object === 'tone' } } },
  recognise: (raw) => decode(raw) !== null,
  isOwn: isK3,
  isRequest: (raw) => isK3(raw) && (raw[3] <= 0x01 || raw[3] === 0x60),
  simulate: () => simulator(),
  describe: (raw) => {
    if (!isK3(raw)) return null;
    const d = decode(raw);
    if (d) return d.length > 1 ? `K3 50 ${d[0].card ? 'cartridge' : 'internal'} tones` : d[0].listen ? 'K3 user wave to play' : `K3 ${itemLabel(d[0]).replace(/^./, (c) => c.toLowerCase())}`;
    const s = statusOf(raw), p = paramOf(raw);
    if (s) return `K3: ${{ 0x40: 'done', 0x41: 'error', 0x42: 'memory protected', 0x43: 'no cartridge' }[s]}`;
    if (p) return `K3 parameter ${p.n}${BY_NUM.has(p.n) ? ` ${BY_NUM.get(p.n).label}` : ''}`;
    return { 0x00: 'K3 request', 0x01: 'K3 request of 50 tones', 0x20: 'K3 dump, empty or damaged', 0x21: 'K3 dump, empty or damaged', 0x60: 'K3 ID request', 0x61: 'K3 ID' }[raw[3]] || `K3 message ${raw[3].toString(16)}`;
  },
  libraryItems: (msgs, ctx) => msgs.flatMap((m, i) => {
    const d = decode(m);
    if (!d) return [{ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] }];
    return d.map((x, k) => ({ key: `${i}:${k}`, label: itemLabel(x), name: x.object === 'tone' ? describeTone(x.data) : '', object: x.object, data: x.data, msgs: [x.object === 'wave' ? waveDump(x.card, x.data, ctx) : dump(numberOf(x), x.data, ctx)] }));
  }),
  sendQuestion: (msgs) => { // every dump goes to the memory
    const hit = new Set();
    for (const m of msgs) { const d = decode(m); if (d && !d[0].listen) hit.add(d.length > 1 ? `all 50 ${d[0].card ? 'cartridge' : 'internal'} tones` : itemLabel(d[0]).replace(/^./, (c) => c.toLowerCase())); }
    const all = [...hit];
    return all.length ? { title: 'Overwrite the K3\'s memory', text: `This replaces ${all.length > 6 ? `${all.slice(0, 5).join(', ')} and ${all.length - 5} more` : all.join(', ')} in the K3.`, ok: 'Replace' } : null;
  },
  fullDump: [
    step('Internal tones 1 to 50', (ctx) => requestAll(0, ctx), (d) => d.length === TONES && !d[0].card),
    step('Internal user wave', (ctx) => request(USER, ctx), (d) => d[0].object === 'wave' && !d[0].card, { seconds: 0.2 }),
    step('Cartridge tones 1 to 50', (ctx) => requestAll(1, ctx), (d) => d.length === TONES && d[0].card === 1, CARD),
    step('Cartridge user wave', (ctx) => request(USER + 1, ctx), (d) => d[0].object === 'wave' && d[0].card === 1, { ...CARD, seconds: 0.2 }),
  ],
  requests: [
    { label: 'Internal tones 1 to 50', bytes: (ctx) => requestAll(0, ctx) },
    { label: 'Internal user wave', bytes: (ctx) => request(USER, ctx) },
    { label: 'Machine ID', bytes: machineId },
  ],
  wavetables: {
    page: 'Wavetables', frameLength: 256, frames: 1, depth: 8, names: null,
    note: 'One cycle for the user wave. The K3 keeps its 32 strongest harmonics, not their phases: the shape can look different and sound the same.',
    help: 'Draw, generate or import a wave here, then send it. "Play only" sounds until another user wave is used; it is not stored. The User wave page shows the harmonics as the K3 holds them.',
    slots: [{ id: USER, label: 'Internal user wave' }, { id: USER + 1, label: 'Cartridge user wave' }, { id: LISTEN, label: 'Play only' }],
    toDevice: (table, { slot = USER } = {}) => (slot === LISTEN ? listen(cycleToWave(table.frames[0])) : dump(slot, cycleToWave(table.frames[0]))),
    fromDevice: (raw) => { const x = decode(raw)?.find((y) => y.object === 'wave'); return x ? { name: 'K3 user wave', frameLength: 256, frames: [waveToCycle(x.data)] } : null; },
    async read(g, slot = USER) {
      if (slot === LISTEN) throw new Error('"Play only" cannot be read: choose one of the two user waves.');
      const { objectApi } = await import('../generic/objects.js');
      const [x] = await ask(objectApi(g, null), slot);
      return { name: 'K3 user wave', frameLength: 256, frames: [waveToCycle(x.data)] };
    },
    async send(g, table, slot = USER) {
      const { sendOut } = await import('../generic/objects.js');
      const d = cycleToWave(table.frames[0]);
      sendOut(g, [slot === LISTEN ? listen(d, g.ctx) : dump(slot, d, g.ctx), ...(slot === USER + 1 ? [] : hearWave(g.ctx))]);
    },
    files: [{
      ext: '.syx', label: 'K3 user wave (SysEx)',
      read(buf) {
        const b = new Uint8Array(buf), out = [];
        for (let i = b.indexOf(0xf0); i >= 0; i = b.indexOf(0xf0, i + 1)) { const e = b.indexOf(0xf7, i); if (e < 0) break; for (const x of decode(b.subarray(i, e + 1)) || []) if (x.object === 'wave') out.push({ name: itemLabel(x), frameLength: 256, frames: [waveToCycle(x.data)] }); }
        if (!out.length) throw new Error('No K3 user wave in this file.');
        return out;
      },
      write: (table, { slot = USER } = {}) => Uint8Array.from(dump(slot === USER + 1 ? slot : USER, cycleToWave(table.frames[0]))),
    }],
  },
  objects: [
    {
      key: 'tone', page: 'Tone', icon: '◆', label: 'Tone', size: TONE, params: PARAMS, init: initTone, name: describeTone, cols: 3,
      groupInfo: { OSC: { wide: true } },
      match: (raw) => { const d = decode(raw); return d?.length === 1 && d[0].object === 'tone'; },
      decode: (raw) => decode(raw)[0].data,
      toSyx: (d, ctx) => dump(TONES - 1, d, ctx), // a file always names a slot of the memory: the last one
      fromSyx: (msgs) => findIn(msgs, 'tone'),
      receive: receive('tone'),
      sendParam: (p, v, d, ctx) => {
        if (p.stored) return [];
        state.tone = Uint8Array.from(d);
        return p.key === 'porta' ? [portamento(v, ctx)] : [param(p.num, wire(v), ctx)];
      },
      sendAll: { label: 'Send to K3', title: 'Play it on the K3, all but MONO and the INCREMENT dial (about a second); nothing is stored', build: (d, ctx) => { state.tone = Uint8Array.from(d); return loadTone(d, ctx); } },
      note: 'Choose a tone below to edit it: the K3 cannot send the one being played. Changes are heard at once; Store keeps them.',
      actions: [{ label: 'Init', title: 'A plain sawtooth, into the editor and the tone being played', run: async (api) => { const d = initTone(); api.setData(d); state.tone = d.slice(); api.send(loadTone(d, api.ctx)); } }],
      slots: {
        label: 'Tones', banks: [[0, 'Internal'], [1, 'Cartridge']], count: TONES, slotLabel: toneSlot, autoNames: [0], name: describeTone,
        scanBank: async (api, card, onName) => { for (const x of await ask(api, card ? 1 : 0, true)) onName(x.slot, describeTone(x.data)); },
        fetch: async (api, card, i) => { const n = (card ? TONES : 0) + i; const [x] = await ask(api, n); api.send([play(n, api.ctx)]); return x.data; },
        recall: (card, i, ctx) => play((card ? TONES : 0) + i, ctx),
        // the program change loads the stored tone again, so that all of it is heard
        store: (card, i, ctx, d) => { const n = (card ? TONES : 0) + i; return [dump(n, d, ctx), play(n, ctx)]; },
        note: 'Edit reads the tone and chooses it on the K3. What is being edited there is lost unless stored, also by pressing PARAMETER on the K3. The K3 keeps no names: the list shows each tone\'s waves.',
      },
      toCommon: TR.toneToCommon, fromCommon: TR.toneFromCommon,
    },
    {
      key: 'wave', page: 'User wave', icon: '∿', label: 'User wave', size: WAVE, params: WAVE_PARAMS, init: initWave, name: () => '', notLive: true,
      category: () => 'none', patchKinds: ['wave'], generator: false,
      sections: RANGES.map(({ key, label }) => ({ key, label })),
      groupInfo: Object.fromEntries(RANGES.map(({ label, from }) => [label, { wide: true, envelope: false, draw: drawBars(from) }])),
      match: (raw) => { const d = decode(raw); return d?.[0].object === 'wave' && !d[0].listen; },
      decode: (raw) => decode(raw)[0].data,
      toSyx: (d, ctx) => waveDump(0, d, ctx),
      fromSyx: (msgs) => findIn(msgs, 'wave'),
      sendAll: { label: 'Play on K3', title: 'Play it in the tone chosen here without storing it (about 2 seconds)', build: (d, ctx) => [listen(d, ctx), ...hearWave(ctx)] },
      note: `Draw the harmonics or set them one by one: up to 32, levels 0 to 31. ${WAVE_NOTE}`,
      actions: Object.entries(START).map(([label, make]) => ({ label, title: `${label} harmonics, into the editor`, run: async (api) => { api.setData(make()); } })),
      slots: {
        label: 'User wave', banks: [[0, 'Internal'], [1, 'Cartridge']], count: 1, slotLabel: () => '32', scannable: () => false,
        fetch: async (api, card) => (await ask(api, USER + (card ? 1 : 0)))[0].data,
        recall: (_card, _i, ctx) => select(state.program, ctx),
        store: (card, _i, ctx, d) => [waveDump(card, d, ctx), ...(card ? [] : hearWave(ctx))],
        note: `Tones on the cartridge use the cartridge's wave. ${WAVE_NOTE}`,
      },
      toCommon: TR.waveToCommon, fromCommon: TR.waveFromCommon,
    },
  ],
};
