// What the small AIRA / Boutique units share (SH-01A, TB-03, TR-09, VP-03, TR-8): they have no System Exclusive for their sounds.
// Every knob has a MIDI controller, both ways. Patterns, tracks and the like travel only in the text files of the unit's own
// backup (disk mode, folders BACKUP and RESTORE). docs/devices/roland-tb03.md and its neighbours.
//
//   table(fields)     the values of a memory, one after the other: parameters, size, first values
//   controlObject()   a page of controllers: sent as they change, sent as a whole, following the unit's own knobs
//   fileObject()      a page for a memory that travels as a file: Open and Save, nothing is sent
//   airDef()          the parts of a definition that all of them have
import { readParam, writeParam, formatParam } from '../../core/model/memmap.js';
import { pickFiles, downloadBlob, formDialog } from '../../core/ui/dom.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i), limit = (v, a, b) => Math.max(a, Math.min(b, v));
export const channelOf = (ctx) => (ctx?.channel ?? 0) & 15;
export const list = (...names) => ({ options: names.map((n, i) => [i, n]) }), onOff = { ...list('OFF', 'ON'), control: 'switch' };
export const signed = (v) => (v > 0 ? `+${v}` : String(v));

/**
 * Fields [key, label, group, max | {options}, first value, help, {min, cc, how, format, ...}] as parameters, one or two bytes each.
 * how: the way of a value to its controller (HOW below).
 */
export function table(fields) {
  let at = 0;
  const params = fields.map(([key, label, group, what, first, help, { min = 0, ...more } = {}]) => {
    const max = what.options ? what.options.at(-1)[0] : what, size = more.size ?? (max - min > 255 ? 2 : 1);
    const p = { key, label, group, offset: at, size, min, max, default: first, help, control: what.options ? 'select' : 'knob', ...(what.options ? what : {}), ...more };
    if (min) p.bias = -min;
    at += size;
    return p;
  });
  return { params, size: at, by: new Map(params.map((p) => [p.key, p])), init: (values = {}) => { const d = new Uint8Array(at); for (const p of params) writeParam(d, p, values[p.key] ?? p.default); return d; } };
}

// ------------------------------------------------------------------ controllers
/** The ways of the units from a controller value to their own, and back (docs/devices/roland-tb03.md, "Controllers"). */
export const HOW = {
  as: { to: (v) => v, from: (c, p) => limit(c, p.min, p.max) }, // the value as it is, limited
  switch: { to: (v) => (v ? 127 : 0), from: (c) => (c > 63 ? 1 : 0) },
  wide: { to: (v) => (v > 254 ? 127 : v >> 1), from: (c, p) => Math.min(p.max, c > 126 ? 255 : 2 * c) }, // 0-255 in the unit
  part: { to: (v, p) => Math.ceil(v * 127 / p.max), from: (c, p) => Math.floor(c * p.max / 127) }, // 0-100 over the whole way
  shuffle: { to: (v) => v + 50, from: (c, p) => limit(c - 50, p.min, p.max) }, // 50 is even, 100 the end
  ten: { to: (v) => Math.max(0, Math.ceil((v - 0.5) * 127 / 9)), from: (c) => limit(((c * 18 / 127 | 0) + 1) >> 1, 0, 9) }, // 0-9 over the whole way
  centre: { to: (v) => v + 64, from: (c, p) => limit(c - 64, p.min, p.max) },
};
const how = (p) => HOW[p.how ?? (p.options ? 'as' : p.max === 255 ? 'wide' : 'as')];
export const ccOf = (p, v) => how(p).to(v, p), valueOf = (p, c) => how(p).from(c, p);

