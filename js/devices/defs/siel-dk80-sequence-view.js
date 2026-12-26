// Sequence page of the DK-80 and the DK-70 (D: the data module of the unit): the two tracks of its sequencer as one list of notes, MIDI files both ways, Start and Stop with
// the clock. Changes stay on the page until Send, which replaces the unit's sequencer memory. The format: siel-sequencer.js.
import { h, clear, toast, confirmDialog, downloadBlob, pickFiles, safeFileName, shortNote } from '../../core/ui/dom.js';
import { sysexMessages, isSmf, writeSmf } from '../../core/midi/smf.js';
import { eventList, posText, parsePos } from '../../core/ui/eventlist.js';
import { transportBar } from '../../core/ui/transport.js';
import { needsConnection } from '../generic/objects.js';
import { programChoices } from '../generic/program-list.js';
import { fromSmf } from './ensoniq-esq-sequences-view.js';
import * as DK80 from './siel-dk80-data.js';
import { PPQ, LOW, HEAD } from './siel-sequencer.js';

const pages = new Map(), keptOf = (name) => { if (!pages.has(name)) pages.set(name, { data: null, from: '', dirty: false, before: null }); return pages.get(name); };
const PARTS = [{ key: 0, label: 'Track 1' }, { key: 1, label: 'Track 2' }];

/** Tracks of readSequence as the list of notes the page edits, and the programs between them. */
export function toNotes(tracks) {
  return tracks.flatMap((t, part) => {
    const out = [], open = new Map();
    for (const e of t.events) {
      if (e.program !== undefined) { out.push({ part, tick: e.tick, ctl: 'program', value: e.program }); continue; }
      const was = open.get(e.note); if (was) { was.gate = Math.max(1, e.tick - was.tick); open.delete(e.note); }
      if (e.on) { const n = { part, tick: e.tick, note: e.note, vel: Math.max(1, e.velocity), gate: 1 }; open.set(e.note, n); out.push(n); }
    }
    for (const n of open.values()) n.gate = Math.max(1, t.end - n.tick);
    return out;
  });
}
/** Back to tracks; a note ends when the same key starts again. */
export function fromNotes(list, ends) {
  return [0, 1].map((part) => {
    const mine = list.filter((e) => e.part === part), notes = mine.filter((e) => e.ctl === undefined).sort((a, b) => a.tick - b.tick), events = mine.filter((e) => e.ctl !== undefined).map((e) => ({ tick: e.tick, program: e.value }));
    let last = 0;
    notes.forEach((n, i) => { const next = notes.slice(i + 1).find((x) => x.note === n.note && x.tick > n.tick), off = Math.min(n.tick + n.gate, next?.tick ?? Infinity); last = Math.max(last, off); events.push({ tick: n.tick, note: n.note, on: true, velocity: n.vel }, { tick: off, note: n.note, on: false, velocity: 0 }); });
    return { events, end: events.length ? Math.max(last, ends[part] ?? 0) : 0 };
  });
}
const inRange = (n) => { let x = n; while (x < LOW) x += 12; while (x > 96) x -= 12; return x; };
export function toSmf(tracks) {
  return writeSmf({ ppq: PPQ, tracks: tracks.map((t, c) => ({ name: `Track ${c + 1}`, end: t.end, events: t.events.map((e) => ({ tick: e.tick, bytes: e.program !== undefined ? [0xc0 | c, e.program] : e.on ? [0x90 | c, e.note, Math.max(1, e.velocity)] : [0x80 | c, e.note, 64] })) })) });
}
export function importSmf(bytes) {
  const r = fromSmf(bytes, LOW, 96, PPQ, 2), list = r.notes.map((n) => ({ part: n.track, tick: n.start, note: inRange(n.note), vel: n.velocity, gate: n.end - n.start }));
  const end = Math.ceil(Math.max(0, ...list.map((n) => n.tick + n.gate)) / 96) * 96;
  return { tracks: fromNotes(list, [end, end]), lost: r.lost, moved: r.moved };
}
export async function readUnit(g, D = DK80) {
  const r = await g.client.request(Uint8Array.from(D.request(D.SEQ)), { match: (_m, b) => D.isSequence(b), timeout: 5000 });
  return D.sequenceOf(Uint8Array.from(r.raw ?? r));
}
export async function sendUnit(g, data, D = DK80) {
  await g.client.send(D.sequenceMessage(data)); await g.client.drain?.();
  const back = await readUnit(g, D); return back.every((v, i) => v === data[i]);
}

