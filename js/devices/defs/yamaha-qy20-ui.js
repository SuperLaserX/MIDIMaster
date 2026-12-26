// Yamaha QY20: the page of its songs and patterns. It takes the dumps that the user starts on the unit, .syx files and MIDI files.
import { h, clear, toast, confirmDialog, downloadBlob, pickFiles, keepScroll, shortNote, safeFileName, concatBytes } from '../../core/ui/dom.js';
import { nameInput } from '../generic/namefield.js';
import { button, card, field, number, select, table } from './yamaha-qy700-ui.js';
import * as S from './yamaha-qy20-song.js';
import { PATTERNS } from './yamaha-qy20-names.js';
import { voiceOptions, voiceName, PANS, gmVoice } from './yamaha-qy20.js';

const PART_NAMES = ['Track 1', 'Track 2', 'Track 3', 'Track 4', 'Chord 1', 'Chord 2', 'Bass', 'Drums'], DRUM_PART = 7, USER = 101; // the display counts user patterns from 101
const CONTROLS = new Set([1, 6, 7, 10, 11, 38, 64, 98, 99, 100, 101]);
const fresh = () => ({ set: S.emptySet(), undo: null, head: null, open: null, file: null });
const state = fresh();
export const memory = () => state; // for the tests
export const forget = () => Object.assign(state, fresh());

const copySong = (s) => s && ({ ...s, voices: [...s.voices], volumes: [...s.volumes], pans: [...s.pans], pattern: { ...s.pattern }, tracks: [...s.tracks] });
const keep = () => { state.undo = { songs: state.set.songs.map(copySong), patterns: [...state.set.patterns], settings: state.set.settings?.slice() ?? null }; };
const firstFree = (list) => list.findIndex((x) => !x);

/** Take what a dump holds -> a sentence. */
export function take(dump) {
  const { set } = state;
  if (dump.kind === 'song') {
    if (S.isEmpty(dump.song)) return 'That song is empty.';
    keep(); set.songs[dump.no] = dump.song; state.open = dump.no; return `Song ${dump.no + 1} is here.`;
  }
  if (dump.kind === 'pattern') {
    const no = firstFree(set.patterns); if (no < 0) return 'All 100 patterns are in use. Remove one first.';
    keep(); set.patterns[no] = dump.pattern; return `The pattern is here as number ${USER + no}: its dump has no number.`;
  }
  keep();
  if (dump.kind !== 'patterns') { set.songs = dump.set.songs.map((s) => (S.isEmpty(s) ? null : s)); state.open = null; }
  if (dump.kind !== 'songs') set.patterns = dump.set.patterns;
  if (dump.set.settings) set.settings = dump.set.settings;
  return { songs: 'All songs are here.', patterns: 'All patterns are here.', all: 'All songs, patterns and settings are here.' }[dump.kind];
}
/** A message from the unit -> a sentence when a dump is complete, else null. */
export function hear(raw) {
  const type = S.typeOf(raw); if (!type) return null;
  if (type === 'SQ') { state.head = raw; return null; }
  const list = type === 'QY' && state.head ? [state.head, raw] : [raw]; state.head = null;
  return take(S.parseDump(list));
}
/** Every dump of a .syx file -> sentences. */
export function openSyx(bytes) {
  const out = []; let from = -1; state.head = null;
  bytes.forEach((b, i) => { if (b === 0xf0) from = i; else if (b === 0xf7 && from >= 0) { const t = hear(bytes.subarray(from, i + 1)); if (t) out.push(t); from = -1; } });
  if (!out.length) throw new Error('This file has no songs or patterns of a QY20.');
  return out;
}

