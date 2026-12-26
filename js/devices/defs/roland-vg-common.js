// The Roland VG-99 (guitar) and VB-99 (bass): one editor for both. Patch (two COSM instruments, tunings, poly FX, two effect chains with
// two MOD effects each, mixer, D Beam, ribbon, controllers, 16 assigns, V-LINK), GK sets, global sets, user category names, program map
// and system settings. Every byte comes from the units' own OS (roland-vg99-fw.js, roland-vb99-fw.js); the OS was run in an emulator
// against this editor's messages. docs/devices/roland-vg99.md
//
// What the OS showed and this file relies on:
//   - an address is the OS's 14-bit offset in two 7-bit bytes behind the two bytes of the area;
//   - 60 00 is the patch that plays (RAM). A DT1 to a user patch (40 nn, 41 nn) goes into flash memory at once, and so does one to the
//     settings; the presets (50 nn, 51 nn) are read only;
//   - 71 00 00 00: patch number (two 7-bit bytes, 0-199 user, 200-399 preset) loads a patch; 71 00 02 00: number writes the patch that
//     plays into that user patch; 71 00 01 00 reads the number; 71 01 .. reads the 400 names, 16 characters each;
//   - 71 00 03 00 empties a user patch, 75 copies and exchanges parts of the patch that plays, 30 nn and 3C hold the favorites: roland-vg-parts.js.
//     72 to 74 (favorites the way the unit's own pages store and list them) are not needed: this editor never sends them;
//   - an assign's target is the 14-bit offset of the setting it moves; its lowest and highest values are that setting's own values.

import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import { lookOf, withNow, NAME_HELP } from './roland-sn-blocks.js';
import { LAYOUT, MOD_BLOCKS, MOD_WHEN, NOT_ON_DISPLAY } from './roland-vg-layout.js';
import { vgTranslator } from './roland-vg-translate.js';
import { vgParts } from './roland-vg-parts.js';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num3 = (n) => String(n).padStart(3, '0');
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const hex4 = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const ascii = (d, at, n) => String.fromCharCode(...d.slice(at, at + n)).trimEnd();

// ------------------------------------------------------------------ addresses, the same in both units
const [SYSTEM, MIDI, GLOBAL, GK, FAVORITES, FAVNAMES, USER, PRESET, PATCH, COMMAND] = ['00 00 00 00', '00 01 00 00', '10 00 00 00', '20 00 00 00', '30 00 00 00', '3C 00 00 00', '40 00 00 00', '50 00 00 00', '60 00 00 00', '71 00 00 00'].map(A);
const AREA = A('00 01 00 00'), SETSTEP = A('00 00 01 00'), MAPAT = MIDI + 0x800, CATS = SYSTEM + 0x1900;
const [SELECT, CURRENT, WRITE, NAMES] = ['71 00 00 00', '71 00 01 00', '71 00 02 00', '71 01 00 00'].map(A);
const USERS = 200, PRESETS = 200, SETS = 10, FAVPAGES = 40;
const userAt = (i) => USER + i * AREA, presetAt = (i) => PRESET + i * AREA;

// ------------------------------------------------------------------ names of the display, written out
const WORDS = { THRSH: 'Threshold', RESO: 'Resonance', REL: 'Release', DENS: 'Density', HARMO: 'Harmony', DIS: 'Distance', POS: 'Position', LEV: 'Level', RNG: 'Range', POLA: 'Polarity', SEL: 'Select', DISAB: 'Disable', CONNCT: 'Connect', SETTNG: 'Set', TRIGGR: 'Trigger', TRIG: 'Trigger', MODLNG: 'Modeling', DYNA: 'Dynamic', BAL: 'Balance', SENS: 'Sens', VOL: 'Volume', 'DIR.PATCH': 'Direct Patch', DLY: 'Delay', PREDELAY: 'Pre-Delay', STR: 'String', SW: 'Switch', FREQ: 'Frequency', NUM: 'Number', AMB: 'Ambience', BAND: 'Band', CTL1: 'CTL 1', CTL2: 'CTL 2', XFREQ: 'Crossover', FB: 'Feedback', LM: 'Low Mid', HM: 'High Mid', HI: 'High', VIB: 'Vibrato', NUMBER: 'Number', SHIFT: 'Shift', ENV: 'Envelope', 'TREBLE +/-50': 'Treble' };
const KEEP = new Set(['PU', 'GK', 'EQ', 'CC', 'Q', 'NS', 'USB', 'S1,S2', 'BPM', 'FC', 'SP', 'MIC', 'AB', 'A/B', 'COSM', 'EXP', 'MIDI', 'RRC2', 'MMC', 'PWM', 'PC', 'OD/DS', 'AC', 'E.GTR', 'E.BASS', 'CTL', 'GTR', 'MOD', 'MOD1', 'MOD2', 'LFO', 'D', 'II', 'III', 'IV', 'IV#', 'V', 'VI', 'VII', 'I', 'TX', 'RX', 'CH', 'FC-300', 'V-BASS', 'V-LINK', '4.5kHz']);
KEEP.delete('MIC');
export function nice(name) {
  return name.replace(/ ?\((MB|FT|B MAN|TE|SESSN|NATURAL|810|MASTER)\)/g, '').replace(/ (0-100|\+\/-50)$/, '').replace(/^ENH$/, 'Enhancer').replace(/ULTRA L$/, 'ULTRA LOW').replace(/ULTRA H$/, 'ULTRA HIGH')
    .replace(/^XFREQ ([LMH])$/, (_m, x) => `Crossover ${{ L: 'Low', M: 'Mid', H: 'High' }[x]}`).replace(/^([RF]) TONE$/, (_m, x) => (x === 'R' ? 'REAR TONE' : 'FRONT TONE')).replace(/^(1|6)STR$/, 'STRING $1').replace(/STR-(\d)/, 'STRING $1')
    .split(' ').map((w) => WORDS[w] ?? (KEEP.has(w) ? w : /^\d+[A-Z]{2,}$/.test(w) ? w.replace(/^(\d+)(STRING)$/, '$1 Strings') : /^[A-Z][A-Z/&.\-]+[\d+]*$/.test(w) ? (w[0] + w.slice(1).toLowerCase()).replace(/([a-z])(\d)/, '$1 $2').replace(/[-/]([a-z])/g, (m) => m.toUpperCase()) : w)).join(' ').replace(/\b(Ctl|Exp|Sw)(?= \d)/g, (m) => m.toUpperCase());
}

