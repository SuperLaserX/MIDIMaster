// Roland V-Synth (the keyboard), OS 2.00: the V-Synth XT's editor modules on the V-Synth's own OS.
//
// The OS image ("SYRB1" 2.00 of the update file, one SH-4 program at 8C000000) holds the same application as the XT's
// VAPP1: the parameter, name, display and effect tables are the same bytes, and the SysEx parser, the address decoder,
// the block handlers and the value conversion are the same code (docs/devices/roland-vsynth.md lists the routines and
// the differences found). So the address map below is the XT's, traced again in this OS; tests/roland-vsynth-emu.test.js
// runs the OS's own receiver on every message of this editor.
//
//   01 00 00 00  setup (37h): part bank/program, transpose, palette
//   02 00 00 00  system (38h)     02 00 40 00  system controllers (1Bh): keyboard, D Beam, pad, knobs, pedals
//   02 00 50 00  user sets and knob CCs (48h): the XT's E1-E8 knobs. The OS stores and answers the block, but the
//                keyboard has no such knobs and no screen for it: this editor does not read or write it.
//   10 0n 00 00  temporary patch          20 00 00 00 + n x 00 01 00 00   user patch n (512)
//   patch blocks: as listed in roland-vsynthxt.js (103 blocks, 9082 bytes)
// What tells the two units apart is the identity reply: family 53 01, member 00 00, revision 00 01 00 00 here and
// 01 00 00 00 on the XT. The VC-1 / VC-2 cards of the keyboard are separate programs loaded from a PC card; they are
// not in this OS image and not part of this editor.

import { readParam } from '../../core/model/memmap.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import { dt1, parseDt1, readBlock, intToAddr, addrToInt, checksum } from '../../core/midi/roland.js';
import xt, {
  MODEL, A, ZONES, build, defaults, fetchParts, readPatchOf, rq1Msg, userPatch, writeParts, patchBases, fromSyxInto, receiver,
  slotNo, libraryItemsFor, describeFor, CATEGORY_IDS, FROM_CATEGORY, PATCH_GENERATOR, select, nameOf, blockChange,
  XT_ENGINES, readAndRememberWaves, rememberedWaves, renameWaveActions, digitalOutMsg, DIGITAL_OUT,
} from './roland-vsynthxt.js';
import { CATEGORIES } from './roland-vsynthxt-fw.js';
import { PRESET_WAVES } from './roland-vsynthxt-waves.js';
import { isP00, readP00, writeP00, p00FileName } from './roland-vsynthxt-p00.js';
import { presentSystem, presentOscillators, presentStepModulator, presentArpeggio } from './roland-vsynthxt-ui.js';

export const PATCH = A('10 00 00 00');
const SYS = 0;
/** Identity reply of the V-Synth (OS 2.00): F0 7E dev 06 02 41 53 01 00 00 00 01 00 00 F7. */
export const IDENTITY = [0x41, 0x53, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00];
const isFamily = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x53 && raw[7] === 0x01;
/** True for the keyboard's reply, false for another unit of the family (the XT answers revision 01 00 00 00). */
export const isVsynth = (raw) => isFamily(raw) && IDENTITY.every((b, i) => raw[5 + i] === b);

