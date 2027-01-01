// Shared pieces of the groove pages (Pattern, Song, Pads, Mixer: groove/views.js): the api handed to def.groove
// callbacks, the transport bar, auditioning a note, file save / open, the report after a MIDI file in or out.
//
// def.groove (intdocs/GROOVEBOX_CONTROLS.md §5; every part optional):
//   pages: ['pattern', 'song', 'pads', 'mixer']   the pages, in order (default: each page whose part is given)
//   noteOctave: -2                                the number of note 0's octave as the unit names it (default -1: 60 is C4)
//   parts: [{ key, label, kind: 'drum' | 'melodic' | 'step', channel }]   the pattern parts (the codec may give others)
//   kitsLocal: true                              kits() answers from the editor's copy, without MIDI: read again when
//                                                 another pattern is chosen (a drum map that belongs to the pattern)
//   kits(kit, api) -> kit | Promise<kit>          a rhythm part's note map, from the device: { key, label, map: [{ note,
//                                                 sound, pad, label }] } (drum-pads.js padLabel names the rows); keepOrder
//                                                 (opt-in): true: the rows stand as the map lists them,
//                                                 not by note; [note, ...]: in this order, the top row
//                                                 first (the map's own order chooses the sound of a
//                                                 General MIDI drum)
//   patterns: { label, banks: [[value, label]], count(bank) | n, slotLabel(bank, i), read(api, bank, i) -> pattern,
//               write(api, bank, i, pattern), writable(bank), empty(bank, i) -> pattern, clear(api, bank, i),
//               grids: [[ticks, label]], lengths: [[bars, label]] | (pattern) -> [[value, label]], lengthTicks: true
//               (opt-in: the length values are ticks, for patterns of steps of a bar or less: the TR-8S's 1-16
//               steps), limits: { grid, length, maxEvents, velocity,
//               range, maxGate }, toSyx(pattern, bank, i, ctx) -> bytes, note(bank),
//               offline(bank) -> true when Get needs no unit (presets from a file: such a slot opens by itself when
//               chosen, read(api, bank, i, { auto: true }); an error with `quiet` set says nothing), getTitle(bank) ->
//               Get's tooltip }
//   songs: { count, slotLabel(i), read(api, i) -> song, write(api, i, song), patternChoices(ctx) -> [[value, label]],
//            pattern(api, value) -> pattern | Promise (for the song's length and its MIDI file), repeats: [min, max],
//            stepPattern(step, pattern, prev) -> pattern (how a step plays its pattern when the editor plays or
//            exports the song, e.g. a fill from a beat; prev = { step, pattern } before it, or null),
//            columns: [{ key, label, options | min, max }], maxSteps, loop: { options: [[value, label]], label (default Loop) }, note,
//            tempo(api, i, song) -> bpm | null (the song's own tempo), setTempo(api, i, bpm) (the transport's tempo
//            kept), before(api, i, song) -> Promise (what the unit needs before the editor plays the song: its effects),
//            slotNote(api, i, song) -> { text, title } | text | null (a word on the song shown beside its steps, e.g.
//            "Factory demo song (writable)") }
//   pads: [{ key, label, count, padCount, columns, read(api, set) -> { pads: [{ target, ... }] }, write(api, set, data),
//            targets(ctx, pad) -> [[value, label]], targetLabel, options: [{ key, label, options: [[value, label]] }],
//            play(pad, ctx) -> messages, padLabel(i), setLabel(i), note }]
//   A unit that takes its sequencer data only as one bulk dump (the MC-303) makes each write a guided whole-memory
//   step: the write hands its edit to the device's memory and runs the device's own guided send (roland-mc303.js
//   sendSequencer: warning, backup, the steps at the unit, send, read back).
//   mixer: object key | { object, parts: [part index] }   an object with obj.multi; its columns' roles place them:
//            'patch' / 'channel' / 'level' (a fader) / 'pan' / 'send' / 'keyShift' / 'mute' / 'on'
//   transport: { tempo: { min, max, step }, start(ctx), stop(ctx), cont(ctx) -> messages, clock: 'send' | 'always' | 'none',
//                port(g) -> a MIDIOutput (opt-in: Start / Stop / Continue and the clock go there, not on the connection),
//                clockNote, clockLabel (the clock box's words, default "Clock from the editor"), note, needs,
//                unitNote (a plain line shown while the unit plays: what it plays and what to set on it),
//                ready(api, kind) -> Promise<boolean> (opt-in, row 56g: run when Play / Continue starts the unit, before
//                Start goes: e.g. the editor's put-back waited for and the unit's mode checked; false or a throw (shown):
//                nothing is sent) }
//   motion: { controls: [{ key, label, min, max, format, cc }] }   knobs a pattern records (lanes under the grid)
//   afterRead(api)                                 run after a pattern / song / pad read (e.g. the MC-303 sends its
//                                                 sound-module state back: reading its sequencer changes its sound);
//                                                 a Promise is awaited, a function (io) => Promise runs as a put-back
//                                                 job (below), null: nothing to do
//   audition(part, note, vel, ctx) -> messages     how a clicked note is played (default: note on / off on the part's
//                                                 channel)
//
// A unit whose memory the editor keeps (opt-in; the MC-303: it takes its sequencer data only as one bulk dump):
//   patterns.open(api, bank, i) -> pattern | null  what the editor holds for a slot: shown at once when it is picked
//                                                 (null: the page starts from `empty` and Get reads it)
//   patterns.keep(api, bank, i, pattern)           an edit kept in the editor's copy as it is made (no send); the page's
//                                                 Send then runs batch.send for every change
//   patterns.itemKey(bank, i), songs.open(api, i), songs.keep(api, i, song), songs.itemKey(i), pads[k].open(api, set),
//   pads[k].keep(api, set, data), pads[k].itemKey(set)   the same for songs and pad sets
//   batch: { pending(api) -> [{ key, label, detail, undo() }]   what is edited and not sent (a short list, each undone
//            alone), send(api) -> Promise<lines | null> (the one guided send of everything), refresh(api) -> Promise
//            (read the whole memory from the unit again), age(api) -> { text, title } | null (how old the editor's copy
//            is), empty(api) -> text | null (no copy yet: what Get all does), sendLabel, refreshLabel, note }
//   g.emit('groove-batch') when the pending list changed (an edit kept), g.emit('groove-batch', { reload: true }) when
//   the copy itself changed (read, restored, undone, sent): the pages show their slot from the copy again.
//
// Data that opens by itself (opt-in; the SEQTRAK): the pages read what they show without Get, and keep it:
//   patterns.autoRead, songs.autoRead: the tag of the jobs that read (startTransfer)   a slot that `open` does not have is read as the page opens or the slot is
//            chosen: read(api, bank, i, { auto: true }) (songs: read(api, i, { auto: true })). It waits for the ports and
//            for a job that runs; edits not sent stay. An error with `hint` is only a line beside Get (e.g. the unit plays,
//            and the read would stop it); the slot is then not tried again by itself
//   patterns.current(api) -> bank | { bank, index } | null, songs.current(api) -> i | null (Promises)   what is open on the unit: shown first
//   patterns.autoKey(bank, i)                      the read of a slot, when it is not of its whole bank (each pattern is read alone: groove/keep.js)
//   patterns.unread(api, bank, i), songs.unread(api, i) -> true: nothing was read yet, though `open` shows something (an empty pattern)
//   patterns.partLength: { get(pattern, part key) -> ticks, set(pattern, part key, ticks) -> pattern, options, words(ticks) }   parts with a length of
//            their own: a shorter part repeats at its length (the editor's playback, the MIDI file), its views show its own steps
//   patterns.watch(g, cb) -> off, songs.watch      cb() when the unit opened something else: `current` is asked again
//   patterns.age(api, bank, i) -> { text, title } | null, songs.age(api, i)   when the shown data was read; Get is then "Read
//            again"
//   live: { solo(part key | null, ctx) -> messages, mute(part key, on, ctx) -> messages, take(raw) -> { solo } | { part, on } |
//            null, title }   the unit's own Solo and Mute (no solo: it mutes the others): S and M then work at once while the unit plays too. Mutes are
//            then of the page, not an edit of the pattern
//
// The editor plays a pattern itself (opt-in, groove/player.js; a unit whose parts receive notes):
//   preview: { label, unitLabel, labelTitle, unitTitle, note (each a text or ({ song }) -> text: the transport's two
//              choices in the device's words, their tooltips; song: on the Song page),
//              prepare(api, pattern, { current }) -> Promise (the unit made ready: its sound set
//              as the pattern's setup, its own sequencer kept still; current() turns false when the user stopped
//              meanwhile: send nothing more; resolve false when nothing was changed, so nothing is put back; Stop waits
//              for a prepare still running before the put-back), finish(api) -> Promise (the unit put back), channel(part)
//              -> 0-15 | null, knob(part, ctl, value, ch) -> messages (a knob event as the unit takes it), beforeNote(part, event,
//              ch) -> messages (sent just before a note: its own settings, on a unit that takes them so), start(part,
//              pattern, ch) -> messages (sent at the top of each pass), setup(part, pattern, ch, prev) -> messages (a
//              song step with another pattern: the part's sound for it; [] when it is the same as prev's), preparing }
//   The transport then offers "Editor plays" (the pattern as edited, its notes, knob motion and tempo, looped or once)
//   beside "Unit plays" (Start / Stop to the unit's own sequencer). With songs.pattern the Song page plays the song
//   the same way: each step's pattern in turn (setup where the pattern changes), at songs.tempo, songs.before first.
//   The position shown starts again when the pattern (or song) loops.
//   preview.warning (opt-in, row 56i): a text or ({ song, played }) -> text: a plain warning shown under the transport
//   while "Editor plays" is chosen (what preparing the unit changes on it for good, e.g. the MC-303's Sync Mode); played:
//   true once the editor has prepared the unit and was stopped in this session (the words after Stop).
//   preview.putBackWords: { done(elapsed, ms) ... } the put-back job's words after the editor played (over putBack's).
//
// Putting the unit back as a job of the device (opt-in, row 56c):
//   preview.putBack(api, { song }) -> (io) => Promise   used at Stop instead of finish: the put-back runs as a background
//                                                 job of the device (dumpjob.js startTransfer, exclusive: false): it goes
//                                                 on when the page changes, shows its progress in the status line and on
//                                                 the Branch Library page, ends with a toast, leaving the device asks
//                                                 first (shell/app.js, job.leave); requests are refused meanwhile
//                                                 (client.hold) and a new Play or groove read waits for it. io:
//                                                 dumpjob.js (send(bytes, at) with Web MIDI timestamps, wait, until,
//                                                 progress). { song }: true after a song (its `before` ran).
//   putBack: { title, hold, leave, done(elapsed, ms), stopped }   the job's words (the job's title, why a request is
//                                                 refused, the leave question, the toast at the end, the toast when it
//                                                 was stopped); an afterRead that returns a function runs the same way
//
// Named drum kits (opt-in, row 56e; groove/kits.js documents def.groove.drumKits): a kit attached to a user pattern or a
// song (the "Kit" list beside the pattern or song picker) goes with it: the pattern the editor plays carries it as
// pattern.drumKit ({ id, name, bytes }, for preview.prepare and preview.setup), a song's kit is carried by each of its
// steps' patterns (else each step's pattern keeps its own, from songs.pattern), it is sent when the pattern or song is
// chosen or the unit is started from the editor (grooveTransport's beforeStart), and MIDI files start with it.
//
// Recording and step input (opt-in, row 66; groove-record.js, GROOVEBOX_CONTROLS.md "Recording and step input"):
//   record: { live: true | { ctl(part, bytes, ctx) -> { ctl, value, note? } | null, sources: ['inputs', 'unit'], note },
//             trRec: true | { accent: { ctl, label, levels: [[value, label]] } }, tracker: true | { stepEntry: false } }
//            live: the record bar under the transport (count-in, click, quantize, Overdub / Replace, loop passes,
//            notes and controller moves from the MIDI inputs of Settings and the unit's MIDI out); trRec: the TR-REC
//            view for rhythm parts; tracker: the Tracker view with step entry from a MIDI input
//   motion.controls may be (pattern, part) -> controls (the lanes a part's own events use); motion.perStep: a unit whose
//            motion is a value per step (the TR-8S): the lanes show each step's own value and keep repeats
//   ctlLabel(ctl, event) -> text, ctlRange(ctl) -> { min, max }   the event list's words and range for a controller
//            event that no motion control names (the K2000's CCs, 'bend', 'press', 'prog')
//   patterns.embedded: true   the Pattern page inside a device's own page (the K2000's Songs: no title, picker, Get /
//            Send / New or MIDI file buttons); patterns.window: { bars }: a long pattern edited a few bars at a time
//   transport.unit: false   only the editor plays (no "Plays" choice): a unit without a sequencer of its own

