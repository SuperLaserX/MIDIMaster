// The Roland SP-808 (e-MIX STUDIO) and SP-808EX. Over MIDI they take controllers for the mixer, program changes for the effect
// patches and the pad banks, and notes for the pads; the SP-808EX also takes controllers for the knobs of the effect. They have no
// System Exclusive for their data: effect patches and samples are on their Zip disk (roland-sp808-patch.js, roland-sp808-disk.js).
// Everything here was run with the MIDI input of their own systems (docs/devices/roland-sp-808.md).
import { readParam, writeParam, formatParam } from '../../core/model/memmap.js';
import { formDialog } from '../../core/ui/dom.js';
import { table, airDef, channelOf } from './roland-air-control.js';
import { PRESETS, PRESETS_B } from './roland-sp808-data.js';
import { patchModel, blockInfo, nameOf, setName, NAME, PATCH } from './roland-sp808-patch.js';
import { diskPage, openedOf, places } from './roland-sp808-disk-page.js';

const two = (n) => String(n).padStart(2, '0'), PATCH_PAUSE = 300;
/** The mixer: [group, channel (null: the channel of the pads), controllers]. */
const LEVEL = ['level', 'Level', 7, 100, 'The level.'], BALANCE = ['balance', 'Balance', 10, 64, 'Left to right.'], FXS = ['fx', 'Effects Send', 91, 0, 'The amount sent to the effect.'], AUX = ['aux', 'AUX Send', 92, 0, 'The amount sent to AUX OUT.'];
const STRIPS = [['Master', 10, [LEVEL, BALANCE]], ...['A', 'B', 'C', 'D'].map((t, i) => [`Track ${t}`, 11 + i, [LEVEL, BALANCE, FXS, AUX]]), ['MIC/LINE', 15, [LEVEL, BALANCE, FXS, AUX]], ['Pads', null, [LEVEL, BALANCE, FXS]]];
const KNOBS = [['C1', 16], ['C2', 17], ['C3', 18], ['C4', 19], ['C5 (BL)', 80], ['C6 (BR)', 81], ['Modulation', 1]];
const pan = (v) => (v === 64 ? '0' : v < 64 ? `L${64 - v}` : `R${v - 64}`);

