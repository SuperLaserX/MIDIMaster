// Yamaha SEQTRAK (2.00.2): the sounds of its eleven tracks, the project and the settings of the unit, live over MIDI.
// docs/devices/yamaha-seqtrak.md.

import * as R from './yamaha-reface-common.js';
import * as C from './yamaha-seqtrak-common.js';
import * as S from './yamaha-seqtrak-sound.js';
import * as J from './yamaha-seqtrak-project.js';
import * as T from './yamaha-seqtrak-translate.js';
import { simulator } from './yamaha-seqtrak-sim.js';

const UNIT = 'SEQTRAK', track = { awm: 7 }; // the track of the Sound page
const trackOf = (kind) => ({ awm: track.awm, dx: C.DX, sampler: C.SAMPLER })[kind];

// ------------------------------------------------------------------ reading
const soundFrom = (kind, msgs) => { const r = C.apply(kind, msgs, S.init(kind, '')); return r.count && C.kindOf(msgs) === kind ? r.data : null; };
const readTrack = async (api, kind) => { const d = soundFrom(kind, await C.readGroup(api, [2, trackOf(kind)])); if (!d) throw new Error('The track sent another sort of sound.'); return d; };
const WHERE = { awm: 'a drum or synth sound: open it on the Sound page', dx: 'a DX sound: open it on the DX page' };
const isEmpty = (d) => !C.nameOf(d, 0, C.SOUND_NAME.length);
async function readUser(api, kind, n) {
  const msgs = await C.readGroup(api, C.userPlace(n)), have = C.kindOf(msgs), d = soundFrom(kind, msgs);
  if (!have || isEmpty(soundFrom(have, msgs))) throw new Error('This memory is empty.');
  if (have !== kind && WHERE[have]) throw new Error(`This is ${WHERE[have]}.`);
  return d;
}

/** A list of names, page by page: the unit sends the next page when the last one is confirmed. */
async function readList(api, at, entry) {
  let pages = 1;
  const got = [];
  for (let i = 0; i < pages; i++) {
    const out = i ? C.bulk([1, 0x22, 0], [0, ...at, (i - 1) >> 7, (i - 1) & 127, 0, 0], api.ctx) : R.bulkRequest(C.MODEL, at, api.ctx);
    const reply = await api.g.client.request(Uint8Array.from(out), { timeout: 2500, match: (_m, raw) => { const m = C.parse(raw); return !!m?.ok && m.kind === 'bulk' && R.isAt(m, at); } });
    const m = C.parse(reply.raw ?? reply);
    pages = m.data[0] * 128 + m.data[1]; got.push(...m.data.slice(4));
  }
  return Array.from({ length: Math.floor(got.length / entry) }, (_, i) => got.slice(i * entry, (i + 1) * entry)).map((e) => ({ number: e[0] * 128 + e[1], name: C.nameOf(e, 25, C.SOUND_NAME.length) }));
}
const ENTRY = 228;

