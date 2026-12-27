// The Roland Fantom FA-76 (2001), the first Fantom, from Roland's MIDI Implementation alone: no update of it is known.
// Its patches, rhythm sets and effects are the XV-5050's, byte for byte (model ID 00 10 too); its setup, system and performances lie
// where the Fantom-S has them, and only it has multitimbres. docs/devices/roland-fantom.md

import { readText } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import { categoryFromRoland } from '../../core/mainlib/categories.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import { xvBlocks, TONE_CARDS, ENVELOPES, NAME_HELP } from './roland-xv-build.js';
import { BLOCKS, TEXTS, GM2_PATCHES, GM2_RHYTHM } from './roland-xv-fw.js';
import { SRJV80_BOARDS } from './roland-srjv80.js';
import { addUnit, SRJV_TITLES, boardLabel, srxLabel, noteName, num3 } from './roland-xv-map.js';
import { xvTranslator, setXvName } from './roland-xv-translate.js';
import { SRX_BANKS, sentence, by } from './roland-fantom.js';
import { ROWS, NAMES } from './roland-fantom-fa76-data.js';

const ID = 'roland-fantom', N = 'Fantom FA-76', SHORT = 'FA-76';
export const MODEL = [0x00, 0x10];
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex4 = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const KEYS = range(88, (i) => 21 + i); // A0 to C8
const PARTS = 16;

// ------------------------------------------------------------------ addresses (document page 77)
const SETUP = A('01 00 00 00');
const SYSTEM = A('02 00 00 00');
const PLAY = A('1F 00 00 00'); // the sound of patch mode
const RHYTHM_AT = A('00 10 00 00'); // a rhythm set lies here above the patch of the same part
const TEMP = { performance: A('10 00 00 00'), multitimbre: A('19 00 00 00') };
const SOUNDS_OF = { p: A('11 00 00 00'), m: A('1A 00 00 00') }; // the sounds of the performance's and of the multitimbre's parts
const PART_STEP = A('00 20 00 00');
const partSound = (set, n) => SOUNDS_OF[set] + n * PART_STEP;
const USER = {
  patch: [A('30 00 00 00'), A('00 01 00 00'), 128], performance: [A('20 00 00 00'), A('00 01 00 00'), 64],
  multitimbre: [A('50 00 00 00'), A('00 01 00 00'), 16], rhythm: [A('40 00 00 00'), RHYTHM_AT, 16],
};
const userAddress = (kind, i) => USER[kind][0] + i * USER[kind][1];
const CHOOSE = { multitimbre: 1, performance: 4, patch: 7 }; // where the setup block names the sounds (bank MSB, LSB, program)
const MODE = { performance: 0, patch: 1, multitimbre: 2 };
const MODE_WORD = { performance: 'performance mode', patch: 'patch mode', multitimbre: 'multitimbre mode' };

// ------------------------------------------------------------------ the unit's tables
const CC = ['OFF', ...range(31, (i) => `CC${String(i + 1).padStart(2, '0')}`), 'OFF', ...range(63, (i) => `CC${i + 33}`)]; // 32 has no controller: off, as in the later Fantoms
const NOTES = range(128, noteName);
const PAN = range(128, (i) => (i < 64 ? `L${64 - i}` : i > 64 ? `${i - 64}R` : '0'));
function look(l) {
  if (['n', '+', 'x'].includes(l)) return l;
  if (l === 'n1') return range(128, (i) => String(i + 1));
  if (l === 'NOTE') return NOTES;
  if (l === 'TUNE') return range(2001, (i) => `${i > 1000 ? '+' : ''}${((i - 1000) / 10).toFixed(1)} cent`);
  if (l[0] === '#') { const [before, from, to, after] = l.slice(1).split('|'); return [...(before ? [before] : []), ...range(to - from + 1, (i) => String(Number(from) + i)), ...(after ? [after] : [])]; }
  const [first, ...rest] = l.split('|');
  return first === 'CC' ? [...CC, ...rest] : first === 'PAN' ? [...PAN, ...rest] : [first, ...rest];
}
const own = Object.fromEntries(Object.entries(ROWS).map(([k, l]) => [k, l.map((r) => [...r.slice(0, 5), look(r[5])])]));
// What the document marks as not used by the unit: outputs C, D and 5 to 8, parts 17 to 32, multi-partial patches, one shot mode, samples
const unused = (rows, ...at) => rows.map((r, i) => (at.includes(i) ? [...r.slice(0, 5), 'x'] : r));
const outputs = (rows, at) => rows.map((r, i) => (i === at ? [...r.slice(0, 5), TEXTS[r[5]].map((s, v) => [v, s]).filter(([v]) => (r[3] > 3 ? v < 3 || (v > 4 && v < 9) || v === 13 : v < 2))] : r));
const sources = (rows, ...at) => rows.map((r, i) => (at.includes(i) ? [...r.slice(0, 3), 16, r[4], TEXTS[r[5]].slice(0, 17)] : r));
const CONTROL = [[/^Beam/, 'D Beam'], [/^Knob/, 'Knobs'], [/^Switch \d/, 'Switches'], [/^Arpeggio/, 'Arpeggio'], [/^Pattern/, 'Rhythm pattern'], [/./, 'Tempo']];
const partRows = [...unused(outputs(BLOCKS.part, 30), 2, 3), ...own.partMore];
addUnit(ID, {
  rows: {
    ...own, eq: BLOCKS.eq.slice(0, 17),
    patch: outputs(unused(BLOCKS.patch, 13, 32), 38), tone: outputs(BLOCKS.tone, 16),
    rhythm: outputs(unused(BLOCKS.rhythm, 15), 16), key: outputs(BLOCKS.key, 27),
    pMfx: outputs(BLOCKS.pMfx, 4), pChorus: outputs(BLOCKS.pChorus, 2), pReverb: outputs(BLOCKS.pReverb, 2),
    perform: sources(unused(BLOCKS.perform, 14, 15, ...range(16, (i) => 32 + i), 49, 50), 12, 48, 51, 52), part: partRows,
  },
  cards: {
    setup: by([[/Bank|Program|^Sound/, 'Sounds'], [/^(MFX|Chorus|Reverb)/, 'Effects'], [/./, 'Keyboard']], own.setup),
    sysCommon: by([[/Scale Tune for/, 'Scale tune'], [/^System Control/, 'System controllers'], [/Channel|^Receive/, 'MIDI'], [/./, 'General']], own.sysCommon),
    eq: by([[/^EQ(\d)/, (n) => `EQ ${n}`], [/./, 'EQ']], BLOCKS.eq),
    sysCtl: by([[/^Transmit|Channel/, 'MIDI'], [/^Beam/, 'D Beam'], [/Pedal/, 'Pedals'], [/./, 'Keyboard']], own.sysCtl),
    patchCtl: by(CONTROL, own.patchCtl), rhythmCtl: by(CONTROL, own.rhythmCtl), perfCtl: by(CONTROL, own.perfCtl),
    perform: (i) => (i >= 48 ? 'Effect sources' : undefined),
    part: (i) => (i < 32 ? undefined : i < 33 ? 'Tone' : i < 36 ? 'Vibrato' : 'Scale tune'),
  },
});

