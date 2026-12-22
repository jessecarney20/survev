"""
A small orchestra made of numpy: strings, brass, choir, bells, big drums, synths and a concert
hall, everything synthesized (no recordings, no samples). music.py writes the pieces for it.

Every instrument returns a stereo note (2 x n samples); a Track puts notes on a time line; mix()
adds the hall and evens out the loudness.
"""

import os
import subprocess
import tempfile
import wave
import zlib

import numpy as np

SR = 48000
NAMES = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def midi(name):
    """ "Bb3" or "C#5" as a number (numbers stay what they are)"""
    if not isinstance(name, str):
        return name
    n, i = NAMES[name[0]], 1
    while name[i] in "#b":
        n += 1 if name[i] == "#" else -1
        i += 1
    return n + 12 * (int(name[i:]) + 1)


def hz(m):
    return 440.0 * 2 ** ((midi(m) - 69) / 12)


def time(n):
    return np.arange(n) / SR


def cents(c):
    return 2 ** (np.asarray(c) / 1200)


# ---------------------------------------------------------------------------------------------
# sources and filters


def saw(freq, n, phase=0.0):
    """A band-limited saw wave; freq is a number or one number per sample."""
    dt = np.broadcast_to(np.asarray(freq, np.float64) / SR, (n,))
    p = (phase + np.cumsum(dt)) % 1.0
    y = 2 * p - 1
    a = p < dt
    t = p[a] / dt[a]
    y[a] -= t + t - t * t - 1
    b = p > 1 - dt
    t = (p[b] - 1) / dt[b]
    y[b] -= t * t + t + t + 1
    return y


def sine(freq, n, phase=0.0):
    return np.sin(2 * np.pi * (phase + np.cumsum(np.broadcast_to(np.asarray(freq, np.float64) / SR, (n,)))))


def _size(n):
    return 2 ** int(np.ceil(np.log2(n + 1024)))


def shape(x, gain):
    """x through a filter given as a function of the frequency (works on mono and stereo)."""
    size = _size(x.shape[-1])
    f = np.fft.rfftfreq(size, 1 / SR)
    return np.fft.irfft(np.fft.rfft(x, size) * gain(np.maximum(f, 1.0)), size)[..., : x.shape[-1]]


def low(c, order=3):
    return lambda f: 1 / np.sqrt(1 + (f / c) ** (2 * order))


def high(c, order=3):
    return lambda f: 1 / np.sqrt(1 + (c / f) ** (2 * order))


def band(lo, hi, order=3):
    a, b = high(lo, order), low(hi, order)
    return lambda f: a(f) * b(f)


def bumps(*points):
    """(Hz, dB, width in octaves) ..."""

    def gain(f):
        db = np.zeros_like(f)
        for c, g, w in points:
            db += g * np.exp(-((np.log2(f / c) / w) ** 2))
        return 10 ** (db / 20)

    return gain


def both(*gains):
    def gain(f):
        y = np.ones_like(f)
        for g in gains:
            y = y * g(f)
        return y

    return gain


CUTS = 120 * 2.0 ** np.arange(0, 7.26, 0.5)


def sweep(x, cut, res=0.0, order=3):
    """A low-pass filter whose corner moves; cut is in Hz, one number per sample."""
    n = x.shape[-1]
    size = _size(n)
    f = np.maximum(np.fft.rfftfreq(size, 1 / SR), 1.0)
    spec = np.fft.rfft(x, size)
    place = np.clip(np.log2(np.broadcast_to(cut, (n,)) / CUTS[0]) * 2, 0, len(CUTS) - 1.001)
    lo = place.astype(int)
    part = place - lo
    y = np.zeros_like(x)
    for i in range(lo.min(), lo.max() + 2):
        w = np.where(lo == i, 1 - part, 0.0) + np.where(lo + 1 == i, part, 0.0)
        if not w.any():
            continue
        c = CUTS[i]
        h = low(c, order)(f) * (1 + res * np.exp(-((np.log2(f / c) / 0.25) ** 2)))
        y += w * np.fft.irfft(spec * h, size)[..., :n]
    return y


def pan(x, where, gain=1.0):
    """where: -1 left .. 1 right"""
    a = (where + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)]) * gain


