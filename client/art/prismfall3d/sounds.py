"""
New sounds, synthesized from scratch with numpy (no recordings):

  audio/ambient/menu_music_xmas.mp3   Jingle Bells (James Lord Pierpont, 1857, public
                                      domain) for bells, pad, plucked bass and sleigh bells
  audio/guns/<gun>_01.mp3             a shot for each new gun (client/art/prismfall3d/guns.py)
  audio/ambient/aurora_01.mp3         the aurora finale's pad (python3 sounds.py aurora)
  audio/sfx/footstep_ice_0{1,2}.mp3   steps on the frozen ponds (python3 sounds.py ice)
  audio/ambient/thunder_0{1,2}.mp3    thundersnow in the blizzards (python3 sounds.py thunder)
  audio/sfx/ice_shatter_01.mp3        a player shattering on the snow maps (python3 sounds.py shatter)
  audio/sfx/cryo_blast_01.mp3         the Cryo Grenade going off (python3 sounds.py cryo)
  audio/sfx/ice_{wall,melt}_01.mp3    an Ice Wall coming up and melting (python3 sounds.py icewall)
  audio/ui/aura_{up,down}_01.mp3      your aura growing, and losing some (python3 sounds.py aura)
  audio/sfx/geyser_whoosh_01.mp3      a Frost Geyser throwing someone (python3 sounds.py geyser)
  audio/sfx/golem_{roar,step}_01.mp3  the Frost Golem waking and walking (python3 sounds.py golem)
  audio/sfx/sled_*                    the snowmobiles: engine, snow, starting, crashing
                                      (python3 sounds.py sled)
  audio/sfx/cat_*                     the Snowcat: diesel, belts, turret, cannon, loading, the
                                      snowball bursting, the machine blowing up
                                      (python3 sounds.py cat)
  audio/sfx/husky_*                   the huskies: barks, yips, a howl, whining, panting, digging
                                      (python3 sounds.py husky)
  audio/guns/frostmaw_*, audio/sfx/frostmaw_breath_loop_01.wav, freeze_solid, ice_floe_0{1,2}, ice_shatter_02
                                      the Frostmaw: its breath, drawing breath, growling, and what
                                      freezes (python3 sounds.py frostmaw)

    python3 client/art/prismfall3d/sounds.py      (needs numpy and ffmpeg)
"""

import os
import subprocess
import tempfile
import wave

import numpy as np

SR = 44100
HERE = os.path.dirname(os.path.abspath(__file__))
AUDIO = os.path.normpath(os.path.join(HERE, "..", "..", "public", "audio"))
rng = np.random.default_rng(12)


def t(seconds):
    return np.arange(int(seconds * SR)) / SR


def note_hz(name):
    names = {"C": -9, "D": -7, "E": -5, "F": -4, "G": -2, "A": 0, "B": 2}
    semis = names[name[0]] + (1 if "#" in name else 0) + 12 * (int(name[-1]) - 4)
    return 440.0 * 2 ** (semis / 12)


def lowpass(x, cutoff):
    a = np.exp(-2 * np.pi * cutoff / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i, v in enumerate(x):
        acc = (1 - a) * v + a * acc
        y[i] = acc
    return y


def fft_filter(x, lo, hi):
    """Band-pass by zeroing the spectrum outside [lo, hi] Hz (soft edges)."""
    spec = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    gain = np.clip((f - lo * 0.7) / (lo * 0.3 + 1e-9), 0, 1) * np.clip((hi * 1.3 - f) / (hi * 0.3), 0, 1)
    return np.fft.irfft(spec * gain, len(x))


def reverb(x, seconds=1.2, wet=0.18):
    n = int(seconds * SR)
    ir = rng.standard_normal(n) * np.exp(-np.arange(n) / (SR * seconds / 5))
    # (room on both sides: what the filter rings ahead of the start must not come round to the end)
    room = SR // 10
    ir = fft_filter(np.pad(ir, room), 200, 6000)[room:-room]
    ir /= np.abs(ir).sum() ** 0.5 * 30
    size = len(x) + n
    y = np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(ir, size), size)
    out = np.zeros(size)
    out[: len(x)] += x
    return out * (1 - wet) + y * wet


def bell(freq, dur, amp=1.0):
    tt = t(dur)
    partials = [(1.0, 1.0, 1.6), (2.0, 0.45, 2.4), (3.01, 0.22, 3.2), (4.2, 0.12, 4.5), (5.43, 0.06, 6.0)]
    y = sum(a * np.sin(2 * np.pi * freq * m * tt) * np.exp(-tt * d) for m, a, d in partials)
    attack = np.clip(tt / 0.004, 0, 1)
    return amp * y * attack


def pluck(freq, dur, amp=1.0):
    """Karplus-Strong plucked string for the bass."""
    n = int(dur * SR)
    period = int(SR / freq)
    buf = rng.uniform(-1, 1, period)
    out = np.empty(n)
    for i in range(n):
        out[i] = buf[i % period]
        buf[i % period] = 0.996 * 0.5 * (buf[i % period] + buf[(i + 1) % period])
    return amp * out


def pad(freqs, dur, amp=1.0):
    tt = t(dur)
    env = np.clip(tt / 0.25, 0, 1) * np.clip((dur - tt) / 0.3, 0, 1)
    y = sum(np.sin(2 * np.pi * f * tt) + 0.3 * np.sin(2 * np.pi * f * 2.003 * tt) for f in freqs)
    return amp * y * env / len(freqs)


def jingle(dur=0.12, amp=1.0):
    tt = t(dur)
    y = sum(np.sin(2 * np.pi * f * tt + rng.uniform(0, 6)) for f in rng.uniform(5200, 9500, 7))
    y += rng.standard_normal(len(tt)) * 0.4
    return amp * y * np.exp(-tt * 38) / 7


def place(track, sound, start):
    i = int(start * SR)
    end = min(len(track), i + len(sound))
    track[i:end] += sound[: end - i]


def music():
    bpm = 126
    beat = 60 / bpm
    # Jingle Bells chorus: (note, beats)
    a = [("E5", 1), ("E5", 1), ("E5", 2), ("E5", 1), ("E5", 1), ("E5", 2), ("E5", 1), ("G5", 1), ("C5", 1.5), ("D5", 0.5), ("E5", 4),
         ("F5", 1), ("F5", 1), ("F5", 1.5), ("F5", 0.5), ("F5", 1), ("E5", 1), ("E5", 1), ("E5", 0.5), ("E5", 0.5)]
    end1 = [("E5", 1), ("D5", 1), ("D5", 1), ("E5", 1), ("D5", 2), ("G5", 2)]
    end2 = [("G5", 1), ("G5", 1), ("F5", 1), ("D5", 1), ("C5", 4)]
    melody = a + end1 + a + end2
    chords = ["C", "C", "C", "C", "F", "C", "D", "G", "C", "C", "C", "C", "F", "C", "G", "C"]
    chord_notes = {"C": ["C4", "E4", "G4"], "F": ["F3", "A3", "C4"], "G": ["G3", "B3", "D4"], "D": ["D4", "F#4", "A4"]}
    bass = {"C": "C3", "F": "F2", "G": "G2", "D": "D3"}
    bars = len(chords)
    total = bars * 4 * beat
    track = np.zeros(int((total + 2) * SR))
    pos = 0.0
    for name, beats in melody:
        place(track, bell(note_hz(name), beats * beat + 0.8, 0.32), pos)
        place(track, bell(note_hz(name) * 2, beats * beat * 0.6 + 0.3, 0.06), pos)
        pos += beats * beat
    for bar, ch in enumerate(chords):
        start = bar * 4 * beat
        place(track, pad([note_hz(n) for n in chord_notes[ch]], 4 * beat, 0.16), start)
        for b in (0, 2):
            place(track, pluck(note_hz(bass[ch]), 1.6 * beat, 0.25), start + b * beat)
        for e in range(8):
            place(track, jingle(0.12, 0.09 if e % 2 else 0.14), start + e * beat / 2)
    track = reverb(track[: int(total * SR)], 1.6, 0.2)
    # fold the reverb tail back onto the start, so the loop is seamless
    n = int(total * SR)
    tail = track[n:]
    track = track[:n]
    track[: len(tail)] += tail
    return track


def gunshot(kind):
    dur = {"nutcracker": 1.0, "frostbite_rifle": 1.3}.get(kind, 0.75)
    tt = t(dur)
    noise = rng.standard_normal(len(tt))
    body_band = {"candycane_smg": (500, 6000), "prism_blaster": (350, 5000), "sleighbell": (250, 4000)}.get(kind, (180, 4200))
    body = fft_filter(noise, *body_band) * np.exp(-tt * {"nutcracker": 14, "frostbite_rifle": 11}.get(kind, 22))
    click = noise * np.exp(-tt * 900) * 0.8
    sweep = 150 * np.exp(-tt * 9) + 42
    thump = np.sin(2 * np.pi * np.cumsum(sweep) / SR) * np.exp(-tt * 16) * (1.5 if kind == "nutcracker" else 0.9)
    tail = fft_filter(noise, 120, 1500) * np.exp(-tt * 5) * 0.25
    y = body + click + thump + tail
    if kind == "candycane_smg":
        y += bell(2637, dur, 0.12)
    elif kind == "nutcracker":
        clack = fft_filter(rng.standard_normal(len(tt)), 900, 1800) * np.exp(-np.clip(tt - 0.35, 0, None) * 60) * (tt > 0.35) * 0.6
        y += clack
    elif kind == "frostbite_rifle":
        y += sum(np.sin(2 * np.pi * f * tt) * np.exp(-tt * 3.5) for f in (3520, 4698, 6272)) * 0.06
    elif kind == "sleighbell":
        y += jingle(dur, 0.25)
    elif kind == "prism_blaster":
        f = 1900 * np.exp(-tt * 14) + 520
        y += np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 18) * 0.35
    elif kind == "icicle_dmr":
        y += bell(4186, dur, 0.1) + bell(5274, dur, 0.06)
    return reverb(y, 0.6, 0.12)[: len(tt)]


