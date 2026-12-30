// Roland MV-1 Verselab: the ZEN-Core tones and drum kits of the loaded project's clips and of the user memory.
// Protocol, address map, evidence and what is still open: docs/devices/roland-mv1.md. Sounds: zencore-*.js (shared).
//
// The unit answers RQ1 / takes DT1 with model ID 00 00 00 6F, which Roland does not publish. One request at a time,
// and every read is checked (byte count and checksum) and repeated when bad. Clips, looper, project and system data
// are read whole into dumps. Written are only the named settings whose writing was proven on the unit; a negative signed value is never sent (the
// unit would store the maximum instead).

import { addrToInt, dt1, intToAddr, parseDt1, rq1 } from '../../core/midi/roland.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { zencore, nameOf, setName, instByName, instName } from './zencore-layout.js';
import { zencoreTranslator } from './zencore-translate.js';
import { zencoreViews } from './zencore-views.js';
import { zencoreSim } from './zencore-sim.js';
import { zencoreFiles } from './zencore-files.js';
import { zencoreBanksPage } from './zencore-banks.js';
import { mv1SamplesPage } from './roland-mv1-samples.js';
import { withPanel } from './zencore-panel.js';
import * as C from './roland-mv1-clip.js';
import * as SG from './roland-mv1-song.js';
import { looperClip, typeOf, sampleName, LOOPER } from './roland-mv1-looper.js';
import { keepOf, keepReads } from '../generic/groove/keep.js';
import { SYSTEM, TRACK, trackParams, SYSTEM_START } from './roland-mv1-system.js';

const MODEL = [0, 0, 0, 0x6f];
const ID = 'roland-mv1';
const Z = zencore({ model: MODEL, limits: { k_output_assign: 1, comp_output_assign: 1 } });
const TR = zencoreTranslator(Z, { id: ID, model: 'MV-1' });
const V = zencoreViews(Z, TR);
const F = zencoreFiles(Z);

// ------------------------------------------------------------------ addresses
const BB = 128 * 128; // one step of the second address byte
const at = (aa, bb = 0) => (aa * 128 + bb) * BB;
export const TRACKS = ['KICK', 'SNARE', 'HI-HAT', 'KIT', 'BASS', 'INST1', 'INST2', 'VOCAL'];
const PER = 17; // clips 1-16 and one more area per track that the unit does not name
const USER = 64;
const CLIP = { base: at(0x20), step: 8 * BB, count: TRACKS.length * PER };
const KIND = {
  tone: { L: Z.tone, clip: at(0x30), clipStep: 2 * BB, user: at(0x50), userStep: 2 * BB },
  kit: { L: Z.kit, clip: at(0x32, 0x10), clipStep: 3 * BB, user: at(0x52), userStep: 3 * BB },
};
/** Banks of a slot list: 0 = user memory, 1-7 = the clips of a track (VOCAL clips have no tone). */
const BANK_TRACKS = TRACKS.slice(0, 7);
const slotAddress = (kind, bank, i) => { const k = KIND[kind]; return bank === 0 ? k.user + i * k.userStep : k.clip + ((bank - 1) * PER + i) * k.clipStep; };
/** Which tone or kit an address belongs to: { kind, base, bank, i }, or null. */
function owner(a) {
  for (const [kind, k] of Object.entries(KIND)) {
    const u = Math.floor((a - k.user) / k.userStep);
    if (u >= 0 && u < USER) return { kind, base: k.user + u * k.userStep, bank: 0, i: u };
    const c = Math.floor((a - k.clip) / k.clipStep);
    if (c >= 0 && c < TRACKS.length * PER) return { kind, base: k.clip + c * k.clipStep, bank: Math.floor(c / PER) + 1, i: c % PER };
  }
  return null;
}
const two = (n) => String(n).padStart(2, '0');
const slotName = (kind, bank, i) => (bank === 0 ? `User ${kind === 'kit' ? 'drum kit' : kind} ${two(i + 1)}` : `${TRACKS[bank - 1]} clip ${two(i + 1)}`);

// ------------------------------------------------------------------ the two sound pages
function soundObject(kind, first, spec) {
  const target = { bank: first, i: 0 };
  const address = (bank, i) => slotAddress(kind, bank, i);
  const word = kind === 'tone' ? 'tone' : 'drum kit';
  const nameAt = (ctx, bank, i) => String(ctx?.names?.[spec.key]?.get?.(`${bank}:${i}`) ?? '').trim();
  const holds = (ctx, bank, i) => { const n = nameAt(ctx, bank, i); return n ? ` It holds "${n}".` : ''; };
  const slot = V.slot(kind, address);
  const banks = [[0, kind === 'tone' ? 'User tones' : 'User drum kits'], ...BANK_TRACKS.map((t, i) => [i + 1, `${t} clips`])];
  const countOf = (bank) => (bank === 0 ? USER : 16);
  // (the rows of the Clips page have the names of the clip's kit)
  const touched = (bank, i) => { if (kind === 'kit' && bank) forget(kitKey(`${bank - 1}:${i}`)); };
  const page = V[kind]({ base: () => address(target.bank, target.i), isBase: (a) => { const o = owner(a); return o?.kind === kind ? o.base : null; }, what: 'MV-1' });
  return {
    ...page, sendParam: (...a) => { touched(target.bank, target.i); return page.sendParam(...a); },
    ...spec,
    namesFrom: [spec.key],
    target: {
      label: 'Edit', title: `The ${word} of a clip in the loaded project, or one of the user memory`,
      options: (ctx) => banks.flatMap(([b]) => Array.from({ length: countOf(b) }, (_, i) => [`${b}:${i}`, `${slotName(kind, b, i)} ${nameAt(ctx, b, i)}`.trim()])),
      value: () => `${target.bank}:${target.i}`,
      set: (v) => { [target.bank, target.i] = String(v).split(':').map(Number); },
    },
    sendAll: {
      label: 'Send to MV-1', title: `Write the whole ${word} into the one selected under Edit`,
      question: (data, ctx) => `Write this ${word} into ${slotName(kind, target.bank, target.i)}?${holds(ctx, target.bank, target.i)}`,
      build: (data, ctx) => { touched(target.bank, target.i); return Z.write(ctx.deviceId, Z[kind], address(target.bank, target.i), data); },
    },
    note: () => (target.bank === 0
      ? `Changes go straight into the user ${word}. Whether the MV-1 keeps them after power-off has not been checked.`
      : `Changes go straight into the clip's ${word}. Save the project on the MV-1 to keep them. A clip uses this ${word} when its track type is ${kind === 'tone' ? 'Tone' : 'Drum Kit'}.`),
    slots: {
      ...slot, store: (...a) => { touched(a[1], a[2]); return slot.store(...a); }, label: kind === 'tone' ? 'Tones' : 'Drum kits', banks, count: countOf, slotLabel: (b, i) => slotName(kind, b, i), needs: 'sysex',
      // Edit: the slot becomes the one the page changes, so that live edits never land in another one
      fetch: async (api, bank, i) => { const d = await slot.fetch(api, bank, i); Object.assign(target, { bank, i }); return d; },
      storeQuestion: (bank, i, ctx, data) => `Store "${nameOf(data)}" into ${slotName(kind, bank, i)}?${holds(ctx, bank, i)}`,
      note: (bank) => (bank === 0 ? 'The user memory. The MV-1 calls sounds from it into clips.' : 'Part of the loaded project: save it on the MV-1 to keep a change.'),
    },
    _target: target,
  };
}

