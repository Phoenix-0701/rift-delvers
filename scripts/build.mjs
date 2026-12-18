import esbuild from "esbuild";
import JSZip from "jszip";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const BP_DIR = path.join(ROOT, "packs", "BP");
const RP_DIR = path.join(ROOT, "packs", "RP");
const OUT_FILE = path.join(BP_DIR, "scripts", "main.js");
const DIST_DIR = path.join(ROOT, "dist");
const MCADDON_FILE = path.join(DIST_DIR, "RiftDelvers.mcaddon");

const args = new Set(process.argv.slice(2));
const isWatch = args.has("--watch");
const shouldDeploy = args.has("--deploy");
const shouldPackage = args.has("--package");

const buildOptions = {
  entryPoints: [path.join(ROOT, "src", "main.ts")],
  outfile: OUT_FILE,
  bundle: true,
  format: "esm",
  target: "es2022",
  platform: "neutral",
  sourcemap: true,
  external: ["@minecraft/server", "@minecraft/server-ui"],
  logLevel: "info",
};

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function deployToGdk() {
  const appData = process.env.APPDATA;
  if (!appData) {
    console.log("[deploy] APPDATA is not set; skipping Windows GDK deploy.");
    return;
  }

  const comMojang = path.join(
    appData,
    "Minecraft Bedrock",
    "users",
    "shared",
    "games",
    "com.mojang"
  );

  if (!fs.existsSync(comMojang)) {
    console.log("[deploy] Minecraft Bedrock Windows GDK folder not found yet:");
    console.log(`         ${comMojang}`);
    console.log("[deploy] Install and launch Minecraft Bedrock for Windows once, then re-run `npm run deploy`.");
    return;
  }

  const devBp = path.join(comMojang, "development_behavior_packs", "RiftDelvers_BP");
  const devRp = path.join(comMojang, "development_resource_packs", "RiftDelvers_RP");

  fs.rmSync(devBp, { recursive: true, force: true });
  fs.rmSync(devRp, { recursive: true, force: true });

  copyDirSync(BP_DIR, devBp);
  copyDirSync(RP_DIR, devRp);

  console.log(`[deploy] Deployed BP -> ${devBp}`);
  console.log(`[deploy] Deployed RP -> ${devRp}`);
}

function addDirToZip(zipFolder, dirPath) {
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      addDirToZip(zipFolder.folder(entry.name), fullPath);
    } else {
      zipFolder.file(entry.name, fs.readFileSync(fullPath));
    }
  }
}

async function packageMcaddon() {
  fs.mkdirSync(DIST_DIR, { recursive: true });
  const zip = new JSZip();
  addDirToZip(zip.folder("RiftDelvers_BP"), BP_DIR);
  addDirToZip(zip.folder("RiftDelvers_RP"), RP_DIR);

  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 9 },
  });

  fs.writeFileSync(MCADDON_FILE, buffer);
  console.log(`[package] Created ${MCADDON_FILE} (${buffer.length} bytes)`);
}

async function main() {
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });

  if (isWatch) {
    const ctx = await esbuild.context({
      ...buildOptions,
      plugins: [
        {
          name: "rift-delvers-post-build",
          setup(build) {
            build.onEnd((result) => {
              if (result.errors.length === 0 && shouldDeploy) {
                deployToGdk();
              }
            });
          },
        },
      ],
    });
    await ctx.watch();
    console.log("[watch] Watching src/ for changes...");
    return;
  }

  await esbuild.build(buildOptions);
  console.log(`[build] Bundled -> ${OUT_FILE}`);

  if (shouldDeploy) {
    deployToGdk();
  }
  if (shouldPackage) {
    await packageMcaddon();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
