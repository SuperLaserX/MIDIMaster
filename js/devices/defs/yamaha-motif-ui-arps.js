// Yamaha Motif ES line: the Arpeggios page: the 256 user arpeggios of the open files (yamaha-motif-arps.js): name, category, time signature, their
// four tracks with notes in the note editors, and measures of a song track or phrase as a track.

import { h, toast, confirmDialog, formDialog, shortNote, badge } from '../../core/ui/dom.js';
import { card, button, field, select, number, text } from './yamaha-disk-ui.js';
import { METERS } from './yamaha-qy700-ui-tracks.js';
import { toGroove } from './yamaha-qy700-work.js';
import { fromGroove } from './yamaha-remix-work.js';
import { sortEvents } from '../generic/groove/model.js';
import { noteText } from './yamaha-motif-show.js';
import { watchUndo } from '../generic/groove/undo.js';
import { PAGE_UNDO } from './yamaha-item-undo.js';
import * as FILES from './yamaha-motif-files.js';
import * as ARPS from './yamaha-motif-arps.js';

const NOTES = Array.from({ length: 128 }, (_, k) => [k, noteText(k)]), HELD = 60; // the lowest held key stands at C3 in the note editors
const lengthOf = (a) => a.measures * FILES.meterTicks(a.meter);
/** The four tracks of an arpeggio as a pattern of the note editors. isDrums(category): of drum arpeggios. */
export function arpPattern(a, tempo = 120, isDrums = (category) => category === 15) {
  const m = FILES.meterOf(a.meter);
  return sortEvents({ name: a.name, ppq: FILES.PPQ, timeSig: [m.num, m.den], tempo, swing: 0.5, length: lengthOf(a),
    parts: a.tracks.map((t, i) => ({ key: `t${i}`, label: `Track ${i + 1}`, channel: 0, ...(isDrums(a.category) && t?.type === 'fixed' ? { kind: 'drum', kit: '63/0' } : { kind: 'melodic' }), sound: { label: ARPS.TYPES.find(([k]) => k === (t?.type ?? 'normal'))[1] } })),
    events: a.tracks.flatMap((t, i) => (t?.events ?? []).filter((e) => e.tick < lengthOf(a)).map((e) => toGroove(e.note !== undefined && t.type === 'normal' ? { ...e, note: Math.min(127, e.note + HELD) } : e, `t${i}`))) });
}
/** The arpeggio with the notes of such a pattern. */
export function withPattern(a, p) {
  const measures = Math.max(1, Math.min(ARPS.MOST_MEASURES, Math.round(p.length / FILES.meterTicks(a.meter)))), length = measures * FILES.meterTicks(a.meter);
  return ARPS.change(a, { measures, tracks: a.tracks.map((t, i) => {
    const type = t?.type ?? 'normal', events = p.events.filter((e) => e.part === `t${i}` && e.tick < length).map(fromGroove).map((e) => (e.note !== undefined && type === 'normal' ? { ...e, note: Math.max(0, Math.min(ARPS.LIST - 1, e.note - HELD)) } : e)).sort((x, y) => x.tick - y.tick || (x.note !== undefined) - (y.note !== undefined));
    return events.length || t ? { type, length, events } : null;
  }) });
}
const TYPE_NOTE = 'Normal: a key you hold, C3 is the lowest one. Fixed: always this note, for drums. Original notes: this note, moved with the chord you hold.';