def bend(n, points):
    """Straight lines through (seconds, value) points."""
    return np.interp(time(n), [p[0] for p in points], [p[1] for p in points])


def adsr(n, attack, decay, sustain, length, release):
    t = time(n)
    e = np.clip(t / attack, 0, 1)
    e = np.where(t > attack, sustain + (1 - sustain) * np.exp(-(t - attack) / decay), e)
    at = np.interp(length, t, e)
    return np.where(t > length, at * np.exp(-(t - length) / (release / 4)), e)


# ---------------------------------------------------------------------------------------------
# instruments. Every note is made once for each of a few different "takes" and then reused.

_notes = {}


def take(fn):
    def wrapped(*args, rr=0, **kw):
        key = (fn.__name__, args, rr, tuple(sorted(kw.items())))
        if key not in _notes:
            # (the same note sounds the same on every run)
            seed = zlib.crc32(repr(key).encode())
            _notes[key] = fn(np.random.default_rng(seed), *args, **kw).astype(np.float32)
        return _notes[key]

    return wrapped


STRING_BODY = bumps((290, 3.5, 0.45), (480, 2, 0.35), (1250, -3, 0.6), (2700, 2.5, 0.5), (6500, -5, 0.9))


@take
def spiccato(r, m, vel=0.8, place=0.0, players=9):
    """A string section's short bow stroke."""
    n = int(0.55 * SR)
    t = time(n)
    out = np.zeros((2, n))
    f0 = hz(m)
    for i in range(players):
        late = r.uniform(0, 0.013)
        s = np.maximum(t - late, 0)
        wobble = r.normal(0, 7) + 22 * np.exp(-s / 0.012)
        x = saw(f0 * cents(wobble), n, r.random())
        e = np.clip(s / 0.007, 0, 1) * (0.86 * np.exp(-s / r.uniform(0.075, 0.105)) + 0.14 * np.exp(-s / 0.24))
        out += pan(x * e, np.clip(place + r.uniform(-0.35, 0.35), -1, 1))
    cut = 700 + (1500 + 6500 * vel**1.5) * np.exp(-t / 0.07)
    out = sweep(out / players**0.7, cut)
    bow = shape(r.standard_normal((2, n)), band(1400, 5200)) * np.exp(-t / 0.018) * np.clip(t / 0.002, 0, 1)
    return shape(out + bow * 0.06 * vel, both(STRING_BODY, high(max(55, f0 * 0.7)))) * vel * np.clip((0.55 - t) / 0.05, 0, 1)


@take
def strings(r, m, dur, vel0=0.6, vel1=None, place=0.0, players=12, attack=0.16, release=0.5, tremolo=0.0):
    """A string section holding a note, from one loudness to another."""
    vel1 = vel0 if vel1 is None else vel1
    n = int((dur + release + 0.1) * SR)
    t = time(n)
    f0 = hz(m)
    out = np.zeros((2, n))
    for i in range(players):
        late = r.uniform(0, 0.03)
        rate, depth = r.uniform(5.1, 6.4), r.uniform(9, 17)
        drift = np.interp(t, np.linspace(0, t[-1], 9), r.normal(0, 4, 9))
        v = depth * np.clip((t - 0.15) / 0.5, 0, 1) * np.sin(2 * np.pi * (rate * t + r.random()))
        x = saw(f0 * cents(r.normal(0, 6) + drift + v), n, r.random())
        if tremolo:
            stroke = 0.55 + 0.45 * np.abs(np.sin(np.pi * (tremolo * r.uniform(0.94, 1.06) * t + r.random()))) ** 0.7
            x = x * stroke
        x = np.roll(x, int(late * SR))
        out += pan(x, np.clip(place + r.uniform(-0.4, 0.4), -1, 1))
    level = np.interp(t, [0, dur], [vel0, vel1])
    e = np.sin(np.clip(t / attack, 0, 1) * np.pi / 2) ** 1.5 * np.exp(-np.maximum(t - dur, 0) / (release / 4))
    out = sweep(out / players**0.7, 500 + 6200 * level**1.3)
    return shape(out, both(STRING_BODY, high(max(45, f0 * 0.7)))) * level * e * np.clip((t[-1] - t) / 0.05, 0, 1)


