// Creative MB-10 MIDI Blaster (its program "GMX V1.0", 1992, read and run: tools/creative/mb10, docs/devices/creative-mb10.md).
// A General MIDI module without a display: SysEx is dropped and nothing is ever sent, so everything goes by controllers:
//   Bn 00 bank, Cn program   the sound: bank 0 GM, 8 (and 16) and 1-9 of programs 121-128 variations, 127 the MT-32 list; for drums a kit
//   Bn 07, 0B, 0A            volume, expression, pan (16 steps)
//   Bn 65 a, 64 b, 06 v      RPN 0 0 bend range 0-12; 0 1 fine tuning of the whole unit; 40h 0 what the channel is: 0 off, 1 sounds, 2 drums
//   Bn 7F / 7E, 41, 05       poly / mono, portamento (switches the channel to mono), its time;     Bn 7C 00  omni off
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { SOUNDS } from './creative-mb10-data.js';

const FAMILY = 'creative-mb10', CHANNELS = 16, REC = 10, TUNE = CHANNELS * REC, SIZE = TUNE + 1;
export const F = { mode: 0, bank: 1, prog: 2, kit: 3, volume: 4, expression: 5, pan: 6, bend: 7, play: 8, time: 9 };
export const KITS = [[0, 'Standard'], [8, 'Room'], [16, 'Power'], [40, 'Brush'], [48, 'Orchestra'], [56, 'SFX'], [127, 'CM-64']];
export const at = (i, f = 0) => i * REC + f;
const num3 = (n) => String(n + 1).padStart(3, '0'), lim = (v, a, b) => Math.max(a, Math.min(b, v)), signed = (v) => (v > 0 ? `+${v}` : String(v));
const code = (bank, prog) => (bank << 7) | prog;
const label = ([b, p, n]) => (b === 127 ? `MT-32 ${num3(p)} ${n}` : b ? `${num3(p)} bank ${b} ${n}` : `${num3(p)} ${n}`);
const LIST = [...SOUNDS].sort((a, b) => (a[0] === 127) - (b[0] === 127) || a[1] - b[1] || a[0] - b[0]).map((x) => [code(x[0], x[1]), label(x)]);
const KIT_LIST = KITS.map(([n, s]) => [n, `${num3(n)} ${s}`]);
const NAME = new Map(SOUNDS.map(([b, p, n]) => [code(b, p), n]));
const OFF = 0, SOUND = 1, DRUMS = 2;

const part = (i) => {
  const o = at(i);
  return [
    { key: 'mode', label: 'Plays', offset: o + F.mode, options: [[OFF, 'Off'], [SOUND, 'Sound'], [DRUMS, 'Drums']], noRandom: true, help: 'As it comes: drums on channel 10, sounds on the others' },
    { // a sound, or on a drum channel a kit
      key: 'sound', label: 'Sound', offset: o + F.bank, size: 3, min: 0, max: code(127, 127), options: LIST,
      get: (d) => (d[o] === DRUMS ? d[o + F.kit] : code(d[o + F.bank], d[o + F.prog])), set: (d, v) => { if (d[o] === DRUMS) d[o + F.kit] = v & 127; else { d[o + F.bank] = v >> 7; d[o + F.prog] = v & 127; } },
      dynamic: (d) => (d[o] === DRUMS ? { label: 'Drum kit', options: KIT_LIST } : {}),
    },
    { key: 'volume', label: 'Volume', offset: o + F.volume, help: 'CC 7' },
    { key: 'expression', label: 'Expression', offset: o + F.expression, help: 'CC 11: multiplied with the volume' },
    { key: 'pan', label: 'Pan', offset: o + F.pan, min: -64, max: 63, format: signed, get: (d) => d[o + F.pan] - 64, set: (d, v) => { d[o + F.pan] = v + 64; }, help: 'CC 10. It has 16 places from left to right' },
    { key: 'bend', label: 'Bend range', offset: o + F.bend, max: 12, help: 'In semitones' },
    { key: 'play', label: 'Notes', offset: o + F.play, options: [[0, 'Poly'], [1, 'Mono'], [2, 'Mono, portamento']], dynamic: (d) => ({ hidden: d[o] !== SOUND }) },
    { key: 'time', label: 'Portamento time', offset: o + F.time, dynamic: (d) => ({ hidden: d[o] !== SOUND || d[o + F.play] !== 2 }), help: 'CC 5' },
  ].map((p) => ({ ...p, what: p.key, key: `${p.key}${i + 1}`, ch: i, size: p.size ?? 1, min: p.min ?? 0, max: p.max ?? (p.options ? Math.max(...p.options.map((x) => x[0])) : 127), group: 'Channel', section: `ch${i + 1}` }));
};
export const PARAMS = [
  { key: 'tune', what: 'tune', label: 'Fine tuning', group: 'MB-10', section: 'main', offset: TUNE, size: 1, min: -64, max: 63, get: (d) => d[TUNE] - 64, set: (d, v) => { d[TUNE] = v + 64; }, format: (v) => `${signed(Math.round((v * 100) / 64))} cents`, help: 'The whole MB-10, up to about a semitone' },
  ...Array.from({ length: CHANNELS }, (_, i) => part(i)).flat(),
];
/** As it is after power on. */
export function init() {
  const d = new Uint8Array(SIZE); d[TUNE] = 64;
  for (let i = 0; i < CHANNELS; i++) { d[at(i, F.mode)] = i === 9 ? DRUMS : SOUND; d[at(i, F.volume)] = 100; d[at(i, F.expression)] = 127; d[at(i, F.pan)] = 64; d[at(i, F.bend)] = 2; d[at(i, F.time)] = 63; }
  return d;
}

