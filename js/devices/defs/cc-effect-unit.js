// Effects units that take controllers only and cannot be read (tables of cc-unknown.js): what their editors share, and their translator.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';

const lim = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
/** Settings <-> the shared effect model. out(v): the effects of the unit, v(key) = 0-1 or undefined for "?".
 * take(set, effects): puts effects in with set(key, 0-1) and returns the kinds that it used. */
export function effectTranslator({ id, table, out, take, plain = table.plain }) {
  const clean = (o) => JSON.parse(JSON.stringify(o));
  return {
    patchKinds: ['effect'], category: () => 'none',
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'effect', name: '', effects: clean(out((k) => { const v = table.value(d, k); return v === null ? undefined : v / 127; }, d)), extra: { family: id, model: id, program: toBase64(d), match: hashBytes(d) } }),
    fromCommon(c, base) {
      const r = emptyReport(), x = c?.extra; if (x?.model === id && x.program) { const d = Uint8Array.from(base); d.set(fromBase64(x.program).subarray(0, d.length)); r.mapped.push('every setting (the same unit)'); return { data: d, report: r }; }
      const d = plain(), on = Object.entries(c?.effects ?? {}).filter(([, e]) => e && (e.level ?? 1) > 0);
      if (c?.name) r.dropped.push('Name (the unit has no names)');
      const done = on.length ? take((k, v) => { if (Number.isFinite(v)) table.set(d, k, Math.round(lim(v) * 127)); }, Object.fromEntries(on), d) : [];
      for (const [k, e] of on) (done.includes(k) ? r.approximated : r.dropped).push(`Effect ${e.type || k}`);
      return { data: d, report: tidy(r) };
    },
  };
}

/** The definition of such a unit. follows: it sends what its controls do. setup: more for unitSetup; midiNotes: lines of the MIDI page.
 * refine(page): changes the page of the table where the unit needs more than a table. */
export function effectUnit({ name, table, follows, coverage, channel, setup = [], object, refine = (o) => o, actions = [], midiNotes = [], simulate, ...more }) {
  const both = follows ? 'The unit sends its knobs too, but it cannot be read' : 'The unit has a MIDI IN only and cannot be read';
  return {
    coverage: `${coverage} ${both}: a setting is unknown ("?") until it is set here${follows ? ' or moved on the unit' : ''}. Built from the manual, not checked with the unit's own program or on hardware.`,
    fromDocs: true, deviceId: false, identity: false, minGap: 20,
    unitSetup: [{ name: 'MIDI channel', value: 'the channel on this page', need: 'everything.', required: true, ...channel }, ...setup],
    ...(follows ? {} : { linkNeeds: { reply: `a MIDI OUT, which the ${name} does not have` }, link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: ['cc', 'pc'], note: `The ${name} has a MIDI IN only: the editor sends, nothing comes back.` }) }),
    recognise: () => false, isOwn: () => false, requests: [], simulate: simulate ?? (() => table.simulate()),
    objects: [refine(table.page({ key: 'program', page: 'Program', icon: '◆', label: 'Program', unit: name, follows, actions, ...object }))],
    midiNotes, ...more,
  };
}
/** An action that sends one controller once, and with pair a second value after it. */
export const press = (table, label, title, cc, values) => ({ label, title, run: (api) => { for (const v of values) api.send([0xb0 | (table.channel(api.ctx) & 15), cc, v]); } });
