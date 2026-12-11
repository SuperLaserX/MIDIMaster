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

import { h, toast, dialog, downloadBlob, pickFiles, safeFileName } from '../../../core/ui/dom.js';
import { transportBar } from '../../../core/ui/transport.js';
import { sendOut } from '../objects.js';
import { formDialog, confirmDialog } from '../../../core/ui/dom.js';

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

/** The transport bar of a groove page (def.groove.transport), or null. */
export function grooveTransport(g, def, { tempo, onTempo, onPos } = {}) {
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
    onPos, disabled: why(),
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
