// Icons: Font Awesome Free (bundled in vendor/icons, see vendor/icons/sync-icons.mjs) shown with
// Web Awesome's <wa-icon>. Pages and docks name their icon with a symbol (icon: '◆'); this is the one
// place those symbols become icons, so device definitions never name icons themselves.

import { h } from './dom.js';

/** The symbols pages and docks use, and the icon each stands for. One icon for one meaning: no two symbols share
 *  an icon, and no two look alike at 16 px (tests/polish-ui2.test.js, tests/page-icons.test.js). Only bundled icons (vendor/icons/sync-icons.mjs). */
export const GLYPH_ICONS = {
  '◉': 'plug', // Connect
  '◆': 'sliders', // an object editor (patch, voice, performance...)
  '◇': 'table-list', // parameters, other settings pages
  '▦': 'table-cells-large', // galleries (every value of a parameter as a picture)
  '⇶': 'layer-group', // MIDI channels of a multitimbral device
  '♪': 'gauge-high', // controllers (a dial; '◆' has the sliders)
  '♫': 'music', // patterns, songs
  '⇆': 'right-left', // input mappings
  '⇄': 'sort', // program changes (up, down; the arrow pair looked like the input mappings)
  '☰': 'book', // Branch Library
  '❖': 'database', // Head Library
  '∿': 'wave-square', // samples, motion
  '⌨': 'terminal', // SysEx console
  '⋔': 'diagram-project', // algorithms
  '▤': 'grip', // maps, rhythm sets, modules, objects
  '◎': 'circle-dot', // effects, templates
  '◫': 'table-columns', // performances
  '♯': 'hashtag', // micro tuning
  '⟋': 'chart-line', // scaling curves
  '☷': 'keyboard', // keymaps
  '⇪': 'file-import', // disk import
  '▣': 'display', // front panel
  '⚄': 'shuffle', // variations (programs made from one)
  '⚙': 'gear', // settings, system, global
  '≣': 'list-ul', // songs as a list of steps
  '↻': 'rotate-right', // read again, a loop
  '✕': 'xmark', // stop, remove
  '≡': 'heart-pulse', // MIDI monitor
  '‹': 'arrow-left', // back
  '·': 'clock-rotate-left', // a recent device
  '•': 'circle', // anything without its own symbol
  '≋': 'water', // reverb and effect blocks of a sampler
  '⛓': 'link', // chains
  '▥': 'signal', // mixers
  '⋰': 'stairs', // arpeggios
  '▶': 'play', // sequencers, sections
  '★': 'star', // favourites, user sets
  '♮': 'ruler', // scales and tuning tables
  '◐': 'circle-half-stroke', // a filter, realtime controls
  '●': 'compact-disc', // songs, common settings, a drum sound
  '✶': 'wand-magic-sparkles', // effect presets
  '↔': 'arrows-left-right', // pan tables
  '◍': 'drum', // drum kits and rhythm patterns
  '◈': 'gem', // special programs, templates
  '↗': 'arrow-trend-up', // velocity and pressure maps
  '▷': 'toggle-on', // switches and controls
  '⌂': 'house', // rooms (reverbs)
  '⇥': 'arrow-right-to-bracket', // inputs and outputs
  '⌗': 'sitemap', // a modular patch, algorithms
  '⊞': 'cubes', // groups
  '⌁': 'bezier-curve', // velocity curves
  '✛': 'crosshairs', // a vector stick
  '⊘': 'ban', // MIDI filters
  '⧉': 'clone', // several sounds at once
  '◌': 'guitar', // a single instrument
  '🗎': 'file', // files on a disk or card
  '⎍': 'tower-broadcast', // controls of outside units
  '✳': 'robot', // generated effects and phrases
  '▽': 'arrow-down', // channel pressure
  '⏺': 'voicemail', // tape, recorders
  '⋮': 'bars-staggered', // reflections, rows of taps
  '⚡': 'bolt', // quick access
};

/** Symbols that mean the same as another one, and have its icon. */
export const GLYPH_SAME = { '≈': '≋', '⇅': '⋰', '☆': '★', '✷': '✶', '✦': '✶', '✧': '✶', '♬': '♫', '⤴': '↗', '✥': '▷', '▭': '▣', '▂': '◌' };

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The icon name for a page symbol or an icon name; null when there is none. */
export function iconName(glyph) {
  if (!glyph) return null;
  const own = GLYPH_ICONS[GLYPH_SAME[glyph] || glyph];
  if (own) return own;
  return NAME.test(glyph) ? glyph : null;
}

/**
 * An icon element for a page symbol ('◆') or an icon name ('gear'). Symbols without an icon are shown
 * as they are. label: read out by screen readers (otherwise the icon is decorative).
 */
export function icon(glyph, { label, cls = '', variant } = {}) {
  const name = iconName(glyph);
  if (!name) return h(`span.icon-glyph${cls ? `.${cls}` : ''}`, { 'aria-hidden': 'true' }, glyph || '');
  return h(`wa-icon${cls ? `.${cls}` : ''}`, { name, variant, label, 'aria-hidden': label ? undefined : 'true' });
}
