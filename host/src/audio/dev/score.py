"""New arrangements of public-domain melodies. Run with Python, see ../README.md."""
import re
import sys
import numpy as np
from orchestra import Orchestra

# Harmony is written as bass, fifth (or walking bass), and three inner voices.
# C = C3, c = middle C, c' = C5. Numbers after notes are lengths in beats.
VOICINGS = {
    "C":   (36, 43, 55, 60, 64), "C6": (36, 43, 57, 60, 64),
    "C/E": (40, 43, 55, 60, 64), "C/G": (43, 48, 55, 60, 64),
    "C7":  (36, 43, 58, 60, 64), "Cs": (36, 43, 55, 60, 65),
    "F":   (41, 48, 57, 60, 65), "F6": (41, 48, 57, 60, 62),
    "F/A": (45, 48, 57, 60, 65), "Fm": (41, 48, 56, 60, 65),
    "G":   (43, 38, 55, 59, 62), "G7": (43, 38, 53, 59, 62),
    "G/B": (47, 43, 55, 59, 62), "Gs": (43, 38, 55, 60, 62),
    "Am":  (45, 40, 57, 60, 64), "Am/G": (43, 40, 57, 60, 64),
    "Am/E": (40, 45, 57, 60, 64), "Am6": (45, 40, 54, 60, 64),
    "Em":  (40, 47, 55, 59, 64), "Em/G": (43, 47, 55, 59, 64),
    "Dm":  (38, 45, 57, 62, 65), "Dm7": (38, 45, 57, 60, 65),
    "D7":  (38, 45, 54, 60, 62), "D": (38, 45, 54, 57, 62),
    "E7":  (40, 47, 56, 59, 62), "E": (40, 47, 56, 59, 64),
    "B7":  (47, 42, 57, 63, 66), "A7": (45, 40, 55, 61, 64),
    "Bb":  (46, 41, 58, 62, 65), "Bdim": (47, 41, 56, 59, 62),
}


def parts(melody, chords, meter):
    """One chord symbol per bar. A + divides the bar evenly between changes."""
    bars = melody.strip().split("|")
    assert len(bars) == len(chords.split()), (len(bars), len(chords.split()))
    for bar, (notes, harmony) in enumerate(zip(bars, chords.split())):
        t = 0
        events = []
        for token in notes.split():
            name, sharp, octave, beats = re.fullmatch(r"([A-Ga-g-])(#?)('*)([.0-9]*)", token).groups()
            duration = float(beats or 1)
            if name != "-":
                note = (60 if name.islower() else 48) + "C D EF G A B".index(name.upper())
                events.append((t, note + len(sharp) + 12 * len(octave), duration))
            t += duration
        assert t == meter, (bar, notes, t, meter)
        yield bar, events, [VOICINGS[x] for x in harmony.split("+")]


def line(s, start, events, inst, key, gain, gate=1):
    for t, pitch, length in events:
        accent = 1 if t == 0 else .94 if t % 1 == 0 else .81
        s.note(inst, start + t, pitch + key, length * gate, gain * accent)


def strings(s, t, chord, length, level):
    for inst, i, weight in [("celli", 0, 1), ("viola", 2, .78), ("violin", 4, .57)]:
        s.note(inst, t, chord[i], length, level * weight)


def roll(s, t, chord, inst, pattern, spacing, volume):
    for i, voice in enumerate(pattern):
        if voice is not None:
            s.note(inst, t + spacing * i, chord[voice], 1.32, volume * (1 if i == 0 else .78))


SILENT = ("""
g1.5 a.5 g | e3 | g1.5 a.5 g | e3 |
d'2 d' | b3 | c'2 c' | g3 |
a2 a | c'1.5 b.5 a | g1.5 a.5 g | e3 |
a2 a | c'1.5 b.5 a | g1.5 a.5 g | e3 |
d'2 d' | f'1.5 d'.5 b | c'3 | e'3 |
c' g e | g1.5 f.5 d | c3 | -3
""", """C C6 C/E C G G7 C C7 F F6 C/E Am Dm7 F C/G C
G G7 Am C/E C/G G7 C C6""")

EARTH = ("""
c2 c c | d B c2 | f f f f | g e f2 |
g2 c' a | g2 f e | f2 e2 | d4 |
g2 a g | a e f2 | f2 g f | f d e e |
e e g f | e2 d2 | c4 | -4
""", """C G7+C F C/E+F C C/E Dm+C/E G F6+C/G F F Dm+Am
C/E+F C/G+G7 C C6""")

