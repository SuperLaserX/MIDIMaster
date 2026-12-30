// Monomachine pages beside the shared Pattern and Song pages, on the same pattern and song (g.grooveState): Steps (a
// track's trigs, notes, slides, swing and parameter locks on the shared step grid, its arpeggiator, transpose and
// scale, and the pattern's settings) and Song tracks (the song's name, the mutes and transposes of each track).
import { h, clear, toast, confirmDialog, keepScroll } from '../../core/ui/dom.js';
import { patternEditor } from '../../core/ui/stepgrid.js';
import { grooveApi, grooveRead, showReport } from '../generic/views/groove-common.js';
import { samePattern } from '../generic/views/groove-pattern.js';
import { stateUndo } from '../generic/groove/undo.js';
import { nameInput } from '../generic/namefield.js';
import { PATTERN as F, STATUS, msg } from './elektron-mnm-format.js';
import * as P from './elektron-mnm-params.js';
import * as G from './elektron-mnm-groove.js';
import { kitAt, patternKit } from './elektron-monomachine.js';

const pp = (n) => String(n + 1).padStart(2, '0'), ppp = (n) => String(n + 1).padStart(3, '0'), range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from), plus = (v) => (v > 0 ? `+${v}` : String(v));
const byte = (v) => (v > 127 ? v - 256 : v);
const pick = (options, value, title, fn) => { const s = h('select', { title, 'aria-label': title, onchange: () => fn(Number(s.value)) }, options.map(([v, l]) => h('option', { value: v }, l))); s.value = String(value); return s; };
const box = (label, on, title, fn) => h('label.small', { title }, h('input', { type: 'checkbox', checked: on, onchange: (e) => fn(!!e.target.checked) }), ` ${label}`);
const field = (label, el, title = '') => h('label.small', { title }, h('span.muted', `${label} `), el);

/** The Pattern page's own state (groove-pattern.js), made here when this page is opened first. */
function patternState(g) {
  const st = (g.grooveState ??= {});
  const ps = (st.pattern ??= { bank: 0, index: 0, pattern: null, dirty: false, part: null, views: {}, audition: true, gm: false, all: false, kits: {} });
  ps.pattern ??= G.toModel(G.emptyPattern(), 16 * ps.bank + ps.index, g);
  return ps;
}
const songState = (g) => { const st = (g.grooveState ??= {}); const ss = (st.song ??= { index: 0, song: null, dirty: false, patterns: new Map() }); ss.song ??= { name: '', loop: 0, steps: [] }; return ss; };

