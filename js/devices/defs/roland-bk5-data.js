// The Performance of the Roland BK-5 (OS 1.05). Every place was found in the unit's own OS by using its pages in an emulator, and what it takes by
// MIDI by reading the record after each message (docs/devices/roland-bk5.md). Data of the editor = the record as the unit holds it (2560 bytes),
// then the name (256 bytes). A file (.UPS) holds a list of performances: for each its name and 996 bytes of the record (PLACES).
// Bytes without a setting here stay as they are. The effects are those of the G-70 (same types, parameters, ranges and texts in both OS).
import { readText } from '../../core/model/memmap.js';
import { noteName } from './roland-vsynthxt.js';
import { MFX, REVERB, CHORUS, MFXORDER, valueUi, REVORDER, CHOORDER, setReverb, setChorus, setMfx } from './roland-g70-data.js';
import { TONES, DRUMS, RHYTHMS, MITONES, PLACES, INIT } from './roland-bk5-fw.js';
import { SWITCHES as REMOTE, switchMessage } from './roland-arranger-remote.js';

export { MFX, MFXORDER, REVERB, CHORUS };
export const REVENGINE = REVERB.map((_r, t) => { const d = new Uint8Array(0x200); setReverb(d, t); return d[0x100]; }), CHOENGINE = CHORUS.map((_c, t) => { const d = new Uint8Array(0x200); setChorus(d, t); return d[0x12c]; });
export const RECORD = 0xa00, NAME = 256, SHOWN = 31, SIZE = RECORD + NAME, MAGIC = 'PRFS_BK5Ver01.00', FILED = 996, ITEM = NAME + FILED;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i)), hex = (s) => s.match(/../g).map((x) => parseInt(x, 16)), list = (s) => s.split('|').map((t, i) => [i, t]);
const rows = (s) => s.split('|').map((t) => { const [name, ...n] = t.split(','); return [name, ...n.map(Number)]; });
/** Place in the record of each byte of a file. */
export const MAP = PLACES.split(' ').flatMap((r) => { const [a, n] = r.split('+').map((x) => parseInt(x, 16)); return range(n, (i) => a + i); });
const zeroText = (d, at, n) => { const t = readText(d, at, n), i = t.indexOf('\0'); return (i < 0 ? t : t.slice(0, i)).trimEnd(); };
function putText(d, at, n, t) { const s = String(t ?? ''); for (let i = 0; i < n; i++) { const c = i < s.length && i < n - 1 ? s.charCodeAt(i) : 0; d[at + i] = c && (c < 32 || c > 126) ? 63 : c; } return d; }
export const nameOf = (d) => zeroText(d, RECORD, NAME), setName = (d, t) => putText(d, RECORD, NAME, t);
const INITBYTES = hex(INIT.replace(/\*(\w+)\.(\w\w) /g, (_m, n, v) => v.repeat(parseInt(n, 16))));
export const initPerformance = (name = 'New Performance') => { const d = new Uint8Array(SIZE); d.set(INITBYTES); return setName(d, name); };

// ------------------------------------------------------------------ files
const word = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
export function fromItem(item) { const d = initPerformance(''); d.set(item.subarray(0, NAME), RECORD); MAP.forEach((m, i) => { d[m] = item[NAME + i]; }); return d; }
export function toItem(d) { const o = new Uint8Array(ITEM); o.set(d.subarray(RECORD, SIZE)); MAP.forEach((m, i) => { o[NAME + i] = d[m]; }); return o; }
/** The performances of a .UPS file, or null: [data, ...]. */
export function readFile(bytes) {
  if (!bytes || bytes.length < 32 || String.fromCharCode(...bytes.slice(0, 16)) !== MAGIC || String.fromCharCode(...bytes.slice(16, 20)) !== 'PERF') return null;
  const n = word(bytes, 24); if (word(bytes, 28) !== FILED || word(bytes, 20) !== 8 + n * ITEM || bytes.length < 32 + n * ITEM) return null;
  return range(n, (i) => fromItem(bytes.subarray(32 + i * ITEM, 32 + (i + 1) * ITEM)));
}
export function writeFile(all) {
  const o = new Uint8Array(32 + all.length * ITEM), v = new DataView(o.buffer); o.set(Array.from(`${MAGIC}PERF`, (c) => c.charCodeAt(0)));
  v.setUint32(20, 8 + all.length * ITEM); v.setUint32(24, all.length); v.setUint32(28, FILED); all.forEach((d, i) => o.set(toItem(d), 32 + i * ITEM)); return o;
}
/** What makes a performance: the bytes that a file holds. */
export const content = (d) => toItem(d).subarray(NAME);