const zoneBlocks = (z) => [
  { key: `t${z}`, id: 0x293, size: 0x80, at: A('00 10 00') + z * A('00 01 00'), section: `z${z}` },
  { key: `e${z}`, id: 0x314, size: 0xa9, at: A('00 20 00') + z * A('00 02 00'), section: `z${z}` },
  { key: `l${z}`, id: 0x3be, size: 0x28, at: A('00 40 00') + z * A('00 01 00'), section: `z${z}` },
  { key: `ca${z}`, id: 0x3e7, size: 0x42, at: A('00 50 00') + z * A('00 01 00'), section: `z${z}`, prefix: 'COSM 1 ', group: 'COSM 1', fx: 'cosm', typeAt: 1 },
  { key: `cb${z}`, id: 0x3e7, size: 0x42, at: A('00 60 00') + z * A('00 01 00'), section: `z${z}`, prefix: 'COSM 2 ', group: 'COSM 2', fx: 'cosm', typeAt: 1 },
];
export const patchBuilt = build([
  { key: 'c', id: 0x103, size: 0x72, at: 0, section: 'common' },
  { key: 'm', id: 0x177, size: 0x84, at: A('00 02 00'), section: 'fx', group: 'MFX', fx: 'mfx', typeAt: 0 },
  { key: 'ch', id: 0x1fc, size: 0x33, at: A('00 04 00'), section: 'fx', group: 'Chorus', fx: 'chorus', typeAt: 0 },
  { key: 'rv', id: 0x230, size: 0x62, at: A('00 06 00'), section: 'fx', group: 'Reverb', fx: 'reverb', typeAt: 0 },
  { key: 'ar', id: 0x42b, size: 0x0d, at: A('00 08 00'), section: 'arp' },
  { key: 'zk', id: 0x439, size: 0x10, at: A('00 09 00'), section: 'common' },
  { key: 'sq', id: 0x48d, size: 0x62, at: A('00 0a 00'), section: 'seq' },
  ...Array.from({ length: ZONES }, (_, z) => zoneBlocks(z)).flat(),
  ...Array.from({ length: 16 }, (_, n) => ({ key: `st${n}`, id: 0x44a, size: 0x42, at: A('00 70 00') + n * A('00 01 00'), section: 'steps', group: `Step pattern ${n + 1}` })),
]);
export const sysBuilt = build([
  { key: 's0', id: 0, size: 0x37, at: A('01 00 00 00'), section: 'setup', defaultGroup: 'Setup' },
  { key: 's1', id: 0x39, size: 0x38, at: A('02 00 00 00'), section: 'system', defaultGroup: 'System' },
  { key: 's2', id: 0x7f, size: 0x1b, at: A('02 00 40 00'), section: 'controllers', defaultGroup: 'Controllers' },
]);
export const patchDefaults = () => defaults(patchBuilt);
const readPatch = (api, base, onProgress) => readPatchOf(api, patchBuilt, base, onProgress);

// wave names read from the unit (model 00 24, as the XT), remembered per device
export const WAVE_NAMES = new Map();
for (const p of patchBuilt.params) {
  p.send = (_v, ctx, data, from) => (from && blockChange(patchBuilt, PATCH, p, ctx, data, from)) || dt1(MODEL, ctx.deviceId, intToAddr(PATCH + p.at), Array.from(data.slice(p.offset, p.offset + (p.nibbles || 1))));
  if (/^OSC [12] Wave Number$/.test(p.name) && p.format) {
    const base = p.format;
    p.format = (v) => (WAVE_NAMES.has(v) ? `${base(v)} ${WAVE_NAMES.get(v)}` : base(v));
  }
}
for (const p of sysBuilt.params) p.send = (_v, ctx, data) => dt1(MODEL, ctx.deviceId, intToAddr(SYS + p.at), Array.from(data.slice(p.offset, p.offset + (p.nibbles || 1))));
presentSystem(sysBuilt, { dt1Of: (at, bytes, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(SYS + at), bytes), slotNo: (n) => slotNo(n) });
presentOscillators(patchBuilt, WAVE_NAMES);
const PATCH_GROUPS = {};
presentStepModulator(patchBuilt, PATCH_GROUPS);
presentArpeggio(patchBuilt, PATCH_GROUPS);
const categoryParam = patchBuilt.params.find((p) => p.name === 'Patch Category');
categoryParam.options = CATEGORIES.map((c, i) => [i, c]);
delete categoryParam.format;

