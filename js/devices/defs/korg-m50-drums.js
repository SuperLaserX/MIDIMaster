// Korg M50 family: the user drum patterns U000-U999 (what the Drum Track and RPPR play), as the groove pages edit them, and their page.
// docs/devices/korg-m50.md.
//
// A drum pattern here is its record and its events: name (24), bars, meter (korg-m50-song.js meterOf), 2 bytes, the events' bytes (4), then
// the events as a song's patterns have them. It goes to the unit in messages 73 0B (the record: makes the room) and 73 0C (the events, 24000
// bytes a message); 76 0B keeps all of them after power off. No Memory Protect setting covers them.
import { h, clear, toast, confirmDialog, downloadBlob, pickFiles, safeFileName, shortNote } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { patternToSmf, smfToPattern, sortEvents, GM_DRUMS, isNote } from '../generic/groove/model.js';
import { view as grooveView } from '../generic/views/groove-pattern.js';
import { barsAt, meterOf, PPQ } from './korg-m50-song.js';
import { text, putText, noteName, keyOffset, readParam } from './korg-m50-params.js';
import { FN } from './korg-m50-midi.js';

export const DRUM_PATTERNS = 1000, READABLE = 256, RECORD = 32, MAX_BARS = 99;
const BLOCK = 24000, HOLD = 0x7fff, FOUR = 0x13, pad = (n) => String(n).padStart(3, '0'), list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
/** The controllers' names in the shared editors <-> the event's kind. */
const KINDS = { 13: 'press', 14: 'bend', 12: 'prog', 10: 'poly' }, TYPES = Object.fromEntries(Object.entries(KINDS).map(([t, k]) => [k, Number(t)]));
const PART = { key: 'drum', label: 'Drum Track', kind: 'drum', kit: 'kit' };

