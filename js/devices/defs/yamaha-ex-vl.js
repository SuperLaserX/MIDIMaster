// Yamaha EX5 / EX5R: the VL side. The VL element data (yamaha-vl.js: 1387 bytes, model 57h) of the VL edit buffer
// (20 00 00: the VL wave of the VL voice selected on the unit, loaded when the voice is selected) and of the 16 user
// VL voices (31 00 nn = VL257-VL272, the waves 257-272 a voice's VL element can play). docs/devices/yamaha-ex5.md "VL".

import { exRequest, exParam, exBulk, parseExBulk, parseExParam, VL_ID } from './yamaha-ex-sysex.js';
import { vlParams, vlValue, VL_SIZE, VL_SECTIONS, vlName, setVlName, vlToCommon, vlFromCommon } from './yamaha-vl.js';

// InitVL: the user VL voices of an EX5 as found (all 16 identical, read from the unit 2026-11-30; the INIT data
// is not in the main or TG ROM: the VL board has it)
const INIT_VL_HEX =
  '496e6974564c202020200002007f0302003c000200210962007f010100000040000000400002002d00000040000000400002011e00000040' +
  '00000040007f00000000006d007f20297f34003800510058005800580002080078007f267c6105000010650101594d000051017f73017f73' +
  '017f73017f73017f73017f73017f003945000051016761016761016752341c4d0c5100510014300048044902301e0551167d227f0a007800' +
  '78007800780078007f0a00780078007800780078007f0a00780078007800780078000000400a007800780078007800780078007800763f09' +
  '47774f7f5809580958095809580900012a20003528001c30001538000f3e000c44000349017b56017360015f6f014b6f014b6f014b6f014b' +
  '6f014b6f014b6f014b004a360e3c0b61106c1a771d771d771d771d7f7f2700003b00005700005700005700005700004105400545075a155a' +
  '1500076d1a6d24702c75407e407e407e407e14000000000000000000000100407f0a00200040006000600001000a0020004d00557e557e7f' +
  '7f0000000000020a004000780078007800000a004000780078007800070a7f0034002138001c3c000845000049000c49000c49000c49000c' +
  '430030710d386e0c3c6309455f0849640949640949640949640929003822003c040040000045030049280049280049280049280000010601' +
  '34340000000041000e001e450020002849002400245b004c004f6d007900576d007900576d007900576d007900576d007900576d00790057' +
  '6d007900572a1b34067a400f004916074d0005610b0e610b0e610b0e610b0e610b0e610b0e610b0e610b0e001e252c293c3f553f6a1d6a1d' +
  '6a1d6a1d3f2c004014602f6d3b6d3b6d3b000000000000000000000000000000000000000000003e00000000000000000014000000000000' +
  '00033e2075630c640c650c000a00780079007a007f000000000000000000000000000f0a007800000a00780000000a007800780078003130' +
  '013b6e3c6e3d6e007f007f2b1479457945000a0078007800243256166f516f5d736d116d16003c003c003d007f2a001e461e114e33056708' +
  '2875411a017f044304570569060232660000500000007f0b006d006d006d005f4000420042004200773e005500550055004b06007d007d00' +
  '7d007f1e006d056d056d05730000470073007b0001000000000000004c24005b007f000000004c24005b003f04007d006600000000000000' +
  '0000400018290052000000000000267f140001603b30004500027f017d631c005a0000007f000000007f000000007f000000007f00000000' +
  '7f000000007f00000000000000001833037734037b40037f41037548037b4900034f000b55037f55037f55037f55037f55037f007d007d00' +
  '7d007d007d007d007d007d007d007d007d007d007d007d007d007d007d007d007d0147021c0272034a04200475054c062306790752082608' +
  '7f094d0a230a7a0b5a0c2f0d040d5c0e330f070f5f1036110d1165123d1316136e1446151f1576164f17271804185d19371a141a6c1b481c' +
  '201c7e1d5d1e3a1f161f702049185b19341a0c1a621b3a1c151c711d491e241e7d1f57202d210921632242232124072467253e261e267c27' +
  '592832290c29642a422b152b6f2c4a2d252e002e5b2f31300c305f312e3200324f331c336d343b350a355a362a370139373a283a7c3b703c' +
  '683d613e333f30403141024207430e441c452f4649476b487d487d2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2c2d2b2c2e2b' +
  '2b252d32332b2d2b2b2c2b2c2b2c2c2c2c2c2d2c2c2c2c2d2e2e2e2e2e2e2e2f2f2e2f2f2d2c2d2d2d2c2d2e2d2e2e2f2e2f303031313031' +
  '302f2e2e3132313131303130312f2e302f2f30302e2c2b2e212b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b00';
export const initVl = () => Uint8Array.from(INIT_VL_HEX.match(/../g).map((x) => parseInt(x, 16)));

