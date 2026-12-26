// The Prophet 3000's Presets page: presets 1-128 by program change (numbers only: the unit never sends its preset
// names), its MIDI mode by controller (125 / 127 / 126: Mode 1 / 3 / 4), its four MIDI receive options on (F0 01 7E),
// all notes off (CC 123) and its release switch (CC 64). Everything goes on the MIDI channel chosen on the Connect page.
import { h } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { PRESETS, presetLabel, MODES, modeMessage, ALL_NOTES_OFF, releaseSwitch, OPTIONS_ON } from './seq-prophet3000.js';

export function presetsPage(root, g) {
  const st = { preset: 0 };
  const ch = () => g.channel ?? 0;
  const send = (bytes) => { if (g.connected) g.client.sendNow(bytes); };
  const sel = h('select', { title: 'Program change: the unit selects that preset (only on its main page, LIST or EDIT page)', onchange: () => { st.preset = Number(sel.value); send([0xc0 | ch(), st.preset]); } },
    Array.from({ length: PRESETS }, (_, i) => h('option', { value: String(i), selected: i === st.preset }, presetLabel(i))));
  const step = (d) => { st.preset = Math.max(0, Math.min(PRESETS - 1, st.preset + d)); sel.value = String(st.preset); send([0xc0 | ch(), st.preset]); };

  root.append(
    h('h1', 'Presets'),
    h('div.sub', { title: 'The unit takes a program change only while it shows its main page (PRESET MODE / MAIN MENU), the preset LIST or the EDIT page, and only with Preset Select enabled on its MIDI MESSAGE ENABLE/DISABLE page. In Mode 4 a program change sets the preset of its MIDI channel instead.' },
      'Select the Prophet 3000\'s preset and MIDI mode. The unit does not send its preset names: presets are listed by number.'),
    h('div.card.col',
      h('div.row',
        h('label.field', 'Preset', sel),
        h('button.btn', { onclick: () => step(-1), title: 'The preset before', 'aria-label': 'The preset before' }, icon('chevron-left')),
        h('button.btn', { onclick: () => step(1), title: 'The next preset', 'aria-label': 'The next preset' }, icon('chevron-right')),
        h('button.btn', { onclick: () => send(OPTIONS_ON), title: 'F0 01 7E: the unit enables Preset Select, Pitch Wheel, Pressure and Midi Cntrlrs on its MIDI MESSAGE ENABLE/DISABLE page' }, 'Turn MIDI messages on')),
      h('div.small.muted', 'If presets do not change, press "Turn MIDI messages on" and show the main page on the unit.')),
    h('div.card.col',
      h('h3', 'MIDI mode'),
      h('div.row', MODES.map((m) => h('button.btn', { title: `${m.help} (controller ${m.cc})`, onclick: () => send(modeMessage(m, ch())) }, m.text))),
      h('div.small.muted', 'Send them on the channel the unit listens to (Mode 3: its base channel). In Mode 4 it listens only on the channels of its MULTI ROUTING table: set that table on the unit before selecting Mode 4, or it will ignore MIDI until you change the mode on its panel.')),
    h('div.card.col',
      h('h3', 'Playing'),
      h('div.row',
        h('button.btn', { title: 'Controller 64 on: the envelopes use their second release rate', onclick: () => send(releaseSwitch(true, ch())) }, 'Release switch on'),
        h('button.btn', { title: 'Controller 64 off', onclick: () => send(releaseSwitch(false, ch())) }, 'Release switch off'),
        h('button.btn', { title: 'Controller 123: all notes off', onclick: () => send(ALL_NOTES_OFF(ch())) }, 'All notes off')),
      h('div.small.muted', 'Play notes from the Controllers page.')));
  return { destroy() {} };
}
