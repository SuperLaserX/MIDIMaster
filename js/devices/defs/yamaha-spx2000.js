// Yamaha SPX2000 (effects unit, 2003): made from its Owner's Manual (MIDI data format p. 88-96), not checked with a unit.
// Notes: docs/devices/yamaha-spx2000.md.
//
//   Bn cc vv                               parameter cc (1-31) of the recalled effect: value = vv x (max - min) / 127
//   F0 43 1n 1E 09 10 04 mh ml 00 00 F7    recall 1-221 (24: store, 44: title, 64: clear); 11: COMPARE (UNDO is never sent: its code is misprinted, see the notes); 12: freeze keys;
//                                          14: protect (04), display colour (64). 3n asks for a title, protect or colour
//   F0 43 2n 7E "LM  8D11" E mh ml F7      request program 0-220 or the edit buffer (256); S and P (256): setup, program changes
//   F0 43 0n 7E ch cl "LM  8D11" k mh ml tt bb data cs F7
//
// What the bytes of a program mean is not printed. So a page holds the program as it was read (a closed block) and the
// controllers moved since: Send gives both to the edit buffer. The unit does not tell the values of a program.
import { h } from '../../core/ui/dom.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { needsUnit } from './unit-presets.js';
import { TYPES, PROGRAMS, RANGES } from './yamaha-spx2000-data.js';

const ID = 'yamaha-spx2000', NAME = 'SPX2000', TAG = Array.from('LM  8D11', (c) => c.charCodeAt(0));
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
export const NONE = TYPES.length, USER = 123, LAST = 221, EDIT = 256;
/** Bytes of a page: type, one for each controller (0: as the unit has it, else value + 1), program number, title, protect
 *  and colour (0: not known, else value + 1), then the program as read: its length and its blocks [high, low, data]. */
const O = { type: 0, cc: 0, number: 32, title: 33, protect: 49, colour: 50, rawLen: 51, raw: 53 }, TITLE = 16, RAW = 1200;
export const SIZE = O.raw + RAW;

// ------------------------------------------------------------------ ranges
const T3 = ['1/16 T', '1/16', '1/8 T', '1/16 dotted', '1/8', '1/4 T', '1/8 dotted', '1/4', '1/4 dotted', '1/2', '1/2 dotted', '1/1', '2/1'];
const NOTES = { NOTES13: T3, NOTES14: ['--', '1/32 T', ...T3.slice(0, 12)], NOTES15: ['--', '1/32 T', ...T3] };
const KEYS = range(1, 6).flatMap((o) => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((n) => `${n} ${o}`)).slice(0, 61);
const signed = (v, plus) => (v > 0 && plus ? `+${v}` : String(v));
/** {list} the values in order, {steps, text(i)} an even range, or {ends: [low, high]} when the steps between are not printed. */
function spec(r) {
  if (NOTES[r]) return { list: NOTES[r] };
  if (r === 'ON, OFF' || r === 'START, STOP') return { list: r.split(', ').reverse() }; // (the lowest value: off)
  if (r.startsWith('OFF, C 1')) return { list: ['OFF', ...KEYS, ...(r.endsWith('ALL') ? ['ALL'] : [])] };
  if (r === 'L63~R63') return { steps: 126, text: (i) => (i === 63 ? 'C' : i < 63 ? `L${63 - i}` : `R${i - 63}`) };
  if (r === '0.00~354.38 dg') return { steps: 63, text: (i) => `${(i * 5.625).toFixed(2)} dg` };
  const off = r.startsWith('OFF, '), m = /^([+-]?\d+(\.\d)?)(%?)~([+-]?\d+(?:\.\d)?)( ?[a-zA-Z%]+)?$/.exec(off ? r.slice(5) : r);
  if (m && (!m[2] || !m[5])) {
    const k = m[2] ? 10 : 1, lo = Math.round(Number(m[1]) * k), hi = Math.round(Number(m[4]) * k), plus = m[4][0] === '+', n = off ? 1 : 0;
    return { steps: hi - lo + n, text: (i) => (off && !i ? 'OFF' : `${k > 1 ? ((lo + i) / k).toFixed(1) : signed(lo + i - n, plus)}${m[5] ?? ''}`) };
  }
  if (!r.includes('~')) return { list: r.split(', ') };
  const unit = / ([a-zA-Z]+)( \(.*\))?(, \w+)?$/.exec(r)?.[1] ?? '', [a, b] = r.replace(/ \(.*\)/, '').split('~');
  const low = a.startsWith('Thru') ? 'Thru' : a, high = b.includes(', ') ? b.split(', ')[1] : b;
  return { ends: [/[a-zA-Z]/.test(low) || !unit ? low : `${low} ${unit}`, high], from: a.replace('Thru, ', 'Thru, then '), to: b.replace(', ', ', then ') };
}
const SPECS = RANGES.map((r) => { const s = spec(r); if (s.list) return { list: s.list, steps: s.list.length - 1, text: (i) => s.list[i] }; return s; });
/** The stored number is the value itself while a controller reaches every value (up to 127 steps), else the controller's own. */
const direct = (s) => !s.ends && s.steps <= 127;
/** The lowest controller value that gives value i, as the unit works it out: value = controller x steps / 127, cut to a whole number. */
export const toCC = (s, i) => (direct(s) ? Math.ceil((i * 127) / s.steps) : i);
export const textOf = (s, i) => (i < 0 ? '—' : s.ends ? (i === 0 ? `0: ${s.ends[0]}` : i === 127 ? `127: ${s.ends[1]}` : String(i)) : s.text(direct(s) ? i : Math.floor((i * s.steps) / 127)));
const topOf = (s) => (direct(s) ? s.steps : 127);
const partsOf = (t) => TYPES[t]?.[3] ?? [];