// The 16 parts (patch, receive switch, receive channel) are one table, the MIDI channels page: their parameters leave
// the Setup and System tabs for a section each, which the System page does not draw.
export const PARTS = 16;
const partSection = (i) => `part${i}`;
for (let i = 0; i < PARTS; i++) {
  for (const [name, label] of [[`Part ${i + 1} Patch`, 'Patch'], [`Part ${i + 1} Receive Switch`, 'Receive'], [`Part ${i + 1} Receive Channel`, 'Channel']]) {
    const p = sysBuilt.params.find((x) => x.name === name);
    p.section = partSection(i); p.label = label; p.group = 'Part'; p.hidden = true;
  }
}
// The keyboard's controllers under the names and tabs of its SYSTEM Controller screens (KBD, TT Pad/Knob, Beam, Pedal)
const SCREEN = {
  'Keyboard Velocity': ['KBD Velocity', 'KBD'], 'Keyboard Sens': ['KBD Sens', 'KBD'], 'Aftertouch Sens': ['After Sens', 'KBD'],
  'Pad Assign X': ['X Assign-XY', 'TT Pad/Knob', 'The controller number the Time Trip pad sends for left-right movement in XY mode.'],
  'Pad Assign Y': ['Y Assign-XY', 'TT Pad/Knob', 'The controller number the Time Trip pad sends for up-down movement in XY mode.'],
  'Time Trip Assign X': ['X Assign-TT', 'TT Pad/Knob', 'The controller number the Time Trip pad sends for left-right movement in Time Trip mode.'],
  'Time Trip Assign Y': ['Y Assign-TT', 'TT Pad/Knob', 'The controller number the Time Trip pad sends for up-down movement in Time Trip mode.'],
  'Knob 1 Assign': ['Knob 1 Assign', 'TT Pad/Knob', 'The controller number the [C1] knob sends.'],
  'Knob 2 Assign': ['Knob 2 Assign', 'TT Pad/Knob', 'The controller number the [C2] knob sends.'],
  'Beam Sens L': ['D Beam Sens L', 'Beam'], 'Beam Sens R': ['D Beam Sens R', 'Beam'],
  'Hold Pedal Polarity': ['Hold Polarity', 'Pedal'], 'Pedal 1 Assign': ['Pedal 1 Assign', 'Pedal'], 'Pedal 1 Polarity': ['Pedal 1 Polarity', 'Pedal'],
  'Pedal 2 Assign': ['Pedal 2 Assign', 'Pedal'], 'Pedal 2 Polarity': ['Pedal 2 Polarity', 'Pedal'],
  'Transmit Program Change': ['Tx PC', 'MIDI transmit'], 'Transmit Bank Select': ['Tx Bank', 'MIDI transmit'], 'Patch Transmit Channel': ['Patch Tx Ch', 'MIDI transmit'],
};
for (const p of sysBuilt.params) {
  const beam = /^Beam (\d) Assign ([LR])$/.exec(p.name);
  const s = beam ? [`D Beam ${beam[1]} Assign ${beam[2]}`, 'Beam', `The controller number the ${beam[2] === 'L' ? 'left' : 'right'} side of the D Beam sends.`] : SCREEN[p.name];
  if (!s) continue;
  p.label = s[0]; p.group = s[1];
  if (s[2]) p.help = s[2];
}

const sysOf = (ctx) => ctx.data?.system;
const rxChannel = sysBuilt.params.find((x) => x.name === 'Part 1 Receive Channel');
const patchChannel = (ctx) => { const s = sysOf(ctx); return s ? readParam(s, rxChannel) : ctx.channel ?? 0; };
const BANKS = [0, 1, 2, 3].map((b) => [b, `User ${slotNo(b * 128)}-${slotNo(b * 128 + 127)}`]);
const ZONE_SECTIONS = Array.from({ length: ZONES }, (_, z) => ({ key: `z${z}`, label: `Zone ${z + 1}` }));
const xtPatch = xt.objects.find((o) => o.key === 'patch');

