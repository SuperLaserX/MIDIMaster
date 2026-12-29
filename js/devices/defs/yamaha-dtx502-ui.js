// Yamaha DTX502: the Files page. Waves (WAV) and songs (MIDI files) into the unit, its user kits as files with what they use, and its whole memory as a
// file: read, looked into, changed and written back (yamaha-dtx502-files.js). Nothing here deletes anything on the unit.
import { h, toast, confirmDialog, formDialog, downloadBlob, pickFiles, safeFileName, shortNote, badge } from '../../core/ui/dom.js';
import { card, button, table, lines } from './yamaha-disk-ui.js';
import { startTransfer } from '../generic/dumpjob.js';
import * as player from '../../core/sample/player.js';
import { readAudio } from '../../core/sample/file.js';
import { nameOf, init, userNames } from './yamaha-dtx502-params.js';
import { n2, upTo, WAVES, USER_SONGS, PRESET_KITS, USER_TRIGGERS } from './yamaha-dtx502-labels.js';
import { TRIGGER_NUMBERS } from './yamaha-dtx502-map.js';
import * as X from './yamaha-dtx502-files.js';

const OPEN = new WeakMap(); // the open device -> { file, name, changed, list }
const stateOf = (g) => { if (!OPEN.has(g)) OPEN.set(g, { file: null, name: '', changed: false, list: null }); return OPEN.get(g); };
const tell = (g) => g.emit?.('dtx502-files'), stem = (t) => t.replace(/\.[^.]*$/, ''), sizeText = (n) => (n < 1000 ? `${n} bytes` : `${(n / 1000).toFixed(n < 100000 ? 1 : 0)} KB`);
export const ACCEPT = '.dtx502', KINDS = { kits: ['User kits', 'kit', 'Kit', (x) => n2(x.no + 1)], triggers: ['User trigger setups', 'trigger', 'Trigger', (x) => n2(TRIGGER_NUMBERS[USER_TRIGGERS[0] + x.no] ?? x.no + 1)], clicks: ['Click sets', 'click', 'Click', (x) => n2(x.no + 1)] };
export function openFile(g, bytes, name = '') { Object.assign(stateOf(g), { file: X.readFile(bytes), name: stem(name) || 'DTX502', changed: false }); tell(g); }
/** The kit of the page as a file (without waves and songs). */
export function saveKitFile(api) { const d = Uint8Array.from(api.data), name = nameOf('kit')(d), b = X.kitFile(d), lost = X.missing(X.readFile(b)).text; (api.download ?? downloadBlob)(b, `${safeFileName(name || 'Kit')}${ACCEPT}`); if (lost) toast(`The file does not hold ${lost} of this kit. To save them too, store the kit and read it on the Files page.`, 'warn', 8000); }
/** One transfer with the unit, inside a session. */
export const job = (g, title, run, direction = 'read') => startTransfer(g, { title, direction, run: (io) => X.session(io, () => run(io)), text: 'The DTX502 shows its own page meanwhile.' });
/** What the unit holds: free memory, waves and songs. Their names go to the lists of the other pages. */
export async function readList(io, g) {
  const list = { room: await X.room(io), waves: await X.listWaves(io), songs: await X.listSongs(io) }, names = userNames(g.ctx);
  names.waves = []; names.songs = []; for (const w of list.waves) names.waves[w.no] = X.plainName(w.name); for (const s of list.songs) names.songs[s.no] = X.plainName(s.name);
  return list;
}