@take
def brass(r, m, dur, vel=0.8, place=0.0, players=4, bright=1.0, attack=0.05, release=0.22, vel1=None):
    """Horns and trombones: the louder, the brighter."""
    vel1 = vel if vel1 is None else vel1
    n = int((dur + release + 0.1) * SR)
    t = time(n)
    f0 = hz(m)
    level = np.interp(t, [0, dur], [vel, vel1])
    e = np.clip(t / attack, 0, 1) ** 1.3 * (0.8 + 0.2 * np.exp(-np.maximum(t - attack, 0) / 0.16) + 0.1 * np.clip(t / max(dur, 0.6), 0, 1))
    e = e * np.exp(-np.maximum(t - dur, 0) / (release / 4))
    out = np.zeros((2, n))
    for i in range(players):
        late = r.uniform(0, 0.018)
        s = np.maximum(t - late, 0)
        vib = 6 * np.clip((s - 0.4) / 0.6, 0, 1) * np.sin(2 * np.pi * (r.uniform(4.6, 5.4) * t + r.random()))
        x = saw(f0 * cents(r.normal(0, 4.5) - 38 * np.exp(-s / 0.028) + vib), n, r.random())
        out += pan(x, np.clip(place + r.uniform(-0.3, 0.3), -1, 1))
    cut = np.clip(f0 * (1.2 + 13 * bright * (level * e) ** 1.7), 180, 9000)
    out = sweep(out / players**0.75, cut)
    out = shape(out, both(bumps((420, 2, 0.6), (1150, 3, 0.5), (3200, -4, 0.7)), high(max(38, f0 * 0.6)), low(9500, 2)))
    return np.tanh(out * (0.9 + 0.9 * level)) * (0.35 + 0.65 * level) * e * np.clip((t[-1] - t) / 0.03, 0, 1)


VOWELS = {
    "ah": ((720, 11, 0.24), (1180, 7, 0.22), (2700, 3, 0.2), (3400, 1, 0.2)),
    "oh": ((470, 11, 0.28), (830, 7, 0.25), (2600, -4, 0.2), (3300, -6, 0.2)),
    "oo": ((330, 10, 0.3), (720, 1, 0.3), (2500, -12, 0.3)),
}


@take
def choir(r, m, dur, vel=0.7, vowel="ah", place=0.0, voices=12, attack=0.25, release=0.7, vel1=None):
    """A choir section on one vowel."""
    vel1 = vel if vel1 is None else vel1
    n = int((dur + release + 0.1) * SR)
    t = time(n)
    f0 = hz(m)
    out = np.zeros((2, n))
    for i in range(voices):
        rate, depth = r.uniform(4.8, 6.1), r.uniform(14, 30)
        drift = np.interp(t, np.linspace(0, t[-1], 11), r.normal(0, 7, 11))
        v = depth * np.clip((t - 0.2) / 0.6, 0, 1) * np.sin(2 * np.pi * (rate * t + r.random()))
        x = saw(f0 * cents(r.normal(0, 9) + drift + v - 60 * np.exp(-t / 0.05)), n, r.random())
        x *= 1 + 0.16 * np.interp(t, np.linspace(0, t[-1], 23), r.normal(0, 1, 23))
        out += pan(x, np.clip(place + r.uniform(-0.8, 0.8), -1, 1))
    air = r.standard_normal((2, n)) * 0.22
    level = np.interp(t, [0, dur], [vel, vel1])
    voice = both(bumps(*VOWELS[vowel]), lambda f: (np.maximum(f, 200) / 200) ** -0.85, low(6500, 2), high(max(70, f0 * 0.75)))
    y = shape(out / voices**0.65 + air, voice)
    e = np.sin(np.clip(t / attack, 0, 1) * np.pi / 2) ** 1.4 * np.exp(-np.maximum(t - dur, 0) / (release / 4))
    return y * 0.62 * level * e * np.clip((t[-1] - t) / 0.05, 0, 1)


