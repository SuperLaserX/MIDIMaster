// ASM Leviasynth: the complete dump and putting places back over the USB link, the files, and the "USB link" page.
// Session: asm-leviasynth-link.js; files: asm-leviasynth-files.js.
import { h, clear, toast, confirmDialog, shortNote } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import * as X from './asm-leviasynth-codec.js';
import { pack, unpack, readAny } from './asm-leviasynth-files.js';
import { linkOf, ready, placeName, TYPE_NAME, STATE_TEXT } from './asm-leviasynth-link.js';
import { soundName, multiTitle, CATEGORY } from './asm-leviasynth-sound.js';

const KIND = 'mmlevia';
const free = (g) => { if (!g.job) return true; toast(`A ${g.job.title.toLowerCase()} is running; wait for it or stop it first.`, 'warn'); return false; };
const job = (g, opt) => startTransfer(g, { exclusive: false, hold: false, tag: 'leviasynth-link', ...opt });
const stopped = (io) => { if (io.signal.aborted) throw new Error('Stopped.'); };
const each = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const isMulti = (p) => p.multi !== undefined;
const nameSlot = (g, p) => g.setSlotName?.(isMulti(p) ? 'multi' : 'sound', p.multi ?? p.bank, p.slot, isMulti(p) ? multiTitle(p.data) : soundName(p.data));
/** What the entries of a complete dump hold: a bank of sounds, or a bank of Multis with their Upper and Lower sounds. */
export const DUMP = [
  ...each(X.SINGLES, (b) => ({ name: `Bank ${X.bankName(b)}`, places: each(X.SLOTS, (slot) => ({ bank: b, slot })) })),
  ...each(X.MULTI_BANKS, (m) => ({ name: `Bank M${m + 1}`, places: [...each(X.SLOTS, (slot) => ({ bank: X.UPPER + m, slot })), ...each(X.SLOTS, (slot) => ({ bank: X.LOWER + m, slot })), ...each(X.SLOTS, (slot) => ({ multi: m, slot }))] })),
];
const total = DUMP.reduce((a, x) => a + x.places.length, 0);

export async function completeDump(g) {
  if (!free(g)) return null;
  const L = await ready(g);
  return job(g, {
    title: 'Complete dump', text: 'Every sound with its sequence and every Multi, one entry a bank.', direction: 'read',
    run: async (io) => {
      const day = new Date().toLocaleString(); let n = 0;
      for (const { name, places } of DUMP) {
        stopped(io);
        const list = await L.transfer(async () => {
          const out = [];
          for (const p of places) { stopped(io); io.progress(n++, total, placeName(p)); const data = await L.get(p); io.tally(data.length); const x = { ...p, data }; out.push(x); nameSlot(g, x); }
          return out;
        });
        await g.host.library.put({ device: g.entry.id, name: `${name} ${day}`, bytes: pack(list), kind: KIND, notes: name.length > 6 ? '128 Multis with their Upper and Lower sounds' : '128 sounds with their sequences' });
      }
      return n;
    },
    done: (t) => `Leviasynth read (${t}): the entries are in the Branch Library.`,
  });
}

const what = (list) => { const s = list.filter((p) => !isMulti(p)), m = list.filter(isMulti); return [s.length ? (s.length === 1 ? `sound ${placeName(s[0])}` : `${s.length} sounds`) : null, m.length ? (m.length === 1 ? `Multi ${placeName(m[0])}` : `${m.length} Multis`) : null].filter(Boolean).join(' and '); };
/** An entry's places back into the unit: what stands there is read and kept first, everything is read back. */
export async function sendFile(g, bytes) {
  if (!free(g)) return null;
  const list = unpack(bytes);
  if (!list?.length) { toast('Nothing in this entry has a place on the Leviasynth.', 'warn'); return null; }
  const range = list.length > 1 ? ` (${placeName(list[0])} to ${placeName(list[list.length - 1])})` : '';
  if (!(await confirmDialog('Send to the Leviasynth', `Send ${what(list)}${range}? This replaces what is there. What is replaced is read first and kept in the Branch Library.`, 'Send', true))) return null;
  return putBack(g, list);
}
export async function putBack(g, list) {
  const L = await ready(g);
  return job(g, {
    title: 'Sending to the Leviasynth', stopped: 'Stopped. What was stored already stays.',
    run: async (io) => {
      const bad = await L.store(list, { stopped: () => stopped(io), step: (i, n, text) => io.progress(i, n, text) });
      for (const p of list) { io.tally(p.data.length); if (!bad.includes(placeName(p))) nameSlot(g, p); }
      if (bad.length) throw new Error(`Not stored: ${bad.slice(0, 8).join(', ')}${bad.length > 8 ? '...' : ''}. Send them again.`);
      return list.length;
    },
    done: (t) => `Sent to the Leviasynth, saved and read back (${t}).`,
  });
}

