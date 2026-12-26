// Texts shared by the editors of the Boss Loop Stations.
export const measures = (n) => `${n} measure${n > 1 ? 's' : ''}`;
/** The length of a loop at 44.1 kHz. */
export const seconds = (frames) => { const s = frames / 44100; return s < 60 ? `${s.toFixed(2)} s` : `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; };
/** A text of the display in sentence case, its short words as they are. */
export function nice(t) {
  if (!/[A-Z]{3}|TR\d|LO-FI/.test(t) || /OCT$|OCT&|MEAS$|PF$|^CC#|SHOT$/.test(t)) return t.replace(/^1SHOT$/, '1Shot').replace(/^(\d+)MEAS$/, (_, n) => measures(Number(n))).replace(/^ONE SHOT$/, 'One shot').replace('+2 OCT & VIBRATO', '+2 OCT and vibrato');
  const s = t.toLowerCase().replace(/\b(fx|tr\d?|ctl\d|exp\d?|eq|usb|midi|djs|cc|od|ds|rx)\b/g, (w) => w.toUpperCase()).replace(/FX ([abc])\b/, (_, x) => `FX ${x.toUpperCase()}`).replace('DJS', 'DJs').replace('lo-fi', 'Lo-Fi').replace('tgt TR', 'TGT TR').replace('naturalcomp', 'Natural comp').replace('jingl', 'Jingle').replace(/play lev$/, 'play level').replace('typ ', 'type ').replace(/^track(\d)/, 'Track $1').replace('lineout', 'Line out').replace('memory number', 'Memory number');
  return s[0].toUpperCase() + s.slice(1);
}
