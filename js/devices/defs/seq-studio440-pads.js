// The Studio 440's Pads page: its pads played from MIDI as its POLY / OMNI mode maps the keys (PERF_MID's
// KEY_CONV_TBL: keys 35-60 the left and right kits' PAD1-8, key 61 ALT PARAMS, keys 65-96 the 32 pitch keys), its
// MIDI programs (program changes 1-16: the two kits on the keys and the controller routings, set on its PROG screen).
// Pads are named as the 440 names them ("PAD1", kits "KT:1"-"KT:4", banks "BK:A"-"BK:D"), with the sound assigned
// (js/devices/defs/drum-pads.js).
import { h, clear } from '../../core/ui/dom.js';
import { padLabel, padLabelEl } from './drum-pads.js';
import { KITS, kitText, padSound, keysOfPad, ALT_PARAMS_KEY, FIRST_PITCH_KEY, PAD_SEND_KEYS } from './seq-studio440.js';

export function padsPage(root, g) {
  const st = { prog: 0, kits: [4, 5], vel: 100, pitch: -1 };
  const body = h('div');
  const ch = () => g.channel ?? 0;
  const send = (bytes) => { if (g.connected) g.client.sendNow(bytes); };
  const select = (value, options, onchange) => {
    const s = h('select', { onchange: () => onchange(Number(s.value)) }, options.map(([v, t]) => h('option', { value: String(v), selected: v === value }, t)));
    return s;
  };

  function hit(key, down) {
    const c = ch();
    const pk = st.pitch >= 0 ? FIRST_PITCH_KEY + st.pitch : -1;
    if (down) {
      if (pk >= 0) send([0x90 | c, pk, st.vel]);
      send([0x90 | c, key, st.vel]);
    } else {
      send([0x80 | c, key, 64]);
      if (pk >= 0) send([0x80 | c, pk, 64]);
    }
  }

  function render() {
    clear(body);
    body.append(
      h('div.card.col',
        h('div.row',
          h('label.field', { title: 'Program change 1-16: the 440 selects that MIDI program (its PROG screen: the kits on the keys and where the mod wheel, pitch wheel and pressure go)' }, 'MIDI program',
            select(st.prog, Array.from({ length: 16 }, (_, i) => [i, `PROG ${i + 1}`]), (v) => { st.prog = v; send([0xc0 | ch(), v]); })),
          h('label.field', { title: 'The left kit (L) of the MIDI program on the 440: only labels the pads here' }, 'Left kit',
            select(st.kits[0], KITS.map((_, k) => [k, kitText(k)]), (v) => { st.kits[0] = v; render(); })),
          h('label.field', { title: 'The right kit (R) of the MIDI program on the 440: only labels the pads here' }, 'Right kit',
            select(st.kits[1], KITS.map((_, k) => [k, kitText(k)]), (v) => { st.kits[1] = v; render(); })),
          h('label.field', 'Velocity', h('input', { type: 'number', min: 1, max: 127, value: st.vel, style: 'width:5em', onchange: (e) => { st.vel = Math.max(1, Math.min(127, Number(e.target.value) || 100)); } })),
          h('label.field', { title: 'A held pitch key plays the pads at that pitch (keys 65-96 are pitches 0-31); "Pad\'s own" plays them as the kit sets them' }, 'Pitch',
            select(st.pitch, [[-1, 'Pad\'s own'], ...Array.from({ length: 32 }, (_, i) => [i, `${i} (key ${FIRST_PITCH_KEY + i})`])], (v) => { st.pitch = v; })),
          h('button.btn', { title: `Key ${ALT_PARAMS_KEY}: the 440 switches ALT PARAMS on or off (the second parameter set of every sound)`, onclick: () => { send([0x90 | ch(), ALT_PARAMS_KEY, 100]); send([0x80 | ch(), ALT_PARAMS_KEY, 64]); } }, 'ALT PARAMS')),
        h('div.small.muted', { title: 'At power-up MIDI IN goes to the sequencer (for recording MIDI tracks): notes and program changes then do not play the 440\'s sounds. In MAPPED mode each sound plays from its own channel and root key, set on the 440 (CHANNEL / ROOT / HI).' },
          'On the 440: SYSTEM MIDI 1, IN TO: SOUNDS and MIDI MODE: POLY or OMNI.')),
      h('div', { style: 'display:flex;flex-wrap:wrap;gap:12px' }, [0, 1].map((side) => h('div.card.col', { style: 'flex:1 1 320px;min-width:0;margin:0' },
        h('h3', `${side ? 'Right' : 'Left'} kit: ${kitText(st.kits[side])}`),
        h('div', { style: 'display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px' },
          Array.from({ length: 8 }, (_, p) => {
            const keys = keysOfPad(side, p);
            const lbl = padLabel(`PAD${p + 1}`, '', padSound(st.kits[side], p));
            const key = PAD_SEND_KEYS[side][p]; // the key the 440 itself sends for this pad
            return h('button.btn', {
              style: 'height:5em;min-width:0;padding:4px;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden',
              title: `${lbl.text}: key${keys.length > 1 ? 's' : ''} ${keys.join(', ')}`,
              onpointerdown: (e) => { e.currentTarget?.setPointerCapture?.(e.pointerId); hit(key, true); },
              onpointerup: () => hit(key, false),
            }, padLabelEl(lbl, 'div'), h('div.small.muted', `key ${keys.join(', ')}`));
          }))))));
  }

  root.append(
    h('h1', 'Pads'),
    h('div.sub', { title: 'Keys 35-60 play the pads of the MIDI program\'s two kits (several keys play the same pad), key 61 switches ALT PARAMS, keys 65-96 are pitch keys. The 440 sends a pad it plays itself as two notes (the pitch key, then the pad\'s key: left PAD1-8 36 40 43 47 46 44 49 39, right 48 50 52 53 55 57 59 60).' },
      'Play the 440\'s pads, pitch keys and MIDI programs. Notes go on the MIDI channel selected on the Connect page (the 440\'s MIDI IN channel).'),
    body);
  render();
  return { destroy() {} };
}
