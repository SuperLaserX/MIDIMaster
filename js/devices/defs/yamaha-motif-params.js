// The parameters of a Motif ES line object as the editor shows them: switches out of their bytes, banks and programs with names, effect
// settings by the chosen type, and what the chosen filter, equalizer or sound hides (docs/devices/yamaha-motif-es.md).
import { readValue, writeValue } from './yamaha-motif-format.js';
import { MASTER_TYPES } from './yamaha-motif-labels.js';
import { FORMATS, DESTINATIONS, subCategories, noteText } from './yamaha-motif-show.js';

const OFF_ON = [[0, 'off'], [1, 'on']];
const CLASSES = { REV: 'Reverb', DLY: 'Delay', ER: 'Early reflections', KAR: 'Karaoke', CHO: 'Chorus', FLG: 'Flanger', PHA: 'Phaser', MOD: 'Modulation', DST: 'Distortion', DYN: 'Dynamics', PCH: 'Pitch', WAH: 'Wah', 'L-F': 'Lo-fi', TEC: 'Tech', MSC: 'Misc', 'T&R': 'Tremolo / rotary', CMP: 'Compressor' };
const number3 = (i) => String(i + 1).padStart(3, '0');

/** A value text that reads as an amount ("4.8 ms", "E63>R"), so it goes on a knob and not in a list. */
const amount = (t) => /^[-+]?[\d.]+( ?(ms|s|Hz|kHz|dB|m|cent|%|\u00b0))?$|^[A-Z]\d+>[A-Z]$/.test(t);

/** The effect types of a map as the editor uses them. */
export function effectTypes(map) {
  const { EFFECTS, EFFECT_LABELS: names, EFFECT_TEXTS: texts } = map, out = {};
  const show = (f) => {
    if (typeof f !== 'number') return f === undefined ? {} : { format: FORMATS[f].show, parse: FORMATS[f].parse };
    const [from, list] = texts[f];
    if (!amount(list[0])) return { options: list.map((t, i) => [from + i, t]) };
    return { format: (v) => list[v - from] ?? String(v), parse: (t) => { const want = String(t).replace(/\s/g, '').toLowerCase(), all = list.map((x) => x.replace(/\s/g, '').toLowerCase()), i = all.indexOf(want); if (i >= 0) return from + i; const n = parseFloat(want), hz = (x) => parseFloat(x) * (/khz/.test(x) ? 1000 : 1); if (!Number.isFinite(n)) return null; const goal = /k/.test(want) ? n * 1000 : n; return from + all.reduce((b, x, k) => (Math.abs(hz(x) - goal) < Math.abs(hz(all[b]) - goal) ? k : b), 0); } };
  };
  for (const [slot, list] of Object.entries(EFFECTS)) {
    const types = new Map(), options = [];
    for (const [code, [cls, name, rows, rest = []]] of Object.entries(list)) {
      const [msb, lsb] = code.split('.').map(Number), v = msb << 8 | lsb, params = new Map();
      for (const [i, label, min, max, start, f] of rows) params.set(i, { label: names[label], min, max, start, format: undefined, options: undefined, ...show(f) });
      types.set(v, { name, params, rest: new Map(rest) }); // rest: what the type puts in places it has no setting for
      options.push([v, slot === 'mef' ? MASTER_TYPES.find((m) => m[0] === msb && m[1] === lsb)?.[2] ?? name : CLASSES[cls] && slot !== 'rev' ? `${CLASSES[cls]}: ${name}` : name]);
    }
    out[slot] = { types, options };
  }
  return out;
}
/** Which list of effect types a block uses. The S90 has one of its own for each insertion, and a variation at 30 03 00 / 36 03 00. */
export function slotOf(effects, base) {
  const s = { '01': 'rev', '02': 'cho', '03': 'ins', '04': 'ins', 11: 'mef', 21: 'mef' }[base.slice(2, 4)];
  return s !== 'ins' || effects.ins ? s : base[0] === '3' ? 'var' : base[3] === '3' ? 'insa' : 'insb';
}
/** How many settings the effect block has. */
const settings = (b) => b.rows.filter((r) => r[0] >= 2 && r[1] === 1).length;

