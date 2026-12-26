// The own pages of the ESX-1 and EMX-1. Song events: what the unit recorded while a song played (notes, knob moves, mutes,
// tempo), one position at a time; kept in the editor until Send, as the song's steps. Samples (ESX-1): a file of all data
// (.ESX), opened, changed and saved again; no MIDI message carries a sample (korg-esx-card.js).
import { h, clear, keepScroll, shortNote, toast, formDialog, confirmDialog, downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { batchBar } from '../generic/views/groove-common.js';
import { watchUndo, setUndo, sameBytes } from '../generic/groove/undo.js';
import { lazySelect } from '../generic/views/lazyselect.js';
import { resample, mono, normalize, peak } from '../../core/sample/edit.js';
import { readSound } from '../../core/sample/keep.js';
import { play, stop, playing } from '../../core/sample/player.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { joinMsgs } from '../generic/dumpjob.js';
import * as B from './korg-esx-data.js';
import * as C from './korg-esx-card.js';

const { upTo } = B;
const pick = (options, value, onchange, title = '') => { const s = lazySelect(options, () => value, { title, onchange: () => onchange(Number(s.value)) }); return s; };
const number = (value, min, max, onchange, title = '', step = 1) => { const i = h('input', { type: 'number', min, max, step, value, title, onchange: () => { const n = Math.max(min, Math.min(max, Number(i.value) || 0)), v = step === 1 ? Math.round(n) : n; i.value = String(v); onchange(v); } }); return i; };

// ------------------------------------------------------------------ song events
export function eventsPage(root, g, def) {
  const { stateOf, songAt, D } = def.esx, st = stateOf(g), at = (g.grooveState ??= {}).esxEvents ??= { song: 0, step: 0 };
  const head = h('div.obj-top.groove-top'), bar = batchBar(g, def), body = h('div.col');
  root.append(head, bar, body);
  const data = () => songAt(st, at.song), KEYS = upTo(16).map((i) => [i, D.keyName(i)]).filter(([, t]) => t !== '?');
  const MUTED = [...D.parts, ...D.accents.filter((a) => a.bit >= 0)].map((p) => [p.bit, p.name]);
  function put(steps) { def.esx.keepSong(st, at.song, D.songBytes(steps, data())); g.emit('groove-batch'); U.changed(); render(); }
  // undo of the song shown; the position of the change comes into view
  const U = watchUndo({ keep: at, id: () => at.song, read: data, same: sameBytes, size: (d) => (d?.length ?? 0) / 8, write: (d, was) => {
    const now = D.songSteps(d), old = D.songSteps(was), text = (s) => JSON.stringify(s), moved = now.findIndex((s, i) => text(s) !== text(old[i]));
    if (moved >= 0 && text(now[at.step]) === text(old[at.step])) at.step = moved;
    def.esx.keepSong(st, at.song, d); g.emit('groove-batch'); keepScroll(root, render);
  } });
  function change(events) { const steps = D.songSteps(data()); steps[at.step].events = events.map((e, i) => [e, i]).sort((a, b) => a[0][0] - b[0][0] || a[1] - b[1]).map(([e]) => e); put(steps); }
  /** The value fields of an event [step, kind, value, tag]. set(value, tag) */
  function valueOf([, kind, value, tag], set) {
    if (kind === D.NOTE) return h('div.row', pick(KEYS, value >> 8, (v) => set(v << 8 | value & 127, tag), 'Part'), pick(upTo(128).map((n) => [n, B.noteName(n)]), value & 127, (v) => set(value & 0xff00 | v, tag), 'Note'), number(tag, 0, 255, (v) => set(value, v), 'Length, in steps'));
    if (kind === D.TEMPO) return number(tag / 128, 20, 300, (v) => set(value, Math.round(v * 128)), 'Tempo in BPM', 0.1);
    if (kind === D.MUTES) return h('div.row', MUTED.map(([bit, name]) => h('label.small', h('input', { type: 'checkbox', checked: !!(tag >> bit & 1), onchange: () => set(value, tag ^ 1 << bit) }), name)));
    const own = D.valueText(kind, value);
    return h('div.row', number(value, 0, 127, (v) => set(v, tag), 'Value, 0-127'), own && own !== String(value) ? h('span.small.muted', own) : null);
  }
  function render() {
    clear(head); clear(body);
    const d = data(), steps = d ? D.songSteps(d) : [];
    at.step = Math.max(0, Math.min(at.step, steps.length - 1));
    const step = steps[at.step], total = d ? D.eventsOf(d) : 0;
    head.append(h('h1', 'Song events'), pick(upTo(B.SONGS).map((i) => [i, `${B.songLabel(i)}${songAt(st, i) ? `  ${D.songWord(songAt(st, i))}` : ''}`]), at.song, (v) => { at.song = v; at.step = 0; U.open(); render(); }, 'Song'));
    if (!d) { body.append(h('p.muted', 'Songs not read yet. Select Get all.')); return; }
    head.append(pick(steps.map((s, i) => [i, `Position ${i + 1}: ${B.patternLabel(s.pattern)}${s.events.length ? ` (${s.events.length})` : ''}`]), at.step, (v) => { at.step = v; render(); }, 'Position in the song'), U.el);
    const events = step.events, all = [...(st.songs ?? [])].reduce((n, s, i) => n + D.eventsOf(songAt(st, i) ?? s), 0), full = all >= B.EVENTS_MAX;
    const edit = (k, to) => change(events.map((e, i) => (i === k ? to([...e]) : e)));
    body.append(shortNote('What was recorded while the song played: notes, knob moves, mutes and tempo. A position is one pass of its pattern.'),
      h('div.row',
        h('button.btn.small', { disabled: full, title: full ? `The songs hold ${B.EVENTS_MAX} events, the most the unit takes` : 'Add an event at this position', onclick: () => change([...events, events.length ? [...events.at(-1)] : D.newEvent(0, D.NOTE)]) }, icon('plus'), 'Add event'),
        h('button.btn.small.ghost', { disabled: !events.length, title: 'Remove the events of this position', onclick: () => change([]) }, 'Clear position'),
        h('button.btn.small.ghost', { disabled: !total, title: 'Remove the events of every position', onclick: () => put(steps.map((s) => ({ ...s, events: [] }))) }, 'Clear song'),
        h('span.small.muted', `${events.length} here, ${total} in the song`)),
      events.length ? h('div.table-wrap', h('table.list', h('thead', h('tr', ['Step', 'Event', 'Value', ''].map((t) => h('th', t)))), h('tbody', events.map((e, k) => h('tr',
        h('td', number((e[0] & 127) + 1, 1, B.STEPS, (v) => edit(k, (x) => { x[0] = x[0] & 128 | v - 1; return x; }), `Step of the pattern, 1-${B.STEPS}`)),
        h('td', pick(D.EVENT_KINDS, e[1], (v) => edit(k, (x) => D.newEvent(x[0], v)), 'Event')),
        h('td', valueOf(e, (v, tag) => edit(k, (x) => { x[2] = v; x[3] = tag; return x; }))),
        h('td', h('button.btn.small.ghost', { title: 'Remove this event', 'aria-label': 'Remove this event', onclick: () => change(events.filter((_, i) => i !== k)) }, icon('xmark')))))))) : h('p.muted', 'No events at this position.'));
  }
  const off = g.on('groove-batch', (w) => { if (w?.reload) { U.open(); render(); } });
  U.open(); render();
  return { destroy() { off?.(); U.destroy(); bar.destroy(); } };
}

// ------------------------------------------------------------------ samples
const FILES = '.wav,.wave,.aif,.aiff,.aifc';
const bytesIn = async (f) => new Uint8Array(await f.arrayBuffer());
/** A free number for a sample, from `want` on. */
export const freeNumber = (samples, stereo, want = 0) => { const used = new Set(samples.filter((s) => s.stereo === stereo).map((s) => s.n)), max = stereo ? C.STEREO : C.MONO; for (let k = 0; k < max; k++) if (!used.has((want + k) % max)) return (want + k) % max; return -1; };
/** A sound file for the unit: { channels (16-bit), rate, loop }. 16-bit values stay as they are; a rate the unit does not take becomes 44.1 kHz. how: 'stereo', 'mix', 'left', 'right'. */
export async function toUnit(sound, how, say) {
  let ch = sound.channels.length === 1 ? sound.channels : how === 'stereo' && sound.channels.length === 2 ? sound.channels : mono(sound.channels, how === 'stereo' ? 'mix' : how);
  const [low, high] = C.RATES, rate = sound.rate >= low && sound.rate <= high && Number.isInteger(sound.rate) ? sound.rate : 44100, k = rate / sound.rate;
  if (k !== 1) { ch = await resample(ch, sound.rate, rate, say); if (peak(ch) > 1) ch = normalize(ch, 0); }
  return { rate, loop: sound.loop ? { start: Math.round(sound.loop.start * k), end: Math.round(sound.loop.end * k) } : null, channels: ch.map((x) => Int16Array.from(x, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768))))) };
}