const dev = (ctx) => (ctx?.deviceId ?? 0) & 0x0f;
const EDIT = [0x20, 0, 0];
const userAddr = (i) => [0x31, 0, i];
const same = (a, b) => a.every((x, i) => x === b[i]);
/** A VL bulk (raw 7-bit data) at addr, or any VL bulk when addr is not given. */
export const isVlBulk = (raw, addr) => { const b = parseExBulk(raw); return !!b && b.id === VL_ID && (!addr || same(b.addr, addr)); };
export function decodeVl(raw) {
  const b = parseExBulk(raw);
  if (!b?.ok || b.raw.length !== VL_SIZE) throw new Error('The VL data arrived damaged (checksum or length).');
  return Uint8Array.from(b.raw);
}
export const vlMsg = (dv, d, addr = EDIT) => exBulk(dv, VL_ID, addr, Array.from(d, (x) => x & 0x7f));

const params = vlParams();
const addrOf = (off) => [0x20, off >> 7, off & 0x7f];

export const vlObj = {
  key: 'vl', page: 'VL', icon: '♪', label: 'VL element', size: VL_SIZE,
  init: initVl,
  params,
  sections: VL_SECTIONS.map(([key, label]) => ({ key, label })),
  warning: 'The VL edit buffer holds the VL wave of the VL voice selected on the EX5 (Voice mode). A VL user voice (VL257-272) is played by a voice whose VL element uses that wave number. The EX7 has no VL (EX5 and EX5R only).',
  name: (d) => vlName(d),
  setName: (d, n) => setVlName(d, n),
  request: (ctx) => exRequest(dev(ctx), VL_ID, EDIT),
  match: (raw) => isVlBulk(raw, EDIT),
  decode: (raw) => decodeVl(raw),
  sendParam: (p, v, d, ctx) => (p.whole ? vlMsg(dev(ctx), d) : exParam(dev(ctx), VL_ID, addrOf(p.vl.offset), vlValue(d, p), p.vl.size)),
  sendAll: { label: 'Send to VL edit buffer', title: 'Send the VL element to the EX5 VL edit buffer (the VL voice selected)', build: (d, ctx) => vlMsg(dev(ctx), d) },
  receive: (raw, d, ctx) => {
    if (isVlBulk(raw, EDIT)) { try { return decodeVl(raw); } catch { return null; } }
    const pc = parseExParam(raw);
    if (!pc || pc.id !== VL_ID || pc.dev !== dev(ctx) || pc.addr[0] !== 0x20) return null;
    const off = pc.addr[1] * 128 + pc.addr[2];
    const p = params.find((x) => x.vl.offset === off);
    if (!p || pc.bytes !== p.vl.size) return null;
    const n = Uint8Array.from(d);
    if (p.vl.size === 2) { n[off] = (pc.value >> 7) & 0x7f; n[off + 1] = pc.value & 0x7f; } else n[off] = pc.value & 0x7f;
    return n;
  },
  toSyx: (d, ctx) => [vlMsg(dev(ctx), d)],
  fromSyx: (msgs) => { const m = msgs.find((r) => isVlBulk(r)); return m ? decodeVl(m) : null; },
  actions: [
    { label: 'Init', title: 'InitVL (the EX5 user VL voices as initialised)', run: (api) => api.setData(initVl()) },
  ],
  // the name as one text box (generic/namefield.js): 10 characters 32-126 (the unit stores 7Fh as 7Eh), each changed
  // character sent as a parameter change (what Rename used to send for all ten); it replaces the Name card
  nameField: {
    length: 10, get: vlName, set: setVlName, group: 'Name', help: 'Printable ASCII',
    send: (d, ctx, before) => Array.from({ length: 10 }, (_, i) => i).filter((i) => d[i] !== before?.[i]).map((i) => exParam(dev(ctx), VL_ID, addrOf(i), d[i], 1)),
  },
  slots: {
    label: 'User VL voices', banks: [[0, 'User VL']], count: 16,
    slotLabel: (bank, i) => `VL${257 + i}`,
    namesOnOpen: true,
    name: (d) => vlName(d),
    fetch: async (api, bank, i) => api.request(exRequest(dev(api.ctx), VL_ID, userAddr(i)), (raw) => isVlBulk(raw, userAddr(i)), (raw) => decodeVl(raw)),
    writable: () => true,
    store: (bank, i, ctx, d) => [vlMsg(dev(ctx), d, userAddr(i))],
    // measured (2026-11-30): the unit stores a user VL voice in its own canonical form: reserve bytes 61 / 69 become
    // 01 and the breakpoint bytes of some groups are rewritten; the same input always gives the same result and a
    // stored voice stored again comes back unchanged (idempotent). The VL edit buffer keeps a bulk exact.
    // docs/devices/yamaha-ex5.md "VL live checks"
    note: () => 'Store writes a user VL voice (VL257-272), played by a voice whose VL element uses that wave. The EX5 may adjust breakpoints as it stores: fetch the slot to see what it kept.',
  },
  toCommon: (d) => vlToCommon(d, { model: 'yamaha-ex5' }),
  fromCommon: (c, base) => vlFromCommon(c, base, initVl()),
};
