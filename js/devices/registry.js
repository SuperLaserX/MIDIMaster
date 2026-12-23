// Every device MIDIMaster knows about: the firmware catalog, plus the modules and
// definitions that implement them. A device opens its dedicated module when there is
// one, otherwise the generic MIDI module (with its definition when one exists).

import { CATALOG as GENERATED } from './catalog-data.js';
import { CATALOG_EXTRA } from './catalog-extra.js';
import { renderLogo, logoText, styleCombo, comboKey, COMBO_COUNT } from '../core/ui/logo.js';

/** Dedicated device modules (full editors). */
const MODULES = {
  'kurzweil-k2000': () => import('./kurzweil-k2000/module.js'),
};

/** Device definitions for the generic module (SysEx maps found in the firmware). */
const DEFS = {
  'oberheim-matrix1000': () => import('./defs/oberheim-matrix1000.js'),
  'oberheim-matrix6': () => import('./defs/oberheim-matrix6.js'),
  'oberheim-matrix6r': () => import('./defs/oberheim-matrix6r.js'),
  'oberheim-xpander': () => import('./defs/oberheim-xpander.js'),
  'oberheim-matrix12': () => import('./defs/oberheim-matrix12.js'),
  'roland-jv2080': () => import('./defs/roland-jv2080.js'),
  // after the JV-2080: SysEx that fits both (model 6A) is read as the first one's
  'roland-jv1080': () => import('./defs/roland-jv1080.js'),
  'roland-jv1010': () => import('./defs/roland-jv1010.js'),
  'roland-jv880': () => import('./defs/roland-jv880.js'),
  'roland-xv-88': () => import('./defs/roland-xv-88.js'),
  'roland-xv-3080': () => import('./defs/roland-xv-3080.js'),
  'roland-xv-5050': () => import('./defs/roland-xv-5050.js'),
  'roland-xv-5080': () => import('./defs/roland-xv-5080.js'),
  'kawai-k1': () => import('./defs/kawai-k1.js'),
  'kawai-k1r2': () => import('./defs/kawai-k1r2.js'),
  'kawai-k3': () => import('./defs/kawai-k3.js'),
  'kawai-k4': () => import('./defs/kawai-k4.js'),
  'kawai-k4r': () => import('./defs/kawai-k4r.js'),
  'kawai-k5': () => import('./defs/kawai-k5.js'),
  'kawai-k5000': () => import('./defs/kawai-k5000.js'),
  'kawai-k5000w': () => import('./defs/kawai-k5000w.js'),
  'korg-m1': () => import('./defs/korg-m1.js'),
  'korg-m1r': () => import('./defs/korg-m1.js'),
  'korg-ms2000': () => import('./defs/korg-ms2000.js'),
  'korg-opsix': () => import('./defs/korg-opsix.js'),
  'korg-modwave': () => import('./defs/korg-modwave.js'),
  'korg-microx': () => import('./defs/korg-microx.js'),
  'korg-x50': () => import('./defs/korg-x50.js'),
  'korg-triton-le': () => import('./defs/korg-triton-le.js'),
  'korg-tr': () => import('./defs/korg-tr.js'),
  'korg-triton': () => import('./defs/korg-triton.js'),
  'korg-triton-rack': () => import('./defs/korg-triton-rack.js'),
  'korg-triton-studio': () => import('./defs/korg-triton-studio.js'),
  'korg-triton-extreme': () => import('./defs/korg-triton-extreme.js'),
  'korg-karma': () => import('./defs/korg-karma.js'),
  'korg-trrack': () => import('./defs/korg-trrack.js'),
  'korg-volca-nubass': () => import('./defs/korg-volca-nubass.js'),
  'korg-microkorg': () => import('./defs/korg-microkorg.js'),
  'korg-microkorg-2': () => import('./defs/korg-microkorg-2.js'),
  'korg-microkorg-s': () => import('./defs/korg-microkorg-s.js'),
  'korg-microkorg-xl': () => import('./defs/korg-microkorg-xl.js'),
  'korg-microkorg-xl-plus': () => import('./defs/korg-microkorg-xl-plus.js'),
  'roland-jp8080': () => import('./defs/roland-jp8080.js'),
  'roland-jp8000': () => import('./defs/roland-jp8000.js'),
  'roland-mc303': () => import('./defs/roland-mc303.js'),
  'roland-vsynth-xt': () => import('./defs/roland-vsynthxt.js'),
  'roland-d50': () => import('./defs/roland-d50.js'),
  'roland-d550': () => import('./defs/roland-d550.js'),
  'roland-d05': () => import('./defs/roland-d05.js'),
  'roland-vsynth-xt-vc1': () => import('./defs/roland-vsynthxt-vc1.js'),
  'roland-vsynth-xt-vc2': () => import('./defs/roland-vsynthxt-vc2.js'),
  'roland-system8': () => import('./defs/roland-system8.js'),
  'roland-mv1': () => import('./defs/roland-mv1.js'),
  'roland-juno-x': () => import('./defs/roland-juno-x.js'),
  'roland-jupiter-x': () => import('./defs/roland-jupiter-x.js'),
  'roland-tr-8s': () => import('./defs/roland-tr-8s.js'),
  'roland-system8-jupiter8': () => import('./defs/roland-system8-jupiter8.js'),
  'roland-system8-sh101': () => import('./defs/roland-system8-sh101.js'),
  'roland-system8-juno106': () => import('./defs/roland-system8-juno106.js'),
  'roland-system8-jx3p': () => import('./defs/roland-system8-jx3p.js'),
  'roland-system8-juno60': () => import('./defs/roland-system8-juno60.js'),
  'roland-system8-jupiter4': () => import('./defs/roland-system8-jupiter4.js'),
  'roland-system8-promars': () => import('./defs/roland-system8-promars.js'),
  'roland-system8-sh2': () => import('./defs/roland-system8-sh2.js'),
  'roland-system8-system100': () => import('./defs/roland-system8-system100.js'),
  'novation-supernova2': () => import('./defs/novation-supernova2.js'),
  'novation-supernova': () => import('./defs/novation-supernova.js'),
  'novation-nova': () => import('./defs/novation-nova.js'),
  'novation-nova2': () => import('./defs/novation-nova2.js'),
  'novation-kstation': () => import('./defs/novation-kstation.js'),
  'novation-astation': () => import('./defs/novation-astation.js'),
  'novation-ks4': () => import('./defs/novation-ks4.js'),
  'novation-ks5': () => import('./defs/novation-ks5.js'),
  'novation-ks-rack': () => import('./defs/novation-ks-rack.js'),
  'novation-xiosynth': () => import('./defs/novation-xiosynth.js'),
  'novation-x-station': () => import('./defs/novation-x-station.js'),
  'moog-little-phatty': () => import('./defs/moog-little-phatty.js'),
  'moog-sub-phatty': () => import('./defs/moog-sub-phatty.js'),
  'access-virus-ti2': () => import('./defs/access-virus-ti2.js'),
  'access-virus-ti2-keyboard': () => import('./defs/access-virus-ti2-keyboard.js'),
  'access-virus-ti2-polar': () => import('./defs/access-virus-ti2-polar.js'),
  'access-virus-ti-desktop': () => import('./defs/access-virus-ti-desktop.js'),
  'access-virus-ti-keyboard': () => import('./defs/access-virus-ti-keyboard.js'),
  'access-virus-ti-polar': () => import('./defs/access-virus-ti-polar.js'),
  'access-virus-snow': () => import('./defs/access-virus-snow.js'),
  'access-virus-b': () => import('./defs/access-virus-b.js'),
  'access-virus-kb': () => import('./defs/access-virus-kb.js'),
  'access-virus-indigo': () => import('./defs/access-virus-indigo.js'),
  'access-virus-rack': () => import('./defs/access-virus-rack.js'),
  'access-virus-classic': () => import('./defs/access-virus-classic.js'),
  'access-virus-c': () => import('./defs/access-virus-c.js'),
  'access-virus-kc': () => import('./defs/access-virus-kc.js'),
  'access-virus-indigo2': () => import('./defs/access-virus-indigo2.js'),
  'access-virus-rack-xl': () => import('./defs/access-virus-rack-xl.js'),
  'access-virus-a': () => import('./defs/access-virus-a.js'),
  'yamaha-dx7': () => import('./defs/yamaha-dx7.js'),
  'yamaha-tx7': () => import('./defs/yamaha-tx7.js'),
  'yamaha-dx9': () => import('./defs/yamaha-dx9.js'),
  'yamaha-dx7ii': () => import('./defs/yamaha-dx7ii.js'),
  'yamaha-dx7s': () => import('./defs/yamaha-dx7s.js'),
  'yamaha-tx802': () => import('./defs/yamaha-tx802.js'),
  'yamaha-tx81z': () => import('./defs/yamaha-tx81z.js'),
  'yamaha-dx11': () => import('./defs/yamaha-dx11.js'),
  'yamaha-ex5': () => import('./defs/yamaha-ex5.js'),
  'yamaha-dx21': () => import('./defs/yamaha-dx21.js'),
  'yamaha-dx100': () => import('./defs/yamaha-dx100.js'),
  'yamaha-tx816': () => import('./defs/yamaha-tx816.js'),
  'yamaha-dx5': () => import('./defs/yamaha-dx5.js'),
  'yamaha-tg33': () => import('./defs/yamaha-tg33.js'),
  'yamaha-sy35': () => import('./defs/yamaha-sy35.js'),
  'boss-ds330': () => import('./defs/boss-ds330.js'),
  'boss-dr880': () => import('./defs/boss-dr880.js'),
  'boss-sy1000': () => import('./defs/boss-sy1000.js'),
  'boss-sy200': () => import('./defs/boss-sy200.js'),
  'boss-sy300': () => import('./defs/boss-sy300.js'),
  'dreadbox-nymphes': () => import('./defs/dreadbox-nymphes.js'),
  'dreadbox-typhon': () => import('./defs/dreadbox-typhon.js'),
  'twisted-electrons-therapsid': () => import('./defs/twisted-electrons-therapsid.js'),
  'asm-hydrasynth-explorer': () => import('./defs/asm-hydrasynth-explorer.js'),
  'asm-hydrasynth-desktop': () => import('./defs/asm-hydrasynth-desktop.js'),
  'asm-hydrasynth-keyboard': () => import('./defs/asm-hydrasynth-keyboard.js'),
  'asm-hydrasynth-deluxe': () => import('./defs/asm-hydrasynth-deluxe.js'),
  'arturia-microfreak': () => import('./defs/arturia-microfreak.js'),
  'arturia-minifreak': () => import('./defs/arturia-minifreak.js'),
  'waldorf-microq': () => import('./defs/waldorf-microq.js'),
  'waldorf-microwave': () => import('./defs/waldorf-microwave.js'),
  'waldorf-microwave2': () => import('./defs/waldorf-microwave2.js'),
  'waldorf-microwavext': () => import('./defs/waldorf-microwavext.js'),
  'waldorf-protein': () => import('./defs/waldorf-protein.js'),
  'waldorf-pulse': () => import('./defs/waldorf-pulse.js'),
  'clavia-nordlead1': () => import('./defs/clavia-nordlead1.js'),
  'clavia-nordlead2': () => import('./defs/clavia-nordlead2.js'),
  'clavia-nordlead2x': () => import('./defs/clavia-nordlead2x.js'),
  'clavia-nordlead3': () => import('./defs/clavia-nordlead3.js'),
  'clavia-nordelectro2': () => import('./defs/clavia-nordelectro2.js'),
  'clavia-nordstage': () => import('./defs/clavia-nordstage.js'),
  'clavia-nordstageex': () => import('./defs/clavia-nordstageex.js'),
  'clavia-nordmodular': () => import('./defs/clavia-nordmodular.js'),
  'clavia-micromodular': () => import('./defs/clavia-micromodular.js'),
  'waldorf-pulse-plus': () => import('./defs/waldorf-pulse-plus.js'),
  'sequential-sixtrak': () => import('./defs/sequential-six-trak.js'),
  'sequential-max': () => import('./defs/sequential-max.js'),
  'sequential-multitrak': () => import('./defs/sequential-multi-trak.js'),
  'sequential-prophet600': () => import('./defs/sequential-prophet-600.js'),
  'sequential-prophet600-gligli': () => import('./defs/sequential-prophet-600-gligli.js'),
  'sequential-prophet5': () => import('./defs/sequential-prophet-5.js'),
  'sequential-prophetvs': () => import('./defs/sequential-prophet-vs.js'),
  'sequential-prophett8': () => import('./defs/sequential-prophet-t8.js'),
  'sequential-mopho': () => import('./defs/dsi-mopho.js'),
  'sequential-tetra': () => import('./defs/dsi-tetra.js'),
  'sequential-prophet-08': () => import('./defs/dsi-prophet08.js'),
  'sequential-evolver': () => import('./defs/dsi-evolver.js'),
  'sequential-pro-2': () => import('./defs/dsi-pro2.js'),
  'sequential-prophet-12': () => import('./defs/dsi-prophet12.js'),
  'sequential-tempest': () => import('./defs/dsi-tempest.js'),
  'sequential-prophet-6': () => import('./defs/dsi-prophet6.js'),
  'oberheim-ob-6': () => import('./defs/oberheim-ob6.js'),
  'sequential-prophet-rev2': () => import('./defs/dsi-rev2.js'),
  'sequential-trigon-6': () => import('./defs/dsi-trigon6.js'),
  'sequential-take-5': () => import('./defs/seq-take5.js'),
  'sequential-prophet-5-rev4': () => import('./defs/seq-prophet5rev4.js'),
  'sequential-pro-3': () => import('./defs/seq-pro3.js'),
  'sequential-prophet-x': () => import('./defs/seq-prophetx.js'),
  'sequential-fourm': () => import('./defs/seq-fourm.js'),
  'sequential-prophet2000': () => import('./defs/seq-prophet2000.js'),
  'sequential-prophet2002': () => import('./defs/seq-prophet2000.js'),
  'sequential-studio440': () => import('./defs/seq-studio440.js'),
  'sequential-prophet3000': () => import('./defs/seq-prophet3000.js'),
  'sequential-drumtraks': () => import('./defs/seq-drumtraks.js'),
  'sequential-tom': () => import('./defs/seq-tom.js'),
  'alesis-d4': () => import('./defs/alesis-d4.js'),
  'alesis-dm5': () => import('./defs/alesis-dm5.js'),
  'alesis-dmpro': () => import('./defs/alesis-dmpro.js'),
  'alesis-sr16': () => import('./defs/alesis-sr16.js'),
  'alesis-hr16': () => import('./defs/alesis-hr16.js'),
  'alesis-hr16b': () => import('./defs/alesis-hr16b.js'),
  'alesis-qs6': () => import('./defs/alesis-qs6.js'),
  'alesis-qs7': () => import('./defs/alesis-qs7.js'),
  'alesis-qs8': () => import('./defs/alesis-qs8.js'),
  'alesis-qs6-1': () => import('./defs/alesis-qs6-1.js'),
  'alesis-qs6-2': () => import('./defs/alesis-qs6-2.js'),
  'alesis-qsr': () => import('./defs/alesis-qsr.js'),
  'alesis-quadrasynth': () => import('./defs/alesis-quadrasynth.js'),
  'alesis-s4': () => import('./defs/alesis-s4.js'),
  'alesis-s4plus': () => import('./defs/alesis-s4plus.js'),
  'alesis-wedge': () => import('./defs/alesis-wedge.js'),
  'alesis-midiverb4': () => import('./defs/alesis-midiverb4.js'),
  'alesis-microverb4': () => import('./defs/alesis-microverb4.js'),
  'alesis-quadraverb': () => import('./defs/alesis-quadraverb.js'),
  'alesis-quadraverb-plus': () => import('./defs/alesis-quadraverb-plus.js'),
  'alesis-quadraverb-gt': () => import('./defs/alesis-quadraverb-gt.js'),
  'alesis-quadraverb2': () => import('./defs/alesis-quadraverb2.js'),
  'rocktron-intellifex': () => import('./defs/rocktron-intellifex.js'),
  'alesis-midiverb3': () => import('./defs/alesis-midiverb3.js'),
  'art-multiverb-alpha2': () => import('./defs/art-multiverb-alpha2.js'),
  'art-multiverb-alpha2-se': () => import('./defs/art-multiverb-alpha2-se.js'),
  'art-multiverb-alpha-se': () => import('./defs/art-multiverb-alpha2-se.js'), // the catalog's v1.04 entry: the same unit
  'viscount-efx10': () => import('./defs/viscount-efx10.js'),
  'lexicon-lxp15': () => import('./defs/lexicon-lxp15.js'),
  'lexicon-lxp1': () => import('./defs/lexicon-lxp1.js'),
  'lexicon-lxp5': () => import('./defs/lexicon-lxp5.js'),
  'digitech-dsp256': () => import('./defs/digitech-dsp256.js'),
  'digitech-dsp256xl': () => import('./defs/digitech-dsp256xl.js'),
  'digitech-dsp128plus': () => import('./defs/digitech-dsp128plus.js'),
  'digitech-meq': () => import('./defs/digitech-meq.js'),
  'roland-srv2000': () => import('./defs/roland-srv2000.js'),
  'yamaha-deq7': () => import('./defs/yamaha-deq7.js'),
  'drawmer-m500': () => import('./defs/drawmer-m500.js'),
  'ensoniq-dp2': () => import('./defs/ensoniq-dp2.js'),
  'ensoniq-dp4': () => import('./defs/ensoniq-dp4.js'),
  'ensoniq-dppro': () => import('./defs/ensoniq-dppro.js'),
  'yamaha-spx1000': () => import('./defs/yamaha-spx1000.js'),
  'yamaha-rev5': () => import('./defs/yamaha-rev5.js'),
  'yamaha-spx990': () => import('./defs/yamaha-spx990.js'),
  'yamaha-ydg2030': () => import('./defs/yamaha-ydg2030.js'),
  'yamaha-ydp2006': () => import('./defs/yamaha-ydp2006.js'),
  'sony-dpsd7': () => import('./defs/sony-dpsd7.js'),
  'ensoniq-esq1': () => import('./defs/ensoniq-esq1.js'),
  'ensoniq-sq80': () => import('./defs/ensoniq-sq80.js'),
  'ensoniq-esqm': () => import('./defs/ensoniq-esqm.js'),
  'ensoniq-sq80m': () => import('./defs/ensoniq-sq80m.js'),
  'ensoniq-sq1': () => import('./defs/ensoniq-sq1.js'),
  'ensoniq-sq2': () => import('./defs/ensoniq-sq2.js'),
  'ensoniq-sqr': () => import('./defs/ensoniq-sqr.js'),
  'ensoniq-ks32': () => import('./defs/ensoniq-ks32.js'),
  'ensoniq-vfx': () => import('./defs/ensoniq-vfx.js'),
  'ensoniq-vfxsd': () => import('./defs/ensoniq-vfxsd.js'),
  'ensoniq-sd1': () => import('./defs/ensoniq-sd1.js'),
  'ensoniq-ts10': () => import('./defs/ensoniq-ts10.js'),
  'ensoniq-ts12': () => import('./defs/ensoniq-ts12.js'),
  'yamaha-fb01': () => import('./defs/yamaha-fb01.js'),
  'yamaha-ys200': () => import('./defs/yamaha-ys200.js'),
  'yamaha-tq5': () => import('./defs/yamaha-tq5.js'),
  'yamaha-v50': () => import('./defs/yamaha-v50.js'),
  'yamaha-qy700': () => import('./defs/yamaha-qy700.js'),
  'yamaha-mu50': () => import('./defs/yamaha-mu50.js'),
  'yamaha-db50xg': () => import('./defs/yamaha-db50xg.js'),
  'yamaha-db60xg': () => import('./defs/yamaha-db60xg.js'),
  'yamaha-mu10': () => import('./defs/yamaha-mu10.js'),
  'akai-ax60': () => import('./defs/akai-ax60.js'),
  'akai-s612': () => import('./defs/akai-s612.js'),
  'akai-s700': () => import('./defs/akai-s700.js'),
  'akai-x7000': () => import('./defs/akai-x7000.js'),
  'akai-s900': () => import('./defs/akai-s900.js'),
  'akai-s950': () => import('./defs/akai-s950.js'),
  'akai-ax73': () => import('./defs/akai-ax73.js'),
  'akai-ax80': () => import('./defs/akai-ax80.js'),
  'akai-vx90': () => import('./defs/akai-vx90.js'),
  'akai-xr10': () => import('./defs/akai-xr10.js'),
  'casio-cz1': () => import('./defs/casio-cz1.js'),
  'casio-cz101': () => import('./defs/casio-cz101.js'),
  'casio-cz1000': () => import('./defs/casio-cz1000.js'),
  'casio-cz5000': () => import('./defs/casio-cz5000.js'),
  'casio-cz230s': () => import('./defs/casio-cz230s.js'),
  'behringer-deepmind-12': () => import('./defs/behringer-deepmind.js'),
  'casio-rz1': () => import('./defs/casio-rz1.js'),
};