import { h, clear, toast, dialog, downloadBlob, pickFiles, safeFileName, shortNote } from '../../../core/ui/dom.js';
import { transportBar } from '../../../core/ui/transport.js';
import { icon } from '../../../core/ui/icons.js';
import { sendOut, asList } from '../objects.js';
import { formDialog, confirmDialog } from '../../../core/ui/dom.js';
import { patternMessages, songMessages, createPlayer } from '../groove/player.js';
import { startTransfer } from '../dumpjob.js';

/**
 * Reads by itself what a groove page shows (autoRead, see the header). opts: name (where the unit's place is kept), current() -> Promise<place |
 * null>, tag (of the jobs of read(): such a job ends when its slot is not wanted any more), watch(cb) -> off, onUnit(place) (the unit has another place open than at the last look), want() -> a key of what is missing, or null, read()
 * -> Promise, onError(err). Returns { kick() (look again: another slot), forget() (try a failed one again), busy, destroy() }.
 */
export function autoReader(g, { name, tag, current = null, watch = null, onUnit = null, want, read, onError }) {
  const st = (g.grooveState ??= {}), at = (st.unitAt ??= {});
  let gone = false, busy = null, look = !!current, failed = null, mine = null;
  st.autoPages = (st.autoPages ?? 0) + 1;
  async function kick() {
    if (gone) return;
    const key = want();
    if (busy) { if (busy !== key && key !== null) mine?.stop?.(); return; } // (another slot: the read of the last one ends)
    if (!g.connected || g.can?.('sysex') === false || g.job || (!look && (key === null || key === failed))) return;
    busy = key ?? 'look'; mine = null;
    try {
      if (look) {
        look = false;
        const now = await current().catch(() => null);
        if (!gone && now !== null && now !== undefined && JSON.stringify(now) !== at[name]) { at[name] = JSON.stringify(now); onUnit(now); }
      } else await read();
    } catch (err) { if (!gone && want() === key && (!g.job || g.job === mine)) { failed = key; onError(err); } } // (a job that came between: again after it)
    finally { busy = null; mine = null; }
    kick();
  }
  const offs = [g.on?.('job', (j) => { if (j) { if (busy && j.tag === tag) mine = j; } else kick(); }), g.transport?.on?.('connection', () => kick()), watch?.(() => { look = !!current; kick(); })];
  return {
    kick, forget() { failed = null; }, get busy() { return !!busy; },
    destroy() {
      gone = true; st.autoPages--;
      for (const off of offs) off?.();
      // (another page of the device may need the unit: a read that no groove page waits for ends)
      const j = mine; if (j) setTimeout(() => { if (!st.autoPages && g.job === j) j.stop?.(); }, 300);
    },
  };
}

