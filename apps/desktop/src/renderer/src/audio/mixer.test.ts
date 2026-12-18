import { describe, expect, test } from 'vitest';
import { Mixer, SONG_ONLY } from './mixer';

const RATE = 1000; // frames a second: a gain glides from 0 to 1 over 20 frames

/** A stereo track of `frames` frames at `value` (left) and −`value` (right). */
function constant(value: number, frames: number) {
  return { left: new Float32Array(frames).fill(value), right: new Float32Array(frames).fill(-value) };
}

function read(mixer: Mixer, from: number, frames: number) {
  const left = new Float32Array(frames).fill(9);
  const right = new Float32Array(frames).fill(9);

  mixer.read(from, left, right);

  return { left: [...left], right: [...right] };
}

describe('mixer', () => {
  test('plays the song alone until told otherwise, and is as long as the song', () => {
    const mixer = new Mixer(RATE);

    mixer.set('song', constant(0.5, 100));
    mixer.set('vocals', constant(0.25, 200));

    expect(mixer.frames).toBe(100);
    expect(mixer.gains).toEqual(SONG_ONLY);
    expect(read(mixer, 0, 4)).toEqual({ left: [0.5, 0.5, 0.5, 0.5], right: [-0.5, -0.5, -0.5, -0.5] });
  });

  test('mixes the tracks at their gains; a track is silent past its end', () => {
    const mixer = new Mixer(RATE);

    mixer.set('song', constant(0.5, 100));
    mixer.set('instrumental', constant(0.25, 50));
    mixer.setGains({ song: 0.5, instrumental: 1, vocals: 0 });
    read(mixer, 0, 40); // glides there

    expect(mixer.gains).toEqual({ song: 0.5, instrumental: 1, vocals: 0 });
    expect(read(mixer, 48, 4).left).toEqual([0.5, 0.5, 0.25, 0.25]);
    expect(read(mixer, 120, 2).left).toEqual([0, 0]);
  });

  test('glides to new gains frame by frame, so a change does not click', () => {
    const mixer = new Mixer(RATE);

    mixer.set('song', constant(1, 100));
    mixer.set('vocals', constant(1, 100));
    mixer.setGains({ song: 0, instrumental: 0, vocals: 1 });

    // The song goes down as the vocals come up: the sum holds, each step is 1/20.
    const { left } = read(mixer, 0, 25);

    expect(left.every((v) => Math.abs(v - 1) < 1e-6)).toBe(true);
    expect(mixer.gains).toEqual({ song: 0, instrumental: 0, vocals: 1 });

    mixer.setGains({ song: 0, instrumental: 0, vocals: 0 });
    const fading = read(mixer, 25, 5).left;

    expect(fading[0]).toBeCloseTo(0.95);
    expect(fading[4]).toBeCloseTo(0.75);
  });

  test('a stem taken out is silent; gains are kept within 0–1', () => {
    const mixer = new Mixer(RATE);

    mixer.set('song', constant(0.5, 100));
    mixer.set('vocals', constant(0.25, 100));
    mixer.setGains({ song: -1, instrumental: 0, vocals: 7 });
    read(mixer, 0, 40);
    expect(mixer.gains).toEqual({ song: 0, instrumental: 0, vocals: 1 });

    mixer.set('vocals', null);
    expect(read(mixer, 40, 2).left).toEqual([0, 0]);
  });
});
