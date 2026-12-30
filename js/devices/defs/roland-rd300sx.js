// Roland RD-300SX (2005): stage piano, the small RD-700SX. A setup has two keyboard zones, 16 parts, one multi-effect, chorus, reverb and rhythm.
// From Roland's MIDI Implementation and owner's manual; effect types and value texts of the RD-700SX, whose types 0-78 have the same numbers.
// The operating system of the unit is not at hand, so nothing here was checked against it. What is assumed: docs/devices/roland-rd300sx.md
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import * as fw from './roland-rd700sx-fw.js';
import { GM2_PATCHES } from './roland-xv-fw.js';
import { looks, tonesOf, pick } from './roland-rdgx.js';
import { A, range, split, listed, OFF_ON } from './roland-ckp.js';
import { fxLabel, fxLook, typeNames, isNoteSwitch } from './roland-rdgx-texts.js';
import { rdgxTranslator } from './roland-rdgx-translate.js';
import { rdCategories } from './roland-rd-category.js';
import { ROWS, TONES as TONE_TEXT } from './roland-rd300sx-data.js';

const N = 'RD-300SX', MODEL = [0x00, 0x00, 0x04], ZERO = 32768, SETUPS = 32, ZONES = ['Upper', 'Lower'], PARTS = 16, CONTROL = 4; // CONTROL: the control channel in the system block
const num = (n, w = 3) => String(n).padStart(w, '0'), at3 = (msb, lsb, pc) => msb * 16384 + lsb * 128 + pc, nib = (v, n) => range(n, (i) => (v >> (4 * (n - 1 - i))) & 15);
const valueAt = (d, at, n = 1) => { let v = n > 1 ? 0 : d[at]; if (n > 1) for (let i = 0; i < n; i++) v = v * 16 + (d[at + i] & 15); return v; }, sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** The setups as the display numbers them: the TONE SELECT button and 1-4. */
const setupNo = (i) => `S.${Math.floor(i / 4) + 1}${(i % 4) + 1}`;

// ------------------------------------------------------------------ tones, in the numbers of the manual
const GM2 = GM2_PATCHES.flatMap((l, pc) => l.map((s, lsb) => [at3(121, lsb, pc), s === 'Wurly' ? "60's E.Piano" : s]));
const GROUPS = TONE_TEXT.map(([label, s], g) => [label, [...tonesOf(s), ...(g === 7 ? GM2 : [])].map(([v, name], i) => [v, `${num(i + 1)} ${name}`])]);
const TONE_AT = new Map(GROUPS.flatMap(([, l], g) => l.map(([v, text], i) => [v, { v, g, i, text, name: text.slice(4) }]))), TONES = [...TONE_AT.values()], ALL_TONES = TONES.map((t) => [t.v, t.text]);
const toneAt = (d, o) => at3(d[o], d[o + 1], d[o + 2]), otherTone = (v) => `Bank ${v >> 14}/${(v >> 7) & 127}, program ${(v & 127) + 1}`;

// ------------------------------------------------------------------ effects
const typesOf = { mfx: fw.MFX.slice(0, 79), chorus: fw.CHORUS, reverb: fw.REVERB.slice(0, 7) }, FIRST = { mfx: 9, chorus: 4, reverb: 3 }, SLOTS = { mfx: 32, chorus: 20, reverb: 20 }, FX_CARD = { mfx: 'Multi-effect', chorus: 'Chorus and delay', reverb: 'Reverb' };
/** What the manual of this unit calls them: some types by what its buttons change. */
const OWN = { 2: 'Mid cut', 3: 'Low cut', 5: 'Notch filter', 13: 'Multi phaser' }, SHOWN = Object.fromEntries(Object.entries(typesOf).map(([k, l]) => [k, typeNames(l).map((s, i) => (k === 'mfx' && OWN[i]) || s)]));
const typeAt = (kind, d, base) => Math.min(d[base], typesOf[kind].length - 1), paramsOf = (kind, t) => typesOf[kind][t].at(-1), PART_TYPES = typeNames(fw.MFX).map((s, i) => [i, `${num(i)} ${SHOWN.mfx[i] ?? s}`]);

