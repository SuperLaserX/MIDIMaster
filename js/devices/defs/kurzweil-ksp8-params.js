// The KSP8's pages as editor parameters: which settings an object has, what each may be and the unit's own text for it.
// The lists and texts come from the generated kurzweil-ksp8-data.js and -fx.js.

import { LISTS, RATE, TIME, SENDS, MIX_SENDS } from './kurzweil-ksp8-data.js';
import { FX } from './kurzweil-ksp8-fx.js';
import * as M from './kurzweil-ksp8-model.js';

const { HEAD, range, s8, u16, put16, NONE } = M;
const LONG = 40;
/** What the pages show one at a time. */
export const view = { bus: 0 };
const WIDTHS = { 1: 'Mono', 2: 'Stereo', 6: '5.1' };
export const widthText = (w) => WIDTHS[w] ?? 'any width';

// ------------------------------------------------------------------ values by record: [number, name, min, max, unit, text list, default, depth...]
const recordUis = new Map();
/** {options} or {min, max, format} of a record; mod: of a modulation depth of it. */
export function recordUi(r, mod = false) {
  const [min, max, unit, list] = mod ? r.slice(7, 11) : r.slice(2, 6), key = `${min}|${max}|${unit}|${list}`;
  if (!recordUis.has(key)) {
    const texts = list === null ? null : M.textsOf(list), text = (v) => `${texts ? String(texts[v - min] ?? v).trim() : v}${unit}`;
    recordUis.set(key, texts && !unit && texts.length <= LONG ? { options: texts.map((t, i) => [min + i, String(t).trim()]), control: 'list', min: undefined, max: undefined, format: undefined } : { options: undefined, control: 'knob', min, max, format: text });
  }
  return recordUis.get(key);
}
const withNow = (ui, now) => (ui.options ? (ui.options.some(([v]) => v === now) ? ui : { ...ui, options: [...ui.options, [now, String(now)]] }) : now >= ui.min && now <= ui.max ? ui : { ...ui, min: Math.min(ui.min, now), max: Math.max(ui.max, now) });
/** A byte is signed unless its values go over 127. */
const signed = (r, mod) => mod || !r || r[3] <= 127;
const valueAt = (d, a, r, mod = false) => (signed(r, mod) ? s8(d[a]) : d[a]);
const hidden = { hidden: true };
/** A value whose meaning the data say: at(d) -> its byte, rec(d) -> its record or null, label(d, r). */
function byRecord(key, o, at, rec, { mod = false, label, raw = false, after, relayout } = {}) {
  return {
    key, ...o, min: -128, max: 255, ...(relayout ? { relayout } : {}),
    get: (d) => valueAt(d, at(d), rec(d), mod), set: (d, v) => { d[at(d)] = v & 255; after?.(d); },
    dynamic: (d) => { const r = rec(d); if (!r) return raw && raw(d) ? { min: -128, max: 127 } : hidden; const now = valueAt(d, at(d), r, mod); return { ...withNow(recordUi(r, mod), now), ...(label ? { label: label(d, r) } : {}) }; },
  };
}
const list = (key, o, at, options, more = {}) => ({ key, ...o, control: 'list', options, get: (d) => d[at], set: (d, v) => { d[at] = v & 255; }, ...more });
const signedList = (key, o, at, options, more = {}) => list(key, o, at, options, { get: (d) => s8(d[at]), ...more });
/** Values with a text each, turned like a knob. */
const steps = ([ranges, texts]) => ranges.flatMap(([a, n]) => range(a, n + 1)).map((v, i) => [v, texts[i]]);
const RATES = steps(RATE), TIMES = steps(TIME);
function stepped(key, o, at, table) {
  const index = (v) => { let best = 0; table.forEach(([x], i) => { if (x <= v) best = i; }); return best; };
  return { key, ...o, min: 0, max: table.length - 1, format: (i) => table[Math.max(0, Math.min(table.length - 1, i))][1], get: (d) => index(d[at]), set: (d, i) => { d[at] = table[i][0]; } };
}