// ------------------------------------------------------------------ files
const USER_BANK = 100;
const itemOf = (msgs, place, n) => {
  const kind = C.kindOf(msgs);
  if (kind === 'project') return { key: place?.[0] === 1 ? `project-${place[1] + 1}` : 'project', label: place?.[0] === 1 ? `Project ${place[1] + 1}` : 'Project', object: 'project', data: J.projectOf(msgs) };
  if (!kind) return null;
  const d = soundFrom(kind, msgs), slot = place ? C.userOf({ at: [0, ...place] }) : null;
  if (isEmpty(d) && slot !== null) return undefined; // an empty memory
  return { key: slot === null ? `sound-${n}` : `user-${slot}`, label: slot === null ? (place?.[0] === 2 ? C.TRACKS[place[1]] ?? 'Sound' : 'Sound') : `User sound ${slot + 1}`, object: kind, data: d, ...(slot === null ? {} : { bank: USER_BANK + (slot >> 7), slot: slot & 127 }) };
};
function libraryItems(msgs) {
  const items = [], settings = [];
  let open = null;
  const close = () => {
    if (!open) return;
    const x = itemOf(open.msgs, open.place, items.length);
    if (x) items.push({ ...x, name: C.nameOf(x.data, 0, C.SOUND_NAME.length), msgs: open.all }); else if (x === null) items.push({ key: `other-${items.length}`, label: 'Other message', name: '', object: null, msgs: open.all });
    open = null;
  };
  for (const raw of msgs) {
    const m = C.parse(raw), own = m?.model === C.MODEL;
    if (own && C.isHead(m)) { close(); open = { place: m.at.slice(1), msgs: [], all: [raw] }; } else if (own && C.isFoot(m)) { open?.all.push(raw); close(); } else if (open && own && m.kind === 'bulk') { open.msgs.push(raw); open.all.push(raw); } else if (own && m.kind === 'change' && m.at[0] === 0 && m.at[1] === 0) settings.push(raw);
    else if (own && m.kind === 'bulk' && m.at[0] === 1) continue; // an answer of the unit
    else items.push({ key: `other-${items.length}`, label: 'Other message', name: '', object: null, msgs: [raw] });
  }
  close();
  if (settings.length) items.push({ key: 'system', label: 'Settings', name: '', object: 'system', msgs: settings });
  return items;
}
const firstOf = (kind) => (msgs) => libraryItems(msgs).find((x) => x.object === kind)?.data ?? null;