// ------------------------------------------------------------------ messages
const bits = (n) => [(n >> 7) & 127, n & 127];
const fn = (c, ...rest) => [0xf0, 0x43, 0x10 | c, 0x1e, 9, ...rest, 0xf7];
export const recall = (c, n) => fn(c, 0x10, 0x04, ...bits(n), 0, 0);
const store = (c, n) => fn(c, 0x10, 0x24, ...bits(n), 0, 0), titleMsg = (c, n, t) => fn(c, 0x10, 0x44, ...bits(n), ...t), clearMsg = (c, n) => fn(c, 0x10, 0x64, ...bits(n));
const protect = (c, n, v) => fn(c, 0x14, 0x04, ...bits(n), 0, v), colour = (c, n, v) => fn(c, 0x14, 0x64, ...bits(n), 0, v);
const key = (c, k) => fn(c, 0x11, k, 0, 0, 0, 0), freeze = (c, k, on) => fn(c, 0x12, k, 0, on ? 1 : 0, 0, 0);
const ask = (c, a, f, n) => [0xf0, 0x43, 0x30 | c, 0x1e, 9, a, f, ...bits(n), 0xf7];
export const request = (c, kind, n) => [0xf0, 0x43, 0x20 | c, 0x7e, ...TAG, kind.charCodeAt(0), ...bits(n), 0xf7];
const checksum = (b) => -b.reduce((a, x) => a + x, 0) & 127;
export function dump(c, kind, n, blocks) {
  return blocks.map((data, i) => { const body = [...TAG, kind.charCodeAt(0), ...bits(n), blocks.length - 1, i, ...data]; return [0xf0, 0x43, c, 0x7e, ...bits(body.length), ...body, checksum(body), 0xf7]; });
}
const FNS = { 0x1004: 'recall', 0x1024: 'store', 0x1044: 'title', 0x1064: 'clear', 0x1124: 'UNDO key', 0x1144: 'COMPARE key', 0x1200: 'freeze PLAY key', 0x1201: 'freeze RECORD key', 0x1404: 'protect', 0x1464: 'colour' };
export function parse(b) {
  const n = b?.length ?? 0;
  if (n < 9 || b[0] !== 0xf0 || b[1] !== 0x43 || b[n - 1] !== 0xf7) return null;
  const top = b[2] & 0x70, ch = b[2] & 15, two = (i) => (b[i] << 7) | b[i + 1];
  if (b[3] === 0x7e) {
    const at = top === 0 ? 6 : top === 0x20 ? 4 : 0;
    if (!at || TAG.some((x, i) => b[at + i] !== x)) return null;
    const what = String.fromCharCode(b[at + 8]); if (!'SEP'.includes(what)) return null;
    if (top) return n === 16 ? { kind: 'request', ch, what, n: two(13) } : null;
    if (n < 21) return null;
    const body = b.slice(6, n - 2);
    return { kind: 'dump', ch, what, n: two(15), total: b[17], block: b[18], data: Uint8Array.from(b.slice(19, n - 2)), ok: checksum(Array.from(body)) === b[n - 2] && two(4) === body.length };
  }
  if (b[3] !== 0x1e || b[4] !== 9) return null;
  if (top === 0x30) return { kind: 'ask', ch, what: FNS[(b[5] << 8) | b[6]] ?? 'other', n: two(7) };
  return top === 0x10 ? { kind: 'fn', ch, what: FNS[(b[5] << 8) | b[6]] ?? 'other', n: two(7), data: Uint8Array.from(b.slice(9, n - 1)) } : null;
}