// ------------------------------------------------------------------ banks (document pages 66 and 99)
const fixed = (label, msb, lsb, known) => ({ label, msb, lsb, from: 0, count: known.length, known });
const list = (s) => s.split('|');
const user = (kind, msb) => ({ label: 'USER', msb, lsb: 0, from: 0, count: USER[kind][2], user: true });
const JV = Object.keys(SRJV_TITLES).map(Number).filter((id) => id < 65);
const jv = (msb, names) => JV.flatMap((id) => {
  const known = names(id);
  return range(known && known.length > 128 ? 2 : 1, (h) => ({ label: `${boardLabel(id)}${h ? ' 129-256' : ''}`, msb, lsb: (id - 1) * 2 + h, from: h * 128, count: known ? Math.min(128, known.length - h * 128) : 128, board: true, ...(known ? { known: known.slice(h * 128, h * 128 + 128) } : {}) }));
});
const srx = (msb) => Object.entries(SRX_BANKS).flatMap(([id, l]) => l.map((lsb, k) => ({ label: `${srxLabel(Number(id))}${l.length > 1 ? ` ${k * 128 + 1}-${k * 128 + 128}` : ''}`, msb, lsb, from: k * 128, count: 128, board: true })));
export const BANKS = {
  patch: [user('patch', 87), ...Object.entries(NAMES.patch).map(([k, s], i) => fixed(`PRESET ${k}`, 87, 71 + i, list(s))),
    ...range(Math.max(...GM2_PATCHES.map((r) => r.length)), (v) => fixed(v ? `GM2 variation ${v}` : 'GM2', 121, v, range(128, (pc) => GM2_PATCHES[pc][v] ?? ''))),
    ...jv(89, (id) => SRJV80_BOARDS[id]?.patches), ...srx(93)],
  rhythm: [user('rhythm', 86), fixed('PRESET', 86, 71, list(NAMES.rhythm)), fixed('GM2', 120, 0, range(57, (pc) => GM2_RHYTHM[pc] ?? '')), ...jv(88, () => null), ...srx(92)],
  performance: [user('performance', 85), fixed('PRESET', 85, 64, list(NAMES.performance))],
  multitimbre: [user('multitimbre', 85), fixed('PRESET', 85, 64, list(NAMES.multitimbre))],
};
const bankIndex = (kind, msb, lsb) => BANKS[kind].findIndex((b) => b.msb === msb && b.lsb === lsb);
const kindOfBank = (msb, lsb) => ['patch', 'rhythm'].find((k) => bankIndex(k, msb, lsb) >= 0) ?? null;
const scanned = (ctx, kind, b) => ctx?.settings?.fantomNames?.[`${kind} ${b.msb}/${b.lsb}`] ?? null;
const soundName = (kind, b, i, ctx) => (b.known ? b.known[i] : b.user ? ctx?.names?.[kind]?.get(`${BANKS[kind].indexOf(b)}:${i}`) : scanned(ctx, kind, b)?.[i]) ?? '';
function bankOptions(kinds, now) {
  const out = kinds.flatMap((k) => BANKS[k].map((b) => [b.msb * 128 + b.lsb, `${k === 'rhythm' ? 'Rhythm ' : ''}${b.label}`]));
  return out.some(([v]) => v === now) ? out : [...out, [now, `Bank ${now >> 7}/${now & 127}`]];
}
function programOptions(kinds, msb, lsb, now, ctx) {
  const kind = kinds.find((k) => bankIndex(k, msb, lsb) >= 0);
  const b = kind && BANKS[kind][bankIndex(kind, msb, lsb)];
  const out = range(b?.count ?? 128, (i) => i).filter((i) => !b?.known || b.known[i] || i === now).map((i) => [i, `${num3((b?.from ?? 0) + i + 1)} ${b ? soundName(kind, b, i, ctx) : ''}`.trim()]);
  return out.some(([v]) => v === now) ? out : [...out, [now, num3(now + 1)]];
}

