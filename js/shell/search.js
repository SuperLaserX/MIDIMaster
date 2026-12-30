// What Ctrl+K searches (core/ui/palette.js): the open device's pages, settings and actions, the devices, the pages of
// the application. A choice brings the person there; no value is set from here.
//
// The open device gives its settings itself: instance.search() -> [{label, where, words, page, key, section, params}]
// (generic/search.js for every definition; optional for a module of its own; `run` instead of `page` for anything else).
// The page shown gives its actions: view.actions() -> [{label, icon, run}] (its own buttons, so the same rules apply),
// and goes to a setting: view.focusParam(key, section).

import { openPalette, paletteOpen } from '../core/ui/palette.js';
import { recentDevices, pinnedDevices } from '../core/settings.js';
import { DEVICES, getDevice } from '../devices/registry.js';
import { listedId, listedIds, listedOnly, enginesOf } from '../devices/engines.js';

const ORDER = ['Pages', 'Settings', 'Actions', 'Devices', 'Application'];
const LIMITS = { Pages: 6, Settings: 12, Actions: 8, Devices: 10 };

/** The items shown at once: pages, the page's actions, devices (those not opened lately only once words are typed). */
export function searchItems(shell) {
  const out = [];
  const dev = shell.device;
  if (dev) {
    const model = dev.entry.model;
    const here = (key) => !shell.onShellPage && shell.page === key;
    for (const p of dev.instance.pages) {
      out.push({ group: 'Pages', label: p.label, where: here(p.key) ? 'This page' : model, icon: p.icon || 'circle', typed: here(p.key), run: () => (here(p.key) ? shell.focusPage() : shell.showDevicePage(p.key)) });
    }
    if (!shell.onShellPage) for (const a of shell.view?.actions?.() || []) out.push({ group: 'Actions', icon: 'circle', ...a, where: a.off ? 'Not available now' : a.where, hint: a.where, typed: a.off });
    if (dev.instance.pages.some((p) => p.key === 'librarian') && dev.instance.dumps) {
      out.push({ group: 'Actions', label: 'Complete dump', where: 'Branch Library', icon: 'floppy-disk', words: 'backup back up everything', run: () => shell.showDevicePage('librarian', { dump: true }) });
    }
  }
  const open = dev && listedId(dev.entry.id);
  const lately = listedIds(recentDevices()).filter((id) => id !== open);
  const first = listedIds([...lately, ...pinnedDevices()]).map(getDevice).filter((d) => d?.openable && d.id !== open);
  const has = (d) => d.hasDef;
  const rest = listedOnly(DEVICES).filter((d) => d.openable && !first.includes(d) && d.id !== open).sort((a, b) => has(b) - has(a));
  for (const [list, typed] of [[first, false], [rest, true]]) {
    for (const d of list) {
      out.push({ group: 'Devices', label: d.title, names: [d.model], words: enginesOf(d.id)?.engines.map((e) => e.label).join(' '), where: has(d) ? (typed ? '' : lately.includes(d.id) ? 'Recent' : 'My devices') : 'MIDI tools only', icon: typed ? 'sliders' : lately.includes(d.id) ? '·' : 'star', near: !typed, typed, run: () => shell.go(`#/d/${encodeURIComponent(d.id)}`) });
    }
  }
  const app = (label, icon, page, hash, words) => { if (shell.page !== page || (dev && !shell.onShellPage && page !== 'monitor')) out.push({ group: 'Application', label, icon, words, run: () => shell.go(hash) }); };
  app('All devices', 'grip', 'home', '#/', 'device list home front page');
  app('Head Library', '❖', 'library', '#/library', 'sounds patches');
  app('MIDI Monitor', '≡', 'monitor', '#/monitor', 'messages log');
  app('Settings', '⚙', 'settings', '#/settings', 'theme dark light colour text size keys ports');
  return out;
}

/** The settings of the open device, asked for when the first word is typed. */
export function settingItems(shell) {
  const dev = shell.device;
  if (!dev?.instance.search) return [];
  let list;
  try { list = dev.instance.search() || []; } catch (err) { console.error(err); return []; }
  const page = shell.onShellPage ? null : shell.page;
  const section = dev.instance.context?.viewState?.[page]?.section;
  const pages = new Set(dev.instance.pages.map((p) => p.key)); // (a page only some units have is not listed)
  return list.filter((x) => x.run || pages.has(x.page)).map((x) => ({
    group: 'Settings', icon: 'sliders', ...x,
    extra: x.page === page && x.main === false ? Math.max(0, x.extra - 1.6) : x.extra, // (the page shown counts as the sound's own)
    near: x.page === page && (x.section === undefined || section === undefined || x.section === section),
    run: x.run || (() => goSetting(shell, x)),
  }));
}

/** Open the page of a setting (when another is shown) and go to its control. */
export function goSetting(shell, { page, key, section, params }) {
  if (shell.onShellPage || shell.page !== page) shell.showDevicePage(page, params || {});
  if (key !== undefined && shell.page === page) shell.view?.focusParam?.(key, section);
}

export function openSearch(shell) {
  if (paletteOpen()) return paletteOpen();
  const model = shell.device?.entry.model;
  return openPalette({
    now: searchItems(shell), later: () => settingItems(shell), order: ORDER, limits: LIMITS,
    placeholder: model ? `Search ${model} pages, settings, actions, and all devices` : 'Search devices and pages',
  });
}
