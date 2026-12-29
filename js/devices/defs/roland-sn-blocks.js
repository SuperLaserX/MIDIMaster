// Objects made of the SysEx blocks of Roland's units of the JD-Xi generation. Their OS holds a descriptor for every byte of a block
// (roland-<unit>-fw.js, generated from the OS): this module turns those rows into parameters at their addresses, with the value texts
// of the OS, the parameters of the chosen effect type only, a bank and program picker, and the messages (DT1) that carry them.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { dt1, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';

export const NAME_HELP = 'Letters, digits, space and ASCII punctuation';
export const ZERO = 32768; // effect parameters: 32768 + value in four nibbles
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const nibbles = (v, n) => range(n, (i) => (v >> (4 * (n - 1 - i))) & 15);
const AMOUNT = /^[-+LR]?\d+(\.\d+)?R?( ?[a-zA-Z%]+)?$/;
/** A list with the value now in it, also when the unit holds one the list does not name. */
export const withNow = (options, now, text = (v) => String(v)) => (options.some(([v]) => v === now) ? options : [...options, [now, text(now)]]);

/** The control and texts of a look of the fw file; first: the shown value of a list's first text. */
export function lookOf(TEXTS, look, first) {
  if (look === 'n' || look === undefined) return {};
  if (look === '+') return { format: plus };
  if (typeof look === 'function') return { format: look };
  if (Array.isArray(look)) {
    const [kind, a, b] = look;
    if (kind === 'n') return { format: (v) => `${v} ${a}` };
    if (kind === '+') return { format: (v) => `${plus(v)} ${a}` };
    return { format: (v) => `${kind === '+d' && v > 0 ? '+' : ''}${(v / 10 ** a).toFixed(a)}${b ? ` ${b}` : ''}` };
  }
  const list = TEXTS[look];
  // amounts (levels, times, pans) are a text on a knob, choices are a list
  const amount = list.length > 40 || (list.length > 12 && list.filter((s) => AMOUNT.test(s)).length > list.length * 0.6);
  return amount ? { format: (v) => list[v - first] ?? String(v) } : { options: list.map((s, i) => [first + i, s]) };
}

/** Envelope graph of a card from its parameters' labels: {keys: {attack, decay, sustain, release}} (labels) or {times, levels}. */
export const adsr = (a, d, s, r) => (ps) => {
  const key = (label) => ps.find((p) => p.label === label)?.key;
  const k = [a, d, s, r].map(key);
  return k.some((x) => !x) ? false : { keys: { attack: k[0], decay: k[1], sustain: k[2], release: k[3] } };
};

/** A unit's tables with its Voice Reserve bytes (0-63, 64 = FULL), which some generated files hold without a name. at: {block: [first byte, how many]}. */
export const withVoiceReserve = (fw, at) => ({
  ...fw,
  BLOCKS: { ...fw.BLOCKS, ...Object.fromEntries(Object.entries(at).map(([block, [first, n]]) => [block, fw.BLOCKS[block].map((r) => (r[2] || r[0] < first || r[0] >= first + n ? r : [r[0], 1, `Voice Reserve ${r[0] - first + 1}`, 0, 64, r[5], 0, (v) => (v === 64 ? 'FULL' : String(v))]))])) },
});
const VOICE_HELP = 'Voices kept free for it when more than 128 play. All of them together: 64 at the most.';
export const isVoiceReserve = (p) => /^Voice Reserve \d+$/.test(p.plain);

/** The names the units' screens and manuals use for some of the OS's names. */
const onScreen = (name, label) => (name === 'FXM Depth' ? 'Wave Shape' : label === 'Dry Send Level' ? 'Output Level' : label);

/**
 * sysex: the model ID bytes; fw: {TEXTS, BLOCKS, FX} of the unit; cards: {block: (name) => [card, label] | undefined};
 * fxTypes: {kind: (block) => the type values this block offers, or undefined for all}.
 * screenNames: use onScreen (units whose manuals were compared).
 */
