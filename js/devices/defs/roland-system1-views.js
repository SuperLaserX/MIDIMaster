// The Patch page of the SYSTEM-1 and SYSTEM-1m with the words of a PLUG-OUT.
// docs/devices/roland-system1.md, "PLUG-OUTs".
//
// The unit keeps the 112 values of a PLUG-OUT patch at the places of its own (roland-system1-data.js). What each value is for
// SH-101, SH-2, SYSTEM-100, PROMARS and SYSTEM-8: the names and ranges of the value list of Roland's own plug-in, the same list for the
// SYSTEM-1 and the SYSTEM-8 (roland-system8-plugouts.js). The texts of the values are the engine's own, from its SYSTEM-8 build:
// the SYSTEM-1 build has no texts, but its 64 stored patches are the same byte for byte and its table of limits fits the texts
// (docs/devices/roland-system1.md, "PLUG-OUTs").
import { ENGINES } from './roland-system8-plugouts.js';
import { engineParams } from './roland-system8-engines.js';
import { VIEWS } from './roland-system1-plugouts.js';
import { G } from './roland-system1-data.js';
import { SHARED } from './roland-system8.js';
import { S_PATCH } from './roland-system8-mem.js';

/** What the unit does itself, whatever engine plays: these controls stay as they are on the SYSTEM-1 page. */
const UNITS_OWN = new Set(['tempoSync', 'level', 'levelOn', 'arp', 'arpType', 'arpStep', 'scatter', 'scatterDepth', 'octave', 'hold']);
const PLAY = new Set(['CONTROL', 'Control', 'Bend / mod', 'Arpeggio / keyboard', 'More', G.arp, G.scatter, G.keys, G.level, G.play]);
/** Where the values begin that the SYSTEM-1 build of an engine reads nowhere (its code names none of them); 320: EXTEND PRM01. */
const UNREAD = { sh101: 320, sh2: 320, promars: 320, system100: 504 };
export const SECTIONS = [{ key: 'sound', label: 'Sound' }, { key: 'play', label: 'Playing' }, { key: 'rest', label: 'Not used' }];

/** The SYSTEM-8 as a PLUG-OUT: its own patch, with the words of its editor (roland-system8.js). */
const own8 = () => {
  const words = [...Array.from({ length: 64 }, (_, i) => 2 * i), ...Array.from({ length: 48 }, (_, i) => 256 + 8 * i)].map((address) => [address, SHARED.PARAMS.find((p) => p.offset === S_PATCH.compact(address))]);
  // CIRCUIT MOD (0-255 in the SYSTEM-8): the SYSTEM-1 keeps 0 or 1 there, and the engine reads it nowhere
  return { rows: words.map(([address, p]) => [/^x_|^circuit_mod$/.test(p.key) ? `(${p.label})` : p.label, address, 0, 0, p.min, p.options ? p.options.at(-1)[0] : address === 124 ? 1 : p.max]), words: words.map(([, p]) => p) };
};
/** The data of a SYSTEM-1 patch at the places of the SYSTEM-8, for texts that depend on another value (a wave on its variation). */
const at8 = (d, params) => { const out = new Uint8Array(0x300); for (const p of params) out.set(d.subarray(p.offset, p.offset + p.nibbles), S_PATCH.compact(p.address)); return out; };
/** With TEMPO SYNC on these are note lengths in every engine: the engines hold the same 25 steps of the rate (docs/devices/roland-system1.md). */
const SYNCED = new Set(['lfoRate', 'delayTime']);
const live = ({ dynamic }, params) => (dynamic ? { dynamic: (d) => { const { format, ...now } = dynamic(at8(d, params)); return now; } } : {}); // eslint-disable-line no-unused-vars -- the note lengths of TEMPO SYNC: SYNCED, below

const textsOf = ({ options, format }) => (options ? { options: options.map(([v, t]) => [v, t.trim()]) } : format ? { format } : {});

/** The parameters of a patch (the unit's own list) with the names, groups and ranges of an engine. */
export function viewParams(params, key) {
  const E = key === 'system8' ? own8() : ENGINES[VIEWS[key]], words = E.words || engineParams(E), at = new Map(E.rows.map((r, i) => [r[1], [r, words[i]]]));
  return params.map((p) => {
    if (UNITS_OWN.has(p.key)) return { ...p, section: 'play' };
    const [[name, , , , low, high], word] = at.get(p.address);
    const { options, format, dynamic, bias, control, sync, ...same } = p; // eslint-disable-line no-unused-vars
    const rest = /^\(/.test(name) || p.address >= UNREAD[key], whole = low < 0, group = rest ? 'Not used' : word.group;
    return {
      ...same, label: rest ? name.replace(/[()]/g, '') : word.label, group, section: rest ? 'rest' : PLAY.has(group) ? 'play' : 'sound',
      min: whole ? 0 : low, max: whole ? 0xffffffff : high, default: Math.min(p.default + (bias || 0), whole ? 0xffffffff : high),
      ...(rest || whole ? {} : { ...textsOf(word), ...(key === 'system8' ? live(word, params) : {}), ...(SYNCED.has(p.key) && dynamic ? { dynamic } : {}) }),
      ...(!rest && word.options ? {} : high - low > 255 || whole ? { control: 'number', input: 'number' } : { control: 'knob' }), ...(low === high ? { hidden: true } : {}),
      help: `${name.replace(/[()]/g, '')} in the value list of Roland's ${VIEWS[key]} plug-in${rest ? `. The ${VIEWS[key]} does not use it` : ''}.`,
    };
  });
}

/** The Patch object of the SYSTEM-1 for a PLUG-OUT: the same data, memory and messages, other words. */
export function plugoutView(patch, key, UNIT) {
  const name = VIEWS[key], params = viewParams(patch.params, key);
  const groups = (s) => [...new Set(params.filter((p) => p.section === s && !p.hidden).map((p) => p.group))];
  const sound = groups('sound'), play = groups('play');
  return {
    ...patch, label: `${name} patch`, params, sections: SECTIONS, layout: [...sound, ...play, 'Not used'].map((group) => ({ group })),
    groupInfo: { 'Not used': { table: true, note: `The ${name} does not use these values. The unit keeps them with the patch.` }, More: { table: true } },
    generator: { exclude: ['Not used', 'More', G.keys, G.level, 'level', 'levelOn'], parts: [...sound, ...play.filter((g) => !['More', G.keys, G.level].includes(g))].map((g) => ({ key: g, label: g, groups: [g] })) },
    note: `The patch being played, with the names of the ${name}. It is a ${name} patch only while the ${UNIT} plays one: Play a patch of a PLUG-OUT bank first.`,
    slots: {
      ...patch.slots, banks: patch.slots.banks.filter(([b]) => b >= 8),
      note: () => `Play needs the ${name} in the unit. Store these patches only for a ${name}: another PLUG-OUT uses the values its own way.`,
    },
  };
}