export function sequenceView(root, g, D = DK80) {
  const kept = keptOf(D.NAME);
  let alive = true, tempo = 120;
  const bar = transportBar({
    tempo, clock: 'always', beats: 4, start() {}, stop() {}, onTempo: (v) => { tempo = v; },
    send: (b, when) => { if (g.demo || g.connected) g.client.sendAt(Uint8Array.from(b), when); },
  });
  const link = () => bar.setDisabled?.(g.demo || g.connected ? null : 'Connect the unit first');
  const put = (data, from, dirty = false) => { Object.assign(kept, { data, from, dirty }); render(); };
  const busy = async (text, run) => { g.setBusy?.(1, text); try { await run(); } catch (err) { if (!err?.cancelled) g.error(err, 'Sequence'); } finally { g.setBusy?.(0); } };
  const read = () => { if (needsConnection(g, { both: true, what: 'Sequence' })) busy('Reading the sequencer', async () => put(await readUnit(g, D), `read from the ${D.NAME}`)); };
  const store = async (data, from) => { const before = await readUnit(g, D), ok = await sendUnit(g, data, D); kept.before = before; put(data, from, !ok); toast(ok ? 'Sequence sent and read back unchanged' : `The ${D.NAME} did not keep the sequence as sent. Is its sequencer stopped?`, ok ? 'good' : 'warn', ok ? 2500 : 8000); };
  async function send() {
    if (!needsConnection(g, { both: true, what: 'Sequence' })) return;
    if (await confirmDialog('Send the sequence', `This replaces both tracks in the ${D.NAME}. Stop its sequencer first. The editor reads the old tracks before, for Undo.`, 'Replace', true)) await busy('Sending the sequence', () => store(kept.data, kept.from));
  }
  const undo = async () => { if (await confirmDialog('Undo last send', `Put back the tracks that the ${D.NAME} held before?`, 'Put back', true)) await busy('Putting the tracks back', () => store(kept.before, `put back into the ${D.NAME}`)); };
  const change = (tracks, from = kept.from) => { try { put(D.writeSequence(tracks), from, true); } catch (err) { g.error(err, 'Sequence'); render(); } };
  async function load() {
    const [f] = await pickFiles('.mid,.midi,.syx'); if (!f || !alive) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (isSmf(bytes)) {
      const r = importSmf(bytes); if (!r.tracks.some((t) => t.events.length)) { toast(`No notes in ${f.name}`, 'warn', 4000); return; }
      change(r.tracks, f.name);
      const said = [r.lost ? `${r.lost} more channel${r.lost > 1 ? 's' : ''} left out` : '', r.moved ? `${r.moved} notes moved by octaves` : ''].filter(Boolean); if (said.length) toast(`${said.join('; ')}.`, 'info', 5000);
    } else { const m = sysexMessages(bytes).find((x) => D.isSequence(Uint8Array.from(x))); if (m) put(D.sequenceOf(Uint8Array.from(m)), f.name, true); else toast(`No ${D.NAME} sequence in ${f.name}`, 'warn', 5000); }
  }
  const name = safeFileName(`${D.NAME} sequence`);
  function render() {
    if (!alive) return;
    clear(root); link();
    const d = kept.data, tracks = d && D.readSequence(d);
    root.append(
      h('div.row.obj-head', h('h1.grow', 'Sequence', h('span.muted', d ? `  ${kept.from}${kept.dirty ? ' (edited, not sent)' : ''}` : '')),
        h('button.btn.primary', { onclick: read }, 'Get from device'), d ? h('button.btn', { onclick: send }, 'Send') : null, kept.before ? h('button.btn', { onclick: undo }, 'Undo last send') : null,
        h('button.btn', { onclick: load }, 'Open file'), d ? h('button.btn', { onclick: () => downloadBlob(D.sequenceMessage(d), `${name}.syx`) }, 'Save .syx') : null, d ? h('button.btn', { onclick: () => downloadBlob(toSmf(tracks), `${name}.mid`, 'audio/midi') }, 'Export MIDI file') : null),
      shortNote('Two tracks of notes. Changes stay here until you press Send. Track 1 uses the MIDI channel of the unit and track 2 the next one. The tempo is not in the memory of the unit.'),
      h('div.card', h('div.card-head', h('h2.grow', 'Play on the unit')), bar, shortNote(`Press PLAY on the unit first to choose the tracks. Start and Stop need parameter 92 at 3 (MIDI clock); the tempo then comes from here. With parameter ${D.SEQ_OUT} at 1 the tracks go to MIDI OUT.`)));
    if (!d) { root.append(h('p', 'Press Get from device, or open a MIDI file.'), h('button.btn', { onclick: () => put(D.emptySequence(), 'new', true) }, 'New sequence')); return; }
    const list = toNotes(tracks), ends = tracks.map((t) => t.end), used = D.writeSequence(tracks), room = D.SEQ_SIZE - HEAD, size = sizeOf(used, D);
    const update = (l) => change(fromNotes(l, ends));
    const add = (part, x) => update([...list, { part, tick: ends[part], ...x }]);
    root.append(h('div.card', h('div.card-head', h('h2.grow', 'Notes'),
      ...PARTS.map((p) => h('button.btn.small', { onclick: () => add(p.key, { note: 60, vel: 100, gate: PPQ }) }, `Add note to track ${p.key + 1}`))),
    h('div.row', ...PARTS.map((p) => h('label.field', h('span', `Length of track ${p.key + 1} (beats)`), h('input', { type: 'number', min: 0, max: 2730, step: 'any', value: Math.round((ends[p.key] / PPQ) * 100) / 100, title: 'The track starts again after this. The last event is the shortest length.',
      onchange: (e) => { const v = Math.round(Number(e.target.value) * PPQ), next = ends.slice(); if (v >= 0) next[p.key] = v; change(fromNotes(list, next)); } }))), h('span.small.muted', `${size} of ${room} bytes used`)),
    eventList({ events: list.filter((e) => e.note !== undefined), ppq: PPQ, beats: 4, parts: PARTS, noteLabel: D.keyName, maxTick: 65535, onChange: (l) => update([...list.filter((e) => e.note === undefined), ...l.map((e) => ({ ...e, note: inRange(e.note) }))]) })),
    programCard(list, update));
  }
  /** The programs that the tracks select: the first one of a track always stands at its start. */
  function programCard(list, update) {
    const names = programChoices(g.ctx, { object: 'program', count: D.PROGRAMS, slot: (n) => (n < 40 ? [0, n] : n < 50 ? [1, n - 40] : [2, n - 50]) });
    const mine = list.filter((e) => e.ctl === 'program').sort((a, b) => a.part - b.part || a.tick - b.tick), put = (e, x) => update(list.map((y) => (y === e ? { ...y, ...x } : y)));
    return h('div.card', h('div.card-head', h('h2.grow', 'Programs'), ...PARTS.map((p) => h('button.btn.small', { title: 'The track changes to this program at the place you type', onclick: () => update([...list, { part: p.key, tick: PPQ * 4, ctl: 'program', value: 0 }]) }, `Add program to track ${p.key + 1}`))),
      h('table.evtable', h('thead', h('tr', ['Track', 'Position', 'Program', ''].map((x) => h('th', x)))), h('tbody', mine.map((e, i) => {
        const first = !e.tick && mine.findIndex((x) => x.part === e.part) === i, label = `${PARTS[e.part].label} program`;
        const at = h('input', { type: 'text', size: 9, disabled: first, value: posText(e.tick, PPQ), 'aria-label': `${label}: position`, onchange: () => { const v = parsePos(at.value, PPQ); if (v === null || v > 65535) at.value = posText(e.tick, PPQ); else put(e, { tick: v }); } });
        return h('tr', h('td', PARTS[e.part].label), h('td', at), h('td', h('select', { 'aria-label': label, onchange: (ev) => put(e, { value: Number(ev.target.value) }) }, names.map(([v, t]) => h('option', { value: v, selected: v === e.value }, t)))),
          h('td', first ? '' : h('button.btn.small', { onclick: () => update(list.filter((x) => x !== e)) }, 'Remove')));
      }))));
  }
  render();
  return { destroy() { alive = false; bar.destroy?.(); } };
}
/** Bytes that the tracks take (their pointers not counted). */
function sizeOf(d, D) {
  const first = d[0] * 256 + d[1] - D.SEQ_AT; let p = d[2] * 256 + d[3] - D.SEQ_AT;
  if (D.readSequence(d).every((t) => !t.events.length)) return 0;
  while (p + 1 < D.SEQ_SIZE && !(d[p] === 0x3e && d[p + 1] === 0xc0)) p += 2 + (d[p + 1] >> 6);
  return p + 2 - first;
}
