// The Patch file page of the MV-8000 and MV-8800: a patch file (.MV0) with its samples, as WAV files and back. It works with files
// on the computer: nothing here goes over MIDI or to a drive (roland-mv8000-file.js, docs/devices/roland-mv-8000.md).
import { h, clear, toast, downloadBlob, pickFiles, shortNote, safeFileName, formDialog } from '../../core/ui/dom.js';
import { writeWav } from '../../core/wav.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { openFiles, readSound } from '../../core/sample/keep.js';
import { CATEGORIES, noteText } from './roland-mv8000-data.js';
import { init, nameOf, NAME, NAME_CHARS, PARTIALS, LAYERS, FIRST_KEY, KEYS, samplesOf, useSample, keyPartial, setKeyPartial, partialName, setPartialName, setPartial, setLayer, layer, keysOf, place } from './roland-mv8000-patch.js';
import { readFile, writeFile, pcmOf, makeSample, replaceSound, missing, RATE, MAX_NUMBER } from './roland-mv8000-file.js';
import { demoFile } from './roland-mv8000-demo.js';

const SOUNDS = '.wav,.wave,.aif,.aiff,.aifc,.zip', OWN = /(?:^|[\\/])S(\d{4})\b/i, count = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`, LOOPS = [0, 2];

/** What is open: { name, part, samples, changed, own (the demo's) }. */
export const newFile = (more) => ({ name: 'New patch', part: 0, samples: [], changed: false, ...more });
export const freeNumber = (samples) => { const used = new Set(samples.map((s) => s.number)); let n = 1; while (used.has(n)) n++; if (n > MAX_NUMBER) throw new Error('The file has no free sample number.'); return n; };
const empty = (d, n) => !keysOf(d, n).length && Array.from({ length: LAYERS }, (_, l) => layer(d, n, l, 'smp')).every((s) => !s);

/** Puts new samples on partials without a sound. how: 'keys' (one key each, from `key` up) or 'all' (every key; the first sample only). -> how many found a place */
export function placeSamples(d, list, how, key = 36) {
  let n = 0, at = key, done = 0;
  for (const s of how === 'all' ? list.slice(0, 1) : list) {
    while (n < PARTIALS && !empty(d, n)) n++; while (how === 'keys' && at < FIRST_KEY + KEYS && keyPartial(d, at) >= 0) at++;
    if (n >= PARTIALS || (how === 'keys' && at >= FIRST_KEY + KEYS)) break;
    setPartialName(d, n, s.name || `Sample ${s.number}`); useSample(d, n, 0, s.number, s);
    if (how === 'all') { setLayer(d, n, 0, 'kf', 8); setLayer(d, n, 0, 'mode', s.loop > 0 ? 0 : 1); for (let k = FIRST_KEY; k < FIRST_KEY + KEYS; k++) setKeyPartial(d, k, n); } else { setPartial(d, n, 'oneShot', 1); setKeyPartial(d, at, n); }
    done++;
  }
  return done;
}
/** A sample as a WAV file. The loop goes with it where the patch plays one. */
export function wavOf(s, d) {
  const l = (samplesOf(d).get(s.number) ?? []).map((u) => layer(d, u.partial, u.layer, 'mode')).find((m) => LOOPS.includes(m));
  return new Uint8Array(writeWav(s.channels(), RATE, l !== undefined && s.end - 1 > s.loop ? { start: s.loop, end: s.end - 1, alternate: l === 2 } : null));
}
export const wavName = (s) => `S${String(s.number).padStart(4, '0')} ${(s.name || 'Sample').replace(/[^\w !#$%&'()+,=@^`{}~-]/g, '_')}.wav`;

export function filePage(unit, S) {
  function view(root, g) {
    const buttons = h('div.row'), content = h('div.col'), status = h('div.small.muted'); let busy = false;
    const patch = () => g.objectData?.patch ?? init(), setPatch = (d) => g.setObjectData('patch', d);
    const run = (what, f) => async (...a) => { if (busy) return; busy = true; draw(); try { await f(...a); } catch (e) { toast(`${what}: ${e.message}`, 'bad', 12000); } finally { busy = false; status.textContent = ''; draw(); } };
    const button = (label, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: off || busy, onclick: f }, label);
    const touched = () => { S.file.changed = true; };

    const openIt = run('Open patch file', async () => { const [f] = await pickFiles('.mv0', false) ?? []; if (!f) return; const x = readFile(new Uint8Array(await f.arrayBuffer())); S.file = newFile({ name: f.name.replace(/\.[^.]+$/, ''), part: x.part, samples: x.samples }); S.shown.partial = keyPartialFirst(x.patch); setPatch(x.patch); });
    const fresh = run('New patch', async () => { S.file = newFile(); S.shown.partial = 0; setPatch(init()); });
    const saveIt = run('Save patch file', async () => {
      const d = patch(), lost = missing(d, S.file.samples); downloadBlob(writeFile({ patch: d, part: S.file.part, samples: S.file.samples }), `${safeFileName(S.file.name)}.MV0`); S.file.changed = false;
      if (lost.length) toast(`The patch uses ${count(lost.length, 'sample')} that the file does not have: ${lost.slice(0, 6).join(', ')}. The ${unit} sets them to None.`, 'warn', 12000);
    });
    const saveAll = run('Save samples as WAV', async () => { const d = patch(); downloadBlob(zipBytes(S.file.samples.map((s) => ({ name: wavName(s), bytes: wavOf(s, d) }))), `${safeFileName(S.file.name)}-samples.zip`, 'application/zip'); });
    const readAll = async (many) => { const l = []; for (const f of await pickFiles(SOUNDS, many) ?? []) l.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); return l.length ? (await openFiles(l, () => null)).audio : []; };
    const loadAll = run('Load WAV files', async () => {
      const audio = await readAll(true); if (!audio.length) return; const d = Uint8Array.from(patch()), added = []; let changed = 0, same = 0, placed = 0;
      for (const [i, f] of audio.entries()) {
        status.textContent = `File ${i + 1} of ${audio.length}`; await new Promise((r) => setTimeout(r)); const x = await pcmOf(await readSound(f.bytes)), m = OWN.exec(f.name), old = m && S.file.samples.find((s) => s.number === Number(m[1]));
        if (old) { if (replaceSound(old, x)) { changed++; follow(d, old); } else same++; continue; }
        const s = makeSample(freeNumber(S.file.samples), f.name.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '').replace(/^S\d{4} /i, ''), x); S.file.samples.push(s); added.push(s);
      }
      if (changed || added.length) touched();
      if (added.length) {
        const keys = Array.from({ length: KEYS }, (_, i) => ({ value: String(FIRST_KEY + i), label: noteText(FIRST_KEY + i) }));
        const r = await formDialog('New samples', [{ key: 'how', label: 'Put them', type: 'select', value: 'keys', options: [{ value: 'keys', label: 'On one key each (drums)' }, ...(added.length === 1 ? [{ value: 'all', label: 'On all keys' }] : []), { value: 'no', label: 'In the file only' }] }, { key: 'key', label: 'First key', type: 'select', value: '36', options: keys }], 'Put', 'Each sample gets a free partial. Keys that have a partial stay as they are.');
        if (r && r.how !== 'no') placed = placeSamples(d, added, r.how, Number(r.key));
      }
      if (placed || changed) setPatch(d);
      toast(`${count(added.length, 'new sample')}, ${changed} changed, ${same} the same.${added.length > placed && placed ? ` ${added.length - placed} found no free partial or key.` : ''}`, 'good', 7000);
    });
    /** The unit plays the points of the partial, not those of the sample: new sound takes its own points. */
    const follow = (d, s) => { for (const u of samplesOf(d).get(s.number) ?? []) { const on = layer(d, u.partial, u.layer, 'on'); useSample(d, u.partial, u.layer, s.number, s); setLayer(d, u.partial, u.layer, 'on', on); } };
    const loadOne = run('Load WAV', async (s) => { const [f] = await readAll(false); if (!f) return; if (replaceSound(s, await pcmOf(await readSound(f.bytes)))) { touched(); const d = Uint8Array.from(patch()); follow(d, s); setPatch(d); } });
    const saveOne = (s) => downloadBlob(wavOf(s, patch()), wavName(s), 'audio/wav');
    const remove = run('Remove', async (s) => { S.file.samples = S.file.samples.filter((x) => x !== s); touched(); const d = Uint8Array.from(patch()), l = samplesOf(d).get(s.number) ?? []; for (const u of l) useSample(d, u.partial, u.layer, 0, null); if (l.length) setPatch(d); });
    const set = (s, k, v) => { s[k] = v; touched(); draw(); };

    function draw() {
      const f = S.file, own = f.own ? 'Not in the demo: the demo patch is made up' : null;
      clear(buttons).append(button('Open patch file', 'A patch file of the unit, .MV0', openIt), button('New patch', 'An empty patch', fresh), button('Load WAV files', 'New samples. Files with a number in their name, such as S0003, replace that sample', loadAll),
        button('Save samples as WAV', own ?? 'One WAV file for each sample, in a ZIP file', saveAll, !!own || !f.samples.length), button('Save patch file', own ?? 'A new .MV0 file with the patch and its samples', saveIt, !!own));
      const d = patch(), used = samplesOf(d), num = (s, k, label, title, min, max, step) => h('input', { type: 'number', min: String(min), max: String(max), step: String(step), value: String(s[k]), 'aria-label': label, title, disabled: busy, style: { width: '76px' }, onchange: (ev) => set(s, k, Math.max(min, Math.min(max, Number(ev.target.value) || 0))) });
      const pick = (s, k, label, title, options) => h('select', { 'aria-label': label, title, disabled: busy, onchange: (ev) => set(s, k, Number(ev.target.value)) }, options.map(([v, t]) => h('option', { value: String(v), selected: v === s[k] }, t)));
      const notes = Array.from({ length: 128 }, (_, v) => [v, noteText(v)]);
      const lost = missing(d, f.samples);
      const row = (s) => {
        const u = [...new Set((used.get(s.number) ?? []).map((x) => x.partial))];
        return h('tr', h('td', String(s.number)), h('td', h('input', { type: 'text', maxlength: String(NAME), size: '13', value: s.name, 'aria-label': 'Sample name', title: `Up to ${NAME} characters`, disabled: busy, onchange: (ev) => set(s, 'name', [...ev.target.value].filter((c) => NAME_CHARS.includes(c)).join('')) })),
          h('td', { style: { whiteSpace: 'nowrap' } }, `${(s.frames / RATE).toFixed(2)} s`), h('td', s.stereo ? 'stereo' : 'mono'), h('td', pick(s, 'key', 'Original key', 'The key that plays the sample at its own pitch', notes)), h('td', pick(s, 'category', 'Category', 'The kind of sound', CATEGORIES.map((t, i) => [i, t]))),
          h('td', num(s, 'bpm', 'BPM', 'The tempo of the sample', 0, 655.35, 0.01)), h('td', u.length ? `${place(u[0])} ${partialName(d, u[0])}${u.length > 1 ? ` and ${u.length - 1} more` : ''}` : 'Not used'),
          h('td', h('div.row', { style: { flexWrap: 'nowrap' } }, h('button.btn.small', { type: 'button', title: 'Put the sound of a WAV or AIFF file in this sample', disabled: busy, onclick: () => loadOne(s) }, 'Load WAV'), h('button.btn.small', { type: 'button', title: 'Save this sample as a WAV file', disabled: busy, onclick: () => saveOne(s) }, 'Save WAV'), h('button.btn.small', { type: 'button', title: 'Take this sample out of the file and out of the patch', disabled: busy, onclick: () => remove(s) }, 'Remove'))));
      };
      clear(content).append(h('div', `File "${f.name}": patch "${nameOf(d)}", ${count(f.samples.length, 'sample')}${f.changed && !f.own ? '. Changed, not saved' : ''}.`),
        lost.length ? h('div.notice.warn', `The patch uses ${count(lost.length, 'sample')} that this file does not have. The ${unit} sets them to None.`) : '',
        h('div.card.col', h('div.card-title', h('h2', 'Samples')), f.samples.length ? h('div.table-wrap', h('table.table', h('thead', h('tr', ...['No.', 'Name', 'Length', '', 'Original key', 'Category', 'BPM', 'Partial', ''].map((t) => h('th', t)))), h('tbody', f.samples.map(row)))) : h('p.muted', 'The file has no samples.'),
          shortNote('Samples are 16-bit at 44.1 kHz. The page converts other files. A WAV file that you save here and load again gives the same bytes.')));
    }
    root.append(h('div.card.col', h('div.card-title', h('h2', 'Patch file')), buttons, status,
      shortNote(`The ${unit} keeps a patch with its samples in one file. Edit the patch on the Patch page. This page sends nothing: "Save patch file" makes a new file.`),
      shortNote(`Set the ${unit} to USB mode to copy its files. Its patches are in the folder PATCHES. Then load the file with Load Patch.`)), content);
    if (g.demo && !S.file.samples.length && !S.file.own) { const x = demoFile(); S.file = newFile({ name: 'Demo', samples: x.samples, own: true }); setPatch(x.patch); }
    draw();
  }
  return { key: 'patchfile', label: 'Patch file', icon: '⇪', view };
}
const keyPartialFirst = (d) => { for (let k = 60; k < FIRST_KEY + KEYS; k++) if (keyPartial(d, k) >= 0) return keyPartial(d, k); for (let k = 59; k >= FIRST_KEY; k--) if (keyPartial(d, k) >= 0) return keyPartial(d, k); return 0; };
