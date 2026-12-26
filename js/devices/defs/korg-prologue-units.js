// The user oscillators and effects in a prologue, by name. No manual of the unit names these requests; they were run in its own system
// program 2.10 (docs/devices/korg-prologue.md). They only read, and program changes are taken all the time.
//   19 module slot     is there something in a slot?   49 module slot, then 0 and the first 32 bytes of the unit, packed; nothing after the slot number: empty
//   1A module slot     the whole unit                  4A module slot, then 0 and size (4), check sum (4) and the unit, packed
// A unit starts with its module (2 bytes), what it was made for (4), who made it (8), its version (4: patch, minor, major) and its name (14). An oscillator
// then has the number of its parameters (4) and 16 bytes for each: lowest, highest, kind, name.
// 4A sent to a unit writes code that it then runs: korg-logue-units.js checks and asks first. 1B, 1D and 1E delete or swap: never sent.

import { unpack } from './korg-ms2000.js';

export const ASK = { slot: 0x19, unit: 0x1a }, ANSWER = { slot: 0x49, unit: 0x4a };
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i)), OSC = 4;
/** The kinds of user units: number of the module, slots, words. */
export const KINDS = { osc: { module: OSC, slots: 16, label: 'oscillators' }, mod: { module: 1, slots: 16, label: 'mod effects' }, delay: { module: 2, slots: 8, label: 'delays' }, reverb: { module: 3, slots: 8, label: 'reverbs' } };
const HEAD = 7, NAME = 18, COUNT = 32, PARAMS = 36, EACH = 16, MOST = 6;
const text = (b) => { const l = [...b], end = l.indexOf(0); return String.fromCharCode(...(end < 0 ? l : l.slice(0, end)).filter((c) => c > 31 && c < 127)).trim(); };
const s8 = (v) => (v > 127 ? v - 256 : v);

/** Percent from 0, percent around 0 (stored 100 higher), a number shown one higher: the unit's own three ways to show a parameter. */
const PERCENT = 0, SIGNED = 1, NUMBER = 2;
const SHOWN = { [PERCENT]: (v) => `${v}%`, [SIGNED]: (v) => `${v > 100 ? '+' : ''}${v - 100}%`, [NUMBER]: (v) => String(v + 1) };

/** An answer for this slot: null when it is another message, { empty }, or { data }. */
export function answerOf(raw, product, fn, module, slot) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x42 || raw[3] !== 0 || raw[4] !== 1 || raw[5] !== product || raw[6] !== fn || raw[HEAD] !== module || raw[HEAD + 1] !== slot || raw[raw.length - 1] !== 0xf7) return null;
  const body = Uint8Array.from(raw).subarray(HEAD + 3, -1);
  return body.length ? { data: Uint8Array.from(unpack(body)) } : { empty: true };
}
/** Name and version from the first bytes of a unit. */
export const headOf = (d) => ({ name: text(d.slice(NAME, NAME + 14)) || '(no name)', version: `${d[16]}.${d[15]}-${d[14]}` });
/** The parameters of an oscillator: { name, min, max, kind }, min and max as they are stored in a program. */
export function paramsOf(d) {
  return range(Math.min(MOST, d[COUNT]), (i) => {
    const b = d.slice(PARAMS + EACH * i, PARAMS + EACH * (i + 1)), kind = SHOWN[b[2]] ? b[2] : PERCENT, up = kind === SIGNED ? 100 : 0;
    const min = Math.min(200, Math.max(0, s8(b[0]) + up)), max = Math.min(200, Math.max(min, s8(b[1]) + up));
    return { name: text(b.slice(3)), min, max, kind };
  });
}

/** The units found, as the device settings keep them: { osc: { 0: { name, version, params } }, mod: {}, delay: {}, reverb: {} }; undefined before they were read. */
export const unitsOf = (ctx) => ctx?.settings?.logueUnits;
/** The entries of a list for the slots of a kind, the first with value `from`; the others stay. */
export function namedOptions(options, kind, from, ctx) {
  const all = unitsOf(ctx)?.[kind]; if (!all) return {};
  return { options: options.map(([v, l]) => (v < from ? [v, l] : [v, `${l}: ${all[v - from]?.name ?? 'empty'}`])) };
}
/** What parameter `i` of the oscillator in a slot is; {} when it is not known. */
export function namedParam(slot, i, ctx) {
  const unit = unitsOf(ctx)?.osc?.[slot]; if (!unit?.params) return {};
  const p = unit.params[i]; if (!p) return { hidden: true };
  const format = SHOWN[p.kind], back = (s) => { const v = Number.parseFloat(String(s)); return Number.isFinite(v) ? Math.min(p.max, Math.max(p.min, Math.round(v) + (p.kind === SIGNED ? 100 : p.kind === NUMBER ? -1 : 0))) : null; };
  return { label: p.name || `Param ${i + 1}`, min: p.min, max: p.max, format, parse: back };
}

/** Reads every slot. ask(api, bytes, match, timeout): the raw answer; params(unit): how the unit shows an oscillator's parameters. */
export async function readUnits(api, { ask, message, params = paramsOf }) {
  const found = {}, slots = Object.entries(KINDS).flatMap(([kind, k]) => range(k.slots, (slot) => ({ kind, slot, ...k })));
  for (const { kind, module, slot, label } of slots) {
    if (api.g.destroyed) return null;
    api.g.setBusy?.(1, `Reading the user ${label}: ${slot + 1}`);
    found[kind] ??= {};
    const head = await ask(api, message(ASK.slot, module, slot), ANSWER.slot, module, slot, 2500);
    if (head.empty || head.data.length < 32) continue;
    found[kind][slot] = headOf(head.data);
    if (module !== OSC) continue;
    const whole = await ask(api, message(ASK.unit, module, slot), ANSWER.unit, module, slot, 25000); // up to 37 KB
    if (whole.data?.length > 8 + PARAMS + EACH * MOST) found[kind][slot].params = params(whole.data.subarray(8));
  }
  return found;
}
