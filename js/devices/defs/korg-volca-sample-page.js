// The page Samples of the volca sample: WAV files in, the sound for SYNC IN out. The set is the editor's: the unit sends nothing.
import { h, clear, shortNote, toast, formDialog, downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { setUndo } from '../generic/groove/undo.js';
import { lazySelect } from '../generic/views/lazyselect.js';
import { resample, mono, normalize, peak } from '../../core/sample/edit.js';
import { readSound, openFiles } from '../../core/sample/keep.js';
import { play, stop, playing } from '../../core/sample/player.js';
import { writeWav } from '../../core/wav.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { upTo, SAMPLES, NAME, names, sampleLabel } from './korg-volca-sample-data.js';
import { RATE, ROOM, SECONDS, blocksOf, soundWav } from './korg-volca-sample-sound.js';

const FILES = '.wav,.wave,.aif,.aiff,.aifc,.zip', two = (n) => String(n).padStart(2, '0'), clean = (t) => t.replace(/["*/:<>?\\|]/g, '_').trim();
const minutes = (s) => (s < 60 ? `${Math.ceil(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);
const pick = (options, value, onchange, title) => { const s = lazySelect(options, () => value, { title, onchange: () => onchange(Number(s.value)) }); return s; };
export const wavOfSample = (s) => new Uint8Array(writeWav([s.pcm], s.rate));
/** A sound for the unit: one channel, 16 bits. Rates up to its own stay as they are; above, they become 31250 Hz. */
export async function toUnit(sound, how, say) {
  let ch = mono(sound.channels, how), rate = sound.rate;
  if (rate > RATE || rate < 2000 || !Number.isInteger(rate)) { ch = await resample(ch, rate, RATE, say); rate = RATE; if (peak(ch) > 1) ch = normalize(ch, 0); }
  return { rate, pcm: Int16Array.from(ch[0], (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768)))) };
}
/** The number for a file: the one its name starts with, else the first free one; -1: none. */
export function numberFor(name, used) { const m = /^(\d{1,2})(?=[ _.-])/.exec(name), n = m ? Number(m[1]) : -1; return n >= 0 && !used.has(n) ? n : upTo(SAMPLES).find((i) => !used.has(i)) ?? -1; }

export function samplesPage(root, g) {
  const S = (g.grooveState ??= {}).volcaSamples ??= { list: [], bits: 16 }, head = h('div.obj-top'), body = h('div.col');
  root.append(head, body); let gone = false;
  let working = false;
  const busy = (t) => { working = !!t; g.setBusy?.(t ? 1 : 0, t); }, rest = () => new Promise((r) => { setTimeout(r, 20); });
  const guard = (what, run) => async () => { try { await run(); } catch (err) { g.error?.(err, what); } finally { busy(''); if (!gone) render(); } };
  const named = () => { names.list = S.list.length ? new Map(S.list.map((s) => [s.n, s.name])) : null; };
  const keep = (list) => { S.list = [...list].sort((a, b) => a.n - b.n); named(); };
  const U = setUndo(S, { keys: ['list', 'bits'], busy: () => working, bytes: (x) => x.list.reduce((n, s) => n + s.pcm.byteLength, 0), show: () => { stop(); named(); if (!gone) render(); } });
  const item = (s) => ({ sample: s.n, pcm: s.pcm, rate: s.rate, bits: S.bits }), blocks = () => S.list.reduce((n, s) => n + blocksOf(s.pcm.length), 0);

  async function take(files, into = null) {
    busy('Reading the files');
    const { audio, ignored } = await openFiles(await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))), () => null), read = []; let how = 'mix', list = [...S.list];
    for (const f of audio) read.push({ name: f.name, sound: await readSound(f.bytes) });
    if (read.some((x) => x.sound.channels.length > 1)) { const r = await formDialog('Import', [{ key: 'how', label: 'Stereo files', type: 'select', value: 'mix', options: [['mix', 'Both channels mixed'], ['left', 'Left channel'], ['right', 'Right channel']].map(([value, label]) => ({ value, label })) }], 'Import'); if (!r) return; how = r.how; }
    const done = [];
    for (const x of read) {
      busy(`Converting ${x.name}`); const n = into ? into.n : numberFor(x.name, new Set(list.map((s) => s.n))); if (n < 0) throw new Error(`No free number for ${x.name}. Remove a sample first.`);
      const u = await toUnit(x.sound, how, async (p) => { busy(`Converting ${x.name}: ${Math.round(100 * p)} %`); await new Promise((r) => { setTimeout(r, 0); }); }), s = { n, name: x.name.replace(/\.[^.]+$/, '').replace(/^\d{1,2}[ _.-]+/, '') || 'Sample', ...u };
      list = [...list.filter((y) => y !== into), s]; done.push(n); if (into) break;
    }
    if (done.length) { keep(list); toast(`Imported: ${done.join(', ')}.${ignored.length ? ` Left out: ${ignored.join(', ')}.` : ''}`, 'good', 4000); } else toast('No WAV or AIFF file in there.', 'warn', 4000);
  }
  const importFiles = guard('Import', async () => { const f = await pickFiles(FILES, true); if (f.length) await take([...f]); });
  const replace = (s) => guard('Replace', async () => { const f = await pickFiles(FILES); if (f.length) await take([...f], s); });
  const exportAll = guard('Export', async () => { busy('Making the WAV files'); await rest(); downloadBlob(zipBytes(S.list.map((s) => ({ name: clean(`${two(s.n)} ${s.name}`) + '.wav', bytes: wavOfSample(s) }))), 'volca sample samples.zip', 'application/zip'); });
  const sound = (items, name, what) => guard('Sound', async () => {
    busy('Making the sound'); await rest(); const wav = soundWav(items); downloadBlob(wav, `${name}.wav`, 'audio/wav');
    toast(`${minutes((wav.length - 44) / 176400)} of sound. Play it into SYNC IN: ${what}`, 'info', 10000);
  });
  const erase = guard('Clear a sample', async () => {
    const r = await formDialog('Clear a sample', [{ key: 'n', label: 'Sample on the unit', type: 'select', value: '0', options: upTo(SAMPLES).map((n) => ({ value: String(n), label: sampleLabel(n) })) }], 'Save WAV'); if (!r) return;
    await sound([{ sample: Number(r.n), clear: true }], `volca sample clear ${two(Number(r.n))}`, `it empties sample ${r.n} of the ${NAME}.`)();
  });
  const listen = (s) => { if (playing(s)) { stop(); return; } play({ channels: [Float32Array.from(s.pcm, (v) => v / 32768)], rate: Math.max(3000, s.rate) }, { key: s, onEnd: () => { if (!gone) render(); } }).then(() => { if (!gone) render(); }, (err) => g.error?.(err, 'Play')); };
  function row(shown) {
    let s = shown;
    const set = (patch) => { const next = { ...s, ...patch }; keep(S.list.map((x) => (x === s ? next : x))); s = next; U.changed(); };
    const used = new Set(S.list.filter((x) => x !== s).map((x) => x.n)), name = h('input', { type: 'text', size: 24, value: s.name, title: 'Its name here. The unit has numbers only', onchange: () => set({ name: name.value.trim() || 'Sample' }) });
    return h('tr', h('td', pick(upTo(SAMPLES).filter((n) => !used.has(n)).map((n) => [n, String(n)]), s.n, (n) => { set({ n }); render(); }, 'Its number on the unit')), h('td', name),
      h('td', { title: `${s.pcm.length} samples at ${s.rate} Hz` }, `${(s.pcm.length / s.rate).toFixed(2)} s`),
      h('td.row', h('button.btn.small.ghost', { title: 'Hear it here', 'aria-label': 'Hear it here', onclick: () => listen(s) }, playing(s) ? icon('stop') : icon('play')),
        h('button.btn.small.ghost', { title: 'The sound that loads it into the unit, as a WAV file', onclick: () => sound([item(s)], clean(`volca sample load ${two(s.n)} ${s.name}`), `it replaces sample ${s.n} of the ${NAME}.`)() }, icon('file-export'), 'Save sound'),
        h('button.btn.small.ghost', { title: 'The sample itself as a WAV file', onclick: () => downloadBlob(wavOfSample(s), `${clean(`${two(s.n)} ${s.name}`)}.wav`, 'audio/wav') }, icon('file-export'), 'Save WAV'),
        h('button.btn.small.ghost', { title: 'Another sound in its place: WAV or AIFF', onclick: () => replace(s)() }, 'Replace'),
        h('button.btn.small.ghost', { title: 'Remove it here. The unit keeps its own', onclick: () => { stop(); keep(S.list.filter((x) => x !== s)); render(); } }, 'Remove')));
  }
  function render() {
    U.changed(); clear(head); clear(body); const some = S.list.length > 0, n = blocks();
    head.append(h('div.row', h('h1', 'Samples'), some || U.used ? U.el : null));
    body.append(shortNote(`The ${NAME} loads samples as sound: play the sound file into SYNC IN. Use a cable from a stereo output, high volume and no effects. Samples cannot be read from the unit.`),
      h('div.row', h('button.btn.small', { onclick: importFiles, title: 'WAV or AIFF files, or a ZIP file with them. A name that starts with a number goes to that number' }, 'Import samples'),
        some ? h('button.btn.small', { disabled: n > ROOM, onclick: sound(S.list.map(item), 'volca sample load all', `it replaces ${S.list.length === 1 ? 'one sample' : `${S.list.length} samples`} of the ${NAME}.`), title: 'One sound that loads all samples of this list' }, 'Sound for all') : null,
        some ? h('button.btn.small.ghost', { onclick: exportAll, title: 'All samples as WAV files in a ZIP file' }, 'Export all') : null,
        h('button.btn.small.ghost', { onclick: erase, title: 'A sound that empties one sample of the unit' }, 'Clear a sample...'),
        h('label.row.small', 'Bits', pick([16, 14, 12, 10, 8].map((b) => [b, b === 16 ? '16 (as it is)' : String(b)]), S.bits, (b) => { S.bits = b; U.changed(); }, 'Fewer bits: a shorter sound to play, more noise'))));
    if (!some) return;
    body.append(h('div.small.muted', `${S.list.length} ${S.list.length === 1 ? 'sample' : 'samples'}, ${Math.round(100 * n / ROOM)} % of the memory (${Math.round(SECONDS)} s).${n > ROOM ? ' Too much for the unit: remove some.' : ''}`),
      h('div.table-wrap', h('table.list', h('thead', h('tr', ['Number', 'Name', 'Length', ''].map((t) => h('th', t)))), h('tbody', S.list.map(row)))));
  }
  render();
  return { destroy() { gone = true; stop(); U.destroy(); } };
}
