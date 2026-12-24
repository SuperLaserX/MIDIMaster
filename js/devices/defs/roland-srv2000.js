// Roland SRV-2000 (1985 digital reverb, firmware v1.5 '851007): the editor from its EPROM (see
// docs/devices/roland-srv2000.md). MIDI IN and THRU only: the unit sends nothing, so the editor shows what it last sent.
// Every value's text is what the unit's display shows for it (roland-srv2000-fw.js, written by
// tools/roland/srv2000/srv2000_fw.mjs from the firmware run in an emulator); the messages are those its own MIDI parser
// takes (roland-srv2000-common.js):
//   APR 35h group 01 / 02   the Reverb / Non linear values of the current setting (with the mode flags); the unit then
//                           limits REV TIME to the REV SEL, and with Room simulate on sets the other Reverb values itself
//   PGR 34h                 01 recall memory 1-32, 02 write the current setting into memory 1-32
//   BLD 37h                 the program change map (program 0-127 -> memory 1-32)
//   control change 7Ch / 7Dh   omni off / on (for program changes only)
//   program change          recalls the memory the map gives (on the unit's channel, or any channel with omni on)
// SysEx is taken on the unit's MIDI channel only (set on its MIDI page). APR and recalls are ignored while the unit is in
// Copy mode or its Infinite footswitch is on; program changes too.

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { programList } from '../generic/program-list.js';
import { FIRMWARE, TEXTS, RT_LIMITS, ROOM, STANDARD, PRESET_NAMES, PRESETS } from './roland-srv2000-fw.js';
import { findBytes, firmwarePresets, unpackDiffs, withFirmware } from './firmware-presets.js';
import * as M from './roland-srv2000-common.js';

export { FIRMWARE, TEXTS, RT_LIMITS, ROOM, STANDARD, PRESET_NAMES };
const { O, SIZE, MEMORIES } = M;
const FAMILY = 'roland-srv2000';
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const range = (a, b, step = 1) => { const out = []; for (let v = a; v <= b; v += step) out.push(v); return out; };

// ------------------------------------------------------------------ the display's texts
/** The unit's text for value v of a TEXTS list ("- 9" shows as "-9": the display's blank tens cell left out). */
export function text(list, v) {
  const t = TEXTS[list];
  const s = t?.texts[v - t.lo];
  return s ? s.replace(/ +/g, '') : String(v);
}
const optionsOf = (list, values) => values.map((v) => [v, text(list, v)]);
const all = (list) => { const t = TEXTS[list]; return range(t.lo, t.lo + t.texts.length - 1).filter((v) => t.texts[v - t.lo]); };
// REV TIME: the panel steps 0.1 s up to 9.9 s, then whole seconds (the display shows 10-99); a value between whole
// seconds (from a message) keeps its tenth inside the unit, shown here after the display's text
export const RT_STEPS = [...range(1, 99), ...range(100, 990, 10)];
export function rtText(v) {
  const t = text('rt', v);
  return v >= 100 && v % 10 ? `${t} (${(v / 10).toFixed(1)} inside)` : t;
}
const rtOptions = (values, v) => {
  const list = values.includes(v) || !(v >= -9 && v <= 990 && v) ? values : [...values, v].sort((a, b) => a - b);
  return list.map((x) => [x, rtText(x)]);
};
export const selText = (s) => text('sel', s);
const limitsOf = (sel) => RT_LIMITS[Math.min(15, Math.max(1, sel)) - 1];

// ------------------------------------------------------------------ the setting (the 'effect' object)
const v = (d, k) => M.value(d, k);
const room = (d) => (d[O.flags] & M.ROOM) !== 0;
const nonlinear = (d) => (d[O.flags] & M.NONLINEAR) !== 0;
/** What the unit does to its Reverb values after an APR or a REV SEL change: Room simulate's set, else REV TIME in limits. */
export function settle(d) {
  const sel = v(d, 'rSel');
  if (room(d)) for (const [k, x] of Object.entries(ROOM[sel - 1])) M.setValue(d, k, x);
  const [lo, hi] = limitsOf(sel);
  const rt = v(d, 'rRt');
  if (rt < lo || rt > hi) M.setValue(d, 'rRt', Math.min(hi, Math.max(lo, rt)));
  return d;
}
const ROOM_KEYS = new Set(Object.keys(ROOM[0]));

