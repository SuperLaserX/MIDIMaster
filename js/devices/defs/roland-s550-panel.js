// The Panel page of the S-550: the keys of its panel over SysEx. No manual names this; its program takes a key code at place 8000 and tells
// its page group at 8002. Command and Execute (they start disk work, deletes and writes) are not here, and no key is sent while the unit
// shows its Disk or Utility pages.
import { h, clear, shortNote } from '../../core/ui/dom.js';
import { dt1, rq1, intToAddr } from '../../core/midi/roland.js';

const AT = 0x10000, STATE = 0x10004, MODES = ['PLAY', 'EDIT', 'DISK', 'FUNC', 'MIDI', 'UTILITY'];
export const SAFE = [0, 1, 3, 4], GROUPS = [['Pages', [['Play', 0x88], ['Edit', 0x89], ['Func', 0x8b], ['MIDI', 0x8c]]], ['Menu', [['Menu', 0x1c], ['Sub menu', 0x1d]]], ['Cursor', [['←', 0x91, 0x99, 'Left'], ['→', 0x90, 0x98, 'Right'], ['↑', 0x92, 0x9a, 'Up'], ['↓', 0x93, 0x9b, 'Down']]], ['Value', [['Dec', 0x95, 0x9d], ['Inc', 0x94, 0x9c]]], ['Numbers', [...Array.from({ length: 10 }, (_, i) => [String(i), 0x30 + i]), ['Enter', 0x0d]]]];
export const keyMsg = (dev, code) => Uint8Array.from(dt1([0x1e], dev, intToAddr(AT), [code >> 4, code & 15]));

export function panelPage({ model, devOf }) {
  const nib = (b) => (b[9] << 4) | b[10], mode = async (g) => { let m = null; await g.client.request(Uint8Array.from(rq1([0x1e], devOf(g.ctx), intToAddr(STATE), 2)), { match: (_x, raw) => { const b = raw ?? _x; if (b[3] !== 0x1e || b[4] !== 0x12 || b[7] !== 0 || b[8] !== 4 || b[6] !== 4) return false; m = nib(b); return true; }, timeout: 1500 }); return m; };
  /** One key, down and up. Page keys work from everywhere; the others only on pages without disk work. -> the page group after it. */
  async function press(g, key) {
    const [, down, up] = key, dev = devOf(g.ctx); if (down < 0x88 || down > 0x8c) { const now = await mode(g); if (!SAFE.includes(now)) throw new Error(`The ${model} shows its ${MODES[now] ?? 'unknown'} pages. Select Play, Edit, Func or MIDI first.`); }
    await g.client.send(keyMsg(dev, down)); if (up) await g.client.send(keyMsg(dev, up)); return mode(g);
  }
  function view(root, g) {
    const at = h('div', 'Page of the unit: not read yet.'), box = h('div.col'); let busy = false;
    const run = (f) => async () => { if (busy) return; busy = true; try { const m = await f(); clear(at).append(`Page of the unit: ${MODES[m] ?? 'unknown'}`); } catch (e) { g.error(e, 'Panel'); } finally { busy = false; } };
    for (const [name, keys] of GROUPS) box.append(h('div.row', h('span.muted', { style: 'min-width:5em' }, name), ...keys.map((k) => h('button.btn', { type: 'button', title: `Press ${k[3] ?? k[0]} on the unit`, 'aria-label': k[3] ?? k[0], onclick: run(() => press(g, k)) }, k[0]))));
    root.append(h('div.card.col', h('div.card-title', h('h2', 'Panel'), h('button.btn', { type: 'button', title: 'Ask which pages the unit shows', onclick: run(() => mode(g)) }, 'Read')), at, box,
      shortNote(`These buttons press the keys of the ${model}. Look at its own screen for the result.`), shortNote('This is not in the manual. Command and Execute are left out, because they start disk work and deletes. The disk pages can only be used on the unit.')));
  }
  return { key: 'panel', label: 'Panel', icon: '▦', view, press, mode };
}