// ------------------------------------------------------------------ texts of the values
const LOOK = looks({ N, gx: true, patterns: fw.PATTERNS, styles: '', pianos: [], models: [] });
const relabel = (row, name, change) => { const [group, label, more = {}] = LOOK[row][name]; LOOK[row][name] = [change.group ?? group, change.label ?? label, { ...more, ...change.more }]; };
relabel('common', 'FC 1 Assign', { group: 'Pedal', label: 'Control pedal', more: pick(split('Soft|Sostenuto|Expression|Rhythm start / stop|Multi-effect on / off|Modulation')) });
relabel('common', 'MFX Source', { label: 'Multi-effect of', more: { ...listed(ZONES.join('|')), help: 'The zone whose effect works when the two tones have different ones.' } });
relabel('common', 'SETUP Tempo', { more: { max: 250, help: 'Beats per minute.' } });
relabel('common', 'Key Touch Curve Type', { more: { ...listed('Light|Medium|Heavy', 2) } });
LOOK.common['MFX Switch'] = ['Effects', 'Multi-effect', OFF_ON];
relabel('system', 'FC1 Polarity', { label: 'Control pedal polarity' });
relabel('internal', 'FC1 Switch', { label: 'Control pedal' });
LOOK.part['MFX Switch'] = ['Tone', 'Multi-effect', OFF_ON];

// ------------------------------------------------------------------ the blocks
const TEMP = A('10 00 00 00'), place = (mm) => TEMP + (mm << 7), CARDS = { Rhythm: 'play', Pedal: 'play', 'Tone buttons upper': 'play', 'Tone buttons lower': 'play', Effects: 'fx' };
const SETUP = [
  { row: 'common', at: place(0), section: (g) => CARDS[g] ?? 'zones' }, { row: 'play', at: place(2), section: () => 'play' }, { row: 'mfx', at: place(3), section: () => 'fx' }, { row: 'chorus', at: place(7), section: () => 'fx' }, { row: 'reverb', at: place(8), section: () => 'fx' },
  ...ZONES.map((_, n) => ({ row: 'internal', n, at: place(0x10 + n), section: () => 'zones' })), ...ZONES.map((_, n) => ({ row: 'external', n, at: place(0x14 + n), section: () => `x${n}` })), ...range(PARTS, (n) => ({ row: 'part', n, at: place(0x20 + n), section: () => `p${n}` })),
];
const SYSTEM = [{ row: 'system', at: 0, section: () => 'system' }, { row: 'sound', at: A('00 00 02 00'), section: () => 'sound' }, { row: 'vlink', at: A('00 00 04 00'), section: () => 'system' }];
/** [offset, bytes, min, max, first value, name] of each value of a block. */
const tables = Object.fromEntries(Object.entries(ROWS).map(([row, l]) => { let o = 0; return [row, l.flatMap(([n, min, max, first, name, times = 1]) => range(times, () => { const r = [o, n, min, max, first, name]; o += n; return r; }))]; }));
const sizeOf = (row) => { const r = tables[row].at(-1); return r[0] + r[1]; }, nameIn = (row, name) => { const r = tables[row].find((x) => x[5] === name); if (!r) throw new Error(`${N}: ${row} ${name}`); return r[0]; };
/** Messages of 128 bytes at most, cut between values. open: without the bytes that the document reserves. */
function cut(table, open = false) {
  const out = [];
  for (const [o, n, , , , name] of table) {
    if (open && name === 'Reserved') continue;
    const last = out.at(-1);
    if (last && last[0] + last[1] === o && last[1] + n <= 128) last[1] += n; else out.push([o, n]);
  }
  return out;
}
const CUTS = Object.fromEntries(Object.entries(tables).map(([row, t]) => [row, { read: cut(t), write: cut(t, true) }]));
const lay$ = (blocks) => { let size = 0; const parts = blocks.map((b) => { const p = { ...b, n: b.n ?? 0, address: b.at, offset: size, size: sizeOf(b.row), pieces: CUTS[b.row].read, writes: CUTS[b.row].write }; size += p.size; return p; }); return { parts, size, params: [] }; };
const BUILT = { setup: lay$(SETUP), system: lay$(SYSTEM) }, blockOf = (row, n = 0) => BUILT.setup.parts.find((p) => p.row === row && p.n === n), off = (row, n, name) => blockOf(row, n).offset + nameIn(row, name);
const MFX = blockOf('mfx'), SOURCE = off('common', 0, 'MFX Source'), TONE = nameIn('part', 'Tone Bank Select MSB (CC# 0)'), PART_TYPE = nameIn('part', 'MFX Type'), HEARS = nameIn('part', 'Receive Volume Switch');
const toneOffset = (n) => blockOf('part', n).offset + TONE, put = (d, o, n, v) => { d.set(n > 1 ? nib(v, n) : [v], o); }, tonePut = (d, n, v) => { d.set([v >> 14, (v >> 7) & 127, v & 127], toneOffset(n)); };
const say = (dev, p, o, bytes) => dt1(MODEL, dev, intToAddr(p.address + o), Array.from(bytes)), bytesAt = (d, dev, p, o, n) => say(dev, p, o, d.slice(p.offset + o, p.offset + o + n));

