// The Cheetah MD16's memory as the editor keeps it: the copy read last, the changes not sent yet, and the pattern and song
// models of the groove pages. No DOM. cheetah-md16-memory.js has the bytes, cheetah-md16-params.js the values' texts.
import * as M from './cheetah-md16-memory.js';
import * as P from './cheetah-md16-params.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const { same } = M;

// ------------------------------------------------------------------ a memory of our own to start from
const byKey = Object.fromEntries(P.SETTINGS.map((s) => [s[3], s]));
export const setting = (head, key) => { const [a, sh, bits] = byKey[key]; return (head[M.at(a)] >> sh) & ((1 << bits) - 1); };
export function putSetting(head, key, v) { const [a, sh, bits] = byKey[key], m = ((1 << bits) - 1) << sh, i = M.at(a); head[i] = (head[i] & ~m & 255) | ((v << sh) & m); return head; }
export const wordAt = (d, i) => d[i] | d[i + 1] << 8;
export const putWord = (d, i, v) => { d[i] = v & 255; d[i + 1] = v >> 8; return d; };
const NEUTRAL = 8; // +1: there is no 0 on these scales
export function initHead() {
  const h = new Uint8Array(M.HEAD);
  const set = { tempo: 120, beats: 3, quantise: 8, cyclicTime: NEUTRAL, swingDepth: NEUTRAL, recordClik: 1, clikTuning: 64, clikPan: 8, cycle: 0, rxChannel: 16, rxNotes: 1, rxPatt: 1, rxStart: 1, rxPosition: 1,
    txNotes: 1, txClocks: 1, txPatt: 1, txStart: 1, master: 3, autoVoice: 1, accent: 12, threshold: 1, fineTuning: 9, foot1: 0, foot2: 1 };
  for (const [a, sh, bits, key] of P.SETTINGS) { if (key in set) putSetting(h, key, set[key]); else if (/^(chain|trig)\d/.test(key)) putSetting(h, key, 255); else if (/^mix/.test(key)) putSetting(h, key, 1); else if (/^(autoPan|rollPan|autoPitch|fxFade)/.test(key)) putSetting(h, key, NEUTRAL); }
  return putWord(h, P.NEW_LENGTH, 8 * M.TICKS);
}
export function initPads() {
  const d = new Uint8Array(M.PADS);
  for (let i = 0; i < M.NOTES; i++) d[i] = 36 + i;
  for (let n = 0; n < M.SETUPS; n++) d.set([2, n < 48 || n % 3 === 0 ? (n < 48 ? n : 48 + (n - 48) / 3) % P.BUILT_IN : M.NO_SAMPLE, 64, 0x80, 0, 0], M.NOTES + M.SETUP * n);
  return d;
}
export const emptyMemory = () => ({ head: initHead(), pads: initPads(), aux: null, songs: Array(M.PLACES).fill(null), patterns: Array(M.PLACES).fill(null) });

// ------------------------------------------------------------------ the state of an open device
const states = new WeakMap();
/** x: the device module, or its ctx. sets: changed pads, 0 the main ones, 1 the auxiliary ones. */
export function stateOf(x) {
  const key = x.loadedKeys ?? x.loaded ?? x;
  if (!states.has(key)) states.set(key, { copy: null, at: 0, before: null, sets: new Map(), patterns: new Map(), songs: new Map(), live: false, playing: false, previewing: false, tempo: null });
  return states.get(key);
}
/** What changed from `was` to `edit`, put into `now`, bit by bit: what the panel changed meanwhile stays. */
const mergeBits = (now, was, edit, mask) => Uint8Array.from(now, (v, i) => v ^ ((edit[i] ^ was[i]) & (mask ? mask[i] : 255)));
export const headEdited = (st, head) => !!st.copy && head?.length === M.HEAD && head.some((v, i) => (v ^ st.copy.head[i]) & P.MASK[i]);
const setOf = (copy, n) => (n ? copy?.aux : copy?.pads) ?? null;
export const padsAt = (st, n = 0) => st.sets.get(n) ?? setOf(st.copy, n);
export const patternAt = (st, i) => (st.patterns.has(i) ? st.patterns.get(i) : st.copy?.patterns[i] ?? null);
export const songAt = (st, i) => (st.songs.has(i) ? st.songs.get(i) : st.copy?.songs[i] ?? null);
export const headOf = (st, head) => (headEdited(st, head) ? mergeBits(st.copy.head, st.copy.head, head, P.MASK) : st.copy?.head ?? initHead());
/** The memory `base` with every change on top (head: the Setup page's data). */
export function merged(st, head, base) {
  const m = { head: Uint8Array.from(base.head), pads: Uint8Array.from(base.pads), aux: base.aux && Uint8Array.from(base.aux), patterns: [...base.patterns], songs: [...base.songs] };
  for (const [i, b] of st.patterns) m.patterns[i] = b;
  for (const [i, b] of st.songs) m.songs[i] = b;
  for (const [n, d] of st.sets) { const key = n ? 'aux' : 'pads', was = setOf(st.copy, n), now = m[key]; m[key] = now && was ? mergeBits(now, was, d) : Uint8Array.from(d); }
  if (headEdited(st, head)) m.head = mergeBits(m.head, st.copy.head, head, P.MASK);
  return m;
}
/** Keep an edit (null: cleared); one that equals the copy is none. */
export function keep(st, what, i, bytes) {
  const base = st.copy?.[what][i] ?? null;
  if (base ? !!bytes && same(base, bytes) : !bytes) st[what].delete(i); else st[what].set(i, bytes);
}
export function keepPads(st, n, d) { const was = setOf(st.copy, n); if (was && same(was, d)) st.sets.delete(n); else st.sets.set(n, Uint8Array.from(d)); }
export const clearEdits = (st) => { st.sets.clear(); st.patterns.clear(); st.songs.clear(); };

