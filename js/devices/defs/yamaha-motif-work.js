// Yamaha Motif ES line: what is open in the editor from its card files (Motif ES: .W7A, .W7V, .W7S, .W7P, .W7G, .W7W, each with a .W8) and MIDI
// files, and what its file pages do with it. Songs and patterns work as on the RS7000: yamaha-remix-work.js. No screens here.
//
// ws = { name, voices, drums, plugins, performances, masters: [record], arpeggios: [arpeggio] (yamaha-motif-arps.js), songChain: [number], system: record
//        | null (only a .W7A has it), songs, styles (the patterns, each with its chain), chains: [] (not used), samples (the waveforms), waiting }
// waiting: waveforms whose sound is in a second file that is not open yet: Map(file name without ending -> Map(row there -> sample))

import { keyText } from './yamaha-motif-params.js';
import { emptySongSetup, emptyStyleSetup } from './yamaha-rs7000-empty.js';
import { remixWork, midiTracks, LETTERS, fromGroove, meterAt, placeOf, tickOf } from './yamaha-remix-work.js';

const n3 = (v) => String(v).padStart(3, '0'), none = () => new Uint8Array(0);

/**
 * unit: as motifFiles takes it (yamaha-motif-files.js), def: the unit's definition, layout: the one whose bytes its files have, waveforms: it has
 *   user waveforms, plugins: false without plug-in boards, emptyItem(item, S): puts what this unit starts a song or pattern with in it, repair(file, { S, mixing }): what must be put right in a file the unit saved,
 *   firstNo: { list: the number of its first record }, templatesAt, settingsAt: where the system record has them, alone: what can be saved without a file with everything (text). F, S, A, SMP: the modules for
 *   this unit (yamaha-motif-card.js).
 */
