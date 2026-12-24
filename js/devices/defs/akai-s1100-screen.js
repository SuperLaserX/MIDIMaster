// The Akai S1100's own screen and panel over MIDI (docs/devices/akai-s1000.md): what no other message carries, its effects,
// master tuning and cue list, is set here. Checked by its own code running (tools/akai/check_s1000.mjs, "the screen").
//   F0 47 cc 22 48 F7 -> 24, the whole display    23 -> 25, what changed since    {low 7 bits, high 7} each: a run of display bytes
//   20 key 0|1 pressed, let go      21 dial: steps (8 bits, signed), +2 in the second byte for DATA      26 a point of the display
import { h, clear, toast } from '../../core/ui/dom.js';
import { ask, sleep } from './akai-sampler-common.js';

export const WIDTH = 240, HEIGHT = 64, CELLS = (WIDTH / 8) * HEIGHT;
export const isScreen = (b) => b?.[0] === 0xf0 && b[1] === 0x47 && (b[3] === 0x24 || b[3] === 0x25) && b[4] === 0x48;
/** Put a display message into the picture (column by column, 8 dots a byte, the left one lowest). True when it fits.
 *  The pair before the runs is no part of the picture. */
export function drawInto(pic, b) {
  const whole = b[3] === 0x24; let n = 0;
  for (let i = 7; i + 1 < b.length - 1;) {
    const lo = b[i], hi = b[i + 1], v = lo | ((hi & 1) << 7), run = hi >> 1; i += 2;
    if (!whole && !v && run & 0x20) { n += (run & 0x1f) + (b[i++] << 5) + 1; continue; } // a stretch that stayed as it was
    for (let k = 0; k <= run; k++, n++) if (n < CELLS) pic[n] = whole ? v : pic[n] ^ v;
  }
  return n <= CELLS && (!whole || n === CELLS);
}
/** The XL family lays a leftover of its start over every picture it sends (not over its own display): 145 words A000, 25 of 5FFF, 86 of
 *  A000, across the rows, from a place that differs by version. Finds it and takes it off. -> where it began (byte, row by row), or -1. */
export function takeStain(pic) {
  const cell = (i) => ((i % (WIDTH / 8)) << 6) | Math.floor(i / (WIDTH / 8)), word = (k) => (k >= 145 && k < 170 ? [0xff, 0x5f] : [0, 0xa0]); let best = -1, most = 128; // of 256: no page fills half of it
  for (let at = 0; at + 512 <= CELLS; at += 2) { let n = 0; for (let k = 0; k < 256; k++) { const [a, b] = word(k); if (pic[cell(at + 2 * k)] === a && pic[cell(at + 2 * k + 1)] === b) n++; } if (n > most) { most = n; best = at; } }
  if (best >= 0) for (let k = 0; k < 256; k++) word(k).forEach((v, j) => { pic[cell(best + 2 * k + j)] ^= v; });
  return best;
}
export const dot = (pic, x, y) => (pic[((x >> 3) << 6) | y] >> (x & 7)) & 1;
const op = (ch, ...l) => Uint8Array.from([0xf0, 0x47, ch, l[0], 0x48, ...l.slice(1), 0xf7]);
export const keyMsg = (ch, key, up) => op(ch, 0x20, key, up ? 1 : 0);
export const dialMsg = (ch, data, steps) => op(ch, 0x21, steps & 127, ((steps >> 7) & 1) | (data ? 2 : 0));
export const pointMsg = (ch, x, y) => op(ch, 0x26, x & 127, (x >> 7) | (y << 1));

const PAGES = [['Programs', 0], ['Samples', 4], ['Edit program', 8], ['MIDI', 12], ['Disk', 16], ['Tune', 20], ['Drums', 24], ['Cue list', 28]];
export const SOFT = [1, 5, 9, 13, 17, 21, 25, 29], DIGITS = [31, 30, 26, 2, 11, 15, 19, 10, 14, 18];
const KEYS = [['NAME', 6], ['MARK', 7], ['JUMP', 23], ['ENT / PLAY', 22], ['+', 27], ['-', 3]];

