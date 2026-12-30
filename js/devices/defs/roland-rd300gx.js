// Roland RD-300GX (2008): stage piano, the small RD-700GX. A setup has three keyboard zones, 16 parts, one multi-effect, chorus, reverb and rhythm.
// From Roland's MIDI Implementation and owner's manual; texts and effect types of roland-rdgx.js. The operating system of the unit is not at
// hand, so nothing here was checked against it. What is assumed: docs/devices/roland-rd300gx.md
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import * as fw from './roland-rdgx-fw.js';
import { looks, tonesOf, pick } from './roland-rdgx.js';
import { A, range, split, listed, OFF_ON } from './roland-ckp.js';
import { fxLabel, fxLook, typeNames, isNoteSwitch } from './roland-rdgx-texts.js';
import { rdgxTranslator } from './roland-rdgx-translate.js';
import { rdCategories } from './roland-rd-category.js';
import { ROWS, TONES as TONE_TEXT, PATTERNS } from './roland-rd300gx-data.js';

const N = 'RD-300GX', MODEL = [0x00, 0x00, 0x2c], ZERO = 32768, NAME_LEN = 12, SETUPS = 32, ZONES = split('Upper 1|Upper 2|Lower'), PARTS = 16;
const num = (n, w = 3) => String(n).padStart(w, '0'), at3 = (msb, lsb, pc) => msb * 16384 + lsb * 128 + pc, nib = (v, n) => range(n, (i) => (v >> (4 * (n - 1 - i))) & 15);
const valueAt = (d, at, n = 1) => { let v = n > 1 ? 0 : d[at]; if (n > 1) for (let i = 0; i < n; i++) v = v * 16 + (d[at + i] & 15); return v; }, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NOT_IN_MANUAL = "In the maker's MIDI document, not in the owner's manual.", BORROWED = "The maker's document gives no address for this block: the editor uses that of the RD-700GX. Not proven for the RD-300GX.";

// ------------------------------------------------------------------ tones
const GROUPS = TONE_TEXT.map(([label, s]) => [label, tonesOf(s).map(([v, name], i) => [v, `${num(i + 1)} ${name}`])]);
const TONE_AT = new Map(GROUPS.flatMap(([, l], g) => l.map(([v, text], i) => [v, { v, g, i, text, name: text.slice(4) }]))), TONES = [...TONE_AT.values()], ALL_TONES = TONES.map((t) => [t.v, t.text]);
const toneAt = (d, o) => at3(d[o], d[o + 1], d[o + 2]), otherTone = (v) => `Bank ${v >> 14}/${(v >> 7) & 127}, program ${(v & 127) + 1}`;

// ------------------------------------------------------------------ effects: the types 0-78 of the RD-700GX have the numbers and names of this manual
const TYPE_LISTS = fw.FX_OF.rdgx.map((l) => l.flatMap(([a, n]) => fw.TYPES.slice(a, a + n))), typesOf = { mfx: TYPE_LISTS[0].slice(0, 79), chorus: TYPE_LISTS[1], reverb: TYPE_LISTS[2] };
const FX_NAMES = typeNames(typesOf.mfx), UNKNOWN = typesOf.mfx.length, FIRST = { mfx: 16, chorus: 4, reverb: 3 }, SLOTS = { mfx: 32, chorus: 20, reverb: 20 }, FX_CARD = { mfx: 'Multi-effect', chorus: 'Chorus and delay', reverb: 'Reverb' };
/** What the display of this unit calls them: some types by what its buttons change. */
const OWN = { mfx: { 2: 'Mid cut', 3: 'Low cut', 5: 'Notch filter', 13: 'Multi phaser' }, chorus: {}, reverb: { 1: 'Stage' } }, SHOWN = Object.fromEntries(Object.entries(typesOf).map(([k, l]) => [k, typeNames(l).map((s, i) => OWN[k][i] ?? s)]));
const fxTypeAt = (kind, d, base) => (kind === 'mfx' ? valueAt(d, base + 2, 2) : d[base]), paramsOf = (kind, t) => typesOf[kind][Math.min(t, typesOf[kind].length - 1)].at(-1);

