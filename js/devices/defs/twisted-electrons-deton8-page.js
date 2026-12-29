// Deton8: the complete dump of its patterns, song and settings, putting them back, the "USB link" page, and the "Kit" page: seven
// sounds from WAV files, sent over the USB link or as MIDI messages. The unit never sends its kit, so nothing here reads one.
// Session: twisted-electrons-deton8-link.js.
import { h, clear, toast, confirmDialog, shortNote, pickFiles, downloadBlob, safeFileName } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import { openFiles, readSound, toValues, wavOf } from '../../core/sample/keep.js';
import { play, stop, playing } from '../../core/sample/player.js';
import * as D from './twisted-electrons-deton8-data.js';
import { linkOf, ready, KIND, STATE_TEXT, HALF_KIT } from './twisted-electrons-deton8-link.js';

export const placeName = (n) => `Pattern ${n + 1}`, KIT_KIND = 'deton8kit', USB = /deton ?8/i;
const what = (x) => [x.patterns.length ? (x.patterns.length === 1 ? placeName(x.patterns[0][D.PLACE]) : `${x.patterns.length} patterns`) : null, x.setup ? 'the song and settings' : null].filter(Boolean).join(' and ');
const free = (g) => { if (!g.job) return true; toast(`A ${g.job.title.toLowerCase()} is running; wait for it or stop it first.`, 'warn'); return false; };
const job = (g, opt) => startTransfer(g, { exclusive: false, hold: false, tag: 'deton8-link', ...opt });
const halt = (io) => { if (io.signal.aborted) throw new Error('Stopped.'); };

// ------------------------------------------------------------------ patterns, song and settings
export async function completeDump(g) {
  if (!free(g)) return null; const L = await ready(g);
  return job(g, {
    title: 'Complete dump', text: 'The 16 patterns, the song and the settings.', direction: 'read',
    run: async (io) => { await L.readAll(); const bytes = L.copy(); io.tally(bytes.length); await g.host.library.put({ device: g.entry.id, name: `Complete dump ${new Date().toLocaleString()}`, bytes, kind: KIND, notes: '16 patterns, song, settings. The kit cannot be read' }); },
    done: (t) => `Deton8 read (${t}): the entry is in the Branch Library.`,
  });
}
export async function sendFile(g, bytes) {
  if (!free(g)) return null; const x = D.unpack(bytes); if (!x || (!x.patterns.length && !x.setup)) { toast('Nothing in this entry for the Deton8.', 'warn'); return null; }
  if (!(await confirmDialog('Send to the Deton8', `Send ${what(x)}? This replaces what is there. The unit is read first, and the copy goes into the Branch Library.`, 'Send', true))) return null;
  return putBack(g, x);
}
export async function putBack(g, x) {
  const L = await ready(g);
  return job(g, {
    title: 'Sending to the Deton8', stopped: 'Stopped. What was sent already stays.',
    run: async (io) => {
      const all = x.patterns.length + 2; L.kept = false; io.progress(0, all, 'Reading the unit'); await L.guard(); // (a copy of what this send replaces, also later in a session)
      for (const [k, d] of x.patterns.entries()) { halt(io); io.progress(k + 1, all, placeName(d[D.PLACE])); await L.pattern(d); io.tally(D.STEPS); } halt(io); if (x.setup) { io.progress(all - 1, all, 'Song and settings'); await L.setup(x.setup); io.tally(D.SETUP); } await L.store(); show(g, L);
    },
    done: (t) => `Sent to the Deton8 and stored (${t}).`,
  });
}
/** The unit's memory into the pages. */
export function show(g, L, n = g.objectData?.pattern?.[D.PLACE] ?? L.now?.pattern ?? 0) { g.setObjectData('pattern', L.patterns[n], { fromUnit: true }); g.setObjectData('setup', L.setupNow, { fromUnit: true }); }

