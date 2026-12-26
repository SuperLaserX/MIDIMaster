// Yamaha TG100 Tone Generator (VER=1.10): live over MIDI: the system settings with the reverb, the 16 parts with their MIDI
// channels page and mixer, the 64 internal voices and the notes of the drum part. docs/devices/yamaha-tg100.md.

import { byteName, changedAt, charRange, LCD_A00 } from '../generic/namefield.js';
import * as T from './yamaha-tg100-common.js';
import { tg100Simulator } from './yamaha-tg100-sim.js';
import * as TR from './yamaha-tg100-translate.js';

const LABELS = { system: 'System', parts: 'Parts 1-16', voice: 'Internal voices', drums: 'Drum notes' };
const INIT = { system: T.systemInit, parts: T.partsInit, voice: T.voiceInit, drums: T.drumsInit };
const unit = { voice: 0 }; // the internal voice that the Voice page edits
const INT = 0, PRE = 1; // the banks of the Voice page
const n3 = (i) => String(i + 1).padStart(3, '0');
const pause = (g, ms) => (g.demo ? null : new Promise((r) => { setTimeout(r, ms); }));

// ------------------------------------------------------------------ reading
const isAnswer = (at, count) => (raw) => { const m = T.parse(raw); return !!m && !m.request && m.ok && m.at === at && m.data.length === count; };
const read = (api, at, count) => api.request(T.request(api.ctx, at, count), isAnswer(at, count), (raw) => Array.from(raw));
async function readSystem(api) {
  const msgs = [await read(api, 0, T.SETTINGS_SIZE), await read(api, T.REVERB_AT, T.REVERB_SIZE)];
  return T.applyMessages('system', msgs, T.systemInit()).data;
}
async function readBlocks(api, key, n, size, what) {
  const msgs = [];
  for (let i = 0; i < n; i++) { api.g.setBusy?.(1, `Reading ${what} (${i + 1}/${n})`); msgs.push(await read(api, T.PLACES[key] + i * size, size)); }
  return T.applyMessages(key, msgs, INIT[key]()).data;
}
const readParts = (api) => readBlocks(api, 'parts', T.PARTS, T.PART_SIZE, 'the parts');
const readDrums = (api) => readBlocks(api, 'drums', T.NOTES, 3, 'the drum notes');
const readVoice = async (api, slot) => T.applyMessages('voice', [await read(api, T.PLACES.voice + slot * T.VOICE_SIZE, T.VOICE_SIZE)], T.voiceInit()).data;
const PRESET_AT = 0x90410 - 0xc0000;
const readPreset = (api, n) => { const at = PRESET_AT + n * T.VOICE_SIZE; return api.request(T.presetRequest(api.ctx, n), isAnswer(at, T.VOICE_SIZE), (raw) => Uint8Array.from(T.parse(raw).data)); };

/** Copy a preset voice to the internal voice being edited: the page edits internal voices only. */
async function copyPreset(api, n) {
  const label = `internal voice ${n3(unit.voice)}`;
  if (!(await api.confirm('Edit a preset voice', `Copy preset voice ${n3(n)} ${T.PRESETS[n]} to ${label}? This replaces what is there.`, 'Copy', true))) { const e = new Error('Cancelled'); e.cancelled = true; throw e; }
  const d = await readPreset(api, n);
  api.send(T.voiceMessage(d, unit.voice, api.ctx));
  api.g.setSlotName?.('voice', INT, unit.voice, T.nameOf(d));
  return d;
}

// ------------------------------------------------------------------ the sound module mode
async function changeMode(api) {
  const { g } = api;
  const r = await api.form('Sound module', [{ key: 'mode', label: 'Mode', type: 'select', value: String(api.data[T.MODE_AT]), options: T.MODES.map(([v, l]) => ({ value: String(v), label: l })) }], 'Change',
    'The TG100 puts its parts, the reverb and most system settings back to the start values of the mode, and the drum notes to those of its kit: save what you want to keep first.');
  if (!r) return;
  await g.client.send(Uint8Array.from(T.message(api.ctx, T.MODE_AT, [Number(r.mode)])));
  await pause(g, 100);
  for (const k of ['parts', 'drums']) g.loadedKeys?.delete(k);
  g.setObjectData('system', await readSystem(api), { fromUnit: true });
  g.setObjectData('parts', await readParts(api), { fromUnit: true });
}

