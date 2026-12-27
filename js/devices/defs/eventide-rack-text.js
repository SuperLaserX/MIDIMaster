// The texts of the Eventide H7600, H8000 and Orville. A program is a text of modules, one a line ("KNOB mix "mix: %3.0f" ..."); the
// unit compiles it. Its menus are lists of objects with keys, sent as lines too ("NUM 0 4030001 4020001 'mix: %3.0f' mix 50 0 100 1").
// The key of an object follows from the place of its module in the program text, so a program needs no list of the unit to be edited live.
// Read from the units' own code and proved with 1,300 of their programs in our emulator (docs/devices/eventide-h7600.md).

// ------------------------------------------------------------------ words
export function wordsOf(line, at = 0) {
  const out = [], re = /"([^"]*)"|'([^']*)'|(\S+)/g; let m;
  while ((m = re.exec(line))) out.push({ t: m[1] ?? m[2] ?? m[3], at: at + m.index, end: at + re.lastIndex });
  return out;
}
/** Program texts quote with "…" only: an apostrophe there is a letter. */
function programWords(line, at) { const out = [], re = /"([^"]*)"|(\S+)/g; let m; while ((m = re.exec(line))) out.push({ t: m[1] ?? m[2], at: at + m.index, end: at + re.lastIndex }); return out; }
function lines(text) { const out = []; let at = 0; for (const line of text.split('\n')) { const l = line.replace(/\r$/, ''); if (l.trim()) out.push([l, at]); at += line.length + 1; } return out; }
const NUMBER = /^-?\d+(\.\d+)?$/;
const literal = (w, other = null) => (w && NUMBER.test(w.t) ? Number(w.t) : other);
/** A number as the units write it: whole, or with four decimals. */
export const numberText = (v) => (Math.abs(v - Math.round(v)) < 0.00005 ? String(Math.round(v)) : v.toFixed(4));

/** The part of a C format after its label: "A pitch: %5.0f cents" -> { label: 'A pitch', show(v) -> '2 cents' }. */
export function formatOf(statement) {
  const m = /^((?:[^%]|%%)*)(%[-+ 0]*(\d*)(?:\.(\d+))?([a-zA-Z]))([^]*)$/.exec(String(statement ?? '')), clean = (t) => t.replace(/%%/g, '%');
  if (!m) return { label: clean(String(statement ?? '')).trim(), after: '', show: (v) => (typeof v === 'number' ? numberText(v).replace(/\.?0+$/, (x) => (x.includes('.') ? '' : x)) : String(v)), plain: true };
  const digits = m[4] === undefined ? (m[5] === 'f' ? 6 : 0) : Number(m[4]), after = clean(m[6]);
  const show = (v) => { let t = String(v); if (typeof v === 'number') { t = m[5] === 's' || m[5] === 'g' ? numberText(v) : v.toFixed(Math.min(digits, 6)); if (/^-0(\.0*)?$/.test(t)) t = t.slice(1); } return `${t.trim()}${/^\s*[\]):;>|(-]/.test(after) ? '' : after.trimEnd()}`; };
  return { label: clean(m[1]).replace(/[\s:=<>([-]+$/, '').trim(), after: after.trim(), show, digits };
}

// ------------------------------------------------------------------ the curves of a TAPKNOB: 0 even, 1 and 2 finer at the low end, 3 and 4 at the high end, 5 in the middle
const TAPER = [(x) => x, (x) => x * x, (x) => x ** 3, (x) => 1 - (1 - x) ** 2, (x) => 1 - (1 - x) ** 3, (x) => 0.5 + Math.sign(x - 0.5) * 2 * (x - 0.5) ** 2];
export const taperValue = (c, i) => c.min + (c.max - c.min) * (TAPER[c.taper] ?? TAPER[0])(c.steps > 1 ? i / (c.steps - 1) : 0);
function taperIndex(c, v) { let a = 0, b = c.steps - 1; if (c.max < c.min) return 0; while (b - a > 1) { const m = (a + b) >> 1; if (taperValue(c, m) <= v) a = m; else b = m; } return Math.abs(taperValue(c, a) - v) <= Math.abs(taperValue(c, b) - v) ? a : b; }

// ------------------------------------------------------------------ external controllers: what a menu value or a trigger follows
export const EXT_MODES = ['off', 'low', 'mid', 'high', ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `assign ${n}`), 'trig 1', 'trig 2', 'pedal 1', 'pedal 2', 'tip 1', 'ring 1', 'tip & ring 1', 'tip 2', 'ring 2', 'tip & ring 2',
  'mod wheel', 'breath con', 'foot con', 'damper', 'portamento', 'sostenuto', 'soft', 'hold 2', 'volume', 'balance', 'pan', 'expression', ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `general ${n}`),
  'MIDI single', 'MIDI double', 'chan pressure', 'pitch wheel', 'note on', 'note switch', 'MIDI program', 'MIDI clock', 'MIDI start', 'MIDI stop'];
