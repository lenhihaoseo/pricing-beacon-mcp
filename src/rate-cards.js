// Verified public cloud & LLM pricing rate cards (effective 2026-11-28).
// All rates are derived from official vendor pricing documentation and cited with source URLs.
// Deterministic SHA-256 digests allow callers and peer agents to verify catalog integrity.

export const CATALOG_METADATA = {
  catalogName: "Pricing Beacon Verified Rate Cards",
  catalogVersion: "2026.11.28",
  effectiveDate: "2026-11-28",
  currency: "USD",
  disclaimer:
    "Estimates use standard published list prices (US primary regions) as of 2026-11-28. Verify enterprise discounts or regional rates at the official source URL before committing.",
};

export const RATE_CARDS = [
  {
    id: "cloudflare_workers",
    name: "Cloudflare Workers (Standard Paid / Free)",
    category: "compute",
    vendor: "Cloudflare",
    regionNote: "Global edge network (no regional surcharge, zero egress fees)",
    effectiveDate: "2026-11-28",
    sourceUrl: "https://developers.cloudflare.com/workers/platform/pricing/",
    billingModel: "Active CPU time only (I/O wait is not billed) + requests; $0 bandwidth egress",
    freeTier: {
      monthlyRequestsApprox: 3_000_000,
      dailyRequestsCap: 100_000,
      maxCpuMsPerRequest: 10,
    },
    paidPlan: {
      baseMonthlyUsd: 5.0,
      includedRequests: 10_000_000,
      includedCpuMs: 30_000_000,
      overagePerMillionRequestsUsd: 0.3,
      overagePerMillionCpuMsUsd: 0.02,
      egressPerGbUsd: 0.0,
    },
    notes: [
      "Free plan allows 100,000 requests/day with a 10ms CPU limit per invocation.",
      "Paid plan ($5/mo) includes 10M requests and 30M CPU-ms; wall-clock I/O wait is free.",
      "Zero data egress charges for standard Workers responses.",
    ],
  },
  {
    id: "aws_lambda",
    name: "AWS Lambda (Arm64 Graviton)",
    category: "compute",
    vendor: "Amazon Web Services",
    regionNote: "US East (N. Virginia, us-east-1)",
    effectiveDate: "2026-11-28",
    sourceUrl: "https://aws.amazon.com/lambda/pricing/",
    billingModel: "Wall-clock duration (GB-seconds) + requests + AWS internet egress",
    freeTier: {
      monthlyRequests: 1_000_000,
      monthlyGbSeconds: 400_000,
      monthlyEgressGb: 100,
    },
    paidPlan: {
      baseMonthlyUsd: 0.0,
      perMillionRequestsUsd: 0.2,
      perGbSecondArm64Usd: 0.0000133334,
      perGbSecondX86Usd: 0.0000166667,
      egressPerGbUsd: 0.09,
    },
    notes: [
      "Permanent monthly free tier: 1M requests and 400,000 GB-seconds.",
      "Billed on total wall-clock execution duration (including I/O wait) x allocated memory.",
      "Standard internet data transfer out is $0.09/GB beyond AWS's 100 GB monthly free tier.",
    ],
  },
  {
    id: "vercel_pro",
    name: "Vercel Pro (Fluid Compute)",
    category: "compute",
    vendor: "Vercel",
    regionNote: "US East (iad1) Fluid Compute standard rates",
    effectiveDate: "2026-11-28",
    sourceUrl: "https://vercel.com/pricing",
    billingModel: "$20/seat base (includes $20 usage credit) + active CPU + provisioned memory + invocations + Fast Data Transfer",
    freeTier: {
      includedUsageCreditUsd: 20.0,
      includedBandwidthGb: 1000,
    },
    paidPlan: {
      baseMonthlyPerSeatUsd: 20.0,
      includedUsageCreditUsd: 20.0,
      perMillionInvocationsUsd: 0.6,
      perActiveCpuHourUsd: 0.128,
      perProvisionedGbHourUsd: 0.0106,
      includedBandwidthGb: 1000,
      overageBandwidthPerGbUsd: 0.15,
    },
    notes: [
      "Pro plan is $20/mo per deploying seat and includes $20/mo of usage credit + 1 TB Fast Data Transfer.",
      "Fluid Compute pauses active CPU billing during I/O wait while billing provisioned memory for instance lifetime.",
    ],
  },
  {
    id: "openai_gpt4o_mini",
    name: "OpenAI GPT-4o-mini",
    category: "llm",
    vendor: "OpenAI",
    regionNote: "Standard API tier",
    effectiveDate: "2026-11-28",
    sourceUrl: "https://openai.com/api/pricing/",
    billingModel: "Per 1M input/output tokens (with prompt caching discount)",
    pricingPerMillionTokens: {
      inputUsd: 0.15,
      cachedInputUsd: 0.075,
      outputUsd: 0.6,
    },
    notes: ["Low-cost general-purpose model with reliable function/tool calling."],
  },
  {
    id: "anthropic_claude_haiku",
    name: "Anthropic Claude Haiku 5.5",
    category: "llm",
    vendor: "Anthropic",
    regionNote: "Standard API tier",
    effectiveDate: "2026-11-28",
    sourceUrl: "https://www.anthropic.com/pricing",
    billingModel: "Per 1M input/output tokens",
    pricingPerMillionTokens: {
      inputUsd: 0.1,
      cachedInputUsd: 0.01,
      outputUsd: 0.5,
    },
    notes: ["Fastest low-cost Claude tier for high-volume classification and tool routing."],
  },
  {
    id: "google_gemini_flash_lite",
    name: "Google Gemini Flash-Lite",
    category: "llm",
    vendor: "Google",
    regionNote: "Gemini Developer API paid tier",
    effectiveDate: "2026-11-28",
    sourceUrl: "https://ai.google.dev/gemini-api/docs/pricing",
    billingModel: "Per 1M input/output tokens",
    pricingPerMillionTokens: {
      inputUsd: 0.3,
      cachedInputUsd: 0.03,
      outputUsd: 2.5,
    },
    notes: ["Lightweight Gemini Flash-Lite tier optimized for latency and high throughput."],
  },
  {
    id: "google_gemini_flash",
    name: "Google Gemini Flash (3.8 / 3.6)",
    category: "llm",
    vendor: "Google",
    regionNote: "Gemini Developer API paid tier",
    effectiveDate: "2026-11-28",
    sourceUrl: "https://ai.google.dev/gemini-api/docs/pricing",
    billingModel: "Per 1M input/output tokens (includes thinking tokens where applicable)",
    pricingPerMillionTokens: {
      inputUsd: 0.75,
      cachedInputUsd: 0.075,
      outputUsd: 3.75,
    },
    notes: ["Balanced reasoning + tool calling Flash tier with 90% prompt cache discount."],
  },
  {
    id: "anthropic_claude_sonnet",
    name: "Anthropic Claude Sonnet 5.5",
    category: "llm",
    vendor: "Anthropic",
    regionNote: "Standard API tier",
    effectiveDate: "2026-11-28",
    sourceUrl: "https://www.anthropic.com/pricing",
    billingModel: "Per 1M input/output tokens (with prompt caching discount)",
    pricingPerMillionTokens: {
      inputUsd: 2.0,
      cachedInputUsd: 0.1,
      outputUsd: 10.0,
    },
    notes: ["Frontier coding and agentic orchestration model."],
  },
];

export const RATE_CARD_BY_ID = Object.fromEntries(RATE_CARDS.map((card) => [card.id, card]));

export function canonicalJson(value) {
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalJson).join(",") + "]";
  }
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}

export async function sha256Hex(value) {
  const text = typeof value === "string" ? value : canonicalJson(value);
  const bytes = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function getVerifiedCard(providerId) {
  const card = RATE_CARD_BY_ID[providerId];
  if (!card) return null;
  const sha256 = await sha256Hex(card);
  return { ...card, sha256 };
}

export async function getVerifiedCatalog(category = "all") {
  const filtered =
    category === "compute" || category === "llm"
      ? RATE_CARDS.filter((c) => c.category === category)
      : RATE_CARDS;
  const providers = await Promise.all(
    filtered.map(async (c) => ({
      id: c.id,
      name: c.name,
      category: c.category,
      vendor: c.vendor,
      effectiveDate: c.effectiveDate,
      sourceUrl: c.sourceUrl,
      billingModel: c.billingModel,
      sha256: await sha256Hex(c),
    }))
  );
  const catalogSha256 = await sha256Hex(RATE_CARDS);
  return {
    ...CATALOG_METADATA,
    catalogSha256,
    providerCount: providers.length,
    providers,
  };
}
