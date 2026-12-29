// Nord Modular G2: the complete dump over the USB link, and the files the library takes: .pch2, .prf2 and .g2bank (this app's
// own: what a dump holds, with the places).
//
// File: "G2BANK01", then records: kind (0 patch, 1 performance, 2 settings), bank, place, name (16), length (4 bytes,
// little-endian), data (a stored item as in a file after its text head; the settings as clavia-g2-data.js packs them).
import { toast, confirmDialog } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import { TYPE, BANKS, PLACES, placeName, Unit } from './clavia-g2-unit.js';
import { ready } from './clavia-g2-link.js';
import * as F from './clavia-g2-format.js';
import * as S from './clavia-g2-sysex.js';
import * as D from './clavia-g2-data.js';
import * as X from './clavia-g2-protocol.js';
import { CATEGORIES } from './clavia-g2-kit.js';

const MAGIC = [...'G2BANK01'].map((c) => c.charCodeAt(0)), HEAD = 23, KINDS = ['patch', 'perf'];
const plural = (n, what) => `${n} ${what}${n === 1 ? '' : what.endsWith('patch') ? 'es' : 's'}`;
/** items: [{ kind, bank, place, name, data }] */
export function pack(items) {
  const parts = [Uint8Array.from(MAGIC)]; for (const x of items) { const n = x.data.length; parts.push(Uint8Array.from([x.kind, x.bank, x.place, ...Array.from({ length: 16 }, (_, i) => x.name.charCodeAt(i) || 0), n & 255, n >> 8 & 255, n >> 16 & 255, n >>> 24]), Uint8Array.from(x.data)); }
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out;
}
/** The items of a file, or null when it is another kind; a damaged one throws. */
export function unpack(b) {
  if (!MAGIC.every((x, i) => b[i] === x)) return null; const out = [];
  for (let i = MAGIC.length; i < b.length;) { const n = b[i + 19] | b[i + 20] << 8 | b[i + 21] << 16 | b[i + 22] << 24, data = b.slice(i + HEAD, i + HEAD + n); if (i + HEAD > b.length || data.length !== n) throw new Error('This file is cut short.'); out.push({ kind: b[i], bank: b[i + 1], place: b[i + 2], name: D.nameOf(b, i + 3), data }); i += HEAD + n; }
  return out;
}
const free = (g) => { if (!g.job) return true; toast(`A ${g.job.title.toLowerCase()} is running; wait for it or stop it first.`, 'warn'); return false; };
const stop = (io) => { if (io.signal.aborted) throw new Error('Stopped.'); };
const job = (g, opt) => startTransfer(g, { exclusive: false, hold: false, tag: 'g2-link', ...opt });

/** Every stored patch and performance, one entry a bank, and the settings. */
export async function completeDump(g) {
  if (!free(g)) return null; await ready(g); const u = Unit.of(g);
  return job(g, {
    title: 'Complete dump', text: 'Every stored patch and performance, one entry a bank, and the settings.', direction: 'read',
    run: async (io) => {
      const day = new Date().toLocaleString(), put = (name, items, notes) => g.host.library.put({ device: g.entry.id, name: `${name} ${day}`, bytes: pack(items), kind: 'g2bank', notes }), todo = []; let kept = 0, at = 0;
      for (const [kind, type] of KINDS.entries()) for (let b = 0; b < BANKS[type]; b++) { stop(io); io.progress(b, BANKS[type], `Names, ${type === 'perf' ? 'performances' : 'patches'} bank ${b + 1}`); const names = await u.names(type, b, (i, n) => g.setSlotName?.(type, b, i, n), () => io.signal.aborted); if (names.size) todo.push({ kind, type, b, places: [...names.keys()] }); }
      const all = todo.reduce((s, t) => s + t.places.length, 1);
      for (const t of todo) {
        const items = []; for (const place of t.places) { stop(io); io.progress(at++, all, `${t.kind ? 'Performance' : 'Patch'} ${placeName(t.b, place)}`); const it = X.itemIn(await u.L.ask(X.ask.item(t.kind, t.b, place), () => true, 8000)); if (!it) continue; io.tally(it.body.length); items.push({ kind: t.kind, bank: t.b, place, name: it.name, data: it.body }); }
        if (items.length) await put(`${t.kind ? 'Performances' : 'Patches'} bank ${t.b + 1}`, items, `${plural(items.length, t.kind ? 'performance' : 'patch')}; empty places are left out`); kept += items.length;
      }
      io.progress(all - 1, all, 'Settings'); await put('Settings', [{ kind: 2, bank: 0, place: 0, name: '', data: await u.settings() }], 'The settings of the unit'); return kept;
    },
    done: (t) => `Nord Modular G2 read (${t}): the entries are in the Branch Library.`,
  });
}

