// The Roland AX-Synth (keytar, 2009), from its MIDI Implementation and the tone list of its Owner's Manual: no program of it is read. A regular tone is a patch of the
// Fantom generation, byte for byte (roland-fantom-fw.js); this file has what differs. docs/devices/roland-ax-synth.md
import { readText, readParam } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1, isDamaged, DAMAGED } from '../../core/midi/roland.js';
import { categoryFromRoland } from '../../core/mainlib/categories.js';
import { addUnit, num3 } from './roland-xv-map.js';
import { xvBlocks, rangeEnds, TONE_CARDS, ENVELOPES } from './roland-xv-build.js';
import { xvTranslator, setXvName } from './roland-xv-translate.js';
import { tableTexts, by, sentence } from './roland-fantom.js';
import { TEXTS, ROWS, FX_TYPES } from './roland-fantom-fw.js';
import { REGULAR, SUPERNATURAL, SPECIAL, GROUPS } from './roland-ax-synth-data.js';

const N = 'AX-Synth', ID = 'roland-ax-synth', MODEL = [0x00, 0x00, 0x3c], A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16))), range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
const SETUP = A('01 00 00 00'), SYSTEM = A('02 00 00 00'), CTL = A('02 00 40 00'), TEMP = A('1F 00 00 00'), USER = A('30 00 00 00'), STEP = A('00 01 00 00'), TONES = 256, SOUND = 4; // SOUND: where the setup names the tone (bank MSB, LSB, program)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ what differs from the Fantom's rows (MIDI Implementation, pages 7 to 15)
const { rows: read, fx } = tableTexts(TEXTS), unused = (r) => [r[0], r[1], r[2], r[3], r[4], 'x'], OUT = [[0, 'MFX'], [1, 'A'], [5, '1'], [6, '2']];
const change = (rows, rules) => rows.map((r) => { const hit = rules.find(([re]) => re.test(r[0])); return hit ? hit[1](r) : r; }), upTo = (max) => (r) => { const n = max - r[2] + 1, l = r[5]; return [r[0], r[1], r[2], max, Math.min(r[4], max), Array.isArray(l) && !Array.isArray(l[0]) ? l.slice(0, n) : l]; };
const VOID = /^(---|SYS\d|TEMPO)$/, sources = (r) => [...r.slice(0, 5), r[5].map((s, i) => [i, s]).filter(([i, s]) => !VOID.test(s) && !(s === 'OFF' && i))], numbers = (max, def) => (r) => [r[0], r[1], 0, max, def, 'n'];
const patch = {
  patch: change(read(ROWS.patch), [[/^Patch Output Assign/, (r) => [...r.slice(0, 5), [...OUT, [13, 'TONE']]]], [/^Matrix Control \d Dest/, upTo(33)], [/^Matrix Control \d Source/, sources]]),
  pMfx: change(read(ROWS.pMfx), [[/Output Assign/, unused], [/^MFX Control \d Source/, (r) => sources(upTo(97)(r))]]),
  pChorus: change(read(ROWS.pChorus), [[/^Chorus Type/, upTo(2)], [/Output Assign/, unused]]),
  pReverb: change(read(ROWS.pReverb), [[/^Reverb Type/, upTo(4)], [/Output Assign/, unused]]),
  tmt: read(ROWS.tmt),
  tone: change(read(ROWS.tone), [[/^Tone Output Assign/, (r) => [...r.slice(0, 5), OUT]], [/^Wave Tempo Sync/, unused], [/^Tone Delay Time/, numbers(127, 0)], [/^LFO\d Rate$/, numbers(127, 92)], [/^Wave Group Type/, (r) => [...r.slice(0, 4), 1, 'n']]]),
};
const CC95 = range(95, (i) => i + 1).filter((i) => i !== 32).map((i) => `CC${String(i).padStart(2, '0')}`), OFF_ON = ['OFF', 'ON'], NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** A block of the system: only its own rows, the rest is reserved. rows: [[place, name, bytes, min, max, first value, look]] */
const block = (size, rows) => { const at = new Map(rows.map(([o, ...r]) => [o, r])), out = []; for (let o = 0; o < size;) { const r = at.get(o) ?? ['Reserved', 1, 0, 127, 0, 'x']; out.push(r); o += r[1]; } return out; };
const OWN = {
  setup: block(52, [[4, 'Tone Bank MSB', 1, 0, 127, 87, 'n'], [5, 'Tone Bank LSB', 1, 0, 127, 0, 'n'], [6, 'Tone Program', 1, 0, 127, 0, 'n'], [10, 'MFX Switch', 1, 0, 1, 1, ['BYPASS', 'ON']], [13, 'Chorus Switch', 1, 0, 1, 1, OFF_ON], [14, 'Reverb Switch', 1, 0, 1, 1, OFF_ON],
    [18, 'Transpose', 1, 59, 70, 64, '+'], [19, 'Octave Shift', 1, 61, 67, 64, '+']]),
  sysCommon: block(30, [[0, 'Master Tune', 4, 24, 2024, 1024, TEXTS[ROWS.sysCommon[0][5]].split?.('|') ?? TEXTS[ROWS.sysCommon[0][5]]], [4, 'Master Key Shift', 1, 40, 88, 64, '+'], [5, 'Master Level', 1, 0, 127, 127, 'n'], [6, 'Scale Tune Switch', 1, 0, 1, 1, OFF_ON],
    [10, 'MIDI Channel', 1, 0, 15, 0, range(16, (i) => String(i + 1))], ...NOTES.map((n, i) => [12 + i, `Scale Tune ${n}`, 1, 0, 127, 64, '+']), [28, 'Receive Program Change', 1, 0, 1, 1, OFF_ON], [29, 'Receive Bank Select', 1, 0, 1, 1, OFF_ON]]),
  sysCtl: block(80, [[2, 'Keyboard Velocity', 1, 0, 127, 0, ['REAL', ...range(127, (i) => String(i + 1))]], [5, 'Hold Pedal Polarity', 1, 0, 1, 0, ['STANDARD', 'REVERSE']], [10, 'D Beam Assign', 1, 0, 93, 0, CC95], [11, 'D Beam Range Lower', 1, 0, 127, 0, 'n'], [12, 'D Beam Range Upper', 1, 0, 127, 127, 'n'],
    [78, 'Octave / Variation Buttons', 1, 0, 2, 0, ['OCTAVE SWITCH', 'OCTAVE HOLD', 'VARIATION']], [79, 'Portamento Button', 1, 0, 1, 0, ['SWITCH', 'HOLD']]]),
};
addUnit(ID, {
  rows: { ...patch, ...OWN }, types: { mfx: fx(FX_TYPES.mfx), chorus: fx(FX_TYPES.chorus).slice(0, 3), reverb: fx(FX_TYPES.reverb).slice(0, 5) }, shape: { chorus: { params: 20 } },
  cards: {
    patch: (i) => (i >= 78 ? 'Common' : undefined), tone: (i) => (i >= 125 ? 'LFO step' : undefined),
    setup: by([[/^Tone/, 'Tone that plays'], [/Switch$/, 'Effects'], [/./, 'Keyboard']], OWN.setup), sysCommon: by([[/^Scale Tune /, 'Scale tune'], [/^(MIDI|Receive)/, 'MIDI'], [/./, 'Tuning and level']], OWN.sysCommon),
    sysCtl: by([[/^D Beam/, 'D Beam'], [/./, 'Keyboard and pedal']], OWN.sysCtl),
  },
});

