// Roland RD-700SX (2005): the setup that plays (four keyboard zones that play 16 parts, four MIDI zones, ten tone wheel tones with drawbars,
// two multi-effects with 126 types, chorus, reverb, rhythm, arpeggio), the 100 stored setups and the system settings over SysEx.
// Address map, packed setups and effects from its operating system (roland-rd700sx-fw.js). docs/devices/roland-rd700sx.md
import { rq1, dt1, dt1Chunks, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import * as fw from './roland-rd700sx-fw.js';
import { GM2_PATCHES } from './roland-xv-fw.js';
import { A, range, split, listed, around, signed, orOff, OFF_ON, FEET } from './roland-ckp.js';
import { looks, tonesOf, srx, pick, ccName } from './roland-rdgx.js';
import { fxLabel, fxLook, typeNames, isNoteSwitch } from './roland-rdgx-texts.js';
import { rdgxTranslator } from './roland-rdgx-translate.js';
import { rdCategories } from './roland-rd-category.js';

const N = 'RD-700SX', MODEL = [0x00, 0x00, 0x03], ZERO = 32768, COUNT = 100, HIDDEN = 'Not in the manual.', ZONES = split('Upper 1|Upper 2|Lower 1|Lower 2'), PART_NAMES = range(16, (i) => `Part ${i + 1}`);
const { MFX, CHORUS, REVERB } = fw, typesOf = { mfx: MFX, chorus: CHORUS, reverb: REVERB };
const at3 = (msb, lsb, pc) => msb * 16384 + lsb * 128 + pc, num3 = (n) => String(n).padStart(3, '0'), low = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const nib = (v, n = 4) => range(n, (i) => (v >> (4 * (n - 1 - i))) & 15);
const valueAt = (d, at, n) => { let v = n > 1 ? 0 : d[at]; if (n > 1) for (let i = 0; i < n; i++) v = v * 16 + (d[at + i] & 15); return v; };
const put = (d, o, n, v) => { for (let i = 0; i < n; i++) d[o + i] = n > 1 ? (v >> (4 * (n - 1 - i))) & 15 : v; };

// ------------------------------------------------------------------ tones, in the numbers of the manual
let no = 0;
const GROUPS = [...fw.TONES.map(([label, s]) => [label, tonesOf(s)]), ['GM2 tones', GM2_PATCHES.flatMap((l, pc) => l.map((s, lsb) => [at3(121, lsb, pc), s === 'Wurly' ? "60's E.Piano" : s]))]].map(([label, l]) => [label, l.map(([v, name]) => [v, `${num3(++no)} ${name}`])]);
GROUPS.push(...srx(93, 'Patch'), ...srx(92, 'Rhythm set'));
const TONE_AT = new Map(GROUPS.flatMap(([, l], g) => l.map(([v, text], i) => [v, { v, g, i, text, name: text.replace(/^\d{3} /, '') }])));
const ALL_TONES = GROUPS.flatMap(([, l]) => l), TONES = GROUPS.slice(0, 11).flatMap(([, l]) => l.map(([v]) => TONE_AT.get(v))), WHEELS = range(10, (i) => at3(112, 0, i));
const otherTone = (v) => `Bank ${v >> 14}/${(v >> 7) & 127}, program ${(v & 127) + 1}`, toneAt = (d, o) => at3(d[o], d[o + 1], d[o + 2]), tonePut = (d, o, v) => { d[o] = v >> 14; d[o + 1] = (v >> 7) & 127; d[o + 2] = v & 127; };
/** What a TONE SELECT button calls: a number in the tones of the button. */
const BUTTONS = split('Piano|E.Piano|Clav / mallet|Organ|Strings|Pad|Guitar / bass|Brass / winds|Voice / synth|Rhythm / GM2'), BUTTON_TONES = range(10, (g) => (g < 9 ? GROUPS[g][1] : [...GROUPS[9][1], ...GROUPS[10][1]]).map(([, s], i) => [i, s])), MOST = 255; // of a number of three digits over MIDI

// ------------------------------------------------------------------ texts of the values: those of the RD-700GX, and what differs here
const PEDAL = split('Bend up|Bend down|Aftertouch|Octave up|Octave down|Start / stop|Tap tempo|Rhythm play / stop|Arpeggio on / off|Multi-effect on / off|Multi-effect control|Song play / stop'), JOBS = ['Off', ...range(31, (i) => ccName(i + 1)), ...range(63, (i) => ccName(i + 33)), ...PEDAL];
const HZ = split('16|20|25|31|40|50|63|80|100|125|160|200|250|315|400|500|630|800|1 k|1.25 k|1.6 k|2 k|2.5 k|3.15 k|4 k').map((s) => `${s}${/k$/.test(s) ? '' : ' '}Hz`), MID = { options: HZ.slice(8).map((s, i) => [i, s]) };
const DB = { format: (v) => `${signed((v - 64) / 5, 1)} dB` }, Q = listed('0.5|1.0|2.0|4.0|8.0'), SEMI = { ...around(64), help: 'In semitones.' }, OUT = split('MIDI OUT 1|MIDI OUT 2|USB'), PORT = pick(['All', ...OUT]);
const BASE = looks({ gx: true, patterns: fw.PATTERNS, styles: fw.STYLES, pianos: [], models: [] });
const SOURCES = ['Fixed', ...ZONES], OWN = {
  system: { 'System FC1 Assign': ['Pedals', 'Pedal FC1', pick([...JOBS, 'Next setup', 'Previous setup'])], 'System FC2 Assign': ['Pedals', 'Pedal FC2', pick([...JOBS, 'Next setup', 'Previous setup'])] },
  vlink: { 'Output Port': ['V-LINK', 'Port', PORT] },
  onePiano: {
    'Tone Number': ['Piano', 'Tone', { options: BUTTON_TONES[0], control: 'list', program: true }], 'Stereo Width': ['Piano', 'Stereo width'], Nuance: ['Piano', 'Nuance', { ...listed('Type 1|Type 2|Type 3'), help: 'Changes the phase of the left and right sound.' }], Ambience: ['Piano', 'Ambience', listed('Off|1|2|3|4|5')], 'Reverb Level': ['Piano', 'Reverb', { help: 'Piano A and B have it together.', after: (d, v) => { for (const p of BUILT.system.parts) if (p.row === 'onePiano') d[p.offset + nameIn('onePiano', 'Reverb Level')] = v; return null; } }],
    Lid: ['Piano', 'Lid', { ...listed('1|2|3|4|5|6'), help: 'How far the lid of the grand piano is open.' }], 'Mic Simulator': ['Piano', 'Microphone', listed('Off|Condenser|Dynamic')], 'Mic Distance': ['Piano', 'Microphone distance'], 'String Resonance Level': ['Piano', 'String resonance', { ...listed('Off|1|2|3|4|5'), help: 'The strings of held keys sound along with new notes.' }],
    'EQ Switch': ['Equalizer', 'Equalizer', OFF_ON], 'EQ Frequency': ['Equalizer', 'Frequency', MID], 'EQ Gain': ['Equalizer', 'Gain', DB], 'EQ Q': ['Equalizer', 'Q', Q],
    'Micro Tune Type': ['Piano', 'Tuning of the keys', { options: [[0, 'Preset'], [1, 'User'], ...range(14, (i) => [i + 2, String(i + 1)])], help: 'User: the tuning that you set on the unit. The unit sends it in no message.' }],
    ...Object.fromEntries(['Depth', 'Pitch', 'Level'].map((s) => [`Sympathetic Resonance ${s}`, ['Damper pedal resonance', s]])),
  },
  oneEpiano: {
    'Tone Number': ['E.Piano', 'Tone', { options: BUTTON_TONES[1], control: 'list', program: true }], 'Amp Simulator Type': ['E.Piano', 'Amplifier', listed('Off|E.Piano amp|Guitar amp')], 'Effect Type': ['E.Piano', 'Effect', listed('Off|Chorus|Tremolo|Auto wah|Phaser')], 'Effect Depth': ['E.Piano', 'Effect depth'], 'Effect Rate': ['E.Piano', 'Effect rate', { format: (v) => `${(v / 20).toFixed(2)} Hz` }],
    'EQ Switch': ['Equalizer', 'Equalizer', OFF_ON], 'EQ Frequency': ['Equalizer', 'Frequency', MID], 'EQ Gain': ['Equalizer', 'Gain', DB], 'EQ Q': ['Equalizer', 'Q', Q],
  },
  common: {
    'SETUP Tempo': ['Rhythm', 'Tempo', { help: 'Beats per minute.' }], 'FC 1 Assign': ['Pedals and knob', 'Pedal FC1', pick(JOBS)], 'FC 2 Assign': ['Pedals and knob', 'Pedal FC2', pick(JOBS)], 'MFX Knob Assign': ['Pedals and knob', 'Control knob changes', listed('Off|Multi-effect 1|Multi-effect 2|Multi-effects 1 and 2|Tempo')],
    ...Object.fromEntries(split('Low|Mid|High').flatMap((b) => split('Frequency|Gain|Q').map((s) => [`EQ ${b} ${s}`, ['Equalizer', `${b} ${s === 'Q' ? s : low(s)}`, BASE.common['EQ Low ' + s][2]]]))), 'EQ Input Gain': ['Equalizer', 'Input gain', { format: (v) => `${signed(v - 15)} dB` }],
    'Transpose Switch': ['Keyboard', 'Transpose', OFF_ON], 'Transpose Value': ['Keyboard', 'Transpose by', SEMI],
    'MFX Structure': ['Effects', 'Multi-effects', { ...listed('Side by side|One after the other'), help: 'One after the other: the first multi-effect goes into the second one.' }],
    'MFX1 Switch': ['Effects', 'Multi-effect 1', OFF_ON], 'MFX1 Source': ['Effects', 'Source 1', { ...listed(SOURCES.join('|')), help: 'The zone whose tone brings the effect. Fixed: the effect stays when you select a tone.' }], 'MFX1 Destination': ['Effects', 'Multi-effect 1 works on', { ...listed('The source part|Parts with the same effect|All parts') }],
    'MFX2 Switch': ['Effects', 'Multi-effect 2', OFF_ON], 'MFX2 Source': ['Effects', 'Source 2', { ...listed(['Off', ...ZONES].join('|')), help: 'The zone whose tone brings the effect.' }], 'Reverb Switch': ['Effects', 'Reverb', { ...OFF_ON, help: HIDDEN }],
  },
  play: {
    // with "Change rhythm set" on, the pattern gives part 10 another rhythm set
    'Rhythm Pattern': ['Rhythm', 'Pattern', { ...BASE.play['Rhythm Pattern'][2], send: (_v, ctx, d) => { const p = blockOf('play'); return [dt1(MODEL, ctx.deviceId, intToAddr(p.address), Array.from(d.slice(p.offset, p.offset + 2))), ask(at(0x29), sizeOf('part'))(ctx)]; } }],
    'Rhythm Output Port': ['Rhythm', 'Port', pick(['Off', ...OUT, 'All'])], 'Arpeggio Style': ['Arpeggio', 'Style', { options: split(fw.STYLES).map((s, i) => [i, `${num3(i + 1)} ${s}`]), control: 'list' }] },
  external: { 'Transmit Port': ['Channel and program', 'Port', PORT] },
  mfx: { 'MFX Dry Send Level': ['Multi-effect', 'Dry level'], ...Object.fromEntries(['Chorus', 'Reverb'].map((s) => [`MFX ${s} Send Level`, ['Multi-effect', `To ${s.toLowerCase()}`, { ofPart: true, help: 'With a zone as its source, the effect takes the amount of the part.' }]])) },
  part: { ...Object.fromEntries(['Chorus', 'Reverb'].map((s) => [`${s} Amount`, ['Part', s, { help: 'Also for the multi-effect that this part brings.', after: (d) => { mirror(d); return null; } }]])), 'MFX Switch': ['Tone', 'Multi-effect', OFF_ON] },
};
const LOOK = Object.fromEntries([...new Set([...Object.keys(BASE), ...Object.keys(OWN)])].map((k) => [k, { ...BASE[k], ...OWN[k] }]));

// ------------------------------------------------------------------ the blocks
const TEMP = A('10 00 00 00'), at = (mm) => TEMP + (mm << 7), each = (n, row, key, place, section) => range(n, (i) => ({ row, n: i, key: `${key}${i}`, at: at(place(i)), section: (g) => section(g, i) }));
const PLAY = { Rhythm: 'play', Equalizer: 'fx', Effects: 'mfx', 'Key touch': 'zones', Keyboard: 'zones', 'Drawbars on the sliders': 'wheels' };
/** The blocks of a setup in the order of its stored form. */
const SETUP = [
  { row: 'common', key: 'c', at: at(0), section: (g) => PLAY[g] ?? 'common' }, { row: 'play', key: 'r', at: at(2), section: () => 'play' }, ...each(2, 'mfx', 'm', (i) => 3 + 2 * i, () => 'mfx'),
  { row: 'chorus', key: 'h', at: at(7), section: () => 'fx' }, { row: 'reverb', key: 'v', at: at(8), section: () => 'fx' },
  ...each(4, 'internal', 'z', (i) => 0x10 + i, () => 'zones'), ...each(4, 'external', 'x', (i) => 0x14 + i, (_g, i) => `x${i}`), ...each(16, 'part', 't', (i) => 0x20 + i, (_g, i) => `p${i}`), ...each(10, 'wheel', 'w', (i) => 0x30 + i, () => 'wheels'),
];
const SYS = [
  { row: 'system', key: 's', at: 0, section: () => 'system' }, { row: 'sound', key: 'q', at: A('00 00 02 00'), section: () => 'sound' }, { row: 'favorite', key: 'f', at: A('00 00 03 00'), section: () => 'favorite' }, { row: 'vlink', key: 'l', at: A('00 00 04 00'), section: () => 'system' },
  ...range(2, (i) => ({ row: 'onePiano', n: i, key: `o${i}`, at: A('00 00 05 00') + 128 * i, section: () => 'piano' })), ...range(2, (i) => ({ row: 'oneEpiano', n: i, key: `e${i}`, at: A('00 00 07 00') + 128 * i, section: () => 'epiano' })),
];
const WHEEL_CARD = (i) => `Tone wheel ${i + 1}`, AB = (b, group) => `${group} ${'AB'[b.n]}`;
const cardOf = (b, group) => ({ internal: () => ZONES[b.n], mfx: () => `${group} ${b.n + 1}`, wheel: () => WHEEL_CARD(b.n), onePiano: () => (group === 'Equalizer' ? `Piano ${'AB'[b.n]} equalizer` : group === 'Piano' ? AB(b, group) : `Piano ${'AB'[b.n]} ${low(group)}`), oneEpiano: () => (group === 'Equalizer' ? `E.Piano ${'AB'[b.n]} equalizer` : AB(b, group)) }[b.row]?.() ?? (group === 'From' ? 'Settings come from' : group));
/** [offset, bytes, min, max, first value, name, bits in the memory, taken off there] of each value of a block. */
const tables = Object.fromEntries(Object.entries(fw.ROWS).map(([row, l]) => { let o = 0; return [row, l.flatMap(([n, min, max, first, name, bits, off, times = 1]) => range(times, () => { const r = [o, n, min, max, first, name, bits, off]; o += n; return r; }))]; }));
const sizeOf = (row) => { const r = tables[row].at(-1); return r[0] + r[1]; }, nameIn = (row, name) => { const r = tables[row].find((x) => x[5] === name); if (!r) throw new Error(`${N}: ${row} ${name}`); return r[0]; };
/** A block in messages of 128 bytes at most, cut between values. */
const cut = (row, from = 0, end = Infinity) => { const out = []; for (const [o, n] of tables[row]) { if (o < from || o >= end) continue; const last = out.at(-1); if (last && last[1] + n <= 128) last[1] += n; else out.push([o, n]); } return out; };

/** The unit takes the level and the pan of a part only while its receive switch for them is on: {place: place of the switch}. */
const HELD = { part: { [nameIn('part', 'Part Level (CC# 7)')]: nameIn('part', 'Receive Volume Switch'), [nameIn('part', 'Part Pan (CC# 10)')]: nameIn('part', 'Receive Pan Switch') } }, OPEN = Object.values(HELD.part)[0];

function build(blocks) {
  const params = [], parts = [];
  let size = 0;
  for (const b of blocks) {
    const base = size, L = LOOK[b.row] ?? {}, taken = new Set();
    const add = (p) => {
      const q = { section: b.section(p.group), ...p, group: cardOf(b, p.group), key: `${b.key}_${p.at}`, offset: base + p.at, address: b.at + p.at, block: b.row, n: b.n ?? 0 }, n = q.nibbles || q.size || 1;
      if (HELD[b.row]?.[p.at]) q.send = (v, ctx, d) => { const on = HELD[b.row][p.at], say = (o, x) => dt1(MODEL, ctx.deviceId, intToAddr(b.at + o), [x]), off = !d[base + on]; return [...(off ? [say(on, 1)] : []), say(p.at, v), ...(off ? [say(on, 0)] : [])]; };
      if (q.ofPart) { delete q.ofPart; q.dynamic = (d) => ({ hidden: !!d[IN.serial] || sourcePart(d, b.n) >= 0 }); }
      q.send ??= (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(q.address), Array.from(d.slice(q.offset, q.offset + n)));
      params.push(q);
    };
    for (const o of CUSTOM[b.row]?.(add, base, b) ?? []) taken.add(o);
    for (const [o, n, min, max, first, name] of tables[b.row]) {
      if (taken.has(o)) continue;
      const [group, label, { only: _only, ...extra } = {}] = L[name] ?? ['Not shown', `Reserved ${o}`, { hidden: true, help: "Reserved in the maker's map. Kept as it is." }];
      add({ at: o, min, max, default: first, ...(n > 1 ? { nibbles: n } : {}), group, label, ...extra });
    }
    parts.push({ row: b.row, n: b.n ?? 0, key: b.key, address: b.at, offset: base, size: sizeOf(b.row), pieces: cut(b.row) });
    size += sizeOf(b.row);
  }
  params.sort((x, y) => x.offset - y.offset);
  return { size, params, parts };
}
const FIRST = { mfx: 9, chorus: 4, reverb: 3 }, SLOTS = { mfx: 32, chorus: 20, reverb: 20 }, FX_CARD = { mfx: 'Multi-effect', chorus: 'Chorus and delay', reverb: 'Reverb' }, FX_NAMES = typeNames(MFX);
const typeAt = (kind, d, base) => Math.min(d[base], typesOf[kind].length - 1), paramsOf = (kind, t) => typesOf[kind][t].at(-1);
/** Puts a type with its first values into the bytes of a block. */
function setFx(d, kind, base, t) { d[base] = t; if (kind === 'mfx') d.set(MFX[t][1], base + 5); d.set(range(SLOTS[kind], (k) => nib(ZERO + (paramsOf(kind, t)[k]?.[1] ?? 0))).flat(), base + FIRST[kind]); }
const IN = { serial: nameIn('common', 'MFX Structure'), mfxType: nameIn('part', 'MFX Type'), tone: nameIn('part', 'Tone Bank Select MSB (CC# 0)'), plays: nameIn('internal', 'Part Assign'), source: [nameIn('common', 'MFX1 Source'), nameIn('common', 'MFX2 Source')], sends: [nameIn('part', 'Chorus Amount'), nameIn('part', 'Reverb Amount')], on: [nameIn('common', 'MFX1 Switch'), nameIn('common', 'MFX2 Switch')] };
const blockOf = (row, n = 0) => BUILT.setup.parts.find((p) => p.row === row && p.n === n);
/** The part whose tone brings a multi-effect, or -1. */
const sourcePart = (d, n) => { const z = d[IN.source[n]]; return z ? d[blockOf('internal', z - 1).offset + IN.plays] & 15 : -1; };
/** The unit notes the type of a multi-effect at its source part too, and gives it the chorus and reverb amounts of that part. One after the other: the second one gets the amounts of the first. */
function mirror(d) {
  const m = [0, 1].map((n) => blockOf('mfx', n).offset), part = [0, 1].map((n) => { const p = sourcePart(d, n); return p < 0 ? -1 : blockOf('part', p).offset; }), serial = d[IN.serial], send = (to, from) => { for (const [i, o] of IN.sends.entries()) if (from !== -1) d[to + 2 + i] = from === null ? 0 : d[from + o]; };
  if (part[0] >= 0) d[part[0] + IN.mfxType] = d[m[0]];
  if (part[1] >= 0 && !serial) d[part[1] + IN.mfxType] = d[m[1]];
  send(m[0], serial ? null : part[0]); send(m[1], part[serial ? 0 : 1]);
}
const ask = (address, n) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(address), n), askMfx = (ctx) => [0, 1].map((n) => ask(at(3 + 2 * n), sizeOf('mfx'))(ctx));

