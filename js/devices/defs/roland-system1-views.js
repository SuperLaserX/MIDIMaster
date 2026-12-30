// The Patch page of the SYSTEM-1 and SYSTEM-1m with the words of a PLUG-OUT.
// docs/devices/roland-system1.md, "PLUG-OUTs".
//
// The unit keeps the 112 values of a PLUG-OUT patch at the places of its own (roland-system1-data.js). What each value is for
// SH-101, SH-2, SYSTEM-100 and PROMARS: the names and ranges of the value list of Roland's own plug-in, the same list for the
// SYSTEM-1 and the SYSTEM-8 (roland-system8-plugouts.js). The unit itself gives no words for them, so a value whose text is not
// known shows as a number.
import { ENGINES } from './roland-system8-plugouts.js';
import { engineParams } from './roland-system8-engines.js';
import { VIEWS } from './roland-system1-plugouts.js';
import { G } from './roland-system1-data.js';

/** What the unit does itself, whatever engine plays: these controls stay as they are on the SYSTEM-1 page. */
const UNITS_OWN = new Set(['tempoSync', 'level', 'levelOn', 'arp', 'arpType', 'arpStep', 'scatter', 'scatterDepth', 'octave', 'hold']);
const PLAY = new Set(['CONTROL', 'Bend / mod', 'More', G.arp, G.scatter, G.keys, G.level, G.play]);
export const SECTIONS = [{ key: 'sound', label: 'Sound' }, { key: 'play', label: 'Playing' }, { key: 'rest', label: 'Not used' }];

/** The parameters of a patch (the unit's own list) with the names, groups and ranges of an engine. */
export function viewParams(params, key) {
  const E = ENGINES[VIEWS[key]], words = engineParams(E), at = new Map(E.rows.map((r, i) => [r[1], [r, words[i]]]));
  return params.map((p) => {
    if (UNITS_OWN.has(p.key)) return { ...p, section: 'play' };
    const [[name, , , , low, high], word] = at.get(p.address);
    const { options, format, dynamic, bias, control, sync, ...same } = p; // eslint-disable-line no-unused-vars
    const rest = /^\(/.test(name), whole = low < 0, group = rest ? 'Not used' : word.group;
    return {
      ...same, label: rest ? name.replace(/[()]/g, '') : word.label, group, section: rest ? 'rest' : PLAY.has(group) ? 'play' : 'sound',
      min: whole ? 0 : low, max: whole ? 0xffffffff : high, default: Math.min(p.default + (bias || 0), whole ? 0xffffffff : high),
      ...(high - low > 255 || whole ? { control: 'number', input: 'number' } : { control: 'knob' }), ...(low === high ? { hidden: true } : {}),
      help: `${name.replace(/[()]/g, '')} in the value list of Roland's ${VIEWS[key]} plug-in${rest ? `, which marks it as not used by the ${VIEWS[key]}` : ''}.`,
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
    note: `The patch being played, with the names of the ${name}. It is a ${name} patch only while the ${UNIT} plays one: Play a patch of a PLUG-OUT bank first. Numbers: the unit gives no texts for them.`,
    slots: {
      ...patch.slots, banks: patch.slots.banks.filter(([b]) => b >= 8),
      note: () => `Play needs the ${name} in the unit. Store these patches only for a ${name}: another PLUG-OUT uses the values its own way.`,
    },
  };
}
