// Rhodes VK-1000 organ (Roland, 1991): its messages, its memory map and its settings, from the MIDI implementation in its owner's manual (May 1991, version
// 1.00) alone: docs/devices/rhodes-vk-1000.md. Nothing ran in an emulator or on hardware.
//
//   F0 41 dd 48 12 <address, 3 bytes> <data, up to 256 bytes> <sum> F7      dd: Unit Number less 1. There is no request message.
//   00 patch, 01 / 02 / 03 Upper, Lower and Pedal tone in use; 04 64 patches, 05 / 06 / 07 64 tones each; 08 to 0B the same on the card
//
// A page holds a patch with its three tones, as the unit does while it plays: 256 + 3 x 64 bytes.
import { byteName } from '../generic/namefield.js';
import { noteName } from '../../core/music.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const MODEL = 0x48, PATCH = 256, TONE = 64, SIZE = PATCH + 3 * TONE, COUNT = 64, NAME = 12, MOST = 256;
export const PARTS = ['Upper', 'Lower', 'Pedal'], LETTER = ['U', 'L', 'P'], AREAS = ['In use', 'Internal', 'Card'];
/** Where part k's tone is in the data of the page; where the patch keeps the number of that tone. */
export const toneAt = (k) => PATCH + k * TONE, SELECT = 0x0c;
const two = (n) => `${(n >> 3) + 1}${(n & 7) + 1}`;
export const patchNo = (area, n) => `${area === 2 ? 'B' : 'A'}${two(n)}`, toneNo = (k, n) => `${LETTER[k]}${two(n)}`;

// ---------------------------------------------------------------- messages
const sum = (b) => (128 - (b.reduce((a, v) => a + v, 0) & 127)) & 127;
const bytesOf = (r) => Uint8Array.from(r.raw ?? r);
export const isOwn = (b) => b?.[0] === 0xf0 && b[1] === 0x41 && b[3] === MODEL;
export const message = (dev, at, data) => { const body = [(at >> 14) & 127, (at >> 7) & 127, at & 127, ...data]; return [0xf0, 0x41, dev & 31, MODEL, 0x12, ...body, sum(body), 0xf7]; };
export function parse(raw) {
  const b = bytesOf(raw), end = b.length - 2; if (!isOwn(b) || b[4] !== 0x12 || end < 9 || b[end + 1] !== 0xf7) return null;
  const body = b.subarray(5, end); if (body.some((v) => v > 127) || sum(Array.from(body)) !== b[end]) return null;
  return { at: (body[0] << 14) | (body[1] << 7) | body[2], data: body.subarray(3), dev: b[2] };
}
/** Where an object begins. k: -1 the patch, 0 to 2 a tone; area 0: the one in use (n is nothing then). */
export const place = (area, k, n = 0) => ((area * 4 + k + 1) << 14) + (area ? n * (k < 0 ? PATCH : TONE) : 0);
/** The object an address is in: { area, k, n, at }, or null for a gap. */
export function whereIs(at) {
  const top = at >> 14, low = at & 0x3fff, k = (top & 3) - 1, size = k < 0 ? PATCH : TONE, n = Math.floor(low / size);
  return top > 11 || n >= (top < 4 ? 1 : COUNT) ? null : { area: top >> 2, k, n, at: low % size };
}