function effect(add, base, b, kind) {
  const types = typesOf[kind], names = kind === 'mfx' ? FX_NAMES : typeNames(types), end = FIRST[kind] + 4 * SLOTS[kind];
  add({
    at: 0, min: 0, max: types.length - 1, default: 0, group: FX_CARD[kind], label: kind === 'mfx' ? 'Type' : 'Effect', options: names.map((s, i) => [i, kind === 'mfx' ? `${num3(i)} ${s}` : s]), relayout: true, control: 'list', fxKind: kind, help: `A new type starts with its own first values.${kind === 'reverb' ? ' The KR reverb is not in the manual.' : ''}`,
    set: (d, v) => { if (d[base] !== v) { setFx(d, kind, base, v); if (kind === 'mfx') mirror(d); } }, // (its message carries the first values, so they are set with it)
    send: (_v, ctx, d) => cut(kind, 0, end).map(([o, n]) => dt1(MODEL, ctx.deviceId, intToAddr(b.at + o), Array.from(d.slice(base + o, base + o + n)))),
  });
  for (let k = 0; k < SLOTS[kind]; k++) {
    add({
      at: FIRST[kind] + 4 * k, nibbles: 4, bias: ZERO, min: Math.min(0, ...types.map((t) => t.at(-1)[k]?.[2] ?? 0)), max: Math.max(1, ...types.map((t) => t.at(-1)[k]?.[3] ?? 0)), default: 0, group: FX_CARD[kind], label: `Parameter ${k + 1}`, fxParam: k, fx: kind, fxBase: base,
      dynamic: (d) => {
        const p = paramsOf(kind, typeAt(kind, d, base))[k];
        if (!p) return { hidden: true };
        const [name, , min, max, texts, sync] = p, v = sync ? d[base + FIRST[kind] + 4 * sync[0] + 3] : 0;
        return { label: fxLabel(name), min, max, ...fxLook(texts, min, fw.LISTS), relayout: isNoteSwitch(texts, fw.LISTS), hidden: !!sync && v !== sync[1] };
      },
    });
  }
  return [0, ...range(4 * SLOTS[kind], (i) => FIRST[kind] + i)];
}
/** What is not one plain number. Each gives the places that it has taken. */
const CUSTOM = {
  mfx(add, base, b) {
    const controls = (d) => split(MFX[typeAt('mfx', d, base)][2]), taken = effect(add, base, b, 'mfx');
    for (let i = 0; i < 2; i++) add({ at: 5 + i, min: 0, max: 16, default: 0, group: 'Multi-effect', label: `Control ${i + 1} changes`, options: range(17, (k) => [k, String(k)]), fxAssign: true, fxBase: base, help: i ? `${HIDDEN}` : 'What the [CONTROL] knob of the unit changes.', dynamic: (d) => { const l = controls(d); return { hidden: l.length < 2, max: l.length - 1, options: l.map((s, k) => [k, fxLabel(s)]) }; } });
    return [...taken, 5, 6];
  },
  chorus: (add, base, b) => effect(add, base, b, 'chorus'), reverb: (add, base, b) => effect(add, base, b, 'reverb'),
  part(add, base, b) {
    const o = IN.tone, groups = GROUPS.map(([s], i) => [i, s]), now = (d) => toneAt(d, base + o), groupOf = (d) => TONE_AT.get(now(d))?.g ?? GROUPS.length, send = (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(b.at + o), Array.from(d.slice(base + o, base + o + 3)));
    add({ at: o, size: 2, group: 'Tone', label: 'Group', min: 0, max: GROUPS.length, default: 0, options: groups, relayout: true, get: groupOf, set: (d, v) => { if (v < GROUPS.length && v !== groupOf(d)) tonePut(d, base + o, GROUPS[v][1][0][0]); }, send, dynamic: (d) => (groupOf(d) < GROUPS.length ? {} : { options: [...groups, [GROUPS.length, 'Other bank']] }) });
    add({ at: o + 2, group: 'Tone', label: 'Tone', min: 0, max: at3(127, 127, 127), default: TONES[0].v, program: true, control: 'list', options: ALL_TONES, get: now, set: (d, v) => tonePut(d, base + o, v), send, dynamic: (d) => { const g = groupOf(d), v = now(d); return { options: g < GROUPS.length ? GROUPS[g][1] : [[v, otherTone(v)]] }; } });
    // the unit loads a new type into the multi-effect that has this part as its source
    add({ at: IN.mfxType, min: 0, max: MFX.length - 1, default: 0, group: 'Tone', label: 'Effect of the tone', options: FX_NAMES.map((s, i) => [i, `${num3(i)} ${s}`]), control: 'list', help: 'The multi-effect that the part brings when its zone is the source.', send: (v, ctx, d) => [dt1(MODEL, ctx.deviceId, intToAddr(b.at + IN.mfxType), [v]), ...askMfx(ctx)] });
    return [o, o + 1, o + 2, IN.mfxType];
  },
  external(add, base, b) {
    const taken = [];
    for (const [name, [group, label, x]] of Object.entries(LOOK.external)) {
      if (!x?.sw) continue;
      const { sw, ...rest } = x, o = nameIn('external', name);
      if (nameIn('external', sw) !== o - 1) throw new Error(`${N}: ${name}`);
      add({ at: o - 1, size: 2, min: 0, max: 128, default: 128, group, label, ...rest, get: (d) => (d[base + o - 1] ? d[base + o] : 128), set: (d, v) => { d[base + o - 1] = v < 128 ? 1 : 0; if (v < 128) d[base + o] = v; } });
      taken.push(o - 1, o);
    }
    return taken;
  },
  common(add, base) {
    const taken = [], voices = tables.common.filter((r) => /^Voice Reserve/.test(r[5])).map((r) => r[0]);
    for (const [o, n, min, max, first, name] of tables.common) {
      const m = /^(Upper|Lower) Tone Category (\d+)$/.exec(name), voice = /^Voice Reserve (\d+)$/.exec(name), source = /^MFX(\d Source| Structure)$/.exec(name);
      if (name === 'SETUP Name') add({ at: o, min, max, default: first, group: 'Name', label: `Letter ${o + 1}`, hidden: true });
      else if (voice) add({ at: o, min, max, default: first, group: 'Voice reserve', label: `Part ${voice[1]}`, format: (v) => (v === 64 ? 'Full' : String(v)), help: 'The 16 parts share 64 voices.', dynamic: (d) => ({ max: d[base + o] + Math.max(0, 64 - voices.reduce((k, i) => k + d[base + i], 0)) }) });
      else if (m) { const l = BUTTON_TONES[m[2] - 1]; add({ at: o, nibbles: n, min, max, default: first, group: `Tone buttons ${low(m[1])}`, label: BUTTONS[m[2] - 1], options: l, control: 'list', help: 'The tone that this TONE SELECT button calls.', dynamic: (d) => { const v = valueAt(d, base + o, n); return v < l.length ? { max: l.length - 1 } : { max: v, options: [...l, [v, `Tone ${v + 1} of the button`]] }; } }); }
      // a new source brings the effect of its part
      else if (source) { const [group, label, x] = LOOK.common[name]; add({ at: o, min, max, default: first, group, label, ...x, send: (v, ctx) => [dt1(MODEL, ctx.deviceId, intToAddr(TEMP + o), [v]), ...askMfx(ctx)] }); } else continue;
      taken.push(...range(n, (i) => o + i));
    }
    return taken;
  },
  favorite(add) { for (const [o, , min, max, first] of tables.favorite) add({ at: o, min, max, default: first, group: `Bank ${'ABCD'[Math.floor(o / 10)]}`, label: `Button ${o % 10}`, program: true, control: 'list', options: range(101, (i) => [i, i ? `Setup ${num3(i)}` : 'Setup 000 (One Touch)']) }); return tables.favorite.map((r) => r[0]); },
};
const BUILT = { setup: build(SETUP), system: build(SYS) };

