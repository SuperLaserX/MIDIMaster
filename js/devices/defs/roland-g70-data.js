// The User Program of the Roland G-70 (OS 2.02): a record of 854 bytes, as in its .UPG files. Every place was found in the unit's own OS by
// using its pages in an emulator (docs/devices/roland-g70.md). Data of the editor = the record, then the file name (36 characters: the name
// that the unit shows). Bytes without a setting here stay as they are in the file.
import { readText } from '../../core/model/memmap.js';
import { noteName } from './roland-vsynthxt.js';
import { TEXTS, MFX, REVERB, CHORUS, TONES, DRUMS, STYLES, VOCAL, INIT } from './roland-g70-fw.js';

export { MFX, REVERB, CHORUS, VOCAL };
export const RECORD = 0x356, NAME = 36, SIZE = RECORD + NAME, MAGIC = 'UPG70v10';
export const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const list = (s) => s.split('|').map((t, i) => [i, t]), row = (s) => s.split('|').map((t) => { const [name, ...n] = t.split(','); return [name, ...n.map(Number)]; });
export const text = (d, at, n) => readText(d, at, n);
export function putText(d, at, n, t, fill = 32) { const s = String(t ?? ''); for (let i = 0; i < n; i++) { const c = i < s.length ? s.charCodeAt(i) : fill; d[at + i] = i < s.length && (c < 32 || c > 126) ? 63 : c; } return d; }
export const nameOf = (d) => text(d, RECORD, NAME), setName = (d, t) => putText(d, RECORD, NAME, t);
const INITBYTES = INIT.replace(/\*(\w+)\.(\w\w) /g, (_m, n, v) => v.repeat(parseInt(n, 16))).match(/../g).map((x) => parseInt(x, 16));
export const initProgram = (name = 'New Program') => setName(Uint8Array.from([...INITBYTES, ...new Array(NAME).fill(32)]), name);

// ------------------------------------------------------------------ files
/** A .UPG file as the data of the editor, or null. The name of the file is the name of the program. */
export function readFile(name, bytes) {
  if (bytes?.length !== RECORD + 8 || String.fromCharCode(...bytes.slice(0, 8)) !== MAGIC) return null; const d = new Uint8Array(SIZE); d.set(bytes.slice(8)); return setName(d, String(name ?? '').replace(/^.*[\\/]/, '').replace(/\.upg$/i, '') || 'Program');
}
export const writeFile = (d) => Uint8Array.from([...Array.from(MAGIC, (c) => c.charCodeAt(0)), ...d.slice(0, RECORD)]);

// ------------------------------------------------------------------ texts of values
const unpacked = new Map();
export function textsOf(i) {
  if (!unpacked.has(i)) unpacked.set(i, TEXTS[i][1].split('|').flatMap((x) => { if (x[0] !== '=') return [x]; const [a, b, n, dec, plus, unit] = x.slice(1).split(','); return range(Number(n), (k) => { const v = Number(a) + Number(b) * k, t = v.toFixed(Number(dec)); return `${plus && v > 0 ? '+' : ''}${/^-0\.?0*$/.test(t) ? t.slice(1) : t}${unit}`; }); }));
  return unpacked.get(i);
}
const sg = (v) => (v > 0 ? `+${v}` : String(v)), panText = (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `R${v - 64}` : '0');
const plain = (l) => l.every((t) => /^[+-]?\d+(\.\d+)?( [A-Za-z%]+)?$/.test(t)) && l.length > 4, ONOFF = [[0, 'Off'], [1, 'On']];
/** The control of an effect value. */
export const valueUi = (p) => { const [, min, max, , t] = p, first = TEXTS[t][0], l = textsOf(t), show = (v) => l[v - first] ?? String(v); if (max - min === 1) return { min, max, options: [[min, show(min)], [max, show(max)]] }; return max - min < 40 && !plain(l) ? { min, max, options: range(max - min + 1, (i) => [min + i, show(min + i)]) } : { min, max, options: undefined, format: show }; };