// ------------------------------------------------------------------ objects
const { build, soundPicker, defaults: first, cardOrder, nameFieldOf } = xvBlocks({ sysex: MODEL, model: ID, caps: { jv80: true, samples: false }, bankOptions, programOptions });
const style = (l) => sentence(l).replace(/^Midi/, 'MIDI');
const control = (l) => style(l).replace(/^(Beam|Arpeggio|Pattern) (.)/, (_, _w, c) => c.toUpperCase());
const target = { patch: 'patch', rhythm: 'patch' }; // 'patch' (patch mode), 'p3', 'm3': part 4 of the performance, of the multitimbre
const partOf = (kind) => { const t = target[kind]; return t && t !== 'patch' ? { set: t[0], mode: t[0] === 'p' ? 'performance' : 'multitimbre', n: Number(t.slice(1)) } : null; };
const soundAt = (kind) => { const p = partOf(kind); return (p ? partSound(p.set, p.n) : PLAY) + (kind === 'rhythm' ? RHYTHM_AT : 0); };
const fxBlocks = (base) => [
  { fw: 'pMfx', key: 'x', address: base + A('00 00 02 00'), section: 'mfx', group: 'MFX' },
  { fw: 'pChorus', key: 'c', address: base + A('00 00 04 00'), section: 'mfx', group: 'Chorus' },
  { fw: 'pReverb', key: 'r', address: base + A('00 00 06 00'), section: 'mfx', group: 'Reverb' },
];
const RB = PLAY + RHYTHM_AT;
const patchBuilt = build([
  { fw: 'patch', key: 'p', address: PLAY, section: 'common' }, ...fxBlocks(PLAY),
  { fw: 'tmt', key: 'm', address: PLAY + A('00 00 10 00'), section: 'tmt' },
  ...range(4, (n) => ({ fw: 'tone', key: `t${n}`, address: PLAY + A('00 00 20 00') + n * A('00 00 02 00'), section: `t${n}` })),
  { fw: 'patchCtl', key: 'z', address: PLAY + A('00 00 60 00'), section: 'ctl', label: control },
], (a) => a - PLAY + soundAt('patch'));
const rhythmBuilt = build([
  { fw: 'rhythm', key: 'r', address: RB, section: 'common' }, ...fxBlocks(RB),
  ...KEYS.map((k, i) => ({ fw: 'key', key: `k${k}`, address: RB + A('00 00 10 00') + i * A('00 00 02 00'), section: `k${k}` })),
  // The document prints 00 40 00 for this block, inside key 45. It lists it behind the last key, at 01 3E 00: 01 40 00 is where the Fantom-S has it.
  { fw: 'rhythmCtl', key: 'z', address: RB + A('00 01 40 00'), section: 'ctl', label: control },
], (a) => a - RB + soundAt('rhythm'));
/** A performance, or a multitimbre: the same without zones and controllers. */
const partsBuilt = (kind) => {
  const at = TEMP[kind];
  const built = build([
    { fw: 'perform', key: 'f', address: at, section: 'common', label: (l) => style(l).replace(/^MFX 1 source$/, 'MFX source') },
    ...['02', '08', '0A'].map((a, i) => ({ fw: 'pMfx', key: `x${i + 1}`, address: at + A(`00 00 ${a} 00`), section: 'mfx', group: `MFX ${i + 1}`, plain: !i, label: (l) => l.replace(/^MFX /, `MFX ${i + 1} `) })),
    { fw: 'pChorus', key: 'c', address: at + A('00 00 04 00'), section: 'mfx', group: 'Chorus' },
    { fw: 'pReverb', key: 'r', address: at + A('00 00 06 00'), section: 'mfx', group: 'Reverb' },
    ...range(PARTS, (n) => ({ fw: 'part', key: `p${n}`, address: at + A('00 00 20 00') + n * 128, section: `p${n}`, plain: true, label: (l) => style(l).replace(/^Part scale tune for /, '') })),
    ...(kind === 'performance' ? [
      ...range(PARTS, (n) => ({ fw: 'zone', key: `z${n}`, address: at + A('00 00 50 00') + n * 128, section: 'zones', group: `Zone ${n + 1}`, label: style })),
      { fw: 'perfCtl', key: 'k', address: at + A('00 00 60 00'), section: 'ctl', label: control },
    ] : []),
    ...range(16, (c) => ({ fw: 'midi', key: `h${c}`, address: at + A('00 00 10 00') + c * 128, section: 'midi', group: `Channel ${c + 1}`, label: style })),
  ]);
  for (const part of built.parts.filter((p) => p.fw === 'part')) soundPicker(built, part, 4, ['patch', 'rhythm'], ['Patch Bank', 'Patch Number']);
  for (const p of built.params) if (p.block === 'part') p.plain = p.label === 'Patch Bank' || p.label === 'Patch Number' ? p.label : p.plain;
  return built;
};
const perfBuilt = partsBuilt('performance'), multiBuilt = partsBuilt('multitimbre');
// bank and program of whatever is connected to MIDI OUT: numbers only
for (const p of perfBuilt.params) if (p.block === 'zone' && /program number|bank select/.test(p.label)) Object.assign(p, { options: range(p.max - p.min + 1, (i) => [i, p.max > 127 && i === 128 ? 'NO-SEND' : String(/program/.test(p.label) ? i + 1 : i)]), format: undefined, input: undefined });
const sysBuilt = build([
  { fw: 'setup', key: 's', address: SETUP, section: 'setup', label: style },
  { fw: 'sysCommon', key: 'g', address: SYSTEM, section: 'system', label: (l) => style(l).replace(/^Patch scale tune for /, '') },
  { fw: 'eq', key: 'e', address: SYSTEM + A('00 00 02 00'), section: 'eq', label: (l) => l.replace(/^EQ\d /, '') },
  { fw: 'sysCtl', key: 'k', address: SYSTEM + A('00 00 40 00'), section: 'ctl', label: style },
]);
soundPicker(sysBuilt, sysBuilt.parts[0], CHOOSE.multitimbre, ['multitimbre'], ['Multitimbre bank', 'Multitimbre']);
soundPicker(sysBuilt, sysBuilt.parts[0], CHOOSE.performance, ['performance'], ['Performance bank', 'Performance']);
soundPicker(sysBuilt, sysBuilt.parts[0], CHOOSE.patch, ['patch', 'rhythm'], ['Patch bank', 'Patch']);

// arpeggios and patterns by name; the document names 88 and 50 of the 128 numbers
for (const built of [patchBuilt, rhythmBuilt, perfBuilt]) for (const p of built.params) {
  if (!/Ctl$/.test(p.block) || !/^style$/i.test(p.label)) continue;
  const names = list(p.group === 'Arpeggio' ? NAMES.arpeggio : NAMES.pattern);
  Object.assign(p, { format: undefined, options: range(128, (i) => [i, `${num3(i + 1)} ${names[i] ?? ''}`.trim()]), program: true });
}

