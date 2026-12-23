// A Nord Stage 2 for demo mode and the tests: requests, dumps, controllers and program changes by the rules its OS follows
// (tests/clavia-nordstage2-emu.test.js runs the same against the OS).
import * as D from './clavia-nordstage2-data.js';

const NAMES = ['Grand', 'Soul Organ', 'Suitcase', 'Slow Pad', 'Clav Funk'];
function demoProgram(n) {
  const d = D.initProgram(), k = n % 5, w = (id, v) => D.write(d, id, v);
  const only = (x) => ['organ', 'piano', 'synth'].forEach((p) => w(`${p}OnA`, p === x ? 1 : 0));
  if (k === 1) { [8, 8, 8, n % 9, 0, 0, 0, 0, 3].forEach((v, i) => w(`b${i + 1}IA`, v)); w('rotOn', 1); w('vibBOnIA', 1); w('rotFast', n % 10 > 5 ? 1 : 0); } else if (k === 3) {
    only('synth'); w('kindA', 5); w('waveA', (n * 5) % 62); w('freqA', 90); w('resA', 30); w('ampAA', 70); w('ampRA', 80); w('shapeA', 50); w('unisonA', 2);
    D.setBits(d, D.FIELDS.freqA.morph[0], 30);
  } else { only('piano'); w('typeA', [0, 0, 2, 0, 4][k]); w('mA', n % 3); w('fx2OnA', k === 2 ? 1 : 0); w('fx2TypeA', 4); }
  w('verbOn', 1); w('wet', 30); w('verb', n % 6);
  if (k === 0) { w('zones', 1); w('synthOnA', 1); w('synthZoneA', 0); w('pianoZoneA', 2); w('kindA', 1); w('freqA', 60); }
  return D.withName(d, `${NAMES[k]} ${Math.floor(n / 5) + 1}`);
}
function demoSound(i) {
  const d = D.initSound(), w = (id, v) => D.write(d, id, v, D.SOUND_FIELDS), k = i % 3;
  w('kind', [1, 5, 4][k]); w('wave', k ? (i * 3) % (k === 1 ? 62 : 37) : i % 4); w('freq', [50, 90, 110][k] + (i % 10)); w('res', (i * 7) % 60); w('shape', (i * 13) % 100); w('ampA', k === 1 ? 75 : 0); w('ampD', k === 1 ? 127 : 60); w('ampR', 40 + k * 10);
  return D.withName(d, `${['Bass', 'Pad', 'FM'][k]} ${i + 1}`);
}

export const simulator = () => {
  const programs = new Map(), sounds = new Map(), live = D.range(D.LIVE).map((i) => demoProgram(i));
  const program = (n) => programs.get(n) ?? (n < 200 ? demoProgram(n) : null), sound = (n) => sounds.get(n) ?? (n < 150 ? demoSound(n) : null);
  const st = { edit: program(0).slice(), selected: 0, bank: 0, live: null, channel: 0, programs, sounds };
  const setEdit = (d) => { st.edit = d; if (st.live != null) live[st.live] = d; };
  return {
    state: st,
    handle(b) {
      const kind = b[0] & 0xf0;
      if (kind === 0xb0 || kind === 0xc0) {
        if ((b[0] & 15) !== st.channel) return [];
        if (kind === 0xb0) { if (b[1] === 32) st.bank = b[2]; else if (b[1]) { const d = st.edit.slice(); if (D.applyController(d, b[1], b[2])) setEdit(d); } return []; }
        if (b[1] >= 100) { if (b[1] < 105) { st.live = b[1] - 100; st.edit = live[st.live].slice(); } } else if (st.bank < 4 && (st.live != null || st.selected !== st.bank * 100 + b[1])) { st.live = null; st.selected = st.bank * 100 + b[1]; st.edit = (program(st.selected) ?? D.initProgram()).slice(); }
        return [];
      }
      if (!D.isOurs(b)) return null;
      if (D.isAsk(b)) {
        const n = b[7] * 100 + b[8], some = (d, f) => (d ? [f(d)] : []);
        if (b[6] === D.ASK_EDIT) return [D.encodeEdit(st.edit)];
        if (b[6] === D.ASK_STORED) return some(b[7] < 4 && b[8] < 100 && program(n), (d) => D.encodeStored(n, d));
        if (b[6] === D.ASK_SOUND) return b[7] < 2 ? [D.encodeSlotSound(b[7], D.soundOf(st.edit, D.SLOTS[b[7]]))] : [];
        if (b[6] === D.ASK_STORED_SOUND) return some(b[7] < 3 && b[8] < 100 && sound(n), (d) => D.encodeStoredSound(n, d));
        return [];
      }
      if (D.isEdit(b)) setEdit(D.decode(b));
      else if (D.isStored(b)) { if (b[7] < 4 && b[8] < 100) programs.set(D.numberOf(b), D.decode(b)); } else if (D.isSlotSound(b)) { if (b[7] < 2) setEdit(D.withSound(st.edit, D.SLOTS[b[7]], D.decode(b))); } else if (D.isStoredSound(b) && b[7] < 3 && b[8] < 100) sounds.set(D.numberOf(b), D.decode(b));
      return [];
    },
  };
};