const CC = { 0: 'bank change', 1: 'mod wheel', 2: 'breath', 4: 'foot', 5: 'port time', 6: 'data entry', 7: 'volume', 8: 'balance', 10: 'pan', 11: 'expression', 16: 'general 1', 17: 'general 2', 18: 'general 3', 19: 'general 4', 64: 'damper pedal', 65: 'portamento', 66: 'sostenuto', 67: 'soft pedal', 69: 'hold 2',
  70: '<on/off>', 71: '<mix>', 72: '<feedback>', 73: '<depth>', 74: '<speed>', 75: '<width>', 76: '<shift>', 77: '<delay>', 78: '<eq>', 79: '<pan>', 80: 'general 5', 81: 'general 6', 82: 'general 7', 83: 'general 8', 91: 'effects depth', 92: 'tremolo depth', 93: 'chorus depth', 94: 'detune depth', 95: 'phaser depth',
  96: 'data inc', 97: 'data dec', 98: 'nonreg # LSB', 99: 'nonreg # MSB', 100: 'reg # LSB', 101: 'reg # MSB' };
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const upTo = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const EXT_CC = upTo(121, (i) => `${i}${CC[i] ? ` ${CC[i]}` : ''}`), EXT_NOTES = upTo(128, (i) => `${i} - ${NOTE[i % 12]}${Math.floor(i / 12)}`);
export const EXT_CHANNELS = upTo(16, (i) => `${i + 1} (base+${i})`);
export const extHasChannel = (mode) => mode >= 22 && mode <= 48;
export const extValues = (mode) => (mode === 42 ? EXT_CC : mode === 43 ? EXT_CC.slice(0, 32) : mode === 47 ? EXT_NOTES : null);
const CODE = (mode) => (mode === 47 ? 51 : mode > 47 ? mode - 1 : mode), MODE = (code) => (code === 51 ? 47 : code >= 47 ? code + 1 : code); // the menu lists "note switch" before "MIDI program", the program text after "MIDI stop"
const SHAPE = { 0: 1, 22: 1, 31: 2, 32: 2, 44: 1, 45: 2 };

// ------------------------------------------------------------------ a program text
export function modulesOf(text) { return lines(text).map(([l, at]) => { const k = programWords(l, at); return { type: k[0].t, name: k[1]?.t ?? '', k }; }); }
const KEY = 0x4000000; // of processor A; processor B: twice that
const keyOf = (module, sub) => KEY + (module + 1) * 0x10000 + sub;
/** The key of a control on processor 0 (A) or 1 (B), as messages hold it. */
export const keyText = (key, processor) => (key + (processor ? KEY : 0)).toString(16);