// ------------------------------------------------------------------ texts of the values
const LOOK = looks({ N, gx: true, patterns: PATTERNS, styles: '', pianos: GROUPS[0][1].map(([, s]) => s.slice(4)), models: [] });
const relabel = (row, name, change) => { const [group, label, more = {}] = LOOK[row][name]; LOOK[row][name] = [change.group ?? group, change.label ?? label, { ...more, ...change.more }]; };
const PEDAL = split('Off|Soft|Sostenuto|Expression|Modulation|Bend up|Bend down|Aftertouch|Start / stop|Tap tempo|Rhythm play / stop|Song play / stop|Audio Key on / off|Multi-effect on / off');
const BUTTON = split('Off|Couple +1 octave|Couple -1 octave|Couple +2 octaves|Couple -2 octaves|Couple +5th|Couple -4th|Octave up|Octave down|Start / stop|Tap tempo|Rhythm play / stop|Song play / stop');
relabel('common', 'FC 1 Assign', { label: 'Control pedal', more: pick(PEDAL) });
for (const s of ['S1', 'S2']) relabel('common', `${s} Assign`, { more: pick(BUTTON) });
relabel('common', 'MFX Source', { label: 'Multi-effect of', more: { ...listed(ZONES.join('|')), help: 'The zone that the multi-effect works on.' } });
relabel('common', 'SETUP Tempo', { more: { max: 500, help: 'Beats per minute.' } });
relabel('system', 'FC1 Polarity', { label: 'Control pedal polarity' });
relabel('play', 'Rhythm Output Port', { more: { ...listed('Internal|MIDI') } });
relabel('play', 'Arpeggio Zone', { more: { ...listed(`All|${ZONES.join('|')}`) } });
relabel('play', 'Arpeggio Style', { more: { max: 127, options: range(128, (i) => [i, String(i + 1)]), control: 'list', help: 'The maker gives no names for the styles.' } });
relabel('part', 'MFX1 Switch', { label: 'Multi-effect' });
for (const row of ['internal', 'external']) relabel(row, 'FC1 Switch', { label: 'Control pedal' });
relabel('external', 'FC2 Switch', { label: 'Pedal FC2', more: { help: 'The unit has no such socket.' } });
LOOK.external['Control Slider Switch (LOWER)'] = ['Controllers', 'Slider Lower', OFF_ON];

// ------------------------------------------------------------------ the blocks
const TEMP = A('10 00 00 00'), place = (hh, mm) => TEMP + (hh << 14) + (mm << 7), CARDS = { Rhythm: 'play', Arpeggio: 'play', Effects: 'fx', 'Key touch': 'zones', Keyboard: 'zones' };
const SETUP = [
  { row: 'common', at: place(0, 0), section: (g) => CARDS[g] ?? 'common' }, { row: 'play', at: place(0, 2), section: () => 'play' }, { row: 'chorus', at: place(0, 4), section: () => 'fx' }, { row: 'reverb', at: place(0, 6), section: () => 'fx' },
  { row: 'mfx', at: place(0, 0x10), section: () => 'fx' }, // the address of the RD-700GX, see BORROWED
  ...ZONES.map((_, n) => ({ row: 'internal', n, at: place(0, 0x30 + n), section: () => 'zones' })), ...ZONES.map((_, n) => ({ row: 'external', n, at: place(0, 0x40 + n), section: () => `x${n}` })),
  ...range(PARTS, (n) => ({ row: 'part', n, at: place(0, 0x50 + n), section: () => `p${n}` })), ...range(PARTS, (n) => ({ row: 'piano', n, at: place(1, n), section: () => `p${n}` })),
];
const SYSTEM = [{ row: 'system', at: 0, section: () => 'system' }, { row: 'sound', at: A('00 00 02 00'), section: () => 'sound' }, { row: 'vlink', at: A('00 00 04 00'), section: () => 'system' }];
const tables = Object.fromEntries(Object.entries(ROWS).map(([row, l]) => { let o = 0; return [row, l.flatMap(([n, min, max, first, name, times = 1]) => range(times, () => { const r = [o, n, min, max, first, name]; o += n; return r; }))]; }));
const sizeOf = (row) => { const r = tables[row].at(-1); return r[0] + r[1]; }, nameIn = (row, name) => { const r = tables[row].find((x) => x[5] === name); if (!r) throw new Error(`${N}: ${row} ${name}`); return r[0]; };
/** Messages of 128 bytes at most, cut between values. */
function cut(table, from = 0) {
  const out = [];
  for (const [o, n] of table) if (o >= from) { const last = out.at(-1); if (last && last[1] + n <= 128) last[1] += n; else out.push([o, n]); }
  return out;
}
const lay$ = (blocks) => { let size = 0; const parts = blocks.map((b) => { const p = { ...b, n: b.n ?? 0, address: b.at, offset: size, size: sizeOf(b.row), pieces: cut(tables[b.row]) }; size += p.size; return p; }); return { parts, size, params: [] }; };
const BUILT = { setup: lay$(SETUP), system: lay$(SYSTEM) }, S = BUILT.setup, FLAG = S.size; // the last byte is the editor's own: 1, the unit gave no answer about the multi-effect
S.size++;
const blockOf = (row, n = 0) => S.parts.find((p) => p.row === row && p.n === n), off = (row, n, name) => blockOf(row, n).offset + nameIn(row, name), MFX = blockOf('mfx'), SOURCE = off('common', 0, 'MFX Source');
const TONE = nameIn('part', 'Tone Bank Select MSB (CC# 0)'), toneOffset = (n) => blockOf('part', n).offset + TONE, put = (d, o, n, v) => { d.set(n > 1 ? nib(v, n) : [v], o); };
const bytesAt = (d, dev, p, o, n) => dt1(MODEL, dev, intToAddr(p.address + o), Array.from(d.slice(p.offset + o, p.offset + o + n)));
/** A tone, and with a piano tone the piano that its designer works on. */
const tonePut = (d, n, v) => { d.set([v >> 14, (v >> 7) & 127, v & 127], toneOffset(n)); const t = TONE_AT.get(v); if (t?.g === 0) d[blockOf('piano', n).offset] = t.i; };
const isPiano = (d, n) => TONE_AT.get(toneAt(d, toneOffset(n)))?.g === 0;

