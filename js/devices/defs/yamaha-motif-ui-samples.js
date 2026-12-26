// Yamaha Motif ES: the Waveforms page: the user waveforms of the open files as WAV files, both ways (yamaha-motif-samples.js), the keys and
// velocities of their samples, and the 128 sample voices of each song and pattern.

import { h, toast, confirmDialog, downloadBlob, pickFiles, safeFileName, shortNote, badge } from '../../core/ui/dom.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { isZip, readZip } from '../../core/disk/zip.js';
import { BytesSource } from '../../core/disk/source.js';
import * as player from '../../core/sample/player.js';
import { card, button, field, select, number, text, table, lines } from './yamaha-disk-ui.js';
import * as SMP from './yamaha-motif-samples.js';
import { keyText } from './yamaha-motif-params.js';
import { samplesUndo } from './yamaha-item-undo.js';

const FILES = '.wav,.wave,.aif,.aiff,.zip', FIRST_KEY = 36;
const n3 = (v) => String(v + 1).padStart(3, '0'), noteOf = (k) => k - 24; // keyText counts the keys of a drum voice, from C0 = 24
const KEYS = Array.from({ length: 128 }, (_, k) => [k, keyText(noteOf(k))]);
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
const nameFor = (name) => stem(name).replace(/ \d{3}$/, '').replace(/[^ -~]/g, '').trim().slice(0, 10) || 'Waveform';
const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
const about = (sound) => { const i = SMP.elementInfo(sound[0]); return `${sound.length === 2 ? 'Stereo' : 'Mono'}, ${i.rate / 1000} kHz, ${(i.frames / i.rate).toFixed(2)} s`; };
function holds(s) {
  if (!s.elements) return badge('no sound', 'warn', { title: 'Its data is in the .W8 file of the same name: open that too' });
  const sounds = SMP.soundsOf(s.elements);
  return sounds.length === 1 ? `${about(sounds[0])}, key ${keyText(noteOf(SMP.elementInfo(sounds[0][0]).key))}` : count(sounds.length, 'sample');
}
/** Its samples as WAV files; the number at the end of a name is the sample's own key. */
export const wavFiles = (s) => SMP.soundsOf(s.elements).map((sound, i, all) => ({ name: all.length > 1 ? `${safeFileName(s.name || 'Waveform')} ${String(i + 1).padStart(2, '0')} ${String(SMP.elementInfo(sound[0]).key).padStart(3, '0')}.wav` : `${safeFileName(s.name || `Waveform ${s.no + 1}`)}.wav`, bytes: SMP.toWav(sound) }));
async function hear(sound) {
  const i = SMP.elementInfo(sound[0]), channels = sound.map((e) => { const o = new Float32Array(i.frames); for (let k = 0; k < i.frames; k++) o[k] = (((e.data[k * 2] << 8) | e.data[k * 2 + 1]) << 16 >> 16) / 32768; return i.backwards ? o.reverse() : o; });
  await player.play({ channels, rate: i.rate });
}
/** Files as the elements of one waveform: one file over the whole keyboard; more files a key each: the number at the end of the name, or C1 upward. */
export async function readElements(files) {
  const report = [], used = new Set(), sounds = [], many = files.length > 1;
  let next = FIRST_KEY;
  for (const f of files) {
    let key = null;
    if (many) { const m = / (\d{3})$/.exec(stem(f.name)), k = m ? Number(m[1]) : -1; if (k >= 0 && k < 128 && !used.has(k)) key = k; else { while (used.has(next)) next++; key = next; } if (key > 127) throw new Error('There are 128 keys.'); used.add(key); }
    const r = await SMP.fromAudio(f.bytes, key).catch((err) => { throw new Error(`${f.name}: ${err.message}`); });
    if (r.text) report.push(`${f.name}: ${r.text}`);
    sounds.push(r.sound);
  }
  return { elements: SMP.elementsOf(sounds), report };
}