function param(key, label, list, extra = {}) {
  const k = key;
  const section = k[0] === 'n' ? 'nonlinear' : 'reverb';
  const p = { key, label, offset: O[key], section, sendKey: k[0] === 'n' ? 'apr2' : 'apr1', ...extra };
  if (list && !p.options) p.options = optionsOf(list, extra.values || all(list));
  delete p.values;
  if (/B$/.test(key)) p.signed = true;
  if (k[0] === 'r' && ROOM_KEYS.has(k) && !p.dynamic) {
    p.dynamic = (d) => (room(d) ? { readOnly: true, help: `${p.help || label}. Room simulate is on: the unit sets this from REV SEL` } : {});
  }
  return p;
}
const Q = 'q';
const params = [
  { key: 'mode', label: 'Mode', group: 'Mode', offset: O.flags, bits: 1, options: [[0, 'Reverb'], [1, 'Non linear']], sendKey: 'mode',
    help: 'REVERB/NON LINEAR button: which half of the setting the unit plays (the other half is kept)' },
  param('room', 'ROOM SIMULATE', null, { group: 'Reverb', offset: O.flags, shift: 1, bits: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch',
    help: 'ROOM SIMULATE button: the unit sets PRE DELAY, REV TIME, HF DAMP, the EQ and the further levels to suit REV SEL',
    after: (d) => { settle(d); } }),
  param('rSel', 'REV SEL', 'sel', { group: 'Reverb', help: 'The reverb type: R rooms, H halls, P plates (each with its REV TIME range)', after: (d) => { settle(d); } }),
  param('rPd', 'PRE DELAY (ms)', 'pd', {
    group: 'Reverb', help: 'PRE DELAY: 0-160 ms on the panel; a MIDI data byte carries 0-127',
    dynamic: (d) => {
      const x = v(d, 'rPd');
      const options = x > 127 ? [...optionsOf('pd', all('pd')), [x, `${x} (sent as 127)`]] : undefined;
      return { ...(options ? { options } : {}), ...(room(d) ? { readOnly: true } : {}) };
    },
  }),
  param('rRt', 'REV TIME (s)', null, {
    group: 'Reverb', size: 2, options: rtOptions(RT_STEPS, 30),
    dynamic: (d) => {
      const sel = v(d, 'rSel');
      const [lo, hi] = limitsOf(sel);
      return { options: rtOptions(RT_STEPS.filter((x) => x >= lo && x <= hi), v(d, 'rRt')), readOnly: room(d), help: `REV TIME: ${rtText(lo)}-${rtText(hi)} s with ${selText(sel)}` };
    },
  }),
  param('rHf', 'HF DAMP', 'hf', { group: 'Reverb', help: 'How fast the highs die away, as a part of REV TIME' }),
  param('rOut', 'OUTPUT', 'out', { group: 'Reverb', help: 'The reverb\'s output level' }),
  param('rHiQ', 'HI Q', Q, { group: 'Reverb EQ' }), param('rHiF', 'HI FREQ (kHz)', 'hiF', { group: 'Reverb EQ' }),
  param('rHiB', 'HI BOOST/CUT (dB)', 'boost', { group: 'Reverb EQ' }),
  param('rMidQ', 'MID Q', Q, { group: 'Reverb EQ' }), param('rMidF', 'MID FREQ (kHz)', 'midF', { group: 'Reverb EQ' }),
  param('rMidB', 'MID BOOST/CUT (dB)', 'boost', { group: 'Reverb EQ' }),
  param('rLowF', 'LOW FREQ (kHz)', 'lowF', { group: 'Reverb EQ', help: 'LOW is a shelf: its cutoff frequency' }),
  param('rLowB', 'LOW BOOST/CUT (dB)', 'boost', { group: 'Reverb EQ' }),
  ...[['rRd', 'RD', 'Reverberation density'], ['rA', 'A', 'Attack gain'], ['rAt', 'AT', 'Attack time'], ['rEd', 'ED', 'Density of the early reflections'], ['rLvl', 'LEVEL', 'Early reflections level']]
    .map(([k, l, h]) => param(k, l, k === 'rLvl' ? 'out' : 'digit', { group: 'Further level', help: h })),
  param('nPd', 'PRE DELAY (ms)', 'nPd', { group: 'Non linear' }),
  param('nRt', 'REV TIME (s)', null, {
    group: 'Non linear', size: 2, signed: true, options: rtOptions([...range(-9, -1), ...RT_STEPS], 25),
    dynamic: (d) => ({ options: rtOptions([...range(-9, -1), ...RT_STEPS], v(d, 'nRt')) }),
    help: 'REV TIME: -.9 to -.1 plays the gate backwards (inverse), 0.1-99 s forwards',
  }),
  param('nGate', 'GATE TIME (ms)', 'gate', { group: 'Non linear', size: 2 }),
  param('nOut', 'OUTPUT', 'out', { group: 'Non linear' }),
  param('nHiQ', 'HI Q', Q, { group: 'Non linear EQ' }), param('nHiF', 'HI FREQ (kHz)', 'hiF', { group: 'Non linear EQ' }),
  param('nHiB', 'HI BOOST/CUT (dB)', 'boost', { group: 'Non linear EQ' }),
  param('nMidQ', 'MID Q', Q, { group: 'Non linear EQ' }), param('nMidF', 'MID FREQ (kHz)', 'midF', { group: 'Non linear EQ' }),
  param('nMidB', 'MID BOOST/CUT (dB)', 'boost', { group: 'Non linear EQ' }),
  param('nLowF', 'LOW FREQ (kHz)', 'lowF', { group: 'Non linear EQ', help: 'LOW is a shelf: its cutoff frequency' }),
  param('nLowB', 'LOW BOOST/CUT (dB)', 'boost', { group: 'Non linear EQ' }),
];