// ------------------------------------------------------------------ messages
const cc = (i, n, v) => [0xb0 | i, n, v];
const rpn = (i, hi, lo, v) => [cc(i, 101, hi), cc(i, 100, lo), cc(i, 6, v), cc(i, 101, 127), cc(i, 100, 127)];
const soundMsgs = (i, d) => { const o = at(i); return d[o] === DRUMS ? [[0xc0 | i, d[o + F.kit]]] : [cc(i, 0, d[o + F.bank]), [0xc0 | i, d[o + F.prog]]]; };
const playMsgs = (i, d) => { const o = at(i); return d[o + F.play] === 2 ? [cc(i, 5, d[o + F.time]), cc(i, 65, 127)] : [cc(i, 65, 0), cc(i, d[o + F.play] ? 126 : 127, 0)]; };
/** The messages of one setting. */
export function paramMsgs(p, d) {
  const i = p.ch, o = at(i ?? 0);
  switch (p.what) {
    case 'tune': return rpn(0, 0, 1, d[TUNE]);
    case 'mode': return [...rpn(i, 0x40, 0, d[o]), ...(d[o] ? [...soundMsgs(i, d), ...(d[o] === SOUND ? playMsgs(i, d) : [])] : [])]; // the change itself chooses sound 1 or the standard kit
    case 'sound': return soundMsgs(i, d);
    case 'volume': return [cc(i, 7, d[o + F.volume])];
    case 'expression': return [cc(i, 11, d[o + F.expression])];
    case 'pan': return [cc(i, 10, d[o + F.pan])];
    case 'bend': return rpn(i, 0, 0, d[o + F.bend]);
    case 'play': case 'time': return playMsgs(i, d);
    default: return [];
  }
}
const WHOLE = ['mode', 'volume', 'expression', 'pan', 'bend'];
export const partMsgs = (i, d) => PARAMS.filter((p) => p.ch === i && WHOLE.includes(p.what)).flatMap((p) => paramMsgs(p, d));
export const allMsgs = (d) => [cc(0, 124, 0), ...Array.from({ length: CHANNELS }, (_, i) => partMsgs(i, d)).flat(), ...paramMsgs(PARAMS[0], d)];

// ------------------------------------------------------------------ Head Library
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const BY_NAME = new Map([...SOUNDS].reverse().map(([b, p, n]) => [norm(n), [b, p]])); // the General MIDI one wins
export function toCommon(d) {
  const parts = Array.from({ length: CHANNELS }, (_, i) => {
    const o = at(i), rhythm = d[o] === DRUMS;
    return { label: `Channel ${i + 1}`, on: d[o] !== OFF, channel: i, rhythm, name: rhythm ? KITS.find(([n]) => n === d[o + F.kit])?.[1] ?? '' : NAME.get(code(d[o + F.bank], d[o + F.prog])) ?? '', program: rhythm ? { number: d[o + F.kit] } : { bank: d[o + F.bank], number: d[o + F.prog] }, level: (d[o + F.volume] * d[o + F.expression]) / (127 * 127), pan: (d[o + F.pan] - 64) / 64 };
  });
  return { model: COMMON_MODEL, kind: 'performance', name: '', keyMode: 'multi', parts, extra: { family: FAMILY, model: FAMILY, data: toBase64(d), match: hashBytes(d) } };
}
export function fromCommon(c, base) {
  const d = Uint8Array.from(base?.length === SIZE ? base : init()), r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.data) { r.mapped.push('all settings (same model)'); return { data: fromBase64(c.extra.data), report: r }; }
  (c?.parts || []).forEach((p, k) => {
    if (!p) return;
    const i = Number.isInteger(p.channel) ? p.channel : k, o = at(i);
    if (i < 0 || i >= CHANNELS) { r.dropped.push(`Part ${k + 1}: the MB-10 has 16 channels`); return; }
    if (p.on === false) { d[o] = OFF; r.mapped.push(`channel ${i + 1} off`); return; }
    d[o] = p.rhythm ? DRUMS : SOUND;
    const kit = p.rhythm && KITS.find(([, n]) => norm(p.name).startsWith(norm(n))), sound = !p.rhythm && BY_NAME.get(norm(p.name));
    if (kit) d[o + F.kit] = kit[0]; else if (sound) [d[o + F.bank], d[o + F.prog]] = sound; else r.dropped.push(`channel ${i + 1}: the sound ${p.name || ''}`.trimEnd());
    if (Number.isFinite(p.level)) { d[o + F.volume] = Math.round(lim(p.level, 0, 1) * 127); d[o + F.expression] = 127; }
    if (Number.isFinite(p.pan)) d[o + F.pan] = Math.round(lim(p.pan, -1, 63 / 64) * 64) + 64;
    r.mapped.push(`channel ${i + 1}: volume, pan${kit || sound ? ', sound' : ''}`);
  });
  return { data: d, report: tidy(r) };
}