// ------------------------------------------------------------------ tones
const BANKS = [
  { label: 'Regular', msb: 87, lsb: 0, count: TONES, known: REGULAR, regular: true },
  { label: 'SuperNATURAL', msb: 66, lsb: 0, count: SUPERNATURAL.length, known: SUPERNATURAL }, { label: 'Special', msb: 87, lsb: 64, count: SPECIAL.length, known: SPECIAL },
];
const place3 = (b, i) => [b.msb, b.lsb + (i >> 7), i & 127], whereIs = ([msb, lsb, pc]) => { for (const [k, b] of BANKS.entries()) if (b.msb === msb) { const i = (lsb - b.lsb) * 128 + pc; if (i >= 0 && i < b.count) return [k, i]; } return null; };
/** "Synth lead 1, 5": the button and the variation number that the unit shows. */
const onPanel = (i) => `${GROUPS[i >> 5]}, ${(i & 31) + 1}`;
const title = (k, i) => (k ? `${BANKS[k].label}: ${BANKS[k].known[i]}` : `${num3(i + 1)} ${REGULAR[i]}`);
const TONE_LIST = BANKS.flatMap((b, k) => range(b.count, (i) => { const [m, l, p] = place3(b, i); return [m * 16384 + l * 128 + p, k ? title(k, i) : `${num3(i + 1)} ${onPanel(i)}: ${REGULAR[i]}`]; }));

