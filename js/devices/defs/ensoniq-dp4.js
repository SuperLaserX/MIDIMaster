// Ensoniq DP/4 (1993 four-unit effects processor, OS v1.15): the editor from its OS and data EPROMs (see
// docs/devices/ensoniq-dp4.md). Every parameter is the OS's own parameter definition (ensoniq-dp4-fw.js, written by
// tools/ensoniq/dp4/dp4_fw.mjs): its label and unit are read off the page the OS draws for it, its value texts are
// the ones that page shows (ensoniq-dp4-render.js, checked against the OS for every value of every parameter by
// tools/ensoniq/dp4/check_render.mjs), and its messages are the ones the OS takes (ensoniq-dp4-common.js, checked in
// the emulator by tools/ensoniq/dp4/check_editor.mjs):
//   the edit buffer   four units (A-D), each running an algorithm (62 in the OS, 52 used by the factory presets), and
//                     the configuration (1-4 sources, the routings between the units, dry paths, bypass modes):
//                     a parameter change edits it live; Get reads it (edit buffer dump). The unit changes a unit's
//                     algorithm only by loading a preset (and OS 1.15 garbles a config type sent as a parameter), so
//                     Send writes the whole edit buffer as a Config preset into a RAM slot, with Config made the
//                     active unit by its button, which makes the unit load it
//   presets           Config, 1U, 2U and 4U presets, 50 in RAM (read and written) and 50 in ROM (the unit sends those
//                     only as a bank of 50)
//   system            the MIDI settings of each unit and of Config (the MIDI channels page), the 5 program change
//                     maps, controllers, footswitches, the 20 songs, options: each change live
// The unit answers every command and dump with an error message (00 = ACK); its handling takes up to seconds (a new
// page, a routing change, a preset load), so each message waits for it (gapAfter, measured in the emulator).

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import { renderPage, valueText } from './ensoniq-dp4-render.js';
import { FIRMWARE, ALGS, CONFIGS, SYSTEM, USED, TABLES } from './ensoniq-dp4-fw.js';
import { startUnit } from './ensoniq-dp-start.js';
import { needsUnit } from './unit-presets.js';
import * as M from './ensoniq-dp4-common.js';

const { ROM, TYPES, SIZE, SYS_SIZE, UNIT_AT, UNIT_SIZE, LETTERS, C, U } = M;
const FAMILY = 'ensoniq-dp4';
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const devOf = (ctx) => (ctx?.deviceId ?? 0) & 15;
const tidy = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const s8 = (x) => (x << 24) >> 24;
const pad = (n, k = 2) => String(n).padStart(k, '0');
const TWO_U = { 36: 37, 43: 44 }; // 2U algorithms: the first unit's and its partner's
const SECOND = new Set(Object.values(TWO_U));

/** What the editor knows of the unit: the algorithms its units run, its config type, the active unit, the RAM Config
 *  slot Send writes, the last parameter change (its unit and page: the next message's wait). */
const unit = { algs: null, type: null, active: null, target: 49, last: null, mapPage: false }; // mapPage: a map entry was sent last (the unit shows its map editor)

// ------------------------------------------------------------------ values as the display shows them
const sysOf = (ctx) => (ctx?.data?.system?.length === SYS_SIZE ? ctx.data.system : M.initSystem());
const textOf = (pd, raw, sys) => tidy(valueText(ROM, pd, raw, { sys: (o) => sys?.[o] ?? 0 }));
const withUnit = (t, unitText, pre) => {
  let s = pre ? `${pre}${t}` : t;
  if (unitText) s = /^[%:]/.test(unitText) ? `${s}${unitText}` : `${s} ${unitText}`;
  return s;
};
/** The raw values a parameter takes (the OS's knob steps, B033-B2F5). */
function rangeOf(pd) {
  const t = pd.t & 0xbf, lo = pd.a >> 8, hi = pd.a & 0xff;
  switch (t) {
    case 0x01: case 0x02: case 0x03: return { min: s8(lo), max: s8(hi), signed: true };
    case 0x04: case 0x15: case 0x11: return { min: 0, max: TABLES[pd.a].max };
    case 0x06: return { min: 0, max: pd.a, word: true };
    case 0x12: return { min: 100, max: pd.a, word: true };
    case 0x08: return { min: 0, max: 1 };
    case 0x0d: return { min: 0, max: 0x89 };
    case 0x0f: return { min: 0, max: 0x67 };
    default: return { min: lo, max: hi };
  }
}
const LISTED = new Set([0x04, 0x15, 0x11, 0x08, 0x0d, 0x0f, 0x13, 0x14, 0x10, 0x0e]);
const optCache = new Map();
/** [[value, text]] for a listed type (shared by every unit). */
function optionsOf(pd, unitText = '', pre = '') {
  const k = `${pd.t}/${pd.a}/${pd.f & 0x30}/${unitText}/${pre}`;
  if (!optCache.has(k)) {
    const r = rangeOf(pd);
    optCache.set(k, range(r.min, r.max).map((v) => [v, withUnit(textOf(pd, v & 0xff), unitText, pre)]));
  }
  return optCache.get(k);
}
/** A parameter of the OS's list as the editor's: range, texts, size. */
function shape(pd, unitText, pre) {
  const r = rangeOf(pd);
  const t = pd.t & 0xbf;
  const out = { size: r.word ? 2 : 1, min: r.min, max: r.max };
  if (r.signed) out.signed = true;
  if (LISTED.has(t)) out.options = optionsOf(pd, unitText, pre);
  else {
    out.format = (v) => withUnit(textOf(pd, r.word ? v : v & 0xff), unitText, pre);
    if (r.word) out.input = 'number';
  }
  return out;
}

