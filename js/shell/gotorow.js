// "Go to" on the front page: a link for each group of the list below (a type, or the first letter of the manufacturer or the
// name, as the list is sorted). A click or Enter brings the group to the top and puts the focus on its first device. Left,
// Right, Home and End move along the row, which is one Tab stop. While the page scrolls, the link of the group at the top is marked.

import { h, clear } from '../core/ui/dom.js';

/** The letter a name stands under: A-Z (without its accent), or 0-9 for everything else. */
export function letterOf(text) {
  const c = String(text ?? '').trim().normalize('NFD').charAt(0).toUpperCase();
  return c >= 'A' && c <= 'Z' ? c : '0-9';
}

/** The outermost elements with one of these classes under an element, in their order. */
export function partsOf(el, ...classes) {
  const out = [];
  const walk = (n) => { for (const c of n.childNodes || []) { if (classes.some((x) => c.classList?.contains(x))) out.push(c); else walk(c); } };
  walk(el);
  return out;
}

/** The first of each letter: [{label, el}] of [[name, element]], in the order given. */
export function byLetter(list) {
  const out = new Map();
  for (const [name, el] of list) { const l = letterOf(name); if (!out.has(l)) out.set(l, { label: l, el }); }
  return [...out.values()];
}

/** el: the row; set(items [{label, el, name}]): its links (none: hidden); destroy(). */
export function goToRow() {
  const box = h('div.index-links');
  const el = h('nav.page-index.dev-goto', { 'aria-label': 'Go to', hidden: true }, h('span.index-label', 'Go to'), box);
  let links = [], cur = null, tick = 0; // links: [target, link]
  const go = (target) => {
    target.scrollIntoView?.({ block: 'start' });
    (target.tagName === 'BUTTON' ? target : partsOf(target, 'dev-card', 'dev-row').find((x) => x.tagName === 'BUTTON'))?.focus?.({ preventScroll: true });
  };
  const mark = () => {
    tick = 0;
    if (!links.length || !el.getBoundingClientRect || el.isConnected === false) return;
    const top = el.getBoundingClientRect().bottom + 24;
    let on = null;
    for (const [target, a] of links) { if (target.getBoundingClientRect().top > top) break; on = a; }
    if (on === cur) return;
    cur?.removeAttribute('aria-current');
    on?.setAttribute('aria-current', 'true');
    cur = on;
    if (on && box.scrollTo && (on.offsetLeft < box.scrollLeft || on.offsetLeft + on.offsetWidth > box.scrollLeft + box.clientWidth)) box.scrollTo({ left: on.previousSibling?.offsetLeft || 0 });
  };
  const onScroll = () => { if (!tick && typeof requestAnimationFrame === 'function') tick = requestAnimationFrame(mark); };
  if (typeof document !== 'undefined') document.addEventListener?.('scroll', onScroll, { capture: true, passive: true });
  const move = (ev, i) => {
    if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); go(links[i][0]); return; }
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: links.length - 1 }[ev.key];
    if (to === undefined || to < 0 || to >= links.length) return;
    ev.preventDefault();
    links[i][1].setAttribute('tabindex', '-1');
    links[to][1].setAttribute('tabindex', '0');
    links[to][1].focus?.();
  };
  return {
    el,
    set(items) {
      const shown = items.length > 1 ? items : [];
      cur = null;
      links = shown.map(({ label, el: target, name }, i) => [target, h('a.index-link', { role: 'link', tabindex: i ? -1 : 0, 'aria-label': name || null, title: name || null, onclick: () => go(target), onkeydown: (ev) => move(ev, i) }, label)]);
      clear(box).append(...links.map((x) => x[1]));
      el.hidden = !shown.length;
      onScroll();
    },
    destroy() { document.removeEventListener?.('scroll', onScroll, { capture: true }); },
  };
}