@take
def celesta(r, m, vel=0.7, place=0.0, length=1.0):
    """Between a celesta and a music box."""
    n = int(2.6 * length * SR)
    t = time(n)
    f0 = hz(m)
    y = np.zeros(n)
    for k, a, d in ((1, 1, 0.75), (2.002, 0.16, 0.4), (3.98, 0.3, 0.2), (6.3, 0.05, 0.1), (9.2, 0.06, 0.05)):
        if f0 * k < 16000:
            y += a * vel ** (0.4 * k**0.5) * np.sin(2 * np.pi * f0 * k * t + r.uniform(0, 0.4)) * np.exp(-t / (d * length))
    tick = shape(r.standard_normal(n), band(2500, 7000)) * np.exp(-t / 0.005) * 0.1
    y = (y + tick * vel) * np.clip(t / 0.0015, 0, 1) * np.clip((t[-1] - t) / 0.1, 0, 1)
    out = pan(y, place)
    # (the box it stands in: a hair later on the far side)
    out[1] = np.roll(out[1], int(0.0004 * SR * (1 - place)))
    return out * 0.5 * vel


@take
def pluck(r, m, vel=0.7, place=0.0, open_=0.5, length=0.35):
    """A bright synth string for arpeggios."""
    n = int((length * 3 + 0.1) * SR)
    t = time(n)
    f0 = hz(m)
    out = np.zeros((2, n))
    for d, p in ((-11, -0.8), (-6, 0.6), (0, 0.0), (5, -0.5), (12, 0.8)):
        out += pan(saw(f0 * cents(d), n, r.random()), np.clip(place + p * 0.6, -1, 1))
    cut = 260 + 9000 * open_ * vel * np.exp(-t / (length * 0.35))
    out = sweep(out * 0.42, cut, res=0.5)
    return out * np.clip(t / 0.003, 0, 1) * np.exp(-t / length) * vel * np.clip((t[-1] - t) / 0.02, 0, 1)


@take
def bass(r, m, dur, vel=0.8, grit=0.5):
    """A deep synth bass: a pure tone underneath, a dark saw on top."""
    n = int((dur + 0.12) * SR)
    t = time(n)
    f0 = hz(m)
    e = np.clip(t / 0.006, 0, 1) * np.exp(-np.maximum(t - dur, 0) / 0.025)
    deep = np.tanh(1.3 * sine(f0, n)) * 0.8
    x = np.stack([saw(f0 * cents(-6), n, r.random()) + saw(f0 * cents(1), n, r.random()), saw(f0 * cents(6), n, r.random()) + saw(f0 * cents(-1), n, r.random())])
    x = sweep(x * 0.5, 130 + (300 + 1500 * grit) * (0.35 + 0.65 * np.exp(-t / 0.12)) * vel, res=0.3)
    x = shape(np.tanh(1.8 * x), high(70, 2))
    return (np.stack([deep, deep]) + 0.55 * x) * e * vel


@take
def taiko(r, vel=0.9, size=1.0, place=0.0, drummers=3):
    """Big drums, struck together."""
    n = int(1.7 * size**0.5 * SR)
    t = time(n)
    out = np.zeros((2, n))
    for i in range(drummers):
        s = np.maximum(t - r.uniform(0, 0.009) * (i > 0), 0)
        base = 63 / size * r.uniform(0.965, 1.035)
        body = np.sin(2 * np.pi * (base * s + base * 1.35 * 0.03 * (1 - np.exp(-s / 0.03)))) * np.exp(-s / (0.3 * size**0.5))
        skin = np.zeros(n)
        for k, a, d in ((1.59, 0.42, 0.13), (2.14, 0.3, 0.09), (2.65, 0.2, 0.07), (3.5, 0.13, 0.045)):
            skin += a * np.sin(2 * np.pi * base * 1.25 * k * s + r.uniform(0, 6)) * np.exp(-s / d)
        hit = shape(r.standard_normal(n), band(180, 1900)) * np.exp(-s / 0.02) * (0.5 + 0.5 * vel) + shape(r.standard_normal(n), band(2200, 7000)) * np.exp(-s / 0.005) * 0.4 * vel
        y = np.tanh((1.25 * body + 0.7 * skin + 1.5 * hit) * (0.8 + 0.8 * vel)) * np.clip(s / 0.0015, 0, 1)
        out += pan(y, np.clip(place + r.uniform(-0.4, 0.4) * (i > 0), -1, 1))
    return out / drummers**0.6 * vel * np.clip((t[-1] - t) / 0.1, 0, 1)


