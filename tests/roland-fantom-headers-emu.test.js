// The Fantom generation: one write and one request of each editor, F0 to F7, go into the routine of the unit's own OS that takes a message from the MIDI input;
// the OS judges maker, device ID, model ID, command and address, and ignores each message that is wrong in one of them. No OS of this family looks at the sum (skipped without its image).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headerCheck } from './helpers/roland-header-check.js';

let Unit = null, haveImage = () => false;
try { ({ Unit, haveImage } = await import('../tools/roland/fantom/unit.mjs')); } catch { /* the emulator is not in this copy */ }
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
/** Image, definition, and where its OS takes a whole message and where its timer goes on with a request. */
const UNITS = [['fx', 'fantom-x', 0x8c6c60e0, 0x8c093090], ['fxr', 'fantom-xr', 0x8c557460, 0x8c092e80], ['fxa', 'fantom-xa', 0x8c6e5950, 0x8c090360], ['fs', 'fantom-s', 0x8c64c910, 0x8c096e50], ['jg', 'juno-g', 0x8c95fed0, 0x8c0939f0], ['mc808', 'mc808', 0x8c0ed4f0, 0x8c088da0], ['mc909', 'mc909', 0x8c1dc950, 0x8c0566f0]];

for (const [id, file, receive, tick] of UNITS) test(`${file}: a whole message with a wrong header changes nothing and gets no answer`, { skip: haveImage(id) ? false : 'no OS image' }, async () => {
  const { default: def, _test: T } = await import(`../js/devices/defs/roland-${file}.js`), u = new Unit(id), { m } = u, P = 0x8fd10000;
  m.w8(u.at.deviceId, 0x10);
  const send = (msg) => { u.out = []; m.w32(P, msg.length); m.put(P + 4, Uint8Array.from(msg)); m.call(receive, [u.at.sysex, P], 2e8); for (let n = 0; n < 50 && (m.call(tick, [u.at.sysex + 36], 5e7) | 0) > 0; n++); return u.out; };
  for (const obj of def.objects.filter((o) => ['patch', 'performance', 'system'].includes(o.key))) await headerCheck({ model: T.MODEL, obj, send, ctx, lax: ['a request with a wrong checksum', 'a write with a wrong checksum'] });
});
