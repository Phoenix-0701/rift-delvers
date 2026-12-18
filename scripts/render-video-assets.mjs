import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const OUT_DIR = path.join(ROOT, "portfolio", "video_tmp");
fs.mkdirSync(OUT_DIR, { recursive: true });

// ---------------- PNG Decoder & Fast Encoder ----------------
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
  let offset = 8;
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
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 3 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------- 3D Software Renderer ----------------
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
  const rawVerts = [
    [ox, oy, oz], [ox + w, oy, oz], [ox + w, oy + h, oz], [ox, oy + h, oz],
    [ox, oy, oz + d], [ox + w, oy, oz + d], [ox + w, oy + h, oz + d], [ox, oy + h, oz + d],
  ];
  const verts = rawVerts.map((pt) => {
    let cur = pt;
    for (const tr of boneTransforms) {
      cur = rotateAroundPivot(cur, tr.pivot, tr.rotation);
    }
    return cur;
  });
  const faces = [
    { idx: [3, 2, 1, 0], uv: [u + d, v + d, u + d + w, v + d + h], shade: 1.0 },
    { idx: [6, 7, 4, 5], uv: [u + d + w + d, v + d, u + 2 * (d + w), v + d + h], shade: 0.72 },
    { idx: [7, 3, 0, 4], uv: [u, v + d, u + d, v + d + h], shade: 0.85 },
    { idx: [2, 6, 5, 1], uv: [u + d + w, v + d, u + d + w + d, v + d + h], shade: 0.85 },
    { idx: [7, 6, 2, 3], uv: [u + d, v, u + d + w, v + d], shade: 1.1 },
    { idx: [0, 1, 5, 4], uv: [u + d + w, v, u + d + w + w, v + d], shade: 0.65 },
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
  const boneByName = new Map(geo.bones.map((b) => [b.name, b]));

  const getChain = (bone) => {
    const chain = [];
    let cur = bone;
    while (cur) {
      if (cur.rotation && (cur.rotation[0] || cur.rotation[1] || cur.rotation[2])) {
        chain.push({ pivot: cur.pivot ?? [0, 0, 0], rotation: cur.rotation });
      }
      cur = cur.parent ? boneByName.get(cur.parent) : undefined;
    }
    return chain;
  };

  const quads = [];
  for (const bone of geo.bones) {
    const chain = getChain(bone);
    for (const cube of bone.cubes ?? []) {
      quads.push(...buildCubeQuads(cube, chain));
    }
  }

  // Compute fixed bounding sphere radius so turntable scale stays rock-steady across all 48 angles!
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const q of quads) {
    for (const p of q.verts) {
      if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
      if (p[2] < minZ) minZ = p[2]; if (p[2] > maxZ) maxZ = p[2];
    }
  }
  const center = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];
  const maxSpan = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1);

  return { quads, texW, texH, center, maxSpan };
}

function renderTurntableFrame(geoData, texture, outW, outH, yawDeg, pitchDeg) {
  const { quads, texW, texH, center, maxSpan } = geoData;
  const scale = (Math.min(outW, outH) * 0.72) / maxSpan;

  const project = (p) => {
    let v = [p[0] - center[0], p[1] - center[1], p[2] - center[2]];
    v = rotY(v, yawDeg);
    v = rotX(v, pitchDeg);
    return [outW * 0.5 + v[0] * scale, outH * 0.5 - v[1] * scale, -v[2]];
  };

  const rgba = Buffer.alloc(outW * outH * 4);
  const zbuf = new Float32Array(outW * outH);
  zbuf.fill(-Infinity);

  const sampleTex = (u, v) => {
    const tx = Math.max(0, Math.min(texture.width - 1, Math.floor((u / texW) * texture.width)));
    const ty = Math.max(0, Math.min(texture.height - 1, Math.floor((v / texH) * texture.height)));
    const i = (ty * texture.width + tx) * 4;
    return [texture.data[i], texture.data[i + 1], texture.data[i + 2], texture.data[i + 3]];
  };

  const rasterTri = (p0, p1, p2, uv0, uv1, uv2, shade) => {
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
  };

  for (const q of quads) {
    const s = q.verts.map(project);
    const [u0, v0, u1, v1] = q.uvRect;
    rasterTri(s[0], s[1], s[2], [u0, v0], [u1, v0], [u1, v1], q.shade);
    rasterTri(s[0], s[2], s[3], [u0, v0], [u1, v1], [u0, v1], q.shade);
  }
  return encodePng(outW, outH, rgba);
}

function generateTurntable(prefix, geoRel, texRel, w, h, pitch = -14, steps = 48) {
  const geo = loadGeoQuads(path.join(ROOT, geoRel));
  const tex = decodePng(path.join(ROOT, texRel));
  for (let i = 0; i < steps; i++) {
    const yaw = (i / steps) * 360;
    const fname = `${prefix}_${String(i).padStart(2, "0")}.png`;
    fs.writeFileSync(path.join(OUT_DIR, fname), renderTurntableFrame(geo, tex, w, h, yaw, pitch));
  }
  console.log(`[video-assets] Rendered ${steps} frames for ${prefix}`);
}