const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const beatsText = (ticks) => (ticks % M.TICKS ? `${(ticks / M.TICKS).toFixed(2)} beats` : many(ticks / M.TICKS, 'beat'));
export const patternFacts = (b) => { const p = M.decodePattern(b); return `${beatsText(p.length)}, ${many(p.hits.length, 'hit')}`; };
export const songFacts = (b) => many(M.decodeSong(b).steps.length, 'step');
/** A name for the screen: the OS's character 7F is a mark of its display. */
export const shownName = (s) => s.replace(/\x7f/g, '◂').trim();
export const patternName = (b) => (b ? shownName(M.decodePattern(b).name) || patternFacts(b) : 'empty');
export const songName = (b) => (b ? shownName(M.decodeSong(b).name) || songFacts(b) : 'empty');
export const patternChoices = (st) => upTo(M.PLACES).map((v) => [v, `${v + 1} ${patternName(patternAt(st, v))}`]);
export const songChoices = (st) => upTo(M.PLACES).map((v) => [v, `${v + 1} ${songName(songAt(st, v))}`]);

const WORDS = { [P.NEW_LENGTH]: 'New pattern length', [P.CUE]: 'Cue point' };
const headChanges = (a, b) => [...P.SETTINGS.filter(([, , , key]) => setting(a, key) !== setting(b, key)).map((s) => s[4]), ...Object.entries(WORDS).filter(([i]) => wordAt(a, +i) !== wordAt(b, +i)).map(([, t]) => t)];
export function pendingItems(st, head, undoHead, undoPads) {
  const items = [];
  const sorted = (m) => [...m].sort((a, b) => a[0] - b[0]);
  for (const [n, d] of sorted(st.sets)) {
    const was = setOf(st.copy, n), names = was ? [...new Set(upTo(M.PADS).filter((i) => was[i] !== d[i]).map((i) => (i < M.NOTES ? `PAD ${i + 1}` : M.setupName(Math.floor((i - M.NOTES) / M.SETUP)))))] : [];
    items.push({ key: `pads:${n}`, label: n ? 'Auxiliary pads' : 'Pads', detail: names.length ? `${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}` : 'all', undo: () => { st.sets.delete(n); undoPads?.(n); } });
  }
  for (const [i, b] of sorted(st.patterns)) items.push({ key: `pat:${i}`, label: `Pattern ${i + 1}`, detail: b ? patternFacts(b) : 'cleared', undo: () => st.patterns.delete(i) });
  for (const [i, b] of sorted(st.songs)) items.push({ key: `song:${i}`, label: `Song ${i + 1}`, detail: b ? songFacts(b) : 'cleared', undo: () => st.songs.delete(i) });
  if (headEdited(st, head)) items.push({ key: 'setup', label: 'Setup', detail: headChanges(st.copy.head, head).slice(0, 4).join(', '), undo: undoHead });
  return items;
}
/** What two memories differ in, as texts. */
export function differences(a, b) {
  const out = [];
  if (!same(a.pads, b.pads)) out.push('pads');
  if (!same(a.aux, b.aux)) out.push('auxiliary pads');
  for (const [what, word] of [['patterns', 'pattern'], ['songs', 'song']]) for (let i = 0; i < M.PLACES; i++) if (!same(a[what][i], b[what][i])) out.push(`${word} ${i + 1}`);
  return [...out, ...headChanges(a.head, b.head)];
}

