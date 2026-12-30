// Alesis SR-16 (1991): 16 bit drum machine, 233 sounds, 12 pads, 50 preset and 50 user patterns (A and B, each with a
// main part and a fill), 100 songs, 50 user and 50 preset drum sets. From its own code, OS v1.04 (8031), run in an
// emulator (tools/alesis/emu/sr16_units.mjs, check_sr16.mjs); docs/devices/alesis-sr16.md has the details.
//
// Over MIDI (F0 00 00 0E 05 <op> ... F7, no channel, no checksum) the unit
//   07 sends its whole memory (00) while it is stopped and no key is held, and takes one (00): it writes it as it
//      arrives and restarts;
//   0A sends the drum set that plays now (08) and takes one (08), heard at once;
//   09 says that it is there; 05 one pattern or song into the selected place (added to what is there: not used here).
// So the current drum set is edited live, and everything that is stored (patterns, songs, user sets, settings) goes
// as one memory: the editor reads it, puts the changes in, sends it back and reads it again.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import { padLabel } from './drum-pads.js';
import { SOUNDS, RESET_HEAD } from './alesis-sr16-data.js';
import * as M from './alesis-sr16-memory.js';
import * as S from './alesis-sr16-model.js';
import { withFirmware } from './firmware-presets.js';
import { memoryReads } from '../generic/groove/keep.js';

const { msg, pp2, stateOf } = S;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wireMs = (n) => n * 0.32; // DIN MIDI: 320 us a byte
export const RESTART_MS = 3500; // the unit's own start-up after it took a memory (3.4 s in the emulator)

// ---------------------------------------------------------------- the whole memory: read, change, send, read back
async function requestMemory(api) {
  try {
    const r = await api.g.client.request(Uint8Array.from(msg.memory()), { match: (_m, raw) => M.isMemory(raw), timeout: 20000 });
    return M.memoryOf(r.raw ?? r);
  } catch (err) {
    if (err?.cancelled) throw err;
    throw new Error('The SR-16 did not send its memory. Stop it, let go of its keys, and check that MIDI goes both ways.');
  }
}
const setupData = (g) => (g.loadedKeys?.has('setup') ? g.objectData?.setup : null) ?? null;
const redraw = (g) => g.emit?.('groove-batch', { reload: true });

/** Read the memory; the changes not sent stay on top. */
export async function readMemory(api) {
  const g = api.g, st = stateOf(g);
  const mem = await requestMemory(api);
  const copy = M.parseMemory(mem), was = setupData(g);
  const setup = st.copy && was ? S.setupOf(S.merged(st, was, copy).head) : S.setupOf(copy.head);
  st.copy = copy; st.at = Date.now();
  for (const kind of ['patterns', 'songs', 'sets']) for (const [i, b] of [...st[kind]]) S.keep(st, kind, i, b);
  g.setObjectData?.('setup', setup);
  g.setObjectData?.('memory', mem);
  redraw(g);
  return st;
}
const needCopy = async (api) => { const st = stateOf(api.g); return st.copy ? st : readMemory(api); };

/** Send a whole memory, wait for the restart, read it back: what differs (texts). */
async function putMemory(api, m) {
  const bytes = M.memoryMessage(M.buildMemory(m));
  await api.g.client.send(Uint8Array.from(bytes));
  await sleep(wireMs(bytes.length) + RESTART_MS);
  let up = false;
  // (asked for its drum set, not op 09: with MIDITHRU on it passes that request on and leaves its answer out)
  for (let i = 0; i < 12 && !up; i++) {
    try { await api.g.client.request(Uint8Array.from(msg.currentSet()), { match: (_m, raw) => S.isSet(raw), timeout: 1500 }); up = true; } catch (err) { if (err?.cancelled) throw err; }
  }
  if (!up) throw new Error('The SR-16 did not answer after it was sent its memory. Look at its display, then use Get all. Memory > Put back sends the memory it had before.');
  const back = M.parseMemory(await requestMemory(api));
  return { back, diff: S.differences(m, back) };
}
function busyPlaying(g) {
  const st = stateOf(g);
  if (st.playing || st.previewing) throw new Error('Stop playing first: the SR-16 takes its memory only undisturbed.');
}
/**
 * The one way anything is stored: read the memory (nothing is written when that fails), put in what changed, send,
 * read back. change(memory read) -> memory. -> { diff } or null when it was cancelled.
 */
