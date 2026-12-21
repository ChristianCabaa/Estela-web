import { spawn } from "node:child_process";

const root = process.cwd();
const binary = process.platform === "win32"
  ? "node_modules/wrangler/bin/wrangler.js"
  : "node_modules/wrangler/bin/wrangler.js";
const port = Number(process.env.ESTELA_CF_TEST_PORT || 8791);
const token = "estela-cloudflare-local-fixture-token";
const baseUrl = `http://127.0.0.1:${port}`;

const child = spawn(process.execPath, [
  binary,
  "dev",
  "--local",
  "--ip", "127.0.0.1",
  "--port", String(port),
  "--config", "adapters/cloudflare/wrangler.toml",
  "--var", `ESTELA_RUNTIME_TEST_TOKEN:${token}`,
  "--var", "ESTELA_ALLOWED_ORIGIN:https://christiancabaa.github.io"
], {
  cwd: root,
  env: {
    ...process.env,
    ESTELA_RUNTIME_TEST_TOKEN: token,
    ESTELA_ALLOWED_ORIGIN: "https://christiancabaa.github.io"
  },
  stdio: ["ignore", "pipe", "pipe"]
});

let output = "";
child.stdout.on("data", (chunk) => { output += chunk.toString(); });
child.stderr.on("data", (chunk) => { output += chunk.toString(); });

async function waitForServer() {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Wrangler exited before becoming ready.\n${output}`);
    }
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) return;
    } catch {
      // Continue polling while workerd starts.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Timed out waiting for Wrangler local server.\n${output}`);
}

try {
  await waitForServer();
  const payload = {
    version: 1,
    requestId: "cloudflare-smoke-0001",
    providerId: "fixture.catalog",
    media: { tmdbId: "12345", mediaType: "movie", season: null, episode: null }
  };

  const response = await fetch(`${baseUrl}/v1/test-execute`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "authorization": `Bearer ${token}`
    },
    body: JSON.stringify(payload)
  });

  const result = await response.json();
  if (!response.ok || result.ok !== true || result.streams?.length !== 1 ||
      !result.streams[0].title?.includes("Cloudflare fixture movie")) {
    throw new Error(`Cloudflare fixture failed (HTTP ${response.status}): ${JSON.stringify(result)}\n${output}`);
  }

  process.stdout.write(JSON.stringify({
    test: "cloudflare-workerd-fixture",
    success: true,
    status: response.status,
    streams: result.streams.length,
    engine: "local-workerd"
  }, null, 2) + "\n");
} catch (error) {
  process.stderr.write(String(error?.stack || error) + "\n");
  process.exitCode = 1;
} finally {
  child.kill("SIGTERM");
  await new Promise((resolve) => {
    if (child.exitCode !== null) return resolve();
    child.once("exit", resolve);
    setTimeout(resolve, 3_000).unref();
  });
}