NOEL = ("""
e.5 d.5 c1.5 d.5 | e.5 f.5 g a.5 b.5 | c'2 b.5 a.5 | g2 a.5 b.5 |
c'2 b.5 a.5 | g a b | c' g f | e3 |
e.5 d.5 c1.5 d.5 | e.5 f.5 g a.5 b.5 | c'2 b.5 a.5 | g2 a.5 b.5 |
c'2 b.5 a.5 | g a b | c' g f | e3
""", """C G Am C/E F G C/G C C6 G Am Em/G F G C/G C""")


def quiet(name):
    # A change of key at the second carol, a quieter reprise, then home via the dominant.
    sections = [(SILENT, 3, 0, 78), (EARTH, 4, 5, 88), (SILENT, 3, 5, 82), (EARTH, 4, 0, 84)]
    if name == "results":
        sections = [(NOEL, 3, 2, 98)]
    tempos = []
    for (melody, _), meter, key, bpm in sections:
        bars = melody.count("|") + 1
        for i in range(bars):
            stretch = .88 if i == bars - 1 else .93 if i % 8 == 7 else 1
            tempos.extend([bpm * stretch * (1 + .018 * np.sin(i * .8))] * meter)
    s = Orchestra(name, tempos, -21.5)
    start = 0
    for v, (tune, meter, key, _) in enumerate(sections):
        for bar, events, changes in parts(*tune, meter):
            t = start + bar * meter
            block = bar // 8
            if name == "results":
                inst = ["harp", "soft"][block]
            else:
                inst = [["soft", "clar", "soft"], ["harp", "flute"],
                        ["clar", "harp", "flute"], ["soft", "clar"]][v][block]
            # Keep the winds in their warm middle register.
            lift = -12 if inst == "flute" and tune == SILENT else 0
            if bar >= 20 and inst == "flute":
                inst, lift = "soft", 0
            vol = .88 if inst in ("clar", "flute") else 1.24
            line(s, t, events, inst, key + lift, vol, .94)
            if bar % 8 in (0, 4) and events and (v != 0 or block > 0 or name == "results"):
                s.note("glock", t, events[0][1] + key + 12, 1.2, .125)
            if inst in ("clar", "flute"):
                line(s, t, events, "soft", key, .48, .83)
            for k, harmony in enumerate(changes):
                dur = meter / len(changes)
                pos = t + k * dur
                chord = [n + key for n in harmony]
                s.note("soft", pos, chord[0], dur * .93, .65)
                if bar >= 4 or v == 1:
                    strings(s, pos, chord, dur, .25 if block == 0 else .32)
                backing = "soft" if inst == "harp" or v == 2 else "harp"
                pattern = ([None, 1, 2, 3, 4, 2, 3, 2] if (bar + v) % 3 == 0 else
                           [None, 1, 3, None, 2, 4, 3, None] if bar % 2 else
                           [None, 2, 3, 4, None, 3, 2, 1])
                roll(s, pos, chord, backing, pattern[:int(dur * 2)], .5, .43)
            if not events:
                # A little answering figure between verses.
                notes = [60, 64, 67, 72] if v != 3 else [67, 65, 62, 59]
                for i, n in enumerate(notes):
                    s.note("soft", t + i * .5, key + n, 1.3, .54 - i * .05)
        start += (bar + 1) * meter
    s.save()

JINGLE = ("""
e e e2 | e e e2 | e g c1.5 d.5 | e4 |
f f f1.5 f.5 | f e e e.5 e.5 | e d d e | d2 g2 |
e e e2 | e e e2 | e g c1.5 d.5 | e4 |
f f f1.5 f.5 | f e e e.5 e.5 | g g f d | c4
""", """C C6 C/G C/E F C/E Dm7 G7 C Am C/G C7 F C/E G7 C""")

SLEIGH = ("""
G e d c | G3 G.5 G.5 | G e d c | A3 A.5 A.5 |
A f e d | B3 g.5 g.5 | g g f d | e3 G |
G e d c | G3 G.5 G.5 | G e d c | A3 A.5 A.5 |
A f e d | g g g g.5 g.5 | a g f d | c2 g2
""", """C C6 C F Dm G G7 C C C6 C/E F Dm G G7 C+G7""")

DECK = ("""
g1.5 f.5 e d | c d e c | d.5 e.5 f.5 d.5 e1.5 d.5 | c B c2 |
g1.5 f.5 e d | c d e c | d.5 e.5 f.5 d.5 e1.5 d.5 | c B c2 |
d1.5 e.5 f d | e1.5 f.5 g d | e.5 f.5 g a.5 b.5 c' | b a g2 |
g1.5 f.5 e d | c d e c | a.5 a.5 a.5 a.5 g1.5 f.5 | e d c2
""", """C C6 Dm7+C/E G7+C C Am Dm7+C/E G7+C Dm C/G C+F G C C6 F+G7 C""")

