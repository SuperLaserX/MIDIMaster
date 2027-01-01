// Transport bar for the groove pages: Play / Stop / Continue, tempo (typed, with tap), the position, and "Clock from
// the editor" (MIDI timing clock sent at 24 a quarter note while playing). Generic (intdocs/GROOVEBOX_CONTROLS.md 4.7).
//
//   transportBar({ tempo, min, max, step, onTempo(bpm), start(), stop(), cont(), send(bytes, at) (the MIDI output, for
//                  the clock; at: when it is due, a Web MIDI timestamp), clock: 'send' | 'always' | 'none'
//                  ('always': Start / Stop and the clock go with every Play, with no box), clockOn, onClock(on),
//                  clockNote, clockLabel, onPos(beat | null), beats, disabled: text | null,
//                  now: () => ms (default performance.now), timer,
//                  ready(kind) -> Promise<boolean> (opt-in: what the unit needs before Start / Continue go, e.g. the
//                           editor's own playback put back first; false or a rejection: nothing is sent and Play is
//                           off again; Stop meanwhile sends nothing, as nothing was started),
//                  local: { label, unitLabel, title, labelTitle, unitTitle, start() -> Promise, stop() -> Promise,
//                           beat() -> beat | null, loop, onLoop(on), on, onSource(on) },
//                  loopBeats() -> quarter notes in one pass of the pattern (or song) | null, barBeats() -> quarter
//                  notes in a bar (default: beats, 4), onHalt() (Stop pressed, or the editor's playback ended),
//                  unit: false (with local: only the editor plays; no "Plays" choice),
//                  record: { button (an element: the third of the group), armed(), start(), recording(), stop() } | null:
//                  while armed, Play runs record.start(); Stop ends a recording too (groove-record.js) })
//   clockLabel (default "Clock from the editor") and local's labels are the device's own words for its choices.
//   The bar's element has setDisabled(text | null): Play is off with that text as its tooltip (e.g. "Connect the unit
//   first"), or on again. el.sync(): the buttons as they are now (the recording armed or not). el.play(kind, extra) -> Promise: Play from code (a recording: extra = { delay } for
//   local.start(kind, extra)); it resolves once the editor's playback started (or the unit's Start went).
//
// The position shows bar : beat within the pattern: it starts again at 1 : 1 each time the pattern loops (the
// editor's player gives the position within its pass; the unit's is counted from Play and the pattern's length).
//
// local (opt-in): the editor plays the pattern itself (groove/player.js): a choice "Plays: the editor / the unit";
// with the editor, Play and Stop run local.start / local.stop (no Start, Stop or clock goes to the unit), a Loop box
// shows, and the position comes from local.beat().
//
// clockScheduler({ now, send, bpm, lookahead }) sends Start / Continue / Stop and the clock with a look-ahead; pump()
// sends what is due (called from a timer, or by tests with a fake clock). The bar's element has stop() (stops
// playing and the clock) and destroy().

import { h } from './dom.js';
import { icon } from './icons.js';

export const CLOCK = 0xf8, START = 0xfa, CONT = 0xfb, STOP = 0xfc;

/** Milliseconds between clocks (24 a quarter note) at `bpm`. */
export const clockMs = (bpm) => 60000 / (bpm * 24);

// send(bytes, at): `at` is when a clock is due (now()'s time base, as Web MIDI's MIDIOutput.send timestamp takes it),
// so a port that honours it sends each clock on time rather than in look-ahead bursts (the TR-8S read its tempo as
// 137.4 to 140.4 with bursts at 140); Stop goes after the last clock sent. A send that ignores `at` gets the bursts.
export function clockScheduler({ now = () => performance.now(), send, bpm = 120, lookahead = 25 } = {}) {
  let running = false, next = 0, count = 0, tempo = bpm, last = 0;
  return {
    get running() { return running; },
    get count() { return count; },
    get bpm() { return tempo; },
    setTempo(b) { tempo = b; },
    start(from = 'start') { running = true; count = 0; next = now(); last = next; send([from === 'cont' ? CONT : START]); this.pump(); },
    stop() { if (!running) return; running = false; const t = now(); send([STOP], last > t ? last : undefined); },
    /** Send the clocks due up to now + lookahead; returns how many were sent. */
    pump() {
      if (!running) return 0;
      let n = 0;
      const until = now() + lookahead;
      while (next <= until) { send([CLOCK], next); last = next; count++; n++; next += clockMs(tempo); }
      return n;
    },
  };
}

