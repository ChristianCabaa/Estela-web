const REQUEST_ID_RE = /^[A-Za-z0-9._:-]{8,128}$/;
const PROVIDER_ID_RE = /^[A-Za-z0-9._:/-]{1,128}$/;
const MEDIA_ID_RE = /^[A-Za-z0-9._:-]{1,64}$/;
const MAX_STREAMS = 20;
const MAX_SUBTITLES = 10;
const MAX_TEXT = 2_000;
const SAFE_HEADERS = new Set(["user-agent", "referer", "origin", "accept", "range"]);

export class RuntimeContractError extends Error {
  constructor(message, code = "INVALID_CONTRACT") {
    super(message);
    this.name = "RuntimeContractError";
    this.code = code;
  }
}

export function validateExecutionRequest(request) {
  if (!request || typeof request !== "object" || Array.isArray(request)) {
    throw new RuntimeContractError("Request must be an object.");
  }
  if (request.version !== 1) {
    throw new RuntimeContractError("Unsupported request contract version.");
  }
  if (typeof request.requestId !== "string" || !REQUEST_ID_RE.test(request.requestId)) {
    throw new RuntimeContractError("Invalid requestId.");
  }
  if (typeof request.providerId !== "string" || !PROVIDER_ID_RE.test(request.providerId)) {
    throw new RuntimeContractError("Invalid providerId.");
  }

  const media = request.media;
  if (!media || typeof media !== "object" || Array.isArray(media)) {
    throw new RuntimeContractError("media must be an object.");
  }
  if (typeof media.tmdbId !== "string" && typeof media.tmdbId !== "number") {
    throw new RuntimeContractError("media.tmdbId must be a string or number.");
  }
  const tmdbId = String(media.tmdbId);
  if (!MEDIA_ID_RE.test(tmdbId)) {
    throw new RuntimeContractError("Invalid media.tmdbId.");
  }
  if (media.mediaType !== "movie" && media.mediaType !== "tv") {
    throw new RuntimeContractError("media.mediaType must be movie or tv.");
  }

  for (const field of ["season", "episode"]) {
    if (media[field] !== undefined && media[field] !== null &&
        (!Number.isInteger(media[field]) || media[field] < 0 || media[field] > 10_000)) {
      throw new RuntimeContractError(`Invalid media.${field}.`);
    }
  }
  if ((media.season == null) !== (media.episode == null)) {
    throw new RuntimeContractError("season and episode must be supplied together.");
  }

  return Object.freeze({
    version: 1,
    requestId: request.requestId,
    providerId: request.providerId,
    media: Object.freeze({
      tmdbId,
      mediaType: media.mediaType,
      season: media.season ?? null,
      episode: media.episode ?? null
    })
  });
}

function assertSafeHttpsUrl(value, field) {
  if (typeof value !== "string" || value.length > 4_096) {
    throw new RuntimeContractError(`${field} must be a valid URL string.`, "INVALID_OUTPUT");
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new RuntimeContractError(`${field} is not a valid URL.`, "INVALID_OUTPUT");
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.username || url.password ||
      !host || host === "localhost" || host.endsWith(".localhost") ||
      host.endsWith(".local") || host.endsWith(".internal") ||
      host.endsWith(".lan") || host === "169.254.169.254" ||
      /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) {
    throw new RuntimeContractError(`${field} violates the HTTPS/public-host policy.`, "INVALID_OUTPUT");
  }
  return url.toString();
}

function cleanText(value, field) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new RuntimeContractError(`${field} must be a string.`, "INVALID_OUTPUT");
  }
  return value.slice(0, MAX_TEXT);
}

function cleanHeaders(headers) {
  if (headers === undefined || headers === null) return undefined;
  if (typeof headers !== "object" || Array.isArray(headers)) {
    throw new RuntimeContractError("stream.headers must be an object.", "INVALID_OUTPUT");
  }
  const clean = {};
  for (const [rawName, rawValue] of Object.entries(headers)) {
    const name = rawName.toLowerCase();
    if (!SAFE_HEADERS.has(name) || typeof rawValue !== "string" || rawValue.length > 1_024) {
      continue;
    }
    clean[name] = rawValue;
  }
  return Object.keys(clean).length ? clean : undefined;
}

function cleanSubtitles(subtitles) {
  if (subtitles === undefined || subtitles === null) return [];
  if (!Array.isArray(subtitles)) {
    throw new RuntimeContractError("stream.subtitles must be an array.", "INVALID_OUTPUT");
  }
  return subtitles.slice(0, MAX_SUBTITLES).map((subtitle) => {
    if (!subtitle || typeof subtitle !== "object" || Array.isArray(subtitle)) {
      throw new RuntimeContractError("Invalid subtitle entry.", "INVALID_OUTPUT");
    }
    return {
      url: assertSafeHttpsUrl(subtitle.url, "subtitle.url"),
      lang: cleanText(subtitle.lang ?? subtitle.language, "subtitle.lang") ?? "und",
      ...(cleanText(subtitle.label, "subtitle.label") ? { label: cleanText(subtitle.label, "subtitle.label") } : {})
    };
  });
}

export function validateStreams(streams, maxStreams = MAX_STREAMS) {
  if (!Array.isArray(streams)) {
    throw new RuntimeContractError("Provider result must be an array.", "INVALID_OUTPUT");
  }
  if (streams.length > maxStreams) {
    throw new RuntimeContractError("Provider returned too many streams.", "OUTPUT_LIMIT");
  }

  const result = [];
  for (let index = 0; index < streams.length; index += 1) {
    const stream = streams[index];
    try {
      if (!stream || typeof stream !== "object" || Array.isArray(stream)) {
        throw new RuntimeContractError(`Invalid stream at index ${index}.`, "INVALID_OUTPUT");
      }
      const normalized = {
        url: assertSafeHttpsUrl(stream.url, `streams[${index}].url`),
        ...(cleanText(stream.name, "stream.name") ? { name: cleanText(stream.name, "stream.name") } : {}),
        ...(cleanText(stream.title, "stream.title") ? { title: cleanText(stream.title, "stream.title") } : {}),
        ...(cleanText(stream.description, "stream.description") ? { description: cleanText(stream.description, "stream.description") } : {}),
        ...(cleanText(stream.quality, "stream.quality") ? { quality: cleanText(stream.quality, "stream.quality") } : {}),
        ...(cleanHeaders(stream.headers) ? { headers: cleanHeaders(stream.headers) } : {}),
        subtitles: cleanSubtitles(stream.subtitles)
      };
      result.push(normalized);
    } catch (error) {
      // Reject an unsafe/malformed individual source without discarding other
      // independently valid HTTPS sources returned by the same provider.
      if (error instanceof RuntimeContractError && error.code === "INVALID_OUTPUT") continue;
      throw error;
    }
  }

  const bytes = new TextEncoder().encode(JSON.stringify(result)).byteLength;
  if (bytes > 256_000) {
    throw new RuntimeContractError("Provider output exceeds the response size limit.", "OUTPUT_LIMIT");
  }
  return result;
}
