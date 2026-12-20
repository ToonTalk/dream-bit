// Makes the 30-second film of Dream:phone that its door and the main page show:
// phone/demo.mp4, its captions phone/demo.vtt and its still picture phone/demo-poster.jpg.
//
//   node tools/make-demo-video.mjs film    films the real app on a stage, in a Chrome nobody sees
//   node tools/make-demo-video.mjs voice   makes the narration with OpenAI (needs OPENAI_API_KEY)
//   node tools/make-demo-video.mjs mix     puts the picture, the app's own sounds and the narration together
//   node tools/make-demo-video.mjs         all three, in that order
//
// The picture is the real app (phone/index.html) inside a drawn phone (tools/demo-stage.html), in real
// time. Its senses are pretend, as in tests/phone-check.mjs: the stage moves the drawn phone and tells
// the app's motion sensor the same thing. The app's own sounds are recorded from the app. The voices
// are OpenAI's: a narrator, and one line for the phone itself, standing in for the phone's own voice,
// which a Chrome nobody sees cannot record.
//
// Needs Node 22 or later, Chrome or Edge, and ffmpeg (on the PATH, or its path in FFMPEG).
// Working files go in DEMO_WORK, or a folder in the system's temporary folder.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = normalize(join(dirname(fileURLToPath(import.meta.url)), '..'));
const work = process.env.DEMO_WORK || join(tmpdir(), 'dream-phone-demo');
const ffmpeg = process.env.FFMPEG || 'ffmpeg';
const out = join(root, 'phone', 'demo.mp4');
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
mkdirSync(join(work, 'voice'), { recursive: true });

// ---- the story: when each thing is done to the phone (seconds from the start of the film)
const PLAN = { wake: 0.35, pet: 2.3, petFor: 1.35, shake: 4.2, jump: 6.6, down: 8.45, up: 21.0, end: 27.75, stop: 30.6 };
const LENGTH = 30.5;

// ---- the words. `at` is when each line starts; `on` ties a line to something the app did in the film
// (the start of a line in the film's log), `plus` seconds after it. `who` picks the voice.
// `show` is how a line is written in the captions, where that differs from how it is said.
const VOICES = {
  narrator: { voice: 'fable', instructions: 'A warm, friendly storyteller narrating a short video about a gentle toy for children. Natural and clear, with a little wonder. A lively, natural pace with no long pauses: this is a short demo. No exaggeration.' },
  phone: { voice: 'coral', instructions: 'You are a tiny, sweet toy creature that has just woken up and is delighted to tell its dream. A small, high, childlike voice. Bright and happy, a little sleepy at the very start.' },
};
const LINES = [
  { id: 'n1', at: 0.15, who: 'narrator', text: 'This is Dream phone.', show: 'This is Dream:phone.' },
  { id: 'n2', at: 1.95, who: 'narrator', text: 'Stroke it and it purrs.' },
  { id: 'n3', at: 3.95, who: 'narrator', text: 'Shake it and it gets dizzy.' },
  { id: 'n4', at: 6.5, who: 'narrator', text: 'Jump and it flies.' },
  { id: 'n5', at: 8.3, who: 'narrator', text: 'Now lay it on its face.' },
  { id: 'n6', at: 11.3, on: 'mode: night', plus: 0.05, who: 'narrator', text: 'It falls asleep…' },
  { id: 'n7', at: 14.4, on: 'bubble: dream', plus: -3.55, who: 'narrator', text: '…and its last two memories melt into a dream.' },
  { id: 'n8', at: 18.5, on: 'bubble: dream', plus: 0.55, who: 'narrator', text: 'A shake and a flight make a rocket.' },
  { id: 'n9', at: 20.95, who: 'narrator', text: 'Pick it up and it tells you.' },
  { id: 'p1', at: 23.35, on: 'say: “I dreamed', plus: 0.05, who: 'phone', text: 'I dreamed about a rocket!', show: '“I dreamed about a rocket!”' },
  { id: 'n10', at: 25.3, who: 'narrator', text: 'Fifteen dreams to find.' },
  { id: 'n11', at: 27.7, who: 'narrator', text: 'Try it on your own phone.' },
];

