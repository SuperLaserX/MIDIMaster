// Empty and waiting states of a list, a card or a page (the looks; what an error offers is in dom.js toast and in the
// page head of an editor).
//   emptyState({ icon, title, text, action })  a place with nothing to show
//   busyBlock(el, label, { stop })             a card or list that waits for the unit
//   fieldError(inp, line, text)                a field with wrong text says so under it

import { h, clear } from './dom.js';
import { icon } from './icons.js';

const doIt = (a) => h('button.btn' + (a.primary ? '.primary' : ''), { type: 'button', title: a.title || null, onclick: () => a.run?.() }, a.icon ? icon(a.icon) : null, a.label);

/**
 * A place with nothing to show: an icon, a title, one line and at most one button. The element keeps the class
 * "empty" that such places had before, so what looks for it still finds it.
 * icon: a bundled icon name (vendor/icons). title: what is not there ("No sub-libraries yet"), without a full stop.
 * text: one sentence on how to get something. action: {label, run(), primary?, title?}: the one next step, only
 * where the page does not show that button already. actions: two ways to start, each {label, run(), primary?, title?, icon?}.
 */
export function emptyState({ icon: name = null, title = '', text = null, action = null, actions = action ? [action] : [] } = {}) {
  return h('div.empty.empty-state',
    name ? icon(name) : null,
    title ? h('div.empty-title', title) : null,
    text ? h('div.empty-text', text) : null,
    actions.length > 1 ? h('div.row.empty-actions', actions.map(doIt)) : actions.map(doIt));
}

const SHOW_MS = 300; // a wait shorter than this shows nothing
const SAY_MS = 2000; // after this the block says what it waits for

/**
 * Mark a card, a list or a page body as waiting. After 300 ms a bar runs along its top edge and its content is
 * dimmed and takes no clicks (css [data-busy]: an attribute, so an element without a class stays one); after 2 s a line says what it waits for (label), with Stop when the
 * job can stop (opts.stop()). Returns {set(label), done()}; done() takes everything away again, also before 300 ms.
 * One block per element: a second call for the same element ends the first.
 */
export function busyBlock(el, label = '', opts = {}) {
  if (!el?.setAttribute) return { set() {}, done() {} };
  el.__busy?.done();
  let said = label, line = null, text = null, over = false;
  const show = setTimeout(() => { el.setAttribute('data-busy', ''); el.setAttribute('aria-busy', 'true'); }, SHOW_MS);
  const say = setTimeout(() => {
    if (!said && !opts.stop) return;
    text = h('span', said);
    line = h('div.busy-label', { role: 'status' }, text, opts.stop ? h('button.btn.small', { type: 'button', onclick: () => opts.stop() }, 'Stop') : null);
    el.append(line);
  }, SAY_MS);
  const me = {
    /** Another text for the line ("Reading programs 37 / 100"). */
    set(next) { said = next; if (text) text.textContent = next; },
    done() {
      if (over) return;
      over = true;
      clearTimeout(show); clearTimeout(say);
      el.removeAttribute('data-busy'); el.removeAttribute('aria-busy');
      line?.remove();
      if (el.__busy === me) el.__busy = null;
    },
  };
  el.__busy = me;
  return me;
}

/**
 * Say at a field that its text is wrong: the field gets the red edge (css .invalid) and `line`, an element under
 * it (h('div.field-error', { hidden: true })), shows the text beside an icon. text null: the field is right again.
 */
export function fieldError(inp, line, text) {
  inp?.classList?.toggle('invalid', !!text);
  if (text) inp?.setAttribute?.('aria-invalid', 'true'); else inp?.removeAttribute?.('aria-invalid');
  if (!line) return;
  clear(line);
  line.hidden = !text;
  if (text) line.append(icon('circle-exclamation'), h('span', text));
}