/** The page: the display, its keys and dials. talk: { cur, T, chan } of akai-s1000-common.js. */
export const screenPage = (o) => screenPageOf(o);
export function screenPageOf({ T, chan }, { pages = PAGES, turn = 1, hold = 60, stained = false, single = () => false, text = 'Its effects (Programs, then F7), master tuning (Tune) and cue list are set here: no other message carries them. They stay in the unit until it is switched off; its disk keeps them.' } = {}) {
  return [{
    key: 'screen', label: 'Screen', icon: '▣',
    view(root, g) {
      const pic = new Uint8Array(CELLS), canvas = h('canvas', { width: WIDTH * 3, height: HEIGHT * 3, title: 'Click a field to go to it. The wheel turns DATA, with Shift CURSOR', style: 'width:100%;max-width:960px;image-rendering:pixelated;border-radius:6px;cursor:pointer;display:block' });
      let gone = false, busy = false, known = false;
      const api = { g }, ch = () => chan(g.ctx);
      function paint() { const c = canvas.getContext('2d'); if (!c) return; c.fillStyle = '#dfe8d2'; c.fillRect(0, 0, WIDTH * 3, HEIGHT * 3); c.fillStyle = '#1c2a4a'; for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) if (dot(pic, x, y)) c.fillRect(x * 3, y * 3, 3, 3); }
      async function look(whole = !known) {
        const kind = whole ? 0x24 : 0x25, b = await ask(api, op(ch(), whole ? 0x22 : 0x23), (m) => isScreen(m) && m[3] === kind, 2500);
        if (!b) { known = false; throw new Error('It does not send its screen.'); } if (whole) pic.fill(0); known = drawInto(pic, b); if (whole && stained) takeStain(pic); if (!gone) paint();
      }
      /** One thing at a time: what comes meanwhile waits for the next look. */
      async function act(...msgs) {
        if (!g.connected && !g.demo) { toast('Select the MIDI ports on the Connect page first.', 'warn'); return; } if (busy) { waiting.push(...msgs); return; } busy = true;
        try { let l = msgs; do { for (const [m, ms] of l) { await g.client.send(m); if (ms) await sleep(ms); } l = waiting.splice(0); if (!l.length) { await look(); l = waiting.splice(0); } } while (l.length && !gone); } catch (e) { if (!gone) g.error(e, 'Screen'); } finally { busy = false; }
      }
      const waiting = [], key = (k) => act([keyMsg(ch(), k, false), hold], [keyMsg(ch(), k, true), 120]), dial = (data, n) => { const s = data ? n : turn * n; act(...(single(g) ? Array.from({ length: Math.abs(s) }, () => [dialMsg(ch(), data, Math.sign(s)), 60]) : [[dialMsg(ch(), data, s), 60]])); }; // single: a message is one step whatever its count
      const b = (label, title, f) => h('button.btn.small', { title, onclick: f }, label), group = (label, ...x) => h('div.row', { style: 'flex-wrap:wrap;gap:6px;align-items:center' }, h('span.small.muted', { style: 'min-width:64px' }, label), ...x);
      canvas.addEventListener('click', (e) => { const r = canvas.getBoundingClientRect(); act([pointMsg(ch(), Math.min(WIDTH - 1, Math.floor(((e.clientX - r.left) * WIDTH) / r.width)), Math.min(HEIGHT - 1, Math.floor(((e.clientY - r.top) * HEIGHT) / r.height))), 100]); });
      canvas.addEventListener('wheel', (e) => { e.preventDefault(); dial(!e.shiftKey, (e.deltaY || e.deltaX) < 0 ? 1 : -1); }, { passive: false });
      clear(root).append(h('div.card', h('div.row', h('h2', 'Screen'), h('button.btn', { onclick: () => { known = false; act(); }, title: 'Read the whole screen again' }, 'Refresh')),
        h('p.small.muted', `The unit's own screen and keys, over MIDI. ${text}`),
        canvas, h('div', { style: 'display:flex;gap:6px;max-width:960px;margin:8px 0' }, SOFT.map((k, i) => h('button.btn.small', { style: 'flex:1', title: `The key under the display, F${i + 1}`, onclick: () => key(k) }, `F${i + 1}`))),
        h('div.col', group('Pages', pages.map(([t, k]) => b(t, `The panel's ${t} key`, () => key(k)))),
          group('Cursor', b('◀◀', 'CURSOR, 10 back', () => dial(false, -10)), b('◀', 'CURSOR back', () => dial(false, -1)), b('▶', 'CURSOR on', () => dial(false, 1)), b('▶▶', 'CURSOR, 10 on', () => dial(false, 10))),
          group('Data', b('-10', 'DATA, 10 down', () => dial(true, -10)), b('-1', 'DATA down', () => dial(true, -1)), b('+1', 'DATA up', () => dial(true, 1)), b('+10', 'DATA, 10 up', () => dial(true, 10))),
          group('Keys', KEYS.map(([t, k]) => b(t, `The panel's ${t} key`, () => key(k)))), group('Digits', DIGITS.map((k, i) => b(String(i), `The panel's ${i} key`, () => key(k)))))));
      paint(); T.status(api).then(() => act()).catch((e) => { if (!gone) g.error(e, 'Screen'); });
      return { destroy() { gone = true; } };
    },
  }];
}

