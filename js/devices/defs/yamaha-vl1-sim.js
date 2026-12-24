// A simulated VL1 (the demo and the tests): what its operating system does with the messages of the editor
// (docs/devices/yamaha-vl1.md); a VL7 or VL1-m as Yamaha's MIDI document tells them apart. Its voices and tunings are plain ones of our own.

import * as F from './yamaha-vl1-format.js';

const TYPE_AT = { [F.COMMON]: new Map(), [F.ELEMENT]: new Map() };
for (const p of F.VOICE_PARAMS) if (p.msg.type === F.COMMON || p.msg.element === 0) { const m = TYPE_AT[p.msg.type]; if (!m.has(p.msg.at)) m.set(p.msg.at, []); m.get(p.msg.at).push(p); }
const SYS = new Map(F.SYSTEM_PARAMS.map((p) => [p.offset, p]));
const letters = (from, n) => (o) => o >= from && o < from + n;

export function vlSimulator({ name: UNIT = 'VL1', elements = 2, banks = 8, table = false } = {}) {
  const SIZE = elements > 1 ? F.VOICE_SIZE : F.ONE_SIZE;
  const named = (name, more) => { const d = F.setName(F.fitVoice(F.voiceInit(), SIZE), name); more?.(d); return d; };
  /** A voice as the unit keeps it: a dump of one element leaves the second as it was. */
  const put = (was, data) => { const d = Uint8Array.from(was); d.set(data.slice(0, SIZE)); return d; };
  const mem = {
    system: F.setText(F.systemInit(), 0, F.GREETING_LEN, `Demo ${UNIT}`),
    voices: Array.from({ length: banks * 16 }, (_, i) => named(`Demo ${String(i + 1).padStart(3, '0')}`)),
    tunings: Array.from({ length: 86 }, (_, i) => F.setText(F.tuningInit(), 256, 10, i < 2 ? `Demo ${i + 1}` : F.TUNING_NAMES[i - 2])),
    program: F.tableInit(),
  };
  // two that show more pages
  mem.voices[1] = named(elements > 1 ? 'Demo Duet' : 'Demo Solo', (d) => { d[F.VOICE_MODE] = elements - 1; d[F.MOD] = 4; d[F.FBD] = 3; d[F.REV] = 1; startValues(d, F.MOD); startValues(d, F.FBD); startValues(d, F.REV); });
  if (elements > 1) mem.voices[2] = named('Demo Part', (d) => { d[F.KEY_MODE] = F.PART; d[F.VOICE_MODE] = 1; d[22] = 1; });
  mem.voice = Uint8Array.from(mem.voices[1]);

  /** An effect type chosen: the VL1 loads start values for its settings. */
  function startValues(d, at) {
    for (const p of F.VOICE_PARAMS) {
      if (p.msg.type !== F.COMMON || p.section !== 'fx' || p.offset < (at === F.MOD ? 64 : at + 1) || p.offset >= (at === F.MOD ? 74 : at === F.FBD ? 95 : 108)) continue;
      const v = p.dynamic?.(d, {});
      if (v?.hidden) continue;
      const min = v?.min ?? p.min, max = v?.max ?? p.max;
      p.set(d, Math.round(min + (max - min) * 0.4));
    }
  }

  function change(m) {
    if (m.type === F.SYSTEM) {
      if (m.at < F.GREETING_LEN) mem.system[m.at] = m.bytes[0];
      else { const p = SYS.get(m.at); if (p && m.at !== 38) p.set(mem.system, Math.max(p.min, Math.min(p.max, F.getValue(m.bytes, 0, p.type)))); }
      return;
    }
    if (m.type === F.TABLE) { if (table && m.at < F.TABLE_SIZE) mem.program[m.at] = m.bytes[0]; return; }
    if (elements < 2) m = { ...m, element: 0 };
    const at = F.placeOf(m), d = mem.voice;
    if (at < 0 || at >= SIZE) return;
    if (m.type === F.COMMON ? m.at < F.NAME_LEN : letters(F.ELE_NAME, F.NAME_LEN)(m.at)) { d[at] = m.bytes[0]; return; }
    const base = m.type === F.ELEMENT ? F.EL[m.element] - F.EL[0] : 0;
    const el = base ? Uint8Array.from([...d.subarray(0, F.EL[0]), ...d.subarray(F.EL[1]), ...d.subarray(F.EL[0], F.EL[1])]) : d; // element 2 seen as element 1
    const p = (TYPE_AT[m.type].get(m.at) ?? []).find((x) => m.type === F.ELEMENT || !/^(mod|fbd|rev)/.test(x.key) || !x.dynamic?.(d, {}).hidden);
    if (!p) return;
    const v = { ...p, ...(p.dynamic?.(el, {}) ?? {}) }, value = F.getValue(m.bytes, 0, p.typeNow(el));
    F.valueBytes(Math.max(v.min, Math.min(v.max, value)), p.typeNow(el)).forEach((b, i) => { d[at + i] = b; });
    if (m.type !== F.COMMON) return;
    if (m.at === F.KEY_MODE && d[F.KEY_MODE] === F.PART) d[F.VOICE_MODE] = 1;
    if ([F.MOD, F.FBD, F.REV].includes(m.at)) startValues(d, m.at);
  }

  return {
    mem,
    handle(raw) {
      const b = Array.from(raw);
      if ((b[0] & 0xf0) === 0xc0) { mem.voice = Uint8Array.from(mem.voices[(table ? mem.program[b[1]] : b[1]) % mem.voices.length]); return []; }
      if (b[0] !== 0xf0) return null;
      if (b[1] !== F.YAMAHA) return null;
      const ctx = { deviceId: b[2] & 15 };
      if ((b[2] & 0xf0) === 0x20 && b[3] === 0x7a) {
        const head = String.fromCharCode(...b.slice(4, 14)), kind = Object.keys(F.DUMPS).find((k) => F.DUMPS[k][0] === head);
        if (!kind || (kind === 'program' && !table)) return [];
        const type = kind === 'tuning' ? 0 : b[14], no = kind === 'tuning' ? b[29] : b[15];
        const d = kind === 'system' ? mem.system : kind === 'program' ? mem.program : kind === 'tuning' ? mem.tunings[no] : type === F.EDIT ? mem.voice : mem.voices[no];
        return d ? [F.dumpMsg(ctx, kind, d, kind === 'system' || kind === 'program' ? 0 : type, no)] : [];
      }
      const x = F.parseDump(b);
      if (x) {
        const d = Uint8Array.from(x.data), open = !mem.system[24];
        if (x.kind === 'voice' && x.type === F.EDIT) mem.voice = put(mem.voice, d);
        else if (open && x.kind === 'voice') { const at = x.no % mem.voices.length; mem.voices[at] = put(mem.voices[at], d); }
        else if (open && table && x.kind === 'program') mem.program = d;
        else if (open && x.kind === 'tuning') mem.tunings[Math.min(1, x.no)] = d;
        else if (open && x.kind === 'system') mem.system = d;
        return [];
      }
      const m = F.parseChange(b);
      if (m) change(m);
      return m ? [] : null;
    },
  };
}