// ------------------------------------------------------------------ the groove pages: a pattern's hits on the pads
/** The note of each of the 64 pads; two pads with one note: the second gets a free one here. */
export function padNotes(pads) {
  const own = Array.from(pads.slice(0, M.NOTES)), used = new Set();
  return own.map((n) => {
    let v = n;
    if (used.has(v)) v = upTo(128).find((k) => !used.has(k) && !own.includes(k));
    used.add(v);
    return v;
  });
}
const hex = (s) => s.map((v) => v.toString(16).padStart(2, '0')).join('');
const unhex = (t) => upTo(M.SOUND).map((i) => parseInt(t.slice(2 * i, 2 * i + 2), 16));
/** The rows a pattern has beside the pads, in a part's kit text: note:sound. */
const extrasOf = (kit) => String(kit ?? '').split(';').filter(Boolean).map((x) => { const [n, s] = x.split(':'); return { note: Number(n), sound: unhex(s) }; });
/** The drum grid's rows: the 64 pads, then the pattern's sounds that no pad has. */
export function rowsOf(kit, pads) {
  const notes = padNotes(pads), text = (s) => (P.SAMPLE_NAMES[s] || s === M.NO_SAMPLE ? P.sampleText(s) : `#${P.sampleText(s)}`); // PAD 5 #5: pad and sample
  return [...notes.map((note, i) => ({ note, pad: `PAD ${i + 1}`, sound: M.setupsOf(i).map((n) => text(M.soundOf(pads, n)[0])).filter((t) => t !== 'OFF').join(' + ') || 'OFF' })),
    ...extrasOf(kit).map(({ note, sound }) => ({ note, pad: 'No pad', sound: text(sound[0]) }))];
}
export const volume = (v) => (v & P.HIT.VOLUME) * 4 + 3;
const FLAGS = P.HIT.OPPOSITE | P.HIT.POSTQ | P.HIT.RANDOM;
export const channelOf = (st) => { const c = setting(st.copy?.head ?? initHead(), 'rxChannel'); return c > 15 ? 0 : c; };
export const tempoOf = (st) => st.tempo ?? setting(st.copy?.head ?? initHead(), 'tempo');
const plain = (st) => { const h = st.copy?.head ?? initHead(); return { steps: Array.from(h.slice(M.at(0x1df), M.at(0x1e3))), flags: setting(h, 'beats') | setting(h, 'autoVoice') << 4, mix: h[M.at(0x1c6)], length: Math.max(M.MIN_LENGTH, wordAt(h, P.NEW_LENGTH)), name: '' }; };
/**
 * A pattern for the groove pages. A hit goes on the pad with its sound, else on the first pad with its sample, else on a
 * row of its own; it keeps its own sound (snd, for the row `of`) until it moves to another row. The three hits of a level 4
 * pad are one there.
 */