// ------------------------------------------------------------------ parts and tones
const TONEROWS = TONES.map(([g, s]) => [g, rows(s)]);
// The number after the last tone of a group is the first tone of the next group (tone list of the Owner's Manual), and the nine tones at these places
// are not in the list: the table from the OS had them the other way round.
{
  const rest = TONEROWS[9][1], FIRST = [null, [12, 4, 16], [65, 4, 29], [16, 4, 24], [16, 4, 48], [0, 4, 66], [4, 4, 81], [0, 4, 89], [0, 4, 114]], last = TONEROWS.slice(0, 9).map(([, l]) => l.pop());
  FIRST.forEach((a, g) => { if (!a) return; const i = rest.findIndex((t) => a.every((x, k) => t[k + 1] === x)); TONEROWS[g][1].unshift([...rest.splice(i, 1)[0].slice(0, 4), last[g - 1][4]]); }); rest.unshift(...last);
}
export const GROUPS = [...TONEROWS.slice(0, 9).map(([g]) => g), 'Drums', TONEROWS[9][0]];
/** name, CC 0, CC 32, program, group, number on the unit */
export const FLAT = [...TONEROWS.slice(0, 9).flatMap(([, l], g) => l.map((t) => [...t.slice(0, 4), g, t[4]])), ...rows(DRUMS).map((t) => [...t, 9, 0]), ...TONEROWS[9][1].map((t) => [...t.slice(0, 4), 10, 0])];
const OLDTONES = 'Jazz Gt.,48,4,26|Warm JP STR,80,4,89|Overdrive1,49,4,29|Alto Sax,80,4,65|JC ChrusGt,55,4,27|TC RearPk,57,4,27|Soprano Sax2,80,4,64|ClassicPiano,80,4,0|Clav. 2,24,4,7|St. Brass ff,1,4,61|Wurly,84,4,4|Acc. Master,50,4,21|Trombone 1,48,4,57|FlugelHorn,55,4,56|PedalSteel,50,4,26|JzVoiceBap,54,4,53|Syn.Strings1,11,4,50|Flute Exp,49,4,73|Brite Piano,46,4,0|Mandolin Tr.,18,2,25|More Drive,51,4,29|Mellow Harm,50,4,22|OB Soft Pad,4,4,89|St.BoysChoir,12,4,52|St.Orch Brs2,37,4,61|B3 Sermon,89,4,17|Kanoun,116,4,98|Vibraphone w,9,4,11|St.Pizzicato,2,4,45|JzVoiceDat,53,4,53|Super Poly,3,4,90|Clav. 2,4,2,7|Acc. Classic,51,4,21|Italian Folk,24,4,21|Clav. 2,0,2,7|XV Organ,84,4,18|Choir Aahs,48,4,52|ChorusAahs,53,4,52|Overdrive2,50,4,29|Perc.Organ 3,35,4,17|LP Chorus,55,4,29|Folk Violin,116,4,40|JC CleanGt,52,4,27|TC Cln ff,58,4,27|Syn Vox Pad,80,4,54|Clean Half,49,4,27';
const toneKey = (a, b, c) => a * 16384 + b * 128 + c, toneIndex = new Map(FLAT.map((t, i) => [toneKey(t[1], t[2], t[3]), i]));
const TONELISTS = GROUPS.map((_g, g) => FLAT.map((t, i) => [i, t]).filter(([, t]) => t[4] === g).map(([i, t]) => [i, t[5] ? `${String(t[5]).padStart(4, '0')} ${t[0]}` : g === 10 ? `${t[0]} (${t[1]}/${t[2]}/${t[3] + 1})` : t[0]])), ALLTONES = TONELISTS.flat();
// tone numbers of older models that the performances from Roland use, with the tones that the unit takes for them (read from its display)
const OLD = new Map(rows(OLDTONES).map(([n, a, b, c]) => [toneKey(a, b, c), n]));
export const PARTS = [
  { key: 'u1', label: 'Upper 1', i: 0, n: 0, ch: 3, on: 0, tone: 0x77 }, { key: 'u2', label: 'Upper 2', i: 1, n: 1, ch: 5, on: 1, tone: 0x7a },
  { key: 'lw', label: 'Lower', i: 3, n: 3, ch: 10, on: 3, tone: 0x80 }, { key: 'mi', label: 'Melody Intelligence', i: 7, n: 7, ch: 14, on: 7, tone: 0x8c },
];
/** The Basic channel from the factory, 13. */
const BASIC = 12;
export const STYLEPARTS = [['Acc. Drums', 9], ['Acc. Bass', 1], ['Accomp 1', 0], ['Accomp 2', 2], ['Accomp 3', 4], ['Accomp 4', 6], ['Accomp 5', 7], ['Accomp 6', 8]];
export const isDrums = (cc0) => cc0 === 111 || cc0 === 120, known = (a, b, c) => toneIndex.has(toneKey(a, b, c));
export const toneAt = (d, at) => toneIndex.get(toneKey(d[at] & 127, d[at + 1] & 127, d[at + 2] & 127)) ?? -1, toneName = (d, at) => FLAT[toneAt(d, at)]?.[0] ?? OLD.get(toneKey(d[at] & 127, d[at + 1] & 127, d[at + 2] & 127)) ?? `Tone ${d[at] & 127}/${d[at + 1]}/${d[at + 2] + 1}`;
const bitOf = (d, at, b) => (d[at] >> b) & 1, setBit = (d, at, b, v) => { d[at] = (d[at] & ~(1 << b)) | ((v ? 1 : 0) << b); };
function putTone(d, p, bytes) { d.set(bytes, p.tone); setBit(d, 0x338, p.n, bytes[0] === 111); }

