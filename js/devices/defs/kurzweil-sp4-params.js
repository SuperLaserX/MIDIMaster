// The parameters of the Kurzweil SP4-7 and SP76II, and the base of the Artis's (kurzweil-artis-def.js): kurzweil-vast-params.js with the PC3's
// texts, functions, algorithms and effects, which are the same in their OSes, their own names, and only what each has:
// docs/devices/kurzweil-sp4-7.md and kurzweil-artis.md say how each was checked.
import * as D from './kurzweil-pc3-data.js';
import * as N from './kurzweil-sp4-names.js';
import { FX, FX_TEXTS } from './kurzweil-pc3-fx.js';
import { SP4 } from './kurzweil-sp4-model.js';
import { vastParams } from './kurzweil-vast-params.js';

const { HEAD, P, u16, vpsOf } = SP4; // (the layouts are the same in all of them)
const DEST = [[1, 'Local'], [6, 'MIDI'], [7, 'Local+MIDI']];
/** Of the global settings: what the unit's Global menu sets. */
const GLOBAL = ['tune', 'velmap', 'keyaction', 'fxmode', 'sysex', 'bank', 'localkbd', 'dest', 'xpc', 'xtrans'];
/** Of a zone's controllers: what its panel has. */
const HAS = /^(Pitch Wheel Up|Pitch Wheel Down|Mod Wheel|Pressure|Slider [A-E]|CC Pedal 1|Foot Switch [12])$/;
/** Of the common and zone pages: what the PC3 has and this unit does not. */
const NOT = /^(mutes|ribbon.*|z\d\.out)$/;

/** The unit moves the Aux FX channel along with the zone that had it, and takes only a zone's channel. */
const withAux = (p) => ({ ...p, set: (d, v) => { const at = HEAD + 0x1a, was = p.get(d); p.set(d, v); if (d[at] === was - 1) d[at] = v - 1; } });

/** N, M, DATA: the unit's names, model and texts; global, has: its own lists of the above; own: more for vastParams; named(p, tools): a parameter as
 *  this unit words it; inProgram(p): the same on the pages of a program; add(tools): global settings the PC3 has not. */
/** Start values by what moves each control on this panel, not by the PC3's sliders: {control: name}; the others by their number. */
export const startNames = (names) => (p) => { const cc = /^start(\d+)$/.exec(p.key)?.[1]; return cc > 2 ? { ...p, label: names[cc] ? `${names[cc]} (${cc})` : `Control ${cc}` } : p; };
export function sp4Params({ N: names = N, M = SP4, DATA = D, global = GLOBAL, has = HAS, own = { fxUnits: 10 }, named = (p) => p, inProgram = (p) => p, add = () => [] } = {}) {
  const X = vastParams({ D: DATA, N: names, FX, FX_TEXTS, M, ...own }), { tools } = X, KAM = [...tools.table(names.KEY_ACTION_MAPS)].map(([id, n]) => [id, `${id} ${n}`]);
  /** Whether the program gives a control its first value in the table of entry values: then the one in its common part does not count. */
  const inTable = (d, cc) => { const v = vpsOf(d); for (let i = 0; i < v.length; i += 4) if (v[i] === 1 && v[i + 1] === cc && v[i + 2] !== 255) return true; return false; };
  /** The three places the panel offers; another one found in the unit stays as its number. */
  const dest = (p) => ({ ...p, options: DEST, dynamic: (d, ctx) => { const now = p.get(d), at = p.dynamic(d, ctx); return at.hidden || DEST.some(([v]) => v === now) ? at : { options: [...DEST, [now, String(now)]] }; } });
  return {
    ...X,
    programParams: () => [
      ...X.programParams().filter((p) => !p.key.startsWith('pad.')).map((p) => {
        const cc = /^start(\d+)$/.exec(p.key)?.[1];
        return cc ? { ...p, dynamic: (d, ctx) => (inTable(d, Number(cc)) ? { hidden: true } : p.dynamic(d, ctx)) } : p;
      }),
      ...tools.entryRows({ at: HEAD + P.VPS + 2, many: (d) => u16(d, HEAD + P.VPS), max: P.VPS_MAX, disp: 11 }),
    ].map(inProgram),
    setupParams: () => X.setupParams().filter((p) => !NOT.test(p.key) && (!['ctl', 'sliders', 'pedals', 'switches'].includes(p.section) || p.view || has.test(p.group)))
      .map((p) => (/^z\d\.dest$/.test(p.key) ? dest(p) : /^z\d\.channel$/.test(p.key) ? withAux(p) : p.key === 'auxchan' ? { ...p, help: 'The zone\'s channel whose program brings the Aux effects. The unit takes no other channel.' } : p)).map((p) => named(p, tools)),
    masterParams: () => [...X.masterParams(), ...add(tools)].filter((p) => !['global', 'midi'].includes(p.section) || global.includes(p.key))
      .map((p) => (p.key === 'dest' ? dest(p) : p.key === 'keyaction' ? { ...tools.value(p.offset, { key: p.key, section: p.section, group: p.group, label: p.label, n: 2, choices: KAM }), help: 'How the keys feel: which kind of keyboard is built in.' } : p)).map((p) => named(p, tools)),
  };
}
