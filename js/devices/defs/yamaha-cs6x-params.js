// The parameters of the Yamaha CS6x, CS6R and S80 as the editor shows them: value texts, sounds and waves by name, effect settings by the chosen
// type, and what the chosen filter, equalizer or sound hides (docs/devices/yamaha-cs6x.md).
import { readValue, writeValue } from './yamaha-motif-format.js';
import { startEffect } from './yamaha-motif-params.js';
import { choice, DESTINATIONS as ES_DESTINATIONS } from './yamaha-motif-show.js';
import { S90_FORMATS } from './yamaha-s90-common.js';

const OFF_ON = [[0, 'off'], [1, 'on']], numbered = (n, word = '', from = 0) => Array.from({ length: n }, (_, i) => [from + i, `${word}${i + 1}`]);
export const number3 = (i) => String(i + 1).padStart(3, '0');
const list = (pairs) => ({ options: (min, max) => pairs.filter(([v]) => v >= min && v <= max) });

// ------------------------------------------------------------------ value texts
const BANDS = ['low', 'low mid', 'mid', 'high mid', 'high'].flatMap((b) => ['gain', 'frequency', 'Q'].map((w) => `EQ ${b} ${w}`)), ten = (w) => Array.from({ length: 10 }, (_, i) => `${w} ${i + 1}`);
const MOVES = ['Off', ...BANDS, ...ten('Reverb'), 'Reverb return', 'Reverb pan', ...ten('Chorus'), 'Chorus return', 'Chorus pan', 'Chorus to reverb', 'Arpeggio type', 'Arpeggio unit multiply', 'Arpeggio velocity', 'Arpeggio gate time', 'Tempo', 'EG attack', 'EG decay', 'EG sustain', 'EG release', 'Cutoff', 'Resonance'];
/** The Motif ES's, with 10 settings of insertion 1 and two depths of the common LFO. */
const DESTINATIONS = [...ES_DESTINATIONS.slice(0, 4), ...Array.from({ length: 10 }, (_, i) => `Insertion 1: ${i + 1}`), ...Array.from({ length: 16 }, (_, i) => `Insertion 2: ${i + 1}`), ...ES_DESTINATIONS.slice(36).filter((t) => t !== 'Common LFO depth 3')];
const FILTERS = ['LPF12 + HPF', 'LPF24D', 'LPF24A', 'LPF18', 'LPF18S', 'LPF6 + HPF', 'HPF24D', 'HPF12', 'BPF6', 'BPF12D', 'BPFW', 'BEF6', 'thru'], WITH_HPF = [0, 5], WITHOUT_RESO = [5, 12], WIDE = 10;
const NOTES = ['16th', '16th triplet', '16th dotted', '8th', '8th triplet', '8th dotted', '4th', '4th triplet', '4th dotted', '2nd', '2nd triplet', '2nd dotted', '4 x 4th', '5 x 4th', '6 x 4th', '7 x 4th', '8 x 4th'];
const PROGRAMS = numbered(128);
const channels = numbered(16), FX_PARTS = [...numbered(16, 'Part '), [64, 'A/D input'], [80, 'Phrase clips'], [127, 'off']], IND = [[8, 'individual 1&2'], ...numbered(6, 'individual ', 64)];
const FORMATS = (d, clips) => ({
  ...S90_FORMATS, sync: choice(['internal', 'MIDI']), bankSelect: choice(['off', 'all', 'part', 'perform']), controlMode: choice(['mode 1', 'mode 2']), gmParts: choice(['all', 'those of the layer', 'all off']), power: choice(['Performance', 'Voice (internal)', 'Voice (preset 1)', 'last']), port: choice(['MIDI', 'mLAN']),
  footVolume: choice(['volume', 'expression']), moves: choice(MOVES), arpType: choice(d.arps.map((t, i) => { const [name, cat] = t.split(':'); return `${number3(i)} ${cat}: ${name}`; })), category: choice(d.categories.map(([, t]) => t)), keyboardMode: choice(['split', '4 zones', 'layer']), layerChannel: list([...channels, [16, 'basic channel']]),
  basic: list([...channels, [16, 'all (omni)'], [127, 'off']]), insPart: list(clips ? FX_PARTS : FX_PARTS.filter(([v]) => v !== 80)), plgPart2: list([[96, 'Plug-in part 1'], [97, 'Plug-in part 2'], [127, 'off']]), source: list(['Pitch bend', 'Mod wheel', null, 'Aftertouch', 'Foot controller', 'Footswitch', 'Ribbon', 'Breath', 'Knob 1', 'Knob 2'].map((t, i) => [i, t]).filter(([, t]) => t)), dest: choice(DESTINATIONS),
  partOut: list([[0, 'L&R'], ...IND, [127, 'as the drum voice']]), keyOut: list([[0, 'L&R'], ...IND]), order: choice(['1 and 2 parallel', '1 to 2', '2 to 1']), insertion12: choice(['thru', 'insertion 1', 'insertion 2']), segment2: choice(['attack', 'all']), filter6x: choice(FILTERS), keySound6x: choice(['wave', 'voice']),
  lfoSpeed: { show: (v) => (v < 64 ? String(v) : NOTES[v - 64] ?? String(v)), parse: (t) => { const s = String(t).trim().toLowerCase(), i = NOTES.indexOf(s); return i >= 0 ? 64 + i : /^\d+$/.test(s) ? Number(s) : null; } },
});
export { FORMATS as cs6xFormats };