// ------------------------------------------------------------------ messages: control changes on the channel of the part, and data of the sound engine
const engine = (a, ...bytes) => { const t = [0x18, 0, a >> 7, a & 127, ...bytes]; return [0xf0, 0x41, 0x10, 0, 0, 0x54, 0x12, ...t, (128 - (t.reduce((x, y) => x + y, 0) % 128)) & 127, 0xf7]; };
const nib = (v) => [8, (v >> 8) & 15, (v >> 4) & 15, v & 15], word16 = (d, at) => d[at] + 256 * d[at + 1];
const A = { cho: 4 << 7, rev: 6 << 7, mfx: 2 << 7 };
const status = (p) => 0xb0 | p.ch, cc = (p, n) => (v) => [[status(p), n, v & 127]], ccAt = (p, n, at) => (_v, _c, d) => [[status(p), n, d[at] & 127]];
const rpn = (p, n, hi, lo = 0) => [[status(p), 0x65, 0, 0x64, n, 0x06, hi, 0x26, lo, 0x65, 0x7f, 0x64, 0x7f]];
const coarseTune = (p, v) => rpn(p, 2, v, v); // the sound takes the first byte, the performance of the unit the second
export const toneMessages = (p, d) => [[status(p), 0, d[p.tone] & 127], [status(p), 32, d[p.tone + 1] & 127], [0xc0 | p.ch, d[p.tone + 2] & 127]];
const EDITS = [[0xd6, 'Cutoff', 74], [0xdd, 'Resonance', 71], [0xe4, 'Attack', 73], [0xea, 'Decay', 75], [0xf0, 'Release', 72], [0xc4, 'Vibrato Rate', 76], [0xca, 'Vibrato Depth', 77], [0xd0, 'Vibrato Delay', 78]];
const PORTA = { 0: 0x1e8, 1: 0x1e9, 3: 0x386 }, COARSE = { 0: 0x388, 1: 0x1ea, 3: 0x38b }, MONO = { 0: 5, 1: 4, 3: 2 };
// the equalizer and the multi effect switch of a part have no message: engine data from MIDI IN goes to the parts of songs, not to the keyboard parts
const effectOf = { rev: (d) => [engine(A.rev, d[0x100], bitOf(d, 0xff, 0) ? d[0x101] : 0, 0, ...range(20, (i) => nib(word16(d, 0x102 + 2 * i))).flat())], cho: (d) => [engine(A.cho, d[0x12c], bitOf(d, 0x12b, 0) ? d[0x12d] : 0, d[0x12e], 0, ...range(20, (i) => nib(word16(d, 0x12f + 2 * i))).flat())],
  mfx: (d) => [engine(A.mfx, d[0x157], d[0x15a], d[0x15b], d[0x15c], 0, 0x40, 0, 0x40, 0, 0x40, 0, 0x40, 0, 0, 0, 0, 0, ...range(30, (i) => nib(word16(d, 0x15d + 2 * i))).flat())] };
