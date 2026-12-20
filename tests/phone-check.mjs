// Checks Dream:phone (phone/index.html) with pretend senses, in a Chrome nobody sees.
//
//   node tests/phone-check.mjs
//
// It gives the page a pretend motion sensor, microphone and camera, then strokes it, shakes it,
// claps, turns it over, drops it, puts it to bed and wakes it, and looks at what the page did.
// It does NOT use a real phone: whether a real hand, a real clap and a real jump are felt
// can only be found out on one. Takes about two minutes. Needs Node 22 or later, and Chrome or Edge.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = normalize(join(dirname(fileURLToPath(import.meta.url)), '..'));
const sleep = ms => new Promise(ok => setTimeout(ok, ms));

// A tiny web server for the project folder.
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
  '.mp4': 'video/mp4', '.vtt': 'text/vtt', '.jpg': 'image/jpeg' };
let stamp = new Date(Date.now() - 3600e3);       // when the pretend site was last published: an hour ago
const server = createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html');
  const path = normalize(join(root, name));
  if (!path.startsWith(root) || !existsSync(path) || !statSync(path).isFile()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream', 'last-modified': stamp.toUTCString(), 'cache-control': 'no-cache' });
  res.end(readFileSync(path));
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/phone/`;

// This runs in the page before the page's own script: the pretend senses.
function pretendSenses() {
  let bare = false;
  try { bare = sessionStorage.getItem('bare') === '1'; } catch (e) {}
  if (bare) {                        // a computer with no sensors and no microphone
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('not allowed', 'NotAllowedError'); };
    return;
  }
  // Note down when the page asks to fill the screen and to stop it turning.
  window.__asked = [];
  Element.prototype.requestFullscreen = async function () { window.__asked.push('fill'); };
  if (window.ScreenOrientation) ScreenOrientation.prototype.lock = async function (how) { window.__asked.push('hold ' + how); };
  let hand = false;
  try { hand = sessionStorage.getItem('hand') === '1'; } catch (e) {}
  if (hand) {                        // make this Chrome look like a phone held in a hand: a touch screen and no mouse
    Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 });
    const real = window.matchMedia.bind(window);
    window.matchMedia = q => (q === '(pointer: coarse)' ? { matches: true } : real(q));
  }
  let mic = null, hum = 0.004;
  window.__light = 120;              // what the pretend camera sees: 0 is black, 255 is white
  navigator.mediaDevices.getUserMedia = async want => {
    if (want.audio) {
      const a = new AudioContext(), o = a.createOscillator(), g = a.createGain(), d = a.createMediaStreamDestination();
      o.frequency.value = 900; g.gain.value = hum; o.connect(g).connect(d); o.start();
      mic = { a, g };
      return d.stream;
    }
    const c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = 160; c.height = 120;
    setInterval(() => { x.fillStyle = `rgb(${window.__light},${window.__light},${window.__light})`; x.fillRect(0, 0, 160, 120); }, 100);
    return c.captureStream(10);
  };
  window.__noise = level => { hum = level; mic.g.gain.setValueAtTime(level, mic.a.currentTime); };
  window.__burst = (level, ms = 60) => { mic.g.gain.setValueAtTime(level, mic.a.currentTime); mic.g.gain.setValueAtTime(hum, mic.a.currentTime + ms / 1000); };
  // Movement: __pose says which way the phone is pulled at each moment, as its sensor would.
  window.__upright = t => [Math.sin(t / 300) * 0.15, 9.81, Math.cos(t / 410) * 0.15];
  window.__shake = t => [Math.sin(t / 1000 * 2 * Math.PI * 4) * 22, 9.81, 0];
  window.__pose = window.__upright;
  window.__feeding = true;
  const t0 = performance.now();
  let last = t0;
  setInterval(() => {
    const now = performance.now();
    if (window.dreamPhone && window.__feeding) window.dreamPhone.motion(...window.__pose(now - t0), Math.min(100, now - last));
    last = now;
  }, 16);
  // The same shake, but sent the way a real phone sends it: as devicemotion events.
  window.__realShake = async () => {
    window.__feeding = false;
    const s = performance.now();
    while (performance.now() - s < 900) {
      const [x, y, z] = window.__shake(performance.now() - s);
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x, y, z }, interval: 16 }));
      await new Promise(ok => setTimeout(ok, 16));
    }
    window.__feeding = true;
  };
}

const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
if (!chrome) { console.log('Could not find Chrome or Edge.'); process.exit(1); }
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), 'dream-phone-check-'));
const proc = spawn(chrome, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--headless=new', '--no-first-run',
  '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required', '--mute-audio', 'about:blank'], { stdio: 'ignore' });

let ws, failed = 0;
const check = (what, ok, detail) => {
  if (!ok) failed++;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + what + (ok || detail === undefined ? '' : '\n        got: ' + JSON.stringify(detail)));
};
try {
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    await sleep(250);
    try { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page'); } catch { /* Chrome is still starting */ }
  }
  if (!page) throw new Error('Chrome did not start.');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let next = 1;
  const waiting = new Map(), pageErrors = [];
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && waiting.has(msg.id)) {
      const { ok, no } = waiting.get(msg.id);
      waiting.delete(msg.id);
      msg.error ? no(new Error(msg.error.message)) : ok(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      pageErrors.push('console.error: ' + msg.params.args.map(a => a.value || a.description).join(' '));
    }
  };
  const send = (method, params = {}) => new Promise((ok, no) => {
    const id = next++;
    waiting.set(id, { ok, no });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const run = async (expression, userGesture = false) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const peek = async () => JSON.parse(await run('JSON.stringify(dreamPhone.peek())'));
  // Waits until something is true of the page (p is what dreamPhone.peek() gives). Notes what it said meanwhile.
  let said = [];
  const until = async (cond, ms) => {
    const end = Date.now() + ms;
    for (;;) {
      const p = await peek();
      if (said[said.length - 1] !== p.say) said.push(p.say);
      if (cond(p)) return p;
      if (Date.now() > end) return null;
      await sleep(100);
    }
  };
  const awake = () => until(p => p.mode === 'awake', 20000);
  const pose = (fn, ms) => run(`__pose = ${fn}`).then(() => sleep(ms)).then(() => run('__pose = __upright'));
  const mouse = (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  const load = async () => {
    await send('Page.navigate', { url });
    for (let i = 0; i < 80; i++) {
      await sleep(250);
      if (await run(`document.readyState === 'complete' && !!window.dreamPhone`).catch(() => false)) return;
    }
    throw new Error('The page did not load.');
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${pretendSenses})()` });
  await load();

  // ---- before it is woken
  await pose('__shake', 900);
  let p = await peek();
  check('before it is woken it feels nothing', p.mode === 'door' && p.mem.length === 0, p);

  // ---- waking
  await run(`document.getElementById('wake').click()`, true);
  p = await awake();
  check('"Wake it up" wakes it', !!p && /^It is awake!/.test(p.say) && p.sense.has && p.sense.hears, p);
  await sleep(2500);
  check('with senses that work, the stand-in buttons stay hidden', await run(`document.getElementById('acts').hidden`));
  check('on a computer it does not take over the whole screen', (await run('__asked.length')) === 0);

  // ---- a stroke, and a tap
  await mouse('mousePressed', 120, 380);
  for (let i = 1; i <= 12; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 120 + i * 14, y: 380, button: 'left' }); await sleep(30); }
  p = await until(q => q.mem.length === 1, 2000);
  check('a stroke across its face is a pet', !!p && p.mem[0] === 0 && p.face === 'happy', p);
  await mouse('mouseReleased', 290, 380);
  await awake();
  await mouse('mousePressed', 200, 400); await mouse('mouseReleased', 200, 400);
  await sleep(300);
  p = await peek();
  check('a tap is not a pet, and it says how to pet it', p.mem.length === 1 && p.say === 'To pet it, slide a finger across its face.', p);
  await run(`document.getElementById('say').textContent = ''`);
  await mouse('mousePressed', 200, 400);
  for (let i = 1; i <= 3; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200 + i * 10, y: 400, button: 'left' }); await sleep(30); }
  await mouse('mouseReleased', 230, 400);
  await sleep(300);
  p = await peek();
  check('a rub too short to be a pet is not ignored: it says how again', p.mem.length === 1 && p.say === 'To pet it, slide a finger across its face.', p);
  await run(`document.getElementById('menu').showModal(); document.getElementById('sensesBox').open = true`);
  await sleep(500);
  const senses = await run(`document.getElementById('senses').textContent`);
  check('"What it senses right now" says what the last finger did', /Last finger: slid 30\. A pet is more than 60\. Not a pet: the slide was too short\./.test(senses), senses);
  await run(`document.getElementById('menu').close()`);

  // ---- shaking
  await pose('t => [30, 9.81, 0]', 60);
  await sleep(700);
  p = await peek();
  check('one bump is not a shake', p.mem.length === 1, p.mem);
  await pose('__shake', 900);
  p = await until(q => q.mem.length === 2, 2000);
  check('a shake is felt', !!p && p.mem[1] === 1 && p.face === 'dizzy', p);
  await awake(); await sleep(600);

  // ---- hearing
  await run('__burst(0.5)');
  p = await until(q => q.mem[1] === 2, 1500);
  check('a sudden noise in a quiet room is a loud noise', !!p && p.face === 'startled', p && p.mem);
  await awake();
  await run('__noise(0.2)'); await sleep(3500);
  p = await peek();
  check('steady noise is not a loud noise', p.mem.join() === '1,2' && p.sense.usual > 0.15, { mem: p.mem, usual: p.sense.usual });
  await run('__burst(0.5)'); await sleep(900);
  p = await peek();
  check('in a noisy room the same noise is not loud any more', p.mem.join() === '1,2', p.mem);
  await run('__burst(0.95)');
  p = await until(q => q.mem.join() === '2,2', 1500);
  check('but a much louder one still is', !!p, (await peek()).mem);
  await run('__noise(0.004)');
  await awake(); await sleep(400);

  // ---- upside down
  await run('__pose = t => [0, -9.81, 0]');
  p = await until(q => q.mem.join() === '2,3', 2500);
  check('held upside down, it knows', !!p && p.face === 'upside', p && p.mem);
  await awake(); await sleep(1500);
  p = await peek();
  check('staying upside down counts once', p.mem.join() === '2,3', p.mem);
  await run('__pose = __upright');
  await sleep(600);

  // ---- upside down while it is busy with something else
  await pose('__shake', 900);
  await until(q => q.mem.join() === '3,1', 2000);
  await run('__pose = t => [0, -9.81, 0]');          // straight over, while it is still dizzy
  p = await until(q => q.mem.join() === '1,3', 4000);
  check('turned upside down while it is still busy, the flip counts as soon as it is free', !!p, (await peek()).mem);
  await awake();
  await run('__pose = __upright');
  await sleep(700);

  // ---- a hand gripping it while it is turned over: a thumb slides on the glass
  await mouse('mousePressed', 60, 500);
  await run(`(() => { const s = performance.now(); __pose = () => { const f = Math.min(1, (performance.now() - s) / 1000) * Math.PI; return [-9.81 * Math.sin(f), 9.81 * Math.cos(f), 0]; }; })()`);
  for (let i = 1; i <= 15; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 60 + i * 10, y: 500, button: 'left' }); await sleep(60); }
  p = await until(q => q.mem.join() === '3,3', 3000);
  check('a thumb sliding on the glass as it is turned over is not a pet, and the flip is felt', !!p, (await peek()).mem);
  await mouse('mouseReleased', 210, 500);
  await awake();
  check('letting go of the grip is not taken for a tap', !/pet it/.test((await peek()).say), (await peek()).say);
  await run('__pose = __upright');
  await sleep(700);

  // ---- flying
  await run('__pose = t => [0.3, 0.6, 0.2]'); await sleep(220);
  await run('__pose = t => [0, 30, 0]'); await sleep(50);
  await run('__pose = __upright');
  p = await until(q => q.mem.join() === '3,4', 1500);
  check('a moment with no pull at all is flying', !!p && p.face === 'whee', p && p.mem);
  await awake(); await sleep(500);
  p = await peek();
  check('the bump of landing is not taken for a shake', p.mem.join() === '3,4', p.mem);

  // ---- bedtime: on its face, it sleeps and dreams of flip + fly
  said = [];
  await run('__pose = t => [0, 0, -9.81]');
  p = await until(q => q.mode === 'night', 5000);
  check('laid on its face, it falls asleep', !!p && p.faceDown && p.dark, p);
  p = await until(q => q.had >= 0, 15000);
  check('flip + fly makes a dream of outer space', !!p && p.had === 19 && p.bubble && p.bubble.type === 'dream' && p.bubble.k === 19, p);
  check('its memories drift by first', said.includes('Its memories drift by…'), said);
  check('the count on the dream book goes up as soon as the dream comes, while it still sleeps', await run(`document.getElementById('bookN').textContent === '1 of 15' && document.querySelectorAll('.cell.on').length === 2`), await run(`document.getElementById('bookN').textContent`));
  check('the new dream is kept even if the page is closed', /"19"/.test(await run(`localStorage.getItem('dreamphone-found')`)));
  await sleep(7500);
  await run('__burst(0.95)');
  p = await until(q => q.bang, 1500);
  check('a loud noise in the night gets into the dream', !!p && p.say === 'A noise gets into the dream.', p && p.say);

  // ---- morning
  said = [];
  await run('__pose = __upright');
  p = await awake();
  check('picked up, it wakes and tells its dream', !!p && said.includes('“I dreamed about outer space.”') && p.last === 19 && p.mem.length === 0, said);
  check('it adds the big bang', said.includes('“…and a big bang!”'), said);
  check('it says the dream is new and counts it', said.includes('A new dream! 1 of 15.'), said);
  check('the dream book shows it', await run(`document.getElementById('bookN').textContent === '1 of 15' && document.querySelectorAll('.cell.on canvas').length === 2`));
  check('the moon button is a moon again', await run(`!document.getElementById('moonPic').hasAttribute('hidden') && document.getElementById('sunPic').hasAttribute('hidden')`));

  // ---- shaken awake in the dark
  await pose('__shake', 900);
  await until(q => q.mem.join() === '1', 2000); await awake(); await sleep(500);
  await run('__burst(0.95)');
  await until(q => q.mem.join() === '1,2', 1500); await awake();
  await run('__pose = t => [0, 0, -9.81]');
  p = await until(q => q.had >= 0, 20000);
  check('shake + loud makes a dream of a volcano', !!p && p.had === 7, p);
  said = [];
  await run('__pose = t => [Math.sin(t / 1000 * 2 * Math.PI * 4) * 22, 0, -9.81]'); await sleep(900);
  await run('__pose = t => [0, 0, -9.81]');
  p = await awake();
  check('a shake wakes it, and it tells the dream', !!p && said.includes('Shaken awake! It yawns…') && said.includes('“I dreamed about a volcano.”') && p.dark, said);
  p = await until(q => q.mode === 'night', 11000);
  check('still on its face, it drops off again', !!p, await peek());
  said = [];
  await run('__pose = __upright');
  p = await awake();
  check('with nothing to dream about, it says so', !!p && said.includes('It woke up. It had nothing to dream about.'), said);

  // ---- the camera as an eye for the dark
  await run(`(() => { const o = document.getElementById('eyeOpt'); o.checked = true; o.onchange(); })()`);
  p = await until(q => q.sense.light > 100, 4000);
  check('allowed to use the camera, it sees the light', !!p, (await peek()).sense);
  await run('__light = 4');
  p = await until(q => q.mode === 'night', 7000);
  check('when the camera sees dark, it falls asleep', !!p && p.camDark && !p.faceDown, p);
  await run('__light = 150');
  p = await until(q => q.mode !== 'night', 4000);
  check('when the light comes back, it wakes', !!p && !p.camDark, p);
  await awake();
  await run(`(() => { const o = document.getElementById('eyeOpt'); o.checked = false; o.onchange(); })()`);

  // ---- the moon button
  await run(`document.getElementById('moonBtn').click()`);
  p = await until(q => q.mode === 'night', 2000);
  check('the moon button puts it to sleep', !!p && p.lightsOff, p);
  await sleep(1000);
  await run(`document.getElementById('moonBtn').click()`);
  p = await awake();
  check('and wakes it', !!p && !p.dark, p);

  // ---- the same shake, arriving the way a real phone sends it
  await sleep(500);
  await run('__realShake()');
  p = await until(q => q.mem[q.mem.length - 1] === 1, 2000);
  if (!p) {                          // on a busy computer the pretend events can arrive too unevenly: one more go
    await awake(); await sleep(1500);
    await run('__realShake()');
    p = await until(q => q.mem[q.mem.length - 1] === 1, 2000);
  }
  check('movement sent as real devicemotion events is felt too', !!p, (await peek()).mem);

  // ---- the screen turns with the phone (auto-rotate) while a finger rests on it
  await awake(); await sleep(1700);
  const before = (await peek()).mem.join();
  await mouse('mousePressed', 100, 300);
  await send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
  await sleep(200);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 500, y: 200, button: 'left' });   // the same finger, on the turned picture
  await sleep(400);
  p = await peek();
  check('the jump of a resting finger when the screen turns is not a pet', p.mem.join() === before, p.mem);
  check('it says how to keep its face still', /^Its face turned with the screen\. To keep it still, choose “Fill the screen” in the menu\.$/.test(p.say), p.say);
  await mouse('mouseReleased', 500, 200);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: 'portraitPrimary', angle: 0 } });
  await sleep(300);

  // ---- strokes it used to miss
  const slide = async (x, y, steps = 10) => {          // a finger slides to the right; it stays down
    await mouse('mousePressed', x, y);
    for (let i = 1; i <= steps; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + i * 14, y, button: 'left' }); await sleep(20); }
  };
  const lift = (x, y, steps = 10) => mouse('mouseReleased', x + steps * 14, y);
  const tail = async () => (await peek()).mem.join();
  // While it is busy with something else: it is felt as soon as it is free.
  await awake(); await sleep(1700);
  await run('__pose = __shake');
  await until(q => q.mode === 'busy' && q.mem[q.mem.length - 1] === 1, 2500);
  await run('__pose = __upright');
  await sleep(250);
  await slide(120, 380);
  const during = (await peek()).mode;
  await lift(120, 380);
  p = await until(q => q.mem.join() === '1,0', 4000);
  check('a stroke while it is still dizzy from a shake counts as soon as it is free', !!p && during === 'busy', { mem: await tail(), during });
  // While it is waking: only a finger that is still stroking when it is ready.
  await awake(); await sleep(500);
  const toBed = async () => { await run(`document.getElementById('moonBtn').click()`); await until(q => q.mode === 'night', 2000); await sleep(600); await run(`document.getElementById('moonBtn').click()`); await until(q => q.mode === 'morning', 2000); };
  await toBed();
  await slide(120, 380); await lift(120, 380);
  await awake(); await sleep(400);
  check('a stroke that ends while it is still waking up is not kept for later', (await tail()) === '1,0', await tail());
  await pose('__shake', 900);
  await until(q => q.mem.join() === '0,1', 2000);
  await awake(); await sleep(500);
  await toBed();
  await mouse('mousePressed', 120, 380);
  for (let i = 1; i <= 150 && (await peek()).mode === 'morning'; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 120 + (i % 2) * 90, y: 380, button: 'left' }); await sleep(40); }
  p = await until(q => q.mem.join() === '1,0', 1500);
  check('a finger still stroking when it has woken up is a pet', !!p, await tail());
  await mouse('mouseReleased', 120, 380);
  // In a hand that wobbles as it is stroked.
  await awake(); await sleep(500);
  await run('__pose = t => [4 * Math.sin(t / 40), 9.81, 4 * Math.cos(t / 40)]');     // pushed about 4 all the time: the old rule refused above 2.5
  await sleep(700);
  const wobble = (await peek()).sense.push;
  await slide(120, 380);
  p = await until(q => q.mem.join() === '0,0', 2000);
  check('a stroke on a phone that wobbles in the hand is still a pet', !!p && wobble > 3 && wobble < 8, { mem: await tail(), wobble });
  await lift(120, 380);
  await run('__pose = __upright');
  // A finger that slides as it is laid on its face: felt for a moment, then taken back.
  await awake(); await sleep(500);
  await pose('__shake', 900);
  await until(q => q.mem.join() === '0,1', 2000);
  await awake(); await sleep(500);
  await run(`(() => { let saw = 0; window.__sawPet = false; __pose = t => {
    if (!saw && dreamPhone.peek().mem.join() === '1,0') { saw = performance.now(); window.__sawPet = true; }
    return saw && performance.now() - saw > 150 ? [0, 0, -9.81] : __upright(t); }; })()`);
  await slide(60, 500);
  await sleep(1100);
  p = await peek();
  check('a finger that slid as it was laid on its face is felt for a moment, then taken back', (await run('__sawPet')) && p.mem.join() === '0,1' && !/pet/.test(p.say), { mem: p.mem, say: p.say, sawPet: await run('__sawPet') });
  await lift(60, 500);
  await run('__pose = __upright');
  await awake(); await sleep(2000);
  // Two fingers: a thumb lands on the glass while another finger is stroking.
  const fingersAt = (type, pts) => send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([id, x, y]) => ({ id, x, y })) });
  await fingersAt('touchStart', [[1, 120, 380]]);
  await fingersAt('touchMove', [[1, 130, 380]]);
  await fingersAt('touchStart', [[1, 130, 380], [2, 30, 700]]);
  for (let i = 1; i <= 8; i++) { await fingersAt('touchMove', [[1, 130 + i * 14, 380], [2, 30, 700]]); await sleep(20); }
  p = await until(q => q.mem.join() === '1,0', 2000);
  check('a stroke is still a pet when a thumb lands on the glass as well', !!p, await tail());
  await fingersAt('touchEnd', []);
  // Several fingers in one stroke are one pet, not several.
  await awake(); await sleep(500);
  await pose('__shake', 900);
  await until(q => q.mem.join() === '0,1', 2000);
  await awake(); await sleep(500);
  await fingersAt('touchStart', [[1, 120, 380], [2, 120, 460]]);
  for (let i = 1; i <= 8; i++) { await fingersAt('touchMove', [[1, 120 + i * 14, 380], [2, 120 + i * 14, 460]]); await sleep(20); }
  await fingersAt('touchEnd', []);
  await until(q => q.mem.join() === '1,0', 2000);
  await awake(); await sleep(3200);
  check('two fingers stroking together are one pet, not two', (await tail()) === '1,0', await tail());
  // Held steady the wrong way up: once it has been still a while, a stroke is a stroke.
  await run('__pose = t => [0, -9.81, 0]');
  await until(q => q.mem.join() === '0,3', 3000);
  await awake(); await sleep(2800);
  await slide(120, 380);
  p = await until(q => q.mem.join() === '3,0', 2000);
  await sleep(1300);
  check('held steady upside down, it can still be stroked, and the pet is kept', !!p && (await tail()) === '3,0', await tail());
  await lift(120, 380);
  await run('__pose = __upright');
  await awake(); await sleep(1500);
  // While it tells its dream: a stroke cuts in, it need not wait for the end.
  await run(`document.getElementById('moonBtn').click()`);
  p = await until(q => q.had >= 0, 15000);
  const dreamt = p && p.had;
  await run(`document.getElementById('moonBtn').click()`);
  await until(q => /^“I dreamed about/.test(q.say), 5000);
  await sleep(1300);
  await slide(120, 380);
  p = await until(q => q.mem.join() === '0', 1000);
  check('a stroke while it is telling its dream is felt at once', dreamt === 3 && !!p && !!p.bubble && p.bubble.type === 'dream', { dreamt, now: await peek() });
  await lift(120, 380);
  await awake(); await sleep(500);
  check('and the dream it was telling is in the book all the same', (await run(`document.getElementById('bookN').textContent`)) === '3 of 15', await run(`document.getElementById('bookN').textContent`));

  // ---- every dream can be drawn
  const drawn = await run(`(() => {
    const bad = [], c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
    c.width = c.height = 120;
    for (const k of Object.keys(dreamPhone.NAMES)) for (const dt of [0, 1, 2.5, 60]) {
      try {
        x.clearRect(0, 0, 120, 120);
        dreamPhone.roundDream(x, 60, 60, 60, +k, dreamPhone.SCENES[k].still + dt);
        const d = x.getImageData(0, 0, 120, 120).data, colors = new Set();
        for (let i = 0; i < d.length; i += 16) colors.add((d[i] >> 3) + ',' + (d[i + 1] >> 3) + ',' + (d[i + 2] >> 3));
        if (colors.size < 30) bad.push(dreamPhone.NAMES[k] + ' has only ' + colors.size + ' colors');
      } catch (e) { bad.push(dreamPhone.NAMES[k] + ': ' + e.message); }
    }
    return { n: Object.keys(dreamPhone.NAMES).length, bad };
  })()`);
  check('all 15 dreams draw, at four moments each', drawn.n === 15 && drawn.bad.length === 0, drawn);

  // ---- a phone held in a hand: it fills the screen and asks it not to turn
  await run(`sessionStorage.setItem('hand', '1')`);
  await load();
  await run(`document.getElementById('wake').click()`, true);
  await awake();
  check('on a phone, waking it fills the screen and holds it upright', (await run('__asked.join()')) === 'fill,hold portrait-primary', await run('__asked.join()'));
  await mouse('mousePressed', 200, 400); await mouse('mouseReleased', 200, 400);
  await sleep(300);
  check('if that was undone, the next tap asks again', (await run('__asked.join()')) === 'fill,hold portrait-primary,fill,hold portrait-primary', await run('__asked.join()'));

  // ---- a computer with no motion sensor and no microphone
  await run(`sessionStorage.removeItem('hand'); sessionStorage.setItem('bare', '1')`);
  await load();

  // ---- the film at the door
  await run(`document.getElementById('filmBtn').click()`, true);
  await sleep(300);
  const film = await run(`(() => { const v = document.getElementById('filmVid'); return { open: document.getElementById('film').open, src: v.currentSrc || v.querySelector('source').src, track: v.querySelector('track').src, poster: v.poster }; })()`);
  check('the door offers a film, and pressing it opens the film', film.open && /\/phone\/demo\.mp4$/.test(film.src) && /demo\.vtt$/.test(film.track) && /demo-poster\.jpg$/.test(film.poster), film);
  check('the film, its captions and its still picture are in the folder', ['demo.mp4', 'demo.vtt', 'demo-poster.jpg'].every(f => existsSync(join(root, 'phone', f))));
  if (await run(`document.getElementById('filmVid').canPlayType('video/mp4; codecs="avc1.640028, mp4a.40.2"') !== ''`)) {
    const secs = await run(`new Promise(ok => { const v = document.getElementById('filmVid'), done = () => ok(v.duration || 0); if (v.readyState > 0) done(); else { v.addEventListener('loadedmetadata', done); v.addEventListener('error', done); v.load(); setTimeout(done, 8000); } })`);
    check('this browser can read the film, and it is about 30 seconds long', secs > 29 && secs < 32, secs);
  }
  await run(`document.querySelector('#film .shut').click()`);
  let shut;
  for (let i = 0; i < 20; i++) {
    await sleep(100);
    shut = await run(`({ open: document.getElementById('film').open, paused: document.getElementById('filmVid').paused })`);
    if (!shut.open && shut.paused) break;
  }
  check('closing the film stops it', !shut.open && shut.paused, shut);

  // ---- a newer copy of the page is published while this one is open
  const about = await run(`document.getElementById('about').hidden ? '' : document.getElementById('copyOf').textContent`);
  check('the menu says which copy of the page this is', /^This copy of the page is from .+\.$/.test(about), about);
  await run('window.__old = true');
  stamp = new Date(Date.now() - 1800e3);
  await run(`document.dispatchEvent(new Event('visibilitychange'))`);
  let fresh = false;
  for (let i = 0; i < 40 && !fresh; i++) { await sleep(250); fresh = await run(`!window.__old && document.readyState === 'complete' && !!window.dreamPhone`).catch(() => false); }
  await sleep(2500);
  check('at the door, a newer copy of the page loads itself, once', fresh && (await run(`!window.__old && dreamPhone.peek().mode === 'door' && document.getElementById('newer').hidden`)));
  const how = await run(`[...document.querySelectorAll('#gestures li')].map(li => li.textContent)`);
  check('how to play says what each of the five gestures is', how.length === 5 && /Slide a finger across its face/.test(how[0]) && /Shake it hard/.test(how[1]) && /Clap/.test(how[2]) && /top points at the floor/.test(how[3]) && /jump/.test(how[4]), how);
  await run(`document.getElementById('wake').click()`, true);
  await awake();
  p = await until(q => /buttons stand in/.test(q.say), 5000);
  check('with no sensors, the buttons appear and it says why', !!p && !(await run(`document.getElementById('acts').hidden`)), await peek());
  await run(`document.querySelector('#acts [data-k="4"]').click()`);
  p = await until(q => q.mem.join() === '4', 1500);
  check('the Jump button stands in for a jump', !!p, (await peek()).mem);
  check('the dreams found earlier are still in the book', await run(`document.getElementById('bookN').textContent`) === '3 of 15');
  await awake(); await sleep(600);
  await run('window.__old = true');
  stamp = new Date(Date.now() - 600e3);
  await run(`document.dispatchEvent(new Event('visibilitychange'))`);
  p = await until(q => /^A newer copy of this page is ready/.test(q.say), 4000);
  check('in the middle of play it does not reload: it says a newer copy is ready, and the menu offers it', !!p && p.mem.join() === '4' && (await run(`window.__old === true && !document.getElementById('newer').hidden`)), await peek());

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
console.log(failed ? `\n${failed} FAILED` : '\nAll passed (with pretend senses; a real phone still has to be tried by hand).');
process.exitCode = failed ? 1 : 0;