// ------------------------------------------------------------------ parameters
// Roland names no wave of this unit: type 1 (INT) with a group ID and a number
const now = (list, v, label) => (list.some(([x]) => x === v) ? list : [...list, [v, label(v)]]), WAVE_NOTE = 'By number: Roland prints no list of the waves.';
const wave = {
  firstId: () => 1, type: (label) => ({ label, wave: 'type', relayout: true, dynamic: (d, _c, p) => ({ options: now([[1, 'INT']], d[p.offset], (v) => `Type ${v}`) }) }), id: (label) => ({ label, wave: 'id', input: 'number' }),
  wave: (label) => ({ label, wave: 'number', input: 'number', format: (v) => (v ? String(v) : 'OFF'), help: WAVE_NOTE }),
};
const X = xvBlocks({ sysex: MODEL, model: ID, caps: { wave }, bankOptions: () => [], programOptions: () => [] });
const PATCH = X.build([
  { fw: 'patch', key: 'p', address: TEMP, section: 'common' }, { fw: 'pMfx', key: 'x', address: TEMP + A('00 00 02 00'), section: 'mfx', group: 'MFX' }, { fw: 'pChorus', key: 'c', address: TEMP + A('00 00 04 00'), section: 'mfx', group: 'Chorus' },
  { fw: 'pReverb', key: 'r', address: TEMP + A('00 00 06 00'), section: 'mfx', group: 'Reverb' }, { fw: 'tmt', key: 'm', address: TEMP + A('00 00 10 00'), section: 'tmt' },
  ...range(4, (n) => ({ fw: 'tone', key: `t${n}`, address: TEMP + A('00 00 20 00') + n * A('00 00 02 00'), section: `t${n}` })),
]);
rangeEnds(PATCH, MODEL);
const SYS = X.build([
  { fw: 'setup', key: 's', address: SETUP, section: 'setup', label: sentence }, { fw: 'sysCommon', key: 'g', address: SYSTEM, section: 'system', label: (l) => sentence(l).replace(/^Scale tune (?=[A-G])/, '') }, { fw: 'sysCtl', key: 'k', address: CTL, section: 'setup', label: (l) => sentence(l) },
]);
{ // the three bytes that name the tone are one list
  const [m, l, p] = [0, 1, 2].map((k) => SYS.params.find((q) => q.offset === SOUND + k)), get = (d) => d[SOUND] * 16384 + d[SOUND + 1] * 128 + d[SOUND + 2];
  Object.assign(m, {
    label: 'Tone', size: 3, min: 0, max: 2 ** 21 - 1, default: 87 * 16384, input: undefined, format: undefined, control: 'list', program: true, get, set: (d, v) => { d[SOUND] = v >> 14; d[SOUND + 1] = (v >> 7) & 127; d[SOUND + 2] = v & 127; },
    send: (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(SETUP + SOUND), Array.from(d.slice(SOUND, SOUND + 3))), dynamic: (d) => ({ options: now(TONE_LIST, get(d), (v) => `Bank ${v >> 14} / ${(v >> 7) & 127}, program ${(v & 127) + 1}`) }),
  });
  SYS.params = SYS.params.filter((q) => q !== l && q !== p);
}
const TONE1 = PATCH.params.find((p) => p.section === 'tmt' && /^Tone 1 switch$/i.test(p.label));
const defaults = (built) => { const d = X.defaults(built); if (built === PATCH) d[TONE1.offset] = 1; return d; };
const BUILT = { patch: PATCH, system: SYS }, nameOf = (d) => readText(d, 0, 12), userAt = (i) => USER + i * STEP;

