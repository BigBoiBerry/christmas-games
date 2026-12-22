"""Offline VSCO 2 CE sampler for the Christmas score. No Python or samples needed at runtime."""
from functools import lru_cache
from pathlib import Path
import os
import random
from urllib.parse import quote
from urllib.request import urlretrieve

import numpy as np
import pyloudnorm as loudness
from scipy.signal import butter, oaconvolve, sosfilt
import soundfile as sf

RATE = 44100
OUTPUT = Path(__file__).resolve().parents[4] / "public/audio"
CACHE = Path(os.getenv("VSCO_CACHE", Path.home() / ".cache/christmas-vsco"))
VSCO = "https://raw.githubusercontent.com/sgossner/VSCO-2-CE/440300901dfe9275fd84e0b7763af1f8443ae62e/"

# VSCO uses C3 for middle C in the orchestral instruments, C4 in the piano and harp.
# The two pizzicato and percussion takes alternate so repeated notes have different attacks.
# folder, file pattern, available pitches, octave correction, stereo position
BANK = {
    "piano": ("Keys/Upright Nr1", "UR1_{}_mf_RR1", "C2 G2 C3 G3 C4 G4 C5 G5 C6", 0, -.12),
    "soft": ("Keys/Upright Nr1", "UR1_{}_pp_RR1", "C2 G2 C3 G3 C4 G4 C5 G5 C6", 0, -.12),
    "harp": ("Strings/Harp", "KSHarp_{}_mf", "D2 F2 A2 C3 E3 G3 B3 D4 F4 A4 C5 E5 G5 B5 D6", 0, .32),
    "celli": ("Strings/Cello Section/susvib", "susvib_{}_v1_1", "C1 E1 G1 B1 D2 F2 A2 C3 E3 G3", 1, .18),
    "viola": ("Strings/Viola Section/susvib", "ViolaEns_susvib_{}_v1_1", "C2 E2 G2 B2 D3 F3 A3 C4 E4 G4", 1, .37),
    "violin": ("Strings/Violin Section/susVib", "VlnEns_susVib_{}_v1", "G2 B2 D3 F#3 A3 C4 E4 G4 B4", 1, -.37),
    "pluck": ("Strings/Violin Section/Pizz", "VlnEns_Pizz_{}_v2_rr{take}", "G2 B2 D3 F#3 A3 C4 E4 G4 B4", 1, -.26),
    "bass": ("Strings/Cello Section/pizzT", "pizzT_{}_v2_RR{take}", "C1 E1 G1 B1 D2 F2 A2 C3 E3 G3", 1, .12),
    "flute": ("Woodwinds/Flute/susNV", "LDFlute_susNV_{}_v1_1", "C3 E3 A3 C4 E4 A4 C5", 1, .14),
    "clar": ("Woodwinds/Clarinet/susLong", "DCClar_susLong_{}_v2_rr1_sum", "D2 F2 A#2 D3 F3 A#3 D4 F4", 1, -.06),
    "bassoon": ("Woodwinds/Bassoon/stac", "PSBassoon_{}_v2_rr1", "F1 A1 C2 E2 G2 A2 C3 E3", 1, .22),
    "horn": ("Brass/F Horn/sus", "MOHorn_sus_{}_v2_1", "G1 A#1 D2 F2 A2 C3", 1, -.18),
    "glock": ("Percussion/Glock", "glock_medium_{}", "G4 C5 G5 C6", 1, .24),
    "bells": ("Percussion", "Sleighbells_Hit_v1_rr{take}_Mid", "C4", 0, -.32),
    "drum": ("Percussion", "BDrumNewhit_v2_rr{take}_Sum", "C4", 0, .0),
    "tamb": ("Percussion", "Tamb1-Hit_v1_rr{take}_Sum", "C4", 0, .35),
}


def midi(note):
    return (int(note[-1]) + 1) * 12 + "C D EF G A B".index(note[0]) + ("#" in note)