// ------------------------------------------------------------------ the kit
const kits = new WeakMap(); // editor -> { name, sounds: seven of { name, data } or null }
export const kitOf = (g) => { let k = kits.get(g); if (!k) { k = { name: 'Kit', sounds: new Array(D.KIT_VOICES).fill(null) }; kits.set(g, k); } return k; };
const seconds = (n) => (n / D.RATE).toFixed(2);
/** A sound for a voice: one channel of 8 bits at the unit's own rate, cut at what the kit has left. -> a line about it */
export async function putSound(kit, voice, name, bytes) {
  const v = await toValues(await readSound(bytes), { rate: D.RATE, bits: 8 }), room = D.ROOM - D.kitLength(kit.sounds.map((s, i) => (i === voice ? null : s))); if (!room) throw new Error('The kit is full. Shorten or remove another sound first.');
  const data = Uint8Array.from(v.samples.subarray(0, room)); kit.sounds[voice] = { name: name.replace(/\.[^.]*$/, ''), data }; return data.length < v.samples.length ? `Cut to ${seconds(data.length)} s: the kit is full now.` : `${D.VOICES[voice]}: ${seconds(data.length)} s.`;
}
/** Sends the kit after a question. over: 'link' (the unit asks for each block) or 'midi' (no answer at all). */
export async function sendKit(g, kit = kitOf(g)) {
  if (!free(g)) return null; const L = linkOf(g), over = L.open ? 'link' : g.connected && g.transport?.output ? 'midi' : null; if (!D.kitLength(kit.sounds)) { toast('The kit is empty. Load a sound first.', 'warn'); return null; } if (!over) { toast('Connect the USB link or a MIDI output first.', 'warn'); return null; }
  const empty = D.upTo(D.KIT_VOICES).filter((i) => !kit.sounds[i]).map((i) => D.VOICES[i]);
  if (!(await confirmDialog('Replace the kit', `This replaces all seven sounds in the Deton8. The unit cannot send its kit, so the app cannot keep a copy of the old one. If you have no file of the old kit, it is lost.${empty.length ? ` Silent in the new kit: ${empty.join(', ')}.` : ''} ${over === 'link' ? 'Do not switch the unit off while the kit is sent.' : 'Over MIDI the unit does not say whether the kit arrived: listen to it afterwards. The USB link is safer.'}`, 'Replace the kit', true))) return null;
  const image = D.kitImage(kit.sounds);
  if (over === 'link') return job(g, { title: 'Sending the kit', text: 'Do not switch the unit off.', run: async (io) => { await L.sendKit(image, (b) => { io.progress(b, D.BLOCKS, `Part ${b + 1} of ${D.BLOCKS}`); io.tally(D.BLOCK); }); }, done: (t) => `The Deton8 took the kit (${t}).` });
  const list = [...D.kitMessages(image)], cable = USB.test(g.transport.output?.name ?? '') ? 0 : 0.32;
  return job(g, {
    title: 'Sending the kit', text: 'Do not switch the unit off.', hold: null, stopped: HALF_KIT,
    run: async (io) => { for (const [k, m] of list.entries()) { io.send(m.bytes); io.progress(k, list.length, 'Kit'); await io.wait(m.bytes.length * cable + (m.block ? 200 : 6)); } }, // (the unit does not listen while it writes a block)
    done: (t) => `The kit was sent (${t}). The unit does not confirm it: play the sounds to check.`,
  });
}
export function kitPage(root, g) {
  const kit = kitOf(g), box = h('div.card.col'), run = (f) => async () => { try { await f(); } catch (err) { if (err.code !== 'none') g.error(err, 'Kit'); } draw(); };
  const load = (i) => run(async () => { const picked = []; for (const f of await pickFiles('.wav,.wave,.aif,.aiff,.aifc', false)) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); if (!picked.length) return; const { audio } = await openFiles(picked, () => null); if (!audio.length) throw new Error('No WAV or AIFF file was selected.'); toast(await putSound(kit, i, audio[0].name, audio[0].bytes), 'good', 4000); });
  const hear = (i) => run(() => (playing(`d8-${i}`) ? stop() : play({ channels: [Float32Array.from(kit.sounds[i].data, (v) => (v - 128) / 128)], rate: D.RATE }, { key: `d8-${i}`, onEnd: () => draw() })));
  const row = (i) => {
    const s = kit.sounds[i], n = D.VOICES[i], len = s && h('input.num', { type: 'number', min: 0.01, max: seconds(s.data.length), step: 0.01, value: seconds(s.data.length), title: 'Type a shorter length to cut the end off', 'aria-label': `Length of ${n} in seconds`, style: 'width:5.5em' });
    if (len) len.onchange = () => { const v = Number(len.value) * D.RATE; if (v >= 1 && v < s.data.length) s.data = s.data.slice(0, Math.max(1, Math.round(v))); draw(); };
    return h('tr', h('th', { scope: 'row', style: 'text-align:left' }, n), h('td', s ? s.name : h('span.muted', 'Empty')), h('td', len ? [len, ' s'] : null), h('td', h('div.row', h('button.btn', { title: `A WAV or AIFF file for ${n}`, onclick: load(i) }, 'Load…'), s ? [h('button.btn', { onclick: hear(i) }, playing(`d8-${i}`) ? 'Stop' : 'Listen'), h('button.btn', { title: 'Save this sound as a WAV file', onclick: () => downloadBlob(wavOf(Uint16Array.from(s.data), D.RATE, null, 8), `${safeFileName(s.name)}.wav`, 'audio/wav') }, 'Save WAV'), h('button.btn', { onclick: () => { kit.sounds[i] = null; draw(); } }, 'Remove')] : null)));
  };
  const draw = () => {
    const used = D.kitLength(kit.sounds), name = h('input', { type: 'text', maxLength: 40, value: kit.name, 'aria-label': 'Name of the kit' }); name.onchange = () => { kit.name = name.value.trim() || 'Kit'; };
    clear(box).append(
      h('div.row.wrap', h('label.row', 'Name', name), h('span.muted', `${seconds(used)} of ${seconds(D.ROOM)} seconds used`)), h('table', h('tbody', D.upTo(D.KIT_VOICES).map(row))),
      h('div.row.wrap', h('button.btn.primary', { disabled: !used || !!g.job, title: 'Replace the kit in the unit, after a question', onclick: run(() => sendKit(g, kit)) }, 'Send kit…'),
        h('button.btn', { disabled: !used, title: 'Keep this kit in the Branch Library', onclick: run(async () => { await g.host.library.put({ device: g.entry.id, name: kit.name, bytes: D.packKit(kit.sounds), kind: KIT_KIND, notes: `${kit.sounds.filter(Boolean).length} sounds, ${seconds(used)} s` }); toast('The kit is in the Branch Library.', 'good', 2500); }) }, 'Save to Branch Library')));
  };
  clear(root).append(h('div.row.obj-head', h('h1.grow', 'Kit')), h('p', `Seven sounds of your own. Together they can last ${seconds(D.ROOM)} seconds. The Synth voice makes its own sound.`),
    shortNote('The unit cannot send its kit, so this page starts empty. Sounds become one channel of 8 bits at 25.3 kHz, which is their own pitch with the pitch knob in the middle. If the USB link is connected, the kit goes over it; if not, over MIDI. Do not send a kit to a unit with firmware R8: that version can damage kits.'), box);
  draw(); const offs = [linkOf(g).on('change', draw), g.on('job', draw)]; return { destroy: () => { stop(); offs.forEach((f) => f()); } };
}

