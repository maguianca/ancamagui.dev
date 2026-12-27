export const FULL_VS = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const QUAD_VS = `#version 300 es
in vec2 a_pos;
in vec2 a_uv;
in vec4 a_col;
uniform vec2 u_view;
out vec2 v_uv;
out vec4 v_col;
void main() {
  v_uv = a_uv;
  v_col = a_col;
  vec2 c = a_pos / u_view * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
}`;

// a_tint blends the picture toward a color: the night tint, or a flat shadow / glow.
export const SPRITE_VS = `#version 300 es
in vec2 a_pos;
in vec2 a_uv;
in vec4 a_col;
in vec4 a_tint;
uniform vec2 u_view;
out vec2 v_uv;
out vec4 v_col;
out vec4 v_tint;
void main() {
  v_uv = a_uv;
  v_col = a_col;
  v_tint = a_tint;
  vec2 c = a_pos / u_view * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
}`;

export const SPRITE_FS = `#version 300 es
precision mediump float;
in highp vec2 v_uv;
in vec4 v_col;
in vec4 v_tint;
uniform sampler2D u_tex;
out vec4 o;
void main() {
  vec4 t = texture(u_tex, v_uv);
  o = vec4(mix(t.rgb * v_col.rgb, v_tint.rgb * t.a, v_tint.a), t.a) * v_col.a;
}`;

// Soft strokes for the wake map: r = froth, g = wave height (additive).
export const DOT_FS = `#version 300 es
precision mediump float;
in vec2 v_uv;
in vec4 v_col;
out vec4 o;
void main() {
  float f = smoothstep(1.0, 0.0, length(v_uv * 2.0 - 1.0));
  o = vec4(v_col.rg * f * v_col.a, 0.0, 0.0);
}`;

// tiny bubbles on the surface: a bright rim, a faint body and a glint
export const BUBBLE_FS = `#version 300 es
precision mediump float;
in vec2 v_uv;
in vec4 v_col;
out vec4 o;
void main() {
  vec2 p = v_uv * 2.0 - 1.0;
  float d = length(p);
  float rim = smoothstep(0.34, 0.0, abs(d - 0.66));
  float body = smoothstep(0.9, 0.5, d) * 0.28;
  float glint = smoothstep(0.35, 0.0, length(p - vec2(-0.25, -0.3)));
  float a = clamp(rim * 0.75 + body + glint * 0.6, 0.0, 1.0) * v_col.a;
  o = vec4(v_col.rgb * a, a);
}`;

