// Block diagrams for effects-unit galleries (an algorithm or configuration as a chain of blocks: EQ -> DELAY ->
// REVERB). Gallery tiles are about 170-200 px wide (css .gallery, minmax(190px, 1fr)) and scale a wider picture
// down, so a long chain drawn in one row ends up with text too small to read. The rule, first worked out for the
// Viscount EFX-10 (2026-11-27) and kept for every effects editor since (the user, 2026-11-30):
//   - wrap the chain into rows of `perRow` blocks (2 by default), the line running on to the next row, so the
//     drawing never gets wider than about 200 viewBox units;
//   - give the SVG that natural width in pixels (one viewBox unit = one pixel), not 100%: every tile shows the
//     text at the same size;
//   - text at 10 (labels) and 8 (a second line), never smaller; names too long for a block are squeezed to its
//     width (textLength) rather than made smaller.
// tests/fx-galleries.test.js checks every effects gallery against this rule (width, font sizes) for every value.
//
//   blockChain(blocks, {perRow, w, sub}) -> <svg>
//     blocks   [label] or [{label, sub}] in signal order
//     sub      a second, smaller line per block (e.g. the effect type under "REV 1")

const SVG = 'http://www.w3.org/2000/svg';
export const FX_GALLERY = { maxWidth: 210, minFont: 8, font: 10, subFont: 8 };

export function blockChain(blocks, { perRow = 2, w = 80 } = {}) {
  const items = (blocks || []).map((b) => (typeof b === 'string' ? { label: b } : b));
  const hasSub = items.some((b) => b.sub);
  const bh = hasSub ? 30 : 22; // block height
  const gap = 12; // the line between two blocks in a row
  const rowGap = 16; // room for the line that wraps to the next row
  const cols = Math.min(perRow, Math.max(1, items.length));
  const rows = Math.max(1, Math.ceil(items.length / cols));
  const W = cols * w + (cols + 1) * gap;
  const H = rows * bh + (rows - 1) * rowGap + 12;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', String(W));
  const el = (tag, attrs, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; svg.append(e); return e; };
  const xOf = (i) => gap + (i % cols) * (w + gap);
  const yOf = (i) => 6 + Math.floor(i / cols) * (bh + rowGap);
  // a name longer than the block holds at this size is squeezed to the block's width
  const fit = (text, size) => (String(text).length * size * 0.62 > w - 8 ? { textLength: w - 8, lengthAdjust: 'spacingAndGlyphs' } : {});
  if (!items.length) el('text', { x: W / 2, y: H / 2 + 3.5, 'text-anchor': 'middle', 'font-size': FX_GALLERY.font, fill: 'currentColor' }, 'no blocks');
  items.forEach((b, i) => {
    const x = xOf(i);
    const y = yOf(i);
    el('rect', { x, y, width: w, height: bh, rx: 3, fill: 'none', stroke: 'currentColor' });
    if (b.sub) {
      el('text', { x: x + w / 2, y: y + 12, 'text-anchor': 'middle', 'font-size': FX_GALLERY.font, fill: 'currentColor', ...fit(b.label, FX_GALLERY.font) }, b.label);
      el('text', { x: x + w / 2, y: y + 24, 'text-anchor': 'middle', 'font-size': FX_GALLERY.subFont, fill: 'currentColor', ...fit(b.sub, FX_GALLERY.subFont) }, b.sub);
    } else {
      el('text', { x: x + w / 2, y: y + bh / 2 + 3.5, 'text-anchor': 'middle', 'font-size': FX_GALLERY.font, fill: 'currentColor', ...fit(b.label, FX_GALLERY.font) }, b.label);
    }
    if (!i) return;
    if (i % cols) el('line', { x1: x - gap, y1: y + bh / 2, x2: x, y2: y + bh / 2, stroke: 'currentColor' });
    else {
      // wrap: from the bottom of the row's last block to the top of the next row's first block
      const px = xOf(i - 1) + w / 2;
      const py = yOf(i - 1) + bh;
      const mid = py + rowGap / 2;
      el('path', { d: `M${px} ${py} V${mid} H${x + w / 2} V${y}`, fill: 'none', stroke: 'currentColor' });
    }
  });
  return svg;
}
