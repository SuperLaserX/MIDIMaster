// Yamaha's remixers whose songs, styles and chains are only in disk files (RM1x, RS7000): what is open in the editor and what its pages do
// with it. remixWork(unit) gives a unit its functions. No screens here, so all of it is tested by itself (tests/yamaha-rm1x.test.js,
// tests/yamaha-rs7000.test.js). The editor never changes an opened file: every save is a new one.
//
// ws = { name, settings | null, songs, styles, chains, ..., changed }
// song  = { no, tracks: [16 tracks, tempo, meter, ...], setup }, style = { no, phrases: [256], setup }, chain = { no, name, tracks }

import * as MF from './yamaha-qy700-smf.js';
import * as U from './yamaha-item-undo.js';
import { toGroove, fromGroove, meterAt, placeOf, tickOf, midiTracks } from './yamaha-qy700-work.js';
import { sortEvents } from '../generic/groove/model.js';

export { fromGroove, meterAt, placeOf, tickOf, midiTracks };
const n2 = (v) => String(v).padStart(2, '0'), n3 = (v) => String(v).padStart(3, '0');
export const LETTERS = [...'ABCDEFGHIJKLMNOP'];

/**
 * unit: { name, F: its file module, S: { SONG_FIELDS, STYLE_FIELDS, getField, setField, USER, NONE }, X: its tone generator module (voices, kits),
 *   empty(kind, no): a new song, style or chain, partVoice(item, track), ownVoice(style, track): plays with the track's voice, not the phrase's,
 *   PHRASE_KINDS, presetPhrases(category), PRESETS: names of the preset styles, stylePrefix, noStyleName, phrasePlace: what stands in the
 *   setup for a phrase that exists, more: further lists of the workspace, max: their sizes }
 */
