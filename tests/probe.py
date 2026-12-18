# What is this micro:bit, what is on it, and what do its senses say right now?
import os, sys, gc
from microbit import *
print("version", os.uname().version)
print("machine", os.uname().machine)
fs = os.listdir()
print("files", [(f, os.size(f)) for f in fs])
gc.collect()
print("free memory", gc.mem_free())
display.read_light_level()
sleep(300)
print("light", [display.read_light_level() for i in range(5)])
lv = []
for i in range(20):
    lv.append(microphone.sound_level())
    sleep(50)
print("sound", lv)
print("accel", accelerometer.get_values(), "strength", accelerometer.get_strength())
print("gesture", accelerometer.current_gesture())
print("temperature", temperature())
print("logo touched", pin_logo.is_touched())
for m in ("speech", "audio", "music", "power", "log", "radio"):
    try:
        __import__(m)
        print("has", m)
    except ImportError:
        print("no", m)
import audio
print("SoundEffect", hasattr(audio, "SoundEffect"), "Sound", "Sound" in dir(), "is_playing", hasattr(audio, "is_playing"))
