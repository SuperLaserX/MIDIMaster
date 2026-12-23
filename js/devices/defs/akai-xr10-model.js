// The Akai XR10's texts and parameters and the editor's copy of its memory: the changes not sent yet, the pattern and
// song models of the groove pages. No DOM. akai-xr10.js is the definition, akai-xr10-memory.js the bytes.
import * as M from './akai-xr10-memory.js';
import * as D from './akai-xr10-data.js';

const { KIT, REC, SOUNDS } = M;
export const pp2 = (n) => String(n).padStart(2, '0');
const plus = (v) => (v > 0 ? `+${v}` : String(v));
/** A sound (from 0) as the display names it, with its number; a user sound with what it plays (kit). */
export const soundName = (s) => D.SOUND_NAMES[s] ?? `USER-${s + 1}`;
export const soundText = (s, kit = null) => `${pp2(s + 1)} ${s < 65 ? D.SOUND_NAMES[s] : `USER${kit ? ` (${D.SOUND_NAMES[kit[KIT.src + s - 65]] ?? '?'})` : ''}`}`;
export const SOUND_CHOICES = Array.from({ length: SOUNDS }, (_, s) => [s, s < 65 ? soundText(s) : `${s + 1} USER`]);
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (n) => `${n} ${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 1}`;
export const PAN = Array.from({ length: 31 }, (_, i) => [i, i < 15 ? `L${pp2(15 - i)}` : i > 15 ? `R${pp2(i - 15)}` : 'CET']);
export const TUNE = Array.from({ length: 52 }, (_, i) => [i, plus(i - 26)]);
const FINE = Array.from({ length: 16 }, (_, i) => [i, plus(i - 8)]);
/** The pads as the panel has them: three rows of five. */
export const PAD_ROWS = [[3, 6, 9, 12, 15], [2, 5, 8, 11, 14], [1, 4, 7, 10, 13]];