export function sp808Def({ model, unit, ports }) {
  const M = patchModel(model), { ex } = M;
  // patch choice = 128 * place in this list + program
  const SETS = ex ? [[0, 'A', PRESETS], [1, 'B', PRESETS_B], [64, 'C', 99], [65, 'D', 50]] : [[0, 'Preset ', PRESETS], [64, 'User ', 99]];
  const master = SETS.length, patchOptions = [...SETS.flatMap(([, letter, names], s) => (Array.isArray(names) ? names : Array.from({ length: names }, () => '')).map((n, i) => [128 * s + i, `${letter}${two(i + 1)}${n ? ` ${n}` : ex ? ' (user)' : ''}`])), [128 * master, 'Master Filter'], [128 * master + 1, 'Master Isolator']];
  const T = table([
    ['patch', 'Effect patch', 'Select', { options: patchOptions }, 0, 'Selects the patch on the unit. The unit cannot send the patch it has now.', { control: 'select', what: 'patch' }],
    ['bank', 'Pad bank', 'Select', { options: Array.from({ length: 64 }, (_, i) => [i, String(i + 1)]) }, 0, 'Selects the bank that the pads and the notes play.', { control: 'select', what: 'bank' }],
    ...(ex ? [['fxch', 'FX Ctrl Ch.', 'Select', { options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]) }, 10, 'The same value as "FX Ctrl Ch." on the unit. It is not sent.', { control: 'select', what: null, generator: false }]] : []),
    ...STRIPS.flatMap(([group, ch, list], s) => list.map(([key, label, cc, first, help]) => [`s${s}${key}`, label, group, 127, first, help, { cc, ch, control: 'knob', ...(cc === 10 ? { format: pan } : {}) }])),
    ...(ex ? KNOBS.map(([label, cc]) => [`k${cc}`, label, 'Effect knobs', 127, cc === 1 ? 0 : 64, cc === 1 ? 'The modulation of algorithm 20.' : cc > 79 ? 'The D BEAM: what it moves is a setting of the patch.' : 'What it moves is a setting of the patch.', { cc, ch: 'fx', control: 'knob' }]) : []),
  ]);
  const get = (d, key) => readParam(d, T.by.get(key)), fxChannel = (d) => (ex ? get(d, 'fxch') : 10), channel = (p, d, ctx) => (p.ch === null ? channelOf(ctx) : p.ch === 'fx' ? fxChannel(d) : p.ch);
  const mixer = T.params.filter((p) => p.cc !== undefined && p.ch !== 'fx');
  function sendParam(p, v, d, ctx) {
    if (p.what === 'bank') return [0xc0 | channelOf(ctx), v];
    if (p.what === 'patch') { const s = v >> 7, ch = fxChannel(d); return s === master ? [[0xb0 | ch, 0, 0], [0xc0 | ch, 99 + (v & 127)]] : [[0xb0 | ch, 0, SETS[s][0]], [0xc0 | ch, v & 127]]; }
    return p.cc === undefined ? [] : [0xb0 | channel(p, d, ctx), p.cc, readParam(d, p)];
  }
  /** The faders of the unit, with Mixer,D-Beam on SEND. */
  function receive(raw, d, ctx) {
    if ((raw[0] & 0xf0) !== 0xb0) return null; const p = T.params.find((q) => q.cc === raw[1] && channel(q, d, ctx) === (raw[0] & 15)); if (!p) return null;
    const out = Uint8Array.from(d); return writeParam(out, p, raw[2]) ? out : null;
  }
  const control = {
    key: 'control', page: 'Control', icon: '◆', label: 'Control', mainlib: false, generator: false, size: T.size, params: T.params, cols: 4, init: () => T.init(), name: () => '', sendParam, receive,
    sendAll: { label: 'Send mixer', title: `Sends every mixer value of this page to the ${unit}`, memory: false, build: (d, ctx) => mixer.map((p) => sendParam(p, 0, d, ctx)) },
    layout: [{ group: 'Select' }, ...STRIPS.map(([group]) => ({ group })), ...(ex ? [{ group: 'Effect knobs' }] : [])],
    groupInfo: { Pads: { note: 'For all pads together.' }, ...(ex ? { 'Effect knobs': { note: 'They work on the channel "FX Ctrl Ch.".' } } : {}) },
    note: `The tracks A-D, the master and MIC/LINE have fixed channels: 11 to 16. ${ex ? '' : 'The effect patches use channel 11. '}The channel at the top is the channel of the pads.`,
    actions: [
      { label: 'Start', title: `Plays the song of the ${unit} from its start`, run: (api) => api.send([0xfa]) }, { label: 'Continue', title: `Plays the song of the ${unit} from where it is`, run: (api) => api.send([0xfb]) }, { label: 'Stop', title: `Stops the song of the ${unit}`, run: (api) => api.send([0xfc]) },
    ],
  };

  const patch = {
    key: 'patch', page: 'Effect patch', icon: '▤', label: 'Effect patch', notLive: true, size: PATCH, params: M.params, cols: 4, init: () => M.init(0, 'INIT'), name: nameOf, sections: ['Effect', 'Controls', 'Step modulator'].map((key) => ({ key, label: key })),
    nameField: { length: NAME, help: 'Up to 10 characters', get: nameOf, set: (d, text) => setName(Uint8Array.from(d), text) },
    groupInfo: { ...blockInfo(), Controls: { note: 'What the knobs, the D BEAM and the step modulator move. Each has its own range.' }, 'Step modulator': { note: 'Each step sets StM1 and StM2 on the Controls page. Up to EndStep 8: steps 1-8 are for StM1, steps 9-16 for StM2.', steps: { lanes: { '': 'Value' }, end: (d) => (d[63] < 8 ? 16 : d[63] + 1) } } },
    note: `The ${unit} has no MIDI messages for its patches. Open a disk image or an effect file on the Zip disk page, edit a patch here, then put it into the disk.`,
    actions: [{ label: 'Put into the disk...', title: 'Writes this patch into the disk image or the effect file of the Zip disk page', disabled: (g) => (openedOf(g) ? null : 'Open a disk image or an effect file on the Zip disk page first'), run: async (api) => {
      const x = openedOf(api.g); if (!x) return; const s = x.d.sets?.[x.set], list = places(x.d, s, ex).map(([n, t]) => [String(n), `${t}  ${nameOf(x.d.patch(s, n))}`]);
      const form = await (api.formDialog ?? formDialog)('Put into the disk', [{ key: 'n', label: 'Place', type: 'select', value: String(x.patch ?? 1), options: list.map(([value, label]) => ({ value, label })) }], 'Put', 'The patch replaces the one in this place. Your file changes when you save it on the Zip disk page.'); if (!form) return; const n = Number(form.n);
      await x.d.putPatch(s, n, M.tidyPatch(api.data)); x.patch = n; api.toast('The patch is in the open disk. Save it on the Zip disk page.', 'good', 5000);
    } }],
    generator: { parts: [{ key: 'effect', label: 'Effect', sections: ['Effect'] }, { key: 'controls', label: 'Controls', sections: ['Controls'] }, { key: 'steps', label: 'Step modulator', sections: ['Step modulator'] }], send: 'none' },
    toCommon: M.toCommon, fromCommon: M.fromCommon,
  };

  const effectFiles = (name) => (/^EFFECT1_/i.test(name ?? '') && ex ? 'D' : ex ? 'C' : 'User ');
  const files = [{
    kind: `${model.replace('-', '')}-effects`, label: `${unit} effect patches`, accept: '.vs2', ext: '.VS2',
    identify: (bytes, name) => (bytes.length === 100 * PATCH && M.isPatch(bytes.subarray(0, PATCH)) ? { name: name?.replace(/\.[^.]+$/, ''), notes: '100 effect patches from a Zip disk' } : null),
    patches: (bytes, name) => Array.from({ length: 100 }, (_, i) => bytes.slice(PATCH * i, PATCH * (i + 1))).flatMap((b, i) => (M.isPatch(b) && nameOf(b) !== 'SYSPATCH00' && b.subarray(2, 12).some((c) => c > 32) ? [{ object: 'patch', name: nameOf(b) || `${effectFiles(name)}${two(i)}`, data: b }] : [])), actions: [],
  }];

  const base = airDef({ unit, pages: [control, patch] });
  function describe(raw) {
    const s = raw?.[0] & 0xf0, ch = raw?.[0] & 15;
    if (s === 0xb0) { const p = T.params.find((q) => q.cc === raw[1] && (q.ch === 'fx' ? ch === 10 : q.ch === ch)); return p ? `${unit} ${p.group} ${p.label}: ${formatParam(p, raw[2])}` : null; }
    return null;
  }
  /** A unit in memory: the mixer, the patch and the bank it has now. */
  function simulate({ channel: pads = 0 } = {}) {
    const st = { mixer: Object.fromEntries(T.params.filter((p) => p.cc !== undefined).map((p) => [p.key, p.default])), select: 0, patch: { set: 0, program: 0 }, bank: 0, held: new Set(), running: false };
    return { state: st, handle(b) {
      if (b[0] === 0xfa || b[0] === 0xfb) st.running = true; if (b[0] === 0xfc) st.running = false; if (b[0] >= 0xf0) return null;
      const s = b[0] & 0xf0, ch = b[0] & 15;
      if (s === 0xb0) { if (ch === 10 && b[1] === 0) st.select = b[2]; const p = T.params.find((q) => q.cc === b[1] && (q.ch === null ? pads : q.ch === 'fx' ? 10 : q.ch) === ch); if (p) st.mixer[p.key] = b[2]; if (ch === pads && (b[1] === 120 || b[1] > 122)) st.held.clear(); }
      if (s === 0xc0 && ch === 10) { const k = SETS.findIndex(([n]) => n === st.select); if (b[1] === 99 || b[1] === 100) st.patch = { set: 'master', program: b[1] - 99 }; else if (k >= 0 && patchOptions.some(([v]) => v === 128 * k + b[1])) st.patch = { set: st.select, program: b[1] }; if (!ex) st.select = -1; }
      if (s === 0xc0 && ch === pads && b[1] < 64) st.bank = b[1];
      if ((s === 0x90 || s === 0x80) && ch === pads) { if (s === 0x90 && b[2]) st.held.add(b[1]); else st.held.delete(b[1]); }
      return null;
    } };
  }
  const setup = (name, value, need, more) => ({ name, value, where: 'Press [SYSTEM/DISK], select "Set MIDI Param?", press [ENTER/YES]', need, ...more });
  return {
    ...base, simulate, describe, files, noSysex: true, sds: false, controllers: false, pages: [diskPage(unit, M)],
    link: () => ({ key: 'din', label: 'MIDI IN', short: 'MIDI IN', can: ['cc', 'notes', 'pc'], note: `The ${unit} takes notes for its pads, controllers for its mixer and program changes. Samples and effect patches stay on its Zip disk.` }),
    linkNeeds: { sysex: `System Exclusive, which the ${unit} does not use for its data`, reply: `messages to read its memories, which the ${unit} does not have` },
    gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? PATCH_PAUSE : 0), ports,
    coverage: `Controls the mixer, the effect patches and the pad banks over MIDI. Edits effect patches, pads and samples in images of its Zip disk. Not covered: songs, phrases and the settings of the unit. The unit has no MIDI messages for them. Checked with its own system in an emulator, not on hardware.`,
    unitSetup: [
      setup('Pads Rx Ch.', 'the channel chosen here, 1-10', 'the pads and the pad banks.', { required: true }), setup('RxNote(Pad1)', '48 (C3)', 'notes for the pads.', { more: 'This note plays pad 1. The next 15 notes play pads 2 to 16.' }),
      ...(ex ? [setup('FX Ctrl Ch.', 'the same as on the Control page', 'the effect patches and the effect knobs.', { required: true })] : []), setup('Mixer,D-Beam', 'SEND', 'faders of the unit that move on this page.'),
    ],
    midiNotes: ['Each effect patch takes a bank select (controller 0) before its program change.', 'The mixer of the unit has fixed channels: 11 master, 12 to 15 tracks A to D, 16 MIC/LINE.', ...(ex ? ['Notes on the channel "FX Ctrl Ch." play algorithm 20 VIRTUAL ANALOG SYNTH while its Trigger In is ON.'] : ['Notes on channel 11 play algorithm 20 VIRTUAL ANALOG SYNTH while its Trigger In is ON.'])],
    credits: 'Reads the sound format R-DAC as found and published by SP-808 Disk Studio (MIT License). Thanks to its maker, JunkSmithWizard.',
    _test: { T, M, SETS, patchOptions, sendParam },
  };
}
