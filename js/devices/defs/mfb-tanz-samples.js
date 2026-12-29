// WAV and AIFF files into the 32 sample places of the Tanzmaus (16 of SP1, 16 of SP2), 12 bits at 44.1 kHz. The unit never sends a sample back.
import { openOne, askNew, PICK } from '../../core/sample/keep.js';
import { pickFiles } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import * as D from './mfb-tanz-data.js';

export const RATE = 44100, GAP = 22;
const seconds = (n) => (n < 1 ? 'half a second' : n === 1 ? '1 second' : `${n} seconds`), placeText = (sp, n) => `SP${sp + 1} sample ${n + 1}`;
export const sampleAction = (M) => ({
  label: 'Send a sample…', title: 'Put a WAV or AIFF file into one of the 32 sample places', needs: 'sysex',
  run: async (api, { pick = pickFiles, gap = GAP } = {}) => {
    const g = api.g, picked = []; for (const f of await pick(PICK, true)) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); if (!picked.length) return false;
    const r = await openOne(picked, { readSide: () => null, mine: () => false, words: 0 }), x = await askNew(api, r, { model: M.name, words: D.sampleWords(15), rates: [{ hz: RATE }] }); if (!x) return false;
    const fits = D.upTo(32).map((i) => [i >> 4, i & 15]).filter(([, n]) => D.sampleWords(n) >= x.values.length);
    const f = await api.form('Send a sample', [{ key: 'place', label: 'Place', type: 'select', value: '0', options: fits.map(([sp, n], i) => ({ value: String(i), label: `${placeText(sp, n)} (${seconds(D.sampleSeconds(n))})` })) }], 'Send', `"${r.name}" replaces the sample there. It cannot be read back first. Stop the ${M.name} and leave Record mode.`); if (!f) return false;
    const [sp, n] = fits[Number(f.place) || 0], total = D.sampleCount(n), list = D.sampleMessages(M, sp, n, x.values);
    await g.client?.drain?.();
    const done = await startTransfer(g, { title: `Sending "${r.name}"`, direction: 'send', stopped: `Stopped. ${placeText(sp, n)} is not complete: send a sample there again.`, done: () => `"${r.name}" is ${placeText(sp, n)}. ${x.text}`,
      run: async (io) => { let k = 0; io.signal?.addEventListener?.('abort', () => g.transport?.send?.(Uint8Array.from([0xf0, 0, 0x21, 0x0b, M.model, 0, 7, 0xf7])), { once: true }); for (const m of list) { io.send(m); await io.wait(gap); k += 1; if (k % 11 === 0) io.progress(k, total, placeText(sp, n)); } return true; } });
    return Boolean(done);
  },
});
