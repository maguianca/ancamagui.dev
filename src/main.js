import { createRenderer, MAX_RIPPLES } from "./renderer.js";
import { inject } from "@vercel/analytics";
import pictures from "./atlas.json";

// counts visits in Vercel, on the live site only
if (import.meta.env.PROD) inject({ mode: "production" });

const canvas = document.getElementById("sea");
const moonBtn = document.getElementById("moon");
// inner pages have no moon button: there the sea is only a quiet backdrop with one boat
const backdrop = !moonBtn;
const pills = Object.fromEntries([...document.querySelectorAll(".pill")].map((el) => [el.dataset.page, el]));
const reducedQuery = matchMedia("(prefers-reduced-motion: reduce)");
// ?reduced previews the reduced-motion version in development
let reduced = reducedQuery.matches || (import.meta.env.DEV && location.search === "?reduced");

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const TAU = Math.PI * 2;

// behind a page the sea keeps its full height while a phone hides its address bar on scroll
// (a much smaller value means the page styles have not arrived yet, so it is not to be trusted)
const seaHeight = () => (backdrop && canvas.clientHeight > innerHeight * 0.75 ? canvas.clientHeight : innerHeight);
let W = innerWidth, H = seaHeight(), mobile = W < 700;
// render sharply, but never more than about 1.6 million pixels, so laptop graphics stay smooth
let ease = 1;   // lowered step by step if the device cannot keep up
const pickQuality = () => Math.max(0.6, Math.min(devicePixelRatio || 1, backdrop ? 1 : mobile ? 1.25 : 1.5, Math.sqrt(1.6e6 / (W * H))) * ease);
let quality = pickQuality();
const pickWater = () => (mobile ? 0.8 : 0.9) * ease;
const calm = {}, moon = {};

let renderer = null;
try { renderer = createRenderer(canvas); } catch (err) { console.error(err); }

// ---------- world ----------
// wide screens: six boats share one ring around the title; tall screens: three loop above it, three below
// the two without a label are smaller and sit opposite each other, keeping the others company
const BOATS = [
  { id: "1", label: "projects", size: 1 },
  { id: "2", label: "research", size: 0.95 },
  { id: "3", size: 0.82 },
  { id: "4", label: "about me", size: 0.96 },
  { id: "5", label: "contact", size: 0.95 },
  { id: "6", size: 0.82 },
];
// a long page can ask for water and blossoms only, so no boat sails behind its text
const FLEET = !backdrop ? BOATS : canvas.dataset.boats === "none" ? [] : BOATS.filter((b) => b.id === "3");
const boats = FLEET.map((b) => ({ ...b, x: 0, y: 0, a: 0, boost: 0, kick: 0, px: 0, py: 0, held: false, trail: [], travel: 0, shed: 0, surges: [], veer: 0 }));
let lap = 0;   // where the first slot of the ring is, in radians

function track(i) {
  if (H > W) {
    const top = i < 3;
    return { cx: W * 0.5, cy: H * (top ? 0.22 : 0.79), rx: W * 0.31, ry: H * 0.08, slot: (i % 3) / 3 * TAU + (top ? -2.6 : 0.5) };
  }
  // a phone held sideways: sail a little lower, clear of the header links
  const short = H < 500;
  return { cx: W * 0.5, cy: H * (short ? 0.565 : 0.51), rx: W * 0.39, ry: H * (short ? 0.325 : 0.37), slot: (i / 6) * TAU - 2.6 };
}
// full blossoms stay near the edges; on tall screens the side ones float below the subtitle
const BLOOM_SPOTS = { wide: [[0.07, 0.56], [0.93, 0.53], [0.52, 0.91]], tall: [[0.1, 0.65], [0.92, 0.63], [0.52, 0.94]] };
const blooms = [0, 1, 2].map((i) => ({ ax: 0, ay: 0, x: 0, y: 0, vx: 0, vy: 0, a: rand(0, TAU), img: i, taps: 0, last: 0, wobble: 0, bob: 0, regrow: 1 }));
const petals = Array.from({ length: backdrop ? (mobile ? 8 : 14) : mobile ? 15 : 26 }, () => ({ x: 0, y: 0, vx: 0, vy: 0, a: rand(0, TAU), spin: rand(-0.25, 0.25), img: Math.floor(rand(0, 5)), s: rand(0.75, 1.2), phase: rand(0, TAU), bob: 0 }));
const burst = [];
const foam = [];      // feathery flecks, drawn into the wake map
const bubbles = [];
const ripples = new Float32Array(MAX_RIPPLES * 4);
const rippleList = [];

