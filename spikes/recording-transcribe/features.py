"""Time-frequency front end shared by method B and the plots: CQT magnitude, 1/3-semitone bins, 2.7 ms hop."""
import librosa
import numpy as np

FMIN = 50.0
BINS_PER_OCTAVE = 36
N_BINS = 7 * BINS_PER_OCTAVE  # 50 Hz … 6.4 kHz
HOP = 128  # at 48 kHz: 2.67 ms


def cqt_mag(x, sr, hop=HOP):
    return np.abs(librosa.cqt(x, sr=sr, hop_length=hop, fmin=FMIN, n_bins=N_BINS,
                              bins_per_octave=BINS_PER_OCTAVE)).astype(np.float32)


def bin_of(hz):
    return BINS_PER_OCTAVE * np.log2(np.asarray(hz) / FMIN)
