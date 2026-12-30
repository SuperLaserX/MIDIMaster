// Every device with "Load from firmware": the presets of the user's file are kept whole in the Branch Library and are there
// again in the next session, without the file. The devices are found by their code; made-up data, and the real files where they are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { firmware, NO_FIRMWARE } from './helpers/firmware.js';
import { compress, start } from '../js/devices/defs/sony-dpsr7.js';
import { join as joinEventide } from '../js/devices/defs/eventide-h3000-firmware.js';
import { eventideRecord } from './helpers/eventide.js';
import { demoEffect } from '../js/devices/defs/ensoniq-asr10-sim.js';
import { initPattern as initModular } from '../js/devices/defs/korg-volca-modular-data.js';
import { initPattern as initVolcaSample } from '../js/devices/defs/korg-volca-sample-data.js';

const DIR = new URL('../js/devices/defs/', import.meta.url);
/** Files of js/devices/defs that use withFirmware, and those that import them, as far as it goes. */
function users() {
  const text = new Map(readdirSync(DIR).filter((f) => f.endsWith('.js') && f !== 'firmware-presets.js').map((f) => [f, readFileSync(new URL(f, DIR), 'utf8')]));
  const out = new Set([...text].filter(([, t]) => t.includes('withFirmware(')).map(([f]) => f));
  for (let n = -1; n !== out.size;) { n = out.size; for (const [f, t] of text) if ([...t.matchAll(/^(?:import|export)[^;]*?from '\.\/([\w-]+\.js)'/gm)].some(([, x]) => out.has(x))) out.add(f); }
  return [...out].sort();
}
const devices = new Map();
for (const f of users()) { const d = (await import(new URL(f, DIR))).default; if (d?.firmware) devices.set(f.slice(0, -3), d); }