export function transportBar(opts) {
  const now = opts.now || (() => performance.now());
  const timer = opts.timer || { set: (f, ms) => setInterval(f, ms), clear: (id) => clearInterval(id) };
  let tempo = opts.tempo ?? 120;
  // clock 'always': the clock goes with every Play, no box (a unit that starts only on Start with clock: the TR-8S)
  let clockOn = opts.clock === 'always' || (!!opts.clockOn && opts.clock === 'send');
  let playing = false, startedAt = 0, tick = null;
  const taps = [];
  const sched = clockScheduler({ now, send: (b, at) => opts.send?.(b, at), bpm: tempo });
  const posEl = h('span.tr-pos.mono', '–');
  const tempoIn = h('input.tr-tempo', { type: 'number', min: opts.min ?? 20, max: opts.max ?? 300, step: opts.step ?? 1, value: tempo, title: 'Tempo (BPM)', 'aria-label': 'Tempo (BPM)' });
  const setTempo = (b, tell = true) => {
    const v = Math.max(opts.min ?? 20, Math.min(opts.max ?? 300, Math.round(b / (opts.step ?? 1)) * (opts.step ?? 1)));
    tempo = v; tempoIn.value = String(v); sched.setTempo(v);
    if (tell) opts.onTempo?.(v);
  };
  tempoIn.addEventListener('change', () => setTempo(Number(tempoIn.value)));
  const beats = opts.beats || 4;
  const local = opts.local || null;
  let editorPlays = !!local?.on || (!!local && opts.unit === false); // the editor plays the pattern itself (local), else the unit's own sequencer
  let playingLocal = false;
  // opts.ready: Play waits for it before Start goes (readying: the run waiting, a number so a Stop meanwhile cancels it)
  let readying = 0, readyRun = 0, unitStarted = false; // unitStarted: Start went (with ready: what Stop stops)
  function showPos() {
    if (!playing) { posEl.textContent = '–'; opts.onPos?.(null); return; }
    if (readying) { posEl.textContent = '…'; return; }
    let beat = playingLocal ? local.beat?.() : ((now() - startedAt) / 60000) * tempo;
    if (beat == null) { if (playingLocal && !local.busy?.()) halt(); return; }
    const all = beat, loopLen = opts.loopBeats?.();
    if (loopLen > 0) beat %= loopLen;
    const perBar = opts.barBeats?.() || beats;
    posEl.textContent = `${Math.floor(beat / perBar) + 1} : ${Math.floor(beat % perBar) + 1}`;
    opts.onPos?.(beat, all); // (all: since Play for the unit's own sequencer)
  }
  function run(kind, extra) {
    if (opts.disabled) return Promise.resolve(false);
    playing = true; startedAt = now();
    let done;
    if (editorPlays && local) {
      playingLocal = true;
      done = Promise.resolve(local.start(kind, extra)).then(() => true).catch(() => { halt(); return false; });
    } else {
      const go = () => {
        startedAt = now(); unitStarted = true;
        if (kind === 'cont') opts.cont?.(); else opts.start?.();
        if (clockOn) sched.start(kind);
      };
      if (!opts.ready) { go(); done = Promise.resolve(true); }
      else {
        const mine = ++readyRun;
        readying = mine;
        done = Promise.resolve().then(() => opts.ready(kind)).catch(() => false).then((ok) => {
          if (mine !== readyRun) return false; // stopped (or played again) meanwhile
          readying = 0;
          if (ok === false) { playing = false; stopTick(); showPos(); sync(); return false; }
          go(); sync();
          return true;
        });
      }
    }
    tick ??= timer.set(() => { sched.pump(); showPos(); }, 10);
    sync();
    return done;
  }
  function stopTick() { if (tick != null) { timer.clear(tick); tick = null; } }
  function halt() {
    if (playingLocal) { playingLocal = false; if (playing) Promise.resolve(local.stop()).catch(() => {}); }
    else {
      if (readying) { readying = 0; readyRun++; } // this Start has not gone
      // with ready: Stop only when a Start went (a Play stopped while it got ready sends nothing)
      if (!opts.ready || unitStarted) {
        if (clockOn) sched.stop();
        if (playing) opts.stop?.();
      }
      unitStarted = false;
    }
    const was = playing;
    playing = false;
    if (tick != null) { timer.clear(tick); tick = null; }
    showPos(); sync();
    if (was) opts.onHalt?.();
  }
  const only = local && opts.unit === false, PLAY = only ? 'Play what is edited here' : 'Start the unit from the top'; // only the editor plays
  const record = opts.record || null;
  // the words are in the page for a screen reader; the title shows them to the pointer
  const playBtn = h('button.icon-btn.tr-btn', { type: 'button', title: PLAY, onclick: () => { if (record?.armed?.()) record.start(); else run('start'); } }, icon('play'), h('span.sr-word', 'Play'));
  const stopBtn = h('button.icon-btn.tr-btn', { type: 'button', title: only ? 'Stop' : 'Stop the unit', onclick: () => { if (!playing && record?.recording?.()) record.stop(); else halt(); } }, icon('stop'), h('span.sr-word', 'Stop'));
  const contBtn = opts.cont ? h('button.btn.small', { title: 'Continue from where it stopped', onclick: () => run('cont') }, 'Continue') : null;
  const tapBtn = h('button.btn.small.ghost', {
    title: 'Tap the tempo',
    onclick: () => {
      const t = now();
      if (taps.length && t - taps[taps.length - 1] > 2000) taps.length = 0;
      taps.push(t);
      if (taps.length > 5) taps.shift();
      if (taps.length >= 2) setTempo(60000 / ((taps[taps.length - 1] - taps[0]) / (taps.length - 1)));
    },
  }, 'Tap');
  const clockBox = opts.clock === 'send'
    ? h('label.small', { title: opts.clockNote || 'Send MIDI clock while playing, for a unit that follows it' },
      h('input', { type: 'checkbox', checked: clockOn, onchange: (ev) => { clockOn = !!ev.target.checked; opts.onClock?.(clockOn); if (!clockOn) sched.stop(); else if (playing && !readying) sched.start('cont'); } }), ` ${opts.clockLabel || 'Clock from the editor'}`)
    : null;
  // the editor plays (local) or the unit plays: a choice, and Loop for the editor's playback
  const loopBox = local ? h('label.small', { title: 'Play the pattern over and over' }, h('input', { type: 'checkbox', checked: local.loop !== false, onchange: (ev) => local.onLoop?.(!!ev.target.checked) }), ' Loop') : null;
  const sourceSel = local && opts.unit !== false ? h('select.tr-source', {
    title: local.title || 'Who plays: the editor plays the pattern as it is edited (nothing is sent to the memory), or the unit plays its own',
    onchange: () => { if (playing) halt(); editorPlays = sourceSel.value === 'editor'; local.onSource?.(editorPlays); sync(); },
  }, h('option', { value: 'editor', title: local.labelTitle || '' }, local.label || 'Editor plays'), h('option', { value: 'unit', title: local.unitTitle || '' }, local.unitLabel || 'Unit plays')) : null;
  if (sourceSel) sourceSel.value = editorPlays ? 'editor' : 'unit';
  const el = h('div.transport.row', sourceSel, h('div.tr-group', { role: 'group', 'aria-label': 'Transport' }, playBtn, stopBtn, record?.button || null), contBtn, posEl,
    h('span.num-in', { style: '--unit-w: 3ch' }, tempoIn, h('span.num-unit', { 'aria-hidden': 'true' }, 'BPM')), tapBtn, loopBox, clockBox);
  function sync() {
    const going = playing || !!record?.recording?.();
    playBtn.classList.toggle('playing', going);
    playBtn.setAttribute('aria-pressed', String(going));
    // a recording with the unit's own sequencer needs no unit: the notes come from a MIDI input, on a silent clock
    const armed = !!record?.armed?.(), off = !!opts.disabled && !(armed && !(editorPlays && local));
    playBtn.disabled = off;
    playBtn.title = off ? opts.disabled : armed ? 'Record: the count-in, then what a MIDI input plays goes into the pattern' : PLAY;
    if (contBtn) { contBtn.disabled = !!opts.disabled; if (opts.disabled) contBtn.title = opts.disabled; }
    if (contBtn) contBtn.hidden = editorPlays && !!local;
    if (loopBox) loopBox.hidden = !editorPlays;
    if (clockBox) clockBox.hidden = editorPlays && !!local;
  }
  el.setTempo = (b) => setTempo(b, false);
  /** Why Play is off now (a text), or null: e.g. the unit connected after the bar was made. */
  el.setDisabled = (why) => { opts.disabled = why || null; if (!why && contBtn) contBtn.title = 'Continue from where it stopped'; sync(); };
  el.sync = sync;
  el.stop = halt;
  el.play = (kind = 'start', extra) => run(kind, extra);
  el.playing = () => playing;
  el.editorPlays = () => editorPlays && !!local;
  el.scheduler = sched;
  el.destroy = () => { if (playing) halt(); };
  sync();
  return el;
}
