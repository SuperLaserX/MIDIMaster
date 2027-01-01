// UDO DMNO: the patch and performance files on its drive, its waveform files, and the few messages that UDO names. Its program is
// encrypted and was not opened. Of a patch only the name and the seven slots of the modulation matrix are known: the rest stays byte for
// byte. docs/devices/udo-dmno.md
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { wavetables } from './udo-super-common.js';
import * as F from './udo-drive-files.js';
import { drivePage, driveFiles, writeAsked } from './udo-drive.js';
import { demoDrive, emptyFile } from './udo-drive-demo.js';

const KINDS = ['ud4', 'xd4'], SLOTS = 7, MATRIX = 0x222, LAYERS = [0x40, 0x3a0], KEPT_FROM = 0x40;
/** The numbers of the manual, page 71; 0: nothing. */
export const SOURCES = ['Off', 'Oscillator 2', 'LFO 1', 'LFO 2', 'Envelope 1', 'Envelope 2', 'Velocity', 'Aftertouch', 'Expression pedal', 'Envelope follower', 'Note number'];
export const TARGETS = ['Off', 'LFO 1 rate', 'Filter cutoff', 'Filter cutoff, downwards', 'Envelope 1 to filter cutoff', 'Envelope 1 depth', 'LFO 1 depth', 'Oscillator 2 to oscillator 1', 'Oscillator 1 wave', 'Oscillator 1 mix', 'Oscillator 2 mix', 'Filter resonance', 'Envelope 1 decay', 'Delay time', 'VCA level', 'Envelope 1 attack'];
const rd = (d, o) => d[o] | (d[o + 1] << 8), wr = (d, o, v) => { d[o] = v & 255; d[o + 1] = (v >> 8) & 255; }, s16 = (d, o) => (rd(d, o) << 16) >> 16, clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
/** A number that the manual does not have stays in the file and is shown as such. */
const choice = (names, what) => ({ control: 'list', options: names.map((t, i) => [i, t]), format: (v) => names[v] ?? `Newer ${what} ${v}` });

function matrix(at, prefix = '', section = 'matrix', title = '') {
  return Array.from({ length: SLOTS }, (_, i) => {
    const o = at + MATRIX + 16 * i, group = `${title}Slot ${i + 1}`, base = { group, section, offset: o };
    return [
      { ...base, key: `${prefix}src${i + 1}`, label: 'Source', size: 2, min: 0, max: SOURCES.length - 1, ...choice(SOURCES, 'source'), get: (d) => rd(d, o), set: (d, v) => wr(d, o, v), help: 'What moves the destination' },
      { ...base, offset: o + 2, key: `${prefix}dst${i + 1}`, label: 'Destination', size: 2, min: 0, max: TARGETS.length - 1, ...choice(TARGETS, 'destination'), get: (d) => rd(d, o + 2), set: (d, v) => wr(d, o + 2, v), help: 'What is moved' },
      { ...base, offset: o + 4, key: `${prefix}amt${i + 1}`, label: 'Amount', size: 2, min: -64, max: 63, control: 'slider', get: (d) => s16(d, o + 4), set: (d, v) => wr(d, o + 4, clamp(v, -64, 63)), format: (v) => (v > 0 ? `+${v}` : String(v)), help: 'How far, up or down' },
    ];
  }).flat();
}
const groupsOf = (params) => [...new Set(params.map((p) => p.group))].map((group) => ({ group }));
/** The start page before a file is open: right at the start, nothing in it. It cannot be written to a unit. */
const empty = (kind) => (d) => (kind === 'ud4' ? [0] : LAYERS).every((at) => d.subarray(at + KEPT_FROM, at + 0x90).every((v) => !v));
const field = (at = 0) => ({ length: F.LONGEST, allow: F.allowed, get: (d) => F.readName(d, at), set: (d, v) => { F.writeName(d, v, at); return d; }, help: 'Letters, digits and _ ! & \' -, no spaces' });