// ------------------------------------------------------------------ objects as choices: the factory's, those the unit has told of, and the one chosen
const ALL = {};
const everyId = (kind) => (ALL[kind] ??= range(0, 1000).map((id) => [id, id ? `${id} ${M.factoryName(kind, id) ?? ''}`.trim() : '0 None']));
const WIDTH = { preset: M.presetWidth, chain: M.chainWidth };
const NO_NAME = '(empty)';
export function nameFor(kind, id, ctx) {
  const n = ctx?.names?.[kind]?.get?.(M.slotOf(id).join(':'));
  if (n && n !== NO_NAME) return String(n).trim();
  const read = kind === 'preset' ? M.presetData(id) : kind === 'chain' ? M.chainData(id) : null; // one stored over a factory ID has a name of its own
  return (read && M.nameOf(read)) || (M.factoryName(kind, id) ?? null);
}
function objectChoices(kind, width, ctx, now) {
  const has = new Set(Object.keys(NAMES_OF(kind)).map(Number)), names = ctx?.names?.[kind];
  if (names?.keys) for (const k of names.keys()) { const [b, i] = k.split(':').map(Number); if (names.get(k) && names.get(k) !== NO_NAME) has.add(M.slotId(b, i)); }
  const fits = (id) => { const w = WIDTH[kind](id); return !w || !width || w === width; };
  const out = [[0, '0 None'], ...[...has].sort((a, b) => a - b).filter((id) => id && (id === now || fits(id))).map((id) => [id, `${id} ${nameFor(kind, id, ctx) ?? ''}`.trim()])];
  return out.some(([v]) => v === now) ? out : [...out, [now, nameFor(kind, now, ctx) ? `${now} ${nameFor(kind, now, ctx)}` : `${now} (not in the unit)`]];
}
const factory = {};
const NAMES_OF = (kind) => (factory[kind] ??= Object.fromEntries(range(1, 999).filter((id) => M.factoryName(kind, id) !== undefined).map((id) => [id, 1])));

// ------------------------------------------------------------------ quick pages: up to eight parameters of an effect with values of their own
function quickParams(d, alg) { return alg === null ? null : M.recordsOf(alg); }
/** The eight settings of one quick page. at(d): where it is; alg(d): the algorithm it belongs to, null: unknown, undefined: no such page. */
function quickPage(prefix, o, at, alg) {
  const out = [];
  for (let k = 0; k < 8; k++) {
    const slot = (d) => at(d) + 2 * k, rec = (d) => { const a = alg(d); return a === undefined || a === null ? null : M.recordsOf(a).find((r) => r[0] === d[slot(d)]) ?? null; };
    out.push({
      key: `${prefix}.${k}p`, ...o, label: `Setting ${k + 1}`, control: 'list', relayout: true, options: [[NONE, 'None'], ...range(0, 128).map((v) => [v, `Parameter ${v}`])],
      get: (d) => d[slot(d)],
      set: (d, v) => { const a = slot(d); if (d[a] === v) return; d[a] = v; const r = rec(d); d[a + 1] = r ? r[6] & 255 : 0; const p = presetIn(d, prefix); if (r && p) d[a + 1] = p[M.VALUE + v]; },
      dynamic: (d) => {
        const a = alg(d);
        if (a === undefined) return hidden;
        const now = d[slot(d)], options = [[NONE, 'None'], ...(quickParams(d, a) || []).map((r) => [r[0], r[1]])];
        return { options: options.some(([v]) => v === now) ? options : [...options, [now, `Parameter ${now}`]] };
      },
    }, byRecord(`${prefix}.${k}v`, { ...o, label: `Value ${k + 1}` }, (d) => slot(d) + 1, rec, { label: (_d, r) => r[1], raw: (d) => alg(d) === null && d[slot(d)] !== NONE }));
  }
  return out;
}
/** The preset behind a quick page, when the editor has met it. */
function presetIn(d, prefix) {
  const [kind, n] = prefix.split(':');
  if (kind === 'box') return M.presetData(u16(d, M.boxAt(Number(n))));
  const p = M.playing(d, view.bus);
  if (p.preset) return M.presetData(p.id);
  const c = M.chainData(p.id);
  return c ? M.presetData(u16(c, M.boxAt(Number(n)))) : null;
}
/** The algorithm of page n of the bus shown. */
function busAlgorithm(d, n) {
  if (!M.isBusHead(d, view.bus)) return undefined;
  const p = M.playing(d, view.bus);
  if (!p.id) return undefined;
  if (p.preset) return n ? undefined : M.algorithmOf(p.id);
  const c = M.chainData(p.id);
  return c ? (n < M.boxesOf(c) ? M.algorithmOf(u16(c, M.boxAt(n))) : undefined) : range(0, 8).some((k) => d[M.busQuick(view.bus, n) + 2 * k] !== NONE) ? null : undefined;
}

