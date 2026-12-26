// Copy and paste of a part of a sound: one value, one card, one tab (U14; views/editor.js has the menus). A card or a
// tab goes only to one with the same list of settings: the same names in the same order, with the same ranges and
// choices. The number that tells two parts apart ("Tone 1", "OP3", "Filter 2") does not count. What was copied is kept
// for this session, on this computer only.

import { readParam, writeShown, paramRange, controlKind } from '../../core/model/memmap.js';
import { plain } from '../../core/ui/palette.js';

let part = null; // {device, object, kind, title, list, values}
let value = null; // {v, text, choices, title}
export const copiedPart = () => part;
export const copiedValue = () => value;
export function clearParts() { part = null; value = null; }

const inName = (obj, p) => (Array.isArray(obj.nameField) ? obj.nameField : obj.nameField ? [obj.nameField] : []).some((f) => f.keys?.includes(p.key) || (!!f.group && p.group === f.group));
const viewed = (p, d, ctx) => { if (!p.dynamic) return p; try { return { ...p, ...p.dynamic(d, ctx) }; } catch { return p; } };
/** The settings of a card (group, section: the tab it stands on) or of a tab (section alone). */
export const partParams = (obj, { section, group } = {}) => (obj.params || []).filter((p) => !p.hidden && !inName(obj, p)
  && (group === undefined ? p.section !== undefined && p.section === section : p.group === group && (p.section === undefined || p.section === section)));

/** A name without the names and the numbers of the tab and the card it stands in: "OP1 EG" on the tab "OP1" is "# eg". */
export function bareName(text, names) {
  let s = ` ${plain(text)} `;
  for (const name of names) {
    const whole = plain(name), words = whole.split(' ');
    if (whole) s = s.replaceAll(` ${whole} `, ' # ');
    words.forEach((w, i) => {
      if (/^[a-z]+\d+$/.test(w)) s = s.replaceAll(` ${w} `, ` ${w.replace(/\d+$/, '')} `);
      else if (/^\d+$/.test(w) && i) s = s.replaceAll(` ${words[i - 1]} ${w} `, ` ${words[i - 1]} `);
    });
  }
  return s.trim();
}
const tabName = (obj, { section, title }) => obj.sections?.find((x) => x.key === section)?.label || title || ''; // (title: a part of views/multi.js without a tab)
/** The list of settings of a part as text: two parts with the same text take each other's values. d: as the settings
 *  are with that data (what an effect's settings are follows its type); without it, as the definition has them. */
export function partList(obj, where, d, ctx) {
  const tab = tabName(obj, where);
  return partParams(obj, where).map((p0) => {
    const p = d ? viewed(p0, d, ctx) : p0;
    const { min, max } = paramRange(p);
    return [where.group === undefined ? bareName(p.group ?? '', [tab]) : '', bareName(p.label, [p.group ?? '', tab]), min, max, !!p.readOnly, !!p.hidden, p.options ? p.options.map((o) => o.join('=')).join('\t') : ''].join('\n');
  }).join('\r');
}

const valuesOf = (obj, where, d, ctx) => partParams(obj, where).map((p) => readParam(d, viewed(p, d, ctx)));
/** What a menu calls a part: the card's name with its tab, or the tab's name. */
export const partTitle = (obj, where) => (where.group === undefined ? tabName(obj, where) : [tabName(obj, where), where.group].filter(Boolean).filter((x, i, all) => !i || x !== all[0]).join(' > '));

export function copyPart(device, obj, where, d, ctx) {
  part = { device, object: obj.key, kind: where.group === undefined ? 'tab' : 'card', section: where.section, group: where.group, title: partTitle(obj, where), list: partList(obj, where), shown: partList(obj, where, d, ctx), values: valuesOf(obj, where, d, ctx) };
  return part;
}
/** Does what was copied go into this part of d? The same object of the same device and the same list of settings, also
 *  once the values are in (the effect type can stand on another card: then the same values say something else). */
export const partFits = (device, obj, where, d, ctx, x = part) => !!x && x.device === device && x.object === obj.key && x.kind === (where.group === undefined ? 'tab' : 'card')
  && x.list === partList(obj, where) && x.shown === partList(obj, where, withValues(obj, where, x.values, d, ctx), ctx);

/** The data with these values in a part. skip(p): a setting that keeps its value. */
function withValues(obj, where, values, d, ctx, skip = null) {
  const next = Uint8Array.from(d);
  const ps = partParams(obj, where);
  // twice: what a value means can follow another setting of the part (an effect's type), which may come after it
  for (let pass = 0; pass < 2; pass++) ps.forEach((p, i) => { if (!p.readOnly && typeof values[i] === 'number' && !skip?.(p)) writeShown(next, p, values[i], ctx); });
  return next;
}
/** The data with the copied part in its place. */
export const pastePart = (obj, where, d, ctx, x = part, skip = null) => withValues(obj, where, x.values, d, ctx, skip);
/** The data with a part as it is in `from` (the sound as read, or the default values). */
export const partAsIn = (obj, where, from, d, ctx) => withValues(obj, where, valuesOf(obj, where, from, ctx), d, ctx);

const choices = (p) => (p.options ? p.options.map(([v, l]) => `${v}\t${l}`) : null);
export function copyValue(p, v, text) {
  value = { v, text: String(text ?? v), choices: choices(p)?.find((c) => c.startsWith(`${v}\t`)) ?? null, list: !!p.options, title: p.label };
  return value;
}
/** Does the copied value go into this setting: a number in its range, or the same choice of a list. */
export function valueFits(p, x = value) {
  if (!x || p.readOnly) return false;
  if (p.options || x.list) return !!p.options && !!x.list && x.choices !== null && choices(p).includes(x.choices);
  const { min, max } = paramRange(p);
  return typeof x.v === 'number' && x.v >= min && x.v <= max;
}
/** Has the control a box to type its value in (a dial, a fader; a number box is one itself)? */
export const canType = (p) => ['knob', 'fader'].includes(controlKind(p));
