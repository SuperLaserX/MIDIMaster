// Akai XR10 (1989): drum machine, 65 sounds and 32 user sounds made from them, 50 preset rhythms, 99 user patterns, 20
// songs. From its own code (OS v1.1, v2.1, v2.2, uPD7810), run in an emulator (tools/akai/xr10_machine.mjs,
// check_xr10.mjs); docs/devices/akai-xr10.md.
//
// Over MIDI: notes in and out, clock out while a song plays, and one SysEx message, the BULK DUMP (akai-xr10-memory.js).
// It is sent from the panel only and taken only while the page BULK DUMP shows; the unit restarts with what it took.
// No program change, no control change, no request. So everything goes as one memory: the user sends it from the panel,
// the changes are put in, it goes back at once in the same form.
import { icon } from '../../core/ui/icons.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as M from './akai-xr10-memory.js';
import * as S from './akai-xr10-model.js';
import { SOUND_NAMES, FIXED_BANKS } from './akai-xr10-data.js';

const { pp2, stateOf } = S;
const { KIT } = M;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wireMs = (n) => n * 0.32; // DIN MIDI: 320 us a byte
export const RESTART_MS = 5000; // COMPLETE, WELCOME, then it plays again (4 s in the emulator)
const PAGE = 'press MODE until UTILITY is lit, then > until BULK DUMP shows (OS v1.1: the up arrow)';
export const SEND_STEPS = `${PAGE}, then the +/Y key`;
const ownMemory = (raw) => { try { M.parseMemory(M.memoryOf(raw)); return true; } catch { return false; } };

// -------------------------------------------------------------- the whole memory: read, change, send
function listen(api) {
  const st = stateOf(api.g);
  return (st.waiting ??= hear(api).finally(() => { st.waiting = null; }));
}
function hear(api, first = 180000) {
  const tr = api.g.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
  api.toast(`Now on the XR10: ${SEND_STEPS}. It sends for 15 seconds (OS v1.1: 45).`, 'info', 20000);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { off?.(); reject(new Error(`Nothing arrived. On the XR10: ${SEND_STEPS}.`)); }, first);
    const off = tr.on('sysex', (raw) => {
      if (!M.isUnit(raw)) return;
      clearTimeout(timer); off?.();
      if (M.isMemory(raw)) resolve(Uint8Array.from(raw)); else reject(new Error('The XR10\'s dump arrived incomplete. Nothing was changed. Send it again.'));
    });
    // demo mode: the simulated unit sends as if +/Y was pressed
    if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel().forEach((m) => tr._reply(m, 300));
  });
}
const requestMemory = async (api) => M.memoryOf(await listen(api));
const kitData = (g) => (g.loadedKeys?.has('kit') ? g.objectData?.kit : null) ?? null;
const redraw = (g) => g.emit?.('groove-batch', { reload: true });
function take(g, copy) {
  const st = stateOf(g), was = kitData(g);
  st.kitNow = () => kitData(g);
  const kit = st.copy && was ? S.merged(st, was, copy).kit : copy.kit;
  st.copy = copy; st.at = Date.now();
  for (const what of ['patterns', 'songs']) for (const [i, b] of [...st[what]]) S.keep(st, what, i, b);
  g.setObjectData?.('kit', kit);
  g.setObjectData?.('memory', M.buildMemory(copy));
}
/** Read the memory; the changes not sent stay on top. */
async function readMemory(api) {
  take(api.g, M.parseMemory(await requestMemory(api)));
  redraw(api.g);
  return stateOf(api.g);
}
const needCopy = async (api) => { const st = stateOf(api.g); return st.copy ? st : readMemory(api); };

/** Send a whole memory, wait for the restart; read it back when the user wants to: { back, diff } or null. */
async function putMemory(api, m) {
  const bytes = M.memoryMessage(M.buildMemory(m));
  await api.g.client.send(Uint8Array.from(bytes));
  await sleep(wireMs(bytes.length) + RESTART_MS);
  if (!(await api.confirm('Check it?', `Sent. The XR10 showed COMPLETE and WELCOME if it took everything ("Oops!": send again, its memory is incomplete). To compare what arrived, select Check, then: ${SEND_STEPS}.`, 'Check'))) return null;
  const back = M.parseMemory(await requestMemory(api));
  return { back, diff: S.differences(m, back) };
}
/**
 * The one way anything is stored: read the memory (nothing is written when that fails), put in what changed, send.
 * change(memory read) -> memory. -> { diff, checked } or null when it was cancelled.
 */
