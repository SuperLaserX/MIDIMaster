// Roland SPD-SX (OS 1.10): the files on its drive, in the folder Roland/SPD-SX: 100 kits (KIT/kit000.spd to kit099.spd), the setup (SYSTEM/sysparam.spd),
// the names of its 20 tags, and for each wave a file of settings (WAVE/PRM) and the sound (WAVE/DATA). Text with a tag for every value, written here byte for byte
// as the unit writes it, read with the unit's own limits (run in an emulator: tools/roland/td/spdsx_unit.py). In the editor a value is two bytes, high byte first.
import * as D from './roland-spdsx-data.js';

export const KITS = 100, PADS = 15, WAVES = 10000, PLACES = ['PAD 1', 'PAD 2', 'PAD 3', 'PAD 4', 'PAD 5', 'PAD 6', 'PAD 7', 'PAD 8', 'PAD 9', 'TRIG 1', 'TRIG 2', 'TRIG 3', 'TRIG 4', 'FS 1', 'FS 2'];
export const ROOT = ['Roland', 'SPD-SX'], SYSTEM_FILE = 'SYSTEM/sysparam.spd', TAG_FILE = 'SYSTEM/tag_list.spd', LIST_FILE = 'SYSTEM/wavelist_name.spd', PROTECT_FILE = 'SYSTEM/protect.spd';
const two = (n) => String(n).padStart(2, '0'), upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const kitFile = (k) => `KIT/kit${String(k).padStart(3, '0')}.spd`;
export const waveFile = (n) => `WAVE/PRM/${two(Math.floor(n / 100))}/${two(n % 100)}.spd`;
/** Where a wave's sound is, from WAVE/DATA. */
export const soundPath = (n) => `${two(Math.floor(n / 100))}/${String(n).padStart(4, '0')}.WAV`;

// ---------------------------------------------------------------- values of two bytes
export const get = (d, i) => ((((d[2 * i] << 8) | d[2 * i + 1]) << 16) >> 16);
export const put = (d, i, v) => { d[2 * i] = (v >> 8) & 255; d[2 * i + 1] = v & 255; };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** The parts of a file in order: { rows, at: its first value, tag, inside: it stands within the part before it }. */
function parts(list) { let at = 0; return list.flatMap(([tag, rows, count = 1, inside = false]) => upTo(count).map((n) => { const p = { tag, rows, at, n, inside }; at += rows.length; return p; })); }
export const KIT_PARTS = parts([['KitPrm', D.KIT], ['PadPrm', D.PAD, PADS, true]]);
export const SYSTEM_PARTS = parts([['SetupPrm', D.SETUP], ['IntPad', D.INT, 9, true], ['ExtPad', D.EXT, 4, true], ['SysPrm', D.SYS], ['KitChainPrm', []], ['KitChain', D.CHAIN, 8, true], ['MEfctPrm', D.MASTER]]);
const sizeOf = (list) => 2 * (list.at(-1).at + list.at(-1).rows.length);
// The editor's own last byte: the pad the Pad tab shows, the kit chain the Kit chains tab shows.
export const KIT = sizeOf(KIT_PARTS) + 1, SYSTEM = sizeOf(SYSTEM_PARTS) + 1;
export const padAt = (p) => KIT_PARTS[p + 1].at;
/** The place of a value by its tag in a part. */
export const indexOf = (rows, tag) => rows.findIndex((r) => r[0] === tag);
export const kitAt = (tag) => indexOf(D.KIT, tag);
const of = (tag, n = 0) => SYSTEM_PARTS.find((p) => p.tag === tag && p.n === n);
export const systemAt = (part, tag, n = 0) => { const p = of(part, n); return p.at + indexOf(p.rows, tag); };

// ---------------------------------------------------------------- effects: 20 values whose meaning and limits the type decides
export const FX_COUNT = 20;
/** The effect places: { type: the value that holds the type, prm(i): value i }. */
export const FX = { fx1: kitFx('Fx1'), fx2: kitFx('Fx2'), master: { type: systemAt('MEfctPrm', 'FxType'), prm: (i) => systemAt('MEfctPrm', `FxPrm${i}`) } };
function kitFx(k) { return { type: indexOf(D.KIT, `${k}Type`), prm: (i) => indexOf(D.KIT, `${k}Prm${i}`) }; }
export const fxRow = (type, i) => D.EFFECTS[type]?.[1][i] ?? [0, 1, 0, null, 0];
/** Another effect type: its values start as the unit's own first ones. */
export function setFxType(d, fx, type) { put(d, fx.type, type); for (let i = 0; i < FX_COUNT; i++) put(d, fx.prm(i), fxRow(type, i)[2]); return d; }

