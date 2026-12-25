// Roland SE-02 (operating system 1.11). Values and texts in roland-se02-data.js, the translator in roland-se02-translate.js,
// backup files in roland-se02-files.js; docs/devices/roland-se02.md.
//
// - RQ1 (11h) and DT1 (12h), model 00 00 00 44, device ID 10h only: the unit has no setting for it.
// - 05 00 is the patch being played, 06 00-7F the 128 USER patches; 10 00 and 11 00-7F the patterns; 20 00 and 21 00-0F the
//   songs; 00 00 the settings; 02 00 the version. The presets A-D have no address: they can be selected, not read.
// - One message holds a whole patch, pattern or song. The unit counts the bytes of a DT1 in eight bits: 256 and more wrap.
// - A value outside its range goes to the analog board as it is before the unit limits it: the editor sends none.
import { dt1, rq1, parseDt1, intToAddr, addrToInt, readBlock } from '../../core/midi/roland.js';
import { readParam, writeParam, byteLength } from '../../core/model/memmap.js';
import { pickFiles, downloadBlob, formDialog } from '../../core/ui/dom.js';
import { charRange } from '../generic/namefield.js';
import { programList } from '../generic/program-list.js';
import { A } from './roland-dt1-blocks.js';
import * as D from './roland-se02-data.js';
import { readBackup, writeBackup, fileKind, fileText } from './roland-se02-files.js';
import { se02Translator } from './roland-se02-translate.js';

const { upTo, three, G, P, S, NAME, NAME_LENGTH, STEPS, PARTS } = D, UNIT = 'SE-02';
const DEV = 0x10, MODEL = [0, 0, 0, 0x44];
const hex = (b) => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join(' '), adr = (n) => intToAddr(n, 4);
const data = (address, bytes) => dt1(MODEL, DEV, adr(address), Array.from(bytes)), request = (address, size) => rq1(MODEL, DEV, adr(address), size);
/** The memories: [object, address played, address stored, entries, bytes, label]. */
const AREAS = [['patch', A('05 00 00 00'), A('06 00 00 00'), 128, D.PATCH_SIZE, 'Patch'], ['pattern', A('10 00 00 00'), A('11 00 00 00'), 128, D.PATTERN_SIZE, 'Pattern'], ['song', A('20 00 00 00'), A('21 00 00 00'), PARTS, D.SONG_SIZE, 'Song']];
const areaOf = (object) => AREAS.find((x) => x[0] === object), PAGE = A('00 01 00 00');

function param([key, label, group, what, def, help, { min = 0, format, control, programs, ctl, cc, ...more } = {}], at, bytes, section) {
  const p = { key, label, group, ...(section ? { section } : {}), offset: at, ...(bytes > 1 ? { nibbles: bytes } : {}), min, max: what.options ? Math.max(...what.options.map(([v]) => v)) : what, default: def, help, ...(what.options ? { options: what.options, control: 'list' } : {}), ...(format ? { format } : {}), ...(control ? { control } : {}), ...(ctl ? { ctl } : {}), ...(cc ? { cc } : {}), ...more };
  if (min) p.bias = -min;
  return p;
}
const live = (base) => (p) => { p.send = (_v, _ctx, d) => data(base + p.offset, d.slice(p.offset, p.offset + byteLength(p))); return p; };
const init = (size, params, values = {}) => { const d = new Uint8Array(size); for (const p of params) writeParam(d, p, values[p.key] ?? p.default); return d; };