/** Puts a type with its first values into the bytes of a block; the part of the zone with the multi-effect has its type too. */
function setFx(d, kind, t) {
  const p = blockOf(kind);
  d[p.offset] = t;
  if (kind === 'mfx') d[blockOf('part', d[SOURCE] & 1).offset + PART_TYPE] = t;
  d.set(range(SLOTS[kind], (k) => nib(ZERO + (paramsOf(kind, t)[k]?.[1] ?? 0), 4)).flat(), p.offset + FIRST[kind]);
}
function fxParams(add, p) {
  const kind = p.row, types = typesOf[kind], base = p.offset;
  add({
    at: 0, min: 0, max: types.length - 1, default: 0, group: FX_CARD[kind], label: kind === 'mfx' ? 'Type' : 'Effect', options: SHOWN[kind].map((s, i) => [i, kind === 'mfx' ? `${num(i, 2)} ${s}` : s]), relayout: true, control: 'list', help: 'A new type starts with its own first values.',
    set: (d, v) => { if (d[base] !== v) setFx(d, kind, v); }, // (its message carries the first values, so they are set with it)
    send: (_v, ctx, d) => [...p.writes.map(([o, n]) => bytesAt(d, ctx.deviceId, p, o, n)), ...(kind === 'mfx' ? [bytesAt(d, ctx.deviceId, blockOf('part', d[SOURCE] & 1), PART_TYPE, 1)] : [])],
  });
  for (let k = 0; k < SLOTS[kind]; k++) {
    add({
      at: FIRST[kind] + 4 * k, nibbles: 4, bias: ZERO, min: Math.min(0, ...types.map((t) => t.at(-1)[k]?.[2] ?? 0)), max: Math.max(1, ...types.map((t) => t.at(-1)[k]?.[3] ?? 0)), default: 0, group: FX_CARD[kind], label: `Parameter ${k + 1}`, fxParam: k, fx: kind,
      dynamic: (d) => {
        const q = paramsOf(kind, typeAt(kind, d, base))[k];
        if (!q) return { hidden: true };
        const [name, , min, max, texts, sync] = q, v = sync ? d[base + FIRST[kind] + 4 * sync[0] + 3] : 0;
        return { label: fxLabel(name), min, max, ...fxLook(texts, min, fw.LISTS), relayout: isNoteSwitch(texts, fw.LISTS), hidden: !!sync && v !== sync[1] };
      },
    });
  }
  return [0, ...range(4 * SLOTS[kind], (i) => FIRST[kind] + i)];
}

