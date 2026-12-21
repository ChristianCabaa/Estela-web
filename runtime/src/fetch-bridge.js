const ALLOWED_METHODS = new Set(["GET", "POST", "HEAD"]);
const ALLOWED_HEADERS = new Set(["accept", "content-type", "user-agent", "referer", "origin"]);
const MAX_REQUEST_BODY_BYTES = 16_384;
const MAX_RESPONSE_BYTES = 1_000_000;
const MAX_REDIRECTS = 3;


async function readBoundedResponseText(response) {
  const body = response.body;
  if (!body || typeof body.getReader !== "function") {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES) {
      throw new Error("Fetch response is too large.");
    }
    return text;
  }

  const reader = body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_RESPONSE_BYTES) {
        try { await reader.cancel(); } catch { /* response may already be closed */ }
        throw new Error("Fetch response is too large.");
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* stream may already be cancelled */ }
  }

  const joined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(joined);
}

function parseAllowedHosts(hosts) {
  if (!Array.isArray(hosts)) throw new Error("A server-side host allowlist is required.");
  return new Set(hosts.map((host) => String(host).toLowerCase()));
}

function assertAllowedUrl(value, allowedHosts) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Fetch URL is invalid.");
  }

  const hostname = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.username || url.password ||
      !allowedHosts.has(hostname) || hostname === "localhost" ||
      hostname.endsWith(".localhost") || hostname.endsWith(".local") ||
      hostname.endsWith(".internal") || hostname.endsWith(".lan") ||
      /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(":") ||
      hostname === "169.254.169.254") {
    throw new Error("Fetch destination is not allowed.");
  }
  return url;
}

function cleanRequestOptions(options = {}) {
  const method = String(options.method || "GET").toUpperCase();
  if (!ALLOWED_METHODS.has(method)) throw new Error("Fetch method is not allowed.");

  const headers = {};
  const rawHeaders = options.headers || {};
  if (Array.isArray(rawHeaders)) {
    for (const pair of rawHeaders) {
      if (Array.isArray(pair) && pair.length === 2) {
        const name = String(pair[0]).toLowerCase();
        if (ALLOWED_HEADERS.has(name)) headers[name] = String(pair[1]).slice(0, 1_024);
      }
    }
  } else if (typeof rawHeaders === "object") {
    for (const [rawName, rawValue] of Object.entries(rawHeaders)) {
      const name = rawName.toLowerCase();
      if (ALLOWED_HEADERS.has(name) && typeof rawValue === "string" && rawValue.length <= 1_024) {
        headers[name] = rawValue;
      }
    }
  }

  let body;
  if (options.body !== undefined && options.body !== null) {
    if (typeof options.body !== "string" ||
        new TextEncoder().encode(options.body).byteLength > MAX_REQUEST_BODY_BYTES) {
      throw new Error("Fetch request body is invalid or too large.");
    }
    body = options.body;
  }
  if (method === "GET" || method === "HEAD") body = undefined;
  return { method, headers, ...(body !== undefined ? { body } : {}) };
}

export async function performSafeFetch(urlValue, options, {
  allowedHosts,
  fetchImpl = globalThis.fetch,
  signal
} = {}) {
  if (typeof fetchImpl !== "function") throw new Error("Network bridge is not configured.");
  const allowlist = parseAllowedHosts(allowedHosts);
  const requestOptions = cleanRequestOptions(options);
  let url = assertAllowedUrl(urlValue, allowlist);

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const response = await fetchImpl(url.toString(), {
      ...requestOptions,
      redirect: "manual",
      signal
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers?.get?.("location");
      if (!location || redirects === MAX_REDIRECTS) {
        throw new Error("Fetch redirect limit exceeded or Location missing.");
      }
      url = assertAllowedUrl(new URL(location, url).toString(), allowlist);
      continue;
    }

    const declaredLength = Number(response.headers?.get?.("content-length") || 0);
    if (declaredLength > MAX_RESPONSE_BYTES) {
      try { await response.body?.cancel?.(); } catch { /* response may already be closed */ }
      throw new Error("Fetch response is too large.");
    }
    const body = await readBoundedResponseText(response);

    return {
      ok: Boolean(response.ok),
      status: Number(response.status),
      headers: {
        "content-type": response.headers?.get?.("content-type") || ""
      },
      body
    };
  }
  throw new Error("Fetch redirect limit exceeded.");
}
