// Korg KRONOS: the parameters of the programs (HD-1, EXi), the combination and the global settings, built from the tables of Korg's own MIDI
// implementation (korg-kronos-data.js). Numbers of more than one byte have the low byte first. docs/devices/korg-kronos.md.
import * as D from './korg-kronos-data.js';
import { shown, list, pad, noteName, text, putText, nameBox } from './korg-m50-params.js';
import { GE_NAMES, NOTE_MAPS, presetGeParams } from './korg-m3-ge.js';
import { PERFORMANCE } from './korg-m3-karma.js';

export { list, pad, noteName, text, putText, nameBox };
const T = { id: 'korg-kronos', TEXTS: D.TEXTS };
export const SIZE = { program: 3706, exi: 4960, combi: 7810, global: 24708 };
export const NAME = 24, TIMBRES = 16;
/** The banks: number in a sound, code in a message, bank select, name. */
const abc = [...'ABCDEFG'];
export const BANKS = {
  program: [
    ...abc.slice(0, 6).map((x, i) => ({ id: i, code: i, lsb: i, label: `I-${x}` })), { id: 6, code: 0x10, msb: 121, lsb: 0, label: 'GM', rom: true }, ...list(9, (i) => ({ id: 7 + i, code: 0x11 + i, msb: 121, lsb: 1 + i, label: `g(${i + 1})`, rom: true })), { id: 16, code: 0x1a, msb: 120, lsb: 0, label: 'g(d)', rom: true },
    ...abc.map((x, i) => ({ id: 17 + i, code: 0x40 + i, lsb: 8 + i, label: `U-${x}` })), ...abc.map((x, i) => ({ id: 24 + i, code: 0x47 + i, lsb: 15 + i, label: `U-${x}${x}` })),
  ],
  combi: [...abc.map((x, i) => ({ id: i, code: i, lsb: i, label: `I-${x}` })), ...abc.map((x, i) => ({ id: 7 + i, code: 0x40 + i, lsb: 8 + i, label: `U-${x}` }))],
};
export const bankOf = (kind, id) => BANKS[kind].find((b) => b.id === id) ?? null;
export const bankByCode = (kind, code) => BANKS[kind].find((b) => b.code === code) ?? null;
export const slotLabel = (kind, b, n) => { const x = bankOf(kind, b); return `${x?.label ?? `bank ${b} `}${pad(x?.rom ? n + 1 : n)}`; };

// ------------------------------------------------------------------ what the page learned from the unit
/** Bank types: a program bank's id -> 1 (EXi) or 0 (HD-1). samples: a bank's id (hex, mono form) -> { name, lists: { mono, stereo } }. ges: a GE's number -> { name, params }. */
export const learned = { types: new Map(), samples: new Map(), ges: new Map(), stamp: 0 };
export const isExi = (d) => d.length === SIZE.exi;

// ------------------------------------------------------------------ sample banks
const LEGACY = '4b4f524700000000000000004d5300';
/** A bank's id in the data; half: it starts in the middle of a byte (the PCM oscillators of the STR-1 and MOD-7). */
const hex = (d, at, half = false) => list(16, (i) => (half ? (d[at + i] >> 4) | ((d[at + i + 1] & 15) << 4) : d[at + i]).toString(16).padStart(2, '0')).join('');
const putHex = (d, at, half, b) => b.forEach((v, i) => { if (!half) d[at + i] = v; else { d[at + i] = (d[at + i] & 15) | ((v & 15) << 4); d[at + i + 1] = (d[at + i + 1] & 0xf0) | (v >> 4); } });
const uuids = []; const byUuid = new Map();
/** A bank's id as a number for the list. */
export function uuidIndex(s) { if (!byUuid.has(s)) { byUuid.set(s, uuids.length); uuids.push(s); } return byUuid.get(s); }
['00', '01'].forEach((n) => uuidIndex(LEGACY + n));
export const uuidBytes = (i) => uuids[i].match(/../g).map((x) => parseInt(x, 16));
const monoOf = (s) => s.slice(0, 31) + '0123456789abcdef'[parseInt(s[31], 16) & 14];
export function bankName(s) {
  const own = learned.samples.get(monoOf(s))?.name, stereo = parseInt(s[31], 16) & 1 ? 'stereo' : 'mono';
  if (own) return `${own} ${stereo}`;
  if (/^0{31}[01]$/.test(s)) return 'None';
  if (s.startsWith(LEGACY)) { const n = parseInt(s.slice(30), 16) >> 1; return `${n === 0 ? 'ROM' : n === 1 ? 'Old RAM' : `EXs${n - 1}`} ${stereo}`; }
  return `Bank ${s.slice(0, 8)} ${stereo}`;
}
const uuidOptions = () => uuids.map((s, i) => [i, bankName(s)]);
/** The names of a bank's multisamples, once read: number -> name. */
export const sampleNames = (s) => learned.samples.get(monoOf(s))?.lists?.[parseInt(s[31], 16) & 1 ? 'stereo' : 'mono'] ?? null;
/** The banks that a program plays from (mono form). */
export function usedSampleBanks(d, params) { return [...new Set(params.filter((p) => p.uuid && !p.dynamic?.(d, {})?.hidden).map((p) => monoOf(hex(d, p.offset, p.half))))].filter((s) => !/^0+$/.test(s)); }
const field = (at, sw) => { const shift = sw & 7, bits = sw >> 3, size = Math.ceil((shift + bits) / 8); return { offset: at, ...(size > 1 ? { size, littleEndian: true } : {}), ...(shift || bits !== 8 * size ? { shift, bits } : {}) }; };
const s16 = (d, at) => ((d[at] | (d[at + 1] << 8)) << 16) >> 16;
export const u16 = (d, at) => d[at] | (d[at + 1] << 8);

// ------------------------------------------------------------------ rows -> parameters
/** All rows of an object: [{ card, label, at, sw, text, ids, range, nums }]. */
export function expand(lines) {
  const out = [];
  for (const [card, name, at, sw, t, id, range, dims = []] of lines) {
    const base = id ? id.split('.').map(Number) : null, note = name[0] === '#', mod = name[0] === '@', word = note || mod ? name.slice(1) : name;
    const go = (d, nums, off) => {
      if (d < dims.length) { const [first, count, ...s] = dims[d]; for (let i = 0; i < count; i++) go(d + 1, [...nums, first + i], off.map((v, j) => v + (s[j] ?? 0) * i)); return; }
      const put = (s) => s.replace(/\{(\d)\}/g, (_m, i) => (note && i === '0' ? noteName(nums[0]) : mod && i === '0' ? 'ABCD'[nums[0]] : String(nums[i])));
      out.push({ card: put(card), label: put(word), at: at + off[0], sw, text: t, ids: base ? base.map((v, j) => v + off[j + 1]) : null, range, nums });
    };
    go(0, [], [0, 0, 0, 0, 0, 0]);
  }
  return out;
}
const YES = (t) => Array.isArray(D.TEXTS[t]) && D.TEXTS[t].join() === 'Off,On';
const HELD_NUMBER = /Program Change$|MIDI Channel$/;
/** One row -> a parameter. message: 43 (6D for KARMA, 6E for the drum track's triggers). */
function paramOf(r, key, section, group = r.card, label = r.label) {
  const [min, max] = r.range, p = { key, label, section, group, ...(r.ids ? { ids: r.ids } : {}) };
  if (/^KARMA/.test(r.card)) p.fn = 0x6d; else if (r.card === 'Drum Track Common') p.fn = 0x6e;
  if (r.text === 'u') return { ...p, offset: r.at, size: r.half ? 17 : 16, uuid: true, half: !!r.half, min: 0, max: 100000, relayout: true, options: uuidOptions(), get: (d) => uuidIndex(hex(d, r.at, r.half)), set: (d, v) => putHex(d, r.at, r.half, uuidBytes(v)), dynamic: (d) => { uuidIndex(hex(d, r.at, r.half)); return { options: uuidOptions() }; }, generator: false };
  Object.assign(p, field(r.at, r.sw), { min, max }, min < 0 ? { signed: true } : {}, r.text >= 0 ? shown(T, r.text, min, max) : {});
  if (/^Chain (Switch|Level)$/.test(r.label) && r.ids?.[1] === 12) p.whole = true; // the document has one number for both
  if (/^Start Seed$/.test(r.label)) { p.littleEndian = false; Object.assign(p, { input: 'number', control: 'number', generator: false, format: (v) => (v ? String(v) : 'Random'), whole: true, help: '0: a different phrase each time. Any other number gives the same phrase each time.' }); }
  if (HELD_NUMBER.test(r.label)) p.generator = false;
  return p;
}

