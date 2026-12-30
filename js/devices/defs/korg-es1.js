// Korg ES-1 (Electribe S, 2000) and ES-1 mkII: a sampling groovebox with 128 patterns of 11 parts and 16 songs. From the
// units' own programs (1.04 and mkII 1.00), run in an emulator (tools/korg/es1); both speak the same messages.
// docs/devices/korg-es1.md. korg-es1-data.js: messages and bytes; korg-es1-card.js, -codec.js: the samples, which travel
// only on a SmartMedia card; korg-es1-pages.js: the pages Song events and Samples.
//
// How a pattern is stored: it goes to the unit as the pattern being edited (40), then "write into nnn" (11). That works
// with Protect on. A pattern is read by selecting it (program change) and asking for the pattern being edited (10). The
// unit takes program changes only in Pattern mode and says nothing otherwise: readPattern() finds that out.
import { toast } from '../../core/ui/dom.js';
import * as D from './korg-es1-data.js';
import { patternToCommon, patternFromCommon, native } from './korg-es1-translate.js';
import { es1Sim } from './korg-es1-sim.js';
import { choosePattern, hinted } from '../generic/groove/keep.js';

const { M, upTo, fnOf, is, PATTERNS, SONGS, AT } = D;
const WRITTEN = 0x21, NOT_WRITTEN = 0x22, TAKEN = 0x23, REFUSED = 0x24, WRONG = 0x26, BAD = [NOT_WRITTEN, REFUSED, WRONG];
const DUMPS = [0x40, 0x4c, 0x58, 0x57, 0x51];
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const slotOf = (bank, i) => bank * 64 + i;

// ------------------------------------------------------------------ what the editor holds of a unit
const states = new WeakMap(), nowhere = {};
/** x: the device or its ctx. patterns: number -> bytes as read; songs: all 16 as read; edits, songEdits: changed here, not sent. */
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? nowhere;
  if (!states.has(key)) states.set(key, { patterns: new Map(), songs: null, edits: new Map(), songEdits: new Map(), at: 0, told: 0 });
  return states.get(key);
}
export const patternAt = (st, i) => st.edits.get(i) ?? st.patterns.get(i) ?? null;
export const songAt = (st, i) => st.songEdits.get(i) ?? st.songs?.[i] ?? null;
const keepEdit = (map, i, d, was) => { if (same(d, was)) map.delete(i); else map.set(i, d); };
export const keepSong = (st, i, d) => keepEdit(st.songEdits, i, d, st.songs?.[i]);
const muted = upTo(D.PARTS).map(() => 0); // no request gives them: as set here, or heard from the unit

// ------------------------------------------------------------------ reading and writing
const clientOf = (api) => api.g?.client ?? api.client;
const REFUSED_TEXT = 'The ES-1 refused. Stop it, and for all patterns or all songs set Protect to Off.';
/** One message and the unit's answer. */
async function ask(api, bytes, want, timeout = 4000, opts = {}) {
  let r;
  try { r = await clientOf(api).request(bytes, { match: (_m, raw) => is(want, ...BAD)(raw), timeout, ...opts }); } catch (err) {
    if (/No reply/.test(err?.message ?? '')) throw new Error('The ES-1 did not answer. Check its MIDI channel (Global mode) and both MIDI cables.');
    throw err;
  }
  if (r?.superseded) return null;
  const raw = Uint8Array.from(r.raw ?? r), fn = fnOf(raw);
  if (fn === want) return raw;
  throw new Error(fn === REFUSED ? REFUSED_TEXT : fn === NOT_WRITTEN ? 'The ES-1 did not write it.' : 'The ES-1 did not understand the message.');
}
const read = async (api, bytes, want, timeout) => { const d = D.dump(await ask(api, bytes, want, timeout)); if (!d) throw new Error('The answer of the ES-1 was damaged. Read it again.'); return d; };
const readEdit = (api) => read(api, M.askPattern(api.ctx), 0x40);
const sendEdit = (api, d) => ask(api, M.pattern(api.ctx, d), TAKEN);
const select = (api, i) => clientOf(api).send(M.select(api.ctx, i));
const all = (data, size) => upTo(data.length / size).map((i) => data.slice(i * size, (i + 1) * size));
const readAllPatterns = async (api) => all(await read(api, M.askPatterns(api.ctx), 0x4c, 110000), D.PATTERN);
const readSongs = async (api) => { const list = D.songsOf(await read(api, M.askSongs(api.ctx), 0x57, 30000)); stateOf(api.g).songs = list; return list; };