REST = ("""
A e e d | c B A G | A B c d | e3 A |
A e e d | c B A G | A B c d | e3 e.5 g.5 |
f.5 e.5 d d c | B A c B | A2 c d | e2 f g |
a e d c | B A c.5 B.5 A | d2 c d | e2 f g |
a e d c | B A2 A
""", """Am Am/G Am+Dm E Am C Am+Dm E Dm Em+Am Am+Dm C+F Am+Dm
Em+Am Dm C+F Am+Dm E7+Am""")


def dance(name):
    if name == "race":
        program = [(JINGLE, 2, "clar"), (SLEIGH, 2, "piano"), (JINGLE, 2, "flute"),
                   (SLEIGH, 2, "clar")]
        bpm = 156
    elif name == "team":
        program = [(DECK, 5, "piano"), (DECK, 5, "clar"), (DECK, 7, "pluck"),
                   (DECK, 7, "flute")]
        bpm = 137
    else:
        program = [(REST, 0, "pluck"), (REST, 0, "clar"), (REST, 2, "piano")]
        bpm = 126
    count = sum(tune[0].count("|") + 1 for tune, key, lead in program)
    s = Orchestra(name, [bpm] * (4 * count), -20)
    t = 0
    for v, (tune, key, lead) in enumerate(program):
        for i, events, changes in parts(*tune, 4):
            # Trade two-bar calls with the winds in the fa-la-la response.
            inst = lead
            if tune == DECK and i % 4 >= 2:
                inst = ["clar", "harp", "flute", "piano"][v]
            if tune == REST and i >= 10:
                inst = ["clar", "flute", "clar"][v]
            if tune == SLEIGH and 4 <= i % 8 < 7:
                inst = "pluck" if v == 1 else "piano"
            octave = 12 if inst == "flute" and tune != DECK else 0
            gain = {"clar": .87, "flute": .76, "pluck": 1.56, "harp": 1.32, "piano": 1.33}[inst]
            line(s, t, events, inst, key + octave, gain, .79 if tune != REST else .86)
            if inst in ("clar", "flute", "pluck"):
                line(s, t, events, "piano", key, .62, .72)
            if tune == REST and v == 0 and i < 10:
                line(s, t, events, "bassoon", key - 12, .54, .6)
            if i % 4 == 0 or (tune == JINGLE and i % 4 == 1):
                s.note("glock", t, events[0][1] + 12 + key, 1, .15)
            for k, harmony in enumerate(changes):
                chord = [n + key for n in harmony]
                dur = 4 // len(changes)
                pos = t + k * dur
                if v == 2 or i % 8 >= 5:
                    strings(s, pos, chord, dur, .21 if tune != REST else .32)
                for beat in range(0, dur, 2):
                    when = pos + beat
                    weight = 1 if beat == 0 else .82
                    s.note("bass", when, chord[beat // 2], 1.3, 1.28 * weight)
                    s.note("piano", when, chord[beat // 2], .8, .48 * weight)
                    for voice in (2, 3, 4):
                        s.note("pluck" if v != 1 else "harp", when + 1, chord[voice], .63, .39 * weight)
                    if tune == REST:
                        s.note("drum", when, 60, 1, .36 if v else .22)
                        s.note("soft", when + 1.5, chord[3], .42, .36)
                    elif v != 1 or i >= 8:
                        s.note("drum", when, 60, .8, .31)
                        s.note("bells" if tune != DECK else "tamb", when + 1, 60, .55, .14)
                        if tune == JINGLE:
                            s.note("bells", when, 60, .44, .087)
                if i % 4 == 3 or (v == 2 and i % 2 == 1):
                    # Broken chord in the space left by a long melody note.
                    roll(s, pos + dur - 2, chord, "harp", [2, 3, 4, 3], .5, .53)
            t += 4
    s.save()

# Grieg's two statements, transposed back to B minor in the orchestration below.
HALL = ("""
A.5 B.5 c.5 d.5 e.5 c.5 e | d#.5 B.5 d# d.5 A#.5 d |
A.5 B.5 c.5 d.5 e.5 c.5 e.5 a.5 | g.5 e.5 c.5 e.5 g2
""", "Am B7+Bb Am C")
ANSWER = ("""
E.5 F#.5 G#.5 A.5 B.5 G#.5 B | c.5 G#.5 c B.5 G#.5 B |
E.5 F#.5 G#.5 A.5 B.5 G#.5 B | c.5 G#.5 c B2
""", "E Bdim+E E Bdim+E")


def mountain():
    # Accelerate throughout the crossing. A final broad cadence leads back to the low reeds.
    program = [(HALL, "bassoon", -12), (ANSWER, "clar", 0), (HALL, "piano", 0),
               (HALL, "pluck", 0), (ANSWER, "flute", 12), (HALL, "clar", 0),
               (ANSWER, "piano", 12), (HALL, "flute", 12)]
    tempos = np.linspace(90, 168, len(program) * 32)
    s = Orchestra("final", tempos, -20)
    for v, (tune, inst, shift) in enumerate(program):
        for i, events, changes in parts(*tune, 4):
            for repeat in range(2):
                t = v * 32 + repeat * 16 + i * 4
                energy = .79 + .046 * v + .04 * repeat
                if v == 7 and i == 3 and repeat:
                    events = [(0, 67, .5), (.5, 64, .5), (1, 60, .5), (1.5, 64, .5), (2, 69, 2)]
                    changes = [VOICINGS["C"], VOICINGS["Am"]]
                line(s, t, events, inst, 2 + shift, energy * (1.34 if inst in ("piano", "pluck") else .85), .66)
                if inst != "piano":
                    line(s, t, events, "piano", 2, .79 * energy, .67)
                else:
                    line(s, t, events, "bassoon", -10, .47, .6)
                if repeat and inst != "pluck":
                    line(s, t, events, "pluck", 2, .64 * energy, .62)
                if v >= 5 and i == 3:
                    s.note("horn", t + 2, events[-1][1] - 10, 1.66, .58)
                for k, harmony in enumerate(changes):
                    chord = [x + 2 for x in harmony]
                    dur = 4 // len(changes)
                    pos = t + k * dur
                    if v >= 2:
                        strings(s, pos, chord, dur, .14 + .028 * v)
                    for beat in range(0, dur, 2):
                        b = pos + beat
                        s.note("bass", b, chord[beat // 2], 1.1, 1.13)
                        if v >= 1:
                            s.note("drum", b, 60, 1.3, .23 + .05 * v)
                        if v >= 3:
                            for n in chord[2:]:
                                s.note("harp", b + 1, n, .79, .39)
                        if v >= 5:
                            s.note("tamb", b + 1, 60, .38, .15)
                            s.note("bass", b + 1.5, chord[1], .42, .62)
                        if v == 7:
                            s.note("bells", b, 60, .46, .16)
    s.save()


JOY = ("""
c'2 b1.5 a.5 | g3 f | e2 d2 | c3 g |
a3 a | b3 b | c'4 | -3 c' |
c' b a g | g1.5 f.5 e c' | c' b a g | g1.5 f.5 e e |
e e e e.5 f.5 | g3 f.5 e.5 | d d d d.5 e.5 | f3 e.5 d.5 |
c c'2 a | g1.5 f.5 e f | e2 d2 | c4
""", """C+G/B C/G+F C/E+G7 C F G7 C C
C+F C/E C+F C/E Am C/G Dm G7 C+F C/E+F C/G+G7 C""")


def podium():
    s = Orchestra("podium", [116] * 76 + [98] * 4 + [124] * 76 + [86] * 4, -19.5)
    for v in range(2):
        for bar, events, changes in parts(*JOY, 4):
            t = v * 80 + bar * 4
            line(s, t, events, "piano", 2, 1.13, .88)
            line(s, t, events, "clar" if not v else "flute", 2, .74, .94)
            if bar < 8 or bar >= 16:
                line(s, t, events, "horn", -10, .61, .86)
                if events:
                    s.note("glock", t + events[0][0], events[0][1] + 14, 1.25, .17)
            for k, harmony in enumerate(changes):
                chord = [n + 2 for n in harmony]
                dur = 4 // len(changes)
                pos = t + k * dur
                strings(s, pos, chord, dur, .39 if v or bar >= 16 else .29)
                s.note("bass", pos, chord[0], dur, .94)
                s.note("drum", pos, 60, 1.15, .49)
                if bar == 19:
                    roll(s, pos, chord + [74, 78, 81, 86], "harp", range(9), .13, .72)
                    s.note("violin", pos, 74, 3.2, .42)
                    s.note("glock", pos + 1, 86, 2, .18)
                else:
                    roll(s, pos, chord, "harp", [1, 2, 3, 4, 3, 2, 3, 1][:dur * 2], .5, .46)
                    for beat in range(1, dur, 2):
                        s.note("bells", pos + beat, 60, .55, .12)
                        for n in chord[2:]:
                            s.note("pluck", pos + beat, n, .65, .35)
    s.save()


if __name__ == "__main__":
    for track in sys.argv[1:] or ["lobby", "race", "survival", "team", "final", "results", "podium"]:
        if track in ("lobby", "results"):
            quiet(track)
        elif track in ("race", "team", "survival"):
            dance(track)
        elif track == "final":
            mountain()
        elif track == "podium":
            podium()
        else:
            raise ValueError(track)