/** Items back into their places: what stands there is read and kept first, each store is read back. */
export async function sendFile(g, bytes) {
  if (!free(g)) return null; const items = unpack(bytes) ?? [], stored = items.filter((x) => x.kind < 2), settings = items.find((x) => x.kind === 2); if (!items.length) { toast('Nothing in this entry for the G2.', 'warn'); return null; }
  const names = [0, 1].map((k) => { const l = stored.filter((x) => x.kind === k); return l.length ? plural(l.length, k ? 'performance' : 'patch') : null; }), what = [...names, settings ? 'the settings' : null].filter(Boolean).join(' and ');
  await ready(g); const u = Unit.of(g), there = []; for (const x of stored.slice(0, 4)) { const now = (await u.names(KINDS[x.kind], x.bank)).get(x.place); if (now) there.push(`${placeName(x.bank, x.place)} "${now[0]}"`); }
  if (!(await confirmDialog('Send to the G2', `Store ${what} in ${stored.length ? 'their places' : 'the unit'}?${there.length ? ` This replaces ${there.join(', ')}${stored.length > 4 ? ' and others' : ''}.` : ''} What is replaced is read first and kept in the Branch Library.`, 'Send', true))) return null;
  return job(g, {
    title: 'Sending to the G2', stopped: 'Stopped. What was stored already stays.',
    run: async (io) => {
      const old = [], todo = [], bad = [], all = stored.length * 2 + 1, item = async (x) => X.itemIn(await u.L.ask(X.ask.item(x.kind, x.bank, x.place), () => true, 8000)), same = (a, b) => !!a && a.name === b.name && a.body.join() === Array.from(b.data).join();
      for (const [i, x] of stored.entries()) { stop(io); io.progress(i, all, `Reading ${placeName(x.bank, x.place)}`); const now = await item(x); if (same(now, x)) continue; if (now) old.push({ ...x, name: now.name, data: now.body }); todo.push(x); }
      const before = settings ? await u.settings() : null; if (old.length || before) await g.host.library.put({ device: g.entry.id, name: `Before sending ${new Date().toLocaleString()}`, bytes: pack([...old, ...(before ? [{ kind: 2, bank: 0, place: 0, name: '', data: before }] : [])]), kind: 'g2bank', notes: 'What was replaced on the G2' });
      for (const [i, x] of todo.entries()) { stop(io); io.progress(stored.length + i, stored.length + todo.length + 1, `Storing ${placeName(x.bank, x.place)}`); await u.putItem(x.kind, x.bank, x.place, x.name, Array.from(x.data)); io.tally(x.data.length); if (same(await item(x), x)) g.setSlotName?.(KINDS[x.kind], x.bank, x.place, x.name); else bad.push(placeName(x.bank, x.place)); }
      if (settings) { await u.L.ask(X.edit.settings(D.settingsOut(settings.data)), X.isDone); u.set('settings', await u.settings()); } if (bad.length) throw new Error(`Not stored: ${bad.join(', ')}. Send them again.`); return todo.length;
    },
    done: (t) => `Sent to the G2 and read back (${t}).`,
  });
}

const tag = (p) => (CATEGORIES[p.head.category] && p.head.category ? [CATEGORIES[p.head.category]] : []);
export const patchItem = (p, label = 'Patch') => ({ object: 'patch', name: p.name, data: D.packPatch(p), label, tags: tag(p) }), perfItem = (x, label = 'Performance') => ({ object: 'perf', name: x.perf.name, data: D.packPerf(x.perf, x.patches), label });
const one = (x, label) => (x.patch ? patchItem(x.patch, label) : perfItem(x, label));
const inBank = (b) => (unpack(b) ?? []).flatMap((x) => { if (x.kind === 2) return []; try { return [one(S.fromBody(Array.from(x.data), x.name), `${x.kind ? 'Performance' : 'Patch'} ${placeName(x.bank, x.place)}`)]; } catch { return []; } });
const g2File = (b, name) => { try { return F.fromFile(b, String(name ?? '').replace(/^.*[\\/]/, '').replace(/\.(pch2|prf2)$/i, '')); } catch { return null; } };
export const FILES = [
  { kind: 'pch2', label: 'Nord Modular G2 patch', accept: '.pch2', ext: '.pch2', identify: (b, file) => { const x = g2File(b, file); return x?.patch ? { name: x.patch.name, notes: 'Patch' } : null; }, patches: (b, name) => { const x = g2File(b, name); return x?.patch ? [patchItem(x.patch)] : []; }, actions: [{ label: 'Open in the slot', title: 'Into the slot that the pages show', run: async (api, e) => { const x = g2File(e.bytes, e.name); if (x) await Unit.of(api.g).load(x.patch); } }] },
  { kind: 'prf2', label: 'Nord Modular G2 performance', accept: '.prf2', ext: '.prf2', identify: (b, file) => { const x = g2File(b, file); return x?.perf ? { name: x.perf.name, notes: 'Performance' } : null; }, patches: (b, name) => { const x = g2File(b, name); return x?.perf ? [perfItem(x)] : []; } },
  {
    kind: 'g2bank', label: 'Nord Modular G2 bank', accept: '.g2bank', ext: '.g2bank', patches: inBank,
    identify: (b, file) => { const x = unpack(b); if (!x) return null; const n = [0, 1].map((k) => x.filter((i) => i.kind === k).length); return { name: String(file ?? '').replace(/\.g2bank$/i, ''), notes: [n[0] ? plural(n[0], 'patch') : null, n[1] ? plural(n[1], 'performance') : null, x.some((i) => i.kind === 2) ? 'settings' : null].filter(Boolean).join(', ') }; },
    actions: [{ label: 'Send to unit…', title: 'Store everything in its place on the G2', needs: 'link', run: (api, e) => sendFile(api.g, e.bytes) }],
  },
];
/** A file for the Head Library. */
export const readFile = (name, b) => { let l; try { const x = unpack(b) ? inBank(b) : null; if (x) l = x; else { const f = g2File(b, name); l = f ? [one(f)] : []; } } catch { return null; } return l.length ? l : null; };
export { TYPE, PLACES };
