// The pages of the DigiTech Vocalists of the second generation: Program, Songs, Settings, files and stores with "Put back". makeEditor(X, P, C)
// builds them for one unit: X from digitech-vocalist-core.js, P from digitech-vocalist-program.js.
//   C: { family, relatives?, def, workstation?, effects?, program?, readSettings?, settingsMessages?, describe? }
import { onlyOwn } from './digitech-foreign.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';

const range = (n) => Array.from({ length: n }, (_, i) => i);

export function makeEditor(X, P, C) {
  const { UNIT, N, SONGS, AT, HARMONIES, VOICES, NONE, SET, SONG, STEPS, SECTIONS, unit, chOf, parse, known } = X;
  const opts = (a) => a.map((t, i) => [i, t]);
  const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'], letter = (s) => String.fromCharCode(65 + s);
  const NOTES = range(128).map((v) => [v, `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1}`]);
  /** Program numbers of the unit: 0-98 factory, 99-197 user. The page's banks: 0 user, 1 factory. */
  const numberOf = (bank, i) => (bank ? i : N + i), placeText = (n) => (n < N ? `F${n + 1}` : `U${n - N + 1}`);
  const nameIn = (ctx, n) => (known() ? X.programName(n) : ctx?.names?.program?.get?.(`${n < N ? 1 : 0}:${n % N}`));
  const programText = (ctx, n) => { const t = nameIn(ctx, n); return t ? `${placeText(n)} ${t}` : placeText(n); };

  // ------------------------------------------------------------------ translator
  // The voices of the first harmony become effects.harmonizer: the kind, and per voice the interval in semitones (chromatic harmonies), level
  // and pan. The exact program goes into extra. Another harmonizer's intervals become a chromatic harmony.
  const FAMILY = C.family, io = Object.fromEntries(P.programParams.map((p) => [p.key, p]));
  const val = (d, k) => (io[k].get ? io[k].get(d) : d[io[k].offset]);
  function toCommon(d) {
    const type = Math.min(4, d[AT.harmony[0] + 17]);
    return { model: 1, kind: 'effect', name: X.nameOf(d), effects: { ...(C.effects?.(d) || {}), harmonizer: { type: P.HTYPE[type], level: val(d, 'wet') / 100, voices: range(VOICES).map((v) => ({ ...(type === 0 ? { semitones: d[AT.harmony[0] + 21 + v] - 25 } : {}), level: val(d, `level${v + 1}`) <= -41 ? 0 : 10 ** (val(d, `level${v + 1}`) / 20), pan: (d[AT.mix + 6 + v] - 50) / 50 })) } },
      extra: { family: FAMILY, model: FAMILY, harmonies: range(HARMONIES).map((i) => X.harmonyName(d, i)), data: Array.from(d), match: hashBytes(d) } };
  }
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra, clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
    const near = [FAMILY, ...(C.relatives || [])].includes(x?.family) && Array.isArray(x.data) ? x.data : null;
    if (near && near.length !== X.SIZE && X.shared(near)) { r.mapped.push('Program: styles, mix and harmonies'); r.approximated.push('The two units do not have the same parts: what only one has is new or left out'); return { data: X.clean(X.shared(near.map((v) => v & 255))), report: tidy(r) }; }
    if (near && X.wellFormed(near)) { r.mapped.push('Program (exact)'); return { data: X.clean(Uint8Array.from(x.data, (v) => v & 255)), report: tidy(r) }; }
    const d = Uint8Array.from(base || P.initProgram()), h = c?.effects?.harmonizer, voices = Array.isArray(h?.voices) ? h.voices.slice(0, VOICES) : [];
    if (voices.some((v) => typeof v.semitones === 'number')) {
      P.setHarmonyType(d, 0, 1); P.setHarmonyType(d, 0, 0); d[AT.harmony[0] + 18] = NONE; d.fill(0, AT.custom[0], AT.custom[0] + X.TYPES.custom.size);
      range(VOICES).forEach((v) => { const q = voices[v], o = AT.harmony[0] + 21 + v; d[o] = 25 + clampTo(q?.semitones ?? 0, -24, 24); io[`level${v + 1}`].set(d, q ? (q.level > 0.01 ? clampTo(20 * Math.log10(Math.min(1, q.level ?? 1)), -40, 0) : -41) : -41); d[AT.mix + 6 + v] = clampTo(50 + 50 * (q?.pan ?? 0), 0, 100); });
      if (typeof h.level === 'number') io.wet.set(d, clampTo(h.level * 100, 0, 100)); r.mapped.push('Effect harmonizer, as a chromatic harmony'); if (c.name) X.setName(d, c.name);
    } else r.dropped.push('No harmony voices in the source sound: the program keeps its own');
    for (const k of Object.keys(c?.effects || {})) if (k !== 'harmonizer') r.dropped.push(`Effect ${k}`);
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------------ programs
  const lead = (n, ctx) => { const t = nameIn(ctx, n); return `${placeText(n)}${t ? ` "${t}"` : ''}`; };
  const newPlace = () => { const f = known() ? X.freeProgram() : -1; if (known() && f < 0) throw new Error(`All ${N} user programs are in use. Choose one under Programs and press Store.`); return f; };
  const loadAfter = (ctx, n) => { const p = X.changeFor(n); return p === null ? [] : [Uint8Array.from([0xc0 | chOf(ctx), p])]; };
  function storeAt(i, ctx, d) { X.same(ctx); if (!known()) return [X.programMessage(chOf(ctx), d)]; return [...X.storeMessages(chOf(ctx), i, d), ...loadAfter(ctx, N + i)]; }
  function sendNew(d, ctx) { X.same(ctx); return known() ? storeAt(newPlace(), ctx, d) : [X.programMessage(chOf(ctx), d)]; }
  function newQuestion(d, ctx) {
    X.same(ctx); if (!known()) return `The ${UNIT} has no edit buffer: it stores "${X.nameOf(d)}" in its first free user place. Nothing is replaced. With no free place it shows an error. Read names first, and the editor can choose the place.`;
    const f = X.freeProgram(); return f < 0 ? `All ${N} user programs are in use, so nothing will be sent. Choose one under Programs and press Store.` : `The ${UNIT} has no edit buffer: "${X.nameOf(d)}" is stored as the free program ${placeText(N + f)}. Nothing is replaced.`;
  }
  const storeText = (i, d, ctx) => { X.same(ctx); return known() ? (X.isBlankProgram(N + i) ? `Store "${X.nameOf(d)}" as program ${placeText(N + i)}? The place is free.` : `Store "${X.nameOf(d)}" as program ${lead(N + i, ctx)}? It replaces that program. Styles and harmonies that other programs use stay as they are.`)
    : `The editor has not received the unit's programs, so it cannot use the place ${placeText(N + i)}. The ${UNIT} will store "${X.nameOf(d)}" in its first free user place instead. Read names first to choose the place.`; };

  /** Before a write: the whole memory once into the Branch Library, and what this write replaces for "Put back". */
  async function beforeWrite(api, msgs) {
    const { g } = api, ch = chOf(api.ctx); X.same(api.ctx);
    if (!msgs.some((m) => parse(m)?.kind === 'memory')) return true;
    if (known() && !unit.saved && g.host?.library?.put) {
      await g.host.library.put({ device: g.entry.id, name: 'Backup of all programs before a store', bytes: Uint8Array.from(X.backupMessages(ch).flatMap((m) => Array.from(m))), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: the program memory before the first store of this connection. Send it to put everything back.` });
      unit.saved = true; g.emit?.('library');
    }
    const back = X.undoMessages(ch, msgs); if (back.length) { unit.undo.push(back); if (unit.undo.length > 20) unit.undo.shift(); }
    return true;
  }
  const putBack = {
    label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
    run: async (api) => {
      const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
      for (const m of last) await api.g.client.send(m); unit.undo.splice(unit.undo.indexOf(last), 1);
      api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
    },
  };
  const own = C.program?.({ X, P, unit, chOf, numberOf, placeText, loadAfter, storeAt, newPlace, putBack, beforeWrite }) || {}, programObject = {
    key: 'program', page: 'Program', icon: '♫', label: 'Program', size: X.SIZE, init: () => P.initProgram(), notLive: true, fetchOnOpen: false, autoLoad: false, cols: 4,
    params: P.programParams, layout: P.programLayout, namesFrom: ['program'],
    sections: [{ key: 'styles', label: 'Styles' }, { key: 'mix', label: 'Mix' }, ...range(HARMONIES).map((i) => ({ key: `h${i}`, label: `Harmony ${i + 1}` }))],
    groupInfo: { ...Object.fromEntries(range(HARMONIES).map((i) => [P.notesTitle(i), { wide: true, note: 'What each voice sings for each sung note, counted from the key. The interval is from the sung note.' }])), Harmony: { note: 'Harmonies 1, 3, 5, 7 are the upper keys of the unit, 2, 4, 6, 8 the lower ones.' } },
    name: X.nameOf, setName: X.setName, note: `The ${UNIT} has no edit buffer. A change is heard after Store.`,
    nameField: [
      { length: X.NAME, get: X.nameOf, set: X.setName, help: 'Up to 16 characters' },
      ...P.NAME_FIELDS.map((p) => P.nameField(p.offset, 10, { label: `${p.group} name`, section: 'styles', card: 'Style names' })),
      ...range(HARMONIES).map((i) => P.nameField(AT.harmony[i] + 1, 16, { label: 'Name', section: `h${i}`, card: 'Harmony name' })),
    ],
    category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon, generator: false,
    fetch: (api) => X.waitFor(api, 'program', (m) => (m.kind === 'program' ? X.clean(Uint8Array.from(m.data)) : undefined)),
    receive: (raw) => { const m = parse(raw); return m?.kind === 'program' ? X.clean(Uint8Array.from(m.data)) : null; },
    toSyx: (d, ctx) => X.programMessage(chOf(ctx), d), fromSyx: (msgs) => { const m = msgs.map(parse).find((q) => q?.kind === 'program'); return m ? X.clean(Uint8Array.from(m.data)) : null; },
    sendAll: { label: 'Send as a new program', title: 'Store this program in a free user place and load it', question: newQuestion, build: sendNew },
    actions: [putBack],
    ...own.object,
    slots: {
      label: 'Programs', banks: [[0, `User 1-${N}`], [1, `Factory 1-${N}`]], count: () => N, slotLabel: (bank, i) => `${bank ? 'F' : 'U'}${i + 1}`, writable: (bank) => bank === 0, name: X.nameOf,
      fetch: async (api, bank, i) => { if (!(await X.needPrograms(api))) throw new Error('Stopped.'); if (!bank) unit.target = i; return X.compose(numberOf(bank, i)); },
      scanBank: async (api, bank, onName, stop) => { if (await X.needPrograms(api, stop)) range(N).forEach((i) => onName(i, X.programName(numberOf(bank, i)))); },
      scanNote: () => `The unit sends its programs from its own menu. Press Read names, then: ${X.STEPS_FOR.programs}`,
      recall: (bank, i, ctx) => { X.same(ctx); return loadAfter(ctx, numberOf(bank, i)); },
      play: async (api, bank, i) => { X.same(api.ctx); const n = numberOf(bank, i), out = loadAfter(api.ctx, n); if (!out.length) throw new Error(`No program change loads ${placeText(n)}. Give it a place in the program map (Settings page).`); api.send(out); },
      store: (_bank, i, ctx, d) => storeAt(i, ctx, d), storeQuestion: (_bank, i, ctx, d) => storeText(i, d, ctx),
      note: 'Edit, Read names and Store need the unit\'s programs once for each connection: it sends them from its own menu.',
      ...own.slots,
    },
  };

  // ------------------------------------------------------------------ songs
  const IN_SONGS = Math.min(128, 2 * N);
  const SECTION_NAMES = ['No name', '1', '2', '3', '4', '5', '6', ...['Verse', 'Chorus', 'Solo'].flatMap((t) => [t, ...range(6).map((i) => `${t} ${i + 1}`)]), 'Intro', 'Outro', 'Bridge'];
  const songParams = [{ key: 'key', label: 'Key', section: 'song', group: 'Song', offset: SONG.key, options: opts(KEYS), relayout: true, help: 'The steps move with it' }];
  range(SECTIONS).forEach((i) => songParams.push({ key: `part${i + 1}`, label: `Part ${i + 1}`, section: 'song', group: 'Order of the sections', offset: SONG.order + i, relayout: true, options: [...range(SECTIONS).map((s) => [s, `Section ${letter(s)}`]), [X.END, 'End']],
    dynamic: (d) => (i && d.slice(SONG.order, SONG.order + i).includes(X.END) ? { hidden: true } : { options: [...range(SECTIONS).map((s) => [s, `${letter(s)} ${d[X.sectionAt(s)] ? SECTION_NAMES[d[X.sectionAt(s)]] : ''}`.trim()]), [X.END, 'End']] }) }));
  const HARMONY_STEP = [...range(HARMONIES).map((i) => [i, String(i + 1)]), [8, 'End']];
  range(SECTIONS).forEach((s) => {
    const section = `s${s}`; songParams.push({ key: `s${s}_name`, label: 'Name', section, group: 'Section', offset: X.sectionAt(s), options: opts(SECTION_NAMES) });
    range(STEPS).forEach((i) => {
      const at = X.stepAt(s, i), gone = (d) => range(i).some((q) => d[X.stepAt(s, q) + 2] === 255), off = (d) => gone(d) || d[at + 2] === 255;
      songParams.push({ key: `s${s}_h${i + 1}`, label: `Step ${i + 1} Harmony`, section, group: 'Steps', relayout: true, options: HARMONY_STEP, get: (d) => Math.min(8, d[at + 2]), set: (d, v) => { d[at + 2] = v > 7 ? 255 : v; if (v > 7) d[at] = 255; if (v > 7) d[at + 1] = 255; else if (d[at + 1] > 11) d[at + 1] = 0; if (v < 8 && !i && d[at] === 255) d[at] = 0; }, dynamic: (d) => (gone(d) ? { hidden: true } : {}) });
      songParams.push({ key: `s${s}_k${i + 1}`, label: `Step ${i + 1} Key`, section, group: 'Steps', options: opts(KEYS), get: (d) => ((d[at + 1] > 11 ? 0 : d[at + 1]) + d[SONG.key]) % 12, set: (d, v) => { d[at + 1] = (v - d[SONG.key] + 12) % 12; }, dynamic: (d) => (off(d) ? { hidden: true } : {}) });
      songParams.push({ key: `s${s}_p${i + 1}`, label: `Step ${i + 1} Program`, section, group: 'Programs of the steps', control: 'list', min: -1, max: IN_SONGS - 1, options: [[-1, 'As before'], ...range(IN_SONGS).map((n) => [n, placeText(n)])], get: (d) => (d[at] > 127 ? -1 : d[at]), set: (d, v) => { d[at] = v < 0 ? 255 : v; },
        dynamic: (d, ctx) => (off(d) ? { hidden: true } : { options: [...(i ? [[-1, 'As before']] : []), ...range(IN_SONGS).map((n) => [n, programText(ctx, n)])] }) });
    });
  });
  const songAt = (i) => unit.songs?.[i] || null;
  const needSongs = async (api, stop) => { X.same(api.ctx); if (!unit.songs) await X.readSongs(api, stop); return !!unit.songs; };
  const songObject = {
    key: 'song', page: 'Songs', icon: '☰', label: 'Song', size: SONG.size, init: X.initSong, notLive: true, fetchOnOpen: false, autoLoad: false, mainlib: false, generator: false, cols: 6, params: songParams, namesFrom: ['program'],
    sections: [{ key: 'song', label: 'Song' }, ...range(SECTIONS).map((s) => ({ key: `s${s}`, label: `Section ${letter(s)}` }))],
    layout: [{ group: 'Song' }, { group: 'Order of the sections', wide: true }, { group: 'Section' }, { group: 'Steps', wide: true }, { group: 'Programs of the steps', wide: true }],
    groupInfo: { Steps: { wide: true, steps: { lanes: { Harmony: 'Harmony', Key: 'Key' } }, note: 'Each step sets the key and one of the eight harmonies of its program. The footswitch, CC 17 or a note moves to the next step. "End" closes the section.' }, 'Programs of the steps': { note: `A section holds ${STEPS} steps, one less for each step that names a program.${2 * N > 128 ? ' Programs above U29 cannot be used in songs.' : ''}` } },
    name: X.songName, nameField: { length: X.NAME, get: X.songName, set: (d, t) => { d.set(X.textBytes(t, X.NAME)); return d; }, help: 'Up to 16 characters' },
    warning: (ctx) => { const f = ctx?.data?.song ? X.fullSections(ctx.data.song) : []; return f.length ? `Section ${f.map(letter).join(', ')} is too long. Let fewer steps name a program.` : null; },
    fetch: (api) => X.waitFor(api, 'song', (m) => (m.kind === 'song' ? X.songOf(m.data).d : undefined)),
    receive: (raw) => { const m = parse(raw); return m?.kind === 'song' ? X.songOf(m.data).d : null; },
    toSyx: (d, ctx) => X.songMessage(chOf(ctx), d), fromSyx: (msgs) => { const m = msgs.map(parse).find((q) => q?.kind === 'song'); return m ? X.songOf(m.data).d : null; },
    sendAll: { label: 'Send as a new song', title: 'Store this song in the first free place', question: (d) => `The ${UNIT} stores "${X.songName(d)}" in its first free place for songs. Nothing is replaced.`, build: (d, ctx) => X.songMessage(chOf(ctx), d) },
    actions: [putBack], note: `A song plays its programs, keys and harmonies step by step. Changes stay here until you store them.`,
    slots: {
      label: 'Songs', banks: [[0, `Songs 1-${SONGS}`]], count: () => SONGS, slotLabel: (_b, i) => String(i + 1), name: X.songName,
      fetch: async (api, _b, i) => { if (!(await needSongs(api))) throw new Error('Stopped.'); if (!songAt(i)) throw new Error(`Song ${i + 1} is empty.`); unit.songTarget = i; return Uint8Array.from(songAt(i).d); },
      scanBank: async (api, _b, onName, stop) => { if (await needSongs(api, stop)) range(SONGS).forEach((i) => onName(i, songAt(i) ? X.songName(songAt(i).d) : '(empty)')); },
      scanNote: () => `The unit sends its songs from its own menu. Press Read names, then: ${X.STEPS_FOR.songs}`,
      recall: (_b, i, ctx) => { X.same(ctx); const n = X.songSelectFor(i); return n < 0 ? [] : [[0xf3, n]]; },
      store: (_b, i, ctx, d) => { X.same(ctx); return X.songStoreMessages(chOf(ctx), i, d) || X.songMessage(chOf(ctx), d); },
      storeQuestion: (_b, i, ctx, d) => {
        X.same(ctx); const was = songAt(i), name = X.songName(d); if (X.canReplaceSong(i, d)) return `Store "${name}" as song ${i + 1}? It replaces "${X.songName(was.d)}".`;
        const why = !unit.songs ? 'The editor has not received the unit\'s songs.' : was ? `Song ${i + 1} has fewer sections than this song, and the unit gives a stored song no more of them.` : `Place ${i + 1} is empty.`;
        return `${why} The ${UNIT} will store "${name}" in its first free place. Nothing is replaced.`;
      },
      note: 'The unit sends its songs without their numbers and leaves out empty ones. If an empty song stands between others on the unit, the numbers here are too low: check them on the unit before Store.',
    },
  };

  // ------------------------------------------------------------------ settings
  const CH = [...range(16).map((v) => [v, String(v + 1)]), [16, 'Omni'], [17, 'Off']], WAY = [[0, 'Off'], [1, 'Receive'], [2, 'Transmit'], [3, 'Receive and transmit']], SWITCH = opts([...(C.workstation ? ['Bypass, latched', 'Bypass, momentary'] : ['Bypass']), 'Program down', 'Program up', 'Song down', 'Song up', 'Step back', 'Step forward', 'Value down', 'Value up']);
  const settingsParams = [], set = (section, group, key, label, offset, more) => settingsParams.push({ key, label, section, group, offset, ...more }), level = { min: 1, max: 10 }, signed = (v) => (v > 0 ? `+${v}` : `${v}`);
  if (!C.workstation) set('audio', 'Output', 'output', 'Output mode', 15, { options: opts(['Stereo', 'Stereo + aux', 'Quad']) });
  if (!C.workstation) set('audio', 'Voice', 'gate', 'Harmony gate', 44, { signed: true, min: -60, max: -20, format: (v) => (v <= -60 ? 'Off' : String(v)) }); set('audio', 'Voice', 'bass', 'Bass rejection', 45, level); set('audio', 'Voice', 'ess', 'Ess sensitivity', 46, level); set('audio', 'Voice', 'feedback', 'Anti-feedback', 47, level); set('audio', 'Voice', 'voicesel', 'Voice selection of the sung note', 52, { options: [[0, 'Off'], [1, 'On']] });
  set('audio', 'Tuning', 'tuning', 'Tuning', 48, { signed: true, min: -100, max: 100, format: (v) => `${signed(v)} cents` });
  set('audio', 'Synthesizer', 'synth', 'Keyboard changes the input note', 49, { options: [[0, 'Off (cue note)'], [1, 'On']] }); set('audio', 'Synthesizer', 'synthvol', 'Volume', 50, { signed: true, min: -24, max: 0, format: (v) => `${v} dB` });
  set('audio', 'Display', 'contrast', 'Contrast', 16, { options: C.workstation ? [[0, 'Low'], ...range(6).map((i) => [i + 1, String(i + 1)]), [7, 'High']] : [[0, 'Low'], [1, 'High']] });
  range(3).forEach((i) => set('audio', 'Footswitches', `foot${i + 1}`, `FS300 switch ${i + 1}`, 53 + i, { options: SWITCH }));
  set('midi', 'Channels', 'system', 'System and vocoder', 20, { options: CH, readOnly: true, help: 'The editor talks on this channel. Change it on the unit: Utilities, MIDI, Chan' }); set('midi', 'Channels', 'keych', 'Key and harmony', 19, { options: CH });
  range(3).forEach((i) => set('midi', 'Channels', `voc${i + 2}`, `Vocoder voice ${i + 2}`, 21 + i, { options: CH }));
  set('midi', 'Key and harmony', 'keymidi', 'MIDI control', 28, { options: WAY }); set('midi', 'Key and harmony', 'keyby', 'Selected by', 27, { options: opts(['Program changes', 'Notes', 'Chords and CC 16']) }); set('midi', 'Key and harmony', 'split', 'Ignore notes', 29, { options: [[0, 'Below'], [1, 'Above']] }); set('midi', 'Key and harmony', 'splitnote', 'Split note', 30, { options: NOTES });
  set('midi', 'Vocoder with one channel', 'vocsplit', 'Ignore notes', 42, { options: [[0, 'Below'], [1, 'Above']] }); set('midi', 'Vocoder with one channel', 'vocnote', 'Split note', 43, { options: NOTES });
  set('midi', 'Programs and songs', 'progsel', 'Program select', 34, { options: WAY }); set('midi', 'Programs and songs', 'songsel', 'Song select', 38, { options: WAY }); set('midi', 'Programs and songs', 'step', 'Song step', 41, { options: WAY });
  for (const [key, label, o, cc] of [['stepfwd', 'Step forward by', 39, 17], ['stepback', 'Step back by', 40, 18]]) set('midi', 'Programs and songs', key, label, o, { options: [...NOTES.map(([v, t]) => [v, `Note ${t}`]), [255, `CC ${cc}`]] });
  ['Volume', 'Detune', 'Vibrato depth', 'Vibrato rate', 'Harmony hold'].forEach((t, i) => {
    const o = SET.cc + i, read = (d) => d[o] & 127; settingsParams.push({ key: `cc${i}`, label: t, section: 'midi', group: 'Controllers', control: 'list', options: [...range(120).filter((v) => !C.noCc?.includes(v)).map((v) => [v, `CC ${v}`]), [120, 'Channel pressure'], [121, 'None']], get: (d) => Math.min(121, read(d)), set: (d, v) => { d[o] = (d[o] & 128) | v; } });
    settingsParams.push({ key: `cc${i}p`, label: `${t} direction`, section: 'midi', group: 'Controllers', options: [[0, '-'], [1, '+']], get: (d) => d[o] >> 7, set: (d, v) => { d[o] = read(d) | v << 7; } });
  });
  const mapOptions = (ctx) => [...range(2 * N).map((n) => [n, programText(ctx, n)]), [254, 'Bypass'], [255, 'None']], songOptions = (ctx) => [...range(SONGS).map((n) => { const t = songAt(n) ? X.songName(songAt(n).d) : ctx?.names?.song?.get?.(`0:${n}`); return [n, t ? `${n + 1} ${t}` : String(n + 1)]; }), [255, 'None']];
  range(X.MAP).forEach((i) => set('map', 'Program change loads', `map${i}`, String(i + 1), SET.programs + i, { control: 'list', options: mapOptions(null), dynamic: (_d, ctx) => ({ options: mapOptions(ctx) }) }));
  range(X.MAP).forEach((i) => set('songs', 'Song select loads', `smap${i}`, String(i + 1), SET.songs + i, { control: 'list', options: songOptions(null), dynamic: (_d, ctx) => ({ options: songOptions(ctx) }) }));
  async function sendSettings(api) {
    const d = Uint8Array.from(api.data), was = unit.settings, bad = X.badSettings(d); X.same(api.ctx);
    if (!unit.settings) { api.toast(`Read the settings first, so that you change only what you want.${C.readSettings ? '' : ` ${X.STEPS_FOR.settings}`}`, 'warn', 10000); return false; } if (bad.length) { api.toast('These settings hold values the unit does not have. Read them again.', 'warn', 8000); return false; }
    const main = range(X.SETTINGS).some((i) => d[i] !== was[i]), tables = ['cc', 'programs', 'songs'].filter((k, q) => range(q ? X.MAP : X.CONTROLLERS).some((i) => d[SET[k] + i] !== was[SET[k] + i]));
    if (!main && !tables.length) { api.toast('Nothing is different from the unit.', 'info'); return true; }
    if (!(await api.confirm('Send the settings', main && !C.settingsMessages ? `Write these settings into the ${UNIT}? It restarts, which takes a few seconds. What you edited on the unit and did not store is lost.` : `Write ${C.settingsMessages ? 'the changed settings' : 'the controllers and maps'} into the ${UNIT}? It keeps them.`, 'Send'))) return false;
    const ch = chOf(api.ctx);
    if (C.settingsMessages) for (const m of C.settingsMessages(ch, d, was)) await api.g.client.send(m);
    else { if (tables.length) await api.g.client.send(X.tablesMessage(ch, d, tables)); if (main) await api.g.client.send(X.settingsMessage(ch, d)); }
    unit.before = Uint8Array.from(was); unit.settings = d; api.toast('Settings sent.', 'good'); return true;
  }
  const settingsObject = {
    key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: SET.size, notLive: true, mainlib: false, generator: false, fetchOnOpen: false, autoLoad: false, namesFrom: ['program', 'song'], init: X.initSettings, params: settingsParams, cols: 4,
    sections: [{ key: 'audio', label: 'Unit' }, { key: 'midi', label: 'MIDI' }, { key: 'map', label: 'Program map' }, { key: 'songs', label: 'Song map' }],
    fetch: C.readSettings || X.readSettings, note: `Changes stay here until you send them.${C.settingsMessages ? '' : ' Then the unit restarts.'}`,
    toSyx: (d, ctx) => [X.tablesMessage(chOf(ctx), d), X.settingsMessage(chOf(ctx), d)],
    fromSyx: (msgs) => { const list = msgs.map(parse), a = list.find((m) => m?.kind === 'settings'), t = list.find((m) => m?.kind === 'tables'); if (!a) return null; const d = X.initSettings(); d.set(a.data, 0); if (t) for (const k of ['cc', 'programs', 'songs']) if (t[k]) d.set(t[k], SET[k]); return d; },
    actions: [{ label: `Send to the ${UNIT}`, sends: true, title: 'Write what differs from the settings read last', run: sendSettings },
      { label: 'Settings as before', title: 'Show the settings the unit had before the last send', available: () => !!unit.before, run: async (api) => { api.setData(Uint8Array.from(unit.before)); api.toast('These are the settings from before the last send. Press Send to write them.', 'info', 8000); } }],
  };

  // ------------------------------------------------------------------ files and the definition
  /** Records of a file's memory dump, when every kind is there. */
  function recordsOf(list) { const rec = {}; for (const m of list) if (m?.kind === 'memory') for (const b of m.blocks) { const k = X.NEEDED.find((q) => X.TYPES[q].id === b.id), t = X.TYPES[k]; if (k && b.items.length === t.factory + t.user && b.items.every((r) => r.length === t.size)) rec[k] = b.items; } return X.NEEDED.every((k) => rec[k]) ? rec : null; }
  function libraryItems(msgs) {
    const list = msgs.map(parse), rec = recordsOf(list), items = []; let songs = 0;
    if (rec) range(N).forEach((i) => { if (!(rec.name[N + i][1] & 128)) { const data = X.composeFrom(rec, N + i); items.push({ key: `u${i}`, label: `Program U${i + 1}`, name: X.nameOf(data), object: 'program', data, msgs: [X.programMessage(0, data)] }); } });
    list.forEach((m, i) => {
      const bytes = [Uint8Array.from(msgs[i])];
      if (m?.kind === 'program') { const data = X.clean(Uint8Array.from(m.data)); items.push({ key: `p${i}`, label: 'Program', name: X.nameOf(data), object: 'program', data, msgs: bytes }); }
      else if (m?.kind === 'song') { const { d } = X.songOf(m.data); items.push({ key: `s${i}`, label: `Song ${++songs}`, name: X.songName(d), object: 'song', data: d, msgs: bytes }); }
      else items.push({ key: `x${i}`, label: describe(msgs[i]) || 'Other message', name: '', object: null, msgs: bytes });
    });
    return items;
  }
  const KIND = { name: 'program names', program: 'programs', mix: 'mixes', detune: 'detune styles', vibrato: 'vibrato styles', timing: 'timing styles', scoop: 'scoop styles', gender: 'gender styles', harmony: 'harmonies', custom: 'custom harmonies' };
  function describe(raw) {
    if (!X.isOurs(raw)) return null; const other = C.describe?.(raw); if (other) return other; const m = parse(raw); if (!m) return `${UNIT}: damaged message`;
    if (m.kind === 'program') return `${UNIT} program "${X.nameOf(m.data)}"`; if (m.kind === 'song') return `${UNIT} song "${X.textOf(m.data, 1, 16)}"`;
    if (m.kind === 'memory') return `${UNIT} ${m.blocks.map((b) => { const k = X.NEEDED.find((q) => X.TYPES[q].id === b.id); return `${KIND[k] || { 0xf1: 'song', 0xf2: 'song section' }[b.id] || 'data'}${b.count === 1 ? ` ${b.start + 1}` : ''}`; }).join(', ')}`;
    return { settings: `${UNIT} settings`, tables: `${UNIT} controllers and maps`, record: `${UNIT} style or harmony` }[m.kind] || `${UNIT} message ${m.op?.toString(16)}h`;
  }
  function sendQuestion(msgs) {
    const list = msgs.map(parse).filter(Boolean), whole = list.some((m) => m.kind === 'memory' && m.blocks.some((b) => b.count > 1)), some = list.some((m) => m.kind === 'memory'), settings = list.some((m) => m.kind === 'settings'), tables = list.some((m) => m.kind === 'tables'), adds = list.filter((m) => m.kind === 'program').length, songs = list.filter((m) => m.kind === 'song').length, text = [];
    if (whole) text.push('This replaces all user programs with their styles and harmonies.'); else if (some) text.push('This replaces programs, styles or harmonies in the unit\'s memory.');
    if (adds) text.push(`${adds === 1 ? 'The program goes' : `${adds} programs go`} into free user places.`); if (songs) text.push(`${songs === 1 ? 'The song goes' : `${songs} songs go`} into free places.`); if (settings || tables) text.push(`This replaces ${settings ? 'the settings' : 'the controllers and maps'}.${settings ? ' The unit restarts.' : ''}`);
    return text.length ? { title: 'Store', ok: 'Send', text: text.join(' '), ...(C.workstation ? {} : { more: 'The unit has no edit buffer: every message writes into its memory.' }), dumpFirst: some } : null;
  }
  function demoProgram(n) { const d = P.initProgram(`Demo ${n + 1}`); d[AT.mix] = 40 + n % 20; d[AT.mix + 1] = 100 - d[AT.mix]; if (n % 3 === 1) { d[AT.vibrato + 1 + 0] = 0x4c; d.set(X.textBytes('Light', 10), AT.vibrato + 1); d.set([10, 12, 14, 16], AT.vibrato + 15); } if (n % 4 === 2) d[AT.harmony[0] + 21] = 1; return d; }

  const def = {
    deviceId: false, minGap: 20, gapAfter: X.gapAfter, describe, recognise: X.isOurs, isOwn: X.isOurs, isRequest: () => false,
    sysex: { manufacturer: [0x00, 0x00, 0x10], model: X.PRODUCT }, skipOnSend: (raw) => X.refused(raw), simulate: () => X.simulate(demoProgram), libraryItems, sendQuestion, beforeWrite,
    objects: [programObject, songObject, settingsObject], ...C.def,
  };
  Object.assign(def, onlyOwn(def, X.isOurs, X.UNIT, true));
  return { def, X, P, toCommon, fromCommon, songParams, settingsParams, libraryItems, describe, sendQuestion, beforeWrite, putBack };
}