const CUSTOM = {
  mfx: fxParams, chorus: fxParams, reverb: fxParams,
  common(add) {
    const taken = [];
    for (const [o, n, min, max, first, name] of tables.common) {
      const button = /^(Upper|Lower) Tone (\d)$/.exec(name);
      if (!button) continue;
      const [label, l] = GROUPS[button[2] - 1];
      add({ at: o, nibbles: n, min, max, default: first, group: `Tone buttons ${button[1].toLowerCase()}`, label, options: l.map(([, s], i) => [i, s]), control: 'list', help: 'The tone that this TONE SELECT button calls.' });
      taken.push(...range(n, (i) => o + i));
    }
    return taken;
  },
  part(add, p) {
    const o = TONE, groups = GROUPS.map(([s], i) => [i, s]), now = (d) => toneAt(d, p.offset + o), groupOf = (d) => TONE_AT.get(now(d))?.g ?? GROUPS.length, send = (_v, ctx, d) => [bytesAt(d, ctx.deviceId, p, o, 3)];
    add({ at: o, size: 2, group: 'Tone', label: 'Group', min: 0, max: GROUPS.length, default: 0, options: groups, relayout: true, get: groupOf, set: (d, v) => { if (v < GROUPS.length && v !== groupOf(d)) tonePut(d, p.n, GROUPS[v][1][0][0]); }, send, dynamic: (d) => (groupOf(d) < GROUPS.length ? {} : { options: [...groups, [GROUPS.length, 'Other bank']] }) });
    add({ at: o + 2, group: 'Tone', label: 'Tone', min: 0, max: at3(127, 127, 127), default: TONES[0].v, program: true, control: 'list', options: ALL_TONES, get: now, set: (d, v) => tonePut(d, p.n, v), send, dynamic: (d) => { const g = groupOf(d), v = now(d); return { options: g < GROUPS.length ? GROUPS[g][1] : [[v, otherTone(v)]] }; } });
    add({ at: PART_TYPE, min: 0, max: PART_TYPES.length - 1, default: 0, group: 'Tone', label: 'Multi-effect type', options: PART_TYPES, control: 'list', help: 'The effect that belongs to the tone. The names above 078 are those of the RD-700SX.' });
    return [o, o + 1, o + 2, PART_TYPE];
  },
  external(add, p) {
    const taken = [], has = new Set(tables.external.map((r) => r[5]));
    for (const [name, [group, label, x]] of Object.entries(LOOK.external)) {
      if (!x?.sw || !has.has(name)) continue;
      const { sw, ...rest } = x, o = nameIn('external', name), a = p.offset + o;
      if (nameIn('external', sw) !== o - 1) throw new Error(`${N}: ${name}`);
      add({ at: o - 1, size: 2, min: 0, max: 128, default: 128, group, label, ...rest, get: (d) => (d[a - 1] ? d[a] : 128), set: (d, v) => { d[a - 1] = v < 128 ? 1 : 0; if (v < 128) d[a] = v; } });
      taken.push(o - 1, o);
    }
    return taken;
  },
};
for (const built of Object.values(BUILT)) {
  for (const p of built.parts) {
    const add = (x) => {
      const q = { section: p.section(x.group), ...x, group: p.row === 'internal' ? ZONES[p.n] : x.group, key: `${p.row}${p.n}_${x.at}`, offset: p.offset + x.at }, n = q.nibbles || q.size || 1;
      q.send ??= (_v, ctx, d) => bytesAt(d, ctx.deviceId, p, x.at, n);
      built.params.push(q);
    };
    const taken = new Set(CUSTOM[p.row]?.(add, p) ?? []);
    for (const [at, n, min, max, first, name] of tables[p.row]) {
      if (taken.has(at)) continue;
      if (name === 'Reserved') { add({ at, min, max, default: first, group: 'Not shown', label: `Reserved ${at}`, hidden: true, send: () => [], help: 'Reserved in the MIDI document. Never sent.' }); continue; }
      const [group, label, more] = LOOK[p.row]?.[name] ?? [];
      if (!label) throw new Error(`${N}: no text for ${p.row} ${name}`);
      add({ at, min, max, default: first, ...(n > 1 ? { nibbles: n } : {}), group, label, ...more });
    }
  }
  built.params.sort((x, y) => x.offset - y.offset);
}