/** Puts a type with its first values into the bytes of a block. */
function setFx(d, kind, t) {
  const p = blockOf(kind);
  if (kind === 'mfx') { put(d, p.offset + 2, 2, t); d[FLAG] = 0; mirror(d); } else d[p.offset] = t;
  d.set(range(SLOTS[kind], (k) => nib(ZERO + (paramsOf(kind, t)[k]?.[1] ?? 0), 4)).flat(), p.offset + FIRST[kind]);
}
/** The part of the zone with the multi-effect has the type too. */
function mirror(d) { d[off('part', Math.min(d[SOURCE], 2), 'MFX1 Type')] = fxTypeAt('mfx', d, MFX.offset); }

function fxParams(add, p) {
  const kind = p.row, types = typesOf[kind], base = p.offset, first = kind === 'mfx' ? 2 : 0, names = SHOWN[kind], all = names.map((s, i) => [i, kind === 'mfx' ? `${num(i, 2)} ${s}` : s]);
  add({
    at: first, ...(kind === 'mfx' ? { nibbles: 2 } : {}), min: 0, max: types.length - 1, default: 0, group: FX_CARD[kind], label: kind === 'mfx' ? 'Type' : 'Effect', options: all, relayout: true, control: 'list', help: 'A new type starts with its own first values.',
    ...(kind === 'mfx' ? { get: (d) => (d[FLAG] ? UNKNOWN : fxTypeAt(kind, d, base)), dynamic: (d) => (d[FLAG] ? { max: UNKNOWN, options: [...all, [UNKNOWN, 'Not known']] } : {}) } : {}),
    set: (d, v) => { if (v < types.length && (fxTypeAt(kind, d, base) !== v || (kind === 'mfx' && d[FLAG]))) setFx(d, kind, v); }, // (its message carries the first values, so they are set with it)
    send: (_v, ctx, d) => (kind === 'mfx' && d[FLAG] ? [] : [...cut(tables[kind], first).map(([o, n]) => bytesAt(d, ctx.deviceId, p, o, n)), ...(kind === 'mfx' ? [bytesAt(d, ctx.deviceId, blockOf('part', Math.min(d[SOURCE], 2)), nameIn('part', 'MFX1 Type'), 1)] : [])]),
  });
  for (let k = 0; k < SLOTS[kind]; k++) {
    add({
      at: FIRST[kind] + 4 * k, nibbles: 4, bias: ZERO, min: Math.min(0, ...types.map((t) => t.at(-1)[k]?.[2] ?? 0)), max: Math.max(1, ...types.map((t) => t.at(-1)[k]?.[3] ?? 0)), default: 0, group: FX_CARD[kind], label: `Parameter ${k + 1}`, fxParam: k, fx: kind,
      dynamic: (d) => {
        const q = paramsOf(kind, fxTypeAt(kind, d, base))[k];
        if (!q || (kind === 'mfx' && d[FLAG])) return { hidden: true };
        const [name, , min, max, texts, sync] = q, v = sync ? d[base + FIRST[kind] + 4 * sync[0] + 3] : 0;
        return { label: fxLabel(name), min, max, ...fxLook(texts, min), relayout: isNoteSwitch(texts), hidden: !!sync && v !== sync[1] };
      },
    });
  }
  return [first, ...(kind === 'mfx' ? [3] : []), ...range(4 * SLOTS[kind], (i) => FIRST[kind] + i)];
}