/** The settings an effect type starts with, as the unit loads them when the type changes. */
export function startEffect(effects, slot, d, at) {
  const n = effects.settings?.[slot] ?? 16;
  if (effects.offClears && slot !== 'mef' && !readValue(d, at, 6)) { d.fill(0, at + 2, at + 2 + 2 * n); return d; }
  const code = readValue(d, at, 6), t = effects[slot].types.get(code), more = code && slot !== 'mef' ? effects.ins?.types.get(code) : null; // 0: thru or off keeps them
  if (code && t) for (let i = 0; i < n; i++) writeValue(d, at + 2 + 2 * i, 1, (t.params.get(i) ?? more?.params.get(i))?.start ?? t.rest.get(i) ?? (i === 9 && effects.ins && (slot === 'rev' || slot === 'cho') ? 40 : 0));
  return d;
}
/** The effect blocks of an object as the unit keeps them after a dump: settings the type has inside their range, the others 0. */
export function keepEffects(effects, F, key, d) {
  for (const b of F.KIND[key].blocks) {
    const slot = slotOf(effects, b.base);
    if (!slot || b.rows[0][1] !== 6) continue;
    if (slot === 'mef' && !effects.mef.types.has(readValue(d, b.at, 6))) { const [msb, lsb] = MASTER_TYPES[0]; writeValue(d, b.at, 6, msb << 8 | lsb); startEffect(effects, slot, d, b.at); }
    const type = effects[slot].types.get(readValue(d, b.at, 6)), rows = type?.params;
    for (let i = 0; i < settings(b); i++) { const p = rows?.get(i), at = b.at + 2 + 2 * i, v = readValue(d, at, 1); writeValue(d, at, 1, p ? Math.max(p.min, Math.min(p.max, v)) : type?.rest.get(i) ?? 0); }
  }
  return d;
}
/** What an equalizer (an element's or a drum key's) holds after its type changes. */
function startEq(d, at, type) {
  const q = type > 1 ? 0 : d[at + 1];
  [q, ...(type === 0 ? [0, 54, 64, 1, 103, 64] : type === 1 ? [1, 29, 64, 0, 0, 0] : [0, 0, 0, 0, 0, 0])].forEach((v, i) => { d[at + 1 + i] = v; });
}

const PEAK_LOW = 10, lowBand = (b, off) => /^(002000|3[06]1000)$/.test(b.base) && (off === 1 || off === 3);
/** What else the unit changes in object d with a setting (block b, offset off, its byte before): the low band of a master equalizer starts at 63 Hz when it is a peak;
 * in the racks the arpeggio plays on one channel and its common switch (at spec.arpTurnsOn) goes on with a part's; two insertion slots never hold the same part. */
export function follow(F, spec, key, d, b, off, was) {
  if (lowBand(b, off) && d[b.at + 3] === 1) d[b.at + 1] = Math.max(PEAK_LOW, d[b.at + 1]);
  if (spec.arpTurnsOn && /^3[17]0000$/.test(b.base) && (off === 3 || off === 0x1f) && d[b.at + 0x1f] & 2) {
    const other = key === 'mixing' ? F.KIND[key].blocks.filter((y) => y.base === b.base && d[y.at + 0x1f] & 2 && d[y.at + 3] !== d[b.at + 3]) : [];
    if (off === 3 && other.length) d[b.at + 0x1f] &= ~2;
    if (off === 0x1f && !(was & 2)) { d[F.blockAt(key, key === 'mixing' ? '360000' : '300000').at + spec.arpTurnsOn] = 1; for (const y of other) d[y.at + 0x1f] &= ~2; }
  }
  if (spec.partSlots?.includes(off) && b.base === '360000' && spec.partSlots.some((o) => o !== off && d[b.at + o] === d[b.at + off])) d[b.at + off] = 127;
}

/**
 * The parameters of object `key` of format F. spec: banks (what a bank select byte pair means: [{ msb, lsb, label, object, bank, count }]),
 * parts (names of the 28 insertion switches: (n) -> text or null), waves ([[number, text]]).
 */
