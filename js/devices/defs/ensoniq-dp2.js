// Ensoniq DP/2 (two-unit effects processor, OS v1.02): the editor from its OS and data EPROMs (see
// docs/devices/ensoniq-dp2.md). The DP/2's smaller brother: two units (A, B), 76 algorithms, 100 RAM and 100 ROM presets of
// each type (1U, 2U, Config). Every parameter is the OS's own parameter definition (ensoniq-dp2-fw.js, written by
// tools/ensoniq/dp2/dp2_fw.mjs): its label and unit are read off the page the OS draws for it, its value texts are the
// ones that page shows (ensoniq-dp4-render.js with ensoniq-dp2-render.js, checked against the OS for every value of every
// parameter by tools/ensoniq/dp2/check_render.mjs), and its messages are the ones the OS takes (ensoniq-dp2-common.js,
// checked in the emulator by tools/ensoniq/dp2/check_editor.mjs):
//   the edit buffer   units A and B, each running an algorithm, and the configuration (1 or 2 sources, the routing
//                     between the units, dry path, bypass modes): a parameter change edits it live; Get reads it (edit
//                     buffer dump). An algorithm or config type sent as a parameter only half changes the unit (its
//                     pages and DSP program stay the old ones), so Send writes the whole edit buffer as a Config
//                     preset into a RAM slot, with Config made the active unit first, which makes the unit
//                     load it
//   presets           Config, 1U and 2U presets: RAM 00-49 and 00.-49. (read and written), ROM 50-99 and 50.-99. (from
//                     the EPROM)
//   system            the MIDI settings of each unit and of Config (the MIDI channels page), the 3 program change
//                     maps, controllers, footswitches, the 20 songs, options: each change live
// The unit answers every command and dump with an error message (00 = ACK); its handling takes up to seconds (a new
// page, a routing change, a preset load), so each message waits for it (gapAfter, measured in the emulator).

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import { renderPage, valueText } from './ensoniq-dp4-render.js';
import { hasDry, dryText } from './ensoniq-dp2-render.js';
import { FIRMWARE, ALGS, CONFIGS, SYSTEM, USED, TABLES, WORDS } from './ensoniq-dp2-fw.js';
import { startUnit } from './ensoniq-dp-start.js';
import { needsUnit } from './unit-presets.js';
import * as M from './ensoniq-dp2-common.js';

const { ROM, TYPES, SIZE, SYS_SIZE, UNIT_AT, UNIT_SIZE, LETTERS, CONFIG, CONFIG_UNIT, SYSTEM_UNIT, C, U } = M;
const FAMILY = 'ensoniq-dp2';
const OBJ_OF = ['preset1U', 'preset2U', 'edit']; // the object that edits each preset type
const BLOCKS = UNIT_AT[CONFIG];
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const devOf = (ctx) => (ctx?.deviceId ?? 0) & 15;
const tidy = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const s8 = (x) => (x << 24) >> 24;
const pad = (n, k = 2) => String(n).padStart(k, '0');
const TWO_U = { 36: 37, 43: 44, 68: 69 }; // 2U algorithms: the first unit's and its partner's
const SECOND = new Set(Object.values(TWO_U));
const LOOP_MODE = 0xd487; // the 3.6 sec DDL's Mode (its table)
const LOOP_ALG = 43, LOOP_AT = 10, LOOP_NEW = 12; // the 3.6 sec DDL: its Mode, and the byte whose bit 6 marks a preset just loaded
const TUNER = 68; // GuitarTuner 2U: loaded, the unit makes A active itself and shows the tuner

/** What the editor knows of the unit: the algorithms its units run, its config type, the active unit, the RAM Config
 *  preset Send writes (its number on the unit), the last parameter change (its unit and page: the next message's wait), a
 *  map entry sent last (the unit shows the map editor: a program change then picks its entry and loads nothing). */
const unit = { algs: null, type: null, active: null, target: 149, last: null, mapPage: false };

// ------------------------------------------------------------------ values as the display shows them
const sysOf = (ctx) => (ctx?.data?.system?.length === SYS_SIZE ? ctx.data.system : M.initSystem());
const textOf = (pd, raw, sys) => tidy(valueText(ROM, pd, raw, { sys: (o) => sys?.[o] ?? 0 }));
const withUnit = (t, unitText, pre) => {
  let s = pre ? `${pre}${t}` : t;
  if (unitText) s = /^[%:]/.test(unitText) ? `${s}${unitText}` : `${s} ${unitText}`;
  return s;
};
/** The raw values a parameter takes (the OS's knob steps, AD21-AF16). */
function rangeOf(pd) {
  const t = pd.t & 0xbf, lo = pd.a >> 8, hi = pd.a & 0xff;
  switch (t) {
    case 0x01: case 0x02: case 0x03: return { min: s8(lo), max: s8(hi), signed: true };
    case 0x04: case 0x15: case 0x11: return { min: 0, max: TABLES[pd.a].max };
    case 0x06: return { min: 0, max: pd.a, word: true };
    case 0x12: return { min: WORDS[pd.a].min, max: WORDS[pd.a].max, word: true };
    case 0x08: return { min: 0, max: 1 };
    case 0x0d: return { min: 0, max: 0x8d };
    case 0x0f: return { min: 0, max: 203 };
    default: return { min: lo, max: hi };
  }
}
const LISTED = new Set([0x04, 0x15, 0x11, 0x08, 0x0d, 0x0f, 0x13, 0x14, 0x10, 0x0e]);
const optCache = new Map();
/** [[value, text]] for a listed type (shared by every unit). */
function optionsOf(pd, unitText = '', pre = '') {
  const k = `${pd.t}/${pd.a}/${pd.f & 0x30}/${pd.plus ?? 0}/${unitText}/${pre}`;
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
  if (LISTED.has(t) || (pd.tpl && /Chan$|SysEx ID$/.test(pd.tpl.trim()))) out.options = optionsOf(pd, unitText, pre);
  else {
    out.format = (v) => withUnit(textOf(pd, r.word ? v : v & 0xff), unitText, pre);
    if (r.word) out.input = 'number';
  }
  return out;
}

// ------------------------------------------------------------------ units: an algorithm and its parameters
const LABEL = (a, n) => ALGS[a]?.labels[n] ?? ['', '', '', ''];
const shortLabel = (label, group) => (group && label.startsWith(`${group} `) && /^[A-Z0-9(]/.test(label.slice(group.length + 1)) ? label.slice(group.length + 1) : label);
/** The OS table's factory test algorithms (30 ESP SplashTest, 31 ESP DRAM Test, 49 DRAM write tst, 60 Sweep I/O Test, 61
 *  MAC Test): in no preset and not offered; one that a preset or dump holds is shown and kept, and a send that holds one
 *  asks first. */
const TEST_ALGS = new Set([...ALGS.keys()].filter((a) => M.algExists(a) && /test|tst/i.test(M.algName(a))));
/** In the OS table, in no factory preset, not a test (56 Ring Modulator, 57 Octave Divider). */
const NO_PRESET = [...ALGS.keys()].filter((a) => M.algExists(a) && !USED.includes(a) && !TEST_ALGS.has(a));
/** Names in the table without an algorithm (18, 32-35, 51, 52): the unit runs No Effect for them. */
const NO_ALG = new Set([...ALGS.keys()].filter((a) => !M.algExists(a)));
const algText = (a) => `${M.algName(a)}${NO_PRESET.includes(a) ? ' (no factory preset)' : TEST_ALGS.has(a) ? ' (factory test)' : NO_ALG.has(a) ? ' (not in this OS: runs No Effect)' : ''}`;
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
/** The factory test algorithms preset d (type t: 0 1U, 1 2U, 2 Config / edit buffer) holds. */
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
    if (x?.kind === 'preset' || x?.kind === 'edit') found.push(...testsIn(x.data, x.kind === 'edit' ? CONFIG : x.t));
    else if (x?.kind === 'bank') for (let n = 0; n < M.BANK; n++) found.push(...testsIn(x.data.subarray(SIZE[x.t] * n, SIZE[x.t] * (n + 1)), x.t));
  }
  return found.length ? { title: 'Factory test algorithm', text: `${testWarning(found)}Send it to the DP/2?`, ok: 'Send' } : null;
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
    const cp = ROM.system[22 + v];
    const what = tidy(renderPage(ROM, ROM.system, 22 + v, (o) => sys[o] ?? 0).lines[1]);
    return [v, `${t} (${what || textOf(cp, sys[cp.o], sys)})`];
  });
}

