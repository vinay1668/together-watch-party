#!/usr/bin/env python3
"""Reproduce the original Together stickers, icons and PCM soundboard assets.

Optional development tool: requires Pillow. Installing/using the extension does
not require Python or Pillow. All generated assets are committed with the app.
"""
import math
import random
import struct
import wave
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1] / "extension/assets"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
random.seed(17)


def sounds():
    rate = 16000
    durations = {"bruh": .7, "bonk": .3, "crickets": 1.3, "sad": 1.45,
                 "airhorn": .8, "wow": .8, "join": .22, "leave": .22, "mute": .1}
    for name, duration in durations.items():
        samples = []
        for i in range(int(rate * duration)):
            t = i / rate
            envelope = min(1, t / .012) * min(1, (duration - t) / .07)
            if name == "bruh":
                phase = 2 * math.pi * (115 * t - 40 * t * t)
                value = (math.sin(phase) + .3 * math.sin(phase * 2.01)) * math.exp(-t * 3)
            elif name == "bonk":
                value = math.sin(2*math.pi*(500*t-450*t*t))*math.exp(-t*18)
            elif name == "crickets":
                burst = max(0, math.sin(t*2*math.pi*5)) ** 8
                value = math.sin(2*math.pi*3200*t)*burst*.6
            elif name == "sad":
                index = min(3, int(t/.36))
                frequency = [311.13, 293.66, 277.18, 207.65][index]
                phase = 2*math.pi*(frequency*t + math.sin(t*30)*.4)
                value = (math.sin(phase)+.3*math.sin(phase*2)+.1*math.sin(phase*3))*.6
            elif name == "airhorn":
                value = sum(math.sin(2*math.pi*f*t)/3 for f in [349.23,440,523.25])
            elif name == "wow":
                phase = 2*math.pi*(280*t+420*t*t)
                value = .65*math.sin(phase)*(.65+.35*math.sin(t*20))
            else:
                freq = {"join":(660 if t<.11 else 880), "leave":(660 if t<.11 else 440), "mute":440}[name]
                value = .45*math.sin(2*math.pi*freq*t)
            samples.append(int(max(-1,min(1,value*envelope*.55))*32767))
        with wave.open(str(ROOT / f"sounds/{name}.wav"), "wb") as out:
            out.setnchannels(1); out.setsampwidth(2); out.setframerate(rate)
            out.writeframes(struct.pack(f"<{len(samples)}h", *samples))


def heart(draw, cx, cy, size, color):
    points = []
    for i in range(81):
        a = i * math.pi * 2 / 80
        x = 16 * math.sin(a) ** 3
        y = 13*math.cos(a)-5*math.cos(2*a)-2*math.cos(3*a)-math.cos(4*a)
        points.append((cx+x*size/32,cy-y*size/32))
    draw.polygon(points, fill=color)


def stickers():
    labels = {"love":"LOVE.","laugh":"HA HA.","wow":"WOW!","dance":"VIBE.","cry":"SAD.","popcorn":"SNACKS."}
    for name, label in labels.items():
        frames = []
        for frame in range(16):
            image = Image.new("RGB", (144,126), "#292536")
            d = ImageDraw.Draw(image)
            t = frame*math.pi*2/16; bob = int(math.sin(t)*4)
            d.ellipse((22,94,122,105),fill="#201d2b")
            if name == "love":
                heart(d,72,54+bob,61+math.sin(t)*7,"#df9ec0")
                for x,y in [(27,28),(117,36),(110,83)]:heart(d,x,y,11,"#b6a6ff")
            elif name in ("laugh","wow","cry"):
                d.ellipse((41,22+bob,103,84+bob), fill="#d7c394")
                if name == "laugh":
                    for x in [57,85]:d.arc((x-7,41+bob,x+7,53+bob),190,350,fill="#403345",width=3)
                    d.pieslice((55,48+bob,90,77+bob),0,180,fill="#403345")
                    d.arc((55,48+bob,90,76+bob),0,180,fill="#e89db5",width=5)
                else:
                    for x in [58,86]:d.ellipse((x-3,43+bob,x+3,50+bob),fill="#403345")
                    if name == "wow":d.ellipse((66,59+bob,78,73+bob),fill="#403345")
                    else:
                        d.arc((62,62+bob,82,78+bob),190,350,fill="#403345",width=3)
                        for x in [57,87]:
                            y=55+int((frame%8)*2);d.ellipse((x-3,y,x+3,y+9),fill="#98cce1")
            elif name == "dance":
                x=72+math.sin(t)*10
                d.ellipse((x-12,25+bob,x+12,49+bob),fill="#b6a6ff")
                d.line((x,50+bob,x,73+bob),fill="#b6a6ff",width=9)
                d.line((x,57+bob,x-22,41+math.sin(t)*12),fill="#b6a6ff",width=7)
                d.line((x,57+bob,x+22,41-math.sin(t)*12),fill="#b6a6ff",width=7)
                d.line((x,71+bob,x-17,92),fill="#b6a6ff",width=8)
                d.line((x,71+bob,x+17,92),fill="#b6a6ff",width=8)
                d.text((22,42),"♪",font=ImageFont.truetype(FONT,20),fill="#85e5b3")
                d.text((110,31),"♫",font=ImageFont.truetype(FONT,20),fill="#df9ec0")
            else:
                d.polygon([(44,52),(100,52),(92,92),(52,92)],fill="#d898b3")
                for x in [54,68,82]:d.polygon([(x,54),(x+6,54),(x+5,91),(x+1,91)],fill="#f2d8bc")
                for i in range(12):
                    x=49+(i%4)*14;y=36+(i//4)*10+math.sin(t+i)*3
                    d.ellipse((x-7,y-7,x+8,y+8),fill="#ecd6a3",outline="#d8bc83")
            font = ImageFont.truetype(FONT,13)
            d.text((72,111),label,anchor="mm",font=font,fill="#e1d9f3")
            frames.append(image)
        frames[0].save(ROOT/f"gifs/{name}.gif",save_all=True,append_images=frames[1:],duration=90,loop=0,optimize=True)


def icons():
    for size in [16,32,48,128]:
        image = Image.new("RGBA", (256,256))
        d = ImageDraw.Draw(image);d.rounded_rectangle((0,0,256,256),radius=78,fill="#b6a6ff")
        d.rounded_rectangle((72,52,103,190),radius=12,fill="#211b3d")
        d.rounded_rectangle((49,83,141,112),radius=12,fill="#211b3d")
        d.arc((75,130,149,198),0,100,fill="#211b3d",width=28)
        d.ellipse((166,151,200,185),fill="#211b3d")
        image.resize((size,size),Image.Resampling.LANCZOS).save(ROOT/f"icons/{size}.png")


if __name__ == "__main__":
    sounds(); stickers(); icons()
    print("Generated 9 original sounds, 6 animated stickers, 4 icons.")