const boatLength = () => clamp(Math.min(W, H) * (mobile ? 0.27 : 0.23), 76, 340);

// put every boat at its place on the loop
function launch() {
  boats.forEach((b, i) => {
    const k = track(i), at = k.slot + lap;
    b.x = k.cx + Math.cos(at) * k.rx;
    b.y = k.cy + Math.sin(at) * k.ry;
    b.a = Math.atan2(-Math.sin(at) * k.rx, -Math.cos(at) * k.ry);
    b.trail = []; b.surges = []; b.veer = 0; b.kick = b.boost = b.px = b.py = 0;
  });
}

// the strip of water under the header links, kept clear of petals
const inHeader = (x, y) => Math.hypot((x - W / 2) / Math.min(280, W * 0.5), (y - 20) / 62);

function layout(first) {
  const wasTall = H > W;
  const sx = first ? 1 : innerWidth / W, sy = first ? 1 : seaHeight() / H;
  W = innerWidth; H = seaHeight(); mobile = W < 700;
  Object.assign(calm, { x: W / 2, y: H / 2, rx: W * (mobile ? 0.48 : 0.29), ry: H * (mobile ? 0.12 : 0.18) });
  Object.assign(moon, H > W ? { x: W * 0.5, y: H * 0.65, r: 46 } : { x: W * 0.66, y: H * 0.11, r: 58 });
  if (moonBtn) {
    moonBtn.style.left = `${moon.x}px`;
    moonBtn.style.top = `${moon.y}px`;
  }
  quality = pickQuality();
  renderer?.resize(W, H, quality, pickWater());
  blooms.forEach((f, i) => ([f.ax, f.ay] = BLOOM_SPOTS[H > W ? "tall" : "wide"][i]));
  if (first) {
    launch();
    for (const f of blooms) { f.x = f.ax * W; f.y = f.ay * H; }
    for (const p of petals) {
      do { p.x = rand(0, W); p.y = rand(0, H); } while (inCalm(p.x, p.y) < 1.1 || inHeader(p.x, p.y) < 1.1);
    }
  } else {
    for (const o of [...boats, ...petals, ...blooms, ...boats.flatMap((b) => b.trail)]) { o.x *= sx; o.y *= sy; }
    // turning a phone swaps one big ring for two small loops, so start the boats afresh
    if (wasTall !== H > W) {
      foam.length = bubbles.length = 0;
      launch();
      for (let i = 0; i < 200; i++) stepWorld(1 / 30, clock);
    }
  }
}
const inCalm = (x, y) => Math.hypot((x - calm.x) / calm.rx, (y - calm.y) / calm.ry);

// remember where each boat has been; the wake is drawn along this path
function record(b, speed, dt) {
  b.travel += speed * dt;
  const last = b.trail[b.trail.length - 1];
  if (!last || b.travel - last.s >= 14) {
    b.trail.push({ x: b.x, y: b.y, fx: Math.sin(b.a), fy: -Math.cos(b.a), s: b.travel });
  }
  const max = boatLength() * b.size * 2.1;
  while (b.trail.length && b.travel - b.trail[0].s > max) b.trail.shift();
}

const boatPoint = (b, along, across) => {
  const fx = Math.sin(b.a), fy = -Math.cos(b.a);
  return { x: b.x + fx * along - fy * across, y: b.y + fy * along + fx * across };
};
function addFoam(x, y, vx, vy, size, life, strength) {
  if (foam.length < 600) foam.push({ x, y, vx, vy, size, stretch: rand(1, 2.2), a: rand(0, TAU), age: 0, life, strength });
}
function addBubble(x, y, vx, vy, r, life) {
  if (bubbles.length < 700) bubbles.push({ x, y, vx, vy, r, age: 0, life });
}

