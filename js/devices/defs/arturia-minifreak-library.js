// MiniFreak: what is kept in the Branch Library from its USB link (.mnfbank: this app's own file), the complete dump and
// putting it back, and the "USB link" page. Session: arturia-minifreak-link.js.
//
// File: "MNFBANK1", then records: kind (1 preset, 2 settings), length (4 bytes, little-endian), data. A preset carries its
// place in its first two bytes.

import { h, clear, toast, confirmDialog, shortNote } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import * as P from './arturia-minifreak-preset.js';
import { PRESET_BYTES, SETTING_IDS } from './arturia-minifreak-protocol.js';
import { CATEGORIES } from './arturia-minifreak-texts.js';
import { linkOf, ready, slotName, PRESETS, STATE_TEXT } from './arturia-minifreak-link.js';

const MAGIC = [...'MNFBANK1'].map((c) => c.charCodeAt(0));
const BANK = 128;
const count = (n) => `${n} preset${n === 1 ? '' : 's'}`;
export const placeOfPreset = (d) => (d[0] | (d[1] << 8)) & 511;
export const nameOf = (d) => { let s = ''; for (let i = 0; i < P.NAME && d[P.AT.name + i]; i++) s += String.fromCharCode(d[P.AT.name + i]); return s.trim(); };
export const categoryOf = (d) => CATEGORIES[d[P.AT.category]] ?? null;

export function pack({ presets = [], settings = null }) {
  const out = [...MAGIC]; const add = (kind, d) => { out.push(kind, d.length & 255, (d.length >> 8) & 255, 0, 0); for (const x of d) out.push(x); };
  for (const d of presets) add(1, d);
  if (settings) add(2, settings);
  return Uint8Array.from(out);
}
/** {presets, settings} of a file, or null when it is another kind; a damaged one throws. */
export function unpack(b) {
  if (!MAGIC.every((x, i) => b[i] === x)) return null;
  const out = { presets: [], settings: null }; let i = MAGIC.length;
  while (i < b.length) {
    const kind = b[i], n = b[i + 1] | (b[i + 2] << 8), d = b.slice(i + 5, i + 5 + n);
    if (d.length !== n || i + 5 > b.length) throw new Error('This file is cut short.');
    if (kind === 1) { if (n !== PRESET_BYTES || !P.checkOk(d)) throw new Error('A preset in this file is damaged.'); out.presets.push(d); } else if (kind === 2 && n === P.SETTINGS_BYTES) out.settings = d;
    i += 5 + n;
  }
  return out;
}

const free = (g) => { if (!g.job) return true; toast(`A ${g.job.title.toLowerCase()} is running; wait for it or stop it first.`, 'warn'); return false; };
const stopped = (io) => { if (io.signal.aborted) throw new Error('Stopped.'); };
const job = (g, opt) => startTransfer(g, { exclusive: false, hold: false, tag: 'minifreak-link', ...opt });

/** Every preset and the settings, one entry a bank. */
export async function completeDump(g) {
  if (!free(g)) return null;
  const L = await ready(g);
  return job(g, {
    title: 'Complete dump', text: 'The 512 presets, one entry a bank, and the settings.', direction: 'read',
    run: async (io) => {
      const day = new Date().toLocaleString(); let kept = 0;
      const put = (name, bytes, notes) => g.host.library.put({ device: g.entry.id, name: `${name} ${day}`, bytes, kind: 'mnfbank', notes });
      for (let b = 0; b < PRESETS; b += BANK) {
        const presets = [];
        for (let i = b; i < b + BANK; i++) {
          stopped(io); io.progress(i, PRESETS + 1, `Preset ${slotName(i)}`);
          const head = await L.name(i);
          if (P.isEmpty(head)) { g.setSlotName?.('preset', b / BANK, i - b, '(empty)'); continue; }
          const d = await L.preset(i); io.tally(d.length); presets.push(P.sealed(d, i)); g.setSlotName?.('preset', b / BANK, i - b, nameOf(d));
        }
        if (presets.length) await put(`Presets ${b + 1}-${b + BANK}`, pack({ presets }), `${count(presets.length)}; empty places are left out`);
        kept += presets.length;
      }
      io.progress(PRESETS, PRESETS + 1, 'Settings');
      await put('Settings', pack({ settings: await L.settings() }), 'The settings of the Utility menu');
      return kept;
    },
    done: (t) => `MiniFreak read (${t}): the entries are in the Branch Library.`,
  });
}

