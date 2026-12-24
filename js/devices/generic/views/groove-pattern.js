// Pattern page (intdocs/GROOVEBOX_CONTROLS.md 4.1): the pattern picker, Get / Send, the transport, length / grid /
// quantize and edit tools, MIDI files out and in, the part list, and the chosen part in a drum grid (rhythm parts) or a
// piano roll (the others), with the step grid and the event list one click away and the knob motion lanes under it.
// Edits stay in the editor until Send (a pattern is several messages on most units). def.groove: groove-common.js.
// A unit whose memory the editor keeps (patterns.open / keep, def.groove.batch): a slot opens from the editor's copy,
// edits are kept there as they are made, and one Send sends every change. With def.groove.preview the editor plays the
// pattern itself (the transport's "Editor plays"). With def.groove.drumKits (groove/kits.js) a user pattern can have a
// named kit attached ("Kit"): it plays with it, it is sent when the pattern is chosen or the unit started from here,
// and its MIDI file starts with it. A slot the editor opens without the unit (patterns.offline: presets from a file)
// opens by itself when chosen (row 56g: no Get needed; patterns.read(api, bank, i, { auto: true })).
// Row 66 (def.groove.record, groove-record.js): the Tracker view (step entry from a MIDI input at its cursor), TR-REC
// for rhythm parts (trrec.js; a pad or key played chooses the instrument) and live recording (the record bar under the
// transport). patterns.embedded: the page sits inside a device's own page (the K2000's Songs): no title, picker,
// Get / Send / New or MIDI file buttons (the host page has them). patterns.window: { bars }: a long pattern (a song) is
// edited a few bars at a time ("Bars"); the editor plays it whole. motion.controls may be a function (pattern, part)
// -> controls (the lanes a part's events use). motion.perStep: a unit whose motion is a value per step (the TR-8S): the
// lanes show each step's own value and keep repeats (automation.js).

import { h, clear, toast, confirmDialog } from '../../../core/ui/dom.js';
import { drumGrid } from '../../../core/ui/drumgrid.js';
import { pianoRoll } from '../../../core/ui/pianoroll.js';
import { eventList } from '../../../core/ui/eventlist.js';
import { automationLanes } from '../../../core/ui/automation.js';
import { patternEditor, noteName, parseNote } from '../../../core/ui/stepgrid.js';
import { trRec } from '../../../core/ui/trrec.js';
import { padLabel } from '../../defs/drum-pads.js';
import * as M from '../groove/model.js';
import { grooveApi, grooveRead, audition, grooveTransport, showReport, saveFile, openFile, choice, batchBar, groovePreview } from './groove-common.js';
import { kitSelect, kitFor, kitFileMessages } from '../groove/kits.js';
import { grooveRecorder, recordOpts } from './groove-record.js';

const VIEWS = [['drum', 'Drum grid'], ['roll', 'Piano roll'], ['steps', 'Steps'], ['tracker', 'Tracker'], ['trrec', 'TR-REC'], ['events', 'Event list']];
const VIEW_TITLES = {
  tracker: 'One row per step: notes typed as numbers (60 = middle C) or names, "-" a rest, "=" a tie. With Step entry, a note played on a MIDI input goes in at the cursor.',
  trrec: 'TR-REC: one instrument at a time on 16 step buttons (keys 1-8 and Q-I; Shift: accent). A pad played selects the instrument.',
};

/** Grid choices for a ppq: [[ticks, label]] (only whole ticks). */
export function gridChoices(ppq) {
  return [[ppq, '1/4'], [ppq / 2, '1/8'], [ppq / 3, '1/8 T'], [ppq / 4, '1/16'], [ppq / 6, '1/16 T'], [ppq / 8, '1/32']].filter(([t]) => Number.isInteger(t) && t >= 1);
}

/** The rows a drum grid shows for a part: the kit's notes (named as the unit names them) plus notes in the pattern. */
export function drumRows(pattern, part, kit, { all = false, octave = -1 } = {}) {
  const map = kit?.map ?? [];
  const used = new Set(M.partEvents(pattern, part.key).filter(M.isNote).map((e) => e.note));
  const notes = new Set([...map.map((m) => m.note), ...used]);
  if (all) for (let n = part.range?.[0] ?? 0; n <= (part.range?.[1] ?? 127); n++) notes.add(n);
  return [...notes].sort((a, b) => b - a).map((note) => {
    const m = map.find((x) => x.note === note);
    const name = m ? (m.label ?? padLabel(m.pad, m.type, m.sound).label) : '';
    return { key: note, note, label: `${noteName(note, { octave })} ${name}`.trim(), title: `Note ${note} (${noteName(note, { octave })})${m?.sound ? `: ${m.sound}` : ''}`, unused: !m };
  });
}

/** Two patterns with the same notes, length, tempo, parts and setup (what the editor plays). */
const samePattern = (a, b) => !!a && !!b && JSON.stringify([a.events, a.length, a.tempo, a.parts, a.setup && Array.from(a.setup)]) === JSON.stringify([b.events, b.length, b.tempo, b.parts, b.setup && Array.from(b.setup)]);

