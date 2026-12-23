// The TG33 Vector page (the user, 2026-12-07: "implement all 6, and see which one is best"; changes sent as they are
// made; recording and the play preview wanted; the A/B/C/D mix shown): one page, six ways to see and edit a vector
// (data: yamaha-tg33-vector-data.js):
//   1. the joystick: the path of the steps on the square (A top, B bottom, C right, D left), points dragged, a line
//      clicked to add a step there, a double click to add one at the end; a Rpt vector draws its way back to step 1
//   2. the timeline: X and Y over time and the four meters under them; a step's marker dragged sideways changes its
//      time, its X / Y dots dragged up and down
//   3. the step table: every value as the TG33 shows it, rows added (a copy) and removed
//   4. play: a note on the TG33 (it plays its own vector) while a cursor runs along the path and the timeline
//   5. record: a movement drawn with the mouse, or made with two controllers (two CCs learned from a MIDI input),
//      sampled once per time unit and thinned to 50 steps
//   6. tools: shapes to start from, reverse, mirror, rotate, shrink / grow, even or change the times, copy the vector
// Every change goes to the TG33 at once: a few steps as parameter changes, more (a tool, a recording) as the voice.
// The voice list (the user, 2026-12-07: "add a dropdown to select the patch we're editing, and also load its
// Vectors"): an internal voice goes into the editor and the TG33's edit buffer (the voice slots of yamaha-tg33.js);
// a preset is chosen on the TG33, then read from its edit buffer.
// Drags listen on the window: the drawings are made again on every change, which would end a pointer capture.

import { h, clear, svg, toast } from '../../core/ui/dom.js';
import { readParam } from '../../core/model/memmap.js';
import { sendOut, objectApi, loadObject, readBankNames, bankNames } from '../generic/objects.js';
import { voiceSlot } from './yamaha-tg33.js';
import { KINDS, readVector, vectorWrites, mixAt, timing, positionAt, tools, SHAPES, stepsFromRecording, maxSteps, RANGE, MAX_TIME } from './yamaha-tg33-vector-data.js';

const ELEMENTS = ['A', 'B', 'C', 'D'];
const COLORS = { A: '#e0a030', B: '#40a0e0', C: '#60c060', D: '#d060a0' };
const PAD = 300; // the joystick square, px
const MARGIN = 24;
const sx = (x) => ((x + RANGE) / (2 * RANGE)) * PAD;
const sy = (y) => ((RANGE - y) / (2 * RANGE)) * PAD; // +Y (A) at the top
const signed = (v) => (v < 0 ? `${v}` : `+${v}`);
const W = 900; // the timeline
const LANE = 60;
const GAP = 14;
const TIME_H = 3 * (LANE + GAP);
const TOOLS = [['reverse', 'Reverse'], ['mirrorX', 'Mirror left / right'], ['mirrorY', 'Mirror top / bottom'], ['rotate', 'Rotate a quarter turn'],
  ['shrink', 'Shrink toward the centre'], ['grow', 'Grow toward the edges'], ['evenTimes', 'Even out the times'], ['slower', 'Twice as slow'], ['faster', 'Twice as fast']];

