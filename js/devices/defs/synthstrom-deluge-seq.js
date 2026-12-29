// Synthstrom Deluge: the clips of a song. Their notes are shown in the shared pattern views (the page's own: nothing is sent, the song file holds them).
// A note of the file: position, length (8 hex digits each), velocity, lift, probability, iterance (4 digits), fill. docs/devices/synthstrom-deluge.md.
import { h, clear, shortNote } from '../../core/ui/dom.js';
import { view as grooveView } from '../generic/views/groove-pattern.js';
import * as X from './synthstrom-deluge-xml.js';
import * as F from './synthstrom-deluge-files.js';
import * as S from './synthstrom-deluge-song.js';
import { laneEditor } from './synthstrom-deluge-lanes.js';
import { audioPane, askNew } from './synthstrom-deluge-audio.js';

const KEY = 'song', hex = (v, n) => (v >>> 0).toString(16).toUpperCase().padStart(n, '0'), range = (n) => Array.from({ length: n }, (_, i) => i);
const LIFT = 64, ALWAYS = 20;
// ---------------------------------------------------------------- notes
/** Plays: every time, the first or last time, or some times of 2 to 8. */
const STEPS = [[0, 'Always'], [1, 'First time'], [2, 'Last time'], ...range(7).flatMap((i) => range(i + 2).map((k) => [((i + 2) << 8) | (1 << k), `${k + 1} of ${i + 2}`]))];
const older = (i) => STEPS[i + 2]?.[0] ?? 0; // files before the first and last time were there: 1 = 1 of 2
const iteranceName = (v) => STEPS.find(([x]) => x === v)?.[1] ?? (v >> 8 ? `${range(v >> 8).filter((k) => v >> k & 1).map((k) => k + 1).join('+') || 'none'} of ${v >> 8}` : 'Last time');
const SHAPES = [['noteDataWithSplitProb', 28], ['noteDataWithIteranceAndFill', 26], ['noteDataWithLift', 22], ['noteData', 20]];
/** The notes of a row: [{ at, len, vel, lift, prob, iter, fill }]. */
export function notesOf(row) {
  const [name, n] = SHAPES.find(([k]) => X.get(row, k) !== undefined) ?? []; if (!name) return [];
  const t = X.get(row, name).replace(/^0x/i, ''), out = [];
  for (let i = 0; i + n <= t.length; i += n) {
    const v = (a, k) => parseInt(t.slice(i + a, i + a + k), 16), x = { at: v(0, 8), len: Math.max(1, v(8, 8)), vel: v(16, 2), lift: n > 20 ? v(18, 2) : LIFT, prob: v(n > 20 ? 20 : 18, 2), iter: 0, fill: 0 };
    if (n === 28) { x.iter = v(22, 4); x.fill = v(26, 2); } else if (n === 26) { x.iter = older(v(22, 2)); x.fill = v(24, 2); }
    else if (x.prob === 0 || x.prob === 128) { x.fill = x.prob ? 1 : 2; x.prob = ALWAYS; } else if (x.prob > ALWAYS && x.prob <= ALWAYS + 35) { x.iter = older(x.prob - ALWAYS); x.prob = ALWAYS; }
    if (!x.lift || x.lift > 127) x.lift = LIFT;
    out.push(x);
  }
  return out;
}
export const noteText = (list) => `0x${list.map((x) => `${hex(x.at, 8)}${hex(x.len, 8)}${hex(x.vel, 2)}${hex(x.lift ?? LIFT, 2)}${hex(x.prob ?? ALWAYS, 2)}${hex(x.iter ?? 0, 4)}${hex(x.fill ?? 0, 2)}`).join('')}`;