// ------------------------------------------------------------------ a page's bytes
const allowed = (c) => c >= 0x20 && c <= 0x7a;
const shown = (c) => (c === 0x5c ? '¥' : String.fromCharCode(c));
const TITLE_CHARS = range(0x20, 0x7a).map(shown).join('');
export const titleOf = (d) => Array.from(d.subarray(O.title, O.title + TITLE), (c) => (allowed(c) ? shown(c) : ' ')).join('').trimEnd();
export function setTitle(d, text) { const t = [...String(text ?? '')].map((c) => (c === '¥' ? 0x5c : c.charCodeAt(0))).filter(allowed); for (let i = 0; i < TITLE; i++) d[O.title + i] = t[i] ?? 0x20; return d; }
const titleBytes = (d) => Array.from(d.subarray(O.title, O.title + TITLE), (c) => (allowed(c) ? c : 0x20));
export const typeOf = (d) => Math.min(d[O.type], NONE), typeName = (t) => TYPES[t]?.[0] ?? 'Not known';
export const numberOf = (d) => d[O.number];
const valueOf = (d, cc) => d[O.cc + cc] - 1, setValue = (d, cc, v) => { d[O.cc + cc] = v + 1; };
const blocksOf = (d) => { const end = O.raw + ((d[O.rawLen] << 8) | d[O.rawLen + 1]), out = []; for (let i = O.raw; i + 2 <= end;) { const n = (d[i] << 7) | d[i + 1]; out.push(Array.from(d.subarray(i + 2, i + 2 + n))); i += 2 + n; } return out; };
function setBlocks(d, blocks) {
  const flat = blocks.flatMap((b) => [...bits(b.length), ...b]);
  if (flat.length > RAW) throw new Error(`The program is longer than expected (${flat.length} bytes).`);
  d.fill(0, O.raw); d.set(flat, O.raw); d[O.rawLen] = flat.length >> 8; d[O.rawLen + 1] = flat.length & 255; return d;
}
const place = (n) => (n > 122 ? `USER ${n - 122}` : n > 97 ? `CLASSIC ${n - 97}` : `PRESET ${n}`);
const firstOf = (t) => PROGRAMS.findIndex(([, x]) => x === t) + 1;
const typeOfNumber = (n) => PROGRAMS[n - 1]?.[1] ?? known.get(n) ?? NONE;
/** Types chosen by hand for user programs, while the page is open: the unit does not tell them. */
const known = new Map();
/** Program n, nothing changed. */
export function blank(n = 1) { const d = new Uint8Array(SIZE); d[O.number] = n; d[O.type] = typeOfNumber(n); return setTitle(d, PROGRAMS[n - 1]?.[0] ?? ''); }
const nameOf = (d) => titleOf(d).trim() || typeName(typeOf(d));
const ccMessages = (c, d) => partsOf(typeOf(d)).filter(([cc]) => valueOf(d, cc) >= 0).map(([cc, , r]) => [0xb0 | c, cc, toCC(SPECS[r], Math.min(topOf(SPECS[r]), valueOf(d, cc)))]);
/** The program below the changes: as it was read, else the unit's own program, else the first preset of the type. */
function baseMessages(c, d) {
  const raw = blocksOf(d), n = numberOf(d), t = typeOf(d);
  if (raw.length) return dump(c, 'E', EDIT, raw);
  return [recall(c, n && (n >= USER || t === NONE || typeOfNumber(n) === t) ? n : firstOf(t) || 1)];
}
const whole = (c, d) => [...baseMessages(c, d), ...ccMessages(c, d)];
const storeMsgs = (c, n, d) => [...whole(c, d), store(c, n), titleMsg(c, n, titleBytes(d)), ...(d[O.colour] ? [colour(c, n, d[O.colour] - 1)] : [])];

