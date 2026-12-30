// Roland R-5 Human Rhythm Composer (1989): instruments, pads, Feel patches, MIDI and system over its own messages; songs and patterns are kept whole. Built from its
// owner's manual alone (roland-r5-model.js, docs/devices/roland-r-5.md); nothing ran in an emulator or on hardware. Shared with the TD-5: roland-td-early.js.
import * as P from './roland-r5-model.js';
import { tdEditor, column, upTo } from './roland-td-early.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';

const { M, N, INTERNAL } = P, ID = 'roland-r-5', CHANNEL = 9, dev = (ctx) => (ctx?.channel ?? CHANNEL) & 15; // the basic channel is the device number as well
const U = tdEditor({ M, dev, WHERE: {} });
const NEAR = { 35: 36, 40: 38, 43: 41, 47: 45, 50: 48, 55: 49, 52: 49, 59: 51, 61: 60, 66: 65, 68: 67, 72: 71, 82: 70, 86: 87 };

// ---------------------------------------------------------------- the shared model
const native = (what, d) => ({ family: ID, model: ID, what, data: toBase64(d), match: hashBytes(d) });
const mine = (c, what, size) => { const d = c?.extra?.family === ID && c.extra.what === what ? fromBase64(c.extra.data) : null; return d?.length === size ? d : null; };
function toCommon(d) {
  const seen = new Set(), notes = P.INSTS.flatMap(([name, note], n) => {
    if (note === null || seen.has(note)) return []; seen.add(note);
    const o = 10 * n, p = P.getPitch(d, o), coarse = Math.trunc(p / 10);
    return [{ note, label: P.instName(n), name, level: d[P.LEVEL + n] / 15, pan: d[o + 7] < 7 ? (d[o + 7] - 3) / 3 : 0, coarse, fine: (p - coarse * 10) * 10 }];
  });
  return { model: COMMON_MODEL, kind: 'rhythm', name: 'R-5 instruments', notes, extra: native('sounds', d) };
}
function fromCommon(c, base) {
  const r = emptyReport(), size = M.objects.sounds.size, own = mine(c, 'sounds', size);
  if (own) { r.mapped.push('all instruments'); return { data: own, report: r }; }
  const d = Uint8Array.from(base?.length === size ? base : P.firstSounds()), free = new Set(upTo(INTERNAL)); let used = 0, lost = 0;
  for (const x of (c?.notes ?? []).filter((q) => Number.isFinite(q?.note))) {
    const n = [...free].find((i) => P.INSTS[i][1] === x.note) ?? [...free].find((i) => P.INSTS[i][1] !== null && P.INSTS[i][1] === NEAR[x.note]);
    if (n === undefined) { lost++; continue; }
    free.delete(n); used++;
    if (Number.isFinite(x.level)) d[P.LEVEL + n] = clamp(x.level * 15, 0, 15);
    if (Number.isFinite(x.coarse) || Number.isFinite(x.fine)) P.setPitch(d, 10 * n, (x.coarse || 0) * 10 + (x.fine || 0) / 10);
    if (Number.isFinite(x.pan)) d[10 * n + 7] = clamp(3 + 3 * x.pan, 0, 6);
  }
  if (used) r.approximated.push(`${used} drum(s): level, pitch and pan on the instrument of the same kind`);
  if (lost) r.dropped.push(`${lost} drum(s) with no instrument of their kind here`);
  if (!used && !lost) r.dropped.push('No drums in the source: the R-5 plays only its own instruments');
  return { data: d, report: tidy(r) };
}
const kept = (what, first, word) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'setup', name: `R-5 ${word}`, extra: native(what, d) }),
  fromCommon: (c, base) => { const r = emptyReport(), size = M.objects[what].size, d = mine(c, what, size); if (d) r.mapped.push('all of it'); else r.dropped.push(`Only ${word} of an R-5 fit here`); return { data: d ?? Uint8Array.from(base?.length === size ? base : first()), report: r }; },
});