/**
 * The parameters of one unit block: its algorithm, then every algorithm's parameters (shown for the algorithm the
 * block holds). o: {prefix, base, section, card, u (0-1: sent live as unit u; null: not live), partner (the other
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
      // the 3.6 sec DDL's loop (the OS reads the loop's length from the unit's DSP)
      if (t === 0x15 && pd.a === LOOP_MODE) p.help = `${label}: Loop/Record records the loop, Loop/Replay plays it (a loop must be recorded first)`;
      if (a === 43 && t === 0x11) p.help = `${label}: the controller that sets the delay time by two taps`;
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

const ALG_HELP = 'The algorithm this unit runs. A new one starts with neutral settings; the DP/2 takes it with Send (a preset load). Ring Modulator and Octave Divider are in no factory preset: they start like the algorithm with the same parameters.';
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
/** The dry / feedback label by the routing (the OS's RAM label at 5E8Ch, bank 9 39CEh). */
const dryLabel = (routing) => tidy(dryText(ROM, routing));
/** The unit routing (the OS table at D0BDh): serial, parallel, feedback1, feedback2, then entries the page never keeps (4
 *  is stored as 3, 5 as 6) and Not Available (6), the routing of a 2U algorithm. Offered: the first four, or Not Available
 *  alone while the units run a 2U algorithm. From parallel to feedback1 the OS sets the dry / feedback amount to 0 (the
 *  byte after it), as the editor does. */
export const isRouting = (pd) => (pd.t & 0xbf) === 0x15 && pd.a === 0xd0bd;
export const routingSet = (d, at, v) => { if (d[at] === 1 && v === 2) d[at + 1] = 0; d[at] = v === 4 ? 3 : v === 5 ? 6 : v; };
function pairRouting(p, at) {
  const all = p.options;
  const usual = all.filter(([v]) => v <= 3);
  const na = all.filter(([v]) => v === 6);
  p.options = usual;
  p.set = (d, v) => routingSet(d, at, v);
  p.help = `${p.help}: serial, parallel or one of the feedback paths (Not Available while the units run a 2U algorithm)`;
  return (d) => (TWO_U[d[BLOCKS[0]]] ? { options: na } : d[at] === 6 ? { options: [...usual, ...na] } : {});
}
/** A new config type into a Config preset / the edit buffer: each byte its pages show kept when in range (else its
 *  first value); a 2U algorithm (one source only) taken out of the units (both No Effect, in series). */
function setConfigType(d, base, v) {
  d[base + C.type] = v;
  for (const pd of cfgList(v).slice(1)) {
    if (pd.o >= C.size) continue;
    const r = rangeOf(pd);
    const x = r.signed ? s8(d[base + pd.o]) : d[base + pd.o];
    if (x < r.min || x > r.max) d[base + pd.o] = r.min & 0xff;
  }
  const at = base + BLOCKS[0];
  if (TWO_U[d[at]] && !twoUOk(d)) setAlgorithm(d, { base: at, partner: { base: base + BLOCKS[1], first: true }, routing: base + C.abRouting }, 0);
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
    help: 'The input configuration: how many sources, and which units each feeds. The DP/2 takes a new one with Send (a preset load: sent as a parameter it would keep the old type\'s pages)',
  });
  for (let k = 0; k < 2; k++) {
    const list = cfgList(k);
    for (let n = 1; n < list.length; n++) {
      const pd = list[n];
      const [label] = cfgLabel(k, n);
      const key = `${o.prefix}c${k}_${n}`;
      if (pd.o >= C.size) {
        const u = pd.o - C.size;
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
        const rAt = o.base + C.abRouting;
        p.label = dryLabel(0);
        p.dynamic = (d) => (typeOf(d) !== k || !hasDry(d[rAt]) ? { hidden: true } : { label: dryLabel(d[rAt]) });
        p.help = 'The dry path or feedback amount (its name follows the routing; the parallel routing has none)';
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
    const pairFirst = i === 0 && at.length > 1;
    const pairSecond = at.length > 1 && i % 2 === 1;
    return unitParams({
      prefix: `${prefix}${LETTERS[i]}`, base, section: sectioned ? LETTERS[i] : undefined, card: at.length > 1 ? `Unit ${LETTERS[i]}` : 'Unit',
      u: live ? i : null,
      partner: pairFirst ? { base: at[i + 1], first: true } : pairSecond ? { base: at[i - 1], second: true } : null,
      routing: pairFirst ? C.abRouting : undefined,
      twoU: twoU ? (d) => twoU(d, i) : undefined,
    });
  });
}
// 2U algorithms: in the one source config only (as the factory Config presets hold them)
const twoUOk = (d) => d[C.type] === 0;
const editParams = [...configParams({ prefix: '', base: 0, section: 'config' }), ...configBypassParams(), ...presetUnits(CONFIG, '', true, true, twoUOk)];
function configBypassParams() {
  return LETTERS.map((l, u) => ({
    key: `bypass${l}`, label: `${l} bypassed`, group: 'Bypass', section: 'config', offset: C.status, shift: 2 * u, bits: 1, sendOnly: true,
    options: [[0, 'No'], [1, 'Yes']],
    help: `Whether unit ${l} is bypassed when this preset is loaded (the status byte of a Config preset; the unit's bypass controller switches it, so Send sends it). Any parameter change of a bypassed unit switches it on again`,
  }));
}
// 2U presets: their routing (the one source config's pages)
const routingParams = () => {
  const list = cfgList(0);
  return [C.abRouting, C.abDry].map((off) => {
    const n = list.findIndex((pd) => pd.o === off);
    const pd = list[n];
    const p = { key: `r${off}`, label: cfgLabel(0, n)[0], group: 'Routing', section: 'routing', offset: off, ...shape(pd, '', ''), help: cfgLabel(0, n)[0] };
    if (pd.ram !== undefined) {
      p.label = dryLabel(0);
      p.dynamic = (d) => (hasDry(d[C.abRouting]) ? { label: dryLabel(d[C.abRouting]) } : { hidden: true });
    } else if (isRouting(pd)) p.dynamic = pairRouting(p, off);
    return p;
  });
};

