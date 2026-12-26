// The Panel page of the S-50: keys of its panel and its dial over SysEx. No manual names this; its program takes a key code at place 2400
// and steps of the dial at 2403 (it sends its own there too). It does not tell which page it shows, so only keys are here that cannot start
// anything on any page: Command / Execute and Enter are left out, and Disk, Rec and Aux with them.
import { h, shortNote } from '../../core/ui/dom.js';

const KEY = 0x2400, DIAL = 0x2403;
export const GROUPS = [['Pages', [['Play', 0x88], ['Edit', 0x89], ['Func', 0x8b], ['MIDI', 0x8c], ['Patch', 0x98]]], ['Menu', [...Array.from({ length: 8 }, (_, i) => [`P${i + 1}`, 0x90 + i]), ['Page −', 0x9a, 'Previous page'], ['Page +', 0x99, 'Next page']]], ['Cursor', [['←', 0x1d, 'Left'], ['→', 0x1c, 'Right'], ['↑', 0x1e, 'Up'], ['↓', 0x1f, 'Down']]]];
export const TURNS = [-10, -1, 1, 10];

export function panelPage({ model, devOf, putMsgs }) {
  const send = (g, at, v) => g.client.send(putMsgs(devOf(g.ctx), at, Uint8Array.of(v & 255))[0]), press = (g, key) => send(g, KEY, key[1]), turn = (g, n) => send(g, DIAL, n);
  function view(root, g) {
    const button = (label, title, f) => h('button.btn', { type: 'button', title, 'aria-label': title, onclick: async () => { try { await f(); } catch (e) { g.error(e, 'Panel'); } } }, label), row = (name, items) => h('div.row', h('span.muted', { style: 'min-width:5em' }, name), ...items);
    root.append(h('div.card.col', ...GROUPS.map(([name, keys]) => row(name, keys.map((k) => button(k[0], `Press ${k[2] ?? k[0]} on the unit`, () => press(g, k))))), row('Dial', TURNS.map((n) => button(n > 0 ? `+${n}` : `−${-n}`, `Turn the dial by ${n > 0 ? '+' : '−'}${Math.abs(n)}`, () => turn(g, n)))),
      shortNote(`These buttons press the keys of the ${model}. Look at its own screen for the result.`), shortNote('This is not in the manual. Command / Execute, Enter, Disk, Rec and Aux are left out, because they start disk work, deletes and sampling. Use them on the unit.')));
  }
  return { key: 'panel', label: 'Panel', icon: '▦', view, press, turn };
}
