// Ensoniq DP Pro (two-processor effects unit, OS v1.10): the editor from its OS (see docs/devices/ensoniq-dppro.md). Two
// effect processors (ESP-A, ESP-B), 42 algorithms with 255 factory variations, 6 routings, 256 RAM and 134 ROM presets.
// Every name, range, value text, variation and system item is what the OS's own routines give (ensoniq-dppro-fw.js,
// written by tools/ensoniq/dppro/dppro_fw.mjs); the layout and messages are in ensoniq-dppro-common.js; all of it is
// checked against the OS in the emulator (tools/ensoniq/dppro/check_editor.mjs).
//   preset   the DP Pro takes no parameter changes and has no edit buffer message: a preset is edited here, and Send
//            writes it into the RAM preset chosen on the page, then loads it with a program change
//   system   one dump of 992 bytes: read when the unit connects, sent whole
// The unit answers each dump with 02 00 (stored); after a program change it is busy for up to 1.5 s (gapAfter).

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import { programList } from '../generic/program-list.js';
import { blockChain } from './fx-blocks.js';
import { FIRMWARE } from './ensoniq-dppro-fw.js';
import { needsUnit } from './unit-presets.js';
import * as M from './ensoniq-dppro-common.js';

const { SIZE, SYS_SIZE, LETTERS, BANKS, ALGS, MIXERS, TEXTS, TABLES, SYS, P, K, S, SONG, FINDER } = M;
const FAMILY = 'ensoniq-dppro';
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const devOf = (ctx) => (ctx?.deviceId ?? 0) & 0x7f;
const pad = (n, k = 3) => String(n).padStart(k, '0');

/** What the editor knows of the unit: the RAM preset Send writes, and whether the system page holds the unit's data. */
const unit = { target: M.indexOf(1, 127), sysRead: false, old: false };
/** The system settings as the unit sent them. OS 1.00 leaves filler (4E71) where 1.10 keeps its last settings. */
const readSystem = (d) => { unit.sysRead = true; unit.old = M.word(d, 77) > 1; return Uint8Array.from(d); };
const sysOf = (ctx) => (ctx?.data?.system?.length === SYS_SIZE ? ctx.data.system : M.initSystem());
const cntlrsOf = (sys) => range(0, 15).map((n) => M.word(sys, S.cntlr + n));

