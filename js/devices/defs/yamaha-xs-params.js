// The parameters of the objects of the Yamaha MOX and the units after it as the editor shows them: switches out of their bytes, banks, programs,
// waves and arpeggios with names, effect settings by the chosen type, and what other settings hide (docs/devices/yamaha-mox6.md).
import { readValue, writeValue } from './yamaha-motif-format.js';
import { VOICE_CATEGORIES, PERFORMANCE_CATEGORIES, DESTINATIONS, LFO_DESTINATIONS, FILTERS, subOptions } from './yamaha-xs-show.js';
import { number3 } from './yamaha-motif-core.js';

const OFF_ON = [[0, 'off'], [1, 'on']], VOCODER = 3;
/** Where the settings of an effect start in its block: after the type (two bytes), the preset and a free byte. */
export const FIRST = 4;
const SLOT = { '01': 'rev', '02': 'cho', '03': 'ins', '04': 'ins', '05': 'voc', 11: 'mef', 21: 'mef' };
/** Which list of effect types a block uses, or undefined: 30 01 00, 40 01 00, 00 21 00 ...; the voice mode's own A/D insertions are 00 03 00 and 00 04 00. */
export const slotOf = (base) => (base === '000500' || !/^(00|30|36|40|46)..00$/.test(base) ? undefined : /^00(03|04|21)/.test(base) || base[0] !== '0' ? SLOT[base.slice(2, 4)] : undefined);
const countOf = (slot) => (slot === 'voc' ? 32 : 16);

/** The settings an effect type starts with, as the unit loads them when the type changes; "no effect" clears them. */
export function startEffect(effects, slot, d, at) {
  const code = readValue(d, at, 6), t = effects[slot].types.get(code);
  d[at + 2] = 0;
  for (let i = 0; i < countOf(slot); i++) writeValue(d, at + FIRST + 2 * i, 1, (code && t?.params.get(i)?.start) ?? (code && t?.rest.get(i)) ?? 0);
  return d;
}
/** The effect blocks of an object as the unit keeps them: a type it has, the settings of that type inside their range, the places
 * without a setting 0 (what a new type put there goes with the first dump). */
export function keepEffects(effects, F, key, d) {
  for (const b of F.KIND[key].blocks) {
    const slot = slotOf(b.base);
    if (!slot) continue;
    if (!effects[slot].types.has(readValue(d, b.at, 6))) { writeValue(d, b.at, 6, effects[slot].options[0][0]); startEffect(effects, slot, d, b.at); }
    const code = readValue(d, b.at, 6), t = effects[slot].types.get(code);
    if (!code) { d.fill(0, b.at + 2, b.at + FIRST + 2 * countOf(slot)); continue; }
    d[b.at + 2] = Math.min(d[b.at + 2], Math.max(0, t.presets.length - 1));
    for (let i = 0; i < countOf(slot); i++) { const p = t.params.get(i), at = b.at + FIRST + 2 * i, v = readValue(d, at, 1); writeValue(d, at, 1, p ? Math.max(p.min, Math.min(p.max, v)) : 0); }
  }
  return d;
}

/** The arpeggios of a unit: { names, table: [[first, last, category]], total, user: the first user number }. A button holds 0 (off), 1 ... or a user number. */
const USER_ARP = 8192;
function arpChoice(arps, p) {
  const groups = arps.table.map(([a, b, name], i) => [i + 1, name, a + 1, b + 1]), user = groups.length + 1, of = (v) => (v === 0 ? 0 : v >= USER_ARP ? user : groups.find(([, , a, b]) => v >= a && v <= b)?.[0] ?? 0);
  const own = p.max >= USER_ARP; // some have no user arpeggios
  const lists = new Map(), list = (g) => { if (!lists.has(g)) lists.set(g, g === user ? Array.from({ length: 256 }, (_, i) => [USER_ARP + i, `User ${number3(i)}`]) : Array.from({ length: groups[g - 1][3] - groups[g - 1][2] + 1 }, (_, i) => { const v = groups[g - 1][2] + i; return [v, `${String(v).padStart(4, '0')} ${arps.names[v - 1]}`]; })); return lists.get(g); };
  const get = (d) => readValue(d, p.offset, 1), start = (g) => (g === 0 ? 0 : g === user ? USER_ARP : groups[g - 1][2]);
  return [
    { ...p, key: `${p.key}c`, label: `${p.label} category`, min: 0, max: own ? user : user - 1, options: [[0, 'off'], ...groups.map(([i, name]) => [i, name]), ...(own ? [[user, 'User']] : [])], get: (d) => of(get(d)), set: (d, g) => { if (of(get(d)) !== g) writeValue(d, p.offset, 1, start(g)); } },
    { ...p, options: list(1), dynamic: (d) => { const g = of(get(d)); return g ? { hidden: false, options: list(g) } : { hidden: true }; } },
  ];
}

