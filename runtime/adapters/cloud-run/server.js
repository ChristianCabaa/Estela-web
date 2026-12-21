import { createServer } from "node:http";
import { createRuntimeApi } from "../../src/api.js";
import { loadLabProviderRegistry } from "../../src/provider-registry.js";

const PORT = Number(process.env.PORT || 8080);
const MAX_BODY_BYTES = 16_384;
const registry = await loadLabProviderRegistry();

const api = createRuntimeApi({
  registry,
  authToken: process.env.ESTELA_ROUTER_TOKEN,
  allowedOrigin: process.env.ESTELA_ALLOWED_ORIGIN,
  fetchImpl: globalThis.fetch
});

const server = createServer(async (req, res) => {
  const chunks = [];
  let size = 0;

  try {
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        res.writeHead(413, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: { code: "REQUEST_TOO_LARGE" } }));
        return;
      }
      chunks.push(chunk);
    }

    const result = await api({
      method: req.method,
      path: req.url,
      headers: req.headers,
      body: Buffer.concat(chunks).toString("utf8")
    });

    res.writeHead(result.status, result.headers);
    res.end(result.body);
  } catch {
    res.writeHead(500, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ ok: false, error: { code: "INTERNAL_ERROR" } }));
  }
});

server.listen(PORT, "0.0.0.0", () => {
  process.stdout.write(`Estela Nuvio Runtime listening on port ${PORT}\n`);
});
