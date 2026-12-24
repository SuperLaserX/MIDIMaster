// The bytes of the Dynacord ADD-one (software version 2.22), its messages and its translator. Every name, range and text is
// what its own operating system draws for the value (tools/dynacord/check_addone.mjs); docs/devices/dynacord-addone.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { noteName } from '../../core/music.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { programList } from '../generic/program-list.js';

export const CHANNELS = 8, CHANNEL = 44, PROGRAM = CHANNELS * CHANNEL, PROGRAMS = 128, GLOBAL = 107, STEPS = 128, TABLES = 10, POINTS = 9;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const three = (n) => String(n).padStart(3, '0');

// ------------------------------------------------------------------ messages: F0 30 00 <command> ... F7
export const CMD = { askProgram: 0, program: 1, askGlobal: 2, global: 3, askChain: 4, chain: 5, askAll: 6 };
const message = (cmd, n, data = []) => [0xf0, 0x30, 0, cmd, n, ...data, 0xf7];
const split = (d) => [...d].flatMap((v) => [v & 127, v >> 7]);
const joined = (m, at, n) => Uint8Array.from({ length: n }, (_, i) => m[at + 2 * i] | (m[at + 2 * i + 1] << 7));
export const isAddOne = (m) => m?.length >= 6 && m[0] === 0xf0 && m[1] === 0x30 && m[2] === 0 && m[3] <= CMD.askAll && m.at(-1) === 0xf7;
/** (each byte as its low seven bits and its top bit) */
const whole = (m, cmd, n) => isAddOne(m) && m[3] === cmd && m.length === 6 + 2 * n && upTo(n).every((i) => m[5 + 2 * i] < 128 && m[6 + 2 * i] < 2);
export const askMsg = (cmd, n = 0) => message(cmd, n);
export const programMsg = (n, d) => { if (d.length !== PROGRAM) throw new Error('not a whole program'); return message(CMD.program, n, split(d)); };
export const globalMsg = (d) => message(CMD.global, 0, split(d)), chainMsg = (d) => message(CMD.chain, 0, [...d]);
export const programOf = (m) => (whole(m, CMD.program, PROGRAM) && m[4] < PROGRAMS ? { n: m[4], data: joined(m, 5, PROGRAM) } : null);
export const globalOf = (m) => (whole(m, CMD.global, GLOBAL) ? joined(m, 5, GLOBAL) : null);
export const chainOf = (m) => (isAddOne(m) && m[3] === CMD.chain && m.length === 6 + STEPS && Array.from(m.slice(5, -1)).every((v) => v < 128) ? Uint8Array.from(m.slice(5, -1)) : null);

// ------------------------------------------------------------------ a program: eight channels
const signedText = (v) => (v > 0 ? `+${v}` : String(v));
const plain = (max, more) => ({ min: 0, max, ...more });
const twice = (max) => (v) => String(v === max ? 99 : v * 2); // 0-50 shows as 0-99
const fifty = (more) => ({ min: 0, max: 50, format: twice(50), ...more });
const both = (more) => ({ signed: true, min: -50, max: 50, format: (v) => signedText(Math.abs(v) === 50 ? Math.sign(v) * 99 : v * 2), ...more });
const wide = (more) => ({ signed: true, min: -99, max: 99, format: signedText, ...more });
const list = (names, more) => ({ options: names.map((n, i) => [i, n]), ...more });
const OFF_ON = list(['OFF', 'ON'], { control: 'switch' });
export const SCALES = ['DY1', 'DY2', 'DY3', ...upTo(10).map((n) => `TK${n}`)];
export const WHEELS = ['OFF', 'VOL', 'PAN', 'PIT', 'BDE', 'FIL', 'DUR', 'RES', '2AT', '2DU', '2DE', 'LFO'];
const WHEEL_TEXT = ['Off', 'Volume', 'Panning', 'Pitch', 'Bend decay', 'Filter', 'Duration', 'Resonance', 'Envelope 2 attack', 'Envelope 2 duration', 'Envelope 2 decay', 'LFO frequency'];
const wheel = (what) => ({ options: WHEELS.map((w, i) => [i, i ? `${w}: ${WHEEL_TEXT[i]}` : w]), control: 'list', help: `What the ${what} changes` });
const key = (help) => ({ min: 0, max: 127, control: 'number', format: (v) => `${v} (${noteName(v)})`, help });
export const G = { sound: 'Sound', main: 'Level and pitch', trig: 'Trigger', reso: 'Resonance and pedals', env: 'Envelope 2', lfo: 'LFO', midi: 'MIDI' };

