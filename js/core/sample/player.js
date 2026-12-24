// Hearing a sample (Web Audio): one at a time.
//   play({ channels, rate }, { from, to, loop, onEnd }) (async), stop(), position() -> frame or null, playing(key)

let ctx = null; let now = null;

export function stop() { const n = now; now = null; if (n) { n.node.onended = null; try { n.node.stop(); } catch { /* not started */ } n.onEnd?.(); } }
export async function play({ channels, rate }, { from = 0, to = channels[0].length, loop = false, onEnd = null, key = null } = {}) {
  stop();
  if (to <= from) return;
  ctx ??= new AudioContext();
  const mine = { key, node: null };
  if (ctx.state === 'suspended') await ctx.resume();
  const two = channels.slice(0, 2); const buf = ctx.createBuffer(two.length, to - from, rate);
  two.forEach((x, i) => buf.copyToChannel(x.subarray(from, to), i));
  stop();
  const node = ctx.createBufferSource(); node.buffer = buf; node.loop = loop; node.connect(ctx.destination);
  Object.assign(mine, { node, onEnd, at: ctx.currentTime, from, to, rate, loop });
  node.onended = () => { if (now === mine) stop(); };
  now = mine; node.start();
}
export const playing = (key) => !!now && now.key === key;
export function position() {
  if (!now) return null;
  const n = now.to - now.from; const f = (ctx.currentTime - now.at) * now.rate;
  return now.from + (now.loop ? f % n : Math.min(n, f));
}
