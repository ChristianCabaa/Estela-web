const DEFAULTS = Object.freeze({
  failureThreshold: 2,
  cooldownMs: 15_000
});

export class EngineUnavailableError extends Error {
  constructor(message, {
    code = "ENGINE_UNAVAILABLE",
    retryable = false,
    executionStarted = "unknown",
    status = null
  } = {}) {
    super(message);
    this.name = "EngineUnavailableError";
    this.code = code;
    this.retryable = retryable;
    this.executionStarted = executionStarted;
    this.status = status;
  }
}

/**
 * Ordered failover router.
 *
 * An engine is eligible for failover only when it explicitly reports a
 * retryable infrastructure failure and confirms the invocation did not start.
 * Unknown transport outcomes and provider-level failures are terminal to avoid
 * accidental duplicate scraper calls.
 */
export class EngineRouter {
  constructor(engines, options = {}) {
    if (!Array.isArray(engines) || engines.length === 0) {
      throw new TypeError("At least one engine must be configured.");
    }
    this.options = { ...DEFAULTS, ...options };
    this.engines = engines.map((engine) => {
      if (!engine?.id || typeof engine.execute !== "function") {
        throw new TypeError("Each engine requires an id and execute(request).");
      }
      return {
        ...engine,
        state: { consecutiveFailures: 0, openUntil: 0, lastFailureCode: null }
      };
    });
  }

  getStatus(now = Date.now()) {
    return this.engines.map((engine) => ({
      id: engine.id,
      circuit: engine.state.openUntil > now ? "open" : "closed",
      consecutiveFailures: engine.state.consecutiveFailures,
      lastFailureCode: engine.state.lastFailureCode
    }));
  }

  recordFailure(engine, code, now) {
    engine.state.consecutiveFailures += 1;
    engine.state.lastFailureCode = code || "ENGINE_UNAVAILABLE";
    if (engine.state.consecutiveFailures >= this.options.failureThreshold) {
      engine.state.openUntil = now + this.options.cooldownMs;
    }
  }

  recordSuccess(engine) {
    engine.state.consecutiveFailures = 0;
    engine.state.openUntil = 0;
    engine.state.lastFailureCode = null;
  }

  async execute(request) {
    const attempts = [];
    const now = Date.now();
    const available = this.engines.filter((engine) => engine.state.openUntil <= now);

    if (available.length === 0) {
      return {
        ok: false,
        requestId: request?.requestId,
        error: { code: "ALL_ENGINES_CIRCUIT_OPEN", message: "All execution engines are temporarily unavailable." },
        attempts
      };
    }

    for (const engine of available) {
      try {
        const result = await engine.execute(request);
        if (result?.ok === true) {
          this.recordSuccess(engine);
          return {
            ...result,
            engine: engine.id,
            attempts: [...attempts, { engine: engine.id, outcome: "success" }]
          };
        }

        const error = result?.error || { code: "ENGINE_FAILED", message: "Engine returned an unsuccessful result." };
        const safeToFailover = result?.category === "infrastructure" &&
          result.retryable === true && result.executionStarted === false;

        if (!safeToFailover) {
          return {
            ok: false,
            requestId: request?.requestId,
            error,
            engine: engine.id,
            attempts: [...attempts, { engine: engine.id, outcome: "terminal", code: error.code || "ENGINE_FAILED" }]
          };
        }

        this.recordFailure(engine, error.code, Date.now());
        attempts.push({ engine: engine.id, outcome: "retryable_infrastructure_failure", code: error.code });
      } catch (error) {
        const safeToFailover = error instanceof EngineUnavailableError &&
          error.retryable === true && error.executionStarted === false;
        if (!safeToFailover) {
          return {
            ok: false,
            requestId: request?.requestId,
            error: {
              code: error?.code || "ENGINE_OUTCOME_UNKNOWN",
              message: "The engine outcome is unknown; automatic replay was suppressed."
            },
            engine: engine.id,
            attempts: [...attempts, { engine: engine.id, outcome: "unknown_or_terminal" }]
          };
        }

        this.recordFailure(engine, error.code, Date.now());
        attempts.push({ engine: engine.id, outcome: "retryable_infrastructure_failure", code: error.code });
      }
    }

    return {
      ok: false,
      requestId: request?.requestId,
      error: {
        code: "NO_ENGINE_AVAILABLE",
        message: "No eligible engine completed the execution."
      },
      attempts
    };
  }
}

