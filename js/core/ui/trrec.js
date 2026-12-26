// TR-REC style step input (intdocs/GROOVEBOX_CONTROLS.md, "Recording and step input"): one instrument at a time and a
// row of 16 step buttons, as on a TR drum machine. Click a step (or press its key) to switch it on or off; Shift sets an
// accent. Patterns longer than 16 steps are paged. Generic: it knows nothing of any device; the caller reads and writes
// the steps.
//
//   trRec({ instruments: [{ key, label, title, accent }], selected, steps, per (16), page,
//           read(inst, step) -> { on, vel, level } | null, write(inst, step, { on, vel, level }),
//           velocity (the level a click sets, 1-127), accentVel (Shift+click; default 127),
//           stepLabel(i), beat (steps a beat: every beat's first step is marked),
//           onSelect(inst), onPage(page), onAudition(inst, vel), onVelocity(v) })
//   An instrument flagged `accent: { levels: [[value, label]] }` is an accent track (the TR-8S's ACCENT): a click sets its
//   last level (the strong accent), Shift+click its first; read / write use `level`.
//   Keys (the element focused): 1-8 and Q-I the 16 steps of the page (Shift: accent), Up / Down the instrument, Left /
//   Right (or Page Up / Down) the page. The steps' velocities are typed under them (the instrument shown).
//   el.select(key), el.setPos(step | null) (the step that plays), el.refresh(), el.page(), el.destroy()

