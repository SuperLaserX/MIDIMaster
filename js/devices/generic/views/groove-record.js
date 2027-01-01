// Recording on the groove Pattern page (intdocs/GROOVEBOX_CONTROLS.md, "Recording and step input"; opt-in
// def.groove.record): live capture from a MIDI input with count-in, click, quantize, replace or overdub and loop passes
// (groove/capture.js), and the MIDI messages that drive step input when nothing records (the tracker's step entry,
// TR-REC's instrument choice: groove-pattern.js). Generic: the device gives only its def.groove fields.
//
// def.groove.record (each part optional; true takes the defaults):
//   live: true | { ctl(part, bytes, ctx) -> { ctl, value, note? } | null   a controller move (CC, bend, pressure,
//                  program) as a knob event of the part, or null (left out); default: a CC whose number is a
//                  motion control's `cc` goes to that lane, the rest is left out
//                  sources: ['inputs', 'unit']   where notes may come from (default both: the MIDI inputs of
//                  Settings and the unit's own keys / pads on its MIDI out)
//                  note }                        a plain line in the bar's information mark
//   trRec: true | { accent: { ctl, label, levels: [[value, label]] } }   the TR-REC view for rhythm parts; accent: an
//                  accent track kept as knob events `ctl` of the part (the TR-8S's ACCENT), else Shift sets velocity 127
//   tracker: true | { stepEntry: false }   the Tracker view (notes as numbers or names, velocity and length columns,
//                  rest "-" and tie "=") with step entry from a MIDI input (default on)
//
//   grooveRecorder(g, def, page) -> { el (the row of options), record (for the transport: its Rec button, armed(),
//   start()) | null, redraw() (after the transport was made), halted(), destroy(), recording }
//   Rec arms the recording (UX.recordArm): the options show and Play starts it; while the pattern plays, Rec starts it
//   at once. On a page without a transport, or with recordArm off, Rec starts it and the options are always there.
//   page: { pattern(), setPattern(p), part(), parts(), grid(), transport() (grooveTransport's element or null), preview
//           (groovePreview's object or null), step(bytes, from) (a message while nothing records), ctl(part, bytes) }
//   The editor's clock places what is played: the editor plays the pattern (def.groove.preview, "Editor plays"), else a
//   silent clock runs and the unit is started on the first beat after the count-in (its own sequencer plays).
//   listenMidi(g, fn(bytes, t, from)) -> off: channel messages from the MIDI inputs (from: the slot 0-3) and from the
//   unit's MIDI out (from: 'unit'), t on the performance.now() clock.

import { h, clear, toast } from '../../../core/ui/dom.js';
import { createPlayer } from '../groove/player.js';
import { createTake, applyTake, clickTicks } from '../groove/capture.js';
import * as M from '../groove/model.js';
import { choice, infoMark } from './groove-common.js';
import { icon } from '../../../core/ui/icons.js';
import { UX } from '../../../core/ux.js';

const now = () => globalThis.performance?.now?.() ?? Date.now();

/** def.groove.record as { live, trRec, tracker } (each an object or null). */
export function recordOpts(def) {
  const r = def.groove?.record;
  const one = (x) => (x ? (x === true ? {} : x) : null);
  return { live: one(r?.live), trRec: one(r?.trRec), tracker: one(r?.tracker) };
}

/** Channel messages from the MIDI inputs and the unit (see the header). */
export function listenMidi(g, fn) {
  const offs = [];
  const pass = (data, t, from) => { if (data?.length && data[0] >= 0x80 && data[0] < 0xf0) fn(Array.from(data), t ?? now(), from); };
  const inputs = g.host?.shell?.inputs;
  if (inputs?.on) offs.push(inputs.on('activity', (slot, data, t) => pass(data, t, slot)));
  if (g.transport?.on) offs.push(g.transport.on('midi', (data, t) => pass(data, t, 'unit')));
  return () => { for (const off of offs) off?.(); };
}