// foam and bubbles slide off the hull and stay behind, filling the inside of the V
function shed(b, speed, dt) {
  const L = boatLength() * b.size;
  b.shed += dt * (13 + speed * 0.12);
  while (b.shed > 1) {
    b.shed--;
    const side = Math.random() < 0.5 ? -1 : 1;
    const stern = Math.random() < 0.45;
    const p = stern
      ? boatPoint(b, -L * rand(0.4, 0.52), side * L * rand(0, 0.08))
      : boatPoint(b, L * rand(-0.4, 0.22), side * L * rand(0.1, 0.15));
    const out = side * speed * rand(0.08, 0.26);
    const vx = Math.cos(b.a) * out, vy = Math.sin(b.a) * out;
    addFoam(p.x, p.y, vx, vy, L * rand(0.02, 0.045), rand(1.6, 3.2), rand(0.35, 0.7));
    addBubble(p.x + rand(-4, 4), p.y + rand(-4, 4), vx * 1.2, vy * 1.2, rand(1, 2.5), rand(1, 2.8));
  }
}

// tapping a boat: waves, foam and bubbles burst off the hull and it leans away a little
function surge(b, x, y) {
  // lean slightly away from the side that was touched
  const across = (x - b.x) * Math.cos(b.a) + (y - b.y) * Math.sin(b.a);
  const side = across > 0 ? -1 : 1;
  b.veer = side * 0.45;
  b.px += Math.cos(b.a) * side * 14; b.py += Math.sin(b.a) * side * 14;
  const L = boatLength() * b.size;
  b.kick = Math.min(0.9, b.kick + 0.5);
  b.surges.push({ age: 0 });
  if (b.surges.length > 3) b.surges.shift();
  for (let i = 0; i < 64; i++) {
    const t = rand(0, TAU), v = rand(18, 70);
    const p = boatPoint(b, Math.cos(t) * L * 0.44, Math.sin(t) * L * 0.13);
    const q = boatPoint(b, Math.cos(t) * L * 0.44 + Math.cos(t) * 10, Math.sin(t) * L * 0.13 + Math.sin(t) * 10);
    const ux = (q.x - p.x) / 10, uy = (q.y - p.y) / 10;
    if (i % 2) addFoam(p.x, p.y, ux * v * 0.7, uy * v * 0.7, L * rand(0.025, 0.055), rand(1, 2.2), rand(0.5, 0.9));
    addBubble(p.x, p.y, ux * v, uy * v, rand(1.1, 3.1), rand(0.8, 2.2));
  }
}

function stepParticles(list, dt) {
  const drag = Math.exp(-dt * 1.5);
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    p.age += dt;
    if (p.age > p.life) { list[i] = list[list.length - 1]; list.pop(); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= drag; p.vy *= drag;
  }
}