// ------------------------------------------------------------------ the patch
const PATCH_PARAMS = D.PATCH.map(([at, , key, label, group, what, def, help, more]) => param([key, label, group, what, def, help, more], at, 2, D.sectionOf(group))).map(live(areaOf('patch')[1]));
const nameAt = (n) => ({
  get: (d) => Array.from(d.slice(NAME + 16 * n, NAME + 16 * n + NAME_LENGTH), (c) => (c > 31 && c < 127 ? String.fromCharCode(c) : c ? ' ' : '')).join('').trimEnd(),
  set: (d, text) => { const t = String(text ?? '').slice(0, NAME_LENGTH); for (let i = 0; i < NAME_LENGTH; i++) d[NAME + 16 * n + i] = i < t.length ? t.charCodeAt(i) & 127 : 0; return d; },
});
const inRange = (p, v) => v >= p.min && v <= p.max;
/** A patch with every value inside its range (a file from elsewhere can have others). */
const limited = (d) => { for (const p of PATCH_PARAMS) { const v = readParam(d, p); if (!inRange(p, v)) writeParam(d, p, Math.max(p.min, Math.min(p.max, v))); } return d; };
const NAMES = [nameAt(0), nameAt(1)], nameOf = NAMES[0].get, setName = NAMES[0].set;
const nameFields = NAMES.map((n, k) => ({
  length: NAME_LENGTH, chars: charRange(32, 126), ...n, ...(k ? { label: 'Name 2' } : {}), help: k ? 'A second line of 16 characters. Most patches leave it empty.' : 'Letters, digits and punctuation. The display writes them with seven segments.',
  send: (d) => [data(areaOf('patch')[1] + NAME + 16 * k, d.slice(NAME + 16 * k, NAME + 16 * k + NAME_LENGTH))],
}));
const firstPatch = () => init(D.PATCH_SIZE, PATCH_PARAMS), initPatch = () => setName(init(D.PATCH_SIZE, PATCH_PARAMS, D.INIT), 'INIT PATCH');
/** A controller the unit sends for a knob or switch, as the unit itself turns 0-127 into the value. */
const BY_CC = new Map(PATCH_PARAMS.map((p) => [p.cc, p]));
export function ccValue(p, v) { const top = p.max === 255 ? 256 : p.max; return Math.min(p.max, p.min + Math.floor((Math.floor((v * (top - p.min) + p.min) * 2 / 127) + 1) / 2)); }

// ------------------------------------------------------------------ the pattern
/** The patch of a pattern or a part: numbers with names, hidden while no bank is chosen (bankOf(d) is not one of 0-4). */
function bankList(bankOf) {
  const l = programList({ object: 'patch', count: 128, label: three, bankOf });
  return { ...l, dynamic: (d, ctx) => { const b = bankOf(d); return b >= 0 && b <= 4 ? l.dynamic(d, ctx) : { hidden: true }; } };
}
const PTN_PARAMS = D.PATTERN.map(([at, bytes, , ...rest]) => { const p = param(rest, at, bytes); if (rest[6]?.programs) Object.assign(p, bankList((d) => d[3] - 1), { control: 'list' }); return p; });
const TARGET = new Map(D.CONTROLS.map((x) => [x[8].ctl, PATCH_PARAMS.find((p) => p.key === x[2])]));
const stepParams = upTo(STEPS).flatMap((i) => {
  const at = D.STEP_AT + 8 * i, target = (d) => TARGET.get(d[at + 5]), limit = (d) => target(d)?.max ?? 255;
  return D.STEP.map(([place, bytes, key, label, what, def, help, min = 0]) => {
    const p = param([`${key}${i + 1}`, `Step ${i + 1} ${label}`, key === 'prm' ? P.prm : P.steps, what, def, help, { min, ...(key === 'gate' ? { format: D.gateText } : {}) }], at + place, bytes);
    if (key === 'value') { // the text and the limit are those of the control the step moves
      p.dynamic = (d) => { const t = target(d); return { max: limit(d), format: (v) => (t ? (t.options?.find(([x]) => x === v)?.[1] ?? t.format?.(v) ?? String(v)) : String(v)) }; };
      p.set = (d, v) => { const n = Math.min(v, limit(d)); d[at + 6] = n >> 4; d[at + 7] = n & 15; }; p.get = (d) => (d[at + 6] & 15) << 4 | d[at + 7] & 15;
    }
    if (key === 'prm') { // a switch has few positions: the value is limited with it, and both go out together
      p.label = String(i + 1); p.get = (d) => d[at + 5]; p.set = (d, v) => { d[at + 5] = v; const n = Math.min((d[at + 6] & 15) << 4 | d[at + 7] & 15, limit(d)); d[at + 6] = n >> 4; d[at + 7] = n & 15; };
      p.send = (_v, _ctx, d) => data(areaOf('pattern')[1] + at + 5, d.slice(at + 5, at + 8));
    }
    return p;
  });
});
const PATTERN_PARAMS = [...PTN_PARAMS, ...stepParams].map((p) => (p.send ? p : live(areaOf('pattern')[1])(p)));
/** The steps that play, as the unit works them out from STEP LENGTH, FIRST and LAST: [first, last], from 0. */
export function stepsPlayed(d) {
  const [length, first, last] = [d[6], d[7], d[8]], lowOut = length < first, highOut = length < last;
  if (lowOut) return highOut ? [0, length] : [0, last]; if (highOut) return [first, length];
  return first > last ? [last, first] : [first, last];
}
const STEP_KEYS = new Map(PATTERN_PARAMS.map((p) => [p.key, p]));
function stepLanes({ data: now }) {
  const lane = (key, label, more) => { const steps = upTo(STEPS).map((i) => STEP_KEYS.get(`${key}${i + 1}`)); return { label, kind: 'bar', steps, min: steps[0].min, max: steps[0].max, zero: steps[0].min, hint: steps[0].help, ...more }; };
  const onOff = { height: 26, names: ['-', 'ON'] };
  return {
    length: STEPS, end: () => stepsPlayed(now())[1] + 1,
    lanes: [lane('on', 'NOTE', onOff), lane('note', 'Pitch', { input: 'note', zero: 0 }), lane('gate', 'GATE', { zero: 1 }), lane('glide', 'GLIDE', onOff), lane('prmOn', 'PRM', onOff), lane('value', 'PRM value')],
  };
}
const PATTERN_LAYOUT = [
  D.rows(P.play, ['tempo', 'scale', 'direction', 'shuffle'], ['length', 'first', 'last']), D.rows(P.patch, ['bank', 'patch']), D.rows(P.clock, ['destination', 'clock', 'keyTrigger']), { group: P.steps, wide: true },
  { ...D.rows(P.prm, { label: '1-8', keys: upTo(8).map((i) => `prm${i + 1}`) }, { label: '9-16', keys: upTo(8).map((i) => `prm${i + 9}`) }), wide: true },
];

