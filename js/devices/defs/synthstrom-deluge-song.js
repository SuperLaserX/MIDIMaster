// Synthstrom Deluge songs: automation, the arranger and audio clips, as the song file holds them. docs/devices/synthstrom-deluge.md.
// Automation: "0x", the value now (8 hex digits), then a point after the other: value, position (bit 31: the value runs there in a ramp).
// The arranger: each track has a list of places: position, length, clip (bit 31: a clip of the arranger only, FFFFFFFF: an empty place).
import * as X from './synthstrom-deluge-xml.js';
import * as F from './synthstrom-deluge-files.js';
import * as D from './synthstrom-deluge-data.js';

export const hex = (v, n = 8) => (v >>> 0).toString(16).toUpperCase().padStart(n, '0');
const MIN = -0x80000000, MAX = 0x7fffffff, RAMP = 0x80000000, range = (n) => Array.from({ length: n }, (_, i) => i);
/** The longest song of the unit, in ticks. */
export const LONGEST = 1610612736;
const trees = new WeakMap();
/** The song's elements (kept by its bytes): what the settings of the Song page change is not in here. */
export const treeOf = (d) => { if (!trees.has(d)) trees.set(d, X.parse(F.tail(d))); return trees.get(d); };
const SESSION = ['sessionClips', 'tracks'], OWN = ['arrangementOnlyTracks', 'arrangementOnlyClips'], CLIPS = ['instrumentClip', 'track', 'audioClip'];
export const quarter = (d) => 24 << F.get(d, 0, 'magnitude');
/** Beats a minute from the song's three clock numbers, and back. */
export const tempoOf = (d) => 110250 / (F.get(d, 0, 'ticktime') + (F.get(d, 0, 'tickpart') >>> 0) / 2 ** 32) / 2 ** F.get(d, 0, 'magnitude');
export function setTempo(d, bpm) { const t = 110250 / bpm / 2 ** F.get(d, 0, 'magnitude'), whole = Math.floor(t); F.put(d, 0, 'ticktime', whole); F.put(d, 0, 'tickpart', Math.floor((t - whole) * 2 ** 32) | 0); F.put(d, 0, 'temponow', Math.trunc(bpm * 100)); } // (the last one: the arranger plays at it)
/** For the lanes of the song itself: with what the Song page changed. */
const treeFor = (d, clip) => (clip === 'song' ? F.tree(d) : treeOf(d));
const kids = (doc, l) => X.child(doc, l)?.children ?? [], isClip = (c) => CLIPS.includes(c.name);
/** Every clip: { n (its element), list, at (its number in that list), own (of the arranger only) }. */
export const clipNodes = (doc) => [...SESSION, ...OWN].flatMap((list) => kids(doc, list).filter(isClip).map((n, at) => ({ n, list, at, own: OWN.includes(list) })));
export const rowsOf = (clip) => X.child(clip, 'noteRows')?.children.filter((r) => r.name === 'noteRow') ?? [];
export const lengthOf = (n) => Number(X.get(n, 'length') ?? X.get(n, 'trackLength') ?? 96);