// ------------------------------------------------------------------ controls
const NUMBER = /^[+-]?(\d+(\.\d+)?|\.\d+)\s*[a-z%"]*( wet| dry)?$/i;
const shapes = new Map();
/** A firmware parameter as a control: a list for names, else a knob that shows and takes the unit's texts. */
function shape(p) {
  if (!shapes.has(p.i)) {
    const out = { size: p.word ? 2 : 1, min: p.min, max: p.max };
    const n = p.max - p.min + 1;
    const texts = n <= 40 ? range(p.min, p.max).map((v) => M.valueText(p, v)) : null;
    if (texts && (n <= 6 || /Tap[LR]$/.test(p.name) || texts.filter((t) => !NUMBER.test(t)).length > 2)) out.options = texts.map((t, i) => [p.min + i, t]);
    else {
      out.format = (v) => M.valueText(p, v);
      out.parse = (text) => M.parseValue(p, text);
      out.knobScale = 'raw';
      out.control = 'knob';
    }
    shapes.set(p.i, out);
  }
  return shapes.get(p.i);
}

// ------------------------------------------------------------------ cards: parameters of one block together
const BAND = { Lo: 'Low band', Mid: 'Middle band', Hi: 'High band' };
/** [card, label] of a parameter of algorithm a: names that start alike share a card, which carries that start. */
export function place(a, name) {
  const id = ALGS[a].id.join(':');
  let m;
  if ((m = /^([LR])-(Tap|V)(\d) (.+)$/.exec(name))) return [`${m[1] === 'L' ? 'Left' : 'Right'} ${m[2] === 'Tap' ? 'tap' : 'voice'} ${m[3]}`, m[4]];
  if (id === '12:0' && (m = /^([LR])-(.+)$/.exec(name))) return [m[1] === 'L' ? 'Left gate' : 'Right gate', m[2]];
  if ((m = /^(?:Dly|Voice)(\d) (.+)$/.exec(name))) return [`${name.startsWith('Dly') ? 'Delay' : 'Voice'} ${m[1]}`, m[2]];
  if (id === '10:9' && (m = /^(Lo|Mid|Hi) (.+)$/.exec(name))) return [BAND[m[1]], m[2]];
  if (id === '16:1' && (m = /^(Lo|Hi) (.+)$/.exec(name))) return [`${m[1]} rotor`, m[2]];
  if (id === '18:7' && (m = /^(Mid \d) (.+)$/.exec(name))) return [m[1], m[2]];
  if ((m = /^LFO 2 (.+)$/.exec(name))) return ['LFO 2', m[1]];
  if ((m = /^LFO (.+)$/.exec(name))) return ['LFO', m[1]];
  if ((m = /^Master (.+)$/.exec(name))) return ['Master', m[1]];
  if (/^(EQ |LoShelf|HiShelf|Mid \d |\d+(\.\d)?k?Hz Gain|BW Def|HPF Cutoff|LPF Cutoff|Pre HP|Lo Cut|Hi Cut)/.test(name)) return ['EQ', name];
  if (/^(Regen|Cross-Regen|Infinite Hold)/.test(name)) return ['Regeneration', name];
  if (/^Diffus/.test(name)) return ['Diffusion', name];
  if (/^Delay\d Time$/.test(name)) return ['Delay lines', name];
  if (/^Mod \d /.test(name)) return ['Delay modulation', name];
  if (/^Env \d Level$/.test(name)) return ['Envelope', name];
  if (/^ER \d /.test(name)) return ['Early reflections', name];
  if ((m = /^Dist (.+)$/.exec(name)) || /^Post VCF/.test(name)) return ['Distortion', name];
  if (/^SC /.test(name)) return ['Side chain', name];
  if (/^(Play Tr|Play Th|Play Hy|Record)/.test(name)) return ['Triggers', name];
  if ((m = /^(Sine|Impulse|Noise|Thru) /.exec(name))) return [m[1] === 'Thru' ? 'Input path' : `${m[1]} generator`, name];
  if (/^(Source|Receiver) /.test(name)) return ['Source and receiver', name];
  return ['Main', name];
}

// ------------------------------------------------------------------ preset parameters
const MENU = ALGS.map((_, a) => [a, M.algName(a)]); // in the unit's order
const varNames = ALGS.map((A) => A.vars.map((v, i) => [i, M.tidy(v[0])]));
const USER = [-1, 'Own settings'];
// the page limits a choice to the parameter's own options before its dynamic ones: these hold every number there is
const ANY_VARIATION = [USER, ...range(0, Math.max(...ALGS.map((A) => A.vars.length)) - 1).map((v) => [v, `Variation ${v + 1}`])];
const ANY_DEST = [[0, 'Off'], ...range(1, 0x13 + Math.max(...ALGS.map((A) => A.mods))).map((n) => [n, `Parameter ${n}`])];
const ANY_NUMBER = [[0xff, 'None'], ...range(0, Math.max(...ALGS.flatMap((A) => A.list.map((x) => x[1])))).map((n) => [n, `Parameter ${n}`])];

function sideParams(s) {
  const L = LETTERS[s], out = [];
  const now = (d) => M.algOf(d, s);
  out.push({
    key: `alg${L}`, label: 'Algorithm', group: 'Algorithm', section: L, offset: P.alg[s], options: MENU, control: 'list',
    get: now, set: (d, v) => { if (ALGS[v] && v !== now(d)) M.loadAlgorithm(d, s, v, 0); },
    dynamic: (d) => (now(d) < 0 ? { options: [[-1, 'Unknown algorithm'], ...MENU] } : {}),
    help: `The effect of ESP-${L}. A new one starts with its first factory variation.`,
  });
  out.push({
    key: `var${L}`, label: 'Variation', group: 'Algorithm', section: L, offset: P.alg[s] + 2, options: ANY_VARIATION, control: 'list',
    get: (d) => M.variationOf(d, s), set: (d, v) => { const a = now(d); if (a >= 0 && v >= 0) M.loadAlgorithm(d, s, a, v); },
    dynamic: (d) => (now(d) <= 0 ? { hidden: true } : { options: [USER, ...varNames[now(d)]] }),
    help: 'The algorithm\'s factory settings: choosing one replaces its parameters, its modulators and its Tweak knob. "Own settings" once anything is changed.',
  });
  for (const [a, A] of ALGS.entries()) {
    A.list.forEach(([i, no], k) => {
      const p = M.par(i);
      if (!M.shown(p)) return;
      const [group, label] = place(a, p.name);
      out.push({
        key: `${L}${a}_${no}`, label, group, section: L, offset: M.algAt(s, a, k), a, no, side: s, ...shape(p),
        help: `${p.name} (${M.algName(a)})${p.tempo ? ': the lowest values follow the tempo, in beats' : ''}`,
        dynamic: (d) => (now(d) === a && M.algShownIn(d, s, a, no) ? {} : { hidden: true }),
      });
    });
  }
  MIXERS[s].list.forEach(([i], k) => {
    const p = M.par(i);
    out.push({
      key: `mix${L}${k}`, label: p.name, group: `ESP-${L} inputs and output`, section: 'routing', offset: P.block[s] + k, ...shape(p), help: MIX_HELP[k],
      dynamic: (d) => (M.mixShown(s, k, d[P.routing]) ? {} : { hidden: true }),
    });
  });
  return out;
}
const MIX_HELP = [
  'Level of the analog inputs', 'Left / right balance of the analog inputs', 'Level of the digital input', 'Left / right balance of the digital input',
  'Level of the signal from the other processor', 'Left / right balance of the signal from the other processor', 'Output level of this processor', 'Its dry and effect signal',
];

/** Destinations a modulator can reach now: [[number, name]]. */
function destOptions(d, s, keep) {
  const out = [[0, 'Off']];
  const tempo = (n) => (M.onTempo(d, M.destOf(d, s, n)) ? ' [Tempo]' : '');
  MIXERS[s].list.forEach(([i], k) => { if (M.mixShown(s, k, d[P.routing]) || keep === k + 1) out.push([k + 1, M.par(i).name]); });
  const a = M.algOf(d, s);
  if (a >= 0) ALGS[a].list.slice(0, ALGS[a].mods).forEach(([i, no], k) => { const p = M.par(i); if ((M.shown(p) && M.algShownIn(d, s, a, no)) || keep === k + 0x14) out.push([k + 0x14, (p.name || `Parameter ${no}`) + tempo(k + 0x14)]); });
  if (keep && !out.some(([v]) => v === keep)) out.push([keep, `Parameter ${keep} (not in this algorithm)`]);
  return out;
}
/** What a DP controller is set to, as the unit writes it: a foot switch counts only while its own setting is DP Cntlr. */
const cntlrText = (sys, n, v) => {
  if (v >= 5 && v <= 8 && M.word(sys, S.ftsw[v > 6 ? 1 : 0]) !== 1) return `${v > 6 ? 'R' : 'L'} FootSw N/A`;
  return M.tidy(M.unfold(TABLES[SYS.find((x) => x[0] === S.cntlr + n)[4]], v));
};
const sourceOptions = (sys) => range(0, 15).map((n) => [n, `DP Cntr${n + 1} (${cntlrText(sys, n, M.word(sys, S.cntlr + n))})`]);
const SOURCES = sourceOptions(M.initSystem());
const list = (a) => a.map((t, i) => [i, t]);

function modParams(s) {
  const L = LETTERS[s], out = [], section = `mod${L}`;
  for (let m = 0; m < M.MODS; m++) {
    const o = M.modAt(s, m), group = `Modulator ${m + 1}`, key = (k) => `m${L}${m}${k}`;
    const dest = (d) => M.destOf(d, s, M.destNumber(d, s, m));
    const off = (d) => !dest(d);
    const held = (d) => { const x = dest(d); return !x || M.onTempo(d, x); };
    out.push(
      { key: key('src'), label: 'Source', group, section, offset: o, bits: 4, options: SOURCES, control: 'list', dynamic: (d, ctx) => ({ options: sourceOptions(sysOf(ctx)) }), help: 'One of the 16 DP controllers; the System page says what each is' },
      {
        key: key('dest'), label: 'Destination', group, section, offset: o + 1, options: ANY_DEST, control: 'list',
        get: (d) => M.destNumber(d, s, m), set: (d, v) => { if (v !== M.destNumber(d, s, m)) M.setDest(d, s, m, v); },
        dynamic: (d) => ({ options: destOptions(d, s, M.destNumber(d, s, m)) }),
        help: 'The parameter it moves. A new one starts with a tenth of the parameter\'s range, as on the unit. [Tempo]: it is set in beats and stays there; give it a time or rate first.',
      },
      { key: key('min'), label: 'Source min', group, section, offset: o + 2, min: 0, max: 127, dynamic: (d) => (off(d) ? { hidden: true } : {}), help: 'The source value where the movement starts' },
      { key: key('max'), label: 'Source max', group, section, offset: o + 3, min: 0, max: 127, dynamic: (d) => (off(d) ? { hidden: true } : {}), help: 'The source value where the movement ends' },
      { key: key('map'), label: 'Map', group, section, offset: o, shift: 4, bits: 4, options: list(TEXTS.maps), dynamic: (d) => (off(d) ? { hidden: true } : {}), help: 'The curve from source to destination; + adds the reverse half' },
      {
        key: key('method'), label: 'Method', group, section, offset: o + 1, options: [[0, 'Additive'], [1, 'Absolute']],
        get: (d) => (M.isAbsolute(d, s, m) ? 1 : 0), set: (d, v) => M.setMethod(d, s, m, !!v),
        dynamic: (d) => { const x = dest(d); return held(d) ? { hidden: true } : x.p.absolute ? { options: [[1, 'Absolute']] } : {}; },
        help: 'Additive moves the parameter around its setting; Absolute runs it from one value to another',
      },
      {
        key: key('range'), label: 'Range', group, section, offset: o + 6, min: 0, max: 200, control: 'knob', knobScale: 'raw',
        get: (d) => { const x = dest(d); return x ? M.additive(x.p).step(M.amounts(d, s, m)[1]) : 0; },
        set: (d, v) => { const x = dest(d); if (!x || M.isAbsolute(d, s, m)) return; const A = M.additive(x.p); if (A.step(M.amounts(d, s, m)[1]) !== v) M.setAmount(d, s, m, 1, A.value(v)); },
        format: (v) => `${v}`,
        dynamic: (d) => { const x = dest(d); if (held(d) || M.isAbsolute(d, s, m)) return { hidden: true }; const A = M.additive(x.p); return { max: A.steps, format: A.text }; },
        help: 'How far it moves the parameter, in percent of the parameter\'s range; negative turns it round',
      },
      ...[0, 1].map((k) => ({
        key: key(k ? 'to' : 'from'), label: k ? 'Destination max' : 'Destination min', group, section, offset: o + 4 + 2 * k, size: 2, min: 0, max: 21820, control: 'knob', knobScale: 'raw',
        get: (d) => M.amounts(d, s, m)[k], set: (d, v) => { if (M.isAbsolute(d, s, m)) M.setAmount(d, s, m, k, v); },
        dynamic: (d) => { const x = dest(d); if (held(d) || !M.isAbsolute(d, s, m)) return { hidden: true }; const r = M.modRange(x.p); return { ...r, format: (v) => M.valueText(x.p, v), parse: (t) => { const v = M.parseValue(x.p, t); return v === null ? null : Math.max(r.min, v); } }; },
        help: k ? 'The parameter\'s value at Source max' : 'The parameter\'s value at Source min',
      })),
    );
  }
  out.push({ key: `knob${L}`, label: 'Knob', group: 'Tweak page', section, offset: P.block[s] + K.knob, min: 0, max: 127, help: `Where the front panel's Tweak knob ${s + 1} stands when the preset is loaded (Knob Mod Value)` });
  for (let t = 0; t < 8; t++) {
    const o = P.block[s] + K.tweak + t;
    out.push({
      key: `tw${L}${t}`, label: `${L}${t + 1}`, group: 'Tweak page', section, offset: o, options: ANY_NUMBER, control: 'list',
      dynamic: (d) => {
        const a = M.algOf(d, s), now = d[o];
        const opts = a < 0 ? [] : ALGS[a].list.filter(([i, no]) => M.shown(M.par(i)) && (M.algShownIn(d, s, a, no) || no === now)).map(([i, no]) => [no, M.par(i).name]);
        if (now !== 0xff && !opts.some(([v]) => v === now)) opts.push([now, `Parameter ${now}`]);
        return { options: [[0xff, 'None'], ...opts] };
      },
      help: `The algorithm's parameter on the TWEAK page as ${L}${t + 1}`,
    });
  }
  return out;
}

function lfoParams() {
  return [0, 1].flatMap((n) => {
    const o = P.lfo[n], group = `LFO ${n + 1}`, section = 'lfo';
    return [
      { key: `lfo${n}rate`, label: 'Rate', group, section, offset: o, options: list(TEXTS.lfoRates), help: 'In beats of the system tempo, or in Hz' },
      { key: `lfo${n}shape`, label: 'Shape', group, section, offset: o + 1, bits: 4, options: list(TEXTS.lfoShapes) },
      {
        key: `lfo${n}phase`, label: 'Phase', group, section, offset: o + 1, options: range(0, 8).map((u) => [u, `${u > 4 ? '+' : ''}${45 * u - 180} deg`]), control: 'list',
        get: (d) => { const u = (d[o + 1] >> 4) + 4; return u > 8 ? u - 9 : u; },
        set: (d, u) => { d[o + 1] = (d[o + 1] & 0x0f) | (((u + 5) % 9) << 4); },
        dynamic: (d) => (d[o] < 20 ? {} : { hidden: true }),
        help: 'Where it starts against the beat (tempo rates only)',
      },
    ];
  });
}
const flags = (off, names, key, group, help) => names.map((t, i) => ({
  key: `${key}${i}`, label: t.replace(/^\*/, ''), group, section: 'finder', offset: off, size: 2, shift: i, bits: 1, options: [[0, 'No'], [1, 'Yes']], control: 'switch', help,
}));

const presetParams = [
  {
    key: 'routing', label: 'Routing', group: 'Routing', section: 'routing', offset: P.routing, options: list(TEXTS.routings), control: 'list',
    help: 'How the two processors are connected',
  },
  ...sideParams(0), ...modParams(0), ...sideParams(1), ...modParams(1), ...lfoParams(),
  ...flags(P.fx, TEXTS.fx, 'fx', 'Effect types', 'The effect types the Finder shows this preset under'),
  ...flags(P.app, TEXTS.app, 'app', 'Applications', 'The applications the Finder shows this preset under'),
];
const ROUTE_TEXT = [
  'ESP-A feeds ESP-B.', 'ESP-A feeds ESP-B, and ESP-B feeds back into ESP-A.', 'Both processors get the inputs; their stereo outputs are mixed.',
  'Both processors get the inputs; ESP-A goes to the left output, ESP-B to the right.', 'ESP-A runs the left channel, ESP-B the right.', 'ESP-A runs the left channel, ESP-B the right; the outputs are mixed in stereo.',
];
/** The routing as blocks, with the algorithms' names. */
function drawRouting({ data }) {
  const r = data[P.routing], A = { label: 'ESP-A', sub: M.algName(M.algOf(data, 0)) }, B = { label: 'ESP-B', sub: M.algName(M.algOf(data, 1)) };
  const box = document.createElement('div');
  const line = document.createElement('div');
  line.className = 'small muted';
  line.textContent = ROUTE_TEXT[r] ?? '';
  if (r <= 1) box.append(blockChain([A, B]));
  else { const row = document.createElement('div'); row.className = 'row'; row.append(blockChain([A], { w: 130 }), blockChain([B], { w: 130 })); box.append(row); }
  box.append(line);
  return box;
}

// ------------------------------------------------------------------ system parameters
const SYS_AT = {
  Audio: { section: 'audio', ix: [0, 1, 3, 4, 6, 72, 73, 74, 79, 80] },
  'MIDI channels': { section: 'midi', ix: [9, 10, 11] },
  SysEx: { section: 'midi', ix: [8, 13] },
  Messages: { section: 'midi', ix: [12, 77, 78, 14, 15, 22] },
  Tempo: { section: 'audio', ix: [17, 18, 21, 19, 20] },
  'DP controllers': { section: 'controllers', ix: range(48, 63) },
  Footswitches: { section: 'controllers', ix: [42, 43] },
  'Tweak knobs and bypass over MIDI': { section: 'controllers', ix: [44, 45, 46, 47] },
  Options: { section: 'options', ix: [66, 67, 68, 69, 64, 65, 70, 76] },
};
const SYS_HELP = {
  0: 'The inputs in use. The digital ones need the digital I/O option; without it the unit goes back to Analog', 1: 'The sample rate: 44.1 or 48 kHz with the analog input. With a digital input the unit follows its clock', 8: 'The unit answers SysEx with this ID only (and with 127); the Device ID on the Connect page must match',
  9: 'Program changes, bank selects and the Tweak knobs\' controllers come in on this channel', 10: 'Controllers for the modulators of ESP-A', 11: 'Controllers for the modulators of ESP-B',
  12: 'No: the unit takes no MIDI at all, SysEx included', 13: 'No: this editor can neither read nor write', 22: 'Use Map: a program change loads the preset the program map gives',
  64: 'Stops Save on the front panel; presets sent over MIDI are stored all the same', 70: 'Which lists load as the knob turns', 76: 'Yes: unused RAM presets are listed too',
  79: 'The lowest frequency the parameters offer on the unit', 80: 'The highest gain the parameters offer on the unit',
};
const slotOfIndex = (v) => (v > 0 && v <= M.PRESET_COUNT ? M.ofIndex(v - 1) : null);
const ROM_NAMES = new Map([2, 3].flatMap((b) => range(0, BANKS[b][2] - 1).map((n) => [`${b}:${n}`, M.romName(b, n).trim()])));
/** A preset picked in the system's lists: 0 none, then every preset by number and name. */
const presetPick = (off) => {
  const label = (v) => { const at = slotOfIndex(v); return at ? M.presetNo(...at) : 'None'; };
  const base = { object: 'preset', values: range(0, M.PRESET_COUNT), label, slot: slotOfIndex };
  return {
    offset: off, size: 2, control: 'list', ...programList({ ...base, names: ROM_NAMES }),
    dynamic: (d, ctx) => ({ options: programList({ ...base, names: { get: (k) => ROM_NAMES.get(k) ?? ctx?.names?.preset?.get?.(k) } }).options }),
  };
};
function systemParams() {
  const out = [];
  for (const [group, { section, ix }] of Object.entries(SYS_AT)) {
    for (const i of ix) {
      const [, label, min, max, t] = SYS.find((x) => x[0] === i);
      const text = (v) => M.tidy(M.unfold(TABLES[t], v));
      const p = { key: `s${i}`, label, group, section, offset: 2 * i, size: 2, min, max, help: SYS_HELP[i] ?? label };
      if ([18, 73, 80].includes(i)) Object.assign(p, { format: text, control: 'knob' });
      else Object.assign(p, { options: range(min, max).map((v) => [v, text(v)]), control: 'list' });
      // the menu keeps the two foot switch kinds apart, the chosen one reads as on the unit
      if (section === 'controllers' && i >= S.cntlr) p.dynamic = (d) => ({ options: range(min, max).map((v) => { const t = cntlrText(d, i - S.cntlr, v), n = M.word(d, i); return [v, t === text(v) || v === n ? t : `${t} (${text(v)})`]; }) });
      if (i === 1) p.dynamic = (d) => (M.word(d, 0) ? {} : { options: p.options.filter(([v]) => v > 2 || v === M.word(d, 1)) }); // the analog input runs at 44.1 or 48 kHz
      out.push(p);
    }
  }
  for (let n = 0; n < 128; n++) {
    const lo = n - (n % 16);
    out.push({ key: `map${n}`, label: `Program ${pad(n)}`, group: `Programs ${pad(lo)}-${pad(lo + 15)}`, section: 'map', ...presetPick(S.map + 2 * n), help: `Program change ${n} (as the DP Pro counts, from 0) loads this preset when MIDI Pgm Changes is Use Map` });
  }
  for (let g = 0; g < FINDER.groups; g++) for (let i = 0; i < FINDER.places; i++) out.push({ key: `find${g}_${i}`, label: `Item ${i + 1}`, group: `Finder App Group ${g + 1}`, section: 'finder', ...presetPick(S.finder + 2 * (10 * g + i)), help: `Preset ${i + 1} of your own Finder application group ${g + 1}` });
  for (let s = 0; s < SONG.count; s++) for (let k = 0; k < SONG.steps; k++) out.push({ key: `song${s}_${k}`, label: `Step ${k + 1}`, group: `Song ${s + 1}`, section: 'songs', ...presetPick(S.songs + SONG.size * s + SONG.step + 2 * k), help: `The preset step ${k + 1} of song ${s + 1} loads` });
  return out;
}
const sysParams = systemParams();

// ------------------------------------------------------------------ reading, sending
/** The program change that loads a preset: bank select 32 and the number, or the map's program for it; none when the
 *  unit takes no program changes or its map does not hold the preset. */
export function recallMessages(bank, n, ctx) {
  const s = sysOf(ctx), ch = M.word(s, S.channel) & 15;
  if (!M.word(s, S.acceptMidi) || !M.word(s, S.acceptProgram)) return [];
  if (M.word(s, S.programs) === 2) {
    const pc = range(0, 127).find((i) => M.word(s, (S.map >> 1) + i) === M.indexOf(bank, n) + 1);
    // the bank select first even so: after a preset of the 6 templates the unit takes programs 0-5 only
    return pc === undefined ? [] : [[0xb0 | ch, 32, 0], [0xc0 | ch, pc]];
  }
  return [[0xb0 | ch, 32, bank], [0xc0 | ch, n]];
}
const nameOf = (bank, n, ctx) => String((bank > 1 ? ROM_NAMES.get(`${bank}:${n}`) : ctx?.names?.preset?.get?.(`${bank}:${n}`)) ?? '').trim();
const loadText = (bank, n, ctx) => (recallMessages(bank, n, ctx).length ? ' and load it' : '? It is only stored: with the System page\'s settings no program change loads it');
const question = (bank, n, d, ctx) => {
  const was = nameOf(bank, n, ctx);
  const t = loadText(bank, n, ctx);
  return `Write "${M.presetName(d).trim()}" into RAM preset ${M.presetNo(bank, n)}${was ? ` (now "${was}")` : ''}${t}${t.includes('?') ? '.' : '?'}`;
};
const presetSend = (bank, n, d, ctx) => [M.presetDump(devOf(ctx), bank, n, M.finished(d)), ...recallMessages(bank, n, ctx)];
const request = async (api, msg, ok, timeout) => M.parse(await api.g.client.request(Uint8Array.from(msg), { match: (_x, raw) => { const y = M.parse(raw); return !!y && ok(y); }, timeout }).then((r) => r.raw ?? r)).data;
const readPreset = (api, bank, n) => { if (bank > 1) needsUnit(api, 'DP Pro', 'its ROM presets'); return request(api, M.requestPreset(devOf(api.ctx), bank, n), (y) => y.kind === 'preset' && y.bank === bank && y.n === n, 3000); };
/** An unused RAM preset opens as an empty one with its name. */
const usable = (d) => { if (M.isValid(d)) return Uint8Array.from(d); const e = M.emptyPreset(); M.setName(e, M.presetName(d)); return e; };

const RAM = range(0, 255);
const side = (s) => ({ label: `Tweak knob ${s + 1}`, section: `mod${LETTERS[s]}`, card: 'Tweak knob name', length: M.KNOB_NAME, get: (d) => M.knobName(d, s), set: (d, t) => M.setKnobName(d, s, t), chars: M.NAME_CHARS, help: 'What the display calls the knob in this preset' });
const swapAction = (label, title, from, to, swap) => ({
  label, title,
  run: async (api) => {
    const d = Uint8Array.from(api.ctx?.data?.preset?.length === SIZE ? api.ctx.data.preset : preset.init());
    M.copySide(d, from, to, cntlrsOf(sysOf(api.ctx)), swap);
    api.setData(d);
    api.refresh();
  },
});
const preset = {
  key: 'preset', page: 'Presets', icon: '◆', label: 'Preset', size: SIZE, cols: 4, notLive: true, namesFrom: ['preset'],
  init: () => M.emptyPreset(),
  params: presetParams,
  sections: [
    { key: 'routing', label: 'Routing' }, { key: 'A', label: 'Algorithm A' }, { key: 'modA', label: 'Modulators A' }, { key: 'B', label: 'Algorithm B' }, { key: 'modB', label: 'Modulators B' },
    { key: 'lfo', label: 'LFOs' }, { key: 'finder', label: 'Finder' },
  ],
  groupInfo: { Routing: { draw: drawRouting } },
  nameField: [{ length: M.NAME, get: (d) => M.presetName(d), set: M.setName, chars: M.NAME_CHARS, label: 'Name', help: 'Stored with the preset' }, side(0), side(1)],
  note: () => `Edited here: the DP Pro takes no single parameter changes. Send writes the preset into RAM preset ${M.presetNo(...M.ofIndex(unit.target))} and loads it.`,
  target: {
    label: 'RAM preset', title: 'The RAM preset Send writes',
    options: (ctx) => RAM.map((i) => { const at = M.ofIndex(i), nm = nameOf(...at, ctx); return [i, nm ? `${M.presetNo(...at)} ${nm}` : M.presetNo(...at)]; }),
    value: () => unit.target,
    set: (v) => { unit.target = Number(v); },
  },
  actions: [
    swapAction('Swap A and B', 'Swap the two algorithms with their settings, modulators and Tweak knobs (the mixers stay)', 0, 1, true),
    swapAction('Copy A to B', 'Algorithm A with its settings, modulators and Tweak knob into B', 0, 1, false),
    swapAction('Copy B to A', 'Algorithm B with its settings, modulators and Tweak knob into A', 1, 0, false),
  ],
  name: (d) => M.presetName(d).trim(),
  category: () => 'none',
  patchKinds: ['effect'],
  sendAll: { label: 'Send', title: 'Write this preset into the RAM preset chosen above and load it', question: (d, ctx) => question(...M.ofIndex(unit.target), d, ctx), build: (d, ctx) => presetSend(...M.ofIndex(unit.target), d, ctx) },
  slots: {
    label: 'Presets', banks: BANKS.map(([b, label]) => [b, label]),
    count: (bank) => BANKS[bank]?.[2] ?? 0,
    slotLabel: (bank, i) => M.presetNo(bank, i),
    names: (bank) => (bank > 1 ? range(0, BANKS[bank][2] - 1).map((n) => ROM_NAMES.get(`${bank}:${n}`)) : null),
    note: (bank) => (bank > 1 ? 'Edit reads the preset from the unit, which has to be connected. It also loads there, so store your changes first.' : 'Edit reads a preset and loads it on the unit; Store writes the one edited here.'),
    writable: (bank) => bank < 2,
    name: (d) => M.presetName(d).trim(),
    fetch: async (api, bank, i) => {
      const d = await readPreset(api, bank, i);
      if (bank < 2) unit.target = M.indexOf(bank, i);
      if (M.isValid(d)) { const out = recallMessages(bank, i, api.ctx); if (out.length) api.send(out); }
      return usable(d);
    },
    fetchName: async (api, bank, i) => (bank > 1 ? ROM_NAMES.get(`${bank}:${i}`) : M.presetName(await readPreset(api, bank, i)).trim()),
    recall: (bank, i, ctx) => recallMessages(bank, i, ctx),
    store: (bank, i, ctx, d) => { unit.target = M.indexOf(bank, i); return presetSend(bank, i, d, ctx); },
    storeQuestion: (bank, i, ctx, d) => question(bank, i, d, ctx),
  },
  toSyx: (d, ctx) => M.presetDump(devOf(ctx), ...M.ofIndex(unit.target), M.finished(d)),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'preset') return usable(x.data); } return null; },
  toCommon,
  fromCommon,
};