// ------------------------------------------------------------------ the song
const none = [[0, '---'], ...upTo(128).map((i) => [i + 1, three(i)])];
const SONG_PARAMS = [...D.SONG.map(([at, bytes, , ...rest]) => param(rest, at, bytes)), ...upTo(PARTS).flatMap((i) => {
  const at = D.PART_AT + 8 * i, n = i + 1;
  return [
    param([`pattern${n}`, 'Pattern', S.parts, { options: none }, 0, 'The song ends at the first part without a pattern.'], at, 2),
    param([`bank${n}`, 'Patch bank', S.parts, { options: D.PART_BANKS }, 6, 'The bank of the patch the part plays. MANUAL: the knobs as they stand. no change: the patch stays.'], at + 2, 1),
    { ...param([`patch${n}`, 'Patch', S.parts, 127, 0, 'The patch the part plays.'], at + 3, 1), ...bankList((d) => d[at + 2] - 1), control: 'list' },
    param([`repeat${n}`, 'Repeat', S.parts, 100, 1, 'How often the pattern plays.', { min: 1, control: 'number', input: 'number' }], at + 4, 1),
  ];
})].map(live(areaOf('song')[1]));
for (const p of SONG_PARAMS) { // the unit keeps the bank only with a number, so the two go out together
  const at = p.offset; if (/^bank/.test(p.key)) { p.get = (d) => d[at]; p.set = (d, v) => { d[at] = v; if (!v || v === 6) d[at + 1] = 0; }; } // no bank, no number: as in the unit
  if (/^bank/.test(p.key)) p.send = (_v, _ctx, d) => data(areaOf('song')[1] + at, d.slice(at, at + 2)); if (/^patch/.test(p.key)) p.send = (_v, _ctx, d) => data(areaOf('song')[1] + at - 1, d.slice(at - 1, at + 1));
}
/** "No change" comes back as bank 5 and number 0, the code of the preset D 001. It is far more usual, so it is read as that. */
const songIn = (d) => { for (const i of upTo(PARTS)) { const at = D.PART_AT + 8 * i + 2; if (d[at] === 5 && d[at + 1] === 0) d[at] = 6; } return d; };
const SONG_LAYOUT = [D.rows(S.song, ['tempo', 'loop'], ['destination', 'clock', 'keyTrigger']), { ...D.rows(S.parts, ...upTo(PARTS).map((i) => ({ label: String(i + 1), keys: ['pattern', 'bank', 'patch', 'repeat'].map((k) => `${k}${i + 1}`) }))), wide: true }];

// ------------------------------------------------------------------ the settings
const SYSTEM_PARAMS = D.SYSTEM.map(([at, bytes, ...rest]) => param(rest, at, bytes)).map(live(0));

