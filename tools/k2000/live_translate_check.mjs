// The K2000 live check of a translated program: a Head Library sound of another instrument, translated
// into a K2000 program by the editor's translator (model/translate.js), stored in one empty RAM program
// slot, read back and compared (keymaps, filter, envelopes), then deleted, and the unit compared with
// the backup byte for byte. It uses the editor's own K2000 client (client.js) over a MIDI port
// (tools/k2000/midi_bridge.py, python-rtmidi), or over the module's software K2000 (--mock: no MIDI).
//
//   node tools/k2000/live_translate_check.mjs <phase> <outdir> [--port "2- JP8080" | --mock] [--dev 0]
//        [--id 299] [--patch <Head Library patch .json>] [--page KEYMAP|F1|F2|AMPENV|ENV2]
//
// Phases (each writes its files under <outdir>; run them in this order):
//   prepare  translate the sound (no MIDI): expected.json, expected.syx
//   backup   read only: free memory, the RAM listings of programs / keymaps / samples / setups, every RAM
//            program (READBANK, byte for byte), the slot's DIR (it must be empty, else the check stops),
//            the screen text
//   store    WRITE the program into the slot (only if backup found it empty), DIR and READ it back,
//            compare the bytes and the Program Editor settings (keymaps, algorithm, F1 / F2, AMPENV, ENV2)
//   screen   read only: the screen text of the page the user opened on the K2000 (--page), checked
//            against the values the editor expects on it
//   restore  DEL the slot, then the same reads as backup, compared with it byte for byte
//   all      prepare, backup, store, restore in one go (the only phase --mock runs: the software K2000
//            lives in this process)
// Nothing else is sent: no program change, no panel button, no edit of any other object.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const js = (p) => import(new URL(`../../js/${p}`, import.meta.url));
const { K2Client } = await js('devices/kurzweil-k2000/client.js');
const { build, MSG } = await js('devices/kurzweil-k2000/protocol.js');
const { MockK2000 } = await js('devices/kurzweil-k2000/mock.js');
const { K2000_PROGRAM, templateProgram } = await js('devices/kurzweil-k2000/model/translate.js');
const { programSettings } = await js('devices/kurzweil-k2000/model/programpages.js');
const { T } = await js('devices/kurzweil-k2000/model/types.js');
const { objectFromPatch } = await js('devices/patches.js');
const { getDevice } = await js('devices/registry.js');
const { Emitter } = await js('core/emitter.js');

// ------------------------------------------------------------------ arguments
const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(name); if (i < 0) return dflt; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const flag = (name) => { const i = argv.indexOf(name); if (i < 0) return false; argv.splice(i, 1); return true; };
const MOCK = flag('--mock');
const PORT = opt('--port', null);
const DEV = Number(opt('--dev', '0'));
const ID = Number(opt('--id', '299'));
const PATCH = opt('--patch', 'Z:/MIDILibrary/jp8080/patches/6c025775-9e0c-46e9-a52a-48f7cc77bc72.json');
const PAGE = opt('--page', null);
const [PHASE, OUT] = argv;
if (!PHASE || !OUT) { console.error('usage: live_translate_check.mjs <prepare|backup|store|screen|restore|all> <outdir> [--port NAME | --mock] [--dev N] [--id N] [--patch FILE] [--page NAME]'); process.exit(2); }
if (MOCK && PHASE !== 'all' && PHASE !== 'prepare') { console.error('--mock runs only "all" (the software K2000 lives in one process)'); process.exit(2); }
if (!(ID >= 200 && ID <= 999)) { console.error('--id: a RAM program ID, 200-999'); process.exit(2); }

