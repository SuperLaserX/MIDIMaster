// Kawai R-100 (1986): drum machine, 24 samples on 8 pads, 100 patterns, 100 songs, 10 chains. From its own OS, rev. C (and B),
// Mitsubishi M50734, run in an emulator (tools/kawai/r100_board.mjs); docs/devices/kawai-r100.md.
//
// Over MIDI: notes, volume, program change (a song or chain), start / stop / clock, and two SysEx messages: one sound setting
// or key at a time, both ways, while SYSTEM EXCLUSIVE is on; and the whole memory of patterns, songs and chains, sent from
// the panel only and taken only while the SYSTEM EXCLUSIVE page is shown. No request, no identity. A dump it cannot use
// erases everything, so what goes out is always whole and checked.
import * as M from './kawai-r100-memory.js';
import * as S from './kawai-r100-model.js';
import { toCommon, fromCommon, native } from './kawai-r100-translate.js';
import { simulate } from './kawai-r100-sim.js';

const { stateOf, itemAt } = M, { upTo } = S;
const NAME = 'R-100', PAGE = 'GROUP SELECT until OVERDUB shows, COMMAND SELECT 5';
export const DUMP_STEPS = `press ${PAGE}, then ENTER until READY shows, ENTER again`;
export const LOAD_STEPS = `press ${PAGE} again, so that it shows SYSTEM ON and EXCLUSIVE`;
const wireMs = (bytes) => bytes * 0.36;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HERE = 'Changes wait in the editor until Send changes.';

// ------------------------------------------------------------------ the whole memory: read, change, send
function listen(api) {
  const st = stateOf(api.g);
  return (st.waiting ??= hear(api).finally(() => { st.waiting = null; }));
}
function hear(api, first = 180000) {
  const tr = api.g.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
  api.toast(`Now on the ${NAME}, stopped: ${DUMP_STEPS}. It sends for up to 10 seconds.`, 'info', 20000);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { off?.(); reject(new Error(`Nothing arrived. On the ${NAME}: ${DUMP_STEPS}.`)); }, first);
    const off = tr.on('sysex', (raw) => {
      if (raw?.[0] !== 0xf0 || raw[1] !== 0x40 || raw[3] !== 0x21) return;
      clearTimeout(timer); off?.();
      try { resolve(M.parseDump(raw)); } catch { reject(new Error(`The ${NAME}'s memory arrived incomplete. Nothing was changed. Send it again.`)); }
    });
    if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel().forEach((m) => tr._reply(m, 300)); // demo mode: ENTER pressed
  });
}
const redraw = (g) => g.emit?.('groove-batch', { reload: true });
function take(g, m) {
  const st = stateOf(g);
  st.g = g; st.copy = m; st.at = Date.now();
  M.settle(st);
  g.setObjectData?.('memory', M.buildAny(m));
  redraw(g);
  return st;
}
/** Read the memory; the changes not sent stay on top. */
const readMemory = async (api) => take(api.g, await listen(api));

/**
 * The one way anything is stored: read the memory (nothing is sent when that fails), put in what changed, send it once the
 * unit shows the page that takes it. change(memory read) -> memory. -> { diff, checked }, or null when it was cancelled.
 */
