// Songs: the K2000's song objects (type 112). The settings and arrangement as its EditSong COMMON and ARRANGE pages
// show them (model/song.js: offsets and texts from the OS, run in an emulator), each track's channel and what it
// holds, and Standard MIDI Files: Import makes a new RAM song the way the K2000's own Load SMF does, Export writes the
// file its Save as SMF writes (type 0, or type 1: a track per MIDI channel, named after its program).
// A RAM song takes each change at once (LOAD of the changed bytes); adding or deleting a step, a ROM song or a new
// one stays in the editor until Write.
// Events (row 66): the song's tracks in the shared groove editors (generic/views/groove-pattern.js, embedded): a drum
// track (model/drums.js: DrumTrack, or the keys its program's layers play) in a drum grid named by its kit's sounds,
// the others in a piano roll; the step grid, the tracker (step entry), TR-REC, the event list and the controller lanes
// a click away; the editor plays the song; live recording from a MIDI input. Edits stay in the editor: Write sends the
// whole song (model/songgroove.js).

import { h, clear, toast, formDialog, confirmDialog, dialog, downloadBlob, safeFileName, pickFiles } from '../../../core/ui/dom.js';
import { chooseSub } from '../../../core/ui/mainlib.js';
import { fromBase64 } from '../../../core/mainlib/format.js';
import { T, intId, validId, firstFreeId } from '../model/types.js';
import {
  COMMON_FIELDS, TRACK_FIELDS, STEP_FIELDS, TRACKS, NEW_SONG, MAX_SONG, PPQ, muteParam, readField, writeField, readMute,
  writeMute, fieldText, fieldChoices, fieldRange, decodeSong, commonOffset, trackSummary, songLength, addStep,
  deleteStep, importSmf, exportSmf, romProgramInfo,
} from '../model/song.js';
import { objectText } from '../model/smallobjects.js';
import { ROM_DRUM_PROGRAMS } from '../model/romobjects.js';
import { build, NAME_RULE } from '../protocol.js';
import { cleanName, nameHint } from '../../generic/namefield.js';
import { k2000Patch } from '../disk/mainlib.js';
import { view as grooveView } from '../../generic/views/groove-pattern.js';
import { barTicks } from '../../generic/groove/model.js';
import { songToPattern, patternToSong, ctlOfMessage, knobMessages, ctlLabel } from '../model/songgroove.js';
import { drumSource, songDrumTracks } from '../model/drums.js';
import { ROM_PROGRAMS } from '../model/romobjects.js';

const RAM_FROM = 200;
const ID_RULE = '1-75, 100-119, 200-219 ... 900-919';
const LAST = 'midimaster.k2000.last.songs';