const run = (args, opts = {}) => {
  const r = spawnSync(ffmpeg, args, { encoding: 'utf8', maxBuffer: 1 << 26, ...opts });
  if (r.error) { console.log('Could not run ffmpeg (' + ffmpeg + '): ' + r.error.message); process.exit(1); }
  return r;
};
const seconds = file => {                     // how long a sound file lasts
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(run(['-hide_banner', '-i', file]).stderr);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0;
};
const voiceFile = l => join(work, 'voice', l.id + '-' + createHash('sha1').update(JSON.stringify([l.text, VOICES[l.who]])).digest('hex').slice(0, 10) + '.wav');

function setTimes() {                         // tie the lines that have `on` to what happened in the film
  const file = join(work, 'film.json');
  if (!existsSync(file)) return;
  const log = JSON.parse(readFileSync(file, 'utf8')).log;
  for (const l of LINES) if (l.on) { const hit = log.find(([, what]) => what.startsWith(l.on)); if (hit) l.at = +(hit[0] + (l.plus || 0)).toFixed(2); }
}
const trimmed = l => voiceFile(l).replace(/\.wav$/, '.cut.wav');
const CUT = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.03';

// =============================================================== film
// This runs inside the phone on the stage, before the app's own script: its pretend senses,
// and a tap on its loudspeaker so that the sounds it makes are recorded.
function filmSenses() {
  if (window.top === window) return;            // only the phone, not the stage around it
  navigator.mediaDevices.getUserMedia = async want => {
    if (!want.audio) throw new DOMException('no camera on the stage', 'NotFoundError');
    const a = new AudioContext(), o = a.createOscillator(), g = a.createGain(), d = a.createMediaStreamDestination();
    o.frequency.value = 900; g.gain.value = 0.004; o.connect(g).connect(d); o.start();   // a quiet room
    return d.stream;
  };
  window.__upright = t => [Math.sin(t / 300) * 0.15, 9.81, Math.cos(t / 410) * 0.15];
  window.__pose = window.__upright;
  const t0 = performance.now();
  let last = t0;
  setInterval(() => {
    const now = performance.now();
    if (window.dreamPhone) window.dreamPhone.motion(...window.__pose(now - t0), Math.min(100, now - last));
    last = now;
  }, 16);
  const taps = new WeakMap(), connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode) {
      let tap = taps.get(this.context);
      if (!tap) {
        tap = this.context.createMediaStreamDestination();
        taps.set(this.context, tap);
        const rec = new MediaRecorder(tap.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 192000 }), parts = [];
        rec.ondataavailable = e => parts.push(e.data);
        rec.onstart = () => { window.__recStart = Date.now(); };
        rec.start(200);
        window.__recStop = () => new Promise(ok => {
          rec.onstop = async () => {
            const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
            let s = '';
            for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            ok(btoa(s));
          };
          rec.stop();
        });
      }
      connect.call(this, tap, ...rest);
    }
    return connect.call(this, to, ...rest);
  };
}

