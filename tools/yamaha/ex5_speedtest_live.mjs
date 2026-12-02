// The editor's own Measure speed (js/devices/generic/speedtest.js measureSpeed) against an EX5 on a real port, through
// tools/korg/midi_bridge.py: the user, 2026-12-02: "measure speed doesn't work on the EX5 -- it says it isn't
// responding after 4000MS". The test touches only the voice edit buffer and puts it back; this script also compares the
// edit buffer before and after.
//
// usage: node tools/yamaha/ex5_speedtest_live.mjs [port]   (default KS4; the port must be free)
import { spawn } from 'node:child_process';
import { Emitter } from '../../js/core/emitter.js';
import { DeviceClient } from '../../js/core/midi/device-client.js';
import { measureSpeed, speedObject } from '../../js/devices/generic/speedtest.js';
import { loadObject } from '../../js/devices/generic/objects.js';

const port = process.argv[2] || 'KS4';
const def = (await import('../../js/devices/defs/yamaha-ex5.js')).default;
const hex = (b) => Buffer.from(b).toString('hex');

/** A transport over the bridge: send(bytes, at) at that performance.now() time; 'sysex' for each SysEx received. */
class BridgeTransport extends Emitter {
  constructor(name) {
    super();
    this.p = spawn('python', ['-I', 'tools/korg/midi_bridge.py', name], { stdio: ['pipe', 'pipe', 'inherit'] });
    let buf = '';
    this.p.stdout.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line.startsWith('recv ')) { const m = Uint8Array.from(Buffer.from(line.slice(5), 'hex')); if (m[0] === 0xf0) this.emit('sysex', m); }
        if (line.startsWith('error')) { console.error(line); process.exit(1); }
      }
    });
  }
  send(bytes, at) {
    const write = () => this.p.stdin.write(`send ${hex(bytes)}\n`);
    const wait = at === undefined ? 0 : at - performance.now();
    if (wait > 1) setTimeout(write, wait); else write();
  }
  close() { this.p.stdin.write('quit\n'); }
}

const transport = new BridgeTransport(port);
await new Promise((r) => setTimeout(r, 800)); // the bridge opens the port
const client = new DeviceClient(transport, { minGap: def.minGap ?? 20, deviceId: 0 }, { deviceName: 'EX5' });
client.gapAfterFn = (bytes) => def.gapAfter(bytes, g.ctx);
const g = { def, entry: { model: 'EX5' }, ctx: { deviceId: 0, channel: 0, data: {} }, client, transport, connected: true, objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = d; } };
const obj = speedObject(def);
try {
  const before = Uint8Array.from(await loadObject(g, obj));
  console.log(`edit buffer before: ${before.length} bytes`);
  const t0 = Date.now();
  const r = await measureSpeed(g, { onProgress: (t) => console.log(`  ${((Date.now() - t0) / 1000).toFixed(1)} s  ${t}`) });
  console.log('result:', JSON.stringify({ receiveBps: r.receiveBps, sendGap: r.sendGap, bulkGap: r.bulkGap, sendBps: r.sendBps, restored: r.restored, diff: r.diff.length, runs: r.runs }));
  const after = Uint8Array.from(await loadObject(g, obj));
  console.log('edit buffer after equal to before:', after.every((x, i) => x === before[i]) && after.length === before.length);
} catch (err) {
  console.log('FAILED:', err.message);
} finally {
  transport.close();
  setTimeout(() => process.exit(0), 500);
}
