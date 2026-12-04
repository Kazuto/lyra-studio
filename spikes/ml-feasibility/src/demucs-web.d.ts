// Just enough typing for the parts of demucs-web the spike uses.
declare module 'demucs-web' {
  interface Stereo { left: Float32Array; right: Float32Array }
  export class DemucsProcessor {
    constructor(options: {
      ort: unknown;
      sessionOptions?: Record<string, unknown>;
      onProgress?: (p: { progress: number; currentSegment: number; totalSegments: number }) => void;
    });
    loadModel(model: ArrayBuffer): Promise<unknown>;
    separate(left: Float32Array, right: Float32Array): Promise<{ drums: Stereo; bass: Stereo; other: Stereo; vocals: Stereo }>;
  }
}
