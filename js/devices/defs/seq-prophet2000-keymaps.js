// The Prophet 2000 / 2002 / 2002+ Key Maps page: what a map plays. The keys each sound of the map's half covers and the
// settings the map's global scaling gives it, worked out as the OS does for a preset (keyMap: A4F2 / A59F; scaledSound:
// A5BF / A67A in seq-prophet2000-format.js, checked against the OS's own tables in an emulator,
// tools/sequential/check_p2000.mjs). Prophet2012 shows a sound's "Key mapping in Map 1..G" and a map's "Scaled Values
// of Sound n"; this page shows both for all eight sounds of a map.
import { h, clear, toast } from '../../core/ui/dom.js';
import { SOUNDS, STAT, readSound, readMap, keyMap, scaledSound } from './seq-prophet2000-format.js';
import { SOUND_PARAMS, noteName } from './seq-prophet2000.js';
import { runJob } from './seq-prophet2000-samples.js';

const MAP_NAMES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'A', 'b', 'C', 'd', 'E', 'F', 'G'];
const color = (n) => `hsl(${(n * 67) % 360} 55% 52%)`;
const P = (key) => SOUND_PARAMS.find((p) => p.key === key);
const text = (key, v) => { const p = P(key); return p.options ? (p.options.find(([x]) => x === v)?.[1] ?? String(v)) : p.format ? p.format(v) : String(v); };
const short = (t) => String(t).replace(/ \(.*\)$/, '');
// the scaled record's bytes, shown as the panel shows the setting (record byte -> [label, sound parameter])
const COLUMNS = [
  ['Amp Attack', 4, 'ampAttack'], ['Amp Decay', 2, 'ampDecay'], ['Amp Sustain', 3, 'ampSustain'], ['Amp Release', 0, 'ampRelease'], ['Amp Alt. Release', 1, 'ampAltRelease'], ['Vel. Amp Peak', 5, 'ampPeak'],
  ['Filter Attack', 10, 'filAttack'], ['Filter Decay', 8, 'filDecay'], ['Filter Sustain', 9, 'filSustain'], ['Filter Release', 6, 'filRelease'], ['Filter Alt. Release', 7, 'filAltRelease'], ['Vel. Filter Peak', 11, 'filPeak'],
  ['Env. Amount', 16, 'envAmount'], ['Kbd Track', 17, 'kbTrack'], ['Vel. Attack', 18, 'velAttack'], ['Vel. Release', 19, 'velRelease'], ['Vel. Start', 21, 'velStart'],
];