export function songsView(root, app, params = {}) {
  const st = { list: [], cur: null, dirty: false, editorLock: false, report: null, whole: false };
  // the Events card: the groove editors over the song (ev.view), its drum analysis (ev.drums), RAM objects read for it
  const ev = { root: h('div.k2-song-events'), view: null, drums: null, ram: { programs: {}, keymaps: {}, soundblocks: {} }, cache: new WeakMap(), song: null, state: {}, run: 0 };
  const cards = {};
  const online = () => app.connected && app.online;

  const picker = h('select.k2-obj-pick', { title: 'Song (number and name)', onchange: () => open(Number(picker.value)) });
  const head = h('div');
  const body = h('div');
  root.append(
    h('div.row', h('h1.grow', 'Songs'), h('button.btn', { title: 'Read the song list from the K2000 again', onclick: () => refresh(st.cur?.id) }, 'Refresh')),
    h('div.sub', 'Settings and arrangement as the K2000\'s EditSong pages show them, and MIDI files in and out.'),
    h('div.row.k2-obj-bar', picker, h('span.grow'),
      h('button.btn', { title: 'Load a Standard MIDI File (type 0 or 1) into a new song, as the K2000\'s Load SMF does', onclick: importMidi }, 'Import MIDI file...'),
      h('button.btn', { title: 'Save the song as a Standard MIDI File, as the K2000\'s Save as SMF does', onclick: exportMidi }, 'Export MIDI file...'),
      h('button.btn', { title: 'A new song in the editor, a copy of the K2000\'s NewSong; Write puts it in RAM', onclick: newSong }, 'New'),
      h('button.btn', { title: 'Write a copy into another RAM ID', onclick: copyTo }, 'Copy...'),
      h('button.btn', { title: 'Export as a .syx file (a K2000 WRITE message)', onclick: exportSyx }, 'Export .syx'),
      h('button.btn', { title: 'Keep this song in the Head Library', onclick: addToLibrary }, 'Add to Head Library'),
      h('button.btn', { title: 'Open a song from the Head Library in the editor', onclick: loadFromLibrary }, 'Load from Head Library...')),
    head, body);

  // ------------------------------------------------------------ list
  async function refresh(openId = null) {
    if (online()) {
      try {
        const infos = await app.client.dirAll(T.SONG, false);
        infos.forEach((i) => app.rememberInfo(i));
        st.list = infos.filter((i) => i.size > 0).map((i) => ({ id: i.id, name: i.objName, inRam: i.inRam, size: i.size })).sort((a, b) => a.id - b.id);
      } catch (err) { app.error(err, 'Songs: list'); }
    } else {
      st.list = [{ id: 1, name: 'NewSong', inRam: false, size: NEW_SONG.length }];
    }
    renderPicker();
    let want = openId;
    if (want === null) { try { want = Number(localStorage.getItem(LAST)) || null; } catch { /* storage unavailable */ } }
    if (!st.list.some((i) => i.id === want)) want = st.list.find((i) => i.inRam)?.id ?? st.list[0]?.id ?? null;
    if (want !== null && !st.cur?.isNew) await open(want, true);
    else render();
  }

  function renderPicker() {
    const opt = (i) => h('option', { value: i.id }, objectText(i.id, { name: i.name, inRam: i.inRam }));
    const ram = st.list.filter((i) => i.inRam);
    const rom = st.list.filter((i) => !i.inRam);
    clear(picker).append(
      st.cur?.isNew ? h('option', { value: -1 }, `(new) ${st.cur.name}`) : null,
      ram.length ? h('optgroup', { label: 'RAM' }, ram.map(opt)) : null,
      rom.length ? h('optgroup', { label: 'ROM' }, rom.map(opt)) : null);
    picker.value = String(st.cur?.isNew ? -1 : st.cur?.id ?? '');
  }

  /** The song a ChainTo or a step names, for its text: {name, inRam} or null. */
  const songName = (id) => {
    const i = st.list.find((x) => x.id === id);
    if (i) return { name: i.name, inRam: i.inRam };
    if (st.cur?.isNew && st.cur.id === id) return { name: st.cur.name, inRam: true };
    return null;
  };

  const firstFree = () => firstFreeId(T.SONG, (id) => st.list.some((i) => i.id === id && i.inRam), RAM_FROM) ?? RAM_FROM;
  async function idDialog(title, id, name, okLabel, note) {
    const r = await formDialog(title, [
      { key: 'id', label: `ID (${ID_RULE}; RAM from ${RAM_FROM})`, type: 'number', value: id, min: 1, max: 919 },
      { key: 'name', label: 'Name', value: name, maxlength: NAME_RULE.length },
    ], okLabel, note);
    if (!r) return null;
    if (!validId(T.SONG, r.id)) { toast(`${r.id} is not an ID a song can have (${ID_RULE})`, 'warn', 6000); return null; }
    return r;
  }

  // ------------------------------------------------------------ open / write
  async function open(id, quiet = false) {
    if (id < 0) return;
    if (st.dirty && !quiet && !(await confirmDialog('Discard changes?', `The changes to ${st.cur.name} are not on the K2000.`, 'Discard', true))) { renderPicker(); return; }
    try {
      let obj;
      if (online()) obj = await app.client.fetchObject(T.SONG, id);
      else if (id === 1) obj = { name: 'NewSong', data: NEW_SONG, inRam: false };
      if (!obj) throw new Error(`Song ${id} is not there`);
      st.cur = { id, name: obj.name, data: Uint8Array.from(obj.data), inRam: !!obj.inRam, isNew: false };
      st.dirty = false;
      st.whole = false;
      st.editorLock = false;
      st.report = null;
      try { localStorage.setItem(LAST, String(id)); } catch { /* storage unavailable */ }
    } catch (err) { app.error(err, `Song ${id}`); }
    renderPicker();
    render();
  }

  async function writeTo(id, name) {
    const cur = st.cur;
    try {
      await app.client.writeObject(T.SONG, id, cleanName(name, NAME_RULE), cur.data);
      toast(`Written to song ${id}`, 'good');
      st.dirty = false;
      st.whole = false;
      st.cur = { ...cur, id, name: cleanName(name, NAME_RULE), isNew: false, inRam: true };
      app.refreshMemory();
      await refresh(id);
    } catch (err) { app.error(err, 'Write'); }
  }

  async function writeDialog() {
    if (!online()) { toast('Connect to the K2000 to write', 'warn'); return; }
    const cur = st.cur;
    const r = await idDialog('Write song', cur.inRam && !cur.isNew ? cur.id : firstFree(), cur.name, 'Write', 'A RAM song at that ID is replaced.');
    if (r) await writeTo(r.id, r.name);
  }

  async function copyTo() {
    if (!st.cur) return;
    if (!online()) { toast('Connect to the K2000 to copy', 'warn'); return; }
    const r = await idDialog(`Copy song ${st.cur.isNew ? '' : st.cur.id}`, firstFree(), st.cur.name, 'Copy', 'A RAM song at the destination is replaced.');
    if (r) await writeTo(r.id, r.name);
  }

  async function discardOk() {
    return !st.dirty || confirmDialog('Discard changes?', `The changes to ${st.cur.name} are not on the K2000.`, 'Discard', true);
  }

  async function newSong() {
    if (!(await discardOk())) return;
    st.cur = { id: firstFree(), name: 'New Song', data: Uint8Array.from(NEW_SONG), inRam: false, isNew: true };
    st.dirty = true;
    st.report = null;
    renderPicker();
    render();
  }

  async function del() {
    const cur = st.cur;
    if (!(await confirmDialog('Delete song', `Delete song ${cur.id} "${cur.name}" from RAM?`, 'Delete', true))) return;
    try {
      await app.client.deleteObject(T.SONG, cur.id);
      toast(`Deleted song ${cur.id}`, 'good');
      app.refreshMemory();
      st.cur = null;
      await refresh(cur.id);
    } catch (err) { app.error(err, 'Delete'); }
  }

  async function rename(name) {
    const cur = st.cur;
    cur.name = cleanName(name, NAME_RULE);
    if (!cur.inRam || cur.isNew || !online()) { st.dirty = true; render(); return; }
    try {
      await app.client.rename(T.SONG, cur.id, cur.name);
      toast('Renamed', 'good', 1500);
      await refresh(cur.id);
    } catch (err) { app.error(err, 'Rename'); }
  }

  function exportSyx() {
    const c = st.cur;
    if (c) downloadBlob(build.write(0, T.SONG, c.id, 0, c.name, c.data), `Song_${c.id}_${safeFileName(c.name)}.syx`);
  }

  // ------------------------------------------------------------ MIDI files
  async function importMidi() {
    const [file] = await pickFiles('.mid,.midi,.smf,.kar,audio/midi');
    if (!file) return;
    if (!(await discardOk())) return;
    const base = file.name.replace(/\.[^.]*$/, '');
    // the K2000 makes the song at most 65000 bytes, and leaves 4 KB of its memory free (0x170742)
    const free = app.memory ? app.memory.programFreeK * 1024 - 4096 : MAX_SONG;
    let r;
    try {
      r = importSmf(new Uint8Array(await file.arrayBuffer()), { name: cleanName(base, NAME_RULE) || 'Song', max: Math.min(MAX_SONG, free) });
    } catch (err) {
      toast(`Not loaded: ${err.message}`, 'bad', 8000);
      return;
    }
    st.cur = { id: firstFree(), name: cleanName(r.name, NAME_RULE) || 'Song', data: r.data, inRam: false, isNew: true };
    st.dirty = true;
    st.report = { file: file.name, format: r.format, tracks: r.tracks, warning: r.warning, notes: r.notes };
    renderPicker();
    render();
    if (online()) await writeDialog();
  }

  /** Program names for the export's track names: the K2000's list when connected, else the ROM's. */
  function programInfo(id) {
    const progs = app.standard?.programs;
    const i = progs?.find((p) => p.id === id && p.size > 0);
    if (i) return { name: i.objName, inRam: i.inRam, drum: !i.inRam && ROM_DRUM_PROGRAMS.includes(id) };
    if (progs && online()) return null;
    return romProgramInfo(id);
  }

  async function exportMidi() {
    const c = st.cur;
    if (!c) return;
    const r = await formDialog('Export MIDI file', [{
      key: 'type', label: 'Type', type: 'select', value: '1',
      options: [{ value: '1', label: 'Type 1: a track per MIDI channel' }, { value: '0', label: 'Type 0: one track' }],
    }], 'Export', 'As the K2000 saves a song: 768 ticks per quarter note, each channel track named after its program.');
    if (!r) return;
    try {
      const smf = exportSmf({ data: c.data, name: c.name }, Number(r.type), { program: programInfo, master: app.standard?.master });
      downloadBlob(smf, `${safeFileName(c.name || `Song ${c.id}`)}.mid`, 'audio/midi');
    } catch (err) { toast(`Not exported: ${err.message}`, 'bad', 8000); }
  }

  // ------------------------------------------------------------ Head Library
  async function addToLibrary() {
    const c = st.cur;
    if (!c) return;
    try {
      const lib = await app.host.shell.mainLibrary();
      const sub = await chooseSub(lib, 'Add to the Head Library', { name: 'K2000 songs', okLabel: 'Add', device: app.host.entry });
      if (!sub) return;
      const patch = k2000Patch(app.host.entry, { name: c.name || `Song ${c.id}`, kind: 'song', file: 'K2000', slot: `Song ${c.id}`, objs: [{ type: T.SONG, id: c.id, name: c.name, data: c.data }] });
      await lib.addPatches(sub, [patch], []);
      toast(`Added ${c.name} to the Head Library`, 'good');
    } catch (err) { app.error(err, 'Add to Head Library'); }
  }

  async function loadFromLibrary() {
    try {
      const lib = await app.host.shell.mainLibrary();
      if (!lib.subs().length) { toast('The Head Library has no sub-libraries yet.', 'warn'); return; }
      const sub = await chooseSub(lib, 'Load from the Head Library', { allowNew: false, okLabel: 'Next', device: app.host.entry });
      if (!sub) return;
      const rows = (await lib.getSub(sub)).patches.filter((r) => r.device === 'kurzweil-k2000' && r.kind === 'song');
      if (!rows.length) { toast('That sub-library has no K2000 songs.', 'warn'); return; }
      const sel = h('select', rows.map((r, i) => h('option', { value: i }, r.name)));
      const ok = await dialog('Load from the Head Library', h('label.field', 'Song', sel), [{ label: 'Cancel', value: false }, { label: 'Open', value: true, primary: true }]);
      if (!ok) return;
      const p = await lib.getPatch(sub, rows[Number(sel.value)].id);
      const o = (p?.native?.objects || []).find((x) => x.type === T.SONG);
      if (!o) throw new Error('no song in that patch');
      if (!(await discardOk())) return;
      st.cur = { id: firstFree(), name: cleanName(p.name || o.name, NAME_RULE), data: fromBase64(o.data), inRam: false, isNew: true };
      st.dirty = true;
      st.report = null;
      renderPicker();
      render();
    } catch (err) { app.error(err, 'Load from Head Library'); }
  }

  // ------------------------------------------------------------ edits
  /** Apply LOAD patches: sent at once for a RAM song, kept in the editor otherwise. */
  function commit(patches) {
    const list = patches.filter(Boolean);
    if (!list.length) return;
    const c = st.cur;
    // the K2000 holds another layout of the song (events or steps changed): only Write puts it there
    if (!c.inRam || c.isNew || !online() || st.whole) { if (!st.dirty) { st.dirty = true; renderHead(); } eventsReload(); return; }
    eventsReload();
    for (const p of list) {
      app.client.load(T.SONG, c.id, p.offset, p.bytes, { key: `${T.SONG}:${c.id}:${p.offset}` })
        .then(() => { if (st.editorLock) { st.editorLock = false; renderHead(); } })
        .catch((err) => {
          if (/open in the K2000 editor/i.test(err.message)) { st.editorLock = true; st.dirty = true; renderHead(); return; }
          app.error(err, 'Song edit');
        });
    }
  }

  /** A change of size (a step added or deleted): the whole song is written again. */
  function reshape(data) {
    if (!data) return;
    st.cur.data = data;
    st.dirty = true;
    st.whole = true;
    render();
  }

  // ------------------------------------------------------------ rendering
  function render() { renderHead(); renderBody(); }

  function renderHead() {
    const c = st.cur;
    clear(head);
    if (!online()) head.append(h('div.notice.warn', 'Not connected: the K2000\'s ROM song, and songs from MIDI files or the Head Library. ', h('button.btn.small', { onclick: () => app.nav('intro') }, 'Connect')));
    if (!c) return;
    const nameInput = h('input.pname', {
      value: c.name, maxlength: NAME_RULE.length, spellcheck: false, title: nameHint(NAME_RULE),
      oninput: () => { const v = cleanName(nameInput.value, NAME_RULE); if (v !== nameInput.value) nameInput.value = v; },
      onkeydown: (e) => { if (e.key === 'Enter') nameInput.blur(); },
      onchange: () => rename(nameInput.value),
    });
    head.append(
      h('div.prog-head',
        h('span.mono.muted', c.isNew ? `(new, ID ${c.id})` : `#${c.id}`), nameInput,
        h('span.badge.' + (c.inRam && !c.isNew ? 'ram' : 'rom'), c.isNew ? 'new' : c.inRam ? 'RAM' : 'ROM'),
        st.dirty ? h('span.badge.warn', 'not on the K2000') : null,
        h('span.small.muted', { title: 'The song\'s size; the K2000 makes songs of at most 65000 bytes' }, `${c.data.length} bytes`),
        h('span.grow'),
        h('button.btn' + (st.dirty ? '.primary' : ''), { title: 'Write the whole song into a RAM ID of the K2000', onclick: writeDialog, disabled: !online() }, c.inRam && !c.isNew ? 'Write' : 'Write to RAM...'),
        h('button.btn', { title: 'Back to what the K2000 holds', onclick: () => (c.isNew ? refresh() : open(c.id, true)) }, 'Revert'),
        c.inRam && !c.isNew ? h('button.btn.danger', { onclick: del }, 'Delete') : null),
      !c.inRam && !c.isNew ? h('div.notice', 'A ROM song: changes stay in the editor until you write it to a RAM ID. A RAM song takes each change at once.') : null,
      st.editorLock ? h('div.notice.bad', 'The K2000 refused the change: the song is open in its own editor. Press Exit on the K2000, then Write.') : null,
      st.report ? importReport(st.report) : null);
  }

  function importReport(r) {
    return h('div.notice' + (r.warning ? '.warn' : ''),
      h('div', `From ${r.file} (type ${r.format}, ${r.tracks} track${r.tracks === 1 ? '' : 's'}). `, r.warning || ''),
      r.notes.length ? h('div.small', 'Not kept: ', r.notes.join('; '), '.') : h('div.small', 'Everything in the file was kept.'));
  }

  function renderBody() {
    clear(body);
    const c = st.cur;
    if (!c) { body.append(h('div.empty', online() || st.list.length ? 'No song open.' : 'Reading...')); return; }
    if (commonOffset(c.data) < 0) {
      body.append(h('div.notice.warn', 'This song has no settings block the K2000 accepts (its last word does not point at one).'), tracksCard());
      return;
    }
    cards.common = commonCard();
    cards.tracks = tracksCard();
    body.append(cards.common, cards.tracks, eventsCard(), arrangeCard());
  }
  /** The Common and Tracks cards drawn again (after an edit of the events: bars, counts). */
  function refreshInfo() {
    if (!cards.common?.parentNode || commonOffset(st.cur.data) < 0) return;
    const c = commonCard(), t = tracksCard();
    cards.common.replaceWith(c); cards.tracks.replaceWith(t);
    cards.common = c; cards.tracks = t;
  }

  // ------------------------------------------------------------ events (row 66)
  const songKey = () => (st.cur ? `${st.cur.isNew ? 'new' : st.cur.id}:${st.cur.name}` : null);
  /** The ROM tables, and the RAM programs / keymaps / samples read for this song. */
  const source = () => drumSource({ rom: true, ...ev.ram });
  /** The song as a groove pattern (one decode per data). */
  function patternOf(data) {
    let p = ev.cache.get(data);
    if (!p) {
      ev.drums = songDrumTracks(data, source(), { master: app.standard?.master });
      p = songToPattern(data, { name: st.cur?.name ?? '', drums: ev.drums.map((t) => t.drum), labels: ev.drums.map((t) => t.label || '') });
      ev.cache.set(data, p);
    }
    return p;
  }
  /** An edit of the events: the whole song made again; on the K2000 at Write. */
  function keepPattern(p) {
    const data = patternToSong(p, { base: st.cur.data });
    if (data === st.cur.data) return;
    st.cur.data = data;
    ev.cache.set(data, p);
    st.whole = true;
    if (!st.dirty) st.dirty = true;
    renderHead();
    refreshInfo();
  }
  /** The song's data changed outside the events (a setting): the editors read it again. */
  function eventsReload() {
    if (!ev.view || !st.cur) return;
    ev.cache.delete(st.cur.data);
    if (ev.state.pattern) ev.state.pattern.kits = {};
    mountEvents();
  }
  /** The CCs, pressure and bend a track uses (its lanes), and the Mod Wheel. */
  function lanesOf(p, part) {
    const used = new Set([1]);
    for (const e of p?.events ?? []) if (e.part === part?.key && e.ctl !== undefined && e.ctl !== 'prog' && e.ctl !== 'raw' && e.ctl !== 'poly' && e.ctl !== 0 && e.ctl !== 32) used.add(e.ctl);
    const num = [...used].filter((k) => typeof k === 'number').sort((a, b) => a - b);
    return [...num, ...['bend', 'press'].filter((k) => used.has(k))].map((k) => ({ key: k, label: ctlLabel(k), min: 0, max: k === 'bend' ? 16383 : 127 }));
  }
  function songGroove() {
    const c = st.cur;
    return {
      groove: {
        ppq: PPQ,
        patterns: {
          label: 'Events', banks: [['song', 'Song']], count: 1, slotLabel: () => c.name, embedded: true, window: { bars: 8 },
          open: () => patternOf(st.cur.data),
          keep: (_api, _bank, _i, p) => keepPattern(p),
          writable: () => true,
          lengths: (p) => { const n = Math.ceil(p.length / barTicks(p)); return Array.from({ length: Math.max(64, n + 32) }, (_, i) => [i + 1, `${i + 1} bar${i ? 's' : ''}`]); },
          noteFields: [{ key: 'offVel', label: 'Off vel', min: 0, max: 127, default: 64, help: 'The note-off velocity the song keeps (an 8n off)' }],
          note: 'The song\'s 16 tracks. Edits stay in the editor: Write puts the whole song on the K2000.',
        },
        kits: (kit) => {
          const t = ev.drums?.[Number(String(kit).slice(1)) - 1];
          return t ? { key: kit, label: t.label || 'Drums', map: t.map, note: t.why } : null;
        },
        transport: { tempo: { min: 1, max: 255 }, unit: false, clock: 'none', note: 'The editor plays the song to the K2000, each track on its Channel (the K2000 plays them with the programs of those channels; set its MIDI receive mode to Multi).' },
        preview: {
          label: 'Editor plays', channel: (part) => part.channel ?? null,
          knob: (_part, ctl, value, ch, e) => knobMessages(ctl, value, ch, e),
          note: 'The editor plays the song as edited (nothing is written to the K2000\'s memory).',
        },
        motion: { controls: (p, part) => lanesOf(p, part) },
        ctlLabel: (k) => ctlLabel(k),
        ctlRange: (k) => (k === 'bend' ? { min: 0, max: 16383 } : null),
        record: {
          live: { ctl: (_part, b) => ctlOfMessage(b), note: 'Notes, controllers, pressure, pitch bend and program changes go into the track (Into: This part), or into the track whose Channel they come on (By channel).' },
          trRec: true,
          tracker: true,
        },
      },
    };
  }
  /** RAM programs (and their keymaps and samples) the tracks use, read from the K2000 for the drum names. */
  async function readRam(drums) {
    if (!online()) return false;
    const want = (type, id) => id >= 200 || (type === T.PROGRAM && app.standard?.programs && !romMatches(id));
    const progs = [...new Set(drums.map((t) => t.program).filter((id) => id && want(T.PROGRAM, id) && !ev.ram.programs[id]))].slice(0, 16);
    if (!progs.length) return false;
    const read = async (type, id, into) => { try { const o = await app.client.fetchObject(type, id); into[id] = { name: o.name, data: o.data }; } catch { into[id] = null; } };
    for (const id of progs) await read(T.PROGRAM, id, ev.ram.programs);
    const src = drumSource({ rom: false, programs: ev.ram.programs });
    const kms = [...new Set(progs.flatMap((id) => src.layers(id) ?? []).map((l) => l[2]).filter((k) => k >= 200 && !(k in ev.ram.keymaps)))].slice(0, 16);
    for (const id of kms) await read(T.KEYMAP, id, ev.ram.keymaps);
    return true;
  }
  /** A ROM program's name on the unit is the ROM table's (else the unit's own ROM differs: read it). */
  function romMatches(id) {
    const i = app.standard?.programs?.find((x) => x.id === id);
    return !i || i.inRam ? id < 200 : (i.objName ?? '').trim() === (ROM_PROGRAMS[id] ?? '').trim();
  }
  function mountEvents() {
    ev.view?.destroy?.();
    ev.view = null;
    clear(ev.root);
    if (!st.cur || commonOffset(st.cur.data) < 0) return;
    // the page state of this song's editors (part, view, bars shown) kept while it is open
    const key = songKey();
    if (ev.song !== key) { ev.song = key; ev.state = {}; }
    app.grooveState = ev.state;
    if (ev.state.pattern) ev.state.pattern.pattern = null;
    ev.view = grooveView(ev.root, app, songGroove());
    // RAM programs used by the tracks: read, then the drum tracks named again
    const run = ++ev.run;
    readRam(ev.drums ?? []).then((more) => { if (more && run === ev.run && st.cur) eventsReload(); }).catch(() => {});
  }
  function eventsCard() {
    const sum = trackSummary(st.cur.data);
    const n = sum.tracks.reduce((a, t) => a + t.events, 0);
    const card = h('div.card.fw-card',
      h('div.card-head', h('h2', 'Events'), h('span.tag', { title: 'Each track in a drum grid (drum tracks) or a piano roll; the step grid, tracker, event list and controller lanes a click away' }, `${n} event${n === 1 ? '' : 's'}`)),
      ev.root);
    mountEvents();
    return card;
  }

  /** A field's control: a dropdown of the OS's texts, or a typed number with its range; songs as number+name. */
  function control(f, where, onSet) {
    const c = st.cur;
    const v = readField(c.data, f, where);
    const tip = (x) => `${f.label}: the K2000 shows "${fieldText(f, x, songName, where.track)}"`;
    if (f.key === 'song' || f.key === 'chainTo') {
      const cur = v <= 0 ? 0 : v & 0xff;
      const refs = [0, ...st.list.map((i) => intId(T.SONG, i.id))];
      if (!refs.includes(cur)) refs.push(cur);
      const sel = h('select.k2-song-ref', { title: tip(v), onchange: () => onSet(Number(sel.value)) },
        refs.map((r) => h('option', { value: r }, fieldText(f, r, songName))));
      sel.value = String(cur);
      return sel;
    }
    const choices = fieldChoices(f, where.track);
    if (choices && choices.length <= 256) {
      const sel = h('select', { title: tip(v), onchange: () => { onSet(Number(sel.value)); sel.title = tip(Number(sel.value)); } },
        choices.map((o) => h('option', { value: o.value }, o.text)));
      if (!choices.some((o) => o.value === v)) sel.append(h('option', { value: v }, fieldText(f, v, songName, where.track)));
      sel.value = String(v);
      return sel;
    }
    const { min, max } = fieldRange(f, where.track);
    const inp = h('input', {
      type: 'number', min, max, value: v, title: `${tip(v)}; ${min} to ${max}`,
      onchange: () => { const n = Math.max(min, Math.min(max, Math.round(Number(inp.value) || 0))); inp.value = n; onSet(n); inp.title = `${tip(n)}; ${min} to ${max}`; },
    });
    return inp;
  }

  function field(f, where = {}) {
    const ctl = control(f, where, (v) => commit([writeField(st.cur.data, f, v, where)]));
    return h('div.pfield', h('div.p-label', f.label || 'TimeSig'), ctl);
  }

  function commonCard() {
    const byKey = (k) => COMMON_FIELDS.find((f) => f.key === k);
    const sig = h('div.pfield', h('div.p-label', { title: 'Beats per bar / the beat' }, 'TimeSig'),
      h('div.row.k2-unit', control(byKey('timeSigNum'), {}, (v) => commit([writeField(st.cur.data, byKey('timeSigNum'), v)])),
        h('span', '/'), control(byKey('timeSigDen'), {}, (v) => commit([writeField(st.cur.data, byKey('timeSigDen'), v)]))));
    const len = songLength(st.cur.data);
    return h('div.card.fw-card',
      h('div.card-head', h('h2', 'Common'), h('span.tag', { title: 'The EditSong COMMON page' }, `${Math.round(len.bars * 10) / 10} bars`)),
      h('div.params',
        field(byKey('tempo')), sig,
        ['effectChan', 'chainTo', 'startStep', 'tempoControl', 'triggerChan', 'triggerCtl'].map((k) => field(byKey(k)))));
  }

  function tracksCard() {
    const c = st.cur;
    const sum = trackSummary(c.data);
    const has = commonOffset(c.data) >= 0;
    const rows = [];
    for (let t = 1; t <= TRACKS; t++) {
      const n = sum.tracks[t - 1];
      const cells = has ? TRACK_FIELDS.map((f) => h('td', control(f, { track: t }, (v) => commit([writeField(c.data, f, v, { track: t })])))) : [h('td'), h('td'), h('td')];
      rows.push(h('tr' + (n.events ? '' : '.muted'),
        h('td', String(t)), ...[cells[2], cells[0], cells[1]],
        h('td.mono', n.events ? String(n.events) : ''),
        h('td.mono', n.notes ? String(n.notes) : ''),
        h('td', n.program === null ? '' : `${n.bank !== null ? `bank ${n.bank} ` : ''}program ${n.program}`),
        h('td.mono', n.events ? `${Math.floor(n.last / PPQ / 4) + 1}` : '')));
    }
    return h('div.card.fw-card',
      h('div.card-head', h('h2', 'Tracks'), h('span.tag', { title: 'Channel: Song mode MAIN; DrumTrack and TrackDest: EditSong COMMON' }, `${sum.tempos ? `${sum.tempos} tempo change${sum.tempos > 1 ? 's' : ''}` : 'one tempo'}`)),
      h('div.table-wrap', h('table.list.small',
        h('thead', h('tr', ['Track', 'Channel', 'DrumTrack', 'TrackDest', 'Events', 'Notes', 'First program', 'Last bar'].map((x) => h('th', x)))),
        h('tbody', rows))));
  }

  function arrangeCard() {
    const c = st.cur;
    const steps = decodeSong(c.data).steps.length;
    const rows = [];
    for (let s = 1; s <= steps; s++) {
      const where = { step: s };
      const mutes = h('div.k2-mutes');
      for (let t = 1; t <= TRACKS; t++) {
        const on = !!readMute(c.data, s, t);
        const b = h('button.k2-mute' + (on ? '.on' : ''), {
          title: `Track ${t}: ${on ? 'muted' : 'plays'} (the K2000 shows "${fieldText({ p: muteParam(t) }, on ? 1 : 0)}")`,
          onclick: () => { commit([writeMute(c.data, s, t, !on)]); renderBody(); },
        }, String(t));
        mutes.append(b);
      }
      rows.push(h('tr',
        h('td', String(s)),
        ...STEP_FIELDS.map((f) => h('td', control(f, where, (v) => commit([writeField(c.data, f, v, where)])))),
        h('td', mutes),
        h('td.nowrap',
          h('button.btn.small', { title: 'A copy of this step after it', onclick: () => reshape(addStep(c.data, s)) }, '+'),
          h('button.btn.small', { title: 'Delete this step', disabled: steps <= 1, onclick: () => reshape(deleteStep(c.data, s)) }, '−'))));
    }
    return h('div.card.fw-card',
      h('div.card-head', h('h2', 'Arrangement'), h('span.tag', { title: 'The EditSong ARRANGE page: each step plays a song; Mutes silence tracks' }, `${steps} step${steps > 1 ? 's' : ''}`)),
      h('div.table-wrap', h('table.list.small',
        h('thead', h('tr', ['Step', ...STEP_FIELDS.map((f) => f.label), 'Mutes', ''].map((x) => h('th', x)))),
        h('tbody', rows))),
      h('div.row', h('button.btn.small', { title: 'A new step at the end (the NewSong\'s step)', onclick: () => reshape(addStep(c.data)) }, 'Add step')));
  }

  // ------------------------------------------------------------ start
  const offOnline = app.on?.('online', (ok) => { if (ok) refresh(st.cur?.id ?? params.id ?? null); });
  refresh(params.id ?? null);
  return { destroy() { offOnline?.(); ev.view?.destroy?.(); ev.run++; } };
}