// ---------------------------------------------------------------- pages
const table = (label, section, rows, columns, param, more) => ({
  label, keepOrder: true, places: true, section, maps: (d) => [{ key: 'all', label: `${rows.length} ${label.toLowerCase()}`, kit: { label: '', notes: rows.map((t, note) => ({ note, label: typeof t === 'function' ? t(d) : t })) } }],
  columns: columns.map(([key, text]) => column(key, text, param(0, key))), param: (_k, col, n) => param(n, col), channel: () => null, ...more,
});
const names = upTo(N).map(P.instName), LIVE = 'The R-5 keeps each change at once.';
const sounds = U.setupObject({
  page: 'Instruments', icon: '◆', label: 'Instruments', init: P.firstSounds, params: P.SOUND_PARAMS, sections: [{ key: 'pads', label: 'All' }, ...P.SOUND_SECTIONS], mainlib: true,
  kit: table('Instruments', 'pads', names, [['pitch', 'PITCH'], ['decay', 'DECAY'], ['decay2', 'DECAY 2'], ['nuance', 'NUANCE'], ['out', 'OUTPUT'], ['assign', 'ASSIGN'], ['curve', 'CURVE'], ['level', 'LEVEL']], P.soundParam),
  groupInfo: Object.fromEntries(names.map((t) => [t, { envelope: false }])), note: `68 instruments and 26 copies. ${LIVE}`, category: () => 'none', patchKinds: ['rhythm'], toCommon, fromCommon,
}, 'sounds');
const pads = U.setupObject({
  page: 'Pads', icon: '▦', label: 'Pads', init: P.firstPads, params: P.PAD_PARAMS, sections: [{ key: 'pads', label: 'All' }, ...P.BANKS.map((b, i) => ({ key: `b${i}`, label: b === 'M' ? 'MULTI' : `PAD BANK ${b}` }))], mainlib: true,
  kit: table('Pads', 'pads', upTo(96).map((i) => P.padName(i)), [['inst', 'INST'], ['pitch', 'PITCH'], ['decay', 'DECAY'], ['nuance', 'NUANCE'], ['pan', 'PAN']], P.padParam),
  groupInfo: Object.fromEntries(upTo(96).map((i) => [P.padName(i), { envelope: false }])), note: `PITCH, DECAY and NUANCE of a pad are added to those of its instrument. ${LIVE}`, ...kept('pads', P.firstPads, 'pads'),
}, 'pads');
const feel = U.setupObject({
  page: 'Feel', icon: '∿', label: 'Feel patches', cols: 4, init: P.firstFeel, params: P.FEEL_PARAMS, sections: P.FEEL_SECTIONS, mainlib: true,
  groupInfo: { GROOVE: { wide: true, note: 'What the groove adds at each step. TYPE: the number of steps, STEP: their length.', steps: { lanes: { VELO: 'VELO', DECAY: 'DECAY', PITCH: 'PITCH', NUANCE: 'NUANCE' }, end: 'TYPE' } } },
  note: `A Feel patch changes up to 8 instruments while a pattern plays: by a groove (GRV) and at random (RND). ${LIVE}`, ...kept('feel', P.firstFeel, 'Feel patches'),
}, 'feel');
const midi = U.setupObject({
  page: 'MIDI', icon: '⇄', label: 'MIDI', init: P.firstMidi, params: P.MIDI_PARAMS, sections: [{ key: 'pads', label: 'Notes' }, ...upTo(4).map((i) => ({ key: `s${i}`, label: `PFM SECTION ${i + 1}` })), { key: 'm', label: 'Switches and controllers' }, { key: 'n', label: 'Notes one by one' }],
  kit: table('Notes', 'pads', names, [['note', 'NOTE NUMBER'], ['tx', 'TRANSMIT CHANNEL']], P.midiParam),
  multi: {
    page: 'MIDI channels', label: 'PFM sections', count: 4, section: (i) => `s${i}`, partLabel: (i) => `PFM SECTION ${i + 1}`,
    columns: [{ label: 'Channel', params: ['RECEIVE CHANNEL'], role: 'channel' }, { label: 'Instrument', params: ['INST'], role: 'patch' }], on: (i, d) => d[120 + i] < 16, channels: [...upTo(16).map((c) => [c, String(c + 1)]), [16, 'OFF']],
    note: 'A PFM section plays one instrument from a keyboard.',
  },
  note: 'EXCLSV RX and the receive channel of the instruments are not in MIDI data: set them on the unit.',
}, 'midi');
const system = U.setupObject({ page: 'System', icon: '⚙', label: 'System', init: P.firstSystem, params: P.SYSTEM_PARAMS, sections: [{ key: 'x', label: 'System' }], autoLoad: true, note: LIVE }, 'system');