const eqOf = (x) => ({
  hz: (_v, _key, t) => parseFloat(t) * 1000,
  bands: [
    { type: 'lowshelf', freq: `${x}LowF`, gain: `${x}LowB`, label: 'LOW' },
    { type: 'peak', freq: `${x}MidF`, gain: `${x}MidB`, q: `${x}MidQ`, label: 'MID' },
    { type: 'peak', freq: `${x}HiF`, gain: `${x}HiB`, q: `${x}HiQ`, label: 'HI' },
  ],
});

/** A name for a setting (the SRV-2000 names nothing): the mode's main values as the display shows them. */
export function nameOf(d) {
  if (nonlinear(d)) return `NON LIN ${rtText(v(d, 'nRt'))} ${text('gate', v(d, 'nGate'))}ms`;
  return `${selText(v(d, 'rSel'))} ${rtText(v(d, 'rRt'))}s${room(d) ? ' ROOM' : ''}`;
}
// The unit has no MIDI OUT: its 16 settings are here for "Preset…", from the user's own firmware when it was opened. In the ROM
// they follow the table of what Room simulate sets, in the unit's memory format.
const COUNT = PRESET_NAMES.length;
function roomBytes(r) {
  const d = M.initial(); for (const [k, x] of Object.entries(r)) M.setValue(d, k, x);
  const m = M.toMemory(d); return [1, 2, 3, 4, 7, 10, 13, 6, 9, 12, 8, 11, 15, 16, 17, 18, 19].map((i) => m[i]);
}
export const firmware = firmwarePresets({
  id: FAMILY, unit: 'SRV-2000', what: 'preset settings', file: 'its program EPROM (32 KB, or the two of 16 KB)', size: SIZE * COUNT, shipped: () => unpackDiffs(PRESETS, COUNT, M.initial()),
  find: (b) => {
    const rooms = Uint8Array.from(ROOM.flatMap(roomBytes)), at = findBytes(b, rooms) + rooms.length;
    if (at < rooms.length || at + SIZE * COUNT > b.length) return null;
    return b.slice(at, at + SIZE * COUNT);
  },
  needed: (w) => Uint8Array.from(range(0, COUNT - 1).flatMap((i) => Array.from(M.fromMemory(w.subarray(SIZE * i, SIZE * (i + 1)))))),
});
export const preset = (i) => firmware.tables().slice(SIZE * i, SIZE * (i + 1));