// ------------------------------------------------------------------ parts and tones
const TONEROWS = TONES.map(([g, s]) => [g, row(s)]), DRUMROWS = row(DRUMS);
export const GROUPS = [...TONEROWS.map(([g]) => g), 'Drums'], FLAT = [...TONEROWS.flatMap(([, l], g) => l.map((t) => [...t, g])), ...DRUMROWS.map((t) => [...t, GROUPS.length - 1])];
const toneKey = (a, b, c) => a * 16384 + b * 128 + c, toneIndex = new Map(FLAT.map((t, i) => [toneKey(t[1], t[2], t[3]), i]));
const TONELISTS = GROUPS.map((_g, g) => { const seen = new Map(), l = FLAT.map((t, i) => [i, t]).filter(([, t]) => t[4] === g); for (const [, t] of l) seen.set(t[0], (seen.get(t[0]) ?? 0) + 1); return l.map(([i, t]) => [i, seen.get(t[0]) > 1 ? `${t[0]} (${t[1]}/${t[2]}/${t[3] + 1})` : t[0]]); });
const ALLTONES = TONELISTS.flat().sort((a, b) => a[0] - b[0]);
export const PARTS = [
  { key: 'u1', label: 'Upper 1', i: 0, ch: 3, on: [0x1ef, 0], tone: 0x77, n: 0 }, { key: 'u2', label: 'Upper 2', i: 1, ch: 5, on: [0x1ef, 1], tone: 0x7a, n: 1 }, { key: 'u3', label: 'Upper 3', i: 2, ch: 12, on: [0x1f3, 4], tone: 0x7d, n: 2 },
  { key: 'l1', label: 'Lower 1', i: 3, ch: 10, on: [0x1ef, 3], tone: 0x80, n: 3 }, { key: 'l2', label: 'Lower 2', i: 4, ch: 13, on: [0x1ef, 4], tone: 0x83, n: 4 }, { key: 'mb', label: 'Manual Bass', i: 5, ch: 11, on: [0x1ef, 5], tone: 0x86, n: 5 },
  { key: 'mi', label: 'Melody Intelligence', i: 7, ch: 14, tone: 0x8c, n: 7 },
];
export const STYLEPARTS = ['Acc. Drums', 'Acc. Bass', 'Accomp 1', 'Accomp 2', 'Accomp 3', 'Accomp 4', 'Accomp 5', 'Accomp 6'];
export const toneAt = (d, at) => toneIndex.get(toneKey(d[at] & 127, d[at + 1] & 127, d[at + 2] & 127)) ?? -1, toneName = (d, at) => FLAT[toneAt(d, at)]?.[0] ?? `Tone ${d[at] & 127}/${d[at + 1]}/${d[at + 2] + 1}`;
export const isDrums = (cc0) => cc0 === 120 || cc0 === 92;
const bitOf = (d, at, b) => (d[at] >> b) & 1, setBit = (d, at, b, v) => { d[at] = (d[at] & ~(1 << b)) | ((v ? 1 : 0) << b); };
function putTone(d, at, bytes, part) { d.set(bytes, at); if (part < 6) setBit(d, 0x338, part, isDrums(bytes[0])); }
const cc = (p, n) => (v) => [[0xb0 | p.ch, n, v & 127]], nrpn = (p, n, at) => (_v, _c, d) => [[0xb0 | p.ch, 0x63, 1, 0x62, n, 0x06, d[at] & 127]];
export const toneMessages = (p, d) => [[0xb0 | p.ch, 0, d[p.tone] & 127], [0xb0 | p.ch, 32, d[p.tone + 1] & 127], [0xc0 | p.ch, d[p.tone + 2] & 127]];
const EDITS = [[0xd6, 'Cutoff', 0x20], [0xdd, 'Resonance', 0x21], [0xe4, 'Attack', 0x63], [0xea, 'Decay', 0x64], [0xf0, 'Release', 0x66], [0xc4, 'Vibrato Rate', 0x08], [0xca, 'Vibrato Depth', 0x09], [0xd0, 'Vibrato Delay', 0x0a]];
/** All that a part takes by MIDI. */
export const partMessages = (p, d) => [...toneMessages(p, d), [0xb0 | p.ch, 7, d[p.i]], [0xb0 | p.ch, 10, d[0x11 + p.i]], [0xb0 | p.ch, 91, d[0x1a + p.i]], [0xb0 | p.ch, 93, d[0x23 + p.i]], ...(p.n < 2 ? [[0xb0 | p.ch, 5, d[0x1e8 + p.n]]] : []), ...(p.n < 6 ? EDITS.map(([at, , n]) => [0xb0 | p.ch, 0x63, 1, 0x62, n, 0x06, d[at + p.n]]) : [])];
export const liveMessages = (d) => PARTS.flatMap((p) => (p.key === 'mi' && d[p.tone] & 128 ? partMessages(p, d).slice(3) : partMessages(p, d)));

// ------------------------------------------------------------------ parameters
const P = [], silent = () => [];
const add = (section, group, key, label, offset, more = {}) => P.push({ key, section, group, label, offset, send: silent, ...more });
const bit = (section, group, key, label, at, shift, more = {}) => add(section, group, key, label, at, { shift, bits: 1, options: ONOFF, control: 'switch', ...more }), off = (at, shift) => ({ shift: undefined, bits: undefined, get: (d) => 1 - bitOf(d, at, shift), set: (d, v) => setBit(d, at, shift, !v) });
const C40 = { bias: 64, min: -64, max: 63, format: sg }, L = { min: 0, max: 127 }, PAN = { min: 0, max: 127, format: panText }, bits = (s, n, options) => ({ shift: s, bits: n, options });
const ASSIGN3 = [[0, 'Auto'], [1, 'On'], [2, 'Off']], AFTER = list('Off|Filter Up|Filter Down|Modulation|Pitch Up|Pitch Down|Volume Up|Volume Down');
const fine = (raw) => { const v = Math.round((raw * 99) / 8191); return Math.max(-99, Math.min(99, v)); }, fineRaw = (v) => (v === 1 ? 82 : Math.round((v * 8191) / 99));

