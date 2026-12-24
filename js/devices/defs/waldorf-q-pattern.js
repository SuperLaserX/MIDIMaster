// Waldorf Q and Q+: the page of the step sequencer's 100 patterns.
//
// The unit has no message for one value of a pattern, only the whole pattern. Its edit buffer is the pattern of the instrument chosen
// on the unit (Pattern on the Multi page): so a pattern opened here in Multi mode is given to that instrument, and heard from then on;
// one that could not be (Sound mode) is only shown, and Store keeps the changes.

import { changedAt } from '../generic/namefield.js';

/** What the family's definition takes besides: the object, its kind of dump and the dump's steps. kit: see waldorf-q-family.js. */
export const patterns = ({ X, P }) => ({ ask, dev, unit, readMode, readMulti, readBack, oneOf, at, field, nameKeys, bank }) => {
  const { M, ID, EDIT } = X;
  const NAME = field(8, 16);
  const name = (d) => NAME.get(d).trim();
  const read = async (api, place) => X.cleanPattern((await ask(api, M.patternReq(dev(api.ctx), place), (m) => m?.id === ID.pattern && at(m.data, place))).slice(2));
  // unit.pattern: false when the pattern shown is not in the edit buffer
  const live = (d, ctx) => (unit.pattern !== false ? M.pattern(dev(ctx), EDIT, d) : []);
  const kept = readBack(ID.pattern, M.patternReq, X.cleanPattern, 0);
  const object = {
    key: 'pattern', page: 'Pattern', icon: '♫', label: 'Pattern', mainlib: false, // steps and notes, no sound
    size: X.PATTERN, init: X.initPattern, params: P.PATTERN_PARAMS, sections: P.PATTERN_TABS, layout: P.PATTERN_LAYOUT, groupInfo: P.PATTERN_INFO, cols: 3, namesFrom: [], fetchOnOpen: false,
    note: 'The step sequencer. A pattern opened in Multi mode goes to the instrument selected on the unit, and changes play at once; in Sound mode only Store sends them.',
    name, setName: (d, n) => NAME.set(d, n),
    nameField: { ...NAME, keys: nameKeys(16), send: (d, ctx, before) => (changedAt(d, before, 8, 16).length ? live(d, ctx) : []) },
    fetch: async (api) => {
      const v = await readMode(api);
      if (!(v & 1) || !(await readMulti(api, EDIT))[X.instAt(v >> 1) + 11]) throw new Error('The instrument selected on the unit plays no pattern now. Open a stored one under Patterns.');
      unit.pattern = true;
      return read(api, EDIT);
    },
    sendParam: (_p, _v, d, ctx) => live(d, ctx),
    toSyx: (d, ctx) => M.pattern(dev(ctx), EDIT, d),
    fromSyx: oneOf(ID.pattern, X.cleanPattern),
    receive: (raw) => { const m = X.parse(raw); return m?.id === ID.pattern && at(m.data, EDIT) ? X.cleanPattern(m.data.slice(2)) : null; },
    actions: [{ label: 'Init', title: 'The unit\'s own starting pattern', run: (api) => { const d = X.initPattern(); api.setData(d); api.send(live(d, api.ctx)); } }],
    slots: {
      label: 'Patterns', banks: [[0, 'Patterns']], count: 100, slotLabel: (b, i) => X.patternSlot(b, i + 1), name, writable: () => true, autoNames: [0],
      recall: () => null,
      fetchName: async (api, _b, i) => name(await read(api, [0, i + 1])),
      play: async (api, b, i) => { await object.slots.fetch(api, b, i); },
      fetch: async (api, _b, i) => {
        const d = await read(api, [0, i + 1]);
        const v = await readMode(api);
        unit.pattern = !!(v & 1);
        if (unit.pattern) { api.ctx.loaded?.delete?.('multi'); api.send(M.multiParam(dev(api.ctx), X.instAt(v >> 1) + 11, i + 1)); }
        return d;
      },
      store: (_b, i, ctx, d) => M.pattern(dev(ctx), [0, i + 1], d),
      stored: (api, b, i, d) => kept(api, b, i + 1, d),
    },
  };
  return {
    objects: [object],
    kinds: { [ID.pattern]: { object: 'pattern', label: 'Pattern', slot: X.patternSlot, clean: X.cleanPattern, name, ask: M.patternReq, req: ID.patternReq, inUnit: 0 } },
    dump: () => bank(ID.pattern, 0, 100, 'Patterns', {}, 1),
  };
};
