// Transport bar for the groove pages: Play / Stop / Continue, tempo (typed, with tap), the position, and "Clock from
// the editor" (MIDI timing clock sent at 24 a quarter note while playing). Generic (intdocs/GROOVEBOX_CONTROLS.md 4.7).
//
//   transportBar({ tempo, min, max, step, onTempo(bpm), start(), stop(), cont(), send(bytes) (the MIDI output, for
//                  the clock), clock: 'send' | 'none', clockOn, onClock(on), clockNote, onPos(beat | null), beats,
//                  disabled: text | null, now: () => ms (default performance.now), timer })
//
// clockScheduler({ now, send, bpm, lookahead }) sends Start / Continue / Stop and the clock with a look-ahead; pump()
// sends what is due (called from a timer, or by tests with a fake clock). The bar's element has stop() (stops
// playing and the clock) and destroy().

import { h } from './dom.js';

export const CLOCK = 0xf8, START = 0xfa, CONT = 0xfb, STOP = 0xfc;

/** Milliseconds between clocks (24 a quarter note) at `bpm`. */
export const clockMs = (bpm) => 60000 / (bpm * 24);

export function clockScheduler({ now = () => performance.now(), send, bpm = 120, lookahead = 25 } = {}) {
  let running = false, next = 0, count = 0, tempo = bpm;
  return {
    get running() { return running; },
    get count() { return count; },
    get bpm() { return tempo; },
    setTempo(b) { tempo = b; },
    start(from = 'start') { running = true; count = 0; next = now(); send([from === 'cont' ? CONT : START]); this.pump(); },
    stop() { if (!running) return; running = false; send([STOP]); },
    /** Send the clocks due up to now + lookahead; returns how many were sent. */
    pump() {
      if (!running) return 0;
      let n = 0;
      const until = now() + lookahead;
      while (next <= until) { send([CLOCK]); count++; n++; next += clockMs(tempo); }
      return n;
    },
  };
}

export function transportBar(opts) {
  const now = opts.now || (() => performance.now());
  const timer = opts.timer || { set: (f, ms) => setInterval(f, ms), clear: (id) => clearInterval(id) };
  let tempo = opts.tempo ?? 120;
  let clockOn = !!opts.clockOn && opts.clock === 'send';
  let playing = false, startedAt = 0, tick = null;
  const taps = [];
  const sched = clockScheduler({ now, send: (b) => opts.send?.(b), bpm: tempo });
  const posEl = h('span.tr-pos.mono', '–');
  const tempoIn = h('input.tr-tempo', { type: 'number', min: opts.min ?? 20, max: opts.max ?? 300, step: opts.step ?? 1, value: tempo, title: 'Tempo (BPM)' });
  const setTempo = (b, tell = true) => {
    const v = Math.max(opts.min ?? 20, Math.min(opts.max ?? 300, Math.round(b / (opts.step ?? 1)) * (opts.step ?? 1)));
    tempo = v; tempoIn.value = String(v); sched.setTempo(v);
    if (tell) opts.onTempo?.(v);
  };
  tempoIn.addEventListener('change', () => setTempo(Number(tempoIn.value)));
  const beats = opts.beats || 4;
  function showPos() {
    if (!playing) { posEl.textContent = '–'; opts.onPos?.(null); return; }
    const beat = ((now() - startedAt) / 60000) * tempo;
    posEl.textContent = `${Math.floor(beat / beats) + 1} : ${Math.floor(beat % beats) + 1}`;
    opts.onPos?.(beat);
  }
  function run(kind) {
    if (opts.disabled) return;
    playing = true; startedAt = now();
    if (kind === 'cont') opts.cont?.(); else opts.start?.();
    if (clockOn) sched.start(kind);
    tick ??= timer.set(() => { sched.pump(); showPos(); }, 10);
    sync();
  }
  function halt() {
    if (clockOn) sched.stop();
    if (playing) opts.stop?.();
    playing = false;
    if (tick != null) { timer.clear(tick); tick = null; }
    showPos(); sync();
  }
  const playBtn = h('button.btn.small', { title: 'Start the unit from the top', onclick: () => run('start') }, '▶ Play');
  const stopBtn = h('button.btn.small', { title: 'Stop the unit', onclick: () => halt() }, '■ Stop');
  const contBtn = opts.cont ? h('button.btn.small', { title: 'Continue from where it stopped', onclick: () => run('cont') }, '⏯ Continue') : null;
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
      h('input', { type: 'checkbox', checked: clockOn, onchange: (ev) => { clockOn = !!ev.target.checked; opts.onClock?.(clockOn); if (!clockOn) sched.stop(); else if (playing) sched.start('cont'); } }), ' Clock from the editor')
    : null;
  const el = h('div.transport.row', playBtn, stopBtn, contBtn, h('span.small.muted', 'Tempo'), tempoIn, tapBtn, posEl, clockBox);
  function sync() {
    playBtn.classList.toggle('on', playing);
    for (const b of [playBtn, contBtn].filter(Boolean)) { b.disabled = !!opts.disabled; if (opts.disabled) b.title = opts.disabled; }
  }
  el.setTempo = (b) => setTempo(b, false);
  el.stop = halt;
  el.playing = () => playing;
  el.scheduler = sched;
  el.destroy = () => { if (playing) halt(); };
  sync();
  return el;
}