// ---------------------------------------------------------------- clips
const { treeOf, clipNodes, trackOf, rowsOf, lengthOf } = S, instrumentOf = (doc, clip) => { const t = trackOf(doc, clip); return t && ['sound', 'kit'].includes(t.name) ? t : null; };
const drumsOf = (kit) => (X.child(kit, 'soundSources')?.children ?? []).map((s, i) => X.get(s, 'name') || `Row ${i + 1}`);
/** The clips: { kind: synth, kit, midi, cv or audio, name, sound, channel, length, section, on, notes, arranger, drums }. */
export function clips(d) {
  const doc = treeOf(d);
  return clipNodes(doc).map(({ n, own }, index) => {
    const ins = instrumentOf(doc, n), midi = X.get(n, 'midiChannel'), cv = X.get(n, 'cvChannel');
    const kind = n.name === 'audioClip' ? 'audio' : midi !== undefined ? 'midi' : cv !== undefined ? 'cv' : ins?.name === 'kit' || rowsOf(n).some((r) => X.get(r, 'drumIndex') !== undefined) ? 'kit' : 'synth';
    return { index, kind, name: X.get(n, 'clipName') ?? '', sound: kind === 'audio' ? X.get(n, 'trackName') ?? '' : kind === 'midi' ? `MIDI Ch ${Number(midi) + 1}` : kind === 'cv' ? `CV ${Number(cv) + 1}` : X.get(n, 'instrumentPresetName') ?? '', length: lengthOf(n), section: Number(X.get(n, 'section') ?? 0), on: X.get(n, 'isPlaying') === '1', notes: rowsOf(n).reduce((a, r) => a + notesOf(r).length, 0), arranger: own, drums: kind === 'kit' && ins ? drumsOf(ins) : [] };
  });
}
export const { quarter, tempoOf, setTempo } = S;
/** The note a kit row has here: 36 and up, as the unit's MIDI Follow plays them; a very big kit starts lower. */
export const kitBase = (rows) => (rows > 92 ? Math.max(0, 128 - rows) : 36);

