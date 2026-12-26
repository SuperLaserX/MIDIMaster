// Yamaha SU700: the Mixer and Effects pages: the values of the tracks and the three effects, in the state the song starts with and in its
// eight scenes (songs on disk).

import { h, confirmDialog } from '../../core/ui/dom.js';
import { card, button, field, select, number, table } from './yamaha-disk-ui.js';
import * as F from './yamaha-su700-files.js';
import * as P from './yamaha-su700-params.js';
import * as W from './yamaha-su700-work.js';
import { work, mark, filesPage, songHead, tabs } from './yamaha-su700-ui.js';

/** Which state of the song the page shows, and the scenes: storing and deleting them. */
function scenes(g, item, redraw) {
  const w = work(g), { song } = item, s = w.scene, has = (i) => W.hasScene(item, i);
  const label = (i) => (i === 0 ? `Start of the song${has(0) ? ' (scene T)' : ''}` : P.SCENES[i][1]);
  const free = Array.from({ length: F.SCENES }, (_, i) => i).filter((i) => !has(i));
  const store = async (to) => { if (to === 0) song.used[0] = 1; else W.copyScene(item, s, to); w.scene = to; mark(g, item); redraw(); };
  return h('div.row', field('Values of', select(Array.from({ length: F.SCENES }, (_, i) => i).filter((i) => i === 0 || song.scenes[i]).map((i) => [i, label(i)]), s, (v) => { w.scene = v; redraw(); }, { 'aria-label': 'Values of' })),
    free.length ? field('Store as', select([[-1, '(choose)'], ...free.filter((i) => i || s === 0).map((i) => P.SCENES[i])], -1, (v) => { if (v >= 0) store(v); }, { 'aria-label': 'Store as scene' }), 'Copies these values and effects into a scene. Scene T is the start of the song.') : null,
    has(s) ? button(`Delete ${P.SCENES[s][1]}`, async () => { if (await confirmDialog(`Delete ${P.SCENES[s][1]}`, s ? 'Its values and effects are removed.' : 'The start values stay; scene T is empty.', 'Delete', true)) { W.deleteScene(item, s); if (s) w.scene = 0; mark(g, item); redraw(); } }) : null,
    h('span.small.muted', 'A scene holds every value of this page and the Effects page.'));
}
const panel = (p, v, set, label) => (p.options ? select(p.options, v, set, { 'aria-label': label }) : number(v - (p.zero ?? 0), p.min - (p.zero ?? 0), p.max - (p.zero ?? 0), (x) => set(x + (p.zero ?? 0)), { 'aria-label': label, title: p.key === 'pan' ? '-64 (left) to 63 (right)' : `${p.min - (p.zero ?? 0)} to ${p.max - (p.zero ?? 0)}` }));