/** All that a keyboard part takes by MIDI. */
export const partMessages = (p, d) => [...toneMessages(p, d), [status(p), 7, d[p.i] & 127], [status(p), 10, d[0x11 + p.i] & 127], [status(p), 91, d[0x1a + p.i] & 127], [status(p), 93, d[0x23 + p.i] & 127], ...(p.n < 7 ? [
  ...EDITS.map(([at, , n]) => [status(p), n, d[at + p.n]]), [status(p), 16, d[0xf6 + p.n]], [status(p), 5, d[PORTA[p.n]]], bitOf(d, 0x76, MONO[p.n]) ? [status(p), 126, 1] : [status(p), 127, 0],
  ...rpn(p, 0, d[0x1dd + p.n]), ...coarseTune(p, d[COARSE[p.n]]), ...rpn(p, 1, d[COARSE[p.n] + 1], d[COARSE[p.n] + 2])] : [])];
export const liveMessages = (d) => [...effectOf.rev(d), ...effectOf.cho(d), ...effectOf.mfx(d), ...PARTS.flatMap((p) => partMessages(p, d)), ...STYLEPARTS.map(([, ch], i) => [0xb0 | ch, 7, d[8 + i] & 127])];

// ------------------------------------------------------------------ parameters
const P = [], silent = () => [], ONOFF = [[0, 'Off'], [1, 'On']], sg = (v) => (v > 0 ? `+${v}` : String(v)), panText = (v) => (v < 64 ? `L${Math.min(63, 64 - v)}` /* as its page: 0 and 1 both show L63 */ : v > 64 ? `R${v - 64}` : '0');
const add = (section, group, key, label, offset, more = {}) => P.push({ key, section, group, label, offset, send: silent, ...more });
const bit = (section, group, key, label, at, shift, more = {}) => add(section, group, key, label, at, { shift, bits: 1, options: ONOFF, control: 'switch', ...more }), off = (at, shift) => ({ shift: undefined, bits: undefined, get: (d) => 1 - bitOf(d, at, shift), set: (d, v) => setBit(d, at, shift, !v) });
const C40 = { bias: 64, min: -64, max: 63, format: sg }, L = { min: 0, max: 127 }, L7 = { ...L, bits: 7 } /* bit 7 is a mark of the unit that changes nothing on its pages */, PAN = { min: 0, max: 127, format: panText }, bits = (s, n, options) => ({ shift: s, bits: n, options }), ASSIGN3 = [[0, 'Auto'], [1, 'On'], [2, 'Off']], DB = { min: -15, max: 15, bias: 15, format: (v) => `${sg(v)} dB` };
const fineRaw = (v) => Math.min(16383, Math.round((v + 100) * 81.92)), fine = (raw) => Math.max(-100, Math.min(100, Math.round(raw / 81.92) - 100));