export function motifParams({ F, map, effects, spec, key, view }) {
  const all = F.params(key, view), out = [];
  const at = (base, off, i) => { const b = F.blockAt(key, base, i); return b ? b.at + off : -1; };
  const banks = spec.banks, bankOf = (v) => banks.find((b) => (b.msb << 8 | b.lsb) === v);
  const programs = (v, ctx, extra) => {
    const b = bankOf(v), names = b && ctx?.names?.[b.object];
    const list = Array.from({ length: b?.count ?? 128 }, (_, i) => { const n = names?.get?.(`${b.bank}:${i}`); return [i, n ? `${number3(i)} ${n}` : number3(i)]; });
    if (extra !== undefined && !list.some(([x]) => x === extra)) list.push([extra, number3(extra)]);
    return list;
  };
  const performances = banks.filter((b) => b.object === 'performance').map((b) => [b.msb << 8 | b.lsb, b.label]);
  const b0 = (p) => p.block.base;
  const bankParam = (p) => {
    const get = (d) => d[p.offset] << 8 | d[p.offset + 1], options = banks.filter((b) => b.part !== false).map((b) => [b.msb << 8 | b.lsb, b.label]);
    return { ...p, size: 2, min: 0, max: 0x7f7f, options, get, set: (d, v) => { d[p.offset] = v >> 8; d[p.offset + 1] = v & 127; }, both: true, loads: b0(p) !== '330000',
      dynamic: (d) => { const v = get(d); return options.some(([x]) => x === v) ? { options } : { options: [...options, [v, `Bank ${v >> 8} / ${v & 127}`]] }; } };
  };
  /** The unit takes the audio input's insertion effects only while its insertion switch is on. */
  const audioOn = (base) => { if (!effects.ins || !/^3[06]0[34]/.test(base)) return () => true; const o = at(`${base.slice(0, 2)}0000`, 0x61, 0); return (d) => !!(d[o] & 0x20); };
  for (const p of all) {
    const { block: b, off, extra } = p, own = (o) => b.at + o;
    // ------------------------------------------------ switches in one byte (or four)
    const bits = extra.zone ? [[4, 'To MIDI'], [5, 'To the sounds']] : extra.bits === 'set' ? [0, 1, 2, 3, 4, 5].map((n) => [n, `Set ${n + 1}`, 'Controller sets']) : extra.bits === 'box' ? [0, 1, 2].map((n) => [n, `Box ${n + 1}`, 'Common LFO amount'])
      : extra.bits === 'parts' ? Array.from({ length: 28 }, (_, n) => [n, spec.parts?.(key, n)]).filter(([, t]) => t) : extra.bits;
    if (extra.zone) out.push({ ...p, key: `${p.key}c`, label: 'MIDI channel', min: 0, max: 15, options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), get: (d) => d[p.offset] & 15, set: (d, v) => { d[p.offset] = (d[p.offset] & ~15) | v; } });
    if (bits) {
      const type = p.type, has = bits.filter(([n]) => 2 ** n <= p.max), read = (d) => readValue(d, p.offset, type);
      // (a unit whose common arpeggio switch goes on with a part's)
      const arp = spec.arpTurnsOn && /^3[17]0000$/.test(b.base) && off === 0x1f ? at(b.base === '310000' ? '300000' : '360000', 0x16, 0) : null;
      for (const [n, label, group] of has) out.push({ ...p, key: `${p.key}_b${n}`, label, group: group ?? p.group, min: 0, max: 1, options: OFF_ON, control: 'switch', get: (d) => Math.floor(read(d) / 2 ** n) & 1, set: (d, v) => { const now = read(d), was = Math.floor(now / 2 ** n) & 1; if (v && !was && extra.bits === 'parts' && now.toString(2).replace(/0/g, '').length >= F.insertions) return; writeValue(d, p.offset, type, now + (v - was) * 2 ** n); follow(F, spec, key, d, b, off, now); } });
      continue;
    }
    // ------------------------------------------------ effects
    const slot = slotOf(effects, b.base);
    if (extra.fx !== undefined) {
      const type = (d) => effects[slot].types.get(readValue(d, b.at, 6)), i = extra.fx;
      const on = audioOn(b.base);
      out.push({ ...p, dynamic: (d) => { const row = on(d) && type(d)?.params.get(i); return row ? { hidden: false, label: row.label, min: row.min, max: row.max, options: row.options, format: row.format, parse: row.parse } : { hidden: true }; } });
      continue;
    }
    if (slot && off === 0 && p.type === 6) {
      const options = effects[slot].options;
      const on = audioOn(b.base);
      out.push({ ...p, options, effectType: slot, ...(/^3[06]0[34]/.test(b.base) ? { dynamic: (d) => ({ hidden: !on(d) }) } : {}), set: (d, v) => { if (readValue(d, p.offset, 6) === v) return; writeValue(d, p.offset, 6, v); startEffect(effects, slot, d, b.at); } });
      continue;
    }
    if (extra.mefKnob !== undefined) {
      const [msb, lsb] = MASTER_TYPES[extra.mefKnob], rows = effects.mef.types.get(msb << 8 | lsb).params;
      out.push({ ...p, label: `${spec.knob ?? 'Knob'} ${(off & 3) + 1}`, group: MASTER_TYPES[extra.mefKnob][2], options: Array.from({ length: 16 }, (_, i) => [i, rows.get(i)?.label]).filter(([, t]) => t) });
      continue;
    }
    // ------------------------------------------------ sounds
    if (extra.bank && !/^3[17]6000$/.test(b.base)) {
      const master = b.base === '330000', q = bankParam(p);
      out.push(master ? { ...q, dynamic: (d) => (d[own(0xd)] === 0 ? q.dynamic(d) : d[own(0xd)] === 1 && performances.length > 1 ? { options: performances } : { hidden: true }) } : q);
      continue;
    }
    if (extra.bank) { // a plug-in board brings its own banks
      out.push({ ...p, key: `${p.key}m`, label: 'Bank MSB', size: 1, input: 'number', min: 0, max: 127, get: (d) => d[p.offset], set: (d, v) => { d[p.offset] = v; } });
      out.push({ ...p, key: `${p.key}l`, label: 'Bank LSB', size: 1, input: 'number', offset: p.offset + 1, pc: [p.pc[0], p.pc[1], p.pc[2] + 1], min: 0, max: 127, get: (d) => d[p.offset + 1], set: (d, v) => { d[p.offset + 1] = v; } });
      continue;
    }
    if (p.label === 'Program' && ['310000', '370000', '330000', '316000', '376000'].includes(b.base)) {
      const master = b.base === '330000', o = master ? 0xe : 0;
      out.push({ ...p, renames: master, loads: !master, options: programs(null), dynamic: (d, ctx) => {
        const mode = master ? d[own(0xd)] : 0;
        if (mode === 1) { const v = d[own(o)] << 8 | d[own(o + 1)]; return { options: programs(performances.some(([x]) => x === v) ? v : spec.performanceBank, ctx, d[p.offset]) }; }
        if (mode > 1 && spec.multiBank) return { options: programs(spec.multiBank, ctx, d[p.offset]) };
        if (mode > 1) return { options: Array.from({ length: 128 }, (_, i) => [i, `${mode === 2 ? 'Pattern' : 'Song'} ${String(i + 1).padStart(2, '0')}`]).filter(([i]) => i < 64 || i === d[p.offset]) };
        return { options: programs(d[own(o)] << 8 | d[own(o + 1)], ctx, d[p.offset]) };
      } });
      continue;
    }
    if (b.base === '320000' && off === 0xb) { out.push({ ...p, options: programs(null), dynamic: (d, ctx) => ({ options: programs(d[own(9)] << 8 | d[own(0xa)], ctx, d[p.offset]) }) }); continue; }
    if (off === 0xd && ['407000', '467000', '300000'].includes(b.base)) { out.push({ ...p, options: subCategories(0).map((t, i) => [i, t]), dynamic: (d) => ({ options: subCategories(d[own(0xc)]).map((t, i) => [i, t]) }) }); continue; }
    if (map.ARPS && p.label === 'Type' && p.group === 'Arpeggio') { // a bank and a number, both with names
      const arps = (n) => Array.from({ length: 128 }, (_, i) => [i, `${number3(i)} ${map.ARPS[n]?.[i] ?? ''}`.trim()]);
      const lists = [arps(0), arps(1), arps(2)];
      out.push({ ...p, options: lists[0], dynamic: (d) => ({ options: lists[d[own(off - 1)]] ?? lists[2] }) });
      continue;
    }
    if (p.label.startsWith('ARP ') || (p.label === 'Type' && p.group === 'Arpeggio')) { out.push({ ...p, format: FORMATS.arp.show, parse: FORMATS.arp.parse, input: 'number', help: 'Preset 1, 2 ... or User 1-256' }); continue; }
    if (p.group === 'Controller sets' && p.label.endsWith('destination')) {
      const names = map.DESTINATIONS ?? DESTINATIONS, a = effects.settings?.insa ?? 16; // first the settings of insertion A, then the 16 of B
      out.push({ ...p, options: names.map((t, i) => [i, t]).filter(([i]) => i <= p.max), dynamic: (d) => {
        const list = names.map((t, i) => {
          if (i < 4 || i > 19 + a) return [i, t];
          const s = i < 4 + a ? 0 : 1, base = `${b.base.slice(0, 2)}0${3 + s}00`, row = effects[slotOf(effects, base)].types.get(readValue(d, at(base, 0, 0), 6))?.params.get(s ? i - 4 - a : i - 4);
          return [i, row ? `Insertion ${s ? 'B' : 'A'}: ${row.label}` : t];
        });
        return { options: list.filter(([i]) => i <= p.max) };
      } });
      continue;
    }
    if (b.base === '410000' && off === 3) { out.push({ ...p, options: spec.waves, dynamic: (d) => (d[own(1)] === 1 ? { options: undefined, format: (v) => `User ${v + 1}`, parse: (t) => { const n = parseInt(String(t).replace(/\D/g, ''), 10); return n ? n - 1 : null; }, min: 0, max: 16383 } : { options: spec.waves }), input: 'number' }); continue; }
    if (b.base === '410000' && off === 2) continue;
    if (b.base === '470000' && off === 1) { out.push({ ...p, max: Math.min(2, p.max), options: p.options.filter(([v]) => v < 3) }); continue; }
    if (b.base === '470000' && off === 6) { out.push({ ...p, options: spec.waves, dynamic: (d) => (d[own(1)] === 1 ? { hidden: true } : d[own(1)] === 2 ? { options: undefined, format: (v) => `User ${v + 1}`, parse: (t) => { const n = parseInt(String(t).replace(/\D/g, ''), 10); return n ? n - 1 : null; }, min: 0, max: 16383 } : { options: spec.waves }), input: 'number' }); continue; }
    if (b.base === '470000' && off === 8) {
      const choose = banks.filter((x) => x.object === 'voice'), list = (ctx) => choose.flatMap((x) => { const names = ctx?.names?.voice; return Array.from({ length: x.count ?? 128 }, (_, i) => [(x.key ?? (x.msb ? x.msb << 8 | x.lsb : 63 << 8 | 16)) * 256 + i, `${x.label} ${number3(i)} ${names?.get?.(`${x.bank}:${i}`) ?? ''}`.trim()]); });
      out.push({ ...p, options: list(null), dynamic: (d, ctx) => (d[own(1)] !== 1 ? { hidden: true } : { options: list(ctx) }) });
      continue;
    }
    if (off === 0 && (b.base === '440000' || b.base === '4a0000')) { out.push({ ...p, get: (d) => d[p.offset], set: (d, v) => { if (d[p.offset] === v) return; d[p.offset] = v; startEq(d, p.offset, v); } }); continue; }
    if (/^Break point/.test(p.label)) { // four points in rising order
      const n = Number(p.label.at(-1));
      out.push({ ...p, dynamic: (d) => ({ min: n > 1 ? d[p.offset - 1] + 1 : 0, max: n < 4 ? d[p.offset + 1] - 1 : 127 }) });
      continue;
    }
    if (b.base === '410000' && off === 1) { out.push({ ...p, options: [[0, 'preset'], [1, 'user']], get: (d) => d[p.offset], set: (d, v) => { d[p.offset] = v; if (!v && readValue(d, own(3), 1) >= spec.waves.length) writeValue(d, own(3), 1, spec.waves.length - 1); } }); continue; }
    if (b.base === '330000' && off === 0x12) { out.push({ ...p, dynamic: (d) => ({ options: p.options.filter(([v]) => v !== (map.zoneKnobs ?? 6) || d[own(0x11)] || d[p.offset] === v) }) }); continue; } // zone knobs: only with zones
    if (b.base === '000000' && (off === 0xa || off === 0xb)) { out.push({ ...p, options: [...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), ...(off === 0xa ? [[16, 'all (omni)']] : []), [127, 'off']] }); continue; }
    if (b.base === '330000' && off === 0xd) { out.push({ ...p, get: (d) => d[p.offset], set: (d, v) => { if (d[p.offset] === v) return; d[p.offset] = v; d[own(0x10)] = 0; if (v < 2) { d[own(0xe)] = 63; d[own(0xf)] = v ? 64 : 0; } }, renames: true }); continue; }
    if ((p.label === 'Assign A' || p.label === 'Assign B') && b.base !== '000000') { out.push({ ...p, loads: true, help: 'Moves the setting chosen under System, Controllers.' }); continue; }
    if (b.base === '360000' && off === 0x34 && p.options && spec.partEq !== false) { out.push({ ...p, options: p.options.map(([v, t]) => [v, v === 3 ? 'Part EQ' : t]) }); continue; } // of the parts, not the master equalizer
    if (b.base === '410020' && off === 0x1e) { const on = at('410000', 0x1d, b.i); out.push({ ...p, dynamic: (d) => ({ hidden: !d[on] }) }); continue; }
    if (b.base === '300000' && off === 0x64) { out.push({ ...p, options: p.options.filter(([v]) => v < 4 || v === 127) }); continue; } // a performance has four parts
    if (/^3[17][06]000$/.test(b.base) && [0x22, 0x23, 0x25, 0x26].includes(off)) { out.push({ ...p, format: FORMATS[64].show, parse: FORMATS[64].parse }); continue; }
    if (spec.drumOutput && /^3[17]0000$/.test(b.base) && off === 0x1e) { // "as the drum voice" only while the part plays one
      out.push({ ...p, dynamic: (d) => ({ options: p.options.filter(([v]) => v !== 127 || d[p.offset] === 127 || bankOf(d[own(0)] << 8 | d[own(1)])?.object === 'drum') }) });
      continue;
    }
    // ------------------------------------------------ what changes others, or depends on them
    if (lowBand(b, off) || (spec.arpTurnsOn && b.base === '370000' && off === 3)) {
      out.push({ ...p, get: (d) => d[p.offset], set: (d, v) => { const was = d[p.offset]; d[p.offset] = v; follow(F, spec, key, d, b, off, was); }, ...(off === 1 ? { dynamic: (d) => ({ min: d[own(3)] === 1 ? PEAK_LOW : p.min }) } : {}) });
      continue;
    }
    if (spec.partSlots?.includes(off) && b.base === '360000') { out.push({ ...p, dynamic: (d) => ({ options: p.options.filter(([v]) => v === 127 || v === d[p.offset] || !spec.partSlots.some((o) => d[own(o)] === v)) }) }); continue; }
    // ------------------------------------------------ what other settings hide
    const need = needOf(b.base, off, own, map);
    out.push(need ? { ...p, dynamic: need } : p);
  }
  return out;
}

