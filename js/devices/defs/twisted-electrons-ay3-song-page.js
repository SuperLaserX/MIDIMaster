// The AY3's song player: files of sound chip registers the user loads, played on the unit's chips over MIDI
// (twisted-electrons-ay3-song.js). It goes on while other pages are open and stops when the device closes or on panic.
import { h, clear, toast, pickFiles, shortNote } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { ticker } from './song-ticker.js';
import * as S from './twisted-electrons-ay3-song.js';

const mmss = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const hidden = () => typeof document !== 'undefined' && document.hidden === true;

function sessionOf(g) {
  if (g.aymidSession) return g.aymidSession;
  const s = { songs: [], index: -1, unitClock: 0, repeat: true, mute: [false, false, false], stream: null, stopTick: null, views: new Set() };
  s.changed = () => s.views.forEach((f) => f());
  const offs = [g.on('destroyed', () => { stop(s); offs.forEach((f) => f()); }), g.on('stopped', () => stop(s))];
  g.aymidSession = s; return s;
}
function stop(s) {
  s.stopTick?.(); s.stopTick = null; const st = s.stream; if (!st) return; s.stream = null;
  try { st.stop(); } catch { /* the port closed */ }
  s.changed();
}
function play(g, s) {
  stop(s); const item = s.songs[s.index]; if (!item) return;
  if (!g.connected) { toast('Connect the AY3 first.', 'warn'); return; }
  if (g.job) { toast('Another transfer is running: play when it is done.', 'warn'); return; }
  const st = new S.SongStream({ song: item.song, songClock: item.clock, clock: S.UNIT_CLOCKS[s.unitClock][0], repeat: s.repeat, mute: s.mute, send: (b, at) => g.client.sendAt(b, at), lookahead: () => (hidden() ? 1500 : 200) });
  s.stream = st;
  try { st.start(); } catch (err) { s.stream = null; toast(err.message, 'warn', 6000); s.changed(); return; }
  s.stopTick = ticker(() => { if (s.stream !== st) return; try { st.pump(); } catch (err) { toast(err.message, 'warn', 6000); stop(s); return; } if (!st.running) stop(s); }, 25);
  s.changed();
}
async function load(s) {
  const files = await pickFiles('.ym,.psg', true); let first = -1;
  for (const f of files) {
    try { const song = S.parseSong(new Uint8Array(await f.arrayBuffer())); s.songs.push({ file: f.name, song, clock: song.clock }); if (first < 0) first = s.songs.length - 1; } catch (err) { toast(`${f.name}: ${err.message}`, 'warn', 6000); }
  }
  if (first >= 0) { s.index = first; s.changed(); }
}
const pick = (label, options, value, onChange, title = '') => { const e = h('select', { title, onchange: () => onChange(Number(e.value)) }, options.map(([v, l]) => h('option', { value: String(v) }, l))); e.value = String(value); return h('div.pfield', h('span.p-label', label), e); };

export function songView(root, g) {
  const s = sessionOf(g); let time = null;
  const render = () => {
    clear(root); const item = s.songs[s.index], st = s.stream, again = () => { if (s.stream) play(g, s); else s.changed(); };
    const clocks = item && !S.SONG_CLOCKS.some(([v]) => v === item.clock) ? [[item.clock, `${(item.clock / 1e6).toFixed(2)} MHz`], ...S.SONG_CLOCKS] : S.SONG_CLOCKS;
    const why = !g.connected ? 'Connect the AY3 first' : !item ? 'Load a song first' : ''; time = h('span.tr-pos.mono', st ? mmss(st.position()) : '–');
    root.append(
      h('div.row.obj-head', h('h1.grow', 'Song player')),
      shortNote('Plays songs made for the AY-3-8910 and YM2149 sound chips (.ym and .psg files) on the chips of the AY3. No songs come with the editor: load your own. Both chips play the same three voices. Drum samples in a song are not played.'),
      h('div.grid',
        h('div.card.wide', h('div.card-head', h('h2', 'Player')), h('div.col',
          h('div.row', h('button.btn.small', { onclick: () => load(s), title: 'Load .ym or .psg files from this computer' }, 'Load songs...'),
            s.songs.length ? pick('Song', s.songs.map((x, i) => [i, x.song.name ? `${x.song.name}${x.song.author ? ` (${x.song.author})` : ''}` : x.file]), s.index, (i) => { s.index = i; again(); }) : h('span.small.muted', 'No song loaded')),
          item ? h('div.small.muted', `${item.song.format} · ${item.song.rate} frames a second · ${mmss((item.song.frames.length * 1000) / item.song.rate)}`) : null,
          h('div.transport.row',
            h(`button.btn.small${st ? '.on' : ''}`, { disabled: !!why, title: why || 'Play the song from its start', onclick: () => play(g, s) }, icon('play'), 'Play'),
            h('button.btn.small', { disabled: !st, title: 'Stop and silence the chips', onclick: () => stop(s) }, icon('stop'), 'Stop'), time,
            h(`button.btn.small.toggle${s.repeat ? '.on' : ''}`, { title: 'Start again at the end', onclick: () => { s.repeat = !s.repeat; if (st) st.o.repeat = s.repeat; s.changed(); } }, 'Repeat')),
          h('div.row', item ? pick('Made for', clocks, item.clock, (v) => { item.clock = v; again(); }, 'The computer of the song: sets its pitch') : null,
            pick('Clock of the unit', S.UNIT_CLOCKS.map(([, l], i) => [i, l]), s.unitClock, (v) => { s.unitClock = v; again(); }, 'As set on the AY3 (Settings page)')),
          h('div.row', h('span.p-label', 'Mute'), ['A', 'B', 'C'].map((n, i) => h(`button.btn.small.toggle${s.mute[i] ? '.on' : ''}`, { title: `Voice ${n} silent`, onclick: () => { s.mute[i] = !s.mute[i]; s.changed(); } }, n))))),
        h('div.card.wide', h('div.card-head', h('h2', 'On the unit')),
          shortNote('A song puts the AY3 into its song mode: it takes no notes and no controllers then. To leave: hold the data wheel until the row has run through, or switch the unit off and on.'))));
  };
  s.views.add(render); const off = g.transport?.on?.('connection', render); render();
  const timer = setInterval(() => { if (time) time.textContent = s.stream ? mmss(s.stream.position()) : '–'; }, 250);
  return { destroy() { s.views.delete(render); off?.(); clearInterval(timer); } };
}
