// Roland V-Synth GT, OS 2.00. The address map, the values and their texts come from the unit's own OS (the update file is
// packed, not encrypted; docs/devices/roland-vsynth-gt.md). A patch has two parts, Upper and Lower, that play stored
// tones; a tone is the V-Synth's patch with AP-Synthesis and the Vocal Designer added. Both have a temporary copy that
// sounds and that this editor edits. Modules: -core (map, blocks, messages), -fw (the OS's tables), -ui (how the pages
// present them), -init (INIT TONE / INIT PATCH), -files (.p00 / .d00), -translate, -sim (demo mode), -waves.

import { readText } from '../../core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr } from '../../core/midi/roland.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import { PATCH_GENERATOR } from './roland-vsynthxt.js';
import {
  MODEL, ZONES, SETUP, TEMP_PATCH, TEMP_TONE, SPAN, PATCHES, TONES, userPatch, userTone, tempTone, nameOf, toneBuilt, patchBuilt, sysBuilt,
  sysDefaults, pOf, rq, writeAt, writeParts, readAt, readSpan, readParts, receiver, fromSyxInto, placeOf, baseFor,
} from './roland-vsynthgt-core.js';
import { edit, number, forget, tonePos, presentOscillators, SYSTEM_GROUPS, PATCH_GROUPS, TONE_GROUPS } from './roland-vsynthgt-ui.js';
import { initTone, initPatch, setName } from './roland-vsynthgt-init.js';
import { TONE_FILE, PATCH_FILE, isFile, readFile, writeFile, fileName } from './roland-vsynthgt-files.js';
import { PRESET_WAVES } from './roland-vsynthgt-waves.js';
import { toneToCommon, toneFromCommon, patchToCommon, patchFromCommon, categoryOf, setCategoryOf } from './roland-vsynthgt-translate.js';
import { simulate, IDENTITY } from './roland-vsynthgt-sim.js';

presentOscillators(toneBuilt, new Map(PRESET_WAVES.map((n, i) => [i + 1, n])), { maxWave: 999, idShift: 0x103 });

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const isIdentity = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x21 && raw[7] === 0x02;
const banksOf = (n) => Array.from({ length: n }, (_, b) => [b, `${number(b * 128)}-${number(b * 128 + 127)}`]);
const partAt = (i) => TEMP_PATCH + patchBuilt.parts.find((p) => p.key === `p${i}`).at;
const progress = (api, what) => (n, t) => api.g?.setBusy?.(1, `Reading ${what} ${n}/${t}`);
const nameField = (built) => ({
  ...byteName({ at: 0, length: 12 }), chars: charRange(32, 125), group: 'Name', help: '12 characters: letters, digits, space and ASCII punctuation except ~',
  send: (d, ctx, before) => paramChanges(built, built.params.filter((p) => p.kind === 'char').map((p) => p.key), d, ctx, before),
});
/** The system without the number of the patch being played: that number loads the patch again and drops its changes. */
const systemMessages = (d, dev) => sysBuilt.parts.flatMap((p) => { const from = p.at === SETUP ? 3 : 0; return [writeAt(dev, p.at + from, d.slice(p.offset + from, p.offset + p.size))]; });
const KEEP = 'It is in the V-Synth GT\'s work memory: save the project on the V-Synth GT ([UTILITY], <Project>, <Save Project>) to keep it after power off.';

function fileActions(F, what) {
  return [
    {
      label: `Open ${F.ext}`, title: `Load a V-Synth GT ${what} file into the editor`,
      run: async (api) => {
        const { pickFiles } = await import('../../core/ui/dom.js');
        const [file] = await pickFiles(F.ext, false);
        if (!file) return;
        const d = readFile(F, new Uint8Array(await file.arrayBuffer()));
        if (!d) { api.toast(`Not a V-Synth GT ${what} file (${F.ext}).`, 'warn'); return; }
        api.setData(d);
        api.toast('Loaded into the editor. Click Send to V-Synth GT to hear it.', 'info');
      },
    },
    {
      label: `Save ${F.ext}`, title: `Save the ${what} as a V-Synth GT ${what} file`,
      run: async (api) => {
        const max = F === TONE_FILE ? TONES : PATCHES, dir = F === TONE_FILE ? 'Tone' : 'Patch';
        const r = await api.form(`Save as a ${F.ext} file`, [{ key: 'n', label: `User ${what} number (1-${max})`, type: 'number', value: 1, min: 1, max }], 'Save',
          `A project keeps its ${what}s in its ${dir} folder as "nnn Name${F.ext}". Replace the file of the same number there, then load the project on the V-Synth GT.`);
        if (!r) return;
        const n = Math.max(1, Math.min(max, Math.round(r.n) || 1));
        const { downloadBlob } = await import('../../core/ui/dom.js');
        downloadBlob(writeFile(F, api.data), fileName(F, n, nameOf(api.data)));
      },
    },
  ];
}

