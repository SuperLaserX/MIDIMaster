// The ES-1's own pages. Song events: what the unit recorded while a song played (hits, knob moves, mutes, tempo), one position
// at a time; kept in the editor until Send, as the song's steps. Samples: a card file (.ES1), opened, changed and saved again;
// no MIDI message carries a sample (korg-es1-card.js).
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
import * as D from './korg-es1-data.js';
import * as C from './korg-es1-card.js';
import { RATE } from './korg-es1-codec.js';

const { upTo } = D;
const pick = (options, value, onchange, title = '') => { const s = lazySelect(options, () => value, { title, onchange: () => onchange(Number(s.value)) }); return s; };
const number = (value, min, max, onchange, title = '') => { const i = h('input', { type: 'number', min, max, value, title, onchange: () => { const v = Math.max(min, Math.min(max, Math.round(Number(i.value) || 0))); i.value = String(v); onchange(v); } }); return i; };

// ------------------------------------------------------------------ song events
export function eventsPage(root, g, def) {
  const { stateOf, songAt } = def.es1, st = stateOf(g), at = (g.grooveState ??= {}).es1Events ??= { song: 0, step: 0 };
  const head = h('div.obj-top.groove-top'), bar = batchBar(g, def), body = h('div.col');
  root.append(head, bar, body);
  const data = () => songAt(st, at.song);
  function put(steps) { def.es1.keepSong(st, at.song, D.songBytes(steps, data())); g.emit('groove-batch'); U.changed(); render(); }
  // undo of the song shown; the position of the change comes into view
  const U = watchUndo({ keep: at, id: () => at.song, read: data, same: sameBytes, size: (d) => (d?.length ?? 0) / 8, write: (d, was) => {
    const now = D.songSteps(d), old = D.songSteps(was), text = (s) => JSON.stringify(s), moved = now.findIndex((s, i) => text(s) !== text(old[i]));
    if (moved >= 0 && text(now[at.step]) === text(old[at.step])) at.step = moved;
    def.es1.keepSong(st, at.song, d); g.emit('groove-batch'); keepScroll(root, render);
  } });
  function change(events) { const steps = D.songSteps(data()); steps[at.step].events = events.map((e, i) => [e, i]).sort((a, b) => a[0][0] - b[0][0] || a[1] - b[1]).map(([e]) => e); put(steps); }
  function valueOf(e, set) {
    const c = D.eventChoices(e[1]);
    if (c === 'none') return '';
    if (c === 'parts') return h('div.row', pick([[0x40, 'Mute'], [0, 'Solo']], e[2] & 0x40, (v) => set(v | e[2] & 63), 'Mute: the parts marked here sound. Solo: only they sound; none marked: all'), D.halfParts(e[1]).map((n, b) => h('label.small', h('input', { type: 'checkbox', checked: !!(e[2] >> b & 1), onchange: () => set(e[2] ^ 1 << b) }), D.PART_NAMES[n])));
    return c ? pick(c, e[2], set) : h('div.row', number(e[2], 0, 127, set, 'Value, 0-127'), D.eventValue(e[1], e[2]) === String(e[2]) ? null : h('span.small.muted', D.eventValue(e[1], e[2])));
  }
  function render() {
    clear(head); clear(body);
    const d = data(), steps = d ? D.songSteps(d) : [];
    at.step = Math.max(0, Math.min(at.step, steps.length - 1));
    const step = steps[at.step], total = d ? D.eventsOf(d) : 0;
    head.append(h('h1', 'Song events'), pick(upTo(D.SONGS).map((i) => [i, `${D.songLabel(i)}${songAt(st, i) ? `  ${D.songWord(songAt(st, i))}` : ''}`]), at.song, (v) => { at.song = v; at.step = 0; U.open(); render(); }, 'Song'));
    if (!d) { body.append(h('p.muted', 'Songs not read yet. Select Get all.')); return; }
    head.append(pick(steps.map((s, i) => [i, `Position ${i + 1}: ${D.patternLabel(s.pattern)}${s.events.length ? ` (${s.events.length})` : ''}`]), at.step, (v) => { at.step = v; render(); }, 'Position in the song'), U.el);
    const events = step.events, full = total >= D.EVENTS_MAX;
    const edit = (k, change1) => change(events.map((e, i) => (i === k ? change1([...e]) : e)));
    body.append(shortNote('What was recorded while the song played: hits, knob moves, mutes and tempo. A position is one pass of its pattern.'),
      h('div.row',
        h('button.btn.small', { disabled: full, title: 'Add an event at this position', onclick: () => change([...events, events.length ? [...events.at(-1)] : [0, 0x80, 0]]) }, icon('plus'), 'Add event'),
        h('button.btn.small.ghost', { disabled: !events.length, title: 'Remove the events of this position', onclick: () => change([]) }, 'Clear position'),
        h('button.btn.small.ghost', { disabled: !total, title: 'Remove the events of every position', onclick: () => put(steps.map((s) => ({ ...s, events: [] }))) }, 'Clear song'),
        h('span.small.muted', `${events.length} here, ${total} in the song`)),
      events.length ? h('div.table-wrap', h('table.list', h('thead', h('tr', ['Step', 'Event', 'Value', ''].map((t) => h('th', t)))), h('tbody', events.map((e, k) => h('tr',
        h('td', number(e[0] + 1, 1, 64, (v) => edit(k, (x) => { x[0] = v - 1; return x; }), 'Step of the pattern, 1-64')),
        h('td', pick(D.EVENT_KINDS, e[1], (v) => edit(k, (x) => { x[1] = v; const c = D.eventChoices(v); if (c === 'none') x[2] = 0; else if (c === 'parts') x[2] = 0x7f; else if (c && !c.some(([y]) => y === x[2])) x[2] = c[0][0]; return x; }))),
        h('td', valueOf(e, (v) => edit(k, (x) => { x[2] = v; return x; }))),
        h('td', h('button.btn.small.ghost', { title: 'Remove this event', 'aria-label': 'Remove this event', onclick: () => change(events.filter((_, i) => i !== k)) }, icon('xmark')))))))) : h('p.muted', 'No events at this position.'));
  }
  const off = g.on('groove-batch', (w) => { if (w?.reload) { U.open(); render(); } });
  U.open(); render();
  return { destroy() { off?.(); U.destroy(); bar.destroy(); } };
}

