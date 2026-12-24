// An LA unit's own OS (tools/roland/la/) behind the editor's client. Needs the images in re/roland/la/; `have(id)` says so.
import { existsSync, readFileSync } from 'node:fs';
import { LoopbackTransport } from '../../js/core/midi/loopback.js';
import { DeviceClient } from '../../js/core/midi/device-client.js';
import { asList } from '../../js/devices/generic/objects.js';

const DIR = new URL('../../re/roland/la/', import.meta.url);
const UNITS = { 'roland-mt32': ['mt32', 'mt32_107.bin'], 'roland-mt32-104': ['mt32', 'mt32_104.bin'], 'roland-mt32-204': ['mt32', 'mt32_204.bin'], 'roland-cm32l': ['mt32', 'cm32l_102.bin'], 'roland-d110': ['d110', 'd110_113.bin', 'd110.nv'], 'roland-d110-106': ['d110', 'd110_106.bin', 'd110_106.nv'],
  'roland-d10': ['d10', 'd10_106.bin', 'd10.nv'], 'roland-d10-102': ['d10', 'd10_102.bin', 'd10.nv'], 'roland-d20': ['d20', 'd20_112.bin', 'd20_112.nv', 'd20c_111.bin', 'd20_preset.bin'], 'roland-d20-100': ['d20', 'd20_100.bin', 'd20_100.nv', 'd20c_111.bin', 'd20_preset.bin'], // the 1.00 sound board with the 1.11 sequencer board: the 1.00 one is not whole
  'roland-gr50': ['gr50', 'gr50_114.bin', 'gr50.nv'], 'roland-gr50-113': ['gr50', 'gr50_113.bin', 'gr50.nv'] };
const file = (f) => new URL(f, DIR);
export const have = (...ids) => ids.every((id) => UNITS[id].slice(1).every((f) => existsSync(file(f)))) && existsSync(file('d110_preset.bin')) && existsSync(new URL('../../tools/roland/la/machine.mjs', import.meta.url));
export const tones = (id) => Object.values(JSON.parse(readFileSync(file(`tones_${id === 'roland-d10' ? 'd110' : id.replace('roland-', '')}.json`), 'utf8'))).flat().map((t) => Uint8Array.from(t));

export async function unit(id, nvram) {
  const [kind, rom, nv, seq, presets] = UNITS[id];
  if (kind === 'd20') {
    const { D20Machine } = await import('../../tools/roland/la/d20.mjs');
    return new D20Machine({ rom: readFileSync(file(rom)), seq: readFileSync(file(seq)), presets: readFileSync(file(presets)), nvram: nvram ?? readFileSync(file(nv)) }).boot(2500);
  }
  const { LaMachine } = await import('../../tools/roland/la/machine.mjs');
  const m = new LaMachine({ kind, rom: readFileSync(file(rom)), presets: kind === 'mt32' ? null : readFileSync(file('d110_preset.bin')), nvram: nvram ?? (nv ? readFileSync(file(nv)) : null) });
  return m.boot({ mt32: 1600, d110: 1200, d10: 4000, gr50: 1500 }[kind]);
}

/** Press a button of the D-10, D-20 or GR-50 (its number in the key matrix). */
export function press(m, k, t = 80) { m.keys[k >> 3] &= ~(1 << (k & 7)); m.ms(t); m.release(); m.ms(t); return m.lcd(); }
export const GR50_KEY = { tune: 0, right: 1, left: 17, page: 2, next: 3, up: 4, int: 5, ext: 8, com: 9, play: 11, part: 12, system: 21 };
export const D10_KEY = { mode: 29, exit: 0, start: 34, stop: 33, rhythm: 27, pageUp: 31 };

/** The emulated unit as the device behind the editor's own client and api. `sent` holds every message. */
export function connect(m, def, model = 'LA') {
  const sent = [];
  const handle = (d) => {
    sent.push(Array.from(d));
    const pause = def.gapAfter?.(d) ?? 0; // the unit's time, not the test's
    return m.midi([Array.from(d)], { quiet: d[0] === 0xf0 && d[4] === 0x11 ? (m.kind === 'gr50' ? 250 : 90) : 25 + pause, limit: 30000 }).map((x) => Uint8Array.from(x));
  };
  const t = new LoopbackTransport({ id: 'roland-la', model, sysex: '41' }, { ...def, simulate: () => ({ handle }) });
  const client = new DeviceClient(t, { minGap: 0, timeout: 1500 });
  const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: { patch: new Map() } };
  const api = { g: { client, demo: true, setBusy() {} }, ctx, send: (out) => { for (const b of asList(out)) client.send(Uint8Array.from(b)); }, toast() {}, refresh() {} };
  const push = (out) => { for (const b of asList(out)) handle(Uint8Array.from(b)); };
  return { api, ctx, client, sent, push, handle };
}
