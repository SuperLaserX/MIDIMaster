// Devices that hold several engines: the unit is one entry of every list, and its engines are chosen inside its editor.
//
// ENGINES: host id -> { own: the name of the unit's own engine, engines: [{key, label, id?, model?, name?, note?}] }
//   id     the engine has a definition of its own. Its id stays valid everywhere (Branch and Head Library, mappings,
//          translations, old links): `#/d/<id>` opens the host at that engine.
//   (none) the engine is another view of the host's own definition: the device setting `engine` holds the key, and
//          def.variant(settings) gives the definition with the words of that engine.
//   model, name   what the unit itself reports (def.engines.find): an engine is recognised by its model number and its name
//   always  the unit has them all; onAsk  listed only when the unit reports one, or with "Show all engines"
//   ownIds  each engine has its own device ID, so none is taken over
//   ownPort (of an engine) it listens to a MIDI port of its own: the ports of the unit are not taken over, nor its ports by the unit
//
// def.engines (on the host and on its engines): { find(g) -> Promise<{places, running?, text?} | null>, needs?, note? }
//   places   [{place: 'PLUG-OUT 1', bank?, model, name, version, empty}]: what is installed, in the unit's order; null: no answer
//   running  the key of the engine the unit runs now ('' = its own), for a unit that runs one at a time
//   Reads only. The generic module asks once after connecting (module.js loadStandard); the shell keeps the answer while
//   the same port is open (js/shell/app.js).
//
// This file imports nothing: the start page reads it before the large files.

const roland8 = (key, label, model) => ({ key, label, model, name: label, id: `roland-system8-${key}` });
const roland1 = [['sh101', 'SH-101', 1], ['sh2', 'SH-2', 2], ['system100', 'SYSTEM-100', 3], ['promars', 'PROMARS', 4], ['system8', 'SYSTEM-8', 5]].map(([key, label, model]) => ({ key, label, model, name: label }));
const cards = [{ key: 'vc1', label: 'VC-1 (D-50)', id: 'roland-vsynth-xt-vc1' }, { key: 'vc2', label: 'VC-2 (Vocal Designer)', id: 'roland-vsynth-xt-vc2' }];
/** Yamaha's plug-in board PLG100-XG: a whole tone generator with 16 parts. The other boards are pages of the unit's own editor. */
const plgXg = (note, ownPort) => [{ key: 'plgxg', label: 'PLG100-XG', id: 'yamaha-plg100xg', note: `Made from the board's manual, not checked with the board. ${note}`, ...(ownPort ? { ownPort } : {}) }];

export const ENGINES = {
  'roland-system8': {
    own: 'SYSTEM-8', engines: [roland8('jupiter8', 'JUPITER-8', 6), roland8('sh101', 'SH-101', 1), roland8('juno106', 'JUNO-106', 7), roland8('jx3p', 'JX-3P', 8),
      roland8('juno60', 'JUNO-60', 10), roland8('jupiter4', 'JUPITER-4', 11), roland8('promars', 'PROMARS', 4), roland8('sh2', 'SH-2', 2), roland8('system100', 'SYSTEM-100', 3)],
  },
  'roland-system1': { own: 'SYSTEM-1', engines: roland1 },
  'roland-system1m': { own: 'SYSTEM-1m', engines: roland1 },
  // three applications in every XT; it runs one at a time
  'roland-vsynth-xt': { own: 'V-Synth', always: true, ownIds: true, engines: cards },
  // one program at a time, and no message tells which one
  'soundart-chameleon': { own: 'Australis', always: true, engines: [{ key: 'amp', label: 'Amp-O-Matic' }] },
  // the VC-1 and VC-2 were cards for the first V-Synth
  'roland-vsynth': { own: 'V-Synth', onAsk: true, ownIds: true, engines: cards.map((e) => ({ ...e, note: 'Checked on the V-Synth XT only.' })) },
  // the units whose own manuals name the board; no message tells whether it is fitted
  'yamaha-motif-es': { own: 'Motif ES', onAsk: true, ownIds: true, engines: plgXg('The board has a MIDI port of its own: select that port on the Connect page.', true) },
  'yamaha-motif-es-rack': { own: 'Motif ES Rack', onAsk: true, ownIds: true, engines: plgXg('The board has a MIDI port of its own: select that port on the Connect page.', true) },
  'yamaha-s90es': { own: 'S90 ES', onAsk: true, ownIds: true, engines: plgXg('The board has a MIDI port of its own: select that port on the Connect page.', true) },
  'yamaha-s90': { own: 'S90', onAsk: true, ownIds: true, engines: plgXg('The board has a MIDI port of its own: select that port on the Connect page.', true) },
  'yamaha-motif-rack': { own: 'MOTIF-RACK', onAsk: true, ownIds: true, engines: plgXg('The board has a MIDI port of its own: select that port on the Connect page.', true) },
  'yamaha-cs6x': { own: 'CS6x', onAsk: true, ownIds: true, engines: plgXg('It listens to the MIDI port of the unit, in Performance mode.') },
  'yamaha-cs6r': { own: 'CS6R', onAsk: true, ownIds: true, engines: plgXg('It listens to the MIDI port of the unit, in Performance mode.') },
  'yamaha-s80': { own: 'S80', onAsk: true, ownIds: true, engines: plgXg('It listens to the MIDI port of the unit, in Performance mode.') },
};

