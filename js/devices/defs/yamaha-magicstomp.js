// Yamaha Magicstomp and UB99 (guitar effects pedal, 2003; H8/300H), from its program 2.10 run in an emulator
// (tools/yamaha/magicstomp/board.mjs); no unit was connected. docs/devices/yamaha-magicstomp.md.
//
//   F0 43 7D 30 "UB99" <count, 2 x 7 bits> <address, 3 bytes> <data> <sum> F7     a block; count, address, data and sum add up to 0
//     30 00 00 / 30 10 00   start / end of all 99 patches      30 01 nn / 30 11 nn   start / end of patch nn
//     30 03 00 / 30 13 00   start / end of the current patch   20 00 00 / 20 01 00   its first 32 bytes / the other 127
//   F0 43 7D 40 "UB" <address, 3 bytes> <value, 1 or 2 bytes> F7                  one value of the current patch
//   F0 43 7D 50 "UB" 30 01 nn F7                                                  request: patch nn of the 99
// - The unit sends its patches only in order, 0 to 98: a request out of order, or none for 3 seconds, stops it with an error
//   that needs a key. It takes stored patches only as all 99. It never sends its current patch, and has no program change.
// - The effect type picks the meaning of the other bytes, so a new type goes as a whole patch.
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { blockChain } from './fx-blocks.js';
import { fxGenerator } from './fx-generator.js';
import { firmwarePresets, withFirmware } from './firmware-presets.js';
import * as P from './yamaha-magicstomp-params.js';