// ------------------------------------------------------------------ valid values
/** A value outside its range goes to its first value. */
function safe(kind, data) {
  const built = BUILT[kind], d = Uint8Array.from(data);
  for (const b of built.parts) if (typesOf[b.row] && d[b.offset] >= typesOf[b.row].length) setFx(d, b.row, b.offset, 0);
  for (const b of built.parts) for (const [o, n, min, max, first] of tables[b.row]) { const v = valueAt(d, b.offset + o, n); if (v < min || v > max) put(d, b.offset + o, n, first); else if (n > 1) put(d, b.offset + o, n, v); }
  for (const p of built.params) {
    if (p.fxParam === undefined && !p.fxAssign) continue;
    const kind2 = p.fxAssign ? 'mfx' : p.fx, t = typesOf[kind2][typeAt(kind2, d, p.fxBase)], q = p.fxAssign ? [0, 0, 0, split(t[2]).length - 1] : t.at(-1)[p.fxParam], n = p.fxAssign ? 1 : 4, zero = p.fxAssign ? 0 : ZERO, v = valueAt(d, p.offset, n) - zero;
    if (q && (v < q[2] || v > q[3])) put(d, p.offset, n, q[1] + zero);
  }
  return d;
}
const NAME = { length: 12, get: (d) => String.fromCharCode(...d.slice(0, 12)).trimEnd(), set: (d, s) => { const t = String(s ?? '').replace(/[^ -~]/g, ' ').slice(0, 12).padEnd(12); for (let i = 0; i < 12; i++) d[i] = t.charCodeAt(i); return d; } };
function defaults(kind) {
  const built = BUILT[kind], d = new Uint8Array(built.size);
  for (const b of built.parts) for (const [o, n, , , first] of tables[b.row]) put(d, b.offset + o, n, first);
  if (kind === 'system') return d;
  for (const b of built.parts) {
    if (typesOf[b.row]) setFx(d, b.row, b.offset, { mfx: 0, chorus: 1, reverb: 1 }[b.row]);
    if (b.row === 'part') { d[b.offset] = b.n; tonePut(d, b.offset + IN.tone, TONES[0].v); }
    if (b.row === 'internal') { d[b.offset + nameIn('internal', 'Zone Switch')] = b.n ? 0 : 1; d[b.offset + IN.plays] = b.n; }
    if (b.row === 'external') { d[b.offset + nameIn('external', 'Zone Switch')] = 0; d[b.offset + nameIn('external', 'Transmit Channel')] = b.n; }
    if (b.row === 'wheel') d.set(range(9, (k) => (k < 3 ? 8 : 0)), b.offset + 2);
  }
  d[IN.source[0]] = 1; d[IN.source[1]] = 2; tonePut(d, blockOf('part', 9).offset + IN.tone, at3(86, 64, 0));
  mirror(d);
  return NAME.set(d, 'New Setup');
}