export function motifArpsPage({ F, A, W }, { work, mark, refresh, filesPage, savedBadge, openFiles, REAL_DISK }, { grooveOf, groovePane }) {
  /** One undo for the arpeggios: every edit makes a new list, and a step shows the arpeggio it changed. */
  function arpsUndo(g) {
    const w = work(g);
    let made = w.arpsUndo?.made ?? 0;
    const undo = watchUndo({ keep: (w.arpsUndo ??= {}), id: () => w.ws, busy: () => !!w.pane?.recording, same: (a, b) => !!a && !!b && a.list === b.list, size: (x) => x.list.length * 8,
      read: () => ({ list: w.ws.arpeggios, at: w.at.arp, n: w.arpsUndo.made = ++made }), carry(old, now) { now.at = old.at; now.n = old.n; },
      write(x, was) { w.ws.arpeggios = x.list; w.ws.changed = true; w.at.arp = (x.n < was.n ? was : x).at; mark(g, 'arpeggios'); refresh(g); } });
    return { undo, item: () => w.ws };
  }

  function arpsPage(root, g) {
    return filesPage(root, g, (box, render, undo) => {
      const w = work(g), ws = w.ws, saved = savedBadge(g, 'arpeggios'), at = w.at;
      at.arp ??= ws.arpeggios[0]?.no ?? 0;
      const find = (no) => ws.arpeggios.find((a) => a.no === no) ?? null, keep = (no, a) => { ws.arpeggios = [...ws.arpeggios.filter((x) => x.no !== no), ...(a ? [a] : [])].sort((x, y) => x.no - y.no); ws.changed = true; mark(g, 'arpeggios'); };
      const no = at.arp, a = find(no), put = (o) => { keep(no, A.change(find(no), o)); render(); }, used = A.memoryUsed(ws.arpeggios);
      const labelOf = (i) => { const x = find(i); return x ? A.label(x) : `${String(i + 1).padStart(3, '0')} (empty)`; }, all = Array.from({ length: A.ARPS }, (_, i) => [i, labelOf(i)]), go = (i) => { at.arp = i; render(); };
      box.append(h('div.obj-top', h('div.row', h('h2', 'Arpeggios'), undo, select(all, no, go, { 'aria-label': 'User arpeggio' }), button(['chevron-left'], () => go(Math.max(0, no - 1)), { title: 'Previous' }), button(['chevron-right'], () => go(Math.min(A.ARPS - 1, no + 1)), { title: 'Next' }), saved.el,
        a ? null : button('New arpeggio', () => { keep(no, A.newArp(no)); render(); }),
        a ? field('Copy to', select([[-1, '...'], ...all.filter(([i]) => i !== no)], -1, async (to) => { if (find(to) && !(await confirmDialog('Copy the arpeggio', `It replaces ${labelOf(to)}.`, 'Copy', true))) { render(); return; } keep(to, { ...find(no), no: to }); go(to); })) : null,
        a ? button(['xmark'], async () => { if (await confirmDialog('Delete the arpeggio', `Delete ${labelOf(no)}?`, 'Delete', true)) { keep(no, null); render(); } }, { title: 'Delete this arpeggio' }) : null,
        button('Open files', () => openFiles(g)), REAL_DISK()),
      shortNote(`${F.KINDS.includes('arpeggios') ? `The 256 user arpeggios of a .${F.extensions('all')[0]} or .${F.extensions('arpeggios')[0]} file, not live. Save them on the Files page (.${F.extensions('arpeggios')[0]} holds the arpeggios only).` : `The 256 user arpeggios of a .${F.extensions('all')[0]} file, not live. Save them with everything on the Files page.`} Voices, performances and mixings choose them in the arpeggio bank User.`),
      used === null ? badge('more than the unit holds', 'bad') : h('span.small.muted', `${ws.arpeggios.length} of ${A.ARPS} arpeggios, ${used}% of their memory`)));
      if (!a) { box.append(h('div.empty', 'This user arpeggio is empty.')); return saved; }

      const places = h('span'), showPlaces = () => { const n = A.placesOf(find(no)); places.replaceChildren(badge(`${n} of ${A.LIST} notes and keys`, n > A.LIST ? 'bad' : '', { title: `One arpeggio takes ${A.LIST} different notes and held keys. With more it can not be saved.` })); };
      showPlaces();
      const takeFrom = async () => {
        const sources = [...ws.songs.flatMap((x) => x.tracks.slice(0, 16).map((t, i) => ({ t, label: `Song ${W.itemLabel('songs', x)}, track ${i + 1}`, song: x })).filter((s) => s.t.length)), ...ws.styles.flatMap((x) => x.phrases.map((t, i) => ({ t, label: `Pattern ${W.itemLabel('styles', x)}, phrase ${i + 1} ${t.length ? W.userPhrase(x, i)?.name ?? '' : ''}`, style: x, i })).filter((s) => s.t.length))];
        if (!sources.length) { toast('No song or pattern with notes is open.', 'warn'); return; }
        const r = await formDialog('Take notes', [{ key: 's', label: 'From', type: 'select', value: 0, options: sources.map((s, i) => ({ value: i, label: s.label })) }, { key: 'm', label: 'First measure', type: 'number', value: 1, min: 1, max: 999 },
          { key: 't', label: 'To track', type: 'select', value: 0, options: [0, 1, 2, 3].map((i) => ({ value: i, label: String(i + 1) })) }, { key: 'k', label: 'Type', type: 'select', value: 'normal', options: A.TYPES.map(([value, label]) => ({ value, label })) }], 'Take', `Takes ${a.measures} measure${a.measures > 1 ? 's' : ''}, the length of this arpeggio. ${TYPE_NOTE}`);
        if (!r) return;
        const s = sources[Number(r.s)], from = Math.max(0, (Number(r.m) || 1) - 1), ph = s.style ? W.userPhrase(s.style, s.i) : null;
        const events = ph ? ph.events : F.readTrack(s.t).events, tick = ph ? from * F.meterTicks(ph.meter) : W.tickOf(W.readMeterTrack(s.song).items, { measure: from, beat: 0 });
        const track = A.takeTrack(events, tick, lengthOf(a), r.k);
        if (!track.events.length) { toast('There are no notes in these measures.', 'warn'); return; }
        put({ tracks: a.tracks.map((t, i) => (i === Number(r.t) ? track : t)) });
      };
      const retype = (i, type) => { const t = a.tracks[i]; put({ tracks: a.tracks.map((x, k) => (k !== i ? x : t ? A.retype(t, type, a.root) : { type, length: lengthOf(a), events: [] })) }); };
      box.append(card('Arpeggio', h('div.params', field('Name', text(A.NAME, a.name, (v) => put({ name: v }), 'Arpeggio name')), field('Category', select(A.CATEGORIES, a.category, (v) => put({ category: v }), { 'aria-label': 'Category' })),
        field('Time signature', select(METERS, a.meter, (v) => { const length = a.measures * F.meterTicks(v); put({ meter: v, tracks: a.tracks.map((t) => t && { ...t, length, events: t.events.filter((e) => e.tick < length) }) }); }, { 'aria-label': 'Time signature' })),
        field('Measures', number(a.measures, 1, A.MOST_MEASURES, (v) => { const length = v * F.meterTicks(a.meter); put({ measures: v, tracks: a.tracks.map((t) => t && { ...t, length, events: t.events.filter((e) => e.tick < length) }) }); }, { 'aria-label': 'Measures' })),
        field('Original notes root', select(NOTES, a.root, (v) => put({ root: v }), { 'aria-label': 'Original notes root' }), 'The chord root the notes of the type "Original notes" were played with')),
      h('div.params', a.tracks.map((t, i) => field(`Track ${i + 1}`, select(A.TYPES, t?.type ?? 'normal', (v) => retype(i, v), { 'aria-label': `Track ${i + 1} type` })))), h('div.row', button('Take notes from a song or pattern', takeFrom), places), h('p.small.muted', TYPE_NOTE)));
      let now = null;
      const keys = (at.arpKeys ??= {}), pane = w.pane = groovePane(g, (keys[no] ??= {}), grooveOf(g, { label: A.label(a), maxBars: A.MOST_MEASURES, open: () => (now ??= arpPattern(find(no), 120, A.isDrums)), keep: (p) => { now = p; keep(no, withPattern(find(no), p)); showPlaces(); }, undo: PAGE_UNDO }));
      box.append(card('Notes', pane.el));
      return { destroy() { w.pane = null; pane.destroy(); saved.destroy?.(); } };
    }, arpsUndo(g));
  }
  return { arpsPage };
}