// ------------------------------------------------------------------ the translator
const khz = (list, x) => parseFloat(text(list, x)) * 1000;
const nearestIndex = (list, hz) => all(list).reduce((a, x) => (Math.abs(Math.log(khz(list, x) / hz)) < Math.abs(Math.log(khz(list, a) / hz)) ? x : a));
function eqCommon(d, x) {
  return {
    type: 'SRV-2000 3-band EQ',
    bands: [
      { name: 'LOW', kind: 'lowshelf', hz: khz('lowF', v(d, `${x}LowF`)), gain: v(d, `${x}LowB`) },
      { name: 'MID', kind: 'peak', hz: khz('midF', v(d, `${x}MidF`)), gain: v(d, `${x}MidB`), q: v(d, `${x}MidQ`) / 10 },
      { name: 'HI', kind: 'peak', hz: khz('hiF', v(d, `${x}HiF`)), gain: v(d, `${x}HiB`), q: v(d, `${x}HiQ`) / 10 },
    ],
  };
}
const u = (x, max) => Math.max(0, Math.min(1, x / max));
function toCommon(d) {
  const nl = nonlinear(d);
  const reverb = nl
    ? { type: v(d, 'nRt') < 0 ? 'NON LINEAR (INVERSE)' : 'NON LINEAR', seconds: v(d, 'nRt') / 10, time: u(Math.abs(v(d, 'nRt')) / 10, 25), gateMs: v(d, 'nGate'),
      preDelayMs: v(d, 'nPd'), preDelay: u(v(d, 'nPd'), 160), level: u(v(d, 'nOut'), 99) }
    : { type: selText(v(d, 'rSel')), seconds: v(d, 'rRt') / 10, time: u(v(d, 'rRt') / 10, 25), preDelayMs: v(d, 'rPd'), preDelay: u(v(d, 'rPd'), 160),
      damping: v(d, 'rHf') / 100, level: u(v(d, 'rOut'), 99), roomSimulate: room(d) };
  return { model: 1, kind: 'effect', name: nameOf(d), effects: { reverb, eq: eqCommon(d, nl ? 'n' : 'r') },
    extra: { family: FAMILY, model: 'SRV-2000', mode: nl ? 'Non linear' : 'Reverb', data: Array.from(d.slice(0, SIZE)), match: hashBytes(d.slice(0, SIZE)) } };
}
const nearestOf = (values, want) => values.reduce((a, x) => (Math.abs(x - want) < Math.abs(a - want) ? x : a));
/** Values within their ranges (what the unit would make of them). */
export function fit(d) {
  const out = Uint8Array.from(d);
  out[O.flags] &= 3;
  if (M.value(out, 'rSel') < 1 || M.value(out, 'rSel') > 15) M.setValue(out, 'rSel', nearestOf(range(1, 15), M.value(out, 'rSel')));
  for (const p of params) {
    if (p.key === 'mode' || p.key === 'room' || p.key === 'rSel') continue;
    const x = M.value(out, p.key);
    const opts = p.key === 'rRt' ? range(1, 990) : p.key === 'nRt' ? [...range(-9, -1), ...range(1, 990)] : p.key === 'rPd' ? range(0, 160) : p.options.map(([y]) => y);
    if (!opts.includes(x)) M.setValue(out, p.key, nearestOf(opts, x));
  }
  return settle(out);
}
function fromCommon(c, base) {
  const r = emptyReport();
  const x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) {
    const d = fit(Uint8Array.from(x.data, (y) => y & 0xff));
    r.mapped.push(`Setting (exact, ${x.mode || 'SRV-2000'})`);
    return { data: d, report: tidy(r) };
  }
  const d = Uint8Array.from(base?.length === SIZE ? base : M.initial());
  const fx = c?.effects || {};
  const rv = fx.reverb;
  const secs = (e) => (Number.isFinite(e?.seconds) ? e.seconds : Number.isFinite(e?.time) ? e.time * 25 : null);
  const pdOf = (e) => (Number.isFinite(e?.preDelayMs) ? e.preDelayMs : Number.isFinite(e?.preDelay) ? e.preDelay * 160 : null);
  if (rv && (rv.level ?? 1) > 0) {
    const t = String(rv.type || '');
    const s = secs(rv);
    const pd = pdOf(rv);
    if (/non ?lin|gate|inverse|reverse/i.test(t)) {
      d[O.flags] = M.NONLINEAR;
      if (s !== null) {
        const inv = /inverse|reverse/i.test(t) || s < 0;
        M.setValue(d, 'nRt', inv ? -Math.max(1, Math.min(9, Math.round(Math.abs(s) * 10))) : nearestOf(RT_STEPS, Math.abs(s) * 10));
      }
      if (Number.isFinite(rv.gateMs)) M.setValue(d, 'nGate', Math.max(10, Math.min(450, Math.round(rv.gateMs))));
      if (pd !== null) M.setValue(d, 'nPd', Math.max(0, Math.min(120, Math.round(pd))));
      if (Number.isFinite(rv.level)) M.setValue(d, 'nOut', Math.round(rv.level * 99));
      r.approximated.push(`Reverb as Non linear (${t || 'gate'}): REV TIME, GATE TIME, PRE DELAY, OUTPUT`);
    } else {
      d[O.flags] = 0;
      const sel = /plate/i.test(t) ? 15 : /hall/i.test(t) ? 13 : /chamber|room/i.test(t) ? 8 : v(d, 'rSel');
      M.setValue(d, 'rSel', sel);
      if (s !== null) { const [lo, hi] = limitsOf(sel); M.setValue(d, 'rRt', nearestOf(RT_STEPS.filter((y) => y >= lo && y <= hi), s * 10)); }
      if (pd !== null) M.setValue(d, 'rPd', Math.max(0, Math.min(127, Math.round(pd))));
      if (Number.isFinite(rv.damping)) M.setValue(d, 'rHf', Math.max(5, Math.min(100, Math.round(rv.damping * 100))));
      if (Number.isFinite(rv.level)) M.setValue(d, 'rOut', Math.round(rv.level * 99));
      r.approximated.push(`Reverb (${t || 'reverb'}) as REV SEL ${selText(sel)}: REV TIME, PRE DELAY, HF DAMP, OUTPUT`);
    }
  } else r.dropped.push('No reverb in the source: the setting keeps its reverb');
  const bands = fx.eq?.bands;
  if (Array.isArray(bands) && bands.length) {
    const pre = nonlinear(d) ? 'n' : 'r';
    const ok = bands.filter((b) => Number.isFinite(b?.hz) && b.hz > 0 && Number.isFinite(b?.gain));
    const pick = (name, hz) => ok.find((b) => String(b.name || '').toUpperCase() === name) || (ok.length ? ok.reduce((a, b) => (Math.abs(Math.log(b.hz / hz)) < Math.abs(Math.log(a.hz / hz)) ? b : a)) : null);
    for (const [name, list, hz] of [['LOW', 'lowF', 300], ['MID', 'midF', 1000], ['HI', 'hiF', 5000]]) {
      const b = pick(name, hz);
      if (!b) continue;
      const k = name === 'LOW' ? 'Low' : name === 'MID' ? 'Mid' : 'Hi';
      M.setValue(d, `${pre}${k}F`, nearestIndex(list, b.hz));
      M.setValue(d, `${pre}${k}B`, Math.max(-24, Math.min(12, Math.round(b.gain))));
      if (k !== 'Low' && Number.isFinite(b.q)) M.setValue(d, `${pre}${k}Q`, Math.max(2, Math.min(90, Math.round(b.q * 10))));
    }
    if (ok.length) r.approximated.push('EQ: each band from the source band of its name, else the nearest by frequency');
  }
  for (const k of Object.keys(fx)) if (k !== 'reverb' && k !== 'eq') r.dropped.push(`Effect ${k}`);
  return { data: fit(d), report: tidy(r) };
}