const mix = {
  key: 'channels', page: 'Channels', icon: '⇶', label: 'Channels', size: SIZE, cols: 3, init, params: PARAMS, name: () => '', generator: false,
  sections: [{ key: 'all', label: 'All channels' }, { key: 'main', label: 'Tuning' }, ...Array.from({ length: CHANNELS }, (_, i) => ({ key: `ch${i + 1}`, label: `Channel ${i + 1}` }))],
  multi: {
    tab: 'all', label: 'Channels', count: CHANNELS, section: (i) => `ch${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, drumPart: (i, d) => d[at(i)] === DRUMS,
    columns: [
      { label: 'Plays', params: ['Plays'] }, { label: 'Sound', params: ['Sound'], role: 'patch' }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' },
      { label: 'Bend range', params: ['Bend range'] },
    ],
  },
  note: 'The MB-10 sends nothing back: the page starts from its values at power on and shows what was last sent from here. Its sounds cannot be edited.',
  sendParam: (p, _v, d) => paramMsgs(p, d),
  sendAll: { label: 'Send all', title: 'Send all 16 channels and the tuning. Sounding notes stop', build: allMsgs },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ demo mode
export function simulate() {
  const st = { data: init(), rpn: Array.from({ length: CHANNELS }, () => [255, 255]), porta: new Array(CHANNELS).fill(false), mono: new Array(CHANNELS).fill(false) };
  const play = (i) => { st.data[at(i, F.play)] = st.mono[i] ? (st.porta[i] ? 2 : 1) : 0; };
  return {
    state: st,
    handle(b) {
      const d = st.data, i = b[0] & 15, o = at(i), s = b[0] & 0xf0;
      if (s === 0xc0) { if (d[o] === DRUMS) d[o + F.kit] = b[1]; else if (d[o]) { d[o + F.prog] = b[1]; d[o + F.bank] = st.bank?.[i] ?? 0; } return []; }
      if (s !== 0xb0) return [];
      const [, n, v] = b, r = st.rpn[i];
      if (n === 0) (st.bank ??= [])[i] = v;
      else if (n === 7) d[o + F.volume] = v; else if (n === 11) d[o + F.expression] = v; else if (n === 10) d[o + F.pan] = v;
      else if (n === 5) { d[o + F.time] = v; st.porta[i] = true; play(i); }
      else if (n === 65) { st.porta[i] = v > 63; if (v > 63) st.mono[i] = true; play(i); }
      else if (n === 126 || n === 127) { st.mono[i] = n === 126; play(i); }
      else if (n === 101) r[0] = v; else if (n === 100) r[1] = v; else if (n === 98) r[1] = 255; else if (n === 99) r[0] = 255;
      else if (n === 6 && r[0] === 0 && r[1] === 0) d[o + F.bend] = Math.min(12, v);
      else if (n === 6 && r[0] === 0 && r[1] === 1) d[TUNE] = v;
      else if (n === 6 && r[0] === 64 && r[1] === 0 && v < 3 && v !== d[o]) { d[o] = v; if (v === SOUND) d[o + F.prog] = d[o + F.bank] = 0; if (v === DRUMS) { d[o + F.kit] = 0; st.mono[i] = false; play(i); } }
      return [];
    },
  };
}

const def = {
  coverage: 'Every setting its program takes over MIDI: for each of the 16 channels sound, drum kit or off, volume, expression, pan, bend range, mono and portamento, and the fine tuning. It has no SysEx and sends nothing back; its sounds cannot be edited. Checked against its own program running in an emulator, not yet on a real MB-10.',
  deviceId: false, identity: false, noSysex: true,
  describe: () => null, simulate,
  objects: [mix],
  midiNotes: [
    'Notes with velocity, pitch bend, CC 1 modulation, CC 64 hold, CC 66 sostenuto, CC 67 soft, CC 120, 121, 123. Pressure is ignored.',
    'CC 121 resets the controllers of all 16 channels.',
    'CC 125 (omni on) sends every channel to channel 1; Send all switches it off.',
  ],
};
def._test = { simulate, allMsgs, toCommon, fromCommon };
export default def;