export function motifWork(unit, { F, S, A, SMP }) {
  const { def, layout = def } = unit;
  const { SONG_FIELDS: SF, STYLE_FIELDS: YF, getField: get, setField: set } = S;
  const NAME = unit.name, five = () => Array(F.SCENES).fill(null);

  // ---- Voices the parts and phrases can play --------------------------------------------------------------------------
  const BANKS = def.format.banks.filter((b) => b.part !== false), KEYS = Array.from({ length: 73 }, (_, i) => [24 + i, keyText(i)]);
  const SAMPLE_BANK = [63, 50], OWN_BANK = [63, 60];
  const bankOf = (msb, lsb) => BANKS.find((b) => b.msb === msb && b.lsb === lsb);
  const X = {
    BANK_OPTIONS: BANKS.map((b) => [b.msb * 128 + b.lsb, b.label]),
    voiceOptions: (msb, lsb, name = () => '') => Array.from({ length: bankOf(msb, lsb)?.count ?? 128 }, (_, p) => [p, `${n3(p + 1)} ${name(p)}`.trimEnd()]),
    voiceName: (msb, lsb, pgm) => `${bankOf(msb, lsb)?.label ?? `Bank ${msb}/${lsb}`} ${n3(pgm + 1)}`,
    isKitBank: (msb) => msb === 127, KITS: [{ msb: 63, pgm: 0, name: 'Drum voice' }], kitNotes: () => KEYS,
  };
  const isDrum = (v) => bankOf(v.msb, v.lsb)?.object === 'drum';

  // ---- Songs and patterns ---------------------------------------------------------------------------------------------
  const MIXER_HEAD = { songs: 'MOTIF678SONG  VCV1.00   ', styles: 'MOTIF678PATT  VCV1.00   ' };
  /** A new song or pattern: the unit's own empty values, its mixing as the Mixing page starts. */
  function empty(kind, no) {
    const isStyle = kind === 'styles', setup = (isStyle ? emptyStyleSetup() : emptySongSetup()).slice(0, isStyle ? F.STYLE_SETUP : F.SONG_SETUP), D = isStyle ? YF : SF, m = new Uint8Array(F.MIXER);
    setup.set([0x37, 0x34, 0x35], 2); // the product number
    const ad = isStyle ? 0x248 : 0x4e; setup.fill(0, ad, ad + 14);
    for (let i = 0; i < 31; i++) setup[(isStyle ? 0xc38 : 0x61e) + 0x38 + i * 2] = 0; // no knobs of the RS7000
    Array.from(MIXER_HEAD[kind], (c, i) => { m[i] = c.charCodeAt(0); });
    m.fill(0x20, 0x1a, 0x1c); m.fill(0x20, 0x20, 0x30); m.fill(0x2a, 0x30, 0x42); m.fill(0xfe, 0xb8 + S.MIXING_SIZE + (unit.emptyItem ? 0 : 1));
    m.set(S.newMixing(), 0xb8);
    const at = (i, l) => 0xb8 + S.partParam(i, l).offset;
    for (let i = 0; i < 16; i++) { m[at(i, 'Receive channel')] = i; m[at(i, 'Reverb send')] = 12; }
    if (!unit.emptyItem) m.fill(127, 0xb8 + S.ARP_CHOICE, 0xb8 + S.ARP_CHOICE + 10); // no arpeggios
    const x = { no, setup: F.joined(setup, m), scenes: five(), table: new Uint8Array(F.TABLE).fill(255), own: [], ...(isStyle ? { phrases: Array.from({ length: F.USER_PHRASES }, none), chain: null } : { tracks: Array.from({ length: F.SONG_TRACKS }, none) }) };
    for (let t = 0; t < 16; t++) { set(x.setup, D.midiOut, t, t); set(x.setup, D.switches, t, 3); }
    unit.emptyItem?.(x, S);
    return x;
  }
  const isStyle = (x) => !!x.phrases;
  const fieldsOf = (x) => (isStyle(x) ? YF : SF);
  const mixing = (x) => S.mixingOf(x.setup, isStyle(x));
  /** The part a track plays: the one that receives its output channel. */
  function partOf(x, t) {
    const m = mixing(x), ch = get(x.setup, fieldsOf(x).midiOut, t), at = (p) => m[S.partParam(p, 'Receive channel').offset];
    return at(t) === ch ? t : Math.max(0, Array.from({ length: 16 }, (_, p) => p).findIndex((p) => at(p) === ch));
  }
  const bankAt = (p) => S.partParam(p, 'Bank').offset;
  const voiceOfPart = (x, p) => { const m = mixing(x), o = bankAt(p); return { msb: m[o], lsb: m[o + 1], pgm: m[o + 2] }; };
  function setVoiceOfPart(x, p, msb, lsb, pgm) { const list = X.voiceOptions(msb, lsb); mixing(x).set([msb, lsb, list.some(([v]) => v === pgm) ? pgm : 0], bankAt(p)); WORK.forget(x); }
  const partVoice = (x, t) => voiceOfPart(x, partOf(x, t));

  const WORK = remixWork({ name: NAME, F, S, X: { ...X, isKitBank: () => false }, empty, partVoice, ownVoice: (p, t) => !get(p.setup, YF.ownVoice, t), PHRASE_KINDS: [], presetPhrases: () => [], phrasePlace: 0, noStyleName: '(no name)',
    more: {}, max: {} });
  const { find, freeNo, put, remove, nameOf, itemLabel, setName, renumber, diskName, kitMap, forget, snapshot, putBack, readMeterTrack, readTempoTrack, songMeasures, usedTracks, tempoList, setTempos, kindCode, cellAt, setCell, cellText, sectionLength, copySection, sectionUsed, phraseUses, phraseTrack, userPhrase, setPhrase, newPhrase, phraseVoice, phraseFromPattern, songToMidi, phraseToMidi, phraseFromMidi, MAX } = WORK;
  const newWork = () => ({ ...WORK.newWork(), voices: [], drums: [], plugins: [], performances: [], masters: [], multis: [], remotes: [], arpeggios: [], songChain: [], playChain: null, system: null, samples: [], waiting: new Map() });

  /** A drum voice makes its track a drum track in the note editors. */
  const drums = (p, voice) => ({ ...p, parts: p.parts.map((q, i) => { const v = voice(i); return isDrum(v) && q.kind !== 'drum' ? { ...q, kind: 'drum', kit: '63/0' } : q; }) });
  const shown = new WeakMap(); // pattern as remix-work has it -> the same with its drum tracks
  function songPattern(song) {
    const p = WORK.songPattern(song);
    if (!shown.has(p)) shown.set(p, drums(p, (t) => partVoice(song, t)));
    return shown.get(p);
  }
  const keepSongPattern = (song, p) => WORK.keepSongPattern(song, p);
  const phrasePattern = (x, ph, t) => drums(WORK.phrasePattern(x, ph, t), () => phraseVoice(x, ph, t));
  const songFromMidi = (bytes, no, name) => WORK.songFromMidi(bytes, no, name);

  // ---- The chain of a pattern: its sections one after the other, time signatures, tempo changes, muted tracks ------------
  const CHAIN = { sections: 0, meters: 1, tempo: 2, mutes: 3 };
  const readSections = (x) => (x.chain ? F.readChain(x.chain.tracks[CHAIN.sections]).items.filter((e) => e.section !== undefined).map(({ measure, section }) => ({ measure, section })) : []);
  const chainOf = (x) => (x.chain ??= { tempo: get(x.setup, YF.tempo) / 10, tracks: Array.from({ length: 4 }, none) });
  const byMeasure = (items) => [...new Map(items.map((e) => [e.measure, e])).values()].sort((a, b) => a.measure - b.measure);
  /** The unit writes the number of the pattern at the first entry. */
  const sectionTrack = (list, no, measures) => (list.length ? F.writeChain({ items: list.map((e, i) => ({ measure: e.measure, ...(i ? {} : { style: { user: no } }), section: e.section })), measures }) : none());
  function setSections(x, items) { const c = chainOf(x), list = byMeasure(items); c.tracks[CHAIN.sections] = sectionTrack(list, x.no, list.length ? Math.max(F.readChain(c.tracks[CHAIN.sections]).measures, list.at(-1).measure) : 0); drop(x); }
  const chainMeters = (x) => (x.chain ? F.readMeters(x.chain.tracks[CHAIN.meters]).items : []);
  const chainTempos = (x) => (x.chain ? F.readTrack(x.chain.tracks[CHAIN.tempo]).events.filter((e) => e.tempo !== undefined && e.tick > 0).map(({ tick, tempo }) => ({ tick, tempo })) : []);
  const chainMutes = (x) => (x.chain ? F.readSceneTrack(x.chain.tracks[CHAIN.mutes]).events : []);
  const put3 = (x, key, list, write) => { chainOf(x).tracks[CHAIN[key]] = list.length ? write(list) : none(); drop(x); };
  const last = (list) => Math.max(0, ...list.map((e) => e.tick));
  function setChainMeters(x, items) {
    const old = chainMeters(x), tempos = chainTempos(x), mutes = chainMutes(x), list = byMeasure(items), move = (l) => l.map((e) => ({ ...e, tick: tickOf(list, placeOf(old, e.tick)) }));
    put3(x, 'meters', list, (l) => F.writeMeters({ items: l, measures: l.at(-1).measure }));
    if (tempos.length) setChainTempos(x, x.chain?.tempo ?? get(x.setup, YF.tempo) / 10, move(tempos));
    if (mutes.length) setChainMutes(x, move(mutes));
  }
  function setChainTempos(x, tempo, list) { chainOf(x).tempo = tempo; const l = [...list].sort((a, b) => a.tick - b.tick); put3(x, 'tempo', l, () => F.writeTrack({ events: [{ tick: 0, tempo }, ...l.filter((e) => e.tick > 0)], length: last(l) })); }
  const setChainMutes = (x, list) => put3(x, 'mutes', [...list].sort((a, b) => a.tick - b.tick), (l) => F.writeSceneTrack({ events: l, length: last(l) }));
  /** Nothing in it: the pattern has no chain. */
  function drop(x) { if (x.chain && x.chain.tracks.every((t) => !t.length)) x.chain = null; }

  // ---- Scenes ---------------------------------------------------------------------------------------------------------
  const sceneEvents = (song) => F.readSceneTrack(song.tracks[F.SCENE_TRACK]).events;
  function setSceneEvents(song, events) { const old = F.readSceneTrack(song.tracks[F.SCENE_TRACK]); song.tracks[F.SCENE_TRACK] = events.length ? F.writeSceneTrack({ events, length: Math.max(old.length, last(events)) }) : none(); }
  /** Other time signatures: the scenes stay in their measure and beat, as the tempo changes do. */
  function setMeters(song, items) {
    const events = sceneEvents(song), old = readMeterTrack(song).items;
    WORK.setMeters(song, items);
    if (events.length) { const now = readMeterTrack(song).items; setSceneEvents(song, events.map((e) => ({ ...e, tick: tickOf(now, placeOf(old, e.tick)) }))); }
  }
  function storeScene(x, i) {
    const old = x.scenes[i]?.seq;
    x.scenes[i] = { seq: S.makeScene(x.setup, isStyle(x), old ? { transpose: get(old, S.SCENE.transpose), mutes: get(old, S.SCENE.mutes) } : {}), mix: i < F.SCENE_LEVELS ? S.makeLevels(mixing(x)) : null };
  }
  function useScene(x, i) { const s = x.scenes[i]; if (s.seq) S.useScene(x.setup, isStyle(x), s.seq); if (s.mix) S.useLevels(mixing(x), s.mix); forget(x); }

  // ---- Waveforms ------------------------------------------------------------------------------------------------------
  const NO_SAMPLE = 0xffff;
  const putWord = (t, i, v) => { t[i * 2] = v >> 8; t[i * 2 + 1] = v & 255; };
  const sampleAt = F.tableWord, setSampleAt = putWord;
  const sample = (ws, no) => ws.samples.find((s) => s.no === no) ?? null;
  const freeSample = (ws) => Array.from({ length: F.WAVEFORMS }, (_, i) => i).findIndex((no) => !sample(ws, no));
  function putSample(ws, s) { ws.samples = [...ws.samples.filter((x) => x.no !== s.no), s].sort((a, b) => a.no - b.no); ws.changed = true; }
  const newSample = (no, name, elements) => ({ no, name: name.slice(0, 10), category: 0, elements });
  /** Where a voice names a user waveform: [{ at: offset of its two 7 bit bytes }]. */
  const K = layout.format.KIND, VOICE_AT = K.voice.blocks.filter((b) => b.base === '410000').map((b) => b.at), KEY_AT = K.drum.blocks.filter((b) => b.base === '470000').map((b) => b.at);
  function wavePlaces(r) {
    const d = r.data;
    if (unit.waveforms === false) return [];
    return r.kind === 'DVC' ? KEY_AT.filter((o) => d[o + 1] === 2).map((o) => o + 6) : r.kind === 'NVC' || r.kind === 'MXV' ? VOICE_AT.filter((o) => d[o + 1] === 1).map((o) => o + 3) : [];
  }
  const waveAt = (d, o) => (d[o] << 7) | d[o + 1];
  /** The numbers of the user waveforms a voice plays. */
  const wavesOf = (r) => [...new Set(wavePlaces(r).map((o) => waveAt(r.data, o)))];
  /** The same voice with other numbers of its waveforms: Map(old -> new). */
  function moveWaves(r, map) { const data = Uint8Array.from(r.data); for (const o of wavePlaces(r)) { const to = map.get(waveAt(data, o)); if (to !== undefined) data.set([to >> 7, to & 127], o); } return { ...r, data }; }
  const VOICES = ['voices', 'drums'];
  /** Where a waveform is played, as texts. */
  function sampleUses(ws, no) {
    const at = (t, l) => Array.from({ length: 128 }, (_, i) => i).filter((i) => F.tableWord(t, i) === no).map((i) => `${l}, sample voice ${n3(i + 1)}`);
    const items = [['songs', 'Song'], ['styles', 'Pattern']].flatMap(([k, w]) => ws[k].flatMap((x) => [...at(x.table, `${w} ${itemLabel(k, x)}`), ...x.own.filter((v) => wavesOf(v).includes(no)).map((v) => `${w} ${itemLabel(k, x)}, mixing voice ${v.no % 16 + 1}`)]));
    return [...items, ...VOICES.flatMap((k) => ws[k].filter((r) => wavesOf(r).includes(no)).map((r) => `${bankLabel(k, r)} ${r.name}`))];
  }
  function removeSample(ws, no) {
    for (const x of [...ws.songs, ...ws.styles]) for (let i = 0; i < x.table.length / 2; i++) if (F.tableWord(x.table, i) === no) putWord(x.table, i, NO_SAMPLE);
    ws.samples = ws.samples.filter((s) => s.no !== no); ws.changed = true;
  }
  const missing = (list) => list.filter((s) => !s.elements);
  /** The sound of a second file (.W8A ...) goes to the waveforms of the file of the same name; with none open they come in as new ones. */
  function takeWaves(ws, bytes, stem) {
    const waves = SMP.readWaves(bytes), map = ws.waiting.get(stem.toUpperCase());
    let count = 0;
    for (const [row, elements] of waves) {
      let s = map ? map.get(row) : null;
      if (map && !s) continue;
      if (!s) { const no = freeSample(ws); if (no < 0) throw new Error(`All ${F.WAVEFORMS} waveforms are used.`); s = newSample(no, `Waveform${n3(row + 1)}`.slice(0, 10), null); putSample(ws, s); }
      s.elements = elements; count++;
    }
    ws.waiting.delete(stem.toUpperCase());
    return { count, known: !!map };
  }
  /** The waveforms of an opened file get numbers that are free here; its tables and voices follow. all: a .W7A, they keep their numbers. */
  function takeSamples(ws, file, stem, all) {
    const map = new Map(), rows = new Map();
    if (!all && file.samples.length > F.WAVEFORMS - ws.samples.length) throw new Error(`The file has ${file.samples.length} waveforms; ${F.WAVEFORMS - ws.samples.length} places are free.`);
    for (const s of file.samples) { const no = all || !sample(ws, s.no) ? s.no : freeSample(ws), mine = { ...s, no }; map.set(s.no, no); rows.set(s.row, mine); putSample(ws, mine); }
    if (rows.size) ws.waiting.set(stem.toUpperCase(), rows);
    if (all) return;
    for (const x of [...file.songs, ...file.styles]) {
      for (let i = 0; i < 128; i++) { const to = map.get(F.tableWord(x.table, i)); if (to !== undefined) putWord(x.table, i, to); }
      x.own = x.own.map((v) => moveWaves(v, map));
    }
    for (const k of VOICES) file[k] = file[k].map((r) => moveWaves(r, map));
  }

  // ---- Opening --------------------------------------------------------------------------------------------------------
  const readFile = (bytes) => { const f = F.readFile(bytes); unit.repair?.(f, { S, mixing }); f.arpeggios = f.arpeggios ? A.readArps(f.arpeggios.data) : []; f.songChain = f.songChain ? readSongChain(f.songChain.data) : []; return f; };
  /** What a file is: 'all' | 'voices' | 'songs' | 'patterns' | 'arpeggios' | 'waves' | 'sound' | 'midi' | null. */
  const kindOf = (bytes) => F.fileKind(bytes) ?? (String.fromCharCode(...bytes.subarray(0, 4)) === 'MThd' ? 'midi' : null);
  function adopt(ws, file, _item, stem) { ws.waiting = new Map(); const list = ws.samples; ws.samples = []; takeSamples(ws, { ...file, samples: list }, stem, true); return []; }
  /** Open a file that is not a .W7A into what is there: { items: [[kind, item]] still to be placed, taken: texts }. */
  function takeFile(ws, file, stem) {
    takeSamples(ws, file, stem, false);
    const taken = [];
    if (file.kind === 'voices') { for (const k of ['voices', 'drums', 'plugins']) ws[k] = file[k]; taken.push(`${file.voices.length} voices, ${file.drums.length} drum voices${unit.plugins === false ? '' : `, ${file.plugins.length} plug-in voices`}`); }
    if (file.kind === 'arpeggios') { ws.arpeggios = file.arpeggios; taken.push(`${file.arpeggios.length} user arpeggios`); }
    if (file.kind === 'chain') { ws.playChain = file.playChain; taken.push('the chain'); }
    if (file.kind === 'waves') taken.push(`${file.samples.length} waveforms`);
    if (file.kind === 'songs' && file.songChain.length && !ws.songChain.length) { ws.songChain = file.songChain; taken.push('the song chain'); }
    return { items: [...file.songs.map((x) => ['songs', x]), ...file.styles.map((x) => ['styles', x])], taken };
  }

  // ---- Saving ---------------------------------------------------------------------------------------------------------
  const ALL = F.extensions('all')[0];
  /** A song or pattern as it goes into a file: the number of a pattern stands in its chain too. */
  const forFile = (x) => { const list = isStyle(x) && x.chain ? readSections(x) : []; return list.length ? { ...x, chain: { ...x.chain, tracks: x.chain.tracks.map((t, i) => (i === CHAIN.sections ? sectionTrack(list, x.no, F.readChain(t).measures) : t)) } } : x; };
  const arpRecord = (list) => ({ kind: 'ARP', name: 'UserARP', label: F.zeros('UserARP ', F.NAMES), no: 0, links: [], data: A.writeArps(list) });
  const chainRecord = (list) => ({ kind: 'SCH', name: '', label: new Uint8Array(F.NAMES), no: 0, links: [], data: writeSongChain(list) });
  /** One save as the unit makes it: two files, the second with the sound. kind: 'all', 'voices', 'songs', 'patterns', 'arpeggios', 'waves'; only: these songs or patterns. */
  function save(kind, ws, only = null) {
    const all = kind === 'all', f = { ...ws, kind, songs: kind === 'songs' && only ? only : ws.songs, styles: (kind === 'patterns' && only ? only : ws.styles).map(forFile), arpeggios: arpRecord(ws.arpeggios), songChain: chainRecord(ws.songChain) };
    if (all && !ws.system) throw new Error(`A .${ALL} also holds the voices and the system settings, and loading it replaces them all. First open a .${ALL} that your ${NAME} saved. ${unit.alone} can be saved without one.`);
    if (kind === 'voices' && !ws.voices.length) throw new Error(`No voices are open. First open a .${ALL} or .${F.extensions('voices')[0]} that your ${NAME} saved.`);
    if (kind === 'chain' && !ws.playChain) throw new Error(`No chain is open. First open a .${ALL} or .${F.extensions('chain')[0]} that your ${NAME} saved.`);
    const items = kind === 'songs' ? f.songs : kind === 'patterns' ? f.styles : [], used = new Set([...items.flatMap((x) => [...F.usedSamples(x.table), ...x.own.flatMap(wavesOf)]), ...(kind === 'voices' ? VOICES.flatMap((k) => ws[k].flatMap(wavesOf)) : [])]);
    const samples = all || kind === 'waves' ? ws.samples : ws.samples.filter((s) => used.has(s.no));
    if (missing(samples).length) throw new Error(`The sound of ${missing(samples).length} waveforms is missing. First open the .${F.letter}8 file of the same name as the .${F.letter}7 file they came from.`);
    const [first, second] = F.extensions(kind);
    return [[first, F.writeFile({ ...f, samples }, wavesOf)], ...(unit.waveforms ? [[second, SMP.writeWaves(samples)]] : [])];
  }
  const filesOf = (kind, x, ws) => (kind === 'all' ? save('all', ws) : save(kind === 'styles' ? 'patterns' : kind, ws, [x]));
  const saveAll = (ws) => save('all', ws)[0][1];
  const saveOne = (kind, x, ws) => filesOf(kind, x, ws)[0][1];
  const memoryUse = () => null;

  // ---- The song chain: the numbers of the songs, 7F stop, 7E end, 7D skip ---------------------------------------------------------
  /** What a step can do beside playing a song. */
  const CHAIN_STEPS = [[0x7d, 'Skip'], [0x7f, 'Stop here'], [0x7e, 'End']];
  function readSongChain(d) { let n = d.length; while (n && d[n - 1] === F.chainFill) n--; return Array.from(d.subarray(0, n)); }
  function writeSongChain(list) { const d = new Uint8Array(F.SONG_CHAIN).fill(F.chainFill); d.set(list.slice(0, F.SONG_CHAIN)); return d; }

  // ---- The sounds of a file and the live pages ------------------------------------------------------------------------
  /** Banks of sounds: list in ws, object of the live pages, first record number, how many, the memory of the unit they come from. */
  const SOUNDS = [
    ...[['voices', 'voice', unit.firstNo ? 10 : 8], ['drums', 'drum', 0x28], ['performances', 'performance', 0x40], ['multis', 'mixing', 0x41], ['masters', 'master', 0x70], ['remotes', 'remote', 0x60]]
      .flatMap(([list, object, from]) => (def.format.memories[object] ?? []).filter((b) => b[4]).map(([bank, label, , count]) => ({ key: `${list}${bank}`, list, object, label, first: (unit.firstNo?.[list] ?? 0) + (list === 'voices' && !unit.firstNo ? bank : bank - from) * 0x10000, count, memory: bank }))),
    ...[1, 2, 3].map((n) => ({ key: `plug${n}`, list: 'plugins', object: null, label: `Plug-in voices ${n}`, first: 0x180000 + (n - 1) * 0x10000, count: 64 })),
  ].filter((b) => b.object || unit.plugins !== false);
  function bankLabel(list, r) { const b = SOUNDS.find((q) => q.list === list && r.no >= q.first && r.no < q.first + q.count); return b ? `${b.label} ${n3(r.no - b.first + 1)}` : list; }
  const objectOf = (key) => def.objects.find((o) => o.key === key);
  /** The bytes of a record as the live page has them. A drum voice has 23 more keys in a file, which nothing plays: they stay. */
  const pageData = (b, r) => S.FORM.toLive(b.object, r.data);
  const nameIn = (d, size = F.VOICE_NAME) => String.fromCharCode(...d.subarray(0, size)).replace(/[\0\xff]/g, ' ').trimEnd();
  /** A record with other bytes of the live page. */
  function withData(b, r, data) { const d = S.FORM.toFile(b.object, data, r.data); const size = b.object === 'remote' ? 13 : F.VOICE_NAME; return { ...r, data: d, label: F.zeros(String.fromCharCode(...d.subarray(0, size)), F.NAMES), name: nameIn(d, size) }; }
  function putRecord(ws, list, r) { ws[list] = ws[list].map((x) => (x.no === r.no ? r : x)); ws.changed = true; }

  /** The 16 mixing voices of a song or pattern: record or null. */
  const ownVoices = (x) => Array.from({ length: 16 }, (_, i) => x.own.find((v) => v.no % 16 === i) ?? null);
  const ownData = (v) => S.FORM.toLive('voice', v.data);
  /** data: as the Voice page has it. */
  function setOwnVoice(x, i, page) { const data = page && S.FORM.toFile('voice', page, new Uint8Array(K.voice.size)); x.own = [...x.own.filter((v) => v.no % 16 !== i), ...(data ? [{ kind: 'MXV', name: nameIn(data), label: F.zeros(String.fromCharCode(...data.subarray(0, F.VOICE_NAME)), F.NAMES), no: i, links: [], data: Uint8Array.from(data) }] : [])].sort((a, b) => a.no - b.no); }

  /** The 32 mixing templates among the system settings of a .W7A. */
  const TEMPLATES = unit.templatesAt ?? 0xc17;
  const TEMPLATE_COUNT = F.templates;
  const templateAt = (i) => TEMPLATES + i * S.MIXING_SIZE;
  const template = (ws, i) => S.FORM.toLive('mixing', ws.system.data.subarray(templateAt(i), templateAt(i) + S.MIXING_SIZE));
  const templateName = (ws, i) => nameIn(ws.system.data.subarray(templateAt(i)));
  function setTemplate(ws, i, data) { const d = Uint8Array.from(ws.system.data); const at = templateAt(i); d.set(S.FORM.toFile('mixing', data, d.subarray(at, at + S.MIXING_SIZE)), at); ws.system = { ...ws.system, data: d }; }
  /** The system settings in a .W7A, as the System page has them. */
  const SETTINGS = unit.settingsAt ?? 0x60;
  const systemData = (ws) => S.FORM.toLive('system', ws.system.data.subarray(SETTINGS));
  function setSystem(ws, data) { const d = Uint8Array.from(ws.system.data); d.set(S.FORM.toFile('system', data, d.subarray(SETTINGS)), SETTINGS); ws.system = { ...ws.system, data: d }; }

  /** The sounds of a .W7A or .W7V for the Head Library, as the unit would send them; null for any other file. */
  function libraryItems(bytes) {
    if (!['all', 'voices'].includes(F.fileKind(bytes))) return null;
    const f = F.readFile(bytes), msgs = [];
    for (const b of SOUNDS) if (b.object && b.object !== 'master' && b.object !== 'remote') for (const r of f[b.list]) {
      if (r.no < b.first || r.no >= b.first + b.count || !r.data.some(Boolean)) continue;
      msgs.push(...def.format.toMessages(b.object, {}, pageData(b, r), [b.memory, r.no - b.first]).map((m) => Uint8Array.from(m)));
    }
    return def.libraryItems(msgs);
  }
  return { NAME, OWN_BANK, setSampleAt, ALL, midiTracks, LETTERS, fromGroove, meterAt, placeOf, tickOf, SAMPLE_BANK, X, empty, isStyle, fieldsOf, mixing, partOf, voiceOfPart, setVoiceOfPart, newWork, songPattern, keepSongPattern, phrasePattern,
    songFromMidi, readSections, setSections, chainMeters, chainTempos, chainMutes, setChainMeters, setChainTempos, setChainMutes, sceneEvents,
    setSceneEvents, setMeters, storeScene, useScene, NO_SAMPLE, sampleAt, sample, freeSample, putSample, newSample, wavesOf, sampleUses, removeSample,
    missing, takeWaves, readFile, kindOf, adopt, takeFile, save, filesOf, saveAll, saveOne, memoryUse, CHAIN_STEPS, readSongChain, SOUNDS, pageData,
    withData, putRecord, ownVoices, ownData, setOwnVoice, TEMPLATE_COUNT, template, templateName, setTemplate, systemData, setSystem, libraryItems, find, freeNo,
    put, remove, nameOf, itemLabel, setName, renumber, diskName, kitMap, forget, snapshot, putBack, readMeterTrack, readTempoTrack, songMeasures,
    usedTracks, tempoList, setTempos, kindCode, cellAt, setCell, cellText, sectionLength, copySection, sectionUsed, phraseUses, phraseTrack, userPhrase,
    setPhrase, newPhrase, phraseVoice, phraseFromPattern, songToMidi, phraseToMidi, phraseFromMidi, MAX };
}