/** [offset in the channel, key, card, label, the unit's own word, the rest] */
export const SETTINGS = [
  [35, 'number', G.sound, 'Sound number', 'SOUND-NR', { options: upTo(256).map((n) => [n, String(n)]), control: 'list', help: 'Which of the sounds of that name' }],
  [36, 'input', G.sound, 'Trigger input', 'INPUT', { options: upTo(8).map((n) => [n, String(n + 1)]), control: 'list', help: 'The pad input that plays this channel' }],
  [37, 'rotate', G.sound, 'Trigger rotate', 'T.ROTATE', { ...OFF_ON, help: 'Channels on one input take turns' }],
  [0, 'volume', G.main, 'Volume', 'VOLUME', fifty()],
  [1, 'pan', G.main, 'Panning', 'PANNING', { signed: true, min: -10, max: 10, format: (v) => (v ? `${v < 0 ? 'L' : 'R'} ${Math.min(99, Math.abs(v) * 10)}` : 'Center') }],
  [2, 'pitch', G.main, 'Pitch', 'PITCH', wide({ help: '4 a semitone up to 20, then 2 a semitone' })],
  [3, 'pitchBend', G.main, 'Pitch bend', 'PCH BEND', both({ help: 'How far the pitch moves after a hit, at the speed of Bend decay' })],
  [4, 'bendDecay', G.main, 'Bend decay', 'BEND DCY', fifty({ help: '0 is the fastest; for the pitch, filter and resonance bends' })],
  [5, 'filter', G.main, 'Filter', 'FILTER', wide({ help: "0: the sound's own filter setting" })],
  [6, 'filterBend', G.main, 'Filter bend', 'FIL BEND', both({ help: 'How far the filter moves after a hit' })],
  [7, 'duration', G.main, 'Duration', 'DURATION', both({ help: "0: the sound's own length" })],
  [8, 'scale', G.trig, 'Dynamic scaling', 'DYNSCALE', list(SCALES, { control: 'list', help: 'How the strength of a hit counts: DY1-DY3 are built in, TK0-TK9 are the tables of the Global page' })],
  [9, 'delay', G.trig, 'Trigger delay', 'TR.DELAY', plain(127, { format: (v) => `${v * 10} ms`, help: 'Between the repeats; the unit shows 1 for 10 ms' })],
  [10, 'repeat', G.trig, 'Trigger repeat', 'T.REPEAT', wide({ format: (v) => (Math.abs(v) === 99 ? `${v < 0 ? '-' : ''}INF` : signedText(v)), help: 'Number of repeats, INF without end; below 0 the first hit is silent' })],
  [11, 'trigDecay', G.trig, 'Trigger decay', 'TR.DECAY', { signed: true, min: -50, max: 0, format: (v) => String(v === -50 ? -99 : v * 2), help: 'How much softer each repeat gets' }],
  [12, 'reso', G.reso, 'Resonance', 'RESNANCE', plain(20, { format: (v) => (v === 20 ? 'OSC' : String(v * 5)), help: 'OSC: the filter sounds by itself' })],
  [13, 'resoBend', G.reso, 'Resonance bend', 'RES BEND', both()],
  [14, 'control1', G.reso, 'Control 1 to pitch', 'CNTRL 1', both({ help: 'Pedal at CONTROL 1 on the back' })],
  [15, 'control2', G.reso, 'Control 2 to duration', 'CNTRL 2', both({ help: 'Pedal at CONTROL 2 on the back' })],
  [16, 'eAttack', G.env, 'Attack', 'EG2 ATCK', fifty({ help: 'Higher is slower' })],
  [17, 'eHold', G.env, 'Duration', 'EG2 DURA', fifty({ help: 'How long it stays at the top' })],
  [18, 'eDecay', G.env, 'Decay', 'EG2 DECY', fifty({ help: 'Higher is slower' })],
  [19, 'ePitch', G.env, 'To pitch', 'EG2~PICH', both()],
  [20, 'eFilter', G.env, 'To filter', 'EG2~FILT', both()],
  [21, 'eReso', G.env, 'To resonance', 'EG2~RES', both()],
  [22, 'ePan', G.env, 'To panning', 'EG2~PAN', both()],
  [24, 'lRate', G.lfo, 'Frequency', 'LFO FREQ', fifty()],
  [25, 'lWave', G.lfo, 'Waveform', 'LFO WAVE', list(['TRI', 'RND'], { control: 'list', help: 'TRI triangle, RND random' })],
  [26, 'lPitch', G.lfo, 'To pitch', 'LFO~PICH', both()],
  [27, 'lPan', G.lfo, 'To panning', 'LFO~PAN', both()],
  [28, 'lTrig', G.lfo, 'Restart on a hit', 'LFO TRIG', OFF_ON],
  [38, 'chan', G.midi, 'MIDI channel', 'MIDI CH.', { options: upTo(16).map((n) => [n + 1, String(n + 1)]), control: 'list' }],
  [39, 'low', G.midi, 'Low key', 'LO LIMIT', key('Lower notes do not play it')],
  [40, 'high', G.midi, 'High key', 'HI LIMIT', key('Higher notes do not play it')],
  [41, 'keyPitch', G.midi, 'Pitch from keys', 'MIDI PCH', { ...OFF_ON, help: 'ON: a semitone a key, D#4 (63) at its own pitch' }],
  [42, 'bend', G.midi, 'Pitch wheel', 'PITCH WH', wheel('pitch wheel')],
  [43, 'mod', G.midi, 'Mod wheel', 'MOD WHEL', wheel('modulation wheel')],
];
const NAME = 32, NAME_LENGTH = 3;
export const PARAMS = upTo(CHANNELS).flatMap((c) => SETTINGS.map(([at, k, card, label, unit, rest]) => ({
  key: `c${c + 1}.${k}`, offset: CHANNEL * c + at, section: `ch${c + 1}`, group: `${c + 1} ${card}`, label, unitName: unit, ...rest,
})));
export const SECTIONS = upTo(CHANNELS).map((c) => ({ key: `ch${c + 1}`, label: `Channel ${c + 1}` }));
export const LAYOUT = upTo(CHANNELS).flatMap((c) => Object.values(G).map((g) => ({ group: `${c + 1} ${g}` })));
export const soundName = (d, c) => String.fromCharCode(...d.subarray(CHANNEL * c + NAME, CHANNEL * c + NAME + NAME_LENGTH).map((x) => (x >= 32 && x < 127 ? x : 32))).trimEnd();
export const setSoundName = (d, c, text) => { const t = String(text).padEnd(NAME_LENGTH); for (let i = 0; i < NAME_LENGTH; i++) d[CHANNEL * c + NAME + i] = t.charCodeAt(i) & 127; return d; };
const at = (c, k) => CHANNEL * c + SETTINGS.find((s) => s[1] === k)[0];
export const read = (d, c, k) => { const v = d[at(c, k)]; return SETTINGS.find((s) => s[1] === k)[5].signed && v > 127 ? v - 256 : v; };
export const write = (d, c, k, v) => { d[at(c, k)] = v & 255; return d; };
export const soundText = (d, c) => `${soundName(d, c) || '?'} ${read(d, c, 'number')}`;
/** What stands for a name in lists: a program has none, so its sounds. */
export const programWord = (d) => upTo(CHANNELS).map((c) => soundText(d, c).replace(' ', '')).join(' ');

