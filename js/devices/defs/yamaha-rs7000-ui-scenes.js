// Yamaha RS7000: the Scenes tab of the Song and Pattern pages (its five scene memories and five mute memories) and the list of scenes and
// mutes a song or chain calls up while it plays.

import { h, toast, confirmDialog } from '../../core/ui/dom.js';
import { card, button, select, number, table } from './yamaha-disk-ui.js';
import { entries, measureInput } from './yamaha-remix-ui-song.js';
import * as F from './yamaha-rs7000-files.js';
import * as S from './yamaha-rs7000-setup.js';
import * as W from './yamaha-rs7000-work.js';
import * as UI from './yamaha-rs7000-ui.js';

const FIVE = [0, 1, 2, 3, 4], TRACKS = Array.from({ length: 16 }, (_, t) => t);
/** Which tracks are muted: a box for each. */
const muteCells = (bits, label, set) => TRACKS.map((t) => h('input', { type: 'checkbox', checked: !!(bits >> t & 1), 'aria-label': `${label}, track ${t + 1} muted`, onchange: (e) => set(e.target.checked ? bits | 1 << t : bits & ~(1 << t)) }));

export function scenes(g, item, redraw) {
  const isStyle = W.isStyle(item), D = W.fieldsOf(item), word = isStyle ? 'style' : 'song';
  item.scenes ??= FIVE.map(() => null);
  const done = () => { UI.mark(g, item); redraw(); };
  const store = async (i) => {
    if (item.scenes[i] && !(await confirmDialog('Store the scene', `It replaces scene ${i + 1}.`, 'Store', true))) return;
    item.scenes[i] = S.makeScene(item.setup, isStyle, item.scenes[i] ? { transpose: S.getField(item.scenes[i], S.SCENE.transpose), mutes: S.getField(item.scenes[i], S.SCENE.mutes) } : {}); done(); toast(`Scene ${i + 1} holds the ${word} as it is now`, 'good');
  };
  const use = async (i) => { if (!(await confirmDialog(`Use scene ${i + 1}`, `It replaces the tempo, play effects, MIDI delay${isStyle ? ', grid groove and sections' : ' and grid groove'} of this ${word}.`, 'Use', true))) return; S.useScene(item.setup, isStyle, item.scenes[i]); W.forget(item); done(); };
  const rows = FIVE.map((i) => {
    const b = item.scenes[i], put = (d, v) => { S.setField(b, d, 0, v); UI.mark(g, item); };
    if (!b) return [`Scene ${i + 1}`, 'Empty', '', h('td.row.slot-btns', button('Store', () => store(i), { title: `Keep the ${word} as it is now as this scene` }))];
    return [`Scene ${i + 1}`, number(S.getField(b, S.SCENE.tempo) / 10, 25, 300, (v) => put(S.SCENE.tempo, Math.round(v * 10)), { step: 0.1, 'aria-label': `Scene ${i + 1} tempo` }),
      select(S.TRANSPOSE, S.getField(b, S.SCENE.transpose), (v) => put(S.SCENE.transpose, v), { 'aria-label': `Scene ${i + 1} transpose` }),
      h('td.row.slot-btns', button('Store', () => store(i), { title: `Replace it with the ${word} as it is now` }), button('Use', () => use(i), { title: `Put it into this ${word}` }), button(['xmark'], () => { item.scenes[i] = null; done(); }, { title: 'Clear this scene', 'aria-label': `Clear scene ${i + 1}` }))];
  });
  const muted = [...FIVE.map((i) => [`Mute ${i + 1}`, S.getField(item.setup, D.mutes, i), (v) => { S.setField(item.setup, D.mutes, i, v); done(); }]),
    ...FIVE.filter((i) => item.scenes[i]).map((i) => [`Scene ${i + 1}`, S.getField(item.scenes[i], S.SCENE.mutes), (v) => { S.setField(item.scenes[i], S.SCENE.mutes, 0, v); done(); }])];
  return [
    card('Scene memories', h('p.small.muted', `A scene keeps the tempo, transpose, muted tracks, play effects, MIDI delay${isStyle ? ', grid groove and the 16 sections' : ' and grid groove'}.`), table(['Scene', 'Tempo', 'Transpose', ''], rows)),
    card('Muted tracks', h('p.small.muted', 'A tick mutes the track.'), table(['Memory', ...TRACKS.map((t) => String(t + 1))], muted.map(([l, bits, set]) => [l, ...muteCells(bits, l, set)]))),
    ...(isStyle ? [] : [sceneEvents(g, item, redraw)]),
  ];
}

const CALLS = [...FIVE.map((i) => [`scene/${i}`, `Scene ${i + 1}`]), ...FIVE.map((i) => [`mute/${i}`, `Mute ${i + 1}`]), ...F.MUTES.map(([v, l]) => [`mute/${v}`, l]), ['tracks', 'These tracks muted']];
/** What a song or chain calls up, and when. The measures of a chain are counted as 4/4. */
export function sceneEvents(g, x, redraw) {
  const meters = x.setup ? W.readMeterTrack(x).items : [], list = W.sceneEvents(x);
  const put = (l) => { W.setSceneEvents(x, l); UI.mark(g, x); redraw(); }, change = (i, o) => put(list.map((e, k) => (k === i ? { ...e, ...o } : e)));
  const call = (key) => { const [kind, v] = key.split('/'); return { kind, value: Number(v ?? 0) }; };
  return entries('Scenes and mutes', `What the ${x.setup ? 'song' : 'chain'} calls up while it plays.${x.setup ? '' : ' Measures are counted as 4/4.'}`, ['Measure', 'Beat', 'Clock', 'Calls up', ''], list.map((e, i) => {
    const at = W.placeOf(meters, e.tick), m = F.meterOf(W.meterAt(meters, at.measure)), move = (o) => change(i, { tick: W.tickOf(meters, { ...at, ...o }) });
    return { cells: [measureInput(at.measure, (v) => move({ measure: v })), number(at.beat + 1, 1, m.num, (v) => move({ beat: v - 1 }), { 'aria-label': 'Beat' }), number(at.clock, 0, (F.PPQ * 4) / m.den - 1, (v) => move({ clock: v }), { 'aria-label': 'Clock' }),
      select(CALLS, e.kind === 'tracks' ? 'tracks' : `${e.kind}/${e.value}`, (k) => change(i, call(k)), { 'aria-label': 'Calls up' }),
      e.kind === 'tracks' ? h('span.row', muteCells(e.value, 'Event', (v) => change(i, { value: v })).map((c, t) => h('label.small', { title: `Track ${t + 1}` }, c, String(t + 1)))) : ''],
      remove: () => put(list.filter((_, k) => k !== i)) };
  }), () => { const last = list.at(-1), at = last ? W.placeOf(meters, last.tick).measure + 1 : 0; put([...list, { tick: W.tickOf(meters, { measure: at, beat: 0 }), kind: 'scene', value: 0 }]); });
}
