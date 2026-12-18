import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const OUT_DIR = path.join(ROOT, "portfolio", "renders");
fs.mkdirSync(OUT_DIR, { recursive: true });

// ---------------- PNG Decoder & Encoder ----------------
function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePng(filePath) {
  const buf = fs.readFileSync(filePath);
  let offset = 8; // skip PNG signature
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  const idatChunks = [];

  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString("ascii", offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === "IDAT") {
      idatChunks.push(data);
    } else if (type === "IEND") {
      break;
    }
  }

  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(`Unsupported PNG format (${colorType}, ${bitDepth}bit) in ${filePath}`);
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const unfilt = Buffer.alloc(height * stride);

  for (let y = 0; y < height; y++) {
    const filterType = raw[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[rowIn + x];
      const a = x >= bpp ? unfilt[rowOut + x - bpp] : 0;
      const b = y > 0 ? unfilt[rowOut - stride + x] : 0;
      const c = y > 0 && x >= bpp ? unfilt[rowOut - stride + x - bpp] : 0;
      let recon = val;
      if (filterType === 1) recon = (val + a) & 0xff;
      else if (filterType === 2) recon = (val + b) & 0xff;
      else if (filterType === 3) recon = (val + ((a + b) >> 1)) & 0xff;
      else if (filterType === 4) recon = (val + paethPredictor(a, b, c)) & 0xff;
      unfilt[rowOut + x] = recon;
    }
  }

  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    if (colorType === 6) {
      rgba[i * 4] = unfilt[i * 4];
      rgba[i * 4 + 1] = unfilt[i * 4 + 1];
      rgba[i * 4 + 2] = unfilt[i * 4 + 2];
      rgba[i * 4 + 3] = unfilt[i * 4 + 3];
    } else {
      rgba[i * 4] = unfilt[i * 3];
      rgba[i * 4 + 1] = unfilt[i * 3 + 1];
      rgba[i * 4 + 2] = unfilt[i * 3 + 2];
      rgba[i * 4 + 3] = 255;
    }
  }

  return { width, height, data: rgba };
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------- 3D Math & Bedrock Geometry Loader ----------------
function rotX(p, deg) {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c];
}
function rotY(p, deg) {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c];
}
function rotZ(p, deg) {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]];
}

function rotateAroundPivot(point, pivot, rotDeg) {
  let p = [point[0] - pivot[0], point[1] - pivot[1], point[2] - pivot[2]];
  p = rotX(p, rotDeg[0]);
  p = rotY(p, rotDeg[1]);
  p = rotZ(p, rotDeg[2]);
  return [p[0] + pivot[0], p[1] + pivot[1], p[2] + pivot[2]];
}

function buildCubeQuads(cube, boneTransforms) {
  const [ox, oy, oz] = cube.origin;
  const [w, h, d] = cube.size;
  const [u, v] = cube.uv;

  // Bedrock geometry faces (front faces -Z in model space)
  const rawVerts = [
    [ox, oy, oz],             // 0: bottom-right-front (-X, -Y, -Z)
    [ox + w, oy, oz],         // 1: bottom-left-front  (+X, -Y, -Z)
    [ox + w, oy + h, oz],     // 2: top-left-front     (+X, +Y, -Z)
    [ox, oy + h, oz],         // 3: top-right-front    (-X, +Y, -Z)
    [ox, oy, oz + d],         // 4: bottom-right-back  (-X, -Y, +Z)
    [ox + w, oy, oz + d],     // 5: bottom-left-back   (+X, -Y, +Z)
    [ox + w, oy + h, oz + d], // 6: top-left-back      (+X, +Y, +Z)
    [ox, oy + h, oz + d],     // 7: top-right-back     (-X, +Y, +Z)
  ];

  const verts = rawVerts.map((pt) => {
    let cur = pt;
    for (const tr of boneTransforms) {
      cur = rotateAroundPivot(cur, tr.pivot, tr.rotation);
    }
    return cur;
  });

  // UV rects [u0, v0, u1, v1]
  const faces = [
    { idx: [3, 2, 1, 0], uv: [u + d, v + d, u + d + w, v + d + h], shade: 1.0 },                 // Front (-Z)
    { idx: [6, 7, 4, 5], uv: [u + d + w + d, v + d, u + 2 * (d + w), v + d + h], shade: 0.7 },   // Back (+Z)
    { idx: [7, 3, 0, 4], uv: [u, v + d, u + d, v + d + h], shade: 0.84 },                        // Right (-X)
    { idx: [2, 6, 5, 1], uv: [u + d + w, v + d, u + d + w + d, v + d + h], shade: 0.84 },        // Left (+X)
    { idx: [7, 6, 2, 3], uv: [u + d, v, u + d + w, v + d], shade: 1.1 },                         // Top (+Y)
    { idx: [0, 1, 5, 4], uv: [u + d + w, v, u + d + w + w, v + d], shade: 0.65 },                // Bottom (-Y)
  ];

  return faces.map((f) => ({
    verts: f.idx.map((i) => verts[i]),
    uvRect: f.uv,
    shade: f.shade,
  }));
}

