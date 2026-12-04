// The decoded-audio cache format shared by main (writer) and renderer (reader).

/** All audio is decoded to interleaved stereo Float32 at this rate; the AudioContext runs at it too. */
export const AUDIO_SAMPLE_RATE = 48_000;
export const AUDIO_CHANNELS = 2;

/** Waveform peaks: one Int16 [min, max] pair (mono mix, scaled by 32767) per this many frames. */
export const PEAK_FRAMES = 64;