// ------------------------------------------------------------------ the page
const HELP = [
  [/^REV TIME$/, 'Reverb time'], [/^(INI\.DLY|E\/R DLY)$/, 'Delay before the reverb or the reflections'], [/HI(\.RATIO)?$/, 'Decay of the high frequencies against the rest'], [/^LO\.RATIO$/, 'Decay of the low frequencies against the rest'],
  [/^DIFF\.$/, 'Spread of the reverb to the sides'], [/^DENSITY$/, 'Density of the reflections'], [/^(HPF)$/, 'Low cut of the effect; Thru: none'], [/^(LPF)$/, 'High cut of the effect; Thru: none'],
  [/^ROOMSIZE$/, 'Size of the room'], [/^LIVENESS$/, 'How slowly the reflections fade'], [/^ER NUM\.$/, 'Number of reflections'], [/^E\/R BAL\.$/, 'Reflections against reverb'], [/^(FB|F\.B)[. ]?G|FBG$/, 'Amount fed back; minus: phase turned round'],
  [/^FB\.DLY/, 'Delay of the feedback'], [/^(DELAY|L DLY|R DLY|[12] DLY|[LR]ch DLY)/, 'Delay time'], [/^LEVEL/, 'Level; minus: phase turned round'], [/^PAN/, 'Place between left and right'], [/FREQ\.?$|FRQ$/, 'Speed of the movement'],
  [/DEPTH$/, 'Depth of the movement'], [/DLY$/, 'Delay that is moved'], [/^WAVE$/, 'Shape of the movement'], [/^PHASE$/, 'Phase between left and right'], [/^LSH/, 'Low shelf of the equaliser'], [/^HSH/, 'High shelf of the equaliser'], [/^EQ/, 'Middle band of the equaliser'],
  [/^SYNC$/, 'Follow the tempo (TEMPO SOURCE on the unit)'], [/NOTE/, 'Note length while SYNC is on'], [/PITCH/, 'Shift in semitones'], [/FINE/, 'Fine shift in cents'], [/^MODE$/, 'Higher: more exact pitch, longer delay'], [/^BASE KEY$/, 'The note that gives no shift; other notes set PITCH. OFF: notes do nothing'],
  [/^SOURCE$/, 'What moves the effect'], [/^SENSE$/, 'How strongly it follows'], [/^OFFSET$/, 'Starting point'], [/^RESO/, 'Resonance'], [/^N\.GATE$/, 'Noise reduction'], [/^OUT LVL$/, 'Level after the balance'], [/^MIX BAL\.$/, 'Original sound (0 %) against effect sound (100 %)'],
  [/^(REV|DLY)\.BAL$/, 'Amount of the second effect'], [/^(REV|DLY)\//, 'Balance of the two effects'], [/^MIDI TRG$/, 'MIDI notes that trigger'],
];
const helpOf = (name, s) => {
  const x = HELP.find(([re]) => re.test(name))?.[1];
  return `${x ? `${name}: ${x}. ` : ''}${s.ends ? `0 is ${s.from}, 127 is ${s.to}. ` : ''}— leaves it as the unit has it`;
};
function cardOf(t, name) {
  if (/^(OUT LVL|MIX BAL\.|CEILING)$/.test(name)) return 'Output';
  if (/^(SYNC|NOTE.*|DLY\.NOTE|MOD\.NOTE)$/.test(name)) return 'Tempo';
  if (/^(HPF|LPF|LSH.*|HSH.*|EQ .*)$/.test(name)) return 'Filters';
  const m = /^(CMP|EXP|LIM)\./.exec(name); if (m) return { CMP: 'Compressor', EXP: 'Expander', LIM: 'Limiter' }[m[1]];
  const f = TYPES[t][0].startsWith('Freeze');
  if (f) return /^(REC|TR|INP|MIDI)/.test(name) ? 'Recording' : 'Playback';
  const b = /^(?:[A-Z. ]+ ([1-3LR])$|([12LR])(?:ch)? )/.exec(name); if (b && !/^FB\.G? [LR]$/.test(name) && ['Dual pitch', 'Pitch change B', 'Pitch change C', 'Multi filter'].includes(TYPES[t][0])) return TYPES[t][0] === 'Multi filter' ? `Filter ${b[1]}` : { L: 'Left', R: 'Right' }[b[1] ?? b[2]] ?? `Voice ${b[1] ?? b[2]}`;
  return 'Effect';
}
const isUser = (d) => numberOf(d) >= USER;
const COLOURS = ['Green', 'Yellow', 'Magenta', 'Cyan', 'White'];
const list = (names) => [[-1, 'Not known'], ...names.map((x, i) => [i, x])];
const stored = (name, off, names, make, help) => ({
  key: name, label: names.length > 2 ? 'Display colour' : 'Protect', group: 'Program', offset: off, get: (d) => d[off] - 1, set: (d, v) => { d[off] = v + 1; }, options: list(names), control: 'list', generator: false, help,
  dynamic: (d) => ({ hidden: !isUser(d) }), send: (v, ctx, d) => (v < 0 || !isUser(d) ? [] : [make(chOf(ctx), numberOf(d), v)]),
});
const params = [
  {
    key: 'type', label: 'Effect type', group: 'Program', offset: O.type, get: typeOf, set: (d, v) => { d[O.type] = v; }, options: [...TYPES.map(([n], i) => [i, n]), [NONE, 'Not known']], control: 'list', relayout: true, send: () => [],
    help: 'What kind of effect the program is. The unit does not tell it for user programs: choose it here to get its settings',
    after: (d, v) => { d.fill(0, O.cc + 1, O.number); if (isUser(d)) known.set(numberOf(d), v); },
  },
  stored('protect', O.protect, ['Off', 'On'], protect, 'On: the unit does not let the program be overwritten. Stored at once'),
  stored('colour', O.colour, COLOURS, colour, 'Colour of the unit\'s display with this program. Stored at once'),
];
for (const [t, T] of TYPES.entries()) {
  for (const [cc, name, r] of T[3]) {
    const s = SPECS[r], top = topOf(s);
    params.push({
      key: `t${t}_${cc}`, label: name, group: cardOf(t, name), offset: O.cc + cc, t, cc, get: (d) => Math.min(top, valueOf(d, cc)), set: (d, v) => setValue(d, cc, v), help: helpOf(name, s),
      ...(s.list ? { min: -1, max: top, options: [[-1, '—'], ...s.list.map((x, i) => [i, x])], control: 'list' } : { min: -1, max: top, format: (v) => textOf(s, v), ...(s.ends ? { parse: (x) => { const m = /^\s*(\d+)/.exec(x); return m ? Math.min(127, Number(m[1])) : /^\s*[—-]/.test(x) ? -1 : null; } } : {}) }),
      dynamic: (d) => (typeOf(d) === t ? {} : { hidden: true }), send: (v, ctx) => (v < 0 ? [] : [[0xb0 | chOf(ctx), cc, toCC(s, v)]]),
    });
  }
}
const freezeType = (d) => /^Freeze/.test(typeName(typeOf(d)));
/** RECORD and PLAY of a freeze effect: pressed as long as the button is held. */
function freezeKeys({ ctx, g, prev }) {
  if (prev) return prev;
  const btn = (label, k, title) => {
    let down = false;
    const go = (on) => { if (on === down) return; down = on; g?.client?.send(Uint8Array.from(freeze(chOf(ctx), k, on))); }, keyed = (e, on) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); go(on); } };
    return h('button.btn', { type: 'button', title, onpointerdown: () => go(true), onpointerup: () => go(false), onpointerleave: () => go(false), onpointercancel: () => go(false), onkeydown: (e) => keyed(e, true), onkeyup: (e) => keyed(e, false), onblur: () => go(false) }, label);
  };
  return h('div.row', btn('RECORD', 1, 'As the unit\'s RECORD with DEC, pressed while you hold this'), btn('PLAY', 0, 'As the unit\'s PLAY with DEC, pressed while you hold this'));
}