export const digitalOutAction = {
  label: 'Digital output frequency',
  title: 'Set the V-Synth\'s Digital Output Frequency (the V-Synth cannot report it back)',
  run: async (api) => {
    const r = await api.form('Digital Output Frequency', [{
      key: 'f', label: 'Digital Output Frequency', type: 'select', value: '0',
      options: DIGITAL_OUT.map((label, i) => ({ value: String(i), label })),
    }], 'Send', 'The V-Synth has no way to report this setting, so the editor cannot show the current one. Keep it with <Write> on the SYSTEM screen.');
    if (!r) return;
    // only 0-2: the same message with 3 or 4 opens the factory test's coaxial sampling screen (OS 8C2256F0, cases 3 and 4)
    const f = Number(r.f);
    if (!(Number.isInteger(f) && f >= 0 && f < DIGITAL_OUT.length)) return;
    api.send([digitalOutMsg(f)]);
    api.toast(`Digital Output Frequency ${DIGITAL_OUT[f]} sent`, 'good', 2000);
  },
};
const waveNamesAction = {
  label: 'Read wave names',
  title: 'Read the names of the waves loaded on the V-Synth (under a minute for the 224 factory waves); they are remembered for next time',
  run: (api) => readAndRememberWaves(api, WAVE_NAMES),
};
const p00Actions = [
  {
    label: 'Open .p00',
    title: 'Load a V-Synth patch file (from the V-Synth\'s disk in USB storage mode, or a memory card) into the editor',
    run: async (api) => {
      const { pickFiles } = await import('../../core/ui/dom.js');
      const [file] = await pickFiles('.p00', false);
      if (!file) return;
      const d = readP00(new Uint8Array(await file.arrayBuffer()), patchBuilt, patchDefaults());
      if (!d) { api.toast('Not a V-Synth patch file (.p00).', 'warn'); return; }
      api.setData(d);
      api.toast('Loaded into the editor. Use Send to V-Synth to hear it.', 'info');
    },
  },
  {
    label: 'Save .p00',
    title: 'Save the patch as a V-Synth patch file, named for a user patch, to copy into a project',
    run: async (api) => {
      const r = await api.form('Save as a .p00 file', [{ key: 'n', label: 'User patch number (1-512)', type: 'number', value: 1, min: 1, max: 512 }], 'Save',
        'A project keeps its patches in its Patch folder (Internal.prj\\Patch\\ on the internal disk) as "nnn Name.p00". Replace the file of the same number there, then load the project on the V-Synth.');
      if (!r) return;
      const n = Math.max(1, Math.min(512, Math.round(r.n) || 1));
      const { downloadBlob } = await import('../../core/ui/dom.js');
      downloadBlob(writeP00(api.data, patchBuilt), p00FileName(n, nameOf(api.data)));
    },
  },
];

