// The Roland XV family (XV-3080, XV-88, XV-5080, XV-5050): one editor, made for a unit by xv({...}). The four share the
// SysEx model ID 00 10 and the address map; ranges, first values and texts are each unit's own (roland-xv-fw.js, labels and
// controls in roland-xv-map.js). docs/devices/roland-xv-5050.md has the address map and where each fact comes from.
//
// Bank select and program number are kept as one group of three bytes (MSB, LSB, program) in the system block (the
// performance and the patch being played) and in every performance part. The unit loads the sound as soon as one of them is
// written (XV-3080 1.11: 0xE9EB48 compares each write with the list at 0xD3DF5E, then 0xE9DF48 loads), so selecting needs
// no MIDI channel and no receive switch.

import { readText, readParam, writeParam } from '../../core/model/memmap.js';
import { rq1, dt1, dt1Chunks, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import { categoryFromRoland } from '../../core/mainlib/categories.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import { GM2_PATCHES, GM2_RHYTHM } from './roland-xv-fw.js';
import { SRJV80_BOARDS } from './roland-srjv80.js';
import { boardLists } from './roland-jv-boards.js';
import { blockParams, rowsOf, fxFirst, fxTypes, FX, SRJV_TITLES, SRX_TITLES, boardLabel, srxLabel, noteName, num3 } from './roland-xv-map.js';
import { xvTranslator, setXvName } from './roland-xv-translate.js';

export const MODEL = [0x00, 0x10];
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex4 = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');

// addresses
const SELECT_PERF = A('00 00 00 0E');
const SELECT_PATCH = A('00 00 00 12');
const TEMP_PERF = A('10 00 00 00');
const TEMP_PATCH = A('1F 00 00 00'); // patch mode
const RHYTHM_AT = A('00 10 00 00'); // the rhythm set lies 10 00 00 above the patch of the same part
const partPatch = (p) => A('11 00 00 00') + p * A('00 20 00 00');
const USER = { performance: A('20 00 00 00'), patch: A('30 00 00 00'), rhythm: A('40 00 00 00') };
const USER_STEP = { performance: A('00 01 00 00'), patch: A('00 01 00 00'), rhythm: RHYTHM_AT };
export const userAddress = (kind, n) => USER[kind] + n * USER_STEP[kind];
const NAME_HELP = 'Letters, digits, space and ASCII punctuation';
const KEYS = range(88, (i) => 21 + i); // A0 to C8

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
// SRX boards answer on banks of their own ROM headers; these are the numbers Roland gives them (not in any XV update)
const SRX_BANKS = { 1: [0], 2: [1], 3: [2], 4: [3], 5: [4, 5, 6], 6: [7, 8, 9, 10], 7: [11, 12, 13, 14], 8: [15, 16, 17, 18], 9: [19, 20, 21, 22], 10: [23], 11: [24], 12: [26] };
const key3 = (msb, lsb) => `${msb}/${lsb}`;

/** Banks of a kind of sound: [{label, msb, lsb, count, user, names, group}] (decoders: XV-3080 0xEA1B10, XV-5050 0x6403EA). */
function banksOf(cfg) {
  const { presets, card, jv80, userRhythm } = cfg;
  const cards = card ? range(8, (i) => i) : [];
  const jv = jv80 ? Object.keys(SRJV_TITLES).map(Number) : [];
  const [jvMsb, jvLsb] = [(id, m) => (id < 65 ? m : m + 2), (id) => (id < 65 ? id - 1 : id - 65) * 2];
  const jvBanks = (m, kind) => jv.flatMap((id) => {
    const n = kind === 'patch' ? SRJV80_BOARDS[id]?.patches?.length ?? 256 : 128;
    return range(n > 128 ? 2 : 1, (h) => ({ label: `${boardLabel(id)}${n > 128 ? (h ? ' 129-256' : ' 1-128') : ''}`, msb: jvMsb(id, m), lsb: jvLsb(id) + h, from: h * 128, count: Math.min(128, n - h * 128), board: id, known: kind === 'patch' ? SRJV80_BOARDS[id]?.patches?.slice(h * 128, h * 128 + 128) ?? null : null }));
  });
  // the second half of a board whose list ends at 128 or before: offered when the board turns out to hold other patches
  const more = (m) => jv.filter((id) => (SRJV80_BOARDS[id]?.patches?.length ?? 256) <= 128).map((id) => ({ label: `${boardLabel(id)} 129-256`, msb: jvMsb(id, m), lsb: jvLsb(id) + 1, from: 128, count: 128, board: id, known: null, extra: true }));
  const srx = (m) => Object.entries(SRX_BANKS).flatMap(([id, l]) => l.map((lsb, k) => ({ label: `${srxLabel(Number(id))}${l.length > 1 ? ` ${k * 128 + 1}-${k * 128 + 128}` : ''}`, msb: m, lsb, from: k * 128, count: 128, board: `SRX${id}` })));
  const gm = range(Math.max(...GM2_PATCHES.map((r) => r.length)), (v) => ({ label: v ? `GM2 variation ${v}` : 'GM2', msb: 121, lsb: v, count: 128, known: range(128, (pc) => GM2_PATCHES[pc][v] ?? '') }));
  const group = (m, n) => range(n, (i) => ({ label: `PR-${LETTERS[i]}`, msb: m, lsb: 64 + i, count: 128 }));
  return {
    patch: [{ label: 'USER', msb: 87, lsb: 0, count: 128, user: true }, ...cards.map((i) => ({ label: `CARD ${LETTERS[i]}`, msb: 87, lsb: 32 + i, count: 128, card: true })), ...group(87, presets), ...gm, ...jvBanks(89, 'patch'), ...srx(93), ...more(89)],
    rhythm: [{ label: 'USER', msb: 86, lsb: 0, count: userRhythm, user: true }, ...cards.map((i) => ({ label: `CARD ${LETTERS[i]}`, msb: 86, lsb: 32 + i, count: 128, card: true })), ...group(86, 1).map((b) => ({ ...b, label: 'PRESET' })),
      { label: 'GM2', msb: 120, lsb: 0, count: 128, known: range(128, (pc) => GM2_RHYTHM[pc] ?? '') }, ...jvBanks(88, 'rhythm'), ...srx(92)],
    performance: [{ label: 'USER', msb: 85, lsb: 0, count: 64, user: true }, ...cards.map((i) => ({ label: `CARD ${LETTERS[i]}`, msb: 85, lsb: 32 + i, count: 64, card: true })), { label: 'PRESET', msb: 85, lsb: 64, count: 128 }],
  };
}

/**
 * cfg: {
 *   id, name, model ('5050', a key of roland-xv-fw.js DIFFS), identity (reply bytes after 41),
 *   presets (preset patch banks), card, jv80 (takes SR-JV80 boards), samples (plays user samples), keyboard (has keys), eq (has an EQ page),
 *   userRhythm, own (block sizes or values only this unit has: a test on a DT1), unitSetup, coverage }
 */
export function xv(cfg) {
  const { name: N, model } = cfg;
  const caps = { jv80: cfg.jv80, samples: cfg.samples };
  const BANKS = banksOf(cfg);
  const sizeOf = (fw) => rowsOf(model, fw).reduce((s, r) => s + r[1], 0);

  // ------------------------------------------------------------------ names of banks and numbers
  // SR-JV80 patches: a board can hold others than its built-in list (roland-jv-boards.js)
  const LIST = boardLists(SRJV80_BOARDS);
  const ownOf = (kind, b, ctx) => (kind === 'patch' && typeof b.board === 'number' ? LIST.own(b.board, ctx) : null);
  const knownOf = (kind, b, ctx) => { const o = ownOf(kind, b, ctx); return o ? range(countOf(kind, b, ctx), (i) => o.names[b.from + i] ?? null) : b.known; };
  function countOf(kind, b, ctx) {
    const o = ownOf(kind, b, ctx);
    return o ? Math.max(0, Math.min(128, (o.count ?? 256) - b.from)) : b.count;
  }
  const offered = (kind, b, ctx) => !b.extra || !!ownOf(kind, b, ctx);
  const readNames = (ctx, kind, b) => ctx?.settings?.xvNames?.[`${kind} ${key3(b.msb, b.lsb)}`] ?? null;
  const bankIndex = (kind, msb, lsb) => BANKS[kind].findIndex((b) => b.msb === msb && b.lsb === lsb);
  function soundName(kind, b, i, ctx) {
    if (b.user) return ctx?.names?.[kind]?.get(`${BANKS[kind].indexOf(b)}:${i}`) ?? '';
    return knownOf(kind, b, ctx)?.[i] ?? readNames(ctx, kind, b)?.[i] ?? '';
  }
  const kindOfBank = (msb, lsb) => ['patch', 'rhythm'].find((k) => bankIndex(k, msb, lsb) >= 0) ?? null;
  /** Bank (MSB x 128 + LSB) of a part or of patch mode as a list: patches first, then rhythm sets. */
  function bankOptions(kinds, now, ctx) {
    const out = kinds.flatMap((k) => BANKS[k].filter((b) => offered(k, b, ctx)).map((b) => [b.msb * 128 + b.lsb, `${kinds.length > 1 && k === 'rhythm' ? 'Rhythm ' : ''}${b.label}`]));
    return out.some(([v]) => v === now) ? out : [...out, [now, `Bank ${now >> 7}/${now & 127}`]];
  }
  function programOptions(kinds, msb, lsb, now, ctx) {
    const kind = kinds.find((k) => bankIndex(k, msb, lsb) >= 0);
    const b = kind && BANKS[kind][bankIndex(kind, msb, lsb)];
    const named = b?.known?.some((x) => x === '');
    const list = range(b ? countOf(kind, b, ctx) : 128, (i) => i).filter((i) => !named || b.known[i] || i === now).map((i) => { const n = b ? soundName(kind, b, i, ctx) : ''; return [i, `${num3((b?.from ?? 0) + i + 1)}${n ? ` ${n}` : ''}`]; });
    return list.some(([v]) => v === now) ? list : [...list, [now, num3(now + 1)]];
  }

  // ------------------------------------------------------------------ objects from blocks
  /** blocks: [{fw, key, address, section, group?, label?(l)}]; rebase(address): where the object being edited lies. */
  function build(blocks, rebase = (a) => a) {
    const params = [];
    const parts = [];
    let offset = 0;
    for (const b of blocks) {
      const size = sizeOf(b.fw);
      parts.push({ address: b.address, offset, size, fw: b.fw, section: b.section });
      for (const q of blockParams(model, b.fw, { group: b.group, caps })) {
        const at = q.offset;
        const p = { ...q, key: `${b.key}_${q.index}`, section: b.section, offset: offset + at, address: b.address + at };
        if (b.label) p.label = b.label(p.label);
        // the card's name is left out on the card: what stays starts with a capital
        if (p.label.startsWith(`${p.group} `)) p.label = `${p.group} ${p.label.charAt(p.group.length + 1).toUpperCase()}${p.label.slice(p.group.length + 2)}`;
        const typeOffset = offset;
        p.typeOffset = typeOffset;
        const raw = { nibbles: p.nibbles, offset: p.offset, bias: p.bias };
        p.read = (d) => readParam(d, raw);
        if (q.dynamic) p.dynamic = (d, ctx) => q.dynamic(d, ctx, p);
        const n = p.nibbles || 1;
        p.send = (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(rebase(p.address)), Array.from(d.slice(p.offset, p.offset + n)));
        if (p.fx) {
          // chosen on the page: the type's first values; from one sound to another (from): the sound's own
          const f = FX[p.fx];
          p.after = (d, v) => { d.set(fxFirst(model, p.fx, v), typeOffset + f.first); return null; };
          p.send = (v, ctx, d, from) => [
            dt1(MODEL, ctx.deviceId, intToAddr(rebase(p.address)), [v]),
            ...dt1Chunks(MODEL, ctx.deviceId, intToAddr(rebase(p.address) + f.first), from ? d.slice(typeOffset + f.first, typeOffset + f.first + f.params * 4) : Uint8Array.from(fxFirst(model, p.fx, v))),
          ];
        }
        delete p.kind;
        params.push(p);
      }
      offset += size;
    }
    return { size: offset, params, parts, rebase };
  }
  /** Three bytes MSB, LSB, program as a bank list and a program list: the unit loads the sound, so all three go out. */
  function soundPicker(built, part, first, kinds, labels) {
    const at = part.offset + first;
    const row = (l) => built.params.find((p) => p.offset === at + l);
    const [m, l, p] = [row(0), row(1), row(2)];
    const send = (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(built.rebase(part.address + first)), Array.from(d.slice(at, at + 3)));
    Object.assign(m, {
      label: labels[0], size: 2, min: 0, max: 0x3fff, default: m.default * 128 + l.default, relayout: true, input: undefined, send,
      get: (d) => d[at] * 128 + d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; },
      dynamic: (d, ctx) => ({ options: bankOptions(kinds, d[at] * 128 + d[at + 1], ctx) }), bank: true,
    });
    Object.assign(p, { label: labels[1], send, dynamic: (d, ctx) => ({ options: programOptions(kinds, d[at], d[at + 1], d[at + 2], ctx) }), format: undefined, options: undefined, program: true });
    built.params.splice(built.params.indexOf(l), 1);
  }

  const defaults = (built) => {
    const d = new Uint8Array(built.size);
    for (const p of built.params) if (!p.dynamic || !p.get) writeParam(d, { ...p, dynamic: undefined, options: undefined }, p.default); else p.set(d, p.default);
    return d;
  };

  const target = { patch: { key: 'patch', part: null }, rhythm: { key: 'patch', part: null } };
  const tempBase = (kind) => (target[kind].part === null ? TEMP_PATCH : partPatch(target[kind].part)) + (kind === 'rhythm' ? RHYTHM_AT : 0);

  const fxBlocks = (base, prefix = '') => [
    { fw: 'pMfx', key: `${prefix}x`, address: base + A('00 00 02 00'), section: 'mfx', group: 'MFX' },
    { fw: 'pChorus', key: `${prefix}c`, address: base + A('00 00 04 00'), section: 'mfx', group: 'Chorus' },
    { fw: 'pReverb', key: `${prefix}r`, address: base + A('00 00 06 00'), section: 'mfx', group: 'Reverb' },
  ];
  const patchBuilt = build([
    { fw: 'patch', key: 'p', address: TEMP_PATCH, section: 'common' }, ...fxBlocks(TEMP_PATCH),
    { fw: 'tmt', key: 'm', address: TEMP_PATCH + A('00 00 10 00'), section: 'tmt' },
    ...range(4, (n) => ({ fw: 'tone', key: `t${n}`, address: TEMP_PATCH + A('00 00 20 00') + n * A('00 00 02 00'), section: `t${n}` })),
    // the 88 split keys of a multi-partial patch: partials are samples, which only a unit with sample memory has
    ...(cfg.samples ? KEYS.map((k, i) => ({ fw: 'split', key: `s${k}`, address: TEMP_PATCH + A('00 00 30 00') + i * A('00 00 00 20'), section: 'split', group: `Key ${k} ${noteName(k)}` })) : []),
  ], (a) => a - TEMP_PATCH + tempBase('patch'));

  const RB = TEMP_PATCH + RHYTHM_AT;
  const rhythmBuilt = build([
    { fw: 'rhythm', key: 'r', address: RB, section: 'common' }, ...fxBlocks(RB),
    ...KEYS.map((k, i) => ({ fw: 'key', key: `k${k}`, address: RB + A('00 00 10 00') + i * A('00 00 02 00'), section: `k${k}` })),
  ], (a) => a - RB + tempBase('rhythm'));

  const perfBuilt = build([
    { fw: 'perform', key: 'f', address: TEMP_PERF, section: 'common' }, ...fxBlocks(TEMP_PERF),
    ...range(16, (c) => ({ fw: 'midi', key: `h${c}`, address: TEMP_PERF + A('00 00 10 00') + c * 128, section: 'midi', group: `Channel ${c + 1}` })),
    ...range(32, (n) => ({ fw: 'part', key: `p${n}`, address: TEMP_PERF + A('00 00 20 00') + n * 128, section: `p${n}` })),
    { fw: 'pKeyboard', key: 'kb', address: TEMP_PERF + A('00 00 40 00'), section: 'zones', group: 'Keyboard, arpeggio and beam' },
    ...range(16, (n) => ({ fw: 'zone', key: `z${n}`, address: TEMP_PERF + A('00 00 50 00') + n * 128, section: 'zones', group: `Zone ${n + 1}` })),
  ]);
  const PART = perfBuilt.parts.filter((p) => p.fw === 'part');
  for (const part of PART) soundPicker(perfBuilt, part, 4, ['patch', 'rhythm'], ['Patch Bank', 'Patch Number']);

  const sysBuilt = build([
    { fw: 'system', key: 's', address: 0, section: 'common' },
    { fw: 'eq', key: 'e', address: A('00 00 02 00'), section: 'eq' },
    ...range(32, (n) => ({ fw: 'scale', key: `c${n}`, address: A('00 00 10 00') + n * 128, section: 'scale', group: `Part ${n + 1}`, label: (l) => l.replace('Scale Tune for ', '') })),
    { fw: 'keyboard', key: 'k', address: A('00 00 40 00'), section: 'keyboard', group: 'Keyboard and controllers' },
  ]);
  soundPicker(sysBuilt, sysBuilt.parts[0], 14, ['performance'], ['Performance Bank', 'Performance Number']);
  soundPicker(sysBuilt, sysBuilt.parts[0], 18, ['patch', 'rhythm'], ['Patch Bank', 'Patch Number']);
  for (const p of sysBuilt.params) {
    if (p.section !== 'eq') continue;
    const m = /^EQ(\d) (.*)$/.exec(p.label);
    p.group = m ? `EQ ${m[1]}` : 'EQ';
    if (m) p.label = m[2];
  }
  for (const p of perfBuilt.params) {
    if (p.section !== 'zones') continue;
    if (/Bank Select LSB/.test(p.label)) p.input = 'number';
    // a bank and program of whatever is connected to MIDI OUT: numbers only
    if (/Bank Select MSB|Program Number/.test(p.label)) Object.assign(p, { options: range(p.max - p.min + 1, (i) => [p.min + i, String(p.format ? p.format(p.min + i) : p.min + i)]), input: undefined });
  }

  // ------------------------------------------------------------------ reading and writing
  /** Card order: the signal path first, then the rest as the unit stores it. */
  const cardOrder = (built, first) => [...new Set([...first, ...built.params.map((p) => p.group)])].filter((g) => g !== 'Name' && built.params.some((p) => p.group === g)).map((group) => ({ group }));
  const TONE_CARDS = ['Key', 'Wave', 'Wave 1', 'Wave 2', 'Wave 3', 'Wave 4', 'Pitch', 'Filter', 'Amplifier', 'LFO 1', 'LFO 2', 'Pan', 'Output'];
  const nameOf = (d) => readText(d, 0, 12);
  const isSplit = (d) => d[13] === 1; // Tone type MULTI-PARTIAL
  const partsFor = (built, d) => (built === patchBuilt && cfg.samples && !isSplit(d) ? built.parts.filter((p) => p.fw !== 'split') : built.parts);
  const whereIs = (built, base) => (part) => (base === undefined ? built.rebase(part.address) : base + part.address - built.parts[0].address);
  async function fetchParts(api, built, base) {
    const out = defaults(built);
    const at = whereIs(built, base);
    for (const part of built.parts) {
      if (part.fw === 'split' && !isSplit(out)) break; // the unit uses the split keys of a multi-partial patch only
      out.set(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(at(part)), part.size), part.offset);
    }
    return out;
  }
  const writeParts = (built, d, dev, base) => partsFor(built, d).flatMap((part) => dt1Chunks(MODEL, dev, intToAddr(whereIs(built, base)(part)), d.slice(part.offset, part.offset + part.size)));

  /** Lay a DT1 over an object's data; bases: the places the object may lie at. */
  function lay(built, d, raw, base) {
    const p = parseDt1(raw, MODEL);
    if (!p?.ok) return false;
    const a = addrToInt(p.addr);
    let hit = false;
    for (const part of built.parts) {
      const k = a - (base === undefined ? built.rebase(part.address) : base + part.address - built.parts[0].address);
      for (let i = Math.max(0, -k); i < p.data.length && k + i < part.size; i++) { d[part.offset + k + i] = p.data[i]; hit = true; }
    }
    return hit;
  }
  const receiver = (built) => (raw, data) => { const d = Uint8Array.from(data); return lay(built, d, raw) ? d : null; };
  const fromSyx = (built, kind) => (msgs) => {
    const d = defaults(built);
    let hit = false;
    for (const m of msgs) {
      const p = parseDt1(m, MODEL);
      const w = p?.ok && place(addrToInt(p.addr));
      if (w && w.object === kind) hit = lay(built, d, m, w.base) || hit;
    }
    return hit ? d : null;
  };
  /** The object an address belongs to and where that object starts. */
  function place(a) {
    const [aa, bb] = [a >> 21, (a >> 14) & 127];
    if (aa === 0 && bb === 0) return { object: 'system', base: 0, key: 'sys', label: 'System' };
    if (aa === 0x10 && bb === 0) return { object: 'performance', base: TEMP_PERF, key: 'tf', label: 'Temporary performance' };
    if ((aa >= 0x11 && aa <= 0x18) || aa === 0x1f) {
      const sub = bb >> 5;
      const kind = bb & 0x1f ? ((bb & 0x1f) >= 0x10 && (bb & 0x1f) < 0x12 ? 'rhythm' : null) : 'patch';
      if (!kind || (aa === 0x1f && sub)) return null;
      const base = (aa << 21) + (sub << 19) + (kind === 'rhythm' ? RHYTHM_AT : 0);
      const part = aa === 0x1f ? null : (aa - 0x11) * 4 + sub;
      return { object: kind, base, key: `t${kind}${part}`, label: `Temporary ${kind === 'rhythm' ? 'rhythm set' : 'patch'} (${part === null ? 'patch mode' : `part ${part + 1}`})` };
    }
    if (aa === 0x20 && bb < 64) return { object: 'performance', base: a & ~0x3fff, key: `uf${bb}`, label: `User performance ${num3(bb + 1)}` };
    if (aa === 0x30) return { object: 'patch', base: a & ~0x3fff, key: `up${bb}`, label: `User patch ${num3(bb + 1)}` };
    if (aa === 0x40 && bb >> 4 < 8 && (bb & 15) < 2) return { object: 'rhythm', base: USER.rhythm + (bb >> 4) * RHYTHM_AT, key: `ur${bb >> 4}`, label: `User rhythm set ${(bb >> 4) + 1}` };
    return null;
  }
  const BUILT = { system: sysBuilt, patch: patchBuilt, performance: perfBuilt, rhythm: rhythmBuilt };

  /** Do these messages fit this unit? 0: something lies outside its map or ranges; 2: with a block only it has; 1: like the others. */
  function prefer(msgs) {
    let proof = false;
    for (const m of msgs) {
      const p = parseDt1(m, MODEL);
      if (!p?.ok) continue;
      const a = addrToInt(p.addr);
      const w = place(a);
      if (!w) return 0;
      if (w.object === 'rhythm' && w.key.startsWith('ur') && Number(w.key.slice(2)) >= cfg.userRhythm) return 0;
      const parts = BUILT[w.object].parts;
      const at = a - w.base + parts[0].address;
      const part = parts.find((x) => at >= x.address && at < x.address + x.size);
      if (!part) { if (!splitArea(w, a - w.base)) return 0; continue; }
      if (at + p.data.length > part.address + part.size) return 0;
      const f = { pChorus: 'chorus', pReverb: 'reverb' }[part.fw];
      if (part.fw === 'pMfx' && at === part.address && p.data[0] >= fxTypes(model, 'mfx').length) return 0;
      if (f && at === part.address && p.data[0] > rowsOf(model, part.fw)[0][3]) return 0;
      if (f === 'chorus' && at === part.address && p.data[0] === 3) proof = true; // GM2 chorus and reverb types: the XV-5050's
      if (f === 'reverb' && at === part.address && p.data[0] === 5) proof = true;
      if (cfg.ownSizes?.[part.fw] === p.data.length && at === part.address) proof = true;
    }
    return proof ? 2 : 1;
  }
  const splitArea = (w, at) => w.object === 'patch' && at >= A('00 00 30 00') && at < A('00 00 30 00') + 88 * 32;

  // ------------------------------------------------------------------ selecting a sound
  const sysData = (ctx) => (ctx?.loaded?.has('system') ? ctx.data.system : null);
  const MODE = { performance: 0, patch: 1 };
  const setMode = (ctx, mode) => { const s = sysData(ctx); if (s) s[0] = mode; return dt1(MODEL, ctx.deviceId, [0, 0, 0, 0], [mode]); };
  /** Messages that select sound i of a bank: in patch mode, on the part being edited, or the performance. */
  function selectMsgs(ctx, kind, b, i) {
    const bytes = [b.msb, b.lsb, i];
    const part = kind === 'performance' ? null : target[kind].part;
    if (part !== null) {
      const perf = ctx?.loaded?.has('performance') ? ctx.data.performance : null;
      perf?.set(bytes, PART[part].offset + 4);
      return [setMode(ctx, 0), dt1(MODEL, ctx.deviceId, intToAddr(PART[part].address + 4), bytes)];
    }
    sysData(ctx)?.set(bytes, kind === 'performance' ? 14 : 18);
    return [setMode(ctx, MODE[kind === 'performance' ? 'performance' : 'patch']), dt1(MODEL, ctx.deviceId, intToAddr(kind === 'performance' ? SELECT_PERF : SELECT_PATCH), bytes)];
  }
  const tempAt = (kind) => (kind === 'performance' ? TEMP_PERF : tempBase(kind));
  const readName = async (api, a) => nameOf(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), 12));
  const MARK = 'reading name'; // written over the temporary name first: a sound that is not there leaves it
  const mark = (api, kind) => api.send(dt1(MODEL, api.ctx.deviceId, intToAddr(tempAt(kind)), Array.from(MARK, (c) => c.charCodeAt(0))));
  async function loadedName(api, kind, ms) {
    const t0 = Date.now();
    for (;;) {
      await sleep(api.g?.demo ? 0 : 120);
      const n = await readName(api, tempAt(kind));
      if (n !== MARK) return n;
      if (Date.now() - t0 > ms) return null;
    }
  }
  async function selectSound(api, kind, b, i) {
    mark(api, kind);
    api.send(selectMsgs(api.ctx, kind, b, i));
    const n = await loadedName(api, kind, api.g?.demo ? 0 : 2500);
    if (n === null) throw new Error(`The ${N} did not load ${b.label} ${num3(i + 1)}.${b.card ? ' Is a memory card with this bank inserted?' : b.board ? ' Is this board installed?' : ''}`);
    if (kind === 'patch' && typeof b.board === 'number' && LIST.seen(api, b.board, b.from + i, n)) api.toast(LIST.told([boardLabel(b.board)]), 'info', 8000);
    return n;
  }
  /** Read the names of a bank by selecting its sounds one after the other; then what was there comes back, with its edits. */
  async function scanBank(api, kind, bank, onName, stop) {
    const b = BANKS[kind][bank];
    if (b.user) { for (let i = 0; i < b.count && !stop?.(); i++) onName(i, await readName(api, userAddress(kind, i))); return; }
    const part = kind === 'performance' ? null : target[kind].part;
    const sys = await readBlock(api.g.client, MODEL, api.ctx.deviceId, [0, 0, 0, 0], 21);
    const partAt = part === null ? null : intToAddr(PART[part].address + 4);
    const before = part === null ? null : await readBlock(api.g.client, MODEL, api.ctx.deviceId, partAt, 3);
    const built = BUILT[kind];
    const keep = await fetchParts(api, built, tempAt(kind));
    const names = [];
    const count = countOf(kind, b, api.ctx);
    let end = null;
    try {
      for (let i = 0; i < count && !stop?.(); i++) {
        if (b.known && b.known[i] === '') { names[i] = ''; continue; }
        mark(api, kind);
        api.send(selectMsgs(api.ctx, kind, b, i));
        const n = await loadedName(api, kind, api.g?.demo ? 0 : 1200);
        if (n === null) { end = i; api.toast(i ? `${b.label} holds ${i} sounds.` : `Nothing answers in ${b.label}.`, i ? 'info' : 'warn'); break; }
        names[i] = n;
        onName(i, n);
      }
    } finally {
      if (before) { api.send(dt1(MODEL, api.ctx.deviceId, partAt, Array.from(before))); if (api.ctx?.loaded?.has('performance')) api.ctx.data.performance.set(before, PART[part].offset + 4); }
      const [from, a] = kind === 'performance' ? [14, SELECT_PERF] : [18, SELECT_PATCH];
      if (part === null) api.send(dt1(MODEL, api.ctx.deviceId, intToAddr(a), Array.from(sys.slice(from, from + 3))));
      sysData(api.ctx)?.set(sys, 0);
      api.send(dt1(MODEL, api.ctx.deviceId, [0, 0, 0, 0], [sys[0]]));
      await sleep(api.g?.demo ? 0 : 300);
      api.send(writeParts(built, keep, api.ctx.deviceId, tempAt(kind)));
    }
    if (ownOf(kind, b, api.ctx)) LIST.keep(api, b.board, b.from, names, end);
    else if (names.length) api.g.host.device.update({ xvNames: { ...(api.ctx.settings?.xvNames || {}), [`${kind} ${key3(b.msb, b.lsb)}`]: names } });
  }

  /** The memory list of an object. */
  const slotsOf = (kind, label, built) => ({
    label,
    banks: (ctx) => BANKS[kind].map((b, i) => [i, b.label]).filter(([i]) => offered(kind, BANKS[kind][i], ctx)),
    count: (bank, ctx) => countOf(kind, BANKS[kind][bank], ctx),
    slotLabel: (bank, i) => `${BANKS[kind][bank].label.replace(/ .*/, '')} ${num3((BANKS[kind][bank].from ?? 0) + i + 1)}`,
    name: nameOf,
    names: (bank, ctx) => {
      const b = BANKS[kind][bank];
      if (b.user) return null;
      const known = knownOf(kind, b, ctx);
      if (ownOf(kind, b, ctx)) return known.every((n) => n !== null) ? known : null;
      if (known) return known;
      const r = readNames(ctx, kind, b);
      return r && range(b.count, (i) => r[i] ?? '');
    },
    recall: (bank, i, ctx) => selectMsgs(ctx, kind, BANKS[kind][bank], i),
    play: async (api, bank, i) => { try { await selectSound(api, kind, BANKS[kind][bank], i); } catch (e) { api.toast(e.message, 'warn'); } },
    fetch: async (api, bank, i) => { await selectSound(api, kind, BANKS[kind][bank], i); return fetchParts(api, built, tempAt(kind)); },
    fetchName: async (api, bank, i) => (BANKS[kind][bank].user ? readName(api, userAddress(kind, i)) : ''),
    scanBank: (api, bank, onName, stop) => scanBank(api, kind, bank, onName, stop),
    scanNote: (bank) => (BANKS[kind][bank].user ? null : `The ${N} tells these names only for the sound it plays, so each one is selected in turn. What was selected comes back afterwards, with its edits. The names are remembered.`),
    store: (bank, i, ctx, data) => writeParts(built, data, ctx.deviceId, userAddress(kind, i)),
    writable: (bank) => !!BANKS[kind][bank].user,
    autoNames: [0],
    note: (bank, ctx) => {
      const b = BANKS[kind][bank];
      const where = kind === 'performance' ? 'in performance mode' : target[kind].part === null ? 'in patch mode' : `on part ${target[kind].part + 1} of the performance`;
      return `${ownOf(kind, b, ctx) ? LIST.note(b.board, ctx, boardLabel(b.board)) : ''}Play selects it ${where}; Edit also reads it.${b.user ? ' Store writes the editor\'s sound into this memory.' : b.card ? ' Needs a memory card with this bank.' : b.board ? ' Needs this board in the unit.' : ''}`;
    },
  });
  const targetOf = (kind, title) => ({
    label: 'Edit', title,
    options: () => [['patch', 'Patch mode'], ...range(32, (p) => [`p${p}`, `Performance part ${p + 1}`])],
    value: () => target[kind].key,
    set: (v) => { target[kind].key = v; target[kind].part = v === 'patch' ? null : Number(v.slice(1)); },
  });
  const nameFieldOf = (built) => ({
    ...byteName({ at: 0, length: 12 }), chars: charRange(32, 126), group: 'Name', help: NAME_HELP,
    send: (d, ctx, before) => paramChanges(built, built.params.filter((p) => p.group === 'Name').slice(0, 12).map((p) => p.key), d, ctx, before),
  });

  // ------------------------------------------------------------------ envelope graphs
  const envelopeOf = (prefix, levels, extra = {}) => (ps) => {
    const key = (label) => ps.find((p) => p.label === label)?.key;
    const times = [1, 2, 3, 4].map((i) => key(`${prefix}-env time ${i}`));
    const lv = levels.map((i) => key(`${prefix}-env level ${i}`));
    if ([...times, ...lv].some((k) => !k)) return false;
    return prefix === 'A' ? { times, levels: [...lv, 0], start: 0, sustain: 2, ...extra } : { times, levels: lv.slice(1), start: lv[0], sustain: 2, ...extra };
  };
  const ENVELOPES = {
    Pitch: { envelope: envelopeOf('P', [0, 1, 2, 3, 4], { bipolar: true }) },
    Filter: { envelope: envelopeOf('F', [0, 1, 2, 3, 4]) },
    Amplifier: { envelope: envelopeOf('A', [1, 2, 3]) },
  };

  // ------------------------------------------------------------------ simulator (demo mode, tests)
  function simulate() {
    const mem = new Map();
    const put = (built, base, d, name) => {
      for (const p of built.parts) for (let i = 0; i < p.size; i++) mem.set(base + p.address - built.parts[0].address + i, d[p.offset + i]);
      if (name) for (let i = 0; i < 12; i++) mem.set(base + i, name.charCodeAt(i) || 32);
    };
    const D = Object.fromEntries(Object.entries(BUILT).map(([k, b]) => [k, defaults(b)]));
    put(sysBuilt, 0, D.system);
    put(perfBuilt, TEMP_PERF, D.performance, 'Demo Perform');
    const copy = (built, from, to) => { for (const p of built.parts) for (let i = 0; i < p.size; i++) { const o = p.address - built.parts[0].address + i; mem.set(to + o, mem.get(from + o) ?? D[built === patchBuilt ? 'patch' : built === perfBuilt ? 'performance' : 'rhythm'][p.offset + i]); } };
    range(128, (n) => put({ parts: [{ ...patchBuilt.parts[0] }] }, userAddress('patch', n), D.patch, `User ${num3(n + 1)}`));
    range(64, (n) => put({ parts: [{ ...perfBuilt.parts[0] }] }, userAddress('performance', n), D.performance, `Perform ${num3(n + 1)}`));
    range(cfg.userRhythm, (n) => put({ parts: [{ ...rhythmBuilt.parts[0] }] }, userAddress('rhythm', n), D.rhythm, `Drums ${n + 1}`));
    const held = {}; // {[board]: patch names}: SR-JV80 boards put in (tests)
    // The simulated unit has no boards and no card; presets are first values with made-up names
    function load(kind, msb, lsb, pc, to) {
      const b = BANKS[kind][bankIndex(kind, msb, lsb)];
      if (kind === 'patch' && held[b?.board]?.[b.from + pc]) { put(BUILT[kind], to, D[kind], held[b.board][b.from + pc]); return; }
      if (!b || b.card || b.board || pc >= (b.label === 'PRESET' ? 32 : b.count) || b.known?.[pc] === '') return;
      if (b.user) copy(BUILT[kind], userAddress(kind, pc), to);
      else put(BUILT[kind], to, D[kind], b.known?.[pc] ?? `${b.label} ${num3(pc + 1)}`);
    }
    const sound = (msb, lsb, pc, base) => { const kind = kindOfBank(msb, lsb); if (kind) load(kind, msb, lsb, pc, base + (kind === 'rhythm' ? RHYTHM_AT : 0)); };
    const at3 = (a) => [mem.get(a), mem.get(a + 1), mem.get(a + 2)];
    const loadParts = () => PART.forEach((p, n) => sound(...at3(p.address + 4), partPatch(n)));
    sound(...at3(SELECT_PATCH), TEMP_PATCH);
    put(rhythmBuilt, RB, D.rhythm, 'Demo Drums');
    loadParts();
    const touches = (a, n, from) => a < from + 3 && a + n > from;
    return {
      mem, held,
      handle(d) {
        if (d[0] !== 0xf0) return (d[0] & 0xf0) === 0xb0 || (d[0] & 0xf0) === 0xc0 ? [] : null;
        if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, ...cfg.identity, 0xf7]];
        if (d[1] !== 0x41 || d[3] !== MODEL[0] || d[4] !== MODEL[1]) return null;
        if (d[5] === 0x12) {
          const p = parseDt1(d, MODEL);
          if (!p?.ok) return [];
          const a = addrToInt(p.addr);
          p.data.forEach((b, i) => mem.set(a + i, b));
          const n = p.data.length;
          if (touches(a, n, SELECT_PATCH)) sound(...at3(SELECT_PATCH), TEMP_PATCH);
          if (touches(a, n, SELECT_PERF)) { load('performance', ...at3(SELECT_PERF), TEMP_PERF); loadParts(); }
          PART.forEach((q, i) => { if (touches(a, n, q.address + 4)) sound(...at3(q.address + 4), partPatch(i)); });
          return [];
        }
        if (d[5] === 0x11) {
          const a = addrToInt(Array.from(d.slice(6, 10)));
          const size = addrToInt(Array.from(d.slice(10, 14)));
          const out = []; // every stored byte in the range, gaps skipped, as the unit walks it (XV-3080 0xE968A6)
          for (let i = 0; i < size;) { const run = []; while (run.length < 128 && i < size && mem.has(a + i)) run.push(mem.get(a + i++)); if (run.length) out.push(dt1(MODEL, d[2], intToAddr(a + i - run.length), run)); else i++; }
          return out;
        }
        return [];
      },
    };
  }

  function describe(raw) {
    const p = parseDt1(raw, MODEL);
    if (p) { const a = addrToInt(p.addr); return `${N} DT1 ${hex4(a)} (${p.data.length} bytes)${place(a) ? `: ${place(a).label}` : ''}${p.ok ? '' : ' checksum error'}`; }
    if (raw[1] === 0x41 && raw[3] === 0 && raw[4] === 0x10 && raw[5] === 0x11) return `${N} RQ1 ${hex4(addrToInt(Array.from(raw.slice(6, 10))))} size ${addrToInt(Array.from(raw.slice(10, 14)))}`;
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

  const TR = xvTranslator({ patch: patchBuilt, performance: perfBuilt, rhythm: rhythmBuilt }, { id: cfg.id, name: N, parts: PART });
  const kbNote = cfg.keyboard ? '' : `Settings of the XV-88's keyboard, which shares this data. The ${N} has no keyboard: it keeps them with the performance.`;
  const user = (kind, n) => ({ label: { patch: 'All user patches', performance: 'All user performances', rhythm: 'User rhythm sets' }[kind], bytes: (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(USER[kind]), n * USER_STEP[kind]) });
  const syx = (built, kind, base) => ({
    init: () => defaults(built), params: built.params, size: built.size, receive: receiver(built),
    sendAll: { label: `Send to ${N}`, build: (d, ctx) => writeParts(built, d, ctx.deviceId) },
    toSyx: (d, ctx) => writeParts(built, d, ctx.deviceId, base).flat(),
    fromSyx: fromSyx(built, kind),
  });

  const def = {
    unitSetup: cfg.unitSetup, coverage: cfg.coverage,
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
    minGap: 25,
    speedTest: { target: { object: 'patch', label: 'Temporary patch' } },
    describe, simulate, prefer, libraryItems,
    recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
    isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1],
    isRequest: (raw) => raw?.[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1] && raw[5] === 0x11,
    fullDump: ['System', 'Temporary performance', 'All user patches', 'All user performances', 'User rhythm sets'],
    objects: [
      {
        key: 'system', page: 'System', icon: '⚙', label: 'System', autoLoad: true, ...syx(sysBuilt, 'system', 0),
        fetch: (api) => fetchParts(api, sysBuilt),
        sections: [{ key: 'common', label: 'System' }, { key: 'eq', label: 'EQ' }, { key: 'scale', label: 'Scale tune' }, { key: 'keyboard', label: 'Keyboard' }], cols: 3,
        groupInfo: { ...(cfg.eq ? {} : { EQ: { note: `The ${N} has no page for the EQ: these values can only be reached over MIDI.` } }), 'Keyboard and controllers': { wide: true, ...(cfg.keyboard ? {} : { note: `Settings of the XV-88's keyboard, which shares this data. The ${N} has no keyboard and only keeps them.` }) } },
        note: 'Sound mode, performance and patch are what the unit plays now: changing them switches it.',
      },
      {
        key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', autoLoad: true, ...syx(patchBuilt, 'patch', TEMP_PATCH),
        category: (d) => categoryFromRoland(d[12]), setCategory: (d, id) => TR.setCategory(d, id),
        setName: setXvName, toCommon: (d) => TR.patchToCommon(d), fromCommon: (c, base) => TR.patchFromCommon(c, base),
        fetch: (api) => fetchParts(api, patchBuilt),
        sections: [{ key: 'common', label: 'Common' }, { key: 'tmt', label: 'Tone mix' }, ...range(4, (n) => ({ key: `t${n}`, label: `Tone ${n + 1}` })), { key: 'mfx', label: 'Effects' }, ...(cfg.samples ? [{ key: 'split', label: 'Split keys' }] : [])],
        cols: 3, groupInfo: ENVELOPES, layout: cardOrder(patchBuilt, TONE_CARDS), name: nameOf, nameField: nameFieldOf(patchBuilt),
        target: targetOf('patch', 'The patch of patch mode, or the one a performance part plays'),
        note: `Edits the patch being played (the temporary patch), heard at once. Another selection replaces it: Store keeps it in a user memory.${cfg.samples ? ' The split keys are used when Tone type is MULTI-PARTIAL.' : ''}`,
        slots: slotsOf('patch', 'Patches', patchBuilt),
      },
      {
        key: 'performance', page: 'Performance', icon: '▦', label: 'Performance', autoLoad: true, ...syx(perfBuilt, 'performance', TEMP_PERF),
        setName: setXvName, toCommon: (d) => TR.perfToCommon(d), fromCommon: (c, base) => TR.perfFromCommon(c, base),
        fetch: (api) => fetchParts(api, perfBuilt),
        sections: [{ key: 'common', label: 'Common' }, { key: 'mfx', label: 'Effects' }, { key: 'midi', label: 'MIDI by channel' }, { key: 'zones', label: cfg.keyboard ? 'Keyboard and zones' : 'Keyboard settings' }, ...range(32, (n) => ({ key: `p${n}`, label: `Part ${n + 1}` }))],
        sectionLabel: 'Part', cols: 3, name: nameOf, nameField: nameFieldOf(perfBuilt),
        groupInfo: { 'Keyboard, arpeggio and beam': { wide: true, ...(kbNote ? { note: kbNote } : {}) } },
        multi: {
          page: 'MIDI channels', label: 'Parts', count: 32, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}`,
          columns: [
            { label: 'Receive', params: ['Receive switch'], role: 'on' }, { label: 'Channel', params: ['Receive channel'], role: 'channel' },
            { label: 'Patch', params: ['Patch Bank', 'Patch Number'], role: 'patch' }, { label: 'Level', params: ['Part level'] }, { label: 'Pan', params: ['Part pan'] },
            { label: 'Key range', params: ['Key range Lower', 'Key range Upper'] },
          ],
          note: `The ${N} plays these parts in performance mode (System page: Sound mode PERFORM). A Rhythm bank gives a part a rhythm set. Store the performance to keep the setup.`,
        },
        note: 'Edits the performance being played. To edit the sound of a part, choose the part under Edit on the Patch or Rhythm set page.',
        slots: slotsOf('performance', 'Performances', perfBuilt),
      },
      {
        key: 'rhythm', page: 'Rhythm set', icon: '▤', label: 'Rhythm set', ...syx(rhythmBuilt, 'rhythm', RB),
        setName: setXvName, toCommon: (d) => TR.rhythmToCommon(d), fromCommon: (c, base) => TR.rhythmFromCommon(c, base),
        fetch: (api) => fetchParts(api, rhythmBuilt),
        sections: [{ key: 'common', label: 'Common' }, { key: 'mfx', label: 'Effects' }, ...KEYS.map((k) => ({ key: `k${k}`, label: `Key ${k} ${noteName(k)}` }))],
        sectionLabel: 'Key', cols: 3, groupInfo: ENVELOPES, layout: cardOrder(rhythmBuilt, TONE_CARDS), name: nameOf,
        nameField: [nameFieldOf(rhythmBuilt), ...KEYS.map((k, i) => {
          const part = rhythmBuilt.parts[4 + i];
          const keys = rhythmBuilt.params.filter((p) => p.section === `k${k}` && p.group === 'Name').map((p) => p.key);
          return { ...byteName({ at: part.offset, length: 12 }), chars: charRange(32, 126), help: NAME_HELP, label: 'Key name', section: `k${k}`, card: 'Name', keys, send: (d, ctx, before) => paramChanges(rhythmBuilt, keys, d, ctx, before) };
        })],
        target: targetOf('rhythm', 'The rhythm set of patch mode, or the one a performance part plays'),
        note: 'Edits the rhythm set being played, one key at a time, with up to four waves on each key.',
        slots: slotsOf('rhythm', 'Rhythm sets', rhythmBuilt),
      },
    ],
    requests: [
      { label: 'System', bytes: (ctx) => rq1(MODEL, ctx.deviceId, [0, 0, 0, 0], A('00 01 00 00')) },
      { label: 'Temporary performance', bytes: (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(TEMP_PERF), A('00 01 00 00')) },
      { label: 'Temporary patch (patch mode)', bytes: (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(TEMP_PATCH), A('00 01 00 00')) },
      user('patch', 128), user('performance', 64), user('rhythm', cfg.userRhythm),
    ],
    templates: [
      { label: 'Patch mode', bytes: (ctx) => setMode(ctx, 1) }, { label: 'Performance mode', bytes: (ctx) => setMode(ctx, 0) },
      { label: 'GM System On', bytes: () => [0xf0, 0x7e, 0x7f, 0x09, 0x01, 0xf7] }, { label: 'GM2 System On', bytes: () => [0xf0, 0x7e, 0x7f, 0x09, 0x03, 0xf7] },
    ],
  };
  return { def, _test: { ...BUILT, BUILT, BANKS, PART, defaults, place, prefer, target, partPatch, TEMP_PATCH, TEMP_PERF, RB, KEYS, selectMsgs, writeParts } };
}