/**
 * HTTP adapter for a server-to-server engine endpoint.
 * Credentials stay in the server environment; never instantiate this in the
 * static GitHub Pages client.
 *
 * The downstream endpoint must explicitly mark a pre-execution infrastructure
 * rejection with x-estela-retryable: true and x-estela-execution-started: false.
 * Otherwise this adapter treats the result as terminal/unknown.
 */
export function createHttpEngine({
  id,
  url,
  token,
  fetchImpl = globalThis.fetch,
  timeoutMs = 8_000,
  maxResponseBytes = 256_000
}) {
  if (!id || typeof id !== "string") throw new TypeError("Engine id is required.");
  if (!url || typeof url !== "string" || !token) {
    throw new TypeError("Engine URL and server-side token are required.");
  }
  const endpoint = new URL(url);
  if (endpoint.protocol !== "https:") throw new TypeError("Engine endpoint must use HTTPS.");
  if (typeof fetchImpl !== "function") throw new TypeError("fetchImpl is required.");

  return {
    id,
    async execute(request) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      let response;
      let text;
      try {
        response = await fetchImpl(endpoint.toString(), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "authorization": `Bearer ${token}`
          },
          body: JSON.stringify(request),
          signal: controller.signal
        });

        const declaredLength = Number(response.headers.get("content-length") || 0);
        if (declaredLength > maxResponseBytes) {
          throw new EngineUnavailableError("Engine response exceeded the response size limit.", {
            code: "ENGINE_RESPONSE_TOO_LARGE",
            retryable: false,
            executionStarted: "unknown"
          });
        }
        text = await response.text();
        if (new TextEncoder().encode(text).byteLength > maxResponseBytes) {
          throw new EngineUnavailableError("Engine response exceeded the response size limit.", {
            code: "ENGINE_RESPONSE_TOO_LARGE",
            retryable: false,
            executionStarted: "unknown"
          });
        }
      } catch (error) {
        if (error instanceof EngineUnavailableError) throw error;
        throw new EngineUnavailableError("Engine transport outcome is unknown; automatic replay was suppressed.", {
          code: controller.signal.aborted ? "ENGINE_TRANSPORT_TIMEOUT" : "ENGINE_TRANSPORT_UNKNOWN",
          retryable: false,
          executionStarted: "unknown"
        });
      } finally {
        clearTimeout(timeout);
      }

      let payload;
      try { payload = JSON.parse(text); } catch { payload = null; }

      const explicitlyNotStarted =
        response.headers.get("x-estela-execution-started") === "false";
      const explicitlyRetryable =
        response.headers.get("x-estela-retryable") === "true";

      if (!response.ok && explicitlyNotStarted && explicitlyRetryable) {
        throw new EngineUnavailableError(
          payload?.error?.message || `Engine rejected request with HTTP ${response.status}.`,
          {
            code: payload?.error?.code || `HTTP_${response.status}`,
            status: response.status,
            retryable: true,
            executionStarted: false
          }
        );
      }

      if (!response.ok) {
        return {
          ok: false,
          category: "provider",
          requestId: request.requestId,
          error: payload?.error || {
            code: `HTTP_${response.status}`,
            message: "Engine response was not successful."
          }
        };
      }
      if (!payload || payload.ok !== true) {
        return {
          ok: false,
          category: "provider",
          requestId: request.requestId,
          error: payload?.error || { code: "INVALID_ENGINE_RESPONSE", message: "Engine response was invalid." }
        };
      }
      return payload;
    }
  };
}