const HIDE = { hidden: true }, SHOW = { hidden: false };
function needOf(base, off, own, map) {
  if (base === '440000' || base === '4a0000') { // an element's or key's equalizer
    if (off === 0) return null;
    return (d) => {
      const t = d[own(0)];
      if (t === 0) return off === 1 ? HIDE : { hidden: false, label: { 2: 'Low frequency', 4: 'Low gain', 5: 'High frequency', 7: 'High gain' }[off], ...(off === 2 ? { min: 46, max: 182 } : {}) };
      return t === 1 && off < 5 ? { hidden: false, label: { 1: 'Q', 2: 'Frequency', 4: 'Gain' }[off], ...(off === 2 ? { min: 83, max: 251 } : {}) } : HIDE;
    };
  }
  if (base === '430000') {
    const type = own(0);
    if (off === 5) return (d) => (d[type] === 5 || d[type] === 21 ? HIDE : { hidden: false, label: d[type] === (map.widthType ?? 10) ? 'Width' : 'Resonance' });
    if (off === 0xa) return (d) => (d[type] >= 14 && d[type] <= 20 ? SHOW : HIDE);
    if (off === 7 || off === 0x2f) return (d) => (d[type] === 4 || d[type] === 5 ? SHOW : HIDE);
  }
  if (base === '400600' && (off === 0x13 || off === 0x14 || (off >= 0x15 && off < 0x25))) return (d) => (d[own(1)] !== 12 || (off >= 0x15 && off - 0x15 >= [2, 3, 4, 6, 8, 12, 16][d[own(0x13)]]) ? HIDE : SHOW);
  if (base === '400600' && off === 3) return (d) => (d[own(4)] ? SHOW : HIDE);
  if (base === '400600' && off === 2) return (d) => (d[own(4)] ? HIDE : SHOW);
  if (base === '410000' && off === 0x1c) return (d) => (d[own(0x12)] ? SHOW : HIDE);
  if (base === '410000' && off === 0x11) return (d) => (d[own(0x12)] ? HIDE : SHOW);
  return null;
}
export const keyText = (i) => noteText(24 + i);