// ------------------------------------------------------------------ a memory area as an object
/** rows: a list of the fw file; at: its address; from, to: the offsets it takes. The data is the area's bytes without the holes. */
function area(MODEL, TEXTS, rows, at, { from = 0, to = 0x3fff, rebase = (a) => a, longest = 200 } = {}) {
  const used = rows.filter((r) => r[1] >= from && r[1] <= to), parts = [];
  for (const [, sx, n] of used) { const p = parts.at(-1); if (p && p.sx + p.size === sx && p.size + n <= longest) p.size += n; else parts.push({ sx, size: n }); }
  let size = 0; for (const p of parts) { p.offset = size; p.address = at + p.sx - (from || 0); size += p.size; }
  const where = new Map(); for (const p of parts) for (let i = 0; i < p.size; i++) where.set(p.sx + i, p.offset + i);
  const first = new Uint8Array(size), params = [], byNo = new Map(), bySx = new Map();
  for (const [no, sx, n, min, max, def, name, look] of used) {
    const o = where.get(sx), get = n > 1 ? (d) => d[o] * 128 + d[o + 1] : (d) => d[o], set = n > 1 ? (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; } : (d, v) => { d[o] = v; };
    set(first, def);
    const p = { key: `p${sx.toString(16)}`, no, sx, offset: o, size: n, min, max, default: def, name, plain: name, label: nice(name), get, set, read: get, address: at + sx - (from || 0),
      send: (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(rebase(at + sx - (from || 0))), Array.from(d.slice(o, o + n))) };
    if (typeof look === 'number') Object.assign(p, lookOf(TEXTS, look, min)); else if (look?.of) p.options = look.of;
    if (p.options) { const t = p.options.map(([, x]) => x); p.options = p.options.map(([v, x]) => [v, t.indexOf(x) !== t.lastIndexOf(x) ? `${x} (${v + 1})` : x]); } // the display draws some amp groups as pictures
    params.push(p); byNo.set(no, p); bySx.set(sx, p);
  }
  return { parts, size, first, all: params, byNo, bySx, rebase, params: [] };
}

