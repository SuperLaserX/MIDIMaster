// Yamaha SEQTRAK (2.00.2): the sounds of its eleven tracks, the project and the settings of the unit, live over MIDI.
// docs/devices/yamaha-seqtrak.md.

import * as R from './yamaha-reface-common.js';
import * as C from './yamaha-seqtrak-common.js';
import * as S from './yamaha-seqtrak-sound.js';
import * as J from './yamaha-seqtrak-project.js';
import * as T from './yamaha-seqtrak-translate.js';
import { PART, PROJECT, FILE_KIND, slotOf, fromFile, toFile, projectPart, inContents, readObject } from './yamaha-seqtrak-contents.js';
import { openProject } from './yamaha-seqtrak-tracks.js';
import { readParam } from '../../core/model/memmap.js';
import { groove, keep, stateOf } from './yamaha-seqtrak-groove.js';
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
  const d0 = have && soundFrom(have, msgs);
  // for a place without a sound the unit sends the sound it sent before: its lists say which places have one
  if (!d0 || isEmpty(d0) || !(await readList(api, [0x0c, 0x10 + (d0[102] & 15), d0[103]], ENTRY)).some((x) => x.number === C.FIRST_USER + n)) throw new Error('This memory is empty.');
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
const ENTRY = 228, WAVE = 128;
/** The names of the user's own recordings (list 2) and samples (list 3), for the lists of waves. */
const readWaves = async (api) => { const all = [...await readList(api, [0x0e, 2, 0], WAVE), ...await readList(api, [0x0e, 3, 0], WAVE)]; C.waveNames.clear(); for (const x of all) C.waveNames.set(x.number - C.FIRST_SAMPLE, x.name); };
/** The places of the user sounds that hold a sound. */
async function usedPlaces(api) {
  const used = new Set();
  for (let main = 0; main < 3; main++) for (let sub = 0; sub < 15; sub++) for (const x of await readList(api, [0x0c, 0x10 + main, sub], ENTRY)) used.add(x.number - C.FIRST_USER);
  return used;
}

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
/** The keyboard plays the track of the page. */
const hear = (api, kind) => { const ch = trackOf(kind); if (api.g && api.g.channel !== ch) api.g.channel = ch; };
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
    hear(api, kind);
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
    fetch: async (api) => { const d = await readTrack(api, kind); hear(api, kind); return d; },
    receive: receive(kind),
    sendParam: (p, _v, d, ctx, from) => S.sendSetting(kind, address, p, d, ctx, from),
    name: (d) => C.nameOf(d, 0, C.SOUND_NAME.length), setName: (d, n) => C.setName(d, 0, C.SOUND_NAME.length, n), nameField: S.nameField(C.SOUND_NAME.length, renameSound(kind)),
    sendAll: { label: `Send to ${UNIT}`, title: 'Send the whole sound to the track', memory: false, build },
    toSyx: (d, ctx) => build(d, ctx).flat(), fromSyx: firstOf(kind),
    note: () => `Changes go to the sound of the track at once. The unit keeps them with the project. The track plays on MIDI channel ${trackOf(kind) + 1}.`,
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
const { name: _name, setName: _setName, nameField: _nameField, ...sampler } = soundObject('sampler', { page: 'Sampler', label: 'Sampler', icon: '▦' }); // (its sound has no name: the seven samples have)
const FIRST_KEY = 60, padParam = (pad, key) => sampler.params.find((p) => p.key === (key === 'loop' ? `w${pad + 1}_95` : `e${pad + 1}_${key}`));
const wavesOf = (d, ctx, pad) => { const p = padParam(pad, 3), v = p.get ? p.get(d) : readParam(d, p); return p.dynamic(d, ctx).options.find(([n]) => n === v)?.[1] ?? ''; };
const samplerObject = {
  ...sampler, mainlib: false, note: `The seven pads and their settings. The samples themselves are on the Recordings page. The track plays on MIDI channel ${C.SAMPLER + 1}.`,
  fetch: async (api) => { const d = await sampler.fetch(api); try { await readWaves(api); } catch (err) { if (err?.cancelled) throw err; } return d; },
  kit: {
    section: 'pads', label: 'Pads', places: true, keepOrder: true, channel: () => C.SAMPLER, playButton: true,
    maps: (d, ctx) => [{ key: 'pads', label: 'Pads', kit: { label: 'Pads', notes: Array.from({ length: C.PADS }, (_, i) => ({ note: FIRST_KEY + i, label: `Pad ${i + 1}`, title: wavesOf(d, ctx, i) })) } }],
    columns: [{ key: 3, label: 'Sample', help: 'The sample of the pad, by its name on the unit' }, { key: 46, label: 'Level' }, { key: 11, label: 'Pan' }, { key: 79, label: 'Coarse', help: 'Pitch in semitones' }, { key: 80, label: 'Fine', help: 'Pitch in cents' }, { key: 15, label: 'Plays' }, { key: 'loop', label: 'Loop' }],
    param: (_map, key, note) => padParam(note - FIRST_KEY, key),
  },
};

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
    play: async (api, _b, i) => {
      if (!await api.confirm(`Open project ${i + 1}?`, 'It takes the place of the open project. Changes that were not saved on the unit are lost.', 'Open')) return;
      for (const m of [[0xb0, 0, 64], [0xb0, 32, 0], [0xc0, i]]) api.send(m);
    },
    note: () => `Play opens a stored project on the unit (Settings: Bank select and Program change on). Edit reads the settings and sounds of a stored project. "Send to ${UNIT}" puts them into the project that is open.`,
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
/** A stored project with its patterns, song, sounds and recordings (contents mode: nothing on the unit changes, no project is opened). */
const wholeStep = (slot) => {
  const step = { label: `Project ${slot + 1} with patterns and song`, group: 'Patterns, songs and their samples', optional: 'Patterns and songs', separate: true, kind: FILE_KIND, seconds: 17, project: slot, bytes: () => [], run: (io) => inContents(io, io.ctx, async () => {
    const parts = await readObject(io, PROJECT, slot, io.ctx);
    if (!parts) step.silentOk = true;
    return parts ? [toFile(parts, io.ctx)] : [];
  }) };
  return step;
};
const fullDump = [
  systemStep, groupStep('Open project', [0, 0], { group: 'Projects', entry: 'Projects', seconds: 2 }), ...Array.from({ length: C.PROJECTS }, (_, i) => groupStep(`Project ${i + 1}`, [1, i], { group: 'Projects', entry: 'Projects', seconds: 2 })),
  ...Array.from({ length: C.PROJECTS }, (_, i) => wholeStep(i)),
  ...Array.from({ length: C.USER }, (_, n) => groupStep(`User sound ${n + 1}`, C.userPlace(n), { group: 'User sounds', entry: userBanks[n >> 7][1], optional: 'User sounds', seconds: 0.055, user: n })),
];