async function film() {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
  const server = createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html');
    const path = normalize(join(root, name));
    if (!path.startsWith(root) || !existsSync(path) || !statSync(path).isFile()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream' });
    res.end(readFileSync(path));
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${server.address().port}/tools/demo-stage.html`;

  const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
  if (!chrome) { console.log('Could not find Chrome or Edge.'); process.exit(1); }
  const port = 9300 + Math.floor(Math.random() * 500), profile = mkdtempSync(join(tmpdir(), 'dream-phone-film-'));
  const proc = spawn(chrome, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--headless=new', '--no-first-run', '--no-default-browser-check',
    '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--hide-scrollbars', '--window-size=1280,720',
    '--disable-gpu',                             // with the graphics card, Chrome stops drawing for a quarter of a second whenever the scene changes shape
    'about:blank'], { stdio: 'ignore' });
  const frames = join(work, 'frames');
  rmSync(frames, { recursive: true, force: true }); mkdirSync(frames, { recursive: true });
  let ws;
  try {
    let page;
    for (let i = 0; i < 60 && !page; i++) { await sleep(250); try { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page'); } catch {} }
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    let next = 1;
    const waiting = new Map(), shots = [], writes = [], errors = [];
    const send = (method, params = {}) => new Promise(ok => { const id = next++; waiting.set(id, ok); ws.send(JSON.stringify({ id, method, params })); });
    ws.onmessage = m => {
      const msg = JSON.parse(m.data);
      if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
      else if (msg.method === 'Page.screencastFrame') {
        send('Page.screencastFrameAck', { sessionId: msg.params.sessionId });
        const i = shots.length;
        shots.push({ i, ts: msg.params.metadata.timestamp });
        writes.push(writeFile(join(frames, 'f' + String(i).padStart(5, '0') + '.jpg'), Buffer.from(msg.params.data, 'base64')));
      } else if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    };
    const evaluate = async expression => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result?.result?.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1.5, mobile: false });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${filmSenses})()` });
    await send('Page.navigate', { url });
    for (let i = 0; i < 100 && !(await evaluate('window.READY === true')); i++) await sleep(100);
    await sleep(1500);                           // let the sleeping face at the door settle
    await send('Page.startScreencast', { format: 'jpeg', quality: 93, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
    await sleep(400);
    console.log('Filming ' + PLAN.stop + ' seconds…');
    const done = await evaluate(`run(${JSON.stringify(PLAN)})`);
    await sleep(300);
    await send('Page.stopScreencast');
    const recStart = await evaluate(`document.getElementById('screen').contentWindow.__recStart || 0`);
    const sound = await evaluate(`document.getElementById('screen').contentWindow.__recStop ? document.getElementById('screen').contentWindow.__recStop() : ''`);
    await Promise.all(writes);
    if (sound) writeFileSync(join(work, 'app.webm'), Buffer.from(sound, 'base64'));
    writeFileSync(join(work, 'film.json'), JSON.stringify({ wall: done.wall, recStart, shots, log: done.log, plan: PLAN }));
    const t0 = done.wall / 1000, inFilm = shots.filter(s => s.ts >= t0 && s.ts <= t0 + PLAN.stop);
    let gap = 0;
    for (let i = 1; i < inFilm.length; i++) gap = Math.max(gap, inFilm[i].ts - inFilm[i - 1].ts);
    console.log(`${inFilm.length} pictures in ${PLAN.stop} s (${(inFilm.length / PLAN.stop).toFixed(1)} a second; longest wait between two ${(gap * 1000).toFixed(0)} ms).`);
    console.log(sound ? `The app's sounds: ${(Buffer.from(sound, 'base64').length / 1024).toFixed(0)} KB, starting ${((recStart - done.wall) / 1000).toFixed(2)} s into the film.` : 'No sound came from the app.');
    const stalls = done.log.filter(([t, what]) => what.startsWith('stall') && t > 1);
    console.log(stalls.length ? 'The page stopped drawing ' + stalls.length + ' times after the first second. Film it again for a smoother take.' : 'No stalls after the first second.');
    console.log('What happened, in seconds from the start:');
    for (const [t, what] of done.log) console.log('  ' + t.toFixed(2).padStart(6) + '  ' + what);
    if (errors.length) console.log('Errors on the page:\n' + errors.join('\n'));
  } finally {
    try { ws.close(); } catch {}
    proc.kill(); server.close();
    await sleep(700);
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch {}
  }
}

// =============================================================== voice
async function voice() {
  const key = process.env.OPENAI_API_KEY;
  for (const l of LINES) {
    const file = voiceFile(l);
    if (!existsSync(file)) {
      if (!key) { console.log('Set OPENAI_API_KEY to make the narration.'); process.exit(1); }
      const r = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-4o-mini-tts', input: l.text, response_format: 'wav', ...VOICES[l.who] }),
      });
      if (!r.ok) { console.log(`OpenAI said no to "${l.text}": HTTP ${r.status} ${(await r.text()).slice(0, 300)}`); process.exit(1); }
      writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    }
    if (!existsSync(trimmed(l))) run(['-hide_banner', '-y', '-i', file, '-af', `${CUT},areverse,${CUT},areverse`, trimmed(l)]);   // cut the silence off both ends
  }
  timetable();
}
function timetable() {
  setTimes();
  console.log('The words (start, length, end, then the quiet before the next line):');
  let bad = false;
  LINES.forEach((l, i) => {
    const file = trimmed(l);
    if (!existsSync(file)) { console.log('  ' + l.id.padEnd(3) + '  not made yet'); bad = true; return; }
    const len = seconds(file), end = l.at + len, gap = i + 1 < LINES.length ? LINES[i + 1].at - end : LENGTH - end;
    if (gap < 0.1) bad = true;
    console.log(`  ${l.id.padEnd(3)}  ${l.at.toFixed(2).padStart(5)}  ${len.toFixed(2)}  ${end.toFixed(2).padStart(5)}  ${gap.toFixed(2).padStart(5)}${gap < 0.1 ? '  <-- too close' : ''}  ${l.text}`);
  });
  return !bad;
}

