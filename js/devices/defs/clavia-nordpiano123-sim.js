// A Nord Piano, Piano 2 or Piano 3 for demo mode and the tests: requests, dumps, controllers and program changes by the rules
// the unit's own program follows (tests/clavia-nordpiano123-emu.test.js runs the same against it).
const NAMES = ['Grand', 'Upright Room', 'Tine Chorus', 'Wah Clav', 'Grand Strings'];
function demoProgram(U, n) {
  const d = U.initProgram(), k = n % 5, w = (id, v) => { if (U.has(id)) U.write(d, id, v); };
  w('type', [0, 1, 2, 4, 0][k]); w('m', n % 3); w('verbOn', 1); w('wet', 25 + (n % 7) * 5); w('verb', n % 3);
  if (k === 0) { w('res', 1); w('acoustics', 1); w('eqOn', 1); w('treble', 80); }
  if (k === 2) { w('fx2On', 1); w('fx2', 3); w('rate2', 50); w('delOn', 1); w('delWet', 30); w('ampOn', 1); w('drive', 30); }
  if (k === 3) { w('fx1On', 1); w('fx1', 6); w('rate1', 70); w('var', n % 4); }
  if (k === 4) { w('synOn', 1); w('synLvl', 70); w('attack', 60); w('release', 95); w('sample', n % 40); } else w('synOn', 0);
  return U.withName(d, `${NAMES[k]} ${Math.floor(n / 5) + 1}`);
}

export const simulatorOf = (U) => () => {
  const programs = new Map(), filled = Math.min(U.count, 130), program = (n) => programs.get(n) ?? (n < filled ? demoProgram(U, n) : null);
  const st = { edit: program(0).slice(), selected: 0, bank: 0, live: false, channel: 0, programs };
  return {
    state: st,
    handle(b) {
      const kind = b[0] & 0xf0;
      if (kind === 0xb0 || kind === 0xc0) {
        if ((b[0] & 15) !== st.channel) return [];
        if (kind === 0xb0) {
          if (b[1] === 32) st.bank = b[2]; else if (b[1] === 48 && U.model === 0x28) st.live = b[2] > 42; else if (b[1]) U.applyController(st.edit, b[1], b[2]);
          return [];
        }
        const n = (U.banks > 1 ? st.bank : 0) * U.places + b[1];
        if (st.live || b[1] >= U.places || n >= U.count || (n === st.selected && U.model !== 0x28)) return [];
        // an empty place loads the start values and leaves the name; the Nord Piano only leaves the sound
        st.selected = n; const d = program(n); if (d || U.model !== 0x0f) st.edit = (d ?? U.withName(U.initProgram(), U.nameOf(st.edit))).slice();
        return [];
      }
      if (!U.isOurs(b)) return null;
      if (U.isAsk(b)) { if (b[6] === 1) return [U.encodeEdit(st.edit)]; const d = program(b[8]); return d ? [U.encodeStored(b[8], d)] : []; }
      if (U.isEdit(b)) st.edit = U.decode(b); else if (U.isStored(b) && U.numberOf(b) < U.count) programs.set(U.numberOf(b), U.decode(b));
      return [];
    },
  };
};
