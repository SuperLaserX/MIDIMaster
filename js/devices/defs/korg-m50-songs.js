// Korg M50 family: songs with their notes, between the unit, .SNG files (korg-m50-sng.js) and MIDI files (korg-m50-song.js), and the
// Cue lists page. docs/devices/korg-m50.md.
//
// The unit gives a song's notes on request 72 type 9: messages of up to 24000 bytes, the block's number where a bank stands; it takes
// them the same way (73). Order: the song's second part (it makes the song, and counts the notes' places from its own start), its first
// part, then the notes: block 0 makes the room.
import { downloadBlob } from '../../core/ui/dom.js';
import { songFits, trimmed, songSmf, placesIn, placeOf } from './korg-m50-song.js';
import { writeSng, readSng, packed, emptyCue, CUES, CUE_SIZE, CUE_STEPS } from './korg-m50-sng.js';
import { nameBox, text, putText } from './korg-m50-params.js';
import { FN } from './korg-m50-midi.js';

const list = (n, f) => Array.from({ length: n }, (_, i) => f(i)), pad = (n, w = 3) => String(n).padStart(w, '0');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const BLOCK = 24000, SONGS = 128;
const bytesOf = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));
const fileName = (s) => String(s).replace(/[\\/:*?"<>|]/g, '_').trim();

export function m50Songs(T, M, talk, { first, onSent = () => {} }) {
  const { unit } = talk, NAME = T.name, title = (s) => `${pad(s.n)} ${text(s.data)}`.trim();
  const select = (key, label, options, value) => ({ key, label, type: 'select', value: String(value ?? options[0].value), options });
  const songOptions = (songs) => songs.map((s) => ({ value: String(s.n), label: title(s) }));

  // ---------------------------------------------------------------- the unit
  /** Song n with its notes, or null when the unit has no such song. */
  async function readWhole(api, n) {
    let head;
    try { head = await talk.readItem(api, 'song', 0, n); } catch (err) { if (err.code === 3) return null; throw err; }
    const rest = await talk.readItem(api, 'control', 0, n), data = new Uint8Array(head.length + rest.length);
    data.set(head); data.set(rest, head.length);
    if (placesIn(data).every((at) => placeOf(data, at) === null)) return { n, data, events: new Uint8Array(0) };
    const blocks = await talk.readBlocks(api, n, BLOCK), events = new Uint8Array(blocks.reduce((s, b) => s + b.length, 0));
    let at = 0;
    for (const b of blocks) { events.set(b, at); at += b.length; }
    const song = { n, data, events: events.slice(0, events.length - (events.length % 8)) };
    if (!songFits(song)) throw new Error(`Song ${pad(n)}: its notes did not arrive whole. Read it again.`);
    return trimmed(song);
  }
  /** The messages that make song n, in the order the unit needs. */
  function songMessages(ctx, n, song) {
    const s = packed(song);
    return [M.data(ctx, 'control', 0, n, s.data.slice(first)), M.data(ctx, 'song', 0, n, s.data.slice(0, first)), ...list(Math.ceil(s.events.length / BLOCK), (k) => M.data(ctx, 'events', k, n, s.events.slice(k * BLOCK, (k + 1) * BLOCK)))];
  }
  async function answer(api, bytes) {
    const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => M.parse(raw)?.fn === FN.answer, timeout: 15000 + bytes.length });
    return M.parse(Uint8Array.from(r.raw ?? r)).code;
  }
  const WHY = { 2: 'Memory Protect is on', 5: 'its song memory is full' };
  /** Sends songs into their numbers; a copy of those they replace goes to the library first. */
  const sendSongs = async (api, songs, cues = []) => {
    try {
      const old = [];
      for (const [i, s] of songs.entries()) { api.g.setBusy?.(1, `Copying what is there first: ${i + 1} of ${songs.length}`); const was = await readWhole(api, s.n); if (was) old.push(was); }
      if (old.length && api.g.host?.library?.put) {
        await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${old.length === 1 ? `song ${title(old[0])}` : plural(old.length, 'song')} before a send`, kind: `${T.id}-sng`, bytes: writeSng(T, old), notes: `${NAME}, ${new Date().toLocaleString()}: the songs that were replaced.` });
        api.g.emit?.('library');
      }
      for (const [i, s] of songs.entries()) {
        const msgs = songMessages(api.ctx, s.n, s);
        for (const [k, m] of msgs.entries()) {
          api.g.setBusy?.(1, `Sending song ${pad(s.n)}: ${i + 1} of ${songs.length}${msgs.length > 3 ? `, part ${k + 1} of ${msgs.length}` : ''}`);
          const code = await answer(api, m);
          if (code) { api.toast(`Stopped at song ${pad(s.n)}: ${WHY[code] ?? `the ${NAME} refused it (${code})`}. ${k ? 'This song is not whole now.' : 'It was not changed.'}`, 'warn', 9000); return false; }
        }
        onSent(api, s.n, packed(s));
      }
      for (const [n, d] of cues) { const code = await answer(api, M.data(api.ctx, 'cue', 0, n, d)); if (code) { api.toast(`Cue list ${pad(n, 2)} was refused (${code}).`, 'warn', 8000); return false; } }
      return true;
    } finally { api.g.setBusy?.(0); }
  };
  async function readSongs(api, numbers) {
    const songs = [];
    try {
      for (const [i, n] of numbers.entries()) { api.g.setBusy?.(1, numbers.length > 1 ? `Looking for songs: ${pad(n)} (${plural(songs.length, 'song')} so far)` : `Reading song ${pad(n)}`, (i + 1) / numbers.length); const s = await readWhole(api, n); if (s) songs.push(s); }
    } finally { api.g.setBusy?.(0); }
    return songs;
  }

  // ---------------------------------------------------------------- files
  function saveMidi(api, song) {
    const r = songSmf(song), name = text(song.data) || `Song ${pad(song.n)}`;
    if (!r.notes) { api.toast(`Song ${title(song)} has no notes of its own${r.left ? ' (only preset patterns)' : ''}.`, 'warn', 6000); return; }
    downloadBlob(r.bytes, `${fileName(name)}.mid`, 'audio/midi');
    api.toast(`Song ${title(song)} saved: ${plural(r.notes, 'note')} in ${plural(r.tracks, 'track')}${r.left ? `. Left out: ${plural(r.left, 'part')} played by preset or user drum patterns` : ''}.`, 'good', 7000);
  }
  const actions = [
    { label: 'Save as MIDI file...', title: `Read the song of this page from the ${NAME} and save its tracks as a MIDI file`, needs: 'reply',
      run: async (api) => { const [s] = await readSongs(api, [unit.song]); if (s) saveMidi(api, s); else api.toast(`Song ${pad(unit.song)} is empty.`, 'warn'); } },
    { label: 'Save .SNG...', title: `Read songs with their notes and save them as the ${NAME}'s own file`, needs: 'reply',
      run: async (api) => {
        const f = await api.form('Save .SNG', [select('what', 'Songs', [{ value: 'one', label: `Song ${pad(unit.song)}` }, { value: 'all', label: 'All songs' }])], 'Read and save', `The file has empty cue lists: the ${NAME} does not send its own.`);
        if (!f) return;
        const songs = await readSongs(api, f.what === 'all' ? list(SONGS, (n) => n) : [unit.song]);
        if (!songs.length) { api.toast('There is no song to save.', 'warn'); return; }
        downloadBlob(writeSng(T, songs), `${songs.length === 1 ? fileName(text(songs[0].data)) || 'SONG' : NAME}.SNG`);
        api.toast(`Saved ${plural(songs.length, 'song')} with the notes.`, 'good', 6000);
      } },
  ];
  const read = (api, e) => { const r = readSng(bytesOf(e.bytes), T); if (!r?.songs.length) { api.toast(r ? 'The file has no songs.' : `Not a ${NAME} SNG file, or it is damaged.`, 'warn'); return null; } return r; };
  const choose = async (api, songs, heading, ok) => { if (songs.length === 1) return songs[0]; const f = await api.form(heading, [select('n', 'Song', songOptions(songs))], ok); return f ? songs.find((s) => s.n === Number(f.n)) : null; };
  const file = {
    kind: `${T.id}-sng`, label: `${NAME} SNG`, accept: '.sng,.SNG', ext: '.sng',
    identify: (b, name) => { const r = readSng(bytesOf(b), T); return r ? { name: String(name || '').replace(/\.[^.]*$/, '') || 'SNG', notes: `${NAME} SNG: ${plural(r.songs.length, 'song')}${r.songs.length ? ` (${r.songs.slice(0, 4).map(title).join(', ')}${r.songs.length > 4 ? ', ...' : ''})` : ''}` } : null; },
    actions: [
      { label: 'Open...', title: 'The settings of one of its songs into the Song page (the notes stay in the file)',
        run: async (api, e) => { const r = read(api, e), s = r && await choose(api, r.songs, `Open from ${e.name}`, 'Open'); if (!s) return; api.g.setObjectData('song', Uint8Array.from(s.data)); api.toast(`The settings of song ${title(s)} are in the editor. Nothing was sent.`, 'info', 6000); api.g.nav?.('song'); } },
      { label: 'Save as MIDI file...', title: 'The tracks of one of its songs as a MIDI file', run: async (api, e) => { const r = read(api, e), s = r && await choose(api, r.songs, `MIDI file from ${e.name}`, 'Save'); if (s) saveMidi(api, s); } },
      { label: `Send to the ${NAME}...`, title: 'Songs with their notes, and the cue lists', needs: 'reply',
        run: async (api, e) => {
          const r = read(api, e);
          if (!r) return;
          const mine = r.cues.map((d, n) => [n, d]).filter(([n, d]) => !d.every((v, i) => v === emptyCue(n)[i])), more = mine.length ? ` and ${plural(mine.length, 'cue list')}` : '';
          const f = await api.form(`Send ${e.name}`, [select('n', 'What', [...(r.songs.length > 1 || mine.length ? [{ value: 'all', label: `${plural(r.songs.length, 'song')}${more}, to the same numbers` }] : []), ...songOptions(r.songs)]), { ...select('to', 'One song goes to', [{ value: 'same', label: 'Its own number' }, ...list(SONGS, (n) => ({ value: String(n), label: pad(n) }))]) }], 'Send', `Songs with these numbers in the ${NAME} are replaced. A copy of them goes to the library first.`);
          if (!f) return;
          const one = r.songs.find((s) => String(s.n) === f.n), songs = one ? [{ ...one, n: f.to === undefined || f.to === 'same' ? one.n : Number(f.to) }] : r.songs;
          if (await sendSongs(api, songs, one ? [] : mine)) api.toast(`Sent ${plural(songs.length, 'song')}${one ? '' : more}. Songs are lost at power off: save them on the ${NAME}'s SD card.`, 'good', 7000);
        } },
    ],
    patches: (b) => (readSng(bytesOf(b), T)?.songs ?? []).map((s) => ({ object: 'song', name: text(s.data), data: s.data, tags: [] })),
  };
  const readFile = (b) => { const r = readSng(bytesOf(b), T); return r?.songs.length ? r.songs.map((s) => ({ object: 'song', data: s.data, name: text(s.data), label: `Song ${pad(s.n)}` })) : null; };

  // ---------------------------------------------------------------- the Cue lists page: the unit takes them, and gives none
  unit.cue = 0;
  const END = 255, repeats = [...list(64, (i) => [i, pad(i + 1, 2)]), [127, 'FS']];
  const songNames = (ctx) => [[END, 'End'], ...list(SONGS, (n) => [n, `${pad(n)} ${ctx?.names?.song?.get?.(`0:${n}`) ?? ''}`.trim()])];
  const params = [
    { key: 'cu_t', label: 'Tempo', section: 'Cue list', group: 'Cue list', offset: 24, size: 2, min: 4000, max: 30000, format: (v) => (v / 100).toFixed(2) },
    { key: 'cu_m', label: 'Tempo Mode', section: 'Cue list', group: 'Cue list', offset: 26, min: 0, max: 1, options: [[0, 'Manu'], [1, 'Auto']], help: 'Auto: the tempo of each song. Manu: the tempo set here.' },
    ...list(CUE_STEPS, (k) => {
      const at = 28 + 4 * k, base = { section: `Steps ${pad(25 * Math.floor(k / 25) + 1, 2)}`, group: `Step ${pad(k + 1, 2)}` };
      return [
        { ...base, key: `cu${k}s`, label: 'Song', offset: at, min: 0, max: 255, options: songNames(null), dynamic: (_d, ctx) => ({ options: songNames(ctx) }) },
        { ...base, key: `cu${k}r`, label: 'Repeat', offset: at + 1, shift: 0, bits: 7, min: 0, max: 127, options: repeats, ...(k ? {} : { help: 'How often the song plays. FS: until the foot switch is pressed.' }) },
        { ...base, key: `cu${k}f`, label: 'Load FX', offset: at + 1, shift: 7, bits: 1, min: 0, max: 1, options: [[0, 'Off'], [1, 'On']], ...(k ? {} : { help: 'The effects of the song are used from this step on.' }) },
      ];
    }).flat(),
  ];
  const cue = {
    key: 'cue', page: 'Cue lists', icon: '☰', label: 'Cue list', size: CUE_SIZE, cols: 4, params, init: () => emptyCue(unit.cue), name: (d) => text(d), setName: (d, n) => putText(d, 0, n), mainlib: false, namesFrom: ['song'],
    sections: ['Cue list', 'Steps 01', 'Steps 26', 'Steps 51', 'Steps 76'].map((key) => ({ key, label: key.replace(/ (\d\d)$/, (_m, n) => ` ${n}-${pad(Number(n) + 24, 2)}`), rows: { match: /^Step \d/, title: 'Steps', head: 'Step' } })),
    target: { label: 'Cue list', title: 'The cue list that Send replaces', options: () => list(CUES, (n) => [n, `C${pad(n, 2)}`]), value: () => unit.cue, set: (v) => { unit.cue = Number(v); } },
    nameField: nameBox(0, 'Name', null), sendParam: () => [],
    note: `The ${NAME} takes cue lists but does not send them, so this page cannot show its own. Nothing goes out before Send. The list ends at the first End.`,
    sendAll: { memory: true, label: 'Send', title: 'This cue list over the chosen one, until power off', question: () => `Replace cue list C${pad(unit.cue, 2)} in the ${NAME}? It cannot be read first, so what is there is lost.`, build: (d, ctx) => M.data(ctx, 'cue', 0, unit.cue, d) },
    toSyx: (d, ctx) => M.data(ctx, 'cue', 0, unit.cue, d), fromSyx: (msgs) => { for (const r of msgs) { const m = M.parse(r); if (m?.kind === 'cue' && m.data?.length >= CUE_SIZE) return m.data.slice(0, CUE_SIZE); } return null; },
    actions: [{ label: 'Init', title: 'An empty cue list. Nothing is sent', run: (api) => api.setData(emptyCue(unit.cue)) }],
  };
  return { readWhole, songMessages, sendSongs, saveMidi, actions, file, readFile, cue };
}