/** What the unit's own "reset selected channel" sets; the sounds of a new program are ours to choose. */
const RESET = { volume: 50, bendDecay: 30, eDecay: 20, lRate: 20, chan: 1, high: 127 };
export const CODES = ['BDR', 'SNA', 'LOT', 'LOT', 'CYM', 'PER', 'HIT', 'PER'];
export function initProgram() {
  const d = new Uint8Array(PROGRAM);
  for (let c = 0; c < CHANNELS; c++) { for (const [k, v] of Object.entries(RESET)) write(d, c, k, v); setSoundName(d, c, CODES[c]); write(d, c, 'number', 1); write(d, c, 'input', c); }
  return d;
}
/** Channel `from` onto channel `to`; sound: with its sound and trigger input, midi: with its MIDI settings. */
export function copyChannel(d, from, to, { sound = true, midi = true } = {}) {
  const out = Uint8Array.from(d);
  for (let i = 0; i < CHANNEL; i++) if ((sound || i < 32 || i > 37) && (midi || i < 38)) out[CHANNEL * to + i] = d[CHANNEL * from + i];
  return out;
}

// ------------------------------------------------------------------ global settings and the chain
const tableGroup = (t) => `TK${t}`;
export const GLOBAL_PARAMS = [
  { key: 'audio', offset: 106, section: 'audio', group: 'Audio trigger', label: 'Audio trigger mode', ...OFF_ON, help: 'ON: the inputs take audio signals; Threshold and Mask time count' },
  ...upTo(8).flatMap((n) => [
    { key: `threshold${n + 1}`, offset: 90 + n, section: 'audio', group: 'Trigger inputs', label: 'Threshold', ...plain(255, { help: `Input ${n + 1}: weaker signals do not trigger` }) },
    { key: `mask${n + 1}`, offset: 98 + n, section: 'audio', group: 'Trigger inputs', label: 'Mask time', ...plain(255, { help: `Input ${n + 1}: how long no second hit is taken` }) },
  ]),
  ...upTo(TABLES).flatMap((t) => upTo(POINTS).map((i) => ({
    key: `t${t}.${i + 1}`, offset: POINTS * t + i, section: 'tables', group: tableGroup(t), label: `Step ${i + 1}`, ...plain(255, { format: (v) => (v ? String(v) : 'OFF') }),
    ...(i ? {} : { help: 'Not shown on the unit; it is OFF again after switching on' }),
  }))),
];
export const GLOBAL_LAYOUT = [{ group: 'Audio trigger' }, { group: 'Trigger inputs', rows: upTo(8).map((n) => ({ label: `Input ${n + 1}`, keys: [`threshold${n + 1}`, `mask${n + 1}`] })) }, ...upTo(TABLES).map((t) => ({ group: tableGroup(t) }))];
export const TABLE_INFO = Object.fromEntries(upTo(TABLES).map((t) => [tableGroup(t), { note: 'Output for nine strengths of a hit, softest first', steps: { lanes: { '': 'Output' } } }]));
/** Straight lines from soft to hard, the later tables steeper: ours, not the unit's. */
export const initGlobal = () => { const d = new Uint8Array(GLOBAL); for (let t = 0; t < TABLES; t++) for (let i = 1; i < POINTS; i++) d[POINTS * t + i] = Math.round(255 * (i / 8) ** (1 + t / 4)); for (let n = 0; n < 8; n++) { d[90 + n] = 40; d[98 + n] = 20; } return d; };

