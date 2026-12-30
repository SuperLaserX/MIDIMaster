// JoMoX XBase09 (1997): drum machine, analog BASS DRUM and SNARE DRUM, sampled HI HAT, 100 kits, 64 patterns whose steps
// each keep their own sounds, 10 songs. From its own OS 2.09 (PIC17C4x), run in an emulator (tools/jomox/xbase09.mjs);
// docs/devices/jomox-xbase09.md.
//
// Over MIDI: notes, controllers 100-119 (the knobs), program change (a pattern), clock, and one SysEx message, the whole
// memory (jomox-xbase09-memory.js): sent from the panel only (Midi Mode, dMP) and taken only after Midi Mode, Ld. There is
// no request and no identity. So kits, patterns and songs are kept in the editor's copy and go back as one memory.
import * as M from './jomox-xbase09-memory.js';
import * as G from './jomox-xbase09-groove.js';
import { KIT_SIZE, KIT_PARAMS, SOUNDS, CC, LEVEL_CC, LEVEL_AT, kitControllers, PATTERN_PARAMS, PATTERN_SECTIONS, PATTERN_LAYOUT, PATTERN_INFO, SETTINGS } from './jomox-xbase09-params.js';
import { initKit, toCommon, fromCommon, native } from './jomox-xbase09-translate.js';
import { simulate } from './jomox-xbase09-sim.js';

const { stateOf, itemAt } = M;
const NAME = 'XBase09';
export const DUMP_STEPS = 'press SHIFT + Midi Mode, UP until dMP shows, ENTER';
export const LOAD_STEPS = 'press SHIFT + Midi Mode, UP until Ld shows, ENTER';
const SECONDS = 21;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ the whole memory: read, change, send
function listen(api) {
  const st = stateOf(api.g);
  return (st.waiting ??= hear(api).finally(() => { st.waiting = null; }));
}
function hear(api, first = 180000) {
  const tr = api.g.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
  api.toast(`Now on the ${NAME}, stopped: ${DUMP_STEPS}. It sends for ${SECONDS} seconds.`, 'info', 20000);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { off?.(); reject(new Error(`Nothing arrived. On the ${NAME}: ${DUMP_STEPS}.`)); }, first);
    const off = tr.on('sysex', (raw) => {
      if (!M.isOurs(raw)) return;
      clearTimeout(timer); off?.();
      if (M.isDump(raw)) resolve(M.memoryOf(raw)); else reject(new Error(`The ${NAME}'s memory arrived incomplete. Nothing was changed. Send it again.`));
    });
    if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel().forEach((m) => tr._reply(m, 300)); // demo mode: dMP pressed
  });
}
const kitWord = (d) => { const s = SOUNDS.map((x) => `${{ bd: 'BD', sd: 'SD', hh: 'HH' }[x.key]} ${d[x.key === 'bd' ? 1 : x.at] >> 1}`); return s.join(', '); };
const redraw = (g) => { g.emit?.('groove-batch', { reload: true }); ['kit', 'pattern'].forEach((k) => g.emit?.('names', k)); };
function take(g, d) {
  const st = stateOf(g);
  st.g = g; st.copy = d; st.at = Date.now();
  M.settle(st);
  g.setObjectData?.('global', d.slice(M.SYSTEM, M.SYSTEM + M.SYSTEM_SIZE));
  g.setObjectData?.('memory', Uint8Array.from(d));
  redraw(g);
  return st;
}
/** Read the memory; the changes not sent stay on top. */
const readMemory = async (api) => take(api.g, await listen(api));
const needCopy = async (api) => { const st = stateOf(api.g); st.g = api.g; return st.copy ? st : readMemory(api); };

/**
 * The one way anything is stored: read the memory (nothing is sent when that fails), put in what changed, send it once the
 * unit waits for it. change(memory read) -> memory. -> { diff, checked }, or null when it was cancelled.
 */