// ---------------------------------------------------------------- the kit's parameters
export const SECTIONS = [
  ['kick', 'Kicks', 0, 10], ['snare', 'Snares, rims', 10, 22], ['hat', 'Hats, toms', 22, 37], ['cymbal', 'Cymbals, hand', 37, 53], ['perc', 'Percussion', 53, 65],
  ['user1', 'User 66-81', 65, 81], ['user2', 'User 82-97', 81, 97],
].map(([key, label, from, to]) => ({ key, label, from, to }));
/** [key, label, help, { number: [min, max] } | { options }, read(9 bytes) , write] as fields of the 9 bytes. */
const split = (hi, hb, hs, lo, lb, ls) => ({ get: (d, o) => ((d[o + hi] >> hs & ((1 << hb) - 1)) << lb) | (d[o + lo] >> ls & ((1 << lb) - 1)), set: (d, o, v) => { const h = (1 << hb) - 1, l = (1 << lb) - 1; d[o + hi] = (d[o + hi] & ~(h << hs)) | (v >> lb & h) << hs; d[o + lo] = (d[o + lo] & ~(l << ls)) | (v & l) << ls; } });
const num = (max) => ({ min: 0, max, control: 'number' });
const FIELDS = [
  ['vol', 'Volume', 'VOLUME, 0-31', { byte: 5, shift: 3, bits: 5 }, num(31)],
  ['volFine', 'Volume, fine', 'Quarter steps between two volumes. The unit plays them but does not show them', { byte: 5, shift: 1, bits: 2 }, num(3)],
  ['pan', 'Pan', 'PAN POT', { byte: 6, shift: 3, bits: 5 }, { options: PAN, control: 'list' }],
  ['send', 'Effect send', 'EFFECT SEND, 0-31', split(6, 3, 0, 7, 2, 6), num(31)],
  ['feel', 'Vel feel', 'VEL FEEL: the tone changes with how hard it is hit', { byte: 5, shift: 0, bits: 1 }, { options: [[0, 'OFF'], [1, 'ON']] }],
  ['tune', 'Tune', 'TUNE', { byte: 0, shift: 2, bits: 6 }, { options: TUNE, control: 'list' }],
  ['fine', 'Fine tune', 'FINE TUNE', split(0, 2, 0, 1, 2, 6), { options: FINE, control: 'list' }],
  ['hold', 'DCA hold', 'DCA HOLD, 0-31: how long it sounds before it fades', { byte: 7, shift: 0, bits: 5 }, num(31)],
  ['decay', 'DCA decay', 'DCA DECAY, 0-31: how slowly it fades', { byte: 8, shift: 3, bits: 5 }, num(31)],
  ['decayFine', 'DCA decay, fine', 'Eighth steps between two decays. The unit plays them but does not show them', { byte: 8, shift: 0, bits: 3 }, num(7)],
  ['depth', 'Sweep depth', 'SWEEP DEPTH, 0-31', { byte: 2, shift: 0, bits: 5 }, num(31)],
  ['sweep', 'Sweep decay', 'SWEEP DECAY, 0-63: how slowly the pitch arrives', { byte: 1, shift: 0, bits: 6 }, num(63)],
  ['pol', 'Sweep pol', 'SWEEP POL: from below or from above', { byte: 2, shift: 7, bits: 1 }, { options: [[0, 'DU (down to up)'], [1, 'UD (up to down)']] }],
  ['rev', 'Reverse', 'REVERSE', { byte: 2, shift: 5, bits: 1 }, { options: [[0, 'FW'], [1, 'RV']] }],
];
const NO_FEEL = new Set([2, 4]); // KICK 3 and KICK 5: the unit refuses VEL FEEL
const field = (s, [key, label, help, at, how], more) => {
  const o = s * REC, place = at.byte === undefined ? { get: (d) => at.get(d, o), set: (d, v) => at.set(d, o, v) } : { offset: o + at.byte, shift: at.shift, bits: at.bits };
  return { ...more, key: `s${s}.${key}`, label, help, ...place, ...how };
};
export const cardOf = (s) => soundText(s);
const soundParams = SECTIONS.flatMap(({ key: section, from, to }) => Array.from({ length: to - from }, (_, i) => from + i).flatMap((s) => {
  const more = { group: cardOf(s), section };
  return [...(s >= 65 ? [{ ...more, key: `s${s}.src`, label: 'Sound', help: 'SOUND SELECT: which of the 65 sounds it plays', offset: KIT.src + s - 65, options: SOUND_CHOICES.slice(0, 65) }] : []),
    ...FIELDS.filter(([k]) => !(k === 'feel' && NO_FEEL.has(s))).map((f) => field(s, f, more))];
}));
const PADS = Array.from({ length: 15 }, (_, p) => p + 1);
export const bankGroup = (b) => `Pad bank ${pp2(b + 1)}${b < 5 ? ' (fixed)' : ''}`;
const bankParams = [5, 6, 7, 8, 9, 0, 1, 2, 3, 4].map((b) => PADS.map((pad) => {
  const base = { group: bankGroup(b), section: 'banks', key: `b${b}.${pad}`, label: `Pad ${pad}`, options: SOUND_CHOICES };
  return b < 5 ? { ...base, readOnly: true, offset: 0, get: () => D.FIXED_BANKS[b][pad - 1], set: () => {} } : { ...base, offset: KIT.banks + 15 * (b - 5) + pad - 1 };
})).flat();
export const noteGroup = (n) => { const o = Math.floor(n / 12); return `Notes ${12 * o}-${Math.min(127, 12 * o + 11)}`; };
const noteParams = Array.from({ length: 128 }, (_, n) => ({ group: noteGroup(n), section: 'in', key: `n${n}`, label: noteText(n), help: 'MIDI RX ==> SOUND: the sound this note plays', offset: KIT.notes + n, options: [[255, '-------'], ...SOUND_CHOICES] }));
const OUT_NOTES = [[128, '---'], ...Array.from({ length: 128 }, (_, n) => [n, noteText(n)])];
const outParams = Array.from({ length: SOUNDS }, (_, s) => ({ group: `Out: ${SECTIONS.find((x) => s < x.to).label}`, section: 'out', key: `o${s}`, label: soundText(s), help: 'SOUND ==> MIDI TX: the note it sends (not in OS v1.1)', offset: KIT.out + s, options: OUT_NOTES }));
export const KIT_PARAMS = [...soundParams, ...bankParams, ...noteParams, ...outParams];
export const fieldOf = (kit, s, key) => { const [, , , at] = FIELDS.find(([k]) => k === key), o = s * REC; return at.get ? at.get(kit, o) : kit[o + at.byte] >> at.shift & ((1 << at.bits) - 1); };
export function setField(kit, s, key, v) { const [, , , at] = FIELDS.find(([k]) => k === key), o = s * REC; if (at.set) at.set(kit, o, v); else { const m = ((1 << at.bits) - 1) << at.shift; kit[o + at.byte] = (kit[o + at.byte] & ~m) | (v << at.shift & m); } }