// ------------------------------------------------------------------ the settings (program change map, omni)
const SYS = 129; // 0-127: the memory (0-31) each program change recalls; 128: omni (0 off, 1 on)
export const initSystem = () => Uint8Array.from([...range(0, 127).map((p) => p % MEMORIES), 0]);
const memoryLabel = (m) => String(m + 1);
const mapParams = range(0, 127).map((p) => ({
  key: `pc${p}`, label: `Program ${p}`, group: `Programs ${p - (p % 16)}-${p - (p % 16) + 15}`, offset: p, sendKey: `pc${p}`,
  ...programList({ object: 'effect', count: MEMORIES, label: memoryLabel }),
  help: `Program change ${p} recalls this memory`,
}));
const systemParams = [
  { key: 'omni', label: 'OMNI', group: 'MIDI', offset: 128, options: [[0, 'OFF'], [1, 'ON']], help: 'OMNI ON: program changes on any channel; SysEx always needs the unit\'s channel' },
  ...mapParams,
];

// ------------------------------------------------------------------ demo mode: the unit as its firmware acts (no replies)
const clampTo = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
// what the APR receive routines (E605 / E947) clamp each value to
const LIMITS = { rPd: [0, 160], rRt: [1, 990], rHf: [5, 100], rSel: [1, 15], rOut: [0, 99], rHiQ: [2, 90], rHiF: [40, 127], rMidQ: [2, 90], rMidF: [0, 127],
  rLowF: [0, 29], rRd: [0, 9], rA: [0, 9], rAt: [0, 9], rEd: [0, 9], rLvl: [0, 99], nPd: [0, 120], nRt: [-9, 990], nGate: [10, 450], nOut: [0, 99],
  nHiQ: [2, 90], nHiF: [40, 127], nMidQ: [2, 90], nMidF: [0, 127], nLowF: [0, 29] };