@take
def tom(r, vel=0.7, pitch=1.0, place=0.0):
    """A smaller, drier drum for fast patterns."""
    n = int(0.5 * SR)
    t = time(n)
    f = 118 * pitch
    y = np.sin(2 * np.pi * (f * t + f * 0.9 * 0.018 * (1 - np.exp(-t / 0.018)))) * np.exp(-t / 0.085)
    y += 0.35 * np.sin(2 * np.pi * f * 1.62 * t) * np.exp(-t / 0.045)
    y += shape(r.standard_normal(n), band(350, 3800)) * np.exp(-t / 0.013) * 0.9
    return pan(np.tanh(y * (0.7 + vel)) * np.clip(t / 0.001, 0, 1), place) * vel


@take
def snare(r, vel=0.8, place=0.0, body=1.0):
    n = int(0.7 * SR)
    t = time(n)
    y = (np.sin(2 * np.pi * (182 * t + 1.3 * (1 - np.exp(-t / 0.02)))) * np.exp(-t / 0.07) + 0.5 * np.sin(2 * np.pi * 331 * t) * np.exp(-t / 0.045)) * body
    wires = shape(r.standard_normal((2, n)), both(band(900, 9500, 2), bumps((2300, 3, 0.7)))) * (0.75 * np.exp(-t / 0.085) + 0.25 * np.exp(-t / 0.2))
    return (pan(y, place) + wires * 1.1) * np.clip(t / 0.001, 0, 1) * vel * 0.8


@take
def clap(r, vel=0.8):
    """The whole hall's hands."""
    n = int(0.9 * SR)
    t = time(n)
    out = np.zeros((2, n))
    for i in range(16):
        s = t - abs(r.normal(0, 0.011))
        x = shape(r.standard_normal(n), band(r.uniform(700, 1000), r.uniform(2400, 4200))) * np.exp(-np.maximum(s, 0) / 0.028) * (s >= 0)
        out += pan(x, r.uniform(-1, 1))
    return out * 0.42 * vel


@take
def kick(r, vel=0.9):
    n = int(0.6 * SR)
    t = time(n)
    y = np.sin(2 * np.pi * (47 * t + 120 * 0.024 * (1 - np.exp(-t / 0.024)))) * np.exp(-t / 0.17)
    y += shape(r.standard_normal(n), band(1200, 6000)) * np.exp(-t / 0.004) * 0.5
    y = np.tanh(1.7 * y) * np.clip(t / 0.001, 0, 1)
    return np.stack([y, y]) * vel


@take
def crash(r, vel=0.8, length=1.0):
    n = int(4.2 * length * SR)
    t = time(n)
    out = shape(r.standard_normal((2, n)), both(band(2600, 13000, 2), bumps((5200, 3, 0.8)))) * (0.35 * np.exp(-t / 0.09) + 0.65 * np.exp(-t / (0.95 * length)))
    for f in r.uniform(2300, 9000, 26):
        out += pan(np.sin(2 * np.pi * f * t + r.uniform(0, 6)) * np.exp(-t / (r.uniform(0.4, 1.2) * length)), r.uniform(-1, 1)) * 0.06
    return out * 0.5 * vel * np.clip(t / 0.002, 0, 1) * np.clip((t[-1] - t) / 0.3, 0, 1)


@take
def swell(r, dur, vel=0.7):
    """A cymbal rolled louder and louder up to its end."""
    n = int((dur + 0.06) * SR)
    t = time(n)
    e = np.clip(t / dur, 0, 1) ** 3 * np.exp(-np.maximum(t - dur, 0) / 0.012)
    roll = 1 + 0.25 * np.sin(2 * np.pi * 21 * t)
    return sweep(shape(r.standard_normal((2, n)), high(1800, 2)), 2200 + 11000 * np.clip(t / dur, 0, 1) ** 2) * e * roll * vel * 0.5


