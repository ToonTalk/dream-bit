# Dream:bit - a micro:bit that falls asleep in the dark and dreams about its day.
#
# Awake, it remembers the last two things that happened to it:
#   pet (touch the logo), shake, loud (clap), flip (hold it upside down), fly (toss it).
# Cover it, or lay it on its face, and it sleeps. The two memories melt into one
# dream: pet + fly = a butterfly, loud + flip = a bat... There are 15 dreams to find.
# In the morning it tells you its dream.
#   A = tell me again.   B = the dream map.   Hold A and B = forget every dream.
from microbit import *
import audio, music, speech
from random import randint, choice

PET, SHAKE, LOUD, FLIP, FLY = range(5)
KINDS = ("pet", "shake", "loud", "flip", "fly")
# What it shows, the sound it makes and the note it remembers for each kind.
ICONS = (Image.HEART, Image.CONFUSED, Image.SURPRISED,
         Image("09990:90009:00000:09090:00000"), Image.ARROW_N)
SOUNDS = (Sound.GIGGLE, Sound.SPRING, None, Sound.SLIDE, Sound.SOARING)
NOTES = (262, 294, 330, 392, 440)

FACE = Image.HAPPY
BLINK = Image("00000:00000:00000:90009:09990")
DROWSY = Image("00000:99099:00000:90009:09990")
ASLEEP = Image.ASLEEP

# Two memories make one dream. The key is 5 * one kind + the other (smaller first).
# Each dream has a name and two pictures.
DREAMS = {
    0: ("a kitten", "90009:99999:90909:99999:09990", "90009:99999:99999:99999:09990"),
    1: ("dancing", "00900:99999:00900:09090:90009", "90909:09990:00900:09090:09090"),
    2: ("a song", "00900:00990:00909:99900:99900", "09999:09009:09009:99099:99099"),
    3: ("the moon", "09900:00990:00990:00990:09900", "09900:70990:00990:00990:09900"),
    4: ("a butterfly", "99099:99999:00900:99999:99099", "09090:09990:00900:09990:09090"),
    6: ("an earthquake", "00900:09990:99999:09990:09090", "00090:00999:09999:00999:00909"),
    7: ("a volcano", "00000:00000:00900:09990:99999", "90909:09090:00900:09990:99999"),
    8: ("a snow globe", "09990:90509:95009:90059:99999", "09990:95009:90059:90509:99999"),
    9: ("a rocket", "00900:09990:09990:99999:00700", "00900:09990:09990:99999:07070"),
    12: ("a thunderstorm", "05550:55555:00000:00000:00000", "09990:99999:00900:00090:00900"),
    13: ("a bat", "09090:99999:99999:90909:00000", "09090:09990:99999:09090:00000"),
    14: ("fireworks", "00000:00900:09990:00900:00000", "90909:00500:95059:00500:90909"),
    18: ("pancakes", "00000:00000:00000:09990:55555", "09990:00000:00000:00000:55555"),
    19: ("outer space", "00007:09990:09990:09990:70000", "50007:09990:09990:09990:70005"),
    24: ("a bird", "90009:09090:00900:00000:00000", "00000:00900:09090:90009:00000"),
}

mem = []        # the last two things that happened today
found = set()   # every dream it has ever had (kept in the file 'dreams')
last = -1       # the dream it can tell you about
had = -1        # the dream it is having tonight
new = False     # is tonight's dream one it never had before?
bang = False    # did a noise get into the dream?
fake = None     # test keys can pretend it is dark (True) or light (False)
key = ''        # the last test key typed on the computer
amb = 0         # how bright the room usually is
grace = 0       # woken in the dark, it stays up until this time
deaf = 0        # it hears its own voice, so it ignores its ears until this time
cut = 0         # when to stop the sound that is playing
jolt = 0        # when it was last bumped (bumps sound loud, but are not claps)
noise = 0       # how noisy the room usually is
ears = 128      # how loud a sound must be to count as loud
touch = False   # was the logo touched a moment ago?
upside = 0      # how long it has been upside down
lit = 0         # how long it has been light while it sleeps


def load():
    try:
        with open('dreams') as f:
            for w in f.read().split():
                found.add(int(w))
    except OSError:
        pass


def save():
    with open('dreams', 'w') as f:
        f.write(' '.join([str(k) for k in found]))


def play(sound, ms):
    # Start a sound and carry on. sense() stops it after ms.
    global cut
    audio.play(sound, wait=False)
    cut = running_time() + ms


def say(text, speed=78, pitch=64):
    global deaf
    audio.stop()
    speech.say(text, speed=speed, pitch=pitch)
    deaf = running_time() + 500


def listen(level):
    # Only a sound louder than this counts as loud. (It must also drop
    # 40 below before the next loud sound can count.)
    global ears
    ears = level
    microphone.set_threshold(SoundEvent.LOUD, level)
    microphone.set_threshold(SoundEvent.QUIET, level - 40)


