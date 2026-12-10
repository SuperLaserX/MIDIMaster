// Pads page (intdocs/GROOVEBOX_CONTROLS.md 4.9): a pad set picker per kind of set (the MC-303's RPS sets and pattern
// sets), Get / Send, the pads laid out as the unit has them, and the picked pad's target and options. Double-click (or
// Play) plays a pad on the unit. def.groove.pads: groove-common.js.

import { h, clear, toast, confirmDialog } from '../../../core/ui/dom.js';
import { padGrid } from '../../../core/ui/padgrid.js';
import { grooveApi, grooveRead, choice } from './groove-common.js';
import { sendOut } from '../objects.js';

export function view(root, g, def) {
  const kinds = def.groove.pads;
  const st = (g.grooveState ??= {});
  const ps = (st.pads ??= { kind: 0, set: 0, data: {}, dirty: {}, pad: 0 });
  const top = h('div.obj-top');
  const body = h('div');
  root.append(top, body);
  const K = () => kinds[ps.kind];
  const key = () => `${K().key}:${ps.set}`;
  const cur = () => ps.data[key()] ?? null;
  const setLabel = (i) => K().setLabel?.(i) ?? `${K().label} ${String(i + 1).padStart(2, '0')}`;

  async function get() {
    if (ps.dirty[key()] && !(await confirmDialog('Get', 'Your edits to this set are not sent. Read it from the unit anyway?', 'Read'))) return;
    try {
      ps.data[key()] = await grooveRead(g, def, setLabel(ps.set), (a) => K().read(a, ps.set));
      ps.dirty[key()] = false;
      render();
    } catch (err) { g.error(err, `Read ${setLabel(ps.set)}`); }
  }
  async function send() {
    try {
      g.setBusy(1, `Sending ${setLabel(ps.set)}`);
      await K().write(grooveApi(g, def), ps.set, cur());
      ps.dirty[key()] = false; render();
      toast(`${setLabel(ps.set)} sent`, 'good', 1500);
    } catch (err) { g.error(err, `Send ${setLabel(ps.set)}`); } finally { g.setBusy(0); }
  }
  const play = (i) => { const out = K().play?.(i, g.ctx, cur()); if (out && g.connected) sendOut(g, out); };
  function setPad(i, patch) {
    const d = cur();
    ps.data[key()] = { ...d, pads: d.pads.map((p, k) => (k === i ? { ...p, ...patch } : p)) };
    ps.dirty[key()] = true;
    render();
  }

  function render() {
    clear(top); clear(body);
    const k = K();
    top.append(
      kinds.length > 1 ? choice(kinds.map((x, i) => [i, x.label]), ps.kind, (v) => { ps.kind = v; ps.set = 0; render(); }) : h('h2', k.label),
      choice(Array.from({ length: k.count }, (_, i) => [i, setLabel(i)]), ps.set, (v) => { ps.set = v; render(); }),
      h('button.btn.small', { onclick: get, disabled: !g.connected }, 'Get'),
      h(`button.btn.small${ps.dirty[key()] ? '.primary' : ''}`, { onclick: send, disabled: !g.connected || !cur() || !k.write }, 'Send'),
      ps.dirty[key()] ? h('span.badge.warn', 'not sent') : null,
      k.note ? h('span.small.muted', { title: k.note }, 'ⓘ') : null);
    const d = cur();
    if (!d) { body.append(h('p.muted', `Press Get to read ${setLabel(ps.set)} from the unit.`)); return; }
    const targets = k.targets(g.ctx);
    const label = (v) => targets.find(([x]) => x === v)?.[1] ?? '—';
    body.append(padGrid({
      pads: d.pads.map((p, i) => ({ pad: k.padLabel?.(i) ?? String(i + 1), label: label(p.target), sub: (k.options || []).map((o) => o.options.find(([v]) => v === p[o.key])?.[1]).filter(Boolean).join(' · '), empty: p.target == null || p.target === k.emptyValue, title: k.padTitle?.(i) ?? '' })),
      columns: k.columns, selected: ps.pad,
      onPick: (i) => { ps.pad = i; renderPad(); }, onPlay: play,
    }));
    const padEl = h('div.groove-pad');
    body.append(padEl);
    function renderPad() {
      clear(padEl);
      const p = d.pads[ps.pad];
      if (!p) return;
      padEl.append(h('div.row',
        h('strong', `Pad ${k.padLabel?.(ps.pad) ?? ps.pad + 1}`),
        h('span.small.muted', k.targetLabel ?? 'Plays'), choice(targets, p.target, (v) => setPad(ps.pad, { target: v })),
        ...(k.options || []).flatMap((o) => [h('span.small.muted', o.label), choice(o.options, p[o.key], (v) => setPad(ps.pad, { [o.key]: v }))]),
        k.play ? h('button.btn.small', { onclick: () => play(ps.pad), disabled: !g.connected, title: 'Play this pad on the unit' }, '▶ Play') : null));
    }
    renderPad();
  }
  render();
  return { destroy() {} };
}