// ---------------------------------------------------------------- what came, put together
/** The objects of messages in any division: `take(raw)`; `patch(area, n)` and `tone(area, k, n)` give an object that is there whole. */
export function memory() {
  const all = new Map(), id = (o) => `${o.area} ${o.k} ${o.n}`;
  const whole = (area, k, n) => { const o = all.get(id({ area, k, n })); return o && o.has.size === o.data.length ? o.data : null; };
  const M = {
    all, whole, patch: (area, n) => whole(area, -1, n), tone: (area, k, n) => whole(area, k, n),
    put(o, data, at = 0) {
      let x = all.get(id(o)); if (!x) all.set(id(o), x = { area: o.area, k: o.k, n: o.n, data: new Uint8Array(o.k < 0 ? PATCH : TONE), has: new Set() });
      for (let i = 0; i < data.length; i++) { x.data[at + i] = data[i]; x.has.add(at + i); }
    },
    take(raw) {
      const p = parse(raw); if (!p) return false; let left = p.data, at = p.at, some = false;
      while (left.length) { const o = whereIs(at); if (!o) break; const room = Math.min(left.length, (o.k < 0 ? PATCH : TONE) - o.at); M.put(o, left.subarray(0, room), o.at); left = left.subarray(room); at += room; some = true; }
      return some;
    },
    /** The numbers of the tones a patch plays. */
    tones: (patch) => upTo(3).map((k) => patch[SELECT + k] & 63),
    /** A patch with its tones, or null while a part of it is missing. */
    sound(area, n) {
      const p = M.patch(area, n); if (!p) return null; const out = new Uint8Array(SIZE); out.set(p);
      for (const k of upTo(3)) { const t = M.tone(area, k, area ? p[SELECT + k] & 63 : 0); if (!t) return null; out.set(t, toneAt(k)); }
      return out;
    },
  };
  return M;
}
export const gather = (msgs) => { const m = memory(); for (const r of msgs) m.take(r); return m; };
const toneOf = (d, k) => Array.from(d.slice(toneAt(k), toneAt(k) + TONE));
/** The patch in use and its tones: the patch first, as its tone numbers may load tones. */
export const inUse = (d, dev) => [message(dev, place(0, -1), Array.from(d.slice(0, PATCH))), ...upTo(3).map((k) => message(dev, place(0, k), toneOf(d, k)))];
/** Tones of a stored patch, then the patch. skip(k, n): a tone that is there already. */
export const stored = (d, area, n, dev, skip = () => false) => [...upTo(3).filter((k) => !skip(k, d[SELECT + k])).map((k) => message(dev, place(area, k, d[SELECT + k]), toneOf(d, k))), message(dev, place(area, -1, n), Array.from(d.slice(0, PATCH)))];

// ---------------------------------------------------------------- settings
const ON = [[0, 'Off'], [1, 'On']], names = (l) => l.map((t, i) => [i, t]), signed = (v) => (v > 0 ? `+${v}` : String(v));
const sw = { options: ON, control: 'switch' }, pct = { min: 0, max: 100 }, centred = { min: 0, max: 100, format: (v) => signed(v - 50) };
const dB = { min: 0, max: 100, format: (v) => `${signed(Number((v * 0.24 - 12).toFixed(1)))} dB` }, note = { min: 0, max: 75, format: (v) => noteName(v + 28) };
const CURVES = names([...'ABCDEFGH']), FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"], PERC = ["4'", "2 2/3'", "2'", "1 1/3'"];
const list = [], add = (section, group, at, key, label, more) => list.push({ section, group, offset: at, key, label, ...more });
const channel = { options: upTo(16).map((n) => [n, String(n + 1)]) };

PARTS.forEach((part, k) => {
  const s = part.toLowerCase(), a = (at, key, label, more) => add('patch', part, at + k, `${s}.${key}`, label, more);
  a(0x0c, 'tone', 'Tone number', {
    options: upTo(COUNT).map((n) => [n, toneNo(k, n)]), help: 'Where Store puts this tone. Load tones brings the stored tone of this number.',
  });
  a(0x11, 'level', 'Level', pct);
  a(0x25, 'channel', 'MIDI channel', { ...channel, help: 'The channel this part listens to' });
  a(0x15, 'percussion', 'Percussion', { options: names(['Normal', 'Soft']), help: 'Soft: the feet bars are louder against the percussion' });
  a(0x19, 'legato', 'Percussion legato', { ...sw, help: 'On: percussion only when you play detached' });
  a(0x1d, 'percVelocity', 'Percussion velocity', sw); a(0x21, 'feetVelocity', 'Feet velocity', sw);
  a(0x29, 'bend', 'Bend range', { min: 0, max: 48, format: (v) => `${v} st` });
  a(0x2d, 'modDepth', 'Modulation depth', { min: 0, max: 48, help: '0-48 in the MIDI list; the display goes to 100' }); a(0x31, 'modRate', 'Modulation rate', pct);
  a(0x35, 'vibrato', 'Vibrato', sw); a(0x39, 'vibratoType', 'Vibrato type', { options: names(['A (light)', 'B (natural)', 'C (deep)']) });
});

