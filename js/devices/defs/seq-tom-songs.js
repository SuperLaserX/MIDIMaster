// The TOM's Songs page: its 100 songs (00-99) from the program memory (seq-tom-ui.js), each an initial tempo, a human
// factor and its steps as Build Song makes them (a pattern, a sub song, Start Repeat, End Repeat with its number, a
// tempo change or a volume change), shown as the display shows them ("05", "07." for a sub song, "[", "]3", "T2",
// "U4."); what the song plays (the OS's own stepping: songPlan); Copy/Append to and Erase Song as the unit does them,
// Song Select to the unit, and the song as a MIDI file.
import { h, clear, toast, downloadBlob, shortNote, confirmDialog, formDialog } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { sendOut } from '../generic/objects.js';
import { writeSmf } from '../../core/midi/smf.js';
import * as D from './seq-tom-data.js';
import { patternSummary, songSummary } from './seq-tom.js';
import { memoryOf, setMemory, memoryButtons, memoryUndo, pp2 } from './seq-tom-ui.js';

const st = { n: 0 };
const KINDS = [['pattern', 'Pattern Number'], ['subsong', 'Sub Song Number'], ['repeat', 'Start Repeat'], ['endRepeat', 'End Repeat/Number'], ['tempo', 'Tempo Change'], ['volume', 'Volume Change']];
const NEW_STEP = { pattern: { kind: 'pattern', n: 0 }, subsong: { kind: 'subsong', n: 1 }, repeat: { kind: 'repeat' }, endRepeat: { kind: 'endRepeat', n: 1 }, tempo: { kind: 'tempo', n: 1, slower: false }, volume: { kind: 'volume', n: 1, softer: false } };
const shown = (s) => { const t = D.stepText(s); return `"${t.text.trim()}${t.dp ? '.' : ''}"`; };

/** The song as a MIDI file's events: its patterns in the order the OS plays them once, tempo changes as tempo events
 *  (the BPM the OS's tick table plays), the volume level in the velocities. */
export function songEvents(parsed, n, startTempo = D.POWER_ON_TEMPO) {
  const plan = D.songPlan(parsed.songs, parsed.patterns, n, startTempo);
  const events = [];
  let tempo = null;
  for (const step of plan.steps) {
    if (step.tempo !== tempo) {
      tempo = step.tempo;
      const us = Math.round(60e6 / D.exactBpm(tempo));
      events.push({ tick: step.tick, bytes: [0xff, 0x51, 0x03, (us >> 16) & 255, (us >> 8) & 255, us & 255] });
    }
    for (const e of parsed.patterns[step.n].events) {
      const k = D.SOUNDS[e.sound].key, v = e.volume ? Math.max(1, Math.min(127, (e.volume + step.level - 7) * 16 + 8)) : 1;
      events.push({ tick: step.tick + e.tick, bytes: [0x99, k, v] }, { tick: step.tick + e.tick + 6, bytes: [0x89, k, 64] });
    }
  }
  return { events, plan };
}