// ------------------------------------------------------------------ lists of the model
export const EFFECT_LIST = D.EFFECTS.map((e, i) => [i, `${pad(i)} ${e[0]}`]);
/** Category names: 18 of the programs, combinations or GEs, 8 sub-categories each, from the global settings. */
const CATEGORY_AT = { program: 12912, combi: 16800, ge: 20688 };
export function categories(ctx, kind, cat = null) {
  const g = ctx?.data?.global, at = CATEGORY_AT[kind], own = (a, n) => (g?.length === SIZE.global ? text(g, a) : '') || n;
  return cat === null ? list(18, (i) => own(at + 24 * i, `Category ${pad(i, 2)}`)) : list(8, (i) => own(at + 432 + 24 * (8 * Math.min(17, cat) + i), `Sub-category ${i}`));
}
const numbered = (names) => names.map((n, i) => [i, `${pad(i, 2)} ${n}`]);
const nameOf = (ctx, kind, b, n) => String(ctx?.names?.[kind]?.get?.(`${b}:${n}`) ?? '').trim();
/** A program as the parts have it: bank * 128 + number. */
export const programLabel = (v) => slotLabel('program', v >> 7, v & 127);
const cache = { sig: null, options: null };
export function programOptions(ctx) {
  const a = ctx?.names?.program, sig = `${a?.size ?? 0}:${learned.stamp}`;
  if (cache.sig === sig && cache.of === a) return cache.options;
  const options = BANKS.program.flatMap((b) => list(128, (n) => [b.id * 128 + n, `${slotLabel('program', b.id, n)} ${nameOf(ctx, 'program', b.id, n)}`.trim()]));
  Object.assign(cache, { sig, of: a, options });
  return options;
}
const programChoice = (number, bank) => ({
  key: number.key, label: 'Program', section: number.section, group: number.group, offset: number.offset, size: 1, min: 0, max: 31 * 128 - 1, options: programOptions(null), generator: false, two: [bank.ids, number.ids],
  get: (d) => ((bank.get ? bank.get(d) : (d[bank.offset] >> (bank.shift ?? 0)) & (2 ** (bank.bits ?? 8) - 1)) << 7) | (d[number.offset] & 127),
  set: (d, v) => { const m = (2 ** (bank.bits ?? 8) - 1) << (bank.shift ?? 0); d[bank.offset] = (d[bank.offset] & ~m) | (((v >> 7) << (bank.shift ?? 0)) & m); d[number.offset] = (d[number.offset] & 128) | (v & 127); },
  dynamic: (_d, ctx) => ({ options: programOptions(ctx) }), split: (v) => [v >> 7, v & 127],
});
// generated effects: presets 0-2047 as in the M3 (Korg's Parameter Guide names the first and the last one), then the banks U-A to U-L
export const PRESET_GES = 2048;
export const geLabel = (n) => `${n < PRESET_GES ? pad(n, 4) : `U-${'ABCDEFGHIJKL'[(n - PRESET_GES) >> 7]}${pad((n - PRESET_GES) & 127)}`} ${learned.ges.get(n)?.name ?? (n < PRESET_GES ? GE_NAMES[n] : '')}`.trimEnd();
let geCache = null;
const geOptions = () => { if (geCache?.n !== learned.ges.size) geCache = { n: learned.ges.size, options: list(3584, (n) => [n, geLabel(n)]) }; return geCache.options; };
export const geParams = (n) => learned.ges.get(n)?.params ?? (n < PRESET_GES ? presetGeParams(n) : null);
export const GE_INFO = 1952;
/** The unit's answer to a request of object 0C. */
export function readGeInfo(b) {
  const at = (i) => 32 + 60 * i, le = list(32, (i) => [s16(b, at(i) + 48), s16(b, at(i) + 50)]), bad = le.some(([a, z]) => Math.abs(a) > 8192 || Math.abs(z) > 8192), v = (o) => (bad ? ((b[o] << 24) >> 16) | b[o + 1] : s16(b, o));
  return { name: text(b, 0, 32), params: list(32, (i) => ({ name: text(b, at(i), 48).split('\0')[0].trim(), min: v(at(i) + 48), max: v(at(i) + 50) })) };
}

// ------------------------------------------------------------------ effects
/** The effect blocks: the byte of the type; 64 bytes of settings before it; the slot in the change messages. */
export const BLOCKS = [...list(12, (n) => ({ key: `IFX${n + 1}`, type: 88 + 74 * n, slot: n, chain: true })), { key: 'MFX1', type: 976, slot: 12 }, { key: 'MFX2', type: 1044, slot: 13 }, { key: 'TFX1', type: 1116, slot: 14 }, { key: 'TFX2', type: 1184, slot: 15 }];
export const FX_DATA = 64;
const CARD_FX = (c) => { const m = /^(Insert|Master|Total) Effect ?(\d+)$/.exec(c); return m ? `${m[1][0]}FX${m[2]}` : null; };
export const fxRows = (type) => D.EFFECTS[type]?.[1] ?? [];
const rowField = (r, base) => ({ ...field(base + r[1], r[2]), signed: r[4] < 0 });
export function readField(d, f) { let v = 0; const n = f.size ?? 1; for (let i = n - 1; i >= 0; i--) v = v * 256 + d[f.offset + i]; const bits = f.bits ?? 8 * n; v = Math.floor(v / 2 ** (f.shift ?? 0)) % 2 ** bits; return f.signed && v >= 2 ** (bits - 1) ? v - 2 ** bits : v; }
export function writeField(d, f, v) { const bits = f.bits ?? 8 * (f.size ?? 1), shift = f.shift ?? 0; for (let k = 0; k < bits; k++) { const b = shift + k, at = f.offset + (b >> 3), m = 1 << (b & 7); if (Math.floor(v / 2 ** k) & 1) d[at] |= m; else d[at] &= ~m; } }
/** The value a setting starts with: Korg's documents do not have the units' own; the nearest to 0 that is allowed. */
const plain = (lo, hi) => Math.max(lo, Math.min(hi, 0));
export function loadEffect(d, b, type) { d[b.type] = type; d.fill(0, b.type - FX_DATA, b.type); for (const r of fxRows(type)) writeField(d, rowField(r, b.type - FX_DATA), /^Wet\/Dry$/.test(D.NAMES[r[0]]) ? Math.round((r[4] + r[5]) / 2) : plain(r[4], r[5])); }
const LABEL_NEW = (label) => label;
function effectSettings(prefix, b, typ, section) {
  const base = b.type - FX_DATA, most = Math.max(...D.EFFECTS.map((e) => e[1].length)), row = (d, k) => fxRows(d[b.type])[k];
  return list(most, (k) => ({
    key: `${prefix}${b.key}_${k}`, label: `Setting ${k + 1}`, group: b.key, section, offset: base, size: 1, min: -32768, max: 32767, fx: b.key, idsOf: (d) => { const r = row(d, k); return r ? [typ, b.slot, 0, r[6], 0] : null; },
    get: (d) => { const r = row(d, k); return r ? readField(d, rowField(r, base)) : 0; }, set: (d, v) => { const r = row(d, k); if (r) writeField(d, rowField(r, base), Math.max(r[4], Math.min(r[5], v))); },
    dynamic: (d) => { const r = row(d, k); return r ? { label: LABEL_NEW(D.NAMES[r[0]]), min: r[4], max: r[5], options: null, format: null, ...(r[3] >= 0 ? shown(T, r[3], r[4], r[5]) : {}) } : { hidden: true }; },
  }));
}
const DMOD = (() => { for (const [, rows] of D.EFFECTS) for (const r of rows) if (r[4] === 0 && r[5] === 37 && r[3] >= 0 && /Mod\.Source$/.test(D.NAMES[r[0]])) return r[3]; return -1; })();