const fx = (group, at, key, label, more) => add('effects', group, at, key, label, more);
fx('Wah', 0x4c, 'wah.on', 'Wah', sw); fx('Wah', 0x4d, 'wah.mode', 'Mode', { options: names(['Auto', 'Pedal']) }); fx('Wah', 0x4e, 'wah.sens', 'Auto sensitivity', { ...centred, help: 'Below 0 the filter closes with a louder sound' });
fx('Wah', 0x4f, 'wah.rate', 'Auto rate', { ...pct, help: 'Higher: it reacts more slowly' }); fx('Wah', 0x51, 'wah.resonance', 'Resonance', pct); fx('Wah', 0x52, 'wah.pedal', 'Pedal position', pct); fx('Wah', 0x50, 'wah.level', 'Output level', pct);
fx('Overdrive', 0x79, 'drive.on', 'Overdrive', sw); fx('Overdrive', 0x7a, 'drive.gain', 'Gain', pct); fx('Overdrive', 0x7b, 'drive.level', 'Output level', pct);
fx('Equalizer', 0x53, 'eq.on', 'Equalizer', sw); fx('Equalizer', 0x56, 'eq.low', 'Low', dB); fx('Equalizer', 0x55, 'eq.mid', 'Mid', dB); fx('Equalizer', 0x54, 'eq.high', 'High', dB);
fx('Equalizer', 0x58, 'eq.freq', 'Mid frequency', { ...pct, help: '0 is 0.71 kHz, 100 is 5.66 kHz' }); fx('Equalizer', 0x57, 'eq.q', 'Mid Q', { ...pct, help: '0 is 1.00, 100 is 5.00' }); fx('Equalizer', 0x59, 'eq.total', 'Total level', dB);

const REVO = (d) => (d[0x5b] === 0 ? {} : { hidden: true }), PHASE = (d) => (d[0x5b] === 0 ? { hidden: true } : {}), rot = (at, key, label, more) => fx('Rotary', at, `rotary.${key}`, label, { ...pct, ...more });
fx('Rotary', 0x5a, 'rotary.on', 'Rotary', sw); fx('Rotary', 0x5b, 'rotary.type', 'Type', { options: names(['Rotary speaker', 'Phaser', 'Flanger']), relayout: true });
fx('Rotary', 0x5c, 'rotary.speed', 'Speed', { options: names(['Stop', 'Slow', 'Fast']) });
rot(0x60, 'slow', 'Slow rate'); rot(0x5f, 'fast', 'Fast rate'); rot(0x5d, 'tone', 'Tone', { dynamic: REVO }); rot(0x5e, 'level', 'Output level');
const split = (at, key, label, low, high) => { rot(at + 1, `${key}Low`, low ?? `${label}, low`, { dynamic: REVO }); rot(at, `${key}High`, `${label}, high`, high ?? { dynamic: REVO }); };
split(0x61, 'rise', 'Rise time', null, { dynamic: (d) => (d[0x5b] ? { label: 'Rise time' } : {}) }); split(0x63, 'depth', 'Depth'); split(0x65, 'mix', 'Mix'); split(0x67, 'level', 'Level');
rot(0x6a, 'fxDepth', 'Depth', { dynamic: PHASE }); rot(0x69, 'feedback', 'Feedback', { dynamic: PHASE });

const RV = (d) => (d[0x6d] === 0 ? {} : { hidden: true }), DL = (d) => (d[0x6d] === 0 ? { hidden: true } : {}), rv = (at, key, label, dynamic) => fx('Reverb', at, `reverb.${key}`, label, { ...pct, ...(dynamic ? { dynamic } : {}) });
fx('Reverb', 0x6c, 'reverb.on', 'Reverb', sw); fx('Reverb', 0x6d, 'reverb.type', 'Type', { options: names(['Reverb', 'Multi delay']), relayout: true });
rv(0x6e, 'preDelay', 'Pre-delay', RV); rv(0x6f, 'decay', 'Decay', RV); rv(0x70, 'level', 'Level', RV); rv(0x71, 'tone', 'Tone');
['Left', 'Center', 'Right'].forEach((t, i) => { rv(0x72 + i, `level${t}`, `${t} level`, DL); rv(0x76 + i, `time${t}`, `${t} time`, DL); }); rv(0x75, 'feedback', 'Feedback', DL);