const reply = async (api, msg, ok, timeout = 2500) => { const r = await api.g.client.request(Uint8Array.from(msg), { match: (_x, raw) => { const y = parse(raw); return !!y && ok(y); }, timeout }); return r.raw ?? r; };
const askDump = async (api, kind, n) => {
  const got = new Map();
  await reply(api, request(chOf(api.ctx), kind, n), (y) => { if (y.kind !== 'dump' || y.what !== kind || y.n !== n) return false; if (y.ok) got.set(y.block, y); return got.size === y.total + 1 || !y.ok; });
  const list0 = [...got.values()].sort((a, b) => a.block - b.block);
  if (!list0.length || list0.length !== list0[0].total + 1) throw new Error('The checksum of the reply does not match.');
  return list0.map((y) => Array.from(y.data));
};
const askFn = async (api, a, f, n) => parse(await reply(api, ask(chOf(api.ctx), a, f, n), (y) => y.kind === 'fn' && y.what === FNS[(a << 8) | f] && y.n === n)).data;
async function readProgram(api, n) {
  needsUnit(api, NAME, 'its programs');
  api.send([recall(chOf(api.ctx), n)]);
  const d = blank(n); setBlocks(d, await askDump(api, 'E', n - 1));
  const t = await askFn(api, 0x10, 0x44, n); setTitle(d, String.fromCharCode(...t.slice(0, TITLE)).replace(/\\/g, '¥'));
  if (n >= USER) { d[O.protect] = ((await askFn(api, 0x14, 0x04, n)).at(-1) & 1) + 1; d[O.colour] = Math.min(4, (await askFn(api, 0x14, 0x64, n)).at(-1)) + 1; }
  return d;
}
const numberAt = (bank, i) => [1, 98, USER][bank] + i;
/** A protected program takes no store: say so before anything goes out. */
async function beforeWrite(api, msgs) {
  const list0 = typeof msgs[0] === 'number' ? [msgs] : msgs, to = new Set();
  for (const m of list0) { const x = parse(m); if (x?.kind === 'fn' && ['store', 'title', 'clear', 'colour'].includes(x.what)) to.add(x.n); else if (x?.kind === 'dump' && x.what === 'E' && x.n !== EDIT) to.add(x.n + 1); }
  for (const n of to) {
    let on = 0; try { on = (await askFn(api, 0x14, 0x04, n)).at(-1) & 1; } catch (e) { if (e?.cancelled) throw e; api.toast?.('The SPX2000 does not answer: nothing was written.', 'warn', 8000); return false; }
    if (on) { api.toast?.(`${place(n)} is protected on the unit: nothing was written. Set Protect to Off first.`, 'warn', 9000); return false; }
  }
  return true;
}
const press = (label, k, title) => ({ label, title, sends: false, run: (api) => { api.send([key(chOf(api.ctx), k)]); } });
const effect = {
  key: 'effect', page: 'Effect', icon: '◆', label: 'Effect', size: SIZE, cols: 4, init: () => blank(1), params,
  layout: ['Program', 'Effect', 'Left', 'Right', 'Voice 1', 'Voice 2', 'Filter 1', 'Filter 2', 'Filter 3', 'Compressor', 'Expander', 'Limiter', 'Recording', 'Playback', 'Filters', 'Tempo', 'Output'].map((group) => ({ group })),
  groupInfo: { Recording: { draw: freezeKeys }, Tempo: { note: 'The tempo itself is set on the unit, or comes as MIDI clock.' } },
  nameField: { length: TITLE, get: titleOf, set: (d, t) => setTitle(d, t), chars: TITLE_CHARS, label: 'Title', help: 'Letters, digits and symbols. Store writes it' },
  note: (ctx) => { const d = ctx?.data?.effect; return d && typeOf(d) === NONE ? 'Edit a program from the list, or choose the effect type here: the unit does not tell what its edit buffer holds.' : 'The unit does not tell the values of a program: — is as the program has it, until you move the control.'; },
  warning: (ctx) => { const d = ctx?.data?.effect; return d && TYPES[typeOf(d)]?.[2] ? 'The manual\'s controller table is misprinted for this type. The controllers used here follow its sister types and are not proved.' : null; },
  name: nameOf, category: () => 'none', patchKinds: ['effect'],
  fetch: async (api) => {
    const now = api.ctx?.data?.effect, d = now?.length === SIZE && api.ctx?.loaded?.has?.('effect') ? Uint8Array.from(now) : blank(0);
    const raw = await askDump(api, 'E', EDIT); d.fill(0, O.cc + 1, O.number); return setBlocks(d, raw);
  },
  receive: (raw, d) => { const x = parse(raw); return x?.kind === 'fn' && x.what === 'recall' && x.n >= 1 && x.n <= LAST && x.n !== numberOf(d) ? blank(x.n) : null; },
  sendAll: { label: 'Send', title: 'Send the program and the changed settings to the unit\'s edit buffer', memory: false, build: (d, ctx) => whole(chOf(ctx), d) },
  actions: [
    press('COMPARE key', 0x44, 'Press COMPARE on the unit'),
    {
      label: 'Clear program', title: 'Remove this user program from the unit', danger: true, sends: false,
      disabled: (g) => (isUser(g.objectData?.effect ?? blank(1)) ? null : 'Only a user program can be cleared'),
      run: async (api) => {
        const n = numberOf(api.ctx.data.effect), msgs = [clearMsg(chOf(api.ctx), n)];
        if (n < USER || !(await api.confirm('Clear program', `Remove ${place(n)} "${titleOf(api.ctx.data.effect)}" from the unit? This cannot be put back unless you saved it.`, 'Clear')) || !(await beforeWrite(api, msgs))) return;
        api.send(msgs);
      },
    },
  ],
  slots: {
    label: 'Programs', banks: [[0, 'PRESET'], [1, 'CLASSIC'], [2, 'USER']], count: (b) => [97, 25, 99][b], slotLabel: (_b, i) => String(i + 1),
    names: (b) => (b === 2 ? null : PROGRAMS.slice(b ? 97 : 0, b ? 122 : 97).map(([n]) => n)),
    note: (b) => (b === 2 ? 'Edit recalls a program and reads it. Store writes the edit buffer of the unit.' : 'Edit recalls a program and reads it.'),
    writable: (b) => b === 2, name: nameOf,
    fetch: (api, b, i) => readProgram(api, numberAt(b, i)),
    fetchName: async (api, b, i) => (b === 2 ? String.fromCharCode(...(await askFn(api, 0x10, 0x44, numberAt(b, i))).slice(0, TITLE)).replace(/\\/g, '¥').trimEnd() : PROGRAMS[numberAt(b, i) - 1][0]),
    recall: (b, i, ctx) => [recall(chOf(ctx), numberAt(b, i))],
    store: (b, i, ctx, d) => { const n = numberAt(b, i); if (typeOf(d) !== NONE) known.set(n, typeOf(d)); return storeMsgs(chOf(ctx), n, d); },
  },
  toSyx: (d, ctx) => { const raw = blocksOf(d), n = numberOf(d); return [...(raw.length ? dump(chOf(ctx), 'E', EDIT, raw) : [recall(chOf(ctx), n || firstOf(typeOf(d)) || 1)]), ...(isUser(d) ? [titleMsg(chOf(ctx), n, titleBytes(d))] : [])].flat(); },
  fromSyx: (msgs) => programsIn(msgs)[0]?.data ?? null,
  toCommon, fromCommon,
};