export function motifSamplesPage({ F, W }, { work, mark, refresh, filesPage, savedBadge, tabs, openFiles, REAL_DISK }) {
  /** What plays waveform no: songs, patterns, and 'sounds' when a voice does. */
  const players = (ws, no) => [...[...ws.songs, ...ws.styles].filter((x) => F.usedSamples(x.table).includes(no) || x.own.some((v) => W.wavesOf(v).includes(no))), ...([...ws.voices, ...ws.drums].some((r) => W.wavesOf(r).includes(no)) ? ['sounds'] : [])];

  function samplesPage(root, g) {
    const steps = samplesUndo({ w: work(g), table: (x) => x.table, players: (no) => players(work(g).ws, no), forget: W.forget, mark: (x) => mark(g, x), refresh: () => refresh(g) });
    return filesPage(root, g, (box, render, undo) => {
      const w = work(g), ws = w.ws, saved = savedBadge(g, 'samples'), done = () => { ws.changed = true; mark(g, 'samples'); };
      // a waveform belongs to every song, pattern and voice that plays it: those are not in a file any more either
      const touched = (no) => { done(); for (const x of players(ws, no)) mark(g, x); };
      const act = (what, fn) => async () => { try { await fn(); } catch (err) { g.error(err, what); } };
      const add = (one) => act('Add waveforms', async () => {
        const files = await audioFiles(), report = [];
        if (!files.length) return;
        for (const group of one ? [files] : files.map((f) => [f])) {
          const no = W.freeSample(ws);
          if (no < 0) throw new Error(`All ${F.WAVEFORMS} waveforms are used.`);
          const r = await readElements(group);
          W.putSample(ws, W.newSample(no, nameFor(group[0].name), r.elements)); report.push(...r.report);
        }
        done(); refresh(g); toast(one ? 'The waveform is added' : `${count(files.length, 'waveform')} added`, 'good');
        await lines(`Changed for the ${W.NAME}`, report);
      });
      const remove = (s) => async () => {
        const uses = W.sampleUses(ws, s.no);
        if (!(await confirmDialog('Delete the waveform', `Delete ${n3(s.no)} ${s.name} from the editor?${uses.length ? ` Played by: ${uses.slice(0, 4).join('; ')}${uses.length > 4 ? ' and more' : ''}.` : ''}`, 'Delete', true))) return;
        touched(s.no); W.removeSample(ws, s.no); refresh(g);
      };
      const save = (s) => act('Save as WAV', async () => {
        const files = wavFiles(s);
        if (files.length === 1) downloadBlob(files[0].bytes, files[0].name, 'audio/wav'); else downloadBlob(zipBytes(files), `${safeFileName(s.name || 'Waveform')}.zip`, 'application/zip');
      });
      const row = (s) => {
        const one = s.elements?.length ? SMP.soundsOf(s.elements) : [];
        return [n3(s.no), text(10, s.name, (v) => { s.name = v; touched(s.no); refresh(g); }, `Name of waveform ${s.no + 1}`), holds(s),
          h('td.row.slot-btns', button(['play'], () => hear(one[0]), { disabled: !one.length, title: 'Hear it on this computer' }), button('Samples', () => { w.at.waveform = s.no; w.tabs.samples = 'keys'; render(); }, { disabled: !one.length, title: 'Its samples with their keys and velocities' }),
            button(['file-export', 'Save WAV'], save(s), { disabled: !one.length, title: one.length > 1 ? 'Save every sample as a WAV file, in a ZIP file' : 'Save as a WAV file. Unchanged, it becomes the same waveform again' }), button(['xmark'], remove(s), { title: 'Delete' }))];
      };

      // the samples of one waveform
      const samplesOf = () => {
        const s = W.sample(ws, w.at.waveform) ?? ws.samples.find((x) => x.elements);
        if (!s?.elements) return h('p.small.muted', 'No waveform with sound is open.');
        const sounds = SMP.soundsOf(s.elements), changed = () => { touched(s.no); };
        const put = (list) => { s.elements = SMP.elementsOf(list); changed(); refresh(g); };
        const pick = (sound, k, label) => select(KEYS, SMP.elementInfo(sound[0])[k], (v) => { SMP.setRange(sound, { [k]: v }); changed(); }, { 'aria-label': label });
        const vel = (sound, k, label) => number(SMP.elementInfo(sound[0])[k], 1, 127, (v) => { SMP.setRange(sound, { [k]: v }); changed(); }, { 'aria-label': label });
        const more = act('Add samples', async () => { const files = await audioFiles(); if (!files.length) return; const report = [], list = [...sounds]; for (const f of files) { const m = / (\d{3})$/.exec(stem(f.name)), k = m && Number(m[1]) < 128 ? Number(m[1]) : null, r = await SMP.fromAudio(f.bytes, k); if (r.text) report.push(`${f.name}: ${r.text}`); list.push(r.sound); } put(list); await lines(`Changed for the ${W.NAME}`, report); });
        const swap = (i) => act('Replace the sample', async () => {
          const [f] = await audioFiles();
          if (!f || !(await confirmDialog('Replace the sample', `Replace sample ${i + 1} with ${f.name}? Its keys and velocities stay.`, 'Replace', true))) return;
          const { low, high, softest, loudest } = SMP.elementInfo(sounds[i][0]), r = await SMP.fromAudio(f.bytes);
          SMP.setRange(r.sound, { low, high, softest, loudest }); put(sounds.map((x, k) => (k === i ? r.sound : x)));
          await lines(`Changed for the ${W.NAME}`, r.text ? [`${f.name}: ${r.text}`] : []);
        });
        return card(null, h('div.row', field('Waveform', select(ws.samples.filter((x) => x.elements).map((x) => [x.no, `${n3(x.no)} ${x.name}`]), s.no, (v) => { w.at.waveform = v; render(); }, { 'aria-label': 'Waveform' })), button('Add WAV files', more, { title: 'More samples for this waveform' }), h('span.small.muted', count(sounds.length, 'sample'))),
          table(['Sample', 'Sound', ['Own key', 'The key that plays it at its own pitch'], 'Lowest key', 'Highest key', 'Lowest velocity', 'Highest velocity', 'Plays', ''], sounds.map((sound, i) => [String(i + 1), about(sound), pick(sound, 'key', `Sample ${i + 1} own key`), pick(sound, 'low', `Sample ${i + 1} lowest key`), pick(sound, 'high', `Sample ${i + 1} highest key`), vel(sound, 'softest', `Sample ${i + 1} lowest velocity`), vel(sound, 'loudest', `Sample ${i + 1} highest velocity`),
            select(MODES, SMP.modeOf(sound), (v) => { SMP.setMode(sound, v); changed(); }, { 'aria-label': `How sample ${i + 1} plays` }),
            h('td.row.slot-btns', button(['play'], () => hear(sound), { title: 'Hear it on this computer' }), button(['file-export', 'Save WAV'], () => { const f = wavFiles(s)[i]; downloadBlob(f.bytes, f.name, 'audio/wav'); }), button(['file-import', 'Replace'], swap(i), { title: 'Put a WAV or AIFF file in its place' }),
              button(['xmark'], async () => { if (await confirmDialog('Remove the sample', `Remove sample ${i + 1} from ${s.name}?`, 'Remove', true)) put(sounds.filter((_, k) => k !== i)); }, { disabled: sounds.length < 2, title: sounds.length < 2 ? 'The only sample: delete the waveform instead' : 'Remove' }))])));
      };

      const sources = [...ws.songs.map((x) => [`s${x.no}`, `Song ${W.itemLabel('songs', x)}`]), ...ws.styles.map((x) => [`p${x.no}`, `Pattern ${W.itemLabel('styles', x)}`])];
      const sampleVoices = () => {
        if (!sources.length) return h('p.small.muted', 'No song or pattern is open.');
        if (!sources.some(([k]) => k === w.at.voicesOf)) w.at.voicesOf = sources[0][0];
        const k = w.at.voicesOf, x = W.find(ws, k[0] === 's' ? 'songs' : 'styles', Number(k.slice(1)));
        const list = [[W.NO_SAMPLE, '(none)'], ...ws.samples.map((s) => [s.no, `${n3(s.no)} ${s.name}`])];
        return card('Sample voices', h('div.row', field('Voices of', select(sources, k, (v) => { w.at.voicesOf = v; render(); }, { 'aria-label': 'Voices of' })), h('span.small.muted', 'Parts play them from the bank "Sample voices".')),
          h('div.params', Array.from({ length: 128 }, (_, p) => h('div.pfield', h('div.p-label', `Voice ${n3(p)}`), select(list, W.sampleAt(x.table, p), (v) => { W.setSampleAt(x.table, p, v); W.forget(x); mark(g, x); }, { 'aria-label': `Sample voice ${p + 1}` })))));
      };
      box.append(h('div.obj-top', h('div.row', h('h2', 'Waveforms'), saved.el, undo, button('Open files', () => openFiles(g)), button('Add WAV files', add(false), { title: 'Each WAV or AIFF file (or a ZIP file of them) as a new waveform' }), button('Add as one waveform', add(true), { title: 'All chosen files as one waveform, a key each: the number at the end of the file name (036), or from C1 upward' }), REAL_DISK()),
        shortNote('User waveforms stand in the .W8 file beside the .W7 file; Save writes both. A song or pattern plays them as sample voices. A voice plays them when the wave bank of an element or drum key is User.')),
      tabs(g, 'samples', [['list', 'Waveforms'], ['keys', 'Samples and keys'], ['voices', 'Sample voices']], render));
      const t = w.tabs.samples;
      box.append(t === 'voices' ? sampleVoices() : t === 'keys' ? samplesOf() : card(`${ws.samples.length} of ${F.WAVEFORMS} waveforms`, ws.samples.length ? table(['Number', 'Name', 'Holds', ''], ws.samples.map(row)) : h('p.small.muted', 'No waveforms yet.')));
      return { destroy() { player.stop(); saved.destroy?.(); } };
    }, steps);
  }
  return { samplesPage };
}