// ------------------------------------------------------------------ samples
const secs = (n) => `${(n / RATE).toFixed(2)} s`;
const FILES = '.wav,.wave,.aif,.aiff,.aifc';
const bytesIn = async (f) => new Uint8Array(await f.arrayBuffer());
/** A free number for a sample, from `want` on. */
export const freeNumber = (samples, stereo, want = 0) => { const used = new Set(samples.filter((s) => s.stereo === stereo).map((s) => s.n)), max = stereo ? C.STEREO : C.MONO; for (let k = 0; k < max; k++) if (!used.has((want + k) % max)) return (want + k) % max; return -1; };
/** 16-bit channels at 32 kHz of a sound file. how: 'stereo', 'mix', 'left', 'right'. */
export async function toUnit(sound, how, say) {
  let ch = sound.channels.length === 1 ? sound.channels : how === 'stereo' && sound.channels.length === 2 ? sound.channels : mono(sound.channels, how === 'stereo' ? 'mix' : how);
  ch = await resample(ch, sound.rate, RATE, say);
  if (peak(ch) > 1) ch = normalize(ch, 0);
  return ch.map((x) => Int16Array.from(x, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768)))));
}

export function samplesPage(root, g, def) {
  const { stateOf, songAt, patternAt } = def.es1, S = (g.grooveState ??= {}).es1Card ??= { bytes: null, samples: [], name: '', changed: false };
  const head = h('div.obj-top'), body = h('div.col');
  root.append(head, body);
  let gone = false;
  let working = false;
  const busy = (t) => { working = !!t; g.setBusy?.(t ? 1 : 0, t); };
  const guard = (what, run) => async () => { try { await run(); } catch (err) { g.error?.(err, what); } finally { busy(''); if (!gone) render(); } };
  const sorted = () => [...S.samples].sort((a, b) => a.stereo - b.stereo || a.n - b.n);
  const U = setUndo(S, { keys: ['samples', 'bytes'], busy: () => working, bytes: (x) => x.samples.reduce((n, s) => n + s.data.reduce((m, d) => m + d.length, 0), 0), show: () => { stop(); if (!gone) render(); } });
  const mayLose = async () => !S.changed || confirmDialog('Samples', 'The changes to this card file are not saved. Go on without them?', 'Go on');

  const openFile = guard('Open card file', async () => {
    const [f] = await pickFiles('.es1'); if (!f || !(await mayLose())) return;
    const c = C.openCard(await bytesIn(f)); stop();
    Object.assign(S, { bytes: c.bytes, samples: c.samples, name: f.name }); U.fresh(true);
    if (c.bad.length) toast(`Damaged samples left out: ${c.bad.join(', ')}.`, 'warn', 8000);
  });
  /** The patterns, songs and global settings as the editor holds them; what was not read is empty. */
  function ofEditor() {
    const st = stateOf(g), patterns = new Uint8Array(D.PATTERNS * D.PATTERN), global = Uint8Array.from(g.loadedKeys?.has?.('global') ? g.objectData.global : D.initGlobal());
    upTo(D.PATTERNS).forEach((i) => patterns.set(patternAt(st, i) ?? D.initPattern(), i * D.PATTERN));
    return { patterns, global, songs: D.joinSongs(upTo(D.SONGS).map((i) => songAt(st, i) ?? D.initSong())), whole: !!st.at };
  }
  const newFile = guard('New card file', async () => { if (!(await mayLose())) return; stop(); Object.assign(S, { bytes: C.newCard(ofEditor()), samples: [], name: '' }); U.fresh(false); });
  const putPatterns = guard('Put in patterns', async () => {
    const p = ofEditor(); if (!p.whole) { toast('First read the patterns and songs: select Get all on the Pattern page.', 'warn', 5000); return; }
    S.bytes = C.putParts(S.bytes, p); S.changed = true; toast('The patterns, songs and global settings of the editor are in the card file now.', 'good', 4000);
  });
  const saveFile = guard('Save card file', async () => {
    const was = /^([1-9])\.es1$/i.exec(S.name)?.[1] ?? '1';
    const r = await formDialog('Save card file', [{ key: 'n', label: 'File on the card', type: 'select', value: was, options: upTo(9).map((i) => ({ value: String(i + 1), label: `${i + 1}.ES1` })) }], 'Save', 'Copy it to the card, not into a folder. On the ES-1 load it with All Load (Shift + step key 15): it replaces everything there.');
    if (!r) return;
    const file = C.buildCard(S.bytes, S.samples);
    downloadBlob(file, `${r.n}.ES1`); S.name = `${r.n}.ES1`; U.saved();
  });
  const toLibrary = guard('Branch Library', async () => {
    const p = C.partsOf(S.bytes), ctx = g.ctx;
    await g.host.library.put({ device: g.entry.id, name: `Card file ${S.name || 'new'}`, bytes: joinMsgs([D.M.patterns(ctx, p.patterns), D.M.songs(ctx, p.songs), D.M.global(ctx, p.global)]), kind: 'sysex', notes: 'Patterns, songs and global settings of a card file' });
    g.emit('library'); toast('The patterns, songs and global settings are in the Branch Library.', 'good', 4000);
  });
  const exportAll = guard('Export', async () => { busy('Making the WAV files'); await new Promise((r) => { setTimeout(r, 20); }); downloadBlob(zipBytes(sorted().map((s) => ({ name: `${C.labelOf(s)}.wav`, bytes: C.wavOfSample(s) }))), 'ES-1 samples.zip', 'application/zip'); });

  /** Files into the card file; into: the sample they replace. */
  async function take(files, into = null) {
    busy('Reading the files');
    const read = [];
    for (const f of files) { const bytes = await bytesIn(f), own = C.ownSample(bytes); read.push({ name: f.name, own, sound: own ? null : await readSound(bytes) }); }
    const wide = read.some((x) => x.sound?.channels.length > 1);
    let how = 'stereo';
    if (wide) {
      const r = await formDialog('Import', [{ key: 'how', label: 'Stereo files', type: 'select', value: into && !into.stereo ? 'mix' : 'stereo', options: [['stereo', 'Stereo (twice the room, parts 1 and 3 only)'], ['mix', 'Mono: both channels mixed'], ['left', 'Mono: left channel'], ['right', 'Mono: right channel']].map(([value, label]) => ({ value, label })) }], 'Import');
      if (!r) return;
      how = r.how;
    }
    let list = [...S.samples];
    const done = [];
    for (const x of read) {
      busy(`Converting ${x.name}`);
      const s = x.own ?? await C.sampleFrom(await toUnit(x.sound, how), into, async (p) => { busy(`Converting ${x.name}: ${Math.round(100 * p)} %`); await new Promise((r) => { setTimeout(r, 0); }); });
      const named = Number(/^(\d\d)(\.s)?\./i.exec(x.name)?.[1] ?? 0), n = into && into.stereo === s.stereo ? into.n : freeNumber(into ? list.filter((y) => y !== into) : list, s.stereo, into ? into.n : named);
      if (n < 0) throw new Error(`No free number for ${x.name}. Remove a sample first.`);
      const next = { ...s, n };
      list = into && S.samples.includes(into) ? list.map((y) => (y === into ? next : y)) : [...list, next];
      C.buildCard(S.bytes, list); // (refuses what does not fit)
      S.samples = list; S.changed = true; done.push(C.labelOf(next));
      if (into) break;
    }
    toast(`${into ? 'Replaced' : 'Imported'}: ${done.join(', ')}.`, 'good', 4000);
  }
  const importFiles = guard('Import', async () => { const files = await pickFiles(FILES, true); if (files.length) await take(files); });
  const replace = (s) => guard('Replace', async () => { const files = await pickFiles(FILES); if (files.length) await take(files, s); });
  const set = (s, patch) => { S.samples = S.samples.map((x) => (x === s ? { ...x, ...patch } : x)); S.changed = true; render(); };
  const listen = (s) => { const key = C.labelOf(s); if (playing(key)) { stop(); return; } play({ channels: C.soundOf(s).map((x) => Float32Array.from(x, (v) => v / 32768)), rate: RATE }, { from: s.start, to: s.end + 1, key, onEnd: () => { if (!gone) render(); } }).then(() => { if (!gone) render(); }, (err) => g.error?.(err, 'Play')); };

  function row(s) {
    const key = C.labelOf(s), used = new Set(S.samples.filter((x) => x.stereo === s.stereo && x !== s).map((x) => x.n)), max = s.stereo ? C.STEREO : C.MONO;
    return h('tr',
      h('td', pick(upTo(max).filter((n) => !used.has(n)).map((n) => [n, C.labelOf({ n, stereo: s.stereo })]), s.n, (n) => set(s, { n }), 'Its number in the patterns')),
      h('td', secs(s.frames)),
      h('td', number(s.start, 0, s.end, (v) => set(s, { start: v }), 'Start, in samples (32000 a second)')),
      h('td', number(s.end, s.start, s.frames - 1, (v) => set(s, { end: v }), 'End, in samples')),
      h('td', number(s.fade, 0, s.frames, (v) => set(s, { fade: v }), 'Fadeout, in samples')),
      h('td', s.slices ? `${s.slices}, ${s.tempo.toFixed(1)} BPM` : '-'),
      h('td.row', h('button.btn.small.ghost', { title: 'Hear it here', 'aria-label': 'Hear it here', onclick: () => listen(s) }, playing(key) ? icon('stop') : icon('play')),
        h('button.btn.small.ghost', { title: 'Save as a WAV file. Imported again unchanged, it gives the same bytes', onclick: () => downloadBlob(C.wavOfSample(s), `${key}.wav`, 'audio/wav') }, icon('file-export'), 'Save WAV'),
        h('button.btn.small.ghost', { title: 'Another sound in its place: WAV or AIFF', onclick: replace(s) }, 'Replace'),
        h('button.btn.small.ghost', { title: 'Remove it from the card file', onclick: () => { stop(); S.samples = S.samples.filter((x) => x !== s); S.changed = true; render(); } }, 'Remove')));
  }
  function render() {
    U.changed(); clear(head); clear(body);
    const some = !!S.bytes;
    head.append(h('div.row', h('h1', 'Samples'), some ? h('span', S.name || 'New card file') : null, S.changed ? h('span.badge.warn', { title: 'Changed here, not saved as a file' }, 'not saved') : null, some ? U.el : null));
    body.append(shortNote(`No MIDI message carries a sample: they travel as a card file. On the ES-1: Shift + step key 15 (Card), Save. Then open the file here.`),
      h('div.row',
        h('button.btn.small', { onclick: openFile, title: 'Open a card file of the ES-1: 1.ES1 to 9.ES1' }, 'Open card file'),
        h('button.btn.small.ghost', { onclick: newFile, title: 'A card file without samples, with the patterns and songs the editor holds' }, 'New card file'),
        some ? h(`button.btn.small${S.changed ? '.primary' : ''}`, { onclick: saveFile }, 'Save card file') : null,
        some ? h('button.btn.small', { onclick: importFiles, title: 'WAV or AIFF files, at any rate: they become 32 kHz' }, 'Import samples') : null,
        some ? h('button.btn.small.ghost', { onclick: exportAll, disabled: !S.samples.length, title: 'All samples as WAV files in a ZIP file' }, 'Export all') : null,
        some ? h('button.btn.small.ghost', { onclick: putPatterns, title: 'The patterns, songs and global settings of the editor replace those in the card file' }, 'Put in patterns') : null,
        some ? h('button.btn.small.ghost', { onclick: toLibrary, title: 'The patterns, songs and global settings of the card file as an entry of the Branch Library' }, 'Patterns to Branch Library') : null));
    if (!some) return;
    const r = C.room(S.samples);
    body.append(h('div.small.muted', `${S.samples.length} samples. Room for ${r.seconds.toFixed(1)} s more in mono (${Math.round(100 * Math.max(r.flash, r.sound))} % used).`),
      S.samples.length ? h('div.table-wrap', h('table.list', h('thead', h('tr', ['Number', 'Length', 'Start', 'End', 'Fadeout', 'Slices', ''].map((t) => h('th', t)))), h('tbody', sorted().map(row)))) : h('p.muted', 'No samples.'));
  }
  render();
  return { destroy() { gone = true; stop(); U.destroy(); } };
}
