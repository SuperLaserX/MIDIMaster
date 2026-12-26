// The sample editor: waveform with a selection, edits with undo, tempo, slices. It changes only the sound it holds; saving is
// up to the page.
//
//   const st = editState(sound, name)     sound: { rate, bits, float, channels } (file.js readAudio); kept by the page while it changes
//   sampleEditor(st, { onChange, onParts, stretch }) -> { el, destroy }
//     onChange(): the sound changed (st.edited says whether it differs from the start); onParts([[from, to], ...]): slices wanted as files

import { h, clear, shortNote } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatText, timeText } from './file.js';
import * as E from './edit.js';
import * as P from './player.js';

const KEEP = 512 * 1048576; // bytes of undo steps kept
const BEATS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 128];

export function editState(sound, name) {
  return {
    name, sound: { ...sound }, first: sound.channels, undo: [], redo: [], sel: [0, sound.channels[0].length], view: [0, sound.channels[0].length],
    parts: null, on: new Set(), snap: true, loop: false, norm: 0, gain: -3, fade: 10, curve: 'linear', mono: 'mix', beats: 4, bpm: 120, equal: 8, sens: 50, tools: 'edit',
    get edited() { return this.sound.channels !== this.first; },
  };
}
const size = (st) => { const seen = new Set(); for (const s of st.undo) for (const x of s.channels) seen.add(x.buffer); return [...seen].reduce((n, b) => n + b.byteLength, 0); };
function put(st, channels, what, sel = null) {
  st.undo.push({ channels: st.sound.channels, sel: st.sel, what }); st.redo = [];
  while (st.undo.length > 1 && size(st) > KEEP) st.undo.shift();
  take(st, channels, sel);
}
function take(st, channels, sel) {
  const n = channels[0].length; const old = st.sound.channels[0].length;
  st.sound = { ...st.sound, channels };
  if (n !== old) st.view = [0, n];
  st.sel = sel ?? (n === old ? st.sel : [0, n]); st.parts = null; st.on.clear();
}
export function step(st, back = true) {
  const s = (back ? st.undo : st.redo).pop(); if (!s) return null;
  (back ? st.redo : st.undo).push({ channels: st.sound.channels, sel: st.sel, what: s.what }); take(st, s.channels, s.sel); return s.what;
}
/** One edit by name, as the buttons make it (also for tests). Returns false when there is nothing to do. */
export function apply(st, what) {
  const ch = st.sound.channels; const n = ch[0].length; const rate = st.sound.rate; const [a, b] = st.sel; const all = a === 0 && b === n;
  const cutting = { keep: () => !all && b > a && put(st, E.crop(ch, a, b), 'Keep the selection'), delete: () => !all && b > a && put(st, E.cut(ch, a, b), 'Delete the selection') };
  const run = {
    ...cutting,
    silence: () => { const [x, y] = E.soundRange(ch); return (x > 0 || y < n) && put(st, E.crop(ch, x, y), 'Trim silence'); },
    normalize: () => put(st, E.normalize(ch, st.norm, a, b), 'Normalize', st.sel),
    gain: () => put(st, E.gain(ch, st.gain, a, b), 'Gain', st.sel),
    fadein: () => put(st, E.fade(ch, Math.round((st.fade * rate) / 1000), 'in', st.curve), 'Fade in', st.sel),
    fadeout: () => put(st, E.fade(ch, Math.round((st.fade * rate) / 1000), 'out', st.curve), 'Fade out', st.sel),
    reverse: () => put(st, E.reverse(ch, a, b), 'Reverse', st.sel),
    mono: () => ch.length > 1 && put(st, E.mono(ch, st.mono), 'Mono', st.sel),
    length: () => { const want = E.framesOf(st.beats, st.bpm, rate); return want > 0 && a + want <= n && want !== n && put(st, E.crop(ch, a, a + want), 'Trim to the tempo'); },
  }[what];
  return run() !== false;
}

