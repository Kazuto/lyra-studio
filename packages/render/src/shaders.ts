// The generated backgrounds' shaders (WebGL2) and the code that runs them. Each pattern adds light in
// two colors over the base color, measured in frame heights so it looks the same at any size, and
// uses integer hashes rather than sin()-based ones, which differ between GPUs.
import type { GeneratedPattern } from '@lyra/core';
import type { GeneratedFrame } from './generated';
import type { Size } from './layout';

/**
 * The height each pattern is drawn at, at most, before it is scaled up to the frame. Soft patterns
 * look the same drawn small and draw many times faster, which matters without a GPU (software
 * WebGL); the preview and the export use the same heights, so they look alike at any size.
 */
const MAX_HEIGHT: Record<GeneratedPattern, number> = {
  flow: 360,
  aurora: 360,
  bokeh: 360,
  waves: 720,
  stars: 720,
};

/** The size to draw `pattern` at for a frame of `size`. */
export function generatedSize(pattern: GeneratedPattern, size: Size): Size {
  const height = Math.min(size.height, MAX_HEIGHT[pattern]);

  return { width: Math.round((size.width * height) / size.height), height };
}

const VERTEX = `#version 300 es
// One triangle that covers the whole frame, without any vertex buffer.
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const PRELUDE = `#version 300 es
precision highp float;
precision highp int;

uniform vec2 u_res;
uniform float u_time;
uniform vec3 u_base;
uniform vec3 u_a;
uniform vec3 u_b;
uniform float u_energy;
uniform float u_pulse;
uniform float u_dim;
out vec4 outColor;

uint hashU(uint x) {
  x ^= x >> 16;
  x *= 0x7feb352du;
  x ^= x >> 15;
  x *= 0x846ca68bu;
  x ^= x >> 16;
  return x;
}

// 32 random bits for a lattice point and a salt.
uint hashCell(ivec2 p, uint salt) {
  uvec2 q = uvec2(p + 32768);
  return hashU(q.x ^ hashU(q.y + salt * 0x9e3779b9u));
}

// 0–1 for a lattice point and a salt.
float hash(ivec2 p, uint salt) {
  return float(hashCell(p, salt)) / 4294967295.0;
}

// Four 0–1 values from 32 random bits, 8 bits each.
vec4 bytes(uint h) {
  return vec4(uvec4(h, h >> 8, h >> 16, h >> 24) & 255u) / 255.0;
}

float noise(vec2 p) {
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i, 0u);
  float b = hash(i + ivec2(1, 0), 0u);
  float c = hash(i + ivec2(0, 1), 0u);
  float d = hash(i + ivec2(1, 1), 0u);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p, int octaves) {
  float v = 0.0;
  float amp = 0.5;
  for (int k = 0; k < octaves; k++) {
    v += amp * noise(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    amp *= 0.5;
  }
  return v;
}

float fbm(vec2 p) {
  return fbm(p, 5);
}

// p: frame heights from the center, y up; uv: 0–1 across the frame.
vec3 pattern(vec2 p, vec2 uv);

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / u_res.y;
  vec2 uv = gl_FragCoord.xy / u_res;
  outColor = vec4(clamp(pattern(p, uv), 0.0, 1.0) * (1.0 - u_dim), 1.0);
}
`;

/** Each pattern's `pattern(p, uv)`. */
const PATTERNS: Record<GeneratedPattern, string> = {
  // Slowly folding smoke in the two colors (domain-warped noise).
  flow: `
vec3 pattern(vec2 p, vec2 uv) {
  float t = u_time * 0.06;
  vec2 q = vec2(fbm(p * 1.1 + vec2(0.0, t)), fbm(p * 1.1 + vec2(5.2, 1.3 - t)));
  vec2 r = vec2(fbm(p * 1.3 + 2.2 * q + vec2(1.7 + t * 0.7, 9.2)), fbm(p * 1.3 + 2.2 * q + vec2(8.3, 2.8 - t * 0.5)));
  float n = fbm(p * 1.2 + 2.0 * r);
  vec3 light = mix(u_a, u_b, smoothstep(0.3, 0.7, q.y));
  return u_base + light * smoothstep(0.35, 0.85, n) * 0.55 * u_energy;
}`,
  // Curtains of light waving in the upper half, away from the lines at the bottom.
  aurora: `
