// Roland SD-90 and SD-80 (Studio Canvas): one editor, made for a unit by sd({...}). In Native mode their sounds, performance and
// effects are the XV-5050's blocks (roland-xv-map.js, roland-xv-build.js) with a few parameters more and a wave ROM of their own;
// the SysEx model ID is 00 48. docs/devices/roland-sd90.md has the address map and where each fact comes from.
//
// Both hold 32 parts, each with its own patch or rhythm set. The SD-90 has an audio mixer (cfg.audio) and no user memories; the SD-80
// has user memories (cfg.user) and no mixer. docs/devices/roland-sd80.md has what only the SD-80 has.
// A part's bank select and program number are three bytes of the part (MSB, LSB, program); the unit loads the sound as soon as
// one of them is written. A part's sound answers only while the part holds that kind of sound, and only in Native mode (the unit
// starts in the mode of its panel setting INST StartUp, GM2 as shipped).

import { readText, readParam, writeParam } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import { categoryFromRoland } from '../../core/mainlib/categories.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import { TEXTS } from './roland-xv-fw.js';
import { ROWS, ROWS_SD80, MIXER_TYPES, AFX_TEXTS, AFX_TYPES, MFX_NAMES, WAVES, SOUNDS } from './roland-sd-fw.js';
import { addUnit, rowsOf, fxTypes, noteName, num3, lookOf, readN } from './roland-xv-map.js';
import { xvBlocks, TONE_CARDS, ENVELOPES, NAME_HELP } from './roland-xv-build.js';
import { xvTranslator, setXvName } from './roland-xv-translate.js';

export const MODEL = [0x00, 0x48];
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex4 = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const numbered = (list) => list.map((s, i) => [i, s]);

const MODE = 0;
const [SETUP, SYS_EQ] = [A('01 00 00 00'), A('01 00 02 00')];
const [AUDIO, MIXER_TYPE, MIXER, AFX] = [A('02 10 00 00'), A('02 10 10 00'), A('02 10 11 00'), A('02 10 20 00')];
const PERF = A('10 00 00 00');
const RHYTHM_AT = A('00 10 00 00'); // a part's rhythm set lies here above its patch
const USER_AT = { patch: A('30 00 00 00'), rhythm: A('40 00 00 00') };
const USER_STEP = { patch: A('00 01 00 00'), rhythm: RHYTHM_AT };
const USER_BANK = { patch: 87, rhythm: 86 }; // MSB; the LSB does not count
const COMMAND = 0x7f; // first address byte of the write commands
const partSound = (p) => A('11 00 00 00') + p * A('00 20 00 00');
const KEYS = range(88, (i) => 21 + i); // A0 to C8
const WAVE_GROUP = 70;
const BANK_NAMES = {
  patch: { 80: 'SPECIAL 1', 81: 'SPECIAL 2', 96: 'CLASSICAL', 97: 'CONTEMPORARY', 98: 'SOLO', 99: 'ENHANCED', 121: 'GM2' },
  rhythm: { 104: 'CLASSICAL', 105: 'CONTEMPORARY', 106: 'SOLO', 107: 'ENHANCED', 120: 'GM2' },
};
// waves of the ROM that are plain synth waves, by the shared library's names
const SYNTH = { saw: 'SAW', square: 'MOOG SQU', pulse: 'JP8 Pulse 10', sine: 'SIN', noise: 'CUT_NOIZ' };

// ------------------------------------------------------------------ the blocks: the XV-5050's and what is added
const LOOKS = { // named looks of roland-sd-fw.js: lists of the XV's texts by number, or own ones
  tune: 1, switch: 2, channel: 5, source: 9, low: 10, gain: 11, high: 12,
  port: ['A', 'B'], lfo: ['SIN', 'TRI', 'SAW-UP', 'SAW-DW', 'SQR', 'RND', 'TRP'], gsmap: ['OFF', 'MAP1', 'MAP2', '3'],
  cc: range(95, (i) => `CC${String(i + 1).padStart(2, '0')}`),
};
const added = (rows) => rows.map((r) => [...r.slice(0, 5), LOOKS[r[5]] ?? r[5]]);
const own = (block, change) => rowsOf('5050', block).map((r) => change(r) ?? r);
/** Where a sound goes: the OS takes MFX, A and "as the next level says", and makes any other output A. */
const output = (r) => (/Output (Assign|Asgn)$/i.test(r[0]) ? [r[0], 1, 0, r[3], r[4], [[0, 'MFX'], [1, 'A'], ...(r[3] === 13 ? [[13, TEXTS[r[5]][13]]] : [])]] : null);
/** The unit has one wave group: the OS puts type 0 and its own group ID back whatever is sent. */
const waveGroup = (r) => output(r) ?? (/group ?id$/i.test(r[0]) ? [r[0], r[1], WAVE_GROUP, WAVE_GROUP, WAVE_GROUP, r[5]] : r[5] === 71 ? [r[0], r[1], 0, 0, 0, r[5]] : null);
/** Effect parameters that differ: {parameter number: [lowest, highest, first value, look]}. */
const change = (kind, type, by) => ({ p: fxTypes('5050', kind)[type].p.map((x, i) => (by[i] ? [x[0], x[1], ...by[i]] : x)) });

