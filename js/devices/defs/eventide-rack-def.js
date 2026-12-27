// Eventide H7600, H8000 and Orville: two processors, each with a program made of modules. Messages: F0 1C 70 <id> <code> <text, closed by
// a 00> F7. Read from the units' own code (H7600 5.22 and 5.611, H8000 5.61, Orville 3.002) and checked by running it with a stand-in for the
// two sound processors (tools/eventide/h7600, docs/devices/eventide-h7600.md).
//
//   0B -> 0A <program text>         the program of the processor chosen on the unit; 0A sent: compiled and started there
//   2D "<key> <value>" -> 2E        sets one object (a control of a program, a setting) and answers with its value
//   2B "<key>" -> 2C                an object with all below it;  31 -> 32: with those just below it;  27 -> 28: the banks
//   5A -> 5B "A 211"                (H7600, H8000) processor and program;  5D "A 211" -> 5B when it is loaded
//   29 <bank> -> 2A                 (Orville) the programs of a bank;  0D <text>: what the unit has to say
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { h, clear, toast } from '../../core/ui/dom.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import { ask } from './akai-sampler-common.js';
import * as T from './eventide-rack-text.js';
import * as M from './eventide-rack-menu.js';
import { mapObject, GROUPS } from './eventide-rack-map.js';
import { STARTS } from './eventide-rack-start.js';
import { SETUP_H, SETUP_ORVILLE, BANKS } from './eventide-rack-setup.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const FAMILY = 'eventide-rack', HEAD = 36, TITLE = 19, CONTROLS = 700, SETTINGS = 260, FAR = 1e9;
export const MODELS = {
  h7600: { model: 'H7600', name: 'Eventide H7600', banks: BANKS.h7600, setup: SETUP_H, orville: false, version: '5.611' },
  h8000: { model: 'H8000', name: 'Eventide H8000', banks: BANKS.h8000, setup: SETUP_H, orville: false, version: '5.61' },
  orville: { model: 'Orville', name: 'Eventide Orville', banks: BANKS.orville, setup: SETUP_ORVILLE, orville: true, version: '3.002' },
};

// ------------------------------------------------------------------ messages
const bytesOf = (t) => Array.from(t, (c) => (c >= ' ' && c <= '~') || c === '\r' || c === '\n' ? c.charCodeAt(0) : 63);
const idOf = (ctx) => clamp(Number(ctx?.deviceId ?? 1) || 0, 0, 127);
export const msg = (id, code, text = '', close = true) => Uint8Array.from([0xf0, 0x1c, 0x70, id, code, ...bytesOf(text), ...(close && text ? [0] : []), 0xf7]);
export const isUnit = (b) => b?.length > 5 && b[0] === 0xf0 && b[1] === 0x1c && b[2] === 0x70 && b[b.length - 1] === 0xf7;
const code = (b, c) => isUnit(b) && b[4] === c;
/** The text of a message; null for one that holds other bytes than text. */
export function textOf(b) { let end = b.length - 1; while (end > 5 && b[end - 1] === 0) end--; let s = ''; for (let i = 5; i < end; i++) { const c = b[i]; if ((c < 32 || c > 126) && c !== 13 && c !== 10 && c !== 9) return null; s += String.fromCharCode(c); } return s; }
/** The same for the lists of all programs, whose names can end with signs of the unit's own (bytes below 32, 127). */
const looseText = (b) => { let s = ''; for (let i = 5; i < b.length - 1; i++) if (b[i]) s += String.fromCharCode(b[i]); return s; };
const pairs = (b) => { const out = []; for (let i = 5; i + 1 < b.length - 1; i += 2) out.push(((b[i] & 15) << 4) | (b[i + 1] & 15)); return out; };
const nibbles = (...v) => v.flatMap((x) => [x >> 4, x & 15]);
/** The banks or the programs of a bank in a list: Map(number -> name). after: bytes behind a name. */
export function listOf(b, after) { const v = pairs(b), out = new Map(); let i = 1; for (let n = 0; n < (v[0] ?? 0) && i + 1 < v.length; n++) { const len = v[i + 1]; if (i + 2 + len > v.length) break; out.set(v[i], String.fromCharCode(...v.slice(i + 2, i + 2 + len)).trim()); i += 2 + len + after; } return out; }
/** A program text as a message brings it, or null when it is none. */
export function programIn(b) { if (!code(b, 0x0a)) return null; const t = textOf(b)?.replace(/^\s+/, ''); return t?.startsWith('HEADM ') && T.programOf(t)?.titleAt ? t : null; }
const menuIn = (b) => { if (!code(b, 0x2c)) return null; const t = textOf(b); return t && /^\s*COL \w+ 100[13]0000 /i.test(t) ? t.trim() : null; };

