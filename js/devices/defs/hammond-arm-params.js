// Hammond organs of the XK-4 / XK-7 / SK PRO generation: the values of a unit, made from the tables of its own program
// (hammond-xk4-table.js and so on): place in the dumps, address in a value message, limits and the texts of its display.
import { upTo } from './hammond-packets.js';
import { noteText, sign, SW, num } from './hammond-organ-params.js';

export const NOW = 7, MANUAL = 8, SYSTEM = 10;
const STOPS = 'Open Diapason|Principal|Diapason|Bourdon 1|Bourdon 2|Gedeckt|Rohr Flute|Flute Harmonic|Flautino|Voix Celeste II|Clarinet|Hautbois|Oboe|Vox Humana|Trompette|Cornet V|Mixture III|Mixture IV|Sesquialtera II|Reserved 1|Reserved 2|Theatre Tibia Clausa|Theatre Brass Saxophone|Theatre Brass Trumpet|Theatre Clarinet|Theatre English Post Horn|Theatre Orchestral Oboe|Theatre Style D Trumpet|Theatre Viol d\'Orchestre|Theatre Vox Humana|Theatre Viol Celeste|Theatre Reserved 1|Theatre Reserved 2|Pedal Contra Violone 32\'|Pedal Contra Bombarde 32\'|Pedal Contra Bourdon 32\'|Pedal Trompette 16\'|Pedal Fagott 16\'|Pedal Sub Bass 16\'|Pedal Diapason 8\'|Pedal Principal Chorus 8\'|Pedal Tibia 16\'|Pedal Diapason 16\'|Pedal Cornopean|Pedal Reserved 1|Pedal Reserved 2'.split('|');
const WORDS = { AutoPan: 'Auto pan', 'Wah-Wah': 'Wah', 'Ring Mod.': 'Ring modulator', 'S&H': 'Sample & hold', 'Exp.-OD': 'Volume after overdrive', 'OD-Exp.': 'Overdrive and volume', 'OD Only': 'Only overdrive', Rdm: 'Random', Vel: 'Velocity', Norm: 'Normal', Rev: 'Reverse', Upp: 'Upper', Low: 'Lower', Ped: 'Pedal', Con: 'Condenser', Dyn: 'Dynamic', 'Sys Ex': 'SysEx', Fix: 'Fixed', LtoR: 'Left to right', RtoL: 'Right to left', 'Pyr.': 'Pyramid', 'Inv.': 'Inverted pyramid', 'L to R': 'Left to right', 'R to L': 'Right to left', 'Vx.': 'Vx', 'Farf.': 'Farf', 'Ace.': 'Ace', 'Con.': 'Contact', 'Pedal,LPF': 'LPF', 'EX-OD': 'Volume and overdrive', 'OD-EX': 'Volume after overdrive', 'LESLIE S/F ALT': 'Leslie fast, each press', 'LESLIE S/F MOM': 'Leslie fast while held', 'LESLIE S/F TRI': 'Leslie three-way', EVEN: 'Even', 'EP Amp': 'E. piano amp', '1+Line': '1 and line', XK: 'XK-5' };
const LABELS = [[/Pol\.$/, 'polarity'], [/^P\. Bend/, 'Pitch bend'], [/^Mod\. /, 'Modulation '], [/^Mic\. /, 'Mic '], [/ Vel /g, ' velocity '], [/^Osc /, ''], [/TRx /, ''], [/Regi$/, 'registration'], [/EXZ/g, 'external zone'], [/Emph\./, 'emphasis'], [/Freq$/, 'frequency'], [/Freq\./, 'frequency'], [/^Exp\. /, 'Expression '], [/^Min\. /, 'Minimum '], [/ On$/, ''], [/^Custom TW/, 'Wheel set'], [/^Custom /, 'Custom ']];
/** "Key Click Level" -> "Key click level", with the short words of the display written out. */
export function label(t) {
  for (const [re, w] of LABELS) t = t.replace(re, w);
  t = t.trim();
  return t.replace(/ ([A-Z])([a-z]+)/g, (_m, a, b) => ` ${/^(Tip|Ring)$/.test(a + b) ? a : a.toLowerCase()}${b}`).replace(/leslie/g, 'Leslie').replace(/^./, (c) => c.toUpperCase());
}
const word = (t) => WORDS[t] ?? t;
const PAN = (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
const knob = { control: 'knob' };

/** A kind of the tables -> the fields of a value. '2' in front: two bytes. */
export function kindOf(code, LISTS) {
  const two = code[0] === '2', c = two ? code.slice(1) : code, size = two ? { size: 2, littleEndian: true } : { size: 1 };
  if (c === 'sw') return { ...size, options: SW };
  if (c === 'pan') return { ...size, min: 0, max: 127, format: PAN, ...knob };
  if (c === 'S') return { ...size, options: STOPS.map((t, i) => [i, t]) };
  if (c[0] === 'L') {
    const [number, first = 0] = c.slice(1).split('@').map(Number), list = LISTS[number].split('|'); // 'L4@43': the first text stands for 43
    if (list.length > 40 && list.every((t) => /^[+-]?[\d.]+k?$|^-Inf$/.test(t) || /^[DV]?\d+[DV]?$/.test(t))) return { ...size, min: 0, max: list.length - 1, format: (v) => list[v] ?? String(v), ...knob };
    return { ...size, options: list.map((t, i) => [first + i, word(t)]) };
  }
  const f = c.split(':'), min = Number(f.at(-2)), max = Number(f.at(-1));
  if (f[0] === 'x' || f[0] === 'y') { const [, first, start, step, dec] = f, k = first ? 1 : 0; return { ...size, min, max, format: (v) => { if (k && !v) return first; const x = Number(start) + Number(step) * (v - k), t = x.toFixed(Number(dec)); return f[0] === 'y' && x > 0 ? `+${t}` : t.replace(/^-(0(\.0+)?)$/, '$1'); }, ...knob }; }
  if (f[0] === 'note') return { ...size, options: num(min, max, noteText) };
  if (min < 0) return { ...size, signed: true, ...(max - min <= 24 ? { options: num(min, max, sign) } : { min, max, format: sign, ...knob }) };
  return { ...size, min, max, ...(max - min > 12 ? knob : max - min === 8 ? {} : { options: num(min, max) }) };
}
/** A value as it travels: one byte (on the XK-5 with 40 as the zero of a signed one), or two of seven bits, with 40 00 as the zero. */
export const two = (p) => p.wide ?? p.size === 2;
export const wire = (p, v) => { if (!two(p)) return [(p.signed && p.plus64 ? v + 64 : v) & 127]; const x = p.signed ? v + 0x2000 : v; return [(x >> 7) & 127, x & 127]; };
export const unwire = (p, b) => (!two(p) ? b[0] - (p.signed && p.plus64 ? 64 : 0) : ((b[0] << 7) | b[1]) - (p.signed ? 0x2000 : 0));

// ------------------------------------------------------------------ the effects: what the numbered values are, for each type
const W3 = ['Triangle', 'Square', 'Saw down', 'Sample & hold'], W5 = [...W3, 'Dull square'], W7 = ['Triangle', 'Square', 'Saw up', 'Saw down', 'Sample & hold', 'Fluctuation', 'Dull square'];
const PAN5 = ['Triangle', 'Square', 'Left to right', 'Sample & hold', 'Dull square'], TRIGGER = ['Free', 'Single'], STAGES = ['2', '4', '6', '8', '10'];
const COMP = (k) => [[k, 'Ratio'], [k + 1, 'Threshold'], [k + 2, 'Attack'], [k + 3, 'Release'], [k + 4, 'Delay time'], [k + 5, 'Gain']];
const PHASER = [[4, 'Rate'], [5, 'Mix'], [6, 'Manual'], [7, 'Resonance'], [8, 'Depth'], [9, 'Stages', STAGES]], FLANGER = [[4, 'Rate'], [5, 'Mix'], [6, 'High pass'], [7, 'Resonance'], [8, 'Depth'], [9, 'Delay']];
const CHORUS = [[2, 'Pre-delay'], [3, 'Phase', ['2', '3']], [4, 'Rate'], [5, 'Mix'], [6, 'High pass'], [7, 'Delay'], [8, 'Resonance'], [9, 'Depth']], DELAY = [[2, 'Type', ['Mono', 'Right to left', 'Left to right']], [4, 'Time'], [5, 'Feedback'], [6, 'Mix']];
const effect1 = (manual) => [
  [[2, 'Wave', W5], [3, 'Trigger', TRIGGER], [4, 'Rate'], [5, 'Depth']],
  [[2, 'LFO wave', W3], [3, 'Source', [manual, 'Expression', 'LFO', 'Input']], [4, 'LFO rate'], [5, 'Sensitivity'], [6, 'Resonance'], [7, 'Frequency']],
  [[2, 'LFO wave', ['Triangle', 'Square', 'Saw up', 'Sample & hold']], [3, 'Source', [manual, 'Expression', 'LFO', 'Note']], [4, 'LFO rate'], [5, 'Mix'], [6, 'Frequency'], [7, 'Sensitivity']],
  COMP(2),
];
export const EFFECTS = {
  xk4: [effect1('Manual'), [[[2, 'Wave', PAN5], [4, 'Rate'], [5, 'Depth']], PHASER, FLANGER, CHORUS, DELAY]],
  pro: [effect1('Modulation'), [[[2, 'Wave', PAN5], [4, 'Rate'], [5, 'Depth']], PHASER, FLANGER, CHORUS, DELAY]],
  xk5: [[
    [[2, 'Wave', W5], [4, 'Rate'], [5, 'Depth']],
    [[2, 'Wave', W5], [4, 'Rate'], [5, 'Depth']],
    [[2, 'LFO wave', W3], [3, 'Source', ['Manual', 'Expression', 'LFO']], [4, 'LFO rate'], [5, 'Sensitivity'], [6, 'Resonance'], [7, 'Frequency']],
    [[2, 'LFO wave', W3], [3, 'Source', ['Manual', 'Expression', 'LFO', 'Note']], [4, 'LFO rate'], [5, 'Mix'], [6, 'Frequency'], [7, 'Depth']],
    [[4, 'Rate'], [8, 'Depth'], [7, 'Resonance'], [6, 'Manual'], [5, 'Mix'], [9, 'High pass']],
    [[4, 'Rate'], [8, 'Depth'], [7, 'Resonance'], [9, 'Delay'], [5, 'Mix'], [6, 'High pass']],
    [[4, 'Rate'], [9, 'Depth'], [8, 'Resonance'], [7, 'Delay'], [5, 'Mix'], [6, 'High pass']],
    [[2, 'Type', ['Mono', 'Right to left', 'Left to right']], [4, 'Time'], [5, 'Feedback'], [6, 'Mix']],
  ]],
  xk7: [[
    [[3, 'Wave', W7], [4, 'Trigger', TRIGGER], [5, 'Rate'], [6, 'Depth']],
    [[3, 'LFO wave', W7.slice(0, 6)], [4, 'Source', ['Manual', 'Expression', 'LFO', 'Envelope']], [5, 'LFO rate'], [6, 'Sensitivity'], [7, 'Resonance'], [8, 'Frequency'], [9, 'Envelope attack'], [10, 'Envelope decay']],
    [[3, 'LFO wave', W7.slice(0, 6)], [4, 'Source', ['Manual', 'Expression', 'LFO', 'Note', 'Envelope']], [5, 'LFO rate'], [6, 'Mix'], [7, 'Frequency'], [8, 'Sensitivity'], [9, 'Envelope attack'], [10, 'Envelope decay']],
    COMP(3),
  ], [[[2, 'Wave', W7], [4, 'Rate'], [5, 'Depth']], PHASER, FLANGER, CHORUS]],
};

const DRAWBARS = /^Drawbars (upper|lower|pedal)$/;
/**
 * u: {GROUPS, LISTS, CUSTOM, effects, wide (addresses of five numbers), split: {group: [[from, to, name]]}, tabs: [[key, label, [sections]]], readOnly: Set of ids}.
 * Returns the values by page: byGroup(groups, from), and the ones the unit never sends.
 */
export function armParams(u) {
  const { GROUPS, LISTS, CUSTOM } = u, all = new Map();
  const headerOf = u.wide ? [0, 0, 0] : [0];
  const typeAt = new Map(); // where the type of an effect group lies
  for (const [g, dump, place, gg, section, rows] of GROUPS) {
    let at = place;
    const bars = DRAWBARS.exec(section)?.[1], fx = /^Effect(?: ([12]))?$/.exec(section);
    rows.split('|').forEach((r, i) => {
      // a table with a place of its own for each value: 'place;name;kind;address'
      const own = place === null ? r.split(';') : null;
      if (own) at = parseInt(own.shift(), 16);
      const [name, code] = own ?? r.split(';'), pair = r === '*' || code?.[0] === '2', off = at;
      at += pair ? 2 : 1;
      if (!code) return;
      const part = u.split?.[g]?.find(([a, b]) => i >= a && i <= b), id = own ? off.toString(16) : `${g}.${i}`;
      const address = own ? (own[2] ? own[2].match(/../g).map((x) => parseInt(x, 16)) : null) : gg === null ? (u.wide && bars ? [0, 0, 1, { upper: 1, lower: 2, pedal: 3 }[bars], i] : null) : [...headerOf, gg, i];
      const p = { key: id, id, g, label: bars ? name : label(name), group: part?.[2] ?? section, offset: off, ...kindOf(code, LISTS), dump, address, nrpn: own ? (address && address[0] === 0 ? `${address[1]}:${address[2]}` : null) : gg === null ? null : `${gg}:${i}`, ...(u.bias ? { plus64: true } : {}) };
      if (bars) Object.assign(p, { control: 'drawbar', min: 0, max: 8, ...(own ? {} : { cc: { upper: 12, lower: 21, pedal: 33 }[bars] + (bars === 'pedal' ? 2 * i : i) }), ...(bars === 'pedal' ? { bar: 'brown' } : {}) });
      if (u.readOnly?.has(id)) p.readOnly = true;
      if (u.help?.[id]) p.help = u.help[id];
      if (fx && /^Param/.test(name)) { p.fx = [Number(fx[1] ?? 1) - 1, own ? Number(name.slice(6)) + 2 : i]; delete p.control; }
      if (fx && name === 'Type') { typeAt.set(g, off); p.relayout = true; }
      all.set(id, p);
    });
  }
  /** The numbered values of an effect become one value for each type that uses them; the others stay as read. */
  const open = (p) => {
    if (!p.fx) return [p];
    const [n, index] = p.fx, { g } = p;
    return u.effects[n].flatMap((list, t) => list.filter(([i]) => i === index).map(([, name, words]) => {
      const { fx: _fx, ...rest } = p, order = list.findIndex(([i]) => i === index);
      return { ...rest, key: `${p.id}@${t}`, order, label: name, ...(words ? { min: undefined, max: undefined, options: words.map((w, i) => [i, w]) } : knob), typeOf: typeAt.get(g), type: t };
    })).map((x) => ({ ...x, dynamic: undefined }));
  };
  /** The values of a page whose bytes start at `from` of the dump. */
  function page(groups, from = 0) {
    return groups.flatMap((g) => {
      const own = [...all.values()].filter((p) => p.g === g).flatMap(open);
      return [...own.filter((p) => p.type === undefined), ...own.filter((p) => p.type !== undefined).sort((a, b) => a.type - b.type || a.order - b.order)].map((p) => {
        const { typeOf, type, order: _o, dynamic: _d, ...rest } = p, q = { ...rest, offset: p.offset - from };
        return type === undefined ? q : { ...q, type, typeOf: typeOf - from, dynamic: (d) => ({ hidden: d[typeOf - from] !== type }) };
      });
    });
  }
  // what the unit takes but never sends: kept here two bytes each, in our own order
  const custom = {};
  for (const [page_, name, address, counts, how, code] of CUSTOM) {
    const list = (custom[page_] ??= []);
    for (let i = 0; i < how; i++) {
      const a = address.map((v, k) => (k === counts && how > 1 ? v + i : v)), k = kindOf(code, LISTS);
      list.push({ key: a.map((v) => v.toString(16).padStart(2, '0')).join(''), id: a.join('.'), label: label(name), name, index: i, many: how > 1, ...k, size: 2, littleEndian: true, wide: k.size === 2, offset: 2 * list.length, address: a, ...(u.bias ? { plus64: true } : {}) });
    }
  }
  return { all, page, custom, upTo };
}