const HOST = new Map(); // engine id -> the host that lists it (the first that names it)
for (const [host, { engines }] of Object.entries(ENGINES)) for (const e of engines) if (e.id && !HOST.has(e.id)) HOST.set(e.id, host);

/** The device an engine belongs to, or null: `id` is a device of its own. */
export const hostOf = (id) => HOST.get(id) || null;
/** The id that stands in lists for `id`: its host's, or itself. */
export const listedId = (id) => HOST.get(id) || id;
/** The same ids for a list: each host once, in the order of the list. */
export const listedIds = (ids) => [...new Set((ids || []).map(listedId))];
/** The devices a list shows: the engines are inside their hosts. */
export const listedOnly = (devices) => devices.filter((d) => !HOST.has(d.id));
/** The table's entry of a host, or null. */
export const enginesOf = (host) => (Object.hasOwn(ENGINES, host) ? ENGINES[host] : null);
/** The engine `id` is, under `host` (default: its own): {key, label ...} or null. */
export const engineOf = (id, host = hostOf(id)) => enginesOf(host)?.engines.find((e) => e.id === id) || null;

/** The engine of a table that a unit's record names: number and name must agree. */
const same = (a, b) => String(a || '').trim().toUpperCase() === String(b || '').trim().toUpperCase();
export const engineFor = (host, rec) => enginesOf(host)?.engines.find((e) => e.model !== undefined && e.model === rec?.model && same(e.name, rec?.name)) || null;

/**
 * What the choice of engine offers: { list: [{value, key, id?, label, place?, bank?, off?, note?}], current: value, reason, canShowAll }.
 * found: def.engines.find's answer, or null (not asked, no answer). current: {key, place?} of the engine shown ('' the unit's own).
 * all: "Show all engines". why: the line shown when there is no answer.
 */
export function engineChoices(host, { found = null, current = '', place = null, all = false, demo = false, connected = false } = {}) {
  const t = enginesOf(host);
  if (!t) return null;
  const list = [{ value: '', key: '', label: t.own }], has = new Set(['']);
  let odd = false;
  for (const p of found?.places || []) {
    if (p.empty) continue;
    const e = engineFor(host, p);
    if (!e) odd = true;
    list.push(e ? { value: `${e.key}@${p.place}`, key: e.key, id: e.id, label: `${p.place}: ${e.label}`, place: p.place, bank: p.bank, note: e.note }
      : { value: `?@${p.place}`, key: null, label: `${p.place}: ${p.name || `model ${p.model}`} (no editor)`, place: p.place, off: true });
    if (e) has.add(e.key);
  }
  if (found?.running) has.add(found.running);
  const known = !!(found?.places || found?.running !== undefined);
  const showAll = all || odd || !!t.always || (!known && !t.onAsk);
  for (const e of t.engines) {
    if (list.some((x) => x.key === e.key)) continue;
    if (!showAll && e.key !== current && !has.has(e.key)) continue;
    list.push({ value: e.key, key: e.key, id: e.id, label: `${e.label}${known && found.places && !has.has(e.key) ? ' (not installed)' : ''}`, note: e.note, ...(e.ownPort ? { ownPort: true } : {}) });
  }
  const at = list.find((x) => x.key === current && (!place || x.place === place)) || list.find((x) => x.key === current) || list[0];
  const reason = t.onAsk && !showAll ? '' : known ? found.text || '' : demo ? 'Demo mode: all engines are listed.' : connected ? 'The unit did not say what is installed: all engines are listed.' : 'No unit connected: all engines are listed.';
  return { list, current: at.value, reason, canShowAll: (known || !!t.onAsk) && !odd && !t.always };
}

/** The line when the unit runs another engine than the page shown, or ''. */
export function runningNote(host, found, current, model) {
  const t = enginesOf(host);
  if (!t || found?.running === undefined || found.running === current) return '';
  const name = (k) => (k ? t.engines.find((e) => e.key === k)?.label : t.own) || k;
  return `The ${model} runs ${name(found.running)}. Select ${name(current)} on its V-CARD screen to use this page.`;
}
