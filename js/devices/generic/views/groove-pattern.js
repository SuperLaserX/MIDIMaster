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

import { h, clear, toast, confirmDialog } from '../../../core/ui/dom.js';
import { drumGrid } from '../../../core/ui/drumgrid.js';
import { pianoRoll } from '../../../core/ui/pianoroll.js';
import { eventList } from '../../../core/ui/eventlist.js';
import { automationLanes } from '../../../core/ui/automation.js';
import { patternEditor, noteName } from '../../../core/ui/stepgrid.js';
import { padLabel } from '../../defs/drum-pads.js';
import * as M from '../groove/model.js';
import { grooveApi, grooveRead, audition, grooveTransport, showReport, saveFile, openFile, choice, batchBar, groovePreview } from './groove-common.js';
import { kitSelect, kitFor, kitFileMessages } from '../groove/kits.js';

const VIEWS = [['drum', 'Drum grid'], ['roll', 'Piano roll'], ['steps', 'Steps'], ['events', 'Event list']];

/** Grid choices for a ppq: [[ticks, label]] (only whole ticks). */
export function gridChoices(ppq) {
  return [[ppq, '1/4'], [ppq / 2, '1/8'], [ppq / 3, '1/8 T'], [ppq / 4, '1/16'], [ppq / 6, '1/16 T'], [ppq / 8, '1/32']].filter(([t]) => Number.isInteger(t) && t >= 1);
}

/** The rows a drum grid shows for a part: the kit's notes (named as the unit names them) plus notes in the pattern. */
export function drumRows(pattern, part, kit, { all = false } = {}) {
  const map = kit?.map ?? [];
  const used = new Set(M.partEvents(pattern, part.key).filter(M.isNote).map((e) => e.note));
  const notes = new Set([...map.map((m) => m.note), ...used]);
  if (all) for (let n = part.range?.[0] ?? 0; n <= (part.range?.[1] ?? 127); n++) notes.add(n);
  return [...notes].sort((a, b) => b - a).map((note) => {
    const m = map.find((x) => x.note === note);
    const name = m ? (m.label ?? padLabel(m.pad, m.type, m.sound).label) : '';
    return { key: note, note, label: `${noteName(note)} ${name}`.trim(), title: `Note ${note} (${noteName(note)})${m?.sound ? `: ${m.sound}` : ''}`, unused: !m };
  });
}

/** Two patterns with the same notes, length, tempo, parts and setup (what the editor plays). */
const samePattern = (a, b) => !!a && !!b && JSON.stringify([a.events, a.length, a.tempo, a.parts, a.setup && Array.from(a.setup)]) === JSON.stringify([b.events, b.length, b.tempo, b.parts, b.setup && Array.from(b.setup)]);