// Demo mode: the unit as its OS answers (tests/roland-vsynth-emu.test.js compares the two): the identity reply, an RQ1
// over a range answered with every block inside it in address order, a DT1 stored in its area (Device ID 17 or 7F),
// the factory wave names through model 00 24. Sixteen temporary areas, 512 user patches, the system blocks.
const KNOBS = { at: A('02 00 50 00'), size: 0x48 };
const SPAN = A('00 01 00 00');
const BY_ADDRESS = [...patchBuilt.parts].sort((x, y) => x.at - y.at);
export function simulate() {
  const sys = defaults(sysBuilt), knobs = new Uint8Array(KNOBS.size);
  const patches = new Map();
  const patchData = (base) => {
    let d = patches.get(base);
    if (!d) {
      d = patchDefaults();
      const n = base >= userPatch(0) ? (base - userPatch(0)) / SPAN : -1;
      xtPatch.setName(d, n >= 0 && n < 8 ? `Demo ${n + 1}` : 'INIT PATCH');
      patches.set(base, d);
    }
    return d;
  };
  /** The blocks that hold addresses a .. a + n - 1: [address, bytes, offset]. */
  function* blocks(a, n) {
    const end = a + n;
    for (const p of sysBuilt.parts) if (p.at < end && p.at + p.size > a) yield [p.at, sys, p.offset, p.size];
    if (KNOBS.at < end && KNOBS.at + KNOBS.size > a) yield [KNOBS.at, knobs, 0, KNOBS.size];
    for (const [first, count] of [[PATCH, 16], [userPatch(0), 512]]) {
      if (end <= first || a >= first + count * SPAN) continue;
      for (let k = Math.max(0, Math.floor((a - first) / SPAN)); k < count && first + k * SPAN < end; k++) {
        const base = first + k * SPAN;
        for (const p of BY_ADDRESS) if (base + p.at < end && base + p.at + p.size > a) yield [base + p.at, patchData(base), p.offset, p.size];
      }
    }
  }
  const renamed = new Map(); // as the unit: until power off
  return {
    handle(d) {
      if (d[0] !== 0xf0) return null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return d[2] === 0x10 || d[2] === 0x7f ? [[0xf0, 0x7e, 0x10, 0x06, 0x02, ...IDENTITY, 0xf7]] : [];
      if (d[1] !== 0x41 || (d[2] !== 0x10 && d[2] !== 0x7f)) return [];
      if (d[3] === 0x00 && d[4] === 0x24 && d[5] === 0x11) {
        // wave n's name: kind 4 or 5, low 0; numbers without a wave answer zeros
        // the 5-byte address: kind << 28 | (n - 1) << 14 | low
        const kind = d[6], n = d[7] << 7 | d[8], low = d[9] << 7 | d[10];
        if ((kind !== 4 && kind !== 5) || low) return [];
        const name = renamed.get(kind * 1000 + n) ?? (PRESET_WAVES[n] ? PRESET_WAVES[n].padEnd(16).slice(0, 16) : '');
        const body = [...Array.from(d.slice(6, 11)), ...Array.from({ length: 16 }, (_, i) => name.charCodeAt(i) || 0)];
        return [[0xf0, 0x41, 0x10, 0x00, 0x24, 0x12, ...body, checksum(body), 0xf7]];
      }
      if (d[3] === 0x00 && d[4] === 0x24 && d[5] === 0x12) {
        const n = d[7] << 7 | d[8], text = d.slice(11, d.length - 2);
        if ((d[6] === 4 || d[6] === 5) && !d[9] && !d[10] && PRESET_WAVES[n] && text.length === 16) renamed.set(d[6] * 1000 + n, String.fromCharCode(...text));
        return [];
      }
      if (d[3] !== MODEL[0] || d[4] !== MODEL[1]) return [];
      const a = addrToInt(Array.from(d.slice(6, 10)));
      if (d[5] === 0x11) {
        const out = [];
        const n = addrToInt(Array.from(d.slice(10, 14)));
        for (const [at, bytes, offset, size] of blocks(a, n)) {
          const from = Math.max(a, at), to = Math.min(a + n, at + size);
          out.push(dt1(MODEL, 0x10, intToAddr(from), Array.from(bytes.subarray(offset + from - at, offset + to - at))));
        }
        return out;
      }
      if (d[5] === 0x12) {
        const data = d.subarray(10, d.length - 2);
        for (const [at, bytes, offset, size] of blocks(a, data.length)) {
          for (let i = Math.max(a, at); i < Math.min(a + data.length, at + size); i++) bytes[offset + i - at] = data[i - a];
        }
      }
      return [];
    },
  };
}