// ------------------------------------------------------------------ a stored setup: bit fields, each block from a new word, no checksum
const LAY = [], ONES = []; let bits = 0; // ONES: the unused last bit of a part, which the unit keeps at 1
for (const p of BUILT.setup.parts) { bits = (bits + 15) & ~15; for (const [o, n, , , , , w, off] of tables[p.row]) { LAY.push({ offset: p.offset + o, n, bit: bits, w, off }); bits += w; } if (p.row === 'part') ONES.push(bits); }
const BYTES = 816, STORED = 2 * BYTES, PIECE = 128;
if (((bits + 15) >> 4) * 2 !== BYTES - 2) throw new Error(`${N}: ${bits} bits`);
function unpackSetup(nibbles) {
  const b = range(BYTES, (i) => (nibbles[2 * i] << 4) | (nibbles[2 * i + 1] & 15)), d = new Uint8Array(BUILT.setup.size);
  for (const f of LAY) { let v = 0; for (let i = f.bit; i < f.bit + f.w; i++) v = v * 2 + ((b[i >> 3] >> (7 - (i & 7))) & 1); put(d, f.offset, f.n, v + f.off); }
  return d;
}
function packSetup(data) {
  const b = new Uint8Array(BYTES);
  for (const x of ONES) b[x >> 3] |= 1 << (7 - (x & 7));
  for (const f of LAY) { const v = valueAt(data, f.offset, f.n) - f.off; for (let i = 0; i < f.w; i++) if ((v >> i) & 1) { const x = f.bit + f.w - 1 - i; b[x >> 3] |= 1 << (7 - (x & 7)); } }
  return Uint8Array.from([...b].flatMap((v) => [v >> 4, v & 15]));
}
const user = (i) => TEMP + ((i + 1) << 14), commit = (dev, i, n = 1) => dt1(MODEL, dev, [0x7f, 0x7f, 0x7e], [i + 1, n]);
const store = (i, d, dev) => [...dt1Chunks(MODEL, dev, intToAddr(user(i)), packSetup(safe('setup', d)), PIECE), commit(dev, i)];
const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b);
/** {from, n}: the setups that a message writes into the memory, or null. */
const writes = (raw) => (raw?.[0] === 0xf0 && raw.length === 14 && isOurs(raw) && raw[6] === 0x12 && raw[7] === 0x7f && raw[8] === 0x7f && raw[9] === 0x7e ? { from: raw[10] - 1, n: raw[11] } : null);