const TYPES = [T.PROGRAM, T.KEYMAP, T.SOUNDBLOCK, T.SETUP];
const hex = (b) => Buffer.from(b).toString('hex');
const unhex = (s) => Uint8Array.from(Buffer.from(s, 'hex'));
const file = (...p) => path.join(OUT, ...p);
const save = (name, v) => { mkdirSync(path.dirname(file(name)), { recursive: true }); writeFileSync(file(name), typeof v === 'string' || v instanceof Uint8Array ? v : JSON.stringify(v, null, 1)); };
const load = (name) => JSON.parse(readFileSync(file(name), 'utf8'));
const log = (...a) => { console.log(...a); };
let failures = 0;
const check = (ok, what) => { log(`${ok ? 'OK  ' : 'FAIL'} ${what}`); if (!ok) failures++; return ok; };

/** The groups the check compares: each layer's keymap, algorithm, DSP blocks, AMPENV and ENV2. */
const COMPARED = /^Layer \d+ \/ (Keymap|Algorithm|F\d .*|AMPENV|ENV2)$/;
const compared = (s) => Object.fromEntries(Object.entries(s).filter(([g]) => COMPARED.test(g)));
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ------------------------------------------------------------------ transports
/** A MIDI port through midi_bridge.py: send(bytes) writes a hex line, every line read is a SysEx message. */
class BridgeTransport extends Emitter {
  static async open(port) {
    const t = new BridgeTransport();
    t.proc = spawn('python', ['-I', path.join(ROOT, 'tools/k2000/midi_bridge.py'), port], { stdio: ['pipe', 'pipe', 'inherit'] });
    let buf = '';
    const ready = new Promise((resolve, reject) => {
      t.proc.stdout.on('data', (d) => {
        buf += d.toString();
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (line.startsWith('READY')) { log(line); resolve(t); } else if (line.startsWith('ERROR')) reject(new Error(line)); else if (line) t.emit('sysex', unhex(line.replace(/\s+/g, '')));
        }
      });
      t.proc.on('exit', (code) => reject(new Error(`midi_bridge.py ended (${code})`)));
    });
    return ready;
  }

  send(bytes) { this.proc.stdin.write(`${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join(' ')}\n`); }
  close() { this.proc.stdin.end(); }
}

/** The module's software K2000 with a few RAM objects, so every comparison has something to compare. */
function mockUnit() {
  const k2 = new MockK2000({ deviceId: DEV });
  k2.put(T.PROGRAM, 200, 'User Prog A', templateProgram());
  k2.put(T.PROGRAM, 201, 'User Prog B', templateProgram().map((b, i) => (i === 40 ? b ^ 1 : b)));
  k2.put(T.KEYMAP, 200, 'User Map', new Uint8Array(40).fill(3));
  for (let id = 1; id <= 3; id++) k2.put(T.PROGRAM, id, `ROM ${id}`, templateProgram(), false);
  return k2;
}

async function connect(unit) {
  const t = unit ?? (MOCK ? mockUnit() : PORT ? await BridgeTransport.open(PORT) : null);
  if (!t) throw new Error('give --port "<MIDI port>" (or --mock for a dry run)');
  const c = new K2Client(t, MOCK ? { deviceId: DEV, minGap: 5, timeout: 500 } : { deviceId: DEV });
  return { t, c };
}

// ------------------------------------------------------------------ phases
function prepare() {
  const patch = JSON.parse(readFileSync(PATCH, 'utf8'));
  const res = objectFromPatch(getDevice('kurzweil-k2000'), { deviceIds: [] }, K2000_PROGRAM, patch, { mapping: [] });
  if (!res) throw new Error(`${PATCH}: no translation`);
  const name = String(patch.name || 'Translated').slice(0, 16); // as Load from Head Library names it
  const settings = programSettings(res.data);
  const msg = build.write(DEV, T.PROGRAM, ID, 0, name, res.data);
  save('expected.json', {
    patch: PATCH, sound: patch.name, from: patch.device, source: patch.source, id: ID, name,
    size: res.data.length, data: hex(res.data), report: res.report, choices: res.choices.map((x) => ({ what: x.what, value: x.value, source: x.source })),
    compared: compared(settings), settings,
  });
  save('expected.syx', msg);
  log(`prepared: "${patch.name}" (${patch.device?.model}) -> K2000 program ${ID} "${name}", ${res.data.length} bytes, WRITE message ${msg.length} bytes`);
  for (const [g, v] of Object.entries(compared(settings))) log(`  ${g}: ${Object.entries(v).map(([k, x]) => `${k} ${x}`).join(', ')}`);
  if (res.choices.some((x) => x.value === null)) log('  note: open choices left at their suggestions:', res.choices.map((x) => x.what).join(', '));
}

