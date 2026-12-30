// The Recordings page of the SEQTRAK: its recordings and samples as WAV files, both ways, and whole projects as files.
// docs/devices/yamaha-seqtrak.md, "Whole projects and recordings".
import { h, clear, keepScroll, toast, shortNote, confirmDialog, downloadBlob, pickFiles, formDialog, safeFileName } from '../../core/ui/dom.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { parseWav, parseAiff, writeWav, floatToInt16, resampleLinear } from '../../core/wav.js';
import * as player from '../../core/sample/player.js';
import { icon } from '../../core/ui/icons.js';
import * as C from './yamaha-seqtrak-common.js';
import * as K from './yamaha-seqtrak-contents.js';
import * as G from './yamaha-seqtrak-tracks.js';
import { job, keep, writeChecked, keepCopy } from './yamaha-seqtrak-groove.js';

const UNIT = 'SEQTRAK', RATE = 44100, lists = new WeakMap(), sounds = new WeakMap(), MOST_KEPT = 4e7; // (samples kept to hear again: 80 MB)
const range = (n) => Array.from({ length: n }, (_, i) => i);
const wavOf = (a) => new Uint8Array(writeWav(a.channels, a.rate));
const fileName = (x, i) => `${safeFileName(x.name || `Recording ${i + 1}`)}.wav`;
/** A WAV or AIFF file as a recording: 16 bits, 44.1 kHz, one or two channels; what was changed is said. */
export function audioFrom(name, bytes) {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), a = bytes[0] === 0x46 ? parseAiff(buffer) : parseWav(buffer), said = [];
  if (!a.frames) throw new Error('This file holds no sound.');
  if (a.channels.length > 2) said.push('Only the first two channels are used.');
  if (a.sampleRate !== RATE) said.push(`The file was changed from ${a.sampleRate} Hz to ${RATE} Hz.`);
  return { audio: { name, rate: RATE, channels: a.channels.slice(0, 2).map((c) => floatToInt16(resampleLinear(c, a.sampleRate, RATE))) }, said };
}