/** outputs: how many outputs the reverb can go to (SD-90 4, SD-80 2); keyInputs: the MFX triggered from outside have input A only. */
function unitBlocks({ outputs, keyInputs, eqs = 1 }) {
  const system = eqs === 2 ? ROWS_SD80 : ROWS;
  const only = (r) => (/ Output Assign$/.test(r[0]) ? [r[0], 1, 0, 0, 0, ['A']] : null); // the OS puts any other value back to 0
  const some = (r) => (/ Output Assign$/.test(r[0]) ? [r[0], 1, 0, outputs - 1, 0, range(outputs, (i) => 'ABCD'[i])] : null);
  return {
    rows: {
      setup: added(system.setup), sysEq: added(system.sysEq), audio: added(ROWS.audio),
      perform: [...rowsOf('5050', 'perform'), ...added(ROWS.perform)],
      part: [...own('part', (r) => (/Coarse Tune/.test(r[0]) ? [r[0], 1, 0, 127, 64, '+'] : output(r) ? output(r) : /MSB/.test(r[0]) ? [r[0], 1, 0, 127, 96, r[5]] : /LSB/.test(r[0]) ? [r[0], 1, 0, 127, 0, r[5]] : null)), ...added(ROWS.part)],
      rhythm: own('rhythm', output),
      patch: [...own('patch', output), ...added(ROWS.patch)],
      tone: own('tone', waveGroup), key: own('key', waveGroup),
      pMfx: own('pMfx', only), pChorus: own('pChorus', only), pReverb: own('pReverb', some),
    },
    cards: {
      perform: (i) => (i >= 53 ? 'MFX control channels' : undefined),
      part: (i) => [[33, 'Tone'], [36, 'Vibrato'], [37, 'Pitch bend and modulation'], [43, 'Aftertouch'], [50, 'Controller'], [62, 'Scale tune'], [63, 'MIDI']].find(([to]) => i < to && i >= 32)?.[1],
      patch: (i) => (i >= 78 ? 'Vibrato' : undefined),
    },
    fx: {
      mfx: Object.fromEntries(MFX_NAMES.map((name, i) => [i, {
        name, ...(keyInputs ? { 44: change('mfx', 44, { 1: [0, 2, 1, ['OFF', 'SOURCE', 'A']] }), 57: change('mfx', 57, { 0: [0, 1, 0, ['SOURCE', 'A']] }), 58: change('mfx', 58, { 18: [0, 2, 1, ['OFF', 'SOURCE', 'A']] }) }[i] : {}),
      }])),
      chorus: { 2: change('chorus', 2, { 0: [0, 1022, 250, 231], 1: [0, 1022, 500, 231], 2: [0, 1022, 750, 231] }), 3: { name: '03 GM2', p: [
        [3, 'Type', 0, 5, 2, ['CHORUS 1', 'CHORUS 2', 'CHORUS 3', 'CHORUS 4', 'FB CHORUS', 'FLANGER']], [7, 'Rate', 0, 127, 3, 'n'], [11, 'Depth', 0, 127, 19, 'n'], [15, 'Feedback', 0, 127, 8, 'n'], [19, 'Send to reverb', 0, 127, 0, 'n']] } },
      reverb: { 5: { name: '05 GM2', p: [
        [3, 'Type', 0, 5, 4, ['SMALL ROOM', 'MEDIUM ROOM', 'LARGE ROOM', 'MEDIUM HALL', 'LARGE HALL', 'PLATE']], [7, 'Time', 0, 127, 64, 'n']] } },
    },
  };
}

/** Banks of a kind of sound: [{label, msb, lsb, known: names ('' where there is no sound), there: the programs with a sound, user}]. */
const banksOf = ({ sounds, user }) => Object.fromEntries(['patch', 'rhythm'].map((kind) => [kind, [...(user ? [{ label: 'USER', msb: USER_BANK[kind], lsb: 0, known: [], there: range(user[kind], (i) => i), user: true }] : []), ...Object.entries(BANK_NAMES[kind]).flatMap(([msb, name]) => Object.entries(SOUNDS[sounds][msb] || {}).map(([lsb, names]) => {
  const list = typeof names === 'string' ? names.split('|') : names;
  const known = range(128, (i) => list[i] ?? '');
  return { label: `${name}${lsb === '0' ? '' : ` variation ${lsb}`}`, msb: Number(msb), lsb: Number(lsb), known, there: range(128, (i) => i).filter((i) => known[i]) };
}))]]));

// ------------------------------------------------------------------ audio: mixer and audio effects (AFX)
const AFX_FIRST = 17, AFX_SLOTS = 32, ZERO = 32768;
const afxType = (v) => AFX_TYPES.find((t) => t.value === v);
const nib4 = (v) => [v >> 12, (v >> 8) & 15, (v >> 4) & 15, v & 15];
const afxFirst = (v) => range(AFX_SLOTS, (i) => nib4(ZERO + (afxType(v)?.p.find((x) => (x[0] - 3) / 4 === i)?.[4] ?? 0))).flat();
const CHANNELS = ['Analog in', 'Digital in', 'Wave', 'Inst'];
const [AT_TYPE, AT_MIXER, AT_AFX] = [4, 5, 73];
export const AUDIO_SIZE = AT_AFX + 145;
/** The mixer's values a mixer type starts with (each unit's own reaction to the type): sends 0, 64 or 100, AFX off or on. */
const mixerFirst = (type) => { const send = { 5: 64, 6: 100 }[type] ?? 0; return [...CHANNELS.flatMap(() => [100, send, 0, ...Array(13).fill(0)]), 0, 0, 0, type > 4 ? 1 : 0]; };
const AUDIO_PARTS = [{ address: AUDIO, offset: 0, size: 4 }, { address: MIXER_TYPE, offset: AT_TYPE, size: 1 }, { address: MIXER, offset: AT_MIXER, size: 68 }, { address: AFX, offset: AT_AFX, size: 145 }];

