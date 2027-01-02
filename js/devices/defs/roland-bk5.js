// Roland BK-5 (2011), OS 1.05: arranger keyboard. A Performance holds everything a player sets: tones of the keyboard parts, rhythm and arranger,
// effects, equalizers, pedals and switches. Found in the unit's own OS (SH-2A), run in an emulator (tools/roland/arr/bk5-ui.mjs); no unit was
// connected. docs/devices/roland-bk5.md
//
// The unit answers no request by MIDI. Performances go in and out as lists (.UPS, roland-bk5-data.js). By MIDI the unit takes, on the factory channel
// of each part: CC 0, CC 32 and program change (tone), CC 7, 10, 91, 93, 5, 16, 71-78, 126, 127, RPN 0, 1, 2, and data of its sound engine
// (F0 41 10 00 00 54 12 18 00 ..) for the effects. The rest works from the file only.
import { COMMON_MODEL, unit, bipolar, fromUnit, fromBipolar, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { downloadBlob, pickFiles, safeFileName, formDialog } from '../../core/ui/dom.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { hashBytes, clamp, tidy, nearestName } from './translate-helpers.js';
import * as D from './roland-bk5-data.js';
import { listPage } from './roland-bk5-page.js';
import { bk5Remote, describeBk5, isScale } from './roland-arranger-remote.js';

const ID = 'roland-bk5', N = 'BK-5', { PARTS, byKey } = D, get = (d, key) => readParam(d, byKey.get(key)), put = (d, key, v) => writeParam(d, byKey.get(key), v);

// ------------------------------------------------------------------ files
async function openFile(api) {
  const [f] = await pickFiles('.ups', false); if (!f) return false; if (f.size > 8e6) throw new Error('This file is too large for a Performance List.');
  const all = D.readFile(new Uint8Array(await f.arrayBuffer())); if (!all?.length) throw new Error('This is not a Performance List of the BK-5 (.UPS). The unit converts the lists of other models itself.');
  if (all.length === 1) { api.setData(all[0]); return true; }
  const r = await formDialog(`Open from ${f.name}`, [{ key: 'n', label: 'Performance', type: 'select', options: all.map((d, i) => ({ value: String(i), label: `${i + 1} ${D.nameOf(d)}` })), value: '0' }], 'Open', 'The page Performance List opens the whole list.'); if (!r) return false;
  api.setData(all[Number(r.n)]); return true;
}
function saveFile(api) { const name = safeFileName((D.nameOf(api.data) || 'Performance').slice(0, D.SHOWN)); downloadBlob(D.writeFile([api.data]), `${name}.UPS`, 'application/octet-stream'); api.toast(`Saved ${name}.UPS, a list with one performance. Copy it to the USB memory of the ${N} and choose it as Performance List.`, 'good', 8000); }

// ------------------------------------------------------------------ Head Library
const KEYPARTS = PARTS.slice(0, 3), NAMES = D.FLAT.map((t) => t[0]), INWARD = { saw: 'Saw', supersaw: 'Super Saw', square: 'Square', triangle: 'Triangle', sine: 'Sine Wave', noise: 'Sweep Pad' };
function toCommon(d) {
  const split = get(d, 'kbMode') === 2, at = d[0x1ed] + 24, zone = (p) => (!split ? [0, 127] : p.n === 3 ? [0, at - 1] : [at, 127]);
  return {
    model: COMMON_MODEL, kind: 'performance', name: D.nameOf(d), keyMode: split ? 'split' : 'multi', ...(split ? { splitPoint: at } : {}), tempo: d[0xc3],
    parts: KEYPARTS.map((p) => { const [low, high] = zone(p); return { on: !!get(d, `${p.key}on`), channel: p.ch, name: D.toneName(d, p.tone), wave: `rom:${D.toneName(d, p.tone)}`, ...(D.isDrums(d[p.tone] & 127) ? { rhythm: true } : {}), program: d[p.tone + 2] & 127, bank: (d[p.tone] & 127) * 128 + d[p.tone + 1], tone: D.toneAt(d, p.tone), level: unit(get(d, `${p.key}vol`)), pan: bipolar(get(d, `${p.key}pan`)), transpose: 12 * get(d, `${p.key}oct`), low, high }; }),
    effects: { reverb: { type: D.REVERB[d[0xfe]]?.[0] ?? '', level: unit(d[0x101]) }, chorus: { type: D.CHORUS[d[0x12a]]?.[0] ?? '', level: unit(d[0x12d]) }, modulation: { type: D.MFX[d[0x157]]?.[0] ?? '', level: 1 } },
    extra: { family: ID, model: ID, program: toBase64(d), match: hashBytes(d.subarray(0, D.RECORD)) },
  };
}
/** The nearest tone of the unit for a name or a wave: its index in D.FLAT, or -1. */
function toneFor(want, drums) { const w = String(want ?? '').replace(/^(rom|sample):/, ''); if (!w) return -1; const pool = NAMES.map((n, i) => [n, i]).filter(([, i]) => D.isDrums(D.FLAT[i][1]) === !!drums), i = nearestName(INWARD[w] ?? w, pool.map(([n]) => n)); return i < 0 ? -1 : pool[i][1]; }
function fromCommon(c, base) {
  const d = Uint8Array.from(base?.length === D.SIZE ? base : D.initPerformance()), r = emptyReport();
  if (c.extra?.family === ID && c.extra.program) { const b = fromBase64(c.extra.program); if (b.length === D.SIZE) { d.set(b); r.mapped.push('the whole performance'); return { data: d, report: r }; } }
  if (c.name) D.setName(d, String(c.name).slice(0, D.SHOWN));
  const single = c.kind !== 'performance' && !c.parts, source = single ? [{ on: true, wave: c.osc?.find((o) => o && o.on !== false)?.wave, name: c.name, level: c.amp?.level, transpose: 12 * (typeof c.voice?.octave === 'number' ? c.voice.octave : 0), rhythm: c.kind === 'rhythm' }] : (c.parts ?? []).filter(Boolean);
  // the two upper parts take what plays high, the lower part what plays low
  const lows = source.filter((p) => p.high !== undefined && p.high < 100 && !(p.low > 0)), highs = source.filter((p) => !lows.includes(p)), split = !single && lows.length > 0 && highs.length > 0;
  const places = [...highs.slice(0, 2).map((p, i) => [PARTS[i], p]), ...lows.slice(0, 1).map((p) => [PARTS[2], p])], left = source.length - places.length;
  for (const p of KEYPARTS) put(d, `${p.key}on`, places.some(([x, s]) => x === p && s.on !== false) ? 1 : 0);
  for (const [p, s] of places) {
    const what = s.name || String(s.wave ?? '').replace(/^\w+:/, '') || p.label; let i = toneFor(s.wave, s.rhythm); if (i < 0) i = toneFor(s.name, s.rhythm); if (i < 0 && s.rhythm) i = NAMES.findIndex((_n, k) => D.isDrums(D.FLAT[k][1]));
    if (i >= 0) { put(d, `${p.key}tone`, i); (NAMES[i] === what ? r.mapped : r.approximated).push(`${p.label}: ${what}${NAMES[i] === what ? '' : ` as ${NAMES[i]}`}`); } else r.dropped.push(`${p.label}: no tone like ${what}`);
    if (typeof s.level === 'number') put(d, `${p.key}vol`, fromUnit(s.level)); if (typeof s.pan === 'number') put(d, `${p.key}pan`, clamp(fromBipolar(s.pan), 1, 127)); if (typeof s.transpose === 'number') { put(d, `${p.key}oct`, clamp(s.transpose / 12, -4, 4)); if (s.transpose % 12) r.approximated.push(`${p.label}: transpose in octaves`); }
  }
  if (split) { put(d, 'kbMode', 2); put(d, 'split', clamp((c.splitPoint ?? Math.max(...lows.map((p) => p.high)) + 1) - 24, 13, 71)); r.mapped.push('Split'); } else put(d, 'kbMode', 5);
  if (single && places.length) {
    if (c.voice?.mode && c.voice.mode !== 'poly') { put(d, 'u1mono', 1); r.approximated.push('Mono'); } if (c.voice?.portamento?.on) put(d, 'u1porta', fromUnit(c.voice.portamento.time)); if (c.filter) r.dropped.push('the filter: the tones have their own'); if ((c.osc ?? []).filter((o) => o && o.on !== false).length > 1) r.dropped.push('more than one oscillator');
  }
  if (typeof c.tempo === 'number') { put(d, 'tempo', clamp(c.tempo, 20, 250)); r.mapped.push('Tempo'); }
  if (left > 0) r.dropped.push(`${left} more part${left > 1 ? 's' : ''}`); return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the object
const performanceObject = {
  key: 'performance', page: 'Performance', icon: '▦', label: 'Performance', size: D.SIZE, cols: 3, patchKinds: ['performance', 'patch'], libraryParams: 'shown',
  init: () => D.initPerformance(), params: D.PARAMS, sections: D.SECTIONS, name: (d) => D.nameOf(d),
  nameField: { length: D.SHOWN, get: (d) => D.nameOf(d), set: (d, t) => D.setName(Uint8Array.from(d), String(t).slice(0, D.SHOWN)), help: 'The name in the Performance List' },
  note: `Tones, tone edit, levels, tuning and effects sound at once. The ${N} takes all other settings from a Performance List only: save the file and load it on the unit.`,
  multi: { tab: 'parts', label: 'Parts', count: PARTS.length, section: (i) => PARTS[i].key, partLabel: (i) => PARTS[i].label, on: (i, d) => !!get(d, `${PARTS[i].key}on`), columns: [{ label: 'MIDI', params: ['MIDI Channel'] }, { label: 'On', params: ['On'] }, { label: 'Tone', params: ['Tone Group', 'Tone'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Octave', params: ['Octave'] }], note: 'The channels are the ones that the unit has from the factory.' },
  actions: [
    { label: 'Open file...', title: 'Opens a performance from a Performance List of the unit (.UPS)', run: openFile },
    { label: 'Save file...', title: 'Saves a new Performance List with this performance. To change a list, use the page Performance List', run: saveFile },
  ],
  sendAll: { memory: false, label: 'Send sounds', title: 'Sends the tones, levels, tuning and effects. The unit keeps them until you choose another performance', build: (d) => D.liveMessages(d) },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ messages by name
const LIVE = new Map(PARTS.map((p) => [p.ch, p])), STYLE = new Map(D.STYLEPARTS.map(([t, ch], i) => [ch, [t, i]])), EFFECT = { 2: 'multi effect', 4: 'chorus', 6: 'reverb' };
const CCS = { 0: 'bank', 5: 'portamento time', 7: 'volume', 10: 'pan', 16: 'C1', 32: 'bank LSB', 71: 'resonance', 72: 'release', 73: 'attack', 74: 'cutoff', 75: 'decay', 76: 'vibrato rate', 77: 'vibrato depth', 78: 'vibrato delay', 91: 'reverb', 93: 'chorus', 126: 'mono', 127: 'poly' }, RPNS = ['bender range', 'fine tune', 'coarse tune'];
const isEngine = (b) => b?.[0] === 0xf0 && b[1] === 0x41 && b[2] === 0x10 && b[3] === 0 && b[4] === 0 && b[5] === 0x54, isOwn = (b) => isEngine(b) || isScale(b), isRpn = (b) => b.length === 13 && b[1] === 0x65 && b[2] === 0 && b[3] === 0x64;
function describe(b) {
  if (!b?.length) return null;
  if (isEngine(b)) { return `${N} ${b[7] === 0x18 && b[9] < 8 ? EFFECT[b[9] & 14] ?? 'sound engine' : 'sound engine'}`; }
  const own = describeBk5(b); if (own) return `${N} ${own}`; if (b[0] >= 0xf0) return null; const kind = b[0] & 0xf0, s = STYLE.get(b[0] & 15); if (kind === 0xb0 && b[1] === 7 && s) return `${N} ${s[0]} volume ${b[2]}`; const p = LIVE.get(b[0] & 15); if (!p) return null;
  if (kind === 0xb0 && isRpn(b)) return `${N} ${p.label} ${RPNS[b[4]] ?? 'tuning'}`; if (kind === 0xb0 && CCS[b[1]]) return `${N} ${p.label} ${CCS[b[1]]} ${b[2]}`; return kind === 0xc0 ? `${N} ${p.label} program ${b[1] + 1}` : null;
}

// ------------------------------------------------------------------ demo mode: a unit that keeps what it takes by MIDI (compared with the OS in the emulator test)
const EDITAT = { 71: 0xdd, 72: 0xf0, 73: 0xe4, 74: 0xd6, 75: 0xea, 76: 0xc4, 77: 0xca, 78: 0xd0, 16: 0xf6 }, PORTA = { 0: 0x1e8, 1: 0x1e9 }, MONO = { 0: 32, 1: 16 }; // of the other parts the sound changes, not the performance
export function simulate() {
  const st = { data: D.initPerformance('Performance'), bank: {}, rpn: {} };
  const control = (p, n, v) => {
    const d = st.data, hand = p.n < 7; if (hand && EDITAT[n]) d[EDITAT[n] + p.n] = v; else if (n === 7 || n === 10 || n === 91 || n === 93) d[{ 7: 0, 10: 0x11, 91: 0x1a, 93: 0x23 }[n] + p.i] = v; else if (n === 0 || n === 32) (st.bank[p.ch] ??= [0, 0])[n ? 1 : 0] = v;
    else if (n === 5 && PORTA[p.n]) d[PORTA[p.n]] = v; else if (n === 126 && MONO[p.n]) d[0x76] |= MONO[p.n]; else if (n === 127 && MONO[p.n]) d[0x76] &= ~MONO[p.n]; else if (n === 101 || n === 100) (st.rpn[p.ch] ??= [127, 127])[n === 101 ? 0 : 1] = v;
    else if ((n === 6 || n === 38) && hand) { const [a, b] = st.rpn[p.ch] ?? []; if (a !== 0) return; if (b === 0 && n === 6) d[0x1dd + p.n] = v; if (p.n === 1 && b === 2 && n === 38) d[0x1ea] = v; if (p.n === 1 && b === 1) d[n === 6 ? 0x1eb : 0x1ec] = v; }
  };
  const engine = (b) => {
    const d = st.data, block = b[9] >> 1, at = (b[9] & 1) * 128 + b[10], v = b.subarray(11, -2); if (b[7] !== 0x18 || b[9] >= 0x20) return;
    const [first, words, engineAt] = { 1: [0x11, 0x15d, 0x159], 2: [4, 0x12f, 0x12c], 3: [3, 0x102, 0x100] }[block] ?? []; if (!first) return;
    for (let i = 0; i < v.length; i++) { const a = at + i; if (a < first) { if (a < (block === 1 ? 4 : 2)) d[engineAt + a] = v[i]; } else if ((a - first) % 4 === 0 && i + 3 < v.length) { const w = v[i + 1] * 256 + v[i + 2] * 16 + v[i + 3], o = words + (a - first) / 2; d[o] = w & 255; d[o + 1] = w >> 8; i += 3; } }
    // the unit finds the type from what its sound engine holds
    if (block === 1) d[0x157] = d[0x159]; else if (block === 3) d[0xfe] = d[0x100] === 1 ? 4 + d[0x102] : Math.max(0, D.REVENGINE.indexOf(d[0x100]));
  };
  return { state: st, handle(b) {
    if (isEngine(b)) { engine(Uint8Array.from(b)); return []; } if (b[0] >= 0xf0) return b[0] === 0xf0 ? [] : null; const kind = b[0] & 0xf0, s = STYLE.get(b[0] & 15); if (s) { if (kind === 0xb0 && b[1] === 7) st.data[8 + s[1]] = b[2]; return null; }
    const p = LIVE.get(b[0] & 15); if (!p) return null; if (kind === 0xb0) for (let i = 1; i + 1 < b.length; i += 2) control(p, b[i], b[i + 1]);
    if (kind === 0xc0) { const [hi, lo] = st.bank[p.ch] ?? [0, 0], i = p.tone, d = st.data; if (D.known(hi, lo, b[1])) { d[i] = hi | (p.n === 7 ? d[i] & 128 : 0); d[i + 1] = lo; d[i + 2] = b[1]; d[0x338] = (d[0x338] & ~(1 << p.n)) | (hi === 111 ? 1 << p.n : 0); } }
    return null;
  } };
}

export default {
  id: ID, name: N, defaultChannel: PARTS[0].ch, // Upper 1
  unitSetup: [{ name: 'MIDI channels', value: 'the channels from the factory', required: true, need: 'tones, levels and effects from here.', where: 'MENU, MIDI, Edit Tone Parts', more: 'Upper 1 = 4, Upper 2 = 6, Lower = 11, Melody Intelligence = 15. MIDI Set, Key/Rhythm gives the factory channels back.' },
    { name: 'Rx of Basic and Rhythm', value: 'On', need: 'the page Remote and the switches of the rhythm parts.', where: 'MENU, MIDI, Edit System, Basic; MENU, MIDI, Edit System, Rhythm', more: 'Both are off from the factory. Channels from the factory: Basic 13, Rhythm 10. Rhythm volume also needs Rhythm Volume Rx = On.' }],
  coverage: 'Edits all of a Performance: keyboard parts with equalizers, rhythm and arranger, Melody Intelligence, 84 multi effects, reverb and chorus, pedals and switches. Opens, changes and saves the Performance Lists of the unit (.UPS). Tones, levels, tuning and effects sound at once by MIDI, and the page Remote chooses rhythms, their sections and performances, switches parts and tunes the scale; the editor reads nothing back. From its own OS 1.05 in an emulator: no unit was connected.',
  minGap: 4, link: ({ output = '' } = {}) => ({ key: 'midi', label: `MIDI ("${output}")`, short: 'MIDI', can: ['sysex', 'cc', 'nrpn', 'pc', 'notes', 'bend'], note: `The ${N} answers no request: the editor sends, nothing comes back. Performances go in and out as files.` }),
  linkNeeds: { reply: `an answer, which the ${N} does not give` }, ports: { output: /\bBK-?5\b/i }, sds: false, simulate, describe, isOwn, recognise: () => false,
  libraryItems: (msgs) => msgs.map((m, i) => ({ key: String(i), label: describe(m) ?? `Message ${i + 1}`, object: null, name: '', msgs: [m] })),
  readFile: (_name, bytes) => { const all = D.readFile(bytes); return all?.length ? all.map((d, i) => ({ key: `performance${i}`, object: 'performance', label: `Performance ${i + 1}`, name: D.nameOf(d), data: d })) : null; },
  objects: [performanceObject, bk5Remote], pages: [listPage], midiNotes: [`The ${N} answers no request by MIDI. Its performances go in and out as files.`, 'Each keyboard part has its own MIDI channel: see the tab Parts.'], _test: { toneFor },
};