/** A piece of a whole project or a recording (contents mode). */
const isPart = (raw) => { const m = C.parse(raw); return m?.kind === 'bulk' && m.model === C.MODEL && m.at[0] >= PROJECT && m.at[0] <= PART.audio; };
/** The complete dump without the places that hold no sound (the unit answers for them with the sound before). */
async function afterFullDump({ g, ctx, client, results }) {
  // the Pattern and Song pages show what was read
  if (g) for (const r of results) {
    const slot = r.step?.project; if (slot === undefined) continue;
    const settings = results.find((x) => x.label === `Project ${slot + 1}` && x.count);
    if (r.count) keep(g, slot, openProject(projectPart(fromFile(r.messages[0]))), settings ? J.projectOf(settings.messages) : undefined);
    else if (r.step.silentOk) { keep(g, slot, null); stateOf(g).empty.add(slot); }
  }
  const mine = results.filter((r) => r.step?.user !== undefined && r.count);
  if (!mine.length) return;
  const used = await usedPlaces({ ctx, g: { client } });
  for (const r of mine) if (!used.has(r.step.user)) { r.messages = []; r.count = 0; r.bytes = 0; }
}
const def = {
  sysex: { manufacturer: [R.YAMAHA], model: [...R.GROUP, C.MODEL], deviceIdDefault: 0 },
  identity: { family: [0x00, 0x41], model: [0x64, 0x06] },
  defaultChannel: 7, // Synth 1: each track has its own channel
  minGap: 2,
  // after a stored sound the unit writes its memory and confirms
  gapAfter: (b) => { const m = C.parse(b); return m?.model === C.MODEL && C.isFoot(m) && m.at[1] !== 2 ? 100 : 0; },
  coverage: `Edits the ${UNIT} live: sounds, sampler pads, project, effects and settings; and reads and writes its patterns, songs, recordings (as WAV) and whole projects. Checked with its own OS in an emulator; reading and live edits also on a unit.`,
  recognise: (raw) => { const m = C.parse(raw); return !!m && m.model === C.MODEL && (m.kind === 'bulk' || m.kind === 'change') && !C.blocked(raw); },
  isOwn: (raw) => C.parse(raw)?.model === C.MODEL,
  isRequest: (raw) => /equest/.test(C.parse(raw)?.kind ?? ''),
  neverSend: (raw) => (C.blocked(raw) ? 'a service message: it may delete data or change the program of the unit' : null),
  skipOnSend: (raw) => (C.blocked(raw) ? 'service message' : C.parse(raw)?.at[0] === 1 && C.parse(raw)?.kind === 'bulk' ? 'an answer of the unit' : isPart(raw) ? 'a stored project or recording: use Put back a copy on the Recordings page' : null),
  simulate: simulator,
  requests: [{ label: 'Sound of Synth 1', bytes: (ctx) => C.groupRequest([2, 7], ctx) }, { label: 'DX sound', bytes: (ctx) => C.groupRequest([2, C.DX], ctx) }, { label: 'Project', bytes: (ctx) => C.groupRequest([0, 0], ctx) }, { label: 'User sound 1', bytes: (ctx) => C.groupRequest(C.userPlace(0), ctx) }],
  fullDump, afterFullDump, libraryItems,
  fullDumpNote: 'Patterns and songs come from the projects stored on the unit: save the open project there first. Do not play the unit: reading stops it.',
  groove,
  // copies of stored projects in the Branch Library, and whole projects from files
  files: [{
    kind: FILE_KIND, label: 'whole project', accept: '.syx', ext: '.syx',
    identify: (bytes, name) => { const slot = slotOf(bytes); if (slot === null) return null; fromFile(bytes); return { name: name.replace(/\.syx$/i, ''), notes: `A whole project, saved from project ${slot + 1}` }; },
    actions: [{ label: 'Put back...', needs: 'sysex', title: 'Write it over a stored project of the unit. The editor asks first and saves a copy', run: async (api, entry) => {
      try { await (await import('./yamaha-seqtrak-page.js')).putBackCopy(api.g, { entry, form: api.form, confirm: api.confirm }); } catch (err) { if (!err?.cancelled) throw err; }
    } }],
  }],
  pages: [{ key: 'recordings', label: 'Recordings', icon: '∿', view: (root, g) => { let v = null, gone = false; import('./yamaha-seqtrak-page.js').then((m) => { if (!gone) v = m.recordingsPage(root, g); }).catch((err) => g.error?.(err, 'Recordings')); return { destroy: () => { gone = true; v?.destroy?.(); } }; } }],
  objects: [awmObject, dxObject, samplerObject, projectObject, systemObject],
};
export default def;
