// Roland E-X50 (OS 1.09): what its sound engine takes from MIDI, as two pages: the 16 MIDI parts with the system settings, and the drum
// instruments of part 10. Every message here was run through the unit's own OS (tools/roland/arr/ex50.py, tests/roland-ex50-emu.test.js).
// Messages: control changes, NRPN, RPN and program changes on the channel of the part; GS settings one by one (F0 41 10 42 12 40 ..); reverb,
// chorus and equalizer in the messages that the OS uses itself (F0 00 20 2B 00 05 ..). docs/devices/roland-ex50.md
import { GROUPS, TONES, UNLISTED, REVERB_TIMES } from './roland-ex50-tones.js';
import { fx, fxValue, EQ_NAMES, EQ_CURVES, eqMessages, MIC, micInit, micMessages, takeMic } from './roland-ex50-fx.js';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i)), sg = (v) => (v > 0 ? `+${v}` : String(v)), DRUMGROUP = GROUPS.length - 1, OTHERS = GROUPS.length;
export const noteName = (n) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12) - 1}`;

// ------------------------------------------------------------------ tones: [group, CC 0, CC 32, program, name, drum kit]
const hidden = ([kit, hi, lo, pc]) => [OTHERS, hi, lo, pc, kit && !hi ? `GS Drum Kit ${pc + 1}` : `${kit ? 'Drum Kit' : 'Tone'} ${hi}/${lo}/${pc + 1}`, kit];
export const FLAT = [...TONES.map((t) => [...t, t[0] === DRUMGROUP ? 1 : 0]), ...UNLISTED.map(hidden)];
const place = (hi, lo, pc, kit) => `${kit ? 'k' : ''}${hi}/${lo}/${pc}`, AT = new Map(FLAT.map((t, i) => [place(t[1], t[2], t[3], t[5]), i]).reverse());
const label = (i) => (i < TONES.length ? `${String(i + 1).padStart(3, '0')} ${FLAT[i][4]}` : FLAT[i][4]), GROUPNAMES = [...GROUPS, 'Not in the unit\'s list'];
const LISTS = GROUPNAMES.map((_g, g) => FLAT.map((t, i) => [t, i]).filter(([t]) => t[0] === g).map(([, i]) => [i, label(i)])), ALL = FLAT.map((_t, i) => [i, label(i)]);
export const toneIndex = (hi, lo, pc, kit) => AT.get(place(hi, kit ? 0 : lo, pc, kit ? 1 : 0)) ?? (!kit && !hi && !lo ? AT.get(place(121, 0, pc, 0)) : undefined) ?? -1;

// ------------------------------------------------------------------ the bytes of the page
export const SYSTEM = 16, PART = 72, SIZE = SYSTEM + 16 * PART, LOW = 21, KEYS = 64, DRUM = 5, DRUMS_SIZE = KEYS * DRUM, at = (n) => SYSTEM + n * PART;
const block = (n) => 0x10 | (n === 9 ? 0 : n < 9 ? n + 1 : n);
/** One GS setting: the unit takes one address in each message. */
export const gs = (mid, low, ...v) => { const b = [0x40, mid, low, ...v]; return [0xf0, 0x41, 0x10, 0x42, 0x12, ...b, (128 - (b.reduce((x, y) => x + y, 0) % 128)) & 127, 0xf7]; };
const cc = (n, c, v) => [0xb0 | n, c, v];
export const nrpn = (n, hi, lo, v) => [cc(n, 99, hi), cc(n, 98, lo), cc(n, 6, v)], rpn = (n, lo, v) => [cc(n, 101, 0), cc(n, 100, lo), cc(n, 6, v), cc(n, 101, 127), cc(n, 100, 127)];
export const RESET = gs(0, 0x7f, 0), TIME_STEP = 50;

const P = [], add = (section, group, key, text, offset, more) => P.push({ section, group, key, label: text, offset, ...more });
const L = { min: 0, max: 127 }, C = { min: -64, max: 63, bias: 64, format: sg }, PAN = { min: 1, max: 127, format: (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `R${v - 64}` : '0') }, ONOFF = [[0, 'Off'], [1, 'On']];

// ------------------------------------------------------------------ system
const title = (s) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
const MENU_REVERBS = 'Hall 1|Hall 2|Hall 3|Hall 4|Piano Hall|Room 1|Room 2|Room 3|Church|My Garage|Std. Hall'.split('|'), FIRST = 31; // the types on the menu of the unit; the others are in its OS only
const REVERBS = [...'basic hall|ballad hall|light hall|piano hall|hall 1|hall 2|hall 3|hall 4|stage 1|stage 2|plate 1|plate 2|room 1|room 2|tunnel|drum theater|drum studio|drum garage|M basic hall|M ballad hall|M stage|M hall 1|M hall 2|M hall 3|M opera house|M room 1|M room 2|M room 3|M church|M cave|M garage'.split('|').map((t) => `${title(t)} (hidden)`), ...MENU_REVERBS];
const CHORUSES = [...'Chorus 1|Chorus 2|Chorus 3|Chorus 4|Chorus 5|Chorus 6|GM Chorus 1|GM Chorus 2|Celeste 1|Celeste 2|Symphonic 1|Symphonic 2|Flanger 1|Flanger 2|Flanger 3|Flanger 4|Flanger 5|GM Flanger|GM Rotary 1|GM Rotary 2'.split('|').map((t) => `${t} (hidden)`), 'Chorus 1', 'Chorus 2', 'Chorus 3', 'Chorus 4', 'GM Chorus 1', 'GM Chorus 2', 'Celeste 1', 'Celeste 2', 'Symphonic 1', 'Symphonic 2', 'Delay 1', 'Delay 2', 'Flanger (hidden)'];
const menuFirst = (names, from, count) => { const o = names.map((t, i) => [i, t]), menu = o.slice(from, from + count); return [...menu, ...o.filter((x) => !menu.includes(x))]; };
const LEVEL_HELP = '127 is 32 on the unit', HIDDEN = 'The menu of the unit does not show the types marked hidden: they are in its OS';
// a type comes with level 0 and with its own time and pre-delay: the level always goes after it, as from the panel of the unit
export const reverbMessages = (d) => [fx(0, 0, 0, 0, d[6]), fxValue(0, 0, 1, d[8]), ...(d[7] ? [fxValue(0, 0, 3, d[7] * TIME_STEP)] : []), ...(d[10] ? [fxValue(0, 0, 5, d[10])] : [])];
export const chorusMessages = (d) => [fx(0, 1, 0, 6, d[9]), fxValue(1, 0, 1, d[11])];
// the unit keeps the upper 7 bits of the tune: 100/64 cents each
const tune = (d) => { const v = d[0] * 16 + 8; return gs(0, 0, v >> 12, (v >> 8) & 15, (v >> 4) & 15, v & 15); }, S = 'system';
add(S, 'Master', 'tune', 'Master Tune', 0, { min: -63, max: 62, bias: 64, format: (v) => `${v > 0 ? '+' : ''}${(v * 100 / 64).toFixed(1)} cents`, parse: (t) => { const v = parseFloat(String(t).replace('−', '-')); return Number.isFinite(v) ? Math.round(v * 64 / 100) : null; }, send: (_v, _c, d) => [tune(d)] });
add(S, 'Master', 'volume', 'Master Volume', 2, { ...L, send: (v) => [gs(0, 4, v)] });
add(S, 'Master', 'shift', 'Key Shift', 3, { min: -24, max: 24, bias: 64, format: sg, help: 'In semitones, for all parts', send: (v) => [gs(0, 5, v + 64)] });
add(S, 'Master', 'mpan', 'Master Pan', 4, { ...PAN, send: (v) => [gs(0, 6, v)] });
add(S, 'Reverb', 'reverb', 'Reverb Type', 6, { options: menuFirst(REVERBS, FIRST, MENU_REVERBS.length), help: HIDDEN, send: (_v, _c, d) => reverbMessages(d) });
add(S, 'Reverb', 'time', 'Reverb Time', 7, { min: 0, max: 80, dynamic: (d) => ({ format: (v) => (v ? `${v * TIME_STEP} ms` : `${REVERB_TIMES[d[6]] ?? '?'} ms (type)`) }), format: (v) => (v ? `${v * TIME_STEP} ms` : 'Type'), parse: (t) => { const v = parseFloat(t); return Number.isFinite(v) ? Math.round(v / TIME_STEP) : /type/i.test(t) ? 0 : null; }, help: '0: the time of the type. The unit has no page for this', send: (_v, _c, d) => reverbMessages(d) });
add(S, 'Reverb', 'rlev', 'Reverb Level', 8, { ...L, help: LEVEL_HELP, send: (v) => [fxValue(0, 0, 1, v)] });
add(S, 'Reverb', 'pre', 'Pre-Delay', 10, { min: 0, max: 100, format: (v) => (v ? `${v} ms` : 'Type'), parse: (t) => { const v = parseFloat(t); return Number.isFinite(v) ? Math.round(v) : /type/i.test(t) ? 0 : null; }, help: '0: the pre-delay of the type. The unit has no page for this', send: (_v, _c, d) => reverbMessages(d) });
add(S, 'Chorus', 'chorus', 'Chorus Type', 9, { options: menuFirst(CHORUSES, 20, 12), help: HIDDEN, send: (_v, _c, d) => chorusMessages(d) });
add(S, 'Chorus', 'clev', 'Chorus Level', 11, { ...L, help: `${LEVEL_HELP}. It is 0 when the unit is switched on`, send: (v) => [fxValue(1, 0, 1, v)] });
add(S, 'Equalizer', 'eq', 'Equalizer', 12, { options: EQ_NAMES.map((t, i) => [i, t]), send: (v) => eqMessages(v) });

// ------------------------------------------------------------------ parts
export const PARTS = range(16, (n) => ({ n, key: `p${n + 1}`, label: `Part ${n + 1}` }));
const EDITS = [['cut', 'Cutoff', 74], ['res', 'Resonance', 71], ['atk', 'Attack', 73], ['dec', 'Decay', 75], ['rel', 'Release', 72], ['vrt', 'Vibrato Rate', 76], ['vdp', 'Vibrato Depth', 77], ['vdl', 'Vibrato Delay', 78]];
// [key, title, first address, bytes]; each source moves six things: pitch, cutoff, volume, and how deep the LFO moves these
const SOURCES = [['mod', 'Modulation', 0x00], ['bnd', 'Pitch Bend', 0x10], ['caf', 'Channel Aftertouch', 0x20], ['cc1', 'Controller 1', 0x40], ['cc2', 'Controller 2', 0x50]];
const TARGETS = [['pit', 'Pitch', 0, { min: -24, max: 24, bias: 64, format: sg, help: 'In semitones' }], ['cut', 'Cutoff', 1, C], ['amp', 'Volume', 2, C], ['lfp', 'LFO to Pitch', 4, L], ['lfc', 'LFO to Cutoff', 5, L], ['lfa', 'LFO to Volume', 6, L]];
// a number given to Controller 1 or 2 loses its other function: those that this editor sends are not offered
const FREE = range(96, (v) => v).filter((v) => ![0, 5, 6, 7, 10, 32, 38, 65, 71, 72, 73, 74, 75, 76, 77, 78, 91, 93].includes(v)).map((v) => [v, `CC ${v}`]);
const SCALE = 25, MATRIX = 37;
export const toneOf = (d, n) => { const o = at(n); return toneIndex(d[o], d[o + 1], d[o + 2], d[o + 3]); };
export const toneName = (d, n) => { const i = toneOf(d, n), o = at(n); return i < 0 ? `Tone ${d[o]}/${d[o + 1]}/${d[o + 2] + 1}` : FLAT[i][4]; };
export const putTone = (d, n, i) => { const t = FLAT[i]; if (t) d.set([t[1], t[2], t[3], t[5]], at(n)); };
/** Bank, then drum part or not, then program: a bank choice alone can change the kind of a part. */
export const toneMessages = (d, n) => { const o = at(n); return [cc(n, 0, d[o]), cc(n, 32, d[o + 1]), gs(block(n), 0x15, d[o + 3]), [0xc0 | n, d[o + 2]]]; };
// Cutoff and Volume of the bender (11, 12) also set how deep the LFO moves these, to its LFO to Pitch (14): that is 0 for the moment. The settings 15 and 16
// set Cutoff and Volume to the bend range, so the pages do not have them.
for (const { n, key: s } of PARTS) {
  const o = at(n), send = (_v, _c, d) => toneMessages(d, n), cur = (d) => toneOf(d, n), group = (d) => FLAT[cur(d)]?.[0] ?? -1, pick = (d, i) => { if (i >= 0) putTone(d, n, i); };
  const p = (g, k, text, off, more) => add(s, g, s + k, text, o + off, more), live = (c) => ({ send: (_v, _c, d) => [cc(n, c.n, d[o + c.at])] }), one = (g, k, text, off, num, more) => p(g, k, text, off, { ...more, ...live({ n: num, at: off }) });
  const glist = GROUPNAMES.map((t, i) => [i, t]);
  p('Tone', 'group', 'Tone Group', 0, { options: glist, relayout: true, dynamic: (d) => (group(d) < 0 ? { options: [[-1, 'Other'], ...glist] } : {}), get: group, set: (d, v) => { if (v !== group(d) && v >= 0) pick(d, LISTS[v][0][0]); }, send });
  p('Tone', 'tone', 'Tone', 0, { options: [[-1, 'Another tone'], ...ALL], relayout: true, dynamic: (d) => ({ options: group(d) < 0 ? [[-1, toneName(d, n)]] : LISTS[group(d)] }), get: cur, set: (d, v) => { if (v !== cur(d)) pick(d, v); }, send });
  one('Level', 'vol', 'Volume', 4, 7, L); one('Level', 'pan', 'Pan', 5, 10, PAN); one('Level', 'rev', 'Reverb Send', 6, 91, L); one('Level', 'cho', 'Chorus Send', 7, 93, L);
  EDITS.forEach(([k, text, num], i) => one('Tone Edit', k, text, 8 + i, num, C));
  p('Pitch', 'coarse', 'Coarse Tune', 19, { min: -24, max: 24, bias: 64, format: sg, send: (v) => rpn(n, 2, v + 64) }); p('Pitch', 'fine', 'Fine Tune', 20, { ...C, format: (v) => `${sg(Math.round(v * 100 / 64))} cents`, send: (v) => rpn(n, 1, v + 64) });
  p('Pitch', 'port', 'Portamento', 16, { options: ONOFF, control: 'switch', send: (v) => [cc(n, 65, v ? 127 : 0)] }); one('Pitch', 'ptime', 'Portamento Time', 17, 5, L);
  p('Velocity', 'vdepth', 'Velocity Depth', 21, { ...C, send: (v) => [gs(block(n), 0x1a, v + 64)] }); p('Velocity', 'voff', 'Velocity Offset', 22, { ...C, send: (v) => [gs(block(n), 0x1b, v + 64)] });
  [['cc1n', 'Controller 1', 0x1f], ['cc2n', 'Controller 2', 0x20]].forEach(([k, text, a], i) => p('Controller Numbers', k, text, 23 + i, { options: FREE, help: 'The part then uses this controller only for the settings of the page Controller', send: (v) => [gs(block(n), a, v)] }));
  SOURCES.forEach(([k, g, first], i) => TARGETS.forEach(([t, text, a, more], j) => (k !== 'bnd' || j < 4) && p(g, k + t, text, MATRIX + 6 * i + j, { ...more, ...(k === 'bnd' && !a ? { label: 'Bend Range' } : {}), send: (_v, _c, d) => (k === 'bnd' && (j === 1 || j === 2) ? [[3, 0], [j], [3]] : [[j]]).map(([q, v]) => gs(block(n) + 0x10, first + TARGETS[q][2], v ?? d[o + MATRIX + 6 * i + q])) })));
  range(12, (i) => p('Scale Tune', `sc${i}`, noteName(i).slice(0, -2), SCALE + i, { ...C, joined: i > 0, format: (v) => `${sg(v)} cents`, send: (_v, _c, d) => [gs(block(n), 0x40, ...d.subarray(o + SCALE, o + SCALE + 12))] }));
}
export { MIC, micInit, micMessages };
export const PARAMS = P, SECTIONS = [['parts', 'Parts'], [S, 'System'], ...PARTS.map((p) => [p.key, p.label])].map(([key, l]) => ({ key, label: l })), byKey = new Map(P.map((p) => [p.key, p]));

/** In byte 15: byte 8 is the reverb level. Setups from before had it as a pre-delay that was 0 when it was not sent. */
const LAYOUT = 1;
export const updated = (b) => { const d = Uint8Array.from(b); if (d[15] !== LAYOUT) { if (!d[8]) d[8] = 112; d[15] = LAYOUT; } return d; };
/** What the unit holds after a GS reset (system: after it is switched on). */
export function init() {
  const d = new Uint8Array(SIZE); d.set([64, 0, 103, 64, 64, 0, 41, 0, 112, 31, 0, 0, 0, 0, 0, LAYOUT]);
  for (const { n } of PARTS) {
    const o = at(n); d.fill(64, o + 8, o + 16); d.set([0, 0, 0, 0, 100, 64, 40, 0], o); if (n === 9) d[o + 3] = 1; d.set([0, 1, 0, 64, 64, 64, 64, 30, 31], o + 16); d.fill(64, o + SCALE, o + SCALE + 12);
    SOURCES.forEach((_s, i) => d.set([i === 1 ? 66 : 64, 64, 64, i ? 0 : 16, 0, 0], o + MATRIX + 6 * i));
  }
  return d;
}
/** The messages of these settings; `joined`: another one sends it too. */
const once = (list, d) => list.filter((p) => !p.joined).flatMap((p) => p.send(p.get ? p.get(d) : d[p.offset] - (p.bias ?? 0), {}, d));
export const partMessages = (d, n) => { const tones = new Set([`p${n + 1}group`, `p${n + 1}tone`]); return [...toneMessages(d, n), ...once(P.filter((p) => p.section === `p${n + 1}` && !tones.has(p.key)), d)]; };
export const systemMessages = (d) => [...once(P.filter((p) => p.section === S && p.group === 'Master'), d), ...reverbMessages(d), ...chorusMessages(d), ...eqMessages(d[12])];
/** Places in a part that a GS reset leaves as they are: scale tune, and what the controllers do except pitch and LFO to pitch. */
const KEPT = [...range(12, (i) => SCALE + i), ...range(30, (i) => i).filter((i) => i % 6 !== 0 && i % 6 !== 3).map((i) => MATRIX + i)];
export const resetMessages = () => { const d = init(); return [RESET, ...systemMessages(d), ...once(P.filter((p) => p.section !== S && KEPT.includes((p.offset - SYSTEM) % PART)), d)]; };
export const allMessages = (d) => [...systemMessages(d), ...PARTS.flatMap((p) => partMessages(d, p.n))];

// ------------------------------------------------------------------ the drum instruments of part 10: differences from what the kit has
const DRUMSETS = [['pitch', 'Pitch', 0x18, C], ['level', 'Level', 0x1a, { min: -127, max: 0, bias: 127, format: String }], ['pan', 'Pan', 0x1c, C], ['reverb', 'Reverb', 0x1d, C], ['chorus', 'Chorus', 0x1e, C]], DRUMPART = 9;
export const DRUMKEYS = range(KEYS, (k) => ({ key: `k${LOW + k}`, note: LOW + k, label: `${LOW + k} ${noteName(LOW + k)}` }));
export const DRUMPARAMS = DRUMKEYS.flatMap(({ key, note, label: g }, k) => DRUMSETS.map(([s, text, msb, more], j) => ({ key: key + s, section: key, group: g, label: text, offset: k * DRUM + j, ...more, send: (v) => nrpn(DRUMPART, msb, note, v + more.bias) })));
export const initDrums = () => Uint8Array.from({ length: DRUMS_SIZE }, (_, i) => DRUMSETS[i % DRUM][3].bias);
/** All keys: a value of 0 leaves the instrument as the kit has it. */
export const drumMessages = (d) => DRUMPARAMS.flatMap((p) => p.send(d[p.offset] - p.bias));

// ------------------------------------------------------------------ what a message does to the pages (demo unit, and following what was sent)
const byCc = { 7: 4, 10: 5, 91: 6, 93: 7, 5: 17, ...Object.fromEntries(EDITS.map(([, , n], i) => [n, 8 + i])) };
export function memory() {
  const st = { setup: init(), drums: initDrums(), bank: range(16, () => [0, 0]), sel: range(16, () => null), mic: micInit(), eq: [...EQ_CURVES[0]], changed: new Set() };
  const kind = (n, on) => { st.setup[at(n) + 3] = on; };
  function control(n, c, v) {
    const d = st.setup, o = at(n); if (c === d[o + 23] || c === d[o + 24]) return; if (byCc[c] !== undefined) { d[o + byCc[c]] = c === 10 ? Math.max(1, v) : v; st.changed.add('setup'); return; }
    if (c === 65) { d[o + 16] = v >= 64 ? 1 : 0; st.changed.add('setup'); } else if (c === 0) st.bank[n][0] = v; else if (c === 32) { st.bank[n][1] = v; if (n !== 9) kind(n, st.bank[n][0] === 120 && !v ? 1 : 0); }
    else if (c === 101 || c === 100) { const s = st.sel[n]?.rpn ? st.sel[n] : { rpn: true, hi: 127, lo: 127 }; s[c === 101 ? 'hi' : 'lo'] = v; st.sel[n] = s; } else if (c === 99 || c === 98) { const s = st.sel[n] && !st.sel[n].rpn ? st.sel[n] : { hi: 127, lo: 127 }; s[c === 99 ? 'hi' : 'lo'] = v; st.sel[n] = s; }
    else if (c === 6 && st.sel[n]) {
      const { rpn: r, hi, lo } = st.sel[n]; if (r) { if (!hi && lo < 3) { d[o + (lo ? (lo === 1 ? 20 : 19) : MATRIX + 6)] = lo ? v : 64 + Math.min(12, v); st.changed.add('setup'); } return; }
      const j = DRUMSETS.findIndex((x) => x[2] === hi); if (n === DRUMPART && j >= 0 && lo >= LOW && lo < LOW + KEYS) { st.drums[(lo - LOW) * DRUM + j] = v; st.changed.add('drums'); }
    }
  }
  function program(n, pc) { const d = st.setup, o = at(n); d.set([...st.bank[n], pc], o); st.changed.add('setup'); if (n === DRUMPART && d[o + 3]) { st.drums = initDrums(); st.changed.add('drums'); } }
  function set(mid, low, v) {
    const d = st.setup; st.changed.add('setup'); if (!mid) { if (low === 0x7f) { st.setup = init(); st.setup.set(d.subarray(0, 16)); for (const p of PARTS) for (const i of KEPT) st.setup[at(p.n) + i] = d[at(p.n) + i]; st.setup.set([64, 0], 0); st.setup.set([64, 64], 3); st.drums = initDrums(); st.bank = range(16, () => [0, 0]); st.changed.add('drums'); } else if (!low && v.length > 3) { d[0] = Math.min(127, v[0] * 256 + v[1] * 16 + v[2]); } else if (low >= 4 && low < 7) d[low - 2] = v[0]; return; }
    const b = mid & 15, n = b ? (b < 10 ? b - 1 : b) : 9, o = at(n), h = mid & 0xf0;
    if (h === 0x10) { if (low === 0x15) kind(n, v[0] ? 1 : 0); else if (low === 0x1a || low === 0x1b) d[o + low - 5] = v[0]; else if (low === 0x1f || low === 0x20) d[o + low - 8] = v[0]; else if (low === 0x40) d.set(v.slice(0, 12), o + SCALE); }
    else if (h === 0x20) { const i = SOURCES.findIndex((s) => s[2] === (low & 0xf0)), j = TARGETS.findIndex((t) => t[2] === (low & 15)); if (i >= 0 && j >= 0) { const m = o + MATRIX + 6 * i; if (i !== 1 || j < 4) d[m + j] = v[0]; else d[m + j - 3] = 64 + Math.trunc((d[m] - 64) / 2); } }
  }
  function effect(b) {
    if (takeMic(st.mic, b)) { st.changed.add('mic'); return; } const d = st.setup, v = b[4] * 128 + b[5]; st.changed.add('setup');
    if (!b[0]) { if (!b[1]) { d[6] = Math.min(41, b[4]); d[7] = d[8] = d[10] = 0; } else if (b[1] === 1 && b[3] === 6) { d[9] = Math.min(32, b[4]); d[11] = 0; } return; }
    if (b[0] !== 1) return; if (!b[1]) { if (b[3] === 1) d[8] = Math.min(127, v); if (b[3] === 3) d[7] = Math.round(v / TIME_STEP); if (b[3] === 5) d[10] = Math.min(100, v); }
    else if (b[1] === 1 && b[3] === 1) d[11] = Math.min(127, v); else if (b[1] === 2 && b[3] > 1 && b[3] < 21) { st.eq[b[3] - 2] = v; const i = EQ_CURVES.findIndex((c) => c.every((x, k) => x === st.eq[k])); if (i >= 0) d[12] = i; }
  }
  st.take = (m) => {
    const b = Array.from(m), n = b[0] & 15; if (b[0] === 0xf0) { if (isGs(b)) set(b[6], b[7], b.slice(8, -2)); else if (isFx(b) && b[5] === 5) effect(b.slice(6, -1)); return; }
    if ((b[0] & 0xf0) === 0xb0) for (let i = 1; i + 1 < b.length; i += 2) control(n, b[i], b[i + 1]); else if ((b[0] & 0xf0) === 0xc0) program(n, b[1]);
  };
  return st;
}
export const isFx = (b) => b?.[0] === 0xf0 && !b[1] && b[2] === 0x20 && b[3] === 0x2b && !b[4], isGs = (b) => b?.[0] === 0xf0 && b[1] === 0x41 && b[2] < 0x20 && (b[3] === 0x42 || b[3] === 0x45) && b[4] === 0x12 && b[5] === 0x40;
