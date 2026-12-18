import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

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
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter none
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function createCanvas(width, height) {
  const data = Buffer.alloc(width * height * 4);
  function setPixel(x, y, r, g, b, a = 255) {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const idx = (y * width + x) * 4;
    data[idx] = r;
    data[idx + 1] = g;
    data[idx + 2] = b;
    data[idx + 3] = a;
  }
  return { width, height, data, setPixel };
}

function generateRiftAnchor() {
  const c = createCanvas(16, 16);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const border = x === 0 || y === 0 || x === 15 || y === 15;
      const inner = x === 1 || y === 1 || x === 14 || y === 14;
      const dx = x - 7.5;
      const dy = y - 7.5;
      const dist = Math.hypot(dx, dy);

      if (border) {
        c.setPixel(x, y, 22, 16, 36);
      } else if (inner) {
        c.setPixel(x, y, 52, 32, 84);
      } else if (dist < 2.3) {
        c.setPixel(x, y, 110, 240, 255);
      } else if (dist < 4.3) {
        c.setPixel(x, y, 155, 70, 245);
      } else if (dist < 5.6) {
        c.setPixel(x, y, 88, 36, 150);
      } else {
        const noise = ((x * 13 + y * 7) % 5) * 3;
        c.setPixel(x, y, 28 + noise, 22 + noise, 44 + noise);
      }
    }
  }
  // Corner rune highlights
  for (const [rx, ry] of [[3, 3], [12, 3], [3, 12], [12, 12]]) {
    c.setPixel(rx, ry, 100, 230, 255);
  }
  return encodePng(16, 16, c.data);
}

function generateRiftCodex() {
  const c = createCanvas(16, 16);
  // Transparent background
  for (let y = 2; y <= 13; y++) {
    for (let x = 3; x <= 12; x++) {
      if (x === 3) {
        // Spine
        c.setPixel(x, y, 42, 22, 68, 255);
      } else if (x === 12 || y === 2 || y === 13) {
        // Gold-violet trim
        c.setPixel(x, y, 196, 148, 255, 255);
      } else {
        // Cover
        c.setPixel(x, y, 76, 36, 128, 255);
      }
    }
  }
  // Glowing cyan rune in center of cover
  for (const [rx, ry] of [
    [8, 5], [7, 6], [9, 6], [6, 7], [8, 7], [10, 7], [7, 8], [9, 8], [8, 9], [8, 10],
  ]) {
    c.setPixel(rx, ry, 110, 245, 255, 255);
  }
  // Page edges on bottom right
  for (let x = 4; x <= 11; x++) {
    c.setPixel(x, 14, 225, 218, 235, 255);
  }
  return encodePng(16, 16, c.data);
}

function generateRelicPedestal() {
  const c = createCanvas(16, 16);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const border = x === 0 || y === 0 || x === 15 || y === 15;
      const trim = x === 1 || y === 1 || x === 14 || y === 14;
      const manhattan = Math.abs(x - 7.5) + Math.abs(y - 7.5);

      if (border) {
        c.setPixel(x, y, 20, 18, 34);
      } else if (trim) {
        c.setPixel(x, y, 48, 42, 78);
      } else if (manhattan < 3.0) {
        c.setPixel(x, y, 165, 250, 255);
      } else if (manhattan < 5.0) {
        c.setPixel(x, y, 75, 205, 245);
      } else if (manhattan < 6.5) {
        c.setPixel(x, y, 125, 65, 210);
      } else {
        const grain = ((x * 11 + y * 5) % 4) * 4;
        c.setPixel(x, y, 30 + grain, 28 + grain, 52 + grain);
      }
    }
  }
  for (const [rx, ry] of [[2, 2], [13, 2], [2, 13], [13, 13]]) {
    c.setPixel(rx, ry, 120, 235, 255);
  }
  return encodePng(16, 16, c.data);
}

