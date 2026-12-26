// The page Pads of the drumlogue: its eleven parts to play with the mouse.
import { h, shortNote } from '../../core/ui/dom.js';
import { objectApi } from '../generic/objects.js';
import { PARTS, AT, EACH, NAME } from './korg-drumlogue-data.js';

/** The note for a part: its own on one channel, its own channel when each part has one. */
export const noteOf = (d, channel, part, note = 60) => (d?.[AT.mode] === EACH ? [(channel + part) & 15, note] : [channel, PARTS[part].note]);
export function padsPage(root, g, obj) {
  const view = { velocity: 100 };
  const play = (n, on) => { if (!g.connected) return; const [c, note] = noteOf(g.objectData?.[obj.key], (g.channel ?? 0) & 15, n); objectApi(g, obj).send([[(on ? 0x90 : 0x80) | c, note, on ? view.velocity : 0]]); };
  let down = -1; const up = () => { if (down >= 0) play(down, false); down = -1; };
  const hit = (n) => ({ disabled: !g.connected, title: `Play the ${PARTS[n].label}`, onpointerdown: () => { up(); down = n; play(n, true); }, onkeydown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { play(n, true); play(n, false); } } });
  root.append(h('div.obj-top', h('h1', 'Pads')), h('div.col', shortNote(`The parts of the ${NAME}.`),
    h('label.row', 'Velocity', h('input', { type: 'range', min: 1, max: 127, value: view.velocity, oninput: (e) => { view.velocity = Number(e.target.value); } })),
    h('div.row', PARTS.map((p, n) => h('button.btn', hit(n), p.label)))));
  window.addEventListener('pointerup', up);
  return { destroy() { up(); window.removeEventListener('pointerup', up); } };
}
