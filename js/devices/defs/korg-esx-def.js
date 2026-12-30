// The editor of the Korg ESX-1 and EMX-1 (korg-esx1.js, korg-emx1.js): one definition for both, from what korg-esx-data.js says
// of a unit. docs/devices/korg-esx1.md, korg-emx1.md. korg-esx-pages.js: the pages Song events and (ESX-1) Samples.
//
// How a pattern is stored: it goes to the unit as the pattern being edited (40), then "write into nnn" (11). A pattern is read
// by selecting it (bank select, program change) and asking for the pattern being edited (10), or with its whole bank (1C).
// The unit takes program changes only in Pattern mode and says nothing otherwise: readPattern() finds that out.
import { toast } from '../../core/ui/dom.js';
import * as B from './korg-esx-data.js';
import { translator } from './korg-esx-translate.js';
import { esxSim } from './korg-esx-sim.js';
import { choosePattern, hinted } from '../generic/groove/keep.js';

const { upTo, PATTERNS, SONGS, SONG_HEAD, patternLabel, songLabel, u16, put16 } = B;
const WRITTEN = 0x21, NOT_WRITTEN = 0x22, TAKEN = 0x23, REFUSED = 0x24, WRONG = 0x26, BAD = [NOT_WRITTEN, REFUSED, WRONG];
const DUMPS = [0x40, 0x4c, 0x58, 0x57, 0x51];
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const slotOf = (bank, i) => bank * 64 + i;

