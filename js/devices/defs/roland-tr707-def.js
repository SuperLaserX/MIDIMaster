// The editor of the Roland TR-707 and TR-727, made from a table (roland-tr707.js, roland-tr727.js). From the units' own
// programs, run in an emulator (tools/roland/tr); docs/devices/roland-tr707.md.
//
// Over MIDI: notes, song select, song position, clock, and the whole memory as 15 blocks with a handshake
// (roland-tr707-memory.js), taken and sent only in Track Play while the unit is stopped. So everything is stored the same
// way: read the memory, put the changes in, send it all back, read it again and compare. A block goes into the unit's memory
// as it arrives: the memory read before a send stays here for Put back.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import { trStore } from './roland-tr-transfer.js';
import * as M from './roland-tr707-memory.js';
import * as S from './roland-tr707-model.js';

const { stateOf, itemAt, kindOf, word, OP, upTo } = M;

/** T: { name, family, names: 16 voices, notes: 16 key numbers, demo } */
export function trDef(T) {
  const NAME = T.name, ON_PAGE = `Press STOP/CONT if the ${NAME} runs. Then press TRACK, so that its display shows TRACK PLAY.`;
  const time = { rest: (ms) => new Promise((r) => { setTimeout(r, ms); }) }; // (the tests put the emulated unit's own time here)
  const channelOf = (ctx) => (ctx?.channel ?? 0) & 15;
  const startImage = () => M.buildMemory(M.emptyMemory());
  // the handshake, the copy of the memory, sending; a message right behind the last "taken" of a read is lost
  const store = trStore({ NAME, ON_PAGE, M, S, time, lastWait: 50, unstick: true });
  const { answer, transfer, readMemory, rewrite, outcome, pending, sendChanges, putBack, describe, isBlock, runs, awaitOnSend } = store;

  // ------------------------------------------------------------------ the groove pages
  let shown = null; // the pickers get no api: the state of the device whose pages are open
  const openState = (api) => { shown = stateOf(api.g); shown.g = api.g; return shown; };
  const tempoOf = (st) => st.tempo ?? 120;
  const num = (bank, i) => 16 * bank + i;
  const told = (what, st) => st.copy || st[what].size;
  const recsOf = (st) => (n) => itemAt(st, 'patterns', n);
  const warn = (api, st, text) => { if (text && text !== st.said) api.toast(text, 'warn', 6000); st.said = text; };
  const openPattern = (st, n) => S.patternModel(T, itemAt(st, 'patterns', n), tempoOf(st));
  const patternText = (st, n) => `${M.patternName(n)}${told('patterns', st) ? ` ${S.patternWord(itemAt(st, 'patterns', n))}` : ''}`;
  const groove = {
    pages: ['pattern', 'song'], ppq: 4,
    parts: [S.part()], kitsLocal: true, kits: () => S.kitOf(T),
    audition: (_part, note, vel, ctx) => [[0x90 | channelOf(ctx), note, vel], [0x80 | channelOf(ctx), note, 0]],
    patterns: {
      label: 'Pattern', banks: upTo(4).map((b) => [b, `Group ${M.GROUPS[b]}`]), count: 16,
      slotLabel: (b, i) => (shown ? patternText(shown, num(b, i)) : M.patternName(num(b, i))),
      empty: () => S.patternModel(T, M.emptyPattern()),
      open: (api, b, i) => openPattern(openState(api), num(b, i)),
      read: async (api, b, i) => { const st = openState(api); await readMemory(api); st.patterns.delete(num(b, i)); return openPattern(st, num(b, i)); },
      writable: () => true,
      keep: (api, b, i, p) => {
        const st = openState(api), n = num(b, i), r = S.patternBytes(T, p, itemAt(st, 'patterns', n));
        if (p.tempo) st.tempo = p.tempo;
        M.keep(st, 'patterns', n, r.data);
        // the page goes on with the pattern as the unit can hold it (a voice shared by two keys, one accent for a step)
        p.events = S.patternModel(T, r.data, tempoOf(st)).events;
        warn(api, st, r.foreign ? `${r.foreign} notes that no key has are left out.` : r.shared ? 'These two voices share one place in a step: the new one replaces the other.' : '');
      },
      itemKey: (b, i) => `patterns:${num(b, i)}`,
      write: async (api, b, i, p) => { groove.patterns.keep(api, b, i, p); return (await sendChanges(api)) ?? []; },
      grids: [[1, 'Step']], lengthTicks: true, lengths: S.lengthsOf, limits: { grid: 1, length: M.STEPS, velocity: [1, 127] },
      noteFields: S.NOTE_FIELDS.map((f) => ({ ...f, help: `A flam: two hits close together. For ${T.flamNames}. The time between them: Pattern details.` })),
      getTitle: () => `Read the ${NAME}'s memory again; this pattern as it is there`,
      note: () => 'Accents: the lane under the grid. Flams: Event list. Scale, shuffle and chain: Pattern details.',
    },
    motion: { perStep: true, controls: [{ key: 'accent', label: 'ACCENT', min: 0, max: 2, format: (v) => ['off', ...S.ACCENTS.map((a) => a[1])][v] ?? 'off' }] },
    record: { trRec: { accent: { ctl: 'accent', label: 'ACCENT', levels: S.ACCENTS } } },
    songs: {
      label: 'Track', count: 4, slotLabel: (i) => `${M.TRACKS[i]}${shown && told('tracks', shown) ? ` ${S.trackWord(itemAt(shown, 'tracks', i))}` : ''}`,
      open: (api, i) => S.trackModel(itemAt(openState(api), 'tracks', i)),
      read: async (api, i) => { const st = openState(api); await readMemory(api); st.tracks.delete(i); return S.trackModel(itemAt(st, 'tracks', i)); },
      keep: (api, i, song) => {
        const st = openState(api), others = upTo(4).reduce((n, k) => n + (k === i ? 0 : itemAt(st, 'tracks', k).length), 0), room = M.BARS - others, over = S.trackLength(song) - room;
        M.keep(st, 'tracks', i, S.trackBytes(song, room));
        warn(api, st, over > 0 ? `The four tracks hold ${M.BARS} bars together. The last ${over} bars are left out.` : '');
      },
      itemKey: (i) => `tracks:${i}`,
      write: async (api, i, song) => { groove.songs.keep(api, i, song); if (!(await sendChanges(api))) throw new Error('Not sent.'); },
      patternChoices: (ctx) => { const st = stateOf(ctx); return upTo(M.PATTERNS).map((n) => [n, patternText(st, n)]); },
      pattern: (api, v) => { const st = openState(api); return S.barPattern(T, v, recsOf(st), tempoOf(st)); },
      repeats: [1, M.BARS], maxSteps: M.BARS,
      tempo: (api) => stateOf(api.g).tempo, setTempo: (api, _i, bpm) => { stateOf(api.g).tempo = bpm; },
      slotNote: (api, i, song) => {
        const st = stateOf(api.g), used = upTo(4).reduce((n, k) => n + (k === i ? S.trackLength(song) : itemAt(st, 'tracks', k).length), 0);
        return { text: `${M.BARS - used} bars free`, title: `The four tracks hold ${M.BARS} bars together` };
      },
      note: 'A step is a bar with its pattern, repeated. A bar with one pattern of a chain plays the whole chain.',
    },
    transport: {
      tempo: { min: 40, max: 250, step: 1 }, clock: 'always',
      start: () => [[0xfa]], stop: () => [[0xfc]], cont: () => [[0xfb]],
      unitNote: `The ${NAME} plays the pattern or track on its display, as stored in it. It follows Start, Stop and the tempo here with its sync mode at MIDI: hold SHIFT and press SYNC MODE until the display shows MIDI.`,
    },
    preview: {
      label: 'Editor plays', unitLabel: `${NAME} plays`,
      note: ({ song } = {}) => (song ? 'Editor plays: the track as it is here, as notes to the unit, with shuffle and without flams.' : 'Editor plays: the pattern as it is here, as notes to the unit, without shuffle and flams.'),
      prepare: async (api) => { openState(api); return false; },
      channel: () => channelOf(shown?.g?.ctx),
    },
    batch: store.batch,
  };

  // ------------------------------------------------------------------ the whole memory
  const parsed = (d) => M.parseMemory(d);
  const memoryTitle = (d) => { const m = parsed(d); return `${m.patterns.filter((r) => !M.isEmptyPattern(r)).length} patterns, ${M.usedBars(m)} bars`; };
  const fact = (key, label, of, help) => ({ key, label, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => { let t = '?'; try { t = of(parsed(d)); } catch { /* shown as ? */ } return { options: [[0, String(t)]] }; } });
  async function replaceAll(api) {
    const m = parsed(api.data);
    const r = await rewrite(api, { title: 'Replace everything', text: `Replaces all patterns and tracks on the ${NAME} with this memory (${memoryTitle(api.data)}).`, button: 'Replace everything', change: () => m });
    if (r) api.toast(outcome(r)[0] ?? 'Sent and read back: the same.', r.diff.length ? 'warn' : 'good', 6000);
  }
  const whole = (d) => { try { parsed(d); return true; } catch { return false; } };
  const memory = {
    key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', size: M.SIZE, init: startImage, autoLoad: false, fetchOnOpen: false, notLive: true, cols: 3, name: () => '',
    params: [
      fact('patterns', 'Patterns', (m) => `${m.patterns.filter((r) => !M.isEmptyPattern(r)).length} of ${M.PATTERNS}`, 'Patterns with hits or accents'),
      ...upTo(4).map((k) => fact(`track${k}`, `Track ${M.TRACKS[k]}`, (m) => S.trackWord(m.tracks[k]), 'The bars in this track')),
      fact('free', 'Free bars', (m) => `${M.BARS - M.usedBars(m)} of ${M.BARS}`, 'The four tracks share them'),
    ],
    fetch: async (api) => { await readMemory(api); return api.g.objectData.memory; },
    note: 'All 64 patterns and the four tracks, as read. The MIDI settings are not in it. Save it in the Branch Library before big changes.',
    actions: [
      { label: `Replace everything on the ${NAME}`, title: 'Send this whole memory: it replaces all patterns and tracks', needs: 'reply', run: replaceAll },
      { label: 'Put back', title: `Send the memory the ${NAME} had before the last send from here`, needs: 'reply', run: putBack },
    ],
    toSyx: (d) => M.dataMessages(M.buildMemory(parsed(d))),
    fromSyx: (msgs) => { const d = M.imageOf(msgs); return d && whole(d) ? d : null; },
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: memoryTitle(d), extra: { family: `${T.family}-memory`, model: T.family, memory: toBase64(d), match: hashBytes(d) } }),
    fromCommon: (c, base) => {
      const r = emptyReport(), d = c?.extra?.family === `${T.family}-memory` && c.extra.memory ? fromBase64(c.extra.memory) : null;
      if (d && whole(d)) { r.mapped.push('all of it'); return { data: d, report: r }; }
      r.dropped.push('Patterns and tracks of another model (they do not translate as a whole)');
      return { data: Uint8Array.from(base?.length === M.SIZE ? base : startImage()), report: r };
    },
  };

  // ------------------------------------------------------------------ library
  const readsWhole = (run) => { const d = M.imageOf(run); return d && whole(d) ? d : null; };
  const libraryItems = (msgs) => runs(msgs).map((run, i) => {
    const data = readsWhole(run);
    return data ? { key: `m${i}`, label: 'Whole memory', name: memoryTitle(data), object: 'memory', data, msgs: run } : { key: `x${i}`, label: 'Memory, damaged', name: '', object: null, msgs: run };
  });
  /** A file goes out as the unit takes it: only whole memories, each with the handshake's own words. */
  const tidySend = (msgs) => [...msgs.filter((m) => kindOf(m) === null), ...runs(msgs).map(readsWhole).filter(Boolean).slice(-1).flatMap((d) => M.sendMessages(M.buildMemory(parsed(d))))];
  const sendQuestion = (msgs) => (msgs.some((m) => kindOf(m) === 'wsf') ? { title: 'Replace everything', text: `This replaces all patterns and tracks on the ${NAME}. ${ON_PAGE}`, ok: 'Replace everything' } : null);

  // ------------------------------------------------------------------ demo mode: a unit answering as its program does
  function simulate() {
    const demo = M.emptyMemory();
    const beat = (lines, more = {}) => M.encodePattern({ last: 16, scale: 0, chain: false, flam: 0, shuffle: 0, ...more, steps: upTo(16).map((s) => ({ accent: more.accents?.[s] ?? 0, hits: lines.flatMap(([key, ...at]) => (at.includes(s) ? [{ key: key - 1, flam: !!more.flams?.includes(key) }] : [])) })) });
    T.demo(beat).forEach((rec, i) => { demo.patterns[i] = rec; });
    demo.tracks[0] = Uint8Array.from([0, 0, 0, 1, 0, 0, 2]); demo.tracks[1] = Uint8Array.from([4, 4, 4, 4]);
    // mode: 'play' (Track Play) or another; image: its memory; tx: the block it sent; rx: { last block ok } while it takes one
    const st = { mode: 'play', running: false, image: M.buildMemory(demo), tx: null, rx: null, notes: [], track: 0 };
    const block = () => [M.dataMessage(st.tx, st.image), word(st.tx < M.BLOCKS - 1 ? OP.cnt : OP.eof)];
    return {
      state: st,
      handle(b) {
        if (b[0] !== 0xf0) {
          const op = b[0] & 0xf0;
          if (b[0] === 0xfa || b[0] === 0xfb) st.running = true;
          if (b[0] === 0xfc) st.running = false;
          if (st.mode !== 'play') return [];
          if (op === 0x90 && b[2] && T.notes.includes(b[1])) st.notes.push([T.notes.indexOf(b[1]) + 1, b[2]]);
          if (b[0] === 0xf3 && b[1] < 4) st.track = b[1];
          return [];
        }
        const k = kindOf(b);
        if (st.tx !== null) { // it waits for a word: anything it does not know ends the transfer
          if (k === 'err') return block();
          if (k === 'pas' && ++st.tx < M.BLOCKS) return block();
          st.tx = null; return [];
        }
        if (st.rx) {
          if (k === 'dat' && st.rx.ok === null) {
            const n = b[4] & 15, d = b.slice(5, 517), sum = d.reduce((a, v) => a + v, 0) + b[517];
            if (n >= M.BLOCKS || b.length !== 519) { st.rx = null; return []; }
            for (let i = 0; i < 256; i++) st.image[n * 256 + i] = d[2 * i] & 15 | (d[2 * i + 1] & 15) << 4;
            st.rx.ok = !(sum & 127); return [];
          }
          if ((k === 'cnt' || k === 'eof') && st.rx.ok !== null) { const { ok } = st.rx; st.rx = ok && k === 'eof' ? null : { ok: null }; if (!st.rx) settle(); return [word(ok ? OP.pas : OP.err)]; }
          st.rx = null; settle(); return [];
        }
        if (st.mode !== 'play' || (k !== 'rqf' && k !== 'wsf')) return [];
        if (st.running) return [word(OP.rjc)];
        if (k === 'rqf') { st.tx = 0; return block(); }
        st.rx = { ok: null }; return [word(OP.rqf)];
      },
    };
    /** After a transfer: a memory without its mark, or with tracks that do not fit, loses its tracks. */
    function settle() { if (!whole(st.image)) { st.image.set([0x70, 0x7a], 0xe00); st.image.fill(0, 0xde6, 0xdee); } }
  }

  const def = {
    coverage: `Edits the 64 patterns and the 4 tracks of the ${NAME} in the editor's copy of its memory. The unit sends and takes that memory only in Track Play while it is stopped. Not covered: MIDI channel, key numbers and tempo (panel only). Checked with its own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x41] },
    deviceId: false, identity: false, // its messages carry no number, and it answers no identity request
    controllers: false, // it takes none (CC 124 and 125 switch its omni mode, and it keeps that)
    minGap: 2,
    answer, awaitOnSend, tidySend, sendQuestion,
    unitSetup: [
      { name: 'Mode', value: 'TRACK PLAY, stopped', required: true, where: 'Press STOP/CONT if it runs, then TRACK', need: 'reading and sending its memory, and playing its voices from the editor.', more: 'In other modes the unit does not listen to notes and SysEx. While it runs, it refuses a transfer.' },
      { name: 'MIDI channel', value: 'the channel selected here', where: 'Hold SHIFT, press MIDI CH, then Main Key 1-16', need: 'playing its voices from the editor.', more: 'The channel is 10 after a reset. With OMNI ON (hold SHIFT, press MIDI CH, then ENTER) every channel plays it.' },
      { name: 'Key numbers', value: 'as after a reset', where: 'Press TRACK, hold SHIFT, press MIDI CH twice, INSTRUMENT/GUIDE, ENTER', need: 'playing the right voice from the editor.', more: `The unit does not send them. The editor uses the numbers that a reset sets: ${Math.min(...T.notes)} to ${Math.max(...T.notes)}.` },
      { name: 'Sync mode', value: 'MIDI', where: 'Hold SHIFT and press SYNC MODE until MIDI shows', need: 'Start, Stop and the tempo of the editor when the unit plays.', more: 'Transfers and notes work in every sync mode.' },
      { name: 'Cartridge', value: 'not selected', need: 'sending.', more: 'While the memory cartridge is selected, the unit refuses to take a memory. It still sends its internal one.' },
    ],
    describe, recognise: (raw) => isBlock(raw), isOwn: (raw) => kindOf(raw) !== null, isRequest: (raw) => kindOf(raw) === 'rqf',
    simulate, libraryItems, groove,
    skipOnSend: (raw) => { const k = kindOf(raw); return k === null || k === 'dat' ? null : 'part of a transfer'; },
    requests: [{ label: 'Whole memory', bytes: () => word(OP.rqf) }],
    objects: [memory],
    pages: [{
      key: 'tr707-details', label: 'Pattern details', icon: '☰',
      view: (root, g) => {
        let v = null, gone = false;
        import('./roland-tr707-details.js').then((m) => { if (!gone) v = m.detailsPage(root, g, def, T); }).catch((err) => g.error?.(err, 'Pattern details'));
        return { destroy: () => { gone = true; v?.destroy?.(); } };
      },
    }],
    fullDump: [{ label: 'Whole memory', entry: 'Whole memory', bytes: () => word(OP.rqf), accept: isBlock, expect: (got) => !!M.imageOf(got), timeout: 2500, quiet: 1500, seconds: 4, refusal: (raw) => (kindOf(raw) === 'rjc' ? `it runs. ${ON_PAGE}` : null) }],
    midiNotes: [
      `Notes play the voices in Track Play, on its MIDI channel: ${T.keyText}. The velocity sets the level.`,
      'Song select 0-3 selects track I-IV, song position the bar, both in Track Play. Start, Stop, Continue and clock with the sync mode at MIDI.',
      'Hold SHIFT, press MIDI CH, then INSTRUMENT/GUIDE: the unit sends its hits as notes in Track Play, and its own voices are silent.',
      'Controllers 124 and 125 on its channel set omni mode to OFF and ON, and the unit keeps that. The editor never sends them.',
      'Not in its memory transfer, and set on the unit only: MIDI channel, omni mode, key numbers, tempo, sync mode, levels.',
    ],
  };
  def._test = { T, time, answer, readMemory, rewrite, sendChanges, pending, openState, memory, groove, runs, startImage, transfer };
  return def;
}
