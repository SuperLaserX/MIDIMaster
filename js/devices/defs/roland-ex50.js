// Roland E-X50 (2020), OS 1.09: arranger keyboard. Its 16 MIDI parts (the sounds that another keyboard or a sequencer plays on it), with the
// system settings, reverb, chorus and equalizer, the drum instruments of part 10 and the effects of the microphone. Read from the unit's own OS and run in an emulator
// (tools/roland/arr/ex50.py); no unit was connected. docs/devices/roland-ex50.md
//
// The unit answers no request by MIDI and has no message for its panel sounds, styles or songs.
import { COMMON_MODEL, unit, bipolar, fromUnit, fromBipolar, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { hashBytes, clamp, tidy, nearestName } from './translate-helpers.js';
import * as D from './roland-ex50-data.js';
import { MIC_SIZE } from './roland-ex50-fx.js';

const ID = 'roland-ex50', N = 'E-X50', { PARTS, byKey } = D, get = (d, key) => readParam(d, byKey.get(key)), put = (d, key, v) => writeParam(d, byKey.get(key), v);

// ------------------------------------------------------------------ Head Library
const NAMES = D.FLAT.map((t) => t[4]), INWARD = { saw: 'Lead 2 (sawtooth) 1', supersaw: 'Wavy Sawtooth 2', square: 'Lead 1 (square) 3', triangle: 'Ocarina 2', sine: 'Whistle 1', noise: 'Reverse Cymbal 1' };
const optionName = (key, v) => String(byKey.get(key).options.find(([x]) => x === v)?.[1] ?? '').replace(' (hidden)', '');
function toCommon(d, name = `${N} Setup`) {
  return {
    model: COMMON_MODEL, kind: 'performance', name, keyMode: 'multi',
    parts: PARTS.map(({ n, key: s }) => { const o = D.at(n); return { on: true, channel: n, name: D.toneName(d, n), wave: `rom:${D.toneName(d, n)}`, ...(d[o + 3] ? { rhythm: true } : {}), program: d[o + 2], bank: d[o] * 128 + d[o + 1], level: unit(d[o + 4]), pan: bipolar(d[o + 5]), transpose: get(d, `${s}coarse`), low: 0, high: 127 }; }),
    effects: { reverb: { type: optionName('reverb', d[6]), level: unit(d[8]) }, chorus: { type: optionName('chorus', d[9]), level: unit(d[11]) } },
    extra: { family: ID, model: ID, setup: toBase64(d), match: hashBytes(d) },
  };
}
/** The nearest tone of the unit for a name or a wave: its index in D.FLAT, or -1. */
function toneFor(want, drums) { const w = String(want ?? '').replace(/^(rom|sample):/, ''); if (!w) return -1; const pool = NAMES.map((n, i) => [n, i]).filter(([, i]) => !!D.FLAT[i][5] === !!drums), i = nearestName(INWARD[w] ?? w, pool.map(([n]) => n)); return i < 0 ? -1 : pool[i][1]; }
function fromCommon(c, base) {
  const d = Uint8Array.from(base?.length === D.SIZE ? base : D.init()), r = emptyReport();
  if (c.extra?.family === ID && c.extra.setup) { const b = fromBase64(c.extra.setup); if (b.length === D.SIZE) { d.set(D.updated(b)); r.mapped.push('the whole setup'); return { data: d, report: r }; } }
  const single = c.kind !== 'performance' && !c.parts, source = single ? [{ wave: c.osc?.find((o) => o && o.on !== false)?.wave, name: c.name, level: c.amp?.level, transpose: 12 * (typeof c.voice?.octave === 'number' ? c.voice.octave : 0), rhythm: c.kind === 'rhythm' }] : (c.parts ?? []).filter((p) => p && p.on !== false);
  // drums go to part 10 first, the other sounds to the first free part
  const free = new Set(PARTS.map((p) => p.n)), left = [];
  for (const s of source) {
    const own = Number.isInteger(s.channel) && free.has(s.channel) && !!s.rhythm === (s.channel === 9) ? s.channel : null, n = own ?? (s.rhythm && free.has(9) ? 9 : [...free].find((x) => x !== 9)); if (n === undefined) { left.push(s); continue; }
    free.delete(n); const p = PARTS[n], what = s.name || String(s.wave ?? '').replace(/^\w+:/, '') || p.label; let i = toneFor(s.wave, s.rhythm); if (i < 0) i = toneFor(s.name, s.rhythm); if (i < 0 && s.rhythm) i = D.toneIndex(120, 0, 0, 1);
    if (i >= 0) { D.putTone(d, n, i); (NAMES[i] === what ? r.mapped : r.approximated).push(`${p.label}: ${what}${NAMES[i] === what ? '' : ` as ${NAMES[i]}`}`); } else r.dropped.push(`${p.label}: no tone like ${what}`);
    if (typeof s.level === 'number') put(d, `${p.key}vol`, fromUnit(s.level)); if (typeof s.pan === 'number') put(d, `${p.key}pan`, clamp(fromBipolar(s.pan), 1, 127)); if (typeof s.transpose === 'number') put(d, `${p.key}coarse`, clamp(s.transpose, -24, 24));
    if ((s.low ?? 0) > 0 || (s.high ?? 127) < 127) r.dropped.push(`${p.label}: the key range`);
  }
  if (single && source.length) {
    if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('Mono'); if (c.voice?.portamento?.on) { put(d, 'p1port', 1); put(d, 'p1ptime', fromUnit(c.voice.portamento.time)); }
    if (c.filter) r.dropped.push('the filter: the tones have their own'); if ((c.osc ?? []).filter((o) => o && o.on !== false).length > 1) r.dropped.push('more than one oscillator');
  }
  if (left.length) r.dropped.push(`${left.length} more part${left.length > 1 ? 's' : ''}`); return { data: d, report: tidy(r) };
}

// the drum page: differences from the kit, so only pitch and level say something to another unit
const at5 = (note) => (note - D.LOW) * D.DRUM, ownDrums = (c) => (c.extra?.family === ID && c.extra.drums ? fromBase64(c.extra.drums) : null);
const drumsToCommon = (d) => ({ model: COMMON_MODEL, kind: 'rhythm', name: `${N} Drum Instruments`, notes: D.DRUMKEYS.map(({ note }) => ({ note, coarse: d[at5(note)] - 64, level: d[at5(note) + 1] / 127 })), extra: { family: ID, model: ID, drums: toBase64(d), match: hashBytes(d) } });
function drumsFromCommon(c, base) {
  const d = Uint8Array.from(base?.length === D.DRUMS_SIZE ? base : D.initDrums()), r = emptyReport(), b = ownDrums(c); if (b?.length === d.length) { d.set(b); r.mapped.push('all drum instruments'); return { data: d, report: r }; }
  const all = (c.notes ?? []).filter((x) => x && Number.isInteger(x.note)), notes = all.filter((x) => x.note >= D.LOW && x.note < D.LOW + D.KEYS);
  for (const x of notes) { if (typeof x.coarse === 'number') d[at5(x.note)] = clamp(64 + x.coarse, 0, 127); if (typeof x.level === 'number') d[at5(x.note) + 1] = fromUnit(x.level); }
  if (notes.length) r.approximated.push(`${notes.length} drum notes: pitch and level, on the sounds of the kit of part 10`); if (all.length > notes.length) r.dropped.push(`${all.length - notes.length} notes outside keys ${D.LOW} to ${D.LOW + D.KEYS - 1}`);
  if (notes.some((x) => x.wave || x.filter)) r.dropped.push('drum sounds and filters: the kit has its own'); if (notes.some((x) => typeof x.pan === 'number' || x.sends)) r.dropped.push('pan and effect sends: the kit has its own'); return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the pages follow what was sent: a new kit or a GS reset sets other values back
const heard = new WeakMap();
function follow(g) {
  if (!g?.transport?.on || heard.get(g) === g.transport) return; heard.set(g, g.transport);
  g.transport.on('traffic', (e) => {
    const b = e.data; if (e.dir !== 'out' || heard.get(g) !== g.transport) return; const reset = D.isGs(b) && !b[6] && b[7] === 0x7f, s = g.objectData.setup;
    if (reset || (b[0] === (0xc0 | 9) && (!s || s[D.at(9) + 3]))) g.setObjectData('drums', D.initDrums());
  });
}

// ------------------------------------------------------------------ the pages
const SEND_ONLY = `The ${N} cannot send its settings. Click GS reset to start with the values shown here.`;
const RESET = {
  label: 'GS reset', title: 'The parts of the unit and these pages go to the same starting values', sends: true,
  run: async (api) => { if (!(await api.confirm('GS reset', `All MIDI parts, drum instruments and effects of the ${N} go back to their starting values. The pages here follow. The sounds of the panel stay.`, 'Reset'))) return false; const d = D.init(); api.send(D.resetMessages()); api.g.setObjectData('setup', d); api.g.setObjectData('drums', D.initDrums()); return true; },
};
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const scaleGrid = ({ params }) => ({ length: 12, column: 'key', stepLabel: (i) => NOTES[i], lanes: [{ label: 'Cents', kind: 'bar', min: -64, max: 63, zero: 0, steps: NOTES.map((n) => params.find((p) => p.label === n)) }] });
const setupObject = {
  navGroup: 'sounds', groupInfo: { 'Scale Tune': { wide: true, pattern: scaleGrid } },
  key: 'setup', page: 'MIDI Parts', icon: '▦', label: 'MIDI Parts', size: D.SIZE, cols: 3, patchKinds: ['performance', 'patch'], libraryParams: 'shown',
  init: D.init, params: D.PARAMS, sections: D.SECTIONS, name: () => `${N} Setup`, note: `These are the sounds that a computer or another keyboard plays on the ${N}. The keys of the ${N} keep the sounds of its panel. ${SEND_ONLY}`,
  multi: { tab: 'parts', label: 'Parts', count: 16, section: (i) => PARTS[i].key, partLabel: (i) => PARTS[i].label, on: () => true, columns: [{ label: 'Tone', params: ['Tone Group', 'Tone'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Reverb', params: ['Reverb Send'] }, { label: 'Chorus', params: ['Chorus Send'] }], note: 'Part 1 listens to MIDI channel 1, part 2 to channel 2, and so on.' },
  actions: [RESET], sendAll: { memory: false, label: 'Send all', title: 'Sends all parts and the system settings. The unit keeps them until it is switched off', build: D.allMessages }, toCommon, fromCommon,
};
const drumsObject = {
  key: 'drums', page: 'Drum Instruments', icon: '◍', label: 'Drum Instruments', size: D.DRUMS_SIZE, cols: 3, init: D.initDrums, params: D.DRUMPARAMS, sections: [{ key: 'keys', label: 'Keys' }, ...D.DRUMKEYS.map(({ key, label }) => ({ key, label }))], name: () => 'Drum Instruments',
  note: `Changes to the drum kit of part 10, one key after the other. 0 leaves the instrument as the kit has it. A new kit on part 10 sets all of them back. ${SEND_ONLY}`,
  multi: { tab: 'keys', label: 'Keys', count: D.KEYS, section: (i) => D.DRUMKEYS[i].key, partLabel: (i) => D.DRUMKEYS[i].label, on: () => true, columns: ['Pitch', 'Level', 'Pan', 'Reverb', 'Chorus'].map((t) => ({ label: t, params: [t] })) },
  actions: [RESET], sendAll: { memory: false, label: 'Send all', title: 'Sends the values of all 64 keys. The unit keeps them until it is switched off or gets a new kit', build: D.drumMessages }, toCommon: drumsToCommon, fromCommon: drumsFromCommon,
};

const micObject = {
  key: 'mic', page: 'Microphone', icon: '◉', label: 'Microphone', mainlib: false, size: MIC_SIZE, cols: 3, init: D.micInit, params: D.MIC, sections: [{ key: 'mic', label: 'Microphone' }], name: () => 'Microphone',
  note: `The effects of the microphone input. The menu of the ${N} does not show what was sent. The ${N} cannot send its settings: the page starts with the values of a new unit.`,
  sendAll: { memory: false, label: 'Send all', title: 'Sends all microphone settings. The unit keeps them until it is switched off', build: D.micMessages },
};

// ------------------------------------------------------------------ messages by name
const CCS = { 0: 'bank', 5: 'portamento time', 6: 'value', 7: 'volume', 10: 'pan', 32: 'bank LSB', 65: 'portamento', 71: 'resonance', 72: 'release', 73: 'attack', 74: 'cutoff', 75: 'decay', 76: 'vibrato rate', 77: 'vibrato depth', 78: 'vibrato delay', 91: 'reverb', 93: 'chorus', 98: 'NRPN', 99: 'NRPN', 100: 'RPN', 101: 'RPN' };
function describe(b) {
  if (!b?.length) return null; if (D.isFx(b)) return `${N} effects`; if (D.isGs(b)) return b[7] === 0x7f && !b[6] ? `${N} GS reset` : `${N} ${b[6] ? 'part' : 'master'} setting`; if (b[0] >= 0xf0) return null;
  const kind = b[0] & 0xf0, p = PARTS[b[0] & 15].label; return kind === 0xb0 && CCS[b[1]] ? `${N} ${p} ${CCS[b[1]]} ${b[2]}` : kind === 0xc0 ? `${N} ${p} program ${b[1] + 1}` : null;
}

// ------------------------------------------------------------------ demo mode: a unit that keeps what it takes by MIDI (compared with the OS in the emulator test)
export function simulate() { const state = D.memory(); return { state, handle(b) { state.take(b); return b[0] === 0xf0 ? [] : null; } }; }

export default {
  id: ID, name: N, defaultChannel: 0,
  coverage: 'Edits the 16 MIDI parts: 719 tones and drum kits and 69 more that the unit does not list, levels, tone edit, tuning, controllers, scale tune, reverb, chorus, equalizer, the drum instruments of part 10 and the microphone effects. Not covered: panel sounds, styles, songs. They have no MIDI messages. The unit cannot send its settings: keep yours as files or in the Head Library. From its own OS 1.09 in an emulator: no unit was connected.',
  minGap: 4, link: ({ output = '' } = {}) => ({ key: 'midi', label: `MIDI ("${output}")`, short: 'MIDI', can: ['sysex', 'cc', 'nrpn', 'pc', 'notes', 'bend'], note: `The ${N} answers no request: the editor sends, nothing comes back.` }),
  linkNeeds: { reply: `an answer, which the ${N} does not give` }, identity: false, ports: { output: /\bE-?X50\b/i }, sds: false, simulate, describe, isOwn: D.isFx, recognise: () => false,
  libraryItems: (msgs) => msgs.map((m, i) => ({ key: String(i), label: describe(m) ?? `Message ${i + 1}`, object: null, name: '', msgs: [m] })),
  status: (g) => { follow(g); return []; }, objects: [setupObject, drumsObject, micObject], midiNotes: [`The ${N} answers no request by MIDI.`, 'Each part has its own MIDI channel, 1 to 16. Part 10 has the drums.'], _test: { toneFor, follow },
};
