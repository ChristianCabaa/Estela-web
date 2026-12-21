import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const runtimeRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const distRoot = resolve(runtimeRoot, "dist");
const packageRoot = resolve(distRoot, "lambda");
const packageJson = JSON.parse(await readFile(resolve(runtimeRoot, "package.json"), "utf8"));

await rm(distRoot, { recursive: true, force: true });
await mkdir(packageRoot, { recursive: true });

const lambdaPackageJson = {
  name: "estela-nuvio-runtime-lambda",
  private: true,
  version: packageJson.version,
  type: "module",
  engines: { node: ">=24" },
  dependencies: {
    "quickjs-emscripten": packageJson.dependencies["quickjs-emscripten"],
    "@jitl/quickjs-wasmfile-release-sync": packageJson.dependencies["@jitl/quickjs-wasmfile-release-sync"]
  }
};

await writeFile(resolve(packageRoot, "package.json"), JSON.stringify(lambdaPackageJson, null, 2) + "\n");
for (const folder of ["src", "fixtures"]) {
  await cp(resolve(runtimeRoot, folder), resolve(packageRoot, folder), { recursive: true });
}
await mkdir(resolve(packageRoot, "adapters/aws-lambda"), { recursive: true });
await cp(
  resolve(runtimeRoot, "adapters/aws-lambda/handler.js"),
  resolve(packageRoot, "adapters/aws-lambda/handler.js")
);

const install = spawnSync("npm", ["install", "--omit=dev", "--no-audit", "--no-fund"], {
  cwd: packageRoot,
  stdio: "inherit"
});
if (install.status !== 0) {
  throw new Error("Failed to install production dependencies for the Lambda package.");
}

const zip = spawnSync("zip", ["-qr", resolve(distRoot, "estela-nuvio-lambda.zip"), "."], {
  cwd: packageRoot,
  stdio: "inherit"
});
if (zip.status !== 0) {
  throw new Error("Failed to create the Lambda deployment ZIP.");
}

const listing = spawnSync("unzip", ["-l", resolve(distRoot, "estela-nuvio-lambda.zip")], {
  encoding: "utf8"
});
if (listing.status !== 0) throw new Error("Failed to inspect the Lambda deployment ZIP.");

const expected = [
  "adapters/aws-lambda/handler.js",
  "src/api.js",
  "src/quickjs-runner.js",
  "fixtures/test-provider.js",
  "node_modules/quickjs-emscripten",
  "node_modules/@jitl/quickjs-wasmfile-release-sync"
];
for (const item of expected) {
  if (!listing.stdout.includes(item)) throw new Error(`Lambda package is missing ${item}.`);
}

process.stdout.write(JSON.stringify({
  package: "estela-nuvio-lambda",
  artifact: "dist/estela-nuvio-lambda.zip",
  handler: "adapters/aws-lambda/handler.handler",
  runtime: "nodejs24.x",
  includedProductionDependencies: true,
  zipBytes: (await readFile(resolve(distRoot, "estela-nuvio-lambda.zip"))).byteLength
}, null, 2) + "\n");