export async function rewrite(api, { title, text, button, change, whole = false }) {
  const g = api.g, st = stateOf(g);
  busyPlaying(g);
  if (!(await api.confirm(title, `${text} The SR-16 is read first, takes its whole memory (up to 30 seconds in all) and restarts in song mode. Leave it alone meanwhile, and send it no other MIDI.`, button))) return null;
  const busy = (t) => g.setBusy?.(1, t);
  try {
    busy('Reading the SR-16');
    const now = M.parseMemory(await requestMemory(api));
    const next = change(now);
    // (a memory somebody filled on the unit itself may be over it: then only what makes it worse is refused)
    if (!whole && M.heapFree(next) < Math.min(0, M.heapFree(now))) throw new Error(`Too full, nothing was sent: the SR-16 needs as much free memory as its longest pattern takes, or it spoils that pattern when it is selected. Clear or shorten patterns: ${-M.heapFree(next)} bytes too many.`);
    st.before = now;
    busy('Sending to the SR-16');
    const { back, diff } = await putMemory(api, next);
    st.copy = back; st.at = Date.now();
    if (!diff.length) { S.clearEdits(st); g.setObjectData?.('setup', S.setupOf(back.head)); }
    g.setObjectData?.('memory', M.buildMemory(back));
    redraw(g);
    return { diff };
  } finally { g.setBusy?.(0); }
}
const outcome = (r) => (r.diff.length ? [`Read back different: ${r.diff.slice(0, 8).join(', ')}${r.diff.length > 8 ? ` and ${r.diff.length - 8} more` : ''}. The changes are kept here.`] : []);
const pending = (api) => {
  const st = stateOf(api.g);
  return S.pendingItems(st, setupData(api.g), () => api.g.setObjectData('setup', S.setupOf(st.copy.head)));
};
async function sendChanges(api) {
  const list = pending(api), st = stateOf(api.g);
  if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
  const setup = setupData(api.g);
  const r = await rewrite(api, { title: 'Send to the SR-16', text: `${list.length} change${list.length === 1 ? '' : 's'}: ${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? '...' : ''}. Everything else on it stays.`, button: 'Send', change: (now) => S.merged(st, setup, now) });
  if (!r) return null;
  if (!r.diff.length) api.toast('Sent and read back: the same.', 'good', 3000);
  return outcome(r);
}
/** sendChanges for an object page: a difference is shown. */
const sendAction = async (api) => { const lines = await sendChanges(api); if (lines?.length) api.toast(lines[0], 'warn', 9000); api.refresh(); };

// ---------------------------------------------------------------- the drum set that plays now
const sendSet = (_v, _ctx, d) => msg.set(d);
const live = { send: sendSet, sendKey: 'set' };
const SOUND_OPTIONS = SOUNDS.map((_, i) => [i, S.soundText(i)]);
const opts = (list) => list.map((t, i) => [i, t]);
const TUNING = Array.from({ length: 8 }, (_, i) => [i, i > 4 ? `+${i - 4}` : String(i - 4)]);
const SET_PARAMS = S.PADS.map(([pad], p) => {
  const base = { group: pad, ...live }, l = (t) => `${pad} ${t}`;
  return [
    { ...base, key: `p${p}.sound`, label: l('sound'), offset: 3 * p, options: SOUND_OPTIONS },
    { ...base, key: `p${p}.vol`, label: l('volume'), offset: 3 * p + 1, bits: 7, shift: 0, min: 0, max: 99 },
    { ...base, key: `p${p}.pan`, label: l('panning'), offset: 3 * p + 2, shift: 5, bits: 3, options: S.PAN },
    { ...base, key: `p${p}.tune`, label: l('tuning'), offset: 3 * p + 2, shift: 0, bits: 3, options: TUNING },
    { ...base, key: `p${p}.assign`, label: l('assign mode'), offset: 3 * p + 2, shift: 3, bits: 2, options: opts(S.ASSIGN) },
    { ...base, key: `p${p}.out`, label: l('output'), offset: 3 * p + 1, shift: 7, bits: 1, options: opts(S.OUTPUTS) },
  ];
}).flat();
const setParam = new Map(SET_PARAMS.map((p) => [p.key, p]));
const setTitle = (d) => `${SOUNDS[d[0]] ?? '?'} / ${SOUNDS[d[3]] ?? '?'}`;
const kitTable = {
  label: 'Pads', keepOrder: true, octave: -2,
  maps: (d, _ctx, g) => {
    const notes = g ? S.padNotes(stateOf(g)) : S.DEFAULT_NOTES;
    return [{ key: notes.join('.'), label: '12 pads', kit: { label: '', notes: S.PADS.map(([pad], p) => ({ note: notes[p], label: pad, title: SOUNDS[d[3 * p]] ?? '' })) } }];
  },
  columns: [
    { key: 'sound', label: 'Sound', help: 'The sound, by its number and name as the display shows them' },
    { key: 'vol', label: 'Volume', help: '00-99', dims: true },
    { key: 'pan', label: 'Panning', help: 'Seven places from left to right' },
    { key: 'tune', label: 'Tuning', help: 'Semitones, -4 to +3' },
    { key: 'assign', label: 'Assign mode', help: 'MULTI: hits overlap. SINGLE: the pad cuts itself off. GROUP1, GROUP2: pads of the same group cut each other off (hi-hats)' },
    { key: 'out', label: 'Output', help: 'MAIN or AUX outputs' },
  ],
  param: (key, col, note) => { const p = key.split('.').indexOf(String(note)); return p < 0 ? null : setParam.get(`p${p}.${col}`); },
  channel: (_k, g) => S.channelOf(stateOf(g)),
  playTitle: 'Play a pad on the SR-16 when its name is clicked (needs DRUM IN on)',
};
async function storeSet(api) {
  const st = await needCopy(api);
  const r = await api.form('Store in a user set', [{ key: 'to', label: 'User set', type: 'select', value: '0', options: Array.from({ length: S.SETS }, (_, i) => ({ value: String(i), label: `${pp2(i)}  ${setTitle(S.setAt(st, i))}` })) }], 'Store');
  if (!r) return;
  S.keep(st, 'sets', Number(r.to), S.cleanSet(api.data));
  redraw(api.g);
  await sendAction(api);
}