// ------------------------------------------------------------------ system
const SYS = SYSTEM.list.map((i, n) => ({ pd: ROM.system[n], label: SYSTEM.labels[n][0] }));
const PART_OF = (n) => (n < 21 ? Math.floor(n / 7) : null); // 0 A, 1 B, 2 Config
const PARTS = ['A', 'B', 'Config'];
const MAP_PC = (m) => 4 + 7 * m; // the map editor's program change number
const MAP_SEL = (m) => 5 + 7 * m; // ... and the preset it selects (written into the map)
const MAP_AT = (m) => 24 + 128 * m;
const SONG = { song: 35, step: 36, value: 37, at: 440, count: 20, steps: 5, goto: 200 };
const S_AT = { master: 408, wrap: 417, alt: 427, sysexReceive: 10, sysexId: 11, songNo: 437, songStep: 438 }; // bytes of the system dump
const PART_LABELS = ['Chan', 'MIDI is', 'Program Changes', 'Program Change Map', null, null, 'Bypass'];
/** The factory set the unit's ROM presets play (Use Alternate ROM Presets). */
const altOf = (sys) => !!sys?.[S_AT.alt];
/** The name of preset number n (0-199) of type t where it is known: RAM as read, ROM known. */
function nameOf(t, n, sys, ctx) {
  const i = (n % 100) % 50, half = n >= 100 ? 1 : 0;
  const nm = M.isRam(n) ? ctx?.names?.[OBJ_OF[t]]?.get?.(`${2 * half}:${i}`) : M.romName(t, 50 * half + i, altOf(sys));
  return String(nm ?? '').trim();
}
/** A map's choices: "Loads Preset 05" and the preset's name where it is known (a unit's map: 1U presets). */
const mapOptions = (t, sys, ctx) => optionsOf(ROM.system[5]).map(([v, x]) => { const nm = v < 200 ? nameOf(t, v, sys, ctx) : ''; return [v, nm ? `${x} ${nm}` : x]; });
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
      p.group = part < 2 ? `Unit ${PARTS[part]} MIDI` : 'Config MIDI';
      p.help = `${label} (system parameter ${n})`;
    } else if (n <= 34) { p.section = 'controllers'; p.group = n <= 22 ? 'Control channel' : n <= 30 ? 'DP2 controllers' : 'Footswitches'; }
    else { p.section = 'options'; p.group = n <= 39 ? 'SysEx' : 'Options'; }
    out.push(p);
  }
  const mapPd = ROM.system[5];
  for (let m = 0; m < 3; m++) {
    for (let i = 0; i < 128; i++) {
      const lo = i - (i % 16);
      out.push({
        key: `map${m}_${i}`, label: `Prog Change ${pad(i, 3)}`, section: `part${m}`, group: `Program change map ${pad(lo, 3)}-${pad(lo + 15, 3)}`,
        offset: MAP_AT(m) + i, map: m, pcn: i, ...shape(mapPd, '', ''),
        help: `Program change ${i} (as the DP/2 counts, from 0) on ${m < 2 ? `unit ${PARTS[m]}'s` : 'the Config'} channel selects this (with its map On)`,
        dynamic: (d, ctx) => ({ options: mapOptions(m === 2 ? CONFIG : 0, d, ctx) }),
      });
    }
  }
  const songPd = ROM.system[SONG.value];
  for (let s = 0; s < SONG.count; s++) {
    for (let k = 0; k < SONG.steps; k++) {
      const off = SONG.at + 5 * s + k;
      out.push({
        key: `song${s}_${k}`, label: `Step${pad(k + 1)}`, section: 'songs', group: `Song ${pad(s + 1)}`, offset: off, song: s, step: k, ...shape(songPd, '', ''),
        // GotoStep1 fills the steps after it
        set: (d, v) => { d[off] = v; if (v === SONG.goto) for (let j = k + 1; j < SONG.steps; j++) d[SONG.at + 5 * s + j] = SONG.goto; },
        help: `Song ${s + 1}, step ${k + 1}: the preset it calls up (GotoStep1 sets this step and the rest)`,
      });
    }
  }
  // the editors' last positions and the OS version: kept in the dump, not edited
  const pos = [[18, 'A map editor PC', 0], [19, 'B map editor PC', 0], [20, 'Config map editor PC', 0],
    [21, 'A map editor preset', 1], [22, 'B map editor preset', 1], [23, 'Config map editor preset', 1],
    [437, 'Song editor song', 2], [438, 'Song editor step', 3], [439, 'Song editor preset', 4]];
  const posPd = [ROM.system[4], ROM.system[5], ROM.system[SONG.song], ROM.system[SONG.step], ROM.system[SONG.value]];
  for (const [off, label, k] of pos) out.push({ key: `pos${off}`, label, section: 'options', group: 'Last used (read only)', offset: off, readOnly: true, ...shape(posPd[k], '', ''), help: 'Where the panel\'s map or song editor was left: in the dump, not edited here' });
  out.push({ key: 'os', label: 'OS version', section: 'options', group: 'Last used (read only)', offset: 0, size: 2, readOnly: true, format: (v) => `${v >> 8}.${pad(v & 0xff)}`, help: 'The OS version that sent the system dump' });
  return out;
}
const sysParams = systemParams();

// ------------------------------------------------------------------ demo mode: the unit as its OS acts
const ack = (dev, code = 0) => [0xf0, 0x0f, 0x40, 0x02, dev, 0x02, code, 0xf7];
/** What a parameter change of unit u does besides its value (OS 1.02): the unit leaves its bypass (not kill's choice);
 *  the 3.6 sec DDL's first change after a load clears the mark and stops a loop mode (nothing is recorded yet). */