// ---------------------------------------------------------------- tracks
const TRACKS = ['sound', 'kit', 'audioTrack', 'midi', 'midiChannel', 'mpeZone', 'cvChannel'];
export const trackNodes = (doc) => kids(doc, 'instruments').filter((n) => TRACKS.includes(n.name));
const MIDI = ['midi', 'midiChannel', 'mpeZone'], ZONES = { lower: 16, upper: 17 }, slot = (v) => (v in ZONES ? ZONES[v] : Number(v ?? 0));
/** The track a clip plays, by the names the unit goes by. */
export function trackOf(doc, clip) {
  const all = trackNodes(doc), g = (k) => X.get(clip, k);
  if (clip.name === 'audioClip') return all.find((t) => t.name === 'audioTrack' && X.get(t, 'name') === g('trackName')) ?? null;
  if (g('midiChannel') !== undefined) return all.find((t) => MIDI.includes(t.name) && slot(X.get(t, 'channel') ?? X.get(t, 'zone')) === slot(g('midiChannel')) && Number(X.get(t, 'suffix') ?? -1) === Number(g('midiChannelSuffix') ?? -1)) ?? null;
  if (g('cvChannel') !== undefined) return all.find((t) => t.name === 'cvChannel' && Number(X.get(t, 'channel') ?? 0) === Number(g('cvChannel'))) ?? null;
  const name = g('instrumentPresetName'), folder = g('instrumentPresetFolder'); if (name === undefined) return null;
  return all.find((t) => ['sound', 'kit'].includes(t.name) && X.get(t, 'presetName') === name && (folder === undefined || X.get(t, 'presetFolder') === undefined || X.get(t, 'presetFolder') === folder)) ?? null;
}
const KIND = (t) => (t.name === 'sound' ? 'synth' : t.name === 'kit' ? 'kit' : t.name === 'audioTrack' ? 'audio' : t.name === 'cvChannel' ? 'cv' : 'midi');
const zoneName = (v) => (v > 15 ? `MPE ${v === 16 ? 'lower' : 'upper'} zone` : `MIDI Ch ${v + 1}`);
const trackName = (t) => ({ synth: () => X.get(t, 'presetName'), kit: () => X.get(t, 'presetName'), audio: () => X.get(t, 'name'), cv: () => `CV ${Number(X.get(t, 'channel') ?? 0) + 1}`, midi: () => `${zoneName(slot(X.get(t, 'channel') ?? X.get(t, 'zone')))}${Number(X.get(t, 'suffix') ?? -1) >= 0 ? String.fromCharCode(65 + Number(X.get(t, 'suffix'))) : ''}` })[KIND(t)]() ?? '';
const EMPTY = 0xffffffff, instancesAt = (t) => (X.get(t, 'clipInstances') !== undefined ? 'clipInstances' : X.get(t, 'trackInstances') !== undefined ? 'trackInstances' : 'clipInstances');
function placesOf(doc, t, nodes = clipNodes(doc)) {
  const text = (X.get(t, instancesAt(t)) ?? '').replace(/^0x/i, ''), out = [];
  for (let i = 0; i + 24 <= text.length; i += 24) {
    const [at, len, code] = [0, 8, 16].map((k) => parseInt(text.slice(i + k, i + k + 8), 16)), own = code >= RAMP;
    out.push({ at, len, clip: code === EMPTY ? null : nodes.findIndex((c) => c.own === own && c.at === (own ? code - RAMP : code)) });
  }
  return out;
}
/** The tracks: { index, kind, name, muted, solo, places: [{ at, len, clip (a number of clips(), null: empty, -1: gone) }] }. */
export function tracks(d) {
  const doc = treeOf(d), nodes = clipNodes(doc);
  return trackNodes(doc).map((t, index) => ({ index, kind: KIND(t), name: trackName(t), muted: X.get(t, 'isMutedInArrangement') === '1', solo: X.get(t, 'isSoloingInArrangement') === '1', places: placesOf(doc, t, nodes) }));
}
/** The clips a track can play: their numbers. */
export const clipsOf = (d, t) => { const doc = treeOf(d), node = trackNodes(doc)[t]; return clipNodes(doc).flatMap((c, i) => (trackOf(doc, c.n) === node ? [i] : [])); };
export const arrangedLength = (d) => tracks(d).reduce((a, t) => t.places.reduce((b, p) => Math.max(b, p.at + p.len), a), 0);

