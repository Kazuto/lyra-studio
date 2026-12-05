// The hidden export window: renders every frame of the job with the preview's layout and drawing
// code and hands the pixels to the preload, which feeds them to ffmpeg.
import { parseProjectJson } from '@lyra/core';
import { loadOverlayFonts } from '../render/fonts';
import { renderFrames } from './render-frames';

async function run(): Promise<void> {
  const api = window.lyraExport;

  try {
    const job = await api.job();
    await loadOverlayFonts();
    await renderFrames(parseProjectJson(job.projectJson), job, (pixels) => api.writeFrame(pixels));
    await api.finish();
  } catch (error) {
    api.fail(error instanceof Error ? error.message : String(error));
  }
}

void run();
