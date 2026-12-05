import type { Project } from '@lyra/core';
import { drawOverlay, frameKey, type Context2D, type OverlayLayout, type Size } from '@lyra/render';
import { layoutFor, VIDEO_SIZE } from '../render/overlay';

export interface FrameSpec {
  width: number;
  height: number;
  fps: number;
  frames: number;
}

/** One export frame: the overlay alone on a transparent canvas of `size`, scaled from the layout. */
export function drawExportFrame(ctx: Context2D, layout: OverlayLayout, size: Size, t: number): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, size.width, size.height);
  ctx.setTransform(size.width / VIDEO_SIZE.width, 0, 0, size.height / VIDEO_SIZE.height, 0, 0);
  drawOverlay(ctx, layout, t);
}

/**
 * Renders every frame of the overlay (transparent background, straight-alpha RGBA) and passes it to
 * `write`, awaiting it before the next. Frames identical to the previous one (nothing moves between
 * syllables) reuse its pixels. Fonts must be loaded. Returns how many frames were actually drawn.
 */
export async function renderFrames(
  project: Project,
  spec: FrameSpec,
  write: (pixels: Uint8ClampedArray) => Promise<void> | void,
): Promise<number> {
  const layout = layoutFor(project);
  const ctx = new OffscreenCanvas(spec.width, spec.height).getContext('2d', { willReadFrequently: true })!;
  let lastKey: string | null = null;
  let pixels: Uint8ClampedArray | null = null;
  let drawn = 0;

  for (let i = 0; i < spec.frames; i++) {
    const t = (i * 1000) / spec.fps;
    const key = frameKey(layout, t);

    if (pixels === null || key === null || key !== lastKey) {
      drawExportFrame(ctx, layout, spec, t);
      pixels = ctx.getImageData(0, 0, spec.width, spec.height).data;
      lastKey = key;
      drawn++;
    }

    await write(pixels);
  }

  return drawn;
}