const { SIZE, SENT, EFFECT, ORDER, NONE, word7, setWord7, typeOf, nameIn, fit, start, readSlot } = P;
const UNIT = 'Magicstomp', FAMILY = 'yamaha-magicstomp', upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const COUNT = 99;
export const AT = { all: 0x300000, allEnd: 0x301000, patch: 0x300100, patchEnd: 0x301100, current: 0x300300, currentEnd: 0x301300, common: 0x200000, own: 0x200100 };

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, 0x43, 0x7d], TAG = [0x55, 0x42, 0x39, 0x39];
const addr = (a) => [(a >> 16) & 127, (a >> 8) & 127, a & 127];
export function block(at, data = []) {
  const p = [data.length >> 7, data.length & 127, ...addr(at), ...data];
  return Uint8Array.from([...HEAD, 0x30, ...TAG, ...p, -p.reduce((a, b) => a + b, 0) & 127, 0xf7]);
}
const halves = (d) => [block(AT.common, [...d.subarray(0, 32)]), block(AT.own, [...d.subarray(32, SENT)])];
/** A patch into the current patch: it plays, nothing is stored. */
export const currentPatch = (d) => [block(AT.current), ...halves(fit(d)), block(AT.currentEnd)];
export const storedPatch = (d, n) => [block(AT.patch + n), ...halves(fit(d)), block(AT.patchEnd + n)];
/** All 99 patches of a bank (99 x 160 bytes), with the messages that start and end the store. */
export const storeAll = (bank) => [block(AT.all), ...upTo(COUNT).flatMap((n) => storedPatch(patchOf(bank, n), n)), block(AT.allEnd)];
export const valueMessage = (at, data) => Uint8Array.from([...HEAD, 0x40, 0x55, 0x42, ...addr(at), ...data, 0xf7]);
export const requestPatch = (n) => Uint8Array.from([...HEAD, 0x50, 0x55, 0x42, 0x30, 0x01, n, 0xf7]);
export const isOwn = (b) => b?.[0] === 0xf0 && b[1] === 0x43 && b[2] === 0x7d;
/** A block whose sum is 0: the unit sends 80h there, a status byte (its own error), so the block can also come without its end. */
function mend(b) {
  if (!isOwn(b) || b[3] !== 0x30 || b.length < 13) return b;
  const n = 13 + word7(b, 8), rest = b.subarray(n);
  return b.length >= n && !(rest.length === 2 && rest[0] < 128) && rest.every((v) => v === 0x80 || v === 0xf7) ? Uint8Array.from([...b.subarray(0, n), 0, 0xf7]) : b;
}
export function parse(raw) {
  const b = mend(Uint8Array.from(raw ?? []));
  if (!isOwn(b) || b.at(-1) !== 0xf7 || b.subarray(1, -1).some((v) => v > 127)) return null;
  const at3 = (i) => (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
  if (b[3] === 0x30) {
    if (b.length < 15 || TAG.some((v, i) => b[4 + i] !== v)) return null;
    const p = b.subarray(8, -1), n = word7(p, 0);
    if (p.length !== n + 6 || p.reduce((x, y) => x + y, 0) & 127) return null;
    const at = at3(10), data = b.slice(13, 13 + n);
    if ((at === AT.common && n === 32) || (at === AT.own && n === SENT - 32)) return { kind: 'data', at, data };
    if (n) return null;
    if ([AT.all, AT.allEnd, AT.current, AT.currentEnd].includes(at)) return { kind: 'mark', at };
    for (const a of [AT.patch, AT.patchEnd]) if (at >= a && at < a + COUNT) return { kind: 'mark', at: a, n: at - a };
    return null;
  }
  if (b[4] !== 0x55 || b[5] !== 0x42) return null;
  if (b[3] === 0x50) return b.length === 10 && b[6] === 0x30 && b[7] === 1 && b[8] < COUNT ? { kind: 'request', n: b[8] } : null;
  if (b[3] !== 0x40 || b.length < 11 || b.length > 12) return null;
  const at = at3(6), data = b.slice(9, -1), o = at >= AT.own ? at - AT.own + 32 : at - AT.common, size = o < 8 || (o >= P.COMMON && o < P.OWN) ? 2 : 1;
  return o >= 0 && o < SENT && data.length === size && !(size === 2 && o & 1) && (at < AT.own ? o < 32 : true) ? { kind: 'value', o, data } : null;
}
/** Puts the patches of a list of messages together: [{n (null: the current patch), data, msgs}]. */
export function collect(msgs) {
  const out = []; let open = null;
  for (const raw of msgs) {
    const m = parse(raw); if (!m) continue;
    if (m.kind === 'mark') {
      if (m.at === AT.patch || m.at === AT.current) open = { n: m.n ?? null, data: new Uint8Array(SIZE), have: 0, msgs: [raw] };
      else if (open && (m.at === AT.patchEnd || m.at === AT.currentEnd)) { if (open.have === 3 && (m.n ?? null) === open.n) out.push({ n: open.n, data: open.data, msgs: [...open.msgs, raw] }); open = null; }
      else open = null;
    } else if (m.kind === 'data' && open) { const first = m.at === AT.common; open.data.set(m.data, first ? 0 : 32); open.have |= first ? 1 : 2; open.msgs.push(mend(Uint8Array.from(raw))); }
  }
  return out;
}
const patchOf = (bank, n) => Uint8Array.from(bank.subarray(n * SIZE, n * SIZE + SIZE));
/** The bank in a list of messages: all 99 patches, or null. */
export function bankOf(msgs) {
  const bank = new Uint8Array(COUNT * SIZE), have = new Set();
  for (const p of collect(msgs)) if (p.n !== null) { bank.set(p.data, p.n * SIZE); have.add(p.n); }
  return have.size === COUNT ? bank : null;
}

// ------------------------------------------------------------------ what this session knows of the unit
export const edit = { target: 0 }; // the place a store goes to
const states = new WeakMap(); // by the open device's objects: {known: the current patch as sent, bank: the 99 patches as read or sent, open, news}
export const stateOf = (ctx) => { const key = ctx?.data ?? ctx?.objectData ?? states; if (!states.has(key)) states.set(key, { known: null, bank: null, open: [], news: [] }); return states.get(key); };
/** What went out, whatever sent it: the current patch and the stored ones as the unit holds them after it. */
export function track(b, ctx) {
  const m = parse(b), s = stateOf(ctx); if (!m) return;
  if (m.kind === 'value') { if (s.known) { if (m.o < 2) s.known = null; else s.known.set(m.data, m.o); } return; }
  if (m.kind === 'request') return;
  if (m.kind === 'mark' && m.at === AT.all) { s.news = []; s.open = []; return; }
  if (m.kind === 'mark' && m.at === AT.allEnd) { const bank = bankOf(s.news); if (bank) { s.bank = bank; s.known = patchOf(bank, 0); } s.news = []; return; }
  if (m.kind === 'mark' && (m.at === AT.current || m.at === AT.patch)) s.open = [];
  s.open.push(Uint8Array.from(b));
  if (m.kind === 'mark' && m.at === AT.patchEnd) { s.news.push(...s.open); s.open = []; }
  if (m.kind === 'mark' && m.at === AT.currentEnd) { const [p] = collect(s.open); if (p) s.known = p.data; s.open = []; }
}
function opened(g) { g.offs.push(g.transport.on('traffic', (e) => { if (e.dir === 'out') track(e.data, g); })); }

/** The changed values one by one, or the whole patch when the unit has another effect (or another patch: unknown). */
function live(d, ctx) {
  const now = fit(d), was = stateOf(ctx).known;
  if (!was || typeOf(was) !== typeOf(now)) return currentPatch(now);
  const out = [];
  for (let o = 2; o < SENT; o++) {
    const wide = o < 8 || (o >= P.COMMON && o < P.OWN), n = wide ? 2 : 1;
    if (upTo(n).some((k) => now[o + k] !== was[o + k])) out.push(valueMessage(o < 32 ? AT.common + o : AT.own + o - 32, [...now.subarray(o, o + n)]));
    o += n - 1;
  }
  return out.length > 6 ? currentPatch(now) : out.length ? out : null;
}
/** ms after a message. The USB port takes it at once, but its bridge hands it to the unit at MIDI speed; the messages have fixed
 *  lengths, so the time for that is in these numbers. The unit queues what comes and works it off one by one (each writes to the
 *  display). The end of the current patch loads the effect; the end of a store erases the old 64 KB of its memory. */
const PAUSE = { value: 14, request: 0, [AT.common]: 35, [AT.own]: 66, [AT.currentEnd]: 305, [AT.allEnd]: 3005 };
export function gapAfter(b) { const m = parse(b); return m ? PAUSE[m.at ?? m.kind] ?? PAUSE[m.kind] ?? 25 : 0; }
/** Reads all 99 patches, in order and to the end, or the pedal stops with an error. */
async function readBank(api, onPatch) {
  const ctx = api.ctx ?? api.g.ctx, bank = new Uint8Array(COUNT * SIZE);
  for (const n of upTo(COUNT)) {
    const got = [];
    await api.g.client.request(requestPatch(n), {
      collect: (_m, raw) => { const m = parse(raw); if (!m || m.kind === 'request' || m.kind === 'value') return false; got.push(Uint8Array.from(raw)); return true; },
      complete: () => { const m = parse(got.at(-1)); return m.kind === 'mark' && m.at === AT.patchEnd && m.n === n; }, timeout: 4000,
    });
    const p = collect(got).find((x) => x.n === n); if (!p) throw new Error(`Patch ${n + 1} did not come whole. If the ${UNIT} shows an error, press a key on it and read again.`);
    bank.set(p.data, n * SIZE); onPatch?.(n, p.data);
  }
  stateOf(ctx).bank = bank;
  return bank;
}

// ------------------------------------------------------------------ the factory patches, from the user's firmware
/** The unit's memory from its update file: F0 7F 43 7D .. "UB99LFPg" <address> <hexadecimal digits> <sum> F7, one block after another. */
export function unpackUpdate(b) {
  const tag = [...'UB99LFPg'].map((c) => c.charCodeAt(0)), hex = (c) => (c >= 48 && c < 58 ? c - 48 : c >= 65 && c < 71 ? c - 55 : -1), out = [];
  for (let i = b.indexOf(0x55); i >= 0 && i < b.length - 20; i = b.indexOf(0x55, i + 1)) {
    if (tag.some((v, k) => b[i + k] !== v)) continue;
    const from = i + 12, end = b.indexOf(0xf7, from); if (end < 0) break;
    const digits = b.subarray(from, end - 1); if (digits.length & 1 || !digits.length || digits.some((c) => hex(c) < 0)) { i = end; continue; }
    for (let k = 0; k < digits.length; k += 2) out.push(hex(digits[k]) * 16 + hex(digits[k + 1]));
    i = end;
  }
  return out.length ? Uint8Array.from(out) : null;
}
// (the update holds a table of the same form just before: the start values of the 64 effects, in the order of their numbers)
const plausible = (b, at) => !upTo(20).every((n) => word7(b, at + n * SIZE) === n) && upTo(COUNT).every((n) => { const o = at + n * SIZE; return EFFECT[word7(b, o)] && b[o] < 128 && [2, 4, 6].every((k) => word7(b, o + k) <= NONE) && upTo(P.NAME_LEN).every((k) => b[o + P.NAME + k] >= 0x20 && b[o + P.NAME + k] < 0x7f) && upTo(SIZE).every((k) => b[o + k] < 128); });
export const firmware = firmwarePresets({
  id: FAMILY, unit: UNIT, what: 'factory patches', file: `the ${UNIT} update (a MIDI file, for example UB99MK2_v2.10.mid)`, size: COUNT * SIZE,
  find: (raw) => { const b = unpackUpdate(raw) ?? raw; for (let at = 0; at + COUNT * SIZE <= b.length; at += 0x4000) if (plausible(b, at)) return b.slice(at, at + COUNT * SIZE); return null; },
});
const factoryOf = (n) => { const t = firmware.whole(); return t ? fit(patchOf(t, n)) : null; };

// ------------------------------------------------------------------ the patch page
const KNOBS = ['Knob 1', 'Knob 2', 'Knob 3'];
const knobOptions = (d) => [[NONE, 'Off'], ...EFFECT[typeOf(d)].slots.map((x) => [x.s, x.group === 'Effect' || x.group === 'Output' ? x.label : `${x.group}: ${x.label}`])];
export const params = [
  { key: 'type', label: 'Effect', group: 'Patch', options: ORDER.map((t) => [t, EFFECT[t].name]), relayout: true, get: typeOf, set: (d, v) => { if (v !== typeOf(d)) d.set(start(v, nameIn(d))); }, help: 'A new effect starts with neutral values. The unit names it with 15 characters' },
  ...KNOBS.map((label, i) => ({
    key: `knob${i + 1}`, label, group: 'Patch', options: knobOptions(start(ORDER[0])), get: (d) => word7(d, 2 + 2 * i), set: (d, v) => setWord7(d, 2 + 2 * i, v),
    help: `The setting on control ${i + 1} of the pedal`, dynamic: (d) => ({ options: knobOptions(d) }),
  })),
  ...P.controls,
];
const LAYOUT = ['Patch', ...P.GROUPS].map((group) => ({ group }));
/** The parts of an effect. */
export const partsOf = (t) => [...new Set(EFFECT[t].slots.map((x) => x.group))].filter((g) => g !== 'Output').map((g) => (g === 'Effect' ? EFFECT[t].name.split(' -> ')[0] : g)).sort((a, b) => P.GROUPS.indexOf(a) - P.GROUPS.indexOf(b));
const drawn = (t) => { const l = partsOf(t), taps = l.filter((x) => x.startsWith('Tap ')).length; return taps ? [`${taps} taps`] : l; };
const nameField = { length: P.NAME_LEN, get: nameIn, set: (d, t) => { const x = Uint8Array.from(d); P.setName(x, t); return x; }, send: (d, ctx) => live(d, ctx), help: '12 characters: letters, digits and signs. The unit shows 11 of them while USB is connected' };
const bankNote = (ctx) => (stateOf(ctx).bank ? null : 'Read the patches first (Read names, about half a minute).');
const known = (n, ctx) => { const b = stateOf(ctx).bank; return b ? nameIn(patchOf(b, n)) : ctx?.names?.patch?.get(`0:${n}`) ?? null; };
const patchNumber = (n) => `U${String(n + 1).padStart(2, '0')}`;
function toCommon(data) {
  const d = fit(data), t = typeOf(d), e = EFFECT[t], groups = new Set(e.slots.map((x) => x.group)), fx = {}, name = nameIn(d) || e.name;
  const part = (...codes) => { for (const c of codes) { const x = P.slotOf(t, c); if (x) return P.valueOf(d, c) / x.max; } return undefined; };
  const num = (...codes) => { for (const c of codes) { const v = P.textOf(d, c); if (v !== null) { const n = parseFloat(v); return Number.isFinite(n) ? n : undefined; } } return undefined; };
  const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)), multi = t >= 55 && t <= 62;
  if (t === 9 || groups.has('Reverb') || groups.has('Early reflections') || (t >= 10 && t <= 12) || t === 52) {
    const type = t === 11 ? 'GATED' : t === 12 ? 'REVERSE' : t === 52 ? 'SPRING' : t === 9 ? P.textsOf(P.slotOf(9, 'TYPE').kind)[P.valueOf(d, 'TYPE')].toUpperCase() : t === 10 || groups.has('Early reflections') ? 'EARLY REFLECTIONS' : 'REVERB';
    if (!(t === 0 && !P.valueOf(d, 'RTYP')) && !((multi || t === 0) && !P.valueOf(d, 'RLVL'))) fx.reverb = clean({ type, seconds: t === 9 ? num('TIME') : num('RT'), preDelayMs: num('RIDL', 'IDLY'), level: part('RLVL', 'REV') ?? part('MIX') });
  }
  const tap = P.slotOf(t, 'DT1') && t !== 25;
  if ([13, 14, 15, 16, 17, 53].includes(t) || groups.has('Delay') || tap || (t === 0 && P.valueOf(d, 'ETYP') === 2)) {
    const ms = t === 0 || t === 53 ? undefined : multi ? num('DTFB') : num('TIME', 'DT.L', 'DT', 'DT1'), fb = P.textOf(d, multi ? 'D.FB' : P.slotOf(t, 'FB.L') ? 'FB.L' : P.slotOf(t, 'FB1') ? 'FB1' : 'FB');
    if (!(multi && !P.valueOf(d, 'DLVL'))) fx.delay = clean({ type: tap ? 'MULTI TAP' : t === 53 ? 'TAPE ECHO' : 'DELAY', ms, time: ms === undefined ? part('DT', 'SP/T') : ms / 2730, feedback: fb === null ? part('D/FB') : Math.abs(parseFloat(fb)) / (fb.endsWith('%') ? 100 : 10), level: multi ? part('DLVL') : part('LEVL', 'ELVL') ?? part('MIX') });
  }
  const mod = { 18: 'CHORUS', 20: 'CHORUS', 19: 'FLANGER', 48: 'FLANGER', 31: 'FLANGER', 21: 'PHASER', 49: 'PHASER', 50: 'PHASER', 32: 'PHASER', 23: 'TREMOLO', 22: 'AUTO PAN', 26: 'ROTARY', 33: 'CHORUS', 34: 'CHORUS', 35: 'FLANGER', 36: 'FLANGER', 37: 'CHORUS', 38: 'CHORUS', 39: 'AUTO PAN', 55: 'CHORUS', 59: 'CHORUS', 56: 'FLANGER', 60: 'FLANGER', 57: 'TREMOLO', 61: 'TREMOLO', 58: 'PHASER', 62: 'PHASER' }[t] ?? (t === 0 && P.valueOf(d, 'ETYP') === 1 ? 'CHORUS' : null);
  const level = part('CHLV', 'FLVL', 'FLLV', 'PHLV', 'TRDP');
  if (mod && !(multi && !level)) fx.modulation = clean({ type: mod, rate: part('CHSP', 'FLSP', 'TRSP', 'PHSP', 'FREQ', 'SPD', 'SP/T'), depth: part('CHDP', 'FLDP', 'TRDP', 'PHDP', 'DPTH', 'DPT', 'PMDP', 'D/FB'), level: multi ? level : part('MIX') });
  if ([47, 29, 8, 44, 63].includes(t) || multi) { const type = P.valueOf(d, t === 8 ? 'AMP' : 'TYPE'), x = P.slotOf(t, t === 8 ? 'AMP' : 'TYPE'); fx.distortion = clean({ type: P.textsOf(x.kind)[type].toUpperCase(), drive: part('GAIN', 'DRV'), tone: part('TONE'), level: part('MSTR') }); }
  if (t === 54) fx.compressor = clean({ type: 'COMPRESSOR', level: part('GAIN') });
  if (t === 51) fx.eq = { type: 'PARAMETRIC EQ' };
  if (t === 24 || t === 25) fx.pitch = clean({ type: 'PITCH', semitones: num('PIT', 'PIT1'), level: part('MIX') });
  return { model: 1, kind: 'effect', name, effects: fx, extra: { family: FAMILY, effect: e.name, data: Array.from(d), match: hashBytes(d) } };
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Patch (exact)'); return { data: fit(x.data), report: tidy(r) }; }
  const fx = c?.effects ?? {}, on = (e) => !!e && (e.level ?? 1) > 0, mod = [fx.modulation, fx.chorus, fx.flanger, fx.phaser].find(on), kind = mod ? `${mod.type ?? ''} ${mod === fx.flanger ? 'flanger' : mod === fx.phaser ? 'phaser' : ''}` : '';
  const flange = /flang/i.test(kind), phase = /phas/i.test(kind), trem = /trem/i.test(kind), pan = /pan/i.test(kind), rot = /rot/i.test(kind), rev = on(fx.reverb), dly = on(fx.delay), dist = on(fx.distortion), rt = String(fx.reverb?.type ?? '');
  const t = dist ? (phase ? 62 : flange ? 60 : trem ? 61 : mod || rev ? 59 : dly ? 59 : 47)
    : rev && mod ? (flange ? 35 : pan ? 39 : 33) : rev && dly ? 42 : rev ? (/gate/i.test(rt) ? 11 : /revers/i.test(rt) ? 12 : /spring/i.test(rt) ? 52 : /early/i.test(rt) ? 10 : 9)
      : dly ? (/tape/i.test(fx.delay.type ?? '') ? 53 : 13) : mod ? (flange ? 19 : phase ? 21 : trem ? 23 : pan ? 22 : rot ? 26 : 18) : on(fx.pitch) ? 24 : on(fx.compressor) ? 54 : on(fx.eq) ? 51 : null;
  if (t === null) { r.dropped.push('No effect of the source is in this unit: the patch keeps its effect'); return { data: fit(base?.length === SIZE ? base : start(18)), report: tidy(r) }; }
  const d = start(t, String(c?.name ?? '').trim() || EFFECT[t].name), multi = t >= 55 && t <= 62;
  const share = (f, what, ...codes) => { const code = codes.find((k) => P.slotOf(t, k)); if (!code || !Number.isFinite(f)) return; P.put(d, code, Math.max(0, Math.min(1, f)) * P.slotOf(t, code).max); if (what) r.approximated.push(what); };
  const near = (n, what, ...codes) => {
    const code = codes.find((k) => P.slotOf(t, k)); if (!code || !Number.isFinite(n)) return;
    const s = P.slotOf(t, code); let best = 0, gap = Infinity; for (let v = 0; v <= s.max; v++) { const g = Math.abs(parseFloat(P.unitText(s.kind, v)) - n); if (g < gap) { gap = g; best = v; } }
    P.put(d, code, best); r.approximated.push(what);
  };
  r.approximated.push(`Effect ${EFFECT[t].name}`);
  if (rev) {
    if (Number.isFinite(fx.reverb.seconds)) near(fx.reverb.seconds, 'Reverb time', ...(t === 9 ? ['TIME'] : ['RT'])); else if (fx.reverb.time !== undefined) share(fx.reverb.time * 0.6, 'Reverb time', ...(t === 9 ? ['TIME'] : ['RT']));
    if (t === 9) { const i = [/hall/i, /room|amb/i, /stage/i, /plate/i].findIndex((q) => q.test(rt)); if (i >= 0) P.put(d, 'TYPE', i); }
    if (fx.reverb.preDelayMs !== undefined) near(fx.reverb.preDelayMs, 'Initial delay', multi ? 'RIDL' : 'IDLY');
    share(fx.reverb.level ?? 0.5, 'Reverb level', ...(multi ? ['RLVL'] : t === 52 ? ['REV'] : ['MIX']));
  }
  if (dly) {
    if (dist && !multi) r.dropped.push('Delay'); else {
      near(fx.delay.ms ?? (fx.delay.time ?? 0.2) * 1500, 'Delay time', ...(multi || t === 42 ? ['DTFB'] : ['TIME']));
      if (t === 42) { near(fx.delay.ms ?? (fx.delay.time ?? 0.2) * 1500, 'Delay time', 'DT.L'); near(fx.delay.ms ?? (fx.delay.time ?? 0.2) * 1500, 'Delay time', 'DT.R'); }
      if (t === 53) share(fx.delay.feedback ?? 0.3, 'Delay feedback', 'FB'); else near(Math.round((fx.delay.feedback ?? 0.3) * 100), 'Delay feedback', multi ? 'D.FB' : 'FB');
      if (multi) share(fx.delay.level ?? 0.5, 'Delay level', 'DLVL'); else if (!rev) share(fx.delay.level ?? 0.5, 'Delay level', 'LEVL', 'MIX');
    }
  }
  if (mod) {
    share(mod.rate, 'Modulation speed', 'CHSP', 'FLSP', 'TRSP', 'PHSP', 'FREQ'); share(mod.depth, 'Modulation depth', 'CHDP', 'FLDP', 'TRDP', 'PHDP', 'DPTH', 'DPT', 'PMDP');
    if (multi) share(mod.level ?? 0.5, 'Modulation level', 'CHLV', 'FLVL', 'FLLV', 'PHLV'); else if (!rev) share(mod.level, 'Modulation level', 'MIX');
    if (dly && !multi) r.dropped.push('Delay: this effect has none');
  }
  if (dist) { share(fx.distortion.drive, 'Drive', 'GAIN'); share(fx.distortion.tone, 'Tone', 'TONE'); share(fx.distortion.level, 'Distortion level', 'MSTR'); const l = P.textsOf(P.slotOf(t, 'TYPE').kind), i = l.findIndex((q) => q.toUpperCase() === String(fx.distortion.type ?? '').toUpperCase()); if (i >= 0) P.put(d, 'TYPE', i); }
  if (t === 24) near(fx.pitch.semitones ?? 0, 'Pitch', 'PIT');
  for (const k of Object.keys(fx)) if (!['reverb', 'delay', 'chorus', 'modulation', 'flanger', 'phaser', 'distortion', 'pitch', 'compressor', 'eq'].includes(k)) r.dropped.push(`Effect ${k}`);
  return { data: fit(d), report: tidy(r) };
}