// ------------------------------------------------------------------ reading and writing
const ask = (api, a, n, opts) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), n, opts), shift = (built, base) => (base === undefined ? 0 : base - built.parts[0].address);
async function fetchParts(api, built, base) {
  const out = defaults(built), by0 = shift(built, base);
  for (const p of built.parts) out.set(await ask(api, p.address + by0, p.size), p.offset);
  return out;
}
/** The tone that plays, as a patch; the SuperNATURAL and special tones cannot be edited. */
async function fetchPlaying(api) {
  const at = whereIs(await ask(api, SETUP + SOUND, 3));
  if (at?.[0]) throw new Error(`${title(...at)} plays now. ${NOT_REGULAR}`);
  return fetchParts(api, PATCH);
}
const NOT_REGULAR = 'Only regular tones can be read and edited. Select one in the list.';
/** A block in messages of up to 128 bytes, never cut inside a value. */
function writeParts(built, d, dev, base) {
  const inside = built.inside ??= new Set(built.params.flatMap((p) => range((p.nibbles || 1) - 1, (i) => p.offset + i + 1)));
  return built.parts.flatMap((p) => {
    const to = p.address + shift(built, base), end = p.offset + p.size, out = [];
    for (let at = p.offset; at < end;) { let next = Math.min(end, at + 128); while (next < end && inside.has(next)) next--; out.push(dt1(MODEL, dev, intToAddr(to + at - p.offset), Array.from(d.slice(at, next)))); at = next; }
    return out;
  });
}
/** The object that an address belongs to, and where the object starts. */
function place(a) {
  if (a >= SETUP && a < SYSTEM + A('00 01 00 00')) return { object: 'system', base: SETUP, key: 'system', label: 'System' };
  if (a >= TEMP && a < TEMP + STEP) return { object: 'patch', base: TEMP, key: 'temp', label: 'Tone that plays' };
  const i = Math.floor((a - USER) / STEP); return i >= 0 && i < TONES ? { object: 'patch', base: userAt(i), key: `u${i}`, label: `Regular tone ${num3(i + 1)}` } : null;
}
function lay(built, d, raw, base) {
  const m = parseDt1(raw, MODEL); if (!m?.ok) return false;
  let hit = false; const a = addrToInt(m.addr) - shift(built, base);
  for (const p of built.parts) for (let i = Math.max(0, p.address - a); i < m.data.length && a + i < p.address + p.size; i++) { d[p.offset + a + i - p.address] = m.data[i]; hit = true; }
  return hit;
}
const fromSyx = (kind) => (msgs) => {
  const d = defaults(BUILT[kind]); let base = null;
  for (const m of msgs) { const p = parseDt1(m, MODEL), w = p?.ok && place(addrToInt(p.addr)); if (w && w.object === kind && (base === null || w.base === base) && lay(BUILT[kind], d, m, w.base)) base = w.base; }
  return base === null ? null : d;
};
// A store that the unit does not take gets no answer: the memory is read back. Reserved bytes may come back otherwise.
const used = (built) => built.used ??= [...new Set(built.params.filter((p) => !p.hidden || p.group === 'Name').flatMap((p) => range(p.nibbles || 1, (i) => p.offset + i)))];
async function stored(api, i, data) {
  const got = await fetchParts(api, PATCH, userAt(i)); if (used(PATCH).every((k) => got[k] === data[k])) return true;
  api.toast?.(`Nothing was stored: the ${N} did not take it.`, 'warn', 12000); return false;
}
const selectMsgs = (ctx, k, i) => [dt1(MODEL, ctx.deviceId, intToAddr(SETUP + SOUND), place3(BANKS[k], i))];
const slots = {
  label: 'Tones', banks: () => BANKS.map((b, k) => [k, b.label]), count: (k) => BANKS[k].count, slotLabel: (k, i) => (k ? `${BANKS[k].label} ${i + 1}` : `${num3(i + 1)}`), name: nameOf,
  names: (k) => (k ? BANKS[k].known : null), autoNames: [0], namesOnOpen: (k) => !k, readable: (k) => !k, cannotRead: (k) => (k ? NOT_REGULAR : null),
  recall: (k, i, ctx) => selectMsgs(ctx, k, i),
  fetch: async (api, k, i) => { if (k) throw new Error(NOT_REGULAR); api.send(selectMsgs(api.ctx, k, i)); if (!api.g?.demo) await sleep(300); return fetchParts(api, PATCH); },
  fetchName: async (api, k, i) => (k ? BANKS[k].known[i] : readText(await ask(api, userAt(i), 12), 0, 12)),
  store: (_k, i, ctx, data) => writeParts(PATCH, data, ctx.deviceId, userAt(i)), stored: (api, _k, i, data) => stored(api, i, data), writable: (k) => !k,
  storeQuestion: (_k, i) => `Store the editor contents into ${num3(i + 1)} (${onPanel(i)})? This replaces the tone there. Save a complete dump first: Roland does not say how the first tones come back.`,
  note: (k) => (k ? 'These tones can be played, not edited.' : 'The 256 regular tones, 32 for each TONE button. Edit selects one and reads it; Store replaces one.'),
};

