// The Samples page of the K2000, K2500, K2600 and K2661: the unit's samples, WAV files in and out by Sample Dump, each part's root key,
// volume, loop and name, and new keymaps made of samples. Samples in ROM can only be listed: the unit does not send them.

import { h, clear, toast, formDialog, confirmDialog, downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { sdsTransferSeconds, SDS_MAX_SAMPLES } from '../../core/midi/sds.js';
import { parseWav, floatToInt16, mixToMono, writeWav, resampleLinear } from '../../core/wav.js';
import { chooseSub } from '../../core/ui/mainlib.js';
import { Soundblock } from './kurzweil-k2000-soundblock.js';
import { NAME_RULE } from './kurzweil-k2000-protocol.js';
import { cleanName, nameHint } from '../generic/namefield.js';
import { put32be } from '../../core/bits.js';
import { RAM_FROM, freeId } from './kurzweil-k2500-unit.js';
import { putSample, keymapFor, libraryPatches, sampleFile, hasAudio, setRoot, describe } from './kurzweil-k2500-files.js';
import { T, objectForm } from './kurzweil-k2500-model.js';

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const keyName = (k) => `${NOTES[k % 12]} ${Math.floor(k / 12) - 1}`; // as the unit writes them: C 4 is key 60
const KEYS = Array.from({ length: 128 }, (_, k) => ({ value: String(k), label: keyName(k) }));
const time = (s) => (s >= 90 ? `${Math.round(s / 60)} min` : `${Math.max(1, Math.round(s))} s`);
/** The units give a sample without a loop one of a single word, its last. */
const looping = (hd) => hd.looped && hd.loopStart < hd.end;
const RATES = [48000, 44100, 32000, 29400, 22050, 16000];

/**
 * K: the unit's tools (kurzweil-k2500-unit.js); def: the unit's definition. What the K2000 has of its own: put(sds, {id, name, root,
 * loop, replaces, parts: [{pcm, rate}]}, progress): sends a sample; stereo: what a file of two channels becomes; root(block, header,
 * key): the bytes of another root key; patches(objects, refs): Head Library patches; keeps: the memory of a deleted sample is not free at once.
 */
export function samplesPage(root, K, params = {}, { def, put = null, stereo = 'Stereo', rootBytes = null, patches: ownPatches = null, keeps = null } = {}) {
  const { g, client, name: UNIT } = K, st = { items: [], id: params.id ?? null, block: null, inRam: false, picked: new Set(), gone: false }, tidy = (s) => cleanName(s, NAME_RULE);
  const list = h('div.table-wrap', { style: { maxHeight: 'calc(100vh - 290px)' } }), detail = h('div.col.grow', { style: { minWidth: '0' } }), info = h('span.small.muted');
  const filter = h('input', { type: 'text', placeholder: 'Filter', oninput: () => drawList() });
  const keymapBtn = h('button.btn', { title: 'Tick samples in the list first', onclick: () => newKeymap() }, 'New keymap...');
  root.append(h('h1', 'Samples'), h('div.sub', 'WAV files in and out over MIDI. A second of audio at 44.1 kHz takes about 45 seconds.'),
    h('div.row', { style: { marginBottom: '12px' } }, h('button.btn.primary', { onclick: () => upload() }, 'Send WAV...'), keymapBtn, h('button.btn', { onclick: () => toLibrary() }, 'Add to Head Library'), h('span.grow'), info, h('button.btn', { onclick: () => refresh() }, 'Refresh')),
    h('div.row', { style: { alignItems: 'flex-start', flexWrap: 'nowrap', gap: '16px' } }, h('div', { style: { width: '320px', flex: '0 0 320px' } }, h('div.row', { style: { marginBottom: '8px' } }, filter), list), detail));
  const guard = (what, fn) => async (...a) => { try { await fn(...a); } catch (err) { if (K.cancelled) toast('Cancelled', 'warn'); else K.error(err, what); } };
  const ready = () => { if (K.online() && !K.busy) return true; toast(K.busy ? 'A transfer is already running.' : `Connect the ${UNIT} first.`, 'warn'); return false; };

  const refresh = guard('Reading the samples', async (id = st.id) => {
    if (!K.online() || K.busy) return;
    const top = list.scrollTop;
    st.items = await K.list(T.SAMPLE);
    const mem = await K.memory();
    if (st.gone) return;
    info.textContent = mem ? `${mem.sampleFreeK} KB of sample memory free` : '';
    for (const p of [...st.picked]) if (!st.items.some((i) => i.id === p)) st.picked.delete(p);
    drawList(); list.scrollTop = top;
    if (id !== null && st.items.some((i) => i.id === id)) await open(id); else { st.id = null; st.block = null; clear(detail).append(h('div.empty', 'Select a sample.')); }
  });
  function drawList() {
    const f = filter.value.trim().toLowerCase(), top = list.scrollTop, rows = st.items.filter((i) => !f || i.name.toLowerCase().includes(f) || String(i.id).startsWith(f));
    clear(list).append(rows.length ? h('table.list', h('tbody', rows.map((i) => {
      const box = h('input', { type: 'checkbox', checked: st.picked.has(i.id), title: 'For a new keymap or the Head Library', onclick: (e) => e.stopPropagation(), onchange: () => { if (box.checked) st.picked.add(i.id); else st.picked.delete(i.id); } });
      return h(`tr${i.id === st.id ? '.sel' : ''}`, { style: { cursor: 'pointer' }, onclick: () => open(i.id) }, h('td', box), h('td.mono.muted', String(i.id)), h('td', i.name), h('td', h(`span.badge.${i.inRam ? 'ram' : 'rom'}`, i.inRam ? 'RAM' : 'ROM')));
    }))) : h('div.empty', st.items.length ? 'Nothing matches.' : 'No samples.'));
    list.scrollTop = top;
  }
  const read = async (id) => { const o = await client.fetchObject(T.SAMPLE, id); return { block: new Soundblock(o.data, { id, name: o.name }), inRam: o.inRam }; };
  const open = guard('Reading a sample', async (id) => {
    if (K.busy) return;
    st.id = id; drawList();
    const i = st.items.find((x) => x.id === id);
    if (i && !i.inRam) { st.block = null; clear(detail).append(h('div.card', h('h2', `${id} ${i.name}`), h('p.small.muted', 'In ROM: keymaps can use it, but the unit does not send it.'))); return; }
    const x = await read(id);
    if (st.gone || st.id !== id) return;
    st.block = x.block; st.inRam = x.inRam; draw();
  });

  function draw() {
    const b = st.block, name = h('input.pname', { value: b.name, maxlength: NAME_RULE.length, spellcheck: false, title: nameHint(NAME_RULE), onkeydown: (e) => { if (e.key === 'Enter') name.blur(); }, onchange: guard('Rename', async () => { b.name = tidy(name.value); await client.rename(T.SAMPLE, b.id, b.name); st.items = st.items.map((i) => (i.id === b.id ? { ...i, name: b.name } : i)); drawList(); }) });
    clear(detail).append(h('div.card',
      h('div.prog-head', h('span.mono.muted', `#${b.id}`), name, b.stereo ? h('span.badge', 'Stereo') : null, h('span.badge', `${b.headers.length} part${b.headers.length === 1 ? '' : 's'}`)),
      h('div.row',
        h('button.btn', { onclick: () => download(b.stereo ? [0, 1] : [0]) }, b.stereo ? 'Save stereo WAV' : 'Save WAV'), h('button.btn', { onclick: () => upload(b.id) }, 'Replace with WAV...'),
        b.headers.length > 1 ? h('button.btn', { title: 'A sample of its own for each part; this one stays', onclick: split }, 'Split...') : null, h('button.btn.danger', { onclick: del }, 'Delete'))),
    h('div.grid.cols-2', b.headers.map(part)));
  }
  /** One change of a part's bytes. The pointers move when the unit's memory is tidied, so a pointer is read again first. */
  const load = (at, bytes, key) => client.load(T.SAMPLE, st.block.id, at, bytes, { key: `sample:${st.block.id}:${key}` }).catch((err) => K.error(err, 'Sample'));
  function part(hd) {
    const b = st.block, a = hd.offset;
    const key = h('select', { onchange: () => { hd.rootKey = Number(key.value); load(a, rootBytes ? rootBytes(b, hd, hd.rootKey) : setRoot(b.data, a, hd.rootKey), `${a}r`); } }, KEYS.map((k) => h('option', { value: k.value }, k.label)));
    key.value = String(hd.rootKey);
    const vol = h('input', { type: 'number', step: 0.5, min: -64, max: 63.5, value: hd.volAdjust, onchange: () => { const v = Math.max(-64, Math.min(63.5, Number(vol.value) || 0)); vol.value = v; load(a + 2, b.setVolAdjust(hd, v).bytes, `${a}v`); } });
    const loop = h('select', { onchange: () => { hd.looped = loop.value === '1'; load(a + 1, b.setLooped(hd, hd.looped).bytes, `${a}l`); if (hd.looped && hd.loopStart >= hd.end) { from.value = 0; from.dispatchEvent(new Event('change')); } } }, h('option', { value: '1' }, 'On'), h('option', { value: '0' }, 'Off'));
    loop.value = looping(hd) ? '1' : '0';
    const from = h('input', { type: 'number', min: 0, max: hd.frames - 1, value: hd.loopStart - hd.start, onchange: guard('Loop start', async () => {
      const v = Math.max(0, Math.min(hd.frames - 1, Math.round(Number(from.value) || 0))), now = (await read(b.id)).block, x = now.headers[hd.index], bytes = new Uint8Array(4);
      from.value = v; put32be(bytes, 0, x.start + v); hd.loopStart = hd.start + v;
      await client.load(T.SAMPLE, b.id, a + 16, bytes);
    }) });
    const sub = h('input', { type: 'text', value: hd.subName, maxlength: 31, placeholder: '(no name)', onchange: () => client.setSubsampleName(b.id, hd.index, sub.value) });
    return h('div.card', h('div.card-head', h('h2', `Part ${hd.index + 1}${b.stereo ? (hd.index % 2 ? ' (right)' : ' (left)') : ''}`), h('button.btn.small', { onclick: () => download([hd.index]) }, 'Save WAV')),
      h('div.params', ...[['Root key', key], ['Volume (dB)', vol], ['Loop', loop], ['Loop start', from], ['Name', sub]].map(([t, el]) => h('div.pfield', h('div.p-label', t), el))),
      h('div.small.muted', `${hd.rate} Hz, ${hd.frames} samples (${hd.seconds.toFixed(3)} s)`),
      h('details.small', h('summary', 'In sample memory'), h('div.mono', `Start ${hd.start}, alternate start ${hd.altStart}, loop start ${hd.loopStart}, end ${hd.end}`), h('div.mono', `Highest pitch ${hd.maxPitch}ct, flags ${hd.flags.toString(16).toUpperCase().padStart(2, '0')}`)));
  }

  // ------------------------------------------------------------------ WAV files
  /** Reads parts of a sample from the unit: [{samples, sampleRate, loop...}]. */
  const receive = (b, parts) => K.sds(detail, async (sds, progress) => {
    const out = [];
    for (const [n, i] of parts.entries()) {
      if (!hasAudio(b.headers[i])) throw new Error('This part uses audio in ROM, which the unit does not send.');
      out.push(await K.receive(sds, b.id, i, (f) => progress((n + f) / parts.length, `Reading ${b.name}: ${Math.round((n + f) / parts.length * 100)}%`)));
      if (K.cancelled) throw new Error('Cancelled');
    }
    return out;
  });
  const download = guard('Reading a sample', async (parts) => {
    if (!ready()) return;
    const b = st.block, got = await receive(b, parts), n = Math.min(...got.map((r) => r.samples.length)), r0 = got[0];
    downloadBlob(writeWav(got.map((r) => r.samples.subarray(0, n)), r0.sampleRate, r0.loop ? { start: r0.loopStart, end: r0.loopEnd } : null), `${safeFileName(b.name)}_${b.id}${b.headers.length > parts.length ? `_${parts[0] + 1}` : ''}.wav`, 'audio/wav');
  });
  const upload = guard('Sending a sample', async (target) => {
    if (!ready()) return;
    const [file] = await pickFiles('.wav,audio/wav');
    if (!file) return;
    const wav = parseWav(await file.arrayBuffer()), two = wav.channels.length > 1, framesAt = (rate) => Math.round(wav.frames * rate / wav.sampleRate);
    const list0 = await K.list(T.SAMPLE), free = freeId(T.SAMPLE, list0);
    const r = await formDialog(`Send ${file.name}`, [
      { key: 'id', label: 'Sample ID (200-999)', type: 'number', value: target ?? free ?? RAM_FROM, min: RAM_FROM, max: 999 },
      { key: 'name', label: 'Name', value: tidy(file.name.replace(/\.wav$/i, '')), maxlength: NAME_RULE.length },
      { key: 'root', label: 'Root key', type: 'select', value: '60', options: KEYS },
      ...(two ? [{ key: 'chan', label: 'Channels', type: 'select', value: 'both', options: [{ value: 'both', label: stereo }, { value: 'mono', label: 'Mixed to mono' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }] }] : []),
      { key: 'rate', label: 'Sample rate', type: 'select', value: String(wav.sampleRate), options: [...new Set([wav.sampleRate, ...RATES.filter((x) => x < wav.sampleRate)])].map((x) => ({ value: String(x), label: `${x} Hz, about ${time(sdsTransferSeconds(framesAt(x)))}${two ? ' a channel' : ''}` })) },
    ], 'Send');
    if (!r) return;
    const id = Math.round(r.id), rate = Number(r.rate), old = list0.find((i) => i.id === id && i.inRam);
    const chans = !two || r.chan === 'mono' ? [mixToMono(wav.channels)] : r.chan === 'left' ? [wav.channels[0]] : r.chan === 'right' ? [wav.channels[1]] : wav.channels.slice(0, 2);
    const ids = put ? chans.map((_, i) => id + i) : [id], over = list0.filter((i) => ids.includes(i.id) && i.inRam);
    if (!(id >= RAM_FROM && ids.at(-1) <= 999)) { toast('Samples go to IDs 200 to 999.', 'warn'); return; }
    if (over.length && !(await confirmDialog('Replace sample?', `${over.map((i) => `Sample ${i.id} "${i.name}"`).join(' and ')} ${over.length > 1 ? 'are' : 'is'} replaced.`, 'Replace', true))) return;
    const k = rate / wav.sampleRate, end = wav.loop ? Math.round(wav.loop.end * k) + 1 : Infinity; // what comes after a loop never plays
    const pcm = chans.map((c) => floatToInt16(resampleLinear(c, wav.sampleRate, rate))), n = Math.min(end, ...pcm.map((x) => x.length));
    if (n > SDS_MAX_SAMPLES) { toast('The file is too long for one sample.', 'warn'); return; }
    const mem = await K.memory();
    if (mem && n * 2 * pcm.length > (mem.sampleFreeK + (old && !keeps ? 1e6 : 0)) * 1024) { toast(`It needs ${Math.ceil(n * 2 * pcm.length / 1024)} KB; ${mem.sampleFreeK} KB of sample memory are free.`, 'warn', 7000); return; }
    const loop = wav.loop ? { loop: true, loopStart: Math.round(wav.loop.start * k), loopEnd: n - 1 } : null;
    try {
      const say = (progress) => (f) => progress(f, `Sending ${file.name}: ${Math.round(f * 100)}%`);
      if (put) await K.sds(detail, (sds, progress) => put(sds, { id, name: tidy(r.name) || 'Sample', root: Number(r.root), loop, rate, parts: pcm.map((x) => x.subarray(0, n)) }, say(progress)));
      else await K.sds(detail, (sds, progress) => putSample(K, sds, { id, name: tidy(r.name) || 'Sample', root: Number(r.root), loop, replaces: !!old, used: new Set(list0.map((i) => i.id)), ranges: pcm.map((x, i) => ({ lo: i * n, hi: i * n + n - 1, rate, headers: [0] })), pcm: (x) => pcm[x.lo / n].subarray(0, n) }, say(progress)));
      toast(`Sample ${id} is in the unit`, 'good');
    } finally { K.refreshMemory?.(); await refresh(id); }
  });

  // ------------------------------------------------------------------ objects
  const del = guard('Delete', async () => { const b = st.block; if (!ready() || !(await confirmDialog('Delete sample', `Delete sample ${b.id} "${b.name}"? Keymaps that use it go silent.${keeps ? ` ${keeps}` : ''}`, 'Delete', true))) return; await client.deleteObject(T.SAMPLE, b.id); K.refreshMemory?.(); await refresh(null); });
  const split = guard('Split', async () => {
    const b = st.block, r = ready() && await formDialog('Split sample', [{ key: 'first', label: 'First new ID', type: 'number', value: freeId(T.SAMPLE, st.items) ?? RAM_FROM, min: RAM_FROM, max: 999 }], 'Split', `Makes ${b.headers.length} samples, on free IDs from there on.`);
    if (!r) return;
    await client.splitSoundblock(b.id, r.first);
    await refresh(b.id);
  });
  const pickedIds = () => (st.picked.size ? [...st.picked].sort((a, b) => a - b) : st.id !== null ? [st.id] : []);
  const newKeymap = guard('New keymap', async () => {
    if (!ready()) return;
    const ids = pickedIds();
    if (!ids.length) { toast('Tick the samples it should play.', 'warn'); return; }
    const taken = await K.list(T.KEYMAP), names = st.items.filter((i) => ids.includes(i.id));
    const r = await formDialog('New keymap', [
      { key: 'id', label: 'Keymap ID (200-999)', type: 'number', value: freeId(T.KEYMAP, taken) ?? RAM_FROM, min: RAM_FROM, max: 999 }, { key: 'name', label: 'Name', value: tidy(names[0]?.name ?? 'Keymap'), maxlength: NAME_RULE.length },
      { key: 'how', label: 'Layout', type: 'select', value: 'roots', options: [{ value: 'roots', label: 'Each around its root key' }, { value: 'keys', label: 'One a key, at its own pitch' }] }, { key: 'first', label: 'First key (one a key)', type: 'select', value: '36', options: KEYS.slice(12) },
    ], 'Create', `Plays ${names.length === 1 ? names[0].name : `${names.length} samples`}.`);
    if (!r) return;
    const old = taken.find((i) => i.id === r.id && i.inRam);
    if (!(r.id >= RAM_FROM && r.id <= 999)) { toast('Keymaps go to IDs 200 to 999.', 'warn'); return; }
    if (old && !(await confirmDialog('Replace keymap?', `Keymap ${r.id} "${old.name}" is replaced.`, 'Replace', true))) return;
    const made = [];
    for (const i of names) made.push({ id: i.id, root: i.inRam ? (await read(i.id)).block.headers[0].rootKey : 60 });
    await client.writeObject(T.KEYMAP, r.id, tidy(r.name) || 'Keymap', objectForm(T.KEYMAP, keymapFor(def, made, { how: r.how, first: Number(r.first) })));
    toast(`Keymap ${r.id} is in the unit. Programs play it on their Keymap page.`, 'good', 6000);
  });
  const toLibrary = guard('Add to Head Library', async () => {
    if (!ready()) return;
    const ids = pickedIds().filter((id) => st.items.find((i) => i.id === id)?.inRam);
    if (!ids.length) { toast('Tick samples in RAM.', 'warn'); return; }
    const lib = await g.host.shell.mainLibrary(), sub = await chooseSub(lib, 'Add to the Head Library', { name: `${UNIT} samples`, okLabel: 'Add', device: g.entry });
    if (!sub) return;
    const objects = [], files = [], refs = new Map();
    for (const id of ids) {
      const { block: b } = await read(id), parts = b.headers.filter(hasAudio).map((x) => x.index);
      objects.push({ type: T.SAMPLE, id, name: b.name, data: b.data });
      const got = parts.length ? await receive(b, parts) : [];
      refs.set(id, got.map((x, n) => { const hd = b.headers[parts[n]], f = sampleFile(x.samples, { rate: x.sampleRate, name: `${b.name}${parts.length > 1 ? ` ${parts[n] + 1}` : ''}`, soundblock: id, lo: hd.start, source: `${UNIT} sample ${id}`, loop: x.loop ? { start: x.loopStart, end: x.loopEnd } : null }); files.push(f.file); return f.ref; }));
    }
    const patches = ownPatches ? ownPatches(objects, refs) : await libraryPatches(g.entry, def, describe(def, { objects, sampleOffset: 0, size: Infinity }), UNIT, async (it) => refs.get(it.id) ?? []);
    await lib.addPatches(sub, patches, files);
    toast(`Added ${patches.length} sample${patches.length === 1 ? '' : 's'} to the Head Library`, 'good');
  });

  if (K.busy && K.card) { detail.append(K.card); K.whenDone(() => { if (!st.gone) refresh(); }); } else if (K.online()) refresh(); else { list.append(h('div.empty', 'Not connected.')); detail.append(h('div.notice.warn', `Connect the ${UNIT} to see its samples. `, h('button.btn.small', { onclick: () => g.nav('intro') }, 'Connect'))); }
  return { destroy() { st.gone = true; } };
}