/** def.groove.live: the unit's own Solo and Mute as the Pattern page has them while the unit plays, and off while the editor plays. */
export function liveSync(g, def) {
  const live = def.groove.live, ps = g.grooveState?.pattern;
  if (!live || !ps || !g.connected) return;
  const told = (g.grooveState.told ??= { solo: null, mutes: new Set() }), unit = !def.groove.preview || g.grooveState.preview?.on === false; // (no preview: only the unit plays)
  const solo = unit ? ps.solo ?? null : null, mutes = unit ? new Set(ps.mutes ?? []) : new Set();
  if (solo !== null && !live.solo) for (const p of ps.pattern?.parts ?? []) { if (p.key === solo) mutes.delete(p.key); else mutes.add(p.key); } // (no Solo message: the others are muted)
  if (solo !== told.solo) { told.solo = solo; if (live.solo) sendOut(g, live.solo(solo, g.ctx)); }
  for (const k of new Set([...told.mutes, ...mutes])) if (told.mutes.has(k) !== mutes.has(k)) sendOut(g, live.mute(k, mutes.has(k), g.ctx));
  told.mutes = new Set(mutes);
}

/** The tag of a groove put-back job (g.job.tag). */
export const PUT_BACK = 'groove-putback';

/** The end of the device's job (job.finished, else its 'job' event with null). */
const jobOver = (g) => g.job?.finished ?? new Promise((resolve) => { const off = g.on('job', (j) => { if (!j) { off?.(); resolve(); } }); });

