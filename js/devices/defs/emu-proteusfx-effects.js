// E-mu Proteus FX: its two effects, which serve the whole unit. They are parameters of their own (numbers 2381-2405), read and set
// one by one; emu-proteus-common.js takes them in for the model with `fx`.
import { word, setWord } from './emu-proteus-params.js';
import { EFFECTS_A, EFFECTS_B } from './emu-proteusfx-data.js';

export const FX_FIRST = 2381, FX_COUNT = 25;
export const FX_NUMBERS = Array.from({ length: FX_COUNT }, (_, i) => FX_FIRST + i);
const VALUES = 10, HALVES = [[0, EFFECTS_A, 'Effect A'], [11, EFFECTS_B, 'Effect B']];
const find = (list, v) => list.find(([n]) => n === v);
/** What a setting starts with when its effect is chosen here (the unit's own start values are not printed). */
const START = { 'Decay Time': 140, Ambience: 50, 'LFO Rate': 50, 'LFO Depth': 50, 'Min Delay': 36, 'Min Freq': 15, Feedback: 60, 'Input Filter': 128, 'Output Filter': 128, 'Output Volume': 100 };
const start = ([label, [lo, hi]]) => Math.max(lo, Math.min(hi, START[label] ?? 100));
const at = (i) => ({ num: FX_FIRST + i, offset: 2 * i, size: 2, get: (d) => word(d, i), set: (d, v) => { setWord(d, i, v); } });

export const effectParams = () => {
  const out = [];
  for (const [w, list, group] of HALVES) {
    out.push({ key: `e${w}`, group, label: 'Type', ...at(w), control: 'list', options: list.map(([n, name]) => [n, name]), type: true, help: 'The settings of a new effect start with plain values',
      set: (d, v) => { if (word(d, w) === v) return; setWord(d, w, v); const s = find(list, v)?.[2] ?? []; for (let i = 0; i < VALUES; i++) setWord(d, w + 1 + i, s[i] ? start(s[i]) : 0); } });
    for (let i = 0; i < VALUES; i++) out.push({
      key: `e${w + 1 + i}`, group, label: `Setting ${i + 1}`, ...at(w + 1 + i), min: -127, max: 255,
      dynamic: (d) => { const s = find(list, word(d, w))?.[2][i]; return s ? { hidden: false, label: s[0], min: s[1][0], max: s[1][1], help: s[2] } : { hidden: true }; },
    });
  }
  const percent = (i, label, max, help) => out.push({ key: `e${22 + i}`, group: 'Amounts', label, ...at(22 + i), min: 0, max, format: (v) => (v > 100 ? 'Only' : `${v}%`), help });
  percent(0, 'A amount', 100, 'How much of the sound is effect A'); percent(1, 'B amount', 100, 'How much of the sound is effect B'); percent(2, 'B into A', 101, 'Effect B through effect A. Only: effect B is not heard by itself');
  return out;
};
/** The numbers that count now: a setting the effect has not can change another one (manual p. 114). */
export const inUse = (d) => FX_NUMBERS.filter((_, i) => !HALVES.some(([w, list]) => i > w + (find(list, word(d, w))?.[2].length ?? VALUES) && i <= w + VALUES));
export const initEffects = () => { const d = new Uint8Array(2 * FX_COUNT); setWord(d, 11, 128); return d; };

export function effectsOf(M, { isProteus, setMessages, message }) {
  const isPart = (m) => isProteus(m, 3) && m.length >= 10 && (m.length - 6) % 4 === 0 && m[5] + (m[6] << 7) >= FX_FIRST && m[5] + (m[6] << 7) < FX_FIRST + FX_COUNT;
  const all = (dev, d, from = 0, to = FX_COUNT) => { const l = inUse(d).filter((n) => n >= FX_FIRST + from && n < FX_FIRST + to); return l.flatMap((n) => setMessages(dev, [[n, word(d, n - FX_FIRST)]])); };
  const from = (msgs, d = initEffects()) => { for (const m of msgs) for (let i = 5; i + 4 < m.length; i += 4) { const n = m[i] + (m[i + 1] << 7) - FX_FIRST; if (n >= 0 && n < FX_COUNT) { d[2 * n] = m[i + 2]; d[2 * n + 1] = m[i + 3]; } } return d; };
  const ask = (dev, n) => message(dev, 2, n & 127, n >> 7);
  return {
    isPart, from,
    simulate() {
      const d = initEffects();
      return { data: d, has: (n) => n >= FX_FIRST && n < FX_FIRST + FX_COUNT, get: (n) => word(d, n - FX_FIRST), set: (n, v) => { const i = n - FX_FIRST, half = HALVES.find(([w]) => w === i); setWord(d, i, v); if (half) for (let k = 0; k < VALUES; k++) { const s = find(half[1], v)?.[2][k]; setWord(d, i + 1 + k, s ? s[1][1] : 0); } } };
    },
    object: ({ dev, reply }) => ({
      key: 'effects', page: 'Effects', icon: '≋', label: 'Effects', size: 2 * FX_COUNT, init: initEffects, params: effectParams(), cols: 4, mainlib: false, generator: false, autoLoad: true,
      layout: [{ group: 'Effect A' }, { group: 'Effect B' }, { group: 'Amounts' }],
      fetch: async (api) => { const l = []; for (const n of FX_NUMBERS) l.push(await reply(api, 2, [n & 127, n >> 7], (raw) => isPart(raw) && raw.length === 10 && raw[5] + (raw[6] << 7) === n, 1500)); return from(l); },
      // (the unit loads its own values with a new effect: the ones shown here follow at once)
      sendParam: (p, v, d, ctx) => { if (!p.type) return setMessages(dev(ctx), [[p.num, v]]); const x = Uint8Array.from(d), w = p.num - FX_FIRST; p.set(x, v); return all(dev(ctx), x, w, w + 1 + VALUES); },
      sendAll: { label: 'Send', memory: true, title: 'Send both effects and the amounts; the unit keeps them at once', build: (d, ctx) => all(dev(ctx), d) },
      toSyx: (d, ctx) => all(dev(ctx), d), fromSyx: (msgs) => { const l = msgs.filter(isPart); return l.length ? from(l) : null; },
      note: 'Two effects for the whole unit. Output of a channel (Master page) or, with P, Mix output of its preset brings the sound into them. The unit keeps each change at once.',
    }),
    items: (msgs) => { const l = msgs.filter(isPart); if (!l.length) return []; const d = from(l); return [{ key: 'effects', label: 'Effects', name: '', object: 'effects', data: d, msgs: all(l[0][3], d) }]; },
    step: (dev) => ({ label: 'Effects', bytes: (ctx) => FX_NUMBERS.map((n) => ask(dev(ctx), n)), expect: FX_COUNT, timeout: 3000, seconds: 1, accept: isPart }),
    midiNotes: ['Controllers 91, 93 and 92 are the amounts of effect A, effect B and B into A; 12 and 13 move the setting of effect A and B that was changed last.', 'Bank select (controllers 0 and 32) takes banks 0 to 3 of 128 presets.'],
  };
}