/** A page of controllers. t: a table() whose fields have a cc. */
export function controlObject(unit, t, more = {}) {
  const live = t.params.filter((p) => p.cc !== undefined), byCc = new Map(live.map((p) => [p.cc, p]));
  const send = (p, d, ctx) => [0xb0 | channelOf(ctx), p.cc, ccOf(p, readParam(d, p))];
  return {
    size: t.size, params: t.params, init: () => t.init(), cols: 4, name: () => '',
    sendParam: (p, _v, d, ctx) => send(p, d, ctx),
    sendAll: { label: 'Send all', title: `Sends every control of this page to the ${unit}`, memory: false, build: (d, ctx) => live.map((p) => send(p, d, ctx)) },
    toSyx: (d, ctx) => live.map((p) => send(p, d, ctx)),
    // the unit sends its knobs with the same controllers; a finer value already on the page stays
    receive: (raw, d, ctx) => {
      if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== channelOf(ctx)) return null;
      const p = byCc.get(raw[1]); if (!p || ccOf(p, readParam(d, p)) === raw[2]) return null;
      const out = Uint8Array.from(d); return writeParam(out, p, valueOf(p, raw[2])) ? out : null;
    },
    byCc,
    ...more,
  };
}

/** Whole between units of the same model; nothing in it means anything to another one. */
export function wholeTranslator(family, kind, init, nameText) {
  return {
    toCommon: (d) => ({ model: COMMON_MODEL, kind, name: nameText, extra: { family, model: family, memory: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) } }),
    fromCommon: (c, base) => {
      const r = emptyReport(), size = init().length, d = c?.extra?.family === family && c.extra.memory ? fromBase64(c.extra.memory) : null;
      if (d?.length === size) { r.mapped.push('every control'); return { data: d, report: r }; }
      r.dropped.push('the sound of another device'); return { data: Uint8Array.from(base?.length === size ? base : init()), report: r };
    },
  };
}

// ------------------------------------------------------------------ backup files
export const fileText = (bytes) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');
const bytesOf = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0) & 255);
/** The lines of a file: [[name, the rest]]. "END_STEP<tab>= 15" (Boutique) and "LAST_A(15);" (TR-8). */
export const linesOf = (text) => text.split(/\r?\n/).map((l) => /^\s*([A-Za-z0-9_.-]+(?: +\d+)?)\s*=\s*(.*)$/.exec(l) ?? /^\s*([A-Za-z0-9_]+)\s*\((.*)\);\s*$/.exec(l)).filter(Boolean).map((m) => [m[1].replace(/ +/, ' '), m[2].trim()]);
/** The values of a line "REST=0 TIE=1 NOTE=60:90 NOTE=64:80" as {REST: ['0'], TIE: ['1'], NOTE: ['60:90', '64:80']}. */
export const partsOf = (s) => { const r = {}; for (const m of s.matchAll(/([A-Z]+)\s*=\s*([^\s,]+)/g)) (r[m[1]] ??= []).push(m[2]); return r; };
export const line = (name, value) => `${name}\t= ${value}\n`;
const wholeNumber = (s) => (/^[+-]?\d+/.test(s ?? '') ? parseInt(s, 10) : null);
/** Writes a number from a file, limited to the range as the Boutique units do. more: 1 for steps and bars, which the page counts from 1. */
export const put = (t, d, key, text, more = 0) => { const p = t.by.get(key), v = wholeNumber(text); if (p && v !== null) writeParam(d, p, limit(v + more, p.min, p.max)); };
export const get = (t, d, key) => readParam(d, t.by.get(key));

/**
 * kinds: {[object key]: {what: 'pattern', is(text), read(text) -> data, write(data) -> text, numbers: [[label, first, last]],
 * file(...numbers) -> name}}
 */
