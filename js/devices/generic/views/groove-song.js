// Song page (intdocs/GROOVEBOX_CONTROLS.md 4.8): the song picker, Get / Send, its steps (a pattern and its repeats,
// plus the device's own columns), its length in bars and time, and "MIDI file ⇩" (the song flattened into one file).
// def.groove.songs: groove-common.js. A unit whose memory the editor keeps (songs.open / keep, def.groove.batch): a song
// opens from the editor's copy and edits are kept there; one Send sends every change. With def.groove.preview the editor
// plays the song itself ("Editor plays": each step's pattern in turn through the unit's sound module, at the song's
// tempo), the step that plays lit in the list and named beside the position. With def.groove.drumKits (groove/kits.js)
// a song can have a named kit attached ("Kit"): every step plays with it (else each step's pattern with its own), it is
// sent when the song is chosen or the unit started from here, and the song's MIDI file starts with it.

import { h, clear, toast, confirmDialog } from '../../../core/ui/dom.js';
import { songList } from '../../../core/ui/songlist.js';
import * as M from '../groove/model.js';
import { grooveApi, grooveRead, grooveTransport, showReport, saveFile, choice, batchBar, groovePreview, infoMark, autoReader } from './groove-common.js';
import { icon } from '../../../core/ui/icons.js';
import { modelUndo } from '../groove/undo.js';
import { kitSelect, kitFor, kitFileMessages } from '../groove/kits.js';

/** A song's length: { bars, seconds } from its steps' patterns (getPattern(value) -> pattern | null). */
export function songLength(song, getPattern) {
  let bars = 0, seconds = 0;
  for (const s of song.steps ?? []) {
    const p = getPattern(s.pattern);
    if (!p) continue;
    const n = Math.max(1, s.repeats ?? 1);
    const b = p.length / M.barTicks(p);
    bars += b * n;
    seconds += (p.length / p.ppq) * (60 / (s.tempo ?? p.tempo ?? 120)) * n;
  }
  return { bars, seconds };
}