/** Wait while the device runs a groove put-back job (another job: nothing to wait for here). */
export async function grooveIdle(g) {
  while (g.job?.tag === PUT_BACK) await jobOver(g);
}

/**
 * Run `run(io, api)` as a put-back job of the device (see the header; def.groove.putBack gives its words, `words` any
 * of them for this job). A job already running is waited for first. Resolves when it is over.
 */
export async function grooveJob(g, def, run, words = null) {
  while (g.job) await jobOver(g);
  if (g.destroyed) return null;
  const pb = { ...(def.groove.putBack ?? {}), ...(words ?? {}) };
  const model = g.entry?.model ?? 'unit';
  const api = grooveApi(g, def);
  return startTransfer(g, {
    title: pb.title ?? `Putting the ${model} back`, exclusive: false, tag: PUT_BACK,
    hold: pb.hold ?? `The ${model} is being put back after the editor played: try again when it is done.`,
    leave: pb.leave ?? `The ${model} is being put back after the editor played. Leaving now stops that: the ${model} may keep the settings the editor played with.`,
    done: pb.done ?? ((t) => `${model} put back (${t}).`),
    stopped: pb.stopped ?? `The ${model} was not fully put back.`,
    run: (io) => run(io, api),
  });
}

/** The api handed to def.groove callbacks (like objects.js objectApi). */
export function grooveApi(g, def) {
  return {
    g, def,
    get ctx() { return g.ctx; },
    client: g.client,
    send: (out, key) => sendOut(g, out, key),
    toast, form: formDialog, confirm: confirmDialog,
    setBusy: (n, text) => g.setBusy?.(n, text),
    data: (key) => g.objectData[key] || def.objects?.find((o) => o.key === key)?.init?.(),
    setData: (key, data) => g.setObjectData(key, data),
  };
}

/**
 * Run a groove read, then def.groove.afterRead (the device's own clean-up, also after a read that failed half way:
 * the unit may have changed meanwhile), busy line shown meanwhile. A put-back still running is waited for first; an
 * afterRead that returns a function runs as a put-back job (not waited for).
 */
