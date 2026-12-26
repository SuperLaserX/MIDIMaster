// The Drumtraks's Songs page: its 99 songs (00-98; 99 is the always-empty stop song) from the program memory
// (seq-drumtraks-ui.js), each an initial tempo and up to 100 steps as BUILD MODE makes them (Table 5): a pattern,
// a volume change or a tempo change of up to 15 steps either way, or an empty step; Erase, Copy and Append as the unit
// does them, Song Select to the unit, and the song as a MIDI file.
import { h, clear, toast, downloadBlob, shortNote, confirmDialog, formDialog } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { sendOut } from '../generic/objects.js';
import { writeSmf } from '../../core/midi/smf.js';
import * as D from './seq-drumtraks-data.js';
import { patternSummary, songSummary } from './seq-drumtraks.js';
import { memoryOf, setMemory, memoryButtons, memoryUndo, pp2 } from './seq-drumtraks-ui.js';

const st = { n: 0 };
const KINDS = [['pattern', 'Pattern'], ['volume', 'Volume change'], ['tempo', 'Tempo change'], ['empty', 'Empty step']];
const amountText = (kind, a) => (kind === 'tempo' ? `${a > 0 ? '+' : ''}${a} (${a < 0 ? 'slower' : a > 0 ? 'faster' : 'no change'})` : `${a > 0 ? '+' : ''}${a} (${a < 0 ? 'softer' : a > 0 ? 'louder' : 'no change'})`);

/** What the song plays: each step with the tempo number and the volume offset in force (035C, 0375). */
export function songPlan(song, patterns, startTempo = D.POWER_ON_TEMPO) {
  let tempo = song.tempo ?? startTempo, vol = 0, tick = 0;
  return song.steps.map((s) => {
    if (s.kind === 'tempo') tempo = D.tempoAfter(tempo, s.amount);
    if (s.kind === 'volume') vol = Math.max(-15, Math.min(15, vol + s.amount));
    const out = { ...s, tempo, vol, tick };
    if (s.kind === 'pattern') tick += patterns[s.pattern]?.length ?? 0;
    return out;
  });
}

