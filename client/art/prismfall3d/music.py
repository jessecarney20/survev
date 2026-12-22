"""
Original music for Prismfall, played by orchestra.py (numpy only, no recordings):

    python3 client/art/prismfall3d/music.py trailer OUT.wav     # the trailer's music, 98 seconds
    python3 client/art/prismfall3d/music.py menu                # the pieces the game plays, into
    python3 client/art/prismfall3d/music.py flight              # client/public/audio/music/ (see
    python3 client/art/prismfall3d/music.py boss                # client/src/soundtrack.ts, which
    python3 client/art/prismfall3d/music.py final               # needs to know how long each loop is)
    python3 client/art/prismfall3d/music.py victory
    python3 client/art/prismfall3d/music.py defeat

A loop's file starts a quarter of a second before the loop and ends as long after it, so that it
can go round anywhere in there without a gap, whatever a decoder adds at the start. The flight and
the last circle come in two layers that fit on top of each other.
"""

import os
import sys

import numpy as np

from orchestra import (SR, Track, bass, boom, braam, brass, celesta, choir, clap, crash, duck, echo, kick, loudness, master, midi, pluck, repeat, riser, save, sleigh, snare, spiccato, strings, swell, taiko, tick, tom, wind)

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "public", "audio", "music")
# what a loop's file has of its end before it, and of its beginning after it
LAP = 0.25

# chords: root of the bass, then the notes above it, in semitones from that root
MINOR, MAJOR, SUS = (0, 3, 7), (0, 4, 7), (0, 5, 7)

# the Prismfall theme: (bar, beat, beats long, note), eight bars in D minor
THEME = [
    (0, 0, 1.5, "D4"), (0, 1.5, 0.5, "E4"), (0, 2, 1, "F4"), (0, 3, 1, "A4"),
    (1, 0, 3, "Bb4"), (1, 3, 1, "A4"),
    (2, 0, 1.5, "C5"), (2, 1.5, 0.5, "Bb4"), (2, 2, 1, "A4"), (2, 3, 1, "F4"),
    (3, 0, 3, "G4"), (3, 3, 0.5, "E4"), (3, 3.5, 0.5, "F4"),
    (4, 0, 1.5, "G4"), (4, 1.5, 0.5, "A4"), (4, 2, 1, "Bb4"), (4, 3, 1, "D5"),
    (5, 0, 2, "F5"), (5, 2, 1, "D5"), (5, 3, 1, "C5"),
    (6, 0, 2, "D5"), (6, 2, 2, "C#5"),
    (7, 0, 3, "E5"), (7, 3, 0.5, "C#5"), (7, 3.5, 0.5, "A4"),
]
THEME_CHORDS = [("D2", MINOR), ("Bb1", MAJOR), ("F2", MAJOR), ("C2", MAJOR), ("G2", MINOR), ("Bb1", MAJOR), ("A1", SUS), ("A1", MAJOR)]

# its other half, for the choir and the violins
ANSWER = [
    (0, 0, 3, "D5"), (0, 3, 1, "C5"),
    (1, 0, 2, "E5"), (1, 2, 2, "G5"),
    (2, 0, 3, "F5"), (2, 3, 1, "E5"),
    (3, 0, 4, "C5"),
    (4, 0, 2, "D5"), (4, 2, 2, "G5"),
    (5, 0, 2, "F5"), (5, 2, 2, "A5"),
    (6, 0, 2, "Bb5"), (6, 2, 2, "G5"),
    (7, 0, 4, "A5"),
]
ANSWER_CHORDS = [("Bb1", MAJOR), ("C2", MAJOR), ("D2", MINOR), ("F2", MAJOR), ("G2", MINOR), ("F2", MAJOR), ("Eb2", MAJOR), ("A1", MAJOR)]

# sixteen quick strokes to a bar: steps of the chord and how hard they are played
RUN = (0, 0, 2, 0, 3, 0, 2, 0, 4, 0, 2, 0, 3, 0, 2, 1)
ACCENT = (1, 0.5, 0.68, 0.5, 0.9, 0.5, 0.7, 0.55, 1, 0.5, 0.68, 0.5, 0.9, 0.55, 0.75, 0.62)