// ------------------------------------------------------------------ units: an algorithm and its parameters
const LABEL = (a, n) => ALGS[a]?.labels[n] ?? ['', '', '', ''];
const shortLabel = (label, group) => (group && label.startsWith(`${group} `) && /^[A-Z0-9(]/.test(label.slice(group.length + 1)) ? label.slice(group.length + 1) : label);
/** The OS table's factory test algorithms (30 ESP SplashTest ... 61 MAC Test, by their names): in no preset and not
 *  offered; one that a preset or dump holds is shown and kept, and a send that holds one asks first. */
const TEST_ALGS = new Set([...ALGS.keys()].filter((a) => /test|tst/i.test(M.algName(a))));
/** In the OS table, in no factory preset, not a test (18 Inv.Compressor, 56 Ring Modulator, 57 Octave Divider): the
 *  SysEx algorithm parameter takes them (emulator); on the panel only a preset that holds one reaches them. */
const NO_PRESET = [...ALGS.keys()].filter((a) => !USED.includes(a) && !TEST_ALGS.has(a));
const algText = (a) => `${M.algName(a)}${NO_PRESET.includes(a) ? ' (no factory preset)' : TEST_ALGS.has(a) ? ' (factory test)' : ''}`;
const algOptions = (list) => list.map((a) => [a, algText(a)]);
const OFFERED_1U = [...USED, ...NO_PRESET].sort((x, y) => x - y).filter((a) => !TWO_U[a] && !SECOND.has(a));
const OFFERED_2U = [...OFFERED_1U, ...Object.keys(TWO_U).map(Number)].sort((x, y) => x - y);
/** Where algorithm a starts in a unit block (34 bytes): neutral values (seed: a little away, for the demo unit). An
 *  algorithm without a place of its own among the presets has the parameter list of another, and starts like it. */
const starts = new Map();
export function algDefaults(a, seed = null) {
  const make = () => startUnit({ a, list: M.algList(a), label: (n) => LABEL(a, n).filter(Boolean).join(' '), rangeOf, textOf, isMeter: M.isMeter, isWord: M.isWord, seed });
  if (seed !== null) return make();
  if (!starts.has(a)) starts.set(a, make());
  return starts.get(a).slice();
}
/** The factory test algorithms preset d (type t: 0-2 1U/2U/4U, 3 Config / edit buffer) holds. */
const testsIn = (d, t) => UNIT_AT[t].map((o) => d[o]).filter((a) => TEST_ALGS.has(a));
/** The warning before a send that holds test algorithms, or ''. */
const testWarning = (algs) => {
  const names = [...new Set(algs)].map((a) => M.algName(a));
  return names.length ? `It holds the factory test algorithm${names.length > 1 ? 's' : ''} ${names.join(', ')}, which may put a test signal on the outputs. ` : '';
};
/** Branch Library and Head Library sends (def.sendQuestion): a dump that holds a test algorithm asks first. */
function sendQuestion(msgs) {
  const found = [];
  for (const raw of msgs) {
    const x = M.parse(raw);
    if (x?.kind === 'preset' || x?.kind === 'edit') found.push(...testsIn(x.data, x.kind === 'edit' ? 3 : x.t));
    else if (x?.kind === 'bank') for (let n = 0; n < M.BANK; n++) found.push(...testsIn(x.data.subarray(SIZE[x.t] * n, SIZE[x.t] * (n + 1)), x.t));
  }
  return found.length ? { title: 'Factory test algorithm', text: `${testWarning(found)}Send it to the DP/4?`, ok: 'Send' } : null;
}
/** The mod destination's choices: Off, then the algorithm's parameters by number. */
function destOptions(a, max) {
  const n = Math.min(max, (ALGS[a]?.list.length ?? 1) - 1);
  return [[0, 'Off'], ...range(1, n).map((k) => [k, `${pad(k, 3)} ${LABEL(a, k)[0]}`])];
}
/** A modulation source's choices: Off, Cntrl-1..8, each with what the controller is assigned to (system data). */
function srcOptions(pd, sys) {
  const T = TABLES[pd.a];
  return range(0, T.max).map((v) => {
    const t = tidy(T.text.slice(v * T.size, (v + 1) * T.size));
    if (!v) return [v, t];
    const cp = ROM.system[37 + v - 1];
    const what = tidy(renderPage(ROM, ROM.system, 37 + v - 1, (o) => sys[o] ?? 0).lines[1]);
    return [v, `${t} (${what || textOf(cp, sys[cp.o], sys)})`];
  });
}

/**
 * The parameters of one unit block: its algorithm, then every algorithm's parameters (shown for the algorithm the
 * block holds). o: {prefix, base, section, card, u (0-3: sent live as unit u; null: not live), partner (the other
 * unit of a 2U pair: {base, first} when this block may hold a 2U algorithm's first half, {base, second} for its
 * second), routing (the pair's routing byte), twoU(d) -> bool (2U algorithms allowed now)}.
 */
function unitParams(o) {
  const out = [];
  const holds = (d) => d[o.base];
  out.push({
    key: `${o.prefix}alg`, label: 'Algorithm', group: o.card, section: o.section, offset: o.base, u: o.u, n: 0, isAlg: true,
    options: algOptions(o.partner?.first ? OFFERED_2U : OFFERED_1U),
    dynamic: (d) => {
      const now = holds(d);
      if (o.partner?.second && TWO_U[d[o.partner.base]]) return { options: [[now, M.algName(now)]], help: 'The second half of the 2U algorithm of the unit before: it changes with that one' };
      const list = o.partner?.first && o.twoU?.(d) !== false ? OFFERED_2U : OFFERED_1U;
      return { options: algOptions(list.includes(now) ? list : [...list, now].sort((x, y) => x - y)), help: TEST_ALGS.has(now) ? `${ALG_HELP} ${M.algName(now)} is a factory test (not offered): it may put a test signal on the outputs.` : ALG_HELP };
    },
    set: (d, v) => setAlgorithm(d, o, v),
    help: ALG_HELP,
  });
  for (const [a, A] of ALGS.entries()) {
    const list = M.algList(a);
    for (let n = 1; n < list.length; n++) {
      const pd = list[n];
      if (M.isMeter(pd)) continue;
      const [label, unitText, pre, group] = LABEL(a, n);
      const card = group || o.card;
      const p = {
        key: `${o.prefix}${a}_${n}`, label: shortLabel(label, group) || label, group: card, section: o.section,
        offset: o.base + pd.o, u: o.u, n, a, ...shape(pd, unitText, pre),
        help: `${label}${unitText ? ` (${unitText})` : ''}: parameter ${n} of ${M.algName(a)}`,
      };
      const t = pd.t & 0xbf;
      // the 3.3 sec DDL's loop (bank 9 3B02h: the OS reads the loop's length from the unit's DSP)
      if (t === 0x15 && pd.a === 0xdc1f) p.help = `${label}: Loop/Record records the loop, Loop/Replay plays it (with no loop recorded the DP/4 sets Loop/Muted)`;
      if (t === 0x14) {
        p.options = destOptions(a, pd.a & 0xff);
        p.max = p.options[p.options.length - 1][0];
        p.help = `${label}: the parameter ${label.startsWith('Mod1') ? 'Mod1' : 'Mod2'} moves (Off, or its number)`;
      }
      if (t === 0x11) {
        p.options = srcOptions(pd, M.initSystem());
        p.dynamic = (d, ctx) => (holds(d) !== a ? { hidden: true } : { options: srcOptions(pd, sysOf(ctx)) });
      } else p.dynamic = (d) => (holds(d) !== a ? { hidden: true } : {});
      out.push(p);
    }
  }
  return out;
}

const ALG_HELP = 'The algorithm this unit runs. A new one starts with neutral settings; the DP/4 takes it with Send (a preset load). Inv.Compressor, Ring Modulator and Octave Divider are in no factory preset: on the panel only a preset that holds one reaches them, and they start like the algorithm with the same parameters. Inv.Compressor has only Mix, Volume and Mod.';
/** Algorithm v into a unit block: its defaults (the mix and volume kept); a 2U algorithm fills its partner too. */
function setAlgorithm(d, o, v) {
  const was = d[o.base];
  if (was === v) return;
  const keep = [d[o.base + U.volume], d[o.base + U.mix]];
  if (TWO_U[v] && o.partner?.first) {
    d.set(algDefaults(v), o.base);
    d.set(algDefaults(TWO_U[v]), o.partner.base);
    if (o.routing !== undefined) { d[o.routing] = 6; d[o.routing + 1] = 0; } // Not Available: the pair's own routing goes
    return;
  }
  d.set(algDefaults(v), o.base);
  if (!SECOND.has(v)) { d[o.base + U.volume] = keep[0]; d[o.base + U.mix] = keep[1]; }
  // leaving a 2U algorithm: its partner runs No Effect, the pair in series
  if (TWO_U[was] && o.partner?.first) {
    d.set(algDefaults(0), o.partner.base);
    if (o.routing !== undefined) { d[o.routing] = 0; d[o.routing + 1] = 0; }
  }
}

// ------------------------------------------------------------------ routing and configuration
const cfgList = (k) => M.configList(k);
const cfgLabel = (k, n) => CONFIGS[k]?.labels[n] ?? ['', '', '', ''];
/** The dry / feedback label of a pair by its routing (the OS's RAM label at 502Dh / 5031h, bank 9 39BAh). */
const dryLabel = (pair, routing) => tidy(ROM.texts.dry[pair][routing === 0 ? 0 : routing === 2 || routing === 3 ? 1 : 2]);
/** A pair's unit routing (the OS tables D85Dh AB, D861h CD): serial, parallel, feedback1, feedback2, then two entries
 *  the page never shows ("cant see this": the OS stores 3 and 6 for them) and Not Available, the routing of a pair that
 *  runs a 2U algorithm. Offered: the first four, or Not Available alone while the pair runs a 2U algorithm. From
 *  parallel to feedback1 the OS sets the pair's dry / feedback amount to 0 (the byte after it), as the editor does. */
const ROUTING_TABLES = new Set([0xd85d, 0xd861]);
export const isRouting = (pd) => (pd.t & 0xbf) === 0x15 && ROUTING_TABLES.has(pd.a);
export const routingSet = (d, at, v) => { if (d[at] === 1 && v === 2) d[at + 1] = 0; d[at] = v; };
function pairRouting(p, at) {
  const all = p.options;
  const usual = all.filter(([v]) => v <= 3);
  const na = all.filter(([v]) => v === 6);
  const first = at === C.abRouting ? UNIT_AT[3][0] : UNIT_AT[3][2];
  p.options = usual;
  p.set = (d, v) => routingSet(d, at, v);
  p.help = `${p.help}: serial, parallel or one of the feedback paths (Not Available while the pair runs a 2U algorithm)`;
  return (d) => (TWO_U[d[first]] ? { options: na } : d[at] === 6 ? { options: [...usual, ...na] } : {});
}
/** A new config type into a Config preset / the edit buffer: each byte its pages show kept when in range (else its
 *  first value); a 2U algorithm the type does not run (A+B: 1 and 2 sources; C+D: 1-3 sources) taken out of its pair
 *  (both units No Effect, the pair in series). */
function setConfigType(d, base, v) {
  d[base + C.type] = v;
  for (const pd of cfgList(v).slice(1)) {
    if (pd.o >= 163) continue;
    const r = rangeOf(pd);
    const x = r.signed ? s8(d[base + pd.o]) : d[base + pd.o];
    if (x < r.min || x > r.max) d[base + pd.o] = r.min & 0xff;
  }
  for (const i of [0, 2]) {
    const at = base + UNIT_AT[3][i];
    if (TWO_U[d[at]] && !twoUOk(d, i)) setAlgorithm(d, { base: at, partner: { base: base + UNIT_AT[3][i + 1], first: true }, routing: base + (i ? C.cdRouting : C.abRouting) }, 0);
  }
}
/** The configuration's parameters (each config type's list; the bypass modes live in the status byte). */
function configParams(o) {
  const out = [];
  const typeOf = (d) => d[o.base + C.type];
  const T = TABLES[cfgList(0)[0].a];
  out.push({
    key: `${o.prefix}type`, label: 'Config', group: 'Configuration', section: o.section, offset: o.base + C.type, cfgN: 0, sendOnly: true,
    options: range(0, T.max).map((v) => [v, tidy(T.text.slice(v * T.size, (v + 1) * T.size)).replace(/ Config /, ': ')]),
    set: (d, v) => setConfigType(d, o.base, v),
    help: 'The input configuration: how many sources, and which units each feeds. The DP/4 takes a new one with Send (a preset load: OS 1.15 garbles one sent as a parameter)',
  });
  for (let k = 0; k < 4; k++) {
    const list = cfgList(k);
    for (let n = 1; n < list.length; n++) {
      const pd = list[n];
      const [label] = cfgLabel(k, n);
      const key = `${o.prefix}c${k}_${n}`;
      if (pd.o >= 163) {
        const u = pd.o - 163;
        out.push({
          key, label: `${LETTERS[u]} bypass mode`, group: 'Bypass', section: o.section, offset: o.base + C.status, shift: 2 * u + 1, bits: 1, cfgN: n,
          options: [[0, 'b (bypass: dry)'], [1, 'k (kill)']],
          dynamic: (d) => (typeOf(d) !== k ? { hidden: true } : {}),
          help: `${label}: what bypassing unit ${LETTERS[u]} does: b passes the dry signal, k passes nothing`,
        });
        continue;
      }
      const p = { key, label, group: 'Routing', section: o.section, offset: o.base + pd.o, cfgN: n, ...shape(pd, '', ''), help: label };
      if (pd.ram !== undefined) {
        const pair = pd.ram === 0x502d ? 0 : 1;
        const rAt = o.base + (pair ? C.cdRouting : C.abRouting);
        p.label = dryLabel(pair, 0);
        p.dynamic = (d) => (typeOf(d) !== k ? { hidden: true } : { label: dryLabel(pair, d[rAt]) });
        p.help = `The ${pair ? 'CD' : 'AB'} pair's dry path or feedback amount (its name follows the pair's routing)`;
      } else if (isRouting(pd)) {
        const dyn = pairRouting(p, o.base + pd.o);
        p.dynamic = (d) => (typeOf(d) !== k ? { hidden: true } : dyn(d));
      } else p.dynamic = (d) => (typeOf(d) !== k ? { hidden: true } : {});
      out.push(p);
    }
  }
  return out;
}

// ------------------------------------------------------------------ the objects' parameters
/** A preset's units: (base, letter, partner...) for type t. */
function presetUnits(t, prefix, sectioned, live, twoU) {
  const at = UNIT_AT[t];
  return at.flatMap((base, i) => {
    const pairFirst = (t === 1 || t >= 2) && i % 2 === 0 && at.length > 1;
    const pairSecond = at.length > 1 && i % 2 === 1;
    return unitParams({
      prefix: `${prefix}${LETTERS[i]}`, base, section: sectioned ? LETTERS[i] : undefined, card: at.length > 1 ? `Unit ${LETTERS[i]}` : 'Unit',
      u: live ? i : null,
      partner: pairFirst ? { base: at[i + 1], first: true } : pairSecond ? { base: at[i - 1], second: true } : null,
      routing: pairFirst ? (i === 0 ? C.abRouting : C.cdRouting) : undefined,
      twoU: twoU ? (d) => twoU(d, i) : undefined,
    });
  });
}
// 2U algorithms by config type: A+B in the one and two source configs, C+D in those and the three source one
const twoUOk = (d, i) => (i === 0 ? d[C.type] <= 1 : d[C.type] <= 2);
const editParams = [...configParams({ prefix: '', base: 0, section: 'config' }), ...configBypassParams(), ...presetUnits(3, '', true, true, twoUOk)];
function configBypassParams() {
  return LETTERS.map((l, u) => ({
    key: `bypass${l}`, label: `${l} bypassed`, group: 'Bypass', section: 'config', offset: C.status, shift: 2 * u, bits: 1, sendOnly: true,
    options: [[0, 'No'], [1, 'Yes']],
    help: `Whether unit ${l} is bypassed when this preset is loaded (the status byte of a Config preset; the unit's bypass controller switches it, so Send sends it)`,
  }));
}
// 4U and 2U presets: the routing of their pairs (One Source config's pages)
const routingParams = (t) => {
  const list = cfgList(0);
  const want = t === 2 ? [C.abcd, C.abRouting, C.cdRouting, C.abDry, C.cdDry] : [C.abRouting, C.abDry];
  return want.map((off) => {
    const n = list.findIndex((pd) => pd.o === off);
    const pd = list[n];
    const p = { key: `r${off}`, label: cfgLabel(0, n)[0], group: 'Routing', section: 'routing', offset: off, ...shape(pd, '', ''), help: cfgLabel(0, n)[0] };
    if (pd.ram !== undefined) {
      const pair = pd.ram === 0x502d ? 0 : 1;
      p.label = dryLabel(pair, 0);
      p.dynamic = (d) => ({ label: dryLabel(pair, d[pair ? C.cdRouting : C.abRouting]) });
    } else if (isRouting(pd)) p.dynamic = pairRouting(p, off);
    return p;
  });
};

// ------------------------------------------------------------------ system
const SYS = SYSTEM.list.map((i, n) => ({ pd: ROM.system[n], label: SYSTEM.labels[n][0] }));
const PART_OF = (n) => (n < 35 ? Math.floor(n / 7) : null); // 0-3 A-D, 4 Config
const PARTS = ['A', 'B', 'C', 'D', 'Config'];
const MAP_PC = (m) => 4 + 7 * m; // the map editor's program change number
const MAP_SEL = (m) => 5 + 7 * m; // ... and the preset it selects (written into the map)
const MAP_AT = (m) => 36 + 128 * m;
const SONG = { song: 47, step: 48, value: 49, at: 706, count: 20, steps: 5 };
const PART_LABELS = ['Chan', 'MIDI is', 'Program Changes', 'Program Change Map', null, null, 'Bypass'];
/** The Config map's choices: "Selects Preset05" and the preset's name where it is known. */
function configMapOptions(sys, ctx) {
  const base = optionsOf(ROM.system[5]);
  return base.map(([v, t]) => {
    if (v >= 100) return [v, t];
    const nm = v < 50 ? ctx?.names?.edit?.get?.(`0:${v}`) : M.romName(3, v - 50, !!sys?.[1308]);
    return [v, nm && String(nm).trim() ? `${t} ${String(nm).trim()}` : t];
  });
}
function systemParams() {
  const out = [];
  for (const [n, { pd, label }] of SYS.entries()) {
    if (M.isMeter(pd)) continue;
    const part = PART_OF(n);
    if (part !== null && (n % 7 === 4 || n % 7 === 5)) continue; // the map editor: the maps below
    if (n >= SONG.song && n <= SONG.value) continue; // the song editor: the songs below
    const p = { key: `s${n}`, label, sn: n, offset: pd.o, ...shape(pd, '', ''), help: label };
    if (part !== null) {
      p.section = `part${part}`;
      p.label = PART_LABELS[n % 7];
      p.group = part < 4 ? `Unit ${PARTS[part]} MIDI` : 'Config MIDI';
      p.help = `${label} (system parameter ${n})`;
    } else if (n <= 46) { p.section = 'controllers'; p.group = n <= 36 ? 'Control channel' : n <= 44 ? 'DP4 controllers' : 'Footswitches'; }
    else { p.section = 'options'; p.group = n <= 51 ? 'SysEx' : 'Options'; }
    if ((pd.t & 0xbf) === 0x0d) { p.offOnlyByDump = true; p.help = `${p.help}. Turned Off goes to the DP/4 in a system dump (about 4 s)`; }
    out.push(p);
  }
  const mapPd = ROM.system[5];
  for (let m = 0; m < 5; m++) {
    for (let i = 0; i < 128; i++) {
      const lo = i - (i % 16);
      out.push({
        key: `map${m}_${i}`, label: `Prog Change ${pad(i + 1, 3)}`, section: `part${m}`, group: `Program change map ${lo + 1}-${lo + 16}`,
        offset: MAP_AT(m) + i, map: m, pcn: i, ...shape(mapPd, '', ''),
        help: `Program change ${i + 1} on ${m < 4 ? `unit ${PARTS[m]}'s` : 'the Config'} channel selects this (with its map On)`,
        // the Config map selects Config presets: their names (RAM as read, ROM from the EPROM)
        ...(m === 4 ? { dynamic: (d, ctx) => ({ options: configMapOptions(d, ctx) }) } : {}),
      });
    }
  }
  const songPd = ROM.system[SONG.value];
  for (let s = 0; s < SONG.count; s++) {
    for (let k = 0; k < SONG.steps; k++) {
      const off = SONG.at + 5 * s + k;
      out.push({
        key: `song${s}_${k}`, label: `Step${pad(k + 1)}`, section: 'songs', group: `Song ${pad(s + 1)}`, offset: off, song: s, step: k, ...shape(songPd, '', ''),
        // GotoStep1 fills the steps after it, and (OS 1.15) one byte more: the next song's first step
        set: (d, v) => { d[off] = v; if (v === 100) for (let j = k + 1; j <= SONG.steps; j++) d[SONG.at + 5 * s + j] = 100; },
        help: `Song ${s + 1}, step ${k + 1}: the preset it calls up (GotoStep1 sets this step and the rest; the DP/4 also sets the next song's first step)`,
      });
    }
  }
  // the editors' last positions and the OS version: kept in the dump, not edited
  const pos = [[26, 'A map editor PC', 0], [27, 'B map editor PC', 0], [28, 'C map editor PC', 0], [29, 'D map editor PC', 0], [30, 'Config map editor PC', 0],
    [31, 'A map editor preset', 1], [32, 'B map editor preset', 1], [33, 'C map editor preset', 1], [34, 'D map editor preset', 1], [35, 'Config map editor preset', 1],
    [703, 'Song editor song', 2], [704, 'Song editor step', 3], [705, 'Song editor preset', 4]];
  const posPd = [ROM.system[4], ROM.system[5], ROM.system[47], ROM.system[48], ROM.system[49]];
  for (const [off, label, k] of pos) out.push({ key: `pos${off}`, label, section: 'options', group: 'Last used (read only)', offset: off, readOnly: true, ...shape(posPd[k], '', ''), help: 'Where the panel\'s map or song editor was left: in the dump, not edited here' });
  out.push({ key: 'os', label: 'OS version', section: 'options', group: 'Last used (read only)', offset: 0, size: 2, readOnly: true, format: (v) => `${v >> 8}.${pad(v & 0xff)}`, help: 'The OS version that sent the system dump' });
  return out;
}
const sysParams = systemParams();

// ------------------------------------------------------------------ demo mode: the unit as its OS acts
const ack = (dev, code = 0) => [0xf0, 0x0f, 0x40, 0x00, dev, 0x02, code, 0xf7];
/** Parameter change n of group `u` into an edit buffer / system copy, as the OS keeps it: null when illegal. */
export function applyParam(st, u, n, v) {
  if (u <= 3) {
    const base = UNIT_AT[3][u];
    const list = M.algList(st.edit[base]);
    const pd = list[n];
    if (!pd || M.isMeter(pd) || n === 0) return n === 0 && v <= 61 ? true : null; // param 0: the OS takes 0-61 but loads nothing
    const r = rangeOf(pd);
    const x = r.signed ? s8(v & 0xff) : v;
    if ((pd.t & 0xbf) === 0x14 && x > (pd.a & 0xff)) return null;
    if (x < r.min || x > r.max) return null;
    if (r.word) { st.edit[base + pd.o] = (v >> 8) & 0xff; st.edit[base + pd.o + 1] = v & 0xff; } else st.edit[base + pd.o] = v & 0xff;
    if ((pd.t & 0xbf) === 0x15 && pd.a === 0xdc1f && v === 3) st.edit[base + pd.o] = 1; // Loop/Replay, no loop recorded: Loop/Muted
    return true;
  }
  if (u === 4) {
    const list = cfgList(st.edit[C.type]);
    const pd = list[n];
    if (!pd) return null;
    const r = rangeOf(pd);
    if (v < r.min || v > r.max) return null;
    if (pd.o >= 163) { const b = 2 * (pd.o - 163) + 1; st.edit[C.status] = (st.edit[C.status] & ~(1 << b)) | (v << b); return true; }
    if (isRouting(pd)) routingSet(st.edit, pd.o, v);
    else st.edit[pd.o] = v;
    return true;
  }
  if (u === 5) {
    const pd = ROM.system[n];
    if (!pd || M.isMeter(pd)) return null;
    const r = rangeOf(pd);
    if (v < r.min || v > r.max || ((pd.t & 0xbf) === 0x0d && v > 0x88)) return null;
    st.system[pd.o] = v;
    const part = PART_OF(n);
    if (part !== null && n % 7 === 4) st.system[pd.o + 5] = st.system[MAP_AT(part) + v]; // the map editor shows the entry
    if (part !== null && n % 7 === 5) st.system[MAP_AT(part) + st.system[ROM.system[MAP_PC(part)].o]] = v;
    if (n === SONG.value) {
      const at = SONG.at + 5 * st.system[703] + st.system[704];
      st.system[at] = v;
      if (v === 100) for (let j = st.system[704] + 1; j <= SONG.steps; j++) st.system[SONG.at + 5 * st.system[703] + j] = 100;
    }
    return true;
  }
  return null;
}
/** Can a preset of type t be loaded with this active unit and config type (the DP/4+ specification's table)? */
export function autoLoads(t, active, type) {
  if (t === 3) return active === 4;
  if (active > 3) return false;
  if (t === 2) return type === 0;
  if (t === 1) return type === 1 || (type === 2 && active >= 2);
  return type === 3 || (type === 2 && active <= 1);
}
export function loadPreset(st, t, d) {
  if (t === 3) { st.edit.set(d.subarray(0, SIZE[3])); st.edit[0] = 0; st.edit.fill(0, 1, 17); return; }
  if (t === 2) { for (const [i, o] of UNIT_AT[2].entries()) st.edit.set(d.subarray(o, o + UNIT_SIZE), UNIT_AT[3][i]); for (const o of [C.abRouting, C.abDry, C.cdRouting, C.cdDry, C.abcd]) st.edit[o] = d[o]; return; }
  if (t === 1) { const first = st.active >= 2 ? 2 : 0; st.edit.set(d.subarray(17, 17 + UNIT_SIZE), UNIT_AT[3][first]); st.edit.set(d.subarray(51, 51 + UNIT_SIZE), UNIT_AT[3][first + 1]); st.edit[first ? C.cdRouting : C.abRouting] = d[85]; st.edit[first ? C.cdDry : C.abDry] = d[86]; return; }
  st.edit.set(d.subarray(17, 17 + UNIT_SIZE), UNIT_AT[3][st.active]);
}
export function simulate(o = {}) {
  const st = {
    dev: o.dev ?? 0, system: M.initSystem(), edit: M.initEdit(), active: 4, mapPage: null,
    ram: [0, 1, 2, 3].map((t) => M.romBank(t, true)), // a cold start sets the RAM up from the alternate ROM presets
  };
  st.system[15] = st.dev;
  const presetOf = (t, n) => st.ram[t].subarray(SIZE[t] * n, SIZE[t] * (n + 1));
  const chanOf = (part) => st.system[2 + 2 * part];
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 0x06 && b[4] === 0x01) return [[0xf0, 0x7e, st.dev, 0x06, 0x02, 0x0f, 0x40, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x0f, 0xf7]];
      if ((b[0] & 0xf0) === 0xc0) {
        const ch = b[0] & 15;
        if (st.system[676] && st.system[11] && st.system[20] && chanOf(4) === ch) {
          if (st.mapPage !== null) { // the map editor on the display: the program change picks its entry
            st.system[ROM.system[MAP_PC(st.mapPage)].o] = b[1];
            st.system[ROM.system[MAP_SEL(st.mapPage)].o] = st.system[MAP_AT(st.mapPage) + b[1]];
            return [];
          }
          const n = st.system[25] ? st.system[MAP_AT(4) + b[1]] : b[1];
          if (n < 100) { st.active = 4; loadPreset(st, 3, n < 50 ? presetOf(3, n) : M.romPreset(3, n - 50, !!st.system[1308])); }
        }
        return [];
      }
      const x = M.parse(b);
      if (!x || x.dev !== (st.system[15] & 15) || !st.system[14]) return [];
      const dev = x.dev;
      if (x.kind === 'param') {
        if (x.unit > 5) return [ack(dev, 6)];
        const ok = applyParam(st, x.unit, x.n, x.v);
        if (ok === null) return [ack(dev, 7)];
        st.active = x.unit <= 4 ? x.unit : st.active;
        st.mapPage = x.unit === 5 && PART_OF(x.n) !== null && [4, 5].includes(x.n % 7) ? PART_OF(x.n) : null;
        return [ack(dev, 0)];
      }
      if (x.kind === 'button' && x.n <= 4) { st.active = x.n; st.mapPage = null; return [ack(dev, 0)]; } // the unit buttons and Config
      if (x.kind === 'button' || x.kind === 'knob') return [ack(dev, 0)];
      if (x.kind === 'request') {
        if (x.what === 'preset') return x.n < 50 ? [M.presetDump(dev, x.t, x.n, presetOf(x.t, x.n))] : [ack(dev, 6)];
        if (x.what === 'bank') return [M.bankDump(dev, x.t, x.select === 0 ? st.ram[x.t] : M.romBank(x.t, x.select === 2))];
        if (x.what === 'system') return [M.systemDump(dev, st.system)];
        if (x.what === 'edit') return [M.editDump(dev, st.active, st.edit)];
        return [];
      }
      if (x.kind === 'preset') {
        if (x.n >= 50) return [ack(dev, 6)];
        st.ram[x.t].set(x.data, SIZE[x.t] * x.n);
        if (!autoLoads(x.t, st.active, st.edit[C.type])) return [ack(dev, 10)];
        loadPreset(st, x.t, x.data);
        return [ack(dev, 0)];
      }
      if (x.kind === 'bank') { st.ram[x.t].set(x.data); return [ack(dev, 0)]; }
      if (x.kind === 'system') { st.system.set(x.data); return [ack(dev, 0)]; }
      return [];
    },
  };
}