// ------------------------------------------------------------------ modulation
const span = (name, i, w) => (w === 1 ? `${name}${i + 1}` : `${name}${i + 1}-${i + w}`);
/** What an FXMod can reach: [[target, name]]. */
export function targets(kind, d) {
  if (kind === 'chain') return [[0, 'None'], ...range(0, M.boxesOf(d)).map((i) => [11 + i, `Box ${i + 1}`])];
  const out = [[0, 'None']];
  range(0, 8).forEach((i) => { const w = M.inputWidth(d, i); if (M.isInputHead(d, i)) out.push([1 + i, span('In ', i, w)]); else if (w === 6) out.push([1 + i, `In ${i + 1} (EQ)`]); });
  range(0, 8).forEach((b) => { if (M.isBusHead(d, b)) out.push([81 + b, `${span('FX', b, M.busWidth(d, b))} to mix`]); });
  range(0, 8).forEach((n) => out.push([91 + n, `Out ${n + 1}`]));
  return out;
}
const ALL_TARGETS = [[0, 'None'], ...range(0, 8).map((i) => [1 + i, `In ${i + 1}`]), ...range(0, 8).map((i) => [11 + i, `Box ${i + 1}`]), ...range(0, 8).map((i) => [81 + i, `FX${i + 1} to mix`]), ...range(0, 8).map((i) => [91 + i, `Out ${i + 1}`])];
const eqName = (r) => r[1].replace(/^EQ[12] ?(Bss|Mid|Trb|HP2|HP3|LP2|LP3|RBs|WMd|BP|Nch)(?=[A-Z])/, '').replace(/^EQ[12] ?/, '').replace(/^Wdth$/, 'Width');
const sendName = (r) => r[1].replace(/^Send\d? ?/, '');
/** The parameters of a target: [[number, name, record, where its value is]]. */
export function targetParams(kind, d, target) {
  if (!target) return [];
  if (kind === 'chain') {
    const i = target - 11, alg = i >= 0 && i < 8 ? M.algorithmOf(u16(d, M.boxAt(i))) : null, q = M.chainQuick(i), p = alg === null ? null : M.presetData(u16(d, M.boxAt(i)));
    return M.recordsOf(alg).map((r) => [r[0] + 5, r[1], r, (() => { for (let k = 0; k < 8; k++) if (d[q + 2 * k] === r[0]) return d[q + 2 * k + 1]; return p ? p[M.VALUE + r[0]] : r[6] & 255; })()]);
  }
  if (target >= 91) { const r = M.blockOf(56)[0]; return target <= 98 ? [[1, 'Out Gain', r, d[M.outputAt(target - 91) + 2]]] : []; }
  const out = [], mix = target >= 81, i = mix ? target - 81 : target - 1;
  if (i > 7) return [];
  const w = mix ? M.busWidth(d, i) : M.inputWidth(d, i), front = mix ? 0 : d[M.inputAt(i) + 0x14], from = mix ? [1, 4, 7] : [7, 10, 13];
  if (!mix) for (const k of [0, 1]) { const a = M.eqAt(i, k); M.eqRecords(d[a], k).forEach((r, n) => { if (r) out.push([1 + 3 * k + n, `EQ${k + 1} ${eqName(r)}`, r, d[a + 1 + n]]); }); }
  if (!mix && !M.isInputHead(d, i)) return out;
  for (const k of [0, 1]) { const a = M.sendAt[mix ? 'mix' : 'fx'](i, k); M.sendRecords(w, d[a], k, front).forEach((r, n) => { if (n < 3 || !k) out.push([n < 3 ? from[k] + n : from[2], `Send ${k + 1} ${sendName(r)}`, r, d[a + 1 + n]]); }); }
  return out;
}
const SOURCES = LISTS.source;
function modulation(kind) {
  const at = M.MODS[kind], out = [];
  for (let n = 0; n < M.MOD_COUNT; n++) {
    const a = at.mods + 8 * n, o = { section: 'mods', group: `FXMod ${n + 1}` }, used = (d) => d.subarray(a + 2, a + 7).some(Boolean);
    const shown = (d) => used(d) || range(0, n).every((k) => d.subarray(at.mods + 8 * k + 2, at.mods + 8 * k + 7).some(Boolean)); // those in use and the first free one
    const mark = (d) => M.markMod(d, a, n), rec = (d) => (d[a + 2] ? targetParams(kind, d, d[a + 2]).find((x) => x[0] === d[a + 3])?.[2] ?? null : null);
    const unknown = (d) => kind === 'chain' && d[a + 2] > 10 && d[a + 2] < 19 && u16(d, M.boxAt(d[a + 2] - 11)) && M.algorithmOf(u16(d, M.boxAt(d[a + 2] - 11))) === null; // an effect not met yet
    const start = (d, p) => { d[a + 3] = p ? p[0] : 0; d[a + 4] = p ? p[3] : 0; d[a + 6] = 0; }; // from the value it has, as the unit does
    out.push(
      list(`mod${n}.t`, { ...o, label: 'Target' }, a + 2, ALL_TARGETS, {
        relayout: true, set: (d, v) => { if (d[a + 2] === v) return; d[a + 2] = v; if (!v) d.fill(0, a + 3, a + 7); else start(d, targetParams(kind, d, v)[0]); mark(d); },
        dynamic: (d) => { if (!shown(d)) return hidden; const all = targets(kind, d), now = d[a + 2]; return { options: all.some(([v]) => v === now) ? all : [...all, [now, `${ALL_TARGETS.find(([v]) => v === now)?.[1] ?? now} (not there)`]] }; },
      }),
      list(`mod${n}.p`, { ...o, label: 'Parameter' }, a + 3, range(0, 128).map((v) => [v, v ? `Parameter ${v}` : 'None']), {
        relayout: true, set: (d, v) => { if (d[a + 3] === v) return; const p = targetParams(kind, d, d[a + 2]).find((x) => x[0] === v); start(d, p); d[a + 3] = v; mark(d); },
        dynamic: (d) => { if (!d[a + 2]) return hidden; const all = targetParams(kind, d, d[a + 2]).map(([v, t]) => [v, t]), now = d[a + 3]; return { options: all.some(([v]) => v === now) ? all : [...all, [now, now ? `Parameter ${now}` : 'None']] }; },
      }),
      byRecord(`mod${n}.a`, { ...o, label: 'Adjust', help: 'The value it has while the source is at zero.' }, () => a + 4, rec, { raw: unknown, after: mark }),
      list(`mod${n}.s`, { ...o, label: 'Source' }, a + 5, SOURCES, { set: (d, v) => { d[a + 5] = v; mark(d); }, dynamic: (d) => (d[a + 2] ? {} : hidden) }),
      byRecord(`mod${n}.d`, { ...o, label: 'Depth', help: 'How far the source moves it.' }, () => a + 6, rec, { mod: true, raw: unknown, after: mark }),
    );
  }
  for (let n = 0; n < 4; n++) {
    const a = at.lfo + 8 * n, o = { section: 'ctl', group: `LFO${n + 1}` };
    out.push(stepped(`lfo${n}.min`, { ...o, label: 'Min Rate' }, a + 3, RATES), stepped(`lfo${n}.max`, { ...o, label: 'Max Rate' }, a + 4, RATES), list(`lfo${n}.ctl`, { ...o, label: 'Rate Control' }, a + 2, SOURCES),
      list(`lfo${n}.shape`, { ...o, label: 'Shape' }, a + 6, LISTS.shape), list(`lfo${n}.phase`, { ...o, label: 'Phase' }, a + 5, LISTS.phase));
  }
  for (let n = 0; n < 4; n++) {
    const a = at.asr + 8 * n, o = { section: 'ctl', group: `ASR${n + 1}` };
    out.push(list(`asr${n}.t`, { ...o, label: 'Trigger' }, a + 2, SOURCES), list(`asr${n}.m`, { ...o, label: 'Mode' }, a + 3, LISTS.asr), ...[['Delay', 4], ['Attack', 5], ['Release', 7]].map(([label, b]) => stepped(`asr${n}.${b}`, { ...o, label }, a + b, TIMES)));
  }
  for (let n = 0; n < 8; n++) {
    const a = at.fun + 4 * n, o = { section: 'ctl', group: `FUN${n + 1}` };
    out.push(list(`fun${n}.a`, { ...o, label: 'Input a' }, a + 2, SOURCES), list(`fun${n}.b`, { ...o, label: 'Input b' }, a + 3, SOURCES), list(`fun${n}.f`, { ...o, label: 'Function' }, a + 1, LISTS.fun));
  }
  return out;
}
export const noGraphs = Object.fromEntries(range(1, 4).flatMap((n) => [[`LFO${n}`, { envelope: false }], [`ASR${n}`, { envelope: false }]]));