/** The programs of a file: whole dumps with the title that goes with them. */
function programsIn(msgs) {
  const out = [], all = msgs.map((raw) => ({ raw, x: parse(raw) }));
  let got = [];
  for (const { raw, x } of all) {
    if (x?.kind !== 'dump' || x.what !== 'E' || !x.ok) continue;
    if (x.block === 0) got = [];
    got.push({ raw, x });
    if (got.length !== x.total + 1) continue;
    const n = x.n === EDIT ? all.find((y) => y.x?.kind === 'fn' && y.x.what === 'title')?.x.n ?? 0 : x.n + 1, d = blank(n), t = all.find((y) => y.x?.kind === 'fn' && y.x.what === 'title' && y.x.n === n);
    setBlocks(d, got.map((y) => Array.from(y.x.data))); if (t) d.set(t.x.data.slice(0, TITLE), O.title);
    out.push({ n, data: d, msgs: [...got.map((y) => y.raw), ...(t ? [t.raw] : [])] }); got = [];
  }
  return out;
}

// ------------------------------------------------------------------ translation
const KIND = (t) => { const n = typeName(t); return /reverb|REV-X/i.test(n) && !/^Delay/.test(n) ? 'reverb' : /delay|echo/i.test(n) && !/^Modulation|Flanger/.test(n) ? 'delay' : /flanger|phas|chorus|symphonic|tremolo|pan$|rotary|Modulation|Ring/i.test(n) ? 'modulation' : /dynamics/.test(n) ? 'dynamics' : null; };
const find = (t, re) => partsOf(t).find(([, n]) => re.test(n));
/** A changed value as a part of its range, or null: only what was moved here is known. */
const part = (d, re) => { const p = find(typeOf(d), re), v = p ? valueOf(d, p[0]) : -1; return v < 0 ? null : v / topOf(SPECS[p[2]]); };
function toCommon(d) {
  const t = typeOf(d), kind = KIND(t), effects = {}, mix = part(d, /^MIX BAL\.$/), depth = part(d, /^(PM )?DEPTH$/);
  if (kind) effects[kind] = { type: typeName(t), level: mix ?? 1, ...(kind === 'modulation' && depth !== null ? { depth } : {}) };
  const end = O.raw + ((d[O.rawLen] << 8) | d[O.rawLen + 1]), data = Array.from(d.slice(0, end));
  return { model: 1, kind: 'effect', name: nameOf(d), effects, extra: { family: ID, type: typeName(t), data, match: hashBytes(data) } };
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === ID && Array.isArray(x.data) && x.data.length >= O.raw && x.data.length <= SIZE) { const d = new Uint8Array(SIZE); d.set(x.data.map((y) => y & 255)); r.mapped.push('Program (exact)'); return { data: d, report: tidy(r) }; }
  const fx = c?.effects || {}, used = ['reverb', 'delay', 'modulation', 'chorus', 'dynamics'].find((k) => fx[k] && (fx[k].level ?? 1) > 0);
  if (!used) { r.dropped.push('No reverb, delay, modulation or dynamics in the source: the program keeps its effect'); const d = base?.length === SIZE ? Uint8Array.from(base) : blank(1); if (c?.name) setTitle(d, c.name); return { data: d, report: tidy(r) }; }
  const words = String(fx[used].type ?? '').toLowerCase(), kind = used === 'chorus' ? 'modulation' : used, usual = { reverb: 'Reverb', delay: 'Stereo delay', modulation: 'Chorus', dynamics: 'Multi-band dynamics' }[kind];
  const names = TYPES.map(([n, bank], i) => [n.toLowerCase(), bank, i]).filter(([, bank, i]) => bank === 'P' && KIND(i) === kind && !TYPES[i][2]);
  const t = (words && (names.find(([n]) => n === words) ?? names.find(([n]) => n.split(/[^a-z]+/).some((w) => w.length > 4 && !['reverb', 'delay', 'stereo'].includes(w) && words.includes(w))))?.[2]) ?? TYPES.findIndex(([n]) => n === usual);
  const d = blank(firstOf(t)); if (c?.name) setTitle(d, c.name);
  r.mapped.push(`${kind[0].toUpperCase()}${kind.slice(1)} as ${typeName(t)}`);
  const set = (re, v, what) => { const p = find(t, re); if (!p || !Number.isFinite(v)) return; setValue(d, p[0], Math.round(clamp(v, 0, 1) * topOf(SPECS[p[2]]))); r.mapped.push(what); };
  set(/^MIX BAL\.$/, fx[used].level ?? 1, 'Effect level'); if (kind === 'modulation') set(/^(PM )?DEPTH$/, fx[used].depth, 'Modulation depth');
  if ([fx[used].time, fx[used].ms, fx[used].seconds, fx[used].rate, fx[used].hz].some(Number.isFinite)) r.dropped.push('Times and speeds: the unit\'s manual does not give their steps, so set them by ear');
  for (const k of Object.keys(fx)) if (k !== used && !(k === 'chorus' && used === 'modulation')) r.dropped.push(`Effect ${k} (the unit has one effect at a time)`);
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode: what the manual says of the unit
/** The block of a demo program: our own layout (the real one is not printed), 88 bytes as 101 of seven bits. */
const demoBlock = (p) => Array.from({ length: 101 }, (_, i) => (i === 0 ? p.type : i < 32 ? p.cc[i] ?? 0 : 0));
export function simulate() {
  const u = { channel: 0, table: 0, now: 1, edit: null, programs: range(1, LAST).map((n) => ({ type: PROGRAMS[n - 1]?.[1] ?? firstDemo(n), cc: {}, title: PROGRAMS[n - 1]?.[0] ?? (n < 127 ? `DEMO ${n - 122}` : 'No data'), protect: 0, colour: n % 5 })), sent: [] };
  const copy = (p) => ({ ...p, cc: { ...p.cc } }), at = (n) => u.programs[n - 1]; u.edit = copy(at(1));
  const mine = (c) => !u.channel || c === u.channel - 1, c0 = () => (u.channel ? u.channel - 1 : 0), text = (s) => Array.from(s.padEnd(TITLE).slice(0, TITLE), (x) => x.charCodeAt(0));
  return {
    unit: u,
    handle(b) {
      u.sent.push(Array.from(b));
      if ((b[0] & 0xf0) === 0xb0) { if (mine(b[0] & 15) && b[1] >= 1 && b[1] <= 31) u.edit.cc[b[1]] = b[2]; return []; }
      const x = parse(b); if (!x || !mine(x.ch)) return [];
      const c = c0();
      if (x.kind === 'request') return x.what === 'E' ? (x.n === EDIT ? dump(c, 'E', EDIT, [demoBlock(u.edit)]) : at(x.n + 1) ? dump(c, 'E', x.n, [demoBlock(at(x.n + 1))]) : []) : x.n === EDIT ? dump(c, x.what, EDIT, [range(0, 63)]) : [];
      if (x.kind === 'dump') { if (!x.ok || x.what !== 'E') return []; const p = { type: x.data[0], cc: Object.fromEntries(range(1, 31).filter((i) => x.data[i]).map((i) => [i, x.data[i]])) }; if (x.n === EDIT) Object.assign(u.edit, p); else if (x.n >= 122 && x.n < LAST) Object.assign(at(x.n + 1), p); return []; }
      const p = at(x.n);
      if (x.kind === 'ask') return !p ? [] : x.what === 'title' ? [titleMsg(c, x.n, text(p.title))] : x.what === 'protect' ? [protect(c, x.n, p.protect)] : x.what === 'colour' ? [colour(c, x.n, p.colour)] : [];
      const back = Array.from(b); back[2] = 0x10 | c;
      if (x.what === 'recall' && p) { u.now = x.n; u.edit = copy(p); return [back]; }
      if (x.n < USER || !p) return x.what.endsWith('key') ? [back] : [];
      if (x.what === 'protect') p.protect = x.data[1]; else if (p.protect) return [];
      if (x.what === 'store') { u.programs[x.n - 1] = { ...copy(u.edit), protect: 0 }; u.now = x.n; } else if (x.what === 'title') p.title = String.fromCharCode(...x.data).trimEnd(); else if (x.what === 'clear') Object.assign(p, { cc: {}, title: 'No data' }); else if (x.what === 'colour') p.colour = x.data[1];
      return [back];
    },
  };
}
function firstDemo(n) { return [0, 5, 13, 11][(n - USER) % 4]; }