/** Record and events -> a pattern of the shared editors (groove/model.js). */
export function drumModel(data) {
  const bars = barsAt(data, RECORD), meter = data[25], { beats, pow, ticks } = meterOf(meter), events = [], held = [], many = Math.max(1, data[24]);
  for (const b of bars) for (const e of b.events) {
    const at = b.bar * ticks, tick = at + Math.min(e.at, ticks), a = e.v & 255, hi = e.v >> 8;
    if (e.type === 9 && e.at === HOLD) { // the rest of a note over the bar line
      const i = held.findIndex((x) => x.note === e.b[1] && x.vel === e.b[2]);
      if (i >= 0) { held[i].gate += e.v === HOLD ? ticks : e.v; if (e.v !== HOLD) held.splice(i, 1); }
    } else if (e.type === 9) { const x = { part: PART.key, tick, note: e.b[1], vel: e.b[2], gate: e.v === HOLD ? at + ticks - tick : e.v }; events.push(x); if (e.v === HOLD) held.push(x); }
    else if (e.type === 11) events.push({ part: PART.key, tick, ctl: a, value: hi });
    else if (e.type === 15) events.push({ part: PART.key, tick, ctl: 'raw', value: 0, sysex: e.sysex });
    else if (KINDS[e.type]) events.push({ part: PART.key, tick, ctl: KINDS[e.type], value: e.type === 14 ? a | (hi << 7) : e.type === 13 ? a : e.v });
  }
  return sortEvents({ name: text(data), ppq: PPQ, length: many * ticks, timeSig: [beats, 2 ** pow], tempo: 120, swing: 0.5, meter, parts: [{ ...PART }], events });
}
/** The pattern as the unit has it: { data, report }. */
export function drumData(p) {
  const meter = p.meter ?? FOUR, { ticks } = meterOf(meter), bars = Math.max(1, Math.min(MAX_BARS, Math.round(p.length / ticks))), rows = list(bars, () => []), report = [];
  let late = 0;
  for (const e of sortEvents(p).events) {
    const bar = Math.floor(e.tick / ticks), at = e.tick - bar * ticks;
    if (bar >= bars || bar < 0) { late++; continue; }
    if (isNote(e)) {
      const vel = Math.max(1, Math.min(127, Math.round(e.vel ?? 100))), note = e.note & 127;
      let left = Math.max(1, Math.round(e.gate ?? 1)), room = ticks - at, b = bar;
      const over = () => left > room && b + 1 < bars;
      rows[b].push([1, at, 9, 0, note, vel, over() ? HOLD : Math.min(left, room)]);
      while (over()) { left -= room; room = ticks; b++; rows[b].push([0, HOLD, 9, 0, note, vel, over() ? HOLD : Math.min(left, room)]); }
    } else if (e.ctl === 'raw') rows[bar].push([1, at, 15, 0, 0, 0, 0, e.sysex ?? []]);
    else if (typeof e.ctl === 'number') rows[bar].push([1, at, 11, 0, 0, 0, ((e.value & 127) << 8) | (e.ctl & 127)]);
    else if (TYPES[e.ctl]) rows[bar].push([1, at, TYPES[e.ctl], 0, 0, 0, e.ctl === 'bend' ? ((e.value >> 7) << 8) | (e.value & 127) : e.value & 0xffff]);
  }
  if (late) report.push(`${late} events after the last bar were left out.`);
  const out = [], put = (type, a, b, c, v, at) => out.push(type, a, b, c, v >> 8, v & 255, at >> 8, at & 255);
  rows.forEach((row, bar) => {
    const lines = row.map((x, i) => [x, i]).sort(([a, i], [b, j]) => a[0] - b[0] || (a[0] ? a[1] - b[1] : 0) || i - j).map(([x]) => x), start = out.length;
    put(1, 0, 0, meter, 0, bar);
    for (const [, at, type, a, b, c, v, sysex] of lines) {
      put(type, a, b, c, v, at);
      for (let i = 0; sysex && i < sysex.length; i += 7) out.push(7, ...list(7, (k) => sysex[i + 6 - k] ?? 0xff));
    }
    const count = (out.length - start) / 8; out[start + 4] = count >> 8; out[start + 5] = count & 255;
  });
  put(3, 0, 0, 0, 0, bars);
  const data = new Uint8Array(RECORD + out.length);
  putText(data, 0, p.name || ''); data[24] = bars; data[25] = meter; data.set([out.length >>> 24, (out.length >> 16) & 255, (out.length >> 8) & 255, out.length & 255], 28); data.set(out, RECORD);
  return { data, report };
}
export const emptyDrum = (name = 'New pattern', bars = 1, meter = FOUR) => ({ name, ppq: PPQ, length: bars * meterOf(meter).ticks, timeSig: [meterOf(meter).beats, 2 ** meterOf(meter).pow], tempo: 120, swing: 0.5, meter, parts: [{ ...PART }], events: [] });
/** The meters the unit has: 1 to 16 beats of a quarter, an eighth, a sixteenth. */
const METERS = [1, 2, 3].flatMap((k) => list(16, (n) => [(k << 4) | n, `${n + 1}/${2 ** (k + 1)}`]));

/** How many of them the unit sends on request: the M50 and the KROME the first 256, the M3 all. */
export const readable = (T) => (T.drumByNumber ? DRUM_PATTERNS : READABLE);

