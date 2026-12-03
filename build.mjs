import { build } from "esbuild";
import esbuildPluginPino from "esbuild-plugin-pino";
import { rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

globalThis.require = createRequire(import.meta.url);

const root = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(root, "dist");

await rm(distDir, { recursive: true, force: true });

await build({
  entryPoints: [path.resolve(root, "src/index.ts")],
  platform: "node",
  bundle: true,
  format: "esm",
  outdir: distDir,
  outExtension: { ".js": ".mjs" },
  logLevel: "info",
  external: [
    "*.node",
    "pg-native",
    "better-sqlite3",
    "sqlite3",
    "sharp",
    "bcrypt",
    "argon2",
    "fsevents",
  ],
  sourcemap: "linked",
  plugins: [
    esbuildPluginPino({ transports: ["pino-pretty"] }),
  ],
  banner: {
    js: [
      `import { createRequire as __cr } from 'node:module';`,
      `import __path from 'node:path';`,
      `import __url from 'node:url';`,
      `globalThis.require = __cr(import.meta.url);`,
      `globalThis.__filename = __url.fileURLToPath(import.meta.url);`,
      `globalThis.__dirname = __path.dirname(globalThis.__filename);`,
    ].join("\n"),
  },
});

console.log("✅ Build complete → dist/index.mjs");
