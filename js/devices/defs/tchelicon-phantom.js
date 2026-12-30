// Phantom power (48 V) of the TC-Helicon units: some microphones do not take it. It changes only from its own control, with a question
// when it goes on. Undo, redo, compare and a pasted card leave it as it is; a whole setup that a change brings along never switches it on,
// and the questions of a setup or a file say when it has it on. See docs/devices/tchelicon-voicelive2.md.
import { confirmDialog } from '../../core/ui/dom.js';
import { sendOut } from '../generic/objects.js';

/** The setting that switches phantom power: a switch of its own, or the type of the microphone. The unit's program gives power for every microphone type but the dynamic one; the SingThing only for CONDENSER. */
const setting = (params) => { const own = params.find((p) => p.label === 'Phantom power'); if (own) return [own, own.options.filter(([, t]) => !/^off$/i.test(t)).map(([v]) => v)]; const type = params.find((p) => p.options?.some(([, t]) => /^CONDENSER( MIC)?$/i.test(t))); return type ? [type, type.options.filter(([, t]) => /^CONDENSER$/i.test(t) || (/MIC$/i.test(t) && !/^(DYNAMIC|HEADPHONE)/i.test(t))).map(([v]) => v)] : [null, []]; };

/** unit: the state of the editor ({g, power}). plain(p, d, ctx): the message of a change. */
export function phantomGuard(unit, params, plain, ask = confirmDialog, send = sendOut) {
  const [p, on] = setting(params); if (!p) return { on: () => false, says: () => '', hold: () => {}, live: () => undefined, note: () => {}, opened: () => {} };
  const { get, set } = p, before = new WeakMap(), powers = (v) => on.includes(v), has = (d) => !!d && powers(get(d));
  p.set = (d, v) => { before.set(d, get(d)); return set(d, v); };
  /** The value in the editor and in all it compares with, so no step of undo has it. */
  const settle = (g, v) => { const E = g?.edits?.setup; for (const d of [E?.cur, E?.base, E?.unit, E?.compare?.edited]) if (d) set(d, v); };
  async function askOn(g, v, ctx) {
    await null; g.emit?.('object', 'setup'); // the page shows the old value until the answer
    const name = p.options.find(([x]) => x === v)?.[1], yes = await ask('Phantom power', `${p.label === 'Phantom power' ? 'This' : `"${name}"`} puts 48 volts on the microphone input. Some microphones do not take it. Turn the loudspeakers down first.`, 'Switch on', true);
    const d = g.objectData?.setup; if (g.destroyed || !d) return;
    if (yes && g.connected) { set(d, v); settle(g, v); unit.power = v; send(g, plain(p, d, ctx), `setup:${p.id}`); g.keepSoon?.(); } g.emit?.('object', 'setup');
  }
  return {
    on: has, says: (d) => (has(d) ? ' It has phantom power (48 V) on: some microphones do not take it.' : ''), powers: (id, v) => id === p.id && powers(v),
    /** What the unit has now: read from it, or sent after a question. */
    note: (d) => { unit.power = get(d); },
    opened: (g) => { unit.g = g; unit.power = undefined; },
    /** Before a whole setup that goes along with another change. */
    hold: (d) => { if (has(d) && !powers(unit.power)) set(d, unit.power ?? p.options.find(([v]) => !powers(v))[0]); },
    /** The messages of a change of this setting, or undefined: send it as every other. from: the data before a step of undo, redo or compare, or before a paste. */
    live(q, d, ctx, from) {
      const g = unit.g; if (q.key !== p.key || !g?.connected) return undefined; const v = get(d), was = from ? get(from) : before.get(d) ?? v;
      if (powers(v) === powers(was) && (!powers(v) || powers(unit.power))) { unit.power = v; return undefined; }
      if (from) { set(d, was); queueMicrotask(() => settle(g, was)); return []; }
      if (!powers(v)) { settle(g, v); unit.power = v; return undefined; } set(d, was); askOn(g, v, ctx); return [];
    },
  };
}
