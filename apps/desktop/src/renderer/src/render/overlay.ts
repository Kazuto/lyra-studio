import type { Project } from '@lyra/core';
import {
  canvasMeasurer,
  drawOverlay,
  layoutOverlay,
  type Context2D,
  type OverlayLayout,
  type Size,
  type TextMeasurer,
} from '@lyra/render';

/** Everything is laid out in this frame; the preview scales it, the exporter renders at it. */
export const VIDEO_SIZE: Size = { width: 1920, height: 1080 };

let measurer: TextMeasurer | null = null;

// The measurer caches widths, and those measured while a font was still loading are the fallback's.
document.fonts.addEventListener('loadingdone', () => (measurer = null));

/** A measurer independent of any visible canvas's transform. Widths are the fallback's until fonts load. */
export function overlayMeasurer(): TextMeasurer {
  measurer ??= canvasMeasurer(new OffscreenCanvas(1, 1).getContext('2d')!);

  return measurer;
}

export function layoutFor(project: Project, size: Size = VIDEO_SIZE): OverlayLayout {
  return layoutOverlay(project, size, overlayMeasurer());
}

/** Background plus overlay, scaled from the layout's frame to the context's canvas size. */
export function drawFrame(
  ctx: Context2D,
  project: Project,
  layout: OverlayLayout,
  t: number,
  canvasWidth: number,
  canvasHeight: number,
): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = project.background.color;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  ctx.setTransform(canvasWidth / layout.size.width, 0, 0, canvasHeight / layout.size.height, 0, 0);
  drawOverlay(ctx, layout, t);
}