async function rewrite(api, { title, text, button, change }) {
  const g = api.g, st = stateOf(g);
  if (!(await api.confirm(title, `${text} First the ${NAME} sends its memory: after this, on the stopped unit, ${DUMP_STEPS}. Then it takes the new one.`, button))) return null;
  try {
    g.setBusy?.(1, `Waiting for the ${NAME}: DATA DUMP, ENTER`);
    let now = await listen(api);
    const gone = st.before ? M.erased(now, st.before) : [];
    if (gone.length && await api.confirm('Its memory is empty', `The ${NAME} has no ${gone.join(' and no ')} any more, as after a send that broke off. Use those it had before that send?`, 'Use them')) now = { ...now, ...Object.fromEntries(gone.map((what) => [what, st.before[what]])) };
    const next = change(now), bytes = M.buildDump(next);
    if (!(await api.confirm('Now the way back', `On the ${NAME} ${LOAD_STEPS} (press > if it shows OFF). Then choose Send, and leave it and the cable alone for ${Math.ceil(wireMs(bytes.length) / 1000) + 1} seconds: if the message breaks off, it erases its memory (Send again repairs that).`, 'Send'))) { take(g, now); return null; }
    st.before = now;
    g.setBusy?.(1, `Sending to the ${NAME}: do not touch it`);
    await g.client.send(Uint8Array.from(bytes));
    await sleep(g.transport?.sim ? 50 : wireMs(bytes.length) + 500);
    g.setBusy?.(0);
    let copy = next, diff = [], checked = false;
    if (await api.confirm('Did it say RECEIVED?', `RECEIVED: it has everything; press ENTER on it, or it takes nothing more. EXCLUSIVE ERROR: it is empty now; choose Cancel and send again, the editor still has everything. To compare what it holds, choose Check, then ${DUMP_STEPS}.`, 'Check')) {
      g.setBusy?.(1, `Waiting for the ${NAME}: DATA DUMP, ENTER`);
      copy = await listen(api); checked = true; diff = M.differences(next, copy);
    }
    if (checked && !diff.length) M.clearEdits(st);
    // not compared: the changes stay listed until a read shows them on the unit
    take(g, checked ? copy : now);
    return { diff, checked };
  } finally { g.setBusy?.(0); }
}
const outcome = (r) => (r.diff.length ? [`Read back different: ${r.diff.slice(0, 8).join(', ')}${r.diff.length > 8 ? ` and ${r.diff.length - 8} more` : ''}. The changes are kept here.`] : r.checked ? [] : ['Sent, not compared: the changes stay listed until Get all finds them on the unit.']);
const pending = (api) => S.pendingItems(stateOf(api.g));
async function sendChanges(api) {
  const list = pending(api), st = stateOf(api.g);
  if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
  const r = await rewrite(api, { title: `Send to the ${NAME}`, text: `${list.length} change${list.length === 1 ? '' : 's'}: ${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? '...' : ''}. Everything else on it stays.`, button: 'Continue', change: (now) => M.merged(st, now) });
  if (!r) return null;
  if (r.checked && !r.diff.length) api.toast('Sent and read back: the same.', 'good', 3000);
  return outcome(r);
}

