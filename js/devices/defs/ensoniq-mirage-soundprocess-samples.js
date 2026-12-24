// The Wavesamples page of the SoundProcess editor (ensoniq-mirage-soundprocess.js): the 16 wavesamples as sounds, with the shared
// sample tools (core/sample): get one from the Mirage, look at it, cut and shape it, open a WAV or AIFF file, send it.
// A wavesample is 4096 (1-8) or 8192 (9-16) samples of 8 bits. How fast it plays follows the octave of the oscillator that plays it,
// so the page asks for that octave: a sound from a file is brought to the rate that plays it at its own pitch on C4.
// Send (writeSample): the Mirage's own sound is read first and kept (Branch Library, and "Put the backup back" here); then the
// whole wavesample goes in one message and is read back. Data read from the Mirage and not changed here goes back byte for byte.
import { h, clear, toast, dialog, confirmDialog, downloadBlob, pickFiles, shortNote, safeFileName } from '../../core/ui/dom.js';
import { readAudio, wavBytes } from '../../core/sample/file.js';
import * as E from '../../core/sample/edit.js';
import { editState, sampleEditor } from '../../core/sample/editor.js';
import { splitSysex } from '../../core/midi/describe.js';
import { M, sampleSize, sampleRate, bytesToSound, soundToSample, samplesOf, readSample, readLoop, writeSample, keeper, dataMemory } from './ensoniq-mirage-soundprocess.js';

const hx = (v) => v.toString(16).toUpperCase().padStart(2, '0');
const NOTE = 'The 16 sounds of 8 bits: wavesamples 1-8 hold 4096 samples, 9-16 hold 8192. Send first reads the Mirage\'s own sound and keeps it in the Branch Library; then the whole wavesample goes, and is read back. '
  + 'That takes about 8 s for 1-8 and 16 s for 9-16 on a MIDI cable. The sound is in memory until power off: save the sound bank to keep it. '
  + 'How fast a wavesample plays follows the octave of the oscillator that plays it ([69] / [71] on the Patch page): choose that octave here, and a file is brought to the rate that plays it at its own pitch on C4. '
  + 'Outside algorithm 4 the Mirage plays a wavesample up to its loop end (Loops page) or to a 00 sample, whichever comes first.';

/** What the page keeps while the device is open: the wavesample shown, the octave, the fill, and the sounds by number. */
export const stateOf = (g) => (g.spSamples ??= { n: 1, octave: 3, fill: 0, slots: new Map(), loops: new Map() });
/** Device data as a slot: it goes back byte for byte until it is changed here. */
export function deviceSlot(S, n, bytes, name = `Wavesample ${n}`) {
  const snd = bytesToSound(bytes, sampleRate(n, S.octave)), slot = { st: editState(snd, name), origin: { bytes: Uint8Array.from(bytes), channels: snd.channels } };
  S.slots.set(n, slot);
  return slot;
}
export const untouched = (slot, n) => !!slot?.origin && slot.st.sound.channels === slot.origin.channels && slot.origin.bytes.length === sampleSize(n);
/** The bytes Send would write for wavesample n: {bytes, rate, notes}. */
export const bytesFor = async (S, n) => {
  const slot = S.slots.get(n);
  return untouched(slot, n) ? { bytes: slot.origin.bytes, rate: sampleRate(n, S.octave), notes: [] } : soundToSample(slot.st.sound, n, { octave: S.octave, fill: S.fill }, E.resample);
};
/** In a line: what Send will do with the sound shown. */
export function planText(S, n) {
  const slot = S.slots.get(n);
  if (!slot) return '';
  if (untouched(slot, n)) return 'Not changed here: it goes as it is, byte for byte.';
  const snd = slot.st.sound, size = sampleSize(n), rate = sampleRate(n, S.octave), len = Math.max(1, Math.round((snd.channels[0].length * rate) / snd.rate));
  const fit = len > size ? `${len} samples: cut to ${size} (${(size / rate).toFixed(2)} s of ${(len / rate).toFixed(2)} s).` : len < size ? `${len} of ${size} samples: the rest is ${S.fill ? 'silence' : '00, where the Mirage stops'}.` : `${len} samples: it fits.`;
  return `${snd.rate === rate ? '' : `Brought from ${snd.rate} Hz to ${rate} Hz. `}${fit}`;
}

