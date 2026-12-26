// The Korg TRITON design puts a dump for a bank or number it does not have over other data: every definition of it refuses to send one.
import test from 'node:test';
import assert from 'node:assert/strict';

const H = (family, ...b) => Uint8Array.from([0xf0, 0x42, 0x30, family, ...b, 0, 0, 0xf7]);
/** id: family, program / combination / kit / arpeggio dump functions, banks (program, combination), kits, patterns */
const UNITS = {
  'korg-triton-rack': [0x50, 0x4c, 0x4d, 14, 13, 144, 328], 'korg-triton': [0x50, 0x4c, 0x4d, 6, 4, 64, 232], 'korg-triton-studio': [0x50, 0x4c, 0x4d, 13, 12, 144, 507],
  'korg-triton-extreme': [0x50, 0x4c, 0x4d, 13, 12, 144, 507], 'korg-karma': [0x5d, 0x72, 0x73, 6, 6, 64, 0],
  'korg-microx': [0x7a, 0x4c, 0x4d, 5, 3, 40, 251], 'korg-x50': [0x7a, 0x4c, 0x4d, 4, 3, 40, 251], 'korg-triton-le': [0x63, 0x4c, 0x4d, 4, 3, 24, 216], 'korg-tr': [0x63, 0x4c, 0x4d, 4, 3, 24, 216],
};
for (const [id, [family, prog, combi, banks, combis, kits, arps]] of Object.entries(UNITS)) {
  test(`${id}: no dump goes to a bank or number the unit does not have`, async () => {
    const def = (await import(`../js/devices/defs/${id}.js`)).default;
    const mx = family === 0x7a || family === 0x63;
    const no = (m, why) => { assert.match(String(def.neverSend(m)), /overwrites other data/, why); assert.ok(def.skipOnSend(m)); };
    const yes = (m, why) => assert.equal(def.neverSend(m), null, why);
    for (const [f, n] of [[prog, banks], [combi, combis]]) {
      yes(H(family, f, 0, 0x20 | (n - 1), 127), 'the last bank');
      yes(H(family, f, 0, 0x10 | (n - 1), 0), 'the last bank whole');
      yes(H(family, f, 0, 0, 0), 'all');
      no(H(family, f, 0, 0x20 | n, 0), 'one bank too many');
      no(H(family, f, 0, 0x10 | n, 0), 'a bank too many');
    }
    const kit = (n) => H(family, 0x52, mx ? 1 : 1 | ((n >> 7) << 4), n & 127, 0);
    yes(kit(kits - 1)); no(kit(kits)); yes(H(family, 0x52, 0, 0, 0));
    if (arps) { const arp = (n) => H(family, 0x69, 0x40, n >> 7, n & 127); yes(arp(arps - 1)); no(arp(arps)); }
  });
}

// The M50 family does not check them either (tests/helpers/korg-m50-emu.js ran the units' own programs).
for (const id of ['korg-m50', 'korg-krome', 'korg-m3']) {
  test(`${id}: no write goes to a place the unit does not have`, async () => {
    const { default: def, _test: { M, T, init } } = await import(`../js/devices/defs/${id}.js`), { banksOf } = await import('../js/devices/defs/korg-m50-layout.js'), ctx = { deviceId: 0 };
    const at = (kind, bank, n, code = null) => { const m = Uint8Array.from(M.data(ctx, kind, bank, n, init[kind]())), o = T.head ? 6 : 8; if (code !== null) m[o] = code; return m; };
    const no = (m, why) => { assert.match(String(def.neverSend(m)), /has not/, why); assert.ok(def.skipOnSend(m), why); }, yes = (m, why) => assert.equal(def.neverSend(m), null, why);
    for (const kind of ['program', 'combi']) {
      const banks = banksOf(T, kind);
      for (const b of [banks[0], banks.at(-1)]) { yes(at(kind, b.id, 127), `${kind} ${b.label}`); const m = at(kind, b.id, 127); m[T.head ? 7 : 9] = 1; no(m, `${kind} ${b.label} above 127`); }
      for (const code of [0x3d, 0x3f, 0x7f]) no(at(kind, banks[0].id, 0, code), `${kind} bank ${code}`);
    }
    yes(at('kit', 0, T.kits - 1), 'the last kit'); { const m = at('kit', 0, T.kits - 1); m[T.head ? 8 : 10] = 0x7f; no(m, 'a kit too many'); }
  });
}