export function view(root, g, def) {
  const S = def.groove.songs;
  const st = (g.grooveState ??= {});
  const ss = (st.song ??= { index: 0, song: null, dirty: false, patterns: new Map() });
  const head = h('div.groove-head', h('h1', S.label || 'Song'));
  const lists = h('div.groove-lists'), acts = h('div.groove-acts'), transportEl = h('div.groove-tr'), notesEl = h('div');
  const body = h('div');
  const bar = def.groove.batch ? batchBar(g, def) : null;
  if (bar) head.append(bar);
  root.append(head, h('div.groove-bar', lists, transportEl, acts), notesEl, body);
  const api = () => grooveApi(g, def);
  const slotLabel = (i) => S.slotLabel?.(i) ?? `Song ${i + 1}`;
  const empty = () => ({ name: '', loop: 0, steps: [] });
  // the song as the editor holds it (songs.open), else empty until Get
  const fresh = () => (S.open ? S.open(api(), ss.index) : null) ?? empty();
  const pendingHere = () => (def.groove.batch && S.itemKey ? def.groove.batch.pending(api()).some((it) => it.key === S.itemKey(ss.index)) : ss.dirty);
  // undo and redo of the song shown (groove/undo.js)
  const U = modelUndo({
    keep: ss, id: () => ss.index, same: (a, b) => JSON.stringify(a) === JSON.stringify(b), get: () => ss.song, size: (s) => s?.steps?.length ?? 0,
    put: (s) => { hold(s); render(); preview?.reload().catch(() => {}); },
  });
  /** Another song in the slot: kept in the editor's copy (songs.keep), else marked not sent (ss.sent: as read or sent). */
  function hold(song) {
    ss.song = song;
    if (S.keep) { S.keep(api(), ss.index, song); ss.dirty = false; g.emit('groove-batch'); } else ss.dirty = song !== ss.sent;
  }
  /** An edit. */
  function changed(song) { U.mark(U.turn()); hold(song); U.done(song); }
  /** The song of the slot opened, or read again. */
  function opened(song) { ss.song = ss.sent = song; ss.dirty = false; U.open(song); }
  if (S.open) ss.song = ss.sent = fresh();
  ss.song ??= empty();
  if (!ss.dirty) ss.sent = ss.song;
  U.open(ss.song);
  let tr = null, list = null;
  const stepEl = h('span.tr-step');
  // the named kit attached to the song (def.groove.drumKits): { id, name, bytes } or null
  const K = def.groove.drumKits ?? null;
  const kitKey = () => (K ? S.itemKey?.(ss.index) ?? null : null);
  ss.kit ??= null;
  let kitLoad = Promise.resolve();
  /** Find the song's kit; chosen: the user picked the song, so its kit goes to the unit. */
  function loadKit(chosen = false) {
    const key = kitKey();
    kitLoad = (key == null ? Promise.resolve(null) : kitFor(g, key)).then(async (k) => {
      if (kitKey() !== key) return;
      ss.kit = k ? { id: k.id, name: k.name, bytes: k.bytes } : null;
      if (chosen && ss.kit && g.connected && !preview?.playing) toast((await K.apply(api(), ss.kit.bytes, { map: null, why: 'select' })) || `${ss.kit.name} sent`, 'good', 2500);
    }).catch((err) => g.error?.(err, 'Kit'));
    return kitLoad;
  }

  // the editor plays the song (def.groove.preview): its steps' patterns, read again each time Play is pressed (an
  // edit on the Pattern page is heard); a step whose pattern cannot be had is left out and said so
  const preview = def.groove.preview && S.pattern ? groovePreview(g, def, null, { song: songToPlay }) : null;
  async function songToPlay() {
    const values = [...new Set(ss.song.steps.map((x) => x.pattern))];
    const got = new Map(), missing = [];
    let why = null; // the first reason a step's pattern could not be had
    for (const v of values) {
      try { const p = await S.pattern(api(), v); if (p) got.set(v, p); else missing.push(v); } catch (err) { missing.push(v); why ??= err; }
    }
    for (const [v, p] of got) ss.patterns.set(v, p);
    // no step can play: say why (e.g. the presets' notes need a file), not just that there is nothing to play
    if (!got.size && why) throw why;
    if (missing.length) {
      const names = new Map(S.patternChoices?.(g.ctx) ?? []);
      toast(`Left out (not available): ${missing.slice(0, 4).map((v) => names.get(v) ?? v).join(', ')}${missing.length > 4 ? '…' : ''}`, 'warn', 6000);
    }
    // the song's kit: every step plays with it (else each step's pattern with its own, from songs.pattern)
    await kitLoad;
    const kit = ss.kit;
    const plays = M.songStepPatterns(ss.song, (v) => got.get(v), S.stepPattern);
    const steps = ss.song.steps.map((x, n) => ({ pattern: kit && plays[n] ? { ...plays[n], drumKit: kit } : plays[n], repeats: x.repeats ?? 1, key: x.pattern })).filter((x) => x.pattern);
    return { steps, tempo: songTempo(), before: S.before ? (a) => S.before(a, ss.index, ss.song) : null };
  }
  // songs.autoRead (groove-common.js autoReader): the song of the page is read by itself, with its patterns' lengths
  function lengths() { if (!S.autoRead) return; ss.patterns.clear(); for (const v of new Set(ss.song.steps.map((x) => x.pattern))) { const p = S.pattern?.(api(), v, { held: true }); if (p && typeof p.then !== 'function') ss.patterns.set(v, p); } }
  const auto = S.autoRead ? autoReader(g, {
    name: 'song', tag: S.autoRead, current: S.current ? () => S.current(api()) : null, watch: S.watch ? (cb) => S.watch(g, cb) : null,
    onUnit(i) { if (!ss.dirty && i !== ss.index) pick(i); },
    want: () => (ss.dirty || (S.unread ? !S.unread(api(), ss.index) : S.open?.(api(), ss.index)) ? null : `${S.unread ? 'all' : ss.index}`),
    read: async () => {
      const i = ss.index;
      ss.hint = 'Reading...'; render();
      await S.read(api(), i, { auto: true });
      ss.hint = null;
      if (ss.index === i && !ss.dirty) opened(fresh());
      render();
    },
    onError(err) { ss.hint = err?.hint ?? (err?.cancelled ? 'Not read' : null); if (!ss.hint) g.error(err, `Read ${slotLabel(ss.index)}`); render(); },
  }) : null;
  /** Another song. */
  function pick(i, chosen = false) { if (preview?.playing) tr?.stop?.(); ss.index = i; ss.hint = null; opened(fresh()); ss.kit = null; loadKit(chosen); render(); auto?.forget(); auto?.kick(); }
  /** The song's own tempo (songs.tempo), else null (each step's pattern's). */
  const songTempo = () => S.tempo?.(api(), ss.index, ss.song) ?? null;
  /** The step that plays: lit in the list, named beside the position. */
  function showStep(beat) {
    const at = beat == null ? null : preview?.step();
    list?.setCurrent?.(at ? at.step : null);
    if (!at) { stepEl.textContent = ''; return; }
    const x = ss.song.steps[at.step];
    const name = x ? new Map(S.patternChoices?.(g.ctx) ?? []).get(x.pattern) ?? '' : '';
    stepEl.textContent = `Step ${at.step + 1}/${ss.song.steps.length}${(x?.repeats ?? 1) > 1 ? ` (${at.repeat + 1}/${x.repeats})` : ''} ${name}`;
  }

  async function patternOf(value) {
    if (ss.patterns.has(value)) return ss.patterns.get(value);
    const p = await S.pattern?.(api(), value);
    if (p) ss.patterns.set(value, p);
    return p ?? null;
  }
  async function get() {
    if (auto?.busy) return; // (it is being read)
    if (pendingHere() && !(await confirmDialog('Get song', 'Your edits to this song are not sent, and a read loses them. Read it from the unit anyway?', 'Read'))) return;
    try {
      const song = await grooveRead(g, def, slotLabel(ss.index), (a) => S.read(a, ss.index));
      ss.hint = null;
      if (ss.dirty || U.canUndo) { U.mark(); ss.song = ss.sent = song; ss.dirty = false; U.done(song); } else opened(song); // (over edits: a step)
      if (def.groove.batch) g.emit('groove-batch');
      render();
      toast(`${slotLabel(ss.index)} read`, 'good', 1500);
    } catch (err) { g.error(err, `Read ${slotLabel(ss.index)}`); }
  }
  async function send() {
    try {
      g.setBusy(1, `Sending ${slotLabel(ss.index)}`);
      const going = ss.song;
      await S.write(api(), ss.index, going);
      ss.sent = going; ss.dirty = ss.song !== going; render();
      toast(`${slotLabel(ss.index)} sent`, 'good', 1500);
    } catch (err) { g.error(err, `Send ${slotLabel(ss.index)}`); } finally { g.setBusy(0); }
  }
  async function exportMidi() {
    try {
      g.setBusy(1, 'Collecting the song\'s patterns');
      const values = [...new Set(ss.song.steps.map((s) => s.pattern))];
      for (const v of values) { try { await grooveRead(g, def, 'the song\'s patterns', () => patternOf(v)); } catch { /* left out, said in the report */ } }
      // the song's kit first (a DAW or sequencer playing the file makes the kit again); the patterns' own kits are not
      // in the file
      await kitLoad;
      const sysex = kitFileMessages(K, ss.kit);
      const { bytes, report } = M.songToSmf(ss.song, (v) => ss.patterns.get(v) ?? null, { stepPattern: S.stepPattern, kits: st.pattern?.kits ? Object.fromEntries(Object.entries(st.pattern.kits)) : {}, gm: !!st.pattern?.gm, sysex, sysexName: ss.kit ? `Kit ${ss.kit.name}` : 'SysEx' });
      const missing = values.filter((v) => !ss.patterns.get(v));
      const stepKits = !ss.kit && values.some((v) => ss.patterns.get(v)?.drumKit);
      saveFile(bytes, `${g.entry?.model ?? 'song'} ${slotLabel(ss.index)}.mid`);
      showReport('MIDI file saved', [...(missing.length ? [`${missing.length} patterns could not be read and were left out.`] : []), ...report,
        ...(sysex ? [`The file starts with the kit "${ss.kit.name}" (${sysex.length} SysEx messages).`] : []),
        ...(stepKits ? ['The kits of the song\'s patterns are not in the file: attach a kit to the song to have it there.'] : [])]);
    } catch (err) { g.error(err, 'MIDI file'); } finally { g.setBusy(0); }
  }

  function render() {
    lengths();
    const age = S.age?.(api(), ss.index) ?? null; // (when it was read: songs.age)
    clear(lists); clear(acts); clear(body); clear(transportEl); clear(notesEl);
    const dirtyEl = h('span.badge.warn', { hidden: !pendingHere(), title: 'Edited in the editor, not sent' }, 'not sent');
    tr?.destroy?.();
    const word = S.label || 'Song';
    lists.append(...[
      choice(Array.from({ length: S.count }, (_, i) => [i, slotLabel(i)]), ss.index, (v) => pick(v, true), { title: word, 'aria-label': word }),
      // the named kit this song plays with (def.groove.drumKits)
      kitSelect(g, def, kitKey(), { what: 'song', onChange: (k) => { ss.kit = k ? { id: k.id, name: k.name, bytes: k.bytes } : null; } }),
      infoMark(S.note)].filter(Boolean));
    acts.append(...[
      h('button.btn.small', { title: ['Read this song from the unit', age?.title].filter(Boolean).join('. '), onclick: get, disabled: !g.connected }, icon('download'), age ? 'Read again' : 'Get'),
      ss.hint || age?.text ? h('span.small.muted.groove-age', { title: ss.hint ? '' : age.title ?? '', role: 'status' }, ss.hint || age.text) : null,
      // a unit whose memory the editor keeps sends every change at once (the bar's Send)
      def.groove.batch && S.keep ? null : h(`button.btn.small${ss.dirty ? '.primary' : ''}`, { title: 'Store the song into this memory on the unit', onclick: send, disabled: !g.connected || !S.write }, icon('paper-plane'), 'Send'),
      h('button.btn.small.ghost', { title: 'Save the song as one MIDI file (its patterns played in order)', onclick: exportMidi, disabled: !S.pattern }, icon('file-export'), 'Save MIDI file'),
      dirtyEl].filter(Boolean));
    // the transport: the editor plays the song (or the unit its own), the position within the song as it loops
    tr = grooveTransport(g, def, {
      tempo: songTempo() ?? undefined,
      onTempo: (v) => { if (S.setTempo) { S.setTempo(api(), ss.index, v); if (def.groove.batch) g.emit('groove-batch'); } preview?.setTempo(v); },
      onPos: (beat) => showStep(beat),
      local: preview?.local ?? null,
      loopBeats: () => preview?.length() ?? (len.bars ? len.bars * 4 : null),
      // the unit started from here: the song's kit with it
      beforeStart: K ? async () => { await kitLoad; if (ss.kit) await K.apply(api(), ss.kit.bytes, { map: null, why: 'start' }); } : null,
    });
    transportEl.hidden = !tr;
    if (tr) { transportEl.append(tr); (tr.firstChild ?? tr).append(stepEl); notesEl.append(tr.notes); }
    const len = songLength(ss.song, (v) => ss.patterns.get(v) ?? null);
    const choices = S.patternChoices?.(g.ctx) ?? [];
    // songs.slotNote(api, i, song) -> { text, title } | text | null: a word on this song (e.g. a factory demo song)
    const sn = S.slotNote?.(api(), ss.index, ss.song) ?? null;
    body.append(
      h('div.row',
        U.el,
        S.loop ? h('span.small.muted', S.loop.label || 'Loop') : null,
        S.loop ? choice(S.loop.options, ss.song.loop ?? 0, (v) => { changed({ ...ss.song, loop: v }); render(); }) : null,
        h('span.small.muted', `${ss.song.steps.length} steps${len.bars ? `, ${Math.round(len.bars)} bars, ${Math.floor(len.seconds / 60)}:${String(Math.round(len.seconds % 60)).padStart(2, '0')}` : ''}`),
        sn ? h('span.small.muted.song-slot-note', { title: typeof sn === 'string' ? '' : sn.title ?? '' }, typeof sn === 'string' ? sn : sn.text) : null),
      list = songList({
        steps: ss.song.steps, patterns: choices, repeats: S.repeats ?? null, columns: S.columns, maxSteps: S.maxSteps,
        onChange: (steps) => { changed({ ...ss.song, steps }); dirtyEl.hidden = !pendingHere(); preview?.reload().catch(() => {}); },
      }));
  }
  // the editor's copy changed (read, restored, undone, sent): show the song from it again
  const off = g.on('groove-batch', (what) => {
    if (!(what?.reload && S.open)) return;
    const next = fresh();
    // the copy changed elsewhere (e.g. the data ROM opened while Play gathers the patterns): this song as it is plays on
    if (preview?.playing && JSON.stringify(next) === JSON.stringify(ss.song)) return;
    if (preview?.playing) tr?.stop?.();
    opened(next); render();
  });
  // a kit saved, attached or removed elsewhere: the Kit list again
  const offKits = g.on('drum-kits', () => { loadKit(); if (!preview?.playing) render(); });
  loadKit();
  render();
  auto?.kick();
  return { destroy() { auto?.destroy(); U.destroy(); tr?.destroy?.(); preview?.stop(); bar?.destroy?.(); off?.(); offKits?.(); } };
}