// ---------------------------------------------------------------- the editor's copy of the memory, a state per open device
const same = (a, b) => (a?.length ?? 0) === (b?.length ?? 0) && (!a || a.every((x, i) => x === b[i]));
const states = new WeakMap();
export function stateOf(x) {
  const key = x.loadedKeys ?? x.loaded ?? x;
  if (!states.has(key)) states.set(key, { copy: null, at: 0, before: null, patterns: new Map(), songs: new Map(), tempos: new Map(), song: null, playing: false, kitNow: null });
  return states.get(key);
}
export const patternAt = (st, i) => (st.patterns.has(i) ? st.patterns.get(i) : st.copy?.patterns[i] ?? null);
export const songAt = (st, i) => (st.songs.has(i) ? st.songs.get(i) : st.copy?.songs[i] ?? null);
const kitEdited = (st, kit) => !!st.copy && kit?.length === M.KIT_SIZE && !same(kit, st.copy.kit);
/** The memory with every change on top. Of the kit only the bytes changed here: what changed on the panel meanwhile stays. */
export function merged(st, kit, base) {
  const patterns = [...base.patterns], songs = [...base.songs], k = Uint8Array.from(base.kit);
  for (const [i, b] of st.patterns) patterns[i] = b;
  for (const [i, b] of st.songs) songs[i] = b;
  if (kitEdited(st, kit)) kit.forEach((v, i) => { if (v !== st.copy.kit[i]) k[i] = v; });
  return { ...base, patterns, songs, kit: M.cleanKit(k) };
}
/** Keep an edit (null: deleted); one equal to the copy is no edit. */
export function keep(st, what, i, bytes) {
  const base = st.copy?.[what][i] ?? null;
  if (base ? !!bytes && same(base, bytes) : !bytes) st[what].delete(i); else st[what].set(i, bytes);
}
const some = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const barsOf = (p) => Math.max(1, Math.ceil(p.length / M.sigOf(p.sig).bar));
export const patternWord = (b) => { if (!b) return '--'; const p = M.decodePattern(b), s = M.sigOf(p.sig); return `${some(barsOf(p), 'bar')} ${s.num}/${s.den}, ${some(p.hits.length, 'hit')}`; };
export const songWord = (b) => (b ? some(M.decodeSong(b).steps.length, 'step') : '--');
/** What a changed kit differs in. */
function kitFacts(a, b) {
  const out = [], sounds = [];
  for (let s = 0; s < SOUNDS; s++) if (!same(a.slice(s * REC, s * REC + REC), b.slice(s * REC, s * REC + REC)) || (s >= 65 && a[KIT.src + s - 65] !== b[KIT.src + s - 65])) sounds.push(soundName(s));
  if (sounds.length) out.push(sounds.length > 3 ? `${sounds.length} sounds` : sounds.join(', '));
  for (const [from, to, word] of [[KIT.banks, KIT.out, 'pad banks'], [KIT.notes, KIT.banks, 'incoming notes'], [KIT.out, M.KIT_SIZE, 'outgoing notes']]) if (!same(a.slice(from, to), b.slice(from, to))) out.push(word);
  return out;
}
export function pendingItems(st, kit, undoKit) {
  const items = [], order = (m) => [...m].sort((a, c) => a[0] - c[0]);
  for (const [i, b] of order(st.patterns)) items.push({ key: `pat:${i}`, label: `Pattern ${pp2(i + 1)}`, detail: b ? patternWord(b) : 'deleted', undo: () => st.patterns.delete(i) });
  for (const [i, b] of order(st.songs)) items.push({ key: `song:${i}`, label: `Song ${pp2(i + 1)}`, detail: b ? songWord(b) : 'deleted', undo: () => st.songs.delete(i) });
  if (kitEdited(st, kit)) items.push({ key: 'kit', label: 'Kit', detail: kitFacts(kit, st.copy.kit).join('; '), undo: undoKit });
  return items;
}
export const clearEdits = (st) => { st.patterns.clear(); st.songs.clear(); st.tempos.clear(); };
/** What two memories differ in, as texts. */
export function differences(a, b) {
  const out = [];
  a.patterns.forEach((x, i) => { if (!same(x, b.patterns[i])) out.push(`pattern ${pp2(i + 1)}`); });
  a.songs.forEach((x, i) => { if (!same(x, b.songs[i])) out.push(`song ${pp2(i + 1)}`); });
  out.push(...kitFacts(a.kit, b.kit));
  if (a.presets && b.presets && !same(a.presets, b.presets)) out.push('preset rhythms 28-50');
  return out;
}