/** Reads all places as elements, lets fn change the clips, and numbers them again. A clip of the arranger without a place goes: the unit drops it too. */
function renumber(doc, fn) {
  const before = clipNodes(doc), lists = trackNodes(doc).map((t) => ({ t, places: placesOf(doc, t, before).filter((p) => p.clip !== -1).map((p) => ({ ...p, n: p.clip === null ? null : before[p.clip].n })) }));
  const macros = kids(doc, 'sessionMacros').filter((m) => X.get(m, 'clip') !== undefined).map((m) => ({ m, n: before.find((c) => !c.own && c.at === Number(X.get(m, 'clip')))?.n }));
  const r = fn(lists, before); if (r === false) return false;
  const used = new Set(lists.flatMap((l) => l.places.map((p) => p.n)));
  for (const l of OWN) { const box = X.child(doc, l); if (!box) continue; box.children = box.children.filter((n) => !isClip(n) || used.has(n)); if (!box.children.length) doc.children.splice(doc.children.indexOf(box), 1); }
  const now = clipNodes(doc), code = (n) => { if (!n) return EMPTY; const c = now.find((x) => x.n === n); return c.own ? c.at + RAMP : c.at; };
  for (const { t, places } of lists) {
    const at = instancesAt(t), text = places.map((p) => hex(p.at) + hex(p.len) + hex(code(p.n))).join('');
    if (text) X.set(t, at, `0x${text}`); else X.remove(t, at);
  }
  for (const { m, n } of macros) { const c = now.find((x) => x.n === n); if (c) X.set(m, 'clip', c.at); }
  return r ?? true;
}
/** Places of a track in order. Throws a plain sentence where the unit would drop one. */
function inOrder(places) {
  places.sort((a, b) => a.at - b.at); let end = 0;
  for (const p of places) { if (p.at < end) throw new Error('Two clips of a track cannot play at the same time.'); if (p.len < 1) throw new Error('A clip needs a length.'); end = p.at + p.len; if (end > LONGEST) throw new Error('This is after the longest song the Deluge knows.'); }
  return places;
}
const ownList = (doc) => { let box = OWN.map((l) => X.child(doc, l)).find(Boolean); if (!box) { const i = doc.children.findIndex((c) => SESSION.includes(c.name)); doc.children.splice(i + 1, 0, box = X.node(OWN[0])); } return box; };
const copyOf = (n) => { const c = X.parse(X.print(n), [n.name]); for (const k of ['beingEdited', 'selected', 'isSyncScaleClip', 'isArmedForRecording', 'isSoloing']) X.remove(c, k); return c; };
const place = (fn) => (d, t, ...a) => F.rework(d, (doc) => renumber(doc, (lists, nodes) => { const l = lists[t].places, r = fn(l, a, doc, nodes, trackNodes(doc)[t]); if (r === false) return false; inOrder(l); return true; }));
const mine = (doc, c, node) => { if (c && trackOf(doc, c.n) !== node) throw new Error('This clip belongs to another track.'); };
/** A clip (null: an empty place) at a position. */
export const addPlace = place((l, [clip, at, len], doc, nodes, node) => {
  const c = clip === null ? null : nodes[clip]; mine(doc, c, node); if (c?.own) throw new Error('A clip of the arranger only has one place. Make a copy of it first.');
  l.push({ at: Math.max(0, Math.round(at)), len: Math.round(len ?? (c ? lengthOf(c.n) : 384)), n: c?.n ?? null });
});
export const setPlace = place((l, [i, x]) => { Object.assign(l[i], { ...(x.at !== undefined ? { at: Math.max(0, Math.round(x.at)) } : {}), ...(x.len !== undefined ? { len: Math.max(1, Math.round(x.len)) } : {}) }); });
/** Another clip of the same track in a place. */
export const swapPlace = place((l, [i, clip], doc, nodes, node) => { const c = clip === null ? null : nodes[clip]; mine(doc, c, node); if (c?.own && l[i].n !== c.n) throw new Error('A clip of the arranger only has one place.'); l[i].n = c?.n ?? null; });
export const removePlace = place((l, [i]) => { l.splice(i, 1); });
/** The clip of a place becomes one of its own (white on the unit): changes in it no longer reach the others. */
export const uniquePlace = place((l, [i], doc, nodes) => { const n = l[i].n; if (!n || nodes.find((c) => c.n === n).own) return false; const c = copyOf(n); X.remove(c, 'section'); ownList(doc).children.push(c); l[i].n = c; return true; });
/** The same clip once more behind a place, where there is room; a clip of the arranger only is copied. */
export const repeatPlace = place((l, [i], doc, nodes) => {
  const p = l[i], at = p.at + p.len; if (l.some((x) => x !== p && x.at < at + p.len && x.at + x.len > at)) throw new Error('No room behind this clip.');
  let n = p.n; if (n && nodes.find((c) => c.n === n).own) ownList(doc).children.push(n = copyOf(n)); l.push({ at, len: p.len, n });
});
export const setTrack = (d, t, key, on) => F.rework(d, (doc) => { const n = trackNodes(doc)[t]; if (on) X.set(n, key, 1); else X.remove(n, key); return true; });
/** A second clip with the same notes, sound and automation: off, behind the first. One of the arranger only gets a place behind the last of its track. */
export const doubleClip = (d, i) => F.rework(d, (doc) => renumber(doc, (lists, nodes) => {
  const c = nodes[i], copy = copyOf(c.n), box = X.child(doc, c.list); X.set(copy, 'isPlaying', '0'); if (X.get(copy, 'clipName')) X.set(copy, 'clipName', `${X.get(copy, 'clipName')} 2`);
  box.children.splice(box.children.indexOf(c.n) + 1, 0, copy);
  if (c.own) { const l = lists.find((x) => x.places.some((p) => p.n === c.n)).places; l.push({ at: Math.max(...l.map((p) => p.at + p.len)), len: lengthOf(c.n), n: copy }); inOrder(l); }
  return true;
}));
export const clipIsOwn = (d, i) => clipNodes(treeOf(d))[i]?.own ?? false;
/** What the arranger of a song remembers. */
export const songValue = (d, key) => X.get(treeOf(d), key);
export const setSong = (d, key, v) => F.rework(d, (doc) => { if (v === null) X.remove(doc, key); else X.set(doc, key, v); return true; });
/** The sections in use: { id, repeats (0: endless, 1 and up: times, -1 shared, -2 alone) }. */
export function sections(d) { const doc = treeOf(d), used = new Set(clipNodes(doc).filter((c) => !c.own).map((c) => Number(X.get(c.n, 'section') ?? 0))); return [...used].sort((a, b) => a - b).map((id) => ({ id, repeats: Number(X.get(kids(doc, 'sections').find((s) => Number(X.get(s, 'id')) === id) ?? X.node('x'), 'numRepeats') ?? 0) })); }
export const setRepeats = (d, id, v) => F.rework(d, (doc) => { let box = X.child(doc, 'sections'); if (!box) doc.children.push(box = X.node('sections')); let s = box.children.find((x) => Number(X.get(x, 'id')) === id); if (!s) box.children.push(s = X.node('section', { id: String(id) }, [], { flat: true })); X.set(s, 'numRepeats', v); return true; });