// ---------------------------------------------------------------- the text
/** { tag, text, kids } of a text of tags. */
export function parse(text) {
  const root = { tag: '', kids: [], text: '' }, stack = [root], re = /<(\/?)([A-Za-z_][\w.-]*)[^>]*?(\/?)>|([^<]+)/g;
  for (let m; (m = re.exec(text));) {
    const top = stack.at(-1);
    if (m[4] !== undefined) top.text += m[4];
    else if (m[1]) { if (top.tag !== m[2]) throw new Error(`The file is damaged: </${m[2]}> is not where it belongs.`); stack.pop(); } else { const x = { tag: m[2], kids: [], text: '' }; top.kids.push(x); if (!m[3]) stack.push(x); }
  }
  if (stack.length > 1) throw new Error('The file is damaged: its end is missing.');
  return root;
}
const line = (depth, tag, v) => `${'\t'.repeat(depth)}<${tag}${v === '' ? '/>' : `>${v}</${tag}>`}\n`;
function write(list, d) {
  let out = '', open = null;
  const end = () => { if (open) out += `</${open}>\n`; };
  for (const p of list) {
    const n = p.inside ? 1 : 0;
    if (!n) { end(); open = p.tag; }
    out += `${'\t'.repeat(n)}<${p.tag}>\n`;
    p.rows.forEach((r, i) => { out += line(n + 1, r[0], get(d, p.at + i)); });
    if (n) out += `\t</${p.tag}>\n`;
  }
  end();
  return `${out}\n`;
}
const number = (kids, tag, first) => { const x = kids?.find((k) => k.tag === tag), v = x ? parseInt(x.text, 10) : NaN; return Number.isNaN(v) ? first : v; };
function read(list, text, size, what) {
  const root = parse(text), d = new Uint8Array(size), first = list[0].tag; let open = null;
  if (!root.kids.some((k) => k.tag === first)) throw new Error(`This is not ${what} of the SPD-SX.`);
  for (const p of list) {
    if (!p.inside) open = root.kids.find((k) => k.tag === p.tag);
    const from = p.inside ? open?.kids.filter((k) => k.tag === p.tag)[p.n] : open;
    p.rows.forEach((r, i) => put(d, p.at + i, clamp(number(from?.kids, r[0], r[3]), r[1], r[2])));
  }
  return { d, root };
}
/** Effect values are read with the limits of the effect type. */
function fxLimits(d, fx, kids, name) { for (let i = 0; i < FX_COUNT; i++) { const [lo, hi, first] = fxRow(get(d, fx.type), i); put(d, fx.prm(i), clamp(number(kids, `${name}Prm${i}`, first), lo, hi)); } }
export function readKit(text) {
  const { d, root } = read(KIT_PARTS, text, KIT, 'a kit file'), kids = root.kids.find((k) => k.tag === 'KitPrm').kids;
  fxLimits(d, FX.fx1, kids, 'Fx1'); fxLimits(d, FX.fx2, kids, 'Fx2'); return d;
}
export const writeKit = (d) => write(KIT_PARTS, d);
export function readSystem(text) { const { d, root } = read(SYSTEM_PARTS, text, SYSTEM, 'the setup file'); fxLimits(d, FX.master, root.kids.find((k) => k.tag === 'MEfctPrm')?.kids, 'Fx'); return d; }
export const writeSystem = (d) => write(SYSTEM_PARTS, d);
export const encode = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0) & 255);
export const decode = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return s; };
export const isKitText = (t) => /^\s*<KitPrm>/.test(t);

// ---------------------------------------------------------------- names: one value a character, filled with spaces
export const NAME = 8, SUB_NAME = 16, WAVE_NAME = 12, CHAIN_NAME = 10;
const shown = (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : ' ');
const nameAt = (d, at, n) => upTo(n).map((i) => shown(get(d, at + i))).join('').trimEnd();
const putNameAt = (d, at, n, text) => { const t = [...String(text ?? '')].filter((c) => c >= ' ' && c <= '~').join('').slice(0, n).padEnd(n); for (let i = 0; i < n; i++) put(d, at + i, t.charCodeAt(i)); return d; };
const NM = kitAt('Nm0'), SUB = kitAt('SubNm0');
export const kitName = (d) => nameAt(d, NM, NAME), setKitName = (d, t) => putNameAt(d, NM, NAME, t);
export const subName = (d) => nameAt(d, SUB, SUB_NAME), setSubName = (d, t) => putNameAt(d, SUB, SUB_NAME, t);
export const chainName = (d, n) => nameAt(d, systemAt('KitChain', 'Nm0', n), CHAIN_NAME), setChainName = (d, n, t) => putNameAt(d, systemAt('KitChain', 'Nm0', n), CHAIN_NAME, t);