function loadGeoQuads(geoPath) {
  const json = JSON.parse(fs.readFileSync(geoPath, "utf8"));
  const geo = json["minecraft:geometry"][0];
  const texW = geo.description.texture_width;
  const texH = geo.description.texture_height;

  const boneByName = new Map();
  for (const b of geo.bones) {
    boneByName.set(b.name, b);
  }

  function getChain(bone) {
    const chain = [];
    let cur = bone;
    while (cur) {
      if (cur.rotation && (cur.rotation[0] || cur.rotation[1] || cur.rotation[2])) {
        chain.push({ pivot: cur.pivot ?? [0, 0, 0], rotation: cur.rotation });
      }
      cur = cur.parent ? boneByName.get(cur.parent) : undefined;
    }
    return chain;
  }

  const quads = [];
  for (const bone of geo.bones) {
    const chain = getChain(bone);
    for (const cube of bone.cubes ?? []) {
      quads.push(...buildCubeQuads(cube, chain));
    }
  }
  return { quads, texW, texH };
}

function renderQuadsToPng(quads, texW, texH, texture, outW, outH, yawDeg = -34, pitchDeg = 20) {
  // Project all vertices to camera space (camera looks toward +Z after rotating model)
  const project = (p) => {
    // Flip X for right-handed screen orientation while viewing front (-Z)
    let v = [p[0], p[1], p[2]];
    v = rotY(v, yawDeg);
    v = rotX(v, pitchDeg);
    return v;
  };

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const transformedQuads = quads.map((q) => {
    const pv = q.verts.map(project);
    for (const p of pv) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
    }
    return { pv, uvRect: q.uvRect, shade: q.shade };
  });

  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const pad = 0.84;
  const scale = Math.min((outW * pad) / spanX, (outH * pad) / spanY);
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;

  const rgba = Buffer.alloc(outW * outH * 4);
  const zbuf = new Float32Array(outW * outH);
  zbuf.fill(-Infinity);

  const toScreen = (p) => [
    outW * 0.5 + (p[0] - cx) * scale,
    outH * 0.5 - (p[1] - cy) * scale,
    -p[2], // front (-Z) has larger zbuf depth
  ];

  const sampleTex = (u, v) => {
    const tx = Math.max(0, Math.min(texture.width - 1, Math.floor((u / texW) * texture.width)));
    const ty = Math.max(0, Math.min(texture.height - 1, Math.floor((v / texH) * texture.height)));
    const i = (ty * texture.width + tx) * 4;
    return [
      texture.data[i],
      texture.data[i + 1],
      texture.data[i + 2],
      texture.data[i + 3],
    ];
  };

  function rasterTri(p0, p1, p2, uv0, uv1, uv2, shade) {
    const minPx = Math.max(0, Math.floor(Math.min(p0[0], p1[0], p2[0])));
    const maxPx = Math.min(outW - 1, Math.ceil(Math.max(p0[0], p1[0], p2[0])));
    const minPy = Math.max(0, Math.floor(Math.min(p0[1], p1[1], p2[1])));
    const maxPy = Math.min(outH - 1, Math.ceil(Math.max(p0[1], p1[1], p2[1])));

    const area = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (p1[1] - p0[1]);
    if (Math.abs(area) < 1e-4) return;

    for (let y = minPy; y <= maxPy; y++) {
      for (let x = minPx; x <= maxPx; x++) {
        const sx = x + 0.5;
        const sy = y + 0.5;
        const w0 = ((p1[0] - sx) * (p2[1] - sy) - (p2[0] - sx) * (p1[1] - sy)) / area;
        const w1 = ((p2[0] - sx) * (p0[1] - sy) - (p0[0] - sx) * (p2[1] - sy)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;

        const z = w0 * p0[2] + w1 * p1[2] + w2 * p2[2];
        const idx = y * outW + x;
        if (z <= zbuf[idx]) continue;

        const u = w0 * uv0[0] + w1 * uv1[0] + w2 * uv2[0];
        const v = w0 * uv0[1] + w1 * uv1[1] + w2 * uv2[1];
        const [r, g, b, a] = sampleTex(u, v);
        if (a < 10) continue;

        zbuf[idx] = z;
        const pIdx = idx * 4;
        rgba[pIdx] = Math.min(255, Math.round(r * shade));
        rgba[pIdx + 1] = Math.min(255, Math.round(g * shade));
        rgba[pIdx + 2] = Math.min(255, Math.round(b * shade));
        rgba[pIdx + 3] = a;
      }
    }
  }

  for (const q of transformedQuads) {
    const s = q.pv.map(toScreen);
    const [u0, v0, u1, v1] = q.uvRect;
    const uvTL = [u0, v0];
    const uvTR = [u1, v0];
    const uvBR = [u1, v1];
    const uvBL = [u0, v1];
    rasterTri(s[0], s[1], s[2], uvTL, uvTR, uvBR, q.shade);
    rasterTri(s[0], s[2], s[3], uvTL, uvBR, uvBL, q.shade);
  }

  return encodePng(outW, outH, rgba);
}