// ------------------------------------------------------------------ pacing
/** The pause after a message (def.gapAfter): its time on the wire and the time the OS takes it, measured in the
 *  emulator (tools/ensoniq/dp4/check_editor.mjs): the same parameter again 11 ms, another parameter of the unit up to
 *  115 ms, another unit 320 ms (450 after a load), a configuration parameter 450-910 ms, a system parameter 80-120 ms,
 *  a config select seconds; a preset dump 1.7 s when only saved, 2.4 s loaded (then 0.3 s more before the next
 *  message); a bank dump 1.6 s after its last byte, a system dump 3.3 s. A message that comes too soon is refused (error 03) and the unit then shows the error for a while,
 *  taking nothing: the pauses keep a margin. */
function gapAfter(bytes) {
  const wire = bytes.length * 0.32;
  if ((bytes[0] & 0xf0) === 0xc0) { unit.last = null; return wire + 3000; }
  const x = M.parse(bytes);
  if (!x) return 0;
  if (x.kind === 'param') {
    const last = unit.last;
    unit.last = { unit: x.unit, n: x.n };
    const same = last?.unit === x.unit && last.n === x.n;
    if (x.unit === 4) return wire + (x.n === 0 ? 4000 : 1200);
    if (x.unit === 5) return wire + (same ? 40 : 200);
    if (last?.unit !== x.unit) return wire + 600;
    return wire + (same ? 40 : 200);
  }
  unit.last = null;
  if (x.kind === 'preset') return wire + 3000;
  if (x.kind === 'bank') return wire + 2200;
  if (x.kind === 'system') return wire + 3800;
  if (x.kind === 'button') return wire + 150;
  return wire + 20;
}

