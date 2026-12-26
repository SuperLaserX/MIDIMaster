// Audition keyboard dock: play notes on the device from the browser so edits can be heard
// without leaving the editor. Computer keys Z..M / Q..U also play notes. The test patterns
// (../patterns.js) loop chord progressions, arpeggios, bass lines, melodies, runs, glides or a
// drum beat in the chosen key and scale, so parameters can be changed while something plays.
// The dock is one line (channel, velocity, octave, Pattern) over the keys. What a pattern plays is set in a small
// panel behind the arrow beside Pattern; the arrow at the right end hides the keys and shows them again.

import { icon } from './icons.js';
import { h, clear } from './dom.js';
import { noteName } from '../music.js';
import { buildPattern, PATTERNS, KEYS, SCALES, PROGRESSIONS } from '../patterns.js';

const BLACK = new Set([1, 3, 6, 8, 10]);
const KEYMAP = 'zsxdcvgbhnjmq2w3er5t6y7ui';
const PREFS_KEY = 'midimaster.pattern';
const WHITES = Array.from({ length: 128 }, (_, n) => n).filter((n) => !BLACK.has(n % 12)); // the white keys of MIDI
const LOW = '(max-height: 759px)'; // a window as low as this shows the bar alone until the person says otherwise

/**
 * The white keys to show in `width` px, as [first, last] (indexes into the 75 of MIDI): 50 of them (C1 to C8) where they
 * are 18 to 28 px wide; more in a wider dock, and fewer in a narrow one, around the octave of the computer keys. Those
 * two octaves are always in view.
 */
export function keyWindow(width, octave = 3) {
  const all = WHITES.length, usual = 50;
  const want = Math.min(all, Math.max(14, width > 0 ? Math.min(Math.max(usual, Math.ceil(width / 28)), Math.floor(width / 18)) : usual));
  const from = Math.max(0, WHITES.indexOf((octave + 1) * 12)); // the C of the computer keys
  let first = want >= usual ? 14 - Math.max(0, want - (all - 14)) : from - Math.floor((want - 14) / 2);
  first = Math.max(Math.min(first, from), Math.min(from + 14, all) - want);
  first = Math.max(0, Math.min(all - want, first));
  return [first, first + want - 1];
}

// The patterns themselves (chord progressions, arpeggios, bass, melody, runs, glides, drums in any
// key and scale) come from ../patterns.js.
export { buildPattern, DRUM_NOTES } from '../patterns.js';