function tone(p) {
  const s = p.key, at = p.tone, cur = (d) => (s === 'mi' && d[at] & 128 ? -2 : toneAt(d, at)), AUTO = s === 'mi' ? [[-2, 'From the type']] : [], group = (d) => { const i = cur(d); return i < 0 ? i : FLAT[i][4]; };
  const put = (d, i) => { if (i === -2) miTone(d); else if (FLAT[i]) putTone(d, p, FLAT[i].slice(1, 4)); }, gl = [...AUTO, ...GROUPS.map((t, i) => [i, t])], send = (_v, _c, d) => toneMessages(p, d);
  add(s, 'Tone', `${s}group`, 'Tone Group', at, { options: gl, relayout: true, dynamic: (d) => (group(d) === -1 ? { options: [[-1, 'Other'], ...gl] } : {}), get: group, set: (d, v) => { if (v === group(d) || v === -1) return; put(d, v === -2 ? -2 : TONELISTS[v][0][0]); }, send });
  add(s, 'Tone', `${s}tone`, 'Tone', at, { options: [...(AUTO.length ? [[-2, 'From the type']] : []), [-1, 'Another tone'], ...ALLTONES], relayout: true, dynamic: (d) => { const g = group(d); return g === -2 ? { options: [[-2, toneName(d, at)]] } : { options: g === -1 ? [[-1, toneName(d, at)]] : TONELISTS[g] }; }, get: cur, set: (d, v) => { if (v !== cur(d)) put(d, v); }, send });
}
const TYPETONES = MITONES.split('|').map(hex), miTone = (d) => d.set(TYPETONES[d[0x223]]?.slice(3) ?? [0x80, 4, 0], 0x8c);
for (const p of PARTS) {
  const s = p.key, n = p.n, live = (f) => ({ send: f });
  bit(s, 'Tone', `${s}on`, 'On', 0x1ef, p.on, { keepNext: true, ...(s === 'u1' ? { help: 'With Upper 1 and Upper 2 off, the unit switches Upper 1 on when it loads the performance' } : s === 'u2' ? { help: 'With Upper 1 off, the unit gives the sound of Upper 2 to Upper 1 when it loads the performance' } : {}) }); tone(p);
  add(s, 'Tone', `${s}ch`, 'MIDI Channel', 0, { readOnly: true, options: [[p.ch, String(p.ch + 1)]], get: () => p.ch, set: () => {}, help: 'The factory channel of this part. The editor sends on it' });
  add(s, 'Level', `${s}vol`, 'Volume', p.i, { ...L7, ...live(cc(p, 7)) }); add(s, 'Level', `${s}pan`, 'Pan', 0x11 + p.i, { ...PAN, bits: 7, ...live(cc(p, 10)) });
  add(s, 'Level', `${s}rev`, 'Reverb', 0x1a + p.i, { ...L7, ...live(cc(p, 91)) }); add(s, 'Level', `${s}cho`, 'Chorus', 0x23 + p.i, { ...L7, ...live(cc(p, 93)) });
  if (n < 7) {
    bit(s, 'Level', `${s}mfx`, 'Multi Effect', 0x228, n);
    EDITS.forEach(([at, label, nr]) => add(s, 'Tone edit', `${s}e${nr}`, label, at + n, { ...C40, ...live(ccAt(p, nr, at + n)) })); add(s, 'Tone edit', `${s}c1`, 'C1', 0xf6 + n, { ...L, help: 'The setting C1 of Tone Edit on the unit (CC 16)', ...live(cc(p, 16)) });
    add(s, 'Pitch', `${s}oct`, 'Octave', 0x239 + n, { signed: true, min: -4, max: 4, format: sg });
    const c = COARSE[n]; add(s, 'Pitch', `${s}coarse`, 'Coarse Tune', c, { bias: 64, min: -24, max: 24, format: sg, send: (_v, _c, d) => coarseTune(p, d[c]) });
    add(s, 'Pitch', `${s}fine`, 'Fine Tune', c + 1, { size: 2, min: -100, max: 100, format: sg, get: (d) => fine(d[c + 1] * 128 + d[c + 2]), set: (d, v) => { if (v === fine(d[c + 1] * 128 + d[c + 2])) return; const r = fineRaw(v); d[c + 1] = r >> 7; d[c + 2] = r & 127; }, send: (_v, _c, d) => rpn(p, 1, d[c + 1], d[c + 2]) });
    add(s, 'Pitch', `${s}mono`, 'Mode', 0x76, { ...bits(MONO[n], 1, [[0, 'Poly'], [1, 'Mono']]), ...(s === 'lw' ? { help: 'Works at once by MIDI. The unit starts each performance with Poly here' } : {}), send: (v) => [v ? [status(p), 126, 1] : [status(p), 127, 0]] }); add(s, 'Pitch', `${s}porta`, 'Portamento Time', PORTA[n], { ...L, ...live(cc(p, 5)) });
    add(s, 'Pitch', `${s}bend`, 'Bender Range', 0x1dd + n, { min: 0, max: 24, send: (v) => rpn(p, 0, v) });
    const lo = n < 3 ? 1 : 0, sh = n < 3 ? 2 * n : 2; [['Bender', 0x235], ['Modulation', 0x233], ['Hold Pedal', 0x237]].forEach(([label, at]) => add(s, 'Controllers', `${s}${label[0]}as`, label, at + lo, bits(sh, 2, ASSIGN3)));
    if (s === 'lw') bit(s, 'Controllers', 'lwhold', 'Lower Hold', 0x222, 0, { set: (d, v) => { if (v === bitOf(d, 0x222, 0)) return; setBit(d, 0x222, 0, v); setBit(d, 0x1f1, 0, d[0x222] & 3); }, help: 'The lower tones sound until you play other keys' });
  } else add(s, 'Controllers', 'miHas', 'Hold Pedal', 0x237, bits(0, 2, ASSIGN3));
  const f = 0x34 + 2 * p.i; bit(s, 'Expression pedal', `${s}ped`, 'Pedal', f, 7, { ...off(f, 7), keepNext: true }); if (n < 7) { add(s, 'Expression pedal', `${s}pup`, 'Up', f, { bits: 7, min: 0, max: 127 }); add(s, 'Expression pedal', `${s}pdn`, 'Down', f + 1, L); }
  if (n < 7) {
    const fixed = (d) => bitOf(d, 0x37f, n); add(s, 'Key touch', `${s}curve`, 'Curve', 0x56 + n, { options: [[3, 'Fixed'], [0, 'Low'], [1, 'Medium'], [2, 'High']], relayout: true, get: (d) => (fixed(d) ? 3 : (d[0x56 + n] >> 3) & 3), set: (d, v) => { setBit(d, 0x37f, n, v === 3); if (v < 3) d[0x56 + n] = (d[0x56 + n] & ~0x18) | (v << 3); } });
    add(s, 'Key touch', `${s}fix`, 'Fixed Value', 0x380 + n, { min: 1, max: 127, dynamic: (d) => ({ hidden: !fixed(d) }) });
    add(s, 'Key touch', `${s}vmin`, 'Velocity Min', 0xab + n, { min: 1, max: 126, help: 'The part plays from this velocity', dynamic: (d) => ({ hidden: !!fixed(d) }) }); add(s, 'Key touch', `${s}vmax`, 'Velocity Max', 0xb3 + n, { min: 2, max: 127, help: 'The part plays up to this velocity', dynamic: (d) => ({ hidden: !!fixed(d) }) });
    const e = 0x34d + 8 * n, hz = (t) => ({ options: list(t).map(([i, x]) => [i, `${x} Hz`]) }), E = 'Equalizer';
    bit(s, E, `${s}eqOn`, 'On', e, 0, { keepNext: true }); add(s, E, `${s}eqLf`, 'Low Freq', e + 1, { ...hz('90|150|180|300|360|600') }); add(s, E, `${s}eqLg`, 'Low Gain', e + 2, DB);
    add(s, E, `${s}eqMf`, 'Mid Freq', e + 3, { ...hz('200|250|315|400|500|630|800|1000|1250|1600|2000|2500|3150|4000|5000|6300|8000') }); add(s, E, `${s}eqMg`, 'Mid Gain', e + 4, DB); add(s, E, `${s}eqMq`, 'Mid Q', e + 5, { options: list('0.5|1.0|2.0|4.0|8.0') });
    add(s, E, `${s}eqHf`, 'High Freq', e + 6, { ...hz('1500|2000|3000|4000|6000|8000|12000') }); add(s, E, `${s}eqHg`, 'High Gain', e + 7, DB);
  }
}
add('mi', 'Intelligence', 'miType', 'Type', 0x223, { options: list('Duet|Organ|Combo|Strings|Choir|Block|Big Band|Country|Traditional|Broadway|Gospel|Romance|Latin|Country Guitar|Country Ballad|Waltz Organ|Octave 1|Octave 2'), relayout: true, set: (d, v) => { if (v === d[0x223]) return; d[0x223] = v; if (d[0x8c] & 128) miTone(d); }, send: (_v, _c, d) => toneMessages(PARTS[3], d), help: 'On the unit a new type also changes the tone of Upper 1' });
add('mi', 'Intelligence', 'miThr', 'Threshold', 0x224, { ...L, format: (v) => (v ? String(v) : 'Off'), help: 'The key velocity from which the second notes play' });

