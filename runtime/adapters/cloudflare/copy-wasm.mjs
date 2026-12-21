import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const require = createRequire(import.meta.url);
const source = require.resolve("@jitl/quickjs-wasmfile-release-sync/wasm");
const destinationDir = dirname(fileURLToPath(import.meta.url));
const destination = resolve(destinationDir, "quickjs-release.wasm");

await mkdir(destinationDir, { recursive: true });
await copyFile(source, destination);
process.stdout.write("Prepared Cloudflare QuickJS WASM module.\n");