function translators(kind) {
  const patch = kind === 'ud4', at0 = patch ? 0 : LAYERS[0];
  return {
    toCommon: (d) => ({
      model: COMMON_MODEL, kind: patch ? 'patch' : 'multi', name: F.readName(d),
      extra: { family: 'udo-dmno', kind, data: toBase64(d), match: hashBytes(d), matrix: Array.from({ length: SLOTS }, (_, i) => { const o = at0 + MATRIX + 16 * i; return [SOURCES[rd(d, o)] ?? null, TARGETS[rd(d, o + 2)] ?? null, s16(d, o + 4)]; }) },
    }),
    fromCommon: (c) => {
      const r = emptyReport(), x = c?.extra; if (x?.family === 'udo-dmno' && x.kind === kind && x.data) { const b = fromBase64(x.data); if (!F.problem(kind, b)) { r.mapped.push('The whole file (exact)'); return { data: Uint8Array.from(b), report: r }; } }
      const d = emptyFile(kind, F.cleanName(c?.name ?? '')); r.mapped.push('Name'); r.dropped.push('The sound: only the name and the modulation matrix of a DMNO file are known'); return { data: d, report: tidy(r) };
    },
  };
}
const KEPT = 'Not known, and kept byte for byte: oscillators, mixer, filter, envelopes, LFOs, voices, arpeggiator and effects.';
async function openFile(api, kind, key) {
  const [f] = await pickFiles(F.KINDS[kind].ext, false) ?? []; if (!f) return; const b = new Uint8Array(await f.arrayBuffer()), why = F.problem(kind, b); if (why) throw new Error(`${f.name}: ${why}.`); api.g.setObjectData(key, b);
}
const readyFor = (api, kind) => { if (!api.g.demo && empty(kind)(api.data)) throw new Error('There is no sound here yet. Open a file first, on this page or on the Drive page.'); };
const common = (kind, key) => [
  { label: 'Write to the drive...', sends: false, title: 'To one place on the drive of the DMNO, after a question', run: async (api) => { readyFor(api, kind); await writeAsked(api.g, KINDS, { kind, name: F.readName(api.data), bytes: Uint8Array.from(api.data) }, { form: api.form, confirm: api.confirm }); } },
  { label: 'Open file', sends: false, title: `A ${F.KINDS[kind].ext} file of this computer`, run: (api) => openFile(api, kind, key) },
  { label: 'Save file', sends: false, title: `As a ${F.KINDS[kind].ext} file on this computer`, run: async (api) => { readyFor(api, kind); downloadBlob(Uint8Array.from(api.data), F.fileName(kind, 1, F.readName(api.data) || 'Patch')); } },
];
const patchParams = matrix(0), perfParams = [...matrix(LAYERS[0], 'a', 'one', 'First patch, '), ...matrix(LAYERS[1], 'b', 'two', 'Second patch, ')];
const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: F.DMNO_PATCH, cols: 3, init: () => emptyFile('ud4'), params: patchParams, sections: [{ key: 'matrix', label: 'Modulation matrix' }], layout: groupsOf(patchParams),
  name: (d) => F.readName(d), setName: (d, v) => F.writeName(d, v), nameField: field(), category: () => 'none', notLive: true, toSyx: null, ...translators('ud4'),
  note: `A patch is a file on the drive of the DMNO: open one here or on the Drive page. ${KEPT}`, actions: common('ud4', 'patch'),
};
/** The patch of the Patch page into a layer of the performance, or out of it. */
const layerMove = (label, title, run) => ({ label, sends: false, title, run: async (api) => { const r = await api.form(label, [{ key: 'n', label: 'Patch', type: 'select', value: '0', options: [{ value: '0', label: 'First' }, { value: '1', label: 'Second' }] }], 'Copy'); if (r) run(api, LAYERS[Number(r.n)]); } });
const performance = {
  key: 'performance', page: 'Performance', icon: '▣', label: 'Performance', size: F.DMNO_PERF, cols: 3, init: () => emptyFile('xd4'), params: perfParams, sections: [{ key: 'one', label: 'First patch' }, { key: 'two', label: 'Second patch' }], layout: groupsOf(perfParams),
  name: (d) => F.readName(d), setName: (d, v) => F.writeName(d, v), nameField: field(), category: () => 'none', notLive: true, toSyx: null, ...translators('xd4'),
  note: `A performance is a file with two whole patches. ${KEPT} The play mode, the split point and the mix are kept too.`,
  actions: [...common('xd4', 'performance'),
    layerMove('Copy a patch out', 'To the Patch page', (api, at) => api.g.setObjectData('patch', Uint8Array.from(api.data).slice(at, at + F.DMNO_PATCH))),
    layerMove('Copy a patch in', 'The patch of the Patch page', (api, at) => { const p = api.g.objectData?.patch ?? emptyFile('ud4'); if (!api.g.demo && empty('ud4')(p)) throw new Error('The Patch page has no sound yet. Open a patch there first.'); const d = Uint8Array.from(api.data); d.set(p, at); api.setData(d); }),
  ],
};