/** The parameters of object `key` of format F. spec: banks ([{ msb, lsb, label, object, bank, count }]), parts (names of the insertion switches), waves ([[number, text]]), arps; reach: { dest, lfoDest, drum }: the only destinations a unit has; single: one insertion effect; patterns: rhythm patterns [[number, text]]. */
export function xsParams({ F, effects, spec, key, view }) {
  const all = F.params(key, view), out = [], banks = spec.banks;
  const at = (base, off, i) => { const b = F.blockAt(key, base, i); return b ? b.at + off : -1; };
  const bankOf = (v) => banks.find((b) => (b.msb << 8 | b.lsb) === v), codes = (object) => banks.filter((b) => (object === 'performance') === (b.object === 'performance')).map((b) => [b.msb << 8 | b.lsb, b.label]);
  const programs = (v, ctx, extra) => {
    const b = bankOf(v), names = b && ctx?.names?.[b.object], list = Array.from({ length: b?.count ?? 128 }, (_, i) => { const n = names?.get?.(`${b.bank}:${i}`); return [i, n ? `${number3(i)} ${n}` : number3(i)]; });
    if (extra !== undefined && !list.some(([x]) => x === extra)) list.push([extra, number3(extra)]);
    return list;
  };
  /** The settings a controller or an LFO box reaches by the number of a setting: with the names of the chosen effect types. */
  const reach = (p, names, first) => (d) => ({ options: names.map((t, i) => {
    const n = i - first, only = spec.reach?.[first ? (key === 'drum' ? 'drum' : 'dest') : 'lfoDest'];
    if (only && !only.includes(i)) return [-1, t];
    if (key === 'drum' && (n > 66 || (n > 31 && n < 64))) return [-1, t]; // no vocoder, and no elements
    if (n < 0 || n > 63) return [i, t];
    const s = n < 16 ? '03' : n < 32 ? '04' : '05', block = `${b0(p).slice(0, 2)}${s}00`, k = n < 32 ? n % 16 : n - 32, row = effects[slotOf(block)].types.get(readValue(d, at(block, 0, 0), 6))?.params.get(k);
    return [i, row ? `${s === '05' ? 'Vocoder' : spec.single ? 'Insertion' : `Insertion ${s === '03' ? 'A' : 'B'}`}: ${row.label}` : spec.single ? t.replace(/^Insertion A/, 'Insertion') : t];
  }).filter(([i]) => i >= 0 && i <= p.max) });
  const knobs = ['knobUp', 'knobLow'].map((id, i) => [...F.text(id).options(0, 2), ...(spec.knobs?.[key] ? [[3, spec.knobs[key][i]]] : [])]);
  const b0 = (p) => p.block.base, HIDE = { hidden: true };
  const connect = key === 'voice' ? at('400000', 0x4d, 0) : key === 'drum' ? at('460000', 0x45, 0) : -1;
  for (const p of all) {
    const { block: b, off, extra } = p, own = (o) => b.at + o;
    // ------------------------------------------------ switches and halves of a byte
    if (extra.knobs) {
      const pair = (v, other, join) => join(v, v === 3 ? 3 : other === 3 ? 0 : other); // the levels take both rows
      out.push({ ...p, key: `${p.key}u`, label: 'Upper knob function', min: 0, max: knobs[0].length - 1, options: knobs[0], get: (d) => d[p.offset] & 15, set: (d, v) => { d[p.offset] = pair(v, d[p.offset] >> 4, (u, l) => l << 4 | u); } });
      out.push({ ...p, key: `${p.key}l`, label: 'Lower knob function', min: 0, max: knobs[1].length - 1, options: knobs[1], get: (d) => d[p.offset] >> 4, set: (d, v) => { d[p.offset] = pair(v, d[p.offset] & 15, (l, u) => l << 4 | u); } });
      continue;
    }
    if (extra.zone) out.push({ ...p, key: `${p.key}c`, label: 'MIDI channel', min: 0, max: 15, options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), get: (d) => d[p.offset] & 15, set: (d, v) => { d[p.offset] = (d[p.offset] & ~15) | v; } });
    const bits = extra.zone ? [[4, 'To the sounds'], [5, 'To MIDI']] : extra.bits === 'set' ? [0, 1, 2, 3, 4, 5].map((n) => [n, `Set ${n + 1}`, 'Controller sets']) : extra.bits === 'box' ? [0, 1, 2].map((n) => [n, `Box ${n + 1}`, 'Common LFO amount'])
      : extra.bits === 'parts' ? Array.from({ length: 28 }, (_, n) => [n, spec.parts(key, n)]).filter(([, t]) => t) : extra.bits;
    if (bits) {
      const read = (d) => readValue(d, p.offset, p.type);
      for (const [n, label, group] of bits) out.push({ ...p, key: `${p.key}_b${n}`, label, group: group ?? p.group, min: 0, max: 1, options: OFF_ON, control: 'switch', get: (d) => Math.floor(read(d) / 2 ** n) & 1, set: (d, v) => { const now = read(d), was = Math.floor(now / 2 ** n) & 1; if (v && !was && extra.bits === 'parts' && now.toString(2).replace(/0/g, '').length >= F.insertions) return; writeValue(d, p.offset, p.type, now + (v - was) * 2 ** n); } });
      continue;
    }
    // ------------------------------------------------ effects
    const slot = slotOf(b.base);
    if (slot && (off === 0 || extra.preset || extra.fx !== undefined)) {
      const type = (d) => effects[slot].types.get(readValue(d, b.at, 6)), here = slot === 'voc' ? (d) => d[connect] === VOCODER : () => true, gate = slot === 'voc' ? { dynamic: (d) => ({ hidden: !here(d) }) } : {};
      if (off === 0) out.push({ ...p, options: effects[slot].options, effectType: slot, ...gate, set: (d, v) => { if (readValue(d, p.offset, 6) === v) return; writeValue(d, p.offset, 6, v); startEffect(effects, slot, d, b.at); } });
      else if (extra.preset) out.push({ ...p, loads: true, options: [[0, '1']], help: 'The unit loads the settings of the preset; the page reads them again.', dynamic: (d) => { const l = here(d) ? type(d)?.presets ?? [] : []; return l.length ? { hidden: false, max: l.length - 1, options: l.map((t, i) => [i, `${i + 1} ${t}`]) } : HIDE; } });
      else out.push({ ...p, dynamic: (d) => { const row = here(d) && type(d)?.params.get(extra.fx); return row ? { hidden: false, label: row.label, min: row.min, max: row.max, options: row.options?.filter(([v]) => v >= row.min && v <= row.max), format: row.format, parse: row.parse } : HIDE; } });
      continue;
    }
    // ------------------------------------------------ sounds
    if (extra.sub) { const t = extra.sub === 'voice' ? VOICE_CATEGORIES : PERFORMANCE_CATEGORIES, main = own(0x18); out.push({ ...p, options: subOptions(t, 0), dynamic: (d) => { const l = subOptions(t, d[main]); return { options: l.some(([v]) => v === d[p.offset]) ? l : [...l, [d[p.offset], 'none']] }; } }); continue; }
    if (extra.wave && spec.userWaves) { const bank = out.findLast((x) => x.offset === p.offset - 1); bank.get = (d) => d[bank.offset]; bank.set = (d, v) => { d[bank.offset] = v; if (v) writeValue(d, p.offset, 1, Math.min(readValue(d, p.offset, 1), spec.userWaves.length)); }; /* the unit limits the wave too */ const user = (d) => d[p.offset - 1]; out.push({ ...p, options: spec.waves, input: 'number', dynamic: (d) => (user(d) ? { max: spec.userWaves.length, options: spec.userWaves } : { max: p.max, options: spec.waves }) }); continue; }
    if (extra.wave) { out.push({ ...p, options: spec.waves, input: 'number' }); continue; }
    if (extra.arp) { out.push(...arpChoice(spec.arps, p)); continue; }
    if (extra.pattern) { out.push({ ...p, options: spec.patterns, loads: true, help: 'The pattern brings its kit and its arpeggio to part 10; the page reads them again.' }); continue; }
    if (extra.start) { const list = (ctx) => Array.from({ length: p.max + 1 }, (_, i) => { const n = ctx?.names?.performance?.get?.(`${spec.performances[0][0]}:${i}`); return [i, n ? `${number3(i)} ${n}` : number3(i)]; }); out.push({ ...p, options: list(null), dynamic: (_d, ctx) => ({ options: list(ctx) }) }); continue; }
    if (extra.bank) {
      const master = b.base === '330000', get = (d) => d[p.offset] << 8 | d[p.offset + 1], options = codes('voice'), kind = (d) => (master ? d[own(0x19)] : 0);
      out.push({ ...p, size: 2, min: 0, max: 0x7f7f, options, get, set: (d, v) => { d[p.offset] = v >> 8; d[p.offset + 1] = v & 127; }, both: true, loads: /^3[17]0000$/.test(b.base),
        dynamic: (d) => { if (kind(d) > 1) return HIDE; const v = get(d), l = kind(d) ? codes('performance') : options; return { hidden: false, options: l.some(([x]) => x === v) ? l : [...l, [v, `Bank ${v >> 8} / ${v & 127}`]] }; } });
      continue;
    }
    if (extra.program) {
      const master = b.base === '330000';
      out.push({ ...p, loads: /^3[17]0000$/.test(b.base), options: programs(null), dynamic: (d, ctx) => (master && d[own(0x19)] > 1 ? { options: Array.from({ length: 64 }, (_, i) => [i, `${d[own(0x19)] === 2 ? 'Pattern' : 'Song'} ${String(i + 1).padStart(2, '0')}`]) } : { options: programs(d[p.offset - 2] << 8 | d[p.offset - 1], ctx, d[p.offset]) }) });
      continue;
    }
    if (b.base === '330000' && off === 0x19) { out.push({ ...p, set: (d, v) => { if (d[p.offset] === v) return; d[p.offset] = v; d[own(0x1c)] = 0; if (v < 2) { d[own(0x1a)] = 63; d[own(0x1b)] = v ? 64 : 0; } }, get: (d) => d[p.offset] }); continue; }
    if (extra.dest) { out.push({ ...p, options: DESTINATIONS.map((t, i) => [i, t]).filter(([i]) => i <= p.max && (spec.reach?.[key === 'drum' ? 'drum' : 'dest'].includes(i) ?? true) && (key !== 'drum' || i < 33 || (i > 64 && i < 68))), dynamic: reach(p, DESTINATIONS, 1) }); continue; }
    if (extra.lfoDest) { out.push({ ...p, options: LFO_DESTINATIONS.map((t, i) => [i, t]).filter(([i]) => spec.reach?.lfoDest.includes(i) ?? true), dynamic: reach(p, LFO_DESTINATIONS, 0) }); continue; }
    if (/^Break point/.test(p.label)) { const n = Number(p.label.at(-1)); out.push({ ...p, dynamic: (d) => ({ min: n > 1 ? d[p.offset - 1] + 1 : 0, max: n < 4 ? d[p.offset + 1] - 1 : 127 }) }); continue; }
    if (b.base === '006000' || b.base === '007000' || b.base === '005000') { out.push(p); continue; }
    if (b.base === '380000' && off === 0 && spec.arpParts) { // so many parts play an arpeggio at once
      const all16 = F.KIND[key].blocks.filter((q) => q.base === '380000');
      out.push({ ...p, get: (d) => d[p.offset], set: (d, v) => { if (v && all16.filter((q) => d[q.at]).length >= spec.arpParts) return; d[p.offset] = v; }, help: `Up to ${spec.arpParts} parts at once: switch one off before you switch on another.` }); continue;
    }
    const need = needOf(b, off, own, at);
    out.push(need ? { ...p, dynamic: need } : p);
  }
  // another type of the equalizer of an element or key: the unit starts it with these values
  for (const p of out) {
    const eq = { 420000: 0x34, 470000: 0x24 }[p.block?.base];
    if (!eq || p.offset !== p.block.at + eq) continue;
    p.get = (d) => d[p.offset];
    p.set = (d, v) => { const was = d[p.offset], put = (o, x, layout) => writeValue(d, p.offset + o, layout, x); d[p.offset] = v; if (v === was || v > 1) return; put(1, 0, 0); put(2, v ? 157 : 54, 1); put(4, 64, 0); if (!v) { put(6, 231, 1); put(8, 64, 0); } };
  }
  return out;
}

