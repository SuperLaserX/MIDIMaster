// Yamaha S90 ES: the Sequence play page: the chain of MIDI files in an open file (yamaha-motif-play.js).

import { h, shortNote } from '../../core/ui/dom.js';
import { watchUndo } from '../generic/groove/undo.js';
import { card, button, field, select, check, table, text } from './yamaha-disk-ui.js';
import * as P from './yamaha-motif-play.js';

const n3 = (v) => String(v + 1).padStart(3, '0');
const named = (s) => (s.does === 3 ? s.name || '(no name)' : P.DOES.find(([v]) => v === s.does)?.[1] ?? '');

export function motifPlayPage({ F, W }, { work, mark, refresh, filesPage, savedBadge, openFiles, REAL_DISK }) {
  const ALL = F.extensions('all')[0], ONE = F.KINDS.includes('chain') ? F.extensions('chain')[0] : '';
  function chainUndo(g) {
    const w = work(g);
    const undo = watchUndo({ keep: (w.playUndo ??= {}), id: () => w.ws, busy: () => false, same: (a, b) => !!a && !!b && a.chain === b.chain, size: () => 6800,
      read: () => ({ chain: w.ws.playChain }), carry() {}, write(x) { w.ws.playChain = x.chain; w.ws.changed = true; mark(g, 'play'); refresh(g); } });
    return { undo, item: () => w.ws };
  }
  function playPage(root, g) {
    return filesPage(root, g, (box, render, undo) => {
      const w = work(g), ws = w.ws, saved = savedBadge(g, 'play'), d = ws.playChain?.data;
      const put = (fn, again = true) => { const data = Uint8Array.from(ws.playChain?.data ?? P.newChain().data); fn(data); ws.playChain = { ...(ws.playChain ?? P.newChain()), data }; ws.changed = true; mark(g, 'play'); if (again) render(); };
      box.append(h('div.obj-top', h('div.row', h('h2', 'Sequence play'), undo, saved.el, button('Open files', () => openFiles(g)), d ? null : button('New chain', () => put(() => {})), REAL_DISK()),
        shortNote(`The chain of Sequence Play: up to ${P.PLAY_STEPS} MIDI files one after the other, from one folder of the USB device. Not live: it stands in the .${ALL} and .${ONE} files. Save it on the Files page.`)));
      if (!d) { box.append(h('div.empty', 'No chain is open.')); return saved; }
      const steps = Array.from({ length: P.PLAY_STEPS }, (_, i) => P.readStep(d, i)), at = Math.min(w.at.play ?? 0, P.PLAY_STEPS - 1), step = steps[at];
      const change = (i, o, again) => put((data) => P.writeStep(data, i, { ...P.readStep(data, i), ...o }), again);
      const track = (t, o) => { const now = P.readStep(ws.playChain.data, at).tracks; change(at, { tracks: now.map((x, k) => (k === t ? { ...x, ...o } : x)) }, false); };
      const swap = (a, b) => put((data) => { const [x, y] = [P.readStep(data, a), P.readStep(data, b)]; P.writeStep(data, a, y); P.writeStep(data, b, x); });
      box.append(card(null, h('div.params', field('Folder', text(P.FOLDER, P.folderOf(d), (v) => put((data) => P.setFolder(data, v), false), 'Folder of the MIDI files'), `As the ${W.NAME} writes it. It sets this itself when you choose files with GET`))));
      box.append(card(`Outputs of step ${at + 1}: ${named(step)}`, h('div.row', field('Step', select(steps.map((s, i) => [i, `${n3(i)} ${named(s)}`]), at, (i) => { w.at.play = i; render(); }, { 'aria-label': 'Step' })), button('Same for all steps', () => put((data) => { for (let i = 0; i < P.PLAY_STEPS; i++) P.writeStep(data, i, { ...P.readStep(data, i), tracks: step.tracks }); }))),
        table(['Channel', ...step.tracks.map((_, t) => String(t + 1))], [
          [h('span', { title: 'The port of the MIDI output' }, 'Port'), ...step.tracks.map((x, t) => select(P.PORTS, x.port, (v) => track(t, { port: v }), { 'aria-label': `Channel ${t + 1} port` }))],
          [h('span', { title: 'The channel plays the sounds of the unit' }, 'Internal'), ...step.tracks.map((x, t) => check(x.internal, (v) => track(t, { internal: v }), `Channel ${t + 1} internal`))],
          [h('span', { title: 'The channel goes to the MIDI output' }, 'External'), ...step.tracks.map((x, t) => check(x.external, (v) => track(t, { external: v }), `Channel ${t + 1} external`))],
        ])));
      box.append(card('Steps', table(['Step', 'Does', 'File', ''], steps.map((s, i) => [n3(i), select(P.DOES, s.does, (v) => change(i, { does: v }), { 'aria-label': `Step ${i + 1}` }),
        s.does === 3 ? text(P.FILE_NAME, s.name, (v) => change(i, { name: v }, false), `File of step ${i + 1}`) : '',
        h('td.row.slot-btns', button('Outputs', () => { w.at.play = i; render(); }, { title: 'Show its outputs above' }), button(['arrow-up'], () => swap(i, i - 1), { disabled: !i, title: 'Move up' }), button(['arrow-down'], () => swap(i, i + 1), { disabled: i === P.PLAY_STEPS - 1, title: 'Move down' }))]))));
      return saved;
    }, chainUndo(g));
  }
  return { playPage };
}
