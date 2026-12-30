// The controls of the Sound page of the C15: every parameter of a sound, in the words and steps of the instrument. docs/devices/nonlinear-labs-c15.md.
import { textOf, valueOf, listOf, amountText } from './nonlinear-c15-texts.js';
import * as S from './nonlinear-c15-sound.js';

const SECTION = { Global: 'play', I: 'I', II: 'II' }, CENTRED = ['line', -100, 100, '%', 1], keyOf = (p) => `${{ Global: 'g', I: 'a', II: 'b' }[p.part]}${p.n}`, list = (words) => words.map((t, i) => [i, t]);
const MCM = /^(.*) to ([A-F])$/, IN_BOTH = /I-II/;
/** The name of a parameter as the C15 shows it now: some follow the type of the sound and the part. */
export function labelOf(p, type) { if (p.n === 406) return type ? 'Part Pan' : 'FX Pan'; if (!type || p.part === 'Global' || !IN_BOTH.test(p.label)) return p.label; const [me, you] = p.part === 'I' ? ['I', 'II'] : ['II', 'I']; return p.n === 346 ? `A/B ${you}` : p.label.replace(IN_BOTH, `${me}-${you}`); }
/** The macro control of a parameter as a text, '' without one. */
export const modText = (d, i) => { const s = S.source(d, i), p = S.PARAMS[i]; return s && p.mod ? `Macro ${S.MACROS[s - 1]} ${amountText(p.mod.scale, S.amount(d, i))}` : ''; };
export const textFor = (d, i, v = S.seen(d, i)) => { const p = S.PARAMS[i]; return S.centred(d, i) ? textOf(CENTRED, v, true) : textOf(p.scale, v, p.bip); };