// ------------------------------------------------------------------ KARMA
const NAMED = (names, from = 0) => names.map((n, i) => [from + i, n]);
const MODULE_AT = 1814, MODULE = 740 / 1; // the first module; in a combination four of them, MODULE_STEP apart
const MODULE_STEP = (() => { const r = D.COMBI.find((x) => x[1] === '@GE Number'); return r?.[7]?.[0]?.[2] ?? MODULE; })();
export const geAt = (m) => MODULE_AT + MODULE_STEP * m;
export const usedGes = (kind, d) => [...new Set(list(kind === 'combi' ? 4 : 1, (m) => u16(d, geAt(m))))];
/** Names and ranges of a GE's own parameters, and of the performance parameters. */
function karmaShown(p, r) {
  const ge = /^\(GE Param (\d+)(, module)?\) (.*)$/.exec(r.label), m = Math.max(0, 'ABCD'.indexOf(r.card.at(-1)));
  if (ge) {
    const i = Number(ge[1]) - 1, what = ge[3], own = ge[2] ? 'Module' : 'Master';
    const info = (d) => geParams(u16(d, geAt(/^KARMA Module [A-D]$/.test(r.card) ? m : 0)))?.[i];
    Object.assign(p, { label: what.replace('Fader/Switch Number', 'Assign').replace(' Value', ''), group: `${i + 1}`, dynamic: (d) => { const x = info(d), v = readField(d, p); return { group: `${i + 1} ${x?.name || 'GE Parameter'}`, ...(x && /Value$/.test(what) ? { min: Math.min(x.min, x.max, v), max: Math.max(x.min, x.max, v) } : {}) }; } });
    if (/Min Value|Max Value|^Value$/.test(what)) p.format = (v) => `${v < 0 ? '-' : '+'}${pad(Math.abs(v), 4)}`;
    return own;
  }
  const rt = /^\(RT Param\.(\d)\) (.*)$/.exec(r.label);
  if (rt && rt[2] === 'Param.Assign') {
    const g = p.offset - 1;
    Object.assign(p, { label: 'Parameter', dynamic: (d) => { const rows = PERFORMANCE[d[g]] ?? []; return rows.length ? { max: Math.max(rows.length - 1, d[p.offset]), options: [...rows.map((x, i) => [i, x[0]]), ...(d[p.offset] >= rows.length ? [[d[p.offset], `Parameter ${d[p.offset]}`]] : [])] } : { hidden: true }; } });
  } else if (rt && rt[2] === 'Param.Group') p.relayout = true;
  return null;
}

// ------------------------------------------------------------------ Tone Adjust
const toneList = (engine) => D.TONE[engine] ?? [];
/** What a Tone Adjust control moves: bit 7 chooses oscillator 2 (EXi: the second instrument). */
const toneOptions = (engines, words) => engines.flatMap((e, k) => (k && !toneList(e).length ? [] : toneList(e).filter((x) => !k || x[0]).map((x) => [x[0] + 128 * k, x[0] ? `${words[k]}${x[1]}` : 'Off'])));
function toneShown(p, r, engines, words) {
  const assign = / Assign$/.test(r.label);
  if (!assign) { p.dynamic = (d, ctx) => { const a = d[toneAt(r)], x = toneList(engines(d, ctx)[a >> 7]).find((y) => y[0] === (a & 127)); return x?.length > 2 ? { min: x[2], max: x[3] } : (a & 127) ? {} : { hidden: true }; }; return; }
  Object.assign(p, { label: r.label.replace(/ Assign$/, ''), relayout: true, tone: true, options: [[0, 'Off'], ...list(255, (n) => [n + 1, `Setting ${n + 1}`])], dynamic: (d, ctx) => { const o = toneOptions(engines(d, ctx), words), v = d[p.offset]; return { options: o.length < 2 ? undefined : o.some(([x]) => x === v) ? o : [...o, [v, `Setting ${v}`]], ...(o.length < 2 || !o.some(([x]) => x === v) ? { help: NUMBER_ONLY } : {}) }; } });
}
const toneAt = (r) => r.toneAt;

