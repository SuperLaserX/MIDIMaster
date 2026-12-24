// Songs page of the Korg 01/W family: the sequencer's memory (ten songs, a hundred patterns) read from the unit or a file. One song or
// pattern is open at a time: its notes, tempo, tracks and events; MIDI files in and out. Sending replaces the unit's whole sequencer
// memory. The format is in korg-01w-sequence.js; a song's tracks in full (key ranges, filters, effects) are on the Song settings page.
import { h, svg, clear, toast, confirmDialog, downloadBlob, pickFiles, safeFileName, shortNote } from '../../core/ui/dom.js';
import { sysexMessages, isSmf } from '../../core/midi/smf.js';
import { noteName } from '../../core/music.js';
import { objectApi } from '../generic/objects.js';
import { programChoices } from '../generic/program-list.js';
import * as Q from './korg-01w-sequence.js';
import { LAYOUT, partAt, slotName } from './korg-01w-params.js';
import { initSong } from './korg-01w-init.js';

const states = new Map(); // per model: { m, from, dirty, open: ['song' | 'pattern', n], before }
const pad = (n, w = 2) => String(n).padStart(w, '0');
const STATUS = ['OFF', 'INT', 'EXT', 'BOTH'];
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const used = (s) => s.tracks.slice(0, 16).some((t) => t.length);
export const emptySong = () => ({ settings: initSong(), tracks: list(Q.TRACKS + 1, () => Q.EMPTY) });
export const emptyPattern = () => ({ beat: 0x13, bars: 1, events: Q.EMPTY });

/** The open song or pattern on one time line: { ppq, ticks, bars, notes, events, bar }, each event with its track. */
export function timeline(m, [kind, n]) {
  const x = kind === 'song' ? m.songs[n] : m.patterns[n];
  const ppq = Q.quarter(kind === 'song' ? x.settings[Q.BEAT] : x.beat);
  const lines = (kind === 'song' ? x.tracks : [x.events]).map((e) => Q.decodeList(e, ppq, m.patterns));
  const longest = lines.reduce((a, b) => (b.ticks > a.ticks ? b : a));
  const events = lines.flatMap((l, track) => l.map((e) => ({ ...e, track }))).sort((a, b) => a.tick - b.tick || a.track - b.track);
  return { ppq, ticks: longest.ticks, bars: longest.bars, events, notes: events.filter((e) => e.kind === 'note'), counts: lines.map((l) => l.filter((e) => e.kind === 'note').length), lengths: lines.map((l) => l.bars.length) };
}