const BUILT = { system: sysBuilt, patch: patchBuilt, performance: perfBuilt, multitimbre: multiBuilt, rhythm: rhythmBuilt };
const LABEL = { system: 'System', patch: 'Patch', performance: 'Performance', multitimbre: 'Multitimbre', rhythm: 'Rhythm set' };
const PLURAL = { patch: 'User patches', performance: 'User performances', multitimbre: 'User multitimbres', rhythm: 'User rhythm sets' };
const partOffset = (kind, n) => BUILT[kind].parts.filter((p) => p.fw === 'part')[n];
const SWITCH1 = patchBuilt.params.find((p) => p.section === 'tmt' && /^Tone 1 switch$/i.test(p.label));
function defaults(built) {
  const d = first(built);
  if (built === perfBuilt || built === multiBuilt) built.parts.filter((p) => p.fw === 'part').forEach((p, n) => { d[p.offset] = n; d[p.offset + 1] = built === multiBuilt || !n ? 1 : 0; d.set(n === 9 ? [86, 71, 0] : [87, 71, 0], p.offset + 4); }); // the parts on their channels, a rhythm set on part 10; part 1 of a performance plays, and all parts of a multitimbre
  if (built === perfBuilt) built.parts.filter((p) => p.fw === 'zone').forEach((p, n) => { d[p.offset] = n; });
  if (built === patchBuilt) d[SWITCH1.offset] = 1; // a new patch can be heard
  return d;
}
const nameOf = (d) => readText(d, 0, 12);

// ------------------------------------------------------------------ reading and writing
// "Data requests must be made with a fixed starting address and size": whole blocks of the address map only, never a part of one.
const read = (api, a, size, opts) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size, opts);
const whereIs = (built, base) => (part) => (base === undefined ? built.rebase(part.address) : base + part.address - built.parts[0].address);
const chooser = (kind) => { const p = partOf(kind); return p ? partOffset(p.mode, p.n).address + 4 : SETUP + CHOOSE[kind === 'rhythm' ? 'patch' : kind]; };
const modeOf = (kind) => partOf(kind)?.mode ?? (kind === 'rhythm' ? 'patch' : kind);
/** The bank and program an object being edited was loaded from, read with the block they lie in. */
async function chosen(api, kind) {
  const p = partOf(kind);
  if (!p) return (await read(api, SETUP, sysBuilt.parts[0].size)).slice(...[0, 3].map((k) => k + chooser(kind) - SETUP));
  const part = partOffset(p.mode, p.n);
  return (await read(api, part.address, part.size)).slice(4, 7);
}
async function fetchParts(api, built, base) {
  const kind = base === undefined && (built === patchBuilt ? 'patch' : built === rhythmBuilt ? 'rhythm' : null);
  if (kind) {
    const [msb, lsb] = await chosen(api, kind);
    const is = kindOfBank(msb, lsb);
    const p = partOf(kind);
    if (is && is !== kind) throw new Error(`${p ? `Part ${p.n + 1}` : 'The sound of patch mode'} is ${is === 'rhythm' ? 'a rhythm set' : 'a patch'} now. Choose another part under Edit, or load a ${kind === 'patch' ? 'patch' : 'rhythm set'} from the list.`);
  }
  const out = defaults(built);
  const at = whereIs(built, base);
  for (const part of built.parts) {
    try { out.set(await read(api, at(part), part.size, part.fw === 'rhythmCtl' ? { timeout: 1200, retries: 0 } : undefined), part.offset); } catch (e) {
      if (e?.cancelled || part.fw !== 'rhythmCtl') throw e; // the one block whose address the document leaves in doubt: the rest of the set is good without it
      api.toast?.(`The ${SHORT} did not send the controller settings of this rhythm set. The Controllers page shows first values.`, 'warn');
    }
  }
  return out;
}
/** Every block in messages of up to 128 bytes, never cut inside a value. */
function writeParts(built, d, dev, base) {
  const inside = built.inside ??= new Set(built.params.flatMap((p) => range((p.nibbles || 1) - 1, (i) => p.offset + i + 1)));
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
  if ((aa === 1 || aa === 2) && bb === 0) return { object: 'system', base: SETUP, key: 'sys', label: 'System' };
  for (const [kind, at] of Object.entries(TEMP)) if (a >= at && a < at + A('00 01 00 00')) return { object: kind, base: at, key: kind, label: `${LABEL[kind]} being played` };
  const set = aa === 0x1f ? 'x' : aa >= 0x11 && aa <= 0x14 ? 'p' : aa >= 0x1a && aa <= 0x1d ? 'm' : null;
  if (set) {
    const low = bb & 31, n = set === 'x' ? 0 : (aa - (SOUNDS_OF[set] >> 21)) * 4 + (bb >> 5);
    const kind = !low ? 'patch' : low === 16 || low === 17 ? 'rhythm' : null;
    if (!kind || (set === 'x' && bb > 31)) return null;
    return { object: kind, base: (set === 'x' ? PLAY : partSound(set, n)) + (kind === 'rhythm' ? RHYTHM_AT : 0), key: `${kind}${set}${n}`, label: `${LABEL[kind]} of ${set === 'x' ? 'patch mode' : `${set === 'p' ? 'performance' : 'multitimbre'} part ${n + 1}`}` };
  }
  for (const [kind, [at, step, n]] of Object.entries(USER)) {
    const i = Math.floor((a - at) / step);
    if (i >= 0 && i < n) return { object: kind, base: at + i * step, key: `u${kind}${i}`, label: `User ${LABEL[kind].toLowerCase()} ${num3(i + 1)}` };
  }
  return null;
}
/** The block of the address map that an address lies in, or null. */
function blockAt(a) {
  const w = place(a);
  if (!w) return null;
  const { parts } = BUILT[w.object], at = a - w.base + parts[0].address;
  return parts.find((p) => at >= p.address && at < p.address + p.size) ?? null;
}
/** Do these messages fit this unit? 0: something lies outside its map; 2: with a block no XV has; 1: like an XV's. */
function prefer(msgs) {
  let proof = false;
  for (const m of msgs) {
    const p = parseDt1(m, MODEL);
    if (!p?.ok) continue;
    const a = addrToInt(p.addr), part = blockAt(a);
    if (!part || !blockAt(a + p.data.length - 1)) return 0;
    if (a >> 21 < 0x10 || /Ctl$|^zone$/.test(part.fw) || place(a).object === 'multitimbre' || (part.fw === 'part' && p.data.length === part.size)) proof = true;
  }
  return proof ? 2 : 1;
}
// A write the unit refuses gets no answer: the memory is read back. Bytes the unit does not use may come back otherwise.
const used = (built) => built.used ??= [...new Set(built.params.filter((p) => !p.hidden || p.group === 'Name').filter((p) => p.block !== 'rhythmCtl').flatMap((p) => range(p.nibbles || 1, (i) => p.offset + i)))];
async function stored(api, kind, i, data) {
  const got = await fetchParts(api, BUILT[kind], userAddress(kind, i));
  if (used(BUILT[kind]).every((k) => got[k] === data[k])) return true;
  api.toast?.(`Nothing was stored: the ${SHORT} did not take it. Is Exclusive Protect ON in its MIDI settings? Turn it OFF and store again.`, 'warn', 12000);
  return false;
}
const fromSyx = (built, kind) => (msgs) => {
  const d = defaults(built);
  let base = null;
  for (const m of msgs) {
    const p = parseDt1(m, MODEL);
    const w = p?.ok && place(addrToInt(p.addr));
    if (w && w.object === kind && (base === null || w.base === base) && lay(built, d, m, w.base)) base = w.base; // the first one of a dump
  }
  return base === null ? null : d;
};