// ------------------------------------------------------------------ pages
const sub = (label, rules, other) => rules.find(([re]) => re.test(label))?.[1] ?? other;
const COMMON_CARDS = [[/^Unison|^Stereo Spread/, 'Unison'], [/^Chord|^Hold/, 'Chord and hold'], [/^Scale/, 'Scale'], [/Category|Favorite/, 'Category'], [/Bus/, 'Bus'], [/^Swing|Quantize|^Key Sync/, 'Quantize']];
const OSC_PAGE = [[/Trigger/, 'OSC'], [/^OSC\d Pitch/, 'OSC'], [/Filter/, 'Filter'], [/Drive|Amplifier|Output/, 'Amp'], [/LFO/, 'LFO'], [/Mod\.Mixer/, 'LFO']];
const KARMA_LABEL = (l) => { const m = /^\((.*?)\) (.*)$/.exec(l); return m ? [m[1], m[2]] : [null, l]; };
/** Where a row stands: [section, card, label]. */
function placeOf(r, kind) {
  const c = r.card, l = r.label;
  const fx = CARD_FX(c);
  if (fx) return [/^I/.test(fx) ? 'Insert FX' : 'Master FX', fx, l];
  if (/^(Master|Total) Effect$|^Effect LFO/.test(c)) return ['Master FX', c.replace('Effect LFO', 'Effect LFO ').replace(/^(Master|Total) Effect$/, '$1 effects'), l];
  if (c === 'Common') return kind === 'combi' ? ['Basic', sub(l, COMMON_CARDS, 'Combination'), l] : ['Basic', sub(l, COMMON_CARDS, 'Voice'), l];
  if (c === 'Track EQ') return ['Basic', 'EQ', l];
  if (/^Vector|^Controller$|^Assignable/.test(c)) return ['Controls', c === 'Vector Control' ? (/^Point|^Loop|Tempo Based|Key Sync|Enable Vector$|Position/.test(l) ? 'Vector EG' : 'Vector joystick') : c === 'Controller' ? 'Control surface' : 'Switches and knobs', l];
  if (/^Audio Input|^S\/PDIF|^USB/.test(c)) return ['Inputs', c, l];
  if (c === 'Drum Track Common') return ['Drum Track', 'Pattern and trigger', l];
  if (c === 'Drum Track') { const m = /^\(Track EQ\) (.*)$/.exec(l); return ['Drum Track', m ? 'Drum Track EQ' : 'Drum Track', m ? m[1] : l]; }
  if (c === 'Tone Adjust') return ['Tone Adjust', /^Switch/.test(l) ? 'Switches' : 'Faders and knobs', l];
  const o = /^OSC(\d) (.*)$/.exec(c);
  if (o) return [`${sub(c, OSC_PAGE, 'OSC')}${o[1]}`, /Trigger/.test(c) ? (/^Zone(\d) MS/.test(l) ? `OSC${o[1]} zone ${l[4]}` : /^Zone\d - \d/.test(l) ? `OSC${o[1]} velocity splits` : `OSC${o[1]}`) : c, l.replace(/^Zone\d (MS )/, '$1').replace(/^MS (Bank) UUID/, 'Bank').replace(/^MS (Level|Start Offset|Reverse|Type)/, '$1').replace(/^MS Number/, 'Multisample')];
  if (/^Pitch EG$|^Common/.test(c)) return [c === 'Common Step Sequence' ? 'Step Seq' : 'Common', c.replace('Keyboard Track', 'Keyboard Track '), l];
  const x = /^EXi(\d) (.*)$/.exec(c);
  if (x) return [`EXi${x[1]}`, x[2] === 'Common' ? `EXi${x[1]}` : c, l];
  if (c === 'KARMA Common') {
    const [a, b] = KARMA_LABEL(l);
    if (/^RT Param|^Dynamic/.test(a ?? '')) return ['KARMA RTC', a.replace('RT Param.', 'Perf RTP '), b];
    if (/^Chord Pad/.test(a ?? '')) return ['Pads', a, b];
    if (a === 'Note Map') return ['Note Map', 'Custom Note Map', b];
    if (a) return ['KARMA', a.replace('Scene', 'Scene '), b.replace('Switch', 'SW').replace('Fader', 'SL')];
    return ['KARMA', /Name ID$/.test(l) ? 'Names' : /Run DT$/.test(l) ? 'Drum Track Run' : 'KARMA', l.replace(' Run DT', '').replace(' Name ID', '')];
  }
  const m = /^KARMA Module ?([A-D]?)$/.exec(c);
  if (m) {
    const [a, b] = KARMA_LABEL(l), L = m[1], tab = L ? `Module ${L}` : 'KARMA Module', rtp = L ? `GE RTP ${L}` : 'GE RTP';
    if (/^GE Param/.test(a ?? '')) return [/module/.test(a) ? `Own RTP ${L}` : rtp, a, b];
    if (/^Scene/.test(a ?? '')) return [`Own RTP ${L}`, `${L} ${a.replace('Scene', 'Scene ')}`, b.replace('Switch', 'SW').replace('Fader', 'SL')];
    if (a) return [tab, a, b];
    if (/Name ID$/.test(l)) return [`Own RTP ${L}`, `${L} Names`, l.replace(' Name ID', '')];
    return [tab, sub(l, [[/Scene/, 'Scene of the module'], [/^Envelope/, 'Envelopes'], [/^CC Control/, 'CC control'], [/^Note Map|^Chord Track|^Keyboard Track/, 'Note Map'], [/Cutoff$|^Triggered|^Module %/, 'Trigger by module'], [/Zone|Thru/, 'Zones and thru'], [/Seed|Freeze/, 'Random Seeds'], [/Trigger|Latch|Quantize|Delay Start|Update/, 'Trigger'], [/Clock Advance|Force Range|Root Position|^Transpose/, 'Control']], 'Module'), l];
  }
  const t = /^Timbre(\d+)$/.exec(c);
  if (t) {
    const s = `t${t[1] - 1}`, f = /^\((.*?)\) (.*)$/.exec(l);
    if (f) return [s, f[1] === 'Track EQ' ? 'EQ' : 'MIDI Filter', f[2]];
    if (/^(Knob|Switch|Fader|Master Fader)\d* (Assign|Value|On Value)$/.test(l)) return [s, `Tone Adjust ${/^Switch/.test(l) ? 'switches' : 'faders and knobs'}`, l];
    return [s, sub(l, [[/^Drum Kit Patch/, 'Drum kit buses'], [/Window|Slope/, 'Zones'], [/Bus|^Send/, 'Bus and sends'], [/Vector|^VJS|Volume Center/, 'Vector'], [/^Osc|Portamento|Priority|Scale|Chord|Notes|Swing|Quantize|Key Sync|EXi/, 'Voice'], [/^Bend|^Transpose|^Detune|^Delay/, 'Pitch and delay']], 'Timbre'), l];
  }
  return ['Basic', c || 'Special functions', l];
}