// ---- rhythm and arranger
const S = 'style', NUMBERS = new Map(RHYTHMS.split('|').map((t) => { const i = t.indexOf(','); return [t.slice(i + 1), Number(t.slice(0, i))]; }));
const RHYTHMLIST = [...NUMBERS.keys()].sort((a, b) => a.localeCompare(b)), PATH = 0x400, SONG = 0x500, LONG = 256;
export const rhythmFile = (d) => zeroText(d, PATH, LONG), rhythmName = (d) => rhythmFile(d).replace(/^.*[\\/]/, '').replace(/\.stl$/i, ''), songFile = (d) => zeroText(d, SONG, LONG);
add(S, 'Rhythm', 'rhythm', 'Rhythm', PATH, { options: list(RHYTHMLIST.join('|')), relayout: true, get: (d) => RHYTHMLIST.findIndex((t) => `${t}.STL` === rhythmFile(d)), dynamic: (d) => (RHYTHMLIST.some((t) => `${t}.STL` === rhythmFile(d)) ? {} : { options: [[-1, rhythmName(d) || 'None'], ...list(RHYTHMLIST.join('|'))] }), set: (d, v) => { const t = RHYTHMLIST[v]; if (!t || `${t}.STL` === rhythmFile(d)) return; putText(d, PATH, LONG, `${t}.STL`); const n = NUMBERS.get(t); d[0xa7] = n >> 8; d[0xa8] = n & 255; }, help: 'The unit finds the rhythm by its file name. The list has the rhythms that its Music Assistant uses' });
add(S, 'Rhythm', 'section', 'Section', 0xa9, { options: list('Main|Intro|Ending') }); add(S, 'Rhythm', 'variation', 'Variation', 0xaa, { options: list('1|2|3|4') }); add(S, 'Rhythm', 'tempo', 'Tempo', 0xc3, { min: 20, max: 250, unit: ' BPM' });
bit(S, 'Rhythm', 'syncStart', 'Sync Start', 0x1f5, 2); bit(S, 'Rhythm', 'syncStop', 'Sync Stop', 0x1f5, 1);
const ARR = [[4, 0, 0], [2, 2, 0], [2, 0, 0], [1, 0, 0], [0, 0, 1]]; // chord bits, bit 1 of 339, bit 7 of 1F3
add(S, 'Arranger', 'zone', 'Zone', 0x1f5, bits(6, 2, [[0, 'Off'], [1, 'Right'], [2, 'Left'], [3, 'Whole']]));
add(S, 'Arranger', 'arrType', 'Type', 0x1f1, { options: list('Standard|Pianist 1|Pianist 2|Intelligent|Easy'), get: (d) => { const c = (d[0x1f1] >> 2) & 7; return c === 2 ? (bitOf(d, 0x339, 1) ? 1 : 2) : ARR.findIndex(([x]) => x === c); }, set: (d, v) => { const [c, p, e] = ARR[v] ?? ARR[0]; d[0x1f1] = (d[0x1f1] & ~0x1c) | (c << 2); setBit(d, 0x339, 1, p); setBit(d, 0x1f3, 7, e); }, help: 'How the unit finds the chords' });
bit(S, 'Arranger', 'arrHold', 'Arranger Hold', 0x1f1, 1); bit(S, 'Arranger', 'bassInv', 'Bass Inversion', 0x1f3, 3);
add(S, 'Arranger', 'accel', 'Accel / Ritard', 0x1e6, { min: 5, max: 92, unit: ' %', help: 'How far the tempo changes' }); add(S, 'Arranger', 'cpt', 'CPT', 0x1e7, { min: 0, max: 255, format: (v) => String(15 * v), help: 'How long a tempo change takes, in clocks' });
bit(S, 'Fill in', 'autoFill', 'Auto Fill In', 0x339, 0); bit(S, 'Fill in', 'halfBar', 'Half Bar', 0x1f5, 3); bit(S, 'Fill in', 'fillRit', 'Fill Ritardando', 0x1f3, 2, { keepNext: true }); add(S, 'Fill in', 'fillAmt', 'Amount', 0x1e5, { min: 5, max: 92, unit: ' %' });
STYLEPARTS.forEach(([t, ch], i) => { const f = 0x44 + 2 * i; bit('sparts', t, `s${i}on`, 'On', 0x5e + i, 7, { ...off(0x5e + i, 7), help: 'Reaches the unit by MIDI when its Basic channel receives (MENU, MIDI, Edit System, Basic: Rx On)', send: (v) => [switchMessage(BASIC, REMOTE.find(([n]) => n === t)[2], v)] }); add('sparts', t, `s${i}vol`, 'Volume', 8 + i, { ...L7, send: (v) => [[0xb0 | ch, 7, v]] }); bit('sparts', t, `s${i}ped`, 'Expression Pedal', f, 7, off(f, 7)); });

