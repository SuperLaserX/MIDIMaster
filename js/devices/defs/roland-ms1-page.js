// The Samples page of the MS-1: its memory (a bulk dump) or a memory card (an image), the pads and sequences in it, WAV and MIDI files
// out and in, and the bulk dump to and from the unit (roland-ms1-files.js, roland-ms1-data.js).
import { h, clear, toast, downloadBlob, pickFiles, shortNote, safeFileName, confirmDialog, formDialog } from '../../core/ui/dom.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { PICK, khz } from '../../core/sample/keep.js';
import { play, stop } from '../../core/sample/player.js';
import { startTransfer } from '../generic/dumpjob.js';
import * as D from './roland-ms1-data.js';
import * as F from './roland-ms1-files.js';
import { decode, encode } from './roland-ms1-wave.js';

const states = new WeakMap(), nobody = {};
/** What the pages know of one unit: { remote, pad, hold, recording, open, sent }. Both g and its ctx lead to it. */
export const stateOf = (x) => { const key = x?.loadedKeys ?? x?.loaded ?? x ?? nobody; if (!states.has(key)) states.set(key, { remote: false, open: null }); return states.get(key); };
/** The memory open on the page (not one of a card), or null. */
export const memoryOfPage = (x) => { const o = stateOf(x).open; return o?.img.kind === 'memory' ? o.img.memory : null; };