// ------------------------------------------------------------------ over MIDI: only what UDO names
const WAVES = ['Triangle', 'Sawtooth', 'Sample and hold', 'Square', 'Ramp', 'Noise'], AT = [21, 43, 64, 85, 107], ch = (ctx, n) => ((ctx?.channel ?? 0) + n) & 15;
const place = (i) => `${'ABCDEFGH'[i >> 4]}${((i >> 3) & 1) + 1}-${(i & 7) + 1}`;
const liveParams = [
  { key: 'program', label: 'Program change', group: 'Select', section: 'live', offset: 0, control: 'list', noRandom: true, options: [[0, '-'], ...Array.from({ length: 128 }, (_, i) => [i + 1, `${i + 1}: ${place(i)}`])], help: 'The banks A1 to H2. It loads a patch or a performance, as the unit is set' },
  ...[0, 1].flatMap((n) => [
    { key: `delay${n + 1}`, label: 'Delay time', group: `DMNO ${n + 1}`, section: 'live', offset: 1 + 2 * n, min: 0, max: 128, control: 'slider', noRandom: true, format: (v) => (v ? String(v - 1) : '?'), parse: (t) => (/^\s*\d+\s*$/.test(t) ? clamp(Number(t), 0, 127) + 1 : null), help: 'CC 12, from the shortest to the longest note value' },
    { key: `lfo${n + 1}`, label: 'LFO 2 waveform', group: `DMNO ${n + 1}`, section: 'live', offset: 2 + 2 * n, control: 'list', noRandom: true, options: [[0, '?'], ...WAVES.map((t, i) => [i + 1, t])], help: 'CC 105. The order of the waveforms is that of the manual, not yet tried on a unit' },
  ]),
];
const cc = (p, d, ctx) => {
  const v = d[p.offset]; if (!v) return []; if (p.key === 'program') return [[0xc0 | ch(ctx, 0), v - 1]]; const c = ch(ctx, p.offset > 2 ? 1 : 0);
  return p.key.startsWith('delay') ? [[0xb0 | c, 12, v - 1]] : [[0xb0 | c, 105, [0, ...AT][v - 1]]];
};
function hear(raw, d, ctx) {
  const [s, a, v] = raw; let at = -1, x = 0; for (const n of [0, 1]) if ((s & 15) === ch(ctx, n)) { if ((s & 0xf0) === 0xc0 && !n) { at = 0; x = a + 1; } if ((s & 0xf0) === 0xb0 && a === 12) { at = 1 + 2 * n; x = v + 1; } if ((s & 0xf0) === 0xb0 && a === 105) { at = 2 + 2 * n; x = AT.filter((k) => k <= v).length + 1; } }
  if (at < 0 || d[at] === x) return null; const o = Uint8Array.from(d); o[at] = x; return o;
}
const live = {
  key: 'live', page: 'Live', icon: '♬', label: 'Live', size: 5, cols: 3, needs: 'cc', init: () => new Uint8Array(5), params: liveParams, sections: [{ key: 'live', label: 'Live' }], layout: groupsOf(liveParams), mainlib: false, generator: false, name: () => '', category: () => 'none', toSyx: null,
  note: 'UDO has not published the controllers of the DMNO. These two are named in its release notes. A "?" is not set yet: the unit cannot be read.',
  sendParam: (p, _v, d, ctx) => cc(p, d, ctx), receive: hear,
};
const NAMES = { 12: 'delay time', 105: 'LFO 2 waveform' };