// ---------------------------------------------------------------- the groove pages' models
/** The first incoming note of each sound, or -1. */
export function soundNotes(kit) {
  const out = Array(SOUNDS).fill(-1);
  for (let n = 127; n >= 0; n--) { const s = kit[KIT.notes + n]; if (s < SOUNDS) out[s] = n; }
  return out;
}
export const START = M.startMemory();
/** The kit the pages go by: as it stands on the Kit page, else the one read, else the start contents. */
export const kitNow = (st) => st.kitNow?.() ?? st.copy?.kit ?? START.kit;
/** The parts of a pattern: the sounds it uses (with pad bank 1), the other sounds by family, and those no note plays. */
export const PARTS = [['M', 'Used', '+ pad bank 1'], ...['Kicks', 'Snares', 'Hats', 'Cymbals', 'Perc', 'User'].map((l, i) => [`F${i}`, l, '']), ['X', 'Silent', 'no note set']];
const familyOf = (s) => `F${Math.min(5, SECTIONS.findIndex((x) => s < x.to))}`;
/** The rows of each part: part X has no notes, a sound's own number stands for one. used: the sounds the pattern plays. */
export function rowsOf(kit, used = []) {
  const own = soundNotes(kit), first = new Set([...D.FIXED_BANKS[0], ...used]), out = Object.fromEntries(PARTS.map(([key]) => [key, []]));
  own.forEach((n, s) => out[n < 0 ? 'X' : first.has(s) ? 'M' : familyOf(s)].push({ note: n < 0 ? s : n, sound: s }));
  return out;
}
/** The sounds a pattern of the page plays. */
const soundOf = (p, e) => (e.part === 'X' ? e.note : p.notesOf.indexOf(e.note));
export const usedIn = (p) => [...new Set(p.events.filter((e) => e.note !== undefined).map((e) => soundOf(p, e)).filter((s) => s >= 0))];
const vel = (v) => v * 8 + 7; // 16 steps on the unit
export function patternModel(bytes, st) {
  const p = bytes ? M.decodePattern(bytes) : { tempo: 120, sig: M.sigByte(4, 4), length: 4 * M.TICKS, hits: [] };
  const own = soundNotes(kitNow(st)), sig = M.sigOf(p.sig), rows = rowsOf(kitNow(st), p.hits.map((h) => h.sound));
  return { name: '', ppq: M.TICKS, length: p.length, timeSig: [sig.num, sig.den], tempo: p.tempo, swing: 0.5,
    parts: PARTS.filter(([key]) => key === 'M' || rows[key].length).map(([key, label]) => ({ key, label, kind: 'drum', channel: key === 'X' ? null : 0, kit: key, mute: false })),
    // the sound itself goes along: the notes can change on the Kit page while a pattern is open
    events: p.hits.map((h) => ({ part: own[h.sound] >= 0 ? 'M' : 'X', tick: h.tick, note: own[h.sound] >= 0 ? own[h.sound] : h.sound, vel: vel(h.vel), gate: 12 })), notesOf: own };
}
/** -> bytes, or null when it holds no hits (the unit stores no empty pattern). */
export function patternBytes(p, st) {
  const q = { ...p, notesOf: p.notesOf ?? soundNotes(kitNow(st)) };
  const hits = p.events.filter((e) => e.note !== undefined).map((e) => ({ tick: e.tick, sound: soundOf(q, e), vel: Math.max(0, Math.min(15, e.vel >> 3)) })).filter((h) => h.sound >= 0 && h.sound < SOUNDS);
  if (!hits.length) return null;
  return M.encodePattern({ tempo: p.tempo, sig: M.sigByte(...sigFor(p.timeSig)), hits, length: Math.max(1, Math.min(4 * 4 * M.TICKS, p.length)) });
}
/** The unit's nearest time signature (a MIDI file may bring another). */
export function sigFor([n, d] = [4, 4]) {
  const den = M.DENOMS.some(([x]) => x === d) ? d : 4;
  return [Math.max(1, Math.min(den, n)), den];
}