function fileActions(unit, kind) {
  return [
    { label: 'Open .PRM', title: `A ${kind.what} from the backup of the unit`, run: async (api) => {
      const [f] = await (api.pickFiles ?? pickFiles)('.prm', false) ?? []; if (!f) return;
      const text = fileText(new Uint8Array(await f.arrayBuffer()));
      if (!kind.is(text)) throw new Error(`"${f.name}" is not a ${kind.what} from a backup of the ${unit}.`);
      api.setData(kind.read(text)); api.toast(`The ${kind.what} is on this page.`, 'good', 4000);
    } },
    { label: 'Save .PRM', title: 'A file the unit can restore', run: async (api) => {
      const r = kind.numbers.length ? await (api.formDialog ?? formDialog)('Save a backup file', kind.numbers.map(([label, a, b], i) => ({ key: `n${i}`, label, type: 'select', value: String(a), options: upTo(b - a + 1).map((k) => ({ value: String(a + k), label: String(a + k) })) })), 'Save', `Which memory of the ${unit} the file is for.`) : {};
      if (r) (api.download ?? downloadBlob)(kind.write(api.data), kind.file(...kind.numbers.map((_n, i) => Number(r[`n${i}`]))));
    } },
  ];
}
/** A page for a memory that travels as a file only. */
export const fileObject = (unit, kind, more = {}) => ({ generator: false, mainlib: false, notLive: true, cols: 4, name: () => '', actions: fileActions(unit, kind), ...more });
export const fileButtons = fileActions;

/** def.files: every kind of backup file of a unit, opened from the librarian or by dropping it. */
export function filesOf(unit, kinds, pageOf) {
  const kindOf = (bytes) => { const t = fileText(bytes); return Object.entries(kinds).find(([, k]) => k.is(t)) ?? [null]; };
  return [{
    kind: `${unit.toLowerCase().replace(/[^a-z0-9]/g, '')}-prm`, label: `${unit} backup file`, accept: '.prm', ext: '.PRM',
    identify: (bytes) => { const [, k] = kindOf(bytes); return k ? { name: '', notes: `A ${k.what} from a backup of the unit` } : null; },
    patches: (bytes, name) => { const [key, k] = kindOf(bytes); return k ? [{ object: key, name: name || pageOf(key), data: k.read(fileText(bytes)) }] : []; },
    actions: [{ label: 'Open', title: 'On its page', run: async (api, e) => { const [key, k] = kindOf(e.bytes); if (!k) return; api.g.setObjectData(key, k.read(fileText(e.bytes))); api.toast(`The ${k.what} is on the ${pageOf(key)} page.`, 'good', 4000); } }],
  }];
}

// ------------------------------------------------------------------ step grids
/** A list of steps or bars too long for one grid: the grid shows a part, chosen with a list. The byte is of the page only, not of the file. */
export const windowField = (group, word, total, part) => ['view', `${word}s shown`, group, { options: upTo(Math.ceil(total / part)).map((i) => [i, `${i * part + 1}-${Math.min(total, (i + 1) * part)}`]) }, 0, `The ${word.toLowerCase()}s in the grid below. This does not change the file.`, { relayout: true, generator: false, control: 'select' }];
/** One lane: the same setting for steps first ... first + length - 1. */
export const lane = (t, key, label, first, length, more = {}) => { const steps = upTo(length).map((i) => t.by.get(`${key}${first + i + 1}`)); return { label, kind: 'bar', steps, min: steps[0].min, max: steps[0].max, zero: steps[0].min, hint: steps[0].help, ...more }; };
export const switchLane = { height: 26, names: ['-', 'ON'] };
/** Data that follows the page: the grid asks again after each change. */
export const nowOf = (data) => () => (typeof data === 'function' ? data() : data);