export function view(root, g, def) {
  const gr = def.groove;
  const P = gr.patterns;
  const octave = gr.noteOctave ?? -1;
  const st = (g.grooveState ??= {});
  const ps = (st.pattern ??= { bank: P.banks[0][0], index: 0, pattern: null, dirty: false, part: null, views: {}, audition: true, gm: false, all: false, kits: {} });
  const top = h('div.obj-top.groove-top');
  const transportEl = h('div');
  const tools = h('div.row.groove-tools');
  const main = h('div.row.groove-main');
  // a unit whose memory the editor keeps: how old the copy is, the changes not sent, Send (groove-common.js)
  const bar = gr.batch ? batchBar(g, def) : null;
  root.append(top, ...(bar ? [bar] : []), transportEl, tools, main);
  const ppq = () => ps.pattern?.ppq ?? gr.ppq ?? 96;
  ps.grid ??= P.grids?.length === 1 ? P.grids[0][0] : gridChoices(ppq()).find(([, l]) => l === '1/16')?.[0] ?? ppq() / 4;
  let editor = null; // the part editor element (destroy / setPos)
  let editorKind = null; // the view drawn ('drum', 'roll', 'steps', 'tracker', 'trrec', 'events')
  let tr = null;
  const R = recordOpts(def);
  // patterns.window (opt-in): the bars shown at once; ps.win: the window's first bar
  const winBars = P.window?.bars ?? 0;
  ps.win ??= 0;
  /** The window shown: { t0, t1 } in ticks, or null (the whole pattern). */
  const win = () => {
    const p = ps.pattern;
    if (!winBars || !p) return null;
    const bar = M.barTicks(p);
    if (p.length <= winBars * bar) return null;
    const first = Math.max(0, Math.min(ps.win, Math.floor((p.length - 1) / bar)));
    return { t0: first * bar, t1: Math.min(p.length, (first + winBars) * bar), first };
  };
  let winCache = null;
  /** The pattern the editors show: the window of a long pattern (moved to start at 0), else the pattern. */
  const shown = () => {
    const w = win();
    if (!w) return ps.pattern;
    if (!winCache || winCache.src !== ps.pattern || winCache.t0 !== w.t0 || winCache.t1 !== w.t1) winCache = { src: ps.pattern, t0: w.t0, t1: w.t1, p: M.windowOf(ps.pattern, w.t0, w.t1) };
    return winCache.p;
  };
  /** An edit of the shown pattern put into the whole one. */
  const whole = (next) => { const w = win(); return w ? M.mergeWindow(ps.pattern, w.t0, w.t1, next) : next; };
  // step entry (Tracker): the notes held now and the step they go to
  const stepHeld = new Set();
  let stepAt = null;

  const count = (bank) => (typeof P.count === 'function' ? P.count(bank) : P.count);
  const slotLabel = (bank, i) => P.slotLabel?.(bank, i) ?? `${i + 1}`;
  const parts = () => ps.pattern?.parts ?? gr.parts ?? [];
  const curPart = () => parts().find((p) => p.key === ps.part) ?? parts()[0] ?? null;
  const kitOf = (part) => (part?.kind === 'drum' ? ps.kits[part.kit ?? '_'] ?? null : null);
  const api = () => grooveApi(g, def);
  // the slot as the editor holds it (patterns.open: a unit whose memory the editor keeps), else an empty pattern
  const fresh = () => (P.open ? P.open(api(), ps.bank, ps.index) : null) ?? P.empty?.(ps.bank, ps.index) ?? M.emptyPattern({ ppq: gr.ppq ?? 96, bars: 1, parts: gr.parts ?? [] });
  // edits kept in the editor's copy as they are made (patterns.keep), else held on the page until Send
  const keeps = () => !!P.keep && !!P.writable?.(ps.bank);
  const itemPending = () => { const key = P.itemKey?.(ps.bank, ps.index); return gr.batch && key ? gr.batch.pending(api()).some((it) => it.key === key) : ps.dirty; };
  if (!ps.pattern) ps.pattern = fresh();
  // the named kit attached to the slot (def.groove.drumKits): { id, name, bytes } or null
  const K = gr.drumKits ?? null;
  const kitKey = () => (K ? P.itemKey?.(ps.bank, ps.index) ?? null : null);
  ps.slotKit ??= null;
  let kitLoad = Promise.resolve();
  /** Find the slot's kit; chosen: the user picked the slot, so its kit goes to the unit. */
  function loadSlotKit(chosen = false) {
    const key = kitKey();
    kitLoad = (key == null ? Promise.resolve(null) : kitFor(g, key)).then(async (k) => {
      if (kitKey() !== key) return;
      ps.slotKit = k ? { id: k.id, name: k.name, bytes: k.bytes } : null;
      if (chosen && ps.slotKit && g.connected && !preview?.playing) toast((await K.apply(api(), ps.slotKit.bytes, { map: null, why: 'select' })) || `${ps.slotKit.name} sent`, 'good', 2500);
    }).catch((err) => g.error?.(err, 'Kit'));
    return kitLoad;
  }
  // the pattern as it plays: with its kit
  const withKit = (p) => (p && ps.slotKit ? { ...p, drumKit: ps.slotKit } : p);
  // the editor plays the pattern itself (def.groove.preview)
  const preview = groovePreview(g, def, () => withKit(ps.pattern));

  /** The pattern changed by an edit: kept in the editor's copy (keep), else marked not sent. */
  function changed(p) {
    ps.pattern = p;
    if (keeps()) { P.keep(api(), ps.bank, ps.index, p); ps.dirty = false; g.emit('groove-batch'); } else ps.dirty = true;
    preview?.update(p);
  }
  function setPattern(p, dirty = true) { if (dirty) changed(p); else { ps.pattern = p; ps.dirty = false; } renderMain(); renderTop(); }
  /** Another slot (or the copy changed): show it from the editor's copy; a pattern playing in the editor stops.
   *  chosen: picked by the user (its kit goes to the unit). */
  function openSlot(chosen = false) { if (preview?.playing) tr?.stop?.(); ps.pattern = fresh(); ps.dirty = false; ps.slotKit = null; loadSlotKit(chosen); renderTop(); renderMain(); renderTransport(); if (chosen) autoOpen(); if (gr.kitsLocal) loadKits().then(() => renderMain()); }
  /**
   * A slot the editor can open without the unit (patterns.offline, e.g. a preset from a data ROM file) but does not hold
   * yet (patterns.open gave nothing): read at once, so it needs no Get. An error with `quiet` set (e.g. the file was
   * declined earlier in this session) says nothing: the slot stays empty and Get asks again.
   */
  async function autoOpen() {
    if (!P.offline?.(ps.bank) || (P.open && P.open(api(), ps.bank, ps.index))) return;
    const bank = ps.bank, index = ps.index;
    try {
      const p = await P.read(api(), bank, index, { auto: true });
      if (!p || ps.bank !== bank || ps.index !== index || ps.dirty) return;
      ps.kits = {};
      setPattern(p, false);
      renderTransport();
      await loadKits(); renderMain();
    } catch (err) { if (!err?.quiet) g.error(err, `Open ${slotLabel(bank, index)}`); }
  }
  async function loadKits() {
    if (!gr.kits) return;
    for (const part of parts().filter((x) => x.kind === 'drum')) {
      const key = part.kit ?? '_';
      if (ps.kits[key]) continue;
      try { ps.kits[key] = await gr.kits(part.kit, grooveApi(g, def)); } catch (err) { g.error(err, 'Read the kit\'s note map'); }
    }
  }

  async function get() {
    if (itemPending() && !(await confirmDialog('Get pattern', 'Your edits to this pattern are not sent, and a read loses them. Read it from the unit anyway?', 'Read'))) return;
    try {
      const p = await grooveRead(g, def, `${P.label || 'Pattern'} ${slotLabel(ps.bank, ps.index)}`, (a) => P.read(a, ps.bank, ps.index));
      ps.kits = {};
      setPattern(p, false);
      renderTransport();
      if (gr.batch) g.emit('groove-batch');
      await loadKits(); renderMain();
      toast(`${slotLabel(ps.bank, ps.index)} read`, 'good', 1500);
    } catch (err) { g.error(err, `Read ${slotLabel(ps.bank, ps.index)}`); }
  }
  async function send() {
    if (!P.writable?.(ps.bank)) { toast(`${slotLabel(ps.bank, ps.index)} cannot be written.`, 'warn'); return; }
    try {
      g.setBusy(1, `Sending ${slotLabel(ps.bank, ps.index)}`);
      const report = await P.write(grooveApi(g, def), ps.bank, ps.index, ps.pattern);
      ps.dirty = false; renderTop();
      if (report?.length) showReport('Sent, with changes', report); else toast(`${slotLabel(ps.bank, ps.index)} sent`, 'good', 1500);
    } catch (err) { g.error(err, `Send ${slotLabel(ps.bank, ps.index)}`); } finally { g.setBusy(0); }
  }
  function exportMidi() {
    // a named kit attached: its SysEx first (a DAW or sequencer playing the file makes the kit again)
    const sysex = kitFileMessages(K, ps.slotKit);
    const { bytes, report } = M.patternToSmf(ps.pattern, { kits: kitsByKit(), gm: ps.gm, cc: ccOf, sysex, sysexName: ps.slotKit ? `Kit ${ps.slotKit.name}` : 'SysEx' });
    if (sysex) report.push(`The file starts with the kit "${ps.slotKit.name}" (${sysex.length} SysEx messages).`);
    saveFile(bytes, `${def.groove.fileName?.(ps.bank, ps.index) ?? `${g.entry?.model ?? 'pattern'} ${slotLabel(ps.bank, ps.index)}`}.mid`);
    showReport('MIDI file saved', report);
  }
  async function importMidi() {
    const f = await openFile('.mid,.midi,.smf');
    if (!f) return;
    await loadKits();
    const base = { ...ps.pattern, events: [] };
    const { pattern, report } = M.smfToPattern(f.bytes, base, { limits: { length: ps.pattern.length, ...P.limits }, kits: kitsByKit(), gm: ps.gm, ctlOf: ctlFromCc });
    setPattern(pattern);
    showReport(`${f.name} loaded`, report.length ? report : ['Every note fitted the unit.']);
  }
  const kitsByKit = () => Object.fromEntries(parts().filter((p) => p.kind === 'drum').map((p) => [p.kit, kitOf(p)]).filter(([, k]) => k));
  // motion.controls: a list, or (pattern, part) -> list (the lanes of the part's own events)
  const motion = (part = curPart()) => {
    const c = gr.motion?.controls;
    return (typeof c === 'function' ? c(ps.pattern, part) : c) ?? [];
  };
  const ccOf = (part, ctl) => motion(part).find((c) => c.key === ctl)?.cc ?? null;
  const ctlFromCc = (part, cc) => motion(part).find((c) => c.cc === cc)?.key ?? null;

  function renderTop() {
    clear(top);
    if (P.embedded) {
      // inside a device's own page: its title, picker and buttons are the host page's
      if (P.note) top.append(h('span.small.muted', { title: typeof P.note === 'function' ? P.note(ps.bank) : P.note }, 'ⓘ'));
      tr?.setTempo?.(ps.pattern?.tempo ?? 120);
      return;
    }
    const n = count(ps.bank);
    const pending = itemPending();
    top.append(
      h('h2', P.label || 'Pattern'),
      P.banks.length > 1 ? choice(P.banks, ps.bank, (v) => { ps.bank = v; ps.index = Math.min(ps.index, count(v) - 1); openSlot(true); }) : null,
      choice(Array.from({ length: n }, (_, i) => [i, slotLabel(ps.bank, i)]), ps.index, (v) => { ps.index = v; openSlot(true); }),
      // the named kit this pattern plays with (def.groove.drumKits)
      kitSelect(g, def, kitKey(), { onChange: (k) => { ps.slotKit = k ? { id: k.id, name: k.name, bytes: k.bytes } : null; } }),
      h('button.btn.small', { onclick: get, disabled: !g.connected && !P.offline?.(ps.bank), title: P.getTitle?.(ps.bank) ?? 'Read this pattern from the unit' }, 'Get'),
      // a unit whose memory the editor keeps sends every change at once (the bar's Send)
      gr.batch && keeps() ? null : h(`button.btn.small${ps.dirty ? '.primary' : ''}`, { onclick: send, disabled: !g.connected || !P.writable?.(ps.bank), title: P.writable?.(ps.bank) ? 'Store the pattern into this memory on the unit' : 'Preset patterns cannot be written' }, 'Send'),
      h('button.btn.small.ghost', { title: 'Start again from an empty pattern (in the editor)', onclick: async () => { if (await confirmDialog('New pattern', 'Clear the editor\'s pattern? The unit is not changed until Send.', 'Clear')) setPattern(P.empty?.(ps.bank, ps.index) ?? M.emptyPattern({ ppq: gr.ppq ?? 96, bars: 1, parts: gr.parts ?? [] })); } }, 'New'),
      h('button.btn.small.ghost', { title: 'Save the pattern as a MIDI file: one track per part', onclick: exportMidi }, 'MIDI file ⇩'),
      h('button.btn.small.ghost', { title: 'Load a MIDI file into the pattern, fitted to the unit (a report says what did not fit)', onclick: importMidi }, 'MIDI file ⇧'),
      h('label.small', { title: 'Rhythm parts: write and read General MIDI drum notes in MIDI files (each sound matched by name; a report lists what could not be matched)' },
        h('input', { type: 'checkbox', checked: ps.gm, onchange: (e) => { ps.gm = !!e.target.checked; } }), ' GM drum notes'),
      pending ? h('span.badge.warn', { title: 'Edited in the editor, not sent' }, 'not sent') : null,
      P.note ? h('span.small.muted', { title: typeof P.note === 'function' ? P.note(ps.bank) : P.note }, 'ⓘ') : null);
    tr?.setTempo?.(ps.pattern?.tempo ?? 120);
  }
  // the transport: made when the page opens and for another slot (an edit does not stop what plays)
  function renderTransport() {
    clear(transportEl);
    tr?.destroy?.();
    tr = grooveTransport(g, def, {
      tempo: ps.pattern?.tempo,
      onTempo: (v) => { if (ps.pattern && ps.pattern.tempo !== v) { changed({ ...ps.pattern, tempo: v }); preview?.setTempo(v); renderTop(); } },
      onPos: (beat) => showPos(beat == null ? null : (beat * ppq()) % ps.pattern.length),
      onHalt: () => recorder?.halted(),
      local: preview?.local ?? null,
      // the position starts again when the pattern loops: its own length (and bar)
      loopBeats: () => (ps.pattern ? ps.pattern.length / ps.pattern.ppq : null),
      barBeats: () => (ps.pattern ? M.barTicks(ps.pattern) / ps.pattern.ppq : 4),
      // the unit started from here: the pattern's kit with it
      beforeStart: K ? async () => { await kitLoad; if (ps.slotKit) await K.apply(api(), ps.slotKit.bytes, { map: null, why: 'start' }); } : null,
    });
    if (tr) transportEl.append(tr);
    if (recorder) transportEl.append(recorder.el);
  }
  /** The playing position (a tick of the whole pattern) on the editor shown: a column, or a tick of the window. */
  function showPos(t) {
    if (!editor?.setPos) return;
    const w = win();
    const local = t == null ? null : w ? (t >= w.t0 && t < w.t1 ? t - w.t0 : null) : t;
    if (local == null) { editor.setPos(null); return; }
    editor.setPos(editorKind === 'drum' || editorKind === 'trrec' ? Math.floor(local / ps.grid) : editorKind === 'roll' ? local : null);
  }

  function renderTools() {
    clear(tools);
    const p = ps.pattern;
    const bar = M.barTicks(p);
    const bars = Math.max(1, Math.round(p.length / bar));
    // patterns.lengthTicks (opt-in): the length list's values are ticks (a unit whose patterns are steps of a bar or less)
    const inTicks = !!P.lengthTicks;
    const lengths = (typeof P.lengths === 'function' ? P.lengths(p) : P.lengths) ?? Array.from({ length: Math.max(1, Math.floor((P.limits?.length ?? bar * 8) / bar)) }, (_, i) => [i + 1, `${i + 1} bar${i ? 's' : ''}`]);
    const part = curPart();
    // a single grid (the TR-8S's steps) needs no choice: the selector is left out, Quantize still uses it
    const grids = P.grids ?? gridChoices(p.ppq);
    tools.append(
      h('span.small.muted', 'Length'), choice(lengths, inTicks ? p.length : bars, (v) => { const len = inTicks ? v : v * bar; setPattern({ ...p, length: len, events: p.events.filter((e) => e.tick < len) }); }),
      grids.length > 1 ? h('span.small.muted', 'Grid') : null,
      grids.length > 1 ? choice(grids, ps.grid, (v) => { ps.grid = v; renderMain(); }) : null,
      h('button.btn.small.ghost', { title: `Move the notes of ${part?.label ?? 'the part'} to the grid`, onclick: () => setPattern(M.quantize(p, { grid: ps.grid, parts: part ? [part.key] : null })) }, 'Quantize'),
      h('button.btn.small.ghost', { title: 'Copy the part\'s events', onclick: () => { st.clip = M.copyRange(p, part.key, 0, p.length); toast(`${st.clip.length} events copied`, 'info', 1200); } }, 'Copy'),
      h('button.btn.small.ghost', { title: 'Replace the part\'s events with the copied ones', disabled: !st.clip, onclick: () => setPattern(M.pasteRange(p, part.key, 0, st.clip, { span: p.length })) }, 'Paste'),
      h('button.btn.small.ghost', { title: 'Clear the part', onclick: () => setPattern(M.clearRange(p, part.key, 0, p.length)) }, 'Clear part'),
      part?.kind !== 'drum' ? h('button.btn.small.ghost', { title: 'Transpose the part down a semitone', onclick: () => setPattern(M.transpose(p, -1, [part.key])) }, '−1') : null,
      part?.kind !== 'drum' ? h('button.btn.small.ghost', { title: 'Transpose the part up a semitone', onclick: () => setPattern(M.transpose(p, 1, [part.key])) }, '+1') : null,
      h('label.small', { title: 'Play a note on the unit when it is clicked or added' }, h('input', { type: 'checkbox', checked: ps.audition, onchange: (e) => { ps.audition = !!e.target.checked; } }), ' Play notes'));
    // a long pattern edited a few bars at a time (patterns.window)
    const w = win();
    if (w) {
      const n = Math.ceil(p.length / bar);
      const pages = Array.from({ length: Math.ceil(n / winBars) }, (_, i) => [i * winBars, `${i * winBars + 1}-${Math.min(n, (i + 1) * winBars)}`]);
      tools.append(h('span.small.muted', { title: `The editors show ${winBars} bars at a time. The editor plays the whole song.` }, 'Bars'),
        choice(pages, w.first - (w.first % winBars), (v) => { ps.win = v; renderMain(); }),
        h('button.btn.small.ghost', { title: 'The bars before', disabled: w.first <= 0, onclick: () => { ps.win = Math.max(0, w.first - winBars); renderMain(); } }, '◂'),
        h('button.btn.small.ghost', { title: 'The bars after', disabled: w.t1 >= p.length, onclick: () => { ps.win = w.first + winBars; renderMain(); } }, '▸'));
    }
  }

  function renderMain() {
    editor?.destroy?.(); editor = null; editorKind = null;
    clear(main);
    renderTools();
    const p = shown();
    const part = curPart();
    const list = h('div.groove-parts', parts().map((x) => h(`div.gp-part${x.key === part?.key ? '.sel' : ''}`, { onclick: () => { ps.part = x.key; renderMain(); } },
      h('span.gp-key', x.label ?? x.key), h('span.gp-sound.small.muted', x.sound?.label ?? (x.kind === 'drum' ? kitOf(x)?.label ?? 'Rhythm' : '')),
      h(`button.btn.small.toggle.switch${x.mute ? '.on' : ''}`, { title: 'Mute this part in the MIDI file and when the editor plays', onclick: (e) => { e.stopPropagation(); setPattern({ ...ps.pattern, parts: ps.pattern.parts.map((y) => (y.key === x.key ? { ...y, mute: !y.mute } : y)) }); } }, h('span.lamp'), 'M'),
      h('span.small.muted', String(M.partEvents(ps.pattern, x.key).length)))));
    const right = h('div.grow.groove-editor');
    main.append(list, right);
    if (!part) { right.append(h('p.muted', 'No parts.')); return; }
    // the views this part takes: the drum grid and TR-REC for rhythm parts, the tracker and TR-REC when opted in
    const offered = (k) => (k === 'drum' ? part.kind === 'drum' : k === 'trrec' ? part.kind === 'drum' && !!R.trRec : k === 'tracker' ? !!R.tracker : true);
    let kind = ps.views[part.key] ?? (part.kind === 'drum' ? 'drum' : part.kind === 'step' ? 'steps' : 'roll');
    if (!offered(kind)) kind = part.kind === 'drum' ? 'drum' : 'roll';
    editorKind = kind;
    right.append(h('div.row.tabs', VIEWS.filter(([k]) => offered(k)).map(([k, l]) => h(`button.btn.small${k === kind ? '.primary' : '.ghost'}`, { title: VIEW_TITLES[k] ?? '', onclick: () => { ps.views[part.key] = k; renderMain(); } }, l)),
      part.kind === 'drum' && (kind === 'drum' || kind === 'steps' || kind === 'tracker') ? h('label.small', h('input', { type: 'checkbox', checked: ps.all, onchange: (e) => { ps.all = !!e.target.checked; renderMain(); } }), ' Show every note') : null,
      kind === 'tracker' && R.tracker?.stepEntry !== false ? h('label.small', { title: 'A note played on a MIDI input goes in at the cursor (a chord: its notes together). The cursor moves on when you release the keys.' },
        h('input', { type: 'checkbox', checked: stepEntryOn(), onchange: (e) => { (st.record ??= {}).stepEntry = !!e.target.checked; } }), ' Step entry') : null,
      part.kind === 'drum' && kitOf(part)?.note ? h('span.small.muted', { title: kitOf(part).note }, 'ⓘ') : null,
      part.kind === 'drum' && !kitOf(part) && gr.kits ? h('button.btn.small.ghost', { title: 'Read which note plays which sound from the unit', onclick: async () => { await loadKits(); renderMain(); } }, 'Read note map') : null));
    const grid = ps.grid, cols = Math.max(1, Math.ceil(p.length / grid));
    const play = (note, vel) => { if (ps.audition && !preview?.playing) audition(g, def, part, note, vel); };
    // the editors edit the shown pattern (a window of a long one): each edit goes into the whole pattern
    const edit = (next) => { changed(whole(next)); renderTop(); };
    const w = win();
    const col0 = w ? Math.round(w.t0 / grid) : 0;
    const stepLabel = (c) => String(c + 1 + col0);
    if (kind === 'drum') {
      const rows = drumRows(p, part, kitOf(part), { all: ps.all, octave });
      const cell = (row, c) => {
        const cs = M.rowCells(shown(), part.key, row.note, grid, cols)[c];
        return cs.length ? { on: true, vel: Math.max(...cs.map((x) => x.event.vel ?? 100)), offset: cs[0].offset, count: cs.length } : null;
      };
      editor = drumGrid({
        rows, cols, beat: Math.max(1, Math.round(p.ppq / grid)), bar: Math.max(1, Math.round(M.barTicks(p) / grid)),
        cell, defaultVel: part.vel ?? 100, stepLabel,
        set: (row, c, s) => {
          const sp = shown();
          if (s.keepTime) { edit({ ...sp, events: sp.events.map((e) => (e.part === part.key && M.isNote(e) && e.note === row.note && M.cellOf(e.tick, grid, sp.swing).col === c ? { ...e, vel: s.vel } : e)) }); return; }
          edit(M.setCell(sp, { part: part.key, note: row.note, col: c, grid, on: s.on, vel: s.vel }));
        },
        velocity: (c, row) => {
          const sp = shown();
          const ev = sp.events.filter((e) => e.part === part.key && M.isNote(e) && (!row || e.note === row.note) && M.cellOf(e.tick, grid, sp.swing).col === c);
          return ev.length ? Math.max(...ev.map((e) => e.vel ?? 100)) : null;
        },
        setVelocity: (c, vel, row) => { const sp = shown(); edit({ ...sp, events: sp.events.map((e) => (e.part === part.key && M.isNote(e) && (!row || e.note === row.note) && M.cellOf(e.tick, grid, sp.swing).col === c ? { ...e, vel } : e)) }); },
        onAudition: (row, vel) => play(row.note, vel),
      });
    } else if (kind === 'roll') {
      const notes = M.partEvents(p, part.key).filter(M.isNote);
      const others = p.events.filter((e) => !(e.part === part.key && M.isNote(e)));
      const [lo, hi] = part.range ?? [24, 96];
      const used = notes.map((n) => n.note);
      editor = pianoRoll({
        notes, length: p.length, snap: grid, beat: p.ppq, bar: M.barTicks(p), range: [Math.min(lo, ...used), Math.max(hi, ...used)],
        zoom: 64 / p.ppq, defaultVel: part.vel ?? 100, overlap: part.overlap !== false,
        onChange: (list) => { const sp = shown(); edit(M.sortEvents({ ...sp, events: [...sp.events.filter((e) => !(e.part === part.key && M.isNote(e))), ...list.map((n) => ({ ...n, part: part.key }))] })); },
        onAudition: play, noteLabel: (n) => noteName(n, { octave }),
      });
    } else if (kind === 'steps' || kind === 'tracker') {
      editor = stepsEditor(p, part, grid, cols, edit, play, kind === 'tracker' ? 'tracker' : 'grid', stepLabel);
      if (kind === 'tracker' && ps.cursor != null) editor.setCursor?.(ps.cursor - col0);
    } else if (kind === 'trrec') {
      editor = trRecEditor(p, part, grid, cols, edit, play, stepLabel);
    } else {
      editor = eventList({
        events: p.events, ppq: p.ppq, beats: p.timeSig?.[0] ?? 4, parts: p.parts, part: part.key, maxTick: p.length, offset: w ? w.t0 : 0,
        ctlLabel: (k, e) => motion().find((c) => c.key === k)?.label ?? gr.ctlLabel?.(k, e) ?? `CC ${k}`,
        ctlRange: (k) => { const c = motion().find((x) => x.key === k) ?? gr.ctlRange?.(k); return c ? [c.min ?? 0, c.max ?? 127] : [0, 127]; },
        noteFields: P.noteFields, octave,
        onChange: (list) => edit(M.sortEvents({ ...shown(), events: list })),
      });
    }
    const area = h('div.groove-scroll', editor);
    right.append(area);
    if (kind === 'drum') { // opens at the lowest row with hits (the bottom when there is none), then stays where it was scrolled
      const at = `${ps.bank}:${ps.index}:${part.key}`;
      const low = drumRows(p, part, kitOf(part), { all: ps.all, octave }).findLastIndex((r) => M.partEvents(p, part.key).some((e) => M.isNote(e) && e.note === r.note));
      area.onscroll = () => { ps.drumScroll = { at, top: area.scrollTop }; };
      setTimeout(() => {
        const row = editor?.childNodes?.[low + 1 + 3]; // the head, then three rows more below it
        area.scrollTop = ps.drumScroll?.at === at && ps.drumScroll.top != null ? ps.drumScroll.top
          : low >= 0 && row ? row.offsetTop - area.offsetTop + row.offsetHeight - area.clientHeight : area.scrollHeight;
      }, 0);
    }
    const lanes = motion(part);
    if (lanes.length && kind !== 'events') {
      const knobEv = M.partEvents(p, part.key).filter((e) => M.isCtl(e) && lanes.some((c) => c.key === e.ctl));
      right.append(h('div.groove-motion', h('div.small.muted', 'Knob motion'), automationLanes({
        controls: lanes, events: knobEv, length: p.length, res: grid, zoom: kind === 'roll' ? 64 / p.ppq : 26 / grid, perStep: !!gr.motion?.perStep,
        onChange: (list) => { const sp = shown(); edit(M.sortEvents({ ...sp, events: [...sp.events.filter((e) => !(e.part === part.key && M.isCtl(e) && lanes.some((c) => c.key === e.ctl))), ...list.map((e) => ({ ...e, part: part.key }))] })); },
      })));
    }
  }

  // TR-REC (record.trRec): the instruments of a rhythm part on 16 step buttons; an accent track (record.trRec.accent:
  // a knob lane of the part) as one more instrument
  function trRecEditor(p, part, grid, cols, edit, play, stepLabel) {
    const acc = R.trRec?.accent ?? null;
    const rows = drumRows(p, part, kitOf(part), { all: ps.all, octave });
    const instruments = [...rows.map((r) => ({ key: r.note, label: r.label, title: r.title, note: r.note })),
      ...(acc ? [{ key: 'accent', label: acc.label ?? 'Accent', accent: { levels: acc.levels ?? [[1, 'On']] } }] : [])];
    const at = (c, note) => { const sp = shown(); return sp.events.filter((e) => e.part === part.key && M.isNote(e) && e.note === note && M.cellOf(e.tick, grid, sp.swing).col === c); };
    const accAt = (c) => shown().events.find((e) => e.part === part.key && e.ctl === acc?.ctl && M.cellOf(e.tick, grid, shown().swing).col === c);
    return trRec({
      instruments, selected: ps.trInst ?? instruments.find((x) => x.note === 36 || x.note === 35)?.key ?? instruments[0]?.key,
      steps: cols, page: ps.trPage ?? 0, velocity: ps.trVel ?? part.vel ?? 100, stepLabel,
      beat: Math.max(1, Math.round(p.ppq / grid)),
      read: (inst, c) => {
        if (inst.accent) { const e = accAt(c); return e && e.value ? { on: true, level: e.value } : null; }
        const ev = at(c, inst.note);
        return ev.length ? { on: true, vel: Math.max(...ev.map((e) => e.vel ?? 100)) } : null;
      },
      write: (inst, c, v) => {
        const sp = shown();
        if (inst.accent) {
          const rest = sp.events.filter((e) => !(e.part === part.key && e.ctl === acc.ctl && M.cellOf(e.tick, grid, sp.swing).col === c));
          edit(M.sortEvents({ ...sp, events: v.on ? [...rest, { part: part.key, tick: M.swingTick(c, grid, sp.swing), ctl: acc.ctl, value: v.level }] : rest }));
          return;
        }
        if (!v.on) { edit(M.setCell(sp, { part: part.key, note: inst.note, col: c, grid, on: false })); return; }
        const ev = at(c, inst.note);
        edit(ev.length ? { ...sp, events: sp.events.map((e) => (ev.includes(e) ? { ...e, vel: v.vel } : e)) } : M.setCell(sp, { part: part.key, note: inst.note, col: c, grid, on: true, vel: v.vel }));
      },
      onSelect: (inst) => { ps.trInst = inst.key; },
      onPage: (pg) => { ps.trPage = pg; },
      onVelocity: (v) => { ps.trVel = v; },
      onAudition: (inst, vel) => { if (!inst.accent) play(inst.note, vel); },
    });
  }

  // ------------------------------------------------------------------ MIDI in: step entry, TR-REC's instrument
  const stepEntryOn = () => (st.record?.stepEntry ?? true) && !!R.tracker && R.tracker.stepEntry !== false;
  /** A message from a MIDI input while nothing records: the tracker's step entry, or TR-REC's instrument. */
  function stepInput(bytes) {
    const part = curPart();
    if (!part || !editor) return;
    const s = bytes[0] & 0xf0;
    const on = s === 0x90 && bytes[2] > 0, off = s === 0x80 || (s === 0x90 && !bytes[2]);
    if (editorKind === 'trrec') { if (on) editor.select?.(bytes[1]); return; }
    if (editorKind !== 'tracker' || !stepEntryOn()) return;
    if (off) {
      stepHeld.delete(bytes[1]);
      if (!stepHeld.size && stepAt != null) {
        // every key let go: the cursor moves on
        const cols = Math.max(1, Math.ceil(shown().length / ps.grid));
        const next = (stepAt + 1) % cols;
        stepAt = null;
        const w = win();
        ps.cursor = next + (w ? Math.round(w.t0 / ps.grid) : 0);
        editor.setCursor?.(next);
      }
      return;
    }
    if (!on) return;
    const cur = editor.cursor?.();
    const c = stepAt ?? cur?.step ?? 0;
    const first = stepAt == null;
    stepAt = c;
    stepHeld.add(bytes[1]);
    const sp = shown();
    const grid = ps.grid;
    const tick = M.swingTick(c, grid, sp.swing);
    let events = sp.events;
    // the first note of a chord replaces the step's notes (a melodic part); a drum note is added to the step
    if (first && part.kind !== 'drum') events = events.filter((e) => !(e.part === part.key && M.isNote(e) && M.cellOf(e.tick, grid, sp.swing).col === c));
    events = events.filter((e) => !(e.part === part.key && M.isNote(e) && e.note === bytes[1] && M.cellOf(e.tick, grid, sp.swing).col === c));
    events = [...events, { part: part.key, tick, note: bytes[1], vel: bytes[2], gate: part.kind === 'drum' ? Math.max(1, Math.round(grid / 2)) : grid }];
    const w = win();
    ps.cursor = c + (w ? Math.round(w.t0 / grid) : 0);
    changed(whole(M.sortEvents({ ...sp, events })));
    renderTop();
    // a new drum note may need a row: draw again (the cursor stays)
    if (part.kind === 'drum') renderMain(); else editor.repaint?.();
  }
  // live recording (record.live) and the inputs for step entry / TR-REC: groove-record.js
  const recorder = R.live || R.tracker || R.trRec ? grooveRecorder(g, def, {
    pattern: () => ps.pattern,
    setPattern: (p) => { changed(p); renderTop(); renderMain(); },
    part: curPart, parts, grid: () => ps.grid,
    transport: () => tr,
    preview,
    step: (bytes) => stepInput(bytes),
  }) : null;

  // The step grid / tracker over the pattern model: drum parts as one on / off lane per instrument (level = velocity),
  // other parts as note, velocity and length lanes (the first note of each step; notes off the grid are kept).
  // The tracker (view 'tracker') is the same model with one row per step: a note typed as a number or a name, "-" a
  // rest, "=" a tie (the note before goes on through the step).
  function stepsEditor(p, part, grid, cols, edit, play, view = 'grid', stepLabel = null) {
    const steps = Array.from({ length: cols }, (_, i) => i);
    const sp = () => shown();
    const at = (c, note) => sp().events.filter((e) => e.part === part.key && M.isNote(e) && (note == null || e.note === note) && M.cellOf(e.tick, grid, sp().swing).col === c);
    const common = { view, tabs: false };
    if (part.kind === 'drum') {
      const rows = drumRows(p, part, kitOf(part), { all: ps.all, octave });
      return patternEditor({
        model: { length: cols, end: cols, stepLabel, lanes: rows.map((r) => ({ label: r.label, kind: 'note', steps: steps.map((c) => [r.note, c]), min: 0, max: 127, rest: 0, on: part.vel ?? 100, height: 24, width: 4 })) },
        read: ([note, c]) => (at(c, note)[0]?.vel ?? 0),
        write: ([note, c], v) => { const cur = sp(); edit(v ? (at(c, note).length ? { ...cur, events: cur.events.map((e) => (at(c, note).includes(e) ? { ...e, vel: v } : e)) } : M.setCell(cur, { part: part.key, note, col: c, grid, on: true, vel: v })) : M.setCell(cur, { part: part.key, note, col: c, grid, on: false })); if (v) play(note, v); },
        format: (_s, v) => (v ? String(v) : '·'),
        ...common,
      });
    }
    const REST = 128, TIE = 129;
    const startOf = (c) => M.swingTick(c, grid, sp().swing);
    /** The note sounding into step c from an earlier step (a tie), or null. */
    const tiedInto = (c) => {
      const t = startOf(c);
      let best = null;
      for (const e of sp().events) if (e.part === part.key && M.isNote(e) && e.tick < t && M.cellOf(e.tick, grid, sp().swing).col < c && e.tick + (e.gate ?? 1) > t && (!best || e.tick > best.tick)) best = e;
      return best;
    };
    /** The note before step c (the one a tie lengthens). */
    const before = (c) => {
      let best = null;
      for (const e of sp().events) if (e.part === part.key && M.isNote(e) && M.cellOf(e.tick, grid, sp().swing).col < c && (!best || e.tick > best.tick)) best = e;
      return best;
    };
    const setStep = (c, patch) => {
      const cur = at(c)[0];
      const now = sp();
      if (patch.note === REST || patch.note === TIE) {
        let events = now.events.filter((e) => !at(c).includes(e));
        const t = startOf(c);
        if (patch.note === REST) {
          // a rest ends a note held into the step
          const held = tiedInto(c);
          if (held) events = events.map((e) => (e === held ? { ...e, gate: Math.max(1, t - e.tick) } : e));
        } else {
          // a tie: the note before goes on to the end of this step
          const prev = before(c);
          if (!prev) return;
          const end = c + 1 < cols ? startOf(c + 1) : now.length;
          events = events.map((e) => (e === prev ? { ...e, gate: Math.max(e.gate ?? 1, end - e.tick) } : e));
        }
        edit(M.sortEvents({ ...now, events }));
        return;
      }
      if (cur) edit(M.sortEvents({ ...now, events: now.events.map((e) => (e === cur ? { ...e, ...patch } : e)) }));
      else if (patch.note != null) edit(M.sortEvents({ ...now, events: [...now.events, { part: part.key, tick: startOf(c), note: patch.note, vel: part.vel ?? 100, gate: Math.max(1, Math.round(grid / 2)) }] }));
      if (patch.note != null) play(patch.note, cur?.vel ?? 100);
    };
    const restText = (t) => { const x = t.trim(); return x === '-' || x === '—' || x === '.' ? REST : x === '=' || /^tie$/i.test(x) ? TIE : null; };
    return patternEditor({
      model: {
        length: cols, end: cols, stepLabel, lanes: [
          { label: 'Note', kind: 'bar', steps: steps.map((c) => ['note', c]), min: 0, max: TIE, zero: 0, input: 'note', octave, names: { [REST]: '—', [TIE]: '=' }, rest: REST, tie: TIE, height: 48, width: 4,
            hint: `A note number (60 = middle C) or name (${noteName(60, { octave })}, ${noteName(54, { octave })}); "-" a rest, "=" a tie (the note before goes on)`,
            parse: (t) => restText(t) ?? (t.trim() === '' ? REST : parseNote(t, { octave, max: 127 })) },
          { label: 'Velocity', kind: 'bar', steps: steps.map((c) => ['vel', c]), min: 1, max: 127, zero: 0, height: 40, width: 3 },
          { label: 'Length', kind: 'bar', steps: steps.map((c) => ['gate', c]), min: 1, max: Math.max(grid * 8, p.ppq * 16), zero: 0, height: 32, hint: 'ticks', width: 5 },
        ],
      },
      read: ([k, c]) => { const e = at(c)[0]; if (k === 'note') return e ? e.note : tiedInto(c) ? TIE : REST; return e ? e[k] : k === 'vel' ? part.vel ?? 100 : Math.round(grid / 2); },
      write: ([k, c], v) => (k === 'note' ? setStep(c, { note: v }) : at(c)[0] ? setStep(c, { [k]: v }) : null),
      format: ([k], v) => (k === 'note' ? (v === REST ? '—' : v === TIE ? 'tie' : noteName(v, { octave })) : String(v)),
      ...common,
    });
  }

  const offs = [
    g.on('refresh', () => { renderTop(); renderMain(); }),
    // the editor's copy changed (read, restored, undone, sent): show the slot from it again; while the pattern plays in
    // the editor and the copy holds it unchanged (e.g. the copy opened from the library as the editor opens), it plays on
    g.on('groove-batch', (what) => {
      if (!(what?.reload && (keeps() || !ps.dirty))) { renderTop(); return; }
      if (preview?.playing && samePattern(fresh(), ps.pattern)) { renderTop(); return; }
      openSlot();
    }),
    // a kit saved, attached or removed elsewhere: the Kit list again
    g.on('drum-kits', () => { loadSlotKit(); renderTop(); }),
  ];
  if (P.open && !ps.dirty) ps.pattern = fresh();
  loadSlotKit();
  renderTop(); renderTransport(); renderMain();
  autoOpen();
  loadKits().then(() => renderMain()).catch(() => {});
  return { destroy() { recorder?.destroy(); editor?.destroy?.(); tr?.destroy?.(); preview?.stop(); bar?.destroy?.(); for (const off of offs) off?.(); } };
}
