// Theme: dark, light or following the system, an accent colour and a text size. The page uses Web
// Awesome's theme (css/theme.css): the wa-dark / wa-light class picks its colours and the accent
// becomes Web Awesome's brand colour, a scale of tones from dark (05) to light (95) around it.

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return [242, 181, 68];
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const css = (rgb) => `rgb(${rgb.join(',')})`;
const luminance = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

// ------------------------------------------------------------ the accent by rule (WCAG contrast)
// The accent is a setting: a pale one on a white card, or a dark one on a dark card, would give lines, arcs and
// texts nobody can see. So the colour drawn is the chosen one moved towards black (light theme) or white (dark
// theme) in steps of 5 % until it has the contrast its use needs against the card: 3:1 for lines, arcs and the
// focus ring (--accent), 4.5:1 for text (--accent-text). Fills keep the chosen colour (--accent-fill): their label
// has its own colour (--accent-ink).
const linear = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
/** WCAG relative luminance of [r, g, b]. */
export const relativeLuminance = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
/** WCAG contrast ratio of two [r, g, b] colours (1 to 21). */
export function contrast(a, b) {
  const x = relativeLuminance(a);
  const y = relativeLuminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** The card colour of each theme (css/theme.css --wa-color-surface-default; tests/contrast.test.js keeps them equal). */
export const CARD = { dark: [0x14, 0x15, 0x18], light: [0xff, 0xff, 0xff] };
/** The accent `hex` as drawn in `mode` ('dark' | 'light') with at least `ratio` against the card: [r, g, b]. */
export function accentFor(hex, mode, ratio) {
  const rgb = hexToRgb(hex);
  const to = mode === 'light' ? [0, 0, 0] : [255, 255, 255];
  for (let step = 0; step <= 20; step++) {
    const c = mix(rgb, to, step * 0.05);
    if (contrast(c, CARD[mode]) >= ratio) return c;
  }
  return to;
}

/** Web Awesome's tone steps: 50 is the accent itself, lower is darker, higher is lighter. */
export const TONES = [5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95];
export function brandTones(hex) {
  const rgb = hexToRgb(hex);
  return Object.fromEntries(TONES.map((n) => {
    const t = n === 50 ? 0 : n > 50 ? ((n - 50) / 50) ** 0.9 * 0.92 : ((50 - n) / 50) ** 0.75 * 0.88;
    return [String(n).padStart(2, '0'), css(n === 50 ? rgb : mix(rgb, n > 50 ? [255, 255, 255] : [8, 8, 10], t))];
  }));
}

let media = null;
let current = null; // the settings last applied (the system theme can change later)

export function applyTheme(settings) {
  current = settings;
  const root = document.documentElement;
  const resolve = () => (settings.theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : settings.theme === 'light' ? 'light' : 'dark');
  const setMode = () => {
    const mode = resolve();
    root.dataset.theme = mode;
    root.classList.toggle('wa-dark', mode === 'dark');
    root.classList.toggle('wa-light', mode === 'light');
  };
  setMode();
  if (!media) {
    media = matchMedia('(prefers-color-scheme: light)');
    media.addEventListener('change', () => { if (current?.theme === 'system') applyTheme(current); });
  }
  const rgb = hexToRgb(settings.accent);
  const light = root.dataset.theme === 'light';
  for (const [n, c] of Object.entries(brandTones(settings.accent))) root.style.setProperty(`--wa-color-brand-${n}`, c);
  // lines, arcs and texts in the accent colour: by rule, so that every accent shows on the card (accentFor)
  const mode = light ? 'light' : 'dark';
  root.style.setProperty('--accent', css(accentFor(settings.accent, mode, 3)));
  root.style.setProperty('--accent-text', css(accentFor(settings.accent, mode, 4.5)));
  root.style.setProperty('--accent-fill', css(rgb));
  root.style.setProperty('--accent-rgb', rgb.join(','));
  root.style.setProperty('--accent-ink', luminance(rgb) > 0.55 ? '#1b1406' : '#ffffff');
  root.style.fontSize = `${Math.round(14 * (settings.fontScale || 1))}px`;
  root.dataset.density = settings.density || 'comfortable';
}
