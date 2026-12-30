// The devices planned beside those with an editor, and the counts of the front page. Its own file, because the researched
// list is large and the front page draws the editors without it: js/shell/home.js loads this file after the first paint.

import { DEVICES } from '../devices/registry.js';
import { listedOnly } from '../devices/engines.js';
import { hardwareVerified, verifiedLine } from '../devices/verified.js';
import { isFullEditor, firmwareHold } from '../devices/levels.js';
import { RESEARCHED, LEFT_OUT } from '../devices/researched.js';

export { hardwareVerified, verifiedLine, isFullEditor, firmwareHold }; // for the marks of the front page

/**
 * Front page counts, always current (the registry, and js/devices/researched.js from the researched device list).
 * editors: app devices with an editor. planned: every other device MIDIMaster means to support: the researched MIDI
 * devices without an editor (those whose firmware is still wanted too) and the app's MIDI devices without an editor
 * that no researched device stands for; never the devices kept out of the list (no MIDI, only controllers, audio and
 * MIDI interfaces, mixers, sequencers, recorders, music computers) nor the catalog's unidentified firmware entries.
 * wanted: planned devices whose firmware is still wanted. midi / total: the app catalog (devices with MIDI, all).
 * verified: editors checked on a real unit (levels.js HARDWARE_VERIFIED, the "Hardware verified" tag).
 * The README (tools/readme_devices.mjs) lists the same planned devices through plannedDevices.
 */
export function deviceCounts(list = DEVICES, researched = RESEARCHED, leftOut = LEFT_OUT) {
  const hasEditor = (d) => !!d && !!d.hasDef;
  const { fromList, fromApp } = plannedDevices(list, researched, leftOut);
  list = listedOnly(list); // the engines of a unit are inside its editor (engines.js)
  return {
    editors: list.filter(hasEditor).length,
    verified: list.filter((d) => hasEditor(d) && hardwareVerified(d.id)).length,
    planned: fromList.length + fromApp.length,
    wanted: fromList.filter((r) => !r[3]).length,
    researched: researched.length,
    midi: list.filter((d) => d.openable).length,
    total: list.length,
  };
}

/**
 * The planned devices behind deviceCounts: fromList, the researched rows ([id, maker, model, firmware in the
 * collection (1/0), app catalog ids, type]) without an editor; fromApp, the app's MIDI devices without an editor that no
 * researched row stands for.
 */
export function plannedDevices(list = DEVICES, researched = RESEARCHED, leftOut = LEFT_OUT) {
  const hasEditor = (d) => !!d && !!d.hasDef;
  const byId = new Map(list.map((d) => [d.id, d]));
  const covered = new Set(researched.flatMap((r) => r[4] || []));
  const skip = new Set(leftOut);
  const fromList = researched.filter((r) => !(r[4] || []).some((id) => hasEditor(byId.get(id))));
  const fromApp = list.filter((d) => d.openable && !hasEditor(d) && !covered.has(d.id) && !skip.has(d.id)
    && d.maker !== 'Unknown' && !/unidentified/i.test(d.model));
  return { fromList, fromApp };
}

/**
 * What the front page lists: listed, every device that deviceCounts counts (the editors, and one row per planned
 * device), and others, the app's MIDI devices that get no editor (controllers, interfaces, unidentified firmware, a
 * second name of a device listed). A planned device the app has opens the generic MIDI tools; one known from the
 * research alone has `openable: false`. planned: true on every planned row; wanted: its firmware is not here yet;
 * also: more names a search finds it by; family: where the type does not say it (devices/families.js).
 */
export function listedDevices(list = DEVICES, researched = RESEARCHED, leftOut = LEFT_OUT) {
  const { fromList, fromApp } = plannedDevices(list, researched, leftOut);
  const byId = new Map(list.map((d) => [d.id, d]));
  const editors = listedOnly(list).filter((d) => d.openable && d.hasDef);
  const shown = new Set([...editors, ...fromApp].map((d) => d.id));
  const rows = fromList.map(([id, maker, model, have, ids, type]) => {
    const own = (ids || []).map((x) => byId.get(x)).filter(Boolean), app = own.find((d) => d.openable);
    if (app) shown.add(app.id);
    const more = { maker, model, title: `${maker} ${model}`, planned: true, wanted: !have, also: own.map((d) => d.title).join(' ') };
    return app ? { ...app, ...more } : { id, type: type === 'wks' ? 'syn' : type || 'oth', family: type === 'wks' ? 'workstation' : undefined, openable: false, archives: [], ...more };
  });
  return {
    listed: [...editors, ...rows, ...fromApp.map((d) => ({ ...d, planned: true }))],
    others: listedOnly(list).filter((d) => d.openable && !shown.has(d.id)),
  };
}

/** "x devices with an editor. y devices planned." */
export const countsText = (c = deviceCounts()) => `${c.editors} devices with an editor. ${c.planned} devices planned.`;

/** The counts' tooltip: what "planned" covers. */
export const countsTitle = (c = deviceCounts()) => `Planned: every other MIDI device researched for MIDIMaster, `
  + `including ${c.wanted} whose firmware is still wanted (${c.editors + c.planned} devices in all). `
  + 'Those with a bright name in the list open the generic MIDI tools until their editor is built.';