function tone(s, at, part, { auto = null, live = null, key = s } = {}) {
  const cur = (d) => (auto && d[at] & 128 ? -2 : toneAt(d, at)), AUTO = auto ? [[-2, auto]] : [], groupNow = (d) => { const i = cur(d); return i < 0 ? i : FLAT[i][4]; }, send = live ? (_v, _c, d) => (d[at] & 128 && auto ? [] : toneMessages(live, d)) : silent;
  const put = (d, i) => { if (i === -2) d[at] |= 128; else if (FLAT[i]) putTone(d, at, FLAT[i].slice(1, 4), part); }, gl = [...AUTO, ...GROUPS.map((t, i) => [i, t])];
  add(s, 'Tone', `${key}group`, 'Tone Group', at, { options: gl, relayout: true, dynamic: (d) => (groupNow(d) === -1 ? { options: [[-1, 'Other'], ...gl] } : {}), get: groupNow, set: (d, v) => { if (v === groupNow(d) || v === -1) return; put(d, v === -2 ? -2 : TONELISTS[v][0][0]); }, send, help: 'The tone buttons of the unit' });
  add(s, 'Tone', `${key}tone`, 'Tone', at, { options: [[-2, auto ?? 'Automatic'], [-1, 'Another tone'], ...ALLTONES], relayout: true, dynamic: (d) => { const g = groupNow(d); return g === -2 ? { hidden: true, options: AUTO } : { options: g === -1 ? [[-1, toneName(d, at)], ...ALLTONES] : TONELISTS[g] }; }, get: cur, set: (d, v) => { if (v >= 0) put(d, v); }, send });
}
for (const p of PARTS) {
  const s = p.key, n = p.n, live = (f) => ({ send: f });
  if (p.on) bit(s, 'Tone', `${s}on`, 'On', p.on[0], p.on[1], { keepNext: true });
  tone(s, p.tone, n, { live: p, auto: s === 'mi' ? 'From the intelligence type' : null });
  add(s, 'Tone', `${s}ch`, 'MIDI Channel', 0, { readOnly: true, options: [[p.ch, String(p.ch + 1)]], get: () => p.ch, set: () => {}, help: 'The factory channel of this part. The editor sends on it' });
  add(s, 'Level', `${s}vol`, 'Volume', p.i, { ...L, ...live(cc(p, 7)) }); add(s, 'Level', `${s}pan`, 'Pan', 0x11 + p.i, { ...PAN, ...live(cc(p, 10)) });
  add(s, 'Level', `${s}rev`, 'Reverb', 0x1a + p.i, { ...L, ...live(cc(p, 91)) }); add(s, 'Level', `${s}cho`, 'Chorus', 0x23 + p.i, { ...L, ...live(cc(p, 93)) });
  bit(s, 'Level', `${s}mfx`, 'Multi Effect', 0x228, n === 7 ? 7 : n);
  const o = { u1: [0x32c, 0], u2: [0x32c, 2], u3: [0x32c, 4], l1: [0x32c, 6], l2: [0x32d, 0], mb: [0x32d, 2], mi: [0x32d, 6] }[s]; add(s, 'Level', `${s}out`, 'Output', o[0], bits(o[1], 2, [[0, 'Main'], [1, 'Direct']]));
  if (n < 6) {
    EDITS.forEach(([at, label, nr]) => add(s, 'Tone edit', `${s}e${nr}`, label, at + n, { ...C40, ...live(nrpn(p, nr, at + n)) })); add(s, 'Tone edit', `${s}c1`, 'C1', 0xf6 + n, { ...L, help: 'The setting C1 of Tone Edit on the unit' });
    add(s, 'Pitch', `${s}oct`, 'Octave', 0x239 + n, { signed: true, min: -4, max: 4, format: sg });
  }
  if (n === 1) { add(s, 'Pitch', 'coarse', 'Coarse Tune', 0x1ea, { bias: 64, min: -24, max: 24, format: sg }); add(s, 'Pitch', 'fine', 'Fine Tune', 0x1eb, { size: 2, min: -99, max: 99, format: sg, get: (d) => fine(d[0x1eb] * 128 + d[0x1ec] - 8192), set: (d, v) => { const r = 8192 + fineRaw(v); if (fine(d[0x1eb] * 128 + d[0x1ec] - 8192) !== v) { d[0x1eb] = r >> 7; d[0x1ec] = r & 127; } } }); }
  if (n < 2) { bit(s, 'Pitch', `${s}mono`, 'Mono', 0x76, 5 - n, { options: [[0, 'Poly'], [1, 'Mono']], control: undefined, label: 'Mode' }); add(s, 'Pitch', `${s}porta`, 'Portamento Time', 0x1e8 + n, { ...L, ...live(cc(p, 5)) }); }
  add(s, 'Pitch', `${s}bend`, 'Bender Range', 0x1dd + n, { min: 0, max: 24 });
  const lo = n < 3, sh = lo ? 2 * n : { 3: 2, 4: 4, 5: 6, 7: 0 }[n]; [['Bender', 0x235], ['Modulation', 0x233], ['Hold Pedal', 0x237]].forEach(([label, at]) => add(s, 'Controllers', `${s}${label[0]}as`, label, at + (lo ? 1 : 0), bits(sh, 2, ASSIGN3)));
  if (n < 5) add(s, 'Controllers', `${s}after`, 'Aftertouch', 0x211 + n, { options: AFTER });
  const f = 0x34 + 2 * p.i; bit(s, 'Expression pedal', `${s}ped`, 'Pedal', f, 7, { ...off(f, 7), keepNext: true }); add(s, 'Expression pedal', `${s}pup`, 'Up', f, { bits: 7, min: 0, max: 127 }); add(s, 'Expression pedal', `${s}pdn`, 'Down', f + 1, L);
  if (n < 6) { add(s, 'Key touch', `${s}curve`, 'Curve', 0x56 + n, bits(3, 2, [[0, 'Low'], [1, 'Medium'], [2, 'High']])); add(s, 'Key touch', `${s}vmin`, 'Velocity Min', 0xab + n, { min: 1, max: 127 }); add(s, 'Key touch', `${s}vmax`, 'Velocity Max', 0xb3 + n, { min: 1, max: 127 }); }
  if (s === 'l1' || s === 'l2') add(s, 'Pitch', `${s}hold`, 'Hold', 0x222, { ...bits(s === 'l1' ? 0 : 1, 1, ONOFF), control: 'switch', get: (d) => bitOf(d, 0x222, n - 3), set: (d, v) => { setBit(d, 0x222, n - 3, v); setBit(d, 0x1f1, 0, d[0x222] & 3); } });
}
// ---- melody intelligence and the split of the keyboard
add('mi', 'Intelligence', 'miType', 'Type', 0x223, { options: list('Duet|Organ|Combo|Strings|Choir|Block|Big Band|Country|Traditional|Broadway|Gospel|Romance|Latin|Country Guitar|Country Ballad|Waltz Organ|Octave 1|Octave 2') });
add('mi', 'Intelligence', 'miThr', 'Threshold', 0x224, { ...L, format: (v) => (v ? String(v) : 'Off'), help: 'The key velocity from which the second notes play' });
// ---- style and arranger
const STYLELIST = list(STYLES), S = 'style', styleNow = (d) => (d[0x218] === 0xfc ? d[0xa7] * 256 + d[0xa8] : -1);
add(S, 'Style', 'styleNo', 'Style', 0xa7, { size: 2, options: STYLELIST, relayout: true, dynamic: (d) => { const v = styleNow(d); return STYLELIST[v] ? {} : { options: [[-1, `${text(d, 0x1f7, 16) || 'A style'} (not internal)`], ...STYLELIST] }; }, get: (d) => (STYLELIST[styleNow(d)] ? styleNow(d) : -1), set: (d, v) => { if (!STYLELIST[v]) return; d[0xa7] = v >> 8; d[0xa8] = v & 255; d[0x218] = 0xfc; putText(d, 0x1f7, 16, STYLELIST[v][1], 0); d[0x207] = 0; } });
add(S, 'Style', 'styleSec', 'Section', 0xa9, { options: list('Main|Intro|Ending') }); add(S, 'Style', 'styleVar', 'Variation', 0xaa, { options: list('1|2|3|4') }); add(S, 'Style', 'tempo', 'Tempo', 0xc3, { min: 20, max: 250, unit: ' BPM' });
bit(S, 'Style', 'syncStart', 'Sync Start', 0x1f5, 2); bit(S, 'Style', 'syncStop', 'Sync Stop', 0x1f5, 1);
add(S, 'Arranger', 'zone', 'Zone', 0x1f5, bits(6, 2, [[0, 'Off'], [1, 'Right'], [2, 'Left'], [3, 'Whole']])); add(S, 'Arranger', 'chord', 'Chord Type', 0x1f1, bits(2, 3, [[4, 'Standard'], [2, 'Piano Style'], [1, 'Intelligent']]));
bit(S, 'Arranger', 'arrHold', 'Arranger Hold', 0x1f1, 1); bit(S, 'Arranger', 'bassInv', 'Bass Inversion', 0x1f3, 3); bit(S, 'Arranger', 'introAlt', 'Intro / Ending Alteration', 0x76, 7);
add(S, 'Arranger', 'accel', 'Accel / Ritard', 0x1e6, { min: 5, max: 92, unit: ' %' }); add(S, 'Arranger', 'cpt', 'CPT', 0x1e7, { min: 1, max: 255, format: (v) => String(15 * v), help: 'How long a tempo change takes, in clocks' });
bit(S, 'Fill in', 'autoFill', 'Auto Fill In', 0x339, 0); bit(S, 'Fill in', 'halfBar', 'Half Bar', 0x1f5, 3); bit(S, 'Fill in', 'fillRit', 'Fill Rit', 0x1f3, 2, { keepNext: true }); add(S, 'Fill in', 'fillAmt', 'Fill Ritardando', 0x1e5, { min: 5, max: 92, unit: ' %' });
STYLEPARTS.forEach((t, i) => { const a = 0x8f + 3 * i, f = 0x44 + 2 * i; bit('sparts', t, `s${i}on`, 'On', 0x5e + i, 7, off(0x5e + i, 7)); tone('sparts', a, 9, { auto: 'From the style', key: `s${i}` }); for (const p of P.slice(-2)) p.group = t; add('sparts', t, `s${i}vol`, 'Volume', 8 + i, L); add('sparts', t, `s${i}dyn`, 'Dynamic Arranger', 0xbb + i, { signed: true, min: -127, max: 127, format: sg, help: 'How much the key velocity changes the volume of this part' }); bit('sparts', t, `s${i}ped`, 'Pedal', f, 7, { ...off(f, 7), keepNext: true }); add('sparts', t, `s${i}pup`, 'Pedal Up', f, { bits: 7, min: 0, max: 127 }); add('sparts', t, `s${i}pdn`, 'Pedal Down', f + 1, L); });
bit(S, 'Arranger', 'dynArr', 'Dynamic Arranger', 0x1f3, 1);