// Kelvin wake: layered feathered arms, transverse arcs and a lacy wash behind the hull
function drawWake(b) {
  const L = boatLength() * b.size;
  const max = L * 2.1;
  const gain = 1 + b.boost * 0.5;
  const stroke = (p, q, wp, wq, r, g, ap, aq) => {
    const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1;
    const nx = -dy / d, ny = dx / d;
    renderer.segment(p.x + nx * wp, p.y + ny * wp, p.x - nx * wp, p.y - ny * wp, q.x - nx * wq, q.y - ny * wq, q.x + nx * wq, q.y + ny * wq, r, g, ap * gain, aq * gain);
  };
  // a point beside the path: across = sideways, back = further astern
  const at = (t, across, back = 0) => ({ x: t.x - t.fy * across - t.fx * back, y: t.y + t.fx * across - t.fy * back });
  const behind = (t) => b.travel - t.s;
  const fade = (d) => Math.max(0, 1 - d / max) ** 2;
  const spreadAt = (d) => L * 0.07 + d * 0.36;
  const points = [...b.trail, { x: b.x, y: b.y, fx: Math.sin(b.a), fy: -Math.cos(b.a), s: b.travel }];

  for (let i = points.length - 1; i > 0; i--) {
    const near = points[i], far = points[i - 1];
    const d0 = behind(near), d1 = behind(far);
    for (const side of [-1, 1]) {
      const p = at(near, side * spreadAt(d0)), q = at(far, side * spreadAt(d1));
      stroke(p, q, 3 + d0 * 0.045, 3 + d1 * 0.045, 1, 0, 0.85 * fade(d0), 0.85 * fade(d1));
      stroke(p, q, 7 + d0 * 0.05, 7 + d1 * 0.05, 0.12, 1, 0.16 * fade(d0), 0.16 * fade(d1));
    }
    // froth churned up right at the hull and stern
    if (d0 < L * 1.2) {
      const k0 = Math.max(0, 1 - d0 / (L * 1.2)), k1 = Math.max(0, 1 - d1 / (L * 1.2));
      stroke(near, far, L * 0.11 + d0 * 0.09, L * 0.11 + d1 * 0.09, 1, 0, k0 * 0.8, k1 * 0.8);
    }
    // a thin sheet of lace across the V, and a second, narrower pair of waves inside it
    stroke(near, far, spreadAt(d0) * 0.85, spreadAt(d1) * 0.85, 1, 0.12, 0.3 * fade(d0), 0.3 * fade(d1));
    for (const side of [-1, 1]) {
      const p = at(near, side * spreadAt(d0) * 0.55), q = at(far, side * spreadAt(d1) * 0.55);
      stroke(p, q, 3 + d0 * 0.03, 3 + d1 * 0.03, 0.9, 0.6, 0.38 * fade(d0), 0.38 * fade(d1));
    }
    const step = Math.floor(near.s / 17);
    if (step !== Math.floor(far.s / 17) && d0 > L * 0.25) {
      const len = 9 + d0 * 0.12;
      for (const side of [-1, 1]) {
        const across = side * spreadAt(d0);
        stroke(at(near, across), at(near, across - side * len * 0.6, len), 3.4, 1.2, 1, 0.3, 0.75 * fade(d0), 0.1 * fade(d0));
      }
      if (step % 2 === 0 && d0 > L * 0.7) {
        const arc = (u) => at(near, u * spreadAt(d0) * 0.8, u * u * spreadAt(d0) * 0.4);
        for (let u = -1; u < 0.99; u += 0.25) stroke(arc(u), arc(u + 0.25), 4, 4, 0.7, 1, 0.24 * fade(d0), 0.24 * fade(d0));
      }
    }
  }

  // hull-shaped waves after the boat itself is tapped
  for (const s of b.surges) {
    for (const lag of [0, 0.22, 0.44]) {
      const age = s.age - lag;
      if (age <= 0) continue;
      const grow = L * 0.3 * (1 - Math.exp(-age * 2));
      const alpha = Math.min(1, age * 6) * Math.exp(-age * 2.1) * (1 - lag);
      const rim = (i) => boatPoint(b, Math.cos((i / 30) * TAU) * (L * 0.46 + grow), Math.sin((i / 30) * TAU) * (L * 0.13 + grow));
      for (let i = 0; i < 30; i++) stroke(rim(i), rim(i + 1), 5, 5, 1, 0.6, 0.9 * alpha, 0.9 * alpha);
    }
  }
}

// boats that wander close to each other drift gently apart
function keepApart(b, dt) {
  const room = boatLength() * 0.75;
  for (const o of boats) {
    const dx = b.x - o.x, dy = b.y - o.y, d = Math.hypot(dx, dy);
    if (o === b || d > room || d < 1) continue;
    const push = (1 - d / room) * 90 * dt;
    b.px += (dx / d) * push; b.py += (dy / d) * push;
  }
}