function renderIsoBlock(texPath, outPath, outSize = 220) {
  const tex = decodePng(texPath);
  // Full 16x16 unit cube in 64x64 layout? Easier: build direct quad faces using 0..16 UV!
  const cube = { origin: [-8, -8, -8], size: [16, 16, 16], uv: [0, 0] };
  const rawVerts = [
    [-8, -8, -8], [8, -8, -8], [8, 8, -8], [-8, 8, -8],
    [-8, -8, 8], [8, -8, 8], [8, 8, 8], [-8, 8, 8],
  ];
  const quads = [
    { verts: [rawVerts[3], rawVerts[2], rawVerts[1], rawVerts[0]], uvRect: [0, 0, 16, 16], shade: 1.0 },
    { verts: [rawVerts[7], rawVerts[3], rawVerts[0], rawVerts[4]], uvRect: [0, 0, 16, 16], shade: 0.82 },
    { verts: [rawVerts[2], rawVerts[6], rawVerts[5], rawVerts[1]], uvRect: [0, 0, 16, 16], shade: 0.82 },
    { verts: [rawVerts[7], rawVerts[6], rawVerts[2], rawVerts[3]], uvRect: [0, 0, 16, 16], shade: 1.12 },
  ];
  void cube;
  const png = renderQuadsToPng(quads, 16, 16, tex, outSize, outSize, -38, -26);
  fs.writeFileSync(outPath, png);
  console.log(`[render] Wrote ${path.relative(ROOT, outPath)}`);
}

function upscalePixelArt(texPath, outPath, outSize = 220) {
  const tex = decodePng(texPath);
  const rgba = Buffer.alloc(outSize * outSize * 4);
  const pad = 20;
  const drawSize = outSize - pad * 2;
  for (let y = 0; y < drawSize; y++) {
    for (let x = 0; x < drawSize; x++) {
      const sx = Math.floor((x / drawSize) * tex.width);
      const sy = Math.floor((y / drawSize) * tex.height);
      const si = (sy * tex.width + sx) * 4;
      const di = ((y + pad) * outSize + (x + pad)) * 4;
      rgba[di] = tex.data[si];
      rgba[di + 1] = tex.data[si + 1];
      rgba[di + 2] = tex.data[si + 2];
      rgba[di + 3] = tex.data[si + 3];
    }
  }
  fs.writeFileSync(outPath, encodePng(outSize, outSize, rgba));
  console.log(`[render] Wrote ${path.relative(ROOT, outPath)}`);
}

function renderEntity(geoRel, texRel, outName, width, height, yaw = -32, pitch = 16) {
  const geo = loadGeoQuads(path.join(ROOT, geoRel));
  const tex = decodePng(path.join(ROOT, texRel));
  const outPath = path.join(OUT_DIR, outName);
  const png = renderQuadsToPng(geo.quads, geo.texW, geo.texH, tex, width, height, yaw, pitch);
  fs.writeFileSync(outPath, png);
  console.log(`[render] Wrote ${path.relative(ROOT, outPath)}`);
}

renderEntity("packs/RP/models/entity/void_warden.geo.json", "packs/RP/textures/entity/void_warden.png", "void_warden_p1.png", 480, 560, -28, -14);
renderEntity("packs/RP/models/entity/void_warden.geo.json", "packs/RP/textures/entity/void_warden_enraged.png", "void_warden_p2.png", 480, 560, 28, -14);
renderEntity("packs/RP/models/entity/rift_stalker.geo.json", "packs/RP/textures/entity/rift_stalker.png", "rift_stalker.png", 360, 420, -32, -14);
renderEntity("packs/RP/models/entity/rift_sentinel.geo.json", "packs/RP/textures/entity/rift_sentinel.png", "rift_sentinel.png", 360, 420, -30, -14);
renderEntity("packs/RP/models/entity/void_crystal.geo.json", "packs/RP/textures/entity/void_crystal.png", "void_crystal.png", 360, 420, -35, -18);

renderIsoBlock(path.join(ROOT, "packs/RP/textures/blocks/rift_anchor.png"), path.join(OUT_DIR, "block_rift_anchor.png"));
renderIsoBlock(path.join(ROOT, "packs/RP/textures/blocks/relic_pedestal.png"), path.join(OUT_DIR, "block_relic_pedestal.png"));
renderIsoBlock(path.join(ROOT, "packs/RP/textures/blocks/extraction_shrine.png"), path.join(OUT_DIR, "block_extraction_shrine.png"));
renderIsoBlock(path.join(ROOT, "packs/RP/textures/blocks/void_crystal.png"), path.join(OUT_DIR, "block_void_crystal.png"));
upscalePixelArt(path.join(ROOT, "packs/RP/textures/items/rift_codex.png"), path.join(OUT_DIR, "item_rift_codex.png"));
