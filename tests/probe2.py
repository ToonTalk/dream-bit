# How long do the built-in sounds last, and how loudly does the micro:bit hear itself?
# (File space, measured separately: about 20,000 bytes in all.)
import os, gc
from microbit import *
import audio, speech

microphone.set_threshold(SoundEvent.LOUD, 150)
microphone.was_event(SoundEvent.LOUD)
set_volume(70)
for name in ("YAWN", "GIGGLE", "HAPPY", "TWINKLE", "SPRING", "SOARING", "SLIDE", "SAD", "MYSTERIOUS", "HELLO"):
    t = running_time()
    audio.play(getattr(Sound, name), wait=False)
    m = 0
    while audio.is_playing():
        m = max(m, microphone.sound_level())
        sleep(10)
    print(name, running_time() - t, "ms, heard at", m, "loud event", microphone.was_event(SoundEvent.LOUD))
    sleep(250)

t = running_time()
speech.say("I dreamed about a bat", speed=80)
print("speech took", running_time() - t, "ms, level after", microphone.sound_level(), "loud event", microphone.was_event(SoundEvent.LOUD))
sleep(600)
print("level 600 ms later", microphone.sound_level(), microphone.was_event(SoundEvent.LOUD))
i = Image.HAPPY * 0.4
print("dimmed image", repr(i))
print("uart any", uart.any())
print("gestures", accelerometer.get_gestures())
gc.collect()
print("free", gc.mem_free())