// ------------------------------------------------------------------ files, libraries, the complete dump
const fromSyx = (key) => (msgs) => { const r = T.applyMessages(key, msgs, INIT[key]()); return r.count ? r.data : null; };
const files = (key, build) => ({
  sendAll: { label: 'Send to TG100', memory: false, build: (d, ctx) => T.forUnit(build(d, ctx), ctx) },
  toSyx: (d, ctx) => build(d, ctx).flat(), fromSyx: fromSyx(key),
});
function libraryItems(msgs) {
  const items = new Map();
  for (const raw of msgs) {
    const m = T.parse(raw), p = m && !m.request ? T.placeOf(m.at) : null, id = !p ? 'other' : p.key === 'voice' ? `voice-${p.slot}` : p.key;
    if (!items.has(id)) items.set(id, { key: id, label: !p ? 'Other messages' : p.key === 'voice' ? `Internal ${n3(p.slot)}` : LABELS[p.key], name: '', object: p?.key ?? null, ...(p?.key === 'voice' ? { bank: INT, slot: p.slot } : {}), msgs: [] });
    items.get(id).msgs.push(raw);
  }
  for (const it of items.values()) if (it.object === 'voice') it.name = T.nameOf(T.applyMessages('voice', it.msgs, T.voiceInit()).data);
  return [...items.values()];
}
const step = (key, label, at, count, expect, seconds) => ({
  label, group: LABELS[key], entry: LABELS[key], seconds, expect, retry: 1, timeout: 1500, bytes: (ctx) => T.request(ctx, at, count),
  accept: (raw) => { const m = T.parse(raw); return !!m && !m.request && m.ok && m.at >= at && m.at < at + count; },
});
const fullDump = [
  step('system', 'Settings', 0, T.SETTINGS_SIZE, 1, 0.05), step('system', 'Reverb', T.REVERB_AT, T.REVERB_SIZE, 1, 0.05),
  step('parts', 'Parts', T.PLACES.parts, T.PARTS_SIZE, T.PARTS, 0.6), step('voice', 'Internal voices', T.PLACES.voice, T.VOICES * T.VOICE_SIZE, T.VOICES, 2.5), step('drums', 'Drum notes', T.PLACES.drums, T.DRUM_SIZE, T.NOTES, 2.8),
];

// ------------------------------------------------------------------ pages
const VOICE_NAME = byteName({ at: T.NAME_AT, length: T.NAME_LENGTH, map: LCD_A00 });
const NAME = {
  ...VOICE_NAME, chars: charRange(32, 127, LCD_A00), help: '8 characters: ASCII as the display shows it (¥ for \\, → and ← for ~ and DEL).',
  send: (d, ctx, before) => (changedAt(d, before, T.NAME_AT, T.NAME_LENGTH).length ? T.message(ctx, T.PLACES.voice + unit.voice * T.VOICE_SIZE + T.NAME_AT, d.slice(T.NAME_AT, T.NAME_AT + T.NAME_LENGTH)) : null),
};
const LOST = 'The TG100 keeps nothing when it is switched off: save a file or a library entry.';
const drumPart = (ctx, g) => (g?.objectData ?? ctx?.data)?.parts;
const drumPlace = new Map(T.DRUMS.map((p) => [p.offset, p]));
const KIT = {
  label: 'Drum notes', octave: -2,
  maps: (_d, ctx, g) => {
    const parts = drumPart(ctx, g), o = 9 * T.PART_SIZE, pgm = parts?.[o + 1] ?? 0, name = T.voiceName(9, 0, pgm);
    return [{ key: 0, label: 'Part 10', kit: { label: name || 'No kit', title: `Part 10 plays ${name || 'no kit'}`, notes: T.kitNotes(pgm).map(([note, label]) => ({ note, label })) }, ...(name ? {} : { warning: 'The program of part 10 has no kit: it is silent.' }) }];
  },
  columns: T.DRUM_COLUMNS,
  param: (_m, k, note) => (note >= T.NOTE_LOW && note < T.NOTE_LOW + T.NOTES ? drumPlace.get(T.drumAt(note, k)) : null),
  channel: (_m, g) => { const c = drumPart(null, g)?.[9 * T.PART_SIZE + 2] ?? 9; return c < 16 ? c : null; },
  playTitle: 'Click the name of an instrument to play its note on the TG100',
  note: 'A new kit for part 10 loads its own pan and reverb here, and leaves the levels.',
};
const pitchEg = (e) => {
  const at = T.ELEMENT_AT[e], keys = (from, n) => Array.from({ length: n }, (_, i) => `v${at + from + i}`);
  return { type: 'rates-levels', rates: keys(0x1a, 4), levels: keys(0x1f, 4), start: `v${at + 0x1e}`, sustain: 2, bipolar: true };
};