// ---------------------------------------------------------------- a track's steps as lanes
const atStep = (p, key, s) => p.events.filter((e) => e.part === key && Math.round(e.tick / G.STEP) === s);
const notesOf = (list) => list.filter((e) => e.ctl === undefined).sort((a, b) => (a.o ?? 99) - (b.o ?? 99));
const TRIGS = [['amp', 1, 'Amplifier', 'Starts the amplifier envelope'], ['flt', 2, 'Filter', 'Starts the filter envelope'], ['lfo', 4, 'LFOs', 'Starts the LFOs']];
export function readStep(p, key, { what, s }) {
  const list = atStep(p, key, s), notes = notesOf(list), bits = notes.length ? notes[0].trigs ?? 7 : list.find((e) => e.ctl === 'trig')?.value ?? 0;
  if (what === 'trig') return bits ? 1 : 0;
  const trig = TRIGS.find(([k]) => k === what);
  if (trig) return bits & trig[1] ? 1 : 0;
  if (what[0] === 'n') return notes[Number(what.slice(1))]?.note ?? -1;
  return list.find((e) => e.ctl === what)?.value ?? (/^p\d/.test(what) ? -1 : 0);
}
export function writeStep(p, key, { what, s }, v) {
  const list = atStep(p, key, s), tick = s * G.STEP, all = key[0] === 'M' ? 1 : 7;
  let notes = notesOf(list), bits = notes.length ? notes[0].trigs ?? 7 : list.find((e) => e.ctl === 'trig')?.value ?? 0, rest = list.filter((e) => e.ctl !== undefined && e.ctl !== 'trig');
  const trig = TRIGS.find(([k]) => k === what);
  if (what === 'trig') { bits = v ? (notes.length ? 7 : all) : 0; if (!v) notes = []; } else if (trig) bits = v ? bits | trig[1] : bits & ~trig[1];
  else if (what[0] === 'n') {
    const k = Number(what.slice(1)), old = notes[k];
    if (v < 0) notes = notes.filter((e) => e !== old); else { if (!notes.length && !bits) bits = 7; notes = old ? notes.map((e) => (e === old ? { ...e, note: v } : e)) : [...notes, { part: key, tick, note: v, vel: G.VEL, gate: G.STEP }]; }
    if (!notes.length && all === 1) bits = 0;
  } else { rest = rest.filter((e) => e.ctl !== what); if (/^p\d/.test(what) ? v >= 0 : v) rest = [...rest, { part: key, tick, ctl: what, value: v }]; }
  const now = notes.length ? notes.map(({ trigs, ...e }, o) => ({ ...e, o, ...(bits === 7 || (all === 1 && bits) ? {} : { trigs: bits }) })) : bits ? [{ part: key, tick, ctl: 'trig', value: bits }] : [];
  return { ...p, events: [...p.events.filter((e) => !list.includes(e)), ...now, ...rest].sort((a, b) => a.tick - b.tick) };
}
const LOCKS = P.PAGES.map((label, page) => [`p${page}`, `${label} locks`]);
/** The lanes of one part; a kit image names the synthesis parameters. */
export function trackLanes(p, key, kit) {
  const n = Math.round(p.length / G.STEP), midi = key[0] === 'M', t = Number(key.slice(1)) - 1, id = kit ? P.machineOf(kit, t) : null;
  const steps = (what) => range(n).map((s) => ({ what, s }));
  const mark = (label, what, hint, group = 'track') => ({ label, kind: 'bar', min: 0, max: 1, zero: 0, height: 24, steps: steps(what), group, names: ['', '●'], hint });
  const chord = Math.max(0, ...range(n).map((s) => notesOf(atStep(p, key, s)).length)), names = Object.fromEntries([[-1, '-'], ...range(128).map((x) => [x, P.noteText(x)])]);
  const lanes = [
    mark('Trig', 'trig', midi ? 'The notes of the step are sent' : 'The track plays on this step'),
    ...range(Math.min(8, Math.max(3, chord + 1))).map((k) => ({ label: k ? `Note ${k + 1}` : 'Note', kind: 'bar', min: -1, max: 127, zero: -1, height: 40, steps: steps(`n${k}`), group: 'track', names, input: 'note', hint: k ? 'One more note of a chord. "-": none' : 'The note played. "-": the trig keeps the last note' })),
    mark('Note off', 'off', 'The track is released on this step'), mark('Slide', 'slide', 'The parameters and the pitch glide to the next trig'), mark('Swing', 'swing', 'The step comes late, by the pattern\'s swing'),
    ...(midi ? [] : TRIGS.map(([what, , label, hint]) => mark(label, what, hint, 'types'))),
    mark('Lock step', 'lock', 'A step that is kept for locks and plays nothing', 'types'),
  ];
  for (const page of midi ? [7] : range(7)) for (const i of range(8)) {
    const ctl = `p${page}.${i}`, l = G.laneOf(ctl, key, kit);
    if (page === 0 && id !== null && !P.paramName(id, 0, i)) continue;
    const text = (x) => String(l.format ? l.format(x) : x);
    lanes.push({ label: l.label.replace(/^[^:]+: /, ''), kind: 'bar', min: -1, max: 127, zero: -1, height: 40, steps: steps(ctl), group: `p${page}`, names: Object.fromEntries([[-1, '-'], ...range(128).map((x) => [x, text(x)])]), hint: `${(page || id !== null) && P.paramView(id ?? 0, page, i).help ? P.paramView(id ?? 0, page, i).help : l.label}. "-": the kit's value` });
  }
  return lanes;
}

