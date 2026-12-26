// Pads page (intdocs/GROOVEBOX_CONTROLS.md 4.9): a pad set picker per kind of set (the MC-303's RPS sets and pattern
// sets), Get / Send, the pads laid out as the unit has them, and the picked pad's target and options. Double-click (or
// Play) plays a pad on the unit. def.groove.pads: groove-common.js. A unit whose memory the editor keeps (pads[k].open /
// keep, def.groove.batch): a set opens from the editor's copy and edits are kept there; one Send sends every change.

import { h, clear, toast, confirmDialog } from '../../../core/ui/dom.js';
import { padGrid } from '../../../core/ui/padgrid.js';
import { grooveApi, grooveRead, choice, batchBar, infoMark } from './groove-common.js';
import { icon } from '../../../core/ui/icons.js';
import { sendOut } from '../objects.js';

export function view(root, g, def) {
  const kinds = def.groove.pads;
  const st = (g.grooveState ??= {});
  const ps = (st.pads ??= { kind: 0, set: 0, data: {}, dirty: {}, pad: 0 });
  const head = h('div.groove-head'), lists = h('div.groove-lists'), acts = h('div.groove-acts');
  const body = h('div');
  const bar = def.groove.batch ? batchBar(g, def) : null;
  const title = h('h1', '');
  head.append(title, ...(bar ? [bar] : []));
  root.append(head, h('div.groove-bar', lists, acts), body);
  const K = () => kinds[ps.kind];
  const key = () => `${K().key}:${ps.set}`;
  const api = () => grooveApi(g, def);
  // the set as the editor holds it (pads[k].open), else what Get read on this page
  const cur = () => (K().open ? K().open(api(), ps.set) : null) ?? ps.data[key()] ?? null;
  const pendingHere = () => (def.groove.batch && K().itemKey ? def.groove.batch.pending(api()).some((it) => it.key === K().itemKey(ps.set)) : !!ps.dirty[key()]);
  const setLabel = (i) => K().setLabel?.(i) ?? `${K().label} ${String(i + 1).padStart(2, '0')}`;

  async function get() {
    if (pendingHere() && !(await confirmDialog('Get', 'Your edits to this set are not sent, and a read loses them. Read it from the unit anyway?', 'Read'))) return;
    try {
      ps.data[key()] = await grooveRead(g, def, setLabel(ps.set), (a) => K().read(a, ps.set));
      ps.dirty[key()] = false;
      if (def.groove.batch) g.emit('groove-batch');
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
    const next = { ...d, pads: d.pads.map((p, k) => (k === i ? { ...p, ...patch } : p)) };
    // kept in the editor's copy (pads[k].keep), else marked not sent
    if (K().keep) { K().keep(api(), ps.set, next); g.emit('groove-batch'); } else { ps.data[key()] = next; ps.dirty[key()] = true; }
    render();
  }

  function render() {
    clear(lists); clear(acts); clear(body);
    const k = K();
    title.textContent = kinds.length > 1 ? 'Pads' : k.label;
    lists.append(...[
      kinds.length > 1 ? choice(kinds.map((x, i) => [i, x.label]), ps.kind, (v) => { ps.kind = v; ps.set = 0; render(); }, { title: 'What the pads play', 'aria-label': 'What the pads play' }) : null,
      choice(Array.from({ length: k.count }, (_, i) => [i, setLabel(i)]), ps.set, (v) => { ps.set = v; render(); }, { title: k.label, 'aria-label': k.label }),
      infoMark(k.note)].filter(Boolean));
    acts.append(...[
      h('button.btn.small', { title: 'Read this set from the unit', onclick: get, disabled: !g.connected }, icon('download'), 'Get'),
      // a unit whose memory the editor keeps sends every change at once (the bar's Send)
      def.groove.batch && k.keep ? null : h(`button.btn.small${ps.dirty[key()] ? '.primary' : ''}`, { title: 'Store this set into its memory on the unit', onclick: send, disabled: !g.connected || !cur() || !k.write }, icon('paper-plane'), 'Send'),
      pendingHere() ? h('span.badge.warn', { title: 'Edited in the editor, not sent' }, 'not sent') : null].filter(Boolean));
    const d = cur();
    if (!d) { body.append(h('p.muted', `Click Get to read ${setLabel(ps.set)} from the unit.`)); return; }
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
        k.play ? h('button.btn.small', { onclick: () => play(ps.pad), disabled: !g.connected, title: 'Play this pad on the unit' }, icon('play'), 'Play') : null));
    }
    renderPad();
  }
  // the editor's copy changed (read, restored, undone, sent): show the set from it again
  const off = g.on('groove-batch', (what) => { if (what?.reload) render(); });
  render();
  return { destroy() { bar?.destroy?.(); off?.(); } };
}