function generateExtractionShrine() {
  const c = createCanvas(16, 16);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const border = x === 0 || y === 0 || x === 15 || y === 15;
      const goldTrim = x === 1 || y === 1 || x === 14 || y === 14;
      const dx = x - 7.5;
      const dy = y - 7.5;
      const dist = Math.hypot(dx, dy);

      if (border) {
        c.setPixel(x, y, 26, 16, 30);
      } else if (goldTrim) {
        c.setPixel(x, y, 212, 162, 56);
      } else if (dist < 2.2) {
        c.setPixel(x, y, 255, 242, 170);
      } else if (dist < 4.2) {
        c.setPixel(x, y, 245, 185, 62);
      } else if (dist < 5.6) {
        c.setPixel(x, y, 145, 72, 32);
      } else {
        const grain = ((x * 7 + y * 13) % 4) * 3;
        c.setPixel(x, y, 32 + grain, 20 + grain, 44 + grain);
      }
    }
  }
  for (const [rx, ry] of [[3, 3], [12, 3], [3, 12], [12, 12]]) {
    c.setPixel(rx, ry, 255, 215, 95);
  }
  return encodePng(16, 16, c.data);
}

function generateVoidCrystal() {
  const c = createCanvas(16, 16);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const border = x === 0 || y === 0 || x === 15 || y === 15;
      const dx = Math.abs(x - 7.5);
      const dy = Math.abs(y - 7.5);
      const facet = dx * 1.15 + dy * 0.85;

      if (border) {
        c.setPixel(x, y, 38, 12, 56);
      } else if (facet < 2.8) {
        c.setPixel(x, y, 235, 185, 255);
      } else if (facet < 5.2) {
        c.setPixel(x, y, 192, 65, 245);
      } else if (facet < 7.8) {
        c.setPixel(x, y, 128, 30, 185);
      } else {
        const shimmer = ((x * 9 + y * 3) % 5) * 5;
        c.setPixel(x, y, 68 + shimmer, 18 + shimmer, 108 + shimmer);
      }
    }
  }
  // Facet cyan highlights
  for (const [hx, hy] of [[6, 4], [7, 5], [5, 7], [9, 10], [10, 9]]) {
    c.setPixel(hx, hy, 145, 245, 255);
  }
  return encodePng(16, 16, c.data);
}

function fillRect(canvas, x, y, w, h, r, g, b, a = 255) {
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) {
      const noise = ((px * 13 + py * 7) % 5) - 2;
      canvas.setPixel(
        px,
        py,
        Math.max(0, Math.min(255, r + noise * 2)),
        Math.max(0, Math.min(255, g + noise * 2)),
        Math.max(0, Math.min(255, b + noise * 2)),
        a
      );
    }
  }
}

function strokeRect(canvas, x, y, w, h, r, g, b) {
  for (let px = x; px < x + w; px++) {
    canvas.setPixel(px, y, r, g, b);
    canvas.setPixel(px, y + h - 1, r, g, b);
  }
  for (let py = y; py < y + h; py++) {
    canvas.setPixel(x, py, r, g, b);
    canvas.setPixel(x + w - 1, py, r, g, b);
  }
}

function paintBoxUv(canvas, u, v, w, h, d, base, edge) {
  const totalW = 2 * (d + w);
  const totalH = d + h;
  fillRect(canvas, u, v, totalW, totalH, base[0], base[1], base[2]);
  // Front face highlight border
  strokeRect(canvas, u + d, v + d, w, h, edge[0], edge[1], edge[2]);
}

function generateRiftStalkerTexture() {
  const c = createCanvas(64, 64);
  fillRect(c, 0, 0, 64, 64, 24, 18, 36);
  // Head (8x7x7 at [0,0])
  paintBoxUv(c, 0, 0, 8, 7, 7, [26, 20, 42], [68, 42, 108]);
  // Glowing cyan visor eyes on front face (u+d = 7, v+d = 7, w=8, h=7)
  fillRect(c, 8, 9, 2, 2, 110, 245, 255);
  fillRect(c, 12, 9, 2, 2, 110, 245, 255);
  // Horns [30,0] & [38,0]
  paintBoxUv(c, 30, 0, 2, 4, 2, [48, 28, 78], [150, 90, 240]);
  paintBoxUv(c, 38, 0, 2, 4, 2, [48, 28, 78], [150, 90, 240]);
  // Torso [0,16] + spine [26,16]
  paintBoxUv(c, 0, 16, 8, 10, 5, [30, 22, 48], [90, 52, 145]);
  fillRect(c, 8, 23, 2, 4, 95, 235, 255);
  paintBoxUv(c, 26, 16, 2, 7, 2, [130, 60, 210], [180, 120, 255]);
  // Arms & blades
  paintBoxUv(c, 0, 32, 3, 10, 3, [28, 20, 44], [75, 45, 115]);
  paintBoxUv(c, 12, 32, 2, 8, 2, [95, 225, 255], [200, 255, 255]);
  paintBoxUv(c, 20, 32, 3, 10, 3, [28, 20, 44], [75, 45, 115]);
  paintBoxUv(c, 32, 32, 2, 8, 2, [95, 225, 255], [200, 255, 255]);
  // Legs
  paintBoxUv(c, 0, 46, 3, 11, 3, [22, 16, 36], [56, 36, 92]);
  paintBoxUv(c, 12, 46, 3, 11, 3, [22, 16, 36], [56, 36, 92]);
  return encodePng(64, 64, c.data);
}