// ------------------------------------------------------------------ files
const DUMPS = { S: 'setup', P: 'program change tables' };
function describe(raw) {
  const x = parse(raw); if (!x) return null;
  const what = (k, n) => (k !== 'E' ? DUMPS[k] : n === EDIT ? 'edit buffer' : place(n + 1));
  if (x.kind === 'dump') return `SPX2000 ${what(x.what, x.n)}${x.total ? `, part ${x.block + 1} of ${x.total + 1}` : ''}${x.ok ? '' : ', bad checksum'}`;
  if (x.kind === 'request') return `SPX2000 request: ${what(x.what, x.n)}`;
  return `SPX2000 ${x.kind === 'ask' ? 'request: ' : ''}${x.what}${x.n && !x.what.endsWith('key') ? ` ${place(x.n)}` : ''}`;
}
function libraryItems(msgs) {
  const items = programsIn(msgs).map((p, i) => ({ key: `e${i}`, label: p.n ? place(p.n) : 'Edit buffer', name: titleOf(p.data) || (p.n ? place(p.n) : 'SPX2000 program'), object: 'effect', data: p.data, msgs: p.msgs }));
  for (const k of ['S', 'P']) { const m = msgs.filter((raw) => { const x = parse(raw); return x?.kind === 'dump' && x.what === k && x.ok; }); if (m.length) items.push({ key: k, label: DUMPS[k][0].toUpperCase() + DUMPS[k].slice(1), name: '', object: null, msgs: m }); }
  return items;
}
const rewriteOnSend = (raw, ctx) => { const x = parse(raw); if (!x || x.ch === chOf(ctx)) return null; const o = Uint8Array.from(raw); o[2] = (o[2] & 0x70) | chOf(ctx); return [o]; };
const skipOnSend = (raw) => { const x = parse(raw); return x?.kind === 'dump' && !x.ok ? 'message(s) with a wrong checksum' : x?.kind === 'dump' && x.what === 'E' && x.n < 122 ? 'PRESET and CLASSIC programs, which cannot be written' : x?.kind === 'fn' && x.what === 'clear' ? 'a message that clears a program' : null; };
/** The manual gives no times: these are our own guesses for a recall and for what is stored. */
const gapAfter = (b) => { const x = parse(b); return !x ? 0 : x.kind === 'fn' ? (['recall', 'store', 'clear'].includes(x.what) ? 300 : 50) : x.kind === 'dump' ? 100 : 10; };
const step = (kind, n, label, group, entry) => ({
  label, group, entry, seconds: 0.2, timeout: 3000, bytes: (ctx) => request(chOf(ctx), kind, n),
  expect: (got) => { const x = parse(got.at(-1)?.raw ?? got.at(-1)); return !!x && got.length > x.total; },
  accept: (raw) => { const x = parse(raw); return x?.kind === 'dump' && x.what === kind && x.n === n; },
});
const titleStep = (n) => ({ label: `Title of ${place(n)}`, group: 'the 99 user programs', entry: 'USER programs', seconds: 0.1, timeout: 3000, expect: 1, bytes: (ctx) => ask(chOf(ctx), 0x10, 0x44, n), accept: (raw) => { const x = parse(raw); return x?.kind === 'fn' && x.what === 'title' && x.n === n; } });