const own = (w, fallback) => (w || fallback).trim();
const num = (m, mi, sub, more) => ({ kind: 'num', key: keyOf(mi, sub), id: `${m.name}:${sub}`, ...more });
function knob(m, mi, sub = 1) { const k = m.k, f = formatOf(k[2]?.t); return num(m, mi, sub, { label: own(f.label, own(k[3]?.t, m.name)), show: f.show, min: literal(k[4], -32768), max: literal(k[5], 32767), step: literal(k[6], 1), at: k[7], value: literal(k[7], 0) }); }
const list = (m, mi, sub, statement, names, at, more = {}) => ({ kind: 'set', key: keyOf(mi, sub), id: `${m.name}:${sub}`, label: own(formatOf(statement).label, m.name), options: names, at, value: literal(at, 0), ...more });
/** Settings that a module has a menu of its own for: [word, part of the key, label, lowest, highest, step, unit, times]. Only fixed values are in it. */
const OWN_MENU = {
  ADSR: [[4, 4, 'attack', 0, 10000, 0.1, ' msec'], [5, 5, 'decay', 0, 10000, 0.1, ' msec'], [6, 6, 'dlevel', 0, 100, 1, ' %', 100], [7, 7, 'sustain', 0, 10000, 0.1, ' msec'], [8, 8, 'slevel', 0, 100, 1, ' %', 100], [9, 9, 'release', 0, 10000, 0.1, ' msec'], [10, 10, 'retrigger', 0, 10000, 0.1, ' msec']],
  GATE: [[3, 4, 'attack', 0, 10, 0.01, ' s'], [4, 5, 'decay', 0, 10, 0.01, ' s'], [5, 6, 'threshold', -100, 0, 1, ' dB'], [6, 7, 'hysteresis', 0, 20, 1, ' dB'], [7, 8, 'speed', 0.001, 10, 0.01, ' s']],
  LFO: [[5, 5, 'wave', ['sine', 'triangle', 'square', 'peak', 'warp sin', 'warp tri', 'half sin', 'half peak']], [6, 6, 'dutycycle', 0, 100, 1, ' %', 100]],
  OSCILLATOR: [[5, 5, 'wave', ['sine', 'triangle', 'square']], [6, 6, 'dutycycle', 0, 100, 1, ' %', 100]],
  HIGHCUT: [[3, 3, '', 0, 20000, 0.1, ' Hz']],
};
const LOW_NOTES = Array.from({ length: 48 }, (_, i) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][i % 12]}${Math.floor(i / 12)}`);
const TONES = ['OFF', 'C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B'];
/** The sampler of a program: the settings a menu can hold, [word, part of the key, label, lowest, highest ('time': the recording time), step, unit, times], and its buttons. */
const SAMPLER = {
  select: [24, 0x1f, 'sample', 0, 249, 1, ''], start: [29, 0x2e, 'start', 0, 'time', 0.001, ' sec'], stop: [30, 0x30, 'stop', 0, 'time', 0.001, ' sec'], pitch: [31, 0x32, 'pitch', -4800, 2400, 1, ' cents'], pitchMod: [32, 0x34, 'pitch mod', -4800, 2400, 1, ' cents'],
  time: [33, 0x36, 'time scale', 0, 400, 0.01, ' %', 100], timeMod: [34, 0x38, 'time mod', -100, 100, 0.01, ' %', 100], fadeIn: [35, 0x3a, 'fade in', 0, 1000, 0.1, ' ms'], fadeOut: [36, 0x3c, 'fade out', 0, 1000, 0.1, ' ms'], xFade: [37, 0x3e, 'loop xfade', 0, 32, 0.1, ' ms'], overlap: [38, 0x40, 'overlap', 0, 100, 0.1, ' ms'],
};
const SAMPLER_MORE = [[20, 0x1b, 'rec thresh', -100, 0, 0.1, ' dB'], [22, 0x1d, 'play thresh', -100, 0, 0.1, ' dB'], [23, 0x1e, 'play hyst', 0, 20, 0.1, ' dB'], [39, 0x42, 'delay range', 10, 71, 1, '']];
const SAMPLER_KEYS = [[0x12, 'stop'], [0x14, 'record'], [0x15, 'arm record'], [0x13, 'pause'], [0x11, 'arm play']];
const withUnit = (step, unit) => (v) => `${v.toFixed(step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3)}${unit}`;

/** What one object of a menu is: { controls: […] } | { menu: {label, tag, refs | controls} } | { text } | { monitor } | { none } | { other }. */
function objectOf(mods, byName, ref) {
  if (/-nullobj$/.test(ref)) return { none: true };
  const cut = (() => { for (let i = ref.lastIndexOf('-'); i > 0; i = ref.lastIndexOf('-', i - 1)) if (byName.has(ref.slice(0, i))) return i; return -1; })(); if (cut < 0) return { other: ref };
  const mi = byName.get(ref.slice(0, cut)), m = mods[mi], k = m.k, sub = ref.slice(cut + 1), one = (c) => ({ controls: [c] });
  const menuOf = (label, tag, controls) => ({ menu: { label: own(label, m.name), tag: own(tag, label), controls } });
  switch (m.type) {
    case 'KNOB': case 'PERCENTKNOB': return one(knob(m, mi));
    case 'RFADER': case 'VFADER': case 'HFADER': return one({ ...knob(m, mi), fader: true });
    case 'TEXTKNOB': { const n = literal(k[4], 0); return one(list(m, mi, 1, k[2].t, k.slice(6, 6 + n).map((w) => w.t), k[5], { tag: k[3].t })); }
    case 'STEXTKNOB': { const n = literal(k[4], 0); return one(list(m, mi, 0x204, k[2].t, k.slice(7, 7 + n).map((w) => w.t), k[5], { tag: k[3].t })); }
    case 'SKNOB3': { const f = formatOf(k[2].t); return one(num(m, mi, 1, { label: own(f.label, own(k[3].t, m.name)), show: f.show, min: literal(k[8], -32768), max: literal(k[9], 32767), step: literal(k[5], 1), at: k[6], value: literal(k[6], 0) })); }
    case 'SKNOB': { const f = formatOf(k[2].t), min = literal(k[7], -32768); return one(num(m, mi, 1, { label: own(f.label, own(k[3].t, m.name)), show: f.show, min, max: literal(k[8], 32767), step: literal(k[5], 1), at: null, value: Math.max(0, min) })); }
    case 'TAPKNOB': { const f = formatOf(k[2].t), c = { min: literal(k[4], 0), max: literal(k[5], 1), steps: Math.max(1, literal(k[6], 1)), taper: literal(k[7], 0) }; return one(num(m, mi, 1, { label: own(f.label, own(k[3].t, m.name)), show: f.show, ...c, tap: true, at: k[8], value: literal(k[8], c.min) })); }
    case 'MULTIKNOB': { // one knob on the unit for several values: a signal chooses which it shows
      const f = formatOf(k[2].t), n = literal(k[8], 0), by = k[9]?.t ?? '', label = own(f.label, own(k[3].t, m.name));
      return { controls: upTo(n, (i) => num(m, mi, 2, { id: `${m.name}:2:${i}`, label, show: f.show, min: literal(k[4], -32768), max: literal(k[5], 32767), step: literal(k[6], 1), at: k[10 + i], value: literal(k[10 + i], 0), turn: { i, n, by } })) };
    }
    case 'MKNOB': {
      const n = literal(k[3], 0), each = (i) => { const f = formatOf(k[2].t.replace(/~n/g, String(i + 1))); return num(m, mi, 0x20c + 0x64 * i, { label: own(f.label, `${m.name}${i + 1}`), show: f.show, min: literal(k[5], -32768), max: literal(k[6], 32767), step: literal(k[10], 1), at: k[11 + n + i], value: literal(k[11 + n + i], 0) }); };
      const x = /^obj(\d+)$/.exec(sub); return x ? one(each(x[1] - 1)) : menuOf(m.name, m.name, upTo(n, each));
    }
    case 'MTEXTKNOB': {
      const texts = literal(k[3], 0), n = literal(k[4], 0), names = k.slice(7 + 2 * n, 7 + 2 * n + texts).map((w) => w.t), each = (i) => list(m, mi, 0x208 + 0x64 * i, k[2].t.replace(/~n/g, String(i + 1)), names, k[7 + i]);
      const x = /^obj(\d+)$/.exec(sub); return x ? one(each(x[1] - 1)) : menuOf(m.name, m.name, upTo(n, each));
    }
    case 'EXTCONTROL': case 'EXTTRIG': {
      const code = literal(k[3], 0), second = literal(k[4], 0), mode = MODE(Math.max(0, Math.ceil(-code / 256))), ext = { id: m.name, words: [k[3], k[4], k[6]] };
      const c = (part, sub2, label, value) => ({ kind: 'set', part, ext, key: keyOf(mi, sub2), id: `${m.name}:${sub2}`, label, options: part === 'mode' ? EXT_MODES : part === 'channel' ? EXT_CHANNELS : null, at: null, value });
      return menuOf(k[2].t, k[2].t, [c('mode', 2, 'mode', mode), c('channel', 3, 'channel', ((code % 256) + 256) % 256), c('data', 4, 'number', second >> 8)]);
    }
    case 'TRIGGER': return { controls: [{ kind: 'trg', key: keyOf(mi, 2), id: `${m.name}:2`, label: own(own(k[2]?.t, k[3]?.t).replace(/[\s:]+$/, ''), m.name) }] };
    case 'TEXTTRIGGER': return { controls: [{ kind: 'trg', key: keyOf(mi, 2), id: `${m.name}:2`, label: own(k[4]?.t, m.name) }] };
    case 'TEXTLINE': return { text: [k[2]?.t ?? ''] };
    case 'TEXTBLOCK': return { text: k.slice(3).map((w) => w.t) };
    case 'MENUPAGE': case 'GANG': return { menu: { label: own(k[2].t, k[3].t), tag: own(k[3].t, k[2].t), refs: k.slice(5, 5 + literal(k[4], 0)).map((w) => w.t), gang: m.type === 'GANG' } };
    case 'HMENUPAGE': return { menu: { label: own(k[5].t, k[6].t), tag: own(k[6].t, k[5].t), refs: k.slice(8, 8 + literal(k[7], 0)).map((w) => w.t) } };
    case 'UO_SWITCH': return { menu: { label: '', tag: '', gang: true, refs: k.slice(4, 4 + literal(k[2], 0)).map((w) => w.t) } }; // the unit shows one of these
    case 'C_GRAPH': { const n = literal(k[7], 0), show = formatOf(k[6].t).show; return menuOf(`${k[3].t} points`, k[3].t, upTo(n, (i) => num(m, mi, 0xa + 0x64 * i, { label: `point ${i + 1}`, show, min: literal(k[8], 0), max: literal(k[9], 0), step: literal(k[10], 1), at: k[12 + i], value: literal(k[12 + i], 0) }))); }
    case 'M_UCURVE': return menuOf(`${m.name} points`, m.name, upTo(literal(k[3], 0), (i) => num(m, mi, 6 + 0x64 * i, { label: `point ${i + 1}`, show: withUnit(0.01, ''), min: -1, max: 1, step: 0.01, at: k[4 + i], value: literal(k[4 + i], 0) })));
    case 'SCALES': { const n = literal(k[2], 0); return sub === 'userscales' ? menuOf(`${m.name} userscale`, m.name, upTo(n, (i) => list(m, mi, 0x17 + 0x64 * i, `Note ${i + 1}:%s`, TONES, k[k.length - n + i]))) : { other: ref }; }
    case 'SAMPLER': {
      const row = ([w, sub2, label, min, max, step, unit, times = 1]) => num(m, mi, sub2, { label, show: withUnit(step, unit), min, max: max === 'time' ? literal(k[2], 85) : max, step, at: literal(k[w]) === null ? null : k[w], times, value: literal(k[w], 0) * times });
      if (SAMPLER[sub]) return one(row(SAMPLER[sub])); if (sub !== 'obj') return { other: ref };
      return menuOf(`${m.name} parms`, m.name, [...SAMPLER_KEYS.map(([sub2, label]) => ({ kind: 'trg', key: keyOf(mi, sub2), id: `${m.name}:${sub2}`, label })), ...[...Object.values(SAMPLER).slice(1), ...SAMPLER_MORE].map(row).filter((c) => c.at), ...(literal(k[28]) === null ? [] : [list(m, mi, 0x24, 'save mode', ['disabled', 'enabled'], k[28])])]);
    }
    case 'STEREOMIXER': case 'QUADMIXER': case 'PEAKDETECT': case 'MULTISHIFT': {
      if (sub !== 'obj') return { other: ref };
      const n = literal(k[2], 0), part = (first, count, sub2, label, min, max, step, unit) => upTo(count, (i) => [k[first + i], i]).filter(([w]) => literal(w) !== null).map(([w, i]) => num(m, mi, sub2 + 0x64 * i, { label: `${label}${count > 1 ? i + 1 : ''}`, show: withUnit(step, unit), min, max, step, at: w, value: literal(w) }));
      return menuOf(`${m.name} parms`, m.name, {
        STEREOMIXER: () => [...part(3 + n, n, 5, 'gain', -100, 0, 1, ' dB'), ...part(3 + 2 * n, n, 6, 'pan', -1, 1, 0.1, '')],
        QUADMIXER: () => [...part(3 + n, n, 7, 'gain', -100, 0, 1, ' dB'), ...part(3 + 2 * n, n, 8, 'lrpan', -1, 1, 0.01, ''), ...part(3 + 3 * n, n, 9, 'frpan', -1, 1, 0.01, '')],
        PEAKDETECT: () => [...part(3, 1, 3, 'attack', 0, 100, 0.01, ' sec'), ...part(4, 1, 4, 'decay', 0, 100, 0.01, ' sec')],
        MULTISHIFT: () => [...(literal(k[4]) === null ? [] : [list(m, mi, 3, 'minpitch:%s ', LOW_NOTES, k[4])]), ...part(5, 1, 4, 'gate', -100, 0, 1, ' dB'), ...part(6, 1, 5, 'xfadetime', 0, 100, 1, ' ms'), ...part(7 + 2 * n, n, 9, 'mod', -2400, 2400, 1, ' cents')],
      }[m.type]());
    }
    case 'STEREOTAPS': {
      const n = literal(k[2], 0), part = (first, sub2, label, min, max, step, unit, times = 1) => upTo(n, (i) => [k[first + i], i]).filter(([w]) => literal(w) !== null).map(([w, i]) => num(m, mi, sub2 + 0x64 * i, { label: `${label}${i + 1}`, show: withUnit(step, unit), min, max, step, at: w, times, value: literal(w) * times }));
      return menuOf(`${m.name} parms`, m.name, [...part(4 + n, 6, 'amplitude', 0, 100, 1, ' %', 100), ...part(4 + 2 * n, 7, 'pan', -1, 1, 0.1, '')]);
    }
    case 'MULTITAP': {
      const n = literal(k[2], 0), row = (i, w, label, min, max, step) => (literal(k[w]) === null ? [] : [num(m, mi, 0x405 + 4 * i + ((w - 4) % 3), { label: `tap ${i + 1} ${label}`, show: withUnit(step, label === 'delay' ? ' ms' : label === 'level' ? ' dB' : ''), min, max, step, at: k[w], value: literal(k[w]) })]);
      return menuOf(m.name, m.name, upTo(n, (i) => [...row(i, 4 + 3 * i, 'delay', 0, 2000, 0.01), ...row(i, 5 + 3 * i, 'level', -40, 0, 0.1), ...row(i, 6 + 3 * i, 'pan', -1, 1, 0.1)]).flat());
    }
    default: {
      const rows = OWN_MENU[m.type]; if (!rows) return /MONITOR|^METER/.test(m.type) ? { monitor: own(formatOf(k.slice(3).map((w) => w.t).find((t) => !NUMBER.test(t)) ?? '').label, m.name) } : { other: ref };
      const controls = rows.filter(([w]) => literal(k[w]) !== null).map(([w, sub2, label, a, b, step, unit, times = 1]) => (Array.isArray(a) ? list(m, mi, sub2, label, a, k[w]) : num(m, mi, sub2, { label: own(label, m.name), show: withUnit(step, unit), min: a, max: b, step, at: k[w], times, value: literal(k[w]) * times })));
      return m.type === 'HIGHCUT' ? { controls } : menuOf(`${m.name} parms`, m.name, controls);
    }
  }
}

const cache = new Map();
/**
 * A program text as pages of controls: { title, titleAt, pages: [{ label, path, items: [control | { text } | { monitor }] }], controls, others }.
 * The menus of the unit are pages; a menu in a menu is a page too, named with its parents. A control has a value here and, when the text holds
 * it, its place in the text (at).
 */
export function programOf(text) {
  const kept = cache.get(text); if (kept) return kept;
  const mods = modulesOf(text), head = mods.find((m) => m.type === 'HEADM'); if (!head) return null;
  const byName = new Map(mods.map((m, i) => [m.name, i])), k = head.k, outs = literal(k[3], 0), t = k[4 + outs], n = literal(k[6 + outs], 0);
  const pages = [], controls = [], byId = new Map(), others = new Set();
  const take = (c) => { const was = byId.get(c.id); if (was) return was; byId.set(c.id, c); c.n = controls.push(c) - 1; return c; };
  const fill = (page, refs, path, depth, open) => {
    for (const ref of refs) {
      const o = objectOf(mods, byName, ref);
      if (o.controls) page.items.push(...o.controls.map(take));
      else if (o.text) { const last = page.items.at(-1); if (last?.text) last.text.push(...o.text); else page.items.push({ text: [...o.text] }); }
      else if (o.monitor) page.items.push({ monitor: o.monitor });
      else if (o.other) others.add(o.other);
      else if (o.menu && depth < 8) {
        if (o.menu.gang) fill(page, o.menu.refs, path, depth + 1, open);
        else if (!open.has(ref)) {
          const next = { label: o.menu.label, tag: o.menu.tag, path: [...path, o.menu.label], items: [] }; pages.push(next); const inside = new Set(open).add(ref);
          if (o.menu.controls) next.items.push(...o.menu.controls.map(take)); else fill(next, o.menu.refs, next.path, depth + 1, inside);
        }
      }
    }
  };
  const top = { label: 'main', tag: 'main', path: [], items: [] }; pages.push(top);
  fill(top, k.slice(7 + outs, 7 + outs + n).map((w) => w.t), [], 0, new Set());
  const seen = new Set(), shown = pages.filter((p) => { const sig = `${p.label}|${p.items.map((x) => x.id ?? '').join()}`; if (!p.items.length || (seen.has(sig) && p.items.some((x) => x.id))) return false; seen.add(sig); return true; });
  const tail = mods.find((m) => m.type === 'TAIL');
  const out = { title: t?.t ?? '', titleAt: t ?? null, author: tail?.name ?? '', inputs: literal(k[2], 0), outputs: outs, modules: mods, pages: shown, controls, others: [...others] };
  if (cache.size > 60) cache.delete(cache.keys().next().value);
  cache.set(text, out); return out;
}
/** The value of a signal that comes from lists and tables only; null: a signal of the sound. */
function signalOf(p, values, signal, depth = 0) {
  if (NUMBER.test(signal)) return Number(signal);
  const cut = signal.lastIndexOf('-'), name = signal.slice(0, cut), m = p.modules.find((x) => x.name === name); if (!m || depth > 6) return null;
  const c = (sub) => { const x = p.controls.find((y) => y.id === `${name}:${sub}`); return x ? values(x) : null; };
  if (/^(TEXTKNOB|KNOB|PERCENTKNOB|SKNOB3|[RVH]FADER)$/.test(m.type) && signal.endsWith('-out')) return m.type === 'PERCENTKNOB' ? null : c(1); if (m.type === 'STEXTKNOB') return c(0x204) ?? literal(m.k[5]);
  if (m.type === 'MTEXTKNOB') { const i = Number(/^out(\d+)$/.exec(signal.slice(cut + 1))?.[1] ?? 0) - 1; return i < 0 ? null : c(0x208 + 0x64 * i) ?? literal(m.k[7 + i]); }
  if (m.type !== 'C_TABLE') return null;
  const at = signalOf(p, values, m.k[3]?.t ?? '', depth + 1), n = literal(m.k[2], 0); return at === null ? null : literal(m.k[4 + Math.max(0, Math.min(n - 1, Math.round(at)))]);
}
/** A knob that stands for several values shows one of them now: is c that one? null: it cannot be told. values(control) -> its value. */
export function turnsNow(p, c, values) { if (!c.turn) return true; const v = signalOf(p, values, c.turn.by); return v === null ? null : Math.max(0, Math.min(c.turn.n - 1, Math.round(v))) === c.turn.i; }

/** A value as an entry of the program text. */
const entry = (c, v) => numberText(v / (c.times ?? 1));
const quote = (t) => `"${String(t).replace(/["\r\n]/g, '').replace(/[^ -~]/g, '?')}"`;
/** The text of a program with other values and another title; words that did not change stay as they are, letter for letter. */
export function programText(text, values, title) {
  const p = programOf(text); if (!p) return text; const edits = [], exts = new Map();
  p.controls.forEach((c, i) => {
    const v = values[i]; if (v === undefined || v === c.value) return;
    if (c.ext) exts.set(c.ext.id, c.ext); else if (c.at) edits.push([c.at, entry(c, v)]);
  });
  for (const x of exts.values()) {
    const v = {}; p.controls.forEach((c, i) => { if (c.ext?.id === x.id) v[c.part] = values[i]; });
    edits.push([x.words[0], String(-CODE(v.mode) * 256 + (extHasChannel(v.mode) ? v.channel : 0))], [x.words[1], String(extValues(v.mode) ? v.data * 256 : 0)], [x.words[2], String(SHAPE[v.mode] ?? 0)]);
  }
  if (title !== undefined && title !== p.title && p.titleAt) edits.push([p.titleAt, quote(title)]);
  edits.sort((a, b) => b[0].at - a[0].at); let out = text;
  for (const [w, t] of edits) out = out.slice(0, w.at) + t + out.slice(w.end);
  return out;
}

