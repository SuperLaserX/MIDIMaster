// Yamaha RS7000: the Samples page: the samples of the open files as WAV files, both ways (yamaha-rs7000-samples.js), and the tables that say
// which sample each sample voice plays: 128 of a song or style itself, 128 common ones.

import { h, toast, confirmDialog, downloadBlob, pickFiles, safeFileName, shortNote, badge } from '../../core/ui/dom.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { isZip, readZip } from '../../core/disk/zip.js';
import { BytesSource } from '../../core/disk/source.js';
import * as player from '../../core/sample/player.js';
import { card, button, field, select, text, table, lines } from './yamaha-disk-ui.js';
import * as W from './yamaha-rs7000-work.js';
import * as SMP from './yamaha-rs7000-samples.js';
import * as X from './yamaha-rs7000-tg.js';
import { samplesUndo } from './yamaha-item-undo.js';
import { work, mark, refresh, filesPage, savedBadge, tabs, openFiles, REAL_DISK } from './yamaha-rs7000-ui.js';

const n3 = (v) => String(v).padStart(3, '0'), FILES = '.wav,.wave,.aif,.aiff,.zip';
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const keyName = (k) => `${NOTES[k % 12]}${Math.floor(k / 12) - 2}`; // as the unit counts: 60 = C3
const FIRST_KEY = 36;
const MODES = [['once', 'Once'], ['loop', 'Loop'], ['back', 'Backwards']];

/** The picked files, ZIP files opened: [{ name, bytes }]. */
async function audioFiles() {
  const out = [];
  for (const f of await pickFiles(FILES, true)) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (!isZip(bytes)) { out.push({ name: f.name, bytes }); continue; }
    const z = await readZip(new BytesSource(bytes, f.name));
    for (const e of z.entries) if (!e.dir && /\.(wav|wave|aiff?)$/i.test(e.name)) out.push({ name: e.name.split('/').pop(), bytes: await z.read(e) });
  }
  return out;
}
const stem = (name) => name.replace(/\.[^.]*$/, '');
const nameFor = (name) => stem(name).replace(/[^ -~]/g, '').trim().slice(0, 8) || 'Sample';
/** What a sample holds, for the list. */
function holds(s) {
  if (!s.elements) return badge('no sound', 'warn', { title: 'Its data is in the .R3 file of the same name: open that too' });
  const sounds = SMP.soundsOf(s.elements), i = SMP.elementInfo(sounds[0][0]);
  if (SMP.isKit(s.elements)) return `Kit, ${sounds.length} sound${sounds.length === 1 ? '' : 's'}`;
  return `${sounds[0].length === 2 ? 'Stereo' : 'Mono'}, ${i.rate / 1000} kHz, ${(i.frames / i.rate).toFixed(2)} s, original key ${keyName(i.key)}`;
}
const wavFiles = (s) => SMP.soundsOf(s.elements).map((sound) => ({ name: SMP.isKit(s.elements) ? `${safeFileName(s.name || 'Kit')} ${n3(SMP.elementInfo(sound[0]).key)}.wav` : `${safeFileName(s.name || `Sample ${s.no + 1}`)}.wav`, bytes: SMP.toWav(sound) }));
function saveWav(s) {
  const files = wavFiles(s);
  if (files.length === 1) downloadBlob(files[0].bytes, files[0].name, 'audio/wav'); else downloadBlob(zipBytes(files), `${safeFileName(s.name || 'Kit')}.zip`, 'application/zip');
}
async function hear(sound) {
  const i = SMP.elementInfo(sound[0]), channels = sound.map((e) => { const o = new Float32Array(i.frames); for (let k = 0; k < i.frames; k++) o[k] = (((e.data[k * 2] << 8) | e.data[k * 2 + 1]) << 16 >> 16) / 32768; return i.backwards ? o.reverse() : o; });
  await player.play({ channels, rate: i.rate });
}
/** Files as the elements of one sample: one file over the whole keyboard, more files as a kit, from the key in the name or C1 upward. */
async function readElements(files, kit) {
  const report = [], used = new Set(), sounds = [];
  let next = FIRST_KEY;
  for (const f of files) {
    let key = null;
    if (kit) { const m = / (\d{3})$/.exec(stem(f.name)), k = m ? Number(m[1]) : -1; if (k >= 0 && k < 128 && !used.has(k)) key = k; else { while (used.has(next)) next++; key = next; } if (key > 127) throw new Error('A kit has 128 keys at most.'); used.add(key); }
    const r = await SMP.fromAudio(f.bytes, key).catch((err) => { throw new Error(`${f.name}: ${err.message}`); });
    if (r.text) report.push(`${f.name}: ${r.text}`);
    sounds.push(r.sound);
  }
  return { elements: SMP.elementsOf(sounds), report };
}

/** The songs and styles that play sample no from a voice of their own. */
const players = (ws, no) => [...ws.songs, ...ws.styles].filter((x) => { const t = W.tableOf(ws, x); for (let i = 0; i < t.length / 2; i++) if (W.sampleAt(t, i) === no) return true; return false; });

