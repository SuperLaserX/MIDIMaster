// Shared by the editors of Akai's first samplers (akai-s612.js, akai-s700-common.js): asking the unit, and the wave
// of a 12-bit sample with its points.
export const wireMs = (n) => n * 0.32; // DIN MIDI: 320 us a byte
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Send bytes and wait for the first message ok() takes; null when none comes in ms after they went out. */
export function ask(api, bytes, ok, ms) {
  const tr = api.g.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
  return new Promise((resolve, reject) => {
    let timer = null;
    const off = tr.on('sysex', (raw) => { if (ok(raw)) end(resolve, Uint8Array.from(raw)); });
    const end = (f, v) => { clearTimeout(timer); off?.(); f(v); };
    timer = setTimeout(() => end(resolve, null), wireMs(bytes.length) + ms);
    Promise.resolve(api.g.client.send(bytes)).catch((e) => end(reject, e));
  });
}

/** A 12-bit word (0-4095, 2048 = silence) and the two 7-bit bytes these samplers send it as: low 5 bits, high 7. */
export const wordAt = (d, i) => (d[2 * i + 1] << 5) | (d[2 * i] >> 2);
export const putWord = (d, i, w) => { d[2 * i] = (w & 31) << 2; d[2 * i + 1] = w >> 5; };
/** The loudest point, 0-100 %. */
export function peakOf(d, n = d.length >> 1) { let p = 0; for (let i = 0; i < n; i++) p = Math.max(p, Math.abs(wordAt(d, i) - 2048)); return Math.round((p * 100) / 2048); }

/** The wave as a picture; marks: [[word, 'Start'], ...]. */
export function waveCard(d, words, marks = []) {
  const NS = 'http://www.w3.org/2000/svg', el = (tag, o) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(o)) e.setAttribute(k, v); return e; };
  const W = 512, H = 96, box = document.createElement('div'), step = words / W; let path = '';
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `The wave${marks.map(([v, t]) => `, ${t} at ${v}`).join('')}` });
  svg.style.cssText = 'display:block;width:100%;height:96px';
  for (let x = 0; x < W; x++) {
    let lo = 2048, hi = 2048;
    for (let i = Math.floor(x * step), e = Math.max(i + 1, Math.floor((x + 1) * step)); i < e; i++) { const v = wordAt(d, i); if (v < lo) lo = v; if (v > hi) hi = v; }
    path += `M${x + 0.5} ${(H - (hi * H) / 4096 - 0.4).toFixed(1)}V${(H - (lo * H) / 4096 + 0.4).toFixed(1)}`;
  }
  svg.append(el('path', { d: path, stroke: 'currentColor', fill: 'none', opacity: marks.length ? 0.6 : 1 }));
  for (const [v] of marks) svg.append(el('path', { d: `M${(v / step).toFixed(1)} 0V${H}`, stroke: 'var(--accent, #3b82f6)', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', fill: 'none' }));
  box.append(svg);
  if (marks.length) {
    const row = document.createElement('div'); row.style.cssText = 'position:relative;height:18px;font-size:12px;margin-bottom:6px';
    // names that would run into one another stand together
    const at = [...marks].sort((a, b) => a[0] - b[0]).reduce((l, [v, t]) => { const p = (v / words) * 100, q = l[l.length - 1]; if (q && p - q[0] < 14) q[1] += ` · ${t}`; else l.push([p, t]); return l; }, []);
    for (const [p, t] of at) { const s = document.createElement('span'); s.textContent = t; s.style.cssText = p > 70 ? `position:absolute;right:${(100 - p).toFixed(1)}%` : `position:absolute;left:${p.toFixed(1)}%`; row.append(s); }
    box.append(row);
  }
  return box;
}