// ------------------------------------------------------------------ reading and writing
function whereIs(a) {
  if (a >= user(0) && a < user(COUNT)) return { kind: 'setup', stored: (a - user(0)) >> 14, a: (a - user(0)) & 0x3fff };
  const kind = Object.keys(BUILT).find((k) => BUILT[k].parts.some((p) => a >= p.address && a < p.address + p.size));
  return kind ? { kind, stored: null, a } : null;
}
function lay(kind, d, raw) {
  const p = parseDt1(raw, MODEL), a = p?.ok ? addrToInt(p.addr) : -1;
  let hit = false;
  if (a >= 0) for (const b of BUILT[kind].parts) for (let i = Math.max(0, b.address - a); i < p.data.length && a + i < b.address + b.size; i++) { d[b.offset + a + i - b.address] = p.data[i]; hit = true; }
  return hit;
}
/** The order of a whole send: the zones say which part a source is, a part brings its effect, and the second multi-effect can change the first one. */
const ORDER = ['internal', 'common', 'external', 'play', 'chorus', 'reverb', 'part', 'wheel'], place = (p) => (p.row === 'mfx' ? 101 - p.n : ORDER.indexOf(p.row));
const write = (kind, data, dev) => {
  const d = safe(kind, data);
  if (kind === 'setup') for (const [o, n] of tables.common) if (n === 3 && valueAt(d, o, 3) > MOST) put(d, o, 3, MOST);
  return [...BUILT[kind].parts].sort((a, b) => place(a) - place(b)).flatMap((p) => [
    ...(p.row === 'part' ? [dt1(MODEL, dev, intToAddr(p.address + OPEN), [1, 1])] : []),
    ...p.pieces.map(([o, n]) => { const x = Array.from(d.slice(p.offset + o, p.offset + o + n)); if (p.row === 'part') x.fill(1, OPEN - o, OPEN - o + 2); return dt1(MODEL, dev, intToAddr(p.address + o), x); }),
    ...(p.row === 'part' && !(d[p.offset + OPEN] && d[p.offset + OPEN + 1]) ? [dt1(MODEL, dev, intToAddr(p.address + OPEN), [d[p.offset + OPEN], d[p.offset + OPEN + 1]])] : []),
  ]);
};
/** One request brings all 40 blocks of the setup that plays. */
const WHOLE = 0x3a * 128, askAll = ask(TEMP, WHOLE), askSystem = (ctx) => BUILT.system.parts.map((p) => ask(p.address, p.size)(ctx));
async function fetchBlocks(api, kind) {
  const d = defaults(kind), got = new Set();
  if (kind === 'setup') {
    try {
      await api.g.client.request(Uint8Array.from(askAll(api.ctx)), { collect: (m, r) => { const raw = r ?? m.raw, p = parseDt1(raw, MODEL); if (!p?.ok || !lay(kind, d, raw)) return false; got.add(addrToInt(p.addr)); return true; }, complete: () => got.size >= BUILT.setup.parts.length, quiet: 600, resolveOnQuiet: true, timeout: 2500 });
    } catch { /* read block by block */ }
  }
  for (const p of BUILT[kind].parts) if (!got.has(p.address)) d.set(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(p.address), p.size), p.offset);
  return d;
}
const fetchStored = async (api, i) => unpackSetup(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(user(i)), STORED));
/** The nibbles of the stored setups in some messages: Map(number -> {nibbles, count}). */
function storedIn(msgs) {
  const out = new Map();
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), w = p?.ok ? whereIs(addrToInt(p.addr)) : null;
    if (w?.stored == null) continue;
    if (!out.has(w.stored)) out.set(w.stored, { nibbles: new Uint8Array(STORED), count: 0 });
    const s = out.get(w.stored);
    p.data.forEach((v, i) => { if (w.a + i < STORED) { s.nibbles[w.a + i] = v; s.count++; } });
  }
  return out;
}
const fromSyx = (kind) => (msgs) => {
  const d = defaults(kind);
  let any = false;
  for (const m of msgs) if (lay(kind, d, m)) any = true;
  if (any) return safe(kind, d);
  if (kind === 'setup') for (const s of storedIn(msgs).values()) if (s.count >= STORED) return safe('setup', unpackSetup(s.nibbles));
  return null;
};
const CONTROL = nameIn('system', 'SETUP Control Channel');
/** Selects a stored setup by a program change on the control channel, which is off when the unit leaves the factory: then it is set to 16 first. */
function recall(ctx, i) {
  const now = ctx?.loaded?.has('system') ? ctx.data.system[CONTROL] : 16, ch = now < 16 ? now : 15;
  return [...(now < 16 ? [] : [dt1(MODEL, ctx.deviceId, [0, 0, 0, CONTROL], [15])]), [0xb0 | ch, 0, 85], [0xb0 | ch, 32, 0], [0xc0 | ch, i]];
}
const nameOf = (d) => NAME.get(d);
/** How long the unit works at a message, in ms. It keeps one message in that time: with two, the first one is lost. */
function busy(raw) {
  const p = parseDt1(raw, MODEL), w = p?.ok ? whereIs(addrToInt(p.addr)) : null;
  if (!w || w.stored !== null) return 0;
  return w.kind === 'system' ? 300 : w.a < at(2) ? 200 : 50;
}

