# Cloudflare Workers adapter — pending platform-specific integration

Cloudflare remains the planned primary engine, but it must not reuse the Node.js loader blindly.

The Cloudflare runtime supports precompiled WebAssembly modules through `WebAssembly.instantiate()`; it does not support `WebAssembly.instantiateStreaming()`. Wrangler can bundle `.wasm` modules as `WebAssembly.Module` imports. The QuickJS Emscripten project documents a Cloudflare-specific variant-loader pattern using `newVariant()` and an imported WASM module.

References:
- https://developers.cloudflare.com/workers/runtime-apis/webassembly/
- https://developers.cloudflare.com/workers/vite-plugin/reference/non-javascript-modules/
- https://github.com/justjake/quickjs-emscripten

Implementation gate:
1. Add the explicit QuickJS WASM variant import and a Worker-specific QuickJS factory.
2. Instantiate and execute the same harmless provider fixture in the Workers test environment.
3. Verify CPU/time/memory limits and host-fetch mediation.
4. Only then expose `/health` and `/v1/execute` endpoints.

Do not mark Cloudflare as runtime-tested until those tests pass. No Worker has been deployed from this repository.