// ---------------------------------------------------------------- Head Library
const FAMILY = 'alesis-sr16';
function setToCommon(d) {
  return {
    model: COMMON_MODEL, kind: 'rhythm', name: setTitle(d),
    notes: S.PADS.map(([pad, note], p) => { const b = d[3 * p + 2], a = (b >> 3) & 3; return { note, label: pad, name: SOUNDS[d[3 * p]] ?? '', level: (d[3 * p + 1] & 0x7f) / 99, pan: (3 - (b >> 5)) / 3, coarse: (b & 7) - 4, muteGroup: a > 1 ? a - 1 : 0 }; }),
    extra: { family: FAMILY, model: FAMILY, set: toBase64(d), match: hashBytes(d) },
  };
}
// the notes (General MIDI) that suit each pad, and the sounds of its kind (S.KIND)
const PAD_FROM = [[36, 35], [38, 40], [42, 44], [46], [39, 37], [67, 68, 64, 63, 62], [48, 50], [45, 47], [41, 43], [51, 53, 59], [49, 57, 55, 52], [65, 66, 60, 61, 56, 54, 70, 69]];
function setFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.set) { r.mapped.push('the whole drum set'); return { data: S.cleanSet(fromBase64(c.extra.set)), report: r }; }
  const d = Uint8Array.from(base?.length === S.SET_SIZE ? base : S.plainSet());
  const notes = (c?.notes ?? []).filter((n) => typeof n?.note === 'number');
  const used = new Set();
  let exact = 0, near = 0;
  PAD_FROM.forEach((want, p) => {
    const n = want.map((k) => notes.find((x) => x.note === k)).find(Boolean);
    if (!n) return;
    used.add(n);
    const name = String(n.name || n.sound || n.label || n.wave || '').replace(/^rom:/, '');
    const all = SOUNDS.findIndex((s) => s.toLowerCase() === name.trim().toLowerCase());
    if (all >= 0) { d[3 * p] = all; exact++; } else {
      const [lo, hi, usual] = S.KIND[p];
      const k = nearestName(name, SOUNDS.slice(lo, hi + 1));
      d[3 * p] = k >= 0 ? lo + k : usual; near++;
    }
    if (typeof n.level === 'number') d[3 * p + 1] = (d[3 * p + 1] & 0x80) | clamp(n.level * 99, 0, 99);
    const pan = typeof n.pan === 'number' ? clamp(3 - n.pan * 3, 0, 6) : d[3 * p + 2] >> 5;
    const semis = (n.coarse || 0) + (n.fine || 0) / 100, tune = clamp(semis, -4, 3) + 4;
    if (Math.abs(semis - (tune - 4)) >= 0.5) r.approximated.push('tunings beyond -4 to +3 semitones');
    const mode = n.muteGroup === 1 || n.muteGroup === 2 ? n.muteGroup + 1 : 0;
    d[3 * p + 2] = (pan << 5) | (mode << 3) | tune;
  });
  if (exact) r.mapped.push(`${exact} sound(s) by name`);
  if (near) r.approximated.push(`${near} sound(s) by the nearest name or kind: listen and choose`);
  if (used.size) r.mapped.push('volume, pan and tuning of each pad');
  if (notes.length > used.size) r.dropped.push(`${notes.length - used.size} more notes (the SR-16 has 12 pads)`);
  return { data: d, report: tidy(r) };
}
const counts = (m) => ({ patterns: m.patterns.filter(Boolean).length, songs: m.songs.filter(Boolean).length });
const memoryTitle = (d) => { const c = counts(M.parseMemory(d)); return `${c.patterns} patterns, ${c.songs} songs`; };
function memToCommon(d) {
  return { model: COMMON_MODEL, kind: 'sequence', name: memoryTitle(d), extra: { family: `${FAMILY}-memory`, model: FAMILY, memory: toBase64(d), match: hashBytes(d) } };
}
function memFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === `${FAMILY}-memory` && c.extra.memory) { r.mapped.push('the whole memory'); return { data: fromBase64(c.extra.memory), report: r }; }
  r.dropped.push('patterns and songs of another model (they do not translate)');
  return { data: Uint8Array.from(base?.length ? base : M.buildMemory(S.emptyMemory())), report: r };
}
const isRawMemory = (raw) => { if (!M.isMemory(raw)) return false; try { M.parseMemory(M.memoryOf(raw)); return true; } catch { return false; } };

