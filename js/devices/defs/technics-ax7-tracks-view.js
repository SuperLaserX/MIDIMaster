// The page "Tracks" of the Technics SX-AX7, AX5 and AX3: the tracks of the sequencer as lists of events. It edits the data of the Sequencer
// page, whose Send writes it to the unit. The format: technics-ax7-sequence.js.
import { h, clear, toast, confirmDialog, downloadBlob, safeFileName, shortNote } from '../../core/ui/dom.js';
import { eventList, posText, parsePos } from '../../core/ui/eventlist.js';
import { icon } from '../../core/ui/icons.js';
import { needsConnection, objectApi, loadObject, sendOut } from '../generic/objects.js';
import { beforeWrite } from '../generic/beforewrite.js';
import { editState, stepBack, stepOn, noteSent } from '../generic/edits.js';
import * as S from './technics-ax7-sequence.js';

const shownTrack = new WeakMap(), CTL = { 0x80: 'Pitch bend (64 is the centre)', 0x81: 'Modulation' };
const isList = (e) => e.note !== undefined || CTL[e.bytes[0]];
/** Events for the shared list (a wheel is a value there) and back. */
export const toList = (events, part) => events.filter(isList).map((e) => (e.note !== undefined ? { ...e, part } : { part, tick: e.tick, ctl: e.bytes[0], value: e.bytes[1], n: e.n }));
export const fromList = (list) => list.map(({ part: _p, ...e }) => (e.ctl === undefined ? { ...e, note: Math.max(S.LOW, Math.min(S.HIGH, e.note)) } : { tick: e.tick, n: e.n, bytes: [e.ctl, e.value] }));