@take
def riser(r, dur, vel=0.7, lo="D3", octaves=2.0):
    """Air and a siren of saws climbing to the next part."""
    n = int((dur + 0.05) * SR)
    t = time(n)
    p = np.clip(t / dur, 0, 1)
    e = p**2.2 * np.exp(-np.maximum(t - dur, 0) / 0.01)
    air = sweep(shape(r.standard_normal((2, n)), high(300, 2)), 400 * 2 ** (4.6 * p), res=1.4)
    f = hz(lo) * 2 ** (octaves * p**1.6)
    siren = np.zeros((2, n))
    for d, w in ((-14, -0.9), (-5, 0.4), (6, -0.4), (15, 0.9)):
        siren += pan(saw(f * cents(d), n, r.random()), w)
    siren = sweep(siren, 300 + 5200 * p**1.5) * 0.3
    return (air * 0.5 + siren) * e * vel


@take
def boom(r, vel=1.0, length=1.0, pitch=1.0):
    """The hit that a trailer falls into: deep, long, with dust flying off."""
    n = int(4.5 * length * SR)
    t = time(n)
    f = (33 + 62 * np.exp(-t / 0.07)) * pitch
    deep = np.sin(2 * np.pi * np.cumsum(f) / SR) * (0.6 * np.exp(-t / 0.35) + 0.4 * np.exp(-t / (1.25 * length)))
    dust = sweep(r.standard_normal((2, n)), 260 + 3600 * np.exp(-t / 0.12)) * np.exp(-t / (0.42 * length)) * 0.4
    y = np.tanh((np.stack([deep, deep]) * 1.5 + dust) * 1.3)
    return y * vel * np.clip(t / 0.001, 0, 1) * np.clip((t[-1] - t) / 0.5, 0, 1)


@take
def braam(r, m, dur=2.0, vel=0.9):
    """The whole low brass at once, bending down as it dies."""
    n = int((dur + 1.4) * SR)
    t = time(n)
    e = np.clip(t / 0.03, 0, 1) * np.exp(-np.maximum(t - dur * 0.45, 0) / (dur * 0.42))
    out = np.zeros((2, n))
    for shift, a in ((0, 1.0), (12, 0.8), (19, 0.34), (24, 0.3)):
        for i in range(4):
            f = hz(midi(m) + shift) * cents(r.normal(0, 8) - 45 * np.clip((t - dur * 0.6) / dur, 0, 1))
            out += pan(saw(f, n, r.random()), r.uniform(-0.8, 0.8)) * a
    growl = 1 + 0.12 * np.sin(2 * np.pi * 27 * t)
    out = sweep(out * 0.2, 150 + 4300 * vel * e**1.5) * growl
    return shape(np.tanh(out * 2.2), both(high(34, 2), bumps((900, 2, 0.8), (3000, -3, 0.7)))) * e * vel * 0.8 * np.clip((t[-1] - t) / 0.1, 0, 1)


@take
def tick(r, vel=0.5, pitch=1.0, place=0.0):
    """A wood block, dry and small: a clock that nobody wants to hear."""
    n = int(0.16 * SR)
    t = time(n)
    y = np.sin(2 * np.pi * 930 * pitch * t) * np.exp(-t / 0.016) + 0.5 * np.sin(2 * np.pi * 1510 * pitch * t) * np.exp(-t / 0.009)
    y += shape(r.standard_normal(n), band(900, 4200)) * np.exp(-t / 0.004) * 0.35
    return pan(y * np.clip(t / 0.0006, 0, 1), place) * vel * 0.6


@take
def sleigh(r, vel=0.6, place=0.2):
    """One shake of the sleigh bells."""
    n = int(0.45 * SR)
    t = time(n)
    out = np.zeros((2, n))
    for i in range(6):
        s = t - abs(r.normal(0, 0.012)) * (i > 0)
        on = s >= 0
        s = np.maximum(s, 0)
        y = np.zeros(n)
        for f in r.uniform(3300, 9800, 6):
            y += np.sin(2 * np.pi * f * s + r.uniform(0, 6)) * np.exp(-s / r.uniform(0.035, 0.11)) * r.uniform(0.4, 1)
        out += pan(y * on * np.clip(s / 0.0008, 0, 1), np.clip(place + r.uniform(-0.5, 0.5), -1, 1)) * r.uniform(0.4, 1)
    return out * 0.075 * vel