// ------------------------------------------------------------------ valid values, first values
function safe(kind, data) {
  const built = BUILT[kind], d = new Uint8Array(built.size);
  d.set(Uint8Array.from(data).slice(0, built.size));
  for (const p of built.parts) {
    if (typesOf[p.row] && d[p.offset] >= typesOf[p.row].length) setFx(d, p.row, 0);
    for (const [o, n, min, max, first, name] of tables[p.row]) { if (/ Parameter$/.test(name)) continue; const v = valueAt(d, p.offset + o, n); put(d, p.offset + o, n, v < min || v > max ? first : v); }
  }
  for (const q of built.params) if (q.fxParam !== undefined) { const [, first, min, max] = paramsOf(q.fx, d[blockOf(q.fx).offset])[q.fxParam] ?? [0, 0, 0, 0], v = valueAt(d, q.offset, 4) - ZERO; put(d, q.offset, 4, (v < min || v > max ? first : v) + ZERO); }
  return d;
}
function defaults(kind) {
  const built = BUILT[kind], d = new Uint8Array(built.size);
  for (const p of built.parts) for (const [o, n, , , first] of tables[p.row]) put(d, p.offset + o, n, first);
  if (kind === 'system') return d;
  for (const p of built.parts) {
    if (p.row === 'part') { d[p.offset] = p.n; tonePut(d, p.n, p.n === 9 ? at3(86, 64, 0) : TONES[0].v); }
    if (p.row === 'internal') d[p.offset + nameIn('internal', 'Zone Switch')] = p.n ? 0 : 1;
    if (p.row === 'external') d[p.offset + nameIn('external', 'Transmit Channel')] = p.n;
  }
  setFx(d, 'chorus', 1); setFx(d, 'reverb', 1); setFx(d, 'mfx', 0);
  return d;
}
/** The unit gives a setup no name: the tones of its zones stand for it. */
const title = (d) => { const on = [0, 1].filter((n) => d[off('internal', n, 'Zone Switch')]); return (on.length ? on : [0]).map((n) => { const v = toneAt(d, toneOffset(n)); return TONE_AT.get(v)?.name ?? otherTone(v); }).join(' + '); };

// ------------------------------------------------------------------ reading and writing
const read = (api, a, size) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size);
async function fetchBlocks(api, kind) {
  const out = defaults(kind);
  for (const p of BUILT[kind].parts) for (const [o, n] of p.pieces) out.set(await read(api, p.address + o, n), p.offset + o);
  return out;
}
/** A whole sound without the reserved bytes. As on the RD-700SX a part takes its level and pan only while it is ready to receive them. */
function write(kind, data, dev) {
  const d = safe(kind, data);
  return BUILT[kind].parts.flatMap((p) => [
    ...(p.row === 'part' ? [say(dev, p, HEARS, [1, 1])] : []),
    ...p.writes.map(([o, n]) => { const x = d.slice(p.offset + o, p.offset + o + n); if (p.row === 'part') x.fill(1, HEARS - o, HEARS - o + 2); return say(dev, p, o, x); }),
    ...(p.row === 'part' && !(d[p.offset + HEARS] && d[p.offset + HEARS + 1]) ? [bytesAt(d, dev, p, HEARS, 2)] : []),
  ]);
}
function lay(kind, d, raw) {
  const m = parseDt1(raw, MODEL);
  if (!m?.ok) return false;
  const a = addrToInt(m.addr);
  let hit = false;
  for (const p of BUILT[kind].parts) for (let i = Math.max(0, p.address - a); i < m.data.length && a + i < p.address + p.size; i++) { d[p.offset + a + i - p.address] = m.data[i]; hit = true; }
  return hit;
}
const kindOf = (a) => Object.keys(BUILT).find((k) => BUILT[k].parts.some((p) => a >= p.address && a < p.address + p.size)) ?? null;
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' '), isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b), WORDS = { setup: 'Setup that plays', system: 'System' };
/** A SysEx file split into the objects it holds: the start of the common block, once more, starts the next setup. */
function libraryItems(msgs) {
  const items = [];
  for (const raw of msgs) {
    const m = parseDt1(raw, MODEL), a = m?.ok ? addrToInt(m.addr) : -1, kind = a < 0 ? null : kindOf(a);
    let it = items.findLast((x) => x.object === kind);
    if (it && kind === 'setup' && a === TEMP && m.data.length > 2) it = null;
    if (!it) { const n = items.filter((x) => x.object === kind).length; it = { key: `${kind ?? 'other'}${n || ''}`, label: kind ? `${kind === 'setup' ? 'Setup' : 'System'}${n ? ` ${n + 1}` : ''}` : 'Other messages', object: kind, name: '', msgs: [] }; items.push(it); }
    it.msgs.push(raw);
  }
  for (const it of items) if (it.object === 'setup') it.name = title(collect('setup', it.msgs));
  return items;
}
function collect(kind, msgs) { const d = defaults(kind); let any = false; for (const raw of msgs) any = lay(kind, d, raw) || any; return any ? safe(kind, d) : null; }
const fromSyx = (kind) => (msgs) => { // the first setup of a file with several
  let starts = 0;
  return collect(kind, msgs.filter((raw) => { const m = parseDt1(raw, MODEL), a = m?.ok ? addrToInt(m.addr) : -1; if (kind === 'setup' && a === TEMP && m.data.length > 2) starts++; return kindOf(a) === kind && (kind === 'system' || starts < 2); }));
};
const askAll = (kind) => (ctx) => BUILT[kind].parts.flatMap((p) => p.pieces.map(([o, n]) => rq1(MODEL, ctx.deviceId, intToAddr(p.address + o), n)));
const isData = (raw) => !!parseDt1(raw, MODEL), expect = (kind) => BUILT[kind].parts.reduce((n, p) => n + p.pieces.length, 0);
/** Calls a stored setup with a program change on the control channel. With that channel off it is set to 16 first. */
function recall(ctx, i) {
  const now = ctx?.loaded?.has('system') ? ctx.data.system[CONTROL] : 16, ch = now < 16 ? now : 15;
  return [...(now < 16 ? [] : [dt1(MODEL, ctx.deviceId, [0, 0, 0, CONTROL], [15])]), [0xb0 | ch, 0, 85], [0xb0 | ch, 32, 0], [0xc0 | ch, i]];
}
const select = async (api, i) => { for (const m of recall(api.ctx, i)) await api.send(m); await sleep(api.g?.demo ? 0 : 700); };
/** The tones of a stored setup: the unit selects it, then the two zones and their parts are read. */
async function nameOfSetup(api, _b, i) {
  await select(api, i);
  const d = defaults('setup');
  for (const n of [0, 1]) for (const p of [blockOf('internal', n), blockOf('part', n)]) d.set(await read(api, p.address, p.size), p.offset);
  return title(d);
}

