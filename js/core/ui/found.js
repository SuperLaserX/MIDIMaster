// A control the person asked for (the search, Ctrl+K): it comes into view, has the focus and is marked for two seconds.

export const MARK_MS = 2000;
const focusable = (el) => (el?.matches?.('[tabindex], select, input, button') ? el : el?.querySelector?.('[tabindex], select, input, button')) || null;

/** Mark el (css .found); a mark that is still there starts again. */
export function markFound(el, ms = MARK_MS) {
  if (!el?.classList || ms <= 0) return;
  el.classList.add('found');
  clearTimeout(el.foundTimer);
  el.foundTimer = setTimeout(() => el.classList.remove('found'), ms);
  el.foundTimer?.unref?.();
}

/** Bring el into the middle of the view, give its control the focus and mark it. false: there is no such control. */
export function showControl(el, { mark = el } = {}) {
  if (!el) return false;
  el.scrollIntoView?.({ block: 'center', inline: 'nearest' });
  focusable(el)?.focus?.({ preventScroll: true });
  markFound(mark);
  return true;
}