const FILES = {
  'alesis-microverb4': 'Alesis/alesis_microverb-4.zip', 'alesis-quadraverb': 'Alesis/Alesis_QuadraVerb_Firmware_v1.07.zip', 'alesis-quadraverb-plus': 'Alesis/Alesis_QuadraVerb+_Firmware_v2.03.zip',
  'alesis-quadraverb-gt': 'Alesis/Alesis_QuadraVerb_GT_Firmware_v1.03.zip', 'alesis-quadrasynth': 'Alesis/Alesis Quadrasynth v1.04.bin.zip', 'alesis-s4': 'Alesis/Alesis S4 v1.07.zip', 'alesis-sr16': 'Alesis/Alesis SR16 (v1.04) Firmware _ Sound ROMs.zip', 'boss-dr880': 'Boss/DR-880/DR880v2.00.zip',
  'behringer-rev2496': 'Behringer/Behringer REV2496 V-Verb Pro v1.2.zip', 'behringer-dsp2024p': 'Behringer/behringer_dsp2024p_virtualizer_pro.zip', 'boss-sy200': 'Boss/SY-200/sy200_sys_v103.zip', 'boss-vf1': 'Boss/Boss VF-1 v1.13 (from Roland Germany).zip', 'cheetah-ms6': 'Cheetah/Cheetah MS-6_v8.zip', 'digitech-dsp128plus': 'DigiTech/digitech_dsp-128plus.zip',
  'digitech-dsp256': 'DigiTech/Digitech DSP_256_1.05.zip', 'digitech-dsp256xl': 'DigiTech/Digitech DSP_256XL_1.08.zip', 'yamaha-dsr1000': 'Yamaha/yamaha_dsr-1000.zip', 'yamaha-magicstomp': 'Yamaha/Magicstomp/UB99MK2_v2.10.mid', 'digitech-gsp5': 'DigiTech/digitech_gsp5.zip', 'digitech-meq': 'DigiTech/digitech_meq.zip', 'dynacord-drp20': 'Dynacord/Auslese_Log_Text zu Dynacord DRP20X_Host V4.2.zip', 'emu-procussion': 'E-mu/E-Mu_ProCussion v1.01.zip',
  'ensoniq-eps16plus': 'Ensoniq/EPS-16 Plus/Ensoniq EPS16+ (v1.00f).zip',
  'eventide-h3000': 'Eventide/Eventide_H3000.zip', 'eventide-h3000se': 'Eventide/Eventide H3000SE 2.16 with SV.zip', 'eventide-h3500': 'Eventide/H3500_DFX.zip',
  'jomox-airbase99': 'Jomox/AirBase 99/AirBase99_HexBinaries.zip', 'jomox-jazbase': 'Jomox/AirBase 99/AirBase99_HexBinaries.zip', 'korg-volca-nubass': 'korg/volca nubass/volca_nubass_updater_0107.zip',
  'korg-volca-drum': 'korg/volca drum/volca_drum_updater_1_14.zip', 'korg-volca-fm': 'korg/volca FM/volca_fm_updater_0107.zip', 'korg-volca-modular': 'korg/volca modular/volcamodular_updater_0108.zip', 'korg-volca-sample': 'korg/volca sample/volcasample_updater_1_42.zip',
  'lexicon-lxp1': 'Lexicon/Lexicon LXP1 v1.06.zip',
  'novation-supernova2': 'Novation/supernova-ii-keyboard-os-2.zip', 'novation-nova2': 'Novation/nova-ii-keyboard-os2.zip', 'novation-nova': 'Novation/nova-laptop-os3.zip', 'novation-supernova': 'Novation/supernova-os2.zip',
  'peavey-spectrumsynth': 'Peavey/Peavey Spectrum Synth EPROM Firmware (v1.0).zip',
  'redsound-elevata': 'Red Sound/Red_Sound_EleVAta_1.13.zip',
  'rocktron-intellifex': 'Rocktron/Rocktron Intellifex LDT firmware v1.0 - Jan-1995 eprom 27C256.zip', 'roland-srv2000': 'Roland/Roland SRV-2000 - Version 1.5.zip', 'roland-dep5': 'Roland/Roland - DEP-5 - ROM -  V1.6.zip',
  'roland-alphajuno1': 'Roland/Roland_Alpha_Juno-1_v2.6U.zip', 'roland-alphajuno2': 'Roland/Roland_Alpha_Juno-2_v2.5U_IC24.zip', 'roland-hs80': 'Roland/Roland HS-80 - Version 5.0.zip', 'roland-jx8p': 'Roland/Roland JX8P 3.1 A rom.zip', 'roland-jx10': 'Roland/Roland_JX-10_Firmware.zip', 'roland-mks70': 'Roland/Roland_MKS-70_Firmware_v1.06.zip', 'roland-mks7': 'Roland/ROLAND_MKS7_ROMS.zip',
  'sequential-prophet-600-gligli': 'Sequential/Sequential Circuits_Prophet_600 (gligli V 2.0).zip', 'sony-dpsr7': 'Sony/Sony_DPSR7_v1.20.zip', 'sony-dpsv77': 'Sony/sony_dps-v77.zip', 'sony-hrmp5': 'Sony/Sony HR-MP5 1.10E and 1.11J ROMs.zip', 'viscount-efx10': 'Viscount/viscount_efx-10.zip', 'yamaha-spx990': 'Yamaha/yamaha_spx990.zip',
  'yamaha-mu50': 'Yamaha/Yamaha MU50 (1.06) [27C4096].zip', 'yamaha-mu80': 'Yamaha/yamaha_mu80.zip', 'yamaha-mu90': 'Yamaha/yamaha_mu90.zip', 'yamaha-mu100': 'Yamaha/yamaha_mu100r.zip',
  'yamaha-pss480': 'Yamaha/yamaha_pss480_pss580.zip', 'yamaha-pss680': 'Yamaha/yamaha_pss680.zip',
  'yamaha-ry30': 'Yamaha/yamaha_ry30.zip', 'yamaha-rx21': 'Yamaha/Yamaha_RX21_ver1.0_85.03.28.zip',
  'yamaha-sy35': null, // the maker's archive is a .rar: tests/yamaha-sy35.test.js has it unpacked
};

