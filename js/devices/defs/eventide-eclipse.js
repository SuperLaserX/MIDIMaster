// Eventide Eclipse: two effect blocks with 111 algorithms, a routing, modulators. Messages F0 1C 70 <id> <code> <text, closed by a 00> F7, read
// from its own OS 4.01 and checked by running it (tools/eventide/eclipse, docs/devices/eventide-eclipse.md).
//
//   35 -> 36 <program text>    the program in use; 36 sent: the unit runs it, nothing is stored
//   2D "<key> <value>" -> 2E   sets one object, or only asks for it; 2B "<key>" -> 2C, 31 -> 32: menus
//   10 -> 37                   all user programs as one file (sent back it replaces them all)
//   07 -> 16                   the setup with the MIDI maps (never sent back: the unit stops until it is switched off)
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { h, clear, toast } from '../../core/ui/dom.js';
import { hashBytes, tidy, effectKind } from './translate-helpers.js';
import { programChoices } from '../generic/program-list.js';
import { ask } from './akai-sampler-common.js';
import * as T from './eventide-eclipse-text.js';
import * as S from './eventide-eclipse-setup.js';
import { programsIn, mapsIn } from './eventide-eclipse-file.js';

const N = 'Eclipse', FAMILY = 'eventide-eclipse', FAR = 1e9, SLOTS = 77, CLOCKS = 31;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), isNum = Number.isFinite;

// ------------------------------------------------------------------ messages
const idOf = (ctx) => clamp(Number(ctx?.deviceId ?? 1) || 0, 0, 127);
export const msg = (ctx, code, text = '') => Uint8Array.from([0xf0, 0x1c, 0x70, idOf(ctx), code, ...Array.from(text, (c) => ((c >= ' ' && c <= '~') || c === '\r' || c === '\n' ? c.charCodeAt(0) : 63)), 0, 0xf7]);
const set = (ctx, key, v) => msg(ctx, 0x2d, `${key}${v === undefined ? '' : ` ${v}`}`);
export const isUnit = (b) => b?.length > 5 && b[0] === 0xf0 && b[1] === 0x1c && b[2] === 0x70 && b[b.length - 1] === 0xf7;
const code = (b, c) => isUnit(b) && b[4] === c;
export const says = (b) => { let s = ''; for (let i = 5; i < b.length - 1; i++) if (b[i]) s += String.fromCharCode(b[i]); return s; };
const programIn = (b) => (code(b, 0x36) ? T.dataOf(says(b)) : null);
/** "2E 40050007 4 '[005] Mine'" -> the words behind the key, or null for the answer of another object. */
const answer = (b, key) => { if (!code(b, 0x2e)) return null; const m = /^\s*(\w+)\s*([^]*?)\s*$/.exec(says(b)); return m && m[1].toLowerCase() === key ? m[2] : null; };
const menuIn = (b) => { if (!code(b, 0x2c) && !code(b, 0x32)) return null; const l = S.valuesIn(says(b)); return l.length ? l : null; };

// ------------------------------------------------------------------ what this page knows of the unit behind it
const states = new WeakMap(), fresh = () => ({ slot: null, list: null });
const stateOf = (key) => { if (!key) return fresh(); let s = states.get(key); if (!s) states.set(key, (s = fresh())); return s; };
const stateIn = (ctx) => stateOf(ctx?.data), stateFor = (api) => stateOf(api.g.objectData);
/** The unit has two places for sounds, 2 and 4, and block A can be in either: the name of its algorithm tells. */
const PLACES = ['2', '4'], probes = (ctx) => PLACES.map((p) => msg(ctx, 0x31, `${p}01000b`));
const titleIn = (b) => { if (!code(b, 0x32)) return null; const m = /^\s*COL \w+ ([24])01000b \w+ (?:'([^']*)'|(\S+))/i.exec(says(b)); return m ? [m[1], m[2] ?? m[3]] : null; };
function noteTitle(s, p, [place, title]) {
  s.titles = { ...s.titles, [place]: title.trim() }; const a = T.algOf(p, 'a')?.raw.trim(), b = T.algOf(p, 'b')?.raw.trim(), t = s.titles;
  s.slot = a !== b && t[2] === a && t[4] === b ? '2' : a !== b && t[4] === a && t[2] === b ? '4' : null;
}
const keyOf = (s, b, c) => (b === 'c' ? `6${c.at}` : s.slot ? `${b === 'a' ? s.slot : s.slot === '2' ? '4' : '2'}${c.at}` : null);