export function samplesPage(root, g, def) {
  const { stateOf, songAt, patternAt, D } = def.esx, { M } = D, S = (g.grooveState ??= {}).esxCard ??= { bytes: null, samples: [], name: '', changed: false };
  const head = h('div.obj-top'), body = h('div.col');
  root.append(head, body);
  let gone = false;
  let working = false;
  const busy = (t) => { working = !!t; g.setBusy?.(t ? 1 : 0, t); };
  const guard = (what, run) => async () => { try { await run(); } catch (err) { g.error?.(err, what); } finally { busy(''); if (!gone) render(); } };
  const sorted = () => [...S.samples].sort((a, b) => a.stereo - b.stereo || a.n - b.n), nameOf = (s) => C.read(s).name;
  const fileOf = (s) => `${C.labelOf(s)} ${nameOf(s)}`.replace(/["*/:<>?\\|]/g, '_').trim();
  const mayLose = async () => !S.changed || confirmDialog('Samples', 'The changes to this card file are not saved. Go on without them?', 'Go on');
  /** The sample lists of the patterns show the names. */
  const names = () => { D.names.list = S.bytes ? new Map(S.samples.map((s) => [C.numberOf(s), nameOf(s)])) : null; };
  const keep = (list) => { S.samples = list; S.changed = true; names(); };
  const U = setUndo(S, { keys: ['samples', 'bytes'], busy: () => working, bytes: (x) => x.samples.reduce((n, s) => n + s.data.reduce((m, d) => m + d.length, 0), 0), show: () => { stop(); names(); if (!gone) render(); } });

  const openFile = guard('Open card file', async () => {
    const [f] = await pickFiles('.esx'); if (!f || !(await mayLose())) return;
    const c = C.openCard(await bytesIn(f)); stop();
    Object.assign(S, { bytes: c.bytes, samples: c.samples, name: f.name }); U.fresh(true); names();
    if (c.bad.length) toast(`Damaged samples left out: ${c.bad.join(', ')}.`, 'warn', 8000);
  });
  const putPatterns = guard('Put in patterns', async () => {
    const st = stateOf(g); if (st.patterns.size < B.PATTERNS || !st.songs) { toast('First read the patterns and songs: select Get all on the Pattern page.', 'warn', 5000); return; }
    const patterns = new Uint8Array(B.PATTERNS * D.PATTERN); upTo(B.PATTERNS).forEach((i) => patterns.set(patternAt(st, i), i * D.PATTERN));
    S.bytes = C.putParts(S.bytes, { patterns, songs: D.joinSongs(upTo(B.SONGS).map((i) => songAt(st, i))), global: g.loadedKeys?.has?.('global') ? g.objectData.global : null });
    S.changed = true; toast('The patterns, songs and global settings of the editor are in the card file now.', 'good', 4000);
  });
  const saveFile = guard('Save card file', async () => {
    const r = await formDialog('Save card file', [{ key: 'n', label: 'Name (8 letters and digits)', type: 'text', value: S.name.replace(/\.esx$/i, '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 8) || 'ESXDATA' }], 'Save', 'Copy it to the card. On the ESX-1 load all data from it (Global mode, Card): it replaces everything there.');
    if (!r) return;
    const name = String(r.n ?? '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 8); if (!name) return;
    const file = C.buildCard(S.bytes, S.samples);
    downloadBlob(file, `${name}.ESX`); S.name = `${name}.ESX`; U.saved();
  });
  const toLibrary = guard('Branch Library', async () => {
    const p = C.partsOf(S.bytes), ctx = g.ctx, size = B.BANK * D.PATTERN;
    await g.host.library.put({ device: g.entry.id, name: `Card file ${S.name}`, bytes: joinMsgs([...upTo(4).map((b) => M.bank(ctx, b, p.patterns.slice(b * size, (b + 1) * size))), M.songs(ctx, p.songs), M.global(ctx, p.global)]), kind: 'sysex', notes: 'Patterns, songs and global settings of a card file' });
    g.emit('library'); toast('The patterns, songs and global settings are in the Branch Library.', 'good', 4000);
  });
  const exportAll = guard('Export', async () => { busy('Making the WAV files'); await new Promise((r) => { setTimeout(r, 20); }); downloadBlob(zipBytes(sorted().map((s) => ({ name: `${fileOf(s)}.wav`, bytes: C.wavOfSample(s) }))), 'ESX-1 samples.zip', 'application/zip'); });

  /** Files into the card file; into: the sample they replace. */
  async function take(files, into = null) {
    busy('Reading the files');
    const read = [];
    for (const f of files) { const bytes = await bytesIn(f), own = C.ownSample(bytes); read.push({ name: f.name, own, sound: own ? null : await readSound(bytes) }); }
    let how = 'stereo';
    if (read.some((x) => x.sound?.channels.length > 1)) {
      const r = await formDialog('Import', [{ key: 'how', label: 'Stereo files', type: 'select', value: into && !into.stereo ? 'mix' : 'stereo', options: [['stereo', 'Stereo (twice the room)'], ['mix', 'Mono: both channels mixed'], ['left', 'Mono: left channel'], ['right', 'Mono: right channel']].map(([value, label]) => ({ value, label })) }], 'Import');
      if (!r) return;
      how = r.how;
    }
    let list = [...S.samples];
    const done = [];
    for (const x of read) {
      busy(`Converting ${x.name}`);
      let s = x.own;
      if (!s) { const u = await toUnit(x.sound, how, async (p) => { busy(`Converting ${x.name}: ${Math.round(100 * p)} %`); await new Promise((r) => { setTimeout(r, 0); }); }); s = C.sampleFrom(u.channels, u.rate, { name: x.name.replace(/\.[^.]+$/, '').replace(/^\d{3}( stereo)? /, ''), loop: u.loop, old: into }); }
      const named = Number(/^(\d{3})\b/.exec(x.name)?.[1] ?? 0), n = into && into.stereo === s.stereo ? into.n : freeNumber(into ? list.filter((y) => y !== into) : list, s.stereo, into ? into.n : named);
      if (n < 0) throw new Error(`No free number for ${x.name}. Remove a sample first.`);
      const next = { ...s, n };
      list = into ? list.map((y) => (y === into ? next : y)) : [...list, next];
      C.buildCard(S.bytes, list); // (refuses what does not fit)
      keep(list); done.push(C.labelOf(next));
      if (into) break;
    }
    toast(`${into ? 'Replaced' : 'Imported'}: ${done.join(', ')}.`, 'good', 4000);
  }
  const importFiles = guard('Import', async () => { const files = await pickFiles(FILES, true); if (files.length) await take(files); });
  const replace = (s) => guard('Replace', async () => { const files = await pickFiles(FILES); if (files.length) await take(files, s); });
  const swap = (s, next) => { keep(S.samples.map((x) => (x === s ? next : x))); render(); }, set = (s, patch) => swap(s, C.change(s, patch));
  const listen = (s) => {
    const key = C.labelOf(s), r = C.read(s); if (playing(key)) { stop(); return; }
    play({ channels: C.soundOf(s).map((x) => Float32Array.from(x, (v) => v / 32768)), rate: Math.max(3000, Math.min(192000, 44100 * 2 ** (r.tune / 12))) }, { from: r.start, to: r.end + 1, key, onEnd: () => { if (!gone) render(); } }).then(() => { if (!gone) render(); }, (err) => g.error?.(err, 'Play'));
  };

  function row(s) {
    const key = C.labelOf(s), r = C.read(s), used = new Set(S.samples.filter((x) => x.stereo === s.stereo && x !== s).map((x) => x.n)), last = s.frames - 1;
    const name = h('input', { type: 'text', maxlength: 8, size: 9, value: r.name, title: 'Name, up to 8 letters, digits and signs', onchange: () => set(s, { name: name.value.replace(/[^ -~]/g, '_').slice(0, 8) }) });
    return h('tr',
      h('td', pick(upTo(s.stereo ? C.STEREO : C.MONO).filter((n) => !used.has(n)).map((n) => [n, C.labelOf({ n, stereo: s.stereo })]), s.n, (n) => swap(s, { ...s, n }), 'Its number in the patterns')),
      h('td', name),
      h('td', { title: `${s.frames} samples at ${r.rate} Hz` }, `${(s.frames / r.rate).toFixed(2)} s`),
      h('td', number(r.start, 0, r.end, (v) => set(s, { start: v }), 'Start, in samples')),
      h('td', number(r.end, r.start, last, (v) => set(s, { end: v, ...(r.loop !== null && r.loop >= v ? { loop: null } : {}) }), 'End, in samples')),
      h('td', s.stereo ? '-' : h('div.row', h('input', { type: 'checkbox', checked: r.loop !== null, disabled: r.end <= r.start, title: 'Loop from here to End', onchange: () => set(s, { loop: r.loop === null ? r.start : null }) }), r.loop === null ? null : number(r.loop, 0, r.end - 1, (v) => set(s, { loop: v }), 'Loop start, in samples'))),
      h('td', number(r.tune, -64, 64, (v) => set(s, { tune: v }), 'Tune, in semitones', 0.01)),
      h('td', number(r.stretch, 0, 128, (v) => set(s, { stretch: v }), 'Length in 16th notes, for the stretch parts. 0: off')),
      h('td', s.stereo ? '-' : r.slices || '-'),
      h('td.row', h('button.btn.small.ghost', { title: 'Hear it here', 'aria-label': 'Hear it here', onclick: () => listen(s) }, playing(key) ? icon('stop') : icon('play')),
        h('button.btn.small.ghost', { title: 'Save as a WAV file. Imported again unchanged, it gives the same bytes', onclick: () => downloadBlob(C.wavOfSample(s), `${fileOf(s)}.wav`, 'audio/wav') }, icon('file-export'), 'Save WAV'),
        h('button.btn.small.ghost', { title: 'Another sound in its place: WAV or AIFF', onclick: replace(s) }, 'Replace'),
        h('button.btn.small.ghost', { title: 'Remove it from the card file', onclick: () => { stop(); keep(S.samples.filter((x) => x !== s)); render(); } }, 'Remove')));
  }
  function render() {
    U.changed(); clear(head); clear(body);
    const some = !!S.bytes;
    head.append(h('div.row', h('h1', 'Samples'), some ? h('span', S.name) : null, S.changed ? h('span.badge.warn', { title: 'Changed here, not saved as a file' }, 'not saved') : null, some ? U.el : null));
    body.append(shortNote('No MIDI message carries a sample: they travel as a card file. On the ESX-1, save all data on the card (Global mode, Card). Then open the .ESX file here.'),
      h('div.row',
        h('button.btn.small', { onclick: openFile, title: 'Open a file of all data of the ESX-1 (.ESX)' }, 'Open card file'),
        some ? h(`button.btn.small${S.changed ? '.primary' : ''}`, { onclick: saveFile }, 'Save card file') : null,
        some ? h('button.btn.small', { onclick: importFiles, title: 'WAV or AIFF files. Rates from 11025 to 96000 Hz stay as they are' }, 'Import samples') : null,
        some ? h('button.btn.small.ghost', { onclick: exportAll, disabled: !S.samples.length, title: 'All samples as WAV files in a ZIP file' }, 'Export all') : null,
        some ? h('button.btn.small.ghost', { onclick: putPatterns, title: 'The patterns, songs and global settings of the editor replace those in the card file' }, 'Put in patterns') : null,
        some ? h('button.btn.small.ghost', { onclick: toLibrary, title: 'The patterns, songs and global settings of the card file as an entry of the Branch Library' }, 'Patterns to Branch Library') : null));
    if (!some) return;
    const r = C.room(S.samples);
    body.append(h('div.small.muted', `${S.samples.length} samples. Room for ${r.seconds.toFixed(1)} s more in mono at 44.1 kHz (${Math.round(100 * r.used)} % used).`),
      S.samples.length ? h('div.table-wrap', h('table.list', h('thead', h('tr', ['Number', 'Name', 'Length', 'Start', 'End', 'Loop', 'Tune', 'Stretch step', 'Slices', ''].map((t) => h('th', t)))), h('tbody', sorted().map(row)))) : h('p.muted', 'No samples.'));
  }
  names(); render();
  return { destroy() { gone = true; stop(); U.destroy(); } };
}