/** A file's presets back into their places: what stands there is read and kept first, each store is read back. */
export async function sendFile(g, bytes) {
  if (!free(g)) return null;
  const { presets, settings } = unpack(bytes) ?? { presets: [] };
  if (!presets.length && !settings) { toast('Nothing in this entry for the MiniFreak.', 'warn'); return null; }
  const places = presets.map(placeOfPreset);
  const what = [presets.length ? `${count(presets.length)} into ${presets.length === 1 ? `place ${slotName(places[0])}` : `their places (${slotName(Math.min(...places))}-${slotName(Math.max(...places))})`}` : null, settings ? 'the settings' : null].filter(Boolean).join(' and ');
  if (!(await confirmDialog('Send to the MiniFreak', `Send ${what}? This replaces what is there; what is replaced is read first and kept in the Branch Library.`, 'Send', true))) return null;
  return putBack(g, { presets, settings });
}
export async function putBack(g, { presets = [], settings = null }) {
  const places = presets.map(placeOfPreset);
  const L = await ready(g);
  return job(g, {
    title: 'Sending to the MiniFreak', stopped: 'Stopped. What was stored already stays.',
    run: async (io) => {
      const all = presets.length * 2 + 1; const old = []; const todo = [];
      for (const [k, d] of presets.entries()) {
        stopped(io); io.progress(k, all, `Reading ${slotName(places[k])}`);
        const now = await L.preset(places[k]); io.tally(now.length);
        if (P.sameSound(now, d)) continue;
        todo.push(d); if (!P.isEmpty(now)) old.push(P.sealed(now, places[k]));
      }
      const before = settings ? await L.settings() : null;
      const change = !!settings && settings.some((x, i) => x !== before[i]);
      if (old.length || change) await g.host.library.put({ device: g.entry.id, name: `Before sending ${new Date().toLocaleString()}`, bytes: pack({ presets: old, settings: change ? before : null }), kind: 'mnfbank', notes: 'What was replaced on the MiniFreak' });
      const bad = [];
      for (const [k, d] of todo.entries()) {
        stopped(io); const n = placeOfPreset(d); io.progress(presets.length + k, presets.length + todo.length + 1, `Storing ${slotName(n)}`);
        const ok = await L.store(n, d); io.tally(d.length);
        if (ok) g.setSlotName?.('preset', n >> 7, n & 127, nameOf(d)); else bad.push(slotName(n));
      }
      if (change) { await L.set(settingList(settings)); g.setObjectData('global', await L.settings()); }
      if (bad.length) throw new Error(`Not stored: ${bad.join(', ')}. Send them again.`);
      return todo.length;
    },
    done: (t) => `Sent to the MiniFreak and read back (${t}).`,
  });
}
export const settingList = (d) => SETTING_IDS.map((n) => [0x9000 | n, P.settingValue(d, n)]);

const patches = (bytes) => (unpack(bytes)?.presets ?? []).map((d) => ({ object: 'preset', name: nameOf(d), data: d, label: `Preset ${slotName(placeOfPreset(d))}`, tags: categoryOf(d) ? [categoryOf(d)] : [] }));
export const FILES = [{
  kind: 'mnfbank', label: 'MiniFreak preset', accept: '.mnfbank', ext: '.mnfbank', patches,
  identify: (b, file) => { const x = unpack(b); return x ? { name: String(file ?? '').replace(/\.mnfbank$/i, ''), notes: [x.presets.length ? count(x.presets.length) : null, x.settings ? 'settings' : null].filter(Boolean).join(', ') } : null; },
  actions: [{ label: 'Send to unit...', title: 'Store the presets in their places on the MiniFreak', needs: 'link', run: (api, e) => sendFile(api.g, e.bytes) }],
}];
/** A file for the Head Library. */
export const readFile = (_name, b) => { let l; try { l = patches(b); } catch { return null; } return l.length ? l : null; };

// ------------------------------------------------------------------ the page
export function linkPage(root, g) {
  const L = linkOf(g); const box = h('div.card.col');
  const run = (f) => async () => { try { await f(); } catch (err) { if (err.code !== 'none') g.error(err, 'USB link'); } };
  const draw = () => {
    const busy = L.state === 'opening';
    clear(box).append(
      h('div', h('strong', L.open ? STATE_TEXT.open : busy ? STATE_TEXT.opening : STATE_TEXT[L.state]), L.open && L.unit ? h('span.muted', `  ${L.unit.map((x) => x.replace(/^app: /, 'OS ').replace(/^proto: /, 'link ')).join(', ')}`) : null),
      L.why ? h('div.c-warn.small', L.why) : null,
      h('div.row.wrap',
        L.open ? h('button.btn', { onclick: run(() => L.disconnect()) }, 'Disconnect') : h('button.btn.primary', { disabled: busy || L.state === 'unsupported', title: 'Choose the MiniFreak in the list that opens; once is enough', onclick: run(() => L.connect({ ask: true })) }, 'Connect'),
        h('button.btn', { disabled: !L.open || !!g.job, title: 'The sound playing and the settings, into their pages', onclick: run(async () => { const d = await L.preset(0x200); L.playing = d; g.setObjectData('preset', d); g.setObjectData('global', await L.settings()); toast('Read.', 'good', 1500); }) }, 'Read sound and settings'),
        h('button.btn', { disabled: !L.open || !!g.job, title: 'Every preset and the settings, into the Branch Library', onclick: run(() => completeDump(g)) }, 'Complete dump')));
  };
  clear(root).append(h('div.row.obj-head', h('h1.grow', 'USB link')),
    h('p', 'Reads, plays and stores presets through the MiniFreak\'s own USB connection. Tested with its OS in an emulator, not yet with a real MiniFreak: make a complete dump first.'),
    shortNote('Connect the MiniFreak by USB. Close other programs that use its presets. Windows and macOS need no driver. On Linux, allow the unit with a udev rule: SUBSYSTEM=="usb", ATTR{idVendor}=="1c75", ATTR{idProduct}=="0602", TAG+="uaccess". Works in Chrome, Edge and the desktop app. Its MIDI ports work at the same time.'),
    box);
  draw();
  const offs = [L.on('change', draw), g.on('job', draw)];
  return { destroy: () => offs.forEach((f) => f()) };
}
