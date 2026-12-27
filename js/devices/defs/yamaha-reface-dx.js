// Yamaha reface DX (OS 1.30): the edit buffer live over MIDI, the 32 voice memories and the system settings.
// docs/devices/yamaha-reface-dx.md.

import { byteName, charRange } from '../generic/namefield.js';
import { algorithmCard, algorithmGallery } from './yamaha-dx-draw.js';
import * as R from './yamaha-reface-common.js';
import * as V from './yamaha-reface-dx-voice.js';
import { dxSimulator } from './yamaha-reface-sim.js';
import * as TR from './yamaha-reface-translate.js';

const M = R.MODEL.DX;
const BANKS = [0, 1, 2, 3], PER_BANK = 8;
const slotLabel = (b, i) => `${b + 1}-${i + 1}`;
const at = (b, i) => b * PER_BANK + i;

const readVoice = async (api, n = null) => { const d = V.voiceOf(await R.readSound(api, M, n === null ? R.EDIT : [0, n])); if (!d) throw new Error('The reface DX sent no voice.'); return d; };

function libraryItems(msgs) {
  const items = [];
  let open = null;
  const voice = (list, place) => {
    const d = V.voiceOf(list), slot = place && place[0] === 0 && place[1] < V.MEMORIES ? place[1] : null;
    items.push({ key: slot === null ? `voice-${items.length}` : `memory-${slot}`, label: slot === null ? 'Voice' : `Voice ${slotLabel(slot >> 3, slot & 7)}`, name: V.nameOf(d), object: 'voice', data: d, ...(slot === null ? {} : { bank: slot >> 3, slot: slot & 7 }), msgs: V.voiceMessages(d, {}) });
  };
  const close = () => { if (open?.msgs.length) voice(open.msgs, open.place); open = null; };
  for (const raw of msgs) {
    const m = R.parse(raw);
    if (R.isHead(m)) { close(); open = { place: m.at.slice(1), msgs: [] }; } else if (R.isFoot(m)) close();
    else if (m && V.takes(m) !== null) { if (m.at[0] === 0x30 && open?.msgs.length) close(); open ??= { place: null, msgs: [] }; open.msgs.push(raw); } else if (m?.model === M && m.at[0] === 0) items.push({ key: 'system', label: 'System', name: '', object: 'system', msgs: [raw] });
    else items.push({ key: `other-${items.length}`, label: 'Other message', name: '', object: null, msgs: [raw] });
  }
  close();
  return items;
}

// ------------------------------------------------------------------ the page
const NAME = byteName({ at: 0, length: V.NAME_LENGTH });
const on = (d) => (n) => !!d[V.opBase(n)];
const level = (d, n) => d[V.opBase(n) + 18] / 127;
const eg = (key) => ({ type: 'rates-levels', rates: [1, 2, 3, 4].map((i) => key('r', i)), levels: [1, 2, 3, 4].map((i) => key('l', i)), start: key('l', 4), sustain: 2 });
const rows = (key) => [{ label: 'Rate', keys: [1, 2, 3, 4].map((i) => key('r', i)) }, { label: 'Level', keys: [1, 2, 3, 4].map((i) => key('l', i)) }];
const opKey = (n) => (kind, i) => `op${n}_${kind}${i}`, pegKey = (kind, i) => `p${kind}${i}`;

