// Shared pieces of the groove pages (Pattern, Song, Pads, Mixer: groove/views.js): the api handed to def.groove
// callbacks, the transport bar, auditioning a note, file save / open, the report after a MIDI file in or out.
//
// def.groove (intdocs/GROOVEBOX_CONTROLS.md §5; every part optional):
//   pages: ['pattern', 'song', 'pads', 'mixer']   the pages, in order (default: each page whose part is given)
//   parts: [{ key, label, kind: 'drum' | 'melodic' | 'step', channel }]   the pattern parts (the codec may give others)
//   kits(kit, api) -> kit | Promise<kit>          a rhythm part's note map, from the device: { key, label, map: [{ note,
//                                                 sound, pad, label }] } (drum-pads.js padLabel names the rows)
//   patterns: { label, banks: [[value, label]], count(bank) | n, slotLabel(bank, i), read(api, bank, i) -> pattern,
//               write(api, bank, i, pattern), writable(bank), empty(bank, i) -> pattern, clear(api, bank, i),
//               grids: [[ticks, label]], lengths: [[bars, label]], limits: { grid, length, maxEvents, velocity,
//               range, maxGate }, toSyx(pattern, bank, i, ctx) -> bytes, note(bank) }
//   songs: { count, slotLabel(i), read(api, i) -> song, write(api, i, song), patternChoices(ctx) -> [[value, label]],
//            pattern(api, value) -> pattern | Promise (for the song's length and its MIDI file), repeats: [min, max],
//            columns: [{ key, label, options | min, max }], maxSteps, loop: { options: [[value, label]] }, note }
//   pads: [{ key, label, count, padCount, columns, read(api, set) -> { pads: [{ target, ... }] }, write(api, set, data),
//            targets(ctx, pad) -> [[value, label]], targetLabel, options: [{ key, label, options: [[value, label]] }],
//            play(pad, ctx) -> messages, padLabel(i), setLabel(i), note }]
//   A unit that takes its sequencer data only as one bulk dump (the MC-303) makes each write a guided whole-memory
//   step: the write hands its edit to the device's memory and runs the device's own guided send (roland-mc303.js
//   sendSequencer: warning, backup, the steps at the unit, send, read back).
//   mixer: object key | { object, parts: [part index] }   an object with obj.multi; its columns' roles place them:
//            'patch' / 'channel' / 'level' (a fader) / 'pan' / 'send' / 'keyShift' / 'mute' / 'on'
//   transport: { tempo: { min, max, step }, start(ctx), stop(ctx), cont(ctx) -> messages, clock: 'send' | 'none',
//                clockNote, note, needs }
//   motion: { controls: [{ key, label, min, max, format, cc }] }   knobs a pattern records (lanes under the grid)
//   afterRead(api)                                 run after a pattern / song / pad read (e.g. the MC-303 sends its
//                                                 sound-module state back: reading its sequencer changes its sound)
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
// The editor plays a pattern itself (opt-in, groove/player.js; a unit whose parts receive notes):
//   preview: { label, unitLabel, note, prepare(api, pattern) -> Promise (the unit made ready: its sound set as the
//              pattern's setup, its own sequencer kept still), finish(api) -> Promise (the unit put back), channel(part)
//              -> 0-15 | null, knob(part, ctl, value, ch) -> messages (a knob event as the unit takes it), start(part,
//              pattern, ch) -> messages (sent at the top of each pass), preparing }
//   The transport then offers "Editor plays" (the pattern as edited, its notes, knob motion and tempo, looped or once)
//   beside "Unit plays" (Start / Stop to the unit's own sequencer).

import { h, clear, toast, dialog, downloadBlob, pickFiles, safeFileName } from '../../../core/ui/dom.js';
import { transportBar } from '../../../core/ui/transport.js';
import { sendOut } from '../objects.js';
import { formDialog, confirmDialog } from '../../../core/ui/dom.js';
import { patternMessages, createPlayer } from '../groove/player.js';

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

/** Run a groove read, then def.groove.afterRead (the device's own clean-up), busy line shown meanwhile. */
export async function grooveRead(g, def, label, fn) {
  const api = grooveApi(g, def);
  try {
    g.setBusy?.(1, `Reading ${label}`);
    const out = await fn(api);
    if (def.groove.afterRead) { g.setBusy?.(1, 'Putting the sound settings back'); await def.groove.afterRead(api); }
    return out;
  } finally { g.setBusy?.(0); }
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

/** The transport bar of a groove page (def.groove.transport), or null. local: groovePreview(...).local (the editor
 *  plays the pattern itself). */
export function grooveTransport(g, def, { tempo, onTempo, onPos, local = null } = {}) {
  const t = def.groove.transport;
  if (!t) return null;
  const st = (g.grooveState ??= {});
  const why = () => (!g.connected ? 'Connect the unit first' : g.cannot?.(t.needs) || null);
  const bar = transportBar({
    tempo: tempo ?? st.tempo ?? 120, min: t.tempo?.min, max: t.tempo?.max, step: t.tempo?.step,
    onTempo: (v) => { st.tempo = v; onTempo?.(v); },
    start: () => sendOut(g, t.start?.(g.ctx)), stop: () => sendOut(g, t.stop?.(g.ctx)), cont: t.cont ? () => sendOut(g, t.cont(g.ctx)) : null,
    send: (b) => g.connected && g.client.sendNow(Uint8Array.from(b)),
    clock: t.clock || 'none', clockOn: !!st.clock, onClock: (on) => { st.clock = on; }, clockNote: t.clockNote,
    onPos, disabled: why(), local,
  });
  const el = h('div.groove-transport', bar, t.note ? h('span.small.muted', { title: t.note }, 'ⓘ') : null);
  el.destroy = bar.destroy; el.stop = bar.stop; el.setTempo = bar.setTempo; el.bar = bar;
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
 * The editor's own playback of the pattern `getPattern()` (def.groove.preview): { local (the transport's local
 * options), update(pattern) (an edit while it plays: from the next pass), setTempo(bpm), stop() }, or null.
 */