function loadPrefs(bpm = 120) {
  const base = { bpm, pattern: 'all', drumChannel: 9, key: 0, scale: 'major', progression: 'pop' };
  try { return { ...base, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { return base; }
}

export function mountKeyboard(container, app, defaults = {}) {
  const state = { octave: defaults.octave ?? 3, velocity: defaults.velocity ?? 100, channel: defaults.channel ?? 0, held: new Map(), range: null };
  const prefs = loadPrefs(defaults.patternBpm);
  const savePrefs = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ } };
  const kbd = h('div.kbd', { id: 'kbd-keys' });
  const chanSel = h('select', { title: 'MIDI channel of the notes', 'aria-label': 'MIDI channel of the notes', onchange: () => { state.channel = Number(chanSel.value); } },
    Array.from({ length: 16 }, (_, i) => h('option', { value: i }, `Ch ${i + 1}`)));
  const vel = h('input.kbd-vel', { type: 'range', title: 'Velocity of the notes', 'aria-label': 'Velocity', min: 1, max: 127, value: state.velocity, oninput: () => { state.velocity = Number(vel.value); velOut.textContent = vel.value; } });
  const velOut = h('span.mono.kbd-velout', String(state.velocity));
  const octOut = h('span.mono.kbd-oct', { title: 'Octave of the computer keys and of the pattern' });
  const low = typeof matchMedia === 'function' ? matchMedia(LOW) : null;
  const collapsed = () => app.collapsed ?? !!low?.matches;
  // what the window's height would give by itself is not kept as a choice: the dock goes on following the height
  const toggle = h('button.icon-btn.kbd-fold', { type: 'button', 'aria-controls': 'kbd-keys', onclick: () => { const to = !collapsed(); app.collapsed = to === !!low?.matches ? null : to; layout(); } }, icon('chevron-down'));

  // ------------------------------------------------------------ test pattern
  const LOOKAHEAD_MS = 150;
  const TICK_MS = 25;
  const player = { playing: false, timer: null, flat: null, beats: 16, pos: 0, anchorTime: 0, anchorBeat: 0, sounding: new Map(), timeouts: new Set(), lastAt: 0 };
  const msPerBeat = () => 60000 / prefs.bpm;

  const playBtn = h('button.icon-btn.kbd-play', {
    type: 'button', title: 'Loop a test pattern on the audition channel, in the selected key and scale: a chord progression, an arpeggio, a bass line, a melody, a band of all three, a scale run, or glides. Glides are overlapping notes: a mono sound with portamento or legato slides between them. Or loop a drum beat on the General MIDI drum notes (drum channel).',
    onclick: () => (player.playing ? stopPattern() : playPattern()),
  }, icon('play'), h('span', 'Pattern'));
  const patSel = h('select', {
    title: 'Which part of the test pattern to loop',
    onchange: () => { prefs.pattern = patSel.value; savePrefs(); showDrumCh(); restart(); },
  }, Object.entries(PATTERNS).map(([k, p]) => h('option', { value: k, selected: k === prefs.pattern }, p.label)));
  // key, scale and chord progression of the tonal patterns
  const restart = () => { if (player.playing) { stopPattern(); playPattern(); } };
  const keySel = h('select', { title: 'Key of the pattern', onchange: () => { prefs.key = Number(keySel.value); savePrefs(); summary(); restart(); } },
    KEYS.map((k, i) => h('option', { value: i, selected: i === prefs.key }, k)));
  const scaleSel = h('select', { title: 'Scale: the melody, runs and the chords built on it', onchange: () => { prefs.scale = scaleSel.value; savePrefs(); summary(); restart(); } },
    Object.entries(SCALES).map(([k, x]) => h('option', { value: k, selected: k === prefs.scale }, x.label)));
  const progSel = h('select', { title: 'Chord progression (scale degrees)', onchange: () => { prefs.progression = progSel.value; savePrefs(); restart(); } },
    Object.entries(PROGRESSIONS).map(([k, x]) => h('option', { value: k, selected: k === prefs.progression }, x.label)));
  // The drum beat plays on its own channel (10 by default), whatever the audition channel is.
  const drumChSel = h('select', {
    title: 'MIDI channel for the drum beat (General MIDI drums are on channel 10)',
    onchange: () => { prefs.drumChannel = Number(drumChSel.value); savePrefs(); player.drumChannel = prefs.drumChannel; },
  }, Array.from({ length: 16 }, (_, i) => h('option', { value: i, selected: i === prefs.drumChannel }, `Drums ch ${i + 1}`)));
  const field = (label, control) => h('label.field', label, control);
  const F = { key: field('Key', keySel), scale: field('Scale', scaleSel), prog: field('Chord progression', progSel), drums: field('Drum channel', drumChSel) };
  // the pattern chosen, in words beside the button
  const patNow = h('span.kbd-now');
  const summary = () => {
    const p = PATTERNS[prefs.pattern] || {};
    patNow.textContent = [p.label, p.atonal ? null : `${KEYS[prefs.key]} ${SCALES[prefs.scale]?.label ?? ''}`.trim(), `${prefs.bpm} BPM`].filter(Boolean).join(', ');
  };
  const showDrumCh = () => {
    F.drums.hidden = !PATTERNS[prefs.pattern]?.drums;
    const atonal = !!PATTERNS[prefs.pattern]?.atonal;
    F.key.hidden = atonal; F.scale.hidden = atonal;
    F.prog.hidden = atonal || ['run', 'glide'].includes(prefs.pattern);
    summary();
  };
  const bpmInp = h('input', {
    type: 'number', min: 30, max: 300, value: prefs.bpm, title: 'Tempo in beats per minute',
    onchange: () => {
      const v = Math.max(30, Math.min(300, Number(bpmInp.value) || 120));
      bpmInp.value = v;
      if (player.playing) {
        // Keep the current position when the tempo changes.
        const now = performance.now();
        player.anchorBeat = player.anchorBeat + (now - player.anchorTime) / msPerBeat();
        player.anchorTime = now;
      }
      prefs.bpm = v; savePrefs(); summary();
    },
  });
  showDrumCh();

  // the panel of the pattern: closed by its button, Escape or a click elsewhere
  const pop = h('div.kbd-pop', { id: 'kbd-pop', role: 'group', 'aria-label': 'Pattern', hidden: true }, field('Pattern', patSel), F.key, F.scale, F.prog, F.drums, field('Tempo (BPM)', bpmInp));
  const popBtn = h('button.icon-btn.kbd-more', { type: 'button', title: 'Pattern, key, scale, chords and tempo', 'aria-label': 'Settings of the pattern', 'aria-expanded': 'false', 'aria-controls': 'kbd-pop', onclick: () => openPop(pop.hidden) }, h('span.menu-caret', { 'aria-hidden': 'true' }));
  const patWrap = h('span.kbd-pat', playBtn, popBtn, pop);
  const outside = (ev) => { if (!patWrap.contains(ev.target)) openPop(false); };
  const esc = (ev) => { if (ev.key !== 'Escape') return; ev.preventDefault(); ev.stopPropagation(); const back = patWrap.contains(document.activeElement); openPop(false); if (back) popBtn.focus?.(); };
  function openPop(on) {
    if (on === !pop.hidden) return;
    pop.hidden = !on;
    popBtn.setAttribute('aria-expanded', String(on));
    const listen = on ? 'addEventListener' : 'removeEventListener';
    document[listen]?.('pointerdown', outside, true);
    document[listen]?.('keydown', esc, true);
    if (on) patSel.focus?.();
  }

  function later(fn, at) {
    const id = setTimeout(() => { player.timeouts.delete(id); fn(); }, Math.max(0, at - performance.now()));
    player.timeouts.add(id);
  }

  function fire(ev, at) {
    const ch = ev.drum ? player.drumChannel : player.channel;
    if (ev.on) {
      const note = Math.max(0, Math.min(127, ev.abs ? ev.n : (state.octave + 1) * 12 + ev.n));
      const velocity = Math.max(1, Math.min(127, Math.round(state.velocity * ev.v)));
      player.sounding.set(ev.id, { note, ch });
      app.client.sendAt([0x90 | ch, note, velocity], at);
      later(() => keys[note]?.classList.add('pat'), at);
    } else {
      const s = player.sounding.get(ev.id);
      if (!s) return;
      player.sounding.delete(ev.id);
      app.client.sendAt([0x80 | s.ch, s.note, 0], at);
      later(() => keys[s.note]?.classList.remove('pat'), at);
    }
    player.lastAt = Math.max(player.lastAt, at);
  }

  function tick() {
    const now = performance.now();
    // Background tabs only run timers about once a second, so look further ahead there.
    const horizon = now + (document.hidden ? 1500 : LOOKAHEAD_MS);
    const { flat } = player;
    for (let guard = 0; guard < 512; guard++) {
      const ev = flat[player.pos % flat.length];
      const cycle = Math.floor(player.pos / flat.length);
      const at = player.anchorTime + (cycle * player.beats + ev.beat - player.anchorBeat) * msPerBeat();
      if (at > horizon) break;
      try { fire(ev, Math.max(at, now)); } catch (err) { stopPattern(); app.error(err, 'Pattern'); return; }
      player.pos++;
    }
  }

  /** Start the pattern; `name` picks one (e.g. 'drums'), `opts.channel` the drum beat's channel. */
  function playPattern(name, opts = {}) {
    if (typeof name === 'string' && PATTERNS[name]) {
      if (player.playing) stopPattern();
      prefs.pattern = name; patSel.value = name;
      if (PATTERNS[name].drums && opts.channel !== undefined) { prefs.drumChannel = opts.channel; drumChSel.value = String(opts.channel); }
      savePrefs(); showDrumCh();
    }
    if (player.playing) return;
    if (!app.connected) { app.error(new Error('Connect a MIDI output first'), 'Pattern'); return; }
    const { events, beats } = buildPattern(prefs.pattern, { key: prefs.key, scale: prefs.scale, progression: prefs.progression });
    Object.assign(player, { flat: events, beats, channel: state.channel, drumChannel: prefs.drumChannel, pos: 0, anchorTime: performance.now() + 60, anchorBeat: 0, lastAt: 0, playing: true });
    playBtn.replaceChildren(icon('stop'), h('span', 'Stop'));
    playBtn.classList.add('playing');
    tick();
    player.timer = setInterval(tick, TICK_MS);
  }

  function stopPattern() {
    if (!player.playing) return;
    player.playing = false;
    clearInterval(player.timer);
    for (const id of player.timeouts) clearTimeout(id);
    player.timeouts.clear();
    const out = app.transport.output;
    try { out?.clear?.(); } catch { /* not supported */ }
    const now = performance.now();
    for (const { note, ch } of player.sounding.values()) {
      try {
        app.client.sendNow([0x80 | ch, note, 0]);
        // A note-on scheduled inside the lookahead window may still be delivered.
        if (player.lastAt > now) app.client.sendAt([0x80 | ch, note, 0], player.lastAt + 2);
      } catch { /* disconnected */ }
    }
    player.sounding.clear();
    for (const k of kbd.querySelectorAll('.pat')) k.classList.remove('pat');
    playBtn.replaceChildren(icon('play'), h('span', 'Pattern'));
    playBtn.classList.remove('playing');
  }

  const octBtn = (d, name) => h('button.icon-btn.kbd-step', { type: 'button', title: d < 0 ? 'One octave lower' : 'One octave higher', 'aria-label': d < 0 ? 'One octave lower' : 'One octave higher', onclick: () => shift(d) }, icon(name));
  const keysHint = 'Computer keys: Z to M and Q to U play notes. S, D, G, H, J and 2, 3, 5, 6, 7 are the black keys.';
  const bar = h('div.kbd-bar',
    h('span.kbd-hint', { title: keysHint }, icon('keyboard', { label: keysHint })),
    h('strong', 'Audition'), chanSel,
    h('span.kbd-word', 'Velocity'), vel, velOut,
    h('span.kbd-word', 'Octave'), octBtn(-1, 'minus'), octOut, octBtn(1, 'plus'),
    patWrap, patNow, h('span.grow'), toggle);
  clear(container).append(bar, kbd);

  /** The keys shown or not, and as many of them as fit (after a change of the size, the octave or the setting). */
  function layout() {
    const off = collapsed();
    container.classList?.toggle('collapsed', off);
    toggle.setAttribute('aria-expanded', String(!off));
    const say = off ? 'Show the keys' : 'Hide the keys';
    toggle.setAttribute('title', say); toggle.setAttribute('aria-label', say);
    if (off || container.hidden) return;
    const [a, z] = keyWindow(kbd.clientWidth, state.octave);
    if (a !== shown[0] || z !== shown[1]) build();
  }

  const keys = [];
  let shown = [];
  function build() {
    clear(kbd);
    keys.length = 0;
    shown = keyWindow(kbd.clientWidth, state.octave);
    const first = WHITES[shown[0]], last = WHITES[shown[1]];
    const whites = WHITES.slice(shown[0], shown[1] + 1);
    const ww = 100 / whites.length;
    const pat = new Set([...player.sounding.values()].map((x) => x.note));
    let wi = 0;
    for (let n = first; n <= last; n++) {
      const black = BLACK.has(n % 12);
      const el = h('div.' + (black ? 'bk' : 'wk'), { title: `${noteName(n)} (${n})`, dataset: { note: n } });
      if (black) { el.style.left = `calc(${wi * ww}% - ${ww * 0.32}%)`; el.style.width = `${ww * 0.64}%`; } else { el.style.left = `${wi * ww}%`; el.style.width = `${ww}%`; wi++; }
      if (state.range && n >= state.range[0] && n <= state.range[1]) el.classList.add('in-range');
      if (n % 12 === 0) el.dataset.c = noteName(n); // (each C has its name)
      if (state.held.has(n)) el.classList.add('on');
      if (pat.has(n)) el.classList.add('pat');
      keys[n] = el;
      kbd.appendChild(el);
    }
    octOut.textContent = `C${state.octave}`;
  }

  function noteOn(n) {
    if (state.held.has(n)) return;
    state.held.set(n, state.channel);
    keys[n]?.classList.add('on');
    app.played?.([0x90 | state.channel, n, state.velocity]); // (a page may wait for a key: a key range)
    try { app.client.noteOn(state.channel, n, state.velocity); } catch { /* not connected */ }
  }
  function noteOff(n) {
    if (!state.held.has(n)) return;
    const ch = state.held.get(n);
    state.held.delete(n);
    keys[n]?.classList.remove('on');
    try { app.client.noteOff(ch, n); } catch { /* not connected */ }
  }
  function shift(d) { state.octave = Math.max(0, Math.min(7, state.octave + d)); octOut.textContent = `C${state.octave}`; layout(); }

  let dragNote = null;
  kbd.addEventListener('pointerdown', (e) => {
    const n = Number(e.target.dataset.note);
    if (!n) return;
    kbd.setPointerCapture(e.pointerId);
    dragNote = n; noteOn(n);
  });
  kbd.addEventListener('pointermove', (e) => {
    if (dragNote === null) return;
    const t = document.elementFromPoint(e.clientX, e.clientY);
    const n = Number(t?.dataset?.note);
    if (n && n !== dragNote) { noteOff(dragNote); dragNote = n; noteOn(n); }
  });
  const end = () => { if (dragNote !== null) { noteOff(dragNote); dragNote = null; } };
  kbd.addEventListener('pointerup', end);
  kbd.addEventListener('pointercancel', end);

  const typing = (e) => e.target.closest('input, textarea, select, [contenteditable]');
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
    if (app.keyboardSettings && app.keyboardSettings().computerKeys === false) return;
    const i = KEYMAP.indexOf(e.key.toLowerCase());
    if (i >= 0) noteOn((state.octave + 1) * 12 + i);
  });
  window.addEventListener('keyup', (e) => {
    const i = KEYMAP.indexOf(e.key.toLowerCase());
    if (i >= 0) noteOff((state.octave + 1) * 12 + i);
  });
  window.addEventListener('pagehide', stopPattern);

  build();
  layout();
  low?.addEventListener?.('change', layout);
  if (typeof ResizeObserver === 'function') new ResizeObserver(layout).observe(container);
  return {
    layout,
    setChannel(ch) { state.channel = ch; chanSel.value = String(ch); },
    highlight(range) { state.range = range; build(); },
    allOff() { stopPattern(); for (const n of [...state.held.keys()]) noteOff(n); },
    playPattern,
    stopPattern,
    /** Play the drum beat on `channel` (0-15); a second call with the same channel stops it. */
    toggleDrums(channel) {
      if (player.playing && prefs.pattern === 'drums' && player.drumChannel === channel) { stopPattern(); return false; }
      playPattern('drums', { channel });
      return true;
    },
    get playing() { return player.playing; },
  };
}
