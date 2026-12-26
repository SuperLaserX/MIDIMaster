// Korg wavestate: the categories of its performances and programs. The lists are the modwave's (the unit's own were not
// read yet); every category of the sounds in OS 3.2.1 is in them. The link gives the unit's own names.
import { CATEGORY_NAMES, headCategoryId, modwaveCategory } from './korg-modwave-categories.js';

const fromLink = new Map();
/** The category names of a data type (4 program, 5 performance ...): read over the link, else the modwave's. */
export const categoryNames = (type) => fromLink.get(Number(type)) || CATEGORY_NAMES[Number(type)] || [];
export function setCategoryNames(type, names) {
  if (Array.isArray(names) && names.length) fromLink.set(Number(type), names.map(String));
}
export { headCategoryId };
export function wavestateCategory(headId, type = 5) {
  const c = modwaveCategory(headId, type);
  return categoryNames(type).includes(c) ? c : 'None';
}
