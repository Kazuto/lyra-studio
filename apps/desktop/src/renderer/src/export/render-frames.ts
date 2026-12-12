import type { Project } from '@lyra/core';
import {
  createGeneratedRenderer,
  drawOverlay,
  frameKey,
  generatedFrame,
  generatedSize,
  singingCues,
  type Context2D,
  type OverlayLayout,
  type Size,
} from '@lyra/render';
import { layoutFor, VIDEO_SIZE } from '../render/overlay';

export interface FrameSpec {
  width: number;
  height: number;
  fps: number;
  frames: number;
}

/**
 * One export frame on a canvas of `size`: the overlay scaled from the layout, on transparency for
 * ffmpeg to put the background under, or over a generated background drawn on `under`.
 */
export function drawExportFrame(
  ctx: Context2D,
  layout: OverlayLayout,
  size: Size,
  t: number,
  under?: OffscreenCanvas | null,
): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, size.width, size.height);

  if (under) ctx.drawImage(under, 0, 0, size.width, size.height);

  ctx.setTransform(size.width / VIDEO_SIZE.width, 0, 0, size.height / VIDEO_SIZE.height, 0, 0);
  drawOverlay(ctx, layout, t);
}

export interface GeneratedLayer {
  canvas: OffscreenCanvas;
  draw(t: number): void;
  dispose(): void;
}

/**
 * The project's generated background for frames of `size`, drawn on its own canvas (at the pattern's
 * size, which drawExportFrame scales up); null for other backgrounds, or without WebGL2 (the frames
 * then go over the background color).
 */
export function generatedLayer(project: Project, size: Size): GeneratedLayer | null {
  const background = project.background;

  if (background.kind !== 'generated') return null;

  const drawn = generatedSize(background.generated.pattern, size);
  const canvas = new OffscreenCanvas(drawn.width, drawn.height);
  const renderer = createGeneratedRenderer(canvas);

  if (!renderer) return null;

  const cues = singingCues(project);

  return {
    canvas,
    draw: (t) => renderer.draw(generatedFrame(project, cues, t)!),
    dispose: () => renderer.dispose(),
  };
}

/**
 * Renders every frame of the overlay (transparent background, straight-alpha RGBA, or opaque over a
 * generated background) and passes it to `write`, awaiting it before the next. Frames identical to
 * the previous one (nothing moves between syllables, and the background doesn't move) reuse its
 * pixels. Fonts must be loaded. Returns how many frames were actually drawn.
 */
export async function renderFrames(
  project: Project,
  spec: FrameSpec,
  write: (pixels: Uint8ClampedArray) => Promise<void> | void,
): Promise<number> {
  const layout = layoutFor(project);
  const ctx = new OffscreenCanvas(spec.width, spec.height).getContext('2d', { willReadFrequently: true })!;
  const background = generatedLayer(project, spec);
  let lastKey: string | null = null;
  let pixels: Uint8ClampedArray | null = null;
  let drawn = 0;

  try {
    for (let i = 0; i < spec.frames; i++) {
      const t = (i * 1000) / spec.fps;
      const key = background ? null : frameKey(layout, t);

      if (pixels === null || key === null || key !== lastKey) {
        background?.draw(t);
        drawExportFrame(ctx, layout, spec, t, background?.canvas);
        pixels = ctx.getImageData(0, 0, spec.width, spec.height).data;
        lastKey = key;
        drawn++;
      }

      await write(pixels);
    }
  } finally {
    background?.dispose();
  }

  return drawn;
}