// ------------------------------------------------------------------ sounds
const presetBanks = (kind) => C.PRESETS.map((p, i) => ({ ...p, i })).filter((p) => (kind === 'dx' ? p.main === 2 : p.main < 2));
const userBanks = Array.from({ length: 16 }, (_, b) => [USER_BANK + b, `User ${b * 128 + 1}-${(b + 1) * 128}`]);
const numberOf = (bank, i) => (bank >= USER_BANK ? C.FIRST_USER + (bank - USER_BANK) * 128 + i : C.PRESETS[bank].first + i);
const soundSlots = (kind) => ({
  label: kind === 'dx' ? 'DX sounds' : 'Sounds', banks: [...presetBanks(kind).map((p) => [p.i, `${p.main === 2 ? '' : `${C.CATEGORIES[p.main][0]}: `}${C.CATEGORIES[p.main][1][p.sub]}`]), ...userBanks],
  count: (bank) => (bank >= USER_BANK ? 128 : C.PRESETS[bank].names.length), slotLabel: (bank, i) => (bank >= USER_BANK ? `U${(bank - USER_BANK) * 128 + i + 1}` : String(C.PRESETS[bank].first + i + 1)),
  names: (bank) => (bank >= USER_BANK ? null : C.PRESETS[bank].names), name: (d) => C.nameOf(d, 0, C.SOUND_NAME.length),
  scanBank: async (api, bank, onName) => {
    if (bank < USER_BANK) return;
    const first = C.FIRST_USER + (bank - USER_BANK) * 128;
    for (const main of kind === 'dx' ? [2] : [0, 1]) for (let sub = 0; sub < 15; sub++) for (const x of await readList(api, [0x0c, 0x10 + main, sub], ENTRY)) if (x.number >= first && x.number < first + 128) onName(x.number - first, x.name);
  },
  // a preset travels only from a track: the unit plays it there, then the track is read
  fetch: async (api, bank, i) => {
    if (bank >= USER_BANK) { const d = await readUser(api, kind, (bank - USER_BANK) * 128 + i); api.send(C.soundMessages(kind, d, api.ctx, { track: trackOf(kind) })); return d; }
    api.send(C.selectSound(trackOf(kind), numberOf(bank, i)));
    await wait(120);
    return readTrack(api, kind);
  },
  recall: (bank, i) => C.selectSound(trackOf(kind), numberOf(bank, i)),
  writable: (bank) => bank >= USER_BANK,
  store: (bank, i, ctx, d) => C.soundMessages(kind, d, ctx, { user: (bank - USER_BANK) * 128 + i }),
  stored: async (api, bank, i, d) => { await wait(200); const x = C.apply(kind, await C.readGroup(api, C.userPlace((bank - USER_BANK) * 128 + i)), S.init(kind, '')).data; return d.every((v, k) => v === x[k] || k >= C.at(kind, 0x31, 0x50) && k < C.at(kind, 0x31, 0x50) + 32); },
  note: (bank) => (bank >= USER_BANK ? 'Drum, synth and DX sounds share these memories: the list names the ones of this page.' : 'Edit and Play put the sound on the track.'),
});
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const receive = (kind) => (raw, d) => {
  const m = C.parse(raw);
  if (m?.kind !== 'change' || m.model !== C.MODEL || m.at[0] < 0x31) return null;
  const o = C.takes(kind, m, trackOf(kind));
  if (o === null) return null;
  const n = Uint8Array.from(d); m.data.forEach((v, i) => { if (o + i < n.length) n[o + i] = v; });
  return n;
};
const renameSound = (kind) => (d, ctx) => C.change([1, 0x10 | trackOf(kind), 0x35], Array.from(d.slice(0, C.SOUND_NAME.bytes)), ctx);
function soundObject(kind, words) {
  const page = S.page(kind), address = (x) => [x.hi, x.mid | trackOf(kind)], build = (d, ctx) => C.soundMessages(kind, d, ctx, { track: trackOf(kind) });
  return {
    key: kind, icon: '◆', cols: 3, size: C.sizeOf(kind), ...words, ...page,
    init: () => S.init(kind),
    fetch: async (api) => { const d = await readTrack(api, kind), ch = trackOf(kind); if (api.g.channel !== ch) api.g.channel = ch; return d; }, // the keyboard plays the track of the page
    receive: receive(kind),
    sendParam: (p, _v, d, ctx, from) => S.sendSetting(kind, address, p, d, ctx, from),
    name: (d) => C.nameOf(d, 0, C.SOUND_NAME.length), setName: (d, n) => C.setName(d, 0, C.SOUND_NAME.length, n), nameField: S.nameField(C.SOUND_NAME.length, renameSound(kind)),
    sendAll: { label: `Send to ${UNIT}`, title: 'Send the whole sound to the track', memory: false, build },
    toSyx: (d, ctx) => build(d, ctx).flat(), fromSyx: firstOf(kind),
    note: 'Changes go to the sound of the track at once. The unit keeps them with the project.',
  };
}
const generator = (kind) => ({ parts: [{ key: 'sound', label: 'Sound', sections: ['sound'] }, { key: 'effects', label: 'Effects', sections: ['effects'] }, { key: 'lfo', label: 'LFO', sections: ['lfo'] }, { key: 'arp', label: 'Arpeggiator', sections: ['arp'] }, ...(kind === 'dx' ? [{ key: 'voice', label: 'Voice', sections: ['voice'] }, ...[1, 2, 3, 4].map((n) => ({ key: `op${n}`, label: `OP${n}`, sections: [`op${n}`] }))] : Array.from({ length: 8 }, (_, i) => ({ key: `el${i + 1}`, label: `Element ${i + 1}`, sections: [`el${i + 1}`] })))] });
const awmTracks = C.TRACKS.map((l, i) => [i, l]).filter(([i]) => i < C.DX);
const awmObject = {
  ...soundObject('awm', { page: 'Sound', label: 'Sound', autoLoad: true }),
  target: { label: 'Track', title: 'The track whose sound is edited', options: () => awmTracks, value: () => track.awm, set: (v) => { track.awm = Number(v); } },
  category: T.categoryOf, toCommon: T.awm.toCommon, fromCommon: T.awm.fromCommon, slots: soundSlots('awm'), generator: generator('awm'),
};
const dxObject = { ...soundObject('dx', { page: 'DX', label: 'DX sound' }), category: T.categoryOf, toCommon: T.dx.toCommon, fromCommon: T.dx.fromCommon, slots: soundSlots('dx'), generator: generator('dx') };
const samplerObject = { ...soundObject('sampler', { page: 'Sampler', label: 'Sampler', icon: '▦' }), mainlib: false, note: 'The seven pads and their settings. The recordings stay in the unit.' };