const system = {
  key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System', size: SYS_SIZE, cols: 4, autoLoad: true, notLive: true, namesFrom: ['preset'],
  init: () => M.initSystem(),
  params: sysParams,
  sections: [
    { key: 'midi', label: 'MIDI' }, { key: 'audio', label: 'Audio and tempo' }, { key: 'controllers', label: 'Controllers' }, { key: 'options', label: 'Options' },
    { key: 'map', label: 'Program map' }, { key: 'finder', label: 'Finder groups' }, { key: 'songs', label: 'Songs' },
  ],
  nameField: range(0, SONG.count - 1).map((s) => ({ label: `Song ${s + 1}`, section: 'songs', card: 'Song names', length: SONG.name, get: (d) => M.songName(d, s), set: (d, t) => M.setSongName(d, s, t), chars: M.NAME_CHARS, help: 'Shown on the unit\'s Song page' })),
  note: 'Send writes all of it at once. A new MIDI Device ID counts from then on: set the same Device ID on the Connect page.',
  fetch: async (api) => { const d = await request(api, M.requestSystem(devOf(api.ctx)), (y) => y.kind === 'system', 4000); return readSystem(d); },
  receive: (raw) => { const x = M.parse(raw); if (x?.kind !== 'system') return null; return readSystem(x.data); },
  sendAll: {
    label: 'Send', title: 'Send all system settings, the program map, the Finder groups and the songs',
    question: () => (unit.old ? 'This DP Pro has an OS before 1.10, and this page is made for 1.10: its Finder groups and songs could be stored wrongly. Send all the same?' : unit.sysRead ? 'Replace all system settings of the DP Pro, with its program map, Finder groups and songs?' : 'The unit\'s settings have not been read. Replace all of them, with its program map, Finder groups and songs, by the ones shown here? Cancel and use Get from device to keep them.'),
    build: (d, ctx) => [M.systemDump(devOf(ctx), M.systemOut(d))],
  },
  toSyx: (d, ctx) => M.systemDump(devOf(ctx), M.systemOut(d)),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'system') return x.data; } return null; },
};

