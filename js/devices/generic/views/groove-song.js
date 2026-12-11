// Song page (intdocs/GROOVEBOX_CONTROLS.md 4.8): the song picker, Get / Send, its steps (a pattern and its repeats,
// plus the device's own columns), its length in bars and time, and "MIDI file ⇩" (the song flattened into one file).
// def.groove.songs: groove-common.js. A unit whose memory the editor keeps (songs.open / keep, def.groove.batch): a song
// opens from the editor's copy and edits are kept there; one Send sends every change.

import { h, clear, toast, confirmDialog } from '../../../core/ui/dom.js';
import { songList } from '../../../core/ui/songlist.js';
import * as M from '../groove/model.js';
import { grooveApi, grooveRead, grooveTransport, showReport, saveFile, choice, batchBar } from './groove-common.js';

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
  const top = h('div.obj-top');
  const transportEl = h('div');
  const body = h('div');
  const bar = def.groove.batch ? batchBar(g, def) : null;
  root.append(top, ...(bar ? [bar] : []), transportEl, body);
  const api = () => grooveApi(g, def);
  const slotLabel = (i) => S.slotLabel?.(i) ?? `Song ${i + 1}`;
  const empty = () => ({ name: '', loop: 0, steps: [] });
  // the song as the editor holds it (songs.open), else empty until Get
  const fresh = () => (S.open ? S.open(api(), ss.index) : null) ?? empty();
  const pendingHere = () => (def.groove.batch && S.itemKey ? def.groove.batch.pending(api()).some((it) => it.key === S.itemKey(ss.index)) : ss.dirty);
  /** An edit: kept in the editor's copy (songs.keep), else marked not sent. */
  function changed(song) {
    ss.song = song;
    if (S.keep) { S.keep(api(), ss.index, song); ss.dirty = false; g.emit('groove-batch'); } else ss.dirty = true;
  }
  if (S.open) ss.song = fresh();
  ss.song ??= empty();
  let tr = null;

  async function patternOf(value) {
    if (ss.patterns.has(value)) return ss.patterns.get(value);
    const p = await S.pattern?.(api(), value);
    if (p) ss.patterns.set(value, p);
    return p ?? null;
  }
  async function get() {
    if (pendingHere() && !(await confirmDialog('Get song', 'Your edits to this song are not sent. Read it from the unit anyway (they are lost)?', 'Read'))) return;
    try {
      ss.song = await grooveRead(g, def, slotLabel(ss.index), (a) => S.read(a, ss.index));
      ss.dirty = false;
      if (def.groove.batch) g.emit('groove-batch');
      render();
      toast(`${slotLabel(ss.index)} read`, 'good', 1500);
    } catch (err) { g.error(err, `Read ${slotLabel(ss.index)}`); }
  }
  async function send() {
    try {
      g.setBusy(1, `Sending ${slotLabel(ss.index)}`);
      await S.write(api(), ss.index, ss.song);
      ss.dirty = false; render();
      toast(`${slotLabel(ss.index)} sent`, 'good', 1500);
    } catch (err) { g.error(err, `Send ${slotLabel(ss.index)}`); } finally { g.setBusy(0); }
  }
  async function exportMidi() {
    try {
      g.setBusy(1, 'Collecting the song\'s patterns');
      const values = [...new Set(ss.song.steps.map((s) => s.pattern))];
      for (const v of values) await grooveRead(g, def, 'the song\'s patterns', () => patternOf(v));
      const { bytes, report } = M.songToSmf(ss.song, (v) => ss.patterns.get(v) ?? null, { kits: st.pattern?.kits ? Object.fromEntries(Object.entries(st.pattern.kits)) : {}, gm: !!st.pattern?.gm });
      const missing = values.filter((v) => !ss.patterns.get(v));
      saveFile(bytes, `${g.entry?.model ?? 'song'} ${slotLabel(ss.index)}.mid`);
      showReport('MIDI file saved', [...(missing.length ? [`${missing.length} patterns could not be read and were left out.`] : []), ...report]);
    } catch (err) { g.error(err, 'MIDI file'); } finally { g.setBusy(0); }
  }

  function render() {
    clear(top); clear(body); clear(transportEl);
    const dirtyEl = h('span.badge.warn', { hidden: !pendingHere(), title: 'Edited in the editor, not sent' }, 'not sent');
    tr?.destroy?.();
    top.append(h('h2', S.label || 'Song'),
      choice(Array.from({ length: S.count }, (_, i) => [i, slotLabel(i)]), ss.index, (v) => { ss.index = v; ss.song = fresh(); ss.dirty = false; render(); }),
      h('button.btn.small', { onclick: get, disabled: !g.connected }, 'Get'),
      // a unit whose memory the editor keeps sends every change at once (the bar's Send)
      def.groove.batch && S.keep ? null : h(`button.btn.small${ss.dirty ? '.primary' : ''}`, { onclick: send, disabled: !g.connected || !S.write }, 'Send'),
      h('button.btn.small.ghost', { title: 'Save the song as one MIDI file (its patterns played in order)', onclick: exportMidi, disabled: !S.pattern }, 'MIDI file ⇩'),
      dirtyEl,
      S.note ? h('span.small.muted', { title: S.note }, 'ⓘ') : null);
    tr = grooveTransport(g, def);
    if (tr) transportEl.append(tr);
    const len = songLength(ss.song, (v) => ss.patterns.get(v) ?? null);
    const choices = S.patternChoices?.(g.ctx) ?? [];
    body.append(
      h('div.row',
        S.loop ? h('span.small.muted', 'Loop') : null,
        S.loop ? choice(S.loop.options, ss.song.loop ?? 0, (v) => { changed({ ...ss.song, loop: v }); render(); }) : null,
        h('span.small.muted', `${ss.song.steps.length} steps${len.bars ? `, ${Math.round(len.bars)} bars, ${Math.floor(len.seconds / 60)}:${String(Math.round(len.seconds % 60)).padStart(2, '0')}` : ''}`)),
      songList({
        steps: ss.song.steps, patterns: choices, repeats: S.repeats ?? null, columns: S.columns, maxSteps: S.maxSteps,
        onChange: (steps) => { changed({ ...ss.song, steps }); dirtyEl.hidden = !pendingHere(); },
      }));
  }
  // the editor's copy changed (read, restored, undone, sent): show the song from it again
  const off = g.on('groove-batch', (what) => { if (what?.reload && S.open) { ss.song = fresh(); ss.dirty = false; render(); } });
  render();
  return { destroy() { tr?.destroy?.(); bar?.destroy?.(); off?.(); } };
}