// ------------------------------------------------------------------ project and settings
const projectObject = {
  key: 'project', icon: '▤', label: 'Project', cols: 3, size: C.sizeOf('project'), mainlib: false, ...J.page, page: 'Project',
  init: () => J.init(), fetch: async (api) => J.projectOf(await C.readGroup(api, [0, 0], 15)),
  receive: (raw, d) => { const m = C.parse(raw); if (m?.kind !== 'change' || m.model !== C.MODEL) return null; const o = C.takes('project', m); if (o === null) return null; const n = Uint8Array.from(d); m.data.forEach((v, i) => { if (o + i < n.length) n[o + i] = v; }); return n; },
  sendParam: J.sendParam, name: (d) => C.nameOf(d, 0, C.PROJECT_NAME.length), setName: (d, n) => C.setName(d, 0, C.PROJECT_NAME.length, n), nameField: J.field,
  sendAll: { label: `Send to ${UNIT}`, title: 'Send the settings and the sounds of the project; the patterns stay as they are', memory: false, build: (d, ctx) => C.projectMessages(d, ctx) },
  toSyx: (d, ctx) => C.projectMessages(d, ctx).flat(), fromSyx: firstOf('project'),
  note: 'Changes go to the project that is open on the unit. Patterns and recordings stay in the unit: they do not travel in these messages.',
  actions: [
    { label: 'Play', title: 'Start the pattern', icon: 'play', sends: false, run: (api) => { api.send(C.change([1, 0x10, 0x20], [1], api.ctx)); } },
    { label: 'Stop', title: 'Stop the pattern', icon: 'stop', sends: false, run: (api) => { api.send(C.change([1, 0x10, 0x20], [0], api.ctx)); } },
  ],
  slots: {
    label: 'Projects', banks: [[0, 'Projects']], count: () => C.PROJECTS, slotLabel: (_b, i) => String(i + 1), name: (d) => C.nameOf(d, 0, C.PROJECT_NAME.length), autoNames: [0],
    scanBank: async (api, _b, onName) => { for (const x of await readList(api, [0x0b, 0, 0], ENTRY)) if (x.number < C.PROJECTS) onName(x.number, x.name); },
    fetch: async (api, _b, i) => J.projectOf(await C.readGroup(api, [1, i], 15)), writable: () => false,
    note: () => `Edit reads the settings and sounds of a stored project. "Send to ${UNIT}" puts them into the project that is open.`,
  },
};
const readSystem = async (api) => {
  let d = J.systemInit();
  for (const p of J.SYSTEM) {
    const reply = await api.g.client.request(Uint8Array.from(C.request([0, 0, p.lo], api.ctx)), { timeout: 1500, match: (_m, raw) => { const m = C.parse(raw); return m?.kind === 'change' && m.model === C.MODEL && R.isAt(m, [0, 0, p.lo]); } });
    d = J.systemTakes(reply.raw ?? reply, d) ?? d;
  }
  return d;
};
const systemObject = {
  key: 'system', page: 'Settings', icon: '⚙', label: 'Settings', cols: 3, size: J.SYSTEM_SIZE, mainlib: false, params: J.SYSTEM,
  init: J.systemInit, fetch: readSystem, receive: J.systemTakes,
  sendParam: (p, _v, d, ctx) => C.change([0, 0, p.lo], Array.from(d.slice(p.lo, p.lo + p.bytes)), ctx),
  sendAll: { label: `Send to ${UNIT}`, title: 'Send every setting on this page', memory: true, build: J.systemMessages },
  toSyx: (d, ctx) => J.systemMessages(d, ctx).flat(),
  fromSyx: (msgs) => { let d = null; for (const m of msgs) d = J.systemTakes(m, d ?? J.systemInit()) ?? d; return d; },
  note: `Live over MIDI; the ${UNIT} keeps these settings.`,
};