/** 100 programs of our own as the DPS-R7 keeps them, each after its length: they differ in size. */
const r7 = () => Uint8Array.from(Array.from({ length: 100 }, (_, i) => compress(start([1 + (i % 5)], i))).flatMap((r) => [r.length >> 8, r.length & 255, ...r]));
/** The RY30's 100 preset patterns, made up: its directory (place, meter 4/4, one bar), all on one bar without a hit. */
const ry30 = () => Uint8Array.from([...Array.from({ length: 100 }, () => [0x80, 0, 3, 0]).flat(), 0x80 | 96]);
/** Every factory preset of an Eventide as the start program of the same algorithm, under its number and name. */
const eventide = (def) => { const T = def._test; return joinEventide([...T.romNames].map(([n, name]) => eventideRecord(T.startOf(107), n, name))); };
/** All preset data of a device, made up. */
const EMPTY = { 'korg-volca-modular': () => initModular(), 'korg-volca-sample': () => initVolcaSample() };
const sample = (id, fw) => (EMPTY[id] ? Uint8Array.from(Array(fw.size / EMPTY[id]().length).fill([...EMPTY[id]()]).flat()) : fw.size ? new Uint8Array(fw.size) : id === 'boss-dr880' ? Uint8Array.from({ length: 113000 + 6 * 1100 }, (_, i) => (i > 113000 && (i - 113000) % 6 === 1 ? 0x8f : 0)) : id.startsWith('eventide-h3') ? eventide(devices.get(id)) : id === 'yamaha-ry30' ? ry30() : id === 'sony-dpsr7' ? r7() : id === 'ensoniq-eps16plus' ? Uint8Array.from(Array(13).fill([...demoEffect()]).flat()) : fw.tables().slice());

/** A Branch Library of one device that outlives a session, and a session on it. */
function shelf(id) {
  const items = []; let n = 0;
  const library = { list: async (d) => items.filter((e) => e.device === d), put: async (e) => { items.push({ ...e, bytes: Uint8Array.from(e.bytes), id: `e${++n}`, created: n }); }, remove: async (x) => { items.splice(items.findIndex((e) => e.id === x), 1); } };
  const session = () => ({ entry: { id }, host: { library }, emit() {}, ctx: {}, objects: new Map() });
  return { items, session };
}
const api = (g, files) => ({ g, confirm: async () => true, pickFiles: async () => files, toast() {}, refresh() {} });
const same = (a, b) => a.length === b.length && Buffer.from(a).equals(Buffer.from(b));
/** How many banks each slot list shows (the user's own firmware may bring more). */
const shown = (def) => def.objects.filter((o) => o.slots).map((o) => { const b = typeof o.slots.banks === 'function' ? o.slots.banks({}) : o.slots.banks; return (b ?? []).length; });

test('every device with the option is in the list here', () => {
  assert.deepEqual([...devices.keys()].sort(), Object.keys(FILES).sort());
});

for (const [id, def] of devices) {
  const fw = def.firmware;
  test(`${id}: kept once, open again without the file, older entries do no harm`, async () => {
    const { items, session } = shelf(id), label = () => fw.action.label, before = fw.tables(), banks = shown(def);
    assert.ok(def.objects.some((o) => o.actions?.includes(fw.action)), 'the button is on a page'); assert.ok(def.files.includes(fw.file)); assert.equal(fw.own, false); assert.match(label(), /^Load from firmware/);
    const whole = sample(id, fw);
    const put = (bytes) => session().host.library.put({ device: id, kind: fw.kind, name: 'x', bytes });
    // entries of an older or another form, a damaged one
    for (const b of [fw.pack(new Uint8Array(whole.length >> 1)), new Uint8Array(0), new Uint8Array(37).fill(255)]) { await put(b); await def.restore(session()); assert.equal(fw.own, false); }
    assert.equal(fw.tables(), before);
    // a good one, between them
    await put(fw.pack(whole)); await put(new Uint8Array(3));
    await def.restore(session()); assert.equal(fw.own, true); assert.ok(same(fw.whole(), whole)); assert.match(label(), /your firmware in use/);
    // its entry deleted: the shipped values again
    items.length = 0; await def.restore(session()); assert.equal(fw.own, false); assert.equal(fw.whole(), null); assert.ok(before === null ? fw.tables() === null : same(fw.tables(), before)); assert.deepEqual(shown(def), banks);
  });
  const files = FILES[id] && firmware(FILES[id]);
  test(`${id}: the user's file, then a new session without it`, { skip: !files && NO_FIRMWARE }, async () => {
    const { items, session } = shelf(id);
    for (let k = 0; k < 2; k++) assert.equal(await fw.load(api(session(), files)), true); // the second file replaces the first
    const whole = fw.whole(); assert.equal(items.length, 1); assert.ok(same(items[0].bytes, fw.pack(whole)));
    const part = fw.tables(), banks = shown(def);
    fw.clear(); assert.equal(fw.own, false);
    await def.restore(session()); assert.ok(same(fw.whole(), whole)); assert.ok(same(fw.tables(), part)); assert.deepEqual(shown(def), banks);
    fw.clear();
  });
}