// ------------------------------------------------------------------ translation
/** The kind of effect of an algorithm, by its group number in the OS. */
const KIND = { 1: 'reverb', 2: 'delay', 3: 'delay', 4: 'modulation', 6: 'modulation', 7: 'modulation', 8: 'modulation', 10: 'dynamics', 11: 'dynamics', 12: 'dynamics', 13: 'dynamics', 15: 'eq', 16: 'modulation', 18: 'eq', 22: 'pitch', 25: 'spatial', 30: 'multi' };
const kindOf = (a) => (a < 0 ? null : KIND[ALGS[a].id[0]] ?? null);
const readNo = (d, x) => (x.p.word ? (d[x.o] << 8) | d[x.o + 1] : d[x.o]);
const writeNo = (d, x, v) => { if (x.p.word) { d[x.o] = v >> 8; d[x.o + 1] = v & 0xff; } else d[x.o] = v; };
/** The first parameter of side s whose name matches: {p, o, value, text}. */
function find(d, s, re) {
  const a = M.algOf(d, s);
  if (a < 0) return null;
  const k = ALGS[a].list.findIndex(([i]) => { const p = M.par(i); return M.shown(p) && re.test(p.name); });
  if (k < 0) return null;
  const x = { p: M.par(ALGS[a].list[k][0]), o: M.algAt(s, a, k) };
  x.value = readNo(d, x); x.text = M.valueText(x.p, x.value);
  return x;
}
const UNIT = { ms: 1, us: 0.001, sec: 1000, s: 1000, hz: 1, khz: 1000 };
/** The amount a text shows, in ms or Hz where it has such a unit (not for tempo values). */
const amount = (x) => { const m = x && /^([+-]?[\d.]+)\s*([a-z%]*)/i.exec(x.text); return m ? parseFloat(m[1]) * (UNIT[m[2].toLowerCase()] ?? 1) : NaN; };
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const DECAY = /^(Mid Decay|Decay)$/, TIME = /^(Dly1 Time|Delay Time|Max Length|L-Tap1 Time)$/, REGEN = /^(Dly1 Regen|Regen|L-Tap1 Regen)$/, RATE = /^(LFO Rate|Voice1 Rate|Hi Slow)$/, DEPTH = /^(Depth|Auto-pan Depth|Master Depth)$/;
function toCommon(d) {
  const effects = {};
  for (const s of [0, 1]) {
    const a = M.algOf(d, s), k = kindOf(a);
    if (!k) continue;
    const type = M.algName(a);
    const level = clamp01(d[P.block[s] + 7] / 100);
    if (k === 'reverb' && !effects.reverb) {
      const sec = amount(find(d, s, DECAY)) / 1000, pre = amount(find(d, s, /^PreDelay$/));
      effects.reverb = { type, level, ...(Number.isFinite(sec) ? { seconds: sec, time: clamp01(sec / 25) } : {}), ...(Number.isFinite(pre) ? { preDelayMs: pre, preDelay: clamp01(pre / 500) } : {}) };
    } else if ((k === 'delay' || k === 'multi') && !effects.delay && !/^Distortion/.test(type)) {
      const t = find(d, s, TIME), ms = t && !/beat/i.test(t.text) ? amount(t) : NaN, fb = amount(find(d, s, REGEN));
      effects.delay = { type, level, ...(Number.isFinite(ms) ? { ms, time: clamp01(ms / 3000) } : {}), ...(Number.isFinite(fb) ? { feedback: clamp01(Math.abs(fb) / 100) } : {}) };
    } else if ((k === 'modulation' || k === 'pitch' || k === 'multi') && !effects.modulation) {
      const r = find(d, s, RATE), hz = r && !/beat/i.test(r.text) ? amount(r) : NaN, dep = find(d, s, DEPTH);
      effects.modulation = { type, level, ...(Number.isFinite(hz) ? { hz, rate: clamp01(hz / 20) } : {}), ...(dep ? { depth: clamp01((dep.value - dep.p.min) / (dep.p.max - dep.p.min)) } : {}) };
      if (/Chorus/.test(type)) effects.chorus = { ...effects.modulation };
    } else if (['eq', 'dynamics'].includes(k) && !effects[k]) effects[k] = { type, level };
  }
  const data = M.finished(d);
  return { model: 1, kind: 'effect', name: M.presetName(d).trim(), effects, extra: { family: FAMILY, model: 'DP Pro', algorithms: [0, 1].map((s) => M.algName(M.algOf(d, s))), data: Array.from(data), match: hashBytes(data) } };
}
/** Values inside the ranges the OS takes; an algorithm it does not have becomes No Effect. */
export function fit(d) {
  const o = Uint8Array.from(d.subarray(0, SIZE));
  if (o[P.routing] > 5) o[P.routing] = 0;
  for (const s of [0, 1]) {
    if (M.algOf(o, s) < 0) { M.loadAlgorithm(o, s, 0, 0); continue; }
    const a = M.algOf(o, s);
    MIXERS[s].list.forEach(([i, , off]) => { const p = M.par(i); o[P.block[s] + off] = Math.min(p.max, o[P.block[s] + off]); });
    ALGS[a].list.forEach(([i], k) => {
      const x = { p: M.par(i), o: M.algAt(s, a, k) };
      if (!M.shown(x.p)) return;
      const v = readNo(o, x), c = Math.max(x.p.min, Math.min(x.p.max, v));
      if (c !== v) writeNo(o, x, c);
    });
    for (let m = 0; m < M.MODS; m++) if (M.destNumber(o, s, m) && !M.destOf(o, s, M.destNumber(o, s, m))) o[M.modAt(s, m) + 1] = 0;
  }
  for (const n of [0, 1]) { if (o[P.lfo[n]] > 52) o[P.lfo[n]] = 52; if ((o[P.lfo[n] + 1] & 15) > 7) o[P.lfo[n] + 1] &= 0xf0; }
  return M.finished(o);
}
const OF_KIND = { reverb: [1, 11], delay: [2, 1], modulation: [4, 3] };
const algNo = (id) => ALGS.findIndex((A) => A.id[0] === id[0] && A.id[1] === id[1]);
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) {
    r.mapped.push('Preset (exact)');
    return { data: fit(Uint8Array.from(x.data, (y) => y & 0xff)), report: tidyReport(r) };
  }
  const d = base?.length === SIZE ? Uint8Array.from(base) : M.emptyPreset();
  if (c?.name) M.setName(d, String(c.name).slice(0, M.NAME));
  const fx = c?.effects || {};
  const want = ['modulation', 'delay', 'reverb'].filter((k) => fx[k] && (fx[k].level ?? 1) > 0);
  if (!want.length) { r.dropped.push('No reverb, delay or modulation in the source: the preset keeps its algorithms'); return { data: fit(d), report: tidyReport(r) }; }
  const placed = want.length > 2 ? want.slice(1) : want;
  for (const k of want) if (!placed.includes(k)) r.dropped.push(`Effect ${k} (the DP Pro runs two algorithms)`);
  d[P.routing] = 0;
  if (placed.length === 1) M.loadAlgorithm(d, 1, 0, 0);
  placed.forEach((k, s) => {
    const e = fx[k], first = String(e.type ?? '').toLowerCase().split(/[^a-z]+/).find((w) => w.length > 3);
    let a = first ? ALGS.findIndex((_, i) => kindOf(i) === k && M.algName(i).toLowerCase().includes(first)) : -1;
    if (a < 0) a = algNo(OF_KIND[k]);
    M.loadAlgorithm(d, s, a, 0);
    d[P.block[s] + 7] = Math.round(clamp01(e.level ?? 0.5) * 100);
    const set = (re, text, what) => { const f = find(d, s, re); const v = f && M.parseValue(f.p, text); if (v === null || v === undefined) return; writeNo(d, f, v); r.approximated.push(what); };
    if (k === 'reverb') { const sec = e.seconds ?? (Number.isFinite(e.time) ? e.time * 25 : NaN); if (Number.isFinite(sec)) set(DECAY, `${sec}sec`, 'Reverb decay'); const pre = e.preDelayMs ?? (Number.isFinite(e.preDelay) ? e.preDelay * 500 : NaN); if (Number.isFinite(pre)) set(/^PreDelay$/, `${pre}ms`, 'Reverb pre-delay'); }
    if (k === 'delay') { const ms = e.ms ?? (Number.isFinite(e.time) && e.time <= 1 ? e.time * 3000 : NaN); if (Number.isFinite(ms)) set(TIME, `${ms}ms`, 'Delay time'); if (Number.isFinite(e.feedback)) set(REGEN, `${Math.round(clamp01(e.feedback) * 100)}%`, 'Delay regeneration'); }
    if (k === 'modulation') { const hz = e.hz ?? (Number.isFinite(e.rate) ? e.rate * 20 : NaN); if (Number.isFinite(hz)) set(RATE, `${hz}Hz`, 'Modulation rate'); }
    r.mapped.push(`${k[0].toUpperCase()}${k.slice(1)} as ${M.algName(a)} in ESP-${LETTERS[s]}`);
  });
  for (const k of Object.keys(fx)) if (!want.includes(k) && k !== 'chorus') r.dropped.push(`Effect ${k}`);
  return { data: fit(d), report: tidyReport(r) };
}