// ------------------------------------------------------------------ files
const tags = (d) => { const c = CATEGORY.get(d).trim(); return c ? [c] : []; };
const items = (b) => (readAny(b) ?? []).map((p) => (isMulti(p) ? { object: 'multi', name: multiTitle(p.data), data: p.data, label: `Multi ${placeName(p)}` } : { object: 'sound', name: soundName(p.data), data: p.data, label: `Sound ${p.bank === null ? p.slot + 1 : placeName(p)}`, tags: tags(p.data) }));
const identify = (ext) => (b, file) => { const l = readAny(b); return l ? { name: String(file ?? '').replace(ext, ''), notes: what(l) } : null; };
export const FILES = [
  { kind: KIND, label: 'Leviasynth sounds', accept: '.mmlevia', ext: '.mmlevia', patches: items, identify: identify(/\.mmlevia$/i), actions: [{ label: 'Send to unit...', title: 'Store them in their places on the Leviasynth', needs: 'link', run: (api, e) => sendFile(api.g, e.bytes) }] },
  { kind: 'leviasynth', label: 'ASM Manager bank', accept: '.leviasynth', ext: '.Leviasynth', patches: items, identify: identify(/\.leviasynth$/i) },
];
/** A file for the Head Library. */
export const readFile = (_name, b) => { let l; try { l = items(b); } catch { return null; } return l.length ? l : null; };

// ------------------------------------------------------------------ the page
export function linkPage(root, g) {
  const L = linkOf(g); const box = h('div.card.col');
  const run = (f) => async () => { try { await f(); } catch (err) { if (err.code !== 'none') g.error(err, 'USB link'); } };
  const draw = () => {
    const busy = L.state === 'opening'; const no = L.state === 'unsupported';
    clear(box).append(...[
      h('div', h('strong', STATE_TEXT[L.state]), L.open && L.unit ? h('span.muted', `  Leviasynth ${TYPE_NAME[L.unit.type]}`) : null),
      L.why ? h('div.c-warn.small', L.why) : null,
      h('div.row.wrap',
        L.open ? h('button.btn', { onclick: run(() => L.disconnect()) }, 'Disconnect') : h('button.btn.primary', { disabled: busy || no, title: 'Select the Leviasynth in the list that opens; once is enough', onclick: run(() => L.connect()) }, 'Connect'),
        h('button.btn', { disabled: !L.open || !!g.job, title: 'Every sound and Multi, a bank an entry, into the Branch Library', onclick: run(() => completeDump(g)) }, 'Complete dump')),
    ].filter(Boolean));
  };
  clear(root).append(h('div.row.obj-head', h('h1.grow', 'USB link')),
    h('p', 'Reads and stores sounds and Multis through the Leviasynth\'s own USB port. Not yet tried with a real unit: make a complete dump first.'),
    shortNote('Close ASM Manager first: only one program can use the port.', 'The link follows ASM\'s SysEx Specification 1.2.0. Before a store, the editor reads what is there and keeps it in the Branch Library.'),
    box);
  draw();
  const offs = [L.on('change', draw), g.on('job', draw)];
  return { destroy: () => offs.forEach((f) => f()) };
}