def dark(asleep=False):
    # Is it dark, or lying on its face? A sleeper needs more light to stir.
    global amb
    if fake is not None:
        return fake
    if accelerometer.current_gesture() == 'face down':
        return True
    lv = display.read_light_level()
    lim = max(2, amb // 5)
    if asleep:
        lim = max(3, lim * 1.5)
    elif lv > lim:
        amb += (lv - amb) * 0.02        # slowly learn how bright the room is
    return lv <= lim


def sleepy():
    return running_time() > grace and dark()


def sense(keys=True):
    # What is happening right now? Gives a kind of memory, or -1 for nothing.
    global deaf, cut, jolt, touch, upside, key, fake, noise
    t = running_time()
    if cut and t > cut:
        audio.stop()
        cut = 0
    if audio.is_playing():
        deaf = t + 500
    if t > deaf:                        # in a noisy room (music, a class),
        noise += (microphone.sound_level() - noise) * 0.02
        want = min(230, max(128, int(noise) + 70))
        if abs(want - ears) > 8:        # only a much louder sound counts
            listen(want)
    key = ''
    if keys and uart.any():             # test keys from a computer on the USB cable
        key = chr(uart.read(1)[0])
        if key == 'd':
            fake = True
        elif key == 'w':
            fake = False
        elif key == 'r':
            fake = None
        elif key == '?':
            print("memories", [KINDS[k] for k in mem], "found", sorted(found),
                  "light", display.read_light_level(), "room", int(amb),
                  "sound", microphone.sound_level(), "noise", int(noise),
                  "loud is", ears, "gesture", accelerometer.current_gesture())
    if abs(accelerometer.get_strength() - 1024) > 300:
        jolt = t
    moves = accelerometer.get_gestures()
    heard = microphone.was_event(SoundEvent.LOUD)
    upside = upside + 1 if accelerometer.current_gesture() == 'down' else 0
    now = pin_logo.is_touched()
    k = -1
    if key and key in "pslfy":
        k = "pslfy".find(key)
    elif 'freefall' in moves:
        k = FLY
    elif 'shake' in moves:
        k = SHAKE
    elif upside == 6:
        k = FLIP
    elif now and not touch:
        k = PET
    elif heard and t > deaf and t - jolt > 400:
        k = LOUD
    touch = now
    return k


def rest(ms):
    # Wait, but keep an eye on the sound that is playing.
    end = running_time() + ms
    while running_time() < end:
        sense(False)
        sleep(40)


def calm():
    # Wait until the shaking, touching or tipping is over, so one shake counts once.
    end = running_time() + 5000
    n = 0
    while n < 8 and running_time() < end:
        sense(False)
        busy = touch or running_time() - jolt < 300 or \
            accelerometer.current_gesture() in ('shake', 'down', 'freefall')
        n = 0 if busy else n + 1
        sleep(40)


def feel(k):
    # Something happened! Show it, and remember it (only the last two are kept).
    global mem, deaf
    print("felt:", KINDS[k])
    mem = (mem + [k])[-2:]
    display.show(ICONS[k])
    if SOUNDS[k]:
        play(SOUNDS[k], 1200)
    else:
        audio.stop()
        music.pitch(784, 90)
        music.pitch(1047, 140)
        deaf = running_time() + 500
    rest(1300)
    calm()


def tell():
    if last < 0:
        display.show(Image.MEH)
        say("No dream yet")
        return
    name, f1, f2 = DREAMS[last]
    print("I dreamed about", name)
    display.show(Image(f1))
    say("I dreamed about " + name)
    display.show([Image(f1), Image(f2)] * 3, delay=350)


def show_map(blink=-1):
    # The dream map. Row and column are the two memories; bright means dreamed.
    m = Image(5, 5)
    for r in range(5):
        for c in range(5):
            m.set_pixel(c, r, 9 if min(r, c) * 5 + max(r, c) in found else 1)
    print("dream map:", len(found), "of 15", repr(m))
    for i in range(9):
        if blink >= 0:
            v = 9 if i % 2 == 0 else 3
            m.set_pixel(blink // 5, blink % 5, v)
            m.set_pixel(blink % 5, blink // 5, v)
        display.show(m)
        rest(400)


def forget():
    # Hold A and B for two seconds to forget every dream.
    global last
    display.show(Image.NO)
    for i in range(20):
        sleep(100)
        if not (button_a.is_pressed() and button_b.is_pressed()):
            return
    found.clear()
    save()
    last = -1
    print("all dreams forgotten")
    say("All dreams forgotten")
    button_a.was_pressed()
    button_b.was_pressed()


def day():
    # Awake: feel things and remember them, until it has been dark for a while.
    shown = None
    dusk = 0
    blink = running_time() + 3000
    while True:
        k = sense()
        t = running_time()
        face = FACE
        if sleepy():
            face = DROWSY
            if not dusk:
                dusk = t
            if t - dusk > 1500:
                return
        else:
            dusk = 0
            a = button_a.was_pressed() or key == 'a'
            b = button_b.was_pressed() or key == 'b'
            if k >= 0:
                sleep(250)
                if k == LOUD and pin_logo.is_touched():
                    k = PET             # a tap on its head is a pet, not a bang
                if not sleepy():        # a hand that covers it touches it too:
                    feel(k)             # that is bedtime, not a pet
                    shown = None
            elif a or b:
                sleep(300)
                if button_a.is_pressed() and button_b.is_pressed():
                    forget()
                elif a:
                    tell()
                else:
                    show_map()
                shown = None
            elif t > blink:
                display.show(BLINK)
                sleep(130)
                shown = None
                blink = t + randint(2000, 6000)
        if face is not shown:
            display.show(face)
            shown = face
        sleep(40)


def nap(ms):
    # Sleep for ms. True if something woke it: light, a shake or a button.
    global grace, lit, bang
    end = running_time() + ms
    while running_time() < end:
        k = sense()
        if k == SHAKE or button_a.was_pressed() or button_b.was_pressed():
            grace = running_time() + 8000
            return True
        lit = 0 if dark(True) else lit + 1
        if lit > 6:
            return True
        if k == LOUD and had >= 0:      # a noise gets woven into the dream
            bang = True
            print("a noise gets into the dream")
            display.show(Image("99999:" * 5))
        sleep(40)
    return False


def breathe(ms):
    # The sleeping face glows and fades, like slow breathing. True if woken.
    end = running_time() + ms
    i = 0
    while running_time() < end:
        i += 1
        display.show(ASLEEP * (0.25 + abs(4 - i % 8) / 16))
        if nap(300):
            return True
    return False


def flicker(k, n, lo, hi):
    # Show a dream's two pictures in turn, shimmering. True if woken.
    f = DREAMS[k]
    for i in range(n):
        display.show(Image(f[1 + i % 2]) * (randint(lo, hi) / 10))
        if nap(450):
            return True
    return False


def dream(k):
    # Two memories melt into one dream. True if woken part-way.
    global had, new, deaf
    a, b = k // 5, k % 5
    name = DREAMS[k][0]
    print("dreaming:", KINDS[a], "+", KINDS[b])
    for i in range(8):                  # the memories drift by, faster and faster...
        display.show(ICONS[(a, b)[i % 2]] * (0.2 + i * 0.05))
        if nap(500 - i * 55):
            return True
    pic = Image(DREAMS[k][1])
    for i in range(2, 10):              # ...and melt into something new
        display.show(pic * (i / 10))
        if nap(100):
            return True
    had = k
    if k not in found:
        new = True
        found.add(k)
        save()
    print("the dream:", name, "(new!)" if new else "")
    for n in (NOTES[a], NOTES[b], NOTES[a] * 2, NOTES[b] * 2):
        music.pitch(n, 180)             # every dream has its own little tune
    say(name, 105, 80)                  # it talks in its sleep, slow and low
    if flicker(k, 16, 4, 9):
        return True
    for i in range(6, 0, -1):
        display.show(pic * (i / 10))
        if nap(120):
            return True
    return False


def night():
    # Asleep: breathe, dream, and now and then let an old dream drift by.
    global mem, last, had, new, bang, lit
    print("asleep")
    audio.stop()
    set_volume(70)
    had = -1
    new = bang = False
    lit = 0
    woke = breathe(2500)
    if not woke and mem:
        woke = dream(min(mem) * 5 + max(mem))
    while not woke:
        woke = breathe(randint(15000, 30000))
        if not woke and found:
            k = choice(list(found))
            print("an old dream drifts by:", DREAMS[k][0])
            woke = flicker(k, 8, 2, 4)
    # Morning.
    print("awake")
    set_volume(150)
    display.show(DROWSY)
    play(Sound.YAWN, 2600)
    rest(2000)
    display.show(FACE)
    if had < 0:
        return                          # woken before the dream came: memories stay
    mem = []
    last = had
    tell()
    if bang:
        say("and a big bang")
    if new:
        play(Sound.HAPPY, 1400)
        show_map(last)
        if len(found) == 15:
            say("I have dreamed every dream")
            play(Sound.TWINKLE, 6700)


load()
listen(128)
set_volume(150)
display.read_light_level()              # the first reading is always 0
sleep(300)
amb = display.read_light_level()
print("Dream:bit is awake.", len(found), "of 15 dreams found")
display.show(FACE)
play(Sound.HELLO, 600)
while True:
    day()
    night()
