// Yamaha QY300: the Song page. A MIDI file becomes a song of four tracks for the empty song the unit shows (yamaha-qy300-song.js).
import { h, clear, toast, confirmDialog, downloadBlob, pickFiles, keepScroll, shortNote, safeFileName, concatBytes } from '../../core/ui/dom.js';
import { nameInput } from '../generic/namefield.js';
import { button, card, field, number, select, table } from './yamaha-qy700-ui.js';
import * as S from './yamaha-qy300-song.js';

const state = { file: null, song: S.newSong(), pick: [-1, -1, -1, -1], from: '' };

/** Open the bytes of a MIDI file (also used by the tests). */
export function openMidi(bytes, name) {
  const f = S.fromMidi(bytes, name);
  if (!f.sources.length) throw new Error(`${name} has no notes.`);
  Object.assign(state, { file: f, from: name, pick: S.suggest(f.sources), song: { ...S.newSong(), name: f.name || name, tempo: f.tempo, meters: f.meters, chords: f.chords } });
}
const songNow = () => ({ ...state.song, tracks: state.pick.map((i) => state.file?.sources[i] ?? null) });

/** What the unit will leave out, as a sentence, or null. */
export function tooMany() {
  const out = S.leftOut(songNow()); if (!out.length) return null;
  const at = [...new Set(out.map((n) => S.measureAt(state.song, n.tick) + 1))], where = at.length > 4 ? `${at.slice(0, 4).join(', ')} and others` : at.join(', ');
  return `The QY300 plays ${S.HELD} notes at once, all tracks together. Up to ${out.length} note${out.length === 1 ? '' : 's'} will not sound (measure ${where}).`;
}

export function songPage(root, g) {
  const box = h('div.qy-files'); root.append(box);
  let busy = false;
  const open = async () => {
    const [f] = await pickFiles('.mid,.midi');
    if (!f) return;
    try { openMidi(new Uint8Array(await f.arrayBuffer()), f.name.replace(/\.midi?$/i, '')); render(); } catch (err) { g.error(err, `Opening ${f.name}`); }
  };
  const send = async () => {
    if (!g.connected) { toast('First select the MIDI output on the Connect page.', 'warn'); return; }
    const lost = tooMany();
    if (!(await confirmDialog('Send the song', `${lost ? `${lost} ` : ''}Show the Song page with an empty song on the QY300 and stop it. The song goes there; the QY300 keeps songs that are in place.`, 'Send'))) return;
    busy = true; render();
    const msgs = S.songMessages(songNow()), seconds = Math.ceil(msgs.reduce((n, m) => n + m.length, 0) / 3125) + 2;
    g.setBusy(1, `Sending the song, about ${seconds} s`);
    try {
      for (const m of msgs) await g.client.send(m);
      await g.client.drain?.();
      toast('Sent. The QY300 shows the name of the song when it took it: it does not answer the editor.', 'good', 6000);
    } catch (err) { g.error(err, 'Sending the song'); } finally { g.setBusy(0); busy = false; render(); }
  };
  const save = () => downloadBlob(concatBytes(S.songMessages(songNow())), `${safeFileName(`QY300_song_${state.song.name}`)}.syx`);
  const render = () => keepScroll(box, () => {
    clear(box);
    const { file, song } = state, any = state.pick.some((i) => i >= 0), measures = file ? S.measuresOf(songNow()) : 0, lost = file ? tooMany() : null;
    box.append(h('div.obj-top', h('div.row', h('h1', 'Song'), button(['file-import', 'Open MIDI file'], open, { title: 'Open a MIDI file' }),
      file ? [h('button.btn.small.primary', { disabled: !g.connected || busy || !any, onclick: send, title: 'Into the empty song the QY300 shows' }, 'Send to QY300'), button('Save .syx', save, { disabled: !any, title: 'The same messages as a file' })] : null),
    shortNote('A MIDI file as a song: up to four tracks, one tempo, time signatures and chords. The QY300 takes it only into an empty song.')));
    if (!file) { box.append(h('div.empty', 'No MIDI file is open. ', h('button.btn.small.primary', { onclick: open }, 'Open a MIDI file'))); return; }
    const options = [[-1, 'Empty'], ...file.sources.map((s, i) => [i, s.label])];
    box.append(
      card(state.from,
        field('Name', nameInput({ length: S.NAME }, song.name.slice(0, S.NAME), (v) => { song.name = v; }, { label: 'Song name' })),
        field('Tempo', number(song.tempo, S.MIN_TEMPO, S.MAX_TEMPO, (v) => { song.tempo = v; }, { 'aria-label': 'Tempo' })),
        h('p.small.muted', `${measures} measure${measures === 1 ? '' : 's'}, ${song.chords.length} chord${song.chords.length === 1 ? '' : 's'}`)),
      card('Tracks', table(['QY300 track', 'From the file'], state.pick.map((v, i) => [`Track ${i + 1}`, select(options, v, (n) => { state.pick[i] = n; render(); }, { 'aria-label': `Track ${i + 1}` })])),
        lost ? h('div.notice.warn', lost) : null,
        shortNote('Track 1 plays on channel 1, track 2 on channel 2, and so on. For drums, set the track to channel 10 on the QY300 after sending (Output Select).')));
    if (file.report.length) box.append(card('What changed', h('ul.small', file.report.map((t) => h('li', t)))));
  });
  render();
  return { destroy() { box.remove(); } };
}