// ------------------------------------------------------------------ lists that the MIDI tables give by their first and last word only
// The words between them are those of Korg's Parameter Guide, in its order; where the guide does not settle a place, its number stands there.
const ends = (n, first, last, word) => list(n, (i) => [i, i === 0 ? first : i === n - 1 ? last : `${word} ${i}`]);
const FILTER_MODES = NAMED(['Low Pass', 'High Pass', 'Band Pass', 'Band Reject', 'LP + BP', 'LP - BP', 'LP - HP', 'BP + HP', 'BP - HP', 'Dry + LP', 'Dry - LP', 'Dry + BP', 'Dry - BP', 'Dry + LP - HP', 'Dry + LP - BP', 'Dry + BP - LP', 'Dry + BP - HP', 'Dry + HP - LP', 'Dry + HP - BP', 'LP + HP + BP', 'All On', 'Manual']);
const PLUCKS = NAMED(['Ac Guitar 1', 'Ac Guitar 2', 'Dark E. Guitar', 'Bright E. Guitar', 'Resonant E. Guitar', 'Dark Jazz Guitar', 'Bright Jazz Guitar', 'Brighter Jazz Guitar', 'Square Pluck', 'Midrange Pluck', 'Smooth Pulse', 'Resonant Pulse', 'Dark Clav', 'Midrange Clav', 'Bright Clav', 'Harpsichord']);
const MOD7 = (() => {
  const four = ['4+2', '3+3', '2+2+2', '2+2+1+1'], both = ['4+2 I', '4+2 II', '3+3 I', '3+3 II', '2+2+2 I', '2+2+2 II', '2+2+1+1 I', '2+2+1+1 II', '3+1+1+1', 'All carriers'];
  const a = (pre, l, to) => l.map((x) => `${pre}${x} -> ${to}`), P4 = '4-pole', PAR = 'parallel filters';
  return NAMED(['Blank Patch', ...a('', [...four, 'All carriers'], P4), ...a('', [...four, 'All carriers'], PAR), ...a('PCM + ', [...four, '2+1+1+1+1'], P4), ...a('PCM + ', [...four, 'all carriers'], PAR),
    ...a('PCM -> ', both, '2-pole'), ...a('PCM -> ', both, P4), ...a('Noise -> ', both, P4), ...a('', ['PCM -> 1', 'PCM -> 1+1+1', 'Audio -> 1', 'Audio -> 1+1+1'], P4),
    ...['1 & 2', '3', '4', '5', '6', '7-9', '10 & 11', '12 & 13', '14 & 15', '16 & 17', ...list(8, (i) => String(18 + i)), '26 & 27', ...list(5, (i) => String(28 + i))].map((x) => `DX #${x}`)]);
})();
const MOD7_JACKS = NAMED(['No Connect', 'PCM Osc', 'Noise', 'Audio In', ...list(6, (i) => `Osc ${i + 1}`), ...list(3, (i) => `Mixer ${i + 1}`), 'Filter A', 'Filter B']);
const EGS = list(9, (i) => `EG${i + 1}`), VOLUME_EGS = NAMED(['None', ...EGS, 'Amp EG']), FILTER_EGS = NAMED([...EGS, 'Amp EG']);
const EP_MODELS = NAMED(['Tine EP I Late', 'Tine EP II', 'Tine EP V', 'Tine EP DMP', 'Reed EP 200', 'Reed EP 200A', 'Tine EP I Early']);
const JOYSTICK = [[0, 'Off'], ...list(42, (i) => [i + 1, `Assignment ${i + 1}`]), ...list(120, (i) => [i + 43, `MIDI CC#${pad(i, 2)}`])];
/** [engine or null, card, label, options] */
const WORDS = [
  [null, /^Vector joystick$/, /^JS [+-][XY] Assign$/, JOYSTICK], [null, /^Control surface$/, /^Control Assign$/, NAMED(['Timbres 1-8', 'Timbres 9-16', 'Audio Inputs', 'External', 'R.Time Knobs/KARMA', 'Tone Adjust/EQ', 'Custom'])],
  [null, /./, /Input Source Bus$/, (p) => [...(p.min < 0 ? [[-1, 'Program']] : []), ...ends(29, 'Off', 'TFX2', 'Bus')]], [null, /^Voice$/, /^Osc On\/Off By KARMA$/, NAMED(['Normal', 'Off by KARMA off', 'Off by KARMA on'])],
  [null, /^Basic$/, /^System Clock$/, ends(3, 'Internal', 'S/P DIF', 'Clock')], [null, /^Basic$/, /^SPDIF SampleRate$/, ends(3, '48 kHz', '96 kHz Hi', 'Rate')], [null, /^MIDI$/, /^Midi Clock$/, ends(3, 'Internal', 'Auto', 'External')],
  [null, /./, /^Mode[12]$/, FILTER_MODES, 21], ['STR-1', /./, /^Pluck Table Select$/, PLUCKS], ['MOD-7', /./, /^Algorithm$/, MOD7], ['MOD-7', /./, /^Volume EG Select$/, VOLUME_EGS], ['MOD-7', /./, /^EG Select$/, FILTER_EGS],
  ['MOD-7', /Input Jack$/, /./, MOD7_JACKS, 14], ['MOD-7', /./, /^Waveshaper Table Select$/, ends(101, 'Linear', 'Wurly', 'Table')], ['MS-20EX', /Input Jack$/, /./, ends(28, 'No Connect', 'Audio In', 'Output'), 27], ['MS-20EX', /^MS-20EX: External Modulation/, /^Source$/, ends(57, 'Off', 'Tempo', 'Source')],
  ['EP-1', /./, /^Model Type$/, EP_MODELS], ['SGX-2', /./, /^String Resonance Mode$/, ends(2, 'Main oscillator only', 'Both', '')], ['EP-1', /IFX /, /Source$/, 'DMOD', 37],
];
/** The value of a step: a level, or one of three ways to get it when the step starts. */
export const STEP_WAYS = { 101: 'Random', 102: 'AMS Input', 103: 'AMS Input S/H' };
const STEP_VALUES = list(204, (i) => [i - 100, STEP_WAYS[i - 100] ?? (i > 100 ? `+${i - 100}` : String(i - 100))]);
export const STEP_NOTE = 'Value: a level, or Random (new each time), AMS Input (follows the source), AMS Input S/H (takes it at the start of the step). The note times Times is the length of the step.';
function words(p, engine = null) {
  const point = /^\((\d)\) Position ([XY])$/.exec(p.label); if (point) p.label = `Point ${point[1]} ${point[2]}`;
  if (p.label === 'Chain To') p.options = list(p.max - p.min + 1, (i) => [p.min + i, `IFX${p.min + i}`]);
  if (/^Osc\/Timbre\/Track Transpose/.test(p.label)) Object.assign(p, { label: 'Osc/Timbre/Track Transpose', max: 1, options: [[0, 'Works Within Scale'], [1, 'Transposes Scale']] });
  if (p.options || p.format) return p;
  if (/^Delay (Start|Time)$/.test(p.label) && (p.max === 97 || p.max === 6001)) p.format = (v) => (v === p.max ? 'Key Off' : p.max === 97 ? String(v) : `${v} ms`);
  if (/^Step Value\d+$/.test(p.label)) p.options = STEP_VALUES;
  if (/^Hold Time$/.test(p.label) && p.max === 22) p.help = 'A step of the unit\'s own table: 0 is 0 seconds, 22 is 60 seconds.';
  const w = WORDS.find(([e, card, label, , max]) => (e === null || e === engine) && card.test(p.group) && label.test(p.label) && (max === undefined || p.max === max));
  if (w) { if (w[3] === 'DMOD') Object.assign(p, shown(T, DMOD, 0, 37)); else p.options = typeof w[3] === 'function' ? w[3](p) : w[3]; }
  return p;
}
// EP-1: the effect in front of the amplifier. Each kind has its bytes, all share the message numbers: only the chosen one shows.
const EP_IFX = [['Small Phaser', 1, 1], ['Orange Black Phaser', 2, 3], ['Vintage Chorus', 4, 4], ['Black Chorus', 5, 5], ['EP Chorus', 6, 6], ['Vintage Flanger', 7, 7], ['Red Comp', 8, 8], ['Vox Wah', 9, 9]];

// --- the engines of an EXi program
export const ENGINES = D.ENGINES.map((e) => e[0]);
const EXI_AT = [2908, 3960], ALGORITHM = [2857, 3909];
export const engineOf = (d, k) => d[ALGORITHM[k]];
const EXI_PAGE = [[/^LFO|^Step|^MG$|Mod\.Mixer|Modulation|String Track|Keyboard Track/, 'LFO'], [/EG\d?|^Hold/, 'EG'], [/Filter|VCF|HPF|LPF/, 'Filter'], [/Amp|VCA|Output Mixer|Drive|Mixer|IFX|Speaker/, 'Amp']];
function engineParams(prefix) {
  return [0, 1].flatMap((k) => D.ENGINES.flatMap(([name, rows], e) => rows.map((r, i) => {
    const [, card, label] = /^\[(.*?)\] (.*)$/.exec(D.NAMES[r[0]]) ?? [null, name, D.NAMES[r[0]]], [soc, sb, pid, idx] = r[6].split('.').map(Number);
    const uuid = /UUID$/.test(label);
    const p = paramOf({ card: '', label, at: EXI_AT[k] + r[1], sw: r[2], text: uuid ? 'u' : r[3], half: uuid, ids: [11 + k, soc, sb, pid, idx], range: [r[4], r[5]] }, `${prefix}${k}_${e}_${i}`, `EXi${k + 1} ${sub(card, EXI_PAGE, 'OSC')}`, `${name}: ${card === 'Self' ? 'Basic' : card === 'User Param' ? 'Piano' : card}`);
    const own = p.dynamic, on = ALGORITHM[k];
    if (uuid) p.label = label.replace(' UUID', '');
    words(p, name);
    if (label === 'IFX Type') p.relayout = true;
    if (soc === 3 && !sb && (pid === 3 || pid === 6)) p.whole = true; // SGX-2: the document gives these two the numbers of the output's pan and level
    const bank = / MS Number$/.test(label) ? rows.find((x) => D.NAMES[x[0]] === D.NAMES[r[0]].replace('Number', 'Bank UUID')) : null;
    if (bank) p.generator = false;
    const ep = EP_IFX.find(([w]) => card === `IFX ${w}`), type = ep && rowField(rows.find((x) => D.NAMES[x[0]] === '[Self] IFX Type'), EXI_AT[k]);
    p.dynamic = (d, ctx) => (d[on] !== e || (ep && (readField(d, type) < ep[1] || readField(d, type) > ep[2])) ? { hidden: true } : bank ? sampleChoice(hex(d, EXI_AT[k] + bank[1], true), readField(d, p)) : own?.(d, ctx) ?? {});
    return p;
  })));
}
/** The other instrument starts plain. */
export function loadEngine(d, k, e) { d[ALGORITHM[k]] = e; d.fill(0, EXI_AT[k], EXI_AT[k] + 1000); for (const r of D.ENGINES[e][1]) if (!/UUID$/.test(D.NAMES[r[0]])) writeField(d, rowField(r, EXI_AT[k]), plain(r[4], r[5])); else putHex(d, EXI_AT[k] + r[1], true, uuidBytes(0)); }