/** Follow a drag on the window until the button is released: move(event), then end(event). */
function dragWith(e, move, end) {
  e.preventDefault();
  const up = (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    end?.(ev);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

/** The unit the page is for: the TG33; a relative gives its own (yamaha-sy35.js). `memory(g)`: its voices are read already;
 *  `whole`: it has no parameter changes, so every change goes as the voice. */
const TG33 = {
  name: 'TG33', kinds: KINDS, readVector, vectorWrites, bank: 0, slot: (i) => voiceSlot(0, i), memory: (g) => g.tg33Voices, seconds: 15, whole: false,
  preset: { title: 'For a preset voice: choose it on the TG33, then read it here', label: 'Read its edit buffer (a preset chosen on the TG33)' },
};

export function vectorView(root, g, _params, U = TG33) {
  const obj = g.def.objects.find((o) => o.key === 'voice');
  const st = { kind: 'level', sel: 0, play: null, rec: null, drag: false, quiet: false, ccPos: { x: 0, y: 0 }, slot: null, loading: false };
  const els = {}; // live parts of the page: pad (the joystick drawing), table, padCursor, trail, timeCursor
  // the voice as the other pages see it (its defaults until it is read)
  const data = () => g.objectData.voice || (g.objectData.voice = obj.init());
  const vec = () => U.readVector(data(), st.kind);

  // ---------------------------------------------------------------- writing (sent at once)
  const paramAt = new Map(obj.params.filter((p) => !p.shift).map((p) => [p.offset, p]));
  /** Put byte writes into the voice: a few as parameter changes, more as the whole voice. `light`: during a drag. */
  function commit(writes, light = false) {
    if (writes.length && writes.length <= 12 && !U.whole) {
      for (const [o, v] of writes) {
        const p = paramAt.get(o);
        if (p) g.setParam(obj, p, p.bits ? v & ((1 << p.bits) - 1) : v);
        else data()[o] = v;
      }
    } else if (writes.length) {
      const d = Uint8Array.from(data());
      for (const [o, v] of writes) d[o] = v;
      st.quiet = true;
      g.setObjectData('voice', d);
      st.quiet = false;
      if (g.connected) sendOut(g, [obj.sendAll.build(d, g.ctx)], 'voice:whole');
    }
    render(!light);
  }
  const apply = (v) => commit(U.vectorWrites(data(), st.kind, v.steps, v.loop));
  const full = (v) => v.steps.length >= maxSteps(v.loop);
  const tooMany = (v) => toast(`A vector holds ${maxSteps(v.loop)} steps${v.loop ? ' when it loops' : ''}.`, 'warn');

  // ---------------------------------------------------------------- the page
  const head = h('div.row.tg-vec-head');
  const padBox = h('div.tg-vec-pad');
  const meters = h('div.tg-vec-meters');
  const tableBox = h('div.tg-vec-table');
  const timeBox = h('div.tg-vec-time');
  const status = h('div.small.muted.tg-vec-status');
  root.append(
    h('h1', 'Vector'),
    h('div.sub', 'The joystick movements of the voice: the level vector mixes the four elements, the detune vector detunes them. Every change is sent to the ' + U.name + ' at once.'),
    head,
    status,
    h('div.tg-vec-main', h('div.col', padBox, meters), tableBox),
    timeBox,
  );

  // ---------------------------------------------------------------- the voice being edited
  function voicePicker() {
    const names = bankNames(g, obj, U.bank);
    const known = names.get(63) != null;
    const current = obj.name(data()).trim() || '(no name)';
    const sel = h('select.tg-vec-voice', {
      title: `The voice to edit: an internal voice is loaded into the editor and the ${U.name}'s edit buffer`,
      disabled: st.loading,
      onchange: () => { const k = sel.value; sel.value = 'edit'; pickVoice(k); },
    },
    h('option', { value: 'edit', selected: true }, st.loading ? 'Loading...' : `${st.slot != null ? `${U.slot(st.slot)} ` : ''}${current}`),
    h('optgroup', { label: known ? 'Internal voices' : 'Internal voices (names not read yet)' },
      Array.from({ length: 64 }, (_, i) => h('option', { value: String(i) }, `${U.slot(i)}${names.get(i) ? ` ${names.get(i).trim()}` : ''}`))),
    h('optgroup', { label: `From the ${U.name}` },
      h('option', { value: 'read', title: U.preset.title }, U.preset.label),
      known ? null : h('option', { value: 'names' }, `Read the voice names (about ${U.seconds} s)`)));
    return sel;
  }
  async function pickVoice(k) {
    if (k === 'edit' || st.loading) return;
    if (st.play) stopPlay();
    if (st.rec) stopRecord();
    st.loading = true;
    toolbar();
    try {
      if (k === 'names') {
        g.setBusy(1, 'Reading the 64 voices');
        await readBankNames(g, obj, U.bank, { shouldStop: () => !g.connected });
      } else if (k === 'read') {
        g.setBusy(1, 'Reading the edit buffer');
        st.slot = null;
        await loadObject(g, obj);
      } else {
        const i = Number(k);
        g.setBusy(1, U.memory(g) ? `Loading ${U.slot(i)}` : `Reading the 64 voices (about ${U.seconds} s)`);
        const d = await obj.slots.fetch(objectApi(g, obj), U.bank, i);
        g.setSlotName(obj.key, U.bank, i, obj.name(d));
        st.sel = 0;
        st.picking = true;
        g.setObjectData(obj.key, d);
        st.picking = false;
        st.slot = i;
      }
    } catch (err) { g.error(err, 'Voice'); } finally { st.loading = false; g.setBusy(0); render(); }
  }

  function toolbar() {
    const v = vec();
    const kindSel = h('select', { onchange: () => { st.kind = kindSel.value; st.sel = 0; render(); } },
      Object.entries(U.kinds).map(([k, x]) => h('option', { value: k, selected: k === st.kind }, `${x.label} vector`)));
    const rateP = obj.params.find((p) => p.offset === U.kinds[st.kind].rate);
    const rate = h('select', { title: 'Vector Rate: the time unit of the steps', onchange: () => { g.setParam(obj, rateP, Number(rate.value)); render(); } },
      rateP.options.map(([val, t]) => h('option', { value: val, selected: val === readParam(data(), rateP) }, t)));
    const ending = h('select', {
      title: 'After the last step: stay there (End) or start again from step 1 (Rpt). A looping vector holds 49 steps.',
      onchange: () => {
        const loop = ending.value === 'rpt';
        if (loop && v.steps.length > maxSteps(true)) toast('A looping vector holds 49 steps: the last step was removed.', 'warn');
        apply({ ...v, loop });
      },
    }, h('option', { value: 'end', selected: !v.loop }, 'End: stays'), h('option', { value: 'rpt', selected: v.loop }, 'Rpt: loops'));
    const toolSel = h('select', { title: 'Shapes to start from and changes to the whole vector', onchange: () => { const k = toolSel.value; toolSel.value = ''; runTool(k); } },
      h('option', { value: '' }, 'Tools...'),
      h('optgroup', { label: 'Start from' }, SHAPES.map((s) => h('option', { value: `shape:${s.key}` }, s.label))),
      h('optgroup', { label: 'Change' }, TOOLS.map(([k, l]) => h('option', { value: k }, l))),
      h('optgroup', { label: 'Copy' }, h('option', { value: 'copy' }, `Copy to the ${st.kind === 'level' ? 'detune' : 'level'} vector`)));
    const playBtn = h('button.btn', { onclick: () => (st.play ? stopPlay() : startPlay()), title: `Play a note on the ${U.name} (it plays its own vector) and follow the vector here` }, st.play ? 'Stop' : 'Play');
    const recSel = h('select', { title: 'Record a movement: sampled once per time unit and made into steps', onchange: () => { const k = recSel.value; recSel.value = ''; armRecord(k); } },
      h('option', { value: '' }, st.rec ? 'Recording...' : 'Record...'),
      st.rec ? h('option', { value: 'stop' }, 'Stop recording') : [
        h('option', { value: 'mouse' }, 'With the mouse (draw on the joystick)'),
        h('option', { value: 'cc' }, 'From two controllers (MIDI input)'),
      ]);
    clear(head).append(h('label.tg-vec-rate', 'Voice ', voicePicker()), kindSel, h('label.tg-vec-rate', 'Rate ', rate), ending,
      h('span.small.muted', `${v.steps.length} of ${maxSteps(v.loop)} steps, ${(timing(v).total / 1000).toFixed(2)} s`),
      h('span.grow'), playBtn, recSel, toolSel);
  }

  function runTool(key) {
    if (!key) return;
    const v = vec();
    if (key === 'copy') {
      const other = st.kind === 'level' ? 'detune' : 'level';
      commit(U.vectorWrites(data(), other, v.steps, v.loop));
      toast(`Copied to the ${other} vector.`, 'good');
      return;
    }
    if (key.startsWith('shape:')) { st.sel = 0; apply(SHAPES.find((s) => s.key === key.slice(6)).vec()); return; }
    apply(tools[key](v));
  }

  // ---------------------------------------------------------------- 1. the joystick
  /** The joystick position under the pointer (from the drawing now on the page). */
  function padPos(e) {
    const r = els.pad.getBoundingClientRect();
    const scale = (PAD + 2 * MARGIN) / r.width;
    const px = (e.clientX - r.left) * scale - MARGIN, py = (e.clientY - r.top) * scale - MARGIN;
    const c = (v) => Math.max(-RANGE, Math.min(RANGE, Math.round(v)));
    return { x: c((px / PAD) * 2 * RANGE - RANGE), y: c(RANGE - (py / PAD) * 2 * RANGE) };
  }

  function drawPad() {
    const v = vec();
    const pts = v.steps.map((s) => [sx(s.x), sy(s.y)]);
    const el = svg('svg', { viewBox: `${-MARGIN} ${-MARGIN} ${PAD + 2 * MARGIN} ${PAD + 2 * MARGIN}`, class: `tg-pad${st.rec ? ' rec' : ''}` });
    el.append(
      svg('rect', { x: 0, y: 0, width: PAD, height: PAD, class: 'tg-pad-bg' }),
      svg('line', { x1: PAD / 2, y1: 0, x2: PAD / 2, y2: PAD, class: 'tg-pad-axis' }),
      svg('line', { x1: 0, y1: PAD / 2, x2: PAD, y2: PAD / 2, class: 'tg-pad-axis' }),
      ...[['A', PAD / 2, -8], ['B', PAD / 2, PAD + 18], ['C', PAD + 14, PAD / 2 + 5], ['D', -14, PAD / 2 + 5]].map(([t, x, y]) => {
        const e = svg('text', { x, y, class: 'tg-pad-label', 'text-anchor': 'middle', fill: COLORS[t] });
        e.textContent = t;
        return e;
      }),
    );
    // the path (a line clicked adds a step there), then the way back of a Rpt vector
    pts.slice(1).forEach(([x, y], i) => {
      const seg = svg('line', { x1: pts[i][0], y1: pts[i][1], x2: x, y2: y, class: 'tg-pad-path' });
      seg.addEventListener('click', (e) => { if (st.rec) return; e.stopPropagation(); insertBetween(i); });
      seg.append(svg('title', {}, document.createTextNode('Click to add a step here')));
      el.append(seg);
    });
    if (v.loop && pts.length > 1) el.append(svg('line', { x1: pts[pts.length - 1][0], y1: pts[pts.length - 1][1], x2: pts[0][0], y2: pts[0][1], class: 'tg-pad-loop' }));
    pts.forEach(([x, y], i) => {
      const dot = svg('circle', { cx: x, cy: y, r: i === st.sel ? 7 : 5, class: `tg-pad-step${i === st.sel ? ' sel' : ''}${i === 0 ? ' first' : ''}` });
      dot.append(svg('title', {}, document.createTextNode(`Step ${i + 1}: drag to move it`)));
      dot.addEventListener('pointerdown', (e) => {
        if (st.rec) return; // the pad records
        e.stopPropagation();
        st.sel = i;
        st.drag = true;
        render(false);
        dragWith(e, (ev) => {
          const p = padPos(ev);
          const now = vec();
          const s = now.steps[i];
          if (!s || (s.x === p.x && s.y === p.y)) return;
          commit(U.vectorWrites(data(), st.kind, now.steps.map((x, k) => (k === i ? { ...x, ...p } : x)), now.loop), true);
        }, () => { st.drag = false; render(); });
      });
      const n = svg('text', { x: x + 8, y: y - 6, class: 'tg-pad-num' });
      n.textContent = String(i + 1);
      el.append(dot, n);
    });
    els.trail = svg('polyline', { points: '', class: 'tg-pad-trail' });
    els.padCursor = svg('circle', { cx: -100, cy: -100, r: 6, class: 'tg-pad-cursor' });
    el.append(els.trail, els.padCursor);
    el.addEventListener('pointerdown', (e) => {
      if (st.rec?.mode !== 'mouse' || st.rec.down) return;
      st.rec.down = true;
      st.rec.cur = padPos(e);
      startSampling();
      dragWith(e, (ev) => { if (st.rec) st.rec.cur = padPos(ev); }, () => stopRecord());
    });
    el.addEventListener('dblclick', (e) => {
      if (st.rec) return;
      const v2 = vec();
      if (full(v2)) { tooMany(v2); return; }
      const steps = v2.steps.map((s) => ({ ...s }));
      steps[steps.length - 1].time = 9;
      steps.push({ ...padPos(e), time: 0 });
      st.sel = steps.length - 1;
      apply({ ...v2, steps });
    });
    els.pad = el;
    clear(padBox).append(el);
    moveCursors();
    drawTrail();
  }

  function insertBetween(i) {
    const v = vec();
    if (full(v)) { tooMany(v); return; }
    const a = v.steps[i], b = v.steps[i + 1];
    const steps = v.steps.map((s) => ({ ...s }));
    // the move from a to b is split in two: the times add up to the old one
    const half = Math.max(0, Math.floor((a.time + 1) / 2) - 1);
    steps[i].time = half;
    steps.splice(i + 1, 0, { x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2), time: Math.max(0, a.time - half - 1) });
    st.sel = i + 1;
    apply({ ...v, steps });
  }

  // ---------------------------------------------------------------- the meters (what the TG33's vector page shows)
  function drawMeters() {
    const v = vec();
    const at = st.play?.pos || st.rec?.cur || v.steps[st.sel] || v.steps[0];
    const m = mixAt(at.x, at.y);
    const where = st.play ? 'Now' : st.rec?.cur ? 'Recording' : `Step ${st.sel + 1}`;
    clear(meters).append(
      h('div.small.muted', `${where} (X ${signed(Math.round(at.x))}, Y ${signed(Math.round(at.y))})`, st.kind === 'detune' ? ': how far each element is detuned' : ': the level of each element'),
      h('div.row.tg-meter-row', ELEMENTS.map((e) => h('div.tg-meter', { title: `${e}: ${m[e]} of 7 (the ${U.name}'s own meter)` },
        h('div.tg-meter-bar', h('div', { style: { height: `${(m[e] / 7) * 100}%`, background: COLORS[e] } })), h('div.small', e)))));
  }

  // ---------------------------------------------------------------- 3. the step table
  function drawTable() {
    const v = vec();
    const n = v.steps.length;
    const edit = (i, field, value) => apply({ ...vec(), steps: vec().steps.map((s, k) => (k === i ? { ...s, [field]: value } : s)) });
    const num = (i, field, min, max, value, title) => {
      const inp = h('input', { type: 'number', min, max, step: 1, value, title, class: 'tg-xy', onclick: (e) => e.stopPropagation(),
        onchange: () => {
          const x = Math.max(min, Math.min(max, Math.round(Number(inp.value) || 0)));
          inp.value = x;
          edit(i, field, field === 'time' ? x - 1 : x);
        } });
      return inp;
    };
    const rows = v.steps.map((s, i) => {
      const last = i === n - 1;
      const m = mixAt(s.x, s.y);
      return h(`tr${i === st.sel ? '.sel' : ''}`, { onclick: () => { st.sel = i; render(); } },
        h('td', String(i + 1)),
        h('td', last ? h('span.small', { title: v.loop ? 'Rpt: start again from step 1' : 'End: the vector stays here' }, v.loop ? 'Rpt' : 'End')
          : num(i, 'time', 1, MAX_TIME + 1, s.time + 1, 'Time to the next step: 1-254 units of the Vector Rate')),
        h('td', num(i, 'x', -RANGE, RANGE, s.x, 'X: -31 (D) to +31 (C)')),
        h('td', num(i, 'y', -RANGE, RANGE, s.y, 'Y: -31 (B) to +31 (A)')),
        h('td', h('div.tg-mini', ELEMENTS.map((e) => h('span', { title: `${e} ${m[e]}`, style: { height: `${Math.max(1, (m[e] / 7) * 100)}%`, background: COLORS[e] } })))),
        h('td.tg-nowrap',
          h('button.btn.small', { title: 'Add a step after this one (a copy of it)', disabled: full(v), onclick: (e) => { e.stopPropagation(); addAfter(i); } }, '+'),
          h('button.btn.small', { title: 'Remove this step', disabled: n <= 1, onclick: (e) => { e.stopPropagation(); remove(i); } }, '−')));
    });
    const top = els.table?.scrollTop || 0;
    els.table = h('div.table-wrap', h('table.list.small.tg-steps',
      h('thead', h('tr', h('th', '#'), h('th', { title: 'Time to the next step, in units of the Vector Rate' }, 'Time'), h('th', 'X'), h('th', 'Y'), h('th', { title: 'The meters of the step\'s position' }, 'Mix'), h('th', ''))),
      h('tbody', rows)));
    clear(tableBox).append(els.table);
    els.table.scrollTop = top;
  }
  function addAfter(i) {
    const v = vec();
    if (full(v)) { tooMany(v); return; }
    const steps = v.steps.map((s) => ({ ...s }));
    const copy = { ...steps[i] };
    if (i === steps.length - 1) { steps[i].time = 9; copy.time = 0; }
    steps.splice(i + 1, 0, copy);
    st.sel = i + 1;
    apply({ ...v, steps });
  }
  function remove(i) {
    const v = vec();
    const steps = v.steps.filter((_, k) => k !== i).map((s) => ({ ...s }));
    st.sel = Math.min(st.sel, steps.length - 1);
    apply({ ...v, steps });
  }

  // ---------------------------------------------------------------- 2. the timeline
  const span = (v) => Math.max(timing(v).total, v.rate * 10) * (v.loop ? 2 : 1.1);
  function drawTimeline() {
    const v = vec();
    const { at, total } = timing(v);
    const sp = span(v);
    const tx = (t) => (t / sp) * W;
    const ly = (lane, val) => lane * (LANE + GAP) + ((RANGE - val) / (2 * RANGE)) * LANE;
    const el = svg('svg', { viewBox: `0 -6 ${W} ${TIME_H + 6}`, class: 'tg-time' });
    const scale = () => { const r = el.getBoundingClientRect(); return { x: W / r.width, y: (TIME_H + 6) / r.height }; };
    ['X', 'Y', 'Mix'].forEach((name, lane) => {
      el.append(svg('rect', { x: 0, y: lane * (LANE + GAP), width: W, height: LANE, class: 'tg-lane' }));
      const t = svg('text', { x: 4, y: lane * (LANE + GAP) + 12, class: 'tg-lane-label' });
      t.textContent = name;
      el.append(t);
    });
    // the meters over time (the vector played through: one pass, two for a Rpt vector)
    const my = 2 * (LANE + GAP);
    const samples = 240;
    ELEMENTS.forEach((e, k) => {
      const pts = [];
      for (let s = 0; s <= samples; s++) {
        const t = (s / samples) * sp;
        const p = positionAt(v, t);
        pts.push(`${tx(t).toFixed(1)},${(my + LANE - 2 - (mixAt(p.x, p.y)[e] / 7) * (LANE - 6) - k * 0.8).toFixed(1)}`);
      }
      el.append(svg('polyline', { points: pts.join(' '), class: 'tg-mix-line', stroke: COLORS[e] }));
    });
    // step markers: dragged sideways, the time to that step
    v.steps.forEach((s, i) => {
      if (i === 0) return;
      const m = svg('line', { x1: tx(at[i]), y1: -6, x2: tx(at[i]), y2: 2 * (LANE + GAP) - GAP, class: `tg-marker${i === st.sel ? ' sel' : ''}` });
      m.append(svg('title', {}, document.createTextNode(`Step ${i + 1}: drag sideways to change the time to it`)));
      m.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        st.sel = i;
        st.drag = true;
        const x0 = e.clientX, t0 = vec().steps[i - 1].time, sc = scale().x, sp0 = sp;
        render(false);
        dragWith(e, (ev) => {
          const now = vec();
          const steps = now.steps.map((x) => ({ ...x }));
          const dt = (((ev.clientX - x0) * sc) / W) * sp0;
          steps[i - 1].time = Math.max(0, Math.min(MAX_TIME, Math.round(t0 + dt / now.rate)));
          commit(U.vectorWrites(data(), st.kind, steps, now.loop), true);
        }, () => { st.drag = false; render(); });
      });
      el.append(m);
    });
    // X and Y, then their dots: dragged up and down
    const passes = v.loop ? 2 : 1;
    for (const [lane, axis] of [[0, 'x'], [1, 'y']]) {
      const pts = [];
      for (let p = 0; p < passes; p++) v.steps.forEach((s, i) => pts.push(`${tx(at[i] + p * total)},${ly(lane, s[axis])}`));
      if (!v.loop) pts.push(`${W},${ly(lane, v.steps[v.steps.length - 1][axis])}`);
      el.append(svg('polyline', { points: pts.join(' '), class: 'tg-lane-line' }));
      v.steps.forEach((s, i) => {
        const dot = svg('circle', { cx: tx(at[i]), cy: ly(lane, s[axis]), r: i === st.sel ? 5.5 : 4, class: `tg-lane-dot${i === st.sel ? ' sel' : ''}` });
        dot.append(svg('title', {}, document.createTextNode(`Step ${i + 1} ${axis.toUpperCase()} ${signed(s[axis])}: drag up or down`)));
        dot.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          st.sel = i;
          st.drag = true;
          const y0 = e.clientY, v0 = s[axis], sc = scale().y;
          render(false);
          dragWith(e, (ev) => {
            const now = vec();
            const val = Math.max(-RANGE, Math.min(RANGE, Math.round(v0 - (((ev.clientY - y0) * sc) / LANE) * 2 * RANGE)));
            if (now.steps[i]?.[axis] === val) return;
            commit(U.vectorWrites(data(), st.kind, now.steps.map((x, k) => (k === i ? { ...x, [axis]: val } : x)), now.loop), true);
          }, () => { st.drag = false; render(); });
        });
        el.append(dot);
      });
    }
    els.timeCursor = svg('line', { x1: -10, y1: -6, x2: -10, y2: TIME_H, class: 'tg-time-cursor' });
    el.append(els.timeCursor);
    clear(timeBox).append(el, h('div.small.muted', `Across: ${(sp / 1000).toFixed(2)} s${v.loop ? ' (two passes: the vector loops)' : ''}. Drag a step's line sideways for its time, its dots up and down for X and Y.`));
    moveCursors();
  }

  // ---------------------------------------------------------------- 4. play
  function moveCursors() {
    const pos = st.play?.pos;
    els.padCursor?.setAttribute('cx', pos ? sx(pos.x) : -100);
    els.padCursor?.setAttribute('cy', pos ? sy(pos.y) : -100);
    if (els.timeCursor) {
      const v = vec();
      let x = -10;
      if (st.play && v) {
        const sp = span(v), total = timing(v).total;
        const t = v.loop && total ? st.play.t % (2 * total) : Math.min(st.play.t, sp);
        x = (t / sp) * W;
      }
      els.timeCursor.setAttribute('x1', x);
      els.timeCursor.setAttribute('x2', x);
    }
  }
  function startPlay() {
    const ch = g.channel ?? 0;
    const v = vec();
    const length = Math.min(v.loop ? 8000 : timing(v).total + 600, 12000);
    if (g.connected) g.client.sendNow([0x90 | ch, 60, 100]);
    const t0 = performance.now();
    st.play = { t: 0, pos: v.steps[0], ch };
    const tick = () => {
      if (!st.play) return;
      const t = performance.now() - t0;
      st.play.t = t;
      st.play.pos = positionAt(vec(), t);
      moveCursors();
      drawMeters();
      if (t >= length) { stopPlay(); return; }
      st.play.raf = requestAnimationFrame(tick);
    };
    st.play.raf = requestAnimationFrame(tick);
    toolbar();
  }
  function stopPlay() {
    if (!st.play) return;
    cancelAnimationFrame(st.play.raf);
    if (g.connected) g.client.sendNow([0x80 | st.play.ch, 60, 0]);
    st.play = null;
    render(!st.drag);
  }

  // ---------------------------------------------------------------- 5. record
  function drawTrail() {
    els.trail?.setAttribute('points', (st.rec?.samples || []).map((p) => `${sx(p.x)},${sy(p.y)}`).join(' '));
  }
  function armRecord(mode) {
    if (!mode) return;
    if (mode === 'stop') { stopRecord(); return; }
    if (st.play) stopPlay();
    if (mode === 'mouse') {
      st.rec = { mode, samples: [] };
      status.textContent = 'Recording: press on the joystick and move; letting go ends the recording.';
      render();
      return;
    }
    const inputs = g.host.shell?.inputs;
    if (!inputs) { toast('No MIDI inputs: set one up under Settings, Inputs.', 'warn'); return; }
    st.rec = { mode: 'cc', samples: [] };
    status.textContent = 'Move the controller for X (left / right)...';
    const learnY = (x) => ({ input, cc }) => {
      if (input === x.input && cc === x.cc) { inputs.learn = learnY(x); return; } // still the X controller
      const y = { input, cc };
      status.textContent = `X: CC ${x.cc}, Y: CC ${y.cc}. Recording for up to 30 s: choose Stop recording to end it.`;
      const to = (v) => Math.round((v / 127) * 2 * RANGE - RANGE);
      st.rec.off = inputs.on('activity', (slot, d) => {
        if (!st.rec || (d[0] & 0xf0) !== 0xb0) return;
        if (slot === x.input && d[1] === x.cc) st.ccPos.x = to(d[2]);
        if (slot === y.input && d[1] === y.cc) st.ccPos.y = to(d[2]);
        st.rec.cur = { ...st.ccPos };
      });
      st.rec.cur = { ...st.ccPos };
      startSampling(30000);
    };
    inputs.learn = ({ input, cc }) => {
      const x = { input, cc };
      status.textContent = `X: CC ${cc}. Now move the controller for Y (up / down)...`;
      inputs.learn = learnY(x);
    };
    render();
  }
  function startSampling(limit = 30000) {
    const rate = vec().rate;
    const t0 = performance.now();
    st.rec.timer = setInterval(() => {
      if (!st.rec?.cur) return;
      st.rec.samples.push({ ...st.rec.cur });
      drawTrail();
      drawMeters();
      if (performance.now() - t0 > limit || st.rec.samples.length > 4000) stopRecord();
    }, rate);
  }
  function stopRecord() {
    const r = st.rec;
    if (!r) return;
    clearInterval(r.timer);
    r.off?.();
    const inputs = g.host.shell?.inputs;
    if (inputs) inputs.learn = null;
    st.rec = null;
    status.textContent = '';
    if (r.samples.length) {
      const out = stepsFromRecording(r.samples, vec().loop);
      st.sel = 0;
      apply(out);
      toast(`Recorded ${r.samples.length} positions as ${out.steps.length} steps.`, 'good');
    } else render();
  }

  // ---------------------------------------------------------------- refresh
  /** Draw the page again; `table` false during a drag (the table follows when it ends). */
  function render(table = true) {
    st.sel = Math.min(st.sel, vec().steps.length - 1);
    toolbar();
    drawPad();
    drawMeters();
    if (table) drawTable();
    drawTimeline();
  }
  const offs = [
    // a voice from elsewhere (the Voice page, a read) is no longer the slot picked here
    g.on('object', (key) => { if (key !== 'voice') return; if (!st.picking && !st.quiet) st.slot = null; if (!st.drag && !st.quiet) render(); }),
    g.on('names', (key) => { if (key === 'voice' && !st.drag) toolbar(); }),
  ];
  render();
  return { destroy() { stopPlay(); if (st.rec) stopRecord(); offs.forEach((o) => o?.()); } };
}