export function m50Drums(T, M, talk, { channel }) {
  const reads = readable(T), NAME = T.name, label = (n) => `U${pad(n)}`;
  /** The messages that put pattern n into the unit's memory. */
  const messages = (ctx, n, data) => { const ev = data.slice(RECORD); return [M.data(ctx, 'drum', 0, n, data.slice(0, RECORD)), ...list(Math.ceil(ev.length / BLOCK), (k) => M.data(ctx, 'drumEvents', k, n, ev.slice(k * BLOCK, (k + 1) * BLOCK)))]; };
  const answer = async (api, bytes) => { const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => M.parse(raw)?.fn === FN.answer, timeout: 15000 + bytes.length }); return M.parse(Uint8Array.from(r.raw ?? r)).code; };
  const has = (data) => data.length > RECORD;
  const read = (api, n) => talk.readDrum(api, n);
  /** Whether a pattern's events end as the OS needs it: one without the last mark (type 3) keeps its program in an endless loop. */
  const ends = (data) => data.length === RECORD || (data.length >= RECORD + 8 && (data.length - RECORD) % 8 === 0 && data[data.length - 8] === 3);
  /** Patterns [{ n, data }] into the unit and kept there; what they replace goes to the library first, where the unit gives it. */
  async function store(api, items) {
    const broken = items.find((x) => !ends(x.data)); if (broken) throw new Error(`Drum pattern ${label(broken.n)} is incomplete: its last mark is missing. Nothing was sent.`);
    const kept = [], blind = items.filter((x) => x.n >= reads);
    try {
      for (const [i, x] of items.filter((y) => y.n < reads).entries()) { api.g.setBusy?.(1, `Copying what is there first: ${i + 1} of ${items.length - blind.length}`); const was = await read(api, x.n); if (has(was)) kept.push({ n: x.n, data: was }); }
      if (kept.length && api.g.host?.library?.put) {
        await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${kept.length === 1 ? `drum pattern ${label(kept[0].n)}` : `${kept.length} drum patterns`} before a store`, kind: 'sysex', bytes: Uint8Array.from([...kept.flatMap((x) => messages(api.ctx, x.n, x.data)), M.keep(api.ctx, 'drum', 0, 0)].flat()), notes: `${NAME}, ${new Date().toLocaleString()}: what the store replaced. Send it to put it back.` });
        api.g.emit?.('library');
      }
      for (const [i, x] of items.entries()) for (const m of messages(api.ctx, x.n, x.data)) {
        api.g.setBusy?.(1, `Sending drum pattern ${label(x.n)}: ${i + 1} of ${items.length}`);
        const code = await answer(api, m);
        if (code) throw new Error(`Drum pattern ${label(x.n)} was refused: ${code === 5 ? 'the memory for drum patterns is full' : `error ${code}`}.`);
      }
      const code = await answer(api, M.keep(api.ctx, 'drum', 0, 0));
      if (code) throw new Error(`The ${NAME} has the drum patterns until power off: it did not store them (error ${code}).`);
      for (const x of items) if (x.n < reads) { const now = await read(api, x.n); if (now.length !== x.data.length || now.some((v, i) => (i < 26 || i >= 28) && v !== x.data[i])) throw new Error(`Drum pattern ${label(x.n)} is not in the ${NAME} as it was sent. Store it again.`); }
    } finally { api.g.setBusy?.(0); }
  }
  const askStore = (api, items) => {
    const blind = items.filter((x) => x.n >= reads).length;
    return api.confirm(`Store ${items.length === 1 ? `drum pattern ${label(items[0].n)}` : `${items.length} drum patterns`}`, `This replaces ${items.length === 1 ? 'the pattern' : 'the patterns'} in the ${NAME}. ${blind ? `The ${NAME} does not send U256 to U999 on request, so no copy of ${blind === items.length ? 'what is there' : 'those'} is kept.` : 'A copy of what is there goes to the library first.'}`, 'Store');
  };

  // ---------------------------------------------------------------- the page
  const names = new Map();
  function page(root, g) {
    const st = (g.m50drums ??= { n: 0, p: emptyDrum(), dirty: false, state: {} });
    const api = () => ({ g, ctx: g.ctx, confirm: confirmDialog, toast });
    const head = h('div'), body = h('div');
    let view = null, gone = false;
    root.append(h('div.row', h('h1.grow', 'Drum patterns')), head, body);
    const numbers = () => list(DRUM_PATTERNS, (n) => h('option', { value: n }, `${label(n)} ${names.get(n) ?? ''}`.trim()));
    const change = (patch) => { st.p = { ...st.p, ...patch }; st.dirty = true; top(); mount(); };
    const fail = (err, what) => { if (g.error) g.error(err, what); else toast(err.message, 'bad', 8000); };
    const loseOk = async () => !st.dirty || confirmDialog('Discard the changes?', `The changes to ${label(st.n)} are not in the ${NAME}.`, 'Discard', true);
    async function get() {
      if (!(await loseOk())) return;
      try { g.setBusy?.(1, `Reading drum pattern ${label(st.n)}`); const d = await read(api(), st.n), empty = !has(d); names.set(st.n, empty ? '(empty)' : text(d)); st.p = empty ? emptyDrum() : drumModel(d); st.dirty = false; if (empty) toast(`${label(st.n)} is empty.`, 'info', 3000); } catch (err) { fail(err, 'Read the drum pattern'); } finally { g.setBusy?.(0); }
      if (!gone) { top(); mount(); }
    }
    async function put() {
      const { data, report } = drumData(st.p), items = [{ n: st.n, data }];
      if (!(await askStore(api(), items))) return;
      try { await store(api(), items); names.set(st.n, st.p.name); st.dirty = false; toast(`Stored drum pattern ${label(st.n)}. ${report.join(' ')}`.trim(), 'good', 4000); } catch (err) { fail(err, 'Store the drum pattern'); }
      if (!gone) top();
    }
    const kit = () => { const d = g.objectData?.kit, own = d?.length === T.size.kit; return { key: 'kit', label: own ? `Drum kit "${text(d)}"` : 'General MIDI names', map: list(own ? 128 : 61, (i) => { const note = own ? i : 24 + i, at = own ? keyOffset(T, note) : 0, sound = own ? (d[at] & 1 ? T.drumSamples[d[at + 1]]?.[(d[at + 2] << 8) | d[at + 3]] ?? '' : '') : GM_DRUMS[note] ?? ''; return { note, sound, label: sound || noteName(note) }; }).filter((x) => x.sound) }; };
    async function open() {
      const [file] = await pickFiles('.mid,.midi,.smf,audio/midi');
      if (!file || !(await loseOk())) return;
      const { ticks } = meterOf(st.p.meter), bytes = new Uint8Array(await file.arrayBuffer());
      // every channel's notes go into the one track of the pattern
      const { pattern, report } = smfToPattern(bytes, { ...st.p, events: [], parts: [{ ...PART, channel: 9 }] }, { channelMap: Object.fromEntries(list(16, (c) => [c, PART.key])), limits: { length: MAX_BARS * ticks, velocity: [1, 127] }, ctlOf: (_p, cc) => cc });
      if (!pattern.events.length) { toast(report[0] ?? 'The file has no notes.', 'warn', 6000); return; }
      const end = Math.max(...pattern.events.map((e) => e.tick + 1));
      st.p = { ...pattern, parts: [{ ...PART }], name: file.name.replace(/\.[^.]*$/, '').replace(/[^ -~]/g, ' ').slice(0, 24), length: Math.max(1, Math.ceil(end / ticks)) * ticks }; st.dirty = true;
      toast([`Loaded ${file.name}.`, ...report].join(' '), report.length ? 'warn' : 'good', 7000); top(); mount();
    }
    const save = () => { const { bytes } = patternToSmf({ ...st.p, parts: [{ ...PART, channel: channel(g.ctx) }] }, { cc: (_part, ctl) => (typeof ctl === 'number' ? ctl : null) }); downloadBlob(bytes, `${safeFileName(st.p.name || label(st.n))}.mid`, 'audio/midi'); };
    function top() {
      if (gone) return;
      const pick = h('select', { title: 'The pattern this page reads and stores', 'aria-label': 'Drum pattern', onchange: async () => { const n = Number(pick.value); if (st.dirty && !(await loseOk())) { pick.value = String(st.n); return; } st.n = n; st.dirty = false; if (g.connected && n < reads) get(); else { st.p = emptyDrum(); top(); mount(); } } }, numbers());
      pick.value = String(st.n);
      const name = h('input.pname', { value: st.p.name, maxlength: 24, spellcheck: false, title: 'Name: 24 characters', 'aria-label': 'Name', onchange: () => { st.p = { ...st.p, name: name.value.replace(/[^ -~]/g, ' ') }; st.dirty = true; top(); } });
      const meter = h('select', { title: 'The meter of all bars', 'aria-label': 'Meter', onchange: () => { const m = Number(meter.value), was = meterOf(st.p.meter).ticks, now = meterOf(m), bars = Math.max(1, Math.round(st.p.length / was)); change({ meter: m, timeSig: [now.beats, 2 ** now.pow], length: bars * now.ticks, events: st.p.events.filter((e) => e.tick < bars * now.ticks) }); } }, (METERS.some(([v]) => v === st.p.meter) ? METERS : [[st.p.meter, st.p.timeSig.join('/')], ...METERS]).map(([v, l]) => h('option', { value: v }, l)));
      meter.value = String(st.p.meter);
      clear(head).append(h('div.row.wrap', pick, name, h('label.small', 'Meter ', meter), st.dirty ? h('span.badge.warn', 'Not stored') : null, h('span.grow'),
        h('button.btn', { onclick: get, disabled: !g.connected || st.n >= reads, title: st.n < reads ? `Read ${label(st.n)} from the ${NAME}` : `The ${NAME} does not send U256 to U999 on request` }, icon('download'), 'Get'),
        h(`button.btn${st.dirty ? '.primary' : ''}`, { onclick: put, disabled: !g.connected, title: `Store as ${label(st.n)} in the ${NAME}` }, icon('paper-plane'), 'Store'),
        h('button.btn', { onclick: async () => { if (await loseOk()) { st.p = emptyDrum(); st.dirty = false; top(); mount(); } }, title: 'An empty pattern. Nothing is sent' }, 'New'),
        h('button.btn', { onclick: open, title: 'A MIDI file into this pattern: the notes of all its channels' }, icon('file-import'), 'Open MIDI file...'),
        h('button.btn', { onclick: save, title: 'This pattern as a MIDI file' }, icon('file-export'), 'Save MIDI file')),
      shortNote(`The patterns the Drum Track and RPPR play. Nothing goes out before Store. ${reads < DRUM_PATTERNS ? `The ${NAME} sends U000 to U255 on request. For the others, open its GLOBAL menu, Dump Drum Track Pattern, and record it on the Branch Library page. ` : ''}The grid has the drum names of the Drum kits page once a kit was read there.`));
    }
    const groove = () => ({ groove: {
      ppq: PPQ, parts: [PART], kits: async () => kit(),
      patterns: {
        label: 'Drum pattern', banks: [['user', 'User']], count: 1, slotLabel: () => label(st.n), embedded: true, open: () => st.p, writable: () => true,
        keep: (_api, _b, _i, p) => { st.p = { ...p, name: st.p.name }; if (!st.dirty) { st.dirty = true; top(); } }, lengths: (p) => list(MAX_BARS, (i) => [i + 1, `${i + 1} bar${i ? 's' : ''}`]).slice(0, Math.max(MAX_BARS, Math.round(p.length / meterOf(st.p.meter).ticks))),
        limits: { velocity: [1, 127] },
      },
      transport: { tempo: { min: 40, max: 300 }, unit: false, clock: 'none', note: `Played from here on the Drum Track's MIDI channel, with the sound the ${NAME} has there.` },
      preview: { label: 'Editor plays', channel: () => channel(g.ctx), knob: (_part, ctl, value, ch) => (typeof ctl === 'number' ? [[0xb0 | ch, ctl, value & 127]] : ctl === 'bend' ? [[0xe0 | ch, value & 127, value >> 7]] : ctl === 'press' ? [[0xd0 | ch, value & 127]] : []), note: 'Plays the pattern as edited; nothing is stored.' },
      ctlLabel: (k) => (typeof k === 'number' ? `CC#${String(k).padStart(2, '0')}` : { press: 'After Touch', bend: 'Bender', prog: 'Program', poly: 'Poly After Touch', raw: 'Exclusive' }[k] ?? String(k)),
      ctlRange: (k) => (k === 'bend' ? { min: 0, max: 16383 } : k === 'prog' || k === 'poly' ? { min: 0, max: 65535 } : null),
      record: { live: { ctl: (_part, b) => ((b[0] & 0xf0) === 0xb0 && b[1] < 120 ? { ctl: b[1], value: b[2] } : null), note: 'Notes and controllers go into the pattern.' }, trRec: true, tracker: true },
    } });
    function mount() { view?.destroy?.(); clear(body); const box = h('div'); body.append(box); st.state = { ...st.state, pattern: undefined }; g.grooveState = st.state; view = grooveView(box, g, groove()); }
    top(); mount();
    const off = g.on?.('identity', top);
    return { destroy() { gone = true; off?.(); view?.destroy?.(); if (g.grooveState === st.state) g.grooveState = null; } };
  }
  /** Show a pattern from a file on the page. */
  const show = (api, n, data) => { api.g.m50drums = { n, p: drumModel(data), dirty: true, state: {} }; api.g.nav?.('drums'); };
  return { messages, read, store, askStore, has, show, names, page: { key: 'drums', label: 'Drum patterns', icon: '▦', view: (root, g) => page(root, g) } };
}