// ------------------------------------------------------------------ the shared library
const TR = xvTranslator({ patch: PATCH, performance: { params: [], parts: [] }, rhythm: { params: [], parts: [] } }, {
  id: ID, name: N, parts: [], family: ID, waves: { id: 1, names: [], synth: {}, nameOf: () => null },
  mfx: { flanger: 24, phaser: 11, tremolo: 17, rotary: 21, eq: 1, delay: 43, reverb: 64, overdrive: 35, distortion: 36 }, chorus: { rate: 5, rateMax: 200, depth: 7 }, delay: { time: [2, 5, 8], off: [1, 4, 7], feedback: 10 },
});
const WAVES = PATCH.params.filter((p) => p.wave);
const toCommon = (d) => { const c = TR.patchToCommon(d); for (const o of c.osc ?? []) if (/^xv-wave:/.test(o.wave)) o.wave = o.wave.replace('xv-', 'ax-synth-'); return c; };
/** Another unit's sound: the waves of the sound in the editor stay, because no list says which wave is which. */
function fromCommon(c, base) {
  if (c.extra?.family === ID) return TR.patchFromCommon(c, base);
  const plain = { ...c, osc: (c.osc ?? []).map((o) => (o ? { ...o, wave: 'xv-wave:1-1-1' } : o)) }, r = TR.patchFromCommon(plain, base);
  for (const p of WAVES) r.data.set(base.slice(p.offset, p.offset + (p.nibbles || 1)), p.offset);
  r.report.mapped = r.report.mapped.filter((x) => !/^Tone \d wave$/.test(x)); r.report.dropped.push('Waves: the editor keeps those it has (Roland names no wave of the AX-Synth)');
  return r;
}