function stepWorld(dt, t) {
  const cruise = mobile ? 20 : 34;
  const first = track(0);
  lap += dt * (cruise / ((first.rx + first.ry) / 2));
  for (const [i, b] of boats.entries()) {
    const k = track(i);
    // steer toward a point a little further round the loop from wherever the boat is now
    const here = Math.atan2((b.y - k.cy) / k.ry, (b.x - k.cx) / k.rx);
    const ahead = here + 0.3;
    // a touch adds a small, fading lean to the course
    const want = Math.atan2(k.cx + Math.cos(ahead) * k.rx - b.x, -(k.cy + Math.sin(ahead) * k.ry - b.y)) + b.veer;
    b.veer *= Math.exp(-dt / 1.1);
    const diff = Math.atan2(Math.sin(want - b.a), Math.cos(want - b.a));
    b.a += clamp(diff * dt * 3, -0.8 * dt, 0.8 * dt);
    keepApart(b, dt);
    // ease off or catch up so the boats stay evenly spaced after a tap
    const lag = Math.atan2(Math.sin(k.slot + lap - here), Math.cos(k.slot + lap - here));
    const speed = cruise * (b.held ? 0.15 : 1 + clamp(lag * 0.5, -0.3, 0.45)) * (1 + b.boost * 1.8);
    b.x += (Math.sin(b.a) * speed + b.px) * dt;
    b.y += (-Math.cos(b.a) * speed + b.py) * dt;
    const decay = Math.exp(-dt / 0.9);
    b.kick *= decay; b.px *= decay; b.py *= decay;
    b.boost += (b.kick - b.boost) * Math.min(1, dt * 5);   // eases in and out
    const m = boatLength() * 0.3;
    b.x = clamp(b.x, m, W - m);
    b.y = clamp(b.y, m, H - m);
    record(b, speed, dt);
    shed(b, speed, dt);
    for (const s of b.surges) s.age += dt;
    b.surges = b.surges.filter((s) => s.age < 2.6);
  }

  stepParticles(foam, dt);
  stepParticles(bubbles, dt);

  const reach = boatLength() * 0.55;
  for (const p of [...petals, ...blooms]) {
    const anchored = p.ax !== undefined;
    const cx = 7 + Math.sin(p.y / 140 + t * 0.2) * 7, cy = 4 + Math.cos(p.x / 170 + t * 0.17) * 6;
    p.vx += (cx - p.vx) * dt * 0.7;
    p.vy += (cy - p.vy) * dt * 0.7;
    if (anchored) { p.vx += (p.ax * W - p.x) * dt * 0.12; p.vy += (p.ay * H - p.y) * dt * 0.12; }
    for (const b of boats) {
      const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy);
      if (d < reach && d > 1) { p.vx += (dx / d) * (reach - d) * dt * 3; p.vy += (dy / d) * (reach - d) * dt * 3; }
    }
    if (inHeader(p.x, p.y) < 1) { p.vx += Math.sign(p.x - W / 2) * 24 * dt; p.vy += 60 * dt; }
    if (inCalm(p.x, p.y) < 1) { p.vx += ((p.x - calm.x) / calm.rx) * 30 * dt; p.vy += Math.sign(p.y - calm.y) * 45 * dt; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.bob *= Math.exp(-dt * 1.3);
    p.a += (anchored ? 0.05 : p.spin) * dt;
    if (!anchored) {
      if (p.x < -30) p.x = W + 20; if (p.x > W + 30) p.x = -20;
      if (p.y < -30) p.y = H + 20; if (p.y > H + 30) {
        p.y = -20;
        // come back in beside the header; on a phone it spans the top, so from the left edge
        if (inHeader(p.x, 0) < 1.1) { if (mobile) { p.x = -20; p.y = rand(100, H * 0.4); } else p.x = Math.random() < 0.5 ? rand(0, W / 2 - 310) : rand(W / 2 + 310, W); }
      }
    }
  }
}

// how far a tap ripple has spread: it eases to a stop close to the finger
const rippleFront = (age) => 62 * (1 - Math.exp(-age * 1.9));

// ripples keep running even with reduced motion, so taps still respond
function stepEffects(dt) {
  for (let i = rippleList.length - 1; i >= 0; i--) {
    const r = rippleList[i];
    r.age += dt;
    // the expanding crest nudges boats and petals as it passes them
    if (!reduced) {
      const reach = rippleFront(r.age) * 2.1;
      for (const o of [...boats, ...petals, ...blooms]) {
        const dx = o.x - r.x, dy = o.y - r.y;
        const d = Math.max(0, Math.hypot(dx, dy) - (o.trail ? boatLength() * 0.2 : 0));
        if (r.hit.has(o) || d > reach) continue;
        r.hit.add(o);
        const far = Math.hypot(dx, dy) || 1;
        const k = 1 - d / 131, ux = dx / far, uy = dy / far;
        if (o.trail) {
          o.kick = Math.min(1.7, o.kick + 0.15 + k * 0.55);
          o.px += ux * 14 * k; o.py += uy * 14 * k;
        } else {
          o.vx += ux * 55 * k; o.vy += uy * 55 * k;
          o.bob = Math.min(1, o.bob + 0.4 + k);
        }
      }
    }
    if (r.age > 2.2) rippleList.splice(i, 1);
  }
  ripples.fill(0);
  rippleList.forEach((r, i) => ripples.set([r.x, r.y, r.age, r.strength], i * 4));

  for (let i = burst.length - 1; i >= 0; i--) {
    const p = burst[i];
    p.age += dt;
    if (p.age > p.life) { burst.splice(i, 1); continue; }
    if (!reduced) {
      // shoot outward, then slow down and drift with the current
      const drag = Math.exp(-dt * 1.5);
      p.vx = p.vx * drag; p.vy = p.vy * drag; p.spin *= Math.exp(-dt * 0.6);
      p.x += (p.vx + 7 + Math.sin(p.age * 1.3 + p.phase) * 5) * dt;
      p.y += (p.vy + 4 + Math.cos(p.age * 1.1 + p.phase) * 4) * dt;
      p.a += p.spin * dt;
    }
  }
  for (const f of blooms) {
    f.wobble *= Math.exp(-dt * 3);
    f.regrow = Math.min(1, f.regrow + dt / 3);
  }
}

