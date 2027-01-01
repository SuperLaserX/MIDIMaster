// The Songs page of the K2000, K2500, K2600 and K2661: the unit's songs with the settings of its EditSong COMMON and ARRANGE pages, each
// track's channel, the events in the shared pattern editors, MIDI files in and out, and the Head Library. The modules:
// kurzweil-k2000-song.js the format, -songgroove.js the events as a pattern, -drums.js which tracks play a drum kit.
// A setting of a song in RAM is changed in the unit at once; anything that changes the song's size stays here until Write.

import { h, clear, toast, formDialog, confirmDialog, dialog, downloadBlob, safeFileName, pickFiles } from '../../core/ui/dom.js';
import { chooseSub } from '../../core/ui/mainlib.js';
import { fromBase64 } from '../../core/mainlib/format.js';
import {
  TRACK_FIELDS, STEP_FIELDS, TRACKS, NEW_SONG, MAX_SONG, PPQ, readField, writeField, readMute, writeMute, fieldRange, decodeSong, commonOffset, trackSummary,
  songLength, addStep, deleteStep, importSmf, exportSmf,
} from './kurzweil-k2000-song.js';
import { songToPattern, patternToSong, ctlOfMessage, knobMessages, ctlLabel } from './kurzweil-k2000-songgroove.js';
import { drumSource, songDrumTracks } from './kurzweil-k2000-drums.js';
import { build, parse, MSG, NAME_RULE } from './kurzweil-k2000-protocol.js';
import { splitSysex } from '../../core/midi/describe.js';
import { cleanName, nameHint } from '../generic/namefield.js';
import { view as grooveView } from '../generic/views/groove-pattern.js';
import { barTicks } from '../generic/groove/model.js';
import { commonFields, fieldText, fieldChoices, songPatch } from './kurzweil-k2500-song.js';
import { RAM_FROM, freeId } from './kurzweil-k2500-unit.js';
import { T, intId, validId, hexBytes } from './kurzweil-k2500-model.js';

const ID_RULE = '1-75, 100-119, 200-219 ... 900-919';
/** A sample known by name only (one in ROM: the unit does not send it): a soundblock without parts. */
const NAMED = Uint8Array.from([0, 1, 255, 255, 0, 8, 0, 0, 0, 0, 0, 0]);

/**
 * K: the unit's tools (kurzweil-k2500-unit.js). masterStart: the Master table of a unit that is not connected. What the K2000 has of
 * its own: last: where the song shown last is remembered; rom: its ROM sounds are known (no read for their drum names); wants(type,
 * id): what is read for them; programInfo(id): a program by name; patch(entry, song): its Head Library patch.
 */