const BUTTONS = GROUPS.map(([, l]) => l.map(([, s], i) => [i, s])), BUTTON_NAME = GROUPS.map(([s]) => s);
const CUSTOM = {
  mfx: fxParams, chorus: fxParams, reverb: fxParams,
  common(add, p) {
    const taken = [];
    for (const [o, n, min, max, first, name] of tables.common) {
      const voice = /^Voice Reserve (\d+)$/.exec(name), button = /^(Upper|Lower) Tone Category (\d)$/.exec(name);
      if (name === 'SETUP Name') add({ at: o, min, max, default: first, group: 'Name', label: `Letter ${o + 1}`, hidden: true });
      else if (voice) add({ at: o, min, max, default: first, group: 'Voice reserve', label: `Part ${voice[1]}`, format: (v) => (v === 64 ? 'Full' : String(v)), help: 'The 16 parts share 64 voices.', dynamic: (d) => ({ max: Math.max(d[p.offset + o], 64 - VOICES.reduce((s, x) => s + d[x], 0) + d[p.offset + o]) }) });
      else if (button) {
        const l = BUTTONS[button[2] - 1];
        add({ at: o, nibbles: n, min, max: l.length - 1, default: first, group: `Tone buttons ${button[1].toLowerCase()}`, label: BUTTON_NAME[button[2] - 1], options: l, control: 'list', help: 'The tone that this TONE SELECT button calls.', dynamic: (d) => { const v = valueAt(d, p.offset + o, n); return v < l.length ? {} : { max: v, options: [...l, [v, `Tone ${v + 1} of the button`]] }; } });
      } else continue;
      taken.push(...range(n, (i) => o + i));
    }
    return taken;
  },
  part(add, p) {
    const o = TONE, groups = GROUPS.map(([s], i) => [i, s]), now = (d) => toneAt(d, p.offset + o), groupOf = (d) => TONE_AT.get(now(d))?.g ?? GROUPS.length, type = nameIn('part', 'MFX1 Type');
    const send = (_v, ctx, d) => [bytesAt(d, ctx.deviceId, p, o, 3), ...(isPiano(d, p.n) ? [bytesAt(d, ctx.deviceId, blockOf('piano', p.n), 0, 1)] : [])];
    add({ at: o, size: 2, group: 'Tone', label: 'Group', min: 0, max: GROUPS.length, default: 0, options: groups, relayout: true, get: groupOf, set: (d, v) => { if (v < GROUPS.length && v !== groupOf(d)) tonePut(d, p.n, GROUPS[v][1][0][0]); }, send, dynamic: (d) => (groupOf(d) < GROUPS.length ? {} : { options: [...groups, [GROUPS.length, 'Other bank']] }) });
    add({ at: o + 2, group: 'Tone', label: 'Tone', min: 0, max: at3(127, 127, 127), default: TONES[0].v, program: true, control: 'list', relayout: true, options: ALL_TONES, get: now, set: (d, v) => tonePut(d, p.n, v), send, dynamic: (d) => { const g = groupOf(d), v = now(d); return { options: g < GROUPS.length ? GROUPS[g][1] : [[v, otherTone(v)]] }; } });
    const all = SHOWN.mfx.map((s, i) => [i, `${num(i, 2)} ${s}`]);
    add({ at: type, min: 0, max: 125, default: 0, group: 'Tone', label: 'Multi-effect type', options: all, control: 'list', help: 'The effect that belongs to the tone.', dynamic: (d) => { const v = d[p.offset + type]; return v < all.length ? { max: all.length - 1 } : { options: [...all, [v, `Type ${v}`]] }; } });
    return [o, o + 1, o + 2, type];
  },
  external(add, p) {
    const taken = [];
    for (const [name, [group, label, x]] of Object.entries(LOOK.external)) {
      if (!x?.sw) continue;
      const { sw, ...rest } = x, o = nameIn('external', name), a = p.offset + o;
      if (nameIn('external', sw) !== o - 1) throw new Error(`${N}: ${name}`);
      add({ at: o - 1, size: 2, min: 0, max: 128, default: 128, group, label, ...rest, get: (d) => (d[a - 1] ? d[a] : 128), set: (d, v) => { d[a - 1] = v < 128 ? 1 : 0; if (v < 128) d[a] = v; } });
      taken.push(o - 1, o);
    }
    return taken;
  },
};
const VOICES = tables.common.filter((r) => /^Voice Reserve/.test(r[5])).map((r) => r[0]);
for (const [kind, built] of Object.entries(BUILT)) {
  for (const p of built.parts) {
    const add = (x) => {
      const q = { section: p.section(x.group), ...x, group: p.row === 'internal' ? ZONES[p.n] : x.group, key: `${p.row}${p.n}_${x.at}`, offset: p.offset + x.at }, n = q.nibbles || q.size || 1;
      q.send ??= (_v, ctx, d) => bytesAt(d, ctx.deviceId, p, x.at, n);
      built.params.push(q);
    };
    const taken = new Set(CUSTOM[p.row]?.(add, p) ?? []);
    for (const [at, n, min, max, first, name] of tables[p.row]) {
      if (taken.has(at)) continue;
      const [group, label, { only, ...more } = {}] = LOOK[p.row]?.[name] ?? ['Not shown', `Reserved ${at}`, { hidden: true, help: "Reserved in the maker's map. Kept as it is." }];
      add({ at, min, max, default: first, ...(n > 1 ? { nibbles: n } : {}), group, label, ...more, ...(only ? { dynamic: (d) => ({ hidden: !isPiano(d, p.n) }) } : p.row === 'piano' && !more.hidden ? { dynamic: (d) => ({ hidden: !isPiano(d, p.n) }) } : {}) });
    }
  }
  built.params.sort((x, y) => x.offset - y.offset);
  if (kind === 'setup') built.params.push({ key: 'mfx_known', section: 'fx', group: 'Not shown', label: 'Multi-effect not answered', offset: FLAG, min: 0, max: 1, default: 0, hidden: true, send: () => [] });
}

