// hapiNES L: what is kept in the Branch Library from its USB link (.hapines: this app's own file, data.js pack), the complete
// dump, putting it back, and the "USB link" page. Session: twisted-electrons-hapines-link.js.
import { h, clear, toast, confirmDialog, shortNote } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import * as H from './twisted-electrons-hapines-data.js';
import { linkOf, ready, KIND, STATE_TEXT } from './twisted-electrons-hapines-link.js';

export const placeName = (n) => `Pattern ${n + 1}`;
const what = (x) => [x.patterns.length ? (x.patterns.length === 1 ? placeName(x.patterns[0][H.PLACE]) : `${x.patterns.length} patterns`) : null, x.settings ? 'the settings' : null].filter(Boolean).join(' and ');
const free = (g) => { if (!g.job) return true; toast(`A ${g.job.title.toLowerCase()} is running; wait for it or stop it first.`, 'warn'); return false; };
const job = (g, opt) => startTransfer(g, { exclusive: false, hold: false, tag: 'hapines-link', ...opt });
const stopped = (io) => { if (io.signal.aborted) throw new Error('Stopped.'); };

export async function completeDump(g) {
  if (!free(g)) return null; const L = await ready(g);
  return job(g, {
    title: 'Complete dump', text: 'The 16 patterns and the settings.', direction: 'read',
    run: async (io) => { const m = await L.dump(); io.tally(m.length); await g.host.library.put({ device: g.entry.id, name: `Complete dump ${new Date().toLocaleString()}`, bytes: H.pack(H.ofMemory(m)), kind: KIND, notes: '16 patterns, settings' }); },
    done: (t) => `hapiNES L read (${t}): the entry is in the Branch Library.`,
  });
}
/** What a file holds back into its places: the unit is read and kept first, all of it is read back, then stored. */
export async function sendFile(g, bytes) {
  if (!free(g)) return null; const x = H.unpack(bytes); if (!x || (!x.patterns.length && !x.settings)) { toast('Nothing in this entry for the hapiNES L.', 'warn'); return null; }
  if (!(await confirmDialog('Send to the hapiNES L', `Send ${what(x)}? This replaces what is there. The memory of the unit is read first and kept in the Branch Library.`, 'Send', true))) return null;
  return putBack(g, x);
}
export async function putBack(g, x) {
  const L = await ready(g);
  return job(g, {
    title: 'Sending to the hapiNES L', stopped: 'Stopped. What was sent already stays.',
    run: async (io) => {
      const all = x.patterns.length + 2, bad = []; L.kept = false; io.progress(0, all, 'Reading the unit'); await L.guard(); // (a copy of what this send replaces, also later in a session)
      for (const [k, d] of x.patterns.entries()) { stopped(io); io.progress(k + 1, all, placeName(d[H.PLACE])); if (!(await L.pattern(d))) bad.push(placeName(d[H.PLACE])); io.tally(H.PATTERN_SIZE); }
      if (x.settings) { stopped(io); io.progress(all - 1, all, 'Settings'); if (!(await L.settings(x.settings))) bad.push('the settings'); io.tally(H.SETTINGS_SIZE); }
      await L.save(); if (bad.length) throw new Error(`Not kept by the unit: ${bad.join(', ')}. Send them again.`); show(g, L);
    },
    done: (t) => `Sent to the hapiNES L, read back and stored (${t}). ${x.settings ? 'Switch the unit off and on to hear every setting.' : ''}`.trim(),
  });
}
/** The unit's memory into the pages. */
export function show(g, L, n = g.objectData?.pattern?.[H.PLACE] ?? L.now?.pattern ?? 0) { g.setObjectData('pattern', L.patternAt(n), { fromUnit: true }); g.setObjectData('settings', H.settingsOf(L.memory), { fromUnit: true }); }

export const FILES = [{
  kind: KIND, label: 'hapiNES L patterns', accept: '.hapines', ext: '.hapines',
  identify: (b, file) => { const x = H.unpack(b); return x ? { name: String(file ?? '').replace(/\.hapines$/i, ''), notes: what(x).replace('the settings', 'settings') } : null; },
  actions: [
    { label: 'Send to unit...', title: 'Store the patterns and settings in their places on the hapiNES L', needs: 'link', run: (api, e) => sendFile(api.g, e.bytes) },
    { label: 'Show on the pages', title: 'The pattern with the number of the Pattern page (or the first one), and the settings. Nothing is sent', run: (api, e) => { const { g } = api, x = H.unpack(e.bytes), at = g.objectData?.pattern?.[H.PLACE], d = x.patterns.find((p) => p[H.PLACE] === at) ?? x.patterns[0]; if (d) g.setObjectData('pattern', d); if (x.settings) g.setObjectData('settings', x.settings); toast(`On the pages: ${what({ patterns: d ? [d] : [], settings: x.settings })}. Nothing was sent.`, 'good', 4000); } },
  ],
}];

export function linkPage(root, g) {
  const L = linkOf(g), box = h('div.card.col'), run = (f) => async () => { try { await f(); } catch (err) { if (err.code !== 'none') g.error(err, 'USB link'); } };
  const draw = () => {
    const off = !L.open || !!g.job, now = L.now;
    clear(box).append(
      h('div', h('strong', STATE_TEXT[L.state]), L.open ? h('span.muted', `  Firmware R${L.unit.firmware}. ${placeName(now.pattern)}${now.playing ? ' plays' : ''}.${now.unsaved ? ' Changes are not stored yet.' : ''}`) : null), L.why ? h('div.c-warn.small', L.why) : null,
      h('div.row.wrap',
        L.open ? h('button.btn', { onclick: run(() => L.disconnect()) }, 'Disconnect') : h('button.btn.primary', { disabled: L.state === 'opening' || L.state === 'unsupported', title: 'Select the hapiNES L in the list that opens', onclick: run(() => L.connect()) }, 'Connect'),
        h('button.btn', { disabled: off, title: 'The pattern and the settings, into their pages', onclick: run(async () => { await L.dump(); show(g, L); toast('Read.', 'good', 1500); }) }, 'Read again'),
        h('button.btn', { disabled: off, title: 'The 16 patterns and the settings, into the Branch Library', onclick: run(() => completeDump(g)) }, 'Complete dump'),
        h('button.btn', { disabled: off || !now?.unsaved, title: 'Store the changes now. A stopped unit does this by itself after two seconds', onclick: run(async () => { await L.guard(); await L.save(); await L.look(); toast('Stored in the unit.', 'good', 2000); }) }, 'Store changes now')));
  };
  clear(root).append(h('div.row.obj-head', h('h1.grow', 'USB link')),
    h('p', 'Reads and changes the patterns and settings through the unit\'s USB serial port, beside its MIDI port. Before the first change, a copy of the whole memory goes into the Branch Library. Tested with its firmware in an emulator, not yet with a real unit.'),
    shortNote('Connect the hapiNES L by USB and click Connect. Close other programs that use its serial port. It needs firmware R10. Windows 10 and later and macOS need no driver. On Linux your user must be in the group of serial ports (often dialout). Works in Chrome, Edge and the desktop app.'), box);
  draw(); const offs = [L.on('change', draw), g.on('job', draw)]; return { destroy: () => offs.forEach((f) => f()) };
}