@take
def wind(r, dur, vel=0.5):
    """A winter night's air."""
    n = int(dur * SR)
    t = time(n)
    out = np.zeros((2, n))
    for ch in range(2):
        gusts = np.interp(t, np.linspace(0, dur, int(dur * 1.1) + 3), r.uniform(0, 1, int(dur * 1.1) + 3))
        gusts = shape(gusts - gusts.mean(), low(0.9, 1)) + gusts.mean()
        out[ch] = sweep(shape(r.standard_normal(n), high(160, 2)), 260 + 900 * gusts, res=2.2) * (0.35 + 0.65 * gusts)
    return out * vel * 0.55 * np.clip(t / 1.2, 0, 1) * np.clip((dur - t) / 1.2, 0, 1)


# ---------------------------------------------------------------------------------------------
# putting it together


class Track:
    def __init__(self, seconds):
        self.y = np.zeros((2, int(seconds * SR)), np.float32)

    def add(self, at, note, gain=1.0):
        i = int(round(at * SR))
        if i < 0:
            note, i = note[:, -i:], 0
        end = min(self.y.shape[1], i + note.shape[1])
        if end > i:
            self.y[:, i:end] += note[:, : end - i] * gain
        return self


_halls = {}


def hall(seconds, size=0.024, seed=5):
    """The echo of a big room, dying slower in the depths than in the heights."""
    key = (seconds, size, seed)
    if key not in _halls:
        r = np.random.default_rng(seed)
        n = int((seconds * 1.15 + size) * SR)
        t = time(n)
        ir = np.zeros((2, n))
        for ch in range(2):
            x = r.standard_normal(n)
            for lo, hi, rt in ((90, 420, seconds), (420, 2600, seconds * 0.8), (2600, 9000, seconds * 0.42)):
                ir[ch] += shape(x, band(lo, hi, 2)) * 10 ** (-3 * t / rt)
        ir *= 1 - np.exp(-t / 0.02)
        ir = np.roll(ir, int(size * SR), axis=1)
        ir[:, : int(size * SR)] = 0
        for i in range(9):
            at = int((0.009 + size * 1.6 * r.random()) * SR)
            ir[r.integers(2), at] += r.choice((-1, 1)) * r.uniform(1.5, 4.5)
        _halls[key] = ir / np.sqrt((ir**2).sum() / 2)
    return _halls[key]


def echo(x, seconds=2.6, wet=0.25, size=0.024):
    """x plus its echo in a hall."""
    ir = hall(seconds, size)
    n = x.shape[1]
    full = 2 ** int(np.ceil(np.log2(n + ir.shape[1])))
    out = np.empty_like(x)
    for ch in range(2):
        # (what is played on one side is heard on both)
        dry = x[ch] * 0.75 + x[1 - ch] * 0.25
        y = np.fft.irfft(np.fft.rfft(dry, full) * np.fft.rfft(ir[ch], full), full)[:n]
        out[ch] = x[ch] + y * wet
    return out


def repeat(x, every, times=4, fade=0.5, wide=True):
    """Echoes that jump from side to side."""
    out = x.copy()
    step = int(every * SR)
    y = shape(x, band(300, 5000, 1))
    for k in range(1, times + 1):
        if k * step >= x.shape[1]:
            break
        z = (y[::-1] if wide and k % 2 else y) * fade**k
        out[:, k * step :] += z[:, : x.shape[1] - k * step].astype(out.dtype)
    return out


def duck(n, hits, depth=0.55, back=0.22):
    """How far everything else steps back when a big drum strikes."""
    g = np.ones(n)
    k = int(back * 3 * SR)
    t = time(k)
    dip = 1 - depth * np.exp(-t / back) * np.clip(t / 0.006, 0, 1)
    for h in hits:
        i = int(h * SR)
        if 0 <= i < n:
            end = min(n, i + k)
            g[i:end] = np.minimum(g[i:end], dip[: end - i])
    return g


def master(x, loud=-14.0, ceiling=0.93, like=None, loud_like=-14.0):
    """
    Evens the loudness out a little and never lets a peak through. With like=y, x is one layer of
    y and gets turned up and down exactly as y would be.
    """
    if like is not None:
        # (the same hands on the same knobs: whatever they do to the sum, they do to its part)
        eq = _tone(like)
        gain = np.ones(like.shape[1])
        _level(eq, loud_like, ceiling, gain)
        return _tone(x) * gain
    return _level(_tone(x), loud, ceiling)


