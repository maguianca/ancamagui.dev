// Cuts a subject out of a near-white studio background and writes a trimmed .webp.
// The background colour is measured from the four corners, so off-white and
// blue-grey backdrops work too.
//   mode "shadow" also removes a soft drop shadow (for strongly coloured subjects);
//   limit is the most colour (chroma) a pixel may have and still count as background there.
import sharp from "sharp";

export async function cutout(input, output, box, mode, limit = 30, tolerance = 18, erase) {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const N = W * H;

  const corner = (cx, cy) => [0, 1, 2].map((c) => {
    let sum = 0;
    for (let y = cy; y < cy + 24; y++) for (let x = cx; x < cx + 24; x++) sum += data[(y * W + x) * 4 + c];
    return sum / 576;
  });
  const [tl, tr, bl, br] = [corner(0, 0), corner(W - 24, 0), corner(0, H - 24), corner(W - 24, H - 24)];
  const model = (i, c) => {
    const u = (i % W) / W, v = Math.floor(i / W) / H;
    return (tl[c] * (1 - u) + tr[c] * u) * (1 - v) + (bl[c] * (1 - u) + br[c] * u) * v;
  };
  const diff = (i) => Math.max(...[0, 1, 2].map((c) => Math.abs(data[i * 4 + c] - model(i, c))));
  const lo = (i) => Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  const chroma = (i) => Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) - lo(i);
  const looksLikeBg = mode === "shadow" ? (i) => chroma(i) < limit && lo(i) > 180 : (i) => diff(i) < tolerance;

  // 1. flood fill the background from the frame edges
  const bg = new Uint8Array(N);
  const stack = [];
  const visit = (i) => { if (!bg[i] && looksLikeBg(i)) { bg[i] = 1; stack.push(i); } };
  const spread = (i) => {
    const x = i % W;
    if (x > 0) visit(i - 1);
    if (x < W - 1) visit(i + 1);
    if (i >= W) visit(i - W);
    if (i < N - W) visit(i + W);
  };
  for (let x = 0; x < W; x++) { visit(x); visit(N - 1 - x); }
  for (let y = 0; y < H; y++) { visit(y * W); visit(y * W + W - 1); }
  while (stack.length) spread(stack.pop());

  // 2. gaps enclosed by rigging: only patches that match the backdrop almost exactly,
  //    so white paintwork on the boat stays put
  if (mode !== "shadow") {
    const seen = new Uint8Array(bg);
    for (let s = 0; s < N; s++) {
      if (seen[s] || diff(s) >= 9) continue;
      const patch = [s];
      let total = 0;
      seen[s] = 1;
      for (let k = 0; k < patch.length; k++) {
        const i = patch[k], x = i % W;
        total += diff(i);
        for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
          if (j >= 0 && j < N && !seen[j] && diff(j) < 9) { seen[j] = 1; patch.push(j); }
        }
      }
      if (total / patch.length < 3.5) for (const i of patch) bg[i] = 1;
    }
  }

  // erase = [x0, y0, x1, y1] as fractions: a hand-picked patch of backdrop to clear
  if (erase) {
    for (let y = Math.floor(erase[1] * H); y < erase[3] * H; y++) {
      for (let x = Math.floor(erase[0] * W); x < erase[2] * W; x++) bg[y * W + x] = 1;
    }
  }

  // keep only the largest solid piece, dropping stray scraps of backdrop
  const label = new Int32Array(N);
  let best = 0, bestSize = 0, id = 0;
  for (let s = 0; s < N; s++) {
    if (bg[s] || label[s]) continue;
    const piece = [s];
    label[s] = ++id;
    for (let k = 0; k < piece.length; k++) {
      const i = piece[k], x = i % W;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
        if (j >= 0 && j < N && !bg[j] && !label[j]) { label[j] = id; piece.push(j); }
      }
    }
    if (piece.length > bestSize) { bestSize = piece.length; best = id; }
  }
  for (let i = 0; i < N; i++) if (label[i] !== best) bg[i] = 1;

  // 3. alpha, with a 2px soft edge and the backdrop fringe removed
  const out = Buffer.from(data);
  for (let i = 0; i < N; i++) {
    if (bg[i]) { out[i * 4 + 3] = 0; continue; }
    const x = i % W;
    let edge = false;
    for (let d = 1; d <= 2 && !edge; d++) {
      edge = (x >= d && bg[i - d]) || (x < W - d && bg[i + d]) || (i >= d * W && bg[i - d * W]) || (i < N - d * W && bg[i + d * W]);
    }
    if (!edge) continue;
    const strength = mode === "shadow" ? (chroma(i) - limit * 0.6) / limit : diff(i) / 60;
    const a = Math.max(0.12, Math.min(1, strength));
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.max(0, Math.min(255, Math.round((data[i * 4 + c] - model(i, c) * (1 - a)) / a)));
    out[i * 4 + 3] = Math.round(a * 255);
  }

  const trimmed = await sharp(out, { raw: { width: W, height: H, channels: 4 } }).trim({ threshold: 8 }).png().toBuffer();
  return sharp(trimmed)
    .resize({ ...box, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 84, alphaQuality: 90, effort: 6 })
    .toFile(output);
}
