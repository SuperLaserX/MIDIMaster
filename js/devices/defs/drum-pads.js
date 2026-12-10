// Drum machine pads named as the units name them on their screens: the pad, then the sound type (the instrument) its
// mixer gives it, with the sound's own patch name kept as secondary text so nothing is lost. The DSI Tempest's Beat
// Events rows read "A1/Kick" (its routine 0x9D002CAC: the pad name, "/", the Sound Type text); its header for the one
// selected sound reads the pad and the sound's name instead ("Snd: A1/Basic", 0x9D002BFC). Shared by the drum machine
// editors: each passes its own pad name, type text and separator.
import { h } from '../../core/ui/dom.js';

const clean = (t) => String(t ?? '').trim();

/**
 * A pad's label.
 * @param {string} pad    the pad's name ('A1')
 * @param {string} [type] the sound type the mixer gives the pad ('Kick'); empty: none
 * @param {string} [sound] the sound's own patch name ('Basic Kick')
 * @param {{sep?: string}} [opt] sep: between the pad and the type (default ' '; the Tempest's screens use '/')
 * @returns {{label: string, secondary: string, text: string}}
 *   label: the pad and its type ("A1/Kick"); the pad and the sound's name when there is no type; the pad alone
 *     when there is neither;
 *   secondary: the sound's name when the label does not show it already ('' otherwise);
 *   text: both on one line, for lists and tooltips ("A1/Kick (Basic Kick)").
 */
export function padLabel(pad, type, sound, opt = {}) {
  const sep = opt.sep ?? ' ';
  const p = clean(pad), t = clean(type), s = clean(sound);
  const main = t || s;
  const label = main ? `${p}${sep}${main}` : p;
  const secondary = t && s && s.toLowerCase() !== t.toLowerCase() ? s : '';
  return { label, secondary, text: secondary ? `${label} (${secondary})` : label };
}

/**
 * The label as page content: the label, then the secondary text in a muted span; the tooltip has both.
 * @param {{label: string, secondary: string, text: string}} lbl a padLabel() result
 * @param {string} [tag] the element ('span'; 'h2', 'td', 'div.small' ...)
 * @param {object} [attrs] more attributes (a style)
 */
export function padLabelEl(lbl, tag = 'span', attrs = {}) {
  return h(tag, { title: lbl.text, ...attrs }, lbl.label, lbl.secondary ? h('span.muted.pad-sound', ` ${lbl.secondary}`) : null);
}