// ------------------------------------------------------------------ the objects of a menu, as the units list them
export function treeOf(text) {
  return lines(text).map(([l, at]) => {
    const w = wordsOf(l, at); if (w.length < 6) return null;
    return { type: w[0].t, pos: parseInt(w[1].t, 16), key: w[2].t.toLowerCase(), parent: w[3].t.toLowerCase(), statement: w[4].t, tag: w[5].t, v: w.slice(6) };
  }).filter(Boolean);
}

// ------------------------------------------------------------------ steps: a control counts in whole steps
export const stepsOf = (c) => (c.tap ? { min: 0, max: c.steps - 1 } : { min: Math.round(c.min / (c.step || 1)), max: Math.max(Math.round(c.min / (c.step || 1)), Math.round(c.max / (c.step || 1))) });
export const toStep = (c, v) => (c.kind === 'num' ? (c.tap ? taperIndex(c, v) : Math.round(v / (c.step || 1))) : Math.round(v));
export const fromStep = (c, n) => (c.kind !== 'num' ? n : c.tap ? taperValue(c, n) : Math.min(c.max, Math.max(c.min, Number((n * (c.step || 1)).toFixed(4)))));
/** What a message says for a value: a list and a curve go by their place, everything else as a number. */
export const messageValue = (c, v) => (c.kind === 'num' ? (c.tap ? String(taperIndex(c, v)) : numberText(v)) : String(Math.round(v)));