// ------------------------------------------------------------------ the 24 sounds, live
const channelOf = (ctx) => (ctx?.channel ?? 0) & 15;
const soundParams = new Map(upTo(M.INSTRUMENTS).flatMap((i) => S.FIELDS.map(([key, label, min, max, help], k) => {
  const p = { key: `${key}${i}`, sendKey: `${key}${i}`, label: `${S.INST[i][0]} ${label}`, group: S.instName(i), help, offset: 4 * i + k, size: 1, min, max, control: 'number', live: [key, i] };
  if (key === 'tune') p.format = (v) => `${v > 8 ? '+' : ''}${v - 8} semitones`;
  return [p.key, p];
})));
const LIVE_NOTE = `The ${NAME} never says how these stand: what is shown are the values after a reset, until you change them here or turn them on the unit. It takes them with SYSTEM EXCLUSIVE ON (off at every power-up).`;
const sounds = {
  key: 'sounds', page: 'Sounds', icon: '▦', label: 'Sounds', size: M.INSTRUMENTS * 4, init: S.initSounds, autoLoad: false,
  params: [...soundParams.values()], name: () => '', category: () => 'none', patchKinds: ['rhythm'], note: LIVE_NOTE,
  kit: {
    label: 'Instruments', keepOrder: true,
    maps: () => [1, 2, 3].map((b) => ({ key: `b${b}`, label: `Pads bank ${b}`, title: `The 8 pads in bank ${b}`, kit: { label: '', notes: upTo(8).map((k) => { const i = 8 * (b - 1) + k; return { note: S.NOTE[i], label: S.instName(i) }; }) } })),
    columns: S.FIELDS.map(([key, label, , , help]) => ({ key, label, help })),
    param: (_m, col, note) => { const i = S.NOTE.indexOf(note); return i < 0 ? null : soundParams.get(`${col}${i}`) ?? null; },
    channel: (_m, g) => channelOf(g?.ctx), playTitle: `Play an instrument on the ${NAME} when its name is clicked (by the keys it has after a reset)`,
  },
  sendParam: (p, v) => M.setMessage(0, ...p.live, v),
  sendAll: { label: 'Send all', build: (d) => upTo(M.INSTRUMENTS).flatMap((i) => S.FIELDS.map(([key], k) => M.setMessage(0, key, i, Math.max(key === 'pan' ? 1 : 0, d[4 * i + k] & 15)))) },
  receive: (raw, d) => {
    const x = M.liveOf(raw), k = S.FIELDS.findIndex((f) => f[0] === x?.key);
    if (k < 0 || d[4 * x.inst + k] === x.value) return null;
    const next = Uint8Array.from(d); next[4 * x.inst + k] = x.value;
    return next;
  },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ which key plays what
const INST_OPTIONS = [...S.INST.map((_x, i) => [i, S.instName(i)]), [S.NO_INST, 'none']];
const octave = (n) => `Keys ${12 * Math.floor(n / 12)}-${Math.min(127, 12 * Math.floor(n / 12) + 11)}`;
const keys = {
  key: 'keys', page: 'MIDI IN keys', icon: '♬', label: 'MIDI IN keys', size: 128, init: S.initKeys, autoLoad: false, cols: 3, name: () => '',
  params: upTo(128).map((n) => ({ key: `k${n}`, sendKey: `k${n}`, label: S.keyLabel(n), group: octave(n), help: `MIDI IN, KEY.NO ${n}: the instrument this key plays`, offset: n, size: 1, options: INST_OPTIONS, control: 'list', keyNo: n })),
  layout: upTo(11).map((o) => ({ group: octave(12 * o) })), groupInfo: Object.fromEntries(upTo(11).map((o) => [octave(12 * o), { steps: false }])),
  note: `${LIVE_NOTE} A key set here gets the tune and pan its instrument has at that moment; to set them for one key alone, use MIDI IN on the unit.`,
  sendParam: (p, v) => M.noteMessage(0, p.keyNo, v),
  sendAll: { label: 'Send all', build: (d) => upTo(128).map((n) => M.noteMessage(0, n, Math.min(S.NO_INST, d[n]))) },
  receive: (raw, d) => {
    const x = M.liveOf(raw), v = Math.min(S.NO_INST, x?.inst ?? 0);
    if (x?.note === undefined || d[x.note] === v) return null;
    const next = Uint8Array.from(d); next[x.note] = v;
    return next;
  },
  ...native('keys', () => 'R-100 key map', S.initKeys, (d) => d.length === 128, 'The key map of another model'),
};

// ------------------------------------------------------------------ the groove pages
let shown = null; // the pickers get no api: the state of the device whose pages are open
const openState = (api) => { shown = stateOf(api.g); shown.g = api.g; return shown; };
const dataOf = (g, key, init) => (g?.loadedKeys?.has?.(key) ? g.objectData[key] : init());
const soundsOf = (g) => dataOf(g, 'sounds', S.initSounds), keysOf = (g) => dataOf(g, 'keys', S.initKeys);
const at = (st) => (i) => itemAt(st, 'patterns', i);
const tempoOf = (st) => st.tempo ?? 120;
const told = (what, st) => (st.copy || st[what].size);
const slotText = (what, i) => `${M.nameOf(what, i)} ${shown && told(what, shown) ? S.wordOf(what, itemAt(shown, what, i)) : ''}`.trim();
const listItem = (st, i) => { const [what, n] = S.placeOf(i); return itemAt(st, what, n); };
const openPattern = (st, b, i) => { st.place.patterns = i; return b === 'O' ? S.overdubModel(itemAt(st, 'songs', i), at(st), tempoOf(st)) : S.patternModel(at(st)(i), tempoOf(st)); };
const openSong = (st, i) => { st.place.songs = i; return S.songModel(listItem(st, i)); };
const lost = (api, st, n, words) => { const t = n ? words : ''; if (t && t !== st.said) api.toast(t, 'warn', 6000); st.said = t; };
const groove = {
  pages: ['pattern', 'song'], ppq: M.TICKS,
  parts: [{ key: 'R', label: 'Drums', kind: 'drum' }],
  kits: () => S.KIT, kitsLocal: true,
  audition: (_part, note, vel, ctx) => {
    const i = S.NOTE.indexOf(note), n = i < 0 ? note : S.noteFor(shown?.g ? keysOf(shown.g) : S.initKeys(), i);
    return n < 0 ? [] : [[0x90 | channelOf(ctx), n, vel], [0x80 | channelOf(ctx), n, 0]];
  },
  patterns: {
    label: 'Pattern', banks: [['P', 'Patterns'], ['O', 'Song overdubs']], count: 100,
    slotLabel: (b, i) => (b === 'O' ? slotText('songs', i) : slotText('patterns', i)),
    empty: (b = 'P') => (b === 'O' ? S.overdubModel(null, M.initPattern) : S.patternModel(M.initPattern())),
    open: (api, b, i) => openPattern(openState(api), b, i),
    read: async (api, b, i) => { const st = openState(api); await readMemory(api); st[b === 'O' ? 'songs' : 'patterns'].delete(i); return openPattern(st, b, i); },
    writable: () => true,
    keep: (api, b, i, p) => {
      const st = openState(api); if (p.tempo) st.tempo = p.tempo;
      if (b === 'O') {
        const d = itemAt(st, 'songs', i);
        if (!d) { lost(api, st, p.events.length, `SONG ${String(i).padStart(2, '0')} has no steps: an overdub needs a song.`); return; }
        const r = S.overdubBytes(p, d, at(st), soundsOf(api.g), keysOf(api.g));
        M.keep(st, 'songs', i, r.data); lost(api, st, r.foreign, 'An overdub plays one instrument: the first one is kept, the others are left out.');
      } else {
        const r = S.patternBytes(p, soundsOf(api.g), keysOf(api.g));
        M.keep(st, 'patterns', i, r.data); lost(api, st, r.foreign, `${r.foreign} notes no instrument plays are left out.`);
      }
    },
    itemKey: (b, i) => `${b === 'O' ? 'songs' : 'patterns'}:${i}`,
    write: async (api, b, i, p) => { groove.patterns.keep(api, b, i, p); return (await sendChanges(api)) ?? []; },
    grids: [[24, '1/8'], [16, '1/12'], [12, '1/16'], [8, '1/24'], [6, '1/32'], [4, '1/48'], [48, '1/4']],
    lengths: (p) => (p.ofSong ? [[Math.max(1, Math.round(p.length / M.barTicks(...p.timeSig))), 'the whole song']] : S.lengthsOf()),
    window: { bars: 4 }, limits: { grid: 1, velocity: [0, 127] },
    noteFields: [
      { key: 'tune', label: 'Tune', min: 0, max: 15, default: 8, help: 'The pitch of this hit in semitones, 8 as recorded. Used with TUNE on EACH' },
      { key: 'pan', label: 'Pan', min: 1, max: 15, default: 8, help: 'Its place in the stereo outputs, 8 is the middle. Used with PAN on EACH' },
    ],
    getTitle: () => `Read the ${NAME}'s memory again; this one as it is there`,
    note: (b) => (b === 'O' ? 'Hits of one instrument over a whole song: its steps one after the other, without repeats. They play the first time a step comes.' : 'Each hit keeps its own velocity, tune and pan (Event list). Time signature: Pattern details.'),
  },
  songs: {
    label: 'Song', count: M.SONGS + M.CHAINS, slotLabel: (i) => slotText(...S.placeOf(i)),
    open: (api, i) => openSong(openState(api), i),
    read: async (api, i) => { const st = openState(api); await readMemory(api); const [what, n] = S.placeOf(i); st[what].delete(n); return openSong(st, i); },
    keep: (api, i, s) => { const st = openState(api), [what, n] = S.placeOf(i); M.keep(st, what, n, S.songBytes(s)); },
    itemKey: (i) => S.placeOf(i).join(':'),
    write: async (api, i, s) => { groove.songs.keep(api, i, s); if (!(await sendChanges(api))) throw new Error('Not sent.'); },
    // a chain's steps are songs
    patternChoices: (ctx) => { const st = stateOf(ctx), what = st.place.songs >= M.SONGS ? 'songs' : 'patterns'; return upTo(100).map((n) => [n, `${M.nameOf(what, n)} ${told(what, st) ? S.wordOf(what, itemAt(st, what, n)) : ''}`.trim()]); },
    pattern: (api, v) => { const st = openState(api); if (st.place.songs < M.SONGS) return S.patternModel(at(st)(v), tempoOf(st)); const d = itemAt(st, 'songs', v); return d ? S.songPattern(M.decodeSong(d), at(st), tempoOf(st)) : null; },
    stepPattern: (() => { let sum = 0; return (step, p, prev) => { sum = (prev ? sum : 0) + (step.tempoBy ?? 0); return { ...p, tempo: Math.max(40, Math.min(250, (p.tempo ?? 120) + sum)) }; }; })(),
    repeats: null, maxSteps: M.MAX_STEPS,
    columns: [{ key: 'levelBy', label: 'Level change', min: -99, max: 99, initial: 0 }, { key: 'tempoBy', label: 'Tempo change', min: -50, max: 50, initial: 0 }],
    slotNote: (_api, i, s) => {
      const list = [s.repeats?.length && `repeats: ${s.repeats.length}`, s.jumps?.length && `jumps: ${s.jumps.length}`, s.overdub?.hits.length && `overdub: ${s.overdub.hits.length} hits`, i >= M.SONGS && s.tempo && `tempo ${s.tempo}`].filter(Boolean);
      return list.length ? { text: `Also: ${list.join(', ')}`, title: 'Repeats, jumps, tempo and name: Pattern details. The overdub: Pattern page, Song overdubs' } : null;
    },
    note: 'SONG 00-99, then CHAIN 0-9, whose steps are songs. A change of level or tempo stays for the steps after it. The editor plays the steps once each, at one tempo, without the song\'s own repeats and jumps.',
  },
  transport: {
    tempo: { min: 40, max: 250, step: 1 }, clock: 'always',
    start: () => [[0xfa]], stop: () => [[0xfc]], cont: () => [[0xfb]],
    unitNote: `The ${NAME} plays the pattern, song or chain on its display, as stored in it. It follows the tempo here with SYNC on EXT, MIDI. While it shows SONG or CHAIN, a program change chooses one (Pattern details, Choose).`,
  },
  preview: {
    label: 'Editor plays', unitLabel: `${NAME} plays`,
    note: `Editor plays: the pattern as it is here, as notes. Each hit then sounds with the tune and pan of its key, not its own.`,
    prepare: async (api) => { openState(api); return false; },
    channel: (part) => part.channel ?? 0,
  },
  batch: {
    pending, send: sendChanges, refresh: readMemory,
    age: (api) => { const st = stateOf(api.g); return st.copy ? { text: `Read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: `The ${NAME} says nothing when its memory changes. Send reads it again first and keeps what changed there.` } : null; },
    empty: (api) => (stateOf(api.g).copy ? null : `Not read yet: press Get all, then on the stopped ${NAME} ${DUMP_STEPS}.`),
    note: `Reads the ${NAME}, puts your changes in and sends its whole memory back.`,
  },
};

// ------------------------------------------------------------------ the whole memory
const counts = (m) => ({ patterns: m.patterns.filter((d) => !M.isEmptyPattern(d)).length, songs: m.songs.filter(Boolean).length, chains: m.chains.filter(Boolean).length });
const memoryTitle = (d) => { const c = counts(M.parseDump(d)); return `${c.patterns} patterns, ${c.songs} songs, ${c.chains} chains`; };
const fact = (key, label, of, help) => ({ key, label, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => { let t = '?'; try { t = of(M.parseDump(d)); } catch { /* shown as ? */ } return { options: [[0, String(t)]] }; } });
async function replaceAll(api) {
  const m = M.parseDump(api.data);
  const r = await rewrite(api, { title: 'Replace everything', text: `Replaces all patterns, songs and chains on the ${NAME} with this memory (${memoryTitle(api.data)}). Its settings stay.`, button: 'Continue', change: () => m });
  if (r) api.toast(outcome(r)[0] ?? 'Sent and read back: the same.', r.checked && !r.diff.length ? 'good' : 'warn', 6000);
}
async function putBack(api) {
  const m = stateOf(api.g).before;
  if (!m) { api.toast(`Nothing was sent to the ${NAME} since it was connected.`, 'info', 4000); return; }
  const r = await rewrite(api, { title: 'Put back', text: `Replaces everything on the ${NAME} with the memory it had before the last send.`, button: 'Continue', change: () => m });
  if (r) api.toast(outcome(r)[0] ?? 'Put back.', r.checked && !r.diff.length ? 'good' : 'warn', 6000);
}
const memory = {
  key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', init: () => M.buildAny(M.emptyMemory()), autoLoad: false, fetchOnOpen: false, notLive: true, cols: 3, name: () => '',
  params: [
    fact('patterns', 'Patterns', (m) => `${counts(m).patterns} of 100`, 'Patterns that are not empty'), fact('songs', 'Songs', (m) => `${counts(m).songs} of 100`, 'Songs with steps'),
    fact('chains', 'Chains', (m) => `${counts(m).chains} of 10`, 'Chains with steps'), fact('free', 'Free', (m) => (M.freeBytes(m) < 0 ? `${-M.freeBytes(m)} bytes too many to send` : `${M.freeBytes(m)} bytes`), 'A hit takes 4 bytes (10 in an overdub), a song step 4'),
  ],
  fetch: async (api) => { await readMemory(api); return api.g.objectData.memory; },
  note: 'All patterns, songs and chains, as read. The sound settings are not in it. Save it in the Branch Library before big changes.',
  actions: [
    { label: `Replace everything on the ${NAME}`, title: 'Send this whole memory: it replaces all patterns, songs and chains', needs: 'reply', run: replaceAll },
    { label: 'Put back', title: `Send the memory the ${NAME} had before the last send from here`, needs: 'reply', run: putBack },
  ],
  toSyx: (d) => M.buildDump(M.parseDump(d)),
  fromSyx: (msgs) => { for (const m of msgs.filter(M.isDump)) try { return M.buildAny(M.parseDump(m)); } catch { /* the next one */ } return null; },
  ...native('memory', memoryTitle, () => M.buildAny(M.emptyMemory()), (d) => { try { M.parseDump(d); return true; } catch { return false; } }, 'Patterns and songs of another model (they do not translate as a whole)'),
};

// ------------------------------------------------------------------ monitor text, library
const whole = (raw) => { try { return M.buildAny(M.parseDump(raw)); } catch { return null; } };
function describe(raw) {
  if (!M.isOwn(raw)) return null;
  if (M.isDump(raw)) { const d = whole(raw); return d ? `${NAME} memory: ${memoryTitle(d)}` : `${NAME} memory, damaged`; }
  const x = M.liveOf(raw);
  if (x?.key) return `${NAME} ${S.INST[x.inst][0]} ${x.key.toUpperCase()} ${x.value}`;
  return x ? `${NAME} MIDI IN key ${x.note}: ${S.instName(x.inst)}` : null;
}
const libraryItems = (msgs) => msgs.filter(M.isDump).map((raw, i) => { const data = whole(raw); return data ? { key: `m${i}`, label: 'Whole memory', name: memoryTitle(data), object: 'memory', data, msgs: [raw] } : { key: `x${i}`, label: 'Memory, damaged', name: '', object: null, msgs: [raw] }; });
/** Asked before a file goes out as it is. */
const sendQuestion = (msgs) => (msgs.some(M.isDump) ? { title: 'Replace everything', text: `This replaces all patterns, songs and chains on the ${NAME}. It takes them only while it shows SYSTEM ON, EXCLUSIVE: ${PAGE}.${msgs.filter(M.isDump).every(whole) ? '' : ' This file is damaged: the unit would erase everything.'}`, ok: 'Replace everything' } : null);

const def = {
  coverage: `Edits the ${NAME}'s 24 sounds and its key map live, and its 100 patterns, 100 songs with repeats, jumps and overdubs, and 10 chains in the editor's copy of its memory. It sends and takes that memory only from its panel: the editor says when, and what to press. From its OS, revision C; checked against that OS running in an emulator, not on a real ${NAME}.`,
  sysex: { manufacturer: [0x40] },
  deviceId: false, identity: false, // its DATA DUMP CH is 1 at every power-up, and it answers no request
  gapAfter: (bytes) => (M.isDump(bytes) ? wireMs(bytes.length) + 100 : 0),
  unitSetup: [
    { name: 'SYSTEM EXCLUSIVE', value: 'ON, after every power-up', required: true, where: `${PAGE}, then >`, need: 'editing sounds and keys live, and sending patterns and songs.', more: 'It is off again each time the unit is switched on. Leave DATA DUMP CH on 1. The display must show this page when the editor sends a memory.' },
    { name: 'DATA DUMP', value: 'when the editor asks', required: true, where: 'the same page, ENTER until READY shows, ENTER', need: 'reading patterns, songs and chains, and before every Send.', more: 'Nothing on MIDI can ask for it.' },
    { name: 'MIDI CHANNEL IN', value: 'OMNI ON, or the channel chosen here', where: 'GROUP SELECT until OVERDUB shows, COMMAND SELECT 2, ENTER', need: 'playing it from the editor.' },
    { name: 'SYNC', value: 'EXT, MIDI', where: 'GROUP SELECT until OVERDUB shows, COMMAND SELECT 6, >, ENTER', need: 'the tempo of the editor when the unit plays.' },
  ],
  describe, recognise: (raw) => M.isDump(raw) && !!whole(raw), isOwn: M.isOwn, isRequest: () => false,
  simulate, libraryItems, sendQuestion, groove,
  objects: [sounds, keys, memory],
  pages: [{
    key: 'r100-details', label: 'Pattern details', icon: '☰',
    view: (root, g) => {
      let v = null, gone = false;
      import('./kawai-r100-details.js').then((m) => { if (!gone) v = m.detailsPage(root, g, def); }).catch((err) => g.error?.(err, 'Pattern details'));
      return { destroy: () => { gone = true; v?.destroy?.(); } };
    },
  }],
  panelDump: { text: `With it stopped ${DUMP_STEPS}`, quiet: 3000, expect: 1 },
  midiNotes: [
    'Notes play the instruments of the MIDI IN keys page; velocity counts by each instrument\'s SENS. Controller 7 is the volume.',
    'Program change 0-99 chooses a song while SONG is shown, 100-109 a chain while CHAIN is shown. No message chooses a pattern; song select does nothing.',
    'Start, Stop and Continue always; MIDI clock with SYNC on EXT, MIDI.',
    'Its buttons send notes and, with SYSTEM EXCLUSIVE ON, each change of LEVEL, SENS, TUNE and PAN.',
  ],
};
def._test = { stateOf, listen, readMemory, rewrite, sendChanges, pending, openState, sounds, keys, memory, groove, libraryItems };
export default def;