const BURST_TAPS = 4;
function tap(x, y) {
  const ripple = { x, y, age: 0, strength: 1, hit: new Set() };
  if (rippleList.length >= MAX_RIPPLES) rippleList.shift();
  rippleList.push(ripple);

  const now = performance.now();
  const bloom = blooms.find((f) => f.regrow > 0.6 && Math.hypot(x - f.x, y - f.y) < Math.max(30, bloomSize() * 0.75));
  if (bloom) {
    ripple.hit.add(bloom);   // hold still, so it can be tapped again
    bloom.taps = now - bloom.last > 2000 ? 1 : bloom.taps + 1;
    bloom.last = now;
    bloom.wobble = 1;
    if (bloom.taps >= BURST_TAPS) { bloom.taps = 0; bloomBurst(bloom); }
    return true;
  }

  const boat = boats.find((b) => {
    const L = boatLength() * b.size, dx = x - b.x, dy = y - b.y;
    const along = dx * Math.sin(b.a) - dy * Math.cos(b.a), across = dx * Math.cos(b.a) + dy * Math.sin(b.a);
    return Math.hypot(along / (L * 0.5 + 6), across / (L * 0.15 + 10)) < 1;
  });
  if (boat && !reduced) { ripple.hit.add(boat); surge(boat, x, y); }
  return Boolean(boat);
}

// the bloom comes apart into little blossoms and petals, then slowly grows back
function bloomBurst(f) {
  f.regrow = -1;
  const n = reduced ? 22 : mobile ? 44 : 64;
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), v = rand(40, 330) * (mobile ? 0.7 : 1), still = reduced ? v / 1.5 : 0;
    burst.push({
      x: f.x + Math.cos(a) * still, y: f.y + Math.sin(a) * still,
      vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      a: rand(0, TAU), spin: rand(-2.5, 2.5), phase: rand(0, TAU),
      flower: i % 4 === 0, img: i % 4 === 0 ? (i / 4) % 3 : i % 5, s: rand(0.7, 1.15), age: 0, life: rand(4.5, 8),
    });
  }
}

// ---------- day / night ----------
let dayTarget = 0;
try { dayTarget = localStorage.getItem("sea") === "day" ? 1 : 0; } catch {}
let day = dayTarget;
function applyDay() {
  moonBtn?.setAttribute("aria-pressed", String(dayTarget === 1));
  document.documentElement.classList.toggle("day", dayTarget === 1);
  document.querySelector('meta[name="theme-color"]').content = dayTarget ? "#0F5A6B" : "#07102B";
}
function toggleDay() {
  dayTarget = dayTarget ? 0 : 1;
  applyDay();
  try { localStorage.setItem("sea", dayTarget ? "day" : "night"); } catch {}
  wakeLoop();
}

// ---------- drawing ----------
const bloomSize = () => clamp(boatLength() * 0.29, 36, 96);
let art = null;

const WATER_TINT = [0.05, 0.22, 0.34], SHADOW = [0.005, 0.02, 0.06], GLOW = [0.95, 0.6, 0.72];