export function esxDef(D, texts) {
  const { M, fnOf, is, name: NAME } = D, T = translator(D);

  // ---------------------------------------------------------------- what the editor holds of a unit
  const states = new WeakMap(), nowhere = {};
  /** x: the device or its ctx. patterns: number -> bytes as read; songs: all 64 as read; edits, songEdits: changed here, not sent. */
  function stateOf(x) {
    const key = x?.loadedKeys ?? x?.loaded ?? nowhere;
    if (!states.has(key)) states.set(key, { patterns: new Map(), songs: null, edits: new Map(), songEdits: new Map(), at: 0, told: 0 });
    return states.get(key);
  }
  const patternAt = (st, i) => st.edits.get(i) ?? st.patterns.get(i) ?? null, songAt = (st, i) => st.songEdits.get(i) ?? st.songs?.[i] ?? null;
  const keepEdit = (map, i, d, was) => { if (same(d, was)) map.delete(i); else map.set(i, d); }, keepSong = (st, i, d) => keepEdit(st.songEdits, i, d, st.songs?.[i]);
  /** The global settings, when they were read (channels, note and control numbers), or null. */
  const globalOf = (x) => { const c = x?.ctx ?? x; return c?.loaded?.has?.('global') && c.data?.global ? c.data.global : null; };

  // ---------------------------------------------------------------- reading and writing
  const clientOf = (api) => api.g?.client ?? api.client;
  const REFUSED_TEXT = `The ${NAME} refused. Stop it, write or leave a new recording, and set Protect to Off (Global mode).`;
  /** One message and the unit's answer. */
  async function ask(api, bytes, want, timeout = 6000, opts = {}) {
    let r;
    try { r = await clientOf(api).request(bytes, { match: (_m, raw) => is(want, ...BAD)(raw), timeout, ...opts }); } catch (err) {
      if (/No reply/.test(err?.message ?? '')) throw new Error(`The ${NAME} did not answer. Check its MIDI channel, its MIDI filter (E: O) and both MIDI cables.`);
      throw err;
    }
    if (r?.superseded) return null;
    const raw = Uint8Array.from(r.raw ?? r), fn = fnOf(raw);
    if (fn === want) return raw;
    throw new Error(fn === REFUSED ? REFUSED_TEXT : fn === NOT_WRITTEN ? `The ${NAME} did not write it. Set Protect to Off (Global mode).` : `The ${NAME} did not understand the message.`);
  }
  const read = async (api, bytes, want, timeout) => { const d = D.dump(await ask(api, bytes, want, timeout)); if (!d) throw new Error(`The answer of the ${NAME} was damaged. Read it again.`); return d; };
  const readEdit = (api) => read(api, M.askPattern(api.ctx), 0x40), sendEdit = (api, d) => ask(api, M.pattern(api.ctx, d), TAKEN);
  const select = (api, i) => clientOf(api).send(M.select(api.ctx, i));
  const all = (data, size) => upTo(data.length / size).map((i) => data.slice(i * size, (i + 1) * size));
  const readBank = async (api, b) => { const list = all(await read(api, M.askBank(api.ctx, b), 0x4c, 160000), D.PATTERN), st = stateOf(api.g); list.forEach((d, i) => st.patterns.set(slotOf(b, i), d)); return list; };
  const readSongs = async (api) => { const list = D.songsOf(await read(api, M.askSongs(api.ctx), 0x57, 120000)); stateOf(api.g).songs = list; return list; };

  /** Pattern i: selected on the unit, then read. A changed pattern that was not written there is lost, as at its dial. */
  async function readPattern(api, i) {
    const st = stateOf(api.g), before = await readEdit(api), go = async () => { await select(api, i ^ 1); await select(api, i); return readEdit(api); };
    let d = await go();
    if (same(d, before)) {
      // the same pattern again, or the unit took no program change: mark the pattern being edited and look once more
      const mark = Uint8Array.from(before); mark[9] ^= 0x01;
      await sendEdit(api, mark);
      d = await go();
      if (same(d, mark)) { await sendEdit(api, before); throw new Error(`The ${NAME} selects a pattern only in Pattern mode, with P: O in its MIDI filter. Press its Pattern key, then read again.`); }
    }
    st.patterns.set(i, d);
    return d;
  }
  async function readAll(api) {
    const st = live(api);
    try {
      for (const b of upTo(4)) { api.g.setBusy?.(1, `Reading patterns ${patternLabel(b * 64)} to ${patternLabel(b * 64 + 63)}: ${b + 1} of 4`); await readBank(api, b); }
      api.g.setBusy?.(1, 'Reading the songs'); await readSongs(api); st.at = Date.now();
    } finally { api.g.setBusy?.(0); }
  }
  /** Pattern i written into the unit and read back. */
  async function writePattern(api, i, was) {
    const d = D.filled(was);
    await sendEdit(api, d); await ask(api, M.writePattern(api.ctx, i), WRITTEN);
    const back = await readEdit(api);
    stateOf(api.g).patterns.set(i, back); api.g.setObjectData?.('pattern', back, { fromUnit: true });
    return same(back, d);
  }
  async function writeSong(api, i, d) {
    const st = stateOf(api.g);
    await ask(api, M.song(api.ctx, d), TAKEN, 60000); await ask(api, M.writeSong(api.ctx, i), WRITTEN, 10000);
    const back = await read(api, M.askSong(api.ctx), 0x58, 60000);
    if (st.songs) st.songs[i] = back;
    return same(back, d);
  }

  // ---------------------------------------------------------------- changes waiting for Send
  const pending = (api) => {
    const st = stateOf(api.g), known = (was) => (was ? '' : 'the unit\'s own was not read');
    return [
      ...[...st.edits].sort((a, b) => a[0] - b[0]).map(([i, d]) => ({ key: `pattern:${i}`, label: `Pattern ${patternLabel(i)}`, detail: known(st.patterns.get(i)) || D.patternWord(d), undo: () => st.edits.delete(i) })),
      ...[...st.songEdits].sort((a, b) => a[0] - b[0]).map(([i, d]) => ({ key: `song:${i}`, label: songLabel(i), detail: known(st.songs) || D.songWord(d), undo: () => st.songEdits.delete(i) })),
    ];
  };
  async function sendChanges(api) {
    const st = stateOf(api.g), list = pending(api), lines = [];
    if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
    const names = list.slice(0, 8).map((x) => x.label).join(', ');
    if (!(await api.confirm(`Send to the ${NAME}`, `This replaces ${names}${list.length > 8 ? ` and ${list.length - 8} more` : ''} on the ${NAME}. Protect must be Off.`, 'Send'))) return null;
    try {
      for (const [i, d] of [...st.edits]) { api.g.setBusy?.(1, `Writing pattern ${patternLabel(i)}`); if (await writePattern(api, i, d)) st.edits.delete(i); else lines.push(`Pattern ${patternLabel(i)} read back different.`); }
      for (const [i, d] of [...st.songEdits]) { api.g.setBusy?.(1, `Writing ${songLabel(i)}`); if (await writeSong(api, i, d)) st.songEdits.delete(i); else lines.push(`${songLabel(i)} read back different.`); }
    } finally { api.g.setBusy?.(0); }
    if (!lines.length) api.toast('Written and read back: the same.', 'good', 3000);
    return lines;
  }

  // ---------------------------------------------------------------- pattern
  const sayRefused = (st) => { if (typeof document === 'undefined' || Date.now() - st.told < 5000) return; st.told = Date.now(); toast(REFUSED_TEXT, 'warn', 6000); };
  const edits = (ctx) => { if (ctx) stateOf(ctx).unitEdited = true; };
  const whole = (ctx, d) => edits(ctx) ?? Object.assign([M.pattern(ctx, d)], { sendKey: 'pattern:all' }); // only the latest waits in the queue
  const lastStep = (d) => 16 * B.lengthOf(d), nameField = (help) => ({ length: 8, get: B.nameOf, set: B.setName, help });
  const LANES = { '': 'Step', Note: 'Note', Gate: 'Gate' }, HINTS = { '': 'On: the part plays at this step.', Note: 'The note of this step.', Gate: 'How long the note sounds, in steps.' };
  const steps = (group) => [0, 64].map((s) => ({ group: B.half(group, s), wide: true })), stepCards = (info) => Object.fromEntries(Object.entries(info).flatMap(([k, v]) => [[k, v], [k + B.LATER, v]]));
  const groupsOf = (p) => { const N = p.name; return [N, ...['Oscillator', 'Filter', 'Modulation'].map((g) => `${N} ${g}`)].filter((g) => D.PATTERN_PARAMS.some((x) => x.group === g)); };
  const pattern = {
    key: 'pattern', page: 'Pattern settings', icon: '▦', label: 'Pattern', size: D.PATTERN, init: D.initPattern, autoLoad: true, params: D.PATTERN_PARAMS, cols: 2, name: B.nameOf, nameField: nameField('Up to 8 letters, digits and signs. The change goes with the whole pattern.'), category: () => 'none', patchKinds: ['rhythm'],
    sections: [{ key: 'pattern', label: 'Pattern' }, ...D.parts.map((p, n) => ({ key: `p${n}`, label: p.name })), { key: 'accent', label: 'Accent' }, ...[0, 1, 2].map((i) => ({ key: `m${i}`, label: `Motion ${8 * i + 1}-${8 * i + 8}` }))],
    layout: [{ group: 'Pattern' }, { group: 'Arpeggiator' }, { group: 'Effects' }, { group: 'FX 1' }, { group: 'FX 2' }, { group: 'FX 3' }, ...D.parts.flatMap((p) => [...groupsOf(p).map((group) => ({ group })), ...steps(`Steps ${p.name}`)]), ...D.accents.flatMap((a) => [{ group: a.name }, ...steps(`Steps ${a.name}`)]), ...upTo(B.MOTIONS).flatMap((i) => steps(`Motion ${i + 1}`))],
    groupInfo: stepCards({
      ...Object.fromEntries(D.parts.map((p) => [`Steps ${p.name}`, { note: p.k.notes ? 'Step: the part plays its Note for the time of Gate.' : p.k.gates ? 'Step: the input sounds for the time of Gate.' : 'Step: the part plays.', steps: { lanes: LANES, hints: HINTS, end: lastStep } }])),
      ...Object.fromEntries(D.accents.map((a) => [`Steps ${a.name}`, { note: 'Step: accented, in the parts with Accent on.', steps: { lanes: { '': 'Accent' }, end: lastStep } }])),
      ...Object.fromEntries(upTo(B.MOTIONS).map((i) => [`Motion ${i + 1}`, { note: 'Each step sets a value of Setting. Off: none. Heard with Motion Seq on in that part.', steps: { lanes: { '': 'Value' }, end: lastStep, zero: { '': -1 } } }])),
    }),
    note: `The pattern being edited on the ${NAME}. Changes are heard while it is stopped. Store keeps them.`,
    needs: ['sysex', 'reply'],
    fetch: readEdit,
    sendParam: (p, _v, d, ctx) => edits(ctx) ?? ((p.live && D.liveOf(d, p.live[0], p.live[1], globalOf(ctx))) || whole(ctx, d)),
    sendAll: { label: `Send to the ${NAME}`, title: 'Send the whole pattern as the pattern being edited (not stored)', memory: false, build: (d, ctx) => whole(ctx, d) },
    toSyx: (d, ctx) => M.pattern(ctx, d),
    fromSyx: (msgs) => { const m = msgs.find(is(0x40)); return m ? D.dump(m) : null; },
    receive: (raw, d, ctx) => {
      if ((raw[0] & 0xf0) === 0xc0) { ctx?.loaded?.delete?.('pattern'); if (ctx) stateOf(ctx).unitEdited = false; return null; } // another pattern was selected at its dial
      if (fnOf(raw) === REFUSED) sayRefused(stateOf(ctx));
      if (fnOf(raw) === 0x40) return D.dump(raw);
      return heard(raw, d, globalOf(ctx));
    },
    actions: [{ label: 'Init', title: 'An empty pattern to start from (not sent until you change something or select Send)', run: (api) => { api.setData(D.initPattern()); } }],
    multi: {
      page: false, label: 'Parts', mixerLabel: 'Mixer', mixerNote: `The pattern being edited on the ${NAME}. Mutes are kept in it.`, count: D.PARTS, section: (i) => `p${i}`, partLabel: (i) => D.parts[i].name,
      columns: [{ label: D.X ? 'Sample' : 'Waveform', params: D.X ? ['Sample'] : ['Waveform'], role: 'patch' }, { label: 'Pitch', params: ['Pitch', 'Synth Tune'] }, { label: 'FX Send', params: ['FX Send'] }, { label: 'FX', params: ['FX Select'] }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Mute', params: ['Mute'], role: 'mute' }],
    },
    slots: {
      label: 'Patterns', banks: upTo(4).map((b) => [b, 'ABCD'[b]]), count: 64, slotLabel: (b, i) => patternLabel(slotOf(b, i)), name: D.patternWord, needs: ['sysex', 'reply'], storeNeeds: ['sysex', 'reply'],
      note: () => `Reading a pattern selects it on the ${NAME}, in Pattern mode. Store needs Protect at Off.`,
      recall: (b, i, ctx) => { ctx?.loaded?.delete?.('pattern'); return [M.select(ctx, slotOf(b, i))]; },
      fetch: (api, b, i) => readPattern(api, slotOf(b, i)),
      scanNote: () => `The ${NAME} sends 64 patterns at once: about ${Math.round(D.PATTERN * 64 * 8 / 7 / 3125 / 10) * 10} seconds.`,
      scanBank: async (api, bank, onName) => (await readBank(api, bank)).forEach((d, i) => onName(i, D.patternWord(d))),
      store: (b, i, ctx, d) => { const n = slotOf(b, i); stateOf(ctx).patterns.set(n, D.filled(d)); return Object.assign([M.pattern(ctx, d), M.writePattern(ctx, n)], { sendKey: null }); },
    },
    toCommon: T.patternToCommon, fromCommon: T.patternFromCommon,
  };
  /** A knob or key of the unit (NRPN in three messages, or one control change). */
  const nrpn = {};
  function heard(raw, d, gl) {
    if ((raw[0] & 0xf0) !== 0xb0 || !d) return null;
    const ch = raw[0] & 15, st = nrpn[ch] ??= [0, 0], e = Uint8Array.from(d);
    if (raw[1] === 99) { st[0] = raw[2]; return null; } if (raw[1] === 98) { st[1] = raw[2]; return null; } if ([0, 32].includes(raw[1])) return null;
    return D.takeLive(e, ch, raw[1] === 6 ? st[0] << 7 | st[1] : null, raw[1], raw[2], gl) && !same(e, d) ? e : null;
  }

  // ---------------------------------------------------------------- song (its steps: the page Song; its events: Song events)
  const fact = (key, label, of, help) => ({ key, label, help, group: 'Song', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, String(of(d))]] }) });
  const goodSong = (d) => d?.length >= SONG_HEAD && (d.length - SONG_HEAD) % 8 === 0 && u16(d, 14) === D.eventsOf(d);
  const song = {
    key: 'song', page: 'Current song', icon: '♫', label: 'Current song', size: SONG_HEAD, init: D.initSong, autoLoad: false, cols: 3, name: B.nameOf, nameField: nameField('Up to 8 letters, digits and signs.'),
    params: [...D.SONG_PARAMS, fact('length', 'Positions', D.songLength), fact('events', 'Events', D.eventsOf, 'Recorded notes, knob moves, mutes and tempo. See Song events.')],
    note: `The song the ${NAME} holds for editing. A song selected on the unit comes here when you press its Play key. The Song page edits all 64 songs.`,
    needs: ['sysex', 'reply'],
    fetch: (api) => read(api, M.askSong(api.ctx), 0x58, 60000),
    sendParam: (_p, _v, d, ctx) => Object.assign([M.song(ctx, d)], { sendKey: 'song:all' }),
    sendAll: { label: `Send to the ${NAME}`, title: 'Send the whole song as the song being edited (not stored)', memory: false, build: (d, ctx) => Object.assign([M.song(ctx, d)], { sendKey: 'song:all' }) },
    toSyx: (d, ctx) => M.song(ctx, d), fromSyx: (msgs) => { const m = msgs.find(is(0x58)); return m ? D.dump(m) : null; },
    receive: (raw) => (fnOf(raw) === 0x58 ? D.dump(raw) : null),
    slots: {
      label: 'Songs', banks: [[0, 'Internal']], count: SONGS, slotLabel: (_b, i) => songLabel(i), name: D.songWord, needs: ['sysex', 'reply'], storeNeeds: ['sysex', 'reply'],
      note: () => 'Store needs Protect at Off.',
      recall: (_b, i) => [M.selectSong(i)],
      fetch: async (api, _b, i) => { const d = (await readSongs(api))[i]; await ask(api, M.song(api.ctx, d), TAKEN, 60000); return d; },
      scanBank: async (api, _b, onName) => (await readSongs(api)).forEach((d, i) => onName(i, D.songWord(d))),
      store: (_b, i, ctx, d) => { const st = stateOf(ctx); if (st.songs) st.songs[i] = Uint8Array.from(d); return Object.assign([M.song(ctx, d), M.writeSong(ctx, i)], { sendKey: null }); },
    },
    ...T.native('song', (d) => `${NAME} song ${D.songWord(d)}`, D.initSong, goodSong),
  };

  // ---------------------------------------------------------------- global settings
  const global = {
    key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: B.GLOBAL, init: D.initGlobal, autoLoad: true, notLive: true, params: D.GLOBAL_PARAMS, cols: 2, name: () => '', mainlib: false,
    sections: [{ key: 'main', label: 'Settings' }, { key: 'sets', label: 'Pattern Set' }],
    layout: [{ group: 'MIDI' }, { group: 'MIDI ch' }, { group: 'Unit' }, { group: 'Drum Note No.' }, { group: 'CC Assign', wide: true }, ...upTo(8).map((i) => ({ group: `Pattern Set ${i + 1}`, wide: true }))],
    groupInfo: {
      'Drum Note No.': { note: 'Each part plays on its note and sends it.' }, 'CC Assign': { note: 'The control changes that the knobs send and take. A number used twice is not used for live changes here.' },
      ...Object.fromEntries(upTo(8).map((i) => [`Pattern Set ${i + 1}`, { note: 'The patterns that step keys 1 to 16 select.', steps: false }])),
    },
    note: `Send puts these settings in the ${NAME} at once. To keep them after power-off, write them on the unit (Write key in Global mode).`,
    needs: ['sysex', 'reply'],
    fetch: (api) => read(api, M.askGlobal(api.ctx), 0x51),
    sendAll: { label: `Send to the ${NAME}`, title: 'Send the global settings: the unit uses them at once', memory: true, build: (d, ctx) => [M.global(ctx, d)] },
    toSyx: (d, ctx) => M.global(ctx, d), fromSyx: (msgs) => { const m = msgs.find(is(0x51)); return m ? D.dump(m) : null; },
    receive: (raw) => (fnOf(raw) === 0x51 ? D.dump(raw) : null),
  };

  // ---------------------------------------------------------------- the groove pages: Pattern, Song, Mixer
  const EDIT = 'E', BANKS = [[EDIT, 'Being edited'], ...upTo(4).map((b) => [b, 'ABCD'[b]])];
  const model = (api, d) => D.toModel(d, globalOf(api.g)), editData = (api) => api.g.objectData?.pattern ?? D.initPattern();
  let left = '', kitData = null; // kitData: the pattern whose sounds the rows name
  const bytesOf = (p, base) => {
    const r = D.fromModel(p, base), said = [r.other ? `${r.other} notes that no part has are left out.` : '', r.more ? `${r.more} notes left out: a part plays one note at a time.` : ''].filter(Boolean).join(' ');
    if (said && said !== left && typeof document !== 'undefined') toast(said, 'warn', 5000);
    left = said; return r.data;
  };
  const open = (api, bank, i) => { const d = bank === EDIT ? editData(api) : patternAt(stateOf(api.g), slotOf(bank, i)); kitData = d; return d ? model(api, d) : null; };
  /** The pattern sent as the one being edited: one at a time, only the latest waits. */
  function sendLive(api, d) { edits(api.g);
    api.g.setObjectData('pattern', d);
    ask(api, M.pattern(api.ctx, d), TAKEN, 6000, { key: 'pattern:all' }).catch((err) => { if (!err?.cancelled && api.g.connected !== false) sayRefused(stateOf(api.g)); });
  }
  const slotWord = (st, bank, i) => { const d = patternAt(st, slotOf(bank, i)); return `${patternLabel(slotOf(bank, i))}${d ? ` ${D.patternWord(d)}` : ''}`; };
  let shown = null; // the pickers get no api: the state of the device whose pages are open
  const live = (api) => { shown = stateOf(api.g); return shown; };
  const played = { before: null, dests: [], gl: null };
  /** Motion value v of setting `id`, as a message. */
  function motionMsg(id, v, gl) {
    const x = D.DESTS.find((y) => y.id === id); if (!x || x.accent !== undefined) return [];
    if (x.fx === undefined && !D.melodic(x.n)) return [M.nrpn(gl ? D.chOfPart(gl, x.n) : 9, D.nrpn + id, v)];
    if (!gl) return [];
    const d = D.initPattern(), n = x.fx === undefined ? x.n : `fx${x.fx >> 1}`, key = x.fx === undefined ? x.k : 1 + (x.fx & 1), m = D.liveOf(d, n, key, gl);
    if (!m) return []; const out = Uint8Array.from(m); out[out.length - 1] = v & 127; return [out];
  }
  // it is not proven that the unit tells when its dial chooses another pattern: the message goes at every Start.
  // stateOf().unitEdited: the editor changed the pattern being edited since
  const play = choosePattern({
    slot: (bank, i) => (bank === EDIT ? null : slotOf(bank, i)), edited: (api) => !!stateOf(api.g).unitEdited,
    text: (n) => `The ${NAME} goes to ${patternLabel(n)} as it is stored there. Changes to its pattern that were not written there are lost.`,
    select: async (api, n) => { api.ctx.loaded?.delete?.('pattern'); await select(api, n); stateOf(api.g).unitEdited = false; },
  });
  const groove = {
    pages: ['pattern', 'song', 'mixer'], ppq: 4 * B.TICKS, kitsLocal: true,
    parts: D.modelParts(null),
    kits: (_kit, api) => ({ key: 'parts', label: 'Parts', get map() { const d = kitData ?? D.initPattern(), notes = D.rowNotes(globalOf(api?.g)); return D.drumRows.map((n, i) => { const word = D.soundOf(d, n), sound = word === D.parts[n].name ? '' : word; return { note: notes[i], pad: D.parts[n].name, sound, label: `${D.parts[n].name} ${sound}`.trim() }; }); } }),
    patterns: {
      label: 'Pattern', banks: BANKS, count: (bank) => (bank === EDIT ? 1 : 64),
      slotLabel: (bank, i) => (bank === EDIT ? `On the ${NAME} now` : shown ? slotWord(shown, bank, i) : patternLabel(slotOf(bank, i))),
      empty: () => D.toModel(D.initPattern()),
      autoRead: 'groove-read', autoKey: (bank, i) => `${bank}:${i}`, play,
      open: (api, bank, i) => { live(api); return open(api, bank, i); },
      read: async (api, bank, i, { auto = false } = {}) => {
        if (auto && bank !== EDIT) throw hinted(`Select Get to read this pattern. The ${NAME} then goes to it, and unsaved changes there are lost`);
        const st = live(api);
        if (bank === EDIT) { api.g.setObjectData('pattern', await readEdit(api), { fromUnit: true }); return open(api, bank, i); }
        const d = await readPattern(api, slotOf(bank, i));
        st.edits.delete(slotOf(bank, i)); api.g.setObjectData('pattern', d, { fromUnit: true });
        return open(api, bank, i);
      },
      keep: (api, bank, i, p) => {
        const st = live(api);
        if (bank === EDIT) { kitData = bytesOf(p, editData(api)); sendLive(api, kitData); return; }
        const n = slotOf(bank, i), d = bytesOf(p, patternAt(st, n) ?? D.initPattern());
        keepEdit(st.edits, n, d, st.patterns.get(n)); kitData = d;
      },
      itemKey: (bank, i) => (bank === EDIT ? 'edit' : `pattern:${slotOf(bank, i)}`),
      write: async (api, bank, i, p) => { groove.patterns.keep(api, bank, i, p); return bank === EDIT ? [] : (await sendChanges(api)) ?? []; },
      writable: () => true,
      grids: [[B.TICKS, 'Step']], lengths: (p) => { const bar = p.bar ?? 16 * B.TICKS; return upTo(8).map((n) => [(n + 1) * bar, `${n + 1} (${(n + 1) * bar / B.TICKS} steps)`]); }, lengthTicks: true, window: { bars: 2 },
      limits: { grid: B.TICKS, velocity: [100, 100], maxGate: 512 },
      getTitle: (bank) => (bank === EDIT ? `Read the pattern being edited on the ${NAME}` : `Select this pattern on the ${NAME} and read it. An unsaved pattern there is lost`),
      note: (bank) => (bank === EDIT ? `Every change goes to the ${NAME}, while it is stopped. Store keeps it (Pattern settings).` : 'Changes wait here until Send. Beat, Last Step, sounds, effects, and what each motion sequence moves: Pattern settings.'),
    },
    songs: {
      label: 'Song', count: SONGS, slotLabel: (i) => { const d = shown ? songAt(shown, i) : null; return `${songLabel(i)}${d ? `  ${D.songWord(d)}` : ''}`; },
      autoRead: 'groove-read',
      open: (api, i) => { const d = songAt(live(api), i); return d ? { name: B.nameOf(d), loop: 0, steps: D.songSteps(d) } : null; },
      read: async (api, i, { auto = false } = {}) => { const st = live(api); await readSongs(api); if (!auto) st.songEdits.delete(i); return groove.songs.open(api, i); },
      keep: (api, i, s) => { const st = live(api); keepSong(st, i, D.songBytes(s.steps, songAt(st, i) ?? D.initSong())); },
      itemKey: (i) => `song:${i}`,
      write: async (api, i, s) => { groove.songs.keep(api, i, s); if (!(await sendChanges(api))) throw new Error('Not sent.'); },
      patternChoices: () => upTo(PATTERNS).map((i) => [i, shown ? slotWord(shown, i >> 6, i & 63) : patternLabel(i)]),
      pattern: (api, v, { held = false } = {}) => { const d = patternAt(live(api), v); if (!d && held) return null; if (!d) throw new Error('First read the patterns: select Get all.'); return { ...model(api, d), bytes: d, slot: v }; },
      columns: [{ key: 'offset', label: 'Note Offset', min: -24, max: 24 }],
      stepPattern: (step, p) => (step.offset ? { ...p, events: p.events.map((e) => (e.note !== undefined && e.part !== 'D' ? { ...e, note: Math.max(0, Math.min(127, e.note + step.offset)) } : e)) } : p),
      repeats: null, maxSteps: 256,
      tempo: (api, i) => { const d = songAt(stateOf(api.g), i); return d ? Math.round(D.songTempo(d) * 10) / 10 : null; },
      setTempo: (api, i, bpm) => { const st = stateOf(api.g), d = Uint8Array.from(songAt(st, i) ?? D.initSong()); if (Math.abs(D.songTempo(d) - bpm) > 0.0501) { put16(d, 8, Math.round(Math.max(20, Math.min(300, bpm)) * 128)); keepSong(st, i, d); } },
      slotNote: (_api, _i, s) => { const n = s.steps.reduce((k, x) => k + (x.events?.length ?? 0), 0); return n ? { text: `${n} events`, title: 'Recorded notes, knob moves and mutes. They stay with their step. See Song events' } : null; },
      note: 'A step is a pattern. Its recorded events move with it. The editor plays the patterns without the events.',
    },
    mixer: 'pattern',
    transport: {
      tempo: { min: 20, max: 300, step: 0.1 }, clock: 'always', start: () => [[0xfa]], stop: () => [[0xfc]], cont: () => [[0xfb]],
      unitNote: `In Pattern mode the ${NAME} goes to the pattern shown here, as stored in it. Else it plays what its display shows. It follows Start, Stop and the tempo here with Clock at Ext or Auto (Global mode).`,
    },
    preview: {
      label: 'Editor plays', unitLabel: `${NAME} plays`, preparing: 'Sending the pattern',
      note: `Editor plays: the steps go to the ${NAME} as notes, with recorded motion. Swing and accents are not heard. Keep the ${NAME} stopped.`,
      prepare: async (api, p) => { played.gl = globalOf(api.g); played.before = await readEdit(api); played.dests = p.dests ?? []; const d = p.bytes ?? bytesOf(p, kitData ?? editData(api)); if (!same(d, played.before)) await sendEdit(api, d); },
      finish: async (api) => { if (played.before) await sendEdit(api, played.before); played.before = null; },
      setup: (_part, p, ch) => { played.dests = p.dests ?? []; return p.slot === undefined ? [] : [M.select({ channel: played.gl ? played.gl[7] & 15 : ch }, p.slot)]; }, // (as stored: a dump would take 1.6 s)
      channel: (part) => part.channel,
      knob: (_part, ctl, v) => { const m = /^m(\d+)$/.exec(ctl), id = m && played.dests[m[1]]; return id === undefined || id === null || id === B.FREE ? [] : motionMsg(id, v, played.gl); },
    },
    motion: { perStep: true, controls: (p, part) => D.controls(p, part) },
    record: { live: true, trRec: { accent: { ctl: 'accent0', label: 'Accent', levels: [[1, 'On']] } }, tracker: true },
    batch: {
      pending, send: sendChanges, refresh: readAll,
      age: (api) => { const st = live(api); return st.at ? { text: `All read ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: 'The editor holds all patterns and songs as read then' } : null; },
      empty: (api) => { const st = stateOf(api.g); return st.at ? null : st.patterns.size ? `${st.patterns.size} of 256 patterns read` : 'Patterns and songs not read yet'; },
      refreshTitle: `Read all 256 patterns and 64 songs (about ${texts.minutes} minutes). Works while the ${NAME} is stopped`,
      note: `Write every change into the ${NAME} and read it back`,
    },
  };

  // ---------------------------------------------------------------- monitor texts, files, complete dump
  const WORDS = { 0x10: 'request the pattern being edited', 0x1c: 'request 64 patterns', 0x0a: 'request the current song', 0x0b: 'request all songs', 0x0e: 'request the global settings', 0x40: 'pattern', 0x4c: '64 patterns', 0x58: 'song', 0x57: 'all songs', 0x51: 'global settings', 0x21: 'write done', 0x22: 'write error', 0x23: 'taken', 0x24: 'refused', 0x26: 'message not understood' };
  const bankWord = (b) => `patterns ${patternLabel((b & 3) * 64)} to ${patternLabel((b & 3) * 64 + 63)}`;
  function describe(raw) {
    const fn = fnOf(raw); if (fn === null) return null;
    if (fn === 0x11) return `write into pattern ${patternLabel(raw[5] << 7 & 128 | raw[6] & 127)}`; if (fn === 0x1a) return `write into song ${(raw[5] & 63) + 1}`;
    if (DUMPS.includes(fn) && !D.dump(raw)) return `${WORDS[fn]}, damaged`;
    return fn === 0x4c ? bankWord(raw[5]) : WORDS[fn] ?? `${NAME} message`;
  }
  const goodWrite = (b) => (b[4] === 0x11 ? b.length === 8 && b[5] < 2 && b[6] < 128 : b.length === 7 && b[5] < SONGS);
  function libraryItems(msgs) {
    return msgs.flatMap((raw, k) => {
      const fn = fnOf(raw), d = DUMPS.includes(fn) ? D.dump(raw) : null, ctx = { channel: raw[2] & 15 }, next = msgs[k + 1];
      if (!d) return [];
      if (fn === 0x4c) return all(d, D.PATTERN).map((data, j) => { const i = slotOf(raw[5], j); return { key: `m${k}p${i}`, label: `Pattern ${patternLabel(i)}`, name: D.patternWord(data), object: 'pattern', data, msgs: [M.pattern(ctx, data), M.writePattern(ctx, i)] }; });
      if (fn === 0x57) return D.songsOf(d).map((data, i) => ({ key: `m${k}s${i}`, label: songLabel(i), name: D.songWord(data), object: 'song', data, msgs: [M.song(ctx, data), M.writeSong(ctx, i)] }));
      if (fn === 0x51) return [{ key: `m${k}`, label: 'Global settings', name: '', object: 'global', data: d, msgs: [raw] }];
      const one = fn === 0x40, to = next && fnOf(next) === (one ? 0x11 : 0x1a) && goodWrite(next) ? next : null;
      return [{ key: `m${k}`, label: to ? (one ? `Pattern ${patternLabel(to[6] | to[5] << 7)}` : songLabel(to[5])) : one ? 'Pattern' : 'Song', name: (one ? D.patternWord : D.songWord)(d), object: one ? 'pattern' : 'song', data: d, msgs: [raw, ...(to ? [to] : [])] }];
    });
  }
  const answerTo = { 0x40: [TAKEN, 6000], 0x58: [TAKEN, 60000], 0x51: [TAKEN, 5000], 0x4c: [TAKEN, 160000], 0x57: [TAKEN, 120000], 0x11: [WRITTEN, 6000], 0x1a: [WRITTEN, 10000] };
  const KNOWN = [...Object.keys(answerTo), ...Object.keys(WORDS)].map(Number);
  const page = (key, label, icon, name) => ({
    key, label, icon,
    view: (root, g) => {
      let v = null, gone = false;
      import('./korg-esx-pages.js').then((m) => { if (!gone) v = m[name](root, g, def); }).catch((err) => g.error?.(err, label));
      return { destroy: () => { gone = true; v?.destroy?.(); } };
    },
  });
  const bankSeconds = Math.round(D.PATTERN * 64 * 8 / 7 / 3125);

  const def = {
    simulate: () => esxSim(D),
    coverage: texts.coverage,
    sysex: { manufacturer: [0x42], model: D.MODEL },
    deviceId: false, sds: false, // the messages carry the MIDI channel; no sample dump
    identity: (raw) => raw?.[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x42 && raw[6] === D.MODEL && raw[7] === 0,
    describeIdentity: (raw) => (raw?.[5] === 0x42 && raw[6] === D.MODEL && raw[7] === 0 ? `${D.full} (system ${raw[12]}.${B.two(raw[10])})` : null),
    recognise: (raw) => fnOf(raw) !== null, isOwn: D.isOurs, isRequest: is(0x10, 0x1c, 0x0a, 0x0b, 0x0e),
    unitSetup: [
      { name: texts.channel, where: 'Global mode, MIDI ch', value: 'the channel selected here', required: true, need: 'every message.' },
      { name: 'PCEN (MIDI filter)', where: 'Global mode', value: 'O for P, C, E and N', required: true, need: 'dumps (E), pattern changes (P), knobs (C) and notes (N).' },
      { name: 'Pattern mode', where: 'Pattern key', value: 'on, and stopped', required: true, need: 'reading single patterns and live changes.', more: `While the ${NAME} plays it refuses every dump. In Song mode it does not take pattern changes.` },
      { name: 'Protect', where: 'Global mode', value: 'Off', need: 'writing patterns and songs.', more: 'Off after a power-on only when you also write the global settings (Write key).' },
      { name: 'Clock', where: 'Global mode', value: 'Ext or Auto', need: 'Start, Stop and the tempo from the editor.' },
    ],
    gapAfter: (raw) => ((raw[0] & 0xf0) === 0xc0 || raw.length === 8 && (raw[6] & 0xf0) === 0xc0 ? 100 : { 0x40: 60, 0x11: 250, 0x58: 60, 0x1a: 250, 0x51: 100 }[fnOf(raw)] ?? 0),
    awaitOnSend: (raw) => { const a = answerTo[fnOf(raw)]; return a ? { answer: is(a[0], ...BAD), ok: is(a[0]), timeout: a[1] } : null; },
    skipOnSend: (raw) => {
      if (raw[0] !== 0xf0) return null;
      const fn = fnOf(raw);
      if (raw[1] === 0x42 && fn === null) return `not a message of the ${NAME} editor`; // other Korg models, updates and tests
      if (fn === null) return null;
      if (!KNOWN.includes(fn)) return `message the ${NAME} editor does not know`;
      if (DUMPS.includes(fn) && !D.dump(raw)) return 'damaged dump';
      if ((fn === 0x11 || fn === 0x1a) && !goodWrite(raw)) return 'write outside the memory';
      return BAD.includes(fn) || fn === WRITTEN || fn === TAKEN ? 'answer of the unit' : null;
    },
    // a file's messages are on the channel they were read on
    rewriteOnSend: (raw, ctx) => { const fn = fnOf(raw); if (!answerTo[fn] || (raw[2] & 15) === B.chOf(ctx)) return null; const m = Uint8Array.from(raw); m[2] = 0x30 | B.chOf(ctx); return [m]; },
    sendQuestion: (msgs) => {
      const list = (fn, word, of) => { const l = msgs.filter(is(fn)).map(of); return l.length ? `${word}${l.length > 1 ? 's' : ''} ${l.length > 6 ? `${l[0]} to ${l.at(-1)} (${l.length})` : l.join(', ')}` : ''; };
      const what = [...msgs.filter(is(0x4c)).map((b) => bankWord(b[5])), msgs.some(is(0x57)) ? 'all 64 songs' : '', msgs.some(is(0x51)) ? 'the global settings' : '', list(0x11, 'pattern', (b) => patternLabel(b[6] | b[5] << 7)), list(0x1a, 'song', (b) => b[5] + 1)].filter(Boolean);
      return what.length ? { title: `Send to the ${NAME}`, text: `This replaces ${what.join(' and ')} on the ${NAME}. Protect must be Off (Global mode), and the ${NAME} stopped.`, ok: 'Send' } : null;
    },
    describe, libraryItems, groove,
    objects: [pattern, song, global],
    pages: [page('events', 'Song events', '☰', 'eventsPage'), ...(D.X ? [page('samples', 'Samples', '∿', 'samplesPage')] : [])],
    requests: [
      ...upTo(4).map((b) => ({ label: `Patterns ${'ABCD'[b]}01-${'ABCD'[b]}64`, bytes: (ctx) => M.askBank(ctx, b) })), { label: 'All songs', bytes: (ctx) => M.askSongs(ctx) }, { label: 'Global settings', bytes: (ctx) => M.askGlobal(ctx) },
      { label: 'Pattern being edited', bytes: (ctx) => M.askPattern(ctx) }, { label: 'Current song', bytes: (ctx) => M.askSong(ctx) },
    ],
    fullDump: [
      ...upTo(4).map((b) => ({ request: `Patterns ${'ABCD'[b]}01-${'ABCD'[b]}64`, entry: `Patterns ${'ABCD'[b]}`, expect: 1, accept: (raw) => fnOf(raw) === 0x4c && raw[5] === b, timeout: 160000, seconds: bankSeconds })),
      { request: 'All songs', entry: 'Songs', expect: 1, accept: is(0x57), timeout: 120000, seconds: 13 }, { request: 'Global settings', entry: 'Global settings', expect: 1, accept: is(0x51), timeout: 4000, seconds: 0.1 },
    ],
    midiNotes: [
      'Bank select 0 / 0 and program change 0-127: patterns A01 to B64. Bank select 0 / 1: C01 to D64. Only in Pattern mode.',
      'Song select (F3) selects a song in Song mode.',
      ...texts.midi,
      `MIDI cable: 64 patterns take about ${bankSeconds} seconds, one pattern ${(D.PATTERN * 8 / 7 / 3125).toFixed(1)} seconds.`,
    ],
  };
  def.esx = { D, stateOf, songAt, patternAt, keepSong, globalOf }; // for korg-esx-pages.js
  def._test = { D, pattern, song, global, groove, pending, sendChanges, readPattern, readAll, writePattern, writeSong, heard, songAt, patternAt, motionMsg };
  return def;
}