// ------------------------------------------------------------------ selecting a sound
const dataOf = (ctx, object) => (ctx?.loaded?.has(object) ? ctx.data[object] : null);
const setMode = (ctx, mode) => { const s = dataOf(ctx, 'system'); if (s) s[0] = mode; return dt1(MODEL, ctx.deviceId, intToAddr(SETUP), [mode]); };
function keepChoice(ctx, kind, bytes) {
  const p = partOf(kind);
  if (p) dataOf(ctx, p.mode)?.set(bytes, partOffset(p.mode, p.n).offset + 4); else dataOf(ctx, 'system')?.set(bytes, chooser(kind) - SETUP);
}
function selectMsgs(ctx, kind, b, i) {
  const bytes = [b.msb, b.lsb, i];
  keepChoice(ctx, kind, bytes);
  return [setMode(ctx, MODE[modeOf(kind)]), dt1(MODEL, ctx.deviceId, intToAddr(chooser(kind)), bytes)];
}
const tempAt = (kind) => TEMP[kind] ?? soundAt(kind);
const readName = async (api, kind, a, opts) => nameOf(await read(api, a, BUILT[kind].parts[0].size, opts));
const MARK = 'reading name'; // written over the name first: a sound that is not there leaves it
const mark = (api, kind) => api.send(dt1(MODEL, api.ctx.deviceId, intToAddr(tempAt(kind)), Array.from(MARK, (c) => c.charCodeAt(0))));
async function loadedName(api, kind, ms) {
  const t0 = Date.now();
  for (;;) {
    await sleep(api.g?.demo ? 0 : 150);
    const n = await readName(api, kind, tempAt(kind), { timeout: 800, retries: 1 }).catch((e) => { if (e?.cancelled) throw e; return MARK; });
    if (n.trim() !== MARK) return n;
    if (Date.now() - t0 > ms) return null;
  }
}
async function selectSound(api, kind, b, i) {
  const [mode, choice] = selectMsgs(api.ctx, kind, b, i);
  api.send([mode]); // loads what the mode played last: the mark goes over that name
  mark(api, kind);
  api.send([choice]);
  const n = await loadedName(api, kind, api.g?.demo ? 0 : 3000);
  if (n === null) throw new Error(`The ${SHORT} did not load ${b.label} ${num3(b.from + i + 1)}.${b.board ? ' Is this board installed?' : ''}`);
  return n;
}
/** Names of a board: its sounds are selected one after the other; then what was there comes back, with its edits. */
async function scanBank(api, kind, bank, onName, stop) {
  const b = BANKS[kind][bank];
  if (b.user) { for (let i = 0; i < b.count && !stop?.(); i++) onName(i, await readName(api, kind, userAddress(kind, i))); return; }
  const mode = (await read(api, SETUP, sysBuilt.parts[0].size))[0], before = await chosen(api, kind);
  const kept = await fetchParts(api, BUILT[kind], tempAt(kind));
  const names = [];
  try {
    for (let i = 0; i < b.count && !stop?.(); i++) {
      mark(api, kind);
      api.send(selectMsgs(api.ctx, kind, b, i));
      const n = await loadedName(api, kind, api.g?.demo ? 0 : 1500);
      if (n === null) { api.toast(i ? `${b.label} holds ${i} sounds.` : `Nothing answers in ${b.label}.`, i ? 'info' : 'warn'); break; }
      names[i] = n; onName(i, n);
    }
  } finally {
    api.send([dt1(MODEL, api.ctx.deviceId, intToAddr(chooser(kind)), Array.from(before)), setMode(api.ctx, mode)]);
    keepChoice(api.ctx, kind, before);
    await sleep(api.g?.demo ? 0 : 500);
    api.send(writeParts(BUILT[kind], kept, api.ctx.deviceId, tempAt(kind)));
  }
  if (names.length) api.g.host.device.update({ fantomNames: { ...(api.ctx.settings?.fantomNames || {}), [`${kind} ${b.msb}/${b.lsb}`]: names } });
}
const slotsOf = (kind) => ({
  label: `${LABEL[kind]}${kind === 'patch' ? 'es' : 's'}`,
  banks: () => BANKS[kind].map((b, i) => [i, b.label]),
  count: (bank) => BANKS[kind][bank].count,
  slotLabel: (bank, i) => `${BANKS[kind][bank].label.replace(/ 129-256$/, '')} ${num3(BANKS[kind][bank].from + i + 1)}`,
  name: nameOf,
  names: (bank, ctx) => { const b = BANKS[kind][bank], s = b.known ?? scanned(ctx, kind, b); return b.user || !s ? null : range(b.count, (i) => s[i] ?? ''); },
  recall: (bank, i, ctx) => selectMsgs(ctx, kind, BANKS[kind][bank], i),
  play: async (api, bank, i) => { try { await selectSound(api, kind, BANKS[kind][bank], i); } catch (e) { if (e?.cancelled) throw e; api.toast(e.message, 'warn'); } },
  fetch: async (api, bank, i) => { await selectSound(api, kind, BANKS[kind][bank], i); return fetchParts(api, BUILT[kind], tempAt(kind)); },
  fetchName: async (api, bank, i) => { const b = BANKS[kind][bank]; return b.user ? readName(api, kind, userAddress(kind, i)) : b.known?.[i] ?? ''; },
  scanBank: (api, bank, onName, stop) => scanBank(api, kind, bank, onName, stop),
  scanNote: (bank) => (BANKS[kind][bank].user ? null : `The ${SHORT} tells these names only for the sound it plays, so each one is selected in turn. What was selected comes back afterwards, with its edits.`),
  store: (bank, i, ctx, data) => writeParts(BUILT[kind], data, ctx.deviceId, userAddress(kind, i)),
  stored: (api, _bank, i, data) => stored(api, kind, i, data),
  writable: (bank) => !!BANKS[kind][bank].user,
  namesOnOpen: (bank) => !!BANKS[kind][bank].user,
  autoNames: [0],
  note: (bank) => {
    const b = BANKS[kind][bank], p = partOf(kind);
    return `Play selects it ${p ? `on part ${p.n + 1} of the ${p.mode}` : `in ${MODE_WORD[modeOf(kind)]}`}; Edit also reads it.${b.user ? ' Store writes the editor\'s sound into this memory.' : b.board ? ' Needs this board in the unit.' : ''}`;
  },
});
const targetOf = (kind, title) => ({
  label: 'Edit', title,
  options: () => [['patch', 'Patch mode'], ...range(PARTS, (n) => [`p${n}`, `Performance part ${n + 1}`]), ...range(PARTS, (n) => [`m${n}`, `Multitimbre part ${n + 1}`])],
  value: () => target[kind], set: (v) => { target[kind] = v; },
});

