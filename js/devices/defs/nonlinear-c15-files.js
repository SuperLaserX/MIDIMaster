// The files of the C15 for the library: presets and banks (.xml), backups (.nlbackup, packed), and the settings of an instrument (this editor's own .c15set:
// JSON). The complete dump reads every bank. docs/devices/nonlinear-labs-c15.md.
import { toast, confirmDialog } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import * as S from './nonlinear-c15-sound.js';
import { act, linkOf } from './nonlinear-c15-link.js';
import { Unit } from './nonlinear-c15-unit.js';
import { SETTING_KEYS, wordOf, initSettings, put, routesOf } from './nonlinear-c15-settings.js';

const plural = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`, packed = (b) => b[0] === 0x1f && b[1] === 0x8b, base = (n) => String(n ?? '').replace(/^.*[\\/]/, '').replace(/\.(xml|nlbackup|c15set)$/i, '');
const parsed = new WeakMap(), open = (b) => { if (packed(b)) return null; if (!parsed.has(b)) { let f = null; try { f = S.readFile(new TextDecoder().decode(b)); } catch { /* another file */ } parsed.set(b, f); } return parsed.get(b); };
const sounds = (f) => f.banks.flatMap((b, n) => b.presets.map((p, i) => ({ object: 'sound', name: p.name, label: f.single ? 'Preset' : `${f.banks.length > 1 ? `Bank ${n + 1} ` : ''}${b.name} ${i + 1}`, data: p.read() })));
/** What a file is: { name, notes } or null. */
export const identify = (b, name) => { const f = open(b); if (!f) return null; const n = f.banks.reduce((s, x) => s + x.presets.length, 0); return { name: f.single ? f.banks[0]?.presets[0]?.name || base(name) : f.banks.length === 1 ? f.banks[0].name || base(name) : base(name), notes: f.why || (f.single ? 'preset' : `${f.banks.length > 1 ? `${plural(f.banks.length, 'bank')}, ` : ''}${plural(n, 'preset')}`) }; };
export const readFile = (name, b) => { const f = open(b), l = f ? sounds(f) : []; return l.length ? l : null; };

const free = (g) => { if (!g.job) return true; toast(`A ${g.job.title.toLowerCase()} is running; wait for it or stop it first.`, 'warn'); return false; }, linked = (g) => { const L = linkOf(g); if (!L.open) throw new Error('Connect the C15 first (C15 page).'); return L; };
/** The settings of the instrument as a file. */
export const packSettings = (d, routes) => new TextEncoder().encode(JSON.stringify({ c15settings: 1, settings: Object.fromEntries([...SETTING_KEYS].map((k) => [k, wordOf(d, k)])), routes }, null, 1));
export function unpackSettings(b) { try { const j = JSON.parse(new TextDecoder().decode(b)); if (j.c15settings !== 1) return null; const d = initSettings(); for (const [k, v] of Object.entries(j.settings ?? {})) put(d, k, v); return { d, keys: Object.keys(j.settings ?? {}), routes: Array.isArray(j.routes) && j.routes.length === 13 ? j.routes : null }; } catch { return null; } }

export async function completeDump(g) {
  if (!free(g)) return null; const L = linked(g), u = Unit.of(g);
  return startTransfer(g, {
    title: 'Complete dump', text: 'Every bank, one entry each, and the settings.', direction: 'read', exclusive: false, hold: false, tag: 'c15',
    run: async (io) => {
      const day = new Date().toLocaleString(), list = [...L.banks], keep = (name, bytes, kind, notes) => g.host.library.put({ device: g.entry.id, name: `${name} ${day}`, bytes, kind, notes }); let n = 0;
      for (const [i, b] of list.entries()) { if (io.signal.aborted) throw new Error('Stopped.'); io.progress(i, list.length + 1, `Bank ${i + 1}: ${b.name}`); const bytes = new TextEncoder().encode(await L.bank(b.uuid)); io.tally(bytes.length); const f = open(bytes); if (!f?.banks.length) throw new Error(`Bank ${b.name} did not arrive whole.`); await keep(`Bank ${i + 1} ${b.name}`, bytes, 'c15bank', plural(f.banks[0].presets.length, 'preset')); n += f.banks[0].presets.length; }
      io.progress(list.length, list.length + 1, 'Settings'); if (u.g.objectData.settings) await keep('Settings', packSettings(u.g.objectData.settings, routesOf(L.settings.get('RoutingSettings'))), 'c15set', 'The settings of the C15'); return n;
    },
    done: (t) => `C15 read (${t}): the entries are in the Branch Library.`,
  });
}
/** Every bank of a file, as new banks on the C15. */
export async function sendBanks(g, xml, name) {
  const L = linked(g), f = S.readFile(xml); if (f?.why) throw new Error(f.why); if (!f?.banks.length || f.single) throw new Error('This is no bank of a C15.'); const n = f.banks.reduce((s, b) => s + b.presets.length, 0);
  if (!(await confirmDialog('Send to the C15', `Add ${f.banks.length === 1 ? `the bank "${f.banks[0].name}"` : plural(f.banks.length, 'bank')} (${plural(n, 'preset')}) to the C15? Nothing on it is replaced.`, 'Send'))) return false;
  for (const b of f.banks) { const had = L.banks.length; await L.sendBank(S.writeBank({ name: b.name, comment: b.comment, presets: b.presets.map((p) => p.read()) }), `${name || b.name}.xml`); await L.until(() => L.banks.length > had, 30000); } toast(`${plural(f.banks.length, 'new bank')} on the C15.`, 'good', 3000); return true;
}
export async function sendSettings(g, bytes) {
  const L = linked(g), x = unpackSettings(bytes); if (!x) throw new Error('These are no settings of a C15.'); if (!(await confirmDialog('Send to the C15', 'Replace the settings of the C15 with these? The present ones go into the Branch Library first.', 'Send', true))) return;
  const u = Unit.of(g), was = u.g.objectData.settings; await g.host.library.put({ device: g.entry.id, name: `Settings before ${new Date().toLocaleString()}`, bytes: packSettings(was, routesOf(L.settings.get('RoutingSettings'))), kind: 'c15set', notes: 'What was replaced on the C15' });
  const d = Uint8Array.from(was); for (const k of x.keys) if (SETTING_KEYS.has(k)) put(d, k, wordOf(x.d, k)); u.saveSettings(d); u.set('settings', d); const now = routesOf(L.settings.get('RoutingSettings')); if (x.routes && now) x.routes.forEach((r, i) => r.forEach((on, a) => { if (now[i][a] !== !!on) L.send(act.route(i, a, !!on)); })); toast('Settings sent.', 'good', 2500);
}
const sendIt = { label: 'Send to the C15...', title: 'As a new bank. Nothing is replaced', needs: 'link', run: (api, e) => sendBanks(api.g, new TextDecoder().decode(e.bytes), base(e.name)).catch((err) => api.g.error(err, 'Send to the C15')) };
const openIt = { label: 'Open', title: 'On the Banks page', run: async (api, e) => { const { openFile } = await import('./nonlinear-c15-pages.js'); await openFile(api.g, e.bytes, e.name); api.toast('The file is on the Banks page.', 'good', 2500); } };
export const FILES = [
  { kind: 'c15bank', label: 'C15 presets', accept: '.xml', ext: '.xml', identify, patches: (b) => { const f = open(b); return f ? sounds(f) : []; }, actions: [openIt, sendIt] },
  { kind: 'c15backup', label: 'C15 backup', accept: '.nlbackup', ext: '.nlbackup', identify: (b, name) => (packed(b) && /\.nlbackup$/i.test(String(name ?? '')) ? { name: base(name), notes: 'backup' } : null), patches: () => [], actions: [openIt] },
  { kind: 'c15set', label: 'C15 settings', accept: '.c15set', ext: '.c15set', identify: (b, name) => (b[0] === 0x7b && unpackSettings(b) ? { name: base(name) || 'Settings', notes: 'settings' } : null), patches: (b) => { const x = unpackSettings(b); return x ? [{ object: 'settings', name: 'Settings', data: x.d }] : []; }, actions: [{ label: 'Send to the C15...', title: 'Replaces its settings', needs: 'link', run: (api, e) => sendSettings(api.g, e.bytes).catch((err) => api.g.error(err, 'Settings')) }] },
];