export function songsPage(root, g) {
  const U = memoryUndo(g, 'songs', st);
  const parsed = () => D.parseMemory(memoryOf(g));
  const model = (s) => ({ tempo: s.tempo, steps: s.steps.map((x) => ({ ...x })) });
  function commit(m) {
    try { setMemory(g, D.replaceSong(memoryOf(g), st.n, D.encodeSong(m))); } catch (err) { toast(err.message, 'warn', 6000); }
  }
  const edit = (f) => { const m = model(parsed().songs[st.n]); f(m); commit(m); };

  async function erase() {
    if (!(await confirmDialog('Erase song', `Erase song ${pp2(st.n)} (here, until you send)? As ERASE SONG does: no steps, no initial tempo.`, 'Erase', true))) return;
    setMemory(g, D.replaceSong(memoryOf(g), st.n, D.EMPTY_SONG));
  }
  async function copyOrAppend(append) {
    const songs = parsed().songs;
    const r = await formDialog(append ? 'Append to a song' : 'Copy to a song', [{ key: 'to', label: append ? 'Append to the end of song' : 'Copy to song', type: 'select', value: String(st.n === 0 ? 1 : 0),
      options: Array.from({ length: D.USER }, (_, k) => ({ value: String(k), label: `${pp2(k)} (${songSummary(songs[k])})` })) }], append ? 'Append' : 'Copy');
    if (!r) return;
    const to = Number(r.to), src = songs[st.n], dst = songs[to];
    // APPEND: the destination's steps, then this song's (its initial tempo is not kept: the manual, 7-2)
    const m = append && dst.steps.length ? { tempo: dst.tempo, steps: [...dst.steps, ...src.steps] } : model(src);
    if (m.steps.length > D.MAX_STEPS) { toast(`A song holds ${D.MAX_STEPS} steps: these would be ${m.steps.length}.`, 'warn', 5000); return; }
    try {
      setMemory(g, D.replaceSong(memoryOf(g), to, D.encodeSong(m)));
      toast(`Song ${pp2(st.n)} ${append ? 'appended to' : 'copied to'} ${pp2(to)}.`, 'good', 3000);
    } catch (err) { toast(err.message, 'warn', 6000); }
  }
  function exportMidi() {
    const p = parsed(), s = p.songs[st.n];
    const plan = songPlan(s, p.patterns);
    const bpm = (n) => D.TEMPO_BPM[n];
    const events = [];
    let t0 = 0;
    for (const step of plan) {
      if (step.kind === 'tempo') events.push({ tick: step.tick, bytes: [0xff, 0x51, 0x03, ...((us) => [(us >> 16) & 255, (us >> 8) & 255, us & 255])(Math.round(60e6 / bpm(step.tempo)))] });
      if (step.kind !== 'pattern') continue;
      const pat = p.patterns[step.pattern];
      for (const e of pat.events) {
        const k = D.DRUMS[e.drum]?.send;
        if (k == null) continue;
        const v = Math.max(1, Math.min(127, ((e.volume ?? 12) + step.vol) * 8 + (e.accent ? 31 : 0)));
        events.push({ tick: step.tick + e.tick, bytes: [0x99, k, v] }, { tick: step.tick + e.tick + 6, bytes: [0x89, k, 64] });
      }
      t0 = step.tick + pat.length;
    }
    const first = s.tempo ?? D.POWER_ON_TEMPO;
    downloadBlob(writeSmf({ ppq: D.TICKS_PER_QUARTER, tempo: Math.round(60e6 / bpm(first)), tracks: [{ name: `Drumtraks song ${pp2(st.n)}`, events, end: t0 }] }), `Drumtraks song ${pp2(st.n)}.mid`, 'audio/midi');
  }
  function selectOnUnit() {
    if (!g.connected) { toast('Not connected.', 'warn', 3000); return; }
    sendOut(g, [[0xf3, st.n & 0x7f]]);
    toast(`Song Select ${pp2(st.n)} sent: a stopped Drumtraks switches to SONG # and selects it.`, 'info', 4000);
  }

  const sel = (value, options, onchange, attrs = {}) => h('select', { ...attrs, onchange: (ev) => onchange(ev.target.value) }, options.map(([v, t]) => h('option', { value: String(v), selected: String(v) === String(value) }, t)));

  function stepRow(m, i, step, plan, patterns) {
    const value = step.kind === 'pattern'
      ? sel(step.pattern, Array.from({ length: D.COUNT }, (_, k) => [k, `${pp2(k)} (${k === 99 ? 'stop' : patternSummary(patterns[k])})`]), (v) => edit((x) => { x.steps[i].pattern = Number(v); }))
      : step.kind === 'empty' ? h('span.muted', '(skipped when played)')
        : sel(step.amount, Array.from({ length: 31 }, (_, k) => [k - 15, amountText(step.kind, k - 15)]), (v) => edit((x) => { x.steps[i].amount = Number(v); }));
    const p = plan[i];
    const info = step.kind === 'tempo' ? `${D.TEMPO_BPM[p.tempo]} BPM after it` : step.kind === 'volume' ? `volume offset ${p.vol > 0 ? '+' : ''}${p.vol}` : step.kind === 'pattern' ? `at tick ${p.tick}` : '';
    const btn = (t, title, f, dis = false) => h('button.btn.small', { title, 'aria-label': typeof t === 'string' ? undefined : title, disabled: dis, onclick: () => edit(f) }, t);
    return h('tr',
      h('td.mono', pp2(i)),
      h('td', sel(step.kind, KINDS, (v) => edit((x) => { x.steps[i] = v === 'pattern' ? { kind: 'pattern', pattern: 0 } : v === 'empty' ? { kind: 'empty' } : { kind: v, amount: 0 }; }))),
      h('td', value),
      h('td.small.muted', info),
      h('td', h('div.row', { style: 'gap:4px; flex-wrap:nowrap' },
        btn('Insert', 'INSERT: a new step before this one', (x) => { x.steps.splice(i, 0, { kind: 'empty' }); }, m.steps.length >= D.MAX_STEPS),
        btn('Delete', 'DELETE: take this step out', (x) => { x.steps.splice(i, 1); }),
        btn(icon('arrow-up'), 'Move up', (x) => { [x.steps[i - 1], x.steps[i]] = [x.steps[i], x.steps[i - 1]]; }, i === 0),
        btn(icon('arrow-down'), 'Move down', (x) => { [x.steps[i + 1], x.steps[i]] = [x.steps[i], x.steps[i + 1]]; }, i === m.steps.length - 1))));
  }

  function render() {
    const p = parsed(), s = p.songs[st.n], m = model(s), plan = songPlan(s, p.patterns);
    const tempos = [[-1, 'None (plays at the panel\'s tempo)'], ...D.TEMPO_BPM.map((b, n) => [n, `${b} BPM (tempo ${n})`])];
    clear(root);
    root.append(
      h('div.row.obj-head', { style: 'flex-wrap:wrap; gap:8px' },
        h('h1.grow', 'Songs'),
        h('label.row', h('span.muted', 'Song'), sel(st.n, Array.from({ length: D.USER }, (_, k) => [k, `${pp2(k)} (${songSummary(p.songs[k])})`]), (v) => { st.n = Number(v); render(); })),
        U.el, ...memoryButtons(g)),
      shortNote(`Song ${pp2(st.n)} of the Drumtraks's memory: ${songSummary(s)}. Changes stay here until you send. A song loops unless its last step is an empty pattern (99 is always empty).`),
      h('div.card', h('div.row', { style: 'flex-wrap:wrap; gap:12px' },
        h('label.field', { title: 'TEMPO CHANGE on step 00 in BUILD MODE: the tempo the song starts at (40-250 BPM in the unit\'s 128 tempo steps)' }, 'Initial tempo',
          sel(s.tempo ?? -1, tempos, (v) => edit((x) => { x.tempo = Number(v) < 0 ? null : Number(v); }))),
        h('span.small.muted', `${s.steps.length} of ${D.MAX_STEPS} steps; ${plan.length ? `${plan[plan.length - 1].tick + (plan[plan.length - 1].kind === 'pattern' ? p.patterns[plan[plan.length - 1].pattern].length : 0)} ticks long` : 'empty'}`))),
      h('div.table-wrap', h('table.list',
        h('thead', h('tr', ['Step', 'Kind', 'Value', '', ''].map((x) => h('th', x)))),
        h('tbody', m.steps.map((step, i) => stepRow(m, i, step, plan, p.patterns)),
          h('tr', h('td.mono', pp2(m.steps.length)), h('td.muted', 'End'), h('td'), h('td'), h('td',
            h('button.btn.small', { disabled: m.steps.length >= D.MAX_STEPS, onclick: () => edit((x) => { x.steps.push({ kind: 'pattern', pattern: 0 }); }) }, 'Add step')))))),
      h('div.row', { style: 'flex-wrap:wrap; gap:8px; margin-top:8px' },
        h('button.btn', { onclick: () => copyOrAppend(false), title: 'COPY/APPEND TO onto an empty song' }, 'Copy to...'),
        h('button.btn', { onclick: () => copyOrAppend(true), title: 'COPY/APPEND TO onto a song with steps: this song\'s steps after its end (its initial tempo is not kept)' }, 'Append to...'),
        h('button.btn', { onclick: erase }, 'Erase song'),
        h('button.btn', { onclick: exportMidi, title: 'The song\'s patterns in order, its tempo changes as tempo events (24 ticks a quarter note, channel 10)' }, 'Export MIDI file'),
        h('button.btn', { onclick: selectOnUnit, title: 'Song Select: a stopped Drumtraks switches to SONG # and selects this song number (send the songs first if they changed here)' }, 'Select on the Drumtraks')));
  }

  const off = g.on?.('object', (key) => { if (key === 'memory') U.changed(); if (key === 'memory') render(); });
  render();
  return { destroy() { off?.(); U.destroy(); } };
}