export async function grooveRead(g, def, label, fn) {
  const api = grooveApi(g, def);
  try {
    await grooveIdle(g);
    g.setBusy?.(1, `Reading ${label}`);
    return await fn(api);
  } finally {
    await afterRead(g, def, api);
    g.setBusy?.(0);
  }
}

/** def.groove.afterRead: awaited when it returns a Promise, a put-back job (not waited for) when a function. */
async function afterRead(g, def, api) {
  try {
    const after = def.groove.afterRead?.(api);
    if (typeof after === 'function') grooveJob(g, def, after).catch((err) => g.error?.(err, 'Putting the sound settings back'));
    else if (after) { g.setBusy?.(1, 'Putting the sound settings back'); await after; }
  } catch (err) { g.error?.(err, 'Putting the sound settings back'); }
}

/** Play a note on a part (def.groove.audition, else note on, then off after `ms`). */
export function audition(g, def, part, note, vel = 100, ms = 220) {
  if (!g.connected || note == null) return;
  const own = def.groove.audition?.(part, note, vel, g.ctx);
  if (own) { sendOut(g, own); return; }
  const ch = (part?.channel ?? 0) & 15;
  sendOut(g, [0x90 | ch, note & 127, Math.max(1, Math.min(127, vel))]);
  setTimeout(() => sendOut(g, [0x80 | ch, note & 127, 0]), ms);
}

/** The information mark beside the control it explains (its text is the tooltip), or null without a text. */
export const infoMark = (text) => (text ? h('span.info-mark', { title: text, role: 'img', 'aria-label': text, tabindex: 0 }, icon('circle-info')) : null);

/**
 * The transport bar of a groove page (def.groove.transport), or null. el.notes: the lines that belong to it (unitNote,
 * the warning), for the page to place under its first row. local: groovePreview(...).local (the editor
 * plays the pattern itself); loopBeats() / barBeats(): quarter notes in the pattern (or song) and in one of its bars,
 * for the position shown (it starts again when the pattern loops). transport.unitNote: a plain line shown while the
 * unit plays (what to set on the unit so it follows Start / Stop); local.warning() (groovePreview's, from
 * preview.warning): a warning shown while the editor plays. beforeStart(): run as the unit is started from the
 * editor, before Start goes (e.g. the pattern's named kit sent, row 56e); false: not started. onHalt(): Stop was pressed (or the editor's
 * playback ended): a recording ends there (groove-record.js). record: the Rec button (transport.js). transport.unit: false: only the editor plays (no "Unit
 * plays" choice; the K2000's songs).
 */
export function grooveTransport(g, def, { tempo, onTempo, onPos, local = null, loopBeats = null, barBeats = null, beforeStart = null, onHalt = null, record = null } = {}) {
  const t = def.groove.transport;
  if (!t) return null;
  const st = (g.grooveState ??= {});
  const why = () => (!g.connected ? 'Connect the unit first' : g.cannot?.(t.needs) || null);
  const unitNote = t.unitNote ? shortNote(t.unitNote, 'small.groove-unit-note') : null;
  const own = local;
  // local.warning (preview.warning, row 56i): a plain warning while "Editor plays" is chosen; its words change once the
  // editor has prepared the unit and was stopped (the 'groove-preview' event, from any page of the device)
  const warnBox = own?.warning ? h('div.groove-unit-note') : null;
  let editorOn = !!own?.on;
  const showNote = (editorPlays) => {
    editorOn = !!editorPlays;
    if (unitNote) unitNote.hidden = !!editorPlays;
    if (warnBox) warnBox.hidden = !editorPlays || !warnBox.firstChild;
  };
  const showWarning = () => {
    if (!warnBox) return;
    clear(warnBox);
    const text = own.warning();
    if (text) warnBox.append(h('div.notice.warn.small', text));
    showNote(editorOn);
  };
  showWarning();
  const offPreview = warnBox ? g.on?.('groove-preview', showWarning) : null;
  if (own) local = { ...own, onSource: (on) => { own.onSource?.(on); showNote(on); } };
  // the unit started from here: transport.ready first (what the unit needs before Start), then beforeStart (a kit), then
  // Start; an error stops it there (nothing more is sent) and is shown
  const ready = t.ready || beforeStart ? async (kind) => {
    try {
      if (t.ready && (await t.ready(grooveApi(g, def), kind)) === false) return false;
      if (kind === 'start' && beforeStart && (await beforeStart()) === false) return false;
      return true;
    } catch (err) { g.error?.(err, 'Start'); return false; }
  } : null;
  // transport.port (opt-in): (g) -> a MIDI output of the unit's own (a Web MIDI MIDIOutput) that takes Start / Stop /
  // Continue and the clock when the connected port does not (the TR-8S: its plain "TR-8S" port, the connection being
  // TR-8S CTRL); null: they go on the connection as usual
  const realtime = (out) => {
    const list = asList(out);
    if (!list.length) return;
    const port = g.connected ? t.port?.(g) : null;
    if (port) for (const b of list) port.send(Uint8Array.from(b));
    else sendOut(g, list);
  };
  const bar = transportBar({
    tempo: tempo ?? st.tempo ?? 120, min: t.tempo?.min, max: t.tempo?.max, step: t.tempo?.step,
    onTempo: (v) => { st.tempo = v; onTempo?.(v); },
    start: () => realtime(t.start?.(g.ctx)),
    stop: () => realtime(t.stop?.(g.ctx)), cont: t.cont ? () => realtime(t.cont(g.ctx)) : null,
    // at: when a clock is due (a Web MIDI timestamp; the port then sends it on time)
    send: (b, at) => { if (!g.connected) return; const port = t.port?.(g); if (port) port.send(Uint8Array.from(b), at); else g.client.sendNow(Uint8Array.from(b)); },
    clock: t.clock || 'none', clockOn: !!st.clock, onClock: (on) => { st.clock = on; }, clockNote: t.clockNote, clockLabel: t.clockLabel,
    onPos, disabled: why(), local, loopBeats, barBeats, ready, onHalt, unit: t.unit, record,
  });
  showNote(bar.editorPlays());
  // the page may be drawn before the ports open (the editor opened on a groove page): Play follows the connection
  const offConn = g.transport?.on?.('connection', () => bar.setDisabled?.(why()));
  const el = h('div.groove-transport', h('div.row', bar, infoMark(t.note)));
  el.notes = h('div.groove-notes', unitNote, warnBox);
  el.destroy = () => { offConn?.(); offPreview?.(); bar.destroy(); }; el.stop = bar.stop; el.setTempo = bar.setTempo; el.bar = bar;
  return el;
}