export function songsPage(root, K, params = {}, { masterStart = '', last = null, rom = false, wants = () => true, programInfo: known = null, patch = songPatch } = {}) {
  const { g, client, name: UNIT } = K, FIELDS = commonFields(K.id), LAST = last ?? `midimaster.${K.id}.last.song`;
  const st = { list: [], cur: null, dirty: false, whole: false, locked: false, report: null, master: null, gone: false };
  const ev = { root: h('div.k2-song-events'), view: null, drums: null, ram: { programs: {}, keymaps: {}, soundblocks: {} }, cache: new WeakMap(), song: null, state: {}, run: 0 };
  const cards = {}, online = K.online;
  const tidy = (s) => cleanName(s, NAME_RULE);

  const picker = h('select.k2-obj-pick', { title: 'Song (number and name)', onchange: () => open(Number(picker.value)) }), head = h('div'), body = h('div');
  root.append(
    h('div.row', h('h1.grow', 'Songs'), h('button.btn', { title: 'Read the list of songs again', onclick: () => refresh(st.cur?.id) }, 'Refresh')),
    h('div.sub', 'The unit\'s songs: settings, events and arrangement, and MIDI files in and out.'),
    h('div.row.k2-obj-bar', picker, h('span.grow'),
      h('button.btn', { title: 'A Standard MIDI File (type 0 or 1) as a new song', onclick: importMidi }, 'Import MIDI file...'),
      h('button.btn', { title: 'The song as a Standard MIDI File', onclick: exportMidi }, 'Export MIDI file...'),
      h('button.btn', { title: 'An empty song here; Write puts it in the unit', onclick: newSong }, 'New'),
      h('button.btn', { title: 'Write a copy to another ID', onclick: copyTo }, 'Copy...'),
      h('button.btn', { title: 'The song as a SysEx file', onclick: exportSyx }, 'Export .syx'),
      h('button.btn', { onclick: addToLibrary }, 'Add to Head Library'),
      h('button.btn', { onclick: loadFromLibrary }, 'Load from Head Library...')),
    head, body);

  // ------------------------------------------------------------------ list
  async function refresh(openId = null) {
    if (online()) {
      try { st.list = await K.list(T.SONG); } catch (err) { K.error(err, 'Reading the songs'); }
      if (!st.master) { try { st.master = Uint8Array.from((await client.readObject(T.MASTER, 16)).data); } catch { /* the starting settings do */ } }
    } else st.list = [{ id: 1, name: 'NewSong', inRam: false, size: NEW_SONG.length }];
    if (st.gone) return;
    renderPicker();
    let want = openId;
    if (want === null) { try { want = Number(localStorage.getItem(LAST)) || null; } catch { /* storage unavailable */ } }
    if (!st.list.some((i) => i.id === want)) want = st.list.find((i) => i.inRam)?.id ?? st.list[0]?.id ?? null;
    if (want !== null && !st.cur?.isNew) await open(want, true); else render();
  }
  function renderPicker() {
    const opt = (i) => h('option', { value: i.id }, `${i.id}${i.inRam ? '*' : ' '}${i.name || 'Unnamed'}`), ram = st.list.filter((i) => i.inRam), rom = st.list.filter((i) => !i.inRam);
    clear(picker).append(st.cur?.isNew ? h('option', { value: -1 }, `(new) ${st.cur.name}`) : null,
      ram.length ? h('optgroup', { label: 'RAM' }, ram.map(opt)) : null, rom.length ? h('optgroup', { label: 'ROM' }, rom.map(opt)) : null);
    picker.value = String(st.cur?.isNew ? -1 : st.cur?.id ?? '');
  }
  /** The song a ChainTo or a step names: {name, inRam} or null. */
  const songName = (id) => st.list.find((x) => x.id === id) ?? (st.cur?.isNew && st.cur.id === id ? { name: st.cur.name, inRam: true } : null);
  const firstFree = () => freeId(T.SONG, st.list) ?? RAM_FROM;
  async function idDialog(title, id, name, okLabel) {
    const r = await formDialog(title, [{ key: 'id', label: `ID (${ID_RULE})`, type: 'number', value: id, min: 1, max: 919 }, { key: 'name', label: 'Name', value: name, maxlength: NAME_RULE.length }], okLabel, 'A song in RAM at that ID is replaced.');
    if (!r) return null;
    if (!validId(T.SONG, r.id)) { toast(`${r.id} is no ID a song can have (${ID_RULE}).`, 'warn', 6000); return null; }
    return r;
  }
  const discardOk = async () => !st.dirty || confirmDialog('Discard changes?', `The changes to ${st.cur.name} are not in the ${UNIT}.`, 'Discard', true);
  /** Show a song that is only here so far. */
  function hold(name, data, report = null) {
    st.cur = { id: firstFree(), name: tidy(name) || 'Song', data: Uint8Array.from(data), inRam: false, isNew: true };
    Object.assign(st, { dirty: true, whole: false, locked: false, report });
    renderPicker(); render();
  }

  // ------------------------------------------------------------------ read, write
  async function open(id, quiet = false) {
    if (id < 0) return;
    if (!quiet && !(await discardOk())) { renderPicker(); return; }
    try {
      const o = online() ? await client.fetchObject(T.SONG, id) : id === 1 ? { name: 'NewSong', data: NEW_SONG, inRam: false } : null;
      if (!o) throw new Error(`There is no song ${id}.`);
      if (st.gone) return;
      st.cur = { id, name: o.name, data: Uint8Array.from(o.data), inRam: !!o.inRam, isNew: false };
      Object.assign(st, { dirty: false, whole: false, locked: false, report: null });
      try { localStorage.setItem(LAST, String(id)); } catch { /* storage unavailable */ }
    } catch (err) { K.error(err, `Song ${id}`); }
    renderPicker(); render();
  }
  async function writeTo(id, name) {
    const cur = st.cur, called = tidy(name);
    try {
      await client.writeObject(T.SONG, id, called, cur.data);
      toast(`Written to song ${id}`, 'good');
      Object.assign(st, { dirty: false, whole: false, cur: { ...cur, id, name: called, isNew: false, inRam: true } });
      K.refreshMemory?.();
      await refresh(id);
    } catch (err) { K.error(err, 'Write'); }
  }
  async function writeAs(title, id, okLabel) {
    if (!st.cur) return;
    if (!online()) { toast(`Connect the ${UNIT} first.`, 'warn'); return; }
    const r = await idDialog(title, id, st.cur.name, okLabel);
    if (r) await writeTo(r.id, r.name);
  }
  const writeDialog = () => writeAs('Write song', st.cur.inRam && !st.cur.isNew ? st.cur.id : firstFree(), 'Write');
  function copyTo() { return writeAs('Copy song', firstFree(), 'Copy'); }
  async function newSong() { if (await discardOk()) hold('New Song', NEW_SONG); }
  async function del() {
    const cur = st.cur;
    if (!(await confirmDialog('Delete song', `Delete song ${cur.id} "${cur.name}" from the unit's memory?`, 'Delete', true))) return;
    try { await client.deleteObject(T.SONG, cur.id); toast(`Deleted song ${cur.id}`, 'good'); K.refreshMemory?.(); st.cur = null; render(); await refresh(cur.id); } catch (err) { K.error(err, 'Delete'); }
  }
  async function rename(name) {
    const cur = st.cur;
    cur.name = tidy(name);
    if (!cur.inRam || cur.isNew || !online()) { st.dirty = true; render(); return; }
    try { await client.rename(T.SONG, cur.id, cur.name); st.list = st.list.map((i) => (i.id === cur.id ? { ...i, name: cur.name } : i)); renderPicker(); toast('Renamed', 'good', 1500); } catch (err) { K.error(err, 'Rename'); }
  }
  function exportSyx() { const c = st.cur; if (c) downloadBlob(build.write(0, T.SONG, c.id, 0, c.name, c.data), `Song_${c.id}_${safeFileName(c.name)}.syx`); }

  // ------------------------------------------------------------------ MIDI files
  async function importMidi() {
    const [file] = await pickFiles('.mid,.midi,.smf,.kar,audio/midi');
    if (!file || !(await discardOk())) return;
    const mem = online() ? await K.memory() : null, free = mem ? mem.programFreeK * 1024 - 4096 : MAX_SONG; // the OS leaves 4 KB free
    let r;
    try { r = importSmf(new Uint8Array(await file.arrayBuffer()), { name: tidy(file.name.replace(/\.[^.]*$/, '')) || 'Song', max: Math.min(MAX_SONG, free) }); } catch (err) { toast(`Not loaded: ${K.say(err.message)}`, 'bad', 8000); return; }
    hold(r.name, r.data, { file: file.name, format: r.format, tracks: r.tracks, warning: r.warning, notes: r.notes });
    if (online()) await writeDialog();
  }
  /** A program's name for the export's track names; one of more than three layers is a drum program, in parentheses. */
  function programInfo(id) {
    if (known) return known(id);
    const own = ev.ram.programs[id];
    if (own) return { name: own.name, inRam: own.inRam, drum: own.data?.[2] > 3 };
    return K.names[T.PROGRAM]?.[id] === undefined ? null : { name: K.names[T.PROGRAM][id], inRam: false, drum: false };
  }
  const master = () => st.master ?? hexBytes(masterStart);
  async function exportMidi() {
    const c = st.cur;
    if (!c) return;
    const r = await formDialog('Export MIDI file', [{ key: 'type', label: 'Type', type: 'select', value: '1', options: [{ value: '1', label: 'Type 1: a track per MIDI channel' }, { value: '0', label: 'Type 0: one track' }] }], 'Export');
    if (!r) return;
    try { downloadBlob(exportSmf({ data: c.data, name: c.name }, Number(r.type), { program: programInfo, master: master() }), `${safeFileName(c.name || `Song ${c.id}`)}.mid`, 'audio/midi'); } catch (err) { toast(`Not exported: ${K.say(err.message)}`, 'bad', 8000); }
  }

  // ------------------------------------------------------------------ Head Library
  async function addToLibrary() {
    const c = st.cur;
    if (!c) return;
    try {
      const lib = await g.host.shell.mainLibrary(), sub = await chooseSub(lib, 'Add to the Head Library', { name: `${UNIT} songs`, okLabel: 'Add', device: g.entry });
      if (!sub) return;
      await lib.addPatches(sub, [patch(g.entry, { ...c, file: UNIT })], []);
      toast(`Added ${c.name} to the Head Library`, 'good');
    } catch (err) { K.error(err, 'Add to Head Library'); }
  }
  async function loadFromLibrary() {
    try {
      const lib = await g.host.shell.mainLibrary();
      if (!lib.subs().length) { toast('The Head Library is empty.', 'warn'); return; }
      const sub = await chooseSub(lib, 'Load from the Head Library', { allowNew: false, okLabel: 'Next', device: g.entry });
      if (!sub) return;
      const rows = (await lib.getSub(sub)).patches.filter((r) => /^kurzweil-k2(000|500|600|661)$/.test(r.device) && r.kind === 'song'); // one format
      if (!rows.length) { toast('There are no Kurzweil songs in it.', 'warn'); return; }
      const sel = h('select', rows.map((r, i) => h('option', { value: i }, `${r.name}${r.device === K.id ? '' : ` (${r.model})`}`)));
      if (!(await dialog('Load from the Head Library', h('label.field', 'Song', sel), [{ label: 'Cancel', value: false }, { label: 'Open', value: true, primary: true }]))) return;
      const p = await lib.getPatch(sub, rows[Number(sel.value)].id), data = songOf(p);
      if (!data) throw new Error('There is no song in that patch.');
      if (await discardOk()) hold(p.name, data);
    } catch (err) { K.error(err, 'Load from Head Library'); }
  }

  // ------------------------------------------------------------------ edits
  /** Changed bytes: sent at once for a song in RAM, else kept here. */
  function commit(patches) {
    const list = patches.filter(Boolean), c = st.cur;
    if (!list.length) return;
    if (!c.inRam || c.isNew || !online() || st.whole || st.locked) { if (!st.dirty) { st.dirty = true; renderHead(); } eventsReload(); return; }
    eventsReload();
    for (const p of list) {
      client.load(T.SONG, c.id, p.offset, p.bytes, { key: `song:${c.id}:${p.offset}` }).catch((err) => {
        st.dirty = true; st.whole = true; // the unit no longer holds what is shown here
        if (err.reply?.code === 1) { st.locked = true; renderHead(); return; }
        renderHead(); K.error(err, 'Song');
      });
    }
  }
  function reshape(data) { if (!data) return; st.cur.data = data; st.dirty = true; st.whole = true; render(); }

  // ------------------------------------------------------------------ drawing
  function render() { if (st.gone) return; renderHead(); renderBody(); }
  function renderHead() {
    const c = st.cur;
    clear(head);
    if (!online()) head.append(h('div.notice.warn', 'Not connected. Songs from MIDI files and the Head Library can be edited here. ', h('button.btn.small', { onclick: () => g.nav('intro') }, 'Connect')));
    if (!c) return;
    const box = h('input.pname', {
      value: c.name, maxlength: NAME_RULE.length, spellcheck: false, title: nameHint(NAME_RULE), oninput: () => { const v = tidy(box.value); if (v !== box.value) box.value = v; },
      onkeydown: (e) => { if (e.key === 'Enter') box.blur(); }, onchange: () => rename(box.value),
    });
    const there = c.inRam && !c.isNew;
    head.append(
      h('div.prog-head', h('span.mono.muted', c.isNew ? `(new, ID ${c.id})` : `#${c.id}`), box, h(`span.badge.${there ? 'ram' : 'rom'}`, c.isNew ? 'new' : there ? 'RAM' : 'ROM'),
        st.dirty ? h('span.badge.warn', 'Only here') : null, h('span.small.muted', { title: 'A song has 65000 bytes at most' }, `${c.data.length} bytes`), h('span.grow'),
        h(`button.btn${st.dirty ? '.primary' : ''}`, { title: 'Write the whole song to the unit', onclick: writeDialog, disabled: !online() }, there ? 'Write' : 'Write to RAM...'),
        h('button.btn', { title: 'Back to what the unit holds', onclick: () => { if (c.isNew) { st.cur = null; st.dirty = false; render(); refresh(); } else open(c.id, true); } }, 'Revert'),
        there ? h('button.btn.danger', { onclick: del }, 'Delete') : null),
      !c.inRam && !c.isNew ? h('div.notice', 'A song in ROM: changes stay here until you write it to an ID of its own.') : null,
      st.locked ? h('div.notice.bad', `The ${UNIT} has this song open in its own editor. Press EXIT there, then Write.`) : null,
      st.report ? h(`div.notice${st.report.warning ? '.warn' : ''}`, h('div', `From ${st.report.file} (type ${st.report.format}, ${st.report.tracks} track${st.report.tracks === 1 ? '' : 's'}). `, K.say(st.report.warning)),
        h('div.small', st.report.notes.length ? `Not kept: ${K.say(st.report.notes.join('; '))}.` : 'Everything in the file was kept.')) : null);
  }
  function renderBody() {
    clear(body);
    const c = st.cur;
    if (!c) { body.append(h('div.empty', st.list.length ? 'No song open.' : 'Reading...')); return; }
    if (commonOffset(c.data) < 0) { body.append(h('div.notice.warn', 'This song has no settings the unit accepts.'), tracksCard()); return; }
    cards.common = commonCard(); cards.tracks = tracksCard();
    body.append(cards.common, cards.tracks, eventsCard(), arrangeCard());
  }
  function refreshInfo() {
    if (!cards.common?.parentNode || commonOffset(st.cur.data) < 0) return;
    const c = commonCard(), t = tracksCard();
    cards.common.replaceWith(c); cards.tracks.replaceWith(t); cards.common = c; cards.tracks = t;
  }

  // ------------------------------------------------------------------ events
  function patternOf(data) {
    let p = ev.cache.get(data);
    if (!p) {
      ev.drums = songDrumTracks(data, drumSource({ rom, ...ev.ram }), { master: master() });
      p = songToPattern(data, { name: st.cur?.name ?? '', drums: ev.drums.map((t) => t.drum), labels: ev.drums.map((t) => t.label || '') });
      ev.cache.set(data, p);
    }
    return p;
  }
  function keepPattern(p) {
    const data = patternToSong(p, { base: st.cur.data });
    if (data === st.cur.data) return;
    st.cur.data = data; ev.cache.set(data, p); st.whole = true; st.dirty = true;
    renderHead(); refreshInfo();
  }
  function eventsReload() {
    if (!ev.view || !st.cur) return;
    ev.cache.delete(st.cur.data);
    if (ev.state.pattern) ev.state.pattern.kits = {};
    mountEvents();
  }
  /** The controllers, pressure and bend a track uses, and the Mod Wheel. */
  function lanesOf(p, part) {
    const used = new Set([1]);
    for (const e of p?.events ?? []) if (e.part === part?.key && e.ctl !== undefined && !['prog', 'raw', 'poly', 0, 32].includes(e.ctl)) used.add(e.ctl);
    return [...[...used].filter((k) => typeof k === 'number').sort((a, b) => a - b), ...['bend', 'press'].filter((k) => used.has(k))].map((k) => ({ key: k, label: ctlLabel(k), min: 0, max: k === 'bend' ? 16383 : 127 }));
  }
  const songGroove = () => ({ groove: {
    ppq: PPQ,
    patterns: {
      label: 'Events', banks: [['song', 'Song']], count: 1, slotLabel: () => st.cur.name, embedded: true, window: { bars: 8 }, open: () => patternOf(st.cur.data), keep: (_api, _bank, _i, p) => keepPattern(p), writable: () => true,
      lengths: (p) => { const n = Math.ceil(p.length / barTicks(p)); return Array.from({ length: Math.max(64, n + 32) }, (_, i) => [i + 1, `${i + 1} bar${i ? 's' : ''}`]); },
      noteFields: [{ key: 'offVel', label: 'Off vel', min: 0, max: 127, default: 64, help: 'The note-off velocity' }], note: 'The song\'s 16 tracks. Write puts the changed song in the unit.',
    },
    kits: (kit) => { const t = ev.drums?.[Number(String(kit).slice(1)) - 1]; return t ? { key: kit, label: t.label || 'Drums', map: t.map, note: K.say(t.why) } : null; },
    transport: { tempo: { min: 1, max: 255 }, unit: false, clock: 'none', note: 'Played from here, each track on its channel. The unit needs its MIDI mode set to Multi.' },
    preview: { label: 'Editor plays', channel: (part) => part.channel ?? null, knob: (_part, ctl, value, ch, e) => knobMessages(ctl, value, ch, e), note: 'Plays the song as edited; nothing is written to the unit.' },
    motion: { controls: (p, part) => lanesOf(p, part) }, ctlLabel: (k) => ctlLabel(k), ctlRange: (k) => (k === 'bend' ? { min: 0, max: 16383 } : null),
    record: { live: { ctl: (_part, b) => ctlOfMessage(b), note: 'Notes, controllers, pressure, bend and program changes go into the track shown, or into the track of their channel.' }, trRec: true, tracker: true },
  } });
  /** What the tracks' programs play, read for the drum names: the programs, their keymaps, and the names of the samples. */
  async function readSounds(drums, run) {
    if (!online()) return false;
    const on = () => run === ev.run && !st.gone, src = () => drumSource({ rom: false, programs: ev.ram.programs });
    const read = async (type, id, into) => { if (on()) { try { const o = await client.fetchObject(type, id); into[id] = { name: o.name, data: o.data, inRam: o.inRam }; } catch { into[id] = null; } } };
    const progs = [...new Set(drums.map((t) => t.program).filter((id) => id && !(id in ev.ram.programs) && wants(T.PROGRAM, id)))].slice(0, 16);
    if (!progs.length) return false;
    for (const id of progs) await read(T.PROGRAM, id, ev.ram.programs);
    for (const id of [...new Set(progs.flatMap((p) => src().layers(p) ?? []).map((l) => l[2]).filter((k) => k && !(k in ev.ram.keymaps) && wants(T.KEYMAP, k)))].slice(0, 16)) await read(T.KEYMAP, id, ev.ram.keymaps);
    if (!rom) for (const [id, name] of Object.entries(K.names[T.SAMPLE] ?? {})) ev.ram.soundblocks[id] ??= { name, data: NAMED };
    return on();
  }
  function mountEvents() {
    ev.view?.destroy?.(); ev.view = null; clear(ev.root);
    if (!st.cur || commonOffset(st.cur.data) < 0) return;
    const key = `${st.cur.isNew ? 'new' : st.cur.id}:${st.cur.name}`; // the editors keep their state while a song is open
    if (ev.song !== key) { ev.song = key; ev.state = {}; }
    g.grooveState = ev.state;
    if (ev.state.pattern) ev.state.pattern.pattern = null;
    ev.view = grooveView(ev.root, g, songGroove());
    const run = ++ev.run;
    readSounds(ev.drums ?? [], run).then((more) => { if (more && st.cur) eventsReload(); }).catch(() => {});
  }
  function eventsCard() {
    const n = trackSummary(st.cur.data).tracks.reduce((a, t) => a + t.events, 0);
    const card = h('div.card.fw-card', h('div.card-head', h('h2', 'Events'), h('span.tag', `${n} event${n === 1 ? '' : 's'}`)), ev.root);
    mountEvents();
    return card;
  }

  // ------------------------------------------------------------------ settings
  /** A field's control: a list of the unit's texts, or a number; songs by number and name. */
  function control(f, where = {}) {
    const c = st.cur, v = readField(c.data, f, where), set = (x) => commit([writeField(st.cur.data, f, x, where)]);
    const list = (options, now) => { const sel = h('select', { onchange: () => set(Number(sel.value)) }, options.map((o) => h('option', { value: o.value }, o.text))); sel.value = String(now); return sel; };
    if (f.key === 'song' || f.key === 'chainTo') {
      const cur = v <= 0 ? 0 : v & 255, refs = [...new Set([0, ...st.list.map((i) => intId(T.SONG, i.id)), cur])];
      return list(refs.map((r) => ({ value: r, text: fieldText(f, r, songName, 1, K.id) })), cur);
    }
    const choices = fieldChoices(f, where.track, K.id);
    if (choices && choices.length <= 256) return list(choices.some((o) => o.value === v) ? choices : [...choices, { value: v, text: fieldText(f, v, songName, where.track, K.id) }], v);
    const { min, max } = fieldRange(f, where.track);
    const box = h('input', { type: 'number', min, max, value: v, title: `${fieldText(f, v, songName, where.track, K.id)}; ${min} to ${max}`, onchange: () => { const n = Math.max(min, Math.min(max, Math.round(Number(box.value) || 0))); box.value = n; box.title = `${fieldText(f, n, songName, where.track)}; ${min} to ${max}`; set(n); } });
    return box;
  }
  const byKey = (k) => FIELDS.find((f) => f.key === k), field = (f) => h('div.pfield', h('div.p-label', f.label), control(f));
  function commonCard() {
    const bars = Math.round(songLength(st.cur.data).bars * 10) / 10;
    return h('div.card.fw-card', h('div.card-head', h('h2', 'Common'), h('span.tag', `${bars} bars`)),
      h('div.params', field(byKey('tempo')), h('div.pfield', h('div.p-label', 'TimeSig'), h('div.row.k2-unit', control(byKey('timeSigNum')), h('span', '/'), control(byKey('timeSigDen')))),
        FIELDS.filter((f) => !['tempo', 'timeSigNum', 'timeSigDen'].includes(f.key)).map(field)));
  }
  function tracksCard() {
    const c = st.cur, sum = trackSummary(c.data), has = commonOffset(c.data) >= 0, [drum, dest, chan] = TRACK_FIELDS;
    const rows = sum.tracks.slice(0, TRACKS).map((n, i) => h(`tr${n.events ? '' : '.muted'}`, h('td', String(i + 1)), ...[chan, drum, dest].map((f) => h('td', has ? control(f, { track: i + 1 }) : '')),
      h('td.mono', n.events ? String(n.events) : ''), h('td.mono', n.notes ? String(n.notes) : ''), h('td', n.program === null ? '' : `${n.bank !== null ? `bank ${n.bank} ` : ''}program ${n.program}`), h('td.mono', n.events ? `${Math.floor(n.last / PPQ / 4) + 1}` : '')));
    return h('div.card.fw-card', h('div.card-head', h('h2', 'Tracks'), h('span.tag', sum.tempos ? `${sum.tempos} tempo change${sum.tempos > 1 ? 's' : ''}` : 'one tempo')),
      h('div.table-wrap', h('table.list.small', h('thead', h('tr', ['Track', 'Channel', 'DrumTrack', 'TrackDest', 'Events', 'Notes', 'First program', 'Last bar'].map((x) => h('th', x)))), h('tbody', rows))));
  }
  function arrangeCard() {
    const c = st.cur, steps = decodeSong(c.data).steps.length;
    const rows = Array.from({ length: steps }, (_, i) => i + 1).map((s) => h('tr', h('td', String(s)), ...STEP_FIELDS.map((f) => h('td', control(f, { step: s }))),
      h('td', h('div.k2-mutes', Array.from({ length: TRACKS }, (_, i) => i + 1).map((t) => { const on = !!readMute(c.data, s, t); return h(`button.k2-mute${on ? '.on' : ''}`, { title: `Track ${t}: ${on ? 'muted' : 'plays'}`, onclick: () => { commit([writeMute(c.data, s, t, !on)]); renderBody(); } }, String(t)); }))),
      h('td.nowrap', h('button.btn.small', { title: 'A copy of this step after it', onclick: () => reshape(addStep(c.data, s)) }, '+'), h('button.btn.small', { title: 'Delete this step', disabled: steps <= 1, onclick: () => reshape(deleteStep(c.data, s)) }, '−'))));
    return h('div.card.fw-card', h('div.card-head', h('h2', 'Arrangement'), h('span.tag', { title: 'Each step plays a song; Mutes silence tracks' }, `${steps} step${steps > 1 ? 's' : ''}`)),
      h('div.table-wrap', h('table.list.small', h('thead', h('tr', ['Step', ...STEP_FIELDS.map((f) => f.label), 'Mutes', ''].map((x) => h('th', x)))), h('tbody', rows))),
      h('div.row', h('button.btn.small', { onclick: () => reshape(addStep(c.data)) }, 'Add step')));
  }

  const off = g.on?.('identity', () => { if (online() && !st.dirty) refresh(st.cur?.id ?? null); });
  refresh(params.id ?? null);
  return { destroy() { st.gone = true; off?.(); ev.view?.destroy?.(); ev.run++; } };
}

/** The song a Head Library patch holds (this family's WRITE message, or the K2000's object), or null. */
export function songOf(patch) {
  const n = patch?.native || {}, o = (n.objects || []).find((x) => x.type === T.SONG);
  if (o) return fromBase64(o.data);
  for (const raw of n.syx ? splitSysex(fromBase64(n.syx)) : []) { const m = parse(Uint8Array.from(raw)); if (m?.msg === MSG.WRITE && m.type === T.SONG && m.checksumOk) return m.data; }
  return null;
}