// ------------------------------------------------------------------ the edit buffer object
const liveOk = (d, u) => !unit.algs || unit.algs[u] === d[UNIT_AT[3][u]];
const pending = (d) => (unit.algs ? range(0, 3).filter((u) => !liveOk(d, u)) : []);
/** The edit buffer as a Config preset (size byte, the name kept). */
const asConfig = (d) => { const o = Uint8Array.from(d.subarray(0, SIZE[3])); o[0] = SIZE[3]; for (let i = 1; i < 17; i++) if (o[i] < 0x20) o[i] = 0x20; return o; };
function sent(d) { unit.algs = range(0, 3).map((u) => d[UNIT_AT[3][u]]); unit.type = d[C.type]; unit.active = 4; }
const typeOk = (d) => unit.type === null || unit.type === d[C.type];
const configSlotName = (ctx, n) => ctx?.names?.edit?.get?.(`0:${n}`);
const editQuestion = (d, ctx) => {
  const n = unit.target;
  const was = configSlotName(ctx, n);
  return `${testWarning(testsIn(d, 3))}Write this edit buffer${M.presetName(d) ? ` ("${M.presetName(d)}")` : ''} into RAM Config preset ${pad(n)}${was ? ` (now "${String(was).trim()}")` : ''} and load it? The DP/4 then runs all four units as here.`;
};
/** Send and Store: Config made the active unit with its button (so the DP/4 loads the Config preset it gets), the
 *  preset written into RAM slot n, then unit A's button: OS 1.15 gives the configuration parameters the new type's
 *  pages only when the active unit changes (checked in the emulator). A config select (Config parameter 0) is never
 *  sent: OS 1.15 then keeps the old type's pages and clears routings, inputs and bypass modes. */
