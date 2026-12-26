// A picture of 16 x 16 dots on the display of a Sound Canvas: model 45h, address 10 01 00, 64 bytes, a DT1 of its own.
// Bytes 0-15 are the five dots on the left of rows 1-16 (bit 4 the first), 16-31 the next five, 32-47 the next, 48-63 the last dot (bit 4).
// Seen on the display of each unit's own OS (docs/devices/roland-sc55.md, "Messages").
import { h, dialog } from '../../core/ui/dom.js';

export const SIZE = 16, PICTURE_AT = [0x10, 0x01, 0x00];
/** The 64 bytes of a picture: 256 dots, row by row. */
export const pictureBytes = (dots) => Array.from({ length: 64 }, (_, i) => {
  let b = 0;
  for (let k = 0; k < 5; k++) { const x = 5 * (i >> 4) + k; if (x < SIZE && dots[SIZE * (i & 15) + x]) b |= 16 >> k; }
  return b;
});
const last = new Uint8Array(SIZE * SIZE); // the picture drawn last, for the next time

/** The drawing field: click or drag; with the keyboard the arrows move and Space sets a dot. */
export function pictureField(dots) {
  const cells = Array.from(dots, () => h('span', { style: 'aspect-ratio:1;border-radius:2px' })), at = { x: 0, y: 0 };
  let paint = null, focus = false;
  const show = () => cells.forEach((c, i) => { c.style.background = dots[i] ? 'var(--accent)' : 'var(--line)'; c.style.outline = focus && i === SIZE * at.y + at.x ? '2px solid var(--text)' : 'none'; });
  const under = (ev) => { const r = grid.getBoundingClientRect(), x = Math.floor(((ev.clientX - r.left) / r.width) * SIZE), y = Math.floor(((ev.clientY - r.top) / r.height) * SIZE); return x >= 0 && y >= 0 && x < SIZE && y < SIZE ? SIZE * y + x : -1; };
  const set = (i, v) => { if (i >= 0) { dots[i] = v; show(); } };
  const grid = h('div', {
    tabindex: 0, role: 'application', 'aria-label': 'Picture, 16 by 16 dots. Arrows move, Space sets a dot.',
    style: `display:grid;grid-template-columns:repeat(${SIZE},1fr);gap:2px;width:min(320px,100%);touch-action:none;cursor:crosshair`,
    onpointerdown: (ev) => { const i = under(ev); if (i < 0) return; paint = dots[i] ? 0 : 1; grid.setPointerCapture?.(ev.pointerId); set(i, paint); },
    onpointermove: (ev) => { if (paint !== null) set(under(ev), paint); },
    onpointerup: () => { paint = null; }, onpointercancel: () => { paint = null; },
    onfocus: () => { focus = !!grid.matches?.(':focus-visible'); show(); }, onblur: () => { focus = false; show(); },
    onkeydown: (ev) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
      if (d) { at.x = (at.x + d[0] + SIZE) % SIZE; at.y = (at.y + d[1] + SIZE) % SIZE; } else if (ev.key === ' ') dots[SIZE * at.y + at.x] ^= 1; else return;
      ev.preventDefault(); focus = true; show();
    },
  }, cells);
  const all = (label, title, f) => h('button.btn.small', { type: 'button', title, onclick: () => { for (let i = 0; i < dots.length; i++) dots[i] = f(dots[i]); show(); } }, label);
  show();
  return h('div.col', h('p.small.muted', 'Click or drag to draw.'), grid, h('div.row', { style: 'gap:6px;margin-top:10px' }, all('Clear', 'All dots off', () => 0), all('Invert', 'Dots on become off, and the other way round', (v) => (v ? 0 : 1))));
}
/** The action "Show a picture"; message(bytes, ctx) builds the DT1. ask: for the tests. */
export const pictureAction = (name, message, ask = (dots) => dialog('Show a picture', pictureField(dots), [{ label: 'Cancel', value: null }, { label: 'Send', value: true, primary: true }])) => ({
  label: 'Show a picture', title: `Draw 16 x 16 dots and show them on the ${name}'s display for a few seconds`,
  run: async (api) => { if (await ask(last)) api.send(message(pictureBytes(last), api.ctx)); },
});