// ------------------------------------------------------------------ simulator (demo mode, tests)
/** A unit that follows the document: it answers a request only for a whole block, in packets of up to 256 bytes. */
function simulate() {
  const mem = new Map();
  const sim = { protect: false, wrong: [], mem }; // protect: Exclusive Protect is ON; wrong: requests that fit no block
  const D = Object.fromEntries(Object.entries(BUILT).map(([k, b]) => [k, defaults(b)]));
  const each = (kind, f) => { const { parts } = BUILT[kind]; for (const p of parts) for (let i = 0; i < p.size; i++) f(p.address - parts[0].address + i, p.offset + i); };
  const put = (kind, to, d, name) => { each(kind, (at, o) => mem.set(to + at, d[o])); if (name) for (let i = 0; i < 12; i++) mem.set(to + i, name.charCodeAt(i) || 32); };
  const copy = (kind, from, to) => each(kind, (at) => mem.set(to + at, mem.get(from + at)));
  const WORD = { patch: 'Patch', performance: 'Perform', multitimbre: 'Multi', rhythm: 'Drums' };
  for (const [kind, [, , n]] of Object.entries(USER)) range(n, (i) => put(kind, userAddress(kind, i), D[kind], `${WORD[kind]} ${num3(i + 1)}`));
  const at3 = (a) => [mem.get(a), mem.get(a + 1), mem.get(a + 2)];
  function load(kind, [msb, lsb, pc], to) { // the simulated unit has no boards
    const b = BANKS[kind][bankIndex(kind, msb, lsb)];
    if (!b || b.board || pc >= b.count) return;
    if (b.user) copy(kind, userAddress(kind, pc), to); else if (b.known[pc]) put(kind, to, D[kind], b.known[pc]);
  }
  const sound = (three, base) => { const kind = kindOfBank(three[0], three[1]); if (kind) load(kind, three, base + (kind === 'rhythm' ? RHYTHM_AT : 0)); };
  const chosenParts = [['performance', 'p'], ['multitimbre', 'm']].flatMap(([kind, set]) => range(PARTS, (n) => ({ kind, at: partOffset(kind, n).address + 4, to: partSound(set, n) })));
  put('system', SETUP, D.system);
  for (const kind of Object.keys(TEMP)) put(kind, TEMP[kind], D[kind], `Demo ${WORD[kind]}`);
  for (const at of [PLAY, ...chosenParts.map((c) => c.to)]) { put('patch', at, D.patch, 'Demo Patch'); put('rhythm', at + RHYTHM_AT, D.rhythm, 'Demo Drums'); }
  sound(at3(SETUP + CHOOSE.patch), PLAY);
  for (const c of chosenParts) sound(at3(c.at), c.to);
  return Object.assign(sim, {
    handle(d) {
      if (d[0] !== 0xf0) return (d[0] & 0xf0) === 0xb0 || (d[0] & 0xf0) === 0xc0 ? [] : null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, ...IDENTITY, 0xf7]];
      if (d[1] !== 0x41 || !MODEL.every((b, i) => d[3 + i] === b)) return null;
      if (d[5] === 0x12) {
        const p = parseDt1(d, MODEL);
        if (!p?.ok) return [];
        const [a, n] = [addrToInt(p.addr), p.data.length];
        if (sim.protect && p.addr[0] >= 0x20) return [];
        p.data.forEach((b, i) => { if (mem.has(a + i)) mem.set(a + i, b); });
        const touches = (from) => a < from + 3 && a + n > from;
        if (touches(SETUP + CHOOSE.patch)) sound(at3(SETUP + CHOOSE.patch), PLAY);
        const whole = Object.keys(TEMP).filter((kind) => touches(SETUP + CHOOSE[kind]));
        for (const kind of whole) load(kind, at3(SETUP + CHOOSE[kind]), TEMP[kind]);
        for (const c of chosenParts) if (whole.includes(c.kind) || touches(c.at)) sound(at3(c.at), c.to);
        return [];
      }
      if (d[5] === 0x11) {
        const a = addrToInt(Array.from(d.slice(6, 10))), size = addrToInt(Array.from(d.slice(10, 14)));
        const block = blockAt(a), w = block && place(a);
        if (!block || a - w.base !== block.address - BUILT[w.object].parts[0].address || size !== block.size) { sim.wrong.push(`${hex4(a)} ${size}`); return []; }
        return range(Math.ceil(size / 256), (k) => dt1(MODEL, d[2], intToAddr(a + k * 256), range(Math.min(256, size - k * 256), (i) => mem.get(a + k * 256 + i))));
      }
      return [];
    },
  });
}

