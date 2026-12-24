// The walk of tests/audition-audit.test.js: every sound object (obj.toCommon) of every definition that has a whole send
// (obj.sendAll), with what it states about that send and a print of the message it builds. Nothing is sent anywhere.
//
// state: 'memory' (sendAll.memory: true), 'buffer' (sendAll.memory: false), 'question' (sendAll.question), or null.
// print: the first bytes of the first message for a new object on channel 1, device ID 0 ('-' when the send builds
//        nothing or needs a unit): a send that changes its command is audited again.
// store: true when the whole send is the very message that stores the object into memory slot 1 or 2.

const hex = (m, n) => Array.from(m).slice(0, n).map((x) => Number(x).toString(16).padStart(2, '0')).join(' ');
const same = (a, b) => a.length > 0 && a.length === b.length && a.every((m, i) => m.length === b[i].length && m.every((x, k) => x === b[i][k]));

export async function auditionCandidates() {
  const { DEF_IDS, loadDef, getDevice } = await import('../../js/devices/registry.js');
  const { asList } = await import('../../js/devices/generic/objects.js');
  const rows = [];
  for (const id of DEF_IDS) {
    const def = await loadDef(id);
    const entry = getDevice(id);
    for (const obj of def?.objects || []) {
      if (!obj.toCommon || !obj.sendAll) continue;
      const s = obj.sendAll;
      const ctx = { channel: 0, deviceId: 0, entry, data: {}, names: {}, loaded: new Set(), settings: {}, link: null };
      const row = { id, key: obj.key, obj, def, entry, state: s.memory === true ? 'memory' : s.memory === false ? 'buffer' : typeof s.question === 'function' ? 'question' : null, print: '-', store: false };
      let whole = null;
      try { whole = asList(s.build(obj.init(), ctx)).map((m) => Array.from(m)).filter((m) => m.length); } catch { whole = null; }
      if (whole?.length) {
        row.print = hex(whole[0], 6);
        const sl = obj.slots;
        if (sl?.store) {
          try {
            const banks = (typeof sl.banks === 'function' ? sl.banks(ctx) : sl.banks).filter(([b]) => sl.writable?.(b, ctx) !== false);
            const stored = (i) => asList(sl.store(banks[0][0], i, ctx, obj.init())).map((m) => Array.from(m)).filter((m) => m.length);
            row.store = banks.length > 0 && (same(whole, stored(0)) || same(whole, stored(1)));
          } catch { row.store = false; }
        }
      }
      rows.push(row);
    }
  }
  return rows;
}
