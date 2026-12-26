// A complete dump that the definition reads piece by piece (def.completeDump without the steps of fulldump.js: which programs
// there are comes from the unit's own tables). A piece that does not come no longer ends the whole dump: what arrived is
// saved, and "Read the missing parts" asks for the rest later, as with the usual dump (dumpparts.js).
//
// The definition gives one spec for both:
//   completeDump: (g) => partsDump(g, spec(g)),  missingParts: (g, entry) => partsDump(g, spec(g), entry)
// spec = { text (the job's card), name (of the entry; the time is added), notes, what ('the user programs'), empty (the error
//   when there is nothing to save), around (optional: async (run) => run(), e.g. to put the sound back afterwards),
//   whole (optional: called when nothing is missing), plan: async (io) => [{ label, read: async () => bytes, or null when the place is empty }] }. Labels are unique and the
//   same each time: they name the pieces in a later read.
import { toast } from '../../core/ui/dom.js';
import { startTransfer, savedActions, keepMissing, elapsedText } from './dumpjob.js';
import { gapsOf, dumpMeta, dumpFamily, missingOf, stepKeys } from './dumpparts.js';

const MOST_SILENT = 3; // so many pieces in a row without an answer: the unit is gone, the others are not asked for

export function partsDump(g, spec, entry = null) {
  const model = g.entry.model, lib = g.host.library;
  return startTransfer(g, {
    title: entry ? 'Read of the missing parts' : 'Complete dump', text: entry ? '' : spec.text, direction: 'read', exclusive: false, hold: false,
    done: () => null, // (told here, with what is missing)
    run: async (io) => {
      const t0 = performance.now(), took = () => elapsedText(performance.now() - t0);
      const stop = () => { if (io.signal.aborted) throw new Error('Stopped.'); };
      const family = async () => dumpFamily(await lib.list(g.entry.id), entry);
      const results = [];
      let steps = [], first = null;
      await (spec.around || ((run) => run()))(async () => {
        steps = await spec.plan(io);
        const want = entry && new Set(missingOf(await family()).map((x) => x.key));
        const now = entry ? steps.filter((s) => want.has(s.label)) : steps;
        let silent = 0;
        for (const [i, step] of now.entries()) {
          stop();
          if (silent >= MOST_SILENT) break;
          io.progress(i, now.length, step.label);
          try {
            const bytes = await step.read();
            silent = 0;
            if (!bytes) { step.silentOk = true; results.push({ step, label: step.label, messages: [], count: 0 }); continue; } // an empty place
            const m = Uint8Array.from(bytes);
            io.tally(m.length);
            results.push({ step, label: step.label, messages: [m], count: 1 });
          } catch (err) {
            stop();
            first ??= err;
            silent = err?.refused ? 0 : silent + 1;
            results.push({ step, label: step.label, messages: [], count: 0, refused: err?.refused || '' });
          }
        }
      });
      stop();
      const got = results.filter((r) => r.count), size = got.reduce((n, r) => n + r.messages[0].length, 0);
      const gaps = gapsOf(steps, results);
      if (entry) { await keepMissing(g, { family, steps, results, still: gaps, took: took() }); return size; }
      if (!got.length) throw first || new Error(spec.empty || 'There is nothing to save.');
      const bytes = new Uint8Array(size);
      let at = 0;
      for (const r of got) { bytes.set(r.messages[0], at); at += r.messages[0].length; }
      const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      const [dump] = dumpMeta([{ bank: null, results: got }], gaps, stepKeys(steps), run);
      const e = { device: g.entry.id, name: `${spec.name} ${new Date().toLocaleString()}`, bytes, kind: 'sysex', notes: spec.notes || '', dump };
      e.id = await lib.put(e);
      g.emit?.('library');
      if (!gaps.length) spec.whole?.();
      const n = gaps.length, names = gaps.slice(0, 3).map((x) => x.label).join(', ');
      if (n) toast(`${model} read (${took()}): ${spec.what} are in the Branch Library, but ${n} part${n === 1 ? ' is' : 's are'} missing: ${names}${n > 3 ? ' ...' : ''}.`, 'warn', 12000, { actions: savedActions(g, [e], true) });
      else toast(`${model} read (${took()}): ${spec.what} are in the Branch Library.`, 'good', 5000);
      return size;
    },
  });
}
