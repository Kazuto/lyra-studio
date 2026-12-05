import type { Ms } from '@lyra/core';
import { frameState } from './frame';
import type { LineLayout, OverlayLayout, TextMeasurer } from './layout';

export type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * Draws the lyrics overlay at time t onto a transparent context sized like `layout.size` (apply a
 * transform first to draw at another size). Unsung text first, then the sung colors clipped to the
 * wipe position.
 */
export function drawOverlay(ctx: Context2D, layout: OverlayLayout, t: Ms): void {
  const state = frameState(layout, t);
  if (!state.page || state.alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = state.alpha;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  state.page.lines.forEach((line, i) => {
    drawText(ctx, line, line.colors.unsungFill, line.colors.unsungOutline);
    const wipe = state.wipes[i]!;
    if (wipe <= 0) return;
    ctx.save();
    ctx.beginPath();
    const pad = line.outlinePx + line.fontPx; // room for outlines and ascenders/descenders
    ctx.rect(line.x - pad, line.baseline - 2 * pad, wipe + pad, 4 * pad);
    ctx.clip();
    drawText(ctx, line, line.colors.sungFill, line.colors.sungOutline);
    ctx.restore();
  });
  ctx.restore();
}

function drawText(ctx: Context2D, line: LineLayout, fill: string, outline: string): void {
  ctx.font = line.font;
  ctx.lineWidth = 2 * line.outlinePx; // strokes are centered on the glyph edge
  ctx.strokeStyle = outline;
  ctx.fillStyle = fill;
  ctx.strokeText(line.text, line.x, line.baseline);
  ctx.fillText(line.text, line.x, line.baseline);
}

/** Measures with a canvas context; caches results (layout measures many prefixes). */
export function canvasMeasurer(ctx: Context2D): TextMeasurer {
  const cache = new Map<string, number>();

  return {
    measure(text, font) {
      const key = `${font}\u0000${text}`;
      let width = cache.get(key);

      if (width === undefined) {
        ctx.font = font;
        width = ctx.measureText(text).width;
        cache.set(key, width);
      }

      return width;
    },
  };
}