/** The unit's current setting after an APR's values (clamped as the firmware clamps them). */
export function receive(current, values) {
  const d = Uint8Array.from(current);
  d[O.flags] = values.flags;
  for (const [k, y] of Object.entries(values)) {
    if (k === 'flags') continue;
    let w = y;
    if (/B$/.test(k)) w = clampTo(y, -24, 12);
    else if (k === 'nRt' && y === 0) w = 1;
    else if (LIMITS[k]) w = clampTo(y, ...LIMITS[k]);
    M.setValue(d, k, w);
  }
  return settle(d);
}
/** Memory i of the demo unit: made up, the sizes in turn. */
function demoSetting(i) {
  const d = M.initial();
  M.setValue(d, 'rSel', 1 + (i * 4) % 15); M.setValue(d, 'rPd', (i * 7) % 60); M.setValue(d, 'rRt', 3 + (i * 5) % 40); if (i % 5 === 4) d[O.flags] = M.NONLINEAR;
  return fit(d);
}
export function simulate(o = {}) {
  const st = {
    channel: o.channel ?? 0, omni: 0, copy: false, infinite: false,
    current: M.initial(), memories: range(0, MEMORIES - 1).map(demoSetting), map: initSystem().slice(0, 128),
  };
  return {
    state: st,
    handle(b) {
      const s = b[0];
      if (s === 0xf0) {
        const m = M.parse(b);
        if (!m || m.ch !== st.channel) return [];
        if (m.kind === 'bld') { if (m.safe) m.map.forEach((x, i) => { st.map[m.first + i] = x > 0x1f ? 0 : x; }); }
        else if (m.kind === 'pgr') {
          if (m.valid && m.op === 2) st.memories[m.memory] = Uint8Array.from(st.current);
          else if (m.valid && !st.copy && !st.infinite) st.current = Uint8Array.from(st.memories[m.memory]);
        } else if (!st.copy && !st.infinite) st.current = receive(st.current, m.values);
        return [];
      }
      if ((s & 0xf0) === 0xb0 && (s & 15) === st.channel && b[2] === 0 && (b[1] === 0x7c || b[1] === 0x7d)) { st.omni = b[1] === 0x7d ? 1 : 0; return []; }
      if ((s & 0xf0) === 0xc0 && (st.omni || (s & 15) === st.channel) && !st.copy && !st.infinite) st.current = Uint8Array.from(st.memories[st.map[b[1] & 0x7f]]);
      return []; // the SRV-2000 has no MIDI OUT
    },
  };
}

// ------------------------------------------------------------------ messages by name, files
const isOwn = (raw) => !!M.parse(raw);
function describe(raw) {
  if (!raw?.length) return null;
  if ((raw[0] & 0xf0) === 0xb0 && (raw[1] === 0x7c || raw[1] === 0x7d) && raw[2] === 0) return `SRV-2000 OMNI ${raw[1] === 0x7d ? 'ON' : 'OFF'}`;
  const m = M.parse(raw);
  if (!m) return null;
  if (m.kind === 'pgr') return m.valid ? (m.op === 1 ? `SRV-2000 recall memory ${m.memory + 1}` : `SRV-2000 write the current setting into memory ${m.memory + 1}`) : 'SRV-2000 PGR (not taken: memory or operation out of range)';
  if (m.kind === 'bld') return `SRV-2000 program change map, programs ${m.first}-${m.first + m.map.length - 1}${m.safe ? '' : ' (past program 127: would overwrite memory 1)'}`;
  const x = m.values;
  if (m.kind === 'apr1') return `SRV-2000 Reverb values (APR 01${m.long ? '' : ', short'}): ${selText(x.rSel)} ${rtText(x.rRt)} s${x.flags & 1 ? ', mode Non linear' : ''}${x.flags & 2 ? ', Room simulate' : ''}`;
  return `SRV-2000 Non linear values (APR 02): REV TIME ${rtText(x.nRt)}, GATE ${x.nGate} ms${x.flags & 1 ? '' : ', mode Reverb'}`;
}
/** The setting APR messages leave in the unit, from `base` (null without an APR). */
export function fromMessages(msgs, base = M.initial()) {
  let d = null;
  for (const raw of msgs) {
    const m = M.parse(raw);
    if (m?.kind === 'apr1' || m?.kind === 'apr2') d = receive(d || base, m.values);
  }
  return d;
}
function libraryItems(msgs) {
  const items = [];
  let pending = [];
  let map = null;
  const flush = (label) => {
    if (!pending.length) return;
    const d = fromMessages(pending);
    if (d) items.push({ key: String(items.length), label: label || 'Current setting', name: nameOf(d), object: 'effect', data: d, msgs: pending });
    pending = [];
  };
  for (const raw of msgs) {
    const m = M.parse(raw);
    if (m?.kind === 'apr1' || m?.kind === 'apr2') pending.push(raw);
    else if (m?.kind === 'pgr' && m.op === 2 && m.valid) { pending.push(raw); flush(`Memory ${m.memory + 1}`); }
    else if (m?.kind === 'bld' && m.safe) {
      map = map || initSystem();
      m.map.forEach((x, i) => { map[m.first + i] = x > 0x1f ? 0 : x; });
      items.push({ key: String(items.length), label: 'Program change map', name: '', object: 'system', data: Uint8Array.from(map), msgs: [raw] });
    }
  }
  flush();
  return items;
}