// ------------------------------------------------------------------ valid values, first values
function safe(kind, data) {
  const built = BUILT[kind], d = new Uint8Array(built.size);
  d.set(Uint8Array.from(data).slice(0, built.size));
  for (const p of built.parts) {
    if (typesOf[p.row] && fxTypeAt(p.row, d, p.offset) >= typesOf[p.row].length) { const f = d[FLAG]; setFx(d, p.row, 0); if (p.row === 'mfx') d[FLAG] = f; }
    for (const [o, n, min, max, first, name] of tables[p.row]) { if (/^(MFX|Chorus|Reverb) (Parameter|Type)/.test(name)) continue; const v = valueAt(d, p.offset + o, n); put(d, p.offset + o, n, v < min || v > max ? first : v); }
  }
  if (kind === 'system') return d;
  d[FLAG] = d[FLAG] ? 1 : 0;
  for (const q of built.params) if (q.fxParam !== undefined) { const [, first, min, max] = paramsOf(q.fx, fxTypeAt(q.fx, d, blockOf(q.fx).offset))[q.fxParam] ?? [0, 0, 0, 0], v = valueAt(d, q.offset, 4) - ZERO; put(d, q.offset, 4, (v < min || v > max ? first : v) + ZERO); }
  return d;
}
const NAME = {
  length: NAME_LEN, get: (d) => String.fromCharCode(...d.slice(0, NAME_LEN)).trimEnd(),
  set: (d, s) => { const t = String(s ?? '').replace(/[^ -~]/g, ' ').slice(0, NAME_LEN).padEnd(NAME_LEN); for (let i = 0; i < NAME_LEN; i++) d[i] = t.charCodeAt(i); return d; },
};
function defaults(kind) {
  const built = BUILT[kind], d = new Uint8Array(built.size);
  for (const p of built.parts) for (const [o, n, , , first] of tables[p.row]) put(d, p.offset + o, n, first);
  if (kind === 'system') return d;
  for (const p of built.parts) { if (p.row === 'part') { d[p.offset] = p.n; tonePut(d, p.n, TONES[0].v); } if (p.row === 'internal') d[p.offset + nameIn('internal', 'Zone Switch')] = p.n ? 0 : 1; if (p.row === 'external') { d[p.offset + nameIn('external', 'Zone Switch')] = 0; d[p.offset + nameIn('external', 'Transmit Channel')] = p.n; } }
  setFx(d, 'chorus', 1); setFx(d, 'reverb', 1); setFx(d, 'mfx', 0);
  return NAME.set(d, 'New Setup');
}