// ---------------------------------------------------------------- demo mode: a unit answering as its OS does
/** Six patterns of our own: a beat in eighths, busier from one to the next, with a short fill. */
function demoPattern(i) {
  const beats = 8, main = [], fill = [], hit = (list, tick, pad, vel) => list.push({ tick, pad, vel });
  for (let e = 0; e < 2 * beats; e++) {
    const tick = e * 48, q = e % 8;
    if (q === 0 || q === 4 + (i % 3)) hit(main, tick, 0, 6);
    if (q === 2 || q === 6) hit(main, tick, 1, 6);
    hit(main, tick, i & 1 && q === 7 ? 3 : 2, e & 1 ? 3 : 5);
    if (i > 2 && q === 3) hit(main, tick + 24, 5, 3);
    if (e < 2 * beats - 4) { if (q === 0) hit(fill, tick, 0, 6); if (q === 2 || q === 6) hit(fill, tick, 1, 6); hit(fill, tick, 2, 4); } else hit(fill, tick, 6 + (e % 3), 5);
  }
  hit(fill, 0, 10, 6);
  return M.encodePattern({ name: `DEMO ${i + 1}`, beats, kit: i, main, fill });
}
function simulate() {
  const demo = S.emptyMemory();
  demo.patterns = demo.patterns.map((_, i) => (i < 6 ? demoPattern(i) : null));
  demo.songs[0] = M.encodeSong({ name: 'DEMO', tempo: 118, steps: [{ preset: 0, number: 0, b: 0, fill: null }, { preset: 0, number: 0, b: 1, fill: 480 }, { preset: 1, number: 7, b: 0, fill: null }] });
  for (let i = 0; i < S.SETS; i++) demo.head.set(S.plainSet(i), 0x86f8 - M.BASE + 36 * i);
  const st = { memory: demo, set: S.plainSet(), selected: 0, playing: false, refused: 0 };
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf3) { st.selected = b[1] % 100; return []; }
      if (b[0] === 0xfa || b[0] === 0xfb) { st.playing = !!st.memory.head[0x82de - M.BASE]; return []; }
      if (b[0] === 0xfc) { st.playing = false; return []; }
      if (b[0] === 0xf0 && b[1] === 0x7e) return []; // it knows no identity request
      if (!M.isUnit(b)) return null;
      if (b[5] === 0x07) return st.playing ? [] : [M.memoryMessage(M.buildMemory(st.memory))];
      if (b[5] === 0x0a) return [msg.set(st.set)];
      if (b[5] === 0x08 && b.length === 79) { st.set = S.setOf(b); return []; }
      if (b[5] === 0x09 && b[6] === 0) return [[...S.HDR, 0x09, 0x01, 0xf7]];
      if (b[5] === 0x00) { try { st.memory = M.parseMemory(M.memoryOf(b)); } catch { st.memory = S.emptyMemory(); st.refused++; } st.playing = false; return []; }
      return [];
    },
  };
}