// ------------------------------------------------------------------ the parameters of a program
const TOO_LONG = `The ${N} has no room for more changed settings in this program: a longer one stops it. Put other settings back to their start values first.`, tooLong = (p) => T.unitSize(p) > T.LIMIT;
const warn = (t) => { try { toast(t, 'warn', 9000); } catch { /* no page */ } };
const P = (d) => T.parse(d) ?? T.parse(START), change = (d, f) => { const p = P(d), was = T.textIn(d), q = structuredClone(p); f(q); if (tooLong(q) && T.unitSize(q) > T.unitSize(p)) { warn(TOO_LONG); return; } if (T.textOf(q) !== was || String(q.links.map((l) => l?.name)) !== String(p.links.map((l) => l?.name))) T.write(d, q); };
const own = (o) => ({ offset: 0, size: 1, generator: false, ...o });
const ALGS = Array.from({ length: 230 }, (_, i) => i + 100).filter((n) => T.algorithm(n)), algOptions = ALGS.map((n) => [n, `${n} ${T.algorithm(n).title}`]);
const stepOf = (c, v) => (c.list ? v : Math.round(v / c.step)), valueAt = (c, n) => (c.list ? n : Number((n * c.step).toFixed(6)));
const numberIn = (t) => { const m = /-?\d+(\.\d+)?|-?\.\d+/.exec(String(t).replace(',', '.')); return m ? Number(m[0]) : null; };
const slotParams = (b, count, tag) => Array.from({ length: count }, (_, i) => own({
  key: `${b}${i}`, label: `${tag} ${i + 1}`, group: tag, block: b, at: i, min: -FAR, max: FAR,
  get: (d) => { const p = P(d), c = T.algOf(p, b)?.controls[i]; return c ? stepOf(c, T.valueOf(p, b, c)) : 0; },
  set: (d, v) => change(d, (p) => { const c = T.algOf(p, b)?.controls[i]; if (c && stepOf(c, T.valueOf(p, b, c)) !== Math.round(v)) T.setValue(p, b, c, valueAt(c, Math.round(v))); }),
  dynamic: (d) => {
    const p = P(d), c = T.algOf(p, b)?.controls[i]; if (!c) return { hidden: true, min: 0, max: 0, label: `${tag} ${i + 1}` };
    const more = { hidden: false, label: c.label, help: c.more ? 'The unit moves other settings with this one. Get from device shows them.' : c.with ? `Also sets: ${c.with.map((k) => T.algOf(p, b).byName.get(k)?.label).filter(Boolean).join(', ')}.` : '' };
    if (c.list) return { ...more, options: c.list.map((t, n) => [n, t === 'off' ? 'Off' : t]), control: 'list', min: 0, max: c.max };
    const now = T.valueOf(p, b, c), at = stepOf(c, now), min = stepOf(c, c.min), max = stepOf(c, c.max);
    return { ...more, min, max, options: undefined, format: (n) => T.show(c, n === at ? now : valueAt(c, n)), parse: (t) => { const v = numberIn(t); return v === null ? null : clamp(stepOf(c, v), min, max); }, control: max - min > 65000 ? 'text' : 'knob' };
  },
}));
const bits = (key, label, group, of, bit) => own({ key, label, group, min: 0, max: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch', get: (d) => (P(d)[of] & bit ? 1 : 0), set: (d, v) => change(d, (p) => { p[of] = v ? p[of] | bit : p[of] & ~bit; }), help: `A mark for the program list of the unit. It does not change the sound` });
const EFFECTS = [['Pitch', 2], ['Reverb', 4], ['Delay', 8], ['Modulation', 16], ['Multi', 32], ['EQ', 64], ['Dynamics', 128]], SOURCES = [['Guitar', 1], ['Vocals', 2], ['Drums', 4], ['Keyboard', 8], ['Special FX', 16]];
const KEYS = { a: ['40030101', '40030102', '40030104', '40030105'], b: ['40030111', '40030112', '40030114', '40030115'] };
const blockParams = ['a', 'b'].flatMap((b) => {
  const g = `Block ${b.toUpperCase()}`, side = (what, i) => ['mix', 'level'][what] + (i + 1);
  return [
    own({ key: `alg_${b}`, label: 'Algorithm', group: g, size: 2, min: 100, max: 329, options: algOptions, control: 'list', relayout: true, get: (d) => P(d)[b].alg, set: (d, v) => change(d, (p) => T.setAlgorithm(p, b, v)), help: 'Another algorithm starts with its own values' }),
    own({ key: `bypass_${b}`, label: 'Bypass', group: g, min: 0, max: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch', get: (d) => (P(d)[b].bypass ? 1 : 0), set: (d, v) => change(d, (p) => { p[b].bypass = !!v; }) }),
    ...[0, 1].map((i) => own({ key: `${b}_${side(0, i)}`, label: `Mix ${i + 1}`, group: g, min: 0, max: 100, unitKey: KEYS[b][i], format: (v) => `${v} %`, get: (d) => Math.round(P(d)[b].mix[i]), set: (d, v) => change(d, (p) => { p[b].mix[i] = clamp(v, 0, 100); }), help: `Effect against the direct sound, channel ${i + 1}` })),
    ...[0, 1].map((i) => own({ key: `${b}_${side(1, i)}`, label: `Level ${i + 1}`, group: g, size: 2, min: -1445, max: 0, unitKey: KEYS[b][2 + i], scale: 0.1, format: (v) => `${(v / 10).toFixed(1)} dB`, parse: (t) => { const v = numberIn(t); return v === null ? null : clamp(Math.round(10 * v), -1445, 0); }, get: (d) => Math.round(10 * P(d)[b].level[i]), set: (d, v) => change(d, (p) => { p[b].level[i] = clamp(v, -1445, 0) / 10; }), help: `Output of the block, channel ${i + 1}` })),
  ].map((q) => (b === 'b' ? { ...q, dynamic: (d) => (P(d).routing === 4 ? { readOnly: true, help: 'Crossfade plays block A only' } : { readOnly: false, help: q.help }) } : q));
});
const hotOptions = (p) => { const l = [['', 'None'], ...Object.entries(T.COMMON_KEYS), ...T.targets(p)]; return l; };
const hotParams = Array.from({ length: T.HOT }, (_, i) => own({
  key: `hot${i}`, label: `Hot key ${i + 1}`, group: 'Hot keys', size: 2, min: 0, max: 999, control: 'list',
  get: (d) => { const p = P(d), n = hotOptions(p).findIndex(([k]) => k === p.hot[i]); return n < 0 ? (p.hot[i] === T.NO_KEY ? 0 : 999) : n; },
  set: (d, v) => change(d, (p) => { const o = hotOptions(p)[v]; if (o) p.hot[i] = o[0] || T.NO_KEY; }),
  dynamic: (d) => { const p = P(d), l = hotOptions(p), other = p.hot[i] !== T.NO_KEY && !l.some(([k]) => k === p.hot[i]); return { options: [...l.map(([, t], n) => [n, t]), ...(other ? [[999, `Unit object ${p.hot[i]}`]] : [])], help: 'What this knob shows on the unit under HOT KEYS' }; },
}));
const newLink = (block, name) => ({ block, name, star: '*', source: 'ext1', flags: 0xc0, sep: '/', amount: 0 });
const linkParams = Array.from({ length: T.LINKS }, (_, i) => {
  const g = `Connection ${i + 1}`, l = (d) => P(d).links[i], base = { group: g, link: i }, edit = (f) => (d, v) => change(d, (p) => { if (p.links[i] && !p.links[i].raw) f(p.links[i], v); }), shown = (d, more = {}) => ({ hidden: !l(d) || !!l(d).raw, ...more });
  const amount = (k, label, help) => own({ ...base, key: `link${i}_${k}`, label, size: 4, min: -100000, max: 100000, control: 'text', get: (d) => Math.round(100 * (l(d)?.[k] ?? 0)), set: edit((x, v) => { x[k] = v / 100; }), format: (v) => String(v / 100), parse: (t) => { const v = numberIn(t); return v === null ? null : clamp(Math.round(100 * v), -100000, 100000); }, dynamic: (d) => { const x = l(d), two = x && (x.flags & 7) === 4; return shown(d, { hidden: !x || !!x.raw || (k === 'max' && !two), label: k === 'amount' && two ? 'Minimum' : label }); }, help });
  return [
    own({ ...base, key: `link${i}_to`, label: 'Setting', size: 2, min: 0, max: 999, control: 'list', relayout: true,
      get: (d) => { const x = l(d); if (!x) return 0; const n = T.targets(P(d)).findIndex(([k]) => !x.raw && k === `${x.block}:${x.name}`); return n < 0 ? 999 : n + 1; },
      set: (d, v) => change(d, (p) => { if (!v) p.links[i] = null; else { const o = T.targets(p)[v - 1]; if (!o) return; const [b, name] = [o[0][0], o[0].slice(2)]; p.links[i] = p.links[i] && !p.links[i].raw ? { ...p.links[i], block: b, name } : newLink(b, name); } }),
      dynamic: (d) => { const x = l(d), list = T.targets(P(d)), known = !x || (!x.raw && list.some(([k]) => k === `${x.block}:${x.name}`)); return { options: [[0, 'None'], ...list.map(([, t], n) => [n + 1, t]), ...(known ? [] : [[999, x.raw ?? `${x.block}:${x.name}`]])] }; }, help: 'The setting that a source moves' }),
    own({ ...base, key: `link${i}_from`, label: 'Source', min: 0, max: 255, control: 'list',
      get: (d) => { const n = T.SOURCES.indexOf(l(d)?.source); return n < 0 ? (l(d) ? 255 : 0) : n; }, set: edit((x, v) => { if (T.SOURCES[v]) x.source = T.SOURCES[v]; }),
      dynamic: (d) => shown(d, { options: [...T.SOURCES.map((s, n) => [n, sourceText(s)]), ...(l(d) && !T.SOURCES.includes(l(d).source) ? [[255, String(l(d).source)]] : [])] }), help: 'Ext 1 to 16 are set on the Setup page, under Controllers' }),
    own({ ...base, key: `link${i}_type`, label: 'Type', min: 0, max: 7, control: 'list', options: T.TYPES.map((t, n) => [n, t]), relayout: true,
      get: (d) => (l(d)?.flags ?? 0) & 7, set: edit((x, v) => { x.flags = (x.flags & ~7) | v; if (v === 4) x.max ??= x.amount; else delete x.max; }), dynamic: (d) => shown(d), help: 'Absolute: the source replaces the value. Unipolar and bipolar: it moves the value up, or both ways' }),
    amount('amount', 'Amount', 'How far the source moves the setting, in its own unit'), amount('max', 'Maximum', 'The value with the source at its end'),
  ];
}).flat();
const sourceText = (s) => ({ bpm: 'Tempo', 'lfo#1': 'LFO 1', 'adsr#1': 'ADSR 1', 'follower#1': 'Follower 1' })[s] ?? s.replace(/^ext/, 'Ext ').replace(/^hotkey_/, 'Hot key ').replace(/^param/, 'Parameter ');
const ROUTING = ['Series', 'Parallel', 'Dual', 'Dual mono', 'Crossfade'];
const aParams = slotParams('a', SLOTS, 'Settings A'), bParams = slotParams('b', SLOTS, 'Settings B'), cParams = slotParams('c', CLOCKS, 'Modulators');
const params = [
  own({ key: 'routing', label: 'Routing', group: 'Program', min: 0, max: 4, options: ROUTING.map((t, n) => [n, t]), control: 'list', unitKey: '40010007', get: (d) => P(d).routing, set: (d, v) => change(d, (p) => { if (p.routing !== v) T.setRouting(p, v); }), help: 'How the two blocks are connected. Crossfade: only block A plays, and the unit fades from one program to the next' }),
  own({ key: 'tempo', label: 'Tempo', group: 'Program', size: 2, min: 30, max: 300, unitKey: '40090002', format: (v) => `${v} BPM`, get: (d) => Math.round(P(d).tempo), set: (d, v) => change(d, (p) => { if (Math.round(p.tempo) !== v) T.setTempo(p, v); }), help: 'Settings with a note value follow it' }),
  ...blockParams, ...EFFECTS.map(([t, bit]) => bits(`fx_${bit}`, t, 'Effect categories', 'effects', bit)), ...SOURCES.map(([t, bit]) => bits(`src_${bit}`, t, 'Source categories', 'sources', bit)),
  ...hotParams, ...aParams, ...bParams, ...cParams, ...linkParams,
];

// ------------------------------------------------------------------ start programs of our own, for a new page and for other makers' effects
function build(name, a, b, { values = {}, routing = 0, mix = {} } = {}) {
  const block = (alg, m) => ({ alg, bypass: false, mix: [m, m], level: [0, 0], values: new Map() });
  const p = { number: 0, version: '4.01', name, effects: 0, sources: 0, routing, a: block(a, mix.a ?? 100), b: block(b, mix.b ?? 100), c: { values: new Map() }, hot: Array(T.HOT).fill(T.NO_KEY), links: Array(T.LINKS).fill(null), tempo: 100 }; T.setTempo(p, 120);
  for (const [k, v] of Object.entries(values)) { const [x, n] = k.split(':'); T.setValue(p, x, T.algOf(p, x).byName.get(n), v); }
  return T.write(new Uint8Array(T.SIZE), p);
}
const STARTS = {
  through: ['Through', () => build('Through', 101, 101)],
  delay: ['Delay', () => build('Echo', 138, 101, { mix: { a: 35 }, values: { 'a:dly_1': 27, 'a:dly_2': 27, 'a:dly1': 400, 'a:dly2': 400, 'a:fb': 30, 'a:depth1': 0, 'a:depth2': 0 } })],
  reverb: ['Reverb', () => build('Hall', 101, 271, { mix: { b: 30 }, values: { 'b:rdcy_1': 31, 'b:rdcy1': 2.5 } })],
  both: ['Delay and reverb', () => build('Echo and hall', 138, 271, { mix: { a: 30, b: 30 }, values: { 'a:dly_1': 27, 'a:dly_2': 27, 'a:dly1': 400, 'a:dly2': 400, 'a:fb': 30, 'a:depth1': 0, 'a:depth2': 0, 'b:rdcy_1': 31, 'b:rdcy1': 2.5 } })],
  chorus: ['Chorus', () => build('Slow chorus', 320, 101)], flanger: ['Flanger', () => build('Flanger', 323, 101)], phaser: ['Phaser', () => build('Phaser', 321, 101)],
  pitch: ['Pitch shift', () => build('Octave down', 244, 101, { mix: { a: 50 }, values: { 'a:int1': -1200 } })],
};
const START = STARTS.both[1]();

// ------------------------------------------------------------------ Head Library
const FX = { modulation: [['chorus', 'mknob7'], ['flanger', 'mknob7'], ['phaser', 'mknob7']] };
const KIND = (A) => { const t = `${A.title} ${A.info}`; return /reverb|verb|room/i.test(A.title) ? 'reverb' : /delay|tap|loop|dly/i.test(A.title) ? 'delay' : /distort|fuzz|preamp|bass pre|driv/i.test(t) ? 'drive' : /chorus/i.test(A.title) ? 'chorus' : /flang/i.test(A.title) ? 'flanger' : /phas/i.test(A.title) ? 'phaser' : /shift|detune|diatonic|wammy|crystal|correct|vibrato/i.test(A.title) ? 'pitch' : /trem|pan/i.test(A.title) ? 'tremolo' : /mute|thru|dither|tuner|oscillator/i.test(A.title) ? null : 'other'; };
const near = (p, b, re) => { const c = T.algOf(p, b).controls.find((x) => !x.list && re.test(x.label)); return c ? { v: T.valueOf(p, b, c), show: c.show, c } : null; };
const seconds = (x) => (x ? x.v * (/ ms/.test(x.show) ? 0.001 : / sec/.test(x.show) ? 1 : NaN) : NaN);
const NAMES = { chorus: 'CHORUS', flanger: 'FLANGER', phaser: 'PHASER', pitch: 'PITCH SHIFT', tremolo: 'TREMOLO', other: 'EFFECT' };
function toCommon(d) {
  const p = P(d), effects = {};
  for (const b of ['a', 'b']) {
    const k = KIND(T.algOf(p, b)), level = p[b].bypass ? 0 : clamp((p[b].mix[0] + p[b].mix[1]) / 200, 0, 1); if (!k) continue;
    const t = seconds(near(p, b, k === 'reverb' ? /reverb decay|^decay/i : /delay|tap 1/i)), fb = near(p, b, /^feedback/i);
    if (k === 'reverb' && !effects.reverb) { const pre = 1000 * seconds(near(p, b, /pre-delay/i)); effects.reverb = { type: 'REVERB', level, ...(isNum(t) ? { seconds: t, time: clamp(t / 20, 0, 1) } : {}), ...(isNum(pre) ? { preDelayMs: pre, preDelay: clamp(pre / 500, 0, 1) } : {}) }; }
    else if (k === 'delay' && !effects.delay) effects.delay = { type: 'DELAY', level, ...(isNum(t) ? { ms: 1000 * t, time: clamp(t / 2, 0, 1) } : {}), ...(fb ? { feedback: clamp(Math.abs(fb.v) / 100, 0, 1) } : {}) };
    else if (k === 'drive' && !effects.drive) effects.drive = { type: 'DISTORTION', level };
    else if (NAMES[k] && !effects.modulation) { const r = near(p, b, /^(speed|rate)/i); effects.modulation = { type: NAMES[k], level, ...(r && / hz/i.test(r.show) ? { hz: r.v } : {}) }; }
  }
  if (!Object.keys(effects).length) effects.modulation = { type: 'EFFECT', level: 0 };
  return { model: COMMON_MODEL, kind: 'effect', name: p.name.trim(), effects, extra: { family: FAMILY, model: N, text: T.textIn(d), match: hashBytes(Uint8Array.from(T.textIn(d).replace(/^[^\n]*\n[^\n]*\n/, ''), (c) => c.charCodeAt(0))) } };
}
function fromCommon(c, base) {
  const r = emptyReport(), exact = c?.extra?.family === FAMILY && typeof c.extra.text === 'string' ? T.dataOf(c.extra.text) : null;
  if (exact) { r.mapped.push('Program (exact)'); return { data: exact, report: tidy(r) }; }
  const fx = c?.effects ?? {}, on = (k) => fx[k] && (fx[k].level ?? 1) > 0, mod = on('modulation') ? 'modulation' : on('chorus') ? 'chorus' : null;
  const front = on('delay') ? 'delay' : mod, first = front === 'delay' ? 138 : front ? { flanger: 323, phaser: 321, pitch: 244, tremolo: 326 }[kindOf(fx[mod].type)] ?? 320 : 101;
  if (!front && !on('reverb')) { r.dropped.push('No reverb, delay or modulation in the source: the program stays as it is'); return { data: base ? Uint8Array.from(base) : STARTS.through[1](), report: tidy(r) }; }
  const d = build(String(c?.name ?? '').trim() || 'Effect', first, on('reverb') ? 271 : 101), p = structuredClone(P(d));
  const put = (b, name, v, what) => { const x = T.algOf(p, b).byName.get(name); if (x && isNum(v)) { T.setValue(p, b, x, v); r.approximated.push(what); } }, mix = (b, v) => { if (isNum(v)) p[b].mix = [Math.round(100 * clamp(v, 0, 1)), Math.round(100 * clamp(v, 0, 1))]; };
  if (front) { r.mapped.push(`${front === 'delay' ? 'Delay' : 'Modulation'} as ${T.algorithm(first).title} in block A`); mix('a', fx[front].level); }
  if (front === 'delay') { const ms = fx.delay.ms ?? (isNum(fx.delay.time) ? fx.delay.time * 2000 : NaN); if (isNum(ms)) for (const k of ['dly_1', 'dly_2']) T.setValue(p, 'a', T.algOf(p, 'a').byName.get(k), 27); /* no note */ put('a', 'dly1', ms, 'Delay time'); put('a', 'dly2', ms, 'Delay time'); put('a', 'fb', (fx.delay.feedback ?? NaN) * 100, 'Feedback'); put('a', 'depth1', 0, 'Delay time'); put('a', 'depth2', 0, 'Delay time'); }
  else if (front) put('a', 'mknob7', fx[front].hz ?? NaN, 'Speed');
  if (on('reverb')) { r.mapped.push('Reverb as Reverb 8 in block B'); mix('b', fx.reverb.level); { const k = T.algOf(p, 'b').byName.get('rdcy_1'); T.setValue(p, 'b', k, k.max); } put('b', 'rdcy1', fx.reverb.seconds ?? (isNum(fx.reverb.time) ? fx.reverb.time * 20 : NaN), 'Reverb decay'); put('b', 'pdly', fx.reverb.preDelayMs ?? (isNum(fx.reverb.preDelay) ? fx.reverb.preDelay * 500 : NaN), 'Pre-delay'); }
  for (const k of Object.keys(fx)) if (k !== front && k !== 'reverb' && on(k)) r.dropped.push(`Effect ${k} (the program has two blocks)`);
  p.name = p.name.slice(0, T.NAME); T.write(d, p); return { data: d, report: tidy(r) };
}
const kindOf = (type) => { const t = String(type ?? ''); return /flang/i.test(t) ? 'flanger' : /phas/i.test(t) ? 'phaser' : /trem|pan/i.test(t) ? 'tremolo' : /pitch|shift|octav|harmon|detune/i.test(t) ? 'pitch' : effectKind?.(t) ?? 'chorus'; };

// ------------------------------------------------------------------ the page of a program
const TABS = [['main', 'Main'], ['a', 'Block A'], ['b', 'Block B'], ['c', 'Modulators'], ['links', 'Connections']];
const byKey = new Map(params.map((p) => [p.key, p]));
function panel(e) {
  const s = (e.st.eclipse ??= { tab: 'main' }), card = (title, ps, ...more) => h('div.card', h('div.card-head.row', h('h2.grow', title)), ps.length ? h('div.params', ps.map((q) => e.control(q))) : null, more);
  const keys = (...l) => l.map((k) => byKey.get(k)), block = (b) => { const c = b.toUpperCase(); return card(`Block ${c}`, keys(`alg_${b}`, `bypass_${b}`, `${b}_mix1`, `${b}_mix2`, `${b}_level1`, `${b}_level2`), h('p.muted.small', T.algOf(P(e.data()), b).info)); };
  const controls = (b) => { const A = T.algOf(P(e.data()), b), all = { a: aParams, b: bParams, c: cParams }[b]; return A.groups.map(([t, l], i) => card(t, l.map((c) => all[c.i]), i === 0 && A.triggers.length ? h('div.row', A.triggers.map(([label, at]) => h('button.btn.small', { title: 'The same as this trigger on the unit', disabled: !e.g.connected && !e.g.demo, onclick: () => trigger(b, at) }, label))) : null)); };
  const trigger = (b, at) => { const k = keyOf(stateIn(e.g.ctx), b, { at }); if (k) e.send([set(e.g.ctx, k, 1)]); else e.api().toast?.('Click Get from device first.', 'info', 4000); };
  const cards = () => ({
    main: () => [card('Program', keys('routing', 'tempo')), block('a'), block('b'), card('Hot keys', hotParams), card('Effect categories', EFFECTS.map(([, x]) => byKey.get(`fx_${x}`))), card('Source categories', SOURCES.map(([, x]) => byKey.get(`src_${x}`)))],
    a: () => [block('a'), ...controls('a')], b: () => [block('b'), ...controls('b')], c: () => controls('c'),
    links: () => linkParams.filter((x) => x.key.endsWith('_to')).filter((x) => x.link <= last() + 1).map((x) => card(x.group, linkParams.filter((y) => y.link === x.link && !y.dynamic(e.data()).hidden))),
  }[s.tab]());
  const last = () => P(e.data()).links.findLastIndex(Boolean);
  return {
    render(body, bar) {
      const el = h('wa-tab-group.section-tabs', { active: s.tab, 'aria-label': 'Program' }, TABS.map(([k, t]) => h('wa-tab', { panel: k }, t))); el.addEventListener?.('wa-tab-show', (ev) => { if (ev.target === el && ev.detail?.name && ev.detail.name !== s.tab) { s.tab = ev.detail.name; e.render(); } }); clear(bar).append(el);
      body.append(h('div.row.editor-split', h('div.col.grow', s.tab === 'links' ? h('p.muted.small', 'A source moves a setting. The unit has a change of a connection after Send.') : null, h('div.grid.cols-2', cards())), e.slots()));
    },
    shows: (q) => ({ main: () => !q.block && q.link === undefined, a: () => q.block === 'a' || /_a$|^a_/.test(q.key), b: () => q.block === 'b' || /_b$|^b_/.test(q.key), c: () => q.block === 'c', links: () => q.link !== undefined }[s.tab]()),
    show: (q) => { s.tab = q.block ?? (q.link !== undefined ? 'links' : 'main'); },
  };
}

// ------------------------------------------------------------------ programs in the unit
const get = (api, c, text, ok, ms = 8000) => ask(api, msg(api.ctx, c, text), ok, ms), sets = async (api, key, v, ms = 8000) => { const b = await ask(api, set(api.ctx, key, v), (r) => answer(r, key) !== null, ms); return b ? answer(b, key) : null; };
const wholeOf = (d, ctx) => { if (tooLong(P(d))) { warn(TOO_LONG); return []; } stateIn(ctx).slot = null; return [msg(ctx, 0x36, T.textIn(d)), ...probes(ctx)]; };
async function readProgram(api) {
  const s = stateFor(api), b = await get(api, 0x35, '', (r) => code(r, 0x36)); if (!b) throw new Error(`The ${N} did not answer. Set its system exclusive number to that of this page, and close a question that waits on its display.`);
  const d = programIn(b); if (!d) throw new Error(`The ${N} sent a program that is damaged. Try again.`);
  s.slot = null; s.titles = null; for (const p of PLACES) { const t = await get(api, 0x31, `${p}01000b`, (r) => titleIn(r)?.[0] === p, 3000); if (t) noteTitle(s, P(d), titleIn(t)); } return d;
}
/** A name without the sign for its kind that the unit puts before it. */
const tidyName = (t) => t.replace(/[^ -~]/g, '').trim();
/** The list of all programs as the unit has it now: [[number, name]]. */
async function listOf(api, again = false) {
  const s = stateFor(api); if (s.list && !again) return s.list;
  const b = await get(api, 0x31, '40050006', (r) => code(r, 0x32) && /\b40050006\b/.test(says(r)), 30000); if (!b) throw new Error(`The ${N} did not send its list of programs.`);
  s.list = [...says(b).matchAll(/'\[(\d+)\]([^']*)'|"\[(\d+)\]([^"]*)"/g)].map((m) => [Number(m[1] ?? m[3]), tidyName(m[2] ?? m[4])]).slice(1); return s.list; // (the first is the one chosen now; a name with ' stands in ")
}
const numberOf = (bank, i) => 100 * bank + i, nameAt = (l, n) => l.find(([x]) => x === n)?.[1] ?? '';
async function load(api, bank, i) {
  const n = numberOf(bank, i);
  for (const again of [false, true]) { const at = (await listOf(api, again)).findIndex(([x]) => x === n); if (at < 0) { if (again) break; continue; } const b = await sets(api, '40050006', at); if (Number(/\[(\d+)\]/.exec(b ?? '')?.[1]) !== n) continue; if ((await sets(api, '40050004', 1, 20000)) === null) throw new Error(`The ${N} did not load the program.`); stateFor(api).slot = null; return; }
  throw new Error(`There is no program ${n} in the ${N}.`);
}
const userName = async (api, i, ms = 5000) => { const b = await sets(api, '40050007', i - 1, ms), m = /\[(\d+)\]([^]*?)['"]?\s*$/.exec(b ?? ''); if (!m || Number(m[1]) !== i) throw new Error(`The ${N} did not send a program name.`); const t = tidyName(m[2]); return t === '<empty>' ? '' : t; };
const wants = (d) => P(d).name.trim();
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', autoLoad: true, cols: 2, init: () => Uint8Array.from(START), fetch: readProgram, params, panel,
  nameField: { length: T.NAME, get: (d) => P(d).name.trimEnd(), set: (d, t) => { change(d, (p) => { p.name = String(t).replace(/[\r\n]/g, '').slice(0, T.NAME); }); return d; }, allow: (x) => x >= 32 && x < 127 && x !== 39, help: `Up to ${T.NAME} characters. The unit has the name after Send` },
  name: wants, setName: (d, t) => { program.nameField.set(d, t); return d; }, category: () => 'none', patchKinds: ['effect'],
  note: 'This is the program that the unit plays. Most changes are heard at once. Click Send after a change of the name, the categories, the hot keys or a connection. Send does not store the program. Some algorithms limit one setting by another: Get from device shows the values in use.',
  sendParam: (q, v, d, ctx) => {
    if (q.key === 'routing' && v === 4) return wholeOf(d, ctx); if (q.unitKey) return set(ctx, q.unitKey, q.scale ? Number((v * q.scale).toFixed(1)) : v);
    if (/^(alg|bypass)_/.test(q.key)) return wholeOf(d, ctx); if (!q.block) return null;
    const p = P(d), c = T.algOf(p, q.block)?.controls[q.at]; if (!c) return null; const k = c.at ? keyOf(stateIn(ctx), q.block, c) : null; return k ? set(ctx, k, T.valueOf(p, q.block, c)) : wholeOf(d, ctx);
  },
  sendAll: { memory: false, label: 'Send', title: 'Send this program to the unit, which plays it. It is not stored', build: (d, ctx) => wholeOf(d, ctx) },
  receive: (raw, d, ctx) => { const t = titleIn(raw), p = t && T.parse(d); if (p) noteTitle(stateIn(ctx), p, t); return null; },
  actions: [{ label: 'Start from...', title: 'Put a simple program into this page', run: async (api) => { const f = await api.form('Start from a simple program', [{ key: 'k', label: 'Program', type: 'select', value: 'both', options: Object.entries(STARTS).map(([value, [label]]) => ({ value, label })) }], 'Use'); if (!f) return; api.setData(STARTS[f.k][1]()); api.refresh?.(); api.toast(`Click Send to play it on the ${N}.`, 'info', 5000); } }],
  slots: {
    label: 'Programs', banks: [[0, 'User 1-99'], ...[1, 2, 3, 4, 8, 9].map((i) => [i, `Factory ${i}00-${i}99`])], count: 100, slotLabel: (bank, i) => String(numberOf(bank, i)), name: wants, writable: (bank) => bank === 0,
    scanBank: async (api, bank, onName) => { const l = await listOf(api, true); for (let i = 0; i < 100; i++) onName(i, nameAt(l, numberOf(bank, i))); },
    note: () => 'Play and Edit load the program into the unit: the sound changes.',
    recall: (bank, i, ctx) => { const at = stateIn(ctx).list?.findIndex(([n]) => n === numberOf(bank, i)) ?? -1; return at < 0 ? [] : [set(ctx, '40050006', at), set(ctx, '40050004', 1)]; },
    play: async (api, bank, i) => { await load(api, bank, i); }, fetch: async (api, bank, i) => { await load(api, bank, i); return readProgram(api); },
    storeQuestion: (bank, i, ctx) => (bank || !i ? 'Nothing will be sent. Choose a user program from 1 to 99.' : `This stores the program as number ${i} in the ${N}. ${stateIn(ctx).list && nameAt(stateIn(ctx).list, i) ? `It holds "${nameAt(stateIn(ctx).list, i)}". The` : 'If it is in use, the'} unit asks on its display: press Yes there within a minute.`),
    store: (bank, i, ctx, d) => { if (bank || !i) return []; const w = wholeOf(d, ctx); if (!w.length) return []; const l = [...w, set(ctx, '40050007', i - 1), set(ctx, '40050001', 1)]; stateIn(ctx).list = null; return l; },
    stored: async (api, bank, i, d) => (await userName(api, i, 60000)) === wants(d),
  },
  toSyx: (d, ctx) => msg(ctx, 0x36, T.textIn(d)), fromSyx: (msgs) => { for (const b of msgs) { const d = programIn(b); if (d) return d; } return null; }, toCommon, fromCommon,
};

// ------------------------------------------------------------------ setup: a value for each setting of the menus
const R = S.SETTINGS, view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength), value = (d, i) => view(d).getFloat32(4 * i, true), putValue = (d, i, v) => view(d).setFloat32(4 * i, v, true), at = new Map(R.map((x, i) => [x.key, i]));
const setupStart = () => { const d = new Uint8Array(4 * R.length); R.forEach((x, i) => putValue(d, i, x.start)); return d; };
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], CC = ['Bank select', 'Mod wheel', 'Breath', '', 'Foot', 'Portamento time', 'Data entry', 'Volume', 'Balance', '', 'Pan', 'Expression'];
/** The choices of a setting; null: the unit has none now. The channel and the number of a controller depend on its source. */
function choices(x, d) {
  if (!x.part) return x.list; const src = value(d, at.get(`${x.key.slice(0, -1)}1`)), channel = value(d, at.get('10010011'));
  if (x.part === 'channel') return src < S.CHANNEL_FROM || src > S.CHANNEL_TO ? null : channel < 2 ? ['Omni'] : Array.from({ length: 16 }, (_, i) => `Channel ${i + 1}`);
  return src === S.CONTROLLER ? Array.from({ length: 121 }, (_, i) => `CC ${i}${CC[i] ? ` ${CC[i]}` : ''}`) : src === S.DOUBLE ? Array.from({ length: 32 }, (_, i) => `CC ${i} and ${i + 32}${CC[i] ? ` ${CC[i]}` : ''}`) : src === S.NOTE ? Array.from({ length: 121 }, (_, i) => `${i} ${NOTE_NAMES[i % 12]}${Math.floor(i / 12) - 1}`) : null;
}
const setupParams = R.map((x, i) => {
  const step = x.step ?? 1, base = own({ key: `s${x.key}`, label: x.label, group: x.group, size: 4, offset: 4 * i, help: x.help, unitKey: x.key, get: (d) => Math.round(value(d, i) / step), set: (d, v) => putValue(d, i, v * step) });
  if (x.part) return { ...base, min: 0, max: 120, control: 'list', dynamic: (d) => { const l = choices(x, d); return l ? { hidden: false, options: l.map((t, n) => [n, t]) } : { hidden: true }; } };
  if (x.list) return { ...base, min: 0, max: x.list.length - 1, options: x.list.map((t, n) => [n, t]), control: x.list === undefined || (x.list.length === 2 && x.list[0] === 'Off') ? 'switch' : 'list', relayout: x.label === 'Source' || x.key === '10010011', ...(x.locked ? { readOnly: true } : {}), ...(x.key === '10010011' ? { options: x.list.slice(1).map((t, n) => [n + 1, t]), min: 1 } : {}) };
  const dec = step >= 1 ? 0 : step >= 0.1 ? 1 : 2; return { ...base, min: Math.round(x.min / step), max: Math.round(x.max / step), format: (v) => `${(v * step).toFixed(dec)}${x.unit ? ` ${x.unit}` : ''}`, parse: (t) => { const v = numberIn(t); return v === null ? null : clamp(Math.round(v / step), Math.round(x.min / step), Math.round(x.max / step)); } };
});
const settingOf = (ctx, d, i) => { const x = R[i], l = choices(x, d); if (x.locked || (x.part && !l) || (x.key === '10010011' && value(d, i) < 1)) return null; return set(ctx, x.key, Number(value(d, i).toFixed(2))); };
const settings = (d, ctx) => R.map((_, i) => settingOf(ctx, d, i)).filter(Boolean);
const setup = {
  key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', mainlib: false, cols: 2, init: setupStart, params: setupParams, name: () => '',
  sections: S.SECTIONS.map(([t]) => ({ key: t.toLowerCase(), label: t })), layout: S.SECTIONS.flatMap(([t, l]) => l.map((group) => ({ group, section: t.toLowerCase() }))),
  fetch: async (api) => { const d = setupStart(); for (const m of S.MENUS) { const b = await get(api, 0x2b, m, (r) => code(r, 0x2c) && new RegExp(`\\b${m}\\b`).test(says(r)), 20000); if (!b) throw new Error(`The ${N} did not send its setup.`); for (const [i, v] of S.valuesIn(says(b))) putValue(d, i, v); } return d; },
  note: 'Levels, tempo source, MIDI, digital inputs and controllers. The unit keeps each change.',
  sendParam: (q, v, d, ctx) => settingOf(ctx, d, at.get(q.unitKey)),
  sendAll: { memory: true, label: 'Send all', title: 'Write all settings of this page into the unit, except its system exclusive number', build: settings },
  toSyx: (d, ctx) => Uint8Array.from(settings(d, ctx).flatMap((b) => [...b])),
  fromSyx: (msgs) => { const d = setupStart(); let n = 0; for (const b of msgs) { for (const [i, v] of menuIn(b) ?? []) { putValue(d, i, v); n++; } const m = code(b, 0x2d) && /^(\w{8}) (-?[\d.]+)$/.exec(says(b)), i = m ? at.get(m[1]) : undefined; if (i !== undefined) { putValue(d, i, Number(m[2])); n++; } } return n ? d : null; },
};
for (const q of setupParams) q.section = setup.layout.find((l) => l.group === q.group)?.section;

// ------------------------------------------------------------------ the three MIDI maps: which program a program change loads
const MAP_SIZE = 1 + 2 * S.MAPS * S.PLACES, placeAt = (d, i) => d[1 + 2 * i] | d[2 + 2 * i] << 8, putPlace = (d, i, v) => { d[1 + 2 * i] = v & 255; d[2 + 2 * i] = v >> 8; };
const mapData = (m) => { const d = new Uint8Array(MAP_SIZE); d[0] = m.used; m.places.forEach((v, i) => putPlace(d, i, v)); return d; };
const mapStart = () => mapData({ used: 0, places: Array.from({ length: S.MAPS * S.PLACES }, (_, i) => (i < 128 ? 100 + i : i < 256 ? i - 128 : 500 + i - 256)) }); // the maps of a unit whose memory was cleared
const NUMBERS = Array.from({ length: 1000 }, (_, i) => i), place = { object: 'program', values: NUMBERS, label: (v) => (v ? String(v) : 'None'), slot: (v) => (v ? [Math.floor(v / 100), v % 100] : null) };
// one place: the map, the program change, the program; then the map in use again, because choosing a map uses it
const placeSet = (ctx, d, i) => [set(ctx, '4001002e', i % 128), set(ctx, '4001002f', placeAt(d, i))], useMap = (ctx, m) => set(ctx, '40010030', m + 1);
const mapParams = [
  own({ key: 'used', label: 'Map in use', group: 'MIDI map', min: 0, max: 2, options: [0, 1, 2].map((i) => [i, `Map ${i + 1}`]), control: 'list', get: (d) => d[0], set: (d, v) => { d[0] = v; }, help: 'The map that MIDI program changes use' }),
  ...Array.from({ length: S.MAPS * S.PLACES }, (_, i) => own({ key: `m${i}`, label: `Program change ${i % 128}`, group: `${16 * Math.floor((i % 128) / 16)}-${16 * Math.floor((i % 128) / 16) + 15}`, section: `map${Math.floor(i / 128) + 1}`, offset: 1 + 2 * i, size: 2, min: 0, max: 999, control: 'list', get: (d) => placeAt(d, i), set: (d, v) => putPlace(d, i, v), options: programChoices(null, place), dynamic: (d, ctx) => ({ options: programChoices(ctx, place) }) })),
];
const wholeMap = (d, ctx) => [0, 1, 2].flatMap((m) => [useMap(ctx, m), ...Array.from({ length: 128 }, (_, i) => placeSet(ctx, d, 128 * m + i)).flat()]).concat(useMap(ctx, d[0]));
const map = {
  key: 'map', page: 'MIDI maps', icon: '⇄', label: 'MIDI maps', mainlib: false, cols: 2, init: mapStart, params: mapParams, name: () => '', namesFrom: ['program'],
  sections: [1, 2, 3].map((i) => ({ key: `map${i}`, label: `Map ${i}` })),
  fetch: async (api) => { const b = await get(api, 0x07, '', (r) => code(r, 0x16), 15000), m = b && mapsIn(b); if (!m) throw new Error(`The ${N} did not send its MIDI maps.`); return mapData(m); },
  note: 'The program that each MIDI program change loads, counted from 0. The unit keeps each change. Read the names on the Program page to see them here.',
  sendParam: (q, v, d, ctx) => { if (q.key === 'used') return useMap(ctx, v); const i = Number(q.key.slice(1)), m = Math.floor(i / 128); return [useMap(ctx, m), ...placeSet(ctx, d, i), ...(m === d[0] ? [] : [useMap(ctx, d[0])])]; },
  sendAll: { memory: true, label: 'Send all', title: 'Write the three maps into the unit', build: wholeMap },
  toSyx: (d, ctx) => Uint8Array.from(wholeMap(d, ctx).flatMap((b) => [...b])),
  fromSyx: (msgs) => { for (const b of msgs) { const m = code(b, 0x16) && mapsIn(b); if (m) return mapData(m); } const d = mapStart(); let m = 0, i = null, n = 0; for (const b of msgs) { const x = code(b, 0x2d) && /^(4001002e|4001002f|40010030) (\d+)$/.exec(says(b)); if (!x) continue; const v = Number(x[2]); if (x[1] === '40010030') { m = clamp(v - 1, 0, 2); d[0] = m; } else if (x[1] === '4001002e') i = clamp(v, 0, 127); else if (i !== null) { putPlace(d, 128 * m + i, clamp(v, 0, 999)); n++; } } return n ? d : null; },
};

// ------------------------------------------------------------------ all user programs
const isUserFile = (b) => code(b, 0x37), readUserFile = (api) => ask(api, msg(api.ctx, 0x10), isUserFile, 90000);
/** A file of all user programs replaces those of the unit: they are kept in the Branch Library first. */
async function beforeWrite(api, msgs) {
  if (!msgs.some(isUserFile)) return true;
  api.toast?.(`Reading the user programs of the ${N} first. This takes about 40 seconds.`, 'info', 8000);
  const b = await readUserFile(api); if (!b || !programsIn(b)) throw new Error(`The ${N} did not send its user programs, so nothing was sent.`);
  await api.g.host?.library?.put({ device: FAMILY, name: 'User programs before a send', bytes: Uint8Array.from(b), kind: 'sysex', notes: `${programsIn(b).length} user programs as they were. Send this entry to put them back.` });
  api.toast?.(`The user programs are in the Branch Library as a backup. After the send, press a key on the ${N}.`, 'info', 15000); return true;
}

// ------------------------------------------------------------------ demo mode: a unit with a few programs of our own
export function simulate(id = 1) {
  const st = { id, now: START, memory: new Map(Object.values(STARTS).map(([, f], i) => [i < 4 ? i + 1 : 96 + i, f()])), setup: setupStart(), map: mapStart(), pick: 0, to: 0, pc: 0, swap: false, asks: false };
  const say = (c, t) => [Uint8Array.from([0xf0, 0x1c, 0x70, st.id, c, ...Array.from(t, (x) => x.charCodeAt(0) & 127), 0, 0xf7])], numbers = () => [...st.memory.keys()].sort((a, b) => a - b), label = (n) => `[${String(n).padStart(3, '0')}] ${st.memory.has(n) ? wants(st.memory.get(n)) : '<empty>'}`;
  const run = (d) => { st.now = d; st.swap = !st.swap; }, blockAt = (k) => ((k === '2') !== st.swap ? 'a' : 'b');
  function setting(t) {
    const [key, v] = t.trim().toLowerCase().split(/\s+/), n = v === undefined ? undefined : Number(v);
    if (key === '40050006') { if (n !== undefined) st.pick = clamp(n, 0, numbers().length - 1); return say(0x2e, `${key} ${st.pick.toString(16)} '${label(numbers()[st.pick])}'`); }
    if (key === '40050004') { run(st.memory.get(numbers()[st.pick])); return say(0x2e, key); } if (key === '40050007') { if (n !== undefined) st.to = clamp(n, 0, 98); return say(0x2e, `${key} ${st.to.toString(16)} '${label(st.to + 1)}'`); }
    if (key === '40050001') { st.memory.set(st.to + 1, Uint8Array.from(st.now)); return say(0x2e, key); }
    if (key === '40010030') { if (n) st.map[0] = clamp(n, 1, 3) - 1; return say(0x2e, `${key} ${st.map[0] + 1}`); } if (key === '4001002e') { if (n !== undefined) st.pc = clamp(n, 0, 127); return say(0x2e, `${key} ${st.pc}`); } if (key === '4001002f') { const i = 128 * st.map[0] + st.pc; if (n !== undefined) putPlace(st.map, i, clamp(n, 0, 999)); return say(0x2e, `${key} ${placeAt(st.map, i)}`); }
    const q = params.find((x) => x.unitKey === key); if (q) { const d = Uint8Array.from(st.now); if (n !== undefined) { q.set(d, clamp(Math.round(n / (q.scale ?? 1)), q.min, q.max)); st.now = d; } return say(0x2e, `${key} ${Number((q.get(d) * (q.scale ?? 1)).toFixed(1))}`); }
    if (at.has(key)) { const i = at.get(key), x = R[i], l = choices(x, st.setup); if (n !== undefined) putValue(st.setup, i, x.part || x.list ? clamp(Math.round(n), 0, (l?.length ?? 1) - 1) : clamp(n, x.min, x.max)); const now = value(st.setup, i); return say(0x2e, x.part || x.list ? `${key} ${now.toString(16)} '${l?.[now] ?? ''}'` : `${key} ${Number(now.toFixed(2))}`); }
    const b = key[0] === '6' ? 'c' : '24'.includes(key[0]) ? blockAt(key[0]) : null, p = structuredClone(P(st.now)), c = b && T.algOf(p, b).controls.find((x) => x.at === key.slice(1)); if (!c) return say(0x2e, key);
    if (n !== undefined) { T.setValue(p, b, c, n); st.now = T.write(new Uint8Array(T.SIZE), p); } const now = T.valueOf(p, b, c); return say(0x2e, c.list ? `${key} ${now.toString(16)} '${c.list[now]}'` : `${key} ${now}`);
  }
  const menu = (m) => R.map((x, i) => [x, i]).filter(([x]) => S.MENUS.find((k) => MENU_OF(x.key) === k) === m).map(([x, i]) => { const v = value(st.setup, i), l = choices(x, st.setup); return x.part || x.list ? `  SET 2 ${x.key} ${m} '%s' set ${v.toString(16)} '${l?.[v] ?? ''}' ${(l?.length ?? 0).toString(16)}` : `  NUM 0 ${x.key} ${m} '%1f' num ${Number(v.toFixed(2))} ${x.min} ${x.max} ${x.step}`; }).join('\r\n');
  const halves = (c, body) => { const n = body.length, u = [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255, ...body]; u.push(-u.reduce((a, x) => a + x, 0) & 255); return [Uint8Array.from([0xf0, 0x1c, 0x70, st.id, c, ...u.flatMap((x) => [x >> 4, x & 15]), 0xf7])]; };
  return {
    state: st,
    handle(b) {
      if (!isUnit(b) || b[3] !== st.id) return []; const t = says(b).trim();
      switch (b[4]) {
        case 0x35: return say(0x36, T.textIn(st.now)); case 0x36: { const d = programIn(b); if (d) run(d); return []; } case 0x2d: return setting(t); case 0x2b: return say(0x2c, `COL 0 ${t} ${t} '' '' 0\r\n${menu(t)}\r\n`);
        case 0x31: { if (/^[24]01000b$/.test(t)) return say(0x32, `COL 0 ${t} ${t} '${T.algOf(P(st.now), blockAt(t[0])).raw}' '' 0\r\n`); if (t === '40050006') { const l = numbers(); return say(0x32, ` SET 1 ${t} ${t} %s pgms ${st.pick.toString(16)} '${label(l[st.pick])}' ${l.length.toString(16)} ${l.map((n) => `'${label(n)}'`).join(' ')} \r\n`); } return say(0x32, ''); }
        case 0x07: { const d = new Uint8Array(2048); d.set(st.map.subarray(1), S.MAP_AT - 4); d[S.MAP_USED - 4] = st.map[0]; return halves(0x16, d); }
        case 0x10: return halves(0x37, imageOf(numbers().filter((n) => n < 100).map((n) => [n, T.textIn(st.memory.get(n))])));
        case 0x37: { const l = programsIn(b); if (!l) return []; for (const n of numbers()) if (n < 100) st.memory.delete(n); for (const [n, x] of l) st.memory.set(n, T.dataOf(x)); return []; }
        default: return [];
      }
    },
  };
}
const MENU_OF = (key) => { const n = parseInt(key, 16); return /^4009/.test(key) ? '40090000' : /^(4002|1003005|1003004)/.test(key) ? '40020000' : /^1003030/.test(key) ? '10030300' : /^100101[1-9a-d]|^100103|^400100[56]\d/.test(key) ? '10010100' : ['40010005', '40010046', '40010018', '10030505', '4001001a', '40010048', '100100f3'].includes(key) ? '40010016' : ['1001005d', '10010051', '10010066', '40010022', '40010023'].includes(key) ? '4001001f' : ['100100b7', '1001004a', '100100fb', '1001004e', '4001001e', '40010024', '10010068'].includes(key) ? '40010020' : ['10010042', '40010015', '40010011', '40010012', '40010013'].includes(key) ? '10010040' : n ? '10010010' : null; };
/** A file as the unit makes it, with the texts not packed (a stream of stored parts). */
export function imageOf(list) {
  const d = new Uint8Array(0xd000), put = (i, v) => { d[i] = v >>> 24; d[i + 1] = (v >> 16) & 255; d[i + 2] = (v >> 8) & 255; d[i + 3] = v & 255; }, ascii = (s) => Array.from(s, (c) => c.charCodeAt(0)); put(0, 0x5555aaaa); put(4, 40); let at = 40;
  list.forEach(([n, text], k) => { const L = text.split('\r\n'), head = ascii(`${n} 4.01 C\r\n${L.slice(1, 5).join('\r\n')}\r\n`), body = ascii(L.slice(5).join('\r\n')), z = [0x78, 1, 1, body.length & 255, body.length >> 8, ~body.length & 255, (~body.length >> 8) & 255, ...body, 0, 0, 0, 0], size = 16 + head.length + z.length; put(at, 0x10000000); put(at + 4, k === list.length - 1 ? (40 - at) & 0xffffff : size); put(at + 12, size); d.set([...head, ...z], at + 16); at += size; }); put(8, at); return d;
}

// ------------------------------------------------------------------ the definition
const TAKEN = new Set([0x07, 0x10, 0x2b, 0x2d, 0x31, 0x35, 0x36, 0x37]);
/** Objects that erase, copy over, repair or fill the memory, and the one that ends the connection. */
const NEVER = /^\s*(100100(?:17|2[2-5])|4001(?:0025|0026|0027|0029|002a|0031|0041|0042|0043|0044|0049)|400501(?:2\d)|40050121|10010011 0*$)/;
const complain = (b) => says(b).trim().replace(/\s+/g, ' ');
function describe(b) {
  if (!isUnit(b)) return null; const d = programIn(b); if (d) return `${N} program "${wants(d)}"`; if (code(b, 0x37)) return `${N}: all user programs (${programsIn(b)?.length ?? 'damaged'})`;
  const w = { 0x35: 'ask for the program', 0x36: 'program', 0x10: 'ask for all user programs', 0x07: 'ask for the MIDI maps', 0x16: 'setup with the MIDI maps', 0x2b: 'ask for a menu', 0x2c: 'menu', 0x31: 'ask for a menu page', 0x32: 'menu page', 0x2d: `set ${complain(b).slice(0, 60)}`, 0x2e: `value ${complain(b).slice(0, 60)}`, 0x01: 'key press' };
  return `${N}: ${w[b[4]] ?? `message ${b[4].toString(16).padStart(2, '0')}`}`;
}
function libraryItems(msgs) {
  const out = [], rest = { setup: [], map: [] };
  msgs.forEach((b, i) => {
    const d = programIn(b); if (d) { out.push({ key: `p${i}`, label: 'Program', name: wants(d), object: 'program', data: d, msgs: [b] }); return; }
    if (isUserFile(b)) { for (const [n, t] of programsIn(b) ?? []) { const x = T.dataOf(t); if (x) out.push({ key: `u${i}-${n}`, label: `Program ${n}`, name: wants(x), object: 'program', data: x, msgs: [msg({ deviceId: b[3] }, 0x36, T.textIn(x))], bank: 0, slot: n }); } return; }
    if (code(b, 0x16) || (code(b, 0x2d) && /^40010(02[ef]|030)/.test(says(b)))) rest.map.push(b); else if (menuIn(b) || (code(b, 0x2d) && at.has(says(b).slice(0, 8)))) rest.setup.push(b);
  });
  for (const [k, o] of [['setup', setup], ['map', map]]) if (rest[k].length) { const d = o.fromSyx(rest[k]); if (d) out.push({ key: k, label: o.label, name: '', object: k, data: d, msgs: rest[k] }); }
  return out;
}
const isMenu = (m) => (b) => code(b, 0x2c) && new RegExp(`\\b${m}\\b`).test(says(b));
const def = {
  coverage: `Edits the programs of the Eventide ${N}: all 111 algorithms of its two blocks with their ranges and lists, routing, modulators, hot keys and connections. Also user and factory programs by name, load and store, the three MIDI maps, setup and levels. Checked with its own software 4.01 in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x1c], model: 0x70, deviceIdDefault: 1 }, identity: false, minGap: 5, keyboard: false,
  unitSetup: [
    { name: 'system exclusive', value: '1', where: 'SETUP, then midi, then sysex', need: 'reading, editing and storing from here.', required: true, more: 'With another number, set the same device ID on the Connect page.' },
    { name: 'Protect', value: 'Off', where: 'SETUP, then modes', need: 'storing programs.', more: 'With Protect on, the unit shows a message and waits for a key.' },
  ],
  gapAfter: (b) => { if (code(b, 0x36)) return 400; if (code(b, 0x37)) return 5000; const t = code(b, 0x2d) ? says(b) : ''; return /^40050001/.test(t) ? 1500 : /^40050004 /.test(t) ? 800 : /^40010030/.test(t) ? 60 : 0; },
  recognise: (b) => !!programIn(b) || (isUserFile(b) && !!programsIn(b)) || (code(b, 0x16) && !!mapsIn(b)), isOwn: isUnit, isRequest: (b) => isUnit(b) && [0x07, 0x10, 0x2b, 0x31, 0x35].includes(b[4]),
  skipOnSend: (b) => { if (!isUnit(b)) return null; if (code(b, 0x36)) { const p = T.partsOf(says(b)); if (!p) return 'a damaged program'; if (tooLong(p)) return 'a program with too many changed settings: it would stop the unit'; } if (code(b, 0x16)) return 'the setup of the unit in one piece: the unit stops after it until it is switched off and on (send the Setup and MIDI maps pages instead)'; if (isUserFile(b) && !programsIn(b)) return 'a damaged file of user programs'; return !TAKEN.has(b[4]) || (code(b, 0x2d) && NEVER.test(says(b))) ? 'messages that could write into or clear the memory of the unit' : null; },
  beforeWrite, describe, libraryItems, simulate: () => simulate(),
  fullDump: [
    { label: 'User programs', bytes: (ctx) => msg(ctx, 0x10), accept: isUserFile, expect: 1, timeout: 90000, seconds: 38 },
    { label: 'Program in use', bytes: (ctx) => msg(ctx, 0x35), accept: (b) => code(b, 0x36), expect: 1, timeout: 8000, seconds: 1 },
    ...S.MENUS.map((m) => ({ label: `Setup ${m}`, bytes: (ctx) => msg(ctx, 0x2b, m), accept: isMenu(m), expect: 1, timeout: 20000, seconds: 1 })),
    { label: 'MIDI maps', bytes: (ctx) => msg(ctx, 0x07), accept: (b) => code(b, 0x16), expect: 1, timeout: 15000, seconds: 2 },
  ],
  objects: [program, setup, map],
  midiNotes: ['A program change loads a program by the map in use. Bank select (CC 0) before it chooses the hundreds.', 'Controllers, notes, pressure and pitch bend move what the external controllers (Setup, Controllers) are assigned to.', 'A question on the display of the unit stops its MIDI input until you answer it there.'],
};
Object.defineProperty(def, '_test', { value: { program, setup, map, params, STARTS, START, stateOf, stateIn, listOf, load, readProgram, wholeOf, keyOf, NEVER } });
export default def;
