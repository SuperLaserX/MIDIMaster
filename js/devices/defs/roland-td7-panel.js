// The Bulk Dump that is started on the panel of a TD-7, as a way into the pages. Its manual says in one place that the unit sends its data only that way, in
// another that it answers requests. So the editor asks, and what it saw of the unit's memory stands in when no answer comes.
//   const W = panelWay({ M, unit, how, seen(g, key, n, data) }); tdEditor({ ..., panel: W }); def.opened = W.opened; def.completeDump = W.completeDump
import { startCapture } from '../generic/dumpjob.js';
import { dialog, h, toast } from '../../core/ui/dom.js';

const QUIET = 4000, PATIENCE = 180000, SETTLE = 300, same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);

export function panelWay({ M, unit, how, seen }) {
  const states = new WeakMap(), ALONE = `Start Bulk Dump on the ${unit}: ${how}. The pages take what comes.`;
  /** kept: Map 'key n' -> { key, n, data, has, whole } as seen on the cable in both directions; silent: the last request had no answer. */
  const of = (g) => { const at = g.loadedKeys ?? g; if (!states.has(at)) states.set(at, { kept: new Map(), silent: false, fresh: new Set(), timer: null }); return states.get(at); };
  function keep(st, raw) {
    const p = M.parse(raw); if (!p) return null;
    const id = `${p.key} ${p.n}`, size = M.objects[p.key].size, o = st.kept.get(id) ?? { key: p.key, n: p.n, data: new Uint8Array(size), has: new Set(), whole: false };
    o.data.set(p.data, p.at); if (!o.whole) { p.data.forEach((_, i) => o.has.add(p.at + i)); o.whole = o.has.size === size; }
    st.kept.set(id, o); return id;
  }
  const whole = (g, key, n) => { const o = of(g).kept.get(`${key} ${n}`); return o?.whole ? o.data.slice() : null; };
  /** What came without a request, once it pauses: into the lists and the pages. */
  function settle(g) {
    const st = of(g), ids = [...st.fresh]; st.fresh.clear(); st.timer = null; if (g.destroyed) return;
    for (const id of ids) { const o = st.kept.get(id); if (o?.whole) seen(g, o.key, o.n, o.data.slice()); }
  }
  return {
    ALONE,
    /** The object as it was seen, when the unit is known not to answer; else null: ask. */
    before: (g, key, n) => (of(g).silent ? whole(g, key, n) : null),
    answered: (g) => { of(g).silent = false; },
    /** A request failed with err: the object as it was seen, or an error that says what to do. */
    instead(g, key, n, err) {
      if (err?.cancelled || err?.cutOff || err?.refused || !/^no reply/i.test(err?.message ?? '')) throw err;
      of(g).silent = true; const d = whole(g, key, n); if (d) return d;
      throw new Error(`The ${unit} did not answer. ${ALONE}`);
    },
    opened(g) {
      if (!g.transport?.on) return; const st = of(g);
      const offs = [
        g.transport.on('traffic', (e) => { if (e.data?.[0] === 0xf0) keep(st, e.data); }),
        g.transport.on('connection', () => { st.silent = false; }),
        g.client.on('unsolicited', (_m, raw) => { const p = M.parse(Uint8Array.from(raw)); if (!p) return; st.fresh.add(`${p.key} ${p.n}`); clearTimeout(st.timer); st.timer = setTimeout(() => settle(g), SETTLE); }),
      ];
      g.offs?.push(...offs, () => clearTimeout(st.timer));
    },
    async completeDump(g, { standard }) {
      if (g.job) { toast(`A ${g.job.title.toLowerCase()} is running. Wait for it, or stop it first.`, 'warn'); return; }
      const { silent } = of(g);
      const way = await dialog('Complete dump', h('div.col',
        h('p.small', silent ? `The ${unit} did not answer the last request. Start the dump on its panel.` : `The editor can ask for everything. If the ${unit} does not answer, start the dump on its panel.`),
        h('p.small', `On the panel: ${how}.`)),
      [{ label: 'Cancel', value: null }, { label: 'Ask for it', value: 'ask', primary: !silent }, { label: 'I start it on the panel', value: 'panel', primary: silent }]);
      if (way === 'ask') { await standard(); return; }
      if (way !== 'panel') return;
      if (!g.connected) { toast('First select the MIDI ports on the Connect page.', 'warn'); return; }
      startCapture(g, {
        name: 'Complete dump', notes: 'bulk dump started on the panel', quiet: QUIET, patience: PATIENCE,
        text: `On the ${unit} now: ${how}. Recording stops ${QUIET / 1000} s after the last message. If nothing arrives in ${PATIENCE / 60000} minutes, it ends.`,
      });
    },
  };
}