// ---------------------------------------------------------------- arpeggiator, transpose and scale of a track, in the image
const PLAY = ['TRUE', 'UP', 'DOWN', 'CYCL', 'RND'], MODES = ['OFF', 'KEY', 'SID', 'ADD'], SCALES = ['---', 'FIX', 'MAJ', 'MIN'], KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const list = (l) => l.map((x, i) => [i, x]);
export const arpAt = (midi, t) => { const o = midi ? F.midiArp : F.arp, len = midi ? 24 : 30; return { play: o + t, mode: o + 6 + t, range: o + 12 + t, speed: o + 18 + t, trigs: midi ? null : o + 24 + t, length: o + len + t, offsets: o + len + 6 + 16 * t }; };

export function stepsPage(root, g, def) {
  const first = !g.grooveState?.pattern?.pattern, ps = patternState(g), ui = (g.mnmSteps ??= { track: 'T1', view: 'grid', state: {}, arpState: {}, arpView: 'grid' }), gr = def.groove.patterns, api = () => grooveApi(g, def);
  const top = h('div.obj-top.groove-top'), settings = h('div.row.groove-tools'), body = h('div');
  root.append(top, settings, body);
  const kitNo = () => ps.pattern.image[F.kit] & 127, kit = () => { const k = kitAt(g, kitNo()); return k && !P.isEmpty(k) ? k : null; }, slot = () => 16 * ps.bank + ps.index;
  // undo with the steps of the Pattern page, which shows the same pattern
  const U = stateUndo(ps, 'pattern', { id: () => `${ps.bank}:${ps.index}`, same: samePattern, size: (p) => p?.events?.length ?? 0, show: (p, was) => {
    if (p.image[F.kit] !== was.image[F.kit]) { ps.kits = {}; if (g.connected) patternKit(api(), p).then((k) => { if (k && root.isConnected !== false) render(); }, () => {}); }
    keepScroll(root, render);
  } });
  const put = (p, draw = true) => { const was = ps.dirty; U.edit(p); if (ps.dirty !== was) renderTop(); if (draw) render(); };
  const head = (change, draw = true) => put(G.withImage(ps.pattern, change, g, kit()), draw);
  async function get() {
    if (ps.dirty && !(await confirmDialog('Get pattern', 'Your edits to this pattern are not sent. Read it from the unit anyway (they are lost)?', 'Read'))) return;
    try { const p = await grooveRead(g, def, `pattern ${P.patternText(slot())}`, (a) => gr.read(a, ps.bank, ps.index)); ps.kits = {}; U.read(p); render(); } catch (err) { g.error(err, 'Read the pattern'); }
  }
  /** The pattern as the editor keeps it, else from the unit. */
  function show() { const kept = gr.open(api(), ps.bank, ps.index); if (!kept) { get(); return; } U.read(kept); render(); if (!kit()) patternKit(api(), kept).then((k) => { if (k && root.isConnected !== false) render(); }, () => {}); }
  async function send() {
    try {
      g.setBusy?.(1, `Sending ${P.patternText(slot())}`);
      const going = ps.pattern, report = await gr.write(api(), ps.bank, ps.index, going);
      U.sent(going); render();
      if (report?.length) showReport('Sent, with changes', report); else toast(`${P.patternText(slot())} sent`, 'good', 1500);
    } catch (err) { g.error(err, 'Send the pattern'); } finally { g.setBusy?.(0); }
  }
  async function choose() {
    if (await confirmDialog('Play this pattern', `The unit goes to ${P.patternText(slot())} as it is stored there, with its kit. Changes to a kit that were not stored are lost.`, 'Select')) { api().send(msg(0x57, slot())); const st = P.stateOf(g); st.pattern = slot(); st.kit = kitNo(); g.emit('badge', 'multi'); }
  }
  function renderTop() {
    clear(top).append(h('h1', 'Steps'), pick(range(128).map((i) => [i, P.patternText(i)]), slot(), 'Pattern', async (v) => {
      if (ps.dirty && !(await confirmDialog('Another pattern', 'Your edits to this pattern are not sent. Leave it (they are lost)?', 'Leave'))) { renderTop(); return; }
      ps.bank = v >> 4; ps.index = v & 15; ps.kits = {}; U.open(G.toModel(G.emptyPattern(), v, g)); render(); if (g.connected) show();
    }),
    h('button.btn.small', { onclick: get, disabled: !g.connected, title: 'Read this pattern from the unit' }, 'Get'),
    h(`button.btn.small${ps.dirty ? '.primary' : ''}`, { onclick: send, disabled: !g.connected, title: 'Write the pattern into this memory on the unit. Its SYSEX RECV page must wait' }, 'Send'),
    h('button.btn.small.ghost', { onclick: choose, disabled: !g.connected, title: 'Make this pattern the one the unit plays' }, 'Select on the unit'),
    U.el,
    ps.dirty ? h('span.badge.warn', { title: 'Edited in the editor, not sent' }, 'not sent') : null);
  }
  function render() {
    renderTop();
    const p = ps.pattern, d = p.image, names = g.slotNames?.multi, k = kit(), key = ui.track, midi = key[0] === 'M', t = Number(key.slice(1)) - 1;
    clear(settings).append(
      field('Kit', pick(range(128).map((i) => [i, `${ppp(i)} ${names?.get(`0:${i}`) ?? ''}`.trim()]), kitNo(), 'The kit this pattern plays', async (v) => { ps.kits = {}; head((x) => { x[F.kit] = v; }); const now = await patternKit(api(), ps.pattern); U.amend(G.withKit(ps.pattern, now)); render(); })),
      field('Length', pick(range(63, 2).map((i) => [i, `${i} steps`]), Math.round(p.length / G.STEP), 'Length', (v) => put({ ...p, length: v * G.STEP, events: p.events.filter((e) => e.tick < v * G.STEP) }))),
      field('Speed', pick(G.SPEEDS, d[F.speed], 'Against the tempo', (v) => head((x) => { x[F.speed] = v; }))),
      field('Swing', pick(range(31, 50).map((i) => [i, `${i} %`]), G.swingPct(d), 'How late the swing steps come; 50 % is none', (v) => head((x) => G.putSwing(x, v)))),
      field('Transpose', pick(range(97, -48).map((i) => [i, plus(i)]), byte(d[F.transpose]), 'The whole pattern, in semitones', (v) => head((x) => { x[F.transpose] = v; }))));
    const lanes = trackLanes(p, key, k), used = (group) => lanes.some((l) => l.group === group && l.steps.some((s) => { const v = readStep(p, key, s); return l.min < 0 ? v >= 0 : v > 0; }));
    const odd = p.events.some((e) => e.part === key && (e.ctl === 'lock' || (e.ctl === 'trig' ? e.value !== 7 && !midi : e.trigs !== undefined)));
    const locks = new Set(p.events.filter((e) => /^p\d/.test(e.ctl ?? '')).map((e) => `${e.part}${e.ctl}`)).size, live = { p }, machine = !midi && k ? P.machineText(P.machineOf(k, t)) : '';
    const groups = [{ key: 'track', label: midi ? `MIDI track ${t + 1}` : P.TRACKS[t], title: midi ? 'plays another instrument' : k ? machine : 'kit not read' }, { key: 'types', label: midi ? 'Lock steps' : 'Trig types', title: midi ? '' : 'what a trig starts', folded: !odd }, ...LOCKS.filter(([x]) => lanes.some((l) => l.group === x)).map(([x, label]) => ({ key: x, label, folded: !used(x) }))];
    const o = midi ? [F.midiTrans, F.midiScale, F.midiKey] : [F.trans, F.scale, F.key], a = arpAt(midi, t);
    const set = (at, label, options, value, title, enc = (v) => v) => field(label, pick(options, value, title, (v) => head((x) => { x[at] = enc(v); })));
    clear(body).append(
      h('div.row', field('Track', pick(G.PARTS.map((x, i) => [i, x.midi ? x.label : k ? `${x.t + 1} ${P.machineText(P.machineOf(k, x.t))}` : x.label]), G.PARTS.findIndex((x) => x.key === key), 'Track', (v) => { ui.track = G.PARTS[v].key; ui.state = {}; render(); })),
        set(o[0], 'Transpose', range(97, -48).map((i) => [i, plus(i)]), byte(d[o[0]]), 'This track, in semitones'), set(o[1], 'Scale', list(SCALES), d[o[1]], 'FIX: the notes stay as they are. MAJ, MIN: a transpose stays in the scale'),
        d[o[1]] > 1 ? set(o[2], 'Key', list(KEYS), d[o[2]], 'The key of the scale') : null,
        h('span.small.muted', { title: 'Each parameter of a track that is locked on any step counts once' }, `${locks} of ${G.ROWS} locks used`)),
      h('p.small.muted', midi ? 'A step is a sixteenth note. Length and velocity come from the kit\'s MIDI page. A lock gives a setting another value on that step.' : 'A step is a sixteenth note. Length and level come from the kit. A lock gives a parameter another value on that step.'),
      patternEditor({
        model: { length: Math.round(p.length / G.STEP), groups, lanes }, view: ui.view, state: ui.state, onView: (v) => { ui.view = v; },
        read: (s) => readStep(live.p, key, s), write: (s, v) => { live.p = writeStep(live.p, key, s, v); put(live.p, false); }, format: (s, v) => String(v),
      }),
      h('h3', { style: { marginTop: '16px' } }, 'Arpeggiator'),
      h('p.small.muted', 'The arpeggio runs through the offsets: each moves its step in semitones, "--" rests.'),
      h('div.row', set(a.mode, 'Mode', list(MODES), d[a.mode], 'OFF, or what starts and holds the arpeggio'), set(a.play, 'Play', list(PLAY), d[a.play] & 7, 'The order of the notes', (v) => (d[a.play] & 0xf8) | v),
        set(a.range, 'Range', range(9).map((i) => [i, `${i + 1} octave${i ? 's' : ''}`]), d[a.range], 'How many octaves it runs over'), set(a.play, 'Octave jump', range(16).map((i) => [i, String(i)]), d[a.play] >> 3, 'The setting OJMP', (v) => (d[a.play] & 7) | (v << 3)),
        set(a.speed, 'Speed', range(96).map((i) => [i, `*${i + 1}`]), d[a.speed], 'How long a step of the arpeggio is'), set(a.length, 'Steps', range(16, 1).map((i) => [i, String(i)]), d[a.length], 'How many offsets it runs through'),
        ...(midi ? [] : TRIGS.map(([, m, label]) => box(label, !!(d[a.trigs] & m), `Each note starts: ${label.toLowerCase()}`, (on) => head((x) => { x[a.trigs] = on ? x[a.trigs] | m : x[a.trigs] & ~m; }))))),
      patternEditor({
        model: { length: 16, end: d[a.length], lanes: [{ label: 'Offset', kind: 'bar', min: -65, max: 63, zero: 0, height: 60, steps: range(16), names: Object.fromEntries([[-65, '--'], ...range(128, -64).map((x) => [x, plus(x)])]), hint: 'Semitones added to this step of the arpeggio. "--": a rest' }] },
        view: ui.arpView, state: ui.arpState, onView: (v) => { ui.arpView = v; }, format: (_s, v) => String(v),
        read: (s) => { const v = ps.pattern.image[a.offsets + s]; return v > 127 ? -65 : v - 64; }, write: (s, v) => head((x) => { x[a.offsets + s] = v < -64 ? 0xff : v + 64; }, false),
      }));
  }
  render();
  if (g.connected && first) show();
  else if (g.connected && !kitAt(g, kitNo())) patternKit(api(), ps.pattern).then((k) => { if (k && root.isConnected !== false) render(); });
  return { destroy() { U.destroy(); } };
}