// ------------------------------------------------------------------ demo mode, texts
const IDENTITY = [0x3c, 0x02, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00];
export function simulate() {
  const mem = new Map(), put = (built, d, base) => { for (const p of built.parts) for (let i = 0; i < p.size; i++) mem.set(p.address + shift(built, base) + i, d[p.offset + i]); }, demo = (name) => { const d = defaults(PATCH); setXvName(d, name); return d; };
  const load = () => { const at = whereIs(range(3, (i) => mem.get(SETUP + SOUND + i))); if (at && !at[0]) for (const p of PATCH.parts) for (let i = 0; i < p.size; i++) mem.set(p.address + i, mem.get(p.address + shift(PATCH, userAt(at[1])) + i)); };
  REGULAR.forEach((s, i) => put(PATCH, demo(s), userAt(i))); put(SYS, defaults(SYS)); load();
  const sim = { mem, closed: false, handle(d) { // closed: a unit that takes no store
    if (d[0] !== 0xf0) return []; if (d[1] === 0x7e && d[3] === 6 && d[4] === 1) return [[0xf0, 0x7e, 0x10, 6, 2, 0x41, ...IDENTITY, 0xf7]]; if (!isOurs(d) || (d[2] !== 0x10 && d[2] !== 0x7f)) return [];
    if (d[6] === 0x12) { const p = parseDt1(d, MODEL); if (!p?.ok) return []; const a = addrToInt(p.addr); if (a >= USER && sim.closed) return []; p.data.forEach((v, i) => { if (mem.has(a + i)) mem.set(a + i, v); }); if (a < SETUP + SOUND + 3 && a + p.data.length > SETUP + SOUND) load(); return []; }
    if (d[6] !== 0x11) return []; const a = addrToInt(Array.from(d.slice(7, 11))), n = addrToInt(Array.from(d.slice(11, 15))), out = [];
    for (let i = 0; i < n;) { const run = []; while (run.length < 256 && i < n && mem.has(a + i)) run.push(mem.get(a + i++)); if (run.length) out.push(dt1(MODEL, 0x10, intToAddr(a + i - run.length), run)); else i++; } return out;
  } };
  return sim;
}
const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b);
function describe(raw) {
  const p = parseDt1(raw, MODEL); if (p) return `${N}: ${place(addrToInt(p.addr))?.label ?? 'data'} (${p.data.length} bytes)${p.ok ? '' : ', checksum error'}`;
  return isOurs(raw) && raw[6] === 0x11 ? `${N}: request, ${place(addrToInt(Array.from(raw.slice(7, 11))))?.label ?? 'data'}` : null;
}
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : null, w = (a !== null && place(a)) || { key: 'other', label: 'Other messages', object: null };
    if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] }); const it = items.get(w.key); it.msgs.push(m);
    if (w.object === 'patch' && a === w.base && p.data.length >= 12) it.name = readText(p.data, 0, 12);
  }
  return [...items.values()];
}
const request = (a, n) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(a), n), whole = (built, base) => (ctx) => built.parts.flatMap((p) => request(p.address + shift(built, base), p.size)(ctx)), G = (...groups) => groups;
const common = (kind) => ({
  init: () => defaults(BUILT[kind]), params: BUILT[kind].params, size: BUILT[kind].size, cols: 3, receive: (raw, data) => { const d = Uint8Array.from(data); return lay(BUILT[kind], d, raw) ? d : null; },
  toSyx: (d, ctx) => writeParts(BUILT[kind], d, ctx.deviceId).flat(), fromSyx: fromSyx(kind),
});