const voiceObject = {
  key: 'voice', page: 'Voice', icon: '◆', label: 'Voice', size: T.VOICE_SIZE, autoLoad: true, cols: 2,
  init: T.voiceInit, params: T.VOICE, fetch: (api) => readVoice(api, unit.voice), sendParam: T.sendVoice(() => unit.voice),
  sections: [{ key: 'common', label: 'Common' }, { key: 'e0', label: 'Element 1' }, { key: 'e1', label: 'Element 2' }],
  groupInfo: {
    ...Object.fromEntries([0, 1].flatMap((e) => [
      [`Element ${e + 1} Pitch EG`, { envelope: pitchEg(e) }],
      [`Element ${e + 1} Level scaling`, { note: 'The level at four keys, lowest key first; between them it runs in a line.' }],
    ])),
  },
  target: {
    label: 'Internal voice', title: 'The internal voice that this page edits',
    options: (ctx) => Array.from({ length: T.VOICES }, (_, i) => [i, `${n3(i)} ${ctx?.names?.voice?.get?.(`${INT}:${i}`) ?? ''}`.trim()]),
    value: () => unit.voice, set: (v) => { unit.voice = Number(v); },
  },
  note: (ctx) => `Changes go to the internal voice at once; notes that you play after them use them. ${T.modeOf(ctx) === T.MODE.GM ? 'Play in the list puts a voice on part 1.' : 'Internal voices play in the sound module mode General MIDI only (System page).'} ${LOST}`,
  name: T.nameOf, setName: T.setName, nameField: NAME,
  sendAll: { label: 'Send to internal voice', title: 'Send the whole voice to the internal voice selected here', memory: true, build: (d, ctx) => T.voiceMessage(d, unit.voice, ctx) },
  toSyx: (d, ctx) => T.voiceMessage(d, unit.voice, ctx), fromSyx: fromSyx('voice'),
  slots: {
    label: 'Voices', banks: [[INT, 'Internal'], [PRE, 'Preset']], count: (b) => (b === PRE ? T.PRESETS.length : T.VOICES), slotLabel: (_b, i) => n3(i),
    names: (b) => (b === PRE ? T.PRESETS : null), name: T.nameOf, autoNames: [INT],
    note: (b) => (b === PRE ? 'Edit copies the preset voice to the internal voice selected above, after a question.' : 'Edit opens the internal voice.'),
    fetchName: async (api, _b, i) => { const at = T.PLACES.voice + i * T.VOICE_SIZE + T.NAME_AT; return String.fromCharCode(...T.parse(await read(api, at, T.NAME_LENGTH)).data).trimEnd(); },
    fetch: async (api, b, i) => { if (b === PRE) return copyPreset(api, i); const d = await readVoice(api, i); unit.voice = i; return d; },
    recall: (b, i, ctx) => { if (T.modeOf(ctx) !== T.MODE.GM) return []; const at = b === PRE ? T.presetPlace(i) : [T.BANK.INTERNAL, i]; return at ? T.playOnPart1(at[0], at[1], ctx) : []; },
    writable: (b) => b === INT,
    store: (_b, i, ctx, d) => T.voiceMessage(d, i, ctx),
  },
  toCommon: TR.voiceToCommon, fromCommon: TR.voiceFromCommon,
};