function draw(t) {
  renderer.beginWake();
  for (const b of boats) drawWake(b);
  for (const p of foam) {
    const k = p.age / p.life, size = p.size * (1 + k * 1.6);
    renderer.quad(p.x, p.y, size * p.stretch, size, p.a, 1, 0.15, 0, p.strength * Math.min(1, p.age * 5) * (1 - k));
  }
  renderer.endWake();
  renderer.water({ time: t, day, moon, calm, ripples });

  for (const p of bubbles) {
    const k = p.age / p.life, size = p.r * (0.7 + 0.5 * k);
    renderer.quad(p.x, p.y, size, size, 0, 0.92, 0.996, 0.96, 0.75 * Math.min(1, p.age * 6) * (1 - k * k));
  }
  renderer.bubbles();

  const night = 1 - day;
  const tinted = (alpha) => ({ light: 1 - 0.06 * night, color: WATER_TINT, mix: 0.14 * night, alpha });
  const shadow = (alpha) => ({ color: SHADOW, mix: 1, alpha: alpha * (1 - 0.25 * day) });
  const glow = (alpha) => ({ color: GLOW, mix: 1, alpha: alpha * night });
  const petalPx = bloomSize() * 0.4;

  for (const p of petals) {
    const wave = reduced ? 0 : Math.sin(t * 1.4 + p.phase);
    const size = petalPx * p.s * (1 + wave * 0.05 + p.bob * Math.sin(t * 9 + p.phase) * 0.22);
    renderer.sprite(art.petals[p.img], p.x + 2, p.y + 4, size, p.a, shadow(0.28));
    renderer.sprite(art.petals[p.img], p.x, p.y, size, p.a, tinted(0.8 + 0.16 * day));
  }
  for (const f of blooms) {
    const open = clamp(f.regrow, 0, 1) ** 0.6;
    if (open <= 0) continue;
    const pulse = reduced ? 0 : Math.sin(t * 1.1 + f.img) * 0.03 + f.bob * Math.sin(t * 9) * 0.14;
    const size = bloomSize() * (1 + pulse + f.wobble * 0.18) * open;
    const angle = f.a + Math.sin(f.wobble * 12) * 0.2;
    renderer.sprite(art.bloomShade[f.img], f.x + 3, f.y + 6, size, angle, shadow(0.45));
    renderer.sprite(art.bloomShade[f.img], f.x, f.y, size * 1.25, angle, glow(0.22));
    renderer.sprite(art.blooms[f.img], f.x, f.y, size, angle, tinted(0.82 + 0.15 * day));
  }
  // burst pieces lie on the water, so boats pass over them
  for (const p of burst) {
    const a = Math.min(1, p.age * 6, (p.life - p.age) / 2);
    const size = petalPx * p.s * (p.flower ? 1.25 : 0.95) * Math.min(1, 0.35 + p.age * 2);
    const img = p.flower ? art.blooms[p.img] : art.petals[p.img];
    renderer.sprite(img, p.x + 2, p.y + 3, size, p.a, shadow(0.25 * a));
    renderer.sprite(img, p.x, p.y, size, p.a, tinted((0.84 + 0.12 * day) * a));
  }
  for (const b of boats) {
    const phase = +b.id * 1.9;
    const bob = reduced ? 0 : Math.sin(t * 1.25 + phase);
    const roll = reduced ? 0 : Math.sin(t * 0.9 + phase) * 0.028;
    const len = boatLength() * b.size * (1 + bob * 0.018);
    renderer.sprite(art.boatShade[b.id], b.x + 5 + bob, b.y + 9 + bob * 2, len, b.a + roll, shadow(0.6));
    renderer.sprite(art.boats[b.id], b.x, b.y + bob * 1.5, len, b.a + roll, tinted(1));
  }
  renderer.sprites();
}

// label sizes are measured once and after a resize, not on every frame
const pillSizes = new Map();
function placePills() {
  const L = boatLength();
  for (const b of boats) {
    if (!b.label) continue;
    const el = pills[b.label];
    let size = pillSizes.get(el);
    if (!size?.[0]) pillSizes.set(el, (size = [el.offsetWidth, el.offsetHeight]));
    const [w, h] = size;
    // on wide screens the label sits on the outer side of its boat, away from the title
    const outer = clamp((b.x - W / 2) / 90, -1, 1);
    const left = b.x - w / 2 + (mobile ? 0 : outer * (w / 2 + L * 0.22));
    const top = mobile ? b.y + L * 0.2 : b.y + (H < 500 ? 2 : L * 0.1);
    if (art) el.style.visibility = "visible";
    el.style.transform = `translate(${clamp(left, 8, W - w - 8)}px, ${clamp(top, 56, H - h - 8)}px)`;
  }
}