function generateRiftSentinelTexture() {
  const c = createCanvas(64, 64);
  fillRect(c, 0, 0, 64, 64, 30, 24, 52);
  // Torso [0,0], Core [36,0], Lower spire [36,8]
  paintBoxUv(c, 0, 0, 10, 13, 8, [44, 34, 78], [130, 95, 205]);
  paintBoxUv(c, 36, 0, 5, 5, 2, [120, 245, 255], [225, 255, 255]);
  paintBoxUv(c, 36, 8, 6, 7, 6, [34, 24, 62], [105, 65, 175]);
  // Head [0,22], Crown [32,22]
  paintBoxUv(c, 0, 22, 8, 8, 8, [52, 40, 92], [150, 115, 225]);
  fillRect(c, 9, 33, 6, 2, 120, 245, 255);
  paintBoxUv(c, 32, 22, 4, 3, 4, [195, 145, 255], [240, 215, 255]);
  // Arms & shields
  paintBoxUv(c, 0, 39, 5, 6, 6, [58, 44, 102], [165, 120, 235]);
  paintBoxUv(c, 22, 39, 4, 9, 5, [38, 30, 72], [115, 80, 190]);
  paintBoxUv(c, 0, 52, 5, 6, 6, [58, 44, 102], [165, 120, 235]);
  paintBoxUv(c, 40, 39, 4, 9, 5, [38, 30, 72], [115, 80, 190]);
  paintBoxUv(c, 22, 53, 2, 6, 4, [110, 235, 255], [210, 255, 255]);
  paintBoxUv(c, 34, 53, 2, 6, 4, [110, 235, 255], [210, 255, 255]);
  return encodePng(64, 64, c.data);
}

function generateVoidWardenTexture(enraged = false) {
  const c = createCanvas(128, 128);
  const armor = enraged ? [42, 16, 38] : [24, 18, 44];
  const trim = enraged ? [230, 75, 140] : [135, 85, 225];
  const glow = enraged ? [255, 115, 165] : [115, 245, 255];
  const core = enraged ? [255, 210, 110] : [175, 250, 255];

  fillRect(c, 0, 0, 128, 128, armor[0], armor[1], armor[2]);
  // Lower body & legs
  paintBoxUv(c, 0, 0, 14, 10, 10, armor, trim);
  paintBoxUv(c, 48, 0, 5, 11, 6, armor, trim);
  paintBoxUv(c, 70, 0, 5, 11, 6, armor, trim);
  // Torso & Rift Core
  paintBoxUv(c, 0, 21, 18, 16, 12, [armor[0] + 8, armor[1] + 6, armor[2] + 12], trim);
  paintBoxUv(c, 60, 21, 6, 6, 2, glow, core);
  // Head & horns
  paintBoxUv(c, 60, 30, 10, 10, 10, [armor[0] + 10, armor[1] + 8, armor[2] + 16], trim);
  fillRect(c, 72, 43, 6, 3, glow[0], glow[1], glow[2]);
  paintBoxUv(c, 100, 30, 3, 7, 3, trim, core);
  paintBoxUv(c, 112, 30, 3, 7, 3, trim, core);
  // Pauldrons & arms
  paintBoxUv(c, 0, 50, 8, 8, 10, [armor[0] + 12, armor[1] + 10, armor[2] + 18], trim);
  paintBoxUv(c, 36, 50, 6, 16, 7, armor, trim);
  paintBoxUv(c, 62, 50, 8, 8, 10, [armor[0] + 12, armor[1] + 10, armor[2] + 18], trim);
  paintBoxUv(c, 98, 50, 6, 16, 7, armor, trim);
  // Greatsword
  paintBoxUv(c, 0, 74, 2, 3, 14, [45, 32, 65], trim);
  paintBoxUv(c, 32, 74, 4, 5, 22, glow, core);
  paintBoxUv(c, 84, 74, 8, 7, 2, trim, core);
  // Back halo nodes
  paintBoxUv(c, 0, 102, 8, 3, 2, glow, core);
  paintBoxUv(c, 20, 102, 3, 8, 2, glow, core);
  paintBoxUv(c, 30, 102, 3, 8, 2, glow, core);
  paintBoxUv(c, 40, 102, 8, 3, 2, glow, core);
  return encodePng(128, 128, c.data);
}