// ------------------------------------------------------------------ the objects
const doubleOf = (mode) => mode === 1 || mode === 5, drumsOf = (mode) => mode === 2 || mode === 5;
export const modeOf = (d) => d[2558] & 7;
/** Sources that all EXi share: 41 of them; the first two are not told in the documents. */
const EXI_COMMON_AMS = (() => { const h = D.AMS['HD-1'], at = h.indexOf('Note Number'); return ['Off', 'Common source 1', 'Common source 2', ...h.slice(at)]; })();
function finish(p, r, kind) {
  const l = r.label, prefix = p.key;
  if (l === 'Effect Type') { const b = BLOCKS.find((x) => x.key === p.group); return { ...p, label: 'Type', max: 185, options: EFFECT_LIST, relayout: true, whole: true, get: (d) => d[b.type], set: (d, v) => { if (v !== d[b.type]) loadEffect(d, b, v); }, help: 'A new type starts with plain settings from here: the document does not have Korg\'s own.' }; }
  if (l === 'Switch' && CARD_FX(r.card)) { p.label = 'On'; p.invert = true; } // the message has it as Bypass
  if (/^Effect LFO/.test(r.card) && l === 'Source' && r.text < 0) Object.assign(p, shown(T, DMOD, 0, 37));
  if (l === 'Category' && r.card === 'Common') { const k = kind === 'combi' ? 'combi' : 'program'; Object.assign(p, { relayout: true, options: numbered(categories(null, k)), dynamic: (_d, ctx) => ({ options: numbered(categories(ctx, k)) }) }); p.max = 17; }
  if (l === 'Sub Category' && r.card === 'Common') { const k = kind === 'combi' ? 'combi' : 'program', cat = kind === 'combi' ? 4790 : 2568; Object.assign(p, { max: 7, options: numbered(categories(null, k, 0)), dynamic: (d, ctx) => ({ options: numbered(categories(ctx, k, d[cat] & 31)) }) }); }
  if (l === 'Oscillator Mode') Object.assign(p, { relayout: true, options: [[0, 'Single'], [1, 'Double'], [2, 'Drums'], [5, 'Double Drums']] });
  if (/Mod\.Mixer/.test(r.card) && l === 'Amount A' && r.range[1] === 199) p.label = 'Amount A (one source)';
  if (/^KARMA/.test(r.card)) karmaShown(p, r);
  if (l === 'GE Number') Object.assign(p, { label: 'GE', options: geOptions(), dynamic: () => ({ options: geOptions() }), relayout: true, ge: true, help: 'The unit then sets the GE\'s parameters itself; this page reads them again. The user banks (U-) show numbers: their names cannot be read.' });
  if (/^Note Map Table$/.test(l) && !p.options) p.options = NAMED(NOTE_MAPS);
  if (/Name ID$/.test(l)) Object.assign(p, { input: 'number', generator: false, help: 'The number of a name in the unit\'s own list.' });
  if (l === 'Pattern Number') Object.assign(p, { label: 'Pattern', options: list(1000, (n) => [n, pad(n)]), generator: false });
  if (/^Point .*Time( \d)?$/.test(l) && r.text < 0) p.help = 'A step of the unit\'s own table: 0 is 0 ms, 195 is 60000 ms.';
  if (/^OSC\d Trigger/.test(r.card)) zone(p, r);
  if (kind === 'exi' && /^EXi\d/.test(r.card)) {
    const k = r.card[3] - 1, plainKey = prefix;
    if (l === 'Algorithm Type') return { ...p, label: 'Instrument', options: NAMED(ENGINES.map((n, i) => (i === 1 ? '(HD-1)' : n))).filter(([i]) => i !== 1), relayout: true, whole: true, get: (d) => d[ALGORITHM[k]], set: (d, v) => { if (v !== d[ALGORITHM[k]]) loadEngine(d, k, v); }, help: 'Another instrument starts with plain settings from here.' };
    if (r.text < 0 && r.range[1] === 77) p.dynamic = (d) => { const names = D.AMS[ENGINES[engineOf(d, k)]] ?? [], v = d[p.offset]; return names.length ? { options: [...NAMED(names).filter(([, n]) => n), ...(v >= names.length ? [[v, `Source ${v}`]] : [])] } : {}; };
    if (plainKey && !/Common$/.test(r.card)) { const was = p.dynamic; p.dynamic = (d, ctx) => (engineOf(d, k) ? was?.(d, ctx) ?? {} : { hidden: true }); }
  }
  if (kind === 'exi' && r.text < 0 && r.range[1] === 40) p.options = NAMED(EXI_COMMON_AMS);
  // oscillator 2 plays in the Double modes only
  if (kind === 'program' && /^OSC2/.test(r.card)) { const was = p.dynamic; p.dynamic = (d, ctx) => (doubleOf(modeOf(d)) ? was?.(d, ctx) ?? {} : { hidden: true }); }
  return p;
}
const seqLabel = (n) => (n < 150 ? `I-${pad(n)}` : n < 374 ? `U-${abc[(n - 150) >> 5]}${pad((n - 150) & 31)}` : `U-${abc[(n - 374) >> 5].repeat(2)}${pad((n - 374) & 31)}`);
const kitLabel = (n) => (n < 40 ? `I-${pad(n, 2)}` : n < 152 ? `U-${abc[(n - 40) >> 4]}${pad((n - 40) & 15, 2)}` : n < 161 ? `GM${n - 152}` : `U-${abc[(n - 161) >> 4].repeat(2)}${pad((n - 161) & 15, 2)}`);
/** The multisamples of a bank as a list, once their names were read. */
function sampleChoice(bank, v) {
  const names = sampleNames(bank), options = names && [...names].map(([n, s]) => [n, `${pad(n, 4)} ${s}`]);
  return options ? { options: names.has(v) ? options : [...options, [v, `[${v}]`]] } : { input: 'number', help: 'Read sample names gives the list.' };
}
/** The samples of an oscillator: eight velocity zones; for drums the first one names a kit. */
function zone(p, r) {
  const z = /^Zone(\d) MS (.*)$/.exec(r.label);
  if (!z) { const s = /^Zone(\d) - \d /.exec(r.label), base = r.zoneAt; if (s) p.dynamic = (d) => (!drumsOf(modeOf(d)) && (d[base(Number(s[1]) + 1)] >> 0 & 3) ? {} : { hidden: true }); return; }
  const at = r.zoneAt(Number(z[1])), first = z[1] === '1', on = (d) => d[at] & 3;
  if (z[2] === 'Type') { p.relayout = true; p.dynamic = (d) => (drumsOf(modeOf(d)) ? { hidden: true } : {}); return; }
  const was = p.dynamic;
  if (z[2] === 'Number') Object.assign(p, { generator: false });
  p.dynamic = (d, ctx) => {
    const drums = drumsOf(modeOf(d));
    if (drums ? !first || z[2] !== 'Number' : !on(d) || (on(d) === 2 && /^(Bank|Start|Rev)/.test(z[2]))) return { hidden: true };
    const o = was?.(d, ctx) ?? {};
    if (z[2] !== 'Number') return o;
    const v = readField(d, p), known = (options) => (options.some(([x]) => x === v) ? options : [...options, [v, `[${v}]`]]);
    if (drums) return { ...o, label: 'Drum Kit', options: known(list(273, (n) => [n, `${kitLabel(n)} ${nameOf(ctx, 'kit', 0, n)}`.trim()])) };
    if (on(d) === 2) return { ...o, label: 'Wave Sequence', options: known(list(598, (n) => [n, `${seqLabel(n)} ${nameOf(ctx, 'wave', 0, n)}`.trim()])) };
    return { ...o, ...sampleChoice(hex(d, at + 1), v) };
  };
}