// ---- effects: a new type starts with its usual settings, as on the unit
// some files hold a value that the type does not have: it shows as it is
const withValue = (u, v) => (v >= u.min && v <= u.max ? u : u.options ? { ...u, max: Math.max(v, u.max), options: [...u.options, [v, `Other (${v})`]] } : { ...u, max: Math.max(v, u.max), format: (x) => (x <= u.max ? u.format(x) : String(x)) });
const values = (s, g, k, at, count, of, send) => range(count, (i) => add(s, g, `${k}${i}`, `Value ${i + 1}`, at + 2 * i, { size: 2, littleEndian: true, min: 0, max: 2600, dynamic: (d) => { const p = of(d)?.[i]; return !p || p[5] ? { hidden: true } : { label: p[0], ...withValue(valueUi(p), word16(d, at + 2 * i)) }; }, send: (_v, _c, d) => send(i, d) }));
const typeParam = (s, g, k, at, names, set) => add(s, g, k, 'Type', at, { options: names.map((n, i) => [i, n]), relayout: true, get: (d) => d[at], set: (d, v) => { if (v !== d[at]) set(d, v); }, send: (_v, _c, d) => effectOf[s === 'mfx' ? 'mfx' : k.slice(0, 3)](d), help: 'A new type starts with its usual settings' });
const all = (k) => (_v, _c, d) => effectOf[k](d);
bit('fx', 'Reverb', 'revOn', 'On', 0xff, 0, { keepNext: true, send: all('rev') }); typeParam('fx', 'Reverb', 'revType', 0xfe, REVERB.map((x) => x[0]), setReverb); add('fx', 'Reverb', 'revLevel', 'Level', 0x101, { ...L, send: all('rev') }); values('fx', 'Reverb', 'rev', 0x102, 10, (d) => REVORDER[d[0xfe]], (i, d) => [engine(A.rev + 3 + 4 * i, ...nib(word16(d, 0x102 + 2 * i)))]);
bit('fx', 'Chorus', 'choOn', 'On', 0x12b, 0, { keepNext: true, send: all('cho') }); typeParam('fx', 'Chorus', 'choType', 0x12a, CHORUS.map((x) => x[0]), setChorus); add('fx', 'Chorus', 'choLevel', 'Level', 0x12d, { ...L, send: all('cho') }); add('fx', 'Chorus', 'choOut', 'Output', 0x12e, { options: list('Main|Reverb|Main + Reverb'), send: all('cho') }); values('fx', 'Chorus', 'cho', 0x12f, 14, (d) => CHOORDER[d[0x12a]], (i, d) => [engine(A.cho + 4 + 4 * i, ...nib(word16(d, 0x12f + 2 * i)))]);
bit('mfx', 'Multi effect', 'mfxOn', 'On', 0x1f5, 0, { keepNext: true }); typeParam('mfx', 'Multi effect', 'mfxType', 0x157, MFX.map((x) => x[0]), setMfx(0x157)); values('mfx', 'Multi effect', 'mfx', 0x15d, 30, (d) => MFXORDER[d[0x157]], (i, d) => [engine(A.mfx + 0x11 + 4 * i, ...nib(word16(d, 0x15d + 2 * i)))]);
[['mfxDry', 'Dry', 1], ['mfxCho', 'Chorus', 2], ['mfxRev', 'Reverb', 3]].forEach(([k, l, i]) => add('mfx', 'Sends', k, l, 0x159 + i, { ...L, send: (v) => [engine(A.mfx + i, v)] }));