/** Pattern i: selected on the unit, then read. A changed pattern that was not written there is lost, as at its dial. */
export async function readPattern(api, i) {
  const st = stateOf(api.g), before = await readEdit(api), go = async () => { await select(api, i ^ 1); await select(api, i); return readEdit(api); };
  let d = await go();
  if (same(d, before)) {
    // the same pattern again, or the unit took no program change: mark the pattern being edited and look once more
    const mark = Uint8Array.from(before); mark[1] ^= 0x80;
    await sendEdit(api, mark);
    d = await go();
    if (same(d, mark)) { await sendEdit(api, before); throw new Error('The ES-1 selects a pattern only in Pattern mode. Press its Pattern key, then read again.'); }
  }
  st.patterns.set(i, d);
  return d;
}
async function readAll(api) {
  live(api);
  const st = stateOf(api.g);
  api.g.setBusy?.(1, 'Reading 128 patterns: about 80 seconds');
  try {
    (await readAllPatterns(api)).forEach((d, i) => st.patterns.set(i, d));
    api.g.setBusy?.(1, 'Reading the songs');
    await readSongs(api);
    st.at = Date.now();
  } finally { api.g.setBusy?.(0); }
}
/** Pattern i written into the unit and read back. */
async function writePattern(api, i, d) {
  await sendEdit(api, d); await ask(api, M.writePattern(api.ctx, i), WRITTEN);
  const back = await readEdit(api);
  stateOf(api.g).patterns.set(i, back);
  api.g.setObjectData?.('pattern', back);
  return same(back, D.asStored(D.asTaken(d)));
}
async function writeSong(api, i, d) {
  const st = stateOf(api.g);
  await ask(api, M.song(api.ctx, d), TAKEN, 15000); await ask(api, M.writeSong(api.ctx, i), WRITTEN);
  const back = await read(api, M.askSong(api.ctx), 0x58, 15000);
  if (st.songs) st.songs[i] = back;
  return same(back, d);
}

// ------------------------------------------------------------------ changes waiting for Send
const pending = (api) => {
  const st = stateOf(api.g), known = (was) => (was ? '' : 'the unit\'s own was not read');
  return [
    ...[...st.edits].sort((a, b) => a[0] - b[0]).map(([i, d]) => ({ key: `pattern:${i}`, label: `Pattern ${D.patternLabel(i)}`, detail: known(st.patterns.get(i)) || D.patternWord(d), undo: () => st.edits.delete(i) })),
    ...[...st.songEdits].sort((a, b) => a[0] - b[0]).map(([i, d]) => ({ key: `song:${i}`, label: D.songLabel(i), detail: known(st.songs) || D.songWord(d), undo: () => st.songEdits.delete(i) })),
  ];
};
async function sendChanges(api) {
  const st = stateOf(api.g), list = pending(api), lines = [];
  if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
  const names = list.slice(0, 8).map((x) => x.label).join(', ');
  if (!(await api.confirm('Send to the ES-1', `This replaces ${names}${list.length > 8 ? ` and ${list.length - 8} more` : ''} on the ES-1.`, 'Send'))) return null;
  try {
    for (const [i, d] of [...st.edits]) { api.g.setBusy?.(1, `Writing pattern ${D.patternLabel(i)}`); if (await writePattern(api, i, d)) st.edits.delete(i); else lines.push(`Pattern ${D.patternLabel(i)} read back different.`); }
    for (const [i, d] of [...st.songEdits]) { api.g.setBusy?.(1, `Writing ${D.songLabel(i)}`); if (await writeSong(api, i, d)) st.songEdits.delete(i); else lines.push(`${D.songLabel(i)} read back different.`); }
  } finally { api.g.setBusy?.(0); }
  if (!lines.length) api.toast('Written and read back: the same.', 'good', 3000);
  return lines;
}