const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b);
function describe(raw) {
  const p = parseDt1(raw, MODEL);
  if (p) { const a = addrToInt(p.addr); return `${SHORT} DT1 ${hex4(a)} (${p.data.length} bytes)${place(a) ? `: ${place(a).label}` : ''}${p.ok ? '' : ' checksum error'}`; }
  if (isOurs(raw) && raw[5] === 0x11) return `${SHORT} RQ1 ${hex4(addrToInt(Array.from(raw.slice(6, 10))))} size ${addrToInt(Array.from(raw.slice(10, 14)))}`;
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
    if (w.object && w.object !== 'system' && a === w.base && p.data.length >= 12) it.name = readText(p.data, 0, 12);
  }
  return [...items.values()];
}

// ------------------------------------------------------------------ the shared library
// Patches and rhythm sets go to and from the XV family as they are; a performance has other parts than an XV's and goes over by its values.
const unit = { id: ID, name: SHORT, partCount: PARTS, rhythmBanks: [86, 88, 92, 120] };
const TR = xvTranslator({ patch: patchBuilt, performance: perfBuilt, rhythm: rhythmBuilt }, unit);
const SETS = {
  performance: xvTranslator({ patch: patchBuilt, performance: perfBuilt, rhythm: rhythmBuilt }, { ...unit, family: 'roland-fantom-fa76' }),
  multitimbre: xvTranslator({ patch: patchBuilt, performance: multiBuilt, rhythm: rhythmBuilt }, { ...unit, family: 'roland-fantom-fa76-multi' }),
};