const def = {
  coverage: 'Edits the TG100 live: system, reverb, the 16 parts (MIDI channels page, mixer), the 64 internal voices with both elements and the notes of the drum part. Copies the 192 preset voices. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [T.YAMAHA], model: [T.MODEL], deviceIdDefault: 0 },
  minGap: 5,
  // a reverb type loads its own time and level for 70 ms and takes none of its own in that time; a mode sets the parts back
  gapAfter: (b) => { const m = T.parse(b); if (!m || m.request) return 0; if (T.isReverbType(b)) return 120; return m.at <= T.MODE_AT && m.at + m.data.length > T.MODE_AT ? 100 : 0; },
  unitSetup: [
    { name: 'Exc', value: 'on', where: 'the system pages: press PART and EDIT together, then EDIT', need: 'everything this editor does.', required: true, more: 'On as delivered. Off: the TG100 takes no SysEx.' },
    { name: 'Dev#', value: 'all', where: 'the same page as Exc', need: 'everything this editor does.', required: true, more: 'All as delivered. Or a number: the SysEx device ID here is then one lower, 0 for 1.' },
    { name: 'HOST SELECT switch', value: 'MIDI', when: 'on the MIDI sockets', need: 'everything this editor does.', required: true, more: 'Its other positions are for the computer connection (TO HOST).' },
  ],
  identity: false,
  recognise: (raw) => { const m = T.parse(raw); return !!m && !m.request && !!T.placeOf(m.at); },
  isOwn: T.isOwn,
  isRequest: (raw) => !!T.parse(raw)?.request,
  neverSend: (raw) => (T.isCommand(raw) ? 'a message that is not a setting: it may put the whole TG100 back to its start values' : null),
  skipOnSend: (raw) => (T.isCommand(raw) ? 'message that is not a setting' : null),
  tidySend: (msgs, ctx) => T.forUnit(msgs, ctx),
  simulate: tg100Simulator,
  requests: [
    { label: 'System', bytes: (ctx) => T.request(ctx, 0, T.SETTINGS_SIZE) }, { label: 'Reverb', bytes: (ctx) => T.request(ctx, T.REVERB_AT, T.REVERB_SIZE) },
    { label: 'Part 1', bytes: (ctx) => T.request(ctx, T.PLACES.parts + T.PART_SIZE, T.PART_SIZE) }, { label: 'Internal voice 001', bytes: (ctx) => T.request(ctx, T.PLACES.voice, T.VOICE_SIZE) },
    { label: 'Version', bytes: (ctx) => T.versionRequest(ctx) },
  ],
  fullDump, libraryItems,
  groove: { pages: ['mixer'], mixer: { object: 'parts', label: T.partLabel } },
  objects: [
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: T.SYSTEM_SIZE, autoLoad: true,
      init: T.systemInit, fetch: readSystem, params: T.SYSTEM, sendParam: T.sendSystem, note: `Live over MIDI. ${LOST}`,
      sendAll: { label: 'Send to TG100', title: 'Send every setting but the mode, the Device Number and Exclusive', memory: false, build: T.systemSend },
      toSyx: (d, ctx) => T.settingsMessages(d, ctx).flat(), fromSyx: fromSyx('system'),
      actions: [{ label: 'Sound module…', title: 'Change the mode: General MIDI, Disk Orchestra or C/M', run: changeMode }],
    },
    {
      key: 'parts', page: 'Parts', icon: '▦', label: 'Parts', size: T.PARTS_SIZE, autoLoad: true, namesFrom: ['voice'],
      init: T.partsInit, fetch: readParts, params: T.PARAMS, sendParam: T.sendPart, cols: 3,
      sections: Array.from({ length: T.PARTS }, (_, p) => ({ key: `p${p}`, label: T.partLabel(p) })), sectionLabel: 'Part',
      multi: {
        page: 'MIDI channels', label: 'Parts', count: T.PARTS, section: (p) => `p${p}`, partLabel: T.partLabel,
        columns: [
          { label: 'Channel', params: ['Receive Channel'], role: 'channel' },
          { label: 'Bank', params: ['Bank'] },
          { label: 'Voice', params: ['Voice', 'Drum Kit'], role: 'patch' },
          { label: 'Volume', params: ['Volume'], role: 'level' },
          { label: 'Pan', params: ['Pan'], role: 'pan' },
          { label: 'Reverb', params: ['Reverb Send'], role: 'send' },
          { label: 'Note shift', params: ['Note Shift'], role: 'keyShift' },
        ],
        on: (p, d) => d[p * T.PART_SIZE + 2] < T.OFF,
      },
      note: (ctx) => `Live over MIDI. ${T.modeOf(ctx) === T.MODE.GM ? '' : 'In this sound module mode a voice goes out as a program change on the channel of its part. '}${LOST}`,
      ...files('parts', T.partMessages),
      toCommon: TR.partsToCommon, fromCommon: TR.partsFromCommon,
    },
    voiceObject,
    {
      key: 'drums', page: 'Drum notes', icon: '▤', label: 'Drum notes', size: T.DRUM_SIZE, init: T.drumsInit, fetch: readDrums, params: T.DRUMS, sendParam: T.sendDrum, cols: 4,
      kit: KIT, note: `Live over MIDI: the notes of part 10. ${LOST}`,
      ...files('drums', T.drumMessages),
      toCommon: TR.drumsToCommon, fromCommon: TR.drumsFromCommon,
    },
  ],
};
export default def;

export const _test = { unit, changeMode };