// ------------------------------------------------------------------ files, and the USB link page
export const FILES = [{
  kind: KIND, label: 'Deton8 patterns', accept: '.deton8', ext: '.deton8', identify: (b, file) => { const x = D.unpack(b); return x ? { name: String(file ?? '').replace(/\.deton8$/i, ''), notes: what(x).replace('the song', 'song') } : null; },
  actions: [
    { label: 'Send to unit...', title: 'Store the patterns, the song and the settings on the Deton8', needs: 'link', run: (api, e) => sendFile(api.g, e.bytes) },
    { label: 'Show on the pages', title: 'The pattern with the number of the Pattern page (or the first one), the song and the settings. Nothing is sent', run: (api, e) => { const { g } = api, x = D.unpack(e.bytes), at = g.objectData?.pattern?.[D.PLACE], d = x.patterns.find((p) => p[D.PLACE] === at) ?? x.patterns[0]; if (d) g.setObjectData('pattern', d); if (x.setup) g.setObjectData('setup', x.setup); toast(`On the pages: ${what({ patterns: d ? [d] : [], setup: x.setup })}. Nothing was sent.`, 'good', 4000); } },
  ],
}, {
  kind: KIT_KIND, label: 'Deton8 kits', accept: '.deton8kit', ext: '.deton8kit', identify: (b, file) => { const x = D.unpackKit(b); return x ? { name: String(file ?? '').replace(/\.deton8kit$/i, ''), notes: `${x.filter(Boolean).length} sounds, ${seconds(D.kitLength(x))} s` } : null; },
  actions: [{ label: 'Open on the Kit page', title: 'Nothing is sent', run: (api, e) => { kits.set(api.g, { name: e.name || 'Kit', sounds: D.unpackKit(e.bytes) }); toast('The kit is on the Kit page. Send kit puts it into the unit.', 'good', 4000); } }],
}];