// =============================================================== mix
function mix() {
  const f = JSON.parse(readFileSync(join(work, 'film.json'), 'utf8')), t0 = f.wall / 1000;
  // The pictures arrived when Chrome had them, not evenly. Say how long each one stays up.
  const shots = f.shots.filter(s => existsSync(join(work, 'frames', 'f' + String(s.i).padStart(5, '0') + '.jpg')));
  let first = 0;
  while (first + 1 < shots.length && shots[first + 1].ts <= t0) first++;
  const list = [];
  for (let i = first; i < shots.length && shots[i].ts < t0 + LENGTH; i++) {
    const from = Math.max(t0, shots[i].ts), to = Math.min(t0 + LENGTH, i + 1 < shots.length ? shots[i + 1].ts : t0 + LENGTH);
    list.push(`file 'frames/f${String(shots[i].i).padStart(5, '0')}.jpg'\nduration ${(to - from).toFixed(5)}`);
  }
  list.push(list[list.length - 1].split('\n')[0]);
  writeFileSync(join(work, 'frames.txt'), list.join('\n') + '\n');

  const args = ['-hide_banner', '-y', '-f', 'concat', '-safe', '0', '-i', 'frames.txt'], sounds = [];
  const add = (file, at, gain) => {
    args.push('-i', file);
    const n = sounds.length + 1, ms = Math.round(at * 1000);
    // async=1: the recording of the app has no sound stored where the app was silent; this puts the silences back
    sounds.push(`[${n}:a]aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,${ms >= 0 ? `adelay=${ms}:all=1` : `atrim=start=${(-at).toFixed(3)},asetpts=PTS-STARTPTS`},volume=${gain}[a${n}]`);
  };
  if (existsSync(join(work, 'app.webm')) && f.recStart) add('app.webm', (f.recStart - f.wall) / 1000, 0.8);
  for (const l of LINES) add(trimmed(l), l.at, l.who === 'phone' ? 2.6 : 1.25);
  const picture = `[0:v]fps=30,scale=1920:1080:flags=lanczos:in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p,` +
    `fade=t=in:st=0:d=0.3,fade=t=out:st=${LENGTH - 0.5}:d=0.5[v]`;
  const sound = sounds.join(';') + ';' + sounds.map((_, i) => `[a${i + 1}]`).join('') +
    `amix=inputs=${sounds.length}:normalize=0:duration=longest,volume=4.3dB,alimiter=limit=0.89,afade=t=out:st=${LENGTH - 0.7}:d=0.7,apad[a]`;
  args.push('-filter_complex', picture + ';' + sound, '-map', '[v]', '-map', '[a]', '-t', String(LENGTH),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', out);
  const r = run(args, { cwd: work });
  if (r.status !== 0) { console.log(r.stderr.slice(-1500)); process.exit(1); }
  console.log(`Wrote ${out} (${(statSync(out).size / 1e6).toFixed(1)} MB, ${seconds(out).toFixed(2)} s, from ${list.length - 1} pictures).`);

  // The captions: the same words at the same times, for anyone who cannot hear them.
  const clock = t => { const ms = Math.round(t * 1000); return `00:${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`; };
  const cues = LINES.map((l, i) => {
    const end = Math.min(l.at + seconds(trimmed(l)) + 0.3, i + 1 < LINES.length ? LINES[i + 1].at - 0.02 : LENGTH);
    return `${clock(l.at)} --> ${clock(end)}\n${l.show || l.text}`;
  });
  writeFileSync(join(root, 'phone', 'demo.vtt'), 'WEBVTT\n\n' + cues.join('\n\n') + '\n');
  // The still picture shown before the film is played: the phone telling its dream.
  const still = run(['-hide_banner', '-y', '-ss', '24.3', '-i', out, '-frames:v', '1', '-vf', 'scale=1280:-1', '-q:v', '3', '-update', '1', join(root, 'phone', 'demo-poster.jpg')]);
  if (still.status !== 0) console.log(still.stderr.slice(-600));
  console.log('Wrote the captions (phone/demo.vtt) and the still picture (phone/demo-poster.jpg).');
}

const what = process.argv[2] || 'all';
if (what === 'film' || what === 'all') await film();
if (what === 'voice' || what === 'all') await voice();
if (what === 'times') timetable();
if (what === 'mix' || what === 'all') { if (!timetable()) console.log('(Some lines are too close together. Mixing anyway.)'); mix(); }