// ------------------------------------------------------------------ simulator (demo mode, tests)
const DEMO = [['Demo Grand', 0, 0], ['Demo EP Pad', 1, 3], ['Demo Organ', 3, 2], ['Demo Strings', 4, 3], ['Demo Clav', 2, 0], ['Demo Choir', 8, 2], ['Demo Brass', 7, 0], ['Demo Bass', 6, 14]];
function demo(i) {
  const d = defaults('setup'), [name, g, k] = DEMO[i % DEMO.length], two = i % 3 === 1, pickOf = (n, j) => GROUPS[n][1][j % GROUPS[n][1].length][0];
  NAME.set(d, i < DEMO.length ? name : `${name.slice(0, 9)} ${1 + Math.floor(i / DEMO.length)}`);
  tonePut(d, blockOf('part').offset + IN.tone, pickOf(g, k + (i >> 3)));
  if (two) { d[blockOf('internal', 1).offset + nameIn('internal', 'Zone Switch')] = 1; tonePut(d, blockOf('part', 1).offset + IN.tone, pickOf((g + 4) % 9, i)); d[blockOf('part', 1).offset + nameIn('part', 'Part Level (CC# 7)')] = 80; }
  d.set(range(9, (n) => (n < 3 ? 8 : (i * (n + 1)) % 9)), blockOf('wheel', i % 10).offset + 2);
  if (i % 4 === 3) { setFx(d, 'mfx', blockOf('mfx').offset, 23); }
  mirror(d);
  return safe('setup', d);
}
function simulate() {
  const mem = new Map(), lie = (kind, d) => { for (const p of BUILT[kind].parts) for (let i = 0; i < p.size; i++) mem.set(p.address + i, d[p.offset + i]); };
  const memory = range(COUNT, (i) => packSetup(demo(i))), sent = new Map();
  lie('system', defaults('system')); lie('setup', demo(0));
  let bank = 85, lsb = 0;
  /** A multi-effect takes the type of its source part. */
  const follow = () => { const d = new Uint8Array(BUILT.setup.size); for (const p of BUILT.setup.parts) for (let i = 0; i < p.size; i++) d[p.offset + i] = mem.get(p.address + i); for (const n of [0, 1]) { const p = sourcePart(d, n), m = blockOf('mfx', n), t = p < 0 || (n && d[IN.serial]) ? -1 : d[blockOf('part', p).offset + IN.mfxType]; if (t >= 0 && t !== d[m.offset]) setFx(d, 'mfx', m.offset, t); } mirror(d); lie('setup', d); };
  return {
    mem, memory,
    handle(d) {
      const s = d[0] & 0xf0, control = (d[0] & 15) === mem.get(CONTROL);
      if (s === 0xb0) { if (control && d[1] === 0) bank = d[2]; if (control && d[1] === 32) lsb = d[2]; return []; }
      if (s === 0xc0) { if (control && bank === 85 && lsb === 0 && d[1] < COUNT) lie('setup', unpackSetup(memory[d[1]])); return []; }
      if (d[0] !== 0xf0) return null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x03, 0x02, 0, 0, 0, 1, 0, 0, 0xf7]];
      if (!isOurs(d)) return null;
      const w = writes(d);
      if (w) { for (let i = w.from; i < w.from + w.n && i < COUNT; i++) if (sent.has(i)) memory[i] = sent.get(i); sent.clear(); return []; }
      const p = parseDt1(d, MODEL);
      if (p) {
        const a = addrToInt(p.addr), x = whereIs(a);
        if (!p.ok || !x) return [];
        if (x.stored !== null) { if (!sent.has(x.stored)) sent.set(x.stored, memory[x.stored].slice()); sent.get(x.stored).set(Array.from(p.data).slice(0, STORED - x.a), x.a); return []; }
        const has = (o) => a <= o && a + p.data.length > o;
        p.data.forEach((v, i) => { if (mem.has(a + i)) mem.set(a + i, v); });
        for (const n of [0, 1]) if (has(at(3 + 2 * n))) { const z = mem.get(TEMP + IN.source[n]); if (z) mem.set(at(0x20 + (mem.get(at(0x10 + z - 1) + IN.plays) & 15)) + IN.mfxType, mem.get(at(3 + 2 * n))); }
        if (IN.source.some((o) => has(TEMP + o)) || range(16, (i) => at(0x20 + i) + IN.mfxType).some(has)) follow();
        return [];
      }
      if (d[6] !== 0x11) return [];
      const a = addrToInt(Array.from(d.slice(7, 11))), size = addrToInt(Array.from(d.slice(11, 15))), x = whereIs(a);
      if (x?.stored != null) return dt1Chunks(MODEL, d[2], intToAddr(user(x.stored)), memory[x.stored], PIECE); // always the whole setup
      return ['setup', 'system'].flatMap((k) => BUILT[k].parts).filter((y) => y.address < a + size && y.address + y.size > a).map((y) => { const f = Math.max(a, y.address), t = Math.min(a + size, y.address + y.size); return dt1(MODEL, d[2], intToAddr(f), range(t - f, (i) => mem.get(f + i))); });
    },
  };
}

