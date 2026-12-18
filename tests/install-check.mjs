// Checks the web page's Install button with a pretend micro:bit, in a Chrome nobody sees.
//
//   node tests/install-check.mjs
//
// It covers the page's own part: what it sends down the cable, and what it says when
// things go wrong. It does NOT reach a real micro:bit. Chrome's "pick a device" box can
// only be answered by a person, so a real install needs someone to press the button.
// Needs Node 22 or later, and Chrome or Edge.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = normalize(join(dirname(fileURLToPath(import.meta.url)), '..'));
const sleep = ms => new Promise(ok => setTimeout(ok, ms));

// A tiny web server for the project folder.
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.py': 'text/plain; charset=utf-8' };
const server = createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html');
  const path = normalize(join(root, name));
  if (!path.startsWith(root) || !existsSync(path) || !statSync(path).isFile()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream' });
  res.end(readFileSync(path));
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/`;

// This runs inside the page. It swaps the browser's USB for a pretend one and presses Install.
async function inPage() {
  const el = id => document.getElementById(id);
  const wait = ms => new Promise(ok => setTimeout(ok, ms));
  const err = (name, message) => new DOMException(message, name);
  // A pretend micro:bit: two interfaces like the real one, and it answers every command with "fine".
  function pretend({ serial = '9906360200052820', claimFails = false, failAtWrite = Infinity } = {}) {
    const stats = { bytes: 0, cmds: {}, closed: 0, claimed: null };
    let last = null;
    const dev = {
      productName: 'BBC micro:bit CMSIS-DAP', serialNumber: serial, opened: false,
      configuration: { interfaces: [
        { interfaceNumber: 4, alternates: [{ interfaceClass: 0xff, endpoints: [] }] },
        { interfaceNumber: 5, alternates: [{ interfaceClass: 0xff, endpoints: [
          { endpointNumber: 1, direction: 'out', type: 'bulk' }, { endpointNumber: 2, direction: 'in', type: 'bulk' }] }] }] },
      async open() { dev.opened = true; },
      async close() { dev.opened = false; stats.closed++; },
      async selectConfiguration() {},
      async claimInterface(n) {
        stats.claimed = n;
        if (claimFails) throw err('NetworkError', "Failed to execute 'claimInterface' on 'USBDevice': Unable to claim interface.");
      },
      async releaseInterface() {},
      async transferOut(endpoint, data) {
        const b = new Uint8Array(data.buffer || data);
        last = b[0];
        stats.cmds[last] = (stats.cmds[last] || 0) + 1;
        if (last === 0x8c) {            // a piece of the program
          if (stats.cmds[0x8c] > failAtWrite) throw err('NetworkError', 'A transfer error has occurred.');
          stats.bytes += b[1];
        }
        return { status: 'ok', bytesWritten: b.length };
      },
      async transferIn() {
        const r = new Uint8Array(64);
        r[0] = last;
        r[1] = last === 0x02 ? 1 : 0;   // "connect" answers with the mode; the rest answer 0 for fine
        return { status: 'ok', data: new DataView(r.buffer) };
      },
    };
    return { dev, stats };
  }
  const useUsb = requestDevice => Object.defineProperty(navigator, 'usb', { configurable: true, value: { requestDevice } });
  const press = async () => {
    el('otherWays').open = false;
    await el('installBtn').onclick();
    return { say: el('installSay').textContent, otherWaysOpen: el('otherWays').open,
      barHidden: el('installBar').hidden, buttonEnabled: !el('installBtn').disabled };
  };
  const out = { buttonShown: !el('usbway').hidden };

  useUsb(async () => { throw err('NotFoundError', 'No device selected.'); });
  out.refusedAtOnce = await press();

  useUsb(async () => { await wait(800); throw err('NotFoundError', 'No device selected.'); });
  out.cancelled = await press();

  useUsb(async () => pretend({ serial: '9901000052324e45' }).dev);
  out.v1 = await press();

  let p = pretend({ claimFails: true });
  useUsb(async () => p.dev);
  out.inUse = { ...(await press()), leftOpen: p.dev.opened };

  p = pretend({ failAtWrite: 100 });
  useUsb(async () => p.dev);
  out.breaksOff = { ...(await press()), leftOpen: p.dev.opened };

  const realFetch = window.fetch;
  window.fetch = async () => ({ ok: false, status: 404 });
  p = pretend();
  useUsb(async () => p.dev);
  out.noHex = await press();
  window.fetch = realFetch;

  p = pretend();
  useUsb(async () => p.dev);
  out.works = { ...(await press()), bytes: p.stats.bytes, opens: p.stats.cmds[0x8a], closes: p.stats.cmds[0x8b],
    resets: p.stats.cmds[0x89], claimed: p.stats.claimed, leftOpen: p.dev.opened };
  return out;
}

const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
if (!chrome) { console.log('Could not find Chrome or Edge.'); process.exit(1); }
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), 'dream-bit-check-'));
const proc = spawn(chrome, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--headless=new', '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });

let ws, failed = 0;
const check = (what, ok, detail) => {
  if (!ok) failed++;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + what + (ok || detail === undefined ? '' : '\n        got: ' + JSON.stringify(detail)));
};
try {
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    await sleep(250);
    try {
      page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page');
    } catch { /* Chrome is still starting */ }
  }
  if (!page) throw new Error('Chrome did not start.');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let next = 1;
  const waiting = new Map();
  const pageErrors = [];
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && waiting.has(msg.id)) {
      const { ok, no } = waiting.get(msg.id);
      waiting.delete(msg.id);
      msg.error ? no(new Error(msg.error.message)) : ok(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    }
  };
  const send = (method, params = {}) => new Promise((ok, no) => {
    const id = next++;
    waiting.set(id, { ok, no });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const run = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url });
  for (let i = 0; i < 80; i++) {
    await sleep(250);
    if (await run(`document.readyState === 'complete' && !!document.getElementById('installBtn') && typeof DAPjs === 'object'`).catch(() => false)) break;
  }

  const r = await run(`(${inPage})()`);
  const hexSize = statSync(join(root, 'dream-bit.hex')).size;
  const tidy = s => s.barHidden && s.buttonEnabled;

  check('the Install button shows in Chrome', r.buttonShown === true, r.buttonShown);
  check('a browser that cannot show the picker is told to use Chrome or Edge, and the other ways open',
    /did not show the box/.test(r.refusedAtOnce.say) && r.refusedAtOnce.otherWaysOpen && tidy(r.refusedAtOnce), r.refusedAtOnce);
  check('closing the picker says no micro:bit was picked',
    /^No micro:bit was picked/.test(r.cancelled.say) && tidy(r.cancelled), r.cancelled);
  check('a micro:bit V1 is turned away', /micro:bit V1/.test(r.v1.say) && tidy(r.v1), r.v1);
  check('a micro:bit in use by another tab is explained, and let go of',
    /Something else is using the micro:bit/.test(r.inUse.say) && !r.inUse.leftOpen && tidy(r.inUse), r.inUse);
  check('a cable that breaks off while sending is explained, and the micro:bit let go of',
    /while sending the program/.test(r.breaksOff.say) && /may show nothing/.test(r.breaksOff.say) && r.breaksOff.otherWaysOpen
    && !r.breaksOff.leftOpen && tidy(r.breaksOff), r.breaksOff);
  check('a missing dream-bit.hex is explained', /while fetching the program/.test(r.noHex.say) && tidy(r.noHex), r.noHex);
  check(`a good install sends all ${hexSize} bytes of dream-bit.hex, then says Done`,
    /^Done!/.test(r.works.say) && r.works.bytes === hexSize && tidy(r.works), r.works);
  check('it opens the program once, closes it once and restarts the micro:bit once',
    r.works.opens === 1 && r.works.closes === 1 && r.works.resets === 1, r.works);
  check('it uses the interface that has endpoints, and lets go of the micro:bit afterwards',
    r.works.claimed === 5 && !r.works.leftOpen, r.works);
  check('no errors in the page', pageErrors.length === 0, pageErrors);
} catch (e) {
  failed++;
  console.log('FAIL  the check itself broke: ' + e.message);
} finally {
  try { ws && ws.close(); } catch { /* already closed */ }
  proc.kill();
  server.close();
  await sleep(800);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* Chrome may still hold a file */ }
}
console.log(failed ? `\n${failed} FAILED` : '\nAll passed (with a pretend micro:bit; a real install still needs a person to press the button).');
process.exit(failed ? 1 : 0);