const voiceObject = {
  key: 'voice', page: 'Voice', icon: '◆', label: 'Voice', size: V.SIZE, autoLoad: true, cols: 2,
  init: () => V.init(), params: V.PARAMS, fetch: (api) => readVoice(api),
  sendParam: (p, v, _d, ctx) => R.change(M, V.placeOf(p.offset)[0], [v], ctx),
  sections: [{ key: 'common', label: 'Voice' }, ...[1, 2, 3, 4].map((n) => ({ key: `op${n}`, label: `OP${n}` }))], sectionLabel: 'Operator',
  layout: [
    { group: 'Algorithm', wide: true }, { group: 'Voice' }, { group: 'LFO' }, { group: 'Pitch EG', rows: rows(pegKey) }, { group: 'Effect 1' }, { group: 'Effect 2' },
    ...[1, 2, 3, 4].flatMap((n) => [{ group: `OP${n} Oscillator` }, { group: `OP${n} EG`, rows: rows(opKey(n)) }, { group: `OP${n} Output` }, { group: `OP${n} Keyboard scaling` }]),
  ],
  groupInfo: {
    Algorithm: { wide: true, draw: ({ data }) => algorithmCard({ algorithms: V.ALGORITHMS, current: data[V.ALG], on: on(data), level: (n) => level(data, n) }) },
    'Pitch EG': { envelope: { ...eg(pegKey), bipolar: true }, note: 'It moves the operators with Pitch EG on.' },
    ...Object.fromEntries([1, 2, 3, 4].map((n) => [`OP${n} EG`, { envelope: eg(opKey(n)) }])),
  },
  galleries: [algorithmGallery({
    algorithms: V.ALGORITHMS, param: 'algorithm', after: 'common', on, level,
    note: 'The operators and how they connect: carriers sound on the output line, the others modulate the operator below them. Every operator also has its own feedback. Shading: the levels of the voice; dashed: operator off.',
  })],
  name: V.nameOf, setName: V.setName,
  nameField: {
    ...NAME, chars: charRange(32, 127), help: '10 characters: letters, digits and signs (ASCII).',
    send: (d, ctx, before) => Array.from({ length: V.NAME_LENGTH }, (_, i) => i).filter((i) => !before || d[i] !== before[i]).map((i) => R.change(M, [0x30, 0, i], [d[i]], ctx)),
  },
  sendAll: { label: 'Send to reface DX', title: 'Send the whole voice to the edit buffer', memory: false, build: (d, ctx) => V.voiceMessages(d, ctx) },
  toSyx: (d, ctx) => V.voiceMessages(d, ctx).flat(), fromSyx: (msgs) => V.voiceOf(firstVoice(msgs)),
  note: 'Changes go to the edit buffer at once. Store keeps the voice in a memory.',
  slots: {
    label: 'Voices', banks: BANKS.map((b) => [b, `Bank ${b + 1}`]), count: () => PER_BANK, slotLabel, name: V.nameOf, autoNames: BANKS,
    fetchName: async (api, b, i) => V.nameOf(await readVoice(api, at(b, i))),
    // the memory goes into the edit buffer too: the unit plays what the page shows, on every channel setting
    fetch: async (api, b, i) => { const d = await readVoice(api, at(b, i)); api.send(V.voiceMessages(d, api.ctx)); return d; },
    recall: (b, i, ctx) => [0xc0 | R.channelOf(ctx), at(b, i)],
    writable: () => true,
    store: (b, i, ctx, d) => V.voiceMessages(d, ctx, at(b, i)),
  },
  generator: { parts: [{ key: 'algorithm', label: 'Algorithm', groups: ['Algorithm'] }, { key: 'voice', label: 'Voice settings', groups: ['Voice'] }, { key: 'lfo', label: 'LFO, pitch EG', groups: ['LFO', 'Pitch EG'] }, { key: 'effects', label: 'Effects', groups: ['Effect 1', 'Effect 2'] }, ...[1, 2, 3, 4].map((n) => ({ key: `op${n}`, label: `OP${n}`, sections: [`op${n}`] }))] },
  toCommon: TR.dxToCommon, fromCommon: TR.dxFromCommon,
};
/** The messages of the first voice of a file. */
function firstVoice(msgs) {
  const end = msgs.findIndex((m) => R.isFoot(R.parse(m)));
  return end < 0 ? msgs : msgs.slice(0, end);
}

const voiceStep = (n) => ({
  label: `Voice ${slotLabel(n >> 3, n & 7)}`, group: 'Voices', entry: `Bank ${(n >> 3) + 1}`, seconds: 0.25, expect: 7, retry: 1, timeout: 1500,
  bytes: (ctx) => R.soundRequest(M, [0, n], ctx),
  accept: (raw) => { const m = R.parse(raw); return !!m?.ok && m.kind === 'bulk' && m.model === M && (m.at[0] >= 0x30 || (m.at[1] === 0 && m.at[2] === n && (R.isHead(m) || R.isFoot(m)))); },
});

const def = {
  ...R.unitDef(M, [0x00, 0x41, 0x53, 0x06]),
  coverage: 'Edits the reface DX live: the whole voice with its four operators and two effects, the 32 voice memories and the system settings. Checked with its own OS in an emulator, not on hardware.',
  // a stored voice is written to the unit's flash memory: time for it before the next one
  gapAfter: (b) => { const m = R.parse(b); return R.isFoot(m) && m.at[1] === 0 ? 40 : 0; },
  unitSetup: [
    { name: 'CONTROL', value: 'ON', where: 'press FUNCTION until page 2, the MIDI settings, shows', need: 'the page to follow the panel of the unit.', more: 'Off as delivered. Edits from the computer work without it. You can also set MIDI control on the System page.' },
  ],
  simulate: dxSimulator,
  status: R.followPanel('voice', V.takeController),
  requests: [{ label: 'Voice (edit buffer)', bytes: (ctx) => R.soundRequest(M, R.EDIT, ctx) }, { label: 'Voice 1-1', bytes: (ctx) => R.soundRequest(M, [0, 0], ctx) }, { label: 'System', bytes: (ctx) => R.bulkRequest(M, R.SYSTEM_AT, ctx) }],
  fullDump: [...Array.from({ length: V.MEMORIES }, (_, n) => voiceStep(n)), R.systemStep(M)],
  libraryItems,
  objects: [voiceObject, R.systemObject(M, 'reface DX')],
};
export default def;