// ---------- loop ----------
let last = 0, clock = 12, frame = 0, slow = 0, samples = 0;
function loop(now) {
  frame = 0;
  // on very fast screens every other frame is plenty, and saves battery
  if (last && now - last < 9.5) { frame = requestAnimationFrame(loop); return; }
  const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
  last = now;
  if (!reduced) { clock += dt; stepWorld(dt, clock); }
  stepEffects(dt);
  day += clamp(dayTarget - day, -dt * 1.4, dt * 1.4);
  if (art) draw(clock);
  placePills();

  // lower the render resolution gently, up to three times, if the device cannot keep up
  if (!reduced && art && ease > 0.55) {
    samples++; slow += dt > 0.019;   // count slow frames, so one hiccup changes nothing
    if (samples === 60) {
      if (slow > samples * 0.6) { ease *= 0.82; quality = pickQuality(); renderer.resize(W, H, quality, pickWater()); }
      samples = slow = 0;
    }
  }

  // with reduced motion, draw only while something is responding to the user
  if (!reduced || rippleList.length || burst.length || day !== dayTarget) frame = requestAnimationFrame(loop);
  else last = 0;
}
let ready = false;   // set once the shaders are usable
function wakeLoop() { if (!frame && ready) frame = requestAnimationFrame(loop); }

// ---------- input ----------
// behind a page the canvas gets no clicks of its own, so listen to the whole window
(backdrop ? window : canvas).addEventListener("pointerdown", (e) => {
  if (e.button > 0 || e.target.closest("a")) return;
  const touched = tap(e.clientX, e.clientY);
  if (!backdrop && !touched && Math.hypot((e.clientX - moon.x) / 1.3, e.clientY - moon.y) < moon.r * 0.8) toggleDay();
  wakeLoop();
});
// quick taps on the water must not highlight the page's text; the text itself stays selectable
if (backdrop) addEventListener("mousedown", (e) => { if (!e.target.closest("h2, h3, p, li, a")) e.preventDefault(); });
moonBtn?.addEventListener("click", (e) => { toggleDay(); tap(moon.x, moon.y); e.currentTarget.blur(); });
for (const b of boats.filter((b) => b.label)) {
  const el = pills[b.label];
  el.addEventListener("pointerenter", () => (b.held = true));
  el.addEventListener("pointerleave", () => (b.held = false));
}
function refit() {
  if (innerWidth === W && seaHeight() === H) return;
  pillSizes.clear(); layout(false); wakeLoop();
}
addEventListener("resize", refit);
// also catches the sea changing size without the window doing so, which would stretch the picture
new ResizeObserver(refit).observe(canvas);
document.fonts?.ready.then(() => pillSizes.clear());
addEventListener("pageshow", () => { for (const b of boats) b.held = false; refit(); wakeLoop(); });
reducedQuery.addEventListener("change", () => { reduced = reducedQuery.matches; wakeLoop(); });
canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
canvas.addEventListener("webglcontextrestored", () => location.reload());

// ---------- start ----------
layout(true);
applyDay();
// sail for a while before the first frame so wakes are already trailing
for (let i = 0; i < 140; i++) stepWorld(1 / 13, (clock += 1 / 13));
placePills();

if (moonBtn) moonBtn.hidden = !renderer;   // nothing to switch without the sea
if (renderer) {
  const picture = new Image();
  picture.src = mobile ? "/ocean/atlas-small.webp" : "/ocean/atlas.webp";
  const decoded = picture.decode();
  // the page shows its plain background until the first full picture of the sea is drawn
  renderer.ready.then(async () => {
    await decoded;
    ready = true;
    renderer.atlas(picture);
    const named = (kind, n, end = "") => Array.from({ length: n }, (_, i) => pictures[`${kind}-${i + 1}${end}`]);
    const byId = (end = "") => Object.fromEntries(FLEET.map(({ id }) => [id, pictures[`boat-${id}${end}`]]));
    art = { boats: byId(), boatShade: byId("-shade"), blooms: named("bloom", 3), bloomShade: named("bloom", 3, "-shade"), petals: named("petal", 5) };
    wakeLoop();
    requestAnimationFrame(() => canvas.classList.add("ready"));
  }).catch((err) => {
    console.error(err);
    if (moonBtn && !ready) moonBtn.hidden = true;
  });
}

if (import.meta.env.DEV) window.sea = { boats, blooms, petals, burst, rippleList };