export function tracksView(root, g, { md, obj, channels }) {
  let alive = true, own = false;
  const list = S.trackSettings(md), tracks = S.tracksOf(md);
  const data = () => (g.objectData[obj.key] ??= obj.init()), steps = () => editState(g, obj, data(), { fresh: !g.loadedKeys?.has(obj.key) });
  let now = shownTrack.get(g) ?? tracks[0].key;
  const plainFlag = () => (now === 2 ? 0 : 0x80); // a bit that the unit writes with a velocity, except in the Accomp track; it changes nothing that is heard
  const put = (d) => { own = true; try { g.setObjectData(obj.key, d, { edit: true, key: null, sent: false }); } finally { own = false; } render(); };
  const store = (track, items) => { const d = S.withTrack(md, data(), track, items); if (d) put(d); else { toast(`The ${S.TRACKS[track].label} track has no room for this: ${S.roomOf(md, track)} bytes are the most.`, 'warn', 6000); render(); } };
  const step = (go) => { const E = steps(), x = E && go(E, data()); if (!x) return; own = true; g.objectData[obj.key] = x; g.emit?.('object', obj.key); own = false; render(); };
  const read = () => { if (needsConnection(g, { both: true, what: 'Tracks' })) loadObject(g, obj).catch((err) => g.error(err, 'Tracks')); };
  async function send() {
    if (!needsConnection(g, { what: 'Tracks' })) return; const { label, question, build } = obj.sendAll, d = data();
    if (!(await confirmDialog(label, question(d, g.ctx), 'Send', true))) return; const out = build(d, g.ctx); if (!(await beforeWrite(g, obj, out)) || !alive) return;
    sendOut(g, out, obj.key); const E = steps(); if (E) noteSent(E, d); toast('Sequencer sent', 'good');
  }
  function render() { if (!alive) return; const top = root.scrollTop; draw(); root.scrollTop = top; }
  function draw() {
    steps(); clear(root); const d = data(), track = S.TRACKS[now], items = S.trackOf(md, d, now), E = g.edits?.[obj.key], button = (text, onclick, more = {}) => h('button.btn', { onclick, ...more }, text);
    root.append(h('div.row.obj-head', h('h1.grow', 'Tracks', h('span.muted', g.loadedKeys?.has(obj.key) ? '' : '  not read yet')), button('Get from device', read), button('Send', send, { title: 'Writes the whole sequencer' }),
      button('Undo', () => step(stepBack), { disabled: !E?.H.canUndo }), button('Redo', () => step(stepOn), { disabled: !E?.H.canRedo }),
      button('Export MIDI file', () => downloadBlob(S.toSmf(md, d, channels(g.ctx)), `${safeFileName(`${md.name} sequencer`)}.mid`, 'audio/midi'), { title: 'Notes, pitch bend and modulation of all tracks' })),
    shortNote('What the sequencer recorded. Changes stay here until you press Send, which writes all tracks to the unit. Positions are bar, beat and tick, with 96 ticks a beat and 4 beats a bar. A track ends with its last event. Setting changes act on the unit as if you pressed its buttons.'),
    h('div.row', { role: 'tablist' }, tracks.map((t) => h(`button.btn.small.toggle${t.key === now ? '.on' : ''}`, { role: 'tab', 'aria-selected': String(t.key === now), onclick: () => { now = t.key; shownTrack.set(g, now); render(); } }, t.label))));
    if (!items) { root.append(h('div.notice.bad', `The editor cannot read the events of the ${track.label} track. Send keeps them as they are.`)); return; }
    const events = S.toEvents(items), update = (next) => store(now, S.toItems(next, events)), rest = events.filter((e) => !isList(e)), head = items.length ? [] : S.headOf(now).map((x, n) => ({ ...x, n: n - 2 }));
    const last = Math.max(0, ...events.map((e) => e.tick + (e.gate ?? 0))), at = Math.ceil(last / S.PPQ) * S.PPQ, add = (e) => update([...head, ...events, { tick: at, ...e }]);
    root.append(h('div.card', h('div.card-head', h('h2.grow', 'Notes and wheels'), h('span.small.muted', `${S.usedBy(items)} of ${S.roomOf(md, now)} bytes used. ${track.voices} ${track.voices === 1 ? 'note' : 'notes'} at a time.`),
      h('button.btn.small', { onclick: () => add({ note: 60, vel: 100, gate: S.PPQ, flag: plainFlag() }) }, icon('plus'), 'Add note'), h('button.btn.small', { onclick: () => add({ bytes: [0x80, 64] }) }, icon('plus'), 'Add pitch bend'), h('button.btn.small', { onclick: () => add({ bytes: [0x81, 0] }) }, icon('plus'), 'Add modulation'),
      items.length ? h('button.btn.small', { onclick: async () => { if (await confirmDialog('Empty the track', `Remove everything from the ${track.label} track in the editor?`, 'Empty', true)) store(now, []); } }, icon('trash'), 'Empty track') : null),
    eventList({ events: toList(events, now), ppq: S.PPQ, beats: 4, part: now, ctlLabel: (c) => CTL[c], onChange: (l) => update([...rest, ...fromList(l).map((e) => (e.flag === undefined && e.note !== undefined ? { ...e, flag: plainFlag() } : e))]) })),
    settingsCard(track, events, rest, update, add));
  }
  /** What the track changes on the unit besides its notes: a row an event, a list a setting. */
  function settingsCard(track, events, rest, update, add) {
    const put = (e, x) => update(events.map((y) => (y === e ? { ...y, ...x } : y))), choices = list.filter((s) => track.at.includes(s.offset) && !['userRhythm', 'synchroStart'].includes(s.key)); // (a running unit takes no synchro start)
    const which = h('select', { 'aria-label': 'Setting to add' }, choices.map((s, i) => h('option', { value: i }, s.label)));
    const row = (e) => {
      const found = S.settingsIn(list, e.bytes), at = h('input', { type: 'text', size: 9, value: posText(e.tick, S.PPQ), 'aria-label': 'Position', onchange: () => { const v = parsePos(at.value, S.PPQ); if (v === null) at.value = posText(e.tick, S.PPQ); else put(e, { tick: v }); } });
      const pick = ({ s, value }) => h('label.field', h('span', s.label), h('select', { onchange: (ev) => put(e, { bytes: S.withSetting(e.bytes, s, s.options[ev.target.selectedIndex][0]) }) }, s.options.map(([v, text]) => h('option', { value: v, selected: v === value }, text))));
      return h('tr', h('td', at), h('td', found.length ? h('div.row', found.map(pick)) : S.wordsFor(list, e.bytes)), h('td', h('button.btn.small.ghost', { title: 'Remove this event', 'aria-label': 'Remove this event', onclick: () => update(events.filter((x) => x !== e)) }, icon('xmark'))));
    };
    return h('div.card', h('div.card-head', h('h2.grow', 'Settings in the track'), which, h('button.btn.small', { onclick: () => { const s = choices[Number(which.value) || 0]; add({ bytes: S.settingBytes(s, s.options[0][0]) }); } }, icon('plus'), 'Add setting')),
      rest.length ? h('table.evtable', h('thead', h('tr', h('th', 'Position'), h('th', 'Setting'), h('th', ''))), h('tbody', rest.map(row))) : h('div.small.muted', 'No settings.'));
  }
  render(); const off = g.on?.('object', (k) => { if (k === obj.key && !own) render(); });
  return { destroy() { alive = false; off?.(); } };
}