export function view(root, g, def) {
  const gr = def.groove;
  const P = gr.patterns;
  const st = (g.grooveState ??= {});
  const ps = (st.pattern ??= { bank: P.banks[0][0], index: 0, pattern: null, dirty: false, part: null, views: {}, audition: true, gm: false, all: false, kits: {} });
  const top = h('div.obj-top');
  const transportEl = h('div');
  const tools = h('div.row.groove-tools');
  const main = h('div.row.groove-main');
  // a unit whose memory the editor keeps: how old the copy is, the changes not sent, Send (groove-common.js)
  const bar = gr.batch ? batchBar(g, def) : null;
  root.append(top, ...(bar ? [bar] : []), transportEl, tools, main);
  const ppq = () => ps.pattern?.ppq ?? gr.ppq ?? 96;
  ps.grid ??= gridChoices(ppq()).find(([, l]) => l === '1/16')?.[0] ?? ppq() / 4;
  let editor = null; // the part editor element (destroy / setPos)
  let tr = null;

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
  function openSlot(chosen = false) { if (preview?.playing) tr?.stop?.(); ps.pattern = fresh(); ps.dirty = false; ps.slotKit = null; loadSlotKit(chosen); renderTop(); renderMain(); renderTransport(); if (chosen) autoOpen(); }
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
    if (itemPending() && !(await confirmDialog('Get pattern', 'Your edits to this pattern are not sent. Read it from the unit anyway (they are lost)?', 'Read'))) return;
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
  const motion = () => gr.motion?.controls ?? [];
  const ccOf = (part, ctl) => motion().find((c) => c.key === ctl)?.cc ?? null;
  const ctlFromCc = (part, cc) => motion().find((c) => c.cc === cc)?.key ?? null;

  function renderTop() {
    clear(top);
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
      gr.batch && keeps() ? null : h(`button.btn.small${ps.dirty ? '.primary' : ''}`, { onclick: send, disabled: !g.connected || !P.writable?.(ps.bank), title: P.writable?.(ps.bank) ? 'Write the pattern into this memory on the unit' : 'Preset patterns cannot be written' }, 'Send'),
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
      onPos: (beat) => editor?.setPos?.(beat == null ? null : (beat * ppq()) % ps.pattern.length),
      local: preview?.local ?? null,
      // the position starts again when the pattern loops: its own length (and bar)
      loopBeats: () => (ps.pattern ? ps.pattern.length / ps.pattern.ppq : null),
      barBeats: () => (ps.pattern ? M.barTicks(ps.pattern) / ps.pattern.ppq : 4),
      // the unit started from here: the pattern's kit with it
      beforeStart: K ? async () => { await kitLoad; if (ps.slotKit) await K.apply(api(), ps.slotKit.bytes, { map: null, why: 'start' }); } : null,
    });
    if (tr) transportEl.append(tr);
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
    tools.append(
      h('span.small.muted', 'Length'), choice(lengths, inTicks ? p.length : bars, (v) => { const len = inTicks ? v : v * bar; setPattern({ ...p, length: len, events: p.events.filter((e) => e.tick < len) }); }),
      h('span.small.muted', 'Grid'), choice(P.grids ?? gridChoices(p.ppq), ps.grid, (v) => { ps.grid = v; renderMain(); }),
      h('button.btn.small.ghost', { title: `Move the notes of ${part?.label ?? 'the part'} to the grid`, onclick: () => setPattern(M.quantize(p, { grid: ps.grid, parts: part ? [part.key] : null })) }, 'Quantize'),
      h('button.btn.small.ghost', { title: 'Copy the part\'s events', onclick: () => { st.clip = M.copyRange(p, part.key, 0, p.length); toast(`${st.clip.length} events copied`, 'info', 1200); } }, 'Copy'),
      h('button.btn.small.ghost', { title: 'Replace the part\'s events with the copied ones', disabled: !st.clip, onclick: () => setPattern(M.pasteRange(p, part.key, 0, st.clip, { span: p.length })) }, 'Paste'),
      h('button.btn.small.ghost', { title: 'Clear the part', onclick: () => setPattern(M.clearRange(p, part.key, 0, p.length)) }, 'Clear part'),
      part?.kind !== 'drum' ? h('button.btn.small.ghost', { title: 'Transpose the part down a semitone', onclick: () => setPattern(M.transpose(p, -1, [part.key])) }, '−1') : null,
      part?.kind !== 'drum' ? h('button.btn.small.ghost', { title: 'Transpose the part up a semitone', onclick: () => setPattern(M.transpose(p, 1, [part.key])) }, '+1') : null,
      h('label.small', { title: 'Play a note on the unit when it is clicked or added' }, h('input', { type: 'checkbox', checked: ps.audition, onchange: (e) => { ps.audition = !!e.target.checked; } }), ' Play notes'));
  }

  function renderMain() {
    editor?.destroy?.(); editor = null;
    clear(main);
    renderTools();
    const p = ps.pattern;
    const part = curPart();
    const list = h('div.groove-parts', parts().map((x) => h(`div.gp-part${x.key === part?.key ? '.sel' : ''}`, { onclick: () => { ps.part = x.key; renderMain(); } },
      h('span.gp-key', x.label ?? x.key), h('span.gp-sound.small.muted', x.sound?.label ?? (x.kind === 'drum' ? kitOf(x)?.label ?? 'Rhythm' : '')),
      h(`button.btn.small.toggle.switch${x.mute ? '.on' : ''}`, { title: 'Mute this part in the MIDI file and when the editor plays', onclick: (e) => { e.stopPropagation(); setPattern({ ...p, parts: p.parts.map((y) => (y.key === x.key ? { ...y, mute: !y.mute } : y)) }); } }, h('span.lamp'), 'M'),
      h('span.small.muted', String(M.partEvents(p, x.key).length)))));
    const right = h('div.grow.groove-editor');
    main.append(list, right);
    if (!part) { right.append(h('p.muted', 'No parts.')); return; }
    const kind = ps.views[part.key] ?? (part.kind === 'drum' ? 'drum' : part.kind === 'step' ? 'steps' : 'roll');
    right.append(h('div.row.tabs', VIEWS.filter(([k]) => k !== 'drum' || part.kind === 'drum').map(([k, l]) => h(`button.btn.small${k === kind ? '.primary' : '.ghost'}`, { onclick: () => { ps.views[part.key] = k; renderMain(); } }, l)),
      part.kind === 'drum' && kind === 'drum' ? h('label.small', h('input', { type: 'checkbox', checked: ps.all, onchange: (e) => { ps.all = !!e.target.checked; renderMain(); } }), ' Show every note') : null,
      part.kind === 'drum' && !kitOf(part) && gr.kits ? h('button.btn.small.ghost', { title: 'Read which note plays which sound from the unit', onclick: async () => { await loadKits(); renderMain(); } }, 'Read note map') : null));
    const grid = ps.grid, cols = Math.max(1, Math.ceil(p.length / grid));
    const play = (note, vel) => { if (ps.audition && !preview?.playing) audition(g, def, part, note, vel); };
    const edit = (next) => { changed(next); renderTop(); };
    if (kind === 'drum') {
      const rows = drumRows(p, part, kitOf(part), { all: ps.all });
      const cell = (row, c) => {
        const cs = M.rowCells(ps.pattern, part.key, row.note, grid, cols)[c];
        return cs.length ? { on: true, vel: Math.max(...cs.map((x) => x.event.vel ?? 100)), offset: cs[0].offset, count: cs.length } : null;
      };
      editor = drumGrid({
        rows, cols, beat: Math.max(1, Math.round(p.ppq / grid)), bar: Math.max(1, Math.round(M.barTicks(p) / grid)),
        cell, defaultVel: part.vel ?? 100,
        set: (row, c, s) => {
          if (s.keepTime) { edit({ ...ps.pattern, events: ps.pattern.events.map((e) => (e.part === part.key && M.isNote(e) && e.note === row.note && M.cellOf(e.tick, grid, ps.pattern.swing).col === c ? { ...e, vel: s.vel } : e)) }); return; }
          edit(M.setCell(ps.pattern, { part: part.key, note: row.note, col: c, grid, on: s.on, vel: s.vel }));
        },
        velocity: (c, row) => {
          const ev = ps.pattern.events.filter((e) => e.part === part.key && M.isNote(e) && (!row || e.note === row.note) && M.cellOf(e.tick, grid, ps.pattern.swing).col === c);
          return ev.length ? Math.max(...ev.map((e) => e.vel ?? 100)) : null;
        },
        setVelocity: (c, vel, row) => edit({ ...ps.pattern, events: ps.pattern.events.map((e) => (e.part === part.key && M.isNote(e) && (!row || e.note === row.note) && M.cellOf(e.tick, grid, ps.pattern.swing).col === c ? { ...e, vel } : e)) }),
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
        onChange: (list) => edit(M.sortEvents({ ...ps.pattern, events: [...others, ...list.map((n) => ({ ...n, part: part.key }))] })),
        onAudition: play,
      });
    } else if (kind === 'steps') {
      editor = stepsEditor(p, part, grid, cols, edit, play);
    } else {
      editor = eventList({
        events: p.events, ppq: p.ppq, beats: p.timeSig?.[0] ?? 4, parts: p.parts, part: part.key, maxTick: p.length,
        ctlLabel: (k) => motion().find((c) => c.key === k)?.label ?? `CC ${k}`,
        noteFields: P.noteFields,
        onChange: (list) => edit(M.sortEvents({ ...ps.pattern, events: list })),
      });
    }
    right.append(h('div.groove-scroll', editor));
    if (motion().length && kind !== 'events') {
      const knobEv = M.partEvents(p, part.key).filter(M.isCtl);
      right.append(h('div.groove-motion', h('div.small.muted', 'Knob motion'), automationLanes({
        controls: motion(), events: knobEv, length: p.length, res: grid, zoom: kind === 'roll' ? 64 / p.ppq : 26 / grid,
        onChange: (list) => edit(M.sortEvents({ ...ps.pattern, events: [...ps.pattern.events.filter((e) => !(e.part === part.key && M.isCtl(e))), ...list.map((e) => ({ ...e, part: part.key }))] })),
      })));
    }
  }

  // The step grid / tracker over the pattern model: drum parts as one on / off lane per instrument (level = velocity),
  // other parts as note, velocity and length lanes (the first note of each step; notes off the grid are kept).
  function stepsEditor(p, part, grid, cols, edit, play) {
    const steps = Array.from({ length: cols }, (_, i) => i);
    const at = (c, note) => ps.pattern.events.filter((e) => e.part === part.key && M.isNote(e) && (note == null || e.note === note) && M.cellOf(e.tick, grid, ps.pattern.swing).col === c);
    if (part.kind === 'drum') {
      const rows = drumRows(p, part, kitOf(part), { all: ps.all });
      return patternEditor({
        model: { length: cols, end: cols, lanes: rows.map((r) => ({ label: r.label, kind: 'note', steps: steps.map((c) => [r.note, c]), min: 0, max: 127, rest: 0, on: part.vel ?? 100, height: 24 })) },
        read: ([note, c]) => (at(c, note)[0]?.vel ?? 0),
        write: ([note, c], v) => { edit(v ? (at(c, note).length ? { ...ps.pattern, events: ps.pattern.events.map((e) => (at(c, note).includes(e) ? { ...e, vel: v } : e)) } : M.setCell(ps.pattern, { part: part.key, note, col: c, grid, on: true, vel: v })) : M.setCell(ps.pattern, { part: part.key, note, col: c, grid, on: false })); if (v) play(note, v); },
        format: (_s, v) => (v ? String(v) : '·'),
        view: ps.stepView ?? 'grid', onView: (v) => { ps.stepView = v; },
      });
    }
    const REST = 128;
    const setStep = (c, patch) => {
      const cur = at(c)[0];
      if (patch.note === REST) { edit(M.sortEvents({ ...ps.pattern, events: ps.pattern.events.filter((e) => !at(c).includes(e)) })); return; }
      if (cur) edit(M.sortEvents({ ...ps.pattern, events: ps.pattern.events.map((e) => (e === cur ? { ...e, ...patch } : e)) }));
      else if (patch.note != null) edit(M.sortEvents({ ...ps.pattern, events: [...ps.pattern.events, { part: part.key, tick: M.swingTick(c, grid, ps.pattern.swing), note: patch.note, vel: part.vel ?? 100, gate: Math.max(1, Math.round(grid / 2)) }] }));
      if (patch.note != null) play(patch.note, cur?.vel ?? 100);
    };
    return patternEditor({
      model: {
        length: cols, end: cols, lanes: [
          { label: 'Note', kind: 'bar', steps: steps.map((c) => ['note', c]), min: 0, max: REST, zero: 0, input: 'note', names: { [REST]: '—' }, height: 48, parse: (t) => (t.trim() === '-' || t.trim() === '—' ? REST : null) },
          { label: 'Velocity', kind: 'bar', steps: steps.map((c) => ['vel', c]), min: 1, max: 127, zero: 0, height: 40 },
          { label: 'Length', kind: 'bar', steps: steps.map((c) => ['gate', c]), min: 1, max: grid * 8, zero: 0, height: 32, hint: 'ticks' },
        ],
      },
      read: ([k, c]) => { const e = at(c)[0]; return k === 'note' ? (e?.note ?? REST) : e ? e[k] : k === 'vel' ? part.vel ?? 100 : Math.round(grid / 2); },
      write: ([k, c], v) => (k === 'note' ? setStep(c, { note: v }) : at(c)[0] ? setStep(c, { [k]: v }) : null),
      format: ([k], v) => (k === 'note' ? (v === REST ? '—' : noteName(v)) : String(v)),
      view: ps.stepView ?? 'grid', onView: (v) => { ps.stepView = v; },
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
  return { destroy() { editor?.destroy?.(); tr?.destroy?.(); preview?.stop(); bar?.destroy?.(); for (const off of offs) off?.(); } };
}
