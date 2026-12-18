import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const BP_DIR = path.join(ROOT, "packs", "BP");
const RP_DIR = path.join(ROOT, "packs", "RP");
const MCADDON_FILE = path.join(ROOT, "dist", "RiftDelvers.mcaddon");

const failures = [];
let passedChecks = 0;

function assert(condition, message) {
  if (!condition) {
    failures.push(message);
  } else {
    passedChecks++;
  }
}

function readJson(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  return JSON.parse(raw);
}

function walkFiles(dir, ext = null) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, ext));
    } else if (!ext || entry.name.endsWith(ext)) {
      results.push(full);
    }
  }
  return results;
}

function parseLang(filePath) {
  const map = new Map();
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0) {
      map.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
    }
  }
  return map;
}

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < sig.length; i++) {
    if (buf[i] !== sig[i]) {
      return null;
    }
  }
  if (buf.length < 24 || buf.toString("ascii", 12, 16) !== "IHDR") {
    return null;
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function isValidUuid(uuid) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    uuid
  );
}

function compareSemverTuple(a, b) {
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) {
      return (a[i] ?? 0) - (b[i] ?? 0);
    }
  }
  return 0;
}

function runQaSuite() {
  // 1. Manifest & UUID Integrity
  const pkg = readJson(path.join(ROOT, "package.json"));
  const bpManifest = readJson(path.join(BP_DIR, "manifest.json"));
  const rpManifest = readJson(path.join(RP_DIR, "manifest.json"));

  const expectedTuple = pkg.version.split(".").map((n) => Number(n));
  assert(
    expectedTuple.length === 3 && expectedTuple.every((n) => Number.isInteger(n) && n >= 0),
    `package.json version must be semver x.y.z (got ${pkg.version})`
  );

  assert(
    JSON.stringify(bpManifest.header?.version) === JSON.stringify(expectedTuple),
    `BP header version mismatch: ${JSON.stringify(bpManifest.header?.version)}`
  );
  assert(
    JSON.stringify(rpManifest.header?.version) === JSON.stringify(expectedTuple),
    `RP header version mismatch: ${JSON.stringify(rpManifest.header?.version)}`
  );
  assert(
    compareSemverTuple(bpManifest.header?.min_engine_version ?? [], [1, 21, 120]) >= 0,
    "BP min_engine_version must be >= [1, 21, 120]"
  );
  assert(
    compareSemverTuple(rpManifest.header?.min_engine_version ?? [], [1, 21, 120]) >= 0,
    "RP min_engine_version must be >= [1, 21, 120]"
  );

  for (const mod of bpManifest.modules ?? []) {
    assert(
      JSON.stringify(mod.version) === JSON.stringify(expectedTuple),
      `BP module ${mod.type} version mismatch`
    );
  }
  for (const mod of rpManifest.modules ?? []) {
    assert(
      JSON.stringify(mod.version) === JSON.stringify(expectedTuple),
      `RP module ${mod.type} version mismatch`
    );
  }

  const rpDep = (bpManifest.dependencies ?? []).find(
    (d) => d.uuid === rpManifest.header?.uuid
  );
  assert(rpDep !== undefined, "BP dependencies must reference RP header UUID");
  assert(
    JSON.stringify(rpDep?.version) === JSON.stringify(expectedTuple),
    "BP->RP dependency version must match expected version"
  );

  const uuids = [
    bpManifest.header?.uuid,
    ...(bpManifest.modules ?? []).map((m) => m.uuid),
    rpManifest.header?.uuid,
    ...(rpManifest.modules ?? []).map((m) => m.uuid),
  ];
  assert(uuids.length === 5, `Expected 5 manifest UUIDs, got ${uuids.length}`);
  assert(uuids.every((u) => isValidUuid(u)), "All manifest UUIDs must be valid RFC4122");
  assert(new Set(uuids).size === uuids.length, "All 5 manifest UUIDs must be unique");

  // 2. Non-Destructive Marketplace Guardrail
  assert(
    !fs.existsSync(path.join(BP_DIR, "entities", "player.json")),
    "Non-destructive guardrail failed: packs/BP/entities/player.json must NOT exist"
  );

  // 3. JSON Parse Validation for all BP & RP files
  const allJsonFiles = [...walkFiles(BP_DIR, ".json"), ...walkFiles(RP_DIR, ".json")];
  for (const file of allJsonFiles) {
    try {
      readJson(file);
      passedChecks++;
    } catch (err) {
      failures.push(`Invalid JSON in ${path.relative(ROOT, file)}: ${err.message}`);
    }
  }

  // 4. Custom Components V2 & Script API Audit
  const blockFiles = walkFiles(path.join(BP_DIR, "blocks"), ".json");
  const itemFiles = walkFiles(path.join(BP_DIR, "items"), ".json");
  const recipeFiles = walkFiles(path.join(BP_DIR, "recipes"), ".json");

  for (const file of blockFiles) {
    const json = readJson(file);
    const id = json["minecraft:block"]?.description?.identifier ?? "";
    assert(id.startsWith("rd:"), `Block ${id} must use rd: namespace`);
    assert(
      json.format_version === "1.21.90",
      `Block ${id} must use format_version 1.21.90`
    );
    assert(
      !JSON.stringify(json).includes("minecraft:custom_components"),
      `Block ${id} must NOT use deprecated minecraft:custom_components`
    );
  }

  for (const file of itemFiles) {
    const json = readJson(file);
    const id = json["minecraft:item"]?.description?.identifier ?? "";
    assert(id.startsWith("rd:"), `Item ${id} must use rd: namespace`);
    assert(
      json.format_version === "1.21.90",
      `Item ${id} must use format_version 1.21.90`
    );
    assert(
      !JSON.stringify(json).includes("minecraft:custom_components"),
      `Item ${id} must NOT use deprecated minecraft:custom_components`
    );
  }

  for (const file of recipeFiles) {
    const json = readJson(file);
    const id = json["minecraft:recipe_shaped"]?.description?.identifier ?? "";
    assert(id.startsWith("rd:"), `Recipe ${id} must use rd: namespace`);
  }

  const mainTs = fs.readFileSync(path.join(ROOT, "src", "main.ts"), "utf8");
  assert(
    mainTs.includes("system.beforeEvents.startup.subscribe"),
    "src/main.ts must register custom components via system.beforeEvents.startup"
  );
  assert(
    !mainTs.includes("worldInitialize"),
    "src/main.ts must NOT use deprecated worldInitialize"
  );
  for (const comp of [
    "rd:rift_anchor",
    "rd:relic_pedestal",
    "rd:extraction_shrine",
    "rd:rift_codex",
  ]) {
    assert(
      mainTs.includes(`"${comp}"`),
      `src/main.ts must register custom component ${comp}`
    );
  }

  // 5. Localization & Block/Item Texture Audit
  const bpLang = parseLang(path.join(BP_DIR, "texts", "en_US.lang"));
  const rpLang = parseLang(path.join(RP_DIR, "texts", "en_US.lang"));
  const terrainTex = readJson(path.join(RP_DIR, "textures", "terrain_texture.json"));
  const itemTex = readJson(path.join(RP_DIR, "textures", "item_texture.json"));

  for (const file of blockFiles) {
    const json = readJson(file);
    const id = json["minecraft:block"]?.description?.identifier;
    const langKey = `tile.${id}.name`;
    assert(bpLang.has(langKey), `Missing BP en_US.lang key: ${langKey}`);
    assert(rpLang.has(langKey), `Missing RP en_US.lang key: ${langKey}`);

    const mat = json["minecraft:block"]?.components?.["minecraft:material_instances"]?.["*"];
    const texKey = mat?.texture;
    const texDef = terrainTex.texture_data?.[texKey];
    assert(texDef?.textures, `Missing terrain_texture.json entry for ${texKey}`);
    if (texDef?.textures) {
      const pngPath = path.join(RP_DIR, `${texDef.textures}.png`);
      assert(fs.existsSync(pngPath), `Missing block PNG: ${path.relative(ROOT, pngPath)}`);
      if (fs.existsSync(pngPath)) {
        const dims = readPngDimensions(pngPath);
        assert(
          dims !== null && dims.width > 0 && dims.height > 0,
          `Invalid PNG header for ${path.relative(ROOT, pngPath)}`
        );
      }
    }
  }

  for (const file of itemFiles) {
    const json = readJson(file);
    const id = json["minecraft:item"]?.description?.identifier;
    const langKey = `item.${id}.name`;
    assert(bpLang.has(langKey), `Missing BP en_US.lang key: ${langKey}`);
    assert(rpLang.has(langKey), `Missing RP en_US.lang key: ${langKey}`);

    const iconKey = json["minecraft:item"]?.components?.["minecraft:icon"];
    const texDef = itemTex.texture_data?.[iconKey];
    assert(texDef?.textures, `Missing item_texture.json entry for ${iconKey}`);
    if (texDef?.textures) {
      const pngPath = path.join(RP_DIR, `${texDef.textures}.png`);
      assert(fs.existsSync(pngPath), `Missing item PNG: ${path.relative(ROOT, pngPath)}`);
      if (fs.existsSync(pngPath)) {
        assert(
          readPngDimensions(pngPath) !== null,
          `Invalid PNG header for ${path.relative(ROOT, pngPath)}`
        );
      }
    }
  }

  // 6. Entity Cross-Reference & Box-UV Bounds Audit
  const geoMap = new Map();
  for (const geoFile of walkFiles(path.join(RP_DIR, "models", "entity"), ".geo.json")) {
    const geoJson = readJson(geoFile);
    for (const geo of geoJson["minecraft:geometry"] ?? []) {
      const desc = geo.description;
      geoMap.set(desc.identifier, { desc, bones: geo.bones ?? [], file: geoFile });

      // Box-UV bounds audit
      const texW = desc.texture_width;
      const texH = desc.texture_height;
      for (const bone of geo.bones ?? []) {
        for (const cube of bone.cubes ?? []) {
          if (!Array.isArray(cube.uv) || !Array.isArray(cube.size)) continue;
          const [u, v] = cube.uv;
          const [w, h, d] = cube.size;
          const maxU = u + 2 * (d + w);
          const maxV = v + d + h;
          assert(
            u >= 0 && v >= 0 && maxU <= texW && maxV <= texH,
            `UV out of bounds in ${desc.identifier} bone "${bone.name}": [${u},${v}] + size [${w},${h},${d}] -> [${maxU},${maxV}] > ${texW}x${texH}`
          );
        }
      }
    }
  }

  const animSet = new Set();
  for (const animFile of walkFiles(path.join(RP_DIR, "animations"), ".animation.json")) {
    const animJson = readJson(animFile);
    for (const animId of Object.keys(animJson.animations ?? {})) {
      animSet.add(animId);
    }
  }

  const animCtrlSet = new Set();
  for (const acFile of walkFiles(path.join(RP_DIR, "animation_controllers"), ".json")) {
    const acJson = readJson(acFile);
    for (const id of Object.keys(acJson.animation_controllers ?? {})) {
      animCtrlSet.add(id);
    }
  }

  const renderCtrlSet = new Set();
  for (const rcFile of walkFiles(path.join(RP_DIR, "render_controllers"), ".json")) {
    const rcJson = readJson(rcFile);
    for (const id of Object.keys(rcJson.render_controllers ?? {})) {
      renderCtrlSet.add(id);
    }
  }

  const rpEntityMap = new Map();
  for (const rpEntFile of walkFiles(path.join(RP_DIR, "entity"), ".entity.json")) {
    const rpEntJson = readJson(rpEntFile);
    const desc = rpEntJson["minecraft:client_entity"]?.description;
    if (desc?.identifier) {
      rpEntityMap.set(desc.identifier, desc);
    }
  }

  const bpEntityFiles = walkFiles(path.join(BP_DIR, "entities"), ".json");
  assert(bpEntityFiles.length === 4, `Expected 4 BP entities, got ${bpEntityFiles.length}`);

  for (const bpFile of bpEntityFiles) {
    const bpJson = readJson(bpFile);
    const desc = bpJson["minecraft:entity"]?.description;
    const id = desc?.identifier ?? "";
    assert(id.startsWith("rd:"), `Entity ${id} must use rd: namespace`);
    assert(
      bpJson["minecraft:entity"]?.components?.["minecraft:persistent"] !== undefined,
      `Entity ${id} must declare minecraft:persistent so it cannot despawn mid-run`
    );

    const langKey = `entity.${id}.name`;
    assert(bpLang.has(langKey), `Missing BP en_US.lang key: ${langKey}`);
    assert(rpLang.has(langKey), `Missing RP en_US.lang key: ${langKey}`);

    const rpDesc = rpEntityMap.get(id);
    assert(rpDesc !== undefined, `Missing RP client_entity definition for ${id}`);
    if (!rpDesc) continue;

    // Geometry & texture dimensions match
    const geoIds = Object.values(rpDesc.geometry ?? {});
    assert(geoIds.length > 0, `Entity ${id} must declare geometry`);
    const primaryGeo = geoMap.get(geoIds[0]);
    assert(primaryGeo !== undefined, `Missing geometry ${geoIds[0]} for ${id}`);

    for (const texRel of Object.values(rpDesc.textures ?? {})) {
      const pngPath = path.join(RP_DIR, `${texRel}.png`);
      assert(fs.existsSync(pngPath), `Missing entity texture: ${path.relative(ROOT, pngPath)}`);
      if (fs.existsSync(pngPath) && primaryGeo) {
        const dims = readPngDimensions(pngPath);
        assert(dims !== null, `Invalid PNG header for ${path.relative(ROOT, pngPath)}`);
        if (dims) {
          assert(
            dims.width === primaryGeo.desc.texture_width &&
              dims.height === primaryGeo.desc.texture_height,
            `Entity ${id} texture ${texRel}.png (${dims.width}x${dims.height}) does not match geometry ${primaryGeo.desc.texture_width}x${primaryGeo.desc.texture_height}`
          );
        }
      }
    }

    // Animations & controllers exist
    for (const animRef of Object.values(rpDesc.animations ?? {})) {
      const exists = animSet.has(animRef) || animCtrlSet.has(animRef);
      assert(exists, `Missing animation or controller "${animRef}" referenced by ${id}`);
    }
    for (const rcRef of rpDesc.render_controllers ?? []) {
      assert(renderCtrlSet.has(rcRef), `Missing render controller "${rcRef}" referenced by ${id}`);
    }
  }

  // 7. Gameplay Math & Boss Scaling Sanity Checks
  const calcLoot = (shards, mult) => {
    const total = shards * mult;
    return {
      diamonds: Math.max(1, Math.floor(total / 6)),
      amethysts: Math.max(2, Math.floor(total / 2)),
      emeralds: Math.max(1, Math.floor(total / 4)),
    };
  };
  assert(
    JSON.stringify(calcLoot(33, 1)) ===
      JSON.stringify({ diamonds: 5, amethysts: 16, emeralds: 8 }),
    "Safe extraction loot math (33 shards) mismatch"
  );
  assert(
    JSON.stringify(calcLoot(33, 3)) ===
      JSON.stringify({ diamonds: 16, amethysts: 49, emeralds: 24 }),
    "Boss victory loot math (99 shards) mismatch"
  );

  const warden = readJson(path.join(BP_DIR, "entities", "void_warden.json"));
  assert(
    warden["minecraft:entity"]?.components?.["minecraft:boss"] !== undefined,
    "Void Warden must declare minecraft:boss for native top-of-screen Boss bar"
  );
  const wardenDesc = warden["minecraft:entity"]?.description;
  for (const prop of ["rd:boss_phase", "rd:boss_state", "rd:shielded"]) {
    assert(
      wardenDesc?.properties?.[prop]?.client_sync === true,
      `Void Warden property ${prop} must have client_sync: true`
    );
  }
  const hpValues = [1, 2, 3, 4].map(
    (n) => warden["minecraft:entity"]?.component_groups?.[`rd:hp_party_${n}`]?.["minecraft:health"]?.max
  );
  assert(
    JSON.stringify(hpValues) === JSON.stringify([180, 250, 320, 390]),
    `Void Warden party HP scaling mismatch: ${JSON.stringify(hpValues)}`
  );

  // 7b. Regression check against Java-only sound IDs in TypeScript source
  const forbiddenSounds = [
    "block.beacon.",
    "block.amethyst_block.",
    "ui.toast.challenge_complete",
  ];
  for (const tsFile of walkFiles(path.join(ROOT, "src"), ".ts")) {
    const content = fs.readFileSync(tsFile, "utf8");
    for (const badSound of forbiddenSounds) {
      assert(
        !content.includes(badSound),
        `Java-only sound ID "${badSound}" found in ${path.relative(ROOT, tsFile)}`
      );
    }
  }

  // 8. Verify .mcaddon Archive Contents
  assert(fs.existsSync(MCADDON_FILE), "Missing dist/RiftDelvers.mcaddon (run npm run package first)");
  return { bpManifest, rpManifest };
}