function audioObject() {
  const params = [];
  const add = (offset, address, p) => {
    const q = { key: `a${offset}`, section: 'mixer', offset, address, ...p };
    q.read = (d) => readParam(d, { nibbles: q.nibbles, offset, bias: q.bias });
    if (p.dynamic) q.dynamic = (d, ctx) => p.dynamic(d, ctx, q);
    q.send ??= (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(address), Array.from(d.slice(offset, offset + (q.nibbles || 1))));
    params.push(q);
  };
  added(ROWS.audio).forEach(([label, , min, max, def, look], i) => add(i, AUDIO + i, { label, group: 'Master', min, max, default: def, ...lookOf(look, min) }));
  add(AT_TYPE, MIXER_TYPE, {
    label: 'Mixer type', group: 'Master', min: 0, max: MIXER_TYPES.length - 1, default: 0, options: numbered(MIXER_TYPES), relayout: true, help: 'A new type sets the four channels and the AFX switch to its own first values.',
    after: (d, v) => { d.set(mixerFirst(v), AT_MIXER); return null; },
    send: (v, ctx, d, from) => [dt1(MODEL, ctx.deviceId, intToAddr(MIXER_TYPE), [v]), ...(from ? [dt1(MODEL, ctx.deviceId, intToAddr(MIXER), Array.from(d.slice(AT_MIXER, AT_MIXER + 68)))] : [])],
  });
  CHANNELS.forEach((group, c) => ['Volume', 'Send', 'Mute'].forEach((label, i) => add(AT_MIXER + c * 16 + i, MIXER + c * 16 + i, { label, group, min: 0, max: i === 2 ? 1 : 127, default: [100, 0, 0][i], ...(i === 2 ? { options: [[0, 'OFF'], [1, 'ON']] } : {}) })));
  add(AT_MIXER + 67, MIXER + 67, { section: 'afx', label: 'AFX', group: 'AFX', min: 0, max: 1, default: 0, options: [[0, 'BYPASS'], [1, 'ON']] });
  add(AT_AFX, AFX, {
    section: 'afx', label: 'AFX type', group: 'AFX', min: 0, max: 127, default: AFX_TYPES[0].value, options: AFX_TYPES.map((t) => [t.value, t.name]), relayout: true, help: 'A new type starts with its own first values.',
    after: (d, v) => { d.set(afxFirst(v), AT_AFX + AFX_FIRST); return null; },
    send: (v, ctx, d, from) => [dt1(MODEL, ctx.deviceId, intToAddr(AFX), [v]), dt1(MODEL, ctx.deviceId, intToAddr(AFX + AFX_FIRST), from ? Array.from(d.slice(AT_AFX + AFX_FIRST, AUDIO_SIZE)) : afxFirst(v))],
  });
  range(AFX_SLOTS, (i) => {
    const at = AT_AFX + AFX_FIRST + i * 4;
    add(at, AFX + AFX_FIRST + i * 4, {
      section: 'afx', label: `AFX parameter ${i + 1}`, group: 'AFX', nibbles: 4, bias: ZERO, min: -ZERO, max: ZERO - 1, default: afxType(AFX_TYPES[0].value).p[i]?.[4] ?? 0,
      dynamic: (d, _ctx, q) => {
        const x = afxType(d[AT_AFX])?.p.find((y) => (y[0] - 3) / 4 === i);
        if (!x) return { hidden: true };
        const look = lookOf(typeof x[5] === 'number' ? AFX_TEXTS[x[5]] : x[5], x[2], 0);
        const now = q.read(d);
        if (look.options && !look.options.some(([v]) => v === now)) look.options = [...look.options, [now, String(now)]];
        return { label: x[1], min: x[2], max: x[3], ...look };
      },
    });
  });
  return { size: AUDIO_SIZE, params, parts: AUDIO_PARTS.map((p) => ({ ...p, fw: 'audio' })), rebase: (a) => a };
}

/**
 * cfg: { id, name, sounds (key of SOUNDS), identity (reply bytes after 41), outputs, keyInputs, eqs (system EQs), audio (has the mixer),
 *   user: {patch, rhythm} (user memories), link, unitSetup, coverage }
 */