const noteAt = (c, r) => (c.kind === 'kit' ? kitBase(c.drums.length) + Number(X.get(r, 'drumIndex') ?? -1000) : Number(X.get(r, 'y') ?? -1000));
/** A clip as the shared pattern model. */
export function toPattern(d, i, channel = null) {
  const c = clips(d)[i], n = clipNodes(treeOf(d))[i].n, events = [];
  for (const r of rowsOf(n)) { const note = noteAt(c, r); if (note < 0 || note > 127) continue; for (const x of notesOf(r)) events.push({ part: 'x', tick: x.at, note, vel: x.vel || 1, gate: x.len, lift: x.lift, prob: x.prob, iter: x.iter, fill: x.fill }); }
  return {
    name: c.name || c.sound, ppq: quarter(d), length: c.length, timeSig: [4, 4], tempo: Math.round(tempoOf(d) * 10) / 10, swing: 0.5,
    parts: [c.kind === 'kit' ? { key: 'x', label: c.sound || 'Kit', kind: 'drum', channel, kit: 'rows' } : { key: 'x', label: c.sound, kind: 'melodic', channel }],
    events: events.sort((a, b) => a.tick - b.tick || a.note - b.note),
  };
}
/** Notes of one row may not overlap: the unit drops the second. The first one ends earlier here. */
function tidyRow(list, length) {
  const out = []; for (const x of list.sort((a, b) => a.at - b.at)) { const last = out.at(-1); if (last && last.at === x.at) continue; if (last && last.at + last.len > x.at) last.len = x.at - last.at; out.push(x); }
  for (const x of out) x.len = Math.max(1, Math.min(x.len, length)); return out;
}
/** The song with the notes and the length of a pattern in clip i. Rows whose notes did not change stay as they are. */
export function fromPattern(d, i, p) {
  const c = clips(d)[i], by = new Map(), length = Math.max(1, Math.round(p.length));
  for (const e of p.events) if (e.note !== undefined && e.ctl === undefined) {
    if (!by.has(e.note)) by.set(e.note, []);
    by.get(e.note).push({ at: Math.max(0, Math.round(e.tick)), len: Math.max(1, Math.round(e.gate ?? p.ppq / 4)), vel: Math.max(1, Math.min(127, Math.round(e.vel ?? 64))), lift: e.lift ?? LIFT, prob: e.prob ?? ALWAYS, iter: e.iter ?? 0, fill: e.fill ?? 0 });
  }
  if (c.kind === 'kit') for (const note of by.keys()) if (note < kitBase(c.drums.length) || note >= kitBase(c.drums.length) + c.drums.length) throw new Error(`The kit has no row for note ${note}: this kit has the notes ${kitBase(c.drums.length)} to ${kitBase(c.drums.length) + c.drums.length - 1}.`);
  return F.rework(d, (doc) => {
    const { n } = clipNodes(doc)[i]; let box = X.child(n, 'noteRows'); if (!box) n.children.push(box = X.node('noteRows'));
    X.set(n, X.get(n, 'length') === undefined && X.get(n, 'trackLength') !== undefined ? 'trackLength' : 'length', length); if (length < c.length) S.trimLanes(n, length);
    const put = (r, list) => { const own = Number(X.get(r, 'length') ?? 0), was = notesOf(r), now = tidyRow(list, own || length); if (own && now.some((x) => x.at >= own)) throw new Error('This row has a length of its own on the Deluge: notes after its end do not play.'); if (noteText(was) === noteText(now)) return; for (const [k] of SHAPES) X.remove(r, k); if (now.length) X.set(r, SHAPES[0][0], noteText(now)); };
    for (const r of rowsOf(n)) { const note = noteAt(c, r); if (note < 0 || note > 127) continue; put(r, by.get(note) ?? []); by.delete(note); }
    for (const [note, list] of by) { const place = c.kind === 'kit' ? note - kitBase(c.drums.length) : note, r = X.node('noteRow', c.kind === 'kit' ? { drumIndex: String(place) } : { y: String(place) }), at = c.kind === 'kit' ? -1 : box.children.findIndex((x) => Number(X.get(x, 'y')) > note); put(r, list); if (at < 0) box.children.push(r); else box.children.splice(at, 0, r); }
    if (c.kind !== 'kit') box.children = box.children.filter((r) => r.name !== 'noteRow' || r.children.length || SHAPES.some(([k]) => X.get(r, k) !== undefined) || r.attrs.size > 1);
    return true;
  });
}
const change = (d, i, fn) => F.rework(d, (doc) => fn(clipNodes(doc)[i].n, doc));
export const setClip = (d, i, key, v) => change(d, i, (n) => { if (key === 'length' && Number(v) < lengthOf(n)) S.trimLanes(n, Number(v)); X.set(n, key, v); return true; });
export const { doubleClip } = S;
/** The synth or kit of a clip as a file of its own, with the settings the clip has. */
export function soundOf(d, i) {
  const doc = X.parse(F.text(d)), { n } = clipNodes(doc)[i], ins = instrumentOf(doc, n); if (!ins) return null;
  const params = (from) => { if (!from) return null; const p = X.parse(X.print(from), [from.name]); p.name = 'defaultParams'; return S.still(p); }, name = X.get(ins, 'presetName') ?? '', plain = (x) => { for (const k of ['presetName', 'presetSlot', 'presetSubSlot', 'presetFolder', 'defaultVelocity', 'isArmedForRecording', 'activeModFunction', 'colour', 'currentFilterType', 'modFXCurrentParam']) X.remove(x, k); };
  const out = X.parse(X.print(ins), [ins.name]); plain(out);
  for (const k of ['earliestCompatibleFirmware', 'firmwareVersion']) if (X.get(doc, k)) out.attrs = new Map([[k, X.get(doc, k)], ...out.attrs]);
  const put = (x, p) => { if (p && !X.child(x, 'defaultParams')) x.children.push(p); };
  put(out, params(X.child(n, ins.name === 'kit' ? 'kitParams' : 'soundParams')));
  if (ins.name === 'kit') (X.child(out, 'soundSources')?.children ?? []).forEach((s, k) => { if (s.name === 'sound') put(s, params(X.child(rowsOf(n).find((r) => Number(X.get(r, 'drumIndex')) === k) ?? null, 'soundParams'))); });
  return { kind: ins.name === 'kit' ? 'kit' : 'synth', data: F.fromTree(out, name), name };
}