// ------------------------------------------------------------------ demo mode: the unit as its OS acts
export function simulate(o = {}) {
  const st = { system: M.initSystem(), ram: [0, 1].map((b) => range(0, 127).map((n) => M.undefinedPreset(b, n))), bank: 2, preset: [2, 0], edit: M.factory(2, 0) };
  M.setWord(st.system, S.deviceId, o.dev ?? 0);
  const w = (i) => M.word(st.system, i);
  const get = (b, n) => (b > 1 ? M.factory(b, n) : st.ram[b][n]);
  const load = (b, n) => { const d = get(b, n); st.bank = b; if (!M.isValid(d)) return; st.preset = [b, n]; st.edit = Uint8Array.from(d); };
  return {
    state: st,
    handle(b) {
      const dev = w(S.deviceId);
      if (!w(S.acceptMidi)) return [];
      if (b[0] === 0xf0 && b[1] === 0x7e) return w(S.acceptSysex) && b[3] === 6 && b[4] === 1 && (b[2] === 0x7f || b[2] === dev) ? [[0xf0, 0x7e, dev, 6, 2, 0x0f, 0x41, 0, 0, 0, 0, 0, 0, 0, 0xf7]] : [];
      if (b[0] < 0xf0) {
        if ((b[0] & 15) !== w(S.channel)) return [];
        if ((b[0] & 0xf0) === 0xb0 && b[1] === 32 && (w(S.acceptProgram) || w(77))) { if (b[2] < 4) st.bank = b[2]; }
        if ((b[0] & 0xf0) === 0xc0 && w(S.acceptProgram) && b[1] < BANKS[st.bank][2]) {
          if (w(S.programs) === 2) { const at = slotOfIndex(M.word(st.system, (S.map >> 1) + b[1])); if (at) load(...at); } else load(st.bank, b[1]);
        }
        return [];
      }
      if (!w(S.acceptSysex) || b[1] !== 0x0f || b[2] !== 0x41 || (b[4] !== 0x7f && b[4] !== dev)) return [];
      const answer = (code) => [[0xf0, 0x0f, 0x41, 0, w(S.deviceId), 2, code, 0xf7]];
      const x = M.parse(b);
      if (!x) return b[5] === 0x20 && b[6] < 2 && b.length === 691 ? answer(5) : [];
      if (x.kind === 'request') {
        if (x.what === 'preset') return x.bank < 4 && x.n < BANKS[x.bank][2] ? [M.presetDump(dev, x.bank, x.n, get(x.bank, x.n))] : [];
        if (x.what === 'system') return [M.systemDump(dev, st.system)];
        if (x.what === 'bank' && x.bank < 4) { const d = new Uint8Array(SIZE * BANKS[x.bank][2]); for (let n = 0; n < BANKS[x.bank][2]; n++) d.set(get(x.bank, n), SIZE * n); return [M.bankDump(dev, x.bank, d)]; }
        return [];
      }
      const put = (b2, n, d) => { const y = Uint8Array.from(d); y[P.bank] = b2; y[P.number] = n; st.ram[b2][n] = y; };
      if (x.kind === 'preset') { if (x.bank > 1 || x.n > 127) return []; put(x.bank, x.n, x.data); return answer(0); }
      if (x.kind === 'bank') { if (x.bank > 1) return []; for (let n = 0; n < 128; n++) put(x.bank, n, x.data.subarray(SIZE * n, SIZE * (n + 1))); return answer(0); }
      if (x.kind === 'system') { st.system = Uint8Array.from(x.data); return answer(0); }
      return [];
    },
  };
}

