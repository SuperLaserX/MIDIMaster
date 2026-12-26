// "Tiliqua mode" of the Eventide H3500: the editor for an H3500 that takes MIDI and sends none back (an H3500 on a Tiliqua module).
// The switch is on the Connect page (def.connectOptions, `reopen`); generic/module.js then opens the device with this variant of the
// definition (def.variant). Everything that waits for data of the unit is left out: dumps, reading names, following its changes.
//
// What the unit holds is not known, so the user presets are kept here: the Preset memory page is the original, remembered in the
// settings of the device, and the unit gets a copy of all of it with each Store (it takes the user presets only together).
import * as F from './eventide-h3000-format.js';
import { emptyArea, areaOf, recordsOf, withPreset, baseOf, bodyOf, nameOf } from './eventide-h3000-def.js';

export const TILIQUA = 'tiliqua', KEPT = 'tiliquaPresets';
export const OPTION = {
  key: TILIQUA, label: 'Tiliqua mode', default: false, reopen: true,
  line: 'For an H3500 that sends no MIDI back. Everything that needs an answer is hidden.',
  more: 'Settings, algorithms, Send and the generator work as usual. User presets are kept on this computer: Store sends all of them to the H3500 together. '
    + 'You can play each factory preset. To edit all of them, click Load from firmware on the Program page. Without it, you can edit only those that start an algorithm.',
};

const numberOf = (r) => F.numberOf((r[0] << 8) | r[1]);
const chain = (list) => [F.FIRST, ...list, F.LAST];
const toText = (d) => btoa(String.fromCharCode(...d));
function toArea(t) {
  try { const s = atob(t), d = Uint8Array.from(s, (c) => c.charCodeAt(0)); return d.length === emptyArea().length && recordsOf(d) ? d : null; } catch { return null; }
}