// ------------------------------------------------------------------ connection: MIDI IN only
const CAN = ['sysex', 'cc', 'pc'];
function link({ output = '' } = {}) {
  return { key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: CAN, note: 'The SRV-2000 has MIDI IN and THRU only: the editor sends, nothing comes back.' };
}
const storeQuestion = (i) => `Write this setting into memory ${i + 1} of the SRV-2000? The editor sends it, then the unit writes it there at once, replacing what memory ${i + 1} holds (it cannot be read back first: the SRV-2000 has no MIDI OUT).`;

const effect = {
  key: 'effect', page: 'Reverb', icon: '◆', label: 'Reverb setting', size: SIZE, cols: 3,
  init: M.initial,
  params,
  sections: [{ key: 'reverb', label: 'Reverb' }, { key: 'nonlinear', label: 'Non linear' }],
  layout: [{ group: 'Mode' }, { group: 'Reverb' }, { group: 'Reverb EQ' }, { group: 'Further level' }, { group: 'Non linear' }, { group: 'Non linear EQ' }],
  groupInfo: {
    'Reverb EQ': { eq: eqOf('r') },
    'Non linear EQ': { eq: eqOf('n') },
    'Further level': { note: 'Played only when the unit was switched on holding WRITE and EQUALIZER (FT LEVEL); otherwise it plays the standard levels of the REV SEL.' },
  },
  note: (ctx) => {
    const d = ctx?.data?.effect;
    const sel = d ? Math.min(15, Math.max(1, v(d, 'rSel'))) : 1;
    const s = STANDARD[sel - 1];
    return `The SRV-2000 cannot send its setting back: this shows what the editor sent last. Each change is sent at once, on the unit's own MIDI channel. Standard further levels for ${selText(sel)}: RD ${s.rRd}, A ${s.rA}, AT ${s.rAt}, ED ${s.rEd}, LEVEL ${s.rLvl}. The unit ignores settings while in Copy mode or with Infinite on.`;
  },
  name: nameOf,
  category: () => 'none',
  patchKinds: ['effect'],
  sendParam: (p, _v, d, ctx) => (p.key[0] === 'n' ? M.apr2(chOf(ctx), d) : p.key === 'mode' ? M.aprOfMode(chOf(ctx), d) : M.apr1(chOf(ctx), d)),
  sendAll: { label: 'Send', title: 'Send the whole setting (Non linear and Reverb values) as the unit\'s current setting', build: (d, ctx) => M.both(chOf(ctx), d) },
  actions: [
    {
      label: 'Preset…', title: 'One of the 16 settings LOAD PRESET writes into memories 1-16 (WRITE + REVERB/NON LINEAR at power-on)',
      run: async (api) => {
        const pick = await api.form('Preset', [{ key: 'n', label: 'Preset', type: 'select', value: '0', options: PRESET_NAMES.map((n, i) => ({ value: String(i), label: `${i + 1} ${n}` })) }], 'Load');
        if (pick) api.setData(preset(Number(pick.n)));
      },
    },
  ],
  slots: {
    label: 'Memories', banks: [[0, 'Memories 1-32']], count: MEMORIES,
    slotLabel: (_b, i) => String(i + 1),
    note: 'Play recalls a memory; Store sends this setting and writes it there. The unit cannot send its memories, so their names are the editor\'s own, after a Store.',
    writable: () => true,
    name: nameOf,
    recall: (_b, i, ctx) => [M.recall(chOf(ctx), i)],
    store: (_b, i, ctx, d) => [...M.both(chOf(ctx), d), M.write(chOf(ctx), i)],
    storeQuestion: (_b, i) => storeQuestion(i),
  },
  toSyx: (d, ctx) => M.both(chOf(ctx), d).flat(),
  fromSyx: (msgs) => fromMessages(msgs),
  toCommon,
  fromCommon,
};