// ------------------------------------------------------------------ pattern
const sayRefused = (st) => { if (typeof document === 'undefined' || Date.now() - st.told < 5000) return; st.told = Date.now(); toast(REFUSED_TEXT, 'warn', 6000); };
const edits = (ctx) => { if (ctx) stateOf(ctx).unitEdited = true; };
const whole = (ctx, d) => edits(ctx) ?? Object.assign([M.pattern(ctx, d)], { sendKey: 'pattern:all' }); // only the latest waits in the queue
const STEP_NOTE = 'Step: the part plays. Motion: the value of Motion Dest at this step.';
const STEP_LANES = { '': 'Step', Motion: 'Motion', Reverse: 'Reverse', Effect: 'Effect', Roll: 'Roll' };
const STEP_HINTS = {
  '': 'On: the part plays at this step.', Motion: 'diS: no value of its own. Heard with Motion Seq on.',
  Reverse: '-: as the part. Off or On: this step only, recorded with Motion Seq.', Effect: '-: as the part. Off or On: this step only.', Roll: '-: as the part. Off or On: this step only.',
};
const lastStep = (d) => 16 * D.lengthOf(d);
const muteParams = upTo(D.PARTS).map((n) => ({
  key: `p${n}mute`, label: 'Mute', group: `Part ${D.PART_NAMES[n]}`, section: `p${n}`, options: [[0, 'Off'], [1, 'On']], control: 'switch', generator: false, get: () => muted[n], set: (_d, v) => { muted[n] = v; },
  offset: 0, size: 1, help: 'Not kept in the pattern.',
  send: (_v, ctx) => D.muteValues(muted).filter(([lsb]) => (lsb === 0x6b) === (n < 4 || n === D.AUDIO)).map(([lsb, v]) => M.value(ctx, lsb, v)),
}));
const pattern = {
  key: 'pattern', page: 'Pattern settings', icon: '▦', label: 'Pattern', size: D.PATTERN, init: D.initPattern, autoLoad: true, params: [...D.PATTERN_PARAMS, ...muteParams], cols: 2, name: () => '', category: () => 'none', patchKinds: ['rhythm'],
  sections: [{ key: 'pattern', label: 'Pattern' }, ...upTo(D.PARTS).map((n) => ({ key: `p${n}`, label: D.PART_NAMES[n] })), { key: 'accent', label: 'Accent' }],
  layout: [{ group: 'Pattern' }, { group: 'Effect' }, { group: 'Delay' }, { group: 'Motion', wide: true }, ...D.PART_NAMES.flatMap((n) => [{ group: `Part ${n}`, wide: true }, { group: `Steps ${n}`, wide: true }]), { group: 'Accent' }, { group: 'Steps Accent', wide: true }],
  groupInfo: {
    Motion: { note: 'Recorded values of the effect and the delay at each step. diS: none.', steps: { end: lastStep, zero: {} } },
    ...Object.fromEntries(D.PART_NAMES.map((n) => [`Steps ${n}`, { note: STEP_NOTE, steps: { lanes: STEP_LANES, hints: STEP_HINTS, zero: { Motion: D.SOFF, Reverse: 0, Effect: 0, Roll: 0 }, end: lastStep } }])),
    'Steps Accent': { note: 'Step: accented. Level: the accent level at this step, with Motion Seq on.', steps: { lanes: { '': 'Accent', Level: 'Level' }, end: lastStep } },
  },
  note: 'The pattern being edited on the ES-1. Changes are heard at once. Store keeps them.',
  needs: ['sysex', 'reply'],
  fetch: readEdit,
  sendParam: (p, v, d, ctx) => {
    edits(ctx);
    if (p.live) return M.value(ctx, p.live[0], v ? 1 : 0);
    const one = p.offset === undefined || /sample$/.test(p.key) ? null : D.liveOf(d, p.offset);
    return one && p.key !== 'accmotion' ? M.value(ctx, ...one) : whole(ctx, d);
  },
  sendAll: { label: 'Send to the ES-1', title: 'Send the whole pattern as the pattern being edited (not stored)', memory: false, build: (d, ctx) => whole(ctx, d) },
  toSyx: (d, ctx) => M.pattern(ctx, d),
  fromSyx: (msgs) => { const m = msgs.find(is(0x40)); return m ? D.dump(m) : null; },
  receive: (raw, d, ctx) => {
    if ((raw[0] & 0xf0) === 0xc0) { ctx?.loaded?.delete?.('pattern'); if (ctx) stateOf(ctx).unitEdited = false; return null; } // another pattern was selected at its dial
    if (fnOf(raw) === REFUSED) sayRefused(stateOf(ctx));
    if (fnOf(raw) === 0x40) return D.dump(raw);
    return heard(raw, d);
  },
  actions: [{ label: 'Init', title: 'An empty pattern to start from (not sent until you change something or select Send)', run: (api) => { api.setData(D.initPattern()); } }],
  multi: {
    page: false, label: 'Parts', mixerLabel: 'Mixer', mixerNote: 'The pattern being edited on the ES-1. Mutes are not kept in it.', count: D.PARTS, section: (i) => `p${i}`, partLabel: (i) => D.PART_NAMES[i],
    columns: [{ label: 'Sample', params: ['Sample'], role: 'patch' }, { label: 'Pitch', params: ['Pitch'] }, { label: 'Filter', params: ['Filter'] }, { label: 'Effect', params: ['Effect'] }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Mute', params: ['Mute'], role: 'mute' }],
  },
  slots: {
    label: 'Patterns', banks: [[0, 'A'], [1, 'B']], count: 64, slotLabel: (b, i) => D.patternLabel(slotOf(b, i)), name: D.patternWord, needs: ['sysex', 'reply'], storeNeeds: ['sysex', 'reply'],
    note: () => 'Patterns have no names: the list shows tempo and steps. Reading one selects it on the ES-1, in Pattern mode.',
    recall: (b, i, ctx) => { ctx?.loaded?.delete?.('pattern'); return [M.select(ctx, slotOf(b, i))]; },
    fetch: (api, b, i) => readPattern(api, slotOf(b, i)),
    scanNote: () => 'The ES-1 sends all 128 patterns at once: about 80 seconds.',
    scanBank: async (api, bank, onName) => { const st = stateOf(api.g), list = await readAllPatterns(api); list.forEach((d, i) => { st.patterns.set(i, d); if (i >> 6 === bank) onName(i & 63, D.patternWord(d)); else api.g.setSlotName?.('pattern', i >> 6, i & 63, D.patternWord(d)); }); },
    store: (b, i, ctx, d) => { const n = slotOf(b, i); stateOf(ctx).patterns.set(n, D.asStored(D.asTaken(d))); return Object.assign([M.pattern(ctx, d), M.writePattern(ctx, n)], { sendKey: null }); },
  },
  toCommon: patternToCommon, fromCommon: patternFromCommon,
};
/** A knob or key of the unit (NRPN, one or several messages in turn). */
const nrpn = [0, 0], halves = [0, 0];
function heard(raw, d) {
  if ((raw[0] & 0xf0) !== 0xb0) return null;
  if (raw[1] === 99) nrpn[0] = raw[2]; else if (raw[1] === 98) nrpn[1] = raw[2];
  else if (raw[1] === 6 && nrpn[0] === 5) {
    if (nrpn[1] === 0x6b || nrpn[1] === 0x6c) { halves[nrpn[1] - 0x6b] = raw[2]; D.mutesFrom(muted, halves); return d ? Uint8Array.from(d) : null; }
    const e = Uint8Array.from(d); if (D.takeLive(e, nrpn[1], raw[2]) && !same(e, d)) return e;
  }
  return null;
}

// ------------------------------------------------------------------ song (its steps: the page Song; its events: Song events)
const fact = (key, label, of, help) => ({ key, label, help, group: 'Song', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, String(of(d))]] }) });
const goodSong = (d) => d?.length >= D.SONG_HEAD && (d.length - D.SONG_HEAD) % 4 === 0 && (d[4] << 8 | d[5]) === D.eventsOf(d);
const song = {
  key: 'song', page: 'Current song', icon: '♫', label: 'Current song', size: D.SONG_HEAD, init: D.initSong, autoLoad: false, cols: 3, name: () => '',
  params: [{ ...D.PATTERN_PARAMS.find((p) => p.key === 'tempo'), group: 'Song' }, fact('length', 'Positions', D.songLength), fact('events', 'Events', D.eventsOf, 'Recorded hits, knob moves and mutes. See Song events.')],
  note: 'The song selected on the ES-1. The Song page edits the steps of all 16 songs.',
  needs: ['sysex', 'reply'],
  fetch: (api) => read(api, M.askSong(api.ctx), 0x58, 15000),
  sendParam: (_p, _v, d, ctx) => Object.assign([M.song(ctx, d)], { sendKey: 'song:all' }),
  sendAll: { label: 'Send to the ES-1', title: 'Send the whole song as the song being edited (not stored)', memory: false, build: (d, ctx) => Object.assign([M.song(ctx, d)], { sendKey: 'song:all' }) },
  toSyx: (d, ctx) => M.song(ctx, d), fromSyx: (msgs) => { const m = msgs.find(is(0x58)); return m ? D.dump(m) : null; },
  receive: (raw) => (fnOf(raw) === 0x58 ? D.dump(raw) : null),
  slots: {
    label: 'Songs', banks: [[0, 'Internal']], count: SONGS, slotLabel: (_b, i) => D.songLabel(i), name: D.songWord, needs: ['sysex', 'reply'], storeNeeds: ['sysex', 'reply'],
    note: () => 'Songs have no names: the list shows tempo and positions. No message selects a song: select it on the ES-1.',
    fetch: async (api, _b, i) => { const d = (await readSongs(api))[i]; await ask(api, M.song(api.ctx, d), TAKEN, 15000); return d; },
    scanBank: async (api, _b, onName) => (await readSongs(api)).forEach((d, i) => onName(i, D.songWord(d))),
    store: (_b, i, ctx, d) => { const st = stateOf(ctx); if (st.songs) st.songs[i] = Uint8Array.from(d); return Object.assign([M.song(ctx, d), M.writeSong(ctx, i)], { sendKey: null }); },
  },
  ...native('song', (d) => `ES-1 song ${D.songWord(d)}`, D.initSong, goodSong),
};

