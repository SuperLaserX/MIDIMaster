// The own pages of the electribe 2 and electribe sampler. Pattern files: the files that the units write on their memory card
// (one pattern, or all 250 with the global settings). Samples (electribe sampler): its card file e2sSample.all, opened, changed
// and saved again; no MIDI message carries a sample (korg-e2-card.js).
import { h, clear, shortNote, toast, formDialog, confirmDialog, downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { batchBar } from '../generic/views/groove-common.js';
import { setUndo } from '../generic/groove/undo.js';
import { lazySelect } from '../generic/views/lazyselect.js';
import { resample, mono, normalize, peak } from '../../core/sample/edit.js';
import { readSound } from '../../core/sample/keep.js';
import { play, stop, playing } from '../../core/sample/player.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import * as B from './korg-e2-data.js';
import * as C from './korg-e2-card.js';

const { upTo, PATTERNS, patternLabel } = B;
const pick = (options, value, onchange, title = '') => { const s = lazySelect(options, () => value, { title, onchange: () => onchange(Number(s.value)) }); return s; };
const number = (value, min, max, onchange, title = '') => { const i = h('input', { type: 'number', min, max, step: 1, value, title, onchange: () => { const v = Math.max(min, Math.min(max, Math.round(Number(i.value) || 0))); i.value = String(v); onchange(v); } }); return i; };
const bytesIn = async (f) => new Uint8Array(await f.arrayBuffer());
const fileName = (t) => t.replace(/["*/:<>?\\|]/g, '_').trim();

// ------------------------------------------------------------------ pattern files
export function filesPage(root, g, def) {
  const { stateOf, patternAt, keepEdit, D } = def.e2, st = stateOf(g), S = (g.grooveState ??= {}).e2File ??= { name: '', patterns: [], global: null, to: 0 };
  const head = h('div.obj-top'), bar = batchBar(g, def), body = h('div.col');
  root.append(head, bar, body);
  let gone = false;
  const guard = (what, run) => async () => { try { await run(); } catch (err) { g.error?.(err, what); } finally { if (!gone) render(); } };
  const openFile = guard('Open file', async () => {
    const [f] = await pickFiles(`${D.file.one},${D.file.all}`); if (!f) return;
    const r = D.file.open(await bytesIn(f)); if (!r) throw new Error(`This is not a pattern file of the ${D.name}.`);
    Object.assign(S, { name: f.name, patterns: r.patterns, global: r.global });
  });
  const taken = () => g.emit?.('groove-batch', { reload: true });
  const take = (d, i) => { keepEdit(st, i, Uint8Array.from(d)); taken(); toast(`In pattern ${patternLabel(i)} of the editor. Select Send to store it.`, 'good', 3000); };
  const takeAll = guard('Take all', async () => {
    if (st.edits.size && !(await confirmDialog('Pattern files', 'The changes that wait for Send are replaced too. Go on?', 'Go on'))) return;
    S.patterns.forEach((d, i) => keepEdit(st, i, Uint8Array.from(d))); taken(); toast(`${st.edits.size} patterns differ from the ${D.name}. Select Send to store them.`, 'good', 5000);
  });
  const takeGlobal = () => { const d = Uint8Array.from(S.global); g.setObjectData('global', d); toast('On the page Global now. Select Send there.', 'good', 4000); };
  const saveOne = guard('Save pattern', async () => { const d = g.objectData?.pattern; if (!d) { toast('First read the pattern being edited (Pattern settings).', 'warn', 4000); return; } downloadBlob(D.file.buildOne(d), `${fileName(B.nameOf(d)) || 'Pattern'}${D.file.one}`); });
  const saveAll = guard('Save all', async () => {
    const list = upTo(PATTERNS).map((i) => patternAt(st, i)), without = list.filter((d) => !d).length; if (without) { toast(`First read all patterns: ${without} are missing.`, 'warn', 5000); return; }
    const gl = g.loadedKeys?.has?.('global') ? g.objectData.global : null; if (!gl) { toast('First read the page Global.', 'warn', 5000); return; }
    downloadBlob(D.file.buildAll(list, gl), `${D.S ? 'electribe_sampler' : 'electribe'}_allpattern${D.file.all}`);
  });
  function render() {
    clear(head); clear(body);
    head.append(h('h1', 'Pattern files'), S.name ? h('span', S.name) : null);
    body.append(shortNote(`The files that the ${D.name} writes on its memory card: one pattern (${D.file.one}) or all (${D.file.all}).`),
      h('div.row',
        h('button.btn.small', { onclick: openFile }, 'Open file'),
        h('button.btn.small.ghost', { onclick: saveOne, title: 'The pattern being edited as a file' }, 'Save pattern'),
        h('button.btn.small.ghost', { onclick: saveAll, title: 'All patterns and the global settings of the editor as a file, with changes that wait for Send' }, 'Save all patterns'),
        S.patterns.length > 1 ? h('button.btn.small.ghost', { onclick: takeAll, title: 'Every pattern of the file into the editor, at its own number' }, 'Take all') : null,
        S.global ? h('button.btn.small.ghost', { onclick: takeGlobal, title: 'The global settings of the file onto the page Global' }, 'Take global settings') : null));
    if (!S.patterns.length) return;
    const one = S.patterns.length === 1, places = upTo(PATTERNS).map((i) => [i, patternLabel(i)]);
    body.append(h('div.table-wrap', h('table.list', h('thead', h('tr', ['Number', 'Pattern', 'Into', ''].map((t) => h('th', t)))), h('tbody', S.patterns.map((d, i) => {
      let to = one ? S.to : i;
      return h('tr', h('td', one ? '-' : patternLabel(i)), h('td', B.patternWord(d)), h('td', pick(places, to, (v) => { to = v; if (one) S.to = v; }, 'Pattern number in the unit')),
        h('td.row', h('button.btn.small.ghost', { title: 'Into the editor. It waits there for Send', onclick: () => take(d, to) }, 'Take'),
          h('button.btn.small.ghost', { title: `On the page Pattern settings, as the pattern being edited`, onclick: () => { g.setObjectData('pattern', Uint8Array.from(d)); toast('On the page Pattern settings now. Select Send there to hear it.', 'good', 4000); } }, 'Edit')));
    })))));
  }
  render();
  return { destroy() { gone = true; bar.destroy?.(); } };
}

// ------------------------------------------------------------------ samples
const FILES = '.wav,.wave,.aif,.aiff,.aifc', NUMBERS = upTo(C.LAST - C.LOWEST + 1).map((i) => C.LOWEST + i);
/** A free number for a sample, from `want` on (else from the first one of the user); -1: none. */
export const freeNumber = (samples, want = -1) => { const used = new Set(samples.map((s) => s.n)), from = want >= C.LOWEST && want <= C.LAST ? want : C.FIRST; for (let k = 0; k < NUMBERS.length; k++) { const n = C.LOWEST + (from - C.LOWEST + k) % NUMBERS.length; if (!used.has(n)) return n; } return -1; };
/** A sound file for the unit: { channels (16-bit), rate, loop }. 16-bit values stay as they are; a rate above 48 kHz becomes 48 kHz. how: 'stereo', 'mix', 'left', 'right'. */
export async function toUnit(sound, how, say) {
  let ch = sound.channels.length === 1 ? sound.channels : how === 'stereo' && sound.channels.length === 2 ? sound.channels : mono(sound.channels, how === 'stereo' ? 'mix' : how);
  const rate = sound.rate <= C.TOP_RATE && sound.rate >= 4000 && Number.isInteger(sound.rate) ? sound.rate : C.TOP_RATE, k = rate / sound.rate;
  if (k !== 1) { ch = await resample(ch, sound.rate, rate, say); if (peak(ch) > 1) ch = normalize(ch, 0); }
  return { rate, loop: sound.loop ? { start: Math.round(sound.loop.start * k), end: Math.round(sound.loop.end * k) } : null, channels: ch.map((x) => Int16Array.from(x, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768))))) };
}