// ---- effects
const word = (d, at) => d[at] + 256 * d[at + 1], putWord = (d, at, v) => { d[at] = v & 255; d[at + 1] = v >> 8; };
const REVENGINE = [2, 3, 4, 5, 1, 1, 1, 1, 1, 1, 1, 1], CHOENGINE = [1, 1, 1, 1, 3, 2];
const order = (l) => { const x = l.slice(1), h = x.findIndex((p) => p[5]); return h < 0 ? x : [x[h], ...x.slice(0, h), ...x.slice(h + 1)]; };
export const REVORDER = REVERB.map(([, l]) => order(l)), CHOORDER = CHORUS.map(([, l], t) => { const x = l.slice(2); return t === 5 ? [0, 1, 2, 10, 11, 12, 5, 6, 7, 9, 4, 3, 13, 8].map((i) => x[i]) : x; }); // the pages show the delay in another order
/** The settings of each multi effect in the order of the record. In seven types the sound engine has a place that no page shows (null here): the unit leaves it as it is. */
const UNUSED = { 14: 6, 26: 5, 29: 5, 32: 5, 34: 5, 35: 3, 38: 3 };
export const MFXORDER = MFX.map(([, l], t) => (UNUSED[t] ? [...l.slice(0, UNUSED[t]), null, ...l.slice(UNUSED[t])] : l));
export function setReverb(d, t) { if (!REVERB[t]) return; d[0xfe] = t; d[0x100] = REVENGINE[t]; d[0x101] = REVERB[t][1][0][3]; REVORDER[t].forEach((p, i) => putWord(d, 0x102 + 2 * i, p[3])); }
export function setChorus(d, t) { if (!CHORUS[t]) return; d[0x12a] = t; d[0x12c] = CHOENGINE[t]; d[0x12d] = CHORUS[t][1][0][3]; d[0x12e] = CHORUS[t][1][1][3]; CHOORDER[t].forEach((p, i) => putWord(d, 0x12f + 2 * i, p[3])); }
export const setMfx = (at) => (d, t) => { if (!MFX[t]) return; d[at] = d[at + 2] = t; MFXORDER[t].forEach((p, i) => { if (p) putWord(d, at + 6 + 2 * i, p[3]); }); };
const values = (s, g, k, at, count, of) => range(count, (i) => add(s, g, `${k}${i}`, `Value ${i + 1}`, at + 2 * i, { size: 2, littleEndian: true, min: 0, max: 2600, dynamic: (d) => { const p = of(d)?.[i]; return !p || p[5] ? { hidden: true } : { label: p[0], ...valueUi(p) }; } }));
const typeParam = (s, g, k, at, names, set) => add(s, g, k, 'Type', at, { options: names.map((n, i) => [i, n]), relayout: true, get: (d) => d[at], set: (d, v) => { if (v !== d[at]) set(d, v); }, help: 'A new type starts with its usual settings' });
bit('fx', 'Reverb', 'revOn', 'On', 0xff, 0, { keepNext: true }); typeParam('fx', 'Reverb', 'revType', 0xfe, REVERB.map((x) => x[0]), setReverb); add('fx', 'Reverb', 'revLevel', 'Level', 0x101, L); values('fx', 'Reverb', 'rev', 0x102, 10, (d) => REVORDER[d[0xfe]]);
bit('fx', 'Chorus', 'choOn', 'On', 0x12b, 0, { keepNext: true }); typeParam('fx', 'Chorus', 'choType', 0x12a, CHORUS.map((x) => x[0]), setChorus); add('fx', 'Chorus', 'choLevel', 'Level', 0x12d, L); add('fx', 'Chorus', 'choOut', 'Output', 0x12e, { options: list('Main|Reverb|Main + Reverb') }); values('fx', 'Chorus', 'cho', 0x12f, 14, (d) => CHOORDER[d[0x12a]]);
for (const [s, g, k, at, on] of [['mfx', 'Multi effect', 'mfx', 0x157, [0x1f5, 0]], ['ifx', 'Input effect', 'ifx', 0x199, [0x19a, 0]]]) {
  bit(s, g, `${k}On`, 'On', on[0], on[1], { keepNext: true }); typeParam(s, g, `${k}Type`, at, MFX.map((x) => x[0]), setMfx(at)); values(s, g, k, at + 6, 30, (d) => MFXORDER[d[at]]);
  add(s, 'Sends', `${k}Dry`, 'Dry', at + 3, L); add(s, 'Sends', `${k}Cho`, 'Chorus', at + 4, L); add(s, 'Sends', `${k}Rev`, 'Reverb', at + 5, L);
}