// ------------------------------------------------------------------ global settings
const global = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: D.GLOBAL, init: D.initGlobal, autoLoad: true, notLive: true, params: D.GLOBAL_PARAMS, cols: 2, name: () => '', mainlib: false,
  layout: [{ group: 'MIDI' }, { group: 'Unit' }, { group: 'Note No.', wide: true }, ...upTo(4).map((i) => ({ group: `Pattern Set ${i + 1}`, wide: true }))],
  groupInfo: { 'Note No.': { note: 'Each part plays on its note and sends it.' }, ...Object.fromEntries(upTo(4).map((i) => [`Pattern Set ${i + 1}`, { note: 'The patterns that step keys 1 to 16 select.', steps: false }])) },
  note: 'Send stores these settings at once. The ES-1 keeps its own MIDI channel and Protect.',
  needs: ['sysex', 'reply'],
  fetch: (api) => read(api, M.askGlobal(api.ctx), 0x51),
  sendAll: { label: 'Store in the ES-1', title: 'Send the global settings: the ES-1 keeps them at once', memory: true, build: (d, ctx) => [M.global(ctx, d)] },
  toSyx: (d, ctx) => M.global(ctx, d), fromSyx: (msgs) => { const m = msgs.find(is(0x51)); return m ? D.dump(m) : null; },
  receive: (raw) => (fnOf(raw) === 0x51 ? D.dump(raw) : null),
};