vec3 pattern(vec2 p, vec2 uv) {
  float t = u_time * 0.12;
  vec3 col = u_base;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float edge = 0.6 + 0.09 * fi
      + 0.06 * sin(p.x * (1.1 + 0.4 * fi) + t * (1.0 + 0.3 * fi) + fi * 2.1)
      + 0.08 * (noise(vec2(p.x * 1.5 + fi * 7.0, t * 0.6)) - 0.5);
    float above = uv.y - edge;
    // Brightest just above its soft lower edge, fading upward in rays that come and go.
    float curtain = smoothstep(-0.06, 0.015, above) * exp(-max(above, 0.0) * 9.0);
    float rays = noise(vec2(p.x * 7.0 + fi * 13.0, t * 0.5 + fi * 3.0));
    rays = 0.25 + 1.1 * rays * rays;
    col += mix(u_a, u_b, fi * 0.5) * curtain * rays * 0.32 * u_energy;
  }
  return col + mix(u_a, u_b, 0.5) * smoothstep(0.55, 1.0, uv.y) * 0.05 * u_energy;
}`,
  // Soft out-of-focus lights drifting upwards, swelling with the pulse.
  bokeh: `
vec3 pattern(vec2 p, vec2 uv) {
  vec3 col = u_base;
  float aspect = u_res.x / u_res.y;
  for (int i = 0; i < 28; i++) {
    uint h = hashU(uint(i) * 0x9e3779b9u + 1u);
    vec4 r = bytes(h);
    vec4 r2 = bytes(hashU(h));
    float size = mix(0.035, 0.12, r.x) * (1.0 + 0.15 * u_pulse);
    float x = (r.z - 0.5) * (aspect + 0.2) + 0.04 * sin(u_time * 0.25 + float(i));
    float y = fract(r.w + u_time * mix(0.015, 0.05, r.y)) * 1.4 - 0.7;
    float d = length(p - vec2(x, y));
    if (d > size * 1.6) continue;
    float disc = smoothstep(size, size * 0.7, d) * 0.7 + smoothstep(size * 1.6, size * 0.5, d) * 0.3;
    float twinkle = 0.6 + 0.4 * sin(u_time * (0.4 + r2.x) + float(i) * 2.3);
    col += mix(u_a, u_b, r2.y) * disc * twinkle * 0.16 * u_energy;
  }
  return col;
}`,
  // Glowing lines rolling across the middle, higher with the pulse.
  waves: `
vec3 pattern(vec2 p, vec2 uv) {
  vec3 col = u_base;
  float t = u_time * 0.35;
  float lift = 0.7 + 0.3 * u_energy + 0.4 * u_pulse;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float y = 0.25 - 0.06 * fi
      + 0.06 * lift * sin(p.x * (1.4 + 0.25 * fi) + t * (1.0 + 0.15 * fi) + fi * 1.7)
      + 0.025 * sin(p.x * (3.1 + 0.5 * fi) - t * 1.3 + fi);
    float d = abs(p.y - y);
    float line = exp(-d * 90.0) * 0.5 + exp(-d * 14.0) * 0.12;
    col += mix(u_a, u_b, fi / 5.0) * line * u_energy;
  }
  return col;
}`,
  // Twinkling stars drifting sideways in three layers, over a faint haze.
  stars: `