// ---------------------------------------------------------------- first values
const firsts = (list, size) => { const d = new Uint8Array(size); for (const p of list) p.rows.forEach((r, i) => put(d, p.at + i, r[3])); return d; };
/** A kit as the unit makes a new one: no waves, notes from 60 on. */
export function makeKit(name) { const d = firsts(KIT_PARTS, KIT), at = indexOf(D.PAD, 'NoteNum'); for (let p = 0; p < PADS; p++) put(d, padAt(p) + at, 60 + p); return name === undefined ? d : setKitName(d, name); }
export function makeSystem() {
  const d = firsts(SYSTEM_PARTS, SYSTEM);
  for (let n = 0; n < 9; n++) put(d, systemAt('IntPad', 'Sens', n), 8); // middle values of the editor's own: the table's first ones are the lowest
  for (let n = 0; n < 4; n++) { put(d, systemAt('ExtPad', 'Sens', n), 16); put(d, systemAt('ExtPad', 'ScanTime', n), 20); put(d, systemAt('ExtPad', 'MaskTime', n), 8); }
  return setFxType(d, FX.master, 5);
}

// ---------------------------------------------------------------- waves
const W = Object.fromEntries(D.WAVE.map((r) => [r[0], r]));
const nameRows = (w) => { const t = String(w.name ?? '').padEnd(WAVE_NAME).slice(0, WAVE_NAME); return upTo(WAVE_NAME).map((i) => [`Nm${i}`, t.charCodeAt(i) & 127]); };
export const WAVE_FIELDS = [['tag', 'Tag'], ['tempo', 'Tempo'], ['beat', 'Beat'], ['measure', 'Measure'], ['start', 'Start'], ['end', 'End']];
/** A wave's settings { name, tag, tempo (tenths), beat, measure, start, end (samples), path }. */
export function readWave(text) {
  const x = parse(text).kids.find((k) => k.tag === 'WvPrm'); if (!x) throw new Error('This is not a wave file of the SPD-SX.');
  const w = { name: upTo(WAVE_NAME).map((i) => shown(clamp(number(x.kids, `Nm${i}`, 32), 0, 127))).join('').trimEnd() };
  for (const [k, tag] of WAVE_FIELDS) w[k] = clamp(number(x.kids, tag, W[tag][3]), W[tag][1], W[tag][2]);
  w.path = (x.kids.find((k) => k.tag === 'Path')?.text ?? '').trim();
  return w;
}
export const writeWave = (w) => `<WvPrm>\n${[...nameRows(w), ...WAVE_FIELDS.map(([k, tag]) => [tag, clamp(Math.round(w[k] ?? 0), W[tag][1], W[tag][2])]), ['Path', w.path ?? '']].map(([t, v]) => line(1, t, v)).join('')}</WvPrm>\n\n`;
/** What the unit writes for a wave it loads: only name and path are set. */
export const newWave = (name, n) => ({ name, tag: 0, tempo: 1200, beat: 0, measure: 0, start: 0, end: 0, path: soundPath(n) });

/** The wave list: numbers in the order of the names. */
export const readList = (text) => (parse(text).kids.find((k) => k.tag === 'WvListSortbyName')?.kids ?? []).filter((k) => k.tag === 'Wv').map((k) => parseInt(k.text, 10)).filter((n) => n >= 0 && n < WAVES);
export const writeList = (list) => `<WvListSortbyName>\n${list.map((n) => line(1, 'Wv', n)).join('')}</WvListSortbyName>\n\n`;
/** A new wave in the list: before the first name that is not lower, by character codes, as the unit does it. */
export function addToList(list, n, nameOf) {
  const key = (x) => String(nameOf(x) ?? '').padEnd(WAVE_NAME), t = key(n), out = list.filter((x) => x !== n); let at = 0;
  out.forEach((x, i) => { if (key(x) < t) at = i + 1; });
  out.splice(at, 0, n); return out;
}
/** The names of the 20 tags, or null. */
export function readTags(text) {
  const all = parse(text), kids = all.kids.flatMap((k) => (k.tag === 'TagPrm' ? [k] : k.kids.filter((x) => x.tag === 'TagPrm')));
  return kids.length ? upTo(20).map((i) => (kids[i] ? upTo(12).map((c) => shown(clamp(number(kids[i].kids, `Nm${c}`, 32), 0, 127))).join('').trim() : '')) : null;
}