// ---------------- Procedural Dark-Arcane Synth Soundtrack (40.0s Stereo WAV) ----------------
function generateSoundtrack(outPath, durationSec = 40, sampleRate = 44100) {
  const totalSamples = Math.floor(durationSec * sampleRate);
  const dataSize = totalSamples * 4; // 2 channels * 2 bytes
  const buf = Buffer.alloc(44 + dataSize);

  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); // PCM
  buf.writeUInt16LE(1, 20);  // PCM format
  buf.writeUInt16LE(2, 22);  // Stereo
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);

  // Chord progression: Dm -> Bb -> C -> Am (2s per chord)
  const chords = [
    [146.83, 174.61, 220.00, 293.66], // Dm
    [116.54, 174.61, 233.08, 293.66], // Bb
    [130.81, 164.81, 196.00, 261.63], // C
    [110.00, 164.81, 220.00, 261.63], // Am
  ];
  const bassNotes = [73.42, 58.27, 65.41, 55.00];
  const transitionTimes = [6.0, 13.0, 21.0, 28.0, 35.0];

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.floor(t / 2.0) % chords.length;
    const chord = chords[chordIdx];
    const bassFreq = bassNotes[chordIdx];

    // Pad synth (detuned sine + triangle shimmer)
    let padL = 0;
    let padR = 0;
    for (let k = 0; k < chord.length; k++) {
      const f = chord[k];
      padL += Math.sin(2 * Math.PI * f * t) * 0.14;
      padR += Math.sin(2 * Math.PI * (f * 1.003) * t + 0.4) * 0.14;
    }

    // Sub bass pulse (quarter note @ 120 BPM = 0.5s)
    const beatPos = (t * 2.0) % 1.0;
    const bassEnv = Math.exp(-beatPos * 3.2);
    const bass = Math.sin(2 * Math.PI * bassFreq * t) * 0.24 * bassEnv;

    // Rhythmic arcane arpeggio (eighth notes @ 120 BPM = 0.25s)
    const stepIdx = Math.floor(t * 4.0);
    const arpNote = chord[stepIdx % chord.length] * 2.0;
    const arpPos = (t * 4.0) % 1.0;
    const arpEnv = Math.exp(-arpPos * 6.5);
    const arp = Math.sin(2 * Math.PI * arpNote * t) * 0.11 * arpEnv;
    const arpPan = (stepIdx % 2 === 0) ? 0.85 : 0.35;

    // Crystalline scene-transition chimes
    let chime = 0;
    for (const ct of transitionTimes) {
      const dt = t - ct;
      if (dt >= 0 && dt < 1.4) {
        const env = Math.exp(-dt * 4.5);
        chime += (Math.sin(2 * Math.PI * 587.33 * dt) * 0.14 + Math.sin(2 * Math.PI * 880.0 * dt) * 0.09) * env;
      }
    }

    // Master fade-in (1.2s) & fade-out (2.0s)
    let master = 1.0;
    if (t < 1.2) master = t / 1.2;
    else if (t > durationSec - 2.0) master = Math.max(0, (durationSec - t) / 2.0);

    const sampleL = Math.max(-0.95, Math.min(0.95, (padL + bass + arp * arpPan + chime) * master * 0.85));
    const sampleR = Math.max(-0.95, Math.min(0.95, (padR + bass + arp * (1.2 - arpPan) + chime) * master * 0.85));

    buf.writeInt16LE(Math.round(sampleL * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(sampleR * 32767), 44 + i * 4 + 2);
  }

  fs.writeFileSync(outPath, buf);
  console.log(`[video-assets] Wrote ${path.relative(ROOT, outPath)} (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
}

generateTurntable("warden_p1", "packs/RP/models/entity/void_warden.geo.json", "packs/RP/textures/entity/void_warden.png", 340, 400, -14, 48);
generateTurntable("warden_p2", "packs/RP/models/entity/void_warden.geo.json", "packs/RP/textures/entity/void_warden_enraged.png", 340, 400, -14, 48);
generateTurntable("stalker", "packs/RP/models/entity/rift_stalker.geo.json", "packs/RP/textures/entity/rift_stalker.png", 240, 280, -14, 48);
generateTurntable("sentinel", "packs/RP/models/entity/rift_sentinel.geo.json", "packs/RP/textures/entity/rift_sentinel.png", 240, 280, -14, 48);
generateTurntable("crystal", "packs/RP/models/entity/void_crystal.geo.json", "packs/RP/textures/entity/void_crystal.png", 240, 280, -18, 48);
generateSoundtrack(path.join(OUT_DIR, "soundtrack.wav"), 40, 44100);
