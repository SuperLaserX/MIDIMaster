// The D-50's SysEx frame and the place of its reverb types 17-32, shared by the D-50 family and the V-Synth XT's VC-1.
import { dt1Chunks, parseDt1, intToAddr, addrToInt } from '../../core/midi/roland.js';

export const MODEL = [0x14];
export const ALEN = 3;
const CMDS = [0x12, 0x42]; // DT1 and the handshake DAT carry the same address + data
export const REVERB = addrToInt([0x03, 0x60, 0x00]);
export const REVERB_SIZE = 0x178;
export const parse = (raw) => parseDt1(raw, MODEL, ALEN, CMDS);
/** DT1 messages for `data` at `addr`, 256 bytes per message as the D-50 sends them. */
export const dt1s = (dev, addr, data) => dt1Chunks(MODEL, dev, intToAddr(addr, ALEN), data, 256);