async function rewrite(api, { title, text, button, change }) {
  const g = api.g, st = stateOf(g);
  if (!(await api.confirm(title, `${text} First the XR10 sends its memory: after this, ${SEND_STEPS}. Leave it on that page: the editor sends the whole memory back at once (15 to 25 seconds) and the XR10 restarts.`, button))) return null;
  const busy = (t) => g.setBusy?.(1, t);
  try {
    busy('Waiting for the XR10: UTILITY, BULK DUMP, +/Y');
    const now = M.parseMemory(await requestMemory(api));
    const next = change(now);
    M.buildMemory(next); // (too full: refused here, before anything is sent)
    st.before = now;
    await sleep(500);
    busy('Sending to the XR10: do not touch it');
    const r = await putMemory(api, next);
    const copy = r?.back ?? M.parseMemory(M.buildMemory(next)), diff = r?.diff ?? [];
    if (!diff.length) S.clearEdits(st);
    st.copy = copy; st.at = Date.now();
    if (!diff.length) g.setObjectData?.('kit', copy.kit);
    g.setObjectData?.('memory', M.buildMemory(copy));
    redraw(g);
    return { diff, checked: !!r };
  } finally { g.setBusy?.(0); }
}
const outcome = (r) => (r.diff.length ? [`Read back different: ${r.diff.slice(0, 8).join(', ')}${r.diff.length > 8 ? ` and ${r.diff.length - 8} more` : ''}. The changes are kept here.`] : []);
const said = (r, good) => (r.diff.length ? outcome(r)[0] : r.checked ? good : 'Sent, not read back.');
const pending = (api) => { const g = api.g, st = stateOf(g); return S.pendingItems(st, kitData(g), () => g.setObjectData('kit', Uint8Array.from(st.copy.kit))); };
async function sendChanges(api) {
  const list = pending(api), st = stateOf(api.g);
  if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
  const faults = (m, only) => m.songs.flatMap((b, i) => { const f = b && only(i) ? S.songFault(M.decodeSong(b).steps, (n) => m.patterns[n]) : null; return f ? [`Song ${pp2(i + 1)}: ${f}`] : []; });
  const after = S.merged(st, null, st.copy), wrong = faults(after, (i) => st.songs.has(i)), silent = faults(after, (i) => !st.songs.has(i));
  if (wrong.length) throw new Error(`${wrong[0]}. The XR10 would not play it: nothing was sent.`);
  const kit = kitData(api.g);
  const r = await rewrite(api, { title: 'Send to the XR10', text: `${list.length} change${list.length === 1 ? '' : 's'}: ${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? '...' : ''}. Everything else on it stays.${silent.length ? ` Will not play any more: ${silent.slice(0, 3).join('; ')}.` : ''}`, button: 'Send', change: (now) => S.merged(st, kit, now) });
  if (!r) return null;
  if (!r.diff.length) api.toast(said(r, 'Sent and read back: the same.'), 'good', 3000);
  return outcome(r);
}
/** sendChanges for an object page: a difference is shown. */
const sendAction = async (api) => { const lines = await sendChanges(api); if (lines?.length) api.toast(lines[0], 'warn', 9000); api.refresh(); };