// ---- keyboard and links
const K = 'keys';
add(K, 'Keyboard', 'kbMode', 'Mode', 0x1f1, { ...bits(5, 3, [[5, 'Whole'], [2, 'Split']]), dynamic: (d) => { const v = d[0x1f1] >> 5; return v === 5 || v === 2 ? {} : { options: [[5, 'Whole'], [2, 'Split'], [v, `Other (${v})`]] }; } }); add(K, 'Keyboard', 'split', 'Split Point', 0x1ed, { min: 13, max: 71, format: (v) => noteName(v + 24) });
add(K, 'Key', 'trans', 'Key', 0x1dc, { signed: true, min: -6, max: 5, format: sg, help: 'Transpose, in semitones' }); add(K, 'Key', 'transFor', 'Mode', 0x1db, bits(0, 2, [[3, 'Song + Keyboard'], [1, 'Keyboard'], [2, 'Song'], [0, 'None']]));
bit(K, 'Song', 'songOn', 'Song Link', 0x229, 0, { relayout: true, dynamic: (d) => (songFile(d) || bitOf(d, 0x229, 0) ? { label: `Song: ${songFile(d).replace(/^.*[\\/]/, '') || 'none'}` } : { hidden: true }), help: 'The performance opens this song. Choose the song on the unit' });
export const PARAMS = P, byKey = new Map(P.map((p) => [p.key, p]));
export const SECTIONS = [['parts', 'Parts'], ...PARTS.map((p) => [p.key, p.label]), ['style', 'Rhythm & Arranger'], ['sparts', 'Rhythm Parts'], ['fx', 'Reverb & Chorus'], ['mfx', 'Multi Effect'], ['keys', 'Keyboard']].map(([key, label]) => ({ key, label }));