@lru_cache(maxsize=256)
def sample(inst, pitch, take):
    folder, pattern, keys, octave, pan = BANK[inst]
    key = min(keys.split(), key=lambda n: abs(midi(n) + 12 * octave - pitch))
    name = pattern.format(key, take=take) + ".wav"
    path = CACHE / ("piano" if inst == "soft" else inst) / name
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        urlretrieve(VSCO + quote(folder + "/" + name), path)
    y, sr = sf.read(path, always_2d=True, dtype="float32")
    y = y.mean(axis=1)
    # Remove stand noise and pre-roll. Bowed notes have particularly long lead-ins.
    root = midi(key) + 12 * octave
    cutoff = min(150, .55 * 440 * 2 ** ((root - 69) / 12)) if inst != "drum" else 32
    y = sosfilt(butter(2, cutoff, "highpass", fs=sr, output="sos"), y)
    bowed = inst in ("violin", "celli", "viola")
    onset = np.argmax(abs(y) > abs(y).max() * (.23 if bowed else .055))
    y = y[max(0, onset - round(.006 * sr)):]
    # Match short-term energy, retaining each instrument's natural decay.
    window = int(sr * .06)
    frames = y[:len(y) // window * window].reshape(-1, window)
    y /= np.max(np.sqrt(np.mean(frames ** 2, axis=1)))
    # Compensate for the small tuning offsets of the recorded harp and glockenspiel.
    tuning = {"harp": -.085, "glock": .105}.get(inst, 0)
    speed = sr / RATE * 2 ** ((pitch - root - tuning) / 12)
    return np.interp(np.arange(0, len(y) - 1, speed), np.arange(len(y)), y).astype("f"), pan


class Orchestra:
    def __init__(self, name, tempos, target):
        self.name = name
        self.target = target
        self.times = np.r_[0, np.cumsum(60 / np.array(tempos))]
        self.beats = np.arange(len(self.times))
        self.mix = np.zeros((round(self.times[-1] * RATE), 2), dtype="f")
        self.takes = {}
        self.rng = random.Random(name)

    def note(self, inst, beat, pitch, beats, level):
        if level <= 0:
            return
        start, end = np.interp([beat, beat + beats], self.beats, self.times)
        take = 1
        if "{take}" in BANK[inst][1]:
            take = self.takes.get((inst, pitch), 1)
            self.takes[inst, pitch] = 3 - take
        wave, pan = sample(inst, pitch, take)
        bowed = inst in ("violin", "viola", "celli")
        wind = inst in ("flute", "horn", "clar")
        release = .27 if bowed else .085 if wind else .33
        attack = .095 if bowed else .024 if wind else .002
        length = min(len(wave), round((end - start + release) * RATE))
        y = wave[:length].copy()
        a = min(length, round(RATE * attack))
        r = min(length, round(RATE * release))
        y[:a] *= np.linspace(0, 1, a)
        y[-r:] *= np.linspace(1, 0, r) ** 2
        if wind or bowed:
            # Swell through the phrase and taper into the following note.
            y *= np.interp(np.arange(length), [0, .42 * length, length], [.83, 1, .72])
        y *= level * self.rng.uniform(.93, 1.07)
        if inst in ("soft", "piano"):
            pan += (pitch - 60) * .009
        position = np.sqrt([1 - pan, 1 + pan])
        offset = self.rng.uniform(-.009, .009) - attack * .63
        i = round((start + offset) * RATE) % len(self.mix)
        # Fold overhanging releases and early attacks across the musical loop point.
        cut = min(length, len(self.mix) - i)
        self.mix[i:i + cut] += y[:cut, None] * position
        self.mix[:length - cut] += y[cut:, None] * position

    def save(self):
        # Short stereo room with pre-delay, early reflections and a diffuse tail.
        # Circular convolution keeps the reverb continuous at the loop boundary.
        rng = np.random.default_rng(24)
        dry = self.mix.mean(axis=1)
        for ch in range(2):
            t = np.arange(int(RATE * 2)) / RATE
            ir = rng.standard_normal(len(t)) * np.exp(-4.1 * t) * (t > .039)
            ir /= np.linalg.norm(ir)
            ir = sosfilt(butter(2, 5200, fs=RATE, output="sos"), ir)
            for delay, amp in [(.018, .30), (.031, -.19), (.051, .14)]:
                ir[int(RATE * (delay + ch * .004))] += amp
            wet = oaconvolve(dry, ir.astype("f"))
            wet[:len(ir) - 1] += wet[len(dry):]
            self.mix[:, ch] += .29 * wet[:len(dry)]
        meter = loudness.Meter(RATE)
        self.mix *= 10 ** ((self.target - meter.integrated_loudness(self.mix)) / 20)
        # Soft peak ceiling, with headroom for Vorbis encoding and resampling.
        self.mix[:] = .77 * np.tanh(self.mix / .77)
        # Keep the encoder boundary clear of the downbeat and its attack.
        self.mix = np.roll(self.mix, round(.065 * RATE), axis=0)
        OUTPUT.mkdir(parents=True, exist_ok=True)
        path = OUTPUT / (self.name + ".ogg")
        with sf.SoundFile(path, "w", RATE, 2, subtype="VORBIS", compression_level=.48) as file:
            for start in range(0, len(self.mix), 8192):
                file.write(self.mix[start:start + 8192])
        out, sr = sf.read(path, dtype="float32", always_2d=True)
        print(f"{self.name}: {len(out)/sr:.4f}s, {meter.integrated_loudness(out):.1f} LUFS, "
              f"peak {abs(out).max():.3f}, seam {abs(out[0]-out[-1]).max():.4f}, {path.stat().st_size} B", flush=True)
        assert len(out) == len(self.mix) and abs(out).max() < .95