const RECEIVE = (what) => `UTILITY button until ${what} shows, then INC / DEC`;
export default {
  fromDocs: true,
  coverage: 'Recalls the 221 programs and changes the settings of the recalled effect by MIDI controllers (all effect types). Stores, names, protects and clears the user programs, with their display colour. Keeps and sends back whole programs, the setup and the program change tables. Made from the Owner\'s Manual; not checked with a unit.',
  deviceId: false, identity: false,
  unitSetup: [
    { name: 'MIDI OUT SETUP', value: 'OUT', where: RECEIVE('MIDI OUT SETUP'), need: 'reading over the MIDI cable.', required: true, more: 'At THRU the connector passes on what comes in and sends nothing of its own. USB does not need it.' },
    { name: 'MIDI PORT GENERAL', value: 'the connector you use: MIDI or USB', where: RECEIVE('MIDI PORT GENERAL'), need: 'everything this editor sends and reads.', required: true },
    { name: 'MIDI CHANNEL', value: 'the channel here, or OMNI', where: RECEIVE('MIDI CHANNEL'), need: 'everything this editor sends and reads.', required: true },
    { name: 'MIDI RECEIVE', value: 'ON for all five kinds', where: RECEIVE('MIDI RECEIVE'), need: 'settings (CTL CHANGE), reading (SYSEX BLKDMP) and programs (SYSEX PRMCHG).', required: true, more: 'The others are PGM CHANGE and NOTE ON/OFF, which plays the freeze and pitch effects.' },
  ],
  minGap: 10, gapAfter,
  requests: [{ label: 'Edit buffer', bytes: (ctx) => request(chOf(ctx), 'E', EDIT), timeout: 3000 }, { label: 'Setup', bytes: (ctx) => request(chOf(ctx), 'S', EDIT), timeout: 3000 }, { label: 'Program change tables', bytes: (ctx) => request(chOf(ctx), 'P', EDIT), timeout: 3000 }],
  fullDump: [
    ...range(USER, LAST).flatMap((n) => [step('E', n - 1, place(n), 'the 99 user programs', 'USER programs'), titleStep(n)]),
    step('S', EDIT, 'Setup', 'the setup', 'Setup and program change tables'), step('P', EDIT, 'Program change tables', 'the program change tables', 'Setup and program change tables'),
  ],
  isOwn: (raw) => !!parse(raw), recognise: (raw) => { const x = parse(raw); return x?.kind === 'dump' && x.ok; },
  describe, libraryItems, rewriteOnSend, skipOnSend, beforeWrite, simulate, objects: [effect],
  midiNotes: [
    'Controllers 1-31 set the parameters of the recalled effect (table on p. 95-96 of the manual). Controllers 0 and 32 choose the program change table A, B or C for the next program change.',
    'A program change recalls what the unit\'s own table gives. This editor recalls by number: F0 43 1n 1E 09 10 04 mh ml 00 00 F7 (1-97 PRESET, 98-122 CLASSIC, 123-221 USER).',
    'F0 43 2n 7E "LM  8D11" E mh ml F7 asks for a program (0-220) or the edit buffer (256); S and P (256) for the setup and the program change tables. What their bytes mean is not in the manual.',
    'Notes play a freeze effect, open REVERB & GATE and set the pitch of the effects with BASE KEY. MIDI clock sets the tempo when TEMPO SOURCE is MIDI CLOCK.',
    'On p. 96 the columns of Reverb→Chorus, Reverb+Flanger, Reverb→Flanger and Reverb+Symphonic repeat those of other effects. The controllers used here for these four types follow their sister types.',
  ],
};
export const _test = { SPECS, effect, params, blocksOf, setBlocks, ccMessages, storeMsgs, whole, toCommon, fromCommon, programsIn, beforeWrite, O, describe, libraryItems, known };