/** One unit's definition. fw: its fw file; words: what is said of its instrument. */
export function vgDef({ id, name: N, model: MODEL, family, fw, instrument, setup }) {
  const L = LAYOUT[id], TEXTS = fw.TEXTS;
  const own = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((m, i) => raw[3 + i] === m);
  const target = { gk: 0, global: 0, map: 0, cat: 0 };
  const make = (rows, at, opt) => area(MODEL, TEXTS, rows, at, opt);
  const patch = make(fw.PATCH, PATCH);
  const system = make([...fw.SYSTEM.filter((r) => r[1] < 0x1800), ...fw.MIDI.filter((r) => r[1] < 0x800).map((r) => [1000 + r[0], 0x4000 + r[1], ...r.slice(2)])], SYSTEM, { to: 0x7fff });
  const gk = make(fw.GK, GK, { rebase: (a) => a + target.gk * SETSTEP }), global = make(fw.GLOBAL, GLOBAL, { rebase: (a) => a + target.global * SETSTEP });
  const map = make(fw.MIDI, MAPAT, { from: 0x800, to: 0x8ff, longest: 128, rebase: (a) => a + target.map * 256 });
  const cat = make(fw.SYSTEM, CATS, { from: 0x1900, to: 0x1907, rebase: (a) => a + target.cat * 8 });
  const BUILT = { patch, gk, global, cat, map, system };
  const NAMED = { patch: 16, gk: 14, global: 16, cat: 8 };
  for (const k of Object.keys(NAMED)) { const n = range(NAMED[k], (i) => BUILT[k].all.find((p) => p.offset === i)); for (const p of n) Object.assign(p, { kind: 'char', hidden: true, group: 'Name', section: undefined, label: `Name ${p.offset + 1}`, format: undefined, options: undefined, min: 32, max: 125 }); BUILT[k].params.push(...n); }

  const showIf = (p, test) => { const was = p.dynamic; p.dynamic = (d, ctx) => (test(d) ? was?.(d, ctx) ?? {} : { ...(was?.(d, ctx) ?? {}), hidden: true }); };
  const asList = (p, options = p.options ?? range(p.max - p.min + 1, (i) => [p.min + i, p.format ? p.format(p.min + i) : String(p.min + i)])) => Object.assign(p, { options, format: undefined, control: 'list' });

  // ---------------------------------------------------------------- patch numbers
  const patchLabel = (i, names) => `${num3(i + 1)} ${i < USERS ? 'USER' : 'PRESET'} ${names?.get?.(`${i < USERS ? 0 : 1}:${i % USERS}`) ?? ''}`.trimEnd();
  const patchList = (p) => { asList(p, range(USERS + PRESETS, (i) => [i, patchLabel(i)])); p.dynamic = (d, ctx) => ({ options: range(USERS + PRESETS, (i) => [i, patchLabel(i, ctx?.names?.patch)]) }); };

  // ---------------------------------------------------------------- patch: the layout's rows
  const value = (no, v) => (typeof v === 'number' ? v : patch.byNo.get(no).options?.find(([, t]) => t === v)?.[0] ?? range(patch.byNo.get(no).max + 1, (i) => i).find((i) => patch.byNo.get(no).format?.(i) === v));
  const test = (when) => { const l = when.map(([no, vs]) => { const p = patch.byNo.get(no); p.relayout = true; const set = new Set([vs].flat().map((v) => value(no, v))); if (set.has(undefined)) throw new Error(`${id} ${no}: no value ${vs}`); return (d) => set.has(p.read(d)); }); return (d) => l.every((f) => f(d)); };
  const placed = new Map();
  for (const r of L.rows) for (let no = r.from; no <= r.to; no++) {
    const p = patch.byNo.get(no); if (!p) continue; // numbers the OS keeps out of SysEx
    if (!placed.has(p)) { placed.set(p, []); Object.assign(p, { section: r.section, group: r.card }); patch.params.push(p); }
    if (r.names[no]) p.label = r.names[no].replace(/ ([a-z])(?!o |f )/g, (m) => m.toUpperCase());
    if (r.what) p.label = `${r.what}: ${p.label}`;
    if (r.when.length) placed.get(p).push(r.when);
  }
  // MOD 1 and MOD 2 of both sides
  const typeText = new Map();
  MOD_BLOCKS.forEach((base, n) => {
    const section = `mod${'aabb'[n]}`, card = `MOD ${(n & 1) + 1}`, type = patch.params.find((p) => p.section === section && p.group === card && / TYPE$/.test(p.name)), sw = patch.params.find((p) => p.section === section && p.group === card && / SW$/.test(p.name));
    const all = type.options ?? range(type.max + 1, (i) => [i, type.format(i)]);
    for (const [v, t] of all) typeText.set(v, t.replace(/\. /, '.'));
    const offer = L.offer.map((v) => [v, typeText.get(v)]); type.order = L.offer;
    Object.assign(type, { label: `${card} Type`, options: offer, format: undefined, control: 'list', relayout: true, dynamic: (d) => ({ options: withNow(offer, type.read(d), (v) => typeText.get(v) ?? `Type ${v}`) }) });
    sw.label = 'Switch';
    for (const p of patch.all.filter((x) => x.sx >= base + 2 && x.sx < base + 0x100)) {
      const o = p.sx - base, m = L.mods.find(([a, b]) => o >= a && o <= b);
      if (!m) throw new Error(`${id} ${p.key}: no MOD type`);
      Object.assign(p, { section, group: card, mod: m[2] });
      if (!p.name) { Object.assign(p, { section: 'more', group: NOT_ON_DISPLAY, label: `MOD ${(n & 1) + 1} ${'AABB'[n]}, ${typeText.get(m[2])}` }); patch.params.push(p); continue; }
      if (o >= 0x9d && o <= 0xb4) p.label = `Harmony ${o < 0xa9 ? 1 : 2}: ${p.label}`;
      const when = [[type, [m[2]]], ...MOD_WHEN.filter(([a, b]) => o >= a && o <= b).map(([, , at, vs]) => [patch.bySx.get(base + at), vs])];
      for (const [q] of when) q.relayout = true;
      showIf(p, (d) => when.every(([q, vs]) => vs.includes(q.read(d))));
      patch.params.push(p);
    }
  });
  for (const [sx, order] of Object.entries(L.order ?? {})) {
    const p = patch.bySx.get(Number(sx)), all = p.options ?? range(p.max - p.min + 1, (i) => [p.min + i, p.format(p.min + i)]), text = new Map(all), list = order.map((v) => [v, text.get(v)]);
    Object.assign(p, { order, options: list, format: undefined, control: 'list', dynamic: (d) => ({ options: withNow(list, p.read(d), (v) => text.get(v) ?? String(v)) }) });
  }
  for (const [p, whens] of placed) if (whens.length) { const l = whens.map(test); showIf(p, (d) => l.some((f) => f(d))); }
  // the OS keeps a lowest value under its highest one: one that reaches the other pushes it along
  patch.all.forEach((lo, i) => {
    const hi = patch.all[i + 1]; if (!/^(RANGE LOW|LOWER RNG)$/.test(lo.name) || hi.min !== 1) return;
    const set = [lo.set, hi.set]; lo.set = (d, v) => { set[0](d, v); if (hi.read(d) <= v) set[1](d, v + 1); }; hi.set = (d, v) => { set[1](d, v); if (lo.read(d) >= v) set[0](d, v - 1); };
  });
  // the effect chains: a list for each place; an effect put elsewhere changes places with the one there
  L.chains.forEach((no, n) => {
    const ps = range(L.links, (i) => patch.byNo.get(no + i)), at = ps[0].offset;
    ps.forEach((p, i) => Object.assign(p, {
      section: `fx${'ab'[n]}`, group: 'Effect chain', label: String(i + 1), options: L.chain.map((t, v) => [v, t]), format: undefined, control: 'list', relayout: true, help: i ? undefined : 'An effect you put in a new place changes places with the one there.',
      set: (d, v) => { const j = ps.findIndex((q) => d[q.offset] === v); if (j >= 0 && j !== i) d[at + j] = d[at + i]; d[at + i] = v; },
      send: (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(ps[0].address), Array.from(d.slice(at, at + L.links))),
    }));
    patch.params.push(...ps);
  });
  patch.params = patch.params.filter((p) => !/^1[8c]3[12]$/.test(p.sx.toString(16)) || p.name); // the second place of Treble and Bass
  const kept = patch.all.filter((p) => !patch.params.includes(p)); // the numbers of the favorites recalled last, and bytes without a name

  // choices the display lists by name or number
  const gkNo = patch.params.find((p) => p.label === 'GK Set'); asList(gkNo, range(SETS, (i) => [i, `GK set ${i + 1}`]));
  const category = patch.byNo.get(16), CATEGORY = TEXTS[fw.PATCH.find((r) => r[0] === 16)[7]];
  asList(category, CATEGORY.map((t, i) => [i, t]));
  for (const p of patch.params) if (p.format && (/ Source$|^Source$|^Trigger$|^Pedal Trigger$|^Program$|^Palette|Preamp Type|^Bank |^Pattern$/i.test(p.label) || /^(Clip|. ?: )/.test(p.label) || / Number$/.test(p.label))) asList(p);

  // ---------------------------------------------------------------- what an assign moves
  const SIDE = { a: ' A', b: ' B' };
  const targetName = (p) => { const s = /^(tune|cos|fx|mod)([ab])$/.exec(p.section ?? ''); return `${p.group}${s ? SIDE[s[2]] : ''}: ${p.mod !== undefined ? `${typeText.get(p.mod)} ` : ''}${p.label}`; };
  const CONTROL = new Map(fw.CONTROL.map((r) => [0x3800 + r[1], r]));
  const TARGETS = new Map(fw.TARGETS.map((t) => {
    if (typeof t === 'number') { const p = patch.bySx.get(t); if (p.order) return [t, { name: targetName(p), min: 0, max: p.order.length - 1, text: (v) => p.options[v][1], list: true }]; return [t, { name: targetName(p), min: p.min, max: p.max, text: (v) => (p.options ? p.options.find(([x]) => x === v)?.[1] : p.format?.(v)) ?? String(v), list: !!p.options }]; }
    const r = CONTROL.get(t[0]), l = typeof r[7] === 'number' ? TEXTS[r[7]] : null; return [t[0], { name: `Control: ${nice(t[1])}`, min: r[3], max: r[4], text: (v) => l?.[v - r[3]] || String(v), list: !!l && l.length < 24 }];
  }));
  const twice = new Map(); for (const t of TARGETS.values()) { const n = (twice.get(t.name) ?? 0) + 1; twice.set(t.name, n); if (n > 1) t.name += ` (${n})`; }
  const TARGET_LIST = [...TARGETS].map(([v, t]) => [v, t.name]), NONE = 0x3fff;
  const assignTarget = (p, none) => {
    const list = none ? [[NONE, 'OFF'], ...TARGET_LIST] : TARGET_LIST;
    asList(p, list); p.max = NONE; p.dynamic = (d) => ({ options: withNow(list, p.read(d), (v) => `none (${v})`) });
  };
  for (const p of patch.params.filter((x) => x.group === 'Panel knobs')) assignTarget(p, true);
  for (const p of patch.params.filter((x) => /^(ctl|fc|as1|as2)$/.test(x.section) && /^Target \d$/.test(x.label))) {
    const n = p.label.at(-1), of = (t) => patch.params.find((q) => q.section === p.section && q.group === p.group && q.label === `${t} ${n}`), lo = of('Min'), hi = of('Max');
    assignTarget(p, false);
    Object.assign(p, {
      relayout: true, keepNext: true, help: 'A new target starts with its whole range.',
      after: (d) => { const t = TARGETS.get(p.read(d)); if (t) { lo.set(d, t.min); hi.set(d, t.max); } return null; },
      send: (_v, ctx, d, from) => { const t = TARGETS.get(p.read(d)), x = Uint8Array.from(d); if (t && !from) { lo.set(x, t.min); hi.set(x, t.max); } return dt1(MODEL, ctx.deviceId, intToAddr(p.address), Array.from(x.slice(p.offset, p.offset + 6))); },
    });
    for (const q of [lo, hi]) q.dynamic = (d) => {
      const t = TARGETS.get(p.read(d)), v = q.read(d); if (!t) return {};
      const f = (x) => (x < t.min || x > t.max ? String(x) : t.text(x));
      return t.list ? { min: t.min, max: t.max, options: withNow(range(t.max - t.min + 1, (i) => [t.min + i, f(t.min + i)]), v), format: undefined } : { min: Math.min(t.min, v), max: Math.max(t.max, v), format: f };
    };
  }

  // ---------------------------------------------------------------- system settings
  const SYS = {
    0x000: ['General', 'Contrast'], 0x802: ['General', 'Global Set'], 0x803: ['General', 'Set Mode'], 0x804: ['General', 'GK Set'], 0x805: ['General', 'GK Connect'], 0x806: ['General', 'Pitch'], 0x807: ['General', 'Assign Hold'], 0x812: ['General', 'Mute'],
    0x81c: ['FC-300', 'Sys Ex Mode'], 0x81d: ['FC-300', 'Bank Change'], 0x824: ['General', 'System BPM'], 0x826: ['General', 'BPM Mode'], 0x1000: ['General', 'Quick Tuner'], 0x1001: ['General', 'D Beam Disable'],
    0x81e: ['V-LINK channels', 'MIDI A Channel'], 0x81f: ['V-LINK channels', 'MIDI B Channel'], 0x820: ['V-LINK channels', 'MIDI C Channel'], 0x105: ['Direct edit', 'Direct Edit'],
    0x4005: ['MIDI', 'MIDI In'], 0x4006: ['MIDI', 'RRC2 In'], 0x4007: ['MIDI', 'MIDI Out'], 0x4008: ['MIDI', 'RRC2 Out'], 0x4009: ['MIDI', 'MIDI Thru'], 0x400a: ['MIDI', 'RRC2 Thru'], 0x400b: ['MIDI', 'USB MIDI Out'], 0x400c: ['MIDI', 'USB MIDI In'], 0x400d: ['MIDI', 'MIDI Real-Time'], 0x400e: ['MIDI', 'RRC2 Real-Time'], 0x402f: [`${instrument} to MIDI`, 'Switch Mode'],
  };
  for (const p of system.all) {
    let place = SYS[p.sx];
    if (!place && p.sx >= 0x106 && p.sx < 0x114) { place = ['Direct edit', `Knob ${(p.sx - 0x106) / 2 + 1}`]; assignTarget(p, true); }
    if (!place && p.sx >= 0x80 && p.sx < 0x105) { // the controllers: switch, function, lowest and highest patch
      const k = (p.sx - 0x80) % 7, base = p.sx - k, fn = system.bySx.get(base + 1); place = [nice(fn.name).replace('Volume', 'volume').replace(/^GK s/, 'GK S'), ['Switch', 'Function', '', 'Lowest Patch', '', 'Highest Patch'][k]];
      if (k === 1) { asList(p); p.relayout = true; }
      if (k > 1) { patchList(p); showIf(p, (d) => /^PATCH SEL/.test(fn.options.find(([v]) => v === fn.read(d))?.[1] ?? '')); }
    }
    if (!place && /^DIR\.PATCH/.test(p.name)) { place = ['Direct patches', nice(p.name)]; patchList(p); }
    if (!place && p.sx >= 0x4017 && p.sx <= 0x402e) { place = ['Controller numbers sent', nice(p.name).replace('Volume', 'volume')]; asList(p); }
    if (!place && p.sx >= 0x4010 && p.sx <= 0x4016) place = [`${instrument} to MIDI`, p.sx === 0x4010 ? 'Switch' : nice(p.name)];
    if (!place && p.sx >= 0x4000 && p.sx <= 0x400f) place = ['MIDI', nice(p.name)];
    if (!place && /^(MAIN|SUB) (LEVEL|OUT)$|^USB|^(IN|OUT|D OUT) LEVEL$|^D OUT$|^OUTPUT MODE|^DRIVER|^MON/.test(p.name)) place = ['Outputs and USB', nice(p.name).replace(/^In Level/, 'USB In Level').replace(/^Out Level/, 'USB Out Level').replace('D Out', 'Digital Out').replace('Mon Cmd', 'Monitor Command')];
    if (!place) continue; // calibration values and what the unit keeps for itself
    Object.assign(p, { group: place[0], label: place[1], section: p.sx >= 0x80 && p.sx < 0x105 ? 'ctl' : /^(MIDI|Controller numbers|.* to MIDI|FC-300|V-LINK)/.test(place[0]) ? 'mid' : 'sys' });
    system.params.push(p);
  }
  for (const sx of [0x802, 0x804]) asList(system.bySx.get(sx), range(SETS, (i) => [i, `${sx === 0x802 ? 'Global' : 'GK'} set ${i + 1}`]));
  // the bytes a whole send leaves out: the calibration of this very unit, and what it keeps for itself
  const HELD = [[SYSTEM + 1, 6], [SYSTEM + 0x800, 2], [SYSTEM + 0x821, 1], [SYSTEM + 0x1002, 14], [SYSTEM + 0x1800, 80]];

  // ---------------------------------------------------------------- GK sets, global sets, program map
  for (const p of gk.all.slice(14)) {
    const s = /^(SENS )?(1st|2nd|3rd|4th|HiC|LowB|5th|6th)$/.exec(p.name);
    Object.assign(p, s ? { group: s[1] ? 'String sensitivity' : 'Pickup to bridge', label: s[2] } : { group: 'Pickup', label: nice(p.name) }); p.section = 'set';
    if (!s && p.format && /Scale/.test(p.label)) asList(p);
    gk.params.push(p);
  }
  for (const p of global.all.slice(16)) {
    const sx = p.sx, side = sx >= 0x13 && sx <= 0x1c ? 'Main' : sx >= 0x1d && sx <= 0x26 ? 'Sub' : null;
    const e = ['Switch', 'Low Gain', 'Low Mid Frequency', 'Low Mid Q', 'Low Mid Gain', 'High Mid Frequency', 'High Mid Q', 'High Mid Gain', 'High Gain', 'Total Gain'];
    Object.assign(p, { section: 'set', group: side ? `${side} EQ` : 'Total', label: side ? e[sx - (side === 'Main' ? 0x13 : 0x1d)] : { 0x10: 'Noise Suppressor', 0x11: 'Reverb', 0x12: 'Main Output Select', 0x27: 'Sub Out Level' }[sx] }); global.params.push(p);
  }
  for (const p of map.all) { const i = p.offset / 2; patchList(p); Object.assign(p, { section: `m${i >> 4}`, group: `Programs ${(i & ~7) + 1} to ${(i | 7) + 1}`, label: `Program ${i + 1}` }); map.params.push(p); }

  // ---------------------------------------------------------------- reading and writing
  const whole = (built, base) => (p) => (base === undefined ? built.rebase(p.address) : base + p.address - built.parts[0].address);
  const isUser = (a) => a >= USER && a < userAt(USERS);
  // VB-99: Treble and Bass of the E.BASS have a second place (no display shows it), and a new value there changes the first one. A send
  // writes the second place first, so the values of the first one stay.
  const SECOND = id === 'vb99' ? [0x1831, 0x1c31] : [];
  const before = (a, data) => { const o = (a - PATCH) % AREA; return (a >= PATCH && a < PATCH + AREA) || isUser(a) ? SECOND.filter((x) => x >= o + 1 && x + 1 < o + data.length).map((x) => [a - o + x, Array.from(data.slice(x - o, x - o + 2))]) : []; };
  const writeParts = (built, d, dev, base) => built.parts.flatMap((p) => { const a = whole(built, base)(p), x = Array.from(d.slice(p.offset, p.offset + p.size)); return [...before(a, x), [a, x]].map(([at, v]) => dt1(MODEL, dev, intToAddr(at), v)); });
  /** A DT1 without the held bytes: the pieces around them. */
  function withoutHeld(raw) {
    const p = parseDt1(Uint8Array.from(raw), MODEL); if (!p?.ok) return [raw];
    const a = addrToInt(p.addr), out = []; let run = [], at = a;
    p.data.forEach((b, i) => { if (HELD.some(([h, n]) => a + i >= h && a + i < h + n)) { if (run.length) out.push([at, run]); run = []; at = a + i + 1; } else run.push(b); });
    if (run.length) out.push([at, run]);
    return out.length === 1 && out[0][1].length === p.data.length ? [raw] : out.map(([x, d]) => dt1(MODEL, raw[2], intToAddr(x), d));
  }
  function lay(built, d, raw, base) {
    const p = parseDt1(raw, MODEL); if (!p?.ok) return false;
    const a = addrToInt(p.addr); let hit = false;
    for (const part of built.parts) { const k = a - whole(built, base)(part); for (let i = Math.max(0, -k); i < p.data.length && k + i < part.size; i++) { d[part.offset + k + i] = p.data[i]; hit = true; } }
    return hit;
  }
  const read = (api, a, size, opts) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size, opts);
  async function fetchParts(api, built, base) { const out = Uint8Array.from(built.first); for (const p of built.parts) out.set(await read(api, whole(built, base)(p), p.size), p.offset); return out; }

  const isPreset = (a) => a >= PRESET && a < presetAt(PRESETS);
  /** The memory an address belongs to and where that memory starts. */
  function place(a) {
    const set = (at, key, object, label) => { const i = Math.floor((a - at) / SETSTEP); return i >= 0 && i < SETS ? { object, base: at + i * SETSTEP, key: `${key}${i}`, label: `${label} ${i + 1}` } : null; };
    if (a >= CATS && a < CATS + 80) { const i = (a - CATS) >> 3; return { object: 'cat', base: CATS + 8 * i, key: `cat${i}`, label: `Category name ${i + 1}` }; }
    if (a >= MAPAT && a < MAPAT + 1024) { const i = (a - MAPAT) >> 8; return { object: 'map', base: MAPAT + 256 * i, key: `map${i}`, label: `Program map, bank ${i}` }; }
    if (a >= SYSTEM && a < MIDI + AREA) return { object: 'system', base: SYSTEM, key: 'sys', label: 'System' };
    if (a >= GLOBAL && a < GLOBAL + SETS * SETSTEP) return set(GLOBAL, 'global', 'global', 'Global set');
    if (a >= GK && a < GK + SETS * SETSTEP) return set(GK, 'gk', 'gk', 'GK set');
    if (a >= FAVORITES && a < FAVORITES + FAVPAGES * AREA) return { object: null, base: FAVORITES, key: 'fav', label: 'Favorites' };
    if (a >= FAVNAMES && a < FAVNAMES + 540 * 16) return { object: null, base: FAVNAMES, key: 'fav', label: 'Favorites' };
    if (a >= PATCH && a < PATCH + AREA) return { object: 'patch', base: PATCH, key: 'patch', label: 'Patch' };
    for (const [ok, at, k, t] of [[isUser(a), USER, 'u', 'User'], [isPreset(a), PRESET, 'p', 'Preset']]) if (ok) { const i = Math.floor((a - at) / AREA); return { object: 'patch', base: at + i * AREA, key: `${k}${i}`, label: `${t} patch ${num3(i + 1 + (k === 'p' ? USERS : 0))}`, ...(k === 'u' ? { user: i } : { preset: i }) }; }
    return null;
  }
  const fromSyx = (key) => (msgs) => {
    const built = BUILT[key], d = init(key); let base = null, hit = false;
    for (const m of msgs) { const p = parseDt1(m, MODEL), w = p?.ok && place(addrToInt(p.addr)); if (!w || w.object !== key || (base !== null && w.base !== base)) continue; if (lay(built, d, m, w.base)) { base = w.base; hit = true; } }
    return hit ? d : null;
  };
  const number = (data) => data[0] * 128 + data[1];
  const command = (ctx, a, n) => dt1(MODEL, ctx.deviceId, intToAddr(a), [n >> 7, n & 127]);
  /** Why a message of a file must not go to the unit, or null. */
  function skipOnSend(m) {
    const raw = Uint8Array.from(m); if (!own(raw) || (raw[6] !== 0x11 && raw[6] !== 0x12)) return null;
    const a = addrToInt(Array.from(raw.slice(7, 11))), names = a >= NAMES && a < NAMES + 400 * 16;
    if (raw[6] === 0x11) return place(a) || a === CURRENT || names ? null : `a request outside the ${N}'s known memory`;
    const p = parseDt1(raw, MODEL); if (!p?.ok) return 'a damaged message (checksum)';
    if (a === SELECT || a === WRITE) return p.data.length === 2 && number(p.data) < (a === SELECT ? USERS + PRESETS : USERS) ? null : 'a command with a wrong number';
    if (a >= COMMAND) return a === CURRENT || names ? `an answer of the ${N}` : 'a command that can change or empty memories'; // sent by the page's own buttons only
    const w = place(a), end = place(a + p.data.length - 1);
    if (!w || !end) return 'an address this editor does not know';
    return w.preset !== undefined ? 'the preset patches are read only' : null;
  }
  const tidySend = (msgs) => X.namesKept(msgs.filter((m) => !skipOnSend(m)).flatMap(withoutHeld).flatMap((m) => { const p = own(m) && m[6] === 0x12 ? parseDt1(Uint8Array.from(m), MODEL) : null; return p?.ok ? [...before(addrToInt(p.addr), p.data).map(([a, v]) => dt1(MODEL, m[2], intToAddr(a), v)), m] : [m]; }));
  function sendQuestion(msgs) {
    const n = new Set(); let fav = false, direct = false;
    for (const m of msgs) { const p = own(m) ? parseDt1(Uint8Array.from(m), MODEL) : null; if (!p?.ok) continue; const a = addrToInt(p.addr), w = place(a); if (a === WRITE) n.add(`u${number(p.data)}`); else if (w?.user !== undefined) { n.add(w.key); direct = true; } else if (w?.key === 'fav') { fav = true; direct = true; } }
    const what = [n.size ? (n.size === 1 ? 'a user patch' : `${n.size} user patches`) : null, fav ? 'favorites' : null].filter(Boolean).join(' and ');
    return what ? { text: `This replaces ${what} of the ${N}. The editor keeps a copy of what is there now.${direct ? ` The ${N} then loads its current patch again: store that one first if you changed it.` : ''}`, dumpFirst: n.size > 20 } : null;
  }

  // ---------------------------------------------------------------- names, slots
  const inName = { patch: 'INIT PATCH', gk: 'GK SET', global: 'GLOBAL', cat: 'USER' };
  const init = (key) => { const d = Uint8Array.from(BUILT[key].first); if (key in NAMED) byteName({ at: 0, length: NAMED[key] }).set(d, inName[key]); return d; };
  const nameField = (key, extra = {}) => ({ ...byteName({ at: 0, length: NAMED[key] }), chars: charRange(32, 125), group: 'Name', help: NAME_HELP, send: (d, ctx, before) => paramChanges(BUILT[key], range(NAMED[key], (i) => BUILT[key].params[i].key), d, ctx, before), ...extra });
  const slotNo = (bank, i) => bank * USERS + i;
  async function select(api, bank, i) {
    api.send([command(api.ctx, SELECT, slotNo(bank, i))]);
    for (const t0 = Date.now(); ;) {
      await sleep(api.g?.demo ? 0 : 150);
      const n = await read(api, CURRENT, 2, { timeout: 600, retries: 0 }).catch(() => null);
      if (n && number(n) === slotNo(bank, i)) return;
      if (api.g?.demo || Date.now() - t0 > 4000) throw new Error(`The ${N} did not load patch ${num3(slotNo(bank, i) + 1)}.`);
    }
  }
  const slots = {
    label: 'Patches', banks: () => [[0, 'User'], [1, 'Preset']], count: () => USERS, slotLabel: (bank, i) => num3(slotNo(bank, i) + 1), name: (d) => ascii(d, 0, 16),
    recall: (bank, i, ctx) => [command(ctx, SELECT, slotNo(bank, i))],
    play: async (api, bank, i) => { try { await select(api, bank, i); } catch (e) { api.toast(e.message, 'warn'); } },
    fetch: async (api, bank, i) => { await select(api, bank, i); return fetchParts(api, patch); },
    fetchName: async (api, bank, i) => ascii(await read(api, NAMES + 16 * slotNo(bank, i), 16), 0, 16),
    scanBank: async (api, bank, onName) => { for (let i = 0; i < USERS; i += 8) { const x = await read(api, NAMES + 16 * slotNo(bank, i), 128); for (let k = 0; k < 8; k++) onName(i + k, ascii(x, 16 * k, 16)); } },
    store: (_bank, i, ctx, d) => [...writeParts(patch, d, ctx.deviceId, PATCH), command(ctx, WRITE, i)],
    stored: async (api, _bank, i, d) => { await sleep(api.g?.demo ? 0 : 1000); const x = await fetchParts(api, patch, userAt(i)); return x.every((v, k) => v === d[k]); },
    writable: (bank) => bank === 0, autoNames: [0],
  };

  const X = vgParts({
    id, N, L, MODEL, patch, typeText, NAME_HELP, NOT_ON_DISPLAY, cosm: instrument === 'Bass' ? 'COSM bass' : 'COSM guitar', tune: instrument === 'Bass' ? 'Pitch shift' : 'Tuning', AREA, FAVORITES, FAVNAMES, PATCH, CURRENT, SELECT, COMMAND, USERS, WRITE,
    userAt, slotAt: (n) => (n < USERS ? userAt(n) : presetAt(n - USERS)), isUser, read, fetchParts, writeParts, select, before, patchLabel, valueOf: value, num3, ascii, initPatch: () => init('patch'),
    offsetOf: (sx) => { const p = patch.parts.find((x) => sx >= x.sx && sx < x.sx + x.size); return p && p.offset + sx - p.sx; },
  });

  // ---------------------------------------------------------------- simulator (demo mode, tests)
  function simulate() {
    const mem = new Map(), blocks = new Set(), base = new Map(); let current = 0, again = false; const writes = [];
    const put = (built, d, at) => { for (const p of built.parts) { const a = at + p.address - built.parts[0].address; blocks.add(a); for (let i = 0; i < p.size; i++) mem.set(a + i, d[p.offset + i]); } };
    const first = init('patch');
    put(system, system.first, SYSTEM);
    for (let i = 0; i < SETS; i++) { const g = init('gk'), t = init('global'); g[7] = t[7] = 32; g[8] = 65 + i; t[8] = 65 + i; put(gk, g, GK + i * SETSTEP); put(global, t, GLOBAL + i * SETSTEP); const c = init('cat'); [...` ${i + 1}`].forEach((ch, k) => { c[4 + k] = ch.charCodeAt(0); }); put(cat, c, CATS + 8 * i); }
    for (let k = 0; k < 4; k++) { const d = new Uint8Array(256); range(128, (i) => { const n = Math.min(399, k * 128 + i); d[2 * i] = n >> 7; d[2 * i + 1] = n & 127; }); put(map, d, MAPAT + 256 * k); }
    put(patch, first, PATCH);
    const back = (a) => { const o = (a - PATCH) % AREA; return patch.bySx.has(o) || base.has(o) ? base.get(o) : undefined; };
    for (const p of patch.parts) for (let i = 0; i < p.size; i++) base.set(p.sx + i, p.offset + i);
    const digits = (i) => num3(i + 1);
    const start = (n) => { const d = Uint8Array.from(first); if (n >= USERS) [...`PRESET ${digits(n)}`.padEnd(16)].forEach((c, i) => { d[i] = c.charCodeAt(0); }); return d; }; // our own: not the unit's presets
    const patchByte = (a) => { const w = place(a); if (!w || w.object !== 'patch' || a >= PATCH) return undefined; const o = back(a - w.base + PATCH); return o === undefined ? undefined : mem.get(a) ?? start(w.user ?? USERS + w.preset)[o]; };
    const favName = (i) => `FAVORITE ${String(Math.floor(i / X.TYPES) + 1).padStart(2, '0')} ****`; // our own
    const favByte = (a) => { if (a >= FAVNAMES && a < FAVNAMES + X.TYPES * X.SLOTS * 16) return favName((a - FAVNAMES) >> 4).charCodeAt((a - FAVNAMES) & 15); if (a < FAVORITES || a >= FAVORITES + FAVPAGES * AREA) return undefined; const o = base.get((a - FAVORITES) % AREA); return o === undefined ? undefined : first[o]; };
    const get = (a) => (a >= NAMES && a < NAMES + 6400 ? patchByte((((a - NAMES) >> 4) < USERS ? userAt((a - NAMES) >> 4) : presetAt(((a - NAMES) >> 4) - USERS)) + ((a - NAMES) & 15)) : a === CURRENT ? current >> 7 : a === CURRENT + 1 ? current & 127 : mem.get(a) ?? patchByte(a) ?? favByte(a));
    const slotAt = (n) => (n < USERS ? userAt(n) : presetAt(n - USERS)), each = (f) => { for (const [o] of base) f(o); };
    const load = (n) => { current = n; each((o) => mem.set(PATCH + o, get(slotAt(n) + o))); };
    const starts = new Set(patch.parts.map((p) => p.sx));
    const isStart = (a) => blocks.has(a) || (a >= USER && a < PATCH && starts.has((a - USER) % AREA)) || (a >= FAVORITES && a < FAVNAMES && starts.has((a - FAVORITES) % AREA));
    const bytesAt = (at) => { const d = new Uint8Array(patch.size); for (const [sx, o] of base) d[o] = get(at + sx); return d; };
    return {
      mem: { get }, current: () => current, writes: () => writes,
      handle(d) {
        if (d[0] !== 0xf0) { if ((d[0] & 0xf0) === 0xc0 && d[1] < 128) load(d[1]); return d[0] >= 0x80 ? [] : null; }
        if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return d[2] === 0x7f || d[2] === 0 ? [[0xf0, 0x7e, 0, 0x06, 0x02, 0x41, family, 0x02, 0, 0, 0, 1, 0, 0, 0xf7]] : [];
        if (!own(d)) return null;
        if (d[2] !== 0 && d[2] !== 0x7f) return [];
        const a = addrToInt(Array.from(d.slice(7, 11)));
        if (d[6] === 0x12) {
          const p = parseDt1(d, MODEL); if (!p?.ok) return [];
          if (a === SELECT) { if (number(p.data) < 400) load(number(p.data)); return []; }
          if (a === WRITE) { const n = number(p.data); if (n < USERS) { each((o) => mem.set(userAt(n) + o, mem.get(PATCH + o))); current = n; writes.push(n); } return []; }
          if (a === COMMAND + 3 * 128) { if (current < USERS && p.data.length === 1) { for (const [sx, o] of base) { const v = o < 16 ? 32 : first[o]; mem.set(userAt(current) + sx, v); mem.set(PATCH + sx, v); } } return []; }
          if (a === COMMAND + 4 * 128 * AREA) {
            const [f1, f0, s, , t1, t0, d, , kind] = p.data, from = f1 * 128 + f0, B = X.blocks.get(s), D = X.blocks.get(d); // as the OS: only into the patch that plays
            if (p.data.length !== 9 || t1 * 128 + t0 !== X.NOW || !B || !D || kind > 1 || (kind ? from !== X.NOW || B.other !== d : from !== X.NOW ? from >= 400 : s === d || !B.to.includes(d))) return [];
            const now = bytesAt(PATCH), z = X.moved(now, from === X.NOW ? now : bytesAt(slotAt(from)), s, d, kind === 1);
            for (const [sx, o] of base) mem.set(PATCH + sx, z[o]);
            return [];
          }
          if (isUser(a) || (a >= FAVORITES && a < FAVNAMES)) again = true;
          if (a < COMMAND && !isPreset(a)) p.data.forEach((b, i) => { if (get(a + i) !== undefined) mem.set(a + i, b); });
          return [];
        }
        if (d[6] !== 0x11) return [];
        if (again && a >= PATCH) { again = false; load(current); } // as the unit does some time after a write to its memory
        const size = addrToInt(Array.from(d.slice(11, 15))), out = [];
        for (let i = 0; i < size;) { const from = a + i, run = []; while (i < size && run.length < 240 && get(a + i) !== undefined && (!run.length || !isStart(a + i))) run.push(get(a + i++)); if (run.length) out.push(dt1(MODEL, 0, intToAddr(from), run)); else i++; }
        return out;
      },
    };
  }

  function describe(raw) {
    if (!own(raw)) return null;
    const a = addrToInt(Array.from(raw.slice(7, 11))), p = raw[6] === 0x12 ? parseDt1(raw, MODEL) : null;
    if (p) {
      if (a === SELECT && p.data.length === 2) return `${N} select patch ${num3(number(p.data) + 1)}`;
      if (a === WRITE && p.data.length === 2) return `${N} write the patch into user patch ${num3(number(p.data) + 1)}`;
      const w = place(a); return `${N} DT1 ${hex4(a)} (${p.data.length} bytes)${w ? `: ${w.label}` : a >= NAMES && a < NAMES + 6400 ? ': patch names' : a === CURRENT ? ': patch number' : ''}${p.ok ? '' : ' checksum error'}`;
    }
    return raw[6] === 0x11 ? `${N} RQ1 ${hex4(a)} size ${addrToInt(Array.from(raw.slice(11, 15)))}` : null;
  }
  /** A SysEx file split into the memories it holds (Branch Library). */
  function libraryItems(msgs) {
    const items = new Map();
    for (const m of msgs) {
      const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : null, w = (a !== null && place(a)) || { key: 'other', label: 'Other messages', object: null };
      if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
      const it = items.get(w.key); it.msgs.push(m);
      if (w.object in NAMED && a === w.base && p.data.length >= NAMED[w.object]) it.name = ascii(p.data, 0, NAMED[w.object]);
    }
    return [...items.values()];
  }

  // ---------------------------------------------------------------- the definition
  const TR = vgTranslator(patch, { id, N, L, typeText, init: () => init('patch') });
  const syx = (key, memory) => ({
    init: () => init(key), params: BUILT[key].params, size: BUILT[key].size,
    receive: (raw, data) => { const d = Uint8Array.from(data); return lay(BUILT[key], d, raw) ? d : null; },
    sendAll: { label: `Send to ${N}`, memory, build: (d, ctx) => writeParts(BUILT[key], d, ctx.deviceId).flatMap(withoutHeld) }, // 60 is RAM; the OS puts every other area into flash memory itself
    toSyx: (d, ctx) => writeParts(BUILT[key], d, ctx.deviceId).flat(), fromSyx: fromSyx(key), fetch: (api) => fetchParts(api, BUILT[key]),
  });
  const cards = (key, first = []) => [...new Set([...first, ...BUILT[key].params.map((p) => p.group)])].filter((g) => g !== 'Name' && BUILT[key].params.some((p) => p.group === g)).map((group) => ({ group }));
  const ask = (a, size) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(a), size), WHOLE = A('00 01 00 00');
  const nowDump = [{ label: 'Patch', bytes: ask(PATCH, WHOLE), entry: 'What plays now', group: 'What plays now' }];
  const settings = [{ label: 'System', bytes: ask(SYSTEM, WHOLE) }, { label: 'MIDI and program map', bytes: ask(MIDI, WHOLE) }, { label: 'Global sets', bytes: ask(GLOBAL, SETS * SETSTEP) }, { label: 'GK sets', bytes: ask(GK, SETS * SETSTEP) }].map((s) => ({ ...s, entry: 'Settings', group: 'Settings' }));
  const favorites = [...range(FAVPAGES, (i) => ({ label: `Favorites ${i + 1}`, bytes: ask(FAVORITES + i * AREA, WHOLE) })), { label: 'Favorite names', bytes: ask(FAVNAMES, (id === 'vg99' ? 540 : 500) * 16) }].map((s) => ({ ...s, entry: 'Favorites', group: 'Favorites' }));
  const PER = 20, userDump = range(USERS, (i) => { const f = Math.floor(i / PER) * PER, e = `User patches ${num3(f + 1)} to ${num3(f + PER)}`; return { label: `User patch ${num3(i + 1)}`, bytes: ask(userAt(i), WHOLE), entry: e, group: e }; });
  const setObject = (key, page, icon, label, note, count = SETS, names = (i) => `${label} ${i + 1}`) => ({
    key, page, icon, label, mainlib: false, ...syx(key, true), cols: 3, name: (d) => ascii(d, 0, NAMED[key]), nameField: nameField(key), note, layout: cards(key),
    target: { label, title: `The ${label} you edit`, options: () => range(count, (i) => [String(i), names(i)]), value: () => String(target[key]), set: (v) => { target[key] = Number(v); } },
  });
  const cosm = instrument === 'Bass' ? 'COSM bass' : 'COSM guitar', tune = instrument === 'Bass' ? 'Pitch shift' : 'Tuning';

  const def = {
    coverage: 'Edits patches, favorites, GK sets, global sets, system settings and the program map. Copies and exchanges parts of a patch. Reads, stores and backs up user patches and favorites. Checked with its own OS in an emulator, not on hardware.',
    unitSetup: setup,
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x00 },
    keyboard: false, // it plays from the strings only
    minGap: 20,
    gapAfter: (raw) => { if (!own(raw) || raw[6] !== 0x12) return 0; const a = addrToInt(Array.from(raw.slice(7, 11))); return a === WRITE ? 1500 : a === SELECT ? 300 : isUser(a) ? 60 : 0; },
    speedTest: { target: { object: 'patch', label: 'Patch' } },
    describe, simulate, libraryItems, skipOnSend, tidySend, sendQuestion, beforeWrite: X.beforeWrite,
    identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === family && raw[7] === 0x02,
    recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isOwn: own, isRequest: (raw) => own(raw) && raw[6] === 0x11,
    fullDump: [...settings, ...nowDump, ...favorites, ...userDump],
    objects: [
      {
        key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', autoLoad: true, ...syx('patch', false),
        setName: (d, name) => byteName({ at: 0, length: 16 }).set(d, name), toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
        sections: [
          ['patch', 'Common'], ['cosa', `${cosm} A`], ['cosb', `${cosm} B`], ['tunea', `${tune} A`], ['tuneb', `${tune} B`], ['poly', 'Poly FX'], ['fxa', 'Effects A'], ['moda', 'MOD A'], ['fxb', 'Effects B'], ['modb', 'MOD B'], ['mix', 'Mixer'],
          ['beam', 'D Beam, ribbon'], ['ctl', 'Controllers'], ['fc', 'FC-300'], ['as1', 'Assigns 1 to 8'], ['as2', 'Assigns 9 to 16'], ['send', 'MIDI sent'], ['link', 'V-LINK'], ['more', 'Other values'],
        ].map(([key, label]) => ({ key, label })),
        cols: 3, name: (d) => ascii(d, 0, 16), nameField: nameField('patch'), layout: cards('patch', ['Patch', 'Levels and outputs', 'Effect chain']),
        groupInfo: { [NOT_ON_DISPLAY]: { note: `The ${N} stores these values and shows them on no page.` } },
        note: `The patch you play now. Changes apply at once. Store puts it into a user patch of the ${N}.`, slots, actions: X.patchActions,
      },
      X.favorite,
      setObject('gk', 'GK sets', '◇', 'GK set', `How the ${N} reads the GK pickup of an instrument. The unit keeps each change by itself.`),
      setObject('global', 'Global sets', '◇', 'Global set', 'Output, EQ, noise suppressor and reverb of all patches. The unit keeps each change by itself.'),
      {
        key: 'map', page: 'Program map', icon: '⇄', label: 'Program map', mainlib: false, ...syx('map', true), cols: 4, namesFrom: ['patch'], sections: range(8, (i) => ({ key: `m${i}`, label: `Programs ${16 * i + 1} to ${16 * i + 16}` })), layout: cards('map'),
        target: { label: 'Bank', title: 'The bank select MSB whose programs you edit', options: () => range(4, (i) => [String(i), `Bank MSB ${i}`]), value: () => String(target.map), set: (v) => { target.map = Number(v); } },
        note: 'The patch each program change selects. It counts with RX PC Map on PROG (System page). The unit keeps each change by itself.',
      },
      setObject('cat', 'Category names', '◇', 'Category', 'The names of the ten user categories of patches, 8 characters each.', 10, (i) => `USER ${i + 1}`),
      {
        key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, ...syx('system', true), cols: 3, namesFrom: ['patch'],
        sections: [{ key: 'sys', label: 'System' }, { key: 'mid', label: 'MIDI' }, { key: 'ctl', label: 'Controllers' }], layout: cards('system'),
        note: 'The unit keeps each change by itself. A controller on ASSIGNABLE (PATCH) follows the settings of the patch.',
      },
    ],
    requests: [...settings, ...nowDump],
    templates: [],
  };
  const T = { X, fetchParts, BUILT, L, TARGETS, TARGET_LIST, kept, HELD, target, typeText, init, place, userAt, presetAt, writeParts, withoutHeld, skipOnSend, tidySend, select, PATCH, USER, PRESET, SELECT, WRITE, CURRENT, NAMES, GK, GLOBAL, SETSTEP, MAPAT, CATS, SYSTEM, MIDI, MODEL };
  return { def, T };
}