// ---------------------------------------------------------------- automation: how a stored number shows, with parts of a step
const scale = (min, max, lo, hi, center) => ({ min, max, center, from: (raw) => min + (raw - lo) * (max - min) / (hi - lo + 1), to: (v) => Math.max(lo, Math.min(hi, Math.round(lo + (v - min) * (hi - lo + 1) / (max - min)))) });
export const SCALE = {
  u: scale(0, 50, MIN, MAX), h: scale(0, 50, 0, MAX), p: scale(-25, 25, MIN, MAX, 0), k: scale(-64, 64, MIN, MAX, 0),
  cable: scale(-50, 50, -0x40000000, 0x3fffffff, 0), cc: scale(0, 128, MIN, MAX), press: scale(0, 128, 0, MAX), bend: scale(-8192, 8192, MIN, MAX, 0),
  tempo: { min: 20, max: 300, from: (raw) => raw / 100, to: (v) => Math.max(100, Math.round(v * 100)) },
};
/** A stored number as text: whole steps plain, others with two places. */
export const shown = (v, raw) => { const x = SCALE[v].from(raw), t = Math.min(x, SCALE[v].max === 128 ? 127.99 : Infinity).toFixed(2).replace(/\.?0+$/, ''); return t === '-0' ? '0' : t; };
export const typed = (v, t) => { const n = Number(String(t).trim().replace(',', '.')); return String(t).trim() && Number.isFinite(n) ? SCALE[v].to(n) : null; };
export function parseAuto(text, def = 0) {
  if (text === undefined || text === null || text === '') return { now: def, points: [] };
  if (!/^0x/i.test(text)) return { now: parseInt(text, 10) | 0, points: [] };
  const t = text.slice(2), at = (i) => parseInt(t.slice(i, i + 8), 16), points = []; let last = -1;
  for (let i = 8; i + 16 <= t.length; i += 16) { const p = at(i + 8), pos = p >= RAMP ? p - RAMP : p; if (pos <= last) continue; last = pos; points.push({ at: pos, value: at(i) | 0, ramp: p >= RAMP }); }
  return { now: at(0) | 0, points };
}
export const autoText = ({ now, points }) => `0x${hex(now)}${points.map((p) => hex(p.value) + hex(p.ramp ? p.at + RAMP : p.at)).join('')}`;
/** Points in order, one a position, inside the length. */
export function tidy(points, length) { const by = new Map(); for (const p of points) { const at = Math.round(p.at); if (at >= 0 && at < length) by.set(at, { at, value: Math.max(MIN, Math.min(MAX, Math.round(p.value))), ramp: !!p.ramp }); } return [...by.values()].sort((a, b) => a.at - b.at); }
/** The value at a position, as the unit runs it: a ramp starts at the point before, and the clip goes round. */
export function valueAt({ now, points }, pos, length) {
  if (!points.length) return now; const i = points.findLastIndex((p) => p.at <= pos), a = points.at(i), b = points[(i + 1) % points.length]; // (-1: the last point)
  if (!b.ramp || points.length < 2) return a.value; const span = (b.at - a.at + length) % length || length, on = (pos - a.at + length) % length; return a.value + (b.value - a.value) * on / span;
}

