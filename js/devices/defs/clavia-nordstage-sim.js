// A Nord Stage Classic or EX for demo mode and the tests: requests, dumps, controllers and program changes by the rules
// its OS follows (tests/clavia-nordstage-emu.test.js runs the same against the OS).
import * as D from './clavia-nordstage-data.js';
import { WAVES } from './clavia-nordstage-texts.js';

const { range } = D;
const NAMES = ['Grand', 'Soul Organ', 'Suitcase', 'Slow Pad', 'Clav Funk', 'Fat Bass'];

function demoProgram(n) {
  const d = D.initProgram(), k = n % 6, w = (id, v, p = 'A') => D.write(d, p, id, v);
  const only = (part, p = 'A') => [['organ', '9:4'], ['piano', '9:10'], ['synth', '9:16']].forEach(([x, id]) => w(id, x === part ? 1 : 0, p));
  if (k === 1) { [8, 8, 8, n % 9, 0, 0, 0, 0, 3].forEach((v, i) => w(`2:${37 + i}`, v)); w('8:4', 1, 'P'); w('2:55', 1); w('8:2', n % 12 === 1 ? 64 : 127, 'P'); } else if (k === 3 || k === 5) {
    only('synth'); w('5:9', k === 3 ? 0 : 2); w('5:10', k === 3 ? (n * 5) % WAVES[0].length : n % 4); w('5:15', k === 3 ? 90 : 48); w('5:16', 30); w('5:21', k === 3 ? 70 : 0); w('5:22', k === 3 ? 80 : 40); w('5:23', k === 3 ? 1 : 0); w('5:11', 50);
    D.setBits(d, D.field('A', '5:15').morph[0], 30);
  } else { only('piano'); const kind = [3, 0, 0, 0, 2, 0][k]; w('4:8', kind); w('4:3', [0, 3, 4, 5, 6, 1][kind]); w('4:5', n % 3); w('7:5', k === 2 ? 1 : 0); w('7:2', 1); w('7:1', 1); }
  w('8:9', 1, 'P'); w('8:7', 30, 'P'); w('8:10', n % 5, 'P');
  if (k === 0) { w('1:6', 1, 'P'); w('1:4', 3, 'P'); w('9:16', 1); w('9:17', 0); w('9:11', 2); w('5:9', 2); w('5:15', 60); }
  return D.withName(d, `${NAMES[k]} ${Math.floor(n / 6) + 1}`);
}
function demoSound(b, i) {
  const d = D.initSound(), w = (id, v) => D.write(d, 'S', id, v);
  w('5:9', [2, 0, 1][b]); w('5:10', (i * 3) % WAVES[[2, 0, 1][b]].length); w('5:15', [50, 90, 110][b] + (i % 10)); w('5:16', (i * 7) % 60); w('5:11', (i * 13) % 100); w('5:21', b === 1 ? 75 : 0); w('5:22', 50 + b * 10); w('5:23', b === 1 ? 1 : 0); w('5:3', b === 1 ? 20 : 0);
  return D.withName(d, `${['Bass', 'Pad', 'Synth'][b]} ${i + 1}`);
}

export const simulator = (ex) => () => {
  const programs = new Map(), sounds = new Map();
  const program = (n) => programs.get(n) ?? (n < 120 || n > 125 ? demoProgram(n) : null); // the last page is empty, as a user's may be
  const sound = (b, i) => sounds.get(`${b}:${i}`) ?? (b < 3 && i < 60 ? demoSound(b, i) : null);
  const st = { edit: program(0).slice(), selected: 0, channels: [0, 1], programs, sounds };
  const reply = (m) => { m[2] = 0x7f; let s = 0; for (const x of m.slice(0, -2)) s = (s + x) & 127; m[m.length - 2] = s; return [m]; };
  return {
    state: st,
    handle(b) {
      const kind = b[0] & 0xf0, panel = st.channels.indexOf(b[0] & 15);
      if (kind === 0xb0 || kind === 0xc0) {
        if (panel < 0) return [];
        if (kind === 0xb0) D.applyController(st.edit, 'AB'[panel], b[1], b[2], ex);
        else { st.selected = b[1]; st.edit = (program(b[1]) ?? D.withName(D.initProgram(), 'Empty Program')).slice(); }
        return [];
      }
      if (!D.isOurs(b)) return null;
      const [, , , , type, x, y, z] = b;
      if (D.isAsk(b)) {
        if (type === 0x38) return reply(D.encodeProgram(0, st.edit));
        if (type === 0x39) { const d = x < D.PAGES && y < 6 && program(x * 6 + y); return d ? reply(D.encodeStored(0, x * 6 + y, d)) : []; }
        if (type === 0x30) { const p = x < 2 ? x : D.read(st.edit, 'P', '1:2'); return reply(D.encodeSynth(0, p, D.withName(D.soundOf(st.edit, 'AB'[p]), 'Panel'))); }
        const d = x < 3 && y < 99 && sound(x, y);
        return d ? reply(D.encodeSound(0, x, y, d)) : [];
      }
      if (D.isProgram(b) && D.known(b)) { if (type === D.EDIT) st.edit = D.decode(b); else programs.set(y, y < D.COUNT ? D.decode(b) : D.withName(D.decode(b), 'No name')); }
      else if (D.isSound(b) && D.known(b)) { if (type === D.SYNTH) st.edit = D.withSound(st.edit, 'AB'[D.read(st.edit, 'P', '1:2')], D.decode(b)); else if (y < 3 && z < 99) sounds.set(`${y}:${z}`, D.decode(b)); }
      return [];
    },
  };
};