// ------------------------------------------------------------------ studios
const group = (d, i, width) => (width === 1 ? `${i + 1}` : `${i + 1}-${i + width}`);
export const inputText = (d, i) => `In ${group(d, i, M.inputWidth(d, i))}`;
export const busText = (d, b) => `FX${group(d, b, M.busWidth(d, b))}`;
/** The settings of one send: where to, then up to four values. */
function send(prefix, o, kind, i, k, widthOf, off) {
  const at = M.sendAt[kind](i, k), other = M.sendAt[kind](i, 1 - k), front = (d) => (kind === 'fx' ? d[M.inputAt(i) + 0x14] : 0), all = kind === 'fx' ? SENDS : MIX_SENDS;
  const never = (d) => off(d) || (k && (widthOf(d) === 6 || M.wide(widthOf(d), d[other]))); // a send to all six is the only one
  return [
    list(`${prefix}${k}`, { ...o, label: `Send ${k + 1}` }, at, [[NONE, 'None'], ...range(0, 15).map((v) => [v, all[1][v]])], {
      relayout: true, set: (d, v) => { if (d[at] === v) return; M.setSend(d, at, widthOf(d), v, k, front(d)); if (!k && M.wide(widthOf(d), v)) M.setSend(d, other, widthOf(d), NONE, 1, 0); },
      dynamic: (d) => { if (never(d)) return hidden; const w = widthOf(d), options = M.destinations(kind, w, !!k, k ? d[other] : M.wide(w, d[at]) ? NONE : d[other]), now = d[at]; return { options: options.some(([v]) => v === now) ? options : [...options, [now, all[w]?.[now] ?? String(now)]] }; },
    }),
    ...range(0, 4).map((n) => byRecord(`${prefix}${k}.${n}`, { ...o, label: `Send ${k + 1} value ${n + 1}` }, () => at + 1 + n, (d) => (never(d) ? null : M.sendRecords(widthOf(d), d[at], k, front(d))[n] ?? null), { label: (_d, r) => `Send ${k + 1} ${sendName(r)}` })),
  ];
}
export function studioParams() {
  const out = [{ key: 'path', section: 'path', group: 'Signal path', label: 'Show', view: true, control: 'list', options: [[-1, 'All effects buses'], ...range(0, 8).map((b) => [b, `FX${b + 1}`])], relayout: true, get: () => view.path ?? -1, set: (_d, v) => { view.path = v; }, dynamic: (d) => ({ options: [[-1, 'All effects buses'], ...range(0, 8).filter((b) => M.isBusHead(d, b)).map((b) => [b, busText(d, b)])] }) }];
  for (let i = 0; i < 8; i++) {
    const a = M.inputAt(i), o = { section: 'inputs', group: `Input ${i + 1}` }, follows = (d) => !M.isInputHead(d, i), width = (d) => M.inputWidth(d, i);
    out.push(
      { key: `in${i}.w`, ...o, label: 'Group', control: 'list', relayout: true, options: [[1, 'Mono'], [2, 'Stereo'], [6, '5.1']], help: 'Mono, a stereo pair with the next input, or six inputs for 5.1.', get: width, set: (d, v) => M.setInputWidth(d, i, v), dynamic: (d) => (i & 1 || follows(d) ? hidden : { options: [[1, 'Mono'], [2, 'Stereo'], ...(i ? [] : [[6, '5.1']])] }) },
      signedList(`in${i}.sel`, { ...o, label: 'Source', help: 'Counts while I/O Config (Master page) is Studio.' }, a + 7, LISTS.input),
      list(`in${i}.pad`, { ...o, label: 'Pad' }, a + 5, LISTS.pad, { dynamic: (d) => (follows(d) ? hidden : {}) }),
    );
    for (const k of [0, 1]) {
      const e = M.eqAt(i, k);
      out.push(list(`in${i}.eq${k}`, { ...o, label: `EQ${k + 1}` }, e, LISTS.eq, { relayout: true, set: (d, v) => { if (d[e] !== v) M.setEq(d, i, k, v); }, dynamic: (d) => (follows(d) ? hidden : {}) }),
        ...range(0, 3).map((n) => byRecord(`in${i}.eq${k}.${n}`, { ...o, label: `EQ${k + 1} value ${n + 1}` }, () => e + 1 + n, (d) => (follows(d) ? null : M.eqRecords(d[e], k)[n]), { label: (_d, r) => `EQ${k + 1} ${eqName(r)}` })));
    }
    const s = { section: 'sends', group: `Input ${i + 1} sends` };
    out.push(...send(`in${i}.s`, s, 'fx', i, 0, width, follows), ...send(`in${i}.s`, s, 'fx', i, 1, width, follows), list(`in${i}.front`, { ...s, label: 'Front', help: 'L-R leaves the centre speaker out.' }, a + 0x14, LISTS.front, {
      relayout: true, dynamic: (d) => (follows(d) || !M.wide(width(d), d[a + 0x15]) || (width(d) === 6 && !d[a + 0x15]) ? hidden : {}),
    }));
  }
  out.push(...analogIn((i) => M.inputAt(i) + 6, 'Counts while I/O Config (Master page) is Studio.'));
  for (let b = 0; b < 8; b++) {
    const a = M.busAt(b), o = { section: 'buses', group: `FX bus ${b + 1}` }, follows = (d) => !M.isBusHead(d, b), width = (d) => M.busWidth(d, b), head = (more) => ({ dynamic: (d) => (follows(d) ? hidden : {}), ...more }), kind = (d) => (d[a + 8] ? 'preset' : 'chain');
    out.push(
      { key: `fx${b}.w`, ...o, label: 'Width', control: 'list', relayout: true, options: [[1, 'Mono'], [2, 'Stereo'], [6, '5.1']], help: 'Another width clears the effect of the bus.', get: width, set: (d, v) => M.setBusWidth(d, b, v), dynamic: (d) => (b & 1 || follows(d) ? hidden : { options: [[1, 'Mono'], [2, 'Stereo'], ...(b ? [] : [[6, '5.1']])] }) },
      list(`fx${b}.type`, { ...o, label: 'Type', help: 'One FX preset, or a chain of up to eight.' }, a + 8, [[1, 'Preset'], [0, 'Chain']], head({ relayout: true, set: (d, v) => { if (d[a + 8] !== v) { d[a + 8] = v; d[a + 0x0b] = 0; M.clearBus(d, b); } } })),
      { key: `fx${b}.id`, ...o, label: 'Effect', control: 'list', relayout: true, options: everyId('preset'), get: (d) => u16(d, a), set: (d, v) => { if (u16(d, a) !== v) playOn(d, b, v); }, dynamic: (d, ctx) => (follows(d) ? hidden : { label: d[a + 8] ? 'FX Preset' : 'Chain', options: objectChoices(kind(d), width(d), ctx, u16(d, a)) }) },
      list(`fx${b}.ch`, { ...o, label: 'MIDI Channel', help: 'Program changes on it select this bus\'s effect, unless Lock is on.' }, a + 6, LISTS.channel, head()),
      list(`fx${b}.lock`, { ...o, label: 'Lock', help: 'On: program changes leave the effect as it is, and it gets its DSP units before the other buses.' }, a + 0x0b, [[0, 'Off'], [1, 'On']], head()),
      list(`fx${b}.mode`, { ...o, label: 'Mix Mode' }, a + 9, LISTS.mixMode, head()),
    );
    const m = { section: 'mix', group: `FX bus ${b + 1} to mix` };
    out.push(...send(`fx${b}.m`, m, 'mix', b, 0, width, follows), ...send(`fx${b}.m`, m, 'mix', b, 1, width, follows));
  }
  out.push({ key: 'quick.bus', section: 'quick', group: 'FX bus', label: 'Show bus', view: true, relayout: true, control: 'list', options: range(0, 8).map((b) => [b, `FX${b + 1}`]), get: (d) => M.busHead(d, view.bus), set: (_d, v) => { view.bus = v; }, dynamic: (d) => ({ options: range(0, 8).filter((b) => M.isBusHead(d, b)).map((b) => [b, busText(d, b)]) }) });
  for (let n = 0; n < 8; n++) out.push(...quickPage(`page:${n}`, { section: 'quick', group: `Quick page ${n + 1}` }, () => M.busQuick(view.bus, n), (d) => busAlgorithm(d, n)));
  out.push(...modulation('studio'));
  for (let n = 0; n < 8; n++) {
    const a = M.outputAt(n), o = { section: 'outputs', group: `Output ${n + 1}${n === 4 ? ' / AES L' : n === 5 ? ' / AES R' : ''}` };
    out.push(list(`out${n}.src`, { ...o, label: 'Source', help: 'Before the effects, after them, or the mix.', relayout: true }, a, LISTS.outSource), list(`out${n}.n`, { ...o, label: 'Bus' }, a + 1, range(0, 8).map((v) => [v, String(v + 1)]), { dynamic: (d) => (d[a] ? {} : hidden) }), level(`out${n}.lvl`, { ...o, label: 'Level' }, a + 2));
  }
  out.push(...analogOut('bal', 6, 7));
  return out;
}
/** The gains of the unit's analog input jacks, whichever input takes them. */
const analogIn = (at, help) => range(0, 8).map((i) => list(`ain${i}`, { section: 'inputs', group: 'Analog input gain', label: `Analog In ${i + 1}`, ...(help ? { help } : {}) }, at(i), LISTS.inputLevel));
const OUT = () => M.blockOf(56)[0];
const level = (key, o, at) => byRecord(key, o, () => at, OUT);
const UNBALANCED = [[0, '-18dB'], [1, '-12dB'], [2, '-6dB']]; // the same settings are 6 dB lower there
const analogOut = (key, balanced, lvl) => [list(key, { section: 'outputs', group: 'Analog outputs', label: 'Type' }, HEAD + balanced, LISTS.balanced, { relayout: true }), list(`${key}.lvl`, { section: 'outputs', group: 'Analog outputs', label: 'Level' }, HEAD + lvl, LISTS.analogLevel, { dynamic: (d) => (d[HEAD + balanced] ? {} : { options: UNBALANCED }) })];
/** Gives a bus an effect: its quick pages become those of the chain, or the preset's own, as far as they are known here. */
export function playOn(d, b, id) {
  M.clearBus(d, b); put16(d, M.busAt(b), id);
  if (d[M.busAt(b) + 8]) M.quickFrom(d, M.busQuick(b, 0), id);
  else { const c = M.chainData(id); if (c) d.set(c.subarray(M.chainQuick(0), M.chainQuick(8)), M.busQuick(b, 0)); }
}