// ------------------------------------------------------------------ messages
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b);
const hex = (a) => intToAddr(a).map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
const PART = ['Upper', 'Lower'];
function whereIs(a) {
  const w = placeOf(a);
  if (!w) return 'unknown address';
  if (w.kind === 'system') return a < SETUP + SPAN ? 'setup' : 'system';
  if (w.temp) return w.kind === 'patch' ? 'temporary patch' : `temporary tone ${PART[w.n] ?? w.n + 1}`;
  return `user ${w.kind} ${number(w.n)}`;
}
function describe(raw) {
  if (!isOwn(raw)) return null;
  const a = addrToInt(Array.from(raw.slice(7, 11)));
  if (raw[6] === 0x12) return `V-Synth GT DT1 ${hex(a)} ${whereIs(a)} (${raw.length - 13} bytes)`;
  if (raw[6] === 0x11) return `V-Synth GT RQ1 ${hex(a)} ${whereIs(a)} size ${addrToInt(Array.from(raw.slice(11, 15)))}`;
  return null;
}
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : null, w = a === null ? null : placeOf(a);
    const key = !w ? 'other' : w.kind === 'system' ? 'system' : String(w.base);
    if (!items.has(key)) {
      const label = !w ? 'Other V-Synth GT messages' : w.kind === 'system' ? 'System' : whereIs(w.base).replace(/^./, (c) => c.toUpperCase());
      items.set(key, { key, label, object: w?.kind ?? null, name: '', msgs: [] });
    }
    const item = items.get(key);
    item.msgs.push(m);
    if (w && w.kind !== 'system' && a === w.base && p.data.length >= 12) item.name = readText(p.data, 0, 12);
  }
  return [...items.values()];
}

// ------------------------------------------------------------------ the Generator, for tones
const baseTest = (p) => p.section === 'common' && !['Zones', 'Zone knob sets'].includes(p.group);
const GENERATOR = {
  ...PATCH_GENERATOR,
  parts: [
    ...PATCH_GENERATOR.parts.map((x) => (x.key === 'common' ? { ...x, test: baseTest } : x)),
    { key: 'aps', label: 'AP-Synthesis', sections: ['aps'] },
    { key: 'vocal', label: 'Vocal Designer', sections: ['vocal'] },
  ],
  exclude: (p) => p.name === 'Tone Category' || p.name === 'Current Zone' || !!p.unused,
  first: Array.from({ length: ZONES }, (_, z) => pOf(toneBuilt, 'c', `Zone ${z + 1} Range Upper`).key),
  note: 'Play sends the whole tone to the temporary tone, which takes a few seconds at MIDI speed. The morpher sends only the blocks that changed.',
};

// Selecting: the patch number in the setup loads the patch and its two tones; a part's tone number in the temporary patch
// loads that tone. Both work with any channel and program change setting.
const selectPatch = (n, ctx) => writeAt(ctx.deviceId, SETUP, [87, n >> 7, n & 127]);
const selectTone = (part, n, ctx) => writeAt(ctx.deviceId, partAt(part) + 1, [87, n >> 7, n & 127]);