// ------------------------------------------------------------------ what a message is
const parse = (raw) => (raw?.[0] === 0xf0 && raw.length > 13 && raw.at(-1) === 0xf7 ? parseDt1(raw, MODEL) : null);
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((v, i) => raw[3 + i] === v), isRequest = (raw) => isOwn(raw) && raw[7] === 0x11;
const addressOf = (raw) => Array.from(raw.slice(8, 12));
/** Where an address is: {object, base, size, key, label, n (a stored entry)}. */
function place(addr) {
  const a = addrToInt(addr), base = a - a % PAGE, slot = addr[1];
  if (addr[0] === 0 && !slot) return a < D.SYSTEM_SIZE ? { object: 'system', base: 0, size: D.SYSTEM_SIZE, key: 'system', label: 'System settings' } : null;
  if (addr[0] === 2 && !slot) return a - base < 16 ? { object: 'info', base, size: 16, key: 'info', label: 'Version' } : null;
  for (const [object, played, stored, count, size, label] of AREAS) {
    if (a - base >= size) continue;
    if (base === played) return { object, base, size, key: object, label: `${label} in use` };
    if (addr[0] === stored / PAGE >> 7 && slot < count) return { object, base, size, key: `${object}${slot}`, n: slot, label: object === 'patch' ? `USER ${three(slot)}` : `${label} ${object === 'song' ? slot + 1 : three(slot)}` };
  }
  return null;
}
/** The addresses at which a value starts, in each object. */
const STARTS = Object.fromEntries([['patch', D.PATCH_SIZE, [...upTo(NAME / 2).map((i) => 2 * i), ...upTo(32).map((i) => NAME + i)]], ['pattern', 0, [0, ...upTo(13).map((i) => i + 3), ...upTo(128).filter((i) => i % 8 !== 7).map((i) => 16 + i)]], ['song', 0, [0, ...upTo(13).map((i) => i + 3), ...upTo(128).filter((i) => i % 8 !== 1).map((i) => 16 + i)]], ['system', 0, [...upTo(11), 12, 14, 15]], ['info', 0, [0, 4, ...upTo(8).map((i) => 8 + i)]]].map(([k, , list]) => [k, new Set(list)]));
const known = (addr) => { const w = place(addr); return w && STARTS[w.object].has(addrToInt(addr) - w.base) ? w : null; };
const skipOnSend = (raw) => {
  if (!isOwn(raw)) return null;
  const addr = addressOf(raw), w = known(addr);
  if (!w) return `messages to an address the ${UNIT} does not have`;
  if (isRequest(raw)) return null;
  const at = addrToInt(addr) - w.base, bytes = raw.slice(12, -2);
  if (at + bytes.length > w.size) return 'messages longer than their memory';
  if (w.object === 'info') return 'the version of the unit';
  // the patch being played: the analog board gets each value before the unit limits it
  return w.key === 'patch' && PATCH_PARAMS.some((p) => p.offset >= at && p.offset + 2 <= at + bytes.length && !inRange(p, readParam(bytes, { ...p, offset: p.offset - at }))) ? 'values out of range for the analog board' : null;
};
/** A song as the unit sent it says D 001 for "no change": sent back like that, every such part would select that preset. */
const rewriteOnSend = (raw) => {
  const x = parse(raw), w = x?.ok ? known(x.addr) : null, from = w ? addrToInt(x.addr) - w.base : 0;
  if (w?.object !== 'song') return null;
  const d = new Uint8Array(D.SONG_SIZE); d.set(x.data.slice(0, D.SONG_SIZE - from), from); songIn(d); const out = d.slice(from, from + x.data.length);
  return x.data.length > D.SONG_SIZE - from || out.every((v, i) => v === x.data[i]) ? null : [data(addrToInt(x.addr), out)];
};
const OBJECTS = {};
const describe = (raw) => {
  if (!isOwn(raw)) return null;
  const x = parse(raw), addr = addressOf(raw), w = place(addr), where = w ? w.label : `address ${hex(addr)}`;
  if (isRequest(raw)) return `${UNIT} request: ${where}`;
  if (!x) return `${UNIT} message`;
  const hit = OBJECTS[w?.object]?.params.find((p) => w.base + p.offset === addrToInt(addr) && byteLength(p) === x.data.length);
  return `${UNIT} ${where}${hit ? `: ${hit.group} ${hit.label} ${x.data.reduce((v, n) => v << 4 | n, 0) - (hit.bias || 0)}` : ''}${x.ok ? '' : ' (checksum error)'}`;
};
/** The bytes of a DT1 for the entry at `base`, into d. */
function put(d, base, x) { let hit = false; const a = addrToInt(x.addr) - base; x.data.forEach((v, i) => { if (a + i >= 0 && a + i < d.length) { d[a + i] = v; hit = true; } }); return hit; }
/** The first entry of a memory in a list of messages. */
function entryFrom(object, msgs, d) {
  let first = null;
  for (const raw of msgs) { const x = parse(raw), w = x?.ok ? place(x.addr) : null; if (w?.object !== object) continue; first ??= w; if (w.key === first.key) put(d, w.base, x); }
  return first ? (object === 'song' ? songIn(d) : object === 'patch' ? limited(d) : d) : null;
}
function libraryItems(msgs) {
  const items = new Map();
  for (const raw of msgs) {
    const x = parse(raw), w = (x?.ok && place(x.addr)) || { key: 'other', label: 'Other messages', object: null };
    if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object === 'info' ? null : w.object, name: '', msgs: [] });
    items.get(w.key).msgs.push(raw);
  }
  for (const item of items.values()) if (item.object === 'patch') item.name = nameOf(entryFrom('patch', item.msgs, firstPatch()));
  return [...items.values()];
}
const step = (label, entry, base, size) => ({ label, entry, group: entry, bytes: () => [request(base, size)], expect: 1, accept: (raw) => { const x = parse(raw); return !!x?.ok && addrToInt(x.addr) === base; } });
const fullDump = [
  ...AREAS.flatMap(([object, , stored, count, size, label]) => upTo(count).map((i) => step(`${object === 'patch' ? 'USER' : label} ${object === 'song' ? i + 1 : three(i)}`, object === 'patch' ? 'USER patches' : `${label}s`, stored + i * PAGE, size))),
  ...AREAS.map(([object, played, , , size, label]) => step(`${label} in use`, `${label} in use`, played, size)), step('System settings', 'System settings', 0, D.SYSTEM_SIZE),
];