// ---- harmonic bars and guitar mode
const FEET = ["16'", "5-1/3'", "8'", "4'", "2-2/3'", "2'", "1-3/5'", "1-1/3'", "1'"], O = 'organ';
[['Upper bars', 4, 'hu'], ['Lower bars', 0, 'hl']].forEach(([g, shift, k]) => FEET.forEach((label, i) => add(O, g, `${k}${i}`, label, 0x31b + i, { shift, bits: 4, min: 0, max: 8, control: 'drawbar' })));
bit(O, 'Play the bars', 'hbU', 'Upper 1', 0x32b, 0); bit(O, 'Play the bars', 'hbL', 'Lower 1', 0x32b, 3); bit(O, 'Play the bars', 'hbM', 'Manual Bass', 0x32b, 5);
bit(O, 'Percussion', 'percOn', 'On', 0x325, 0, { keepNext: true }); add(O, 'Percussion', 'percHarm', 'Harmonic', 0x325, bits(1, 1, [[1, "2-2/3'"], [0, "4'"]])); add(O, 'Percussion', 'percFast', 'Decay', 0x325, bits(2, 1, [[0, 'Slow'], [1, 'Fast']])); add(O, 'Percussion', 'percSoft', 'Volume', 0x325, bits(3, 1, [[1, 'Soft'], [0, 'Hard']]));
bit(O, 'Rotary', 'rotOn', 'On', 0x326, 0, { keepNext: true }); add(O, 'Rotary', 'rotFast', 'Speed', 0x326, bits(1, 1, [[0, 'Slow'], [1, 'Fast']]));
bit(O, 'Sound', 'odOn', 'Overdrive', 0x326, 2, { get: (d) => (d[0x326] & 12 ? 1 : 0), set: (d, v) => { if (v !== (d[0x326] & 12 ? 1 : 0)) d[0x326] = (d[0x326] & ~12) | (v ? 12 : 0); }, keepNext: true }); add(O, 'Sound', 'odLevel', 'Overdrive Level', 0x329, L); add(O, 'Sound', 'leak', 'Leakage', 0x327, L);
bit(O, 'Sound', 'vcOn', 'Vibrato / Chorus', 0x328, 3, { keepNext: true }); add(O, 'Sound', 'vcType', 'Vibrato Type', 0x328, bits(0, 3, [[5, 'V-1'], [1, 'V-2'], [3, 'V-3'], [0, 'C-1'], [2, 'C-2'], [4, 'C-3']])); add(O, 'Sound', 'hbLevel', 'Level', 0x33c, { min: 0, max: 127, get: (d) => 127 - (d[0x33c] & 127), set: (d, v) => { d[0x33c] = (d[0x33c] & 128) | (127 - v); } });
// a guitar sound sets the tones of Upper 1 and 2, and the mode the split, the zone and the sends, as on the unit
const GTONES = { 1: '18041c02041b|02041b03041b|02041b18041c|03041b02041b|03041b02041b|30041a31041b|31041b30041a|43041e41041e|41041d43041e|41041e42041e|03041e40041e', 2: '400418400419|400419450419|410419400419|450419460419|460419410419|420419410419|430419450419|440419460419' };
const gsound = (d) => { const m = gmode(d), b = m && GTONES[m].split('|')[d[m === 1 ? 0x33d : 0x33e] & 127]?.match(/../g).map((x) => parseInt(x, 16)); if (b) { putTone(d, 0x77, b.slice(0, 3), 0); putTone(d, 0x7a, b.slice(3), 1); } };
const G = 'guitar', gmode = (d) => (d[0x33d] & 128 ? 1 : d[0x33e] & 128 ? 2 : 0), guitarIs = (n) => ({ dynamic: (d) => ({ hidden: gmode(d) !== n }) }), guitarOn = { dynamic: (d) => ({ hidden: !gmode(d) }) };
add(G, 'Guitar mode', 'gMode', 'Guitar Mode', 0x33d, { options: list('Off|Electric|Acoustic'), relayout: true, get: gmode, set: (d, v) => { if (v !== gmode(d)) { setBit(d, 0x33d, 7, v === 1); setBit(d, 0x33e, 7, v === 2); if (v) { d[0x1a] = d[0x1b] = 16; d[0x24] = 0; d[0x1ed] = 35; d[0x1ee] = 66; setBit(d, 0x1ef, 2, 1); d[0x1f1] = 0x46 | (d[0x1f1] & 1); d[0x1f5] = (d[0x1f5] & 63) | 128; d[0x319] = 0; gsound(d); } } }, help: 'The mode and its sounds also set the tones of Upper 1 and 2 and the split, as on the unit' });
add(G, 'Guitar mode', 'elTone', 'Sound', 0x33d, { ...bits(0, 7, list('Jazz Man|Open Hard|OH DstFX|Open Hard 2|OH2 OvdFX|V Jazz Gtr|V Cln Half|V Dist 3|V Warm Drv|V Power 3|Dist Guitar')), relayout: true, get: (d) => d[0x33d] & 127, set: (d, v) => { if (v !== (d[0x33d] & 127)) { d[0x33d] = (d[0x33d] & 128) | v; gsound(d); } }, ...guitarIs(1) });
add(G, 'Guitar mode', 'acTone', 'Sound', 0x33e, { ...bits(0, 7, list('V Nylon|V Steel 2|V Steel 3|V Steel 4|V Steel 5|V 2 Guitars|V Nyl+Steel|V Nyl+Stee2')), relayout: true, get: (d) => d[0x33e] & 127, set: (d, v) => { if (v !== (d[0x33e] & 127)) { d[0x33e] = (d[0x33e] & 128) | v; gsound(d); } }, ...guitarIs(2) });
[['gRetrig', 'Retrigger', 0x33f, 4], ['gMute', 'Chord Off Muting', 0x33f, 5], ['gSus', 'Auto Sustain', 0x33f, 3], ['gHold', 'Hold Pedal', 0x33f, 6], ['gDbl', 'Doubling', 0x33f, 7], ['gNoise', '"V" Noises', 0x340, 6], ['gAdapt', 'Adapt Chord', 0x340, 7]].forEach(([k, l, at, b]) => bit(G, 'Options', k, l, at, b, guitarOn)); add(G, 'Options', 'gWidth', 'Stereo Width', 0x340, { bits: 6, min: 0, max: 63, ...guitarOn });