export function sampleEditor(st, { onChange = () => {}, onParts = null } = {}) {
  const key = {}; let frame = 0; let alive = true;
  const canvas = h('canvas.smp-wave', { tabindex: 0, 'aria-label': 'Waveform. Drag to select; Start and End hold the exact places.' });
  const info = h('span.small'); const controls = h('div.col');
  const n = () => st.sound.channels[0].length;
  const limit = (x) => Math.max(0, Math.min(n(), Math.round(x) || 0));
  const near = (x) => (st.snap ? E.zeroCrossing(st.sound.channels, x, 0, Math.round(st.sound.rate / 50)) : x);
  const select = (a, b) => { st.sel = [Math.min(a, b), Math.max(a, b)]; render(); };

  // ------------------------------------------------------------ waveform
  function draw() {
    const g = canvas.getContext?.('2d'); if (!g) return;
    const css = getComputedStyle(canvas); const color = (v) => css.getPropertyValue(v).trim() || css.color;
    const dpr = globalThis.devicePixelRatio || 1; const w = Math.max(50, Math.round(canvas.clientWidth * dpr)); const hh = Math.max(50, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w) canvas.width = w; if (canvas.height !== hh) canvas.height = hh;
    const [va, vb] = st.view; const x = (f) => ((f - va) / (vb - va)) * w;
    g.clearRect(0, 0, w, hh);
    const [a, b] = st.sel; g.fillStyle = color('--accent'); g.globalAlpha = 0.16; g.fillRect(x(a), 0, Math.max(1, x(b) - x(a)), hh); g.globalAlpha = 1;
    const ch = st.sound.channels; const each = hh / ch.length;
    ch.forEach((d, c) => {
      const mid = each * (c + 0.5); const amp = each * 0.47;
      g.fillStyle = color('--line-strong'); g.fillRect(0, mid, w, 1);
      if (cache.channels !== ch || cache.va !== va || cache.vb !== vb || cache.w !== w) Object.assign(cache, { channels: ch, va, vb, w, cols: ch.map((q) => E.columns(q, va, vb, w)) });
      const { min, max } = cache.cols[c]; g.fillStyle = color('--accent');
      for (let i = 0; i < w; i++) { const y = mid - Math.min(1, max[i]) * amp; g.fillRect(i, y, 1, Math.max(1, mid - Math.max(-1, min[i]) * amp - y)); }
    });
    if (st.parts) {
      g.font = `${11 * dpr}px sans-serif`; let last = -100;
      st.parts.forEach((p, i) => { if (i === st.parts.length - 1 || p < va || p > vb) return; const px = x(p); g.fillStyle = color('--warn'); if (i) g.fillRect(px, 0, Math.max(1, dpr), hh); if (px - last > 20 * dpr) { g.fillText(String(i + 1), px + 3 * dpr, 12 * dpr); last = px; } });
    }
    const at = P.playing(key) ? P.position() : null;
    if (at !== null) { g.fillStyle = color('--text'); g.fillRect(x(at), 0, Math.max(1, 2 * dpr), hh); }
  }
  const cache = {};
  const follow = () => { globalThis.cancelAnimationFrame?.(frame); draw(); if (alive && P.playing(key)) frame = requestAnimationFrame(follow); };
  const frameAt = (ev) => { const r = canvas.getBoundingClientRect(); return limit(st.view[0] + ((ev.clientX - r.left) / r.width) * (st.view[1] - st.view[0])); };
  canvas.addEventListener('pointerdown', (ev) => {
    canvas.setPointerCapture?.(ev.pointerId);
    const from = ev.shiftKey ? (Math.abs(frameAt(ev) - st.sel[0]) < Math.abs(frameAt(ev) - st.sel[1]) ? st.sel[1] : st.sel[0]) : frameAt(ev);
    const move = (e) => { st.sel = [Math.min(from, frameAt(e)), Math.max(from, frameAt(e))]; draw(); say(); };
    const up = (e) => {
      canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up);
      move(e); const wide = st.sel[1] - st.sel[0] > (st.view[1] - st.view[0]) / 300;
      if (wide) { const s = st.sel.map(near); select(...s[0] < s[1] ? s : st.sel); } else select(0, n()); // a click selects everything
    };
    canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  });
  const zoom = (k) => { const [a, b] = st.view; const mid = k < 1 && st.sel[1] - st.sel[0] < n() ? (st.sel[0] + st.sel[1]) / 2 : (a + b) / 2; const w = Math.max(64, Math.min(n(), (b - a) * k)); const from = Math.max(0, Math.min(n() - w, mid - w / 2)); st.view = [Math.floor(from), Math.min(n(), Math.ceil(from + w))]; render(); };

  // ------------------------------------------------------------ controls
  const play = async (from, to) => { if (P.playing(key)) { P.stop(); return; } await P.play(st.sound, { from, to, loop: st.loop, key, onEnd: () => { if (alive) render(); } }); render(); follow(); };
  const act = (what) => () => { P.stop(); if (apply(st, what)) onChange(); render(); };
  const button = (label, what, title, off = false) => h('button.btn.small', { onclick: act(what), title, disabled: off }, label);
  const number = (k, label, { min, max, step: s = 1, unit = '' }) => h('label.field', label, h('span.row', h('input', { type: 'number', min, max, step: s, value: String(st[k]), onchange: (ev) => { const v = Number(ev.target.value); st[k] = Math.max(min, Math.min(max, Number.isFinite(v) ? v : st[k])); render(); } }), unit ? h('span.small.muted', unit) : null));
  const choice = (k, label, options) => h('label.field', label, h('select', { onchange: (ev) => { st[k] = typeof st[k] === 'number' ? Number(ev.target.value) : ev.target.value; render(); } }, options.map(([v, t]) => h('option', { value: String(v), selected: v === st[k] }, t))));

  function say() {
    const [a, b] = st.sel; const r = st.sound.rate; const p = E.peak(st.sound.channels, a, b);
    info.textContent = `Selected ${timeText((b - a) / r)} (${b - a} samples), peak ${p ? `${E.toDb(p).toFixed(1)} dB` : 'silent'}`;
  }
  const place = (i, label) => {
    const go = (dir) => () => { const s = [...st.sel]; s[i] = E.zeroCrossing(st.sound.channels, s[i], dir, st.sound.rate); if (s[0] < s[1]) { st.sel = s; render(); } };
    return h('div.field', h('label', { for: `smp-${label}` }, label), h('span.row.smp-place', h('input', { id: `smp-${label}`, type: 'number', min: 0, max: n(), value: String(st.sel[i]), title: 'In samples, exactly as typed', onchange: (ev) => { const s = [...st.sel]; s[i] = limit(Number(ev.target.value)); select(...s); } }),
      h('button.btn.small', { title: 'To the zero crossing before', 'aria-label': `${label}: to the zero crossing before`, onclick: go(-1) }, '‹'), h('button.btn.small', { title: 'To the next zero crossing', 'aria-label': `${label}: to the next zero crossing`, onclick: go(1) }, '›')));
  };
  function partsBox() {
    if (!st.parts) return null;
    const list = st.parts.slice(0, -1).map((a, i) => [a, st.parts[i + 1]]); const chosen = list.filter((_, i) => st.on.has(i)); const r = st.sound.rate;
    const redo = (parts) => { st.parts = parts; st.on = new Set(parts.slice(1).map((_, i) => i)); render(); };
    return h('div.col',
      h('div.row', h('b', `${list.length} part${list.length === 1 ? '' : 's'}`),
        onParts ? h('button.btn.small.primary', { disabled: !chosen.length, title: 'Each ticked part becomes a file in the copy list, where names and format can still be changed', onclick: () => onParts(chosen) }, `Make ${chosen.length} file${chosen.length === 1 ? '' : 's'}`) : null,
        h('button.btn.small', { onclick: () => { const on = chosen.length < list.length; st.on = new Set(on ? list.map((_, i) => i) : []); render(); } }, chosen.length < list.length ? 'Tick all' : 'Tick none'),
        h('button.btn.small', { title: 'A border where the selection starts', disabled: st.parts.includes(st.sel[0]), onclick: () => redo([...st.parts, st.sel[0]].sort((x, y) => x - y)) }, 'Border at Start'),
        h('button.btn.small', { onclick: () => { st.parts = null; render(); } }, 'Remove the borders')),
      h('div.table-wrap.smp-parts', h('table.list.small', h('tbody', list.map(([a, b], i) => h('tr',
        h('td', h('input', { type: 'checkbox', checked: st.on.has(i), 'aria-label': `Tick part ${i + 1}`, onchange: (ev) => { if (ev.target.checked) st.on.add(i); else st.on.delete(i); render(); } })),
        h('td', h('button.btn.small', { 'aria-label': `Play part ${i + 1}`, onclick: () => { P.stop(); play(a, b); } }, icon('play'))), h('td.mono', String(i + 1)), h('td.mono', timeText(a / r)), h('td.mono', `${timeText((b - a) / r)} long`),
        h('td', i ? h('button.btn.small', { title: 'Remove the border before this part', onclick: () => redo(st.parts.filter((_, k) => k !== i)) }, 'Join to the one before') : null)))))));
  }

  function render() {
    if (!alive) return;
    const ch = st.sound.channels; const N = n(); const r = st.sound.rate; const [a, b] = st.sel; const all = a === 0 && b === N; const on = P.playing(key);
    const top = controls.querySelectorAll?.('.smp-parts')[0]?.scrollTop ?? 0;
    say();
    const want = E.framesOf(st.beats, st.bpm, r); const zoomed = st.view[1] - st.view[0] < N;
    const tab = (k, label) => h(`button.btn.small${st.tools === k ? '.primary' : ''}`, { 'aria-pressed': String(st.tools === k), onclick: () => { st.tools = k; render(); } }, label);
    clear(controls).append(
      zoomed ? h('input.smp-scroll', { type: 'range', min: 0, max: N - (st.view[1] - st.view[0]), value: String(st.view[0]), 'aria-label': 'Place shown', oninput: (ev) => { const w = st.view[1] - st.view[0]; const f = Number(ev.target.value); st.view = [f, f + w]; draw(); } }) : null,
      h('div.row',
        h('button.btn.small.primary', { onclick: () => play(a, b) }, on ? 'Stop' : all ? 'Play' : 'Play the selection'),
        h('label.row.small', h('input', { type: 'checkbox', checked: st.loop, onchange: (ev) => { st.loop = ev.target.checked; if (P.playing(key)) { P.stop(); play(a, b); } } }), 'Loop'),
        h('button.btn.small', { onclick: () => zoom(0.5) }, 'Zoom in'), h('button.btn.small', { disabled: !zoomed, onclick: () => zoom(2) }, 'Zoom out'),
        h('button.btn.small', { disabled: all, onclick: () => { st.view = [a, Math.max(a + 64, b)]; render(); } }, 'Show the selection'), h('button.btn.small', { disabled: !zoomed, onclick: () => { st.view = [0, N]; render(); } }, 'Show all'),
        h('span.grow'),
        h('button.btn.small', { disabled: !st.undo.length, title: st.undo.at(-1)?.what ?? null, onclick: () => { P.stop(); step(st, true); onChange(); render(); } }, 'Undo'),
        h('button.btn.small', { disabled: !st.redo.length, title: st.redo.at(-1)?.what ?? null, onclick: () => { P.stop(); step(st, false); onChange(); render(); } }, 'Redo')),
      h('div.row.smp-fields', place(0, 'Start'), place(1, 'End'), h('label.row.small', { title: 'Cuts at a zero crossing do not click' }, h('input', { type: 'checkbox', checked: st.snap, onchange: (ev) => { st.snap = ev.target.checked; } }), 'Dragging snaps to zero crossings'),
        h('button.btn.small', { disabled: all, onclick: () => select(0, N) }, 'Select all'), info),
      h('div.row', tab('edit', 'Edit'), tab('tempo', 'Tempo'), tab('slice', 'Slice')),
      st.tools === 'edit' ? h('div.col',
        h('div.row', button('Keep the selection', 'keep', 'Everything outside it goes', all), button('Delete the selection', 'delete', 'The rest is joined', all), button('Trim silence', 'silence', 'Both ends, below -60 dB'), button('Reverse', 'reverse', all ? 'The whole sample' : 'The selection'),
          ch.length > 1 ? h('span.row', h('select', { 'aria-label': 'Mono from', onchange: (ev) => { st.mono = ev.target.value; } }, [['mix', 'Both sides mixed'], ['left', 'Left side'], ['right', 'Right side']].map(([v, t]) => h('option', { value: v, selected: v === st.mono }, t))), button('Make mono', 'mono', 'One channel')) : null),
        h('div.row.smp-fields', number('norm', 'Loudest point', { min: -30, max: 0, step: 0.1, unit: 'dB' }), button('Normalize', 'normalize', all ? 'The whole sample' : 'The selection'),
          number('gain', 'Gain', { min: -60, max: 60, step: 0.1, unit: 'dB' }), button('Apply', 'gain', all ? 'The whole sample' : 'The selection'),
          number('fade', 'Fade', { min: 0, max: Math.max(1, Math.floor((N * 1000) / r)), unit: 'ms' }), choice('curve', 'Curve', [['linear', 'Straight'], ['smooth', 'Round']]), button('Fade in', 'fadein', 'At the start of the sample'), button('Fade out', 'fadeout', 'At the end of the sample')))
        : st.tools === 'tempo' ? h('div.col',
          h('div.row.smp-fields', choice('beats', 'Beats', BEATS.map((x) => [x, String(x)])), h('span.small', all ? 'The sample' : 'The selection', ` holds ${st.beats} beat${st.beats === 1 ? '' : 's'} at `, h('b', `${E.tempoOf(b - a, r, st.beats).toFixed(2)} BPM`)),
            h('button.btn.small', { title: 'Into the tempo field', onclick: () => { st.bpm = Math.round(E.tempoOf(b - a, r, st.beats) * 100) / 100; render(); } }, 'Take over')),
          h('div.row.smp-fields', number('bpm', 'Tempo', { min: 10, max: 400, step: 0.01, unit: 'BPM' }), button(`Trim to ${st.beats} beats`, 'length', 'From the start of the selection', a + want > N || want === N), h('span.small.muted', a + want > N ? `Too short: ${st.beats} beats at ${st.bpm} BPM last ${timeText(want / r)}` : `${timeText(want / r)} from Start`)),
          shortNote('The sound is cut to an exact length, not stretched.'))
          : h('div.col',
            h('div.row.smp-fields', number('equal', 'Equal parts', { min: 2, max: 128 }), h('button.btn.small', { onclick: () => { st.parts = E.equalParts(N, st.equal); st.on = new Set(Array.from({ length: st.equal }, (_, i) => i)); render(); } }, 'Cut equally'),
              number('sens', 'Sensitivity', { min: 1, max: 100 }), h('button.btn.small', { title: 'A border at each hit; a higher sensitivity finds softer ones', onclick: () => { st.parts = E.hits(ch, r, { sensitivity: st.sens }); st.on = new Set(st.parts.slice(1).map((_, i) => i)); render(); } }, 'Cut at the hits')),
            partsBox()));
    const box = controls.querySelectorAll?.('.smp-parts')[0]; if (box && top) box.scrollTop = top;
    draw();
  }
  const head = h('div.small.muted', formatText(st.sound));
  const el = h('div.col.smp-editor', canvas, controls);
  const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(() => draw()) : null;
  watch?.observe(canvas);
  render();
  return { el, head, render, destroy() { alive = false; globalThis.cancelAnimationFrame?.(frame); watch?.disconnect(); if (P.playing(key)) P.stop(); } };
}