// ---------------------------------------------------------------- the page
const KIND = { synth: 'Synth', kit: 'Kit', midi: 'MIDI', cv: 'CV', audio: 'Audio' }, DIRECTIONS = [['forward', 'Forward'], ['reverse', 'Reverse'], ['pingpong', 'Pingpong']];
export const lengthText = (t, q) => { const bars = t / (q * 4); return Number.isInteger(bars) ? `${bars} bar${bars === 1 ? '' : 's'}` : `${+(t / (q / 4)).toFixed(2)} steps`; };
/** The lengths offered: 1 to 32 steps of a 16th, then bars. */
export const lengths = (q, now) => { const l = [...range(32).map((i) => (i + 1) * q / 4), ...range(62).map((i) => (i + 3) * q * 4), ...[96, 128, 192, 256].map((b) => b * q * 4)].filter(Number.isInteger); if (!l.includes(now)) l.push(now); return l.sort((a, b) => a - b).map((t) => [t, lengthText(t, q)]); };
const PROB = [...range(20).map((i) => [i + 1, i === 19 ? 'Always' : `${(i + 1) * 5}%`]), ...range(19).map((i) => [129 + i, `${(i + 1) * 5}%, as the note before`])];
const withOwn = (options, values, name) => [...options, ...[...new Set(values)].filter((v) => v !== undefined && !options.some(([x]) => x === v)).map((v) => [v, name(v)])];

/** def.groove of clip i. */
export function grooveOf(g, i) {
  const now = () => g.objectData[KEY], c = clips(now())[i], q = quarter(now()), ev = toPattern(now(), i).events;
  return { groove: {
    ppq: q, noteOctave: -2,
    patterns: {
      label: 'Notes', banks: [['x', 'Clip']], count: 1, slotLabel: () => '', embedded: true, open: () => toPattern(now(), i, g.channel ?? 0), writable: () => true,
      keep: (_api, _b, _i, p) => { try { g.setObjectData(KEY, fromPattern(now(), i, p), { edit: true, key: 'clip' }); } catch (err) { g.error?.(err, 'Clip'); } },
      lengthTicks: true, lengths: () => lengths(q, clips(now())[i]?.length), grids: [[q, '1/4'], [q / 2, '1/8'], [q / 3, '1/8 T'], [q / 4, '1/16'], [q / 6, '1/16 T'], [q / 8, '1/32'], [q / 12, '1/32 T']].filter(([t]) => Number.isInteger(t)),
      limits: { length: 1024 * q, maxEvents: 20000, maxGate: 1024 * q },
      noteFields: [
        { key: 'prob', label: 'Probability', default: ALWAYS, options: withOwn(PROB, ev.map((e) => e.prob), (v) => (v & 127 ? `${(v & 127) * 5}%` : 'Never')), help: 'How often the note plays. "As the note before": it plays when that one did' },
        { key: 'iter', label: 'Iterance', default: 0, options: withOwn(STEPS, ev.map((e) => e.iter), iteranceName), help: 'In which rounds of the clip the note plays: 1 of 4 is the first of every four' },
        { key: 'fill', label: 'Fill', default: 0, options: [[0, 'Off'], [1, 'Not in a fill'], [2, 'Only in a fill']], help: 'FILL on the Deluge brings these notes in or leaves them out' },
        { key: 'lift', label: 'Lift', min: 1, max: 127, default: LIFT, help: 'Release velocity' },
      ],
    },
    kits: () => { const l = clips(now())[i]?.drums ?? []; return { key: 'rows', label: 'Rows', map: l.map((t, k) => ({ note: kitBase(l.length) + k, label: t, sound: '' })) }; },
    transport: { tempo: { min: 30, max: 300 }, clock: 'send', clockNote: 'The Deluge follows it when MIDI, Clock, Input is on.', unitNote: 'Start and Stop play the song loaded on the Deluge, not the edits here.' },
    preview: { label: 'Editor plays', note: 'Plays these notes with the clip that is open on the Deluge, through MIDI-Follow. Probability, iterance and fill play as Always.', channel: (part) => part.channel ?? null, warning: () => (c.kind === 'midi' || c.kind === 'cv' ? 'This clip plays another unit.' : null) },
    record: { live: true, trRec: true, tracker: true },
  } };
}