/** Everything backup / restore compare: free memory, RAM listings, every RAM program, the slot. */
async function snapshot(c, dir) {
  const mem = await c.memory();
  const listings = {};
  for (const type of TYPES) {
    const list = await c.dirBank(type, 127, true);
    listings[type] = list.filter((m) => m.inRam).map((m) => ({ id: m.id, size: m.size, name: m.objName }));
  }
  const bank = await c.readBank(T.PROGRAM, 127, true);
  const programs = bank.objects.map((m) => ({ id: m.id, name: m.objName, data: hex(m.data), checksumOk: m.checksumOk }));
  const slot = await c.dir(T.PROGRAM, ID);
  const snap = { memory: { programFreeK: mem.programFreeK, sampleFreeUnits: mem.sampleFreeUnits }, listings, programs, slot: { id: ID, size: slot.size, inRam: slot.inRam, name: slot.objName } };
  save(`${dir}/snapshot.json`, snap);
  save(`${dir}/programs.syx`, Uint8Array.from(Buffer.concat(bank.raws.map((r) => Buffer.from(r)))));
  return snap;
}

async function screenText(c) {
  try { return (await c.screenText()).rows.join('\n'); } catch (err) { return `(no screen text: ${err.message})`; }
}

async function backup(c) {
  if (!existsSync(file('expected.json'))) throw new Error('run "prepare" first');
  log(`backup: device ID ${DEV}, slot ${ID}`);
  const snap = await snapshot(c, 'backup');
  save('backup/screen.txt', await screenText(c));
  log(`  free program memory ${snap.memory.programFreeK} KB; RAM objects: ${TYPES.map((t) => `${t}: ${snap.listings[t].length}`).join(', ')}; ${snap.programs.length} RAM programs read`);
  check(snap.programs.every((p) => p.checksumOk !== false), 'every RAM program read with a good checksum');
  if (!check(!snap.slot.size, `slot ${ID} is empty (DIR size ${snap.slot.size})`)) throw new Error(`slot ${ID} holds "${snap.slot.name}": choose an empty RAM program ID (backup/snapshot.json lists the RAM programs)`);
}

async function store(c) {
  const exp = load('expected.json');
  const snap = load('backup/snapshot.json');
  if (exp.id !== ID || snap.slot.id !== ID) throw new Error('the slot differs from the one prepared and backed up');
  if (snap.slot.size) throw new Error(`slot ${ID} was not empty at backup`);
  const now = await c.dir(T.PROGRAM, ID);
  if (now.size) throw new Error(`slot ${ID} is no longer empty ("${now.objName}")`);
  const data = unhex(exp.data);
  log(`store: WRITE program ${ID} "${exp.name}" (${data.length} bytes)`);
  const ack = await c.writeObject(T.PROGRAM, ID, exp.name, data, 0);
  check(ack.msg === MSG.DACK, `the K2000 acknowledged the WRITE (${ack.name}${ack.reason ? `: ${ack.reason}` : ''})`);
  const info = await c.dir(T.PROGRAM, ID);
  // the unit's INFO size of a program is 2 less than the bytes WRITE sends and READ returns (496 for 498,
  // seen on the user's K2000 2026-11-30; the module's software K2000 answers the full length)
  check([data.length, data.length - 2].includes(info.size) && info.inRam && info.objName === exp.name, `DIR: ${info.size} bytes (${data.length} sent), ${info.inRam ? 'RAM' : 'ROM'}, "${info.objName}"`);
  const back = await c.readObject(T.PROGRAM, ID, data.length);
  save('store/readback.bin', back.data);
  const diffs = [];
  for (let i = 0; i < Math.max(back.data.length, data.length); i++) if (back.data[i] !== data[i]) diffs.push([i, data[i], back.data[i]]);
  check(!diffs.length, `read back equal to the program sent, byte for byte${diffs.length ? ` (${diffs.length} bytes differ, first at ${diffs[0][0]})` : ''}`);
  const got = programSettings(back.data);
  const want = exp.compared;
  for (const g of Object.keys(want)) check(sameJson(compared(got)[g], want[g]), `read back: ${g}`);
  save('store/readback.json', { name: back.name, size: back.data.length, diffs, compared: compared(got), settings: got });
  check(back.name === exp.name, `read back name "${back.name}"`);
}