// -------------------------------------------------------------- the kit
const kitTitle = (d) => { let n = 0; for (let i = 0; i < 97 * M.REC; i++) if (d[i] !== S.START.kit[i]) { n++; i += M.REC - (i % M.REC) - 1; } const notes = S.soundNotes(d).filter((x) => x >= 0).length; return `${n} changed sounds, ${notes} with notes`; };
/** Notes 24-120 play sounds 1-97: every sound can be heard from the editor. */
function noteForEach(kit) {
  const k = Uint8Array.from(kit);
  for (let n = 0; n < 128; n++) k[KIT.notes + n] = n >= 24 && n < 121 ? n - 24 : 255;
  return k;
}
async function allNotes(api) {
  if (!(await api.confirm('A note for every sound', 'Notes 24 to 120 play sounds 1 to 97 in order; the notes set now are replaced (here, until Send).', 'Set'))) return;
  api.g.setObjectData('kit', noteForEach(api.data));
  api.refresh();
}
/** A card's Play button: the sound's own note. */
const playButton = (s) => ({ data, g, prev }) => {
  const note = S.soundNotes(data)[s];
  if (prev && prev.dataset.note === String(note)) return prev;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn small ghost'; b.dataset.note = String(note); b.append(icon('play'), 'Play');
  b.style.marginBottom = '10px';
  b.disabled = note < 0;
  b.title = note < 0 ? 'No incoming note plays this sound: Notes in' : `Send note ${note}. The XR10 plays its own stored sound, without the changes not sent yet`;
  b.onclick = () => { if (!g.connected) return; g.client.sendNow?.(Uint8Array.from([0x90, note, 100])); setTimeout(() => g.client.sendNow?.(Uint8Array.from([0x80, note, 0])), 200); };
  return b;
};
const soundCards = S.SECTIONS.flatMap(({ from, to }) => Array.from({ length: to - from }, (_, i) => S.cardOf(from + i)));
const uniq = (l) => [...new Set(l)];
const KIT_LAYOUT = uniq(S.KIT_PARAMS.map((p) => p.group)).map((group) => {
  const b = /^Pad bank (\d+)/.exec(group);
  return b ? { group, wide: true, rows: S.PAD_ROWS.map((row, i) => ({ label: ['Top', 'Middle', 'Bottom'][i], keys: row.map((pad) => `b${b[1] - 1}.${pad}`) })) } : { group };
});
const KIT_INFO = Object.fromEntries(soundCards.map((group, s) => [group, { draw: playButton(s), envelope: false }]));