export default {
  id: ID, name: N, fromDocs: true,
  coverage: 'Edits all 256 regular tones, the tone that plays and the system settings; plays the SuperNATURAL and special tones. Built from Roland\'s MIDI Implementation and manual: not checked on an AX-Synth. Roland prints no names of waves and effect types: effects have the names of the Fantom-X, which has the same 79.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 }, minGap: 25,
  unitSetup: [{ name: 'Power on', value: 'as usual, without buttons held', where: '[POWER] switch', need: 'live editing.', more: 'With VARIATION [-] and [+] and TONE [6] held, the AX-Synth starts its Bulk Dump instead: FAVORITE [B] sends all settings (about 16 minutes), FAVORITE [A] receives them.' }],
  // the unit takes its time to load a tone
  gapAfter: (raw) => { const p = isOurs(raw) ? parseDt1(raw, MODEL) : null, a = p?.ok ? addrToInt(p.addr) : -1; return a >= SETUP && a < SETUP + SOUND + 3 ? 150 : 0; },
  skipOnSend: (m) => (isDamaged(m, MODEL) ? DAMAGED : null), describe, simulate, libraryItems,
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x41 && IDENTITY.slice(0, 4).every((b, i) => raw[6 + i] === b), recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isOwn: isOurs, isRequest: (raw) => isOurs(raw) && raw[6] === 0x11,
  fullDump: ['System', ...range(TONES, (i) => ({ label: `Regular tone ${num3(i + 1)}`, entry: 'Regular tones', group: 'Regular tones', bytes: whole(PATCH, userAt(i)) })), 'Tone that plays'],
  requests: [{ label: 'System', bytes: whole(SYS) }, { label: 'Tone that plays', bytes: whole(PATCH) }, { label: 'Regular tones', bytes: (ctx) => range(TONES).flatMap((i) => whole(PATCH, userAt(i))(ctx)) }],
  objects: [
    {
      key: 'patch', page: 'Tone', icon: '◆', label: 'Tone', autoLoad: true, ...common('patch'), fetch: fetchPlaying, category: (d) => categoryFromRoland(d[12]), setCategory: (d, c) => TR.setCategory(d, c), setName: setXvName, toCommon, fromCommon,
      sections: [{ key: 'common', label: 'Common' }, { key: 'tmt', label: 'Tone mix' }, ...range(4, (n) => ({ key: `t${n}`, label: `Tone ${n + 1}` })), { key: 'mfx', label: 'Effects' }], name: nameOf, nameField: X.nameFieldOf(PATCH),
      groupInfo: { ...ENVELOPES, Wave: { note: WAVE_NOTE }, 'LFO step': { wide: true, note: 'The level of each step when an LFO has the STEP waveform, from -36 to +36.', steps: { lanes: { LFO: 'Level' }, zero: { LFO: 64 } } } },
      layout: X.cardOrder(PATCH, [...TONE_CARDS.slice(0, 11), 'LFO step', ...TONE_CARDS.slice(11)]),
      generator: {
        exclude: ['Output', 'MIDI and controllers'], parts: [{ key: 'wave', label: 'Waves', groups: G('Wave') }, { key: 'mix', label: 'Tone mix', groups: G('Structure', 'Tone 1', 'Tone 2', 'Tone 3', 'Tone 4') }, { key: 'pitch', label: 'Pitch', groups: G('Pitch') }, { key: 'filter', label: 'Filter', groups: G('Filter') },
          { key: 'amp', label: 'Amplifier', groups: G('Amplifier', 'Pan') }, { key: 'lfo', label: 'LFOs', groups: G('LFO 1', 'LFO 2', 'LFO step') }, { key: 'fx', label: 'Effects', groups: G('MFX', 'Chorus', 'Reverb') }],
      },
      sendAll: { label: `Send to ${N}`, title: 'Send the whole tone to what plays now; no memory is changed', memory: false, build: (d, ctx) => writeParts(PATCH, d, ctx.deviceId) },
      note: 'Edits the regular tone that plays, heard at once. Another selection replaces it: Store keeps it in one of the 256.', slots,
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...common('system'), fetch: (api) => fetchParts(api, SYS), sections: [{ key: 'setup', label: 'Setup' }, { key: 'system', label: 'System' }],
      sendAll: { label: `Send to ${N}`, title: 'Send the setup and all system settings', memory: true, build: (d, ctx) => writeParts(SYS, d, ctx.deviceId) }, note: '"Tone that plays" switches the unit to that tone.',
    },
  ],
};
export const _test = { ID, MODEL, BUILT, BANKS, TEMP, USER, SETUP, SYSTEM, SOUND, defaults, place, place3, whereIs, writeParts, userAt, stored, used, readParam };