// ------------------------------------------------------------------ whole projects: written, and copies put back
const alone = (parts) => { const n = K.headerOf(parts[0].data); return !(n.sounds || n.elements || n.recordings); };
const brings = (parts) => { const n = K.headerOf(parts[0].data); return alone(parts) ? 'It holds the project alone: it uses the sounds and samples that are on the unit.' : `The unit also gets new copies of ${n.sounds} sounds, ${n.elements} elements and ${n.recordings} samples.`; };
const question = (what, slot, parts) => `Write ${what} over the stored project ${slot + 1}? ${brings(parts)} The editor first saves a copy of project ${slot + 1} without its samples in the Branch Library. Stop the unit first.`;
/** Writes a whole project over a stored one: a copy first, then sent, read back and kept. */
async function writeWhole(g, slot, parts, what) {
  const wanted = G.openProject(K.projectPart(parts));
  await job(g, what, async (io) => {
    const was = K.projectPart(await K.readObject(io, K.PROJECT, slot, g.ctx, 'Copy'));
    const need = K.headerOf(parts[0].data).sounds, free = need ? C.USER - await K.usedSounds(io, g.ctx) : 0;
    if (need > free) throw new Error(`The project brings ${need} sounds, and the unit has room for ${free}. Delete sounds on the unit first.`);
    if (was) await keepCopy(g, slot, was, 'a file or a copy was written over it');
    if (alone(parts)) await writeChecked(io, g, slot, K.projectPart(parts));
    else {
      await K.sendObject(io, K.toSlot(parts, slot), g.ctx, `Project ${slot + 1}`);
      const now = K.projectPart(await K.readObject(io, K.PROJECT, slot, g.ctx, 'Check'));
      if (!now || !G.sameContents(G.openProject(now), wanted)) throw new Error('The project read back is not the one that was sent.');
      await K.keepNow(io, g.ctx);
    }
    keep(g, slot, null);
  }, { direction: 'send' });
  toast(`Project ${slot + 1} is written. Open it on the unit.`, 'good', 6000);
}
/** The whole projects in the Branch Library, the newest first: [{ entry, slot }]. */
export async function copiesOf(g) {
  return (await g.host.library.list(g.entry.id)).map((entry) => ({ entry, slot: K.slotOf(entry.bytes) })).filter((x) => x.slot !== null).sort((a, b) => b.entry.created - a.entry.created);
}
const sizeText = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`);
/** "Put back a copy...": the copies in the Branch Library, or the given entry; then the question and the write. */
export async function putBackCopy(g, { entry = null, form = formDialog, confirm = confirmDialog } = {}) {
  const all = entry ? [{ entry, slot: K.slotOf(entry.bytes) }] : await copiesOf(g);
  if (!all.length) { toast('The Branch Library holds no copy of a project. The editor saves one before each change of a stored project.', 'warn', 6000); return false; }
  const places = [{ value: '', label: 'Where it came from' }, ...range(C.PROJECTS).map((i) => ({ value: String(i), label: `Project ${i + 1}` }))];
  const r = await form('Put back a copy', [
    ...(entry ? [] : [{ key: 'copy', label: 'Copy', type: 'select', value: '0', options: all.map((x, i) => ({ value: String(i), label: `${x.entry.name}, ${new Date(x.entry.created).toLocaleString()}, ${sizeText(x.entry.bytes.length)}` })) }]),
    { key: 'to', label: 'Write over', type: 'select', value: '', options: places }], 'Next', entry ? entry.name : 'Copies in the Branch Library, the newest first.');
  if (!r) return false;
  const x = all[Number(r.copy ?? 0)], slot = r.to === '' || r.to === undefined ? x.slot : Number(r.to);
  let parts = K.fromFile(x.entry.bytes); G.openProject(K.projectPart(parts));
  if (!alone(parts)) {
    const n = K.headerOf(parts[0].data), how = await form('Put back a copy', [{ key: 'bring', label: 'Sounds and samples', type: 'select', value: '', options: [{ value: '', label: 'Use those on the unit' }, { value: 'all', label: 'Send them again, as new copies' }] }], 'Next', `The copy holds ${n.sounds} sounds and ${n.recordings} samples too. Send them only if they are not on the unit any more.`);
    if (!how) return false;
    if (!how.bring) parts = K.aloneParts(slot, K.projectPart(parts));
  }
  if (!(await confirm('Put back a copy', question(`"${x.entry.name}" (${new Date(x.entry.created).toLocaleString()})`, slot, parts), 'Write', true))) return false;
  await writeWhole(g, slot, parts, 'Put back a copy');
  return true;
}

export function recordingsPage(root, g) {
  const head = h('div.obj-top', h('h1', 'Recordings')), body = h('div.col'); root.append(head, body);
  let gone = false, working = false, slot = 0;
  const guard = (what, run) => async () => { if (working) return; working = true; try { await run(); } catch (err) { if (!err?.cancelled) g.error?.(err, what); } finally { working = false; if (!gone) render(); } };
  const button = (label, title, onclick, more = {}) => h('button.btn.small', { title, onclick, disabled: !g.connected, ...more }, label);
  // the names come without the contents mode: the unit goes on playing
  const plain = { send: (b) => g.transport.send(Uint8Array.from(b)), waitFor: (match, ms) => new Promise((resolve) => { const end = (v) => { clearTimeout(timer); off?.(); resolve(v); }, timer = setTimeout(() => end(null), ms), off = g.transport.on('sysex', (d) => { if (match(d)) end(Uint8Array.from(d)); }); }) };
  const list = guard('Read the recordings', async () => { const all = await K.readRecordings(plain, g.ctx); player.stop(); lists.set(g, all); sounds.delete(g); });
  // hearing one: its data over the link, kept until the list is read again
  let playing = null;
  const audioOf = async (x, i) => {
    if (!sounds.has(g)) sounds.set(g, new Map());
    const have = sounds.get(g);
    if (!have.has(x.number)) {
      const a = await job(g, `Read ${x.name || `recording ${i + 1}`}`, async (io) => K.toAudio(await K.readObject(io, K.RECORDING, x.number, g.ctx, x.name)));
      const size = (m) => [...m.values()].reduce((n, y) => n + y.channels.reduce((k, c) => k + c.length, 0), 0);
      while (have.size && size(have) > MOST_KEPT) have.delete(have.keys().next().value);
      have.set(x.number, a);
    }
    return have.get(x.number);
  };
  const play = (x, i) => guard('Play a recording', async () => {
    if (playing === x.number) { player.stop(); return; }
    const a = await audioOf(x, i); if (gone) return;
    await player.play({ rate: a.rate, channels: a.channels.map((c) => Float32Array.from(c, (v) => v / 32768)) }, { key: x.number, onEnd: () => { playing = null; if (!gone && !working) render(); } });
    playing = player.playing(x.number) ? x.number : null;
  });
  const save = (x, i) => guard('Save a recording', async () => downloadBlob(wavOf(await audioOf(x, i)), fileName(x, i), 'audio/wav'));
  const saveAll = guard('Save all recordings', async () => {
    const all = lists.get(g), files = await job(g, 'Read all recordings', async (io) => {
      const out = [], used = new Set();
      for (const [i, x] of all.entries()) {
        const bytes = wavOf(K.toAudio(await K.readObject({ ...io, progress: null }, K.RECORDING, x.number, g.ctx))), name = fileName(x, i);
        out.push({ name: used.has(name) ? `${i + 1} ${name}` : name, bytes }); used.add(name); io.progress(i + 1, all.length, x.name || `Recording ${i + 1}`);
      }
      return out;
    });
    downloadBlob(zipBytes(files), `${UNIT} recordings.zip`, 'application/zip'); toast(`${files.length} recordings saved.`, 'good');
  });
  const add = guard('Add a recording', async () => {
    const [f] = await pickFiles('.wav,.aif,.aiff'); if (!f) return;
    const { audio, said } = audioFrom('', new Uint8Array(await f.arrayBuffer()));
    const r = await formDialog('Add to the unit', [{ key: 'name', label: 'Name', type: 'text', value: f.name.replace(/\.[^.]*$/, '').replace(/[^\x20-\x7e]/g, '').slice(0, 40), maxlength: 40 }], 'Add', [`The ${UNIT} gets a new sample. Nothing is replaced.`, ...said].join(' ')); if (!r) return;
    audio.name = r.name.trim() || 'Sample';
    const id = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const { same, now } = await job(g, `Send ${audio.name}`, async (io) => {
      const number = await K.sendObject(io, K.fromAudio(audio, id), g.ctx, audio.name), back = K.toAudio(await K.readObject(io, K.RECORDING, number, g.ctx, audio.name));
      await K.keepNow(io, g.ctx);
      return { same: back.channels.length === audio.channels.length && back.channels.every((c, i) => c.length === audio.channels[i].length && c.every((v, k) => v === audio.channels[i][k])), now: await K.readRecordings(io, g.ctx) };
    }, { direction: 'send' });
    lists.set(g, now); sounds.delete(g);
    if (!same) throw new Error('The recording read back is not the one that was sent.');
    toast(`"${audio.name}" is on the unit. Choose it for a pad on the Sampler page.`, 'good', 6000);
  });
  const saveProject = guard('Save a project', async () => {
    const parts = await job(g, `Read project ${slot + 1}`, (io) => K.readObject(io, K.PROJECT, slot, g.ctx, `Project ${slot + 1}`));
    if (!parts) throw new Error(`Project ${slot + 1} is empty.`);
    downloadBlob(K.toFile(parts, g.ctx), `${UNIT} project ${slot + 1}.syx`);
  });
  const loadProject = guard('Load a project', async () => {
    const [f] = await pickFiles('.syx'); if (!f) return;
    const parts = K.fromFile(new Uint8Array(await f.arrayBuffer())); G.openProject(K.projectPart(parts));
    if (await confirmDialog('Load a project', question('this file', slot, parts), 'Write', true)) await writeWhole(g, slot, parts, 'Load a project');
  });
  const back = guard('Put back a copy', () => putBackCopy(g));
  const off = g.on?.('job', () => { if (!gone && !working) render(); });
  const render = () => keepScroll(body, draw); // (Play, Stop and the end of a recording: the page stays where it is)
  function draw() {
    const at = body.contains?.(document.activeElement) ? document.activeElement.dataset?.key : null;
    clear(body);
    const all = lists.get(g);
    body.append(shortNote('Your recordings and samples as WAV files, and whole projects as files. Stop the unit first.', 'muted'),
      h('div.row', h('h3', 'Recordings and samples'), button(all ? 'Read again' : 'Read', 'Read the list from the unit', list), button('Add a WAV file...', 'Send a WAV or AIFF file as a new sample', add), all?.length ? button('Save all', 'All as WAV files in one ZIP file', saveAll) : null));
    if (all?.length) body.append(h('div.table-wrap', h('table.list', h('thead', h('tr', ['Wave', 'Name', 'Sort', ''].map((t) => h('th', t)))), h('tbody', all.map((x, i) => h('tr', h('td', String(x.number - C.FIRST_SAMPLE)), h('td', x.name || 'No name'), h('td', x.tag || (x.own ? 'Recorded on the unit' : '')), h('td', h('div.row', button(playing === x.number ? [icon('stop'), 'Stop'] : [icon('play'), 'Play'], playing === x.number ? 'Stop' : 'Hear it here. It is read from the unit first, and the unit stops playing', play(x, i), { 'data-key': `play${x.number}` }), button('Save WAV', 'Save as a WAV file', save(x, i))))))))));
    else body.append(h('p.muted', all ? 'None.' : 'Click Read to list what is on the unit.'));
    const pick = h('select', { 'aria-label': 'Project', onchange: (ev) => { slot = Number(ev.target.value); } }, range(C.PROJECTS).map((i) => h('option', { value: i, selected: i === slot }, `Project ${i + 1}`)));
    body.append(h('div.row', h('h3', 'Whole projects'), pick, button('Save file', 'The stored project with its patterns, sounds and samples as one file. With many recordings it takes about a minute', saveProject), button('Load file...', 'Write a saved project over the stored one', loadProject), button('Put back a copy...', 'Choose a copy that the editor saved in the Branch Library', back)));
    if (at) body.querySelector?.(`[data-key="${at}"]`)?.focus({ preventScroll: true });
  }
  render();
  const read = () => { if (!gone && !lists.has(g) && g.connected && !g.job && !working) list(); };
  const offPorts = g.transport?.on?.('connection', () => { read(); if (!gone && !working) render(); });
  read();
  return { destroy() { gone = true; if (playing !== null) player.stop(); off?.(); offPorts?.(); } };
}
