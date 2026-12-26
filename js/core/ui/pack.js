// Cards packed without empty boxes (css/app.css .grid[data-pack]).
//
// A grid of cards gives each line the height of its highest card, so a card of two controls beside one of twenty leaves
// an empty box under it. Packed, the grid has rows of a few pixels and each card takes as many of them as its own
// height needs: the next card goes into the first free place, as bricks of different heights. The order of the cards
// in the page (reading and Tab order) does not change, and a wide card still starts a new band.
//
// The heights are read once the cards are on the page, and again when one changes (a list that wraps, a note that
// opens, a window that gets narrower). Without a layout (tests, no ResizeObserver) nothing is done and the grid stays
// the plain one.
//
// A page that is drawn again (a value arrived, another program) has the same cards at the same heights nearly every
// time. A grid given to packCards before it is on the page starts as the last one was (the mark, and with a memo the
// rows of each card), so the browser lays it out once; what differs is put right in the same pass.
//
// The grid is marked with an attribute (data-pack), not a class: a class set on an element that holds a whole page of
// controls makes the browser work out the style of every element in it again (measured: 45 ms on the largest
// editor), an attribute of its own only that of the grid.

/** The height of one row of a packed grid in px (css .grid[data-pack]: grid-auto-rows). */
export const PACK_ROW = 4;

/** The rows a card of this height takes, with the gap under it. */
export const packSpan = (height, gap) => Math.max(1, Math.ceil((height + gap) / PACK_ROW));

const NONE = { pack() {}, disconnect() {} };
let lastMark = '1'; // the mark of the grid packed last: a new grid starts with it (the grids of a window have one width)

/**
 * Packs the cards of a grid (its children) and keeps them packed. Returns {pack(), disconnect()}: disconnect when
 * the grid is dropped. The grid gets data-pack="1", or "2" while it has two columns or more (a card marked `lone` may
 * then take two of them).
 * Give the grid before it is put on the page, then call pack() once it is there. memo: an object the caller keeps
 * for this page ({}): the rows of each card are kept in it, and a new grid of as many cards starts with them.
 */
export function packCards(grid, memo) {
  if (!grid || typeof ResizeObserver !== 'function' || typeof getComputedStyle !== 'function') return NONE;
  const spans = new WeakMap(); // card -> the rows it has now
  let gap = 16;
  let cols = 0;
  // what the grid is now: the gap between cards and the number of columns (read when the grid's own size changed)
  const frame = () => {
    const cs = getComputedStyle(grid);
    const g = parseFloat(cs.columnGap);
    gap = Number.isFinite(g) ? g : 16;
    const t = String(cs.gridTemplateColumns || '').trim();
    cols = t && t !== 'none' ? t.split(/\s+/).length : 1;
  };
  const mark = () => { const v = cols > 1 ? '2' : '1'; lastMark = v; if (grid.dataset.pack !== v) grid.dataset.pack = v; };
  const save = () => { if (memo) memo.spans = [...grid.children].map((c) => spans.get(c)); };
  const put = (card, height) => {
    const n = packSpan(height, gap);
    if (spans.get(card) === n) return;
    spans.set(card, n);
    card.style.gridRowEnd = `span ${n}`;
  };
  // every card: all heights are read first, then all rows are set (one layout, not one per card)
  const pack = () => {
    if (!grid.isConnected || !grid.offsetWidth) return false;
    if (grid.dataset.pack === '2' && [...grid.children].some((c) => c.classList?.contains('lone'))) grid.dataset.pack = '1'; // (a card over two columns would keep a second column in a page that has become narrow)
    frame();
    mark(); // first: a lone card that takes two columns has another height
    const cards = [...grid.children];
    const heights = cards.map((c) => c.offsetHeight);
    cards.forEach((c, i) => put(c, heights[i]));
    save();
    return true;
  };
  if (!grid.isConnected) { // not on the page yet: as the last time, at no cost
    grid.dataset.pack = lastMark;
    const was = memo?.spans;
    if (was && was.length === grid.children.length) {
      [...grid.children].forEach((c, i) => { if (was[i] > 0) { spans.set(c, was[i]); c.style.gridRowEnd = `span ${was[i]}`; } });
    }
  }
  let done = pack();
  const watch = new ResizeObserver((entries) => {
    if (!done || entries.some((e) => e.target === grid)) { done = pack(); return; }
    for (const e of entries) {
      const h = e.borderBoxSize?.[0]?.blockSize ?? e.target.offsetHeight;
      if (h > 0) put(e.target, Math.round(h)); // (rounded as offsetHeight is)
    }
    save();
  });
  watch.observe(grid);
  for (const c of grid.children) watch.observe(c);
  return { pack: () => { done = pack() || done; }, disconnect: () => watch.disconnect() };
}