/** The tone page: notes go to the clip's track, after its clip was selected there (program change n = clip n, measured). */
const tonePage = (obj) => withPanel(obj, {
  Z, base: () => slotAddress('tone', obj._target.bank, obj._target.i),
  audition: (ctx) => (obj._target.bank === 0 ? { why: 'Select a clip under Edit to hear the tone.' }
    : { channel: (ctx.data?.global?.[obj._target.bank - 1] ?? obj._target.bank - 1) & 15, program: obj._target.i, title: 'Selects this clip on its track and plays a note' }),
  store: { bank: 0, label: 'Store as user tone', read: (api, bank, i) => Z.read(api.g.client, api.ctx.deviceId, Z.tone, slotAddress('tone', bank, i)) },
});

// ------------------------------------------------------------------ the project's effects and sections
// The effect blocks are Roland's published ones; every value of theirs and of the sections was written and read back on
// the unit. The tempo is taken from 40 to 300 BPM, whole (all four bytes); an incoming MIDI clock changes it too (docs 12).
const FX_BASE = at(0x10) + 0x10 * 128;
const fxAt = (hi) => (hi - 0x10) * 128;
const FX = Z.effects([
  ...[1, 2, 3].map((n) => ({ key: 'mfx', addr: fxAt(0x16 + 2 * n), prefix: `mfx${n}_`, section: `mfx${n}`, group: `MFX ${n}` })),
  { key: 'chorus', addr: fxAt(0x1e), prefix: 'cho_', section: 'chorus', group: 'Chorus / delay' },
  { key: 'reverb', addr: fxAt(0x1f), prefix: 'rev_', section: 'reverb', group: 'Reverb' },
  { key: 'mastereq', addr: fxAt(0x31), prefix: 'meq_', section: 'master', group: 'Master EQ' },
  { key: 'mastercomp', addr: fxAt(0x32), prefix: 'mcomp_', section: 'master', group: 'Master compressor', size: 24 },
]);

