// Small WebGL2 renderer: water shader, a half-resolution wake map, and sprites.
import { WATER_FS, FULL_VS, QUAD_VS, SPRITE_VS, SPRITE_FS, DOT_FS, BUBBLE_FS } from "./shaders.js";

export const MAX_RIPPLES = 12;

export function createRenderer(canvas) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
  if (!gl) return null;

  // shaders compile in the background; ready resolves once they are usable, so the page never freezes
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const programs = [];
  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const program = (vs, fs) => {
    const p = gl.createProgram(), shaders = [compile(gl.VERTEX_SHADER, vs), compile(gl.FRAGMENT_SHADER, fs)];
    for (const s of shaders) gl.attachShader(p, s);
    ["a_pos", "a_uv", "a_col", "a_tint"].forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    const prog = { p, u: {}, shaders };
    programs.push(prog);
    return prog;
  };
  const finish = ({ p, u, shaders }) => {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(shaders.map((s) => gl.getShaderInfoLog(s)).join("") || gl.getProgramInfoLog(p));
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const name = gl.getActiveUniform(p, i).name.replace("[0]", "");
      u[name] = gl.getUniformLocation(p, name);
    }
  };

  const water = program(FULL_VS, WATER_FS);
  const sprite = program(SPRITE_VS, SPRITE_FS);
  const dot = program(QUAD_VS, DOT_FS);
  const bubble = program(QUAD_VS, BUBBLE_FS);

  const ready = (async () => {
    while (parallel && !programs.every(({ p }) => gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR))) {
      await new Promise((r) => setTimeout(r, 16));
    }
    programs.forEach(finish);
  })();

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
    const put = (x, y, u, alpha) => {
      data[o] = x; data[o + 1] = y; data[o + 2] = u; data[o + 3] = 0.5;
      data[o + 4] = r; data[o + 5] = g; data[o + 6] = 0; data[o + 7] = alpha;
      o += STRIDE;
    };
    put(a0x, a0y, 0, alphaA); put(a1x, a1y, 1, alphaA); put(b1x, b1y, 1, alphaB);
    put(a0x, a0y, 0, alphaA); put(b1x, b1y, 1, alphaB); put(b0x, b0y, 0, alphaB);
  }
  function flush(prog, w, h) {
    if (!count) return;
    gl.useProgram(prog.p);
    gl.uniform2f(prog.u.u_view, w, h);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    // fresh storage for each draw, so the browser never waits for the previous one to finish
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, count * 6 * STRIDE), gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, count * 6);
    count = 0;
  }

  const wakeTex = gl.createTexture();
  const wakeFbo = gl.createFramebuffer();
  // the water is drawn a little smaller and stretched, since it is soft anyway; boats and flowers stay sharp
  const waterBuf = gl.createRenderbuffer();
  const waterFbo = gl.createFramebuffer();
  let W = 1, H = 1, wakeW = 1, wakeH = 1, waterW = 1, waterH = 1;

  function resize(w, h, scale, waterScale) {
    W = w; H = h;
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    waterW = Math.max(2, Math.round(w * Math.min(scale, waterScale)));
    waterH = Math.max(2, Math.round(h * Math.min(scale, waterScale)));
    gl.bindRenderbuffer(gl.RENDERBUFFER, waterBuf);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, waterW, waterH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, waterFbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, waterBuf);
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

  // every picture shares one texture (made by art/atlas.mjs), so all sprites are a single draw
  const atlasTex = gl.createTexture();
  function atlas(img) {
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LOD, img.width > 1024 ? 4 : 3);   // smaller copies would blend neighbours together
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  // sprites collect here until sprites() draws them: x, y, u, v, r, g, b, a, tint r, g, b, mix
  const S_STRIDE = 12, MAX_SPRITES = 1200;
  const sData = new Float32Array(MAX_SPRITES * 6 * S_STRIDE);
  let sCount = 0;
  const sVao = gl.createVertexArray(), sBuf = gl.createBuffer();
  gl.bindVertexArray(sVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, sBuf);
  [[0, 2, 0], [1, 2, 8], [2, 4, 16], [3, 4, 32]].forEach(([loc, size, offset]) => {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, S_STRIDE * 4, offset);
  });

  return {
    ready, resize, atlas, quad, segment,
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
      gl.bindFramebuffer(gl.FRAMEBUFFER, waterFbo);
      gl.viewport(0, 0, waterW, waterH);
      gl.disable(gl.BLEND);
      gl.useProgram(water.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, wakeTex);
      gl.uniform1i(water.u.u_wake, 0);
      gl.uniform2f(water.u.u_view, W, H);
      gl.uniform2f(water.u.u_res, waterW, waterH);
      gl.uniform1f(water.u.u_time, time);
      gl.uniform1f(water.u.u_day, day);
      gl.uniform3f(water.u.u_moon, moon.x, moon.y, moon.r);
      gl.uniform4f(water.u.u_calm, calm.x, calm.y, calm.rx, calm.ry);
      gl.uniform4fv(water.u.u_ripples, ripples);
      gl.bindVertexArray(emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, waterFbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      gl.blitFramebuffer(0, 0, waterW, waterH, 0, 0, canvas.width, canvas.height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    },
    sprite(t, x, y, height, angle, { light = 1, color = [0, 0, 0], mix = 0, alpha = 1 }) {
      if (sCount >= MAX_SPRITES) return;
      const hh = (height * t.grow) / 2, hw = hh * t.aspect;
      const c = Math.cos(angle), s = Math.sin(angle);
      let o = sCount++ * 6 * S_STRIDE;
      for (const [cx, cy] of corners) {
        const dx = cx * hw, dy = cy * hh;
        sData[o] = x + dx * c - dy * s; sData[o + 1] = y + dx * s + dy * c;
        sData[o + 2] = cx < 0 ? t.u0 : t.u1; sData[o + 3] = cy < 0 ? t.v0 : t.v1;
        sData[o + 4] = sData[o + 5] = sData[o + 6] = light; sData[o + 7] = alpha;
        sData[o + 8] = color[0]; sData[o + 9] = color[1]; sData[o + 10] = color[2]; sData[o + 11] = mix;
        o += S_STRIDE;
      }
    },
    sprites() {
      if (!sCount) return;
      gl.useProgram(sprite.p);
      gl.uniform2f(sprite.u.u_view, W, H);
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.bindVertexArray(sVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, sBuf);
      gl.bufferData(gl.ARRAY_BUFFER, sData.subarray(0, sCount * 6 * S_STRIDE), gl.STREAM_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, sCount * 6);
      sCount = 0;
    },
  };
}