export function samplesPage(root, g, def) {
  const { D } = def.e2, S = (g.grooveState ??= {}).e2Card ??= { samples: [], name: '', changed: false };
  const head = h('div.obj-top'), body = h('div.col');
  root.append(head, body);
  let gone = false;
  let working = false;
  const busy = (t) => { working = !!t; g.setBusy?.(t ? 1 : 0, t); };
  const guard = (what, run) => async () => { try { await run(); } catch (err) { g.error?.(err, what); } finally { busy(''); if (!gone) render(); } };
  const sorted = () => [...S.samples].sort((a, b) => a.n - b.n), nameOf = (s) => C.read(s).name, fileOf = (s) => fileName(`${C.labelOf(s)} ${nameOf(s)}`);
  /** The sample lists of the patterns show the names. */
  const names = () => { D.names.list = S.samples.length ? new Map(S.samples.map((s) => [s.n, nameOf(s)])) : null; };
  const keep = (list) => { S.samples = list; S.changed = true; names(); };
  const U = setUndo(S, { keys: ['samples'], busy: () => working, bytes: (x) => x.samples.reduce((n, s) => n + s.wav.length, 0), show: () => { stop(); names(); if (!gone) render(); } });
  const openFile = guard('Open card file', async () => {
    const [f] = await pickFiles('.all'); if (!f || S.changed && !(await confirmDialog('Samples', 'The changes to this card file are not saved. Go on without them?', 'Go on'))) return;
    const c = C.openCard(await bytesIn(f)); stop(); Object.assign(S, { samples: c.samples, name: f.name }); U.fresh(true); names();
    if (c.bad.length) toast(`Damaged samples left out: ${c.bad.slice(0, 12).join(', ')}.`, 'warn', 8000);
  });
  const saveFile = guard('Save card file', async () => { downloadBlob(C.buildCard(S.samples), 'e2sSample.all'); S.name = 'e2sSample.all'; U.saved(); });
  const exportAll = guard('Export', async () => { busy('Making the WAV files'); await new Promise((r) => { setTimeout(r, 20); }); downloadBlob(zipBytes(sorted().map((s) => ({ name: `${fileOf(s)}.wav`, bytes: C.wavOfSample(s) }))), 'electribe sampler samples.zip', 'application/zip'); });

  /** Files into the card file; into: the sample they replace. */
  async function take(files, into = null) {
    busy('Reading the files');
    const read = [], done = [];
    for (const f of files) { const bytes = await bytesIn(f), own = C.ownSample(bytes); read.push({ name: f.name, own, sound: own ? null : await readSound(bytes) }); }
    let how = 'stereo', list = [...S.samples];
    if (read.some((x) => x.sound?.channels.length > 1)) {
      const r = await formDialog('Import', [{ key: 'how', label: 'Stereo files', type: 'select', value: 'stereo', options: [['stereo', 'Stereo (twice the room)'], ['mix', 'Mono: both channels mixed'], ['left', 'Mono: left channel'], ['right', 'Mono: right channel']].map(([value, label]) => ({ value, label })) }], 'Import');
      if (!r) return;
      how = r.how;
    }
    for (const x of read) {
      busy(`Converting ${x.name}`);
      const named = Number(/^(\d{3})\b/.exec(x.name)?.[1] ?? 0) - 1, n = into ? into.n : freeNumber(list, x.own ? x.own.n : named);
      if (n < 0) throw new Error(`No free number for ${x.name}. Remove a sample first.`);
      let s = x.own;
      if (!s) { const u = await toUnit(x.sound, how, async (p) => { busy(`Converting ${x.name}: ${Math.round(100 * p)} %`); await new Promise((r) => { setTimeout(r, 0); }); }); s = C.sampleFrom(u.channels, u.rate, { name: x.name.replace(/\.[^.]+$/, '').replace(/^\d{3} /, ''), loop: u.loop, old: into, n }); }
      const next = { ...s, n };
      list = into ? list.map((y) => (y === into ? next : y)) : [...list, next];
      C.buildCard(list); // (refuses what does not fit)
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
    play({ channels: C.soundOf(s).map((x) => Float32Array.from(x, (v) => v / 32768)), rate: Math.max(3000, Math.min(192000, r.rate * 2 ** (r.tune / 12))) }, { from: r.start, to: Math.min(r.frames, r.end + 1), key, onEnd: () => { if (!gone) render(); } }).then(() => { if (!gone) render(); }, (err) => g.error?.(err, 'Play'));
  };
  const CATEGORIES = C.CATEGORIES.map((t, i) => [i, t]);
  function row(s) {
    const key = C.labelOf(s), r = C.read(s), used = new Set(S.samples.filter((x) => x !== s).map((x) => x.n));
    const name = h('input', { type: 'text', maxlength: 16, size: 17, value: r.name, title: 'Name, up to 16 letters, digits and signs', onchange: () => set(s, { name: name.value }) });
    return h('tr',
      h('td', pick(NUMBERS.filter((n) => !used.has(n)).map((n) => [n, B.three(n + 1)]), s.n, (n) => swap(s, { ...s, n }), 'Its number in the patterns')),
      h('td', name),
      h('td', pick(CATEGORIES, r.category, (category) => set(s, { category }), 'Its category on the unit')),
      h('td', { title: `${r.frames} samples at ${r.rate} Hz` }, `${(r.frames / r.rate).toFixed(2)} s${r.stereo ? ' stereo' : ''}`),
      h('td', number(r.start, 0, r.end, (v) => set(s, { start: v, ...(r.loop !== null && r.loop < v ? { loop: v } : {}) }), 'Start, in samples')),
      h('td', number(r.end, r.start, r.frames - 1, (v) => set(s, { end: v, ...(r.loop !== null && r.loop >= v ? { loop: null } : {}) }), 'End, in samples')),
      h('td', h('div.row', h('input', { type: 'checkbox', checked: r.loop !== null, disabled: r.end <= r.start, title: 'Loop from here to End', onchange: () => set(s, { loop: r.loop === null ? r.start : null }) }), r.loop === null ? null : number(r.loop, r.start, r.end - 1, (v) => set(s, { loop: v }), 'Loop start, in samples'))),
      h('td', number(r.tune, -63, 63, (v) => set(s, { tune: v }), 'Tune')),
      h('td', h('input', { type: 'checkbox', checked: r.loud, title: '12 dB louder', onchange: () => set(s, { loud: !r.loud }) })),
      h('td', r.slices || '-'),
      h('td.row', h('button.btn.small.ghost', { title: 'Hear it here', 'aria-label': 'Hear it here', onclick: () => listen(s) }, playing(key) ? icon('stop') : icon('play')),
        h('button.btn.small.ghost', { title: 'Save as a WAV file. Imported again unchanged, it gives the same bytes', onclick: () => downloadBlob(C.wavOfSample(s), `${fileOf(s)}.wav`, 'audio/wav') }, icon('file-export'), 'Save WAV'),
        h('button.btn.small.ghost', { title: 'Another sound in its place: WAV or AIFF', onclick: replace(s) }, 'Replace'),
        h('button.btn.small.ghost', { title: 'Remove it from the card file', onclick: () => { stop(); keep(S.samples.filter((x) => x !== s)); render(); } }, 'Remove')));
  }
  function render() {
    U.changed(); clear(head); clear(body);
    const some = S.samples.length > 0;
    head.append(h('div.row', h('h1', 'Samples'), S.name ? h('span', S.name) : null, S.changed ? h('span.badge.warn', { title: 'Changed here, not saved as a file' }, 'not saved') : null, some || U.used ? U.el : null));
    body.append(shortNote('No MIDI message carries a sample: they travel as a file on the memory card. On the unit: Data Utility, Export All Sample. Then open e2sSample.all here. To bring the saved file back: Data Utility, Import Sample. This replaces all samples of the unit, and it must start again. In the folder KORG/electribe sampler/Sample the file loads at every start.'),
      h('div.row',
        h('button.btn.small', { onclick: openFile }, 'Open card file'),
        h('button.btn.small', { onclick: importFiles, title: 'WAV or AIFF files. Rates up to 48000 Hz stay as they are' }, 'Import samples'),
        some ? h(`button.btn.small${S.changed ? '.primary' : '.ghost'}`, { onclick: saveFile }, 'Save card file') : null,
        some ? h('button.btn.small.ghost', { onclick: exportAll, title: 'All samples as WAV files in a ZIP file' }, 'Export all') : null));
    if (!some) return;
    const r = C.room(S.samples);
    body.append(h('div.small.muted', `${S.samples.length} samples. Room for ${r.seconds.toFixed(1)} s more in mono at 44.1 kHz (${Math.round(100 * r.used)} % used).`),
      h('div.table-wrap', h('table.list', h('thead', h('tr', ['Number', 'Name', 'Category', 'Length', 'Start', 'End', 'Loop', 'Tune', '+12 dB', 'Slices', ''].map((t) => h('th', t)))), h('tbody', sorted().map(row)))));
  }
  names(); render();
  return { destroy() { gone = true; stop(); U.destroy(); } };
}