// ------------------------------------------------------------------ chains, presets
export function chainParams() {
  const out = [{ key: 'width', section: 'boxes', group: 'Chain', label: 'Width', control: 'list', relayout: true, options: [[1, 'Mono'], [2, 'Stereo'], [6, '5.1']], help: 'A bus takes only chains of its own width. Another width clears the boxes.', get: (d) => d[HEAD + 2], set: (d, v) => { if (d[HEAD + 2] === v) return; d[HEAD + 2] = v; range(0, 8).forEach((i) => { put16(d, M.boxAt(i), 0); M.clearQuick(d, M.chainQuick(i)); }); } }];
  const there = (d, i) => i < M.boxesOf(d);
  for (let i = 0; i < 8; i++) {
    const a = M.boxAt(i), o = { section: 'boxes', group: `Box ${i + 1}` };
    out.push({ key: `box${i}`, ...o, label: 'FX Preset', control: 'list', relayout: true, options: everyId('preset'), get: (d) => u16(d, a), set: (d, v) => { if (u16(d, a) === v) return; put16(d, a, v); M.quickFrom(d, M.chainQuick(i), v); }, dynamic: (d, ctx) => (there(d, i) ? { options: objectChoices('preset', d[HEAD + 2], ctx, u16(d, a)) } : hidden) });
  }
  for (let i = 0; i < 8; i++) out.push(...quickPage(`box:${i}`, { section: 'quick', group: `Box ${i + 1} quick page` }, () => M.chainQuick(i), (d) => (there(d, i) && u16(d, M.boxAt(i)) ? M.algorithmOf(u16(d, M.boxAt(i))) : undefined)));
  return [...out, ...modulation('chain')];
}
const NUMBERS = [...new Set(Object.values(FX).flatMap((a) => a.p.map((r) => r[0])))].sort((a, b) => a - b);
export function presetParams() {
  const alg = M.algorithmAt;
  return [
    { key: 'alg', section: 'main', group: 'Effect', label: 'FX Algorithm', control: 'list', relayout: true, options: [[0, '0 None'], ...Object.entries(FX).map(([n, a]) => [Number(n), `${n} ${a.n}`])], help: 'Another algorithm starts with its own standard values.', get: alg, set: (d, v) => { if (v !== alg(d)) M.setAlgorithm(d, v); } },
    ...NUMBERS.map((n) => byRecord(`v${n}`, { section: 'main', group: 'Parameters', label: `Parameter ${n}` }, () => M.VALUE + n, (d) => M.recordsOf(alg(d)).find((r) => r[0] === n) ?? null, { label: (_d, r) => r[1] })),
  ];
}