export function groovePreview(g, def, getPattern) {
  const pv = def.groove.preview;
  if (!pv) return null;
  const st = (g.grooveState ??= {});
  const ps = (st.preview ??= { on: true, loop: true });
  const api = grooveApi(g, def);
  let player = null, busy = false, prepared = false, run = 0;
  const channel = (part) => (pv.channel ? pv.channel(part) : part.channel ?? null);
  const build = (p) => patternMessages(p, {
    channel, loop: ps.loop,
    knob: pv.knob ? (part, ctl, value, ch) => pv.knob(part, ctl, value, ch) : null,
    start: pv.start ? (part, pat) => pv.start(part, pat, channel(part)) : null,
  });
  const sendAt = (b, at) => { if (!g.connected) return; const bytes = Uint8Array.from(b); if (g.client.sendAt) g.client.sendAt(bytes, at); else g.client.sendNow(bytes); };
  async function start() {
    if (busy || player?.playing) return;
    const mine = ++run;
    busy = true;
    try {
      const p = getPattern();
      if (!p) return;
      if (!prepared) {
        g.setBusy?.(1, pv.preparing ?? 'Preparing the unit to play the pattern');
        prepared = true;
        await pv.prepare?.(api, p);
      }
      if (mine !== run) return; // stopped while it was being prepared
      player ??= createPlayer({ send: sendAt });
      player.play(build(p), { ppq: p.ppq, length: p.length, tempo: p.tempo, loop: ps.loop });
    } catch (err) { g.error?.(err, 'Play'); throw err; } finally { busy = false; g.setBusy?.(0); }
  }
  async function stop() {
    run++;
    player?.stop();
    if (!prepared) return;
    prepared = false;
    busy = true;
    try {
      g.setBusy?.(1, 'Putting the unit back');
      await sleep(150); // what was sent ahead has played
      await pv.finish?.(api);
    } catch (err) { g.error?.(err, 'Stop'); } finally { busy = false; g.setBusy?.(0); }
  }
  return {
    local: {
      label: pv.label ?? 'Editor plays', unitLabel: pv.unitLabel ?? 'Unit plays', title: pv.note, on: ps.on, loop: ps.loop,
      onSource: (on) => { ps.on = on; }, onLoop: (v) => { ps.loop = v; player?.setLoop(v); const p = getPattern(); if (p) player?.update(build(p)); },
      start, stop, beat: () => player?.beat() ?? null, busy: () => busy,
    },
    update: (p) => { if (player?.playing) player.update(build(p)); },
    setTempo: (bpm) => player?.setTempo(bpm),
    stop,
    get playing() { return !!player?.playing || busy; },
  };
}

// ------------------------------------------------------------------ the editor's copy of the memory (def.groove.batch)
/**
 * The bar of a unit whose memory the editor keeps (def.groove.batch): how old the copy is, Get all, the changes not
 * sent (each with Undo) and Send. onChange(): after a refresh, an undo or a send (the page shows the copy again).
 */
export function batchBar(g, def, { onChange } = {}) {
  const B = def.groove.batch;
  const el = h('div.groove-batch.row');
  if (!B) { el.destroy = () => {}; el.refresh = () => {}; return el; }
  const api = () => grooveApi(g, def);
  async function getAll() {
    const pending = B.pending(api());
    if (pending.length && !(await confirmDialog('Get all', `Read the whole memory from the ${g.entry?.model ?? 'unit'} again? Your ${pending.length} change${pending.length === 1 ? '' : 's'} not sent stay on top of what is read.`, 'Read'))) return;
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
    const pending = B.pending(a);
    el.append(
      age ? h('span.small.muted', { title: age.title ?? '' }, age.text) : null,
      empty ? h('span.small.muted', empty) : null,
      h('button.btn.small', { onclick: getAll, disabled: !g.connected, title: B.refreshTitle ?? `Read the whole memory from the ${g.entry?.model ?? 'unit'} again` }, B.refreshLabel ?? 'Get all'),
      pending.length
        ? h('details.groove-pending', h('summary.small', `${pending.length} change${pending.length === 1 ? '' : 's'} not sent`),
          h('ul.small', pending.map((it) => h('li', h('span', it.label), it.detail ? h('span.muted', ` ${it.detail}`) : null, ' ',
            h('button.btn.small.ghost', { title: 'Undo this change: back to the copy read from the unit', onclick: () => { it.undo(); g.emit('groove-batch', { reload: true }); onChange?.(); } }, 'Undo')))))
        : h('span.small.muted', 'No changes to send'),
      h(`button.btn.small${pending.length ? '.primary' : ''}`, { onclick: sendAll, disabled: !g.connected || !pending.length, title: B.note ?? 'Send every change to the unit (guided)' }, B.sendLabel ?? 'Send…'));
  }
  const off = g.on?.('groove-batch', render);
  render();
  el.refresh = render;
  el.destroy = () => off?.();
  return el;
}