// ---------------------------------------------------------------- the dump; songs and patterns in the unit's own form
const opaque = { test: (b) => b[0] >= 1 && b[0] <= 3, end: () => true, label: 'songs and patterns' };
const whole = (label, address, size, seconds) => ({ label, entry: label, seconds, gap: 200, quiet: 2500, timeout: 5000, optional: true, bytes: (ctx) => M.message(dev(ctx), 0x11, [...address, ...size]), accept: (raw) => { const b = M.bodyOf(Uint8Array.from(raw)); return !!b && (address[0] === 1 ? b[0] === 1 : b[0] === 2 || b[0] === 3); } });
const steps = [['sounds', 3], ['pads', 2], ['feel', 2], ['midi', 1], ['system', 1]].map(([key, seconds]) => U.step(key, 0, { seconds, gap: 200 }));
const fullDump = [...steps, whole('Songs', [1, 0, 0, 0], [1, 0, 0, 0], 5), whole('Patterns', [2, 0, 0, 0], [1, 0x48, 0, 0], 25)];
export function simulate() {
  const own = { sounds: [P.firstSounds()], pads: [P.firstPads()], feel: [P.firstFeel()], midi: [P.firstMidi()], system: [P.firstSystem()] };
  own.sounds[0].forEach((_, i, d) => { if (i < 680 && i % 10 === 4) d[i] = 10 + (i * 3) % 40; });
  return U.simulator({ own, device: CHANNEL, answer: ([a]) => (a === 1 || a === 2 ? [M.message(CHANNEL, 0x12, [a, 0, 0, 0, 1, 2, 3])] : []) });
}
export const def = {
  simulate, fromDocs: true,
  coverage: 'Edits the R-5\'s instruments, pads, Feel patches, MIDI and system settings as you change them; saves its songs and patterns and sends them back. Built from its manual, not checked on a unit.',
  sysex: { manufacturer: [0x41], model: M.model, deviceIdDefault: CHANNEL }, deviceId: false, defaultChannel: CHANNEL, identity: false,
  gapAfter: (raw) => (!M.isOwn(raw) ? 0 : M.isRequest(raw) ? 200 : 40), // the R-8 takes nothing for some 80 ms after its own answer
  unitSetup: [
    { name: 'EXCLSV RX', value: 'ON', where: 'MIDI, FNC SW (key 3), SELECT until it shows', need: 'everything this editor does.', required: true, more: 'The R-5 takes data only while its sequencer is stopped.' },
    { name: 'INST SECTION receive channel', value: '10', where: 'MIDI, IN_SEC (key 1), CHANNEL (key 1)', need: 'reading and storing.', required: true, more: 'Another channel works too: set it on the Connect page. It is the device number of the R-5 as well.' },
  ],
  ...U.library(opaque), requests: fullDump.map(({ label, bytes }) => ({ label, bytes })), fullDump, objects: [sounds, pads, feel, midi, system],
  midiNotes: ['The R-5 has no edit buffer: what is changed here is changed in its memory.', 'Program changes select a pattern (Pattern Play) or a Feel patch (Song Play), with PROG CHG at ON.'],
};
export default def;
export const _test = { U };