export function clipsView(root, g, { openSound }) {
  const st = (g.delugeClips ??= { clip: 0, views: new Map() }), top = h('div.obj-top.groove-top'), set = h('div.card.wide'), tabs = h('div.row', { role: 'tablist', style: 'gap: 0.4em; margin: 0.6em 0' }), pane = h('div'), before = g.grooveState; st.lanes ??= {};
  root.append(top, set, tabs, pane);
  let view = null, mine = false, known = null, gone = false;
  const data = () => g.objectData[KEY], guard = (what, fn) => async () => { try { await fn(); } catch (err) { if (!err?.cancelled) { g.error(err, what); render(); } } };
  const store = (d) => { if (d) g.setObjectData(KEY, d, { edit: true, key: 'clip' }); };
  /** A change made in the pane below: only the pane (unless it is quiet: a knob on the move) and the head are drawn again. */
  const inner = (d, quiet) => { if (!d) return; mine = true; try { store(d); } finally { mine = false; } known = data(); head(); if (!quiet) view?.render?.(); };
  const common = { clip: () => st.clip, data, store: inner, guard, quarter, tempo: tempoOf };
  function mount(list) {
    view?.destroy?.(); view = null; clear(pane); clear(tabs); if (!list.length) return;
    const c = list[st.clip], first = c.kind === 'audio' ? 'Settings' : 'Notes'; tabs.append(...[['main', first], ['auto', 'Automation']].map(([k, t]) => h(`button.btn.small${(st.tab === 'auto') === (k === 'auto') ? '.primary' : ''}`, { role: 'tab', 'aria-selected': String((st.tab === 'auto') === (k === 'auto')), onclick: () => { st.tab = k; mount(clips(data())); } }, t)));
    if (st.tab === 'auto') { const box = h('div.card.wide'); pane.append(box); view = laneEditor(box, g, { ...common, state: st.lanes }); view.render(); return; }
    if (c.kind === 'audio') { view = audioPane(pane, g, common); view.render(); return; }
    const own = {}; const gr = grooveOf(g, st.clip), keep = gr.groove.patterns.keep;
    gr.groove.patterns.keep = (...a) => { mine = true; try { keep(...a); } finally { mine = false; } known = data(); head(); };
    g.grooveState = own; view = grooveView(pane, g, gr);
  }
  function head() {
    const d = data(), list = clips(d), c = list[st.clip], q = quarter(d); clear(top); clear(set);
    top.append(h('h1', 'Clips'));
    const audio = h('button.btn.small', { title: 'A WAV file of the card that plays along with the song', onclick: guard('Audio clip', async () => { const n = await askNew(data(), q); if (!n) return; st.clip = clips(n).findLastIndex((x) => x.kind === 'audio' && !x.arranger); st.tab = 'main'; store(n); }) }, 'New audio clip');
    if (!list.length) { top.append(audio, shortNote('Open a song on the Card page.')); set.append(h('div.empty', 'This song has no clip. New clips with notes are made on the Deluge.')); return list; }
    const text = (x) => `${x.index + 1}: ${x.name || x.sound || KIND[x.kind]} (${KIND[x.kind]}, ${lengthText(x.length, q)}${x.kind === 'audio' ? '' : `, ${x.notes} note${x.notes === 1 ? '' : 's'}`})${x.arranger ? ', arranger' : ''}`;
    top.append(h('select', { 'aria-label': 'Clip', onchange: (e) => { st.clip = Number(e.target.value); render(); } }, ...list.map((x) => h('option', { value: String(x.index), selected: x.index === st.clip }, text(x)))),
      h('button.btn.small', { title: 'A second clip with the same notes, sound and automation, switched off', onclick: guard('Clip', () => { const d2 = doubleClip(d, st.clip); st.clip++; store(d2); }) }, 'Duplicate clip'), audio,
      ...(c.kind === 'synth' || c.kind === 'kit' ? [h('button.btn.small', { title: `The ${KIND[c.kind].toLowerCase()} of this clip on its own page, with the clip's settings. The song stays as it is.`, onclick: guard('Sound', () => openSound(soundOf(d, st.clip))) }, `Open its ${KIND[c.kind].toLowerCase()}`)] : []),
      shortNote('Clips are part of the song: Save to card on the Song page writes them.'));
    const field = (label, el, title = '') => h('label.small', { title, style: 'margin-right: 1em; display: inline-flex; gap: 0.4em; align-items: center' }, h('span.muted', label), el), put = (key, v) => guard('Clip', () => store(setClip(data(), st.clip, key, v)))();
    const n = clipNodes(treeOf(d))[st.clip].n, own = rowsOf(n).filter((r) => X.get(r, 'length') !== undefined).length, muted = rowsOf(n).filter((r) => X.get(r, 'muted') === '1').length;
    set.append(h('div.row', { style: 'flex-wrap: wrap' },
      field('Name', h('input', { type: 'text', size: 14, maxlength: 30, value: c.name, 'aria-label': 'Clip name', onchange: (e) => put('clipName', X.clean(e.target.value)) })),
      c.arranger ? null : field('Section', h('select', { 'aria-label': 'Section', onchange: (e) => put('section', e.target.value) }, ...range(24).map((s) => h('option', { value: String(s), selected: s === c.section }, String(s + 1)))), 'Clips of a section have one colour and start together'),
      c.arranger ? null : field('Playing', h('input', { type: 'checkbox', checked: c.on, 'aria-label': 'Playing', onchange: (e) => put('isPlaying', e.target.checked ? '1' : '0') }), 'The clip is on when the song is loaded'),
      c.kind === 'audio' ? field('Length', h('select', { 'aria-label': 'Length', onchange: (e) => put('length', e.target.value) }, ...lengths(q, c.length).map(([v, t]) => h('option', { value: String(v), selected: v === c.length }, t))), 'The part of the sample is stretched to this length')
        : field('Direction', h('select', { 'aria-label': 'Direction', onchange: (e) => put('sequenceDirection', e.target.value) }, ...DIRECTIONS.map(([v, t]) => h('option', { value: v, selected: v === (X.get(n, 'sequenceDirection') ?? 'forward') }, t))))),
    own || muted ? h('div.small.muted', [own ? `${own} row${own > 1 ? 's have' : ' has'} a length of ${own > 1 ? 'their' : 'its'} own.` : '', muted ? `${muted} row${muted > 1 ? 's are' : ' is'} muted.` : ''].filter(Boolean).join(' ')) : null);
    return list;
  }
  function render() { if (gone) return; view?.flush?.(); const list = clips(data()); st.clip = Math.max(0, Math.min(st.clip, list.length - 1)); head(); mount(list); known = data(); }
  const off = g.on('object', (key) => { if (key === KEY && !mine && data() !== known) render(); });
  render();
  return { destroy() { gone = true; off?.(); view?.destroy?.(); g.grooveState = before; } };
}
