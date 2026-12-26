// The groups of the sidebar for an open device (U12): what a page is for, from its key and its name. A page record can
// say it itself (group: 'sounds' | 'patterns' | 'unit' | 'library' | 'tools'). Connect, the first page, stands alone.

export const NAV_GROUPS = [['sounds', 'Sounds'], ['patterns', 'Patterns'], ['unit', 'Unit'], ['library', 'Library'], ['tools', 'Tools']];

const TOOL_KEYS = new Set(['inputs', 'console', 'monitor']);
const LIBRARY_KEYS = new Set(['librarian', 'samples']);
// [group, the names of its pages]; the first that fits; the rest are sounds
const STORED = /^(set-?ups?|masters?|favou?rites)$/i; // with memory places of their own these are sounds to pick, not settings of the unit
const RULES = [
  ['sounds', /^(wave sequences?|(kit|effects|patch) chains|live sets|melody and chord|chord( (memory|form|set))?|chords)$/i],
  ['patterns', /\b(patterns?|songs?|sequences?|sequencer|sequence list|phrases?|arp|arpeggios?|arpeggiators?|tracks?|beats?|rps|styles?|motion|mutes|cue lists?|chains?|steps|recorder|clip)\b/i],
  ['library', /^(samples|disk.*|zip disk|mididisk|(sample|sound|object|pattern|patch) files?|files|card|usb memory|usb link|drive|tape|user data|bin map)$/i],
  ['unit', /^(system.*|globals?|global (and|&) .*|global sets|poly global|master( (and|&) midi)?|set-?up|settings|unit.*|utilit(y|ies)|play settings|configuration|function( data)?|general|screen|main|midi( .*)?|midi channels|.* channels|channels|(whole )?memory( settings)?|controller numbers|cc numbers|controls?|quick settings|category (names|buttons)|panel state|remote( control)?|pans|outputs|cv and gate|triggers|drum inputs|audio triggers|mode|operation|favou?rites|(all programs|program (map|maps|list|table|changes?|change)|performance map|midi program map))$/i],
  ['unit', /\b(tunings?|intonation|temperament|scales|octaves?|(velocity|pressure|tuning) (maps?|tables?|curves?|patterns)|channel pressure|system)\b|^micro ?tun/i],
];

/** The group of a page. */
export function navGroup({ key = '', label = '', group, stored = false } = {}) {
  if (group && NAV_GROUPS.some(([k]) => k === group)) return group;
  if (TOOL_KEYS.has(key) || /-generator$|^generator$/.test(key)) return 'tools';
  if (LIBRARY_KEYS.has(key)) return 'library';
  if (/-channels$/.test(key)) return 'unit';
  if (/^groove-/.test(key)) return 'patterns';
  if (stored && STORED.test(label.trim())) return 'sounds';
  return RULES.find(([, re]) => re.test(label.trim()))?.[0] || 'sounds';
}

/**
 * The pages after the first in their groups: [{key, label, pages}], each in the order of the device. Sounds and
 * Patterns: the one the device has first is first (a groovebox starts with its patterns). Library and Tools are always
 * there: the shell adds its own entries to them.
 */
export function navGroups(pages) {
  const list = pages.slice(1).map((p) => [navGroup(p), p]);
  const lead = list.find(([g]) => g === 'sounds' || g === 'patterns')?.[0];
  const order = [...NAV_GROUPS].sort((a, b) => (b[0] === lead ? 1 : 0) - (a[0] === lead ? 1 : 0));
  return order.map(([key, label]) => ({ key, label, pages: list.filter(([g]) => g === key).map(([, p]) => p) }))
    .filter((g) => g.pages.length || g.key === 'library' || g.key === 'tools');
}