/** The definition without what needs MIDI from the unit. */
export function tiliquaDef(def) {
  const { M, program, presets, map, levels, own, at, fit, factoryOf, firmware } = def._test, model = M.model;
  const dev = (ctx) => (ctx?.deviceId ?? 0) & 0x7f;
  const area = (ctx) => ctx?.data?.presets ?? emptyArea(), list = (ctx) => recordsOf(area(ctx)) ?? [];
  const programOf = (r) => { const d = r && F.unpack(r, baseOf(M)); return d ? fit(d) : null; };
  const recordAt = (i, ctx) => list(ctx).find((r) => numberOf(r) === at(0, i));
  const kept = new WeakMap(); // the memory -> the names of the places of the user
  const names = (ctx) => {
    const a = ctx?.data?.presets; if (!a) return own.map(() => '');
    let t = kept.get(a);
    if (!t) { const x = new Map((recordsOf(a) ?? []).map((r) => { const d = programOf(r); return [numberOf(r), d ? nameOf(d) : '(unknown algorithm)']; })); kept.set(a, t = own.map((n) => x.get(n) ?? '')); }
    return t;
  };
  let open = null; // the open device: a Store puts the new memory on its page
  const keep = (ctx, a) => { if (open && open.objectData === ctx.data) open.setObjectData('presets', a); else ctx.data.presets = a; };
  const without = (o) => ({ ...o, fetch: undefined, receive: undefined, fetchOnOpen: undefined });
  const count = (n) => `${n} user preset${n === 1 ? '' : 's'}`;

  const only = {
    ...def,
    sendOnly: true, variant: undefined, status: undefined, panelDump: undefined,
    coverage: `Tiliqua mode: this editor only sends. It edits all ${M.algs.length} algorithms with their settings, patches, Soft Functions and Function Generator. It also stores user presets and sends the program change map, the levels and bypass. Checked with the unit's own OS in an emulator, not on hardware and not on a Tiliqua.`,
    unitSetup: def.unitSetup.filter((x) => x.name !== 'Transmit Lvls'),
    midiNotes: def.midiNotes.filter((t) => !/dump on the unit|Start dumps/.test(t)),
    opened(g) {
      open = g;
      const a = g.demo ? null : toArea(g.host.device.value[KEPT] ?? '');
      if (a) g.setObjectData('presets', a);
      g.offs.push(g.on('object', (k) => { if (k === 'presets' && !g.demo) g.host.device.update({ [KEPT]: toText(g.objectData.presets) }); }));
      g.offs.push(() => { if (open === g) open = null; });
    },
    objects: [
      {
        ...without(program),
        note: `Most settings change the sound at once. Patches, names, the Function Generator and settings whose tip says so need Send. The page does not know what the ${model} plays: click Send when the two can differ.`,
        slots: {
          ...program.slots,
          scanBank: undefined, scanNote: undefined, stored: undefined, local: true,
          names: (bank, ctx) => (bank ? program.slots.names(bank) : names(ctx)),
          writable: (bank) => bank === 0,
          readable: (bank) => bank === 0 || Array.from({ length: program.slots.count(bank) }, (_, i) => at(bank, i)).some((n) => factoryOf(n)),
          cannotRead: (bank, i, ctx) => (bank ? (factoryOf(at(bank, i)) ? null : `The data of this preset is only in the ${model}, which sends nothing back. Play loads it there. To edit it, click Load from firmware.`)
            : recordAt(i, ctx) ? null : 'The Preset memory page has no preset with this number.'),
          note: (bank) => (bank ? `Play loads a preset in the unit only: the page keeps its program. ${firmware.own ? 'Edit takes the data from your firmware.' : 'Edit works for presets that start an algorithm. Load from firmware makes it work for all.'}`
            : 'The list shows the presets of the Preset memory page. Store sends all of them to the unit, with this one. The unit takes them only together.'),
          fetch: async (api, bank, i) => {
            const n = at(bank, i);
            if (bank) { const d = factoryOf(n); if (!d) throw new Error(`The data of preset ${n} is only in the ${model}. Click Load from firmware first.`); api.send(program.slots.recall(bank, i, api.ctx)); return d; }
            const r = recordAt(i, api.ctx); if (!r) throw new Error(`Preset ${n} is empty.`);
            const d = programOf(r); if (!d) throw new Error(`Preset ${n} uses an algorithm this editor does not know.`);
            api.send([F.currentDump(dev(api.ctx), bodyOf(d))]); // not a program change: the unit can hold another preset under this number
            return d;
          },
          storeQuestion: (bank, i, ctx, d) => {
            const l = list(ctx), n = at(bank, i), was = programOf(recordAt(i, ctx)), next = withPreset(M, l, n, d);
            if (!next) return `The preset memory has no room for preset ${n}. Nothing will be sent. Delete a preset on the Preset memory page first.`;
            return `This replaces all user presets in the ${model} with the ${count(next.length)} of the Preset memory page, ${was ? `where this program replaces preset ${n} "${nameOf(was)}"` : `this program as preset ${n} included`}. A user preset that is only in the ${model} is lost, because this editor cannot read it.`;
          },
          store: (bank, i, ctx, d) => {
            const next = withPreset(M, list(ctx), at(bank, i), d); if (!next) return [];
            keep(ctx, areaOf(chain(next))); return F.presetsDump(dev(ctx), chain(next));
          },
        },
      },
      {
        ...without(presets),
        note: `The user presets as this computer keeps them. Store on the Program page adds to them. The ${model} takes all of them in one piece.`,
        sendAll: { ...presets.sendAll, question: (ctx) => `This replaces all user presets in the ${model} with the ${count(list(ctx).length)} on this page. A user preset that is only in the ${model} is lost, because this editor cannot read it.` },
      },
      {
        ...without(map),
        note: 'The map counts while Pgm is set to Map on the unit. It starts here as on a fresh unit.',
        params: map.params.map((p) => ({ ...p, dynamic: (d, ctx) => p.dynamic(d, { ...ctx, names: { program: { get: (k) => { const [b, i] = k.split(':').map(Number); return b ? undefined : names(ctx)[i] || undefined; } } } }) })),
        sendAll: { ...map.sendAll, question: () => `This replaces all 128 entries of the program change map in the ${model} with the ones on this page.` },
      },
      { ...levels, note: 'This page starts with the values of a fresh unit. The unit does not tell its own values.' },
    ],
  };
  return only;
}

/** The H3500 with the switch on its Connect page. */
export function withTiliqua(def) {
  let only = null;
  def.connectOptions = [...(def.connectOptions ?? []), OPTION];
  def.variant = (settings) => (settings?.[TILIQUA] ? (only ??= tiliquaDef(def)) : null);
  return def;
}