function configSend(dev, n, d) {
  sent(d);
  unit.mapPage = false;
  unit.active = 0;
  return [M.button(dev, 4, false), M.button(dev, 4, true), M.presetDump(dev, 3, n, asConfig(d)), M.button(dev, 0, false), M.button(dev, 0, true)];
}
const editSendAll = (d, ctx) => configSend(devOf(ctx), unit.target, d);

function sendEditParam(p, v, d, ctx) {
  const dev = devOf(ctx);
  if (p.sendOnly || p.isAlg) return [];
  if (p.cfgN !== undefined && typeOk(d)) unit.mapPage = false;
  if (p.cfgN !== undefined) return typeOk(d) ? [M.param(dev, 4, p.cfgN, v & 0xffff)] : [];
  if (p.u === null || p.u === undefined || !liveOk(d, p.u)) return [];
  unit.mapPage = false;
  return [M.param(dev, p.u, p.n, p.size === 2 ? v : v & 0xff)];
}

async function readEdit(api) {
  const reply = await api.g.client.request(Uint8Array.from(M.requestEdit(devOf(api.ctx))), {
    match: (_x, raw) => M.parse(raw)?.kind === 'edit', timeout: 3000,
  });
  const x = M.parse(reply.raw ?? reply);
  unit.active = x.unit;
  const d = Uint8Array.from(x.data);
  sent(d);
  unit.active = x.unit;
  return d;
}
async function readBank(api, t, select = 0) {
  const reply = await api.g.client.request(Uint8Array.from(M.requestBank(devOf(api.ctx), t, select)), {
    match: (_x, raw) => { const y = M.parse(raw); return y?.kind === 'bank' && y.t === t; }, timeout: 15000,
  });
  return M.parse(reply.raw ?? reply).data;
}
/** A RAM bank's names from one bank dump (the ROM banks' are known). */
const scanBank = (t) => async (api, bank, onName) => {
  if (bank) return;
  const d = await readBank(api, t);
  for (let i = 0; i < 50; i++) onName(i, M.presetName(d.subarray(SIZE[t] * i, SIZE[t] * (i + 1))));
};
async function readPreset(api, t, n) {
  const reply = await api.g.client.request(Uint8Array.from(M.requestPreset(devOf(api.ctx), t, n)), {
    match: (_x, raw) => { const y = M.parse(raw); return y?.kind === 'preset' && y.t === t && y.n === n; }, timeout: 3000,
  });
  return M.parse(reply.raw ?? reply).data;
}
const altOf = (ctx) => !!sysOf(ctx)[1308];
/** ROM preset i of type t from the unit, which sends its ROM presets as a bank of 50 (up to 6 seconds, once). */
const romRead = new Map();
async function readRom(api, t, i) {
  needsUnit(api, 'DP/4', 'its ROM presets');
  const alt = altOf(api.ctx), key = `${t}${alt ? 'a' : ''}`;
  let bank = api.g.demo ? null : romRead.get(key);
  if (!bank) {
    api.g.setBusy?.(1, `Reading the ${TYPES[t]} ROM presets`);
    bank = await readBank(api, t, alt ? 2 : 1);
    if (!api.g.demo) romRead.set(key, bank);
  }
  return bank.slice(SIZE[t] * i, SIZE[t] * (i + 1));
}
/** The program change that loads Config preset n (0-99) on the Config channel: the map's entry for it when the map
 *  is on, or null when the unit cannot be told (its Config channel off, program changes ignored).
 *  After a map entry was sent, the Config channel first (as it is): with its map editor on the display the DP/4 takes a
 *  program change as the entry to show and loads nothing. */
export function recallMessages(n, ctx) {
  const s = sysOf(ctx);
  if (!s[676] || !s[11] || !s[20]) return [];
  const pc = s[25] ? Array.from(s.subarray(MAP_AT(4), MAP_AT(4) + 128)).indexOf(n) : n;
  if (pc < 0) return [];
  const leave = unit.mapPage ? [M.param(devOf(ctx), 5, 28, s[10])] : [];
  unit.mapPage = false;
  return [...leave, [0xc0 | (s[10] & 15), pc]];
}

const EDIT_SECTIONS = [{ key: 'config', label: 'Config' }, ...LETTERS.map((l) => ({ key: l, label: `Unit ${l}` }))];
const edit = {
  key: 'edit', page: 'Edit buffer', icon: '◆', label: 'Edit buffer', size: SIZE[3], cols: 3,
  init: () => M.initEdit(),
  params: editParams,
  sections: EDIT_SECTIONS,
  nameField: { length: 16, get: (d) => M.presetName(d), set: M.setName, chars: M.NAME_CHARS, label: 'Name', help: 'The name the Config preset gets when Send or Store writes it (the edit buffer itself keeps none)' },
  warning: (ctx) => {
    const d = ctx?.data?.edit;
    const p = d ? pending(d) : [];
    const t = d && !typeOk(d);
    if (!p.length && !t) return null;
    const what = [t ? 'A new config type' : '', p.length ? `Unit${p.length > 1 ? 's' : ''} ${p.map((u) => LETTERS[u]).join(', ')}: a new algorithm` : ''].filter(Boolean).join('; ');
    const many = p.length + (t ? 1 : 0) > 1;
    return `${what}. The DP/4 takes ${many ? 'them' : 'it'} with Send; until then ${many ? 'their' : 'its'} changes are not sent.`;
  },
  note: () => `Changes go to the DP/4 at once. Send writes the edit buffer into RAM Config preset ${pad(unit.target)} and loads it (the only way the DP/4 changes an algorithm or the config type).`,
  target: {
    label: 'Config preset', title: 'The RAM Config preset Send writes (00-49)',
    options: (ctx) => range(0, 49).map((n) => { const nm = configSlotName(ctx, n); return [n, nm ? `${pad(n)} ${String(nm).trim()}` : pad(n)]; }),
    value: () => unit.target,
    set: (v) => { unit.target = Number(v); },
  },
  fetch: async (api) => readEdit(api),
  receive: (raw) => {
    const x = M.parse(raw);
    if (x?.kind === 'edit') { const d = Uint8Array.from(x.data); sent(d); unit.active = x.unit; return d; }
    return null;
  },
  name: (d) => M.presetName(d),
  category: () => 'none',
  patchKinds: ['effect'],
  sendParam: sendEditParam,
  sendAll: { label: 'Send', title: 'Write the edit buffer into the RAM Config preset chosen above and load it (all four algorithms)', question: editQuestion, build: editSendAll },
  slots: {
    label: 'Config presets', banks: [[0, 'RAM 00-49'], [1, 'ROM 50-99']],
    count: () => 50,
    slotLabel: (bank, i) => pad(bank * 50 + i),
    names: (bank, ctx) => (bank ? range(0, 49).map((i) => M.romName(3, i, altOf(ctx))) : null),
    note: (bank) => (bank ? 'Edit reads the preset from the unit, which has to be connected. It also loads there (a program change on the Config channel), so store your changes first. The first one of a list takes about 6 seconds: the DP/4 sends all 50. With Use Alternate ROM Presets = Yes these are the alternate set.'
      : 'Edit reads a preset and loads it on the DP/4 (a program change on the Config channel); Store writes the edit buffer there and loads it.'),
    writable: (bank) => bank === 0,
    name: (d) => M.presetName(d),
    fetch: async (api, bank, i) => {
      const d = bank ? await readRom(api, 3, i) : await readPreset(api, 3, i);
      const out = recallMessages(bank * 50 + i, api.ctx);
      if (out.length) { api.send(out); sent(d); }
      if (!bank) unit.target = i;
      return d;
    },
    fetchName: async (api, bank, i) => (bank ? M.romName(3, i, altOf(api.ctx)) : M.presetName(await readPreset(api, 3, i))),
    scanBank: scanBank(3),
    recall: (bank, i, ctx) => recallMessages(bank * 50 + i, ctx),
    store: (bank, i, ctx, d) => { unit.target = i; return configSend(devOf(ctx), i, d); },
    storeQuestion: (bank, i, ctx, d) => { unit.target = i; return editQuestion(d, ctx); },
  },
  toSyx: (d, ctx) => M.presetDump(devOf(ctx), 3, unit.target, asConfig(d)),
  fromSyx: (msgs) => {
    for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'edit') return x.data; if (x?.kind === 'preset' && x.t === 3) return x.data; }
    return null;
  },
  toCommon: (d) => toCommon(d, 3),
  fromCommon: (c, base) => fromCommon(c, base, 3),
};