/** Hand-picked logo styles; the rest are assigned in catalog order without repeats. */
const RESERVED = {
  __app: { style: 'half', frame: 'heavy', spacing: 1, captionAbove: false, captionStyle: 'rule' },
  'kurzweil-k2000': { style: 'extrude', frame: 'double', spacing: 1, captionAbove: false, captionStyle: 'spaced' },
};

const OPENABLE = new Set(['Y', 'R', '?', 'Y?']);

export const MIDI_LABEL = {
  Y: 'MIDI', R: 'MIDI (some versions)', '?': 'MIDI unknown', 'Y?': 'MIDI likely', N: 'No MIDI', H: 'MIDI host', D: 'Sound data',
};

/** The generated catalog plus the devices added since (catalog-extra.js), by maker and model. */
const CATALOG = [...GENERATED, ...CATALOG_EXTRA.filter((e) => !GENERATED.some((c) => c.id === e.id))]
  .sort((a, b) => a.maker.localeCompare(b.maker) || a.model.localeCompare(b.model, undefined, { numeric: true }));

function build() {
  const used = new Set(Object.values(RESERVED).map(comboKey));
  let n = 0;
  return CATALOG.map((c) => {
    const openable = OPENABLE.has(c.midi);
    let logo = RESERVED[c.id] || null;
    if (!logo && openable) {
      do { logo = styleCombo(n++); } while (used.has(comboKey(logo)) && n < COMBO_COUNT * 2);
      used.add(comboKey(logo));
    }
    return {
      ...c,
      title: `${c.maker} ${c.model}`,
      openable,
      hasModule: !!MODULES[c.id],
      hasDef: !!DEFS[c.id],
      logo,
    };
  });
}

export const DEVICES = build();
const BY_ID = new Map(DEVICES.map((d) => [d.id, d]));

export const getDevice = (id) => BY_ID.get(id) || null;

/** The device's ASCII-art logo. */
export function deviceLogo(entry, model = entry.model) {
  return renderLogo(logoText(model), { ...(entry.logo || styleCombo(0)), caption: entry.maker });
}

export function appLogo() {
  return renderLogo('MIDIMASTER', { ...RESERVED.__app, caption: 'every MIDI device, one editor' });
}

/** Load the module that edits a device. */
export async function loadModule(id) {
  const entry = getDevice(id);
  if (MODULES[id]) return (await MODULES[id]()).default;
  const def = DEFS[id] ? (await DEFS[id]()).default : null;
  const { createGenericModule } = await import('./generic/module.js');
  return createGenericModule(entry, def);
}

/** The device definition (generic module) of a device, or null. */
export async function loadDef(id) { return DEFS[id] ? (await DEFS[id]()).default : null; }

export const MODULE_IDS = Object.keys(MODULES);
export const DEF_IDS = Object.keys(DEFS);