// ------------------------------------------------------------------ MIDI file to song
export function openMidi(bytes, name) {
  const f = S.fromMidi(bytes, name); if (!f.sources.length) throw new Error(`${name} has no notes.`);
  const pick = f.sources.map((s, i) => [i, s.notes]).sort((a, b) => b[1] - a[1]).slice(0, S.TRACKS).map(([i]) => i).sort((a, b) => a - b);
  while (pick.length < S.TRACKS) pick.push(-1);
  state.file = { ...f, from: name, pick, backing: null };
}
/** The song that the open MIDI file makes. */
export function fileSong() {
  const f = state.file, sources = f.pick.map((i) => f.sources[i] ?? null), song = { ...S.emptySong(), name: f.name, tempo: f.tempo };
  sources.forEach((s, t) => {
    if (!s) return;
    const drums = s.channel === 9, voice = (p) => gmVoice(p, drums), first = s.events.find((e) => e.note !== undefined)?.tick ?? 0;
    const early = (e) => e.program !== undefined && e.tick <= first, start = s.events.filter(early).at(-1); // the voice at the start is a setting of the song
    song.voices[t] = (start ? voice(start.program) : null) ?? (drums ? 100 : 0);
    song.tracks[t] = S.writeTrack(t, { events: s.events.filter((e) => !early(e)), length: s.length }, { controls: CONTROLS, voice });
  });
  song.tracks[S.TRACKS] = S.writeBacking({ tracks: sources, meters: f.meters, chords: f.chords }, f.backing);
  if (f.backing) song.pattern = { ...f.backing }; else for (let p = S.TRACKS; p < S.PARTS; p++) song.volumes[p] = 0;
  return song;
}

// ------------------------------------------------------------------ what is sent
const RESULT = 'The QY20 does not answer the editor: look at its display for an error.';
const sending = {
  song: (no) => ({ msgs: S.songDump(state.set.songs[no]), title: `Send song ${no + 1}`, text: 'Show the Song page with an empty song on the QY20 and stop it. The song goes there. It keeps songs that are in place.' }),
  pattern: (no) => ({ msgs: S.patternDump(state.set.patterns[no]), title: `Send pattern ${USER + no}`, text: 'Show the Pattern page with an empty user pattern on the QY20 and stop it. The pattern goes there. It keeps patterns that are in place.' }),
  songs: () => ({ msgs: S.setDump(state.set, 'songs'), title: 'Send all songs', text: 'The QY20 deletes all its songs, then takes these. Show its Song page and stop it.', danger: true }),
  patterns: () => ({ msgs: S.setDump(state.set, 'patterns'), title: 'Send all patterns', text: 'The QY20 deletes all its user patterns, then takes these. Show its Pattern page and stop it.', danger: true }),
  all: () => ({ msgs: S.setDump(state.set, 'all'), title: 'Send all', text: `The QY20 deletes all its songs and user patterns, then takes these${state.set.settings ? ' and the settings' : ''}. Stop it first.`, danger: true }),
};
export const sendPlan = (kind, no) => sending[kind](no);