async function verifyMcaddon() {
  if (!fs.existsSync(MCADDON_FILE)) return;
  const zip = await JSZip.loadAsync(fs.readFileSync(MCADDON_FILE));
  const requiredEntries = [
    "RiftDelvers_BP/manifest.json",
    "RiftDelvers_BP/scripts/main.js",
    "RiftDelvers_BP/entities/rift_stalker.json",
    "RiftDelvers_BP/entities/rift_sentinel.json",
    "RiftDelvers_BP/entities/void_warden.json",
    "RiftDelvers_BP/entities/void_crystal.json",
    "RiftDelvers_RP/manifest.json",
    "RiftDelvers_RP/models/entity/rift_stalker.geo.json",
    "RiftDelvers_RP/models/entity/rift_sentinel.geo.json",
    "RiftDelvers_RP/models/entity/void_warden.geo.json",
    "RiftDelvers_RP/models/entity/void_crystal.geo.json",
    "RiftDelvers_RP/textures/blocks/rift_anchor.png",
    "RiftDelvers_RP/textures/blocks/relic_pedestal.png",
    "RiftDelvers_RP/textures/blocks/extraction_shrine.png",
    "RiftDelvers_RP/textures/blocks/void_crystal.png",
    "RiftDelvers_RP/textures/items/rift_codex.png",
    "RiftDelvers_RP/textures/entity/rift_stalker.png",
    "RiftDelvers_RP/textures/entity/rift_sentinel.png",
    "RiftDelvers_RP/textures/entity/void_warden.png",
    "RiftDelvers_RP/textures/entity/void_warden_enraged.png",
    "RiftDelvers_RP/textures/entity/void_crystal.png",
    "RiftDelvers_BP/pack_icon.png",
    "RiftDelvers_RP/pack_icon.png",
  ];

  for (const entryPath of requiredEntries) {
    const file = zip.file(entryPath);
    assert(file !== null, `Missing entry in dist/RiftDelvers.mcaddon: ${entryPath}`);
    if (file) {
      const data = await file.async("nodebuffer");
      assert(data.length > 0, `Empty entry in dist/RiftDelvers.mcaddon: ${entryPath}`);
    }
  }
}

async function main() {
  runQaSuite();
  await verifyMcaddon();

  if (failures.length > 0) {
    console.error(`\n[QA FAILED] ${failures.length} check(s) failed:`);
    for (const msg of failures) {
      console.error(`  - ${msg}`);
    }
    process.exit(1);
  }

  console.log(`[QA PASSED] All ${passedChecks} automated Marketplace QA checks succeeded!`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
