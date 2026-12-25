// The editor of a Korg DDD drum machine, made from its table (korg-ddd-model.js TABLES; korg-ddd1.js, korg-ddd5.js). From the
// unit's own program, run in an emulator (tools/korg/ddd); docs/devices/korg-ddd1.md, korg-ddd5.md.
//
// Over MIDI: notes in and out, program change (an instrument setting), song select, clock, and its whole memory as one
// dump (korg-ddd-memory.js), sent and taken only while its page DATA TRANSFER, MIDI shows. So everything is stored the same
// way: read the memory, put the changes in, send it all back, read it again and compare. A dump the unit cannot use, or one
// that breaks off, costs it its whole memory: what goes out is always whole, and the memory read before stays here.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import { gmNoteOf } from '../generic/groove/model.js';
import * as M from './korg-ddd-memory.js';
import * as S from './korg-ddd-model.js';

const { stateOf, itemAt } = M, { upTo, pp } = S;
// The unit's own pauses when it sends: 213 ms after the start block, 34 ms a block. After the end block it needs 20 ms before
// it answers the next message. (Without the pause after a block it loads a damaged memory and says Finish.: korg-ddd1-emu.test.js.)
export const START_GAP = 250, BLOCK_GAP = 40, END_GAP = 100;

export function dddDef(T, texts) {
  const L = T.L, NAME = L.name, keys = S.keysOf(T), PAGE = texts.page;
  const ON_PAGE = `The ${NAME} must show DATA TRANSFER, MIDI: ${PAGE}.`;
  const rawOf = (m) => Uint8Array.from(m.raw ?? m);
  const channelOf = (ctx) => (ctx?.channel ?? 0) & 15;
  const ALL = L.combis ? 'patterns, songs, combinations and instrument settings' : 'patterns, songs and instrument settings';
  const START = M.emptyMemory(L, upTo(L.sets).map(() => T.initSet()));
  const startImage = () => M.buildMemory(START, L);
  const startSets = () => M.flat(START.sets);

  // ------------------------------------------------------------------ the whole memory: read, change, send
  const setsData = (g) => (g.loadedKeys?.has?.('settings') ? g.objectData?.settings : null) ?? null;
  const redraw = (g) => g.emit?.('groove-batch', { reload: true });
  const MOST = M.mostMessages(L);
  const fail = (text, mark) => Object.assign(new Error(text), { [mark]: true });
  const hexOf = (b) => [...b].join();
  const silentError = () => fail(`The ${NAME} did not answer. ${ON_PAGE}`, 'silent');
  const isSilent = (err) => /No reply/.test(err?.message ?? '');
  const ownOnly = (_m, raw) => M.isOwn(raw, L);
  const lastIs = (list, kind) => M.kindOf(rawOf(list.at(-1)), L) === kind;
  /**
   * The unit's memory. Two ways to fail: `silent` (no answer: it is not on its page), `unreadable` (it answered, but not
   * with a whole memory: a cable fault, or a memory that a broken send left behind. Such a memory makes the unit send for
   * a minute, far more than it holds: the read stops when that is plain).
   */
  async function request(api) {
    let r;
    try {
      r = await api.g.client.request(M.dumpRequest(L), { collect: ownOnly, complete: (list) => lastIs(list, 'end') || list.length > MOST, timeout: 3000, quiet: 2500, resolveOnQuiet: true });
    } catch (err) {
      if (isSilent(err)) throw silentError();
      throw err;
    }
    try { return M.parseMemory(M.decodeDump((r.messages || []).map(rawOf), L), L); } catch { throw fail(`The ${NAME}'s memory did not read whole. Nothing was changed. Read it again. If that repeats, select Put back on the Memory page.`, 'unreadable'); }
  }
  /**
   * Wait until the unit takes messages. One that waits for the rest of a dump takes the next message as that dump's end and
   * answers the one after it; one that still sends answers when it is done. (Both checked with its own program.)
   */
  async function ready(api) {
    // data blocks while it waits: the unit still sends (a memory that does not read takes it a minute)
    const collect = (_m, raw) => { const k = M.kindOf(raw, L); if (k === 'data') api.g.setBusy?.(1, `The ${NAME} still sends: wait`); return k !== null; };
    for (let k = 0, silent = 0; k < 60 && silent < 2; k++) {
      let got;
      try { got = (await api.g.client.request(M.identityRequest(), { collect, complete: (list) => lastIs(list, 'identity'), timeout: 1500, quiet: 1500, resolveOnQuiet: true })).messages ?? []; } catch (err) {
        if (!isSilent(err)) throw err;
        silent++; continue;
      }
      if (got.length && lastIs(got, 'identity')) return;
      silent = 0;
    }
    throw silentError();
  }
  function listen(api) {
    const st = stateOf(api.g);
    return (st.waiting ??= request(api).finally(() => { st.waiting = null; }));
  }
  function take(g, m) {
    const st = stateOf(g), was = setsData(g), old = st.copy ? M.flat(st.copy.sets) : null, sets = M.flat(m.sets);
    // the settings changed here and not sent stay on top of what was read
    if (was && old) was.forEach((v, k) => { if (v !== old[k]) sets[k] = v; });
    st.g = g; st.copy = m; st.at = Date.now();
    M.settle(st);
    g.setObjectData?.('settings', sets);
    g.setObjectData?.('memory', M.buildMemory(m, L));
    redraw(g);
    return st;
  }
  /** Read the memory; the changes not sent stay on top. */
  const readMemory = async (api) => take(api.g, await listen(api));

  const CANCELLED = Symbol('cancelled');
  /**
   * Before a send that replaces everything: the memory the unit holds, kept for Put back. null when there is nothing to keep:
   * the unit holds the rest of a send that failed (st.broken), or its memory does not read and the user sends all the same.
   */
  async function memoryBefore(api) {
    const st = stateOf(api.g);
    await ready(api);
    if (st.broken) return null;
    try { return await listen(api); } catch (err) {
      if (!err.unreadable) throw err;
      if (!(await api.confirm('Memory not readable', `The ${NAME}'s memory did not read whole, so the editor cannot keep it. Send only when that memory is already lost.`, 'Send anyway'))) return CANCELLED;
      await ready(api);
      return null;
    }
  }
  /**
   * The one way anything is stored: read the memory, put in what changed, send it, read it again. change(memory read) ->
   * memory. -> { diff }, or null when it was cancelled.
   * merges: the changes waiting here go into the memory as read: nothing is sent when that read fails, and they are done
   * when it reads back the same. Any other send replaces everything and leaves them waiting.
   * st.before: the memory read before the last send, for Put back. A send that did not read back as sent sets st.broken:
   * until one does, st.before stays as it is (what the unit holds meanwhile is not worth keeping).
   */
  async function rewrite(api, { title, text, button, change, merges = false }) {
    const g = api.g, st = stateOf(g);
    if (!(await api.confirm(title, `${text} ${ON_PAGE} ${texts.beforeSend}`, button))) return null;
    try {
      g.setBusy?.(1, `Reading the ${NAME}`);
      const now = merges ? await listen(api) : await memoryBefore(api);
      if (now === CANCELLED) return null;
      const next = M.asKept(change(now), L), msgs = M.encodeDump(M.buildMemory(next, L), L); // (too full: refused here, before anything is sent)
      if (now && !st.broken) st.before = now;
      st.broken = true;
      g.setBusy?.(1, `Sending to the ${NAME}: do not touch it`);
      for (const m of msgs) await g.client.send(m);
      g.setBusy?.(1, `Reading the ${NAME} again`);
      let back;
      try { await ready(api); back = await listen(api); } catch (err) {
        if (err.unreadable) throw new Error(`Sent, but the ${NAME}'s memory read back damaged. Wait until it shows Finish. Then select Put back on the Memory page.`);
        if (err.silent) throw new Error(`Sent, but the ${NAME} did not answer after it. ${ON_PAGE} Then select Put back on the Memory page.`);
        throw err;
      }
      const diff = M.differences(next, back, L);
      if (!diff.length) st.broken = false;
      if (!diff.length && merges) { M.clearEdits(st); g.loadedKeys?.delete?.('settings'); }
      take(g, back);
      return { diff };
    } finally { g.setBusy?.(0); }
  }
  const outcome = (r) => (r.diff.length ? [`Read back different: ${r.diff.slice(0, 8).join(', ')}${r.diff.length > 8 ? ` and ${r.diff.length - 8} more` : ''}. ${texts.ifDifferent} select Put back on the Memory page.`] : []);
  const pending = (api) => { const g = api.g, st = stateOf(g); return S.pendingItems(T, st, setsData(g), () => g.setObjectData('settings', M.flat(st.copy.sets))); };
  async function sendChanges(api) {
    const list = pending(api), st = stateOf(api.g);
    if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
    const sets = setsData(api.g);
    const r = await rewrite(api, { title: `Send to the ${NAME}`, text: `${riskText([...st.combis.values()])}${list.length} change${list.length === 1 ? '' : 's'}: ${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? ` and ${list.length - 6} more` : ''}. Everything else on it stays.`, button: 'Send', merges: true, change: (now) => M.merged(st, sets, now, L) });
    if (!r) return null;
    if (!r.diff.length) api.toast('Sent and read back: the same.', 'good', 3000);
    return outcome(r);
  }
  /** What a combination with a missing fill-in does to the unit (M.riskOf), said before it goes there. */
  const riskText = (combis) => (combis.some((rec) => M.riskOf(rec).length) ? 'A changed combination has a rhythm without a fill-in: the unit can lose its whole memory when it plays it (see Pattern details, Combinations). ' : '');
  const sendAction = async (api) => { const lines = await sendChanges(api); if (lines?.length) api.toast(lines[0], 'warn', 9000); api.refresh(); return !!lines; };

  // ------------------------------------------------------------------ the instrument settings
  const params = S.settingParams(T), byKey = new Map(params.map((p) => [p.key, p])), letterOf = new Map(keys.map((k) => [k.note, k.letter]));
  const FAMILY = T.family;
  const PAN = { 0: 1, 1: 0.67, 2: 0.33, 3: 0, 4: -0.33, 5: -0.67, 6: -1 };
  const entryOf = (d, s, k) => d.subarray(L.setSize * s + L.entry * k.index, L.setSize * s + L.entry * (k.index + 1));
  function setsToCommon(d) {
    return {
      model: COMMON_MODEL, kind: 'rhythm', name: `${NAME} instrument setting ${S.setLabel(0)}`,
      notes: keys.map((k) => { const e = entryOf(d, 0, k); return { note: k.note, label: k.letter, name: S.instName(T, e[0]), level: (e[3] >> 4) / 15, pan: T.panOf ? T.panOf(e[3] & 15) : PAN[e[3] & 15] ?? 0 }; }),
      extra: { family: FAMILY, model: FAMILY, sets: toBase64(d), match: hashBytes(d) },
    };
  }
  /** Another kit: its drums on the keys of instrument setting I=0, each with the built-in instrument of its kind. */
  function setsFromCommon(c, base) {
    const r = emptyReport(), size = L.sets * L.setSize, own = c?.extra?.family === FAMILY && c.extra.sets ? fromBase64(c.extra.sets) : null;
    if (own?.length === size) { r.mapped.push('all instrument settings'); return { data: own, report: r, choices: [] }; }
    const d = Uint8Array.from(base?.length === size ? base : startSets());
    const kinds = T.internal.map((n) => gmNoteOf(T.gmName?.(n) ?? n)), free = [...keys];
    let used = 0, lost = 0;
    for (const n of (c?.notes ?? []).filter((x) => typeof x?.note === 'number')) {
      const text = [n.name, n.label].filter(Boolean).join(' ').replace(/rom:/g, ''), kind = gmNoteOf(text) ?? n.note;
      const exact = T.internal.findIndex((x) => x.toLowerCase() === String(n.name ?? '').trim().toLowerCase());
      const inst = exact >= 0 ? exact : kinds.indexOf(kind) >= 0 ? kinds.indexOf(kind) : nearestName(text, T.internal);
      const k = free.shift();
      if (!k || inst < 0) { lost++; continue; }
      const e = entryOf(d, 0, k);
      e[0] = inst; used++;
      if (typeof n.level === 'number') e[3] = clamp(n.level * 15, 0, 15) << 4 | e[3] & 15;
      if (typeof n.pan === 'number' && (e[3] & 15) < 7) e[3] = e[3] & 0xf0 | (T.panTo ? T.panTo(n.pan) : clamp(3 - n.pan * 3, 0, 6));
    }
    if (used) r.approximated.push(`${used} drum${used === 1 ? '' : 's'} on the keys of ${S.setLabel(0)}: the nearest built-in instrument, level and pan`);
    if (lost) r.dropped.push(`${lost} more drum${lost === 1 ? '' : 's'} (${keys.length} keys)`);
    if (!used && !lost) r.dropped.push(`No drums in the source: the ${NAME} plays only its own instruments`);
    return { data: d, report: tidy(r), choices: [] };
  }
  const settings = {
    key: 'settings', page: 'Instrument settings', icon: '▦', label: 'Instrument settings', size: L.sets * L.setSize, init: startSets, autoLoad: false, notLive: true,
    fetch: async (api) => { api.g.loadedKeys?.delete?.('settings'); await readMemory(api); return api.g.objectData.settings; },
    params, sections: [{ key: 'keys', label: 'Keys' }],
    kit: {
      section: 'keys', label: 'Instrument setting', keepOrder: true,
      maps: (d) => upTo(L.sets).map((s) => ({ key: `s${s}`, label: S.setLabel(s), title: `SET SELECT ${S.setLabel(s)}`, kit: { label: '', notes: keys.map((k) => ({ note: k.note, label: S.keyLabel(T, d, s, k), title: `Instrument key ${k.letter}` })) } })),
      columns: S.COLUMNS.map(([key, label]) => ({ key, label: label ?? T.outputLabel, help: S.columnHelp(T, key) })),
      param: (map, col, note) => byKey.get(`${map}.${letterOf.get(note)}.${col}`) ?? null,
      channel: (_m, g) => channelOf(g?.ctx), playTitle: `Play a key on the ${NAME} when its name is clicked. It plays the instrument setting selected on the unit, as stored in it`,
      note: `${L.sets} instrument settings: SET SELECT on the unit, or a program change, selects the one it plays. Changes wait here until Send changes.`,
    },
    name: () => '', category: () => 'none', patchKinds: ['rhythm'],
    toCommon: setsToCommon, fromCommon: setsFromCommon,
    note: `Changes wait here until Send changes: the ${NAME} takes its settings only with its whole memory.`,
    actions: [{ label: 'Send changes', title: `Read the ${NAME}, put in every change made here and on the other pages, send it back`, needs: 'reply', sends: true, run: sendAction }],
    fromSyx: (msgs) => { const m = wholeOf(msgs); return m ? M.flat(m.sets) : null; },
  };

  // ------------------------------------------------------------------ the groove pages
  let shown = null; // the pickers get no api: the state of the device whose pages are open
  const openState = (api) => { shown = stateOf(api.g); shown.g = api.g; return shown; };
  const tempoOf = (st) => st.tempo ?? 120;
  const setsNow = (st) => (st?.g ? setsData(st.g) : null) ?? (st?.copy ? M.flat(st.copy.sets) : startSets());
  const told = (what, st) => st.copy || st[what].size;
  const slotText = (what, i) => (shown && told(what, shown) ? (what === 'patterns' ? S.patternWord : S.songWord)(itemAt(shown, what, i, L), L) : what === 'patterns' ? M.patternName(i) : M.songName(i, L));
  const lost = (api, st, n, words) => { const t = n ? words : ''; if (t && t !== st.said) api.toast(t, 'warn', 6000); st.said = t; };
  const openPattern = (st, i) => { st.place.patterns = i; return S.patternModel(T, itemAt(st, 'patterns', i, L), tempoOf(st)); };
  const openSong = (st, i) => { st.place.songs = i; return S.songModel(itemAt(st, 'songs', i, L), L); };
  /** A part of a song as one pattern: a song inside a song is its own parts, once each. */
  function partPattern(st, v, depth = 0) {
    if (v < S.SONG_PART) return S.patternModel(T, itemAt(st, 'patterns', v, L), tempoOf(st));
    const s = M.decodeSong(itemAt(st, 'songs', v - S.SONG_PART, L), L), first = S.patternModel(T, M.emptyPattern(0), s.tempo), events = [];
    let at = 0;
    if (depth < 3) for (const { k } of S.playOrder(s.parts, 400)) {
      const x = s.parts[k], p = partPattern(st, x.song !== undefined ? S.SONG_PART + x.song : x.pattern, depth + 1);
      for (const e of p.events) events.push({ ...e, tick: e.tick + at });
      at += p.length;
    }
    return { ...first, length: Math.max(at, first.length), events };
  }
  const groove = {
    pages: ['pattern', 'song'], ppq: M.TICKS,
    parts: [S.part()],
    kitsLocal: true,
    kits: (key, api) => { const st = api?.g ? stateOf(api.g) : shown; return { key: 'R', label: 'Instrument keys', get map() { const d = setsNow(st), s = st?.set ?? 0; return keys.map((k) => ({ note: k.note, pad: k.letter, sound: S.instName(T, d[L.setSize * s + L.entry * k.index]), label: S.keyLabel(T, d, s, k) })); } }; },
    audition: (_part, note, vel, ctx) => [[0x90 | channelOf(ctx), note, vel], [0x80 | channelOf(ctx), note, 0]],
    patterns: {
      label: 'Pattern', banks: [['P', 'Patterns']], count: L.patterns,
      slotLabel: (_b, i) => `${pp(i)} ${slotText('patterns', i)}`,
      empty: (_b, i = 0) => S.patternModel(T, M.emptyPattern(i)),
      open: (api, _b, i) => openPattern(openState(api), i),
      read: async (api, _b, i) => { const st = openState(api); await readMemory(api); st.patterns.delete(i); return openPattern(st, i); },
      writable: () => true,
      keep: (api, _b, i, p) => {
        const st = openState(api); if (p.tempo) st.tempo = p.tempo;
        const r = S.patternBytes(T, p, i);
        M.keep(st, 'patterns', i, r.data, L); lost(api, st, r.foreign, `${r.foreign} notes that no key has are left out.`);
      },
      itemKey: (_b, i) => `patterns:${i}`,
      write: async (api, _b, i, p) => { groove.patterns.keep(api, 'P', i, p); return (await sendChanges(api)) ?? []; },
      grids: S.GRIDS, lengths: S.lengthsOf, window: { bars: 4 }, limits: { grid: 1, velocity: [1, 127] },
      noteFields: S.NOTE_FIELDS,
      getTitle: () => `Read the ${NAME}'s memory again; this pattern as it is there`,
      note: () => 'A hit has 16 dynamics, and its own SEQ TUNE, SEQ DECAY and FLAM (Event list). Name, time signature, swing and flam: Pattern details.',
    },
    songs: {
      label: 'Song', count: L.songs, slotLabel: (i) => `${String(i).padStart(L.songDigits, '0')} ${slotText('songs', i)}`,
      open: (api, i) => openSong(openState(api), i),
      read: async (api, i) => { const st = openState(api); await readMemory(api); st.songs.delete(i); return openSong(st, i); },
      keep: (api, i, song) => {
        const st = openState(api), fit = S.partsThatFit(song.steps, L);
        lost(api, st, song.steps.length - fit, `A song holds ${L.maxParts} bytes: a part takes one, a repeat or tempo change two more. The last ${song.steps.length - fit} parts are left out.`);
        M.keep(st, 'songs', i, S.songBytes(T, song, itemAt(st, 'songs', i, L)), L);
      },
      itemKey: (i) => `songs:${i}`,
      write: async (api, i, song) => { groove.songs.keep(api, i, song); if (!(await sendChanges(api))) throw new Error('Not sent.'); },
      patternChoices: (ctx) => { const st = stateOf(ctx); return [...upTo(L.patterns).map((n) => [n, `PTN${pp(n)} ${told('patterns', st) ? S.patternWord(itemAt(st, 'patterns', n, L)) : ''}`.trim()]), ...upTo(L.songs).map((n) => [S.SONG_PART + n, `${M.placeName('songs', n, L)} ${told('songs', st) ? S.songWord(itemAt(st, 'songs', n, L), L) : ''}`.trim()])]; },
      // a part plays at the open song's tempo, with the tempo changes of the parts before it (the unit stops at 40 and 250)
      pattern: (api, v) => { const st = openState(api); return { ...partPattern(st, v), tempo: itemAt(st, 'songs', st.place.songs, L)[9] }; },
      stepPattern: (() => { let now = 120; return (_step, p, prev) => { now = prev ? clamp(now + (prev.step.tempoBy ?? 0), 40, 250) : p.tempo ?? 120; return { ...p, tempo: now }; }; })(),
      repeats: null, maxSteps: L.maxParts,
      columns: [
        { key: 'repFrom', label: 'Repeat from part', options: [[0, '-'], ...upTo(L.maxParts).map((k) => [k + 1, pp(k + 1, L.maxParts > 99 ? 3 : 2)])], initial: 0 },
        { key: 'times', label: 'Times', min: 1, max: 99, initial: 1 },
        { key: 'tempoBy', label: 'Tempo change', min: -99, max: 99, initial: 0 },
      ],
      tempo: (api, i) => itemAt(stateOf(api.g), 'songs', i, L)[9],
      setTempo: (api, i, bpm) => { const st = stateOf(api.g), rec = Uint8Array.from(itemAt(st, 'songs', i, L)); rec[9] = clamp(bpm, 40, 250); M.keep(st, 'songs', i, rec, L); },
      slotNote: (api, i, song) => {
        const parts = S.unitParts(song.steps), order = S.playOrder(parts);
        if (!parts.some((x) => x.repeat || x.tempoBy)) return null;
        return { text: `Plays parts: ${order.slice(0, 60).map((x) => x.k + 1).join(' ')}${order.length > 60 ? ' ...' : ''}`, title: 'A repeat goes back to its first part that many more times. A tempo change stays for the parts after it' };
      },
      note: `A part is a pattern or a whole song. Repeat: after this part, play again from an earlier part, that many more times. Tempo change: after this part, faster or slower. The editor plays each part once. Name, tempo and instrument setting: Pattern details.`,
    },
    transport: {
      tempo: { min: 40, max: 250, step: 1 }, clock: 'always',
      start: () => [[0xfa]], stop: () => [[0xfc]], cont: () => [[0xfb]],
      unitNote: `The ${NAME} plays the pattern or song on its display, as stored in it. It follows Start, Stop and the tempo here with CLOCK at MIDI (${texts.clock}).`,
    },
    preview: {
      label: 'Editor plays', unitLabel: `${NAME} plays`,
      note: `Editor plays: the pattern as it is here, as notes to the keys. Each hit then sounds without swing, flam, SEQ TUNE and SEQ DECAY.`,
      prepare: async (api) => { openState(api); return false; },
      channel: () => channelOf(shown?.g?.ctx),
    },
    batch: {
      pending, send: sendChanges, refresh: readMemory,
      age: (api) => { const st = stateOf(api.g); return st.copy ? { text: `Read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: `The ${NAME} says nothing when its memory changes. Send reads it again first and keeps what changed there.` } : null; },
      empty: (api) => (stateOf(api.g).copy ? null : `Not read yet. On the ${NAME} press ${PAGE}, then select Get all.`),
      note: `Reads the ${NAME}, puts your changes in, sends its whole memory back and reads it again.`,
    },
  };

  // ------------------------------------------------------------------ the whole memory
  const wholeOf = (msgs) => { try { return M.parseMemory(M.decodeDump(msgs, L), L); } catch { return null; } };
  const parsed = (d) => M.parseMemory(d, L);
  const counts = (m) => ({ patterns: m.patterns.filter((r) => !M.isEmptyPattern(r)).length, songs: m.songs.filter((r) => !M.isEmptySong(r, L)).length, combis: m.combis.filter((r) => !M.isEmptyCombi(r)).length });
  const memoryTitle = (d) => { const c = counts(parsed(d)); return `${c.patterns} patterns, ${c.songs} songs`; };
  const fact = (key, label, of, help) => ({ key, label, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => { let t = '?'; try { t = of(parsed(d)); } catch { /* shown as ? */ } return { options: [[0, String(t)]] }; } });
  async function replaceAll(api) {
    const m = parsed(api.data);
    const r = await rewrite(api, { title: 'Replace everything', text: `Replaces all ${ALL} on the ${NAME} with this memory (${memoryTitle(api.data)}).`, button: 'Replace everything', change: () => m });
    if (r) api.toast(outcome(r)[0] ?? 'Sent and read back: the same.', r.diff.length ? 'warn' : 'good', 6000);
    return !!r;
  }
  async function putBack(api) {
    const m = stateOf(api.g).before;
    if (!m) { api.toast(`Nothing was sent to the ${NAME} since it was connected.`, 'info', 4000); return; }
    const r = await rewrite(api, { title: 'Put back', text: `Replaces everything on the ${NAME} with the memory it had before the last send.`, button: 'Put back', change: () => m });
    if (r) api.toast(outcome(r)[0] ?? 'Put back.', r.diff.length ? 'warn' : 'good', 6000);
  }
  const native = (what, title, init, ok, missing) => ({
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: title(d), extra: { family: `${FAMILY}-${what}`, model: FAMILY, memory: toBase64(d), match: hashBytes(d) } }),
    fromCommon: (c, base) => {
      const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-${what}` && c.extra.memory ? fromBase64(c.extra.memory) : null;
      if (d && ok(d)) { r.mapped.push('all of it'); return { data: d, report: r }; }
      r.dropped.push(missing);
      return { data: Uint8Array.from(base?.length ? base : init()), report: r };
    },
  });
  const memory = {
    key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', size: M.sizeOf(L), init: startImage, autoLoad: false, fetchOnOpen: false, notLive: true, cols: 3, name: () => '',
    params: [
      fact('patterns', 'Patterns', (m) => `${counts(m).patterns} of ${L.patterns}`, 'Patterns with hits'), fact('songs', 'Songs', (m) => `${counts(m).songs} of ${L.songs}`, L.combis ? 'Songs with parts, or with patterns for CHANGE OPERATION' : 'Songs with parts'),
      ...(L.combis ? [fact('combis', 'Combinations', (m) => `${counts(m).combis} of ${L.combis}`, 'Combinations with songs')] : []),
      fact('free', 'AVAILABLE MEMORY', (m) => `${Math.floor(100 * M.freeBytes(m, L) / (M.roomBytes(L) - 3 * L.patterns))} % (${M.freeBytes(m, L)} bytes)`, 'A hit takes 2 bytes, 4 with its own tune or decay or as a flam; a bar takes 1'),
    ],
    fetch: async (api) => { await readMemory(api); return api.g.objectData.memory; },
    note: `All ${ALL}, as read. The system settings are not in it. Save it in the Branch Library before big changes.`,
    actions: [
      { label: `Replace everything on the ${NAME}`, title: `Send this whole memory: it replaces all ${ALL}`, needs: 'reply', sends: true, run: replaceAll },
      { label: 'Put back', title: `Send the memory the ${NAME} had before the last send from here`, needs: 'reply', sends: false, run: putBack },
    ],
    toSyx: (d) => M.encodeDump(M.buildMemory(parsed(d), L), L),
    fromSyx: (msgs) => { const m = wholeOf(msgs); return m ? M.buildMemory(m, L) : null; },
    ...native('memory', memoryTitle, startImage, (d) => { try { parsed(d); return true; } catch { return false; } }, 'Patterns and songs of another model (they do not translate as a whole)'),
  };

  // ------------------------------------------------------------------ monitor text, library
  const KIND = { identity: 'here', request: 'dump request', start: 'dump, start block', data: 'dump, data block', end: 'dump, end block', error: 'data dump error' };
  const describe = (raw) => { const k = M.kindOf(raw, L); return k ? `${NAME} ${KIND[k]}` : raw?.length === 4 && raw[1] === 0x42 && raw[2] === 0x40 ? 'Korg: who is there' : null; };
  /** The dumps in a list of messages: each start block with what follows up to its end block. */
  function runs(msgs) {
    const out = [];
    let from = -1;
    msgs.forEach((raw, i) => { const k = M.kindOf(raw, L); if (k === 'start') from = i; else if (k === 'end' && from >= 0) { out.push(msgs.slice(from, i + 1)); from = -1; } });
    return out;
  }
  const libraryItems = (msgs) => runs(msgs).flatMap((run, i) => {
    const m = wholeOf(run);
    if (!m) return [{ key: `x${i}`, label: 'Memory, damaged', name: '', object: null, msgs: run }];
    const data = M.buildMemory(m, L);
    return [{ key: `m${i}`, label: 'Whole memory', name: memoryTitle(data), object: 'memory', data, msgs: run }, { key: `s${i}`, label: 'Instrument settings', name: '', object: 'settings', data: M.flat(m.sets), msgs: run }];
  });
  /** Asked before a file goes out as it is. */
  const sendQuestion = (msgs) => (msgs.some((raw) => M.kindOf(raw, L) === 'start') ? { title: 'Replace everything', text: `This replaces all ${ALL} on the ${NAME}. ${ON_PAGE} ${texts.beforeSend}${runs(msgs).length && runs(msgs).every(wholeOf) ? '' : ` This file is damaged or incomplete: the ${NAME} would lose its memory.`}`, more: 'The editor first reads the memory of the unit and keeps it for Put back on the Memory page. After the send it reads the memory again.', ok: 'Replace everything' } : null);
  // A dump sent from the Branch Library: the memory is read before it and kept for Put back, and read again after it.
  const isIdentity = (raw) => M.kindOf(raw, L) === 'identity';
  const rewriteOnSend = (raw, ctx) => {
    if (M.kindOf(raw, L) !== 'start') return null;
    Object.assign(stateOf(ctx), { keep: true, there: false });
    return [M.identityRequest(), M.dumpRequest(L), M.identityRequest(), raw]; // (the last question gives the unit its time after the dump)
  };
  const awaitOnSend = (raw, ctx) => {
    const st = stateOf(ctx);
    if (!st.keep) return null;
    if (hexOf(raw) === hexOf(M.identityRequest())) return st.there ? null : { answer: isIdentity, ok: () => (st.there = true), timeout: 3000 };
    if (M.kindOf(raw, L) !== 'request') return null;
    st.keep = false;
    const got = [];
    return {
      timeout: st.there ? 90000 : 3000, // (a memory that a broken send left behind takes the unit a minute)
      answer: (b) => { if (!M.isOwn(b, L)) return false; got.push(Uint8Array.from(b)); return M.kindOf(b, L) === 'end'; },
      ok: () => { const m = wholeOf(got); if (m && !st.broken) st.before = m; return !!m; },
    };
  };
  async function afterSend(api, msgs) {
    const st = stateOf(api.g), run = runs(msgs).at(-1);
    if (!msgs.some((raw) => M.kindOf(raw, L) === 'start')) return null;
    st.broken = true; st.keep = false;
    const sent = run && wholeOf(run), what = ['the memory (Put back is on the Memory page)'];
    try {
      await ready(api);
      const back = await listen(api);
      if (!sent || M.differences(sent, back, L).length) return { lost: what };
      st.broken = false; take(api.g, back);
      return {};
    } catch { return { unread: what }; }
  }

  // ------------------------------------------------------------------ demo mode: a unit answering as its program does
  function simulate() {
    const demo = M.emptyMemory(L, upTo(L.sets).map(() => T.initSet()));
    // (the letters are the DDD-1's keys; T.demoKey gives another model's key for the same kind of drum)
    const keyOf = (letter) => T.keys.indexOf(T.demoKey?.(letter) ?? letter);
    const beat = (name, num, den, bars, lines, more = {}) => M.encodePattern({ bars, num, den, swing: 0, flam: 3, name, ...more, hits: lines.flatMap(([letter, dyn, ...at]) => at.map((x) => ({ tick: Math.round(x * 6), key: keyOf(letter), dyn, ...(more.own?.[letter] ?? {}) }))) });
    const eight = [0, 2, 4, 6, 8, 10, 12, 14];
    demo.patterns[0] = beat('Straight', 4, 4, 1, [['H', 15, 0, 8, 10], ['I', 13, 4, 12], ['K', 9, ...eight]]);
    demo.patterns[1] = beat('Two bar', 4, 4, 2, [['H', 15, 0, 6, 10, 16, 22, 27], ['I', 13, 4, 12, 20, 28], ['K', 8, ...eight, ...eight.map((x) => x + 16)], ['L', 10, 15, 31], ['F', 11, 28]]);
    demo.patterns[2] = beat('Tom fill', 4, 4, 1, [['A', 13, 0, 1, 2, 3], ['B', 13, 4, 5, 6, 7], ['C', 14, 8, 9, 10, 11], ['E', 15, 14]], { own: { C: { tune: -3, decay: 9 }, E: { flam: true } } });
    demo.patterns[3] = beat('Six/8', 6, 8, 1, [['H', 15, 0, 6], ['J', 11, 3, 9], ['N', 8, 0, 2, 4, 6, 8, 10]], { swing: 2 });
    demo.songs[0] = M.encodeSong({ name: 'Demo', tempo: 112, set: 0, marks: [0, 3, 2, 1], parts: [{ pattern: 0 }, { pattern: 1, repeat: { from: 1, times: 1 } }, { pattern: 2, tempoBy: 6 }, { pattern: 0 }] }, L);
    if (L.combis) demo.combis[0] = M.encodeCombi({ steps: M.STEPS.map(([, , section]) => ({ song: 0, section })), tempo: 112 }, L);
    // page: DATA TRANSFER, MIDI shows (the demo's unit always has it); protect: the PROTECT switch
    // loading: the blocks of a dump that has not ended; garbage: a dump with a block missing was taken as it came (the unit checks nothing)
    const st = { memory: demo, page: true, protect: false, loading: null, garbage: false, notes: [], playing: false, set: 0, song: 0, errors: 0, loads: 0 };
    const taken = (list) => { const m = wholeOf(list); st.loading = null; if (m) { st.memory = M.asKept(m, L); st.garbage = false; st.loads++; } else { st.garbage = true; st.errors++; } };
    return {
      state: st,
      handle(b) {
        if (b[0] !== 0xf0) {
          const op = b[0] & 0xf0;
          if (op === 0x90 && b[2] && T.notes.includes(b[1]) && b[1]) st.notes.push([T.keys[T.notes.indexOf(b[1])], b[2]]);
          if (op === 0xc0 && b[1] < L.sets) st.set = b[1];
          if (b[0] === 0xf3 && b[1] < L.songs) st.song = b[1];
          if (b[0] === 0xfa || b[0] === 0xfb) st.playing = true;
          if (b[0] === 0xfc) st.playing = false;
          return [];
        }
        if (!st.page) return []; // any other page: system exclusive is not looked at
        const kind = M.kindOf(b, L);
        if (st.loading) {
          // a dump is coming in: data blocks, then its end block; any other message ends it too, and is not answered
          if (kind === 'data') st.loading.push(b); else taken([...st.loading, M.endBlock(L)]);
          return [];
        }
        if (b.length === 4 && b[1] === 0x42 && b[2] === 0x40) return [Uint8Array.from([0xf0, 0x42, 0x30, L.id, 0xf7])];
        if (kind === 'request' && b[3] === L.id) {
          // a memory that does not read: the unit sends far more than it holds
          if (st.garbage) return [M.startBlock(L), ...upTo(MOST + 400).map(() => M.encodeDump(startImage(), L)[2]), M.endBlock(L)];
          return M.encodeDump(M.buildMemory(st.memory, L), L);
        }
        if (kind === 'start' && b[3] === L.id) { if (st.protect) st.errors++; else st.loading = [b]; }
        return [];
      },
    };
  }

  const def = {
    coverage: `Edits the ${NAME}'s ${L.patterns} patterns, ${L.songs} songs, ${L.combis ? `${L.combis} combinations ` : ''}and ${L.sets} instrument settings in the editor's copy of its memory. The unit sends and takes that memory only on its page DATA TRANSFER, MIDI. The system settings are not in it.${texts.coverageMore ?? ''} Checked with its own program in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x42] },
    deviceId: false, identity: false, // it names itself only on its data transfer page, and has no device number
    minGap: 2,
    // the unit reads a dump with everything else stopped: it needs the time to show its page after the start block and to
    // put each block away (the pauses it leaves itself when it sends)
    gapAfter: (bytes) => { const k = M.kindOf(bytes, L); return k === 'start' ? START_GAP : k === 'data' ? BLOCK_GAP : k === 'end' || (k === null && hexOf(bytes) === hexOf(M.identityRequest())) ? END_GAP : 0; },
    unitSetup: texts.unitSetup,
    describe, recognise: (raw) => M.isOwn(raw, L), isOwn: (raw) => M.isOwn(raw, L), isRequest: (raw) => M.kindOf(raw, L) === 'request',
    simulate, libraryItems, sendQuestion, rewriteOnSend, awaitOnSend, afterSend, groove,
    requests: [{ label: 'Whole memory', bytes: () => M.dumpRequest(L) }],
    objects: [settings, memory],
    pages: [{
      key: 'ddd-details', label: 'Pattern details', icon: '☰',
      view: (root, g) => {
        let v = null, gone = false;
        import('./korg-ddd-details.js').then((m) => { if (!gone) v = m.detailsPage(root, g, def, T, texts); }).catch((err) => g.error?.(err, 'Pattern details'));
        return { destroy: () => { gone = true; v?.destroy?.(); } };
      },
    }],
    fullDump: [{ label: 'Whole memory', entry: 'Whole memory', bytes: () => M.dumpRequest(L), timeout: 3000, quiet: 2500, seconds: 6, expect: (got) => got.some((raw) => M.kindOf(raw, L) === 'end') }],
    midiNotes: texts.midiNotes,
  };
  def._test = { T, L, stateOf, listen, readMemory, rewrite, sendChanges, pending, openState, settings, memory, groove, libraryItems, simulate, runs, setsToCommon, setsFromCommon, startImage };
  return def;
}