async function screen(c) {
  const exp = load('expected.json');
  const groups = { KEYMAP: 'Layer 1 / Keymap', AMPENV: 'Layer 1 / AMPENV', ENV2: 'Layer 1 / ENV2' };
  const g = groups[PAGE] ?? Object.keys(exp.compared).find((k) => k.startsWith(`Layer 1 / ${PAGE} `));
  if (!g) throw new Error(`--page: one of KEYMAP, F1, F2, AMPENV, ENV2 (expected groups: ${Object.keys(exp.compared).join(', ')})`);
  const text = await screenText(c);
  save(`screen/${PAGE}.txt`, text);
  log(text);
  const flat = text.replace(/\s+/g, '');
  for (const [k, v] of Object.entries(exp.compared[g])) check(flat.includes(String(v).replace(/\s+/g, '')), `screen ${PAGE}: ${k} ${v}`);
}

async function restore(c) {
  const before = load('backup/snapshot.json');
  if (before.slot.size) throw new Error('the slot was not empty at backup: nothing to delete');
  log(`restore: DEL program ${ID}`);
  const del = await c.deleteObject(T.PROGRAM, ID);
  check(!del.size, `DEL answered: program ${ID} ${del.size ? `still ${del.size} bytes` : 'gone'}`);
  const after = await snapshot(c, 'restore');
  check(!after.slot.size, `slot ${ID} empty again`);
  check(sameJson(after.memory, before.memory), `free memory as before (${after.memory.programFreeK} KB programs)`);
  for (const type of TYPES) check(sameJson(after.listings[type], before.listings[type]), `RAM listing of type ${type} as before (${after.listings[type].length} objects)`);
  const key = (p) => `${p.id}:${p.name}:${p.data}`;
  check(sameJson(after.programs.map(key), before.programs.map(key)), `all ${after.programs.length} RAM programs equal to the backup, byte for byte`);
  save('restore/screen.txt', await screenText(c));
}

// ------------------------------------------------------------------ main
let conn = null;
try {
  if (PHASE === 'prepare' || PHASE === 'all') prepare();
  if (PHASE !== 'prepare') {
    conn = await connect();
    const r = await conn.c.memory().catch(() => null);
    if (!r) throw new Error(`no K2000 answers on device ID ${DEV}${PORT ? ` at "${PORT}"` : ''}`);
    if (PHASE === 'backup' || PHASE === 'all') await backup(conn.c);
    if (PHASE === 'store' || PHASE === 'all') await store(conn.c);
    if (PHASE === 'screen') await screen(conn.c);
    if (PHASE === 'restore' || PHASE === 'all') await restore(conn.c);
  }
  log(failures ? `${failures} check(s) failed` : `${PHASE}: all checks passed`);
} catch (err) {
  log(`STOP: ${err.message}`);
  failures++;
} finally {
  conn?.c.dispose();
  conn?.t.close?.();
}
process.exitCode = failures ? 1 : 0;