function control(p, i) {
  const base = { key: keyOf(p), label: p.label, section: SECTION[p.part], group: p.group[2], offset: 16 + 8 * i, size: 1 }, m = MCM.exec(p.label);
  if (p.group[1] === 'MCM' || p.group[1] === 'CS') { base.section = 'hw'; base.group = (m ? m[1] : p.label).replace(/ Send$/, ''); if (m) base.label = `To macro ${m[2]}`; else base.label = / Send$/.test(p.label) ? 'Send' : 'Position'; }
  const change = (d, v) => { S.turn(d, i, v); }, words = listOf(p.scale), more = (d) => ({ ...(S.used(p, S.typeOf(d)) ? {} : { hidden: true }), ...(labelOf(p, S.typeOf(d)) !== p.label && !m ? { label: labelOf(p, S.typeOf(d)) } : {}), ...(p.mod && S.source(d, i) ? { help: `${modText(d, i)} (Macros page)` } : {}) });
  if (p.n === 249) return { ...base, control: 'list', options: list(words), get: (d) => Math.min(23, Math.round(S.get(d, i) * (S.voicesOf(d) - 1))), set: (d, v) => { const n = S.voicesOf(d) - 1; if (v !== Math.round(S.get(d, i) * n)) S.set(d, i, Math.min(n, v) / n); }, dynamic: (d) => ({ options: list(words.slice(0, S.voicesOf(d))), ...more(d) }) };
  if (words) { const n = words.length - 1, get = (d) => Math.max(0, Math.min(n, Math.round(S.get(d, i) * n))); return { ...base, options: list(words), ...(n > 1 ? { control: 'list' } : {}), get, set: (d, v) => { if (v !== get(d)) change(d, v / n); }, dynamic: more }; }
  const k = p.steps, get = (d) => Math.round(S.seen(d, i) * k), format = (v) => textOf(p.scale, v / k, p.bip), parse = (t) => { const v = valueOf(p.scale, t, p.bip); if (v === null) return null; const n = Math.round(v * k), want = textOf(p.scale, v, p.bip); return [n, n + 1, n - 1].find((x) => format(x) === want && x <= k) ?? n; }, hand = p.group[1] === 'CS' && p.lo < 0 && !p.bip;
  return { ...base, control: 'knob', min: p.bip ? -k : 0, max: k, ...(p.bip ? { center: 0 } : {}), format, parse, get, set: (d, v) => { if (v !== get(d)) change(d, v / k); }, dynamic: hand ? (d) => (turns(d, i) ? { min: -k, center: 0, format: (v) => textOf(CENTRED, v / k, true), parse: (t) => { const v = valueOf(CENTRED, t, true); return v === null ? null : Math.round(v * k); } } : {}) : more, ...(p.group[1] === 'MCs' && S.MACRO_IDS.includes(p.n) ? { relayout: true, help: 'Moves its targets too: Macros page.' } : {}) };
}
/** Whether a source, or what it sends, now counts from the centre. */
const HAND = [...S.PEDALS, ...S.RIBBONS], SEND = [398, 399, 400, 401, 404, 405, 410, 412], turns = (d, i) => { const n = S.PARAMS[i].n, k = SEND.indexOf(n); return S.centred(d, k < 0 ? i : S.at(`Global-${HAND[k]}`)); };
const extra = (k, group, label, more) => ({ key: `x${k}`, label, section: 'hw', group, offset: 16, size: 1, get: (d) => S.field(d, k), set: (d, v) => S.setField(d, k, v), ...more }), pitch = (k, group, label) => { const half = ['line', -48, 48, 'st', 2]; return extra(k, group, label, { control: 'knob', min: -4800, max: 4800, center: 0, get: (d) => Math.round(S.field(d, k) * 4800), set: (d, v) => { if (v !== Math.round(S.field(d, k) * 4800)) S.setField(d, k, v / 4800); }, format: (v) => textOf(half, v / 4800, true), parse: (t) => { const v = valueOf(half, t, true); return v === null ? null : Math.round(v * 4800); }, help: 'Moves the pitch of all keys.' }); };
const EXTRAS = [
  ...S.PEDALS.flatMap((_, k) => [extra(k, `Pedal ${k + 1}`, 'Also works as', { options: list(['Nothing more', 'Sustain', 'Sostenuto']), get: (d) => Math.round(S.field(d, k) * 2), set: (d, v) => S.setField(d, k, v / 2) }), extra(7 + k, `Pedal ${k + 1}`, 'When released', { options: list(['Stays', 'Returns to zero', 'Returns to centre']), relayout: true })]),
  pitch(4, 'Bender', 'Pitch up'), pitch(5, 'Bender', 'Pitch down'), pitch(6, 'Aftertouch', 'Pitch'),
  ...S.RIBBONS.flatMap((_, k) => [extra(11 + k, `Ribbon ${k + 1}`, 'When released', { options: list(['Stays', 'Returns to centre']), relayout: true }), extra(15 + k, `Ribbon ${k + 1}`, 'Touch', { options: list(['Absolute', 'Relative']) })]),
];
const type = { key: 'type', label: 'Type', section: 'play', group: 'Sound', offset: 0, size: 1, options: list(S.TYPES), readOnly: true, relayout: true, get: S.typeOf, set: () => {}, help: 'Change it with Convert, at the top of this page.' };
const ALL = [type, ...S.PARAMS.map(control), ...EXTRAS], RANK = ['Position', 'When released', 'Touch', 'Also works as', 'Pitch', 'Pitch up', 'Pitch down', 'Send'], rank = (p) => (RANK.includes(p.label) ? RANK.indexOf(p.label) : 20);
export const PARAMS = [...ALL.filter((p) => p.section !== 'hw'), ...ALL.filter((p) => p.section === 'hw').map((p, i) => [p, i]).sort((a, b) => a[0].group.localeCompare(b[0].group) || rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([p]) => p)];
export const SECTIONS = [{ key: 'play', label: 'Macros and master' }, { key: 'I', label: 'Part I' }, { key: 'II', label: 'Part II' }, { key: 'hw', label: 'Pedals, ribbons' }];
export const LAYOUT = [...new Set(PARAMS.map((p) => p.group))].map((group) => ({ group }));