export function sd(cfg) {
  const { name: N, id, user } = cfg;
  addUnit(id, unitBlocks(cfg));
  const BANKS = banksOf(cfg);
  const bankIndex = (kind, msb, lsb) => BANKS[kind].findIndex((b) => b.msb === msb && b.lsb === lsb);
  const kindOfBank = (msb) => ['patch', 'rhythm'].find((k) => BANK_NAMES[k][msb] || (user && USER_BANK[k] === msb)) ?? null;
  const userAddress = (kind, i) => USER_AT[kind] + i * USER_STEP[kind];
  const soundName = (kind, b, i, ctx) => (b.user ? ctx?.names?.[kind]?.get(`${BANKS[kind].indexOf(b)}:${i}`) : b.known[i]) || '';
  const bankOptions = (kinds, now) => {
    const out = kinds.flatMap((k) => BANKS[k].map((b) => [b.msb * 128 + b.lsb, `${k === 'rhythm' ? 'Rhythm ' : ''}${b.label}`]));
    return out.some(([v]) => v === now) ? out : [...out, [now, `Bank ${now >> 7}/${now & 127}`]];
  };
  /** A variation that a program does not have plays the capital sound (variation 0) of that program. */
  function programOptions(kinds, msb, lsb, now, ctx) {
    const kind = kinds.find((k) => bankIndex(k, msb, lsb) >= 0);
    const b = kind && BANKS[kind][bankIndex(kind, msb, lsb)];
    return range(128, (i) => i).filter((i) => !b || b.there.includes(i) || i === now).map((i) => [i, `${num3(i + 1)} ${b ? soundName(kind, b, i, ctx) : ''}`.trim()]);
  }
  const { build, soundPicker, defaults: first, cardOrder, nameFieldOf } = xvBlocks({ sysex: MODEL, model: id, caps: { rom: { id: WAVE_GROUP, names: WAVES } }, bankOptions, programOptions });

  // ------------------------------------------------------------------ objects
  const target = { patch: 0, rhythm: 9 }; // the part whose sound is edited
  const soundAt = (kind) => partSound(target[kind]) + (kind === 'rhythm' ? RHYTHM_AT : 0);
  // the parts' sounds have chorus, reverb, MFX in this order; the XV has the MFX first
  const fxBlocks = (base) => [
    { fw: 'pMfx', key: 'x', address: base + A('00 00 06 00'), section: 'mfx', group: 'MFX' },
    { fw: 'pChorus', key: 'c', address: base + A('00 00 02 00'), section: 'mfx', group: 'Chorus' },
    { fw: 'pReverb', key: 'r', address: base + A('00 00 04 00'), section: 'mfx', group: 'Reverb' },
  ];
  const PB = partSound(0), RB = PB + RHYTHM_AT;
  const patchBuilt = build([
    { fw: 'patch', key: 'p', address: PB, section: 'common' }, ...fxBlocks(PB),
    { fw: 'tmt', key: 'm', address: PB + A('00 00 10 00'), section: 'tmt' },
    ...range(4, (n) => ({ fw: 'tone', key: `t${n}`, address: PB + A('00 00 20 00') + n * A('00 00 02 00'), section: `t${n}` })),
  ], (a) => a - PB + soundAt('patch'));
  const rhythmBuilt = build([
    { fw: 'rhythm', key: 'r', address: RB, section: 'common' }, ...fxBlocks(RB),
    ...KEYS.map((k, i) => ({ fw: 'key', key: `k${k}`, address: RB + A('00 00 10 00') + i * A('00 00 02 00'), section: `k${k}` })),
  ], (a) => a - RB + soundAt('rhythm'));
  const perfBuilt = build([
    { fw: 'perform', key: 'f', address: PERF, section: 'common' },
    ...['A', 'B', 'C'].map((m, i) => ({ fw: 'pMfx', key: `x${m}`, address: PERF + A('00 00 06 00') + i * A('00 00 02 00'), section: 'mfx', group: `MFX ${m}`, plain: !i, label: (l) => l.replace(/^MFX /, `MFX ${m} `) })),
    { fw: 'pChorus', key: 'c', address: PERF + A('00 00 02 00'), section: 'mfx', group: 'Chorus' },
    { fw: 'pReverb', key: 'r', address: PERF + A('00 00 04 00'), section: 'mfx', group: 'Reverb' },
    ...range(16, (c) => ({ fw: 'midi', key: `h${c}`, address: PERF + A('00 00 40 00') + c * 128, section: 'midi', group: `Channel ${c + 1}` })),
    ...range(32, (n) => ({ fw: 'part', key: `p${n}`, address: PERF + A('00 00 20 00') + n * 128, section: `p${n}` })),
  ]);
  const PART = perfBuilt.parts.filter((p) => p.fw === 'part');
  for (const part of PART) soundPicker(perfBuilt, part, 4, ['patch', 'rhythm'], ['Patch Bank', 'Patch Number']);
  for (const p of perfBuilt.params) if (p.block === 'part' && /GS\)$/.test(p.label)) p.hidden = true; // counts in GS mode only
  for (const b of [patchBuilt, rhythmBuilt, perfBuilt]) for (const p of b.params) if (/^p(Mfx|Chorus|Reverb)$/.test(p.block) && /output assign$/i.test(p.label) && (p.max === 0 || b !== perfBuilt)) p.hidden = true; // always A
  const sysBuilt = build([
    { fw: 'setup', key: 's', address: SETUP, section: 'common', group: 'Tuning and controllers' },
    { fw: 'sysEq', key: 'e', address: SYS_EQ, section: 'common', group: 'System EQ' },
  ]);
  if (cfg.eqs === 2) for (const p of sysBuilt.params) { // a card for each EQ, the switches together
    const m = /^EQ(\d) (.*)$/.exec(p.label);
    if (m) Object.assign(p, { group: `EQ ${m[1]}`, label: m[2] });
    else if (p.block === 'sysEq') Object.assign(p, { group: 'Switches', label: 'System EQ switch' });
    else if (/ switch$/.test(p.label)) p.group = 'Switches';
  }
  const audioBuilt = cfg.audio ? audioObject() : null;
  const defaults = (built) => {
    const d = first(built);
    if (built === perfBuilt) PART.forEach((p, n) => { d[p.offset] = n & 15; d[p.offset + 1] = n < 16 ? 1 : 0; if (n === 9) d[p.offset + 4] = 104; }); // 16 parts on their channels, drums on 10
    if (built === audioBuilt) d[AT_AFX] = AFX_TYPES[0].value;
    return d;
  };
  const BUILT = { system: sysBuilt, ...(audioBuilt && { audio: audioBuilt }), performance: perfBuilt, patch: patchBuilt, rhythm: rhythmBuilt };

  // ------------------------------------------------------------------ reading and writing
  const nameOf = (d) => readText(d, 0, 12);
  const read = (api, a, size, opts) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size, opts);
  const whereIs = (built, base) => (part) => (base === undefined ? built.rebase(part.address) : base + part.address - built.parts[0].address);
  /** The part sounds exist in Native mode only: switch it on when the unit is in another one (it names its performance after it). */
  async function native(api) {
    const n = readText(await read(api, PERF, 12), 0, 12).trim();
    if (!/^(GM|GM1|GM2|GS|XG) Mode$/.test(n)) return;
    api.send(dt1(MODEL, api.ctx.deviceId, intToAddr(MODE), [0]));
    await sleep(api.g?.demo ? 0 : 2000);
    api.toast?.(`The ${N} was in ${n.replace(' Mode', '')} mode: switched to Native.`, 'info');
  }
  async function fetchParts(api, built) {
    if (built !== sysBuilt && built !== audioBuilt) await native(api);
    const kind = built === patchBuilt ? 'patch' : built === rhythmBuilt ? 'rhythm' : null;
    if (kind) {
      const bank = await read(api, PART[target[kind]].address + 4, 3);
      const is = kindOfBank(bank[0]);
      if (is !== kind) throw new Error(`Part ${target[kind] + 1} holds ${is === 'rhythm' ? 'a rhythm set' : is ? 'a patch' : 'no sound'}. Choose another part under Edit, or load a ${kind === 'patch' ? 'patch' : 'rhythm set'} from the list.`);
    }
    const out = defaults(built);
    for (const part of built.parts) out.set(await read(api, built.rebase(part.address), part.size), part.offset);
    return out;
  }
  /** A block in messages of up to 128 bytes, never cut inside a value: the OS drops a value whose nibbles come in two messages. */
  function writeParts(built, d, dev, base) {
    const inside = new Set(built.params.flatMap((p) => range((p.nibbles || 1) - 1, (i) => p.offset + i + 1)));
    return built.parts.flatMap((part) => {
      const [to, end, out] = [whereIs(built, base)(part), part.offset + part.size, []];
      for (let at = part.offset; at < end;) {
        let next = Math.min(end, at + 128);
        while (next < end && inside.has(next)) next--;
        out.push(dt1(MODEL, dev, intToAddr(to + at - part.offset), Array.from(d.slice(at, next))));
        at = next;
      }
      return out;
    });
  }

  /** Lay a DT1 over an object's data; base: where the object lies in a file. */
  function lay(built, d, raw, base) {
    const p = parseDt1(raw, MODEL);
    if (!p?.ok) return false;
    const a = addrToInt(p.addr);
    let hit = false;
    for (const part of built.parts) {
      const k = a - whereIs(built, base)(part);
      for (let i = Math.max(0, -k); i < p.data.length && k + i < part.size; i++) { d[part.offset + k + i] = p.data[i]; hit = true; }
    }
    return hit;
  }
  /** The object an address belongs to and where that object starts. */
  function place(a) {
    const [aa, bb] = [a >> 21, (a >> 14) & 127];
    if (aa === 1 && bb === 0) return { object: 'system', base: SETUP, key: 'sys', label: 'System' };
    if (cfg.audio && aa === 2 && bb === 0x10) return { object: 'audio', base: AUDIO, key: 'audio', label: 'Audio' };
    if (aa === 0x10 && bb === 0) return { object: 'performance', base: PERF, key: 'perf', label: 'Performance' };
    if (aa >= 0x11 && aa <= 0x18) {
      const low = bb & 31;
      const kind = !low ? 'patch' : low === 16 || low === 17 ? 'rhythm' : null;
      if (!kind) return null;
      const part = (aa - 0x11) * 4 + (bb >> 5);
      return { object: kind, base: partSound(part) + (kind === 'rhythm' ? RHYTHM_AT : 0), key: `${kind}${part}`, label: `${kind === 'patch' ? 'Patch' : 'Rhythm set'} of part ${part + 1}` };
    }
    for (const kind of user ? ['patch', 'rhythm'] : []) {
      const i = Math.floor((a - USER_AT[kind]) / USER_STEP[kind]);
      if (i >= 0 && i < user[kind]) return { object: kind, base: userAddress(kind, i), key: `u${kind}${i}`, label: `User ${kind === 'patch' ? 'patch' : 'rhythm set'} ${num3(i + 1)}` };
    }
    return null;
  }
  /** SD-90 or SD-80 file? 0: it has something this unit lacks; 2: something only this unit has; 1: it could be either. */
  function prefer(msgs) {
    let proof = false;
    for (const m of msgs) {
      const p = parseDt1(m, MODEL);
      if (!p?.ok) continue;
      const a = addrToInt(p.addr);
      const w = place(a);
      if (!w) return 0;
      if (w.object === 'audio' || w.key.startsWith('u')) proof = true;
      if (a === SETUP && [10, 14].includes(p.data.length)) { if (p.data.length !== sysBuilt.parts[0].size) return 0; proof = true; }
    }
    return proof ? 2 : 1;
  }

  // ------------------------------------------------------------------ keeping user memories
  // A write to a user memory counts at once but is gone at power off until the unit saves its user area. 7F 01 00 00 takes [-, part,
  // -, destination] and copies that part's sound; 7F 01 00 7F = 0 saves, and as the first command since power on it also copies
  // part 1 to memory 1. So "part 33", which is none, always goes first, and twice in case one is lost.
  const NO_COPY = [0x7f, 0x01, 0x00, 0x00], SAVE = [0x7f, 0x01, 0x00, 0x7f];
  const keep = (ctx) => [dt1(MODEL, ctx.deviceId, NO_COPY, [0, 32, 0, 0]), dt1(MODEL, ctx.deviceId, NO_COPY, [0, 32, 0, 0]), dt1(MODEL, ctx.deviceId, SAVE, [0])];
  const isCommand = (raw) => parseDt1(raw, MODEL)?.addr[0] === COMMAND;
  const isUser = (raw) => { const p = parseDt1(raw, MODEL); return !!p?.ok && p.addr[0] >= 0x30 && p.addr[0] <= 0x41; };
  /** One save after all the writes. */
  const tidySend = (msgs, ctx) => { const out = msgs.filter((m) => !isCommand(Uint8Array.from(m))); return out.some((m) => isUser(Uint8Array.from(m))) ? [...out, ...keep(ctx)] : out; };
  const fromSyx = (built, kind) => (msgs) => {
    const d = defaults(built);
    let base = null;
    for (const m of msgs) {
      const p = parseDt1(m, MODEL);
      const w = p?.ok && place(addrToInt(p.addr));
      if (w && w.object === kind && (base === null || w.base === base) && lay(built, d, m, w.base)) base = w.base; // the first part's sound of a whole dump
    }
    return base === null ? null : d;
  };

  // ------------------------------------------------------------------ selecting a sound
  function selectMsgs(ctx, kind, b, i) {
    const bytes = [b.msb, b.lsb, i];
    const part = PART[target[kind]];
    if (ctx?.loaded?.has('performance')) ctx.data.performance.set(bytes, part.offset + 4);
    return [dt1(MODEL, ctx.deviceId, intToAddr(part.address + 4), bytes)];
  }
  const readName = (api, a, opts) => read(api, a, 12, opts).then(nameOf);
  async function selectSound(api, kind, b, i) {
    await native(api);
    const name = b.user ? await readName(api, userAddress(kind, i)) : b.known[i];
    api.send(selectMsgs(api.ctx, kind, b, i));
    const t0 = Date.now();
    for (;;) { // the sound is there when it answers with its name
      await sleep(api.g?.demo ? 0 : 150);
      const n = await readName(api, soundAt(kind), { timeout: 600, retries: 0 }).catch(() => null);
      if (n === name) return n;
      if (api.g?.demo || Date.now() - t0 > 3000) { if (n) return n; throw new Error(`The ${N} did not load ${b.label} ${num3(i + 1)}.`); }
    }
  }
  const slotsOf = (kind, label, built) => ({
    label,
    banks: () => BANKS[kind].map((b, i) => [i, b.label]),
    count: (bank) => BANKS[kind][bank].there.length, // only the programs that are there: slot i is program there[i]
    slotLabel: (bank, i) => `${BANKS[kind][bank].label} ${num3(BANKS[kind][bank].there[i] + 1)}`,
    name: nameOf,
    names: (bank) => (BANKS[kind][bank].user ? null : BANKS[kind][bank].there.map((i) => BANKS[kind][bank].known[i])),
    recall: (bank, i, ctx) => selectMsgs(ctx, kind, BANKS[kind][bank], BANKS[kind][bank].there[i]),
    play: async (api, bank, i) => { try { await selectSound(api, kind, BANKS[kind][bank], BANKS[kind][bank].there[i]); } catch (e) { api.toast(e.message, 'warn'); } },
    fetch: async (api, bank, i) => { await selectSound(api, kind, BANKS[kind][bank], BANKS[kind][bank].there[i]); return fetchParts(api, built); },
    writable: (bank) => !!BANKS[kind][bank].user,
    ...(user ? {
      fetchName: async (api, bank, i) => (BANKS[kind][bank].user ? readName(api, userAddress(kind, i)) : BANKS[kind][bank].known[BANKS[kind][bank].there[i]]),
      store: (_bank, i, ctx, data) => [...writeParts(built, data, ctx.deviceId, userAddress(kind, i)), ...keep(ctx)],
      autoNames: [0],
    } : {}),
    note: (bank) => `Play selects it on part ${target[kind] + 1}; Edit also reads it.${BANKS[kind][bank].user ? ' Store writes the editor\'s sound into this memory and saves the user memories.' : ''}`,
  });
  const targetOf = (kind, title) => ({
    label: 'Edit', title,
    options: () => range(32, (p) => [String(p), `Part ${p + 1}`]),
    value: () => String(target[kind]),
    set: (v) => { target[kind] = Number(v); },
  });

  // ------------------------------------------------------------------ simulator (demo mode, tests)
  function simulate() {
    const mem = new Map();
    const base = (built) => built.parts[0].address;
    const put = (built, to, d, name) => {
      for (const p of built.parts) for (let i = 0; i < p.size; i++) mem.set(to + p.address - base(built) + i, d[p.offset + i]);
      if (name) for (let i = 0; i < 12; i++) mem.set(to + i, name.charCodeAt(i) || 32);
    };
    const D = Object.fromEntries(Object.entries(BUILT).map(([k, b]) => [k, defaults(b)]));
    const sounds = range(32, () => null);
    const drop = (built, to) => { for (const p of built.parts) for (let i = 0; i < p.size; i++) mem.delete(to + p.address - base(built) + i); };
    const copy = (kind, from, to) => { for (const p of BUILT[kind].parts) for (let i = 0; i < p.size; i++) { const o = p.address - base(BUILT[kind]) + i; mem.set(to + o, mem.get(from + o)); } };
    if (user) for (const [kind, name] of [['patch', 'User'], ['rhythm', 'Drums']]) range(user[kind], (i) => put(BUILT[kind], userAddress(kind, i), D[kind], `${name} ${num3(i + 1)}`));
    let command = false, saves = 0; // a write command came since power on; times saved
    const write = (part, to) => { const kind = sounds[part]; if (kind && to < user[kind]) copy(kind, partSound(part) + (kind === 'rhythm' ? RHYTHM_AT : 0), userAddress(kind, to)); };
    function load(n) {
      const [msb, lsb, pc] = range(3, (i) => mem.get(PART[n].address + 4 + i));
      const kind = kindOfBank(msb);
      const at = partSound(n) + (kind === 'rhythm' ? RHYTHM_AT : 0);
      for (const [k, b] of [['patch', patchBuilt], ['rhythm', rhythmBuilt]]) if (sounds[n] === k) drop(b, partSound(n) + (k === 'rhythm' ? RHYTHM_AT : 0));
      sounds[n] = null;
      if (user && msb === USER_BANK[kind]) {
        if (pc >= user[kind]) return;
        sounds[n] = kind;
        copy(kind, userAddress(kind, pc), at);
        return;
      }
      const b = kind && (BANKS[kind][bankIndex(kind, msb, lsb)]?.known[pc] ? BANKS[kind][bankIndex(kind, msb, lsb)] : BANKS[kind][bankIndex(kind, msb, 0)]);
      if (!b?.known[pc]) return;
      sounds[n] = kind;
      put(BUILT[kind], at, D[kind], b.known[pc]);
    }
    function mode(name) { put(perfBuilt, PERF, D.performance, name); for (let n = 0; n < 32; n++) load(n); }
    mem.set(MODE, 0);
    put(sysBuilt, SETUP, D.system);
    if (audioBuilt) put(audioBuilt, AUDIO, D.audio);
    mode('Native Mode');
    const has = (a) => mem.has(a) && !(a >= partSound(0) && mem.get(PERF) !== 0x4e && nameNow() !== 'Native Mode' && /^(GM|GS|XG)/.test(nameNow()));
    const nameNow = () => String.fromCharCode(...range(12, (i) => mem.get(PERF + i))).trim();
    const touches = (a, n, from, size) => a < from + size && a + n > from;
    return {
      mem, mode, saves: () => saves,
      handle(d) {
        if (d[0] !== 0xf0) return (d[0] & 0xf0) === 0xb0 || (d[0] & 0xf0) === 0xc0 ? [] : null;
        if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, ...cfg.identity, 0xf7]];
        if (d[1] === 0x7e && d[3] === 0x09) { mode('GM2 Mode'); return []; }
        if (d[1] !== 0x41 || d[3] !== MODEL[0] || d[4] !== MODEL[1]) return null;
        if (d[5] === 0x12) {
          const p = parseDt1(d, MODEL);
          if (!p?.ok) return [];
          const a = addrToInt(p.addr);
          const n = p.data.length;
          if (user && p.addr[0] === COMMAND) {
            if (p.addr[1] !== 1) return [];
            if (p.addr[3] === 0 && n === 4) { write(p.data[1], p.data[3]); command = true; return []; }
            if (!command) write(0, 0);
            command = true;
            if (!p.data[0]) saves++;
            return [];
          }
          if (a === MODE) { if (p.data[0] === 0) mode('Native Mode'); return []; }
          p.data.forEach((b, i) => { if (mem.has(a + i)) mem.set(a + i, b); });
          if (a === MIXER_TYPE) mixerFirst(p.data[0]).forEach((b, i) => mem.set(MIXER + i, b));
          if (a === AFX) { mem.set(AFX, p.data[0]); afxFirst(p.data[0]).forEach((b, i) => mem.set(AFX + AFX_FIRST + i, b)); p.data.forEach((b, i) => mem.set(a + i, b)); }
          PART.forEach((q, i) => { if (touches(a, n, q.address + 4, 3)) load(i); });
          return [];
        }
        if (d[5] === 0x11) {
          const a = addrToInt(Array.from(d.slice(6, 10)));
          const size = addrToInt(Array.from(d.slice(10, 14)));
          const out = []; // block by block, gaps skipped
          for (let i = 0; i < size;) { const run = []; while (run.length < 128 && i < size && has(a + i)) run.push(mem.get(a + i++)); if (run.length) out.push(dt1(MODEL, d[2], intToAddr(a + i - run.length), run)); else i++; }
          return out;
        }
        return [];
      },
    };
  }

  function describe(raw) {
    const p = parseDt1(raw, MODEL);
    if (p) { const a = addrToInt(p.addr); return `${N} DT1 ${hex4(a)} (${p.data.length} bytes)${place(a) ? `: ${place(a).label}` : ''}${p.ok ? '' : ' checksum error'}`; }
    if (raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1] && raw[5] === 0x11) return `${N} RQ1 ${hex4(addrToInt(Array.from(raw.slice(6, 10))))} size ${addrToInt(Array.from(raw.slice(10, 14)))}`;
    return null;
  }
  /** A SysEx file split into the memories it holds (Branch Library). */
  function libraryItems(msgs) {
    const items = new Map();
    for (const m of msgs) {
      const p = parseDt1(m, MODEL);
      const a = p?.ok ? addrToInt(p.addr) : null;
      const w = (a !== null && place(a)) || { key: 'other', label: 'Other messages', object: null };
      if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
      const it = items.get(w.key);
      it.msgs.push(m);
      if (['performance', 'patch', 'rhythm'].includes(w.object) && a === w.base && p.data.length >= 12) it.name = readText(p.data, 0, 12);
    }
    return [...items.values()];
  }

  const TR = xvTranslator({ patch: patchBuilt, performance: perfBuilt, rhythm: rhythmBuilt }, {
    id, name: N, parts: PART, family: 'roland-sd', waves: { id: WAVE_GROUP, names: WAVES, synth: SYNTH }, rhythmBanks: [...Object.keys(BANK_NAMES.rhythm).map(Number), ...(user ? [USER_BANK.rhythm] : [])],
  });
  const syx = (built, kind) => ({
    init: () => defaults(built), params: built.params, size: built.size,
    receive: (raw, data) => { const d = Uint8Array.from(data); return lay(built, d, raw) ? d : null; },
    sendAll: { label: `Send to ${N}`, build: (d, ctx) => writeParts(built, d, ctx.deviceId) },
    toSyx: (d, ctx) => writeParts(built, d, ctx.deviceId, built.parts[0].address).flat(),
    fromSyx: fromSyx(built, kind), fetch: (api) => fetchParts(api, built),
  });
  const ask = (address, size) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(address), size);
  const KEEP = user ? 'Store keeps it in a user memory.' : `The ${N} has no user memories: keep your version in the library or as a file.`;
  const KEEP_PERF = user ? `The ${N} has no memories for performances: keep your version in the library or as a file.` : KEEP;
  const wholeUser = (kind) => ({ label: kind === 'patch' ? 'User patches' : 'User rhythm sets', bytes: ask(USER_AT[kind], user[kind] * USER_STEP[kind]) });
  const userDump = (kind) => { const { label } = wholeUser(kind); return range(user[kind], (i) => ({ label: `User ${kind === 'patch' ? 'patch' : 'rhythm set'} ${num3(i + 1)}`, entry: label, group: label, bytes: ask(userAddress(kind, i), USER_STEP[kind]) })); };
  const code = (raw) => Array.from(raw.slice(5, 14)); // of an identity reply, from the maker on

  const def = {
    unitSetup: cfg.unitSetup, coverage: cfg.coverage, ...(cfg.link ? { link: cfg.link } : {}),
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
    minGap: 25,
    // the unit takes its time to change mode, mixer type or sound
    gapAfter: (raw) => {
      const p = raw[1] === 0x41 && raw[5] === 0x12 ? parseDt1(raw, MODEL) : null;
      const a = p?.ok ? addrToInt(p.addr) : null;
      if (a === null) return 0;
      if (a === MODE) return 2000;
      if (a === MIXER_TYPE || a === AFX) return 300;
      if (user && a === addrToInt(SAVE)) return 4000;
      return PART.some((q) => a < q.address + 7 && a + p.data.length > q.address + 4) ? 100 : 0;
    },
    speedTest: { target: { object: 'performance', label: 'Performance' } },
    describe, simulate, libraryItems, prefer,
    identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && code(raw).slice(0, 6).join() === [0x41, ...cfg.identity].slice(0, 6).join(),
    ...(user ? { tidySend, skipOnSend: (m) => (isCommand(Uint8Array.from(m)) ? 'write command' : null) } : {}),
    recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
    isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1],
    isRequest: (raw) => raw?.[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1] && raw[5] === 0x11,
    fullDump: ['System', ...(cfg.audio ? ['Audio'] : []), ...(user ? [...userDump('patch'), ...userDump('rhythm')] : []), 'Performance', ...range(32, (p) => ({ request: `Sound of part ${p + 1}`, entry: 'Sounds of the parts' }))],
    objects: [
      {
        key: 'performance', page: 'Performance', icon: '▦', label: 'Performance', autoLoad: true, ...syx(perfBuilt, 'performance'),
        setName: setXvName, toCommon: (d) => TR.perfToCommon(d), fromCommon: (c, base) => TR.perfFromCommon(c, base),
        sections: [{ key: 'common', label: 'Common' }, { key: 'mfx', label: 'Effects' }, { key: 'midi', label: 'MIDI by channel' }, ...range(32, (n) => ({ key: `p${n}`, label: `Part ${n + 1}` }))],
        sectionLabel: 'Part', cols: 3, name: nameOf, nameField: nameFieldOf(perfBuilt),
        multi: {
          page: 'MIDI channels', label: 'Parts', count: 32, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}`,
          columns: [
            { label: 'Receive', params: ['Receive switch'], role: 'on' }, { label: 'Channel', params: ['Receive channel'], role: 'channel' },
            { label: 'Port A', params: ['Receive MIDI 1'] }, { label: 'Port B', params: ['Receive MIDI 2'] },
            { label: 'Patch', params: ['Patch Bank', 'Patch Number'], role: 'patch' }, { label: 'Level', params: ['Part level'] }, { label: 'Pan', params: ['Part pan'] },
            { label: 'Key range', params: ['Key range Lower', 'Key range Upper'] },
          ],
          note: `The ${N} plays all 32 parts at once in Native mode. A Rhythm bank gives a part a rhythm set. ${KEEP_PERF}`,
        },
        note: 'The 32 parts and the effects they share. To edit the sound of a part, choose the part under Edit on the Patch or Rhythm set page.',
      },
      {
        key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', autoLoad: true, ...syx(patchBuilt, 'patch'),
        category: (d) => categoryFromRoland(d[12]), setCategory: (d, c) => TR.setCategory(d, c),
        setName: setXvName, toCommon: (d) => TR.patchToCommon(d), fromCommon: (c, base) => TR.patchFromCommon(c, base),
        sections: [{ key: 'common', label: 'Common' }, { key: 'tmt', label: 'Tone mix' }, ...range(4, (n) => ({ key: `t${n}`, label: `Tone ${n + 1}` })), { key: 'mfx', label: 'Effects' }],
        cols: 3, groupInfo: ENVELOPES, layout: cardOrder(patchBuilt, TONE_CARDS), name: nameOf, nameField: nameFieldOf(patchBuilt),
        target: targetOf('patch', 'The part whose patch you edit'),
        note: `Edits the patch a part plays, heard at once. Selecting a sound on the part replaces it. ${KEEP}`,
        slots: slotsOf('patch', 'Patches', patchBuilt),
      },
      {
        key: 'rhythm', page: 'Rhythm set', icon: '▤', label: 'Rhythm set', ...syx(rhythmBuilt, 'rhythm'),
        setName: setXvName, toCommon: (d) => TR.rhythmToCommon(d), fromCommon: (c, base) => TR.rhythmFromCommon(c, base),
        sections: [{ key: 'common', label: 'Common' }, { key: 'mfx', label: 'Effects' }, ...KEYS.map((k) => ({ key: `k${k}`, label: `Key ${k} ${noteName(k)}` }))],
        sectionLabel: 'Key', cols: 3, groupInfo: ENVELOPES, layout: cardOrder(rhythmBuilt, TONE_CARDS), name: nameOf,
        nameField: [nameFieldOf(rhythmBuilt), ...KEYS.map((k, i) => {
          const keys = rhythmBuilt.params.filter((p) => p.section === `k${k}` && p.group === 'Name').map((p) => p.key);
          return { ...byteName({ at: rhythmBuilt.parts[4 + i].offset, length: 12 }), chars: charRange(32, 126), help: NAME_HELP, label: 'Key name', section: `k${k}`, card: 'Name', keys, send: (d, ctx, before) => paramChanges(rhythmBuilt, keys, d, ctx, before) };
        })],
        target: targetOf('rhythm', 'The part whose rhythm set you edit'),
        note: `Edits the rhythm set a part plays (part 10 as shipped), one key at a time, with up to four waves on each key. ${KEEP}`,
        slots: slotsOf('rhythm', 'Rhythm sets', rhythmBuilt),
      },
      ...(cfg.audio ? [{
        key: 'audio', page: 'Audio', icon: '≋', label: 'Audio', mainlib: false, ...syx(audioBuilt, 'audio'),
        sections: [{ key: 'mixer', label: 'Mixer' }, { key: 'afx', label: 'Audio effect (AFX)' }], cols: 3,
        groupInfo: { AFX: { wide: true } },
        note: 'The audio mixer and its effect. Inst is the sound generator; the others are the audio inputs and the computer.',
      }] : []),
      {
        key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, ...syx(sysBuilt, 'system'), cols: 3,
        sections: [{ key: 'common', label: 'System' }],
        note: `Counts until the ${N} is switched off, unless you save it on the unit.`,
      },
    ],
    requests: [
      { label: 'System', bytes: ask(SETUP, A('00 00 03 00')) }, ...(cfg.audio ? [{ label: 'Audio', bytes: ask(AUDIO, A('00 00 40 00')) }] : []), { label: 'Performance', bytes: ask(PERF, A('00 01 00 00')) },
      ...(user ? [wholeUser('patch'), wholeUser('rhythm')] : []),
      ...range(32, (p) => ({ label: `Sound of part ${p + 1}`, bytes: ask(partSound(p), A('00 20 00 00')) })),
    ],
    templates: [
      { label: 'Native mode', bytes: (ctx) => dt1(MODEL, ctx.deviceId, intToAddr(MODE), [0]) },
      { label: 'GM System On', bytes: () => [0xf0, 0x7e, 0x7f, 0x09, 0x01, 0xf7] }, { label: 'GM2 System On', bytes: () => [0xf0, 0x7e, 0x7f, 0x09, 0x03, 0xf7] },
    ],
  };
  return { def, _test: { id, BUILT, BANKS, PART, defaults, place, target, partSound, RHYTHM_AT, PERF, KEYS, userAddress, prefer, selectMsgs, writeParts, mixerFirst, afxFirst, writeParam, readN } };
}