const SECTIONS = 16;
const SECTION_BASE = at(0x70);
const SECTION_SIZE = 26; // name (16), length in measures, one more byte (not named, not shown), the clip of each track (8)
const clipNames = Array.from({ length: 16 }, (_, i) => [i, `Clip ${two(i + 1)}`]);
const sectionName = (d, o) => String.fromCharCode(...d.subarray(o, o + 16)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
const sectionBlocks = (addr, off) => Array.from({ length: SECTIONS }, (_, i) => ({ key: 'section', part: i, addr: addr + i * 128, off: off + i * SECTION_SIZE, size: SECTION_SIZE }));
const SECT = { size: SECTIONS * SECTION_SIZE, blocks: sectionBlocks(0, 0), request: 493 }; // the smallest size that brings all 16: more also sends the song, 10 s
/** Both as one object: the effects' bytes, then the sections'. Addresses count from the effects' base. */
const HEAD = { size: 193, blocks: [{ key: 'project', part: null, addr: 0, off: 0, size: 193 }], request: 193 };
const TRACK_TYPE = { kind: 'track type', size: 4, blocks: [{ key: 'type', part: null, addr: 0, off: 0, size: 4 }], requests: [[0, 4]] };
const HEAD_AT = FX.size + SECT.size;
const PROJECT = { size: HEAD_AT + HEAD.size, blocks: [...FX.blocks, ...sectionBlocks(SECTION_BASE - FX_BASE, FX.size), { ...HEAD.blocks[0], addr: at(0x10) - FX_BASE, off: HEAD_AT }] };
PROJECT.params = [
  { key: 'tempo', label: 'Tempo', section: 'sections', group: 'Project', offset: HEAD_AT + 16, nibbles: 4, min: 4000, max: 30000, default: 7000, format: (v) => `${(v / 100).toFixed(2)} BPM`, parse: (t) => { const v = Math.round(parseFloat(t) * 100); return Number.isFinite(v) ? v : null; }, input: 'number', help: 'An incoming MIDI clock also changes it while Sync Src is AUTO' },
  ...PROJECT.blocks.filter((b) => b.key === 'section').flatMap(({ off, part: i }) => {
  const more = { section: 'sections', group: 'Sections', control: 'list' };
  return [
    { key: `s${i + 1}_title`, label: 'Name', ...more, readOnly: true, offset: off, size: 1, get: () => 0, set: () => {}, options: [[0, '']], default: 0, dynamic: (d) => ({ options: [[0, sectionName(d, off)]] }) },
    { key: `s${i + 1}_length`, label: 'Length', ...more, offset: off + 16, size: 1, options: Array.from({ length: 16 }, (_, m) => [m + 1, `${m + 1} measure${m ? 's' : ''}`]), default: 8 },
    ...TRACKS.map((t, k) => ({ key: `s${i + 1}_t${k + 1}`, label: t, ...more, offset: off + 18 + k, size: 1, options: clipNames, default: i,
      dynamic: (d) => { const v = d[off + 18 + k]; return v < 16 ? {} : { options: [...clipNames, [v, String(v)]] }; } })),
  ];
}), ...FX.params];
PROJECT.init = () => {
  const d = new Uint8Array(PROJECT.size);
  d.set(FX.init());
  for (const { key, off, part } of PROJECT.blocks) if (key === 'section') { setName(d.subarray(off, off + 16), `SECT ${part + 1}`); d[off + 16] = 8; d.fill(part, off + 18, off + 26); }
  setName(d.subarray(HEAD_AT, HEAD_AT + 16), 'New Song'); d.set([1, 11, 5, 8], HEAD_AT + 16);
  return d;
};
/** Its key marks it as settings, not a sound. */
const projectObject = {
  key: 'setup', page: 'Project', icon: '▤', label: 'Project', note: 'Changes go straight into the loaded project: save it on the MV-1 to keep them.',
  size: PROJECT.size, init: PROJECT.init, params: PROJECT.params, needs: 'sysex', cols: 3,
  sections: [{ key: 'sections', label: 'Sections' }, ...[1, 2, 3].map((n) => ({ key: `mfx${n}`, label: `MFX ${n}` })), { key: 'chorus', label: 'Chorus / delay' }, { key: 'reverb', label: 'Reverb' }, { key: 'master', label: 'Master' }],
  layout: [{ group: 'Project' }, { group: 'Sections', wide: true, rows: Array.from({ length: SECTIONS }, (_, i) => ({ label: String(i + 1), keys: [`s${i + 1}_title`, `s${i + 1}_length`, ...TRACKS.map((t, k) => `s${i + 1}_t${k + 1}`)] })) },
    ...[...new Set(FX.params.map((p) => p.group))].map((group) => ({ group }))],
  fetch: async (api) => {
    const d = new Uint8Array(PROJECT.size);
    d.set(await Z.read(api.g.client, api.ctx.deviceId, FX, FX_BASE));
    d.set(await Z.read(api.g.client, api.ctx.deviceId, SECT, SECTION_BASE), FX.size);
    d.set(await Z.read(api.g.client, api.ctx.deviceId, HEAD, at(0x10)), HEAD_AT);
    return d;
  },
  sendParam: (p, v, data, ctx) => { if (p.section === 'sections' && p.key !== 'tempo') forget('sections'); return Z.change(ctx.deviceId, PROJECT, FX_BASE, p, data); },
  receive: (raw, data) => { const d = Uint8Array.from(data); return Z.place(PROJECT, FX_BASE, raw, d) ? d : null; },
};

// ------------------------------------------------------------------ tracks: level, pan, EQ and MIDI channel
// The channel is a system setting, the rest belongs to the project; one page shows them together, and the MIDI channels
// page and the mixer use it. Addresses are absolute.
const TRACK_EQ = Z.effects(TRACKS.map((t, i) => ({ key: 'parteq', addr: at(0x10) + fxAt(0x10 + i) + 0x10 * 128, prefix: `eq${i + 1}_`, section: `t${i + 1}`, group: t })));
const TRK = (() => {
  const blocks = [{ key: 'channels', addr: 0x0b, off: 0, size: 8, part: null }];
  TRACKS.forEach((_, i) => blocks.push({ key: 'track', part: i, addr: at(0x10) + (8 + i) * 128, off: 8 + i * TRACK.size, size: TRACK.size }));
  const eqAt = 8 + TRACKS.length * TRACK.size;
  TRACK_EQ.blocks.forEach((b) => blocks.push({ ...b, off: eqAt + b.off }));
  const params = TRACKS.flatMap((t, i) => [...trackParams({ section: `t${i + 1}`, group: t, prefix: `t${i + 1}_`, channelAt: i, blockAt: 8 + i * TRACK.size, channel: i }),
    ...TRACK_EQ.params.filter((p) => p.section === `t${i + 1}`).map((p) => ({ ...p, offset: eqAt + p.offset, label: `EQ ${p.label}` }))]);
  const init = () => {
    const d = new Uint8Array(eqAt + TRACK_EQ.size);
    TRACKS.forEach((_, i) => { d[i] = i; d.set(TRACK.init(i), 8 + i * TRACK.size); });
    d.set(TRACK_EQ.init(), eqAt);
    return d;
  };
  return { kind: 'tracks', size: eqAt + TRACK_EQ.size, blocks, params, init, requests: [[0x0b, 8], [at(0x10) + 8 * 128, 16 * 128]] };
})();
const live = (L, base) => ({
  size: L.size, init: L.init, params: L.params, needs: 'sysex',
  fetch: (api) => Z.read(api.g.client, api.ctx.deviceId, L, base(api.ctx)),
  receive: (raw, data) => { const d = Uint8Array.from(data); return Z.place(L, base(), raw, d) ? d : null; },
  sendParam: (p, v, data, ctx) => Z.change(ctx.deviceId, L, base(ctx), p, data),
});
const tracksObject = {
  ...live(TRK, () => 0), key: 'global', page: 'Tracks', icon: '☰', label: 'Tracks', cols: 3,
  note: 'Level, pan, EQ and the MIDI switches belong to the loaded project: save it on the MV-1 to keep a change. The MIDI channels are system settings.',
  multi: {
    label: 'Tracks', count: TRACKS.length, section: (i) => `t${i + 1}`, partLabel: (i) => TRACKS[i],
    columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Level', params: ['Track Level'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'TxUSB MIDI', params: ['TxUSB MIDI'] }, { label: 'Mute', params: ['Mute'], role: 'mute' }],
    note: 'Notes on a track\'s channel play the clip selected on it. The channels are system settings: they apply to every project.',
  },
};
const systemObject = { ...live(SYSTEM, () => 0), key: 'system', page: 'System MIDI', icon: '⚙', label: 'System MIDI', cols: 2, note: 'The MIDI list of the MV-1\'s SYSTEM screen. The tracks\' channels are on the MIDI channels page; the device ID is set on the MV-1.' };

// ------------------------------------------------------------------ clips: settings page, and the phrases as patterns
const clipBase = (track, i) => CLIP.base + (track * PER + i) * CLIP.step;
const clipKey = (track, i) => `clip${track}:${i}`, kitKey = (key) => `kit${key}`;
const clipName = (track, i) => `${TRACKS[track]} clip ${two(i + 1)}`;
const clipTarget = { track: 0, i: 0 };
const clipAddr = () => clipBase(clipTarget.track, clipTarget.i);
const sendList = (api, msgs) => { const c = api.g.client; return Promise.all(msgs.map((m) => c.send(Uint8Array.from(m)))); };
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const left = (list) => list.filter((x) => x.label).map((x) => `${x.label} ${x.value}`).join(', ');
/** Send a whole clip's settings, read them back and say what the unit holds otherwise. */
async function sendSettings(api) {
  const { ctx, g } = api;
  const base = clipAddr(); const name = clipName(clipTarget.track, clipTarget.i);
  const data = Uint8Array.from(api.data);
  const now = await Z.read(g.client, ctx.deviceId, C.SETTINGS, base);
  if (now[C.TYPE] !== data[C.TYPE]) throw new Error(`${name} has another track type than these settings. Nothing was sent.`);
  const minus = C.unsendable(data).filter((x) => now[x.offset] !== data[x.offset]);
  const held = C.NAME.get(now).trim();
  if (!(await api.confirm('Send settings', `Replace the settings of ${name}${held ? ` ("${held}")` : ''}?${left(minus) ? ` The MV-1 takes no negative values over MIDI: set ${left(minus)} on the MV-1 (CLIP SETTING).` : ''}`, 'Send'))) return;
  forget(clipKey(clipTarget.track, clipTarget.i));
  await sendList(api, C.settingsMessages(MODEL, ctx.deviceId, base, data));
  await wait(150);
  const got = await Z.read(g.client, ctx.deviceId, C.SETTINGS, base);
  const skip = new Set(minus.map((x) => x.offset));
  const bad = C.SETTINGS.params.filter((p) => !skip.has(p.offset) && readParam(got, p) !== readParam(data, p)).map((p) => p.label);
  if (bad.length) throw new Error(`The MV-1 holds other values for: ${bad.join(', ')}.`);
  api.toast(left(minus) ? `Sent. Still to set on the MV-1: ${left(minus)}.` : 'Sent and read back', left(minus) ? 'warn' : 'good', left(minus) ? 9000 : 2000);
}
const clipObject = {
  ...live(C.SETTINGS, clipAddr), sendParam: (p, v, data, ctx) => { forget(clipKey(clipTarget.track, clipTarget.i)); return Z.change(ctx.deviceId, C.SETTINGS, clipAddr(), p, data); }, init: () => C.initSettings(clipTarget.track === 3 ? 1 : 0, clipTarget.track), key: 'utility', page: 'Clip settings', icon: '▤', label: 'Clip settings', cols: 3, autoLoad: false,
  sections: [{ key: 'clip', label: 'Clip' }, { key: 'tone', label: 'Tone offsets' }, { key: 'tune', label: 'Scale tune' }, { key: 'motion', label: 'Motion' }, { key: 'mutes', label: 'Note mutes' }],
  name: C.NAME.get, nameField: { length: 16, help: 'Printable ASCII', get: C.NAME.get, set: (d, s) => setName(d, s), send: (d, ctx) => { forget(clipKey(clipTarget.track, clipTarget.i)); return [Z.nameMessage(ctx.deviceId, clipAddr(), d)]; } },
  target: {
    label: 'Edit', title: 'A clip of the loaded project', value: () => `${clipTarget.track}:${clipTarget.i}`,
    options: () => TRACKS.slice(0, 7).flatMap((_, t) => Array.from({ length: 16 }, (__, i) => [`${t}:${i}`, clipName(t, i)])),
    set: (v) => { [clipTarget.track, clipTarget.i] = String(v).split(':').map(Number); },
  },
  note: 'Part of the loaded project: save it on the MV-1 to keep a change. Shuffle, Transpose and Pad Octave can only be set below 0 on the MV-1 itself.',
  actions: [{ label: 'Send to MV-1', title: 'Write all settings into the clip selected under Edit, then read them back', needs: 'sysex', run: sendSettings }],
  toSyx: (data, ctx) => C.SETTINGS.blocks.map((b) => dt1(MODEL, ctx?.deviceId ?? 0x10, intToAddr(clipAddr() + b.addr), Array.from(data.subarray(b.off, b.off + b.size)))),
  fromSyx: (msgs) => { const r = Z.fromSyx(C.SETTINGS, msgs, (a) => { const n = Math.floor((a - CLIP.base) / CLIP.step); return n >= 0 && n < CLIP.count && (a - CLIP.base) % CLIP.step < 3 * BB ? CLIP.base + n * CLIP.step : null; }); return r?.complete ? r.data : null; },
};

// ------------------------------------------------------------------ looper clips (INST1 and INST2)
const LOOP_TRACKS = [5, 6];
const LOOP = looperClip(Z, (n) => CLIP.base + n * CLIP.step, (n) => at(0x40) + n * BB);
const loopTarget = { track: 5, i: 0, read: new Set() }; // read: clips read as looper clips; only these are changed
const loopN = () => loopTarget.track * PER + loopTarget.i;
const looperObject = {
  key: 'master', page: 'Looper', icon: '↻', label: 'Looper', cols: 3, autoLoad: false, fetchOnOpen: false, needs: 'sysex', mainlib: false,
  size: LOOP.size, init: LOOP.init, params: LOOP.params, name: sampleName,
  sections: [{ key: 'looper', label: 'Looper' }, { key: 'mfx', label: 'MFX' }],
  target: {
    label: 'Edit', title: 'A looper clip of the loaded project', value: () => `${loopTarget.track}:${loopTarget.i}`,
    options: () => LOOP_TRACKS.flatMap((t) => Array.from({ length: 16 }, (_, i) => [`${t}:${i}`, clipName(t, i)])),
    set: (v) => { [loopTarget.track, loopTarget.i] = String(v).split(':').map(Number); },
  },
  note: () => (loopTarget.read.has(loopN()) ? 'Part of the loaded project: save it on the MV-1 to keep a change. Samples stay on the MV-1. Pitch Chrom can only be set below 0 there.'
    : 'Press Get first: changes are only sent to a clip read as a looper clip. Track Settings on the MV-1 make INST 1 or 2 a looper track.'),
  fetch: async (api) => {
    const n = loopN();
    const d = await Z.read(api.g.client, api.ctx.deviceId, LOOP.layout(n), 0);
    if (typeOf(d) !== LOOPER) { loopTarget.read.delete(n); throw new Error(`${TRACK_CLIP(n)} is not a looper clip with a sample. Nothing was changed.`); }
    loopTarget.read.add(n);
    return d;
  },
  sendParam: (p, v, data, ctx) => (loopTarget.read.has(loopN()) ? Z.change(ctx.deviceId, LOOP.layout(loopN()), 0, p, data) : null),
  receive: (raw, data) => { const d = Uint8Array.from(data); return Z.place(LOOP.layout(loopN()), 0, raw, d) ? d : null; },
};

const PLAY_TRACKS = TRACKS.slice(0, 7);
const channelOf = (api, t) => { const d = api?.data?.('global'); return d ? d[t] & 15 : t; };
const partOf = (t, i, ch = t) => ({ key: `t${t + 1}`, label: PLAY_TRACKS[t], channel: ch, kit: `${t}:${i}` });
const readMotion = (api, base, steps) => Z.read(api.client, api.ctx.deviceId, C.motionLayout(steps), base);
/** A clip's settings and phrase; motion: true reads the motion of its steps too. */
async function readClip(api, t, i, { motion = false } = {}) {
  const dev = api.ctx.deviceId; const base = clipBase(t, i);
  const settings = await Z.read(api.client, dev, C.SETTINGS, base);
  if (settings[C.TYPE] > 1 && settings[C.TYPE] !== 0x7f) throw new Error(`${clipName(t, i)} is a looper clip: it has no notes. The Looper page has its settings.`);
  const phrase = await Z.read(api.client, dev, C.PHRASE, base);
  return { settings, phrase, ...(motion ? { motion: await readMotion(api, base, C.stepLength(settings)) } : {}) };
}
const toPattern = (api, t, i, { settings, phrase, motion }) => ({ ...C.toPattern(settings, phrase, partOf(t, i, channelOf(api, t)), motion), transpose: readParam(settings, C.SETTINGS.byKey.get('transpose')) });

// What was read stays (groove/keep.js) until the unit has another project: its name and its settings but the tempo, which
// the page looks at when it opens and every few seconds while it is shown (193 bytes; nothing else tells it)
const keeps = new Set(), LOOK = 5000;
const forget = (key) => { for (const K of keeps) { K.drop(key); K.drop(`song${key}`); } };
const readHead = (api) => Z.read(api.client, api.ctx.deviceId, HEAD, at(0x10));
/** False: another project than at the last look; what was kept of the last one is gone. */
async function sameProject(api) {
  const K = keepOf(api.g); keeps.add(K);
  const now = (await readHead(api)).filter((_, i) => i < 16 || i > 19).join(), was = K.data.project;
  K.data.project = now;
  if (was === undefined || was === now) return true;
  K.clear();
  return false;
}
function watchProject(g, cb) {
  const K = keepOf(g), api = { g, client: g.client, ctx: g.ctx }, off = K.watch(cb);
  if (!K.timer) {
    let busy = false;
    K.timer = setInterval(async () => {
      if (busy || !g.connected || g.job || g.client.hold || !g.can?.('sysex') || globalThis.document?.hidden) return;
      busy = true;
      try { if (!(await sameProject(api))) K.changed(); } catch { /* no answer: the next look tells */ } finally { busy = false; }
    }, LOOK);
    K.timer.unref?.();
  }
  return () => { off(); if (!K.watched) { clearInterval(K.timer); K.timer = null; } };
}
const lookAtProject = async (api) => { await sameProject(api); return null; };

/** Write a phrase and its motion: the unit's clip is read first, only the steps that differ are sent, then all is read back. */
async function writePhrase(api, t, i, pattern) {
  const dev = api.ctx.deviceId; const base = clipBase(t, i); const name = clipName(t, i);
  const { settings, phrase } = await readClip(api, t, i);
  const length = Math.round(pattern.length / C.TICKS);
  const L = C.motionLayout(length);
  const held = await readMotion(api, base, length);
  const known = pattern.phrase ?? C.emptyPhrase();
  const knownMotion = pattern.motion ?? { steps: length, data: C.emptyMotion(length) };
  if ((C.changedSteps(known, phrase).length || C.changedMotion(held, L, knownMotion.data, C.motionLayout(knownMotion.steps)).length) && !(await api.confirm('Send clip', pattern.phrase ? `${name} was changed on the MV-1 since it was read here. Replace its notes and motion?` : `${name} already has notes or motion. Replace them?`, 'Replace'))) throw new Error('Nothing was sent.');
  const report = [];
  const next = C.eventsToPhrase(pattern.events, length, phrase, report);
  const steps = C.changedSteps(next, phrase);
  const move = C.eventsToMotion(pattern.events, length);
  if (move.some((b) => b !== 15) && !C.motionOn(settings)) report.push('Motion is OFF for this clip: Clip settings, Motion switches it on.');
  const out = [...steps.map((s) => C.stepMessage(MODEL, dev, base, next, s)), ...C.changedMotion(move, L, held).map((b) => C.blockMessage(MODEL, dev, base, move, b))];
  if (length !== C.stepLength(settings)) out.push(dt1(MODEL, dev, intToAddr(base + C.LENGTH_AT.addr), [length >> 4, length & 15]));
  if (out.length) {
    await Promise.all(out.map((m) => api.client.send(Uint8Array.from(m))));
    await wait(150);
    const got = await readClip(api, t, i);
    if (C.changedMotion(move, L, await readMotion(api, base, length)).length) throw new Error('The MV-1 did not take the motion as sent. Read the clip again to see what it holds.');
    const bad = C.changedSteps(next, got.phrase);
    if (bad.length || C.stepLength(got.settings) !== length) throw new Error(`The MV-1 did not take ${bad.length ? `step${bad.length > 1 ? 's' : ''} ${bad.slice(0, 8).map((x) => x + 1).join(', ')}${bad.length > 8 ? '...' : ''}` : 'the length'} as sent. Read the clip again to see what it holds.`);
  }
  pattern.phrase = next; // what the unit holds now
  pattern.motion = { steps: length, data: move };
  return report;
}
// ------------------------------------------------------------------ the song
const SONG_AT = at(0x70) + 0x11 * 128;
let sectionNames = []; // as read with the song
const songRead = (api) => SG.readSteps((L) => Z.read(api.client, api.ctx.deviceId, L, SONG_AT));
async function readSong(api, _i, { auto = false } = {}) {
  const K = keepOf(api.g);
  if (!auto) K.data.since = Date.now(); // (Read again: the clips it plays are read again too)
  const head = await readHead(api);
  const steps = await songRead(api);
  const s = K.set('sections', await Z.read(api.client, api.ctx.deviceId, SECT, SECTION_BASE));
  sectionNames = Array.from({ length: SECTIONS }, (_, i) => sectionName(s, i * SECTION_SIZE));
  return { name: nameOf(head), loop: 0, steps, tempo: head.subarray(16, 20).reduce((v, b) => v * 16 + b, 0) / 100 };
}
/** The unit's song is read first, only positions that differ are sent, then it is read back. */
async function writeSong(api, _i, song) {
  const held = await songRead(api);
  const out = SG.songChanges(song.steps, held);
  if (!out.length) return;
  const more = SG.added(song.steps, held);
  if (more && !(await api.confirm('Send song', more, 'Send'))) throw new Error('Nothing was sent.');
  for (const [i, bytes] of out) await api.client.send(Uint8Array.from(dt1(MODEL, api.ctx.deviceId, intToAddr(SONG_AT + i * 128), bytes)));
  await wait(150);
  if (!SG.sameSteps(await songRead(api), song.steps)) throw new Error('The MV-1 holds another song than sent. Press Get to see it.');
}
/** Section n as one pattern, of the clips kept and the ones read now. held: only what is kept (else null). */
async function readSection(api, n) {
  if (!(n >= 0 && n < SECTIONS) || !api.g.connected) return null;
  const K = keepOf(api.g), since = K.data.since ?? 0;
  const s = K.get('sections') ?? K.set('sections', await Z.read(api.client, api.ctx.deviceId, SECT, SECTION_BASE));
  const o = n * SECTION_SIZE, clips = [];
  for (let t = 0; t < PLAY_TRACKS.length; t++) {
    const i = s[o + 18 + t]; if (i > 15) { clips.push(null); continue; }
    const have = [clipKey(t, i), `song${clipKey(t, i)}`].find((k) => K.items.get(k)?.at >= since);
    let p = have ? K.get(have) : null;
    if (!p) {
      // (without its motion: the song plays notes)
      const c = await readClip(api, t, i).catch((err) => { if (/looper/.test(err.message)) return null; throw err; });
      p = K.set(`song${clipKey(t, i)}`, c ? toPattern(api, t, i, c) : { looper: true });
    }
    clips.push(p.looper ? null : { pattern: p, transpose: p.transpose ?? 0 });
  }
  return SG.sectionPattern(sectionName(s, o), s[o + 16], clips);
}
const songSection = (api, n, { held = false } = {}) => (held ? null : readSection(api, n));
/** A controller, channel pressure or bend message as a value of one of the part's motion lanes, or null. */
function laneOf(part, b) {
  const kind = b[0] & 0xf0;
  if (kind === 0xe0) return { ctl: 'bend', value: b[1] + b[2] * 128 - 8192 };
  const lane = (part?.lanes ?? []).find((l) => (kind === 0xb0 ? l.cc === b[1] : kind === 0xd0 && l.pressure));
  return lane ? { ctl: lane.key, value: kind === 0xb0 ? b[2] : b[1] } : null;
}
const sectionLabels = () => Array.from({ length: SECTIONS }, (_, i) => [i, `${two(i + 1)} ${sectionNames[i] ?? 'Section'}`.trim()]);
const groove = {
  pages: ['pattern', 'song', 'mixer'], labels: { pattern: 'Clips' }, ppq: 400,
  parts: PLAY_TRACKS.map((_, t) => ({ ...partOf(t, 0), kind: 'melodic' })),
  patterns: keepReads({
    label: 'Clip', banks: PLAY_TRACKS.map((t, i) => [i, t]), count: 16, slotLabel: (b, i) => `${PLAY_TRACKS[b]} clip ${two(i + 1)}`,
    read: async (api, t, i) => toPattern(api, t, i, await readClip(api, t, i, { motion: true })), current: lookAtProject, watch: watchProject,
    // "MV-1 plays": the clip shown goes on its track (program change n = clip n + 1; no section or track in memory changes, docs 17)
    play: async (api, t, i, { start = false, playing = false } = {}) => {
      if (!start && !playing) return true;
      // the track's type now (track block, 03h; 2 = looper): on a looper track nothing is sent
      if ((await Z.read(api.client, api.ctx.deviceId, TRACK_TYPE, at(0x10) + (8 + t) * 128))[3] === 2) { api.toast?.(`${PLAY_TRACKS[t]} is a looper track: choose its clip on the MV-1.`, 'info', 5000); return true; }
      api.send([0xc0 | channelOf(api, t), i]); return true;
    },
    write: writePhrase, writable: () => true,
    empty: (t, i) => ({ ...C.toPattern(C.initSettings(t === 3 ? 1 : 0, t), C.emptyPhrase(), { ...partOf(t, i), kit: undefined }), phrase: undefined }),
    grids: [[C.TICKS, 'Step']], lengthTicks: true, lengths: Array.from({ length: C.STEPS }, (_, s) => [(s + 1) * C.TICKS, `${s + 1} step${s ? 's' : ''}`]),
    limits: { grid: 1, velocity: [1, 127] }, noteFields: C.NOTE_FIELDS,
    note: 'The notes and motion of one clip of the loaded project. Get reads it, Send writes the steps that changed and reads them back. Save the project on the MV-1 to keep them.',
  }, { key: clipKey }),
  songs: keepReads({
    label: 'Song', count: 1, slotLabel: () => 'Song', read: readSong, write: writeSong, maxSteps: SG.POSITIONS, repeats: null,
    patternChoices: sectionLabels, pattern: songSection, stepPattern: SG.stepPattern, tempo: (_api, _i, s) => s.tempo ?? null,
    columns: [{ key: 'key', label: 'Key', options: Array.from({ length: 13 }, (_, k) => [k, k ? `+${k}` : '0']) }],
    slotNote: () => ({ text: 'Positions can be added and changed here. Emptying one, or a key below 0, has to be done on the MV-1.', title: 'The MV-1 takes no negative values over MIDI, and an empty position is stored as one' }),
    note: 'The sections in the order they play, each with a key shift for its tones. Playing it from the editor follows the notes and Transpose, not Mode, Shuffle, SUB and MTE. Save the project on the MV-1 to keep changes.',
    current: lookAtProject, watch: watchProject,
  }, { key: () => 'song' }),
  kits: async (key, api) => {
    if (!key || !api.g.connected) return null;
    const [t, i] = key.split(':').map(Number);
    const K = keepOf(api.g); if (K.get(kitKey(key))) return K.get(kitKey(key));
    const d = await Z.read(api.client, api.ctx.deviceId, Z.kit, slotAddress('kit', t + 1, i));
    return K.set(kitKey(key), { key, label: nameOf(d), map: V.kitNotes(d).map(({ note, label }) => ({ note, sound: label, label })) });
  },
  mixer: 'global',
  // the track's Mute (track block, 0D: 0 = muted), at once. The page has one clip, so no Solo
  live: {
    title: 'While the MV-1 plays: the mute of the track on the MV-1, at once', solo: () => [],
    mute: (key, on, ctx) => [dt1(MODEL, ctx.deviceId, intToAddr(at(0x10) + (7 + Number(key.slice(1))) * 128 + 0x0d), [on ? 0 : 1])],
  },
  motion: { controls: (_pattern, part) => part?.lanes ?? [] },
  ctlLabel: (k) => (k === 'bend' ? 'Pitch Bend' : String(k).replace('lane', 'Lane ')), ctlRange: (k) => (k === 'bend' ? { min: -8192, max: 8191 } : { min: 0, max: 127 }),
  transport: { start: () => [0xfa], stop: () => [0xfc], clock: 'none', tempo: { min: 40, max: 300, step: 0.1 }, unitNote: 'MV-1 plays: the section chosen on the MV-1, with the clip shown here on its track (needs Rx PC on). The clip of a looper track is chosen on the MV-1.', note: 'Starts and stops the MV-1\'s own sequencer. While Sync Src is AUTO, a MIDI clock coming in, or quick starts and stops after one, can change the project\'s tempo: the Project page sets it.' },
  preview: { label: 'Editor plays', unitLabel: 'MV-1 plays', channel: (part) => part.channel, note: 'Plays the notes shown on the track\'s MIDI channel, with the sound of the clip selected on that track. Motion is left out: it would change the clip\'s settings.' },
  record: { live: { ctl: laneOf, note: 'Notes, pitch bend and the controllers of the clip\'s motion lanes go into the clip.' }, trRec: true, tracker: true },
};

// ------------------------------------------------------------------ complete dump: whole areas, counted byte by byte
const CLIP_BYTES = 64 + 532 + 196 + 128 * 128 + 128 * 128 + 128 * 32 + 9;
const STEP = (label, base, span, bytes, sizes, seconds, more = {}) => ({ label, base, span, total: bytes, sizes, seconds, ...more });
const whole = [[0, 8192]];
const AREAS = [
  STEP('System', 0, BB, 70, [[0, 70]], 1),
  STEP('Project settings and effects', at(0x10), BB, 3234, whole, 2),
  STEP('Sections and song', at(0x70), 3 * BB, 4909, whole, 12),
  ...Array.from({ length: USER }, (_, i) => STEP(`User tone ${two(i + 1)}`, slotAddress('tone', 0, i), 2 * BB, Z.tone.size, whole, 1, { entry: 'User tones', group: 'User tones' })),
  ...Array.from({ length: USER }, (_, i) => STEP(`User drum kit ${two(i + 1)}`, slotAddress('kit', 0, i), 3 * BB, Z.kit.size, whole, 5, { entry: 'User drum kits', group: 'User drum kits' })),
  ...TRACKS.flatMap((t, k) => Array.from({ length: PER }, (_, i) => [k * PER + i, `${t} ${i < 16 ? two(i + 1) : 'extra'}`])).flatMap(([n, l]) => [
    STEP(`Clip ${l}`, CLIP.base + n * CLIP.step, CLIP.step, CLIP_BYTES, [[0, 64], [BB, 1024], [2 * BB, 512], [3 * BB, 8192], [3 * BB + 8192, 8192], [4 * BB, 8192], [4 * BB + 8192, 8192], [5 * BB, 8192]], 3, { entry: 'Clips', group: 'Clips', optional: 'Clips' }),
    STEP(`Clip tone ${l}`, KIND.tone.clip + n * 2 * BB, 2 * BB, Z.tone.size, whole, 1, { entry: 'Clip tones', group: 'Clip tones', optional: 'Clip tones' }),
    STEP(`Clip drum kit ${l}`, KIND.kit.clip + n * 3 * BB, 3 * BB, Z.kit.size, whole, 5, { entry: 'Clip drum kits', group: 'Clip drum kits', optional: 'Clip drum kits' }),
    STEP(`Looper ${l}`, at(0x40) + n * BB, BB, 204, [[0, 204]], 1, { entry: 'Looper settings', group: 'Looper settings', optional: 'Looper settings' }),
  ]),
];
const inArea = (s, raw) => { const p = parseDt1(raw, MODEL); if (!p?.ok) return null; const a = addrToInt(p.addr); return a >= s.base && a < s.base + s.span ? [a, p.data.length] : null; };
const counts = new WeakMap(); // a list of replies -> how far it is counted: replies come one by one
/** The data bytes that arrived for a step, each address once. */
function covered(s, got) {
  let c = counts.get(got);
  if (!c || c.n > got.length) counts.set(got, c = { n: 0, bytes: 0, seen: new Set() });
  for (; c.n < got.length; c.n++) { const x = inArea(s, got[c.n]); if (x && !c.seen.has(x[0])) { c.seen.add(x[0]); c.bytes += x[1]; } }
  return c.bytes;
}
const requestsOf = (s, dev) => s.sizes.map(([o, n]) => rq1(MODEL, dev, intToAddr(s.base + o), n));
const requests = AREAS.map((s) => ({
  label: s.label, seconds: s.seconds, ...(s.entry ? { entry: s.entry, group: s.group } : {}), ...(s.optional ? { optional: s.optional } : {}),
  bytes: (ctx) => requestsOf(s, ctx.deviceId), accept: (raw) => !!inArea(s, raw), expect: (got) => covered(s, got) >= s.total, timeout: 4000, quiet: 1000, retry: 2, area: s,
}));
/** Areas with a reply lost or damaged are read again before the dump is saved; what stays incomplete is said. */
async function repairDump({ ctx, client, results }) {
  const bad = [];
  for (const r of results) {
    const s = r.step?.area;
    if (!s || !r.count) continue;
    for (let t = 0; t < 3 && covered(s, r.messages) < s.total; t++) {
      const all = new Map();
      const keep = (raw) => { const x = inArea(s, raw); if (x && !(all.has(x[0]) && inArea(s, all.get(x[0]))[1] >= x[1])) all.set(x[0], Uint8Array.from(raw)); };
      r.messages.forEach(keep);
      for (const q of requestsOf(s, ctx.deviceId)) {
        try { await client.request(Uint8Array.from(q), { collect: (m, raw) => { const b = raw ?? m.raw; if (!inArea(s, b)) return false; keep(b); return true; }, complete: () => covered(s, [...all.values()]) >= s.total, quiet: 400, resolveOnQuiet: true, timeout: 4000 }); } catch (err) { if (err.cancelled) throw err; }
      }
      r.messages = [...all].sort((a, b) => a[0] - b[0]).map(([, m]) => m);
      r.count = r.messages.length;
    }
    if (covered(s, r.messages) < s.total) bad.push(r.label);
  }
  if (bad.length) throw new Error(`Incomplete after 3 more tries: ${bad.join(', ')}.`);
}

// ------------------------------------------------------------------ files
const recognise = (raw) => !!parseDt1(raw, MODEL)?.ok;
const TRACK_CLIP = (n) => `${TRACKS[Math.floor(n / PER)]} clip ${n % PER < 16 ? two((n % PER) + 1) : 'extra'}`;
function areaOf(a) {
  const o = owner(a);
  if (o) return { key: `${o.kind}${o.bank}:${o.i}`, label: o.bank === 0 ? slotName(o.kind, 0, o.i) : `${o.kind === 'tone' ? 'Tone' : 'Drum kit'} of ${TRACK_CLIP((o.bank - 1) * PER + o.i)}`, object: o.kind, owner: o };
  const c = Math.floor((a - CLIP.base) / CLIP.step);
  if (c >= 0 && c < CLIP.count) return { key: `clip${c}`, label: TRACK_CLIP(c) };
  const l = Math.floor((a - at(0x40)) / BB);
  if (l >= 0 && l < CLIP.count) return { key: `loop${l}`, label: `Looper settings of ${TRACK_CLIP(l)}` };
  if (a < BB) return { key: 'system', label: 'System' };
  if (a >= at(0x10) && a < at(0x11)) return { key: 'project', label: 'Project settings and effects' };
  if (a >= at(0x70) && a < at(0x70, 3)) return { key: 'song', label: 'Sections and song' };
  return { key: 'other', label: 'Other data' };
}
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    const p = parseDt1(m, MODEL);
    if (!p?.ok) continue;
    const x = areaOf(addrToInt(p.addr));
    if (!items.has(x.key)) items.set(x.key, { ...x, name: '', msgs: [] });
    items.get(x.key).msgs.push(m);
  }
  return [...items.values()].map(({ owner: o, ...it }) => {
    if (!o) return { ...it, object: null };
    const r = Z.fromSyx(Z[o.kind], it.msgs, (a) => (owner(a)?.base === o.base ? o.base : null));
    // a sound with bytes missing stays plain data: it cannot be opened or stored
    return r?.complete ? { ...it, name: nameOf(r.data), data: r.data } : { ...it, object: null, label: `${it.label} (incomplete)` };
  });
}
/** Sending a dump back: only areas whose restore was proven on the unit (tones, drum kits, tracks, effects, sections 1-16). */
function skipOnSend(raw) {
  const p = parseDt1(raw, MODEL);
  if (!p) return null;
  const a = addrToInt(p.addr);
  if (owner(a) || (a >= at(0x70) && a < at(0x70) + 16 * 128)) return null;
  const p1 = (a - at(0x10)) >> 7;
  if (a >= at(0x10) && ((p1 >= 0x08 && p1 < 0x20) || p1 === 0x31 || p1 === 0x32)) return null;
  return 'clips, looper, song, vocal, project name and system data (a dump cannot put them back whole; clips are sent from the Clips pages)';
}
const describe = (raw) => {
  const p = parseDt1(raw, MODEL);
  if (p) return `MV-1: ${areaOf(addrToInt(p.addr)).label}, ${p.data.length} bytes${p.ok ? '' : ' (wrong checksum)'}`;
  return raw[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((x, i) => raw[3 + i] === x) && raw[7] === 0x11 ? `MV-1: data request, ${areaOf(addrToInt(Array.from(raw.slice(8, 12)))).label}` : null;
};
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((x, i) => raw[3 + i] === x);

// ------------------------------------------------------------------ connections
/**
 * Checked on the unit (OS 1.82): it takes requests and data on USB and on MIDI IN (whole sounds back to back too), but
 * its answers to data requests come out of USB only, wherever they were asked. So the USB port as input is what counts.
 */
function link({ input, output } = {}) {
  const usb = (n) => /^MV-1\b/i.test(String(n || ''));
  const name = String(output || input || '');
  if (usb(input || output)) return usb(name) ? { key: 'usb', label: 'USB (MV-1)', short: 'USB', can: ['sysex', 'notes', 'cc'], note: 'Reads and writes, notes and controllers.' }
    : { key: 'din', label: `MIDI (${name}), answers over USB`, short: 'DIN + USB', can: ['sysex', 'notes', 'cc'], note: 'Sends to MIDI IN; the answers come back over USB.' };
  return { key: 'din', label: `MIDI (${name || 'DIN'})`, short: 'DIN', can: ['notes', 'cc'], note: 'Notes and controllers. The MV-1 answers data requests over USB only, so sounds cannot be read here and this editor does not write them unread.' };
}

// ------------------------------------------------------------------ simulator
function simulate() {
  const S = zencoreSim(Z, { identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x41, 0x6f, 3, 0, 0, 0, 1, 0, 0, 0xf7] });
  const drums = ['TR-909 Kick 1aP', 'TR-909 Snr 1a P', 'TR-909 Clap 1 PS', 'TR-909 ClHH 1', 'TR-909 OpHH'].map(instByName);
  for (let n = 0; n < USER; n++) { S.addObject(Z.tone, slotAddress('tone', 0, n), Z.tone.init()); S.addObject(Z.kit, slotAddress('kit', 0, n), Z.kit.init()); }
  for (let b = 0; b < TRACKS.length; b++) for (let i = 0; i < PER; i++) {
    const tone = setName(Z.tone.init(), b < 7 && i < 16 ? `${TRACKS[b]} tone ${two(i + 1)}` : '');
    const kit = setName(Z.kit.init(), b === 3 ? `Demo Kit ${two(i + 1)}` : '');
    if (b === 4 && i === 0) { // one demo tone with a step LFO and an effect of many settings
      const put = (key, v) => writeParam(tone, Z.tone.byKey.get(key), v);
      put('p1_l1_waveform', 10); put('p1_l1_step_size', 15); put('p1_l1_tvf_depth', 40); put('mfx_type', 77);
      for (let n = 1; n <= 16; n++) put(`p1_l1_step${n}`, [72, 0, 36, -24, 60, -72, 12, 0][n % 8]);
    }
    if (b === 3) [36, 38, 39, 42, 46].forEach((note, k) => { if (drums[k] !== null) Z.kit.byKey.get(`k${note}_inst`).set(kit, drums[k]); });
    S.addObject(Z.tone, slotAddress('tone', b + 1, i), tone);
    S.addObject(Z.kit, slotAddress('kit', b + 1, i), kit);
  }
  S.addObject(PROJECT, FX_BASE, PROJECT.init());
  { const L = SG.songLayout(0, SG.POSITIONS); const d = new Uint8Array(L.size); for (let i = 0; i < SG.POSITIONS; i++) d[2 * i] = i < 4 ? [0, 1, 0, 2][i] : SG.EMPTY; S.addObject(L, SONG_AT, d); }
  S.addObject(SYSTEM, 0, SYSTEM.init());
  S.addObject({ blocks: TRK.blocks.slice(1) }, 0, TRK.init());
  for (let t = 0; t < TRACKS.length; t++) for (let i = 0; i < 16; i++) {
    const d = setName(C.initSettings(t === 7 ? 0x7f : t === 3 ? 1 : 0, t), i === 0 && t < 7 ? `${TRACKS[t]} demo` : '');
    S.addObject(C.SETTINGS, clipBase(t, i), d);
    const events = i || t > 6 ? [] : t === 3 ? [0, 4, 8, 12].flatMap((s) => [{ tick: s * 100, note: 36, vel: 110, gate: 50 }, { tick: s * 100 + 200, note: 42, vel: 80, gate: 40 }])
      : t === 4 ? [0, 3, 6, 8, 11, 14].map((s, k) => ({ tick: s * 100, note: [36, 36, 39, 36, 43, 41][k], vel: 100, gate: k === 3 ? 250 : 80 })) : [0, 8].map((s) => ({ tick: s * 100, note: 60, vel: 100, gate: 100 }));
    S.addObject(C.PHRASE, clipBase(t, i), C.eventsToPhrase(events, 16, C.emptyPhrase()));
  }
  // every clip has a looper block; INST2 16 is a looper clip with a sample
  for (const t of LOOP_TRACKS) for (let i = 0; i < 16; i++) {
    const n = t * PER + i, d = LOOP.init(), L = LOOP.layout(n), sample = t === 6 && i === 15;
    if (sample) { setName(d, 'Demo loop'); d[0x10] = 1; d.set([2, 0, 8, 13], 0x1a); }
    for (const b of L.blocks.slice(0, 2)) S.add(b.addr, d.subarray(b.off, b.off + b.size));
    if (!sample) continue;
    const s = setName(C.initSettings(0x7f, 6), ''); s[C.TYPE] = LOOPER;
    for (const b of L.blocks.filter((x) => /^ctrl/.test(x.key))) s.set(d.subarray(b.off, b.off + b.size), C.SETTINGS.byKey.get(b.key).offset);
    S.addObject(C.SETTINGS, CLIP.base + n * CLIP.step, s);
  }
  // the motion of a clip is added when it is first asked for: 256 blocks a clip
  const L = C.motionLayout(C.STEPS); const have = new Set(); const answer = S.handle;
  S.handle = (m) => {
    const a = isOwn(m) ? addrToInt(Array.from(m.slice(8, 12))) - CLIP.base : -1;
    const n = Math.floor(a / CLIP.step), track = Math.floor(n / PER);
    if (a >= 0 && n < CLIP.count && n % PER < 16 && a % CLIP.step >= 4 * BB && a % CLIP.step < 6 * BB && !have.has(n)) {
      have.add(n);
      const demo = track === 5 && n % PER === 0 ? Array.from({ length: 16 }, (_, s) => ({ tick: s * 100, ctl: 'lane1', value: 20 + 6 * s })) : [];
      S.addObject(L, CLIP.base + n * CLIP.step, C.eventsToMotion(demo, C.STEPS));
    }
    return answer(m);
  };
  return S;
}