// ---- vocal harmonist
const FREQ = '112,125,137,150,162,175,200,225,250,287,300,350,400,450,500,600,650,750,800,950,1050,1150,1300,1450,1650,1850,2200,2250,2550,2750,3100,3450,3850,4250,4700,5200,5700,6300,6850'.split(','), ALLFREQ = '7000,6600,6000,5500,5200,4700,4200,3700,3350,2950,2700,2400,2100,1850,1600,1450,1300,1150,1050,958,835,740,653,565,508,425,393,340,305,263,240,218,190,170,163,148,130,123,116'.split(',');
const GAIN = [-12, -10, -9, -7, -5, -4, -2, 0, 2, 4, 5, 7, 9, 11, 12], hz = (l) => ({ options: l.map((t, i) => [i, `${t} Hz`]) }), DB = { options: GAIN.map((g, i) => [0x39 + i, `${sg(g)} dB`]) }, wall = (v) => (v < 0x3b ? 'Carpet' : v < 0x3e ? 'Wood' : v < 0x41 ? 'Brick' : v < 0x45 ? 'Concrete' : 'Marble');
const WALL = { min: 0x39, max: 0x47, format: (v) => `${wall(v)} ${v - 0x38}` }, LPF = { options: list('Thru|8 kHz|5 kHz|2.5 kHz|1 kHz|800 Hz|630 Hz|500 Hz') }, RANDOM = { options: list('Off|Low|Mid|High') }, VPAN = { min: 0, max: 127, format: (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `R${v - 64}` : '0') }, OCT = (n) => ({ signed: true, min: -n, max: n, format: sg });
export const MACROS = {
  vrev: { first: 0x63, names: 'Studio|Talk|Room|Hall|Large Hall|Concert|Live|Reflect|Church', at: [0, 1], rows: '3d03|3e07|3f0a|3e08|4309|400a|400a|470e|440c' }, vdel: { first: 0x6c, names: 'Slow|Medium|Fast|Short Echo|One Echo|Bubble|Pan Delay 1|Pan Delay 2|Space', at: [3, 4, 6, 7], rows: '424e181b|40293310|4014300b|3e140018|43640019|400d340b|3d15340b|40411110|40007200' },
  hrev: { first: 0x75, names: 'Studio|Garage|Box|Room|Hall|Jazz Club|Arena|Theater|Church', at: [0, 1], rows: '3905|4704|4008|430a|4007|3b09|400a|3d06|470c' }, hcho: { first: 0x7e, names: 'Smooth|Light|Medium|Detuned|Space|Reflect 1|Reflect 2|Reflect 3|Celeste', at: [3, 5], rows: '0019|0419|0014|0014|001e|041e|0019|0019|077f' },
  hdel: { first: 0x87, names: 'Mono 1|Mono 2|Mono 3|Stereo Pan 1|Stereo Pan 2|Stereo Pan 3|Mono Echo|Stereo Echo|Space', at: [6, 7, 9, 10, 11], rows: '404114101e|402d0e121e|421f0e0e0e|405a12100d|411e0e0e1e|400e0d1046|4064141000|401e0d1000|4300000072' },
};
const macro = (s, g, key, label, at, m, block, more) => { const x = MACROS[m], rows = x.rows.split('|').map((r) => r.match(/../g).map((v) => parseInt(v, 16))); add(s, g, key, label, at, { options: x.names.split('|').map((t, i) => [x.first + i, t]), relayout: true, get: (d) => d[at], set: (d, v) => { if (v === d[at]) return; d[at] = v; rows[v - x.first]?.forEach((r, i) => { d[block + x.at[i]] = r; }); }, ...more }); };
const vocalType = (s, g, key, at, set, more) => { const x = VOCAL[set], rows = x.values.split('|').map((r) => r.match(/../g).map((v) => parseInt(v, 16))); add(s, g, key, 'Type', at, { options: x.names.split('|').map((t, i) => [x.first + i, t]), relayout: true, get: (d) => d[at], set: (d, v) => { const i = v - x.first; if (v === d[at] || !rows[i]) return; d[at] = v; x.at.forEach((a, k) => { d[a] = rows[i][k]; }); x.bits.forEach(([a, m, b]) => { d[a] = (d[a] & ~m) | (b[i] === '1' ? m : 0); }); }, help: 'A new type starts with its usual settings', ...more }); };
const V = 'voice', H = 'harmony', voiceIs = (n) => ({ dynamic: (d) => ({ hidden: (d[0x25d] & 15) !== n }) }), harmIs = (n) => ({ dynamic: (d) => ({ hidden: d[0x25d] >> 4 !== n }) }), LR = [[2, 'Left'], [1, 'Right'], [3, 'Left + Right'], [0, 'None']];
const ROUTE = (at, extra) => [['Keyboard', at, bits(6, 2, LR)], ['Song Track', at, bits(0, 5, [...range(16, (i) => [i, `Track ${i + 1}`]), ...extra])]];
add(V, 'Voice', 'voice', 'Voice', 0x25d, { ...bits(0, 4, [[1, 'Singer'], [2, 'Auto Pitch'], [4, 'Voice FX'], [8, 'Talk']]), relayout: true });
vocalType(V, 'Voice', 'vfxType', 0x261, 'vfx', voiceIs(4));
[[4, 'vf', 0x262, 0x263, 0x264, null, 0x267, 1, 0x27b, 1, 0x2db], [2, 'ap', 0x26b, 0x26c, 0x26f, 0x26d, 0x271, 2, 0x27d, 2, 0x2e3], [1, 'si', 0x275, 0x276, null, null, 0x277, 4, 0x27f, 4, 0x2eb], [8, 'tk', 0x2d1, 0x2d2, null, null, null, 0, null, 0, 0x2d3]].forEach(([mode, k, rev, del, gender, octave, vib, vb, eq, eb, block]) => {
  const w = voiceIs(mode), a = (g, key, label, at, m) => add(V, g, `${k}${key}`, label, at, { ...m, ...w }), b = (g, key, label, at, mask, more = {}) => bit(V, g, `${k}${key}`, label, at, Math.log2(mask), { ...w, ...more });
  if (gender) a('Voice', 'gen', 'Gender', gender, C40); if (mode === 4) { a('Voice', 'crs', 'Coarse Tune', 0x265, { bias: 64, min: -24, max: 24, format: sg }); a('Voice', 'fin', 'Fine Tune', 0x266, { bias: 99, min: -99, max: 99, format: sg }); }
  if (octave) { a('Voice', 'oct', 'Octave', octave, OCT(2)); ROUTE(0x26e, [[16, 'Off']]).forEach(([l, at, m], i) => a('Pitch from', `r${i}`, l, at, m)); b('Voice', 'por', 'Portamento', 0x260, 1, { keepNext: true }); a('Voice', 'pt', 'Portamento Time', 0x270, L); b('Voice', 'pb', 'Pitch Bender', 0x317, 2); }
  if (vib) { b('Vibrato', 'vo', 'On', 0x25e, vb, { keepNext: true }); a('Vibrato', 'vr', 'Rate', vib, L); a('Vibrato', 'vd', 'Depth', vib + 1, L); a('Vibrato', 'vs', 'Rise Time', vib + 2, { min: 0, max: 5 }); a('Vibrato', 'vl', 'Delay', vib + 3, L); }
  if (eq) { b('EQ', 'eo', 'On', 0x25f, eb, { keepNext: true }); a('EQ', 'ef', 'Frequency', eq, hz(FREQ)); a('EQ', 'eg', 'Gain', eq + 1, DB); }
  macro(V, 'Reverb', `${k}rm`, 'Type', rev, 'vrev', block, w); a('Reverb', 'rw', 'Wall', block, WALL); a('Reverb', 'rt', 'Time', block + 1, { min: 0, max: 19 }); a('Reverb', 'rs', 'Send', block + 2, L);
  macro(V, 'Delay', `${k}dm`, 'Type', del, 'vdel', block, w); a('Delay', 'dw', 'Wall', block + 3, WALL); a('Delay', 'dt', 'Time', block + 4, { min: 0, max: 100 }); a('Delay', 'ds', 'Send', block + 5, L); a('Delay', 'df', 'Feedback', block + 6, L); a('Delay', 'dr', 'To Reverb', block + 7, L);
});
add(H, 'Harmony', 'harmony', 'Harmony', 0x25d, { ...bits(4, 4, [[0, 'Off'], [1, 'Vocoder'], [2, 'Ensemble'], [4, 'Small']]), relayout: true });
[[1, 'vo', 'vocoder', 0x2a6, 4, 0x2a8, 0x2b4, 0x281, 0x284, 0x30b, 0x318, 8, 2, 2], [2, 'en', 'ensemble', 0x2c0, 4, 0x2c2, 0x2ce, 0x28e, 0x292, 0x2ff, 0x291, 0x10, 8, 4], [4, 'sm', 'small', 0x2b6, 2, 0x2b8, 0x2be, 0x29c, 0x2a0, 0x2f3, 0x29f, 0x20, 4, 3]].forEach(([mode, k, set, type, n, voices, porta, macros, eq, block, octave, eb, pb, bend]) => {
  const w = harmIs(mode), a = (g, key, label, at, m) => add(H, g, `${k}${key}`, label, at, { ...m, ...w }), b = (g, key, label, at, mask, more = {}) => bit(H, g, `${k}${key}`, label, at, Math.log2(mask), { ...w, ...more });
  vocalType(H, 'Harmony', `${k}Type`, type, set, w); a('Harmony', 'oct', 'Octave', octave, OCT(mode === 1 ? 2 : 1)); a('Harmony', 'rnd', 'Random Tuning', porta + 1, RANDOM); b('Harmony', 'por', 'Portamento', 0x260, pb, { keepNext: true }); a('Harmony', 'pt', 'Portamento Time', porta, L); b('Harmony', 'pb', 'Pitch Bender', 0x317, 1 << bend);
  if (mode === 1) { ROUTE(0x2a7, [[16, 'Auto'], [17, 'Off']]).forEach(([l, at, m], i) => a('Notes from', `r${i}`, l, at, m)); b('Harmony', 'wrap', 'Note Wrap', 0x317, 1, off(0x317, 0)); } else { a('Notes from', 'r0', 'Source', type + 1, { options: list('Auto|Keyboard|Keyboard Left|Keyboard Right|Song') }); add(H, 'Harmony', `${k}ci`, 'Chord Intelligence', 0x260, { options: ONOFF, control: 'switch', ...off(0x260, 4), ...w }); }
  range(n, (i) => { const g = `Voice ${i + 1}`; a(g, `g${i}`, 'Gender', voices + i, C40); a(g, `p${i}`, 'Pan', voices + n + i, VPAN); a(g, `v${i}`, 'Volume', voices + 2 * n + i, L); a(g, `f${i}`, 'EQ Frequency', eq + i, hz(FREQ)); a(g, `q${i}`, 'EQ Gain', eq + n + i, DB); });
  b('EQ', 'eo', 'On', 0x25f, eb, { keepNext: true }); a('EQ', 'af', 'All Frequency', eq + 2 * n, hz(ALLFREQ)); a('EQ', 'ag', 'All Gain', eq + 2 * n + 1, DB);
  macro(H, 'Reverb', `${k}rm`, 'Type', macros, 'hrev', block, w); a('Reverb', 'rw', 'Wall', block, WALL); a('Reverb', 'rt', 'Time', block + 1, { min: 0, max: 19 }); a('Reverb', 'rs', 'Send', block + 2, L);
  macro(H, 'Chorus', `${k}cm`, 'Type', macros + 2, 'hcho', block, w); a('Chorus', 'cl', 'Low Pass', block + 3, LPF); a('Chorus', 'cs', 'Send', block + 4, L); a('Chorus', 'cr', 'To Reverb', block + 5, L);
  macro(H, 'Delay', `${k}dm`, 'Type', macros + 1, 'hdel', block, w); a('Delay', 'dw', 'Wall', block + 6, WALL); a('Delay', 'dt', 'Time', block + 7, { min: 0, max: 100 }); a('Delay', 'ds', 'Send', block + 8, L); a('Delay', 'df', 'Feedback', block + 11, L); a('Delay', 'dr', 'To Reverb', block + 9, L); a('Delay', 'dc', 'To Chorus', block + 10, L);
});