export function samplesPage(root, g) {
  const steps = samplesUndo({ w: work(g), table: (x) => W.tableOf(work(g).ws, x), players: (no) => players(work(g).ws, no), forget: W.forget, mark: (x) => mark(g, x), refresh: () => refresh(g) });
  return filesPage(root, g, (box, render, undo) => {
    const w = work(g), ws = w.ws, saved = savedBadge(g, 'samples'), done = () => { ws.changed = true; mark(g, 'samples'); };
    // a sample belongs to every song and style that plays it: those are not in a file any more either
    const touched = (no) => { done(); for (const x of players(ws, no)) mark(g, x); };
    const act = (what, fn) => async () => { try { await fn(); } catch (err) { g.error(err, what); } };
    const add = (kit) => act('Add samples', async () => {
      const files = await audioFiles(), report = [];
      if (!files.length) return;
      for (const group of kit ? [files] : files.map((f) => [f])) {
        const no = W.freeSample(ws);
        if (no < 0) throw new Error('All 256 samples are used.');
        const r = await readElements(group, kit);
        W.putSample(ws, W.newSample(no, nameFor(group[0].name).replace(/ \d{3}$/, ''), r.elements)); report.push(...r.report);
      }
      done(); refresh(g); toast(kit ? 'The kit is added' : `${files.length} sample${files.length === 1 ? '' : 's'} added`, 'good');
      await lines('Changed for the RS7000', report);
    });
    const replace = (s) => act('Replace the sample', async () => {
      const files = await audioFiles();
      if (!files.length) return;
      const kit = files.length > 1 || (s.elements && SMP.isKit(s.elements)), r = await readElements(files, kit);
      if (!(await confirmDialog('Replace the sample', `Replace the sound of ${n3(s.no + 1)} ${s.name} with ${files.length === 1 ? files[0].name : `a kit of ${files.length} files`}?`, 'Replace', true))) return;
      s.elements = r.elements; touched(s.no); refresh(g);
      await lines('Changed for the RS7000', r.report);
    });
    const remove = (s) => async () => {
      const uses = W.sampleUses(ws, s.no);
      if (!(await confirmDialog('Delete the sample', `Delete ${n3(s.no + 1)} ${s.name} from the editor?${uses.length ? ` Played by: ${uses.slice(0, 4).join('; ')}${uses.length > 4 ? ' and more' : ''}.` : ''}`, 'Delete', true))) return;
      touched(s.no); W.removeSample(ws, s.no); refresh(g);
    };
    const row = (s) => {
      const one = s.elements?.length ? SMP.soundsOf(s.elements) : [];
      return [n3(s.no + 1), text(8, s.name, (v) => { s.name = v; touched(s.no); refresh(g); }, `Name of sample ${s.no + 1}`), holds(s),
        one.length === 1 ? select(MODES, SMP.modeOf(one[0]), (v) => { SMP.setMode(one[0], v); touched(s.no); }, { 'aria-label': `How sample ${s.no + 1} plays` }) : '',
        h('td.row.slot-btns', button(['play'], () => hear(one[0]), { disabled: !one.length, title: 'Hear it on this computer', 'aria-label': 'Hear it' }), button(['file-export', 'Save WAV'], act('Save as WAV', async () => saveWav(s)), { disabled: !one.length, title: one.length > 1 ? 'Save every sound of the kit as a WAV file, in a ZIP file' : 'Save as a WAV file. Unchanged, it becomes the same sample again' }),
          button(['file-import', 'Replace'], replace(s), { title: 'Put a WAV or AIFF file in its place' }), button(['xmark'], remove(s), { title: 'Delete' }))];
    };

    const sources = [['common', 'Common'], ...ws.songs.map((x) => [`s${x.no}`, `Song ${W.itemLabel('songs', x)}`]), ...ws.styles.map((x) => [`p${x.no}`, `Style ${W.itemLabel('styles', x)}`])];
    const pickVoices = () => {
      if (!sources.some(([k]) => k === w.at.voicesOf)) w.at.voicesOf = sources.at(-1)[0];
      const k = w.at.voicesOf, x = k === 'common' ? null : W.find(ws, k[0] === 's' ? 'songs' : 'styles', Number(k.slice(1))), t = W.tableOf(ws, x);
      const list = [[W.NO_SAMPLE, '(none)'], ...ws.samples.map((s) => [s.no, `${n3(s.no + 1)} ${s.name}`])];
      const cell = (p) => h('div.pfield', h('div.p-label', `Voice ${n3(p + 1)}`), select(list, W.sampleAt(t, p), (v) => { W.setSampleAt(t, p, v); if (x) W.forget(x); mark(g, x ?? 'samples'); }, { 'aria-label': `Sample voice ${p + 1}` }));
      return card('Sample voices', h('div.row', field('Voices of', select(sources, k, (v) => { w.at.voicesOf = v; render(); }, { 'aria-label': 'Voices of' })), h('span.small.muted', k === 'common' ? `Bank ${X.BANK_OPTIONS.find(([v]) => v === 64 * 128 + 1)[1]}: every song and style can play them.` : 'Only this song or style plays them.')),
        h('div.params', Array.from({ length: 128 }, (_, p) => cell(p))));
    };
    box.append(h('div.obj-top', h('div.row', h('h1', 'Samples'), saved.el, undo, button('Open files', () => openFiles(g)), button('Add WAV files', add(false), { title: 'Each WAV or AIFF file (or a ZIP file of them) as a new sample' }), button('Add as a kit', add(true), { title: 'All chosen files as one kit, a key each: the number at the end of the file name (036), or from C1 upward' }), REAL_DISK()),
      shortNote('Samples stand in the .R3 file beside the .R2 file; Save writes both. To play a sample, give it to a sample voice, then choose the bank "Samples of the song or style" or "Common samples" for a track.')),
    tabs(g, 'samples', [['list', 'Samples'], ['voices', 'Sample voices']], render));
    if (w.tabs.samples === 'voices') box.append(pickVoices());
    else box.append(card(`${ws.samples.length} of 256 samples`, ws.samples.length ? table(['Number', 'Name', 'Holds', 'Plays', ''], ws.samples.map(row)) : h('p.small.muted', 'No samples yet.')));
    return { destroy() { player.stop(); saved.destroy?.(); } };
  }, steps);
}