// ------------------------------------------------------------------ reading and writing
const read = (api, a, size, opts) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size, opts);
async function fetchBlocks(api, kind) {
  const out = defaults(kind);
  for (const p of BUILT[kind].parts) {
    try { for (const [o, n] of p.pieces) out.set(await read(api, p.address + o, n, p.row === 'mfx' ? { timeout: 1200, retries: 1 } : {}), p.offset + o); } catch (e) { if (p.row !== 'mfx') throw e; setFx(out, 'mfx', 0); out[FLAG] = 1; }
  }
  return out;
}
/** A whole sound. As on the RD-700GX: the parts last, their level and pan after they are ready to receive them, and all voices free before new ones are reserved. */
function write(kind, data, dev) {
  const d = safe(kind, data), hears = nameIn('part', 'Receive Volume Switch');
  return BUILT[kind].parts.filter((p) => !(p.row === 'mfx' && d[FLAG])).flatMap((p) => [
    ...(p.row === 'common' ? [dt1(MODEL, dev, intToAddr(p.address + VOICES[0]), VOICES.map(() => 0))] : []), ...(p.row === 'part' ? [dt1(MODEL, dev, intToAddr(p.address + hears), [1, 1])] : []), ...p.pieces.map(([o, n]) => bytesAt(d, dev, p, o, n)),
  ]);
}
function lay(kind, d, raw) {
  const m = parseDt1(raw, MODEL);
  if (!m?.ok) return false;
  const a = addrToInt(m.addr);
  let hit = false;
  for (const p of BUILT[kind].parts) for (let i = Math.max(0, p.address - a); i < m.data.length && a + i < p.address + p.size; i++) { d[p.offset + a + i - p.address] = m.data[i]; hit = true; if (p.row === 'mfx') d[FLAG] = 0; }
  return hit;
}
const kindOf = (a) => Object.keys(BUILT).find((k) => BUILT[k].parts.some((p) => a >= p.address && a < p.address + p.size)) ?? null;
const fromSyx = (kind) => (msgs) => {
  const d = defaults(kind), seen = new Set();
  if (kind === 'setup') d[FLAG] = 1; // a file may lack the multi-effect
  let any = false;
  for (const raw of msgs) {
    const m = parseDt1(raw, MODEL), a = m?.ok ? addrToInt(m.addr) : -1;
    if (kindOf(a) !== kind || (a === TEMP && m.data.length >= NAME_LEN && seen.has(a))) continue; // the first one of a file with several
    seen.add(a); any = lay(kind, d, raw) || any;
  }
  return any ? safe(kind, d) : null;
};
/** All requests, the multi-effect first: its answer may not come. */
const askAll = (kind) => (ctx) => [...BUILT[kind].parts].sort((a, b) => (b.row === 'mfx') - (a.row === 'mfx')).flatMap((p) => p.pieces.map(([o, n]) => rq1(MODEL, ctx.deviceId, intToAddr(p.address + o), n)));
const isData = (raw) => !!parseDt1(raw, MODEL), inMfx = (raw) => { const a = addrToInt(parseDt1(raw, MODEL)?.addr ?? [0, 0, 0, 0]); return a >= MFX.address && a < MFX.address + MFX.size; };
const expect = (kind) => BUILT[kind].parts.reduce((n, p) => n + p.pieces.length, 0), enough = (kind) => (kind === 'setup' ? (got) => got.filter((m) => !inMfx(m)).length >= expect(kind) - MFX.pieces.length : expect(kind));
/** Calls a stored setup with a program change on the control channel. The unit leaves the factory with that channel off: then it is set to 16 first. */
function recall(ctx, i) {
  const now = ctx?.loaded?.has('system') ? ctx.data.system[5] : 16, ch = now < 16 ? now : 15;
  return [...(now < 16 ? [] : [dt1(MODEL, ctx.deviceId, [0, 0, 0, 5], [15])]), [0xb0 | ch, 0, 85], [0xb0 | ch, 32, 0], [0xc0 | ch, i]];
}
const nameText = (b) => String.fromCharCode(...b).trimEnd(), select = async (api, i) => { for (const m of recall(api.ctx, i)) await api.send(m); await sleep(api.g?.demo ? 0 : 700); };
const nameOfSetup = async (api, _b, i) => { await select(api, i); return nameText(await read(api, TEMP, NAME_LEN)); };

// ------------------------------------------------------------------ simulator (demo mode, tests)
const DEMO = ['Demo Grand', 'Demo EP Pad', 'Demo Organ', 'Demo Strings', 'Demo Guitar', 'Demo Brass', 'Demo Choir', 'Demo Bass'], DEMO_TONE = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0], [4, 7]];
function demo(i) {
  const d = defaults('setup'), k = i % DEMO.length, [g, t] = DEMO_TONE[k], l = GROUPS[g][1];
  NAME.set(d, `${DEMO[k]}${i < DEMO.length ? '' : ` ${1 + Math.floor(i / DEMO.length)}`}`);
  tonePut(d, 0, l[(t + Math.floor(i / DEMO.length)) % l.length][0]);
  if (k === 1) { d[off('internal', 1, 'Zone Switch')] = 1; tonePut(d, 1, GROUPS[3][1][4][0]); d[off('part', 1, 'Part Level (CC# 7)')] = 80; }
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
      const s = d[0] & 0xf0, control = (d[0] & 15) === mem.get(5);
      if (s === 0xb0) { if (control && d[1] === 0) bank = d[2]; return []; }
      if (s === 0xc0) { if (control && bank === 85 && d[1] < SETUPS) lie('setup', demo(d[1])); return []; }
      if (d[0] !== 0xf0) return null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x2c, 0x02, 0, 0, 0, 1, 0, 0, 0xf7]];
      if (!isOurs(d)) return null;
      const m = parseDt1(d, MODEL);
      if (m) { const a = addrToInt(m.addr); if (m.ok) m.data.forEach((v, i) => { if (mem.has(a + i)) mem.set(a + i, v); }); return []; }
      if (d[6] !== 0x11) return [];
      const a = addrToInt(Array.from(d.slice(7, 11))), size = addrToInt(Array.from(d.slice(11, 15)));
      return mem.has(a) && mem.has(a + size - 1) ? [dt1(MODEL, d[2], intToAddr(a), range(size, (i) => mem.get(a + i) ?? 0))] : [];
    },
  };
}