/** The settings a lane can have: [id, label, group, scale, value when missing]. id: where it stands inside the element with the values. */
const laneList = (table, at) => table.filter((s) => s.label && s.kind === 'x' && s.at.startsWith(`${at}/`) && !s.at.endsWith('/stutterRate')).map((s) => ({ id: s.at.slice(at.length + 1), label: s.label, group: s.group, view: SCALE[s.view] ? s.view : 'u', def: s.def }));
const SOUND = laneList(D.SOUND, 'defaultParams'), KIT = [...laneList(D.KIT, 'defaultParams'), ...SOUND.filter((s) => s.group === 'Arpeggiator')], AUDIO = laneList(D.KIT, 'defaultParams'), SONG = [{ id: 'tempo', label: 'Tempo (BPM)', group: 'Song', view: 'tempo', def: 0 }, ...laneList(D.SONG, 'songParams')];
const EXPRESSION = (note) => [['pitchBend', 'Pitch Bend', 'bend'], ['yExpression', note ? 'Y' : 'Mod Wheel (Y)', note ? 'k' : 'press'], ['pressure', note ? 'Pressure' : 'Aftertouch', 'press']].map(([id, label, view]) => ({ id: `expressionData/${id}`, label, group: note ? 'MPE' : 'Expression', view, def: 0 }));
const BOX = { synth: 'soundParams', kit: 'kitParams', audio: 'params', song: 'songParams', row: 'soundParams' };
const kindOf = (doc, n) => (n.name === 'audioClip' ? 'audio' : X.get(n, 'midiChannel') !== undefined ? 'midi' : X.get(n, 'cvChannel') !== undefined ? 'cv' : trackOf(doc, n)?.name === 'kit' || rowsOf(n).some((r) => X.get(r, 'drumIndex') !== undefined) ? 'kit' : 'synth');
const drumsOf = (kit) => X.child(kit, 'soundSources')?.children ?? [];
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], noteName = (n) => `${NOTE(n)}${Math.floor(n / 12) - 2}`, NOTE = (n) => NAMES[((n % 12) + 12) % 12];
/** Where a clip has automation: { key: '' (the clip), 'd3' (kit row 4), 'y60' (one note, MPE), label }. clip: a number of clips(), or 'song'. */
export function hosts(d, clip) {
  if (clip === 'song') return [{ key: '', label: 'Song' }];
  const doc = treeOf(d), n = clipNodes(doc)[clip].n, kind = kindOf(doc, n);
  if (kind === 'kit') return [{ key: '', label: 'Whole kit' }, ...drumsOf(trackOf(doc, n)).map((s, i) => ({ key: `d${i}`, label: X.get(s, 'name') || `Row ${i + 1}` }))];
  if (kind === 'audio') return [{ key: '', label: 'Audio clip' }];
  return [{ key: '', label: 'Whole clip' }, ...rowsOf(n).filter((r) => X.get(r, 'y') !== undefined).map((r) => ({ key: `y${X.get(r, 'y')}`, label: `Note ${noteName(Number(X.get(r, 'y')))}` }))];
}
const rowOf = (n, key) => rowsOf(n).find((r) => (key[0] === 'd' ? X.get(r, 'drumIndex') : X.get(r, 'y')) === key.slice(1)) ?? null;
/** The element with the values, and the length of its lanes. */
function hostNode(doc, clip, key) {
  if (clip === 'song') return { n: doc, kind: 'song', length: LONGEST };
  const { n } = clipNodes(doc)[clip], kind = kindOf(doc, n), length = lengthOf(n); if (!key) return { n, clip: n, kind, length };
  const r = rowOf(n, key), drum = key[0] === 'd' ? drumsOf(trackOf(doc, n))[Number(key.slice(1))] : null;
  return { n: r, clip: n, kind: drum ? (drum.name === 'sound' ? 'row' : 'out') : 'note', drum, length: Number((r && X.get(r, 'length')) || length) };
}
const short = (t) => (/^0x[0-9a-f]{9}/i.test(t) ? t.slice(0, 10) : t);
/** Values without their automation, everywhere under an element. */
export function still(n) { for (const [k, v] of n.attrs) n.attrs.set(k, short(v)); if (n.children.length === 0) n.text = short(n.text.trim()); n.children.forEach(still); return n; }
/** The values of a sound where the clip has none yet: what the unit would take, so nothing else changes. */
function fresh(doc, h, box) {
  const from = h.drum ?? trackOf(doc, h.clip), others = clipNodes(doc).filter((c) => c.n !== h.clip && trackOf(doc, c.n) === trackOf(doc, h.clip)).map((c) => (h.drum ? rowOf(c.n, `d${drumsOf(trackOf(doc, h.clip)).indexOf(h.drum)}`) : c.n)).map((n) => n && X.child(n, box)).find(Boolean), src = X.child(from, 'defaultParams') ?? others;
  if (!src) throw new Error('This clip has no sound settings of its own yet. Load and save the song on the Deluge once, then open it here.');
  const p = still(X.parse(X.print(src), [src.name])); p.name = box; return p;
}
const cableId = (c, of) => `cable:${X.get(c, 'source')}>${of ? `${X.get(of, 'source')}>${X.get(of, 'destination')}` : X.get(c, 'destination')}`;
const cablesOf = (box) => (X.child(box, 'patchCables')?.children ?? []).flatMap((c) => [{ c, id: cableId(c) }, ...(X.child(c, 'depthControlledBy')?.children ?? []).map((x) => ({ c: x, id: cableId(x, c), of: c }))]);
const named = (list, k) => list.find(([x]) => x === k)?.[1] ?? k;
const cableLabel = ({ c, of }) => `${named(D.SOURCES, X.get(c, 'source'))} > ${of ? `depth of ${named(D.SOURCES, X.get(of, 'source'))} > ${named(D.PATCHED, X.get(of, 'destination'))}` : named(D.PATCHED, X.get(c, 'destination'))}`;
const ccs = (n) => X.child(n, 'midiParams')?.children.filter((p) => /^\d+$/.test(X.get(p, 'cc') ?? '')) ?? [];
/** Every lane of a place: { id, label, group, view, def, points (how many), set (the file holds a value) }. */
export function lanes(d, clip, key = '') {
  const doc = treeFor(d, clip), h = hostNode(doc, clip, key), box = h.n && BOX[h.kind] ? X.child(h.n, BOX[h.kind]) : null, list = [];
  const table = { synth: SOUND, row: SOUND, kit: KIT, audio: AUDIO, song: SONG }[h.kind] ?? [];
  list.push(...table.map((s) => ({ ...s, text: box ? X.get(box, s.id) : undefined })));
  if (box && (h.kind === 'synth' || h.kind === 'row')) list.push(...cablesOf(box).map((x) => ({ id: x.id, label: cableLabel(x), group: 'Modulation', view: 'cable', def: 0, text: X.get(x.c, 'amount') })));
  if (h.kind === 'midi') { const there = new Map(ccs(h.n).map((p) => [Number(X.get(p, 'cc')), X.get(p, 'value')])); list.push(...range(120).map((cc) => ({ id: `cc:${cc}`, label: `CC ${cc}`, group: 'Controllers', view: 'cc', def: 0, text: there.get(cc) }))); }
  if (!['kit', 'audio', 'song'].includes(h.kind)) list.push(...EXPRESSION(!!key).map((s) => ({ ...s, text: h.n ? X.get(h.n, s.id) : undefined })));
  return list.map(({ text, ...s }) => ({ ...s, set: text !== undefined, points: parseAuto(text, s.def).points.length }));
}
export const laneLength = (d, clip, key = '') => hostNode(treeOf(d), clip, key).length;
function find(doc, h, id) {
  if (id.startsWith('cc:')) { const p = ccs(h.n).find((x) => X.get(x, 'cc') === id.slice(3)); return p && [p, 'value']; }
  if (id.startsWith('expressionData/')) return h.n && [h.n, id];
  const box = h.n && X.child(h.n, BOX[h.kind]); if (!box) return null;
  if (id.startsWith('cable:')) { const x = cablesOf(box).find((c) => c.id === id); return x && [x.c, 'amount']; }
  return [box, id];
}
/** One lane: { now, points: [{ at, value, ramp }] }. A row or clip without values of its own shows those of its sound; the tempo is the song's. */
export function lane(d, clip, key, id) {
  const doc = treeFor(d, clip), h = hostNode(doc, clip, key), x = find(doc, h, id), text = x ? X.get(...x) : undefined, from = text === undefined && (h.drum || (h.clip && h.kind === 'synth')) ? X.child(h.drum ?? trackOf(doc, h.clip), 'defaultParams') : null, own = from && !/[:]|^expression/.test(id) ? X.get(from, id) : undefined;
  const l = parseAuto(own === undefined ? text : own.slice(0, 10), lanes(d, clip, key).find((y) => y.id === id)?.def ?? 0); return clip === 'song' && id === 'tempo' ? { ...l, now: Math.round(tempoOf(d) * 100) } : l;
}
/** The song with a lane changed. No points: the setting stands still at its value. */
export function setLane(d, clip, key, id, { now, points }) {
  if (!lanes(d, clip, key).some((l) => l.id === id) && (points.length || id !== 'stutterRate')) throw new Error('This setting cannot have automation here.');
  const n = F.rework(d, (doc) => {
    let h = hostNode(doc, clip, key);
    if (!h.n) { const box = X.child(h.clip, 'noteRows') ?? h.clip.children[h.clip.children.push(X.node('noteRows')) - 1]; box.children.push(X.node('noteRow', { drumIndex: key.slice(1) })); h = hostNode(doc, clip, key); }
    const text = autoText({ now, points: tidy(points, h.length) });
    if (id.startsWith('cc:') && !find(doc, h, id)) { let box = X.child(h.n, 'midiParams'); if (!box) h.n.children.unshift(box = X.node('midiParams')); box.children.push(X.node('param', {}, [X.node('cc', {}, [], { text: id.slice(3) }), X.node('value', {}, [], { text })])); return true; }
    if (!id.startsWith('cc:') && !id.startsWith('expressionData/') && !X.child(h.n, BOX[h.kind])) h.n.children.unshift(h.kind === 'song' || h.kind === 'audio' ? X.node(BOX[h.kind]) : fresh(doc, h, BOX[h.kind]));
    const x = find(doc, h, id); if (!x) return false; X.set(...x, text); return true;
  });
  if (n && clip === 'song' && id === 'tempo') setTempo(n, Math.max(20, now / 100)); return n;
}
/** A shorter clip: points behind the end go (the unit would put one right on the end at the start). */
export function trimLanes(clip, length) {
  const cut = (n, max) => {
    const own = n.name === 'noteRow' ? Number(X.get(n, 'length') ?? 0) || max : max, one = (t) => { if (!/^0x[0-9a-f]{24}/i.test(t)) return t; const a = parseAuto(t); return autoText({ now: a.now, points: tidy(a.points, own) }); };
    for (const [k, v] of n.attrs) if (!/^noteData/.test(k)) n.attrs.set(k, one(v)); if (!n.children.length && !/^noteData/.test(n.name)) n.text = one(n.text.trim()); n.children.forEach((c) => cut(c, own));
  };
  cut(clip, length);
}