// ------------------------------------------------------------------ 1U / 2U / 4U presets
function presetObject(t) {
  const key = `preset${TYPES[t]}`;
  const units = UNIT_AT[t].length;
  const sections = t ? [...LETTERS.slice(0, units).map((l) => ({ key: l, label: `Unit ${l}` })), { key: 'routing', label: 'Routing' }] : undefined;
  const target = { n: 49 };
  const question = (n, d, ctx) => {
    const was = ctx?.names?.[key]?.get?.(`0:${n}`);
    return `${testWarning(testsIn(d, t))}Write "${M.presetName(d)}" into RAM ${TYPES[t]} preset ${pad(n)}${was ? ` (now "${String(was).trim()}")` : ''}? The DP/4 also loads it when its active unit and configuration take a ${TYPES[t]} preset.`;
  };
  return {
    key, page: `${TYPES[t]} presets`, icon: '◇', label: `${TYPES[t]} preset`, size: SIZE[t], cols: 3, notLive: true,
    init: () => firstPreset(t),
    params: [...presetUnits(t, '', t > 0, false, null), ...(t ? routingParams(t) : [])],
    sections,
    nameField: { length: 16, get: (d) => M.presetName(d), set: M.setName, chars: M.NAME_CHARS, label: 'Name', help: 'ASCII 32-125 and the arrows → ←, as the DP/4 name page steps them; stored with the preset (Send, Store)' },
    note: () => `${units === 1 ? 'One unit' : `${units} units`}. Edited here; Send writes it into RAM ${TYPES[t]} preset ${pad(target.n)}.`,
    target: {
      label: `${TYPES[t]} preset`, title: `The RAM ${TYPES[t]} preset Send writes (00-49)`,
      options: (ctx) => range(0, 49).map((n) => { const nm = ctx?.names?.[key]?.get?.(`0:${n}`); return [n, nm ? `${pad(n)} ${String(nm).trim()}` : pad(n)]; }),
      value: () => target.n,
      set: (v) => { target.n = Number(v); },
    },
    name: (d) => M.presetName(d),
    category: () => 'none',
    patchKinds: ['effect'],
    sendAll: { label: 'Send', title: `Write this preset into the RAM ${TYPES[t]} preset chosen above`, question: (d, ctx) => question(target.n, d, ctx), build: (d, ctx) => [M.presetDump(devOf(ctx), t, target.n, withSize(d, t))] },
    slots: {
      label: `${TYPES[t]} presets`, banks: [[0, 'RAM 00-49'], [1, 'ROM 50-99']],
      count: () => 50,
      slotLabel: (bank, i) => pad(bank * 50 + i),
      names: (bank, ctx) => (bank ? range(0, 49).map((i) => M.romName(t, i, altOf(ctx))) : null),
      note: (bank) => (bank ? `Edit reads the preset from the unit, which has to be connected. The first one of a list takes up to 6 seconds: the DP/4 sends all 50.` : `Edit reads a preset; Store writes the one edited here.`),
      writable: (bank) => bank === 0,
      name: (d) => M.presetName(d),
      fetch: async (api, bank, i) => { if (!bank) target.n = i; return bank ? readRom(api, t, i) : readPreset(api, t, i); },
      fetchName: async (api, bank, i) => (bank ? M.romName(t, i, altOf(api.ctx)) : M.presetName(await readPreset(api, t, i))),
      scanBank: scanBank(t),
      store: (bank, i, ctx, d) => { target.n = i; return [M.presetDump(devOf(ctx), t, i, withSize(d, t))]; },
      storeQuestion: (bank, i, ctx, d) => question(i, d, ctx),
    },
    toSyx: (d, ctx) => M.presetDump(devOf(ctx), t, target.n, withSize(d, t)),
    fromSyx: (msgs) => { for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'preset' && x.t === t) return x.data; } return null; },
    toCommon: (d) => toCommon(d, t),
    fromCommon: (c, base) => fromCommon(c, base, t),
  };
}
/** A new preset: a hall reverb in unit A. */
const firstPreset = (t) => { const d = M.setName(M.newPreset(t), 'New preset'); d.set(algDefaults(1), 17); return d; };
const withSize = (d, t) => { const o = Uint8Array.from(d.subarray(0, SIZE[t])); o[0] = SIZE[t]; return o; };
const preset1 = presetObject(0);
const preset2 = presetObject(1);
const preset4 = presetObject(2);

// ------------------------------------------------------------------ the demo unit's presets
/** Made-up presets under the ROM's names: the algorithm a name says (else one after another), its start moved a little. */
const demoBanks = new Map();
M.demoRom.of = (t, alt) => {
  const k = `${t}${alt ? 'a' : ''}`;
  if (!demoBanks.has(k)) {
    const out = new Uint8Array(SIZE[t] * M.BANK);
    for (let n = 0; n < M.BANK; n++) {
      const d = M.newPreset(t), name = M.romName(t, n, alt);
      const named = OFFERED_1U.find((a) => a && name.includes(M.algName(a)));
      M.setName(d, name);
      UNIT_AT[t].forEach((at, u) => d.set(algDefaults(!u && named ? named : OFFERED_1U[1 + ((n * 7 + u * 5) % (OFFERED_1U.length - 1))], n + u + 1), at));
      if (t === 3) d[C.type] = /^[1-4] Src/.test(name) ? Number(name[0]) - 1 : n % 4;
      out.set(d, SIZE[t] * n);
    }
    demoBanks.set(k, out);
  }
  return demoBanks.get(k);
};

// ------------------------------------------------------------------ the system object
function sendSystemParam(p, v, d, ctx) {
  const dev = devOf(ctx);
  if (p.readOnly) return [];
  unit.mapPage = p.map !== undefined;
  if (p.map !== undefined) return [M.param(dev, 5, MAP_PC(p.map), p.pcn), M.param(dev, 5, MAP_SEL(p.map), v)];
  if (p.song !== undefined) return [M.param(dev, 5, SONG.song, p.song), M.param(dev, 5, SONG.step, p.step), M.param(dev, 5, SONG.value, v)];
  // a controller "Turned Off" (89h): the knob reaches it, a parameter message does not (B6B7: 0-88h), a system dump does
  if (p.offOnlyByDump && v > 0x88) return [M.systemDump(dev, d)];
  return [M.param(dev, 5, p.sn, v)];
}
async function readSystem(api) {
  const reply = await api.g.client.request(Uint8Array.from(M.requestSystem(devOf(api.ctx))), { match: (_x, raw) => M.parse(raw)?.kind === 'system', timeout: 4000 });
  return Uint8Array.from(M.parse(reply.raw ?? reply).data);
}
const SYS_SECTIONS = [
  { key: 'channels', label: 'MIDI channels' },
  ...PARTS.map((l, m) => ({ key: `part${m}`, label: m < 4 ? `Unit ${l}` : 'Config' })),
  { key: 'controllers', label: 'Controllers' }, { key: 'songs', label: 'Songs' }, { key: 'options', label: 'Options' },
];
const system = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: SYS_SIZE, cols: 4, autoLoad: true,
  init: () => M.initSystem(),
  params: sysParams,
  sections: SYS_SECTIONS,
  multi: {
    page: 'MIDI channels', label: 'Units', tab: 'channels', count: 5,
    section: (i) => `part${i}`,
    partLabel: (i) => (i < 4 ? `Unit ${PARTS[i]}` : 'Config'),
    columns: [
      { label: 'Channel', params: ['Chan'], role: 'channel' },
      { label: 'MIDI', params: ['MIDI is'], role: 'on' },
      { label: 'Program changes', params: ['Program Changes'] },
      { label: 'Map', params: ['Program Change Map'] },
      { label: 'Bypass controller', params: ['Bypass'] },
    ],
    note: 'Each unit and Config listen on their own channel; the control channel (Controllers) carries the DP4 controllers.',
  },
  note: 'Each change is sent at once (system parameter changes).',
  fetch: async (api) => readSystem(api),
  receive: (raw) => { const x = M.parse(raw); return x?.kind === 'system' ? Uint8Array.from(x.data) : null; },
  sendParam: sendSystemParam,
  sendAll: { label: 'Send', title: 'Send all system parameters, maps and songs (a system dump)', build: (d, ctx) => [M.systemDump(devOf(ctx), d)] },
  toSyx: (d, ctx) => M.systemDump(devOf(ctx), d),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'system') return x.data; } return null; },
};