export function songPage(root, g, def) {
  const first = !g.grooveState?.song?.song, ss = songState(g), S = def.groove.songs, api = () => grooveApi(g, def), top = h('div.obj-top.groove-top'), body = h('div'), ui = (g.mnmSong ??= { view: 'grid', state: {} });
  root.append(top, body);
  // undo with the steps of the Song page, which shows the same song
  const U = stateUndo(ss, 'song', { id: () => ss.index, same: (a, b) => JSON.stringify(a) === JSON.stringify(b), size: (s) => s?.steps?.length ?? 0, show: () => keepScroll(root, render) });
  const put = (song, draw = true) => { const was = ss.dirty; U.edit(song); if (ss.dirty !== was) renderTop(); if (draw) render(); };
  async function get() {
    if (ss.dirty && !(await confirmDialog('Get song', 'Your edits to this song are not sent. Read it from the unit anyway (they are lost)?', 'Read'))) return;
    try { U.read(await grooveRead(g, def, `song ${pp(ss.index)}`, (a) => S.read(a, ss.index))); render(); } catch (err) { g.error(err, 'Read the song'); }
  }
  /** The song as the editor keeps it, else from the unit. */
  function show() { const kept = S.open(api(), ss.index); if (kept) { U.read(kept); render(); } else get(); }
  async function send() {
    try { g.setBusy?.(1, `Sending song ${pp(ss.index)}`); const going = ss.song; await S.write(api(), ss.index, going); U.sent(going); render(); toast(`Song ${pp(ss.index)} sent`, 'good', 1500); } catch (err) { g.error(err, 'Send the song'); } finally { g.setBusy?.(0); }
  }
  async function choose() {
    if (await confirmDialog('Play this song', `The unit goes to song mode and loads song ${pp(ss.index)} as it is stored there. Changes to a song or kit that were not saved on it are lost.`, 'Select')) { api().send(msg(0x71, STATUS.songMode, 1)); api().send(msg(0x6c, ss.index)); }
  }
  function renderTop() {
    clear(top).append(h('h1', 'Song tracks'), pick(range(24).map((i) => [i, S.slotLabel(i)]), ss.index, 'Song', async (v) => {
      if (ss.dirty && !(await confirmDialog('Another song', 'Your edits to this song are not sent. Leave it (they are lost)?', 'Leave'))) { renderTop(); return; }
      ss.index = v; U.open({ name: '', loop: 0, steps: [] }); render(); if (g.connected) show();
    }),
    nameInput(P.nameField(), ss.song.name ?? '', (text) => put({ ...ss.song, name: text }), { label: 'Song name' }),
    h('button.btn.small', { onclick: get, disabled: !g.connected, title: 'Read this song from the unit' }, 'Get'),
    h(`button.btn.small${ss.dirty ? '.primary' : ''}`, { onclick: send, disabled: !g.connected, title: 'Write the song into this memory on the unit. Its SYSEX RECV page must wait' }, 'Send'),
    h('button.btn.small.ghost', { onclick: choose, disabled: !g.connected, title: 'Make this song the one the unit plays' }, 'Select on the unit'),
    U.el,
    ss.dirty ? h('span.badge.warn', { title: 'Edited in the editor, not sent' }, 'not sent') : null);
  }
  function render() {
    renderTop();
    const rows = ss.song.steps;
    clear(body);
    if (!rows.length) { body.append(h('p.muted', 'No rows: read a song, or add rows on the Song page.')); return; }
    const live = { rows }, names = Object.fromEntries(range(49, -24).map((v) => [v, v ? plus(v) : '0'])), blank = (s) => rows[s].pattern >= 128;
    body.append(h('p.small.muted', 'A column is a row of the song: a lit step mutes the track there, a transpose moves it in semitones.'), patternEditor({
      model: { length: rows.length, stepLabel: (i) => `${i + 1} ${G.rowText(rows[i], i)}`, groups: [{ key: 'm', label: 'Mutes' }, { key: 't', label: 'Transposes', folded: !rows.some((r) => (r.trans ?? []).some(Boolean)) }], lanes: ['m', 't'].flatMap((group) => G.PARTS.map(({ label }, t) => ({ label, group, kind: 'bar', ...(group === 'm' ? { min: 0, max: 1, zero: 0, height: 24, names: ['', 'M'] } : { min: -24, max: 24, zero: 0, height: 36, names }), steps: rows.map((_, s) => ({ t, s, group })), blank }))) },
      view: ui.view, state: ui.state, onView: (v) => { ui.view = v; }, format: (_s, v) => String(v),
      read: ({ t, s, group }) => (group === 'm' ? ((live.rows[s].mutes ?? 0) >> t) & 1 : live.rows[s].trans?.[t] ?? 0),
      write: ({ t, s, group }, v) => { live.rows = live.rows.map((r, i) => (i !== s ? r : group === 'm' ? { ...r, mutes: v ? (r.mutes ?? 0) | (1 << t) : (r.mutes ?? 0) & ~(1 << t) } : { ...r, trans: range(12).map((k) => (k === t ? v : r.trans?.[k] ?? 0)) })); put({ ...ss.song, steps: live.rows }, false); },
    }));
  }
  render();
  if (g.connected && first) show();
  return { destroy() { U.destroy(); } };
}
