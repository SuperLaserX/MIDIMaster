// Machinedrum pages beside the shared Pattern and Song pages, on the same pattern and song (g.grooveState): Steps (a
// track's trigs, accents, slides, swing and parameter locks on the shared step grid, and the pattern's settings) and
// Song mutes (the song's name, and the tracks muted in each of its rows).
import { h, clear, toast, confirmDialog, keepScroll } from '../../core/ui/dom.js';
import { patternEditor } from '../../core/ui/stepgrid.js';
import { grooveApi, grooveRead, showReport } from '../generic/views/groove-common.js';
import { samePattern } from '../generic/views/groove-pattern.js';
import { stateUndo } from '../generic/groove/undo.js';
import { nameInput } from '../generic/namefield.js';
import { PATTERN as F, STATUS, msg } from './elektron-md-format.js';
import * as P from './elektron-md-params.js';
import * as G from './elektron-md-groove.js';
import { kitAt, patternKit } from './elektron-machinedrum.js';

const pp = (n) => String(n + 1).padStart(2, '0');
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

/** The lanes of one track as step grid lanes; read / write work on the pattern `get()` gives and `put(p)` takes. */
export function trackLanes(p, t, kit) {
  const n = Math.round(p.length / G.STEP), id = kit ? P.machineOf(kit, t) : 1, shared = (k) => G.isShared(p.image, k);
  const steps = (what) => Array.from({ length: n }, (_, s) => ({ what, s }));
  const lane = (label, what, hint) => ({ label, kind: 'bar', min: 0, max: 1, zero: 0, height: 24, steps: steps(what), group: 'track', names: ['', '●'], hint });
  const mark = (k, label, hint) => lane(shared(k) ? `${label} (all)` : label, shared(k) && k ? G.KINDS[k] : k ? `${G.KINDS[k]}@${t}` : 'accent', hint);
  const page = (i) => (i < 8 ? 'p1' : i < 16 ? 'p2' : 'p3');
  return [
    lane('Trig', 'trig', 'The track plays on this step'), mark(0, 'Accent', 'A louder trig, by the pattern\'s accent amount'),
    mark(1, 'Slide', 'The parameters glide to the next trig'), mark(2, 'Swing', 'The step comes late, by the pattern\'s swing'),
    ...Array.from({ length: 24 }, (_, i) => i).filter((i) => P.paramName(id, i)).map((i) => {
      const v = P.paramView(id, i, 0, (x) => (kit ? P.machineOf(kit, x & 15) : 0)), text = (x) => (v.options ? v.options.find(([o]) => o === x)?.[1] ?? String(x) : v.format ? v.format(x) : String(x));
      return { label: v.label, kind: 'bar', min: -1, max: 127, zero: -1, height: 40, steps: steps(`t${t}.${i}`), group: page(i), names: Object.fromEntries([[-1, '-'], ...Array.from({ length: 128 }, (_, x) => [x, text(x)])]), hint: `${v.help ?? v.label}. "-": the kit's value` };
    }),
  ];
}
export function readStep(p, t, { what, s }) {
  const at = p.events.filter((e) => Math.round(e.tick / G.STEP) === s);
  if (what === 'trig') return at.some((e) => e.note === P.NOTES[t]) ? 1 : 0;
  if (what === 'accent') return at.some((e) => e.note === P.NOTES[t] && e.vel > 113) ? 1 : 0;
  return at.find((e) => e.ctl === what)?.value ?? (/^t/.test(what) ? -1 : 0);
}
export function writeStep(p, t, { what, s }, v) {
  const here = (e) => Math.round(e.tick / G.STEP) === s, note = P.NOTES[t], tick = s * G.STEP;
  let ev = p.events;
  if (what === 'trig') { ev = ev.filter((e) => !(here(e) && e.note === note)); if (v) { const loud = G.isShared(p.image, 0) && ev.some((e) => here(e) && e.note !== undefined && e.vel > 113); ev = [...ev, { part: 'D', tick, note, vel: loud ? G.ACCENT : G.PLAIN, gate: G.STEP / 2 }]; } }
  else if (what === 'accent') ev = ev.map((e) => (here(e) && e.note !== undefined && (G.isShared(p.image, 0) || e.note === note) ? { ...e, vel: v ? G.ACCENT : G.PLAIN } : e));
  else { ev = ev.filter((e) => !(here(e) && e.ctl === what)); if (/^t/.test(what) ? v >= 0 : v) ev = [...ev, { part: 'D', tick, ctl: what, value: v }]; }
  return { ...p, events: ev.sort((a, b) => a.tick - b.tick) };
}

