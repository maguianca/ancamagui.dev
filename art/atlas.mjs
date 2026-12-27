// Packs every picture on the homepage, plus blurred silhouettes for shadows and glows,
// into one image, so the browser has a single file to load and nothing to blur itself.
// Run after changing anything in public/ocean:  node art/atlas.mjs
import sharp from "sharp";
import { writeFileSync } from "node:fs";

const WIDTH = 2048, HEIGHT = 1024, GAP = 32;
const boats = [1, 2, 3, 4, 5, 6].map((i) => `boat-${i}`), blooms = [1, 2, 3].map((i) => `bloom-${i}`), petals = [1, 2, 3, 4, 5].map((i) => `petal-${i}`);

async function shade(name) {
  const meta = await sharp(`public/ocean/${name}.webp`).metadata();
  const h = 72, w = Math.max(12, Math.round((h * meta.width) / meta.height)), pad = 10;
  const { data, info } = await sharp(`public/ocean/${name}.webp`).ensureAlpha().resize(w, h, { fit: "fill" })
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .raw().toBuffer({ resolveWithObject: true });
  let alpha = Float32Array.from({ length: info.width * info.height }, (_, i) => data[i * 4 + 3]);
  for (const step of [1, info.width, 1, info.width, 1, info.width]) {
    alpha = alpha.map((_, i) => { let sum = 0; for (let k = -3; k <= 3; k++) sum += alpha[i + k * step] ?? 0; return sum / 7; });
  }
  const px = Buffer.alloc(alpha.length * 4, 255);
  alpha.forEach((a, i) => (px[i * 4 + 3] = Math.round(a)));
  const input = await sharp(px, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
  return { name: `${name}-shade`, input, w: info.width, h: info.height, grow: info.height / h };
}

const pictures = await Promise.all([
  ...[...boats, ...blooms, ...petals].map(async (name) => {
    const { width: w, height: h } = await sharp(`public/ocean/${name}.webp`).metadata();
    return { name, input: `public/ocean/${name}.webp`, w, h, grow: 1 };
  }),
  ...[...boats, ...blooms].map(shade),
]);

const map = {}, layers = [];
let x = GAP, y = GAP, row = 0;
for (const { name, input, w, h, grow } of pictures.sort((a, b) => b.h - a.h || a.name.localeCompare(b.name))) {
  if (x + w + GAP > WIDTH) { x = GAP; y += row + GAP; row = 0; }
  if (y + h + GAP > HEIGHT) throw new Error("the pictures no longer fit");
  layers.push({ input, left: x, top: y });
  map[name] = { u0: x / WIDTH, v0: y / HEIGHT, u1: (x + w) / WIDTH, v1: (y + h) / HEIGHT, aspect: w / h, grow };
  x += w + GAP; row = Math.max(row, h);
}
const out = await sharp({ create: { width: WIDTH, height: HEIGHT, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite(layers).webp({ quality: 88, alphaQuality: 92 }).toFile("public/ocean/atlas.webp");
// phones show everything small, so they get a half-size copy with the same layout
const small = await sharp("public/ocean/atlas.webp").resize(WIDTH / 2, HEIGHT / 2).webp({ quality: 88, alphaQuality: 92 }).toFile("public/ocean/atlas-small.webp");
writeFileSync("src/atlas.json", JSON.stringify(map, null, 1) + "\n");
console.log(`atlas.webp: ${Math.round(out.size / 1024)} KB, small ${Math.round(small.size / 1024)} KB, ${pictures.length} pictures`);