export function linkPage(root, g) {
  const L = linkOf(g), box = h('div.card.col'), run = (f) => async () => { try { await f(); } catch (err) { if (err.code !== 'none') g.error(err, 'USB link'); } };
  const draw = () => {
    const off = !L.open || !!g.job;
    clear(box).append(
      h('div', h('strong', STATE_TEXT[L.state]), L.open ? h('span.muted', `  ${placeName(L.now.pattern)}${L.now.playing ? ' plays' : ''}.`) : null), L.why ? h('div.c-warn.small', L.why) : null,
      h('div.row.wrap',
        L.open ? h('button.btn', { onclick: run(() => L.disconnect()) }, 'Disconnect') : h('button.btn.primary', { disabled: L.state === 'opening' || L.state === 'unsupported', title: 'Select the Deton8 in the list that opens', onclick: run(() => L.connect()) }, 'Connect'),
        h('button.btn', { disabled: off, title: 'The pattern, the song and the settings, into their pages', onclick: run(async () => { await L.readAll(); show(g, L); toast('Read.', 'good', 1500); }) }, 'Read again'),
        h('button.btn', { disabled: off, title: 'The 16 patterns, the song and the settings, into the Branch Library', onclick: run(() => completeDump(g)) }, 'Complete dump'),
        h('button.btn', { disabled: off, title: 'Store the changes now. A stopped unit does this by itself after four seconds', onclick: run(async () => { await L.guard(); await L.store(); toast('Stored in the unit.', 'good', 2000); }) }, 'Store changes now')));
  };
  clear(root).append(h('div.row.obj-head', h('h1.grow', 'USB link')),
    h('p', 'Reads and changes the patterns, the song and the settings through the unit\'s USB serial port, beside its MIDI port. Before the first change, a copy of them goes into the Branch Library. Tested with its firmware in an emulator, not yet with a real unit.'),
    shortNote('Connect the Deton8 by USB and click Connect. Close other programs that use its serial port. It needs firmware R8 or later. Windows 10 and later and macOS need no driver. On Linux your user must be in the group of serial ports (often dialout). Works in Chrome, Edge and the desktop app.'), box);
  draw(); const offs = [L.on('change', draw), g.on('job', draw)]; return { destroy: () => offs.forEach((f) => f()) };
}