export function stepsPage(root, g, def) {
  const first = !g.grooveState?.pattern?.pattern, ps = patternState(g), ui = (g.mdSteps ??= { track: 0, view: 'grid', state: {} }), gr = def.groove.patterns, api = () => grooveApi(g, def);
  const top = h('div.obj-top.groove-top'), settings = h('div.row.groove-tools'), body = h('div');
  root.append(top, settings, body);
  const kitNo = () => ps.pattern.image[F.kit] & 63, kit = () => kitAt(g, kitNo()), slot = () => 16 * ps.bank + ps.index;
  // undo with the steps of the Pattern page, which shows the same pattern
  const U = stateUndo(ps, 'pattern', { id: () => `${ps.bank}:${ps.index}`, same: samePattern, size: (p) => p?.events?.length ?? 0, show: (p, was) => {
    if (p.image[F.kit] !== was.image[F.kit]) { ps.kits = {}; if (g.connected) patternKit(api(), p).then((k) => { if (k && root.isConnected !== false) render(); }, () => {}); }
    keepScroll(root, render);
  } });
  const put = (p, draw = true) => { const was = ps.dirty; U.edit(p); if (ps.dirty !== was) renderTop(); if (draw) render(); };
  const head = (change) => put(G.withImage(ps.pattern, change, g));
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
    if (await confirmDialog('Play this pattern', `The unit goes to ${P.patternText(slot())} as it is stored there, with its kit. Changes to a kit that were not stored are lost.`, 'Select')) { api().send(msg(0x57, slot())); const st = P.stateOf(g); st.pattern = slot(); st.kit = kitNo(); g.emit('badge', 'kit'); }
  }
  function renderTop() {
    clear(top).append(h('h1', 'Steps'), pick(Array.from({ length: 128 }, (_, i) => [i, P.patternText(i)]), slot(), 'Pattern', async (v) => {
      if (ps.dirty && !(await confirmDialog('Another pattern', 'Your edits to this pattern are not sent. Leave it (they are lost)?', 'Leave'))) { renderTop(); return; }
      ps.bank = v >> 4; ps.index = v & 15; ps.kits = {}; U.open(G.toModel(G.emptyPattern(), v, g)); render(); if (g.connected) show();
    }),
    h('button.btn.small', { onclick: get, disabled: !g.connected, title: 'Read this pattern from the unit' }, 'Get'),
    h(`button.btn.small${ps.dirty ? '.primary' : ''}`, { onclick: send, disabled: !g.connected, title: 'Write the pattern into this memory on the unit' }, 'Send'),
    h('button.btn.small.ghost', { onclick: choose, disabled: !g.connected, title: 'Make this pattern the one the unit plays' }, 'Select on the unit'),
    U.el,
    ps.dirty ? h('span.badge.warn', { title: 'Edited in the editor, not sent' }, 'not sent') : null);
  }
  function render() {
    renderTop();
    const p = ps.pattern, d = p.image, max = G.stepsOf(d), names = g.slotNames?.kit;
    clear(settings).append(
      field('Kit', pick(Array.from({ length: 64 }, (_, i) => [i, `${pp(i)} ${names?.get(`0:${i}`) ?? ''}`.trim()]), kitNo(), 'The kit this pattern plays', async (v) => { ps.kits = {}; head((x) => { x[F.kit] = v; }); await patternKit(api(), ps.pattern); render(); })),
      field('Length', pick(Array.from({ length: max - 1 }, (_, i) => [i + 2, `${i + 2} steps`]), Math.round(p.length / G.STEP), 'Length', (v) => put({ ...p, length: v * G.STEP, events: p.events.filter((e) => e.tick < v * G.STEP) }))),
      field('Speed', pick(G.SPEEDS, d[F.speed], 'Against the tempo', (v) => head((x) => { x[F.speed] = v; }))),
      field('Accent', pick(Array.from({ length: 16 }, (_, i) => [i, String(i)]), G.accentAmount(d), 'How much louder an accent is', (v) => head((x) => G.putAccent(x, v)))),
      field('Swing', pick(Array.from({ length: 31 }, (_, i) => [i + 50, `${i + 50} %`]), G.swingPct(d), 'How late the swing steps come; 50 % is none', (v) => head((x) => G.putSwing(x, v)))),
      h('span.small.muted', 'For all tracks:'),
      ...['Accent', 'Slide', 'Swing'].map((label, k) => box(label, G.isShared(d, k), `On: one row of ${label.toLowerCase()} steps for all tracks. Off: each track has its own`, (on) => head((x) => G.share(x, k, on)))));
    const k = kit(), t = ui.track, lanes = trackLanes(p, t, k), used = (key) => lanes.some((l) => l.group === key && l.steps.some((s) => readStep(p, t, s) >= 0));
    const locks = new Set(p.events.filter((e) => /^t\d/.test(e.ctl ?? '')).map((e) => e.ctl)).size, live = { p };
    const groups = [{ key: 'track', label: P.TRACKS[t], title: k ? P.machineText(P.machineOf(k, t)) : 'kit not read' }, ...[['p1', 'Synthesis locks'], ['p2', 'Effects locks'], ['p3', 'Routing locks']].filter(([key]) => lanes.some((l) => l.group === key)).map(([key, label]) => ({ key, label, folded: !used(key) }))];
    clear(body).append(
      h('div.row', field('Track', pick(P.TRACKS.map((x, i) => [i, k ? `${x} ${P.machineText(P.machineOf(k, i))}` : x]), t, 'Track', (v) => { ui.track = v; ui.state = {}; render(); })), h('span.small.muted', { title: 'Each parameter of a track that is locked on any step counts once' }, `${locks} of 64 locks used`)),
      h('p.small.muted', 'A step is a sixteenth note. A lock gives a parameter another value on that step only, and works on steps with a trig.'),
      patternEditor({
        model: { length: Math.round(p.length / G.STEP), groups, lanes }, view: ui.view, state: ui.state, onView: (v) => { ui.view = v; },
        read: (s) => readStep(live.p, t, s), write: (s, v) => { live.p = writeStep(live.p, t, s, v); put(live.p, false); }, format: (s, v) => String(v),
      }));
  }
  render();
  if (g.connected && first) show();
  else if (g.connected && !kit()) patternKit(api(), ps.pattern).then((k) => { if (k && root.isConnected !== false) render(); });
  return { destroy() { U.destroy(); } };
}