// ------------------------------------------------------------------ the groove pages: Pattern, Song, Mixer
const EDIT = 'E', BANKS = [[EDIT, 'Being edited'], [0, 'A'], [1, 'B']];
/** The parts' own note numbers; two parts on one note: the factory's (the rows need one each). */
const notesOf = (g) => { const d = g?.objectData?.global, n = d && g.loadedKeys?.has?.('global') ? D.notesIn(d) : null; return n && new Set(n).size === n.length ? n : D.NOTES; };
const model = (api, d) => D.toModel(d, { notes: notesOf(api.g), channel: api.ctx?.channel ?? 0 });
const editData = (api) => api.g.objectData?.pattern ?? D.initPattern();
let left = 0, kitData = null; // kitData: the pattern whose samples the rows name
const bytesOf = (p, base) => { const r = D.fromModel(p, base); if (r.other && r.other !== left && typeof document !== 'undefined') toast(`${r.other} notes that no part has are left out.`, 'warn', 5000); left = r.other; return r.data; };
const at = (bank, i) => slotOf(bank, i);
const open = (api, bank, i) => { const d = bank === EDIT ? editData(api) : patternAt(stateOf(api.g), at(bank, i)); kitData = d; return d ? model(api, d) : null; };
/** The pattern sent as the one being edited: one at a time, only the latest waits. */
function sendLive(api, d) { edits(api.g);
  api.g.setObjectData('pattern', d);
  ask(api, M.pattern(api.ctx, d), TAKEN, 4000, { key: 'pattern:all' }).catch((err) => { if (!err?.cancelled && api.g.connected !== false) sayRefused(stateOf(api.g)); });
}
const slotWord = (st, bank, i) => { const d = patternAt(st, at(bank, i)); return `${D.patternLabel(at(bank, i))}${d ? ` ${D.patternWord(d)}` : ''}`; };
let shown = null; // the pickers get no api: the state of the device whose pages are open
const live = (api) => { shown = stateOf(api.g); return shown; };
const played = { before: null, dests: [] };
// it is not proven that the unit tells when its dial chooses another pattern: the message goes at every Start.
// stateOf().unitEdited: the editor changed the pattern being edited since
const play = choosePattern({
  slot: (bank, i) => (bank === EDIT ? null : at(bank, i)), edited: (api) => !!stateOf(api.g).unitEdited,
  text: (n) => `The ES-1 goes to ${D.patternLabel(n)} as it is stored there. Changes to its pattern that were not written there are lost.`,
  select: async (api, n) => { api.ctx.loaded?.delete?.('pattern'); await select(api, n); stateOf(api.g).unitEdited = false; },
});
const groove = {
  pages: ['pattern', 'song', 'mixer'], ppq: 4, kitsLocal: true,
  parts: D.toModel(D.initPattern()).parts,
  kits: (_kit, api) => ({ key: 'parts', label: 'Parts', get map() { const d = kitData ?? D.initPattern(), notes = notesOf(api?.g); return D.PART_NAMES.map((name, n) => { const sound = n === D.AUDIO ? '' : `Sample ${D.sampleName(D.sampleOf(d, n))}`; return { note: notes[n], pad: name, sound, label: `${name} ${sound}`.trim() }; }); } }),
  audition: (_part, note, vel, ctx) => [[0x90 | D.chOf(ctx), note, vel], [0x80 | D.chOf(ctx), note, 0]],
  patterns: {
    label: 'Pattern', banks: BANKS, count: (bank) => (bank === EDIT ? 1 : 64),
    slotLabel: (bank, i) => (bank === EDIT ? 'On the ES-1 now' : shown ? slotWord(shown, bank, i) : D.patternLabel(at(bank, i))),
    empty: (_bank, _i) => D.toModel(D.initPattern()),
    autoRead: 'groove-read', autoKey: (bank, i) => `${bank}:${i}`, play,
    open: (api, bank, i) => { live(api); return open(api, bank, i); },
    read: async (api, bank, i, { auto = false } = {}) => {
      if (auto && bank !== EDIT) throw hinted('Select Get to read this pattern. The ES-1 then goes to it, and unsaved changes there are lost');
      const st = live(api);
      if (bank === EDIT) { api.g.setObjectData('pattern', await readEdit(api), { fromUnit: true }); return open(api, bank, i); }
      const d = await readPattern(api, at(bank, i));
      st.edits.delete(at(bank, i)); api.g.setObjectData('pattern', d, { fromUnit: true });
      return open(api, bank, i);
    },
    keep: (api, bank, i, p) => {
      const st = live(api);
      if (bank === EDIT) { kitData = bytesOf(p, editData(api)); sendLive(api, kitData); return; }
      const n = at(bank, i), d = bytesOf(p, patternAt(st, n) ?? D.initPattern());
      keepEdit(st.edits, n, d, st.patterns.get(n)); kitData = d;
    },
    itemKey: (bank, i) => (bank === EDIT ? 'edit' : `pattern:${at(bank, i)}`),
    write: async (api, bank, i, p) => { groove.patterns.keep(api, bank, i, p); return bank === EDIT ? [] : (await sendChanges(api)) ?? []; },
    writable: () => true,
    grids: [[1, 'Step']], lengths: (p) => { const bar = p.ppq === 3 || p.ppq === 6 ? 12 : 16; return [1, 2, 3, 4].map((n) => [n * bar, `${n} (${n * bar} steps)`]); }, lengthTicks: true,
    limits: { grid: 1, velocity: [100, 100], maxGate: 1 },
    getTitle: (bank) => (bank === EDIT ? 'Read the pattern being edited on the ES-1' : 'Select this pattern on the ES-1 and read it. An unsaved pattern there is lost'),
    note: (bank) => (bank === EDIT ? 'Every change goes to the ES-1 at once, while it is stopped. Store keeps it (Pattern settings).' : 'Changes wait here until Send. Scale, samples, effects, and Reverse, Effect and Roll of single steps: Pattern settings. A pattern shorter than 4 is stored with its steps repeated.'),
  },
  songs: {
    label: 'Song', count: SONGS, slotLabel: (i) => { const d = shown ? songAt(shown, i) : null; return `${D.songLabel(i)}${d ? `  ${D.songWord(d)}` : ''}`; },
    autoRead: 'groove-read',
    open: (api, i) => { const d = songAt(live(api), i); return d ? { name: '', loop: 0, steps: D.songSteps(d) } : null; },
    read: async (api, i, { auto = false } = {}) => { const st = live(api); await readSongs(api); if (!auto) st.songEdits.delete(i); return groove.songs.open(api, i); },
    keep: (api, i, s) => { const st = live(api); keepSong(st, i, D.songBytes(s.steps, songAt(st, i) ?? D.initSong())); },
    itemKey: (i) => `song:${i}`,
    write: async (api, i, s) => { groove.songs.keep(api, i, s); if (!(await sendChanges(api))) throw new Error('Not sent.'); },
    patternChoices: () => upTo(PATTERNS).map((i) => [i, shown ? slotWord(shown, i >> 6, i & 63) : D.patternLabel(i)]),
    pattern: (api, v, { held = false } = {}) => { const d = patternAt(live(api), v); if (!d && held) return null; if (!d) throw new Error('First read the patterns: select Get all.'); return { ...model(api, d), bytes: d, slot: v }; },
    repeats: null, maxSteps: 256,
    tempo: (api, i) => { const d = songAt(stateOf(api.g), i); return d ? Math.round(D.songTempo(d) * 10) / 10 : null; },
    setTempo: (api, i, bpm) => { const st = stateOf(api.g), d = Uint8Array.from(songAt(st, i) ?? D.initSong()), v = Math.round(Math.max(20, Math.min(300, bpm)) * 128); if (Math.abs(D.songTempo(d) - bpm) > 0.04) { d[0] = v >> 8; d[1] = v & 255; keepSong(st, i, d); } },
    slotNote: (_api, _i, s) => { const n = s.steps.reduce((k, x) => k + (x.events?.length ?? 0), 0); return n ? { text: `${n} events`, title: 'Recorded hits, knob moves and mutes. They stay with their step. See Song events' } : null; },
    note: 'A step is a pattern. Its recorded events move with it. The editor plays the patterns without the events.',
  },
  mixer: 'pattern',
  transport: {
    tempo: { min: 20, max: 300, step: 0.1 }, clock: 'always', start: () => [[0xfa]], stop: () => [[0xfc]], cont: () => [[0xfb]],
    unitNote: 'In Pattern mode the ES-1 goes to the pattern shown here, as stored in it. Else it plays what its display shows. It follows Start, Stop and the tempo here with Clock at Ext (Global mode).',
  },
  preview: {
    label: 'Editor plays', unitLabel: 'ES-1 plays', preparing: 'Sending the pattern',
    note: 'Editor plays: the steps go to the ES-1 as notes, with recorded motion. Swing and accent are not heard. Keep the ES-1 stopped.',
    prepare: async (api, p) => { played.before = await readEdit(api); played.dests = p.dests ?? []; const d = p.bytes ?? bytesOf(p, kitData ?? editData(api)); if (!same(d, played.before)) await sendEdit(api, d); },
    finish: async (api) => { if (played.before) await sendEdit(api, played.before); played.before = null; },
    setup: (_part, p, ch) => { played.dests = p.dests ?? []; return p.slot === undefined ? [] : [M.select({ channel: ch }, p.slot)]; }, // (as stored: a dump would take 0.6 s)
    channel: (part) => part.channel,
    knob: (_part, ctl, v, ch) => {
      const m = /^(m|eff|rol|rev)(\d+)$/.exec(ctl), c = { channel: ch };
      if (m?.[1] === 'm') { const to = played.dests[m[2]] ?? -1; return to < 0 ? [] : [M.value(c, m[2] * 8 + to, v)]; }
      if (m) return ctl === 'rol10' ? [] : [M.value(c, m[2] * 8 + { eff: 4, rol: 5, rev: 6 }[m[1]], v ? 1 : 0)];
      const lsb = { dld: 0x60, dlt: 0x61, fx1: 0x63, fx2: 0x64 }[ctl]; return lsb ? [M.value(c, lsb, v)] : [];
    },
  },
  motion: { perStep: true, controls: (p) => D.controls(p) },
  record: { live: true, trRec: { accent: { ctl: 'accent', label: 'Accent', levels: [[1, 'On']] } }, tracker: true },
  batch: {
    pending, send: sendChanges, refresh: readAll,
    age: (api) => { const st = live(api); return st.at ? { text: `All read ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: 'The editor holds all patterns and songs as read then' } : null; },
    empty: (api) => { const st = stateOf(api.g); return st.at ? null : st.patterns.size ? `${st.patterns.size} of 128 patterns read` : 'Patterns and songs not read yet'; },
    refreshTitle: 'Read all 128 patterns and 16 songs (about 90 seconds). Works in every mode while the ES-1 is stopped',
    note: 'Write every change into the ES-1 and read it back',
  },
};

// ------------------------------------------------------------------ monitor texts, files, complete dump
const WORDS = { 0x10: 'request the pattern being edited', 0x1c: 'request all patterns', 0x0a: 'request the current song', 0x0b: 'request all songs', 0x0e: 'request the global settings', 0x40: 'pattern', 0x4c: 'all patterns', 0x58: 'song', 0x57: 'all songs', 0x51: 'global settings', 0x21: 'write done', 0x22: 'write error', 0x23: 'taken', 0x24: 'refused', 0x26: 'message not understood' };
function describe(raw) {
  const fn = fnOf(raw); if (fn === null) return null;
  if (fn === 0x11) return `write into pattern ${D.patternLabel(raw[6] & 127)}`; if (fn === 0x1a) return `write into song ${(raw[5] & 15) + 1}`;
  if (DUMPS.includes(fn) && !D.dump(raw)) return `${WORDS[fn]}, damaged`;
  return WORDS[fn] ?? 'ES-1 message';
}
const goodWrite = (b) => b.length === (b[4] === 0x11 ? 8 : 7) && (b[4] === 0x11 ? b[5] === 0 && b[6] < 128 : b[5] < SONGS);
function libraryItems(msgs) {
  return msgs.flatMap((raw, k) => {
    const fn = fnOf(raw), d = DUMPS.includes(fn) ? D.dump(raw) : null, ctx = { channel: raw[2] & 15 }, next = msgs[k + 1];
    if (!d) return [];
    if (fn === 0x4c) return all(d, D.PATTERN).map((data, i) => ({ key: `m${k}p${i}`, label: `Pattern ${D.patternLabel(i)}`, name: D.patternWord(data), object: 'pattern', data, msgs: [M.pattern(ctx, data), M.writePattern(ctx, i)] }));
    if (fn === 0x57) return D.songsOf(d).map((data, i) => ({ key: `m${k}s${i}`, label: D.songLabel(i), name: D.songWord(data), object: 'song', data, msgs: [M.song(ctx, data), M.writeSong(ctx, i)] }));
    if (fn === 0x51) return [{ key: `m${k}`, label: 'Global settings', name: '', object: 'global', data: d, msgs: [raw] }];
    const one = fn === 0x40, to = next && fnOf(next) === (one ? 0x11 : 0x1a) && goodWrite(next) ? next : null;
    return [{ key: `m${k}`, label: to ? (one ? `Pattern ${D.patternLabel(to[6])}` : D.songLabel(to[5])) : one ? 'Pattern' : 'Song', name: (one ? D.patternWord : D.songWord)(d), object: one ? 'pattern' : 'song', data: d, msgs: [raw, ...(to ? [to] : [])] }];
  });
}
const answerTo = { 0x40: [TAKEN, 4000], 0x58: [TAKEN, 15000], 0x51: [TAKEN, 5000], 0x4c: [TAKEN, 110000], 0x57: [TAKEN, 60000], 0x11: [WRITTEN, 6000], 0x1a: [WRITTEN, 10000] };
const KNOWN = [...Object.keys(answerTo), ...Object.keys(WORDS)].map(Number);
const page = (key, label, icon, name) => ({
  key, label, icon,
  view: (root, g) => {
    let v = null, gone = false;
    import('./korg-es1-pages.js').then((m) => { if (!gone) v = m[name](root, g, def); }).catch((err) => g.error?.(err, label));
    return { destroy: () => { gone = true; v?.destroy?.(); } };
  },
});

const def = {
  simulate: () => es1Sim(),
  coverage: 'For the ES-1 and the ES-1 mkII. Edits every setting and step of the 128 patterns, the 16 songs with their events, and the global settings. Opens, makes and changes card files (.ES1) with their samples. Checked with the programs of both units in an emulator, not on hardware.',
  sysex: { manufacturer: [0x42], model: D.MODEL },
  deviceId: false, sds: false, // the messages carry the MIDI channel; no sample dump (samples travel on a card)
  identity: (raw) => raw?.[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x42 && raw[6] === D.MODEL && raw[7] === 0,
  describeIdentity: (raw) => (raw?.[5] === 0x42 && raw[6] === D.MODEL ? `Korg ES-1 (system ${raw[12]}.${D.two(raw[10])})` : null),
  recognise: (raw) => fnOf(raw) !== null, isOwn: D.isOurs, isRequest: is(0x10, 0x1c, 0x0a, 0x0b, 0x0e),
  unitSetup: [
    { name: 'MIDI ch', where: 'Global mode', value: 'the channel selected here', required: true, need: 'every message.' },
    { name: 'Pattern mode', where: 'Pattern key', value: 'on, and stopped', required: true, need: 'reading single patterns and live changes.', more: 'While the ES-1 plays it refuses every dump. In Song mode it does not take pattern changes.' },
    { name: 'Protect', where: 'Shift + step key 16', value: 'Off', need: 'sending all patterns or all songs back.', more: 'Single patterns and songs are written with Protect on too.' },
    { name: 'Clock', where: 'Global mode', value: 'Ext', need: 'Start, Stop and the tempo from the editor.' },
  ],
  gapAfter: (raw) => ((raw[0] & 0xf0) === 0xc0 ? 100 : { 0x40: 60, 0x11: 250, 0x58: 60, 0x1a: 250, 0x51: 250 }[fnOf(raw)] ?? 0),
  awaitOnSend: (raw) => { const a = answerTo[fnOf(raw)]; return a ? { answer: is(a[0], ...BAD), ok: is(a[0]), timeout: a[1] } : null; },
  skipOnSend: (raw) => {
    if (raw[0] !== 0xf0) return null;
    const fn = fnOf(raw);
    if (raw[1] === 0x42 && raw[3] === D.MODEL && (raw[2] & 0xf0) !== 0x30) return 'message only for the maker'; // 22h: updates and tests
    if (fn === null) return null;
    if (!KNOWN.includes(fn)) return 'message the ES-1 editor does not know';
    if (DUMPS.includes(fn) && !D.dump(raw)) return 'damaged dump';
    if ((fn === 0x11 || fn === 0x1a) && !goodWrite(raw)) return 'write outside the memory';
    return BAD.includes(fn) || fn === WRITTEN || fn === TAKEN ? 'answer of the unit' : null;
  },
  // a file's messages are on the channel they were read on
  rewriteOnSend: (raw, ctx) => { const fn = fnOf(raw); if (!answerTo[fn] || (raw[2] & 15) === D.chOf(ctx)) return null; const m = Uint8Array.from(raw); m[2] = 0x30 | D.chOf(ctx); return [m]; },
  sendQuestion: (msgs) => {
    const list = (fn, word, of) => { const l = msgs.filter(is(fn)).map(of); return l.length ? `${word}${l.length > 1 ? 's' : ''} ${l.length > 6 ? `${l[0]} to ${l.at(-1)} (${l.length})` : l.join(', ')}` : ''; };
    const big = msgs.some(is(0x4c, 0x57)), what = [msgs.some(is(0x4c)) ? 'all 128 patterns' : '', msgs.some(is(0x57)) ? 'all 16 songs' : '', msgs.some(is(0x51)) ? 'the global settings' : '', list(0x11, 'pattern', (b) => D.patternLabel(b[6])), list(0x1a, 'song', (b) => b[5] + 1)].filter(Boolean);
    return what.length ? { title: 'Send to the ES-1', text: `This replaces ${what.join(' and ')} on the ES-1.${big ? ' Protect must be Off (Shift + step key 16).' : ''} The ES-1 must be stopped.`, ok: 'Send' } : null;
  },
  describe, libraryItems, groove,
  objects: [pattern, song, global],
  pages: [page('es1-events', 'Song events', '☰', 'eventsPage'), page('es1-samples', 'Samples', '∿', 'samplesPage')],
  requests: [
    { label: 'All patterns', bytes: (ctx) => M.askPatterns(ctx) }, { label: 'All songs', bytes: (ctx) => M.askSongs(ctx) }, { label: 'Global settings', bytes: (ctx) => M.askGlobal(ctx) },
    { label: 'Pattern being edited', bytes: (ctx) => M.askPattern(ctx) }, { label: 'Current song', bytes: (ctx) => M.askSong(ctx) },
  ],
  fullDump: [
    { request: 'All patterns', entry: 'Patterns', expect: 1, accept: is(0x4c), timeout: 110000, seconds: 81 }, { request: 'All songs', entry: 'Songs', expect: 1, accept: is(0x57), timeout: 65000, seconds: 5 },
    { request: 'Global settings', entry: 'Global settings', expect: 1, accept: is(0x51), timeout: 4000, seconds: 0.1 },
  ],
  midiNotes: [
    'The parts play from the notes of the Global page (factory: 36 38 40 41 43 60 61 42 46 47 45).',
    'A program change 0-127 selects pattern A01 to B64, in Pattern mode. No message selects a song.',
    'Its knobs and keys send NRPN 5 with one number for each setting. The editor follows them.',
    'Samples do not travel over MIDI. Save a card file on the ES-1 (Shift + step key 15) and open it on the Samples page.',
    'MIDI cable: 128 patterns take about 80 seconds.',
  ],
};
def.es1 = { stateOf, songAt, patternAt, keepSong }; // for korg-es1-pages.js
def._test = { pattern, song, global, groove, pending, sendChanges, readPattern, readAll, writePattern, writeSong, heard, muted, songAt, patternAt };
export default def;