export default {
  coverage: 'Patch and performance files on its drive: read, backed up, and written one at a time with a copy first and a read back; names, the modulation matrix, patches in and out of performances. Everything else in a file is kept as it is. Makes .wd4 waveform files. Live: program change, delay time, LFO 2 waveform.',
  fromDocs: true, sysex: null, noSysex: true, identity: false, sds: false, deviceId: false, minGap: 1, objects: [patch, performance, live], files: driveFiles(KINDS, { ud4: 'patch', xd4: 'performance' }), readFile: (_name, b) => { const k = F.kindOf(b, KINDS); return k ? [{ object: k === 'ud4' ? 'patch' : 'performance', name: F.readName(b), data: Uint8Array.from(b) }] : null; },
  pages: [drivePage({ kinds: KINDS, drive: 'DMNO', unlock: 'To write files, switch the unit off, hold SHIFT and switch it on. Release SHIFT when the LED of LFO 1 flashes. Then connect USB.', open: (g, k, b) => { const key = k === 'ud4' ? 'patch' : 'performance'; g.setObjectData(key, b); location.hash = `#/d/udo-dmno/${key}`; }, demoFiles: () => demoDrive(KINDS, 'DMNO') })],
  wavetables: wavetables('DMNO', { ext: '.wd4', size: 2048, osc: 'oscillators 1 and 2 and LFO 1', hold: 'SHIFT' }),
  recognise: () => false, isOwn: () => false,
  describe: (raw) => ((raw?.[0] & 0xf0) === 0xb0 && NAMES[raw[1]] ? `DMNO ${NAMES[raw[1]]}: ${raw[2]}` : null),
  simulate: (o = {}) => { const st = { data: new Uint8Array(5) }; return { state: st, handle(b) { st.data = hear(b, st.data, { channel: o.channel ?? 0 }) ?? st.data; return []; } }; },
  link: () => ({ key: 'midi', label: 'USB or MIDI IN', short: 'MIDI', can: ['cc', 'notes', 'pc', 'bend', 'touch'], note: 'The DMNO takes notes, program changes and controllers. Its patches are files on its drive.' }), linkNeeds: { sysex: 'System Exclusive, whose layout UDO has not published', reply: 'answers, which the unit does not give' },
  unitSetup: [
    { name: 'MIDI Channel, Ch', value: 'The channel chosen here', where: 'SHIFT, MIDI CH, encoder A', need: 'the Live page.', required: true, more: 'This is DMNO 1. DMNO 2 has the next channel, so do not use 16.' },
    { name: 'Rx Edits', value: 'On', where: 'SHIFT, TX/RX E, encoder C', need: 'delay time and LFO 2 waveform.' },
    { name: 'Rx Prog. Change', value: 'On', where: 'SHIFT, TX/RX P, encoder C', need: 'program changes.' },
  ],
  midiNotes: ['Program changes reach the banks A1 to H2 only, as UDO says for firmware 1.72.', 'The manual names a dump of the current patch and performance as SysEx, but says that it is reserved for future use.', 'The drive must be unlocked for writing. The unit reads new files only after it is switched off and on.'],
  _test: { SOURCES, TARGETS, LAYERS, MATRIX, empty, openFile },
};
