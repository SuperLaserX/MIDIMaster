// A Viscount Legend for the tests: its own program 1.09 in an emulator (tools/viscount/legend_emu.py). `available` is false where the program is not on this computer.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../../', import.meta.url), TOOL = new URL('tools/viscount/legend_emu.py', ROOT), WORK = process.env.LEGEND_WORK || fileURLToPath(new URL('re/triage/visc', ROOT));
export const available = fs.existsSync(TOOL) && fs.existsSync(`${WORK}/leg_3ee9e3_08000000.bin`);
const hex = (b) => Buffer.from(b).toString('hex'), bytes = (s) => Uint8Array.from(Buffer.from(s, 'hex')), TYPE = { 1: 0x20004989, 2: 0x20004989, 3: 0x2000291b }, KEY = 0x2000495b;
/** board 1, 2 or 3; type 3 to 6: which organ the board is told to be (pins of the board on a unit). */
export async function openUnit(board, type) {
  const p = spawn('python', ['-I', fileURLToPath(TOOL), String(board)], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, LEGEND_WORK: WORK } }), wait = [], ready = new Promise((ok, no) => { wait.push(ok); p.once('error', no); p.once('exit', () => no(new Error('the emulator ended'))); });
  createInterface({ input: p.stdout }).on('line', (l) => wait.shift()?.(JSON.parse(l))); await ready; const ask = async (q) => { const r = await new Promise((ok) => { wait.push(ok); p.stdin.write(`${JSON.stringify(q)}\n`); }); if (r.error) throw new Error(r.error); return r; };
  const poke = (at, data) => ask({ op: 'poke', at, data }), setup = async () => { await poke(TYPE[board], hex([type])); }; await setup();
  return {
    /** The buttons that are not there read as held on a Legend Live: the [TRANSPOSE SELECT] flag is taken back. */
    full: async (m) => { if (board < 3) await poke(KEY, '00'); return ask({ op: 'midi', data: hex(m) }); }, send: async function (m) { return (await this.full(m)).sent.map(bytes); },
    table: async () => bytes((await ask({ op: 'table' })).data), functions: async () => (await ask({ op: 'functions' })).data, restart: async () => { await ask({ op: 'restart' }); await setup(); }, close: () => { p.removeAllListeners('exit'); p.stdin.end(); },
  };
}