export function snBlocks({ sysex, fw, cards = {}, fxOffer = {}, screenNames = false }) {
  const { TEXTS, BLOCKS, FX } = fw;
  const sizeOf = (key) => BLOCKS[key].reduce((s, r) => s + r[1], 0);
  const typeOf = (kind, v) => FX[kind].find((t) => t.v === v);
  /** The bytes of all the parameter slots of an effect block with a type's first values. */
  const fxFirst = (kind, v, slots) => { const t = typeOf(kind, v); return range(slots, (i) => nibbles(ZERO + (t?.p.find((x) => x[0] === i)?.[4] ?? t?.h?.find((x) => x[0] === i)?.[1] ?? 0), 4)).flat(); };

  /**
   * blocks: [{fw, key, address, section, group?, raw?, fx?, named?, label?(l)}]; raw: kept as bytes without parameters (what the unit
   * holds but its panel does not use); fx: the effect kind of FX whose type picks the parameters; named: [[slot, name, min, max,
   * first, look]] for a block of numbered parameters. rebase(address): where the object being edited lies.
   */
  function build(blocks, rebase = (a) => a) {
    const params = [], parts = [], fixed = [];
    let offset = 0;
    for (const b of blocks) {
      const rows = BLOCKS[b.fw], size = sizeOf(b.fw);
      parts.push({ address: b.address, offset, size, fw: b.fw, section: b.section, key: b.key });
      const first = rows.find((r) => /Parameter 1$/.test(r[2] || ''));
      const slots = rows.filter((r) => / Parameter \d+$/.test(r[2] || '')).length;
      const typeOffset = offset + (rows.find((r) => / Type$/.test(r[2] || ''))?.[0] ?? 0); // the type's byte: the JD-XA has a switch before it
      rows.forEach((row, i) => {
        const [o, n, name, min, max, def, zero = 0, look, lcd, cc] = row;
        if (!name || b.raw) { fixed.push([offset + o, n, def]); return; }
        const card = cards[b.fw]?.(name, o);
        const p = {
          block: b.fw, index: i, key: `${b.key}_${o.toString(16)}`, section: b.section, offset: offset + o, address: b.address + o, plain: name,
          label: screenNames ? onScreen(name, card?.[1] ?? name) : card?.[1] ?? name, group: b.group ?? card?.[0] ?? 'Settings', min: min - zero, max: max - zero, default: def - zero,
          ...(zero ? { bias: zero } : {}), ...(n > 1 ? { nibbles: n } : {}),
        };
        const help = [lcd && lcd.toLowerCase() !== p.label.toLowerCase() ? `On the unit: ${lcd}` : '', cc ? `Also ${cc.replace('CC#', 'CC ').replace('RPN#', 'RPN ')} on the part's channel` : ''].filter(Boolean).join('. ');
        if (help) p.help = help;
        if (isVoiceReserve(p)) p.help = VOICE_HELP;
        if (look === 'c') Object.assign(p, { kind: 'char', hidden: true, group: 'Name' });
        else Object.assign(p, lookOf(TEXTS, look, p.min));
        const raw = { nibbles: p.nibbles, offset: p.offset, bias: p.bias };
        p.read = (d) => readParam(d, raw);
        p.send = (_v, ctx, d) => dt1(sysex, ctx.deviceId, intToAddr(rebase(p.address)), Array.from(d.slice(p.offset, p.offset + n)));
        const slot = / Parameter (\d+)$/.exec(name);
        if (b.fx && slot) { // only the chosen type's parameters show, under the type's names
          const k = Number(slot[1]) - 1;
          Object.assign(p, { bias: ZERO, min: -20000, max: 20000, default: 0, fxSlot: k, typeOffset, format: undefined, options: undefined });
          p.read = (d) => readParam(d, { nibbles: 4, offset: p.offset, bias: ZERO });
          p.dynamic = (d) => {
            const x = typeOf(b.fx, d[typeOffset])?.p.find((q) => q[0] === k);
            if (!x) return { hidden: true };
            const l = lookOf(TEXTS, x[5], x[2]);
            return { label: x[1], min: x[2], max: x[3], ...l, ...(l.options ? { options: withNow(l.options, p.read(d)) } : {}) };
          };
        } else if (b.fx && / Type$/.test(name)) {
          const offer = fxOffer[b.fx]?.(b) ?? FX[b.fx].map((t) => t.v);
          const all = FX[b.fx].map((t) => [t.v, t.lcd || t.name]);
          const at = offset + first[0], to = b.address + first[0];
          Object.assign(p, {
            min: 0, max: Math.max(...FX[b.fx].map((t) => t.v)), default: offer.includes(def - zero) ? def - zero : offer[0], fx: b.fx, relayout: true, format: undefined, typeOffset,
            options: all.filter(([v]) => offer.includes(v)), help: 'A new type starts with its own first values.',
            dynamic: (d) => ({ options: withNow(all.filter(([v]) => offer.includes(v)), d[typeOffset], (v) => all.find(([x]) => x === v)?.[1] ?? `Type ${v}`) }),
            // chosen on the page: the type's first values; from one sound to another (from): the sound's own
            after: (d, v) => { d.set(fxFirst(b.fx, v, slots), at); return null; },
            send: (v, ctx, d, from) => [
              dt1(sysex, ctx.deviceId, intToAddr(rebase(p.address)), [v]),
              dt1(sysex, ctx.deviceId, intToAddr(rebase(to)), from ? Array.from(d.slice(at, at + slots * 4)) : fxFirst(b.fx, v, slots)),
            ],
          });
          if (offer.length < 2) p.hidden = true; // one type only: the choice is inside its parameters
        } else if (b.fx && /Control Assign \d$/.test(name)) { // the OS's texts: OFF and the numbers of the type's parameters that can be controlled
          p.dynamic = (d) => { const max = typeOf(b.fx, d[typeOffset])?.assign ?? 0; return max ? { max, options: withNow([[0, 'OFF'], ...range(max, (j) => [j + 1, String(j + 1)])], p.read(d)) } : { hidden: true }; };
        } else if (b.fx && /Control \d (Source|Sens)$/.test(name)) {
          p.dynamic = (d) => (typeOf(b.fx, d[typeOffset])?.assign ? {} : { hidden: true });
        } else if (b.named && slot) {
          const x = b.named.find((q) => q[0] === Number(slot[1]) - 1);
          if (x) Object.assign(p, { label: x[1], plain: x[1], min: x[2], max: x[3], default: x[4], format: undefined, options: undefined }, lookOf(TEXTS, x[5], x[2]));
          else { fixed.push([offset + o, n, def]); return; }
        }
        if (b.label) p.label = b.label(p.label);
        params.push(p);
      });
      // the first values of the first effect type on offer
      if (b.fx && first) { const t = params.find((p) => p.fx === b.fx && p.typeOffset === typeOffset); fixed.push([offset + first[0], slots * 4, null, fxFirst(b.fx, t?.default ?? 0, slots)]); }
      offset += size;
    }
    return { size: offset, params, parts, fixed, rebase };
  }

  /** The first values of the OS for every byte, the reserved ones too. */
  function defaults(built) {
    const d = new Uint8Array(built.size);
    for (const [o, n, v, bytes] of built.fixed) d.set(bytes ?? (n > 1 ? nibbles(v, n) : [v]), o);
    for (const p of built.params) if (p.fxSlot === undefined && !p.picker) writeParam(d, { ...p, dynamic: undefined, options: undefined }, p.default);
    for (const p of built.params) if (p.picker) p.set(d, p.default);
    return d;
  }

  /** Three bytes MSB, LSB, program as a bank list and a program list: the unit loads the sound when they arrive, so all three go out. */
  function soundPicker(built, part, first, labels, { banks, programs }) {
    const at = part.offset + first;
    const row = (l) => built.params.find((p) => p.offset === at + l);
    const [m, l, pc] = [row(0), row(1), row(2)];
    const send = (_v, ctx, d) => dt1(sysex, ctx.deviceId, intToAddr(built.rebase(part.address + first)), Array.from(d.slice(at, at + 3)));
    Object.assign(m, {
      label: labels[0], min: 0, max: 0x3fff, default: m.default * 128 + l.default, relayout: true, send, picker: true, bank: true, help: undefined, format: undefined,
      get: (d) => d[at] * 128 + d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; },
      dynamic: (d, ctx) => ({ options: withNow(banks(ctx), d[at] * 128 + d[at + 1], (v) => `Bank ${v >> 7}/${v & 127}`) }),
    });
    Object.assign(pc, { label: labels[1], send, program: true, help: undefined, format: undefined, dynamic: (d, ctx) => ({ options: programs(d[at], d[at + 1], d[at + 2], ctx) }) });
    built.params.splice(built.params.indexOf(l), 1);
    return { at, address: part.address + first };
  }

  const whereIs = (built, base) => (part) => (base === undefined ? built.rebase(part.address) : base + part.address - built.parts[0].address);
  /** One DT1 for each block, as the unit sends them itself (its OS takes a whole block in one message). only: the blocks to send. */
  const writeParts = (built, d, dev, base, only) => built.parts.filter((p) => !only || only(p)).map((part) => dt1(sysex, dev, intToAddr(whereIs(built, base)(part)), Array.from(d.slice(part.offset, part.offset + part.size))));
  /** Lay a DT1 over an object's data; base: where the object lies in a file. */
  function lay(built, d, raw, base) {
    const p = parseDt1(raw, sysex);
    if (!p?.ok) return false;
    const a = addrToInt(p.addr);
    let hit = false;
    for (const part of built.parts) {
      const k = a - whereIs(built, base)(part);
      for (let i = Math.max(0, -k); i < p.data.length && k + i < part.size; i++) { d[part.offset + k + i] = p.data[i]; hit = true; }
    }
    return hit;
  }
  const nameFieldOf = (built, length, extra = {}) => ({
    ...byteName({ at: 0, length }), chars: charRange(32, 126), group: 'Name', help: NAME_HELP,
    send: (d, ctx, before) => paramChanges(built, built.params.filter((p) => p.group === 'Name' && p.offset < length).map((p) => p.key), d, ctx, before), ...extra,
  });
  /** Card order: the given ones first, then the rest as the unit stores them. */
  const cardOrder = (built, first) => [...new Set([...first, ...built.params.map((p) => p.group)])].filter((g) => g !== 'Name' && built.params.some((p) => p.group === g)).map((group) => ({ group }));

  return { sizeOf, build, defaults, soundPicker, writeParts, lay, nameFieldOf, cardOrder, fxFirst, typeOf };
}