// from key, to key, octave, transpose, curve, switch, then for the external zones channel and program
const zone = (at, key, name, external) => {
  const a = (i, k, label, more) => add('keyboard', name, at + i, `${key}.${k}`, label, more);
  a(5, 'on', external ? 'Send MIDI' : 'Zone', sw); a(0, 'from', 'Lowest key', note); a(1, 'to', 'Highest key', note);
  a(2, 'octave', 'Octave', { min: 0, max: 48, format: (v) => signed(v - 24), help: 'Semitones, -24 to +24. The panel moves it by whole octaves.' }); a(3, 'transpose', 'Transpose', { min: 0, max: 11, format: (v) => signed(v - 6) }); a(4, 'curve', 'Velocity curve', { options: CURVES });
  if (external) { a(6, 'channel', 'Send channel', channel); a(7, 'program', 'Program sent', { min: 0, max: 127, input: 'number', help: 'The program change the unit sends for this zone, 0 to 127' }); }
};
zone(0x98, 'upperZone', 'Upper zone', false); zone(0x9e, 'lowerZone', 'Lower zone', false); zone(0xa4, 'extUpper', 'External upper zone', true); zone(0xac, 'extLower', 'External lower zone', true);

/** The order of the numbers between the first and the last is not in the manual: its list of names has another order. */
const control = (at, key, group, label, last, first, lastName) => {
  const ext = (d) => d[at + 2] === 1, own = (n) => (n === 0 ? `0 ${first}` : n === last ? `${n} ${lastName}` : String(n));
  add('control', group, at + 2, `${key}.what`, `${label}: controls`, { options: names(['This unit', 'External unit']), relayout: true });
  add('control', group, at, `${key}.own`, `${label}: function`, { control: 'list', options: upTo(last + 1).map((n) => [n, own(n)]), help: 'The manual names only the first and the last number. See the others on the unit.', dynamic: (d) => ({ hidden: ext(d) }) });
  add('control', group, at + 1, `${key}.cc`, `${label}: control number`, { min: 0, max: 95, input: 'number', dynamic: (d) => ({ hidden: !ext(d) }) });
};
upTo(3).forEach((i) => control(0x80 + 4 * i, `slider${i + 1}`, 'Sliders', `C${i + 1}`, 45, 'Upper Part Level', 'Reverb Tone Control'));
upTo(3).forEach((i) => control(0x8c + 4 * i, `pedal${i + 1}`, 'Pedals', `Pedal ${i + 1}`, 8, 'Hold', 'Wah Pedal'));
add('control', 'Rotary motor', 0xb4, 'motorOff', 'Motor off', { ...sw, help: 'In the MIDI list only; the manual says no more about it' });

const SOURCES = ['Organ 1', 'Organ 2', 'Pipe organ', 'Organ bass', 'Lead', 'E. piano', 'Vibraphone', 'Chime'];
PARTS.forEach((part, k) => {
  const s = `t${k}`, a = (group, at, key, label, more) => add(s, group, toneAt(k) + at, `${s}.${key}`, label, more);
  a('Tone', 0x0c, 'source', 'Source', { options: names(SOURCES) }); a('Tone', 0x0d, 'level', 'Tone level', pct); a('Tone', 0x0e, 'feel', 'Analog feel', { ...pct, help: 'Shakes the tone a little' });
  FEET.forEach((f, i) => a('Feet bars', 0x0f + i, `bar${i + 1}`, f, { ...pct, control: 'drawbar', help: '100 is position 8 of the bar' }));
  PERC.forEach((f, i) => a('Percussion bars', 0x18 + i, `perc${i + 1}`, f, { ...pct, control: 'drawbar', help: '100 is position 8 of the bar' }));
  a('Noise', 0x1c, 'noise', 'Noise level', { ...pct, help: 'Click, wind or thump at the start of a note' }); a('Noise', 0x1d, 'noiseType', 'Noise type', { options: names(['A (fast)', 'B (normal)', 'C (slow)']) });
  a('Level envelope', 0x1e, 'attack', 'Attack', pct); a('Level envelope', 0x20, 'release', 'Release', pct); a('Level envelope', 0x21, 'percDecay', 'Percussion decay', pct); a('Level envelope', 0x22, 'follow', 'Time key follow', pct);
  a('Pitch envelope', 0x23, 'pAttack', 'Attack time', pct); a('Pitch envelope', 0x24, 'pLevel', 'Attack level', centred); a('Pitch envelope', 0x25, 'pRelease', 'Release time', pct); a('Pitch envelope', 0x26, 'pEnd', 'Release level', centred);
  a('Pitch envelope', 0x27, 'pVelocity', 'Velocity', pct); a('Pitch envelope', 0x28, 'pFollow', 'Time key follow', pct);
  a('Tuning', 0x29, 'tune', 'Tune', { min: 0, max: 100, format: (v) => `${signed(v - 50)} ct` }); a('Tuning', 0x2a, 'stretch', 'Stretch', { options: names(['A (none)', 'B', 'C', 'D']) });
  a('Tuning', 0x2b, 'temperament', 'Temperament', { options: names(['Equal', 'Werckmeister', 'Kirnberger', 'Rameau', 'Zalzal']) });
});
export const PARAMS = list;
export const SECTIONS = [['patch', 'Parts'], ['t0', 'Upper tone'], ['t1', 'Lower tone'], ['t2', 'Pedal tone'], ['effects', 'Effects'], ['keyboard', 'Zones'], ['control', 'Sliders and pedals']].map(([key, label]) => ({ key, label }));