/** What other settings hide. */
function needOf(b, off, own, at) {
  const HIDE = { hidden: true }, SHOW = { hidden: false }, show = (test) => (d) => (test(d) ? SHOW : HIDE), eq = { 420000: 0x34, 470000: 0x24 }[b.base];
  if (eq && off > eq && off < eq + 9) return (d) => { // an element's or key's equalizer: two shelves, one band, or a fixed curve
    const t = d[own(eq)], n = off - eq;
    if (t === 0) return n === 1 ? HIDE : { hidden: false, label: { 2: 'Low frequency', 4: 'Low gain', 6: 'High frequency', 8: 'High gain' }[n], ...(n === 2 ? { min: 46, max: 182 } : {}) };
    return t === 1 && n < 5 ? { hidden: false, label: { 1: 'Q', 2: 'Frequency', 4: 'Gain' }[n], ...(n === 2 ? { min: 83, max: 251 } : {}) } : HIDE;
  };
  if (b.base === '420000') {
    const name = (d) => FILTERS[d[own(0)]] ?? '';
    if (off === 5) return (d) => { const t = name(d); return t === 'LPF6 + HPF12' || t === 'thru' ? HIDE : { hidden: false, label: t === 'BPFw' ? 'Width' : 'Resonance' }; };
    if (off === 0xa) return show((d) => /^Dual|LPF12 \+ BPF6/.test(name(d)));
    if (off === 8 || off === 0x33) return show((d) => /\+ HPF12/.test(name(d)));
  }
  if (b.base === '400600') {
    if (off === 0x1a) return show((d) => !d[own(0x1c)]);
    if (off === 0x1b) return show((d) => d[own(0x1c)]);
    if (off === 0x29 || off === 0x2a) return show((d) => d[own(0x19)] === 12);
    if (off >= 0x2b && off < 0x3b) return show((d) => d[own(0x19)] === 12 && off - 0x2b < [2, 3, 4, 6, 8, 12, 16][d[own(0x29)]]);
  }
  if (b.base === '410000' && off === 0x16) return show((d) => d[own(0x10)]);
  if (b.base === '410000' && off === 0xf) return show((d) => !d[own(0x10)]);
  if (b.base === '410000' && off === 0x21) return show((d) => d[own(0x17)]);
  if (b.base === '000000' && off === 0x12) return show((d) => d[own(0x11)] === 4);
  if (b.base === '300000' && off === 0x42) { const o = at('300000', 0x43, 0); return show((d) => d[o]); }
  return null;
}
