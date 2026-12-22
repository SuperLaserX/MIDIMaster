// A list that holds only its current choice until it is used (row 78: the microX's Drum kits page drew 1 664 lists with
// 242 048 choices, the drumsamples in each key's two lists, and looked dead for seconds when clicked). The whole list is
// put in when the pointer goes down on it, or it gets the focus or a key, before the browser opens it; short lists are
// made whole at once.

import { h, clear } from '../../../core/ui/dom.js';

/** Lists longer than this hold only their current choice until used. */
export const LAZY_OPTIONS = 24;

/**
 * A <select> of `options` ([[value, label]]) showing `value`. attrs: the select's own (title, disabled, onchange...).
 * value() may be a function: the value when the list is filled (it may have changed since it was drawn).
 */
export function lazySelect(options, value, attrs = {}) {
  const now = () => (typeof value === 'function' ? value() : value);
  const v0 = now();
  const opts = options.some(([x]) => x === v0) ? options : [...options, [v0, String(v0)]];
  const opt = ([v, l]) => h('option', { value: v }, l);
  if (opts.length <= LAZY_OPTIONS) {
    const sel = h('select', attrs, opts.map(opt));
    sel.value = String(v0);
    return sel;
  }
  const sel = h('select', attrs, opt(opts.find(([x]) => x === v0)));
  sel.value = String(v0);
  let full = false;
  const fill = () => {
    if (full) return;
    full = true;
    const v = now();
    clear(sel).append(...(opts.some(([x]) => x === v) ? opts : [...opts, [v, String(v)]]).map(opt));
    sel.value = String(v);
  };
  for (const ev of ['pointerdown', 'mousedown', 'focus', 'keydown']) sel.addEventListener(ev, fill);
  sel.fill = fill;
  return sel;
}
