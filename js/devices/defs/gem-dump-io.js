// Reading whole dumps from Generalmusic units (Equinox, WK6 / WK8 LE, PS2600), and "Take wave". Messages: gem-equinox-protocol.js.
import { toast } from '../../core/ui/dom.js';
import * as X from './gem-equinox-protocol.js';
import * as S from './gem-equinox-sound.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const chan = (ctx) => ({ channel: (ctx?.deviceId ?? 0) & 15 });
export const three = (n) => String(n + 1).padStart(3, '0');

/** Everything of one kind the unit holds: its files; [] when it holds none. Throws when the unit does not answer at all. */
export async function readKind(api, type, model) {
  const o = chan(api.ctx), client = api.g.client;
  // an empty unit does not answer a dump request, so ask something it always answers first
  await client.request(Uint8Array.from(X.askLive(10, 0, 0, 1, o)), { match: (_m, raw) => !!X.parseLive(raw), timeout: 3000 });
  const raws = []; let want = Infinity;
  const take = (raw) => { const m = X.parseMessage(Array.from(raw)); if (!m || !(m.step === X.STEP.header ? m.type === type : m.step === X.STEP.packet && raws.length)) return false; if (m.step === X.STEP.header) { raws.length = 0; want = 1 + X.packetsOf(m.size); } raws.push(Array.from(raw)); return true; };
  try {
    await client.request(Uint8Array.from(X.requestDump(type, o)), { collect: (_m, raw) => take(raw), complete: () => raws.length >= want, quiet: 4000, timeout: 9000 });
  } catch (e) { if (raws.length) throw new Error(`The ${model}'s dump stopped half way. Read it again.`); if (e?.cancelled) throw e; return []; }
  return X.readDumps(raws)[0]?.files ?? [];
}

/** One kind as a step of the complete dump. `d`: an entry of DUMPS. */
export const dumpStep = (d, label, seconds) => ({
  label, separate: true, bytes: (ctx) => X.requestDump(d.type, chan(ctx)), gap: 300, timeout: 9000, quiet: 4000, seconds, silentOk: d.type !== 0,
  accept: (raw) => { const m = X.parseMessage(Array.from(raw)); return !!m && (m.step === X.STEP.header ? m.type === d.type : m.step === X.STEP.packet); },
  expect: (got) => { const m = got[0] && X.parseMessage(Array.from(got[0])); return m?.step === X.STEP.header && got.length >= 1 + X.packetsOf(m.size); },
});

/** What a message is, in words. `kindOf`: the name of a dump's type. */
export function describeMessage(raw, model, kindOf) {
  const m = X.parseMessage(Array.from(raw));
  if (m) return m.step === X.STEP.header ? `${model} ${kindOf(m.type)} dump, ${m.count} file${m.count === 1 ? '' : 's'}` : m.step === X.STEP.packet ? `${model} dump, packet ${m.seq}${m.ok ? '' : ' (damaged)'}` : `${model} ${{ [X.STEP.request]: 'dump request', [X.STEP.cancel]: 'dump cancelled', [X.STEP.again]: 'asks for a packet again', [X.STEP.ack]: 'packet received' }[m.step] ?? 'message'}`;
  return raw[1] === X.MAKER && (raw[2] & 0xf0) === 0x30 ? `${model} setting${raw[3] === 0 ? ' request' : ''}` : null;
}

/** "Take wave" of a Sound page. part: soundPart() of the unit; known: Map(bank * 128 + program -> the editor's bytes). */
export async function takeWave(api, { model, part, known, soundName, nameAt }) {
  const waveOf = (d, l, e) => nameAt(d, part.oscAt(d, l, e) + 2, 12);
  const oscillators = (d) => upTo(3).flatMap((l) => upTo(2).filter((e) => part.oscAt(d, l, e)).map((e) => ({ value: `${l}:${e}`, label: `${l ? `Layer ${l + 1} osc` : 'Osc'} ${e + 1} (${waveOf(d, l, e) || 'no wave'})` })));
  if (!known.size) { toast(`The ${model} holds no user sound. Save one there first: its wave travels with it.`, 'warn', 8000); return; }
  const from = [...known].flatMap(([k, d]) => oscillators(d).map((o) => ({ value: `${k}:${o.value}`, label: `User ${(k >> 7) + 1} ${three(k & 127)} ${soundName(d)}, ${o.label}` })));
  const r = await api.form('Take wave', [{ key: 'from', label: 'From', type: 'select', value: from[0].value, options: from }, { key: 'to', label: 'For', type: 'select', value: '0:0', options: oscillators(api.data) }], 'Take', 'A wave brings its key zones along. The other settings stay.');
  if (!r) return;
  const [k, l, e] = r.from.split(':').map(Number), [tl, te] = r.to.split(':').map(Number);
  const source = S.parseSound(part.soundBytes(known.get(k)));
  api.setData(part.editSound(Uint8Array.from(api.data), (s) => { S.copyWave(s.layers[tl].elements[te], source.layers[l].elements[e]); if (source.sign === S.SIGN.samples) s.sign = source.sign; }));
}