// ------------------------------------------------------------------ master, remote
const bits = (key, o, at, shift, width, options, more = {}) => ({ key, ...o, control: 'list', options, get: (d) => d[at] >> shift & (1 << width) - 1, set: (d, v) => { d[at] = d[at] & ~((1 << width) - 1 << shift) | v << shift; }, ...more });
export function masterParams() {
  const at = (n) => HEAD + n, midi = { section: 'main', group: 'MIDI' }, dig = { section: 'main', group: 'Digital audio' }, tempo = { section: 'main', group: 'Tempo' }, out = [];
  out.push(
    list('chan', { ...midi, label: 'Studio Channel', help: 'Program changes on it select the studio. Each effects bus has its own channel.' }, at(0x30), LISTS.channel),
    { key: 'dev', ...midi, label: 'SysEx ID', control: 'list', options: range(0, 128).map((v) => [v, String(v)]), help: 'Set the device ID here to the same number, or to 127, which always works.', get: (d) => d[at(0x0b)], set: (d, v) => { d[at(0x0b)] = v; } },
    list('io', { section: 'main', group: 'Inputs and outputs', label: 'I/O Config', help: 'Whose input sources, input levels and outputs count: those of the studio, or those of the Master.' }, at(0x0c), LISTS.ioConfig, { relayout: true }),
    list('clock', { ...dig, label: 'Clock Source', help: 'Another source than Int needs its signal, or there is no sound.' }, at(0x0e), LISTS.clock), bits('word', { ...dig, label: 'Word Length' }, at(0x10), 4, 2, LISTS.word), bits('dither', { ...dig, label: 'Dither Type' }, at(0x10), 6, 2, LISTS.dither), bits('format', { ...dig, label: 'Format' }, at(0x10), 2, 1, LISTS.format),
    list('tdif', { ...dig, label: 'TDIF Type' }, at(0x11), LISTS.tdif), list('tdiflen', { ...dig, label: 'TDIF Length' }, at(0x17), LISTS.tdifLength),
    { key: 'bpm', ...tempo, label: 'Tempo', min: 1, max: 254, get: (d) => d[at(0x0d)], set: (d, v) => { d[at(0x0d)] = v; } }, bits('bpmsrc', { ...tempo, label: 'Source' }, at(0x3d), 0, 1, LISTS.tempoSource), list('sync', { ...tempo, label: 'Sync' }, at(8), LISTS.sync),
  );
  for (let i = 0; i < 8; i++) { const a = at(0x4a + 0x28 * i), o = { section: 'inputs', group: `Input ${i + 1}` }; out.push(signedList(`in${i}.sel`, { ...o, label: 'Source' }, a + 7, LISTS.input)); }
  out.push(...analogIn((i) => at(0x4a + 0x28 * i + 6)));
  for (let n = 0; n < 8; n++) { const a = at(0x18a + 4 * n), o = { section: 'outputs', group: `Output ${n + 1}${n === 4 ? ' / AES L' : n === 5 ? ' / AES R' : ''}` }; out.push(list(`out${n}.src`, { ...o, label: 'Source', relayout: true }, a, LISTS.outSource), list(`out${n}.n`, { ...o, label: 'Bus' }, a + 1, range(0, 8).map((v) => [v, String(v + 1)]), { dynamic: (d) => (d[a] ? {} : hidden) }), level(`out${n}.lvl`, { ...o, label: 'Level' }, a + 2)); }
  return [...out, ...analogOut('bal', 0x12, 0x13)];
}
export function remoteParams() {
  const at = (n) => HEAD + n, o = { section: 'main', group: 'RSP8' }, bank = (key, label, a) => list(key, { ...o, label }, at(a), range(1, 8).map((v) => [v, String(v)])), number = range(0, 128).map((v) => [v, String(v)]);
  const out = [list('knob', { ...o, label: 'Knob Mode' }, at(0), LISTS.knobMode), bank('knobbank', 'Knob Bank', 3), list('joy', { ...o, label: 'Joystick Mode' }, at(1), LISTS.joystickMode), bank('joybank', 'Joystick Bank', 4), list('three', { ...o, label: '3-Way Mode' }, at(6), LISTS.threeWay), list('xmit', { ...o, label: 'MIDI Xmit', help: 'Whether its controls work this KSP8, go out by MIDI, or both.' }, at(5), LISTS.transmit), { key: 'light', ...o, label: 'Backlight', min: 1, max: 127, get: (d) => d[at(2)], set: (d, v) => { d[at(2)] = v; } }];
  for (let b = 0; b < 8; b++) for (let k = 0; k < 8; k++) { const g = { section: 'knobs', group: `Knob bank ${b + 1}` }; out.push(list(`k${b}.${k}c`, { ...g, label: `Knob ${k + 1} Channel` }, at(7 + 8 * b + k), LISTS.remoteChannel), list(`k${b}.${k}n`, { ...g, label: `Knob ${k + 1} Controller` }, at(0x47 + 8 * b + k), number)); }
  for (let b = 0; b < 8; b++) ['X', 'Y', 'Radius', 'Angle'].forEach((t, k) => { const g = { section: 'joysticks', group: `Joystick bank ${b + 1}` }; out.push(list(`j${b}.${k}c`, { ...g, label: `${t} Channel` }, at(0xc7 + 4 * b + k), LISTS.remoteChannel), list(`j${b}.${k}n`, { ...g, label: `${t} Controller` }, at(0xe7 + 4 * b + k), number)); });
  return out;
}
