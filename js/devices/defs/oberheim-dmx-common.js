// Oberheim DMX (OS 4.01) and DX (OS 2.02, 3.01): one editor for both. From their own programs, run in an emulator
// (tools/oberheim/dmx.mjs); docs/devices/oberheim-dmx.md.
//
// Over MIDI: notes (no velocity), start / stop / clock, song select, and the sequences and songs: sent from the panel only,
// taken only in the DATA STORAGE mode. What a send may do is limited by the units' own faults:
// - a single empty sequence or song (length 0) breaks the memory of both, so a place is cleared by sending the whole memory;
// - a single one into a place that is not empty: the DMX then corrects the wrong number of pointers (44 of 300) and damages the
//   others, the DX moves its memory while the message still comes in and loses bytes of it. So a single one only goes into an
//   empty place, and any other change goes with the whole memory;
// - the whole memory starts with a message that empties the unit, so it goes out only when the editor holds a complete copy
//   that was read just before, and after a long message showed that the unit keeps up with the speed of a computer.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import * as M from './oberheim-dmx-memory.js';
import * as S from './oberheim-dmx-model.js';
import { simulate } from './oberheim-dmx-sim.js';

const { stateOf, itemAt } = M, { upTo } = S;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wireMs = (n) => n * 0.33;

export function makeDef(which) {
  const m = M.MODELS[which], NAME = m.name, ID = m.id, dmx = which === 'dmx';
  // the key that sends all: TEMPO on the DMX's own panel, marked MIDI SEND ALL on units with MIDI
  const ALL = dmx ? 'MIDI SEND ALL (the TEMPO key)' : 'MIDI SEND ALL', MODE = `set the ${dmx ? 'CASSETTE INTERFACE' : 'DATA STORAGE'} switch on the rear on`;
  const SHOWS = dmx ? 'CASSETTE MODE' : 'CASS', ERROR = dmx ? 'ERRORS IN DATA' : 'Err';
  const RING = dmx ? 250 : 56; // the bytes that wait in the unit while it works: a message no longer than this always gets through
  const gapAfter = (b) => (!M.isOwn(b) ? 0 : b[3] >= M.CMD.allSeq ? 40 : b[3] === M.CMD.begin ? 400 : m.gap), took = (b) => wireMs(b.length) + gapAfter(b);

  // ---------------------------------------------------------------- the memory: listen, send
  const listen = (api) => { const st = stateOf(api.g); return (st.waiting ??= hear(api).finally(() => { st.waiting = null; })); };
  function hear(api, first = 180000) {
    const tr = api.g.transport;
    if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
    api.toast(`Now on the ${NAME}, stopped: ${MODE}. When it shows ${SHOWS}, press ${ALL}. It sends for about ${dmx ? '10' : '5'} seconds or more.`, 'info', 20000);
    return new Promise((resolve, reject) => {
      let timer, off, got = null;
      const end = (f, x) => { clearTimeout(timer); off?.(); f(x); };
      const wait = (ms, text) => { clearTimeout(timer); timer = setTimeout(() => end(reject, new Error(text)), ms); };
      wait(first, `Nothing arrived. On the ${NAME}: ${MODE}, then press ${ALL}.`);
      off = tr.on('sysex', (raw) => {
        if (!M.isOwn(raw)) return;
        if (raw[3] === M.CMD.begin) got = [];
        if (!got) return;
        got.push(raw); wait(20000, `The ${NAME}'s memory arrived incomplete. Nothing was changed. Send it again.`);
        if (raw[3] !== M.CMD.end) return;
        try { end(resolve, M.parseAll(m, got)); } catch { end(reject, new Error(`The ${NAME}'s memory arrived damaged. Nothing was changed. Send it again.`)); }
      });
      if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel().forEach((x) => tr._reply(x, 300)); // demo mode: the key pressed
    });
  }
  const redraw = (g) => g.emit?.('groove-batch', { reload: true });
  function take(g, mem) {
    const st = stateOf(g);
    st.g = g; st.copy = mem; st.at = Date.now(); M.settle(st);
    g.setObjectData?.('memory', M.packAll(m, mem)); redraw(g);
    return st;
  }
  const readMemory = async (api) => take(api.g, await listen(api));

  async function transmit(api, msgs, words) {
    const g = api.g, demo = !!g.transport?.sim;
    for (let i = 0; i < msgs.length; i++) { g.setBusy?.((i + 1) / (msgs.length + 1), words); await g.client.send(Uint8Array.from(msgs[i])); }
    await sleep(demo ? 20 : took(msgs.at(-1)));
  }
  /** Can the unit keep up? A message as long as the longest one that will go out, into an empty place. -> true, or false to stop. */
  async function speedTest(api, mem, now) {
    const st = stateOf(api.g), longest = Math.max(...M.buildAll(m, mem).map((x) => x.length));
    if (longest <= Math.max(RING, st.fast ?? 0)) return true;
    const place = now.seqs.findLastIndex((d) => !d), n = Math.ceil((longest - 14) / 6), test = M.encodeSeq({ length: n, period: 75, unit: 48, beats: 4, hits: upTo(n).map((t) => ({ tick: t, voice: 0, level: 1 })) });
    if (place < 0 || M.usedBytes(now) + test.length > m.memory) return api.confirm('No room for the speed test', `Some ${NAME}s are too slow for long messages from a computer, and one that breaks off here leaves the ${NAME} empty. The test needs an empty sequence and ${test.length} free bytes. Go on without it?`, 'Send without the test');
    await transmit(api, [M.seqMessage(place, test)], 'Testing the speed');
    if (!(await api.confirm(`Does it show ${ERROR}?`, `The editor sent a test sequence into the empty ${M.nameOf('seqs', place)}. If the ${NAME} shows ${ERROR}, it is too slow for messages of this length: select Cancel, nothing of yours was changed. If it shows ${SHOWS}, go on.`, `It shows ${SHOWS}`))) { api.toast(`Nothing was sent. Press a number key on the ${NAME}; ${M.nameOf('seqs', place)} may hold test data: erase it there.`, 'warn', 12000); return false; }
    st.fast = longest;
    return true;
  }
  async function check(api, want) {
    const g = api.g;
    if (!(await api.confirm(`Does it show ${ERROR}?`, `Then it did not take everything: press a number key on it and send again. To be sure, select Check, and when it shows ${SHOWS} press ${ALL}: the editor compares what the ${NAME} holds.`, 'Check'))) return { checked: false, diff: [] };
    g.setBusy?.(1, `Waiting for the ${NAME}: ${ALL}`);
    const copy = await listen(api), diff = want(copy);
    if (diff.length) redraw(g); else { stateOf(g).sent = null; take(g, copy); } // not all there: the changes stay
    return { checked: true, diff };
  }
  /** Replace the whole memory. change(what it holds now) -> what it shall hold. */
  async function rewrite(api, { title, text, button, change }) {
    const g = api.g, st = stateOf(g);
    if (!(await api.confirm(title, `${text} First the ${NAME} sends its memory: after this, ${MODE} (stopped, MEMORY PROTECT off), then press ${ALL}. Then it takes the new one.`, button))) return null;
    try {
      g.setBusy?.(1, `Waiting for the ${NAME}: ${ALL}`);
      let now = await listen(api);
      // the last whole memory was not seen to arrive: compare, and offer what was there before it
      const missing = st.sent ? M.differences(st.sent, now).length : 0;
      if (missing && await api.confirm('The last send was not complete', `${missing} of its sequences and songs are not as they were sent. Use what the ${NAME} had before that send, with your changes? Cancel uses what it holds now.`, 'Use it')) now = st.before;
      const next = change(now), used = M.usedBytes(next);
      take(g, now);
      // into empty places, one by one: nothing else is touched
      const news = M.WHAT.flatMap((w) => next[w].flatMap((d, i) => (M.same(d, now[w][i]) ? [] : [[w, i, d, now[w][i]]])));
      if (!news.length) return { diff: [], checked: true };
      if (used > m.memory) throw new Error(`Too much for the ${NAME}: ${used - m.memory} bytes over. Clear or shorten sequences.`);
      if (news.every(([, , d, old]) => d && !old)) return await singles(api, news);
      if (!(await speedTest(api, next, now))) return null;
      const small = m.small && used > m.small && M.usedBytes(now) <= m.small ? ` This is ${used} bytes: a ${NAME} with the smaller memory holds ${m.small}.` : '';
      if (!(await api.confirm('Now the way back', `This empties the ${NAME} and sends everything: leave it and the cable alone for ${Math.ceil(M.buildAll(m, next).reduce((n, x) => n + took(x), 0) / 1000) + 1} seconds. If it breaks off, send again: the editor keeps everything.${small}`, 'Send'))) return null;
      st.before = now; st.sent = next;
      await transmit(api, M.buildAll(m, next), `Sending to the ${NAME}: do not touch it`);
      g.setBusy?.(0);
      return await check(api, (copy) => M.differences(next, copy));
    } finally { g.setBusy?.(0); }
  }
  /** Sequences first: a song may name them. */
  async function singles(api, list) {
    const g = api.g;
    try {
      await transmit(api, list.map(([w, i, d]) => (w === 'seqs' ? M.seqMessage : M.songMessage)(i, d)), `Sending to the ${NAME}: do not touch it`);
      g.setBusy?.(0);
      return await check(api, (copy) => list.filter(([w, i, d]) => !M.same(copy[w][i], d)).map(([w, i]) => M.nameOf(w, i)));
    } finally { g.setBusy?.(0); }
  }
  const outcome = (r) => (r.diff.length ? [`Read back different: ${r.diff.slice(0, 8).join(', ')}${r.diff.length > 8 ? ` and ${r.diff.length - 8} more` : ''}. The changes are kept here.`] : r.checked ? [] : ['Sent, not compared: the changes stay listed until Get all finds them on the unit.']);
  const pending = (api) => S.pendingItems(stateOf(api.g));
  async function sendChanges(api) {
    const list = pending(api), st = stateOf(api.g);
    if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
    const names = `${list.length} change${list.length === 1 ? '' : 's'}: ${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? '...' : ''}.`;
    const r = await rewrite(api, { title: `Send to the ${NAME}`, text: `${names} Everything else on it stays.`, button: 'Continue', change: (now) => M.merged(m, { ...st, copy: now }) });
    if (!r) return null;
    if (r.checked && !r.diff.length) api.toast('Sent and read back: the same.', 'good', 3000);
    return outcome(r);
  }

  // ---------------------------------------------------------------- the groove pages
  let shown = null; // the pickers get no api: the state of the device whose pages are open
  const openState = (api) => { shown = stateOf(api.g); shown.g = api.g; return shown; };
  const told = (what, st) => st && (st.copy || st[what].size);
  const slotText = (what, i) => `${M.nameOf(what, i)} ${told(what, shown) ? S.wordOf(what, itemAt(shown, what, i)) : ''}`.trim();
  const openSeq = (st, i) => { st.place.seqs = i; return S.seqModel(m, itemAt(st, 'seqs', i)); };
  const openSong = (st, i) => { st.place.songs = i; return S.songModel(itemAt(st, 'songs', i)); };
  const lost = (api, st, words) => { if (words && words !== st.said) api.toast(words, 'warn', 6000); st.said = words; };
  const channelOf = (ctx) => (ctx?.channel ?? 0) & 15;
  const groove = {
    pages: ['pattern', 'song'], ppq: M.TICKS,
    parts: [{ key: 'D', label: 'Drums', kind: 'drum' }],
    kits: () => S.kitOf(m), kitsLocal: true,
    audition: (_part, note, _vel, ctx) => (S.soundAt(m, note)?.plays ? [[0x90 | channelOf(ctx), note, 100], [0x80 | channelOf(ctx), note, 0]] : []),
    patterns: {
      label: 'Sequence', banks: [['S', 'Sequences']], count: m.seqs, slotLabel: (_b, i) => slotText('seqs', i),
      empty: () => S.seqModel(m, null),
      open: (api, _b, i) => openSeq(openState(api), i),
      read: async (api, _b, i) => { const st = openState(api); await readMemory(api); st.seqs.delete(i); return openSeq(st, i); },
      writable: () => true,
      keep: (api, _b, i, p) => {
        const st = openState(api), r = S.seqBytes(m, p);
        M.keep(st, 'seqs', i, r.data);
        lost(api, st, r.double ? 'Each drum plays one of its three buttons at a time: the lower one is kept.' : r.foreign ? `${r.foreign} notes no button plays are left out.` : '');
      },
      itemKey: (_b, i) => `seqs:${i}`,
      write: async (api, b, i, p) => { groove.patterns.keep(api, b, i, p); return (await sendChanges(api)) ?? []; },
      grids: [[12, '1/16'], [24, '1/8'], [16, '1/12'], [8, '1/24'], [6, '1/32'], [4, '1/48'], [3, '1/64'], [48, '1/4']],
      lengths: () => upTo(99).map((i) => [i + 1, `${i + 1} bar${i ? 's' : ''}`]),
      window: { bars: 4 }, limits: { grid: 1, velocity: [100, 100] },
      getTitle: () => `Read the ${NAME}'s memory again; this one as it is there`,
      note: () => `A hit has no velocity: each drum has three buttons, and plays one of them at a time. Time signature, tempo, copy and clear: Details.${dmx ? '' : ' The STRETCH rows sound only on a DX with the Stretch expansion.'}`,
    },
    songs: {
      label: 'Song', count: m.songs, slotLabel: (i) => slotText('songs', i),
      open: (api, i) => openSong(openState(api), i),
      read: async (api, i) => { const st = openState(api); await readMemory(api); st.songs.delete(i); return openSong(st, i); },
      keep: (api, i, s) => { const st = openState(api); M.keep(st, 'songs', i, S.songBytes(s, itemAt(st, 'songs', i))); },
      itemKey: (i) => `songs:${i}`,
      write: async (api, i, s) => { groove.songs.keep(api, i, s); if (!(await sendChanges(api))) throw new Error('Not sent.'); },
      patternChoices: (ctx) => { const st = stateOf(ctx); return upTo(m.seqs).map((n) => [n, `${M.nameOf('seqs', n)} ${told('seqs', st) ? S.wordOf('seqs', itemAt(st, 'seqs', n)) : ''}`.trim()]); },
      pattern: (api, v) => { const d = itemAt(openState(api), 'seqs', v); return d ? S.seqModel(m, d) : null; },
      stepPattern: (_step, p) => ({ ...p, tempo: M.inSong(p.period ?? 75, shown ? M.decodeSong(itemAt(shown, 'songs', shown.place.songs)).tempo : 0) }),
      repeats: null, maxSteps: M.MAX_PARTS, columns: [],
      slotNote: (_api, _i, s) => (s.tempo ? { text: `Tempo ${s.tempo > 0 ? '+' : ''}${s.tempo}`, title: 'As the unit shows it: + is faster, for every sequence in this song (Details)' } : null),
      note: 'Each part plays its sequence at that sequence\'s own tempo and time signature.',
    },
    transport: {
      tempo: { min: M.TEMPO[0], max: M.TEMPO[1], step: 1 }, clock: 'always',
      start: () => [[0xfa]], stop: () => [[0xfc]],
      unitNote: `The ${NAME} plays the sequence or song on its own display, not the one open here. MIDI can select only songs, on a stopped unit (Details, Select). It follows this tempo with its timing source on MIDI.`,
    },
    preview: {
      label: 'Editor plays', unitLabel: `${NAME} plays`, note: 'Editor plays: the sequence as it is here, as notes, with the notes the unit has by default.',
      prepare: async (api) => { openState(api); return false; }, channel: (part) => part.channel ?? 0,
    },
    batch: {
      pending, send: sendChanges, refresh: readMemory,
      age: (api) => { const st = stateOf(api.g); return st.copy ? { text: `Read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: `The ${NAME} says nothing when its memory changes. Get all reads it again` } : null; },
      empty: (api) => (stateOf(api.g).copy ? null : `Not read yet: press Get all, then on the stopped ${NAME} ${MODE} and press ${ALL}.`),
      note: `Reads the ${NAME}, puts your changes in and sends them: alone into empty places, else with its whole memory.`,
    },
  };

  // ---------------------------------------------------------------- the whole memory
  const counts = (mem) => M.WHAT.map((w) => mem[w].filter(Boolean).length);
  const title = (d) => { const c = counts(M.unpackAll(m, d)); return `${c[0]} sequences, ${c[1]} songs`; };
  const fact = (key, label, of, help) => ({ key, label, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => { let t = '?'; try { t = of(M.unpackAll(m, d)); } catch { /* shown as ? */ } return { options: [[0, String(t)]] }; } });
  const whole = (api, words, change) => rewrite(api, { ...words, button: 'Continue', change }).then((r) => { if (r) api.toast(outcome(r)[0] ?? 'Sent and read back: the same.', r.checked && !r.diff.length ? 'good' : 'warn', 6000); });
  const replaceAll = (api) => { const mem = M.unpackAll(m, api.data); return whole(api, { title: 'Replace everything', text: `Replaces all sequences and songs on the ${NAME} with this memory (${title(api.data)}).` }, () => mem); };
  const putBack = (api) => { const mem = stateOf(api.g).before; if (!mem) { api.toast(`The whole memory was not sent to the ${NAME} since it was connected.`, 'info', 4000); return null; } return whole(api, { title: 'Put back', text: `Replaces everything on the ${NAME} with the memory it had before the last send.` }, () => mem); };
  const init = () => M.packAll(m, M.emptyMemory(m)), good = (d) => { try { M.unpackAll(m, d); return true; } catch { return false; } };
  const memory = {
    key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', init, autoLoad: false, fetchOnOpen: false, notLive: true, cols: 3, name: () => '',
    params: [
      fact('seqs', 'Sequences', (x) => `${counts(x)[0]} of ${m.seqs}`, 'Sequences that exist'), fact('songs', 'Songs', (x) => `${counts(x)[1]} of ${m.songs}`, 'Songs with parts'),
      fact('free', 'Free', (x) => { const n = m.memory - M.usedBytes(x); return n < 0 ? `${-n} bytes too many to send` : `${n} bytes`; }, `Of ${m.memory} bytes${m.small ? ` (a ${NAME} with the smaller memory has ${m.small})` : ''}. Each step with a hit takes 3 bytes`),
    ],
    fetch: async (api) => { await readMemory(api); return api.g.objectData.memory; },
    note: 'All sequences and songs, as read. Save it in the Branch Library before big changes.',
    actions: [
      { label: `Replace everything on the ${NAME}`, title: 'Send this whole memory: it replaces all sequences and songs', needs: 'reply', sends: true, run: replaceAll },
      { label: 'Put back', title: `Send the memory the ${NAME} had before the last send from here`, needs: 'reply', sends: true, run: putBack },
    ],
    toSyx: (d) => M.split(d),
    fromSyx: (msgs) => { try { return M.packAll(m, M.parseAll(m, msgs)); } catch { return null; } },
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: title(d), extra: { family: `${ID}-memory`, model: ID, memory: toBase64(d), match: hashBytes(d) } }),
    fromCommon: (c, base) => {
      const r = emptyReport(), d = c?.extra?.family === `${ID}-memory` && c.extra.memory ? fromBase64(c.extra.memory) : null;
      if (d && good(d)) { r.mapped.push('all of it'); return { data: d, report: r }; }
      r.dropped.push('Sequences and songs of another model (they do not translate as a whole; a MIDI file on the Pattern page does)');
      return { data: Uint8Array.from(base?.length ? base : init()), report: r };
    },
  };

  // ---------------------------------------------------------------- monitor text, library, what must not go out
  const singular = { seqs: 'sequence', songs: 'song' };
  function describe(raw) {
    const x = M.parse(raw);
    if (!x) return null;
    if (x.error) return `${NAME} data, damaged (${x.error})`;
    if (x.command === M.CMD.begin) return `${NAME} memory starts (it empties the unit that takes it)`;
    return x.command === M.CMD.end ? `${NAME} memory ends` : `${NAME} ${M.nameOf(x.what, x.n)}: ${S.wordOf(x.what, x.data)}`;
  }
  function libraryItems(msgs) {
    const own = msgs.filter(M.isOwn), out = [], alone = own.filter((r) => r[3] === M.CMD.seq || r[3] === M.CMD.song), all = own.filter((r) => !alone.includes(r));
    if (all.length) { let data = null; try { data = M.packAll(m, M.parseAll(m, all)); } catch { /* shown as damaged */ } out.push(data ? { key: 'memory', label: 'Whole memory', name: title(data), object: 'memory', data, msgs: all } : { key: 'damaged', label: 'Memory, damaged', name: '', object: null, msgs: all }); }
    alone.forEach((raw, i) => { const x = M.parse(raw); out.push({ key: `s${i}`, label: x.error ? 'Damaged data' : M.nameOf(x.what, x.n), name: x.error ? '' : S.wordOf(x.what, x.data), object: null, msgs: [raw] }); });
    return out;
  }
  /** Messages that break the unit's memory. */
  function neverSend(raw) {
    const x = M.parse(raw);
    if (!x) return null;
    if (x.error || !M.fits(m, x)) return `damaged data for the ${NAME}: it can break its memory`;
    if (x.command !== M.CMD.seq && x.command !== M.CMD.song) return null;
    if (!x.data) return `an empty ${singular[x.what]}: alone it breaks the ${NAME}'s memory`;
    return `a single ${singular[x.what]}: it is only safe in an empty place. Send it from the Pattern or Song page`;
  }
  const sendQuestion = (msgs) => {
    const own = msgs.filter(M.isOwn); if (!own.length) return null;
    if (own.some((r) => r[3] === M.CMD.begin)) {
      let ok = true; try { M.parseAll(m, own); } catch { ok = false; }
      return { title: 'Replace everything', ok: 'Replace everything', text: `This empties the ${NAME} and replaces all its sequences and songs. It takes them stopped, with ${SHOWS} on its display and MEMORY PROTECT off.${ok ? '' : ' This file is damaged or incomplete: do not send it.'} The Memory page sends it with a speed test and a check.` };
    }
    return null; // single ones are left out (neverSend)
  };
  const rear = dmx ? 'the CASSETTE INTERFACE switch on the rear panel' : 'the DATA STORAGE switch on the rear panel';

  const def = {
    coverage: `Edits all sequences and songs of the ${NAME}${dmx ? '' : ' (units with MIDI: OS 2.02, or 3.01 with the later MIDI kit)'} in the editor's copy of its memory, with the time signature, tempo and all three buttons of each drum. The unit sends and takes that memory only in its ${dmx ? 'cassette' : 'data storage'} mode: the editor says what to press. Its MIDI settings and the notes of its drums cannot be reached over MIDI. ${dmx ? 'Made from OS 4.01 and checked with it' : 'Made from OS 2.02 and 3.01 and checked with both'} in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x10] }, deviceId: false, identity: false, gapAfter,
    unitSetup: [
      { name: dmx ? 'CASSETTE INTERFACE' : 'DATA STORAGE', value: 'on, to read or send', required: true, where: 'rear panel', need: 'reading and sending sequences and songs.', more: `Stop the ${NAME} first. It shows ${SHOWS}. Set it off again to play.` },
      { name: 'MEMORY PROTECT', value: 'off, to send', required: true, where: 'rear panel', need: 'sending sequences and songs.' },
      { name: ALL, value: 'press it when the editor asks', required: true, where: `with ${rear} on`.slice(0, 90), need: 'reading its memory.', more: 'Nothing on MIDI can ask for it.' },
      dmx ? { name: 'OMNI MODE', value: 'on, or RCV CHAN as here', where: 'the edit functions that show OMNI MODE and RCV CHAN', need: 'playing it from the editor.' } : { name: 'EDIT 09 OMNI MODE', value: 'On, or EDIT 07 as the channel here', where: '[EDIT], then the number', need: 'playing it from the editor.' },
      dmx ? { name: 'MIDI CLOCK', value: 'the clock source', where: 'the edit function that shows DMX CLOCK, EXT CLOCK or MIDI CLOCK', need: 'the tempo of the editor when the unit plays.' } : { name: 'EDIT 01 TIMING SOURCE', value: 'MIDI', where: '[EDIT], then the number', need: 'the tempo of the editor when the unit plays.' },
      dmx ? { name: 'MIDI SONG', value: 'on', where: 'the edit function that shows MIDI SONG', need: 'selecting a song from the editor.' } : { name: 'EDIT 12 SONG CHANGES', value: 'On', where: '[EDIT], then the number', need: 'selecting a song from the editor.' },
    ],
    describe, recognise: (raw) => { const x = M.parse(raw); return !!x && !x.error; }, isOwn: M.isOwn, isRequest: () => false,
    simulate: () => simulate(m), libraryItems, sendQuestion, neverSend, skipOnSend: neverSend, groove, objects: [memory],
    pages: [{
      key: 'dmx-details', label: 'Details', icon: '☰',
      view: (root, g) => {
        let v = null, gone = false;
        import('./oberheim-dmx-details.js').then((x) => { if (!gone) v = x.detailsPage(root, g, def, m); }).catch((err) => g.error?.(err, 'Details'));
        return { destroy: () => { gone = true; v?.destroy?.(); } };
      },
    }],
    panelDump: { text: `With it stopped ${MODE}, then press ${ALL}`, quiet: 8000, expect: m.seqs + m.songs + 2 },
    midiNotes: [
      `Notes ${dmx ? '36-62' : '36-59'} play the drums by default; the unit can give them other notes. Velocity does nothing.`,
      `Song select 0-${m.songs - 1} selects a song while it is stopped. No message selects a sequence.`,
      'Start, Stop and MIDI clock with the timing source on MIDI. Omni on and off (controllers 125 and 124) change its omni mode.',
      dmx ? 'A fault of OS 4.01: one sequence or song (SEND ONE) that arrives in a place that is not empty damages others. The editor avoids this.' : 'A fault of its OS: one long sequence (SEND ONE) that arrives in a place that is not empty can lose data. The editor avoids this.',
      'Do not send an empty place with SEND ONE: it breaks the memory of the unit that takes it.',
    ],
  };
  def._test = { stateOf, listen, readMemory, rewrite, sendChanges, pending, memory, groove, libraryItems, neverSend, model: m };
  return def;
}