export const WATER_FS = `#version 300 es
precision highp float;
uniform vec2 u_view, u_res;
uniform float u_time, u_day;
uniform vec3 u_moon;
uniform vec4 u_calm;
uniform vec4 u_ripples[12];
uniform sampler2D u_wake;
out vec4 o;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
// value noise with derivatives: (value, d/dx, d/dy)
vec3 noised(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  float a = hash(i), b = hash(i + vec2(1, 0)), c = hash(i + vec2(0, 1)), d = hash(i + vec2(1, 1));
  float k = a - b - c + d;
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y,
              du * vec2(b - a + k * u.y, c - a + k * u.x));
}
float noise(vec2 p) { return noised(p).x; }

void swell(vec2 p, vec2 dir, float len, float amp, float speed, inout float h, inout vec2 g) {
  float k = 6.2831 / len;
  float ph = dot(p, dir) * k + u_time * speed;
  float s = sin(ph) * 0.5 + 0.5;
  h += amp * (s * s * 2.0 - 0.75);                       // peaked crests
  g += dir * amp * 2.0 * s * cos(ph) * k;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y) / u_res * u_view;   // css px, y down
  vec2 uv = p / u_view;
  float calm = 1.0 - smoothstep(0.55, 1.35, length((p - u_calm.xy) / u_calm.zw));

  // domain warp so the swells never look like straight stripes
  vec2 warp = vec2(noise(p / 240.0 + u_time * 0.045), noise(p / 240.0 + 17.3 - u_time * 0.04)) - 0.5;
  vec2 q = p + warp * 150.0;

  float h = 0.0;
  vec2 g = vec2(0.0);
  swell(q, normalize(vec2(0.55, 0.83)), 390.0, 11.0, 0.55, h, g);
  swell(q, normalize(vec2(-0.35, 0.94)), 230.0, 6.0, 0.8, h, g);
  swell(q, normalize(vec2(0.92, 0.38)), 140.0, 3.0, 1.1, h, g);
  float amp = 1.0;
  mat2 wind = mat2(0.83, -0.55, 0.55, 0.83);
  mat2 squash = mat2(1.0, 0.0, 0.0, 1.9);
  mat2 m = squash * wind / 95.0;
  vec2 np = m * q;
  for (int i = 0; i < 5; i++) {
    vec3 n = noised(np + u_time * vec2(0.16, 0.22) * (i % 2 == 0 ? 1.0 : -1.0));
    h += (n.x - 0.5) * 5.5 * amp;
    g += transpose(m) * n.yz * 6.5 * amp;
    m = mat2(1.6, 1.2, -1.2, 1.6) * m * 0.95;
    np = m * q + float(i) * 11.3;
    amp *= 0.55;
  }
  // fine wind ripples: these catch the moonlight
  vec3 r1 = noised(mat2(0.8, -0.6, 0.6, 0.8) * q / vec2(19.0, 11.0) + u_time * vec2(0.7, 0.45));
  vec3 r2 = noised(mat2(0.6, 0.8, -0.8, 0.6) * q / vec2(10.0, 7.0) - u_time * vec2(0.5, 0.8));
  vec2 fine = (transpose(mat2(0.8, -0.6, 0.6, 0.8)) * (r1.yz / vec2(19.0, 11.0))) * 2.4
            + (transpose(mat2(0.6, 0.8, -0.8, 0.6)) * (r2.yz / vec2(10.0, 7.0))) * 1.2;
  h *= 1.0 - 0.55 * calm;
  g *= 1.0 - 0.6 * calm;
  g += fine * (1.0 - 0.55 * calm);

  // boat waves from the wake map
  vec2 wuv = vec2(uv.x, 1.0 - uv.y);
  vec2 e = 5.0 / u_view;
  vec4 wk = texture(u_wake, wuv);
  vec2 wg = vec2(texture(u_wake, wuv + vec2(e.x, 0)).g - texture(u_wake, wuv - vec2(e.x, 0)).g,
                 texture(u_wake, wuv - vec2(0, e.y)).g - texture(u_wake, wuv + vec2(0, e.y)).g);
  g += wg * 1.6;
  h += wk.g * 3.0;

  // tap ripples: an expanding crest followed by two smaller ones
  float ring = 0.0;
  for (int i = 0; i < 12; i++) {
    vec4 r = u_ripples[i];
    if (r.w <= 0.0) continue;
    vec2 d = p - r.xy;
    float dist = length(d) + 0.001;
    float fade = exp(-r.z * 2.1) * r.w;
    float front = 62.0 * (1.0 - exp(-r.z * 1.9));
    if (dist > front + 14.0) continue;
    for (int j = 0; j < 3; j++) {
      float rad = front - float(j) * 9.0;
      if (rad < 2.0) continue;
      float x = dist - rad;
      float amp2 = fade * (1.0 - float(j) * 0.3);
      ring += exp(-x * x / 2.6) * amp2;
      g += (d / dist) * (-x / 3.0) * exp(-x * x / 14.0) * amp2 * 0.6;
    }
  }

  vec3 nrm = normalize(vec3(-g * 1.35, 1.0));
  vec3 light = normalize(vec3(-0.45, -0.6, 0.66));
  float diff = dot(nrm, light);

  vec3 deep = mix(vec3(0.045, 0.132, 0.262), vec3(0.016, 0.224, 0.302), u_day);     // #07102B, lifted a little
  vec3 mid  = mix(vec3(0.088, 0.325, 0.420), vec3(0.059, 0.420, 0.490), u_day);     // #0D3346, lifted a little
  vec3 high = mix(vec3(0.135, 0.395, 0.505), vec3(0.310, 0.690, 0.700), u_day);

  float t = smoothstep(-16.0, 20.0, h) * 0.75 + (noise(p / 420.0 - u_time * 0.02) - 0.5) * 0.2;
  vec3 col = mix(deep, mid, clamp(t + diff * 0.55 - 0.2, 0.0, 1.0));
  col = mix(col, high, smoothstep(0.72, 0.99, diff) * 0.5);
  col *= 0.78 + 0.34 * diff;

  vec3 half_ = normalize(light + vec3(0, 0, 1));
  float spec = pow(max(dot(nrm, half_), 0.0), 140.0);
  float path = exp(-dot((p - u_moon.xy) / u_view, (p - u_moon.xy) / u_view) * 5.0);
  vec3 lightCol = mix(vec3(0.62, 0.78, 0.95), vec3(1.0, 0.95, 0.80), u_day);
  col += lightCol * spec * (0.2 + 0.55 * path + 0.1 * u_day);

  // gentle caustics
  float c1 = noise(q / 34.0 + vec2(u_time * 0.21, -u_time * 0.13));
  float c2 = noise(q / 27.0 - vec2(u_time * 0.17, u_time * 0.19) + 7.0);
  float caustic = pow(1.0 - abs(c1 - c2), 14.0) * smoothstep(0.35, 0.75, noise(q / 130.0 + u_time * 0.07));
  col += high * caustic * (0.09 + 0.05 * u_day);

  // moonlit (or sunlit) shimmer patch: the brightest water
  vec2 md = (p - u_moon.xy) / vec2(u_moon.z * 1.5, u_moon.z);
  float moon = exp(-dot(md, md) * 1.2);
  float shimmer = smoothstep(0.45, 0.9, noise(vec2(p.x / 14.0, p.y / 4.0) + nrm.xy * 3.0 + u_time * vec2(0.5, 1.1)));
  col += lightCol * moon * (0.13 + shimmer * 0.55);

  // twinkling glints on crests
  vec2 cell = floor(p / 17.0);
  float seed = hash(cell);
  vec2 off = (vec2(hash(cell + 3.1), hash(cell + 9.7)) - 0.5) * 9.0;
  vec2 sp = p - (cell + 0.5) * 17.0 - off;
  float tw = pow(max(sin(u_time * (1.2 + seed * 2.2) + seed * 60.0), 0.0), 14.0);
  float star = exp(-dot(sp, sp) / 2.2) + exp(-abs(sp.x) * 1.6 - abs(sp.y) / 3.5) * 0.35 + exp(-abs(sp.y) * 1.6 - abs(sp.x) / 3.5) * 0.35;
  float crest = max(smoothstep(4.0, 15.0, h), moon * 1.4);
  col += lightCol * star * tw * crest * step(0.6 - moon * 0.5, seed) * (0.9 - 0.6 * calm);

  // wakes: thin translucent froth and softly lit wave crests
  float fade = 1.0 - 0.7 * calm;
  col += high * clamp(wk.g, 0.0, 1.0) * 0.55 * fade;
  float f = clamp(wk.r, 0.0, 1.0) * fade;
  if (f > 0.004) {
    vec2 fp = p + nrm.xy * 9.0;
    float r1f = 1.0 - abs(2.0 * noise(fp / 8.0 - u_time * 0.25) - 1.0);
    float r2f = 1.0 - abs(2.0 * noise(fp / 3.6 + u_time * 0.4) - 1.0);
    float lace = r1f * 0.55 + r2f * 0.45;
    float froth = smoothstep(1.0 - f * 0.75, 1.14 - f * 0.35, lace) * smoothstep(0.0, 0.2, f);
    col = mix(col, vec3(0.90, 0.98, 0.97), clamp(froth * 0.6 + f * 0.16, 0.0, 0.72));
  }
  col = mix(col, vec3(0.74, 0.88, 0.93), clamp(ring * 0.34, 0.0, 0.42));

  // quieter, deeper water under the header links, and behind the title by day
  vec3 rest = mix(vec3(0.040, 0.125, 0.225), vec3(0.030, 0.215, 0.290), u_day);
  float header = (1.0 - smoothstep(34.0, 104.0, p.y)) * (1.0 - smoothstep(190.0, 360.0, abs(p.x - u_view.x * 0.5)));
  float title = (1.0 - smoothstep(0.35, 1.25, length((p - u_calm.xy) / u_calm.zw))) * u_day * 0.55;
  col = mix(col, rest, max(header * (0.72 + 0.1 * u_day), title));

  float v = length((uv - 0.5) * vec2(1.05, 1.15));
  col *= 1.0 - smoothstep(0.38, 0.85, v) * (0.32 - 0.07 * u_day);
  col += (hash(p + fract(u_time)) - 0.5) / 255.0;
  o = vec4(col, 1.0);
}`;
