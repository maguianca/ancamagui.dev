// Small WebGL2 renderer: water shader, a half-resolution wake map, and sprites.
import { WATER_FS, FULL_VS, QUAD_VS, SPRITE_FS, DOT_FS, BUBBLE_FS } from "./shaders.js";

export const MAX_RIPPLES = 12;

export function createRenderer(canvas) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
  if (!gl) return null;

  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const program = (vs, fs) => {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    ["a_pos", "a_uv", "a_col"].forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const name = gl.getActiveUniform(p, i).name.replace("[0]", "");
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p, u };
  };

  const water = program(FULL_VS, WATER_FS);
  const sprite = program(QUAD_VS, SPRITE_FS);
  const dot = program(QUAD_VS, DOT_FS);
  const bubble = program(QUAD_VS, BUBBLE_FS);

  // one dynamic buffer: x, y, u, v, r, g, b, a
  const STRIDE = 8;
  const MAX_QUADS = 6000;
  const data = new Float32Array(MAX_QUADS * 6 * STRIDE);
  let count = 0;
  const vao = gl.createVertexArray();
  const buf = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  [[0, 2, 0], [1, 2, 8], [2, 4, 16]].forEach(([loc, size, offset]) => {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, STRIDE * 4, offset);
  });
  const emptyVao = gl.createVertexArray();

  const corners = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
  function quad(x, y, hw, hh, angle, r, g, b, a) {
    if (count >= MAX_QUADS) return;
    const c = Math.cos(angle), s = Math.sin(angle);
    let o = count++ * 6 * STRIDE;
    for (const [cx, cy] of corners) {
      const dx = cx * hw, dy = cy * hh;
      data[o++] = x + dx * c - dy * s;
      data[o++] = y + dx * s + dy * c;
      data[o++] = (cx + 1) / 2;
      data[o++] = (cy + 1) / 2;
      data[o++] = r; data[o++] = g; data[o++] = b; data[o++] = a;
    }
  }
  // a free-form soft stroke segment: (a0,a1) is the start edge, (b0,b1) the end edge
  function segment(a0x, a0y, a1x, a1y, b1x, b1y, b0x, b0y, r, g, alphaA, alphaB) {
    if (count >= MAX_QUADS) return;
    let o = count++ * 6 * STRIDE;
    const v = [[a0x, a0y, 0, alphaA], [a1x, a1y, 1, alphaA], [b1x, b1y, 1, alphaB], [a0x, a0y, 0, alphaA], [b1x, b1y, 1, alphaB], [b0x, b0y, 0, alphaB]];
    for (const [x, y, u, alpha] of v) {
      data[o++] = x; data[o++] = y; data[o++] = u; data[o++] = 0.5;
      data[o++] = r; data[o++] = g; data[o++] = 0; data[o++] = alpha;
    }
  }
  function flush(prog, w, h) {
    if (!count) return;
    gl.useProgram(prog.p);
    gl.uniform2f(prog.u.u_view, w, h);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, count * 6 * STRIDE));
    gl.drawArrays(gl.TRIANGLES, 0, count * 6);
    count = 0;
  }

  const wakeTex = gl.createTexture();
  const wakeFbo = gl.createFramebuffer();
  let W = 1, H = 1, wakeW = 1, wakeH = 1;

  function resize(w, h, scale) {
    W = w; H = h;
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    wakeW = Math.max(2, Math.round(w / 2));
    wakeH = Math.max(2, Math.round(h / 2));
    gl.bindTexture(gl.TEXTURE_2D, wakeTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, wakeW, wakeH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, wakeFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, wakeTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function texture(img) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return { tex: t, aspect: img.width / img.height };
  }

  // a blurred white silhouette, tinted at draw time into a contact shadow or a glow
  function soft(img) {
    const h = 72, w = Math.max(12, Math.round((h * img.width) / img.height)), pad = 10;
    const c = document.createElement("canvas");
    c.width = w + pad * 2;
    c.height = h + pad * 2;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, pad, pad, w, h);
    const px = ctx.getImageData(0, 0, c.width, c.height);
    let alpha = Float32Array.from({ length: c.width * c.height }, (_, i) => px.data[i * 4 + 3]);
    for (const step of [1, c.width, 1, c.width, 1, c.width]) {
      alpha = alpha.map((_, i) => {
        let sum = 0;
        for (let k = -3; k <= 3; k++) sum += alpha[i + k * step] ?? 0;
        return sum / 7;
      });
    }
    alpha.forEach((a, i) => px.data.set([255, 255, 255, a], i * 4));
    ctx.putImageData(px, 0, 0);
    return { ...texture(c), grow: c.height / h };
  }

  return {
    resize, texture, soft, quad, segment,
    // foam goes into the red channel, wave height into green
    beginWake() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, wakeFbo);
      gl.viewport(0, 0, wakeW, wakeH);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
    },
    bubbles() { flush(bubble, W, H); },
    endWake() {
      flush(dot, W, H);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
    water({ time, day, moon, calm, ripples }) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.disable(gl.BLEND);
      gl.useProgram(water.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, wakeTex);
      gl.uniform1i(water.u.u_wake, 0);
      gl.uniform2f(water.u.u_view, W, H);
      gl.uniform2f(water.u.u_res, canvas.width, canvas.height);
      gl.uniform1f(water.u.u_time, time);
      gl.uniform1f(water.u.u_day, day);
      gl.uniform3f(water.u.u_moon, moon.x, moon.y, moon.r);
      gl.uniform4f(water.u.u_calm, calm.x, calm.y, calm.rx, calm.ry);
      gl.uniform4fv(water.u.u_ripples, ripples);
      gl.bindVertexArray(emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    },
    sprite(t, x, y, height, angle, { light = 1, color = [0, 0, 0], mix = 0, alpha = 1 }) {
      const h = height * (t.grow || 1);
      gl.useProgram(sprite.p);
      gl.uniform3f(sprite.u.u_color, color[0], color[1], color[2]);
      gl.uniform1f(sprite.u.u_mix, mix);
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      quad(x, y, (h * t.aspect) / 2, h / 2, angle, light, light, light, alpha);
      flush(sprite, W, H);
    },
  };
}