export function mixerPage(root, g) {
  return filesPage(root, g, (box, render, undo) => {
    const head = songHead(g, 'Mixer', undo), { item } = head;
    box.append(head.el);
    if (!item) return null;
    const w = work(g), s = w.scene, scene = item.song.scenes[s], fx = item.song.effects[s], used = W.usedTracks(item), done = () => mark(g, item);
    box.append(card(null, scenes(g, item, render)), tabs(g, 'mixer', [...P.GROUPS.map((k) => [k, k]), ['bus', 'Master, audio in']], render));
    const group = w.tabs.mixer;
    if (group === 'bus') {
      const bus = (no, name, muteAt) => card(name, h('div.params', field('On', h('input', { type: 'checkbox', checked: !scene[muteAt], 'aria-label': `${name} on`, onchange: (e) => { scene[muteAt] = e.target.checked ? 0 : 1; done(); } })),
        P.BUS.filter((b) => no === 1 || !b.master).map((b) => { const r = F.effectOf(fx, no), zero = b.text ? 64 : 0; return field(b.label, b.options ? select(b.options, r[b.at], (v) => { r[b.at] = v; done(); }, { 'aria-label': `${name} ${b.label}` }) : number(r[b.at] - zero, b.min - zero, b.max - zero, (v) => { r[b.at] = v + zero; done(); }, { 'aria-label': `${name} ${b.label}` })); }),
        no === 2 ? [1, 2, 3].map((i) => field(`Effect ${i} send`, number(F.effectOf(fx, no)[i], 0, 127, (v) => { F.effectOf(fx, no)[i] = v; done(); }, { 'aria-label': `${name} effect ${i} send` }))) : null));
      box.append(bus(1, 'Master', F.MASTER_MUTE), bus(2, 'Audio in', F.AUDIO_MUTE));
      return head;
    }
    if (!used.length) { box.append(card(null, h('p.small.muted', 'No track has a sample yet: add them on the Samples page.'))); return head; }
    const list = P.PARAMS.filter((p) => p.group === group), name = (t) => `${F.trackName(t)} ${F.sampleName(item.song.tracks[t]).trimEnd()}`;
    const cells = (t) => list.map((p) => (p.only && p.only !== F.kindOf(t) ? '' : panel(p, W.valueOf(item, s, t, p.key), (v) => { W.setValue(item, s, t, p.key, v); done(); }, `${F.trackName(t)} ${p.label}`)));
    const mix = group === 'Mix', type = (i) => P.EFFECTS[F.slotOf(fx, i)[1]]?.[1] ?? '';
    box.append(card(null, table(['Track', ...(mix ? ['On'] : []), ...list.map((p) => [p.label, p.title ?? '']), ...(mix ? [0, 1, 2].map((i) => [`Effect ${i + 1} send`, type(i)]) : [])], used.map((t) => {
      const r = F.effectOf(fx, t + F.FIRST_TRACK);
      return [name(t), ...(mix ? [h('input', { type: 'checkbox', checked: !W.valueOf(item, s, t, 'mute'), 'aria-label': `${F.trackName(t)} on`, onchange: (e) => { W.setValue(item, s, t, 'mute', e.target.checked ? 0 : 1); done(); } })] : []), ...cells(t),
        ...(mix ? [1, 2, 3].map((i) => number(r[i], 0, 127, (v) => { r[i] = v; done(); }, { 'aria-label': `${F.trackName(t)} effect ${i} send` })) : [])];
    }))));
    return head;
  }, 'mixer');
}

export function effectsPage(root, g) {
  return filesPage(root, g, (box, render, undo) => {
    const head = songHead(g, 'Effects', undo), { item } = head;
    box.append(head.el);
    if (!item) return null;
    const w = work(g), fx = item.song.effects[w.scene], done = () => mark(g, item);
    box.append(card(null, scenes(g, item, render)));
    for (let i = 0; i < F.SLOTS; i++) {
      const b = F.slotOf(fx, i), type = b[P.SLOT.type], def = P.EFFECTS[type], num = (label, at, zero = 0, title = '') => field(label, number(b[at] - zero, -zero, 127 - zero, (v) => { b[at] = v + zero; done(); }, { 'aria-label': `Effect ${i + 1} ${label}` }), title);
      box.append(card(`Effect ${i + 1}`, h('div.row', field('Type', select(P.EFFECTS.map((e, n) => [n, `${e[1]} (${e[0]})`]), type, (v) => { P.setEffect(b, v); done(); render(); }, { 'aria-label': `Effect ${i + 1} type` }))),
        h('div.params', (def?.[3] ?? []).map((p, k) => { const at = P.SLOT.values + k, options = P.effectOptions(p); return field(p[0], select(options ?? Array.from({ length: p[3] - p[2] + 1 }, (_, n) => [p[2] + n, P.effectText(p, p[2] + n)]), b[at], (v) => { b[at] = v; done(); }, { 'aria-label': `Effect ${i + 1} ${p[0]}` }), p[1]); }),
          num('Level', P.SLOT.level), num('Pan', P.SLOT.pan, 64, '-64 (left) to 63 (right)'), i === 0 ? num('To effect 2', P.SLOT.sends[0]) : null, i < 2 ? num('To effect 3', P.SLOT.sends[1]) : null)));
    }
    return head;
  }, 'effects');
}