// ---------------------------------------------------------------- monitor text, library
function describe(raw) {
  if (!M.isUnit(raw)) return null;
  switch (raw[5]) {
    case 0x00: try { return `SR-16 memory: ${memoryTitle(M.memoryOf(raw))}`; } catch { return 'SR-16 memory (damaged or cut short)'; }
    case 0x05: return raw[9] === 0x11 ? 'SR-16 song' : 'SR-16 pattern';
    case 0x07: return 'SR-16 request: whole memory';
    case 0x08: return S.isSet(raw) ? `SR-16 drum set ${setTitle(S.setOf(raw))}` : 'SR-16 drum set';
    case 0x09: return raw[6] ? 'SR-16 is there' : 'SR-16 request: are you there';
    case 0x0a: return 'SR-16 request: drum set';
    default: return `SR-16 message ${raw[5].toString(16)}`;
  }
}
function libraryItems(msgs) {
  return msgs.flatMap((raw, i) => {
    if (S.isSet(raw)) { const data = S.setOf(raw); return [{ key: `c${i}`, label: 'Drum set that played', name: setTitle(data), object: 'set', data, msgs: [raw] }]; }
    if (!isRawMemory(raw)) return M.isUnit(raw) ? [{ key: `x${i}`, label: describe(raw), name: '', object: null, msgs: [raw] }] : [];
    const data = M.memoryOf(raw), { head } = M.parseMemory(data);
    const blank = hashBytes(S.userSet(fromBase64(RESET_HEAD), 0));
    const sets = Array.from({ length: S.SETS }, (_, n) => [n, S.userSet(head, n)]).filter(([, d]) => hashBytes(d) !== blank);
    return [{ key: `m${i}`, label: 'Whole memory', name: memoryTitle(data), object: 'memory', data, msgs: [raw] },
      ...sets.map(([n, d]) => ({ key: `m${i}s${n}`, label: `User set ${pp2(n)}`, name: setTitle(d), object: 'set', data: d, msgs: [msg.set(d)] }))];
  });
}

