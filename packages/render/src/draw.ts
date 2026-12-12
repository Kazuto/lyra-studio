import type { Ms, WipeColors } from '@lyra/core';
import { frameState, type VisibleLine } from './frame';
import type { LineLayout, OverlayLayout, TextLayout, TextMeasurer, TitleCardLayout } from './layout';

export type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Blur radius of the glow around sung backing vocals, in em. */
const GLOW_EM = 0.35;

/**
 * Draws the lyrics overlay at time t onto a transparent context sized like `layout.size` (apply a
 * transform first to draw at another size). Per line: the singer's name and countdown, the unsung
 * text, then the sung colors up to the wipe position; a line more than one singer sings, a stretch
 * at a time in each singer's colors.
 */
export function drawOverlay(ctx: Context2D, layout: OverlayLayout, t: Ms): void {
  const state = frameState(layout, t);

  if (state.lines.length === 0 && state.title <= 0) return;

  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  if (state.title > 0) drawTitleCard(ctx, layout.titleCard!, state.title);

  for (const v of state.lines) {
    if (v.alpha > 0) drawLine(ctx, v);
  }

  ctx.restore();
}

function drawLine(ctx: Context2D, v: VisibleLine): void {
  const { line } = v;

  ctx.globalAlpha = v.alpha;

  if (line.label) {
    drawText(
      ctx,
      line.label,
      line.colors.sungFill,
      line.colors.unsungOutline,
      (line.outlinePx / line.fontPx) * line.label.fontPx,
    );
  }

  if (v.dots > 0) drawDots(ctx, line, v.dots);

  if (!line.runs) {
    drawLyric(ctx, v, line.colors);

    return;
  }

  const pad = line.outlinePx + line.fontPx; // room for outlines and ascenders/descenders

  line.runs.forEach((run, i) => {
    const next = line.runs![i + 1];
    const left = i > 0 ? line.x + run.x0 : line.x - pad;
    const right = next ? line.x + next.x0 : line.x + line.width + pad;

    ctx.save();
    ctx.beginPath();
    ctx.rect(left, line.baseline - 2 * pad, right - left, 4 * pad);
    ctx.clip();
    drawLyric(ctx, v, run.colors);
    ctx.restore();
  });
}

/** The line's text in the unsung colors, then the sung colors up to the wipe. */
function drawLyric(ctx: Context2D, v: VisibleLine, colors: WipeColors): void {
  const { line } = v;

  drawText(ctx, line, colors.unsungFill, colors.unsungOutline, line.outlinePx);

  if (v.edge > 0) {
    drawSoftWipe(ctx, v, colors);

    return;
  }

  if (v.reach <= 0) return;

  if (v.reach === Infinity) {
    drawSung(ctx, line, colors);

    return;
  }

  ctx.save();
  ctx.beginPath();
  const pad = line.outlinePx + line.fontPx;

  ctx.rect(line.x - pad, line.baseline - 2 * pad, v.reach + pad, 4 * pad);
  ctx.clip();
  drawSung(ctx, line, colors);
  ctx.restore();
}

function drawSung(ctx: Context2D, line: LineLayout, colors: WipeColors): void {
  if (!line.glow) {
    drawText(ctx, line, colors.sungFill, colors.sungOutline, line.outlinePx);

    return;
  }

  ctx.save();
  ctx.shadowColor = colors.sungFill;
  // Shadows ignore the transform, so scale the blur to match the text.
  ctx.shadowBlur = GLOW_EM * line.fontPx * Math.abs(ctx.getTransform().a);
  drawText(ctx, line, colors.sungFill, colors.sungOutline, line.outlinePx);
  ctx.restore();
}

let scratch: OffscreenCanvas | null = null;

/**
 * The sung part with a soft edge: drawn on a scratch canvas covering just this line, faded out
 * across the edge with a gradient, then copied over the unsung text.
 */
function drawSoftWipe(ctx: Context2D, v: VisibleLine, colors: WipeColors): void {
  const { line } = v;
  const pad = line.outlinePx + line.fontPx;
  const left = line.x - pad;
  const right = line.x + v.wipe + v.edge / 2;
  const top = line.baseline - 2 * pad;
  const bottom = line.baseline + 2 * pad;
  const m = ctx.getTransform();
  const x0 = Math.max(0, Math.floor(m.a * left + m.e));
  const x1 = Math.min(ctx.canvas.width, Math.ceil(m.a * right + m.e));
  const y0 = Math.max(0, Math.floor(m.d * top + m.f));
  const y1 = Math.min(ctx.canvas.height, Math.ceil(m.d * bottom + m.f));
  const w = x1 - x0;
  const h = y1 - y0;

  if (w <= 0 || h <= 0) return;

  if (!scratch || scratch.width < w || scratch.height < h) {
    scratch = new OffscreenCanvas(Math.max(w, scratch?.width ?? 0), Math.max(h, scratch?.height ?? 0));
  }

  const s = scratch.getContext('2d')!;

  s.setTransform(1, 0, 0, 1, 0, 0);
  s.clearRect(0, 0, scratch.width, scratch.height);
  s.setTransform(m.a, m.b, m.c, m.d, m.e - x0, m.f - y0);
  s.textBaseline = 'alphabetic';
  s.textAlign = 'left';
  s.lineJoin = 'round';
  s.miterLimit = 2;
  s.save();
  s.beginPath();
  s.rect(left, top, right - left, bottom - top);
  s.clip();
  drawSung(s, line, colors);
  s.restore();

  const fade = s.createLinearGradient(line.x + v.wipe - v.edge / 2, 0, right, 0);

  fade.addColorStop(0, '#000');
  fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
  s.globalCompositeOperation = 'destination-in';
  s.fillStyle = fade;
  s.fillRect(left, top, right - left, bottom - top);
  s.globalCompositeOperation = 'source-over';

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(scratch, 0, 0, w, h, x0, y0, w, h);
  ctx.restore();
}

/** The countdown: dots above the line's start, the rightmost going first. */
function drawDots(ctx: Context2D, line: LineLayout, dots: number): void {
  const c = line.countdown!;

  ctx.fillStyle = line.colors.sungFill;
  ctx.strokeStyle = line.colors.unsungOutline;
  ctx.lineWidth = 0.5 * c.radius;

  for (let k = 0; k < dots; k++) {
    ctx.beginPath();
    ctx.arc(c.x + k * c.step, c.y, c.radius, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.fill();
  }
}

function drawTitleCard(ctx: Context2D, card: TitleCardLayout, alpha: number): void {
  ctx.globalAlpha = alpha;

  for (const text of card.texts)
    drawText(ctx, text, card.colors.unsungFill, card.colors.unsungOutline, card.outline * text.fontPx);
}

function drawText(ctx: Context2D, text: TextLayout, fill: string, outline: string, outlinePx: number): void {
  ctx.font = text.font;
  ctx.lineWidth = 2 * outlinePx; // strokes are centered on the glyph edge
  ctx.strokeStyle = outline;
  ctx.fillStyle = fill;
  ctx.strokeText(text.text, text.x, text.baseline);
  ctx.fillText(text.text, text.x, text.baseline);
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