async function rewrite(api, { title, text, button, change }) {
  const g = api.g, st = stateOf(g);
  if (!(await api.confirm(title, `${text} First the ${NAME} sends its memory: after this, on the stopped unit, ${DUMP_STEPS} (${SECONDS} seconds). Then it takes the new one.`, button))) return null;
  try {
    g.setBusy?.(1, `Waiting for the ${NAME}: Midi Mode, dMP, ENTER`);
    const now = await listen(api), next = M.sealed(change(now));
    if (!(await api.confirm('Now the way back', `On the ${NAME} ${LOAD_STEPS}. It waits for the memory; then select Send. Leave it alone for ${SECONDS} seconds: it counts, and ends on pattern P01.`, 'Send'))) { take(g, now); return null; }
    st.before = now;
    g.setBusy?.(1, `Sending to the ${NAME}: do not touch it`);
    const bytes = M.dumpOf(next);
    await g.client.send(Uint8Array.from(bytes));
    await sleep(g.transport?.sim ? 50 : bytes.length * 0.32 + 1500);
    let copy = next, diff = [], checked = false;
    if (await api.confirm('Check it?', `Sent. If the display still shows Ld, the ${NAME} did not take it: press SHIFT and send again. To compare what arrived, select Check, then ${DUMP_STEPS}.`, 'Check')) {
      copy = await listen(api); checked = true; diff = M.differences(next, copy);
    }
    if (!diff.length) M.clearEdits(st);
    // the unit keeps its own settings whatever the message says
    if (!checked) { copy = Uint8Array.from(next); copy.set(now.subarray(M.SYSTEM, M.SYSTEM + M.SYSTEM_SIZE), M.SYSTEM); M.sealed(copy); }
    take(g, copy);
    return { diff, checked };
  } finally { g.setBusy?.(0); }
}
const outcome = (r) => (r.diff.length ? [`Read back different: ${r.diff.slice(0, 8).join(', ')}${r.diff.length > 8 ? ` and ${r.diff.length - 8} more` : ''}. The changes are kept here.`] : []);
const said = (r, good) => (r.diff.length ? outcome(r)[0] : r.checked ? good : 'Sent, not read back.');
const songWord = (d) => { const n = M.decodeSong(d).length; return n ? `${n} step${n > 1 ? 's' : ''}` : '--'; };
const pending = (api) => M.pendingItems(stateOf(api.g), (what, b) => (what === 'patterns' ? G.patternWord(b) : what === 'songs' ? songWord(b) : kitWord(b)));
async function sendChanges(api) {
  const list = pending(api), st = stateOf(api.g);
  if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
  const r = await rewrite(api, { title: `Send to the ${NAME}`, text: `${list.length} change${list.length === 1 ? '' : 's'}: ${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? '...' : ''}. Everything else on it stays.`, button: 'Continue', change: (now) => M.merged(st, now) });
  if (!r) return null;
  if (!r.diff.length) api.toast(said(r, 'Sent and read back: the same.'), 'good', 3000);
  return outcome(r);
}
/** sendChanges for an object page: a difference is shown. */
const sendAction = async (api) => { const lines = await sendChanges(api); if (lines?.length) api.toast(lines[0], 'warn', 9000); api.refresh(); };
const SEND = { label: 'Send changes', title: `Read the ${NAME}, put in every change made here and on the other pages, send its memory back`, run: sendAction };
/** Keep a part in the copy, and say so on the pages. */
function keep(st, what, i, d) { M.keep(st, what, i, d); if (st.g) redraw(st.g); }
const mark = (st, what, i, word) => (st[what].has(i) ? `${word} (not sent)` : word);
const names = (st, what, list, word) => (st.copy || st[what].size ? list.map((i) => mark(st, what, i, word(itemAt(st, what, i)))) : null);
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const BANKS = ['A', 'B', 'C', 'D'];
const HERE = 'It stays in the editor until Send changes.';