// -------------------------------------------------------------- Head Library
const FAMILY = 'akai-xr10';
// a General MIDI drum note -> the sound of its kind
const GM = { 35: 1, 36: 0, 37: 20, 38: 11, 39: 41, 40: 12, 41: 25, 42: 22, 43: 28, 44: 23, 45: 26, 46: 24, 47: 29, 48: 27, 49: 37, 50: 30, 51: 39, 52: 38, 53: 39, 54: 51, 55: 38, 56: 55, 57: 38, 58: 47, 59: 39, 60: 43, 61: 44, 62: 45, 63: 43, 64: 46, 65: 61, 66: 60, 67: 63, 68: 62, 69: 50, 70: 50, 71: 57, 72: 57, 73: 48, 74: 49, 75: 56, 76: 56, 77: 56, 78: 59, 79: 58, 80: 53, 81: 54 };
const BANK1_NOTES = [36, 38, 49, 41, 45, 48, 42, 44, 46, 57, 55, 51, 37, 39, 60];
const sourceOf = (d, s) => (s < 65 ? s : d[KIT.src + s - 65]);
function kitToCommon(d) {
  const own = S.soundNotes(d), mapped = own.map((n, s) => [n, s]).filter(([n]) => n >= 0).sort((a, b) => a[0] - b[0]);
  // hardly a note set (OS v2.x starts with KICK 1 on all of them): pad bank 1, on the usual notes
  const list = mapped.length > 1 ? mapped : FIXED_BANKS[0].map((s, i) => [BANK1_NOTES[i], s]);
  return {
    model: COMMON_MODEL, kind: 'rhythm', name: 'XR10 kit',
    notes: list.map(([note, s]) => ({ note, label: S.soundName(s), name: SOUND_NAMES[sourceOf(d, s)], level: S.fieldOf(d, s, 'vol') / 31, pan: (S.fieldOf(d, s, 'pan') - 15) / 15, coarse: S.fieldOf(d, s, 'tune') - 26, fine: (S.fieldOf(d, s, 'fine') - 8) * 6.25, reverse: !!S.fieldOf(d, s, 'rev') })),
    extra: { family: FAMILY, model: FAMILY, kit: toBase64(d), match: hashBytes(d) },
  };
}
/** Another kit: each of its instruments becomes a user sound (66-97) on its note; the 65 fixed sounds stay as they are. */
function kitFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.kit) { r.mapped.push('the whole kit'); return { data: M.cleanKit(fromBase64(c.extra.kit)), report: r }; }
  const d = Uint8Array.from(base?.length === M.KIT_SIZE ? base : S.START.kit);
  const notes = (c?.notes ?? []).filter((x) => typeof x?.note === 'number' && x.note >= 0 && x.note < 128);
  // the General MIDI drum notes first when there are more than 32
  const list = [...notes].sort((a, b) => (GM[b.note] !== undefined) - (GM[a.note] !== undefined) || a.note - b.note).slice(0, 32);
  let exact = 0, near = 0;
  list.forEach((x, i) => {
    const s = 65 + i, name = String(x.name || x.sound || x.label || x.wave || '').replace(/^rom:/, '');
    const own = SOUND_NAMES.findIndex((n) => n.toLowerCase() === name.trim().toLowerCase()), q = own >= 0 ? own : GM[x.note] ?? nearestName(name, SOUND_NAMES);
    if (own >= 0) exact++; else near++;
    d.set([0x6a, 0, 0, 0, 0, 0xf8, 0x78, 0x1f, 0xff], s * M.REC);
    d[KIT.src + i] = Math.max(0, q);
    if (typeof x.level === 'number') S.setField(d, s, 'vol', clamp(x.level * 31, 0, 31));
    if (typeof x.pan === 'number') S.setField(d, s, 'pan', clamp(15 + x.pan * 15, 0, 30));
    const semis = (x.coarse || 0) + (x.fine || 0) / 100, tune = clamp(semis, -26, 25);
    S.setField(d, s, 'tune', tune + 26); S.setField(d, s, 'fine', clamp((semis - tune) * 16, -8, 7) + 8);
    if (Math.abs(semis - tune) > 0.5) r.approximated.push('pitches beyond -26 to +25');
    if (x.reverse) S.setField(d, s, 'rev', 1);
    d[KIT.notes + x.note] = s;
  });
  if (exact) r.mapped.push(`${exact} sound(s) by name`);
  if (near) r.approximated.push(`${near} sound(s) by the nearest kind: listen and choose`);
  if (list.length) r.mapped.push('volume, pan and tune, in user sounds 66 and up on the kit\'s notes');
  if (notes.some((x) => x.muteGroup)) r.dropped.push('groups of instruments that cut each other off');
  if (notes.length > list.length) r.dropped.push(`${notes.length - list.length} more notes (32 user sounds)`);
  return { data: M.cleanKit(d), report: tidy(r) };
}
const counts = (m) => ({ patterns: m.patterns.filter(Boolean).length, songs: m.songs.filter(Boolean).length });
const memoryTitle = (d) => { const c = counts(M.parseMemory(d)); return `${c.patterns} patterns, ${c.songs} songs`; };
const memToCommon = (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: memoryTitle(d), extra: { family: `${FAMILY}-memory`, model: FAMILY, memory: toBase64(d), match: hashBytes(d) } });
function memFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === `${FAMILY}-memory` && c.extra.memory) { r.mapped.push('the whole memory'); return { data: fromBase64(c.extra.memory), report: r }; }
  r.dropped.push('patterns and songs of another model (they do not translate)');
  return { data: Uint8Array.from(base?.length ? base : M.buildMemory(S.START)), report: r };
}

// -------------------------------------------------------------- demo mode: a unit answering as its OS does
function simulate({ full = false } = {}) {
  const demo = M.startMemory();
  demo.kit = noteForEach(demo.kit); demo.kit = M.cleanKit(demo.kit);
  if (full) demo.presets = new Uint8Array(M.PRESET_SIZE);
  const bar = (tempo, list, bars = 1) => M.encodePattern({ tempo, sig: M.sigByte(4, 4), length: 384 * bars, hits: list.flatMap(([sound, vel, ...ticks]) => ticks.map((tick) => ({ tick, sound, vel }))) });
  const eight = [0, 48, 96, 144, 192, 240, 288, 336];
  demo.patterns[0] = bar(112, [[6, 13, 0, 192, 240], [11, 12, 96, 288], [22, 9, ...eight]]);
  demo.patterns[1] = bar(112, [[6, 14, 0, 96, 192, 288], [41, 10, 96, 288], [24, 8, 48, 144, 240, 336], [55, 6, 72, 216]]);
  demo.patterns[2] = bar(112, [[27, 12, 0, 24, 48], [26, 12, 96, 120, 144], [25, 14, 192, 216, 240], [37, 15, 288]]);
  const s = (no, o) => ({ user: true, no, type: 0, times: 1, a: false, b: false, c: false, x: 0, y: 0, z: 0, ...o });
  demo.songs[0] = M.encodeSong({ tempo: 112, steps: [s(0, { user: false, no: 0 }), s(0, { c: true, times: 3 }), s(2, { x: 2 }), s(1, { times: 4 })] });
  const st = { memory: demo, page: true, notes: [], refused: 0 };
  return {
    state: st,
    panel: () => { st.page = true; return [M.memoryMessage(M.buildMemory(st.memory))]; },
    handle(b) {
      if ((b[0] & 0xf0) === 0x90 && b[2]) { const x = st.memory.kit[KIT.notes + b[1]]; if (x < 97) st.notes.push(x); return []; }
      if (b[0] !== 0xf0) return [];
      // only the BULK DUMP page takes a memory; there is no request and no identity
      if (M.isUnit(b) && st.page) { try { const m = M.parseMemory(M.memoryOf(b)); st.memory = { ...m, presets: m.presets ?? st.memory.presets }; } catch { st.refused++; } st.page = false; }
      return [];
    },
  };
}