export function songsPage(root, g) {
  const U = memoryUndo(g, 'songs', st);
  const parsed = () => D.parseMemory(memoryOf(g));
  const model = (s) => ({ empty: s.empty, tempo: s.tempo, tempoOn: s.tempoOn, human: s.human, steps: s.steps.map((x) => ({ ...x })) });
  function commit(m) {
    try { setMemory(g, D.replaceSong(memoryOf(g), st.n, D.encodeSong({ ...m, empty: false }))); } catch (err) { toast(err.message, 'warn', 6000); }
  }
  const edit = (f) => { const m = model(parsed().songs[st.n]); f(m); commit(m); };

  async function erase() {
    if (!(await confirmDialog('Erase song', `Erase song ${pp2(st.n)} (here, until you send)? As ERASE SONG does: it becomes empty.`, 'Erase', true))) return;
    setMemory(g, D.replaceSong(memoryOf(g), st.n, Uint8Array.of(0)));
  }
  async function copyAppend() {
    const songs = parsed().songs;
    const r = await formDialog('Copy/Append to', [{ key: 'to', label: 'Song', type: 'select', value: String(st.n === 0 ? 1 : 0),
      options: Array.from({ length: D.COUNT }, (_, k) => ({ value: String(k), label: `${pp2(k)} (${songSummary(songs[k])})` })) }], 'Copy/Append');
    if (!r) return;
    const to = Number(r.to), src = songs[st.n], dst = songs[to];
    if (to === st.n) { toast('Select another song.', 'warn', 3000); return; }
    const bytes = D.appendSong(dst.bytes, src.bytes);
    if (!bytes) { toast('This song is empty.', 'warn', 3000); return; }
    try {
      setMemory(g, D.replaceSong(memoryOf(g), to, bytes));
      toast(`Song ${pp2(st.n)} ${dst.empty ? 'copied to' : 'appended to'} ${pp2(to)}.`, 'good', 3000);
    } catch (err) { toast(err.message, 'warn', 6000); }
  }
  function exportMidi() {
    const p = parsed(), s = p.songs[st.n];
    const { events, plan } = songEvents(p, st.n);
    if (!plan.steps.length) { toast('This song plays no pattern.', 'warn', 3000); return; }
    const first = s.tempoOn ? s.tempo : D.POWER_ON_TEMPO;
    downloadBlob(writeSmf({ ppq: D.TICKS_PER_QUARTER, tempo: Math.round(60e6 / D.exactBpm(first)), tracks: [{ name: `TOM song ${pp2(st.n)}`, events, end: plan.ticks }] }), `TOM song ${pp2(st.n)}.mid`, 'audio/midi');
  }
  function selectOnUnit() {
    if (!g.connected) { toast('Not connected.', 'warn', 3000); return; }
    sendOut(g, [[0xf3, st.n & 0x7f]]);
    toast(`Song Select ${pp2(st.n)} sent (the TOM takes it with Option 5 on).`, 'info', 4000);
  }

  const sel = (value, options, onchange, attrs = {}) => h('select', { ...attrs, onchange: (ev) => onchange(ev.target.value) }, options.map(([v, t]) => h('option', { value: String(v), selected: String(v) === String(value) }, t)));

  function value(i, step, p) {
    const set = (f) => edit((x) => f(x.steps[i]));
    switch (step.kind) {
      case 'pattern': return sel(step.n, Array.from({ length: D.COUNT }, (_, k) => [k, `${pp2(k)} (${patternSummary(p.patterns[k])})`]), (v) => set((x) => { x.n = Number(v); }));
      case 'subsong': return sel(step.n, Array.from({ length: D.COUNT }, (_, k) => [k, `${pp2(k)} (${songSummary(p.songs[k])})`]), (v) => set((x) => { x.n = Number(v); }));
      case 'endRepeat': return sel(step.n, Array.from({ length: 9 }, (_, k) => [k + 1, `${k + 1} (plays ${k + 2} times)`]), (v) => set((x) => { x.n = Number(v); }));
      case 'tempo': return sel((step.slower ? -1 : 1) * step.n, [...Array.from({ length: 9 }, (_, k) => [-(9 - k), `${9 - k}. slower (-${D.tempoStep(9 - k)} BPM)`]), ...Array.from({ length: 9 }, (_, k) => [k + 1, `${k + 1} faster (+${D.tempoStep(k + 1)} BPM)`])],
        (v) => set((x) => { x.n = Math.abs(Number(v)); x.slower = Number(v) < 0; }));
      case 'volume': return sel((step.softer ? -1 : 1) * step.n, [...Array.from({ length: 6 }, (_, k) => [-(6 - k), `${6 - k}. softer`]), ...Array.from({ length: 6 }, (_, k) => [k + 1, `${k + 1} louder`])],
        (v) => set((x) => { x.n = Math.abs(Number(v)); x.softer = Number(v) < 0; }));
      default: return h('span.muted', '');
    }
  }

  function stepRow(m, i, step, p, playedAt) {
    const btn = (t, title, f, dis = false) => h('button.btn.small', { title, 'aria-label': typeof t === 'string' ? undefined : title, disabled: dis, onclick: () => edit(f) }, t);
    const bad = step.kind === 'subsong' && p.songs[step.n].empty ? `song ${pp2(step.n)} is empty: the TOM would go astray` : step.kind === 'pattern' && p.patterns[step.n].empty ? `pattern ${pp2(step.n)} is empty: the song stops here` : '';
    return h('tr',
      h('td.mono', pp2(i)),
      h('td.mono', { title: 'As the display shows the step (Build Song); a dot is the DP lit' }, shown(step)),
      h('td', sel(step.kind, KINDS, (v) => edit((x) => { x.steps[i] = { ...NEW_STEP[v] }; }))),
      h('td', value(i, step, p)),
      h(`td.small${bad ? '.warn' : '.muted'}`, bad || playedAt),
      h('td', h('div.row', { style: 'gap:4px; flex-wrap:nowrap' },
        btn('Insert', 'A new step before this one (Build Song inserts at the step shown)', (x) => { x.steps.splice(i, 0, { kind: 'pattern', n: 0 }); }),
        btn('Delete', 'Delete (Song 9): take this step out', (x) => { x.steps.splice(i, 1); }),
        btn(icon('arrow-up'), 'Move up', (x) => { [x.steps[i - 1], x.steps[i]] = [x.steps[i], x.steps[i - 1]]; }, i === 0),
        btn(icon('arrow-down'), 'Move down', (x) => { [x.steps[i + 1], x.steps[i]] = [x.steps[i], x.steps[i + 1]]; }, i === m.steps.length - 1))));
  }

  function render() {
    const p = parsed(), s = p.songs[st.n], m = model(s);
    const plan = D.songPlan(p.songs, p.patterns, st.n);
    const first = new Map();
    for (const x of plan.steps) if (x.song === st.n && !first.has(x.step)) first.set(x.step, `first at tick ${x.tick}, ${x.tempo} BPM${x.level !== 7 ? `, volume level ${x.level}` : ''}`);
    const tempos = Array.from({ length: D.TEMPO_MAX - D.TEMPO_MIN + 1 }, (_, i) => [D.TEMPO_MIN + i, String(D.TEMPO_MIN + i).padStart(3, '0')]);
    clear(root);
    root.append(
      h('div.row.obj-head', { style: 'flex-wrap:wrap; gap:8px' },
        h('h1.grow', 'Songs'),
        h('label.row', h('span.muted', 'Song'), sel(st.n, Array.from({ length: D.COUNT }, (_, k) => [k, `${pp2(k)} (${songSummary(p.songs[k])})`]), (v) => { st.n = Number(v); render(); })),
        U.el, ...memoryButtons(g, render)),
      shortNote(`Song ${pp2(st.n)} of the TOM's memory: ${songSummary(s)}. Changes stay here until you send. A song plays its steps and starts again; an empty pattern stops it.`),
      h('div.card', h('div.row', { style: 'flex-wrap:wrap; gap:12px' },
        h('label.field', { title: 'Initial Tempo (Song 10): 0 switches it on and off ("  0F"); on, the song starts at this tempo, off at the panel\'s' }, 'Initial tempo',
          sel(s.tempoOn ? 1 : 0, [[0, 'Off (the panel\'s tempo)'], [1, 'On']], (v) => edit((x) => { x.tempoOn = v === '1'; }))),
        h('label.field', { title: 'The initial tempo, 040-240 BPM (kept when off)' }, 'BPM', sel(s.tempo, tempos, (v) => edit((x) => { x.tempo = Number(v); }))),
        h('label.field', { title: 'Human Factor (Song 11, "HF00"): 00-99, how much the TOM varies the tuning and volume of each note when it plays the song' }, 'Human factor',
          sel(s.human, Array.from({ length: 100 }, (_, k) => [k, pp2(k)]), (v) => edit((x) => { x.human = Number(v); }))),
        h('span.small.muted', `${s.steps.length} step${s.steps.length === 1 ? '' : 's'}; ${plan.stop ? `stops: ${plan.stop}` : plan.steps.length ? `plays ${plan.ticks} ticks, then again` : 'plays nothing'}`))),
      h('div.table-wrap', h('table.list',
        h('thead', h('tr', ['Step', 'Shown', 'Kind', 'Value', '', ''].map((x) => h('th', x)))),
        h('tbody', m.steps.map((step, i) => stepRow(m, i, step, p, first.get(i) || '')),
          h('tr', h('td.mono', pp2(m.steps.length)), h('td.mono', '"E"'), h('td.muted', 'End'), h('td'), h('td'), h('td',
            h('button.btn.small', { onclick: () => edit((x) => { x.steps.push({ kind: 'pattern', n: 0 }); }) }, 'Add step')))))),
      h('div.row', { style: 'flex-wrap:wrap; gap:8px; margin-top:8px' },
        h('button.btn', { onclick: copyAppend, title: 'Copy/Append to (Song 12): onto an empty song a copy; onto another this song\'s steps after its own (its initial tempo and human factor stay)' }, 'Copy/Append to...'),
        h('button.btn', { onclick: erase }, 'Erase song'),
        h('button.btn', { onclick: exportMidi, title: 'What the song plays once: its patterns in order (repeats and sub songs as the TOM steps them), tempo changes as tempo events, the volume changes in the velocities (24 ticks a quarter note, channel 10)' }, 'Export MIDI file'),
        h('button.btn', { onclick: selectOnUnit, title: 'Song Select: the TOM selects this song number (send the songs first if they changed here)' }, 'Select on the TOM')));
  }

  const off = g.on?.('object', (key) => { if (key === 'memory') U.changed(); if (key === 'memory') render(); });
  render();
  return { destroy() { off?.(); U.destroy(); } };
}