// ---------------------------------------------------------------- audio clips
export const PRIORITY = D.OPTIONS.prio, MODES = [['Player', 'Player'], ['Sampler', 'Sampler'], ['Looper/FX', 'Looper / FX']];
export const INPUTS = [['none', 'None'], ['left', 'Left'], ['right', 'Right'], ['stereo', 'Stereo'], ['balanced', 'Balanced'], ['mix', 'Mix (all of the song)'], ['output', 'Output'], ['specificTrack', 'Another track']];
/** The settings of an audio clip: [key, label, what, value when missing, help]. */
export const AUDIO_FIELDS = [
  ['startSamplePos', 'Start', 'frames', 0, 'In samples from the start of the file'], ['endSamplePos', 'End', 'frames', 9999999, 'In samples. The part from start to end fills the length of the clip'],
  ['reversed', 'Reverse', 'onoff', 0], ['pitchSpeedIndependent', 'Pitch Apart From Speed', 'onoff', 1, 'On: the clip follows the tempo and keeps its pitch. Off: the pitch follows the speed'],
  ['transpose', 'Transpose', [-96, 96], 0, 'Semitones'], ['cents', 'Cents', [-100, 100], 0], ['attack', 'Attack', 'u', MIN, 'Fade in at the start of the clip'],
  ['linearInterpolation', 'Linear Interpolation', 'onoff', 0, 'Off: sinc, of better quality'], ['priority', 'Priority', PRIORITY, 1, 'When the unit runs out of voices, low ones end first'], ['overdubsShouldCloneAudioTrack', 'Overdubs On A New Track', 'onoff', 1, 'Where an overdub of this clip goes'],
];
export const audioValue = (d, i, key, def) => { const v = X.get(clipNodes(treeOf(d))[i].n, key); return v === undefined ? def : Number(v); };
export const audioFile = (d, i) => X.get(clipNodes(treeOf(d))[i].n, 'filePath') ?? '';
const SPARSE = new Set(['reversed', 'linearInterpolation', 'transpose', 'cents']); // written only when they are not 0
export const setAudio = (d, i, x) => F.rework(d, (doc) => { const { n } = clipNodes(doc)[i]; for (const [k, v] of Object.entries(x)) if (SPARSE.has(k) && !Number(v)) X.remove(n, k); else X.set(n, k, k === 'filePath' || k === 'clipName' ? X.clean(v) : v); if (Number(X.get(n, 'endSamplePos') ?? 9999999) <= Number(X.get(n, 'startSamplePos') ?? 0)) throw new Error('The end must be after the start.'); return true; });
/** The track an audio clip plays on, and its effects (the table of a kit's). */
const audioTrack = (doc, i) => trackOf(doc, clipNodes(doc)[i].n);
export const trackValue = (d, i, key) => X.get(audioTrack(treeOf(d), i), key);
export const setTrackValue = (d, i, key, v) => F.rework(d, (doc) => { X.set(audioTrack(doc, i), key, v); return true; });
export const EFFECTS = D.KIT.filter((s) => !s.at.startsWith('defaultParams/'));
export const effect = (d, i, s) => F.settingOf(audioTrack(treeOf(d), i), s);
export const setEffect = (d, i, s, v) => F.rework(d, (doc) => { F.setSetting(audioTrack(doc, i), s, v); return true; });
export const audioTracks = (d) => trackNodes(treeOf(d)).filter((t) => t.name === 'audioTrack').map((t) => X.get(t, 'name') ?? '');
/** A new audio clip with a WAV file. track: one that is there, or null for a new one. frames: how long the file is, when known. */
export function newAudio(d, { file, track = null, length, section = 0, frames = 0 }) {
  const there = audioTracks(d); let name = track; if (name === null) { let k = 1; while (there.includes(`AUDIO${k}`)) k++; name = `AUDIO${k}`; }
  return F.rework(d, (doc) => renumber(doc, () => {
    let ins = X.child(doc, 'instruments'), box = SESSION.map((l) => X.child(doc, l)).find(Boolean);
    if (!ins) doc.children.push(ins = X.node('instruments')); if (!box) doc.children.push(box = X.node('sessionClips'));
    if (!there.includes(name)) ins.children.push(F.plain(X.node('audioTrack', { name, mode: 'Player', inputChannel: 'none', outputRecordingIndex: '-1', isArmedForRecording: '0', activeModFunction: '0', colour: '0' }), EFFECTS));
    const params = F.plain(X.node('x'), D.KIT, (s) => !s.at.startsWith('defaultParams/')).children[0]; params.name = 'params';
    box.children.push(X.node('audioClip', { clipName: X.clean(file.split('/').at(-1).replace(/\.\w+$/, '')), trackName: name, filePath: X.clean(file), startSamplePos: '0', endSamplePos: String(frames || 9999999), pitchSpeedIndependent: '1', attack: String(MIN), priority: '1', overdubsShouldCloneAudioTrack: '1', isPlaying: '0', isSoloing: '0', isArmedForRecording: '0', length: String(Math.round(length)), colourOffset: '0', section: String(section) }, [params]));
    return true;
  }));
}