export function patternModel(bytes, st, slot = null) {
  const p = bytes ? M.decodePattern(bytes) : { ...plain(st), hits: [], sounds: [] };
  const pads = padsAt(st) ?? initPads(), notes = padNotes(pads), key = (s) => s.join();
  const exact = new Map(), sample = new Map(), extras = new Map(), events = [];
  for (let i = 0; i < 48; i++) { const s = M.soundOf(pads, i); if (s[0] === M.NO_SAMPLE) continue; if (!exact.has(key(s))) exact.set(key(s), notes[i]); if (!sample.has(s[0])) sample.set(s[0], notes[i]); }
  const layered = upTo(16).map((k) => ({ note: notes[48 + k], sounds: M.setupsOf(48 + k).map((n) => M.soundOf(pads, n)).filter((s) => s[0] !== M.NO_SAMPLE).map(key) })).filter((x) => x.sounds.length > 1);
  const free = () => upTo(128).reverse().find((n) => !notes.includes(n) && ![...extras.values()].some((x) => x.note === n)) ?? 0;
  const rowFor = (s) => {
    const n = exact.get(key(s)) ?? sample.get(s[0]);
    if (n !== undefined) return n;
    if (!extras.has(s[0])) extras.set(s[0], { note: free(), sound: s });
    return extras.get(s[0]).note;
  };
  const add = (tick, note, hits) => events.push({ part: 'M', tick, note, vel: volume(hits[0].value), gate: 12, of: note, snd: hits.map((h) => [...p.sounds[h.sound], h.value]), ...flagsOf(hits[0].value) });
  for (let i = 0; i < p.hits.length;) {
    const { tick } = p.hits[i], now = [];
    while (i < p.hits.length && p.hits[i].tick === tick) now.push(p.hits[i++]);
    for (const l of layered) for (let k = 0; k + l.sounds.length <= now.length; k++) {
      const x = now.slice(k, k + l.sounds.length);
      if (x.every((h, q) => key(p.sounds[h.sound] ?? []) === l.sounds[q] && (h.value & FLAGS) === (x[0].value & FLAGS))) { add(tick, l.note, x); now.splice(k, l.sounds.length); k--; }
    }
    for (const h of now) if (p.sounds[h.sound]) add(tick, rowFor(p.sounds[h.sound]), [h]);
  }
  const kit = [...extras.values()].map((x) => `${x.note}:${hex(x.sound)}`).join(';');
  return { name: shownName(p.name), slot, ppq: M.TICKS, length: p.length, timeSig: [(p.flags & 15) + 1, 4], tempo: tempoOf(st), swing: 0.5, own: { name: p.name, steps: p.steps, flags: p.flags, mix: p.mix },
    parts: [{ key: 'M', label: 'Pads', kind: 'drum', channel: channelOf(st), kit, mute: false }], events };
}
const flagsOf = (v) => ({ opp: v & P.HIT.OPPOSITE ? 1 : 0, postQ: v & P.HIT.POSTQ ? 1 : 0, rand: v & P.HIT.RANDOM ? 1 : 0 });
/** -> bytes, or null for an empty pattern in an empty place (was: what the place holds). */
export function patternBytes(p, st, was = null) {
  const pads = padsAt(st) ?? initPads(), notes = padNotes(pads), base = plain(st), own = p.own ?? base;
  const extra = new Map(extrasOf(p.parts?.find((x) => x.key === 'M')?.kit).map((x) => [x.note, x.sound]));
  const sounds = [], keys = new Map(), hits = [];
  const place = (s) => { const k = s.join(); if (!keys.has(k)) { keys.set(k, sounds.length); sounds.push(s); } return keys.get(k); };
  for (const e of p.events) {
    if (e.note === undefined || e.ctl !== undefined) continue;
    const pad = notes.indexOf(e.note), kept = e.snd?.length && e.of === e.note ? e.snd : null;
    const list = kept ?? (pad >= 0 ? M.setupsOf(pad).map((n) => M.soundOf(pads, n)).filter((s, k) => k === 0 || s[0] !== M.NO_SAMPLE) : extra.has(e.note) ? [extra.get(e.note)] : []).map((s) => [...s, 0]);
    const opp = e.opp ?? (pad >= 0 ? P.read(M.setupOf(pads, M.setupsOf(pad)[0]), P.PAD_FIELDS[3]) : 0);
    const flags = (opp ? P.HIT.OPPOSITE : 0) | (e.postQ ? P.HIT.POSTQ : 0) | (e.rand ? P.HIT.RANDOM : 0);
    // a volume nobody touched stays as it is in each of the hits
    const louder = !kept || Math.floor(e.vel / 4) !== (kept[0][M.SOUND] & P.HIT.VOLUME);
    for (const x of list) hits.push({ tick: e.tick, sound: place(x.slice(0, M.SOUND)), value: (louder ? Math.max(0, Math.min(31, e.vel >> 2)) : x[M.SOUND] & P.HIT.VOLUME) | flags });
  }
  const next = { ...own, length: p.length, hits, sounds };
  if (!was && !hits.length && !own.name && p.length === base.length && same(own.steps, base.steps) && own.flags === base.flags && own.mix === base.mix) return null;
  return M.encodePattern(next);
}
export const songModel = (b) => { const s = b ? M.decodeSong(b) : { name: '', steps: [], tempo: 0, changes: [] }; return { ...s, loop: 0 }; };
export const songBytes = (s, was = null) => (was || s.steps.length || s.tempo || s.name ? M.encodeSong({ name: s.name ?? '', steps: s.steps.map((x) => ({ pattern: x.pattern, repeats: Math.max(1, Math.min(255, x.repeats ?? 1)) })), tempo: s.tempo ?? 0, changes: s.changes ?? [] }) : null);
