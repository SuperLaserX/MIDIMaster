// The Disk page of the Yamaha W7: its files and disk images (yamaha-w7-disk.js). Songs become MIDI files and MIDI files become songs, the
// sounds and setups go into the Branch Library. All on the computer: nothing here goes over MIDI.
import { h, clear, toast, downloadBlob, pickFiles, shortNote, safeFileName } from '../../core/ui/dom.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { writeSmf } from '../../core/midi/smf.js';
import * as F from './yamaha-w7-format.js';
import * as K from './yamaha-w7-disk.js';

const LIMIT = 16 * 1024 * 1024, ACCEPT = '.a1a,.a1v,.a1q,.a1s,.img,.ima,.dsk,.hfe', count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const minutes = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`, bare = (t) => t.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
/** What is open: { files: [{ name, f, changed }], midi: [{ name, midi }] }. Kept while the unit's pages are open. */
const open = new WeakMap();
const songsOf = (f) => f.songs.filter((s) => K.hasNotes(s) || f.kind !== 'ALL');
const what = (f) => [songsOf(f).length ? count(songsOf(f).length, 'song') : '', f.voices ? `128 voices, 2 drum voices, ${count(f.tones.length, 'tone')}` : '', f.kind === 'ALL' ? 'system settings' : ''].filter(Boolean).join(', ') || 'no songs';
function demo() {
  const scale = [60, 64, 67, 72, 67, 64], notes = Array.from({ length: 32 }, (_, i) => [{ tick: i * 48, bytes: [0x90, scale[i % 6], 90] }, { tick: i * 48 + 40, bytes: [0x80, scale[i % 6], 64] }]).flat();
  return { files: [{ name: 'DEMO.A1Q', f: { kind: 'SNG', songs: [K.midiToSong(writeSmf({ tracks: [{ name: 'Demo', events: notes }] }), F.multiInit(), 'Demo Song').song] } }], midi: [] };
}

/** The page and its files under the name of the unit (N: W7 or W5). */
export function diskOf(N) {
  function view(root, g) {
    const now = () => open.get(g) ?? null, content = h('div.col'), buttons = h('div.row'); let busy = false;
    const run = (title, f) => async () => { if (busy) return; busy = true; draw(); try { await f(); } catch (e) { toast(`${title}: ${e.message}`, 'bad', 12000); } finally { busy = false; draw(); } };
    const many = async (accept, multiple = true) => { const l = []; for (const f of await pickFiles(accept, multiple)) { if (f.size > LIMIT) throw new Error(`${f.name} is larger than 16 MB.`); l.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); } return l; };
    const button = (label, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: off || busy, onclick: f }, label);
    const said = (report) => { if (report.length) toast(report.slice(0, 6).join(' '), 'warn', 12000); };
    /** The setup for a new song: the Song page as it is. */
    const setup = () => (g.objectData?.multi ? Uint8Array.from(g.objectData.multi) : F.multiInit());

    const openThem = run('Open', async () => {
      const l = await many(ACCEPT); if (!l.length) return; const r = await K.openFiles(l), files = r.files.filter((x) => x.f), midi = r.files.filter((x) => x.midi);
      if (!files.length && !midi.length) throw new Error(`No files of the ${N} are in there.`); open.set(g, { files, midi });
      if (r.others.length) toast(`Not read: ${r.others.slice(0, 5).join(', ')}${r.others.length > 5 ? ' and more' : ''}. They are not files of the ${N}.`, 'warn', 9000);
    });
    const newSongs = run('New songs from MIDI files', async () => {
      const l = await many('.mid,.midi,.smf'); if (!l.length) return; const files = now()?.own ? [] : now()?.files ?? [], report = [];
      for (const x of l) { const r = K.midiToSong(x.bytes, setup(), bare(x.name)); files.push({ name: K.diskName(bare(x.name), 'A1Q', files.map((y) => y.name)), f: { kind: 'SNG', songs: [r.song] }, changed: true }); report.push(...r.report); }
      open.set(g, { files, midi: now()?.own ? [] : now()?.midi ?? [] }); said(report); if (!report.length) toast(`${count(l.length, 'song')} added. Save the disk image or the file to keep ${l.length === 1 ? 'it' : 'them'}.`, 'good', 6000);
    });
    const saveMidi = (list, title) => run(title, async () => {
      const used = new Set(), files = list.map((s) => { const base = safeFileName(F.nameOf(s.multi).trim() || `Song ${s.no + 1}`); let n = base, i = 1; while (used.has(n)) n = `${base} ${++i}`; used.add(n); return { name: `${n}.mid`, bytes: K.songToMidi(s) }; });
      if (files.length === 1) downloadBlob(files[0].bytes, files[0].name); else downloadBlob(zipBytes(files), `${N.toLowerCase()}-songs.zip`, 'application/zip');
    });
    const saveDisk = run('Save disk image', async () => { const x = now(); downloadBlob(K.diskImage([...x.files.map((y) => ({ name: y.name, bytes: K.writeFile(y.f) })), ...x.midi.map((y) => ({ name: y.name, bytes: y.midi }))]), `${N.toLowerCase()}-disk.img`); });
    const toLibrary = run('Add to Branch Library', async () => {
      const x = now(); let n = 0;
      for (const { name, f } of x.files) { const msgs = K.messagesOf(f); if (!msgs.length) continue; await g.host.library.put({ device: g.entry.id, name: `Disk: ${name}`, bytes: Uint8Array.from(msgs.flatMap((m) => Array.from(m))), kind: 'sysex', notes: `From ${name}: ${what(f)}. Without the notes of the songs.` }); n++; }
      g.emit?.('library'); toast(`${count(n, 'entry', 'entries')} added to the Branch Library.`, 'good', 6000);
    });
    const replace = (x, s) => run('Notes from a MIDI file', async () => { const [m] = await many('.mid,.midi,.smf', false); if (!m) return; const r = K.midiToSong(m.bytes, s.multi); s.multi = r.song.multi; s.lists = r.song.lists; x.changed = true; said(r.report); });
    const show = (s) => { g.setObjectData('multi', Uint8Array.from(s.multi)); toast('The setup of the song is on the Song page. It is not sent yet.', 'good', 5000); };

    const songRow = (x, s) => { const a = K.about(s); return h('tr', h('td', String(s.no + 1)), h('td', a.name), h('td', a.tracks ? count(a.tracks, 'track') : 'empty'), h('td', a.notes.toLocaleString('en')), h('td', String(a.tempo)), h('td', minutes(a.seconds)),
      h('td', h('div.row', button('MIDI file', 'Save the notes of this song as a MIDI file', saveMidi([s], 'MIDI file'), !a.tracks), button('Notes from MIDI file', 'Replace the notes of this song. Its sounds, mixer and effects stay', replace(x, s)), button('Open setup', 'Put its sounds, mixer and effects on the Song page', () => show(s))))); };
    const names = (l) => h('p.small.muted', l.join(' · '));
    function fileCard(x) {
      const { f, name } = x, list = songsOf(f);
      return h('div.card.col', h('div.card-title', h('h2', name), h('span.muted', K.KINDS[f.kind].label), button('Save file', `Save this file. The ${N} loads it from a PC disk`, () => downloadBlob(K.writeFile(f), name))), h('div', `${what(f)}${x.changed ? '. Changed, not saved' : ''}`),
        list.length ? h('div.table-wrap', h('table.table', h('thead', h('tr', ...['No.', 'Song', 'Notes on', 'Notes', 'Tempo', 'Length', ''].map((t) => h('th', t)))), h('tbody', list.map((s) => songRow(x, s))))) : null,
        f.voices ? h('details', h('summary', 'Voices'), names(f.voices.map((d, i) => `${String(i + 1).padStart(3, '0')} ${F.nameOf(d).trim()}`)), names(f.drums.map((d, i) => `D0${i + 1} ${F.nameOf(d).trim()}`))) : null,
        f.tones?.length ? h('details', h('summary', 'Tones'), names(f.tones.map((t) => `${String(t.no + 1).padStart(3, '0')} ${F.nameOf(t.data).trim()}`))) : null);
    }
    function draw() {
      const x = now(), all = x?.files.flatMap((y) => songsOf(y.f).filter(K.hasNotes)) ?? [];
      clear(buttons).append(
        button('Open files or disk', `Files of the ${N} (.A1A, .A1V, .A1Q, .A1S), or the raw image or HFE file of a disk`, openThem), button('New songs from MIDI files', 'Each MIDI file becomes a song with the setup of the Song page', newSongs),
        button('Save all songs as MIDI', 'One MIDI file for each song', saveMidi(all, 'Save all songs as MIDI'), !all.length), button('Add to Branch Library', x?.own ? 'Not in the demo' : 'The voices, tones, song setups and system settings of the open files', toLibrary, !x?.files.length || x.own || !g.host?.library?.put), button('Save disk image', 'A PC disk with the open files, for a floppy drive or a floppy emulator', saveDisk, !(x?.files.length || x?.midi.length)));
      clear(content); if (!x) { content.append(h('div.card.col', h('p.muted', 'No file is open.'))); return; }
      content.append(...x.files.map(fileCard)); if (x.midi.length) content.append(h('div.card.col', h('div', `MIDI files on the disk: ${x.midi.map((m) => m.name).join(', ')}`)));
    }
    root.append(h('div.col',
      h('div.card.col', h('div.card-title', h('h2', `Files of the ${N}`)), buttons,
        shortNote(`This page works with files on the computer. It sends nothing to the unit. The ${N} does not send the notes of its songs over MIDI: save them to a disk on the unit, then open the disk here. What you do not change keeps its bytes. The disks are PC disks of 720 KB or 1.44 MB.`),
        shortNote(`Load a saved file on the ${N} with Disk, Load: All Data, 1 Song, Voice or 1 Song+Voice, as the file is. All Data replaces everything in the unit.`)),
      content));
    if (g.demo && !now()) open.set(g, { ...demo(), own: true }); draw();
  }
  const diskPage = { key: 'disk', label: 'Disk', icon: '⇪', view };

  /** The files in the Branch Library and the Head Library. */
  const diskFile = {
    kind: 'w7-disk', label: `${N} disk file`, accept: '.a1a,.a1v,.a1q,.a1s', ext: '.A1A',
    identify: (bytes) => { try { const f = K.readFile(Uint8Array.from(bytes)); return { name: songsOf(f).length === 1 ? F.nameOf(songsOf(f)[0].multi).trim() : K.KINDS[f.kind].label, notes: `${K.KINDS[f.kind].label} from a disk of the ${N}: ${what(f)}` }; } catch { return null; } },
    patches: (bytes) => {
      const f = K.readFile(Uint8Array.from(bytes)), of = (object) => (d) => ({ object, name: F.nameOf(d).trim(), data: Uint8Array.from(d) });
      return [...(f.voices ?? []).map(of('voice')), ...(f.drums ?? []).map(of('drum')), ...(f.tones ?? []).map((t) => of('tone')(t.data)), ...songsOf(f).map((s) => of('multi')(s.multi))];
    },
    actions: [{ label: 'Open', title: 'Open on the Disk page', run: (api, e) => { const f = K.readFile(Uint8Array.from(e.bytes)), was = open.get(api.g); open.set(api.g, { files: [...(was && !was.own ? was.files : []), { name: K.diskName(bare(e.name || `${N}`), K.KINDS[f.kind].ext, was?.files.map((x) => x.name)), f }], midi: was?.own ? [] : was?.midi ?? [] }); api.toast('It is open on the Disk page.', 'good', 4000); } }],
  };
  return { diskPage, diskFile };
}
export const { diskPage, diskFile } = diskOf('W7');
export const _test = { open };
