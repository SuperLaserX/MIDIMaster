// Roland G-70 (2004), OS 2.02: arranger keyboard. A User Program holds everything a player sets: tones of the keyboard parts, style and arranger,
// effects, harmonic bars, guitar mode, vocal harmonist, D Beam, pedals and switches. Found in the unit's own OS (SH-3), run in an emulator
// (tools/roland/arr/g70.mjs); no unit was connected. docs/devices/roland-g70.md
//
// The unit answers no request by MIDI. A User Program goes in and out as a file (.UPG: "UPG70v10" and 854 bytes), one file a program; the editor
// writes the same bytes. By MIDI the unit takes, on the factory channel of each keyboard part (roland-g70-data.js PARTS):
//   CC 0, CC 32 and program change (tone), CC 7, 10, 91, 93, 5 (Upper 1 and 2), NRPN 01/08 09 0A 20 21 63 64 66 (tone edit)
// Everything else works from the file only. The effect types, the vocal types and their effect types bring values with them, as on the unit.
import { COMMON_MODEL, unit, bipolar, fromUnit, fromBipolar, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { hashBytes, clamp, tidy, nearestName } from './translate-helpers.js';
import * as D from './roland-g70-data.js';

const ID = 'roland-g70', N = 'G-70', { PARTS, byKey, RECORD } = D, get = (d, key) => readParam(d, byKey.get(key)), put = (d, key, v) => writeParam(d, byKey.get(key), v);

// ------------------------------------------------------------------ files
async function openFile(api) {
  const [f] = await pickFiles('.upg', false); if (!f) return false; if (f.size > 1e6) throw new Error('This file is too large for a User Program.');
  const d = D.readFile(f.name, new Uint8Array(await f.arrayBuffer())); if (!d) throw new Error('This is not a User Program of the G-70 (.UPG). The unit converts files of the VA series and the G-1000 itself.');
  api.setData(d); return true;
}
function saveFile(api) { const name = safeFileName((D.nameOf(api.data) || 'Program').slice(0, D.NAME)); downloadBlob(D.writeFile(api.data), `${name}.UPG`, 'application/octet-stream'); api.toast(`Saved ${name}.UPG. Copy it to the memory of the ${N} and load it there.`, 'good', 8000); }

// ------------------------------------------------------------------ Head Library
const KEYPARTS = PARTS.slice(0, 6), NAMES = D.FLAT.map((t) => t[0]), INWARD = { saw: 'Saw', supersaw: 'Super Saw', square: 'Square', triangle: 'Triangle', sine: 'Sine Wave', noise: 'Sweep Pad' };
function toCommon(d) {
  const split = get(d, 'kbMode') === 2, at = d[0x1ed] + 24, at3 = d[0x1ee] + 24, zone = (p) => (!split ? [0, 127] : p.n > 2 ? [0, at - 1] : p.n === 2 && get(d, 'u3split') ? [Math.min(at3, 127), 127] : [at, get(d, 'u3split') ? Math.max(at, at3 - 1) : 127]);
  return {
    model: COMMON_MODEL, kind: 'performance', name: D.nameOf(d), keyMode: split ? 'split' : 'multi', ...(split ? { splitPoint: at } : {}), tempo: d[0xc3],
    parts: KEYPARTS.map((p) => { const [low, high] = zone(p), i = D.toneAt(d, p.tone); return { on: !!get(d, `${p.key}on`), channel: p.ch, name: D.toneName(d, p.tone), wave: `rom:${D.toneName(d, p.tone)}`, ...(D.isDrums(d[p.tone] & 127) ? { rhythm: true } : {}), program: d[p.tone + 2] & 127, bank: (d[p.tone] & 127) * 128 + d[p.tone + 1], tone: i, level: unit(d[p.i]), pan: bipolar(d[0x11 + p.i]), transpose: 12 * get(d, `${p.key}oct`), low, high }; }),
    effects: { reverb: { type: D.REVERB[d[0xfe]]?.[0] ?? '', level: unit(d[0x101]) }, chorus: { type: D.CHORUS[d[0x12a]]?.[0] ?? '', level: unit(d[0x12d]) }, modulation: { type: D.MFX[d[0x157]]?.[0] ?? '', level: 1 } },
    extra: { family: ID, model: ID, program: toBase64(d), match: hashBytes(d.subarray(0, RECORD)) },
  };
}
/** The nearest tone of the unit for a name or a wave: its index in D.FLAT, or -1. */
function toneFor(want, drums) { const w = String(want ?? '').replace(/^(rom|sample):/, ''); if (!w) return -1; const pool = NAMES.map((n, i) => [n, i]).filter(([, i]) => D.isDrums(D.FLAT[i][1]) === !!drums), i = nearestName(INWARD[w] ?? w, pool.map(([n]) => n)); return i < 0 ? -1 : pool[i][1]; }
function fromCommon(c, base) {
  const d = Uint8Array.from(base?.length === D.SIZE ? base : D.initProgram()), r = emptyReport();
  if (c.extra?.family === ID && c.extra.program) { const b = fromBase64(c.extra.program); if (b.length === D.SIZE) { d.set(b); r.mapped.push('the whole program'); return { data: d, report: r }; } }
  if (c.name) D.setName(d, c.name);
  const single = c.kind !== 'performance' && !c.parts, source = single ? [{ on: true, wave: c.osc?.find((o) => o && o.on !== false)?.wave, name: c.name, level: c.amp?.level, transpose: 12 * (typeof c.voice?.octave === 'number' ? c.voice.octave : 0), rhythm: c.kind === 'rhythm' }] : (c.parts ?? []).filter(Boolean);
  // upper parts take what plays high, lower parts what plays low
  const lows = source.filter((p) => p.high !== undefined && p.high < 100 && !(p.low > 0)), highs = source.filter((p) => !lows.includes(p)), split = !single && lows.length > 0 && highs.length > 0;
  const places = [...highs.slice(0, 3).map((p, i) => [PARTS[i], p]), ...lows.slice(0, 2).map((p, i) => [PARTS[3 + i], p])], left = source.length - places.length;
  for (const p of KEYPARTS) put(d, `${p.key}on`, places.some(([x, s]) => x === p && s.on !== false) ? 1 : 0);
  for (const [p, s] of places) {
    const what = s.name || String(s.wave ?? '').replace(/^\w+:/, '') || p.label; let i = toneFor(s.wave, s.rhythm); if (i < 0) i = toneFor(s.name, s.rhythm); if (i < 0 && s.rhythm) i = NAMES.findIndex((_n, k) => D.isDrums(D.FLAT[k][1]));
    if (i >= 0) { put(d, `${p.key}tone`, i); (NAMES[i] === what ? r.mapped : r.approximated).push(`${p.label}: ${what}${NAMES[i] === what ? '' : ` as ${NAMES[i]}`}`); } else r.dropped.push(`${p.label}: no tone like ${what}`);
    if (typeof s.level === 'number') d[p.i] = fromUnit(s.level); if (typeof s.pan === 'number') d[0x11 + p.i] = clamp(fromBipolar(s.pan), 1, 127); if (typeof s.transpose === 'number') { put(d, `${p.key}oct`, clamp(s.transpose / 12, -4, 4)); if (s.transpose % 12) r.approximated.push(`${p.label}: transpose in octaves`); }
  }
  if (split) { put(d, 'kbMode', 2); put(d, 'split', clamp((c.splitPoint ?? Math.max(...lows.map((p) => p.high)) + 1) - 24, 5, 78)); r.mapped.push('Split'); } else put(d, 'kbMode', 5);
  if (single && places.length) {
    if (c.voice?.mode && c.voice.mode !== 'poly') { put(d, 'u1mono', 1); r.approximated.push('Mono'); } if (c.voice?.portamento?.on) put(d, 'u1porta', fromUnit(c.voice.portamento.time)); if (c.filter) r.dropped.push('the filter: the tones have their own'); if ((c.osc ?? []).filter((o) => o && o.on !== false).length > 1) r.dropped.push('more than one oscillator');
  }
  if (typeof c.tempo === 'number') { put(d, 'tempo', clamp(c.tempo, 20, 250)); r.mapped.push('Tempo'); }
  if (left > 0) r.dropped.push(`${left} more part${left > 1 ? 's' : ''}`); return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the object
const programObject = {
  key: 'performance', page: 'User Program', icon: '▦', label: 'User Program', size: D.SIZE, cols: 3, patchKinds: ['performance', 'patch'], libraryParams: 'shown',
  init: () => D.initProgram(), params: D.PARAMS, sections: D.SECTIONS, name: (d) => D.nameOf(d),
  nameField: { length: D.NAME, get: (d) => D.nameOf(d), set: (d, t) => D.setName(Uint8Array.from(d), t), help: '36 characters at most: the name of the file, which is the name of the program' },
  note: `Tones, tone edit, volume, pan, sends and portamento time sound at once. The ${N} takes all other settings from a file only: use Save file, then copy the file to the unit and load it there.`,
  groupInfo: { 'Play the bars': { note: 'The parts that play the harmonic bars instead of their tone' } },
  multi: { tab: 'parts', label: 'Parts', count: PARTS.length, section: (i) => PARTS[i].key, partLabel: (i) => PARTS[i].label, on: (i, d) => (i < 6 ? !!get(d, `${PARTS[i].key}on`) : true), columns: [{ label: 'MIDI', params: ['MIDI Channel'] }, { label: 'On', params: ['On'] }, { label: 'Tone', params: ['Tone Group', 'Tone'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Octave', params: ['Octave'] }], note: 'The channels are the ones that the unit has from the factory.' },
  actions: [
    { label: 'Open file...', title: 'Opens a User Program from the unit (.UPG)', run: openFile },
    { label: 'Save file...', title: 'Saves the program as a .UPG file for the unit', run: saveFile },
  ],
  sendAll: { memory: false, label: 'Send sounds', title: 'Sends the tones, levels and tone edits of the keyboard parts. The unit keeps them until you choose another program', build: (d) => D.liveMessages(d) },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ messages by name
const LIVE = new Map(PARTS.map((p) => [p.ch, p])), CCS = { 0: 'bank', 5: 'portamento time', 7: 'volume', 10: 'pan', 32: 'bank LSB', 91: 'reverb', 93: 'chorus' }, EDITNAMES = { 8: 'vibrato rate', 9: 'vibrato depth', 10: 'vibrato delay', 32: 'cutoff', 33: 'resonance', 99: 'attack', 100: 'decay', 102: 'release' };
const isNrpn = (b) => (b[0] & 0xf0) === 0xb0 && b.length === 7 && b[1] === 0x63 && b[2] === 1 && b[3] === 0x62 && b[5] === 0x06;
const isOwn = (b) => b?.[0] === 0xf0 && b[1] === 0x41 && b[2] === 0x10 && b[3] === 0 && b[4] === 0 && b[5] === 8;
function describe(b) {
  if (!b?.length) return null; if (isOwn(b)) return `${N} sound engine data`; const p = b[0] < 0xf0 ? LIVE.get(b[0] & 15) : null; if (!p) return null; const kind = b[0] & 0xf0;
  if (isNrpn(b) && EDITNAMES[b[4]]) return `${N} ${p.label} ${EDITNAMES[b[4]]} ${b[6] - 64}`; if (kind === 0xb0 && CCS[b[1]]) return `${N} ${p.label} ${CCS[b[1]]} ${b[2]}`; return kind === 0xc0 ? `${N} ${p.label} program ${b[1] + 1}` : null;
}

// ------------------------------------------------------------------ demo mode: a unit that keeps what it takes by MIDI (compared with the OS in the emulator test)
export function simulate() {
  const st = { data: D.initProgram('Free Panel'), bank: {}, nrpn: {} };
  const control = (p, n, v) => { const d = st.data, key = { 7: p.i, 10: 0x11 + p.i, 91: 0x1a + p.i, 93: 0x23 + p.i, 5: p.n < 2 ? 0x1e8 + p.n : null }[n]; if (key !== undefined && key !== null) d[key] = v; else if (n === 0 || n === 32) (st.bank[p.ch] ??= [0, 0])[n ? 1 : 0] = v; else if (n === 0x63 || n === 0x62) (st.nrpn[p.ch] ??= [127, 127])[n === 0x63 ? 0 : 1] = v; else if (n === 6) { const [a, b] = st.nrpn[p.ch] ?? [], e = a === 1 && p.n < 6 ? { 8: 0xc4, 9: 0xca, 10: 0xd0, 32: 0xd6, 33: 0xdd, 99: 0xe4, 100: 0xea, 102: 0xf0 }[b] : null; if (e) d[e + p.n] = v; } };
  return { state: st, handle(b) {
    if (b[0] >= 0xf0) return b[0] === 0xf0 ? [] : null; const p = LIVE.get(b[0] & 15), kind = b[0] & 0xf0; if (!p) return null;
    if (kind === 0xb0) for (let i = 1; i + 1 < b.length; i += 2) control(p, b[i], b[i + 1]);
    if (kind === 0xc0) { const [hi, lo] = st.bank[p.ch] ?? [0, 0], i = p.tone, d = st.data; if (D.known(hi, lo, b[1])) { d[i] = hi | 128; d[i + 1] = lo; d[i + 2] = b[1]; if (p.n < 6) d[0x338] = (d[0x338] & ~(1 << p.n)) | (D.isDrums(hi) ? 1 << p.n : 0); } }
    return null;
  } };
}

export default {
  id: ID, name: N, defaultChannel: PARTS[0].ch, // Upper 1
  unitSetup: [{ name: 'MIDI channels', value: 'the channels from the factory', required: true, need: 'tones and levels from here.', where: 'the MIDI settings of the unit', more: 'Upper 1 = 4, Upper 2 = 6, Upper 3 = 13, Lower 1 = 11, Lower 2 = 14, Manual Bass = 12, Melody Intelligence = 15.' }],
  coverage: 'Edits all of a User Program: keyboard parts, style and arranger, effects with 84 multi effects, harmonic bars, guitar mode, vocal harmonist, D Beam, pedals and switches. Opens and saves the unit\'s own files (.UPG). Tones and levels sound at once by MIDI; the unit sends nothing back. From its own OS 2.02 in an emulator: no unit was connected.',
  minGap: 4, link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: ['sysex', 'cc', 'nrpn', 'pc', 'notes', 'bend'], note: `The ${N} answers no request: the editor sends, nothing comes back. Programs go in and out as files.` }),
  linkNeeds: { reply: `an answer, which the ${N} does not give` }, ports: { output: /\bG-?70\b/i }, sds: false, simulate, describe, isOwn, recognise: () => false,
  libraryItems: (msgs) => msgs.map((m, i) => ({ key: String(i), label: describe(m) ?? `Message ${i + 1}`, object: null, name: '', msgs: [m] })),
  readFile: (name, bytes) => { const d = D.readFile(name, bytes); return d ? [{ key: 'program', object: 'performance', label: 'User Program', name: D.nameOf(d), data: d }] : null; },
  objects: [programObject], midiNotes: [`The ${N} answers no request by MIDI. Its programs go in and out as files.`, 'Each keyboard part has its own MIDI channel: see the tab Parts.'], _test: { toneFor },
};