export function remixWork({ name: UNIT, F, S, X, empty, partVoice, ownVoice, PHRASE_KINDS, presetPhrases, PRESETS = [], stylePrefix = '', noStyleName = '(no name)', phrasePlace, more = {}, max = {} }) {
  const { SONG_FIELDS: SF, STYLE_FIELDS: YF, getField: get, setField: set } = S;
  // ---- The workspace ------------------------------------------------------------------------------------------------
  const newWork = () => ({ name: '', settings: null, songs: [], styles: [], chains: [], ...more, changed: false });
  const MAX = { songs: F.SONGS, styles: F.STYLES, chains: F.CHAINS, ...max };
  const find = (ws, kind, no) => ws[kind].find((x) => x.no === no) ?? null;
  const freeNo = (ws, kind) => Array.from({ length: MAX[kind] }, (_, i) => i).findIndex((no) => !find(ws, kind, no));
  function put(ws, kind, item) { ws[kind] = [...ws[kind].filter((x) => x.no !== item.no), item].sort((a, b) => a.no - b.no); ws.changed = true; }
  function remove(ws, kind, no) { ws[kind] = ws[kind].filter((x) => x.no !== no); ws.changed = true; }

  const none = () => new Uint8Array(0);
  const nameOf = (kind, x) => (kind === 'chains' ? x.name : get(x.setup, kind === 'songs' ? SF.name : YF.name));
  const itemLabel = (kind, x) => `${kind === 'styles' ? stylePrefix : ''}${n2(x.no + 1)} ${nameOf(kind, x) || (kind === 'styles' ? noStyleName : '(no name)')}`;
  function setName(kind, x, v) { if (kind === 'chains') x.name = v; else set(x.setup, kind === 'songs' ? SF.name : YF.name, 0, v); }

  /** Give an item another number; one already there takes the old number. The chains follow a style: those changed are the answer. */
  function renumber(ws, kind, from, to) {
    const moved = [];
    if (from === to) return moved;
    for (const x of ws[kind]) x.no = x.no === from ? to : x.no === to ? from : x.no;
    ws[kind].sort((a, b) => a.no - b.no);
    if (kind === 'styles') for (const c of ws.chains) {
      const t = F.readChain(c.tracks[0]);
      if (!t.items.some((e) => e.style?.user === from || e.style?.user === to)) continue;
      c.tracks[0] = F.writeChain({ ...t, items: t.items.map((e) => (e.style?.user === from ? { ...e, style: { user: to } } : e.style?.user === to ? { ...e, style: { user: from } } : e)) });
      moved.push(c);
    }
    ws.changed = true;
    return moved;
  }

  /** A name for a disk file: 8 letters and numbers. */
  const diskName = (name, ext) => `${name.toUpperCase().replace(/[^A-Z0-9_-]+/g, '').slice(0, 8) || UNIT.toUpperCase()}.${ext}`;

  // ---- Voices -------------------------------------------------------------------------------------------------------
  /** The drum kits play one map of 72 sounds: the notes for the groove editors. */
  const kitMap = (key) => {
    const [msb, pgm] = String(key).split('/').map(Number), kit = X.KITS.find((k) => k.msb === msb && k.pgm === pgm) ?? X.KITS[0];
    return { key, label: kit.name, map: X.kitNotes(126, 0).map(([note, name]) => ({ note, sound: name, label: name })) };
  };
  const partOf = (v, i, label, more = {}) => {
    const kit = X.isKitBank(v.msb);
    return { key: `t${i}`, label, kind: kit ? 'drum' : 'melodic', channel: i, ...(kit ? { kit: `${v.msb}/${v.pgm}` } : {}), sound: { label: X.voiceName(v.msb, v.lsb, v.pgm) }, ...more };
  };

  // ---- Tracks as a groove pattern (generic/groove/model.js) ---------------------------------------------------------
  const trackOf = (list) => list.map(fromGroove).sort((a, b) => a.tick - b.tick || (a.note !== undefined) - (b.note !== undefined));
  const endOf = (events) => events.reduce((m, e) => Math.max(m, e.tick + (e.gate ?? 0)), 0);
  const upTo = (n, bar) => Math.max(1, Math.ceil(n / bar)) * bar;
  const sig = (meter) => { const m = F.meterOf(meter); return [m.num, m.den]; };

  const cache = new WeakMap(); // song -> its pattern as the editors last had it
  const forget = (x) => { cache.delete(x); };
  /** What the pages change of an item or the settings, for their undo (yamaha-item-undo.js); notes: the note editors' pattern too. */
  const snapshot = (x, notes = false) => U.snapshot(x, notes ? cache.get(x) ?? null : null);
  function putBack(x, s) { U.putBack(x, s); if (s.notes) cache.set(x, s.notes); else forget(x); }
  const readMeterTrack = (song) => F.readMeters(song.tracks[F.METER_TRACK]);
  const readTempoTrack = (song) => F.readTrack(song.tracks[F.TEMPO_TRACK]);

  /** A song's 16 tracks as one pattern. */
  function songPattern(song) {
    if (cache.has(song)) return cache.get(song);
    const meter = meterAt(readMeterTrack(song).items, 0), bar = F.meterTicks(meter), tracks = song.tracks.slice(0, F.TRACKS).map((t) => F.readTrack(t));
    const p = sortEvents({
      name: nameOf('songs', song), ppq: F.PPQ, timeSig: sig(meter), tempo: get(song.setup, SF.tempo) / 10, swing: 0.5,
      length: upTo(Math.max(...tracks.map((t) => Math.max(t.length, endOf(t.events))), 8 * bar), bar),
      parts: tracks.map((t, i) => {
        const e = t.events.find((x) => x.program !== undefined); // a voice in the track counts first
        return partOf({ ...partVoice(song, i), ...(e ? { pgm: e.program, ...(e.flag ? { msb: e.bank[0], lsb: e.bank[1] } : {}) } : {}) }, i, `Track ${i + 1}`, { mute: false });
      }),
      events: tracks.flatMap((t, i) => t.events.map((e) => toGroove(e, `t${i}`))),
    });
    cache.set(song, p);
    return p;
  }
  /** Put an edited pattern back into the song: only the tracks that changed are written again. */
  function keepSongPattern(song, p) {
    const old = songPattern(song), longer = p.length !== old.length;
    for (let i = 0; i < F.TRACKS; i++) {
      const key = `t${i}`, now = p.events.filter((e) => e.part === key), was = old.events.filter((e) => e.part === key);
      if (!longer && now.length === was.length && now.every((e, k) => e === was[k])) continue;
      if (!now.length) { song.tracks[i] = none(); continue; }
      const events = trackOf(now), length = longer ? p.length : song.tracks[i].length ? Math.min(p.length, F.readTrack(song.tracks[i]).length) : 0;
      song.tracks[i] = F.writeTrack({ events, length: Math.max(events.at(-1).tick, length) });
    }
    if (p.tempo !== old.tempo) setTempos(song, p.tempo, tempoList(song));
    cache.set(song, p);
  }
  function songMeasures(song) {
    const m = readMeterTrack(song), n = songPattern(song).length;
    let k = 0;
    while (k < 999 && MF.measureTicks(m.items, k) < n) k++;
    return k;
  }
  const usedTracks = (song) => song.tracks.slice(0, F.TRACKS).filter((t) => t.length).length;

  // ---- Tempo and meters ---------------------------------------------------------------------------------------------
  /** The tempo changes after the start: [{ tick, tempo }]. */
  const tempoList = (song) => readTempoTrack(song).events.filter((e) => e.tempo !== undefined && e.tick > 0).map(({ tick, tempo }) => ({ tick, tempo }));
  /** The song's tempo and its changes. The unit keeps the first tempo in the track too when there are changes. */
  function setTempos(song, tempo, list) {
    set(song.setup, SF.tempo, 0, Math.round(tempo * 10));
    const t = readTempoTrack(song), at = new Map(list.filter((e) => e.tick > 0).map((e) => [e.tick, e.tempo]));
    const events = [...t.events.filter((e) => e.tempo === undefined), ...(at.size ? [[0, tempo], ...at] : []).map(([tick, bpm]) => ({ tick, tempo: bpm }))].sort((a, b) => a.tick - b.tick);
    song.tracks[F.TEMPO_TRACK] = events.length ? F.writeTrack({ events, length: Math.max(t.length, events.at(-1).tick) }) : none();
  }
  const meterList = (items) => [...new Map(items.map((e) => [e.measure, e])).values()].sort((a, b) => a.measure - b.measure);
  const meterTrack = (list, old) => (list.length ? F.writeMeters({ items: list, measures: Math.max(old.measures, list.at(-1).measure + 1) }) : none());
  /** The meters: [{ measure, meter }]. Tempo changes stay in their measure and beat. */
  function setMeters(song, items) {
    const old = readMeterTrack(song), tempos = tempoList(song), list = meterList(items);
    song.tracks[F.METER_TRACK] = meterTrack(list, old);
    if (tempos.length) setTempos(song, get(song.setup, SF.tempo) / 10, tempos.map((e) => ({ tempo: e.tempo, tick: tickOf(list, placeOf(old.items, e.tick)) })));
    forget(song);
  }

  // ---- Chains -------------------------------------------------------------------------------------------------------
  const readChain = (c) => F.readChain(c.tracks[0]);
  const chainMeters = (c) => F.readMeters(c.tracks[1]);
  function setChain(c, items) {
    const old = readChain(c), list = meterList(items);
    c.tracks[0] = list.length ? F.writeChain({ items: list, measures: Math.max(old.measures, list.at(-1).measure + 1) }) : none();
  }
  function setChainMeters(c, items) { c.tracks[1] = meterTrack(meterList(items), chainMeters(c)); }
  const presetStyleLabel = (n) => `P${n2(n + 1)} ${PRESETS[n]}`;

  // ---- Styles: which phrases the sections play ----------------------------------------------------------------------
  const kindCode = (c) => `${PHRASE_KINDS[c >> 3][0]}${(c & 7) + 1}`;
  /** What track t of section s plays: { category, no } of a preset phrase, { user } or null. */
  function cellAt(style, s, t) {
    const i = s * 16 + t, c = get(style.setup, YF.category, i), no = get(style.setup, YF.phrase, i);
    return c === S.NONE ? null : c === S.USER ? { user: no } : { category: c, no };
  }
  function setCell(style, s, t, cell) {
    const i = s * 16 + t, b = style.setup;
    set(b, YF.category, i, !cell ? S.NONE : cell.user !== undefined ? S.USER : cell.category);
    set(b, YF.phrase, i, !cell ? S.NONE : cell.user ?? cell.no);
  }
  function cellText(style, cell) {
    if (!cell) return { code: '', name: '', measures: 0 };
    if (cell.user === undefined) { const p = presetPhrases(cell.category)[cell.no]; return { code: `${kindCode(cell.category)} ${n3(cell.no + 1)}`, name: p?.name ?? '', measures: p?.measures ?? 0 }; }
    const u = userPhrase(style, cell.user);
    return { code: `US ${n3(cell.user + 1)}`, name: u ? u.name || '(no name)' : '(empty)', measures: u?.measures ?? 0 };
  }
  const sectionLength = (style, s) => get(style.setup, YF.measures, s) + 1;
  /** Copy a section over another one: phrases, note shifts, length and meter. */
  function copySection(style, from, to) {
    for (let t = 0; t < 16; t++) { setCell(style, to, t, cellAt(style, from, t)); set(style.setup, YF.noteShift, to * 16 + t, get(style.setup, YF.noteShift, from * 16 + t)); }
    for (const d of [YF.measures, YF.meter]) set(style.setup, d, to, get(style.setup, d, from));
  }
  const sectionUsed = (style, s) => Array.from({ length: 16 }, (_, t) => cellAt(style, s, t)).some(Boolean);
  /** The sections (letters) that play user phrase i. */
  const phraseUses = (style, i) => LETTERS.filter((_, s) => Array.from({ length: 16 }, (_x, t) => cellAt(style, s, t)).some((c) => c?.user === i));
  /** The track that plays user phrase i, in the section `s` first: its channel and own voice. */
  function phraseTrack(style, i, s = 0) {
    for (const x of [s, ...LETTERS.keys()]) for (let t = 0; t < 16; t++) if (cellAt(style, x, t)?.user === i) return t;
    return 0;
  }

  const phraseCache = new WeakMap(); // phrase bytes -> phrase
  function userPhrase(style, i) {
    const b = style.phrases[i];
    if (!b?.length) return null;
    if (!phraseCache.has(b)) phraseCache.set(b, F.readPhrase(b));
    return phraseCache.get(b);
  }
  /** The table in the setup says which user phrases exist: a place in the unit's memory, which it fills in anew when it loads. */
  function setPhrase(style, i, p) { style.phrases[i] = p ? F.writePhrase(p) : none(); set(style.setup, YF.userTable, i, p ? phrasePlace : 0xfefe); }
  /** An empty phrase as the unit records one. */
  const newPhrase = (style, { name = '', measures = 1, meter = 0x1c, track = 0 } = {}) => {
    const v = partVoice(style, track);
    return { name, measures, meter, bank: [v.msb, v.lsb], program: v.pgm, high: 127, low: 0, highKey: 7, retrigger: 0, type: 3, root: 0, chord: 0,
      tempo: get(style.setup, YF.tempo) / 10, spare: [0, 0], events: [], length: measures * F.meterTicks(meter) };
  };
  /** The voice a phrase sounds with on track t: the track's own where it has one, else the one saved in the phrase. */
  const phraseVoice = (style, ph, t) => (ownVoice(style, t) ? partVoice(style, t) : { msb: ph.bank[0], lsb: ph.bank[1], pgm: ph.program });
  /** A user phrase as a pattern of one part (on the channel of track t), and back. */
  function phrasePattern(style, ph, t) {
    return sortEvents({ name: ph.name, ppq: F.PPQ, timeSig: sig(ph.meter), tempo: get(style.setup, YF.tempo) / 10, swing: 0.5, length: ph.measures * F.meterTicks(ph.meter),
      parts: [{ ...partOf(phraseVoice(style, ph, t), t, ph.name || 'Phrase'), key: 'p' }], events: ph.events.map((e) => toGroove(e, 'p')) });
  }
  function phraseFromPattern(ph, p) {
    const bar = F.meterTicks(ph.meter), measures = Math.max(1, Math.min(256, Math.round(p.length / bar)));
    return { ...ph, measures, length: measures * bar, events: trackOf(p.events.filter((e) => e.tick < measures * bar)) };
  }

  // ---- MIDI files ---------------------------------------------------------------------------------------------------
  /** A song as a MIDI file: the notes as recorded; groove, play effects, MIDI delay and arpeggio are settings of the unit. */
  function songToMidi(song) {
    const tempos = readTempoTrack(song).events.filter((e) => e.tempo !== undefined);
    const tracks = song.tracks.slice(0, F.TRACKS).map((b, i) => ({ i, ...F.readTrack(b) })).filter((t) => t.events.length).map((t) => ({ name: `Track ${t.i + 1}`, channel: t.i, events: t.events, length: t.length }));
    return { report: [], bytes: MF.writeMidi({ name: nameOf('songs', song), tempo: get(song.setup, SF.tempo) / 10, tempos, meters: readMeterTrack(song).items, tracks }) };
  }
  /** A MIDI file as a new song, as the unit loads it: { song, report }. */
  function songFromMidi(bytes, no, name = '') {
    const m = MF.readMidi(bytes), report = m.report.map((t) => t.replaceAll('QY700', UNIT)), song = empty('songs', no), b = song.setup;
    const over = m.tracks.filter((t) => t.to >= F.TRACKS), tracks = m.tracks.filter((t) => t.to < F.TRACKS);
    if (over.length) report.push(`The ${UNIT} has 16 tracks. Left out: ${over.map((t) => t.to + 1).join(', ')}.`);
    if (!tracks.length) throw new Error('The file has no notes or controllers.');
    if (m.chords.length) report.push(`Chords are left out: the ${UNIT} has no chord track.`);
    set(b, SF.name, 0, (m.name || name || 'MIDI').slice(0, SF.name.size));
    set(b, SF.tempo, 0, Math.round(m.tempo * 10));
    for (const t of tracks) {
      song.tracks[t.to] = F.writeTrack({ events: t.events, length: t.length });
      if (t.channel !== null && t.channel !== undefined) { set(b, SF.midiOut, t.to, t.channel); set(b, SF.toTg, t.to, t.channel); }
    }
    const last = Math.max(0, ...tracks.map((t) => t.length));
    if (m.tempos.length) song.tracks[F.TEMPO_TRACK] = F.writeTrack({ events: [{ tick: 0, tempo: m.tempo }, ...m.tempos], length: Math.max(last, m.tempos.at(-1).tick) });
    if (m.meters.length && !(m.meters.length === 1 && m.meters[0].measure === 0 && m.meters[0].meter === 0x1c)) song.tracks[F.METER_TRACK] = F.writeMeters({ items: m.meters, measures: m.meters.at(-1).measure + 1 });
    return { song, report };
  }
  const phraseToMidi = (style, ph, t) => MF.writeMidi({ name: ph.name, tempo: get(style.setup, YF.tempo) / 10, meters: [{ measure: 0, meter: ph.meter }], tracks: [{ name: ph.name, channel: t, events: ph.events, length: ph.length }] });
  /** A MIDI file's track as a phrase, on the base of phrase `ph`. */
  function phraseFromMidi(m, track, ph) {
    const meter = m.meters.find((e) => e.measure === 0)?.meter ?? 0x1c, bar = F.meterTicks(meter), report = m.report.map((t) => t.replaceAll('QY700', UNIT));
    const need = Math.max(1, Math.ceil(Math.max(...track.events.map((e) => e.tick + Math.min(1, e.gate ?? 0))) / bar)), measures = Math.min(256, need);
    if (need > measures) report.push(`The track has ${need} measures; a phrase holds 256. The rest is left out.`);
    return { report, phrase: { ...ph, meter, measures, length: measures * bar, events: track.events.filter((e) => e.tick < measures * bar) } };
  }
  return { newWork, MAX, find, freeNo, put, remove, nameOf, itemLabel, setName, renumber, diskName, kitMap, forget, snapshot, putBack, readMeterTrack, readTempoTrack, songPattern, keepSongPattern, songMeasures, usedTracks, tempoList, setTempos, setMeters, readChain, chainMeters, setChain, setChainMeters, presetStyleLabel, kindCode, cellAt, setCell, cellText, sectionLength, copySection, sectionUsed, phraseUses, phraseTrack, userPhrase, setPhrase, newPhrase, phraseVoice, phrasePattern, phraseFromPattern, songToMidi, songFromMidi, phraseToMidi, phraseFromMidi };
}