/** The metronome: short blips in the browser (Web Audio), nothing where there is none. */
function clicker() {
  let ctx = null;
  return {
    at(t, accent) {
      try { ctx ??= globalThis.AudioContext ? new globalThis.AudioContext() : null; } catch { ctx = null; }
      if (!ctx) return;
      const at = ctx.currentTime + Math.max(0, (t - now()) / 1000);
      const o = ctx.createOscillator(), gain = ctx.createGain();
      o.frequency.value = accent ? 1760 : 1175;
      gain.gain.setValueAtTime(0.3, at);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.05);
      o.connect(gain).connect(ctx.destination);
      o.start(at); o.stop(at + 0.06);
    },
    close() { try { ctx?.close?.(); } catch { /* closed */ } ctx = null; },
  };
}

/** A CC to a motion lane by its `cc` (the default of record.live.ctl). */
export function ccToLane(def) {
  return (part, b) => {
    if ((b[0] & 0xf0) !== 0xb0) return null;
    const c = (def.groove.motion?.controls ?? []).find((x) => x.cc === b[1]);
    return c ? { ctl: c.key, value: Math.max(c.min ?? 0, Math.min(c.max ?? 127, b[2])) } : null;
  };
}

export function grooveRecorder(g, def, page) {
  const R = recordOpts(def);
  const st = (g.grooveState ??= {});
  const rs = (st.record ??= { countIn: 1, click: 'on', quantize: 'grid', mode: 'overdub', into: 'part', from: 'all', stepEntry: true });
  const el = h('div.row.groove-rec', { role: 'group', 'aria-label': 'Recording' });
  const click = clicker();
  let rec = null, starting = false, armed = false;
  const arms = () => UX.recordArm && !!page.transport();
  const ctlOf = R.live?.ctl ? (part, b) => R.live.ctl(part, b, g.ctx) : ccToLane(def);
  const sources = R.live?.sources ?? ['inputs', 'unit'];
  const inputs = g.host?.shell?.inputs;
  const fromOk = (from) => rs.from === 'all' ? sources.includes(from === 'unit' ? 'unit' : 'inputs') : rs.from === 'unit' ? from === 'unit' : rs.from === 'inputs' ? from !== 'unit' : String(from) === String(rs.from);

  const off = listenMidi(g, (bytes, t, from) => {
    if (!fromOk(from)) return;
    if (rec) {
      const tick = rec.clock.tickAt(t) ?? rec.last;
      rec.take.input(bytes, tick);
      return;
    }
    page.step?.(bytes, from);
  });

  const state = h('span.small.muted.rec-state', { role: 'status' });
  const hint = h('span.small.rec-hint', 'Press Play to record.');
  const recWord = h('span.sr-word', 'Record');
  const recBtn = h('button.icon-btn.tr-btn.rec', { type: 'button', onclick: press }, icon('circle'), recWord);
  function press() {
    if (rec) { stop(); return; }
    if (starting) return;
    if (!arms() || page.transport().bar?.playing?.()) { start(); return; }
    armed = !armed;
    sync();
  }

  function draw() {
    clear(el);
    if (!R.live) return;
    const grids = [[0, 'Off'], ['grid', 'Grid'], ...(def.groove.patterns?.grids ?? gridList(page.pattern()?.ppq ?? def.groove.ppq ?? 96))];
    const fromList = [['all', 'All'], ...(sources.includes('inputs') ? [['inputs', 'MIDI inputs']] : []), ...(sources.includes('unit') ? [['unit', 'The unit']] : []),
      ...(sources.includes('inputs') ? (inputs?.slots ?? []).map((s, i) => (s.port ? [`${i}`, s.port] : null)).filter(Boolean) : [])];
    if (!page.transport()) el.append(recBtn); // else it stands in the transport's group
    el.append(hint,
      h('span.small.muted', 'Count-in'), choice([[0, 'Off'], [1, '1 bar'], [2, '2 bars']], rs.countIn, (v) => { rs.countIn = v; }, { title: 'Bars counted in before recording starts' }),
      h('span.small.muted', 'Click'), choice([['off', 'Off'], ['count', 'Count-in'], ['on', 'On']], rs.click, (v) => { rs.click = v; }, { title: 'The metronome, in the browser' }),
      h('span.small.muted', 'Quantize'), choice(grids, rs.quantize, (v) => { rs.quantize = v; }, { title: 'Notes start on this grid (Grid: the page\'s); lengths stay as played' }),
      choice([['overdub', 'Overdub'], ['replace', 'Replace']], rs.mode, (v) => { rs.mode = v; }, { title: 'Overdub adds to the part. Replace clears what the recording passes over in the parts and lanes it records.' }),
      h('span.small.muted', 'Into'), choice([['part', 'This part'], ['channel', 'By channel']], rs.into, (v) => { rs.into = v; }, { title: 'This part: everything goes to the part shown. By channel: each part takes its own channel' }),
      fromList.length > 2 ? h('span.small.muted', 'From') : null,
      fromList.length > 2 ? choice(fromList, rs.from, (v) => { rs.from = v; }, { title: 'Where the notes come from: the MIDI inputs of Settings, the unit\'s own keys or pads' }) : null,
      infoMark(R.live.note),
      state);
    sync();
  }
  function sync() {
    if (!R.live) return;
    const on = !!rec || starting;
    recBtn.classList.toggle('on', armed || on);
    recBtn.classList.toggle('live', on);
    recBtn.setAttribute('aria-pressed', String(armed || on));
    recWord.textContent = on ? 'Stop recording' : 'Record';
    recBtn.title = on ? 'Stop recording' : armed ? 'Recording is ready: press Play to start, or press here to leave it'
      : arms() ? 'Record what a MIDI input plays into this pattern: its settings show, then press Play' : 'Record what a MIDI input plays into this pattern (again: stop)';
    hint.hidden = !armed || on;
    el.hidden = arms() && !armed && !on;
    page.transport()?.bar?.sync?.();
    if (!rec) { state.textContent = starting ? 'Starting…' : ''; return; }
    const t = rec.clock.tickAt();
    if (t != null && t < 0) state.textContent = `Count-in ${Math.ceil(-t / rec.beat)}`;
    else {
      const r = rec.take.result(t ?? rec.last);
      state.textContent = `Recording · ${r.notes} note${r.notes === 1 ? '' : 's'}${r.moves ? ` · ${r.moves} moves` : ''}`;
    }
  }

  async function start() {
    if (rec || starting) return;
    const p = page.pattern();
    const part = page.part();
    if (!p || !part) return;
    starting = true; sync();
    try {
      const tr = page.transport();
      const pv = page.preview;
      if (tr?.bar?.playing?.()) { tr.stop(); await new Promise((r) => setTimeout(r, 250)); }
      // (into one part with a length of its own: its own passes)
      const L = (rs.into === 'part' && def.groove.patterns?.partLength?.get(p, part.key)) || p.length, ppq = p.ppq ?? 96, tempo = p.tempo ?? st.tempo ?? 120;
      const bar = M.barTicks(p);
      const countTicks = (rs.countIn || 0) * bar;
      const delay = Math.round(countTicks * (60000 / (tempo * ppq))) + 60;
      const editorPlays = !!pv && (!tr || tr.bar?.editorPlays?.());
      const loop = editorPlays ? st.preview?.loop !== false : true;
      let clock, silent = false;
      if (editorPlays) {
        if (tr?.bar?.play) await tr.bar.play('start', { delay }); else await pv.local.start('start', { delay });
        clock = pv.clock?.();
        if (!clock?.playing) return; // stopped while the unit got ready
      } else {
        silent = true;
        clock = createPlayer({ send: () => {} });
        clock.play([], { ppq, length: L, tempo, loop, delay });
      }
      const q = rs.quantize === 'grid' ? page.grid() : Number(rs.quantize) || 0;
      const key = part.key;
      const take = createTake({
        length: L, loop, quantize: q,
        part: (ch) => (rs.into === 'part' ? key : page.parts().find((x) => (x.channel ?? -1) === ch)?.key ?? null),
        ctl: (pk, b) => ctlOf(page.parts().find((x) => x.key === pk) ?? part, b),
      });
      rec = { take, clock, silent, base: p, loop, L, last: -countTicks, pass: 0, beat: Math.max(1, Math.round((ppq * 4) / (p.timeSig?.[1] ?? 4))), clickedTo: -countTicks, tr };
      // the unit's own sequencer plays (no "Editor plays"): started on the first beat
      if (silent && tr?.bar?.play) {
        const wait = Math.max(0, clock.timeOf(0) - now() - 5);
        rec.unitStart = setTimeout(() => { if (rec?.clock === clock) tr.bar.play('start'); }, wait);
      }
      if (rs.click !== 'off') for (const c of clickTicks(-countTicks, 0, { ppq, timeSig: p.timeSig })) click.at(clock.timeOf(c.tick), c.accent);
      rec.clickedTo = 0;
      rec.timer = setInterval(pump, 40);
    } catch (err) {
      g.error?.(err, 'Record');
    } finally { starting = false; if (rec) armed = false; sync(); }
  }

  /** Each tick of the timer: the click ahead, a pass ended (what was recorded is heard on the next), the end. */
  function pump() {
    const r = rec;
    if (!r) return;
    const t = r.clock.tickAt();
    if (t == null) { finish(r.last, false); return; } // stopped elsewhere (the transport's Stop)
    r.last = Math.max(r.last, t);
    if (!r.loop && t >= r.L) { finish(r.L, true); return; }
    if (rs.click === 'on' && t >= 0) {
      const ahead = r.clock.tickAt(now() + 200);
      for (const c of clickTicks(r.clickedTo, ahead, { ppq: r.base.ppq ?? 96, timeSig: r.base.timeSig })) click.at(r.clock.timeOf(c.tick), c.accent);
      r.clickedTo = Math.max(r.clickedTo, ahead);
    }
    const pass = t < 0 ? 0 : Math.floor(t / r.L);
    if (pass > r.pass) {
      r.pass = pass;
      // the passes so far into the pattern: played from the next pass on
      page.setPattern(applyTake(r.base, r.take.result(t), { mode: rs.mode }).pattern, { live: true });
    }
    sync();
  }

  function finish(at, stopPlaying) {
    const r = rec;
    if (!r) return;
    rec = null;
    clearInterval(r.timer);
    clearTimeout(r.unitStart);
    r.take.end(at);
    const res = applyTake(r.base, r.take.result(at), { mode: rs.mode });
    if (r.silent) r.clock.stop();
    if (stopPlaying) r.tr?.stop?.();
    page.setPattern(res.pattern, { live: false });
    toast(res.report.join(' '), res.report.length > 1 ? 'info' : 'good', 4000);
    sync();
  }
  function stop() {
    if (starting) return;
    if (!rec) return;
    finish(rec.clock.tickAt() ?? rec.last, true);
  }

  draw();
  return {
    el,
    record: R.live ? { button: recBtn, armed: () => armed, start, recording: () => !!rec, stop } : null,
    /** The transport stopped: a recording ends there. */
    halted() { if (rec) finish(rec.clock.tickAt() ?? rec.last, false); },
    get recording() { return !!rec || starting; },
    redraw: draw,
    destroy() { if (rec) finish(rec.clock.tickAt() ?? rec.last, true); off(); click.close(); },
  };
}

function gridList(ppq) {
  return [[ppq, '1/4'], [ppq / 2, '1/8'], [ppq / 4, '1/16'], [ppq / 8, '1/32']].filter(([t]) => Number.isInteger(t) && t >= 1);
}
