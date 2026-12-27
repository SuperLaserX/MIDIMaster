// Nord Modular G2: the text of a value as the unit shows it. The scales are in clavia-g2-modules.js; a scale can depend on
// other values or modes of the module (an oscillator shows notes, frequencies or partials).
import { MODULES, SETTINGS, TEXTS } from './clavia-g2-modules.js';

const LISTS = []; const lines = (i) => (LISTS[i] ||= TEXTS[i].split('|'));
// Operator, Coarse: ratio or fixed frequency, both with Fine in them
const digits = (x) => (x >= 1000 ? x.toFixed(0) : x >= 100 ? x.toFixed(1) : x >= 10 ? x.toFixed(2) : x.toFixed(3));
const operator = (values) => Array.from({ length: 32 }, (_, c) => { const fine = values[4] || 0; return values[2] ? `${digits(10 ** ((c & 3) + fine / 100))} Hz` : `x${((c || 0.5) * (100 + fine) / 100).toFixed(2)}`; });

/** The values a scale depends on: numbers of parameters, then of modes. */
export const readsWith = (type, n) => { const s = MODULES[type]?.params[n]?.[3]; return type === 180 && n === 3 ? [2, 4] : Array.isArray(s) ? s[0] : null; };
/** The texts of all values of parameter `n`; past the parameters come the modes. */
export function valueTexts(type, n, values = []) {
  const M = MODULES[type]; if (!M) return []; if (n >= M.params.length) return M.modes[n - M.params.length]?.[1] || [];
  if (type === 180 && n === 3) return operator(values.length ? values : M.params.map((p) => p[2]));
  const s = M.params[n][3]; if (!Array.isArray(s)) return lines(s);
  const now = s[0].map((i) => values[i] ?? (i < M.params.length ? M.params[i][2] : 0)); return lines(s[1][now.join()] ?? s[1][now.map((v, i) => (i ? 0 : v)).join()] ?? Object.values(s[1])[0]);
}
/** The same for the patch's own settings; `group` as in SETTINGS. */
export const settingTexts = (group, n) => lines(SETTINGS[group].params[n][3]);