export function memoryPage(root, g) {
  const box = h('div.qy-files'); root.append(box);
  let busy = false;
  const say = (t) => toast(t, 'good', 5000);
  const off = g.transport?.on?.('sysex', (raw) => { try { const t = hear(raw); if (t) { say(t); render(); } } catch (err) { g.error(err, 'Taking the dump'); } });
  const open = async () => {
    const files = await pickFiles('.syx,.mid,.midi', true);
    for (const f of files) {
      try { const b = new Uint8Array(await f.arrayBuffer()); if (/\.midi?$/i.test(f.name)) openMidi(b, f.name.replace(/\.midi?$/i, '')); else openSyx(b).forEach(say); } catch (err) { g.error(err, `Opening ${f.name}`); }
    }
    render();
  };
  const send = async (kind, no = undefined) => {
    if (!g.connected) { toast('First select the MIDI output on the Connect page.', 'warn'); return; }
    if (no === undefined && S.blocksUsed(state.set) > S.MEMORY) { toast('This is more than the memory of the QY20 holds. Remove songs or patterns.', 'warn'); return; }
    const plan = sendPlan(kind, no);
    if (!(await confirmDialog(plan.title, plan.text, 'Send', !!plan.danger))) return;
    busy = true; render(); g.setBusy(1, `${plan.title}, about ${Math.ceil(plan.msgs.reduce((n, m) => n + m.length, 0) / 3125) + 1} s`);
    try { for (const m of plan.msgs) await g.client.send(m); await g.client.drain?.(); toast(`Sent. ${RESULT}`, 'good', 6000); } catch (err) { g.error(err, plan.title); } finally { g.setBusy(0); busy = false; render(); }
  };
  const save = (msgs, name) => downloadBlob(concatBytes(msgs), `${safeFileName(name)}.syx`);
  const change = (fn) => { keep(); fn(); render(); };
  const swap = (list, a, b) => change(() => { [list[a], list[b]] = [list[b], list[a]]; if (list === state.set.songs && state.open === a) state.open = b; });

  function songsCard() {
    const { songs } = state.set, rows = songs.map((s, i) => [s, i]).filter(([s]) => s);
    return card('Songs', rows.length ? table(['Number', 'Name', 'Tempo', 'Measures', ''], rows.map(([s, i]) => [
      select(songs.map((x, k) => [k, `${k + 1}${x && k !== i ? ` ${x.name}` : ''}`]), i, (v) => swap(songs, i, v), { 'aria-label': `Number of ${s.name}`, title: 'Changes places with the song of that number' }),
      nameInput({ length: S.NAME }, s.name, (v) => { s.name = v; }, { label: `Name of song ${i + 1}` }),
      number(s.tempo, S.MIN_TEMPO, S.MAX_TEMPO, (v) => { s.tempo = v; }, { 'aria-label': `Tempo of song ${i + 1}` }), S.songMeasures(s),
      h('div.row', button('Parts', () => { state.open = state.open === i ? null : i; render(); }, { title: 'Voice, volume and pan of its parts' }), button('Send', () => send('song', i), { disabled: !g.connected || busy }),
        button('MIDI file', () => downloadBlob(S.toMidi(s, voiceName), `${safeFileName(s.name || `Song ${i + 1}`)}.mid`), { title: 'Tracks 1-4, time signatures and chords. The backing plays patterns of the QY20 and is not in the file' }),
        button('Remove', () => change(() => { songs[i] = null; if (state.open === i) state.open = null; }))),
    ])) : h('p.small.muted', 'No songs.'));
  }
  function partsCard() {
    const s = state.set.songs[state.open]; if (!s) return null;
    const kits = voiceOptions.filter(([v]) => v >= 100), all = [...voiceOptions, [S.NO_VOICE, 'Off']];
    return card(`Parts of song ${state.open + 1}`, table(['Part', 'Voice', 'Volume', 'Pan'], PART_NAMES.map((n, p) => [n,
      select(p === DRUM_PART ? kits : all, s.voices[p], (v) => { s.voices[p] = v; }, { 'aria-label': `Voice of ${n}` }), number(s.volumes[p], 0, 127, (v) => { s.volumes[p] = v; }, { 'aria-label': `Volume of ${n}` }),
      p === DRUM_PART ? 'Fixed' : select(PANS, s.pans[p], (v) => { s.pans[p] = v; }, { 'aria-label': `Pan of ${n}` })])));
  }
  function patternsCard() {
    const { patterns } = state.set, rows = patterns.map((b, i) => [b, i]).filter(([b]) => b);
    return card('User patterns', rows.length ? table(['Number', 'Name', 'Time', 'Tempo', ''], rows.map(([b, i]) => { const p = S.patternInfo(b); return [
      select(patterns.map((x, k) => [k, `${USER + k}${x && k !== i ? ` ${S.patternInfo(x).name}` : ''}`]), i, (v) => swap(patterns, i, v), { 'aria-label': `Number of ${p.name}`, title: 'Changes places with the pattern of that number. Songs find their patterns by number' }),
      nameInput({ length: S.NAME }, p.name, (v) => { patterns[i] = S.renamePattern(patterns[i], v); }, { label: `Name of pattern ${USER + i}` }), p.meter, p.tempo,
      h('div.row', button('Send', () => send('pattern', i), { disabled: !g.connected || busy }), button('Remove', () => change(() => { patterns[i] = null; })))]; })) : h('p.small.muted', 'No patterns.'));
  }
  function settingsCard() {
    const d = state.set.settings; if (!d) return null;
    return card('Settings', h('div.params.pgrid', S.SETTINGS_LIST.map((x) => field(x.label, select(x.options, S.readSetting(d, x), (v) => S.writeSetting(d, x, v), { 'aria-label': x.label }), x.help))), shortNote('They came with the dump of all. Send all sets them on the QY20.'));
  }
  function fileCard() {
    const f = state.file; if (!f) return null;
    const list = [[-1, 'Empty'], ...f.sources.map((s, i) => [i, s.label])], user = state.set.patterns.flatMap((b, i) => (b ? [[1000 + i, `${USER + i} ${S.patternInfo(b).name}`]] : []));
    const now = f.backing ? (f.backing.user ? 1000 : 0) + f.backing.no : -1, free = firstFree(state.set.songs);
    return card(`MIDI file: ${f.from}`,
      field('Name', nameInput({ length: S.NAME }, f.name, (v) => { f.name = v; }, { label: 'Song name' })), field('Tempo', number(f.tempo, S.MIN_TEMPO, S.MAX_TEMPO, (v) => { f.tempo = v; }, { 'aria-label': 'Song tempo' })),
      table(['QY20 track', 'From the file'], f.pick.map((v, i) => [`Track ${i + 1}`, select(list, v, (n) => { f.pick[i] = n; render(); }, { 'aria-label': `Track ${i + 1}` })])),
      field('Backing pattern', select([[-1, 'None'], ...PATTERNS.map((n, i) => [i, `${i + 1} ${n}`]), ...user], now, (v) => { f.backing = v < 0 ? null : { user: v >= 1000, no: v % 1000, section: f.backing?.section ?? 1 }; render(); }, { 'aria-label': 'Backing pattern' })),
      f.backing ? field('Section', select(S.SECTIONS.map((n, i) => [i, n]), f.backing.section, (v) => { f.backing.section = v; }, { 'aria-label': 'Section' })) : null,
      f.report.length ? h('ul.small', f.report.map((t) => h('li', t))) : null,
      h('div.row', h('button.btn.small.primary', { disabled: free < 0 || f.pick.every((i) => i < 0), onclick: () => change(() => { state.set.songs[free] = fileSong(); state.open = free; state.file = null; }) }, free < 0 ? 'All 20 songs are in use' : `Add as song ${free + 1}`), button('Close', () => { state.file = null; render(); })),
      shortNote('Programs become the voices that the QY20 takes for General MIDI, channel 10 its drum kits.'));
  }
  const render = () => keepScroll(box, () => {
    clear(box);
    const { set } = state, songs = set.songs.some(Boolean), patterns = set.patterns.some(Boolean), used = S.blocksUsed(set), any = songs || patterns || set.settings, blocked = !g.connected || busy;
    box.append(h('div.obj-top', h('div.row', h('h1', 'Songs and patterns'), button(['folder-open', 'Open files'], open, { title: '.syx dumps of a QY20, or a MIDI file' }),
      h('button.btn.small.primary', { disabled: blocked || !(songs || patterns), onclick: () => send('all'), title: 'Replaces all songs and user patterns of the QY20' }, 'Send all'),
      button('Send songs', () => send('songs'), { disabled: blocked || !songs }), button('Send patterns', () => send('patterns'), { disabled: blocked || !patterns }),
      button('Save .syx', () => save(S.setDump(set, 'all'), 'QY20_all'), { disabled: !any, title: 'All that is on this page' }),
      button('Undo', () => { const u = state.undo; keep(); state.set = u; state.open = null; render(); }, { disabled: !state.undo, title: 'Back to before the last dump, file, move or removal' })),
    shortNote('Start Bulk Dump on the QY20 while this page is open: Utility, Bulk Dump, then All, a song or a pattern. The page takes what arrives.')));
    if (any) box.append(h(`p.small${used > S.MEMORY ? '.notice.warn' : '.muted'}`, `Memory of the QY20: ${Math.ceil((used * 100) / S.MEMORY)}% used by these songs and patterns.`));
    for (const c of [fileCard(), songsCard(), partsCard(), patternsCard(), settingsCard()]) if (c) box.append(c);
  });
  render();
  return { destroy() { if (typeof off === 'function') off(); box.remove(); } };
}