// ------------------------------------------------------------------ translation
const KIND = [
  ['reverb', /Reverb|Room|Plate|Rev$|NonLin/],
  ['delay', /Delay|DDL|MultiTap/],
  ['modulation', /Chorus|Flanger|Phaser|Tremolo|Vibrato|Panner|Rotating/],
  ['pitch', /Pitch/],
  ['dynamics', /Compressor|Expander|Gate|De-esser|Ducker/],
  ['eq', /EQ|Filter|Speaker|Amp|Distortion/],
];
const kindOf = (a) => KIND.find(([, re]) => re.test(M.algName(a)))?.[0] ?? 'other';
/** A unit's parameter value by its label (the first whose label matches), raw and shown. */
function find(block, a, re) {
  const list = M.algList(a);
  for (let n = 1; n < list.length; n++) {
    const [label, unitText] = LABEL(a, n);
    if (!re.test(label) || M.isMeter(list[n])) continue;
    const pd = list[n];
    const raw = M.isWord(pd) ? (block[pd.o] << 8) | block[pd.o + 1] : block[pd.o];
    return { n, pd, raw, text: textOf(pd, raw & (M.isWord(pd) ? 0xffff : 0xff)), unit: unitText };
  }
  return null;
}
const num = (x) => (x ? parseFloat(x.text.replace(/[^\d.+-]/g, '')) : NaN);
const u99 = (v) => Math.max(0, Math.min(1, v / 99));
function toCommon(d, t) {
  const effects = {};
  const units = UNIT_AT[t].map((o) => d.subarray(o, o + UNIT_SIZE));
  for (const b of units) {
    const a = b[0];
    const k = kindOf(a);
    const level = u99(M.ROM.frac[Math.min(b[U.mix], 127)] ?? b[U.mix]);
    const type = M.algName(a);
    if (k === 'reverb' && !effects.reverb) {
      const decay = num(find(b, a, /Decay$/));
      const pre = num(find(b, a, /Predelay Time/));
      effects.reverb = { type, level, ...(Number.isFinite(decay) ? { seconds: decay, time: Math.min(1, decay / 25) } : {}), ...(Number.isFinite(pre) ? { preDelayMs: pre, preDelay: Math.min(1, pre / 500) } : {}) };
    } else if (k === 'delay' && !effects.delay) {
      const tm = num(find(b, a, /Time$/));
      const fb = find(b, a, /Regen$/);
      effects.delay = { type, level, ...(Number.isFinite(tm) ? { ms: tm, time: Math.min(1, tm / 3300) } : {}), ...(fb ? { feedback: Math.min(1, Math.abs(num(fb)) / 99) } : {}) };
    } else if ((k === 'modulation' || k === 'pitch') && !effects.modulation) {
      const rate = find(b, a, /(LFO )?Rate$/);
      const depth = find(b, a, /(LFO Width|Depth)$/);
      effects.modulation = { type, level, ...(rate ? { rate: u99(rate.raw) } : {}), ...(depth ? { depth: u99(depth.raw) } : {}) };
      if (/Chorus/.test(type)) effects.chorus = { ...effects.modulation };
    } else if (k === 'eq' && !effects.eq) effects.eq = { type, level };
    else if (k === 'dynamics' && !effects.dynamics) effects.dynamics = { type, level };
  }
  return {
    model: 1, kind: 'effect', name: M.presetName(d), effects,
    extra: { family: FAMILY, model: 'DP/4', type: TYPES[t], algorithms: units.map((b) => M.algName(b[0])), units: units.map((b) => Array.from(b)), data: Array.from(d.slice(0, SIZE[t])), match: hashBytes(d.slice(0, SIZE[t])) },
  };
}
/** Values inside the ranges the OS takes (a unit with an unknown algorithm: No Effect). */
export function fit(d, t) {
  const out = Uint8Array.from(d.subarray(0, SIZE[t]));
  for (const o of UNIT_AT[t]) {
    const a = out[o];
    if (a > 61) { out.set(algDefaults(0), o); continue; }
    const list = M.algList(a);
    for (let n = 1; n < list.length; n++) {
      const pd = list[n];
      if (M.isMeter(pd)) continue;
      const r = rangeOf(pd);
      const v = r.word ? (out[o + pd.o] << 8) | out[o + pd.o + 1] : r.signed ? s8(out[o + pd.o]) : out[o + pd.o];
      const c = Math.max(r.min, Math.min(r.max, v));
      if (c === v) continue;
      if (r.word) { out[o + pd.o] = c >> 8; out[o + pd.o + 1] = c & 0xff; } else out[o + pd.o] = c & 0xff;
    }
  }
  out[0] = t === 3 ? out[0] : SIZE[t];
  return out;
}
const OF_KIND = { reverb: [1, 2, 3, 5, 6], delay: [10, 9, 11], modulation: [21, 23, 24, 38, 39, 40] };
function fromCommon(c, base, t) {
  const r = emptyReport();
  const x = c?.extra;
  const blank = () => (t === 3 ? M.initEdit() : firstPreset(t));
  if (x?.family === FAMILY && Array.isArray(x.data) && x.type === TYPES[t] && x.data.length === SIZE[t]) {
    r.mapped.push(`${TYPES[t]} preset (exact)`);
    return { data: fit(Uint8Array.from(x.data, (y) => y & 0xff), t), report: tidyReport(r) };
  }
  const d = base?.length === SIZE[t] ? Uint8Array.from(base) : blank();
  if (c?.name) M.setName(d, String(c.name).slice(0, 16));
  const at = UNIT_AT[t];
  if (x?.family === FAMILY && Array.isArray(x.units)) {
    // another DP/4 preset type: its units in order (a 2U algorithm only where a pair starts)
    x.units.slice(0, at.length).forEach((u, i) => { d.set(Uint8Array.from(u.slice(0, UNIT_SIZE), (y) => y & 0xff), at[i]); r.mapped.push(`Unit ${LETTERS[i]}: ${M.algName(u[0])}`); });
    if (x.units.length > at.length) r.dropped.push(`${x.units.length - at.length} more units (a ${TYPES[t]} preset has ${at.length})`);
    return { data: fit(d, t), report: tidyReport(r) };
  }
  const fx = c?.effects || {};
  const want = ['reverb', 'delay', 'modulation'].filter((k) => fx[k] && (fx[k].level ?? 1) > 0);
  if (!want.length) { r.dropped.push('No reverb, delay or modulation in the source: the preset keeps its units'); return { data: fit(d, t), report: tidyReport(r) }; }
  const placed = want.slice(0, at.length);
  placed.forEach((k, i) => {
    const e = fx[k];
    const type = String(e.type || '');
    const a = OF_KIND[k].find((y) => type && M.algName(y).toLowerCase().includes(type.toLowerCase().split(' ')[0])) ?? OF_KIND[k][0];
    const b = algDefaults(a);
    const level = Math.round(Math.max(0, Math.min(1, e.level ?? 0.5)) * 99);
    b[U.mix] = ROM.frac.findIndex((f) => f >= level);
    if (b[U.mix] < 0) b[U.mix] = 127;
    const set = (re, value) => {
      const f = find(b, a, re);
      if (!f || !Number.isFinite(value)) return false;
      const rr = rangeOf(f.pd);
      let best = rr.min, bestErr = Infinity;
      for (let v = rr.min; v <= rr.max; v += Math.max(1, Math.floor((rr.max - rr.min) / 2000))) {
        const shown = parseFloat(textOf(f.pd, v & (rr.word ? 0xffff : 0xff)).replace(/[^\d.+-]/g, ''));
        if (Math.abs(shown - value) < bestErr) { bestErr = Math.abs(shown - value); best = v; }
      }
      if (rr.word) { b[f.pd.o] = best >> 8; b[f.pd.o + 1] = best & 0xff; } else b[f.pd.o] = best & 0xff;
      return true;
    };
    if (k === 'reverb') { if (set(/Decay$/, e.seconds ?? (Number.isFinite(e.time) ? e.time * 25 : NaN))) r.approximated.push('Reverb decay'); }
    if (k === 'delay') { if (set(/Time$/, e.ms ?? (Number.isFinite(e.time) ? e.time * 3300 : NaN))) r.approximated.push('Delay time'); if (set(/Regen$/, Number.isFinite(e.feedback) ? e.feedback * 99 : NaN)) r.approximated.push('Delay regeneration'); }
    if (k === 'modulation') { if (set(/(LFO )?Rate$/, Number.isFinite(e.rate) ? e.rate * 99 : NaN)) r.approximated.push('Modulation rate'); }
    d.set(b, at[i]);
    r.mapped.push(`${k[0].toUpperCase()}${k.slice(1)} as ${M.algName(a)} in unit ${LETTERS[i]}`);
  });
  for (const k of want.slice(at.length)) r.dropped.push(`Effect ${k} (no unit left)`);
  for (const k of Object.keys(fx)) if (!want.includes(k) && k !== 'chorus') r.dropped.push(`Effect ${k}`);
  return { data: fit(d, t), report: tidyReport(r) };
}