/** Rows of an object -> its parameters. */
function build(lines, kind) {
  const rows = expand(lines), out = [], prefix = kind[0], timbre = new Map();
  const zones = new Map(); for (const r of rows) { const m = /^Zone(\d) MS Type$/.exec(r.label); if (m) zones.set(`${r.card}:${m[1]}`, r.at); }
  for (const r of rows) if (/ Assign$/.test(r.label)) timbre.set(`${r.card}|${r.label.replace(' Assign', '')}`, r.at);
  for (const r of rows) {
    if (typeof r.text === 'string' && r.text !== 'u') continue; // names: boxes
    if (/^(Drum Track Common|OSC\d Trigger)$/.test(r.card) && r.text === -1 && /^((Output|Input) MIDI Channel|MS\/WS\/D.Kit Display)$/.test(r.label)) continue; // the document gives no meaning: kept as they are
    const [section, group, label] = placeOf(r, kind);
    r.zoneAt = (n) => zones.get(`${r.card}:${n}`);
    if (/^(Knob|Switch|Fader|Master Fader)\d* (On )?Value$/.test(r.label)) r.toneAt = timbre.get(`${r.card}|${r.label.replace(/ (On )?Value$/, '')}`);
    const p = paramOf(r, `${prefix}${r.at}_${r.sw & 7}`, section, group, label);
    const tone = r.card === 'Tone Adjust' || (/^Timbre/.test(r.card) && /^(Knob|Switch|Fader|Master Fader)\d* (Assign|On Value|Value)$/.test(r.label));
    if (tone) {
      const t = Number(/\d+$/.exec(r.card)?.[0] ?? 0) - 1;
      const engines = kind === 'program' ? () => ['HD-1', 'HD-1'] : kind === 'exi' ? (d) => [ENGINES[engineOf(d, 0)], ENGINES[engineOf(d, 1)]] : (d) => (learned.types.get(d[TIMBRE_AT(t) + 1] & 31) ? ['', ''] : ['HD-1', 'HD-1']);
      if (/^Switch\d+ Value$/.test(r.label)) p.label = r.label.replace(' Value', ' on'); else toneShown(p, r, engines, kind === 'exi' ? ['EXi1: ', 'EXi2: '] : ['OSC1: ', 'OSC2: ']);
    }
    if (kind === 'combi' && /^Timbre/.test(r.card)) p.part = Number(r.card.slice(6)) - 1;
    out.push(words(chosen(finish(p, r, kind))));
  }
  return pairPrograms(out);
}
const TIMBRE_AT = (t) => 4802 + 188 * t;
/** Bank and number of a program: one choice. */
function pairPrograms(params) {
  const out = [];
  for (const p of params) {
    if (/^(Bank Number|Program Bank)$/.test(p.label)) continue;
    if (p.label === 'Program Number') { const bank = params.find((x) => x.section === p.section && x.group === p.group && /^(Bank Number|Program Bank)$/.test(x.label)); out.push({ ...programChoice(p, bank), ...(p.part === undefined ? {} : { part: p.part }) }); } else out.push(p);
  }
  return out;
}
export const partOffset = TIMBRE_AT;
const fxParams = (kind, typ) => BLOCKS.flatMap((b) => effectSettings(kind[0], b, typ, b.chain ? 'Insert FX' : 'Master FX'));
/** TYP of an effect's own settings: with the number 0 it is the Bypass of the page's own On (Effect.txt, pid 0). */
const FX_TYP = (lines) => Number(lines.find((r) => /^Insert Effect/.test(r[0]) && r[1] === 'Switch')[5].split('.')[0]);
/** A list with numbers where Korg's documents have no names says so in its help. */
export const NUMBER_ONLY = 'Korg\'s documents give only the numbers here. The KRONOS shows the names.';
const BARE = /^(Assignment|Common source|Bus|Type|Preset|Output|Source|Table|Mode|Clock|Rate) \d+$/;
export const sayNumbers = (params) => { for (const p of params) if (Array.isArray(p.options) && p.options.some(([, l]) => BARE.test(l))) p.help = p.help ? `${p.help} ${NUMBER_ONLY}` : NUMBER_ONLY; return params; };
export const programParams = () => sayNumbers([...build(D.HD1, 'program'), ...fxParams('program', FX_TYP(D.HD1))]);
export const exiParams = () => sayNumbers([...build(D.EXI, 'exi'), ...engineParams('x'), ...fxParams('exi', FX_TYP(D.EXI))]);
export const combiParams = () => sayNumbers([...build(D.COMBI, 'combi'), ...fxParams('combi', FX_TYP(D.COMBI))]);