export const CHAIN_PARAMS = upTo(STEPS).map((i) => ({ key: `s${i + 1}`, offset: i, section: `q${i >> 5}`, group: `Chain steps ${(i >> 5) * 32 + 1}-${(i >> 5) * 32 + 32}`, label: String(i + 1), control: 'list', ...programList({ object: 'program', count: PROGRAMS, label: three }) }));
export const CHAIN_SECTIONS = upTo(4).map((q) => ({ key: `q${q}`, label: `${q * 32 + 1}-${q * 32 + 32}` }));
export const initChain = () => Uint8Array.from(upTo(STEPS));

// ------------------------------------------------------------------ the common format
const FAMILY = 'dynacord-addone', OWN_PITCH = 63;
/** Semitones of a Pitch value, as the unit computes them, and back. */
export const semitones = (v) => Math.sign(v) * (Math.abs(v) <= 20 ? Math.abs(v) / 4 : 5 + (Math.abs(v) - 20) / 2);
export const pitchOf = (s) => clamp(Math.sign(s) * (Math.abs(s) <= 5 ? Math.abs(s) * 4 : 20 + (Math.abs(s) - 5) * 2), -99, 99);
// [name of the unit, words, key when the channel plays on many], tried in order
const KINDS = [['BDR', /kick|kik|bass ?dr|\bbd|\bbdr/i, 36], ['SNA', /snare|snr|\bsna|\bsd|rim|stick|clap/i, 38], ['CYM', /cym|crash|ride|china|splash|hat|\bhh/i, 49], ['LOT', /tom|\blot/i, 45], ['PER', /./, 56]];
const kindOf = (t) => KINDS.find(([, w]) => w.test(t));