// ------------------------------------------------------------------ simulator (demo mode, tests)
const DEMO_TONE = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0], [3, 6]];
function demo(i) {
  const d = defaults('setup'), k = i % 8, [g, t] = DEMO_TONE[k], l = GROUPS[g][1];
  tonePut(d, 0, l[(t + Math.floor(i / 8)) % l.length][0]);
  if (k === 1) { d[off('internal', 1, 'Zone Switch')] = 1; tonePut(d, 1, GROUPS[3][1][6][0]); d[off('part', 1, 'Part Level (CC# 7)')] = 80; }
  if (k === 2) setFx(d, 'mfx', 21);
  return safe('setup', d);
}
function simulate() {
  const mem = new Map(), lie = (kind, d) => { for (const p of BUILT[kind].parts) for (let i = 0; i < p.size; i++) mem.set(p.address + i, d[p.offset + i]); };
  lie('system', defaults('system')); lie('setup', demo(0));
  let bank = 0;
  return {
    mem,
    handle(d) {
      const s = d[0] & 0xf0, control = (d[0] & 15) === mem.get(CONTROL);
      if (s === 0xb0) { if (control && d[1] === 0) bank = d[2]; return []; }
      if (s === 0xc0) { if (control && bank === 85 && d[1] < SETUPS) lie('setup', demo(d[1])); return []; }
      if (d[0] !== 0xf0) return null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x04, 0x02, 0, 0, 0, 1, 0, 0, 0xf7]];
      if (!isOurs(d) || d.at(-1) !== 0xf7 || (d[2] !== 0x10 && d[2] !== 0x7f)) return null;
      const m = parseDt1(d, MODEL);
      if (m) { const a = addrToInt(m.addr); if (m.ok) m.data.forEach((v, i) => { if (mem.has(a + i)) mem.set(a + i, v); }); return []; }
      if (d[6] !== 0x11 || d.length !== 17 || (d.slice(7, 16).reduce((x, y) => x + y, 0) & 127)) return [];
      const a = addrToInt(Array.from(d.slice(7, 11))), size = addrToInt(Array.from(d.slice(11, 15)));
      return mem.has(a) && mem.has(a + size - 1) ? [dt1(MODEL, 0x10, intToAddr(a), range(size, (i) => mem.get(a + i) ?? 0))] : [];
    },
  };
}
function describe(raw) {
  const m = parseDt1(raw, MODEL);
  if (m) { const k = kindOf(addrToInt(m.addr)); return `${N} DT1 ${hex(m.addr)} (${m.data.length} bytes)${k ? `: ${WORDS[k]}` : ''}${m.ok ? '' : ' checksum error'}`; }
  return isOurs(raw) && raw[6] === 0x11 ? `${N} RQ1 ${hex(raw.slice(7, 11))} size ${addrToInt(Array.from(raw.slice(11, 15)))}` : null;
}

