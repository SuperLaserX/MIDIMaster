// Yamaha RX5, RX11, RX15 and RX21 (1984-1986): the editor they share. Their patterns and songs travel only as the whole memory (yamaha-lm.js):
// an edit is kept here until Send reads the unit, puts every edit in, sends all of it and reads it again. The RX15 has no messages for it: its
// memory comes from a cassette recording (a WAV) and goes into one; the RX11 and RX21 have both ways. No DOM.
//
// Each unit gives its format (F: yamaha-rx11-format.js, yamaha-rx21-format.js), which has: BULK, PADS (the sounds as the unit names them),
//   PATTERNS, SONGS, PPQ, emptyPattern(), emptySong(), parse(bytes) -> { patterns, songs, ... }, build(m) -> bytes, empty(), patternTicks(p),
//   hitsOf(p) -> [{ tick, inst, acc }], withHits(p, hits) -> p, fit(p, ticks) -> p with another length, songBytes(s), playOrder(rows),
//   patternUse(m), songUse(m), PATTERN_ROOM, SONG_ROOM
import { wholeMemory, lmItems, fact, YAMAHA } from './yamaha-lm.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import { readTape, tapeWav } from './yamaha-rx-tape.js';
import { memoryReads } from '../generic/groove/keep.js';

export const each = (n, f) => Array.from({ length: n }, (_, i) => f(i));
/** "07: 12 hits"; the number alone while nothing is known. */
export const placed = (no, text) => (text ? `${no}: ${text}` : no);
export const pad2 = (n) => String(n).padStart(2, '0');
/** The note names the units' own tables use: C3 is 60. */
export const noteText = (n) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12) - 2}`;
const alike = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Velocities of the pages: a hit and an accented hit. */
export const PLAIN = 64, ACCENT = 110, isAccent = (v) => v >= 90;

/**
 * u: name, id, F; notes(ctx) -> the MIDI note of each sound; songText(i); presets: { from, count, item(i) (null: not there), ticks(i), none (text) };
 *    marks: [[code from 200, label]], row(step) -> a song's row, step(row) -> { pattern, a, b }; columns (of the Song page); windows;
 *    play(hit) -> { vel, ... } and hit(event) -> { ... }, noteFields: a hit with more than an accent (RX5); marks: also a function (st) -> the list;
 *    shown(st, i): false leaves a sound out of the grid (it comes when a pattern has it); tempo: { get(song), set(song, bpm) }: a song has its own;
 *    F.TAPE: { size, marks }: its cassette recordings hold the memory; u.tapeOnly: nothing else carries it (RX15); texts.tapeIn, texts.tapeOut: how;
 *    texts: { noAnswer, notTaken, before, after, pattern, song, transport, preview }; wake; editor (more of wholeMemory's options)
 */
export function rxEditor(u) {
  const { F, name } = u, KINDS = { patterns: ['Pattern', F.emptyPattern], songs: ['Song', F.emptySong] };
  const label = (kind, i) => (kind === 'patterns' ? pad2(i) : u.songText(i));
  const edits = (st) => (st.edits ??= { patterns: new Map(), songs: new Map() });
  /** The copy, taken apart. */
  function memoryOf(st) { if (!st.copy) return null; if (st.apartOf !== st.copy) { st.apart = F.parse(st.copy); st.apartOf = st.copy; } return st.apart; }
  const stored = (st, kind, i) => memoryOf(st)?.[kind][i] ?? KINDS[kind][1]();
  const item = (st, kind, i) => edits(st)[kind].get(i) ?? stored(st, kind, i);
  /** Keep an edit; one equal to the copy is no edit. */
  function keep(st, kind, i, x) { if (alike(stored(st, kind, i), x)) edits(st)[kind].delete(i); else edits(st)[kind].set(i, x); }
  const inUse = (kind, x) => !alike(x, KINDS[kind][1]());
  const windows = u.windows ?? {};
  function merge(st, bytes, look) {
    const m = F.parse(bytes);
    for (const kind of Object.keys(KINDS)) for (const [i, x] of edits(st)[kind]) m[kind][i] = x;
    let b;
    try { b = F.build(m); } catch (err) { if (!look) throw err; b = Uint8Array.from(bytes); } // (too long: told when it is sent)
    for (const w of Object.values(windows)) for (let i = w.at; i < w.at + w.size * (w.count ?? 1); i++) if (st.work[i] !== st.copy[i]) b[i] = st.work[i];
    return b;
  }
  // ---------------------------------------------------------------- cassette recordings: WAV files with the same memory
  /** The file dialogs, apart for the tests. */
  const files = {
    pick: async () => { const { pickFiles } = await import('../../core/ui/dom.js'), [f] = await pickFiles('.wav,.wave'); return f ? new Uint8Array(await f.arrayBuffer()) : null; },
    save: async (wav, file) => { const { downloadBlob } = await import('../../core/ui/dom.js'); downloadBlob(wav, file, 'audio/wav'); },
  };
  async function fromTape(api) {
    const wav = await files.pick(api); if (!wav) throw Object.assign(new Error('Stopped.'), { cancelled: true, quiet: true });
    const b = readTape(wav, F.TAPE.size, name); F.parse(b); return b;
  }
  const toTape = (_api, bytes) => files.save(tapeWav(bytes, F.TAPE.marks), `${name}-tape.wav`);
  const E = wholeMemory({
    ...(u.tapeOnly ? { file: { read: fromTape, save: toTape, made: `Saved. ${u.texts.tapeOut}` }, demo: u.demo } : {}),
    name, bulk: F.BULK, empty: () => F.build(F.empty()), timeout: 8000, windows, merge, wake: u.wake, ...u.editor,
    noAnswer: u.texts.noAnswer, notTaken: u.texts.notTaken, before: u.texts.before, after: u.texts.after,
    compare: (b) => { try { return F.build(F.parse(b)); } catch { return b; } },
    busy: (st) => (st.playing || st.previewing ? `Stop playing first: the ${name} takes its memory only while it is stopped.` : null),
    sent: (st) => { st.taped = false; edits(st).patterns.clear(); edits(st).songs.clear(); },
    extra: (st) => Object.entries(KINDS).flatMap(([kind, [word]]) => [...edits(st)[kind]].sort((a, b) => a[0] - b[0]).map(([i, x]) => ({ key: `${kind}:${i}`, label: `${word} ${label(kind, i)}`, detail: inUse(kind, x) ? '' : 'empty', undo: () => edits(st)[kind].delete(i) }))),
  });
  const stateOf = E.stateOf;

  // ---------------------------------------------------------------- the groove pages
  const P0 = u.presets, isPreset = (i) => !!P0 && i >= P0.from;
  const patternAt = (st, i) => (isPreset(i) ? P0.item(i) : item(st, 'patterns', i));
  const patternText = (st, i) => { if (isPreset(i)) return 'preset'; const n = F.hitsOf(item(st, 'patterns', i)).length; return n ? `${n} hits` : st.copy ? 'empty' : ''; };
  const songState = (st, i) => { const x = item(st, 'songs', i); return x.rows.length ? `${x.rows.length} rows` : st.copy ? 'empty' : ''; };
  let openG = null; // the pickers' names: slotLabel gets no api, one device is open at a time
  /** The note of each sound, no two the same, as they were when the page opened. */
  function notesOf(st, ctx, fresh = false) {
    if (st.notes && !fresh) return st.notes;
    const own = u.notes(ctx), used = new Set(), out = own.map((n) => (used.has(n) ? -1 : (used.add(n), n)));
    st.doubled = out.flatMap((n, i) => (n < 0 ? [i] : []));
    let free = 0; st.notes = out.map((n) => { if (n >= 0) return n; while (used.has(free)) free++; used.add(free); return free; });
    return st.notes;
  }
  function toModel(p, st, ctx) {
    const notes = notesOf(st, ctx);
    return {
      name: '', ppq: F.PPQ, length: F.patternTicks(p), timeSig: F.meterOf?.(p) ?? [4, 4], tempo: st.tempo ?? 120, swing: 0.5, shape: { ...p, data: null, hits: null },
      parts: [{ key: 'D', label: 'Drums', kind: 'drum', channel: ctx?.channel ?? 0, kit: 'pads' }],
      events: F.hitsOf(p).map((h) => ({ part: 'D', tick: h.tick, note: notes[h.inst], ...(u.play ? u.play(h) : { vel: h.acc ? ACCENT : PLAIN }), gate: 6 })),
    };
  }
  function fromModel(m, st, ctx, was) {
    const notes = notesOf(st, ctx), hits = m.events.filter((e) => e.note !== undefined && e.ctl === undefined).map((e) => ({ tick: Math.round(e.tick), inst: notes.indexOf(e.note), ...(u.hit ? u.hit(e) : { acc: isAccent(e.vel) }) }));
    const next = F.withHits(F.fit(was, m.length), hits);
    return alike(F.hitsOf(next), F.hitsOf(was)) && F.patternTicks(next) === F.patternTicks(was) ? was : next; // (the bytes the unit wrote stay)
  }
  const open = (api) => { openG = api.g; const st = E.sync(api.g); notesOf(st, api.ctx, true); return st; };
  const own = P0 ? P0.from : F.PATTERNS, needPreset = () => Object.assign(new Error(P0.none), { quiet: true });
  const silent = (st, ctx, length) => ({ ...toModel(F.emptyPattern(), st, ctx), length, events: [] });
  const labelState = () => (openG ? stateOf(openG) : stateOf({}));
  const choices = (st) => each(F.PATTERNS, (n) => [n, placed(pad2(n), patternText(st, n))]);
  const songModel = (s) => ({ name: '', loop: 0, steps: s.rows.map((r) => u.step(r, labelState())), keep: { ...s, rows: null } });
  const songOf = (m) => ({ ...F.emptySong(), ...(m.keep ?? {}), rows: m.steps.map((x) => (x.pattern < 200 ? { pattern: x.pattern } : u.row(x, labelState()))) });
  const batchSend = (api) => E.sendChanges(api);
  // (the others send only while a page of their display is shown)
  const whole = (P) => (u.asks ? memoryReads(P, { read: (api) => E.read(api), unread: (api) => !stateOf(api.g).copy }) : P);
  const groove = {
    pages: ['pattern', 'song'], ppq: F.PPQ, noteOctave: -2, kitsLocal: true,
    parts: [{ key: 'D', label: 'Drums', kind: 'drum' }],
    kits: (_kit, api) => { const st = api?.g ? stateOf(api.g) : stateOf({}), notes = notesOf(st, api?.ctx); return { key: 'pads', label: 'Pads', map: F.PADS.map((pad, i) => ({ note: notes[i], pad, sound: '', label: pad })).filter((_x, i) => u.shown?.(st, i) ?? true) }; },
    patterns: whole({
      label: 'Pattern', banks: [['U', `${P0 ? 'User' : 'Pattern'} 00-${own - 1}`], ...(P0 ? [['P', `Preset ${P0.from}-${P0.from + P0.count - 1}`]] : [])],
      count: (b) => (b === 'P' ? P0.count : own), offline: (b) => u.tapeOnly || b === 'P', writable: (b) => b !== 'P',
      slotLabel: (b, i) => { const n = b === 'P' ? own + i : i; return placed(pad2(n), patternText(labelState(), n)); },
      empty: () => toModel(F.emptyPattern(), labelState(), openG?.ctx),
      open: (api, b, i) => { const st = open(api), x = patternAt(st, b === 'P' ? own + i : i); return x ? toModel(x, st, api.ctx) : null; },
      read: async (api, b, i) => { const st = open(api); if (u.tapeOnly) { edits(st).patterns.delete(i); api.g.emit?.('groove-batch'); return toModel(item(st, 'patterns', i), st, api.ctx); } if (b === 'P') { const x = P0.item(own + i); if (!x) throw needPreset(); return toModel(x, st, api.ctx); } await E.read(api); edits(st).patterns.delete(i); return toModel(item(st, 'patterns', i), st, api.ctx); },
      keep: (api, b, i, p) => { const st = stateOf(api.g); if (p.tempo) st.tempo = p.tempo; if (b !== 'P') keep(st, 'patterns', i, fromModel(p, st, api.ctx, item(st, 'patterns', i))); },
      itemKey: (b, i) => (b === 'P' ? null : `patterns:${i}`),
      write: async (api, _b, i, p) => { const st = stateOf(api.g); keep(st, 'patterns', i, fromModel(p, st, api.ctx, item(st, 'patterns', i))); return (await batchSend(api)) ?? []; },
      grids: F.GRIDS, lengthTicks: true, ...(u.noteFields ? { noteFields: u.noteFields } : {}), lengths: F.lengths, limits: { grid: F.IMPORT_GRID, length: F.LONGEST, velocity: [1, 127] },
      getTitle: (b) => (b === 'P' ? 'Show the preset pattern' : u.tapeOnly ? 'Take back the changes of this pattern' : `Read the ${name}'s memory again; this pattern as it is there`),
      note: (b) => (b === 'P' ? P0.none : u.texts.pattern),
    }),
    songs: whole({
      label: 'Song', count: F.SONGS, slotLabel: (i) => placed(u.songText(i), songState(labelState(), i)),
      open: (api, i) => songModel(item(open(api), 'songs', i)),
      read: async (api, i) => { const st = u.tapeOnly ? stateOf(api.g) : await E.read(api); open(api); edits(st).songs.delete(i); return songModel(item(st, 'songs', i)); },
      keep: (api, i, s) => keep(stateOf(api.g), 'songs', i, songOf(s)), itemKey: (i) => `songs:${i}`,
      write: async (api, i, s) => { keep(stateOf(api.g), 'songs', i, songOf(s)); if (!(await batchSend(api))) throw new Error('Not sent.'); },
      patternChoices: (ctx) => [...choices(stateOf(ctx)), ...(typeof u.marks === 'function' ? u.marks(stateOf(ctx)) : u.marks).map(([v, t]) => [v, `[${t}]`])],
      pattern: (api, v) => { const st = stateOf(api.g); if (v >= 200) return silent(st, api.ctx, 0); const x = patternAt(st, v); return x ? toModel(x, st, api.ctx) : silent(st, api.ctx, P0.ticks(v)); },
      maxSteps: F.SONG_ROOM - 1, columns: u.columns,
      slotNote: (_api, _i, s) => { const rows = songOf(s).rows, list = F.playOrder(rows, 60); return rows.some((r) => r.times !== undefined) ? { text: `Plays rows: ${list.slice(0, 24).map((k) => k + 1).join(' ')}${list.length > 24 ? ' ...' : ''}`, title: 'The order with its repeats, as the unit plays it' } : null; },
      note: u.texts.song,
      ...(u.tempo ? {
        tempo: (_api, _i, s) => u.tempo.get(songOf(s)),
        setTempo: (api, i, bpm) => { const st = stateOf(api.g); keep(st, 'songs', i, u.tempo.set(item(st, 'songs', i), bpm)); api.g.emit?.('groove-batch', { reload: true }); },
      } : {}),
    }),
    transport: {
      tempo: { min: 40, max: 250, step: 1 },
      ready: (api) => { const st = stateOf(api.g); if (st.previewing) return false; st.playing = true; return true; },
      start: () => [0xfa], cont: () => [0xfb], stop: (ctx) => { stateOf(ctx).playing = false; return [0xfc]; }, clock: 'always',
      unitNote: u.texts.transport,
    },
    preview: {
      label: 'Editor plays', unitLabel: `${name} plays`, note: u.texts.preview,
      prepare: async (api, p) => {
        const st = stateOf(api.g), lost = [...new Set((p.events ?? []).map((e) => notesOf(st, api.ctx).indexOf(e.note)))].filter((i) => st.doubled.includes(i));
        if (lost.length) api.toast(`Not heard, because another pad has the same note: ${lost.map((i) => F.PADS[i]).join(', ')}`, 'warn', 6000);
        st.previewing = true; return true;
      },
      finish: async (api) => { stateOf(api.g).previewing = false; }, channel: (part) => part.channel ?? 0,
    },
    batch: {
      pending: (api) => E.pending(api.g), send: batchSend, refresh: E.read,
      ...(u.tapeOnly ? { local: true, refreshLabel: 'Open recording', refreshTitle: `Open a WAV recording of the ${name}'s cassette output. Your changes stay on top of it`, sendLabel: 'Save recording' } : {}),
      age: (api) => { const st = stateOf(api.g); if (u.tapeOnly || st.taped) return st.at ? { text: `Recording of ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: u.tapeOnly ? u.texts.tapeIn : `Opened from a tape recording, not read from the ${name}` } : null; return st.copy ? { text: `Read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: `The ${name} says nothing when its memory changes. Send reads it again first and keeps what changed there` } : null; },
      empty: (api) => (u.tapeOnly ? (stateOf(api.g).at ? null : 'No recording open: draw patterns here, or open one.') : stateOf(api.g).copy ? null : (u.asks ? `Not read yet: Get all reads the ${name}.` : `Not read yet. ${u.texts.noAnswer} Then select Get all.`)),
      note: u.tapeOnly ? `A WAV with the whole memory and your changes, to play into the ${name}'s cassette input` : `Reads the ${name}, puts your changes in and sends its whole memory back.`,
    },
  };

  // ---------------------------------------------------------------- the list page, the whole memory
  const R = { u, F, E, stateOf, item, keep, inUse, edits, patternAt, patternText, songState, own, choices };
  const listsPage = {
    key: `${u.id}-lists`, label: 'Pattern list', icon: '☰',
    view: (root, g) => {
      let v = null, gone = false;
      import('./yamaha-rx-lists.js').then((m) => { if (!gone) v = m.listsPage(root, g, u.def(), R); }).catch((err) => g.error?.(err, 'Pattern list'));
      return { destroy: () => { gone = true; v?.destroy?.(); } };
    },
  };
  const tapeActions = !F.TAPE ? [] : [
    { label: 'Open a tape recording', sends: false, title: `A WAV recording of the ${name}'s cassette output. Nothing is sent`, run: async (api) => {
      if (u.tapeOnly) { await E.read(api); api.refresh(); api.toast('Opened: its patterns and songs are on their pages.', 'good', 5000); return; }
      const st = stateOf(api.g), b = await fromTape(api);
      if (!st.copy) { st.copy = b; st.work = Uint8Array.from(b); st.at = Date.now(); st.taped = true; }
      api.g.setObjectData('memory', Uint8Array.from(b), { edit: true, key: 'tape' }); api.g.emit?.('groove-batch', { reload: true }); api.refresh();
      api.toast(`Opened. "Replace everything on the ${name}" sends it.`, 'good', 7000);
    } },
    { label: 'Save a tape recording', sends: false, title: `This memory with the changes not sent, as a WAV to play into the ${name}'s cassette input. ${u.texts.tapeOut}`, run: async (api) => {
      const st = E.sync(api.g), b = st.copy ? E.merged(st, u.tapeOnly ? st.copy : api.data) : Uint8Array.from(api.data);
      if (u.tapeOnly) { await E.rewrite(api, { change: () => b }); api.refresh(); } else await toTape(api, b);
      api.toast(`Saved. ${u.texts.tapeOut}`, 'good', 9000);
    } },
  ];
  const count = (m, kind) => m[kind].filter((x) => inUse(kind, x)).length;
  const shown = (d, ctx) => F.parse(u.tapeOnly ? E.sync(ctx).copy : d);
  const title = (d) => { try { const m = F.parse(d); return `${count(m, 'patterns')} patterns, ${count(m, 'songs')} songs`; } catch { return ''; } };
  const FAMILY = `${u.id}-memory`;
  const memory = E.memoryPage({
    actions: tapeActions, ...(u.tapeOnly ? { fetch: undefined, toSyx: undefined, fromSyx: undefined } : {}),
    params: [
      fact('patterns', 'Patterns', (d, ctx) => `${count(shown(d, ctx), 'patterns')} of ${own}`, 'Patterns that are not empty'), fact('patternRoom', 'Free for patterns', (d, ctx) => F.patternFree(shown(d, ctx)), F.PATTERN_COST),
      fact('songs', 'Songs', (d, ctx) => `${count(shown(d, ctx), 'songs')} of ${F.SONGS}`, 'Songs that are not empty'), fact('songRoom', 'Free for songs', (d, ctx) => `${F.SONG_ROOM - F.songUse(shown(d, ctx))} bytes`, 'A pattern takes 1 byte'),
    ],
    note: u.texts.memory,
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: title(d), extra: { family: FAMILY, model: u.id, memory: toBase64(d), match: hashBytes(d) } }),
    fromCommon: (c, base) => {
      const r = emptyReport();
      if (c?.extra?.family === FAMILY && c.extra.memory) { r.mapped.push('the whole memory'); return { data: fromBase64(c.extra.memory), report: r }; }
      r.dropped.push('patterns and songs of another model (they do not translate)'); return { data: Uint8Array.from(base), report: r };
    },
  });
  const describe = (raw) => (!F.BULK ? null : F.BULK.isAsk(raw) ? `${name} request: whole memory` : F.BULK.isDump(raw) ? `${name} whole memory${F.BULK.bytesOf(raw) ? '' : ' (damaged or cut short)'}` : null);
  const good = (raw) => { const b = F.BULK?.bytesOf(raw); if (!b) return false; try { F.parse(b); return true; } catch { return false; } };
  return Object.assign(R, { groove, listsPage, memory, files, describe, title, good, sendAction: E.sendAction, libraryItems: (msgs) => (!F.BULK ? [] : lmItems(msgs, F.BULK, () => [], describe, title)), YAMAHA });
}