const storeText = (n, d, ctx) => `Store ${nameIn(d) || 'this patch'} as ${patchNumber(n)}${known(n, ctx) ? ` (now ${known(n, ctx)})` : ''}? The ${UNIT} takes stored patches only all together, so this writes all ${COUNT} user patches as read, with this one. It takes about half a minute. Keep the pedal connected and powered.`;
const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: SIZE, cols: 4, init: () => start(18), name: (d) => nameIn(d) || EFFECT[typeOf(d)].name, category: () => 'none', patchKinds: ['effect'], nameField,
  params, sections: [{ key: 'pages', label: 'Settings' }], layout: LAYOUT,
  sendParam: (_p, _v, d, ctx) => live(d, ctx),
  note: `The ${UNIT} cannot send the patch it plays. Press Send to put the patch of this page into it; after that, each change goes out at once. Select another patch on the pedal or turn its knobs, then press Send again. To keep the sound, press and hold STORE on the pedal, or use the Patches page.`,
  sendAll: { label: 'Send', title: 'Play this patch on the unit. Nothing is stored', memory: false, build: (d) => currentPatch(d) },
  generator: fxGenerator({ params, layout: LAYOUT, alg: 'type', exclude: ['knob1', 'knob2', 'knob3'], fix: fit, note: 'Play sends the result as the current patch. Nothing is stored.' }),
  galleries: [{ key: 'effects', page: 'Effects', icon: '▦', param: 'type', after: 'pages', note: 'The parts of each effect, in the order of the page, not of the signal.', label: (v) => EFFECT[v].name, draw: ({ value }) => blockChain(drawn(value)) }],
  slots: {
    label: 'Patches', banks: [[0, 'User U01-U99'], [1, 'Factory P01-P99']], count: () => COUNT, slotLabel: (b, i) => `${b ? 'P' : 'U'}${String(i + 1).padStart(2, '0')}`, name: nameIn,
    names: (b, ctx) => { if (b) return firmware.whole() ? upTo(COUNT).map((i) => nameIn(factoryOf(i))) : null; const k = ctx && stateOf(ctx).bank; return k ? upTo(COUNT).map((i) => nameIn(patchOf(k, i))) : null; },
    writable: (b, ctx) => b === 0 && (!ctx || !!stateOf(ctx).bank),
    cannotRead: (b) => (b && !firmware.own ? `The ${UNIT} does not send its factory patches. Click Load from firmware to open them.` : null),
    note: (b, ctx) => (b ? 'The factory patches, from your firmware file.' : `${bankNote(ctx) ? `${bankNote(ctx)} ` : ''}Do not touch the pedal while it sends. Store writes all ${COUNT} user patches.`),
    recall: (b, i, ctx) => { const k = b ? factoryOf(i) : stateOf(ctx).bank && patchOf(stateOf(ctx).bank, i); return k ? currentPatch(k) : []; },
    fetch: async (api, b, i) => {
      if (b) { const d = factoryOf(i); if (!d) throw new Error('Click Load from firmware first.'); return d; }
      edit.target = i; return fit(patchOf(stateOf(api.ctx).bank ?? await readBank(api), i));
    },
    scanBank: async (api, b, onName) => { if (b) { for (const i of upTo(COUNT)) { const d = factoryOf(i); if (d) onName(i, nameIn(d)); } } else await readBank(api, (i, d) => onName(i, nameIn(d))); },
    store: (_b, i, ctx, d) => { const k = stateOf(ctx).bank; if (!k) throw new Error(`${bankNote(ctx)} The ${UNIT} takes stored patches only all together.`); const x = Uint8Array.from(k); x.set(fit(d), i * SIZE); return storeAll(x); },
    storeQuestion: (_b, i, ctx, d) => storeText(i, d, ctx),
  },
  toSyx: (d) => currentPatch(d), fromSyx: (msgs) => { const [p] = collect(msgs); return p ? fit(p.data) : null; },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ demo mode: the unit as its program acts