// -------------------------------------------------------------- monitor text, library
const describe = (raw) => { if (!M.isUnit(raw)) return null; try { return `XR10 memory: ${memoryTitle(M.memoryOf(raw))}`; } catch { return 'XR10 memory (damaged or cut short)'; } };
const libraryItems = (msgs) => msgs.flatMap((raw, i) => {
  if (!ownMemory(raw)) return M.isUnit(raw) ? [{ key: `x${i}`, label: describe(raw), name: '', object: null, msgs: [raw] }] : [];
  const data = M.memoryOf(raw), kit = M.parseMemory(data).kit;
  return [{ key: `m${i}`, label: 'Whole memory', name: memoryTitle(data), object: 'memory', data, msgs: [raw] }, { key: `k${i}`, label: 'Kit', name: kitTitle(kit), object: 'kit', data: kit, msgs: [raw] }];
});

// -------------------------------------------------------------- the groove pages
// the pickers get no api: the pages' last opened device gives the names (one is open at a time)
let shown = null;
const openState = (api) => (shown = stateOf(api.g));
const now = () => shown ?? stateOf(S.START);
/** The rows of a part of the drum grid. The page keeps this object: its map is worked out each time, for the pattern open now. */
function kits(key, api) {
  const st = api?.g ? stateOf(api.g) : now(), part = S.PARTS.find((x) => x[0] === key);
  return { key, label: part?.[2] ?? '',
    get map() { const kit = S.kitNow(st); return (S.rowsOf(kit, st.used ?? [])[key] ?? []).map(({ note, sound }) => ({ note, pad: '', sound: S.soundText(sound, kit), label: S.soundText(sound, kit) })); },
    ...(key === 'X' ? { note: 'No incoming note plays these sounds, so the editor cannot sound them; the XR10 itself does. Kit, Notes in sets the notes.' } : {}) };
}
const openPattern = (st, i) => { const p = S.patternModel(S.patternAt(st, i), st); st.used = S.usedIn(p); return p; };
const setSong = (st, i, song) => { st.song = { i, song }; return song; };
const groove = {
  pages: ['pattern', 'song'], ppq: M.TICKS,
  parts: [{ key: 'M', label: 'Used', kind: 'drum', channel: 0, kit: 'M' }],
  kits,
  audition: (part) => (part?.key === 'X' ? [] : null),
  patterns: {
    label: 'Pattern', banks: [['U', 'User patterns']], count: M.PATTERNS,
    slotLabel: (_b, i) => `${pp2(i + 1)} ${shown ? S.patternWord(S.patternAt(shown, i)) : ''}`.trim(),
    empty: () => S.patternModel(null, now()),
    open: (api, _b, i) => openPattern(openState(api), i),
    read: async (api, _b, i) => { const st = await readMemory(api); st.patterns.delete(i); return openPattern(st, i); }, // Get: as the unit has it
    writable: () => true,
    keep: (api, _b, i, p) => {
      const n = p.events.filter((e) => e.note !== undefined).length, st = stateOf(api.g);
      if (n > M.MAX_HITS) api.toast(`A pattern holds ${M.MAX_HITS} hits: the last ${n - M.MAX_HITS} are not kept.`, 'warn', 5000);
      S.keep(st, 'patterns', i, S.patternBytes(n > M.MAX_HITS ? { ...p, events: p.events.filter((e) => e.note !== undefined).slice(0, M.MAX_HITS) } : p, st));
      // a MIDI file brought sounds the part "Used" has no row for: open it again, with them
      const rows = S.rowsOf(S.kitNow(st), st.used ?? []).M; if (p.events.some((e) => e.part === 'M' && !rows.some((r) => r.note === e.note) && p.notesOf?.includes(e.note))) setTimeout(() => redraw(api.g), 0);
    },
    itemKey: (_b, i) => `pat:${i}`,
    write: async (api, _b, i, p) => { groove.patterns.keep(api, 'U', i, p); return (await sendChanges(api)) ?? []; },
    grids: [[96, '1/4'], [64, '1/6'], [48, '1/8'], [32, '1/12'], [24, '1/16'], [16, '1/24'], [12, '1/32'], [8, '1/48'], [1, '1/384']],
    lengthTicks: true,
    lengths: (p) => { const [n, d] = S.sigFor(p.timeSig), bar = M.sigOf(M.sigByte(n, d)).bar; const l = [1, 2, 3, 4].map((b) => [b * bar, `${b} bar${b > 1 ? 's' : ''}`]); return l.some(([t]) => t === p.length) ? l : [...l, [p.length, `${(p.length / bar).toFixed(1)} bars`]]; },
    limits: { grid: 1, length: 4 * 4 * M.TICKS, maxEvents: M.MAX_HITS, velocity: [1, 127] },
    getTitle: () => 'Read the XR10\'s memory again; this pattern as it is there',
    note: () => 'Hits have 16 loudnesses. The other parts hold the sounds the pattern does not use yet. Patterns have no names. Pattern list: time signature, copy, delete. A pattern without hits is deleted.',
  },
  songs: {
    label: 'Song', count: M.SONGS, slotLabel: (i) => `${pp2(i + 1)} ${shown ? S.songWord(S.songAt(shown, i)) : ''}`.trim(),
    read: async (api, i) => { const st = await readMemory(api); st.songs.delete(i); return setSong(st, i, S.songModel(S.songAt(st, i))); },
    open: (api, i) => { const st = openState(api); return setSong(st, i, S.songModel(S.songAt(st, i))); },
    keep: (api, i, song) => {
      const st = stateOf(api.g), tempo = S.songTempo(st, i), before = S.songNote(st, st.song?.song, tempo)?.text;
      S.keep(st, 'songs', i, S.songBytes(song, tempo));
      setSong(st, i, song);
      // the line about the song is drawn with the page: again when it changed, or a new step has nothing chosen yet
      if (!S.wholeSteps(song.steps) || S.songNote(st, song, tempo)?.text !== before) setTimeout(() => redraw(api.g), 0);
    },
    itemKey: (i) => `song:${i}`,
    write: async (api, i, song) => { const st = stateOf(api.g); S.keep(st, 'songs', i, S.songBytes(song, S.songTempo(st, i))); if (!(await sendChanges(api))) throw new Error('Not sent.'); },
    patternChoices: (ctx) => S.PATTERN_CHOICES(stateOf(ctx)),
    // the step gives the pattern (its type, times and repeats): stepPattern
    pattern: (api, v) => ({ ...S.stepPlays(stateOf(api.g), { pattern: v, type: 0 }), length: 0, events: [] }),
    stepPattern: (step) => { const { i, song } = now().song ?? {}, k = song?.steps.indexOf(step) ?? -1; return k < 0 ? S.stepPlays(now(), step) : S.stepPattern(now(), song.steps, k, S.songTempo(now(), i)); },
    maxSteps: M.MAX_STEPS,
    columns: [
      { key: 'type', label: 'Type (presets)', options: [[0, 'IN intro'], [1, 'vA variation A, bar 1'], [2, 'Va variation A, bar 2'], [3, 'vB variation B, bar 1'], [4, 'Vb variation B, bar 2'], [5, 'vC variation C, bar 1'], [6, 'Vc variation C, bar 2'], [7, 'FA fill A'], [8, 'FB fill B'], [9, 'FC fill C'], [10, 'BR break'], [11, 'EN ending']] },
      { key: 'times', label: 'Times', options: Array.from({ length: 8 }, (_, i) => [i + 1, i ? `*${i + 1}` : '1']) },
      { key: 'open', label: 'Repeat from', options: [[0, ''], [1, '('], [2, '<'], [3, '< ('], [4, '['], [5, '[ ('], [6, '[ <'], [7, '[ < (']] },
      ...[['x', ')'], ['y', '>'], ['z', ']']].map(([key, m]) => ({ key, label: `to ${m}`, options: [[0, ''], [2, `${m}2`], [3, `${m}3`], [4, `${m}4`]] })),
    ],
    tempo: (api, i) => S.songTempo(stateOf(api.g), i),
    setTempo: (api, i, bpm) => {
      const st = stateOf(api.g), b = S.songAt(st, i), v = clamp(bpm, 40, 295);
      if (b) { const x = Uint8Array.from(b); x[0] = v - 40; S.keep(st, 'songs', i, x); } else st.tempos.set(i, v);
    },
    slotNote: (api, i, song) => S.songNote(stateOf(api.g), song, S.songTempo(stateOf(api.g), i)),
    note: 'Repeats nest: [ outside, then <, ( inside. A repeat ends with how often it is played, 2 to 4. User patterns have no type.',
  },
  transport: {
    tempo: { min: 40, max: 295, step: 1 }, unit: false, clock: 'none',
  },
  preview: {
    label: 'Editor plays',
    note: 'The pattern or song as it is here, sent as notes to the XR10, with the sounds stored in it.',
    prepare: async (api) => {
      const st = await needCopy(api);
      if (S.soundNotes(S.kitNow(st)).filter((n) => n >= 0).length < 2) api.toast('Only one sound has an incoming note: the rest stays silent. Kit, "A note for every sound", then Send.', 'warn', 8000);
      return true;
    },
    preparing: 'Getting the XR10 ready',
    channel: (part) => (part.key === 'X' ? null : 0),
  },
  batch: {
    pending,
    send: sendChanges,
    refresh: readMemory,
    age: (api) => { const st = stateOf(api.g); return st.copy ? { text: `Read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: 'The XR10 says nothing when its memory changes. Send reads it again first and keeps what changed there.' } : null; },
    empty: (api) => (stateOf(api.g).copy ? null : `Not read yet: press Get all, then on the XR10 ${SEND_STEPS}.`),
    note: 'Reads the XR10, puts your changes in and sends its whole memory back; it restarts.',
  },
};

// -------------------------------------------------------------- the memory page
const fact = (key, label, get, help) => ({ key, label, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => { let t = '?'; try { t = get(M.parseMemory(d)); } catch { /* shown as ? */ } return { options: [[0, String(t)]] }; } });
const FACTS = [
  fact('patterns', 'Patterns', (m) => `${counts(m).patterns} of 99`, 'User patterns that hold something'),
  fact('songs', 'Songs', (m) => `${counts(m).songs} of 20`, 'Songs that hold something'),
  fact('free', 'Free for patterns', (m) => `${M.free(m)} of ${M.HEAP_SIZE} bytes`, `A hit takes 2 bytes, more with a long gap after it. Under ${M.RECORD_NEEDS} bytes the XR10 itself records nothing more`),
  fact('presets', 'Preset rhythms 28-50', (m) => (m.presets ? 'in this dump' : 'not in this dump'), 'They live in its battery memory and leave only in a full dump: the 0 key in place of +/Y (OS v1.1: always). Keep one: they are lost for good with the battery'),
];
async function replaceAll(api) {
  const m = M.parseMemory(api.data), c = counts(m);
  const r = await rewrite(api, { title: 'Replace everything', text: `Replaces all user patterns, songs, sounds, pad banks and notes on the XR10 with this memory (${c.patterns} patterns, ${c.songs} songs)${m.presets ? ' and its preset rhythms 28-50' : ''}.`, button: 'Replace everything', change: () => m });
  if (r) api.toast(said(r, 'Sent and read back: the same.'), r.diff.length ? 'warn' : 'good', 6000);
}
async function putBack(api) {
  const m = stateOf(api.g).before;
  if (!m) { api.toast('Nothing was sent to the XR10 since it was connected.', 'info', 4000); return; }
  const r = await rewrite(api, { title: 'Put back', text: 'Replaces everything on the XR10 with the memory it had before the last send.', button: 'Put back', change: () => m });
  if (r) api.toast(said(r, 'Put back.'), r.diff.length ? 'warn' : 'good', 6000);
}
const listsPage = {
  key: 'xr10-lists', label: 'Pattern list', icon: '☰',
  view: (root, g) => {
    let v = null, gone = false;
    import('./akai-xr10-lists.js').then((m) => { if (!gone) v = m.listsPage(root, g, def); }).catch((err) => g.error?.(err, 'Pattern list'));
    return { destroy: () => { gone = true; v?.destroy?.(); } };
  },
};

const def = {
  coverage: 'Edits the XR10\'s 97 sounds, pad banks 6-10, MIDI notes, 99 user patterns and 20 songs. The unit sends and takes its memory only from its BULK DUMP page: the editor says what to press. Checked with its own OS (v1.1, v2.1, v2.2) in an emulator, not on hardware.',
  sysex: { manufacturer: [0x47], model: 0x4d },
  unitSetup: [
    { name: 'Page BULK DUMP', value: 'shown', required: true, where: 'MODE until UTILITY is lit, then > (OS v1.1: the {up} up arrow)', need: 'reading and sending its memory.', more: '+/Y sends the memory; it takes one only while this page shows. It restarts after each one it takes, and leaves the page.' },
    { name: 'MIDI RX CH.', value: 'OMNI or 1', where: 'MODE until UTILITY is lit, then >', need: 'playing sounds and patterns from the editor.', more: 'It is OMNI each time the XR10 is switched on.' },
  ],
  describe,
  recognise: ownMemory,
  isOwn: M.isUnit,
  isRequest: () => false,
  simulate,
  libraryItems,
  pages: [listsPage],
  groove,
  objects: [
    {
      key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: M.KIT_SIZE, autoLoad: false, init: () => Uint8Array.from(S.START.kit), notLive: true,
      fetch: async (api) => { api.g.loadedKeys?.delete?.('kit'); await readMemory(api); return api.g.objectData.kit; },
      params: S.KIT_PARAMS,
      sections: [...S.SECTIONS.map(({ key, label }) => ({ key, label })), { key: 'banks', label: 'Pad banks' }, { key: 'in', label: 'Notes in' }, { key: 'out', label: 'Notes out' }],
      layout: KIT_LAYOUT, groupInfo: KIT_INFO, cols: 3,
      name: () => '', category: () => 'none', patchKinds: ['rhythm'],
      toCommon: kitToCommon, fromCommon: kitFromCommon,
      note: 'Changes wait here until Send changes: the XR10 takes its sounds only with its whole memory.',
      actions: [
        { label: 'Send changes', title: 'Read the XR10, put in every change made here and on the other pages, send it back', run: sendAction },
        { label: 'A note for every sound', title: 'Notes 24-120 play sounds 1-97, so that the editor can play them all', run: allNotes },
      ],
      fromSyx: (msgs) => { const m = msgs.find(ownMemory); return m ? M.parseMemory(M.memoryOf(m)).kit : null; },
    },
    {
      key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', init: () => M.buildMemory(S.START), params: FACTS, cols: 3, notLive: true,
      name: () => '',
      fetch: async (api) => { await readMemory(api); return api.g.objectData.memory; },
      note: 'All user patterns, songs, sounds, pad banks and notes, as read. Save it in the Branch Library before big changes.',
      actions: [
        { label: 'Replace everything on the XR10', title: 'Send this whole memory: it replaces all patterns, songs and sounds', run: replaceAll },
        { label: 'Put back', title: 'Send the memory the XR10 had before the last send from here', run: putBack },
      ],
      toSyx: (d) => M.memoryMessage(d),
      fromSyx: (msgs) => { const m = msgs.find(ownMemory); return m ? M.memoryOf(m) : null; },
      toCommon: memToCommon, fromCommon: memFromCommon,
    },
  ],
  panelDump: { text: `${SEND_STEPS}. The 0 key in place of +/Y also sends preset rhythms 28-50 (OS v2.x)`, quiet: 3000, expect: 1 },
  midiNotes: [
    'Notes play the sounds set on Kit, Notes in, on every channel (MIDI RX CH. OMNI) or the one set on the unit. OS v2.x starts with KICK 1 on every note.',
    'No program change and no control change. The clock goes out only while a song plays (MIDI CLOCK ON).',
    'PROTECT, the MIDI channels, MIDI CLOCK and XR10 SOUND are not in the dump, and start over when it is switched on.',
  ],
};
def._test = { simulate, libraryItems, kitToCommon, kitFromCommon, memToCommon, memFromCommon, rewrite, readMemory, sendChanges, pending, noteForEach };
export default def;