// ------------------------------------------------------------------ pacing
/** The pause after a message (def.gapAfter): its time on the wire and the time the OS takes, measured in the emulator:
 *  a preset dump is stored within a millisecond; a program change keeps the OS busy for up to 1.5 s, a system dump that
 *  changes the clock or a mode for 1.4 s. One dump that comes in meanwhile is held, a second one is refused (02 06). */
function gapAfter(bytes) {
  const wire = bytes.length * 0.32;
  if ((bytes[0] & 0xf0) === 0xc0) return wire + 1500;
  const x = M.parse(bytes);
  if (!x) return 0;
  if (x.kind === 'preset') return wire + 60;
  if (x.kind === 'bank' || x.kind === 'all') return wire + 1000;
  if (x.kind === 'system') return wire + 1500;
  return wire + 20;
}

// ------------------------------------------------------------------ messages by name, files
const bankName = (b) => BANKS[b]?.[1] ?? `bank ${b}`;
function describe(raw) {
  const x = M.parse(raw);
  if (!x) return null;
  switch (x.kind) {
    case 'answer': return `DP Pro answer: ${M.ERRORS[x.code] ?? `code ${x.code}`}`;
    case 'request': return `DP Pro request ${x.what === 'preset' ? `preset ${M.presetNo(x.bank, x.n)}` : x.what === 'bank' ? `presets, ${bankName(x.bank)}` : x.what === 'all' ? 'both RAM banks' : 'system settings'}`;
    case 'preset': return `DP Pro preset ${M.presetNo(x.bank, x.n)}: ${M.presetName(x.data).trim()}`;
    case 'bank': return `DP Pro presets, ${bankName(x.bank)}`;
    case 'all': return 'DP Pro presets, both RAM banks';
    default: return 'DP Pro system settings';
  }
}
function libraryItems(msgs) {
  const items = [];
  const add = (dev, bank, n, d, raw) => {
    if (!M.isValid(d)) return;
    items.push({ key: String(items.length), label: M.presetNo(bank, n), name: M.presetName(d).trim(), object: 'preset', data: d, msgs: [raw ?? Uint8Array.from(M.presetDump(dev, Math.min(bank, 1), n, d))] });
  };
  for (const raw of msgs) {
    const x = M.parse(raw);
    if (x?.kind === 'preset') add(x.dev, x.bank, x.n, x.data, raw);
    else if (x?.kind === 'bank' || x?.kind === 'all') {
      const first = x.kind === 'bank' ? 128 * x.bank : 0;
      for (let i = 0; i < x.data.length / SIZE; i++) add(x.dev, ...M.ofIndex(first + i), x.data.slice(SIZE * i, SIZE * (i + 1)));
    } else if (x?.kind === 'system') items.push({ key: String(items.length), label: 'System', name: '', object: 'system', data: x.data, msgs: [raw] });
  }
  return items;
}
// a bank takes 32.6 s in the emulator: 27.9 s on the wire and the OS between its bytes
const bankRequest = (bank) => ({
  label: `Presets, ${bankName(bank)}`, group: 'the RAM presets', entry: `Presets, ${bankName(bank)}`, bytes: (ctx) => M.requestBank(devOf(ctx), bank), expect: 1, timeout: 45000, seconds: 33,
  accept: (raw) => { const x = M.parse(raw); return x?.kind === 'bank' && x.bank === bank; },
});