// ------------------------------------------------------------------ messages in words, files
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' '), isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b), WORDS = { setup: 'Setup that plays', system: 'System' };
function describe(raw) {
  const m = parseDt1(raw, MODEL);
  if (m) { const k = kindOf(addrToInt(m.addr)); return `${N} DT1 ${hex(m.addr)} (${m.data.length} bytes)${k ? `: ${WORDS[k]}` : ''}${m.ok ? '' : ' checksum error'}`; }
  return isOurs(raw) && raw[6] === 0x11 ? `${N} RQ1 ${hex(raw.slice(7, 11))} size ${addrToInt(Array.from(raw.slice(11, 15)))}` : null;
}
/** A SysEx file split into the objects it holds: a place that comes again starts the next setup. */
function libraryItems(msgs) {
  const items = [], has = new Map();
  for (const raw of msgs) {
    const m = parseDt1(raw, MODEL), a = m?.ok ? addrToInt(m.addr) : -1, kind = a < 0 ? null : kindOf(a), spot = `${a} ${m?.data.length}`;
    let it = items.findLast((x) => x.object === kind);
    if (it && kind === 'setup' && (has.get(it).has(spot) || (inMfx(raw) && !it.msgs.some(inMfx) && it.msgs.length >= expect('setup') - MFX.pieces.length))) it = null;
    if (!it) { const n = items.filter((x) => x.object === kind).length; it = { key: `${kind ?? 'other'}${n || ''}`, label: kind ? `${kind === 'setup' ? 'Setup' : 'System'}${n ? ` ${n + 1}` : ''}` : 'Other messages', object: kind, name: '', msgs: [] }; items.push(it); has.set(it, new Set()); }
    if (kind === 'setup' && a === TEMP && m.data.length > NAME_LEN) it.name = nameText(m.data.slice(0, NAME_LEN));
    has.get(it).add(spot); it.msgs.push(raw);
  }
  return items;
}