// ---- D Beam, keyboard, links
const D = 'dbeam', kindIs = (n) => ({ dynamic: (d) => ({ hidden: d[0x258] !== n }) });
bit(D, 'D Beam', 'dbOn', 'On', 0x76, 6, { keepNext: true }); add(D, 'D Beam', 'dbKind', 'Function', 0x258, { options: list('DJ Gear|Sound EFX|Instrument|Controls'), relayout: true });
[['dbDj', 'DJ Gear', 'Vinyl RPM|Cutting|TT Motor Style|TT Motor Song|Scratch|Tape Rewind'], ['dbFx', 'Sound EFX', 'Chimes|Boeeeen|Bubble|Stream|Pour Bottle|Finger Snaps|Voice One|Voice Aou|Explosion|Gun Shot|Car Engine|Applause|Laughing|Train Horn|Bird|Dog|Seashore|Rain'], ['dbIn', 'Instrument', 'Harp|Marimba|Mandolin|Guitar 1|Guitar 2|Jazz Scat|Bell|Bass Drum|LoFi Rave|Sweep|Beep'], ['dbCo', 'Control', 'Start / Stop|Play / Stop|Fade Out|Auto Fill|Fill Up|Fill Down|ADrum On-Off|ABass On-Off|Acc On-Off|ABs-ADr On-Off|ABs-Acc On-Off|ADr-Acc On-Off|Tempo Up|Tempo Down|Pitch Up|Pitch Down|D Modulation|Cut + Reso Up|Cut + Reso Down|Arpeggio 1 Octave|Arpeggio 2 Octaves|Arpeggio 3 Octaves|Chord 1 Octave|Chord 2 Octaves|Chord 3 Octaves|Minus One|Rotary Slow-Fast']].forEach(([k, l, t], i) => add(D, 'D Beam', k, l, 0x259 + i, { options: list(t), ...kindIs(i) }));
add(D, 'Level', 'dbVol', 'Volume', 0x10, L); add(D, 'Level', 'dbPan', 'Pan', 0x19, PAN); add(D, 'Level', 'dbRev', 'Reverb', 0x22, L); add(D, 'Level', 'dbCho', 'Chorus', 0x2b, L); bit(D, 'Level', 'dbMfx', 'Multi Effect', 0x228, 6); add(D, 'Level', 'dbOut', 'Output', 0x32d, bits(4, 2, [[0, 'Main'], [1, 'Direct']]));
bit(D, 'Expression pedal', 'dbPed', 'Pedal', 0x54, 7, { ...off(0x54, 7), keepNext: true }); add(D, 'Expression pedal', 'dbUp', 'Up', 0x54, { bits: 7, min: 0, max: 127 }); add(D, 'Expression pedal', 'dbDn', 'Down', 0x55, L);
const K = 'keys', KEY = (min, max) => ({ min, max, format: (v) => noteName(v + 24) });
add(K, 'Keyboard', 'kbMode', 'Mode', 0x1f1, { ...bits(5, 3, [[5, 'Whole'], [2, 'Split']]), dynamic: (d) => { const v = d[0x1f1] >> 5; return v === 5 || v === 2 ? {} : { options: [[5, 'Whole'], [2, 'Split'], [v, `Other (${v})`]] }; } }); add(K, 'Keyboard', 'split', 'Main Split', 0x1ed, KEY(5, 78)); bit(K, 'Keyboard', 'u3split', 'Upper 3 Split', 0x1ef, 2, { keepNext: true }); add(K, 'Keyboard', 'split3', 'Upper 3 Split Point', 0x1ee, KEY(6, 79));
add(K, 'Transpose', 'trans', 'Transpose', 0x1dc, { signed: true, min: -6, max: 5, format: sg }); bit(K, 'Transpose', 'trKbd', 'Keyboard', 0x1db, 0); bit(K, 'Transpose', 'trSong', 'Song', 0x1db, 1);
const SWITCH = list('Off|Rotary Slow/Fast|Rotary On/Off|Fade In|Fade Out|Scale Upper|Scale Lower|Half Bar On Fill In|Arranger Hold|Dynamic Arranger|Arranger Chord Off|Arranger Ritard|Arranger Accel|Reset/Start|Keyboard Exchange Upper 2/1|Keyboard Exchange Lower 2/1|Manual Bass / Keyboard Arranger|Piano / Standard|Break Mute');
add(K, 'Switches', 'sw1', 'Switch 1', 0x334, { options: SWITCH }); add(K, 'Switches', 'sw2', 'Switch 2', 0x335, { options: SWITCH }); add(K, 'Switches', 'afArr', 'Aftertouch to Arranger', 0x216, { options: list('Off|Fill Up|Fill|Fill Down|Variation Up|Variation Down|Intro|Ending') });
const LK = 'links'; bit(LK, 'Song', 'songOn', 'Song Link', 0x229, 0, { relayout: true, dynamic: (d) => ({ hidden: !text(d, 0x219, 8) && !bitOf(d, 0x229, 0) }), help: 'The program opens this song. Choose the song on the unit' });
add(LK, 'MIDI set', 'midiSet', 'MIDI Set', 0x241, { options: [[0, 'Off'], ...range(8, (i) => [0x80 + i, `MIDI Set ${i + 1}`])], help: 'The program loads this MIDI set' });
export const songName = (d) => text(d, 0x242, 21) || text(d, 0x219, 8);
export const PARAMS = P, byKey = new Map(P.map((p) => [p.key, p]));
export const SECTIONS = [['parts', 'Parts'], ...PARTS.map((p) => [p.key, p.label]), ['style', 'Style & Arranger'], ['sparts', 'Style Parts'], ['fx', 'Reverb & Chorus'], ['mfx', 'Multi Effect'], ['ifx', 'Input Effect'], ['organ', 'Harmonic Bars'], ['guitar', 'Guitar Mode'], ['voice', 'Vocal: Voice'], ['harmony', 'Vocal: Harmony'], ['dbeam', 'D Beam'], ['keys', 'Keyboard & Switches'], ['links', 'Links']].map(([key, label]) => ({ key, label }));
export const known = (a, b, c) => toneIndex.has(toneKey(a, b, c));