def write_mp3(samples, path, bitrate="128k"):
    peak = np.abs(samples).max() or 1
    pcm = (samples / peak * 0.89 * 32767).astype(np.int16)
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        with wave.open(tmp.name, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(SR)
            w.writeframes(pcm.tobytes())
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", tmp.name, "-b:a", bitrate, path], check=True)
    os.remove(tmp.name)
    print("wrote", os.path.relpath(path, AUDIO))


def write_loop(samples, path):
    """A loop as a 22 kHz wav: mp3 adds a little silence at both ends, which an engine cannot hide."""
    n = len(samples) // 2
    # halve the rate in the frequency domain: the loop stays seamless
    y = np.fft.irfft(np.fft.rfft(samples)[: n // 2 + 1], n) / 2
    pcm = (y / (np.abs(y).max() or 1) * 0.89 * 32767).astype(np.int16)
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR // 2)
        w.writeframes(pcm.tobytes())
    print("wrote", os.path.relpath(path, AUDIO))


def loop_tone(freqs, seconds, amp):
    """Sines whose cycles fit the loop exactly, so it repeats without a seam."""
    tt = t(seconds)
    out = np.zeros(len(tt))
    for f, a in freqs:
        f = round(f * seconds) / seconds
        out += a * np.sin(2 * np.pi * f * tt)
    return out * amp


def loop_noise(seconds, lo, hi, amp):
    """Filtered noise made in the frequency domain: periodic, so it loops cleanly."""
    n = int(seconds * SR)
    spec = np.fft.rfft(rng.standard_normal(n))
    f = np.fft.rfftfreq(n, 1 / SR)
    spec[(f < lo) | (f > hi)] = 0
    y = np.fft.irfft(spec, n)
    return y / (np.abs(y).max() or 1) * amp


def punch_swing():
    tt = t(0.26)
    env = np.sin(np.pi * np.clip(tt / 0.26, 0, 1)) ** 2
    whoosh = fft_filter(rng.standard_normal(len(tt)), 300, 2600) * env
    return whoosh


def punch_hit():
    tt = t(0.3)
    f = 95 * np.exp(-tt * 12) + 48
    thump = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 18)
    slap = fft_filter(rng.standard_normal(len(tt)), 900, 5000) * np.exp(-tt * 70) * 0.7
    return thump + slap


def gift_open():
    tt = t(0.9)
    rip = fft_filter(rng.standard_normal(len(tt)), 1500, 8000) * np.exp(-tt * 14) * (1 + 0.6 * np.sin(2 * np.pi * 37 * tt)) * 0.6
    y = rip
    for k, n in enumerate(("C6", "E6", "G6", "C7")):
        place(y, bell(note_hz(n), 0.6, 0.35), k * 0.07)
    return reverb(y, 0.5, 0.15)[: len(tt)]


def crystal_hum():
    s = 8.0
    drone = loop_tone([(110, 1), (164.8, 0.6), (220, 0.5), (329.6, 0.25)], s, 0.5)
    tt = t(s)
    shimmer = loop_tone([(1318.5, 1), (1760, 0.8), (2637, 0.5)], s, 0.08) * (0.5 + 0.5 * np.sin(2 * np.pi * (1 / s) * 2 * tt))
    return drone * (0.8 + 0.2 * np.sin(2 * np.pi * tt / s)) + shimmer + loop_noise(s, 3000, 9000, 0.03)


def factory_loop():
    s = 4.0
    tt = t(s)
    motor = loop_tone([(55, 1), (110, 0.5), (165, 0.25)], s, 0.35)
    y = motor + loop_noise(s, 80, 600, 0.12)
    for beat in np.arange(0, s, 0.5):
        clank = fft_filter(rng.standard_normal(int(0.12 * SR)), 600, 3000) * np.exp(-t(0.12) * 40) * 0.5
        place(y, clank, beat)
    for beat in (0.25, 2.25):
        place(y, jingle(0.3, 0.6), beat)
    return y


def aurora_loop():
    """The finale on the snow maps: a slow, glassy chord with a shimmer on top."""
    s = 16.0
    tt = t(s)
    y = np.zeros(len(tt))
    # each voice swells on its own slow cycle (whole cycles per loop, so no seam)
    for (f, a), cycles, phase in zip(
        [(110, 0.9), (164.8, 0.6), (220, 0.55), (246.9, 0.3), (261.6, 0.35), (329.6, 0.3)],
        (1, 2, 1, 3, 2, 1),
        (0.0, 1.3, 2.1, 0.7, 3.4, 4.6),
    ):
        y += loop_tone([(f, a), (f * 2.003, a * 0.12)], s, 0.42) * (0.65 + 0.35 * np.sin(2 * np.pi * cycles * tt / s + phase))
    shimmer = np.zeros(len(tt))
    for (f, cycles, phase) in ((1318.5, 2, 0.0), (1760, 3, 1.9), (1975.5, 4, 3.1), (2637, 5, 0.6)):
        shimmer += loop_tone([(f, 1)], s, 0.035) * np.clip(np.sin(2 * np.pi * cycles * tt / s + phase), 0, 1) ** 3
    return y + shimmer + loop_noise(s, 2500, 8000, 0.018)


def skate(variant):
    """A step on the frozen ponds: a skate's crisp scrape with a little ring of ice."""
    dur = 0.32
    tt = t(dur)
    env = np.clip(tt / 0.012, 0, 1) * np.exp(-tt * (11 if variant == 0 else 14))
    scrape = fft_filter(rng.standard_normal(len(tt)), 2200, 7500) * env * (1 + 0.4 * np.sin(2 * np.pi * (60 + 25 * variant) * tt))
    ring = (np.sin(2 * np.pi * (1760 + 210 * variant) * tt) + 0.5 * np.sin(2 * np.pi * (2637 + 160 * variant) * tt)) * np.exp(-tt * 22) * 0.12
    return reverb(scrape + ring, 0.4, 0.1)[: len(tt)]


def thunder(variant):
    """Thundersnow: a sharp crack, then a long low rumble that rolls and dies away."""
    dur = 4.5
    tt = t(dur)
    crack = fft_filter(rng.standard_normal(len(tt)), 400, 6000) * np.exp(-tt * (18 + 6 * variant)) * 0.6
    rumble = fft_filter(rng.standard_normal(len(tt)), 25, 260)
    rumble /= np.abs(rumble).max() or 1
    # the rolls: a few slow swells laid over the decay
    rolls = 0.55 + 0.45 * np.abs(np.sin(2 * np.pi * (0.9 + 0.35 * variant) * tt + variant)) ** 1.5
    env = np.clip(tt / 0.08, 0, 1) * np.exp(-tt * 0.85)
    y = crack + rumble * env * rolls * 1.4
    return reverb(y, 1.6, 0.25)[: len(tt)]


def ice_shatter():
    """A player shattering on the snow maps: a sharp crack and a spill of ice tinkling down."""
    dur = 0.9
    tt = t(dur)
    y = fft_filter(rng.standard_normal(len(tt)), 2500, 9000) * np.exp(-tt * 45) * 0.8
    y += fft_filter(rng.standard_normal(len(tt)), 300, 1800) * np.exp(-tt * 30) * 0.35
    for k in range(14):
        start = 0.02 + rng.random() * 0.45
        f = rng.uniform(2300, 6200)
        n = int((dur - start) * SR)
        tk = np.arange(n) / SR
        place(y, np.sin(2 * np.pi * f * tk) * np.exp(-tk * rng.uniform(25, 45)) * rng.uniform(0.08, 0.2), start)
    return reverb(y, 0.5, 0.15)[: len(tt)]


def ice_wall():
    """An Ice Wall: the ground gives a heave, then five pillars crunch up out of it one after
    the other, each a little higher, and the ice sings."""
    dur = 1.5
    tt = t(dur)
    y = np.sin(2 * np.pi * np.cumsum(58 * np.exp(-tt * 7) + 34) / SR) * np.exp(-tt * 9) * 1.1
    y += fft_filter(rng.standard_normal(len(tt)), 45, 420) * np.exp(-tt * 9) * np.clip(tt / 0.015, 0, 1) * 0.9
    for k in range(5):
        start = 0.012 + 0.05 * k + rng.uniform(0, 0.012)
        n = t(0.32)
        crunch = fft_filter(rng.standard_normal(len(n)), 500 + 160 * k, 5200 + 500 * k) * np.exp(-n * (24 + 3 * k))
        # it comes up in jerks
        crunch *= 0.55 + 0.45 * np.sign(np.sin(2 * np.pi * (44 + 9 * k) * n))
        f = 720 * 1.19**k * (1 + rng.uniform(-0.02, 0.02))
        ring = sum(np.sin(2 * np.pi * f * m * n + m) * a for m, a in ((1, 0.5), (2.76, 0.28), (5.4, 0.12))) * np.exp(-n * 17)
        place(y, (crunch * 0.75 + ring * 0.4) * (0.95 - 0.09 * k), start)
    # splinters settling
    for k in range(26):
        n = int(0.012 * SR)
        tick = fft_filter(rng.standard_normal(n * 4), 2600, 9500)[:n] * np.exp(-np.arange(n) / (0.0022 * SR))
        place(y, tick * rng.uniform(0.1, 0.34), 0.22 + (rng.random() ** 1.7) * 0.95)
    shine = sum(np.sin(2 * np.pi * f * tt) * np.exp(-tt * d) * a for f, d, a in ((1318.5, 3.4, 0.09), (1975.5, 4.2, 0.07), (2960, 5.5, 0.045)))
    y += shine * np.clip((tt - 0.12) / 0.12, 0, 1)
    return reverb(y, 0.8, 0.2)[: len(tt)]


def ice_melt():
    """The last of an Ice Wall giving way: a wet crunch, water running off, a few drops."""
    dur = 1.0
    tt = t(dur)
    y = fft_filter(rng.standard_normal(len(tt)), 260, 2400) * np.exp(-tt * 13) * 0.6
    run = fft_filter(rng.standard_normal(len(tt)), 500, 3200) * np.clip(tt / 0.06, 0, 1) * np.exp(-tt * 5.5)
    y += run * (0.5 + 0.5 * np.sin(2 * np.pi * (17 + 5 * np.sin(9 * tt)) * tt)) * 0.35
    for k in range(7):
        n = t(0.09)
        f = rng.uniform(620, 1250)
        # a drop: a blip that slides up
        place(y, np.sin(2 * np.pi * np.cumsum(f * (1 + 5 * n)) / SR) * np.exp(-n * 42) * rng.uniform(0.16, 0.34), 0.1 + rng.random() * 0.72)
    return reverb(y, 0.5, 0.18)[: len(tt)]


def cryo_blast():
    """The Cryo Grenade: a soft burst, then the crackle of ice forming fast and a glassy ring."""
    dur = 1.6
    tt = t(dur)
    thump = np.sin(2 * np.pi * np.cumsum(70 * np.exp(-tt * 9) + 38) / SR) * np.exp(-tt * 10) * 0.9
    burst = fft_filter(rng.standard_normal(len(tt)), 900, 7000) * np.exp(-tt * 14) * 0.5
    # the freeze: a dense crackle that swells and settles
    crackle = np.zeros(len(tt))
    for k in range(70):
        start = 0.03 + (rng.random() ** 1.6) * 0.8
        n = int(0.01 * SR)
        click = fft_filter(rng.standard_normal(n * 4), 2500, 9000)[:n] * np.exp(-np.arange(n) / (0.002 * SR))
        place(crackle, click * rng.uniform(0.15, 0.4), start)
    ring = sum(np.sin(2 * np.pi * f * tt) * np.exp(-tt * d) * a for f, d, a in ((1975.5, 3.2, 0.12), (2637, 4.5, 0.09), (3520, 6, 0.06)))
    return reverb(thump + burst + crackle + ring * np.clip(tt / 0.05, 0, 1), 0.9, 0.22)[: len(tt)]


def geyser_whoosh():
    """A Frost Geyser throwing someone: a hiss of steam that swells into a rising rush of air."""
    dur = 1.1
    tt = t(dur)
    noise = rng.standard_normal(len(tt))
    # a band of noise that sweeps up as the jet fires, done in short overlapping chunks
    y = np.zeros(len(tt))
    chunk = int(0.05 * SR)
    for i in range(0, len(tt) - chunk, chunk // 2):
        c = (i + chunk / 2) / SR
        lo = 300 + 2400 * min(1, c / 0.35)
        seg = fft_filter(noise[i:i + chunk] * np.hanning(chunk), lo, lo * 3)
        y[i:i + chunk] += seg
    env = np.clip(tt / 0.04, 0, 1) * np.exp(-np.clip(tt - 0.25, 0, None) * 4)
    pop = np.sin(2 * np.pi * np.cumsum(180 * np.exp(-tt * 20) + 60) / SR) * np.exp(-tt * 25) * 0.6
    return reverb(y * env * 0.8 + pop, 0.6, 0.15)[: len(tt)]


def aura_up():
    """Your aura grows: a flame catching, air drawn upwards, and three glassy notes climbing out of it."""
    dur = 1.25
    tt = t(dur)
    noise = rng.standard_normal(len(tt))
    y = np.zeros(len(tt))
    chunk = int(0.05 * SR)
    for i in range(0, len(tt) - chunk, chunk // 2):
        c = (i + chunk / 2) / SR
        lo = 180 + 1700 * min(1, c / 0.5) ** 2
        y[i:i + chunk] += fft_filter(noise[i:i + chunk] * np.hanning(chunk), lo, lo * 2.6)
    y *= np.clip(tt / 0.09, 0, 1) * np.exp(-np.clip(tt - 0.38, 0, None) * 6)
    # the flame catches: a soft thump under it
    y = y * 0.75 + np.sin(2 * np.pi * np.cumsum(70 + 110 * np.exp(-tt * 14)) / SR) * np.exp(-tt * 9) * 0.55
    for k, name in enumerate(("E5", "B5", "E6")):
        at = 0.16 + 0.085 * k
        hz = note_hz(name)
        s = np.clip(tt - at, 0, None)
        ring = np.sin(2 * np.pi * hz * s) + 0.35 * np.sin(2 * np.pi * hz * 2.01 * s) + 0.12 * np.sin(2 * np.pi * hz * 4.2 * s)
        y += ring * np.where(tt >= at, np.clip(s / 0.012, 0, 1) * np.exp(-s * 5.5), 0) * 0.2
    return reverb(y, 1.0, 0.22)[: int(1.7 * SR)]


def aura_down():
    """And you lose some: two notes sinking through the floor, and the flame blown out."""
    dur = 0.95
    tt = t(dur)
    y = np.zeros(len(tt))
    for at, hz, long in ((0.0, 233.0, 0.3), (0.24, 174.6, 0.62)):
        s = np.clip(tt - at, 0, None)
        # (a muted horn: a buzz with its mouth half shut, sagging at the end)
        bend = hz * (1 - 0.16 * np.clip((s - long * 0.35) / long, 0, 1) ** 1.5)
        phase = np.cumsum(np.where(tt >= at, bend, 0)) / SR
        horn = sum(np.sin(2 * np.pi * phase * n) / n ** 1.25 for n in range(1, 9))
        env = np.where(tt >= at, np.clip(s / 0.025, 0, 1) * np.clip((long - s) / (long * 0.45), 0, 1), 0)
        y += fft_filter(horn * env, 140, 1500) * 0.5
    puff = fft_filter(rng.standard_normal(len(tt)), 250, 1800)
    y += puff * np.clip(tt / 0.02, 0, 1) * np.exp(-tt * 7) * 0.12
    return reverb(y, 0.5, 0.14)


def coins():
    """Coins changing hands: a few of them landing on each other, and a small bright bell that says it worked."""
    dur = 1.1
    tt = t(dur)
    y = np.zeros(len(tt))
    for at, hz, loud in ((0.0, 3150, 0.5), (0.055, 3720, 0.8), (0.125, 2890, 0.6), (0.17, 4080, 0.9), (0.26, 3460, 0.45)):
        s = np.clip(tt - at, 0, None)
        # (a disc of metal rings on several notes that do not fit together)
        ring = sum(a * np.sin(2 * np.pi * hz * m * s) * np.exp(-s * d) for m, a, d in ((1, 1, 26), (1.61, 0.55, 34), (2.37, 0.3, 48)))
        y += np.where(tt >= at, ring * np.clip(s / 0.0012, 0, 1), 0) * loud * 0.34
    for k, name in enumerate(("G5", "D6")):
        at = 0.3 + 0.07 * k
        hz = note_hz(name)
        s = np.clip(tt - at, 0, None)
        bell = np.sin(2 * np.pi * hz * s) + 0.4 * np.sin(2 * np.pi * hz * 2.76 * s) * np.exp(-s * 9)
        y += np.where(tt >= at, bell * np.clip(s / 0.004, 0, 1) * np.exp(-s * 5), 0) * 0.3
    return reverb(y, 0.7, 0.18)[: int(1.3 * SR)]


def chimes(tt, notes, decay=4.5, loud=0.24):
    """Small glass bells, one after the other: (when, which note, how loud)."""
    y = np.zeros(len(tt))
    for at, name, vol in notes:
        hz = note_hz(name)
        s = np.clip(tt - at, 0, None)
        ring = np.sin(2 * np.pi * hz * s) + 0.42 * np.sin(2 * np.pi * hz * 2.0 * s) * np.exp(-s * 3)
        ring += 0.22 * np.sin(2 * np.pi * hz * 5.4 * s) * np.exp(-s * 16)
        y += np.where(tt >= at, ring * np.clip(s / 0.003, 0, 1) * np.exp(-s * decay), 0) * vol
    return y * loud


def pass_level():
    """Another level of the battle pass: a quick run of four bells up to a bright one."""
    tt = t(1.1)
    y = chimes(tt, ((0.0, "G4", 0.7), (0.06, "B4", 0.7), (0.12, "D5", 0.8), (0.19, "G5", 1.1)), 5.0)
    air = fft_filter(rng.standard_normal(len(tt)), 5000, 11000) * np.clip(tt / 0.16, 0, 1) * np.exp(-tt * 7) * 0.06
    return reverb(y + air, 0.9, 0.22)[: int(1.4 * SR)]


def pass_claim():
    """A reward comes out: the lid pops, a rush of glitter, and a warm chord of bells."""
    tt = t(1.5)
    pop = np.sin(2 * np.pi * np.cumsum(120 + 420 * np.exp(-tt * 38)) / SR) * np.exp(-tt * 22) * 0.75
    rush = fft_filter(rng.standard_normal(len(tt)), 2600, 9000)
    rush *= np.clip((tt - 0.02) / 0.09, 0, 1) * np.exp(-np.clip(tt - 0.1, 0, None) * 6.5) * 0.17
    y = pop + rush
    y += chimes(tt, ((0.09, "C5", 0.9), (0.115, "E5", 0.8), (0.14, "G5", 0.8), (0.24, "C6", 1.0)), 3.6)
    # glitter: many tiny bells, anywhere
    for k in range(14):
        at = 0.14 + rng.random() * 0.55
        hz = 2600 + rng.random() * 3800
        s = np.clip(tt - at, 0, None)
        y += np.where(tt >= at, np.sin(2 * np.pi * hz * s) * np.exp(-s * 30), 0) * 0.05
    return reverb(y, 1.1, 0.24)[: int(1.9 * SR)]


def pass_premium():
    """The second row of rewards opens: a low swell, two brass chords, and bells falling over them."""
    tt = t(2.6)
    y = np.zeros(len(tt))
    for at, names, long, vol in ((0.0, ("F3", "C4", "F4", "A4"), 0.42, 0.8), (0.36, ("C3", "G3", "E4", "G4", "C5"), 1.9, 1.0)):
        s = np.clip(tt - at, 0, None)
        env = np.where(tt >= at, np.clip(s / 0.045, 0, 1) * np.exp(-np.clip(s - long * 0.45, 0, None) * 3.4), 0)
        for name in names:
            hz = note_hz(name) * (1 + 0.0025 * np.sin(2 * np.pi * 5.2 * tt))
            phase = np.cumsum(hz) / SR
            # (brass gets brighter the harder it is blown)
            tone = sum(np.sin(2 * np.pi * phase * n) * np.clip(env * 1.25 - n * 0.055, 0, 1) / n ** 0.9 for n in range(1, 13))
            y += tone * vol * 0.13
    y += np.sin(2 * np.pi * np.cumsum(46 + 60 * np.exp(-np.clip(tt - 0.36, 0, None) * 9)) / SR) * np.where(tt >= 0.36, np.exp(-np.clip(tt - 0.36, 0, None) * 3.5), 0) * 0.5
    y += chimes(tt, ((0.5, "C6", 0.8), (0.6, "G5", 0.7), (0.7, "E6", 0.8), (0.82, "C6", 0.6), (0.95, "G6", 0.7), (1.12, "C7", 0.6)), 3.0, 0.2)
    return reverb(y, 1.5, 0.26)[: int(3.0 * SR)]


def watch_wipe():
    """Watch mode's picture jumping: a soft rush of air going past, with a glint of bells."""
    dur = 0.75
    tt = t(dur)
    noise = rng.standard_normal(len(tt))
    y = np.zeros(len(tt))
    chunk = int(0.04 * SR)
    for i in range(0, len(tt) - chunk, chunk // 2):
        c = (i + chunk / 2) / SR
        # up as it comes, down as it goes
        lo = 350 + 2600 * np.exp(-((c - 0.3) / 0.13) ** 2)
        y[i:i + chunk] += fft_filter(noise[i:i + chunk] * np.hanning(chunk), lo, lo * 2.4)
    env = np.exp(-((tt - 0.3) / 0.14) ** 2)
    glint = sum(
        np.sin(2 * np.pi * f * tt) * np.exp(-np.clip(tt - s, 0, None) * 9) * (tt > s) * a
        for f, s, a in ((2093, 0.26, 0.07), (2637, 0.32, 0.06), (3136, 0.38, 0.05))
    )
    return reverb(y * env + glint, 0.5, 0.16)[: len(tt)]


def place_round(track, sound, start):
    """into a loop: what runs over the end comes in again at the start"""
    i = int(start * SR) % len(track)
    idx = (i + np.arange(len(sound))) % len(track)
    np.add.at(track, idx, sound)


def sleigh_bells():
    """The team's harness bells at a gallop: a strap of them shaken in threes, over a breath of wind."""
    seconds = 2.4
    y = np.zeros(int(seconds * SR))
    beats = 24
    for i in range(beats):
        # one-two-three, one-two-three: the first one of each is the loud one
        loud = (1.0, 0.42, 0.6)[i % 3] * rng.uniform(0.85, 1.1)
        at = i * seconds / beats + rng.uniform(-0.006, 0.006)
        for _ in range(5):
            f = rng.uniform(2700, 4300)
            dur = 0.34
            tt = t(dur)
            ring = sum(
                a * np.sin(2 * np.pi * f * m * tt + rng.uniform(0, 6)) * np.exp(-tt * d)
                for m, a, d in ((1, 1, 13), (1.52, 0.6, 17), (2.31, 0.4, 24))
            )
            place_round(y, ring * np.clip(tt / 0.002, 0, 1) * loud * rng.uniform(0.5, 1) / 5, at + rng.uniform(0, 0.022))
    y /= np.abs(y).max()
    return y * 0.8 + loop_noise(seconds, 250, 1300, 0.12)


def drop_wind():
    """Falling through the air: a roar with gusts in it."""
    seconds = 3.0
    tt = t(seconds)
    gusts = 0.75 + 0.16 * np.sin(2 * np.pi * tt * 2 / 3) + 0.12 * np.sin(2 * np.pi * tt * 5 / 3 + 1)
    low = loop_noise(seconds, 90, 420, 0.75)
    mid = loop_noise(seconds, 420, 1700, 0.7)
    high = loop_noise(seconds, 1700, 5200, 0.22)
    return (low + mid * gusts + high * gusts**2) * 0.6


def drop_jump():
    """Over the side of the sleigh: a rush of air falling away, with a few bells left behind."""
    dur = 0.9
    tt = t(dur)
    noise = rng.standard_normal(len(tt))
    y = np.zeros(len(tt))
    chunk = int(0.04 * SR)
    for i in range(0, len(tt) - chunk, chunk // 2):
        c = (i + chunk / 2) / SR
        lo = 280 + 2100 * np.exp(-((c - 0.12) / 0.16) ** 2)
        y[i:i + chunk] += fft_filter(noise[i:i + chunk] * np.hanning(chunk), lo, lo * 2.6)
    env = np.clip(tt / 0.05, 0, 1) * np.exp(-np.clip(tt - 0.12, 0, None) * 4.5)
    for k in range(5):
        place(y, jingle(0.16, 1.3) * (1 - k * 0.15), 0.02 + k * 0.05)
    return reverb(y * env, 0.4, 0.12)[: len(tt)]


def chute_open():
    """A parachute snapping open: cloth cracks, a deep whump, and the flutter dying down."""
    dur = 1.0
    tt = t(dur)
    at = 0.09
    after = np.clip(tt - at, 0, None)
    on = (tt > at).astype(float)
    unfold = fft_filter(rng.standard_normal(len(tt)), 500, 3800) * np.clip(tt / at, 0, 1) ** 2 * (1 - on) * 0.4
    crack = fft_filter(rng.standard_normal(len(tt)), 700, 6500) * np.exp(-after * 42) * on
    whump = np.sin(2 * np.pi * np.cumsum(52 + 95 * np.exp(-after * 22)) / SR) * np.exp(-after * 11) * on * 1.5
    flap = 0.5 + 0.5 * np.sin(2 * np.pi * np.cumsum(24 - 11 * np.clip(after / 0.7, 0, 1)) / SR)
    flutter = fft_filter(rng.standard_normal(len(tt)), 220, 1900) * flap**2 * np.exp(-after * 5) * on * 0.7
    return reverb(unfold + crack + whump + flutter, 0.4, 0.12)[: len(tt)]


def drop_land():
    """Both boots into deep snow: a soft thud and the crunch under it."""
    dur = 0.55
    tt = t(dur)
    thud = np.sin(2 * np.pi * np.cumsum(48 + 80 * np.exp(-tt * 28)) / SR) * np.exp(-tt * 13)
    y = thud * 1.2
    for at, loud in ((0.0, 1.0), (0.055, 0.75), (0.12, 0.35)):
        grains = np.zeros(int(0.22 * SR))
        for _ in range(70):
            i = int(rng.uniform(0, 0.13) * SR)
            n = int(rng.uniform(0.002, 0.007) * SR)
            grains[i:i + n] += rng.standard_normal(n) * np.hanning(n) * rng.uniform(0.2, 1)
        g = np.arange(len(grains)) / SR
        place(y, fft_filter(grains, 500, 4200) * np.exp(-g * 15) * loud, at)
    return reverb(y, 0.25, 0.08)[: len(tt)]


def golem_roar():
    """The Frost Golem waking: a deep grinding roar with ice cracking through it."""
    dur = 2.4
    tt = t(dur)
    f0 = 58 + 14 * np.sin(2 * np.pi * 1.3 * tt) + 10 * np.exp(-tt * 2)
    phase = 2 * np.pi * np.cumsum(f0) / SR
    growl = sum(np.sin(phase * h) / h ** 0.8 for h in range(1, 9))
    growl *= 0.55 + 0.45 * np.abs(np.sin(2 * np.pi * 9 * tt)) ** 0.5
    rasp = fft_filter(rng.standard_normal(len(tt)), 150, 1400) * 0.6
    env = np.clip(tt / 0.25, 0, 1) * np.clip((dur - tt) / 0.9, 0, 1)
    y = (growl * 0.5 + rasp) * env
    for k in range(18):
        start = rng.uniform(0.1, 1.9)
        n = int(0.012 * SR)
        click = fft_filter(rng.standard_normal(n * 4), 2000, 8000)[:n] * np.exp(-np.arange(n) / (0.003 * SR))
        place(y, click * rng.uniform(0.2, 0.5), start)
    return reverb(y, 1.4, 0.3)[: len(tt)]


def golem_step():
    """One of the Frost Golem's footsteps: a heavy thud with a crunch of ice."""
    dur = 0.5
    tt = t(dur)
    thud = np.sin(2 * np.pi * np.cumsum(55 * np.exp(-tt * 8) + 32) / SR) * np.exp(-tt * 9)
    crunch = fft_filter(rng.standard_normal(len(tt)), 800, 5000) * np.exp(-tt * 30) * 0.35
    return reverb(thud + crunch, 0.4, 0.12)[: len(tt)]


def throat(y, formants):
    """a voice's colour: the sound through a few resonances of a very big throat"""
    spec = np.fft.rfft(y)
    f = np.fft.rfftfreq(len(y), 1 / SR)
    shape = 0.05 + sum(a * np.exp(-(((f - c) / w) ** 2)) for c, w, a in formants)
    return np.fft.irfft(spec * shape, len(y))


def beast(pitch, dur, rough=22.0, breath=0.5):
    """A huge animal's voice: a buzzing throat that flutters, and air rushing through it."""
    n = int(dur * SR)
    tt = np.arange(n) / SR
    wander = np.cumsum(rng.standard_normal(n)) / SR**0.5
    wander -= np.linspace(wander[0], wander[-1], n)
    phase = 2 * np.pi * np.cumsum(pitch * (1 + 0.05 * wander)) / SR
    buzz = sum(np.sin(phase * h + 0.6 * h * h) / h**0.65 for h in range(1, 26))
    # the flutter of loose skin: what turns a tone into a growl
    flutter = 0.45 + 0.55 * np.abs(np.sin(np.pi * np.cumsum(rough * (1 + 0.25 * np.sin(2 * np.pi * 2.3 * tt))) / SR)) ** 0.7
    air = fft_filter(rng.standard_normal(n), 250, 5200) * flutter
    return (buzz / 3.2) * flutter + air * breath


def dragon_roar():
    """The Ice Dragon: a roar that climbs and falls away over the island, ice ringing in it."""
    dur = 3.6
    tt = t(dur)
    rise = np.interp(tt, [0, 0.35, 0.9, 1.9, 2.7, dur], [70, 128, 150, 118, 74, 58])
    y = throat(beast(rise, dur, 19, 0.75), [(210, 90, 0.8), (520, 170, 1.0), (1150, 320, 0.85), (2500, 700, 0.45)])
    scream = beast(rise * 4.05, dur, 31, 0.3)
    y = y / np.abs(y).max() + 0.32 * throat(scream, [(900, 380, 1), (1900, 600, 0.8)]) * np.interp(tt, [0, 0.4, 1.0, 1.9, 2.4], [0, 0.6, 1, 0.5, 0])
    y += 0.2 * np.sin(2 * np.pi * np.cumsum(rise * 0.5) / SR)
    y *= np.interp(tt, [0, 0.12, 0.5, 1.7, 2.5, dur], [0, 0.7, 1, 0.85, 0.35, 0]) 
    y = np.tanh(1.5 * y)
    for k in range(10):
        place(y, bell(rng.uniform(1900, 4600), 0.7, 0.05), rng.uniform(0.3, 2.2))
    return reverb(y, 2.6, 0.42)[: len(tt)] * np.clip((dur - tt) / 0.4, 0, 1)


def dragon_growl():
    """It has picked someone: a short snarl that climbs, over before the dive begins."""
    dur = 1.35
    tt = t(dur)
    pitch = np.interp(tt, [0, 0.25, 0.8, dur], [84, 150, 205, 120])
    y = throat(beast(pitch, dur, 27, 0.7), [(260, 110, 1), (760, 230, 1.1), (1700, 480, 0.7)])
    y = np.tanh(1.7 * y / np.abs(y).max())
    y *= np.interp(tt, [0, 0.06, 0.7, 1.0, dur], [0, 0.9, 1, 0.5, 0])
    return reverb(y, 1.4, 0.3)[: len(tt)] * np.clip((dur - tt) / 0.25, 0, 1)


def dragon_wing():
    """One beat of wings as wide as a house: a deep push of air and the skin snapping tight."""
    dur = 0.95
    tt = t(dur)
    push = fft_filter(rng.standard_normal(len(tt)), 90, 620) * np.interp(tt, [0, 0.16, 0.34, dur], [0, 1, 0.45, 0]) ** 1.5
    air = fft_filter(rng.standard_normal(len(tt)), 500, 2600) * np.interp(tt, [0, 0.2, 0.3, 0.6], [0, 0.35, 0.1, 0]) ** 1.3
    snap = fft_filter(rng.standard_normal(len(tt)), 300, 1800) * np.exp(-((tt - 0.2) / 0.018) ** 2) * 0.35
    thump = np.sin(2 * np.pi * np.cumsum(62 * np.exp(-tt * 3) + 24) / SR) * np.exp(-((tt - 0.17) / 0.09) ** 2) * 0.28
    return reverb(push * 2.6 + air * 1.5 + snap + thump, 0.8, 0.18)[: len(tt)] * np.clip((dur - tt) / 0.2, 0, 1)


def dragon_breath():
    """The frost: a jet of freezing air, crystals forming in it by the thousand, and what it does to the ground."""
    dur = 2.3
    tt = t(dur)
    jet = fft_filter(rng.standard_normal(len(tt)), 350, 9000)
    low = fft_filter(rng.standard_normal(len(tt)), 50, 260) * 1.6
    env = np.interp(tt, [0, 0.07, 0.3, 1.35, 1.75, dur], [0, 1, 0.85, 0.8, 0.25, 0])
    y = (jet * (0.8 + 0.2 * np.sin(2 * np.pi * 13 * tt)) * 0.6 + low) * env
    for k in range(170):
        at = rng.beta(1.6, 2.2) * 2.0
        n = int(rng.uniform(0.02, 0.09) * SR)
        ring = np.sin(2 * np.pi * rng.uniform(2600, 7800) * np.arange(n) / SR) * np.exp(-np.arange(n) / (n / 5))
        place(y, ring * rng.uniform(0.03, 0.17), at)
    for k in range(26):
        n = int(0.014 * SR)
        crack = fft_filter(rng.standard_normal(n * 4), 1200, 7000)[:n] * np.exp(-np.arange(n) / (0.0035 * SR))
        place(y, crack * rng.uniform(0.2, 0.55), rng.uniform(0.25, 2.0))
    return reverb(np.tanh(1.3 * y), 1.1, 0.2)[: len(tt)] * np.clip((dur - tt) / 0.3, 0, 1)


def dragon_fall():
    """Shot out of the sky: a scream that breaks and drops, the wind tearing past."""
    dur = 2.3
    tt = t(dur)
    pitch = np.interp(tt, [0, 0.22, 0.7, 1.3, dur], [150, 300, 250, 160, 62])
    y = throat(beast(pitch, dur, 24, 0.6), [(420, 170, 1), (1050, 330, 1.1), (2300, 700, 0.7)])
    y = np.tanh(1.8 * y / np.abs(y).max()) * np.interp(tt, [0, 0.05, 1.2, 1.9, dur], [0, 1, 0.8, 0.35, 0.1])
    wind = fft_filter(rng.standard_normal(len(tt)), 200, 2400) * np.interp(tt, [0, 1.8, dur], [0, 0.55, 0.7])
    return reverb(y + wind, 1.8, 0.3)[: len(tt)] * np.clip((dur - tt) / 0.12, 0, 1)


def dragon_crash():
    """Tons of ice into the snow: the blow, the slide, trees going, the ground settling."""
    dur = 3.0
    tt = t(dur)
    boom = np.sin(2 * np.pi * np.cumsum(58 * np.exp(-tt * 4.5) + 27) / SR) * np.exp(-tt * 2.6) * 1.5
    crack = fft_filter(rng.standard_normal(len(tt)), 300, 6000) * np.exp(-tt * 16) * 1.2
    slide = fft_filter(rng.standard_normal(len(tt)), 160, 3400) * np.interp(tt, [0, 0.08, 0.5, 1.5, 2.2], [0, 0.9, 0.65, 0.18, 0])
    y = boom + crack + slide
    for k in range(34):
        n = int(rng.uniform(0.012, 0.05) * SR)
        chip = fft_filter(rng.standard_normal(n * 4), 700, 6500)[:n] * np.exp(-np.arange(n) / (n / 5))
        place(y, chip * rng.uniform(0.25, 0.9) * np.exp(-k / 26), rng.beta(1.2, 2.6) * 1.9)
    return reverb(np.tanh(1.4 * y), 1.9, 0.26)[: len(tt)] * np.clip((dur - tt) / 0.5, 0, 1)


def dragon_shatter():
    """The whole beast going to pieces: one deep crack, then a rain of ice."""
    dur = 3.0
    tt = t(dur)
    y = np.sin(2 * np.pi * np.cumsum(90 * np.exp(-tt * 7) + 34) / SR) * np.exp(-tt * 4.5) * 1.2
    y += fft_filter(rng.standard_normal(len(tt)), 900, 9500) * np.exp(-tt * 13) * 1.1
    for k in range(260):
        at = 0.02 + rng.beta(1.1, 3.2) * 2.3
        n = int(rng.uniform(0.03, 0.22) * SR)
        f = rng.uniform(1500, 7600)
        ring = sum(np.sin(2 * np.pi * f * m * np.arange(n) / SR + m) / m for m in (1, 2.32, 3.9)) * np.exp(-np.arange(n) / (n / 6))
        place(y, ring * rng.uniform(0.03, 0.2) * np.exp(-at * 0.8), at)
    return reverb(np.tanh(1.2 * y), 2.0, 0.3)[: len(tt)] * np.clip((dur - tt) / 0.6, 0, 1)


def dragon_hit(variant):
    """A bullet on its scales: a glassy crack."""
    dur = 0.3
    tt = t(dur)
    f = 2300 + 520 * variant
    y = fft_filter(rng.standard_normal(len(tt)), 1200, 8000) * np.exp(-tt * 75) * 0.9
    y += sum(np.sin(2 * np.pi * f * m * tt + m) / m for m in (1, 1.71, 2.9)) * np.exp(-tt * 26) * 0.34
    y += np.sin(2 * np.pi * 210 * tt) * np.exp(-tt * 40) * 0.5
    return y * np.clip((dur - tt) / 0.05, 0, 1)


def crystals(y, count, first, last, loud, low=2400, high=8200, wrap=False):
    """ice ringing in the air, a splinter here and there"""
    for k in range(count):
        n = int(rng.uniform(0.02, 0.1) * SR)
        ring = np.sin(2 * np.pi * rng.uniform(low, high) * np.arange(n) / SR) * np.exp(-np.arange(n) / (n / 5))
        ring *= rng.uniform(0.2, 1) * loud
        at = int(rng.uniform(first, last) * SR)
        if wrap:
            y[(at + np.arange(n)) % len(y)] += ring
        else:
            place(y, ring, at / SR)
    return y


def crackle(y, times, loud, wrap=False):
    """ice giving way: short hard ticks at the given seconds"""
    for at in times:
        n = int(rng.uniform(0.006, 0.02) * SR)
        tick = fft_filter(rng.standard_normal(n * 4), 1400, 8500)[:n] * np.exp(-np.arange(n) / (n / 4)) * rng.uniform(0.3, 1) * loud
        i = int(at * SR)
        if wrap:
            y[(i + np.arange(n)) % len(y)] += tick
        else:
            place(y, tick, at)
    return y


def frostmaw_start():
    """The jaws open: a growl, and the cold comes out."""
    dur = 0.75
    tt = t(dur)
    growl = throat(beast(np.interp(tt, [0, 0.12, dur], [120, 172, 104]), dur, 41, 0.5), [(360, 150, 1), (900, 300, 0.8), (2100, 700, 0.4)])
    growl = np.tanh(2 * growl / np.abs(growl).max()) * np.interp(tt, [0, 0.03, 0.2, dur], [0, 1, 0.55, 0])
    gush = fft_filter(rng.standard_normal(len(tt)), 420, 9500) * np.interp(tt, [0, 0.05, 0.12, 0.3, dur], [0, 0.25, 1.15, 0.7, 0])
    thump = np.sin(2 * np.pi * np.cumsum(120 * np.exp(-tt * 16) + 46) / SR) * np.exp(-tt * 9) * 0.9
    y = crystals(growl * 0.55 + gush * 0.8 + thump, 26, 0.08, 0.5, 0.16)
    return reverb(np.tanh(1.3 * y), 0.7, 0.14)[: len(tt)] * np.clip((dur - tt) / 0.2, 0, 1)


def frostmaw_loop():
    """And keeps coming: a jet of freezing air with a beast's rasp in it, crystals ringing all the way."""
    s = 2.4
    tt = t(s)
    turns = lambda n, p=0.0: np.sin(2 * np.pi * n * tt / s + p)
    jet = loop_noise(s, 420, 9000, 1.0) * (0.78 + 0.13 * turns(31) + 0.09 * turns(43, 1.1))
    body = loop_noise(s, 160, 900, 0.9) * (0.8 + 0.2 * turns(19, 0.4))
    low = loop_noise(s, 45, 180, 1.0)
    f0 = round(92 * s) / s
    rasp = sum(np.sin(2 * np.pi * f0 * h * tt + h * 1.3 + 0.35 * turns(5, h)) * np.exp(-(((f0 * h - 520) / 420) ** 2)) for h in range(1, 18))
    rasp = np.tanh(1.8 * rasp / np.abs(rasp).max()) * (0.65 + 0.35 * turns(26, 0.7))
    y = jet * 0.75 + body * 0.55 + low * 0.55 + rasp * 0.2
    crystals(y, 74, 0, s, 0.13, wrap=True)
    return crackle(y, rng.uniform(0, s, 22), 0.4, wrap=True)


def frostmaw_end():
    """The jaws shut on it; what it froze keeps ticking."""
    dur = 1.0
    tt = t(dur)
    hiss = fft_filter(rng.standard_normal(len(tt)), 700, 7500) * np.interp(tt, [0, 0.05, 0.28, dur], [0.85, 0.6, 0.12, 0])
    clack = fft_filter(rng.standard_normal(len(tt)), 500, 4200) * np.exp(-np.abs(tt - 0.1) * 110) * 1.1
    clack += np.sin(2 * np.pi * 190 * tt) * np.exp(-np.clip(tt - 0.1, 0, None) * 38) * (tt > 0.1) * 0.8
    y = crackle(hiss + clack, 0.12 + rng.beta(1, 2.4, 22) * 0.75, 0.42)
    crystals(y, 16, 0.12, 0.7, 0.14)
    return reverb(y, 0.8, 0.18)[: len(tt)] * np.clip((dur - tt) / 0.25, 0, 1)


def swept(x, centre, wide):
    """only what lies around a pitch that moves: `centre` in Hz for every sample, `wide` in octaves"""
    size, hop = 2048, 512
    window = np.hanning(size)
    f = np.fft.rfftfreq(size, 1 / SR)
    padded = np.concatenate([np.zeros(size), x, np.zeros(size)])
    out = np.zeros(len(padded))
    for i in range(0, len(padded) - size, hop):
        c = centre[min(max(i + size // 2 - size, 0), len(x) - 1)]
        keep = np.exp(-(np.log2(np.maximum(f, 1) / c) / wide) ** 2)
        out[i : i + size] += np.fft.irfft(np.fft.rfft(padded[i : i + size] * window) * keep, size) * window
    return out[size : size + len(x)] / 1.5


def frostmaw_reload():
    """It breathes in, twice, the second time to the bottom of its lungs, and snaps its jaws."""
    dur = 2.7
    tt = t(dur)
    y = np.zeros(len(tt))
    for start, end, top, loud in ((0.12, 0.95, 1500, 0.6), (1.05, 2.3, 2600, 1.0)):
        u = np.clip((tt - start) / (end - start), 0, 1)
        on = np.sin(np.pi * u**1.5) ** 1.4 * (u > 0) * (u < 1)
        # drawn in between the teeth: the whistle climbs as the lungs fill
        breath = swept(rng.standard_normal(len(tt)), 340 * (top / 340) ** u, 0.55)
        y += breath / np.abs(breath).max() * on * loud * 1.1
        rasp = throat(beast(np.interp(u, [0, 1], [74, 132]), dur, 43 + int(start * 10), 0.7), [(300, 130, 1), (820, 260, 0.6)])
        y += rasp / np.abs(rasp).max() * on * loud * 0.26
    n = int(0.3 * SR)
    snap = fft_filter(rng.standard_normal(n * 2), 500, 5200)[:n] * np.exp(-np.arange(n) / (0.012 * SR)) * 1.5
    snap += np.sin(2 * np.pi * 165 * np.arange(n) / SR) * np.exp(-np.arange(n) / (0.03 * SR)) * 1.1
    place(y, snap, 2.36)
    crackle(y, 2.38 + rng.uniform(0, 0.2, 7), 0.4)
    crystals(y, 18, 1.4, 2.3, 0.1)
    return reverb(np.tanh(1.2 * y), 0.6, 0.14)[: len(tt)] * np.clip((dur - tt) / 0.12, 0, 1)


def frostmaw_switch():
    """It wakes up in your hands: a short growl."""
    dur = 0.8
    tt = t(dur)
    y = throat(beast(np.interp(tt, [0, 0.2, 0.5, dur], [70, 104, 90, 62]), dur, 47, 0.45), [(280, 130, 1), (740, 240, 0.9), (1900, 600, 0.35)])
    y = np.tanh(2.1 * y / np.abs(y).max()) * np.interp(tt, [0, 0.08, 0.45, dur], [0, 1, 0.75, 0])
    y += fft_filter(rng.standard_normal(len(tt)), 500, 4500) * np.interp(tt, [0, 0.1, 0.4, dur], [0, 0.22, 0.12, 0])
    return reverb(crystals(y, 9, 0.1, 0.6, 0.1), 0.6, 0.14)[: len(tt)] * np.clip((dur - tt) / 0.2, 0, 1)


def freeze_solid():
    """Somebody freezes over: cracks race together, faster and faster, and shut with a bang."""
    dur = 1.1
    tt = t(dur)
    y = fft_filter(rng.standard_normal(len(tt)), 900, 8000) * np.interp(tt, [0, 0.2, 0.24, 0.3, 0.55, dur], [0.05, 0.5, 0.9, 0.07, 0.01, 0])
    crackle(y, 0.22 * (1 - rng.beta(1.0, 2.6, 46)), 0.8)
    hard = np.clip(tt - 0.22, 0, None)
    on = tt > 0.22
    y += np.sin(2 * np.pi * np.cumsum(150 * np.exp(-hard * 26) + 52) / SR) * np.exp(-hard * 11) * on * 1.2
    for f, loud, die in ((1870, 0.5, 9), (2790, 0.42, 11), (4210, 0.3, 14), (6350, 0.18, 19)):
        y += np.sin(2 * np.pi * f * tt) * np.exp(-hard * die) * on * loud * 0.6
    crackle(y, 0.26 + rng.beta(1, 3, 14) * 0.6, 0.3)
    return reverb(np.tanh(1.3 * y), 0.9, 0.2)[: len(tt)] * np.clip((dur - tt) / 0.3, 0, 1)


def ice_burst():
    """The block bursts: one crack through all of it, and the pieces fly."""
    dur = 1.2
    tt = t(dur)
    y = fft_filter(rng.standard_normal(len(tt)), 700, 9500) * np.exp(-tt * 24) * 1.3
    y += np.sin(2 * np.pi * np.cumsum(170 * np.exp(-tt * 20) + 60) / SR) * np.exp(-tt * 13)
    crackle(y, rng.beta(1, 4, 34) * 0.8, 0.8)
    crystals(y, 70, 0.02, 0.75, 0.24, 1700, 7400)
    return reverb(np.tanh(1.3 * y), 1.0, 0.2)[: len(tt)] * np.clip((dur - tt) / 0.35, 0, 1)


def ice_floe(variant):
    """Water freezing over in one go: the ice sings, the way a lake does, and creaks."""
    dur = 0.85
    tt = t(dur)
    top = (1500, 1180)[variant]
    sing = np.sin(2 * np.pi * np.cumsum(top * np.exp(-tt * 13) + 210 - 40 * variant) / SR) * np.exp(-tt * 7) * 0.5
    y = sing + fft_filter(rng.standard_normal(len(tt)), 600, 6500) * np.interp(tt, [0, 0.03, 0.25, dur], [0, 0.55, 0.16, 0])
    crackle(y, rng.beta(1, 2.2, 30) * 0.6, 0.55)
    return reverb(crystals(y, 14, 0.05, 0.5, 0.12), 0.8, 0.2)[: len(tt)] * np.clip((dur - tt) / 0.25, 0, 1)


def exhaust_note(f):
    """How loud each part of a two-stroke's note is: a chesty body, the pipe, and a buzz on top."""
    body = np.exp(-(((f - 150) / 90) ** 2))
    pipe = 0.75 * np.exp(-(((f - 430) / 160) ** 2))
    buzz = 0.32 * np.exp(-(((f - 1250) / 520) ** 2))
    return body + pipe + buzz + 0.1 * (80 / np.maximum(f, 40)) ** 0.5


def sled_engine():
    """A two-stroke twin in the middle of its range; the game speeds it up and slows it down."""
    s = 2.4
    tt = t(s)
    f0 = round(88 * s) / s
    y = np.zeros(len(tt))
    # two cylinders that are not quite alike: the half orders give it its burble
    for h in range(1, 64):
        f = f0 * h / 2
        amp = exhaust_note(f) * (0.45 if h % 2 else 1.0)
        wobble = 1 + 0.22 * np.sin(2 * np.pi * int(rng.integers(2, 9)) * tt / s + rng.uniform(0, 6))
        y += amp * wobble * np.sin(2 * np.pi * f * tt + rng.uniform(0, 6.28))
    y /= np.abs(y).max()
    y = np.tanh(2.2 * y)
    fire = np.clip(np.cos(2 * np.pi * f0 * tt), 0, 1) ** 5
    y += loop_noise(s, 700, 7000, 0.9) * fire * 0.55
    y += loop_noise(s, 90, 420, 0.18)
    return y


def sled_slide():
    """The track and the skis cutting snow: a hiss with body, for speed and for drifts."""
    s = 3.0
    tt = t(s)
    hiss = loop_noise(s, 900, 8500, 1.0) * (0.75 + 0.25 * np.sin(2 * np.pi * 7 * tt / s) * np.sin(2 * np.pi * 4 * tt / s + 1))
    grit = np.clip(loop_noise(s, 1500, 6000, 1.0), 0.35, 1) - 0.35
    return hiss * 0.8 + grit * 0.9 + loop_noise(s, 120, 500, 0.5)


def sled_start():
    """One pull of the cord, the engine catches, one blip of the throttle."""
    dur = 1.25
    tt = t(dur)
    pull = fft_filter(rng.standard_normal(len(tt)), 700, 4500) * (0.5 + 0.5 * np.sign(np.sin(2 * np.pi * 46 * tt)))
    pull *= np.clip(tt / 0.03, 0, 1) * np.clip((0.26 - tt) / 0.06, 0, 1) * 0.7
    rev = np.clip((tt - 0.24) / 0.16, 0, 1)
    f = 34 + 88 * rev * np.exp(-np.clip(tt - 0.42, 0, None) * 2.6) + 20 * rev
    phase = 2 * np.pi * np.cumsum(f) / SR
    note = sum(exhaust_note(80 * h / 2) * (0.45 if h % 2 else 1) * np.sin(phase * h / 2 + h * 1.7) for h in range(1, 40))
    note = np.tanh(2.4 * note / np.abs(note).max())
    note += fft_filter(rng.standard_normal(len(tt)), 700, 6000) * np.clip(np.cos(phase), 0, 1) ** 4 * 0.5
    note *= np.clip((tt - 0.22) / 0.07, 0, 1) * np.clip((dur - tt) / 0.4, 0, 1)
    return reverb(pull + note, 0.4, 0.1)[: len(tt)]


def sled_crash(variant):
    """Into something solid: a thud, plastic cracking, a rattle of metal."""
    dur = 0.75
    tt = t(dur)
    thud = np.sin(2 * np.pi * np.cumsum((92 - 14 * variant) * np.exp(-tt * 13) + 40) / SR) * np.exp(-tt * 11)
    crack = fft_filter(rng.standard_normal(len(tt)), 700, 6500) * np.exp(-tt * 34) * 0.9
    y = thud * 1.1 + crack
    for start, freq in ((0.02, 640), (0.09, 910), (0.17, 540), (0.26, 1180)):
        freq *= 1 + 0.12 * variant + rng.uniform(-0.04, 0.04)
        ring = t(0.24)
        clank = sum(np.sin(2 * np.pi * freq * m * ring + m) / (k + 1) for k, m in enumerate((1, 2.41, 3.87, 5.2)))
        place(y, clank * np.exp(-ring * 26) * rng.uniform(0.12, 0.26), start + rng.uniform(0, 0.03))
    for k in range(7):
        n = int(0.02 * SR)
        chip = fft_filter(rng.standard_normal(n * 4), 1500, 7000)[:n] * np.exp(-np.arange(n) / (0.004 * SR))
        place(y, chip * rng.uniform(0.2, 0.5), rng.uniform(0.05, 0.4))
    return reverb(y, 0.5, 0.12)[: len(tt)]


def clank(freq, dur, decay, modes=(1, 2.41, 3.87, 5.2)):
    """steel on steel"""
    tt = t(dur)
    return sum(np.sin(2 * np.pi * freq * m * tt + m) / (k + 1) for k, m in enumerate(modes)) * np.exp(-tt * decay)


def diesel(f, seed=5, knock=1.0):
    """A big six-cylinder diesel following a curve of firing frequencies: a chug low in the chest, and its knock."""
    r = np.random.default_rng(seed)
    phase = np.cumsum(f) / SR
    # no two cylinders fire alike
    six = r.uniform(0.72, 1.18, 6)
    nth = np.floor(phase).astype(int)
    part = phase - nth
    strong = six[nth % 6]
    y = np.zeros(len(f))
    for h in range(1, 26):
        at = f * h
        amp = np.exp(-(((at - 85) / 55) ** 2)) + 0.6 * np.exp(-(((at - 240) / 110) ** 2)) + 0.16 * np.exp(-(((at - 620) / 260) ** 2))
        y += amp * np.sin(2 * np.pi * h * phase + h * 1.3)
    y = np.tanh(1.7 * y / np.abs(y).max()) * (0.75 + 0.25 * strong)
    rattle = fft_filter(r.standard_normal(len(f)), 700, 4200)
    return y + knock * rattle * np.exp(-part * 11) * strong * 0.42


def cat_engine():
    """The Snowcat's diesel, a little above idling; the game winds it up and down."""
    s = 3.0
    tt = t(s)
    # (a whole number of all six cylinders, so the end meets the start)
    f = np.full(len(tt), 6 * round(33 * s / 6) / s)
    y = diesel(f)
    whine = np.sin(2 * np.pi * round(1870 * s) / s * tt) * (0.6 + 0.4 * np.sin(2 * np.pi * 3 * tt / s))
    return y + 0.028 * whine + loop_noise(s, 60, 300, 0.16)


def cat_tread():
    """Belts of steel bars going round: each bar bites the snow, some of them squeal."""
    s = 2.4
    y = loop_noise(s, 180, 1500, 0.12)
    n = 26
    for k in range(n):
        at = (k + 0.18 * (k % 2)) * s / n
        d = t(0.11)
        crunch = fft_filter(rng.standard_normal(len(d)), 220, 2600) * np.exp(-d * 48)
        hit = clank(rng.uniform(330, 520), 0.11, 55, (1, 1.83, 2.9, 4.4)) * rng.uniform(0.18, 0.34)
        place_round(y, crunch * 0.95 + hit, at)
        if k % 9 == 4:
            q = t(0.16)
            squeal = np.sin(2 * np.pi * np.cumsum(np.interp(q, [0, 0.08, 0.16], [980, 1240, 1080])) / SR)
            place_round(y, squeal * np.sin(np.pi * q / 0.16) ** 2 * 0.07, at)
    return y


def cat_turret():
    """The turret's motor coming round."""
    s = 1.2
    tt = t(s)
    f0 = round(172 * s) / s
    y = sum(np.sin(2 * np.pi * f0 * h * tt + h) / h ** 1.15 for h in range(1, 12))
    mesh = np.sin(2 * np.pi * round(1390 * s) / s * tt) * (0.6 + 0.4 * np.sin(2 * np.pi * round(43 * s) / s * tt))
    return y * 0.5 + mesh * 0.3 + loop_noise(s, 900, 5200, 0.12)


def cat_start():
    """The starter turns it over three times, it catches, and settles down."""
    dur = 2.1
    tt = t(dur)
    crank = fft_filter(rng.standard_normal(len(tt)), 500, 3200) * 0.4 + np.sign(np.sin(2 * np.pi * 95 * tt)) * 0.16
    crank *= 0.35 + 0.65 * np.clip(np.sin(2 * np.pi * 6.4 * tt - 0.6), 0, 1)
    crank *= np.clip(tt / 0.02, 0, 1) * np.clip((0.56 - tt) / 0.06, 0, 1)
    f = np.interp(tt, [0, 0.45, 0.62, 0.85, 1.4, dur], [12, 14, 30, 58, 38, 34])
    run = diesel(f, 9, 1.25) * np.interp(tt, [0, 0.46, 0.56, 1.0, 1.5, dur], [0, 0, 0.9, 1, 0.65, 0])
    return reverb(fft_filter(crank, 60, 4000) + run, 0.6, 0.1)[: len(tt)]


def cat_fire():
    """The cannon: air let go behind a snowball the size of a person, down a steel tube."""
    dur = 1.25
    tt = t(dur)
    thump = np.sin(2 * np.pi * np.cumsum(120 * np.exp(-tt * 17) + 44) / SR) * np.exp(-tt * 6.5) * 1.5
    air = fft_filter(rng.standard_normal(len(tt)), 140, 1900) * np.clip(tt / 0.004, 0, 1) * np.exp(-tt * 15) * 1.5
    tube = clank(176, dur, 13, (1, 2.02, 3.05, 4.1)) * 0.5 * np.clip(tt / 0.006, 0, 1)
    hiss = fft_filter(rng.standard_normal(len(tt)), 2300, 9500) * np.exp(-tt * 7) * np.clip(tt / 0.03, 0, 1) * 0.2
    return reverb(np.tanh(1.7 * (thump + air + tube)) + hiss, 1.3, 0.2)[: len(tt)] * np.clip((dur - tt) / 0.3, 0, 1)


def cat_load():
    """The next one rolls in: a breath of air, a heavy catch, a click."""
    dur = 0.62
    tt = t(dur)
    y = fft_filter(rng.standard_normal(len(tt)), 1800, 7000) * np.interp(tt, [0, 0.03, 0.12, 0.2], [0, 0.4, 0.22, 0])
    roll = fft_filter(rng.standard_normal(len(tt)), 120, 700) * np.interp(tt, [0.04, 0.12, 0.25, 0.28], [0, 0.6, 0.8, 0])
    y = y + roll
    place(y, clank(236, 0.3, 27) * 0.75 + np.sin(2 * np.pi * 84 * t(0.3)) * np.exp(-t(0.3) * 30) * 0.9, 0.27)
    place(y, clank(940, 0.1, 85) * 0.35, 0.44)
    return reverb(y, 0.4, 0.1)[: len(tt)]


def cat_ball():
    """The snowball coming down: a heavy whump, and packed snow flying everywhere."""
    dur = 1.3
    tt = t(dur)
    y = np.sin(2 * np.pi * np.cumsum(80 * np.exp(-tt * 14) + 40) / SR) * np.exp(-tt * 8) * 1.4
    y += fft_filter(rng.standard_normal(len(tt)), 260, 3600) * np.exp(-tt * 13) * 1.1
    for k in range(90):
        n = int(rng.uniform(0.006, 0.03) * SR)
        grain = fft_filter(rng.standard_normal(n * 4), 700, 6200)[:n] * np.exp(-np.arange(n) / (n / 4))
        at = rng.beta(1.1, 3) * 0.9
        place(y, grain * rng.uniform(0.12, 0.55) * np.exp(-at * 2.2), at)
    for k in range(9):
        place(y, bell(rng.uniform(2600, 5600), 0.3, 0.045), rng.uniform(0.02, 0.5))
    return reverb(np.tanh(1.3 * y), 0.9, 0.16)[: len(tt)] * np.clip((dur - tt) / 0.3, 0, 1)


def cat_boom():
    """The Snowcat blowing up: the tank, then plates and bars coming down one after another."""
    dur = 3.4
    tt = t(dur)
    y = np.sin(2 * np.pi * np.cumsum(66 * np.exp(-tt * 5) + 25) / SR) * np.exp(-tt * 2.4) * 1.6
    y += fft_filter(rng.standard_normal(len(tt)), 90, 3000) * (np.exp(-tt * 7) * 1.5 + 0.3 * np.exp(-tt * 1.7))
    y += fft_filter(rng.standard_normal(len(tt)), 2500, 9000) * np.exp(-tt * 22) * 0.8
    y = np.tanh(1.6 * y)
    for k in range(17):
        at = 0.35 + rng.beta(1.2, 2) * 2.2
        place(y, clank(rng.uniform(190, 900), 0.5, rng.uniform(9, 24)) * rng.uniform(0.07, 0.24), at)
    return reverb(y, 2.2, 0.26)[: len(tt)] * np.clip((dur - tt) / 0.6, 0, 1)


def curve(points, dur):
    """a smooth line through (second, value) points"""
    tt = t(dur)
    at, values = zip(*points)
    y = np.interp(tt, at, values)
    # rounded corners
    w = max(3, int(0.012 * SR))
    return np.convolve(np.pad(y, w, mode="edge"), np.ones(w) / w, "same")[w:-w]


def dog_voice(pitch, formants, hoarse=0.25, tilt=0.8, jitter=0.012):
    """
    A dog's voice that follows a curve of pitches: the folds buzz, the mouth (formants: centre,
    width and strength, each a number or a curve) colours it, air hisses past.
    """
    n = len(pitch)
    wander = fft_filter(rng.standard_normal(n), 2, 45)
    f = pitch * (1 + jitter * wander / (np.abs(wander).max() or 1))
    phase = 2 * np.pi * np.cumsum(f) / SR
    out = np.zeros(n)
    for h in range(1, 30):
        fh = f * h
        amp = sum(a * np.exp(-(((fh - c) / w) ** 2)) for c, w, a in formants) + 0.03
        out += amp / h**tilt * np.clip((11000 - fh) / 3000, 0, 1) * np.sin(phase * h + 0.7 * h * h)
    air = throat(rng.standard_normal(n), [(float(np.mean(c)), float(np.mean(w)) * 1.6, float(np.mean(a))) for c, w, a in formants])
    air *= 0.35 + 0.65 * np.clip(np.sin(phase), 0, 1)
    return out / (np.abs(out).max() or 1) + hoarse * air / (np.abs(air).max() or 1)


def outdoors(y, tail=0.7, wet=0.16):
    """in the open, over snow: hardly any echo, and that a dull one"""
    return reverb(np.concatenate([y, np.zeros(int(0.12 * SR))]), tail, wet)


def husky_bark(variant):
    """One bark: the pitch jumps up and falls again while the mouth opens and shuts."""
    k = (1.0, 1.13, 0.9)[variant]
    dur = (0.2, 0.17, 0.23)[variant]
    x = t(dur) / dur
    pitch = curve([(0, 250 * k), (0.16 * dur, 545 * k), (0.4 * dur, 500 * k), (dur, 265 * k)], dur)
    open_ = np.sin(np.pi * np.clip(x * 1.05, 0, 1)) ** 0.6
    mouth = [(430 + 560 * open_, 260, 1.0), (1250 + 520 * open_, 380, 0.75), (2750, 520, 0.38), (4100, 800, 0.16)]
    y = dog_voice(pitch, mouth, hoarse=0.55, tilt=0.45, jitter=0.05)
    y *= np.clip(x / 0.045, 0, 1) * np.clip((1 - x) / 0.55, 0, 1) ** 1.3
    # the chest behind it
    y += 0.55 * np.sin(2 * np.pi * np.cumsum(pitch * 0.5) / SR) * np.exp(-x * 5)
    return outdoors(np.tanh(y * 1.9), 0.9, 0.2)


def husky_yip():
    """Two bright little yips: look what I have, or hello."""
    out = np.zeros(int(0.5 * SR))
    for start, k in ((0.0, 1.0), (0.17, 1.16)):
        dur = 0.11
        x = t(dur) / dur
        pitch = curve([(0, 620 * k), (0.03, 1080 * k), (0.06, 1010 * k), (dur, 700 * k)], dur)
        y = dog_voice(pitch, [(1100, 420, 1.0), (2400, 600, 0.5), (3900, 800, 0.2)], hoarse=0.2, tilt=0.9, jitter=0.02)
        place(out, y * np.clip(x / 0.08, 0, 1) * np.clip((1 - x) / 0.5, 0, 1), start)
    return outdoors(out, 0.6, 0.14)


def husky_talk():
    """What a husky says when you pet it: a happy a-woo-woo."""
    dur = 0.95
    x = t(dur)
    pitch = curve([(0, 340), (0.14, 520), (0.3, 420), (0.46, 640), (0.62, 470), (0.74, 560), (dur, 380)], dur)
    mouth = curve([(0, 480), (0.12, 930), (0.3, 520), (0.45, 980), (0.62, 540), (0.74, 860), (dur, 450)], dur)
    y = dog_voice(pitch, [(mouth, 230, 1.0), (mouth * 0.7 + 720, 330, 0.55), (2600, 500, 0.16)], hoarse=0.14, tilt=0.9, jitter=0.02)
    loud = curve([(0, 0), (0.06, 1), (0.28, 0.55), (0.42, 1), (0.62, 0.6), (0.72, 0.85), (dur, 0)], dur)
    return outdoors(y * loud, 0.6, 0.14)


def husky_howl():
    """Long and high over the snow, falling away at the end."""
    dur = 3.1
    x = t(dur)
    pitch = curve([(0, 300), (0.28, 505), (0.6, 640), (1.0, 668), (1.9, 652), (2.45, 560), (dur, 400)], dur)
    pitch *= 1 + 0.009 * np.sin(2 * np.pi * 5.1 * x) * np.clip((x - 0.7) / 0.6, 0, 1)
    # from an open "a" to a round "oo"
    first = curve([(0, 760), (0.4, 720), (0.9, 610), (dur, 480)], dur)
    y = dog_voice(pitch, [(first, 240, 1.0), (first + 520, 260, 0.35), (2500, 420, 0.07)], hoarse=0.07, tilt=1.15, jitter=0.008)
    y *= curve([(0, 0), (0.12, 0.6), (0.5, 0.95), (1.4, 1), (2.3, 0.72), (dur, 0)], dur)
    return reverb(np.concatenate([y, np.zeros(int(0.4 * SR))]), 2.6, 0.36)


def husky_whine():
    """Its friend does not get up."""
    dur = 1.15
    x = t(dur)
    pitch = curve([(0, 820), (0.18, 1130), (0.5, 1050), (0.62, 930), (0.78, 1190), (dur, 860)], dur)
    pitch *= 1 + 0.014 * np.sin(2 * np.pi * 8.5 * x)
    y = dog_voice(pitch, [(1050, 380, 1.0), (3100, 700, 0.18)], hoarse=0.1, tilt=1.4, jitter=0.012)
    y *= curve([(0, 0), (0.1, 0.8), (0.45, 0.6), (0.6, 0.15), (0.72, 0.9), (dur, 0)], dur)
    return outdoors(y, 0.9, 0.2)


def husky_pant():
    """Tongue out, pleased with itself."""
    dur = 1.9
    out = np.zeros(int(dur * SR))
    for i in range(9):
        out_ = i % 2 == 0
        n = int(0.15 * SR)
        x = np.arange(n) / n
        puff = fft_filter(rng.standard_normal(n), 600 if out_ else 1300, 2700 if out_ else 4300)
        puff /= np.abs(puff).max()
        place(out, puff * np.sin(np.pi * x) ** 1.4 * (0.95 if out_ else 0.55) * rng.uniform(0.85, 1), 0.03 + i * 0.196)
    return out * curve([(0, 0.7), (0.3, 1), (1.2, 0.85), (dur, 0)], dur)


def husky_dig():
    """Both front paws going through frozen snow, eleven times a second."""
    dur = 2.4
    out = np.zeros(int(dur * SR))
    at, i = 0.02, 0
    while at < dur - 0.16:
        n = int(rng.uniform(0.055, 0.08) * SR)
        x = np.arange(n) / n
        paw = 1.0 if i % 2 else 0.88
        scratch = fft_filter(rng.standard_normal(n), 1500 * paw, 6200) * np.sin(np.pi * x**0.6) ** 1.5
        crunch = fft_filter(rng.standard_normal(n), 260, 900 * paw) * np.exp(-x * 5)
        place(out, (scratch / np.abs(scratch).max() * 0.6 + crunch / np.abs(crunch).max() * 0.8) * rng.uniform(0.7, 1), at)
        # what it throws lands behind it
        fall = fft_filter(rng.standard_normal(n * 2), 700, 3400) * np.exp(-np.arange(n * 2) / n * 2.5)
        place(out, fall / np.abs(fall).max() * 0.16, at + 0.05)
        at += 1 / 11 * rng.uniform(0.9, 1.1)
        i += 1
    return out * curve([(0, 0.6), (0.3, 1), (2.0, 1), (dur, 0)], dur)


def bunker_loop():
    s = 6.0
    tt = t(s)
    hum = loop_tone([(60, 1), (120, 0.4), (180, 0.2)], s, 0.25)
    air = loop_noise(s, 60, 900, 0.25)
    y = hum + air
    for beat in (1.0, 4.0):
        place(y, np.sin(2 * np.pi * 1200 * t(0.08)) * 0.15, beat)
    return y


if __name__ == "__main__":
    import sys

    if sys.argv[1:] == ["drop"]:
        write_loop(sleigh_bells(), os.path.join(AUDIO, "sfx", "sleigh_bells_01.wav"))
        write_loop(drop_wind(), os.path.join(AUDIO, "sfx", "drop_wind_01.wav"))
        write_mp3(drop_jump(), os.path.join(AUDIO, "sfx", "drop_jump_01.mp3"), "96k")
        write_mp3(chute_open(), os.path.join(AUDIO, "sfx", "chute_open_01.mp3"), "96k")
        write_mp3(drop_land(), os.path.join(AUDIO, "sfx", "drop_land_01.mp3"), "96k")
        sys.exit()
    if sys.argv[1:] == ["watch"]:
        write_mp3(watch_wipe(), os.path.join(AUDIO, "ui", "watch_wipe_01.mp3"), "96k")
        sys.exit()
    if sys.argv[1:] == ["sled"]:
        write_loop(sled_engine(), os.path.join(AUDIO, "sfx", "sled_engine_01.wav"))
        write_loop(sled_slide(), os.path.join(AUDIO, "sfx", "sled_slide_01.wav"))
        write_mp3(sled_start(), os.path.join(AUDIO, "sfx", "sled_start_01.mp3"), "96k")
        for v in (0, 1):
            write_mp3(sled_crash(v), os.path.join(AUDIO, "sfx", f"sled_crash_0{v + 1}.mp3"), "96k")
        sys.exit()
    if sys.argv[1:] == ["cat"]:
        for name, sound in (("engine", cat_engine()), ("tread", cat_tread()), ("turret", cat_turret())):
            write_loop(sound, os.path.join(AUDIO, "sfx", f"cat_{name}_01.wav"))
        for name, sound in (
            ("start", cat_start()),
            ("fire", cat_fire()),
            ("load", cat_load()),
            ("ball", cat_ball()),
            ("boom", cat_boom()),
        ):
            write_mp3(sound, os.path.join(AUDIO, "sfx", f"cat_{name}_01.mp3"), "96k")
        sys.exit()
    if sys.argv[1:] == ["husky"]:
        for v in (0, 1, 2):
            write_mp3(husky_bark(v), os.path.join(AUDIO, "sfx", f"husky_bark_0{v + 1}.mp3"), "96k")
        for name, sound in (
            ("yip_01", husky_yip()),
            ("yip_02", husky_talk()),
            ("howl_01", husky_howl()),
            ("whine_01", husky_whine()),
            ("pant_01", husky_pant()),
            ("dig_01", husky_dig()),
        ):
            write_mp3(sound, os.path.join(AUDIO, "sfx", f"husky_{name}.mp3"), "96k")
        sys.exit()
    if sys.argv[1:] == ["frostmaw"]:
        for name, sound in (("breath", frostmaw_start()), ("breath_end", frostmaw_end()), ("reload", frostmaw_reload()), ("switch", frostmaw_switch())):
            write_mp3(sound, os.path.join(AUDIO, "guns", f"frostmaw_{name}_01.mp3"), "96k")
        write_loop(frostmaw_loop(), os.path.join(AUDIO, "sfx", "frostmaw_breath_loop_01.wav"))
        for name, sound in (("freeze_solid_01", freeze_solid()), ("ice_shatter_02", ice_burst()), ("ice_floe_01", ice_floe(0)), ("ice_floe_02", ice_floe(1))):
            write_mp3(sound, os.path.join(AUDIO, "sfx", f"{name}.mp3"), "96k")
        sys.exit()
    if sys.argv[1:] == ["golem"]:
        write_mp3(golem_roar(), os.path.join(AUDIO, "sfx", "golem_roar_01.mp3"), "96k")
        write_mp3(golem_step(), os.path.join(AUDIO, "sfx", "golem_step_01.mp3"), "96k")
        sys.exit()
    if sys.argv[1:] == ["dragon"]:
        for name, sound in (
            ("roar", dragon_roar()),
            ("growl", dragon_growl()),
            ("wing", dragon_wing()),
            ("breath", dragon_breath()),
            ("fall", dragon_fall()),
            ("crash", dragon_crash()),
            ("shatter", dragon_shatter()),
        ):
            write_mp3(sound, os.path.join(AUDIO, "sfx", f"dragon_{name}_01.mp3"), "96k")
        for v in (0, 1, 2):
            write_mp3(dragon_hit(v), os.path.join(AUDIO, "hits", f"dragon_hit_0{v + 1}.mp3"), "96k")
        sys.exit()
    if sys.argv[1:] == ["aura"]:
        write_mp3(aura_up(), os.path.join(AUDIO, "ui", "aura_up_01.mp3"), "96k")
        write_mp3(aura_down(), os.path.join(AUDIO, "ui", "aura_down_01.mp3"), "96k")
        sys.exit()
    if sys.argv[1:] == ["coins"]:
        write_mp3(coins(), os.path.join(AUDIO, "ui", "coins_01.mp3"), "96k")
        sys.exit()
    if sys.argv[1:] == ["pass"]:
        for name, sound in (("level", pass_level()), ("claim", pass_claim()), ("premium", pass_premium())):
            write_mp3(sound, os.path.join(AUDIO, "ui", f"pass_{name}_01.mp3"), "96k")
        sys.exit()
    if sys.argv[1:] == ["geyser"]:
        write_mp3(geyser_whoosh(), os.path.join(AUDIO, "sfx", "geyser_whoosh_01.mp3"), "96k")
        sys.exit()
    if sys.argv[1:] == ["cryo"]:
        write_mp3(cryo_blast(), os.path.join(AUDIO, "sfx", "cryo_blast_01.mp3"), "96k")
        sys.exit()
    if sys.argv[1:] == ["icewall"]:
        write_mp3(ice_wall(), os.path.join(AUDIO, "sfx", "ice_wall_01.mp3"), "96k")
        write_mp3(ice_melt(), os.path.join(AUDIO, "sfx", "ice_melt_01.mp3"), "96k")
        sys.exit()
    if sys.argv[1:] == ["shatter"]:
        write_mp3(ice_shatter(), os.path.join(AUDIO, "sfx", "ice_shatter_01.mp3"), "96k")
        sys.exit()
    if sys.argv[1:] == ["thunder"]:
        for v in (0, 1):
            write_mp3(thunder(v), os.path.join(AUDIO, "ambient", f"thunder_0{v + 1}.mp3"), "96k")
        sys.exit()
    if sys.argv[1:] == ["ice"]:
        for v in (0, 1):
            write_mp3(skate(v), os.path.join(AUDIO, "sfx", f"footstep_ice_0{v + 1}.mp3"), "96k")
        sys.exit()
    if sys.argv[1:] == ["aurora"]:
        write_mp3(aurora_loop(), os.path.join(AUDIO, "ambient", "aurora_01.mp3"), "96k")
        sys.exit()
    write_mp3(punch_swing(), os.path.join(AUDIO, "sfx", "punch_swing_xmas_01.mp3"), "96k")
    write_mp3(punch_hit(), os.path.join(AUDIO, "hits", "punch_hit_xmas_01.mp3"), "96k")
    write_mp3(gift_open(), os.path.join(AUDIO, "sfx", "gift_open_01.mp3"), "96k")
    write_mp3(crystal_hum(), os.path.join(AUDIO, "ambient", "amb_crystal_hum.mp3"), "96k")
    write_mp3(factory_loop(), os.path.join(AUDIO, "ambient", "amb_factory.mp3"), "96k")
    write_mp3(bunker_loop(), os.path.join(AUDIO, "ambient", "amb_bunker.mp3"), "96k")
    write_mp3(music(), os.path.join(AUDIO, "ambient", "menu_music_xmas.mp3"), "160k")
    for gun in ("candycane_smg", "nutcracker", "frostbite_rifle", "sleighbell", "prism_blaster", "icicle_dmr"):
        write_mp3(gunshot(gun), os.path.join(AUDIO, "guns", f"{gun}_01.mp3"), "96k")