// ------------------------------------------------------------------ the complete dump
const groupStep = (label, place, more) => ({
  label, timeout: 3000, retry: 1, bytes: (ctx) => C.groupRequest(place, ctx), expect: (got) => got.some((raw) => C.isFoot(C.parse(raw))),
  accept: (raw) => { const m = C.parse(raw); return !!m?.ok && m.kind === 'bulk' && m.model === C.MODEL && m.at[0] !== 1 && (!(C.isHead(m) || C.isFoot(m)) || R.isAt(m, [m.at[0], ...place])); }, ...more,
});
const systemStep = { label: 'Settings', group: 'Settings', entry: 'Settings', seconds: 0.5, timeout: 1500, bytes: (ctx) => J.SYSTEM.map((p) => C.request([0, 0, p.lo], ctx)), expect: J.SYSTEM.length, accept: (raw) => { const m = C.parse(raw); return m?.kind === 'change' && m.model === C.MODEL && m.at[0] === 0 && m.at[1] === 0; } };
const fullDump = [
  systemStep, groupStep('Open project', [0, 0], { group: 'Projects', entry: 'Projects', seconds: 2 }), ...Array.from({ length: C.PROJECTS }, (_, i) => groupStep(`Project ${i + 1}`, [1, i], { group: 'Projects', entry: 'Projects', seconds: 2 })),
  ...Array.from({ length: C.USER }, (_, n) => groupStep(`User sound ${n + 1}`, C.userPlace(n), { group: 'User sounds', entry: userBanks[n >> 7][1], optional: 'User sounds', seconds: 0.1 })),
];

const def = {
  sysex: { manufacturer: [R.YAMAHA], model: [...R.GROUP, C.MODEL], deviceIdDefault: 0 },
  identity: { family: [0x00, 0x41], model: [0x64, 0x06] },
  defaultChannel: 7, // Synth 1: each track has its own channel
  minGap: 2,
  // after a stored sound the unit writes its memory and confirms
  gapAfter: (b) => { const m = C.parse(b); return m?.model === C.MODEL && C.isFoot(m) && m.at[1] !== 2 ? 100 : 0; },
  coverage: `Edits the ${UNIT} live: drum, synth and DX sounds, the sampler pads, the project with its mixer, scales, chords and effects, and the settings. Patterns and recordings stay in the unit. Checked with its own OS in an emulator, not on hardware.`,
  recognise: (raw) => { const m = C.parse(raw); return !!m && m.model === C.MODEL && (m.kind === 'bulk' || m.kind === 'change') && !C.blocked(raw); },
  isOwn: (raw) => C.parse(raw)?.model === C.MODEL,
  isRequest: (raw) => /equest/.test(C.parse(raw)?.kind ?? ''),
  neverSend: (raw) => (C.blocked(raw) ? 'a service message: it may delete data or change the program of the unit' : null),
  skipOnSend: (raw) => (C.blocked(raw) ? 'service message' : C.parse(raw)?.at[0] === 1 && C.parse(raw)?.kind === 'bulk' ? 'an answer of the unit' : null),
  simulate: simulator,
  requests: [{ label: 'Sound of Synth 1', bytes: (ctx) => C.groupRequest([2, 7], ctx) }, { label: 'DX sound', bytes: (ctx) => C.groupRequest([2, C.DX], ctx) }, { label: 'Project', bytes: (ctx) => C.groupRequest([0, 0], ctx) }, { label: 'User sound 1', bytes: (ctx) => C.groupRequest(C.userPlace(0), ctx) }],
  fullDump, libraryItems,
  objects: [awmObject, dxObject, samplerObject, projectObject, systemObject],
};
export default def;