// ------------------------------------------------------------------ the kit
const kit = {
  key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: KIT_SIZE, init: initKit, autoLoad: false, params: KIT_PARAMS,
  layout: [...SOUNDS.map((x) => ({ group: x.label })), { group: 'Level' }], cols: 2,
  groupInfo: Object.fromEntries([...SOUNDS.map((x) => x.label), 'Level'].map((g) => [g, { envelope: false }])),
  name: () => '', category: () => 'none', patchKinds: ['rhythm'],
  note: `Heard live in PERF mode, in the kit selected on the ${NAME}. It never says how its knobs stand: read a kit under Kits first. The levels are not part of a kit.`,
  receive: (raw, d, ctx) => {
    if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== ((ctx?.channel ?? 0) & 15)) return null;
    const at = raw[1] - CC;
    // a knob is 7 bits here: the half step the kit holds stays
    if (at < 0 || at > 19 || raw[2] === d[at < 17 ? at : LEVEL_AT + at - 17] >> 1) return null;
    const next = Uint8Array.from(d); next[at < 17 ? at : LEVEL_AT + raw[1] - LEVEL_CC] = raw[2] << 1;
    return next;
  },
  sendAll: { label: 'Send kit', build: kitControllers },
  actions: [SEND],
  slots: {
    label: 'Kits', banks: [[0, 'Kits F00-F99']], count: M.KITS, slotLabel: (_b, i) => M.AREAS.kits.name(i),
    names: (_b, ctx) => names(stateOf(ctx), 'kits', upTo(M.KITS), kitWord), namesOnOpen: false, name: kitWord,
    scanBank: async (api, _b, onName) => { const st = await readMemory(api); upTo(M.KITS).forEach((i) => onName(i, kitWord(itemAt(st, 'kits', i)))); },
    scanNote: `After this, on the stopped ${NAME}, ${DUMP_STEPS}. It sends its whole memory in ${SECONDS} seconds.`,
    note: 'Kits have no names: the list shows Pitch and the two Tunes. Edit plays the kit through the controllers; the kit selected on the unit stays. ROM kits r00-r99 are never sent: select one on the unit, Store Kit into F.., then Get all.',
    fetch: async (api, _b, i) => {
      const st = await needCopy(api), was = api.g.objectData?.kit ?? initKit(), d = Uint8Array.from(was);
      d.set(itemAt(st, 'kits', i));
      api.send(kitControllers(d, api.g.ctx));
      return d;
    },
    storeQuestion: (_b, i) => `Put this kit into ${M.AREAS.kits.name(i)}? ${HERE}`,
    store: (_b, i, ctx, d) => { keep(stateOf(ctx), 'kits', i, d.slice(0, M.KIT)); return null; },
  },
  generator: { exclude: ['Level'] },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ a pattern's steps, each with its own sounds
/** As the unit's Copy, F-P. */
async function kitIntoSteps(api) {
  const from = api.g.loadedKeys?.has('kit') ? api.g.objectData?.kit : null;
  if (!from) { api.toast('Read a kit on the Kit page first.', 'info', 4000); return; }
  if (!(await api.confirm('Kit into all steps', `The sounds of the Kit page (${kitWord(from)}) replace those of all 16 steps here. What the steps play stays.`, 'Copy'))) return;
  const d = Uint8Array.from(api.data);
  for (let k = 0; k < M.STEPS; k++) d.set(from.subarray(0, 17), k * M.STEP);
  api.g.setObjectData('pattern', d);
  api.refresh();
}
const pattern = {
  key: 'pattern', page: 'Pattern steps', icon: '♫', label: 'Pattern steps', size: M.PATTERN, init: M.initPattern, autoLoad: false, notLive: true,
  params: PATTERN_PARAMS, sections: PATTERN_SECTIONS, layout: PATTERN_LAYOUT, groupInfo: PATTERN_INFO, cols: 2,
  name: () => '', category: () => 'none',
  note: 'Everything a pattern holds, 16 steps at a time. Edit a pattern from the list, Store it, then Send changes.',
  actions: [{ label: 'Kit into all steps', title: 'Copy the Kit page\'s sounds into the 16 steps shown', run: kitIntoSteps }, SEND],
  slots: {
    label: 'Patterns', banks: BANKS.map((b, i) => [i, `Bank ${b}`]), count: M.BANK, slotLabel: (b, i) => M.AREAS.patterns.name(b * M.BANK + i),
    names: (b, ctx) => names(stateOf(ctx), 'patterns', upTo(M.BANK).map((i) => b * M.BANK + i), G.patternWord), namesOnOpen: false, name: G.patternWord,
    scanBank: async (api, b, onName) => { const st = await readMemory(api); upTo(M.BANK).forEach((i) => onName(i, G.patternWord(itemAt(st, 'patterns', b * M.BANK + i)))); },
    scanNote: kit.slots.scanNote,
    note: 'Patterns have no names: the list shows the length and the hits.',
    fetch: async (api, b, i) => Uint8Array.from(itemAt(await needCopy(api), 'patterns', b * M.BANK + i)),
    recall: (b, i, ctx) => (b * M.BANK + i < 63 ? [[0xc0 | (ctx.channel & 15), b * M.BANK + i + 1]] : null),
    storeQuestion: (b, i) => `Put these steps into ${M.AREAS.patterns.name(b * M.BANK + i)}? ${HERE}`,
    store: (b, i, ctx, d) => { keep(stateOf(ctx), 'patterns', b * M.BANK + i, d); return null; },
  },
  ...native('pattern', G.patternWord, M.PATTERN, M.initPattern, 'Patterns of another model: their notes come as a MIDI file on the Pattern page'),
};