// ------------------------------------------------------------------ messages by name, files
const OBJ_OF = ['preset1U', 'preset2U', 'preset4U', 'edit'];
const isOwn = (raw) => !!M.parse(raw);
function describe(raw) {
  const x = M.parse(raw);
  if (!x) return null;
  switch (x.kind) {
    case 'param': {
      const who = x.unit <= 3 ? `unit ${LETTERS[x.unit]}` : x.unit === 4 ? 'Config' : 'System';
      const label = x.unit === 5 ? SYSTEM.labels[x.n]?.[0] : null;
      return `DP/4 ${who} parameter ${x.n}${label ? ` (${label})` : ''} = ${x.v}`;
    }
    case 'error': return `DP/4 ${x.code ? `error ${x.code}: ${M.ERRORS[x.code] ?? 'unknown'}` : 'ACK'}`;
    case 'button': return `DP/4 button ${x.n} ${x.up ? 'up' : 'down'}`;
    case 'request': return `DP/4 request ${x.what}${x.what === 'preset' ? ` ${TYPES[x.t]} ${pad(x.n)}` : x.what === 'bank' ? ` ${TYPES[x.t]} (${['RAM', 'ROM', 'alternate ROM'][x.select] ?? x.select})` : ''}`;
    case 'preset': return `DP/4 ${TYPES[x.t]} preset ${pad(x.n)}: ${M.presetName(x.data)}`;
    case 'bank': return `DP/4 ${TYPES[x.t]} preset bank`;
    case 'system': return 'DP/4 system parameters';
    case 'edit': return `DP/4 edit buffer (active: ${['A', 'B', 'C', 'D', 'Config'][x.unit] ?? x.unit})`;
    default: return `DP/4 ${x.kind}`;
  }
}
function libraryItems(msgs) {
  const items = [];
  for (const raw of msgs) {
    const x = M.parse(raw);
    if (x?.kind === 'preset') items.push({ key: String(items.length), label: `${TYPES[x.t]} ${pad(x.n)}`, name: M.presetName(x.data), object: OBJ_OF[x.t], data: x.data, msgs: [raw] });
    else if (x?.kind === 'bank') {
      for (let n = 0; n < 50; n++) {
        const d = x.data.slice(SIZE[x.t] * n, SIZE[x.t] * (n + 1));
        items.push({ key: String(items.length), label: `${TYPES[x.t]} ${pad(n)}`, name: M.presetName(d), object: OBJ_OF[x.t], data: d, msgs: [Uint8Array.from(M.presetDump(x.dev, x.t, n, d))] });
      }
    } else if (x?.kind === 'system') items.push({ key: String(items.length), label: 'System', name: '', object: 'system', data: x.data, msgs: [raw] });
    else if (x?.kind === 'edit') items.push({ key: String(items.length), label: 'Edit buffer', name: M.presetName(x.data), object: 'edit', data: x.data, msgs: [raw] });
  }
  return items;
}
// a bank's reply: its time on the wire and a third as long again (the OS between its bytes, measured in the emulator)
const bankRequest = (t) => ({
  label: `${TYPES[t]} presets 00-49`, group: 'the RAM presets', entry: `${TYPES[t]} presets (RAM)`, bytes: (ctx) => M.requestBank(devOf(ctx), t, 0), expect: 1, timeout: 15000, seconds: ((SIZE[t] * 100 + 8) / 3125) * 4 / 3,
  accept: (raw) => { const x = M.parse(raw); return x?.kind === 'bank' && x.t === t; },
});

export default {
  coverage: `Edits the DP/4's edit buffer live (the four units: every parameter of 55 algorithms, the 52 the factory presets use and 3 more in its OS, with the page names and value texts its display shows; the configuration, routings, dry paths and bypass modes), changes algorithms through a Config preset load, reads and writes its RAM Config, 1U, 2U and 4U presets, has the ROM presets from its EPROM, and edits the system parameters (the units' MIDI channels, program change maps, controllers, footswitches, songs). Validated in an emulator of its OS (v${FIRMWARE.version}), not on hardware.`,
  sysex: { manufacturer: [0x0f], model: 0x40, deviceIdDefault: 0 },
  unitSetup: [
    { name: 'MIDI SysEx ID', value: 'the Device ID here + 1 (01 = ID 0)', where: 'SYSTEM, then the Right Arrow button to the "MIDI SysEx ID" page', need: 'everything this editor reads and sends.', required: true, more: 'The DP/4 takes and answers SysEx with its own ID only. Its page counts 01-16; the Device ID on this page counts from 0.' },
    { name: 'SysEx Receive', value: 'Enabled', where: 'SYSTEM, the "MIDI SysEx ID" page, its second value (Receive)', need: 'everything this editor reads and sends.', required: true },
    { name: 'Config MIDI, Program Changes, MasterSwitch', value: 'Enabled, Received, On', where: 'SYSTEM, the "Config Chan" pages and "MIDI Prog Change MasterSwitch"', need: 'loading a Config preset from here (Edit on a preset).', more: 'These can also be set from this editor: System page, MIDI channels and Options.' },
  ],
  minGap: 20,
  gapAfter,
  requests: [
    { label: 'Edit buffer', bytes: (ctx) => M.requestEdit(devOf(ctx)), timeout: 3000 },
    { label: 'System parameters', bytes: (ctx) => M.requestSystem(devOf(ctx)), timeout: 4000 },
    ...[3, 0, 1, 2].map((t) => ({ label: `${TYPES[t]} preset bank (RAM)`, bytes: (ctx) => M.requestBank(devOf(ctx), t, 0), timeout: 15000 })),
  ],
  fullDump: [
    ...[3, 0, 1, 2].map(bankRequest),
    { label: 'System parameters', group: 'the system', entry: 'System parameters', bytes: (ctx) => M.requestSystem(devOf(ctx)), expect: 1, timeout: 4000, seconds: 1.2, accept: (raw) => M.parse(raw)?.kind === 'system' },
  ],
  identity: (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x0f && raw[6] === 0x40 && raw[7] === 0x00 && raw[8] !== 0x02, // (02: a DP/2)
  isOwn,
  recognise: (raw) => { const x = M.parse(raw); return ['preset', 'bank', 'system', 'edit'].includes(x?.kind); },
  describe,
  libraryItems,
  sendQuestion,
  simulate,
  objects: [edit, preset1, preset2, preset4, system],
  midiNotes: [
    'SysEx header F0 0F 40 00 dd, dd = the MIDI SysEx ID - 1 (System page "MIDI SysEx ID", Receive Enabled). Data bytes go as two nybbles each.',
    'Parameter change 01 (unit 0-3 = A-D, 4 Config, 5 System; parameter number as the unit counts its pages; value word, an 8-bit value with MSB 0). The unit answers each command and dump with 02 ee (00 ACK, 03 busy, 06 illegal argument, 07 illegal value, 0A saved but not loaded).',
    'A unit\'s algorithm changes only with a preset load: parameter 0 takes 0-61 over SysEx but changes nothing the unit runs. Send makes Config the active unit and writes the edit buffer as a Config preset, which the DP/4 then loads.',
    'Requests: 10 t n (a RAM preset, t 0-3 = 1U, 2U, 4U, Config; n 0-49), 11 st (a bank: s 0 RAM, 1 ROM, 2 alternate ROM), 13 system, 15 edit buffer. Dumps: 20 t n, 21 t, 23 (1312 bytes), 25 u (edit buffer, sent only).',
    'A preset dump is saved into RAM and loaded when it suits the active unit and configuration (Config: Config active; 4U: One Source; 2U: Two Source, or CD in Three Source; 1U: Four Source, or A/B in Three Source).',
    'Program change n on the Config channel loads Config preset n (00-99) through the Config program change map when it is On.',
  ],
};

export const _test = { unit, edit, preset1, preset2, preset4, system, editParams, sysParams, toCommon, fromCommon, describe, libraryItems, gapAfter, rangeOf, shape, setAlgorithm, recallMessages, OFFERED_1U, OFFERED_2U, NO_PRESET, TEST_ALGS, algDefaults, sendQuestion, testsIn };