// ---------------------------------------------------------------- the groove pages
const setupNow = (g) => { const st = stateOf(g); return st.copy ? S.setupOf(st.copy.head) : null; };
/** The rows of the drum grid: the pads, with the sounds of the pattern's drum set. */
function kits(kit, api) {
  const st = stateOf(api?.g ?? {}), k = Number(kit) || 0, d = S.setAt(st, k), notes = S.padNotes(st);
  return { key: String(kit), label: `${S.setText(k)} drum set`, map: S.PADS.map(([pad], p) => ({ note: notes[p], pad, sound: SOUNDS[d[3 * p]] ?? '', label: padLabel(pad, '', SOUNDS[d[3 * p]] ?? '').label })) };
}
async function prepare(api, pattern, { current } = {}) {
  const st = await needCopy(api);
  const s = setupNow(api.g), val = (k) => s[S.settingIndex(k)];
  if (!val('drumIn')) throw new Error('The SR-16 plays no incoming notes: set DRUM IN to ON V1 (Setup page, or MIDI SETUP on the unit).');
  if (val('noteMap')) throw new Error('Set NOTE MAP to NORMAL (Setup page, or MIDI SETUP on the unit) to play patterns from here.');
  const was = await api.g.client.request(Uint8Array.from(msg.currentSet()), { match: (_m, raw) => S.isSet(raw), timeout: 3000 });
  if (current && !current()) return false;
  st.wasSet = S.setOf(was.raw ?? was);
  st.previewing = true;
  api.send(msg.set(fromBase64(pattern.setBytes)));
  await sleep(60);
  return true;
}
// the pickers' names: slotLabel gets no api, so the pages' last opened device gives them (one is open at a time)
let shown = null;
const openState = (api) => (shown = stateOf(api.g));
/** The Pattern and Song pages read the memory by themselves, once. */
const WHOLE = { read: readMemory, unread: (api) => !stateOf(api.g).copy };
const groove = {
  pages: ['pattern', 'song'], ppq: M.TICKS,
  parts: [{ key: 'M', label: 'Main', kind: 'drum' }, { key: 'F', label: 'Fill', kind: 'drum' }],
  kits,
  patterns: memoryReads({
    label: 'Pattern', banks: [['U', 'User'], ['P', 'Preset']], count: 100,
    slotLabel: (b, i) => `${S.patternLabel(i)} ${S.patternName(b === 'P' ? S.presetPattern(i) : shown ? S.patternAt(shown, i) : null)}`,
    empty: () => S.patternModel(null, stateOf({})),
    open: (api, b, i) => { const st = openState(api); return S.patternModel(b === 'P' ? S.presetPattern(i) : S.patternAt(st, i), st); },
    read: async (api, b, i) => {
      const st = stateOf(api.g);
      if (b === 'P') return S.patternModel(S.presetPattern(i), st);
      await readMemory(api);
      st.patterns.delete(i); // Get: this pattern as the unit has it
      return S.patternModel(S.patternAt(st, i), st);
    },
    offline: (b) => b === 'P',
    writable: (b) => b === 'U',
    keep: (api, b, i, p) => { const st = stateOf(api.g); if (p.tempo) st.tempo = p.tempo; if (b === 'U') S.keep(st, 'patterns', i, S.patternBytes(p, st)); },
    itemKey: (b, i) => (b === 'U' ? `pat:${i}` : null),
    write: async (api, _b, i, p) => { const st = stateOf(api.g); S.keep(st, 'patterns', i, S.patternBytes(p, st)); return (await sendChanges(api)) ?? []; },
    grids: S.QUANTIZE.slice(0, 8).map(([t, n]) => [n, t]),
    lengthTicks: true,
    lengths: Array.from({ length: M.MAX_BEATS }, (_, i) => [(i + 1) * M.TICKS, `${i + 1} beat${i ? 's' : ''}`]),
    limits: { grid: 1, length: M.MAX_BEATS * M.TICKS, velocity: [1, 127] },
    getTitle: (b) => (b === 'P' ? 'Show the preset again' : 'Read the SR-16\'s memory again; this pattern as it is there'),
    note: (b) => (b === 'P' ? 'The 100 preset patterns (read only). Pattern list copies one to a user pattern.' : 'A pattern has a main part and a fill, equally long. The fill\'s hits on its first tick play after it, on the next downbeat (the presets have a crash there). Hits have eight loudnesses. Name and drum set: Pattern list page.'),
  }, WHOLE),
  songs: memoryReads({
    label: 'Song', count: 100, slotLabel: (i) => `${pp2(i)} ${S.songName(shown ? S.songAt(shown, i) : null)}`,
    read: async (api, i) => { const st = await readMemory(api); st.songs.delete(i); return S.songModel(S.songAt(st, i), i); },
    open: (api, i) => S.songModel(S.songAt(openState(api), i), i),
    keep: (api, i, s) => S.keep(stateOf(api.g), 'songs', i, S.songBytes(s)),
    itemKey: (i) => `song:${i}`,
    write: async (api, i, s) => { S.keep(stateOf(api.g), 'songs', i, S.songBytes(s)); if (!(await sendChanges(api))) throw new Error('Not sent.'); },
    patternChoices: (ctx) => { const st = stateOf(ctx); return Array.from({ length: 200 }, (_, v) => [v, `${v >= 100 ? 'Preset' : 'User'} ${S.patternLabel(v % 100)} ${S.patternName(S.refBytes(st, v))}`]); },
    pattern: (api, v) => { const st = stateOf(api.g), b = S.refBytes(st, v); return b ? S.patternModel(b, st) : null; },
    stepPattern: S.stepPattern,
    columns: [{ key: 'fill', label: 'Fill from beat (0: none)', min: 0, max: M.MAX_BEATS }, { key: 'tick', label: 'and tick', min: 0, max: M.TICKS - 1 }],
    tempo: (_api, _i, s) => s.tempo,
    setTempo: (api, i, bpm) => { const st = stateOf(api.g), s = S.songModel(S.songAt(st, i), i); S.keep(st, 'songs', i, S.songBytes({ ...s, tempo: bpm })); },
    note: 'A song plays its steps in order, at its own tempo. A step plays a pattern\'s main part, and its fill from the beat given to the pattern\'s end. Name: Pattern list page.',
  }, WHOLE),
  transport: {
    tempo: { min: 20, max: 255, step: 1 },
    ready: (api) => { const st = stateOf(api.g); if (st.previewing) return false; st.playing = true; return true; },
    start: () => [0xfa], cont: () => [0xfb],
    stop: (ctx) => { stateOf(ctx).playing = false; return [0xfc]; },
    clock: 'always',
    unitNote: 'The SR-16 plays the pattern or song selected on its panel, as stored in it, at the tempo here. It needs CLOCK IN on.',
  },
  preview: {
    label: 'Editor plays', unitLabel: 'SR-16 plays',
    note: 'Editor plays: the pattern or song as it is here, sent as notes to the SR-16\'s pads. A muted part is left out.',
    prepare,
    preparing: 'Loading the pattern\'s drum set',
    finish: async (api) => { const st = stateOf(api.g); st.previewing = false; if (st.wasSet) api.send(msg.set(st.wasSet)); st.wasSet = null; },
    channel: (part) => part.channel ?? 0,
    setup: (_part, pat, _ch, prev) => (prev && prev.drumSet === pat.drumSet ? [] : [msg.set(fromBase64(pat.setBytes))]),
  },
  batch: {
    pending,
    send: sendChanges,
    refresh: readMemory,
    age: (api) => { const st = stateOf(api.g); return st.copy ? { text: `Read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: 'The SR-16 says nothing when its memory changes. Send reads it again first and keeps what changed there.' } : null; },
    empty: (api) => (stateOf(api.g).copy ? null : 'Not read yet: Get all reads the SR-16 (up to 12 seconds).'),
    note: 'Reads the SR-16, puts your changes in and sends its whole memory back; it restarts.',
  },
};
// ---------------------------------------------------------------- the memory page
const fact = (key, label, get, help) => ({ key, label, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => { let t = '?'; try { t = get(M.parseMemory(d)); } catch { /* shown as ? */ } return { options: [[0, String(t)]] }; } });
const FACTS = [
  fact('patterns', 'Patterns', (m) => `${counts(m).patterns} of 100`, 'User patterns that are not empty'),
  fact('songs', 'Songs', (m) => `${counts(m).songs} of 100`, 'Songs that are not empty'),
  fact('free', 'Free', (m) => `${Math.max(0, M.heapFree(m))} bytes`, 'Room for patterns and songs, after as much as the longest pattern takes: the unit needs that to play it. A hit takes 2 bytes or a little more, a song step 3'),
];
async function replaceAll(api) {
  const m = M.parseMemory(api.data);
  const c = counts(m);
  const full = M.heapFree(m) < 0 ? ' It is so full that the SR-16 can spoil its longest patterns when they are selected.' : '';
  const r = await rewrite(api, { title: 'Replace everything', text: `Replaces all patterns, songs, user drum sets and settings on the SR-16 with this memory (${c.patterns} patterns, ${c.songs} songs).${full}`, button: 'Replace everything', change: () => m, whole: true });
  if (r) api.toast(outcome(r)[0] ?? 'Sent and read back: the same.', r.diff.length ? 'warn' : 'good', 6000);
}
async function putBack(api) {
  const st = stateOf(api.g);
  if (!st.before) { api.toast('Nothing was sent to the SR-16 since it was connected.', 'info', 4000); return; }
  const m = st.before;
  const r = await rewrite(api, { title: 'Put back', text: 'Replaces everything on the SR-16 with the memory it had before the last send.', button: 'Put back', change: () => m, whole: true });
  if (r) api.toast(outcome(r)[0] ?? 'Put back.', r.diff.length ? 'warn' : 'good', 6000);
}
const listsPage = {
  key: 'sr16-lists', label: 'Pattern list', icon: '☰',
  view: (root, g) => {
    let v = null, gone = false;
    import('./alesis-sr16-lists.js').then((m) => { if (!gone) v = m.listsPage(root, g, def); }).catch((err) => g.error?.(err, 'Pattern list'));
    return { destroy: () => { gone = true; v?.destroy?.(); } };
  },
};

const def = {
  coverage: 'Edits the SR-16\'s drum set live (12 pads), its patterns, songs, 50 user drum sets and settings. Plays patterns and songs. Shows the 100 preset patterns and 50 preset sets. Checked with its own OS v1.04 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x00, 0x0e], model: 0x05 },
  minGap: 20,
  unitSetup: [
    { name: 'DRUM IN', value: 'ON V1', where: 'MIDI SETUP, then page to DRUM IN (or the Setup page here)', need: 'playing pads and patterns from the editor.' },
    { name: 'CLOCK IN', value: 'ON', where: 'MIDI SETUP, then page to CLOCK IN (or the Setup page here)', need: 'Start and Stop from the editor.' },
  ],
  describe,
  recognise: (raw) => S.isSet(raw) || isRawMemory(raw),
  isOwn: (raw) => M.isUnit(raw),
  isRequest: (raw) => M.isUnit(raw) && (raw[5] === 0x07 || raw[5] === 0x0a || (raw[5] === 0x09 && raw[6] === 0)),
  simulate,
  libraryItems,
  pages: [listsPage],
  groove,
  objects: [
    {
      key: 'set', page: 'Drum set', icon: '▦', label: 'Drum set', size: S.SET_SIZE, autoLoad: true, init: () => S.plainSet(),
      request: () => msg.currentSet(), match: S.isSet, decode: S.setOf,
      params: SET_PARAMS, kit: kitTable, cols: 3,
      name: setTitle, category: () => 'none', patchKinds: ['rhythm'],
      toCommon: setToCommon, fromCommon: setFromCommon,
      note: 'The drum set that plays now: each change is heard at once. It is stored only by Store in a user set.',
      sendAll: { label: 'Send', title: 'Send the drum set: the SR-16 plays it but does not store it', build: (d) => msg.set(d) },
      actions: [{ label: 'Store in a user set', title: 'Put this drum set into one of the 50 user sets', run: storeSet }],
      toSyx: (d) => msg.set(d),
      fromSyx: (msgs) => { const m = msgs.find(S.isSet); return m ? S.setOf(m) : null; },
      slots: {
        label: 'Drum sets', banks: [['P', 'Preset sets'], ['U', 'User sets']], count: S.SETS,
        slotLabel: (_b, i) => pp2(i),
        names: (b, ctx) => { const st = stateOf(ctx); return b === 'U' && !st.copy ? null : Array.from({ length: S.SETS }, (_, i) => setTitle(S.setAt(st, b === 'P' ? 0x40 | i : i))); },
        note: () => 'Sets have no names on the SR-16: the list shows their kick and snare. Play loads a set as the one that plays now.',
        writable: () => false,
        name: setTitle,
        fetch: async (api, b, i) => S.setAt(b === 'P' ? stateOf(api.g) : await needCopy(api), b === 'P' ? 0x40 | i : i),
        play: async (api, b, i) => { const d = S.setAt(b === 'P' ? stateOf(api.g) : await needCopy(api), b === 'P' ? 0x40 | i : i); api.send(msg.set(d)); api.g?.setObjectData?.('set', d); },
      },
    },
    {
      key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: S.SETUP_SIZE, init: S.initSetup, notLive: true,
      fetch: async (api) => { const st = stateOf(api.g); api.g.loadedKeys?.delete?.('setup'); await readMemory(api); return S.setupOf(st.copy.head); },
      params: S.SETTINGS.map(([, key, label, group, c, help], i) => ({ key, label, group, help, offset: i, ...(Array.isArray(c[0]) ? { options: c } : { min: c[0], max: c[1], control: 'number' }) })),
      layout: [{ group: 'MIDI' }, { group: 'Playing' }, { group: 'Recording' }, { group: 'Pad notes', wide: true }], cols: 3,
      name: () => '',
      note: 'The names are those of the SR-16\'s pages. Changes wait here until Send changes: the SR-16 takes its settings only with its whole memory.',
      actions: [{ label: 'Send changes', title: 'Read the SR-16, put in every change made here and on the other pages, send it back', run: sendAction }],
    },
    {
      key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', init: () => M.buildMemory(S.emptyMemory()), params: FACTS, cols: 3, notLive: true,
      name: () => '',
      fetch: async (api) => { await readMemory(api); return api.g.objectData.memory; },
      note: 'All patterns, songs, user drum sets and settings, as read. Save it in the Branch Library before big changes.',
      actions: [
        { label: 'Replace everything on the SR-16', title: 'Send this whole memory: it replaces all patterns, songs, user sets and settings', run: replaceAll },
        { label: 'Put back', title: 'Send the memory the SR-16 had before the last send from here', run: putBack },
      ],
      toSyx: (d) => M.memoryMessage(d),
      fromSyx: (msgs) => { const m = msgs.find(isRawMemory); return m ? M.memoryOf(m) : null; },
      toCommon: memToCommon, fromCommon: memFromCommon,
    },
  ],
  requests: [
    { label: 'Whole memory', bytes: () => msg.memory(), needs: 'reply' },
    { label: 'Drum set that plays now', bytes: () => msg.currentSet(), needs: 'reply' },
  ],
  fullDump: [
    { label: 'Whole memory', entry: 'Whole memory', bytes: () => msg.memory(), accept: M.isMemory, expect: 1, timeout: 20000, retry: 1, seconds: 8 },
    { label: 'Drum set that plays now', entry: 'Drum set', bytes: () => msg.currentSet(), accept: S.isSet, expect: 1, timeout: 3000, retry: 1, seconds: 0.2 },
  ],
  midiNotes: [
    'Notes play the 12 pads (DRUM IN on), with the pad notes of the Setup page, on the MIDI channel set there.',
    'Song Select (F3) 0-99 selects the pattern or, in song mode, the song.',
    'Program change 0-49 loads a user drum set, 50-99 a preset one (PRG CHNG on).',
    'Start, Stop, Continue and MIDI clock run it with CLOCK IN on.',
  ],
};
export const firmware = S.firmware;
export default withFirmware(def, firmware, ['set']);
export const _test = { SET_PARAMS, simulate, libraryItems, setToCommon, setFromCommon, memToCommon, memFromCommon, rewrite, readMemory, sendChanges, pending, setTitle, prepare };