// ------------------------------------------------------------------ the definition
const TR = rdgxTranslator({
  family: 'roland-rd300gx', zones: 3, size: S.size, init: () => defaults('setup'), safe: (d) => safe('setup', d), nameOf: NAME.get, setName: NAME.set, TONE_AT, TONES, WHEELS: [], effects: FX_NAMES, toneGet: toneAt, tonePut: (d, _o, v, i) => tonePut(d, i, v),
  zone(_d, i) {
    const p = (s) => off('part', i, s), z = (s) => off('internal', i, s);
    return { on: z('Zone Switch'), low: z('Keyboard Range Lower'), high: z('Keyboard Range Upper'), transpose: z('keyboard Transpose'), tone: toneOffset(i), level: p('Part Level (CC# 7)'), chorus: p('Chorus Amount'), reverb: p('Reverb Amount'), coarse: p('Coarse Tune'), fine: p('Fine Tune'), mono: p('Mono/Poly'), bend: p('Pitch Bend Range'), porta: p('Portamento Switch'), time: p('Portamento Time') };
  },
  at: { mfx: off('part', 0, 'MFX1 Switch'), chorus: blockOf('chorus').offset, reverb: blockOf('reverb').offset },
  mfxType: (d) => (d[FLAG] ? 0 : fxTypeAt('mfx', d, MFX.offset)), setFx: (d, k, t) => { if (k === 'mfx') d[SOURCE] = 0; setFx(d, k, t); },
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
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x2c && raw[7] === 0x02,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isOwn: isOurs, isRequest: (raw) => isOurs(raw) && raw[6] === 0x11,
  fullDump: [
    { request: WORDS.setup, accept: isData, expect: enough('setup') }, { request: WORDS.system, accept: isData, expect: expect('system') },
    ...range(SETUPS, (i) => ({ label: `Setup ${num(i + 1, 2)}`, entry: 'Setups', group: 'Setups', bytes: (ctx) => [...recall(ctx, i), ...askAll('setup')(ctx)], accept: isData, expect: enough('setup'), seconds: 5 })),
  ],
  // reading the memory plays its sounds one after another: put back what played before
  afterFullDump: async ({ ctx, results, send }) => {
    if (!results.slice(2).some((r) => r?.messages?.length)) return;
    const d = fromSyx('setup')([results[0]?.messages ?? []].flat());
    if (d) for (const m of write('setup', d, ctx.deviceId)) await send(m);
  },
  requests: ['setup', 'system'].map((k) => ({ label: WORDS[k], bytes: askAll(k) })),
  unitSetup: [{ name: 'Rec Mode', value: 'OFF', where: '[EDIT], Utility', need: 'the MIDI zones for external instruments.' }],
  coverage: "Edits the setup that plays: three zones, 16 parts, piano designer, effects, rhythm and MIDI zones, and the system settings. Reads all 32 setups; the unit stores them itself. Built from the maker's documents alone: the operating system was not available. Not checked on hardware.",
  midiNotes: ['Bank select 85 / 0 and a program change 1-32 on the control channel select a setup.', 'The multi-effect block has no address in the MIDI document. The editor uses that of the RD-700GX.'],
  objects: [
    {
      key: 'setup', page: 'Setup', icon: '♫', label: 'Setup', autoLoad: true, ...object('setup'), name: NAME.get, category: (d) => categoryOf(toneAt(d, toneOffset(0))),
      nameField: { ...NAME, help: `Up to ${NAME_LEN} letters, digits and signs.`, send: (d, ctx) => [dt1(MODEL, ctx.deviceId, intToAddr(TEMP), Array.from(d.slice(0, NAME_LEN)))] }, setName: (d, s) => { NAME.set(d, s); },
      toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
      sections: [{ key: 'zones', label: 'Keyboard' }, ...parts, { key: 'fx', label: 'Effects' }, { key: 'play', label: 'Rhythm and arpeggio' }, { key: 'common', label: 'Buttons, pedals and voices' }, ...ZONES.map((s, i) => ({ key: `x${i}`, label: `MIDI ${s}` }))],
      layout: ['Channel and program', 'Tone', ...ZONES, 'Piano Designer', 'Part', 'Playing', 'Sound', 'Keyboard', 'Keys', 'Controllers', 'Key touch', 'Level and pan', 'Tuning', 'Portamento', 'Multi-effect', 'Effects', 'Chorus and delay', 'Reverb', 'Rhythm', 'Arpeggio', 'Pedals and buttons', 'Voice reserve', 'MIDI', 'Tone buttons upper', 'Tone buttons lower'].map((group) => ({ group })),
      groupInfo: {
        Sound: { envelope: false }, 'Voice reserve': { note: 'Voices kept free for a part.' }, Arpeggio: { note: NOT_IN_MANUAL }, 'Multi-effect': { note: BORROWED },
        'Upper 1': { note: 'Its tone is on the page Part 1. That is not proven for the RD-300GX.' }, 'Upper 2': { note: 'Its tone is on the page Part 2.' }, Lower: { note: 'Its tone is on the page Part 3.' },
      },
      sendAll: { label: `Send to the ${N}`, memory: false, build: (d, ctx) => write('setup', d, ctx.deviceId) },
      note: 'Edits the setup that plays. To store it, press [WRITE] on the unit.',
      generator: { exclude: [...ZONES, 'Keyboard', 'Key touch', 'Keys', 'Controllers', 'Voice reserve', 'Pedals and buttons', 'MIDI', 'Channel and program', 'Level and pan', 'Portamento', 'Tuning', 'Tone', 'Tone buttons upper', 'Tone buttons lower'], parts: [{ key: 'parts', label: 'Parts', sections: parts.map((p) => p.key) }, { key: 'fx', label: 'Effects', sections: ['fx'] }, { key: 'play', label: 'Rhythm and arpeggio', sections: ['play'] }] },
      multi: { page: 'MIDI channels', label: 'Parts', count: PARTS, section: (i) => `p${i}`, partLabel: (i) => PART_NAMES[i], columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Tone', params: ['Group', 'Tone'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }], note: "The owner's manual says that the channels of the parts are fixed. The MIDI document has a setting for them." },
      slots: {
        label: 'Setups', banks: [[0, 'Setups']], count: () => SETUPS, slotLabel: (_b, i) => num(i + 1, 2), name: NAME.get, recall: (_b, i, ctx) => recall(ctx, i),
        scannable: () => true, scanNote: () => 'Selects the 32 setups one after another, for about 30 seconds. The setup that plays comes back afterwards, with its edits.',
        fetch: async (api, _b, i) => { await select(api, i); return fetchBlocks(api, 'setup'); }, fetchName: nameOfSetup,
        scanBank: async (api, b, onName, stop) => { const before = await fetchBlocks(api, 'setup'); try { for (let i = 0; i < SETUPS && !stop?.(); i++) onName(i, await nameOfSetup(api, b, i)); } finally { for (const m of write('setup', before, api.ctx.deviceId)) await api.send(m); } },
        writable: () => false, note: () => 'Edit selects the setup on the unit. With its control channel off, the editor sets it to 16.',
      },
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...object('system'), sections: [{ key: 'system', label: 'System' }, { key: 'sound', label: 'Sound Control' }],
      layout: ['Tuning and level', 'MIDI', 'Pedals', 'V-LINK', 'Compressor', 'Compressor: low band', 'Compressor: mid band', 'Compressor: high band'].map((group) => ({ group })),
      sendAll: { label: `Send to the ${N}`, memory: false, build: (d, ctx) => write('system', d, ctx.deviceId) },
      note: 'To keep a system change after power off, press [EDIT], select System, then press [WRITE] on the unit.',
    },
  ],
  _test: { categoryOf, MODEL, BUILT, GROUPS, TONE_AT, tables, typesOf, SHOWN, FLAG, MFX, blockOf, nameIn, off, toneOffset, toneAt, safe, defaults, write, recall, fromSyx, setFx, demo, expect },
};