vec3 pattern(vec2 p, vec2 uv) {
  vec3 col = u_base;
  float haze = fbm(p * 1.2 + vec2(u_time * 0.02, 0.0), 3);
  col += mix(u_a, u_b, smoothstep(0.3, 0.7, haze)) * smoothstep(0.4, 0.8, haze) * 0.22 * u_energy;
  for (int layer = 0; layer < 3; layer++) {
    float fl = float(layer);
    float scale = 14.0 + 10.0 * fl;
    vec2 q = p * scale + vec2(u_time * (0.25 + 0.2 * fl), 0.0);
    ivec2 cell = ivec2(floor(q));
    uint salt = uint(layer) * 7u + 11u;
    uint h = hashCell(cell, salt);
    vec4 c = bytes(h);
    if (c.x < 0.12 + 0.04 * fl) {
      vec4 c2 = bytes(hashU(h));
      float d = length(fract(q) - 0.5 - (c.yz - 0.5) * 0.7) / scale;
      float r = 0.0015 + 0.0025 * c.w * c.w;
      float twinkle = 0.55 + 0.45 * sin(u_time * (1.0 + 2.0 * c2.x) + 6.283 * c2.y);
      float star = smoothstep(r, 0.0, d) + 0.25 * smoothstep(r * 4.0, 0.0, d);
      vec3 tint = mix(vec3(1.0), mix(u_a, u_b, c2.z), 0.45);
      col += tint * star * twinkle * (0.5 + 0.5 * u_energy) * (0.5 + 0.25 * fl);
    }
  }
  return col;
}`,
};

const UNIFORMS = ['u_res', 'u_time', 'u_base', 'u_a', 'u_b', 'u_energy', 'u_pulse', 'u_dim'] as const;

interface Program {
  program: WebGLProgram;
  uniforms: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
}

/** Draws generated backgrounds on a canvas; the caller sizes the canvas. */
export interface GeneratedRenderer {
  draw(frame: GeneratedFrame): void;
  dispose(): void;
}

/** A renderer for the canvas, or null where WebGL2 isn't available. */
export function createGeneratedRenderer(
  canvas: HTMLCanvasElement | OffscreenCanvas,
): GeneratedRenderer | null {
  // Kept after drawing, so the export can copy the frame onto its 2D canvas.
  const gl = (canvas as OffscreenCanvas).getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: true,
  });

  if (!gl) return null;

  const vao = gl.createVertexArray();
  const programs = new Map<GeneratedPattern, Program>();

  const programFor = (pattern: GeneratedPattern): Program => {
    let p = programs.get(pattern);

    if (!p) {
      const program = link(gl, VERTEX, PRELUDE + PATTERNS[pattern]);

      p = {
        program,
        uniforms: Object.fromEntries(
          UNIFORMS.map((u) => [u, gl.getUniformLocation(program, u)]),
        ) as Program['uniforms'],
      };
      programs.set(pattern, p);
    }

    return p;
  };

  return {
    draw(frame) {
      if (gl.isContextLost()) return;

      const { program, uniforms: u } = programFor(frame.pattern);
      const width = gl.drawingBufferWidth;
      const height = gl.drawingBufferHeight;

      gl.viewport(0, 0, width, height);
      gl.useProgram(program);
      gl.uniform2f(u.u_res, width, height);
      gl.uniform1f(u.u_time, frame.time);
      gl.uniform3fv(u.u_base, rgb(frame.base));
      gl.uniform3fv(u.u_a, rgb(frame.colors[0]));
      gl.uniform3fv(u.u_b, rgb(frame.colors[1]));
      gl.uniform1f(u.u_energy, frame.energy);
      gl.uniform1f(u.u_pulse, frame.pulse);
      gl.uniform1f(u.u_dim, frame.dim);
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      for (const p of programs.values()) gl.deleteProgram(p.program);

      gl.deleteVertexArray(vao);
      programs.clear();
      // Browsers allow only a few WebGL contexts at a time; give this one back now.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

function link(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram();

  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`A background shader didn't link: ${gl.getProgramInfoLog(program)}`);
  }

  return program;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;

  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    throw new Error(`A background shader didn't compile: ${gl.getShaderInfoLog(shader)}`);
  }

  return shader;
}

/** #rrggbb(aa) as 0–1 RGB; the alpha doesn't apply to light. */
function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
}