// ------------------------------------------------------------------ the definition
const IDENTITY = [0x10, 0x01, 0x02, 0x02, 0x03, 0x03, 0x00, 0x00];
const syx = (kind) => {
  const built = BUILT[kind];
  return {
    init: () => defaults(built), params: built.params, size: built.size,
    receive: (raw, data) => { const d = Uint8Array.from(data); return lay(built, d, raw) ? d : null; },
    sendAll: { label: `Send to ${SHORT}`, memory: false, build: (d, ctx) => writeParts(built, d, ctx.deviceId) },
    toSyx: (d, ctx) => writeParts(built, d, ctx.deviceId, built.parts[0].address).flat(),
    fromSyx: fromSyx(built, kind), fetch: (api) => fetchParts(api, built),
  };
};
const ask = (kind, base) => (ctx) => BUILT[kind].parts.flatMap((p) => rq1(MODEL, ctx.deviceId, intToAddr(base + p.address - BUILT[kind].parts[0].address), p.size));
const KINDS = Object.keys(USER);
const dumpOf = (kind) => range(USER[kind][2], (i) => ({ label: `User ${LABEL[kind].toLowerCase()} ${num3(i + 1)}`, entry: PLURAL[kind], group: PLURAL[kind], bytes: ask(kind, userAddress(kind, i)) }));
const STORE = 'Another selection replaces it: Store keeps it in a user memory.';
const CTL = { 'D Beam': {}, Knobs: {}, Switches: {} };
const ARP = { Arpeggio: { note: 'Roland names 88 styles. Each has up to 12 variations.' } };
const partsObject = (kind, page, icon, extra) => ({
  key: kind, page, icon, label: LABEL[kind], ...syx(kind),
  setName: setXvName, toCommon: (d) => SETS[kind].perfToCommon(d), fromCommon: (c, base) => SETS[kind].perfFromCommon(c, base),
  sections: [{ key: 'common', label: 'Common' }, { key: 'mfx', label: 'Effects' }, ...extra.sections, { key: 'midi', label: 'MIDI by channel' }, ...range(PARTS, (n) => ({ key: `p${n}`, label: `Part ${n + 1}` }))],
  sectionLabel: 'Part', cols: 3, groupInfo: extra.groupInfo, name: nameOf, nameField: nameFieldOf(BUILT[kind]),
  multi: {
    page: extra.multiPage, label: 'Parts', count: PARTS, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}`,
    columns: [
      { label: 'Receive', params: ['Receive switch'], role: 'on' }, { label: 'Channel', params: ['Receive channel'], role: 'channel' },
      { label: 'Patch', params: ['Patch Bank', 'Patch Number'], role: 'patch' }, { label: 'Level', params: ['Part level'] }, { label: 'Pan', params: ['Part pan'] },
      { label: 'Key range', params: ['Key range Lower', 'Key range Upper'] },
    ],
    note: `The ${SHORT} plays these parts in ${MODE_WORD[kind]} (System page: Sound mode). A Rhythm bank gives a part a rhythm set. Store the ${kind} to keep the setup.`,
  },
  note: extra.note, slots: slotsOf(kind),
});

const def = {
  unitSetup: [
    { name: 'Rx Exclusive', value: 'ON', where: 'SYSTEM: MIDI', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'SYSTEM: MIDI', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Exclusive Protect', value: 'OFF', where: 'SYSTEM: MIDI', need: 'storing in the user memories.' },
    { name: 'Tx Edit Data', value: 'ON', where: 'SYSTEM: MIDI', need: 'following what you change on the unit.' },
  ],
  coverage: `Edits patches, rhythm sets, performances, multitimbres and the system settings. The sequencer, songs and the GS part settings are not here. Made from Roland's MIDI document alone: not checked in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 25,
  gapAfter: (raw) => { // the unit loads a sound when its bank or number is written
    const p = isOurs(raw) ? parseDt1(raw, MODEL) : null;
    if (!p?.ok) return 0;
    const [a, n] = [addrToInt(p.addr), p.data.length];
    if (a >= SETUP && a < SETUP + 10) return 150;
    return Object.keys(TEMP).some((kind) => range(PARTS, (i) => partOffset(kind, i)).some((q) => a < q.address + 7 && a + n > q.address + 4)) ? 150 : 0;
  },
  speedTest: { target: { object: 'patch', label: 'Patch' } },
  describe, simulate, libraryItems, prefer,
  // the same family and model numbers as the XV-5050; the revision tells them apart
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && IDENTITY.slice(0, 6).every((b, i) => raw[6 + i] === b),
  recognise: (raw) => { const p = parseDt1(raw, MODEL); return !!p?.ok && !!place(addrToInt(p.addr)); },
  isOwn: isOurs,
  isRequest: (raw) => isOurs(raw) && raw[5] === 0x11,
  fullDump: ['System', ...KINDS.flatMap(dumpOf), 'Performance being played', 'Multitimbre being played', 'Patch of patch mode'],
  objects: [
    {
      key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', autoLoad: true, ...syx('patch'),
      category: (d) => categoryFromRoland(d[12]), setCategory: (d, c) => TR.setCategory(d, c),
      setName: setXvName, toCommon: (d) => TR.patchToCommon(d), fromCommon: (c, base) => TR.patchFromCommon(c, base),
      sections: [{ key: 'common', label: 'Common' }, { key: 'tmt', label: 'Tone mix' }, ...range(4, (n) => ({ key: `t${n}`, label: `Tone ${n + 1}` })), { key: 'mfx', label: 'Effects' }, { key: 'ctl', label: 'Controllers' }],
      cols: 3, groupInfo: { ...ENVELOPES, ...CTL, ...ARP }, layout: cardOrder(patchBuilt, TONE_CARDS), name: nameOf, nameField: nameFieldOf(patchBuilt),
      target: targetOf('patch', 'The patch of patch mode, or the one a part plays'),
      note: `Edits the patch being played, heard at once. ${STORE}`,
      slots: slotsOf('patch'),
    },
    {
      ...partsObject('performance', 'Performance', '▦', {
        sections: [{ key: 'zones', label: 'Zones' }, { key: 'ctl', label: 'Controllers' }], groupInfo: { ...CTL, ...ARP }, multiPage: 'MIDI channels',
        note: 'Edits the performance being played. To edit the sound of a part, choose the part under Edit on the Patch or Rhythm set page.',
      }),
    },
    {
      ...partsObject('multitimbre', 'Multitimbre', '▥', {
        sections: [], groupInfo: {}, multiPage: 'Multitimbre channels',
        note: 'Edits the multitimbre being played: 16 parts for a sequencer. To edit the sound of a part, choose the part under Edit on the Patch or Rhythm set page.',
      }),
    },
    {
      key: 'rhythm', page: 'Rhythm set', icon: '▤', label: 'Rhythm set', ...syx('rhythm'),
      setName: setXvName, toCommon: (d) => TR.rhythmToCommon(d), fromCommon: (c, base) => TR.rhythmFromCommon(c, base),
      sections: [{ key: 'common', label: 'Common' }, { key: 'mfx', label: 'Effects' }, { key: 'ctl', label: 'Controllers' }, ...KEYS.map((k) => ({ key: `k${k}`, label: `Key ${k} ${noteName(k)}` }))],
      sectionLabel: 'Key', cols: 3, groupInfo: { ...ENVELOPES, ...CTL }, layout: cardOrder(rhythmBuilt, TONE_CARDS), name: nameOf,
      nameField: [nameFieldOf(rhythmBuilt), ...KEYS.map((k, i) => {
        const keys = rhythmBuilt.params.filter((p) => p.section === `k${k}` && p.group === 'Name').map((p) => p.key);
        return { ...byteName({ at: rhythmBuilt.parts[4 + i].offset, length: 12 }), chars: charRange(32, 126), help: NAME_HELP, label: 'Key name', section: `k${k}`, card: 'Name', keys, send: (d, ctx, before) => paramChanges(rhythmBuilt, keys, d, ctx, before) };
      })],
      target: targetOf('rhythm', 'The rhythm set of patch mode, or the one a part plays'),
      note: `Edits the rhythm set being played, one key at a time, with up to four waves on each key. ${STORE}`,
      slots: slotsOf('rhythm'),
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...syx('system'), cols: 3,
      sections: [{ key: 'setup', label: 'Setup' }, { key: 'system', label: 'System' }, { key: 'eq', label: 'EQ' }, { key: 'ctl', label: 'Controllers' }],
      note: 'Sound mode and Sounds are what the unit plays now: changing them switches it. Roland\'s document does not say if the other settings stay after power off.',
    },
  ],
  requests: [
    { label: 'System', bytes: ask('system', SETUP) }, { label: 'Performance being played', bytes: ask('performance', TEMP.performance) },
    { label: 'Multitimbre being played', bytes: ask('multitimbre', TEMP.multitimbre) }, { label: 'Patch of patch mode', bytes: ask('patch', PLAY) },
    ...KINDS.map((k) => ({ label: PLURAL[k], bytes: (ctx) => range(USER[k][2], (i) => ask(k, userAddress(k, i))(ctx)).flat() })),
  ],
  templates: [
    ...Object.entries(MODE).map(([k, m]) => ({ label: MODE_WORD[k].replace(/^./, (c) => c.toUpperCase()), bytes: (ctx) => setMode(ctx, m) })),
    { label: 'GM System On', bytes: () => [0xf0, 0x7e, 0x7f, 0x09, 0x01, 0xf7] }, { label: 'GM2 System On', bytes: () => [0xf0, 0x7e, 0x7f, 0x09, 0x03, 0xf7] },
  ],
};

export default def;
export const _test = { ID, BUILT, BANKS, USER, TEMP, PLAY, SETUP, SYSTEM, RHYTHM_AT, defaults, place, blockAt, prefer, target, partSound, partOffset, userAddress, writeParts, fetchParts, selectMsgs, stored };