// ------------------------------------------------------------------ the tempo of the TR-08 and TR-09
// Not in the manual. The OS has a mode for a program on a computer, over USB only: F0 00 20 7F n F7, n = 1 ready, 0 begin (after 1), 2 end. When it begins
// the unit sends its tempo as pitch bend on channel 16 (14 bits, tenths of a beat a minute), and again after each change. Note 83 on channel 11 with
// velocity 127: the unit follows the computer and takes its tempo as pitch bend on channel 11; note 85: it follows no more.
const computer = (n) => [0xf0, 0x00, 0x20, 0x7f, n, 0xf7], FOLLOW = [0x9a, 83, 127], FREE = [0x9a, 85, 127];
const isComputer = (b) => b.length === 6 && b[0] === 0xf0 && b[1] === 0 && b[2] === 0x20 && b[3] === 0x7f;
const tenths = (b) => b[1] | (b[2] << 7), bend = (channel, v) => [0xe0 | channel, v & 127, v >> 7];
/** The demo unit. -> its messages, or null when the message is not of this mode */
function computerMode(st, b) {
  const now = () => bend(15, Math.floor(st.tempo / 10));
  if (isComputer(b)) {
    if (b[4] === 1) st.computer = 1; else if (b[4] === 2) { st.computer = 0; st.sync = 0; }
    else if (b[4] === 0 && st.computer === 1) { st.computer = 2; return [now(), [0x9f, st.sync ? 83 : 85, 127], [st.running ? 0xfa : 0xfc]]; } else if (b[4] === 0 && st.computer === 2) return [now()];
    return [];
  }
  if (st.computer !== 2) return null;
  if (b[0] === 0x9a && (b[1] === 83 || b[1] === 85)) { if (b[2] === 127) st.sync = b[1] === 83 ? 1 : 0; return []; }
  if (b[0] === 0xea && st.sync) { st.tempo = 10 * tenths(b); return [now()]; }
  return null;
}
const TEMPO_WORDS = ['begins the tempo mode', 'gets ready for the tempo mode', 'ends the tempo mode'];
const describeComputer = (unit, raw) => (raw && isComputer(raw) ? `${unit} ${TEMPO_WORDS[raw[4]] ?? 'tempo mode'}` : null);
/** Sends `steps` in the mode and ends it in any case. -> the last tempo that the unit sent, in beats a minute, or null */
async function inComputerMode(api, steps) {
  let last = null, heard = 0; const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const off = api.g.transport.on('midi', (b) => { if (b[0] === 0xef || b[0] === 0xea) { last = tenths(b) / 10; heard++; } });
  try {
    await api.send(computer(1)); await wait(30); await api.send(computer(0));
    for (let i = 0; !heard && i < 20; i++) await wait(50);
    if (!heard) return null;
    for (const m of steps) { await wait(30); await api.send(m); }
    if (steps.length) await wait(200);
    return last;
  } finally { await api.send(computer(2)); off(); }
}
const NO_TEMPO = (unit) => `The ${unit} did not answer. It has this only on its USB connection.`;
/** The tempo of the unit, read and set over USB. */
export const tempoActions = (unit) => [
  { label: 'Read tempo', needs: 'tempo', title: 'Shows the tempo of the unit. Stop the pattern first. Not in the manual', run: async (api) => {
    const t = await inComputerMode(api, []);
    if (t === null) api.toast(NO_TEMPO(unit), 'warn', 6000); else api.toast(`The tempo of the ${unit} is ${t.toFixed(1)}.`, 'good', 6000);
  } },
  { label: 'Set tempo', needs: 'tempo', title: 'Changes the tempo of the unit. Stop the pattern first. Not in the manual', run: async (api) => {
    const f = await api.form('Set tempo', [{ key: 'tempo', label: 'Tempo (40-300)', type: 'number', value: '120', min: 40, max: 300, step: 0.1 }], 'Set', `Stop the pattern of the ${unit} first: it can start again from its first step.`);
    if (!f) return;
    const v = Math.round(10 * parseFloat(f.tempo)); if (!(v >= 400 && v <= 3000)) { api.toast('The tempo is 40 to 300.', 'warn', 4000); return; }
    const t = await inComputerMode(api, [FOLLOW, bend(10, v), FREE]);
    if (t === null) api.toast(NO_TEMPO(unit), 'warn', 6000); else if (Math.round(10 * t) !== v) api.toast(`The ${unit} says ${t.toFixed(1)}, not ${(v / 10).toFixed(1)}.`, 'warn', 6000); else api.toast(`The tempo of the ${unit} is now ${t.toFixed(1)}.`, 'good', 4000);
  } },
];