const LIMIT = 256 * 1024 * 1024, count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`, bare = (t) => t.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
const PART = ['settings', 'samples 1 of 6', 'samples 2 of 6', 'samples 3 of 6', 'samples 4 of 6', 'samples 5 of 6', 'samples 6 of 6'], ERASE = 12000, WRITE = 4000, WIRE = 3125, GAP = 50; // ms (GAP: what the unit itself leaves after each message)
const tone = (n, period, fall) => Int16Array.from({ length: n }, (_, i) => Math.round(14000 * Math.exp(-i / fall) * Math.sin((2 * Math.PI * i) / period)));
function demoImage() {
  const m = D.emptyMemory(), p = D.memoryPart(m); D.addSound(p, 0, encode([tone(14400, 400, 5000)])); D.addSound(p, 1, encode([tone(9600, 110, 4000), tone(9600, 82, 4000)]), { stereo: true }); D.addSound(p, 3, encode([tone(16000, 200, 1e9)]), { loop: { start: 3200, end: 16000 } });
  D.putSequence(m, 0, [0, 1, 2, 3].flatMap((i) => [{ time: 125 * i, pad: i % 2, velocity: 100 }, { time: 125 * i + 60, pad: i % 2, velocity: 0 }])); return F.memoryImage(m, 'Demo memory');
}

/** What the unit sends after "Bulk Dump?" and YES. */
export async function receive(g) {
  return startTransfer(g, { title: 'Bulk dump', text: 'On the unit press UTILITY, then the right arrow until Bulk Dump? shows, then REC. Press REC again each time it shows "Pause. next=YES".', direction: 'read', stopped: 'Stopped. Nothing was kept.', done: () => null, run: async (io) => {
    const memory = new Uint8Array(D.MEMORY).fill(255); let next = 0;
    while (next < D.MEMORY) {
      const b = await io.waitFor((d) => !!D.bulkOf(d), next ? 180000 : 300000); if (!b) throw new Error(next ? `The bulk dump stopped at ${Math.floor((100 * next) / D.MEMORY)} %. Start it again on the unit.` : 'No bulk dump came from the unit.');
      const m = D.bulkOf(b); if (m.at === 0) next = 0; if (m.at !== next) throw new Error('A part of the bulk dump is missing. Start it again on the unit.'); memory.set(m.bytes, m.at); next = m.at + m.bytes.length; io.tally(b.length); io.progress(next, D.MEMORY, D.PIECES.some(([from]) => from === next) ? 'press REC on the unit' : '');
    } if (!D.isMemory(memory)) throw new Error('This is not the memory of an MS-1.'); return memory;
  } });
}
/** The memory to the unit, which must show "Bulk Receive": it writes each part to its flash while nothing is sent. true when all went. */
export async function transmit(g, memory) {
  return startTransfer(g, { title: 'Bulk dump to the unit', text: 'The unit must show "Bulk Receive". Do not switch it off.', direction: 'send', stopped: 'Stopped. The memory of the unit is not complete now. Send again.', done: (t) => `All of the memory was sent (${t}). The unit must show "Completed".`, run: async (io) => {
    let done = 0; for (const [k, p] of D.PIECES.entries()) {
      let at = performance.now(); for (const m of D.pieceMessages(memory, p)) { io.send(m, at); done += m.length; at += g.demo ? 0 : (m.length / WIRE) * 1000 + GAP; io.progress(done, 498170, PART[k]); if (at - performance.now() > 250) await io.until(at - 200); }
      if (!g.demo) { io.progress(done, 498170, 'the unit writes'); await io.until(at + (p[3] ? ERASE : WRITE)); }
    } return true;
  } });
}

function view(root, g) {
  const st = stateOf(g), content = h('div.col'), buttons = h('div.row'), now = () => st.open; let busy = false, seconds = {};
  const run = (what, f) => async () => { if (busy) return; busy = true; draw(); try { await f(); } catch (e) { toast(`${what}: ${e.message}`, 'bad', 12000); } finally { busy = false; draw(); } };
  const many = async (pick, multiple = true) => { const l = []; for (const f of await pickFiles(pick, multiple)) { if (f.size > LIMIT) throw new Error(`${f.name} is larger than 256 MB.`); l.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); } return l; };
  const opened = (img, more = {}) => { st.open = { img, part: img.parts.find((p) => D.padsOf(p.part).some(Boolean))?.key ?? img.parts[0].key, ...more }; seconds = {}; if (img.kind === 'memory') g.setObjectData?.('settings', img.memory.slice(0, 0x350)); };
  /** The page Memory settings changes a copy: what it holds goes into the memory first. */
  const merge = () => { const m = memoryOfPage(g), d = g.objectData?.settings; if (m && d?.length === 0x350) for (const [a, b] of [[0x10, 0x1c], [0xa0, 0xd0], [0x2d0, 0x350]]) m.set(d.subarray(a, b), a); };
  const back = () => { const m = memoryOfPage(g); if (m) g.setObjectData?.('settings', m.slice(0, 0x350)); };
  const part = () => { const x = now(); return x && (x.img.parts.find((p) => p.key === x.part) ?? x.img.parts[0]); };
  const button = (label, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: !!off || busy, onclick: f }, label);

  const fromUnit = run('Get from unit', async () => { if (g.demo) throw new Error('The demo has no unit that sends a bulk dump.'); if (st.remote) throw new Error('The unit is in remote mode. Switch it off and on first.'); const m = await receive(g); if (m) { opened(F.memoryImage(m, 'MS-1 memory')); st.copy = true; toast('The memory of the unit is open here. Save it as a file to keep it.', 'good', 8000); } });
  const toUnit = run('Send to unit', async () => {
    merge(); const m = memoryOfPage(g); if (st.remote && !g.demo) throw new Error('The unit is in remote mode. Switch it off and on first.');
    if (!(await confirmDialog('Send to unit', `This replaces all samples, settings and sequences in the internal memory of the unit.${st.copy ? '' : ' No bulk dump was read from it, so the editor has no copy of them.'} Select Bulk Receive on the unit now: it shows "Bulk Receive". It takes about 7 minutes, and the unit must stay on.`, 'Replace the memory'))) return; await transmit(g, m);
  });
  const openFile = run('Open file', async () => { const [f] = await many('.syx,.mid,.bin,.img,.ima,.raw,.dsk', false); if (f) opened(F.openImage(f.bytes, bare(f.name))); });
  const saveFile = run('Save file', async () => { merge(); const { img } = now(); if (img.kind === 'card') downloadBlob(F.bytesOf(img), `${safeFileName(img.name)}.img`); else { const l = D.bulkMessages(img.memory), o = new Uint8Array(l.reduce((n, m) => n + m.length, 0)); let p = 0; for (const m of l) { o.set(m, p); p += m.length; } downloadBlob(o, `${safeFileName(img.name)}.syx`); } toast('Saved as a new file. The file that was opened is not changed.', 'good'); });
  const saveWav = run('Save as WAV', async () => { merge(); const { img } = now(), files = await F.toFiles(img); downloadBlob(zipBytes(files), `${safeFileName(img.name)}-samples.zip`, 'application/zip'); toast(`Saved ${count(files.length - 1, 'sample')} as WAV in one ZIP file. Keep ${F.SIDECAR} with the WAV files: it makes the same ${img.kind === 'card' ? 'card' : 'memory'} again.`, 'good', 9000); });
  const addWav = run('Open WAV files', async () => {
    const picked = await many(PICK); if (!picked.length) return; const r = await F.fromFiles(picked);
    if (r.img) { opened(r.img, { changed: r.changed, ignored: r.ignored }); toast(r.changed.length ? `Made "${r.img.name}" with ${count(r.changed.length, 'changed sound')}. Save the file or send it to the unit.` : `Made "${r.img.name}". It is the same as before.`, 'good', 8000); return; }
    if (!now()) opened(F.memoryImage(D.emptyMemory(), 'New memory')); else merge(); const made = await F.addFiles(now().img, part(), r.audio); back(); Object.assign(now(), { made, changed: null, ignored: r.ignored, own: false }); toast(`${count(made.length, 'sample')} added to empty pads.`, 'good');
  });
  const fresh = run('New memory', async () => { const f = await formDialog('New memory', [{ key: 'grade', label: 'Grade', type: 'select', value: '2', options: D.GRADES.map((t, i) => ({ value: String(i), label: `${t}, ${khz(D.rateOf(i, 0x40))}` })) }], 'Make', 'The grade is the rate of all samples in the memory.'); if (!f) return; const m = D.emptyMemory(); m[0x13] = Number(f.grade); opened(F.memoryImage(m, 'New memory')); });

  // ------------------------------------------------ the pads of one part
  const edit = (i, v) => { D.putPad(part().part, i, v); now().own = false; draw(); }, choice = (l, v, f, label) => h('select', { 'aria-label': label, onchange: (e) => f(Number(e.target.value)) }, l.map((t, i) => h('option', { value: String(i), selected: i === v }, t)));
  const number = (v, step, max, f, label) => h('input', { type: 'number', 'aria-label': label, value: String(v), min: '0', max: String(max), step: String(step), style: 'width:7.5em', onchange: (e) => { const n = Number(e.target.value); if (Number.isFinite(n)) f(n); else draw(); } });
  const listen = async (pad) => { const p = part(), rate = F.rateOf(now().img, p), c = decode(p.part.read(p.part.list()[pad.sample]), pad.stereo).map((x) => Float32Array.from(x, (v) => v / 32768)); try { await play({ channels: c, rate }, { from: pad.start, to: pad.end }); } catch (e) { toast(e.message, 'bad'); } };
  const oneWav = (pad) => { const p = part(); downloadBlob(F.wavOfPad(p.part, pad, F.rateOf(now().img, p)), `${safeFileName(`${now().img.name} ${pad.name}`)}.wav`, 'audio/wav'); };
  const replace = (i, pad) => run('Import WAV', async () => {
    const [f] = await many('.wav,.wave,.aif,.aiff,.aifc', false); if (!f) return; merge(); const p = part(), v = await F.toSound(f.bytes, F.rateOf(now().img, p), pad ? pad.stereo : null); if (!v) return; now().own = false;
    if (!pad) D.addSound(p.part, i, v.bytes, v); else { D.replaceSound(p.part, pad.sample, v.bytes); for (const x of D.padsOf(p.part)) if (x?.sample === pad.sample) D.putPad(p.part, x.i, { start: 0, loopAt: v.loop?.start ?? 0, end: v.loop?.end ?? v.length, loop: v.loop ? 2 : 0 }); }
    back(); toast(`${D.PADS[p.part.first + i]}: ${f.name}${v.text ? `, ${v.text}` : ''}.`, 'good', 7000);
  });
  const empty = (i) => run('Clear pad', async () => { const name = D.PADS[part().part.first + i]; if (!(await confirmDialog(`Empty pad ${name}`, 'This removes the sample from the file open here. The unit does not change until the file is sent.', 'Clear'))) return; D.clearPad(part().part, i); now().own = false; });
  function row(p, i, pad) {
    const name = D.PADS[p.part.first + i], rate = F.rateOf(now().img, p); if (!pad) return h('tr', h('td', name), h('td.muted', { colspan: 8 }, 'Empty'), h('td', button('Import', `Put a WAV file on pad ${name}`, replace(i, null))));
    return h('tr', h('td', name), h('td', `${(pad.length / rate).toFixed(2)} s${pad.stereo ? ', stereo' : ''}`), h('td', number(pad.volume, 1, 127, (v) => edit(i, { volume: Math.round(v) }), `Volume of ${name}`)), h('td', choice(D.TRIGGERS, pad.trigger, (v) => edit(i, { trigger: v }), `Gate/Trig of ${name}`)), h('td', choice(D.LOOPS, pad.loop, (v) => edit(i, { loop: v }), `Loop of ${name}`)),
      h('td', number(pad.start, 16, pad.length, (v) => edit(i, { start: v }), `Start point of ${name}`)), h('td', number(pad.loopAt, 16, pad.length, (v) => edit(i, { loopAt: v }), `Loop point of ${name}`)), h('td', number(pad.end, 16, pad.length, (v) => edit(i, { end: v }), `End point of ${name}`)), h('td', button('Listen', `Play pad ${name} on this computer`, () => listen(pad))),
      h('td', h('div.row', button('WAV', `Save pad ${name} as a WAV file`, () => oneWav(pad)), button('Import', `Another sound for pad ${name}`, replace(i, pad)), button('Clear', `Remove the sample of pad ${name}`, empty(i)))));
  }
  // ------------------------------------------------ sequences
  const stepOf = (seq) => (seconds[seq.n] ? (seconds[seq.n] * 1000) / Math.max(1, seq.ticks) : F.STEP);
  const seqRow = (p, n, all) => {
    const s = all.find((x) => x.n === n), importMidi = run('Import MIDI file', async () => { const [f] = await many('.mid,.midi', false); if (!f) return; merge(); const r = F.sequenceFrom(p.memory, f.bytes, F.STEP); D.putSequence(p.memory, n, r.events); now().own = false; back(); toast(`${f.name}: ${count(r.events.filter((e) => e.velocity).length, 'note')}${r.left ? `. ${count(r.left, 'note')} without a pad left out` : ''}.`, 'good', 7000); });
    const seqName = String.fromCharCode(...p.memory.subarray(0xb0 + 8 * n, 0xb8 + 8 * n)).trimEnd() || `Seq. ${n + 1}`;
    return h('tr', h('td', String(n + 1)), h('td', seqName), h('td', s ? count(s.events.filter((e) => e.velocity).length, 'note') : 'Empty'), h('td', s ? h('input', { type: 'number', min: '0.1', step: '0.1', style: 'width:6em', 'aria-label': `Length of sequence ${n + 1} in seconds`, title: 'Play the sequence on the unit and type how long it lasts', value: ((s.ticks * stepOf(s)) / 1000).toFixed(1), onchange: (e) => { const v = Number(e.target.value); if (v > 0) seconds[n] = v; draw(); } }) : '-'),
      h('td', h('div.row', button('MIDI file', 'Save the sequence as a MIDI file', () => downloadBlob(F.sequenceFile(p.memory, s, stepOf(s)), `${safeFileName(`${now().img.name} ${seqName}`)}.mid`, 'audio/midi'), !s), button('Import', 'Another sequence from a MIDI file. Its notes play the pads as MIDI notes do', importMidi), button('Clear', 'Remove the sequence from the file open here', run('Clear sequence', async () => { merge(); D.putSequence(p.memory, n, null); now().own = false; }), !s))));
  };

  const list = (title, items) => h('details', { open: items.length < 9 }, h('summary', title), h('ul', items.map((t) => h('li', t))));
  function draw() {
    const x = now(), img = x?.img, card = img?.kind === 'card', filled = img?.parts.some((p) => D.padsOf(p.part).some(Boolean));
    clear(buttons).append(
      button('Get from unit', 'Waits for the bulk dump, which is started on the unit', fromUnit), button('Open file', 'A bulk dump (.syx) or the image of a memory card', openFile), button('New memory', 'An empty memory for WAV files', fresh), button('Open WAV files', `The ZIP file of "Save as WAV" makes its memory or card again. Other WAV files go to the empty pads`, addWav),
      button('Save as WAV', 'One WAV file for each sample, in a ZIP file', saveWav, !filled || x?.own), button('Save file', card ? 'The image of the card' : 'The memory as a bulk dump (.syx)', saveFile, !x || x.own), button('Send to unit', card ? 'Only an internal memory goes over MIDI' : 'Replaces the internal memory of the unit', toUnit, !x || card));
    clear(content); if (!x) { content.append(h('p.muted', 'No memory or card is open.')); return; }
    const p = part(), pads = D.padsOf(p.part), rate = F.rateOf(img, p), used = pads.filter(Boolean).length;
    content.append(h('div.card-title', h('h2', img.name), img.parts.length > 1 ? h('select', { 'aria-label': 'Part of the card', onchange: (e) => { x.part = e.target.value; draw(); } }, img.parts.map((q) => h('option', { value: q.key, selected: q.key === p.key }, q.label))) : null),
      h('div', `${p.label}: ${count(used, 'pad')} in use, ${khz(rate)}, ${Math.floor(p.part.free / 1024).toLocaleString('en')} KB free.`));
    if (p.part.kind === 'card') content.append(h('div.row', h('span', 'Played at'), choice(D.GRADES, img.rate.grade, (v) => { img.rate.grade = v; draw(); }, 'Grade'), h('select', { 'aria-label': 'Pitch', onchange: (e) => { img.rate.pitch = Number(e.target.value); draw(); } }, D.range(31, (i) => D.PITCH[0] + i).map((v) => h('option', { value: String(v), selected: v === img.rate.pitch }, D.pitchText(v)))), shortNote('The card does not say at which grade its samples were made. The unit plays them at the grade and pitch set in it.')));
    const names = card ? (p.part.kind === 'card' ? ['Bank C', 'Bank D', 'Bank E'] : ['Bank A', 'Bank B', 'Seq. 1', 'Seq. 2', 'Seq. 3', 'Seq. 4']) : [];
    if (names.length) content.append(h('div.row', names.map((t, k) => h('label', `${t} `, h('input', { type: 'text', maxlength: 8, style: 'width:8em', value: D.nameAt(p.part, k), onchange: (e) => { D.putNameAt(p.part, k, e.target.value); draw(); } })))));
    if (x.changed?.length) content.append(list(`Changed: ${count(x.changed.length, 'sound')}`, x.changed)); if (x.made?.length) content.append(list(`New: ${count(x.made.length, 'sample')}`, x.made)); if (x.ignored?.length) content.append(h('div.small.muted', `Not used: ${x.ignored.slice(0, 6).join(', ')}${x.ignored.length > 6 ? ' ...' : ''}.`));
    content.append(h('div.table-wrap', h('table.table', h('thead', h('tr', ...['Pad', 'Length', 'SampVolume', 'Gate/Trig', 'Loop', 'StartP', 'Loop P', 'End P', '', ''].map((t) => h('th', t)))), h('tbody', pads.map((pad, i) => row(p, i, pad))))));
    if (p.memory) { const all = D.sequencesOf(p.memory); content.append(h('div.table-wrap', h('table.table', h('thead', h('tr', ...['Seq', 'Name', 'Notes', 'Seconds', ''].map((t) => h('th', t)))), h('tbody', D.range(4, (n) => seqRow(p, n, all)))))); }
  }
  root.append(
    h('div.card.col', h('div.card-title', h('h2', 'Memory and cards')), buttons,
      shortNote('The unit sends and takes its whole internal memory as a bulk dump. It must not be in remote mode. That takes about 6 minutes; Send to unit takes about 7, with pauses while the unit writes.'),
      shortNote(`Edit the WAV files in any sample editor and keep their names. Unchanged files make the same memory or card again, byte for byte. All other settings stay as they are, in ${F.SIDECAR}.`),
      shortNote('The card image is a raw copy of a PC card (ATA) that the unit formatted. A program for raw images reads and writes the card in a computer. Both orders of its bytes are taken, and kept.')),
    h('div.card.col', content));
  merge(); draw(); if (g.demo && !now()) { opened(demoImage(), { own: true }); draw(); }
  return () => stop();
}
export const samplesPage = { key: 'ms1samples', label: 'Samples', icon: '⇪', view };