export function songPage(root, g, def) {
  const first = !g.grooveState?.song?.song, ss = songState(g), S = def.groove.songs, api = () => grooveApi(g, def), top = h('div.obj-top.groove-top'), body = h('div'), ui = (g.mdSong ??= { view: 'grid', state: {} });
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
    clear(top).append(h('h1', 'Song mutes'), pick(Array.from({ length: 32 }, (_, i) => [i, S.slotLabel(i)]), ss.index, 'Song', async (v) => {
      if (ss.dirty && !(await confirmDialog('Another song', 'Your edits to this song are not sent. Leave it (they are lost)?', 'Leave'))) { renderTop(); return; }
      ss.index = v; U.open({ name: '', loop: 0, steps: [] }); render(); if (g.connected) show();
    }),
    nameInput(P.nameField(), ss.song.name ?? '', (text) => put({ ...ss.song, name: text }), { label: 'Song name' }),
    h('button.btn.small', { onclick: get, disabled: !g.connected, title: 'Read this song from the unit' }, 'Get'),
    h(`button.btn.small${ss.dirty ? '.primary' : ''}`, { onclick: send, disabled: !g.connected, title: 'Write the song into this memory on the unit' }, 'Send'),
    h('button.btn.small.ghost', { onclick: choose, disabled: !g.connected, title: 'Make this song the one the unit plays' }, 'Select on the unit'),
    U.el,
    ss.dirty ? h('span.badge.warn', { title: 'Edited in the editor, not sent' }, 'not sent') : null);
  }
  function render() {
    renderTop();
    const rows = ss.song.steps;
    clear(body);
    if (!rows.length) { body.append(h('p.muted', 'No rows: read a song, or add rows on the Song page.')); return; }
    const live = { rows };
    body.append(h('p.small.muted', 'A column is a row of the song; a lit step mutes the track there.'), patternEditor({
      model: { length: rows.length, stepLabel: (i) => `${i + 1} ${G.rowText(rows[i], i)}`, lanes: P.TRACKS.map((label, t) => ({ label, kind: 'bar', min: 0, max: 1, zero: 0, height: 24, names: ['', 'M'], steps: rows.map((_, s) => ({ t, s })), blank: (s) => rows[s].pattern >= 128 })) },
      view: ui.view, state: ui.state, onView: (v) => { ui.view = v; }, format: (_s, v) => String(v),
      read: ({ t, s }) => (live.rows[s].mutes >> t) & 1,
      write: ({ t, s }, v) => { live.rows = live.rows.map((r, i) => (i === s ? { ...r, mutes: v ? r.mutes | (1 << t) : r.mutes & ~(1 << t) } : r)); put({ ...ss.song, steps: live.rows }, false); },
    }));
  }
  render();
  if (g.connected && first) show();
  return { destroy() { U.destroy(); } };
}