export function touchUnit(d, u) {
  d[C.status] &= ~(1 << (2 * u));
  const base = BLOCKS[u];
  if (d[base] === LOOP_ALG && (d[base + LOOP_NEW] & 0x40)) {
    d[base + LOOP_NEW] = 0;
    if (d[base + LOOP_AT] > 1) d[base + LOOP_AT] = 1;
  }
}
/** Parameter change n of group `u` into an edit buffer / system copy, as the OS keeps it: null when illegal. */
export function applyParam(st, u, n, v) {
  if (u < CONFIG_UNIT) {
    const base = BLOCKS[u];
    const list = M.algList(st.edit[base]);
    const pd = list[n];
    if (!pd || M.isMeter(pd) || n === 0) return n === 0 && v < ALGS.length ? true : null; // param 0: never sent by the editor
    const r = rangeOf(pd);
    const x = r.signed ? s8(v & 0xff) : v;
    if ((pd.t & 0xbf) === 0x14 && x > (pd.a & 0xff)) return null;
    if (x < r.min || x > r.max) return null;
    touchUnit(st.edit, u);
    if (r.word) { st.edit[base + pd.o] = (v >> 8) & 0xff; st.edit[base + pd.o + 1] = v & 0xff; } else st.edit[base + pd.o] = v & 0xff;
    if ((pd.t & 0xbf) === 0x15 && pd.a === LOOP_MODE && v === 3) st.edit[base + pd.o] = 1; // Loop/Replay, no loop recorded: Loop/Muted
    return true;
  }
  if (u === CONFIG_UNIT) {
    const list = cfgList(st.edit[C.type]);
    const pd = list[n];
    if (!pd) return null;
    const r = rangeOf(pd);
    if (v < r.min || v > r.max) return null;
    if (pd.o >= C.size) { const b = 2 * (pd.o - C.size) + 1; st.edit[C.status] = (st.edit[C.status] & ~(1 << b)) | (v << b); return true; }
    if (isRouting(pd)) routingSet(st.edit, pd.o, v);
    else st.edit[pd.o] = v;
    return true;
  }
  if (u === SYSTEM_UNIT) {
    const pd = ROM.system[n];
    if (!pd || M.isMeter(pd)) return null;
    const r = rangeOf(pd);
    if (v < r.min || v > r.max) return null;
    st.system[pd.o] = v;
    const part = PART_OF(n);
    if (part !== null && n % 7 === 4) st.system[pd.o + 3] = st.system[MAP_AT(part) + v]; // the map editor shows the entry
    if (part !== null && n % 7 === 5) st.system[MAP_AT(part) + st.system[ROM.system[MAP_PC(part)].o]] = v;
    if (n === SONG.value) {
      const song = SONG.at + 5 * st.system[S_AT.songNo];
      st.system[song + st.system[S_AT.songStep]] = v;
      if (v === SONG.goto) for (let j = st.system[S_AT.songStep] + 1; j < SONG.steps; j++) st.system[song + j] = SONG.goto;
    }
    return true;
  }
  return null;
}
/** Can a preset of type t be loaded with this active unit and config type? */
export function autoLoads(t, active, type) {
  if (t === CONFIG) return active === CONFIG_UNIT;
  return active < CONFIG_UNIT && type === (t === 1 ? 0 : 1);
}
export function loadPreset(st, t, d) {
  st.edit.set(d.subarray(1, 17), 1); // the active unit's preset name
  if (t === CONFIG) { st.edit.set(d.subarray(17, SIZE[CONFIG]), 17); if (d[BLOCKS[0]] === TUNER) st.active = 0; }
  else if (t === 1) st.edit.set(d.subarray(17, 87), 17);
  else st.edit.set(d.subarray(17, 17 + UNIT_SIZE), BLOCKS[st.active]);
}
export function simulate(o = {}) {
  const st = {
    dev: o.dev ?? 0, system: M.initSystem(), edit: M.initEdit(), active: CONFIG_UNIT, mapPage: null,
    ram: [0, 1, 2].map((t) => [0, 1].map((h) => M.factoryBank(t, h, true))), // a cold start sets the RAM up from the alternate ROM presets
  };
  st.system[S_AT.sysexId] = st.dev;
  /** Preset number n (0-199): RAM, or the ROM set in use. */
  const presetOf = (t, n) => { const half = n >= 100 ? 1 : 0, i = (n % 100) % 50; return M.isRam(n) ? st.ram[t][half].subarray(SIZE[t] * i, SIZE[t] * (i + 1)) : M.factory(t, 50 * half + i, altOf(st.system)); };
  const chanOf = (part) => st.system[2 + 2 * part];
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 0x06 && b[4] === 0x01) return [[0xf0, 0x7e, st.dev, 0x06, 0x02, 0x0f, 0x40, 0x00, 0x02, 0x00, 0x00, 0x00, 0x01, 0x02, 0xf7]];
      if ((b[0] & 0xf0) === 0xc0) {
        const ch = b[0] & 15;
        if (st.system[S_AT.master] && st.system[7] && st.system[14] && chanOf(2) === ch) {
          if (st.mapPage !== null) { // the map editor on the display: the program change picks its entry
            st.system[18 + st.mapPage] = b[1];
            st.system[21 + st.mapPage] = st.system[MAP_AT(st.mapPage) + b[1]];
            return [];
          }
          const n = st.system[17] ? st.system[MAP_AT(2) + b[1]] : b[1];
          if (n < (st.system[17] ? 200 : 100)) { st.active = CONFIG_UNIT; loadPreset(st, CONFIG, presetOf(CONFIG, n)); }
        } else {
          // a unit's channel: a 1U preset with 2 Sources, a 2U one with 1 Source
          const u = [0, 1].find((k) => st.system[S_AT.master] && st.system[3 + 2 * k] && st.system[12 + k] && chanOf(k) === ch);
          const n = u === undefined ? -1 : st.system[15 + u] ? st.system[MAP_AT(u) + b[1]] : b[1], t = st.edit[C.type] ? 0 : 1;
          if (n >= 0 && n < (st.system[15 + u] ? 200 : 100)) { st.active = t ? 0 : u; loadPreset(st, t, presetOf(t, n)); }
        }
        return [];
      }
      const x = M.parse(b);
      if (!x || x.dev !== (st.system[S_AT.sysexId] & 15) || !st.system[S_AT.sysexReceive]) return [];
      const dev = x.dev;
      if (x.kind === 'param') {
        if (x.unit > SYSTEM_UNIT) return [ack(dev, 7)];
        const ok = applyParam(st, x.unit, x.n, x.v);
        if (ok === null) return [ack(dev, 7)];
        st.active = x.unit <= CONFIG_UNIT ? x.unit : st.active;
        st.mapPage = x.unit === SYSTEM_UNIT && PART_OF(x.n) !== null && [4, 5].includes(x.n % 7) ? PART_OF(x.n) : null;
        return [ack(dev, 0)];
      }
      if (x.kind === 'button' && x.n <= CONFIG_UNIT) { // the unit buttons and Config: the active one's again switches its bypass
        st.mapPage = null;
        if (x.up) return [ack(dev, 0)];
        const pair = TWO_U[st.edit[BLOCKS[0]]] === st.edit[BLOCKS[1]];
        const n = pair && x.n === 1 ? 0 : x.n;
        if (st.active === n) { const bits = n === CONFIG_UNIT || pair ? 5 : 1 << (2 * n); st.edit[C.status] = (st.edit[C.status] & bits) ? st.edit[C.status] & ~bits : st.edit[C.status] | bits; }
        st.active = n;
        return [ack(dev, 0)];
      }
      if (x.kind === 'button' || x.kind === 'knob') return [ack(dev, 0)];
      if (x.kind === 'request') {
        if (x.what === 'preset') return x.ok ? [M.presetDump(dev, x.t, x.n, presetOf(x.t, x.n))] : [ack(dev, 6)];
        if (x.what === 'bank') return x.ok ? [M.bankDump(dev, x.t, x.half, x.rom ? M.factoryBank(x.t, x.half) : st.ram[x.t][x.half], x.rom)] : [ack(dev, 6)];
        if (x.what === 'system') return [M.systemDump(dev, st.system)];
        if (x.what === 'edit') return [M.editDump(dev, st.active, st.edit)];
        return [];
      }
      if (x.kind === 'preset') {
        if (!M.isRam(x.n)) return [ack(dev, 6)];
        presetOf(x.t, x.n).set(x.data);
        if (!autoLoads(x.t, st.active, st.edit[C.type])) return [ack(dev, 10)];
        loadPreset(st, x.t, x.data);
        return [ack(dev, 0)];
      }
      if (x.kind === 'bank') { if (x.rom) return [ack(dev, 6)]; st.ram[x.t][x.half].set(x.data); return [ack(dev, 0)]; }
      if (x.kind === 'system') { st.system.set(x.data); return [ack(dev, 0)]; }
      return [];
    },
  };
}

// ------------------------------------------------------------------ pacing
/** The pause after a message (def.gapAfter): its time on the wire and the time the OS takes it, measured in the
 *  emulator (tools/ensoniq/dp2/check_editor.mjs): the same parameter again 10-13 ms, another parameter of the
 *  unit 50-83 ms, another unit 400-500 ms, a configuration parameter 500-840 ms, a system parameter 80-150 ms; a preset
 *  dump 1.7 s when only saved, 2.1-2.6 s loaded; a bank dump 1.6 s after its last byte, a system dump 3.3 s. A message
 *  that comes too soon is refused (error 03) and the unit then shows the error for a while, taking nothing: the pauses
 *  keep a margin. */
