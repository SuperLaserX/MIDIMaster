// The Roland MV-8000 and MV-8800 (Production Studio). Over MIDI they take notes, controllers and program changes for the patches of
// their parts. They have no System Exclusive for their data: a patch with its samples is a file (roland-mv8000-file.js), the same for
// both. Checked with the units' own operating systems (docs/devices/roland-mv-8000.md).
import { readParam, writeParam } from '../../core/model/memmap.js';
import { formDialog } from '../../core/ui/dom.js';
import { table, airDef, channelOf, controlObject } from './roland-air-control.js';
import { noteText } from './roland-mv8000-data.js';
import * as M from './roland-mv8000-patch.js';
import { readFile, isFile } from './roland-mv8000-file.js';
import { filePage, newFile } from './roland-mv8000-page.js';

const pan = (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : '0'), signed = (v) => (v > 0 ? `+${v}` : String(v)), onOff = { options: [[0, 'Off'], [1, 'On']] };
const about = { cc: 0, how: 'centre', min: -64, format: signed };

export function mvDef({ unit, ports }) {
  const S = { file: newFile(), shown: { partial: 0 } }, P = M.patchParams(S.shown, () => S.file.samples);
  const T = table([
    ['program', 'Patch', 'Select', { options: Array.from({ length: 128 }, (_, i) => [i, `U${String(i + 1).padStart(3, '0')}`]) }, 0, 'Selects a patch of the patch library for the part.', { control: 'select' }],
    ['volume', 'Volume', 'Part', 127, 100, 'The level of the part.', { cc: 7 }], ['pan', 'Pan', 'Part', 63, 0, 'The place of the part, left to right.', { ...about, cc: 10, format: pan }],
    ['chorus', 'Delay/Chorus Send', 'Part', 127, 0, 'The amount sent to the delay or chorus.', { cc: 93 }], ['reverb', 'Reverb Send', 'Part', 127, 0, 'The amount sent to the reverb.', { cc: 91 }],
    ['mod', 'Modulation', 'Part', 127, 0, 'What it moves is a setting of the patch.', { cc: 1 }], ['hold', 'Hold', 'Part', onOff, 0, 'On: the notes stay, as with a pedal.', { cc: 64, control: 'switch', how: 'switch' }],
    ['cutoff', 'Cutoff Offset', 'Patch offsets', 63, 0, 'Added to the cutoff of every partial.', { ...about, cc: 74 }], ['reso', 'Resonance Offset', 'Patch offsets', 63, 0, 'Added to the resonance of every partial.', { ...about, cc: 71 }],
    ['attack', 'Attack Offset', 'Patch offsets', 63, 0, 'Added to the attack of every partial.', { ...about, cc: 73 }], ['release', 'Release Offset', 'Patch offsets', 63, 0, 'Added to the release of every partial.', { ...about, cc: 72 }],
    ['porta', 'Portamento', 'Portamento', onOff, 0, 'The pitch glides from note to note.', { cc: 65, control: 'switch', how: 'switch' }], ['time', 'Portamento Time', 'Portamento', 127, 20, 'The time of the glide.', { cc: 5 }], ['legato', 'Legato', 'Portamento', onOff, 0, 'On, with a mono patch: a new note under a held note changes the pitch only.', { cc: 68, control: 'switch', how: 'switch' }],
  ]);
  const co = controlObject(unit, T), program = T.by.get('program');
  const control = {
    ...co, key: 'control', page: 'Control', icon: '◆', label: 'Control', mainlib: false, generator: false,
    sendParam: (p, v, d, ctx) => (p === program ? [0xc0 | channelOf(ctx), readParam(d, p)] : co.sendParam(p, v, d, ctx)),
    sendAll: { ...co.sendAll, title: `Sends every control of this page to the ${unit}, without the patch` },
    layout: ['Select', 'Part', 'Patch offsets', 'Portamento'].map((group) => ({ group })),
    groupInfo: { 'Patch offsets': { note: 'They change the patch of the part until the unit loads it again.', envelope: false }, Select: { note: 'The unit cannot send the patch it has now.' } },
    note: 'Part 1 is on MIDI channel 1, part 2 on channel 2, and so on up to 16.',
    actions: [
      { label: 'Mono', title: 'One note at a time, for the patch of the part', run: (api) => api.send([0xb0 | channelOf(api.ctx), 126, 1]) }, { label: 'Poly', title: 'Many notes at a time, for the patch of the part', run: (api) => api.send([0xb0 | channelOf(api.ctx), 127, 0]) },
      { label: 'Notes off', title: 'Ends every note of the part', run: (api) => api.send([0xb0 | channelOf(api.ctx), 123, 0]) },
    ],
  };

  const partials = (d) => Array.from({ length: M.PARTIALS }, (_, n) => ({ value: String(n), label: `${M.place(n)} ${M.partialName(d, n)}` })), keys = Array.from({ length: M.KEYS }, (_, i) => ({ value: String(i + M.FIRST_KEY), label: noteText(i + M.FIRST_KEY) }));
  const ask = (api) => api.formDialog ?? formDialog, put = (api, d) => api.g.setObjectData('patch', d);
  const patch = {
    key: 'patch', page: 'Patch', icon: '▤', label: 'Patch', notLive: true, size: M.PATCH, params: P.params, cols: 5, init: M.init, name: M.nameOf,
    sections: [['patch', 'Patch'], ['keys', 'Keys'], ['partial', 'Partial'], ['samples', 'Samples (SMT)'], ['filter', 'Filter'], ['amp', 'Amplifier'], ['lfo', 'LFO']].map(([key, label]) => ({ key, label })),
    nameField: [
      { length: M.NAME, chars: M.NAME_CHARS, help: 'Up to 12 characters', get: M.nameOf, set: (d, t) => { const o = Uint8Array.from(d); M.setName(o, t); return o; } },
      { length: M.NAME, chars: M.NAME_CHARS, label: 'Name of the partial', section: 'partial', card: 'Partial name', help: 'Up to 12 characters', get: (d) => M.partialName(d, S.shown.partial), set: (d, t) => { const o = Uint8Array.from(d); M.setPartialName(o, S.shown.partial, t); return o; } },
      ...Array.from({ length: 6 }, (_, b) => ({ length: M.NAME, chars: M.NAME_CHARS, label: `Pad bank ${b + 1}`, section: 'patch', card: 'Pad banks', help: 'Up to 12 characters', get: (d) => M.bankName(d, b), set: (d, t) => { const o = Uint8Array.from(d); M.setBankName(o, b, t); return o; } })),
    ],
    kit: {
      label: 'Keys', section: 'keys', keepOrder: true, maps: (d) => [{ key: 'keys', label: '', kit: { label: '', notes: keys.map((k) => { const n = M.keyPartial(d, Number(k.value)); return { note: Number(k.value), label: n < 0 ? '-' : M.partialName(d, n) }; }) } }], columns: [{ key: 'partial', label: 'Partial', help: 'The partial that the key plays.' }],
      param: (_map, _col, note) => P.keyParam(note) ?? null, channel: (_map, g) => channelOf(g?.ctx), playTitle: `Plays the part of the ${unit}. It has its own patch, not this one.`, note: 'A pad bank has 16 partials: 1-01 is bank 1, pad 1.',
    },
    groupInfo: {
      'Not on the screens': { note: 'The unit stores and uses these two, but it has no screen for them.' }, 'Partial shown': { note: 'The page shows one of the 96 partials.' },
      'Filter envelope': { envelope: { times: ['p-fT1', 'p-fT2', 'p-fT3', 'p-fT4'], levels: ['p-fL1', 'p-fL2', 'p-fL3', 'p-fL4'], start: 0, sustain: 2 } }, 'Amp envelope': { envelope: { times: ['p-aT1', 'p-aT2', 'p-aT3', 'p-aT4'], levels: ['p-aL1', 'p-aL2', 'p-aL3', 0], start: 0, sustain: 2 } },
      'SMT 1': { note: 'A partial plays up to four samples. Points count frames of 1/44100 second.' }, Offsets: { envelope: false },
    },
    note: `The ${unit} has no MIDI messages for its patches. Open a patch file on the Patch file page, edit the patch here, then save the file there.`,
    actions: [
      { label: 'Set keys...', title: 'Gives a range of keys to one partial, or one partial to each key', run: async (api) => {
        const d = Uint8Array.from(api.data), r = await ask(api)('Set keys', [{ key: 'from', label: 'From', type: 'select', value: '36', options: keys }, { key: 'to', label: 'To', type: 'select', value: '51', options: keys }, { key: 'partial', label: 'Partial', type: 'select', value: String(S.shown.partial), options: [{ value: '-1', label: 'Off' }, ...partials(d)] }, { key: 'step', label: 'Next keys', type: 'select', value: '0', options: [{ value: '0', label: 'The same partial' }, { value: '1', label: 'The next partial for each key' }] }], 'Set'); if (!r) return;
        const [a, b] = [Number(r.from), Number(r.to)].sort((x, y) => x - y), n = Number(r.partial); for (let k = a; k <= b; k++) { const v = n < 0 ? -1 : n + (Number(r.step) ? k - a : 0); if (v < M.PARTIALS) M.setKeyPartial(d, k, v); } put(api, d);
      } },
      { label: 'Copy partial...', title: 'Copies a partial into another place', run: async (api) => {
        const d = Uint8Array.from(api.data), r = await ask(api)('Copy partial', [{ key: 'from', label: 'From', type: 'select', value: String(S.shown.partial), options: partials(d) }, { key: 'to', label: 'To', type: 'select', value: String((S.shown.partial + 1) % M.PARTIALS), options: partials(d) }], 'Copy', 'The copy replaces the partial in that place.'); if (!r) return;
        M.copyPartial(d, Number(r.from), Number(r.to)); S.shown.partial = Number(r.to); put(api, d);
      } },
    ],
    generator: { parts: [{ key: 'patch', label: 'Patch', sections: ['patch'] }, { key: 'partial', label: 'Partial shown', sections: ['partial', 'samples'] }, { key: 'filter', label: 'Filter', sections: ['filter'] }, { key: 'amp', label: 'Amplifier', sections: ['amp'] }, { key: 'lfo', label: 'LFO', sections: ['lfo'] }], send: 'none' },
    toCommon: M.toCommon, fromCommon: M.fromCommon,
  };
  for (const p of P.params) if (p.section === 'keys' || /-(smp|on|stereo|start|startFine|loop|loopFine|end|endFine)$/.test(p.key) || p.key === 'cc') p.generator = false;

  const files = [{
    kind: 'mv8000-patch', label: `${unit} patch file`, accept: '.mv0', ext: '.MV0',
    identify: (bytes, name) => (isFile(bytes) ? { name: name?.replace(/\.[^.]+$/, ''), notes: 'A patch. Its samples open on the Patch file page' } : null),
    patches: (bytes) => { const x = readFile(bytes); return [{ object: 'patch', name: M.nameOf(x.patch), data: x.patch }]; }, actions: [],
  }];
  const base = airDef({ unit, pages: [control, patch], programs: 128, extra: { 11: 'Expression', 120: 'All Sounds Off', 123: 'All Notes Off', 126: 'Mono', 127: 'Poly' } });
  return {
    ...base, files, noSysex: true, sds: false, controllers: false, pages: [filePage(unit, S)], ports,
    link: () => ({ key: 'din', label: 'MIDI IN', short: 'MIDI IN', can: ['cc', 'notes', 'pc', 'bend', 'touch'], note: `The ${unit} takes notes, controllers and program changes for its parts. Patches and samples are files on its disk.` }),
    linkNeeds: { sysex: `System Exclusive, which the ${unit} does not use for its data`, reply: `messages to read its memories, which the ${unit} does not have` },
    coverage: `Edits patch files: patch, 96 partials, keys and samples, with samples as WAV. Controls the parts over MIDI. Not covered: projects, songs, effects and audio phrases. The unit has no MIDI messages for them. Checked with its own operating system, not on hardware.`,
    unitSetup: [
      { name: 'Multi Timbre Sampler Mode', value: 'On', where: 'Press [SYSTEM], select MIDI', need: 'one part for each MIDI channel.', required: true, more: 'It works on the SEQUENCE, INSTRUMENTS, EFFECTS and MIXER screens. In this mode the unit does not record MIDI.' },
      { name: 'PC, Vol, Pan, Mod, Hold', value: 'On', where: 'Open the INSTRUMENTS screen, press the F-button "MIDI Filter"', need: 'program changes and these controllers.' },
    ],
    midiNotes: ['Program changes 1 to 128 select the patches U001 to U128 of the patch library.', 'The keys 21 to 116 play the partials of a patch.', 'Controllers 71 to 74, 5, 65 and 68 change the patch of the part itself.'],
    _test: { T, M, S, P },
  };
}