// ------------------------------------------------------------------ the definition
const HIGH = { 0x80: 1, 0x90: 1, 0xb0: 1, 0xc0: 1, 0xd0: 1, 0xe0: 1 };
/** What all of these definitions have: the controllers by name, the demo unit, no System Exclusive. */
export function airDef({ unit, pages, extra = {}, programs = 0, tempo = false, ...more }) {
  const live = pages.filter((o) => o.byCc), find = (cc) => { for (const o of live) { const p = o.byCc.get(cc); if (p) return p; } return null; };
  const describe = (raw) => {
    if ((raw?.[0] & 0xf0) !== 0xb0) return null;
    const p = find(raw[1]); if (p) return `${unit} ${p.group} ${p.label}: ${formatParam(p, valueOf(p, raw[2]))}`;
    return extra[raw[1]] ? `${unit} ${extra[raw[1]]}: ${raw[2]}` : null;
  };
  /** A unit in memory: it takes controllers and notes on its channel, and has no answer to anything. */
  function simulate({ channel = 0 } = {}) {
    const st = { channel, values: Object.fromEntries(live.flatMap((o) => o.params.map((p) => [p.key, p.default]))), held: new Set(), program: 0, running: false, computer: 0, sync: 0, tempo: 12000 };
    return { state: st, handle(b) {
      const answer = tempo && computerMode(st, b); if (answer) return answer;
      if (b[0] === 0xfa || b[0] === 0xfb) st.running = true; if (b[0] === 0xfc) st.running = false;
      if (!HIGH[b[0] & 0xf0] || (b[0] & 15) !== st.channel) return null;
      const s = b[0] & 0xf0, p = s === 0xb0 ? find(b[1]) : null;
      if (p) st.values[p.key] = valueOf(p, b[2]);
      if (s === 0x90 && b[2]) st.held.add(b[1]); else if (s === 0x80 || s === 0x90) st.held.delete(b[1]);
      if (s === 0xc0 && b[1] < programs) st.program = b[1];
      return null;
    } };
  }
  return { simulate, describe: (raw) => (tempo && describeComputer(unit, raw)) || describe(raw), isOwn: () => false, recognise: () => false, deviceId: false, identity: false, link, linkNeeds: { sysex: `System Exclusive, which the ${unit} does not have`, reply: `messages to read its memories, which the ${unit} does not have`, tempo: `the USB connection of the ${unit}` }, objects: pages, ...more };

  function link({ output = '' } = {}) {
    const usb = new RegExp(unit.replace(/[^A-Za-z0-9]+/g, '.?'), 'i').test(output);
    return { key: usb ? 'usb' : 'din', label: usb ? 'USB' : `MIDI IN ("${output}")`, short: usb ? 'USB' : 'MIDI IN', can: ['cc', 'notes', 'bend', 'pc', ...(tempo && usb ? ['tempo'] : [])], note: `The ${unit} takes and sends controllers and notes. Its patterns travel as files.` };
  }
}
/** A memory of the unit, chosen from a list: options [[value, name]], message(ctx, value). */
export const chooser = (unit, what, options, message, more = '') => ({ label: `${what}…`, title: `Changes to another ${what.toLowerCase()} on the ${unit}. ${more}`.trim(), run: async (api) => {
  const r = await api.form(`${what} on the unit`, [{ key: 'n', label: what, type: 'select', value: String(options[0][0]), options: options.map(([v, name]) => ({ value: String(v), label: name })) }], 'Change');
  if (r) await api.send(message(api.ctx, Number(r.n)));
} });
export const programOf = (ctx, n) => [0xc0 | channelOf(ctx), n];
/** Start and stop of the sequencer. */
export const transport = (unit) => [
  { label: 'Play', title: `Starts the sequencer of the ${unit}. Its sync must follow this connection.`, run: (api) => api.send([0xfa]) },
  { label: 'Stop', title: `Stops the sequencer of the ${unit}`, run: (api) => api.send([0xfc]) },
];