export function songsView(root, g, { name, memory, unit }) {
  const S = states.get(name) || { m: null, from: '', dirty: false, open: ['song', 0], before: null };
  states.set(name, S);
  let alive = true;
  const api = () => objectApi(g, g.def.objects.find((o) => o.key === 'song'));
  const changed = () => { S.dirty = true; render(); };
  const take = (m, from) => { S.m = m; S.from = from; S.dirty = false; render(); };

  async function busy(text, run) {
    g.setBusy?.(1, text);
    try { await run(); } catch (err) { g.error(err, 'Songs'); } finally { g.setBusy?.(0); }
  }
  const read = async () => {
    if (S.dirty && !(await confirmDialog('Get from device', 'Your changes here have not been sent. Reading replaces them.', 'Read', true))) return;
    await busy('Reading the songs', async () => { take(await memory.read(api()), `read from the ${name}`); toast('Songs and patterns read', 'good', 2000); });
  };
  async function send() {
    if (!(await confirmDialog('Send all', `This replaces all ten songs and hundred patterns in the ${name}. Stop its sequencer first. The editor reads the unit before and stops if that fails.`, 'Replace all', true))) return;
    await busy('Sending the songs', async () => {
      S.before = await memory.read(api()); // nothing is written to a unit that cannot be read
      await memory.write(api(), S.m);
      S.dirty = false;
      toast('Sent and read back unchanged', 'good', 2500);
    });
    render();
  }
  async function undo() {
    if (!(await confirmDialog('Undo last send', `Put back the songs the ${name} held before the last send?`, 'Put back', true))) return;
    await busy('Putting the old songs back', async () => { const m = S.before; await memory.write(api(), m); S.before = null; take(m, `put back into the ${name}`); });
  }

  // ---------------------------------------------------------------- files
  const save = () => downloadBlob(memory.toSyx(S.m, g.ctx), `${safeFileName(name)} songs.syx`);
  async function load() {
    const [f] = await pickFiles('.syx');
    if (!f) return;
    try {
      const m = memory.fromSyx(sysexMessages(new Uint8Array(await f.arrayBuffer())).map((x) => Uint8Array.from(x)));
      if (!m) { toast(`No ${name} songs in ${f.name}`, 'warn', 5000); return; }
      take(m, f.name);
    } catch (err) { g.error(err, f.name); }
  }
  async function importInto([kind, n]) {
    const [f] = await pickFiles('.mid,.midi');
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (!isSmf(bytes)) { toast(`${f.name} is not a MIDI file`, 'warn', 4000); return; }
    try {
      const own = kind === 'song' ? S.m.songs[n] : S.m.patterns[n];
      const r = kind === 'song' ? Q.songFromSmf(bytes, own) : Q.patternFromSmf(bytes, own);
      if (!r) { toast(`No notes in ${f.name}`, 'warn', 4000); return; }
      if (kind === 'song') S.m.songs[n] = r.song; else S.m.patterns[n] = r.pattern;
      const said = [];
      if (r.changes) said.push('its first time signature is used throughout');
      if (r.cut) said.push(`cut after ${r.bars} bars`);
      if (r.lost) said.push(`${r.lost} program numbers above 99 left out`);
      toast(`Imported${said.length ? `: ${said.join('; ')}` : ''}.`, 'info', 5000);
      changed();
    } catch (err) { g.error(err, f.name); }
  }
  const exportOpen = ([kind, n]) => downloadBlob(kind === 'song' ? Q.songToSmf(S.m, n) : Q.patternToSmf(S.m, n), `${safeFileName(kind === 'song' ? `${name} song ${n} ${Q.songName(S.m.songs[n].settings)}` : `${name} pattern ${pad(n)}`)}.mid`, 'audio/midi');

  // ---------------------------------------------------------------- drawing
  const option = (v, label, at) => h('option', { value: v, selected: v === at }, label);
  const num = (value, min, max, label, onchange) => h('input', { type: 'number', min, max, value, 'aria-label': label, style: 'width:5em', onchange: (e) => onchange(Math.max(min, Math.min(max, Math.round(Number(e.target.value) || 0)))) });
  function roll(x) {
    const W = 960, H = 170, notes = x.notes;
    const lo = Math.min(...notes.map((n) => n.note)) - 2, hi = Math.max(...notes.map((n) => n.note)) + 2;
    const span = Math.max(1, x.ticks), X = (t) => (t / span) * W, rowH = H / (hi - lo + 1), Y = (n) => H - (n - lo + 1) * rowH, grid = [];
    for (const b of x.bars.slice(1)) grid.push(svg('line', { x1: X(b.tick), x2: X(b.tick), y1: 0, y2: H, class: 'grid-major' }));
    for (let n = Math.ceil(lo / 12) * 12; n <= hi; n += 12) grid.push(svg('line', { x1: 0, x2: W, y1: Y(n) + rowH, y2: Y(n) + rowH, class: 'grid-major' }));
    return svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'motion-draw seq-roll', role: 'img', 'aria-label': `${notes.length} notes` }, ...grid,
      ...notes.slice(0, 8000).map((n) => svg('rect', { x: X(n.tick), y: Y(n.note), width: Math.max(1.5, X(n.length)), height: Math.max(1, rowH - 1), class: `seq-note t${n.track % 8}` }, svg('title', `Track ${n.track + 1}: ${noteName(n.note)}, ${place(x, n.tick)}`))));
  }
  const place = (x, t) => { const b = x.bars.findLastIndex((y) => y.tick <= t), r = t - (x.bars[b]?.tick ?? 0); return `${b + 1}.${Math.floor(r / x.ppq) + 1}.${pad(r % x.ppq)}`; };
  const TEXT = {
    note: (e) => [`Note ${noteName(e.note)}`, `velocity ${e.velocity}, ${e.length} ticks`], bend: (e) => ['Pitch bend', String(e.value - 8192)], pressure: (e) => ['Aftertouch', String(e.value)], key: (e) => [`Key pressure ${noteName(e.note)}`, String(e.value)],
    program: (e) => ['Program', e.bank ? `Card ${slotName(e.value).replace('A', 'C').replace('B', 'D')}` : slotName(e.value)], control: (e) => (e.track === 16 && e.control === Q.TEMPO_CC ? ['Tempo', `${e.value + Q.SLOWEST} BPM`] : [e.control === 0x66 ? 'Assignable pedal' : `Controller ${e.control}`, String(e.value)]),
  };
  function eventList(x, tracks) {
    const box = h('details', h('summary.small', `Events (${x.events.length})`));
    box.addEventListener('toggle', () => {
      if (!box.open || box.querySelector?.('table')) return;
      box.append(h('div.table-wrap', h('table.list', h('thead', h('tr', ['Bar.beat.tick', ...(tracks ? ['Track'] : []), 'Event', 'Value'].map((y) => h('th', y)))),
        h('tbody', x.events.slice(0, 3000).map((e) => { const [a, b] = TEXT[e.kind](e); return h('tr', h('td.mono', place(x, e.tick)), tracks ? h('td', e.track === 16 ? 'Tempo' : String(e.track + 1)) : null, h('td', a), h('td', b)); })))));
      if (x.events.length > 3000) box.append(h('p.small.muted', 'The first 3000 are shown.'));
    });
    return box;
  }
  const files = (at, notes) => [notes ? h('button.btn.small', { onclick: () => exportOpen(at) }, 'Export MIDI file') : null, h('button.btn.small', { onclick: () => importInto(at) }, 'Import MIDI file')];
  function trackTable(s, x) {
    const programs = programChoices(g.ctx, { object: 'program', values: list(200, (v) => v), label: slotName, slot: (v) => [Math.floor(v / 100), v % 100] });
    const put = (change) => { change(s.settings); changed(); };
    return h('div.table-wrap', h('table.list',
      h('thead', h('tr', ['Track', 'Status', 'Mute', 'Program', 'MIDI channel', 'Level', 'Bars', 'Notes', ''].map((y) => h('th', y)))),
      h('tbody', list(16, (t) => {
        const a = partAt(LAYOUT.song, t), d = s.settings, label = `Track ${t + 1}`;
        return h('tr', h('td', String(t + 1)),
          h('td', h('select', { 'aria-label': `${label} status`, onchange: (e) => put((y) => { y[16 + t] = (y[16 + t] & ~3) | Number(e.target.value); }) }, STATUS.map((l, v) => option(v, l, d[16 + t] & 3)))),
          h('td', h('input', { type: 'checkbox', checked: !!(d[16 + t] & 4), 'aria-label': `${label} mute`, onchange: (e) => put((y) => { y[16 + t] = (y[16 + t] & ~4) | (e.target.checked ? 4 : 0); }) })),
          h('td', h('select', { 'aria-label': `${label} program`, onchange: (e) => put((y) => { y[a] = Number(e.target.value); }) }, programs.map(([v, l]) => option(v, l, d[a])))),
          h('td', h('select', { 'aria-label': `${label} MIDI channel`, onchange: (e) => put((y) => { y[t] = y[a + 10] = Number(e.target.value); }) }, list(16, (c) => option(c, String(c + 1), d[t] & 15)))),
          h('td', num(d[a + 1], 0, 127, `${label} level`, (v) => put((y) => { y[a + 1] = v; }))),
          h('td.small.muted', String(x.lengths[t] || '')), h('td.small.muted', String(x.counts[t] || '')),
          h('td', s.tracks[t].length ? h('button.btn.small', { title: 'Removes the events of this track', onclick: () => { s.tracks[t] = Q.EMPTY; changed(); } }, 'Clear') : null));
      }))));
  }
  function songCard(n) {
    const s = S.m.songs[n], x = timeline(S.m, ['song', n]), d = s.settings;
    const auto = !!(d[262] & 1);
    return h('div.card',
      h('div.card-head', h('h2.grow', `Song ${n}`),
        h('input', { type: 'text', value: Q.songName(d), maxLength: 10, spellcheck: false, 'aria-label': 'Name', style: 'width:13ch', onchange: (e) => { const t = e.target.value.replace(/[^\x20-\x7e]/g, ''); for (let i = 0; i < 10; i++) d[37 + i] = t.charCodeAt(i) || 32; changed(); } }),
        files(['song', n], x.notes.length), h('button.btn.small', { title: 'Here only, until you press Send all', onclick: () => { S.m.songs[n] = emptySong(); changed(); } }, 'Clear song')),
      h('div.row', h('label.field', h('span', 'Tempo'), num(d[Q.TEMPO] + Q.SLOWEST, 40, 240, 'Tempo', (v) => { d[Q.TEMPO] = v - Q.SLOWEST; changed(); })),
        h('label.field', { title: 'On: the tempo follows the changes in the tempo track' }, h('span', 'Tempo track'), h('input', { type: 'checkbox', checked: auto, onchange: (e) => { d[262] = e.target.checked ? 1 : 0; changed(); } })),
        h('span.small.muted', x.bars.length ? `${[...new Set(x.bars.map((b) => Q.beatText(b.beat)))].slice(0, 4).join(', ')}, ${x.bars.length} bar${x.bars.length === 1 ? '' : 's'}, ${x.notes.length} notes` : 'Empty')),
      x.notes.length ? roll(x) : null, trackTable(s, x), x.events.length ? eventList(x, true) : null);
  }
  function patternCard(n) {
    const p = S.m.patterns[n], x = timeline(S.m, ['pattern', n]);
    const plays = S.m.songs.flatMap((s, k) => (s.tracks.some((t) => Q.decodeList(t, 96).bars.some((b) => b.pattern === n)) ? [k] : []));
    return h('div.card',
      h('div.card-head', h('h2.grow', `Pattern ${pad(n)}`), files(['pattern', n], x.notes.length), h('button.btn.small', { title: 'Here only, until you press Send all', onclick: () => { S.m.patterns[n] = emptyPattern(); changed(); } }, 'Clear pattern')),
      h('p.small.muted', `${Q.beatText(p.beat)}, ${p.bars} bar${p.bars === 1 ? '' : 's'}, ${x.notes.length} notes${plays.length ? `; played in song ${plays.join(', ')}` : ''}`),
      x.notes.length ? roll(x) : null, x.events.length ? eventList(x, false) : null);
  }

  function render() {
    if (!alive) return;
    clear(root);
    const m = S.m, most = memory.limit(), steps = m ? Q.stepsUsed(m) : 0;
    root.append(
      h('div.row.obj-head', h('h1.grow', 'Songs', h('span.muted', m ? `  ${S.from}${S.dirty ? ' (edited, not sent)' : ''}` : '')),
        h('button.btn.primary', { onclick: read }, 'Get from device'),
        m ? h('button.btn', { onclick: send }, 'Send all') : null,
        S.before ? h('button.btn', { onclick: undo }, 'Undo last send') : null,
        m ? h('button.btn', { onclick: save }, 'Save .syx') : null,
        h('button.btn', { onclick: load }, 'Load .syx')),
      shortNote(`Changes stay in the editor until you press Send all, which replaces all songs and patterns in the ${name}. Stop its sequencer first.`));
    if (!m) { root.append(h('p', 'Read the songs from the unit, or load a .syx file.')); return; }
    const open = (kind, n) => { S.open = [kind, n]; if (kind === 'song' && unit) unit.song = n; render(); };
    const button = (kind, n, label) => h('button.btn.small', { 'aria-pressed': S.open[0] === kind && S.open[1] === n, onclick: () => open(kind, n) }, label);
    const patterns = m.patterns.map((p, n) => (p.events.length ? n : null)).filter((n) => n !== null);
    root.append(
      h('div.card', h('div.card-head', h('h2.grow', 'Ten songs'), h('span.small.muted', `${steps} ${most ? `of ${most} ` : ''}steps used`)),
        h('div.table-wrap', h('table.list',
          h('thead', h('tr', ['Song', 'Name', 'Time', 'Tempo', 'Bars', 'Notes', 'Next'].map((x) => h('th', x)))),
          h('tbody', m.songs.map((s, n) => {
            const d = s.settings, has = used(s), next = d[36];
            return h('tr', { class: S.open[0] === 'song' && S.open[1] === n ? 'sel' : '' }, h('td', button('song', n, String(n))), h('td', Q.songName(d)), h('td', Q.beatText(d[Q.BEAT])), h('td', String(d[Q.TEMPO] + Q.SLOWEST)),
              h('td', has ? String(Math.max(...s.tracks.map(Q.listBars))) : ''), h('td', has ? String(s.tracks.reduce((a, t) => a + Q.listNotes(t), 0)) : ''), h('td', next === 255 ? '' : `Song ${next & 15}`));
          })))),
        h('div.row', h('label.field', h('span', 'Pattern'), h('select', { 'aria-label': 'Pattern', onchange: (e) => { if (Number(e.target.value) >= 0) open('pattern', Number(e.target.value)); } },
          option(-1, 'Choose...', S.open[0] === 'pattern' ? S.open[1] : -1), m.patterns.map((p, n) => option(n, `${pad(n)} ${p.events.length ? `${Q.beatText(p.beat)}, ${p.bars} bar${p.bars === 1 ? '' : 's'}` : '(empty)'}`, S.open[0] === 'pattern' ? S.open[1] : -1)))),
        h('span.small.muted', `${patterns.length} of 100 patterns used`))),
      S.open[0] === 'song' ? songCard(S.open[1]) : patternCard(S.open[1]));
  }
  const off = g.on?.('names', (key) => { if (key === 'program') render(); });
  render();
  return { destroy() { alive = false; off?.(); } };
}