// ------------------------------------------------------------------ the definition
const TR = rdgxTranslator({
  family: 'roland-rd300sx', zones: 2, size: BUILT.setup.size, init: () => defaults('setup'), safe: (d) => safe('setup', d), nameOf: title, setName: () => {}, TONE_AT, TONES, WHEELS: [], effects: SHOWN.mfx, toneGet: toneAt, tonePut: (d, _o, v, i) => tonePut(d, i, v),
  zone(_d, i) {
    const p = (s) => off('part', i, s), z = (s) => off('internal', i, s);
    return { on: z('Zone Switch'), low: z('Keyboard Range Lower'), high: z('Keyboard Range Upper'), transpose: z('keyboard Transpose'), tone: toneOffset(i), level: p('Part Level (CC# 7)'), chorus: p('Chorus Amount'), reverb: p('Reverb Amount'), coarse: p('Coarse Tune'), fine: p('Fine Tune'), mono: p('Mono/Poly'), bend: p('Pitch Bend Range'), porta: p('Portamento Switch'), time: p('Portamento Time') };
  },
  at: { mfx: off('common', 0, 'MFX Switch'), chorus: blockOf('chorus').offset, reverb: blockOf('reverb').offset },
  mfxType: (d) => d[MFX.offset], setFx: (d, k, t) => { if (k === 'mfx') d[SOURCE] = 0; setFx(d, k, t); },
});
const object = (kind) => ({
  init: () => defaults(kind), params: BUILT[kind].params, size: BUILT[kind].size, cols: 3, receive: (raw, data) => { const d = Uint8Array.from(data); return lay(kind, d, raw) ? d : null; },
  toSyx: (d, ctx) => write(kind, d, ctx.deviceId).flat(), fromSyx: fromSyx(kind), fetch: (api) => fetchBlocks(api, kind),
});
const categoryOf = rdCategories(GROUPS), PART_NAMES = range(PARTS, (i) => `Part ${i + 1}`), parts = PART_NAMES.map((label, i) => ({ key: `p${i}`, label }));