// ------------------------------------------------------------------ messages in words, files
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
function describe(raw) {
  const w = writes(raw);
  if (w) return `${N}: writes setup${w.n > 1 ? `s ${num3(w.from + 1)}-${num3(w.from + w.n)}` : ` ${num3(w.from + 1)}`} into the memory`;
  const p = parseDt1(raw, MODEL);
  if (p) { const x = whereIs(addrToInt(p.addr)); return `${N} DT1 ${hex(p.addr)} (${p.data.length} bytes)${!x ? '' : x.stored !== null ? `: Setup ${num3(x.stored + 1)}` : `: ${x.kind === 'setup' ? 'Setup that plays' : 'System'}`}${p.ok ? '' : ' checksum error'}`; }
  return isOurs(raw) && raw[6] === 0x11 ? `${N} RQ1 ${hex(raw.slice(7, 11))} size ${addrToInt(Array.from(raw.slice(11, 15)))}` : null;
}
/** A SysEx file split into the objects it holds. Each stored setup gets a message of its own that writes it. */
function libraryItems(msgs) {
  const items = new Map(), whole = storedIn(msgs);
  for (const m of msgs) {
    if (writes(m)) continue;
    const p = parseDt1(m, MODEL), w = p?.ok ? whereIs(addrToInt(p.addr)) : null, key = !w ? 'other' : w.stored !== null ? `setup ${num3(w.stored + 1)}` : w.kind;
    if (!items.has(key)) items.set(key, { key, label: !w ? 'Other messages' : w.stored !== null ? `Setup ${num3(w.stored + 1)}` : w.kind === 'setup' ? 'Setup that plays' : 'System', object: w?.kind ?? null, name: '', msgs: [] });
    items.get(key).msgs.push(m);
  }
  for (const [i, s] of whole) { const it = items.get(`setup ${num3(i + 1)}`); if (s.count < STORED) continue; it.name = nameOf(unpackSetup(s.nibbles)); it.msgs.push(Uint8Array.from(commit(it.msgs[0][2], i))); }
  const one = items.get('setup'); if (one) { const d = fromSyx('setup')(one.msgs); one.name = d ? nameOf(d) : ''; }
  return [...items.values()];
}
const isData = (raw) => !!parseDt1(raw, MODEL), toneOffset = (n) => blockOf('part', n).offset + IN.tone;
const TR = rdgxTranslator({
  family: 'roland-rd700sx', zones: 4, size: BUILT.setup.size, init: () => defaults('setup'), safe: (d) => safe('setup', d), nameOf, setName: NAME.set, TONE_AT, TONES, WHEELS, effects: FX_NAMES, toneGet: toneAt, tonePut,
  zone(d, i, own = false) {
    const z = blockOf('internal', i).offset;
    if (own) d[z + IN.plays] = i;
    const n = d[z + IN.plays] & 15, p = (s) => blockOf('part', n).offset + nameIn('part', s), key = (s) => z + nameIn('internal', s), tone = toneOffset(n);
    return {
      on: key('Zone Switch'), low: key('Keyboard Range Lower'), high: key('Keyboard Range Upper'), transpose: key('keyboard Transpose'), tone, level: p('Part Level (CC# 7)'), chorus: p('Chorus Amount'), reverb: p('Reverb Amount'),
      coarse: p('Coarse Tune'), fine: p('Fine Tune'), mono: p('Mono/Poly'), bend: p('Pitch Bend Range'), porta: p('Portamento Switch'), time: p('Portamento Time'), wheel: blockOf('wheel', own ? 0 : Math.max(0, WHEELS.indexOf(toneAt(d, tone)))).offset,
    };
  },
  at: { mfx: IN.on[0], chorus: blockOf('chorus').offset, reverb: blockOf('reverb').offset, source: IN.source[0] }, mfxType: (d) => typeAt('mfx', d, blockOf('mfx').offset), setFx: (d, k, t) => { setFx(d, k, blockOf(k).offset, t); if (k === 'mfx') mirror(d); },
});
const object = (kind) => ({
  init: () => defaults(kind), params: BUILT[kind].params, size: BUILT[kind].size, cols: 3,
  receive: (raw, data) => { const d = Uint8Array.from(data); return lay(kind, d, raw) ? d : null; },
  toSyx: (d, ctx) => write(kind, d, ctx.deviceId).flat(), fromSyx: fromSyx(kind), fetch: (api) => fetchBlocks(api, kind),
});
const toneCategory = rdCategories(GROUPS), categoryOf = (v) => (WHEELS.includes(v) ? 'organ' : toneCategory(v)), EQ = (s) => `c_${nameIn('common', `EQ ${s}`)}`, band = (type, b) => ({ type, freq: EQ(`${b} Frequency`), gain: EQ(`${b} Gain`), q: EQ(`${b} Q`) }), gainDb = (v) => (v - 64) / 5;
const oneEq = (row, key, card) => Object.fromEntries([0, 1].map((n) => { const k = (s) => `${key}${n}_${nameIn(row, s)}`; return [`${card} ${'AB'[n]} equalizer`, { eq: { range: 15, db: gainDb, bands: [{ type: 'peak', freq: k('EQ Frequency'), gain: k('EQ Gain'), q: k('EQ Q') }] } }]; }));