export function wavesamplesPage(root, g) {
  const S = stateOf(g), mem = dataMemory(g);
  let alive = true, ed = null, shown = null;
  const head = h('div'), opts = h('div.row.wrap'), info = h('div.small'), body = h('div.col');
  const cur = () => S.slots.get(S.n) || null;
  const can = () => g.can?.(['sysex', 'reply']) !== false;
  function ready() {
    if (!g.connected) { toast('First select the MIDI output on the Connect page.', 'warn'); return false; }
    const no = g.cannot?.(['sysex', 'reply']);
    if (no) { toast(no, 'warn', 6000); return false; }
    return true;
  }
  async function busy(text, fn) { g.setBusy?.(1, text); try { return await fn(); } catch (err) { g.error?.(err, text); return null; } finally { g.setBusy?.(0); } }
  const loopOf = async (n) => { try { S.loops.set(n, await readLoop(g, n)); } catch { S.loops.delete(n); } };

  // ------------------------------------------------------------------ the device
  async function getIt() {
    if (!ready()) return;
    const n = S.n;
    const bytes = await busy(`Reading wavesample ${n}`, async () => { const d = await readSample(g, n); await loopOf(n); return d; });
    if (!bytes || !alive) return;
    deviceSlot(S, n, bytes);
    toast(`Read wavesample ${n}`, 'good', 2000);
    render();
  }
  async function write(n, made, title, question) {
    if (!(await confirmDialog(title, question, 'Send', true))) return false;
    const ok = await busy(`Sending wavesample ${n}`, async () => { await writeSample(g, n, made.bytes, keeper(g, 'sample', n)); mem.sent.set(`sample${n}`, Uint8Array.from(made.bytes)); await loopOf(n); return true; });
    if (alive) render();
    return !!ok;
  }
  async function sendIt() {
    const n = S.n;
    if (!cur() || !ready()) return;
    let made;
    try { made = await bytesFor(S, n); } catch (err) { g.error?.(err, 'Wavesample'); return; }
    const q = `Write wavesample ${n} of the Mirage? It replaces the sound there. The Mirage's own sound is read first and kept in the Branch Library.${made.notes.length ? ` This sound: ${made.notes.join('; ')}.` : ''} About ${sampleSize(n) === 4096 ? 8 : 16} s.`;
    if (await write(n, made, 'Send the wavesample', q)) toast(`Wavesample ${n} sent, and read back the same`, 'good', 3000);
  }
  async function putBack() {
    const n = S.n, bytes = mem.backup.get(`sample${n}`);
    if (!bytes || !ready()) return;
    if (!(await write(n, { bytes }, 'Put the backup back', `Write the sound the Mirage held in wavesample ${n} before the first send from here back into it?`))) return;
    deviceSlot(S, n, bytes);
    toast(`Wavesample ${n} is as it was`, 'good', 3000);
    render();
  }

  // ------------------------------------------------------------------ files
  async function openIt() {
    const files = await pickFiles('.wav,.wave,.aif,.aiff,.aifc,.syx', false);
    if (!files.length) return;
    const f = files[0], buf = new Uint8Array(await f.arrayBuffer());
    if (/\.syx$/i.test(f.name)) {
      const list = samplesOf(splitSysex(buf));
      if (!list.length) { toast(`${f.name} holds no SoundProcess wavesample`, 'warn', 4000); return; }
      for (const x of list) deviceSlot(S, x.n, x.data);
      if (!list.some((x) => x.n === S.n)) S.n = list[0].n;
      toast(list.length === 1 ? `Opened wavesample ${list[0].n}` : `Opened wavesamples ${list.map((x) => x.n).join(', ')}`, 'good', 3000);
      render();
      return;
    }
    let snd;
    try { snd = readAudio(buf); } catch (err) { toast(`${f.name}: ${err.message}`, 'bad', 6000); return; }
    if (!snd.frames) { toast(`${f.name} holds no sound`, 'warn', 4000); return; }
    S.slots.set(S.n, { st: editState({ rate: snd.rate, bits: snd.bits, float: snd.float, channels: snd.channels }, f.name.replace(/\.[^.]+$/, '')), origin: null });
    render();
  }
  async function saveIt() {
    const n = S.n, slot = cur();
    if (!slot) return;
    const s = h('select', h('option', { value: 'wav' }, 'WAV, 16-bit, as the Mirage plays it'), h('option', { value: 'syx' }, 'SoundProcess wavesample (.syx)'));
    const v = await dialog('Save the wavesample', h('div.col', h('label.field', 'As', s)), [{ label: 'Cancel', value: null }, { label: 'Save', value: () => s.value, primary: true }]);
    if (!v) return;
    try {
      const made = await bytesFor(S, n), base = safeFileName(slot.st.name || `Wavesample ${n}`);
      if (v === 'syx') downloadBlob(Uint8Array.from(M.sampleData(n, made.bytes)), `${base}.syx`);
      else downloadBlob(wavBytes({ channels: bytesToSound(made.bytes, made.rate).channels, rate: made.rate, bits: 16 }), `${base}.wav`, 'audio/wav');
    } catch (err) { toast(err.message, 'bad', 6000); }
  }

  // ------------------------------------------------------------------ the page
  function setOctave(o) {
    S.octave = o;
    // a sound of the Mirage itself keeps its bytes: only the speed it is heard at here follows
    for (const [n, slot] of S.slots) if (untouched(slot, n)) slot.st.sound = { ...slot.st.sound, rate: sampleRate(n, o) };
    shown = null; render();
  }
  function renderInfo() {
    const n = S.n, l = S.loops.get(n), slot = cur();
    const whole = l && l[1] === (sampleSize(n) === 4096 ? 15 : 31) && l[2] === 255;
    clear(info).append(
      slot ? h('div', h('b', 'Send: '), planText(S, n)) : null,
      l ? h('div.muted', `Loop on the Mirage: page ${hx(l[0])} to page ${hx(l[1])}, sample ${hx(l[2])}.${whole ? '' : ' Outside algorithm 4 the sound stops there: the Loops page moves it.'}`) : null);
  }
  function render() {
    if (!alive) return;
    const n = S.n, slot = cur(), off = !can(), backup = mem.backup.has(`sample${n}`);
    clear(head).append(h('div.row.obj-head.wrap', h('h1.grow', 'Wavesamples'),
      h('select', { title: 'The wavesample on the Mirage', 'aria-label': 'Wavesample', onchange: (e) => { S.n = Number(e.target.value); render(); } },
        Array.from({ length: 16 }, (_, i) => h('option', { value: String(i + 1), selected: i + 1 === n }, `Wavesample ${i + 1} (${sampleSize(i + 1)} samples)${S.slots.has(i + 1) ? ' •' : ''}`))),
      h('button.btn', { onclick: getIt, disabled: off, title: 'Read this wavesample from the Mirage' }, 'Get from device'),
      h('button.btn.primary', { onclick: sendIt, disabled: off || !slot, title: 'Write this sound into the wavesample. The Mirage\'s own sound is read first and kept' }, 'Send to device'),
      h('button.btn', { onclick: openIt, title: 'A WAV or AIFF file, or a .syx with SoundProcess wavesamples' }, 'Open...'),
      h('button.btn', { onclick: saveIt, disabled: !slot }, 'Save...'),
      h('button.btn', { onclick: putBack, disabled: off || !backup, title: backup ? 'Write back the sound the Mirage held before the first send from here' : 'There is a backup once something was sent from here' }, 'Put the backup back')),
    shortNote(NOTE));
    clear(opts).append(
      h('label.field', { title: 'The octave of the oscillator that plays this wavesample: [69] or [71] on the Patch page. 3 is a new patch\'s value' }, 'Oscillator octave',
        h('select', { onchange: (e) => setOctave(Number(e.target.value)) }, Array.from({ length: 8 }, (_, o) => h('option', { value: String(o), selected: o === S.octave }, `${o}: ${sampleRate(n, o)} Hz on C4${sampleRate(n, o) > 29400 ? ' (samples are skipped)' : ''}`)))),
      h('label.field', { title: 'A sound shorter than the wavesample: what comes after it. 00 stops the oscillator there' }, 'After the end',
        h('select', { onchange: (e) => { S.fill = Number(e.target.value); renderInfo(); } }, h('option', { value: '0', selected: !S.fill }, 'Stop (00)'), h('option', { value: '128', selected: !!S.fill }, 'Silence (80)'))));
    renderInfo();
    if (shown !== slot) {
      ed?.destroy(); ed = null; shown = slot; clear(body);
      if (slot) { ed = sampleEditor(slot.st, { onChange: renderInfo }); body.append(h('div.card.col', h('div.row', h('b.grow', slot.st.name), ed.head), ed.el)); }
      else body.append(h('div.card.muted', 'Nothing here yet. Get from device reads this wavesample. Open takes a WAV or AIFF file, or a .syx of SoundProcess.'));
    }
  }
  clear(root).append(h('div.col', head, opts, info, body));
  render();
  return { destroy() { alive = false; ed?.destroy(); ed = null; } };
}