export default {
  unitSetup: [
    { name: 'Rx Sys-Ex', value: 'ON', where: '[MODE], <SYSTEM>, Com, MIDI/USB tab', need: 'everything this editor reads and sends.', required: true, more: 'Then touch <Write>: a changed system setting is lost at power off otherwise.' },
    { name: 'Tx Edit', value: 'ON', where: '[MODE], <SYSTEM>, Com, MIDI/USB tab', need: 'seeing changes made on the V-Synth here.' },
    { name: 'USB Mode', value: 'MIDI', where: '[MODE], <SYSTEM>, Com, MIDI/USB tab, <USB Setup>', need: 'a USB connection. The MIDI sockets need nothing.', more: 'Set it before you connect the USB cable. Storage mode gives the computer the disk instead of MIDI.' },
  ],
  coverage: 'Edits the V-Synth\'s patches and system settings, and the 512 user patches. Opens, saves and imports .p00 patch files. Digital Output Frequency can be set but not read. Made from OS 2.00 and checked against that OS in an emulator, not on hardware. The VC-1 and VC-2 cards: select them with "Show all engines".',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 20,
  engines: XT_ENGINES,
  simulate,
  describeIdentity: (raw) => (isVsynth(raw) ? 'V-Synth, or a VariOS with VariOS-8 or VariOS 303' : isFamily(raw) ? (raw[10] === 1 ? 'V-Synth XT: use the V-Synth XT editor' : 'another unit of the V-Synth family') : null),
  speedTest: {
    target: {
      object: 'patch', label: 'Temporary patch (common)',
      read: (api) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(PATCH), patchBuilt.parts[0].size),
      write: (data, ctx) => [dt1(MODEL, ctx.deviceId, intToAddr(PATCH), Array.from(data))],
    },
  },
  connectTasks: [{ label: 'Remembered wave names', run: (api) => rememberedWaves(api, WAVE_NAMES) }],
  describe: describeFor('V-Synth'),
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1],
  isRequest: (raw) => raw?.[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1] && raw[5] === 0x11,
  libraryItems: libraryItemsFor('V-Synth'),
  readFile: (name, bytes) => {
    if (!isP00(bytes)) return null;
    return [{ object: 'patch', data: readP00(bytes, patchBuilt, patchDefaults()), label: String(name).split(/[\\/]/).pop().replace(/\.p00$/i, '') }];
  },
  // One RQ1 per range: the OS walks the range and answers every block inside it (103 DT1 a patch)
  fullDump: ['System', 'Temporary patch', 'User patches U001-U128', 'User patches U129-U256', 'User patches U257-U384', 'User patches U385-U512'],
  requests: [
    { label: 'System', bytes: (ctx) => sysBuilt.parts.map((p) => rq1Msg(ctx.deviceId, SYS + p.at, p.size)) },
    { label: 'Temporary patch', bytes: (ctx) => rq1Msg(ctx.deviceId, PATCH, A('00 01 00 00')), quiet: 2500 },
    ...[0, 1, 2, 3].map((b) => ({ label: `User patches ${slotNo(b * 128)}-${slotNo(b * 128 + 127)}`, bytes: (ctx) => rq1Msg(ctx.deviceId, userPatch(b * 128), A('01 00 00 00')), quiet: 3000, timeout: 8000 })),
    ...[0, 1, 2, 3].map((b) => ({ label: `User patch names ${slotNo(b * 128)}-${slotNo(b * 128 + 127)}`, bytes: (ctx) => Array.from({ length: 128 }, (_, i) => rq1Msg(ctx.deviceId, userPatch(b * 128 + i), 12)) })),
  ],
  objects: [
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: sysBuilt.size, autoLoad: true,
      init: () => defaults(sysBuilt),
      fetch: (api) => fetchParts(api, sysBuilt, SYS),
      params: sysBuilt.params,
      receive: receiver(sysBuilt, SYS),
      sections: [{ key: 'setup', label: 'Setup' }, { key: 'system', label: 'System' }, { key: 'controllers', label: 'Controllers' }, ...Array.from({ length: PARTS }, (_, i) => ({ key: partSection(i), label: `Part ${i + 1}` }))], cols: 3,
      multi: {
        page: 'MIDI channels', label: 'Parts', count: PARTS, section: partSection, partLabel: (i) => `Part ${i + 1}`,
        columns: [{ label: 'Receive', params: ['Receive'], role: 'on' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Patch', params: ['Patch'], role: 'patch' }],
        note: 'The patch each part plays and the channel it receives on. A changed setting is lost at power off until you touch <Write> on the SYSTEM screen.',
      },
      note: 'Power Up Mode, Tx Edit, Rx Sys-Ex, Device ID, the USB and V-LINK settings and the local switches cannot be set over MIDI: set them on the V-Synth. Digital Output Frequency can be set with its button but not read. Touch <Write> on the SYSTEM screen to keep changes after power off.',
      actions: [digitalOutAction],
      sendAll: { label: 'Send to V-Synth', build: (data, ctx) => writeParts(sysBuilt, data, ctx.deviceId, SYS) },
      toSyx: (data, ctx) => writeParts(sysBuilt, data, ctx.deviceId, SYS).flat(),
      fromSyx: fromSyxInto(sysBuilt, (a) => (a < A('10 00 00 00') ? [0] : [])),
    },
    {
      key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: patchBuilt.size, autoLoad: true,
      init: patchDefaults,
      fetch: (api) => readPatch(api, PATCH, (n, t) => api.g?.setBusy?.(1, `Reading the patch ${n}/${t}`)),
      params: patchBuilt.params,
      receive: receiver(patchBuilt, PATCH),
      sections: [{ key: 'common', label: 'Common' }, { key: 'fx', label: 'Effects' }, { key: 'arp', label: 'Beam, pad, arpeggio' }, { key: 'seq', label: 'Step sequencer' }, ...ZONE_SECTIONS, { key: 'steps', label: 'Arpeggio pattern' }],
      cols: 3,
      groupInfo: PATCH_GROUPS,
      name: nameOf,
      category: (d) => CATEGORY_IDS[readParam(d, categoryParam)] || 'none',
      setCategory: (d, id) => { if (FROM_CATEGORY[id] !== undefined) d[categoryParam.offset] = FROM_CATEGORY[id]; },
      setName: xtPatch.setName,
      // the name as one text box: 12 characters 20h-7Dh, each changed one sent as its Patch Name parameter
      nameField: {
        ...byteName({ at: 0, length: 12 }), chars: charRange(32, 125), group: 'Name',
        help: 'Letters, digits, space and ASCII punctuation except ~',
        send: (d, ctx, before) => paramChanges(patchBuilt, patchBuilt.params.filter((p) => p.group === 'Name').map((p) => p.key), d, ctx, before),
      },
      // the patch data is the XT's byte for byte, so its translator serves both
      toCommon: xtPatch.toCommon,
      fromCommon: xtPatch.fromCommon,
      actions: [waveNamesAction, ...renameWaveActions(WAVE_NAMES, 'V-Synth'), ...p00Actions],
      note: `Edits the patch being played (the temporary patch); changes are heard at once. Store writes it into a user patch. Reading a whole patch takes ${patchBuilt.parts.length} blocks, a few seconds.`,
      // The temporary patch only: the OS stores every DT1 at 10 00 00 00 in the temporary area and nowhere else
      // (tests/roland-vsynth-emu.test.js), and the temporary area is lost when a patch is selected or at power off.
      sendAll: { memory: false, label: 'Send to V-Synth', title: 'Send the whole patch to the V-Synth\'s temporary patch, to hear it', build: (data, ctx) => writeParts(patchBuilt, data, ctx.deviceId, PATCH) },
      generator: PATCH_GENERATOR,
      toSyx: (data, ctx) => writeParts(patchBuilt, data, ctx.deviceId, PATCH).flat(),
      fromSyx: fromSyxInto(patchBuilt, patchBases),
      slots: {
        label: 'Patches',
        banks: BANKS,
        count: 128,
        slotLabel: (bank, i) => slotNo(bank * 128 + i),
        name: nameOf,
        recall: (bank, i, ctx) => select(patchChannel(ctx), 87, bank, i),
        fetch: (api, bank, i) => readPatch(api, userPatch(bank * 128 + i), (n, t) => api.g?.setBusy?.(1, `Reading ${slotNo(bank * 128 + i)} ${n}/${t}`)),
        fetchName: async (api, bank, i) => nameOf(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(userPatch(bank * 128 + i)), 12)),
        store: (bank, i, ctx, data) => writeParts(patchBuilt, data, ctx.deviceId, userPatch(bank * 128 + i)),
        writable: () => true,
        autoNames: [0, 1, 2, 3], // all 512 names at connect (12 bytes each)
        note: (bank, ctx) => `Play selects the patch on channel ${patchChannel(ctx) + 1} (the Part 1 receive channel). Edit reads the user patch; Store writes the editor's patch into it. A stored patch is in the V-Synth's work area: save the project there ([MODE], <DISK>, Save Project) to keep it after power off.`,
      },
    },
  ],
};

export const _test = { patchBuilt, sysBuilt, PATCH, SYS, WAVE_NAMES, simulate };