// ------------------------------------------------------------------ data: number of values, the processor, the title, the values, the text
const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
const countOf = (d) => d[0] | (d[1] << 8), valueAt = (d, i) => view(d).getFloat64(HEAD + 8 * i, true), putValue = (d, i, v) => view(d).setFloat64(HEAD + 8 * i, v, true);
const read = (d, a, b) => { let s = ''; for (let i = a; i < b; i += 4096) s += String.fromCharCode(...d.subarray(i, Math.min(b, i + 4096))); return s; };
const rawText = (d) => read(d, HEAD + 8 * countOf(d), d.length);
export const titleOf = (d) => read(d, 4, HEAD).replace(/\0.*$/s, '');
function putTitle(d, t, most = TITLE) { const x = bytesOf(String(t).replace(/["\r\n]/g, '')).slice(0, most); d.fill(0, 4, HEAD); d.set(x, 4); return d; }
/** The processor the program runs in: 0 A, 1 B. */
export const processorOf = (d) => d[2] & 1;
function pack(text, controls, title = '', processor = 0) {
  const n = controls.length, b = bytesOf(text), d = new Uint8Array(HEAD + 8 * n + b.length); d[0] = n & 255; d[1] = n >> 8; d[2] = processor; putTitle(d, title, HEAD - 5); /* some factory programs have a longer one */ controls.forEach((c, i) => putValue(d, i, c.value ?? 0)); d.set(b, HEAD + 8 * n); return d;
}
export const programData = (text, processor = 0) => { const p = T.programOf(text), x = T.programText(text, [], ''); return pack(x, p.controls, p.title, processor); }; // the title stands only in front, so a name changed here and one read again give the same bytes
export const setupData = (text) => pack(text, M.menuOf(text).controls);
const seen = new WeakMap();
const parsedBy = (f) => (d) => { let x = seen.get(d); if (!x || x.n !== d.length || x.f !== f) { x = { n: d.length, f, p: f(rawText(d)) }; seen.set(d, x); } return x.p; };
export const parsedProgram = parsedBy(T.programOf), parsedSetup = parsedBy(M.menuOf);
const valuesOf = (d) => Array.from({ length: countOf(d) }, (_, i) => valueAt(d, i));
/** The program as the unit takes it: its text with the values and the title of the page. */
export const programTextOf = (d) => T.programText(rawText(d), valuesOf(d), titleOf(d));
const setupTextOf = (d) => M.menuText(rawText(d), valuesOf(d));

// ------------------------------------------------------------------ controls as parameters: the text decides what each of them is
const of = (d) => (c) => (c ? valueAt(d, c.n) : 0);
const shownNow = (p, c, d) => !!c && c.kind !== 'trg' && M.extShown(p, c, of(d)) && (!c.turn || T.turnsNow(p, c, of(d)) !== false);
const optionsOf = (p, c, d) => { const l = c.part === 'channel' ? T.EXT_CHANNELS : c.part === 'data' ? T.extValues(M.extMode(p, c, of(d))) ?? [''] : c.options, n = Math.round(valueAt(d, c.n)); const out = l.map((t, i) => [i, String(t).trim() || `(${i + 1})`]); if (n >= l.length || n < 0) out.push([n, String(n)]); return out; };
const numberIn = (t) => { const m = /-?\d+(\.\d+)?|-?\.\d+/.exec(String(t).replace(',', '.')); return m ? Number(m[0]) : null; };
function parameters(count, parsed, group, helpOf) {
  return Array.from({ length: count }, (_, i) => ({
    key: `c${i}`, label: `${group} ${i + 1}`, group, offset: 0, size: 8, min: -FAR, max: FAR, generator: false,
    get: (d) => { const c = parsed(d)?.controls[i]; return c && i < countOf(d) ? T.toStep(c, valueAt(d, i)) : 0; },
    set: (d, v) => { const c = parsed(d)?.controls[i]; if (!c || i >= countOf(d) || c.kind === 'trg') return; const { min, max } = c.kind === 'num' ? T.stepsOf(c) : { min: 0, max: optionsOf(parsed(d), c, d).length - 1 }; const n = clamp(Math.round(v), min, max); if (n !== T.toStep(c, valueAt(d, i))) putValue(d, i, T.fromStep(c, n)); },
    dynamic: (d) => {
      const p = parsed(d), c = p?.controls[i]; if (!c || i >= countOf(d) || !shownNow(p, c, d)) return { hidden: true, label: `${group} ${i + 1}`, min: 0, max: 0 };
      const more = { label: c.label || 'Value', hidden: false, readOnly: !!c.locked, help: helpOf(c) };
      if (c.kind === 'set') return { ...more, options: optionsOf(p, c, d), control: 'list' };
      const s = T.stepsOf(c), now = valueAt(d, i), at = T.toStep(c, now), show = (n) => c.show(n === at ? now : T.fromStep(c, n));
      return { ...more, ...s, options: undefined, format: show, parse: (t) => { const v = numberIn(t); return v === null ? null : clamp(T.toStep(c, v), s.min, s.max); }, control: s.max - s.min > 65000 ? 'text' : 'knob' };
    },
  }));
}

/** The page of such an object: a tab for each menu, a card for each menu in it, buttons, and the text pages of a program. */
function page(parsed, { note }) {
  return (e) => {
    const s = (e.st.menus ??= { tab: null });
    const tabsOf = (p) => { const m = new Map(); for (const x of p.pages) { const k = x.path[0] ?? 'main'; m.set(k, [...(m.get(k) ?? []), x]); } return m; };
    const paramOf = (c) => e.obj.params[c.n];
    const items = () => { const p = parsed(e.data()), tabs = tabsOf(p); if (!tabs.has(s.tab)) s.tab = tabs.keys().next().value; return { p, tabs, now: tabs.get(s.tab) ?? [] }; };
    const card = (p, x) => {
      const ps = x.items.filter((c) => c.id && c.kind !== 'trg' && shownNow(p, c, e.data())).map(paramOf).filter(Boolean), keys = x.items.filter((c) => c.kind === 'trg'), texts = x.items.filter((c) => c.text), read = x.items.filter((c) => c.monitor).map((c) => c.monitor);
      if (!ps.length && !keys.length && !texts.length && !read.length) return null;
      return h('div.card', h('div.card-head.row', h('h2.grow', x.path.length > 1 ? x.path.slice(1).join(' > ') : x.label)),
        texts.map((t) => h('pre.small', t.text.join('\n').trimEnd())),
        ps.length ? h('div.params', ps.map((q) => e.control(q, x.label))) : null,
        keys.length ? h('div.row', keys.map((c) => h('button.btn.small', { title: `The same as "${c.label}" on the unit`, disabled: !e.g.connected && !e.g.demo, onclick: () => e.send([setMsg(e.g.ctx, e.data(), c, 1)]) }, c.label))) : null,
        read.length ? h('p.muted.small', `The unit also shows: ${[...new Set(read)].join(', ')}.`) : null);
    };
    function render(body, bar) {
      const { p, tabs, now } = items(), names = [...tabs.keys()], pick = (k) => { s.tab = k; e.render(); };
      const name = (k) => (k === 'main' ? 'Main' : k);
      let el;
      if (names.length > 8) el = h('div.row', h('label.row.small', 'Menu', h('select', { 'aria-label': 'Menu', onchange: (ev) => pick(ev.target.value) }, names.map((k) => h('option', { value: k, selected: k === s.tab }, name(k))))));
      else { el = h('wa-tab-group.section-tabs', { active: s.tab, 'aria-label': 'Menus' }, names.map((k) => h('wa-tab', { panel: k }, name(k)))); el.addEventListener?.('wa-tab-show', (ev) => { if (ev.target === el && ev.detail?.name && ev.detail.name !== s.tab) pick(ev.detail.name); }); }
      clear(bar).append(...(names.length > 1 ? [el] : []));
      const cards = now.map((x) => card(p, x)).filter(Boolean), extra = note?.(p);
      const main = h('div.col.grow', extra ? h('p.muted.small', extra) : null, cards.length ? h('div.grid.cols-2', cards) : h('p.muted', 'This menu has no settings.'));
      body.append(e.obj.slots ? h('div.row.editor-split', main, e.slots()) : main);
    }
    return { render, shows: (q) => { const { p, now } = items(), c = p.controls[Number(q.key.slice(1))]; return !!c && now.some((x) => x.items.includes(c)); } };
  };
}
const setMsg = (ctx, d, c, v) => msg(idOf(ctx), 0x2d, `${c.setup ? c.id : T.keyText(c.key, processorOf(d))} ${T.messageValue(c, v)}`);

// ------------------------------------------------------------------ Head Library
const KIND = [['reverb', /^(REVERB_|REVDLY)/], ['delay', /^(LONGDELAY|DELAY|MULTITAP|EASYTAPS|STEREOTAPS)/], ['pitch', /SHIFT|PITCHTIME|DETUN|HARMONIX/], ['chorus', /^(MODDELAY|DIFFCHORUS|PHASESHIFT)/]];
const HINT = { mix: /\bmix\b|wet/i, decay: /decay|rt60|\btime\b.*sec/i, pre: /pre.?d(e?la?y|ly)/i, time: /delay|time|dly/i, fb: /f(eed)?.?b(ack|k)?\b/i };
const isNum = Number.isFinite;
function controlLike(p, re, not) { return p.controls.find((c) => c.kind === 'num' && c.at && re.test(c.label) && !(not && not.test(c.label))); }
function toCommon(X, d) {
  const p = parsedProgram(d), text = programTextOf(d), kinds = KIND.filter(([, re]) => p.modules.some((m) => re.test(m.type))).map(([k]) => k), get = (re, not) => { const c = controlLike(p, re, not); return c ? { v: valueAt(d, c.n), unit: c.show(0), c } : null; };
  const mix = get(HINT.mix), level = mix && mix.c.max > mix.c.min ? clamp((mix.v - mix.c.min) / (mix.c.max - mix.c.min), 0, 1) : 1, effects = {}, ms = (x) => (x ? x.v * (/ms/.test(x.unit) ? 1 : /s/.test(x.unit) ? 1000 : NaN) : NaN);
  if (kinds.includes('reverb')) { const t = ms(get(HINT.decay)) / 1000, pre = ms(get(HINT.pre)); effects.reverb = { type: 'REVERB', level, ...(isNum(t) ? { seconds: t, time: clamp(t / 20, 0, 1) } : {}), ...(isNum(pre) ? { preDelayMs: pre, preDelay: clamp(pre / 500, 0, 1) } : {}) }; }
  else if (kinds.includes('delay')) { const t = ms(get(HINT.time, HINT.pre)), fb = get(HINT.fb); effects.delay = { type: 'DELAY', level, ...(isNum(t) ? { ms: t, time: clamp(t / 2000, 0, 1) } : {}), ...(fb ? { feedback: clamp(Math.abs(fb.v) / 100, 0, 1) } : {}) }; }
  if (kinds.includes('pitch')) effects.modulation = { type: 'PITCH SHIFT', level }; else if (kinds.includes('chorus') && !effects.delay) effects.modulation = { type: 'CHORUS', level };
  if (!Object.keys(effects).length) effects.modulation = { type: 'EFFECT', level };
  return { model: COMMON_MODEL, kind: 'effect', name: titleOf(d).trim(), effects, extra: { family: FAMILY, model: X.model, text, match: hashBytes(Uint8Array.from(bytesOf(T.programText(text, [], '')))) } };
}
function fromCommon(X, c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && typeof x.text === 'string' && T.programOf(x.text)) {
    r.mapped.push(x.model === X.model ? 'Program (exact)' : 'Program text');
    if (x.model !== X.model) r.approximated.push(`Modules (the ${X.model} compiles the text of an ${x.model}: a module it does not have stops it)`);
    return { data: programData(x.text), report: tidyReport(r) };
  }
  const fx = c?.effects ?? {}, on = (k) => fx[k] && (fx[k].level ?? 1) > 0, mod = on('modulation') ? 'modulation' : on('chorus') ? 'chorus' : null, kind = on('reverb') ? 'reverb' : on('delay') ? 'delay' : mod;
  if (!kind) { r.dropped.push('No reverb, delay or modulation in the source: the program stays as it is'); return { data: base ? Uint8Array.from(base) : programData(STARTS.through.text), report: tidyReport(r) }; }
  const start = kind === 'reverb' ? 'reverb' : kind === 'delay' ? 'delay' : /pitch|shift|octav|harmon|detune/i.test(String(fx[kind].type ?? '')) ? 'pitch' : 'chorus', d = programData(STARTS[start].text), p = parsedProgram(d);
  const put = (id, v, what) => { const q = p.controls.find((y) => y.id === `${id}:1`); if (q && isNum(v)) { putValue(d, q.n, clamp(T.fromStep(q, T.toStep(q, v)), q.min, q.max)); r.approximated.push(what); } };
  r.mapped.push(`${kind[0].toUpperCase()}${kind.slice(1)} as ${STARTS[start].label}`); put('mix', (fx[kind].level ?? NaN) * 100, 'Mix');
  if (kind === 'reverb') { put('decay', fx.reverb.seconds ?? (isNum(fx.reverb.time) ? fx.reverb.time * 20 : NaN), 'Decay'); put('pre', fx.reverb.preDelayMs ?? (isNum(fx.reverb.preDelay) ? fx.reverb.preDelay * 500 : NaN), 'Predelay'); }
  if (kind === 'delay') { const t = fx.delay.ms ?? (isNum(fx.delay.time) ? fx.delay.time * 2000 : NaN); put('timeL', t, 'Delay time'); put('timeR', t, 'Delay time'); put('fb', (fx.delay.feedback ?? NaN) * 100, 'Feedback'); }
  for (const k of Object.keys(fx)) if (k !== kind && !(k === 'chorus' && kind === 'modulation')) r.dropped.push(`Effect ${k} (the start program has one effect)`);
  putTitle(d, String(c?.name ?? '').trim() || STARTS[start].label);
  return { data: d, report: tidyReport(r) };
}

// ------------------------------------------------------------------ demo mode: a unit with a few programs of our own
export function simulate(X, id = 1) {
  const st = { id, proc: [null, null], now: 0, setup: setupData(X.setup), memory: new Map(), pick: { n: 1, bank: 0, i: 0 } };
  Object.values(STARTS).forEach((s, i) => st.memory.set(10 + i, s.text));
  const load = (p, n) => { const t = st.memory.get(n); if (!t) return false; st.proc[p] = { n, d: programData(t, p) }; return true; }; load(0, 11); load(1, 12);
  const say = (c, t) => [Uint8Array.from([0xf0, 0x1c, 0x70, st.id, c, ...Array.from(t, (x) => x.charCodeAt(0) & 127), 0, 0xf7])], root = () => `COL 0 0 0 'ORVILLE ROOT OBJECT' ORVILLE 2\r\n COL 0 401000b 0 '${titleOf(st.proc[0].d)}' '' 0\r\n COL 0 801000b 0 '${titleOf(st.proc[1].d)}' '' 0\r\n`;
  const nameAt = (n) => (st.memory.has(n) ? T.programOf(st.memory.get(n)).title : ''), free = (bank) => Array.from({ length: 128 }, (_, i) => i).filter((i) => !st.memory.has(bank * 100 + i));
  // the MIDI map: the factory's group has the first programs
  const numbers = () => [...st.memory.keys()].sort((a, b) => a - b), groups = Array.from({ length: GROUPS }, (_, g) => Array.from({ length: 128 }, (_, i) => (g ? 0 : numbers()[i] ?? 0)));
  const groupName = (g) => (g ? `Group${g + 1} R${g > 9 ? 'C' : 'U'}S` : 'Factory'), at = (n) => `${n.toString(16)} ${n ? `'${numbers()[n - 1]} ${nameAt(numbers()[n - 1])} \u000322\u007fE\u0001RS'` : '<empty>'}`;
  const inMap = { group: 0, place: 0, used: 1 }, usable = () => ['none', 'Factory', ...groups.flatMap((g, i) => (i && g.some(Boolean) ? [groupName(i)] : []))], placed = () => numbers().indexOf(groups[inMap.group][inMap.place]) + 1;
  const mapMenu = (key) => ({ 40050132: () => ['usergrp', inMap.group, Array.from({ length: GROUPS }, (_, g) => groupName(g))], 40050211: () => ['list', placed(), ['<empty>', ...numbers().map((n) => `${n} ${nameAt(n)} \u000322\u007fE\u0001RS`)]], 10010015: () => ['MIDImap', inMap.used, usable()] }[key]?.());
  const mapSet = (key, v) => {
    if (key === '40050132') { if (v !== undefined) inMap.group = clamp(v, 0, GROUPS - 1); return `${key} ${inMap.group.toString(16)} '${groupName(inMap.group)}'`; }
    if (key === '40050212') { if (v !== undefined) inMap.place = clamp(v, 0, 127); return `${key} ${inMap.place.toString(16)} ${inMap.place}`; }
    if (key === '40050211') { if (v !== undefined && inMap.group) groups[inMap.group][inMap.place] = numbers()[v - 1] ?? 0; return `${key} ${at(placed())}`; }
    if (key === '10010015') { if (v !== undefined) inMap.used = clamp(v, 0, usable().length - 1); return `${key} ${inMap.used} '${usable()[inMap.used]}'`; }
    return null;
  };
  const own = (key, v) => { // the menus with which a program is loaded and saved
    const inIt = X.orville ? null : mapSet(key, v); if (inIt) return inIt;
    if (!X.orville) { if (key === '40050007') { if (v !== undefined) st.pick.n = v + 1; return `${key} ${st.pick.n - 1} '[${String(st.pick.n).padStart(3, '0')}] ${nameAt(st.pick.n) || '<empty>'}'`; } if (key === '40050201') return `${key} 0 Internal`; if (key === '40050001') { st.memory.set(st.pick.n, programTextOf(st.proc[st.now].d)); st.proc[st.now].n = st.pick.n; return key; } return null; }
    if (key === '10020025') return `${key} 0 internal`; if (key === '10020021') { if (v !== undefined) st.pick.bank = v; return `${key} ${st.pick.bank}`; } if (key === '10020022') { if (v !== undefined) st.pick.i = v; return `${key} ${st.pick.i.toString(16)} '${free(st.pick.bank)[st.pick.i]}'`; }
    if (key === '10020024') { st.memory.set(st.pick.bank * 100 + free(st.pick.bank)[st.pick.i], programTextOf(st.proc[st.now].d)); return key; }
    if (key === '10020012') { if (v !== undefined) st.pick.load = v; return `${key} ${(st.pick.load ?? 0).toString(16)}`; } if (key === '10020011') { if (v !== undefined) st.pick.program = v; return `${key} ${(st.pick.program ?? 0).toString(16)}`; }
    if (key === '1002001c' || key === '1002001d') { const bank = Number(Object.keys(X.banks)[st.pick.load ?? 0]), n = [...st.memory.keys()].filter((k) => Math.floor(k / 100) === bank).sort((a, b) => a - b)[st.pick.program ?? 0]; if (n !== undefined) load(key === '1002001d' ? 1 : 0, n); return key; }
    return null;
  };
  function set(text) {
    const [key, value] = text.trim().split(/\s+/), v = value === undefined ? undefined : Number(value), mine = own(key, v); if (mine) return say(0x2e, `${mine} `);
    const s = parsedSetup(st.setup).byKey.get(key), n = parseInt(key, 16), proc = n >= 0x8000000 && n < 0x10000000 ? 1 : 0, d = s ? st.setup : st.proc[proc].d, p = s ? parsedSetup(d) : parsedProgram(d);
    const c = s ?? p.controls.find((x) => T.keyText(x.key, proc) === key && (!x.turn || T.turnsNow(p, x, of(d)) === true)); if (!c) return say(0x2e, `${key} `);
    if (v !== undefined && c.kind !== 'trg') putValue(d, c.n, c.kind === 'num' ? (c.tap ? T.taperValue(c, clamp(v, 0, c.steps - 1)) : clamp(v, c.min, c.max)) : clamp(Math.round(v), 0, optionsOf(p, c, d).length - 1));
    return say(0x2e, c.kind === 'trg' ? `${key} ` : c.kind === 'num' ? `${key} ${Number(valueAt(d, c.n).toFixed(3))} ` : `${key} ${valueAt(d, c.n).toString(16)} '${optionsOf(p, c, d)[valueAt(d, c.n)]?.[1] ?? ''}' `);
  }
  const list = (c, l, tail) => [Uint8Array.from([0xf0, 0x1c, 0x70, st.id, c, ...nibbles(l.length, ...l.flatMap(([n, t]) => [n, t.length, ...bytesOf(t), ...tail])), 0xf7])];
  return {
    state: st,
    handle(b) {
      if (!isUnit(b) || b[3] !== st.id) return [];
      const t = textOf(b) ?? '';
      switch (b[4]) {
        case 0x0b: return say(0x0a, `\r\n${programTextOf(st.proc[st.now].d)}`);
        case 0x0a: { const p = t.trim().startsWith('HEADM ') && T.programOf(t.trim()); if (!p) return say(0x0d, 'ERROR- no head module.\r\nLine 1'); st.proc[st.now] = { n: 0, d: programData(t.trim(), st.now) }; return []; }
        case 0x1a: return say(0x19, `**********\r\nName: ${X.model}\r\nRevision: demo\r\n`);
        case 0x27: return list(0x28, Object.entries(X.banks).map(([n, name]) => [Number(n), name]), [0]);
        case 0x29: { const bank = pairs(b)[0] ?? 0; return list(0x2a, X.orville ? [...st.memory.keys()].filter((n) => Math.floor(n / 100) === bank && n % 100 < 128).sort((x, y) => x - y).map((n) => [n % 100, nameAt(n)]) : [], [0, 0, 0]); }
        case 0x2b: { const key = t.trim(); if (key === '10010000' || key === '10030000') { const all = setupTextOf(st.setup), at = all.indexOf('COL 0 10030000'); return say(0x2c, `${key === '10010000' ? all.slice(0, at) : all.slice(at)}\r\n`); } return say(0x2c, root()); }
        case 0x2d: return set(t);
        case 0x31: { const m = X.orville ? null : mapMenu(t.trim()); return say(0x32, m ? `SET 0 ${t.trim()} ${t.trim()} '%s' ${m[0]} ${m[1].toString(16)} '${m[2][m[1]]}' ${m[2].length.toString(16)} ${m[2].map((x) => `'${x}'`).join(' ')}` : root()); }
        case 0x5a: return X.orville ? [] : say(0x5b, `${'AB'[/B/.test(t) ? 1 : /A/.test(t) ? 0 : st.now]} ${st.proc[st.now].n}`);
        case 0x5d: { if (X.orville) return []; const [, p, n] = /^([AB]) (\d+)/.exec(t) ?? []; return p && load(p === 'B' ? 1 : 0, Number(n)) ? say(0x5b, `${p} ${Number(n)}`) : say(0x0d, 'PROGNUM_LOAD error 1'); }
        default: return [];
      }
    },
  };
}

// ------------------------------------------------------------------ the definition of a model
export function buildDef(key) {
  const X = MODELS[key], N = X.model, idFor = (api) => idOf(api.ctx);
  const states = new WeakMap(), stateOf = (g) => { let s = states.get(g); if (!s) states.set(g, (s = { used: new Map(), banks: null })); return s; };
  const byData = new WeakMap(), stateIn = (ctx) => (ctx?.data && byData.get(ctx.data)) || { used: new Map(), banks: null };
  const tie = (api) => { const s = stateOf(api.g); if (api.g.objectData) byData.set(api.g.objectData, s); return s; };
  const get = async (api, c, text, ok, ms = 8000) => { tie(api); return ask(api, msg(idFor(api), c, text), ok, ms); };
  const complain = (b) => textOf(b)?.trim().replace(/\s+/g, ' ') ?? '';

  /** The processor chosen on the unit. */
  async function processorNow(api, title) {
    if (!X.orville) { const b = await get(api, 0x5a, '', (r) => code(r, 0x5b), 2000); if (b) return /^\s*B/.test(textOf(b) ?? '') ? 1 : 0; } // version 5.22 gives no answer: by the titles, as the Orville
    const b = await get(api, 0x31, '', (r) => code(r, 0x32), 3000), roots = b ? T.treeOf(textOf(b) ?? '') : [], name = (k) => roots.find((n) => n.key === k)?.statement.trim(), a = name('401000b'), z = name('801000b');
    if (a !== z) return z === title.trim() ? 1 : 0;
    const now = await get(api, 0x2b, '', (r) => code(r, 0x2c), 20000); return /^\s*COL \w+ 801000b/.test(textOf(now ?? []) ?? '') ? 1 : 0; // the same program twice: the long answer tells
  }
  async function readProgram(api) {
    const b = await get(api, 0x0b, '', (r) => code(r, 0x0a) || (code(r, 0x0d) && /sigfile/i.test(textOf(r) ?? '')), 40000);
    if (!b) throw new Error(`The ${N} did not answer. Set system exclusive to on, and the device ID to that of this page.`);
    if (code(b, 0x0d)) throw new Error(`The ${N} gives no text for this program: its author protected it. It cannot be edited here.`);
    const text = programIn(b); if (!text) throw new Error(`The ${N} sent a program that is damaged. Try again.`);
    return programData(text, await processorNow(api, T.programOf(text).title));
  }
  async function readSetup(api) {
    const out = []; for (const root of ['10010000', '10030000']) { const b = await get(api, 0x2b, root, (r) => { const t = menuIn(r); return !!t && t.includes(root); }, 20000); if (!b) throw new Error(`The ${N} did not send its setup.`); out.push(menuIn(b)); }
    return setupData(out.join('\r\n'));
  }
  const numberOf = (bank, i) => bank * 100 + i, bankList = () => Array.from({ length: 100 }, (_, n) => [n, `${n}${X.banks[n] ? ` ${X.banks[n]}` : ''}`]);
  const say = (ctx, c, t) => msg(idOf(ctx), c, t), set = (ctx, k, v) => say(ctx, 0x2d, `${k} ${v}`);
  async function listPrograms(api, bank) { const s = tie(api), b = await ask(api, Uint8Array.from([0xf0, 0x1c, 0x70, idFor(api), 0x29, ...nibbles(bank), 0xf7]), (r) => code(r, 0x2a), 8000); if (!b) throw new Error(`The ${N} did not send the programs of bank ${bank}.`); const l = listOf(b, 3); s.used.set(bank, l); return l; }
  async function banksOf(api) { const s = tie(api); if (!s.banks) { const b = await get(api, 0x27, '', (r) => code(r, 0x28)); if (!b) throw new Error(`The ${N} did not send its banks.`); s.banks = [...listOf(b, 1).keys()]; } return s.banks; }
  /** For a second after its answer the unit loses a program sent to it. */
  const rest = () => new Promise((r) => setTimeout(r, 1500));
  /** Load a program into processor A or B, and wait until it runs. */
  async function load(api, bank, i) {
    const p = processorOf(api.g.objectData?.program ?? [0, 0, 0]), n = numberOf(bank, i);
    if (!X.orville) { const b = await get(api, 0x5d, `${'AB'[p]} ${n}`, (r) => (code(r, 0x5b) && new RegExp(`^\\s*[AB] ${n}\\b`).test(textOf(r) ?? '')) || (code(r, 0x0d) && /PROGNUM/.test(textOf(r) ?? '')), 40000); if (!b) throw new Error(`The ${N} did not answer. Loading from here needs version 5.6 or later.`); if (code(b, 0x0d)) throw new Error(`The ${N} did not load program ${n}. Is there a program under that number?`); await rest(); return p; }
    const banks = await banksOf(api), l = [...(await listPrograms(api, bank)).keys()], at = l.indexOf(i), bankAt = banks.indexOf(bank); if (at < 0 || bankAt < 0) throw new Error(`There is no program ${i} in bank ${bank}.`);
    const done = (r) => code(r, 0x2e);
    await get(api, 0x2d, `10020012 ${bankAt}`, done); await get(api, 0x2d, `10020011 ${at}`, done); if (!(await get(api, 0x2d, `${p ? '1002001d' : '1002001c'} 1`, done, 40000))) throw new Error(`The ${N} did not load the program.`); await rest(); return p;
  }

  const helpProgram = (c) => (c.part === 'channel' ? 'The unit takes a channel only while its omni mode is off (Setup).' : c.kind === 'num' && (c.min === -32768 || c.max === 32767) ? 'The program sets the limits of this value while it runs: the unit corrects a value outside them.' : c.turn ? 'One knob of the unit for several values: a list or a table of the program chooses which one shows.' : c.at || c.ext ? '' : 'The program text does not hold this value: the unit sets it when the program starts.');
  const program = {
    key: 'program', page: 'Program', icon: '◆', label: 'Program', autoLoad: true, cols: 2,
    init: () => programData(STARTS.delay.text),
    fetch: readProgram,
    params: parameters(CONTROLS, parsedProgram, 'Program', helpProgram),
    panel: page(parsedProgram, { note: (p) => [`${p.modules.length} modules, ${p.inputs} inputs, ${p.outputs} outputs.`, p.others.length ? `Edit on the unit: ${p.others.join(', ')}.` : ''].filter(Boolean).join(' ') }),
    nameField: { length: TITLE, get: (d) => titleOf(d), set: (d, t) => putTitle(d, t), allow: (x) => x >= 32 && x < 127 && x !== 34, help: `Up to ${TITLE} characters. The unit has the name after Send.` },
    name: (d) => titleOf(d).trim(), setName: (d, t) => putTitle(d, t), category: () => 'none', patchKinds: ['effect'],
    note: 'This is the program of the processor chosen on the unit (A or B). Each change is heard at once. Send compiles the whole program into the processor chosen; the unit does not store it. Some programs move their own controls: Get from device shows them.',
    sendParam: (p, v, d, ctx) => { const x = parsedProgram(d), c = x.controls[Number(p.key.slice(1))]; if (!c || (c.turn && T.turnsNow(x, c, of(d)) !== true)) return null; return setMsg(ctx, d, c, valueAt(d, c.n)); },
    sendAll: { memory: false, label: 'Send', title: 'Compile and start this program in the processor chosen on the unit. Sound stops for a moment. The unit does not store it', build: (d, ctx) => [say(ctx, 0x0a, programTextOf(d))] },
    receive: (raw) => { if (code(raw, 0x0d) && /^\s*(ERROR|too much)/i.test(textOf(raw) ?? '')) toast(`The ${N} did not take the program: ${complain(raw)}`, 'warn', 10000); return null; },
    actions: Object.values(STARTS).length ? [{ label: 'Start from...', title: 'Put a simple program into this page: through, delay, reverb, chorus or pitch shift', run: async (api) => { const f = await api.form('Start from a simple program', [{ key: 'k', label: 'Program', type: 'select', value: 'delay', options: Object.entries(STARTS).map(([k, s]) => ({ value: k, label: s.label })) }], 'Use'); if (!f) return; api.setData(programData(STARTS[f.k].text, processorOf(api.data))); api.refresh?.(); api.toast(`Click Send to start it in the ${N}.`, 'info', 5000); } }] : [],
    slots: {
      label: 'Programs', banks: bankList(), count: X.orville ? 128 : 100, slotLabel: (bank, i) => (X.orville ? `${bank}/${i}` : String(numberOf(bank, i))), name: (d) => titleOf(d).trim(),
      ...(X.orville ? { scanBank: async (api, bank, onName) => { const l = await listPrograms(api, bank); for (let i = 0; i < 128; i++) onName(i, l.get(i) ?? ''); } }
        : { fetchName: async (api, bank, i, ms = 3000) => { const n = numberOf(bank, i); if (!n) return ''; const b = await get(api, 0x2d, `40050007 ${n - 1}`, (r) => code(r, 0x2e) && /^\s*40050007/.test(textOf(r) ?? ''), ms); const m = /\]\s*([^]*?)['"]?\s*$/.exec(textOf(b ?? []) ?? ''); if (!m) throw new Error(`The ${N} did not send a program name.`); return m[1] === '<empty>' ? '' : m[1].trim(); } }),
      note: () => 'Play and Edit load the program into the processor of this page: the sound changes.',
      recall: (bank, i, ctx) => {
        const p = processorOf(ctx?.data?.program ?? [0, 0, 0]); if (!X.orville) return numberOf(bank, i) ? say(ctx, 0x5d, `${'AB'[p]} ${numberOf(bank, i)}`) : [];
        const s = stateIn(ctx), l = s.used.get(bank), at = l ? [...l.keys()].indexOf(i) : -1, bankAt = s.banks?.indexOf(bank) ?? -1; return at < 0 || bankAt < 0 ? [] : [set(ctx, '10020012', bankAt), set(ctx, '10020011', at), set(ctx, p ? '1002001d' : '1002001c', 1)];
      },
      play: async (api, bank, i) => { await load(api, bank, i); },
      fetch: async (api, bank, i) => { const p = await load(api, bank, i), d = await readProgram(api); d[2] = p; return d; },
      writable: () => true,
      storeQuestion: (bank, i, ctx) => {
        if (!X.orville) return numberOf(bank, i) ? `This stores the program as number ${numberOf(bank, i)} in the internal memory of the ${N}. If one is stored there, the unit asks on its display: press Yes within a minute.` : 'There is no program 0. Nothing will be sent: choose another number.';
        const l = stateIn(ctx).used.get(bank); if (!l) return 'Nothing will be sent. Read the names of this bank first: the unit stores only under free numbers.';
        return l.has(i) ? `Nothing will be sent. ${bank}/${i} holds "${l.get(i)}", and the ${N} stores only under a free number. Choose an empty one.` : `This stores the program as ${bank}/${i} in the internal memory of the ${N}.`;
      },
      store: (bank, i, ctx, d) => {
        if (!X.orville) return numberOf(bank, i) ? [say(ctx, 0x0a, programTextOf(d)), set(ctx, '40050201', 0), set(ctx, '40050007', numberOf(bank, i) - 1), set(ctx, '40050001', 1)] : [];
        const l = stateIn(ctx).used.get(bank); if (!l || l.has(i)) return []; const at = i - [...l.keys()].filter((k) => k < i).length;
        return [say(ctx, 0x0a, programTextOf(d)), set(ctx, '10020025', 0), set(ctx, '10020021', bank), set(ctx, '10020022', at), set(ctx, '10020024', 1)];
      },
      stored: async (api, bank, i, d) => { const want = titleOf(d).trim(), got = X.orville ? (await listPrograms(api, bank)).get(i) : await program.slots.fetchName(api, bank, i, 60000); return got === want || (!!got && got.length >= TITLE && want.startsWith(got)); },
    },
    toSyx: (d, ctx) => say(ctx, 0x0a, programTextOf(d)), fromSyx: (msgs) => { const t = msgs.map(programIn).find(Boolean); return t ? programData(t) : null; },
    toCommon: (d) => toCommon(X, d), fromCommon: (c, base) => fromCommon(X, c, base),
  };

  const settingsOf = (ctx, d) => { const p = parsedSetup(d); return p.controls.filter((c) => shownNow(p, c, d) && !c.locked).map((c) => setMsg(ctx, d, { ...c, setup: true }, valueAt(d, c.n))); };
  const setup = {
    key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', mainlib: false, cols: 2,
    init: () => setupData(X.setup), fetch: readSetup,
    params: parameters(SETTINGS, parsedSetup, 'Setup', (c) => (c.locked ? 'Change this on the unit: another value ends the connection to this page.' : '')),
    panel: page(parsedSetup, {}), name: () => '',
    note: 'The setup, routing, level, pedal and controller menus as the unit sends them. The unit keeps each change. It refuses a value for hardware that it does not have: Get from device shows what it took.',
    sendParam: (p, v, d, ctx) => { const c = parsedSetup(d).controls[Number(p.key.slice(1))]; return c && !c.locked ? setMsg(ctx, d, { ...c, setup: true }, valueAt(d, c.n)) : null; },
    sendAll: { memory: true, label: 'Send all', title: 'Write all settings of this page into the unit, except those for the connection', build: (d, ctx) => settingsOf(ctx, d) },
    toSyx: (d, ctx) => settingsOf(ctx, d).flat(),
    fromSyx: (msgs) => {
      const menus = msgs.map(menuIn).filter(Boolean), d = setupData(menus.length ? menus.join('\r\n') : X.setup), p = parsedSetup(d); let n = menus.length;
      for (const b of msgs) { if (!code(b, 0x2d) && !code(b, 0x2e)) continue; const [k, v] = (textOf(b) ?? '').trim().split(/\s+/), c = p.byKey.get(k); if (!c || c.kind === 'trg' || !/^-?[\d.]+$/.test(v ?? '')) continue; putValue(d, c.n, Number(v)); n++; }
      return n ? d : null;
    },
  };

  const map = X.orville ? null : mapObject({ N, msg: (ctx, c, t) => msg(idOf(ctx), c, t), textOf: looseText, code, get, stateOf, stateIn });

  const isSetup = (b) => code(b, 0x2d) && setupData && /^\s*(100[13]|4009)\w{4} /.test(textOf(b) ?? '');
  function describe(b) {
    if (!isUnit(b)) return null; const t = programIn(b); if (t) return `${N} program "${T.programOf(t).title}"`; if (menuIn(b)) return `${N} setup menus`;
    const words = { 0x0b: 'ask for the program', 0x0d: `says "${complain(b).slice(0, 80)}"`, 0x2d: `set ${complain(b)}`, 0x2e: `value ${complain(b).slice(0, 60)}`, 0x2b: 'ask for a menu', 0x2c: 'menu', 0x31: 'ask for a menu page', 0x32: 'menu page', 0x5a: 'ask for the program number', 0x5b: `program ${complain(b)}`, 0x5d: `load program ${complain(b)}`, 0x27: 'ask for the banks', 0x28: 'banks', 0x29: 'ask for a bank', 0x2a: 'programs of a bank', 0x1a: 'ask for its versions', 0x19: 'versions' };
    return `${N}: ${words[b[4]] ?? `message ${b[4].toString(16).padStart(2, '0')}`}`;
  }
  function libraryItems(msgs) {
    const out = [], rest = [];
    msgs.forEach((b, i) => { const t = programIn(b); if (t) { const d = programData(t); out.push({ key: `p${i}`, label: 'Program', name: titleOf(d).trim(), object: 'program', data: d, msgs: [b] }); } else if (menuIn(b) || isSetup(b)) rest.push(b); });
    if (rest.length) { const d = setup.fromSyx(rest); if (d) out.push({ key: 'setup', label: 'Setup', name: '', object: 'setup', data: d, msgs: rest }); }
    return out;
  }
  const TAKEN = new Set([0x0a, 0x0b, 0x1a, 0x27, 0x29, 0x2b, 0x2d, 0x31, 0x33, 0x58, 0x5a, 0x5d]);
  const NEVER = /^\s*(40050120|40050121|10020040|10020060|10020070|1001002[2-5]|1001002a|1001040\w)\b/;
  const def = {
    coverage: `Edits the programs of the ${X.name}: every knob, list and button of their menus, from the program text of the unit. Also loading, storing, routing, levels, controllers${X.orville ? '' : ', the MIDI map'} and setup. Checked with its own software ${X.version} in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x1c], model: 0x70, deviceIdDefault: 1 }, identity: false,
    unitSetup: [
      { name: 'system exclusive', value: 'on', where: 'Press SETUP until the soft key "midi" shows, then press "midi"', need: 'reading, editing and storing from here.', required: true, more: 'It is on when the memory of the unit was cleared.' },
      { name: 'device ID', value: '1', where: 'On the same page as system exclusive', need: 'the unit to take the messages of this page.', more: 'With another number, set the same device ID on the Connect page.' },
    ],
    minGap: 10,
    gapAfter: (b) => (code(b, 0x0a) ? 4000 + Math.round(1.3 * b.length) : code(b, 0x2d) && /^\s*(40050001|10020024|1002001[cd]) /.test(textOf(b) ?? '') ? 6000 : code(b, 0x5d) ? 1500 : code(b, 0x2d) && /^\s*400502\d\d /.test(textOf(b) ?? '') ? 40 : 0), // it compiles (7 s for 3000 characters, 17 s for 13000), loads or writes its memory
    recognise: (b) => !!programIn(b) || !!menuIn(b),
    isOwn: isUnit,
    isRequest: (b) => isUnit(b) && [0x0b, 0x1a, 0x27, 0x29, 0x2b, 0x31, 0x5a].includes(b[4]),
    skipOnSend: (b) => (isUnit(b) && (!TAKEN.has(b[4]) || (b[4] === 0x2d && NEVER.test(textOf(b) ?? ''))) ? 'messages that could write into or clear the memory of the unit' : null),
    describe, libraryItems, simulate: () => simulate(X),
    fullDump: [
      { label: 'Program', bytes: (ctx) => msg(idOf(ctx), 0x0b), accept: (b) => !!programIn(b) || code(b, 0x0d), expect: 1, timeout: 15000, seconds: 3 },
      ...['10010000', '10030000'].map((r, i) => ({ label: i ? 'Levels' : 'Setup', bytes: (ctx) => msg(idOf(ctx), 0x2b, r), accept: (b) => !!menuIn(b)?.includes(r), expect: 1, timeout: 20000, seconds: i ? 2 : 10 })),
    ],
    objects: [program, setup, ...(map ? [map] : [])],
    midiNotes: [
      'Program change loads programs by the MIDI map of the unit. Controllers, notes and pitch bend move what the external controllers are assigned to.',
      ...(X.orville ? [] : ['The MIDI map page sets the program that each program change loads. With the map "none" a program change is the program number itself, with the bank select as the hundreds.']),
    ],
  };
  Object.defineProperty(def, '_test', { value: { X, key, program, setup, map, load, readProgram, readSetup, processorNow, simulate: () => simulate(X), stateOf } });
  return def;
}