/** Which list of effect types a block uses. */
export const slotOf = (_effects, base) => (/^(30|40|46|4c)0[1-4]00$/.test(base) ? ['rev', 'cho', 'insa', 'insb'][base[3] - 1] : undefined);

/** What the unit's own card and boards name themselves. */
const bankText = (v) => `Bank ${v >> 7} / ${v & 127}`;

/** The parameters of object `key`. spec: { keyboard, clips, scenes, slider, banks: [{ msb, lsb, label, object, bank, count, names }], waves } */
export function cs6xParams({ F, effects, spec, key, view }) {
  const out = [], at = (base, off) => { const b = F.blockAt(key, base); return b ? b.at + off : -1; }, bankValue = (b) => b.msb << 7 | b.lsb;
  const programs = (v, ctx, now) => {
    const b = spec.banks.find((x) => bankValue(x) === v), names = b && ctx?.names?.[b.object], l = Array.from({ length: b?.count ?? 128 }, (_, i) => { const n = names?.get?.(`${b.bank}:${i}`) ?? b?.names?.[i]; return [i, n ? `${number3(i)} ${n}` : number3(i)]; });
    return now === undefined || l.some(([x]) => x === now) ? l : [...l, [now, number3(now)]];
  };
  for (const p of F.params(key, view)) {
    const { block: b, off, extra: x } = p, own = (o) => b.at + o, kind = b.base;
    if ((x.keys && !spec.keyboard) || (x.cs6x && !spec.scenes) || (x.s80 && !spec.slider) || (/^(Phrase clips|Scene \d)$/.test(p.group) && !(p.group[0] === 'P' ? spec.clips : spec.scenes)) || (p.label === 'Scene control' && !spec.scenes)) continue;
    const drumKey = kind === '470000' || kind === '470020' || /^4[89a]/.test(kind), voiceKey = drumKey && kind !== '470000' ? F.KIND.drum.blocks.find((q) => q.base === '470000' && q.i === b.i).at + 1 : own(1);
    /** On a drum key that plays a voice only its settings show. */
    const put = (q) => { const inner = q.dynamic; out.push(!drumKey || x.voice ? q : { ...q, dynamic: (d, ctx) => (d[voiceKey] === 1 ? { hidden: true } : { hidden: false, ...(inner?.(d, ctx) ?? {}) }) }); };
    const bit = (n, label, group) => put({ ...p, key: `${p.key}_b${n}`, label, group: group ?? p.group, min: 0, max: 1, options: OFF_ON, control: 'switch', get: (d) => d[p.offset] >> n & 1, set: (d, v) => { d[p.offset] = (d[p.offset] & ~(1 << n)) | (v ? 1 << n : 0); } });
    // a program of another unit or of a plug-in board: its names are not known here
    if (p.label === 'Program' && !x.program) { put({ ...p, options: PROGRAMS, control: 'list' }); continue; }
    // ------------------------------------------------ switches in one byte
    if (x.elements) { for (let n = 0; n < 4; n++) bit(n, `Element ${n + 1}`, x.elements); continue; }
    if (x.bits) { for (const [n, label, group] of x.bits) bit(n, label, group); continue; }
    if (x.channelBits) {
      put({ ...p, key: `${p.key}c`, label: 'MIDI channel', min: 0, max: 15, options: channels, get: (d) => d[p.offset] & 15, set: (d, v) => { d[p.offset] = (d[p.offset] & 0x70) | v; } }); bit(4, 'To MIDI'); bit(5, 'To the sounds');
      continue;
    }
    // ------------------------------------------------ effects
    const slot = slotOf(null, kind);
    if (x.fx !== undefined) { put({ ...p, dynamic: (d) => { const r = effects[slot].types.get(readValue(d, b.at, 6))?.params.get(x.fx); return r ? { hidden: false, label: r.label, min: r.min, max: r.max, options: r.options, format: r.format, parse: r.parse } : { hidden: true }; } }); continue; }
    if (p.type === 6) { put({ ...p, options: effects[slot].options, effectType: slot, set: (d, v) => { if (readValue(d, p.offset, 6) === v) return; writeValue(d, p.offset, 6, v); startEffect(effects, slot, d, b.at); } }); continue; }
    if (x.dest) {
      const all = p.options, row = (d, s, i) => { const o = at(`${kind.slice(0, 2)}0${3 + s}00`, 0); return o < 0 ? null : effects[s ? 'insb' : 'insa'].types.get(readValue(d, o, 6))?.params.get(i); };
      put({ ...p, options: all, dynamic: (d) => ({ options: all.map(([v, t]) => { const s = v < 14 ? 0 : 1, r = v > 3 && v < 30 ? row(d, s, s ? v - 14 : v - 4) : null; return r ? [v, `Insertion ${s + 1}: ${r.label}`] : [v, t]; }) }) });
      continue;
    }
    // ------------------------------------------------ sounds
    if (x.bank && !['314000', '316000'].includes(kind)) {
      const options = spec.banks.filter((q) => (kind === '315000' ? q.object === 'clip' : kind === '470000' ? q.object === 'voice' : q.object === 'voice' || q.object === 'drum' || q.object === 'remote')).map((q) => [bankValue(q), q.label]);
      put({ ...p, options, ...(kind === '470000' ? { item: [8, 3] } : { bytes: 3 }), dynamic: (d) => { const v = readValue(d, p.offset, 1), l = options.some(([o]) => o === v) ? options : [...options, [v, bankText(v)]]; return drumKey ? { options: l, hidden: d[voiceKey] !== 1 } : { options: l }; } });
      continue;
    }
    if (x.bank) { // a plug-in board has banks of its own; the A/D input keeps its source here
      const byte = (n, label) => put({ ...p, key: `${p.key}${n}`, label, type: 0, size: 1, offset: p.offset + n, pc: [p.pc[0], p.pc[1], p.pc[2] + n], min: 0, max: 127, input: 'number', get: undefined, set: undefined, ...(kind === '314000' ? { help: 'Holds the source (mic, guitar, keyboard, audio); the manual gives no numbers for them.' } : {}) });
      byte(0, 'Bank MSB'); byte(1, 'Bank LSB');
      continue;
    }
    if (x.program) {
      if (kind === '314000') { put({ ...p, label: 'Template', options: [[0, '0 off'], ...numbered(12, '', 1)], dynamic: (d) => (d[p.offset] > 12 ? { options: [[0, '0 off'], ...numbered(12, '', 1), [d[p.offset], String(d[p.offset])]] } : {}) }); continue; }
      const bankAt = kind === '470000' ? own(8) : own(0), l = programs(null);
      put({ ...p, options: l, ...(kind === '470000' ? { item: [8, 3] } : {}), dynamic: (d, ctx) => ({ options: programs(readValue(d, bankAt, 1), ctx, d[p.offset]), ...(drumKey ? { hidden: d[voiceKey] !== 1 } : {}) }) });
      continue;
    }
    if (x.wave) { put({ ...p, options: spec.waves, input: 'number' }); continue; }
    if (kind === '470000' && off === 1) { put({ ...p, max: 1 }); continue; }
    // ------------------------------------------------ what other settings hide
    if (x.point !== undefined) { put({ ...p, dynamic: (d) => ({ min: x.point ? d[p.offset - 1] + 1 : 0, max: x.point < 3 ? d[p.offset + 1] - 1 : 127 }) }); continue; } // four points in rising order
    if (x.fixed) { put({ ...p, dynamic: (d) => ({ hidden: d[own(18)] !== 4 }) }); continue; }
    if (x.split) { put({ ...p, dynamic: (d) => ({ hidden: d[own(14)] !== 0 }) }); continue; }
    if (x.reso) { put({ ...p, dynamic: (d) => ({ hidden: WITHOUT_RESO.includes(d[own(0)]), label: d[own(0)] === WIDE ? 'Width' : 'Resonance' }) }); continue; }
    if (x.hpf) { put({ ...p, dynamic: (d) => ({ hidden: !WITH_HPF.includes(d[own(0)]) }) }); continue; }
    if (x.eq) { put({ ...p, dynamic: (d) => { const t = d[own(0)]; return t === 0 ? { hidden: x.eq === 1, label: p.label } : t === 1 && x.eq < 5 ? { hidden: false, label: { 1: 'Q', 2: 'Frequency', 4: 'Gain' }[x.eq] } : { hidden: true }; } }); continue; }
    put(p);
  }
  return out;
}

/** The messages of one changed setting. */
export const sendCs6x = (F) => (p, v, d, ctx) => {
  const block = p.block.at, bytes = (from, n) => F.change(ctx, [p.block.addr[0], p.block.addr[1], p.block.addr[2] + from], Array.from(d.subarray(block + from, block + from + n)));
  if (p.item) return bytes(...p.item); // bank and program of a drum key are one item of three bytes
  if (p.bytes) return Array.from({ length: p.bytes }, (_, i) => bytes(p.off + i, 1)); // a bank counts when the program follows
  if (p.effectType) return [bytes(p.off, 2), ...p.block.rows.filter((r) => r[0] >= 2 && r[1] === 1).map((r) => bytes(r[0], 2))]; // the type, then the settings the editor shows for it
  return F.sendParam(p, v, d, ctx);
};