/** Show a report (lines) after a MIDI file in or out; nothing when empty. */
export function showReport(title, lines) {
  if (!lines?.length) return;
  dialog(title, h('ul.small', lines.map((l) => h('li', l))));
}

/** Save bytes as a file. */
export const saveFile = (bytes, name, type = 'audio/midi') => downloadBlob(bytes, safeFileName(name.replace(/\.[^.]+$/, '')) + (name.match(/\.[^.]+$/)?.[0] ?? ''), type);

/** Pick one file and read it as bytes, or null. */
export async function openFile(accept) {
  const [f] = await pickFiles(accept);
  return f ? { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : null;
}

/** A small select of [value, label] pairs. */
export function choice(options, value, onChange, attrs = {}) {
  const s = h('select', { ...attrs, onchange: () => onChange(Number.isNaN(Number(s.value)) ? s.value : Number(s.value)) }, options.map(([v, l]) => h('option', { value: v }, l)));
  s.value = String(value);
  return s;
}

// ------------------------------------------------------------------ the editor plays a pattern (def.groove.preview)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The editor's own playback (def.groove.preview) of the pattern `getPattern()`, or with `song` of a song:
 * song() -> Promise<{ steps: [{ pattern, repeats, key }], tempo, before(api) -> Promise } | null> (its patterns in
 * order; key tells two steps of one pattern from two patterns; before: what the unit needs for the song once it is
 * prepared, e.g. its effects). Returns { local (the transport's local options), update(pattern) (an edit while it
 * plays: from the next pass; { now: true }: at once, for Solo and Mute), reload() (a song built again: from the next pass), setTempo(bpm), stop(), step() ->
 * { step, repeat } | null (the song step that plays now), length() -> quarter notes of what plays, or null, clock() ->
 * the player (tickAt / timeOf: recording places notes by it) }, or null. local.start(kind, { delay }): delay = ms before
 * the first tick (a count-in).
 */
export function groovePreview(g, def, getPattern, { song = null } = {}) {
  const pv = def.groove.preview;
  if (!pv) return null;
  const st = (g.grooveState ??= {});
  const ps = (st.preview ??= { on: true, loop: true });
  const api = grooveApi(g, def);
  let player = null, busy = false, prepared = false, run = 0, now = null; // now: what plays (load())
  let playedSong = false; // a song's `before` ran (handed to putBack / finish)
  let starting = null; // the Play in progress (a Promise): Stop waits for it, so the unit's switch back comes after
  // its switch in (the MC-303's MODE SET 00 waits in the client's queue behind reads; its put-back is sent at once)
  const channel = (part) => (pv.channel ? pv.channel(part) : part.channel ?? null);
  // the device's words for the transport's choices: a text, or ({ song }) -> text
  const words = (x) => (typeof x === 'function' ? x({ song: !!song }) : x);
  const opts = () => ({
    channel, loop: ps.loop,
    knob: pv.knob ? (part, ctl, value, ch, e) => pv.knob(part, ctl, value, ch, e) : null,
    start: pv.start ? (part, pat) => pv.start(part, pat, channel(part)) : null,
    beforeNote: pv.beforeNote ? (part, e, ch) => pv.beforeNote(part, e, ch) : null,
    setup: pv.setup ? (part, pat, ch, prev) => pv.setup(part, pat, ch, prev) : null,
  });
  // parts shorter than the pattern (patterns.partLength) repeat at their own length and run on through the passes
  const own = def.groove.patterns?.partLength ?? null;
  const build = (p) => {
    const o = { ...opts(), lengthOf: own ? (part) => own.get(p, part.key) : null };
    return own && p.parts.some((x) => p.length % own.get(p, x.key)) ? (pass) => patternMessages(p, { ...o, pass }) : patternMessages(p, o);
  };
  /** What plays: { first (the pattern the unit is prepared with), events, length, ppq, tempo, marks, before }. */
  async function load() {
    if (song) {
      const sg = await song();
      if (!sg?.steps?.length) { toast('The song has no steps to play.', 'warn'); return null; }
      const m = songMessages(sg.steps, opts());
      return { first: sg.steps[0].pattern, ...m, tempo: sg.tempo ?? sg.steps[0].pattern.tempo ?? 120, before: sg.before ?? null };
    }
    const p = getPattern();
    return p ? { first: p, events: build(p), length: p.length, ppq: p.ppq, tempo: p.tempo, marks: null } : null;
  }
  const sendAt = (b, at) => { if (!g.connected) return; const bytes = Uint8Array.from(b); if (g.client.sendAt) g.client.sendAt(bytes, at); else g.client.sendNow(bytes); };
  /** Play (opts.delay: ms before the first tick, e.g. a recording's count-in: groove-record.js). */
  async function start(kind = 'start', { delay } = {}) {
    if (busy || player?.playing) return;
    const mine = ++run;
    busy = true;
    let started;
    const mark = new Promise((r) => { started = r; });
    starting = mark;
    try {
      // the unit still being put back (an earlier Stop, a read): Play waits for it; another job (a dump): not now
      if (g.job && g.job.tag !== PUT_BACK) { toast(`${g.job.title} is running: play when it is done.`, 'warn', 5000); return; }
      await grooveIdle(g);
      if (mine !== run) return;
      if (song) g.setBusy?.(1, 'Collecting the song\'s patterns');
      // a song's patterns may be read from the unit (its afterRead puts it back when the song does not play)
      let what = null;
      try { what = await load(); } finally { if (song && !prepared && (!what || mine !== run)) await afterRead(g, def, api); }
      if (!what || mine !== run) return;
      if (!prepared) {
        g.setBusy?.(1, pv.preparing ?? 'Preparing the unit to play the pattern');
        prepared = true;
        // current(): false once stopped (or played again) meanwhile; prepare returns false when it changed nothing
        if ((await pv.prepare?.(api, what.first, { current: () => mine === run })) === false) prepared = false;
      }
      if (mine !== run) return; // stopped while it was being prepared
      if (what.before) { await what.before(api); playedSong = true; }
      if (mine !== run) return; // stopped while it was being prepared
      now = what;
      player ??= createPlayer({ send: sendAt });
      player.play(what.events, { ppq: what.ppq, length: what.length, tempo: what.tempo, loop: ps.loop, ...(delay != null ? { delay } : {}) });
    } catch (err) { g.error?.(err, 'Play'); throw err; } finally { busy = false; g.setBusy?.(0); started(); if (starting === mark) starting = null; }
  }
  async function stop() {
    run++;
    player?.stop();
    now = null;
    // a Play still preparing the unit ends first (it sends nothing more): its switch in, then the put-back
    if (starting) await starting;
    if (!prepared) return;
    prepared = false;
    const played = { song: playedSong };
    playedSong = false;
    // the unit was prepared: preview.warning's words after Stop from now on (row 56i)
    if (!ps.played) { ps.played = true; g.emit?.('groove-preview', { played: true }); }
    // putBack (opt-in): a job of the device, which goes on when the page changes (see the header)
    if (pv.putBack) {
      try { await grooveJob(g, def, pv.putBack(api, played), pv.putBackWords ?? null); } catch (err) { g.error?.(err, 'Stop'); }
      return;
    }
    busy = true;
    try {
      g.setBusy?.(1, 'Putting the unit back');
      await sleep(150); // what was sent ahead has played
      await pv.finish?.(api, played);
    } catch (err) { g.error?.(err, 'Stop'); } finally { busy = false; g.setBusy?.(0); }
  }
  async function reload() {
    if (!player?.playing) return;
    const what = await load();
    if (what && player?.playing) { now = { ...now, ...what }; player.update(what.events, what.length); }
  }
  return {
    local: {
      label: words(pv.label) ?? 'Editor plays', unitLabel: words(pv.unitLabel) ?? 'Unit plays', title: words(pv.note), get on() { return ps.on; }, loop: ps.loop,
      labelTitle: words(pv.labelTitle), unitTitle: words(pv.unitTitle),
      warning: pv.warning ? () => (typeof pv.warning === 'function' ? pv.warning({ song: !!song, played: !!ps.played }) : pv.warning) : null,
      onSource: (on) => { ps.on = on; liveSync(g, def); },
      onLoop: (v) => { ps.loop = v; player?.setLoop(v); if (song) reload().catch(() => {}); else { const p = getPattern(); if (p) player?.update(build(p), p.length); } },
      start, stop, beat: () => player?.pos() ?? null, busy: () => busy,
    },
    update: (p, { now: atOnce = false } = {}) => { if (player?.playing && !song) { player[atOnce ? 'swap' : 'update'](build(p), p.length); now = { ...now, length: p.length }; } },
    reload,
    setTempo: (bpm) => player?.setTempo(bpm),
    stop,
    /** The song step playing now: { step, repeat } (from the marks), or null. */
    step() {
      const b = player?.pos();
      if (b == null || !now?.marks?.length) return null;
      const t = b * now.ppq;
      let m = now.marks[0];
      for (const x of now.marks) { if (x.tick <= t) m = x; else break; }
      return m;
    },
    /** Quarter notes in one pass of what plays (null when nothing plays). */
    length: () => (now ? now.length / now.ppq : null),
    /** The player (its clock: tickAt / timeOf, for recording), or null before the first Play. */
    clock: () => player,
    get playing() { return !!player?.playing || busy; },
  };
}

// ------------------------------------------------------------------ the editor's copy of the memory (def.groove.batch)
/**
 * The bar of a unit whose memory the editor keeps (def.groove.batch): how old the copy is, Get all, the changes not
 * sent (each with Undo) and Send. onChange(): after a refresh, an undo or a send (the page shows the copy again).
 * A batch without send (the TR-8S: Get all only; the page's own Send sends a pattern) shows no changes list and no Send.
 */
export function batchBar(g, def, { onChange } = {}) {
  const B = def.groove.batch, done = B?.local ? 'saved' : 'sent';   // a copy that lives in a file is saved, not sent
  const el = h('div.groove-batch.row');
  if (!B) { el.destroy = () => {}; el.refresh = () => {}; return el; }
  const api = () => grooveApi(g, def);
  async function getAll() {
    const pending = B.pending?.(api()) ?? [];
    if (pending.length && !(await confirmDialog('Get all', `Read the whole memory from the ${g.entry?.model ?? 'unit'} again? Your ${pending.length} change${pending.length === 1 ? '' : 's'} not ${done} stay on top of what is read.`, 'Read'))) return;
    try { await B.refresh(api()); g.emit('groove-batch', { reload: true }); onChange?.(); } catch (err) { g.error?.(err, 'Get all'); } finally { g.setBusy?.(0); }
  }
  async function sendAll() {
    try {
      const report = await B.send(api());
      g.emit('groove-batch', { reload: true }); onChange?.();
      if (report?.length) showReport('Send', report);
    } catch (err) { g.error?.(err, 'Send'); } finally { g.setBusy?.(0); }
  }
  function render() {
    clear(el);
    const a = api();
    const age = B.age?.(a);
    const empty = B.empty?.(a);
    const pending = B.pending?.(a) ?? [];
    el.append(
      age ? h('span.small.muted', { title: age.title ?? '' }, age.text) : null,
      empty ? h('span.small.muted', empty) : null,
      h('button.btn.small', { onclick: getAll, disabled: !g.connected && !B.local, title: B.refreshTitle ?? `Read the whole memory from the ${g.entry?.model ?? 'unit'} again` }, icon(B.local ? 'rotate-right' : 'download'), B.refreshLabel ?? 'Get all'),
      !B.send ? null : pending.length
        ? h('details.groove-pending', h('summary.small', `${pending.length} change${pending.length === 1 ? '' : 's'} not ${done}`),
          h('ul.small', pending.map((it) => h('li', h('span', it.label), it.detail ? h('span.muted', ` ${it.detail}`) : null, ' ',
            h('button.btn.small.ghost', { title: 'Undo this change: back to the copy read from the unit', onclick: () => { it.undo(); g.emit('groove-batch', { reload: true }); onChange?.(); } }, 'Undo')))))
        : h('span.small.muted', `No changes to ${B.local ? 'save' : 'send'}`),
      B.send ? h(`button.btn.small${pending.length ? '.primary' : ''}`, { onclick: sendAll, disabled: (!g.connected && !B.local) || !pending.length, title: B.note ?? 'Send every change to the unit (guided)' }, icon(B.local ? 'floppy-disk' : 'paper-plane'), B.sendLabel ?? 'Send…') : null);
  }
  const off = g.on?.('groove-batch', render);
  render();
  el.refresh = render;
  el.destroy = () => off?.();
  return el;
}