export default {
  unitSetup: [
    { name: 'Receive System Ex', value: 'ON', where: '[SYSTEM], <MIDI> tab', need: 'everything this editor reads and sends.', required: true },
    { name: 'Transmit Edit Data', value: 'ON', where: '[SYSTEM], <MIDI> tab', need: 'seeing changes made on the V-Synth GT here.' },
  ],
  coverage: 'Edits the V-Synth GT\'s patches, tones (with AP-Synthesis and Vocal Designer) and system settings, 512 user patches, 896 user tones, .p00 and .d00 files. Not covered: samples, wave names, settings that MIDI does not reach. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 20,
  simulate,
  describeIdentity: (raw) => (isIdentity(raw) ? 'V-Synth GT' : null),
  speedTest: { target: { object: 'patch', label: 'Temporary patch (common)', read: (api) => readAt(api, TEMP_PATCH, patchBuilt.parts[0].size), write: (data, ctx) => [writeAt(ctx.deviceId, TEMP_PATCH, data)] } },
  describe,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
  isOwn,
  isRequest: (raw) => isOwn(raw) && raw[6] === 0x11,
  libraryItems,
  readFile: (name, bytes) => {
    for (const [F, object] of [[TONE_FILE, 'tone'], [PATCH_FILE, 'patch']]) {
      if (isFile(F, bytes)) return [{ object, data: readFile(F, bytes), label: String(name).split(/[\\/]/).pop().replace(/\.[pd]00$/i, '') }];
    }
    return null;
  },
  // One RQ1 per range: the OS walks the range and answers every block inside it (22 DT1 a patch, 106 a tone)
  fullDump: ['System', 'Temporary patch', 'Temporary tones', ...banksOf(4).map(([, l]) => `User patches ${l}`), ...banksOf(7).map(([, l]) => `User tones ${l}`)],
  requests: [
    { label: 'System', bytes: (ctx) => sysBuilt.parts.map((p) => rq(ctx.deviceId, p.at, p.size)) },
    { label: 'Temporary patch', bytes: (ctx) => rq(ctx.deviceId, TEMP_PATCH, SPAN), quiet: 2500 },
    { label: 'Temporary tones', bytes: (ctx) => rq(ctx.deviceId, TEMP_TONE, 2 * SPAN), quiet: 2500 },
    ...banksOf(4).map(([b, l]) => ({ label: `User patches ${l}`, bytes: (ctx) => rq(ctx.deviceId, userPatch(b * 128), 128 * SPAN), quiet: 3000, timeout: 8000 })),
    ...banksOf(7).map(([b, l]) => ({ label: `User tones ${l}`, bytes: (ctx) => rq(ctx.deviceId, userTone(b * 128), 128 * SPAN), quiet: 3000, timeout: 8000 })),
    ...banksOf(4).map(([b, l]) => ({ label: `User patch names ${l}`, bytes: (ctx) => Array.from({ length: 128 }, (_, i) => rq(ctx.deviceId, userPatch(b * 128 + i), 12)) })),
    ...banksOf(7).map(([b, l]) => ({ label: `User tone names ${l}`, bytes: (ctx) => Array.from({ length: 128 }, (_, i) => rq(ctx.deviceId, userTone(b * 128 + i), 12)) })),
  ],
  objects: [
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: sysBuilt.size, autoLoad: true, namesFrom: ['patch'],
      init: sysDefaults,
      fetch: (api) => readParts(api, sysBuilt, 0),
      params: sysBuilt.params,
      receive: receiver(sysBuilt, 0),
      sections: [{ key: 'setup', label: 'Setup' }, { key: 'system', label: 'System' }, { key: 'controllers', label: 'Controllers' }], cols: 3,
      groupInfo: SYSTEM_GROUPS,
      note: 'Receive System Ex, Transmit Edit Data, Power Up Mode, Device ID, output gain, digital output, external input, microphone, USB and V-LINK settings cannot be set over MIDI: set them on the V-Synth GT.',
      sendAll: { label: 'Send to V-Synth GT', title: 'Send all settings on this page except the patch number', build: (data, ctx) => systemMessages(data, ctx.deviceId) },
      toSyx: (data, ctx) => writeParts(sysBuilt, data, ctx.deviceId, 0),
      fromSyx: fromSyxInto(sysBuilt, sysDefaults, baseFor('system')),
    },
    {
      key: 'patch', page: 'Patch', icon: '▦', label: 'Patch', size: patchBuilt.size, autoLoad: true, namesFrom: ['tone'],
      init: initPatch,
      fetch: (api) => readSpan(api, patchBuilt, TEMP_PATCH, initPatch, progress(api, 'the patch')),
      params: patchBuilt.params,
      receive: receiver(patchBuilt, TEMP_PATCH),
      sections: [{ key: 'common', label: 'Common' }, { key: 'upper', label: 'Upper' }, { key: 'lower', label: 'Lower' }, { key: 'fx', label: 'Effects' }, { key: 'arp', label: 'Beam, pad, arpeggio' }, { key: 'steps', label: 'Arpeggio pattern' }],
      cols: 3,
      groupInfo: PATCH_GROUPS,
      name: nameOf, setName, nameField: nameField(patchBuilt),
      category: categoryOf(pOf(patchBuilt, 'c', 'Patch Category')), setCategory: setCategoryOf(pOf(patchBuilt, 'c', 'Patch Category')),
      toCommon: patchToCommon, fromCommon: patchFromCommon,
      linkedParts: { object: 'tone', target: (role) => ({ upper: 0, lower: 1 })[String(role).toLowerCase().slice(0, 5)] ?? null },
      actions: fileActions(PATCH_FILE, 'patch'),
      note: 'Edits the patch being played (the temporary patch). A patch names a stored tone for its Upper and Lower part: Send loads both tones, so store a changed tone first.',
      sendAll: { memory: false, label: 'Send to V-Synth GT', title: 'Send the whole patch to the temporary patch, to hear it. This loads its two stored tones', build: (data, ctx) => writeParts(patchBuilt, data, ctx.deviceId, TEMP_PATCH) },
      toSyx: (data, ctx) => writeParts(patchBuilt, data, ctx.deviceId, TEMP_PATCH),
      fromSyx: fromSyxInto(patchBuilt, initPatch, baseFor('patch')),
      slots: {
        label: 'Patches', banks: banksOf(4), count: 128,
        slotLabel: (bank, i) => number(bank * 128 + i),
        name: nameOf,
        recall: (bank, i, ctx) => selectPatch(bank * 128 + i, ctx),
        play: async (api, bank, i) => {
          api.send([selectPatch(bank * 128 + i, api.ctx)]);
          await sleep(api.g?.demo ? 20 : 300);
          const d = await readSpan(api, patchBuilt, TEMP_PATCH, initPatch);
          forget(api.ctx, 'system', 'tone');
          api.setData(d);
        },
        fetch: (api, bank, i) => readSpan(api, patchBuilt, userPatch(bank * 128 + i), initPatch, progress(api, number(bank * 128 + i))),
        fetchName: async (api, bank, i) => nameOf(await readAt(api, userPatch(bank * 128 + i), 12)),
        store: (bank, i, ctx, data) => writeParts(patchBuilt, data, ctx.deviceId, userPatch(bank * 128 + i)),
        writable: () => true,
        autoNames: [0, 1, 2, 3],
        note: () => `Play selects the patch on the V-Synth GT and loads its two tones. Store writes the editor's patch into a user patch. ${KEEP}`,
      },
    },
    {
      key: 'tone', page: 'Tone', icon: '◆', label: 'Tone', size: toneBuilt.size, autoLoad: true,
      init: initTone,
      target: { label: 'Part', title: 'The part whose tone this page edits', options: () => [[0, 'Upper'], [1, 'Lower']], value: () => edit.part, set: (v) => { edit.part = Number(v) ? 1 : 0; } },
      fetch: (api) => readSpan(api, toneBuilt, tonePos(), initTone, progress(api, 'the tone')),
      params: toneBuilt.params,
      receive: (raw, data) => receiver(toneBuilt, tonePos())(raw, data),
      sections: [
        { key: 'common', label: 'Common' }, { key: 'aps', label: 'AP-Synthesis' }, { key: 'vocal', label: 'Vocal Designer' }, { key: 'fx', label: 'Effects' }, { key: 'arp', label: 'Beam, pad, arpeggio' }, { key: 'seq', label: 'Step sequencer' },
        ...Array.from({ length: ZONES }, (_, z) => ({ key: `z${z}`, label: `Zone ${z + 1}` })), { key: 'steps', label: 'Arpeggio pattern' },
      ],
      cols: 3,
      groupInfo: TONE_GROUPS,
      name: nameOf, setName, nameField: nameField(toneBuilt),
      category: categoryOf(pOf(toneBuilt, 'c', 'Tone Category')), setCategory: setCategoryOf(pOf(toneBuilt, 'c', 'Tone Category')),
      toCommon: toneToCommon, fromCommon: toneFromCommon,
      actions: fileActions(TONE_FILE, 'tone'),
      note: 'Edits the tone the Upper or Lower part plays now (the temporary tone); changes are heard at once. Selecting a patch or a tone drops changes that are not stored.',
      sendAll: { memory: false, label: 'Send to V-Synth GT', title: 'Send the whole tone to the temporary tone of the part, to hear it', build: (data, ctx) => writeParts(toneBuilt, data, ctx.deviceId, tonePos()) },
      generator: GENERATOR,
      toSyx: (data, ctx) => writeParts(toneBuilt, data, ctx.deviceId, tonePos()),
      fromSyx: fromSyxInto(toneBuilt, initTone, baseFor('tone')),
      slots: {
        label: 'Tones', banks: banksOf(7), count: 128,
        slotLabel: (bank, i) => number(bank * 128 + i),
        name: nameOf,
        recall: (bank, i, ctx) => selectTone(edit.part, bank * 128 + i, ctx),
        play: async (api, bank, i) => {
          api.send([selectTone(edit.part, bank * 128 + i, api.ctx)]);
          await sleep(api.g?.demo ? 20 : 200);
          const d = await readSpan(api, toneBuilt, tonePos(), initTone, progress(api, 'the tone'));
          forget(api.ctx, 'patch');
          api.setData(d);
        },
        fetch: (api, bank, i) => readSpan(api, toneBuilt, userTone(bank * 128 + i), initTone, progress(api, number(bank * 128 + i))),
        fetchName: async (api, bank, i) => nameOf(await readAt(api, userTone(bank * 128 + i), 12)),
        store: (bank, i, ctx, data) => writeParts(toneBuilt, data, ctx.deviceId, userTone(bank * 128 + i)),
        writable: () => true,
        autoNames: [0, 1, 2, 3, 4, 5, 6],
        note: () => `Play puts the tone into the ${PART[edit.part]} part of the patch being played. Store writes the editor's tone into a user tone. ${KEEP}`,
      },
    },
  ],
};

export const _test = { IDENTITY, tempTone, systemMessages };