export default {
  coverage: `Edits presets (the 6 routings, both algorithms with every parameter, name and value text the unit shows, their 255 factory variations, modulators, Tweak knobs, LFOs, Finder types), reads and writes the 256 RAM presets, reads the 134 ROM presets from the unit, and edits the system settings with the program map, Finder groups and songs. The unit takes no single parameter changes: Send writes a RAM preset and loads it. Validated in an emulator of its OS (v${FIRMWARE.version}), not on hardware.`,
  sysex: { manufacturer: [0x0f], model: 0x41, deviceIdDefault: 0 },
  unitSetup: [
    { name: 'Accept MIDI Msgs, Accept SysEx Msgs', value: 'Yes, Yes', where: 'System button, the page that shows both', need: 'everything this editor reads and sends.', required: true, more: 'Both are Yes on a unit started fresh.' },
    { name: 'MIDI Device ID', value: 'the Device ID here (0 on a fresh unit)', where: 'System button, the page "MIDI Device ID"', need: 'everything this editor reads and sends.', required: true, more: 'Device ID 127 on this page reaches a DP Pro with any ID.' },
    { name: 'Accept PgmCh Msgs', value: 'Yes', where: 'System button, the page "Accept PgmCh Msgs"', need: 'loading a preset on the unit from here (Send, Edit).', more: 'It can also be set from the System page here.' },
  ],
  minGap: 20,
  gapAfter,
  requests: [
    { label: 'System settings', bytes: (ctx) => M.requestSystem(devOf(ctx)), timeout: 4000 },
    ...[0, 1].map((b) => ({ label: `Presets, ${bankName(b)}`, bytes: (ctx) => M.requestBank(devOf(ctx), b), timeout: 45000 })),
  ],
  fullDump: [
    bankRequest(0), bankRequest(1),
    { label: 'System settings', group: 'the system', entry: 'System settings', bytes: (ctx) => M.requestSystem(devOf(ctx)), expect: 1, timeout: 4000, seconds: 0.8, accept: (raw) => M.parse(raw)?.kind === 'system' },
  ],
  identity: (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x0f && raw[6] === 0x41,
  isOwn: (raw) => !!M.parse(raw),
  recognise: (raw) => ['preset', 'bank', 'all', 'system'].includes(M.parse(raw)?.kind),
  describe,
  libraryItems,
  simulate,
  objects: [preset, system],
  midiNotes: [
    'SysEx header F0 0F 41 00 dd, dd = the MIDI Device ID (7F reaches any). A dump\'s data bytes go as two nybbles each, high first, then the 7-bit sum of the data bytes.',
    'Requests: 10 b n (a preset; banks 0 and 1 RAM, 2 ROM, 3 the 6 templates), 11 b (a bank), 12 (both RAM banks), 13 (system). Dumps: 20 b n 00, 21 b 00, 22 00, 23 00.',
    'The unit answers a dump with 02 ee: 00 stored, 05 checksum error, 06 busy. A dump to a ROM bank gets no answer. A bank dump (21) is written as it arrives, before its checksum is seen.',
    'Made for OS 1.10. OS 1.00 stores, loads and sends the same preset data in the emulator; its system settings beyond the MIDI and audio ones differ, and so do details of its ROM presets.',
    'There is no parameter change message. A preset dump goes into the RAM and is not loaded: controller 32 (bank) and a program change on the System MIDI Channel load it.',
    'With MIDI Pgm Changes = Use Map the program map decides; the bank select still sets which program numbers the unit takes (0-5 after a template), so this editor sends it as 0 first.',
  ],
};

export const _test = { unit, preset, system, presetParams, sysParams, toCommon, fromCommon, describe, libraryItems, gapAfter, destOptions, question };