// ---------------------------------------------------------------- names, a start of our own
export const CHARS = upTo(95).map((i) => String.fromCharCode(32 + i)).join('').replace(/[{|}~]/g, '');
export const nameAt = (at) => ({ ...byteName({ at, length: NAME }), chars: CHARS });
const text = (d, at) => String.fromCharCode(...d.slice(at, at + NAME)).trimEnd();
export const nameOf = (d) => text(d, 0), toneName = (d, k) => text(d, toneAt(k)), nameOfTone = (t) => text(t, 0);
/** Our own start: a plain organ on Upper, a softer one on Lower, a bass on Pedal, each on its own channel. */
export function first(name = 'Init') {
  const d = new Uint8Array(SIZE), at = (key) => list.find((p) => p.key === key).offset, put = (o) => { for (const [k, v] of Object.entries(o)) d[at(k)] = v; };
  const write = (o, t) => { for (let i = 0; i < NAME; i++) d[o + i] = (t.charCodeAt(i) || 32) & 127; };
  write(0, name); ['Init Upper', 'Init Lower', 'Init Pedal'].forEach((t, k) => write(toneAt(k), t));
  PARTS.forEach((p, k) => {
    const s = p.toLowerCase(), t = `t${k}`; put({ [`${s}.level`]: 100, [`${s}.channel`]: k, [`${s}.bend`]: 2, [`${s}.modDepth`]: 20, [`${s}.modRate`]: 60, [`${s}.vibratoType`]: 1 });
    put({ [`${t}.source`]: k === 2 ? 3 : 0, [`${t}.level`]: 80, [`${t}.bar1`]: 100, [`${t}.bar3`]: k === 1 ? 75 : 100, [`${t}.percDecay`]: 40, [`${t}.pLevel`]: 50, [`${t}.pEnd`]: 50, [`${t}.tune`]: 50, [`${t}.noiseType`]: 1 }); if (k === 0) put({ 't0.bar2': 100 });
  });
  put({ 'wah.sens': 75, 'wah.rate': 20, 'wah.resonance': 50, 'wah.level': 50, 'eq.low': 50, 'eq.mid': 50, 'eq.high': 50, 'eq.total': 50, 'eq.freq': 50, 'drive.gain': 30, 'drive.level': 50 });
  put({ 'rotary.on': 1, 'rotary.speed': 1, 'rotary.slow': 20, 'rotary.fast': 70, 'rotary.tone': 50, 'rotary.level': 80 }); for (const k of ['rise', 'depth', 'mix', 'level']) put({ [`rotary.${k}Low`]: 50, [`rotary.${k}High`]: 50 }); put({ 'rotary.fxDepth': 50, 'rotary.feedback': 30 });
  put({ 'reverb.decay': 40, 'reverb.level': 30, 'reverb.tone': 50, 'reverb.preDelay': 5, 'reverb.levelLeft': 30, 'reverb.levelCenter': 30, 'reverb.levelRight': 30, 'reverb.timeLeft': 30, 'reverb.timeCenter': 60, 'reverb.timeRight': 45, 'reverb.feedback': 20 });
  for (const z of ['upperZone', 'lowerZone', 'extUpper', 'extLower']) put({ [`${z}.to`]: 75, [`${z}.octave`]: 24, [`${z}.transpose`]: 6 }); put({ 'upperZone.on': 1, 'lowerZone.on': 0, 'extLower.channel': 1 });
  put({ 'pedal2.own': 8, 'slider3.own': 45 });
  return d;
}
