// Medusa: Polyend's own .polyend bank files (read, written, sent back), the complete dump over USB, and the "USB" page.
import { h, clear, toast, confirmDialog, shortNote } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import * as X from './polyend-medusa-protocol.js';
import { linkOf, ready, kept, STATE_TEXT } from './polyend-medusa-link.js';

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const WHAT = ['Sound', 'Sound', 'Sequence', 'Sequence', 'Wavetable'];
export const labelOf = ({ area, place }) => `${WHAT[area]} ${area === 4 ? place + 1 : X.placeName(area & 1, place)}`;
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const sum = (places) => [['sound', 0, 1], ['sequence', 2, 3], ['wavetable', 4, 4]].map(([n, a, b]) => [n, places.filter((p) => p.area === a || p.area === b).length]).filter(([, n]) => n).map(([n, c]) => plural(c, n)).join(', ');
const free = (g) => { if (!g.job) return true; toast(`A ${g.job.title.toLowerCase()} is running; wait for it or stop it first.`, 'warn'); return false; };
const stopped = (io) => { if (io.signal.aborted) throw new Error('Stopped.'); };
const job = (g, opt) => startTransfer(g, { exclusive: false, hold: false, tag: 'medusa-link', ...opt });
const keep = (g, name, places, notes) => g.host.library.put({ device: g.entry.id, name, bytes: X.writeFile(places), kind: 'polyend', notes });

const BANKS = [['Bank A', [0, 2]], ['Bank B', [1, 3]], ['Wavetables', [4]]];
/** Everything over USB: an entry a bank with its sounds and sequences, as Polyend's own files, and the wavetables. */
export async function completeDump(g) {
  if (!free(g)) return null;
  const L = await ready(g);
  return job(g, {
    title: 'Complete dump', text: 'Bank A, bank B and the wavetables, one entry each.', direction: 'read',
    run: (io) => L.work(async ({ read }) => {
      const day = new Date().toLocaleString(), all = 5 * X.PLACES; let n = 0;
      for (const [name, areas] of BANKS) {
        const places = [];
        for (let place = 0; place < X.PLACES; place++) for (const area of areas) { stopped(io); io.progress(n++, all, labelOf({ area, place })); const data = await read(area, place); io.tally(data.length); places.push({ area, place, data }); }
        await keep(g, `${name} ${day}`, places, sum(places));
      }
      return n;
    }),
    done: (t) => `Medusa read (${t}): the entries are in the Branch Library.`,
  });
}

/** The one way into the unit's memory: what stands there is read and kept first, only what differs is stored, each store is read
 *  back. Gives the places that did not take it. */
export async function replace(g, L, places, { check = () => {}, step = () => {}, tally = () => {} } = {}) {
  return L.work(async ({ read, store }) => {
    const old = [], todo = [], bad = [];
    for (const p of places) { check(); step(`Reading ${labelOf(p)}`); const data = await read(p.area, p.place); tally(data.length); if (!same(data, kept(p.area, p.data))) { todo.push(p); old.push({ ...p, data }); } }
    if (old.length) await keep(g, `${old.length === 1 ? labelOf(old[0]) : 'Places'} before a store, ${new Date().toLocaleString()}`, old, 'What was replaced on the Medusa');
    for (const p of todo) { check(); step(`Storing ${labelOf(p)}`); if (!(await store(p.area, p.place, p.data))) bad.push(p); tally(p.data.length); }
    return bad;
  });
}
export async function putBack(g, places) {
  const L = await ready(g);
  return job(g, {
    title: 'Sending to the Medusa', stopped: 'Stopped. What was stored already stays.',
    run: async (io) => {
      let n = 0;
      const bad = await replace(g, L, places, { check: () => stopped(io), step: (text) => io.progress(n++, places.length * 2, text), tally: (k) => io.tally(k) });
      if (bad.length) throw new Error(`Not stored: ${bad.map(labelOf).join(', ')}. Send them again.`);
      return places.length;
    },
    done: (t) => `Sent to the Medusa and read back (${t}).`,
  });
}
export const askStore = (what) => confirmDialog('Store on the Medusa', `Store ${what}? This replaces what is there. What is replaced is read first and kept in the Branch Library.`, 'Store', true);
export async function sendFile(g, bytes) {
  if (!free(g)) return null;
  const places = X.readFile(bytes);
  if (!places) { toast('Nothing in this entry for the Medusa.', 'warn'); return null; }
  return (await askStore(`${sum(places)} in their places`)) ? putBack(g, places) : null;
}

const patches = (bytes) => (X.readFile(bytes) ?? []).filter((p) => p.area < 2).map((p) => ({ object: 'sound', name: labelOf(p), data: p.data, label: labelOf(p), tags: [] }));
export const FILES = [{
  kind: 'polyend', label: 'Medusa bank', accept: '.polyend', ext: '.polyend', patches,
  identify: (b, file) => { const p = X.readFile(b); return p ? { name: String(file ?? '').replace(/\.polyend$/i, ''), notes: sum(p) } : null; },
  actions: [{ label: 'Send to unit...', title: 'Store everything of this entry in its places on the Medusa', needs: 'link', run: (api, e) => sendFile(api.g, e.bytes) }],
}];
export const readLibraryFile = (_name, b) => { let l; try { l = patches(b); } catch { return null; } return l.length ? l : null; };

export function linkPage(root, g) {
  const L = linkOf(g), box = h('div.card.col');
  const run = (f) => async () => { try { await f(); } catch (err) { if (err.code !== 'none') g.error(err, 'USB'); } };
  const draw = () => {
    const busy = L.state === 'opening';
    clear(box).append(h('strong', STATE_TEXT[L.state]), ...(L.why ? [h('div.c-warn.small', L.why)] : []),
      h('div.row.wrap', L.open ? h('button.btn', { disabled: !!g.job, onclick: run(() => L.disconnect()) }, 'Disconnect') : h('button.btn.primary', { disabled: busy || L.state === 'unsupported', title: 'Select the Medusa in the list that opens', onclick: run(() => L.connect()) }, 'Connect'),
        h('button.btn', { disabled: !L.open || !!g.job, title: 'Both banks and the wavetables, into the Branch Library', onclick: run(() => completeDump(g)) }, 'Complete dump')));
  };
  clear(root).append(h('div.row.obj-head', h('h1.grow', 'USB')),
    h('p', 'Reads and stores sounds, sequences and wavetables. Checked with the Medusa\'s own OS 4.0.1 in an emulator only, not with a real Medusa: make a complete dump first.'),
    h('p.c-warn', 'Each read or store replaces what the Medusa plays: save your changes on the Medusa first.'),
    shortNote('Connect the Medusa by USB and close Polyend\'s own program. The pads do not play during a transfer. Windows and macOS need no driver. On Linux, allow the unit with a udev rule: SUBSYSTEM=="hidraw", ATTRS{idVendor}=="16d0", ATTRS{idProduct}=="0daf", TAG+="uaccess".'),
    box);
  draw();
  const offs = [L.on('change', draw), g.on('job', draw)];
  return { destroy: () => offs.forEach((f) => f()) };
}
