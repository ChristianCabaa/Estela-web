import { spawn } from "node:child_process";

const port = Number(process.env.ESTELA_CLOUD_RUN_TEST_PORT || 8792);
const baseUrl = `http://127.0.0.1:${port}`;
const token = "estela-cloud-run-local-fixture-token";
const child = spawn(process.execPath, [
  "--import", "./scripts/mock-fetch.js",
  "./adapters/cloud-run/server.js"
], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    PORT: String(port),
    ESTELA_ROUTER_TOKEN: token,
    ESTELA_ALLOWED_ORIGIN: "https://christiancabaa.github.io"
  },
  stdio: ["ignore", "pipe", "pipe"]
});

let output = "";
child.stdout.on("data", (chunk) => { output += chunk.toString(); });
child.stderr.on("data", (chunk) => { output += chunk.toString(); });

async function waitForServer() {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Cloud Run adapter exited.\n${output}`);
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) return;
    } catch {
      // Wait for the local HTTP server to start.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for Cloud Run adapter.\n${output}`);
}

try {
  await waitForServer();

  const payload = {
    version: 1,
    requestId: "cloud-run-smoke-0001",
    providerId: "fixture.catalog",
    media: { tmdbId: "98765", mediaType: "movie", season: null, episode: null }
  };

  const unauthorized = await fetch(`${baseUrl}/v1/execute`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (unauthorized.status !== 401) {
    throw new Error(`Expected 401 for unauthenticated request; received ${unauthorized.status}.`);
  }

  const response = await fetch(`${baseUrl}/v1/execute`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "authorization": `Bearer ${token}`
    },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok || result.ok !== true || result.streams?.length !== 1 ||
      !result.streams[0].title?.includes("Cloud Run fixture movie")) {
    throw new Error(`Cloud Run fixture failed (HTTP ${response.status}): ${JSON.stringify(result)}\n${output}`);
  }

  process.stdout.write(JSON.stringify({
    test: "cloud-run-node-http-fixture",
    success: true,
    status: response.status,
    streams: result.streams.length,
    engine: "local-node-http"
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