// ------------------------------------------------------------------ the groove pages
let shown = null; // the pickers get no api: the state of the device whose pages are open
let drumCh = 0;
const openState = (api, page) => { shown = stateOf(api.g); shown.g = api.g; shown.page = page ?? shown.page; drumCh = api.g.ctx?.channel ?? 0; return shown; };
const at = (st) => (i) => itemAt(st, 'patterns', i);
const tempoOf = (st) => st.tempo ?? (st.copy ? M.tempoOf(st.copy) : 120);
const placeIn = (b, i) => Number(b) * M.BANK + i;
const openPattern = (st, n) => { st.place.patterns = n; return G.patternModel(at(st), n, tempoOf(st)); };
const slotWord = (what, n, word) => `${M.AREAS[what].name(n)} ${shown?.copy || shown?.[what].size ? word(itemAt(shown, what, n)) : ''}`.trim();
const groove = {
  pages: ['pattern', 'song'], ppq: M.TICKS,
  parts: G.patternModel(() => M.initPattern(), 0).parts,
  kits: () => G.KIT, kitsLocal: true,
  audition: (part, note, vel, ctx) => (part?.key === 'D' ? [[0x90 | (ctx.channel & 15), note, vel], [0x80 | (ctx.channel & 15), note, 0]] : []),
  patterns: {
    label: 'Pattern', banks: BANKS.map((b, i) => [i, `Bank ${b}`]), count: M.BANK,
    slotLabel: (b, i) => slotWord('patterns', placeIn(b, i), G.patternWord),
    empty: (b = 0, i = 0) => G.patternModel(() => M.initPattern(), placeIn(b, i)),
    open: (api, b, i) => openPattern(openState(api, 'pattern'), placeIn(b, i)),
    // (Start selects the pattern shown; another one chosen while it plays: now. No message selects P64)
    play: async (api, b, i, { playing = false } = {}) => { const n = placeIn(b, i); if (playing && n < 63) api.send([[0xc0 | (api.ctx.channel & 15), n + 1]]); return true; },
    read: async (api, b, i) => { const st = openState(api, 'pattern'); await readMemory(api); st.patterns.delete(placeIn(b, i)); return openPattern(st, placeIn(b, i)); },
    writable: () => true,
    keep: (api, b, i, p) => {
      const st = openState(api), r = G.patternBytes(p, at(st), placeIn(b, i));
      for (const [n, d] of r.places) M.keep(st, 'patterns', n, d);
      const lost = [r.dropped && `${r.dropped} more on a step that holds one`, r.foreign && `${r.foreign} outside the notes it has`].filter(Boolean);
      const word = lost.join(', ');
      if (word && word !== st.said) api.toast(`Not kept: ${word}.`, 'warn', 5000);
      st.said = word;
    },
    itemKey: (b, i) => `patterns:${placeIn(b, i)}`,
    write: async (api, b, i, p) => { groove.patterns.keep(api, b, i, p); return (await sendChanges(api)) ?? []; },
    grids: G.gridsOf(), lengthTicks: true, lengths: G.lengthsOf,
    limits: { grid: 1, length: 255 * 16, maxEvents: 255 * 6, velocity: [1, 127] },
    getTitle: () => `Read the ${NAME}'s memory again; this pattern as it is there`,
    note: 'A hit goes to the nearest step; loud hits (96 and up) are accents. A step has one hi-hat sound. Over 16 steps a pattern goes on in the next places of its bank. Each step\'s sounds, shuffle and Scale: Pattern steps.',
  },
  songs: {
    label: 'Song', count: M.SONGS, slotLabel: (i) => slotWord('songs', i, songWord),
    open: (api, i) => G.songModel(itemAt(openState(api, 'song'), 'songs', i)),
    read: async (api, i) => { const st = openState(api, 'song'); await readMemory(api); st.songs.delete(i); return G.songModel(itemAt(st, 'songs', i)); },
    keep: (api, i, song) => { const st = openState(api); M.keep(st, 'songs', i, M.encodeSong(song.steps, itemAt(st, 'songs', i))); },
    itemKey: (i) => `songs:${i}`,
    write: async (api, i, song) => { groove.songs.keep(api, i, song); if (!(await sendChanges(api))) throw new Error('Not sent.'); },
    patternChoices: (ctx) => { const st = stateOf(ctx); return upTo(M.PATTERNS).map((n) => [n, `${M.AREAS.patterns.name(n)} ${st.copy || st.patterns.size ? G.patternWord(itemAt(st, 'patterns', n)) : ''}`.trim()]); },
    pattern: (api, n) => { const st = openState(api); return G.patternModel(at(st), n, tempoOf(st)); },
    repeats: [1, 255], maxSteps: M.SONG_STEPS,
    slotNote: (_api, i, song) => (song?.steps.length >= M.SONG_STEPS && i < M.SONGS - 1 ? { text: `All 100 steps used: the unit reads on into So${i + 1}`, title: 'A song ends at its first free step' } : null),
    note: `Repeats: the rPt on the ${NAME}, 1 to 255.`,
  },
  transport: {
    tempo: { min: 38, max: 292, step: 1 }, clock: 'always',
    start: (ctx) => { const st = stateOf(ctx), n = st.place.patterns; return [...(st.page !== 'song' && n < 63 ? [[0xc0 | (ctx.channel & 15), n + 1]] : []), [0xfa]]; },
    stop: () => [[0xfc]], cont: () => [[0xfb]],
    unitNote: `The ${NAME} plays what it has stored, with Clock select on Mid. For a song select SONG and the song on the unit. P64 can only be selected there.`,
  },
  preview: {
    label: 'Editor plays',
    note: `The drums as notes to the ${NAME} (Midi Mode SM1), with the sounds it has now. The steps' own sounds, their shuffle, the LFOs and the three tracks are not played.`,
    prepare: async (api) => { openState(api); return false; },
    channel: (part) => (part.key === 'D' ? drumCh : null),
  },
  batch: {
    pending, send: sendChanges, refresh: readMemory,
    age: (api) => { const st = stateOf(api.g); return st.copy ? { text: `Read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: `The ${NAME} says nothing when its memory changes. Send reads it again first and keeps what changed there.` } : null; },
    empty: (api) => (stateOf(api.g).copy ? null : `Not read yet: press Get all, then on the stopped ${NAME} ${DUMP_STEPS}.`),
    note: `Reads the ${NAME}, puts your changes in and sends its whole memory back: twice ${SECONDS} seconds.`,
  },
};

// ------------------------------------------------------------------ settings and the whole memory
const global = {
  key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: M.SYSTEM_SIZE, init: () => M.initMemory().slice(M.SYSTEM, M.SYSTEM + M.SYSTEM_SIZE), autoLoad: false, notLive: true, readOnly: true, mainlib: false,
  params: SETTINGS, layout: [{ group: 'MIDI' }, { group: 'Playing' }, { group: 'Chosen' }], cols: 3, name: () => '',
  note: `As they were at the last read. The ${NAME} keeps its own settings when it takes a memory, so they are set on the unit only.`,
  fetch: async (api) => { await readMemory(api); return api.g.objectData.global; }, fetchOnOpen: false,
};
const same = (a, b) => a.every((v, i) => v === b[i]);
const EMPTY = M.initPattern(), START_KIT = M.initKit();
const hits = (d) => G.patternWord(d) !== '--';
const counts = (d) => ({
  patterns: upTo(M.PATTERNS).filter((i) => hits(M.partFrom(d, 'patterns', i))).length,
  songs: upTo(M.SONGS).filter((i) => M.decodeSong(M.partFrom(d, 'songs', i)).length).length,
  kits: new Set(upTo(M.KITS).map((i) => String(M.partFrom(d, 'kits', i).slice(0, 17)))).size,
});
const memoryTitle = (d) => { const c = counts(d); return `${c.patterns} patterns, ${c.songs} songs, ${c.kits} kits`; };
const fact = (key, label, of, help) => ({ key, label, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, String(of(counts(d)))]] }) });
async function replaceAll(api) {
  const d = Uint8Array.from(api.data);
  const r = await rewrite(api, { title: 'Replace everything', text: `Replaces all patterns, songs and kits on the ${NAME} with this memory (${memoryTitle(d)}). Its settings stay.`, button: 'Continue', change: () => Uint8Array.from(d) });
  if (r) api.toast(said(r, 'Sent and read back: the same.'), r.diff.length ? 'warn' : 'good', 6000);
}
async function putBack(api) {
  const d = stateOf(api.g).before;
  if (!d) { api.toast(`Nothing was sent to the ${NAME} since it was connected.`, 'info', 4000); return; }
  const r = await rewrite(api, { title: 'Put back', text: `Replaces everything on the ${NAME} with the memory it had before the last send.`, button: 'Continue', change: () => Uint8Array.from(d) });
  if (r) api.toast(said(r, 'Put back.'), r.diff.length ? 'warn' : 'good', 6000);
}
const memory = {
  key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', size: M.MEMORY, init: M.initMemory, autoLoad: false, notLive: true, cols: 3, name: () => '',
  params: [
    fact('patterns', 'Patterns', (c) => `${c.patterns} of 64`, 'Patterns with hits or notes'), fact('songs', 'Songs', (c) => `${c.songs} of 10`, 'Songs that hold something'),
    fact('kits', 'Kits', (c) => `${c.kits} different of 100`, 'The kits F00-F99'),
  ],
  fetch: async (api) => { await readMemory(api); return api.g.objectData.memory; }, fetchOnOpen: false,
  note: 'All patterns, songs and kits, as read. Save it in the Branch Library before big changes.',
  actions: [
    { label: `Replace everything on the ${NAME}`, title: 'Send this whole memory: it replaces all patterns, songs and kits', run: replaceAll },
    { label: 'Put back', title: `Send the memory the ${NAME} had before the last send from here`, run: putBack },
  ],
  toSyx: (d) => M.dumpOf(d),
  fromSyx: (msgs) => { const m = msgs.find(M.isDump); return m ? M.memoryOf(m) : null; },
  ...native('memory', memoryTitle, M.MEMORY, M.initMemory, 'Patterns, songs and kits of another model (they do not translate as a whole)'),
};

// ------------------------------------------------------------------ monitor text, library
const describe = (raw) => (!M.isOurs(raw) ? null : M.isDump(raw) ? `${NAME} memory: ${memoryTitle(M.memoryOf(raw))}` : `${NAME} memory, incomplete`);
/** The whole memory, each different kit and each pattern that holds something. */
const libraryItems = (msgs) => msgs.filter(M.isOurs).flatMap((raw, m) => {
  if (!M.isDump(raw)) return [{ key: `x${m}`, label: describe(raw).slice(NAME.length + 1), name: '', object: null, msgs: [raw] }];
  const d = M.memoryOf(raw), seen = new Set([String(START_KIT.slice(0, 17))]);
  const kits = upTo(M.KITS).flatMap((i) => {
    const b = M.partFrom(d, 'kits', i), k = String(b.slice(0, 17));
    if (seen.has(k)) return [];
    seen.add(k);
    const data = initKit(); data.set(b);
    return [{ key: `m${m}k${i}`, label: `Kit ${M.AREAS.kits.name(i)}`, name: kitWord(b), object: 'kit', data, msgs: [raw] }];
  });
  const patterns = upTo(M.PATTERNS).flatMap((i) => { const b = M.partFrom(d, 'patterns', i); return hits(b) && !same(b, EMPTY) ? [{ key: `m${m}p${i}`, label: `Pattern ${M.AREAS.patterns.name(i)}`, name: G.patternWord(b), object: 'pattern', data: b, msgs: [raw] }] : []; });
  return [{ key: `m${m}`, label: 'Whole memory', name: memoryTitle(d), object: 'memory', data: d, msgs: [raw] }, ...kits, ...patterns];
});

const def = {
  coverage: `Edits the ${NAME}'s kits live by its controllers. Edits its 100 kits, 64 patterns and 10 songs in the editor's copy of its memory. The unit sends and takes that memory only from its panel: the editor says what to press. Checked with its own OS 2.09 in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x31] },
  deviceId: false, identity: false, // its one message has no number of its own, and it answers no request
  unitSetup: [
    { name: 'dMP / Ld', value: 'selected when the editor asks', required: true, where: 'SHIFT + Midi Mode, {up} UP until it shows, {enter} ENTER', need: 'reading and sending patterns, songs and kits.', more: 'dMP sends the memory; Ld waits for one. With the sequencer stopped.' },
    { name: 'Midi Channel', value: 'the channel selected here', where: 'SHIFT + Midi Channel, {up} UP or {down} DOWN, {enter} ENTER', need: 'playing and editing live.' },
    { name: 'Midi Mode', value: 'SM1', where: 'SHIFT + Midi Mode, {up} UP or {down} DOWN until it shows, {enter} ENTER', need: 'playing the drums from the editor.', more: 'In SM2 ranges of notes play one drum at a pitch.' },
    { name: 'PERF', value: 'lit', need: 'hearing a kit\'s knobs.', more: 'In PATT and SONG the steps bring their own sounds.' },
    { name: 'Clock select', value: 'Mid', where: 'SHIFT + Clock select, {up} UP or {down} DOWN until it shows, {enter} ENTER', need: 'Start, Stop and the tempo from the editor.' },
  ],
  describe, recognise: M.isDump, isOwn: M.isOurs, isRequest: () => false,
  simulate, libraryItems, groove,
  objects: [kit, pattern, global, memory],
  panelDump: { text: `With the sequencer stopped ${DUMP_STEPS}. It sends for ${SECONDS} seconds`, quiet: 3000, expect: 1 },
  midiNotes: [
    'Midi Mode SM1: 36 BASS DRUM, 40 SNARE DRUM, 42 and 44 HI HAT closed and open, 37 Rim Shot, 39 Hand Clap, 49 and 50 Crash, 51 and 52 Ride, 46 and 47 noise.',
    'Midi Mode SM2: 36-51 BASS DRUM, 52-67 SNARE DRUM, 68-83 CLOSED HI HAT, 84-99 OPEN HI HAT, each at its pitch.',
    'Controllers 100-116 are the sound knobs in their order on the panel, 117-119 the levels. Pitch bend moves the BASS DRUM\'s Pitch.',
    'Program change 1-63 selects pattern P01-P63. No message selects P64 or a kit.',
  ],
};
def._test = { stateOf, kit, pattern, global, memory, groove, listen, readMemory, rewrite, sendChanges, pending, libraryItems, simulate, kitIntoSteps };
export default def;
