// A simulated CVP or PSR (the demo and the tests): the shared XG simulator with the insertion blocks, the master EQ and the vocal harmony of these
// units, as their Data Lists describe them. It answers with the model name, not with an identity (the documents name no identity reply).
import { xgSimulator } from './yamaha-xg-sim.js';
import { EQ_AT, insAt } from './yamaha-xg-arranger.js';

export function arrangerSimulator(X, name) {
  const couple = (key, at, data, mem) => {
    if (key === 'effects' && at === EQ_AT && data.length === 1) { mem.effects[at] = Math.min(4, data[0]); X.loadEq(mem.effects[at], mem.effects); return true; }
    if (key !== 'effects' || at < insAt(0)) return false;
    const i = Math.floor((at - insAt(0)) / 0x40), a = (at - insAt(0)) % 0x40;
    if (!a) { if (data.length > 1) { mem.effects.set(data.slice(0, 2), at); const t = X.insType(i, mem.effects); if (t) X.loadInsertion(i, t, mem.effects); } return true; }
    // a type takes parameters 1-10 at one place only
    const wide = X.isWide(X.insType(i, mem.effects));
    if (a > 1 && a < 12 && wide) return true;
    if (a >= 0x20 && (!wide || data.length < 2)) return true;
    return false;
  };
  const heard = [];
  const make = xgSimulator({ X, name, nameSize: 14, identity: [], firstKit: [127, 0, 0], firstDrumMode: 3, sharedKits: true, couple, more: (d) => {
    if (d[1] === 0x7e) return [];
    if (d[0] === 0xf0 && d[1] === 0x43 && (d[2] === 0x73 || d[2] === 0x7e)) { heard.push(d); return []; }
    return null;
  } });
  const sim = make();
  sim.heard = heard; // its own messages (style, organ flutes, harmony parts): taken, never answered
  return sim;
}