export default {
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 20,
  gapAfter: (raw) => ((raw[0] & 0xf0) === 0xc0 ? 700 : 0),
  speedTest: { target: { object: 'setup', label: 'Setup' } },
  describe, simulate, libraryItems,
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x04 && raw[7] === 0x02 && !raw[8] && !raw[9],
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isOwn: isOurs, isRequest: (raw) => isOurs(raw) && raw[6] === 0x11,
  fullDump: [
    ...['setup', 'system'].map((k) => ({ request: WORDS[k], accept: isData, expect: expect(k) })),
    ...range(SETUPS, (i) => ({ label: `Setup ${setupNo(i)}`, entry: 'Setups', group: 'Setups', bytes: (ctx) => [...recall(ctx, i), ...askAll('setup')(ctx)], accept: isData, expect: expect('setup'), seconds: 4 })),
  ],
  // reading the memory plays its sounds one after another: put back what played before
  afterFullDump: async ({ ctx, results, send }) => {
    if (!results.slice(2).some((r) => r?.messages?.length)) return;
    const d = fromSyx('setup')([results[0]?.messages ?? []].flat());
    if (d) for (const m of write('setup', d, ctx.deviceId)) await send(m);
  },
  requests: ['setup', 'system'].map((k) => ({ label: WORDS[k], bytes: askAll(k) })),
  unitSetup: [{ name: 'MIDI TX', value: 'ON', where: '[SHIFT] + [MIDI TX]', need: 'the MIDI zones for external instruments.' }],
  coverage: "Edits the setup that plays: two zones, 16 parts, effects, rhythm and MIDI zones, and the system settings. Reads all 32 setups; the unit stores them itself. Built from the maker's documents alone: the operating system was not available. Not checked on hardware.",
  midiNotes: ['Bank select 85 / 0 and a program change 1-32 on the control channel select the setups S.11-S.84.'],
  objects: [
    {
      key: 'setup', page: 'Setup', icon: '♫', label: 'Setup', autoLoad: true, ...object('setup'), name: title, category: (d) => categoryOf(toneAt(d, toneOffset(0))),
      toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
      sections: [{ key: 'zones', label: 'Keyboard' }, ...parts, { key: 'fx', label: 'Effects' }, { key: 'play', label: 'Rhythm, pedal and buttons' }, ...ZONES.map((s, i) => ({ key: `x${i}`, label: `MIDI ${s}` }))],
      layout: ['Channel and program', 'Tone', ...ZONES, 'Part', 'Playing', 'Sound', 'Keyboard', 'Key touch', 'Keys', 'Level and pan', 'Tuning', 'Controllers', 'Multi-effect', 'Effects', 'Chorus and delay', 'Reverb', 'Rhythm', 'Tone buttons upper', 'Pedal', 'Tone buttons lower', 'MIDI'].map((group) => ({ group })),
      groupInfo: { Sound: { envelope: false }, Upper: { note: 'Its tone is on the page Part 1.' }, Lower: { note: 'Its tone is on the page Part 2.' } },
      sendAll: { label: `Send to the ${N}`, memory: false, build: (d, ctx) => write('setup', d, ctx.deviceId) },
      note: 'Edits the setup that plays. To store it, press [WRITE] on the unit. A setup has no name of its own: the page shows its tones.',
      generator: { exclude: [...ZONES, 'Keyboard', 'Key touch', 'Keys', 'Controllers', 'Pedal', 'MIDI', 'Channel and program', 'Level and pan', 'Tuning', 'Tone', 'Tone buttons upper', 'Tone buttons lower'], parts: [{ key: 'parts', label: 'Parts', sections: parts.map((p) => p.key) }, { key: 'fx', label: 'Effects', sections: ['fx'] }, { key: 'play', label: 'Rhythm', sections: ['play'] }] },
      multi: { page: 'MIDI channels', label: 'Parts', count: PARTS, section: (i) => `p${i}`, partLabel: (i) => PART_NAMES[i], columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Tone', params: ['Group', 'Tone'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }], note: "The owner's manual says that Upper is always on channel 1 and Lower on channel 2. The MIDI document has a setting for the channels." },
      slots: {
        label: 'Setups', banks: [[0, 'Setups']], count: () => SETUPS, slotLabel: (_b, i) => setupNo(i), name: title, recall: (_b, i, ctx) => recall(ctx, i),
        scannable: () => true, scanNote: () => 'Selects the 32 setups one after another, for about 45 seconds, and lists their tones. The setup that plays comes back afterwards, with its edits.',
        fetch: async (api, _b, i) => { await select(api, i); return fetchBlocks(api, 'setup'); }, fetchName: nameOfSetup,
        scanBank: async (api, b, onName, stop) => { const before = await fetchBlocks(api, 'setup'); try { for (let i = 0; i < SETUPS && !stop?.(); i++) onName(i, await nameOfSetup(api, b, i)); } finally { for (const m of write('setup', before, api.ctx.deviceId)) await api.send(m); } },
        writable: () => false, note: () => 'Edit selects the setup on the unit. With its control channel off, the editor sets it to 16.',
      },
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...object('system'), sections: [{ key: 'system', label: 'System' }, { key: 'sound', label: 'Sound Control' }],
      layout: ['Tuning and level', 'MIDI', 'Pedals', 'V-LINK', 'Compressor', 'Compressor: low band', 'Compressor: mid band', 'Compressor: high band'].map((group) => ({ group })),
      sendAll: { label: `Send to the ${N}`, memory: false, build: (d, ctx) => write('system', d, ctx.deviceId) },
      note: 'To keep a system change after power off, press [EDIT], select System, then press [WRITE] and [ENTER] on the unit.',
    },
  ],
  _test: { categoryOf, MODEL, BUILT, GROUPS, TONE_AT, tables, typesOf, SHOWN, MFX, blockOf, nameIn, off, toneOffset, toneAt, safe, defaults, write, recall, fromSyx, setFx, demo, expect, title },
};
