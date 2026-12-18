// Builds dream-bit.hex: MicroPython for the micro:bit V2 with main.py inside it.
// A .hex is what a micro:bit takes whole: drag it onto the MICROBIT drive, or
// let the web page send it with its Install button.
//
//   cd tools
//   npm install        (once: fetches @microbit/microbit-fs)
//   node build-hex.mjs
//
// Run it again whenever main.py changes.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MicropythonFsHex } = require('@microbit/microbit-fs');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const runtime = readFileSync(join(root, 'vendor', 'micropython-microbit-v2.1.2.hex'), 'utf8');
const program = readFileSync(join(root, 'main.py'), 'utf8').replace(/\r\n/g, '\n');

const fs = new MicropythonFsHex(runtime);
fs.write('main.py', program);
const hex = fs.getIntelHex();
writeFileSync(join(root, 'dream-bit.hex'), hex);

// Read it back, to be sure the program inside is the program we put in.
const check = new MicropythonFsHex(runtime);
check.importFilesFromIntelHex(hex, { overwrite: true, formatFirst: true });
if (check.read('main.py') !== program) throw new Error('main.py did not survive the trip into the hex');

console.log(`dream-bit.hex: ${hex.length} bytes, holding main.py (${program.length} bytes).`);
console.log(`Room for files: ${fs.getStorageSize()} bytes, ${fs.getStorageRemaining()} still free.`);
