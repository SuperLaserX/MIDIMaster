// Yamaha DTX900: the Stack / alternate page: every note that each pad of the kit plays (yamaha-dtx900-events.js). Notes of one step sound together (stack),
// each new hit plays the next step (alternate). Changes go to the kit on the unit at once.
import { h, toast, confirmDialog, shortNote } from '../../core/ui/dom.js';
import { card, button, field, select, number, table } from './yamaha-disk-ui.js';
import { sendOut } from '../generic/objects.js';
import { noteText } from './yamaha-motif-show.js';
import { F, EVENTS_AT, KEYS, FIRST_NOTE, init, keyAt, voiceName } from './yamaha-dtx900-params.js';
import { SOURCES, upTo } from './yamaha-dtx900-labels.js';
import * as E from './yamaha-dtx900-events.js';

const NOTES = upTo(128, (n) => [n, noteText(n)]), CHANNELS = upTo(16, (i) => [i, String(i + 1)]), STEPS = 100, GATE = 127;
const SHOW = new WeakMap(); // the open device -> the pad shown
/** The voice that a note plays in this kit. */
function voiceOf(d, e) {
  const k = e.note - FIRST_NOTE; if (e.channel !== 9 || k < 0 || k >= KEYS) return '';
  const at = keyAt(k); return voiceName(d[at], d[at + 1], d[at + 2]);
}
export function stackPage(root, g) {
  const box = h('div.obj-page'); root.append(box);
  let mine = false;
  const data = () => g.objectData.kit ?? init('kit');
  function put(all, words) {
    if (E.total(all) > E.MAX) { toast(`A kit holds ${E.MAX} notes for all pads.`, 'warn'); return; }
    const d = Uint8Array.from(data()); d.set(E.write(all), EVENTS_AT);
    mine = true; g.setObjectData('kit', d); mine = false;
    if (g.connected || g.demo) sendOut(g, F.bulk(g.ctx, [0x16, 0, 0], d.subarray(EVENTS_AT, EVENTS_AT + E.SIZE)), 'dtx-stack');
    if (words) toast(words, 'good', 2000);
    render();
  }
  function render() {
    const d = data(), all = E.read(d.subarray(EVENTS_AT)), s = SHOW.get(g) ?? 0, list = [...all[s]].sort((a, b) => a.step - b.step), total = E.total(all), steps = new Set(list.map((e) => e.step)).size;
    const change = (i, x) => { const l = list.map((e, k) => (k === i ? { ...e, ...x } : e)); put(all.map((q, k) => (k === s ? l : q))); }, setList = (l, words) => put(all.map((q, k) => (k === s ? l : q)), words);
    const show = (n) => { SHOW.set(g, n); render(); };
    box.replaceChildren(
      h('div.obj-top', h('div.row', field('Pad', select(SOURCES.map((t, i) => [i, all[i].length > 1 ? `${t} (${all[i].length} notes)` : t]), s, show, { 'aria-label': 'Pad' })),
        button(['chevron-left'], () => show((s + E.SOURCE_COUNT - 1) % E.SOURCE_COUNT), { title: 'Previous pad' }), button(['chevron-right'], () => show((s + 1) % E.SOURCE_COUNT), { title: 'Next pad' }),
        h('span.small.muted', `${total} of ${E.MAX} notes used in the kit`)),
      shortNote('Notes of one step sound together. Each hit plays the next step. Live over MIDI; store the kit on the unit to keep it.')),
      card(SOURCES[s], list.length ? table(['Step', 'Note', 'Voice', 'Channel', ['Gate time', 'How long the note is held'], 'Lowest velocity', 'Highest velocity', ''], list.map((e, i) => [
        number(e.step + 1, 1, STEPS, (v) => change(i, { step: v - 1 }), { 'aria-label': 'Step' }), select(NOTES, e.note, (v) => change(i, { note: v }), { 'aria-label': 'Note' }), voiceOf(d, e),
        select(CHANNELS, e.channel, (v) => change(i, { channel: v }), { 'aria-label': 'Channel' }), h('span.row', number(e.gate / 10, 0, GATE / 10, (v) => change(i, { gate: Math.round(v * 10) }), { step: 0.1, 'aria-label': 'Gate time in seconds' }), ' s'),
        number(e.low, 0, 127, (v) => change(i, { low: v, high: Math.max(v, e.high) }), { 'aria-label': 'Lowest velocity' }), number(e.high, 0, 127, (v) => change(i, { high: v, low: Math.min(v, e.low) }), { 'aria-label': 'Highest velocity' }),
        button(['xmark'], () => setList(list.filter((_, k) => k !== i)), { title: 'Remove this note' })])) : h('div.empty', 'This pad plays no note.'),
      h('div.row.slot-btns',
        button(['plus', 'Add to stack'], () => setList([...list, E.newEvent(list.at(-1)?.note ?? 38, list.at(-1)?.step ?? 0)]), { title: 'A note that sounds with the last step' }),
        button(['plus', 'Add a step'], () => setList([...list, E.newEvent(list.at(-1)?.note ?? 38, list.length ? list.at(-1).step + 1 : 0)]), { title: 'A note for the next hit' }),
        field('Copy to', select([[-1, '...'], ...SOURCES.map((t, i) => [i, t]).filter(([i]) => i !== s)], -1, async (to) => {
          if (all[to].length > 1 && !(await confirmDialog('Copy the notes', `They replace the ${all[to].length} notes of ${SOURCES[to]}.`, 'Copy'))) { render(); return; }
          put(all.map((q, k) => (k === to ? list.map((e) => ({ ...e })) : q)), `Copied to ${SOURCES[to]}.`);
        }, { 'aria-label': 'Copy to pad' })),
        h('span.small.muted', steps > 1 ? `${steps} steps` : ''))),
    );
  }
  const off = g.on('object', (key) => { if (key === 'kit' && !mine) render(); });
  render();
  return { destroy() { off?.(); } };
}
