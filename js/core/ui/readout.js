// The control under the pointer, or the one with the keyboard focus, named in one line at the lower left of the page:
// the card, the control's whole name and its value ("Filter · Cutoff frequency  64"). A card shows at most three lines
// of a name and often a short form of it ("Cutoff" in the card Filter); this line always has the whole of both, and
// the value while it is turned. It is a help for the eye only: it takes no click and no focus, and assistive software
// does not read it (the controls carry their own names and values).
//
// The line stands in the page area of the shell (css .readout: the same grid cell as the page, at its lower edge), so
// it moves nothing. It goes to the lower right while the control it names is under it.
import { h } from './dom.js';

const CONTROL = '.knob, .fader, .pfield';
const text = (el) => String(el?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** What a control shows as its value now. */
export function shownValue(c) {
  const slider = c.matches?.('[aria-valuetext]') ? c : c.querySelector('[aria-valuetext]');
  if (slider) return slider.getAttribute('aria-valuetext') || '';
  const sel = c.querySelector('select');
  if (sel) return text(sel.selectedOptions?.[0]);
  const lamp = c.querySelector('button.switch');
  if (lamp) return text(lamp);
  const inp = c.querySelector('input');
  if (!inp) return '';
  const reads = text(c.querySelector('.num-out'));
  if (reads) return reads;
  const unit = text(c.querySelector('.num-unit'));
  return unit ? `${inp.value} ${unit}` : String(inp.value);
}

/** What the line says for a control: {card, name, value}. data-name: the whole name where the card shows a part. */
export function readoutOf(c) {
  return {
    card: text(c.closest('.card')?.querySelector('h2')),
    name: c.dataset?.name || text(c.querySelector('.k-label, .f-label, .p-label')),
    value: shownValue(c),
  };
}

/**
 * Starts the line for the controls inside `view` (the page area). Returns a function that removes it.
 * Nothing is done where the page has no events to hear (tests without a document).
 */
export function controlReadout(view) {
  if (!view?.addEventListener || !view.parentNode?.append || typeof view.querySelector !== 'function') return () => {};
  const card = h('span.ro-card'), name = h('span.ro-name'), value = h('b.ro-value');
  const line = h('div.readout', { 'aria-hidden': 'true' }, card, name, value);
  view.parentNode.append(line);
  let over = null; // the control under the pointer
  let held = null; // the control with the focus
  let shown = null;
  const watch = typeof MutationObserver === 'function' ? new MutationObserver(() => paint()) : null;
  function paint() {
    if (!shown || !shown.isConnected) { shown = null; over = null; held = null; watch?.disconnect(); line.classList.remove('on'); return; }
    const r = readoutOf(shown);
    card.textContent = r.card && r.card !== r.name ? `${r.card} · ` : '';
    name.textContent = r.name;
    value.textContent = r.value;
    line.classList.toggle('on', !!(r.name || r.value));
  }
  // out of the way of the control it names
  function place() {
    if (!shown || typeof shown.getBoundingClientRect !== 'function') return;
    line.classList.remove('away');
    const a = shown.getBoundingClientRect(), b = line.getBoundingClientRect();
    if (a.left < b.right + 8 && a.right > b.left - 8 && a.top < b.bottom + 8 && a.bottom > b.top - 8) line.classList.add('away');
  }
  function show() {
    const next = over || held;
    if (next === shown) return;
    watch?.disconnect();
    shown = next;
    // while a control is named, the page is watched: its value may change (a turn, a value from the unit) and the
    // page may be drawn again (the control is gone then, and so is the line until the pointer moves)
    if (shown) watch?.observe(view, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-valuetext'] });
    paint();
    place();
  }
  const controlAt = (t) => (t?.closest ? t.closest(CONTROL) : null);
  const on = (type, f) => view.addEventListener(type, f);
  on('pointerover', (e) => { over = controlAt(e.target); show(); });
  on('pointerleave', () => { over = null; show(); });
  on('focusin', (e) => { held = controlAt(e.target); show(); });
  on('focusout', () => { held = null; show(); });
  on('change', () => paint()); // a list or a number: its value is not in the page's text
  on('input', () => paint());
  return () => { watch?.disconnect(); line.remove(); };
}