const def = {
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 20,
  gapAfter: (raw) => { const w = writes(raw); return w ? 3000 + 100 * w.n : (raw[0] & 0xf0) === 0xc0 ? 700 : busy(raw); },
  speedTest: { target: { object: 'setup', label: 'Setup' } },
  describe, simulate, libraryItems,
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x03 && raw[7] === 0x02,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isOwn: isOurs, isRequest: (raw) => isOurs(raw) && raw[6] === 0x11,
  sendQuestion: (msgs) => { const l = msgs.map(writes).filter(Boolean).flatMap((w) => range(w.n, (i) => num3(w.from + i + 1))); return l.length ? `This overwrites setup${l.length > 1 ? `s ${l[0]}-${l.at(-1)} (${l.length})` : ` ${l[0]}`} in the memory of the ${N}.` : null; },
  fullDump: [
    { request: 'Setup that plays', accept: isData, expect: BUILT.setup.parts.length }, { request: 'System', accept: isData, expect: BUILT.system.parts.length },
    ...range(COUNT, (i) => ({ label: `Setup ${num3(i + 1)}`, entry: 'Setups', group: 'Setups', bytes: ask(user(i), STORED), accept: isData, expect: Math.ceil(STORED / PIECE), stored: i, seconds: 0.8 })),
  ],
  // the message that writes each setup, so that the dump can be sent back
  afterFullDump({ results, ctx }) {
    for (const r of results) { const m = /^Setup (\d+)$/.exec(r.label ?? r.step?.label ?? ''); if (!m || !r.messages?.length) continue; r.messages = [...r.messages, Uint8Array.from(commit(ctx.deviceId, m[1] - 1))]; if (r.count !== undefined) r.count = r.messages.length; }
  },
  requests: [{ label: 'Setup that plays', bytes: askAll }, { label: 'System', bytes: askSystem }],
  unitSetup: [
    { name: 'Device ID', value: '17', where: '[EDIT], 0. System', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: '[EDIT]', value: 'lamp off', where: 'button on the panel', need: 'storing setups.', when: 'Storing' },
  ],
  coverage: 'Edits the setup that plays: zones, 16 parts, tone wheels with drawbars, two multi-effects with all 126 types, rhythm and arpeggio. Reads and stores all 100 setups and the system settings. Checked with its own operating system in an emulator, not on hardware.',
  objects: [
    {
      key: 'setup', page: 'Setup', icon: '♫', label: 'Setup', autoLoad: true, ...object('setup'), name: nameOf, category: (d) => categoryOf(toneAt(d, toneOffset(d[blockOf('internal').offset + IN.plays] & 15))),
      nameField: { ...NAME, help: 'Up to 12 letters, digits and signs.', send: (d, ctx) => [dt1(MODEL, ctx.deviceId, intToAddr(TEMP), Array.from(d.slice(0, 12)))] }, setName: (d, s) => { NAME.set(d, s); },
      toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
      sections: [{ key: 'zones', label: 'Keyboard' }, ...PART_NAMES.map((label, i) => ({ key: `p${i}`, label })), { key: 'wheels', label: 'Tone wheels' }, { key: 'mfx', label: 'Multi-effects' }, { key: 'fx', label: 'Chorus, reverb and EQ' }, { key: 'play', label: 'Rhythm and arpeggio' }, { key: 'common', label: 'Buttons, pedals and voices' }, ...ZONES.map((s, i) => ({ key: `x${i}`, label: `MIDI ${s}` }))],
      layout: [
        ...[...ZONES, 'Keyboard', 'Key touch', 'Tone', 'Part', 'Playing', 'Sound', 'MIDI'].map((group) => ({ group })),
        ...range(10, (i) => ({ group: WHEEL_CARD(i), rows: [{ label: '', keys: range(9, (k) => `w${i}_${2 + k}`) }] })), { group: 'Drawbars on the sliders' },
        ...['Effects', 'Multi-effect 1', 'Multi-effect 2', 'Chorus and delay', 'Reverb', 'Equalizer', 'Rhythm', 'Arpeggio', 'Pedals and knob', 'Sliders', 'Tone buttons upper', 'Tone buttons lower', 'Voice reserve', 'Keys', 'Controllers', 'Channel and program', 'Level and pan', 'Tuning', 'Portamento', 'Controller 1', 'Controller 2'].map((group) => ({ group })),
      ],
      groupInfo: {
        ...Object.fromEntries(ZONES.map((z) => [z, { note: 'Its tone is on the page of the part that it plays.' }])), Sound: { envelope: false }, 'Voice reserve': { note: 'Voices kept free for a part.' },
        ...Object.fromEntries(range(10, (i) => [WHEEL_CARD(i), { note: `The sound of tone 0${63 + i}.` }])),
        Effects: { note: 'With the source Fixed, the unit can load another effect into multi-effect 1 when you change other settings.' }, 'Tone buttons lower': { note: 'Tones above number 256 of a button work only when you store the setup and select it.' },
        Equalizer: { note: 'The curve shows the low and high bands as shelves.', eq: { range: 15, db: gainDb, bands: [band('lowshelf', 'Low'), band('peak', 'Mid'), band('highshelf', 'High')] } },
      },
      sendAll: { label: `Send to the ${N}`, memory: false, build: (d, ctx) => write('setup', d, ctx.deviceId) },
      note: 'Edits the setup that plays, heard at once.',
      generator: { exclude: [...ZONES, 'Keyboard', 'Key touch', 'Drawbars on the sliders', 'Rhythm', 'Sliders', 'Tone buttons upper', 'Tone buttons lower', 'Voice reserve', 'Pedals and knob', 'MIDI', 'Keys', 'Controllers', 'Controller 1', 'Controller 2', 'Channel and program', 'Level and pan', 'Portamento', 'Tuning', 'Tone', 'Effects'], parts: [{ key: 'parts', label: 'Parts', sections: PART_NAMES.map((_, i) => `p${i}`) }, { key: 'wheels', label: 'Tone wheels', sections: ['wheels'] }, { key: 'fx', label: 'Effects', sections: ['mfx', 'fx'] }] },
      multi: {
        page: 'MIDI channels', label: 'Parts', count: 16, section: (i) => `p${i}`, partLabel: (i) => PART_NAMES[i],
        columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Tone', params: ['Group', 'Tone'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }],
        note: 'The zones of the keyboard play the parts 1 to 4 at first, the rhythm plays part 10.',
      },
      slots: {
        label: 'Setups', banks: [[0, 'Setups']], count: COUNT, slotLabel: (_b, i) => num3(i + 1), name: nameOf, recall: (_b, i, ctx) => recall(ctx, i),
        fetch: (api, _b, i) => fetchStored(api, i), fetchName: async (api, _b, i) => nameOf(await fetchStored(api, i)),
        writable: () => true, store: (_b, i, ctx, d) => store(i, d, ctx.deviceId),
        note: () => 'Store takes three seconds. Do not switch the unit off in this time. With the control channel off, selecting sets it to 16.',
      },
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...object('system'), sections: [{ key: 'system', label: 'System' }, { key: 'sound', label: 'Sound Control' }, { key: 'piano', label: 'One Touch Piano' }, { key: 'epiano', label: 'One Touch E.Piano' }, { key: 'favorite', label: 'Favorites' }],
      layout: ['Tuning and level', 'MIDI', 'Pedals', 'Settings come from', 'V-LINK', 'Compressor', 'Compressor: low band', 'Compressor: mid band', 'Compressor: high band', ...['A', 'B'].flatMap((x) => [`Piano ${x}`, `Piano ${x} damper pedal resonance`, `Piano ${x} equalizer`]), ...['A', 'B'].flatMap((x) => [`E.Piano ${x}`, `E.Piano ${x} equalizer`]), 'Bank A', 'Bank B', 'Bank C', 'Bank D'].map((group) => ({ group })),
      groupInfo: { ...oneEq('onePiano', 'o', 'Piano'), ...oneEq('oneEpiano', 'e', 'E.Piano') },
      sendAll: { label: `Send to the ${N}`, memory: false, build: (d, ctx) => write('system', d, ctx.deviceId) },
      note: 'Used at once. To keep System, Sound Control and V-LINK settings, press [EDIT], then [F1 (WRITE)] on the unit.',
    },
  ],
  _test: { categoryOf, MODEL, BUILT, GROUPS, TONE_AT, TONES, WHEELS, MFX, FX_NAMES, CHORUS, REVERB, LAY, TR, tables, IN, blockOf, nameIn, toneAt, toneOffset, setFx, mirror, safe, defaults, write, store, commit, writes, packSetup, unpackSetup, recall, fromSyx, demo, typesOf, FIRST },
};
export default def;
