// Behringer's analog synthesizers whose quick start guide prints the SysEx messages of the settings (Poly D, Wasp Deluxe). The sound is on the knobs; a setting
// goes out alone or in a small group, and nothing comes back. No program of them is read. docs/devices/behringer-poly-d.md
import { noteName } from '../../core/ui/stepgrid.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), list = (texts) => texts.map((t, i) => [i, t]);
export const OFF_ON = list(['off', 'on']), CURVES = list(['soft', 'medium', 'hard']), PRIORITY = list(['low', 'high', 'last']), NOTES = upTo(128).map((i) => [i, noteName(i)]);
export const TRANSPOSE = upTo(25).map((i) => [i, i === 12 ? 'off' : `${i > 12 ? '+' : ''}${i - 12} semitones`]), semitones = (n) => upTo(n + 1).map((i) => [i, i === 1 ? '1 semitone' : `${i} semitones`]);

/**
 * u: { name, usb: how its port may be named, head: the bytes up to the parameter number, rows: [[group, key, label, first value, options, help, more]],
 * messages: [[bytes that name the setting], [keys of its values], bytes after them], blocked: { first byte: what it does }, notes: { group: text }, guide, midiNotes, more }
 */
export function guideSettings(u) {
  const { name } = u, HEAD = [0xf0, 0x00, 0x20, 0x32, ...u.head], AT = HEAD.length;
  const rows = u.rows.map(([group, key, label, start, options, help, more = {}], offset) => ({ key, label, group, start, options, help, offset, control: options === OFF_ON ? 'switch' : 'list', ...more })), by = new Map(rows.map((p) => [p.key, p]));
  const MSGS = u.messages.map(([id, keys, after = []]) => ({ id, at: keys.map((k) => by.get(k).offset), after })), init = () => Uint8Array.from(rows, (p) => p.start);
  const message = (m, d) => [...HEAD, ...m.id, ...m.at.map((o) => d[o]), ...m.after, 0xf7], all = (d) => MSGS.map((m) => message(m, d)), isOwn = (b) => !!b && HEAD.every((v, i) => u.anyId === i || b[i] === v);
  /** What a message sets: [[place, value]], or null. */
  function valuesIn(raw) {
    if (!isOwn(raw) || raw[raw.length - 1] !== 0xf7) return null;
    const m = MSGS.find((x) => raw.length === AT + x.id.length + x.at.length + x.after.length + 1 && x.id.every((v, i) => raw[AT + i] === v)); if (!m) return null;
    const out = m.at.map((o, i) => [o, raw[AT + m.id.length + i]]); return out.every(([o, v]) => rows[o].options.some(([x]) => x === v)) ? out : null;
  }
  const lay = (d, raw) => { const l = valuesIn(raw); for (const [o, v] of l ?? []) d[o] = v; return !!l; };
  const fromMessages = (msgs) => { const d = init(); return msgs.filter((m) => lay(d, m)).length ? d : null; };
  const blocked = (raw) => (isOwn(raw) && !valuesIn(raw) ? u.blocked[raw[AT]] ?? null : null), text = (o, v) => rows[o].options.find(([x]) => x === v)[1];
  const settings = {
    key: 'system', page: 'Settings', icon: '⚙', label: 'Settings', size: rows.length, init, needs: 'sysex', cols: 3, params: rows, layout: [...new Set(rows.map((p) => p.group))].map((group) => ({ group })), name: () => '', mainlib: false,
    groupInfo: Object.fromEntries(Object.entries(u.notes ?? {}).map(([k, note]) => [k, { note }])), note: `The ${name} cannot tell its settings: this shows what the editor last sent, at first those of a new unit.`,
    sendParam: (p, _v, d) => message(MSGS.find((m) => m.at.includes(p.offset)), d), receive: (raw, data) => { const d = Uint8Array.from(data); return lay(d, raw) ? d : null; },
    sendAll: { label: 'Send settings', title: 'Every setting on this page', memory: true, build: all, question: () => `Replaces every setting of the ${name}. They cannot be read first.` },
    actions: [{ label: 'Init', title: `The settings of a new ${name}, here only`, run: (api) => { api.setData(init()); api.refresh?.(); } }], toSyx: all, fromSyx: fromMessages,
  };
  return {
    def: {
      fromDocs: true, simulate: () => { const st = { d: init() }; return { state: st, handle: (raw) => { lay(st.d, raw); return []; } }; },
      coverage: `Edits the settings of a ${name} that go over MIDI. Its sound is on analog knobs, and it stores no sounds. Built from Behringer's quick start guide: not checked on a unit.`,
      sysex: { manufacturer: [0x00, 0x20, 0x32] }, deviceId: false, identity: false, ports: { input: u.usb, output: u.usb },
      link: ({ output } = {}) => ({ key: u.usb.test(output ?? '') ? 'usb' : 'din', label: u.usb.test(output ?? '') ? 'USB' : 'MIDI IN', can: ['sysex', 'cc', 'notes', 'bend'], note: 'Settings can be sent, not read.' }), linkNeeds: { reply: `an answer, which the ${name} never gives` },
      unitSetup: u.unitSetup, isOwn, recognise: (raw) => !!valuesIn(raw), skipOnSend: blocked,
      describe: (raw) => { const l = valuesIn(raw); return l ? `${name} ${l.map(([o, v]) => `${rows[o].label.toLowerCase()}: ${text(o, v)}`).join(', ')}` : isOwn(raw) ? `${name} ${blocked(raw) ?? 'message'}` : null; },
      libraryItems: (msgs) => { const own = msgs.filter(valuesIn), d = fromMessages(own); return d ? [{ key: 'settings', label: 'Settings', name: '', object: 'system', data: d, msgs: own }] : []; },
      sendQuestion: (msgs) => (msgs.some((m) => valuesIn(m)) ? { title: `Send to the ${name}`, text: `Changes settings of the ${name}. They cannot be read first.`, ok: 'Send' } : null), objects: [settings], midiNotes: u.midiNotes,
    },
    _test: { rows, init, all, valuesIn, HEAD },
  };
}
