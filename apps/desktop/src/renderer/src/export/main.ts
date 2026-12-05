// The hidden export window: renders every frame of the job with the preview's layout and drawing
// code and hands the pixels to the preload, which feeds them to ffmpeg.
import { parseProjectJson } from '@lyra/core';
import { loadProjectFonts } from '../render/fonts';
import { renderFrames } from './render-frames';

async function run(): Promise<void> {
  const api = window.lyraExport;

  try {
    const job = await api.job();

    const project = parseProjectJson(job.projectJson);

    await loadProjectFonts(project);
    await renderFrames(project, job, (pixels) => api.writeFrame(pixels));
    await api.finish();
  } catch (error) {
    api.fail(error instanceof Error ? error.message : String(error));
  }
}

void run();
