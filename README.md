# Dream:bit

A micro:bit that falls asleep in the dark and dreams about its day.

**Try a pretend one in your browser: <https://toontalk.github.io/dream-bit/>**

## Put it on a micro:bit

You need a micro:bit V2 (the kind with a speaker and a gold logo you can touch). There are three ways. Each replaces whatever program is on the micro:bit.

- **From the web page**, in Chrome or Edge on a computer: plug in the micro:bit, press **Install on my micro:bit** on <https://toontalk.github.io/dream-bit/#put>, and pick the micro:bit in the box that appears. Use Chrome or Edge itself: a browser built into another app cannot show that box, and the page then says so.
- **In any browser:** download [dream-bit.hex](dream-bit.hex) and drag it onto the drive called MICROBIT.
- **With the Python editor,** if you want to read or change the program first: download [main.py](main.py), go to [python.microbit.org](https://python.microbit.org), choose **Open** and pick that file (replace the main code if it asks), then choose **Send to micro:bit**.

## How to play

While it is awake (a smiling face), five things can happen to it. It shows that it felt each one:

| What you do | It feels | It shows |
|---|---|---|
| Touch the gold logo | pet | a heart |
| Shake it | shake | a dizzy face |
| Clap or shout near it | loud | a surprised face |
| Hold it upside down (logo at the bottom) for a moment | flip | an upside-down smile |
| Toss it gently and catch it | fly | an arrow up |

It remembers only **the last two** things. Do the same thing twice for a memory of just that.

Now put it to sleep: cover the lights with your hand, lay it on its face, or turn off the room light. After a few seconds the two memories drift by and melt into one dream, with its own little tune, and it says the dream in its sleep. Peek between your fingers to watch.

Give it light again and it yawns and tells you what it dreamed. A new dream lights a new square on the dream map.

There are 15 dreams. Why does pet + fly make a butterfly? Can you guess what loud + flip makes before you try it?

## Buttons

- **A** — tell me the dream again
- **B** — show the dream map. Rows and columns go pet, shake, loud, flip, fly from the top left. A bright square is a dream it has had; the square where a row and a column cross is the dream those two memories make.
- **Hold A and B for two seconds** — forget every dream and start again

## Things to try

- Shake it awake in a dark room. It stays up for eight seconds, then dozes off again.
- Clap while it is dreaming. The noise gets into the dream.
- Wake it before the dream has started. It keeps its memories for the next sleep.
- Leave it asleep for a while. Old dreams drift by, dimly and silently.

Dreams are saved on the micro:bit, so they survive unplugging.

## Files

- `main.py` — the whole program (MicroPython, micro:bit V2 only)
- `dream-bit.hex` — MicroPython with `main.py` inside it, ready to install
- `index.html` — the web page, with a pretend micro:bit to try and the Install button
- `tools/build-hex.mjs` — builds `dream-bit.hex`
- `vendor/` — other people's work that the page and the build use (see below)
- `mb.ps1` — for Windows: copies the program to the micro:bit over the USB cable and talks to it; nothing to install
- `tests/install-check.mjs` — checks the Install button with a pretend micro:bit
- `phone/` — Dream:phone, the same idea for a phone (see below)
- `tests/phone-check.mjs` — checks Dream:phone with pretend senses
- `tools/make-demo-video.mjs`, `tools/demo-stage.html` — make the 30-second film of Dream:phone
- `tests/probe.py`, `tests/probe2.py` — the small probes used while building it

## After changing main.py

Build the hex again, so the web page and the download carry the new program:

```powershell
cd tools
npm install
node build-hex.mjs
```

The page has its own copy of the table of dreams (in `index.html`), and Dream:phone has the names and its own drawings (in `phone/index.html`), so change a dream in all three places.

## After changing the Install button

```powershell
node tests/install-check.mjs
```

This presses the button in a Chrome nobody sees, with a pretend micro:bit on the other end. It checks what the page sends and what it says when things go wrong. It cannot reach a real micro:bit, because only a person can answer Chrome's box for picking one, so try a real install by hand as well.

## Dream:phone

The same idea for a phone: <https://toontalk.github.io/dream-bit/phone/>. Open it on the phone itself.
The whole screen is its face.

- **Pet**: slide a finger across its face, at least a finger's width (a tap is not a pet).
  **Shake**: shake it hard a few times. **Loud**: clap or shout. **Flip**: hold it with its top
  pointing at the floor for a second. **Fly**: hold it tight and jump. Never throw a phone.
  "How to play" in the menu says the same.
- **Sleep**: lay it on its face, or press the moon. It can also sleep when the room goes dark,
  if you let it use the camera to see.
- **Wake**: pick it up. It tells you its dream and shows it.
- A phone turns its picture as you turn the phone, so its face would never be upside down. So on
  a phone the page fills the screen and asks it to stay still ("Fill the screen" in the menu).
  A browser that will not do that (an iPhone's) needs auto-rotate switched off.
- The 15 dreams are the same as the micro:bit's, drawn in color and moving. The dream book
  keeps them, and a dream can be shared as a picture.
- A page left open keeps running the old copy. The menu says which copy is running. The page
  looks for a newer one when it opens and when it comes back into view: at the door it loads
  it, and in the middle of play it says so and the menu offers it.

It uses the phone's motion sensor, touch screen, microphone, speaker and voice, and where the
phone has them its buzzer and (if allowed) its camera. Nothing it hears or sees is kept or sent
anywhere. It can be added to the home screen and then opens with no internet.
On a computer, buttons stand in for the senses it lacks.

`phone/index.html` is the whole app. `phone/sw.js` lets it open offline, and
`phone/manifest.webmanifest` and the icons are for the home screen (`phone/icon.svg` is the
drawing the icon pictures were made from).

After changing it:

```powershell
node tests/phone-check.mjs
```

That strokes, shakes, claps at, turns over, drops, beds and wakes it with pretend senses, in a
Chrome nobody sees. It cannot tell whether a real hand, clap or jump is felt on a real phone:
try those by hand. The menu's "What it senses right now" shows the numbers it is going by.

### The 30-second film

The door of Dream:phone and the main page show a short film: `phone/demo.mp4`, with captions
(`phone/demo.vtt`) and a still picture (`phone/demo-poster.jpg`). To make it again:

```powershell
node tools/make-demo-video.mjs
```

That films the real app, in real time, inside a drawn phone (`tools/demo-stage.html`) in a Chrome
nobody sees. The senses are pretend, as in the check: the stage moves the drawn phone and tells
the app's motion sensor the same thing. The purr, the tones and the dream music are the app's own
sounds. The two voices are OpenAI's (a narrator, and one line standing in for the phone's own
voice), so it needs `OPENAI_API_KEY` for any line it has not made before. It also needs ffmpeg,
on the PATH or with its path in `FFMPEG`. The words and their times are at the top of the script.

## Loading and watching it from PowerShell

`mb.ps1` works when the micro:bit already runs MicroPython (if it does not, use the three steps above once). It expects the micro:bit on `COM3`; add `-Port COM5`, say, if yours is elsewhere.

To load the program:

```powershell
.\mb.ps1 -Put main.py -Reset
```

To watch what it is thinking:

```powershell
.\mb.ps1 -Listen 60000
```

While it listens, the computer can pretend things happened. Add, for example, `-Send "p@1000,y@4000,d@8000,w@30000"`: `p s l f y` are pet, shake, loud, flip, fly; `d` pretends dark, `w` pretends light, `r` goes back to the real sensors, `?` prints what it remembers.

## How it was made

Ken Kahn plugged a micro:bit into his computer and asked Claude, an AI made by Anthropic, whether it could program it without his help, and to come up with an app that is unusual and that others haven't done. Claude wrote the program, loaded it over the serial port with `mb.ps1`, and tested it by sending pretend events down the cable, since it has no hands. The real shaking, flipping and sleeping were then tried by hand.

Two quick web searches found micro:bit pets that sleep, but none that dream. That is a quick look, not proof.

## License

[MIT](LICENSE)

Other people's work in here, each under the MIT license:

- **MicroPython for the micro:bit V2**, version 2.1.2, from [microbit-foundation/micropython-microbit-v2](https://github.com/microbit-foundation/micropython-microbit-v2). It is `vendor/micropython-microbit-v2.1.2.hex` and is inside `dream-bit.hex`. Its license is in `vendor/MICROPYTHON-LICENSE.txt`; the parts it is built from have their own licenses, listed in that project.
- **DAPjs**, version 2.3.0, from [ARMmbed/dapjs](https://github.com/ARMmbed/dapjs). It is `vendor/dapjs/dap.umd.js`, and the Install button uses it to talk to the micro:bit over USB. Its license is beside it.
- **microbit-fs**, from [microbit-foundation/microbit-fs](https://github.com/microbit-foundation/microbit-fs), is used only by `tools/build-hex.mjs` and is fetched by `npm install`.