export default {
  coverage: 'Edits the MV-1\'s ZEN-Core tones and drum kits (the loaded project\'s clips, 64 user tones, 64 user drum kits), the project (clips, sections, song order, tempo, tracks, effects), looper clips and the system\'s MIDI settings. Samples on the SD card: listen, edit, convert, copy. Vocal data is only in complete dumps.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 30,
  speedTest: { only: true, read: { dump: 'tone' } }, // requests only: a write would change the project or the user memory
  describe, recognise, isOwn, isRequest: (raw) => isOwn(raw) && raw[7] === 0x11,
  link, linkNeeds: { sysex: 'the USB port MV-1 as input' },
  simulate, requests, fullDump: requests.map((r) => r.label), afterFullDump: repairDump, libraryItems, skipOnSend, readFile: F.readFile,
  pages: [zencoreBanksPage({ Z, F, object: 'tone', model: 'MV-1', places: { read: (api, bank, i) => Z.read(api.g.client, api.ctx.deviceId, Z.tone, slotAddress('tone', bank, i)) } }), mv1SamplesPage],
  objects: [
    tonePage(soundObject('tone', 1, { key: 'tone', page: 'Tone', icon: '◆', label: 'Tone', autoLoad: true })),
    soundObject('kit', 4, { key: 'kit', page: 'Drum kit', icon: '▦', label: 'Drum kit' }),
    clipObject, looperObject, tracksObject, projectObject, systemObject,
  ],
  groove,
};

export const _test = { F, LOOP, loopTarget, Z, TR, V, MODEL, AREAS, requests, slotAddress, owner, covered, repairDump, instName, skipOnSend, link, C, TRK, SYSTEM, SYSTEM_START, groove, clipBase, clipTarget, FX, FX_BASE };