export function simulate() {
  const st = { bank: new Uint8Array(COUNT * SIZE), current: null, on: true, next: 0, error: false, writing: false, news: [], open: [] };
  for (const n of upTo(COUNT)) st.bank.set(start(ORDER[n % ORDER.length]), n * SIZE);
  st.current = patchOf(st.bank, 0);
  return {
    state: st,
    handle(b) {
      const m = parse(b);
      if (!m || st.error) return [];
      if (m.kind === 'request') {
        if (m.n && m.n !== st.next) { st.error = true; return []; }
        st.next = m.n + 1 < COUNT ? m.n + 1 : 0;
        return storedPatch(patchOf(st.bank, m.n), m.n);
      }
      if (m.kind === 'value') { if (st.on) { if (m.o < 2) st.current = start(EFFECT[word7(m.data, 0)] ? word7(m.data, 0) : 0, nameIn(st.current)); else st.current.set(m.data, m.o); } return []; }
      if (m.kind === 'mark' && m.at === AT.all) { st.writing = true; st.news = []; } else if (m.kind === 'mark' && m.at === AT.allEnd) { const k = st.writing && bankOf(st.news); if (k) { st.bank = k; st.current = patchOf(k, 0); } else st.error = true; st.writing = false; } else {
        if (m.kind === 'mark' && (m.at === AT.patch || m.at === AT.current)) { st.open = []; if (m.at === AT.patch && !st.writing) st.error = true; }
        st.open.push(b);
        if (m.kind === 'mark' && m.at === AT.patchEnd) st.news.push(...st.open);
        if (m.kind === 'mark' && m.at === AT.currentEnd && st.on) { const [p] = collect(st.open); if (p) st.current = p.data; }
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ lists of messages
/** Why a message must not go to the unit, or null. */
export function neverSend(b) {
  if (b?.[0] === 0xf0 && b[1] === 0x7f && b[2] === 0x43 && b[3] === 0x7d) return `This is a part of a system update. Only the update file itself may go to the ${UNIT}.`;
  if (!isOwn(b)) return null;
  const m = b.subarray?.(1, -1).some((v) => v > 127) ? null : parse(b);
  if (!m) return b[3] >> 4 === 1 ? `This message writes straight into the ${UNIT}'s sound processor.` : b[3] >> 4 === 0 ? `This is a part of a system update.` : `This is not a whole message of the ${UNIT}.`;
  if (m.kind === 'data' && m.at === AT.common && !EFFECT[word7(m.data, 0)]) return `The ${UNIT} has no effect with this number.`;
  if (m.kind === 'value' && m.o < 2 && !EFFECT[word7(m.data, 0)]) return `The ${UNIT} has no effect with this number.`;
  return null;
}
/** Stored patches go only as all 99. One patch goes as the current patch; some go into the 99 as read, or not at all. */
export function tidySend(msgs, ctx) {
  const found = collect(msgs), stored = found.filter((p) => p.n !== null);
  if (!stored.length) return msgs;
  const rest = msgs.filter((m) => !['mark', 'data'].includes(parse(m)?.kind));
  const whole = bankOf(msgs); if (whole) return [...rest, ...storeAll(whole)];
  if (stored.length === 1) return [...rest, ...currentPatch(stored[0].data)];
  const k = stateOf(ctx).bank; if (!k) return rest;
  const x = Uint8Array.from(k); for (const p of stored) x.set(p.data, p.n * SIZE);
  return [...rest, ...storeAll(x)];
}
function sendQuestion(msgs) { return msgs.some((m) => { const p = parse(m); return p?.kind === 'mark' && p.at === AT.all; }) ? `This replaces all ${COUNT} user patches of the ${UNIT}. It takes about half a minute. Keep the pedal connected and powered. Go on?` : null; }
function describe(b) {
  if (!isOwn(b)) return null;
  const m = parse(b); if (!m) return `${UNIT} message that is not whole (never sent)`;
  if (m.kind === 'request') return `${UNIT} request for patch ${patchNumber(m.n)}`;
  if (m.kind === 'value') return `${UNIT} change of one value`;
  if (m.kind === 'data') return m.at === AT.common ? `${UNIT} patch data 1 of 2: ${nameIn(m.data) || 'no name'}` : `${UNIT} patch data 2 of 2`;
  return { [AT.all]: `${UNIT} start of all patches`, [AT.allEnd]: `${UNIT} end of all patches: store`, [AT.current]: `${UNIT} start of the current patch`, [AT.currentEnd]: `${UNIT} end of the current patch`, [AT.patch]: `${UNIT} start of patch ${patchNumber(m.n ?? 0)}`, [AT.patchEnd]: `${UNIT} end of patch ${patchNumber(m.n ?? 0)}` }[m.at];
}
const libraryItems = (msgs) => collect(msgs).map((p, i) => ({ key: `${i}p${p.n ?? 'c'}`, label: p.n === null ? 'Current patch' : patchNumber(p.n), name: nameIn(p.data), object: 'patch', data: fit(p.data), msgs: p.msgs }));

const def = {
  coverage: `Edits all settings of the 64 effects with the value texts that the ${UNIT} shows, the three knobs and the name; reads and writes the ${COUNT} user patches. The full names of the settings are ours: the unit shows four characters. Checked with the unit's own program 2.10 in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x43], model: 0x7d }, deviceId: false, identity: false, keyboard: false, minGap: 5, gapAfter,
  requests: [],
  fullDump: upTo(COUNT).map((n) => ({ label: `Patch ${patchNumber(n)}`, bytes: () => requestPatch(n), entry: 'User patches', timeout: 4000, quiet: 1500, seconds: 0.5, accept: (r) => { const m = parse(r); return m?.kind === 'mark' || m?.kind === 'data'; }, expect: (got) => { const m = got.length ? parse(got.at(-1)) : null; return m?.kind === 'mark' && m.at === AT.patchEnd && m.n === n; } })),
  unitSetup: [
    { name: 'Effect', value: 'ON', where: 'the ON/OFF switch', required: true, need: 'changes and Send. With the effect off the pedal ignores them.' },
    { name: 'Error messages', value: 'press any key', where: 'the display', when: 'if it shows an error', need: 'the pedal to answer again.', more: 'The pedal takes nothing until then. It shows MIDI ERROR or BULK ERROR when a read or a store stops half way.' },
  ],
  recognise: (raw) => { const m = parse(raw); return m?.kind === 'data' || m?.kind === 'mark'; }, isOwn, isRequest: (raw) => parse(raw)?.kind === 'request', describe, libraryItems, sendQuestion, tidySend, neverSend, skipOnSend: neverSend,
  simulate, opened,
  objects: [patch],
  midiNotes: [
    'F0 43 7D 30 "UB99" <count> <address> <data> <sum> F7: a block. A patch is two blocks (32 and 127 bytes) between a start and an end message.',
    'F0 43 7D 40 "UB" <address> <value> F7: one value of the current patch. F0 43 7D 50 "UB" 30 01 <patch> F7: request, in order from 0 to 98.',
    'The pedal has only USB. It takes no notes, controllers or program changes.',
  ],
};
export default withFirmware(def, firmware, ['patch']);
export const _test = { patch, live, factoryOf, knobOptions, drawn };
