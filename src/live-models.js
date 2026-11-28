// Live LLM model pricing loader backed by OpenRouter's public CORS-enabled catalog (470+ models, no key required),
// with deterministic SHA-256 hashing, 5-minute cache, and graceful fallback to verified baseline cards.
import { RATE_CARDS, sha256Hex } from "./rate-cards.js";

export const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";
const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedFeed = null;
let cachedAt = 0;

function toPerMillion(perTokenStr) {
  const n = Number(perTokenStr);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 1_000_000 * 10000) / 10000;
}

export function normalizeOpenRouterModel(raw) {
  if (!raw || typeof raw.id !== "string") return null;
  const pricing = raw.pricing || {};
  const inputUsd = toPerMillion(pricing.prompt);
  const outputUsd = toPerMillion(pricing.completion);
  if (inputUsd === null || outputUsd === null) return null;
  const rawCache = toPerMillion(pricing.input_cache_read);
  const cachedInputUsd = rawCache !== null ? rawCache : inputUsd;
  const params = Array.isArray(raw.supported_parameters) ? raw.supported_parameters : [];
  const supportsTools = params.includes("tools");
  const vendor = raw.id.includes("/") ? raw.id.split("/")[0] : "openrouter";

  return {
    id: raw.id,
    name: raw.name || raw.id,
    category: "llm",
    vendor,
    contextLength: Number(raw.context_length) || 0,
    supportsTools,
    isBatchVariant: raw.id.endsWith(":batch"),
    isFreeVariant: inputUsd === 0 && outputUsd === 0,
    source: "openrouter-live",
    sourceUrl: `https://openrouter.ai/${raw.id}`,
    pricingPerMillionTokens: {
      inputUsd,
      cachedInputUsd,
      outputUsd,
    },
  };
}

export function baselineLlmModels() {
  return RATE_CARDS.filter((c) => c.category === "llm").map((c) => ({
    id: c.id,
    name: c.name,
    category: "llm",
    vendor: c.vendor,
    contextLength: 200000,
    supportsTools: true,
    isBatchVariant: false,
    isFreeVariant: false,
    source: "verified-baseline",
    sourceUrl: c.sourceUrl,
    pricingPerMillionTokens: { ...c.pricingPerMillionTokens },
  }));
}

export async function loadLiveLlmCatalog({ fetchImpl = globalThis.fetch, forceRefresh = false, allowLive = true } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedFeed && now - cachedAt < CACHE_TTL_MS) {
    return cachedFeed;
  }

  if (allowLive && typeof fetchImpl === "function") {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const resp = await fetchImpl(OPENROUTER_MODELS_URL, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (resp.ok) {
        const json = await resp.json();
        const rawList = Array.isArray(json?.data) ? json.data : [];
        const normalized = rawList
          .map(normalizeOpenRouterModel)
          .filter((m) => m && !m.isBatchVariant);
        if (normalized.length > 0) {
          const catalogSha256 = await sha256Hex(
            normalized.map((m) => [m.id, m.pricingPerMillionTokens.inputUsd, m.pricingPerMillionTokens.outputUsd])
          );
          cachedFeed = {
            source: "openrouter-live",
            fetchedAt: new Date().toISOString(),
            totalModels: normalized.length,
            toolCapableCount: normalized.filter((m) => m.supportsTools).length,
            catalogSha256,
            models: normalized,
          };
          cachedAt = now;
          return cachedFeed;
        }
      }
    } catch {
      // Fall through cleanly to verified baseline catalog
    }
  }

  const fallback = baselineLlmModels();
  const catalogSha256 = await sha256Hex(
    fallback.map((m) => [m.id, m.pricingPerMillionTokens.inputUsd, m.pricingPerMillionTokens.outputUsd])
  );
  return {
    source: "verified-baseline",
    fetchedAt: "2026-11-28T00:00:00.000Z",
    totalModels: fallback.length,
    toolCapableCount: fallback.length,
    catalogSha256,
    models: fallback,
  };
}

export async function searchLiveModels(args = {}, options = {}) {
  const feed = await loadLiveLlmCatalog(options);
  const query = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
  const toolsOnly = args.toolsOnly !== false;
  const excludeFree = args.excludeFree === true;
  const maxInputUsd = args.maxInputPerMillionUsd !== undefined ? Number(args.maxInputPerMillionUsd) : Infinity;
  const maxOutputUsd = args.maxOutputPerMillionUsd !== undefined ? Number(args.maxOutputPerMillionUsd) : Infinity;
  const limit = Math.min(20, Math.max(1, Number(args.limit) || 8));

  let matches = feed.models.filter((m) => {
    if (toolsOnly && !m.supportsTools) return false;
    if (excludeFree && m.isFreeVariant) return false;
    if (m.pricingPerMillionTokens.inputUsd > maxInputUsd) return false;
    if (m.pricingPerMillionTokens.outputUsd > maxOutputUsd) return false;
    if (query) {
      const hay = `${m.id} ${m.name} ${m.vendor}`.toLowerCase();
      return hay.includes(query);
    }
    return true;
  });

  // Rank by blended 3:1 input/output cost (cheapest realistic agent workload first, putting paid > 0 after free only if free allowed)
  matches.sort((a, b) => {
    const scoreA = a.pricingPerMillionTokens.inputUsd * 3 + a.pricingPerMillionTokens.outputUsd;
    const scoreB = b.pricingPerMillionTokens.inputUsd * 3 + b.pricingPerMillionTokens.outputUsd;
    return scoreA - scoreB;
  });

  const top = await Promise.all(
    matches.slice(0, limit).map(async (m) => ({
      ...m,
      sha256: await sha256Hex(m),
    }))
  );

  return {
    ok: true,
    source: feed.source,
    fetchedAt: feed.fetchedAt,
    catalogTotalModels: feed.totalModels,
    catalogSha256: feed.catalogSha256,
    matchedCount: matches.length,
    models: top,
  };
}

export async function resolveLlmModel(modelId, options = {}) {
  const feed = await loadLiveLlmCatalog(options);
  const found = feed.models.find((m) => m.id === modelId);
  if (found) {
    return { ...found, sha256: await sha256Hex(found) };
  }
  const base = baselineLlmModels().find((m) => m.id === modelId);
  if (base) {
    return { ...base, sha256: await sha256Hex(base) };
  }
  return null;
}

export function clearLiveCatalogCache() {
  cachedFeed = null;
  cachedAt = 0;
}