export function toCommon(d) {
  const notes = new Map();
  for (let c = 0; c < CHANNELS; c++) {
    const lo = read(d, c, 'low'), hi = read(d, c, 'high'), name = soundText(d, c), keys = [];
    if (hi - lo < 25) for (let n = lo; n <= hi; n++) keys.push(n);
    else { let n = kindOf(name)[2]; while (notes.has(n)) n += 1; keys.push(n); } // plays on (nearly) every key, so by its pad: a usual key for it
    for (const n of keys) {
      if (notes.has(n)) continue; // (channels on one key: the first)
      const s = semitones(read(d, c, 'pitch')) + (read(d, c, 'keyPitch') && hi - lo < 25 ? n - OWN_PITCH : 0), coarse = Math.round(s);
      notes.set(n, { note: n, name, sound: name, level: read(d, c, 'volume') / 50, pan: read(d, c, 'pan') / 10, coarse, fine: Math.round(100 * (s - coarse)) });
    }
  }
  return { model: COMMON_MODEL, kind: 'rhythm', name: '', notes: [...notes.values()].sort((a, b) => a.note - b.note), extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) } };
}
export function fromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (mine?.length === PROGRAM) { r.mapped.push('the whole program'); return { data: Uint8Array.from(mine), report: r }; }
  const d = Uint8Array.from(base?.length === PROGRAM ? base : initProgram());
  const all = (c?.notes || []).filter((n) => n?.note >= 0 && n.note <= 127 && (n.name || n.sound || n.label || n.wave)).map((n) => { const text = String(n.name || n.sound || n.label || n.wave); return { ...n, text, code: kindOf(`${text} ${n.sound || ''}`)[0] }; });
  // eight channels: a drum of every kind first, then the rest from the lowest key up
  const picked = [...KINDS.map(([code]) => all.find((n) => n.code === code)), ...all].filter((n, i, l) => n && l.indexOf(n) === i).slice(0, CHANNELS);
  picked.forEach((n, i) => {
    const own = /^([ -~]{3}) (\d{1,3})$/.exec(n.text), old = own && own[1] === own[1].toUpperCase();
    setSoundName(d, i, old ? own[1] : n.code); write(d, i, 'number', old ? Math.min(255, Number(own[2])) : 1);
    write(d, i, 'input', i); write(d, i, 'low', n.note); write(d, i, 'high', n.note); write(d, i, 'keyPitch', 0);
    write(d, i, 'volume', clamp((n.level ?? 0.8) * 50, 0, 50)); write(d, i, 'pan', clamp((typeof n.pan === 'number' ? n.pan : 0) * 10, -10, 10)); write(d, i, 'pitch', pitchOf((n.coarse || 0) + (n.fine || 0) / 100));
  });
  if (picked.length) { r.mapped.push('keys, volume, panning and pitch of each drum'); r.approximated.push('sounds by their kind, number 1: listen and choose'); }
  if (all.length > picked.length) r.dropped.push(`${all.length - picked.length} drum(s): a program has eight channels`);
  if (picked.some((n) => n.muteGroup)) r.dropped.push('mute groups');
  if (c?.name) r.dropped.push('the name (programs have numbers only)');
  return { data: d, report: tidy(r) };
}