function generateVoidCrystalEntityTexture() {
  const c = createCanvas(64, 64);
  fillRect(c, 0, 0, 64, 64, 95, 26, 155);
  paintBoxUv(c, 0, 0, 8, 12, 8, [175, 55, 235], [235, 175, 255]);
  paintBoxUv(c, 32, 0, 5, 5, 5, [215, 125, 255], [255, 230, 255]);
  paintBoxUv(c, 32, 10, 5, 5, 5, [215, 125, 255], [255, 230, 255]);
  paintBoxUv(c, 0, 22, 14, 2, 2, [110, 240, 255], [220, 255, 255]);
  paintBoxUv(c, 0, 26, 14, 2, 2, [110, 240, 255], [220, 255, 255]);
  paintBoxUv(c, 32, 22, 2, 2, 10, [110, 240, 255], [220, 255, 255]);
  paintBoxUv(c, 32, 34, 2, 2, 10, [110, 240, 255], [220, 255, 255]);
  paintBoxUv(c, 0, 32, 2, 6, 3, [195, 250, 255], [255, 255, 255]);
  paintBoxUv(c, 10, 32, 2, 6, 3, [195, 250, 255], [255, 255, 255]);
  return encodePng(64, 64, c.data);
}

function generatePackIcon(accentCyan = false) {
  const c = createCanvas(64, 64);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const dx = x - 31.5;
      const dy = y - 31.5;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      const swirl = Math.sin(angle * 4 + dist * 0.25);

      if (x < 3 || y < 3 || x > 60 || y > 60) {
        c.setPixel(x, y, 20, 14, 34);
      } else if (dist < 7) {
        c.setPixel(x, y, 195, 252, 255);
      } else if (dist < 14) {
        c.setPixel(x, y, accentCyan ? 80 : 140, 220, 255);
      } else if (dist < 24) {
        const glow = Math.max(0, swirl) * 55;
        c.setPixel(x, y, 130 + glow, 45 + glow * 0.6, 220);
      } else {
        const vignette = Math.max(0, 1 - dist / 46);
        c.setPixel(
          x,
          y,
          Math.floor(24 + vignette * 28),
          Math.floor(16 + vignette * 18),
          Math.floor(42 + vignette * 44)
        );
      }
    }
  }
  return encodePng(64, 64, c.data);
}

function writeAsset(relPath, buffer) {
  const fullPath = path.join(ROOT, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, buffer);
  console.log(`[gen:assets] Wrote ${relPath} (${buffer.length} bytes)`);
}

writeAsset("packs/RP/textures/blocks/rift_anchor.png", generateRiftAnchor());
writeAsset("packs/RP/textures/blocks/relic_pedestal.png", generateRelicPedestal());
writeAsset("packs/RP/textures/blocks/extraction_shrine.png", generateExtractionShrine());
writeAsset("packs/RP/textures/blocks/void_crystal.png", generateVoidCrystal());
writeAsset("packs/RP/textures/items/rift_codex.png", generateRiftCodex());
writeAsset("packs/RP/textures/entity/rift_stalker.png", generateRiftStalkerTexture());
writeAsset("packs/RP/textures/entity/rift_sentinel.png", generateRiftSentinelTexture());
writeAsset("packs/RP/textures/entity/void_warden.png", generateVoidWardenTexture(false));
writeAsset("packs/RP/textures/entity/void_warden_enraged.png", generateVoidWardenTexture(true));
writeAsset("packs/RP/textures/entity/void_crystal.png", generateVoidCrystalEntityTexture());
writeAsset("packs/BP/pack_icon.png", generatePackIcon(false));
writeAsset("packs/RP/pack_icon.png", generatePackIcon(true));