export function keyMapsPage(root, g) {
  const st = { map: 0, sounds: new Array(SOUNDS).fill(null), maps: new Array(16).fill(null) };
  const body = h('div.col');
  const mapSel = h('select', { onchange: () => { st.map = Number(mapSel.value); render(); if (!st.maps[st.map]) read(); } },
    MAP_NAMES.map((t, i) => h('option', { value: String(i) }, `Map ${t} (sounds ${i < 8 ? '1-8' : '9-16'}, slot ${(i & 7) + 1})`)));

  async function read() {
    const m = st.map, half = m >> 3;
    await runJob(g, `Reading map ${MAP_NAMES[m]} and its sounds`, async (io, prog) => {
      st.maps[m] = await readMap(io, m);
      for (let k = 0; k < 8; k++) { st.sounds[half * 8 + k] = await readSound(io, half * 8 + k); prog((k + 1) / 8, `Reading sound ${half * 8 + k + 1}`); }
    });
    render();
  }

  function render() {
    clear(body);
    const m = st.map, half = m >> 3, slot = m & 7;
    const map = st.maps[m];
    const sounds = st.sounds.slice(half * 8, half * 8 + 8);
    if (!map || sounds.some((s) => !s)) { body.append(h('div.muted', 'Read the map and its sounds from the Prophet to see what it plays.')); return; }
    const keys = keyMap(st.sounds, m);
    // the keyboard strip: one cell a key (A-1 .. C7), coloured by the sound that plays it
    const strip = h('div.row', { style: 'gap:0;flex-wrap:nowrap' }, keys.map((n, i) => {
      const note = 21 + i, black = [1, 3, 6, 8, 10].includes(note % 12);
      return h('span', {
        title: `${noteName(note)}: ${n < 0 ? 'nothing' : `sound ${n + 1}`}`,
        style: `display:inline-block;width:10px;height:${black ? 26 : 36}px;align-self:flex-start;border-right:1px solid var(--border,#8884);background:${n < 0 ? 'transparent' : color(n)};opacity:${black ? 0.75 : 1}`,
      });
    }));
    const range = (n) => { const ks = keys.map((x, i) => (x === n ? 21 + i : -1)).filter((x) => x >= 0); return ks.length ? `${noteName(ks[0])}-${noteName(ks[ks.length - 1])}` : '-'; };
    const rows = sounds.map((s, k) => {
      const n = half * 8 + k;
      const tr = s[48 + slot] > 127 ? s[48 + slot] - 256 : s[48 + slot];
      const inMap = s[44] & STAT.SAMPLED && tr < 0x58;
      const sc = scaledSound(map, s);
      const cut = ((sc[14] << 8) | sc[15]) >> 7, res = ((sc[12] << 8) | sc[13]) >> 6;
      return h('tr',
        h('td', h('span', { style: `display:inline-block;width:10px;height:10px;margin-right:4px;background:${color(n)}` }), `Sound ${n + 1}`),
        h('td', !(s[44] & STAT.SAMPLED) ? 'no sample' : tr >= 0x58 ? 'OF (not in it)' : range(n)),
        h('td', inMap ? `${noteName(Math.max(0, s[46] + tr))} (root ${noteName(s[46])})` : '-'),
        h('td', inMap ? String(s[64 + slot] >> 1) : '-'),
        COLUMNS.map(([, o, key]) => h('td.mono', short(text(key, sc[o])))),
        h('td.mono', String(cut >> 1)), h('td.mono', String(res >> 1)),
        h('td', sc[20] & 0x08 ? 'rE' : 'FO'));
    });
    body.append(
      h('div.card.col',
        h('div.small.muted', `The keys each sound of map ${MAP_NAMES[m]} plays, as the Prophet lays them out when a preset uses the map. A sound marks the key its high key gives (limited by how far its rate lets it play above and below its root); keys below a mark take that sound.`),
        h('div', { style: 'overflow-x:auto;padding:4px 0' }, strip)),
      h('div.card.col',
        h('div.small.muted', { title: 'Each value is the sound\'s value times the map\'s scaling / 128 (an overflow gives the maximum), limited to the panel\'s range for that setting; cut-off and resonance are scaled as 16-bit values. Values with a sign (velocity amounts, envelope amount) are scaled from their stored value, so a scaling above 100 % also moves 0 upwards, as the Prophet does.' },
          'The settings each sound plays with in this map (the sound\'s own values with the map\'s global scaling, as the Prophet works them out).'),
        h('div', { style: 'overflow-x:auto' },
          h('table.table', { style: 'white-space:nowrap' },
            h('tr', ['Sound', 'Keys', 'Root plays at', 'Mix', ...COLUMNS.map(([l]) => l), 'Cut-off', 'Resonance', 'Reverse'].map((t) => h('th', t))),
            rows))));
  }

  root.append(
    h('h1', 'Key Maps'),
    h('div.sub', 'What a map plays: the keys of each sound and the settings the map\'s scaling gives them.'),
    h('div.card.row', h('label.field', 'Map', mapSel), h('button.btn.primary', { onclick: read }, 'Read from the Prophet')),
    body);
  render();
  if (g.connected) read().catch((err) => toast(err.message, 'bad'));
  return { destroy() {} };
}
