// Alesis Strike: its SD card for the computer alone. Over USB the card is a drive of the computer at any time (Alesis's editor guide),
// and the Strike uses it as well. Message 0E says who may use the unit's two drives (OS 1.50, disk\diskmux.c, run in an emulator:
// tools/alesis/emu/check_strike.mjs, part 'usb'; never tried on a real Strike):
//   F0 00 00 0E 48 0E <internal memory> <SD card> F7    1 the Strike, 2 the computer, 10h the Strike only reads
// The unit goes back to its start-up state, 11 03, ten seconds after the last such message.
import { h, toast, confirmDialog } from '../../core/ui/dom.js';
import { HEAD } from './alesis-strike-files.js';

export const REPEAT = 3000, OP = 0x0e;
export const CARD_TO_COMPUTER = Uint8Array.from([...HEAD, OP, 0x11, 0x02, 0xf7]), CARD_SHARED = Uint8Array.from([...HEAD, OP, 0x11, 0x03, 0xf7]);
const TITLE = 'Use the card as a USB drive';
export const CAVEATS = [
  'Untested: this message was found in the Strike\'s own software and has never been tried on a real Strike. Copy the card\'s files to this computer first.',
  'It needs a USB cable from the Strike to this computer. Over MIDI sockets no drive appears.',
  'The Strike cannot use its card meanwhile: your own kits, samples and loops may not load, and it may say "SD Card is in use by USB". Do not save or record on it.',
  'It lasts only while this device stays open here. Ten seconds after the editor stops, the Strike takes its card back by itself.',
  'Eject the drive on the computer before you stop, pull the cable or switch the Strike off. Otherwise files on the card can be damaged.',
];
const state = new WeakMap(); // the open device -> { timer }
export const isOn = (g) => state.has(g);
const send = (g, m) => Promise.resolve(g.client.send(m)).catch((err) => g.error?.(err, TITLE));

const askUser = (title, lines, ok, danger) => confirmDialog(title, h('div', lines.map((t) => h('p', t))), ok, danger);

export async function start(g, { confirm = askUser, every = setInterval, say = toast } = {}) {
  if (isOn(g)) return true;
  if (!(await confirm(TITLE, CAVEATS, 'Use as a USB drive', true))) return false;
  if (isOn(g) || g.destroyed) return isOn(g);
  const tick = () => { if (g.destroyed || g.connected === false) { end(g); return; } send(g, CARD_TO_COMPUTER); };
  const st = { timer: every(tick, REPEAT) }; state.set(g, st);
  g.leaveGuards?.set('strike-usb', { asks: () => isOn(g), ask: () => stop(g, { confirm, say }) });
  st.off = g.on?.('destroyed', () => end(g));
  tick(); g.emit?.('strike-card');
  return true;
}
function end(g) { const st = state.get(g); if (!st) return; clearInterval(st.timer); state.delete(g); g.leaveGuards?.delete('strike-usb'); st.off?.(); g.emit?.('strike-card'); }
/** Give the card back to the Strike as well. False: the user stays. */
export async function stop(g, { confirm = askUser, say = toast } = {}) {
  if (!isOn(g)) return true;
  if (!(await confirm('Give the card back to the Strike', ['Eject the drive on the computer first, so that everything is written to the card.'], 'It is ejected'))) return false;
  end(g); await send(g, CARD_SHARED);
  say('The Strike uses its card again. Choose the kit once more on the Strike to hear a changed one.', 'good', 5000);
  return true;
}
/** The button and the line under it, for the Card page. */
export const button = (g, guard) => h(`button.btn.small${isOn(g) ? '.danger' : ''}`, { title: 'Untested. While it is on, only the computer uses the card', onclick: guard(TITLE, () => (isOn(g) ? stop(g) : start(g))) }, isOn(g) ? 'Stop USB drive' : 'Use card as a USB drive... (untested)');
export const line = (g) => (isOn(g) ? h('div.notice.warn', h('b', 'The card belongs to the computer. '), 'Keep this device open here. Eject the drive on the computer before you stop, pull the cable or switch the Strike off.') : null);