function gapAfter(bytes) {
  const wire = bytes.length * 0.32;
  if ((bytes[0] & 0xf0) === 0xc0) { unit.last = null; return wire + 3000; }
  const x = M.parse(bytes);
  if (!x) return 0;
  if (x.kind === 'param') {
    const last = unit.last;
    unit.last = { unit: x.unit, n: x.n };
    const same = last?.unit === x.unit && last.n === x.n;
    if (x.unit === CONFIG_UNIT) return wire + (x.n === 0 ? 4000 : 1200);
    if (x.unit === SYSTEM_UNIT) return wire + (same ? 40 : 200);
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
const liveOk = (d, u) => !unit.algs || unit.algs[u] === d[BLOCKS[u]];
const pending = (d) => (unit.algs ? range(0, 1).filter((u) => !liveOk(d, u)) : []);
/** The edit buffer as a Config preset (size byte, the name kept). */
const asConfig = (d) => { const o = Uint8Array.from(d.subarray(0, C.size)); o[0] = C.size; for (let i = 1; i < 17; i++) if (o[i] < 0x20) o[i] = 0x20; return o; };
function sent(d) { unit.algs = BLOCKS.map((o) => d[o]); unit.type = d[C.type]; unit.active = CONFIG_UNIT; }
const typeOk = (d) => unit.type === null || unit.type === d[C.type];
/** The four preset banks as the slots show them: [first number, writable]. */
const BANKS = [[0, 'RAM 00-49'], [1, 'ROM 50-99'], [2, 'RAM 00.-49.'], [3, 'ROM 50.-99.']];
const numberOf = (bank, i) => 50 * bank + i;
const RAM_NUMBERS = [...range(0, 49), ...range(100, 149)];
const targetOptions = (t) => (ctx) => RAM_NUMBERS.map((n) => { const nm = nameOf(t, n, sysOf(ctx), ctx); return [n, nm ? `${M.presetNo(n)} ${nm}` : M.presetNo(n)]; });
const editQuestion = (d, ctx) => {
  const n = unit.target;
  const was = nameOf(CONFIG, n, sysOf(ctx), ctx);
  return `${testWarning(testsIn(d, CONFIG))}Write this edit buffer${M.presetName(d) ? ` ("${M.presetName(d)}")` : ''} into RAM Config preset ${M.presetNo(n)}${was ? ` (now "${was}")` : ''} and load it? The DP/2 then runs both units as here.`;
};
/** Send and Store: Config made the active unit (so the DP/2 loads the Config preset it gets) by its input / output
 *  select, which the preset then replaces (its button would switch the bypass when Config is active already); the preset
 *  written into RAM preset n; then unit A's button: OS 1.02 gives the configuration parameters the new type's pages only
 *  when the active unit changes (checked in the emulator; the tuner makes A active itself, and the button would bypass
 *  it). A config select (Config parameter 0) is never sent: the OS then keeps the old type's pages and DSP routing. */
function configSend(dev, n, d) {
  const same = unit.type !== null && unit.type === d[C.type];
  sent(d);
  unit.active = 0;
  unit.mapPage = false;
  const input = cfgList(d[C.type])[1];
  const out = [M.param(dev, CONFIG_UNIT, 1, same ? d[input.o] : 0), M.presetDump(dev, CONFIG, n, asConfig(d))];
  return d[BLOCKS[0]] === TUNER ? out : [...out, M.button(dev, 0, false), M.button(dev, 0, true)];
}
const editSendAll = (d, ctx) => configSend(devOf(ctx), unit.target, d);

function sendEditParam(p, v, d, ctx) {
  const dev = devOf(ctx);
  if (p.sendOnly || p.isAlg) return [];
  if (p.cfgN !== undefined && typeOk(d)) unit.mapPage = false;
  if (p.cfgN !== undefined) return typeOk(d) ? [M.param(dev, CONFIG_UNIT, p.cfgN, v & 0xffff)] : [];
  if (p.u === null || p.u === undefined || !liveOk(d, p.u)) return [];
  if (d[C.status] !== undefined) { const was = d[p.offset]; touchUnit(d, p.u); if (p.a === LOOP_ALG && p.offset === BLOCKS[p.u] + LOOP_AT) d[p.offset] = was; }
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
async function readBank(api, t, half, rom = false) {
  const reply = await api.g.client.request(Uint8Array.from(M.requestBank(devOf(api.ctx), t, half, rom)), {
    match: (_x, raw) => { const y = M.parse(raw); return y?.kind === 'bank' && y.t === t && y.half === half && y.rom === rom; }, timeout: 15000,
  });
  return M.parse(reply.raw ?? reply).data;
}
/** A RAM bank's names from one bank dump (the ROM banks' are known). */
const scanBank = (t) => async (api, bank, onName) => {
  if (bank & 1) return;
  const d = await readBank(api, t, bank >> 1);
  for (let i = 0; i < 50; i++) onName(i, M.presetName(d.subarray(SIZE[t] * i, SIZE[t] * (i + 1))));
};
async function readPreset(api, t, n) {
  const reply = await api.g.client.request(Uint8Array.from(M.requestPreset(devOf(api.ctx), t, n)), {
    match: (_x, raw) => { const y = M.parse(raw); return y?.kind === 'preset' && y.t === t && y.n === n; }, timeout: 3000,
  });
  return M.parse(reply.raw ?? reply).data;
}
const romAt = (bank, i) => 50 * (bank >> 1) + i;
/** ROM preset i of a slot bank, from the unit. It sends its ROM presets as banks of 50 (up to 4 seconds, once); with Use
 *  Alternate ROM Presets = Yes it still sends the other set, so it is told to load the preset and its edit buffer is read. */
const romRead = new Map();
async function readRom(api, t, bank, i) {
  needsUnit(api, 'DP/2', 'its ROM presets');
  const half = bank >> 1, kept = api.g.demo ? new Map() : romRead;
  const alt = altOf(sysOf(api.ctx)), key = alt ? `a${t}/${romAt(bank, i)}` : `${t}/${half}`;
  if (!kept.has(key)) {
    api.g.setBusy?.(1, alt ? `Loading ${TYPES[t]} preset ${M.presetNo(numberOf(bank, i))}` : `Reading the ${TYPES[t]} ROM presets`);
    kept.set(key, alt ? await loadAndRead(api, t, numberOf(bank, i), M.romName(t, romAt(bank, i), true)) : await readBank(api, t, half, true));
  }
  const d = kept.get(key);
  return alt ? d.slice() : d.slice(SIZE[t] * i, SIZE[t] * (i + 1));
}
/** Load preset n of type t on the unit by program change, and read it from the edit buffer. A 1U preset needs the 2 Source
 *  configuration, a 2U one 1 Source: a ROM Config preset is loaded first where the unit has the other. Program changes that
 *  the map does not hold go through its entry 127, which is put back. */
async function loadAndRead(api, t, n, name) {
  const dev = devOf(api.ctx), sys = await readSystem(api);
  const send = async (list) => { for (const m of list) await api.g.client.send(Uint8Array.from(m)); };
  const sp = (k, v) => M.param(dev, SYSTEM_UNIT, k, v);
  const play = async (part, no) => {
    if (!sys[S_AT.master] || !sys[3 + 2 * part] || !sys[12 + part]) throw new Error(`The DP/2 loads this preset by program change: set MasterSwitch, "MIDI is" and Program Changes of ${PARTS[part]} to on (System page), or Use Alternate ROM Presets to No.`);
    const ch = sys[2 + 2 * part], map = MAP_AT(part), on = !!sys[15 + part];
    const pc = on ? Array.from(sys.subarray(map, map + 128)).indexOf(no) : no < 100 ? no : -1;
    const entry = (v) => [sp(MAP_PC(part), 127), sp(MAP_SEL(part), v)], leave = sp(7 * part, ch);
    if (pc >= 0) { await send([leave, [0xc0 | (ch & 15), pc]]); return; }
    await send([sp(3 + 7 * part, 1), ...entry(no), leave, [0xc0 | (ch & 15), 127], ...entry(sys[map + 127]), sp(3 + 7 * part, on ? 1 : 0), leave]);
  };
  unit.mapPage = false;
  if (t === CONFIG) await play(2, n);
  else {
    const want = t === 1 ? 0 : 1; // the config type
    if ((await readEdit(api))[C.type] !== want) await play(2, CONFIG_FOR[want]);
    await readEdit(api);
    if (unit.active !== 0) await send([M.button(dev, 0, false), M.button(dev, 0, true)]); // the active unit's own button would switch its bypass
    await play(0, n);
  }
  const e = await readEdit(api);
  if (M.presetName(e) !== name) throw new Error(`The DP/2 did not load preset ${M.presetNo(n)}: it holds "${M.presetName(e)}".`);
  const d = e.slice(0, SIZE[t]);
  d[0] = SIZE[t];
  return d;
}
/** A preset of the alternate ROM set with 1 Source, and one with 2 Sources. */
const CONFIG_FOR = [50, 83];
/** The program change that loads Config preset n (0-199) on the Config channel: the map's entry for it when the map is
 *  on, else n itself (0-99 only); none when the unit cannot be told (its Config channel off, program changes ignored).
 *  After a map entry was sent, the Config channel first (as it is): with its map editor on the display the DP/2 takes a
 *  program change as the entry to show and loads nothing. */
export function recallMessages(n, ctx) {
  const s = sysOf(ctx);
  if (!s[S_AT.master] || !s[7] || !s[14]) return [];
  const pc = s[17] ? Array.from(s.subarray(MAP_AT(2), MAP_AT(2) + 128)).indexOf(n) : n < 100 ? n : -1;
  if (pc < 0) return [];
  const leave = unit.mapPage ? [M.param(devOf(ctx), SYSTEM_UNIT, 14, s[6])] : [];
  unit.mapPage = false;
  return [...leave, [0xc0 | (s[6] & 15), pc]];
}

const EDIT_SECTIONS = [{ key: 'config', label: 'Config' }, ...LETTERS.map((l) => ({ key: l, label: `Unit ${l}` }))];
const edit = {
  key: 'edit', page: 'Edit buffer', icon: '◆', label: 'Edit buffer', size: C.size, cols: 3,
  init: () => M.initEdit(),
  params: editParams,
  sections: EDIT_SECTIONS,
  nameField: { length: 16, get: (d) => M.presetName(d), set: M.setName, chars: M.NAME_CHARS, label: 'Name', help: 'The name the Config preset gets when Send or Store writes it. Read, it is the name of the preset last loaded into the active unit' },
  warning: (ctx) => {
    const d = ctx?.data?.edit;
    const p = d ? pending(d) : [];
    const t = d && !typeOk(d);
    if (!p.length && !t) return null;
    const what = [t ? 'A new config type' : '', p.length ? `Unit${p.length > 1 ? 's' : ''} ${p.map((u) => LETTERS[u]).join(', ')}: a new algorithm` : ''].filter(Boolean).join('; ');
    const many = p.length + (t ? 1 : 0) > 1;
    return `${what}. The DP/2 takes ${many ? 'them' : 'it'} with Send; until then ${many ? 'their' : 'its'} changes are not sent.`;
  },
  note: () => `Changes go to the DP/2 at once. Send writes the edit buffer into RAM Config preset ${M.presetNo(unit.target)} and loads it (the only way the DP/2 changes an algorithm or the config type).`,
  target: {
    label: 'Config preset', title: 'The RAM Config preset Send writes (00-49, 00.-49.)',
    options: targetOptions(CONFIG),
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
  sendAll: { label: 'Send', title: 'Write the edit buffer into the RAM Config preset chosen above and load it (both algorithms)', question: editQuestion, build: editSendAll },
  slots: {
    label: 'Config presets', banks: BANKS,
    count: () => 50,
    slotLabel: (bank, i) => M.presetNo(numberOf(bank, i)),
    names: (bank, ctx) => (bank & 1 ? range(0, 49).map((i) => M.romName(CONFIG, romAt(bank, i), altOf(sysOf(ctx)))) : null),
    note: (bank) => (bank & 1 ? 'Edit reads the preset from the unit, which has to be connected. It also loads there (a program change on the Config channel; 50.-99. only when the Config map holds it), so store your changes first. The first one of a list takes about 4 seconds: the DP/2 sends all 50. With Use Alternate ROM Presets = Yes these are the alternate set, read one at a time.'
      : 'Edit reads a preset and loads it on the DP/2 (a program change on the Config channel; 00.-49. only when the Config map holds it); Store writes the edit buffer there and loads it.'),
    writable: (bank) => !(bank & 1),
    name: (d) => M.presetName(d),
    fetch: async (api, bank, i) => {
      const n = numberOf(bank, i);
      const d = bank & 1 ? await readRom(api, CONFIG, bank, i) : await readPreset(api, CONFIG, n);
      const out = recallMessages(n, api.ctx);
      if (out.length) { api.send(out); sent(d); }
      if (!(bank & 1)) unit.target = n;
      return d;
    },
    fetchName: async (api, bank, i) => (bank & 1 ? M.romName(CONFIG, romAt(bank, i), altOf(sysOf(api.ctx))) : M.presetName(await readPreset(api, CONFIG, numberOf(bank, i)))),
    scanBank: scanBank(CONFIG),
    recall: (bank, i, ctx) => recallMessages(numberOf(bank, i), ctx),
    store: (bank, i, ctx, d) => { unit.target = numberOf(bank, i); return configSend(devOf(ctx), unit.target, d); },
    storeQuestion: (bank, i, ctx, d) => { unit.target = numberOf(bank, i); return editQuestion(d, ctx); },
  },
  toSyx: (d, ctx) => M.presetDump(devOf(ctx), CONFIG, unit.target, asConfig(d)),
  fromSyx: (msgs) => {
    for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'edit') return x.data; if (x?.kind === 'preset' && x.t === CONFIG) return x.data; }
    return null;
  },
  toCommon: (d) => toCommon(d, CONFIG),
  fromCommon: (c, base) => fromCommon(c, base, CONFIG),
};

// ------------------------------------------------------------------ 1U / 2U presets
function presetObject(t) {
  const key = `preset${TYPES[t]}`;
  const units = UNIT_AT[t].length;
  const sections = t ? [...LETTERS.slice(0, units).map((l) => ({ key: l, label: `Unit ${l}` })), { key: 'routing', label: 'Routing' }] : undefined;
  const target = { n: 149 };
  const question = (n, d, ctx) => {
    const was = nameOf(t, n, sysOf(ctx), ctx);
    return `${testWarning(testsIn(d, t))}Write "${M.presetName(d)}" into RAM ${TYPES[t]} preset ${M.presetNo(n)}${was ? ` (now "${was}")` : ''}? The DP/2 also loads it when its active unit and configuration take a ${TYPES[t]} preset.`;
  };
  return {
    key, page: `${TYPES[t]} presets`, icon: '◇', label: `${TYPES[t]} preset`, size: SIZE[t], cols: 3, notLive: true,
    init: () => firstPreset(t),
    params: [...presetUnits(t, '', t > 0, false, null), ...(t ? routingParams() : [])],
    sections,
    nameField: { length: 16, get: (d) => M.presetName(d), set: M.setName, chars: M.NAME_CHARS, label: 'Name', help: 'ASCII 32-125 and the arrows → ←, as the DP/2 name page steps them; stored with the preset (Send, Store)' },
    note: () => `${units === 1 ? 'One unit' : `${units} units`}. Edited here; Send writes it into the RAM (${TYPES[t]} preset ${M.presetNo(target.n)})`,
    target: {
      label: `${TYPES[t]} preset`, title: `The RAM ${TYPES[t]} preset Send writes (00-49, 00.-49.)`,
      options: targetOptions(t),
      value: () => target.n,
      set: (v) => { target.n = Number(v); },
    },
    name: (d) => M.presetName(d),
    category: () => 'none',
    patchKinds: ['effect'],
    sendAll: { label: 'Send', title: `Write this preset into the RAM ${TYPES[t]} preset chosen above`, question: (d, ctx) => question(target.n, d, ctx), build: (d, ctx) => [M.presetDump(devOf(ctx), t, target.n, withSize(d, t))] },
    slots: {
      label: `${TYPES[t]} presets`, banks: BANKS,
      count: () => 50,
      slotLabel: (bank, i) => M.presetNo(numberOf(bank, i)),
      names: (bank, ctx) => (bank & 1 ? range(0, 49).map((i) => M.romName(t, romAt(bank, i), altOf(sysOf(ctx)))) : null),
      note: (bank) => (bank & 1 ? `Edit reads the preset from the unit, which has to be connected. The first one of a list takes up to 4 seconds: the DP/2 sends all 50. With Use Alternate ROM Presets = Yes it loads each preset instead, so store your changes first.` : `Edit reads a preset; Store writes the one edited here.`),
      writable: (bank) => !(bank & 1),
      name: (d) => M.presetName(d),
      fetch: async (api, bank, i) => { if (!(bank & 1)) target.n = numberOf(bank, i); return bank & 1 ? readRom(api, t, bank, i) : readPreset(api, t, numberOf(bank, i)); },
      fetchName: async (api, bank, i) => (bank & 1 ? M.romName(t, romAt(bank, i), altOf(sysOf(api.ctx))) : M.presetName(await readPreset(api, t, numberOf(bank, i)))),
      scanBank: scanBank(t),
      store: (bank, i, ctx, d) => { target.n = numberOf(bank, i); return [M.presetDump(devOf(ctx), t, target.n, withSize(d, t))]; },
      storeQuestion: (bank, i, ctx, d) => question(numberOf(bank, i), d, ctx),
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

// ------------------------------------------------------------------ the demo unit's presets
/** Made-up presets under the ROM's names: the algorithm a name says (else one after another), its start moved a little. */
const demoBanks = new Map();
M.demoRom.of = (t, alt) => {
  const k = `${t}${alt ? 'a' : ''}`;
  if (!demoBanks.has(k)) {
    const out = new Uint8Array(SIZE[t] * 100);
    for (let n = 0; n < 100; n++) {
      const d = M.newPreset(t), name = M.romName(t, n, alt);
      const named = OFFERED_1U.find((a) => a && name.includes(M.algName(a)));
      M.setName(d, name);
      UNIT_AT[t].forEach((at, u) => d.set(algDefaults(!u && named ? named : OFFERED_1U[1 + ((n * 7 + u * 5) % (OFFERED_1U.length - 1))], n + u + 1), at));
      if (t === CONFIG) d[C.type] = /^[1-4] Src/.test(name) ? Number(name[0]) - 1 : Number(n >= 50 || (alt && n === 33));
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
  const sp = (n, x) => M.param(dev, SYSTEM_UNIT, n, x);
  unit.mapPage = p.map !== undefined;
  if (p.map !== undefined) return [sp(MAP_PC(p.map), p.pcn), sp(MAP_SEL(p.map), v)];
  if (p.song !== undefined) return [sp(SONG.song, p.song), sp(SONG.step, p.step), sp(SONG.value, v)];
  return [sp(p.sn, v)];
}
async function readSystem(api) {
  const reply = await api.g.client.request(Uint8Array.from(M.requestSystem(devOf(api.ctx))), { match: (_x, raw) => M.parse(raw)?.kind === 'system', timeout: 4000 });
  return Uint8Array.from(M.parse(reply.raw ?? reply).data);
}
const SYS_SECTIONS = [
  { key: 'channels', label: 'MIDI channels' },
  ...PARTS.map((l, m) => ({ key: `part${m}`, label: m < 2 ? `Unit ${l}` : 'Config' })),
  { key: 'controllers', label: 'Controllers' }, { key: 'songs', label: 'Songs' }, { key: 'options', label: 'Options' },
];
const system = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: SYS_SIZE, cols: 4, autoLoad: true,
  init: () => M.initSystem(),
  params: sysParams,
  sections: SYS_SECTIONS,
  multi: {
    page: 'MIDI channels', label: 'Units', tab: 'channels', count: 3,
    section: (i) => `part${i}`,
    partLabel: (i) => (i < 2 ? `Unit ${PARTS[i]}` : 'Config'),
    columns: [
      { label: 'Channel', params: ['Chan'], role: 'channel' },
      { label: 'MIDI', params: ['MIDI is'], role: 'on' },
      { label: 'Program changes', params: ['Program Changes'] },
      { label: 'Map', params: ['Program Change Map'] },
      { label: 'Bypass controller', params: ['Bypass'] },
    ],
    note: 'Each unit and Config listen on their own channel; the control channel (Controllers) carries the DP2 controllers.',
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
  ['filter', /VCF|VandrPol|Rumble|Wah/],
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
      effects.delay = { type, level, ...(Number.isFinite(tm) ? { ms: tm, time: Math.min(1, tm / 3660) } : {}), ...(fb ? { feedback: Math.min(1, Math.abs(num(fb)) / 99) } : {}) };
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
    extra: { family: FAMILY, model: 'DP/2', type: TYPES[t], algorithms: units.map((b) => M.algName(b[0])), units: units.map((b) => Array.from(b)), data: Array.from(d.slice(0, SIZE[t])), match: hashBytes(d.slice(0, SIZE[t])) },
  };
}
/** Values inside the ranges the OS takes (a unit with an unknown algorithm: No Effect). */
export function fit(d, t) {
  const out = Uint8Array.from(d.subarray(0, SIZE[t]));
  for (const o of UNIT_AT[t]) {
    const a = out[o];
    if (!M.algExists(a)) { out.set(algDefaults(0), o); continue; }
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
  out[0] = t === CONFIG ? out[0] : SIZE[t];
  return out;
}
const OF_KIND = { reverb: [1, 2, 3, 5, 6], delay: [10, 9, 11], modulation: [21, 23, 24, 38, 39, 40] };
function fromCommon(c, base, t) {
  const r = emptyReport();
  const x = c?.extra;
  const blank = () => (t === CONFIG ? M.initEdit() : firstPreset(t));
  if (x?.family === FAMILY && Array.isArray(x.data) && x.type === TYPES[t] && x.data.length === SIZE[t]) {
    r.mapped.push(`${TYPES[t]} preset (exact)`);
    return { data: fit(Uint8Array.from(x.data, (y) => y & 0xff), t), report: tidyReport(r) };
  }
  const d = base?.length === SIZE[t] ? Uint8Array.from(base) : blank();
  if (c?.name) M.setName(d, String(c.name).slice(0, 16));
  const at = UNIT_AT[t];
  if (x?.family === FAMILY && Array.isArray(x.units)) {
    // another DP/2 preset type: its units in order (a 2U algorithm only where a pair starts)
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
    if (k === 'delay') { if (set(/Time$/, e.ms ?? (Number.isFinite(e.time) ? e.time * 3660 : NaN))) r.approximated.push('Delay time'); if (set(/Regen$/, Number.isFinite(e.feedback) ? e.feedback * 99 : NaN)) r.approximated.push('Delay regeneration'); }
    if (k === 'modulation') { if (set(/(LFO )?Rate$/, Number.isFinite(e.rate) ? e.rate * 99 : NaN)) r.approximated.push('Modulation rate'); }
    d.set(b, at[i]);
    r.mapped.push(`${k[0].toUpperCase()}${k.slice(1)} as ${M.algName(a)} in unit ${LETTERS[i]}`);
  });
  for (const k of want.slice(at.length)) r.dropped.push(`Effect ${k} (no unit left)`);
  for (const k of Object.keys(fx)) if (!want.includes(k) && k !== 'chorus') r.dropped.push(`Effect ${k}`);
  return { data: fit(d, t), report: tidyReport(r) };
}

// ------------------------------------------------------------------ messages by name, files
const bankName = (x) => BANKS[2 * x.half + (x.rom ? 1 : 0)][1];
const isOwn = (raw) => !!M.parse(raw);
function describe(raw) {
  const x = M.parse(raw);
  if (!x) return null;
  switch (x.kind) {
    case 'param': {
      const who = x.unit < CONFIG_UNIT ? `unit ${LETTERS[x.unit]}` : x.unit === CONFIG_UNIT ? 'Config' : 'System';
      const label = x.unit === SYSTEM_UNIT ? SYSTEM.labels[x.n]?.[0] : null;
      return `DP/2 ${who} parameter ${x.n}${label ? ` (${label})` : ''} = ${x.v}`;
    }
    case 'error': return `DP/2 ${x.code ? `error ${x.code}: ${M.ERRORS[x.code] ?? 'unknown'}` : 'ACK'}`;
    case 'button': return `DP/2 button ${x.n} ${x.up ? 'up' : 'down'}`;
    case 'request': return `DP/2 request ${x.what}${x.what === 'preset' ? ` ${TYPES[x.t] ?? x.t} ${M.presetNo(x.n)}` : x.what === 'bank' ? ` ${TYPES[x.t] ?? x.t} (${bankName(x)})` : ''}`;
    case 'preset': return `DP/2 ${TYPES[x.t]} preset ${M.presetNo(x.n)}: ${M.presetName(x.data)}`;
    case 'bank': return `DP/2 ${TYPES[x.t]} presets, ${bankName(x)}`;
    case 'system': return 'DP/2 system parameters';
    case 'edit': return `DP/2 edit buffer (active: ${['A', 'B', 'Config'][x.unit] ?? x.unit})`;
    default: return `DP/2 ${x.kind}`;
  }
}
function libraryItems(msgs) {
  const items = [];
  for (const raw of msgs) {
    const x = M.parse(raw);
    if (x?.kind === 'preset') items.push({ key: String(items.length), label: `${TYPES[x.t]} ${M.presetNo(x.n)}`, name: M.presetName(x.data), object: OBJ_OF[x.t], data: x.data, msgs: [raw] });
    else if (x?.kind === 'bank') {
      for (let n = 0; n < 50; n++) {
        const d = x.data.slice(SIZE[x.t] * n, SIZE[x.t] * (n + 1));
        items.push({ key: String(items.length), label: `${TYPES[x.t]} ${M.presetNo(100 * x.half + (x.rom ? 50 : 0) + n)}`, name: M.presetName(d), object: OBJ_OF[x.t], data: d, msgs: [Uint8Array.from(M.presetDump(x.dev, x.t, 100 * x.half + n, d))] });
      }
    } else if (x?.kind === 'system') items.push({ key: String(items.length), label: 'System', name: '', object: 'system', data: x.data, msgs: [raw] });
    else if (x?.kind === 'edit') items.push({ key: String(items.length), label: 'Edit buffer', name: M.presetName(x.data), object: 'edit', data: x.data, msgs: [raw] });
  }
  return items;
}
// a bank's reply: its time on the wire and a third as long again (the OS between its bytes, measured in the emulator)
const bankRequest = ([t, half]) => ({
  label: `${TYPES[t]} presets ${half ? '00.-49.' : '00-49'}`, group: 'the RAM presets', entry: `${TYPES[t]} presets ${half ? '00.-49.' : '00-49'} (RAM)`, bytes: (ctx) => M.requestBank(devOf(ctx), t, half), expect: 1, timeout: 15000, seconds: ((SIZE[t] * 100 + 8) / 3125) * 4 / 3,
  accept: (raw) => { const x = M.parse(raw); return x?.kind === 'bank' && x.t === t && x.half === half && !x.rom; },
});
const RAM_BANKS = [2, 0, 1].flatMap((t) => [[t, 0], [t, 1]]);

export default {
  coverage: `Edits the DP/2's edit buffer live (units A and B: every parameter of every algorithm, with the page names and value texts its display shows; the configuration, routing, dry path and bypass modes), changes algorithms through a Config preset load, reads and writes its 100 RAM presets of each type (Config, 1U, 2U), has the ROM presets from its EPROM, and edits the system parameters (the units' MIDI channels, program change maps, controllers, footswitches, songs). Validated in an emulator of its OS (v${FIRMWARE.version}), not on hardware.`,
  sysex: { manufacturer: [0x0f], model: 0x40, deviceIdDefault: 0 },
  unitSetup: [
    { name: 'MIDI SysEx ID', value: 'the Device ID here + 1 (01 = ID 0)', where: 'SYSTEM, then the Right Arrow button to the "MIDI SysEx ID" page', need: 'everything this editor reads and sends.', required: true, more: 'The DP/2 takes and answers SysEx with its own ID only. Its page counts 01-16; the Device ID on this page counts from 0.' },
    { name: 'SysEx Receive', value: 'Enabled', where: 'SYSTEM, the "MIDI SysEx ID" page, its second value (Receive)', need: 'everything this editor reads and sends.', required: true },
    { name: 'Config MIDI, Program Changes, MasterSwitch', value: 'Enabled, Received, On', where: 'SYSTEM, the "Config Chan" pages and "MIDI Prog Change MasterSwitch"', need: 'loading a Config preset from here (Edit on a preset).', more: 'These can also be set from this editor: System page, MIDI channels and Options.' },
  ],
  minGap: 20,
  gapAfter,
  requests: [
    { label: 'Edit buffer', bytes: (ctx) => M.requestEdit(devOf(ctx)), timeout: 3000 },
    { label: 'System parameters', bytes: (ctx) => M.requestSystem(devOf(ctx)), timeout: 4000 },
    ...RAM_BANKS.map(([t, half]) => ({ label: `${TYPES[t]} presets ${half ? '00.-49.' : '00-49'} (RAM)`, bytes: (ctx) => M.requestBank(devOf(ctx), t, half), timeout: 15000 })),
  ],
  fullDump: [
    ...RAM_BANKS.map(bankRequest),
    { label: 'System parameters', group: 'the system', entry: 'System parameters', bytes: (ctx) => M.requestSystem(devOf(ctx)), expect: 1, timeout: 4000, seconds: 0.6, accept: (raw) => M.parse(raw)?.kind === 'system' },
  ],
  identity: (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x0f && raw[6] === 0x40 && raw[7] === 0x00 && raw[8] === 0x02,
  isOwn,
  recognise: (raw) => { const x = M.parse(raw); return ['preset', 'bank', 'system', 'edit'].includes(x?.kind); },
  describe,
  libraryItems,
  sendQuestion,
  simulate,
  objects: [edit, preset1, preset2, system],
  midiNotes: [
    'SysEx header F0 0F 40 02 dd, dd = the MIDI SysEx ID - 1 (System page "MIDI SysEx ID", Receive Enabled). Data bytes go as two nybbles each.',
    'Parameter change 01 (unit 0 A, 1 B, 2 Config, 3 System; parameter number as the unit counts its pages; value word, an 8-bit value with MSB 0). The unit answers each command and dump with 02 ee (00 ACK, 03 busy, 06 illegal argument, 07 illegal value, 0A saved but not loaded).',
    'A new algorithm or config type is not sent as a parameter: the DP/2 stores it but keeps the old one\'s pages and DSP program. Send makes Config the active unit and writes the edit buffer as a Config preset, which the DP/2 then loads.',
    'Requests: 10 t n (a RAM preset, t 0-2 = 1U, 2U, Config, +40 for 00.-49.; n 0-49), 11 t (a bank of 50: +10 ROM, +40 the second hundred), 13 system, 15 edit buffer. Dumps: 20 t n, 21 t, 23 (544 bytes), 25 u (edit buffer, sent only).',
    'A preset dump is saved into RAM and loaded when it suits the active unit and configuration (Config: Config active; 2U: a unit active in One Source; 1U: a unit active in Two Source).',
    'Program change n on the Config channel loads Config preset n (00-99) through the Config program change map when it is On (the map reaches all 200).',
  ],
};

export const _test = { unit, edit, preset1, preset2, system, editParams, sysParams, toCommon, fromCommon, describe, libraryItems, gapAfter, rangeOf, shape, setAlgorithm, recallMessages, OFFERED_1U, OFFERED_2U, NO_PRESET, TEST_ALGS, algDefaults, sendQuestion, testsIn };