def tone(chord, step):
    """step 0, 1, 2 are the chord's notes, 3, 4, 5 the same an octave higher ..."""
    root, kind = chord
    return midi(root) + kind[step % 3] + 12 * (step // 3)


def near(m, centre):
    """The same note in the octave that is closest to centre."""
    m, centre = midi(m), midi(centre)
    while m < centre - 6:
        m += 12
    while m > centre + 6:
        m -= 12
    return m


class Score:
    """The parts of a piece on their own tracks, in bars and beats."""

    PARTS = ("strings", "long", "brass", "choir", "bells", "synth", "bass", "drums", "big", "air")

    def __init__(self, bars, bpm=120, tail=3.0):
        self.beat = 60 / bpm
        self.bars = bars
        self.parts = {p: Track(bars * 4 * self.beat + tail) for p in self.PARTS}
        self.hits = []

    def at(self, bar, beat=0.0):
        return (bar * 4 + beat) * self.beat

    def put(self, part, bar, beat, note, gain=1.0):
        self.parts[part].add(self.at(bar, beat), note, gain)

    # -- what the players do ------------------------------------------------------------------

    def run(self, bar, chord, vel=0.8, centre="D3", every=1, high=0.0, up=0):
        """The quick strokes: cellos and violas, with the violins an octave above if asked."""
        base = near(chord[0], centre)
        for i in range(0, 16, every):
            v = round(vel * ACCENT[i], 2)
            m = base + (tone(chord, RUN[i]) - midi(chord[0])) + up
            self.put("strings", bar, i / 4, spiccato(m, v, -0.25, rr=i % 3))
            if i % 4 == 0:
                self.put("strings", bar, i / 4, spiccato(base - 12 + up, min(1.0, round(v * 1.05, 2)), 0.35, rr=i % 2))
            if high and i % 2 == 0:
                self.put("strings", bar, i / 4, spiccato(m + 12, round(v * high, 2), -0.5, rr=i % 3))

    def tune(self, bar, notes, fn, part, up=0, gain=1.0, **kw):
        for b, beat, long, name in notes:
            self.put(part, bar + b, beat, fn(midi(name) + up, round(long * self.beat * 0.97, 3), **kw), gain)

    def chords(self, bar, chords, fn, part, centre="A3", up=0, gain=1.0, long=4, notes=3, **kw):
        for i, chord in enumerate(chords):
            for k in range(notes):
                m = near(tone(chord, k), centre) + up
                self.put(part, bar + i, 0, fn(m, round(long * self.beat, 3), place=(-0.45, 0.1, 0.5)[k % 3], **kw), gain)

    def low(self, bar, chord, steps=(0, 3, 6, 8, 11, 14), vel=0.8, up=0, grit=0.5):
        m = near(chord[0], "D2") - (12 if near(chord[0], "D2") > midi("A2") else 0) + up
        steps = list(steps) + [16]
        for a, b in zip(steps, steps[1:]):
            self.put("bass", bar, a / 4, bass(m, round((b - a) * self.beat / 4 * 0.92, 3), vel, grit))

    def big(self, bar, beat, vel=1.0, size=1.0):
        self.put("big", bar, beat, taiko(vel, size, rr=int(bar * 7 + beat * 4) % 4))
        if vel > 0.6:
            self.hits.append(self.at(bar, beat))

    def half_time(self, bar, power=1.0, fill=False, toms=True):
        """The big slow beat of the first drop."""
        for step, v in ((0, 1.0), (3, 0.55), (6, 0.72), (10, 0.8)):
            self.big(bar, step / 4, round(v * power, 2))
        self.put("drums", bar, 0, kick(0.95))
        self.put("drums", bar, 2.5, kick(0.7))
        self.put("drums", bar, 2, snare(0.95, rr=bar % 3), 1.0)
        self.put("drums", bar, 2, clap(0.8, rr=bar % 3), 0.9)
        self.big(bar, 2, round(0.75 * power, 2), 0.8)
        if toms:
            for step, v, p in ((2, 0.4, 1.3), (4, 0.5, 1.0), (5, 0.35, 1.3), (7, 0.45, 1.0), (11, 0.4, 1.5), (12, 0.55, 1.2), (13, 0.4, 1.2), (15, 0.5, 0.9)):
                if not fill or step < 12:
                    self.put("drums", bar, step / 4, tom(round(v * power, 2), p, (-0.5, 0.5)[step % 2], rr=step % 3), 0.8)
        if fill:
            for i, p in enumerate((1.7, 1.7, 1.4, 1.4, 1.1, 1.1, 0.85, 0.85)):
                self.put("drums", bar, 3 + i / 8, tom(round(0.55 + i * 0.055, 2), p, 0.7 - i * 0.2, rr=i % 3))

    def full_time(self, bar, power=1.0, fill=False):
        """Twice as fast, for the last fight."""
        for b in range(4):
            self.put("drums", bar, b, kick(0.95), 0.9)
            self.hits.append(self.at(bar, b))
        for b in (1, 3):
            if fill and b == 3:
                continue
            self.put("drums", bar, b, snare(0.95, rr=(bar + b) % 3))
            self.put("drums", bar, b, clap(0.8, rr=(bar + b) % 3), 0.8)
        for step, v in ((0, 1.0), (3, 0.6), (6, 0.75), (8, 0.85), (11, 0.6), (14, 0.75)):
            if not fill or step < 12:
                self.big(bar, step / 4, round(v * power, 2))
        for step in range(16):
            if fill and step >= 12:
                break
            if step % 4:
                self.put("drums", bar, step / 4, tom((0.32, 0.5, 0.38)[step % 3], (1.5, 1.2, 1.0)[step % 3], (-0.6, 0.6)[step % 2], rr=step % 3), 0.75)
        if fill:
            for i in range(8):
                self.put("drums", bar, 3 + i / 8, snare(round(0.45 + i * 0.07, 2), 0.0, rr=i % 3))
                self.put("drums", bar, 3 + i / 8, tom(round(0.5 + i * 0.06, 2), 1.7 - i * 0.12, 0.7 - i * 0.2, rr=i % 3))

    def roll(self, bar, beats, v0=0.1, v1=0.85, faster=True):
        """A snare roll that ends right before `beats` have passed."""
        b = 0.0
        i = 0
        while b < beats - 0.01:
            p = b / beats
            self.put("drums", bar, b, snare(round((v0 + (v1 - v0) * p**1.6) * (1 if i % 2 == 0 else 0.8), 2), 0.0, 0.6, rr=i % 3))
            b += 0.125 if faster and p > 0.5 else 0.25
            i += 1

    def shakes(self, bar, vel=0.5, every=2):
        for i in range(0, 16, every):
            v = vel * (1 if i % 4 == 2 else 0.62 if i % 4 == 0 else 0.4)
            self.put("bells", bar, i / 4, sleigh(round(v, 2), 0.25, rr=i % 5), 1.3)

    def box(self, bar, chord, vel=0.6, up=0, steps=(0, 2, 1, 2, 3, 2, 1, 2), centre="D5"):
        """The music box: one bar of eight quiet notes."""
        base = near(chord[0], centre)
        for i, k in enumerate(steps):
            m = base + tone(chord, k) - midi(chord[0]) + up
            self.put("bells", bar, i / 2, celesta(m, round(vel * (1 if i % 4 == 0 else 0.72), 2), (-0.4, 0.3, 0.0, 0.5)[i % 4]))

    def arp(self, bar, chord, vel=0.6, open_=0.5, up=0, centre="D4"):
        base = near(chord[0], centre)
        for i, k in enumerate((0, 2, 3, 4, 2, 3, 4, 5, 3, 4, 5, 4, 3, 2, 4, 2)):
            m = base + tone(chord, k) - midi(chord[0]) + up
            self.put("synth", bar, i / 4, pluck(m, round(vel * (1 if i % 4 == 0 else 0.7), 2), (-0.5, 0.5)[i % 2], round(open_, 2), 0.16, rr=i % 2))

    # -- the desk -----------------------------------------------------------------------------

    def balance(self, levels, hits):
        """Every part in its room and at its level, added up."""
        p = {k: v.y for k, v in self.parts.items()}
        n = next(iter(p.values())).shape[1]
        soft = duck(n, hits, 0.4, 0.2)
        for k in ("long", "choir", "synth", "air"):
            p[k] = p[k] * soft
        p["bass"] = p["bass"] * duck(n, hits, 0.6, 0.12)
        p["synth"] = repeat(p["synth"], self.beat * 0.75, 4, 0.42)
        p["bells"] = repeat(p["bells"], self.beat * 1.5, 2, 0.25)
        rooms = {"strings": (2.2, 0.3), "long": (3.0, 0.42), "brass": (2.8, 0.36), "choir": (3.6, 0.55), "bells": (3.2, 0.45), "synth": (2.2, 0.22), "drums": (1.5, 0.2), "big": (2.6, 0.3), "air": (3.0, 0.2)}
        out = np.zeros((2, n))
        for k, y in p.items():
            if not np.abs(y).max():
                continue
            if k in rooms:
                y = echo(y, *rooms[k])
            y = y * levels.get(k, 1.0)
            print(f"  {k:8s} {loudness(y):6.1f} LUFS  peak {np.abs(y).max():.2f}", flush=True)
            out += y
        return out

    def mix(self, levels, loud=-14.0):
        if os.environ.get("STEMS"):
            # (to try other levels without playing everything again)
            np.savez(os.environ["STEMS"], hits=self.hits, beat=self.beat, **{k: v.y for k, v in self.parts.items()})
        return master(self.balance(levels, self.hits), loud)


def make_loop(layers, levels, loud=-16.0):
    """
    Scores that sound together, as pictures of one turn of a loop each (with LAP before and after).
    What rings on after the last bar is laid over the first one, as if it had gone round for ever.
    """
    first = layers[0]
    long = round(first.bars * 4 * first.beat * SR)
    length = long / SR
    hits = [h for s in layers for h in s.hits]
    hits += [h + length for h in hits if h < 6]
    turns = []
    for s in layers:
        y = s.balance(levels, hits)
        turn = y[:, :long].copy()
        rest = y[:, long:]
        turn[:, : rest.shape[1]] += rest
        turns.append(turn)
    # three times round through the desk, and the middle one is kept. (Each layer is turned up
    # and down like the sum of them all: together they are the mastered piece)
    whole = np.tile(sum(turns), 3)
    done = master(whole, loud)
    lap = round(LAP * SR)
    keep = slice(long - lap, 2 * long + lap)
    if len(turns) == 1:
        return [done[:, keep]], length
    return [master(np.tile(t, 3), None, like=whole, loud_like=loud)[:, keep] for t in turns], length


def save_loop(name, layers, levels, loud=-16.0, quality=5):
    turns, length = make_loop(layers, levels, loud)
    os.makedirs(OUT, exist_ok=True)
    for i, y in enumerate(turns):
        save(y, os.path.join(OUT, name + ("" if len(turns) == 1 else f"_{i + 1}") + ".mp3"), quality)
    print(f"{name}: goes round every {length:.4f} s", flush=True)


def trailer(path):
    """A sleigh in the night, the jump, a battle, the dragon, the last fight, fireworks."""
    s = Score(48)
    at = s.at
    # 0-3: a winter's night. Wind, a music box, bells far away
    s.put("air", 0, 0, wind(18.0, 0.55))
    for i, c in enumerate(THEME_CHORDS[:4]):
        s.box(i, c, 0.42 + 0.05 * i)
        s.shakes(i, 0.16 + 0.05 * i, 4)
    s.put("long", 0, 0, strings("D2", 16.0, 0.12, 0.42, attack=2.5), 1.1)
    s.put("long", 1, 0, strings("A2", 14.0, 0.08, 0.36, attack=2.5))
    s.put("long", 2, 0, strings("D5", 12.0, 0.05, 0.3, -0.4, attack=3.0), 0.7)
    s.put("big", 0, 0, boom(0.45, 1.0), 0.8)
    # 4-7: over the island. The strings start to run
    for i, c in enumerate(THEME_CHORDS[4:]):
        bar = 4 + i
        s.run(bar, c, 0.32 + 0.07 * i)
        s.shakes(bar, 0.32, 2)
        s.big(bar, 0, 0.42 + 0.05 * i)
        s.big(bar, 2.5, 0.3 + 0.05 * i)
        s.put("big", bar, 3.5, taiko(0.25, 1.0, rr=1))
    s.tune(4, [(b - 4, a, l, n) for b, a, l, n in THEME if b >= 4], lambda m, d, **k: celesta(m + 12, 0.62, -0.1, 1.3), "bells")
    s.chords(4, THEME_CHORDS[4:], choir, "choir", "D4", vel=0.32, vel1=0.42, vowel="oo", attack=0.7)
    # 8-11: closer and closer
    build = [("D2", MINOR), ("Bb1", MAJOR), ("G2", MINOR), ("A1", MAJOR)]
    for i, c in enumerate(build):
        bar = 8 + i
        s.run(bar, c, 0.62 + 0.09 * i, high=0.0 if i < 1 else 0.7)
        s.low(bar, c, (0, 8) if i < 2 else (0, 4, 8, 12), 0.5 + 0.1 * i, grit=0.2)
        s.shakes(bar, 0.42, 2)
        for step in ((0, 6, 12), (0, 6, 10, 12), (0, 3, 6, 10, 12, 14), (0, 2, 4, 6, 8, 10))[i]:
            s.big(bar, step / 4, round(0.55 + 0.1 * i, 2))
    s.chords(8, build[:3], brass, "brass", "D3", vel=0.3, vel1=0.55, attack=0.4)
    s.chords(11, build[3:], brass, "brass", "D3", vel=0.45, vel1=0.95, attack=0.3, long=3)
    s.chords(8, build[:3], choir, "choir", "D4", vel=0.4, vel1=0.55, vowel="oh")
    s.chords(11, build[3:], choir, "choir", "E4", vel=0.55, vel1=1.0, long=3)
    s.roll(10, 7)
    s.put("air", 8, 0, riser(at(3, 3), 0.75, "D3", 2.0))
    s.put("air", 10, 0, swell(at(1, 3), 0.8))
    # (one beat of nothing, and:)
    # 12-19: the first drop, the theme
    s.put("big", 12, 0, boom(1.0, 1.0))
    s.put("drums", 12, 0, crash(0.9))
    for i, c in enumerate(THEME_CHORDS):
        bar = 12 + i
        s.half_time(bar, 1.0, fill=i % 4 == 3)
        s.run(bar, c, 0.85, high=0.75)
        s.low(bar, c, vel=0.85)
        s.shakes(bar, 0.6, 2)
        if i == 4:
            s.put("drums", bar, 0, crash(0.7, rr=1))
            s.put("big", bar, 0, boom(0.7, 0.8), 0.8)
    s.tune(12, THEME, brass, "brass", up=-12, gain=1.0, vel=0.92, place=-0.25, players=5)
    s.tune(12, THEME, brass, "brass", up=0, gain=0.62, vel=0.85, place=0.3, players=3)
    s.chords(12, THEME_CHORDS, strings, "long", "D4", vel0=0.55, vel1=0.65)
    s.chords(16, THEME_CHORDS[4:], choir, "choir", "D4", vel=0.6)
    s.put("drums", 18, 0, swell(at(2), 0.55))
    # 20-27: the answer, choir and violins high above
    s.put("big", 20, 0, boom(0.9, 0.9))
    s.put("drums", 20, 0, crash(0.9, rr=2))
    for i, c in enumerate(ANSWER_CHORDS):
        bar = 20 + i
        if i < 7:
            s.half_time(bar, 1.0, fill=i % 4 == 3)
        s.run(bar, c, 0.9, high=0.8)
        s.low(bar, c, (0, 2, 3, 6, 8, 10, 11, 14), 0.9, grit=0.7)
        s.shakes(bar, 0.62, 2)
        for step, v in ((0, 0.95), (3, 0.75), (6, 0.85)):
            for k in range(3):
                s.put("brass", bar, step / 4, brass(near(tone(c, k), "D3"), 0.22, v, (-0.4, 0.0, 0.4)[k], 4, rr=k), 0.72)
        if i == 4:
            s.put("drums", bar, 0, crash(0.7, rr=3))
    s.tune(20, ANSWER, choir, "choir", up=0, gain=1.0, vel=0.85, voices=16)
    s.tune(20, ANSWER, choir, "choir", up=-12, gain=0.7, vel=0.75, vowel="oh")
    s.tune(20, ANSWER, strings, "long", up=0, gain=1.1, vel0=0.85, place=-0.35, attack=0.08)
    s.tune(20, ANSWER, strings, "long", up=12, gain=0.5, vel0=0.7, place=-0.5, attack=0.08)
    s.roll(26, 7, 0.15, 0.9)
    s.put("air", 26, 0, riser(at(1, 3), 0.6, "A3", 1.0))
    for i in range(6):
        s.big(27, i / 2, round(0.7 + 0.05 * i, 2))
    # 28-30: everything stops. Something is up there
    s.put("big", 28, 0, boom(1.0, 1.2, 0.9))
    s.put("brass", 28, 0, braam("B1", 3.0, 0.95), 1.2)
    s.put("air", 28, 0, wind(12.0, 0.7))
    s.put("long", 28, 0, strings("B1", 12.0, 0.3, 0.6, attack=1.5), 1.1)
    for m, a in (("B3", 0.0), ("C4", 0.6), ("F#4", 1.2), ("G4", 1.8)):
        s.put("long", 29, a * 2, strings(m, 9.0 - a, 0.1, 0.75, (0.5, -0.5)[int(a * 10) % 4 // 2], attack=1.5, tremolo=11.0), 0.65)
    for bar in (29, 30):
        s.put("big", bar, 0, taiko(0.5, 1.3, drummers=1, rr=bar % 2), 0.9)
        s.put("big", bar, 0.5, taiko(0.35, 1.3, drummers=1, rr=2), 0.8)
        s.put("big", bar, 2, taiko(0.55, 1.3, drummers=1, rr=bar % 2), 0.9)
        s.put("big", bar, 2.5, taiko(0.4, 1.3, drummers=1, rr=2), 0.8)
    s.put("brass", 30, 0, braam("C2", 2.0, 0.75), 0.9)
    # 31-33: run
    dominant = ("B1", MAJOR)
    for i in range(3):
        bar = 31 + i
        s.run(bar, dominant, 0.55 + 0.15 * i, centre="B2", up=(0, 0, 12)[i], high=(0, 0.6, 0.8)[i])
        s.low(bar, dominant, ((0, 8), (0, 4, 8, 12), (0, 2, 4, 6, 8, 10))[i], 0.6 + 0.12 * i, grit=0.3 + 0.2 * i)
        for step in ((0, 6, 8, 14), (0, 4, 6, 8, 12, 14), range(0, 12, 1))[i]:
            s.big(bar, step / 4, round(0.55 + 0.13 * i + (step * 0.012 if i == 2 else 0), 2))
        s.shakes(bar, 0.45 + 0.05 * i, 2)
    s.chords(31, [dominant, dominant], choir, "choir", "B3", vel=0.4, vel1=0.6)
    s.chords(33, [dominant], choir, "choir", "D#4", vel=0.65, vel1=1.0, long=3)
    s.chords(31, [dominant, dominant], brass, "brass", "B2", vel=0.3, vel1=0.6, attack=0.5)
    s.chords(33, [dominant], brass, "brass", "D#3", vel=0.6, vel1=1.0, attack=0.3, long=3)
    s.roll(32, 7)
    s.put("air", 31, 0, riser(at(2, 3), 0.85, "B2", 2.0))
    s.put("air", 32, 0, swell(at(1, 3), 0.85, rr=1))
    # 34-41: the last fight, a step higher and twice as fast
    s.put("big", 34, 0, boom(1.0, 1.1, 1.1))
    s.put("drums", 34, 0, crash(1.0, 1.2, rr=1))
    for i, c in enumerate(THEME_CHORDS):
        bar = 34 + i
        s.full_time(bar, 1.0, fill=i % 4 == 3)
        s.run(bar, c, 0.95, high=0.85, up=2)
        s.low(bar, c, (0, 2, 4, 6, 8, 10, 12, 14), 0.9, up=2, grit=0.8)
        s.shakes(bar, 0.75, 1)
        s.arp(bar, c, 0.55, 0.45 + 0.05 * i, up=2)
        if i in (2, 4, 6):
            s.put("drums", bar, 0, crash(0.75, rr=i))
        if i == 4:
            s.put("big", bar, 0, boom(0.8, 0.8, 1.1), 0.8)
    s.tune(34, THEME, brass, "brass", up=-10, gain=1.0, vel=1.0, place=-0.25, players=5)
    s.tune(34, THEME, brass, "brass", up=2, gain=0.8, vel=0.95, place=0.3, players=4)
    s.tune(34, THEME, strings, "long", up=14, gain=0.75, vel0=0.9, place=-0.5, attack=0.07)
    s.tune(34, THEME, choir, "choir", up=2, gain=0.8, vel=0.85, voices=14, attack=0.08)
    s.chords(34, THEME_CHORDS, choir, "choir", "D4", up=2, vel=0.7, gain=0.7)
    s.put("drums", 40, 0, swell(at(2), 0.6))
    # 42-43: up, up ...
    for bar, c, top in ((42, ("C2", MAJOR), "E5"), (43, ("D2", MAJOR), "F#5")):
        s.full_time(bar, 1.0, fill=bar == 43)
        s.run(bar, c, 1.0, high=0.9)
        s.low(bar, c, (0, 2, 4, 6, 8, 10, 12, 14), 0.95, grit=0.8)
        s.shakes(bar, 0.75, 1)
        s.arp(bar, c, 0.6, 0.8)
        s.put("drums", bar, 0, crash(0.9, rr=bar % 4))
        s.chords(bar, [c], brass, "brass", "D3", vel=0.95, gain=0.8)
        s.chords(bar, [c], choir, "choir", "G4", vel=0.95)
        s.put("brass", bar, 0, brass(midi(top) - 12, 1.9, 1.0, 0.0, 5), 0.8)
        s.put("long", bar, 0, strings(top, 1.95, 0.9, 1.0, -0.4, attack=0.06), 0.9)
        s.put("long", bar, 0, strings(midi(top) + 12, 1.95, 0.8, 0.95, -0.4, attack=0.06), 0.6)
    s.put("air", 42, 0, riser(at(2), 0.6, "D3", 1.0, rr=1))
    # 44-47: home, in major. Fireworks, and the music box has the last word
    s.put("big", 44, 0, boom(1.0, 1.3, 1.1))
    s.put("big", 44, 0, taiko(1.0, 1.1, rr=3))
    s.put("drums", 44, 0, crash(1.0, 1.4, rr=2))
    s.hits.append(at(44))
    for m, g in (("E2", 1.0), ("B2", 0.9), ("E3", 0.8), ("G#3", 0.7), ("B3", 0.6)):
        s.put("brass", 44, 0, brass(m, 3.6, 1.0, 0.0, 4, attack=0.03, release=1.2, vel1=0.45), 0.72 * g)
    for m, g, w in (("E4", 0.9, -0.3), ("G#4", 0.8, 0.3), ("B4", 0.7, 0.0), ("E5", 0.6, -0.2)):
        s.put("choir", 44, 0, choir(m, 5.0, 0.95, "ah", w, vel1=0.25, release=2.2), g)
        s.put("long", 44, 0, strings(m, 6.4, 0.9, 0.2, w, release=2.0), 0.7 * g)
    s.put("bass", 44, 0, bass("E1", 2.6, 0.9, 0.3))
    s.put("long", 46, 0, strings("E2", 4.0, 0.3, 0.12, release=2.0), 0.9)
    home = [(0, 2, "E5"), (0, 3.5, "F#5"), (1, 0, "G#5"), (1, 1, "B5"), (1, 2, "C#6"), (1, 3.5, "B5"), (2, 0, "G#5"), (2, 1, "E5"), (2, 2, "F#5"), (2, 3.5, "D#5"), (3, 0, "E5"), (3, 1, "B5"), (3, 2, "E6")]
    for b, beat, m in home:
        s.put("bells", 44 + b, beat, celesta(midi(m) + 0, 0.75 if b < 3 else 0.6, -0.1, 1.5))
        s.put("bells", 44 + b, beat, celesta(midi(m) - 12, 0.4, 0.3, 1.5), 0.7)
    for bar in (44, 45, 46, 47):
        s.shakes(bar, 0.5 - 0.1 * (bar - 44), 2 if bar < 46 else 4)
    s.put("air", 45, 0, wind(9.0, 0.35, rr=1))
    levels = dict(strings=1.2, long=0.62, brass=0.5, choir=1.05, bells=1.0, synth=0.62, bass=0.5, drums=0.66, big=0.92, air=0.55)
    y = s.mix(levels)
    y *= np.clip((y.shape[1] / SR - np.arange(y.shape[1]) / SR) / 2.5, 0, 1)
    save(y, path)


# ---------------------------------------------------------------------------------------------
# what the game plays (client/src/soundtrack.ts)

# a horn's line under the answer
COUNTER = [
    (0, 0, 2, "D4"), (0, 2, 2, "F4"), (1, 0, 2, "E4"), (1, 2, 2, "G4"), (2, 0, 2, "F4"), (2, 2, 2, "A4"), (3, 0, 4, "A4"),
    (4, 0, 2, "Bb4"), (4, 2, 2, "D4"), (5, 0, 2, "C4"), (5, 2, 2, "F4"), (6, 0, 2, "G4"), (6, 2, 2, "Bb4"), (7, 0, 2, "A4"), (7, 2, 2, "C#4"),
]

# the dragon: a heavy step up of half a tone that keeps falling back
BEAST = [
    (0, 0, 1.5, "D3"), (0, 1.5, 0.5, "Eb3"), (0, 2, 1, "D3"), (0, 3, 1, "A2"),
    (1, 0, 3, "D3"), (1, 3, 1, "C3"),
    (2, 0, 1.5, "Eb3"), (2, 1.5, 0.5, "F3"), (2, 2, 1, "Eb3"), (2, 3, 1, "Bb2"),
    (3, 0, 4, "D3"),
    (4, 0, 1.5, "F3"), (4, 1.5, 0.5, "G3"), (4, 2, 1, "F3"), (4, 3, 1, "D3"),
    (5, 0, 3, "G3"), (5, 3, 1, "F3"),
    (6, 0, 2, "Eb3"), (6, 2, 2, "G3"),
    (7, 0, 2, "A3"), (7, 2, 2, "C#4"),
]
BEAST_CHORDS = [("D2", MINOR), ("D2", MINOR), ("Eb2", MAJOR), ("D2", MINOR), ("Bb1", MAJOR), ("G2", MINOR), ("Eb2", MAJOR), ("A1", MAJOR)]

LEVELS = dict(strings=1.2, long=0.62, brass=0.5, choir=1.05, bells=1.0, synth=0.62, bass=0.5, drums=0.66, big=0.92, air=0.55)


def bell(length=1.3, vel=0.62, place=-0.1, up=12):
    return lambda m, d, **k: celesta(m + up, vel, place, length)


def menu():
    """The main theme: a music box in the snow, its answer, the theme with everyone, and quiet again."""
    s = Score(28, bpm=84, tail=8.0)
    # 0-7: the music box
    s.put("air", 0, 0, wind(26.0, 0.3))
    for i, c in enumerate(THEME_CHORDS):
        s.box(i, c, 0.27, centre="D4")
        s.shakes(i, 0.16 + 0.012 * i, 4)
    s.tune(0, THEME, bell(1.6, 0.66), "bells")
    s.chords(0, THEME_CHORDS, strings, "long", "A3", vel0=0.16, vel1=0.24, attack=0.7, release=0.9)
    for i, c in enumerate(THEME_CHORDS):
        s.put("long", i, 0, strings(near(c[0], "D3"), 2.8, 0.2, 0.26, 0.2, attack=0.6, release=0.9), 0.9)
    s.put("big", 0, 0, boom(0.3, 1.0), 0.6)
    s.tune(4, [(b - 4, a, l, n) for b, a, l, n in THEME if b >= 4], strings, "long", up=0, gain=0.55, vel0=0.32, place=-0.35, attack=0.25)
    # 8-15: the violins answer, a horn below them
    for i, c in enumerate(ANSWER_CHORDS):
        bar = 8 + i
        s.box(bar, c, 0.33, centre="D5")
        s.shakes(bar, 0.28 + 0.015 * i, 2)
        s.big(bar, 0, round(0.36 + 0.02 * i, 2))
        s.low(bar, c, (0, 8) if i < 4 else (0, 8, 14), round(0.42 + 0.03 * i, 2), grit=0.05)
        if i >= 4:
            s.run(bar, c, 0.3 + 0.05 * (i - 4), every=2)
            s.big(bar, 2.5, round(0.26 + 0.04 * (i - 4), 2))
    s.tune(8, ANSWER, strings, "long", up=0, gain=1.05, vel0=0.52, vel1=0.6, place=-0.35, attack=0.13)
    s.tune(12, [(b - 4, a, l, n) for b, a, l, n in ANSWER if b >= 4], strings, "long", up=12, gain=0.45, vel0=0.5, place=-0.5, attack=0.13)
    s.tune(8, COUNTER, brass, "brass", gain=0.8, vel=0.36, place=0.3, players=3, bright=0.7, attack=0.12)
    s.chords(8, ANSWER_CHORDS, choir, "choir", "D4", vel=0.3, vel1=0.4, vowel="oo", attack=0.6)
    s.roll(15, 3.5, 0.06, 0.5, faster=False)
    s.put("drums", 15, 0, swell(s.at(0, 4), 0.45))
    # 16-23: everyone
    s.put("drums", 16, 0, crash(0.62, 1.2))
    s.put("big", 16, 0, boom(0.6, 1.0))
    for i, c in enumerate(THEME_CHORDS):
        bar = 16 + i
        s.run(bar, c, 0.55, every=2, high=0.5)
        s.low(bar, c, (0, 6, 8, 14), 0.62, grit=0.15)
        s.shakes(bar, 0.5, 2)
        s.box(bar, c, 0.36, centre="D5")
        for step, v in ((0, 0.72), (6, 0.45), (10, 0.5)):
            s.big(bar, step / 4, v)
        s.put("drums", bar, 2, snare(0.42, 0.1, 0.7, rr=i % 3), 0.8)
        if i % 4 == 3:
            for k in range(4):
                s.put("drums", bar, 3 + k / 4, tom(round(0.4 + k * 0.07, 2), (1.5, 1.3, 1.1, 0.9)[k], 0.5 - k * 0.3, rr=k % 3))
        if i == 4:
            s.put("drums", bar, 0, crash(0.5, rr=1))
    s.tune(16, THEME, brass, "brass", up=-12, gain=1.0, vel=0.62, place=-0.2, players=5, attack=0.07)
    s.tune(16, THEME, strings, "long", up=0, gain=1.0, vel0=0.66, place=-0.35, attack=0.1)
    s.tune(16, THEME, strings, "long", up=12, gain=0.7, vel0=0.62, place=-0.5, attack=0.1)
    s.chords(16, THEME_CHORDS, choir, "choir", "D4", vel=0.5, vowel="ah", attack=0.35)
    # 24-27: it snows on
    last = [("D2", MINOR), ("Bb1", MAJOR), ("G2", MINOR), ("A1", MAJOR)]
    s.put("air", 24, 0, wind(14.0, 0.3, rr=1))
    for i, c in enumerate(last):
        s.box(24 + i, c, 0.33 - 0.03 * i, centre="D5")
        s.shakes(24 + i, 0.26 - 0.03 * i, 4)
        s.put("long", 24 + i, 0, strings(near(c[0], "D3"), 2.8, 0.3 - 0.04 * i, 0.26 - 0.04 * i, 0.2, attack=0.5, release=0.9), 0.9)
    s.big(24, 0, 0.45)
    s.chords(24, last, choir, "choir", "D4", vel=0.3, vel1=0.2, vowel="oo", attack=0.6)
    s.tune(24, [(0, 0, 3, "A5"), (0, 3, 1, "F5"), (1, 0, 3, "D5"), (1, 3, 1, "F5"), (2, 0, 2, "G5"), (2, 2, 2, "Bb5"), (3, 0, 4, "A5")], bell(1.8, 0.5, up=0), "bells")
    s.tune(24, [(0, 0, 4, "A4"), (1, 0, 4, "F4"), (2, 0, 4, "G4"), (3, 0, 2, "E4"), (3, 2, 2, "C#4")], strings, "long", gain=0.6, vel0=0.3, vel1=0.18, place=-0.3, attack=0.4, release=0.9)
    save_loop("menu", [s], LEVELS, -17.0)


def flight():
    """Over the island: bells and running strings on the sleigh; the drums and the horns are for the jump."""
    ride, drop = Score(16, bpm=124, tail=7.0), Score(16, bpm=124, tail=7.0)
    chords = THEME_CHORDS + ANSWER_CHORDS
    for i, c in enumerate(chords):
        ride.run(i, c, 0.44 + 0.05 * (i % 4 == 3))
        ride.shakes(i, 0.62, 2)
        ride.big(i, 0, 0.42)
        ride.big(i, 2.5, 0.3)
        ride.low(i, c, (0, 8), 0.45, grit=0.08)
    ride.tune(0, THEME, bell(1.2, 0.62), "bells")
    ride.tune(8, ANSWER, bell(1.4, 0.6), "bells")
    ride.tune(8, ANSWER, strings, "long", gain=0.75, vel0=0.42, place=-0.35, attack=0.12)
    ride.chords(0, chords, choir, "choir", "D4", vel=0.32, vowel="oo", attack=0.45)
    drop.put("big", 0, 0, boom(0.8, 1.0))
    for i, c in enumerate(chords):
        drop.half_time(i, 1.0, fill=i % 4 == 3)
        drop.low(i, c, vel=0.8)
        drop.run(i, c, 0.8, high=0.75)
        if i % 8 == 0:
            drop.put("drums", i, 0, crash(0.85, rr=i // 8))
    drop.tune(0, THEME, brass, "brass", up=-12, gain=1.0, vel=0.9, place=-0.25, players=5)
    drop.tune(0, THEME, brass, "brass", up=0, gain=0.62, vel=0.82, place=0.3, players=3)
    drop.chords(0, THEME_CHORDS, strings, "long", "D4", vel0=0.5, vel1=0.6)
    drop.tune(8, ANSWER, choir, "choir", gain=1.0, vel=0.82, voices=16)
    drop.tune(8, ANSWER, strings, "long", up=12, gain=0.55, vel0=0.7, place=-0.5, attack=0.08)
    for i, c in enumerate(ANSWER_CHORDS):
        for step, v in ((0, 0.9), (3, 0.7), (6, 0.8)):
            for k in range(3):
                drop.put("brass", 8 + i, step / 4, brass(near(tone(c, k), "D3"), 0.22, v, (-0.4, 0.0, 0.4)[k], 4, rr=k), 0.7)
    drop.roll(7, 4, 0.1, 0.7)
    drop.roll(15, 4, 0.1, 0.8)
    save_loop("flight", [ride, drop], LEVELS)


def boss():
    """The dragon (and the golem): it prowls in the first layer and fights in the second."""
    prowl, fight = Score(24, bpm=138, tail=7.0), Score(24, bpm=138, tail=7.0)
    chords = BEAST_CHORDS + BEAST_CHORDS + THEME_CHORDS
    for i, c in enumerate(chords):
        prowl.run(i, c, 0.6, centre="D3")
        prowl.low(i, c, (0, 3, 6, 8, 11, 14), 0.75, grit=0.55)
        for step, v in ((0, 0.8), (3, 0.45), (6, 0.6), (8, 0.55), (11, 0.42), (14, 0.5)):
            prowl.big(i, step / 4, v)
        if i % 4 == 2:
            for m, w in (("D5", -0.4), ("Eb5", 0.4)):
                prowl.put("long", i, 0, strings(m, round(prowl.at(1, 3), 3), 0.08, 0.5, w, attack=0.8, tremolo=12.0), 0.7)
    for i in range(0, 24, 8):
        prowl.put("brass", i, 0, braam("D2", 2.6, 0.75), 0.8)
        fight.put("drums", i, 0, crash(0.9, rr=i // 8))
        fight.put("big", i, 0, boom(0.9, 0.9, rr=i // 8))
    for i, c in enumerate(chords):
        if i < 8:
            fight.half_time(i, 1.0, fill=i % 4 == 3)
        else:
            fight.full_time(i, 1.0, fill=i % 4 == 3)
        if i >= 8:
            fight.run(i, c, 0.8, high=0.8)
        # the choir, hammering
        steps = ((0, 0.95), (6, 0.8), (12, 0.85)) if i < 16 else ((0, 0.8), (3, 0.6), (6, 0.7), (10, 0.6))
        for step, v in steps:
            for k in range(3):
                place = (-0.5, 0.0, 0.5)[k]
                if i < 16:
                    fight.put("choir", i, step / 4, choir(near(tone(c, k), "D4"), 0.26, v, "ah", place, 10, attack=0.03, release=0.3), 0.95)
                fight.put("brass", i, step / 4, brass(near(tone(c, k), "A2"), 0.24, v, place, 4, rr=k), 0.62)
    fight.tune(0, BEAST, brass, "brass", up=0, gain=1.0, vel=0.98, place=-0.25, players=5)
    fight.tune(0, BEAST, brass, "brass", up=-12, gain=0.85, vel=0.95, place=0.25, players=4)
    fight.tune(8, BEAST, brass, "brass", up=0, gain=0.9, vel=0.98, place=-0.25, players=5)
    fight.tune(8, BEAST, brass, "brass", up=12, gain=0.75, vel=0.95, place=0.3, players=4)
    fight.tune(8, BEAST, strings, "long", up=24, gain=0.7, vel0=0.85, place=-0.45, attack=0.07)
    # those who stand up to it have a tune of their own
    fight.tune(16, THEME, choir, "choir", up=0, gain=1.0, vel=0.95, voices=16, attack=0.09)
    fight.tune(16, THEME, choir, "choir", up=-12, gain=0.7, vel=0.85, vowel="oh", attack=0.09)
    fight.tune(16, THEME, strings, "long", up=12, gain=0.8, vel0=0.88, place=-0.5, attack=0.07)
    fight.tune(16, THEME, brass, "brass", up=-12, gain=0.8, vel=0.95, place=0.0, players=5)
    fight.roll(23, 4, 0.15, 0.85)
    save_loop("boss", [prowl, fight], LEVELS)


def final():
    """The last circle: a clock and a heart in the first layer, and in the second the fight itself."""
    wait, fight = Score(16, bpm=112, tail=7.0), Score(16, bpm=112, tail=7.0)
    chords = [("D2", MINOR), ("D2", MINOR), ("Bb1", MAJOR), ("Bb1", MAJOR), ("G2", MINOR), ("G2", MINOR), ("A1", MAJOR), ("A1", MAJOR)] + THEME_CHORDS
    for i, c in enumerate(chords):
        for beat in (0, 2):
            wait.put("big", i, beat, taiko(0.5, 1.35, drummers=1, rr=i % 2), 0.95)
            wait.put("big", i, beat + 0.5, taiko(0.34, 1.35, drummers=1, rr=2), 0.8)
        for k in range(8):
            wait.put("drums", i, k / 2, tick(0.5 if k % 2 else 0.34, 1.0 if k % 2 else 0.79, 0.35 if k % 2 else -0.35, rr=k % 3))
        root = near(c[0], "D3")
        for k, step in enumerate((0, 0, 0, 1, 0, 0, 0, -2)):
            wait.put("strings", i, k / 2, spiccato(root + (step if c[0][0] == "D" else 0), 0.5 if k % 4 == 0 else 0.36, 0.2, rr=k % 3))
        wait.put("bass", i, 0, bass(near(c[0], "D2") - (12 if near(c[0], "D2") > midi("G2") else 0), round(wait.at(0, 3.6), 3), 0.42, 0.0), 0.9)
    for bar in range(0, 16, 4):
        long = round(wait.at(3, 3.4), 3)
        low_, high_ = (("A3", "Bb3"), ("D4", "Eb4"), ("A3", "Bb3"), ("E4", "F4"))[bar // 4]
        wait.put("long", bar, 0, strings(low_, long, 0.1, 0.52, -0.4, attack=1.5, tremolo=10.0), 0.8)
        wait.put("long", bar, 2, strings(high_, round(long - wait.at(0, 2), 3), 0.05, 0.46, 0.4, attack=1.5, tremolo=10.0), 0.8)
        wait.put("long", bar, 0, strings("D2", long, 0.25, 0.4, 0.1, attack=1.0), 1.0)
    fight.put("big", 0, 0, boom(0.8, 1.0))
    for i, c in enumerate(chords):
        fight.half_time(i, 0.95, fill=i % 4 == 3)
        fight.run(i, c, 0.78, high=0.7 if i >= 4 else 0.0)
        fight.low(i, c, (0, 3, 6, 8, 11, 14), 0.8, grit=0.6)
        if i < 8:
            for step, v in ((0, 0.9), (3, 0.65), (6, 0.75), (11, 0.6)):
                for k in range(3):
                    fight.put("brass", i, step / 4, brass(near(tone(c, k), "D3"), 0.22, v, (-0.4, 0.0, 0.4)[k], 4, rr=k), 0.72)
        if i % 8 == 0:
            fight.put("drums", i, 0, crash(0.8, rr=i // 8))
    fight.tune(0, [(0, 0, 8, "D5"), (2, 0, 8, "F5"), (4, 0, 8, "G5"), (6, 0, 4, "A5"), (7, 0, 4, "C#6")], strings, "long", gain=0.7, vel0=0.6, vel1=0.8, place=-0.45, attack=0.2)
    fight.chords(0, chords[:8], choir, "choir", "D4", vel=0.55, attack=0.2)
    fight.tune(8, THEME, brass, "brass", up=-12, gain=1.0, vel=0.92, place=-0.25, players=5)
    fight.tune(8, THEME, strings, "long", up=12, gain=0.75, vel0=0.8, place=-0.5, attack=0.07)
    fight.chords(8, THEME_CHORDS, choir, "choir", "D4", vel=0.65, attack=0.12)
    fight.roll(7, 4, 0.1, 0.7)
    fight.roll(15, 4, 0.1, 0.8)
    save_loop("final", [wait, fight], LEVELS)


def victory():
    """The last one standing: the theme in major, everything rings, and the music box waves goodbye."""
    s = Score(10, bpm=112, tail=3.0)
    fanfare = [
        (0, 0, 1.5, "E4"), (0, 1.5, 0.5, "F#4"), (0, 2, 1, "G#4"), (0, 3, 1, "B4"),
        (1, 0, 3, "C#5"), (1, 3, 1, "B4"),
        (2, 0, 1.5, "E5"), (2, 1.5, 0.5, "D#5"), (2, 2, 1, "C#5"), (2, 3, 1, "B4"),
        (3, 0, 2, "F#5"), (3, 2, 1, "D#5"), (3, 3, 1, "F#5"),
    ]
    chords = [("E2", MAJOR), ("A1", MAJOR), ("F#2", MINOR), ("B1", MAJOR)]
    s.put("big", 0, 0, boom(1.0, 1.2, 1.1))
    s.put("drums", 0, 0, crash(1.0, 1.2, rr=1))
    for i, c in enumerate(chords):
        s.half_time(i, 0.95, fill=i == 3)
        s.run(i, c, 0.8, high=0.8)
        s.low(i, c, (0, 6, 8, 14), 0.8, grit=0.3)
        s.shakes(i, 0.75, 1)
    s.tune(0, fanfare, brass, "brass", up=0, gain=1.0, vel=0.95, place=-0.25, players=5)
    s.tune(0, fanfare, brass, "brass", up=-12, gain=0.9, vel=0.92, place=0.25, players=5)
    s.tune(0, fanfare, strings, "long", up=12, gain=0.8, vel0=0.85, place=-0.5, attack=0.07)
    s.chords(0, chords, choir, "choir", "E4", vel=0.75, attack=0.1)
    s.roll(3, 4, 0.1, 0.8)
    s.put("drums", 3, 0, swell(s.at(0, 4), 0.6))
    # home
    s.put("big", 4, 0, boom(1.0, 1.3, 1.1, rr=1))
    s.put("big", 4, 0, taiko(1.0, 1.1, rr=3))
    s.put("drums", 4, 0, crash(1.0, 1.4, rr=2))
    s.hits.append(s.at(4))
    for m, g in (("E2", 1.0), ("B2", 0.9), ("E3", 0.8), ("G#3", 0.7), ("B3", 0.6), ("E4", 0.5)):
        s.put("brass", 4, 0, brass(m, 3.4, 1.0, 0.0, 4, attack=0.03, release=1.2, vel1=0.4), 0.72 * g)
    for m, g, w in (("E4", 0.9, -0.3), ("G#4", 0.85, 0.3), ("B4", 0.75, 0.0), ("E5", 0.65, -0.2)):
        s.put("choir", 4, 0, choir(m, 4.4, 0.95, "ah", w, vel1=0.22, release=2.2), g)
        s.put("long", 4, 0, strings(m, 6.4, 0.9, 0.18, w, release=2.0), 0.7 * g)
    s.put("bass", 4, 0, bass("E1", 2.6, 0.9, 0.3))
    home = [(0, 2, "E5"), (0, 3.5, "F#5"), (1, 0, "G#5"), (1, 1, "B5"), (1, 2, "C#6"), (1, 3.5, "B5"), (2, 0, "G#5"), (2, 1, "E5"), (2, 2, "F#5"), (2, 3.5, "D#5"), (3, 0, "E5"), (3, 1, "B5"), (3, 2, "E6")]
    for b, beat, m in home:
        s.put("bells", 4 + b, beat, celesta(midi(m), 0.72 if b < 3 else 0.58, -0.1, 1.5))
        s.put("bells", 4 + b, beat, celesta(midi(m) - 12, 0.4, 0.3, 1.5), 0.7)
    for i in range(3):
        s.shakes(4 + i, 0.5 - 0.12 * i, 2)
    y = s.mix(LEVELS, -15.0)
    y *= np.clip((y.shape[1] / SR - np.arange(y.shape[1]) / SR) / 2.5, 0, 1)
    os.makedirs(OUT, exist_ok=True)
    save(y, os.path.join(OUT, "victory.mp3"), 5)


def defeat():
    """Next time: the theme, slow and alone, that ends on a brighter chord than it began with."""
    s = Score(6, bpm=76, tail=2.0)
    chords = [("D2", MINOR), ("Bb1", MAJOR), ("C2", MAJOR), ("F2", MAJOR)]
    tune = [
        (0, 0, 1.5, "D5"), (0, 1.5, 0.5, "E5"), (0, 2, 1, "F5"), (0, 3, 1, "A5"),
        (1, 0, 3, "Bb5"), (1, 3, 1, "A5"),
        (2, 0, 1.5, "G5"), (2, 1.5, 0.5, "F5"), (2, 2, 1, "E5"), (2, 3, 1, "G5"),
        (3, 0, 2, "A5"), (3, 2, 1, "C6"), (3, 3, 1, "F6"),
    ]
    for i, c in enumerate(chords):
        s.box(i, c, 0.24, centre="D4")
        s.put("long", i, 0, strings(near(c[0], "D3"), 3.0, 0.26, 0.24, 0.2, attack=0.5, release=1.2), 0.9)
    s.put("long", 4, 0, strings("F2", 2.6, 0.24, 0.1, 0.2, attack=0.4, release=1.6), 0.9)
    s.tune(0, tune, bell(1.9, 0.6, up=0), "bells")
    s.chords(0, chords, strings, "long", "A3", vel0=0.24, vel1=0.28, attack=0.6, release=1.2)
    s.chords(4, [("F2", MAJOR)], strings, "long", "A3", vel0=0.24, vel1=0.08, attack=0.5, release=1.6)
    s.chords(0, chords, choir, "choir", "D4", vel=0.18, vel1=0.24, vowel="oo", attack=0.8)
    y = s.mix(LEVELS, -20.0)
    y *= np.clip((y.shape[1] / SR - np.arange(y.shape[1]) / SR) / 2.5, 0, 1)
    os.makedirs(OUT, exist_ok=True)
    save(y, os.path.join(OUT, "defeat.mp3"), 5)


PIECES = {"menu": menu, "flight": flight, "boss": boss, "final": final, "victory": victory, "defeat": defeat}

if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else ""
    if what == "trailer" and len(sys.argv) > 2:
        trailer(sys.argv[2])
    elif what in PIECES:
        PIECES[what]()
    else:
        sys.exit(__doc__)