def _tone(x):
    return shape(x.astype(np.float64), both(high(26, 2), bumps((55, 1.0, 0.7), (280, -1.5, 0.8), (3300, -1.0, 0.7), (11000, 1.5, 0.9))))


def _level(x, loud, ceiling, gains=None):
    """gains, if given, is multiplied with everything that is done to the volume."""
    x = x.copy()
    # a slow hand on the volume (three to one above its own average)
    step = 512
    m = x.shape[1] // step
    power = (x[:, : m * step].reshape(2, m, step) ** 2).mean(axis=(0, 2))
    hold = np.empty(m)
    up, down = np.exp(-step / SR / 0.02), np.exp(-step / SR / 0.35)
    acc = 0.0
    for i, p in enumerate(power):
        k = up if p > acc else down
        acc = p + (acc - p) * k
        hold[i] = acc
    db = 10 * np.log10(hold + 1e-9)
    mid = np.percentile(db, 70)
    gain = 10 ** (np.interp(np.arange(x.shape[1]), (np.arange(m) + 0.5) * step, -np.clip(db - mid, 0, None) * 0.55) / 20)
    x *= gain
    total = gain
    for _ in range(3):
        up = 10 ** ((loud - loudness(x)) / 20)
        g = limiter(x * up, ceiling)
        x = np.clip(x * up * g, -ceiling, ceiling)
        total = total * up * g
    if gains is not None:
        gains *= total
    return x


def limiter(x, ceiling):
    """How far to turn down: peaks are caught shortly before they come (5 ms), softly enough not to be heard."""
    over = np.maximum(np.abs(x).max(axis=0), 1e-9)
    need = np.minimum(1.0, ceiling / over)
    k = int(0.005 * SR)
    n = len(need)
    # the lowest gain needed within the next and last 5 ms ...
    pad = np.concatenate([np.ones(k), need, np.ones(k)])
    block = 2 * k + 1
    size = int(np.ceil(len(pad) / block)) * block
    q = np.concatenate([pad, np.ones(size - len(pad))]).reshape(-1, block)
    left = np.minimum.accumulate(q, axis=1).ravel()
    right = np.minimum.accumulate(q[:, ::-1], axis=1)[:, ::-1].ravel()
    lowest = np.minimum(right[: n], left[2 * k : 2 * k + n]) if size >= 2 * k + n else need
    # ... smoothed over 10 ms, back up slowly
    win = np.hanning(2 * k + 1)
    return np.convolve(np.concatenate([np.full(k, lowest[0]), lowest, np.full(k, lowest[-1])]), win / win.sum(), "valid")


def loudness(x):
    """Roughly LUFS: K-weighted, the quiet parts left out."""
    y = shape(x, lambda f: high(38, 2)(f) * 10 ** (4 * (1 / (1 + (1500 / f) ** 4)) / 20))
    step = int(0.4 * SR)
    m = x.shape[1] // step
    if not m:
        return -70.0
    p = (y[:, : m * step].reshape(2, m, step) ** 2).mean(axis=2).sum(axis=0)
    db = -0.691 + 10 * np.log10(p + 1e-12)
    ok = db > -70
    if not ok.any():
        return -70.0
    rel = -0.691 + 10 * np.log10(p[ok].mean()) - 10
    ok = db > rel
    return float(-0.691 + 10 * np.log10(p[ok].mean()))


def save(x, path, quality=None):
    """.wav, or anything ffmpeg makes from it (quality: its -q:a)"""
    data = (np.clip(x, -1, 1) * 32767).astype("<i2").T.reshape(-1)
    wav = path if path.endswith(".wav") else os.path.join(tempfile.mkdtemp(), "x.wav")
    with wave.open(wav, "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(SR)
        f.writeframes(data.tobytes())
    if wav != path:
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, *(["-q:a", str(quality)] if quality is not None else []), path], check=True)
        os.remove(wav)
    print(f"wrote {path}: {x.shape[1] / SR:.1f} s, {loudness(x):.1f} LUFS, peak {np.abs(x).max():.2f}", flush=True)