// ------------------------------------------------------------------ the unit's side of the messages, for demo mode
function simulate() {
  const ONE = ['Soft', 'Wide', 'Slow', 'Glass', 'Warm', 'Deep', 'Bright', 'Hollow'], TWO = ['Bass', 'Lead', 'Brass', 'Pluck', 'Keys', 'Sweep', 'Drone', 'Sync'];
  const set = (params, d, k, v) => writeParam(d, params.find((p) => p.key === k), v);
  const patch = (i) => {
    const d = initPatch(), w = (k, v) => set(PATCH_PARAMS, d, k, v);
    w('wave1', i % 6); w('wave2', i * 5 % 6); w('wave3', i * 7 % 6); w('range1', 2 + i % 3); w('range2', 2 + i % 2); w('range3', 1 + i % 3); w('fine2', 124 + i % 9); w('fine3', 132 - i % 9); w('mix2', i * 29 % 220); w('mix3', i * 37 % 200); w('noise', i % 5 ? 0 : 40);
    w('cutoff', 50 + i * 23 % 190); w('reso', i * 19 % 170); w('contour', i * 41 % 256); w('fd', 60 + i * 7 % 150); w('fs', i * 43 % 256); w('ad', 60 + i * 11 % 150); w('lfoWave', i % 9); w('lfoOsc', i % 4 ? 0 : 20); w('delay', i % 3 ? 0 : 90); w('delayTime', i * 13 % 256); w('glideType', i % 4 === 2 ? 1 : 0);
    return setName(d, `${ONE[i & 7]} ${TWO[i >> 3 & 7]}`);
  };
  const pattern = (i) => { const d = init(D.PATTERN_SIZE, PATTERN_PARAMS), w = (k, v) => set(PATTERN_PARAMS, d, k, v); if (i < 32) { w('bank', 3); w('patch', i); w('tempo', 900 + 25 * i); upTo(STEPS).forEach((s) => { w(`on${s + 1}`, (s * (i + 3)) % 4 === 3 ? 0 : 1); w(`note${s + 1}`, 36 + [0, 0, 12, 3, 7, 0, 10, 12][(s + i) & 7]); w(`gate${s + 1}`, s % 4 === 1 ? 101 : 50); }); w('prmOn5', 1); w('prm5', 25); w('value5', 160); } return d; };
  const song = (i) => { const d = init(D.SONG_SIZE, SONG_PARAMS); if (i < 4) upTo(4 + i).forEach((k) => { set(SONG_PARAMS, d, `pattern${k + 1}`, 1 + (i * 4 + k) % 32); set(SONG_PARAMS, d, `repeat${k + 1}`, 1 + k % 4); }); return d; };
  const st = { patch: upTo(129).map((i) => patch(Math.max(0, i - 1))), pattern: upTo(129).map((i) => pattern(Math.max(0, i - 1))), song: upTo(PARTS + 1).map((i) => song(Math.max(0, i - 1))), system: init(D.SYSTEM_SIZE, SYSTEM_PARAMS), info: Uint8Array.from([0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), bank: 0 };
  const memory = (w) => (st[w.object].buffer ? st[w.object] : st[w.object][w.n === undefined ? 0 : w.n + 1]);
  return {
    state: st,
    /** The answers to one message: a list, empty when the unit says nothing. */
    handle(b) {
      const on = st.system[0] === 17 || (b[0] & 15) === st.system[0] - 1;
      if (b[0] < 0xf0 && !on) return [];
      if ((b[0] & 0xf0) === 0xb0) { if (b[1] === 0) st.bank = b[2]; else { const p = BY_CC.get(b[1]); if (p) writeParam(st.patch[0], p, ccValue(p, b[2])); } return []; }
      if ((b[0] & 0xf0) === 0xc0) { st.patch[0] = st.bank === 3 ? st.patch[b[1] + 1].slice() : setName(patch(17 * st.bank + b[1] + 5), `Preset ${D.BANK_NAMES[st.bank] ?? ''} ${three(b[1])}`); return []; }
      if (b[0] !== 0xf0) return null;
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return b[2] === DEV || b[2] === 0x7f ? [Uint8Array.from([0xf0, 0x7e, DEV, 6, 2, 0x41, 0x44, 3, 0, 0, 0, 3, 0, 0, 0xf7])] : [];
      const x = isOwn(b) && b[2] === DEV ? parseDt1(b, MODEL, 4, [0x11, 0x12]) : null, w = x?.ok ? known(x.addr) : null;
      if (!w) return [];
      const m = memory(w), at = addrToInt(x.addr) - w.base;
      if (isRequest(b)) {
        const out = Array.from(m.slice(at, at + addrToInt(x.data)));
        if (w.object === 'song') out.forEach((v, i) => { if (v === 6 && (at + i - D.PART_AT) % 8 === 2) out[i] = 5; });
        return [Uint8Array.from(dt1(MODEL, DEV, x.addr, out))];
      }
      if (w.object !== 'info') x.data.forEach((v, i) => { if (at + i < m.length) m[at + i] = v; });
      if (w.object === 'song') for (const i of upTo(PARTS)) { const k = D.PART_AT + 8 * i + 2; if (m[k] === 0 || m[k] === 6) m[k + 1] = 0; }
      return [];
    },
  };
}

// ------------------------------------------------------------------ the pages
const fetchArea = (object, tidyUp = (d) => d) => async (api, n) => { const [, played, stored, , size] = areaOf(object); return tidyUp(await readBlock(api.g.client, MODEL, DEV, adr(n === undefined ? played : stored + n * PAGE), size)); };
const readPatch = fetchArea('patch'), readPattern = fetchArea('pattern'), readSong = fetchArea('song', songIn);
const KINDS = {
  patch: { params: PATCH_PARAMS, first: firstPatch, names: NAMES, file: 'SE02_PATCH', count: 128, what: 'patch' },
  pattern: { params: PATTERN_PARAMS, first: () => init(D.PATTERN_SIZE, PATTERN_PARAMS), names: [], file: 'SE02_PTN', count: 128, what: 'pattern' },
  song: { params: SONG_PARAMS, first: () => init(D.SONG_SIZE, SONG_PARAMS), names: [], file: 'SE02_SONG', count: PARTS, what: 'song' },
};
function fileActions(object) {
  const kind = KINDS[object];
  return [
    { label: 'Open .PRM', title: 'A file from the backup of the unit', run: async (api) => {
      const [f] = await (api.pickFiles ?? pickFiles)('.prm', false) ?? []; if (!f) return;
      const text = fileText(new Uint8Array(await f.arrayBuffer()));
      if (fileKind(text) !== object) throw new Error(`"${f.name}" is not a ${kind.what} from a backup of the ${UNIT}.`);
      api.setData(readBackup(text, kind)); api.toast(`The ${kind.what} is on this page. Send it to the ${UNIT} to hear it.`, 'good', 4000);
    } },
    { label: 'Save .PRM', title: 'A file the unit can restore', run: async (api) => {
      const r = await (api.formDialog ?? formDialog)('Save a backup file', [{ key: 'n', label: 'Number', type: 'select', value: '1', options: upTo(kind.count).map((i) => ({ value: String(i + 1), label: String(i + 1) })) }], 'Save', `The unit puts the file in its memory for ${kind.what}s, under this number.`);
      if (r) (api.download ?? downloadBlob)(writeBackup(api.data, kind, object), `${kind.file}${r.n}.PRM`);
    } },
  ];
}
/** What the pages of a memory have in common. */
function memoryObject(object, read, more) {
  const [, played, stored, count, size, label] = areaOf(object), kind = KINDS[object];
  return {
    key: object, page: label, label, size, params: kind.params, init: kind.first, cols: 3, autoLoad: true, fetch: (api) => read(api),
    receive: (raw, d) => { const x = parse(raw), w = x?.ok ? place(x.addr) : null; if (w?.key !== object) return null; const out = Uint8Array.from(d); return put(out, played, x) ? (object === 'song' ? songIn(out) : out) : null; },
    sendAll: { label: `Send to ${UNIT}`, title: 'Uses it without storing it', memory: false, build: (d) => [data(played, d)] },
    toSyx: (d) => Array.from(data(played, d)), fromSyx: (msgs) => entryFrom(object, msgs, kind.first()), actions: fileActions(object),
    slots: { label: `${label}s`, banks: [[0, `${label}s`]], count, slotLabel: (_b, i) => (object === 'song' ? String(i + 1) : three(i)), fetch: (api, _b, i) => read(api, i), store: (_b, i, _ctx, d) => [data(stored + i * PAGE, d)], writable: () => true, scannable: () => false, name: () => '' },
    ...more,
  };
}
const channelOf = (ctx) => (ctx?.channel ?? 0) & 15, USER = 3;
const patchSlots = {
  label: 'Patches', banks: [[USER, 'USER'], ...[0, 1, 2, 4].map((b) => [b, `Preset ${D.BANK_NAMES[b]}`])], count: 128, slotLabel: (_b, i) => three(i), name: nameOf, writable: (b) => b === USER, readable: (b) => b === USER,
  fetch: (api, _b, i) => readPatch(api, i),
  fetchName: async (api, _b, i) => { const d = firstPatch(); d.set(await readBlock(api.g.client, MODEL, DEV, adr(areaOf('patch')[2] + i * PAGE + NAME), 2 * NAME_LENGTH), NAME); return nameOf(d); },
  store: (_b, i, _ctx, d) => [data(areaOf('patch')[2] + i * PAGE, d)], recall: (b, i, ctx) => [[0xb0 | channelOf(ctx), 0, b], [0xc0 | channelOf(ctx), i]],
  note: (b) => (b === USER ? '' : 'The unit has no message to read a preset. Play it. Then Get from device puts it on this page.'),
};
const patchObject = memoryObject('patch', readPatch, {
  icon: '◆', init: initPatch, sections: D.SECTIONS, layout: D.PATCH_LAYOUT, groupInfo: D.PATCH_INFO, name: nameOf, nameField: nameFields, slots: patchSlots,
  generator: { exclude: [G.play, G.keys], parts: [G.osc1, G.osc2, G.osc3, G.osc, G.control, G.xmod, G.mixer, G.filter, G.fenv, G.aenv, G.trig, G.lfo, G.delay].map((g) => ({ key: g, label: g, groups: [g] })) },
  note: 'Every change is heard at once. With Send CC on (System page), the knobs of the unit move this page too, in steps of 2.',
  receive: (raw, d, ctx) => {
    if ((raw[0] & 0xf0) === 0xb0 && (raw[0] & 15) === channelOf(ctx)) { const p = BY_CC.get(raw[1]); if (!p || ccSame(p, readParam(d, p), raw[2])) return null; const out = Uint8Array.from(d); writeParam(out, p, ccValue(p, raw[2])); return out; }
    const x = parse(raw), w = x?.ok ? place(x.addr) : null, out = Uint8Array.from(d); return w?.key === 'patch' && put(out, w.base, x) ? out : null;
  },
  ...se02Translator(PATCH_PARAMS, { id: 'roland-se02', size: D.PATCH_SIZE, init: initPatch, nameOf, setName }),
});
/** Does the value already on the page belong to this controller value: then the finer one stays. */
const ccSame = (p, now, v) => ccValue(p, v) === now || (p.max === 255 && now >> 1 === v);
const patternObject = memoryObject('pattern', readPattern, { icon: '▦', layout: PATTERN_LAYOUT, groupInfo: {
  [P.steps]: { pattern: ({ data: d }) => stepLanes({ data: () => (typeof d === 'function' ? d() : d) }), note: 'NOTE and PRM switch the note and the moved control of a step on. Pitch: the MIDI note, 60 is C4. GATE: percent of the step, TIE at the top.' },
  [P.prm]: { note: 'The control each step moves while its PRM is on. The value is in the steps above.' },
}, namesFrom: ['patch'], generator: false, mainlib: false, note: 'This is the pattern in use. Changes play at once.', name: () => '' });
const songObject = memoryObject('song', readSong, { icon: '♫', layout: SONG_LAYOUT, groupInfo: { [S.parts]: { note: 'The song plays the parts from 1 on, and ends at the first part without a pattern.' } }, namesFrom: ['patch'], generator: false, mainlib: false, name: () => '' });
const systemObject = {
  key: 'system', page: 'System', icon: '☰', label: 'System settings', size: D.SYSTEM_SIZE, params: SYSTEM_PARAMS, init: () => init(D.SYSTEM_SIZE, SYSTEM_PARAMS), cols: 3, autoLoad: true, generator: false, mainlib: false, name: () => '',
  layout: [D.rows('MIDI', ['midiCh', 'sendCc', 'sendPc', 'thru'], ['sync', 'keyTrigger']), D.rows('Unit', ['chain', 'autoOff', 'saver']), D.rows('CV input', ['cvTune', 'cvFollow'])],
  fetch: (api) => readBlock(api.g.client, MODEL, DEV, adr(0), D.SYSTEM_SIZE), receive: (raw, d) => { const x = parse(raw), w = x?.ok ? place(x.addr) : null, out = Uint8Array.from(d); return w?.key === 'system' && put(out, 0, x) ? out : null; },
  sendAll: { label: `Send to ${UNIT}`, build: (d) => [data(0, d)] }, toSyx: (d) => Array.from(data(0, d)), fromSyx: (msgs) => entryFrom('system', msgs, init(D.SYSTEM_SIZE, SYSTEM_PARAMS)),
  note: `The settings of the System Setup ([EXIT] held at power on), with the words of the display. The channel here must be the one chosen for the ${UNIT} in this app.`,
};
for (const o of [patchObject, patternObject, songObject, systemObject]) OBJECTS[o.key] = o;

export default {
  simulate,
  coverage: 'Edits every value of a patch, a pattern, a song and the settings live. Reads and stores the 128 USER patches, 128 patterns and 16 songs. Presets: play only, the unit does not send them. Checked with its own OS 1.11 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: DEV },
  deviceId: false, identity: { family: [0x44, 3], model: [0, 0] }, // F0 7E 10 06 02 41 44 03 00 00 ...
  // the unit saves a stored entry to flash some time after the message; nothing in its operating system asks for a pause. The
  // pauses are chosen, not measured: flash saving does not run in the emulator
  gapAfter: (b) => (b[0] === 0xf0 ? (isOwn(b) && b[7] === 0x12 ? ([6, 0x11, 0x21].includes(b[8]) ? 60 : 5) : 5) : (b[0] & 0xf0) === 0xc0 ? 60 : 0),
  speedTest: { target: { object: 'patch', label: 'Patch in use' } },
  unitSetup: [
    { name: 'MIDI Ch', value: 'the channel chosen here', where: 'Hold [EXIT] at power on. Press [1], turn [VALUE], press [VALUE]', need: 'notes, Play and controllers from here.', more: 'The display shows C 1 to C 16. The first value is 1. The System page sets the channel too. Reading, editing and storing work on any channel.' },
    { name: 'Send CC', value: 'USb, or Nid for MIDI, as the cable here', where: 'Hold [EXIT] at power on. Press [5], turn [VALUE], press [VALUE]', need: 'the Patch page to follow the knobs of the unit.', more: 'The Owner\'s Manual names it CC Out. The System page can set it.' },
  ],
  recognise: (raw) => !!parse(raw)?.ok, isOwn, isRequest, describe, libraryItems, fullDump, skipOnSend, rewriteOnSend,
  files: [{
    kind: 'se02-prm', label: 'SE-02 backup file', accept: '.prm', ext: '.PRM',
    identify: (bytes) => { const t = fileText(bytes), k = fileKind(t); return k ? { name: k === 'patch' ? nameOf(readBackup(t, KINDS.patch)) : '', notes: `A ${k} from a backup of the unit` } : null; },
    patches: (bytes, name) => { const t = fileText(bytes), k = fileKind(t); if (!k) return []; const d = readBackup(t, KINDS[k]); return [{ object: k, name: (k === 'patch' && nameOf(d)) || name || areaOf(k)[5], data: d }]; },
    actions: [{ label: 'Open', title: 'On its page', run: async (api, e) => { const t = fileText(e.bytes), k = fileKind(t); api.g.setObjectData(k, readBackup(t, KINDS[k])); api.toast(`The ${k} is on the ${areaOf(k)[5]} page.`, 'good', 2500); } }],
  }],
  objects: [patchObject, patternObject, songObject, systemObject],
  midiNotes: [
    'Bank select MSB (controller 0) 0 A, 1 B, 2 C, 3 USER, 4 D, then program change 1-128.',
    'Every knob and switch of the panel has a controller. A controller has 0-127, so knobs move in steps of 2.',
    'Controllers 1 modulation, 7 volume, 64 hold, 120, 121 and 123, pitch bend and channel pressure.',
  ],
  _test: { MODEL, DEV, AREAS, place, known, parse, KINDS, nameOf, setName, firstPatch, initPatch, NAMES, stepParams, songIn, BY_CC, ccSame },
};