const system = {
  key: 'system', page: 'Settings', icon: '⚙', label: 'Settings', size: SYS, cols: 4,
  init: initSystem,
  params: systemParams,
  namesFrom: ['effect'],
  note: 'The program change map (BLD) and OMNI: each change is sent at once. The unit cannot send them back, so the map starts as the editor\'s own (program n to memory n + 1, again from memory 1 every 32 programs). The MIDI channel is set on the unit\'s MIDI page and must be the editor\'s channel.',
  sendParam: (p, x, _d, ctx) => (p.key === 'omni' ? M.omni(chOf(ctx), x) : M.bld(chOf(ctx), [x], p.offset)),
  sendAll: { label: 'Send', title: 'Send the whole map and OMNI', build: (d, ctx) => [M.bld(chOf(ctx), d.slice(0, 128)), M.omni(chOf(ctx), d[128])] },
  toSyx: (d, ctx) => M.bld(chOf(ctx), d.slice(0, 128)),
  fromSyx: (msgs) => {
    let d = null;
    for (const raw of msgs) {
      const m = M.parse(raw);
      if (m?.kind === 'bld' && m.safe) { d = d || initSystem(); m.map.forEach((x, i) => { d[m.first + i] = x > 0x1f ? 0 : x; }); }
    }
    return d;
  },
};

const def = {
  coverage: `Edits the SRV-2000's current setting (Reverb and Non linear values, EQ, Room simulate, further levels) with the texts its display shows, recalls and writes its 32 memories, loads its 16 LOAD PRESET settings and sets its program change map and OMNI. The SRV-2000 has no MIDI OUT: nothing is read back. Validated in an emulator of its OS (v${FIRMWARE.version}), not on hardware.`,
  // no def.sysex: SysEx goes on the unit's MIDI channel, there is no device ID
  minGap: 30,
  link,
  linkNeeds: { reply: 'a MIDI OUT, which the SRV-2000 does not have' },
  isOwn,
  recognise: (raw) => { const m = M.parse(raw); return m?.kind === 'apr1' || m?.kind === 'apr2' || m?.kind === 'bld'; },
  describe,
  libraryItems,
  simulate,
  objects: [effect, system],
  midiNotes: [
    'SysEx F0 41 <op> <channel - 1> 51 ... F7 (Roland, type 51h), taken on the unit\'s MIDI channel only (its MIDI page). The unit has no MIDI OUT.',
    'APR (35h) 20 01: flags, PRE DELAY, REV TIME (4 nibbles, low first), HF DAMP, REV SEL, OUTPUT, HI Q F boost, MID Q F boost, LOW F boost, then RD A AT ED LEVEL (the short form stops before RD). 20 02: flags, PRE DELAY, REV TIME, GATE TIME (4 nibbles each), OUTPUT, the EQ. Flags: bit 0 Non linear, bit 1 Room simulate. Boosts are 7-bit signed.',
    'PGR (34h) 20 00 00 <memory 0-31> <01 recall | 02 write the current setting>. BLD (37h) 30 01 00 <first program> <memory 0-31 for each program> (values above 31 are taken as memory 1; past program 127 the unit would write into memory 1, which the editor never sends).',
    'Control change 7Ch / 7Dh (value 0) on the unit\'s channel: OMNI OFF / ON, for program changes only. Program change n recalls the memory the map gives for n. APR, recalls and program changes are ignored in Copy mode and while Infinite is on.',
  ],
};

export default withFirmware(def, firmware, ['effect']);

export const _test = { link, isOwn, describe, libraryItems, toCommon, fromCommon, params, systemParams, effect, system, CAN, receive };