import { h, clear } from './dom.js';
import { icon } from './icons.js';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', 'q', 'w', 'e', 'r', 't', 'y', 'u', 'i'];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function trRec(opts) {
  const per = opts.per ?? 16;
  const total = Math.max(1, opts.steps);
  const pages = Math.max(1, Math.ceil(total / per));
  let page = clamp(opts.page ?? 0, 0, pages - 1);
  let sel = opts.instruments.find((x) => x.key === opts.selected) ?? opts.instruments[0] ?? null;
  let vel = clamp(Math.round(opts.velocity ?? 100), 1, 127);
  const accentVel = clamp(Math.round(opts.accentVel ?? 127), 1, 127);
  let pos = null;
  const label = (i) => (opts.stepLabel ? opts.stepLabel(i) : String(i + 1));

  const el = h('div.trrec', { tabindex: 0, title: 'Keys 1-8 and Q-I: the steps (Shift: accent); Up / Down: the instrument; Left / Right: the page' });
  const instSel = h('select.trrec-inst', { title: 'The instrument the steps set (a pad or key played on a MIDI input selects it too)', onchange: () => select(instSel.value, true) },
    opts.instruments.map((x) => h('option', { value: String(x.key), title: x.title ?? '' }, x.label)));
  const velIn = h('input.trrec-vel', { type: 'number', min: 1, max: 127, value: vel, title: 'The velocity a click sets (Shift+click: accent, velocity ' + accentVel + ')' });
  velIn.addEventListener('change', () => { vel = clamp(Math.round(Number(velIn.value) || vel), 1, 127); velIn.value = String(vel); opts.onVelocity?.(vel); });
  const pageBox = h('span.row.trrec-pages');
  const stepRow = h('div.trrec-steps');
  const velRow = h('div.trrec-vels');
  el.append(
    h('div.row.trrec-head',
      h('button.btn.small.ghost', { title: 'The instrument above (Up)', 'aria-label': 'The instrument above', onclick: () => move(-1) }, icon('arrow-up')),
      instSel,
      h('button.btn.small.ghost', { title: 'The instrument below (Down)', 'aria-label': 'The instrument below', onclick: () => move(1) }, icon('arrow-down')),
      h('span.small.muted', 'Velocity'), velIn,
      pages > 1 ? pageBox : null),
    stepRow, velRow);

  const isAccent = () => !!sel?.accent;
  const levels = () => sel?.accent?.levels ?? [];
  function set(i, shift) {
    if (!sel || i >= total) return;
    const cur = opts.read(sel, i);
    if (isAccent()) {
      const lv = levels();
      const want = shift ? lv[0]?.[0] : lv.at(-1)?.[0];
      opts.write(sel, i, cur?.on && cur.level === want ? { on: false } : { on: true, level: want });
    } else {
      const v = shift ? accentVel : vel;
      if (cur?.on && (!shift || cur.vel === v)) opts.write(sel, i, { on: false });
      else { opts.write(sel, i, { on: true, vel: v }); opts.onAudition?.(sel, v); }
    }
    draw();
  }
  function move(d) {
    const list = opts.instruments;
    const k = list.indexOf(sel);
    if (k < 0) return;
    select(list[clamp(k + d, 0, list.length - 1)].key, true);
  }
  function select(key, tell = false) {
    const x = opts.instruments.find((i) => String(i.key) === String(key));
    if (!x) return false;
    sel = x;
    instSel.value = String(x.key);
    if (tell) opts.onSelect?.(x);
    draw();
    return true;
  }
  function goPage(p) { page = clamp(p, 0, pages - 1); opts.onPage?.(page); draw(); }

  function draw() {
    clear(pageBox);
    if (pages > 1) {
      pageBox.append(h('span.small.muted', 'Steps'),
        ...Array.from({ length: pages }, (_, p) => h(`button.btn.small${p === page ? '.primary' : '.ghost'}`, { title: `Steps ${p * per + 1}-${Math.min(total, (p + 1) * per)}`, onclick: () => goPage(p) }, `${p * per + 1}-${Math.min(total, (p + 1) * per)}`)));
    }
    clear(stepRow); clear(velRow);
    for (let k = 0; k < per; k++) {
      const i = page * per + k;
      const inside = i < total;
      const cur = inside && sel ? opts.read(sel, i) : null;
      const on = !!cur?.on;
      const accent = on && (isAccent() ? cur.level === levels().at(-1)?.[0] : cur.vel >= accentVel);
      const lvText = isAccent() && on ? levels().find(([v]) => v === cur.level)?.[1] ?? String(cur.level) : '';
      const btn = h(`button.trrec-step${on ? '.on' : ''}${accent ? '.accent' : ''}${opts.beat && k % opts.beat === 0 ? '.beat' : ''}${pos === i ? '.pos' : ''}`, {
        type: 'button', disabled: !inside, dataset: { step: String(i) },
        title: inside ? `Step ${label(i)}${on ? (isAccent() ? `: ${lvText}` : `: velocity ${cur.vel}`) : ''} (key ${KEYS[k].toUpperCase()}; Shift: accent)` : '',
        style: on && !isAccent() ? `--level: ${(cur.vel / 127).toFixed(2)}` : null,
        onclick: (e) => set(i, e.shiftKey),
      }, h('span.trrec-num', inside ? label(i) : ''), lvText ? h('span.trrec-lv', lvText) : null);
      stepRow.append(btn);
      if (isAccent()) { velRow.append(h('span.trrec-vcell')); continue; }
      const vin = h('input.trrec-vcell', { type: 'text', inputmode: 'numeric', value: on ? String(cur.vel) : '', placeholder: inside ? '·' : '', disabled: !inside, title: inside ? `Step ${label(i)}: velocity (empty: off)` : '' });
      vin.addEventListener('change', () => {
        const t = vin.value.trim();
        if (!t) { if (on) opts.write(sel, i, { on: false }); draw(); return; }
        const v = Number(t);
        if (!Number.isFinite(v)) { draw(); return; }
        opts.write(sel, i, { on: true, vel: clamp(Math.round(v), 1, 127) });
        draw();
      });
      velRow.append(vin);
    }
  }

  el.addEventListener('keydown', (e) => {
    if (e.target !== el && e.target?.tagName === 'INPUT') return; // typing a velocity
    if (e.target?.tagName === 'SELECT' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return;
    const k = KEYS.indexOf(String(e.key).toLowerCase());
    const shifted = k < 0 ? KEYS.indexOf(({ '!': '1', '@': '2', '#': '3', '$': '4', '%': '5', '^': '6', '&': '7', '*': '8' })[e.key] ?? '') : -1;
    if (k >= 0 || shifted >= 0) { e.preventDefault(); set(page * per + (k >= 0 ? k : shifted), e.shiftKey || shifted >= 0); return; }
    const nav = { ArrowUp: () => move(-1), ArrowDown: () => move(1), ArrowLeft: () => goPage(page - 1), ArrowRight: () => goPage(page + 1), PageUp: () => goPage(page - 1), PageDown: () => goPage(page + 1) }[e.key];
    if (nav) { e.preventDefault(); nav(); }
  });

  el.select = (key) => select(key, true);
  el.setPos = (step) => {
    const p = step == null ? null : Math.floor(step);
    if (p === pos) return;
    pos = p;
    for (const b of stepRow.children) b.classList.toggle('pos', pos != null && Number(b.dataset.step) === pos);
  };
  el.refresh = () => draw();
  el.page = () => page;
  el.selected = () => sel;
  el.destroy = () => {};
  if (sel) instSel.value = String(sel.key);
  draw();
  return el;
}
