// Shapes for a Free EG curve of the AN1x: values 0-255 around 128.
/** Shape k over as many points as `points` has; the last three change the curve that is there. */
export function sampleShape(k, points, cycles = 4, random = Math.random) {
  const n = points.length, phase = (i) => ((i / n) * cycles) % 1;
  switch (k) {
    case 'up': return points.map((_, i) => (255 * i) / (n - 1));
    case 'down': return points.map((_, i) => 255 - (255 * i) / (n - 1));
    case 'tri': return points.map((_, i) => { const p = phase(i); return 255 * (p < 0.25 ? 0.5 + 2 * p : p < 0.75 ? 1.5 - 2 * p : 2 * p - 1.5); });
    case 'sine': return points.map((_, i) => 128 + 127 * Math.sin(2 * Math.PI * phase(i)));
    case 'square': return points.map((_, i) => (phase(i) < 0.5 ? 255 : 0));
    case 'random': { const steps = Array.from({ length: cycles * 4 }, () => 255 * random()); return points.map((_, i) => steps[Math.floor((i / n) * steps.length)]); }
    case 'invert': return points.map((v) => Math.min(255, 256 - v));
    case 'back': return points.slice().reverse();
    case 'smooth': return points.map((v, i) => ((points[i - 1] ?? v) + 2 * v + (points[i + 1] ?? v)) / 4);
    default: return points.map(() => 128);
  }
}