// ------------------------------------------------------------------ global
/** Which of the 128 external control setups the page shows. */
export const setupState = { n: 0 };
const GLOBAL_PAGE = [[/^Basic/, 'Basic'], [/^Controller/, 'Controllers'], [/^MIDI/, 'MIDI'], [/^User/, 'User Scale'], [/Input/, 'Inputs']];
/** Controller numbers, curves and numbers of setups are chosen from a list. */
const chosen = (p) => (!p.options && /^(CC#|Velocity Curve|Aftertouch Curve|Ext Mode Set Select|Bank [ML]SB)$/.test(p.label) ? { ...p, options: list(p.max - p.min + 1, (i) => [p.min + i, p.format ? p.format(p.min + i) : pad(p.min + i)]) } : p);
export function globalParams() {
  const out = [], functions = new Map(); let fn = '';
  const external = D.GLOBAL.filter((r) => /^\(External Set/.test(r[1])), rest = D.GLOBAL.filter((r) => !external.includes(r));
  for (const r of expand(rest)) {
    if (typeof r.text === 'string') continue;
    const none = !r.card || /^Special|^Assignments/.test(r.card), section = none ? 'Assignments' : sub(r.card, GLOBAL_PAGE, 'Basic');
    const label = r.label === '(changes sign )' ? null : r.label.replace('Ovtave', 'Octave').replace('MIDI MIDI', 'MIDI').replace(/^Prog\b/, 'Program');
    if (!label) continue;
    const card = none ? 'External mode' : r.card === 'Basic' ? (/^Protect|HDD Save/.test(label) ? 'Memory Protect' : 'Basic') : r.card;
    if (none && / Channel$/.test(label)) { fn = label.replace(/ Channel$/, ''); functions.set(r.at, fn); }
    const own = !none ? null : /^Assignment/.test(label) ? [functions.get(r.at - 1) ?? card, 'CC#'] : functions.has(r.at) ? [fn, 'Channel'] : null;
    // (the document numbers the controller of RT Knob 8 15.0.0.75.8, after .0 to .6: not sure, so it goes with Send)
    out.push({ ...words(chosen(paramOf(r.ids?.join('.') === '15.0.0.75.8' ? { ...r, ids: null } : r, `g${r.at}_${r.sw & 7}`, section, own?.[0] ?? card, own?.[1] ?? label))), ...(r.at === 24576 && !(r.sw & 7) ? { channel: true } : {}) });
  }
  const step = external[0][7][0][2];
  out.push({ key: 'gset', label: 'Setup on this page', section: 'External', group: 'External', offset: 0, min: 0, max: 127, options: list(128, (n) => [n, pad(n)]), generator: false, relayout: true, view: true, get: () => setupState.n, set: (_d, v) => { setupState.n = v; } });
  for (const r of expand(external.map((l) => [...l.slice(0, 7), [[0, 1], ...l[7].slice(1)]]))) {
    const [, card, label] = /^\(External Set\d+ - (.*?)\) (.*)$/.exec(r.label), p = paramOf({ ...r, ids: null }, `ge${r.at}_${r.sw & 7}`, 'External', card.replace('SliderMaster', 'Slider Master').replace(/(\D)(\d+)$/, '$1 $2'), label.replace('CC# Assign', 'CC#')), f = { ...field(r.at, r.sw), signed: r.range[0] < 0 };
    const now = () => ({ ...f, offset: f.offset + step * setupState.n });
    out.push({ ...chosen(p), get: (d) => readField(d, now()), set: (d, v) => writeField(d, now(), v) });
  }
  return sayNumbers(out);
}
export const SETUP_STEP = () => D.GLOBAL.find((r) => /^\(External Set/.test(r[1]))[7][0][2];
/** The names in the global settings: categories. */
export const globalNames = () => [['Program', CATEGORY_AT.program], ['Combination', CATEGORY_AT.combi], ['KARMA', CATEGORY_AT.ge]].flatMap(([word, at]) => [
  ...list(18, (i) => nameBox(at + 24 * i, pad(i, 2), null, { section: 'Categories', card: `${word} categories` })), ...list(144, (i) => nameBox(at + 432 + 24 * i, String(i & 7), null, { section: 'Categories', card: `${word} ${pad(i >> 3, 2)}: sub-categories` })),
]);

// ------------------------------------------------------------------ sections
const S = (keys) => keys.map((k) => (Array.isArray(k) ? { key: k[0], label: k[1] } : { key: k, label: k }));
const KARMA_TABS = ['KARMA', 'KARMA Module', 'GE RTP', 'KARMA RTC', 'Pads', 'Note Map'];
export const SECTIONS = {
  program: S(['Basic', 'OSC1', 'Filter1', 'Amp1', 'LFO1', 'OSC2', 'Filter2', 'Amp2', 'LFO2', 'Common', 'Controls', 'Inputs', 'Drum Track', 'Tone Adjust', 'Insert FX', 'Master FX', ...KARMA_TABS]),
  exi: S(['Basic', ...[1, 2].flatMap((k) => [`EXi${k}`, ...['OSC', 'Filter', 'Amp', 'EG', 'LFO'].map((x) => `EXi${k} ${x}`)]), 'Common', 'Step Seq', 'Controls', 'Inputs', 'Drum Track', 'Tone Adjust', 'Insert FX', 'Master FX', ...KARMA_TABS]),
  combi: S([['parts', 'Timbres'], 'Basic', 'Controls', 'Inputs', 'Drum Track', 'Insert FX', 'Master FX', 'KARMA', 'KARMA RTC', 'Pads', 'Note Map', ...[...'ABCD'].flatMap((l) => [`Module ${l}`, `GE RTP ${l}`, `Own RTP ${l}`]), ...list(TIMBRES, (t) => [`t${t}`, `Timbre ${t + 1}`])]),
  global: S(['Basic', 'MIDI', 'Controllers', 'Assignments', 'Inputs', 'User Scale', 'Categories', 'External']).map((s) => ({ ...s, ...(s.key === 'Assignments' ? { rows: { match: /^(?!External)/, title: 'Special functions', head: 'Function', note: 'The controller that works each function, and its channel.' } } : s.key === 'External' ? { rows: { match: /^(Knob|Switch|Slider) (\d|Master)/, title: 'Controls', head: 'Control' } } : {}) })),
};

// ------------------------------------------------------------------ plain sounds
/** A plain object: every setting at the value nearest to 0 that is allowed, and what a sound needs to be heard. The unit's own are not in the documents. */
export function plainObject(kind, params) {
  const d = new Uint8Array(SIZE[kind]); if (kind === 'global') { for (const p of params) if (p.min > 0) { if (p.set) p.set(d, p.min); else writeField(d, p, p.min); } return d; }
  if (kind === 'exi') params = params.filter((p) => !/^x\d_/.test(p.key) || /^x0_2_/.test(p.key)); // of the instruments: the AL-1 in the first place
  putText(d, 0, kind === 'combi' ? 'InitCombi' : kind === 'exi' ? 'InitProgram EXi' : 'InitProgram');
  if (kind === 'exi') loadEngine(d, 0, 2);
  for (const p of params) if (!p.fx && !p.uuid && p.min > 0 && !p.get) writeField(d, p, p.min);
  const set = (re, l, v) => { for (const p of params) if (re.test(p.group) && p.label === l) { if (p.set) p.set(d, v); else writeField(d, p, v); } };
  set(/KARMA$/, 'Tempo', 12000); set(/^Effect LFO/, 'BPM', 12000); set(/^Total effects/, 'Master Volume', 127); set(/^Master effects/, 'Return 1', 127); set(/^Master effects/, 'Return 2', 127);
  set(/^IFX/, 'Panpot', 64); set(/./, 'Panpot', 64); set(/./, 'Pan', 64); set(/./, 'Trim', 99);
  for (const l of ['Hold Top Key', 'Key Zone Top', 'Trigger Key Zone Top', 'Trigger Velocity Zone Top', 'Velocity Zone Top', 'Patch Level', 'Volume', 'Key Window Top', 'Vel.Window High', 'Zone Top']) set(/./, l, 127);
  for (const l of ['High Key', 'High Key ']) set(/Keyboard Track/, l, 127);
  if (kind === 'program') {
    set(/^OSC\d zone 1$/, 'Type', 1); set(/^OSC\d zone \d$/, 'Level', 127); set(/^OSC\d zone \d$/, 'Bank', 0);
    set(/ Amplifier$/, 'Level', 127); set(/ Filter A$/, 'Cutoff', 99); set(/ Filter B$/, 'Cutoff', 99); set(/ Filter [AB]$/, 'Output', 99);
    for (const l of ['Attack Level', 'Break Level', 'Sustain Level']) set(/ (Amplifier|Filter) EG$/, l, 99);
    set(/ Pitch$/, 'Pitch Bend JS(+X)', 2); set(/ Pitch$/, 'Pitch Bend JS(-X)', -2);
  }
  if (kind === 'exi') set(/Amplifier EG$/, 'Sustain Level', 99);
  return d;
}