/** A display as the unit sends it: whole (before null), or what changed since `before`. */
export function screenMsg(ch, pic, before = null) {
  const out = [0, 0], x = before ? pic.map((v, i) => v ^ before[i]) : pic;
  for (let i = 0; i < CELLS;) {
    let n = 1; while (i + n < CELLS && x[i + n] === x[i]) n++; n = Math.min(n, before ? (x[i] ? 32 : CELLS) : 64);
    if (before && !x[i]) { if (i + n >= CELLS) break; out.push(0, (0x20 | ((n - 1) & 0x1f)) << 1, (n - 1) >> 5); } else out.push(x[i] & 127, (x[i] >> 7) | ((n - 1) << 1));
    i += n;
  }
  return op(ch, before ? 0x25 : 0x24, ...out);
}
/** Demo mode: no text of the unit's, a frame with a bar per value that the dials move. faces: keys that each bring a look of their own. */
export function demoScreen(turn = 1, faces = []) {
  const v = [30, 80, 55, 20, 99], s = { at: 0, page: 0, face: 0, sent: null };
  const pic = () => {
    const p = new Uint8Array(CELLS), set = (x, y) => { p[((x >> 3) << 6) | y] |= 1 << (x & 7); };
    for (let x = 0; x < WIDTH; x++) { set(x, 0); set(x, 63); set(x, 53); if (x % 30 === 0) for (let y = 53; y < 64; y++) set(x, y); } for (let y = 0; y < 64; y++) { set(0, y); set(239, y); }
    v.forEach((n, i) => { for (let y = 0; y < 5; y++) { for (let x = 0; x < n * 2; x++) set(24 + x, 5 + i * 9 + y); if (i === s.at) for (let x = 0; x < 8; x++) set(8 + x, 5 + i * 9 + y); } }); for (let x = 2; x < 28; x++) for (let y = 56; y < 61; y++) set(s.page * 30 + x, y); if (s.face) for (let x = 170; x < 236; x++) for (let y = 3; y < 51; y++) set(x, y); return p;
  };
  return {
    handle(b, ch) {
      if (b[3] === 0x20) { const f = SOFT.indexOf(b[5]); if (!b[6] && f >= 0) s.page = f; if (!b[6] && faces.includes(b[5])) s.face = faces.indexOf(b[5]); } else if (b[3] === 0x21) { const n = ((b[5] | ((b[6] & 1) << 7)) ^ 128) - 128; if (b[6] & 2) v[s.at] = Math.max(0, Math.min(99, v[s.at] + n)); else s.at = Math.max(0, Math.min(4, s.at + turn * n)); }
      else if (b[3] === 0x26) s.at = Math.max(0, Math.min(4, Math.floor(((b[6] >> 1) - 3) / 9))); else if (b[3] === 0x22 || (b[3] === 0x23 && s.sent)) { const now = pic(), m = screenMsg(ch, now, b[3] === 0x23 ? s.sent : null); s.sent = now; return [m]; }
      return [];
    },
  };
}