export function filesPage(root, g) {
  const box = h('div.obj-page'); root.append(box);
  const st = stateOf(g); let gone = false, working = false;
  const guard = (what, run) => async () => { if (working) return; working = true; try { await run(); } catch (err) { if (!err?.cancelled) g.error(err, what); } finally { working = false; if (!gone) render(); } };
  const on = (label, title, what, run) => button(label, guard(what, run), { title, disabled: !(g.connected || g.demo) });
  const list = async () => { st.list = await job(g, 'Read the list of the unit', (io) => readList(io, g)); };
  const bytesOf = async (f) => new Uint8Array(await f.arrayBuffer());
  const need = async () => { if (!st.list) await list(); return st.list; };
  const free = (used, first, count) => upTo(count, (i) => first + i).filter((no) => !used.some((x) => x.no === no));
  async function add(kind) {
    const files = await pickFiles(kind === 'waves' ? '.wav,.aif,.aiff' : '.mid,.midi', true) ?? []; if (!files.length) return;
    const have = await need(), places = kind === 'waves' ? free(have.waves, 0, WAVES) : free(have.songs, ...USER_SONGS), report = [], ready = [];
    for (const f of files) { const b = await bytesOf(f); if (kind === 'waves') { const w = await X.toWave(b).catch((err) => { throw new Error(`${f.name}: ${err.message}`); }); if (w.text) report.push(`${f.name}: ${w.text}`); ready.push([w.bytes, X.fileName(f.name, '.WAV')]); } else ready.push([X.checkMidi(b), X.fileName(f.name, '.MID')]); }
    const size = ready.reduce((a, [b]) => a + b.length, 0);
    if (ready.length > places.length) throw new Error(`The DTX502 has ${places.length} free places for ${kind}.`);
    if (size > have.room.bytes) throw new Error(`The DTX502 has ${sizeText(have.room.bytes)} free; this needs ${sizeText(size)}.`);
    st.list = await job(g, kind === 'waves' ? 'Send waves' : 'Send songs', async (io) => { for (const [i, [b, name]] of ready.entries()) await (kind === 'waves' ? X.writeWave : X.writeSong)(io, places[i], b, name); return readList(io, g); }, 'send');
    toast(`${ready.length} ${kind} sent. ${kind === 'waves' ? 'Choose them for a pad: category W wave.' : 'Choose them as user songs.'}`, 'good', 5000); lines('Changed to fit', report);
  }
  const which = async (title, words) => { const r = await formDialog(title, [{ key: 'no', label: 'User kit', type: 'select', value: String(PRESET_KITS), options: upTo(50, (i) => ({ value: String(PRESET_KITS + i), label: `${PRESET_KITS + i + 1}` })) }], words); return r ? Number(r.no) : null; };
  const readKit = async () => { const no = await which('Read a user kit', 'Read'); if (no === null) return; const b = await job(g, `Read user kit ${no + 1}`, (io) => X.readKit(io, no)); openFile(g, b, nameOf('kit')(X.readFile(b).kits[0].data)); st.changed = true; };
  const writeKit = async () => {
    const no = await which('Write to a user kit', 'Next'), lost = X.missing(st.file).text; if (no === null || !(await confirmDialog('Write to a user kit', `Write "${nameOf('kit')(st.file.kits[0].data)}" over user kit ${no + 1}? Its waves, songs and trigger setup go to free places of the unit.${lost ? ` This file does not hold ${lost}: those pads get no voice.` : ''}`, 'Write', true))) return;
    await job(g, `Write user kit ${no + 1}`, async (io) => { if (await X.kitFits(io, no, st.file.bytes) === 1) throw new Error('The DTX502 has no room for the waves and songs of this kit.'); await X.writeKit(io, no, st.file.bytes); }, 'send'); st.list = null; toast(`User kit ${no + 1} is written.`, 'good');
  };
  const readAll = async () => { const b = await job(g, 'Read the whole memory', X.readMemory); openFile(g, b, 'DTX502 memory'); st.changed = true; };
  const writeAll = async () => {
    if (!(await confirmDialog('Write the whole memory', 'This replaces all user kits, trigger setups, click sets, waves, songs and settings of the DTX502 with those of this file. Read the memory first and save it, so that you can go back. Do not switch the unit off meanwhile.', 'Write', true))) return;
    await job(g, 'Write the whole memory', (io) => X.writeMemory(io, st.file.bytes), 'send'); st.list = null; toast('The memory is written. Read the pages again.', 'good', 6000);
  };
  const unitCard = () => {
    const l = st.list, rows = (x) => x.map((q) => [n2(q.no + 1), X.plainName(q.name), sizeText(q.size)]);
    return [card('On the unit', h('div.row', on(['rotate', l ? 'Read again' : 'Read the list'], 'Free memory, waves and songs', 'Read the list', list), on(['file-import', 'Add waves'], 'WAV or AIFF files, to free places', 'Add waves', () => add('waves')), on(['file-import', 'Add songs'], 'MIDI files, to free places', 'Add songs', () => add('songs')),
      on(['download', 'Read a user kit'], 'With its waves, songs and trigger setup', 'Read a user kit', readKit), on(['download', 'Read the whole memory'], 'Everything of the user, as one file', 'Read the whole memory', readAll)),
      l ? h('p.small', `Free: ${sizeText(l.room.bytes)}, ${l.room.waves} waves, ${l.room.songs} songs.`) : h('p.small.muted', 'The unit holds 20 waves and 40 songs, about 1 MB together. It plays 16-bit waves at 44.1 kHz; others are changed to that.'),
      l?.waves.length ? table(['Wave', 'Name', 'Size'], rows(l.waves)) : null, l?.songs.length ? table(['Song', 'Name', 'Size'], rows(l.songs)) : null, l ? shortNote('To save a wave or a song from the unit, read the whole memory. Delete them on the unit.') : null)];
  };
  const hear = async (b) => { const a = readAudio(b); await player.play({ channels: a.channels, rate: a.rate }); };
  function objects(kind) {
    const [title, key, page, no] = KINDS[kind], rows = st.file[kind]; if (!rows.length) return null;
    return card(title, table(['Number', 'Name', ''], rows.map((x) => [no(x), nameOf(key)(x.data) || '(no name)', h('span.row.slot-btns',
      button('Edit', () => { g.setObjectData(key, Uint8Array.from(x.data)); toast(`${nameOf(key)(x.data)} is on the ${page} page. Send it there, or change it and put it back here.`, 'good', 4000); }, { title: `Open it on the ${page} page` }),
      button(['file-import', 'Put'], guard('Put', async () => { if (await confirmDialog('Replace in the file', `Put what is on the ${page} page over ${no(x)} ${nameOf(key)(x.data)}? Only the file changes.`, 'Replace')) { st.file = X.putObject(st.file, key, x, Uint8Array.from(g.objectData[key] ?? init(key))); st.changed = true; } }), { title: `Replace it with what is on the ${page} page` }))])));
  }
  const saved = (kind, title, ext) => (st.file[kind].length ? card(title, table(['Number', 'Name', 'Size', ''], st.file[kind].map((x) => [n2(x.no + 1), X.plainName(x.name), sizeText(x.bytes.length), h('span.row.slot-btns',
    kind === 'waves' ? button(['play'], () => hear(x.bytes).catch((err) => g.error(err, 'Waves')), { title: 'Hear it on this computer' }) : null, button(['file-export', kind === 'waves' ? 'Save WAV' : 'Save MIDI'], () => downloadBlob(x.bytes, `${safeFileName(X.plainName(x.name) || 'File')}${/^FORM/.test(String.fromCharCode(...x.bytes.subarray(0, 4))) ? '.aif' : ext}`), { title: kind === 'waves' ? 'The file as it was loaded' : 'The MIDI file as the unit keeps it, with one track' }))]))) : null);
  function render() {
    const f = st.file, open = guard('Open', async () => { if (st.changed && !(await confirmDialog('Open another file', 'The open file is not saved. Go on?', 'Go on', true))) return; const [x] = await pickFiles(ACCEPT, false) ?? []; if (x) openFile(g, await bytesOf(x), x.name); });
    box.replaceChildren(h('div.obj-top', h('div.row', button(['folder-open', 'Open a file'], open, { title: 'A kit or a whole memory that this page saved' }), f ? button(['floppy-disk', 'Save file'], () => { downloadBlob(f.bytes, `${safeFileName(st.name)}${ACCEPT}`); st.changed = false; render(); }) : null,
      f ? on(['upload', f.kind === 'kit' ? 'Write to a user kit' : 'Write the whole memory'], 'The editor asks first', 'Write', f.kind === 'kit' ? writeKit : writeAll) : null, f && st.changed ? badge('not saved', 'warn') : null)), ...unitCard());
    if (!f) { box.append(h('div.empty', 'No file open.')); return; }
    box.append(...[h('h2', `File: ${st.name}`), ...Object.keys(KINDS).map(objects), saved('waves', 'Waves', '.wav'), saved('songs', 'Songs', '.mid')].filter(Boolean));
  }
  const offs = [g.on('dtx502-files', () => { if (!gone) render(); })]; render();
  return { destroy() { gone = true; for (const off of offs) off?.(); player.stop?.(); } };
}
export const _test = { stateOf };
