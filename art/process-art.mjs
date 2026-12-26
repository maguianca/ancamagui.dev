// Cuts art/raw/<name>.png off its white background and writes public/ocean/<name>.webp.
import { readdir, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { cutout } from "./cutout.mjs";

const raw = fileURLToPath(new URL("./raw/", import.meta.url));
const out = fileURLToPath(new URL("../public/ocean/", import.meta.url));
await mkdir(out, { recursive: true });

const boxes = { boat: { height: 640 }, bloom: { width: 240, height: 240 }, petal: { width: 110, height: 110 } };
for (const file of (await readdir(raw)).filter((f) => f.endsWith(".png")).sort()) {
  const name = file.slice(0, -4);
  const kind = name.split("-")[0];
  const info = await cutout(raw + file, `${out}${name}.webp`, boxes[kind], kind === "boat" ? "white" : "shadow", name === "bloom-3" ? 14 : 30, 18, name === "boat-4" ? [0, 0, 0.345, 1] : undefined);
  console.log(`${name.padEnd(9)} ${info.width}x${info.height} ${(info.size / 1024).toFixed(0)} KB`);
}