// ---------------------------------------------------------------- songs. A step's pattern: 0-49 presets, 100-198 user patterns
export const USER = 100;
export const PATTERN_CHOICES = (st) => [...D.PRESET_NAMES.map((n, i) => [i, `${pp2(i + 1)} ${n}`]), ...Array.from({ length: M.PATTERNS }, (_, i) => [USER + i, `USER ${pp2(i + 1)} ${patternWord(patternAt(st, i))}`])];
export const songTempo = (st, i) => { const b = songAt(st, i); return b ? b[0] + 40 : st.tempos.get(i) ?? 120; };
const stepFull = (s) => ({ pattern: s.pattern ?? 0, type: s.type ?? 0, times: s.times ?? 1, open: s.open ?? 0, x: s.x ?? 0, y: s.y ?? 0, z: s.z ?? 0 });
export const wholeSteps = (steps) => steps.every((s) => s.type !== undefined);
export function songModel(bytes) {
  const steps = bytes ? M.decodeSong(bytes).steps : [];
  return { name: '', loop: 0, steps: steps.map((s) => ({ pattern: s.user ? USER + s.no : s.no, type: s.type, times: s.times, open: (s.a ? 4 : 0) | (s.b ? 2 : 0) | (s.c ? 1 : 0), x: s.x, y: s.y, z: s.z })) };
}
export const unitSteps = (steps) => steps.map(stepFull).map((s) => ({ user: s.pattern >= USER, no: s.pattern >= USER ? s.pattern - USER : s.pattern, type: s.type, times: s.times, a: !!(s.open & 4), b: !!(s.open & 2), c: !!(s.open & 1), x: s.x, y: s.y, z: s.z }));
export const songBytes = (song, tempo) => (song.steps.length ? M.encodeSong({ tempo, steps: unitSteps(song.steps) }) : null);
/** What a step plays once: a user pattern, a preset 28-50 of a full dump, else silence as long as the preset is. */
export function stepPlays(st, s) {
  if (s.pattern >= USER) return patternModel(patternAt(st, s.pattern - USER), st);
  const t = D.PRESET_TEMPO[s.pattern], got = M.presetPattern(st.copy?.presets, s.pattern, s.type ?? 0), beats = t & 0x80 ? 3 : 4;
  return patternModel(M.encodePattern({ tempo: (t & 0x7f) + 40, sig: M.sigByte(beats, 4), hits: got?.hits ?? [], length: got?.length ?? beats * M.TICKS }), st);
}
const hasNotes = (st, s) => (s.pattern >= USER ? !!patternAt(st, s.pattern - USER) : !!M.presetPattern(st.copy?.presets, s.pattern, s.type ?? 0));
/** Step k with everything that follows it before step k + 1 is first reached (its times, and the repeats it closes), as one pattern. */
export function stepPattern(st, steps, k, tempo) {
  const order = M.playOrder(unitSteps(steps)), from = order.indexOf(k), next = order.indexOf(k + 1);
  const plays = order.slice(from, next < 0 ? undefined : next).flatMap((i) => Array(steps[i].times ?? 1).fill(i));
  const cache = new Map(), events = [];
  let at = 0, first = null;
  for (const i of plays) {
    if (!cache.has(i)) cache.set(i, stepPlays(st, steps[i]));
    const p = cache.get(i); first ??= p;
    for (const e of p.events) events.push({ ...e, tick: e.tick + at });
    at += p.length;
  }
  return { ...first, length: at, events, tempo };
}
/** Why the unit would not play a song's steps (unitSteps), or null: marks, or a user pattern that is empty (get(no) -> bytes | null). */
export function songFault(steps, get) {
  const f = M.markFault(steps), k = steps.findIndex((s) => s.user && !get(s.no));
  return f?.text ?? (k < 0 ? null : `Step ${k + 1}: user pattern ${pp2(steps[k].no + 1)} is empty`);
}
/** The song in one line, or what is wrong with it. */
export function songNote(st, song, tempo) {
  if (!song?.steps.length) return null;
  const steps = song.steps.map(stepFull), fault = songFault(unitSteps(steps), (i) => patternAt(st, i));
  if (fault) return { text: `${fault}. The unit plays no such song.`, title: 'Repeat marks open and close in this order: [ < ( pattern ) > ]' };
  const order = M.playOrder(unitSteps(steps)), lengths = steps.map((s) => stepPlays(st, s).length * s.times);
  const n = order.reduce((a, i) => a + steps[i].times, 0), sec = Math.round(order.reduce((a, i) => a + lengths[i], 0) / M.TICKS * 60 / tempo);
  const silent = steps.filter((s) => !hasNotes(st, s)).length;
  return { text: `Plays ${some(n, 'pattern')}, ${Math.floor(sec / 60)}:${pp2(sec % 60)}${n > 999 ? '. Too long: the unit plays 999 at most' : ''}${silent ? `. ${some(silent, 'step')} silent when the editor plays` : ''}`, title: silent ? 'The XR10 does not send the notes of its preset rhythms 1-27 over MIDI (28-50 only in a full dump, key 0). The unit itself plays them.' : 'With its times and repeats, at the song\'s tempo' };
}
